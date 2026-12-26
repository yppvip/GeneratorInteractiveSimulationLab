import {
  MODEL_SCHEMA_VERSION,
  type AlgebraicValues, type DiscreteState, type EventOutcome, type ModelContext,
  type ModelDescriptor, type ModelFrame, type ModelInputKey, type ModelInputs, type ModelPoint,
  type ModelResult, type ModelUpdate, type PlannedEvent, type RunIdentity,
} from '../contracts/model';
import {
  parameterDefaults, parameterSchema, validateParameters, type ParameterInputs, type ParameterKey,
} from '../contracts/parameters';
import { SimulationClock, type ClockCommandResult, type ClockSnapshot, type TickInterval } from './clock';
import { SimulationHistory } from './history';
import { integrateStep, type ContinuousEvent, type IntegrationFailure, type LocatedEvent } from './integrator';

function isModelInput(key: ParameterKey): boolean {
  return Object.hasOwn(parameterSchema, key) && parameterSchema[key].edit !== 'readonly'
    && key !== 'playbackSpeed' && key !== 'simulationStep';
}

export class ModelRegistry {
  private readonly models = new Map<string, ModelDescriptor>();

  register(model: ModelDescriptor): void {
    const key = JSON.stringify([model.id, model.version]);
    if (!model.id.trim() || !model.version.trim() || this.models.has(key)) {
      throw new Error('模型 ID 和版本必须非空，且组合唯一。');
    }
    const keys = [...model.parameters, ...model.channels];
    if (new Set(keys).size !== keys.length
      || model.parameters.some(name => !isModelInput(name))
      || model.channels.some(name => !Object.hasOwn(parameterSchema, name) || parameterSchema[name].edit !== 'readonly')) {
      throw new Error('模型参数或通道声明无效。');
    }
    const limits = model.limits ?? [];
    if (new Set(limits.map(limit => limit.id)).size !== limits.length || limits.some(limit => !limit.id.trim())) {
      throw new Error('连续事件 ID 必须非空且唯一。');
    }
    this.models.set(key, Object.freeze({
      ...model,
      capabilities: Object.freeze([...model.capabilities]),
      parameters: Object.freeze([...model.parameters]),
      channels: Object.freeze([...model.channels]),
      limits: Object.freeze(limits.map(limit => Object.freeze({ ...limit }))),
    }));
  }

  resolve(id: string, version: string): ModelDescriptor {
    const model = this.models.get(JSON.stringify([id, version]));
    if (!model) throw new Error(`未注册模型 ${id} (${version})。`);
    return model;
  }
}

export interface EngineOptions {
  readonly runId: string;
  readonly modelId: string;
  readonly modelVersion: string;
  readonly now: () => number;
  readonly inputs?: Partial<ParameterInputs>;
}

export interface EngineCommit {
  readonly frame: ModelFrame;
  readonly commands: readonly EventOutcome[];
  readonly continuousEvents: readonly LocatedEvent<ModelContext, AlgebraicValues>[];
}

type TransactionResult = ModelResult<{ readonly commit: EngineCommit }>;
export type EngineDiagnostic = Pick<IntegrationFailure, 'reason' | 'time' | 'stage' | 'eventId'> & {
  readonly code: string;
  readonly seq?: number;
};

function requireSuccess<T>(result: ModelResult<T>): T {
  if (!result.ok) throw new Error(result.reason || '模型求解失败。');
  return result;
}

function reasonOf(error: unknown): string {
  return (error instanceof Error ? error.message : String(error)) || '模型求解失败。';
}

function vector(values: readonly number[], dimension?: number): readonly number[] {
  if (!Array.isArray(values) || (dimension !== undefined && values.length !== dimension)
    || ![...values].every(Number.isFinite)) {
    throw new Error('模型向量维度不一致或包含非有限值。');
  }
  return Object.freeze([...values]);
}

function discreteState(values: DiscreteState): DiscreteState {
  for (const value of Object.values(values)) {
    if (typeof value !== 'string' && typeof value !== 'boolean' && !Number.isFinite(value)) {
      throw new Error('离散状态必须为有限数值、布尔值或字符串。');
    }
  }
  return Object.freeze({ ...values });
}

function algebraicValues(values: AlgebraicValues): AlgebraicValues {
  const entries = Object.entries(values).map(([key, value]) => {
    if (typeof value === 'number' && Number.isFinite(value)) return [key, value];
    if (value && typeof value === 'object' && Number.isFinite(value.re) && Number.isFinite(value.im)) {
      return [key, Object.freeze({ re: value.re, im: value.im })];
    }
    throw new Error(`代数量 ${key} 无效。`);
  });
  return Object.freeze(Object.fromEntries(entries));
}

