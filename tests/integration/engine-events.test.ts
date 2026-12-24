import { describe, expect, test } from 'vitest';
import { type ModelDescriptor, type ModelInputs, type PlannedEvent } from '../../src/sim/contracts/model';
import { ModelRegistry, SimulationEngine, type EngineOptions } from '../../src/sim/core/engine';

const omegaBase = 2 * Math.PI * 50 / 12;
const initialAngle = Math.PI / 24;

// M05 fixture with a synthetic switch interlock for checking ordered boundary commands.
const rotor: ModelDescriptor = {
  id: 'rotor-mock',
  version: '1',
  level: 'L3',
  capabilities: ['shaft', 'switch'],
  parameters: ['inertiaConstant', 'demoDriveTorque', 'demoCounterTorque', 'breakerCommand', 'connectionMode'],
  channels: ['rotorAngle', 'rotorSpeedPu', 'kineticEnergy', 'breakerClosed'],
  initialize: () => ({ ok: true, state: [initialAngle, 1], discrete: { closed: false } }),
  evaluate: (_time, state, { inputs }) => {
    const net = inputs.demoDriveTorque! - inputs.demoCounterTorque!;
    return {
      ok: true,
      derivatives: [omegaBase * state[1], net / (2 * inputs.inertiaConstant!)],
      algebraic: { net, energy: 10 * inputs.inertiaConstant! * state[1] ** 2 },
    };
  },
  handleEvent: (event, checkpoint) => {
    const request = event.patch.breakerCommand;
    if (request === 'close' && Number(checkpoint.algebraic.net) > 0.1) {
      return { ok: false, reason: '模拟联锁拒绝闭合' };
    }
    return request && request !== 'none'
      ? { ok: true, discrete: { closed: request === 'close' } }
      : { ok: true };
  },
  observe: point => ({
    ok: true,
    data: {
      rotorAngle: point.state[0],
      rotorSpeedPu: point.state[1],
      kineticEnergy: Number(point.algebraic.energy),
      breakerClosed: point.context.discrete.closed === true,
    },
  }),
};

function setup(overrides: Partial<ModelDescriptor> = {}, options: Partial<EngineOptions> = {}) {
  const registry = new ModelRegistry();
  const model = { ...rotor, ...overrides };
  registry.register(model);
  const engine = new SimulationEngine(registry, {
    modelId: model.id, modelVersion: model.version, runId: 'run-a', now: () => 0, ...options,
  });
  return engine;
}

function event(engine: SimulationEngine, targetTick: number, seq: number, patch: ModelInputs): PlannedEvent {
  return { ...engine.identity, targetTick, seq, patch };
}

