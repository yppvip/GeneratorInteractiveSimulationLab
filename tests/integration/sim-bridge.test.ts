import { afterEach, expect, test, vi } from 'vitest';
import { SimBridge } from '../../src/application/simBridge';
import { SnapshotStore } from '../../src/application/snapshotStore';
import type { SimulationAction, WorkerCommand, WorkerSnapshot } from '../../src/sim/contracts/worker';
import { SimulationRuntime } from '../../src/sim/worker/runtime';
import { initialAngle, omegaBase, setup } from '../fixtures/rotor';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function session(now = () => Date.now(), trackHistory = false) {
  vi.useFakeTimers({ now: 0 });
  const engine = setup({}, { now, inputs: { demoDriveTorque: 0.12 } });
  const snapshots: WorkerSnapshot[] = [];
  const store = new SnapshotStore();
  store.begin(engine.identity.runId, 0);
  const runtime = new SimulationRuntime(engine, snapshot => {
    snapshots.push(snapshot);
    store.receive(structuredClone(snapshot));
  });
  runtime.receive({
    ...engine.identity, seq: 0, type: 'init', hidden: false,
    scene: { modelId: engine.snapshot.modelId, modelVersion: engine.snapshot.modelVersion, trackHistory },
  });
  let seq = 0;
  function send(action: SimulationAction) {
    const command = { ...engine.identity, seq: ++seq, ...action };
    if (action.type === 'reset') store.begin(command.runId, command.generation + 1);
    runtime.receive(command);
    return command;
  }
  return { engine, runtime, store, snapshots, send };
}

test('趋势增量按 10 Hz 合并，保留同 tick 前后帧并隔离旧代际', () => {
  const { engine, store, send, snapshots } = session(() => Date.now(), true);
  send({ type: 'play' });
  vi.advanceTimersByTime(1000);
  send({ type: 'pause' });
  expect(store.getSnapshot().history.samples.map(row => row.tick)).toEqual(engine.history.samples.rows.map(row => row.tick));
  expect(snapshots.flatMap(row => row.historyChanges!.samples)).toHaveLength(11);
  send({ type: 'schedule', patch: { demoDriveTorque: 0.1 } });
  send({ type: 'schedule', patch: { demoDriveTorque: 0.2 } });
  const { history } = store.getSnapshot();
  expect(history.samples).toHaveLength(11);
  expect(history.events).toEqual(engine.history.events.rows);
  expect(history.samples.at(-1)?.point.context.inputs.demoDriveTorque).toBe(0.2);
  expect(Object.isFrozen(history.events[0])).toBe(true);
  const stale = snapshots.at(-1)!;
  send({ type: 'reset' });
  store.receive({ ...stale, seq: stale.seq + 100 });
  expect(store.getSnapshot().history.events).toHaveLength(0);
  expect(store.getSnapshot().history.samples.map(row => row.tick)).toEqual([0]);
});

test('TC-E02 以 20 Hz 发布运行快照，倍率改变墙时推进，历史仍按 10 Hz 采样', () => {
  const { engine, send, snapshots, store } = session();
  send({ type: 'schedule', targetTick: 500, patch: { demoDriveTorque: 0 } });
  send({ type: 'play' });
  const start = snapshots.length;
  vi.advanceTimersByTime(1000);
  expect(snapshots.slice(start).map(item => item.clock.tick)).toEqual(Array.from({ length: 20 }, (_, i) => 25 * (i + 1)));
  expect(store.getSnapshot().previous?.clock.tick).toBe(475);
  expect(store.getSnapshot().lastEvent?.status).toBe('accepted');
  send({ type: 'speed', speed: 2 });
  vi.advanceTimersByTime(500);
  const { current, lastEvent } = store.getSnapshot();
  expect(current?.clock).toMatchObject({ tick: 1000, simulatedTime: 2, playbackSpeed: 2 });
  expect(lastEvent).toMatchObject({ status: 'applied', appliedTick: 500 });
  expect(current?.frame?.data.rotorSpeedPu).toBeCloseTo(1.02, 12);
  expect(current?.frame?.data.rotorAngle).toBeCloseTo(initialAngle + omegaBase * 2.03, 10);
  expect(current?.frame?.data.kineticEnergy).toBeCloseTo(31.212, 10);
  expect(engine.history.samples.rows).toHaveLength(21);
  send({ type: 'pause' });
  expect(store.getSnapshot().previous).toBeNull();
  vi.advanceTimersByTime(2000);
  expect(engine.snapshot.clock.tick).toBe(1000);
  send({ type: 'step' });
  expect(engine.snapshot.clock).toMatchObject({ tick: 1001, simulatedTime: 1001 * 0.002 });
});

