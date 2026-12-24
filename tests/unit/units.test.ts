import { describe, expect, test } from 'vitest';
import {
  defaultBaseParameters, parameterDefaults, parameterSchema, validateParameters,
  type ValidationOptions,
} from '../../src/sim/contracts/parameters';
import {
  createPerUnitBase, degreesToRadians, electricalToMechanical, frequencyFromRpm,
  fromPerUnit, mechanicalToElectrical, phasorFromPerUnit, phasorToPerUnit,
  radiansToDegrees, referenceAngle, synchronousSpeedRpm, toPerUnit, wrapAngle,
} from '../../src/sim/math/perUnit';
import {
  add, argument, complex, conjugate, divide, fromPolar, magnitude, multiply, scale, subtract,
} from '../../src/sim/math/complex';

function rejected(input: unknown, key: string, options?: ValidationOptions) {
  const result = validateParameters(input, options);
  if (result.ok) throw new Error(`预期拒绝 ${key}`);
  expect(result.errors.map(error => error.key)).toContain(key);
  expect(result).not.toHaveProperty('values');
}

describe('参数字典与编辑权限', () => {
  test('同步与异步示例分别初始化，平衡值由模型给定', () => {
    const synchronous = parameterDefaults();
    const induction = parameterDefaults('cage');
    expect(synchronous).toMatchObject({
      ...defaultBaseParameters, machineKind: 'round', shaftSpeedCommand: 250, netHead: 45, gateCommand: 0.7,
    });
    expect(induction).toMatchObject({ machineKind: 'cage', polePairs: 2, inductionSpeedCommand: 1530 });
    expect(synchronous).not.toHaveProperty('inductionSpeedCommand');
    expect(induction).not.toHaveProperty('shaftSpeedCommand');
    expect(synchronous).not.toHaveProperty('voltageReference');
    expect(synchronous).not.toHaveProperty('gateBias');
    expect(Object.isFrozen(synchronous)).toBe(true);
    expect(validateParameters(synchronous).ok).toBe(true);
    expect(validateParameters(induction).ok).toBe(true);
  });

  test('水路流量 Q 和电气无功 Qe 独立，模型输入、状态与输出各有编辑权限', () => {
    expect(parameterSchema.flow).toMatchObject({ symbol: 'Q', unit: 'm³/s', edit: 'readonly', kind: 'O' });
    expect(parameterSchema.reactivePower).toMatchObject({ symbol: 'Qe', unit: 'Mvar', edit: 'readonly', kind: 'O' });
    expect(parameterSchema.polePairs).toMatchObject({ kind: 'S', edit: 'reset', integer: true });
    expect(parameterSchema.gateCommand).toMatchObject({ kind: 'C', edit: 'step' });
    expect(parameterSchema.rotorAngle).toMatchObject({ kind: 'X', edit: 'readonly' });
    expect(parameterSchema.gridFrequency).toMatchObject({ kind: 'C', edit: 'preset' });
    expect(parameterSchema.terminalVoltage.representation).toBe('phaseRms');
    expect(parameterSchema.phaseVoltages.representation).toBe('instantaneousABC');
    expect(validateParameters({ netHead: 0, gateCommand: 0 }, { edit: 'step' }).ok).toBe(true);
    expect(validateParameters({ gridFrequency: 55, loadBranch: 'RC' }, { edit: 'preset' }).ok).toBe(true);
    rejected({ polePairs: 2 }, 'polePairs', { edit: 'preset' });
    rejected({ gridFrequency: 50 }, 'gridFrequency', { edit: 'step' });
    rejected({ tick: 1 }, 'tick');
    rejected({ flow: 17.5 }, 'flow');
    rejected({ netHead: 45 }, 'netHead', { edit: 'readonly' });
  });

  test('逐项检查固定数值边界、默认值和枚举成员', () => {
    for (const [key, entry] of Object.entries(parameterSchema)) {
      const edit = entry.edit === 'readonly' ? 'readonly' : 'reset';
      if (entry.defaultValue !== undefined) {
        expect(validateParameters({ [key]: entry.defaultValue }, { edit }).ok, key).toBe(true);
      }
      if (entry.type === 'enum') {
        for (const value of entry.options) {
          expect(validateParameters({ [key]: value }, { edit, syncDemo: true }).ok, key).toBe(true);
        }
        rejected({ [key]: 'invalid' }, key, { edit });
      }
      if (entry.type !== 'number') continue;
      if (entry.min !== undefined) rejected({ [key]: entry.min - 0.001 }, key, { edit });
      if (entry.max !== undefined) rejected({ [key]: entry.max + 0.001 }, key, { edit });
      if (entry.integer) rejected({ [key]: 1.5 }, key, { edit });
      rejected({ [key]: NaN }, key, { edit });
    }
  });

  test.each([NaN, Infinity, -Infinity, '45', null, undefined, false])('拒绝非法数值 %s，不做隐式转换', value => {
    rejected({ netHead: value }, 'netHead');
  });

  test('拒绝未知键、错误对象形状和非法复合值，批量输入原子拒绝', () => {
    for (const value of [null, [], new Date(), '45']) rejected(value, '');
    for (const key of ['Q', 'Qe', 'constructor', '__proto__']) rejected({ [key]: 1 }, key);
    const input = { netHead: 50, polePairs: 1.2, simulationStep: 1.5 };
    const result = validateParameters(input);
    expect(result).toMatchObject({ ok: false, errors: [{ key: 'polePairs' }, { key: 'simulationStep' }] });
    expect(result).not.toHaveProperty('values');
    expect(input.netHead).toBe(50);
    const options = { edit: 'readonly' } as const;
    rejected({ breakerClosed: 1 }, 'breakerClosed', options);
    rejected({ terminalVoltage: { re: 1, im: Infinity } }, 'terminalVoltage', options);
    rejected({ terminalVoltage: { re: 1, im: 0, unit: 'V' } }, 'terminalVoltage', options);
    rejected({ phaseCurrents: [0, 1] }, 'phaseCurrents', options);
    rejected({ phaseVoltages: Array(3) }, 'phaseVoltages', options);
    rejected({ tick: Number.MAX_SAFE_INTEGER + 1 }, 'tick', options);
    rejected({ currentBase: 0 }, 'currentBase', options);
    rejected({ activePower: null }, 'activePower', options);
  });

  test('读数允许明确空值，向量与相量返回独立只读副本', () => {
    const voltage = { re: 1, im: 0 };
    const currents = [0, 0, 0];
    const result = validateParameters({
      terminalVoltage: voltage, phaseCurrents: currents, powerFactor: null,
      voltageCurrentPhase: null, reactivePower: -1, breakerClosed: false,
    }, { edit: 'readonly' });
    if (!result.ok) throw new Error('合法读数被拒绝');
    voltage.re = 2;
    currents[0] = 1;
    expect(result.values.terminalVoltage).toEqual({ re: 1, im: 0 });
    expect(result.values.phaseCurrents).toEqual([0, 0, 0]);
    expect(Object.isFrozen(result.values)).toBe(true);
    expect(Object.isFrozen(result.values.terminalVoltage)).toBe(true);
    expect(Object.isFrozen(result.values.phaseCurrents)).toBe(true);
  });

  test('L3 水头、开度和速度边界与 L1 零输入分开检查', () => {
    expect(validateParameters({ netHead: 5, gateCommand: 0.05 }, { level: 'L3' }).ok).toBe(true);
    rejected({ netHead: 4.99 }, 'netHead', { level: 'L3' });
    rejected({ gateCommand: 0 }, 'gateCommand', { level: 'L3' });
    rejected({ gateOpening: 0 }, 'gateOpening', { level: 'L3', edit: 'readonly' });
    rejected({ rotorSpeedPu: 1.31 }, 'rotorSpeedPu', { level: 'L3', edit: 'readonly' });
    expect(validateParameters({ netHead: 0, gateCommand: 0 }, { level: 'L1' }).ok).toBe(true);
  });

  test('极对数和频率变化时按当前场景重算转速域，带载下限随支路切换', () => {
    const current = { polePairs: 4, baseFrequency: 60, connectionMode: 'fixedSpeedLoad' } as const;
    for (const rpm of [450, 1800]) {
      expect(validateParameters({ shaftSpeedCommand: rpm }, { current, edit: 'step' }).ok).toBe(true);
    }
    rejected({ shaftSpeedCommand: 449 }, 'shaftSpeedCommand', { current });
    rejected({ shaftSpeedCommand: 1801 }, 'shaftSpeedCommand', { current });
    expect(validateParameters({ loadBranch: 'open', shaftSpeedCommand: 0 }, { current }).ok).toBe(true);
    rejected({ loadBranch: 'R' }, 'shaftSpeedCommand', { current: { ...current, loadBranch: 'open', shaftSpeedCommand: 0 } });
    const cage = { machineKind: 'cage', gridFrequency: 50, polePairs: 2 } as const;
    for (const rpm of [1350, 1650]) {
      expect(validateParameters({ inductionSpeedCommand: rpm }, { current: cage }).ok).toBe(true);
    }
    rejected({ inductionSpeedCommand: 1651 }, 'inductionSpeedCommand', { current: cage });
    rejected({ gridFrequency: 55 }, 'inductionSpeedCommand', { current: { ...cage, inductionSpeedCommand: 1350 } });
  });

  test('凸极电抗、并网电阻、同期演示及读数联立条件', () => {
    rejected({ quadratureReactance: 2 }, 'directReactance', { current: { directReactance: 1 } });
    expect(validateParameters({ quadratureReactance: 1, directReactance: 1 }).ok).toBe(true);
    const grid = { machineKind: 'salient', connectionMode: 'grid' } as const;
    rejected(grid, 'statorResistance');
    expect(validateParameters({ ...grid, statorResistance: 0 }).ok).toBe(true);
    rejected({ sourcePhaseSequence: 'ACB' }, 'sourcePhaseSequence');
    expect(validateParameters({ sourcePhaseSequence: 'ACB' }, { syncDemo: true }).ok).toBe(true);
    const read = { edit: 'readonly' } as const;
    rejected({ gridVoltage: complex(0.6, 0.1) }, 'gridVoltage', read);
    rejected({ rotorFrequency: 5.1 }, 'rotorFrequency', read);
    rejected({ fluxBase: 0.1, poleFlux: 0.15 }, 'poleFlux', read);
    expect(validateParameters({ gridVoltage: fromPolar(1.2, 0.4) }, read).ok).toBe(true);
  });
});

