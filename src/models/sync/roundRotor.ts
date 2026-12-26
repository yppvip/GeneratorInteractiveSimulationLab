import { parameterSchema, validateParameters, type ParameterInputs } from '../../sim/contracts/parameters';
import { add, complex, divide, magnitude, multiply, type Complex } from '../../sim/math/complex';

export type RoundRotorInputs = Pick<ParameterInputs, 'statorResistance' | 'synchronousReactance'>;
export const MIN_IMPEDANCE_PU = 1e-8;

/** M03 positive-sequence phase RMS in pu, current positive out of the generator. */
export function solveRoundRotor(
  internalEmf: Complex, loadImpedance: Complex | null, frequencyPu: number,
  inputs: Partial<RoundRotorInputs> = {},
) {
  const {
    statorResistance = parameterSchema.statorResistance.defaultValue,
    synchronousReactance = parameterSchema.synchronousReactance.defaultValue,
  } = inputs;
  const result = validateParameters({ statorResistance, synchronousReactance });
  if (!result.ok) throw new RangeError(result.errors.map(error => error.key + ' ' + error.reason).join(' '));
  const emf = Object.freeze(complex(internalEmf.re, internalEmf.im));
  if (!Number.isFinite(frequencyPu) || frequencyPu < 0) throw new RangeError('频率须为非负有限数。');
  const statorImpedance = Object.freeze(complex(statorResistance, synchronousReactance * frequencyPu));
  if (loadImpedance === null) {
    return Object.freeze({ statorImpedance, terminalVoltage: emf, terminalCurrent: Object.freeze(complex(0)) });
  }
  if (magnitude(loadImpedance) === 0) throw new RangeError('恒速负载实验不支持短路。');
  const total = add(statorImpedance, loadImpedance);
  const terminalCurrent = Object.freeze(divide(emf, total, MIN_IMPEDANCE_PU));
  const terminalVoltage = Object.freeze(multiply(loadImpedance, terminalCurrent));
  return Object.freeze({ statorImpedance, terminalVoltage, terminalCurrent });
}
