import { avrLimits, evaluateAvr, initializeAvr, switchAvr, type AvrConfig } from '../../models/control/avr';
import {
  evaluateGovernor, governorLimits, initializeGovernor, switchGovernor, type GovernorConfig,
} from '../../models/control/governor';
import { calculateHydraulics } from '../../models/hydro/hydraulics';
import { evaluateRotor } from '../../models/hydro/rotor';
import { calculateTurbine } from '../../models/hydro/turbine';
import { waterColumnModel } from '../../models/hydro/waterColumn';
import { initializeGrid, solveGridPoint } from '../../models/network/gridConnected';
import { infiniteBus } from '../../models/network/infiniteBus';
import { initializeIsland, islandModel } from '../../models/network/island';
import type { measureGenerator } from '../../models/network/measurements';
import { solvePassiveGenerator } from '../../models/sync/fixedSpeedLoad';
import { calculateOpenCircuit } from '../../models/sync/openCircuit';
import { powerAngleLimit, speedProtection } from '../../models/sync/protectionLimits';
import type { DiscreteState, ModelDescriptor, ModelInputs } from '../../sim/contracts/model';
import { defaultBaseParameters, parameterSchema } from '../../sim/contracts/parameters';
import type { SimulationScene } from '../../sim/contracts/worker';
import type { Complex } from '../../sim/math/complex';
import { createPerUnitBase, referenceAngle, synchronousSpeedRpm, wrapAngle } from '../../sim/math/perUnit';

const fieldBase = parameterSchema.fieldCurrentBase.defaultValue;

function governorConfig(inputs: ModelInputs, discrete: DiscreteState): GovernorConfig {
  return {
    level: 'L3', connectionMode: inputs.connectionMode!, governorMode: inputs.governorMode!,
    gateBias: Number(discrete.gateBias), gateCommand: Number(discrete.gateCommand),
    speedReference: inputs.speedReference!, governorDroop: inputs.governorDroop!,
    gateTimeConstant: inputs.gateTimeConstant!, gateOpenRate: inputs.gateOpenRate!, gateCloseRate: inputs.gateCloseRate!,
    govKp: inputs.govKp!, govKi: inputs.govKi!, govKd: inputs.govKd!, govTf: inputs.govTf!,
  };
}

function avrConfig(inputs: ModelInputs, discrete: DiscreteState): AvrConfig {
  return {
    avrMode: inputs.avrMode!, fieldBias: Number(discrete.fieldBias), fieldCurrentCommand: Number(discrete.fieldCurrentCommand),
    voltageReference: inputs.voltageReference ?? (discrete.voltageReference as number | undefined),
    avrGain: inputs.avrGain!, voltageFilterTime: inputs.voltageFilterTime!, fieldTime: inputs.fieldTime!,
  };
}

function controls(governor: GovernorConfig, avr: AvrConfig) {
  return {
    gateBias: governor.gateBias, gateCommand: governor.gateCommand,
    fieldBias: avr.fieldBias, fieldCurrentCommand: avr.fieldCurrentCommand,
    ...(avr.voltageReference === undefined ? {} : { voltageReference: avr.voltageReference }),
  };
}

function electricalInputs(inputs: ModelInputs, speed: number, fieldPu: number) {
  const {
    baseLineVoltage, baseFrequency, basePower, polePairs, turnsPerPhase, windingFactor,
    statorResistance, synchronousReactance, loadBranch, loadResistance, loadInductiveReactance, loadCapacitiveReactance,
  } = inputs;
  return {
    baseLineVoltage, baseFrequency, basePower, polePairs, turnsPerPhase, windingFactor,
    statorResistance, synchronousReactance, loadBranch, loadResistance, loadInductiveReactance, loadCapacitiveReactance,
    shaftSpeedCommand: synchronousSpeedRpm(baseFrequency!, polePairs!) * speed, fieldCurrentCommand: fieldPu * fieldBase,
  };
}

function electricalReadings(meter: ReturnType<typeof measureGenerator>) {
  const { terminalLineRms, activePower, reactivePower, electromagneticPower, electromagneticTorque, copperLoss } = meter;
  return { terminalLineRms, activePower, reactivePower, electromagneticPower, electromagneticTorque, copperLoss };
}

