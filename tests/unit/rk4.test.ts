import { describe, expect, test } from 'vitest';
import { SimulationClock } from '../../src/sim/core/clock';
import {
  EVENT_TIME_TOLERANCE_SECONDS,
  MAX_EVENT_SPLITS,
  integrateStep,
  rk4Step,
  type ContinuousEvent,
  type IntegrationPoint,
  type IntegrationResult,
  type OdeEvaluator,
  type Rk4Result,
} from '../../src/sim/core/integrator';

const exponential: OdeEvaluator<undefined, undefined> = (_time, state) => ({
  ok: true,
  derivatives: [state[0]],
  algebraic: undefined,
});

function successfulPoint<C, A>(result: Rk4Result<C, A>): IntegrationPoint<C, A> {
  if (!result.ok) throw new Error(result.reason);
  return result.point;
}

function successfulIntegration<C, A>(result: IntegrationResult<C, A>) {
  if (!result.ok) throw new Error(result.reason);
  return result;
}

describe('经典 RK4 与代数子阶段', () => {
  test('TC-E03 指数 ODE 的全局误差随半步长约按四阶收敛', () => {
    const expected = Math.E;
    const errors = [0.1, 0.05, 0.025].map(h => {
      let state: readonly number[] = [1];
      const count = Math.round(1 / h);
      for (let step = 0; step < count; step++) {
        const point = successfulPoint(rk4Step({
          startTime: step * h,
          endTime: (step + 1) * h,
          state,
          context: undefined,
          evaluate: exponential,
        }));
        state = point.state;
      }
      return Math.abs(state[0] - expected);
    });
    expect(errors[0]).toBeLessThan(3e-6);
    expect(errors[2]).toBeLessThan(1e-8);
    console.log('TC-E03', errors, errors[0] / errors[1], errors[1] / errors[2]);
    for (let index = 1; index < errors.length; index++) {
      expect(errors[index - 1] / errors[index]).toBeGreaterThanOrEqual(12);
      expect(errors[index - 1] / errors[index]).toBeLessThanOrEqual(20);
    }
  });

  test('四个 RHS 时刻、各预测状态与终点代数解一致，支持复用导数缓冲', () => {
    const calls: { time: number; state: number }[] = [];
    const reused = [0];
    const input = [2];
    const evaluate: OdeEvaluator<undefined, { measurement: number }> = (time, state) => {
      expect(Object.isFrozen(state)).toBe(true);
      calls.push({ time, state: state[0] });
      reused[0] = time + state[0];
      return { ok: true, derivatives: reused, algebraic: { measurement: state[0] } };
    };
    const point = successfulPoint(rk4Step({
      startTime: 1,
      endTime: 1.1,
      state: input,
      context: undefined,
      evaluate,
    }));
    const expectedTimes = [1, 1.05, 1.05, 1.1, 1.1];
    const expectedStates = [2, 2.15, 2.16, 2.321, 2.320683333333333];
    expect(calls).toHaveLength(5);
    calls.forEach((call, index) => {
      expect(call.time).toBeCloseTo(expectedTimes[index], 14);
      expect(call.state).toBeCloseTo(expectedStates[index], 14);
    });
    expect(point.time).toBe(1.1);
    expect(point.state[0]).toBeCloseTo(expectedStates[4], 14);
    expect(point.algebraic.measurement).toBe(point.state[0]);
    expect(point.derivatives[0]).toBeCloseTo(1.1 + point.state[0], 14);
    expect(Object.isFrozen(point)).toBe(true);
    expect(Object.isFrozen(point.state)).toBe(true);
    expect(Object.isFrozen(point.derivatives)).toBe(true);
    reused[0] = 99;
    expect(point.derivatives[0]).not.toBe(99);
    expect(input).toEqual([2]);
  });

  test('M05 恒净扭矩解析轨迹及动能基准，使用 2 ms 固定步长', () => {
    const omegaBase = 2 * Math.PI * 50 / 12;
    const inertiaConstant = 3;
    const netTorque = 0.12;
    const initialAngle = Math.PI / 24;
    const evaluate: OdeEvaluator<undefined, number> = (_time, state) => ({
      ok: true,
      derivatives: [omegaBase * state[1], netTorque / (2 * inertiaConstant)],
      algebraic: state[1] * omegaBase,
    });
    let state: readonly number[] = [initialAngle, 1];
    for (let step = 0; step < 500; step++) {
      state = successfulPoint(rk4Step({
        startTime: step * 0.002,
        endTime: (step + 1) * 0.002,
        state,
        context: undefined,
        evaluate,
      })).state;
    }
    expect(state[1]).toBeCloseTo(1.02, 12);
    expect(state[0] - initialAngle).toBeCloseTo(omegaBase * 1.01, 10);
    expect(inertiaConstant * 10 * (state[1] ** 2 - 1)).toBeCloseTo(1.212, 10);
  });

  test('空状态向量仍能在每个子阶段和终点求代数值', () => {
    const times: number[] = [];
    const point = successfulPoint(rk4Step({
      startTime: 0,
      endTime: 0.002,
      state: [],
      context: undefined,
      evaluate: (time, state) => {
        times.push(time);
        expect(state).toEqual([]);
        return { ok: true, derivatives: [], algebraic: time };
      },
    }));
    expect(times).toEqual([0, 0.001, 0.001, 0.002, 0.002]);
    expect(point.state).toEqual([]);
    expect(point.algebraic).toBe(0.002);
  });
});

