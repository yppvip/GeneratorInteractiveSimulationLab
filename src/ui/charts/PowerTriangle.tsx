import { projectVector, origin } from './coordinates';
import './charts.css';

interface PowerTriangleProps {
  readonly activePower: number;
  readonly reactivePower: number;
  readonly apparentPower: number;
  readonly powerFactor: number | null;
  readonly reactiveExchange?: boolean;
}

export function PowerTriangle({ activePower, reactivePower, apparentPower, powerFactor, reactiveExchange }: PowerTriangleProps) {
  const { x, y } = projectVector({ re: activePower, im: reactivePower }, apparentPower);
  const direction = activePower < 0 ? '吸收' : activePower > 0 ? '发出' : '零有功';
  const reactive = reactivePower < 0 ? (reactiveExchange ? '吸收无功' : '容性')
    : reactivePower > 0 ? (reactiveExchange ? '发出无功' : '感性') : '零无功';
  return (
    <figure tabIndex={0} className="electrical-chart" aria-label="功率三角形">
      <figcaption>功率三角形</figcaption>
      <svg viewBox="0 0 240 240" role="img" aria-label={`有功${direction}，${reactive}`}>
        <path d="M8 120H232M120 8V232" stroke="#b1c4cf" fill="none" />
        <text x="224" y="112">P</text>
        <text x="128" y="15">Q</text>
        <path d={`M${origin} ${origin}H${x}V${y}Z`} fill="#e1f0f2" stroke="none" />
        <line className="active-vector" x1={origin} y1={origin} x2={x} y2={origin} stroke="#087970" strokeWidth="3" />
        <line className="reactive-vector" x1={x} y1={origin} x2={x} y2={y} stroke="#a24a1a" strokeWidth="3" />
        <line className="apparent-vector" x1={origin} y1={origin} x2={x} y2={y} stroke="#365eaa" strokeWidth="2" />
        <circle cx={x} cy={y} r="3.5" fill="#365eaa" />
      </svg>
      <table aria-label="功率读数">
        <tbody>
          <tr><th scope="row">P · {direction}</th><td>{activePower.toFixed(4)} MW</td></tr>
          <tr><th scope="row">Q · {reactive}</th><td>{reactivePower.toFixed(4)} Mvar</td></tr>
          <tr><th scope="row">S</th><td>{apparentPower.toFixed(4)} MVA</td></tr>
          <tr><th scope="row">功率因数</th><td>{powerFactor?.toFixed(4) ?? '—'}</td></tr>
        </tbody>
      </table>
    </figure>
  );
}
