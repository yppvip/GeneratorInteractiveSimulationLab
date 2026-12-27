import { useEffect, useState } from 'react';
import { SimBridge } from '../application/simBridge';
import { alignExperiments, comparisonChannels } from '../data/compareExperiment';
import type { ExperimentRecord } from '../data/experimentRecord';
import { experimentStore, type ExperimentIndex } from '../data/experimentStore';
import { downloadExperiment, MAX_RECORD_BYTES, parseExperiment } from '../data/exportExperiment';
import { guides } from '../presets/experiments';
import type { ReadingKey } from '../sim/contracts/model';
import { parameterSchema } from '../sim/contracts/parameters';
import type { HistoryEvent } from '../sim/core/history';
import './record-compare.css';

function eventLabel(row: HistoryEvent) {
  if (row.kind === 'continuous') return row.event.id;
  if (row.kind === 'diagnostic') return row.diagnostic.reason;
  const { event, status } = row.outcome;
  const names = Object.keys(event.patch).map(key => parameterSchema[key as keyof typeof parameterSchema]?.label ?? key);
  return 'seq ' + event.seq + ' · ' + names.join('、') + (status === 'applied' ? ' · 已应用' : ' · 已拒绝');
}

function eventTime(row: HistoryEvent, stepMs: number) {
  if (row.kind === 'continuous') return row.event.time;
  if (row.kind === 'diagnostic' && row.diagnostic.time !== undefined) return row.diagnostic.time;
  return row.tick * stepMs / 1000;
}

function RecordPicker({ side, entries, record, select, busy }: {
  side: 'A' | 'B'; entries: ExperimentIndex[]; record?: ExperimentRecord;
  select: (id: string) => void; busy: boolean;
}) {
  return (
    <section className="control-panel record-picker" aria-label={'记录 ' + side}>
      <label>记录 {side}
        <select disabled={busy} value={record?.id ?? ''} onChange={event => select(event.target.value)}>
          <option value="">选择记录</option>
          {entries.map(entry => (
            <option key={entry.id} value={entry.id}>
              {entry.presetId} · {new Date(entry.createdAt).toLocaleString('zh-CN')} · tick {entry.tick}
              {entry.memoryOnly ? ' · 仅内存' : ''}{entry.quality === 'truncated' ? ' · 截断' : ''}
              {entry.quality === 'faulted' ? ' · 故障' : ''}
            </option>
          ))}
        </select>
      </label>
      {record && <>
        <p>{guides[record.presetId]?.goal} · {record.stepMs} ms · {record.events.length} 条事件</p>
        <div className="record-actions">
          <button onClick={() => downloadExperiment(record, 'csv')}>导出 CSV</button>
          <button onClick={() => downloadExperiment(record, 'json')}>导出 JSON</button>
        </div>
      </>}
    </section>
  );
}

const format = (value: number | null) => value === null ? '—' : value.toFixed(6);

