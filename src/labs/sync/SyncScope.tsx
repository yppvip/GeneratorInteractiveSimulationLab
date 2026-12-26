import type { ModelFrame } from '../../sim/contracts/model';
import { Metric } from '../../ui/Metric';

export function SyncScope({ frame }: { frame: ModelFrame }) {
  const { data, point: { context: { inputs } } } = frame;
  const degrees = data.syncPhaseError! * 180 / Math.PI;
  const limit = inputs.maxSyncPhase!;
  const aligned = Math.abs(degrees) <= limit + 1e-10;
  const sequence = inputs.sourcePhaseSequence === inputs.gridPhaseSequence;
  const measurable = data.terminalLineRms! > 0;
  return (
    <section className="control-panel" aria-labelledby="sync-scope-title" data-tick={frame.tick}>
      <h2 id="sync-scope-title">同期表</h2>
      <svg className="sync-scope" viewBox="0 0 240 225" role="img"
        aria-label={measurable ? '源侧相对母线相差 ' + degrees.toFixed(2) + ' 度' : '源侧电压不可测'}>
        <circle cx="120" cy="110" r="88" fill="#f5f8fa" stroke="#c6d4dc" />
        <path d="M120 22 A88 88 0 0 1 120 198 A88 88 0 0 1 120 22"
          fill="none" stroke="#b9e6d8" strokeWidth="12" pathLength="360"
          strokeDasharray={limit * 2 + ' ' + (360 - 2 * limit)} strokeDashoffset={limit} />
        {Array.from({ length: 36 }, (_, i) => <line key={i} x1="120" y1="22" x2="120" y2={i % 3 ? 28 : 34}
          stroke="#506676" transform={'rotate(' + i * 10 + ' 120 110)'} />)}
        <text x="120" y="13" textAnchor="middle">0°</text>
        <text x="120" y="215" textAnchor="middle">±180°</text>
        <text x="49" y="114" textAnchor="middle">−90°</text>
        <text x="191" y="114" textAnchor="middle">90°</text>
        {measurable && <line x1="120" y1="110" x2="120" y2="35" stroke={aligned ? '#007b72' : '#ae4e30'}
          strokeWidth="4" strokeLinecap="round" transform={'rotate(' + degrees + ' 120 110)'} />}
        <circle cx="120" cy="110" r="6" fill="#153746" />
        <text className="sync-angle" x="120" y="146" textAnchor="middle">{measurable ? degrees.toFixed(2) + '°' : '不可测'}</text>
      </svg>
      <div className="network-meters">
        <Metric label="频差" value={data.syncFrequencyError!} unit="Hz" />
        <Metric label="相对电压差" value={100 * data.syncVoltageError!} unit="%" />
      </div>
      <p className="control-hint">相序{sequence ? '一致' : '不符'} · 合闸限值 ±{limit}°、±{inputs.maxSyncFrequency} Hz、±{100 * inputs.maxSyncVoltage!}%</p>
    </section>
  );
}
