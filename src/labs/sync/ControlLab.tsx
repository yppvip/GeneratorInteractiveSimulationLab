import { useState } from 'react';
import { useSimulation } from '../../application/useSimulation';
import presets from '../../presets/dynamics.json';
import { guides } from '../../presets/experiments';
import type { ModelFrame, ModelInputs } from '../../sim/contracts/model';
import { parameterSchema, type ParameterInputs } from '../../sim/contracts/parameters';
import { LabToolbar } from '../../ui/LabToolbar';
import { EnergyFlow } from '../../ui/EnergyFlow';
import { SectionView } from '../hydro/SectionView';
import { Metric } from '../../ui/Metric';
import { ParameterField } from '../../ui/ParameterField';
import { TrendPanel } from '../../ui/charts/TrendPanel';
import { CapabilityPanel } from '../../ui/charts/CapabilityPanel';
import { disturbancePatches } from './disturbances';
import { ExcitationDiagram, fieldCommandAmps } from './ExcitationDiagram';
import './control.css';

type Preset = keyof typeof presets;
const names: Record<Preset, string> = {
  manual: '孤网 · 手动控制',
  pid: '孤网 · PID + AVR',
  droop: '孤网 · 短水柱调差',
  oscillating: '孤网 · 长水柱振荡对照',
  release: '孤网 · 无阻尼甩负荷',
  grid: '并网 · 调差 + AVR',
};
const { gateCommand, speedReference, fieldCurrentCommand, voltageReference } = parameterSchema;

function gateLimitMessage(frame: ModelFrame) {
  const { algebraic, context: { inputs } } = frame.point;
  if (Number(algebraic.rawTarget) > 1) return '导叶开度上限';
  if (Number(algebraic.rawTarget) < Number(algebraic.minimum)) return '导叶开度下限';
  if (Number(algebraic.requestedRate) > inputs.gateOpenRate!) return '导叶开启限速';
  if (Number(algebraic.requestedRate) < -inputs.gateCloseRate!) return '导叶关闭限速';
  return '';
}

function ControlSettings({ frame, disabled, schedule }: {
  frame: ModelFrame;
  disabled: boolean;
  schedule: (patch: ModelInputs) => void;
}) {
  const { inputs, discrete } = frame.point.context;
  const manualGate = inputs.governorMode === 'manual';
  const manualField = inputs.avrMode === 'manual';
  return (
    <section className="control-panel" aria-labelledby="controller-heading" data-tick={frame.tick}>
      <h2 id="controller-heading">控制器</h2>
      <label className="branch-selector">调速模式
        <select disabled={disabled} value={inputs.governorMode}
          onChange={event => schedule({ governorMode: event.target.value as ParameterInputs['governorMode'] })}>
          <option value="manual">手动</option>
          <option value="droop">调差</option>
          {!discrete.closed && <option value="pid">PID</option>}
        </select>
      </label>
      {manualGate
        ? <ParameterField {...gateCommand} min={0.05} disabled={disabled}
          value={Number(Number(discrete.gateCommand).toFixed(6))}
          onCommit={value => schedule({ gateCommand: value })} />
        : <ParameterField {...speedReference} disabled={disabled} value={inputs.speedReference!}
          onCommit={value => schedule({ speedReference: value })} />}
      <label className="branch-selector">励磁模式
        <select disabled={disabled} value={inputs.avrMode}
          onChange={event => schedule({ avrMode: event.target.value as ParameterInputs['avrMode'] })}>
          <option value="manual">手动</option>
          <option value="auto">自动 AVR</option>
        </select>
      </label>
      {manualField
        ? <ParameterField {...fieldCurrentCommand} disabled={disabled} value={Number(discrete.fieldCurrentCommand)}
          onCommit={value => schedule({ fieldCurrentCommand: value })} />
        : <ParameterField {...voltageReference} label="AVR 参考电压" disabled={disabled}
          value={inputs.voltageReference ?? Number(Number(discrete.voltageReference).toFixed(6))}
          onCommit={value => schedule({ voltageReference: value })} />}
    </section>
  );
}

