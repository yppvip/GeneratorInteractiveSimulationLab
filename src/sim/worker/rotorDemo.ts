import type { ModelDescriptor } from '../contracts/model';

export const omegaBase = 2 * Math.PI * 50 / 12;
export const initialAngle = Math.PI / 24;

// M05 demo with a synthetic switch interlock for checking ordered boundary commands.
export const rotor: ModelDescriptor = {
  id: 'rotor-mock',
  version: '1',
  level: 'L3',
  capabilities: ['shaft', 'switch'],
  parameters: ['inertiaConstant', 'demoDriveTorque', 'demoCounterTorque', 'breakerCommand', 'connectionMode'],
  channels: ['rotorAngle', 'rotorSpeedPu', 'kineticEnergy', 'breakerClosed'],
  initialize: () => ({ ok: true, state: [initialAngle, 1], discrete: { closed: false } }),
  evaluate: (_time, state, { inputs }) => {
    const net = inputs.demoDriveTorque! - inputs.demoCounterTorque!;
    return {
      ok: true,
      derivatives: [omegaBase * state[1], net / (2 * inputs.inertiaConstant!)],
      algebraic: { net, energy: 10 * inputs.inertiaConstant! * state[1] ** 2 },
    };
  },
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
