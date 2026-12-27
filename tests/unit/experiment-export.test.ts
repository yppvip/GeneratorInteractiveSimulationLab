import { describe, expect, it } from 'vitest';
import { alignExperiments, comparisonChannels } from '../../src/data/compareExperiment';
import { captureExperiment, type ExperimentRecord } from '../../src/data/experimentRecord';
import { csvCell, exportCSV, exportJSON, MAX_RECORD_BYTES, parseExperiment } from '../../src/data/exportExperiment';
import { hydroWorkbench } from '../../src/models/hydro/workbench';
import { ModelRegistry, SimulationEngine } from '../../src/sim/core/engine';
import { replay } from '../../src/sim/core/replay';

const registry = new ModelRegistry();
registry.register(hydroWorkbench);

function record(stepMs: 1 | 2, ticks: number, gateCommand = 0.35) {
  const engine = new SimulationEngine(registry, {
    runId: 'source', modelId: hydroWorkbench.id, modelVersion: hydroWorkbench.version,
    inputs: { simulationStep: stepMs }, now: () => 0,
  });
  const initial = engine.snapshot.frame!;
  engine.schedule({ ...engine.identity, targetTick: 0, seq: 1, patch: { gateCommand } });
  engine.schedule({ ...engine.identity, targetTick: 0, seq: 2, patch: { gateCommand: -1 } });
  engine.schedule({ ...engine.identity, targetTick: ticks, seq: 3, patch: { netHead: 0 } });
  for (let i = 0; i < ticks; i++) engine.singleStep();
  engine.applyBoundary();
  return captureExperiment(hydroWorkbench.id, { ...engine.snapshot, seq: 1, replies: [] }, initial, engine.takeHistoryChanges());
}

describe('E01/E16 记录对齐', () => {
  it('按整数毫秒对齐不同步长，窗口包含两端，保留末 tick 的事件结果', () => {
    const a = record(1, 202);
    const b = record(2, 101, 0.7);
    const result = alignExperiments(a, b, 'flow', 100, 202);
    expect(result.unit).toBe('m³/s');
    expect(result.rows.map(row => [row.ms, row.a.tick, row.b.tick, row.delta])).toEqual([
      [100, 100, 50, 8.75], [200, 200, 100, 8.75], [202, 202, 101, 0],
    ]);
    expect(alignExperiments(a, record(2, 90), 'flow').rows.map(row => row.ms)).toEqual([0, 100]);
    expect(alignExperiments(a, b, 'flow', 101, 199).rows).toHaveLength(0);
  });

  it('标幺转速按各自频率与极对数换算，拒绝单位冲突', () => {
    const a = record(1, 100);
    const b = record(2, 50);
    const result = alignExperiments(a, { ...b, inputs: { ...b.inputs, polePairs: 6 } }, 'rotorSpeedPu');
    expect(result.unit).toBe('rpm');
    expect(result.rows[0].delta).toBe(250);
    expect(() => comparisonChannels(a, { ...b, units: { ...b.units, flow: 'L/s' } })).toThrow(/单位/);
  });
});

describe('CSV 安全导出', () => {
  it('保留数值符号，对文本公式、换行、引号和分隔符做安全转义', () => {
    expect(csvCell(-1.25)).toBe('-1.25');
    expect(csvCell(null)).toBe('');
    expect(csvCell('a,"b"\r\nc')).toBe('"a,""b""\r\nc"');
    for (const text of ['=1+1', '+1', '-1', '@SUM(A1)', '  =cmd', '\ttext', '\rtext', '\ntext', '\ufeff@A']) {
      expect(csvCell(text)).toBe('"\'' + text + '"');
    }
  });

  it('UTF-8 表头携带单位，按顺序保留初值、样本、末帧、命令与拒绝项', () => {
    const source = record(2, 51);
    const csv = exportCSV({ ...source, id: '=1+1' });
    expect(csv.startsWith('\ufeff')).toBe(true);
    const lines = csv.trimEnd().split('\r\n');
    expect(lines[0]).toContain('"flow [m³/s]"');
    expect(lines[0]).toContain('"time [s]"');
    expect(lines[1]).toContain('"\'=1+1"');
    expect(lines[1]).toContain('""gateCommand"":0.7');
    expect(lines[2]).toContain('"sample",0,0');
    expect(lines[4]).toContain('"final",51,0.10200000000000001');
    expect(lines[5]).toContain('"applied",0,0,1,0');
    expect(lines[6]).toContain('"rejected",0,0,2,,');
    expect(lines[7]).toContain('"applied",51,0.102,3,51');
  });
});

describe('JSON 兼容导入及重放', () => {
  it.each([1, 2] as const)('在 %i ms 下保持事件结果、采样与末帧', stepMs => {
    const source = record(stepMs, 202);
    const { record: restored, target } = parseExperiment(exportJSON(source));
    expect(restored).toEqual(JSON.parse(JSON.stringify(source)));
    const engine = new SimulationEngine(registry, { ...target, runId: 'import', now: () => 0 });
    replay(engine, target.replay);
    expect(engine.snapshot.frame).toEqual(source.final);
    expect(engine.history.samples.rows).toEqual(source.samples);
    expect(engine.history.events.rows.map(row => row.kind === 'command' && row.outcome.status)).toEqual(['applied', 'rejected', 'applied']);
    expect(engine.history.events.rows.map(row => row.tick)).toEqual([0, 0, 202]);
  });

  it('拒绝未知版本、非有限数、超限输入、单位歧义和错误的事件时间', () => {
    const source = record(2, 51);
    for (const patch of [
      { schemaVersion: 9 }, { modelVersion: '2' }, { presetId: 'unknown' }, { sampleHz: 20 },
      { units: { ...source.units, flow: 'L/s' } }, { inputs: { ...source.inputs, netHead: -1 } },
      { limits: { ...source.limits, netHead: { min: 0, max: 90 } } },
      { samples: [source.samples[0], source.samples[0]] }, { events: [{ ...source.events[0], tick: 999 }] },
    ]) expect(() => parseExperiment(JSON.stringify({ ...source, ...patch }))).toThrow();
    for (const text of ['{', 'null', '{"__proto__":{}}', '{"value":1e999}']) expect(() => parseExperiment(text)).toThrow();
    expect(() => parseExperiment(' '.repeat(MAX_RECORD_BYTES + 1))).toThrow(/32 MiB/);
  });

  it('JSON 对象键顺序变化不影响重放', () => {
    const source = record(2, 51);
    const reordered = { ...source, initial: { data: source.initial.data, point: source.initial.point, tick: 0 } };
    const { target } = parseExperiment(exportJSON(reordered));
    const engine = new SimulationEngine(registry, { ...target, runId: 'reordered', now: () => 0 });
    replay(engine, target.replay);
    expect(engine.snapshot.frame).toEqual(source.final);
  });

  it('即使文件格式合法，篡改中间读数也无法通过重放', () => {
    const source = record(2, 51);
    const modified: ExperimentRecord = { ...source, samples: source.samples.map(row => ({
      ...row, data: { ...row.data, flow: 4 },
    })) };
    const { target } = parseExperiment(exportJSON(modified));
    const engine = new SimulationEngine(registry, { ...target, runId: 'modified', now: () => 0 });
    expect(() => replay(engine, target.replay)).toThrow(/不一致/);
  });
});
