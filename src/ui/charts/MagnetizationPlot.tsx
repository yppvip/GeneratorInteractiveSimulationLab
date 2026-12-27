import { useMemo, useState } from 'react';
import type { ModelFrame } from '../../sim/contracts/model';
import { fieldLimit, knee, magnetization, type Coordinate } from './capability';
import { ReferenceChart, type Reference } from './ReferenceChart';

export function MagnetizationPlot({ frame }: { frame: ModelFrame }) {
  const { baseLineVoltage, baseFrequency, turnsPerPhase, windingFactor } = frame.point.context.inputs;
  const [probe, setProbe] = useState<number | null>(null);
  const samples = useMemo(() => magnetization({ baseLineVoltage, baseFrequency, turnsPerPhase, windingFactor }),
    [baseLineVoltage, baseFrequency, turnsPerPhase, windingFactor]);
  const reference = useMemo<Reference>(() => ({
    x: [0, fieldLimit], y: [0, samples[knee][1] * 2.1],
    series: [
      { type: 'line', data: [[0, 0], [fieldLimit, samples[knee][1] * fieldLimit / knee]], showSymbol: false,
        lineStyle: { color: '#8499a6', type: 'dashed' } },
      { type: 'line', data: samples, showSymbol: false, lineStyle: { color: '#007b72', width: 3 } },
      { type: 'line', data: [samples[knee]], symbol: 'diamond', symbolSize: 10, itemStyle: { color: '#007b72' } },
    ],
  }), [samples]);
  const point: Coordinate = [frame.data.fieldCurrent!, Number(frame.point.algebraic.poleFlux)];
  return (
    <section aria-label="磁化特性" data-tick={frame.tick}>
      <h3>磁化特性</h3>
      <p>横轴场电流 If (A) · 纵轴每极磁通 Φ (Wb)</p>
      <ReferenceChart label="磁化曲线与实际励磁点" reference={reference} point={point}
        onProbe={value => setProbe(value && Math.max(0, Math.min(fieldLimit, Math.round(value[0]))))} />
      <p className="reference-live">实时 {point[0].toFixed(3)} A · {point[1].toFixed(6)} Wb</p>
      <p>膝点 {knee} A · {samples[knee][1].toFixed(6)} Wb。虚线为线性延伸。</p>
      <label className="reference-slider">磁化曲线取样
        <input type="range" min="0" max={fieldLimit} step="1" value={probe ?? knee}
          onChange={event => setProbe(Number(event.target.value))} />
      </label>
      <output>样本 {probe ?? knee} A · {samples[probe ?? knee][1].toFixed(6)} Wb</output>
    </section>
  );
}
