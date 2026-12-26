import { describe, expect, test } from 'vitest';
import { calculateExcitation } from '../../src/models/sync/excitation';
import { validateParameters } from '../../src/sim/contracts/parameters';

describe('TC-M06 励磁与磁通', () => {
  test('额定 100 A 对应标定磁通，默认线电压 6.3 kV', () => {
    const { fieldCurrent, fluxBase, poleFlux, fluxPu } = calculateExcitation();
    expect(fieldCurrent).toBe(100);
    expect(fluxBase).toBeCloseTo(0.1723540297463916, 14);
    expect(poleFlux).toBe(fluxBase);
    expect(fluxPu).toBe(1);
    expect(validateParameters({ fieldCurrent, fluxBase, poleFlux }, { edit: 'readonly' }).ok).toBe(true);
  });

  test.each([[0, 0], [25, 0.25], [50, 0.5], [100, 1], [150, 1.3160602794142788], [200, 1.4323323583816936]])(
    '励磁 %i A 对应相对磁通 %f', (fieldCurrentCommand, expected) => {
      const result = calculateExcitation({ fieldCurrentCommand });
      expect(result.fluxPu).toBeCloseTo(expected, 14);
      expect(result.poleFlux / result.fluxBase).toBeCloseTo(expected, 14);
    },
  );

  test('膝点两侧导数连续，饱和段斜率逐渐减小', () => {
    const flux = (fieldCurrentCommand: number) => calculateExcitation({ fieldCurrentCommand }).fluxPu;
    const delta = 0.0001;
    const left = (flux(100) - flux(100 - delta)) / delta;
    const right = (flux(100 + delta) - flux(100)) / delta;
    expect(left).toBeCloseTo(0.01, 10);
    expect(right).toBeCloseTo(left, 7);
    expect(flux(200) - flux(150)).toBeLessThan(flux(150) - flux(100));
  });

  test('基准电压、频率、匝数和绕组系数分别影响标定磁通', () => {
    const { fluxBase } = calculateExcitation();
    expect(calculateExcitation({ baseLineVoltage: 12.6 }).fluxBase).toBeCloseTo(2 * fluxBase, 14);
    expect(calculateExcitation({ baseFrequency: 60 }).fluxBase).toBeCloseTo(fluxBase * 50 / 60, 14);
    expect(calculateExcitation({ turnsPerPhase: 200 }).fluxBase).toBeCloseTo(fluxBase / 2, 14);
    expect(calculateExcitation({ windingFactor: 1 }).fluxBase).toBeCloseTo(fluxBase * 0.95, 14);
  });

  test.each([
    ['fieldCurrentCommand', -1], ['fieldCurrentCommand', 201], ['fieldCurrentCommand', NaN],
    ['baseLineVoltage', 0], ['baseFrequency', 0], ['turnsPerPhase', 20.5], ['windingFactor', 0],
  ] as const)('拒绝无效的 %s=%s', (key, value) => {
    expect(() => calculateExcitation({ [key]: value })).toThrow(key);
  });
});
