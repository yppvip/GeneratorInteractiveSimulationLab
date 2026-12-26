import { parameterSchema, validateParameters, type ParameterInputs } from '../../sim/contracts/parameters';
import { complex, type Complex } from '../../sim/math/complex';

export type PassiveLoadInputs = Pick<ParameterInputs,
  'loadBranch' | 'loadResistance' | 'loadInductiveReactance' | 'loadCapacitiveReactance'
>;

const defaults: PassiveLoadInputs = Object.freeze({
  loadBranch: parameterSchema.loadBranch.defaultValue,
  loadResistance: parameterSchema.loadResistance.defaultValue,
  loadInductiveReactance: parameterSchema.loadInductiveReactance.defaultValue,
  loadCapacitiveReactance: parameterSchema.loadCapacitiveReactance.defaultValue,
});

/** M09 star-connected series branch in pu. Null represents an open circuit. */
export function passiveLoadImpedance(inputs: Partial<PassiveLoadInputs>, frequencyPu: number): Complex | null {
  const values = { ...defaults, ...inputs };
  const result = validateParameters(values);
  if (!result.ok) throw new RangeError(result.errors.map(error => error.key + ' ' + error.reason).join(' '));
  const { loadBranch, loadResistance, loadInductiveReactance, loadCapacitiveReactance } = values;
  if (loadBranch === 'open') return null;
  if (!Number.isFinite(frequencyPu) || frequencyPu < 0.5 || frequencyPu > 1.3) {
    throw new RangeError('带载频率须在 0.50～1.30 pu 内。');
  }
  const reactance = loadBranch === 'RL' ? loadInductiveReactance * frequencyPu
    : loadBranch === 'RC' ? -loadCapacitiveReactance / frequencyPu : 0;
  return Object.freeze(complex(loadResistance, reactance));
}
