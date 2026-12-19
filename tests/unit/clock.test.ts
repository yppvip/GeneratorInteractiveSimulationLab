import { describe, expect, test } from 'vitest';
import {
  DEFAULT_STEP_MS,
  MAX_TICKS_PER_BATCH,
  MAX_WALL_LAG_MS,
  SimulationClock,
  type TickCommitter,
  type TickInterval,
} from '../../src/sim/core/clock';

const commit: TickCommitter = () => ({ ok: true });

function virtualClock(stepMs = DEFAULT_STEP_MS, playbackSpeed = 1) {
  let wallMs = 0;
  const clock = new SimulationClock({ now: () => wallMs, stepMs, playbackSpeed });
  return {
    clock,
    elapse: (ms: number) => { wallMs += ms; },
    setWall: (ms: number) => { wallMs = ms; },
  };
}

function drain(clock: SimulationClock, handler: TickCommitter = commit): number {
  let total = 0;
  let batch;
  do {
    batch = clock.advanceBatch(handler);
    expect(batch.advancedTicks).toBeLessThanOrEqual(MAX_TICKS_PER_BATCH);
    total += batch.advancedTicks;
  } while (batch.pendingTicks > 0);
  return total;
}

describe('整数 tick 与物理时间', () => {
  test.each([0.25, 0.5, 1, 2])('倍率 ×%s 时 1000 tick 精确对应 2 s', speed => {
    const { clock, elapse } = virtualClock(2, speed);
    expect(clock.snapshot).toMatchObject({ status: 'loading', tick: 0, simulatedTime: 0 });
    expect(clock.completeInitialization().accepted).toBe(true);
    expect(clock.play().accepted).toBe(true);

    // At this rate, each wall-clock interval contributes exactly 10 physical steps.
    const intervals: TickInterval[] = [];
    for (let batch = 0; batch < 100; batch++) {
      elapse(20 / speed);
      expect(drain(clock, interval => {
        intervals.push(interval);
        return { ok: true };
      })).toBe(10);
    }

    expect(intervals).toHaveLength(1000);
    intervals.forEach((interval, tick) => {
      expect(interval).toEqual({
        tick,
        nextTick: tick + 1,
        simulatedTime: tick * 0.002,
        nextSimulatedTime: (tick + 1) * 0.002,
        stepSeconds: 0.002,
      });
    });
    expect(clock.snapshot).toMatchObject({ status: 'running', tick: 1000, simulatedTime: 2, stepMs: 2, playbackSpeed: speed });
    expect(drain(clock)).toBe(0);
  });

  test('1 ms 半步长档在相同模拟时间内推进两倍整数步', () => {
    const first = virtualClock(2);
    const second = virtualClock(1);
    for (const { clock } of [first, second]) {
      clock.completeInitialization();
      clock.play();
    }
    for (let interval = 0; interval < 100; interval++) {
      first.elapse(20);
      second.elapse(20);
      drain(first.clock);
      drain(second.clock);
    }
    expect(first.clock.snapshot).toMatchObject({ tick: 1000, simulatedTime: 2, stepMs: 2 });
    expect(second.clock.snapshot).toMatchObject({ tick: 2000, simulatedTime: 2, stepMs: 1 });
  });

  test('按十六分之一毫秒独立累计，验证不规则节拍与多次倍速变化', () => {
    const { clock, elapse } = virtualClock();
    clock.completeInitialization();
    clock.play();
    const speedQuarters = [1, 8, 2, 5, 4];
    const wallQuarters = [1, 53, 82, 451, 9, 100, 3];
    let weightedWallSixteenths = 0;

    for (let index = 0; index < 1500; index++) {
      const speedQuarter = speedQuarters[index % speedQuarters.length];
      const wallQuarter = wallQuarters[index % wallQuarters.length];
      expect(clock.setPlaybackSpeed(speedQuarter / 4).accepted).toBe(true);
      elapse(wallQuarter / 4);
      weightedWallSixteenths += speedQuarter * wallQuarter;
      drain(clock);
      const expectedTick = Math.floor(weightedWallSixteenths / (16 * 2));
      expect(clock.snapshot.tick).toBe(expectedTick);
      expect(clock.snapshot.simulatedTime).toBe(expectedTick * 0.002);
    }
    expect(weightedWallSixteenths).toBe(596920);
    expect(clock.snapshot).toMatchObject({ tick: 18653, simulatedTime: 37.306 });
  });

  test('小数毫秒采样累计到边界，60 s 以 2 ms 步长无累计时间漂移', () => {
    const { clock, elapse } = virtualClock();
    clock.completeInitialization();
    clock.play();
    for (let batch = 0; batch < 6000; batch++) {
      elapse(9.9);
      drain(clock);
      elapse(0.1);
      drain(clock);
    }
    expect(clock.snapshot).toMatchObject({ tick: 30000, simulatedTime: 60 });
  });

  test('快照为只读副本，旧快照与独立时钟实例不被后续推进污染', () => {
    const first = virtualClock();
    const second = virtualClock();
    first.clock.completeInitialization();
    second.clock.completeInitialization();
    const before = first.clock.snapshot;
    expect(Object.isFrozen(before)).toBe(true);
    first.clock.singleStep(commit);
    expect(before).toMatchObject({ status: 'ready', tick: 0, simulatedTime: 0 });
    expect(first.clock.snapshot).toMatchObject({ status: 'paused', tick: 1 });
    expect(second.clock.snapshot).toMatchObject({ status: 'ready', tick: 0 });
  });
});

