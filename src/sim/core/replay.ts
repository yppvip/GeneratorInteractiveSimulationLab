import type { ReplayPlan } from '../contracts/worker';
import type { SimulationEngine } from './engine';
import { EVENT_CAPACITY, HISTORY_HZ, SAMPLE_CAPACITY, type HistoryEvent } from './history';

// A new run owns the replayed commands. Compare physical results, not run identities.
function outcome(row: HistoryEvent) {
  if (row.kind !== 'command') return row;
  const { event, ...result } = row.outcome;
  return { tick: row.tick, seq: event.seq, patch: event.patch, ...result };
}

// Object member order is not part of the JSON format. Array order and numeric values are significant.
function sameResult(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every(key =>
    Object.hasOwn(b, key) && sameResult(a[key as keyof typeof a], b[key as keyof typeof b]));
}

export function replay(engine: SimulationEngine, plan: ReplayPlan) {
  const { initial, final, events, samples } = plan;
  const start = engine.snapshot;
  const maxTicks = SAMPLE_CAPACITY * 1000 / (HISTORY_HZ * start.clock.stepMs);
  if (!Number.isSafeInteger(final.tick) || final.tick < 0 || final.tick >= maxTicks || events.length > EVENT_CAPACITY
    || !sameResult(start.frame, initial)) {
    throw new Error('实验初值或重放范围不匹配。');
  }
  const expected = events.filter(row => row.kind !== 'diagnostic');
  for (const row of expected) {
    if (row.kind !== 'command') continue;
    const { targetTick, seq, patch } = row.outcome.event;
    if (targetTick > final.tick || targetTick !== row.tick || engine.schedule({
      ...engine.identity, targetTick, seq, patch,
    }).status !== 'accepted') throw new Error('实验命令无效。');
  }
  for (let tick = 0; tick < final.tick; tick++) {
    if (!engine.singleStep().accepted) throw new Error('实验重放中断。');
  }
  // A command applied while paused at the last tick must not advance the clock.
  if (expected.some(row => row.kind === 'command' && row.tick === final.tick) && !engine.applyBoundary().ok) {
    throw new Error('末端命令重放失败。');
  }
  const history = engine.history;
  if (!sameResult(history.events.rows.map(outcome), expected.map(outcome))
    || (samples && !sameResult(history.samples.rows, samples))
    || !sameResult(engine.snapshot.frame, final)) {
    throw new Error('实验事件或终点与原记录不一致。');
  }
}
