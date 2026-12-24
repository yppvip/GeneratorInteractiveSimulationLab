import { parameterSchema } from '../contracts/parameters';
import {
  initialLifecycleState,
  transitionLifecycle,
  type FaultReason,
  type LifecycleAction,
  type LifecycleState,
  type PauseReason,
} from './lifecycle';

export const DEFAULT_STEP_MS: number = parameterSchema.simulationStep.defaultValue;
export const DEFAULT_PLAYBACK_SPEED: number = parameterSchema.playbackSpeed.defaultValue;
export const MAX_TICKS_PER_BATCH = 64;
export const MAX_WALL_LAG_MS = 250;

// Tolerance applies only to wall-clock arithmetic at a tick or lag boundary.
const WALL_TIME_TOLERANCE_MS = 1e-9;

export interface ClockOptions {
  /** Monotonic wall clock in milliseconds, supplied by the runtime or a test. */
  now: () => number;
  stepMs?: number;
  playbackSpeed?: number;
}

export type ClockSnapshot = Readonly<LifecycleState & {
  tick: number;
  simulatedTime: number;
  stepMs: number;
  playbackSpeed: number;
  hidden: boolean;
}>;

export type ClockCommandResult =
  | { readonly accepted: true }
  | { readonly accepted: false; readonly reason: string };

export interface TickInterval {
  readonly tick: number;
  readonly nextTick: number;
  readonly simulatedTime: number;
  readonly nextSimulatedTime: number;
  readonly stepSeconds: number;
}

export type TickCommitResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: string };

/** The synchronous callback succeeds only after the engine commits its candidate. */
export type TickCommitter = (interval: TickInterval) => TickCommitResult;

export interface BatchResult {
  readonly advancedTicks: number;
  /** Whole ticks still due at the most recent wall-clock sample. */
  readonly pendingTicks: number;
}

interface WallSegment {
  simulatedMs: number;
  speed: number;
}

function validPlaybackSpeed(speed: number): boolean {
  const { min, max } = parameterSchema.playbackSpeed;
  return Number.isFinite(speed) && speed >= min && speed <= max;
}

export class SimulationClock {
  readonly stepMs: number;
  readonly stepSeconds: number;
  private readonly now: () => number;
  private readonly initialPlaybackSpeed: number;
  private lifecycle = initialLifecycleState();
  private currentTick = 0;
  private currentSpeed: number;
  private hidden = false;
  private lastWallMs: number | null = null;
  // Each segment retains its original rate until its simulation time is committed.
  private readonly wallSegments: WallSegment[] = [];
  private committing = false;

  constructor({ now, stepMs = DEFAULT_STEP_MS, playbackSpeed = DEFAULT_PLAYBACK_SPEED }: ClockOptions) {
    const { min, max } = parameterSchema.simulationStep;
    if (stepMs !== min && stepMs !== max) throw new RangeError('固定步长必须为 1 ms 或 2 ms。');
    if (!validPlaybackSpeed(playbackSpeed)) throw new RangeError('播放倍率必须在 0.25～2 范围内。');
    this.now = now;
    this.stepMs = stepMs;
    this.stepSeconds = stepMs / 1000;
    this.initialPlaybackSpeed = playbackSpeed;
    this.currentSpeed = playbackSpeed;
  }

  get snapshot(): ClockSnapshot {
    return Object.freeze({
      ...this.lifecycle,
      tick: this.currentTick,
      simulatedTime: this.currentTick * this.stepSeconds,
      stepMs: this.stepMs,
      playbackSpeed: this.currentSpeed,
      hidden: this.hidden,
    });
  }

  completeInitialization(): ClockCommandResult {
    return this.transition({ type: 'initialized' });
  }

  failInitialization(reason: string): ClockCommandResult {
    return this.transition({ type: 'fault', code: 'initialization-failed', message: reason || '初始化失败。' });
  }

  /** A boundary solve may fail even when no physical step is requested. */
  failEvaluation(reason: string): ClockCommandResult {
    const result = this.transition({ type: 'fault', code: 'tick-failed', message: reason || '求解失败。' });
    if (result.accepted) this.wallSegments.length = 0;
    return result;
  }

  play(): ClockCommandResult {
    if (this.hidden) return { accepted: false, reason: '窗口处于隐藏状态。' };
    const result = this.transition({ type: 'play' });
    if (!result.accepted) return result;
    if (this.readWallTime() === null) return this.rejectedWithDiagnostic();
    return result;
  }

  pause(): ClockCommandResult {
    return this.pauseWithReason('manual', '用户暂停');
  }

  setHidden(hidden: boolean): ClockCommandResult {
    if (this.committing) return this.rejectedDuringCommit();
    this.hidden = hidden;
    if (hidden && this.lifecycle.status === 'running') {
      return this.pauseWithReason('hidden', '窗口隐藏，仿真已暂停。');
    }
    return { accepted: true };
  }

  setPlaybackSpeed(speed: number): ClockCommandResult {
    if (this.committing) return this.rejectedDuringCommit();
    if (this.lifecycle.status === 'loading' || this.lifecycle.status === 'faulted') {
      return { accepted: false, reason: '当前生命周期不可修改播放倍率。' };
    }
    if (!validPlaybackSpeed(speed)) return { accepted: false, reason: '播放倍率必须在 0.25～2 范围内。' };
    if (this.lifecycle.status === 'running' && !this.sampleWall()) return this.rejectedWithDiagnostic();
    this.currentSpeed = speed;
    return { accepted: true };
  }

