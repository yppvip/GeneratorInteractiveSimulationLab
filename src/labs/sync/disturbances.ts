import type { ModelInputs } from '../../sim/contracts/model';

export const disturbancePatches = {
  loadStep: { loadResistance: 1.2 },
  loadRejection: { loadBranch: 'open' },
  gridTorqueStep: { demoDriveTorque: 0.05 },
  gridOverload: { demoDriveTorque: 1.5 },
} as const satisfies Record<string, ModelInputs>;

/** TC-D01 and TC-D02 use the same physical boundary at either supported step. */
export function disturbancePresets(stepMs: 1 | 2) {
  const targetTick = 1000 / stepMs;
  return {
    loadStep: { targetTick, patch: disturbancePatches.loadStep },
    loadRejection: { targetTick, patch: disturbancePatches.loadRejection },
    gridTorqueStep: { targetTick, patch: disturbancePatches.gridTorqueStep },
    gridOverload: { targetTick, patch: disturbancePatches.gridOverload },
  } as const satisfies Record<string, { targetTick: number; patch: ModelInputs }>;
}
