import { useEffect, useState } from 'react';
import type { useSimulation } from '../application/useSimulation';
import { captureExperiment, replayScene, type ExperimentRecord } from '../data/experimentRecord';
import { experimentStore, type ExperimentIndex } from '../data/experimentStore';
import { guides } from '../presets/experiments';
import './experiments.css';

type Simulation = ReturnType<typeof useSimulation>;

function downloadBackup(record: ExperimentRecord) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(record)], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'gis-lab-' + record.id + '.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function Records({ simulation, presetId }: { simulation: Simulation; presetId: string }) {
  const [entries, setEntries] = useState<ExperimentIndex[]>([]);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const { bridge, current, initial, history, status, scene } = simulation;
  const disabled = busy || status === 'running' || status === 'loading';
  useEffect(() => {
    let active = true;
    void experimentStore.list(presetId).then(result => {
      if (!active) return;
      setEntries(result.entries);
      if (result.unavailable) setMessage('本地数据库不可用，记录仅在本次页面中保留。');
    });
    return () => { active = false; };
  }, [presetId]);

  async function save() {
    if (!current || !initial) return;
    setBusy(true);
    try {
      const record = captureExperiment(presetId, current, initial, history);
      const result = await experimentStore.save(record);
      setEntries((await experimentStore.list(presetId)).entries);
      setMessage(result.memoryOnly
        ? (result.quota ? '存储空间不足' : '本地保存失败') + '，已保留内存副本。刷新前请下载 JSON。'
        : '已保存至本地浏览器。');
    } catch {
      setMessage('无法生成记录，请检查当前快照。');
    } finally {
      setBusy(false);
    }
  }

  async function restore(id: string) {
    setBusy(true);
    setMessage('正在重放并核对实验记录。');
    try {
      const record = await experimentStore.read(id);
      const target = replayScene(record, scene, presetId);
      if (bridge.getSnapshot().current !== current) throw new Error('当前实验已变化，请重新选择记录。');
      await bridge.restore(target);
      setMessage('已恢复至 tick ' + record.final.tick + '，可以继续单步或播放。');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '读取实验记录失败。');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label="本工况记录">
      <h3>本工况记录</h3>
      <button disabled={disabled || !initial || !current?.frame} onClick={save}>保存实验</button>
      <p>{status === 'running' ? '暂停后可保存或恢复。' : '恢复将替换当前实验。记录按浏览器和访问地址保存。'}</p>
      {message && <p role="status">{message}</p>}
      <ul className="experiment-index">
        {entries.map(entry => (
          <li key={entry.id}>
            <div>
              <time dateTime={new Date(entry.createdAt).toISOString()}>{new Date(entry.createdAt).toLocaleString('zh-CN')}</time>
              <p>{entry.stepMs} ms · tick {entry.tick} · {entry.eventCount} 条事件
                {entry.memoryOnly && ' · 仅内存'}{entry.quality === 'truncated' && ' · 历史截断'}
                {entry.quality === 'faulted' && ' · 实验故障'}</p>
            </div>
            <button disabled={disabled || entry.quality !== 'complete'} onClick={() => restore(entry.id)}>恢复</button>
            {entry.memoryOnly && <button onClick={async () => downloadBackup(await experimentStore.read(entry.id))}>
              下载 JSON
            </button>}
          </li>
        ))}
      </ul>
    </section>
  );
}

export function ExperimentGuide({ simulation, presetId }: { simulation: Simulation; presetId: string }) {
  const [open, setOpen] = useState(false);
  const guide = guides[presetId];
  if (!guide) return null;
  return (
    <details className="experiment-guide control-panel" onToggle={event => setOpen(event.currentTarget.open)}>
      <summary>实验引导与记录</summary>
      {open && <div className="experiment-columns">
        <section aria-label="实验步骤">
          <h3>{guide.goal}</h3>
          <p><strong>预测</strong> {guide.prediction}</p>
          <button disabled={simulation.status === 'running' || simulation.status === 'loading'}
            onClick={() => simulation.bridge.connect({ ...guide.scene, trackHistory: true })}>应用预设并复位</button>
          <p><strong>操作</strong> {guide.action}</p>
          <p><strong>测量</strong> {guide.measurement}</p>
          <details>
            <summary>查看解释</summary>
            <p>{guide.explanation}</p>
          </details>
        </section>
        <Records simulation={simulation} presetId={presetId} />
      </div>}
    </details>
  );
}
