import { describe, expect, test } from 'vitest';
import { calculateHydraulics } from '../../src/models/hydro/hydraulics';
import { calculateTurbine } from '../../src/models/hydro/turbine';
import { defaultBaseParameters } from '../../src/sim/contracts/parameters';
import { createPerUnitBase } from '../../src/sim/math/perUnit';

describe('TC-M02 水轮机机械转换', () => {
  const { hydraulicPower } = calculateHydraulics();

  test('M01 默认功率、250 rpm 和效率 0.9 对应轴功率、驱动转矩及损失', () => {
    const result = calculateTurbine({ hydraulicPower });
    expect(Math.abs(result.mechanicalPower * 1e6 - 6952837.5)).toBeLessThanOrEqual(1);
    expect(Math.abs(result.mechanicalTorque - 265578.83)).toBeLessThanOrEqual(1);
    expect(result.powerLoss).toBeCloseTo(0.7725375, 12);
    expect(Object.isFrozen(result)).toBe(true);
  });

  test.each([0.5, 0.9, 0.95])('效率 %f 时轴功率与损失闭合，转矩乘角速度还原轴功率', turbineEfficiency => {
    const { shaftSpeedBase } = createPerUnitBase({ ...defaultBaseParameters, polePairs: 6 });
    const rotorSpeedPu = 0.8;
    const { mechanicalPower, mechanicalTorque, powerLoss } = calculateTurbine({
      hydraulicPower, turbineEfficiency, rotorSpeedPu, shaftSpeedBase,
    });
    expect(powerLoss).toBeGreaterThan(0);
    expect(mechanicalPower + powerLoss).toBeCloseTo(hydraulicPower, 12);
    expect(mechanicalTorque * shaftSpeedBase * rotorSpeedPu).toBeCloseTo(mechanicalPower * 1e6, 7);
    expect(mechanicalPower / hydraulicPower).toBeCloseTo(turbineEfficiency, 12);
  });

  test('0.50 pu 允许计算，转速减半时同功率转矩加倍', () => {
    const rated = calculateTurbine({ hydraulicPower });
    const slow = calculateTurbine({ hydraulicPower, rotorSpeedPu: 0.5 });
    expect(slow.mechanicalTorque).toBeCloseTo(2 * rated.mechanicalTorque, 8);
    expect(slow.mechanicalPower).toBe(rated.mechanicalPower);
  });

  test('额定转速下零水力输入产生零轴功率、零转矩和零损失', () => {
    expect(calculateTurbine({ hydraulicPower: 0 })).toEqual({ mechanicalPower: 0, mechanicalTorque: 0, powerLoss: 0 });
  });

  test.each([0, 0.499999, -1, 1.31, NaN, Infinity])('拒绝域外转速 %f，避免低速除零', rotorSpeedPu => {
    expect(() => calculateTurbine({ hydraulicPower, rotorSpeedPu })).toThrow('rotorSpeedPu');
  });

  test('停转时即使水力功率为零仍拒绝求转矩', () => {
    expect(() => calculateTurbine({ hydraulicPower: 0, rotorSpeedPu: 0 })).toThrow('0.50');
  });

  test.each([
    ['hydraulicPower', -1], ['hydraulicPower', Infinity], ['turbineEfficiency', 0.49],
    ['turbineEfficiency', 0.96], ['shaftSpeedBase', 0], ['shaftSpeedBase', NaN],
  ] as const)('拒绝 %s=%s 并给出参数键', (key, value) => {
    expect(() => calculateTurbine({ hydraulicPower, [key]: value })).toThrow(key);
  });
});
