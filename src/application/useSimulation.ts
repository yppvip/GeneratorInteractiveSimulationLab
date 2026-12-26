import { useEffect, useState, useSyncExternalStore } from 'react';
import type { SimulationScene } from '../sim/contracts/worker';
import { SimBridge } from './simBridge';

export function useSimulation(scene: SimulationScene) {
  const [bridge] = useState(() => new SimBridge());
  const { current: received, lastEvent, error, disconnected, resetting } = useSyncExternalStore(
    bridge.subscribe, bridge.getSnapshot, bridge.getSnapshot,
  );
  useEffect(() => bridge.connect(scene), [bridge, scene]);
  // React renders the new scene before the effect connects its worker.
  const current = received?.modelId === scene.modelId ? received : null;
  const clock = current?.clock;
  const status = disconnected ? 'faulted' : clock?.status ?? 'loading';
  const reason = error ?? current?.diagnostic?.reason
    ?? (clock?.reasonCode === 'hidden' || clock?.reasonCode === 'wall-lag' ? clock.reason : null);
  function reset() {
    if (disconnected) bridge.connect(scene);
    else bridge.send({ type: 'reset' });
  }
  return {
    bridge, clock, status, reason, reset, resetting, lastEvent: current ? lastEvent : null, frame: current?.frame,
    runKey: current ? `${current.runId}:${current.generation}` : 'loading',
  };
}
