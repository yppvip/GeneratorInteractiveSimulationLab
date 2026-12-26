import { useState } from 'react';
import { useSimulation } from '../../application/useSimulation';
import { parameterSchema } from '../../sim/contracts/parameters';
import type { SimulationScene } from '../../sim/contracts/worker';
import type { ModelInputs } from '../../sim/contracts/model';
import { Metric } from '../../ui/Metric';
import { ParameterField } from '../../ui/ParameterField';
import { SimulationToolbar } from '../../ui/SimulationToolbar';
import presets from '../../presets/hydro.json';
import { TurbineScene } from './TurbineScene';
import './hydro.css';

const { netHead, gateCommand, turbineEfficiency, demoDriveTorque, demoCounterTorque, inertiaConstant } = parameterSchema;

export function HydroLab() {
  const [scene, setScene] = useState<SimulationScene>(presets.hydraulic);
  const hydraulic = scene.modelId === presets.hydraulic.modelId;
  const { bridge, clock, status, reason, reset, resetting, lastEvent, frame, runKey } = useSimulation(scene);
  const inputs = frame?.point.context.inputs;
  const data = frame?.data;
  const disabled = !frame || status === 'faulted';
  const schedule = (patch: ModelInputs) => bridge.send({ type: 'schedule', patch });
  const reconfigure = (patch: ModelInputs) => setScene({ ...scene, inputs: { ...inputs, ...patch } });

  return (
    <section className="hydro-lab" aria-label="水轮机工作台">
      <SimulationToolbar
        status={status} simulatedTime={clock?.simulatedTime ?? null}
        playbackSpeed={clock?.playbackSpeed ?? parameterSchema.playbackSpeed.defaultValue}
        resetting={resetting}
        onPlay={() => bridge.send({ type: 'play' })}
        onPause={() => bridge.send({ type: 'pause' })}
        onStep={() => bridge.send({ type: 'step' })}
        onReset={reset}
        onSpeedChange={speed => bridge.send({ type: 'speed', speed })}
      />
      <div className="hydro-modes" role="group" aria-label="实验模式">
        <button aria-pressed={hydraulic} onClick={() => setScene(presets.hydraulic)}>水力计算</button>
        <button aria-pressed={!hydraulic} onClick={() => setScene(presets.rotor)}>独立转子</button>
      </div>
      <p className="hydro-description">
        {hydraulic ? '调整水头和导叶，观察可用轴功率。给定转速用于计算驱动转矩。'
          : '改变驱动和反向扭矩，观察转子速度和动能。演示采用零阻尼，单步推进 2 ms。'}
      </p>
      {reason && <p role="status" className="control-error">{reason}</p>}
      <div className="hydro-grid">
        <section className="control-panel" aria-labelledby="hydro-controls" key={runKey}>
          <h2 id="hydro-controls">参数控制</h2>
          {hydraulic ? <>
            <ParameterField {...netHead} value={inputs?.netHead ?? netHead.defaultValue} disabled={disabled}
              onCommit={value => schedule({ netHead: value })} />
            <ParameterField {...gateCommand} value={inputs?.gateCommand ?? gateCommand.defaultValue} disabled={disabled}
              onCommit={value => schedule({ gateCommand: value })} />
            <input className="gate-slider" type="range" min="0" max="1" step="0.01" aria-label="调节导叶开度"
              value={inputs?.gateCommand ?? gateCommand.defaultValue} disabled={disabled}
              onChange={event => schedule({ gateCommand: Number(event.target.value) })} />
            <ParameterField label="给定转速" unit="rpm" min={125} max={325} disabled={disabled}
              value={inputs?.shaftSpeedCommand ?? parameterSchema.shaftSpeedCommand.defaultValue}
              onCommit={value => schedule({ shaftSpeedCommand: value })} />
            <ParameterField {...turbineEfficiency} value={inputs?.turbineEfficiency ?? turbineEfficiency.defaultValue}
              disabled={disabled} description="修改效率会重新初始化场景。"
              onCommit={value => reconfigure({ turbineEfficiency: value })} />
          </> : <>
            <ParameterField {...demoDriveTorque} label="轴输入扭矩" disabled={disabled}
              value={inputs?.demoDriveTorque ?? 0} onCommit={value => schedule({ demoDriveTorque: value })} />
            <ParameterField {...demoCounterTorque} label="反向扭矩" disabled={disabled}
              value={inputs?.demoCounterTorque ?? 0} onCommit={value => schedule({ demoCounterTorque: value })} />
            <ParameterField {...inertiaConstant} disabled={disabled} description="修改惯量会重新初始化场景。"
              value={inputs?.inertiaConstant ?? inertiaConstant.defaultValue}
              onCommit={value => reconfigure({ inertiaConstant: value })} />
          </>}
          {lastEvent && <p role="status" className="control-hint">
            {lastEvent.status === 'accepted' && '参数已入队'}
            {lastEvent.status === 'applied' && `${hydraulic ? '参数' : '扭矩'}已在 tick ${lastEvent.appliedTick} 生效`}
            {lastEvent.status === 'rejected' && lastEvent.reason}
          </p>}
        </section>
        <section className="hydro-visual" aria-label="水轮机示意">
          {frame && <TurbineScene frame={frame} hydraulic={hydraulic} />}
          <p>{hydraulic ? '导叶角度随开度变化，水流速度随流量变化。' : '橙色指针表示转子机械角。'}</p>
        </section>
        <section className="control-panel hydro-readings" aria-labelledby="hydro-readings" data-tick={frame?.tick}>
          <h2 id="hydro-readings">{hydraulic ? '读数' : '转子读数'}</h2>
          {hydraulic ? <>
            <Metric label="有效水头" value={data?.turbineHead ?? null} unit="m" />
            <Metric label="流量" value={data?.flow ?? null} unit="m³/s" />
            <Metric label="水力功率" value={data?.hydraulicPower ?? null} unit="MW" precision={6} />
            <Metric label="可用轴功率" value={data?.mechanicalPower ?? null} unit="MW" precision={7} />
            <Metric label="驱动转矩" value={data?.mechanicalTorque ?? null} unit="N·m" precision={2} />
            <Metric label="功率损失" value={frame ? Number(frame.point.algebraic.powerLoss) : null} unit="MW" precision={7} />
          </> : <>
            <Metric label="转子速度" value={data?.rotorSpeedPu ?? null} unit="pu" precision={6} />
            <Metric label="转速" value={data?.shaftSpeed ?? null} unit="rpm" />
            <Metric label="动能" value={data?.kineticEnergy ?? null} unit="MJ" precision={6} />
            <Metric label="转子机械角" value={data?.rotorAngle ?? null} unit="rad" precision={6} />
            <Metric label="转动惯量" value={data?.shaftInertia ?? null} unit="kg·m²" />
          </>}
        </section>
      </div>
    </section>
  );
}
