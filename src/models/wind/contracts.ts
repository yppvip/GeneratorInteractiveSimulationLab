import type {
  Abc, AbcPort, AcTerminal, DcPort, Dq0, DqPort, ElectricalFrame, MechanicalPort, PhaseRmsPort, SampleTime,
} from '../../sim/contracts/ports';
import { createPerUnitBase, phasorFromPerUnit, wrapAngle } from '../../sim/math/perUnit';
import { instantaneousABC } from '../../sim/math/threePhase';

export interface WindInput {
  readonly sample: SampleTime;
  readonly windSpeed: number;
  readonly airDensity: number;
  readonly sweptArea: number;
  readonly radius: number;
  readonly pitch: number;
  readonly shaftSpeed: number;
  readonly units: {
    readonly windSpeed: 'm/s'; readonly airDensity: 'kg/m³'; readonly sweptArea: 'm²';
    readonly radius: 'm'; readonly pitch: 'rad'; readonly shaftSpeed: 'rad/s';
  };
}

export interface WindTurbine {
  evaluate(input: WindInput): {
    readonly tipSpeedRatio: number | null;
    readonly powerCoefficient: number;
    readonly shaft: MechanicalPort;
  };
}

export interface DriveTrain {
  readonly gearRatio: number;
  readonly lowSpeed: MechanicalPort;
  readonly highSpeed: MechanicalPort;
}

export interface DfigMachine<T extends AcTerminal> {
  readonly shaft: MechanicalPort;
  readonly stator: T;
  readonly rotor: T;
}

export interface DcLink {
  readonly terminal: DcPort;
  readonly capacitance: number;
  readonly storedEnergy: number;
  readonly units: { readonly capacitance: 'F'; readonly storedEnergy: 'J' };
}

export type ControlTarget =
  | { readonly mode: 'power'; readonly activePower: number; readonly reactivePower: number; readonly units: 'W/var' }
  | { readonly mode: 'dc-voltage'; readonly voltage: number; readonly reactivePower: number; readonly units: 'V/var' };

export interface DqCommand {
  readonly sample: SampleTime;
  readonly reference: ElectricalFrame;
  readonly current: Dq0;
  readonly voltage: Dq0;
  readonly units: { readonly current: 'A'; readonly voltage: 'V' };
  readonly limited: boolean;
}

export interface VectorControl {
  command(target: ControlTarget, measured: DqPort, dc: DcPort, currentLimitA: number): DqCommand;
}

export interface Converter {
  readonly side: 'rotor' | 'grid';
  readonly representation: 'average' | 'pwm';
  readonly mode: 'off' | 'starting' | 'running' | 'limited' | 'faulted';
  readonly ac: DqPort;
  readonly dc: DcPort;
  readonly currentLimitA: number;
  readonly command: DqCommand;
}

const scale = Math.sqrt(2 / 3);
const offset = 2 * Math.PI / 3;

export function abcToDq0([a, b, c]: Abc, angleRad: number): Dq0 {
  const angle = wrapAngle(angleRad);
  const phases = [angle, angle - offset, angle + offset];
  return {
    d: scale * (a * Math.cos(phases[0]) + b * Math.cos(phases[1]) + c * Math.cos(phases[2])),
    q: -scale * (a * Math.sin(phases[0]) + b * Math.sin(phases[1]) + c * Math.sin(phases[2])),
    zero: (a + b + c) / Math.sqrt(3),
  };
}

export function dq0ToAbc({ d, q, zero }: Dq0, angleRad: number): Abc {
  const angle = wrapAngle(angleRad);
  const phase = (theta: number) => scale * (d * Math.cos(theta) - q * Math.sin(theta)) + zero / Math.sqrt(3);
  return [phase(angle), phase(angle - offset), phase(angle + offset)];
}

export function dqPower(voltage: Dq0, current: Dq0) {
  return {
    activePower: voltage.d * current.d + voltage.q * current.q + voltage.zero * current.zero,
    reactivePower: voltage.q * current.d - voltage.d * current.q,
  };
}

/** Reconstruct positive-sequence instantaneous SI values from phase RMS per-unit phasors. */
export function phaseRmsToAbc(port: PhaseRmsPort): AbcPort {
  const { phaseVoltageBase, currentBase } = createPerUnitBase(port.base);
  const angle = port.reference.angleRad;
  return {
    kind: 'ac', frame: 'abc', base: port.base, sample: port.sample, status: port.status, positive: port.positive,
    units: { voltage: 'V', current: 'A', activePower: 'W', reactivePower: 'var' },
    voltage: instantaneousABC(phasorFromPerUnit(port.voltage, phaseVoltageBase), angle),
    current: instantaneousABC(phasorFromPerUnit(port.current, currentBase), angle),
    activePower: port.activePower * 1e6, reactivePower: port.reactivePower * 1e6,
  };
}

export function abcToDqPort(port: AbcPort, reference: ElectricalFrame): DqPort {
  const voltage = abcToDq0(port.voltage, reference.angleRad);
  const current = abcToDq0(port.current, reference.angleRad);
  return {
    ...port, frame: 'dq0', reference, convention: 'power-invariant-negative-sin',
    voltage, current, ...dqPower(voltage, current),
  };
}
