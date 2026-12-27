import { describe, expect, test } from 'vitest';
import { cageModel, cageScene, solveCage } from '../../src/models/induction/cageModel';
import { ModelRegistry, SimulationEngine } from '../../src/sim/core/engine';
import { add, complex, magnitude, multiply, subtract, type Complex } from '../../src/sim/math/complex';

// Independent nodal solution using R2′/s + jX2′ for nonzero slip and an open rotor at s = 0.
const cases = [
  { speed: 1470, slip: 0.02, p: -0.708222392601, q: -0.442260489933, i2: complex(0.733602885039, -0.131339058814),
    gap: 0.694278926634, stator: 0.013943465967, rotor: 0.013885578533, converted: 0.680393348101, qm: 0.291948917176 },
  { speed: 1500, slip: 0, p: -0.002054484941, q: -0.320499650738, i2: complex(0),
    gap: 0, stator: 0.002054484941, rotor: 0, converted: 0, qm: 0.308172741094 },
  { speed: 1530, slip: -0.02, p: 0.720345094170, q: -0.468269247580, i2: complex(-0.752280692921, -0.148864383522),
    gap: -0.735108557029, stator: 0.014763462858, rotor: 0.014702171141, converted: -0.749810728169, qm: 0.309118048954 },
];

function near(actual: number, expected: number) {
  expect(Math.abs(actual - expected)).toBeLessThan(1e-9);
}

function nearComplex(actual: Complex, expected: Complex) {
  near(magnitude(subtract(actual, expected)), 0);
}

describe('TC-M13 鼠笼机每相 T 型电路', () => {
  test.each(cases)('转速 $speed rpm，核对机端注入、转子电流与功率账本', reference => {
    const point = solveCage({ inductionSpeedCommand: reference.speed });
    expect(point.synchronousSpeed).toBe(1500);
    expect(point.slip).toBe(reference.slip);
    expect(point.rotorFrequency).toBe(Math.abs(reference.slip) * 50);
    near(point.activePu, reference.p);
    near(point.reactivePu, reference.q);
    nearComplex(point.referredRotorCurrent, reference.i2);
    near(point.airGapPower, reference.gap);
    near(point.statorCopperLoss, reference.stator);
    near(point.rotorCopperLoss, reference.rotor);
    near(point.convertedPower, reference.converted);
    near(point.magnetizingReactivePower, reference.qm);
    expect(point.powerDirection).toBe(Math.sign(reference.p));
    expect(point.reactivePu).toBeLessThan(0);
    nearComplex(add(point.magnetizingCurrent, point.referredRotorCurrent), point.inputCurrent);
    nearComplex(add(point.inputCurrent, point.terminalCurrent), complex(0));
    nearComplex(add(point.airGapVoltage, multiply(complex(0.02, 0.12), point.inputCurrent)), complex(1));
    near(point.activePu + point.statorCopperLoss + point.airGapPower, 0);
    near(point.airGapPower - point.rotorCopperLoss - point.convertedPower, 0);
    near(point.reactivePu + point.magnetizingReactivePower +
      0.12 * (magnitude(point.inputCurrent) ** 2 + magnitude(point.referredRotorCurrent) ** 2), 0);
  });

  test('默认超同步工况及同步点解析极限，双侧连续且无除零', () => {
    expect(solveCage()).toEqual(solveCage({ inductionSpeedCommand: 1530 }));
    const zero = solveCage({ inductionSpeedCommand: 1500 });
    expect(magnitude(zero.rotorAdmittance)).toBe(0);
    expect(magnitude(zero.referredRotorCurrent)).toBe(0);
    expect(zero.airGapPower).toBe(0);
    expect(zero.rotorCopperLoss).toBe(0);
    expect(zero.convertedPower).toBe(0);
    expect(zero.statorCopperLoss).toBeGreaterThan(0);
    for (const speed of [1500 - 1e-9, 1500 + 1e-9]) {
      const point = solveCage({ inductionSpeedCommand: speed });
      nearComplex(point.referredRotorCurrent, zero.referredRotorCurrent);
      near(point.airGapPower, 0);
      near(point.activePu, zero.activePu);
      near(point.reactivePu, zero.reactivePu);
    }
  });

  test('负滑差的机端送出阈值取决于定子损耗', () => {
    const below = solveCage({ inductionSpeedCommand: 1500.015 });
    const above = solveCage({ inductionSpeedCommand: 1500.15 });
    expect(below.slip).toBeLessThan(0);
    expect(below.airGapPower).toBeLessThan(0);
    expect(below.powerDirection).toBe(-1);
    expect(above.powerDirection).toBe(1);
    near(below.activePu, -0.001684705757);
    near(above.activePu, 0.001643509611);
    const threshold = solveCage({ inductionSpeedCommand: 1500 * (1 + 5.555822642962945e-5) });
    near(threshold.activePu, 0);
    near(threshold.airGapPower + threshold.statorCopperLoss, 0);
  });

  test('频率比缩放三项电抗，母线幅值与极对数变化保持电路方程', () => {
    const point = solveCage({ gridFrequency: 55, gridLineVoltage: 0.9, polePairs: 3,
      inductionSpeedCommand: 1122, gridInitialPhase: 0.1 }, 0.25);
    expect(point.synchronousSpeed).toBe(1100);
    expect(point.slip).toBe(-0.02);
    near(point.rotorFrequency, 1.1);
    near(point.gridPhase, 0.1 + 2 * Math.PI * 55 * 0.25);
    nearComplex(add(point.airGapVoltage, multiply(complex(0.02, 0.132), point.inputCurrent)), complex(0.9));
    nearComplex(multiply(complex(0, 3.3), point.magnetizingCurrent), point.airGapVoltage);
    nearComplex(multiply(complex(0.025, point.slip * 0.132), point.referredRotorCurrent),
      multiply(complex(point.slip), point.airGapVoltage));
    near(point.rotorCopperLoss, point.slip * point.airGapPower);
  });

  test('滑差两端可求解，越界、无效阻抗、非法转速与非强网拓扑拒绝', () => {
    for (const speed of [1350, 1650]) {
      const point = solveCage({ inductionSpeedCommand: speed });
      expect(Math.abs(point.slip)).toBe(0.1);
      expect(point.rotorFrequency).toBe(5);
    }
    const ns = 60 * 55 / 7;
    for (const ratio of [0.9, 1.1]) {
      const point = solveCage({ gridFrequency: 55, polePairs: 7, inductionSpeedCommand: ratio * ns });
      expect(Math.abs(point.slip)).toBeLessThanOrEqual(0.1);
      expect(point.rotorFrequency).toBeLessThanOrEqual(5.5);
    }
    for (const inputs of [
      { inductionSpeedCommand: 1349.999 }, { inductionSpeedCommand: 1650.001 }, { inductionSpeedCommand: NaN },
      { inductionRotorR: 0 }, { inductionStatorR: 0 }, { inductionStatorX: 0 }, { inductionRotorX: 0 },
      { inductionMagnetizingX: 0 }, { gridFrequency: 0 }, { gridLineVoltage: 1.21 }, { polePairs: 0 },
      { connectionMode: 'island' as const }, { machineKind: 'round' as const },
    ]) expect(() => solveCage(inputs)).toThrow(RangeError);
  });
});

