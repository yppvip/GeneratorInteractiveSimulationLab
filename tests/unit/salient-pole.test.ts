import { expect, test } from 'vitest';
import { solveGridPoint } from '../../src/models/network/gridConnected';
import { initializeSalient, solveSalientPole } from '../../src/models/sync/salientPole';

const input = { emfPu: 1.1 };

test('TC-M04 默认 30° 功角的母线有功、无功与机端无功', () => {
  const result = solveSalientPole(input, Math.PI / 6);
  expect(result.activePu).toBeCloseTo(0.5018287596026785, 12);
  expect(result.reactivePu).toBeCloseTo(-0.1308070916688926, 12);
  expect(result.grid.activePower).toBeCloseTo(10 * result.activePu, 12);
  expect(result.grid.reactivePower).toBeCloseTo(10 * result.reactivePu, 12);
  expect(result.terminal.reactivePower / 10).toBeCloseTo(-0.10391283174936891, 12);
  expect(result.terminal.reactivePower).toBeGreaterThan(result.grid.reactivePower);
});

test.each([-0.7, 0, 0.4, 1.1])('Xd=Xq 时退化为无阻圆转子，功角 %f rad', delta => {
  const common = { ...input, gridFrequency: 55, gridLineVoltage: 1.05, gridReactance: 0.2 };
  const salient = solveSalientPole({ ...common, directReactance: 1.2, quadratureReactance: 1.2 }, delta);
  const round = solveGridPoint({ ...common, statorResistance: 0, mechanicalPowerPu: 0.4 }, delta);
  expect(salient.terminalCurrent.re).toBeCloseTo(round.terminalCurrent.re, 12);
  expect(salient.terminalCurrent.im).toBeCloseTo(round.terminalCurrent.im, 12);
  expect(salient.activePu).toBeCloseTo(round.electromagneticPu, 12);
  expect(salient.stiffness).toBeCloseTo(round.stiffness, 12);
});

test('非额定频率缩放直交轴电抗，平衡根具有正刚度', () => {
  const point = initializeSalient({ ...input, gridFrequency: 55 }, 0.4);
  expect(point.xd).toBeCloseTo(1.87, 12);
  expect(point.xq).toBeCloseTo(1.1, 12);
  expect(point.activePu + 0.055).toBeCloseTo(0.4, 12);
  expect(point.stiffness).toBeGreaterThan(0);
  expect(() => initializeSalient(input, 2)).toThrow('平衡点');
});

test('非零电阻和直轴电抗小于交轴电抗时拒绝求解', () => {
  expect(() => solveSalientPole({ ...input, statorResistance: 0.02 }, 0)).toThrow('电枢电阻');
  expect(() => solveSalientPole({ ...input, directReactance: 0.5 }, 0)).toThrow('直轴');
  expect(() => solveSalientPole({ ...input, emfPu: -1 }, 0)).toThrow('电动势');
});
