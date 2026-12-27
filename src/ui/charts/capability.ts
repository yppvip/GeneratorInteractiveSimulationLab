import { calculateHydraulics } from '../../models/hydro/hydraulics';
import { calculateTurbine } from '../../models/hydro/turbine';
import { calculateExcitation, type ExcitationInputs } from '../../models/sync/excitation';
import type { ModelInputs } from '../../sim/contracts/model';
import { parameterSchema } from '../../sim/contracts/parameters';

export type Coordinate = [number, number];
export const knee = parameterSchema.fieldCurrentBase.defaultValue;
export const fieldLimit = parameterSchema.fieldCurrentCommand.max;

export function magnetization(inputs: Partial<ExcitationInputs>) {
  const samples: Coordinate[] = [];
  for (let current = 0; current <= fieldLimit; current++) {
    const { poleFlux } = calculateExcitation({ ...inputs, fieldCurrentCommand: current });
    samples.push([current, poleFlux]);
  }
  return samples;
}

// Fixed rated terminal voltage and frequency, with a lossless round-rotor reference.
export function capability(inputs: ModelInputs) {
  const base = inputs.basePower ?? parameterSchema.basePower.defaultValue;
  const salient = inputs.machineKind === 'salient';
  const xs = salient ? inputs.directReactance ?? parameterSchema.directReactance.defaultValue
    : inputs.synchronousReactance ?? parameterSchema.synchronousReactance.defaultValue;
  const emf = calculateExcitation({ fieldCurrentCommand: fieldLimit }).fluxPu;
  const currentRadius = base;
  const fieldCenter = -base / xs;
  const fieldRadius = emf * base / xs;
  const mechanical = calculateTurbine(calculateHydraulics()).mechanicalPower;
  return { salient, xs, currentRadius, fieldCenter, fieldRadius, mechanical };
}

export function limitsAt({ currentRadius, fieldCenter, fieldRadius, mechanical }: ReturnType<typeof capability>,
  [p, q]: Coordinate) {
  return {
    current: Math.hypot(p, q) > currentRadius * (1 + 1e-12),
    field: Math.hypot(p, q - fieldCenter) > fieldRadius * (1 + 1e-12),
    mechanical: p > mechanical,
  };
}

export function circle(center: number, radius: number): Coordinate[] {
  return Array.from({ length: 361 }, (_, degree) => {
    const angle = degree * Math.PI / 180;
    return [radius * Math.cos(angle), center + radius * Math.sin(angle)];
  });
}
