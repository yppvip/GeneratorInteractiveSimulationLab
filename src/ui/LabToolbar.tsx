import type { useSimulation } from '../application/useSimulation';
import { parameterSchema } from '../sim/contracts/parameters';
import { SimulationToolbar } from './SimulationToolbar';

export function LabToolbar({ simulation }: { simulation: ReturnType<typeof useSimulation> }) {
  const { bridge, clock, status, reason, reset, resetting } = simulation;
  return (
    <>
      <SimulationToolbar
        status={status} simulatedTime={clock?.simulatedTime ?? null}
        playbackSpeed={clock?.playbackSpeed ?? parameterSchema.playbackSpeed.defaultValue}
        resetting={resetting}
        onPlay={() => bridge.send({ type: 'play' })}
        onPause={() => bridge.send({ type: 'pause' })}
        onStep={() => bridge.send({ type: 'step' })}
        onReset={reset}
        onSpeedChange={speed => bridge.send({ type: 'speed', speed })}
      />
      {reason && <p role="status" className="control-error">{reason}</p>}
    </>
  );
}
