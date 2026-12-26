import { describe, expect, test } from 'vitest';
import { calculateHydraulics, hydraulicDefaults } from '../../src/models/hydro/hydraulics';
import { validateParameters } from '../../src/sim/contracts/parameters';

describe('TC-M01 水力模型 L1', () => {
  test('默认工况使用字典基准，流量为 17.5 m³/s，水力功率为 7.725375 MW', () => {
    expect(hydraulicDefaults).toEqual({
      waterDensity: 1000, gravity: 9.81, headBase: 45, flowBase: 25, netHead: 45, gateCommand: 0.7,
    });
    const readings = calculateHydraulics();
    expect(readings).toEqual({
      gateOpening: 0.7, waterFlowPu: 0.7, flow: 17.5, turbineHead: 45, hydraulicPower: 7.725375,
    });
    expect(Object.isFrozen(readings)).toBe(true);
    expect(validateParameters(readings, { level: 'L1', edit: 'readonly' }).ok).toBe(true);
  });

  test('零水头保留开度，流量与水力功率严格为零', () => {
    expect(calculateHydraulics({ netHead: 0 })).toEqual({
      gateOpening: 0.7, waterFlowPu: 0, flow: 0, turbineHead: 0, hydraulicPower: 0,
    });
  });

  test('全关导叶保留净水头，流量与水力功率严格为零', () => {
    expect(calculateHydraulics({ gateCommand: 0 })).toEqual({
      gateOpening: 0, waterFlowPu: 0, flow: 0, turbineHead: 45, hydraulicPower: 0,
    });
  });

  test('非默认基准和介质参数独立参与计算，输入保持原值', () => {
    const inputs = Object.freeze({
      waterDensity: 980, gravity: 9.8, headBase: 20, flowBase: 40, netHead: 80, gateCommand: 0.5,
    });
    expect(calculateHydraulics(inputs)).toEqual({
      gateOpening: 0.5, waterFlowPu: 1, flow: 40, turbineHead: 80, hydraulicPower: 30.7328,
    });
  });

  test('最大水头、最小基准水头和全开导叶达到相对流量上限', () => {
    const readings = calculateHydraulics({ headBase: 5, flowBase: 100, netHead: 80, gateCommand: 1 });
    expect(readings.waterFlowPu).toBe(4);
    expect(readings.flow).toBe(400);
    expect(readings.hydraulicPower).toBeCloseTo(313.92, 10);
  });

  test('水头增加四倍时流量增加至两倍，功率增加至八倍', () => {
    const low = calculateHydraulics({ netHead: 10 });
    const high = calculateHydraulics({ netHead: 40 });
    expect(high.flow / low.flow).toBeCloseTo(2, 12);
    expect(high.hydraulicPower / low.hydraulicPower).toBeCloseTo(8, 12);
  });

  test.each([
    ['netHead', -1], ['netHead', 81], ['gateCommand', -0.1], ['gateCommand', 1.1],
    ['headBase', 0], ['flowBase', 0], ['waterDensity', 949], ['gravity', 10],
    ['netHead', NaN], ['gateCommand', Infinity],
  ] as const)('拒绝无效的 %s=%s 并给出参数键', (key, value) => {
    expect(() => calculateHydraulics({ [key]: value })).toThrow(key);
  });
});
