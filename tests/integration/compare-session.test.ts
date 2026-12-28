import { afterEach, expect, test, vi } from 'vitest';
import { CompareSession, compareBase, compareScenes, missingIntervals, powerDifference } from '../../src/application/compareSession';
import { SnapshotStore } from '../../src/application/snapshotStore';
import { dynamicModel } from '../../src/labs/sync/dynamicModel';
import { cageModel } from '../../src/models/induction/cageModel';
import course from '../../src/presets/compare-generators.json';
import type { ModelDescriptor } from '../../src/sim/contracts/model';
import type { SimulationAction, SimulationScene, WorkerSnapshot } from '../../src/sim/contracts/worker';
import { MAX_TICKS_PER_BATCH } from '../../src/sim/core/clock';
import { magnitude, type Complex } from '../../src/sim/math/complex';
import { SimulationRuntime } from '../../src/sim/worker/runtime';
import { setup } from '../fixtures/rotor';

afterEach(() => vi.useRealTimers());

function worker(model: ModelDescriptor) {
  const store = new SnapshotStore();
  const messages: WorkerSnapshot[] = [];
  let runtime: SimulationRuntime;
  let seq = 0;
  return {
    getSnapshot: store.getSnapshot, subscribe: store.subscribe, messages,
    connect(scene: SimulationScene) {
      const engine = setup(model, { ...scene, runId: model.id });
      store.begin(model.id, 0);
      runtime = new SimulationRuntime(engine, snapshot => messages.push(snapshot));
      runtime.receive({ ...engine.identity, seq: seq++, type: 'init', hidden: false, scene });
      return () => { messages.length = 0; };
    },
    send(action: SimulationAction) {
      const current = store.getSnapshot().current!;
      if (action.type === 'reset') store.begin(current.runId, current.generation + 1);
      runtime.receive({ ...current, ...action, seq });
      return seq++;
    },
    deliver() {
      const message = messages.shift()!;
      store.receive(message);
      return message;
    },
    receive: store.receive.bind(store),
  };
}

function pair() {
  vi.useFakeTimers();
  const sync = worker(dynamicModel);
  const cage = worker(cageModel);
  const session = new CompareSession({ sync, cage }, Date.now);
  const stop = session.connect();
  sync.deliver();
  cage.deliver();
  return { sync, cage, session, stop, read: session.getSnapshot };
}

const change = { sync: { fieldCurrentCommand: 110 }, cage: { inductionSpeedCommand: 1500 } };

test('P09 门禁，四组样例在相同初值和共同边界下重复得到相同末帧', () => {
  const { session, read, sync, cage, stop } = pair();
  const results = course.samples.map(sample => {
    session.runSample(sample);
    while (sync.messages.length && cage.messages.length) {
      sync.deliver();
      expect(read().lesson?.stage).not.toBe('result');
      cage.deliver();
    }
    const { lesson, clock, appliedTick } = read();
    expect(lesson).toEqual({ sample, stage: 'result' });
    expect(clock).toMatchObject({ status: 'paused', tick: 500, simulatedTime: 1 });
    expect(appliedTick).toBe(0);
    for (const side of [read().sync, read().cage]) {
      expect(side.history.events).toHaveLength(1);
      expect(side.history.events[0]).toMatchObject({ outcome: { status: 'applied', appliedTick: 0 } });
      expect(side.history.samples).toHaveLength(11);
      expect(side.current!.frame!.tick).toBe(500);
    }
    const a = read().sync.current!.frame!;
    const b = read().cage.current!.frame!;
    const field = 100 + (sample.fieldCurrentCommand - 100) * (1 - Math.exp(-1 / 0.2));
    expect(a.data.fieldCurrent).toBeCloseTo(field, 7);
    expect(b.data.slip).toBeCloseTo((1500 - sample.inductionSpeedCommand) / 1500, 10);
    expect(b.data.reactivePower).toBeLessThan(0);
    const { terminalCurrent: i, terminalVoltage: v } = a.data;
    expect(a.data.activePower).toBeCloseTo(10 * (v!.re * i!.re + v!.im * i!.im), 9);
    expect(a.data.reactivePower).toBeCloseTo(10 * (v!.im * i!.re - v!.re * i!.im), 9);
    expect(Number(b.point.algebraic.magnetizingReactivePower)).toBeCloseTo(
      magnitude(b.point.algebraic.airGapVoltage as Complex) ** 2 / b.point.context.inputs.inductionMagnetizingX!, 10);
    return { a: a.data, b: b.data };
  });
  expect(results[0].a).toEqual(results[2].a);
  expect(results[0].b.activePower).toBeLessThan(0);
  expect(results[1].b.referredRotorCurrent).toEqual({ re: 0, im: 0 });
  expect(results[1].b.activePower).toBeLessThan(0);
  expect(results[2].b.activePower).toBeGreaterThan(0);
  expect(results[3].b).toEqual(results[2].b);
  expect(results[3].a.reactivePower).toBeGreaterThan(results[2].a.reactivePower!);
  session.runSample(course.samples[3]);
  while (sync.messages.length && cage.messages.length) {
    cage.deliver();
    sync.deliver();
  }
  expect(read().sync.current!.frame!.data).toEqual(results[3].a);
  expect(read().cage.current!.frame!.data).toEqual(results[3].b);
  session.step();
  sync.deliver();
  cage.deliver();
  expect(read().lesson).toBeUndefined();
  stop();
});

