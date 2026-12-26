import type { ModelDescriptor, ModelInputs, PlannedEvent } from '../../src/sim/contracts/model';
import { ModelRegistry, SimulationEngine, type EngineOptions } from '../../src/sim/core/engine';
import { rotor } from '../../src/sim/worker/rotorDemo';

export { initialAngle, omegaBase, rotor } from '../../src/sim/worker/rotorDemo';

export function setup(overrides: Partial<ModelDescriptor> = {}, options: Partial<EngineOptions> = {}) {
  const registry = new ModelRegistry();
  const model = { ...rotor, ...overrides };
  registry.register(model);
  const engine = new SimulationEngine(registry, {
    modelId: model.id, modelVersion: model.version, runId: 'run-a', now: () => 0, ...options,
  });
  return engine;
}

export function event(engine: SimulationEngine, targetTick: number, seq: number, patch: ModelInputs): PlannedEvent {
  return { ...engine.identity, targetTick, seq, patch };
}
