import type { ModelFrame, ModelInputKey } from '../sim/contracts/model';
import { parameterSchema } from '../sim/contracts/parameters';

interface Path {
  readonly direct: string;
  readonly indirect: string;
  readonly metric: string;
}

/** E03–E15. The active topology and controller modes determine the downstream path. */
export function causalPaths(modelId: string, frame: ModelFrame) {
  const { inputs, discrete } = frame.point.context;
  const paths = new Map<ModelInputKey, Path>();
  const add = (keys: ModelInputKey[], direct: string, indirect: string, metric: string) => {
    for (const key of keys) {
      if (inputs[key] !== undefined || discrete[key] !== undefined) paths.set(key, { direct, indirect, metric });
    }
  };
  if (modelId === 'induction-cage') {
    add(['inductionSpeedCommand'], '转速 → 滑差 → 转子频率', '转子电流 → 气隙功率 → 机端有功与无功', 'slip');
    add(['inductionStatorR', 'inductionStatorX', 'inductionRotorR', 'inductionRotorX', 'inductionMagnetizingX'],
      '等效阻抗 → 支路电流', '铜损与磁化无功 → 机端功率', 'reactivePower');
    return paths;
  }
  const dynamic = modelId === 'sync-dynamic';
  const grid = modelId === 'sync-grid' || inputs.connectionMode === 'grid';
  const hydro = modelId === 'hydro-workbench';
  const rotor = modelId === 'hydro-rotor';
  const rotorResponse = grid ? '转速 → 功角 → 母线有功' : '转速 → 基波频率';
  const loadResponse = inputs.avrMode === 'auto' ? '电压滤波 → AVR → 场电流' : '电磁转矩 → 转速 → 基波频率';
  if (hydro || dynamic || modelId === 'sync-island') {
    add(['netHead', 'headBase', 'flowBase', 'waterDensity', 'gravity'], '水头与流量 → 水力功率',
      hydro ? '轴功率 → 驱动转矩' : '轴功率 → ' + rotorResponse, 'hydraulicPower');
    add(['turbineEfficiency'], '轴功率 → 驱动转矩', hydro ? '水力损失' : rotorResponse, 'mechanicalPower');
    if (dynamic) add(['waterStartingTime'], '水柱流量变化率', '有效水头 → 轴功率 → ' + rotorResponse, 'flow');
    if (!dynamic || inputs.governorMode === 'manual') {
      add(['gateCommand'], dynamic ? '导叶目标 → 伺服速率' : '开度 → 流量 → 水力功率',
        hydro ? '轴功率 → 驱动转矩' : '流量 → 轴功率 → ' + rotorResponse, 'gateOpening');
    }
  }
  if (hydro) add(['shaftSpeedCommand'], '给定转速 → 驱动转矩', '机械相角', 'mechanicalTorque');
  if (rotor || (grid && discrete.closed)) {
    add(['demoDriveTorque', 'demoCounterTorque'], '净转矩 → 角加速度',
      rotor ? '转速 → 动能' : rotorResponse, 'rotorSpeedPu');
  }
  add(['inertiaConstant', 'damping'], '转动惯量与阻尼 → 角加速度',
    rotor ? '转速 → 动能' : rotorResponse, 'rotorSpeedPu');
  if (rotor || hydro) return paths;
  if (!dynamic || inputs.avrMode === 'manual') {
    add(['fieldCurrentCommand'], dynamic ? '场电流指令 → 励磁变化率' : '场电流 → 磁通 → 内部电动势',
      grid ? '内部电动势 → 机端电压与无功' : '内部电动势 → 机端电压与有功', 'fieldCurrent');
  }
  add(['statorResistance', 'synchronousReactance'], '定子阻抗 → 机端电流与电压', loadResponse, 'activePower');
  if (grid) {
    add(['gridLineVoltage', 'gridFrequency', 'gridInitialPhase', 'gridReactance'],
      discrete.closed ? '母线相量与线抗 → 机端电压和电流' : '母线相位与电压 → 同期读数',
      discrete.closed ? '电磁转矩 → ' + rotorResponse : '合闸判据 → 断路器状态', 'terminalLineRms');
    add(['breakerCommand', 'sourcePhaseSequence', 'gridPhaseSequence', 'maxSyncPhase', 'maxSyncFrequency', 'maxSyncVoltage'],
      '同期判据 → 断路器状态', '端口重解 → 电磁转矩 → 功角', 'activePower');
    if (!discrete.closed) add(['shaftSpeedCommand'], '转速 → 频率与电动势', '同期读数 → 合闸判据', 'machineFrequency');
  } else {
    add(['loadBranch', 'loadResistance', 'loadInductiveReactance', 'loadCapacitiveReactance'],
      '负载阻抗 → 机端电流与电压 → 电磁功率', loadResponse, 'electromagneticPower');
  }
  if (dynamic) {
    add(['governorMode'], '调速模式 → 导叶目标', '伺服 → 水柱流量 → ' + rotorResponse, 'gateOpening');
    if (inputs.governorMode !== 'manual') {
      add(['speedReference', 'gateTimeConstant', 'gateOpenRate', 'gateCloseRate'], '调速误差 → 导叶伺服',
        '流量 → 轴功率 → ' + rotorResponse, 'gateOpening');
      add(inputs.governorMode === 'pid' ? ['govKp', 'govKi', 'govKd', 'govTf'] : ['governorDroop'],
        '调速器输出 → 开度变化率', '水柱流量 → ' + rotorResponse, 'gateOpening');
    }
    add(['avrMode'], '励磁模式 → 场电流指令', '磁通 → 机端电压与无功', 'fieldCurrent');
    if (inputs.avrMode === 'auto') {
      add(['voltageReference', 'avrGain', 'voltageFilterTime', 'fieldTime'], '电压误差 → 场电流指令',
        '励磁滞后 → 磁通 → 机端电压与无功', 'fieldCurrent');
    }
  }
  return paths;
}

export function CausalPath({ paths, selected, onSelect }: {
  paths: ReturnType<typeof causalPaths>;
  selected: ModelInputKey;
  onSelect: (key: ModelInputKey) => void;
}) {
  const path = paths.get(selected);
  if (!path) return null;
  return (
    <section className="causal-path" aria-label="参数因果路径">
      <label>参数
        <select value={selected} onChange={event => onSelect(event.target.value as ModelInputKey)}>
          {[...paths.keys()].map(key => <option key={key} value={key}>{parameterSchema[key].label}</option>)}
        </select>
      </label>
      <div className="causal-direct"><b>直接影响</b> {path.direct}</div>
      <span aria-hidden="true">→</span>
      <div className="causal-indirect"><b>间接影响</b> {path.indirect}</div>
    </section>
  );
}
