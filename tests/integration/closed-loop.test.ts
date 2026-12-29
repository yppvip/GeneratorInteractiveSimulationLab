import { expect, test } from 'vitest';
import { disturbancePresets } from '../../src/labs/sync/disturbances';
import { dynamicModel, dynamicPresets } from '../../src/labs/sync/dynamicModel';
import type { ModelFrame, ModelInputs } from '../../src/sim/contracts/model';
import { magnitude } from '../../src/sim/math/complex';
import { gridStep, islandStep, steady, trips } from '../fixtures/dynamics/benchmarks';
import { event, setup } from '../fixtures/rotor';

type Step = 1 | 2;
type Disturbance = keyof ReturnType<typeof disturbancePresets>;
const trajectoryTimeoutMs = 30000;

function run(inputs: ModelInputs, simulationStep: Step = 2) {
  const engine = setup(dynamicModel, { inputs: { ...inputs, simulationStep } });
  if (!engine.snapshot.frame) throw Error(engine.snapshot.diagnostic?.reason);
  return engine;
}

function trajectory(inputs: ModelInputs, step: Step, action: Disturbance) {
  const engine = run(inputs, step);
  const initial = engine.snapshot.frame!;
  const preset = disturbancePresets(step)[action];
  engine.schedule({ ...engine.identity, seq: 1, ...preset });
  let minimumHz = Infinity;
  let peakGate = 0;
  let peakFieldA = 0;
  let peakAngle = 0;
  let maximumResidual = 0;
  let netWorkMJ = 0;
  let maxEnergyErrorMJ = 0;
  const netMW = (frame: ModelFrame) => {
    const { data, point } = frame;
    const speed = data.rotorSpeedPu!;
    const damping = point.context.inputs.damping! * point.context.inputs.basePower! * speed * (speed - 1);
    return data.mechanicalPower! - data.electromagneticPower! - damping;
  };
  let previous = initial;
  for (let tick = 0; tick < 30000 / step; tick++) {
    const result = engine.singleStep();
    if (!result.accepted) throw Error(result.reason);
    const { frame, commands } = result.commits[0];
    const { data, point } = frame;
    // The discontinuity belongs to the new interval, so integrate from the event's post-frame.
    const change = commands[0];
    if (change?.status === 'applied') previous = change.after;
    netWorkMJ += (netMW(previous) + netMW(frame)) * step / 2000;
    const deltaEnergy = data.kineticEnergy! - initial.data.kineticEnergy!;
    maxEnergyErrorMJ = Math.max(maxEnergyErrorMJ, Math.abs(netWorkMJ - deltaEnergy));
    previous = frame;
    minimumHz = Math.min(minimumHz, data.machineFrequency!);
    peakGate = Math.max(peakGate, data.gateOpening!);
    peakFieldA = Math.max(peakFieldA, data.fieldCurrent!);
    peakAngle = Math.max(peakAngle, Number(point.algebraic.powerAngle ?? 0));
    const residual = data.mechanicalPower! - data.electromagneticPower! - Number(point.algebraic.dampingPower)
      - Number(point.algebraic.acceleratingPowerPu) * point.context.inputs.basePower!;
    maximumResidual = Math.max(maximumResidual, Math.abs(residual));
  }
  const last = engine.snapshot.frame!;
  const samples = engine.history.samples.rows;
  const tail = samples.slice(-31).map(frame => frame.data.machineFrequency!);
  const change = engine.history.events.rows.find(row => row.kind === 'command');
  if (!change || change.kind !== 'command' || change.outcome.status !== 'applied') throw Error('扰动未提交');
  expect(change.outcome.appliedTick).toBe(1000 / step);
  expect(change.outcome.after.point.state).toEqual(change.outcome.before.point.state);
  expect(maximumResidual).toBeLessThan(1e-8);
  expect(maxEnergyErrorMJ / initial.point.context.inputs.basePower!).toBeLessThan(0.002);
  expect(samples).toHaveLength(301);
  return {
    initial, last, samples, change: change.outcome, minimumHz, peakGate, peakFieldA, peakAngle,
    maximumResidual, netWorkMJ, maxEnergyErrorMJ,
    finalHz: last.data.machineFrequency!, tailRange: Math.max(...tail) - Math.min(...tail),
    limitEvents: engine.history.events.rows.filter(row => row.kind === 'continuous'),
  };
}

function auditPair(name: string, normal: ReturnType<typeof trajectory>, half: ReturnType<typeof trajectory>) {
  const maxHz = Math.max(...normal.samples.map((row, i) =>
    Math.abs(row.data.machineFrequency! - half.samples[i].data.machineFrequency!)));
  const deltaWorkMJ = Math.abs(normal.netWorkMJ - half.netWorkMJ);
  expect(maxHz).toBeLessThan(0.01);
  compareKpi(normal.netWorkMJ / 10, half.netWorkMJ / 10, 0.002);
  console.log(name, JSON.stringify({
    minimumHz: normal.minimumHz, finalHz: normal.finalHz, tailRange: normal.tailRange,
    maxHz, deltaWorkMJ, deltaGate: Math.abs(normal.peakGate - half.peakGate),
    deltaFieldA: Math.abs(normal.peakFieldA - half.peakFieldA), deltaAngle: Math.abs(normal.peakAngle - half.peakAngle),
    maximumResidual: Math.max(normal.maximumResidual, half.maximumResidual),
    maxEnergyErrorMJ: Math.max(normal.maxEnergyErrorMJ, half.maxEnergyErrorMJ),
  }));
}