test('电阻、电抗及供电参数边界下的电路与能量残差', () => {
  for (const [r, x, xm, fg, fb, v] of [[0.005, 0.03, 0.5, 45, 65, 0.8], [0.15, 0.5, 8, 55, 45, 1.2]]) {
    const ns = 60 * fg / 2;
    for (const ratio of [0.9, 0.99, 1, 1.01, 1.1]) {
      const point = solveCage({
        inductionStatorR: r, inductionRotorR: r, inductionStatorX: x, inductionRotorX: x,
        inductionMagnetizingX: xm, gridFrequency: fg, baseFrequency: fb, gridLineVoltage: v,
        inductionSpeedCommand: ns * ratio,
      });
      nearComplex(add(point.magnetizingCurrent, point.referredRotorCurrent), point.inputCurrent);
      nearComplex(add(point.airGapVoltage, multiply(complex(r, x * fg / fb), point.inputCurrent)), complex(v));
      near(point.activePu + point.statorCopperLoss + point.rotorCopperLoss + point.convertedPower, 0);
      near(point.rotorCopperLoss, point.slip * point.airGapPower);
      expect(point.reactivePu).toBeLessThan(0);
    }
  }
});

test('M13 注册与代数快照复用三相计量，事件改变给定转速，复位恢复初值', () => {
  const registry = new ModelRegistry();
  registry.register(cageModel);
  const engine = new SimulationEngine(registry, { ...cageScene, runId: 'cage', now: () => 0,
    inputs: { ...cageScene.inputs, basePower: 20, baseLineVoltage: 10 } });
  const initial = engine.snapshot.frame!;
  expect(initial.point.state).toEqual([]);
  expect(initial.point.derivatives).toEqual([]);
  near(initial.data.activePower!, cases[2].p * 20);
  near(initial.data.reactivePower!, cases[2].q * 20);
  near(initial.data.terminalLineRms!, 10000);
  near(initial.data.apparentPower!, Math.hypot(cases[2].p, cases[2].q) * 20);
  near(initial.data.powerFactor!, Math.abs(initial.data.activePower!) / initial.data.apparentPower!);
  near(initial.data.voltageCurrentPhase!, Math.atan2(cases[2].q, cases[2].p));
  for (const [seq, patch] of [[1, { inductionSpeedCommand: 1500 }], [2, { connectionMode: 'open' }],
    [3, { inductionSpeedCommand: 1651 }]] as const) {
    expect(engine.schedule({ ...engine.identity, seq, targetTick: 0, patch }).status).toBe('accepted');
  }
  const boundary = engine.applyBoundary();
  if (!boundary.ok) throw Error(boundary.reason);
  expect(boundary.commit.commands.map(row => row.status)).toEqual(['applied', 'rejected', 'rejected']);
  expect(engine.snapshot.frame!.data.slip).toBe(0);
  expect(engine.singleStep().accepted).toBe(true);
  near(engine.snapshot.frame!.data.gridPhase!, 2 * Math.PI * 50 * 0.002);
  expect(engine.snapshot.frame!.data.airGapPower).toBe(0);
  expect(engine.reset().accepted).toBe(true);
  expect(engine.snapshot.frame).toEqual(initial);
});
