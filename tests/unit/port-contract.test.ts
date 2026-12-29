import { expect, expectTypeOf, test } from 'vitest';
import {
  abcToDq0, abcToDqPort, dq0ToAbc, dqPower, phaseRmsToAbc,
  type Converter, type DcLink, type DfigMachine, type VectorControl, type WindInput, type WindTurbine,
} from '../../src/models/wind/contracts';
import { defaultBaseParameters } from '../../src/sim/contracts/parameters';
import {
  canConnect, type Abc, type DcPort, type DqPort, type MechanicalPort, type PhaseRmsPort,
} from '../../src/sim/contracts/ports';
import { complex } from '../../src/sim/math/complex';

const sample = { tick: 25, time: 0.05, unit: 's' } as const;
const identity = { sample, status: { ok: true }, positive: 'out' } as const;
const base = { ...defaultBaseParameters, polePairs: 2 };
const reference = { reference: 'grid', angleRad: Math.PI / 3 } as const;
const stator: PhaseRmsPort = {
  ...identity, kind: 'ac', frame: 'phase-rms', reference, base,
  units: { voltage: 'pu', current: 'pu', activePower: 'MW', reactivePower: 'Mvar' },
  voltage: complex(1), current: complex(0.8, -0.2), activePower: 8, reactivePower: 2,
};
const shaft: MechanicalPort = {
  ...identity, kind: 'mechanical', frame: 'shaft', positive: 'in',
  units: { speed: 'rad/s', torque: 'N·m', activePower: 'W' },
  speed: 150, torque: 60000, activePower: 9e6,
};
const dc: DcPort = {
  ...identity, kind: 'dc', frame: 'dc-link', units: { voltage: 'V', current: 'A', activePower: 'W' },
  voltage: 1000, current: 1000, activePower: 1e6,
};

test('风轮测试桩使用 SI 输入和轴端输出，零风速时叶尖速比缺失', () => {
  const input: WindInput = {
    sample, windSpeed: 10, airDensity: 1.2, sweptArea: 100, radius: 5, pitch: 0, shaftSpeed: 12,
    units: { windSpeed: 'm/s', airDensity: 'kg/m³', sweptArea: 'm²', radius: 'm', pitch: 'rad', shaftSpeed: 'rad/s' },
  };
  const turbine: WindTurbine = {
    evaluate: ({ windSpeed, radius, shaftSpeed }) => ({
      tipSpeedRatio: windSpeed ? radius * shaftSpeed / windSpeed : null,
      powerCoefficient: 0.4,
      shaft: { ...shaft, positive: 'out', speed: shaftSpeed, torque: windSpeed ? 2000 : 0,
        activePower: windSpeed ? 24000 : 0 },
    }),
  };
  const result = turbine.evaluate(input);
  expect(result.tipSpeedRatio).toBe(6);
  expect(result.shaft.activePower).toBe(result.shaft.speed * result.shaft.torque);
  expect(result.shaft.activePower).toBe(0.5 * input.airDensity * input.sweptArea * result.powerCoefficient * input.windSpeed ** 3);
  expect(turbine.evaluate({ ...input, windSpeed: 0 })).toMatchObject({ tipSpeedRatio: null, shaft: { activePower: 0 } });
});

test.each([-1, 1])('DFIG 双交流端口与直流链路保留转子功率符号 %i', sign => {
  const rotor: PhaseRmsPort = { ...stator, current: complex(sign * 0.1), activePower: sign, reactivePower: 0 };
  const machine: DfigMachine<PhaseRmsPort> = { shaft, stator, rotor };
  const ac = abcToDqPort(phaseRmsToAbc(machine.rotor), reference);
  const link: DcLink = {
    terminal: { ...dc, current: sign * dc.current, activePower: sign * dc.activePower },
    capacitance: 0.02, storedEnergy: 10000, units: { capacitance: 'F', storedEnergy: 'J' },
  };
  expect(machine.stator.activePower).toBe(8);
  expect(ac.activePower).toBeCloseTo(sign * 1e6, 8);
  expect(ac.reactivePower).toBeCloseTo(0, 8);
  expect(link.terminal.activePower).toBe(link.terminal.voltage * link.terminal.current);
  expect(link.storedEnergy).toBe(0.5 * link.capacitance * link.terminal.voltage ** 2);
  expect(canConnect(machine.rotor, machine.stator)).toBe(true);
  expect(canConnect(ac, link.terminal)).toBe(false);
});

