import { MODEL_SCHEMA_VERSION } from '../contracts/model';
import type { WorkerCommand } from '../contracts/worker';
import { ModelRegistry, SimulationEngine } from '../core/engine';
import { hydroWorkbench } from '../../models/hydro/workbench';
import { createRotorModel } from '../../models/hydro/rotor';
import { cageModel } from '../../models/induction/cageModel';
import { openCircuitModel } from '../../models/sync/openCircuit';
import { fixedSpeedLoadModel } from '../../models/sync/fixedSpeedLoad';
import { islandModel } from '../../models/network/island';
import { synchronizerModel } from '../../models/network/synchronizer';
import { dynamicModel } from '../../labs/sync/dynamicModel';
import { rotor } from './rotorDemo';
import { SimulationRuntime } from './runtime';
import { replay } from '../core/replay';

let runtime: SimulationRuntime | undefined;

self.onmessage = ({ data }: MessageEvent<WorkerCommand>) => {
  if (!runtime) {
    if (data.type !== 'init' || data.schemaVersion !== MODEL_SCHEMA_VERSION || data.generation !== 0) return;
    const registry = new ModelRegistry();
    registry.register(rotor);
    registry.register(hydroWorkbench);
    registry.register(createRotorModel());
    registry.register(cageModel);
    registry.register(openCircuitModel);
    registry.register(fixedSpeedLoadModel);
    registry.register(islandModel);
    registry.register(synchronizerModel);
    registry.register(dynamicModel);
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
