import { expect, test } from 'vitest';
import { disturbancePresets } from '../../src/labs/sync/disturbances';
import { islandModel } from '../../src/models/network/island';
import { synchronizerModel } from '../../src/models/network/synchronizer';
import type { SimulationEngine } from '../../src/sim/core/engine';
import { event, setup } from '../fixtures/rotor';

function closedGrid(simulationStep: 1 | 2, damping: number) {
  const engine = setup(synchronizerModel, { inputs: { simulationStep, damping } });
  engine.schedule(event(engine, 0, 1, { breakerCommand: 'close' }));
  expect(engine.applyBoundary().ok).toBe(true);
  expect(engine.snapshot.frame?.data.breakerClosed).toBe(true);
  return engine;
}

function checkTrip(engine: SimulationEngine, maxTick: number, reason: string) {
  while (engine.snapshot.clock.tick < maxTick) {
    const before = engine.snapshot;
    const step = engine.singleStep();
    if (step.accepted) continue;
    const { diagnostic, frame, clock } = engine.snapshot;
    expect(clock.status).toBe('faulted');
    expect(clock.tick).toBe(before.clock.tick);
    expect(clock.simulatedTime).toBe(before.clock.simulatedTime);
    expect(frame).toBe(before.frame);
    expect(step.commits).toEqual([]);
    if (!frame || diagnostic?.time === undefined) throw Error('缺少保护时刻或最后有效帧');
    expect(diagnostic.reason).toContain(reason);
    expect(diagnostic.time).toBeGreaterThanOrEqual(clock.simulatedTime);
    expect(diagnostic.time).toBeLessThanOrEqual(clock.simulatedTime + clock.stepMs / 1000 + 1e-12);
    expect(engine.history.events.rows.at(-1)).toEqual({ kind: 'diagnostic', tick: clock.tick, diagnostic });
    expect(engine.history.samples.lastTick).toBeLessThanOrEqual(clock.tick);
    expect(engine.singleStep().accepted).toBe(false);
    return { diagnostic, frame, time: diagnostic.time };
  }
  throw Error('未在预期区间内触发保护');
}

test.each([1, 2] as const)('TC-D01 / D02 孤网负荷阶跃与甩负荷，步长 %i ms', simulationStep => {
  const { loadStep, loadRejection } = disturbancePresets(simulationStep);
  for (const preset of [loadStep, loadRejection]) {
    const engine = setup(islandModel, { inputs: { simulationStep } });
    engine.schedule({ ...engine.identity, seq: 1, ...preset });
    for (let tick = 0; tick < preset.targetTick; tick++) engine.singleStep();
    const result = engine.singleStep().commits[0];
    const change = result.commands[0];
    if (change.status !== 'applied') throw Error(change.reason);
    expect(change.appliedTick * simulationStep).toBe(1000);
    expect(change.after.point.state).toEqual(change.before.point.state);
    expect(change.after.data.gateOpening).toBe(change.before.data.gateOpening);
    if (preset === loadStep) {
      expect(change.after.data.electromagneticPower).toBeGreaterThan(change.before.data.electromagneticPower!);
      expect(result.frame.data.machineFrequency).toBeLessThan(50);
    } else {
      expect(change.after.data.electromagneticPower).toBe(0);
      expect(result.frame.data.machineFrequency).toBeGreaterThan(50);
    }
  }
});

test('TC-D01 手动孤网 R=1.6→1.2，30 s 轨迹与半步长核对', () => {
  const frequencies = ([2, 1] as const).map(simulationStep => {
    const engine = setup(islandModel, { inputs: { simulationStep } });
    engine.schedule({ ...engine.identity, seq: 1, ...disturbancePresets(simulationStep).loadStep });
    for (let tick = 0; tick < 30000 / simulationStep; tick++) {
      if (!engine.singleStep().accepted) throw Error('孤网轨迹积分失败');
    }
    return engine.history.samples.rows.map(row => row.data.machineFrequency!);
  });
  const [normal, half] = frequencies;
  expect(normal).toHaveLength(301);
  expect(half).toHaveLength(normal.length);
  expect(normal[11]).toBeCloseTo(49.98509035318, 6);
  expect(normal.at(-1)).toBeCloseTo(49.02891737586, 6);
  expect(Math.max(...normal.map((f, i) => Math.abs(f - half[i])))).toBeLessThan(0.01);
}, 30000);

