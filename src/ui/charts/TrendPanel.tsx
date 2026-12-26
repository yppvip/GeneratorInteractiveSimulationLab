import { lazy, Suspense, useState } from 'react';
import type { useSimulation } from '../../application/useSimulation';

const TrendPlot = lazy(() => import('./TrendPlot'));

export function TrendPanel({ simulation, modelId }: { simulation: ReturnType<typeof useSimulation>; modelId: string }) {
  const [open, setOpen] = useState(false);
  const { frame, history, clock, runKey } = simulation;
  return (
    <section className="control-panel" aria-label="趋势与因果" style={{ marginTop: 16 }}>
      <button aria-expanded={open} disabled={!frame} onClick={() => setOpen(!open)}>
        {open ? '收起趋势与因果' : '实时趋势与因果'}
      </button>
      {open && frame && clock && <Suspense fallback={<p role="status">正在加载趋势图</p>}>
        <TrendPlot key={runKey} modelId={modelId} frame={frame} history={history} stepMs={clock.stepMs} />
      </Suspense>}
    </section>
  );
}
