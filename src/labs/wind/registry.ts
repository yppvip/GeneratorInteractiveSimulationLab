import { infiniteBus } from '../../models/network/infiniteBus';
import { measureTerminal } from '../../models/network/measurements';
import { abcToDqPort, phaseRmsToAbc, type Converter, type DcLink, type DfigMachine } from '../../models/wind/contracts';
import type { ModelDescriptor, ModelInputs } from '../../sim/contracts/model';
import { defaultBaseParameters } from '../../sim/contracts/parameters';
import type { DcPort, PhaseRmsPort, SampleTime } from '../../sim/contracts/ports';
import type { WorkerSnapshot } from '../../sim/contracts/worker';
import { complex } from '../../sim/math/complex';
import { createPerUnitBase, synchronousSpeedRpm } from '../../sim/math/perUnit';
import { createModelRegistry } from '../../sim/worker/registry';

const base = createPerUnitBase(defaultBaseParameters);
const ratedSpeed = synchronousSpeedRpm(defaultBaseParameters.baseFrequency, defaultBaseParameters.polePairs);
const capacitance = 2;
const initialEnergy = 1e6;

// Synthetic power split for the contract test. No machine or converter dynamics are implied.
function flows(speed: number) {
  const slip = (ratedSpeed - speed) / ratedSpeed;
  const statorW = 0.8 * base.powerBase;
  const rotorW = -slip * base.powerBase;
  const gridW = 0.75 * rotorW;
  const lossW = 0.01 * Math.abs(rotorW);
  return { slip, statorW, rotorW, gridW, lossW, storageW: rotorW - gridW - lossW };
}

function validSpeed(inputs: ModelInputs) {
  return Math.abs(flows(inputs.shaftSpeedCommand!).slip) <= 0.1
    ? { ok: true as const }
    : { ok: false as const, reason: '测试桩滑差须在 ±0.10 内。' };
}

const mock: ModelDescriptor = {
  id: 'dfig-contract-mock', version: '1', level: 'L2',
  capabilities: ['shaft', 'stator-ac', 'rotor-ac', 'dc-link', 'contract-test'],
  parameters: ['shaftSpeedCommand'],
  channels: ['shaftSpeed', 'slip', 'mechanicalPower', 'mechanicalTorque', 'activePower', 'reactivePower'],
  initialize: inputs => {
    const checked = validSpeed(inputs);
    return checked.ok ? { ok: true, state: [initialEnergy] } : checked;
  },
  handleEvent: (_, __, inputs) => validSpeed(inputs),
  evaluate: (_time, [energy], { inputs }) => {
    if (energy <= 0) return { ok: false, reason: '测试桩直流储能耗尽。' };
    const power = flows(inputs.shaftSpeedCommand!);
    return {
      ok: true, derivatives: [power.storageW],
      algebraic: { ...power, dcVoltage: Math.sqrt(2 * energy / capacitance) },
    };
  },
  observe: ({ algebraic, context }) => {
    const shaftSpeed = context.inputs.shaftSpeedCommand!;
    const shaftW = Number(algebraic.statorW) + Number(algebraic.rotorW);
    return {
      ok: true, data: {
        shaftSpeed, slip: Number(algebraic.slip), mechanicalPower: shaftW / 1e6,
        mechanicalTorque: shaftW / (shaftSpeed * Math.PI / 30),
        activePower: Number(algebraic.statorW) / 1e6, reactivePower: 0,
      },
    };
  },
};

export const dfigMockScene = { modelId: mock.id, modelVersion: mock.version, trackHistory: true };

/** Only the dedicated test registry exposes the mock. The Worker uses createModelRegistry directly. */
export function createWindTestRegistry() {
  const registry = createModelRegistry();
  registry.register(mock);
  return registry;
}

/** Materialize typed ports from a committed frame, without a second mutable copy of the energy state. */
export function mockPorts(snapshot: WorkerSnapshot) {
  const { frame, modelId, modelVersion } = snapshot;
  if (modelId !== mock.id || modelVersion !== mock.version || !frame) {
    throw new Error('需要已提交的 DFIG 测试桩快照。');
  }
  const { point: { time, algebraic, state }, data, tick } = frame;
  const sample: SampleTime = { tick, time, unit: 's' };
  const common = { sample, status: { ok: true } } as const;
  const reference = { reference: 'grid', angleRad: infiniteBus(time).gridPhase } as const;
  const ac = (watts: number): PhaseRmsPort => {
    const voltage = complex(1);
    const current = complex(watts / base.powerBase);
    const { activePower, reactivePower } = measureTerminal(voltage, current, base);
    return {
      ...common, kind: 'ac', frame: 'phase-rms', positive: 'out', reference, base: defaultBaseParameters,
      units: { voltage: 'pu', current: 'pu', activePower: 'MW', reactivePower: 'Mvar' },
      voltage, current, activePower, reactivePower,
    };
  };
  const machine: DfigMachine<PhaseRmsPort> = {
    shaft: {
      ...common, kind: 'mechanical', frame: 'shaft', positive: 'in',
      units: { speed: 'rad/s', torque: 'N·m', activePower: 'W' },
      speed: data.shaftSpeed! * Math.PI / 30, torque: data.mechanicalTorque!, activePower: data.mechanicalPower! * 1e6,
    },
    stator: ac(Number(algebraic.statorW)), rotor: ac(Number(algebraic.rotorW)),
  };
  const voltage = Number(algebraic.dcVoltage);
  const dc = (activePower: number, positive: DcPort['positive']): DcPort => ({
    ...common, kind: 'dc', frame: 'dc-link', positive, voltage, current: activePower / voltage, activePower,
    units: { voltage: 'V', current: 'A', activePower: 'W' },
  });
  const lossW = Number(algebraic.lossW);
  const rsc: Pick<Converter, 'side' | 'ac' | 'dc'> = {
    side: 'rotor', ac: abcToDqPort(phaseRmsToAbc(machine.rotor), reference),
    dc: dc(Number(algebraic.rotorW) - lossW, 'out'),
  };
  const gsc: Pick<Converter, 'side' | 'ac' | 'dc'> = {
    side: 'grid', ac: abcToDqPort(phaseRmsToAbc(ac(Number(algebraic.gridW))), reference),
    dc: dc(Number(algebraic.gridW), 'in'),
  };
  const link: DcLink = {
    terminal: dc(rsc.dc.activePower - gsc.dc.activePower, 'in'), capacitance, storedEnergy: state[0],
    units: { capacitance: 'F', storedEnergy: 'J' },
  };
  return { machine, rsc, gsc, link, lossW };
}