describe('TC-E01 标幺及角度换算', () => {
  const base = createPerUnitBase(defaultBaseParameters);

  test('默认三相基准与独立复算值一致', () => {
    expect(base.powerBase).toBe(10_000_000);
    expect(base.lineVoltageBase).toBe(6300);
    expect(base.phaseVoltageBase).toBeCloseTo(3637.3066958946424, 8);
    expect(base.currentBase).toBeCloseTo(916.4289987136917, 8);
    expect(base.impedanceBase).toBeCloseTo(3.969, 12);
    expect(base.ratedSpeedRpm).toBe(250);
    expect(base.shaftSpeedBase).toBeCloseTo(26.179938779914945, 12);
    expect(base.torqueBase).toBeCloseTo(381971.8634205488, 6);
    expect(base.shaftInertia).toBeCloseTo(87541.50266697982, 6);
  });

  test('改变极对数时重算机械基准，电气基准保持一致', () => {
    const changed = createPerUnitBase({ ...defaultBaseParameters, polePairs: 2 });
    expect(changed.ratedSpeedRpm).toBe(1500);
    expect(changed.shaftSpeedBase).toBeCloseTo(157.07963267948966, 10);
    expect(changed.torqueBase).toBeCloseTo(base.torqueBase / 6, 8);
    expect(changed.shaftInertia).toBeCloseTo(base.shaftInertia / 36, 8);
    expect(changed.phaseVoltageBase).toBe(base.phaseVoltageBase);
    expect(changed.currentBase).toBe(base.currentBase);
    expect(changed.impedanceBase).toBe(base.impedanceBase);
  });

  test('线/相 RMS、电流、阻抗、功率、频率及机械量双向换算', () => {
    expect(toPerUnit(6300, base.lineVoltageBase)).toBe(1);
    expect(toPerUnit(3637.3066958946424, base.phaseVoltageBase)).toBeCloseTo(1, 12);
    for (const scale of Object.values(base)) {
      for (const value of [-1.25, 0, 0.7, 1.2]) {
        const si = fromPerUnit(value, scale);
        expect(Math.abs(toPerUnit(si, scale) - value)).toBeLessThan(1e-9);
        expect(Math.abs(fromPerUnit(toPerUnit(si, scale), scale) - si)).toBeLessThan(1e-6);
      }
    }
    const impedance = complex(0.02, 1.2);
    const ohms = phasorFromPerUnit(impedance, base.impedanceBase);
    expect(ohms.re).toBeCloseTo(0.07938, 10);
    expect(ohms.im).toBeCloseTo(4.7628, 10);
    expect(phasorToPerUnit(ohms, base.impedanceBase).im).toBeCloseTo(1.2, 12);
  });

  test('相 RMS 三相功率 3VI* 与标幺 VI* 一致，发出有功和感性无功为正', () => {
    const voltage = complex(1);
    const current = complex(0.6, -0.8);
    const power = multiply(voltage, conjugate(current));
    const volts = phasorFromPerUnit(voltage, base.phaseVoltageBase);
    const amps = phasorFromPerUnit(current, base.currentBase);
    const si = scale(multiply(volts, conjugate(amps)), 3);
    expect(si.re).toBeCloseTo(6e6, 6);
    expect(si.im).toBeCloseTo(8e6, 6);
    const converted = phasorToPerUnit(si, base.powerBase);
    expect(converted.re).toBeCloseTo(power.re, 12);
    expect(converted.im).toBeCloseTo(power.im, 12);
    expect(magnitude(power)).toBe(1);
    expect(multiply(voltage, conjugate(complex(-0.6, 0.8)))).toEqual(complex(-0.6, -0.8));
  });

  test('机械角与电气角连续往返，参考相角和显示折返独立', () => {
    expect(frequencyFromRpm(250, 12)).toBe(50);
    expect(synchronousSpeedRpm(50, 2)).toBe(1500);
    expect(frequencyFromRpm(0, 12)).toBe(0);
    expect(referenceAngle(Math.PI / 24, 12)).toBeCloseTo(0, 14);
    for (const angle of [-9 * Math.PI, -1, 0, 0.3, 8 * Math.PI]) {
      expect(electricalToMechanical(mechanicalToElectrical(angle, 12), 12)).toBeCloseTo(angle, 12);
      expect(degreesToRadians(radiansToDegrees(angle))).toBeCloseTo(angle, 12);
    }
    expect(wrapAngle(degreesToRadians(181))).toBeCloseTo(degreesToRadians(-179), 12);
    expect(wrapAngle(degreesToRadians(-181))).toBeCloseTo(degreesToRadians(179), 12);
    expect(wrapAngle(Math.PI)).toBe(Math.PI);
    expect(wrapAngle(-Math.PI)).toBe(-Math.PI);
  });

  test('无效基准、非有限换算和非法极对数显式拒绝', () => {
    for (const key of Object.keys(defaultBaseParameters) as (keyof typeof defaultBaseParameters)[]) {
      expect(() => createPerUnitBase({ ...defaultBaseParameters, [key]: 0 })).toThrow(RangeError);
      expect(() => createPerUnitBase({ ...defaultBaseParameters, [key]: NaN })).toThrow(RangeError);
    }
    expect(() => toPerUnit(1, -1)).toThrow(RangeError);
    expect(() => fromPerUnit(Infinity, 1)).toThrow(RangeError);
    expect(() => fromPerUnit(Number.MAX_VALUE, 2)).toThrow(RangeError);
    expect(() => mechanicalToElectrical(1, 1.5)).toThrow(RangeError);
    expect(() => electricalToMechanical(1, 0)).toThrow(RangeError);
    expect(() => wrapAngle(NaN)).toThrow(RangeError);
  });
});

