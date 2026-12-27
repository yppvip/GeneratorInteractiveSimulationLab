import type { SimulationStatus } from '../sim/contracts/lifecycle';

export type { SimulationStatus } from '../sim/contracts/lifecycle';

interface SimulationToolbarProps {
  status: SimulationStatus;
  simulatedTime: number | null;
  playbackSpeed: number;
  resetting?: boolean;
  blocked?: boolean;
  onPlay: () => void;
  onPause: () => void;
  onStep: () => void;
  onReset: () => void;
  onSpeedChange: (value: number) => void;
}

const statusLabels: Record<SimulationStatus, string> = {
  loading: '初始化中',
  ready: '就绪',
  running: '运行中',
  paused: '已暂停',
  faulted: '故障',
};

const playbackSpeeds = [0.25, 0.5, 1, 2];

export function SimulationToolbar({
  status, simulatedTime, playbackSpeed, resetting, blocked, onPlay, onPause, onStep, onReset, onSpeedChange,
}: SimulationToolbarProps) {
  const running = status === 'running';
  const unavailable = status === 'loading' || status === 'faulted';
  const time = simulatedTime !== null && Number.isFinite(simulatedTime)
    ? simulatedTime.toFixed(3)
    : '—';

  return (
    <div className="simulation-toolbar" role="group" aria-label="仿真工具栏">
      <button type="button" className="toolbar-play" disabled={unavailable || (!running && blocked)} onClick={running ? onPause : onPlay}>
        {running ? '暂停' : '播放'}
      </button>
      <button type="button" disabled={running || unavailable || blocked} onClick={onStep}>单步</button>
      <button
        type="button"
        disabled={status === 'loading' && !resetting}
        aria-disabled={resetting || undefined}
        onClick={resetting ? undefined : onReset}
      >复位</button>
      <label className="playback-speed">
        播放倍率
        <select
          value={playbackSpeed}
          disabled={unavailable}
          onChange={event => onSpeedChange(Number(event.target.value))}
        >
          {playbackSpeeds.map(speed => <option key={speed} value={speed}>×{speed}</option>)}
        </select>
      </label>
      <div className="toolbar-readout">
        <span className="toolbar-status" role="status">{statusLabels[status]}</span>
        <span className="toolbar-time">t = {time} s</span>
      </div>
    </div>
  );
}