  singleStep(commit: TickCommitter): ClockCommandResult {
    const result = this.transition({ type: 'step' });
    if (!result.accepted) return result;
    this.wallSegments.length = 0;
    return this.commitTick(commit);
  }

  reset(): ClockCommandResult {
    const result = this.transition({ type: 'reset' });
    if (!result.accepted) return result;
    this.currentTick = 0;
    this.currentSpeed = this.initialPlaybackSpeed;
    this.wallSegments.length = 0;
    this.lastWallMs = null;
    return result;
  }

  /** Process one bounded batch. The runtime schedules the next call separately. */
  advanceBatch(commit: TickCommitter): BatchResult {
    if (this.lifecycle.status !== 'running' || this.committing || !this.sampleWall()) {
      return { advancedTicks: 0, pendingTicks: 0 };
    }
    const limit = Math.min(this.dueTicks(), MAX_TICKS_PER_BATCH);
    let advancedTicks = 0;
    while (advancedTicks < limit) {
      if (!this.commitTick(commit).accepted) break;
      this.consumeStep();
      advancedTicks++;
    }
    return { advancedTicks, pendingTicks: this.dueTicks() };
  }

  private transition(action: LifecycleAction): ClockCommandResult {
    if (this.committing) return this.rejectedDuringCommit();
    const next = transitionLifecycle(this.lifecycle, action);
    if (!next) return { accepted: false, reason: `状态 ${this.lifecycle.status} 不允许操作 ${action.type}。` };
    this.lifecycle = next;
    return { accepted: true };
  }

  private rejectedDuringCommit(): ClockCommandResult {
    return { accepted: false, reason: '步进事务提交期间不可改变时钟。' };
  }

  private rejectedWithDiagnostic(): ClockCommandResult {
    return { accepted: false, reason: this.lifecycle.reason ?? '时钟操作失败。' };
  }

  private pauseWithReason(code: Exclude<PauseReason, 'single-step'>, message: string): ClockCommandResult {
    const result = this.transition({ type: 'pause', code, message });
    if (result.accepted) this.wallSegments.length = 0;
    return result;
  }

  private fault(code: FaultReason, message: string): ClockCommandResult {
    const reason = message || '仿真运行失败。';
    this.transition({ type: 'fault', code, message: reason });
    this.wallSegments.length = 0;
    return { accepted: false, reason };
  }

  private readWallTime(): number | null {
    let now: number;
    try {
      now = this.now();
    } catch (error) {
      this.fault('clock-invalid', error instanceof Error ? error.message : String(error));
      return null;
    }
    if (!Number.isFinite(now) || (this.lastWallMs !== null && now < this.lastWallMs)) {
      this.fault('clock-invalid', '单调墙钟返回非有限值或发生回退。');
      return null;
    }
    this.lastWallMs = now;
    return now;
  }

  private sampleWall(): boolean {
    const previous = this.lastWallMs;
    const now = this.readWallTime();
    if (now === null || previous === null) return false;

    const elapsed = now - previous;
    if (!Number.isFinite(elapsed)) {
      this.fault('clock-invalid', '墙钟时间差不是有限值。');
      return false;
    }
    const lag = this.wallSegments.reduce((sum, segment) => sum + segment.simulatedMs / segment.speed, elapsed);
    if (lag > MAX_WALL_LAG_MS + WALL_TIME_TOLERANCE_MS) {
      this.pauseWithReason('wall-lag', `墙钟落后 ${lag.toFixed(3)} ms，超过 ${MAX_WALL_LAG_MS} ms，仿真已暂停。`);
      return false;
    }

    if (elapsed > 0) {
      const simulatedMs = elapsed * this.currentSpeed;
      const last = this.wallSegments.at(-1);
      if (last?.speed === this.currentSpeed) {
        last.simulatedMs += simulatedMs;
      } else {
        this.wallSegments.push({ simulatedMs, speed: this.currentSpeed });
      }
    }
    return true;
  }

  private dueTicks(): number {
    const simulatedMs = this.wallSegments.reduce((sum, segment) => sum + segment.simulatedMs, 0);
    return Math.floor((simulatedMs + WALL_TIME_TOLERANCE_MS) / this.stepMs);
  }

  private consumeStep(): void {
    let remaining = this.stepMs;
    while (remaining > 0 && this.wallSegments.length > 0) {
      const segment = this.wallSegments[0];
      const consumed = Math.min(remaining, segment.simulatedMs);
      segment.simulatedMs -= consumed;
      remaining -= consumed;
      if (segment.simulatedMs === 0) this.wallSegments.shift();
    }
  }

  private commitTick(commit: TickCommitter): ClockCommandResult {
    const nextTick = this.currentTick + 1;
    if (!Number.isSafeInteger(nextTick)) return this.fault('tick-failed', '整数 tick 已达到安全上限。');
    const interval: TickInterval = Object.freeze({
      tick: this.currentTick,
      nextTick,
      simulatedTime: this.currentTick * this.stepSeconds,
      nextSimulatedTime: nextTick * this.stepSeconds,
      stepSeconds: this.stepSeconds,
    });

    let result: TickCommitResult;
    this.committing = true;
    try {
      result = commit(interval);
    } catch (error) {
      result = { ok: false, reason: error instanceof Error ? error.message : String(error) };
    } finally {
      this.committing = false;
    }
    if (result?.ok !== true) {
      return this.fault('tick-failed', result?.ok === false ? result.reason : '步进事务未成功提交。');
    }
    this.currentTick = nextTick;
    return { accepted: true };
  }
}
