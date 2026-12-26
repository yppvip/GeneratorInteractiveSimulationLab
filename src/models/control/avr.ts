import type { ModelLimit, ModelResult } from '../../sim/contracts/model';
import { parameterSchema, validateParameters, type ParameterInputs } from '../../sim/contracts/parameters';
import { magnitude, type Complex } from '../../sim/math/complex';

type AvrInputs = Pick<ParameterInputs,
  'avrMode' | 'fieldCurrentCommand' | 'avrGain' | 'voltageFilterTime' | 'fieldTime'
> & Partial<Pick<ParameterInputs, 'voltageReference'>>;

export type AvrState = readonly [voltageMeasured: number, fieldCurrentPu: number];
export type AvrConfig = Readonly<AvrInputs & { fieldBias: number }>;
type AvrStart = ModelResult<{ config: AvrConfig; state: AvrState }>;

const fieldBase = parameterSchema.fieldCurrentBase.defaultValue;
const maxFieldPu = parameterSchema.fieldCurrent.max / fieldBase;
const defaults = {
  avrMode: parameterSchema.avrMode.defaultValue,
  avrGain: parameterSchema.avrGain.defaultValue,
  voltageFilterTime: parameterSchema.voltageFilterTime.defaultValue,
  fieldTime: parameterSchema.fieldTime.defaultValue,
};

function stateInRange([measured, currentPu]: AvrState) {
  return Number.isFinite(measured) && measured >= 0 && Number.isFinite(currentPu) && currentPu >= 0 && currentPu <= maxFieldPu;
}

function engage(inputs: AvrInputs, state: AvrState): AvrStart {
  if (!stateInRange(state)) return { ok: false, reason: '滤波电压或场电流状态越界。' };
  const [measured, currentPu] = state;
  const validation = validateParameters(inputs);
  if (!validation.ok) return { ok: false, reason: validation.errors.map(e => e.key + ' ' + e.reason).join(' ') };
  const { min, max } = parameterSchema.voltageReference;
  const reference = inputs.voltageReference ?? (measured >= min && measured <= max ? measured : undefined);
  if (inputs.avrMode === 'manual') {
    return { ok: true, config: { ...inputs, voltageReference: reference, fieldBias: currentPu }, state };
  }
  if (reference === undefined) return { ok: false, reason: '自动励磁需要 0.70～1.20 pu 的电压参考。' };
  const bias = currentPu - inputs.avrGain * (reference - measured);
  if (bias < -1e-12 || bias > maxFieldPu + 1e-12) {
    return { ok: false, reason: '无扰接入所需的励磁偏置超出场电流范围，请调整电压参考。' };
  }
  return {
    ok: true, state,
    config: { ...inputs, voltageReference: reference, fieldBias: Math.max(0, Math.min(maxFieldPu, bias)) },
  };
}

/** M12. The initial phase RMS phasor is in pu and the actual field current is in amperes. */
export function initializeAvr(terminalVoltage: Complex, fieldCurrent: number, settings: Partial<AvrInputs> = {}): AvrStart {
  const validation = validateParameters({ terminalVoltage, fieldCurrent }, { edit: 'readonly' });
  if (!validation.ok) return { ok: false, reason: validation.errors.map(e => e.key + ' ' + e.reason).join(' ') };
  const measured = magnitude(terminalVoltage);
  return engage({ ...defaults, fieldCurrentCommand: fieldCurrent, ...settings }, [measured, fieldCurrent / fieldBase]);
}

/** A rejected transfer leaves the previous mode and both continuous states with the caller. */
export function switchAvr(config: AvrConfig, state: AvrState, avrMode: AvrInputs['avrMode']): AvrStart {
  if (config.avrMode === avrMode) return { ok: true, config, state };
  const { avrGain, voltageFilterTime, fieldTime, voltageReference } = config;
  return engage({
    avrGain, voltageFilterTime, fieldTime, avrMode, fieldCurrentCommand: state[1] * fieldBase,
    ...(voltageReference === undefined ? {} : { voltageReference }),
  }, state);
}

/** Supply the terminal phasor freshly solved for each RK stage. */
export function evaluateAvr(config: AvrConfig, state: AvrState, terminalVoltage: Complex) {
  const [voltageMeasured, currentPu] = state;
  if (!stateInRange(state)) {
    return { ok: false as const, reason: '滤波电压或场电流状态越界。' };
  }
  const voltageRate = (magnitude(terminalVoltage) - voltageMeasured) / config.voltageFilterTime;
  const rawFieldCommandPu = config.avrMode === 'manual'
    ? config.fieldCurrentCommand / fieldBase
    : config.fieldBias + config.avrGain * (config.voltageReference! - voltageMeasured);
  if (!Number.isFinite(voltageRate) || !Number.isFinite(rawFieldCommandPu)) {
    return { ok: false as const, reason: '励磁计算超出数值范围。' };
  }
  const fieldCommandPu = Math.max(0, Math.min(maxFieldPu, rawFieldCommandPu));
  // The engine's algebraic channels are numeric. -1 and +1 identify the active current bound.
  const fieldLimit = rawFieldCommandPu < 0 ? -1 : rawFieldCommandPu > maxFieldPu ? 1 : 0;
  return {
    ok: true as const,
    derivatives: [voltageRate, (fieldCommandPu - currentPu) / config.fieldTime] as const,
    algebraic: {
      voltageMeasured, fieldCurrent: currentPu * fieldBase, fieldBias: config.fieldBias,
      rawFieldCommandPu, fieldCommandPu, fieldLimit,
    },
  };
}

/** Current command crossings change the derivative branch, leaving both states continuous. */
export const avrLimits: readonly ModelLimit[] = [
  {
    id: 'field-lower', direction: 'either',
    guard: point => Number(point.algebraic.rawFieldCommandPu), handle: () => ({ ok: true }),
  },
  {
    id: 'field-upper', direction: 'either',
    guard: point => Number(point.algebraic.rawFieldCommandPu) - maxFieldPu, handle: () => ({ ok: true }),
  },
];
