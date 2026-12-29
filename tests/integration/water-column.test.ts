import { expect, test } from 'vitest';
import { waterColumnModel } from '../../src/models/hydro/waterColumn';
import { event, setup } from '../fixtures/rotor';

function trajectory(simulationStep: 1 | 2) {
  const engine = setup(waterColumnModel, { inputs: { simulationStep } });
  const initial = engine.snapshot.frame!;
  expect(initial.point.derivatives[0]).toBeCloseTo(0, 12);
  expect(initial.data.hydraulicPower).toBeCloseTo(7.725375, 12);
  engine.schedule(event(engine, 0, 1, { gateCommand: 0.71 }));
  const boundary = engine.applyBoundary();
  if (!boundary.ok) throw Error(boundary.reason);
  const after = boundary.commit.frame;
  expect(after.point.state).toEqual(initial.point.state);
  expect(after.data.turbineHead).toBeCloseTo(43.741321166435235, 10);
  expect(after.data.hydraulicPower).toBeCloseTo(7.509291311247768, 10);
  expect(after.point.derivatives[0]).toBeGreaterThan(0);
  const samples = [];
  for (let tick = 1; tick <= 20000 / simulationStep; tick++) {
    const step = engine.singleStep();
    if (!step.accepted) throw Error('水柱积分失败');
    if (tick % (1000 / simulationStep) === 0) samples.push(step.commits[0].frame.data);
  }
  return samples;
}

test('TC-M01 小开度阶跃的反调、解析轨迹和半步长核对', () => {
  const normal = trajectory(2);
  const half = trajectory(1);
  let maxFlowError = 0;
  let maxPowerDifference = 0;
  for (const [index, data] of normal.entries()) {
    const q = 0.71 * Math.tanh(Math.atanh(0.7 / 0.71) + (index + 1) / (1.5 * 0.71));
    maxFlowError = Math.max(maxFlowError, Math.abs(data.waterFlowPu! - q));
    maxPowerDifference = Math.max(maxPowerDifference, Math.abs(data.hydraulicPower! - half[index].hydraulicPower!));
    expect(data.waterFlowPu).toBeCloseTo(q, 10);
    expect(data.waterFlowPu).toBeCloseTo(half[index].waterFlowPu!, 10);
    expect(data.hydraulicPower).toBeCloseTo(half[index].hydraulicPower!, 9);
  }
  expect(normal[0].hydraulicPower).toBeCloseTo(7.784918798376207, 9);
  expect(normal.at(-1)?.hydraulicPower).toBeCloseTo(7.8357375, 9);
  console.log({ maxFlowError, maxPowerDifference });
});

test('非额定水头平衡以及开度、水头下限和越界拒绝', () => {
  const engine = setup(waterColumnModel, { inputs: { gateCommand: 0.05, netHead: 5 } });
  const frame = engine.snapshot.frame!;
  expect(frame.data.waterFlowPu).toBeCloseTo(0.05 / 3, 12);
  expect(frame.point.derivatives[0]).toBeCloseTo(0, 12);
  engine.schedule(event(engine, 0, 1, { gateCommand: 0 }));
  engine.schedule(event(engine, 0, 2, { netHead: 4.99 }));
  const result = engine.applyBoundary();
  if (!result.ok) throw Error(result.reason);
  expect(result.commit.commands.map(command => command.status)).toEqual(['rejected', 'rejected']);
  expect(engine.snapshot.frame).toEqual(frame);
});

test('负流量和超过流量上限的初值不得提交', () => {
  for (const q of [-1e-6, 4.01]) {
    const engine = setup({ ...waterColumnModel, initialize: () => ({ ok: true, state: [q] }) });
    expect(engine.snapshot.frame).toBeNull();
    expect(engine.snapshot.diagnostic?.reason).toContain('相对流量');
  }
});
