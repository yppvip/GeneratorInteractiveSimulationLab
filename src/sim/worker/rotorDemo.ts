import type { ModelDescriptor } from '../contracts/model';
import { defaultBaseParameters } from '../contracts/parameters';
import { createPerUnitBase } from '../math/perUnit';
import { evaluateRotor, initialRotorState } from '../../models/hydro/rotor';

export const omegaBase = createPerUnitBase(defaultBaseParameters).shaftSpeedBase;
export const initialAngle = initialRotorState(defaultBaseParameters.polePairs)[0];

// M05 demo with a synthetic switch interlock for checking ordered boundary commands.
export const rotor: ModelDescriptor = {
  id: 'rotor-mock',
  version: '1',
  level: 'L3',
  capabilities: ['shaft', 'switch'],
  parameters: ['inertiaConstant', 'demoDriveTorque', 'demoCounterTorque', 'breakerCommand', 'connectionMode'],
  channels: ['rotorAngle', 'rotorSpeedPu', 'kineticEnergy', 'breakerClosed'],
  initialize: () => ({ ok: true, state: [initialAngle, 1], discrete: { closed: false } }),
  evaluate: (_time, state, { inputs }) => evaluateRotor(state, {
    ...defaultBaseParameters, inertiaConstant: inputs.inertiaConstant!, damping: 0,
  }, { kind: 'torque', drivePu: inputs.demoDriveTorque!, counterPu: inputs.demoCounterTorque! }),
  handleEvent: (event, checkpoint) => {
    const request = event.patch.breakerCommand;
    if (request === 'close' && Number(checkpoint.algebraic.net) > 0.1) {
      return { ok: false, reason: '模拟联锁拒绝闭合' };
    }
    return request && request !== 'none'
      ? { ok: true, discrete: { closed: request === 'close' } }
      : { ok: true };
  },
  observe: point => ({
    ok: true,
    data: {
      rotorAngle: point.state[0],
      rotorSpeedPu: point.state[1],
      kineticEnergy: Number(point.algebraic.energy),
      breakerClosed: point.context.discrete.closed === true,
    },
  }),
};