test('变流器测试桩显式区分 RSC 功率控制和 GSC 直流电压控制', () => {
  const ac = abcToDqPort(phaseRmsToAbc(stator), reference);
  const control: VectorControl = {
    command: (target, measured, _, limit) => ({
      sample: measured.sample, reference: measured.reference, voltage: measured.voltage,
      current: { d: target.mode === 'power' ? limit : 0, q: 0, zero: 0 },
      units: { current: 'A', voltage: 'V' }, limited: target.mode === 'power',
    }),
  };
  const rsc: Converter = {
    side: 'rotor', representation: 'average', mode: 'limited', ac, dc, currentLimitA: 100,
    command: control.command({ mode: 'power', activePower: 1e6, reactivePower: 0, units: 'W/var' }, ac, dc, 100),
  };
  const gsc: Converter = {
    ...rsc, side: 'grid', representation: 'pwm', mode: 'running',
    command: control.command({ mode: 'dc-voltage', voltage: 1000, reactivePower: 0, units: 'V/var' }, ac, dc, 100),
  };
  expect(rsc.command.current.d).toBe(rsc.currentLimitA);
  expect(rsc.command.limited).toBe(true);
  expect(gsc.command.limited).toBe(false);
  expect(gsc.command.sample).toEqual(sample);
  expect(gsc.command.reference).toEqual(reference);
});

test.each([0, Math.PI / 3, -Math.PI / 2, 7 * Math.PI])('Park 往返和零序功率不变，角度 %f', angle => {
  const v: Abc = [3, -1, 5];
  const i: Abc = [-2, 4, 1];
  const dqV = abcToDq0(v, angle);
  const dqI = abcToDq0(i, angle);
  const restored = dq0ToAbc(dqV, angle);
  restored.forEach((value, index) => expect(value).toBeCloseTo(v[index], 12));
  expect(dqV.zero).toBeCloseTo(7 / Math.sqrt(3), 12);
  expect(dqPower(dqV, dqI).activePower).toBeCloseTo(-5, 12);
  expect(abcToDq0([0, 1, -1], 0).q).toBeCloseTo(Math.sqrt(2), 12);
});

test('相 RMS 标幺量经 ABC 显式转换到 dq0，核验相幅值与 P/Q 符号', () => {
  const abc = phaseRmsToAbc(stator);
  const dq = abcToDqPort(abc, reference);
  expect(abc.voltage[0]).toBeCloseTo(Math.SQRT2 * 6300 / Math.sqrt(3) * 0.5, 9);
  expect(dq.voltage.d).toBeCloseTo(6300, 9);
  expect(dq.voltage.q).toBeCloseTo(0, 9);
  expect(dq.current.q).toBeLessThan(0);
  expect(dq.activePower).toBeCloseTo(8e6, 7);
  expect(dq.reactivePower).toBeCloseTo(2e6, 7);
  expect(dq.sample).toEqual(sample);
  expect(dq.units).toEqual({ voltage: 'V', current: 'A', activePower: 'W', reactivePower: 'var' });
  expectTypeOf<PhaseRmsPort>().not.toMatchTypeOf<DqPort>();
  expect(canConnect(stator, abc)).toBe(false);
  expect(canConnect(stator, dq)).toBe(false);
  expect(canConnect(abc, dq)).toBe(false);
});

test('故障、基准、参考角或采样时间不一致时拒绝直连', () => {
  const dq = abcToDqPort(phaseRmsToAbc(stator), reference);
  expect(canConnect(dq, { ...dq, positive: 'in' })).toBe(true);
  expect(canConnect(dq, { ...dq, status: { ok: false, code: 'overcurrent' } })).toBe(false);
  expect(canConnect(dq, { ...dq, base: { ...base, baseFrequency: 60 } })).toBe(false);
  expect(canConnect(dq, { ...dq, reference: { ...reference, reference: 'pll' } })).toBe(false);
  expect(canConnect(dq, { ...dq, reference: { ...reference, angleRad: 0 } })).toBe(false);
  expect(canConnect(dc, { ...dc, sample: { ...sample, tick: 26 } })).toBe(false);
  expect(canConnect(dc, { ...dc, sample: { ...sample, time: 0.051 } })).toBe(false);
  expect(canConnect(shaft, dc)).toBe(false);
});
