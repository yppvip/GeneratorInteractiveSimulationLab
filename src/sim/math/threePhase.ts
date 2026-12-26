import { fromPolar, multiply, type Complex } from './complex';
import { wrapAngle } from './perUnit';

/** Positive sequence, phase-to-neutral RMS phasor in SI, instantaneous ABC in the same unit. */
export function instantaneousABC(phasor: Complex, referenceRad: number): readonly [number, number, number] {
  const phase = wrapAngle(referenceRad);
  if (phasor.re === 0 && phasor.im === 0) return Object.freeze([0, 0, 0]);
  const peak = multiply(phasor, fromPolar(Math.SQRT2, phase));
  const quadrature = Math.sqrt(3) * peak.im / 2;
  return Object.freeze([peak.re, -peak.re / 2 + quadrature, -peak.re / 2 - quadrature]);
}