describe('墙钟积分、批次和落后保护', () => {
  test('倍率改变保留旧倍率积分及不足一 tick 的余量', () => {
    const { clock, elapse } = virtualClock();
    clock.completeInitialization();
    clock.play();
    elapse(1);
    expect(clock.setPlaybackSpeed(0.5).accepted).toBe(true);
    elapse(1);
    expect(clock.advanceBatch(commit)).toEqual({ advancedTicks: 0, pendingTicks: 0 });
    elapse(1);
    expect(drain(clock)).toBe(1);
    expect(clock.setPlaybackSpeed(2).accepted).toBe(true);
    elapse(0.5);
    expect(drain(clock)).toBe(0);
    elapse(0.5);
    expect(drain(clock)).toBe(1);
    expect(clock.snapshot).toMatchObject({ tick: 2, simulatedTime: 0.004, stepMs: 2 });
  });

  test('切换倍率保留旧区间真实墙钟欠账，不误判落后或丢步', () => {
    const { clock, elapse } = virtualClock(2, 2);
    clock.completeInitialization();
    clock.play();
    elapse(100);
    expect(clock.setPlaybackSpeed(0.25).accepted).toBe(true);
    expect(clock.advanceBatch(commit)).toEqual({ advancedTicks: 64, pendingTicks: 36 });
    expect(clock.advanceBatch(commit)).toEqual({ advancedTicks: 36, pendingTicks: 0 });
    expect(clock.snapshot).toMatchObject({ status: 'running', tick: 100, simulatedTime: 0.2 });
    elapse(8);
    expect(drain(clock)).toBe(1);
    expect(clock.snapshot.tick).toBe(101);
  });

  test('250 ms 边界允许分批追上，单批不超过 64 且同一墙钟时刻可连续排空', () => {
    const { clock, elapse } = virtualClock(2, 2);
    clock.completeInitialization();
    clock.play();
    elapse(MAX_WALL_LAG_MS);
    expect(clock.advanceBatch(commit)).toEqual({ advancedTicks: 64, pendingTicks: 186 });
    expect(clock.advanceBatch(commit)).toEqual({ advancedTicks: 64, pendingTicks: 122 });
    expect(clock.advanceBatch(commit)).toEqual({ advancedTicks: 64, pendingTicks: 58 });
    expect(clock.advanceBatch(commit)).toEqual({ advancedTicks: 58, pendingTicks: 0 });
    expect(clock.advanceBatch(commit)).toEqual({ advancedTicks: 0, pendingTicks: 0 });
    expect(clock.snapshot).toMatchObject({ status: 'running', tick: 250, simulatedTime: 0.5 });
  });

  test.each([0.25, 1, 2])('倍率 ×%s 的墙钟落后超过 250 ms 时先暂停，保留最后 tick', speed => {
    const { clock, elapse } = virtualClock(2, speed);
    clock.completeInitialization();
    clock.play();
    elapse(2 / speed);
    expect(drain(clock)).toBe(1);
    elapse(250.001);
    let calls = 0;
    expect(clock.advanceBatch(() => {
      calls++;
      return { ok: true };
    })).toEqual({ advancedTicks: 0, pendingTicks: 0 });
    expect(calls).toBe(0);
    expect(clock.snapshot).toMatchObject({ status: 'paused', reasonCode: 'wall-lag', tick: 1, simulatedTime: 0.002 });
    expect(clock.snapshot.reason).toContain('250');
    elapse(2000);
    expect(clock.play().accepted).toBe(true);
    expect(drain(clock)).toBe(0);
    elapse(2 / speed);
    expect(drain(clock)).toBe(1);
    expect(clock.snapshot.tick).toBe(2);
  });

  test('落后保护累计旧批次欠账和新经过的墙钟时间', () => {
    const { clock, elapse } = virtualClock();
    clock.completeInitialization();
    clock.play();
    elapse(200);
    expect(clock.advanceBatch(commit)).toEqual({ advancedTicks: 64, pendingTicks: 36 });
    elapse(179);
    expect(clock.advanceBatch(commit)).toEqual({ advancedTicks: 0, pendingTicks: 0 });
    expect(clock.snapshot).toMatchObject({ tick: 64, status: 'paused', reasonCode: 'wall-lag' });
    expect(clock.snapshot.reason).toContain('251.000');
  });

  test('切换倍率时也执行旧倍率的落后保护', () => {
    const { clock, elapse } = virtualClock();
    clock.completeInitialization();
    clock.play();
    elapse(251);
    expect(clock.setPlaybackSpeed(2).accepted).toBe(false);
    expect(clock.snapshot).toMatchObject({ status: 'paused', tick: 0, playbackSpeed: 1, reasonCode: 'wall-lag' });
    expect(clock.setPlaybackSpeed(2).accepted).toBe(true);
  });
});

