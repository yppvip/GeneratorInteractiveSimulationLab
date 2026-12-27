import { MODEL_SCHEMA_VERSION } from '../sim/contracts/model';
import type { EventReply, WorkerSnapshot } from '../sim/contracts/worker';
import { EVENT_CAPACITY, SAMPLE_CAPACITY, type HistoryRows } from '../sim/core/history';

interface ViewState {
  readonly history: HistoryRows;
  readonly initial: WorkerSnapshot['frame'];
  readonly current: WorkerSnapshot | null;
  readonly previous: WorkerSnapshot | null;
  readonly lastEvent: EventReply | null;
  readonly error: string | null;
  readonly disconnected: boolean;
  readonly resetting: boolean;
}

const empty: ViewState = Object.freeze({
  history: Object.freeze({ samples: Object.freeze([]), events: Object.freeze([]) }),
  initial: null, current: null, previous: null, lastEvent: null, error: null, disconnected: false, resetting: false,
});

function mergeHistory(previous: HistoryRows, changes?: HistoryRows): HistoryRows {
  if (!changes || (!changes.samples.length && !changes.events.length)) return previous;
  const replaceLast = previous.samples.at(-1)?.tick === changes.samples[0]?.tick;
  const samples = replaceLast ? previous.samples.slice(0, -1) : previous.samples;
  return Object.freeze({
    samples: changes.samples.length ? Object.freeze([...samples, ...changes.samples].slice(-SAMPLE_CAPACITY)) : previous.samples,
    events: changes.events.length ? Object.freeze([...previous.events, ...changes.events].slice(-EVENT_CAPACITY)) : previous.events,
    samplesTruncated: previous.samplesTruncated || changes.samplesTruncated || samples.length + changes.samples.length > SAMPLE_CAPACITY,
    eventsTruncated: previous.eventsTruncated || changes.eventsTruncated || previous.events.length + changes.events.length > EVENT_CAPACITY,
  });
}

// Structured cloning removes the engine's freeze flags. Restore them once at the boundary.
function freezeTree(value: unknown): void {
  if (value === null || typeof value !== 'object' || Object.isFrozen(value)) return;
  Object.freeze(value);
  for (const child of Object.values(value)) freezeTree(child);
}

export class SnapshotStore {
  private readonly listeners = new Set<() => void>();
  private state = empty;
  private runId = '';
  private generation = 0;

  readonly getSnapshot = () => this.state;
  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  begin(runId: string, generation: number): void {
    this.runId = runId;
    this.generation = generation;
    this.update(generation === 0 ? empty : { ...empty, resetting: true });
  }

  receive(snapshot: WorkerSnapshot): void {
    const { current } = this.state;
    if (snapshot.schemaVersion !== MODEL_SCHEMA_VERSION || snapshot.runId !== this.runId
      || snapshot.generation !== this.generation || !Number.isSafeInteger(snapshot.seq)
      || snapshot.seq <= (current?.seq ?? 0) || snapshot.clock.tick < (current?.clock.tick ?? 0)
      || (snapshot.frame && snapshot.frame.tick !== snapshot.clock.tick)) return;

    freezeTree(snapshot);
    let lastEvent = this.state.lastEvent;
    let error: string | null = null;
    let boundaryChanged = false;
    for (const reply of snapshot.replies) {
      if (reply.kind === 'event') {
        lastEvent = reply;
        if (reply.status === 'applied') boundaryChanged = true;
      } else if (reply.status === 'rejected') {
        error = reply.reason;
      }
    }
    const previous = !boundaryChanged && current?.clock.status === 'running' && snapshot.clock.status === 'running'
      && snapshot.clock.tick > current.clock.tick ? current : null;
    this.update({
      ...empty,
      history: mergeHistory(this.state.history, snapshot.historyChanges),
      initial: this.state.initial ?? snapshot.initial ?? snapshot.frame,
      current: snapshot,
      previous,
      lastEvent,
      error,
    });
  }

  fail(reason: string): void {
    this.update({ ...this.state, previous: null, error: reason, disconnected: true, resetting: false });
  }

  private update(state: ViewState): void {
    this.state = Object.freeze(state);
    for (const listener of this.listeners) listener();
  }
}
