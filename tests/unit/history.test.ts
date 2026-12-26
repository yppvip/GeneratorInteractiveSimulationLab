import { describe, expect, test } from 'vitest';
import { SimulationHistory } from '../../src/sim/core/history';
import { event, initialAngle, omegaBase, rotor, setup } from '../fixtures/rotor';

describe('仿真时间采样与有界历史', () => {
  test('常规历史仅在第 6001 行开始截断，回绕后按 tick 递增读取', () => {
    const engine = setup();
    const history = new SimulationHistory(engine.identity, 2);
    const initial = engine.snapshot.frame!;
    const sample = (tick: number) => history.sample({
      ...initial, tick, point: { ...initial.point, time: tick * 0.002 },
    });
    for (let i = 0; i < 6000; i++) sample(i * 50);
    const full = history.snapshot.samples;
    expect(full).toMatchObject({ firstTick: 0, lastTick: 299950, truncated: false });
    expect(full.rows).toHaveLength(6000);
    sample(299950);
    sample(299999);
    expect(history.snapshot.samples.truncated).toBe(false);
    sample(300000);
    sample(300050);
    const { samples, events } = history.snapshot;
    expect(samples).toMatchObject({ firstTick: 100, lastTick: 300050, truncated: true });
    expect(samples.rows.map(row => row.tick)).toEqual(Array.from({ length: 6000 }, (_, i) => (i + 2) * 50));
    expect(history.takeChanges().samples).toEqual(samples.rows);
    expect(history.takeChanges()).toEqual({ samples: [], events: [] });
    sample(300050);
    expect(history.takeChanges().samples).toEqual([history.snapshot.samples.rows.at(-1)]);
    expect(history.snapshot.samples.rows).toHaveLength(6000);
    expect(full.rows[0].tick).toBe(0);
    expect(events).toMatchObject({ rows: [], firstTick: null, lastTick: null, truncated: false });
  });

  test('事件独立截断，同 tick 的命令按 seq 保留，复位清除截断标志', () => {
    const engine = setup();
    engine.schedule(event(engine, 0, 1, { demoDriveTorque: 0.1 }));
    engine.singleStep();
    for (let seq = 1; seq <= 999; seq++) {
      engine.schedule(event(engine, 1, seq, { demoDriveTorque: 0.1 }));
    }
    engine.applyBoundary();
    expect(engine.history.events).toMatchObject({ firstTick: 0, lastTick: 1, truncated: false });
    expect(engine.history.events.rows).toHaveLength(1000);
    engine.schedule(event(engine, 1, 1000, { demoDriveTorque: 0 }));
    engine.applyBoundary();
    const { samples, events } = engine.history;
    expect(events).toMatchObject({ firstTick: 1, lastTick: 1, truncated: true });
    expect(events.rows.map(row => row.kind === 'command' && row.outcome.event.seq))
      .toEqual(Array.from({ length: 1000 }, (_, index) => index + 1));
    expect(engine.takeHistoryChanges().events).toEqual(events.rows);
    expect(samples).toMatchObject({ firstTick: 0, lastTick: 0, truncated: false });
    engine.reset();
    expect(engine.history.events).toMatchObject({ rows: [], firstTick: null, lastTick: null, truncated: false });
  });

  test('暂停边界重复提交只更新一行，事件前后帧及旧快照保持只读', () => {
    const engine = setup();
    for (let i = 0; i < 50; i++) engine.singleStep();
    const before = engine.history;
    engine.schedule(event(engine, 50, 2, { breakerCommand: 'close' }));
    engine.schedule(event(engine, 50, 1, { demoDriveTorque: 0.12 }));
    engine.applyBoundary();
    engine.schedule(event(engine, 50, 3, { demoDriveTorque: 0.05 }));
    engine.schedule(event(engine, 50, 4, { breakerCommand: 'close' }));
    engine.applyBoundary();
    const { samples, events } = engine.history;
    expect(samples.rows.map(row => row.tick)).toEqual([0, 50]);
    expect(samples.rows[1]).toBe(engine.snapshot.frame);
    expect(before.samples.rows[1].data.breakerClosed).toBe(false);
    expect(before.events.rows).toHaveLength(0);
    expect(events.rows).toMatchObject([
      { tick: 50, outcome: { event: { seq: 1 }, appliedTick: 50, before: before.samples.rows[1] } },
      { tick: 50, outcome: { event: { seq: 2 }, status: 'rejected', reason: '模拟联锁拒绝闭合' } },
      { tick: 50, outcome: { event: { seq: 3 }, appliedTick: 50, before: { point: { algebraic: { net: 0.12 } } } } },
      { tick: 50, outcome: { event: { seq: 4 }, appliedTick: 50, after: samples.rows[1] } },
    ]);
    expect(Object.isFrozen(samples.rows)).toBe(true);
    expect(Object.isFrozen(events.rows[0])).toBe(true);
    expect(Object.isFrozen(events.rows[0].kind === 'command' && events.rows[0].outcome)).toBe(true);
  });
});

