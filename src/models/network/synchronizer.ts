import type { ModelDescriptor, ModelInputs } from '../../sim/contracts/model';
import { defaultBaseParameters } from '../../sim/contracts/parameters';
import { argument, fromPolar, magnitude, type Complex } from '../../sim/math/complex';
import { createPerUnitBase, synchronousSpeedRpm, wrapAngle } from '../../sim/math/perUnit';
import { initialRotorState } from '../hydro/rotor';
import { calculateOpenCircuit, openCircuitModel } from '../sync/openCircuit';
import { powerAngleLimit } from '../sync/protectionLimits';
import { gridDynamics } from './gridConnected';
import { gridPort, infiniteBus } from './infiniteBus';
import { measureGenerator } from './measurements';

interface SyncSide {
  readonly phase: number;
  readonly frequency: number;
  readonly voltage: number;
}

export function measureSync(source: SyncSide, grid: SyncSide) {
  return {
    syncPhaseError: wrapAngle(source.phase - grid.phase),
    syncFrequencyError: source.frequency - grid.frequency,
    syncVoltageError: (source.voltage - grid.voltage) / grid.voltage,
  };
}

function interlock(inputs: ModelInputs, readings: ReturnType<typeof measureSync>, voltage: number) {
  const tolerance = 1e-10;
  if (voltage <= 0) return '源侧电压不可测。';
  if (inputs.sourcePhaseSequence !== inputs.gridPhaseSequence) return '两侧相序不匹配。';
  if (Math.abs(readings.syncPhaseError) * 180 / Math.PI > inputs.maxSyncPhase! + tolerance) return '相差超限。';
  if (Math.abs(readings.syncFrequencyError) > inputs.maxSyncFrequency! + tolerance) return '频差超限。';
  if (Math.abs(readings.syncVoltageError) > inputs.maxSyncVoltage! + tolerance) return '电压差超限。';
  return null;
}

function speedPu(inputs: ModelInputs) {
  return inputs.shaftSpeedCommand! / synchronousSpeedRpm(inputs.baseFrequency!, inputs.polePairs!);
}

function sourceAt(inputs: ModelInputs, state: readonly number[]) {
  const { baseFrequency, polePairs, baseLineVoltage, fieldCurrentCommand, turnsPerPhase, windingFactor } = inputs;
  const shaftSpeedCommand = state[1] * synchronousSpeedRpm(baseFrequency!, polePairs!);
  return calculateOpenCircuit({
    baseFrequency, polePairs, baseLineVoltage, fieldCurrentCommand, turnsPerPhase, windingFactor, shaftSpeedCommand,
  }, state[0]);
}

