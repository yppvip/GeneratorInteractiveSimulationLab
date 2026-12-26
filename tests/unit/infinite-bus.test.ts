import { expect, test } from 'vitest';
import { gridPort, infiniteBus } from '../../src/models/network/infiniteBus';
import { defaultBaseParameters } from '../../src/sim/contracts/parameters';
import { complex, subtract } from '../../src/sim/math/complex';
import { createPerUnitBase } from '../../src/sim/math/perUnit';

test('TC-M08 机端与母线差值等于线路压降，线路只消耗感性无功', () => {
  const port = gridPort(infiniteBus(0), complex(0.6, -0.2), complex(1));
  const drop = subtract(port.terminalVoltage, port.gridVoltage);
  expect(drop.re).toBeCloseTo(0.02, 14);
  expect(drop.im).toBeCloseTo(0.06, 14);
  expect(port.grid.activePower).toBeCloseTo(6, 12);
  expect(port.grid.reactivePower).toBeCloseTo(2, 12);
  expect(port.terminal.activePower).toBeCloseTo(port.grid.activePower, 12);
  expect(port.terminal.reactivePower - port.grid.reactivePower).toBeCloseTo(0.4, 12);
  expect(port.lineReactivePu).toBeCloseTo(0.04, 13);
});

test('母线相位连续，非额定频率按频率比修正线路电抗', () => {
  const bus = infiniteBus(2, { gridInitialPhase: -Math.PI / 3, gridFrequency: 55, gridReactance: 0.2 });
  expect(bus.gridPhase).toBeCloseTo(220 * Math.PI - Math.PI / 3, 12);
  expect(bus.frequencyPu).toBe(1.1);
  expect(bus.lineReactance).toBeCloseTo(0.22, 14);
  expect(bus.gridVoltage).toEqual(complex(1));
});

test('断路器断开时保留独立机端电压，网侧电流和功率为零', () => {
  const port = gridPort(infiniteBus(1, { gridLineVoltage: 0.9 }), null, complex(1.1, 0.1));
  expect(port.terminalVoltage).toEqual(complex(1.1, 0.1));
  expect(port.gridVoltage).toEqual(complex(0.9));
  expect(port.terminalCurrent).toEqual(complex(0));
  expect(port.grid).toMatchObject({ activePower: 0, reactivePower: 0, powerFactor: null });
  expect(port.lineReactivePu).toBe(0);
});

test('反向送电及容性无功保留符号，自定义基准仍满足线路账本', () => {
  const base = createPerUnitBase({ ...defaultBaseParameters, basePower: 20 });
  const port = gridPort(infiniteBus(0, { gridLineVoltage: 1.1 }), complex(-0.3, 0.4), complex(1), base);
  expect(port.grid.activePower).toBeCloseTo(-6.6, 13);
  expect(port.grid.reactivePower).toBeCloseTo(-8.8, 13);
  expect(port.terminal.reactivePower - port.grid.reactivePower).toBeCloseTo(0.5, 13);
});

test.each([
  ['gridFrequency', 44], ['gridLineVoltage', 1.21], ['gridReactance', 0], ['gridInitialPhase', Infinity],
] as const)('拒绝无效电网参数 %s', (key, value) => {
  expect(() => infiniteBus(0, { [key]: value })).toThrow(key);
});

test('拒绝非法时间', () => {
  expect(() => infiniteBus(-1)).toThrow('时间');
  expect(() => infiniteBus(NaN)).toThrow('时间');
});
