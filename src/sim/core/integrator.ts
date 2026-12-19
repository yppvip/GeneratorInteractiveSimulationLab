export const EVENT_TIME_TOLERANCE_SECONDS = 10e-6;
export const MAX_EVENT_BISECTIONS = 12;
export const MAX_EVENT_SPLITS = 12;

export type IntegrationStage = 'initial' | 'k2' | 'k3' | 'k4' | 'endpoint' | 'post-event';
export type IntegrationFailureCode =
  | 'invalid-interval'
  | 'invalid-state'
  | 'invalid-derivatives'
  | 'evaluation-failed'
  | 'invalid-event'
  | 'event-failed'
  | 'event-localization-limit'
  | 'event-split-limit';

export interface IntegrationFailure {
  readonly ok: false;
  readonly code: IntegrationFailureCode;
  readonly reason: string;
  readonly time?: number;
  readonly stage?: IntegrationStage;
  readonly eventId?: string;
}

export type OdeEvaluation<A> =
  | { readonly ok: true; readonly derivatives: readonly number[]; readonly algebraic: A }
  | { readonly ok: false; readonly reason: string };

/** The model re-solves and validates its algebraic quantities at each supplied state. */
export type OdeEvaluator<C, A> = (
  time: number,
  state: readonly number[],
  context: Readonly<C>,
) => OdeEvaluation<A>;

export interface IntegrationPoint<C, A> {
  readonly time: number;
  readonly state: readonly number[];
  readonly context: Readonly<C>;
  readonly derivatives: readonly number[];
  readonly algebraic: Readonly<A>;
}

export interface Rk4Request<C, A> {
  readonly startTime: number;
  readonly endTime: number;
  readonly state: readonly number[];
  readonly context: C;
  readonly evaluate: OdeEvaluator<C, A>;
}

export type EventDirection = 'rising' | 'falling' | 'either';

export type EventAction<C> =
  | { readonly ok: true; readonly state: readonly number[]; readonly context: Readonly<C> }
  | { readonly ok: false; readonly reason: string };

export interface ContinuousEvent<C, A> {
  readonly id: string;
  readonly direction: EventDirection;
  readonly guard: (point: IntegrationPoint<C, A>) => number;
  readonly handle: (point: IntegrationPoint<C, A>) => EventAction<C>;
}

export interface IntegrationRequest<C, A> extends Rk4Request<C, A> {
  readonly events?: readonly ContinuousEvent<C, A>[];
}

export interface LocatedEvent<C, A> {
  readonly id: string;
  readonly time: number;
  readonly offsetSeconds: number;
  readonly bracketSeconds: number;
  readonly before: IntegrationPoint<C, A>;
  readonly after: IntegrationPoint<C, A>;
}

export type Rk4Result<C, A> =
  | { readonly ok: true; readonly point: IntegrationPoint<C, A> }
  | IntegrationFailure;

export type IntegrationResult<C, A> =
  | {
      readonly ok: true;
      readonly point: IntegrationPoint<C, A>;
      readonly events: readonly LocatedEvent<C, A>[];
    }
  | IntegrationFailure;

type FailureLocation = Pick<IntegrationFailure, 'time' | 'stage' | 'eventId'>;

class IntegrationError extends Error {
  constructor(
    readonly code: IntegrationFailureCode,
    message: string,
    readonly location: FailureLocation = {},
    options?: ErrorOptions,
  ) {
    super(message, options);
  }
}

function failure(error: unknown): IntegrationFailure {
  if (error instanceof IntegrationError) {
    return { ok: false, code: error.code, reason: error.message, ...error.location };
  }
  throw error;
}

function eventFailure(error: unknown, eventId: string): never {
  if (error instanceof IntegrationError) {
    throw new IntegrationError(error.code, error.message, { ...error.location, eventId }, { cause: error });
  }
  throw error;
}

function finiteVector(values: readonly number[]): boolean {
  for (const value of values) {
    if (!Number.isFinite(value)) return false;
  }
  return true;
}

function intervalLength(startTime: number, endTime: number): number {
  const length = endTime - startTime;
  const midpoint = startTime + length / 2;
  if (!Number.isFinite(startTime) || !Number.isFinite(endTime) || !Number.isFinite(length)
    || !(midpoint > startTime && midpoint < endTime)) {
    throw new IntegrationError('invalid-interval', '积分区间必须有限且正向，并能表示 RK4 中点。', {
      time: Number.isFinite(startTime) ? startTime : undefined,
    });
  }
  return length;
}