describe('生命周期控制', () => {
  test('初始化、播放、暂停 2 s、单步、复位和再次初始化', () => {
    const { clock, elapse } = virtualClock();
    expect(clock.completeInitialization().accepted).toBe(true);
    expect(clock.snapshot.status).toBe('ready');
    expect(clock.play().accepted).toBe(true);
    elapse(20);
    expect(drain(clock)).toBe(10);
    expect(clock.pause().accepted).toBe(true);
    expect(clock.snapshot).toMatchObject({ status: 'paused', reasonCode: 'manual', tick: 10 });
    elapse(2000);
    expect(drain(clock)).toBe(0);
    expect(clock.snapshot.simulatedTime).toBe(0.02);
    expect(clock.singleStep(commit).accepted).toBe(true);
    expect(clock.snapshot).toMatchObject({ tick: 11, simulatedTime: 0.022, reasonCode: 'single-step' });
    expect(clock.setPlaybackSpeed(2).accepted).toBe(true);
    expect(clock.play().accepted).toBe(true);
    expect(drain(clock)).toBe(0);
    elapse(1);
    expect(drain(clock)).toBe(1);
    expect(clock.reset().accepted).toBe(true);
    expect(clock.snapshot).toMatchObject({ status: 'loading', tick: 0, simulatedTime: 0, playbackSpeed: 1, reasonCode: null });
    expect(clock.completeInitialization().accepted).toBe(true);
    expect(clock.singleStep(commit).accepted).toBe(true);
    expect(clock.snapshot).toMatchObject({ tick: 1, status: 'paused' });
  });

  test('暂停及复位丢弃未提交的墙时预算，重启不会补跑', () => {
    const { clock, elapse } = virtualClock();
    clock.completeInitialization();
    clock.play();
    elapse(200);
    expect(clock.advanceBatch(commit)).toEqual({ advancedTicks: 64, pendingTicks: 36 });
    clock.pause();
    elapse(2000);
    clock.play();
    expect(drain(clock)).toBe(0);
    elapse(1);
    expect(drain(clock)).toBe(0);
    clock.pause();
    clock.play();
    elapse(1);
    expect(drain(clock)).toBe(0);
    clock.reset();
    clock.completeInitialization();
    clock.play();
    expect(drain(clock)).toBe(0);
    expect(clock.snapshot.tick).toBe(0);
  });

  test('窗口隐藏立即暂停，后台墙时不累计且恢复可见后等待显式播放', () => {
    const { clock, elapse } = virtualClock();
    clock.completeInitialization();
    clock.play();
    elapse(10);
    expect(drain(clock)).toBe(5);
    elapse(10);
    expect(clock.setHidden(true).accepted).toBe(true);
    expect(clock.snapshot).toMatchObject({ status: 'paused', reasonCode: 'hidden', tick: 5, hidden: true });
    elapse(5000);
    expect(drain(clock)).toBe(0);
    expect(clock.play().accepted).toBe(false);
    expect(clock.setHidden(false).accepted).toBe(true);
    expect(clock.snapshot).toMatchObject({ status: 'paused', tick: 5, hidden: false });
    expect(drain(clock)).toBe(0);
    expect(clock.play().accepted).toBe(true);
    elapse(2);
    expect(drain(clock)).toBe(1);
    expect(clock.snapshot.tick).toBe(6);
  });

  test('隐藏状态贯穿初始化及复位，独立场景复位恢复初始倍率', () => {
    const { clock } = virtualClock(1, 0.5);
    clock.setHidden(true);
    clock.completeInitialization();
    expect(clock.play().accepted).toBe(false);
    clock.setPlaybackSpeed(2);
    expect(clock.reset().accepted).toBe(true);
    clock.completeInitialization();
    expect(clock.snapshot).toMatchObject({ status: 'ready', hidden: true, stepMs: 1, playbackSpeed: 0.5 });
    expect(clock.play().accepted).toBe(false);
  });

  test('生命周期非法动作返回拒绝且不污染状态', () => {
    const { clock } = virtualClock();
    const loading = clock.snapshot;
    for (const result of [clock.play(), clock.pause(), clock.singleStep(commit), clock.reset(), clock.setPlaybackSpeed(2)]) {
      expect(result.accepted).toBe(false);
      expect(clock.snapshot).toEqual(loading);
    }
    clock.completeInitialization();
    const ready = clock.snapshot;
    expect(clock.pause().accepted).toBe(false);
    expect(clock.completeInitialization().accepted).toBe(false);
    expect(clock.failInitialization('late').accepted).toBe(false);
    expect(clock.snapshot).toEqual(ready);
    clock.play();
    const running = clock.snapshot;
    expect(clock.play().accepted).toBe(false);
    expect(clock.singleStep(commit).accepted).toBe(false);
    expect(clock.snapshot).toEqual(running);
  });

  test('初始化失败进入 Faulted，必须复位并完成初始化后才能运行', () => {
    const { clock } = virtualClock();
    expect(clock.failInitialization('初始值不可行').accepted).toBe(true);
    const faulted = clock.snapshot;
    expect(faulted).toMatchObject({ status: 'faulted', tick: 0, reasonCode: 'initialization-failed', reason: '初始值不可行' });
    expect(clock.play().accepted).toBe(false);
    expect(clock.singleStep(commit).accepted).toBe(false);
    expect(clock.setPlaybackSpeed(2).accepted).toBe(false);
    expect(clock.snapshot).toEqual(faulted);
    expect(clock.reset().accepted).toBe(true);
    expect(clock.completeInitialization().accepted).toBe(true);
    expect(clock.play().accepted).toBe(true);
  });
});

