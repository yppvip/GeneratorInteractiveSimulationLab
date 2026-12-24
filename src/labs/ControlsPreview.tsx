import { useState } from 'react';
import { parameterSchema } from '../sim/contracts/parameters';
import { ParameterField } from '../ui/ParameterField';
import { Metric } from '../ui/Metric';
import { SimulationToolbar, type SimulationStatus } from '../ui/SimulationToolbar';

const { netHead, gateCommand, simulationStep, playbackSpeed: speed } = parameterSchema;
const initialHead: number = netHead.defaultValue;
const initialGate: number = gateCommand.defaultValue;
const demoStep = simulationStep.defaultValue / 1000;

export function ControlsPreview() {
  const [status, setStatus] = useState<SimulationStatus>('ready');
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(speed.defaultValue);
  const [steps, setSteps] = useState(0);
  const [head, setHead] = useState(initialHead);
  const [gate, setGate] = useState(initialGate);
  const [resetCount, setResetCount] = useState(0);

  function reset() {
    setStatus('ready');
    setPlaybackSpeed(speed.defaultValue);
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
          <ParameterField label={netHead.label} unit={netHead.unit} value={head} min={netHead.min} max={netHead.max} onCommit={setHead} />
          <ParameterField label={gateCommand.label} unit={gateCommand.unit} value={gate} min={gateCommand.min} max={gateCommand.max} onCommit={setGate} />
        </section>
        <section className="control-panel" aria-labelledby="preview-metrics">
          <h3 id="preview-metrics">读数</h3>
          <Metric label="净水头（示例给定）" value={head} unit={netHead.unit} />
          <Metric label={parameterSchema.flow.label} value={null} unit={parameterSchema.flow.unit} reason="待水力模型接入" />
        </section>
      </div>
    </section>
  );
}
