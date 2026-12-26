import type { ModelDescriptor, ModelInputs } from '../../sim/contracts/model';
import { defaultBaseParameters } from '../../sim/contracts/parameters';
import { type Complex } from '../../sim/math/complex';
import { createPerUnitBase, phasorFromPerUnit } from '../../sim/math/perUnit';
import { instantaneousABC } from '../../sim/math/threePhase';
import { measureGenerator } from '../network/measurements';
import { passiveLoadImpedance } from '../network/passiveLoad';
import { calculateOpenCircuit, openCircuitModel } from './openCircuit';
import { solveRoundRotor } from './roundRotor';

export function solvePassiveGenerator(inputs: ModelInputs, angle: number) {
  const {
    statorResistance, synchronousReactance, loadBranch, loadResistance, loadInductiveReactance,
    loadCapacitiveReactance, basePower, ...sourceInputs
  } = inputs;
  const source = calculateOpenCircuit(sourceInputs, angle);
  const load = passiveLoadImpedance({ loadBranch, loadResistance, loadInductiveReactance, loadCapacitiveReactance },
    source.rotorSpeedPu);
  const circuit = solveRoundRotor(source.internalEmf, load, source.rotorSpeedPu, { statorResistance, synchronousReactance });
  const base = createPerUnitBase({ ...defaultBaseParameters, ...sourceInputs, basePower: basePower ?? defaultBaseParameters.basePower });
  const measurements = measureGenerator(source.internalEmf, circuit.terminalVoltage, circuit.terminalCurrent,
    statorResistance!, source.rotorSpeedPu, base);
  return { source, circuit, measurements };
}

export const fixedSpeedLoadModel: ModelDescriptor = {
  ...openCircuitModel,
  id: 'sync-fixed-load',
  level: 'L2',
  parameters: [
    ...openCircuitModel.parameters, 'statorResistance', 'synchronousReactance',
    'loadBranch', 'loadResistance', 'loadInductiveReactance', 'loadCapacitiveReactance',
  ],
  evaluate: (_time, state, { inputs }) => {
    const { source, circuit, measurements } = solvePassiveGenerator(inputs, state[0]);
    return {
      ok: true,
      derivatives: [source.angularSpeed],
      algebraic: {
        ...source, ...circuit, copperLoss: measurements.copperLoss,
        phaseRms: measurements.phaseRms, currentRms: measurements.currentRms,
      },
    };
  },
  handleEvent: (_event, checkpoint, inputs) => {
    try {
      solvePassiveGenerator(inputs, checkpoint.state[0]);
      return { ok: true };
    } catch (error) {
      return { ok: false, reason: error instanceof Error ? error.message : String(error) };
    }
  },
  observe: (point, tick) => {
    const open = openCircuitModel.observe(point, tick);
    if (!open.ok) return open;
    const { inputs } = point.context;
    const { algebraic } = point;
    const terminalVoltage = algebraic.terminalVoltage as Complex;
    const terminalCurrent = algebraic.terminalCurrent as Complex;
    const base = createPerUnitBase({ ...defaultBaseParameters, ...inputs });
    const measured = measureGenerator(algebraic.internalEmf as Complex, terminalVoltage, terminalCurrent,
      inputs.statorResistance!, Number(algebraic.rotorSpeedPu), base);
    const phase = Number(algebraic.referenceAngle);
    return {
      ok: true,
      data: {
        ...open.data, terminalVoltage, terminalCurrent,
        terminalLineRms: measured.terminalLineRms,
        activePower: measured.activePower, reactivePower: measured.reactivePower, apparentPower: measured.apparentPower,
        electromagneticPower: measured.electromagneticPower, electromagneticTorque: measured.electromagneticTorque,
        powerFactor: measured.powerFactor, voltageCurrentPhase: measured.voltageCurrentPhase,
        phaseVoltages: instantaneousABC(phasorFromPerUnit(terminalVoltage, base.phaseVoltageBase), phase),
        phaseCurrents: instantaneousABC(phasorFromPerUnit(terminalCurrent, base.currentBase), phase),
      },
    };
  },
};
