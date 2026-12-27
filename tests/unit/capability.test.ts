import { describe, expect, it } from 'vitest';
import { capability, circle, limitsAt, magnetization } from '../../src/ui/charts/capability';

describe('M06 磁化参考曲线', () => {
  it('按实际绕组参数标定，包含零点、膝点和饱和端点', () => {
    const samples = magnetization({});
    const fluxBase = Math.SQRT2 * 6300 / (Math.sqrt(3) * 2 * Math.PI * 50 * 100 * 0.95);
    expect(samples).toHaveLength(201);
    expect(samples[0]).toEqual([0, 0]);
    expect(samples[100][1]).toBeCloseTo(fluxBase, 12);
    expect(samples[200][1]).toBeCloseTo(fluxBase * (1.5 - 0.5 * Math.exp(-2)), 12);
    expect(magnetization({ turnsPerPhase: 200 })[100][1]).toBeCloseTo(fluxBase / 2, 12);
  });

  it('膝点左右斜率衔接，饱和段增量逐渐减小', () => {
    const samples = magnetization({});
    const left = samples[100][1] - samples[99][1];
    const right = samples[101][1] - samples[100][1];
    expect(right / left).toBeCloseTo(1, 1);
    expect(samples[200][1] - samples[199][1]).toBeLessThan(right);
    for (let i = 1; i < samples.length; i++) expect(samples[i][1]).toBeGreaterThan(samples[i - 1][1]);
  });
});

describe('固定机端电压 1 pu 的 P–Q 参考限制', () => {
  it('默认定子圆、励磁圆及机械截线的峰值和符号', () => {
    const limits = capability({});
    expect(limits.currentRadius).toBe(10);
    expect(limits.mechanical).toBeCloseTo(6.9528375, 10);
    expect(limits.fieldCenter).toBeCloseTo(-10 / 1.2, 12);
    expect(limits.fieldRadius).toBeCloseTo(10 * (1.5 - 0.5 * Math.exp(-2)) / 1.2, 12);
    const field = circle(limits.fieldCenter, limits.fieldRadius);
    expect(field[90][1]).toBeCloseTo(3.602769653, 8);
    expect(field[270][1]).toBeCloseTo(-20.26943632, 8);
    for (const [p, q] of field) {
      expect(p ** 2 + (q + 10 / 1.2) ** 2).toBeCloseTo(limits.fieldRadius ** 2, 10);
      expect(limitsAt(limits, [p, q]).field).toBe(false);
    }
    for (const [p, q] of circle(0, limits.currentRadius)) {
      expect(p ** 2 + q ** 2).toBeCloseTo(100, 10);
      expect(limitsAt(limits, [p, q]).current).toBe(false);
    }
  });

  it('三个限制独立判断，边界等号允许，负有功保留原符号', () => {
    const limits = capability({});
    const inside = { current: false, field: false, mechanical: false };
    expect(limitsAt(limits, [0, 0])).toEqual(inside);
    expect(limitsAt(limits, [0, -10])).toEqual(inside);
    expect(limitsAt(limits, [0, -10.01])).toEqual({ ...inside, current: true });
    expect(limitsAt(limits, [0, 4])).toEqual({ ...inside, field: true });
    expect(limitsAt(limits, [limits.mechanical, 0])).toEqual(inside);
    expect(limitsAt(limits, [7, 0])).toEqual({ ...inside, mechanical: true });
    expect(limitsAt(limits, [-7, 0])).toEqual(inside);
    expect(limitsAt(limits, [11, 5])).toEqual({ current: true, field: true, mechanical: true });
  });

  it('容量基准换算和凸极圆转子参考使用 Xd，等轴时退化到相同边界', () => {
    const salient = capability({ machineKind: 'salient', directReactance: 1.6, quadratureReactance: 0.9, basePower: 20 });
    const round = capability({ synchronousReactance: 1.6, basePower: 20 });
    expect(salient.currentRadius).toBe(20);
    expect(salient.fieldCenter).toBe(-12.5);
    expect(salient.fieldRadius).toBe(round.fieldRadius);
    expect(salient.mechanical).toBe(round.mechanical);
    expect(capability({ machineKind: 'salient', directReactance: 1.6, quadratureReactance: 1.6, basePower: 20 }))
      .toEqual(salient);
  });
});