function evaluatePoint<C, A>(
  evaluate: OdeEvaluator<C, A>,
  time: number,
  state: readonly number[],
  context: Readonly<C>,
  dimension: number,
  stage: IntegrationStage,
): IntegrationPoint<C, A> {
  const location = { time, stage };
  if (!Array.isArray(state) || state.length !== dimension || !finiteVector(state)) {
    throw new IntegrationError('invalid-state', '状态维度不一致或包含非有限值。', location);
  }
  // Each callback receives its own immutable state and may return reused derivative buffers.
  const snapshot = Object.freeze([...state]);
  let result: OdeEvaluation<A>;
  try {
    result = evaluate(time, snapshot, context);
  } catch (error) {
    throw new IntegrationError('evaluation-failed', error instanceof Error ? error.message : String(error), location, { cause: error });
  }
  if (result?.ok !== true) {
    throw new IntegrationError('evaluation-failed', result?.ok === false ? result.reason || '模型求值失败。' : '模型未返回有效求值结果。', location);
  }
  if (!Array.isArray(result.derivatives) || result.derivatives.length !== dimension || !finiteVector(result.derivatives)) {
    throw new IntegrationError('invalid-derivatives', '导数维度不一致或包含非有限值。', location);
  }
  return Object.freeze({
    time,
    state: snapshot,
    context,
    derivatives: Object.freeze([...result.derivatives]),
    algebraic: result.algebraic,
  });
}

function initialPoint<C, A>(request: Rk4Request<C, A>): IntegrationPoint<C, A> {
  intervalLength(request.startTime, request.endTime);
  if (!Array.isArray(request.state)) {
    throw new IntegrationError('invalid-state', '初始状态必须为数值向量。', { time: request.startTime, stage: 'initial' });
  }
  return evaluatePoint(request.evaluate, request.startTime, request.state, request.context, request.state.length, 'initial');
}

function shiftedState(state: readonly number[], derivatives: readonly number[], scale: number): number[] {
  return state.map((value, index) => value + scale * derivatives[index]);
}

function advance<C, A>(
  evaluate: OdeEvaluator<C, A>,
  start: IntegrationPoint<C, A>,
  endTime: number,
): IntegrationPoint<C, A> {
  const h = intervalLength(start.time, endTime);
  const midpoint = start.time + h / 2;
  const { state, context, derivatives: k1 } = start;
  const dimension = state.length;
  const k2 = evaluatePoint(evaluate, midpoint, shiftedState(state, k1, h / 2), context, dimension, 'k2').derivatives;
  const k3 = evaluatePoint(evaluate, midpoint, shiftedState(state, k2, h / 2), context, dimension, 'k3').derivatives;
  const k4 = evaluatePoint(evaluate, endTime, shiftedState(state, k3, h), context, dimension, 'k4').derivatives;
  const candidate = state.map((value, index) => value + h * (
    (k1[index] + 2 * k2[index] + 2 * k3[index] + k4[index]) / 6
  ));
  // k4 evaluates a predictor, so the actual endpoint needs its own algebraic solution.
  return evaluatePoint(evaluate, endTime, candidate, context, dimension, 'endpoint');
}

/** One classical RK4 step, with a separate evaluation of the final candidate. */
export function rk4Step<C, A>(request: Rk4Request<C, A>): Rk4Result<C, A> {
  try {
    const start = initialPoint(request);
    return { ok: true, point: advance(request.evaluate, start, request.endTime) };
  } catch (error) {
    return failure(error);
  }
}

function validateEvents<C, A>(events: readonly ContinuousEvent<C, A>[]): void {
  const ids = new Set<string>();
  for (const event of events) {
    if (typeof event.id !== 'string' || !event.id.trim() || ids.has(event.id)) {
      throw new IntegrationError('invalid-event', '连续事件 ID 必须非空且唯一。', { eventId: event.id });
    }
    if (event.direction !== 'rising' && event.direction !== 'falling' && event.direction !== 'either') {
      throw new IntegrationError('invalid-event', '连续事件方向无效。', { eventId: event.id });
    }
    ids.add(event.id);
  }
}

function guardValue<C, A>(event: ContinuousEvent<C, A>, point: IntegrationPoint<C, A>): number {
  const location = { time: point.time, eventId: event.id };
  let value: number;
  try {
    value = event.guard(point);
  } catch (error) {
    throw new IntegrationError('event-failed', error instanceof Error ? error.message : String(error), location, { cause: error });
  }
  if (!Number.isFinite(value)) {
    throw new IntegrationError('invalid-event', '连续事件判据必须为有限数值。', location);
  }
  return value;
}

function crosses(start: number, end: number, direction: EventDirection): boolean {
  if (direction === 'rising') return start <= 0 && end >= 0 && start < end;
  if (direction === 'falling') return start >= 0 && end <= 0 && start > end;
  // With unknown direction, a departure from an exact zero is not a crossing.
  return (start < 0 && end >= 0) || (start > 0 && end <= 0);
}

interface EventBracket<C, A> {
  event: ContinuousEvent<C, A>;
  startValue: number;
  lowerTime: number;
  point: IntegrationPoint<C, A>;
}

