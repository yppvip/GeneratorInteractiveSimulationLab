import type { ModelFrame } from '../../sim/contracts/model';
import { radiansToDegrees, wrapAngle } from '../../sim/math/perUnit';

const blades = [0, 45, 90, 135, 180, 225, 270, 315];
const vanes = [0, 1, 2, 3];

function WaterPath({ opening, flow, volume }: { opening: number; flow: number; volume: number }) {
  return (
    <>
      <path d="M24 122H174Q197 122 214 102L238 76L238 264L214 238Q197 218 174 218H24Z" fill="#d7edf4" />
      <path d="M24 122H174Q197 122 214 102L238 76M24 218H174Q197 218 214 238L238 264"
        stroke="#79a5b4" strokeWidth="3" fill="none" />
      <text x="24" y="101">进水</text>
      <text x="141" y="101">导叶</text>
      {flow > 0 && vanes.map(row => (
        <g key={row} className="water-particles">
          {Array.from({ length: 5 }, (_, i) => (
            <circle key={i} cx={28 + (i * 36 + row * 12 + volume * 3) % 180} cy={137 + row * 22}
              r="3.5" fill="#178eb1" />
          ))}
        </g>
      ))}
      {vanes.map(row => (
        <g key={row} transform={`translate(163 ${137 + row * 22}) rotate(${90 * (1 - opening)})`}>
          <rect x="-13" y="-3" width="26" height="6" rx="3" fill="#335a6b" />
          <circle r="3" fill="#fff" />
        </g>
      ))}
      <text x="24" y="248">{flow === 0 ? '无流量' : `${flow.toFixed(3)} m³/s`}</text>
    </>
  );
}

export function TurbineScene({ frame, hydraulic }: { frame: ModelFrame; hydraulic: boolean }) {
  const { data, tick, point } = frame;
  const angle = radiansToDegrees(wrapAngle(data.rotorAngle!));
  const center = hydraulic ? 330 : 250;
  return (
    <svg className="turbine-scene" viewBox="0 0 500 340" role="img"
      aria-label={hydraulic ? '导叶、流量和水轮机轴角示意' : '独立转子机械角示意'} data-tick={tick}>
      {hydraulic && <WaterPath opening={data.gateOpening!} flow={data.flow!} volume={point.state[1]} />}
      <g transform={`translate(${center} 170)`}>
        <circle r="112" fill="#e3eaed" stroke="#7995a2" strokeWidth="2" />
        <circle r="103" fill="#fff" stroke="#b0c4cd" />
        <path d="M0 -128V-110M0 110V128M-128 0H-110M110 0H128" stroke="#46616e" strokeWidth="2" />
        <g className="shaft-rotation" transform={`rotate(${angle})`}>
          {blades.map(degrees => (
            <path key={degrees} transform={`rotate(${degrees})`}
              d="M-9 -32Q-30 -51 -23 -84L-6 -93Q-7 -65 14 -38Z" fill="#0c817b" stroke="#07645f" />
          ))}
          <circle r="33" fill="#315162" stroke="#193947" strokeWidth="2" />
          <path d="M0 0V-98" stroke="#e98a1a" strokeWidth="5" strokeLinecap="round" />
          <circle r="8" fill="#f8fcfd" />
        </g>
        <text textAnchor="middle" y="-137">机械角</text>
        <text textAnchor="middle" y="148">{data.rotorAngle!.toFixed(4)} rad</text>
      </g>
    </svg>
  );
}