function validatedInputs(model: ModelDescriptor, patch: ModelInputs, current?: ModelInputs): ModelInputs {
  const result = validateParameters(patch, {
    edit: current ? 'step' : 'reset', current, level: model.level, syncDemo: model.syncDemo,
  });
  if (!result.ok) throw new Error(result.errors.map(error => `${error.key} ${error.reason}`).join(' '));
  for (const key of Object.keys(result.values)) {
    if (!model.parameters.includes(key as ModelInputKey)) throw new Error(`模型未声明参数 ${key}。`);
  }
  return Object.freeze({ ...current, ...result.values });
}

function initialInputs(model: ModelDescriptor, inputs: ModelInputs): ModelInputs {
  const defaults = parameterDefaults(inputs.machineKind);
  const selected = Object.fromEntries(model.parameters
    .filter(key => defaults[key] !== undefined)
    .map(key => [key, defaults[key]]));
  return validatedInputs(model, { ...selected, ...inputs });
}

function updatedContext(point: ModelPoint, inputs: ModelInputs, update: ModelUpdate): ModelContext {
  return Object.freeze({
    inputs,
    discrete: update.discrete ? discreteState({ ...point.context.discrete, ...update.discrete }) : point.context.discrete,
  });
}

function limitAdapter(limit: NonNullable<ModelDescriptor['limits']>[number]): ContinuousEvent<ModelContext, AlgebraicValues> {
  return {
    id: limit.id,
    direction: limit.direction,
    guard: point => limit.guard(point),
    handle: point => {
      const update = limit.handle(point);
      if (!update.ok) return update;
      return {
        ok: true,
        state: update.state ?? point.state,
        context: updatedContext(point, point.context.inputs, update),
      };
    },
  };
}

/** One engine owns one run and its bounded history. */
export class SimulationEngine {
  private readonly clock: SimulationClock;
  private readonly model: ModelDescriptor;
  private readonly runId: string;
  private readonly initial: ModelInputs;
  private readonly timingError?: string;
  private readonly limits: readonly ContinuousEvent<ModelContext, AlgebraicValues>[];
  private generation = 0;
  private frame: ModelFrame | null = null;
  private diagnostic: EngineDiagnostic | null = null;
  private recorder: SimulationHistory;
  private queue: PlannedEvent[] = [];
  private lastBoundarySeq = -1;
  private busy = false;

  constructor(registry: ModelRegistry, options: EngineOptions) {
    if (!options.runId.trim()) throw new Error('运行 ID 不能为空。');
    this.runId = options.runId;
    this.model = registry.resolve(options.modelId, options.modelVersion);
    this.limits = (this.model.limits ?? []).map(limitAdapter);
    const {
      simulationStep = parameterSchema.simulationStep.defaultValue,
      playbackSpeed = parameterSchema.playbackSpeed.defaultValue,
      ...configuration
    } = options.inputs ?? {};
    this.initial = Object.freeze(configuration);
    const timing = validateParameters({ simulationStep, playbackSpeed });
    if (!timing.ok) this.timingError = timing.errors.map(error => `${error.key} ${error.reason}`).join(' ');
    this.clock = new SimulationClock({
      now: options.now,
      stepMs: timing.ok ? timing.values.simulationStep : undefined,
      playbackSpeed: timing.ok ? timing.values.playbackSpeed : undefined,
    });
    this.recorder = new SimulationHistory(this.identity, this.clock.stepMs);
    this.initialize();
  }

  get identity(): RunIdentity {
    return Object.freeze({ schemaVersion: MODEL_SCHEMA_VERSION, runId: this.runId, generation: this.generation });
  }

  get snapshot() {
    return Object.freeze({
      ...this.identity,
      modelId: this.model.id,
      modelVersion: this.model.version,
      clock: this.clock.snapshot,
      frame: this.frame,
      diagnostic: this.diagnostic,
    });
  }

  get history() {
    return this.recorder.snapshot;
  }

  takeHistoryChanges() {
    return this.recorder.takeChanges();
  }

  play(): ClockCommandResult {
    if (this.busy) return { accepted: false, reason: '事务执行期间不可播放。' };
    const previous = this.clock.snapshot.reasonCode;
    const result = this.clock.play();
    if (!result.accepted) this.recordClockDiagnostic(previous);
    return result;
  }

  pause(): ClockCommandResult {
    return this.clock.pause();
  }

  setHidden(hidden: boolean): ClockCommandResult {
    if (this.busy) return { accepted: false, reason: '事务执行期间不可改变可见性。' };
    return this.clock.setHidden(hidden);
  }

