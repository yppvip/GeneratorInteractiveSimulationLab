import { expect, test } from 'vitest';
import {
  evaluateGovernor, governorLimits, initializeGovernor, switchGovernor, type GovernorState,
} from '../../src/models/control/governor';
import { rk4Step } from '../../src/sim/core/integrator';
import { setup } from '../fixtures/rotor';

function valid<T extends { ok: boolean }>(result: T) {
  if (!result.ok) throw Error('reason' in result ? String(result.reason) : '调速器计算失败');
  return result as Extract<T, { ok: true }>;
}

test('TC-M11 平衡初值、手动模式及非零误差的调差偏置', () => {
  const initial = valid(initializeGovernor(0.4012864843, 1));
  expect(initial.config.governorMode).toBe('manual');
  expect(initial.state).toEqual([0.4012864843, 0, 1]);
  const manual = valid(evaluateGovernor(initial.config, initial.state, 0.99));
  expect(manual.derivatives).toEqual([0, 0, 0]);
  const droop = valid(initializeGovernor(0.45, 0.99, { governorMode: 'droop' }));
  expect(droop.config.gateBias).toBeCloseTo(0.25, 12);
  expect(valid(evaluateGovernor(droop.config, droop.state, 0.99)).algebraic.target).toBeCloseTo(0.45, 12);
});

test.each([0.02, 0.05, 0.1])('TC-M11 调差 R=%f，给定与负荷扰动的斜率和方向', governorDroop => {
  const { config, state } = valid(initializeGovernor(0.5, 1, { governorMode: 'droop', governorDroop }));
  const low = valid(evaluateGovernor(config, state, 0.999));
  const high = valid(evaluateGovernor(config, state, 1.001));
  expect((high.algebraic.target - low.algebraic.target) / 0.002).toBeCloseTo(-1 / governorDroop, 10);
  expect(low.derivatives[0]).toBeGreaterThan(0);
  expect(high.derivatives[0]).toBeLessThan(0);
  const reference = valid(evaluateGovernor({ ...config, speedReference: 1.001 }, state, 1));
  expect(reference.algebraic.target).toBeCloseTo(low.algebraic.target, 12);
});

test('手动、调差、PID 相互切换保留实际开度，滤波器跟踪当前转速', () => {
  let { config } = valid(initializeGovernor(0.4, 1, { govKd: 0.1 }));
  for (const mode of ['droop', 'pid', 'manual', 'pid', 'droop', 'manual'] as const) {
    const moving: GovernorState = [0.55, 0.08, 1.02];
    const next = valid(switchGovernor(config, moving, 0.99, mode));
    config = next.config;
    const { state } = next;
    expect(state).toEqual([0.55, 0, 0.99]);
    const result = valid(evaluateGovernor(config, state, 0.99));
    expect(Math.abs(result.algebraic.target - moving[0])).toBeLessThan(1e-6);
    expect(result.derivatives[0]).toBeCloseTo(0, 12);
    expect(result.derivatives[2]).toBe(0);
  }
  const repeated = valid(switchGovernor(config, [0.42, 0.03, 1], 0.99, 'manual'));
  expect(repeated.state).toEqual([0.42, 0.03, 1]);
});

test('无法反算合法偏置时拒绝切换，并网不允许 PID', () => {
  const { config, state } = valid(initializeGovernor(0.4, 1));
  expect(switchGovernor(config, state, 0.95, 'droop')).toMatchObject({ ok: false, reason: expect.stringContaining('偏置') });
  expect(switchGovernor(config, state, 1.05, 'droop')).toMatchObject({ ok: false, reason: expect.stringContaining('偏置') });
  expect(initializeGovernor(0.4, 1, { connectionMode: 'grid', governorMode: 'pid' })).toMatchObject({ ok: false });
  expect(config.governorMode).toBe('manual');
});

test('PID 的微分项只作用于测量值，给定阶跃无微分冲击', () => {
  const { config, state } = valid(initializeGovernor(0.5, 1, { governorMode: 'pid', govKd: 0.1 }));
  const reference = valid(evaluateGovernor({ ...config, speedReference: 1.01 }, state, 1));
  expect(reference.algebraic.target).toBeCloseTo(0.52, 12);
  expect(reference.derivatives[2]).toBe(0);
  const measured = valid(evaluateGovernor(config, [0.5, 0.02, 1], 0.99));
  expect(measured.derivatives[2]).toBeCloseTo(-0.1, 12);
  expect(measured.algebraic.target).toBeCloseTo(0.538, 12);
  expect(measured.derivatives[1]).toBeCloseTo(0.01, 12);
});

