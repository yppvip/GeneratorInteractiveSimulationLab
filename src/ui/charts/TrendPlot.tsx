import { useEffect, useMemo, useRef, useState } from 'react';
import { init, use, type EChartsType } from 'echarts/core';
import { LineChart } from 'echarts/charts';
import { GridComponent } from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';
import type { ModelFrame, ModelInputKey } from '../../sim/contracts/model';
import { parameterSchema } from '../../sim/contracts/parameters';
import type { HistoryEvent, HistoryRows } from '../../sim/core/history';
import { CausalPath, causalPaths } from '../CausalPath';
import './trend.css';

use([LineChart, GridComponent, CanvasRenderer]);

const metrics = [
  'machineFrequency', 'rotorSpeedPu', 'kineticEnergy', 'flow', 'gateOpening', 'turbineHead', 'hydraulicPower',
  'mechanicalPower', 'mechanicalTorque', 'electromagneticPower', 'fieldCurrent', 'terminalLineRms', 'activePower',
  'reactivePower', 'powerAngle', 'syncPhaseError', 'slip', 'rotorFrequency', 'airGapPower', 'rotorCopperLoss', 'convertedPower',
] as const;
type MetricKey = (typeof metrics)[number];
type Readings = ModelFrame['data'] | ModelFrame['point']['algebraic'];
type Point = [number, number | null];

const limitLabels: Record<string, string> = {
  'field-upper': '励磁上限', 'field-lower': '励磁下限', 'gate-upper': '导叶上限', 'gate-lower': '导叶下限',
  'gate-opening-rate': '开启限速', 'gate-closing-rate': '关闭限速',
};

function describe(row: HistoryEvent, stepMs: number) {
  if (row.kind === 'command') {
    const { outcome } = row;
    const { seq, patch } = outcome.event;
    const keys = Object.keys(patch) as ModelInputKey[];
    const label = keys.map(key => parameterSchema[key].label).join('、') + ' #' + seq;
    const id = 'command-' + seq;
    if (outcome.status === 'rejected') {
      return { id, tick: row.tick, time: row.tick * stepMs / 1000, label: label + ' · 拒绝', reason: outcome.reason };
    }
    return {
      id, tick: outcome.appliedTick, time: outcome.before.point.time, label, parameter: keys[0],
      before: frameReadings(outcome.before), after: frameReadings(outcome.after),
    };
  }
  if (row.kind === 'continuous') {
    const { event } = row;
    return {
      id: 'limit-' + row.tick + '-' + row.index, tick: row.tick, time: event.time,
      label: limitLabels[event.id] ?? event.id, before: event.before.algebraic, after: event.after.algebraic,
    };
  }
  return {
    id: 'diagnostic-' + row.tick, tick: row.tick, time: row.diagnostic.time ?? row.tick * stepMs / 1000,
    label: '诊断', reason: row.diagnostic.reason,
  };
}

type Marker = ReturnType<typeof describe>;