test('M07/10/13 同一强网基准，按各自极对数算同步速，机端功率按送出为正比较', () => {
  const { read, stop } = pair();
  const a = read().sync.current!.frame!;
  const b = read().cage.current!.frame!;
  for (const frame of [a, b]) {
    const { simulationStep, ...base } = compareBase;
    expect(frame.point.context.inputs).toMatchObject(base);
    expect(read().clock.stepMs).toBe(simulationStep);
    const { terminalVoltage: v, terminalCurrent: i } = frame.data;
    expect(frame.data.activePower).toBeCloseTo((v!.re * i!.re + v!.im * i!.im) * base.basePower, 10);
    expect(frame.data.reactivePower).toBeCloseTo((v!.im * i!.re - v!.re * i!.im) * base.basePower, 10);
  }
  expect(a.data.shaftSpeed).toBeCloseTo(250, 8);
  expect(b.data.synchronousSpeed).toBe(1500);
  expect(b.data.slip).toBeCloseTo(-0.02, 10);
  expect(powerDifference(a, b)!.active).toBeCloseTo(3.264, 3);
  expect(powerDifference(a, b)!.reactive).toBeCloseTo(-3.695, 3);
  stop();
});

test('TC-UI03 双机等候同一边界确认，延迟期间不发布单侧状态或继续推进', () => {
  const { sync, cage, session, read, stop } = pair();
  session.play();
  vi.advanceTimersByTime(32);
  session.apply(change);
  sync.deliver();
  sync.send({ type: 'visibility', hidden: false });
  sync.deliver();
  vi.advanceTimersByTime(64);
  expect(read().sync.current!.clock.tick).toBe(0);
  expect(sync.messages).toHaveLength(0);
  cage.deliver();
  expect(read().sync.current!.clock.tick).toBe(16);
  expect(sync.deliver().replies.at(-1)).toMatchObject({ targetTick: 16, appliedTick: 16 });
  vi.advanceTimersByTime(32);
  expect(read().appliedTick).toBeNull();
  expect(read().sync.current!.frame!.point.context.inputs.fieldCurrentCommand).toBe(100);
  expect(sync.messages).toHaveLength(0);
  expect(cage.deliver().replies.at(-1)).toMatchObject({ targetTick: 16, appliedTick: 16 });
  expect(read().appliedTick).toBe(16);
  expect(read().cage.current!.frame!.data.slip).toBe(0);
  session.setSpeed(2);
  vi.advanceTimersByTime(32);
  session.pause();
  cage.deliver();
  sync.deliver();
  expect(read().sync.current!.clock.tick).toBe(80);
  expect(read().cage.current!.clock.tick).toBe(80);
  expect(read().clock.status).toBe('paused');
  stop();
});