function compareKpi(actual: number, reference: number, floor: number) {
  expect(Math.abs(actual - reference)).toBeLessThanOrEqual(Math.max(floor, Math.abs(reference) * 0.01));
}

test('额定孤网 PID 与 AVR 平衡保持 60 s，机械角连续且无功率漂移', () => {
  const engine = run(dynamicPresets.pid);
  const initial = engine.snapshot.frame!;
  expect(initial.data.gateOpening).toBeCloseTo(steady.gateOpening, 12);
  expect(magnitude(initial.data.terminalVoltage!)).toBeCloseTo(steady.terminalPu, 12);
  expect(initial.point.derivatives.slice(1).every(value => Math.abs(value) < 1e-10)).toBe(true);
  for (let tick = 0; tick < 30000; tick++) {
    if (!engine.singleStep().accepted) throw Error('额定平衡失效');
  }
  const end = engine.snapshot.frame!;
  expect(end.point.time).toBe(60);
  expect(end.data.rotorAngle).toBeCloseTo(steady.angleAt60s, 8);
  expect(end.point.state.slice(1)).toEqual(initial.point.state.slice(1));
  expect(engine.history.events.rows).toHaveLength(0);
}, trajectoryTimeoutMs);

test.each(['manual', 'pid', 'droop'] as const)('TC-D01 %s 负荷阶跃，30 s 峰值、稳态与半步长', mode => {
  const normal = trajectory(dynamicPresets[mode], 2, 'loadStep');
  const half = trajectory(dynamicPresets[mode], 1, 'loadStep');
  const reference = islandStep[mode];
  expect(normal.change.after.data.electromagneticPower).toBeGreaterThan(normal.change.before.data.electromagneticPower!);
  expect(normal.change.after.point.derivatives[1]).toBeLessThan(0);
  expect(normal.minimumHz).toBeCloseTo(reference.minimumHz, 5);
  expect(normal.finalHz).toBeCloseTo(reference.finalHz, 5);
  expect(normal.peakGate).toBeCloseTo(reference.peakGate, 5);
  expect(normal.peakFieldA).toBeCloseTo(reference.peakFieldA, 4);
  for (const key of ['minimumHz', 'finalHz'] as const) compareKpi(normal[key], half[key], 0.01);
  compareKpi(normal.peakGate, half.peakGate, 0.002);
  compareKpi(normal.peakFieldA / 100, half.peakFieldA / 100, 0.002);
  auditPair(mode, normal, half);
  if (mode !== 'manual') {
    expect(normal.peakGate).toBeGreaterThan(steady.gateOpening);
    expect(normal.peakFieldA).toBeGreaterThan(100);
    expect(normal.tailRange).toBeLessThan(0.05);
  }
  if (mode === 'pid') expect(Math.abs(normal.finalHz - 50)).toBeLessThan(0.1);
  if (mode === 'droop') expect(normal.finalHz - 50).toBeCloseTo(-0.4536302093, 6);
}, trajectoryTimeoutMs);

test('长水柱高增益调差对照保留持续振荡，限位交叉有记录', () => {
  const response = trajectory(dynamicPresets.oscillating, 2, 'loadStep');
  console.log('oscillating', response.tailRange, response.limitEvents.length, response.maxEnergyErrorMJ);
  expect(response.tailRange).toBeGreaterThan(1);
  expect(response.peakGate).toBeLessThanOrEqual(1);
  expect(response.samples.every(row => row.data.gateOpening! >= 0.05)).toBe(true);
  expect(response.limitEvents.length).toBeGreaterThan(0);
}, trajectoryTimeoutMs);

test('TC-D02 并网小转矩阶跃，功角振荡及回到母线频率', () => {
  const normal = trajectory(dynamicPresets.grid, 2, 'gridTorqueStep');
  const half = trajectory(dynamicPresets.grid, 1, 'gridTorqueStep');
  auditPair('grid', normal, half);
  expect(normal.initial.point.algebraic.powerAngle).toBeCloseTo(gridStep.initialAngle, 10);
  expect(normal.change.after.point.derivatives[1]).toBeGreaterThan(0);
  expect(normal.peakAngle).toBeCloseTo(gridStep.peakAngle, 6);
  expect(normal.minimumHz).toBeCloseTo(gridStep.minimumHz, 5);
  expect(normal.finalHz).toBeCloseTo(gridStep.finalHz, 6);
  expect(normal.last.point.algebraic.powerAngle).toBeCloseTo(gridStep.finalAngle, 6);
  expect(normal.last.point.algebraic.gridActivePower).toBeCloseTo(gridStep.finalGridMW, 6);
  expect(normal.last.data.activePower).toBeCloseTo(gridStep.finalGridMW, 6);
  expect(Math.abs(normal.finalHz - 50)).toBeLessThan(0.01);
  compareKpi(normal.peakAngle, half.peakAngle, 0.002);
  compareKpi(normal.minimumHz, half.minimumHz, 0.01);
  compareKpi(normal.finalHz, half.finalHz, 0.01);
  compareKpi(Number(normal.last.point.algebraic.powerAngle), Number(half.last.point.algebraic.powerAngle), 0.002);
}, trajectoryTimeoutMs);

