import type { ModelDescriptor } from '../../sim/contracts/model';
import {
  defaultBaseParameters, parameterDefaults, parameterSchema, validateParameters, type ParameterInputs,
} from '../../sim/contracts/parameters';
import type { SimulationScene } from '../../sim/contracts/worker';
import { add, complex, conjugate, divide, magnitude, multiply, scale, type Complex } from '../../sim/math/complex';
import { createPerUnitBase, synchronousSpeedRpm } from '../../sim/math/perUnit';
import { infiniteBus } from '../network/infiniteBus';
import { measureTerminal } from '../network/measurements';

const parameters = [
  'machineKind', 'connectionMode', 'basePower', 'baseLineVoltage', 'baseFrequency', 'polePairs',
  'gridFrequency', 'gridLineVoltage', 'gridInitialPhase', 'inductionSpeedCommand',
  'inductionStatorR', 'inductionStatorX', 'inductionRotorR', 'inductionRotorX', 'inductionMagnetizingX',
] as const;
export type CageInputs = Pick<ParameterInputs, typeof parameters[number]>;
const preset = { machineKind: 'cage', connectionMode: 'grid' } as const;
const dictionary = parameterDefaults('cage');
const defaults = { ...Object.fromEntries(parameters.map(key => [key, dictionary[key]])), ...preset } as CageInputs;
const gridOnly = '鼠笼稳态模型仅支持强网工况。';

/** M13. The T circuit is connected directly to the stiff bus in its rotating reference frame. */
export function solveCage(inputs: Partial<CageInputs> = {}, time = 0) {
  const values = { ...defaults, ...inputs };
  const checked = validateParameters(values, { level: 'L2' });
  if (!checked.ok) throw new RangeError(checked.errors.map(error => error.key + ' ' + error.reason).join(' '));
  if (values.machineKind !== 'cage' || values.connectionMode !== 'grid') {
    throw new RangeError(gridOnly);
  }
  const { polePairs, inductionSpeedCommand: shaftSpeed, inductionStatorR: r1, inductionRotorR: r2,
    inductionStatorX, inductionRotorX, inductionMagnetizingX } = values;
  const { gridPhase, gridVoltage, gridFrequency, frequencyPu } = infiniteBus(time, values);
  const synchronousSpeed = synchronousSpeedRpm(gridFrequency, polePairs);
  // The input range is checked first. Clamp only endpoint rounding at ±0.10.
  const slip = Math.max(parameterSchema.slip.min,
    Math.min(parameterSchema.slip.max, (synchronousSpeed - shaftSpeed) / synchronousSpeed));
  const rotorFrequency = Math.abs(slip) * gridFrequency;
  const x1 = inductionStatorX * frequencyPu;
  const x2 = inductionRotorX * frequencyPu;
  const xm = inductionMagnetizingX * frequencyPu;

  const rotorAdmittance = divide(complex(slip), complex(r2, slip * x2));
  const magnetizingAdmittance = complex(0, -1 / xm);
  const parallelImpedance = divide(complex(1), add(magnetizingAdmittance, rotorAdmittance));
  const inputCurrent = divide(gridVoltage, add(complex(r1, x1), parallelImpedance));
  const airGapVoltage = multiply(parallelImpedance, inputCurrent);
  const referredRotorCurrent = multiply(airGapVoltage, rotorAdmittance);
  const magnetizingCurrent = multiply(airGapVoltage, magnetizingAdmittance);
  const terminalCurrent = scale(inputCurrent, -1);
  const power = multiply(gridVoltage, conjugate(terminalCurrent));
  // Positive gap power flows from stator to rotor. This form is continuous at synchronous speed.
  const airGapPower = multiply(airGapVoltage, conjugate(referredRotorCurrent)).re;
  const statorCopperLoss = r1 * magnitude(inputCurrent) ** 2;
  const rotorCopperLoss = r2 * magnitude(referredRotorCurrent) ** 2;
  const convertedPower = (1 - slip) * airGapPower;
  const magnetizingReactivePower = magnitude(airGapVoltage) ** 2 / xm;
  const residual = power.re + statorCopperLoss + rotorCopperLoss + convertedPower;
  if (Math.abs(residual) > 1e-9) throw new RangeError('鼠笼机功率与铜损账本不闭合。');
  return {
    gridPhase, gridVoltage, terminalVoltage: gridVoltage, terminalCurrent, machineFrequency: gridFrequency,
    shaftSpeed, synchronousSpeed, slip, rotorFrequency, inputCurrent, rotorAdmittance, parallelImpedance,
    airGapVoltage, magnetizingCurrent, referredRotorCurrent, activePu: power.re, reactivePu: power.im,
    airGapPower, statorCopperLoss, rotorCopperLoss, convertedPower, magnetizingReactivePower,
    powerDirection: Math.sign(power.re),
  };
}