describe('模型注册、初始化及只读快照', () => {
  test('以 ID 和版本注册模型，拒绝重复注册和重复通道', () => {
    const registry = new ModelRegistry();
    registry.register(rotor);
    registry.register({ ...rotor, version: '2' });
    expect(registry.resolve(rotor.id, '2').version).toBe('2');
    expect(Object.isFrozen(registry.resolve(rotor.id, '1').channels)).toBe(true);
    expect(() => registry.register(rotor)).toThrow('唯一');
    expect(() => registry.resolve(rotor.id, '3')).toThrow('未注册');
    expect(() => registry.register({ ...rotor, version: '3', channels: ['rotorAngle', 'rotorAngle'] })).toThrow('通道');
  });

  test('使用模型声明的默认值，时钟配置与模型状态各自持有', () => {
    const engine = setup({}, { inputs: { simulationStep: 1, playbackSpeed: 0.5, demoDriveTorque: 0.12 } });
    const initial = engine.snapshot;
    expect(initial.clock).toMatchObject({ status: 'ready', tick: 0, stepMs: 1, playbackSpeed: 0.5 });
    expect(initial.frame?.point.context.inputs).toEqual({
      inertiaConstant: 3, demoDriveTorque: 0.12, demoCounterTorque: 0, breakerCommand: 'none', connectionMode: 'open',
    });
    expect(initial.frame?.data).toMatchObject({ rotorSpeedPu: 1, kineticEnergy: 30, breakerClosed: false });
    expect(Object.isFrozen(initial.frame?.point.state)).toBe(true);
    expect(Object.isFrozen(initial.frame?.point.context.inputs)).toBe(true);
    expect(Object.isFrozen(initial.frame?.point.algebraic)).toBe(true);
    expect(Object.isFrozen(initial.frame?.data)).toBe(true);
    engine.singleStep();
    expect(engine.snapshot.frame?.point.time).toBe(0.001);
    expect(initial.frame?.tick).toBe(0);
    expect(initial.frame?.data.rotorSpeedPu).toBe(1);
  });

  test('初始化失败保留原因且无半成品，复位后重新初始化', () => {
    let ready = false;
    const engine = setup({
      initialize: () => ready ? rotor.initialize({}) : { ok: false, reason: '平衡初值不可行' },
    });
    expect(engine.snapshot).toMatchObject({
      frame: null, clock: { status: 'faulted', reason: '平衡初值不可行' },
      diagnostic: { code: 'initialization-failed', time: 0 },
    });
    expect(engine.singleStep().accepted).toBe(false);
    ready = true;
    expect(engine.reset().accepted).toBe(true);
    expect(engine.snapshot).toMatchObject({ generation: 1, diagnostic: null, clock: { status: 'ready', tick: 0 } });
  });

  test('初值维度、非法配置、代数非有限量与缺失读数均在初始化拒绝', () => {
    const failed = [
      setup({ initialize: () => ({ ok: true, state: [1] }) }),
      setup({}, { inputs: { inertiaConstant: 0 } }),
      setup({}, { inputs: { simulationStep: 3 } }),
      setup({}, { inputs: { basePower: 10 } }),
      setup({ evaluate: () => ({ ok: true, derivatives: [0, 0], algebraic: { v: { re: 1, im: NaN } } }) }),
      setup({ observe: () => ({ ok: true, data: { rotorAngle: 0 } }) }),
    ];
    for (const engine of failed) {
      expect(engine.snapshot.frame).toBeNull();
      expect(engine.snapshot.clock.status).toBe('faulted');
      expect(engine.snapshot.diagnostic?.reason).toBeTruthy();
    }
  });

  test('纯代数模型允许空状态，边界改变后立即更新读数', () => {
    const engine = setup({
      parameters: ['loadResistance'],
      channels: ['activePower'],
      initialize: () => ({ ok: true, state: [] }),
      evaluate: (_time, _state, { inputs }) => ({
        ok: true, derivatives: [], algebraic: { power: 10 / inputs.loadResistance! },
      }),
      handleEvent: () => ({ ok: true }),
      observe: point => ({ ok: true, data: { activePower: Number(point.algebraic.power) } }),
    });
    expect(engine.snapshot.frame?.data.activePower).toBe(6.25);
    engine.schedule(event(engine, 0, 1, { loadResistance: 2 }));
    expect(engine.applyBoundary().ok).toBe(true);
    expect(engine.snapshot.frame?.data.activePower).toBe(5);
    expect(engine.snapshot.clock.tick).toBe(0);
    expect(engine.singleStep().accepted).toBe(true);
    expect(engine.snapshot.frame?.point.state).toEqual([]);
  });

  test('观测回调接收候选 tick，拒绝与时钟不一致的通道', () => {
    const engine = setup({
      channels: ['tick', 'simulatedTime'],
      observe: (point, tick) => ({ ok: true, data: { tick, simulatedTime: point.time } }),
    });
    expect(engine.singleStep().commits[0].frame.data).toEqual({ tick: 1, simulatedTime: 0.002 });
    const invalid = setup({
      channels: ['tick'],
      observe: () => ({ ok: true, data: { tick: 0 } }),
    });
    expect(invalid.singleStep().accepted).toBe(false);
    expect(invalid.snapshot.clock).toMatchObject({ tick: 0, status: 'faulted' });
  });
});

