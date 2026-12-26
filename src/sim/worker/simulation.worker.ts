import { MODEL_SCHEMA_VERSION } from '../contracts/model';
import type { WorkerCommand } from '../contracts/worker';
import { ModelRegistry, SimulationEngine } from '../core/engine';
import { rotor } from './rotorDemo';
import { SimulationRuntime } from './runtime';

let runtime: SimulationRuntime | undefined;

self.onmessage = ({ data }: MessageEvent<WorkerCommand>) => {
  if (!runtime) {
    if (data.type !== 'init' || data.schemaVersion !== MODEL_SCHEMA_VERSION || data.generation !== 0) return;
    const registry = new ModelRegistry();
    registry.register(rotor);
    const engine = new SimulationEngine(registry, {
      runId: data.runId,
      modelId: rotor.id,
      modelVersion: rotor.version,
      now: () => performance.now(),
      inputs: { demoDriveTorque: 0.12 },
    });
    runtime = new SimulationRuntime(engine, snapshot => self.postMessage(snapshot));
  }
  runtime.receive(data);
};
