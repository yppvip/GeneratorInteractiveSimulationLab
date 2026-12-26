import { useState } from 'react';
import { FixedSpeedLoadLab } from './FixedSpeedLoadLab';
import { OpenCircuitLab } from './OpenCircuitLab';

export function SyncLab() {
  const [loaded, setLoaded] = useState(false);
  return (
    <>
      <div role="group" aria-label="同步机实验模式" className="sync-modes">
        <button aria-pressed={!loaded} onClick={() => setLoaded(false)}>空载</button>
        <button aria-pressed={loaded} onClick={() => setLoaded(true)}>恒速带载</button>
      </div>
      {loaded ? <FixedSpeedLoadLab /> : <OpenCircuitLab />}
    </>
  );
}