function locateEvent<C, A>(
  evaluate: OdeEvaluator<C, A>,
  event: ContinuousEvent<C, A>,
  start: IntegrationPoint<C, A>,
  end: IntegrationPoint<C, A>,
  startValue: number,
  endValue: number,
): EventBracket<C, A> {
  if (startValue === 0) return { event, startValue, lowerTime: start.time, point: start };
  if (endValue === 0) return { event, startValue, lowerTime: end.time, point: end };

  let lowerTime = start.time;
  let upper = end;
  for (let attempt = 0; upper.time - lowerTime > EVENT_TIME_TOLERANCE_SECONDS; attempt++) {
    if (attempt >= MAX_EVENT_BISECTIONS) {
      throw new IntegrationError('event-localization-limit', '连续事件二分超过定位次数上限。', {
        time: upper.time,
        eventId: event.id,
      });
    }
    const midpoint = lowerTime + (upper.time - lowerTime) / 2;
    if (!(midpoint > lowerTime && midpoint < upper.time)) {
      throw new IntegrationError('event-localization-limit', '当前时间分辨率不足以继续二分。', {
        time: upper.time,
        eventId: event.id,
      });
    }
    // Re-integrate from the same segment start to keep every trial on one RK4 trajectory.
    let trial: IntegrationPoint<C, A>;
    try {
      trial = advance(evaluate, start, midpoint);
    } catch (error) {
      eventFailure(error, event.id);
    }
    const value = guardValue(event, trial);
    if (value === 0) return { event, startValue, lowerTime: midpoint, point: trial };
    if (crosses(startValue, value, event.direction)) upper = trial;
    else lowerTime = midpoint;
  }
  return { event, startValue, lowerTime, point: upper };
}

function applyEvent<C, A>(
  evaluate: OdeEvaluator<C, A>,
  event: ContinuousEvent<C, A>,
  point: IntegrationPoint<C, A>,
): IntegrationPoint<C, A> {
  const location = { time: point.time, eventId: event.id };
  let action: EventAction<C>;
  try {
    action = event.handle(point);
  } catch (error) {
    throw new IntegrationError('event-failed', error instanceof Error ? error.message : String(error), location, { cause: error });
  }
  if (action?.ok !== true) {
    throw new IntegrationError('event-failed', action?.ok === false ? action.reason || '连续事件处理失败。' : '连续事件未返回有效处理结果。', location);
  }
  try {
    return evaluatePoint(evaluate, point.time, action.state, action.context, point.state.length, 'post-event');
  } catch (error) {
    eventFailure(error, event.id);
  }
}

/**
 * A complete fixed interval is one candidate transaction. Event handlers return
 * new state/context values and must not mutate committed model data.
 */
export function integrateStep<C, A>(request: IntegrationRequest<C, A>): IntegrationResult<C, A> {
  try {
    const events = request.events ?? [];
    validateEvents(events);
    let point = initialPoint(request);
    const records: LocatedEvent<C, A>[] = [];
    while (point.time < request.endTime) {
      const end = advance(request.evaluate, point, request.endTime);
      const brackets: EventBracket<C, A>[] = [];
      for (const event of events) {
        const startValue = guardValue(event, point);
        const endValue = guardValue(event, end);
        if (crosses(startValue, endValue, event.direction)) {
          brackets.push(locateEvent(request.evaluate, event, point, end, startValue, endValue));
        }
      }
      if (!brackets.length) {
        point = end;
        break;
      }

      // Earliest bracket wins. A stable sort retains declaration order for equal times.
      brackets.sort((a, b) => a.point.time - b.point.time);
      const first = brackets[0];
      const boundary = first.point;
      const reached = brackets.filter(bracket => bracket.point.time === boundary.time
        || (bracket.lowerTime <= boundary.time
          && crosses(bracket.startValue, guardValue(bracket.event, boundary), bracket.event.direction)));
      point = boundary;
      for (const bracket of reached) {
        // Prior actions at the same numerical boundary may remove a later condition.
        if (point !== boundary) {
          const value = guardValue(bracket.event, point);
          if (!crosses(bracket.startValue, value, bracket.event.direction)
            && !(bracket.startValue === 0 && value === 0)) continue;
        }
        if (records.length >= MAX_EVENT_SPLITS) {
          throw new IntegrationError('event-split-limit', '固定步内连续事件超过切分次数上限。', {
            time: point.time,
            eventId: bracket.event.id,
          });
        }
        const after = applyEvent(request.evaluate, bracket.event, point);
        records.push(Object.freeze({
          id: bracket.event.id,
          time: point.time,
          offsetSeconds: point.time - request.startTime,
          bracketSeconds: bracket.point.time - bracket.lowerTime,
          before: point,
          after,
        }));
        point = after;
      }
    }
    return { ok: true, point, events: Object.freeze(records) };
  } catch (error) {
    return failure(error);
  }
}
