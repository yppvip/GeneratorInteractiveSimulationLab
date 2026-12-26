import type { ModelLimit, ModelResult } from '../../sim/contracts/model';
import { parameterSchema, validateParameters, type ParameterInputs } from '../../sim/contracts/parameters';
import { speedProtection } from '../sync/protectionLimits';

type Mode = ParameterInputs['governorMode'];
type Level = 'L1' | 'L3';
type GovernorInputs = Pick<ParameterInputs,
  'governorMode' | 'connectionMode' | 'speedReference' | 'governorDroop' | 'gateCommand' |
  'gateTimeConstant' | 'gateOpenRate' | 'gateCloseRate' | 'govKp' | 'govKi' | 'govKd' | 'govTf'
>;

export type GovernorState = readonly [opening: number, integral: number, filteredSpeed: number];
export type GovernorConfig = Readonly<GovernorInputs & { level: Level; gateBias: number }>;
type GovernorStart = ModelResult<{ config: GovernorConfig; state: GovernorState }>;

const defaults = {
  governorMode: parameterSchema.governorMode.defaultValue,
  connectionMode: 'island',
  speedReference: parameterSchema.speedReference.defaultValue,
  governorDroop: parameterSchema.governorDroop.defaultValue,
  gateTimeConstant: parameterSchema.gateTimeConstant.defaultValue,
  gateOpenRate: parameterSchema.gateOpenRate.defaultValue,
  gateCloseRate: parameterSchema.gateCloseRate.defaultValue,
  govKp: parameterSchema.govKp.defaultValue,
  govKi: parameterSchema.govKi.defaultValue,
  govKd: parameterSchema.govKd.defaultValue,
  govTf: parameterSchema.govTf.defaultValue,
} as const;

function minimumOpening(level: Level) {
  return level === 'L3' ? 0.05 : 0;
}

function engage(inputs: GovernorInputs, level: Level, opening: number, speed: number): GovernorStart {
  const { governorMode, connectionMode, speedReference, governorDroop, govKp } = inputs;
  if (governorMode === 'pid' && connectionMode !== 'island') {
    return { ok: false, reason: 'PID 调速仅适用于孤网。' };
  }
  const error = speedReference - speed;
  let correction = 0;
  if (governorMode === 'droop') correction = error / governorDroop;
  if (governorMode === 'pid') correction = govKp * error;
  const bias = opening - correction;
  if (bias < -1e-12 || bias > 1 + 1e-12) {
    return { ok: false, reason: '无扰切换所需的导叶偏置超出 0～1，请调整转速参考。' };
  }
  return {
    ok: true,
    config: { ...inputs, level, gateBias: Math.max(0, Math.min(1, bias)) },
    state: [opening, 0, speed],
  };
}

/** The engine owns the state vector. The initial opening comes from the hydraulic balance. */
export function initializeGovernor(
  opening: number, speed: number, settings: Partial<GovernorInputs> = {}, level: Level = 'L3',
): GovernorStart {
  const inputs = { ...defaults, gateCommand: opening, ...settings };
  const validation = validateParameters(inputs, { level });
  if (!validation.ok) return { ok: false, reason: validation.errors.map(e => e.key + ' ' + e.reason).join(' ') };
  if (!Number.isFinite(opening) || opening < minimumOpening(level) || opening > 1) {
    return { ok: false, reason: '导叶初始开度超出模型范围。' };
  }
  return speedProtection(speed) ?? engage(inputs, level, opening, speed);
}

/** Track the actual gate on transfer and seed the derivative filter from the current measurement. */
export function switchGovernor(
  config: GovernorConfig, state: GovernorState, speed: number, governorMode: Mode,
): GovernorStart {
  if (config.governorMode === governorMode) return { ok: true, config, state };
  const { level, ...inputs } = config;
  return initializeGovernor(state[0], speed, { ...inputs, governorMode, gateCommand: state[0] }, level);
}

/** M11. Recalculate the command and the active limits at every RK stage. */
export function evaluateGovernor(config: GovernorConfig, state: GovernorState, speed: number) {
  const protection = speedProtection(speed);
  if (protection) return protection;
  const [opening, integral, filteredSpeed] = state;
  const {
    governorMode, gateBias, gateCommand, speedReference, governorDroop, gateTimeConstant,
    gateOpenRate, gateCloseRate, govKp, govKi, govKd, govTf,
  } = config;
  const minimum = minimumOpening(config.level);
  if (!Number.isFinite(opening) || opening < minimum || opening > 1 || !Number.isFinite(integral)) {
    return { ok: false as const, reason: '导叶开度或调速积分状态无效。' };
  }
  if (speedProtection(filteredSpeed)) {
    return { ok: false as const, reason: '滤波速度须在 0.50～1.30 pu 内。' };
  }
  const error = speedReference - speed;
  const pid = governorMode === 'pid';
  const filterRate = pid ? (speed - filteredSpeed) / govTf : 0;
  let rawTarget = gateCommand;
  if (governorMode === 'droop') rawTarget = gateBias + error / governorDroop;
  if (pid) rawTarget = gateBias + govKp * error + govKi * integral - govKd * filterRate;
  if (!Number.isFinite(rawTarget)) return { ok: false as const, reason: '导叶指令超出数值范围。' };
  const target = Math.max(minimum, Math.min(1, rawTarget));
  const requestedRate = (target - opening) / gateTimeConstant;
  const rate = Math.max(-gateCloseRate, Math.min(gateOpenRate, requestedRate));
  const blocked = (error > 0 && (rawTarget >= 1 || requestedRate >= gateOpenRate))
    || (error < 0 && (rawTarget <= minimum || requestedRate <= -gateCloseRate));
  return {
    ok: true as const,
    derivatives: [rate, pid && !blocked ? error : 0, filterRate] as const,
    algebraic: {
      gateOpening: opening, govIntegral: integral, governorFilteredSpeed: filteredSpeed,
      target, rawTarget, requestedRate, minimum, gateOpenRate, gateCloseRate,
    },
  };
}

// Splitting the step updates the active branch without resetting the gate, filter or integral.
function splitLimit(id: string, guard: ModelLimit['guard']): ModelLimit {
  return { id, direction: 'either', guard, handle: () => ({ ok: true }) };
}

export const governorLimits: readonly ModelLimit[] = [
  splitLimit('gate-upper', p => Number(p.algebraic.rawTarget) - 1),
  splitLimit('gate-lower', p => Number(p.algebraic.rawTarget) - Number(p.algebraic.minimum)),
  splitLimit('gate-opening-rate', p => Number(p.algebraic.requestedRate) - Number(p.algebraic.gateOpenRate)),
  splitLimit('gate-closing-rate', p => Number(p.algebraic.requestedRate) + Number(p.algebraic.gateCloseRate)),
];
