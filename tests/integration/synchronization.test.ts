import { expect, test } from 'vitest';
import { measureSync, synchronizerModel } from '../../src/models/network/synchronizer';
import type { ModelInputs } from '../../src/sim/contracts/model';
import { event, setup } from '../fixtures/rotor';

function run(inputs: ModelInputs = {}) {
  const engine = setup(synchronizerModel, { inputs });
  expect(engine.snapshot.diagnostic).toBeNull();
  return engine;
}

test.each([-1, 1])('TC-M14 跨 ±π 的最短角差，方向 %i', sign => {
  const side = { voltage: 1, frequency: 50 };
  const readings = measureSync(
    { ...side, phase: sign * (-Math.PI + 0.04) },
    { ...side, phase: sign * (Math.PI - 0.03) },
  );
  expect(readings.syncPhaseError).toBeCloseTo(sign * 0.07, 12);
});

test.each([-1, 1])('TC-M14 三个精确边界同时满足，方向 %i', sign => {
  const engine = run({
    gridInitialPhase: -sign * Math.PI / 18, gridFrequency: 50 - sign * 0.1,
    gridLineVoltage: 1 / (1 + sign * 0.05),
  });
  engine.schedule(event(engine, 0, 1, { breakerCommand: 'close' }));
  const applied = engine.singleStep().commits[0].commands[0];
  expect(applied.status).toBe('applied');
  if (applied.status !== 'applied') return;
  expect(applied.before.data.syncPhaseError).toBeCloseTo(sign * Math.PI / 18, 12);
  expect(applied.before.data.syncVoltageError).toBeCloseTo(sign * 0.05, 12);
  expect(applied.before.data.syncFrequencyError).toBeCloseTo(sign * 0.1, 12);
  expect(applied.after.point.state).toEqual(applied.before.point.state);
  expect(applied.after.data.breakerClosed).toBe(true);
  expect(applied.after.data.activePower).not.toBe(0);
});

const failures: [ModelInputs, string][] = [
  [{ gridInitialPhase: 0.175 }, '相差'],
  [{ gridInitialPhase: -0.175 }, '相差'],
  [{ gridFrequency: 49.899 }, '频差'],
  [{ gridFrequency: 50.101 }, '频差'],
  [{ gridLineVoltage: 1 / 1.051 }, '电压差'],
  [{ gridLineVoltage: 1 / 0.949 }, '电压差'],
  [{ sourcePhaseSequence: 'ACB' }, '相序'],
  [{ fieldCurrentCommand: 0 }, '不可测'],
];

test.each(failures)('TC-M14 拒绝 %j 且保持断开', (inputs, reason) => {
  const engine = run(inputs);
  engine.schedule(event(engine, 0, 1, { breakerCommand: 'close' }));
  const { commands, frame } = engine.singleStep().commits[0];
  expect(commands[0]).toMatchObject({ status: 'rejected', reason: expect.stringContaining(reason) });
  expect(frame.data).toMatchObject({ breakerClosed: false, activePower: 0, reactivePower: 0 });
  expect(frame.point.context.inputs.breakerCommand).toBe('none');
});

test('同 tick 按 seq 使用更新后的励磁，重复请求拒绝，合闸和分离均保留转子状态', () => {
  const engine = run({ gridInitialPhase: -0.1, fieldCurrentCommand: 80 });
  for (const [seq, patch] of [
    [5, { breakerCommand: 'open' }], [4, { breakerCommand: 'close' }],
    [3, { breakerCommand: 'close' }], [2, { fieldCurrentCommand: 100 }], [1, { breakerCommand: 'close' }],
  ] as const) engine.schedule(event(engine, 0, seq, patch));
  const { commands, frame } = engine.singleStep().commits[0];
  expect(commands.map(c => c.status)).toEqual(['rejected', 'applied', 'applied', 'rejected', 'applied']);
  expect(commands.map(c => c.event.seq)).toEqual([1, 2, 3, 4, 5]);
  expect(engine.history.events.rows).toEqual(commands.map(outcome => ({ kind: 'command', tick: 0, outcome })));
  const close = commands[2];
  const open = commands[4];
  if (close.status !== 'applied' || open.status !== 'applied') throw Error('拓扑未切换');
  expect(close.appliedTick).toBe(0);
  expect(close.before.data.fieldCurrent).toBe(100);
  expect(close.after.point.state).toEqual(close.before.point.state);
  expect(open.before).toEqual(close.after);
  expect(open.after.point.state).toEqual(open.before.point.state);
  expect(frame.data).toMatchObject({ breakerClosed: false, activePower: 0, reactivePower: 0 });
});

test('同一请求的励磁变化先参与预闭合判定，拒绝时回滚整条命令', () => {
  const engine = run();
  engine.schedule(event(engine, 0, 1, { fieldCurrentCommand: 80, breakerCommand: 'close' }));
  const { commands, frame } = engine.singleStep().commits[0];
  expect(commands[0]).toMatchObject({ status: 'rejected', reason: expect.stringContaining('电压差') });
  expect(frame.data).toMatchObject({ fieldCurrent: 100, breakerClosed: false });
});

test.each([1, 2] as const)('步长 %i ms，闭合后转速演化，分离保持瞬时速度，复位重新开路', simulationStep => {
  const engine = setup(synchronizerModel, { inputs: { simulationStep, gridInitialPhase: -0.1 } });
  engine.schedule(event(engine, 1, 1, { breakerCommand: 'close' }));
  engine.schedule(event(engine, 2, 2, { breakerCommand: 'open' }));
  engine.singleStep();
  const closed = engine.singleStep().commits[0];
  expect(closed.commands[0]).toMatchObject({ appliedTick: 1, status: 'applied' });
  expect(closed.frame.data.rotorSpeedPu).toBeLessThan(1);
  const opened = engine.singleStep().commits[0];
  expect(opened.frame.data.rotorSpeedPu).toBe(closed.frame.data.rotorSpeedPu);
  expect(opened.frame.data.activePower).toBe(0);
  engine.reset();
  expect(engine.snapshot.frame?.data).toMatchObject({ breakerClosed: false, rotorSpeedPu: 1 });
});
