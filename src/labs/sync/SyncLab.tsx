import { useState } from 'react';
import { FixedSpeedLoadLab } from './FixedSpeedLoadLab';
import { OpenCircuitLab } from './OpenCircuitLab';
import { GridIslandLab } from './GridIslandLab';
import { ControlLab } from './ControlLab';

const modes = ['空载', '恒速带载', '孤网', '并网', '动态'] as const;

export function SyncLab() {
  const [mode, setMode] = useState<(typeof modes)[number]>('空载');
  return (
    <>
      <div role="group" aria-label="同步机实验模式" className="sync-modes">
        {modes.map(item => <button key={item} aria-pressed={mode === item} onClick={() => setMode(item)}>{item}</button>)}
      </div>
      {mode === '空载' && <OpenCircuitLab />}
      {mode === '恒速带载' && <FixedSpeedLoadLab />}
      {(mode === '孤网' || mode === '并网') && <GridIslandLab key={mode} grid={mode === '并网'} />}
      {mode === '动态' && <ControlLab />}
    </>
  );
}