describe('TC-E02 计划事件与事务顺序', () => {
  test('乱序入队按 tick 和 seq 执行，条件检查使用前序重解后的代数量', () => {
    const engine = setup();
    const patch = { demoDriveTorque: 0.12 };
    for (const command of [
      event(engine, 1, 1, { demoDriveTorque: 0.05 }),
      event(engine, 0, 4, { breakerCommand: 'close' }),
      event(engine, 0, 2, { breakerCommand: 'close' }),
      event(engine, 0, 1, patch),
      event(engine, 0, 3, { demoCounterTorque: 0.05 }),
    ]) expect(engine.schedule(command).status).toBe('accepted');
    patch.demoDriveTorque = 0;
    expect(engine.snapshot.frame?.point.algebraic.net).toBe(0);
    const first = engine.singleStep().commits[0];
    expect(first.commands.map(item => [item.event.seq, item.status])).toEqual([
      [1, 'applied'], [2, 'rejected'], [3, 'applied'], [4, 'applied'],
    ]);
    expect(first.commands[1]).toMatchObject({ reason: '模拟联锁拒绝闭合' });
    expect(first.commands[2]).toMatchObject({ before: { data: { breakerClosed: false } }, appliedTick: 0 });
    expect(first.commands[3]).toMatchObject({ before: { point: { algebraic: { net: 0.06999999999999999 } } } });
    expect(first.frame.data.breakerClosed).toBe(true);
    expect(first.frame.data.rotorSpeedPu).toBeCloseTo(1 + 0.07 * 0.002 / 6, 14);
    const second = engine.singleStep().commits[0];
    expect(second.commands).toMatchObject([{ status: 'applied', appliedTick: 1 }]);
    expect(second.frame.data.rotorSpeedPu).toBe(first.frame.data.rotorSpeedPu);
    expect(second.frame.tick).toBe(2);
  });

  test('暂停时只重新求解当前边界，显式状态跳变与拓扑保留在同一 tick', () => {
    const engine = setup({
      handleEvent: (command, point) => command.patch.connectionMode === 'grid'
        ? { ok: true, state: [0, point.state[1]], discrete: { closed: true } }
        : { ok: true },
    });
    engine.singleStep();
    const before = engine.snapshot.frame;
    const command = event(engine, 1, 2, { connectionMode: 'grid' });
    engine.schedule(command);
    const result = engine.applyBoundary();
    if (!result.ok) throw new Error(result.reason);
    expect(result.commit.commands[0]).toMatchObject({ appliedTick: 1, before, after: { tick: 1 } });
    expect(engine.snapshot.clock).toMatchObject({ tick: 1, simulatedTime: 0.002, status: 'paused' });
    expect(engine.snapshot.frame?.point.context.inputs.connectionMode).toBe('grid');
    expect(engine.snapshot.frame?.data).toMatchObject({ rotorAngle: 0, rotorSpeedPu: 1, breakerClosed: true });
    expect(engine.schedule(command).status).toBe('rejected');
    expect(engine.schedule(event(engine, 1, 1, { demoDriveTorque: 1 })).status).toBe('rejected');
    expect(engine.schedule(event(engine, 1, 3, { demoDriveTorque: 0.1 })).status).toBe('accepted');
    const followUp = engine.applyBoundary();
    if (!followUp.ok) throw new Error(followUp.reason);
    expect(followUp.commit.commands).toMatchObject([{ appliedTick: 1, event: { seq: 3 } }]);
    expect(engine.snapshot.clock.tick).toBe(1);
    expect(engine.singleStep().commits[0].commands).toEqual([]);
  });

  test('范围、权限和未声明参数拒绝后，后续有效命令仍能提交', () => {
    const engine = setup();
    const before = engine.snapshot.frame;
    engine.schedule(event(engine, 0, 1, { demoDriveTorque: 0.2, demoCounterTorque: 2 }));
    engine.schedule(event(engine, 0, 2, { inertiaConstant: 8 }));
    engine.schedule(event(engine, 0, 3, { netHead: 45 }));
    engine.schedule(event(engine, 0, 4, { demoCounterTorque: 0.1 }));
    const result = engine.applyBoundary();
    if (!result.ok) throw new Error(result.reason);
    expect(result.commit.commands.map(item => item.status)).toEqual(['rejected', 'rejected', 'rejected', 'applied']);
    expect(result.commit.commands[3]).toMatchObject({ before });
    expect(engine.snapshot.frame?.point.context.inputs).toMatchObject({
      demoDriveTorque: 0, demoCounterTorque: 0.1, inertiaConstant: 3,
    });
  });

  test('拒绝重复、过期、无效序号及错误运行身份，复位清除计划并隔离旧代际', () => {
    const engine = setup();
    const future = event(engine, 1, 1, { demoDriveTorque: 0.1 });
    expect(engine.schedule(future).status).toBe('accepted');
    for (const command of [
      future, { ...future, runId: 'other' }, { ...future, schemaVersion: 2 as 1 },
      { ...future, seq: -1 }, { ...future, seq: 1.5 }, { ...future, targetTick: NaN },
      { ...future, seq: 2, patch: { demoDriveTorque: Infinity } },
    ]) expect(engine.schedule(command).status).toBe('rejected');
    engine.singleStep();
    expect(engine.schedule(event(engine, 0, 2, { demoDriveTorque: 1 })).status).toBe('rejected');
    expect(engine.reset().accepted).toBe(true);
    expect(engine.schedule(future).status).toBe('rejected');
    expect(engine.singleStep().commits[0].commands).toEqual([]);
    expect(engine.singleStep().commits[0].commands).toEqual([]);
    expect(engine.snapshot.frame?.point.algebraic.net).toBe(0);
    expect(engine.schedule(event(engine, 2, 1, { demoDriveTorque: 0.12 })).status).toBe('accepted');
  });

  test('虚拟墙钟推进 1000 tick，倍率切换前后按同一事件时序得到 M05 解析解', () => {
    let now = 0;
    const engine = setup({}, { now: () => now });
    engine.schedule(event(engine, 500, 2, { demoDriveTorque: 0 }));
    engine.schedule(event(engine, 0, 1, { demoDriveTorque: 0.12 }));
    engine.play();
    const applied: number[] = [];
    for (let i = 0; i < 100; i++) {
      if (i === 50) expect(engine.setPlaybackSpeed(2).accepted).toBe(true);
      now += i < 50 ? 20 : 10;
      const batch = engine.advanceBatch();
      expect(batch.advancedTicks).toBe(10);
      for (const commit of batch.commits) {
        for (const command of commit.commands) if (command.status === 'applied') applied.push(command.appliedTick);
      }
    }
    expect(applied).toEqual([0, 500]);
    expect(engine.snapshot.clock).toMatchObject({ tick: 1000, simulatedTime: 2 });
    expect(engine.snapshot.frame?.data.rotorSpeedPu).toBeCloseTo(1.02, 12);
    expect(engine.snapshot.frame?.data.rotorAngle).toBeCloseTo(initialAngle + omegaBase * 2.03, 10);
    expect(engine.snapshot.frame?.data.kineticEnergy).toBeCloseTo(31.212, 10);
  });
});

