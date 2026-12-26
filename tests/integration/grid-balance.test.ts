import { expect, test } from 'vitest';
import { gridRhs, initializeGrid, solveGridPoint } from '../../src/models/network/gridConnected';
import { rk4Step } from '../../src/sim/core/integrator';
import { add, complex, magnitude, multiply, subtract } from '../../src/sim/math/complex';
import { referenceAngle } from '../../src/sim/math/perUnit';

const machine = { emfPu: 1.1, mechanicalPowerPu: 0.4 };

test('TC-M10 额定并网平衡点满足功角、刚度、功率及回路残差', () => {
  const { point, state } = initializeGrid(machine);
  expect(point.delta).toBeCloseTo(0.4887240164732304, 12);
  expect(point.stiffness).toBeCloseTo(0.7530304564545661, 12);
  expect(Math.abs(point.acceleratingPu)).toBeLessThan(1e-7);
  expect(state[1]).toBe(1);
  expect(referenceAngle(state[0], 12)).toBeCloseTo(point.delta, 12);
  const voltage = add(point.terminalVoltage, multiply(complex(0.02, 1.2), point.terminalCurrent));
  expect(magnitude(subtract(point.emf, voltage))).toBeLessThan(1e-8);
  expect(point.measured.electromagneticPower).toBeCloseTo(4, 12);
  expect(point.grid.activePower).toBeLessThan(4);
});

test('非额定母线频率与初相下的平衡包含增量阻尼', () => {
  const input = { ...machine, gridFrequency: 55, gridInitialPhase: 0.3, polePairs: 6 };
  const { point, state } = initializeGrid(input);
  expect(state[1]).toBeCloseTo(1.1, 12);
  expect(point.dampingPu).toBeCloseTo(0.055, 12);
  expect(point.electromagneticPu).toBeCloseTo(0.345, 12);
  expect(referenceAngle(state[0], 6) - point.gridPhase).toBeCloseTo(point.delta, 12);
  const result = gridRhs(0, state, input);
  if (!result.ok) throw new Error(result.reason);
  expect(result.derivatives[1]).toBeCloseTo(0, 11);
});

test('功角曲线在平衡点附近单调，数值斜率与解析刚度一致', () => {
  const { point } = initializeGrid(machine);
  const a = solveGridPoint(machine, point.delta - 1e-5);
  const b = solveGridPoint(machine, point.delta + 1e-5);
  expect(a.acceleratingPu).toBeGreaterThan(0);
  expect(b.acceleratingPu).toBeLessThan(0);
  expect((b.electromagneticPu - a.electromagneticPu) / 2e-5).toBeCloseTo(point.stiffness, 8);
});

test('不可行轴功率、无励磁和零刚度极限拒绝初始化', () => {
  expect(() => initializeGrid({ ...machine, mechanicalPowerPu: 1.5 })).toThrow('平衡点');
  expect(() => initializeGrid({ ...machine, emfPu: 0 })).toThrow('平衡点');
  expect(() => initializeGrid({ ...machine, statorResistance: 0, mechanicalPowerPu: 1.1 / 1.3 })).toThrow('平衡点');
});

test('小扰动引起振荡，阻尼使转速回到母线频率', () => {
  const input = { ...machine, damping: 3 };
  const initial = initializeGrid(input);
  let state: readonly number[] = [initial.state[0] + 0.02 / 12, 1];
  let deviation = 0;
  for (let tick = 0; tick < 10000; tick++) {
    const result = rk4Step({
      startTime: tick * 0.002, endTime: (tick + 1) * 0.002, state, context: input, evaluate: gridRhs,
    });
    if (!result.ok) throw new Error(result.reason);
    state = result.point.state;
    deviation = Math.max(deviation, Math.abs(state[1] - 1));
  }
  expect(deviation).toBeGreaterThan(0.0001);
  expect(state[1]).toBeCloseTo(1, 5);
  expect(referenceAngle(state[0], 12) - 2000 * Math.PI).toBeCloseTo(initial.point.delta, 3);
});

test('功角越过失步阈值时返回故障', () => {
  expect(gridRhs(0, [Math.PI / 12, 1], machine)).toMatchObject({ ok: false, reason: '功角达到失步阈值。' });
});
