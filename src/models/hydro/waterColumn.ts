import type { ModelDescriptor } from '../../sim/contracts/model';
import { calculateHydraulics, hydraulicReadings } from './hydraulics';

/** M01 L3. The gate is held at the applied opening during each RK4 step. */
export const waterColumnModel: ModelDescriptor = {
  id: 'hydro-water-column',
  version: '1',
  level: 'L3',
  capabilities: ['water'],
  parameters: ['waterDensity', 'gravity', 'headBase', 'flowBase', 'netHead', 'gateCommand', 'waterStartingTime'],
  channels: ['waterFlowPu', 'gateOpening', 'turbineHead', 'flow', 'hydraulicPower'],
  initialize: water => {
    const { waterFlowPu } = calculateHydraulics(water);
    return { ok: true, state: [waterFlowPu] };
  },
  handleEvent: () => ({ ok: true }),
  evaluate: (_time, [q], { inputs }) => {
    const { gateCommand, netHead, headBase, waterStartingTime } = inputs;
    if (gateCommand! < 0.05 || netHead! < 5 || !Number.isFinite(q) || q < 0 || q > 4) {
      return { ok: false, reason: '刚性水柱要求开度至少 0.05、水头至少 5 m、相对流量在 0～4 pu。' };
    }
    const turbineHead = headBase! * (q / gateCommand!) ** 2;
    const rate = (netHead! - turbineHead) / (headBase! * waterStartingTime!);
    const readings = hydraulicReadings({
      waterDensity: inputs.waterDensity!, gravity: inputs.gravity!, flowBase: inputs.flowBase!,
    }, gateCommand!, q, turbineHead);
    return { ok: true, derivatives: [rate], algebraic: { ...readings } };
  },
  observe: ({ algebraic: a }) => ({
    ok: true,
    data: {
      gateOpening: Number(a.gateOpening), waterFlowPu: Number(a.waterFlowPu), flow: Number(a.flow),
      turbineHead: Number(a.turbineHead), hydraulicPower: Number(a.hydraulicPower),
    },
  }),
};