function trip(inputs: ModelInputs, action: Disturbance, step: Step) {
  const engine = run(inputs, step);
  engine.schedule({ ...engine.identity, seq: 1, ...disturbancePresets(step)[action] });
  let last: ModelFrame | null = null;
  for (let tick = 0; tick < 7000 / step; tick++) {
    last = engine.snapshot.frame;
    if (!engine.singleStep().accepted) break;
  }
  const { frame, clock, diagnostic } = engine.snapshot;
  expect(clock.status).toBe('faulted');
  expect(frame).toBe(last);
  expect(engine.history.events.rows.at(-1)).toEqual({ kind: 'diagnostic', tick: clock.tick, diagnostic });
  if (!frame || diagnostic?.time === undefined) throw Error('缺少保护证据');
  return { frame, time: diagnostic.time, diagnostic };
}

test('TC-D02 过载失步与无阻尼甩负荷超速，两档均回滚越限候选', () => {
  const results = ([1, 2] as const).map(step => {
    const overload = trip(dynamicPresets.grid, 'gridOverload', step);
    expect(overload.diagnostic.eventId).toBe('loss-of-synchronism');
    expect(Number(overload.frame.point.algebraic.powerAngle)).toBeLessThan(Math.PI / 2);
    expect(Math.abs(overload.time - trips.lossOfSynchronismSeconds)).toBeLessThan(1e-5);
    const release = trip(dynamicPresets.release, 'loadRejection', step);
    expect(release.diagnostic.reason).toContain('超速');
    expect(release.frame.data.rotorSpeedPu).toBeLessThanOrEqual(1.3);
    expect(release.frame.data.activePower).toBe(0);
    expect(Math.abs(release.time - trips.overspeedSeconds)).toBeLessThanOrEqual(0.002);
    return { overload: overload.time, release: release.time };
  });
  expect(Math.abs(results[0].overload - results[1].overload)).toBeLessThanOrEqual(0.002);
  expect(Math.abs(results[0].release - results[1].release)).toBeLessThanOrEqual(0.002);
  console.log('TC-D02 保护时刻', results);
}, trajectoryTimeoutMs);

test('切换控制器保持物理状态，拒绝不可行拓扑和偏置，复位恢复初值', () => {
  const engine = run(dynamicPresets.manual);
  const initial = engine.snapshot.frame!;
  engine.schedule(event(engine, 0, 1, { governorMode: 'pid', avrMode: 'auto' }));
  engine.schedule(event(engine, 0, 2, { connectionMode: 'grid' }));
  const boundary = engine.applyBoundary();
  if (!boundary.ok) throw Error(boundary.reason);
  expect(boundary.commit.commands.map(row => row.status)).toEqual(['applied', 'rejected']);
  expect(boundary.commit.frame.point.state).toEqual(initial.point.state);
  expect(boundary.commit.frame.point.derivatives.slice(1).every(v => Math.abs(v) < 1e-10)).toBe(true);
  engine.schedule(event(engine, 0, 3, { governorMode: 'manual', avrMode: 'manual' }));
  engine.schedule(event(engine, 0, 4, { governorMode: 'droop', speedReference: 1.05 }));
  const restored = engine.applyBoundary();
  if (!restored.ok) throw Error(restored.reason);
  expect(restored.commit.commands.map(row => row.status)).toEqual(['applied', 'rejected']);
  expect(restored.commit.frame.point.state).toEqual(initial.point.state);
  expect(engine.reset().accepted).toBe(true);
  expect(engine.snapshot.frame).toEqual(initial);
  expect(engine.history.events.rows).toHaveLength(0);
});

test('拒绝无平衡根及非法拓扑，并网在非默认容量下按实际基准计量', () => {
  for (const inputs of [{ ...dynamicPresets.grid, gateCommand: 1 }, { ...dynamicPresets.grid, loadBranch: 'R' },
    { ...dynamicPresets.pid, loadBranch: 'open' }, { ...dynamicPresets.grid, governorMode: 'pid' }] as const) {
    expect(setup(dynamicModel, { inputs }).snapshot.clock.status).toBe('faulted');
  }
  const frame = run({ ...dynamicPresets.grid, basePower: 20, baseLineVoltage: 10 }).snapshot.frame!;
  expect(frame.data.electromagneticPower).toBeCloseTo(frame.data.mechanicalPower!, 8);
  expect(frame.data.terminalLineRms).toBeCloseTo(magnitude(frame.data.terminalVoltage!) * 10000, 8);
  expect(frame.point.algebraic.acceleratingPowerPu).toBeCloseTo(0, 10);
});
