import { expect, test } from 'vitest';
import {
  avrLimits, evaluateAvr, initializeAvr, switchAvr, type AvrConfig, type AvrState,
} from '../../src/models/control/avr';
import { gridPort, infiniteBus } from '../../src/models/network/infiniteBus';
import { solvePassiveGenerator } from '../../src/models/sync/fixedSpeedLoad';
import { parameterDefaults } from '../../src/sim/contracts/parameters';
import { rk4Step } from '../../src/sim/core/integrator';
import { complex, magnitude } from '../../src/sim/math/complex';
import { setup } from '../fixtures/rotor';

function valid<T extends { ok: boolean }>(result: T) {
  if (!result.ok) throw Error('reason' in result ? String(result.reason) : '励磁调节失败');
  return result as Extract<T, { ok: true }>;
}

const rated = complex(1);

test('TC-M12 用机端相量幅值初始化滤波器和参考电压', () => {
  const port = gridPort(infiniteBus(0), complex(0.6, -0.2), rated);
  const { config, state } = valid(initializeAvr(port.terminalVoltage, 100, { avrMode: 'auto' }));
  expect(state[0]).toBeCloseTo(1.0217631819555841, 12);
  expect(state[0]).not.toBe(magnitude(port.gridVoltage));
  expect(state[1]).toBe(1);
  expect(config.voltageReference).toBe(state[0]);
  expect(config.fieldBias).toBe(1);
  const result = valid(evaluateAvr(config, state, port.terminalVoltage));
  expect(result.derivatives).toEqual([0, 0]);
  expect(result.algebraic.fieldCurrent).toBe(100);
});

test('手动与自动切换保留滤波和场电流状态，按滤波读数反算偏置', () => {
  const initial = valid(initializeAvr(rated, 100));
  const state: AvrState = [0.98, 0.9];
  const auto = valid(switchAvr(initial.config, state, 'auto'));
  expect(auto.state).toBe(state);
  expect(auto.config.fieldBias).toBeCloseTo(0.7, 12);
  const result = valid(evaluateAvr(auto.config, auto.state, complex(0.96)));
  expect(result.derivatives[0]).toBeCloseTo(-0.2, 12);
  expect(result.derivatives[1]).toBeCloseTo(0, 12);
  const manual = valid(switchAvr(auto.config, state, 'manual'));
  expect(manual.state).toBe(state);
  expect(manual.config.fieldCurrentCommand).toBe(90);
  expect(valid(evaluateAvr(manual.config, state, rated)).derivatives[1]).toBe(0);
  expect(valid(switchAvr(auto.config, state, 'auto')).config).toBe(auto.config);
});

test('无可行参考或偏置时拒绝接入，保留手动工况', () => {
  const open = valid(initializeAvr(complex(0), 0));
  expect(switchAvr(open.config, open.state, 'auto')).toMatchObject({ ok: false, reason: expect.stringContaining('参考') });
  const manual = valid(initializeAvr(rated, 100, { voltageReference: 1.2 }));
  expect(switchAvr(manual.config, manual.state, 'auto')).toMatchObject({ ok: false, reason: expect.stringContaining('偏置') });
  expect(manual.config.avrMode).toBe('manual');
  expect(valid(evaluateAvr(manual.config, manual.state, rated)).derivatives).toEqual([0, 0]);
});

test.each([0.01, -0.01])('参考阶跃 %f pu 的初始励磁方向和比例增益', step => {
  const { config, state } = valid(initializeAvr(rated, 100, { avrMode: 'auto' }));
  const result = valid(evaluateAvr({ ...config, voltageReference: 1 + step }, state, rated));
  expect(result.algebraic.fieldCommandPu).toBeCloseTo(1 + 10 * step, 12);
  expect(result.derivatives[1]).toBeCloseTo(50 * step, 12);
  expect(result.algebraic.fieldLimit).toBe(0);
});

function advance(config: AvrConfig, start: AvrState, voltage: number, stepMs: 1 | 2) {
  let state: readonly number[] = start;
  for (let tick = 0; tick < 200 / stepMs; tick++) {
    const result = valid(rk4Step({
      startTime: tick * stepMs / 1000, endTime: (tick + 1) * stepMs / 1000,
      state, context: config, evaluate: (_time, [v, i], inputs) => evaluateAvr(inputs, [v, i], complex(voltage)),
    }));
    state = result.point.state;
  }
  return state;
}

test.each([1, 2] as const)('TC-M12 %i ms 下分别核对电压滤波和场电流一阶解析解', stepMs => {
  const { config, state } = valid(initializeAvr(rated, 100, { fieldCurrentCommand: 150 }));
  const [voltage, currentPu] = advance(config, state, 0.8, stepMs);
  expect(voltage).toBeCloseTo(0.8 + 0.2 * Math.exp(-2), 9);
  expect(currentPu * 100).toBeCloseTo(150 - 50 * Math.exp(-1), 8);
  const auto = valid(initializeAvr(rated, 100, { avrMode: 'auto' }));
  const [, boosted] = advance({ ...auto.config, voltageReference: 1.01 }, auto.state, 1, stepMs);
  expect(boosted * 100).toBeCloseTo(110 - 10 * Math.exp(-1), 8);
});

