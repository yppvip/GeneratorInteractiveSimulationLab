import { useEffect, useState, useSyncExternalStore } from 'react';
import { SimBridge } from '../application/simBridge';
import { parameterSchema } from '../sim/contracts/parameters';
import { ParameterField } from '../ui/ParameterField';
import { Metric } from '../ui/Metric';
import { SimulationToolbar } from '../ui/SimulationToolbar';

const { netHead, gateCommand, demoDriveTorque, playbackSpeed: speed } = parameterSchema;
const initialHead: number = netHead.defaultValue;
const initialGate: number = gateCommand.defaultValue;

export function ControlsPreview() {
  const [bridge] = useState(() => new SimBridge());
  const { current, lastEvent, error, disconnected, resetting } = useSyncExternalStore(
    bridge.subscribe, bridge.getSnapshot, bridge.getSnapshot,
  );
  useEffect(() => bridge.connect(), [bridge]);
  const clock = current?.clock;
  const frame = current?.frame;
  const status = disconnected ? 'faulted' : clock?.status ?? 'loading';
  const reason = error ?? current?.diagnostic?.reason
    ?? (clock?.reasonCode === 'hidden' || clock?.reasonCode === 'wall-lag' ? clock.reason : null);
  const [head, setHead] = useState(initialHead);
  const [gate, setGate] = useState(initialGate);
  const [resetCount, setResetCount] = useState(0);

  function reset() {
    if (disconnected) bridge.connect();
    else bridge.send({ type: 'reset' });
    setHead(initialHead);
    setGate(initialGate);
    setResetCount(count => count + 1);
  }

  return (
    <section className="controls-preview" aria-labelledby="controls-preview-title">
      <h2 id="controls-preview-title">恒扭矩转子演示</h2>
      <p>调整轴输入扭矩，观察转子速度和动能。演示采用零阻尼、惯量常数 3 s，单步推进 2 ms。</p>
      <SimulationToolbar
        status={status}
        simulatedTime={clock?.simulatedTime ?? null}
        playbackSpeed={clock?.playbackSpeed ?? speed.defaultValue}
        resetting={resetting}
        onPlay={() => bridge.send({ type: 'play' })}
        onPause={() => bridge.send({ type: 'pause' })}
        onStep={() => bridge.send({ type: 'step' })}
        onReset={reset}
        onSpeedChange={value => bridge.send({ type: 'speed', speed: value })}
      />
      {reason && <p role="status">{reason}</p>}
      <div className="preview-panels">
        <section className="control-panel" aria-labelledby="torque-control">
          <h3 id="torque-control">转子控制</h3>
          <ParameterField
            key={resetCount}
            label="轴输入扭矩"
            unit={demoDriveTorque.unit}
            min={demoDriveTorque.min}
            max={demoDriveTorque.max}
            description="转子速度超出 0.50～1.30 pu 时停止计算。"
            value={frame?.point.context.inputs.demoDriveTorque ?? 0}
            disabled={!frame || status === 'faulted'}
            onCommit={value => bridge.send({ type: 'schedule', patch: { demoDriveTorque: value } })}
          />
          {lastEvent && <p role="status" className="control-hint">
            {lastEvent.status === 'accepted' && '扭矩命令已入队'}
            {lastEvent.status === 'applied' && `扭矩已在 tick ${lastEvent.appliedTick} 生效`}
            {lastEvent.status === 'rejected' && lastEvent.reason}
          </p>}
        </section>
        <section className="control-panel" aria-labelledby="rotor-readings">
          <h3 id="rotor-readings">转子读数</h3>
          <Metric label="转子速度" value={frame?.data.rotorSpeedPu ?? null} unit="pu" precision={6} />
          <Metric label="动能" value={frame?.data.kineticEnergy ?? null} unit="MJ" precision={6} />
          <Metric label="转子机械角" value={frame?.data.rotorAngle ?? null} unit="rad" precision={6} />
        </section>
      </div>
      <div className="preview-panels">
        <section className="control-panel" aria-labelledby="preview-parameters" key={resetCount}>
          <h3 id="preview-parameters">水力参数示例</h3>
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