function operatingPoint(inputs: ModelInputs, time: number, angle: number, speed: number, fieldPu: number, drivePu: number) {
  const machine = electricalInputs(inputs, speed, fieldPu);
  if (inputs.connectionMode === 'island') {
    const { source, circuit, measurements } = solvePassiveGenerator(machine, angle);
    return { ...source, ...circuit, ...electricalReadings(measurements) };
  }
  const source = calculateOpenCircuit(machine, angle);
  const bus = infiniteBus(time, inputs);
  const powerAngle = wrapAngle(referenceAngle(angle, inputs.polePairs!) - bus.gridPhase);
  const point = solveGridPoint({ ...inputs, emfPu: source.internalEmf.re, mechanicalPowerPu: drivePu }, powerAngle, time, speed);
  return {
    ...source, ...electricalReadings(point.measured), internalEmf: point.emf, terminalVoltage: point.terminalVoltage,
    terminalCurrent: point.terminalCurrent, powerAngle, gridPhase: point.gridPhase, gridVoltage: point.gridVoltage,
    gridActivePower: point.grid.activePower, gridReactivePower: point.grid.reactivePower,
  };
}

function initialize(inputs: ModelInputs) {
  const grid = inputs.connectionMode === 'grid';
  if (!grid && inputs.connectionMode !== 'island') return { ok: false as const, reason: '请选择孤网或并网动态工况。' };
  if (grid && inputs.loadBranch !== 'open') return { ok: false as const, reason: '并网动态工况须断开本地负载。' };
  const base = { ...defaultBaseParameters, ...inputs };
  const fieldPu = inputs.fieldCurrentCommand! / fieldBase;
  let rotor: readonly number[];
  let opening: number;
  if (grid) {
    opening = inputs.gateCommand!;
    const speed = inputs.gridFrequency! / inputs.baseFrequency!;
    const source = calculateOpenCircuit(electricalInputs(inputs, speed, fieldPu));
    const water = calculateHydraulics(inputs);
    const turbine = calculateTurbine({ hydraulicPower: water.hydraulicPower, turbineEfficiency: inputs.turbineEfficiency,
      rotorSpeedPu: speed, shaftSpeedBase: createPerUnitBase(base).shaftSpeedBase });
    const mechanicalPowerPu = turbine.mechanicalPower / base.basePower + inputs.demoDriveTorque! * speed;
    rotor = initializeGrid({ ...inputs, emfPu: source.internalEmf.re, mechanicalPowerPu }).state;
  } else {
    const island = initializeIsland(inputs);
    if (!island.ok) return island;
    rotor = island.state;
    opening = island.discrete.gateOpening;
  }
  const governor = initializeGovernor(opening, rotor[1], { ...inputs, gateCommand: opening });
  if (!governor.ok) return governor;
  const electrical = operatingPoint(inputs, 0, rotor[0], rotor[1], fieldPu, 0);
  const avr = initializeAvr(electrical.terminalVoltage, inputs.fieldCurrentCommand!, inputs);
  if (!avr.ok) return avr;
  const water = calculateHydraulics({ ...inputs, gateCommand: opening });
  return {
    ok: true as const, state: [...rotor, water.waterFlowPu, ...governor.state, ...avr.state],
    discrete: { closed: grid, ...controls(governor.config, avr.config) },
  };
}