test.each([0, 2])('强限幅锁定 %i pu，越界方向停止且反向可恢复', bound => {
  const { config } = valid(initializeAvr(rated, 100, { avrMode: 'auto' }));
  const voltageReference = bound === 0 ? 0.7 : 1.2;
  const limited = valid(evaluateAvr({ ...config, voltageReference }, [1, bound], rated));
  expect(limited.algebraic.fieldCommandPu).toBe(bound);
  expect(limited.algebraic.fieldCurrent).toBe(100 * bound);
  expect(limited.algebraic.fieldLimit).toBe(bound === 0 ? -1 : 1);
  expect(limited.derivatives[1]).toBe(0);
  const released = valid(evaluateAvr(config, [1, bound], rated));
  expect(released.algebraic.fieldLimit).toBe(0);
  expect(released.derivatives[1]).toBe(bound === 0 ? 5 : -5);
});

test.each([0.8, 1.2])('端电压阶跃至 %f pu，定位限流事件并保持状态连续', voltage => {
  const { config, state } = valid(initializeAvr(rated, 100, { avrMode: 'auto' }));
  const engine = setup({
    id: 'avr-test', level: 'L3', parameters: [], channels: ['voltageMeasured', 'fieldCurrent'],
    limits: avrLimits, initialize: () => ({ ok: true, state }), handleEvent: () => ({ ok: true }),
    evaluate: (_time, [v, i]) => evaluateAvr(config, [v, i], complex(voltage)),
    observe: ({ algebraic: a }) => ({
      ok: true, data: { voltageMeasured: Number(a.voltageMeasured), fieldCurrent: Number(a.fieldCurrent) },
    }),
  });
  for (let tick = 0; tick < 500; tick++) {
    const step = engine.singleStep();
    if (!step.accepted) throw Error(step.reason);
    const current = step.commits[0].frame.data.fieldCurrent!;
    expect(current).toBeGreaterThanOrEqual(0);
    expect(current).toBeLessThanOrEqual(200);
  }
  const events = engine.history.events.rows;
  expect(events).toHaveLength(1);
  const change = events[0];
  if (change.kind !== 'continuous') throw Error('缺少场电流限幅事件');
  expect(change.event.id).toBe(voltage < 1 ? 'field-upper' : 'field-lower');
  expect(Math.abs(change.event.time - 0.1 * Math.log(2))).toBeLessThanOrEqual(1e-5);
  expect(change.event.after.state).toEqual(change.event.before.state);
  expect(engine.snapshot.frame?.point.algebraic.fieldLimit).toBe(voltage < 1 ? 1 : -1);
});

test('M06 励磁与被动负载每个 RK 子步重解，负荷增加后端电压回升', () => {
  const { loadInductiveReactance, loadCapacitiveReactance, statorResistance, synchronousReactance } = parameterDefaults();
  const terminal = (currentPu: number, loadResistance: number) => solvePassiveGenerator({
    fieldCurrentCommand: 100 * currentPu, loadBranch: 'R', loadResistance,
    loadInductiveReactance, loadCapacitiveReactance, statorResistance, synchronousReactance,
  }, 0).circuit.terminalVoltage;
  const initial = terminal(1, 1.6);
  const { config, state } = valid(initializeAvr(initial, 100, { avrMode: 'auto' }));
  const sag = magnitude(terminal(1, 1.2));
  expect(sag).toBeLessThan(magnitude(initial));
  let next: readonly number[] = state;
  for (let tick = 0; tick < 1000; tick++) {
    const result = valid(rk4Step({
      startTime: tick * 0.002, endTime: (tick + 1) * 0.002, state: next, context: config,
      evaluate: (_time, [v, i], inputs) => evaluateAvr(inputs, [v, i], terminal(i, 1.2)),
    }));
    next = result.point.state;
  }
  const recovered = magnitude(terminal(next[1], 1.2));
  expect(next[1]).toBeGreaterThan(1);
  expect(100 * next[1]).toBeCloseTo(112.86342434988, 6);
  expect(recovered).toBeGreaterThan(sag);
  expect(recovered).toBeCloseTo(0.7807732896, 8);
  expect(recovered).toBeLessThan(magnitude(initial));
  expect(next[0]).toBeCloseTo(recovered, 4);
});

test('拒绝越界参数、非有限滤波状态和非法场电流', () => {
  const { config } = valid(initializeAvr(rated, 100));
  expect(initializeAvr({ re: NaN, im: 0 }, 100)).toMatchObject({ ok: false });
  expect(switchAvr(config, [NaN, 1], 'auto')).toMatchObject({ ok: false });
  expect(initializeAvr(rated, 201)).toMatchObject({ ok: false });
  expect(initializeAvr(rated, 100, { fieldTime: 0 })).toMatchObject({ ok: false });
  expect(initializeAvr(rated, 100, { voltageFilterTime: 0.02 })).toMatchObject({ ok: false });
  expect(initializeAvr(rated, 100, { voltageReference: 1.21 })).toMatchObject({ ok: false });
  expect(evaluateAvr(config, [NaN, 1], rated)).toMatchObject({ ok: false });
  expect(evaluateAvr(config, [1, -0.01], rated)).toMatchObject({ ok: false });
  expect(evaluateAvr(config, [1, 2.01], rated)).toMatchObject({ ok: false });
});
