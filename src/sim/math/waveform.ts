import type { Complex } from './complex';
import { wrapAngle } from './perUnit';
import { instantaneousABC } from './threePhase';

export const SAMPLES_PER_CYCLE = 192;

/** Reconstruct a frozen phase RMS phasor on a time axis centered at the snapshot. */
export function sampleWaveform(phasor: Complex, frequencyHz: number, referenceRad: number, cycles = 1) {
  if (!Number.isFinite(frequencyHz) || frequencyHz <= 0) throw new RangeError('周期波形须使用正频率。');
  if (!Number.isInteger(cycles) || cycles < 1 || cycles > 5) throw new RangeError('波形窗口须为 1～5 个周期。');
  const period = 1 / frequencyHz;
  const phase = wrapAngle(referenceRad);
  const segments = cycles * SAMPLES_PER_CYCLE;
  const samples = Array.from({ length: segments + 1 }, (_, index) => {
    const relativeCycles = (index - segments / 2) / SAMPLES_PER_CYCLE;
    return Object.freeze({
      offsetSeconds: relativeCycles * period,
      abc: instantaneousABC(phasor, phase + 2 * Math.PI * relativeCycles),
    });
  });
  return Object.freeze({ samples: Object.freeze(samples), period });
}