describe('复数算术', () => {
  test('加减乘除、共轭、幅值、极坐标与零相角', () => {
    const a = complex(3, 4);
    const b = complex(1, -2);
    expect(add(a, b)).toEqual(complex(4, 2));
    expect(subtract(a, b)).toEqual(complex(2, 6));
    expect(multiply(a, b)).toEqual(complex(11, -2));
    expect(multiply(a, conjugate(a))).toEqual(complex(25, 0));
    expect(magnitude(a)).toBe(5);
    expect(divide(a, b).re).toBeCloseTo(-1, 12);
    expect(divide(a, b).im).toBeCloseTo(2, 12);
    const polar = fromPolar(5, Math.atan2(4, 3));
    expect(polar.re).toBeCloseTo(3, 12);
    expect(polar.im).toBeCloseTo(4, 12);
    expect(argument(polar)).toBeCloseTo(Math.atan2(4, 3), 12);
    expect(argument(complex(0))).toBeNull();
  });

  test('零分母与 M03 分母下限，极大和极小有限数的稳定除法', () => {
    expect(() => divide(complex(1), complex(0))).toThrow(RangeError);
    expect(() => divide(complex(1), complex(1e-9), 1e-8)).toThrow(RangeError);
    expect(divide(complex(1), complex(1e-8), 1e-8).re).toBe(1e8);
    for (const value of [1e-200, 1e200]) {
      const ratio = divide(complex(value, value), complex(value, -value));
      expect(ratio.re).toBeCloseTo(0, 12);
      expect(ratio.im).toBeCloseTo(1, 12);
    }
    expect(() => complex(1, NaN)).toThrow(RangeError);
    expect(() => fromPolar(-1, 0)).toThrow(RangeError);
    expect(() => multiply(complex(1e200), complex(1e200))).toThrow(RangeError);
  });
});
