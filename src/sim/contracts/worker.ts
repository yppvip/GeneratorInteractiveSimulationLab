import type { SimulationStatus } from './lifecycle';
import type { ModelFrame, ModelInputs, RunIdentity } from './model';
import type { ParameterInputs } from './parameters';
import type { HistoryRows, HistoryEvent } from '../core/history';

export interface ReplayPlan {
  readonly samples?: readonly ModelFrame[];
  readonly initial: ModelFrame;
  readonly final: ModelFrame;
  readonly events: readonly HistoryEvent[];
}

export interface SimulationScene {
  readonly replay?: ReplayPlan;
  readonly trackHistory?: boolean;
  readonly modelId: string;
  readonly modelVersion: string;
  readonly inputs?: Partial<ParameterInputs>;
}

export type SimulationAction =
  | { readonly type: 'play' | 'pause' | 'reset' }
  | { readonly type: 'step'; readonly ticks?: number }
  | { readonly type: 'speed'; readonly speed: number }
  | { readonly type: 'visibility'; readonly hidden: boolean }
  | { readonly type: 'schedule'; readonly patch: ModelInputs; readonly targetTick?: number };

export type WorkerCommand = RunIdentity & { readonly seq: number } & (
  | { readonly type: 'init'; readonly hidden: boolean; readonly scene?: SimulationScene }
  | SimulationAction
);

type Reply = { readonly status: 'accepted' } | { readonly status: 'rejected'; readonly reason: string };

export type EventReply = { readonly kind: 'event'; readonly seq: number; readonly targetTick: number } & (
  | Reply
  | { readonly status: 'applied'; readonly appliedTick: number }
);

export type CommandReply = EventReply | ({ readonly kind: 'control'; readonly seq: number } & Reply);

/** Publication seq is independent of the command seq echoed in replies. */
export interface WorkerSnapshot extends RunIdentity {
  readonly initial?: ModelFrame;
  readonly historyChanges?: HistoryRows;
  readonly seq: number;
  readonly modelId: string;
  readonly modelVersion: string;
  readonly clock: {
    readonly tick: number;
    readonly simulatedTime: number;
    readonly stepMs: number;
    readonly playbackSpeed: number;
    readonly hidden: boolean;
    readonly status: SimulationStatus;
    readonly reasonCode: string | null;
    readonly reason: string | null;
  };
  readonly frame: ModelFrame | null;
  readonly diagnostic: { readonly code: string; readonly reason: string; readonly time?: number } | null;
  readonly replies: readonly CommandReply[];
}
