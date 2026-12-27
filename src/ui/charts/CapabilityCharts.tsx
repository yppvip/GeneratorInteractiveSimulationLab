import type { ModelFrame } from '../../sim/contracts/model';
import { MagnetizationPlot } from './MagnetizationPlot';
import { CapabilityPlot } from './CapabilityPlot';

export default function CapabilityCharts({ frame }: { frame: ModelFrame }) {
  return (
    <div className="capability-charts">
      <MagnetizationPlot frame={frame} />
      <CapabilityPlot frame={frame} />
    </div>
  );
}
