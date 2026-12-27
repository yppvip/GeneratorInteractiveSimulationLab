import type { ModelInputs } from '../../sim/contracts/model';
import type { SimulationScene } from '../../sim/contracts/worker';
import { cageScene } from '../../models/induction/cageModel';
import dynamics from '../dynamics.json';
import hydro from '../hydro.json';
import fixed from '../fixed-speed-load.json';

export const openCircuit: SimulationScene = { modelId: 'sync-open', modelVersion: '1' };
export const grid: SimulationScene = { modelId: 'sync-grid', modelVersion: '1', inputs: { gridInitialPhase: -Math.PI / 36 } };
export const island: SimulationScene = { modelId: 'sync-island', modelVersion: '1', inputs: { loadBranch: 'R' } };

interface Guide {
  scene: SimulationScene;
  goal: string;
  prediction: string;
  action: string;
  measurement: string;
  explanation: string;
}

const dynamic = (preset: keyof typeof dynamics): SimulationScene => ({
  modelId: 'sync-dynamic', modelVersion: '1', inputs: dynamics[preset] as ModelInputs,
});

const loadStep = {
  goal: '观察负荷增加后的频率响应',
  prediction: '负载电阻下降时，转子先加速还是减速？',
  action: '点击负荷阶跃，单步观察初始变化，再播放约 2 秒并暂停。',
  measurement: '记录基波频率、场电流和导叶开度，展开实时趋势比较阶跃前后。',
  explanation: '电磁功率先升高，转子释放动能。调速器随后改变导叶，自动励磁调节机端电压。',
};

export const guides: Record<string, Guide> = {
  'induction-cage': {
    scene: cageScene, goal: '比较同步点两侧的功率方向',
    prediction: '转子略快于旋转磁场时，机端一定送出有功吗？',
    action: '依次选择 1470、1500、1530 rpm，再将转速设为 1500.015 rpm。',
    measurement: '比较滑差、折算转子电流、机端有功与磁化无功。',
    explanation: '同步点转子电流归零，定子仍需励磁。负滑差产生的电功率超过定子铜损时，机端才净送出有功。',
  },
  'hydro-workbench': {
    scene: hydro.hydraulic, goal: '验证导叶开度对流量和轴功率的影响',
    prediction: '水头不变，开度减半时流量和轴功率各变为多少？',
    action: '把导叶目标从 0.70 调至 0.35，保持水头 45 m。',
    measurement: '对照初始流量 17.5 m³/s 和可用轴功率 6.9528375 MW。',
    explanation: '固定水头下流量与开度成正比，轴功率 ηρgHQ 也减半。',
  },
  'hydro-rotor': {
    scene: hydro.rotor, goal: '观察转矩平衡与转速',
    prediction: '轴输入与反向扭矩相等时，转速还会变化吗？',
    action: '单步一次，再把反向扭矩设为 0.12 pu，继续单步。',
    measurement: '比较两次单步后的转速和动能。',
    explanation: '零阻尼时净转矩为零，转速和动能保持不变。',
  },
  'sync-open': {
    scene: openCircuit, goal: '观察磁化饱和',
    prediction: '励磁电流从 100 A 增至 200 A 时，线电压会翻倍吗？',
    action: '保持额定转速，把手动励磁电流设为 200 A。',
    measurement: '对照每极磁通 0.172354 Wb 和额定线电压 6300 V。',
    explanation: '膝点后磁通增长放缓，额定转速下电压随磁通增至约 1.432 倍。',
  },
  'sync-fixed-load': {
    scene: fixed as SimulationScene, goal: '比较感性与容性负载',
    prediction: '哪一种支路会让机端无功变为负值？',
    action: '依次切换至 R–L 和 R–C，保持转速与励磁不变。',
    measurement: '记录机端无功的符号及功率因数。',
    explanation: '感性负载吸收无功，容性负载向机端回送无功。',
  },
  'sync-island': {
    scene: island, goal: '观察孤网卸载后的转速',
    prediction: '断开负载时，原有轴功率会转化成什么？',
    action: '把孤网负载切至开路，单步推进。',
    measurement: '比较开路前后的电磁功率与基波频率。',
    explanation: '卸载使电磁功率归零，轴功率推动转子加速。',
  },
  'sync-grid': {
    scene: grid, goal: '核对同期条件和机端无功',
    prediction: '电压差超限时能否合闸？',
    action: '把励磁设为 80 A 并尝试合闸，恢复 100 A 后再次合闸。',
    measurement: '查看拒绝原因，再比较机端与母线无功。',
    explanation: '同期检查限制电压差。合闸后线路电抗吸收无功，造成两端读数差异。',
  },
  'sync-dynamic:manual': { scene: dynamic('manual'), ...loadStep,
    explanation: '手动模式保持导叶和励磁目标，电磁功率增加时转子释放动能，频率下降。' },
  'sync-dynamic:pid': { scene: dynamic('pid'), ...loadStep },
  'sync-dynamic:droop': { scene: dynamic('droop'), ...loadStep },
  'sync-dynamic:oscillating': { scene: dynamic('oscillating'), ...loadStep,
    explanation: '长水柱使流量响应滞后，负荷阶跃后可观察到持续振荡。' },
  'sync-dynamic:release': {
    scene: dynamic('release'), goal: '辨认甩负荷后的能量去向',
    prediction: '甩负荷后转子动能会增加还是减少？',
    action: '点击甩负荷，单步观察能量流。',
    measurement: '读取电磁功率、转子动能变化率和基波频率。',
    explanation: '负载断开时电磁功率归零，零阻尼下轴功率转为动能。',
  },
  'sync-dynamic:grid': {
    scene: dynamic('grid'), goal: '观察并网转矩扰动',
    prediction: '附加转矩增大时，机端功率能立即跟上吗？',
    action: '点击转矩阶跃 +0.05 pu，单步后播放约 1 秒并暂停。',
    measurement: '比较动能变化率、功角与机端有功的变化。',
    explanation: '额定转速下附加功率为 0.5 MW，先改变动能，再随功角变化传向电网。',
  },
};
