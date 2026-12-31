import { useState } from 'react';
import { useSimulation } from '../../application/useSimulation';
import { parameterSchema } from '../../sim/contracts/parameters';
import { openCircuit } from '../../presets/experiments';
import { synchronousSpeedRpm } from '../../sim/math/perUnit';
import { LabToolbar } from '../../ui/LabToolbar';
import { CapabilityPanel } from '../../ui/charts/CapabilityPanel';
import { Metric } from '../../ui/Metric';
import { ParameterField } from '../../ui/ParameterField';
import { MagneticScene } from './MagneticScene';
import { WindingDiagram } from './WindingDiagram';
import './sync.css';

const { polePairs, baseFrequency, fieldCurrentCommand, shaftSpeedCommand } = parameterSchema;

export function OpenCircuitLab() {
  const [scene, setScene] = useState(openCircuit);
  const [unfolded, setUnfolded] = useState(false);
  const simulation = useSimulation(scene, true);
  const { frame, bridge, status, lastEvent, runKey } = simulation;
  const inputs = frame?.point.context.inputs;
  const data = frame?.data;
  const disabled = !frame || status === 'faulted';
  const changePoles = (p: number) => {
    const speed = synchronousSpeedRpm(inputs?.baseFrequency ?? baseFrequency.defaultValue, p);
    setScene({ ...scene, inputs: { ...inputs, polePairs: p, shaftSpeedCommand: speed } });
  };
  return (
    <section aria-label="同步机空载实验">
      <LabToolbar simulation={simulation} />
      <p>空载时，转速和极对数决定频率。调节励磁电流，观察磁通和三相感应电压。</p>
      <div className="lab-grid">
        <section className="control-panel" aria-labelledby="sync-inputs" key={runKey}>
          <h2 id="sync-inputs">空载参数</h2>
          <ParameterField {...polePairs} disabled={disabled} value={inputs?.polePairs ?? polePairs.defaultValue}
            description="修改极对数会复位并重算额定转速。" onCommit={changePoles} />
          <ParameterField label={shaftSpeedCommand.label} unit={shaftSpeedCommand.unit} min={0}
            max={2 * (data?.synchronousSpeed ?? shaftSpeedCommand.defaultValue)}
            value={inputs?.shaftSpeedCommand ?? shaftSpeedCommand.defaultValue} disabled={disabled}
            onCommit={value => bridge.send({ type: 'schedule', patch: { shaftSpeedCommand: value } })} />
          <ParameterField {...fieldCurrentCommand} disabled={disabled}
            value={inputs?.fieldCurrentCommand ?? fieldCurrentCommand.defaultValue}
            description="100 A 以上采用教学饱和曲线。"
            onCommit={value => bridge.send({ type: 'schedule', patch: { fieldCurrentCommand: value } })} />
          {lastEvent && <p role="status" className="control-hint">
            {lastEvent.status === 'accepted' && '参数已入队'}
            {lastEvent.status === 'applied' && `参数已在 tick ${lastEvent.appliedTick} 生效`}
            {lastEvent.status === 'rejected' && lastEvent.reason}
          </p>}
        </section>
        <section className="lab-visual" aria-label="磁极与定子绕组">
          <div className="sync-modes" role="group" aria-label="磁场视图">
            <button aria-pressed={!unfolded} onClick={() => setUnfolded(false)}>磁极横截面</button>
            <button aria-pressed={unfolded} onClick={() => setUnfolded(true)}>定子绕组展开</button>
          </div>
          {frame && (unfolded ? <WindingDiagram frame={frame} /> : <>
            <MagneticScene frame={frame} />
            <p>三相标记表示电气相位。切换到展开图可查看相带位置。</p>
          </>)}
        </section>
        <section className="control-panel lab-readings" aria-labelledby="sync-readings" data-tick={frame?.tick}>
          <h2 id="sync-readings">空载读数</h2>
          <Metric label="基波频率" unit="Hz" value={data?.machineFrequency ?? null} />
          <Metric label="每极磁通" unit="Wb" value={data?.poleFlux ?? null} precision={6} />
          <Metric label="相电压有效值" unit="V" value={frame ? Number(frame.point.algebraic.phaseRms) : null} />
          <Metric label="线电压有效值" unit="V" value={data?.terminalLineRms ?? null} />
          <Metric label="机械角" unit="rad" value={data?.rotorAngle ?? null} precision={6} />
          <Metric label="参考相位" unit="rad" value={frame ? Number(frame.point.algebraic.displayPhase) : null} precision={6} />
        </section>
      </div>
      <CapabilityPanel frame={frame} key={runKey} />
    </section>
  );
}
