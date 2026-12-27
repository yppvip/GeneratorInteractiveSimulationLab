import { useSimulation } from '../../application/useSimulation';
import { cageScene } from '../../models/induction/cageModel';
import { parameterSchema } from '../../sim/contracts/parameters';
import { magnitude, type Complex } from '../../sim/math/complex';
import { LabToolbar } from '../../ui/LabToolbar';
import { Metric } from '../../ui/Metric';
import { ParameterField } from '../../ui/ParameterField';
import { TerminalCharts } from '../../ui/charts/TerminalCharts';
import { TrendPanel } from '../../ui/charts/TrendPanel';
import { SlipScene } from './SlipScene';
import './induction.css';

export function InductionLab() {
  const simulation = useSimulation(cageScene, true);
  const { bridge, frame, lastEvent, status, runKey } = simulation;
  const disabled = !frame || status === 'faulted';
  const data = frame?.data;
  const ns = data?.synchronousSpeed ?? 1500;
  const min = 0.9 * ns;
  const max = ns * 11 / 10;
  const speed = data?.shaftSpeed ?? parameterSchema.inductionSpeedCommand.defaultValue;
  const setSpeed = (value: number) => bridge.send({ type: 'schedule', patch: { inductionSpeedCommand: value } });
  const direction = data?.activePower === undefined ? '' : data.activePower > 0 ? '送出有功' : data.activePower < 0 ? '吸收有功' : '零有功';
  return (
    <section aria-label="鼠笼异步机实验">
      <LabToolbar simulation={simulation} />
      <p className="lab-description">强网直连 · 每相 T 型稳态电路。机端送出为正，吸收为负。</p>
      <div className="lab-grid induction-grid">
        <section className="control-panel" aria-label="转速控制" key={runKey}>
          <h2>转速控制</h2>
          <ParameterField {...parameterSchema.inductionSpeedCommand} min={min} max={max}
            value={speed} disabled={disabled} onCommit={setSpeed} />
          <input className="induction-slider" type="range" min={min} max={max} step="1"
            aria-label="调节异步机转速" value={Math.round(speed)} disabled={disabled}
            onChange={event => setSpeed(Number(event.target.value))} />
          <div className="induction-speeds" role="group" aria-label="转速预设">
            {[0.98, 1, 1.02].map(ratio => (
              <button key={ratio} disabled={disabled} aria-pressed={speed === ns * ratio}
                onClick={() => setSpeed(ns * ratio)}>{ns * ratio} rpm</button>
            ))}
          </div>
          {lastEvent && <p role="status" className="control-hint">
            {lastEvent.status === 'accepted' && '转速命令已入队'}
            {lastEvent.status === 'applied' && '转速已在 tick ' + lastEvent.appliedTick + ' 生效'}
            {lastEvent.status === 'rejected' && lastEvent.reason}
          </p>}
          <div className="induction-base">
            <h3>电网与机组</h3>
            <p>{data?.machineFrequency} Hz · {frame?.point.context.inputs.polePairs} 对极</p>
            <p>{data?.terminalLineRms?.toFixed(0)} V · {frame?.point.context.inputs.basePower} MVA 基准</p>
          </div>
        </section>
        {frame && <SlipScene frame={frame} />}
        <section className="control-panel lab-readings" aria-label="滑差与功率" data-tick={frame?.tick}>
          <h2>{direction} {data && '· 吸收无功'}</h2>
          <Metric label="同步转速" value={data?.synchronousSpeed ?? null} unit="rpm" />
          <Metric label="滑差" value={data?.slip ?? null} unit="1" precision={6} />
          <Metric label="转子频率" value={data?.rotorFrequency ?? null} unit="Hz" precision={5} />
          <Metric label="折算转子电流" value={data ? magnitude(data.referredRotorCurrent!) : null} unit="pu" precision={6} />
          <Metric label="磁化电流" value={frame ? magnitude(frame.point.algebraic.magnetizingCurrent as Complex) : null}
            unit="pu" precision={6} />
          <Metric label="机端有功" value={data?.activePower ?? null} unit="MW" precision={6} />
          <Metric label="机端无功" value={data?.reactivePower ?? null} unit="Mvar" precision={6} />
        </section>
      </div>
      {frame && data && <>
        <section className="control-panel induction-balance" aria-label="功率账本" data-tick={frame.tick}>
          <Metric label="气隙功率" value={data.airGapPower!} unit="pu" precision={6} />
          <Metric label="定子铜损" value={Number(frame.point.algebraic.statorCopperLoss)} unit="pu" precision={6} />
          <Metric label="转子铜损" value={data.rotorCopperLoss!} unit="pu" precision={6} />
          <Metric label="机械转换功率" value={data.convertedPower!} unit="pu" precision={6} />
          <Metric label="磁化无功需求" value={Number(frame.point.algebraic.magnetizingReactivePower)} unit="pu" precision={6} />
          <p>气隙功率以定子流向转子为正，机械转换功率以电动输出为正。</p>
        </section>
        <TerminalCharts key={runKey} frame={frame} referenceRad={data.gridPhase!} />
      </>}
      <TrendPanel simulation={simulation} modelId={cageScene.modelId} />
    </section>
  );
}