test('批次积压分次让出事件循环，复位取消待执行批次及旧代际计划', () => {
  let now = 0;
  const { engine, runtime, send, store, snapshots } = session(() => now);
  const old = send({ type: 'schedule', targetTick: 70, patch: { demoDriveTorque: 0 } });
  send({ type: 'play' });
  const stale = snapshots.at(-1)!;
  now = 200;
  vi.advanceTimersByTime(50);
  expect(engine.snapshot.clock.tick).toBe(64);
  expect(vi.getTimerCount()).toBe(1);
  send({ type: 'reset' });
  expect(vi.getTimerCount()).toBe(0);
  runtime.receive({ ...old, seq: 99 });
  store.receive({ ...stale, seq: 99 });
  vi.advanceTimersByTime(1000);
  expect(store.getSnapshot()).toMatchObject({
    current: { generation: 1, clock: { tick: 0, status: 'ready' } }, previous: null, lastEvent: null,
  });
  expect(engine.history.events.rows).toHaveLength(0);
  expect(engine.history.samples.rows).toHaveLength(1);
  send({ type: 'play' });
  now += 200;
  vi.advanceTimersByTime(51);
  expect(engine.snapshot.clock.tick).toBe(100);
  expect(engine.history.events.rows).toHaveLength(0);
  expect(store.getSnapshot().current?.clock.tick).toBe(100);
});

test('同 tick 按 seq 确认应用或拒绝，重复命令与跨实例消息不再执行', () => {
  const { engine, runtime, send, snapshots } = session();
  send({ type: 'schedule', targetTick: 1, patch: { demoDriveTorque: 0.12 } });
  send({ type: 'schedule', targetTick: 1, patch: { breakerCommand: 'close' } });
  const command = send({ type: 'schedule', targetTick: 1, patch: { demoDriveTorque: 0.05 } });
  runtime.receive(command);
  runtime.receive({ ...command, runId: 'other', seq: 4 });
  runtime.receive({ ...command, schemaVersion: 2 as 1, seq: 4 });
  expect(snapshots).toHaveLength(4);
  send({ type: 'play' });
  vi.advanceTimersByTime(50);
  expect(snapshots.at(-1)?.replies).toMatchObject([
    { seq: 1, status: 'applied', appliedTick: 1 },
    { seq: 2, status: 'rejected', reason: '模拟联锁拒绝闭合' },
    { seq: 3, status: 'applied', appliedTick: 1 },
  ]);
  expect(snapshots.at(-1)?.clock.tick).toBe(25);
  expect(engine.history.events.rows).toHaveLength(3);
  expect(engine.snapshot.frame?.point.context.inputs.demoDriveTorque).toBe(0.05);
});

test('隐藏暂停清除调度，恢复可见后等待显式播放，暂停边界原地应用命令', () => {
  const { send, store, engine } = session();
  send({ type: 'play' });
  vi.advanceTimersByTime(50);
  send({ type: 'schedule', patch: { demoDriveTorque: 0 } });
  expect(store.getSnapshot().lastEvent?.status).toBe('accepted');
  send({ type: 'visibility', hidden: true });
  expect(store.getSnapshot()).toMatchObject({
    current: { clock: { tick: 25, status: 'paused', reasonCode: 'hidden' } },
    lastEvent: { status: 'applied', appliedTick: 25 },
  });
  send({ type: 'play' });
  expect(store.getSnapshot().error).toContain('隐藏');
  send({ type: 'visibility', hidden: false });
  vi.advanceTimersByTime(2000);
  expect(engine.snapshot.clock.tick).toBe(25);
  send({ type: 'play' });
  vi.advanceTimersByTime(50);
  expect(engine.snapshot.clock.tick).toBe(50);
});

