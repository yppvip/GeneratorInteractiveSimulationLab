import { magnitude, type Complex } from '../../sim/math/complex';

export const origin = 120;
export const plotRadius = 96;

/** Uniform scale on both axes. Positive imaginary and reactive values point up. */
export function projectVector(value: Complex, scale: number) {
  const factor = plotRadius / (scale || 1);
  return { x: origin + factor * value.re, y: origin - factor * value.im };
}

export function phasorCoordinates(voltage: Complex, current: Complex) {
  const scale = Math.max(magnitude(voltage), magnitude(current));
  return { voltage: projectVector(voltage, scale), current: projectVector(current, scale) };
}