  setPlaybackSpeed(speed: number): ClockCommandResult {
    if (this.busy) return { accepted: false, reason: '事务执行期间不可改变倍率。' };
    const previous = this.clock.snapshot.reasonCode;
    const result = this.clock.setPlaybackSpeed(speed);
    if (!result.accepted) this.recordClockDiagnostic(previous);
    return result;
  }

  reset(): ClockCommandResult {
    if (this.busy) return { accepted: false, reason: '事务执行期间不可复位。' };
    const result = this.clock.reset();
    if (!result.accepted) return result;
    this.generation++;
    this.recorder = new SimulationHistory(this.identity, this.clock.stepMs);
    this.frame = null;
    this.diagnostic = null;
    this.queue = [];
    this.lastBoundarySeq = -1;
    return this.initialize();
  }

  schedule(event: PlannedEvent): { status: 'accepted' } | { status: 'rejected'; reason: string } {
    const { tick, status } = this.clock.snapshot;
    if (this.busy || status === 'faulted' || status === 'loading') {
      return { status: 'rejected', reason: '当前状态不可接收命令。' };
    }
    if (event.schemaVersion !== MODEL_SCHEMA_VERSION || event.runId !== this.runId || event.generation !== this.generation) {
      return { status: 'rejected', reason: '命令版本或运行代际不匹配。' };
    }
    if (!Number.isSafeInteger(event.targetTick) || event.targetTick < tick || !Number.isSafeInteger(event.seq) || event.seq < 0) {
      return { status: 'rejected', reason: '目标 tick 或序号无效。' };
    }
    if ((event.targetTick === tick && event.seq <= this.lastBoundarySeq)
      || this.queue.some(item => item.targetTick === event.targetTick && item.seq === event.seq)) {
      return { status: 'rejected', reason: '重复或已处理的边界命令。' };
    }
    if (!event.patch || typeof event.patch !== 'object' || Array.isArray(event.patch)
      || !Object.keys(event.patch).length || Object.values(event.patch).some(value => typeof value !== 'string' && !Number.isFinite(value))) {
      return { status: 'rejected', reason: '命令须包含有限数值或枚举参数。' };
    }
    this.queue.push(Object.freeze({ ...event, patch: Object.freeze({ ...event.patch }) }));
    this.queue.sort((a, b) => a.targetTick - b.targetTick || a.seq - b.seq);
    return { status: 'accepted' };
  }

  /** Apply pending commands at the current boundary without advancing physical time. */
  applyBoundary(): TransactionResult {
    const { status } = this.clock.snapshot;
    if (this.busy || (status !== 'paused' && status !== 'ready')) {
      return { ok: false, reason: '仅就绪或暂停时可单独提交边界命令。' };
    }
    const result = this.transact();
    if (!result.ok) this.clock.failEvaluation(result.reason);
    return result;
  }

  singleStep() {
    if (this.busy) return { accepted: false as const, reason: '事务执行期间不可单步。', commits: [] };
    const commits: EngineCommit[] = [];
    const result = this.clock.singleStep(interval => this.advance(interval, commits));
    return { ...result, commits: Object.freeze(commits) };
  }

  advanceBatch() {
    const commits: EngineCommit[] = [];
    const previous = this.clock.snapshot.reasonCode;
    const result = this.clock.advanceBatch(interval => this.advance(interval, commits));
    if (result.advancedTicks === 0) this.recordClockDiagnostic(previous);
    return { ...result, commits: Object.freeze(commits) };
  }

  private recordClockDiagnostic(previous: ClockSnapshot['reasonCode']): void {
    const { tick, simulatedTime, reasonCode, reason } = this.clock.snapshot;
    if (reasonCode === previous) return;
    if (reasonCode !== 'clock-invalid' && reasonCode !== 'wall-lag') return;
    this.recorder.recordDiagnostic(tick, Object.freeze({ code: reasonCode, time: simulatedTime, reason }));
  }

  private fail(diagnostic: EngineDiagnostic): void {
    this.diagnostic = Object.freeze(diagnostic);
    this.recorder.recordDiagnostic(this.clock.snapshot.tick, this.diagnostic);
  }

  private initialize(): ClockCommandResult {
    try {
      if (this.timingError) throw new Error(this.timingError);
      const inputs = initialInputs(this.model, this.initial);
      const initial = requireSuccess(this.model.initialize(inputs));
      const context = Object.freeze({ inputs, discrete: discreteState(initial.discrete ?? {}) });
      const point = this.solve(0, vector(initial.state), context);
      this.frame = this.observe(0, point);
      this.recorder.sample(this.frame);
      return this.clock.completeInitialization();
    } catch (error) {
      const reason = reasonOf(error);
      this.fail({ code: 'initialization-failed', time: 0, reason });
      this.clock.failInitialization(reason);
      return { accepted: false, reason };
    }
  }

