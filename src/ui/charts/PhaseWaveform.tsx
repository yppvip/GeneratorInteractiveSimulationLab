import { useState } from 'react';
import { magnitude, type Complex } from '../../sim/math/complex';
import { sampleWaveform } from '../../sim/math/waveform';
import './charts.css';

interface PhaseWaveformProps {
  readonly quantity: '电压' | '电流';
  readonly phasor: Complex;
  readonly frequencyHz: number;
  readonly referenceRad: number;
  readonly simulatedTime: number;
  readonly tick: number;
}

const phases = ['A', 'B', 'C'];
const colors = ['#b44d20', '#087b73', '#415fb3'];

export function PhaseWaveform(props: PhaseWaveformProps) {
  const [frozen, setFrozen] = useState<PhaseWaveformProps | null>(null);
  const [cycles, setCycles] = useState(1);
  const [cursor, setCursor] = useState<number | null>(null);
  const snapshot = frozen ?? props;
  const { quantity, frequencyHz, phasor, referenceRad, simulatedTime, tick } = snapshot;
  const unit = quantity === '电压' ? 'V' : 'A';
  const wave = frequencyHz > 0 ? sampleWaveform(phasor, frequencyHz, referenceRad, cycles) : null;
  const segments = wave ? wave.samples.length - 1 : 0;
  const index = cursor ?? segments / 2;
  const sample = wave?.samples[index];
  const peak = Math.SQRT2 * magnitude(phasor);
  const horizontal = (i: number) => 24 + 552 * i / segments;
  const vertical = (value: number) => 90 - 68 * value / (peak || 1);
  return (
    <figure className="electrical-chart phase-waveform" aria-label={`三相${quantity}波形`} data-tick={tick}>
      <figcaption>三相{quantity} · 相量重建</figcaption>
      <div className="wave-controls">
        <button type="button" onClick={() => setFrozen(frozen ? null : props)}>{frozen ? '恢复跟随' : '冻结波形'}</button>
        <label>周期数
          <select value={cycles} onChange={event => { setCycles(Number(event.target.value)); setCursor(null); }}>
            {[1, 2, 3, 4, 5].map(n => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
        <span>t = {simulatedTime.toFixed(3)} s</span>
      </div>
      {wave && sample ? <>
        <svg viewBox="0 0 600 190" role="img" aria-label={`三相${quantity}，周期 ${(wave.period * 1000).toFixed(3)} ms`}>
          <path d="M24 90H576M300 14V166" stroke="#aabec8" strokeDasharray="4 4" />
          {phases.map((phase, k) => (
            <polyline key={phase} fill="none" stroke={colors[k]} strokeWidth="2"
              points={wave.samples.map((row, i) => `${horizontal(i)},${vertical(row.abc[k])}`).join(' ')} />
          ))}
          <line x1={horizontal(index)} x2={horizontal(index)} y1="12" y2="168" stroke="#264453" />
          <text x="24" y="184">−{(cycles * wave.period * 500).toFixed(2)} ms</text>
          <text x="300" y="184" textAnchor="middle">0</text>
          <text x="576" y="184" textAnchor="end">+{(cycles * wave.period * 500).toFixed(2)} ms</text>
        </svg>
        <label className="wave-cursor">
          游标相对时间 {(sample.offsetSeconds * 1000).toFixed(3)} ms
          <input type="range" aria-label={`${quantity}游标`} min="0" max={segments} step="1" value={index}
            onChange={event => setCursor(Number(event.target.value))} />
        </label>
        <table aria-label={`游标${quantity}`}>
          <tbody><tr>{phases.map((phase, i) => (
            <td key={phase} style={{ color: colors[i] }}>{phase} 相 {sample.abc[i].toFixed(2)} {unit}</td>
          ))}</tr></tbody>
        </table>
      </> : <p>零频率时无周期波形。</p>}
    </figure>
  );
}