export const dynamicModel: ModelDescriptor = {
  id: 'sync-dynamic', version: '1', level: 'L3',
  capabilities: ['water', 'shaft', 'excitation', 'three-phase'],
  parameters: [
    ...islandModel.parameters, 'connectionMode', 'waterStartingTime', 'gridFrequency', 'gridLineVoltage',
    'gridInitialPhase', 'gridReactance', 'demoDriveTorque', 'governorMode', 'speedReference',
    'governorDroop', 'gateTimeConstant', 'gateOpenRate', 'gateCloseRate', 'govKp', 'govKi', 'govKd', 'govTf',
    'avrMode', 'voltageReference', 'avrGain', 'voltageFilterTime', 'fieldTime',
  ],
  channels: [
    'rotorAngle', 'rotorSpeedPu', 'shaftSpeed', 'machineFrequency', 'kineticEnergy',
    'waterFlowPu', 'gateOpening', 'flow', 'turbineHead', 'hydraulicPower', 'mechanicalPower', 'mechanicalTorque',
    'govIntegral', 'governorFilteredSpeed', 'voltageMeasured', 'fieldBias', 'fieldCurrent', 'poleFlux',
    'internalEmf', 'terminalVoltage', 'terminalCurrent', 'terminalLineRms', 'activePower', 'reactivePower',
    'electromagneticPower', 'electromagneticTorque',
  ],
  limits: [powerAngleLimit, ...governorLimits, ...avrLimits],
  initialize,
  handleEvent: ({ patch }, checkpoint, proposed) => {
    const { inputs, discrete } = checkpoint.context;
    if (proposed.connectionMode !== inputs.connectionMode) return { ok: false, reason: '切换动态工况须重新初始化。' };
    if (discrete.closed && proposed.loadBranch !== 'open') return { ok: false, reason: '并网时本地负载须保持断开。' };
    if (!discrete.closed && patch.demoDriveTorque !== undefined) return { ok: false, reason: '轴转矩扰动仅用于并网工况。' };
    const [angle, speed, q, u, z, yf, vm, field] = checkpoint.state;
    const governor = switchGovernor(governorConfig({ ...proposed, governorMode: inputs.governorMode }, discrete),
      [u, z, yf], speed, proposed.governorMode!);
    if (!governor.ok) return governor;
    const avr = switchAvr(avrConfig({ ...proposed, avrMode: inputs.avrMode }, discrete), [vm, field], proposed.avrMode!);
    if (!avr.ok) return avr;
    return {
      ok: true, state: [angle, speed, q, ...governor.state, ...avr.state],
      discrete: {
        ...controls(governor.config, avr.config),
        ...(patch.gateCommand !== undefined ? { gateCommand: patch.gateCommand } : {}),
        ...(patch.fieldCurrentCommand !== undefined ? { fieldCurrentCommand: patch.fieldCurrentCommand } : {}),
      },
    };
  },
  evaluate: (time, state, { inputs, discrete }) => {
    const [angle, speed, q, u, z, yf, vm, field] = state;
    const protection = speedProtection(speed);
    if (protection) return protection;
    const base = { ...defaultBaseParameters, ...inputs };
    const water = waterColumnModel.evaluate(time, [q], { inputs: { ...inputs, gateCommand: u }, discrete });
    if (!water.ok) return water;
    const turbine = calculateTurbine({
      hydraulicPower: Number(water.algebraic.hydraulicPower), turbineEfficiency: inputs.turbineEfficiency,
      rotorSpeedPu: speed, shaftSpeedBase: createPerUnitBase(base).shaftSpeedBase,
    });
    const drivePu = turbine.mechanicalPower / base.basePower + (discrete.closed ? inputs.demoDriveTorque! * speed : 0);
    const electrical = operatingPoint(inputs, time, angle, speed, field, drivePu);
    const rotor = evaluateRotor([angle, speed], { ...base, damping: inputs.damping! }, {
      kind: 'power', drivePu, counterPu: electrical.electromagneticPower / base.basePower,
    });
    if (!rotor.ok) return rotor;
    const governor = evaluateGovernor(governorConfig(inputs, discrete), [u, z, yf], speed);
    if (!governor.ok) return governor;
    const avr = evaluateAvr(avrConfig(inputs, discrete), [vm, field], electrical.terminalVoltage);
    if (!avr.ok) return avr;
    return {
      ok: true, derivatives: [...rotor.derivatives, ...water.derivatives, ...governor.derivatives, ...avr.derivatives],
      algebraic: {
        ...electrical, ...rotor.algebraic, ...water.algebraic, ...governor.algebraic, ...avr.algebraic,
        mechanicalPower: rotor.algebraic.drivePower, mechanicalTorque: rotor.algebraic.drivePower * 1e6 / rotor.derivatives[0],
        acceleratingPowerPu: 2 * base.inertiaConstant * speed * rotor.derivatives[1],
      },
    };
  },
  observe: ({ algebraic: a, state }) => ({
    ok: true, data: {
      rotorAngle: state[0], rotorSpeedPu: state[1], shaftSpeed: Number(a.shaftSpeed),
      machineFrequency: Number(a.machineFrequency), kineticEnergy: Number(a.energy),
      waterFlowPu: state[2], gateOpening: state[3], govIntegral: state[4], governorFilteredSpeed: state[5],
      voltageMeasured: state[6], fieldCurrent: Number(a.fieldCurrent), fieldBias: Number(a.fieldBias),
      flow: Number(a.flow), turbineHead: Number(a.turbineHead), hydraulicPower: Number(a.hydraulicPower),
      mechanicalPower: Number(a.mechanicalPower), mechanicalTorque: Number(a.mechanicalTorque),
      poleFlux: Number(a.poleFlux), internalEmf: a.internalEmf as Complex,
      terminalVoltage: a.terminalVoltage as Complex, terminalCurrent: a.terminalCurrent as Complex,
      terminalLineRms: Number(a.terminalLineRms), activePower: Number(a.activePower), reactivePower: Number(a.reactivePower),
      electromagneticPower: Number(a.electromagneticPower), electromagneticTorque: Number(a.electromagneticTorque),
    },
  }),
};

export const dynamicPresets = {
  manual: { connectionMode: 'island' },
  pid: { connectionMode: 'island', governorMode: 'pid', avrMode: 'auto' },
  droop: { connectionMode: 'island', governorMode: 'droop', avrMode: 'auto', waterStartingTime: 0.5, governorDroop: 0.08 },
  grid: { connectionMode: 'grid', loadBranch: 'open', gateCommand: 0.4, governorMode: 'droop', avrMode: 'auto',
    waterStartingTime: 0.5, governorDroop: 0.1, gateTimeConstant: 2, avrGain: 1, damping: 3 },
} as const satisfies Record<string, SimulationScene['inputs']>;
