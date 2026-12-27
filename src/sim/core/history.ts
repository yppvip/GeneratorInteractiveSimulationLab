import type { EventOutcome, ModelFrame, RunIdentity } from '../contracts/model';
import type { EngineCommit, EngineDiagnostic } from './engine';

export const HISTORY_HZ = 10;
export const SAMPLE_CAPACITY = 6000;
export const EVENT_CAPACITY = 1000;

export type HistoryEvent =
  | { readonly kind: 'command'; readonly tick: number; readonly outcome: EventOutcome }
  | {
      readonly kind: 'continuous';
      readonly tick: number;
      readonly index: number;
      readonly event: EngineCommit['continuousEvents'][number];
    }
  | { readonly kind: 'diagnostic'; readonly tick: number; readonly diagnostic: EngineDiagnostic };

export interface HistoryRows {
  readonly samples: readonly ModelFrame[];
  readonly events: readonly HistoryEvent[];
  readonly samplesTruncated?: boolean;
  readonly eventsTruncated?: boolean;
}

class Ring<T extends { readonly tick: number }> {
  private readonly entries: T[] = [];
  private next = 0;
  truncated = false;
  private pending = 0;

  constructor(private readonly capacity: number) {}

  get last(): T | undefined {
    return this.entries[(this.next + this.capacity - 1) % this.capacity];
  }

  append(entry: T, replaceLast = false): void {
    if (replaceLast) {
      this.entries[(this.next + this.capacity - 1) % this.capacity] = entry;
      this.pending = Math.max(1, this.pending);
      return;
    }
    if (this.entries.length === this.capacity) this.truncated = true;
    this.entries[this.next] = entry;
    this.next = (this.next + 1) % this.capacity;
    this.pending = Math.min(this.pending + 1, this.capacity);
  }

  /** The single Worker publisher reads only changed rows, including replacements at the same tick. */
  takeChanges(): readonly T[] {
    const start = (this.next + this.capacity - this.pending) % this.capacity;
    const rows = Array.from({ length: this.pending }, (_, index) => this.entries[(start + index) % this.capacity]);
    this.pending = 0;
    return Object.freeze(rows);
  }

  get snapshot() {
    const start = this.entries.length === this.capacity ? this.next : 0;
    const rows = Array.from(this.entries, (_, index) => this.entries[(start + index) % this.capacity]);
    return Object.freeze({
      rows: Object.freeze(rows),
      firstTick: rows[0]?.tick ?? null,
      lastTick: rows.at(-1)?.tick ?? null,
      truncated: this.truncated,
    });
  }
}

/** One recorder per run generation. Only the owning engine feeds it committed frames. */
export class SimulationHistory {
  private readonly samples = new Ring<ModelFrame>(SAMPLE_CAPACITY);
  private readonly events = new Ring<HistoryEvent>(EVENT_CAPACITY);
  private readonly ticksPerSample: number;

  constructor(private readonly identity: RunIdentity, private readonly stepMs: number) {
    this.ticksPerSample = 1000 / (HISTORY_HZ * stepMs);
  }

  get snapshot() {
    return Object.freeze({
      ...this.identity,
      stepMs: this.stepMs,
      sampleHz: HISTORY_HZ,
      samples: this.samples.snapshot,
      events: this.events.snapshot,
    });
  }

  takeChanges(): HistoryRows {
    const samples = this.samples.takeChanges();
    const events = this.events.takeChanges();
    return {
      samples, events,
      ...(samples.length && this.samples.truncated && { samplesTruncated: true }),
      ...(events.length && this.events.truncated && { eventsTruncated: true }),
    };
  }

  sample(frame: ModelFrame): void {
    if (frame.tick % this.ticksPerSample !== 0) return;
    this.samples.append(frame, this.samples.last?.tick === frame.tick);
  }

  record(commit: EngineCommit): void {
    for (const outcome of commit.commands) {
      this.events.append(Object.freeze({ kind: 'command', tick: outcome.event.targetTick, outcome }));
      // The regular grid represents the final state at the boundary, even when
      // the command was applied as part of the step leaving that boundary.
      if (outcome.status === 'applied') this.sample(outcome.after);
    }
    commit.continuousEvents.forEach((event, index) => {
      // offsetSeconds is relative to the start of this interval, not its endpoint.
      this.events.append(Object.freeze({ kind: 'continuous', tick: commit.frame.tick - 1, index, event }));
    });
    this.sample(commit.frame);
  }

  recordDiagnostic(tick: number, diagnostic: EngineDiagnostic): void {
    this.events.append(Object.freeze({ kind: 'diagnostic', tick, diagnostic }));
  }
}
