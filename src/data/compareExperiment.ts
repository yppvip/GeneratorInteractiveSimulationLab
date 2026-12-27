import type { ModelFrame, ReadingKey } from '../sim/contracts/model';
import { defaultBaseParameters, parameterSchema } from '../sim/contracts/parameters';
import { createPerUnitBase, fromPerUnit } from '../sim/math/perUnit';
import type { ExperimentRecord } from './experimentRecord';

export function comparisonChannels(a: ExperimentRecord, b: ExperimentRecord) {
  const keys = Object.keys(a.final.data) as ReadingKey[];
  return keys.filter(key => {
    if (typeof a.final.data[key] !== 'number' || typeof b.final.data[key] !== 'number') return false;
    if (a.units[key] !== parameterSchema[key].unit || b.units[key] !== a.units[key]) {
      throw new Error('记录单位不一致，请核对 ' + parameterSchema[key].label + '。');
    }
    return true;
  });
}

function series(record: ExperimentRecord, key: ReadingKey) {
  const base = createPerUnitBase({ ...defaultBaseParameters, ...record.inputs });
  const factor = key === 'rotorSpeedPu' ? base.ratedSpeedRpm
    : key === 'voltageMeasured' ? base.lineVoltageBase : 1;
  const unit = key === 'rotorSpeedPu' ? 'rpm' : key === 'voltageMeasured' ? 'V' : record.units[key];
  const rows = new Map<number, { tick: number; value: number | null }>();
  const add = (frame: ModelFrame) => {
    const value = frame.data[key];
    rows.set(frame.tick * record.stepMs, { tick: frame.tick, value: typeof value === 'number' ? fromPerUnit(value, factor) : null });
  };
  record.samples.forEach(add);
  add(record.final);
  return { rows, unit };
}

/** Integer milliseconds avoid roundoff at common sampling boundaries. Never interpolate a jump. */
export function alignExperiments(a: ExperimentRecord, b: ExperimentRecord, key: ReadingKey, startMs = 0, endMs = Infinity) {
  if (!comparisonChannels(a, b).includes(key)) throw new Error('两条记录没有可比较的该项读数。');
  const left = series(a, key);
  const right = series(b, key);
  const rows = [];
  for (const [ms, first] of left.rows) {
    const second = right.rows.get(ms);
    if (!second || ms < startMs || ms > endMs) continue;
    const delta = first.value === null || second.value === null ? null : second.value - first.value;
    rows.push({ ms, a: first, b: second, delta });
  }
  return { rows, unit: left.unit };
}
