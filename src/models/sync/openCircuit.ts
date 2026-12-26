import type { ModelDescriptor } from '../../sim/contracts/model';
import { defaultBaseParameters } from '../../sim/contracts/parameters';
import { complex, type Complex } from '../../sim/math/complex';
import { createPerUnitBase } from '../../sim/math/perUnit';
import { instantaneousABC } from '../../sim/math/threePhase';
import { calculateExcitation, type ExcitationInputs } from './excitation';
import { calculateKinematics, initialKinematics, type SyncKinematicsInputs } from './kinematics';

export type OpenCircuitInputs = SyncKinematicsInputs & ExcitationInputs;

export function calculateOpenCircuit(inputs: Partial<OpenCircuitInputs> = {}, angle?: number) {
  const { polePairs = defaultBaseParameters.polePairs, shaftSpeedCommand, ...excitationInputs } = inputs;
  const initial = initialKinematics(polePairs, inputs.baseFrequency);
  const motion = calculateKinematics({ ...initial, shaftSpeedCommand: shaftSpeedCommand ?? initial.shaftSpeedCommand },
    angle ?? initial.rotorAngle);
  const excitation = calculateExcitation(excitationInputs);
  const base = createPerUnitBase({ ...defaultBaseParameters, ...excitationInputs });
  // The rated flux calibration cancels the winding factor and turns in the pu ratio.
  const emfPu = excitation.fluxPu * motion.machineFrequency / initial.baseFrequency;
  const phaseRms = emfPu * base.phaseVoltageBase;
  return Object.freeze({
    ...motion, ...excitation, phaseRms,
    internalEmf: Object.freeze(complex(emfPu)),
    terminalLineRms: emfPu * base.lineVoltageBase,
  });
}

export const openCircuitModel: ModelDescriptor = {
  id: 'sync-open',
  version: '1',
  level: 'L1',
  capabilities: ['shaft', 'excitation', 'three-phase'],
  parameters: [
    'polePairs', 'baseFrequency', 'baseLineVoltage', 'shaftSpeedCommand',
    'fieldCurrentCommand', 'turnsPerPhase', 'windingFactor',
  ],
  channels: [
    'rotorAngle', 'rotorSpeedPu', 'shaftSpeed', 'synchronousSpeed', 'machineFrequency',
    'fieldCurrent', 'poleFlux', 'fluxBase', 'internalEmf', 'terminalVoltage', 'terminalCurrent',
    'terminalLineRms', 'phaseVoltages', 'phaseCurrents', 'activePower', 'reactivePower', 'apparentPower',
    'electromagneticPower', 'electromagneticTorque', 'powerFactor', 'voltageCurrentPhase',
  ],
  initialize: inputs => ({ ok: true, state: [initialKinematics(inputs.polePairs!, inputs.baseFrequency).rotorAngle] }),
  evaluate: (_time, state, { inputs }) => {
    const algebraic = calculateOpenCircuit(inputs, state[0]);
    return { ok: true, derivatives: [algebraic.angularSpeed], algebraic };
  },
  handleEvent: () => ({ ok: true }),
  observe: ({ algebraic }) => ({
    ok: true,
    data: {
      rotorAngle: Number(algebraic.rotorAngle), rotorSpeedPu: Number(algebraic.rotorSpeedPu),
      shaftSpeed: Number(algebraic.shaftSpeed), synchronousSpeed: Number(algebraic.synchronousSpeed),
      machineFrequency: Number(algebraic.machineFrequency), fieldCurrent: Number(algebraic.fieldCurrent),
      poleFlux: Number(algebraic.poleFlux), fluxBase: Number(algebraic.fluxBase),
      internalEmf: algebraic.internalEmf as Complex, terminalVoltage: algebraic.internalEmf as Complex,
      terminalCurrent: complex(0), terminalLineRms: Number(algebraic.terminalLineRms),
      phaseVoltages: instantaneousABC(complex(Number(algebraic.phaseRms)), Number(algebraic.referenceAngle)),
      phaseCurrents: [0, 0, 0], activePower: 0, reactivePower: 0, apparentPower: 0,
      electromagneticPower: 0, electromagneticTorque: 0, powerFactor: null, voltageCurrentPhase: null,
    },
  }),
};
