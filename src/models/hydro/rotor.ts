import type { ModelDescriptor, ModelResult } from '../../sim/contracts/model';
import { defaultBaseParameters, validateParameters, type ParameterInputs } from '../../sim/contracts/parameters';
import { createPerUnitBase, electricalToMechanical, type BaseParameters } from '../../sim/math/perUnit';

export type RotorParameters = BaseParameters & Pick<ParameterInputs, 'damping'>;
export type RotorDrive =
  | { readonly kind: 'torque'; readonly drivePu: number; readonly counterPu: number }
  | { readonly kind: 'power'; readonly drivePu: number; readonly counterPu: number };

export function initialRotorState(polePairs: number, speedPu = 1) {
  return Object.freeze([electricalToMechanical(Math.PI / 2, polePairs), speedPu]);
}

/** M05 state is [continuous mechanical angle in rad, per-unit angular speed]. */
export function evaluateRotor(
  state: readonly number[], parameters: RotorParameters, drive: RotorDrive,
): ModelResult<{ readonly derivatives: readonly number[]; readonly algebraic: Readonly<Record<string, number>> }> {
  const [angle, speed] = state;
  if (state.length !== 2 || !Number.isFinite(angle) || !Number.isFinite(speed)) {
    return { ok: false, reason: '转子状态须包含有限的机械角和转速。' };
  }
  if (speed < 0 || speed > 1.3 || (drive.kind === 'power' && speed < 0.5)) {
    const minimum = drive.kind === 'power' ? '0.50' : '0';
    return { ok: false, reason: `转子速度须在 ${minimum}～1.30 pu 内。` };
  }
  if (!Number.isFinite(drive.drivePu) || !Number.isFinite(drive.counterPu)) {
    return { ok: false, reason: '驱动和反向输入须为有限值。' };
  }
  const base = createPerUnitBase(parameters);
  const { inertiaConstant, damping, basePower, baseFrequency } = parameters;
  const divisor = drive.kind === 'power' ? speed : 1;
  const dampingTorque = damping * (speed - 1);
  const net = (drive.drivePu - drive.counterPu) / divisor;
  const drivePower = basePower * drive.drivePu * speed / divisor;
  const counterPower = basePower * drive.counterPu * speed / divisor;
  return {
    ok: true,
    derivatives: [base.shaftSpeedBase * speed, (net - dampingTorque) / (2 * inertiaConstant)],
    algebraic: {
      net, drivePower, counterPower,
      dampingPower: basePower * dampingTorque * speed,
      energy: inertiaConstant * basePower * speed ** 2,
      shaftInertia: base.shaftInertia,
      shaftSpeed: base.ratedSpeedRpm * speed,
      machineFrequency: baseFrequency * speed,
    },
  };
}

/** Independent torque source permits startup from rest without dividing by speed. */
export function createRotorModel(initialSpeedPu = 1): ModelDescriptor {
  return {
    id: 'hydro-rotor',
    version: '1',
    level: 'L1',
    capabilities: ['shaft'],
    parameters: [
      'basePower', 'baseLineVoltage', 'baseFrequency', 'polePairs', 'inertiaConstant', 'damping',
      'demoDriveTorque', 'demoCounterTorque',
    ],
    channels: ['rotorAngle', 'rotorSpeedPu', 'shaftInertia', 'shaftSpeed', 'machineFrequency', 'kineticEnergy'],
    initialize: inputs => {
      const validation = validateParameters({ rotorSpeedPu: initialSpeedPu }, { edit: 'readonly' });
      if (!validation.ok || initialSpeedPu > 1.3) return { ok: false, reason: '独立转子初速须在 0～1.30 pu 内。' };
      return { ok: true, state: initialRotorState(inputs.polePairs!, initialSpeedPu) };
    },
    evaluate: (_time, state, { inputs }) => evaluateRotor(state, {
      ...defaultBaseParameters, ...inputs, damping: inputs.damping!,
    }, {
      kind: 'torque', drivePu: inputs.demoDriveTorque!, counterPu: inputs.demoCounterTorque!,
    }),
    handleEvent: () => ({ ok: true }),
    observe: ({ state, algebraic }) => ({
      ok: true,
      data: {
        rotorAngle: state[0], rotorSpeedPu: state[1],
        shaftInertia: Number(algebraic.shaftInertia), shaftSpeed: Number(algebraic.shaftSpeed),
        machineFrequency: Number(algebraic.machineFrequency), kineticEnergy: Number(algebraic.energy),
      },
    }),
  };
}
