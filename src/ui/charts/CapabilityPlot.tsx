import { useMemo, useState } from 'react';
import type { ModelFrame } from '../../sim/contracts/model';
import { parameterSchema } from '../../sim/contracts/parameters';
import { capability, circle, fieldLimit, limitsAt, type Coordinate } from './capability';
import { ReferenceChart, type Reference } from './ReferenceChart';

function referenceLines(limits: ReturnType<typeof capability>, extent: number): Reference {
  const { currentRadius, fieldCenter, fieldRadius, mechanical } = limits;
  const y: Coordinate = [-extent, extent];
  return {
    x: [-extent, extent], y,
    series: [
      { type: 'line', data: circle(0, currentRadius), showSymbol: false, lineStyle: { color: '#007b72' } },
      { type: 'line', data: circle(fieldCenter, fieldRadius), showSymbol: false,
        lineStyle: { color: '#415fb3', type: 'dashed' } },
      { type: 'line', data: [[mechanical, y[0]], [mechanical, y[1]]], showSymbol: false,
        lineStyle: { color: '#8a5016', type: 'dotted' } },
    ],
  };
}

export function CapabilityPlot({ frame }: { frame: ModelFrame }) {
  const { basePower, synchronousReactance, machineKind, directReactance, quadratureReactance, baseFrequency } =
    frame.point.context.inputs;
  const limits = useMemo(() => capability({ basePower, synchronousReactance, machineKind, directReactance }),
    [basePower, synchronousReactance, machineKind, directReactance]);
  const { currentRadius, fieldCenter, fieldRadius, mechanical, xs, salient } = limits;
  const point: Coordinate = [frame.data.activePower!, frame.data.reactivePower!];
  const extent = Math.max(currentRadius, fieldRadius - fieldCenter, mechanical, ...point.map(Math.abs)) * 1.05;
  const reference = useMemo(() => referenceLines(limits, extent), [limits, extent]);
  const [probe, setProbe] = useState<Coordinate | null>(null);
  const exceeded = limitsAt(limits, point);
  const violations = [exceeded.current && '定子电流', exceeded.field && '励磁', exceeded.mechanical && '机械功率']
    .filter(Boolean);
  return (
    <section aria-label="P–Q 能力示意" data-tick={frame.tick}>
      <h3>P–Q 能力示意</h3>
      <p>横轴有功 P (MW) · 纵轴无功 Q (Mvar)</p>
      <ReferenceChart label="机端运行点与三条参考限制" reference={reference} point={point} onProbe={setProbe} />
      <p className="reference-live">实时 {point[0].toFixed(6)} MW · {point[1].toFixed(6)} Mvar</p>
      <p>机端 {frame.data.terminalLineRms!.toFixed(1)} V · {violations.length ? '超出参考' + violations.join('、') : '在三项参考限制内'}</p>
      <p>教学参考 · 固定 Vt = 1 pu · {baseFrequency ?? parameterSchema.baseFrequency.defaultValue} Hz · 圆转子无阻近似</p>
      <p>{salient ? `凸极 Xd = ${xs}、Xq = ${quadratureReactance ?? parameterSchema.quadratureReactance.defaultValue} pu，边界取 Xs = Xd` : `Xs = ${xs} pu`}</p>
      <ul className="reference-legend">
        <li>实线 · 定子额定电流 1 pu（{currentRadius} MVA）</li>
        <li>虚线 · 励磁上限 {fieldLimit} A</li>
        <li>点线 · 默认水力台轴功率 {mechanical.toFixed(7)} MW</li>
      </ul>
      {probe && <output>光标 {probe[0].toFixed(3)} MW · {probe[1].toFixed(3)} Mvar</output>}
    </section>
  );
}