describe('事件定位、失败与复位', () => {
  test('同一固定步保留计划命令和等时连续事件的原始顺序、偏移及前后状态', () => {
    const engine = setup({
      limits: ['first', 'second'].map(id => ({
        id, direction: 'rising' as const,
        guard: point => point.context.discrete[id] ? 1 : point.time - 0.003,
        handle: () => ({ ok: true as const, discrete: { [id]: true } }),
      })),
    });
    engine.singleStep();
    engine.schedule(event(engine, 1, 7, { demoDriveTorque: 0.12 }));
    const [commit] = engine.singleStep().commits;
    const { rows } = engine.history.events;
    expect(rows).toEqual([
      { kind: 'command', tick: 1, outcome: commit.commands[0] },
      { kind: 'continuous', tick: 1, index: 0, event: commit.continuousEvents[0] },
      { kind: 'continuous', tick: 1, index: 1, event: commit.continuousEvents[1] },
    ]);
    expect(rows[1]).toMatchObject({ event: {
      id: 'first', time: 0.003, offsetSeconds: 0.001,
      before: { context: { discrete: { closed: false } } },
      after: { context: { discrete: { first: true } } },
    } });
    expect(rows[2]).toMatchObject({ event: {
      id: 'second', before: { context: { discrete: { first: true } } },
      after: { context: { discrete: { first: true, second: true } } },
    } });
    expect(engine.history.samples.rows).toHaveLength(1);
  });

  test('批次中后一步终点观测失败，仅保留前一步和故障诊断', () => {
    let now = 0;
    const engine = setup({
      observe: (point, tick) => tick === 51 ? { ok: false, reason: '终点观测失败' } : rotor.observe(point, tick),
      limits: [{
        id: 'limit', direction: 'rising', guard: point => point.context.discrete.limited ? 1 : point.time - 0.101,
        handle: () => ({ ok: true, discrete: { limited: true } }),
      }],
    }, { now: () => now });
    engine.schedule(event(engine, 49, 1, { demoDriveTorque: 0.12 }));
    engine.schedule(event(engine, 50, 2, { demoDriveTorque: 0.5 }));
    engine.play();
    now = 104;
    const batch = engine.advanceBatch();
    expect(batch.advancedTicks).toBe(50);
    const { samples, events } = engine.history;
    expect(samples.rows.map(row => row.tick)).toEqual([0, 50]);
    expect(samples.rows[1]).toBe(batch.commits[49].frame);
    expect(samples.rows[1].point.context.inputs.demoDriveTorque).toBe(0.12);
    expect(events.rows).toEqual([
      { kind: 'command', tick: 49, outcome: batch.commits[49].commands[0] },
      { kind: 'diagnostic', tick: 50, diagnostic: { code: 'evaluation-failed', time: 51 * 0.002, reason: '终点观测失败' } },
    ]);
    expect(engine.snapshot.clock.status).toBe('faulted');
  });

  test('边界回滚只记录失败序号，复位隔离旧命令、待执行队列与其他实例', () => {
    const engine = setup({
      evaluate: (time, state, context) => context.inputs.demoDriveTorque === 0.2
        ? { ok: false, reason: '残差超限' } : rotor.evaluate(time, state, context),
    });
    const other = setup({}, { runId: 'run-b' });
    other.schedule(event(other, 0, 1, { demoDriveTorque: 0.1 }));
    other.applyBoundary();
    const initial = engine.snapshot.frame;
    const old = event(engine, 0, 1, { demoDriveTorque: 0.1 });
    engine.schedule(old);
    engine.schedule(event(engine, 0, 2, { demoDriveTorque: 0.2 }));
    engine.schedule(event(engine, 1, 3, { demoDriveTorque: 0.3 }));
    expect(engine.applyBoundary().ok).toBe(false);
    expect(engine.history.samples.rows).toEqual([initial]);
    expect(engine.history.events.rows).toMatchObject([
      { kind: 'diagnostic', tick: 0, diagnostic: { seq: 2, reason: '残差超限' } },
    ]);
    expect(engine.reset().accepted).toBe(true);
    expect(engine.schedule(old).status).toBe('rejected');
    expect(engine.schedule(event(other, 0, 1, { demoDriveTorque: 0.1 })).status).toBe('rejected');
    engine.singleStep();
    engine.singleStep();
    expect(engine.history).toMatchObject({ generation: 1, samples: { rows: [initial] }, events: { rows: [] } });
    expect(other.history).toMatchObject({ generation: 0, runId: 'run-b', events: { firstTick: 0, lastTick: 0 } });
  });

  test('初始化失败无样本，重新初始化后只保留新代际的 tick 0', () => {
    let ready = false;
    const engine = setup({
      initialize: () => ready ? rotor.initialize({}) : { ok: false, reason: '初值无解' },
    });
    expect(engine.history.samples.rows).toEqual([]);
    expect(engine.history.events.rows).toMatchObject([
      { kind: 'diagnostic', tick: 0, diagnostic: { code: 'initialization-failed', reason: '初值无解' } },
    ]);
    ready = true;
    engine.reset();
    expect(engine.history).toMatchObject({ generation: 1, samples: { firstTick: 0, lastTick: 0 }, events: { rows: [] } });
  });

  test('墙钟落后和回退各记录一次，暂停或故障后重复轮询不重复写入', () => {
    let now = 0;
    const engine = setup({}, { now: () => now });
    engine.play();
    now = 251;
    engine.advanceBatch();
    engine.advanceBatch();
    engine.play();
    now--;
    engine.advanceBatch();
    engine.advanceBatch();
    expect(engine.history.events.rows).toMatchObject([
      { kind: 'diagnostic', tick: 0, diagnostic: { code: 'wall-lag' } },
      { kind: 'diagnostic', tick: 0, diagnostic: { code: 'clock-invalid' } },
    ]);
  });
});

