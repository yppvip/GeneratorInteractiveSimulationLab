import { cageScene } from '../models/induction/cageModel';
import { guides } from '../presets/experiments';
import course from '../presets/compare-generators.json';
import type { ModelFrame, ModelInputs } from '../sim/contracts/model';
import type { SimulationAction, SimulationScene } from '../sim/contracts/worker';
import { MAX_TICKS_PER_BATCH, SimulationClock } from '../sim/core/clock';
import type { HistoryRows } from '../sim/core/history';
import { SimBridge } from './simBridge';

export const compareBase = course.base;
type Sample = typeof course.samples[number];
type Lesson = { sample: Sample; stage: 'reset' | 'apply' | 'advance' | 'result' };
const grid = guides['sync-dynamic:grid'].scene;
export const compareScenes = {
  sync: { ...grid, inputs: { ...grid.inputs, ...compareBase, ...course.sync, avrMode: 'manual' }, trackHistory: true },
  cage: { ...cageScene, inputs: { ...cageScene.inputs, ...compareBase, ...course.cage }, trackHistory: true },
} satisfies Record<string, SimulationScene>;

type Side = keyof typeof compareScenes;
const sides: Side[] = ['sync', 'cage'];
type Bridge = Pick<SimBridge, 'connect' | 'send' | 'getSnapshot' | 'subscribe'>;
type View = ReturnType<Bridge['getSnapshot']>;
type Changes = Partial<Record<Side, ModelInputs>>;
type Request = { side: Side; action: SimulationAction; targetTick: number; seq?: number; confirmed?: boolean };

export function powerDifference(sync: ModelFrame, cage: ModelFrame) {
  if (sync.tick !== cage.tick || sync.point.time !== cage.point.time) return null;
  return {
    active: cage.data.activePower! - sync.data.activePower!,
    reactive: cage.data.reactivePower! - sync.data.reactivePower!,
  };
}

/** A replay needs both the samples and the commands that produced them. */
export function missingIntervals(history: HistoryRows, currentTick: number, endTick: number) {
  const first = history.samples[0]?.tick ?? currentTick;
  const event = history.events[0];
  const eventStart = history.eventsTruncated && event ? event.tick : 0;
  const start = Math.max(first, eventStart);
  const intervals: [number, number][] = [];
  if (start >= currentTick && endTick > 0) return [[0, endTick]];
  if (start > 0) intervals.push([0, start]);
  if (currentTick < endTick) intervals.push([currentTick, endTick]);
  return intervals;
}

/** The common clock requests ticks. Only the two engines commit model states. */
export class CompareSession {
  private readonly clock: SimulationClock;
  private readonly listeners = new Set<() => void>();
  private timer?: ReturnType<typeof setTimeout>;
  private pending: Request[] = [];
  private queued?: Changes;
  private aligning = false;
  private lesson?: Lesson;
  private error: string | null = null;
  private appliedTick: number | null = null;
  private view: ReturnType<CompareSession['read']>;

  constructor(
    private readonly bridges: Record<Side, Bridge> = { sync: new SimBridge(), cage: new SimBridge() },
    now = () => performance.now(),
  ) {
    this.clock = new SimulationClock({ now, stepMs: compareBase.simulationStep });
    this.clock.completeInitialization();
    this.view = this.read();
  }

  readonly getSnapshot = () => this.view;
  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  connect() {
    const disconnect = sides.map(side => this.bridges[side].connect(compareScenes[side]));
    const unsubscribe = sides.map(side => this.bridges[side].subscribe(this.receive));
    this.receive();
    return () => {
      clearTimeout(this.timer);
      unsubscribe.forEach(stop => stop());
      disconnect.forEach(stop => stop());
      this.pending = [];
      this.queued = undefined;
      this.aligning = false;
      this.lesson = undefined;
      this.error = null;
      this.appliedTick = null;
      this.clock.reset();
      this.clock.completeInitialization();
    };
  }

