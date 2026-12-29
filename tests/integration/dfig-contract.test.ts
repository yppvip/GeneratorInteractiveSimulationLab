import { expect, test } from 'vitest';
import { captureExperiment } from '../../src/data/experimentRecord';
import { exportCSV, exportJSON, parseExperiment } from '../../src/data/exportExperiment';
import { createWindTestRegistry, dfigMockScene, mockPorts } from '../../src/labs/wind/registry';
import { guides } from '../../src/presets/experiments';
import { canConnect } from '../../src/sim/contracts/ports';
import type { SimulationAction, WorkerSnapshot } from '../../src/sim/contracts/worker';
import { SimulationEngine, type ModelRegistry } from '../../src/sim/core/engine';
import { replay } from '../../src/sim/core/replay';
import { createModelRegistry } from '../../src/sim/worker/registry';
import { SimulationRuntime } from '../../src/sim/worker/runtime';

function runMock(stepMs: 1 | 2) {
  const scene = { ...dfigMockScene, inputs: { simulationStep: stepMs } };
  const engine = new SimulationEngine(createWindTestRegistry(), { ...scene, runId: 'wind', now: () => 0 });
  let snapshot!: WorkerSnapshot;
  const runtime = new SimulationRuntime(engine, value => { snapshot = structuredClone(value); });
  let seq = 0;
  runtime.receive({ ...engine.identity, type: 'init', seq: seq++, hidden: false, scene });
  function send(action: SimulationAction) {
    runtime.receive({ ...engine.identity, ...action, seq: seq++ });
    return snapshot;
  }
  return { engine, initial: snapshot, send };
}

test.each([1, 2] as const)('P10 双向能流与 DC 储能账本，步长 %i ms', stepMs => {
  const { initial, send, engine } = runMock(stepMs);
  const ticks = 50 / stepMs;
  expect(mockPorts(initial).link.storedEnergy).toBe(1e6);
  expect(mockPorts(initial).machine.rotor.activePower).toBe(0);
  let previous = 1e6;
  for (const [speed, rotorW, expectedEnergy] of [[255, 200000, 1002400], [245, -200000, 999800]]) {
    const event = send({ type: 'schedule', patch: { shaftSpeedCommand: speed } });
    expect(event.replies.at(-1)).toMatchObject({ status: 'applied', appliedTick: event.clock.tick });
    const snapshot = send({ type: 'step', ticks });
    const { machine, rsc, gsc, link, lossW } = mockPorts(snapshot);
    const { stator, rotor, shaft } = machine;
    expect(stator.activePower).toBe(8);
    expect(rotor.activePower * 1e6).toBeCloseTo(rotorW, 8);
    expect(rotor.positive).toBe('out');
    expect(shaft.positive).toBe('in');
    expect(shaft.activePower).toBeCloseTo(shaft.torque * shaft.speed, 8);
    expect(shaft.activePower).toBeCloseTo(8e6 + rotorW, 8);
    expect(rsc.ac.activePower).toBeCloseTo(rotorW, 8);
    expect(gsc.ac.activePower).toBeCloseTo(0.75 * rotorW, 8);
    expect(lossW).toBe(2000);
    expect(rsc.dc.activePower).toBeCloseTo(rsc.ac.activePower - lossW, 8);
    expect(gsc.dc.activePower).toBeCloseTo(gsc.ac.activePower, 8);
    expect(canConnect(rsc.dc, gsc.dc)).toBe(true);
    expect(canConnect(rotor, rsc.ac)).toBe(false);
    for (const port of [shaft, stator, rotor, rsc.ac, rsc.dc, gsc.ac, gsc.dc, link.terminal]) {
      expect(port.sample).toEqual({ tick: snapshot.clock.tick, time: snapshot.clock.simulatedTime, unit: 's' });
    }
    for (const dc of [rsc.dc, gsc.dc, link.terminal]) {
      expect(dc.voltage * dc.current).toBeCloseTo(dc.activePower, 8);
    }
    expect(link.storedEnergy).toBeCloseTo(0.5 * link.capacitance * link.terminal.voltage ** 2, 8);
    expect(link.storedEnergy).toBeCloseTo(expectedEnergy, 8);
    expect(link.storedEnergy - previous).toBeCloseTo((rotorW - gsc.ac.activePower - lossW) * 0.05, 8);
    expect(link.terminal.activePower).toBeCloseTo((link.storedEnergy - previous) / 0.05, 8);
    previous = link.storedEnergy;
  }
  expect(engine.history.samples.rows.map(row => row.tick)).toEqual([0, 2 * ticks]);
  expect(engine.history.events.rows.map(row => row.tick)).toEqual([0, ticks]);
});

