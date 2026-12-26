import { expect, test } from 'vitest';
import { islandModel } from '../../src/models/network/island';
import type { ModelInputs } from '../../src/sim/contracts/model';
import { ModelRegistry, SimulationEngine } from '../../src/sim/core/engine';

function island(inputs: ModelInputs = {}) {
  const registry = new ModelRegistry();
  registry.register(islandModel);
  return new SimulationEngine(registry, {
    runId: 'island', modelId: islandModel.id, modelVersion: islandModel.version, now: () => 0, inputs,
  });
}

test('TC-M09 默认 R 支路反算开度，轴功率包含电枢损失，残差满足平衡门限', () => {
  const engine = island();
  const frame = engine.snapshot.frame!;
  expect(frame.data.gateOpening).toBeCloseTo(0.4012864843401461, 12);
  expect(frame.data.mechanicalPower).toBeCloseTo(3.985828166519043, 12);
  expect(frame.data.electromagneticPower).toBeCloseTo(frame.data.mechanicalPower!, 12);
  expect(frame.data.activePower).toBeLessThan(frame.data.mechanicalPower!);
  expect(Math.abs(Number(frame.point.algebraic.acceleratingPowerPu))).toBeLessThan(1e-7);
  for (let i = 0; i < 500; i++) engine.singleStep();
  expect(engine.snapshot.frame?.data.machineFrequency).toBeCloseTo(50, 12);
  expect(engine.snapshot.frame?.data.rotorSpeedPu).toBeCloseTo(1, 12);
});

test.each(['RL', 'RC'] as const)('%s 支路及非默认容量和水头均按实际平衡开度初始化', loadBranch => {
  const engine = island({ loadBranch, basePower: 5, netHead: 60, polePairs: 4, baseFrequency: 60 });
  const { data, point } = engine.snapshot.frame!;
  expect(data.machineFrequency).toBe(60);
  expect(data.shaftSpeed).toBe(900);
  expect(data.gateOpening).toBeGreaterThan(0);
  expect(data.gateOpening).toBeLessThan(1);
  expect(Math.abs(Number(point.algebraic.acceleratingPowerPu))).toBeLessThan(1e-7);
  expect(data.mechanicalPower).toBeCloseTo(data.electromagneticPower!, 12);
});

test('负载阶跃后频率由转子反馈决定，导叶命令在同一边界生效，复位恢复平衡', () => {
  const engine = island();
  const initial = engine.snapshot.frame;
  engine.schedule({ ...engine.identity, targetTick: 0, seq: 1, patch: { loadResistance: 1.2 } });
  expect(engine.applyBoundary().ok).toBe(true);
  expect(engine.snapshot.frame?.data.gateOpening).toBe(initial?.data.gateOpening);
  expect(engine.snapshot.frame?.point.derivatives[1]).toBeLessThan(0);
  for (let i = 0; i < 100; i++) engine.singleStep();
  const frequency = engine.snapshot.frame!.data.machineFrequency!;
  expect(frequency).toBeLessThan(50);
  expect(engine.snapshot.frame?.point.algebraic.statorImpedance).toEqual({ re: 0.02, im: 1.2 * (frequency / 50) });
  engine.schedule({ ...engine.identity, targetTick: 100, seq: 2, patch: { gateCommand: 0.8 } });
  expect(engine.applyBoundary().ok).toBe(true);
  expect(engine.snapshot.frame?.data.gateOpening).toBe(0.8);
  expect(engine.snapshot.frame?.point.derivatives[1]).toBeGreaterThan(0);
  expect(engine.reset().accepted).toBe(true);
  expect(engine.snapshot.frame).toEqual(initial);
});

test.each([{ netHead: 0 }, { netHead: 5 }, { fieldCurrentCommand: 200, basePower: 20 }])(
  '供能不足 %j 拒绝初始化，禁止钳位伪平衡', inputs => {
    const engine = island(inputs);
    expect(engine.snapshot.frame).toBeNull();
    expect(engine.snapshot.clock.status).toBe('faulted');
    expect(engine.snapshot.diagnostic?.reason).toContain('平衡开度');
  },
);

test('开路零水头的零功率平衡不产生除零', () => {
  const engine = island({ loadBranch: 'open', netHead: 0 });
  expect(engine.snapshot.frame?.data).toMatchObject({ gateOpening: 0, mechanicalPower: 0, electromagneticPower: 0 });
  expect(engine.singleStep().accepted).toBe(true);
});
