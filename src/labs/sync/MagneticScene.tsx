import type { ModelFrame } from '../../sim/contracts/model';
import { radiansToDegrees, wrapAngle } from '../../sim/math/perUnit';
import { instantaneousABC } from '../../sim/math/threePhase';
import { complex } from '../../sim/math/complex';

const phaseColors = ['#b44d20', '#087b73', '#415fb3'];
const phaseLabels = ['A', 'B', 'C'];

export function MagneticScene({ frame }: { frame: ModelFrame }) {
  const { data, tick, point } = frame;
  const poles = 2 * point.context.inputs.polePairs!;
  const angle = radiansToDegrees(wrapAngle(data.rotorAngle!));
  const field = data.poleFlux! / data.fluxBase!;
  const rotorColor = (index: number) => field === 0 ? '#9aabb4' : index % 2 ? '#3568ae' : '#c44736';
  const count = poles > 24 ? 8 : poles;
  const localView = count !== poles;
  const width = Math.min(50, 480 / count);
  const phaseVoltages = data.phaseVoltages!;
  const peak = Math.SQRT2 * Number(point.algebraic.phaseRms);
  const samples = Array.from({ length: 129 }, (_, i) =>
    instantaneousABC(complex(Number(point.algebraic.phaseRms)), Number(point.algebraic.referenceAngle) + 2 * Math.PI * i / 128));
  return (
    <svg className="magnetic-scene" viewBox="0 0 440 478" role="img"
      aria-label={`同步机 ${poles} 极，${field === 0 ? '无励磁' : '励磁运行'}`} data-tick={tick}>
      <g transform="translate(220 172)">
        <circle r="149" fill="#e1eaf0" stroke="#9aaeBA" strokeWidth="2" />
        <circle r="121" fill="#fff" stroke="#a7b9c1" />
        {phaseLabels.map((label, i) => (
          <g key={label} transform={`rotate(${i * 120})`}>
            <path d="M-39 -117Q-48 -138 -29 -143H29Q48 -138 39 -117" fill="none"
              stroke={phaseColors[i]} strokeWidth="6" />
            <path d="M-31 -118Q-39 -132 -24 -135H24Q39 -132 31 -118" fill="none"
              stroke={phaseColors[i]} strokeWidth="4" />
            <text transform={`translate(0 -158) rotate(${-i * 120})`} textAnchor="middle" dominantBaseline="middle"
              fill={phaseColors[i]}>{label}</text>
          </g>
        ))}
        <circle r="92" fill="#d3dfe5" stroke="#8fa6b2" />
        <g className="magnetic-rotor" transform={`rotate(${angle})`}>
          {Array.from({ length: count }, (_, i) => (
            <g key={i} className="magnetic-pole" transform={`rotate(${i * 360 / count})`}>
              <rect x={-width / 2} y="-110" width={width} height="28" rx="3"
                fill={rotorColor(i)} opacity={field === 0 ? 0.65 : Math.min(1, 0.35 + field * 0.65)} />
              {field > 0 && <text textAnchor="middle" y="-91" fill="white" fontSize={Math.min(15, width * 0.7)}>
                {i % 2 ? 'S' : 'N'}
              </text>}
            </g>
          ))}
          <path d="M0 0V-75" stroke="#264453" strokeWidth="4" strokeLinecap="round" />
          <circle r="15" fill="#315162" />
        </g>
        <text textAnchor="middle" y="38" fill="#264453">{poles} 极 · {poles / 2} 对极</text>
        <text textAnchor="middle" y="58" fill="#264453">{field === 0 ? '无励磁' : localView ? '局部磁极示意' : '转子'}</text>
      </g>
      {phaseLabels.map((label, i) => (
        <g key={label} transform={`translate(${77 + i * 143} 360)`}>
          <text y="-12" textAnchor="middle" fill={phaseColors[i]}>{label} 相</text>
          <path d="M-55 0H55" stroke="#c4d3d9" strokeWidth="7" strokeLinecap="round" />
          <path d={`M0 0H${peak ? 55 * phaseVoltages[i] / peak : 0}`} stroke={phaseColors[i]} strokeWidth="7" />
          <text y="25" textAnchor="middle" fill={phaseColors[i]}>{phaseVoltages[i].toFixed(1)} V</text>
        </g>
      ))}
      <path d="M20 435H420" stroke="#b6c8d0" />
      {phaseLabels.map((label, i) => (
        <polyline key={label} className="emf-wave" stroke={phaseColors[i]} strokeWidth="2" fill="none"
          points={samples.map((abc, j) => `${20 + j * 400 / 128},${435 - abc[i] / 15000 * 35}`).join(' ')} />
      ))}
    </svg>
  );
}
