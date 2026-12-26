import { describe, expect, test } from 'vitest';
import { calculateOpenCircuit, openCircuitModel } from '../../src/models/sync/openCircuit';
import { ModelRegistry, SimulationEngine } from '../../src/sim/core/engine';
import { complex } from '../../src/sim/math/complex';
import { instantaneousABC } from '../../src/sim/math/threePhase';

describe('TC-M06 空载基波', () => {
  test('额定相 RMS、线 RMS 和内部电动势使用同一磁通标定', () => {
    const result = calculateOpenCircuit();
    expect(result.phaseRms).toBeCloseTo(3637.306695894642, 8);
    expect(result.terminalLineRms).toBe(6300);
    expect(result.internalEmf).toEqual({ re: 1, im: 0 });
    expect(result.phaseRms).toBeCloseTo(Math.SQRT2 * Math.PI * 50 * 100 * 0.95 * result.poleFlux, 9);
  });

  test.each([
    [{ fieldCurrentCommand: 0 }, 0],
    [{ shaftSpeedCommand: 0 }, 0],
    [{ fieldCurrentCommand: 200 }, 1.4323323583816936],
    [{ shaftSpeedCommand: 125, fieldCurrentCommand: 50 }, 0.25],
    [{ polePairs: 6, shaftSpeedCommand: 250 }, 0.5],
    [{ polePairs: 4, baseFrequency: 60, baseLineVoltage: 10 }, 1],
  ] as const)('空载参数 %j 对应 %f pu', (inputs, expected) => {
    const result = calculateOpenCircuit(inputs);
    expect(result.internalEmf.re).toBeCloseTo(expected, 13);
    const voltage = 'baseLineVoltage' in inputs ? inputs.baseLineVoltage : 6.3;
    expect(result.terminalLineRms).toBeCloseTo(expected * voltage * 1000, 8);
  });

  test('转速及励磁命令在边界改变幅值，机械角保持连续，开路电流与功率为零', () => {
    const registry = new ModelRegistry();
    registry.register(openCircuitModel);
    const engine = new SimulationEngine(registry, {
      runId: 'open', modelId: openCircuitModel.id, modelVersion: '1', now: () => 0,
    });
    engine.singleStep();
    const previous = engine.snapshot.frame!;
    expect(previous.data).toMatchObject({
      terminalVoltage: { re: 1, im: 0 }, terminalCurrent: { re: 0, im: 0 },
      phaseCurrents: [0, 0, 0], activePower: 0, reactivePower: 0, apparentPower: 0,
      powerFactor: null, voltageCurrentPhase: null,
    });
    engine.schedule({
      ...engine.identity, targetTick: 1, seq: 1,
      patch: { shaftSpeedCommand: 0, fieldCurrentCommand: 200 },
    });
    expect(engine.applyBoundary().ok).toBe(true);
    expect(engine.snapshot.frame?.data.rotorAngle).toBe(previous.data.rotorAngle);
    expect(engine.snapshot.frame?.data.phaseVoltages).toEqual([0, 0, 0]);
    expect(engine.snapshot.frame?.data.poleFlux).toBeGreaterThan(0);
    engine.singleStep();
    expect(engine.snapshot.frame?.data.rotorAngle).toBe(previous.data.rotorAngle);
    engine.reset();
    expect(engine.snapshot.frame?.data.terminalLineRms).toBe(6300);
  });
});

describe('TC-M07 正序三相瞬时量', () => {
  test('50 Hz 单周期 360 点，三相和为零，正序相邻峰值相隔 120°', () => {
    const base = calculateOpenCircuit();
    const samples = Array.from({ length: 360 }, (_, i) => {
      const t = i / (360 * base.machineFrequency);
      const point = calculateOpenCircuit({}, base.rotorAngle + base.angularSpeed * t);
      return instantaneousABC(complex(point.phaseRms), point.referenceAngle);
    });
    const phases = [0, 1, 2].map(k => samples.map(row => row[k]));
    expect(phases.map(phase => phase.indexOf(Math.max(...phase)))).toEqual([0, 120, 240]);
    for (const phase of phases) {
      const rms = Math.sqrt(phase.reduce((sum, value) => sum + value ** 2, 0) / phase.length);
      expect(Math.abs(rms / base.phaseRms - 1)).toBeLessThan(0.001);
    }
    for (const [a, b, c] of samples) expect(Math.abs(a + b + c)).toBeLessThan(1e-10);
    const end = calculateOpenCircuit({}, base.rotorAngle + base.angularSpeed * 0.02);
    expect(end.referenceAngle).toBeCloseTo(2 * Math.PI, 12);
    const first = samples[0];
    const last = instantaneousABC(complex(end.phaseRms), end.referenceAngle);
    last.forEach((value, index) => expect(value).toBeCloseTo(first[index], 9));
  });

  test('复相量保留相角，初角处的 A 相与磁链导数符号一致', () => {
    expect(instantaneousABC(complex(0, 1), Math.PI / 2)[0]).toBeCloseTo(-Math.SQRT2, 12);
    const point = calculateOpenCircuit({}, Math.PI / 24);
    const abc = instantaneousABC(complex(point.phaseRms), point.referenceAngle);
    expect(abc[0]).toBeCloseTo(Math.SQRT2 * point.phaseRms, 10);
    expect(abc[1]).toBeCloseTo(-abc[0] / 2, 10);
    expect(abc[2]).toBeCloseTo(-abc[0] / 2, 10);
  });
});
