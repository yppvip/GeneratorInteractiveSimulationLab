import { describe, expect, test } from 'vitest';
import { createRotorModel, evaluateRotor, initialRotorState } from '../../src/models/hydro/rotor';
import { calculateHydraulics } from '../../src/models/hydro/hydraulics';
import { calculateTurbine } from '../../src/models/hydro/turbine';
import { defaultBaseParameters, type ParameterInputs } from '../../src/sim/contracts/parameters';
import { ModelRegistry, SimulationEngine } from '../../src/sim/core/engine';
import { createPerUnitBase } from '../../src/sim/math/perUnit';

const parameters = { ...defaultBaseParameters, damping: 0 };

function engineFor(inputs: Partial<ParameterInputs>, initialSpeed = 1) {
  const model = createRotorModel(initialSpeed);
  const registry = new ModelRegistry();
  registry.register(model);
  return new SimulationEngine(registry, {
    runId: 'test-rotor', modelId: model.id, modelVersion: model.version, now: () => 0, inputs,
  });
}

describe('TC-M05 独立转子', () => {
  test.each([1, 2])('h=%i ms，恒净转矩 1 s 轨迹及机械功积分', stepMs => {
    const engine = engineFor({ simulationStep: stepMs, demoDriveTorque: 0.15, demoCounterTorque: 0.03, damping: 0 });
    const initial = engine.snapshot.frame!;
    expect(initial.data.shaftInertia).toBeCloseTo(87541.502667, 5);
    expect(initial.data.rotorAngle).toBeCloseTo(Math.PI / 24, 12);
    let work = 0;
    let previousPower = 1.2;
    for (let tick = 0; tick < 1000 / stepMs; tick++) {
      const { frame } = engine.singleStep().commits[0];
      const { drivePower, counterPower, dampingPower } = frame.point.algebraic;
      const power = Number(drivePower) - Number(counterPower) - Number(dampingPower);
      work += (previousPower + power) * stepMs / 2000;
      previousPower = power;
    }
    const data = engine.snapshot.frame!.data;
    expect(data.rotorSpeedPu).toBeCloseTo(1.02, 12);
    expect(data.rotorAngle).toBeCloseTo(26.57263786161367, 10);
    expect(data.kineticEnergy).toBeCloseTo(31.212, 10);
    expect(data.kineticEnergy! - initial.data.kineticEnergy!).toBeCloseTo(work, 10);
    expect(data.shaftSpeed).toBeCloseTo(255, 10);
    expect(data.machineFrequency).toBeCloseTo(51, 10);
    expect(engine.reset().accepted).toBe(true);
    expect(engine.snapshot.frame).toEqual(initial);
    expect(engine.history.samples.rows).toHaveLength(1);
  });

  test('额定平衡 60 s 无转速和动能漂移，机械角连续累积', () => {
    const engine = engineFor({ demoDriveTorque: 0.12, demoCounterTorque: 0.12 });
    for (let tick = 0; tick < 30000; tick++) engine.singleStep();
    expect(engine.snapshot.clock).toMatchObject({ tick: 30000, simulatedTime: 60 });
    expect(engine.snapshot.frame?.data).toMatchObject({ rotorSpeedPu: 1, kineticEnergy: 30, shaftSpeed: 250 });
    expect(engine.snapshot.frame?.data.rotorAngle).toBeCloseTo(1570.9272264887964, 8);
  });

  test('增量阻尼下的转速与一阶解析解一致', () => {
    const engine = engineFor({ demoDriveTorque: 0.12, damping: 0.5 });
    for (let tick = 0; tick < 500; tick++) engine.singleStep();
    expect(engine.snapshot.frame?.data.rotorSpeedPu).toBeCloseTo(1.0191893404889625, 12);
    expect(engine.snapshot.frame?.point.algebraic.dampingPower).toBeGreaterThan(0);
  });

  test('独立扭矩源从静止起动，零速时轴功率为零且加速度有限', () => {
    const engine = engineFor({ demoDriveTorque: 0.12, damping: 0 }, 0);
    expect(engine.snapshot.frame?.point.algebraic.drivePower).toBe(0);
    expect(engine.snapshot.frame?.point.derivatives).toEqual([0, 0.02]);
    engine.singleStep();
    expect(engine.snapshot.frame?.data.rotorSpeedPu).toBeCloseTo(0.00004, 12);
    expect(engine.snapshot.frame?.data.kineticEnergy).toBeCloseTo(4.8e-8, 15);
  });

  test('非默认极对数和基准频率同步改变初角、转速及惯量', () => {
    const engine = engineFor({ polePairs: 2, baseFrequency: 60, basePower: 5, inertiaConstant: 4 });
    const data = engine.snapshot.frame!.data;
    expect(data.rotorAngle).toBeCloseTo(Math.PI / 4, 12);
    expect(data.shaftSpeed).toBe(1800);
    expect(data.kineticEnergy).toBe(20);
    expect(data.shaftInertia).toBeCloseTo(40e6 / (60 * Math.PI) ** 2, 8);
  });

  test('越过上限时拒绝整步，保留最后有效状态和故障诊断', () => {
    const engine = engineFor({ demoDriveTorque: 0.12, damping: 0 }, 1.3);
    const initial = engine.snapshot.frame;
    expect(engine.singleStep()).toMatchObject({ accepted: false, commits: [] });
    expect(engine.snapshot.frame).toBe(initial);
    expect(engine.snapshot.clock).toMatchObject({ status: 'faulted', tick: 0 });
    expect(engine.snapshot.diagnostic?.reason).toContain('1.30');
  });
});

describe('M05 功率输入和转矩输入', () => {
  test('M02 轴功率与转矩在相同转速下产生一致的角加速度', () => {
    const base = createPerUnitBase(parameters);
    const speed = 0.8;
    const { mechanicalPower, mechanicalTorque } = calculateTurbine({
      hydraulicPower: calculateHydraulics().hydraulicPower, rotorSpeedPu: speed,
    });
    const state = initialRotorState(parameters.polePairs, speed);
    const fromPower = evaluateRotor(state, parameters, { kind: 'power', drivePu: mechanicalPower / 10, counterPu: 0 });
    const fromTorque = evaluateRotor(state, parameters, { kind: 'torque', drivePu: mechanicalTorque / base.torqueBase, counterPu: 0 });
    if (!fromPower.ok || !fromTorque.ok) throw new Error('M02 工作点无效');
    expect(fromPower.derivatives[1]).toBeCloseTo(fromTorque.derivatives[1], 12);
    expect(fromPower.algebraic.drivePower).toBeCloseTo(mechanicalPower, 12);
  });

  test.each([0, 0.49999])('功率输入在 %f pu 拒绝除法', speed => {
    expect(evaluateRotor([0, speed], parameters, { kind: 'power', drivePu: 0, counterPu: 0 }))
      .toMatchObject({ ok: false, reason: expect.stringContaining('0.50') });
  });

  test('低于额定速度时增量阻尼功率为负，等效回补', () => {
    const result = evaluateRotor([0, 0.5], { ...parameters, damping: 0.5 }, { kind: 'power', drivePu: 0, counterPu: 0 });
    if (!result.ok) throw new Error(result.reason);
    expect(result.algebraic.dampingPower).toBe(-1.25);
    expect(result.derivatives[1]).toBeCloseTo(0.25 / 6, 12);
  });
});
