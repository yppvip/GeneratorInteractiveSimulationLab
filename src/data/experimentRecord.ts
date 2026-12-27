import type { ModelFrame } from '../sim/contracts/model';
import { parameterSchema, type ParameterInputs, type ParameterKey } from '../sim/contracts/parameters';
import type { ReplayPlan, SimulationScene, WorkerSnapshot } from '../sim/contracts/worker';
import { EVENT_CAPACITY, HISTORY_HZ, SAMPLE_CAPACITY, type HistoryRows } from '../sim/core/history';

export const RECORD_VERSION = 1;

export interface ExperimentRecord extends ReplayPlan {
  readonly schemaVersion: typeof RECORD_VERSION;
  readonly id: string;
  readonly createdAt: number;
  readonly presetId: string;
  readonly modelId: string;
  readonly modelVersion: string;
  readonly inputs: Partial<ParameterInputs>;
  readonly topology: string;
  readonly units: Record<string, string>;
  readonly limits: Record<string, { min?: number; max?: number }>;
  readonly stepMs: number;
  readonly sampleHz: number;
  readonly samples: HistoryRows['samples'];
  readonly samplesTruncated: boolean;
  readonly eventsTruncated: boolean;
  readonly quality: 'complete' | 'truncated' | 'faulted';
}

export function captureExperiment(presetId: string, snapshot: WorkerSnapshot, initial: ModelFrame, history: HistoryRows) {
  const { modelId, modelVersion, frame, clock } = snapshot;
  if (!frame || initial.tick !== 0 || frame.tick !== clock.tick || !history.samples.length) {
    throw new Error('实验快照尚未就绪。');
  }
  const inputs = { ...initial.point.context.inputs, simulationStep: clock.stepMs };
  const keys = [...Object.keys(inputs), ...Object.keys(frame.data)] as ParameterKey[];
  const units: ExperimentRecord['units'] = {};
  const limits: ExperimentRecord['limits'] = {};
  for (const key of keys) {
    const definition = parameterSchema[key];
    units[key] = definition.unit;
    if ('min' in definition) limits[key] = { min: definition.min, max: definition.max };
  }
  const samplesTruncated = !!history.samplesTruncated;
  const eventsTruncated = !!history.eventsTruncated;
  const quality = clock.status === 'faulted' ? 'faulted' : samplesTruncated || eventsTruncated ? 'truncated' : 'complete';
  return {
    schemaVersion: RECORD_VERSION, id: crypto.randomUUID(), createdAt: Date.now(), presetId, modelId, modelVersion,
    inputs, topology: inputs.connectionMode ?? modelId, units, limits, stepMs: clock.stepMs, sampleHz: HISTORY_HZ,
    initial, final: frame, samples: history.samples, events: history.events, samplesTruncated, eventsTruncated, quality,
  } satisfies ExperimentRecord;
}

export function replayScene(record: ExperimentRecord, scene: SimulationScene, presetId: string) {
  if (record.schemaVersion !== RECORD_VERSION || record.modelId !== scene.modelId ||
    record.modelVersion !== scene.modelVersion || record.presetId !== presetId) {
    throw new Error('实验记录版本或工况不兼容。');
  }
  if (record.quality !== 'complete' || record.samplesTruncated || record.eventsTruncated) {
    throw new Error('记录已截断或实验故障，无法完整恢复。');
  }
  const { inputs, initial, final, events, samples, stepMs, sampleHz } = record;
  if ((stepMs !== 1 && stepMs !== 2) || inputs?.simulationStep !== stepMs || sampleHz !== HISTORY_HZ ||
    !initial || initial.tick !== 0 || !final || !Array.isArray(events) || events.length > EVENT_CAPACITY ||
    !Array.isArray(samples) || !samples.length || samples.length > SAMPLE_CAPACITY || samples[0]?.tick !== 0 ||
    samples.length !== 1 + Math.floor(final.tick * stepMs * sampleHz / 1000)) {
    throw new Error('实验记录的步长、采样或事件不完整。');
  }
  return {
    modelId: scene.modelId, modelVersion: scene.modelVersion, inputs, trackHistory: true,
    replay: { initial, final, events, samples },
  };
}