describe('TC-E02 同初值与命令序列重放', () => {
  test.each([1, 2] as const)('h=%i ms，倍率切换、暂停、单步及按日志重放', stepMs => {
    let now = 0;
    const inputs = { simulationStep: stepMs, inertiaConstant: 3 };
    const engine = setup({}, { inputs, now: () => now });
    const initial = engine.snapshot.frame;
    const halfway = 1000 / stepMs;
    engine.schedule(event(engine, halfway, 3, { demoDriveTorque: 0 }));
    engine.schedule(event(engine, 0, 2, { breakerCommand: 'close' }));
    engine.schedule(event(engine, 0, 1, { demoDriveTorque: 0.12 }));
    engine.play();
    const advance = (wallMs: number) => {
      now += wallMs;
      const batch = engine.advanceBatch();
      if (batch.pendingTicks > 0) expect(engine.advanceBatch().pendingTicks).toBe(0);
    };
    for (let i = 0; i < 5; i++) advance(100);
    expect(engine.setPlaybackSpeed(2).accepted).toBe(true);
    for (let i = 0; i < 5; i++) advance(50);
    expect(engine.snapshot.clock.tick).toBe(halfway);
    engine.pause();
    now += 2000;
    expect(engine.advanceBatch().advancedTicks).toBe(0);
    expect(engine.snapshot.clock.simulatedTime).toBe(1);
    engine.applyBoundary();
    expect(engine.singleStep().accepted).toBe(true);
    expect(engine.snapshot.clock.tick).toBe(halfway + 1);
    engine.play();
    for (let i = 0; i < 9; i++) advance(50);
    advance((100 - stepMs) / 2);
    const history = engine.history;
    expect(engine.snapshot.clock).toMatchObject({ tick: 2 * halfway, simulatedTime: 2 });
    expect(history.samples.rows.map(row => row.tick)).toEqual(Array.from({ length: 21 }, (_, i) => i * halfway / 10));
    expect(history.events.rows).toMatchObject([
      { outcome: { appliedTick: 0, event: { seq: 1 } } },
      { outcome: { status: 'rejected', event: { seq: 2 } } },
      { outcome: { appliedTick: halfway, event: { seq: 3 } } },
    ]);
    for (const { point: { time }, data } of history.samples.rows) {
      const driven = Math.min(time, 1);
      const speed = 1 + 0.02 * driven;
      const angle = initialAngle + omegaBase * (time + 0.01 * driven ** 2 + 0.02 * Math.max(0, time - 1));
      expect(data.rotorSpeedPu).toBeCloseTo(speed, 12);
      expect(data.rotorAngle).toBeCloseTo(angle, 10);
      expect(data.kineticEnergy).toBeCloseTo(30 * speed ** 2, 10);
    }

    const replay = setup({}, { inputs });
    expect(replay.snapshot.frame).toEqual(initial);
    for (const row of history.events.rows) {
      if (row.kind === 'command') expect(replay.schedule(row.outcome.event).status).toBe('accepted');
    }
    for (let i = 0; i < 2 * halfway; i++) replay.singleStep();
    expect(replay.history).toEqual(history);
    expect(replay.snapshot.frame).toEqual(engine.snapshot.frame);
  });
});
