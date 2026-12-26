import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import { complex, fromPolar } from '../../src/sim/math/complex';
import { instantaneousABC } from '../../src/sim/math/threePhase';
import { sampleWaveform, SAMPLES_PER_CYCLE } from '../../src/sim/math/waveform';
import { PhaseWaveform } from '../../src/ui/charts/PhaseWaveform';

test('TC-M07 50 Hz 的 20 ms 周期，正序相邻峰值相差 120°', () => {
  const { samples, period } = sampleWaveform(complex(100), 50, 0);
  expect(period).toBe(0.02);
  expect(samples[0].offsetSeconds).toBe(-0.01);
  expect(samples.at(-1)?.offsetSeconds).toBe(0.01);
  expect(samples[SAMPLES_PER_CYCLE / 2].offsetSeconds).toBe(0);
  const phases = [0, 1, 2].map(k => samples.slice(0, -1).map(row => row.abc[k]));
  const peaks = phases.map(v => v.indexOf(Math.max(...v)));
  expect(peaks).toEqual([96, 160, 32]);
  for (const values of phases) {
    const rms = Math.sqrt(values.reduce((sum, x) => sum + x ** 2, 0) / values.length);
    expect(Math.abs(rms / 100 - 1)).toBeLessThan(0.001);
  }
});

test.each([1, 3, 5])('窗口 %i 个周期的中心样本对应快照，相角跨圈不改变波形', cycles => {
  const phasor = fromPolar(120, -Math.PI / 6);
  const phase = 2 * Math.PI * 100 + Math.PI / 4;
  const { samples } = sampleWaveform(phasor, 60, phase, cycles);
  expect(samples).toHaveLength(cycles * 192 + 1);
  expect(samples[cycles * 96].abc).toEqual(instantaneousABC(phasor, phase));
  expect(samples[0].offsetSeconds).toBeCloseTo(-cycles / 120, 14);
  expect(samples.at(-1)?.offsetSeconds).toBeCloseTo(cycles / 120, 14);
  expect(samples.every(row => Math.abs(row.abc[0] + row.abc[1] + row.abc[2]) < 1e-11)).toBe(true);
});

test('电流相量滞后 90° 时峰值相对电压延迟四分之一周期', () => {
  const voltage = sampleWaveform(complex(100), 50, 0);
  const current = sampleWaveform(complex(0, -2), 50, 0);
  expect(current.samples[144].abc[0]).toBeCloseTo(2 * Math.SQRT2, 12);
  expect(current.samples[144].offsetSeconds - voltage.samples[96].offsetSeconds).toBeCloseTo(0.005, 12);
});

test('拒绝非法窗长、零频率和非有限相位', () => {
  for (const cycles of [0, 1.5, 6]) expect(() => sampleWaveform(complex(1), 50, 0, cycles)).toThrow();
  expect(() => sampleWaveform(complex(1), 0, 0)).toThrow();
  expect(() => sampleWaveform(complex(1), 50, Infinity)).toThrow();
});

test('开路电流为零时游标显示三个零值，零速场景提示无周期', () => {
  const props = { quantity: '电流' as const, phasor: complex(0), referenceRad: 0, tick: 5, simulatedTime: 0.01 };
  const markup = renderToStaticMarkup(createElement(PhaseWaveform, { ...props, frequencyHz: 50 }));
  expect(markup.match(/0.00 A/g)).toHaveLength(3);
  expect(markup).toContain('aria-label="电流游标"');
  expect(markup).toContain('data-tick="5"');
  expect(markup).not.toMatch(/NaN|Infinity/);
  const stopped = renderToStaticMarkup(createElement(PhaseWaveform, { ...props, frequencyHz: 0 }));
  expect(stopped).toContain('零频率时无周期波形');
});
