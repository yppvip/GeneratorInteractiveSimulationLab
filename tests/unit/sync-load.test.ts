import { describe, expect, test } from 'vitest';
import { passiveLoadImpedance } from '../../src/models/network/passiveLoad';
import { calculateOpenCircuit } from '../../src/models/sync/openCircuit';
import { solveRoundRotor } from '../../src/models/sync/roundRotor';
import { add, complex, conjugate, magnitude, multiply, subtract } from '../../src/sim/math/complex';

describe('TC-M03 / TC-M09 恒速圆转子与星形支路', () => {
  const { internalEmf } = calculateOpenCircuit();
  test.each([
    ['R', 0.3985828166519043, -0.29524653085326247, 0.3936620411376833, 0],
    ['RL', 0.31247588920607977, -0.3086181621788442, 0.3086181621788442, 0.07715454054471105],
    ['RC', 0.4962627129028305, -0.24506800637176812, 0.4901360127435363, -0.12253400318588403],
  ] as const)('%s 支路的电流、功率与复数 KVL', (loadBranch, real, imaginary, active, reactive) => {
    const load = passiveLoadImpedance({ loadBranch }, 1);
    const { terminalVoltage, terminalCurrent, statorImpedance } = solveRoundRotor(internalEmf, load, 1);
    expect(terminalCurrent.re).toBeCloseTo(real, 13);
    expect(terminalCurrent.im).toBeCloseTo(imaginary, 13);
    const terminalPower = multiply(terminalVoltage, conjugate(terminalCurrent));
    expect(terminalPower.re).toBeCloseTo(active, 13);
    expect(terminalPower.im).toBeCloseTo(reactive, 13);
    const predicted = add(terminalVoltage, multiply(statorImpedance, terminalCurrent));
    expect(magnitude(subtract(internalEmf, predicted))).toBeLessThan(1e-8);
    expect(multiply(internalEmf, conjugate(terminalCurrent)).re - terminalPower.re)
      .toBeCloseTo(0.02 * magnitude(terminalCurrent) ** 2, 12);
  });

  test('纯电阻支路的机端相量', () => {
    const result = solveRoundRotor(internalEmf, passiveLoadImpedance({}, 1), 1);
    expect(result.terminalVoltage.re).toBeCloseTo(0.6377325066430469, 13);
    expect(result.terminalVoltage.im).toBeCloseTo(-0.47239444936521996, 13);
  });

  test('开路先分支，零频率时无需计算容抗，任意内部相角均保留', () => {
    const emf = complex(0.3, 0.4);
    const load = passiveLoadImpedance({ loadBranch: 'open' }, 0);
    expect(load).toBeNull();
    expect(solveRoundRotor(emf, load, 0, { statorResistance: 0 })).toMatchObject({
      terminalVoltage: emf, terminalCurrent: { re: 0, im: 0 },
    });
  });

  test('频率改变时感抗正比、容抗反比，未选中元件不参与计算', () => {
    expect(passiveLoadImpedance({ loadBranch: 'RL' }, 0.5)).toEqual(complex(1.6, 0.2));
    expect(passiveLoadImpedance({ loadBranch: 'RC' }, 0.5)).toEqual(complex(1.6, -0.8));
    expect(passiveLoadImpedance({ loadBranch: 'R' }, 1.3)).toEqual(complex(1.6));
    expect(solveRoundRotor(internalEmf, complex(1.6), 0.5).statorImpedance).toEqual(complex(0.02, 0.6));
  });

  test('带载频率和电容支路边界', () => {
    expect(passiveLoadImpedance({ loadBranch: 'RC', loadCapacitiveReactance: 0.01 }, 1)).toEqual(complex(1.6, -0.01));
    expect(() => passiveLoadImpedance({ loadBranch: 'RC', loadCapacitiveReactance: 0 }, 1)).toThrow('loadCapacitiveReactance');
    for (const frequency of [0, 0.49, 1.31, Infinity]) {
      expect(() => passiveLoadImpedance({ loadBranch: 'RC' }, frequency)).toThrow('频率');
    }
  });

  test('短路和近零分母均被拒绝，恰好达到分母下限时允许求解', () => {
    expect(() => passiveLoadImpedance({ loadResistance: 0 }, 1)).toThrow('loadResistance');
    expect(() => solveRoundRotor(internalEmf, complex(0), 1)).toThrow('短路');
    const lossless = { statorResistance: 0 };
    expect(() => solveRoundRotor(internalEmf, complex(0, -1.2), 1, lossless)).toThrow('分母');
    expect(() => solveRoundRotor(internalEmf, complex(1e-9, -1.2), 1, lossless)).toThrow('分母');
    expect(solveRoundRotor(internalEmf, complex(1e-8, -1.2), 1, lossless).terminalCurrent.re).toBe(1e8);
  });
});