  private evaluate = (time: number, state: readonly number[], context: ModelContext) => {
    const evaluated = requireSuccess(this.model.evaluate(time, state, context));
    return {
      ok: true as const,
      derivatives: vector(evaluated.derivatives, state.length),
      algebraic: algebraicValues(evaluated.algebraic),
    };
  };

  private solve(time: number, state: readonly number[], context: ModelContext): ModelPoint {
    const { derivatives, algebraic } = this.evaluate(time, state, context);
    return Object.freeze({ time, state, context, derivatives, algebraic });
  }

  private observe(tick: number, point: ModelPoint): ModelFrame {
    const { data } = requireSuccess(this.model.observe(point, tick));
    const result = validateParameters(data, {
      edit: 'readonly', current: point.context.inputs, level: this.model.level, syncDemo: this.model.syncDemo,
    });
    if (!result.ok) throw new Error(result.errors.map(error => `${error.key} ${error.reason}`).join(' '));
    if (Object.keys(result.values).length !== this.model.channels.length
      || this.model.channels.some(key => !Object.hasOwn(result.values, key))) {
      throw new Error('模型读数与声明通道不一致。');
    }
    if ((data.tick !== undefined && data.tick !== tick)
      || (data.simulatedTime !== undefined && data.simulatedTime !== point.time)) {
      throw new Error('模型读数与时钟边界不一致。');
    }
    return Object.freeze({ tick, point, data: result.values });
  }

  private command(event: PlannedEvent, before: ModelFrame): EventOutcome {
    let inputs: ModelInputs;
    try {
      inputs = validatedInputs(this.model, event.patch, before.point.context.inputs);
    } catch (error) {
      return Object.freeze({ status: 'rejected', event, reason: reasonOf(error) });
    }
    const update = this.model.handleEvent(event, before.point, inputs);
    if (!update.ok) return Object.freeze({ status: 'rejected', event, reason: update.reason || '命令条件未满足。' });
    const context = updatedContext(before.point, inputs, update);
    const state = update.state === undefined ? before.point.state : vector(update.state, before.point.state.length);
    const after = this.observe(before.tick, this.solve(before.point.time, state, context));
    return Object.freeze({ status: 'applied', event, appliedTick: before.tick, before, after });
  }

  private advance(interval: TickInterval, commits: EngineCommit[]) {
    const result = this.transact(interval);
    if (result.ok) commits.push(result.commit);
    return result;
  }

  private transact(interval?: TickInterval): TransactionResult {
    if (!this.frame || this.busy) return { ok: false, reason: '当前模型不可执行事务。' };
    this.busy = true;
    let candidate = this.frame;
    const commands: EventOutcome[] = [];
    let continuousEvents: EngineCommit['continuousEvents'] = [];
    let activeEvent: PlannedEvent | undefined;
    try {
      for (const event of this.queue) {
        if (event.targetTick !== candidate.tick) break;
        activeEvent = event;
        const outcome = this.command(event, candidate);
        commands.push(outcome);
        if (outcome.status === 'applied') candidate = outcome.after;
      }
      activeEvent = undefined;
      if (interval) {
        const result = integrateStep({
          startTime: interval.simulatedTime,
          endTime: interval.nextSimulatedTime,
          state: candidate.point.state,
          context: candidate.point.context,
          evaluate: this.evaluate,
          events: this.limits,
        });
        if (!result.ok) {
          this.fail(result);
          return result;
        }
        candidate = this.observe(interval.nextTick, result.point);
        continuousEvents = result.events;
      }
      const commit = Object.freeze({
        frame: candidate, commands: Object.freeze(commands), continuousEvents: Object.freeze(continuousEvents),
      });
      this.frame = candidate;
      this.queue.splice(0, commands.length);
      this.lastBoundarySeq = interval ? -1 : commands.at(-1)?.event.seq ?? this.lastBoundarySeq;
      this.recorder.record(commit);
      return { ok: true, commit };
    } catch (error) {
      const reason = reasonOf(error);
      this.fail({
        code: 'evaluation-failed', time: activeEvent ? candidate.point.time : interval?.nextSimulatedTime ?? candidate.point.time,
        reason, ...(activeEvent && { seq: activeEvent.seq }),
      });
      return { ok: false, reason };
    } finally {
      this.busy = false;
    }
  }
}