function Comparison({ a, b }: { a: ExperimentRecord; b: ExperimentRecord }) {
  const [metric, setMetric] = useState<ReadingKey>('machineFrequency');
  const [start, setStart] = useState(0);
  const endMs = Math.min(a.final.tick * a.stepMs, b.final.tick * b.stepMs);
  const [end, setEnd] = useState(endMs / 1000);
  let channels: ReadingKey[];
  try {
    channels = comparisonChannels(a, b);
  } catch (error) {
    return <p role="alert">{(error as Error).message}</p>;
  }
  if (!channels.length) return <p role="status">两条记录没有共同的数值通道。</p>;
  const key = channels.includes(metric) ? metric : channels[0];
  const valid = start >= 0 && start <= end && end <= endMs / 1000;
  const { rows, unit } = alignExperiments(a, b, key, Math.round(start * 1000), Math.round(end * 1000));
  const events = [a, b].flatMap((record, i) => record.events.map((row, index) => ({
    row, time: eventTime(row, record.stepMs), side: i ? 'B' : 'A', index,
  }))).filter(event => event.time >= start && event.time <= end).sort((left, right) => left.time - right.time);
  return (
    <section aria-label="时间对齐">
      <h2>时间对齐</h2>
      <div className="record-controls">
        <label>比较量
          <select value={key} onChange={event => setMetric(event.target.value as ReadingKey)}>
            {channels.map(name => <option key={name} value={name}>{parameterSchema[name].label}</option>)}
          </select>
        </label>
        <label>开始时间 (s)
          <input type="number" min={0} max={end} step="0.001" value={start} onChange={event => setStart(Number(event.target.value))} />
        </label>
        <label>结束时间 (s)
          <input type="number" min={start} max={endMs / 1000} step="0.001" value={end} onChange={event => setEnd(Number(event.target.value))} />
        </label>
      </div>
      {!valid ? <p role="alert">请选择 0 至 {endMs / 1000} s 内的有效时间窗。</p> : <>
        <p>共同采样点 {rows.length} 个 · 差值为 B − A</p>
        <div className="record-table" tabIndex={0} role="region" aria-label="对齐数据">
          <table aria-label="对齐读数">
            <thead><tr><th>时间 (s)</th><th>A tick</th><th>A ({unit})</th><th>B tick</th><th>B ({unit})</th><th>差值 ({unit})</th></tr></thead>
            <tbody>{rows.map(({ ms, a, b, delta }) => (
              <tr key={ms}><td>{(ms / 1000).toFixed(3)}</td><td>{a.tick}</td><td>{format(a.value)}</td>
                <td>{b.tick}</td><td>{format(b.value)}</td><td>{format(delta)}</td></tr>
            ))}</tbody>
          </table>
        </div>
        {events.length > 0 && <details>
          <summary>窗口内事件（{events.length}）</summary>
          <ol>{events.map(({ side, time, row, index }) => (
            <li key={side + index}>{time.toFixed(6)} s · {side} · tick {row.tick} · {eventLabel(row)}</li>
          ))}</ol>
        </details>}
      </>}
    </section>
  );
}

export function RecordCompare() {
  const [entries, setEntries] = useState<ExperimentIndex[]>([]);
  const [a, setA] = useState<ExperimentRecord>();
  const [b, setB] = useState<ExperimentRecord>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [bridge] = useState(() => new SimBridge());
  useEffect(() => {
    let active = true;
    void experimentStore.list().then(result => {
      if (!active) return;
      setEntries(result.entries);
      if (result.unavailable) setMessage('本地数据库不可用，仅显示内存记录。');
    });
    return () => { active = false; bridge.disconnect(); };
  }, [bridge]);

  async function select(id: string, side: 'A' | 'B') {
    setBusy(true);
    setMessage('');
    try {
      const record = id ? await experimentStore.read(id) : undefined;
      if (side === 'A') setA(record);
      else setB(record);
    } catch {
      setMessage('记录读取失败。');
    } finally {
      setBusy(false);
    }
  }

  async function importFile(file: File) {
    setBusy(true);
    setMessage('正在校验并重放记录。');
    try {
      if (file.size > MAX_RECORD_BYTES) throw new Error('实验记录超过 32 MiB。');
      const { record, target } = parseExperiment(await file.text());
      await bridge.restore(target);
      const copy = { ...record, id: crypto.randomUUID() };
      const result = await experimentStore.save(copy);
      setEntries((await experimentStore.list()).entries);
      if (a) setB(copy);
      else setA(copy);
      setMessage('重放核验通过，已导入至 tick ' + copy.final.tick +
        (result.memoryOnly ? '。仅保留在内存，刷新前请导出 JSON。' : '。'));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '实验记录导入失败。');
    } finally {
      bridge.disconnect();
      setBusy(false);
    }
  }

  return (
    <section className="workspace record-compare">
      <h1 id="records-title" tabIndex={-1}>实验记录</h1>
      <label className="record-import">导入 JSON 并重放（最多 32 MiB）
        <input type="file" accept=".json,application/json" disabled={busy} onChange={event => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) void importFile(file);
        }} />
      </label>
      {message && <p role="status">{message}</p>}
      {!entries.length && <p>在实验工具栏展开「实验引导与记录」保存实验，或导入 JSON 文件。</p>}
      <div className="record-pair">
        <RecordPicker side="A" entries={entries} record={a} busy={busy} select={id => select(id, 'A')} />
        <RecordPicker side="B" entries={entries} record={b} busy={busy} select={id => select(id, 'B')} />
      </div>
      {a && b && <Comparison key={a.id + ':' + b.id} a={a} b={b} />}
    </section>
  );
}
