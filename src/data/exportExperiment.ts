import { guides } from '../presets/experiments';
import { MODEL_SCHEMA_VERSION, type ModelFrame, type ReadingKey } from '../sim/contracts/model';
import { parameterSchema, validateParameters, type ParameterKey } from '../sim/contracts/parameters';
import type { HistoryEvent } from '../sim/core/history';
import { replayScene, type ExperimentRecord } from './experimentRecord';

export const MAX_RECORD_BYTES = 32 * 1024 * 1024;

export function csvCell(value: unknown): string {
  if (value == null) return '';
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  const safe = /^[=+\-@]/.test(text.trimStart()) || text.charCodeAt(0) < 32 ? "'" + text : text;
  return '"' + safe.replaceAll('"', '""') + '"';
}

export function exportCSV(record: ExperimentRecord) {
  const keys = Object.keys(record.final.data) as ReadingKey[];
  const lines: string[] = [];
  const write = (cells: unknown[]) => lines.push(cells.map(csvCell).join(','));
  write(['schemaVersion', 'id', 'presetId', 'modelId', 'modelVersion', 'quality', 'stepMs [ms]', 'sampleHz [Hz]',
    'kind', 'tick', 'time [s]', 'seq', 'appliedTick', 'event', 'initialInputs', 'inputUnits',
    ...keys.map(key => key + ' [' + record.units[key] + ']')]);
  const info = [record.schemaVersion, record.id, record.presetId, record.modelId, record.modelVersion,
    record.quality, record.stepMs, record.sampleHz];
  const frame = (kind: string, row: ModelFrame) => write([
    ...info, kind, row.tick, row.point.time, null, null, null, kind === 'initial' ? record.inputs : null,
    kind === 'initial' ? record.units : null, ...keys.map(key => row.data[key]),
  ]);
  frame('initial', record.initial);
  record.samples.forEach(row => frame('sample', row));
  frame('final', record.final);
  for (const row of record.events) {
    const command = row.kind === 'command' ? row.outcome : null;
    const time = row.kind === 'continuous' ? row.event.time
      : row.kind === 'diagnostic' && row.diagnostic.time !== undefined ? row.diagnostic.time : row.tick * record.stepMs / 1000;
    const event = row.kind === 'command' ? row.outcome.event.patch
      : row.kind === 'continuous' ? row.event.id : row.diagnostic.reason;
    const readings = command?.status === 'applied' ? command.after.data : undefined;
    write([...info, command?.status ?? row.kind, row.tick, time, command?.event.seq,
      command?.status === 'applied' ? command.appliedTick : null, event, null, null, ...keys.map(key => readings?.[key])]);
  }
  return '\ufeff' + lines.join('\r\n') + '\r\n';
}

export function exportJSON(record: ExperimentRecord) {
  return JSON.stringify(record);
}

function checkFrame(row: ModelFrame, tick: number, stepMs: number, keys: string[]) {
  if (row?.tick !== tick || !Number.isSafeInteger(tick) || tick < 0 ||
    row.point?.time !== tick * (stepMs / 1000) || !row.data || Object.keys(row.data).length !== keys.length ||
    !keys.every(key => Object.hasOwn(row.data, key)) || !validateParameters(row.data, {
      edit: 'readonly', current: row.point.context.inputs,
    }).ok) throw new Error('实验帧的时间或读数无效。');
}

function checkEvent(row: HistoryEvent, record: ExperimentRecord) {
  if (!Number.isSafeInteger(row?.tick) || row.tick < 0 || row.tick > record.final.tick) {
    throw new Error('事件 tick 超出记录范围。');
  }
  if (row.kind === 'command') {
    const { event, status } = row.outcome;
    if (event.schemaVersion !== MODEL_SCHEMA_VERSION || typeof event.runId !== 'string' || !event.runId ||
      !Number.isSafeInteger(event.generation) || event.generation < 0 ||
      event.targetTick !== row.tick || !Number.isSafeInteger(event.seq) || event.seq < 0 ||
      event.seq >= Number.MAX_SAFE_INTEGER - 1 || !event.patch || !Object.keys(event.patch).length ||
      !Object.keys(event.patch).every(key => Object.hasOwn(parameterSchema, key)) ||
      (status !== 'applied' && status !== 'rejected') ||
      (status === 'applied' && row.outcome.appliedTick !== row.tick)) throw new Error('命令事件格式无效。');
  } else if (row.kind === 'continuous') {
    if (!Number.isFinite(row.event.offsetSeconds) || row.event.offsetSeconds < 0 ||
      row.event.offsetSeconds > record.stepMs / 1000 + 1e-12) throw new Error('连续事件偏移无效。');
  } else if (row.kind !== 'diagnostic' || typeof row.diagnostic?.reason !== 'string') {
    throw new Error('未知事件类型。');
  }
}

/** Validate the envelope before passing a candidate to the model-owning Worker for exact replay. */
export function parseExperiment(text: string) {
  if (text.length > MAX_RECORD_BYTES || new TextEncoder().encode(text).length > MAX_RECORD_BYTES) {
    throw new Error('实验记录超过 32 MiB。');
  }
  let record: ExperimentRecord;
  try {
    record = JSON.parse(text, (key, value: unknown) => {
      if (key === '__proto__' || key === 'constructor' || key === 'prototype' ||
        (typeof value === 'number' && !Number.isFinite(value))) throw new Error();
      return value;
    }) as ExperimentRecord;
  } catch {
    throw new Error('实验 JSON 格式无效。');
  }
  if (!record || typeof record.presetId !== 'string' || !Object.hasOwn(guides, record.presetId) ||
    typeof record.id !== 'string' || !record.id || !Number.isSafeInteger(record.createdAt) ||
    !Number.isFinite(new Date(record.createdAt).getTime())) throw new Error('未知实验工况或记录标识无效。');
  const { scene } = guides[record.presetId];
  const target = replayScene(record, scene, record.presetId);
  if (!validateParameters(record.inputs, { edit: 'reset' }).ok ||
    record.topology !== (record.inputs.connectionMode ?? record.modelId)) throw new Error('实验输入或拓扑无效。');
  if (!record.initial.data || typeof record.initial.data !== 'object') throw new Error('初始读数缺失。');
  const channels = Object.keys(record.initial.data);
  const keys = [...Object.keys(record.inputs), ...channels] as ParameterKey[];
  if (!record.units || !record.limits || !keys.every(key => Object.hasOwn(parameterSchema, key) &&
    record.units[key] === parameterSchema[key].unit)) throw new Error('实验记录单位不匹配。');
  for (const key of keys) {
    const definition = parameterSchema[key];
    const limits = record.limits[key];
    if ('min' in definition && (!limits || limits.min !== definition.min || limits.max !== definition.max)) {
      throw new Error('实验参数边界不匹配。');
    }
  }
  checkFrame(record.initial, 0, record.stepMs, channels);
  checkFrame(record.final, record.final.tick, record.stepMs, channels);
  record.samples.forEach((row, index) => checkFrame(row, index * 1000 / record.sampleHz / record.stepMs, record.stepMs, channels));
  record.events.forEach(event => checkEvent(event, record));
  return { record, target };
}

export function downloadExperiment(record: ExperimentRecord, format: 'json' | 'csv') {
  const json = format === 'json';
  const content = json ? exportJSON(record) : exportCSV(record);
  const url = URL.createObjectURL(new Blob([content], { type: json ? 'application/json' : 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'gis-lab-' + record.id + '.' + format;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