test('墙钟落后保护和求解故障立即发布，失败命令不显示为已应用', () => {
  let now = 0;
  const { send, store, engine } = session(() => now);
  send({ type: 'play' });
  now = 251;
  vi.advanceTimersByTime(50);
  expect(store.getSnapshot().current?.clock).toMatchObject({ tick: 0, reasonCode: 'wall-lag' });
  expect(vi.getTimerCount()).toBe(0);
  send({ type: 'schedule', patch: { demoDriveTorque: 1.5 } });
  send({ type: 'play' });
  for (let i = 0; i < 24; i++) {
    now += 50;
    vi.advanceTimersByTime(50);
  }
  send({ type: 'schedule', patch: { demoDriveTorque: 1.5 } });
  now += 50;
  vi.advanceTimersByTime(50);
  expect(store.getSnapshot().current?.clock.status).toBe('faulted');
  expect(store.getSnapshot().lastEvent).toMatchObject({ status: 'rejected', targetTick: 600 });
  expect(engine.history.events.rows.at(-1)?.kind).toBe('diagnostic');
  expect(store.getSnapshot().current?.frame).toEqual(engine.snapshot.frame);
  expect(vi.getTimerCount()).toBe(0);
});

test('只读外部 store 过滤旧序号、错误身份和倒退 tick，退订后停止通知', () => {
  const { send, store, snapshots } = session();
  const listener = vi.fn();
  const unsubscribe = store.subscribe(listener);
  send({ type: 'step' });
  const state = store.getSnapshot();
  const current = state.current!;
  expect(Object.isFrozen(current.frame?.point.state)).toBe(true);
  expect(Object.isFrozen(current.frame?.point.context.inputs)).toBe(true);
  expect(Object.isFrozen(current.replies[0])).toBe(true);
  const newer = { ...current, seq: 99 };
  for (const message of [
    current, snapshots[0], { ...newer, runId: 'other' }, { ...newer, generation: 1 },
    { ...newer, schemaVersion: 2 as 1 }, { ...snapshots[0], seq: 99 },
    { ...newer, frame: snapshots[0].frame },
  ]) store.receive(message);
  expect(store.getSnapshot()).toBe(state);
  expect(listener).toHaveBeenCalledTimes(1);
  unsubscribe();
  send({ type: 'reset' });
  expect(listener).toHaveBeenCalledTimes(1);
});

test('桥接断线终止 Worker 并解除可见性监听，旧连接的回调不能污染新连接', () => {
  const workers: FakeWorker[] = [];
  class FakeWorker {
    onmessage?: (event: { data: WorkerSnapshot }) => void;
    onerror?: () => void;
    postMessage = vi.fn<(message: WorkerCommand) => void>();
    terminate = vi.fn();
    constructor() { workers.push(this); }
  }
  const page = new EventTarget();
  vi.stubGlobal('document', page);
  vi.stubGlobal('Worker', FakeWorker);
  const bridge = new SimBridge();
  bridge.connect();
  const first = workers[0];
  const init = first.postMessage.mock.calls[0][0];
  expect(init).toMatchObject({ type: 'init', seq: 0, generation: 0 });
  bridge.send({ type: 'reset' });
  expect(bridge.getSnapshot().resetting).toBe(true);
  expect(first.postMessage.mock.calls[1][0]).toMatchObject({ type: 'reset', generation: 0 });
  first.onerror?.();
  expect(bridge.getSnapshot()).toMatchObject({ disconnected: true, error: '仿真 Worker 运行失败。' });
  expect(first.terminate).toHaveBeenCalledOnce();
  page.dispatchEvent(new Event('visibilitychange'));
  expect(first.postMessage).toHaveBeenCalledTimes(2);
  const dispose = bridge.connect();
  const second = workers[1];
  expect(second.postMessage.mock.calls[0][0].runId).not.toBe(init.runId);
  first.onerror?.();
  expect(bridge.getSnapshot().disconnected).toBe(false);
  dispose();
  expect(second.terminate).toHaveBeenCalledOnce();
});
