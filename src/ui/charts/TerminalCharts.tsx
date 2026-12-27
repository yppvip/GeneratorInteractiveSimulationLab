import type { ModelFrame } from '../../sim/contracts/model';
import { defaultBaseParameters } from '../../sim/contracts/parameters';
import { createPerUnitBase, phasorFromPerUnit } from '../../sim/math/perUnit';
import { PhaseWaveform } from './PhaseWaveform';
import { PhasorPlot } from './PhasorPlot';
import { PowerTriangle } from './PowerTriangle';

export function TerminalCharts({ frame, referenceRad }: { frame: ModelFrame; referenceRad: number }) {
  const { data, tick, point } = frame;
  const base = createPerUnitBase({ ...defaultBaseParameters, ...point.context.inputs });
  const wave = { referenceRad, frequencyHz: data.machineFrequency!, simulatedTime: point.time, tick };
  return (
    <section className="load-charts" aria-label="机端电量图表" data-tick={tick}>
      <PhasorPlot voltage={data.terminalVoltage!} current={data.terminalCurrent!}
        voltageCurrentPhase={data.voltageCurrentPhase ?? null} />
      <PowerTriangle activePower={data.activePower!} reactivePower={data.reactivePower!}
        apparentPower={data.apparentPower!} powerFactor={data.powerFactor ?? null}
        reactiveExchange={point.context.inputs.machineKind === 'cage'} />
      <PhaseWaveform {...wave} quantity="电压" phasor={phasorFromPerUnit(data.terminalVoltage!, base.phaseVoltageBase)} />
      <PhaseWaveform {...wave} quantity="电流" phasor={phasorFromPerUnit(data.terminalCurrent!, base.currentBase)} />
    </section>
  );
}