test('复位隔离旧代际和排队指令，越界事件拒绝且不改写储能', () => {
  const { initial, send, engine } = runMock(2);
  const rejected = send({ type: 'schedule', patch: { shaftSpeedCommand: 300 } });
  expect(rejected.replies.at(-1)).toMatchObject({ status: 'rejected', targetTick: 0 });
  expect(rejected.frame).toEqual(initial.frame);
  send({ type: 'schedule', patch: { shaftSpeedCommand: 255 } });
  send({ type: 'step', ticks: 25 });
  send({ type: 'schedule', targetTick: 30, patch: { shaftSpeedCommand: 245 } });
  const reset = send({ type: 'reset' });
  expect(reset.generation).toBe(1);
  expect(reset.frame).toEqual(initial.frame);
  expect(reset.historyChanges?.events).toEqual([]);
  expect(engine.schedule({ ...initial, targetTick: 0, seq: 99, patch: { shaftSpeedCommand: 245 } }).status).toBe('rejected');
  expect(mockPorts(send({ type: 'step', ticks: 50 })).link.storedEnergy).toBe(1e6);
  expect(engine.history.events.rows).toHaveLength(0);
});

test('测试桩只能通过独立测试注册表访问，生产场景与导入入口拒绝测试桩', () => {
  const { modelId, modelVersion } = dfigMockScene;
  expect(() => createModelRegistry().resolve(modelId, modelVersion)).toThrow('未注册模型');
  expect(createWindTestRegistry().resolve(modelId, modelVersion).capabilities).toContain('contract-test');
  expect(Object.values(guides).some(guide => guide.scene.modelId === modelId)).toBe(false);
  expect(() => parseExperiment(JSON.stringify({ presetId: modelId, modelId, modelVersion }))).toThrow('未知实验工况');
  expect(() => mockPorts({ ...runMock(2).initial, modelId: 'hydro-workbench' })).toThrow('DFIG');
});

function hydroRecord(registry: ModelRegistry, presetId: string) {
  const scene = guides[presetId].scene;
  const engine = new SimulationEngine(registry, { ...scene, runId: 'hydro', now: () => 0 });
  const initial = engine.snapshot.frame!;
  const patch = presetId === 'hydro-workbench' ? { gateCommand: 0.4 } : { demoDriveTorque: 0.05 };
  expect(engine.schedule({ ...engine.identity, targetTick: 10, seq: 1, patch }).status).toBe('accepted');
  for (let i = 0; i < 100; i++) expect(engine.singleStep().accepted).toBe(true);
  const snapshot = { ...engine.snapshot, seq: 1, replies: [] };
  const record = captureExperiment(presetId, snapshot, initial, engine.takeHistoryChanges());
  return { ...record, id: 'same-record', createdAt: 0 };
}

test.each(['hydro-workbench', 'hydro-rotor'])('扩展前后 %s 帧、事件及 CSV/JSON 一致，旧记录可重放', presetId => {
  const original = hydroRecord(createModelRegistry(), presetId);
  const extended = createWindTestRegistry();
  const after = hydroRecord(extended, presetId);
  expect(after).toEqual(original);
  expect(exportCSV(after)).toBe(exportCSV(original));
  expect(exportJSON(after)).toBe(exportJSON(original));
  expect(original.events[0]).toMatchObject({ kind: 'command', outcome: { status: 'applied', appliedTick: 10 } });
  expect(original.samples.map(frame => frame.tick)).toEqual([0, 50, 100]);
  const { target } = parseExperiment(exportJSON(original));
  const engine = new SimulationEngine(extended, { ...target, runId: 'restored', now: () => 0 });
  replay(engine, target.replay!);
  expect(engine.snapshot.frame).toEqual(original.final);
  expect(engine.reset().accepted).toBe(true);
  expect(engine.snapshot.frame).toEqual(original.initial);
});
