import { ModelRegistry } from '../core/engine';
import { hydroWorkbench } from '../../models/hydro/workbench';
import { createRotorModel } from '../../models/hydro/rotor';
import { cageModel } from '../../models/induction/cageModel';
import { openCircuitModel } from '../../models/sync/openCircuit';
import { fixedSpeedLoadModel } from '../../models/sync/fixedSpeedLoad';
import { islandModel } from '../../models/network/island';
import { synchronizerModel } from '../../models/network/synchronizer';
import { dynamicModel } from '../../labs/sync/dynamicModel';
import { rotor } from './rotorDemo';

export function createModelRegistry() {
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
  return registry;
}
