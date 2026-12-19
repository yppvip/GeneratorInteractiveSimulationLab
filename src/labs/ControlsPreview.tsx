import { useState } from 'react';
import { ParameterField } from '../ui/ParameterField';
import { Metric } from '../ui/Metric';
import { SimulationToolbar, type SimulationStatus } from '../ui/SimulationToolbar';

const initialHead = 45;
const initialGate = 0.7;
const demoStep = 0.002;

export function ControlsPreview() {
  const [status, setStatus] = useState<SimulationStatus>('ready');
  const [playbackSpeed, setPlaybackSpeed] = useState(1);
  const [steps, setSteps] = useState(0);
  const [head, setHead] = useState(initialHead);
  const [gate, setGate] = useState(initialGate);
  const [resetCount, setResetCount] = useState(0);

  function reset() {
    setStatus('ready');
    setPlaybackSpeed(1);
    setSteps(0);
    setHead(initialHead);
    setGate(initialGate);
    setResetCount(count => count + 1);
  }

  return (
    <section className="controls-preview" aria-labelledby="controls-preview-title">
      <h2 id="controls-preview-title">公共控件演示</h2>
      <p>播放和暂停演示操作状态，单步按默认 2 ms 步长累加演示时间。物理读数将在仿真模型接入后提供。</p>
      <SimulationToolbar
        status={status}
        simulatedTime={steps * demoStep}
        playbackSpeed={playbackSpeed}
        onPlay={() => setStatus('running')}
        onPause={() => setStatus('paused')}
        onStep={() => {
          setStatus('paused');
          setSteps(count => count + 1);
        }}
        onReset={reset}
        onSpeedChange={setPlaybackSpeed}
      />
      <div className="preview-panels">
        <section className="control-panel" aria-labelledby="preview-parameters" key={resetCount}>
          <h3 id="preview-parameters">参数控制</h3>
          <ParameterField label="净水头" unit="m" value={head} min={0} max={80} onCommit={setHead} />
          <ParameterField label="导叶目标" unit="1" value={gate} min={0} max={1} onCommit={setGate} />
        </section>
        <section className="control-panel" aria-labelledby="preview-metrics">
          <h3 id="preview-metrics">读数</h3>
          <Metric label="净水头（示例给定）" value={head} unit="m" />
          <Metric label="流量" value={null} unit="m³/s" reason="待水力模型接入" />
        </section>
      </div>
    </section>
  );
}