export const cageModel: ModelDescriptor = {
  id: 'induction-cage', version: '1', level: 'L2', parameters,
  capabilities: ['shaft', 'three-phase', 'induction'],
  channels: [
    'gridPhase', 'gridVoltage', 'terminalVoltage', 'terminalCurrent', 'terminalLineRms', 'machineFrequency',
    'shaftSpeed', 'rotorAngle', 'synchronousSpeed', 'slip', 'rotorFrequency', 'referredRotorCurrent', 'activePower',
    'reactivePower', 'apparentPower', 'powerFactor', 'voltageCurrentPhase', 'airGapPower', 'rotorCopperLoss', 'convertedPower',
  ],
  initialize: inputs => inputs.machineKind === 'cage' && inputs.connectionMode === 'grid'
    ? { ok: true, state: [], discrete: { angleAtChange: 0, timeAtChange: 0 } }
    : { ok: false, reason: gridOnly },
  evaluate: (time, _state, { inputs, discrete }) => {
    const point = solveCage(inputs, time);
    // Piecewise constant speed gives an analytic angle without a new integration state.
    const rotorAngle = Number(discrete.angleAtChange) + 2 * Math.PI * point.shaftSpeed / 60
      * (time - Number(discrete.timeAtChange));
    return { ok: true, derivatives: [], algebraic: { ...point, rotorAngle } };
  },
  handleEvent: (_event, checkpoint, inputs) => inputs.connectionMode === 'grid'
    ? { ok: true, discrete: { angleAtChange: Number(checkpoint.algebraic.rotorAngle), timeAtChange: checkpoint.time } }
    : { ok: false, reason: gridOnly },
  observe: ({ context: { inputs }, algebraic: a }) => {
    const terminalVoltage = a.terminalVoltage as Complex;
    const terminalCurrent = a.terminalCurrent as Complex;
    const base = createPerUnitBase({ ...defaultBaseParameters, ...inputs });
    const { terminalLineRms, activePower, reactivePower, apparentPower, powerFactor, voltageCurrentPhase } =
      measureTerminal(terminalVoltage, terminalCurrent, base);
    return {
      ok: true, data: {
        gridPhase: Number(a.gridPhase), gridVoltage: a.gridVoltage as Complex, terminalVoltage, terminalCurrent,
        terminalLineRms, activePower, reactivePower, apparentPower, powerFactor, voltageCurrentPhase,
        machineFrequency: Number(a.machineFrequency), shaftSpeed: Number(a.shaftSpeed), rotorAngle: Number(a.rotorAngle),
        synchronousSpeed: Number(a.synchronousSpeed), slip: Number(a.slip), rotorFrequency: Number(a.rotorFrequency),
        referredRotorCurrent: a.referredRotorCurrent as Complex, airGapPower: Number(a.airGapPower),
        rotorCopperLoss: Number(a.rotorCopperLoss), convertedPower: Number(a.convertedPower),
      },
    };
  },
};

export const cageScene: SimulationScene = { modelId: cageModel.id, modelVersion: cageModel.version, inputs: preset };
