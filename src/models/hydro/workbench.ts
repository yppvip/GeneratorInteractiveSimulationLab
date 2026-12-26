import type { ModelDescriptor } from '../../sim/contracts/model';
import { defaultBaseParameters } from '../../sim/contracts/parameters';
import { createPerUnitBase } from '../../sim/math/perUnit';
import { calculateHydraulics } from './hydraulics';
import { initialRotorState } from './rotor';
import { calculateTurbine } from './turbine';

const base = createPerUnitBase(defaultBaseParameters);

// M01 and M02 are algebraic. Integrate only the prescribed shaft angle and cumulative volume.
export const hydroWorkbench: ModelDescriptor = {
  id: 'hydro-workbench',
  version: '1',
  level: 'L1',
  capabilities: ['water', 'shaft'],
  parameters: ['waterDensity', 'gravity', 'headBase', 'flowBase', 'netHead', 'gateCommand', 'turbineEfficiency', 'shaftSpeedCommand'],
  channels: [
    'gateOpening', 'waterFlowPu', 'flow', 'turbineHead', 'hydraulicPower',
    'mechanicalPower', 'mechanicalTorque', 'shaftSpeed', 'rotorSpeedPu', 'rotorAngle',
  ],
  initialize: () => ({ ok: true, state: [initialRotorState(defaultBaseParameters.polePairs)[0], 0] }),
  evaluate: (_time, _state, { inputs }) => {
    const { turbineEfficiency, shaftSpeedCommand, ...water } = inputs;
    const hydraulic = calculateHydraulics(water);
    const rotorSpeedPu = shaftSpeedCommand! / base.ratedSpeedRpm;
    const turbine = calculateTurbine({ hydraulicPower: hydraulic.hydraulicPower, rotorSpeedPu, turbineEfficiency });
    return {
      ok: true,
      derivatives: [base.shaftSpeedBase * rotorSpeedPu, hydraulic.flow],
      algebraic: { ...hydraulic, ...turbine, rotorSpeedPu },
    };
  },
  handleEvent: (_event, _checkpoint, inputs) => {
    const speed = inputs.shaftSpeedCommand! / base.ratedSpeedRpm;
    return speed >= 0.5 && speed <= 1.3
      ? { ok: true }
      : { ok: false, reason: '水力台转速须在 0.50～1.30 pu 内。' };
  },
  observe: ({ state, context, algebraic }) => ({
    ok: true,
    data: {
      gateOpening: Number(algebraic.gateOpening), waterFlowPu: Number(algebraic.waterFlowPu),
      turbineHead: Number(algebraic.turbineHead), flow: Number(algebraic.flow),
      hydraulicPower: Number(algebraic.hydraulicPower), mechanicalPower: Number(algebraic.mechanicalPower),
      mechanicalTorque: Number(algebraic.mechanicalTorque), shaftSpeed: context.inputs.shaftSpeedCommand,
      rotorSpeedPu: Number(algebraic.rotorSpeedPu), rotorAngle: state[0],
    },
  }),
};
