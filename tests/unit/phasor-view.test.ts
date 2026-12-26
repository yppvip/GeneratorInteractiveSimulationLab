import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import { measureTerminal } from '../../src/models/network/measurements';
import { passiveLoadImpedance } from '../../src/models/network/passiveLoad';
import { solveRoundRotor } from '../../src/models/sync/roundRotor';
import { complex, magnitude } from '../../src/sim/math/complex';
import { origin, phasorCoordinates, plotRadius, projectVector } from '../../src/ui/charts/coordinates';
import { PhasorPlot } from '../../src/ui/charts/PhasorPlot';
import { PowerTriangle } from '../../src/ui/charts/PowerTriangle';

test.each([
  ['R', 0, '同相'], ['RL', -1, '电流滞后'], ['RC', 1, '电流超前'],
] as const)('%s 负载功率三角形和相量图使用同一测量结果', (loadBranch, sign, label) => {
  const { terminalVoltage, terminalCurrent } = solveRoundRotor(complex(1), passiveLoadImpedance({ loadBranch }, 1), 1);
  const m = measureTerminal(terminalVoltage, terminalCurrent);
  const end = projectVector(complex(m.activePower, m.reactivePower), m.apparentPower);
  expect(end.y - origin).toBeCloseTo(sign * (loadBranch === 'R' ? 0 : plotRadius / Math.sqrt(17)), 12);
  expect(Math.hypot(end.x - origin, end.y - origin)).toBeCloseTo(plotRadius, 12);
  const triangle = renderToStaticMarkup(createElement(PowerTriangle, m));
  expect(triangle).toContain(`class="reactive-vector" x1="${end.x}" y1="${origin}" x2="${end.x}" y2="${end.y}"`);
  expect(triangle).toContain(m.reactivePower.toFixed(4) + ' Mvar');
  expect(triangle).toContain('tabindex="0"');
  const view = renderToStaticMarkup(createElement(PhasorPlot, {
    voltage: terminalVoltage, current: terminalCurrent, voltageCurrentPhase: m.voltageCurrentPhase,
  }));
  expect(view).toContain(label);
  expect(view).toContain('tabindex="0"');
  expect(view).toContain(magnitude(terminalCurrent).toFixed(4) + ' pu');
});

test('相量图按同一标幺比例投影，两向量夹角保持不变', () => {
  const points = phasorCoordinates(complex(0, 1), complex(0.5));
  expect(points.voltage).toEqual({ x: origin, y: origin - plotRadius });
  expect(points.current).toEqual({ x: origin + plotRadius / 2, y: origin });
});

test('反向有功及容性无功落在左下象限，零输入保持原点', () => {
  expect(projectVector(complex(-3, -4), 5)).toEqual({ x: 62.400000000000006, y: 196.8 });
  expect(projectVector(complex(0), 0)).toEqual({ x: origin, y: origin });
  const open = renderToStaticMarkup(createElement(PowerTriangle, measureTerminal(complex(1), complex(0))));
  expect(open).toContain('—');
  expect(open).not.toMatch(/NaN|Infinity/);
});