test.each(['sync', 'cage'] as const)('TC-UI03 %s 单侧复位隔离旧代际并分批对齐', side => {
  const { sync, cage, session, read, stop } = pair();
  const reset = side === 'sync' ? sync : cage;
  const other = side === 'sync' ? 'cage' : 'sync';
  session.apply(change);
  cage.deliver();
  sync.deliver();
  session.play();
  for (let i = 0; i < 5; i++) {
    vi.advanceTimersByTime(32);
    sync.deliver();
    cage.deliver();
  }
  session.pause();
  const held = read()[other];
  const stale = read()[side].current!;
  session.reset(side);
  reset.receive({ ...stale, seq: 1000 });
  reset.deliver();
  expect(read()[other]).toBe(held);
  expect(read()[side].current).toMatchObject({ generation: 1, clock: { tick: 0 } });
  expect(read()[side].history.events).toHaveLength(0);
  expect(read()[side].history.samples).toHaveLength(1);
  expect(read().aligned).toBe(false);
  expect(powerDifference(read().sync.current!.frame!, read().cage.current!.frame!)).toBeNull();
  session.step();
  session.apply(change);
  expect(sync.messages.length + cage.messages.length).toBe(0);
  session.align();
  expect(reset.deliver().clock.tick).toBe(MAX_TICKS_PER_BATCH);
  expect(reset.deliver().clock.tick).toBe(80);
  expect(read()[other]).toBe(held);
  expect(read().aligned).toBe(true);
  session.step();
  sync.deliver();
  cage.deliver();
  expect(read().clock.tick).toBe(81);
  stop();
});

test('连续复位两侧后公共时钟归零，隐藏页面时暂停', () => {
  const { sync, cage, session, read, stop } = pair();
  session.step();
  sync.deliver();
  cage.deliver();
  session.reset('cage');
  cage.deliver();
  session.reset('sync');
  sync.deliver();
  expect(read().clock.tick).toBe(0);
  session.play();
  sync.send({ type: 'visibility', hidden: true });
  sync.deliver();
  vi.advanceTimersByTime(32);
  expect(read().clock).toMatchObject({ status: 'paused', reasonCode: 'hidden' });
  expect(cage.messages).toHaveLength(0);
  stop();
});

test('拒绝一侧的公共设定时停止推进，双机复位后恢复', () => {
  const { sync, cage, session, read, stop } = pair();
  session.play();
  session.apply({ ...change, cage: { inductionSpeedCommand: 100 } });
  cage.deliver();
  sync.deliver();
  expect(read().error).toBeTruthy();
  expect(read().appliedTick).toBeNull();
  expect(read().clock.status).toBe('paused');
  session.reset();
  sync.deliver();
  cage.deliver();
  expect(read().error).toBeNull();
  expect(read().aligned).toBe(true);
  stop();
});

test('重放区间区分采样间隔、截断的样本与事件及单侧复位', () => {
  const { sync, read, stop } = pair();
  const history = read().sync.history;
  expect(missingIntervals(history, 1, 1)).toEqual([]);
  expect(missingIntervals(history, 0, 80)).toEqual([[0, 80]]);
  expect(missingIntervals({ ...history, samples: [{ ...history.samples[0], tick: 50 }], samplesTruncated: true }, 90, 120))
    .toEqual([[0, 50], [90, 120]]);
  const events = [{ kind: 'diagnostic' as const, tick: 60, diagnostic: { code: 'test', reason: 'test' } }];
  expect(missingIntervals({ ...history, events, eventsTruncated: true }, 90, 90)).toEqual([[0, 60]]);
  stop();
  expect(sync.messages).toHaveLength(0);
});

test('批量步进拒绝越界数量，单次发布保留全部边界事件', () => {
  const sync = worker(dynamicModel);
  const stop = sync.connect(compareScenes.sync);
  sync.deliver();
  for (const ticks of [0, 1.5, MAX_TICKS_PER_BATCH + 1]) {
    sync.send({ type: 'step', ticks });
    expect(sync.deliver()).toMatchObject({ clock: { tick: 0 }, replies: [{ status: 'rejected' }] });
  }
  sync.send({ type: 'schedule', patch: change.sync, targetTick: 2 });
  sync.deliver();
  sync.send({ type: 'step', ticks: 3 });
  expect(sync.deliver()).toMatchObject({ clock: { tick: 3 }, replies: [{ appliedTick: 2 }, { status: 'accepted' }] });
  stop();
});