function reading(values: Readings, metric: MetricKey) {
  const value = values[metric];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function frameReadings(frame: ModelFrame): Readings {
  return { ...frame.point.algebraic, ...frame.data };
}

function trendWindow(samples: readonly ModelFrame[], events: readonly Marker[], frame: ModelFrame,
  metric: MetricKey, cursorTime: number, duration: number, following: boolean) {
  const end = following ? frame.point.time : Math.min(Math.max(frame.point.time, cursorTime), cursorTime + duration / 2);
  const start = Math.max(0, end - duration);
  const points: Point[] = [];
  const markers: Point[] = [];
  const rows = samples.filter(row => row.point.time >= start && row.point.time <= end);
  // At a sampling boundary the regular row is the final state. Draw the event pairs first.
  for (const event of events) {
    if (event.time < start || event.time > end || !event.before || !event.after) continue;
    const before = reading(event.before, metric);
    const after = reading(event.after, metric);
    points.push([event.time, before], [event.time, after]);
    markers.push([event.time, before], [event.time, after]);
  }
  for (const row of rows) points.push([row.point.time, reading(frameReadings(row), metric)]);
  if (following && rows.at(-1)?.tick !== frame.tick) points.push([end, reading(frameReadings(frame), metric)]);
  points.sort((a, b) => a[0] - b[0]);
  const line: Point[] = [];
  for (const point of points) {
    const previous = line.at(-1);
    if ((metric === 'powerAngle' || metric === 'syncPhaseError') && previous?.[1] != null && point[1] != null
      && Math.abs(point[1] - previous[1]) > Math.PI) line.push([point[0], null]);
    line.push(point);
  }
  return { start, end: Math.max(start + 0.1, end), rows, line, markers };
}

function CanvasPlot({ window, cursorTime }: { window: ReturnType<typeof trendWindow>; cursorTime: number }) {
  const host = useRef<HTMLDivElement>(null);
  const cursor = useRef<HTMLDivElement>(null);
  const time = useRef(cursorTime);
  const chart = useRef<EChartsType | null>(null);
  useEffect(() => {
    const instance = init(host.current!, undefined, { renderer: 'canvas' });
    chart.current = instance;
    instance.on('finished', () => {
      if (cursor.current) cursor.current.style.left = instance.convertToPixel({ xAxisIndex: 0 }, time.current) + 'px';
    });
    const resize = new ResizeObserver(() => instance.resize());
    resize.observe(host.current!);
    return () => {
      resize.disconnect();
      instance.dispose();
      chart.current = null;
    };
  }, []);
  useEffect(() => {
    time.current = cursorTime;
    chart.current?.setOption({
      animation: false,
      grid: { left: 64, right: 18, top: 16, bottom: 32 },
      xAxis: { type: 'value', min: window.start, max: window.end, splitNumber: 5,
        axisLabel: { hideOverlap: true, showMaxLabel: false, formatter: (n: number) => Number(n.toFixed(3)) + ' s' } },
      yAxis: { type: 'value', scale: true, splitNumber: 4, axisLabel: { hideOverlap: true } },
      series: [
        {
          type: 'line', data: window.line, showSymbol: window.line.length === 1, symbolSize: 6,
          lineStyle: { color: '#007b72', width: 2 }, itemStyle: { color: '#007b72' },
        },
        { type: 'line', data: window.markers, showSymbol: true, symbol: 'circle', symbolSize: 7,
          lineStyle: { width: 0 }, itemStyle: { color: '#b44d20' }, silent: true },
      ],
    });
  }, [window, cursorTime]);
  return (
    <div className="trend-chart" role="img" aria-label="实时趋势图，橙色标记为事件前后帧">
      <div ref={host} className="trend-canvas" />
      <div ref={cursor} className="trend-marker" />
    </div>
  );
}

export default function TrendPlot({ frame, history, stepMs, modelId }: {
  frame: ModelFrame; history: HistoryRows; stepMs: number; modelId: string;
}) {
  const paths = causalPaths(modelId, frame);
  const [parameter, setParameter] = useState<ModelInputKey | null>(null);
  const [metric, setMetric] = useState<MetricKey>(modelId === 'induction-cage' ? 'slip'
    : modelId === 'hydro-rotor' ? 'rotorSpeedPu' : 'machineFrequency');
  const [duration, setDuration] = useState(10);
  const [eventId, setEventId] = useState('');
  const [sampleTick, setSampleTick] = useState<number | null>(null);
  const available = metrics.filter(key => typeof frame.data[key] === 'number' || typeof frame.point.algebraic[key] === 'number');
  const channel = available.includes(metric) ? metric : available[0];
  const { label, unit } = parameterSchema[channel];
  const events = useMemo(() => history.events.map(row => describe(row, stepMs)), [history.events, stepMs]);
  const event = events.find(row => row.id === eventId);
  const sample = history.samples.find(row => row.tick === sampleTick);
  const following = !event && !sample;
  const cursorTime = event?.time ?? sample?.point.time ?? frame.point.time;
  const selected = parameter && paths.has(parameter) ? parameter : [...paths.keys()][0];
  const window = trendWindow(history.samples, events, frame, channel, cursorTime, duration, following);
  const index = sample ? window.rows.indexOf(sample) : window.rows.findIndex(row => row.point.time >= cursorTime);
  const format = (values: Readings) => {
    const value = reading(values, channel);
    return value === null ? '—' : value.toFixed(6) + (channel === 'slip' ? '' : ' ' + (unit === '1' ? 'pu' : unit));
  };
  const display = frameReadings(sample ?? frame);
  function selectParameter(key: ModelInputKey) {
    setParameter(key);
    const target = paths.get(key)?.metric as MetricKey;
    if (available.includes(target)) setMetric(target);
  }
  return (
    <section className="trend-panel" aria-label="实时趋势" data-tick={frame.tick} data-samples={history.samples.length}>
      <CausalPath paths={paths} selected={selected} onSelect={selectParameter} />
      <div className="trend-options">
        <label>趋势量
          <select value={channel} onChange={e => setMetric(e.target.value as MetricKey)}>
            {available.map(key => <option key={key} value={key}>{parameterSchema[key].label}</option>)}
          </select>
        </label>
        <label>时间窗口
          <select value={duration} onChange={e => setDuration(Number(e.target.value))}>
            {[5, 10, 30, 60].map(value => <option key={value} value={value}>{value} s</option>)}
          </select>
        </label>
        <label>事件游标
          <select value={event?.id ?? ''} onChange={e => {
            setEventId(e.target.value);
            setSampleTick(null);
            const current = events.find(row => row.id === e.target.value);
            if (current?.parameter && paths.has(current.parameter)) setParameter(current.parameter);
          }}>
            <option value="">实时</option>
            {events.map(row => <option key={row.id} value={row.id}>{row.time.toFixed(6)} s · {row.label}</option>)}
          </select>
        </label>
      </div>
      <CanvasPlot window={window} cursorTime={cursorTime} />
      <div className="trend-cursor">
        <label>采样游标
          <input type="range" min={0} max={Math.max(0, window.rows.length - 1)}
            disabled={window.rows.length < 2} value={index < 0 ? window.rows.length - 1 : index}
            onChange={e => { setEventId(''); setSampleTick(window.rows[Number(e.target.value)].tick); }} />
        </label>
        <button disabled={following} onClick={() => { setEventId(''); setSampleTick(null); }}>回到实时</button>
      </div>
      <div className="trend-readout">
        <span>{cursorTime.toFixed(6)} s · tick {event?.tick ?? sample?.tick ?? frame.tick}</span>
        {event?.before && event.after ? <>
          <span>事件前 {label} {format(event.before)}</span>
          <span>事件后 {label} {format(event.after)}</span>
        </> : event?.reason ? <span>{event.reason}</span> : <span>{label} {format(display)}</span>}
      </div>
    </section>
  );
}
