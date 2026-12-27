import { useState } from 'react';
import { useSimulation } from '../../application/useSimulation';
import type { ModelInputs } from '../../sim/contracts/model';
import { defaultBaseParameters, parameterSchema, type ParameterInputs } from '../../sim/contracts/parameters';
import type { SimulationScene } from '../../sim/contracts/worker';
import { LabToolbar } from '../../ui/LabToolbar';
import { CapabilityPanel } from '../../ui/charts/CapabilityPanel';
import { Metric } from '../../ui/Metric';
import { ParameterField } from '../../ui/ParameterField';
import { PhaseWaveform } from '../../ui/charts/PhaseWaveform';
import { PhasorPlot } from '../../ui/charts/PhasorPlot';
import { PowerTriangle } from '../../ui/charts/PowerTriangle';
import { createPerUnitBase, phasorFromPerUnit } from '../../sim/math/perUnit';
import preset from '../../presets/fixed-speed-load.json';
import './sync.css';

const {
  loadResistance, loadInductiveReactance, loadCapacitiveReactance, fieldCurrentCommand,
  shaftSpeedCommand, statorResistance, synchronousReactance,
} = parameterSchema;
const base = createPerUnitBase(defaultBaseParameters);

export function FixedSpeedLoadLab() {
  const [scene, setScene] = useState<SimulationScene>(preset as SimulationScene);
  const simulation = useSimulation(scene, true);
  const { bridge, frame, lastEvent, status, runKey } = simulation;
  const inputs = frame?.point.context.inputs;
  const data = frame?.data;
  const branch = inputs?.loadBranch ?? 'R';
  const disabled = !frame || status === 'faulted';
  const schedule = (patch: ModelInputs) => bridge.send({ type: 'schedule', patch });
  const reconfigure = (patch: ModelInputs) => setScene({ ...scene, inputs: { ...inputs, ...patch } });
  const rated = data?.synchronousSpeed ?? shaftSpeedCommand.defaultValue;
  return (
    <section aria-label="恒速三相负载实验">
      <LabToolbar simulation={simulation} />
      <p>理想驱动保持给定转速。所需轴功率为机端有功与电枢铜损之和，水轮机可用功率在水力台单独计算。</p>
      <div className="lab-grid">
        <section className="control-panel" aria-labelledby="load-inputs" key={runKey}>
          <h2 id="load-inputs">星形串联支路</h2>
          <label className="branch-selector">负载类型
            <select value={branch} disabled={disabled}
              onChange={event => schedule({ loadBranch: event.target.value as ParameterInputs['loadBranch'] })}>
              <option value="open">开路</option>
              <option value="R">R · 电阻</option>
              <option value="RL">R–L · 感性</option>
              <option value="RC">R–C · 容性</option>
            </select>
          </label>
          {branch !== 'open' && <ParameterField {...loadResistance} disabled={disabled}
            value={inputs?.loadResistance ?? loadResistance.defaultValue} onCommit={value => schedule({ loadResistance: value })} />}
          {branch === 'RL' && <ParameterField {...loadInductiveReactance} disabled={disabled}
            value={inputs?.loadInductiveReactance ?? loadInductiveReactance.defaultValue}
            onCommit={value => schedule({ loadInductiveReactance: value })} />}
          {branch === 'RC' && <ParameterField {...loadCapacitiveReactance} disabled={disabled}
            value={inputs?.loadCapacitiveReactance ?? loadCapacitiveReactance.defaultValue}
            onCommit={value => schedule({ loadCapacitiveReactance: value })} />}
          <ParameterField label={shaftSpeedCommand.label} unit={shaftSpeedCommand.unit}
            min={branch === 'open' ? 0 : 0.5 * rated} max={branch === 'open' ? 2 * rated : 1.3 * rated}
            value={inputs?.shaftSpeedCommand ?? rated} disabled={disabled}
            onCommit={value => schedule({ shaftSpeedCommand: value })} />
          <ParameterField {...fieldCurrentCommand} disabled={disabled}
            value={inputs?.fieldCurrentCommand ?? fieldCurrentCommand.defaultValue}
            onCommit={value => schedule({ fieldCurrentCommand: value })} />
          {lastEvent && <p role="status" className="control-hint">
            {lastEvent.status === 'accepted' && '参数已入队'}
            {lastEvent.status === 'applied' && `参数已在 tick ${lastEvent.appliedTick} 生效`}
            {lastEvent.status === 'rejected' && lastEvent.reason}
          </p>}
        </section>
        <section className="control-panel" aria-labelledby="load-meter" data-tick={frame?.tick}>
          <h2 id="load-meter">机端读数</h2>
          <Metric label="基波频率" unit="Hz" value={data?.machineFrequency ?? null} />
          <Metric label="线电压有效值" unit="V" value={data?.terminalLineRms ?? null} />
          <Metric label="线电流有效值" unit="A" value={frame ? Number(frame.point.algebraic.currentRms) : null} />
          <Metric label="机端有功" unit="MW" value={data?.activePower ?? null} precision={6} />
          <Metric label="机端无功" unit="Mvar" value={data?.reactivePower ?? null} precision={6} />
          <Metric label="视在功率" unit="MVA" value={data?.apparentPower ?? null} precision={6} />
          <Metric label="功率因数" unit="1" value={data?.powerFactor ?? null} reason="视在功率过低" />
        </section>
        <section className="control-panel lab-readings" aria-labelledby="load-drive" data-tick={frame?.tick}>
          <h2 id="load-drive">理想驱动</h2>
          <Metric label="所需轴功率" unit="MW" value={data?.electromagneticPower ?? null} precision={6} />
          <Metric label="电枢铜损" unit="MW" value={frame ? Number(frame.point.algebraic.copperLoss) : null} precision={6} />
          <Metric label="电磁转矩" unit="N·m" value={data?.electromagneticTorque ?? null} precision={2} />
          <div className="nameplate">
            <h3>铭牌工况</h3>
            <p>10 MVA · 6.3 kV · 50 Hz</p>
            <p>12 对极 · 250 rpm</p>
            <ParameterField {...statorResistance} disabled={disabled} description="修改后复位"
              value={inputs?.statorResistance ?? statorResistance.defaultValue}
              onCommit={value => reconfigure({ statorResistance: value })} />
            <ParameterField {...synchronousReactance} disabled={disabled} description="修改后复位"
              value={inputs?.synchronousReactance ?? synchronousReactance.defaultValue}
              onCommit={value => reconfigure({ synchronousReactance: value })} />
          </div>
        </section>
      </div>
      {frame && data && <section className="load-charts" aria-label="机端电量图表" key={runKey} data-tick={frame.tick}>
        <PhasorPlot voltage={data.terminalVoltage!} current={data.terminalCurrent!}
          voltageCurrentPhase={data.voltageCurrentPhase ?? null} />
        <PowerTriangle activePower={data.activePower!} reactivePower={data.reactivePower!}
          apparentPower={data.apparentPower!} powerFactor={data.powerFactor ?? null} />
        <PhaseWaveform quantity="电压" phasor={phasorFromPerUnit(data.terminalVoltage!, base.phaseVoltageBase)}
          referenceRad={Number(frame.point.algebraic.referenceAngle)} frequencyHz={data.machineFrequency!}
          simulatedTime={frame.point.time} tick={frame.tick} />
        <PhaseWaveform quantity="电流" phasor={phasorFromPerUnit(data.terminalCurrent!, base.currentBase)}
          referenceRad={Number(frame.point.algebraic.referenceAngle)} frequencyHz={data.machineFrequency!}
          simulatedTime={frame.point.time} tick={frame.tick} />
      </section>}
      <CapabilityPanel frame={frame} key={runKey + '-capability'} />
    </section>
  );
}
