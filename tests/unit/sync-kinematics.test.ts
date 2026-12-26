import { describe, expect, test } from 'vitest';
import { calculateKinematics, initialKinematics } from '../../src/models/sync/kinematics';
import { validateParameters } from '../../src/sim/contracts/parameters';
import { electricalToMechanical } from '../../src/sim/math/perUnit';

describe('TC-E01 / TC-M06 同步机运动学', () => {
  test('12 对极即 24 极，250 rpm 对应 50 Hz，初始参考相位为零', () => {
    const scene = initialKinematics(12);
    const reading = calculateKinematics(scene, scene.rotorAngle);
    expect(reading).toMatchObject({
      poleCount: 24, synchronousSpeed: 250, shaftSpeed: 250, rotorSpeedPu: 1, machineFrequency: 50,
      rotorAngle: Math.PI / 24, electricalAngle: Math.PI / 2, referenceAngle: 0, displayPhase: 0,
    });
    expect(reading.angularSpeed).toBeCloseTo(26.17993877991494, 12);
  });

  test.each([[1, 3000], [2, 1500], [4, 750], [40, 75]])('p=%i 重建初值，额定转速 %i rpm', (p, rpm) => {
    const scene = initialKinematics(p);
    expect(scene.shaftSpeedCommand).toBe(rpm);
    const reading = calculateKinematics(scene, scene.rotorAngle);
    expect(reading.machineFrequency).toBe(50);
    expect(reading.referenceAngle).toBeCloseTo(0, 14);
    expect(reading.poleCount).toBe(2 * p);
  });

  test('极对数只能在复位时修改，60 Hz 的新场景重算转速与初角', () => {
    const old = initialKinematics(12);
    expect(validateParameters({ polePairs: 4 }, { edit: 'step', current: old }).ok).toBe(false);
    const next = initialKinematics(4, 60);
    expect(next).toMatchObject({ polePairs: 4, shaftSpeedCommand: 900, rotorAngle: Math.PI / 8 });
    expect(old.shaftSpeedCommand).toBe(250);
    expect(calculateKinematics(next, next.rotorAngle).machineFrequency).toBe(60);
  });

  test('同一 250 rpm 下改变极对数，频率按极对数成比例变化', () => {
    const reading = calculateKinematics({ ...initialKinematics(6), shaftSpeedCommand: 250 }, Math.PI / 6);
    expect(reading.machineFrequency).toBe(25);
    expect(reading.electricalAngle).toBeCloseTo(Math.PI, 12);
    expect(reading.referenceAngle).toBeCloseTo(Math.PI / 2, 12);
  });

  test('零速保留角位置，最高给定转速对应两倍频率', () => {
    const scene = initialKinematics(12);
    expect(calculateKinematics({ ...scene, shaftSpeedCommand: 0 }, 1)).toMatchObject({
      angularSpeed: 0, machineFrequency: 0, rotorAngle: 1, electricalAngle: 12,
    });
    expect(calculateKinematics({ ...scene, shaftSpeedCommand: 500 }, 1).machineFrequency).toBe(100);
  });

  test('机械角跨越多圈时保留绝对电角，只有显示相位折返', () => {
    const scene = initialKinematics(12);
    const angle = scene.rotorAngle + 10 * Math.PI + Math.PI / 36;
    const reading = calculateKinematics(scene, angle);
    expect(reading.referenceAngle).toBeCloseTo(120 * Math.PI + Math.PI / 3, 12);
    expect(reading.displayPhase).toBeCloseTo(Math.PI / 3, 12);
    expect(electricalToMechanical(reading.electricalAngle, 12)).toBeCloseTo(angle, 12);
  });

  test.each([0, 1.5, 41, NaN])('拒绝无效极对数 %s', p => {
    expect(() => initialKinematics(p)).toThrow('polePairs');
  });

  test.each([-1, 501, Infinity])('拒绝额定范围外的转速 %s', shaftSpeedCommand => {
    expect(() => calculateKinematics({ ...initialKinematics(12), shaftSpeedCommand }, 0)).toThrow('shaftSpeedCommand');
  });

  test('拒绝非有限机械角和越界基准频率', () => {
    expect(() => calculateKinematics(initialKinematics(12), Infinity)).toThrow();
    expect(() => initialKinematics(12, 70)).toThrow('baseFrequency');
  });
});
