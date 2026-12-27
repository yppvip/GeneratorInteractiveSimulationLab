import type { CommandReply, WorkerCommand, WorkerSnapshot } from '../contracts/worker';
import { MAX_TICKS_PER_BATCH, type ClockCommandResult } from '../core/clock';
import type { EngineCommit, SimulationEngine } from '../core/engine';

const PUBLISH_INTERVAL_MS = 50;

/** One runtime owns one engine. Only the engine advances physical time. */
export class SimulationRuntime {
  private trackHistory = false;
  private initial: WorkerSnapshot['initial'];
  private commandSeq = -1;
  private publicationSeq = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private readonly pending = new Map<number, number>();
  private readonly replies: CommandReply[] = [];

  constructor(
    private readonly engine: SimulationEngine,
    private readonly publish: (snapshot: WorkerSnapshot) => void,
  ) {}

  receive(command: WorkerCommand): void {
    const { schemaVersion, runId, generation } = this.engine.identity;
    if (command.schemaVersion !== schemaVersion || command.runId !== runId || command.generation !== generation
      || !Number.isSafeInteger(command.seq) || command.seq <= this.commandSeq) return;
    if ((command.type === 'init') !== (this.commandSeq === -1)) return;
    this.commandSeq = command.seq;
    if (command.type === 'init') {
      this.trackHistory = command.scene?.trackHistory === true;
      this.initial = command.scene?.replay?.initial;
    }
    if (command.type === 'schedule') {
      const targetTick = command.targetTick ?? this.engine.snapshot.clock.tick;
      const result = this.engine.schedule({ ...this.engine.identity, targetTick, seq: command.seq, patch: command.patch });
      if (result.status === 'accepted') this.pending.set(command.seq, targetTick);
      this.replies.push({ kind: 'event', seq: command.seq, targetTick, ...result });
    } else {
      const result = this.control(command);
      this.replies.push(result.accepted
        ? { kind: 'control', seq: command.seq, status: 'accepted' }
        : { kind: 'control', seq: command.seq, status: 'rejected', reason: result.reason });
    }
    const { status, tick } = this.engine.snapshot.clock;
    if ((status === 'paused' || status === 'ready') && [...this.pending.values()].includes(tick)) {
      const result = this.engine.applyBoundary();
      if (result.ok) this.collect(result.commit);
    }
    this.emit();
    this.schedulePump();
  }

  private control(command: Exclude<WorkerCommand, { type: 'schedule' }>): ClockCommandResult {
    switch (command.type) {
      case 'init':
      case 'visibility': return this.engine.setHidden(command.hidden);
      case 'play': return this.engine.play();
      case 'pause': return this.engine.pause();
      case 'speed': return this.engine.setPlaybackSpeed(command.speed);
      case 'step': {
        const ticks = command.ticks ?? 1;
        if (!Number.isInteger(ticks) || ticks < 1 || ticks > MAX_TICKS_PER_BATCH) {
          return { accepted: false, reason: '单次步进数量超出允许范围。' };
        }
        for (let i = 0; i < ticks; i++) {
          const result = this.engine.singleStep();
          result.commits.forEach(commit => this.collect(commit));
          if (!result.accepted) return result;
        }
        return { accepted: true };
      }
      case 'reset': {
        const result = this.engine.reset();
        this.pending.clear();
        this.replies.length = 0;
        return result;
      }
    }
  }

  private collect(commit: EngineCommit): void {
    for (const outcome of commit.commands) {
      const { seq, targetTick } = outcome.event;
      this.pending.delete(seq);
      this.replies.push(outcome.status === 'applied'
        ? { kind: 'event', seq, targetTick, status: 'applied', appliedTick: outcome.appliedTick }
        : { kind: 'event', seq, targetTick, status: 'rejected', reason: outcome.reason });
    }
  }

  private emit(): void {
    const snapshot = this.engine.snapshot;
    if (snapshot.clock.status === 'faulted') {
      for (const [seq, targetTick] of this.pending) {
        this.replies.push({ kind: 'event', seq, targetTick, status: 'rejected', reason: snapshot.clock.reason });
      }
      this.pending.clear();
    }
    const historyChanges = this.trackHistory ? this.engine.takeHistoryChanges() : undefined;
    this.publish({ ...snapshot, initial: this.initial, seq: ++this.publicationSeq, replies: this.replies.splice(0), historyChanges });
    this.initial = undefined;
  }

  private schedulePump(delay = PUBLISH_INTERVAL_MS): void {
    if (this.engine.snapshot.clock.status !== 'running') {
      clearTimeout(this.timer);
      this.timer = undefined;
    } else if (this.timer === undefined) {
      this.timer = setTimeout(() => {
        this.timer = undefined;
        const batch = this.engine.advanceBatch();
        batch.commits.forEach(commit => this.collect(commit));
        // Yield between bounded batches and publish once the backlog has drained.
        if (batch.pendingTicks === 0) this.emit();
        this.schedulePump(batch.pendingTicks > 0 ? 0 : PUBLISH_INTERVAL_MS);
      }, delay);
    }
  }
}