test.each([1, -1])('PID 方向 %i 的幅限与速率限制冻结积分，反向误差释放积分', sign => {
  const { config } = valid(initializeGovernor(0.5, 1, { governorMode: 'pid', gateOpenRate: 0.1, gateCloseRate: 0.2 }));
  const bound = sign > 0 ? 1 : 0.05;
  const saturated: GovernorState = [bound, sign * 1.5, 1];
  const outward = valid(evaluateGovernor(config, saturated, 1 - sign * 0.01));
  expect(outward.algebraic.target).toBe(bound);
  expect(outward.derivatives[0]).toBe(0);
  expect(outward.derivatives[1]).toBe(0);
  const inward = valid(evaluateGovernor(config, saturated, 1 + sign * 0.01));
  expect(inward.derivatives[1]).toBeCloseTo(-sign * 0.01, 12);
  const rateLimited: GovernorState = [0.5, sign * 0.25, 1];
  const limited = valid(evaluateGovernor(config, rateLimited, 1 - sign * 0.01));
  expect(limited.derivatives[0]).toBe(sign > 0 ? 0.1 : -0.2);
  expect(limited.derivatives[1]).toBe(0);
  const released = valid(evaluateGovernor(config, rateLimited, 1 + sign * 0.01));
  expect(released.derivatives[1]).toBeCloseTo(-sign * 0.01, 12);
});

test('L1 和 L3 的开度下限不同，越界参数与非有限状态拒绝', () => {
  const l1 = valid(initializeGovernor(0.5, 1, { governorMode: 'droop' }, 'L1'));
  const l3 = valid(initializeGovernor(0.5, 1, { governorMode: 'droop' }));
  expect(valid(evaluateGovernor(l1.config, l1.state, 1.1)).algebraic.target).toBe(0);
  expect(valid(evaluateGovernor(l3.config, l3.state, 1.1)).algebraic.target).toBe(0.05);
  expect(initializeGovernor(0, 1)).toMatchObject({ ok: false });
  expect(initializeGovernor(0.5, 1, { gateCommand: 0 })).toMatchObject({ ok: false });
  expect(initializeGovernor(0.5, 1, { govTf: 0 })).toMatchObject({ ok: false });
  expect(initializeGovernor(0.5, 1, { governorDroop: 0 })).toMatchObject({ ok: false });
  expect(evaluateGovernor(l3.config, [0.5, NaN, 1], 1)).toMatchObject({ ok: false });
  expect(evaluateGovernor(l3.config, l3.state, Infinity)).toMatchObject({ ok: false });
  const pid = valid(initializeGovernor(0.5, 1, { governorMode: 'pid', govKi: 2 }));
  expect(evaluateGovernor(pid.config, [0.5, Number.MAX_VALUE, 1], 1)).toMatchObject({ ok: false });
});

test('PID 持续饱和后，反向误差使积分释放并恢复导叶运动', () => {
  const { config } = valid(initializeGovernor(0.5, 1, { governorMode: 'pid', govKd: 0.05 }));
  let state: readonly number[] = [1, 1.5, 1];
  for (let tick = 0; tick < 1000; tick++) {
    const speed = tick < 500 ? 0.99 : 1.05;
    const { point } = valid(rk4Step({
      startTime: tick * 0.002, endTime: (tick + 1) * 0.002, state, context: config,
      evaluate: (_time, [u, z, yf], inputs) => evaluateGovernor(inputs, [u, z, yf], speed),
    }));
    state = point.state;
    expect(state[0]).toBeGreaterThanOrEqual(0.05);
    expect(state[0]).toBeLessThanOrEqual(1);
    if (tick < 500) expect(state[1]).toBe(1.5);
  }
  expect(state[1]).toBeCloseTo(1.45, 10);
  expect(state[0]).toBeLessThan(1);
  expect(state[2]).toBeCloseTo(1.05 - 0.06 * Math.exp(-10) + 0.01 * Math.exp(-20), 10);
});

test.each([1, 2] as const)('RK4 %i ms 伺服从限速转入指数响应，定位切换时刻', simulationStep => {
  const { config, state } = valid(initializeGovernor(0.4, 1, { gateCommand: 0.6 }));
  const engine = setup({
    id: 'governor-test', level: 'L3', parameters: [],
    channels: ['gateOpening'], limits: governorLimits,
    initialize: () => ({ ok: true, state }),
    handleEvent: () => ({ ok: true }),
    evaluate: (_time, [u, z, yf]) => evaluateGovernor(config, [u, z, yf], 1),
    observe: point => ({ ok: true, data: { gateOpening: point.state[0] } }),
  }, { inputs: { simulationStep } });
  for (let tick = 0; tick < 1000 / simulationStep; tick++) {
    expect(engine.singleStep().accepted).toBe(true);
  }
  const events = engine.history.events.rows;
  expect(events).toHaveLength(1);
  const change = events[0];
  if (change.kind !== 'continuous') throw Error('未捕获伺服限速事件');
  expect(change.event.id).toBe('gate-opening-rate');
  expect(Math.abs(change.event.time - 0.5)).toBeLessThanOrEqual(1e-5);
  expect(change.event.after.state).toEqual(change.event.before.state);
  expect(engine.snapshot.frame?.data.gateOpening).toBeCloseTo(0.6 - 0.075 * Math.exp(-0.5 / 0.3), 9);
});