describe('输入边界和步进提交', () => {
  test.each([0, -1, 1.5, 3, NaN, Infinity])('拒绝未支持的步长 %s ms', step => {
    expect(() => virtualClock(step)).toThrow(RangeError);
  });

  test.each([0, 0.249, 2.001, NaN, Infinity])('拒绝无效倍率 %s 且保留有效状态', speed => {
    expect(() => virtualClock(2, speed)).toThrow(RangeError);
    const { clock } = virtualClock();
    clock.completeInitialization();
    const before = clock.snapshot;
    expect(clock.setPlaybackSpeed(speed).accepted).toBe(false);
    expect(clock.snapshot).toEqual(before);
  });

  test.each([NaN, Infinity, -1])('故障墙钟采样 %s 保留最后提交 tick 并要求复位', wall => {
    const { clock, elapse, setWall } = virtualClock();
    clock.completeInitialization();
    clock.play();
    elapse(2);
    expect(drain(clock)).toBe(1);
    setWall(wall);
    expect(drain(clock)).toBe(0);
    expect(clock.snapshot).toMatchObject({ status: 'faulted', reasonCode: 'clock-invalid', tick: 1, simulatedTime: 0.002 });
    clock.reset();
    setWall(0);
    clock.completeInitialization();
    expect(clock.play().accepted).toBe(true);
  });

  test('墙钟函数抛错时记录诊断，播放失败且 tick 不变', () => {
    const clock = new SimulationClock({ now: () => { throw new Error('墙钟不可用'); } });
    clock.completeInitialization();
    expect(clock.play().accepted).toBe(false);
    expect(clock.snapshot).toMatchObject({ status: 'faulted', reasonCode: 'clock-invalid', reason: '墙钟不可用', tick: 0 });
  });

  test('批次中途候选失败保留已提交 tick 并丢弃剩余墙时预算', () => {
    const { clock, elapse } = virtualClock();
    clock.completeInitialization();
    clock.play();
    elapse(20);
    const attempted: number[] = [];
    const result = clock.advanceBatch(interval => {
      attempted.push(interval.nextTick);
      expect(clock.snapshot.tick).toBe(interval.tick);
      return interval.nextTick === 3 ? { ok: false, reason: '求解失败' } : { ok: true };
    });
    expect(result).toEqual({ advancedTicks: 2, pendingTicks: 0 });
    expect(attempted).toEqual([1, 2, 3]);
    expect(clock.snapshot).toMatchObject({ status: 'faulted', reasonCode: 'tick-failed', reason: '求解失败', tick: 2, simulatedTime: 0.004 });
    expect(drain(clock)).toBe(0);
    expect(clock.singleStep(commit).accepted).toBe(false);
  });

  test('单步异常进入 Faulted 且 tick 保持最后已提交边界', () => {
    const { clock } = virtualClock(1);
    clock.completeInitialization();
    clock.singleStep(commit);
    expect(clock.singleStep(() => { throw new Error('候选无效'); }).accepted).toBe(false);
    expect(clock.snapshot).toMatchObject({ status: 'faulted', reasonCode: 'tick-failed', reason: '候选无效', tick: 1, simulatedTime: 0.001 });
  });

  test('提交回调期间拒绝重入命令，成功一步才增加 tick', () => {
    const { clock, elapse } = virtualClock();
    clock.completeInitialization();
    clock.play();
    elapse(2);
    expect(clock.advanceBatch(interval => {
      expect(Object.isFrozen(interval)).toBe(true);
      expect(clock.snapshot.tick).toBe(0);
      expect(clock.reset().accepted).toBe(false);
      expect(clock.pause().accepted).toBe(false);
      expect(clock.setPlaybackSpeed(2).accepted).toBe(false);
      expect(clock.setHidden(true).accepted).toBe(false);
      expect(clock.singleStep(commit).accepted).toBe(false);
      expect(clock.advanceBatch(commit)).toEqual({ advancedTicks: 0, pendingTicks: 0 });
      return { ok: true };
    })).toEqual({ advancedTicks: 1, pendingTicks: 0 });
    expect(clock.snapshot).toMatchObject({ tick: 1, status: 'running', playbackSpeed: 1, hidden: false });
  });

  test('运行中拒绝非法倍率时保留原有墙钟调度', () => {
    const { clock, elapse } = virtualClock();
    clock.completeInitialization();
    clock.play();
    elapse(10);
    expect(clock.setPlaybackSpeed(3).accepted).toBe(false);
    expect(drain(clock)).toBe(5);
    expect(clock.snapshot).toMatchObject({ tick: 5, playbackSpeed: 1, status: 'running' });
  });
});