interface LimitContext {
  readonly mode: 'moving' | 'limited';
}

const limitEvaluator: OdeEvaluator<LimitContext, number> = (_time, state, context) => ({
  ok: true,
  derivatives: context.mode === 'moving' ? [1, 1] : [0, 2],
  algebraic: state[0],
});

function upperLimit(threshold: number): ContinuousEvent<LimitContext, number> {
  return {
    id: 'upper-limit',
    direction: 'rising',
    guard: point => point.algebraic - threshold,
    handle: point => ({
      ok: true,
      state: [threshold, point.state[1]],
      context: { mode: 'limited' },
    }),
  };
}

const unitSlope: OdeEvaluator<undefined, undefined> = () => ({
  ok: true,
  derivatives: [1],
  algebraic: undefined,
});

function crossing(
  id: string,
  threshold: number,
  direction: ContinuousEvent<undefined, undefined>['direction'] = 'either',
): ContinuousEvent<undefined, undefined> {
  return {
    id,
    direction,
    guard: point => point.state[0] - threshold,
    handle: point => ({ ok: true, state: point.state, context: undefined }),
  };
}

describe('连续事件二分与定步切分', () => {
  test('已知越界时刻定位至 10 µs，限位后按新的方程积分完整剩余区间', () => {
    const threshold = 0.00073;
    const startTime = 0.1;
    const endTime = 0.102;
    const initialState = [0, 0];
    const context: LimitContext = Object.freeze({ mode: 'moving' });
    const result = successfulIntegration(integrateStep({
      startTime,
      endTime,
      state: initialState,
      context,
      evaluate: limitEvaluator,
      events: [upperLimit(threshold)],
    }));
    expect(result.events).toHaveLength(1);
    const event = result.events[0];
    expect(event.id).toBe('upper-limit');
    console.log('TC-E03 定位误差 s', event.time - (startTime + threshold));
    expect(event.time - (startTime + threshold)).toBeGreaterThanOrEqual(0);
    expect(event.time - (startTime + threshold)).toBeLessThanOrEqual(EVENT_TIME_TOLERANCE_SECONDS);
    expect(event.bracketSeconds).toBeLessThanOrEqual(EVENT_TIME_TOLERANCE_SECONDS);
    expect(event.offsetSeconds).toBe(event.time - startTime);
    expect(event.before.context.mode).toBe('moving');
    expect(event.before.state[0]).toBeGreaterThanOrEqual(threshold);
    expect(event.before.algebraic).toBe(event.before.state[0]);
    expect(event.after.time).toBe(event.before.time);
    expect(event.after.state[0]).toBe(threshold);
    expect(event.after.context.mode).toBe('limited');
    expect(event.after.derivatives).toEqual([0, 2]);
    expect(result.point.time).toBe(endTime);
    expect(result.point.state[0]).toBe(threshold);
    expect(result.point.state[1]).toBeCloseTo(2 * (endTime - startTime) - event.offsetSeconds, 14);
    expect(Math.abs(result.point.state[1] - (0.004 - threshold))).toBeLessThanOrEqual(EVENT_TIME_TOLERANCE_SECONDS);
    expect(result.point.algebraic).toBe(threshold);
    expect(result.point.context.mode).toBe('limited');
    expect(initialState).toEqual([0, 0]);
    expect(context.mode).toBe('moving');
  });

  test('同一固定步中的多重事件按实际先后顺序处理', () => {
    const result = successfulIntegration(integrateStep({
      startTime: 0,
      endTime: 0.002,
      state: [0],
      context: undefined,
      evaluate: unitSlope,
      events: [crossing('late', 0.00151), crossing('early', 0.00053)],
    }));
    expect(result.events.map(event => event.id)).toEqual(['early', 'late']);
    expect(Math.abs(result.events[0].time - 0.00053)).toBeLessThanOrEqual(EVENT_TIME_TOLERANCE_SECONDS);
    expect(Math.abs(result.events[1].time - 0.00151)).toBeLessThanOrEqual(EVENT_TIME_TOLERANCE_SECONDS);
    expect(result.point.time).toBe(0.002);
    expect(result.point.state[0]).toBeCloseTo(0.002, 14);
  });

  test('同一终点的多个事件按声明顺序处理，后续事件读到前序更新后的状态', () => {
    type Context = readonly string[];
    const evaluate: OdeEvaluator<Context, undefined> = () => ({ ok: true, derivatives: [1], algebraic: undefined });
    const event = (id: string): ContinuousEvent<Context, undefined> => ({
      id,
      direction: 'rising',
      guard: point => point.state[0] - 0.002,
      handle: point => ({ ok: true, state: point.state, context: [...point.context, id] }),
    });
    const result = successfulIntegration(integrateStep({
      startTime: 0,
      endTime: 0.002,
      state: [0],
      context: Object.freeze([]) as Context,
      evaluate,
      events: [event('first'), event('second')],
    }));
    expect(result.events.map(item => item.id)).toEqual(['first', 'second']);
    expect(result.events.map(item => item.time)).toEqual([0.002, 0.002]);
    expect(result.events[1].before.context).toEqual(['first']);
    expect(result.point.context).toEqual(['first', 'second']);
    expect(result.point.time).toBe(0.002);
  });

  test('同一数值边界的接近交叉均被记录，满足各自定位精度', () => {
    const result = successfulIntegration(integrateStep({
      startTime: 0,
      endTime: 0.002,
      state: [0],
      context: undefined,
      evaluate: unitSlope,
      events: [crossing('a', 0.000731), crossing('b', 0.000733)],
    }));
    expect(result.events.map(event => event.id)).toEqual(['a', 'b']);
    expect(result.events[0].time).toBe(result.events[1].time);
    expect(result.events[0].time - 0.000731).toBeLessThanOrEqual(EVENT_TIME_TOLERANCE_SECONDS);
    expect(result.events[1].time - 0.000733).toBeLessThanOrEqual(EVENT_TIME_TOLERANCE_SECONDS);
    expect(result.point.state[0]).toBeCloseTo(0.002, 14);
  });

  test('先处理的同边界事件消除另一条件，另一事件不会被误提交', () => {
    const first: ContinuousEvent<undefined, undefined> = {
      ...crossing('first', 0.002, 'rising'),
      handle: () => ({ ok: true, state: [0], context: undefined }),
    };
    const result = successfulIntegration(integrateStep({
      startTime: 0,
      endTime: 0.002,
      state: [0],
      context: undefined,
      evaluate: unitSlope,
      events: [first, crossing('second', 0.002, 'rising')],
    }));
    expect(result.events.map(event => event.id)).toEqual(['first']);
    expect(result.point.state).toEqual([0]);
  });

  test('有向上限在初始等于边界且向外运动时定位到起点', () => {
    const result = successfulIntegration(integrateStep({
      startTime: 2,
      endTime: 2.002,
      state: [1, 0],
      context: { mode: 'moving' } as LimitContext,
      evaluate: limitEvaluator,
      events: [upperLimit(1)],
    }));
    expect(result.events).toHaveLength(1);
    expect(result.events[0]).toMatchObject({ time: 2, offsetSeconds: 0, bracketSeconds: 0 });
    expect(result.point.state[0]).toBe(1);
    expect(result.point.state[1]).toBeCloseTo(0.004, 14);
  });

  test('下降限位只响应下降交叉，双向判据在等于零并离开时不重复触发', () => {
    const evaluate: OdeEvaluator<undefined, undefined> = () => ({
      ok: true, derivatives: [-1], algebraic: undefined,
    });
    const state = [0.001];
    const result = successfulIntegration(integrateStep({
      startTime: 0,
      endTime: 0.002,
      state,
      context: undefined,
      evaluate,
      events: [crossing('wrong', 0, 'rising'), crossing('fall', 0, 'either')],
    }));
    expect(result.events.map(event => event.id)).toEqual(['fall']);
    expect(result.events[0].time).toBeCloseTo(0.001, 14);
    expect(result.point.state[0]).toBeCloseTo(-0.001, 14);
  });

  test('下降限位在起点达到下界时按方向触发，保持边界的判据不触发', () => {
    type Context = 'descending' | 'holding';
    const evaluate: OdeEvaluator<Context, undefined> = (_time, _state, context) => ({
      ok: true, derivatives: [context === 'descending' ? -1 : 0], algebraic: undefined,
    });
    const result = successfulIntegration(integrateStep({
      startTime: 0,
      endTime: 0.002,
      state: [0],
      context: 'descending' as Context,
      evaluate,
      events: [{
        id: 'lower',
        direction: 'falling',
        guard: point => point.state[0],
        handle: () => ({ ok: true, state: [0], context: 'holding' as Context }),
      }],
    }));
    expect(result.events).toHaveLength(1);
    expect(result.events[0].offsetSeconds).toBe(0);
    expect(result.point.state).toEqual([0]);
    expect(result.point.context).toBe('holding');
  });
});

