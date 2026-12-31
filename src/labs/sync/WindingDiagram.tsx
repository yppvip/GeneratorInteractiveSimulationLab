import type { ModelFrame } from '../../sim/contracts/model';
import { complex } from '../../sim/math/complex';
import { degreesToRadians, electricalToMechanical, radiansToDegrees, wrapAngle } from '../../sim/math/perUnit';
import { instantaneousABC } from '../../sim/math/threePhase';
import { phaseColors, phaseLabels } from './MagneticScene';

// The centre of A+ is the spatial origin. Each belt covers 60 electrical degrees.
const belts = ['A+', 'C−', 'B+', 'A−', 'C+', 'B−'];
const beltAngle = 60;
const leftAngle = -beltAngle / 2;
const width = 420;
const beltWidth = width / belts.length;
const segments = 144;
const cycle = Array.from({ length: segments + 1 }, (_, i) =>
  instantaneousABC(complex(1 / Math.SQRT2), degreesToRadians(leftAngle + i * 360 / segments - 90)));

function PoleStrip({ position, excited }: { position: number; excited: boolean }) {
  return (
    <svg y="0" width={width} height="36" overflow="hidden" aria-label="转子磁极">
      {[0, 1].map(i => {
        const center = (position + i * width / 2) % width;
        return <g key={i} transform={`translate(${center} 0)`}>
          {[-width, 0, width].map(offset => (
            <rect key={offset} x={offset - width / 4} y="0" width={width / 2} height="36"
              fill={!excited ? '#9aabb4' : i === 0 ? '#c44736' : '#3568ae'} />
          ))}
          {excited && <text x={Math.max(12 - center, Math.min(0, width - 12 - center))}
            y="24" fill="white">{i === 0 ? 'N' : 'S'}</text>}
        </g>;
      })}
    </svg>
  );
}

export function WindingDiagram({ frame }: { frame: ModelFrame }) {
  const { data, tick, point } = frame;
  const pairs = point.context.inputs.polePairs!;
  const mechanical = (degrees: number) => radiansToDegrees(electricalToMechanical(degreesToRadians(degrees), pairs));
  const angle = radiansToDegrees(wrapAngle(Number(point.algebraic.electricalAngle)));
  const electrical = angle < 0 ? angle + 360 : angle;
  const position = ((electrical - leftAngle) % 360) * width / 360;
  const voltages = data.phaseVoltages!;
  const peak = Number(point.algebraic.phaseRms) * Math.SQRT2;
  const ordinate = (relative: number) => 195 - relative * 58;
  return (
    <figure className="winding-diagram" data-tick={tick} aria-label="定子绕组展开与三相波形">
      <figcaption>{pairs * 2} 极 · 一对磁极跨 {mechanical(360).toFixed(2)}° 机械角</figcaption>
      <p>相带宽 {mechanical(60).toFixed(2)}° · 三相磁轴间隔 {mechanical(120).toFixed(2)}°（电角 120°）</p>
      <svg viewBox="-10 -4 440 270" role="img" aria-label="固定相带、旋转磁极和三相电压">
        <PoleStrip position={position} excited={data.poleFlux! > 0} />
        {belts.map((label, i) => {
          const phase = phaseLabels.indexOf(label[0]);
          const color = phaseColors[phase];
          return <g key={label} className="phase-belt" transform={`translate(${i * beltWidth} 0)`}>
            <rect x="1" y="43" width={beltWidth - 2} height="39" rx="3" fill={color} />
            <text x={beltWidth / 2} y="69" fill="white">{label}</text>
            <text x={beltWidth / 2} y="104">{i * beltAngle}°</text>
            <path d={`M${beltWidth / 2} 115V253`} stroke="#c7d6dd" strokeDasharray="3 5" />
          </g>;
        })}
        <path d="M0 195H420" stroke="#9cb2bc" />
        {phaseLabels.map((label, i) => (
          <polyline key={label} className="emf-wave" stroke={phaseColors[i]} strokeWidth="2.5" fill="none"
            points={cycle.map((abc, j) => `${j * width / segments},${ordinate(peak ? abc[i] : 0)}`).join(' ')} />
        ))}
        <g className="winding-cursor" transform={`translate(${position} 0)`}>
          <path d="M0 34V84M0 110V253" stroke="#183b4b" strokeWidth="2" strokeDasharray="4 3" />
          {voltages.map((value, i) => (
            <circle key={i} cy={ordinate(value / (peak || 1))} r="5" fill={phaseColors[i]} stroke="white" strokeWidth="1.5" />
          ))}
        </g>
      </svg>
      <p className="winding-angle">
        {data.poleFlux! > 0 ? 'N 极中心' : '无励磁 · 转子位置'} <b>{mechanical(electrical).toFixed(2)}° 机械角</b>
        {' · '}<b>{electrical.toFixed(2)}° 电角</b>
      </p>
      <div className="winding-voltages">
        {phaseLabels.map((label, i) => (
          <b key={label} style={{ color: phaseColors[i] }}>{label} 相<br />{voltages[i].toFixed(1)} V</b>
        ))}
      </div>
      <p>以 A+ 中心为零位，沿电角度读图。每相占两带，正负号表示绕组方向。磁极中心经过相带中心时，该相电压过零。</p>
    </figure>
  );
}
