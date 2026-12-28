import { useEffect, useState, useSyncExternalStore } from 'react';
import { CompareSession, compareBase, missingIntervals, powerDifference } from '../../application/compareSession';
import type { ModelFrame } from '../../sim/contracts/model';
import { parameterSchema } from '../../sim/contracts/parameters';
import { synchronousSpeedRpm } from '../../sim/math/perUnit';
import { Metric } from '../../ui/Metric';
import { ParameterField } from '../../ui/ParameterField';
import { SimulationToolbar } from '../../ui/SimulationToolbar';
import { SlipScene } from '../induction/SlipScene';
import { MagneticLayers } from '../sync/MagneticScene';
import { CompareCourse } from './CompareCourse';
import './compare.css';

type View = ReturnType<CompareSession['getSnapshot']>;
const { gridFrequency, baseLineVoltage, basePower, simulationStep } = compareBase;
const field = parameterSchema.fieldCurrentCommand;
const speed = parameterSchema.inductionSpeedCommand;

function Machine({ side, view, session }: { side: 'sync' | 'cage'; view: View; session: CompareSession }) {
  const { current, history } = view[side];
  const frame = current!.frame!;
  const { data, tick, point } = frame;
  const { inputs } = point.context;
  const sync = side === 'sync';
  const name = sync ? '同步机' : '鼠笼异步机';
  const ns = synchronousSpeedRpm(gridFrequency, inputs.polePairs!);
  const disabled = view.aligning || !!view.error || (view.lesson && view.lesson.stage !== 'result');
  const gaps = missingIntervals(history, tick, Math.max(view.sync.current!.clock.tick, view.cage.current!.clock.tick));
  const time = (t: number) => (t * simulationStep / 1000).toFixed(3);
  return (
    <section className="control-panel compare-machine" aria-label={name} data-tick={tick}
      data-generation={current!.generation} data-samples={history.samples.length} data-events={history.events.length}>
      <div className="compare-heading">
        <h2>{name}</h2>
        <span>{inputs.polePairs} 对极 · {time(tick)} s</span>
        <button disabled={disabled || view.busy || view.clock.status === 'running'}
          onClick={() => session.reset(side)}>复位{name}</button>
      </div>
      <div className="compare-readings">
        <Metric label="机端有功 P" value={data.activePower!} unit="MW" />
        <Metric label="机端无功 Q" value={data.reactivePower!} unit="Mvar" />
        <Metric label="转速 n" value={data.shaftSpeed!} unit="rpm" />
        <Metric label="同步转速 nₛ" value={ns} unit="rpm" />
        <Metric label="相对转速 n/nₛ" value={data.shaftSpeed! / ns} unit="pu" />
        {sync ? <Metric label="励磁电流" value={data.fieldCurrent!} unit="A" />
          : <Metric label="滑差" value={data.slip! * 100} unit="%" />}
      </div>
      <div className="compare-detail">
        {sync ? <div className="lab-visual">
          <svg viewBox="0 0 340 340" role="img" aria-label="同步机励磁磁场">
            <g transform="translate(170 170)"><MagneticLayers frame={frame} /></g>
          </svg>
        </div> : <SlipScene frame={frame} />}
        <div key={current!.generation}>
          {sync ? <ParameterField {...field} value={inputs.fieldCurrentCommand!} disabled={disabled}
            onCommit={value => session.apply({ sync: { fieldCurrentCommand: value } })} />
            : <ParameterField {...speed} min={ns * 0.9} max={ns * 11 / 10} value={inputs.inductionSpeedCommand!}
              disabled={disabled} onCommit={value => session.apply({ cage: { inductionSpeedCommand: value } })} />}
          <p className="control-hint">{sync ? '改变励磁，观察无功交换与转速响应。' : '改变转速，观察滑差与有功方向。'}</p>
        </div>
      </div>
      {gaps.length > 0 && <p className="compare-gap">重放缺失区间 {gaps.map(([a, b]) => time(a) + '～' + time(b) + ' s').join('、')}</p>}
    </section>
  );
}

function Difference({ sync, cage }: { sync: ModelFrame; cage: ModelFrame }) {
  const delta = powerDifference(sync, cage);
  return delta && <span className="compare-delta">异步机 − 同步机 · ΔP {delta.active.toFixed(3)} MW · ΔQ {delta.reactive.toFixed(3)} Mvar</span>;
}

export function MachineCompare() {
  const [session] = useState(() => new CompareSession());
  const view = useSyncExternalStore(session.subscribe, session.getSnapshot);
  useEffect(() => session.connect(), [session]);
  const { sync, cage, clock, ready, aligned, busy, aligning, error, appliedTick } = view;
  const status = error ? 'faulted' : ready ? clock.status : 'loading';
  const changed = sync.current?.frame?.point.context.inputs.fieldCurrentCommand === 110
    && cage.current?.frame?.point.context.inputs.inductionSpeedCommand === 1500;
  const fieldTarget = changed ? field.defaultValue : 110;
  const speedTarget = changed ? speed.defaultValue : 1500;
  const apply = () => session.apply({
    sync: { fieldCurrentCommand: fieldTarget }, cage: { inductionSpeedCommand: speedTarget },
  });
  return (
    <section className="machine-compare" aria-label="双机对比实验" data-applied-tick={appliedTick ?? undefined}>
      <SimulationToolbar status={status} playbackSpeed={clock.playbackSpeed} blocked={busy || !aligned}
        simulatedTime={aligned ? sync.current!.clock.simulatedTime : null} resetting={busy}
        onPlay={() => session.play()} onPause={() => session.pause()} onStep={() => session.step()}
        onReset={() => session.reset()} onSpeedChange={value => session.setSpeed(value)} />
      <p className="lab-description">共同强网 · {gridFrequency} Hz · {baseLineVoltage} kV · {basePower} MVA 基准 · 机端送出为正，吸收为负</p>
      {error && <p role="alert" className="control-error">{error} 请复位双机。</p>}
      {clock.reasonCode === 'wall-lag' && <p role="alert">{clock.reason}</p>}
      {ready && <>
        <div className="compare-actions">
          {aligned ? <>
            <button onClick={apply} disabled={!!error || (view.lesson && view.lesson.stage !== 'result')}>同步施加 {fieldTarget} A / {speedTarget} rpm</button>
            {appliedTick !== null && <span>双机已在 tick {appliedTick} 生效</span>}
            <Difference sync={sync.current!.frame!} cage={cage.current!.frame!} />
          </> : <>
            <button onClick={() => session.align()} disabled={busy || !!error}>对齐到较晚时刻</button>
            <span>{aligning ? '正在追赶' : '两侧时刻不同，待对齐后比较功率差。'}</span>
          </>}
        </div>
        <CompareCourse session={session} view={view} />
        <div className="compare-grid">
          <Machine side="sync" view={view} session={session} />
          <Machine side="cage" view={view} session={session} />
        </div>
      </>}
    </section>
  );
}