// The independently driven source holds its speed while open. After closing,
// the rotor evolves under the applied shaft torque and the M10 electrical load.
export const synchronizerModel: ModelDescriptor = {
  id: 'sync-grid',
  version: '1',
  level: 'L1',
  syncDemo: true,
  limits: [powerAngleLimit],
  capabilities: ['shaft', 'excitation', 'three-phase'],
  parameters: [
    ...openCircuitModel.parameters, 'inertiaConstant', 'damping', 'demoDriveTorque',
    'statorResistance', 'synchronousReactance', 'gridFrequency', 'gridLineVoltage', 'gridInitialPhase',
    'gridReactance', 'breakerCommand', 'sourcePhaseSequence', 'gridPhaseSequence',
    'maxSyncPhase', 'maxSyncFrequency', 'maxSyncVoltage',
  ],
  channels: [
    'rotorAngle', 'rotorSpeedPu', 'shaftSpeed', 'machineFrequency', 'fieldCurrent',
    'gridPhase', 'gridVoltage', 'internalEmf', 'terminalVoltage', 'terminalCurrent',
    'terminalLineRms', 'activePower', 'reactivePower', 'electromagneticPower', 'powerAngle',
    'breakerClosed', 'syncPhaseError', 'syncFrequencyError', 'syncVoltageError',
  ],
  initialize: inputs => ({
    ok: true, state: initialRotorState(inputs.polePairs!, speedPu(inputs)), discrete: { closed: false },
  }),
  evaluate: (time, state, { inputs, discrete }) => {
    const source = sourceAt(inputs, state);
    const bus = infiniteBus(time, inputs);
    const delta = wrapAngle(source.referenceAngle - bus.gridPhase);
    const emfPu = source.internalEmf.re;
    const internalEmf = fromPolar(emfPu, delta);
    const shared = {
      ...source, internalEmf, gridPhase: bus.gridPhase, gridVoltage: bus.gridVoltage, powerAngle: delta,
    };
    if (!discrete.closed) {
      const port = gridPort(bus, null, internalEmf);
      return {
        ok: true, derivatives: [source.angularSpeed, 0],
        algebraic: {
          ...shared, terminalVoltage: port.terminalVoltage, terminalCurrent: port.terminalCurrent,
          gridActivePower: 0, gridReactivePower: 0,
        },
      };
    }
    const result = gridDynamics(time, state, { ...inputs, emfPu, mechanicalPowerPu: inputs.demoDriveTorque! * state[1] }, delta);
    if (!result.ok) return result;
    const { terminalVoltage, terminalCurrent, grid } = result.algebraic;
    return {
      ok: true, derivatives: result.derivatives,
      algebraic: {
        ...shared, terminalVoltage, terminalCurrent, gridActivePower: grid.activePower, gridReactivePower: grid.reactivePower,
      },
    };
  },
  handleEvent: ({ patch }, checkpoint, proposed) => {
    const closed = checkpoint.context.discrete.closed === true;
    const command = patch.breakerCommand;
    if (patch.shaftSpeedCommand !== undefined && (closed || command === 'close')) {
      return { ok: false, reason: '请在开路时单独设置源侧转速。' };
    }
    if (patch.shaftSpeedCommand !== undefined) {
      return { ok: true, state: [checkpoint.state[0], speedPu(proposed)] };
    }
    if (command === 'open') {
      return closed ? { ok: true, discrete: { closed: false } } : { ok: false, reason: '断路器已断开。' };
    }
    if (command !== 'close') return { ok: true };
    if (closed) return { ok: false, reason: '断路器已闭合。' };
    const source = sourceAt(proposed, checkpoint.state);
    const bus = infiniteBus(checkpoint.time, proposed);
    const voltage = source.internalEmf.re;
    const readings = measureSync(
      { phase: source.referenceAngle, frequency: source.machineFrequency, voltage },
      { phase: bus.gridPhase, frequency: bus.gridFrequency, voltage: bus.gridVoltage.re },
    );
    const reason = interlock(proposed, readings, voltage);
    return reason ? { ok: false, reason } : { ok: true, discrete: { closed: true } };
  },
  observe: ({ context, algebraic: a, state }) => {
    const { inputs, discrete } = context;
    const terminalVoltage = a.terminalVoltage as Complex;
    const terminalCurrent = a.terminalCurrent as Complex;
    const internalEmf = a.internalEmf as Complex;
    const gridVoltage = a.gridVoltage as Complex;
    const base = createPerUnitBase({ ...defaultBaseParameters, ...inputs });
    const meter = measureGenerator(internalEmf, terminalVoltage, terminalCurrent, inputs.statorResistance!, state[1], base);
    const sync = measureSync(
      { phase: argument(terminalVoltage) ?? 0, frequency: Number(a.machineFrequency), voltage: magnitude(terminalVoltage) },
      { phase: 0, frequency: inputs.gridFrequency!, voltage: gridVoltage.re },
    );
    return {
      ok: true,
      data: {
        ...sync, rotorAngle: state[0], rotorSpeedPu: state[1], shaftSpeed: Number(a.shaftSpeed),
        machineFrequency: Number(a.machineFrequency), fieldCurrent: Number(a.fieldCurrent),
        gridPhase: Number(a.gridPhase), gridVoltage, internalEmf, terminalVoltage, terminalCurrent,
        terminalLineRms: meter.terminalLineRms, activePower: discrete.closed ? meter.activePower : 0,
        reactivePower: discrete.closed ? meter.reactivePower : 0,
        electromagneticPower: discrete.closed ? meter.electromagneticPower : 0, powerAngle: Number(a.powerAngle),
        breakerClosed: discrete.closed === true,
      },
    };
  },
};