  private read() {
    const sync = this.bridges.sync.getSnapshot();
    const cage = this.bridges.cage.getSnapshot();
    const clock = this.clock.snapshot;
    const ready = !!sync.current?.frame && !!cage.current?.frame;
    const aligned = ready && sync.current!.clock.tick === cage.current!.clock.tick
      && sync.current!.clock.stepMs === cage.current!.clock.stepMs;
    return {
      sync, cage, clock, ready, aligned, busy: this.pending.length > 0, aligning: this.aligning,
      appliedTick: this.appliedTick, error: this.error, lesson: this.lesson,
    };
  }

  private publish() {
    this.view = this.read();
    this.listeners.forEach(listener => listener());
  }

  private readonly receive = () => {
    const views = sides.map(side => this.bridges[side].getSnapshot());
    this.clock.setHidden(views.some(view => view.current?.clock.hidden));
    const failure = views.find(view => view.error || view.current?.clock.status === 'faulted');
    if (failure) {
      this.error = failure.error ?? failure.current?.clock.reason ?? '仿真失败。';
      this.pause();
    }
    // A visibility publication can replace a control reply while the other Worker is still busy.
    for (const request of this.pending) {
      request.confirmed ||= this.confirmed(request, this.bridges[request.side].getSnapshot());
    }
    if (this.pending.some(request => !request.confirmed)) return;
    if (this.pending.length === 2 && this.pending[0].action.type === 'schedule' && !this.error) {
      this.appliedTick = this.pending[0].targetTick;
    }
    this.pending = [];
    if (this.error) {
      this.queued = undefined;
      this.aligning = false;
      this.lesson = undefined;
    } else if (this.lesson && this.lesson.stage !== 'result') {
      this.continueLesson(this.lesson);
    } else if (this.aligning) {
      this.catchUp();
    } else if (this.queued) {
      const changes = this.queued;
      this.queued = undefined;
      this.schedule(changes);
    }
    this.publish();
  };

  private confirmed(request: Request, view: View) {
    if (view.disconnected || view.error || view.current?.clock.status === 'faulted') return true;
    const { current, lastEvent } = view;
    if (!current || request.seq === undefined) return false;
    if (request.action.type === 'schedule') {
      if (lastEvent?.seq !== request.seq || lastEvent.status === 'accepted') return false;
      if (lastEvent.status === 'rejected') this.error = lastEvent.reason;
      else if (lastEvent.appliedTick !== request.targetTick) this.error = '公共指令的生效时刻不一致。';
    } else {
      const reply = current.replies.find(item => item.seq === request.seq);
      if (!reply) return false;
      if (current.clock.tick !== request.targetTick && !this.error) this.error = '步进确认的 tick 不一致。';
    }
    if (this.error && this.clock.snapshot.status === 'running') this.pause();
    return true;
  }

  private dispatch(requests: Request[]) {
    this.pending = requests;
    for (const request of requests) {
      const bridge = this.bridges[request.side];
      if (request.action.type === 'reset' && bridge.getSnapshot().disconnected) {
        request.seq = 0;
        bridge.connect(compareScenes[request.side]);
      } else {
        request.seq = bridge.send(request.action);
      }
    }
    if (this.pending.length) {
      this.view = { ...this.view, busy: true, aligning: this.aligning, lesson: this.lesson };
      this.listeners.forEach(listener => listener());
    }
  }

  play() {
    if (!this.view.aligned || this.view.busy || this.error || !this.clock.play().accepted) return;
    this.lesson = undefined;
    this.publish();
    this.pump();
  }

  pause() {
    clearTimeout(this.timer);
    if (this.clock.snapshot.status === 'running') this.clock.pause();
    this.view = { ...this.view, clock: this.clock.snapshot, error: this.error };
    this.listeners.forEach(listener => listener());
  }

  setSpeed(speed: number) {
    this.clock.setPlaybackSpeed(speed);
    this.view = { ...this.view, clock: this.clock.snapshot };
    this.listeners.forEach(listener => listener());
  }

