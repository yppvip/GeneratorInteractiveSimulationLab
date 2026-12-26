import type { ModelDescriptor, ModelInputs } from '../../sim/contracts/model';
import { defaultBaseParameters } from '../../sim/contracts/parameters';
import { createPerUnitBase, synchronousSpeedRpm } from '../../sim/math/perUnit';
import { calculateHydraulics } from '../hydro/hydraulics';
import { evaluateRotor, initialRotorState } from '../hydro/rotor';
import { calculateTurbine } from '../hydro/turbine';
import { fixedSpeedLoadModel, solvePassiveGenerator } from '../sync/fixedSpeedLoad';
import { speedProtection } from '../sync/protectionLimits';

function operatingPoint(inputs: ModelInputs, angle: number, speed: number) {
  const {
    waterDensity, gravity, headBase, flowBase, netHead, gateCommand, turbineEfficiency,
    inertiaConstant, damping, ...machine
  } = inputs;
  const base = { ...defaultBaseParameters, ...machine, inertiaConstant: inertiaConstant! };
  const shaftSpeedCommand = synchronousSpeedRpm(base.baseFrequency, base.polePairs) * speed;
  const electrical = solvePassiveGenerator({ ...machine, shaftSpeedCommand }, angle);
  const water = { waterDensity, gravity, headBase, flowBase, netHead, gateCommand };
  const shaftSpeedBase = createPerUnitBase(base).shaftSpeedBase;
  const turbine = (opening: number) => {
    const hydraulic = calculateHydraulics({ ...water, gateCommand: opening });
    const mechanical = calculateTurbine({
      hydraulicPower: hydraulic.hydraulicPower, turbineEfficiency, rotorSpeedPu: speed, shaftSpeedBase,
    });
    return { ...hydraulic, ...mechanical };
  };
  return { ...electrical, turbine, base, damping: damping! };
}

/** M01 L1 and M05 at rated speed: solve the passive network before choosing the gate. */
export function initializeIsland(inputs: ModelInputs) {
  const state = initialRotorState(inputs.polePairs!);
  const { turbine, measurements, base } = operatingPoint(inputs, state[0], state[1]);
  const available = turbine(1).mechanicalPower;
  const required = measurements.electromagneticPower;
  const gateOpening = required === 0 ? 0 : required / available;
  if (!Number.isFinite(gateOpening) || gateOpening < 0 || gateOpening > 1) {
    return { ok: false as const, reason: '水头或可用轴功率不足，无法求得 0～1 范围内的平衡开度。' };
  }
  const residual = (turbine(gateOpening).mechanicalPower - required) / base.basePower;
  if (Math.abs(residual) > 1e-7) return { ok: false as const, reason: '孤网初始功率残差超限。' };
  return { ok: true as const, state, discrete: { gateOpening } };
}

export const islandModel: ModelDescriptor = {
  ...fixedSpeedLoadModel,
  id: 'sync-island',
  capabilities: ['shaft', 'excitation', 'three-phase', 'water'],
  parameters: [
    ...fixedSpeedLoadModel.parameters.filter(key => key !== 'shaftSpeedCommand'),
    'basePower', 'inertiaConstant', 'damping', 'waterDensity', 'gravity', 'headBase', 'flowBase',
    'netHead', 'gateCommand', 'turbineEfficiency',
  ],
  channels: [
    ...fixedSpeedLoadModel.channels, 'gateOpening', 'waterFlowPu', 'flow', 'turbineHead', 'hydraulicPower',
    'mechanicalPower', 'mechanicalTorque', 'kineticEnergy', 'shaftInertia',
  ],
  initialize: initializeIsland,
  handleEvent: (event, checkpoint) => ({
    ok: true, discrete: { gateOpening: event.patch.gateCommand ?? checkpoint.context.discrete.gateOpening },
  }),
  evaluate: (_time, state, { inputs, discrete }) => {
    const protection = speedProtection(state[1]);
    if (protection) return protection;
    const { source, circuit, measurements, turbine, base, damping } = operatingPoint(inputs, state[0], state[1]);
    const water = turbine(Number(discrete.gateOpening));
    const rotor = evaluateRotor(state, { ...base, damping }, {
      kind: 'power', drivePu: water.mechanicalPower / base.basePower,
      counterPu: measurements.electromagneticPower / base.basePower,
    });
    if (!rotor.ok) return rotor;
    return {
      ok: true, derivatives: rotor.derivatives,
      algebraic: {
        ...source, ...circuit, ...water, ...rotor.algebraic,
        copperLoss: measurements.copperLoss, phaseRms: measurements.phaseRms, currentRms: measurements.currentRms,
        acceleratingPowerPu: 2 * base.inertiaConstant * state[1] * rotor.derivatives[1],
      },
    };
  },
  observe: (point, tick) => {
    const electrical = fixedSpeedLoadModel.observe(point, tick);
    if (!electrical.ok) return electrical;
    const a = point.algebraic;
    return {
      ok: true,
      data: {
        ...electrical.data, gateOpening: Number(a.gateOpening), waterFlowPu: Number(a.waterFlowPu),
        flow: Number(a.flow), turbineHead: Number(a.turbineHead), hydraulicPower: Number(a.hydraulicPower),
        mechanicalPower: Number(a.mechanicalPower), mechanicalTorque: Number(a.mechanicalTorque),
        kineticEnergy: Number(a.energy), shaftInertia: Number(a.shaftInertia),
      },
    };
  },
};
