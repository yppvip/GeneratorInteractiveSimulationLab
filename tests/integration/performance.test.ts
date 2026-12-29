import { expect, test } from 'vitest';
import { SnapshotStore } from '../../src/application/snapshotStore';
import { dynamicModel, dynamicPresets } from '../../src/labs/sync/dynamicModel';
import { EVENT_CAPACITY, SAMPLE_CAPACITY } from '../../src/sim/core/history';
import { event, setup } from '../fixtures/rotor';

test('TC-PERF 孤网 PID 与 AVR 负荷阶跃后推进 600 s，核对每步功率及历史容量', () => {
  let now = 0;
  const engine = setup(dynamicModel, { inputs: { ...dynamicPresets.pid, simulationStep: 2 }, now: () => now });
  const store = new SnapshotStore();
  store.begin(engine.identity.runId, engine.identity.generation);
  const publish = (seq: number) => store.receive({
    ...engine.snapshot, seq, replies: [], historyChanges: engine.takeHistoryChanges(),
  });
  publish(1);
  expect(engine.schedule(event(engine, 500, 1, { loadResistance: 1.2 })).status).toBe('accepted');
  expect(engine.play().accepted).toBe(true);
  let maximumResidual = 0;
  let maximumSamples = 0;
  let maximumEvents = 0;
  let peakHeap = 0;
  for (let batch = 0; batch < 12000; batch++) {
    now += 50;
    const result = engine.advanceBatch();
    if (result.advancedTicks !== 25 || result.pendingTicks !== 0) throw new Error('仿真未按固定步长推进。');
    for (const { frame: { data, point, tick } } of result.commits) {
      // The engine validates all state, derivative, algebraic and observation values before committing.
      const residual = data.mechanicalPower! - data.electromagneticPower! - Number(point.algebraic.dampingPower)
        - Number(point.algebraic.acceleratingPowerPu) * point.context.inputs.basePower!;
      if (!Number.isFinite(residual)) throw new Error('功率余额非有限值，tick ' + tick);
      maximumResidual = Math.max(maximumResidual, Math.abs(residual));
    }
    publish(batch + 2);
    const view = store.getSnapshot();
    if (view.current?.frame?.tick !== (batch + 1) * 25) throw new Error('快照与时钟不同步。');
    maximumSamples = Math.max(maximumSamples, view.history.samples.length);
    maximumEvents = Math.max(maximumEvents, view.history.events.length);
    if (batch % 200 === 199) peakHeap = Math.max(peakHeap, process.memoryUsage().heapUsed);
  }
  const { clock, frame, diagnostic } = engine.snapshot;
  const { samples, events } = engine.history;
  expect(clock).toMatchObject({ status: 'running', tick: 300000, simulatedTime: 600 });
  expect(diagnostic).toBeNull();
  expect(frame!.data.machineFrequency).toBeCloseTo(50, 5);
  expect(maximumResidual).toBeLessThan(1e-8);
  expect(maximumSamples).toBe(SAMPLE_CAPACITY);
  expect(maximumEvents).toBeLessThanOrEqual(EVENT_CAPACITY);
  const view = store.getSnapshot();
  expect(view.history.samples).toEqual(samples.rows);
  expect(view.history.events).toEqual(events.rows);
  expect(view.history.samplesTruncated).toBe(true);
  expect(view.previous?.frame?.tick).toBe(299975);
  expect(samples).toMatchObject({ truncated: true, firstTick: 50, lastTick: 300000 });
  expect(samples.rows).toHaveLength(SAMPLE_CAPACITY);
  expect(events.truncated).toBe(false);
  expect(events.rows[0]).toMatchObject({ kind: 'command', outcome: { status: 'applied', appliedTick: 500 } });
  console.log({ maximumResidual, frequencyHz: frame!.data.machineFrequency, maximumSamples, maximumEvents, peakHeap });
}, 180000);

test('TC-PERF 同一 tick 超过事件容量后，快照保留最近 1000 条，复位清空旧代际', () => {
  const engine = setup(dynamicModel, { inputs: dynamicPresets.manual });
  const store = new SnapshotStore();
  store.begin(engine.identity.runId, engine.identity.generation);
  for (let seq = 1; seq <= EVENT_CAPACITY + 1; seq++) {
    expect(engine.schedule(event(engine, 0, seq, { gateCommand: 0.4 + (seq % 2) * 0.01 })).status).toBe('accepted');
    expect(engine.applyBoundary().ok).toBe(true);
    store.receive({ ...engine.snapshot, seq, replies: [], historyChanges: engine.takeHistoryChanges() });
  }
  const before = store.getSnapshot();
  expect(before.history.events).toHaveLength(EVENT_CAPACITY);
  expect(before.history.eventsTruncated).toBe(true);
  expect(before.history.events[0]).toMatchObject({ outcome: { event: { seq: 2 } } });
  expect(before.history.events.at(-1)).toMatchObject({ outcome: { event: { seq: EVENT_CAPACITY + 1 } } });
  expect(before.history.samples).toHaveLength(1);
  expect(engine.reset().accepted).toBe(true);
  store.begin(engine.identity.runId, engine.identity.generation);
  store.receive({ ...engine.snapshot, seq: 1, replies: [], historyChanges: engine.takeHistoryChanges() });
  store.receive(before.current!);
  expect(store.getSnapshot().history.events).toHaveLength(0);
  expect(store.getSnapshot().current?.generation).toBe(1);
});
