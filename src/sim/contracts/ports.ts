import type { Complex } from '../math/complex';
import type { BaseParameters } from '../math/perUnit';

export interface SampleTime {
  readonly tick: number;
  readonly time: number;
  readonly unit: 's';
}

export type PortStatus = { readonly ok: true } | { readonly ok: false; readonly code: string };

interface Port {
  readonly sample: SampleTime;
  readonly status: PortStatus;
  /** Signed relative to the owning component. Negative power reverses the indicated direction. */
  readonly positive: 'out' | 'in';
  readonly activePower: number;
}

export interface MechanicalPort extends Port {
  readonly kind: 'mechanical';
  readonly frame: 'shaft';
  readonly units: { readonly speed: 'rad/s'; readonly torque: 'N·m'; readonly activePower: 'W' };
  readonly speed: number;
  readonly torque: number;
}

export interface DcPort extends Port {
  readonly kind: 'dc';
  readonly frame: 'dc-link';
  readonly units: { readonly voltage: 'V'; readonly current: 'A'; readonly activePower: 'W' };
  readonly voltage: number;
  readonly current: number;
}

export type AcBase = BaseParameters;
export type Abc = readonly [a: number, b: number, c: number];
export interface Dq0 {
  readonly d: number;
  readonly q: number;
  readonly zero: number;
}

export interface ElectricalFrame {
  readonly reference: 'grid' | 'rotor' | 'pll';
  readonly angleRad: number;
}

interface AcPort extends Port {
  readonly kind: 'ac';
  readonly base: AcBase;
  readonly reactivePower: number;
}

export interface PhaseRmsPort extends AcPort {
  readonly frame: 'phase-rms';
  readonly reference: ElectricalFrame;
  readonly units: { readonly voltage: 'pu'; readonly current: 'pu'; readonly activePower: 'MW'; readonly reactivePower: 'Mvar' };
  readonly voltage: Complex;
  readonly current: Complex;
}

interface InstantaneousPort extends AcPort {
  readonly units: { readonly voltage: 'V'; readonly current: 'A'; readonly activePower: 'W'; readonly reactivePower: 'var' };
}

export interface AbcPort extends InstantaneousPort {
  readonly frame: 'abc';
  readonly voltage: Abc;
  readonly current: Abc;
}

export interface DqPort extends InstantaneousPort {
  readonly frame: 'dq0';
  readonly reference: ElectricalFrame;
  readonly convention: 'power-invariant-negative-sin';
  readonly voltage: Dq0;
  readonly current: Dq0;
}

export type AcTerminal = PhaseRmsPort | AbcPort | DqPort;
export type PowerPort = MechanicalPort | DcPort | AcTerminal;

/** A direct connection requires the same representation and sample. Conversion is an explicit operation. */
export function canConnect(a: PowerPort, b: PowerPort): boolean {
  if (!a.status.ok || !b.status.ok || a.kind !== b.kind || a.frame !== b.frame) return false;
  if (a.sample.tick !== b.sample.tick || a.sample.time !== b.sample.time || a.sample.unit !== b.sample.unit) return false;
  if (a.kind !== 'ac' || b.kind !== 'ac') return true;
  const base = a.base;
  if (base.basePower !== b.base.basePower || base.baseLineVoltage !== b.base.baseLineVoltage
    || base.baseFrequency !== b.base.baseFrequency || base.polePairs !== b.base.polePairs
    || base.inertiaConstant !== b.base.inertiaConstant) return false;
  if (a.frame === 'abc' || b.frame === 'abc') return true;
  return a.reference.reference === b.reference.reference && a.reference.angleRad === b.reference.angleRad;
}
