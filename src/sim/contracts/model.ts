import type { Complex } from '../math/complex';
import type { InputKey, ParameterInputs, ParameterKey, ParameterPatch, ValidationOptions } from './parameters';

export const MODEL_SCHEMA_VERSION = 1;
export type ModelResult<T> = ({ readonly ok: true } & T) | { readonly ok: false; readonly reason: string };
export type ModelInputKey = Exclude<InputKey, 'simulationStep' | 'playbackSpeed'>;
export type ModelInputs = Readonly<Partial<Pick<ParameterInputs, ModelInputKey>>>;
export type ReadingKey = Exclude<ParameterKey, InputKey>;
export type ModelReadings = Readonly<Pick<ParameterPatch, ReadingKey>>;
export type DiscreteState = Readonly<Record<string, number | boolean | string>>;
export type AlgebraicValues = Readonly<Record<string, number | Complex>>;

export interface ModelContext {
  /** connectionMode is the canonical topology input. Discrete switches belong to the model. */
  readonly inputs: ModelInputs;
  readonly discrete: DiscreteState;
}

export interface ModelPoint {
  readonly time: number;
  readonly state: readonly number[];
  readonly context: ModelContext;
  readonly algebraic: AlgebraicValues;
  readonly derivatives: readonly number[];
}

export interface RunIdentity {
  readonly schemaVersion: typeof MODEL_SCHEMA_VERSION;
  readonly runId: string;
  readonly generation: number;
}

export interface PlannedEvent extends RunIdentity {
  readonly targetTick: number;
  readonly seq: number;
  readonly patch: ModelInputs;
}

export interface ModelUpdate {
  readonly state?: readonly number[];
  readonly discrete?: DiscreteState;
}

export interface ModelLimit {
  readonly id: string;
  readonly direction: 'rising' | 'falling' | 'either';
  guard(point: ModelPoint): number;
  handle(point: ModelPoint): ModelResult<ModelUpdate>;
}

/** Callbacks are synchronous and pure. Only the engine commits a successful candidate. */
export interface ModelDescriptor {
  readonly id: string;
  readonly version: string;
  readonly capabilities: readonly string[];
  readonly parameters: readonly ModelInputKey[];
  readonly channels: readonly ReadingKey[];
  readonly level: NonNullable<ValidationOptions['level']>;
  readonly syncDemo?: boolean;
  readonly limits?: readonly ModelLimit[];
  initialize(inputs: ModelInputs): ModelResult<{ readonly state: readonly number[]; readonly discrete?: DiscreteState }>;
  /** Check model domains and algebraic residuals at the supplied state, including every RK stage. */
  evaluate(time: number, state: readonly number[], context: ModelContext): ModelResult<{
    readonly derivatives: readonly number[];
    readonly algebraic: AlgebraicValues;
  }>;
  /** A rejection leaves the checkpoint intact. Only explicitly returned states may jump. */
  handleEvent(event: PlannedEvent, checkpoint: ModelPoint, proposedInputs: ModelInputs): ModelResult<ModelUpdate>;
  observe(point: ModelPoint, tick: number): ModelResult<{ readonly data: ModelReadings }>;
}

export interface ModelFrame {
  readonly tick: number;
  readonly point: ModelPoint;
  readonly data: ModelReadings;
}

export type EventOutcome =
  | { readonly status: 'rejected'; readonly event: PlannedEvent; readonly reason: string }
  | {
      readonly status: 'applied';
      readonly event: PlannedEvent;
      readonly appliedTick: number;
      readonly before: ModelFrame;
      readonly after: ModelFrame;
    };