describe('TC-E03 事件切分与故障回滚', () => {
  test('连续保护拒绝候选时回滚同一步的计划命令和离散状态', () => {
    const engine = setup({
      limits: [{
        id: 'trip', direction: 'rising',
        guard: point => point.time - 0.001,
        handle: () => ({ ok: false, reason: '触发保护' }),
      }],
    });
    const before = engine.snapshot.frame;
    engine.schedule(event(engine, 0, 1, { breakerCommand: 'close' }));
    expect(engine.singleStep()).toMatchObject({ accepted: false, commits: [], reason: '触发保护' });
    expect(engine.snapshot.frame).toBe(before);
    expect(engine.snapshot.frame?.data.breakerClosed).toBe(false);
    expect(engine.snapshot.clock).toMatchObject({ tick: 0, status: 'faulted' });
    expect(engine.snapshot.diagnostic).toMatchObject({ code: 'event-failed', eventId: 'trip', time: 0.001 });
  });

  test('限位事件在步内改变离散状态，切分后积分至原终点', () => {
    const engine = setup({
      evaluate: (_time, _state, { discrete }) => ({
        ok: true, derivatives: [discrete.limited ? 0 : 1, 0], algebraic: { energy: 30 },
      }),
      limits: [{
        id: 'limit', direction: 'rising',
        guard: point => point.state[0] - initialAngle - 0.00073,
        handle: point => ({ ok: true, state: [initialAngle + 0.00073, point.state[1]], discrete: { limited: true } }),
      }],
    });
    const commit = engine.singleStep().commits[0];
    expect(commit.continuousEvents).toHaveLength(1);
    const hit = commit.continuousEvents[0];
    expect(Math.abs(hit.offsetSeconds - 0.00073)).toBeLessThanOrEqual(1e-5);
    expect(hit.after.context.discrete.limited).toBe(true);
    expect(commit.frame.point.time).toBe(0.002);
    expect(commit.frame.data.rotorAngle).toBe(initialAngle + 0.00073);
    expect(engine.singleStep().commits[0].continuousEvents).toEqual([]);
  });

  test('事件后重解失败回滚前序命令，暂停边界也进入故障状态', () => {
    const engine = setup({
      evaluate: (time, state, context) => context.inputs.demoDriveTorque === 0.2
        ? { ok: false, reason: '代数残差超限' }
        : rotor.evaluate(time, state, context),
    });
    const before = engine.snapshot.frame;
    engine.schedule(event(engine, 0, 1, { demoDriveTorque: 0.1 }));
    engine.schedule(event(engine, 0, 2, { demoDriveTorque: 0.2 }));
    expect(engine.applyBoundary()).toEqual({ ok: false, reason: '代数残差超限' });
    expect(engine.snapshot.frame).toBe(before);
    expect(engine.snapshot.clock).toMatchObject({ status: 'faulted', tick: 0 });
    expect(engine.snapshot.diagnostic).toMatchObject({ seq: 2, time: 0 });
  });

  test('批次第二步 RK4 子阶段失败，只有第一步的命令和候选获准提交', () => {
    let now = 0;
    const engine = setup({
      evaluate: (time, state, context) => time === 0.003
        ? { ok: false, reason: '网络求解失败' }
        : rotor.evaluate(time, state, context),
    }, { now: () => now });
    engine.schedule(event(engine, 0, 1, { demoDriveTorque: 0.12 }));
    engine.schedule(event(engine, 1, 2, { demoDriveTorque: 0.5 }));
    engine.play();
    now = 10;
    const batch = engine.advanceBatch();
    expect(batch.advancedTicks).toBe(1);
    expect(batch.commits).toHaveLength(1);
    expect(batch.commits[0].commands).toMatchObject([{ appliedTick: 0 }]);
    expect(engine.snapshot.clock).toMatchObject({ status: 'faulted', tick: 1, simulatedTime: 0.002 });
    expect(engine.snapshot.frame).toBe(batch.commits[0].frame);
    expect(engine.snapshot.frame?.point.context.inputs.demoDriveTorque).toBe(0.12);
    expect(engine.snapshot.diagnostic).toMatchObject({ stage: 'k2', time: 0.003, reason: '网络求解失败' });
    expect(engine.reset().accepted).toBe(true);
    expect(engine.singleStep().commits[0].commands).toEqual([]);
  });

  test('终点读数无效或事件跳变维度不符，整步回滚', () => {
    const invalidReading = setup({
      observe: (point, tick) => point.time > 0 ? { ok: true, data: { rotorAngle: NaN } } : rotor.observe(point, tick),
    });
    const invalidJump = setup({ handleEvent: () => ({ ok: true, state: [1] }) });
    for (const engine of [invalidReading, invalidJump]) {
      const before = engine.snapshot.frame;
      engine.schedule(event(engine, 0, 1, { demoDriveTorque: 0.1 }));
      expect(engine.singleStep()).toMatchObject({ accepted: false, commits: [] });
      expect(engine.snapshot.frame).toBe(before);
      expect(engine.snapshot.clock).toMatchObject({ tick: 0, status: 'faulted' });
    }
    expect(invalidReading.snapshot.diagnostic?.time).toBe(0.002);
    expect(invalidJump.snapshot.diagnostic?.seq).toBe(1);
  });
});
