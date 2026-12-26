import type { ModelInputs } from '../../sim/contracts/model';

/** TC-D01 and TC-D02 use the same physical boundary at either supported step. */
export function disturbancePresets(stepMs: 1 | 2) {
  const targetTick = 1000 / stepMs;
  return {
    loadStep: { targetTick, patch: { loadResistance: 1.2 } },
    loadRejection: { targetTick, patch: { loadBranch: 'open' } },
    gridTorqueStep: { targetTick, patch: { demoDriveTorque: 0.05 } },
    gridOverload: { targetTick, patch: { demoDriveTorque: 1.5 } },
  } as const satisfies Record<string, { targetTick: number; patch: ModelInputs }>;
}
