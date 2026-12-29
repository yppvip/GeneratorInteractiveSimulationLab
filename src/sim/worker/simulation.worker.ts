import { MODEL_SCHEMA_VERSION } from '../contracts/model';
import type { WorkerCommand } from '../contracts/worker';
import { SimulationEngine } from '../core/engine';
import { createModelRegistry } from './registry';
import { rotor } from './rotorDemo';
import { SimulationRuntime } from './runtime';
import { replay } from '../core/replay';

let runtime: SimulationRuntime | undefined;

self.onmessage = ({ data }: MessageEvent<WorkerCommand>) => {
  if (!runtime) {
    if (data.type !== 'init' || data.schemaVersion !== MODEL_SCHEMA_VERSION || data.generation !== 0) return;
    const registry = createModelRegistry();
    const scene = data.scene ?? {
      modelId: rotor.id, modelVersion: rotor.version, inputs: { demoDriveTorque: 0.12 },
    };
    const engine = new SimulationEngine(registry, {
      ...scene,
      runId: data.runId,
      now: () => performance.now(),
    });
    if (scene.replay) replay(engine, scene.replay);
    runtime = new SimulationRuntime(engine, snapshot => self.postMessage(snapshot));
  }
  runtime.receive(data);
};
