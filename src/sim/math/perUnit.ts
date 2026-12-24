import { complex, scale, type Complex } from './complex';

export interface BaseParameters {
  readonly basePower: number; // MVA, three-phase
  readonly baseLineVoltage: number; // kV, line RMS
  readonly baseFrequency: number; // Hz
  readonly polePairs: number;
  readonly inertiaConstant: number; // s
}

function finite(value: number): number {
  if (!Number.isFinite(value)) throw new RangeError('换算量必须有限。');
  return value;
}

function positive(value: number): number {
  if (!(finite(value) > 0)) throw new RangeError('基准量必须为正。');
  return value;
}

function poles(value: number): number {
  if (!Number.isSafeInteger(value) || value < 1) throw new RangeError('极对数必须为正整数。');
  return value;
}

export function toPerUnit(siValue: number, siBase: number): number {
  return finite(finite(siValue) / positive(siBase));
}

export function fromPerUnit(perUnit: number, siBase: number): number {
  return finite(finite(perUnit) * positive(siBase));
}

export function phasorToPerUnit(siValue: Complex, siBase: number): Complex {
  return complex(toPerUnit(siValue.re, siBase), toPerUnit(siValue.im, siBase));
}

export function phasorFromPerUnit(perUnit: Complex, siBase: number): Complex {
  return scale(perUnit, positive(siBase));
}

export function synchronousSpeedRpm(frequencyHz: number, polePairs: number): number {
  return finite(60 * finite(frequencyHz) / poles(polePairs));
}

export function frequencyFromRpm(rpm: number, polePairs: number): number {
  return finite(finite(rpm) * poles(polePairs) / 60);
}

export function mechanicalToElectrical(angleRad: number, polePairs: number): number {
  return finite(finite(angleRad) * poles(polePairs));
}

export function electricalToMechanical(angleRad: number, polePairs: number): number {
  return finite(finite(angleRad) / poles(polePairs));
}

export function referenceAngle(mechanicalRad: number, polePairs: number): number {
  return mechanicalToElectrical(mechanicalRad, polePairs) - Math.PI / 2;
}

export function degreesToRadians(degrees: number): number {
  return finite(finite(degrees) * (Math.PI / 180));
}

export function radiansToDegrees(radians: number): number {
  return finite(finite(radians) * (180 / Math.PI));
}

export function wrapAngle(angleRad: number): number {
  const angle = finite(angleRad) % (2 * Math.PI);
  if (angle > Math.PI) return angle - 2 * Math.PI;
  if (angle < -Math.PI) return angle + 2 * Math.PI;
  return angle;
}

/** Convert dictionary units once. All returned bases use SI, except the explicit rpm reading. */
export function createPerUnitBase(input: BaseParameters) {
  const powerBase = positive(positive(input.basePower) * 1e6);
  const lineVoltageBase = positive(positive(input.baseLineVoltage) * 1e3);
  const frequencyBase = positive(input.baseFrequency);
  const phaseVoltageBase = positive(lineVoltageBase / Math.sqrt(3));
  const currentBase = positive(powerBase / (Math.sqrt(3) * lineVoltageBase));
  const impedanceBase = positive(lineVoltageBase ** 2 / powerBase);
  const ratedSpeedRpm = positive(synchronousSpeedRpm(frequencyBase, input.polePairs));
  const shaftSpeedBase = positive(2 * Math.PI * frequencyBase / input.polePairs);
  const torqueBase = positive(powerBase / shaftSpeedBase);
  const shaftInertia = positive(2 * positive(input.inertiaConstant) * powerBase / shaftSpeedBase ** 2);
  return Object.freeze({
    powerBase, lineVoltageBase, frequencyBase, phaseVoltageBase, currentBase,
    impedanceBase, ratedSpeedRpm, shaftSpeedBase, torqueBase, shaftInertia,
  });
}
