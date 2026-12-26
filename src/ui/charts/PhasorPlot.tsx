import { useId } from 'react';
import { argument, magnitude, type Complex } from '../../sim/math/complex';
import { radiansToDegrees } from '../../sim/math/perUnit';
import { origin, phasorCoordinates } from './coordinates';
import './charts.css';

interface PhasorPlotProps {
  readonly voltage: Complex;
  readonly current: Complex;
  readonly voltageCurrentPhase: number | null;
}

function phaseText(rad: number | null) {
  return rad === null ? '—' : radiansToDegrees(rad).toFixed(2) + '°';
}

export function PhasorPlot({ voltage, current, voltageCurrentPhase }: PhasorPlotProps) {
  const id = useId();
  const ends = phasorCoordinates(voltage, current);
  const relation = voltageCurrentPhase === null ? '相位差未定义'
    : Math.abs(voltageCurrentPhase) < 1e-12 ? '同相'
      : voltageCurrentPhase > 0 ? '电流滞后' : '电流超前';
  const vectors = [
    { name: '电压', value: voltage, end: ends.voltage, color: '#087970' },
    { name: '电流', value: current, end: ends.current, color: '#a24a1a' },
  ];
  return (
    <figure tabIndex={0} className="electrical-chart" aria-label="机端相量">
      <figcaption>机端相量 · 相 RMS</figcaption>
      <svg viewBox="0 0 240 240" role="img" aria-label={`电压和电流相量，${relation}`}>
        <path d="M8 120H232M120 8V232" stroke="#b1c4cf" fill="none" />
        <text x="211" y="112">Re</text>
        <text x="128" y="15">Im</text>
        {vectors.map(({ name, value, end, color }) => magnitude(value) > 0 && (
          <g key={name}>
            <marker id={id + name} markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto">
              <path d="M0 0L6 3L0 6Z" fill={color} />
            </marker>
            <line x1={origin} y1={origin} x2={end.x} y2={end.y} stroke={color} strokeWidth="2.5"
              markerEnd={`url(#${id + name})`} />
          </g>
        ))}
      </svg>
      <table aria-label="相量读数">
        <tbody>
          {vectors.map(({ name, value, color }) => (
            <tr key={name}><th scope="row" style={{ color }}>{name}</th>
              <td>{magnitude(value).toFixed(4)} pu · {phaseText(argument(value))}</td></tr>
          ))}
          <tr><th scope="row">{relation}</th><td>{phaseText(voltageCurrentPhase)}</td></tr>
        </tbody>
      </table>
    </figure>
  );
}
