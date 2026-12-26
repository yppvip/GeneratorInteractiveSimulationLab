import { defaultBaseParameters, parameterSchema, validateParameters } from '../../sim/contracts/parameters';
import { complex, divide, fromPolar, subtract } from '../../sim/math/complex';
import { createPerUnitBase, electricalToMechanical, referenceAngle } from '../../sim/math/perUnit';
import { evaluateRotor } from '../hydro/rotor';
import { MIN_IMPEDANCE_PU, type RoundRotorInputs } from '../sync/roundRotor';
import { lossOfSynchronism, powerAngleGuard, speedProtection } from '../sync/protectionLimits';
import { gridPort, infiniteBus, type GridInputs } from './infiniteBus';
import { measureGenerator } from './measurements';

export type GridMachine = Partial<GridInputs & RoundRotorInputs> & {
  readonly emfPu: number;
  readonly mechanicalPowerPu: number;
  readonly basePower?: number;
  readonly baseLineVoltage?: number;
  readonly damping?: number;
  readonly inertiaConstant?: number;
  readonly polePairs?: number;
};

function configuration(input: GridMachine) {
  const {
    statorResistance = parameterSchema.statorResistance.defaultValue,
    synchronousReactance = parameterSchema.synchronousReactance.defaultValue,
    damping = parameterSchema.damping.defaultValue,
    inertiaConstant = defaultBaseParameters.inertiaConstant,
    polePairs = defaultBaseParameters.polePairs,
    baseFrequency = defaultBaseParameters.baseFrequency,
    basePower = defaultBaseParameters.basePower,
    baseLineVoltage = defaultBaseParameters.baseLineVoltage,
  } = input;
  const checked = validateParameters({
    statorResistance, synchronousReactance, damping, inertiaConstant, polePairs, baseFrequency, basePower, baseLineVoltage,
  });
  if (!checked.ok) throw new RangeError(checked.errors.map(error => error.key + ' ' + error.reason).join(' '));
  if (!Number.isFinite(input.emfPu) || input.emfPu < 0 || !Number.isFinite(input.mechanicalPowerPu)) {
    throw new RangeError('内部电动势须非负，轴功率和电动势须有限。');
  }
  const base = { inertiaConstant, polePairs, baseFrequency, basePower, baseLineVoltage };
  return { ...input, statorResistance, synchronousReactance, damping, base };
}

/** M10 in the rotating bus frame. The grid frequency sets the electrical reactances. */
export function solveGridPoint(input: GridMachine, delta: number, time = 0, speedPu?: number) {
  const machine = configuration(input);
  const bus = infiniteBus(time, input);
  const speed = speedPu ?? bus.frequencyPu;
  if (!Number.isFinite(speed) || speed < 0.5 || speed > 1.3) throw new RangeError('并网转速须在 0.50～1.30 pu 内。');
  const resistance = machine.statorResistance;
  const reactance = machine.synchronousReactance * bus.frequencyPu + bus.lineReactance;
  const emf = fromPolar(input.emfPu, delta);
  const current = divide(subtract(emf, bus.gridVoltage), complex(resistance, reactance), MIN_IMPEDANCE_PU);
  const base = createPerUnitBase(machine.base);
  const port = gridPort(bus, current, emf, base);
  const measured = measureGenerator(emf, port.terminalVoltage, current, resistance, speed, base);
  const electromagneticPu = measured.electromagneticPower / machine.base.basePower;
  const dampingPu = machine.damping * (speed - 1) * speed;
  const stiffness = input.emfPu * bus.gridVoltage.re * (resistance * Math.sin(delta) + reactance * Math.cos(delta))
    / (resistance ** 2 + reactance ** 2);
  return {
    ...port, delta, emf, measured, electromagneticPu, dampingPu, stiffness,
    acceleratingPu: input.mechanicalPowerPu - electromagneticPu - dampingPu,
  };
}

/** Search the stable rising power branch and refine a bracket without clamping infeasible inputs. */
export function findStableAngle(evaluate: (angle: number) => { acceleratingPu: number; stiffness: number }) {
  const roots: number[] = [];
  const limit = Math.PI / 2;
  let left = -limit;
  let prior = evaluate(left);
  for (let i = 1; i <= 128; i++) {
    const right = -limit + i * Math.PI / 128;
    const next = evaluate(right);
    // At a stationary endpoint, roundoff can turn a tangent into a false sign change.
    const tangent = Math.abs(next.acceleratingPu) <= 1e-14 && Math.abs(next.stiffness) <= 1e-12;
    if (!tangent && prior.acceleratingPu >= 0 && next.acceleratingPu <= 0) {
      let low = left;
      let high = right;
      for (let n = 0; n < 48; n++) {
        const middle = (low + high) / 2;
        if (evaluate(middle).acceleratingPu > 0) low = middle;
        else high = middle;
      }
      const root = (low + high) / 2;
      const point = evaluate(root);
      if (point.stiffness > 1e-12 && Math.abs(point.acceleratingPu) <= 1e-7) roots.push(root);
    }
    left = right;
    prior = next;
  }
  if (!roots.length) throw new RangeError('给定轴功率下无正同步刚度的可行平衡点。');
  return roots.reduce((a, b) => Math.abs(a) <= Math.abs(b) ? a : b);
}

export function initializeGrid(input: GridMachine) {
  const delta = findStableAngle(angle => solveGridPoint(input, angle));
  const point = solveGridPoint(input, delta);
  const polePairs = input.polePairs ?? defaultBaseParameters.polePairs;
  const angle = electricalToMechanical(point.gridPhase + delta + Math.PI / 2, polePairs);
  return { point, state: [angle, point.frequencyPu] as const };
}

export function gridRhs(time: number, state: readonly number[], input: GridMachine) {
  const delta = referenceAngle(state[0], input.polePairs ?? defaultBaseParameters.polePairs) - infiniteBus(time, input).gridPhase;
  if (powerAngleGuard(delta) >= 0) return lossOfSynchronism;
  return gridDynamics(time, state, input, delta);
}

/** The engine uses this RHS for trial points and locates the angle crossing with powerAngleLimit. */
export function gridDynamics(time: number, state: readonly number[], input: GridMachine, delta: number) {
  const protection = speedProtection(state[1]);
  if (protection) return protection;
  const machine = configuration(input);
  const point = solveGridPoint(input, delta, time, state[1]);
  const rotor = evaluateRotor(state, { ...machine.base, damping: machine.damping }, {
    kind: 'power', drivePu: input.mechanicalPowerPu, counterPu: point.electromagneticPu,
  });
  if (!rotor.ok) return rotor;
  return { ok: true as const, derivatives: rotor.derivatives, algebraic: point };
}