describe('失败诊断与固定 tick 事务', () => {
  test.each([
    [0, 0], [1, 0], [NaN, 1], [0, Infinity], [-Number.MAX_VALUE, Number.MAX_VALUE],
  ])('拒绝无效积分区间 %s → %s', (startTime, endTime) => {
    expect(rk4Step({ startTime, endTime, state: [1], context: undefined, evaluate: exponential }))
      .toMatchObject({ ok: false, code: 'invalid-interval' });
  });

  test.each([NaN, Infinity, -Infinity])('非有限初值 %s 在首个求值前拒绝', value => {
    let calls = 0;
    const result = rk4Step({
      startTime: 0,
      endTime: 0.002,
      state: [value],
      context: undefined,
      evaluate: () => {
        calls++;
        return { ok: true, derivatives: [0], algebraic: undefined };
      },
    });
    expect(result).toMatchObject({ ok: false, code: 'invalid-state', stage: 'initial' });
    expect(calls).toBe(0);
  });

  test.each([NaN, Infinity, -Infinity])('非有限导数 %s 在子阶段返回诊断', value => {
    const result = rk4Step({
      startTime: 0,
      endTime: 0.002,
      state: [1],
      context: undefined,
      evaluate: time => ({ ok: true, derivatives: [time > 0 ? value : 1], algebraic: undefined }),
    });
    expect(result).toMatchObject({ ok: false, code: 'invalid-derivatives', time: 0.001, stage: 'k2' });
  });

  test('导数维度改变或预测状态溢出返回诊断', () => {
    const wrongDimension = rk4Step({
      startTime: 0, endTime: 0.002, state: [1, 2], context: undefined, evaluate: unitSlope,
    });
    expect(wrongDimension).toMatchObject({ ok: false, code: 'invalid-derivatives', stage: 'initial' });
    const overflow = rk4Step({
      startTime: 0,
      endTime: 2,
      state: [Number.MAX_VALUE],
      context: undefined,
      evaluate: () => ({ ok: true, derivatives: [Number.MAX_VALUE], algebraic: undefined }),
    });
    expect(overflow).toMatchObject({ ok: false, code: 'invalid-state', stage: 'k2' });
  });

  test('k4 预测有限但实际终点代数求解失败，整步拒绝', () => {
    const input = [1];
    const result = rk4Step({
      startTime: 0,
      endTime: 0.1,
      state: input,
      context: undefined,
      evaluate: (time, state) => time === 0.1 && state[0] < 1.1052
        ? { ok: false, reason: '终点网络残差超限' }
        : { ok: true, derivatives: [state[0]], algebraic: state[0] },
    });
    expect(result).toEqual({
      ok: false, code: 'evaluation-failed', reason: '终点网络残差超限', stage: 'endpoint', time: 0.1,
    });
    expect(input).toEqual([1]);
  });

  test('代数求值抛错转换为具体子阶段诊断', () => {
    const result = rk4Step({
      startTime: 0,
      endTime: 0.002,
      state: [0],
      context: undefined,
      evaluate: time => {
        if (time === 0.001) throw new Error('网络奇异');
        return { ok: true, derivatives: [1], algebraic: undefined };
      },
    });
    expect(result).toMatchObject({ ok: false, code: 'evaluation-failed', stage: 'k2', time: 0.001, reason: '网络奇异' });
  });

  test('重复事件 ID、非有限判据与判据异常均返回事件诊断', () => {
    const request = {
      startTime: 0, endTime: 0.002, state: [0], context: undefined, evaluate: unitSlope,
    };
    const event = crossing('bad', 0.001);
    expect(integrateStep({ ...request, events: [event, event] }))
      .toMatchObject({ ok: false, code: 'invalid-event', eventId: 'bad' });
    expect(integrateStep({ ...request, events: [{ ...event, guard: () => NaN }] }))
      .toMatchObject({ ok: false, code: 'invalid-event', eventId: 'bad', time: 0 });
    expect(integrateStep({ ...request, events: [{
      ...event,
      guard: () => { throw new Error('判据无效'); },
    }] })).toMatchObject({ ok: false, code: 'event-failed', eventId: 'bad', reason: '判据无效' });
  });

  test('定位超出 12 次二分上限时拒绝候选，事件处理不执行', () => {
    let handled = false;
    const event = crossing('cannot-locate', 0.1234567);
    const result = integrateStep({
      startTime: 0,
      endTime: 1,
      state: [0],
      context: undefined,
      evaluate: unitSlope,
      events: [{
        ...event,
        handle: point => {
          handled = true;
          return event.handle(point);
        },
      }],
    });
    expect(result).toMatchObject({ ok: false, code: 'event-localization-limit', eventId: event.id });
    expect(handled).toBe(false);
  });

  test('二分试算的子阶段求值失败带有事件 ID，初始状态保持不变', () => {
    const input = [0];
    const result = integrateStep({
      startTime: 0,
      endTime: 0.002,
      state: input,
      context: undefined,
      evaluate: time => time === 0.0005
        ? { ok: false, reason: '定位试算失败' }
        : { ok: true, derivatives: [1], algebraic: undefined },
      events: [crossing('trial', 0.00073)],
    });
    expect(result).toMatchObject({
      ok: false, code: 'evaluation-failed', stage: 'k2', time: 0.0005, eventId: 'trial', reason: '定位试算失败',
    });
    expect(input).toEqual([0]);
  });

  test('重复的有向零点事件受固定步内 12 次切分上限约束', () => {
    let handled = 0;
    const input = [0];
    const event = crossing('stuck', 0, 'rising');
    const result = integrateStep({
      startTime: 0,
      endTime: 0.002,
      state: input,
      context: undefined,
      evaluate: unitSlope,
      events: [{
        ...event,
        handle: point => {
          handled++;
          return event.handle(point);
        },
      }],
    });
    expect(result).toMatchObject({ ok: false, code: 'event-split-limit', eventId: 'stuck', time: 0 });
    expect(handled).toBe(MAX_EVENT_SPLITS);
    expect(input).toEqual([0]);
  });

  test('事件处理后向量维度异常、非有限状态和回调抛错均导致整步拒绝', () => {
    const request = {
      startTime: 0, endTime: 0.002, state: [0], context: undefined, evaluate: unitSlope,
    };
    const event = crossing('protect', 0.001);
    for (const invalidState of [[], [Infinity]]) {
      expect(integrateStep({
        ...request,
        events: [{ ...event, handle: () => ({ ok: true, state: invalidState, context: undefined }) }],
      })).toMatchObject({ ok: false, code: 'invalid-state', stage: 'post-event', eventId: 'protect' });
    }
    expect(integrateStep({
      ...request,
      events: [{ ...event, handle: () => { throw new Error('处理异常'); } }],
    })).toMatchObject({ ok: false, code: 'event-failed', eventId: 'protect', reason: '处理异常' });
  });

  test('事件处理后的代数求值失败不提交事件或新上下文', () => {
    type Context = { readonly mode: 'normal' | 'invalid' };
    const original: Context = Object.freeze({ mode: 'normal' });
    const input = [0];
    const result = integrateStep<Context, undefined>({
      startTime: 0,
      endTime: 0.002,
      state: input,
      context: original,
      evaluate: (_time, _state, context: Context) => context.mode === 'invalid'
        ? { ok: false, reason: '事件后代数不可行' }
        : { ok: true, derivatives: [1], algebraic: undefined },
      events: [{
        id: 'change',
        direction: 'rising',
        guard: point => point.state[0] - 0.001,
        handle: point => ({ ok: true, state: point.state, context: { mode: 'invalid' } }),
      }],
    });
    expect(result).toMatchObject({ ok: false, code: 'evaluation-failed', stage: 'post-event', eventId: 'change' });
    expect(result).not.toHaveProperty('point');
    expect(result).not.toHaveProperty('events');
    expect(original.mode).toBe('normal');
    expect(input).toEqual([0]);
  });

  test('时钟事务在保护事件拒绝时保留最新已提交的模型向量和 tick', () => {
    const clock = new SimulationClock({ now: () => 0 });
    clock.completeInitialization();
    let committed: readonly number[] = [0];
    const event = crossing('trip', 0.003, 'rising');
    const commit = (interval: { simulatedTime: number; nextSimulatedTime: number }) => {
      const result = integrateStep({
        startTime: interval.simulatedTime,
        endTime: interval.nextSimulatedTime,
        state: committed,
        context: undefined,
        evaluate: unitSlope,
        events: [{
          ...event,
          handle: () => ({ ok: false, reason: '触发保护' }),
        }],
      });
      if (!result.ok) return { ok: false as const, reason: result.reason };
      committed = result.point.state;
      return { ok: true as const };
    };
    expect(clock.singleStep(commit).accepted).toBe(true);
    expect(committed[0]).toBeCloseTo(0.002, 14);
    expect(clock.singleStep(commit).accepted).toBe(false);
    expect(clock.snapshot).toMatchObject({ status: 'faulted', tick: 1, simulatedTime: 0.002, reason: '触发保护' });
    expect(committed[0]).toBeCloseTo(0.002, 14);
  });
});
