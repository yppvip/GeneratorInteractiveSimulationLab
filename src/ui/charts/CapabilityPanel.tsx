import { lazy, Suspense, useState } from 'react';
import type { ModelFrame } from '../../sim/contracts/model';
import './capability.css';

const Charts = lazy(() => import('./CapabilityCharts'));

export function CapabilityPanel({ frame }: { frame: ModelFrame | null | undefined }) {
  const [open, setOpen] = useState(false);
  return (
    <section className="control-panel capability-panel" aria-label="磁化与能力">
      <button aria-expanded={open} disabled={!frame} onClick={() => setOpen(!open)}>
        {open ? '收起磁化与 P–Q 能力' : '磁化与 P–Q 能力'}
      </button>
      {open && frame && <Suspense fallback={<p role="status">正在加载磁化与能力图</p>}>
        <Charts frame={frame} />
      </Suspense>}
    </section>
  );
}