function ControlReadings({ frame, faulted }: { frame: ModelFrame; faulted: boolean }) {
  const { data, point: { algebraic: a, context: { inputs, discrete } } } = frame;
  const fieldLimit = Number(a.fieldLimit);
  const gateLimit = gateLimitMessage(frame);
  return (
    <>
      <section className="control-panel control-response" aria-labelledby="response-heading" data-tick={frame.tick}>
        <h2 id="response-heading">{faulted ? '最后有效读数' : '动态响应'}</h2>
        <div className="control-primary">
          <Metric label="基波频率" value={data.machineFrequency!} unit="Hz" />
          <Metric label="机端线电压" value={data.terminalLineRms!} unit="V" precision={1} />
        </div>
        <div className="control-gauge">
          <Metric label="导叶开度" value={data.gateOpening!} unit="pu" precision={6} />
          <meter min="0" max="1" value={data.gateOpening} aria-label="实际导叶开度" />
          <p>目标 {Number(a.target).toFixed(6)} pu</p>
          {inputs.governorMode === 'pid' && <p>调速积分 {data.govIntegral!.toFixed(6)} s·pu</p>}
          {inputs.governorMode === 'droop' && <p>调差系数 {inputs.governorDroop!.toFixed(2)} pu</p>}
          {gateLimit && <p className="control-limit" role="status">{gateLimit}</p>}
        </div>
        <div className="control-gauge">
          <Metric label="场电流" value={data.fieldCurrent!} unit="A" />
          <meter min="0" max="200" value={data.fieldCurrent} aria-label="实际场电流" />
          <p>指令 {fieldCommandAmps(frame).toFixed(3)} A</p>
          {inputs.avrMode === 'auto' && <p>滤波电压 {data.voltageMeasured!.toFixed(6)} pu</p>}
          {fieldLimit !== 0 && <p className="control-limit" role="status">{fieldLimit > 0 ? '励磁上限 200 A' : '励磁下限 0 A'}</p>}
        </div>
      </section>
      <section className="control-panel lab-readings" aria-labelledby="power-heading" data-tick={frame.tick}>
        <h2 id="power-heading">水力与电气量</h2>
        <Metric label="流量" value={data.flow!} unit="m³/s" />
        <Metric label="有效水头" value={data.turbineHead!} unit="m" />
        <Metric label="轴功率" value={data.mechanicalPower!} unit="MW" />
        <Metric label="电磁功率" value={data.electromagneticPower!} unit="MW" />
        <Metric label="机端有功" value={data.activePower!} unit="MW" />
        <Metric label="机端无功" value={data.reactivePower!} unit="Mvar" />
        {discrete.closed && <>
          <Metric label="功角" value={Number(a.powerAngle)} unit="rad" precision={6} />
          <Metric label="母线有功" value={Number(a.gridActivePower)} unit="MW" />
        </>}
      </section>
    </>
  );
}

function DynamicWorkbench({ preset }: { preset: Preset }) {
  const presetId = 'sync-dynamic:' + preset;
  const scene = guides[presetId].scene;
  const simulation = useSimulation(scene, true);
  const { bridge, frame, lastEvent, status, runKey } = simulation;
  const disabled = !frame || status === 'faulted';
  const inputs = frame?.point.context.inputs;
  const grid = inputs?.connectionMode === 'grid';
  const open = inputs?.loadBranch === 'open';
  const schedule = (patch: ModelInputs) => bridge.send({ type: 'schedule', patch });
  return (
    <>
      <LabToolbar simulation={simulation} presetId={presetId} />
      {frame && <>
        <div className="control-actions" role="group" aria-label="动态扰动" data-tick={frame.tick}>
          {grid ? <>
            <button disabled={disabled || inputs.demoDriveTorque === disturbancePatches.gridTorqueStep.demoDriveTorque}
              onClick={() => schedule(disturbancePatches.gridTorqueStep)}>转矩阶跃 +0.05 pu</button>
            <button disabled={disabled || inputs.demoDriveTorque === disturbancePatches.gridOverload.demoDriveTorque}
              onClick={() => schedule(disturbancePatches.gridOverload)}>过载 +1.5 pu</button>
            <span>附加转矩 {inputs.demoDriveTorque!.toFixed(2)} pu</span>
          </> : <>
            <button disabled={disabled || open || inputs?.loadResistance === disturbancePatches.loadStep.loadResistance}
              onClick={() => schedule(disturbancePatches.loadStep)}>负荷阶跃</button>
            <button disabled={disabled || open} onClick={() => schedule(disturbancePatches.loadRejection)}>甩负荷</button>
            <span>{open ? '负载已断开' : '负载电阻 ' + inputs?.loadResistance?.toFixed(2) + ' pu'}</span>
          </>}
          {!disabled && lastEvent && <span role="status" className={lastEvent.status === 'rejected' ? 'control-error' : ''}>
            {lastEvent.status === 'accepted' && '命令已入队'}
            {lastEvent.status === 'applied' && '已在 tick ' + lastEvent.appliedTick + ' 生效'}
            {lastEvent.status === 'rejected' && lastEvent.reason}
          </span>}
        </div>
        <div className="lab-grid control-grid" key={runKey}>
          <ControlSettings frame={frame} disabled={disabled} schedule={schedule} />
          <ControlReadings frame={frame} faulted={status === 'faulted'} />
        </div>
        <ExcitationDiagram frame={frame} faulted={status === 'faulted'} />
        <div className="machine-views" key={runKey + '-views'}>
          <SectionView frame={frame} />
          <EnergyFlow frame={frame} />
        </div>
      </>}
      <TrendPanel simulation={simulation} modelId={scene.modelId} />
      <CapabilityPanel frame={frame} key={runKey} />
    </>
  );
}

export function ControlLab() {
  const [preset, setPreset] = useState<Preset>('manual');
  return (
    <section className="dynamic-lab" aria-label="动态控制实验">
      <div className="dynamic-preset">
        <label>动态工况
          <select value={preset} onChange={event => setPreset(event.target.value as Preset)}>
            {Object.entries(names).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
          </select>
        </label>
        <p>切换工况会复位。{preset === 'oscillating' && '长水柱调差在负荷阶跃后会持续振荡。'}
          {preset === 'release' && '甩负荷后转子加速，超速保护将停止仿真。'}
          {preset === 'grid' && '过载会触发失步保护。'}</p>
      </div>
      <DynamicWorkbench key={preset} preset={preset} />
    </section>
  );
}