  private readonly pump = () => {
    if (this.clock.snapshot.status !== 'running') return;
    if (!this.pending.length) {
      const { advancedTicks } = this.clock.advanceBatch(() => ({ ok: true }));
      if (advancedTicks) this.advance(advancedTicks);
      else if (this.clock.snapshot.status !== 'running') this.publish();
    }
    if (this.clock.snapshot.status === 'running') this.timer = setTimeout(this.pump, 32);
  };

  step() {
    if (this.view.aligned && !this.pending.length && !this.error && this.clock.singleStep(() => ({ ok: true })).accepted) {
      this.lesson = undefined;
      this.advance(1);
    }
  }

  private advance(ticks: number) {
    const targetTick = this.clock.snapshot.tick;
    this.dispatch(sides.map(side => ({ side, targetTick, action: { type: 'step', ticks } })));
  }

  apply(changes: Changes) {
    if (!this.view.ready || this.error || this.aligning || (!this.view.aligned && changes.sync && changes.cage)) return;
    if (this.pending.some(request => request.action.type === 'reset') || (this.lesson && this.lesson.stage !== 'result')) return;
    this.lesson = undefined;
    if (this.pending.length) {
      this.queued = { ...this.queued, ...changes };
    } else {
      this.schedule(changes);
    }
  }

  private schedule(changes: Changes) {
    const requests: Request[] = [];
    for (const side of sides) {
      const patch = changes[side];
      if (!patch) continue;
      const targetTick = this.bridges[side].getSnapshot().current!.clock.tick;
      requests.push({ side, targetTick, action: { type: 'schedule', patch, targetTick } });
    }
    this.dispatch(requests);
  }

  reset(side?: Side) {
    this.restart(side);
  }

  private restart(side?: Side, sample?: Sample) {
    if (this.pending.length) return;
    this.pause();
    this.lesson = sample ? { sample, stage: 'reset' } : undefined;
    this.appliedTick = null;
    if (!side) this.error = null;
    if (!side || sides.some(other => other !== side && this.view[other].current?.clock.tick === 0)) {
      this.clock.reset();
      this.clock.completeInitialization();
    }
    const targets = side ? [side] : sides;
    this.dispatch(targets.map(side => ({ side, targetTick: 0, action: { type: 'reset' } })));
  }

  runSample(sample: Sample) {
    if (!this.view.ready || this.pending.length || this.error || this.clock.snapshot.status === 'running') return;
    this.restart(undefined, sample);
  }

  // Each phase starts only after both Workers have acknowledged the preceding one.
  private continueLesson({ sample, stage }: Lesson) {
    if (stage === 'reset') {
      this.lesson = { sample, stage: 'apply' };
      this.schedule({
        sync: { fieldCurrentCommand: sample.fieldCurrentCommand },
        cage: { inductionSpeedCommand: sample.inductionSpeedCommand },
      });
      return;
    }
    const remaining = course.observationTick - this.clock.snapshot.tick;
    if (remaining === 0) {
      this.lesson = { sample, stage: 'result' };
      return;
    }
    this.lesson = { sample, stage: 'advance' };
    const ticks = Math.min(remaining, MAX_TICKS_PER_BATCH);
    for (let i = 0; i < ticks; i++) this.clock.singleStep(() => ({ ok: true }));
    this.advance(ticks);
  }

  align() {
    if (this.view.aligned || !this.view.ready || this.pending.length || this.error) return;
    this.aligning = true;
    this.catchUp();
  }

  private catchUp() {
    const target = this.clock.snapshot.tick;
    for (const side of sides) {
      const tick = this.bridges[side].getSnapshot().current!.clock.tick;
      if (tick >= target) continue;
      const ticks = Math.min(target - tick, MAX_TICKS_PER_BATCH);
      this.dispatch([{ side, targetTick: tick + ticks, action: { type: 'step', ticks } }]);
      return;
    }
    this.aligning = false;
  }
}
