import { describe, expect, it } from 'vitest';
import { SnapshotStore } from '../../src/application/snapshotStore';
import { captureExperiment, replayScene, type ExperimentRecord } from '../../src/data/experimentRecord';
import { ExperimentStore, type ExperimentStorage } from '../../src/data/experimentStore';
import { dynamicModel } from '../../src/labs/sync/dynamicModel';
import { disturbancePatches } from '../../src/labs/sync/disturbances';
import { guides } from '../../src/presets/experiments';
import type { ModelInputs } from '../../src/sim/contracts/model';
import type { SimulationScene } from '../../src/sim/contracts/worker';
import { ModelRegistry, SimulationEngine } from '../../src/sim/core/engine';
import { EVENT_CAPACITY } from '../../src/sim/core/history';
import { replay } from '../../src/sim/core/replay';
import { SimulationRuntime } from '../../src/sim/worker/runtime';

const presetId = 'sync-dynamic:manual';
const scene = guides[presetId].scene;

function start(id: string, config: SimulationScene) {
  const registry = new ModelRegistry();
  registry.register(dynamicModel);
  const engine = new SimulationEngine(registry, { ...config, runId: id, now: () => 0 });
  if (config.replay) replay(engine, config.replay);
  const store = new SnapshotStore();
  store.begin(id, 0);
  const runtime = new SimulationRuntime(engine, snapshot => store.receive(snapshot));
  runtime.receive({ ...engine.identity, type: 'init', hidden: false, seq: 0, scene: { ...config, trackHistory: true } });
  const reset = (seq: number) => {
    store.begin(id, engine.identity.generation + 1);
    runtime.receive({ ...engine.identity, type: 'reset', seq });
  };
  return { engine, runtime, store, reset };
}

function recorded(stepMs: 1 | 2 = 2) {
  const { engine, runtime, store } = start('original', { ...scene, inputs: { ...scene.inputs, simulationStep: stepMs } });
  const command = (seq: number, patch: ModelInputs) => runtime.receive({ ...engine.identity, type: 'schedule', seq, patch });
  command(1, disturbancePatches.loadStep);
  command(2, { gateCommand: 0 });
  command(3, { gateCommand: 0.45 });
  for (let seq = 4; seq <= 111; seq++) runtime.receive({ ...engine.identity, type: 'step', seq });
  command(112, disturbancePatches.loadRejection);
  const { initial, current, history } = store.getSnapshot();
  return captureExperiment(presetId, current!, initial!, history);
}

describe('TC-UI03 实验记录', () => {
  it.each([1, 2] as const)('保留 %i ms 初值、同 tick 事件和末端命令，重放后可继续', stepMs => {
    const record: ExperimentRecord = JSON.parse(JSON.stringify(recorded(stepMs)));
    expect(record).toMatchObject({
      schemaVersion: 1, modelId: 'sync-dynamic', modelVersion: '1', topology: 'island',
      stepMs, sampleHz: 10, inputs: { loadResistance: 1.6 }, units: { activePower: 'MW' }, quality: 'complete',
    });
    expect(record.initial.point.context.inputs.loadResistance).toBe(1.6);
    expect(record.samples[0].point.context.inputs.loadResistance).toBe(1.2);
    const commands = record.events.filter(row => row.kind === 'command');
    expect(commands.map(row => [row.tick, row.outcome.event.seq, row.outcome.status])).toEqual([
      [0, 1, 'applied'], [0, 2, 'rejected'], [0, 3, 'applied'], [108, 112, 'applied'],
    ]);
    const { store, engine, runtime, reset } = start('restored', replayScene(record, scene, presetId));
    expect(engine.snapshot.frame).toEqual(record.final);
    expect(store.getSnapshot().history.samples).toEqual(record.samples);
    expect(store.getSnapshot().initial).toEqual(record.initial);
    const restored = store.getSnapshot().history.events.filter(row => row.kind === 'command');
    expect(restored.map(row => row.outcome.event.runId)).toEqual(Array(4).fill('restored'));
    expect(restored.map(row => row.outcome.status === 'applied' ? row.outcome.appliedTick : null)).toEqual([0, null, 0, 108]);
    runtime.receive({ ...engine.identity, type: 'step', seq: 113 });
    expect(engine.snapshot.clock.tick).toBe(109);
    reset(114);
    expect(store.getSnapshot().history.events).toHaveLength(0);
    expect(store.getSnapshot().initial).toEqual(record.initial);
  });

  it('版本、工况、采样、事件与终点异常均拒绝恢复', () => {
    const record = recorded();
    for (const patch of [{ schemaVersion: 2 }, { modelVersion: '2' }, { presetId: 'other' },
      { samples: [] }, { stepMs: 1 }, { quality: 'faulted' }, { eventsTruncated: true }, { samplesTruncated: true }]) {
      expect(() => replayScene({ ...record, ...patch } as ExperimentRecord, scene, presetId)).toThrow();
    }
    for (const patch of [{ events: [] }, { final: { ...record.final, tick: 109 } }]) {
      expect(() => start('invalid', replayScene({ ...record, ...patch }, scene, presetId))).toThrow();
    }
  });

  it('事件环覆盖旧记录后显式标记，复位清除截断状态', () => {
    const { engine, runtime, store, reset } = start('overflow', scene);
    for (let seq = 1; seq <= EVENT_CAPACITY + 1; seq++) {
      runtime.receive({ ...engine.identity, type: 'schedule', seq, patch: { gateCommand: 0 } });
    }
    const { current, initial, history } = store.getSnapshot();
    expect(history.events).toHaveLength(EVENT_CAPACITY);
    const record = captureExperiment(presetId, current!, initial!, history);
    expect(record.quality).toBe('truncated');
    expect(() => replayScene(record, scene, presetId)).toThrow();
    reset(EVENT_CAPACITY + 2);
    expect(store.getSnapshot().history.eventsTruncated).toBeFalsy();
  });

  it('注入配额错误，内存索引和 JSON 可用，重试成功后合并同一 ID', async () => {
    const record = recorded();
    let fail = true;
    const storage: ExperimentStorage = {
      async put() { if (fail) throw new DOMException('quota', 'QuotaExceededError'); },
      async list() {
        if (fail) throw new Error('unavailable');
        return [{ id: record.id, presetId, createdAt: record.createdAt, tick: 108, stepMs: 2,
          eventCount: record.events.length, quality: 'complete', memoryOnly: false }];
      },
      async get() { return fail ? undefined : record; },
    };
    const store = new ExperimentStore(storage);
    expect(await store.save(record)).toEqual({ memoryOnly: true, quota: true });
    expect((await store.list(presetId)).entries).toMatchObject([{ id: record.id, memoryOnly: true }]);
    expect((await store.list('sync-dynamic:grid')).entries).toHaveLength(0);
    const backup = JSON.parse(JSON.stringify(await store.read(record.id)));
    expect(start('backup', replayScene(backup, scene, presetId)).engine.snapshot.frame).toEqual(record.final);
    fail = false;
    expect(await store.save(record)).toEqual({ memoryOnly: false });
    expect((await store.list(presetId)).entries).toMatchObject([{ id: record.id, memoryOnly: false }]);
    await expect(store.read('missing')).rejects.toThrow();
  });
});
