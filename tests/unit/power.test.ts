import { describe, expect, test } from 'vitest';
import { measureGenerator, measureTerminal } from '../../src/models/network/measurements';
import { passiveLoadImpedance } from '../../src/models/network/passiveLoad';
import { solveRoundRotor } from '../../src/models/sync/roundRotor';
import { defaultBaseParameters } from '../../src/sim/contracts/parameters';
import { complex, conjugate, multiply, scale } from '../../src/sim/math/complex';
import { createPerUnitBase, phasorFromPerUnit } from '../../src/sim/math/perUnit';

describe('M07 机端测量', () => {
  test('三相 SI 功率与标幺功率一致，电压和电流峰值对应相 RMS', () => {
    const base = createPerUnitBase({ ...defaultBaseParameters, basePower: 12, baseLineVoltage: 10 });
    const voltage = complex(0.8, 0.1);
    const current = complex(0.5, -0.2);
    const result = measureTerminal(voltage, current, base);
    const voltageSI = phasorFromPerUnit(voltage, base.phaseVoltageBase);
    const currentSI = phasorFromPerUnit(current, base.currentBase);
    const power = scale(multiply(voltageSI, conjugate(currentSI)), 3 / 1e6);
    expect(result.activePower).toBeCloseTo(power.re, 12);
    expect(result.reactivePower).toBeCloseTo(power.im, 12);
    expect(result.terminalLineRms).toBeCloseTo(Math.sqrt(3) * result.phaseRms, 12);
    expect(result.phasePeak).toBeCloseTo(Math.SQRT2 * result.phaseRms, 12);
    expect(result.currentPeak).toBeCloseTo(Math.SQRT2 * result.currentRms, 12);
  });

  test.each([
    ['R', 3.936620411376833, 0, 1, 0],
    ['RL', 3.086181621788442, 0.7715454054471105, 0.970142500145332, 0.24497866312686414],
    ['RC', 4.901360127435363, -1.2253400318588403, 0.970142500145332, -0.24497866312686414],
  ] as const)('TC-M03/09 %s 支路的功率方向、相位和损失', (loadBranch, p, q, pf, angle) => {
    const emf = complex(1);
    const { terminalVoltage, terminalCurrent } = solveRoundRotor(emf, passiveLoadImpedance({ loadBranch }, 1), 1);
    const result = measureGenerator(emf, terminalVoltage, terminalCurrent, 0.02, 1);
    expect(result.activePower).toBeCloseTo(p, 12);
    expect(result.reactivePower).toBeCloseTo(q, 12);
    expect(result.apparentPower).toBeCloseTo(Math.hypot(p, q), 12);
    expect(result.powerFactor).toBeCloseTo(pf, 12);
    expect(result.voltageCurrentPhase).toBeCloseTo(angle, 12);
    expect(result.copperLoss).toBeGreaterThan(0);
    expect(result.electromagneticPower).toBeCloseTo(p + result.copperLoss, 12);
    expect(result.electromagneticTorque * Math.PI * 250 / 30).toBeCloseTo(result.electromagneticPower * 1e6, 7);
  });

  test('反向有功保留符号，功率因数取绝对值', () => {
    expect(measureTerminal(complex(1), complex(-0.6, 0.8))).toMatchObject({
      activePower: -6, reactivePower: -8, apparentPower: 10, powerFactor: 0.6,
    });
  });

  test('开路、零电压和微小视在功率显式返回空值', () => {
    const open = measureGenerator(complex(1), complex(1), complex(0), 0.02, 0);
    expect(open).toMatchObject({ powerFactor: null, voltageCurrentPhase: null, copperLoss: 0, electromagneticTorque: 0 });
    for (const voltage of [0, 1e-9]) {
      expect(measureTerminal(complex(voltage), complex(1))).toMatchObject({ powerFactor: null, voltageCurrentPhase: null });
    }
    expect(measureTerminal(complex(1e-8), complex(1)).powerFactor).toBe(1);
  });

  test('非零电流下拒绝零速转矩，账本不闭合时返回诊断', () => {
    expect(() => measureGenerator(complex(1), complex(1), complex(1), 0, 0)).toThrow('零转速');
    expect(() => measureGenerator(complex(1), complex(0.5), complex(1), 0.02, 1)).toThrow('账本');
    expect(() => measureGenerator(complex(1), complex(1), complex(0), -0.01, 1)).toThrow('电阻');
  });
});
