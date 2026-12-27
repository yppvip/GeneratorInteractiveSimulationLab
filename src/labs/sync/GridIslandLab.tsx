import { useState } from 'react';
import { useSimulation } from '../../application/useSimulation';
import type { ModelInputs } from '../../sim/contracts/model';
import { parameterSchema, type ParameterInputs } from '../../sim/contracts/parameters';
import type { SimulationScene } from '../../sim/contracts/worker';
import { LabToolbar } from '../../ui/LabToolbar';
import { Metric } from '../../ui/Metric';
import { ParameterField } from '../../ui/ParameterField';
import { TrendPanel } from '../../ui/charts/TrendPanel';
import { CapabilityPanel } from '../../ui/charts/CapabilityPanel';
import { SyncScope } from './SyncScope';

const { fieldCurrentCommand, shaftSpeedCommand, demoDriveTorque, gateCommand, loadResistance,
  gridFrequency, gridLineVoltage } = parameterSchema;

export function GridIslandLab({ grid }: { grid: boolean }) {
  const [scene, setScene] = useState<SimulationScene>(() => grid
    ? { modelId: 'sync-grid', modelVersion: '1', inputs: { gridInitialPhase: -Math.PI / 36 } }
    : { modelId: 'sync-island', modelVersion: '1', inputs: { loadBranch: 'R' } });
  const simulation = useSimulation(scene, true);
  const { bridge, frame, status, lastEvent, runKey } = simulation;
  const data = frame?.data;
  const inputs = frame?.point.context.inputs;
  const closed = data?.breakerClosed === true;
  const disabled = !frame || status === 'faulted';
  const schedule = (patch: ModelInputs) => bridge.send({ type: 'schedule', patch });
  const configure = (patch: ModelInputs) => setScene({ ...scene, inputs: { ...scene.inputs, ...patch } });
  return (
    <>
      <LabToolbar simulation={simulation} />
      <div className="lab-grid">
        <section className="control-panel" aria-labelledby="network-controls" key={runKey}>
          <h2 id="network-controls">{grid ? '并网控制' : '孤网控制'}</h2>
          {grid ? <>
            <label className="branch-selector">源侧相序
              <select disabled={disabled || closed} value={inputs?.sourcePhaseSequence ?? 'ABC'}
                onChange={event => configure({ sourcePhaseSequence: event.target.value as ParameterInputs['sourcePhaseSequence'] })}>
                <option value="ABC">ABC</option><option value="ACB">ACB</option>
              </select>
            </label>
            <ParameterField {...gridFrequency} disabled={disabled || closed} description="修改后复位"
              value={inputs?.gridFrequency ?? gridFrequency.defaultValue} onCommit={value => configure({ gridFrequency: value })} />
            <ParameterField {...gridLineVoltage} disabled={disabled || closed} description="修改后复位"
              value={inputs?.gridLineVoltage ?? gridLineVoltage.defaultValue} onCommit={value => configure({ gridLineVoltage: value })} />
            <ParameterField {...shaftSpeedCommand} disabled={disabled || closed} min={0} max={500}
              value={data?.shaftSpeed ?? shaftSpeedCommand.defaultValue} onCommit={value => schedule({ shaftSpeedCommand: value })} />
          </> : <>
            <label className="branch-selector">孤网负载
              <select disabled={disabled} value={inputs?.loadBranch ?? 'R'}
                onChange={event => schedule({ loadBranch: event.target.value as ParameterInputs['loadBranch'] })}>
                <option value="open">开路</option><option value="R">电阻 R</option>
                <option value="RL">感性 R–L</option><option value="RC">容性 R–C</option>
              </select>
            </label>
            <ParameterField {...loadResistance} disabled={disabled || inputs?.loadBranch === 'open'}
              value={inputs?.loadResistance ?? loadResistance.defaultValue} onCommit={value => schedule({ loadResistance: value })} />
            <ParameterField {...gateCommand} disabled={disabled} value={data?.gateOpening ?? gateCommand.defaultValue}
              onCommit={value => schedule({ gateCommand: value })} />
          </>}
          <ParameterField {...fieldCurrentCommand} disabled={disabled} value={inputs?.fieldCurrentCommand ?? fieldCurrentCommand.defaultValue}
            onCommit={value => schedule({ fieldCurrentCommand: value })} />
          {grid && <>
            <ParameterField {...demoDriveTorque} disabled={disabled || !closed} value={inputs?.demoDriveTorque ?? 0}
              onCommit={value => schedule({ demoDriveTorque: value })} />
            <button className="breaker-control" disabled={disabled}
              onClick={() => schedule({ breakerCommand: closed ? 'open' : 'close' })}>{closed ? '分闸' : '合闸'}</button>
          </>}
          {lastEvent && <p role="status" className="control-hint">
            {lastEvent.status === 'accepted' && '命令已入队'}
            {lastEvent.status === 'applied' && '命令已在 tick ' + lastEvent.appliedTick + ' 生效'}
            {lastEvent.status === 'rejected' && lastEvent.reason}
          </p>}
        </section>
        {grid && frame ? <SyncScope frame={frame} /> : <section className="control-panel" data-tick={frame?.tick}>
          <h2>{grid ? '同期表' : '孤网功率平衡'}</h2>
          {!grid && <>
            <Metric label="导叶开度" value={data?.gateOpening ?? null} unit="pu" precision={6} />
            <Metric label="轴功率" value={data?.mechanicalPower ?? null} unit="MW" precision={6} />
            <Metric label="电磁功率" value={data?.electromagneticPower ?? null} unit="MW" precision={6} />
            <Metric label="加速功率" value={frame ? Number(frame.point.algebraic.acceleratingPowerPu) : null} unit="pu" precision={6} />
          </>}
        </section>}
        <section className="control-panel lab-readings" aria-labelledby="network-meter" data-tick={frame?.tick}>
          <h2 id="network-meter">{grid ? (closed ? '断路器已闭合' : '断路器已断开') : '孤网机端'}</h2>
          <Metric label="基波频率" value={data?.machineFrequency ?? null} unit="Hz" />
          <Metric label="机端线电压" value={data?.terminalLineRms ?? null} unit="V" />
          <Metric label="机端有功" value={data?.activePower ?? null} unit="MW" precision={6} />
          <Metric label="机端无功" value={data?.reactivePower ?? null} unit="Mvar" precision={6} />
          {grid && <>
            <Metric label="母线频率" value={inputs?.gridFrequency ?? null} unit="Hz" />
            <Metric label="母线线电压" value={inputs ? inputs.gridLineVoltage! * inputs.baseLineVoltage! * 1000 : null} unit="V" />
            <Metric label="母线有功" value={frame ? Number(frame.point.algebraic.gridActivePower) : null} unit="MW" precision={6} />
            <Metric label="母线无功" value={frame ? Number(frame.point.algebraic.gridReactivePower) : null} unit="Mvar" precision={6} />
          </>}
        </section>
      </div>
      <TrendPanel simulation={simulation} modelId={scene.modelId} />
      <CapabilityPanel frame={frame} key={runKey} />
      {grid && <p className="control-hint">圆转子 · 平衡基波相量。开路时源侧恒速，合闸后由轴转矩驱动。功率跳变按相量重算，省略开关冲击和时延。</p>}
    </>
  );
}