test('TC-D02 轴转矩小阶跃引起功角和有功振荡，阻尼使频率回到母线频率', () => {
  const engine = closedGrid(2, 3);
  const preset = disturbancePresets(2).gridTorqueStep;
  engine.schedule({ ...engine.identity, seq: 2, ...preset });
  for (let tick = 0; tick < 20000 / 2; tick++) {
    if (!engine.singleStep().accepted) throw Error('并网轨迹积分失败');
  }
  const samples = engine.history.samples.rows;
  const at = (seconds: number) => samples[seconds * 10].data;
  expect(at(1).powerAngle).toBeCloseTo(0, 10);
  expect(at(1.1).powerAngle).toBeCloseTo(0.0124488412, 7);
  expect(at(1.1).activePower).toBeGreaterThan(0);
  expect(at(1.1).machineFrequency).toBeGreaterThan(50);
  expect(samples.some(row => row.data.machineFrequency! < 49.99)).toBe(true);
  expect(at(20).machineFrequency).toBeCloseTo(50, 2);
  expect(at(20).powerAngle).toBeCloseTo(0.06472187275, 6);
  expect(at(20).electromagneticPower).toBeCloseTo(0.5, 2);
  expect(engine.history.events.rows[1]).toMatchObject({
    kind: 'command', outcome: { status: 'applied', appliedTick: preset.targetTick },
  });
}, 15000);

test('TC-D02 超限轴转矩定位失步，保留越限前的并网帧和诊断', () => {
  const times = ([2, 1] as const).map(simulationStep => {
    const engine = closedGrid(simulationStep, 0.5);
    engine.schedule({ ...engine.identity, seq: 2, ...disturbancePresets(simulationStep).gridOverload });
    const { frame, diagnostic, time } = checkTrip(engine, 1500 / simulationStep, '失步');
    expect(diagnostic).toMatchObject({ code: 'event-failed', eventId: 'loss-of-synchronism' });
    expect(frame.data.breakerClosed).toBe(true);
    expect(frame.data.powerAngle).toBeLessThan(Math.PI / 2);
    expect(frame.data.powerAngle).toBeGreaterThan(1.5);
    expect(engine.reset().accepted).toBe(true);
    expect(engine.snapshot.frame?.data.breakerClosed).toBe(false);
    expect(engine.history.events.rows).toHaveLength(0);
    return time;
  });
  expect(Math.abs(times[0] - times[1])).toBeLessThanOrEqual(0.002);
  for (const time of times) expect(Math.abs(time - 1.21559520316)).toBeLessThan(1e-5);
});

test('TC-D02 无阻尼甩负荷按动能解析解核验超速时刻及半步长差', () => {
  const times = ([2, 1] as const).map(simulationStep => {
    const engine = setup(islandModel, { inputs: { simulationStep, damping: 0 } });
    engine.schedule({ ...engine.identity, seq: 1, ...disturbancePresets(simulationStep).loadRejection });
    const { frame, time } = checkTrip(engine, 7000 / simulationStep, '超速');
    expect(frame.data.rotorSpeedPu).toBeLessThanOrEqual(1.3);
    expect(frame.data.rotorSpeedPu).toBeGreaterThan(1.299);
    expect(frame.data.electromagneticPower).toBe(0);
    expect(frame.data.kineticEnergy).toBeCloseTo(30 + (frame.point.time - 1) * frame.data.mechanicalPower!, 8);
    expect(Math.abs(time - 6.1934)).toBeLessThanOrEqual(0.002);
    return time;
  });
  expect(Math.abs(times[0] - times[1])).toBeLessThanOrEqual(0.002);
}, 15000);

test('开路相差跨过 ±π 时允许自由滑移，闭合后负向越限触发保护', () => {
  const open = setup(synchronizerModel, { inputs: { shaftSpeedCommand: 275 } });
  for (let tick = 0; tick < 100; tick++) expect(open.singleStep().accepted).toBe(true);
  expect(open.snapshot.frame?.data.breakerClosed).toBe(false);
  const grid = closedGrid(2, 0.5);
  grid.schedule(event(grid, 0, 2, { demoDriveTorque: -1.5 }));
  const { frame, diagnostic } = checkTrip(grid, 250, '失步');
  expect(frame.data.powerAngle).toBeLessThan(-1.5);
  expect(frame.data.powerAngle).toBeGreaterThan(-Math.PI / 2);
  expect(diagnostic.eventId).toBe('loss-of-synchronism');
});

test('同 tick 命令后的越速候选整体回滚，历史仅保留诊断', () => {
  const engine = setup({
    ...islandModel,
    initialize: () => ({ ok: true, state: [0, 1.3], discrete: { gateOpening: 0.7 } }),
  });
  const initial = engine.snapshot.frame!;
  engine.schedule(event(engine, 0, 1, { loadBranch: 'open' }));
  const { frame } = checkTrip(engine, 1, '超速');
  expect(frame).toBe(initial);
  expect(frame.point.context.inputs.loadBranch).toBe('R');
  expect(engine.history.samples.rows).toEqual([initial]);
  expect(engine.history.events.rows).toHaveLength(1);
});
