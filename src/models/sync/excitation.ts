import {
  defaultBaseParameters, parameterSchema, validateParameters, type ParameterInputs,
} from '../../sim/contracts/parameters';
import { createPerUnitBase } from '../../sim/math/perUnit';

export type ExcitationInputs = Pick<ParameterInputs,
  'baseLineVoltage' | 'baseFrequency' | 'turnsPerPhase' | 'windingFactor' | 'fieldCurrentCommand'
>;

const defaults: ExcitationInputs = Object.freeze({
  baseLineVoltage: parameterSchema.baseLineVoltage.defaultValue,
  baseFrequency: parameterSchema.baseFrequency.defaultValue,
  turnsPerPhase: parameterSchema.turnsPerPhase.defaultValue,
  windingFactor: parameterSchema.windingFactor.defaultValue,
  fieldCurrentCommand: parameterSchema.fieldCurrentCommand.defaultValue,
});

/** Calibrate peak pole flux from the rated open-circuit phase RMS voltage. */
export function calculateExcitation(inputs: Partial<ExcitationInputs> = {}) {
  const values = { ...defaults, ...inputs };
  const validation = validateParameters(values);
  if (!validation.ok) throw new RangeError(validation.errors.map(error => error.key + ' ' + error.reason).join(' '));
  const { baseLineVoltage, baseFrequency, turnsPerPhase, windingFactor, fieldCurrentCommand } = values;
  const { phaseVoltageBase } = createPerUnitBase({ ...defaultBaseParameters, baseLineVoltage, baseFrequency });
  const fluxBase = Math.SQRT2 * phaseVoltageBase / (2 * Math.PI * baseFrequency * turnsPerPhase * windingFactor);
  const currentPu = fieldCurrentCommand / parameterSchema.fieldCurrentBase.defaultValue;
  // expm1 keeps the small increment above the knee accurate.
  const fluxPu = currentPu <= 1 ? currentPu : 1 - 0.5 * Math.expm1(-2 * (currentPu - 1));
  return Object.freeze({ fieldCurrent: fieldCurrentCommand, fluxBase, fluxPu, poleFlux: fluxBase * fluxPu });
}
