import { parameterSchema, validateParameters, type ParameterInputs } from '../../sim/contracts/parameters';
import {
  electricalToMechanical, frequencyFromRpm, mechanicalToElectrical, referenceAngle, synchronousSpeedRpm, wrapAngle,
} from '../../sim/math/perUnit';

export type SyncKinematicsInputs = Pick<ParameterInputs, 'polePairs' | 'baseFrequency' | 'shaftSpeedCommand'>;

/** A new pole count starts a new scene at the rated speed and zero reference phase. */
export function initialKinematics(polePairs: number, baseFrequency: number = parameterSchema.baseFrequency.defaultValue) {
  const validation = validateParameters({ polePairs, baseFrequency });
  if (!validation.ok) throw new RangeError(validation.errors.map(error => error.key + ' ' + error.reason).join(' '));
  return Object.freeze({
    polePairs, baseFrequency,
    shaftSpeedCommand: synchronousSpeedRpm(baseFrequency, polePairs),
    rotorAngle: electricalToMechanical(Math.PI / 2, polePairs),
  });
}

/** Continuous radians for the model. Only the display phase is folded. */
export function calculateKinematics(inputs: SyncKinematicsInputs, rotorAngle: number) {
  const { polePairs, baseFrequency, shaftSpeedCommand } = inputs;
  const validation = validateParameters({ polePairs, baseFrequency, shaftSpeedCommand });
  if (!validation.ok) throw new RangeError(validation.errors.map(error => error.key + ' ' + error.reason).join(' '));
  const synchronousSpeed = synchronousSpeedRpm(baseFrequency, polePairs);
  const machineFrequency = frequencyFromRpm(shaftSpeedCommand, polePairs);
  const electricalAngle = mechanicalToElectrical(rotorAngle, polePairs);
  const phase = referenceAngle(rotorAngle, polePairs);
  return Object.freeze({
    poleCount: 2 * polePairs,
    synchronousSpeed,
    shaftSpeed: shaftSpeedCommand,
    rotorSpeedPu: shaftSpeedCommand / synchronousSpeed,
    angularSpeed: 2 * Math.PI * shaftSpeedCommand / 60,
    machineFrequency,
    rotorAngle,
    electricalAngle,
    referenceAngle: phase,
    displayPhase: wrapAngle(phase),
  });
}
