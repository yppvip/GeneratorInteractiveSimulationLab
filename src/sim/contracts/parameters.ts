import type { Complex } from '../math/complex';
import { synchronousSpeedRpm, type BaseParameters } from '../math/perUnit';

const structure = { kind: 'S', edit: 'reset' } as const;
const preset = { kind: 'S', edit: 'preset' } as const;
const presetControl = { kind: 'C', edit: 'preset' } as const;
const control = { kind: 'C', edit: 'step' } as const;
const state = { kind: 'X', edit: 'readonly' } as const;
const output = { kind: 'O', edit: 'readonly' } as const;
const inductionPolePairs = 2;

type Access = typeof structure | typeof preset | typeof presetControl | typeof control | typeof state | typeof output;
type NumericDefault = number | null | undefined;

function field<const A extends Access, const T extends string, D>(
  label: string, symbol: string, unit: string, access: A, type: T, defaultValue: D,
) {
  return Object.freeze({ label, symbol, unit, ...access, type, defaultValue });
}

function numeric<
  const A extends Access, D extends NumericDefault,
  Min extends number | undefined, Max extends number | undefined,
>(
  label: string, symbol: string, unit: string, access: A, defaultValue: D,
  min: Min, max: Max, integer = false,
) {
  return Object.freeze({ ...field(label, symbol, unit, access, 'number', defaultValue), min, max, integer });
}

function choice<const A extends Access, const T extends string>(
  label: string, symbol: string, unit: string, access: A, defaultValue: T, options: readonly T[],
) {
  return Object.freeze({ ...field(label, symbol, unit, access, 'enum', defaultValue), options: Object.freeze(options) });
}

function phasor(label: string, symbol: string) {
  return Object.freeze({ ...field(label, symbol, 'pu', output, 'complex', undefined), representation: 'phaseRms' });
}

function instantaneous(label: string, symbol: string, unit: 'V' | 'A') {
  return Object.freeze({ ...field(label, symbol, unit, output, 'triple', undefined), representation: 'instantaneousABC' });
}

/** Undefined defaults are derived by the selected model or its equilibrium initialization. */
export const parameterSchema = Object.freeze({
  basePower: numeric('三相功率基准', 'Sb', 'MVA', structure, 10, 0.1, 1000),
  baseLineVoltage: numeric('线电压基准', 'Vb,LL', 'kV', structure, 6.3, 0.2, 35),
  baseFrequency: numeric('基准频率', 'fb', 'Hz', structure, 50, 45, 65),
  polePairs: numeric('机组极对数', 'p', '个', structure, 12, 1, 40, true),
  phaseVoltageBase: numeric('相电压基准', 'Vb,ph', 'V', output, undefined, 0, undefined),
  currentBase: numeric('电流基准', 'Ib', 'A', output, undefined, 0, undefined),
  impedanceBase: numeric('阻抗基准', 'Zb', 'Ω', output, undefined, 0, undefined),
  shaftSpeedBase: numeric('机械角速基准', 'ωmb', 'rad/s', output, undefined, 0, undefined),
  torqueBase: numeric('转矩基准', 'Tb', 'N·m', output, undefined, 0, undefined),
  waterDensity: numeric('水密度', 'ρ', 'kg/m³', structure, 1000, 950, 1050),
  gravity: numeric('重力加速度', 'g', 'm/s²', structure, 9.81, 9.7, 9.9),
  headBase: numeric('水头基准', 'Hb', 'm', structure, 45, 5, 80),
  flowBase: numeric('流量基准', 'Qb', 'm³/s', structure, 25, 1, 100),
  netHead: numeric('净水头', 'Hn', 'm', control, 45, 0, 80),
  gateCommand: numeric('导叶目标', 'u_cmd', '1', control, 0.7, 0, 1),
  gateBias: numeric('导叶偏置', 'ubias', '1', presetControl, undefined, 0, 1),
  gateOpening: numeric('导叶实际开度', 'u', '1', state, undefined, 0, 1),
  waterStartingTime: numeric('水柱时间常数', 'Tw', 's', structure, 1.5, 0.5, 5),
  waterFlowPu: numeric('相对流量', 'q', 'pu', state, undefined, 0, 4),
  flow: numeric('流量', 'Q', 'm³/s', output, undefined, 0, undefined),
  turbineHead: numeric('有效水头', 'Ht', 'm', output, undefined, 0, undefined),
  hydraulicPower: numeric('水力功率', 'Ph', 'MW', output, undefined, 0, undefined),
  turbineEfficiency: numeric('水轮效率', 'η', '1', preset, 0.9, 0.5, 0.95),
  mechanicalPower: numeric('轴功率', 'Pm', 'MW', output, undefined, 0, undefined),
  mechanicalTorque: numeric('驱动转矩', 'Tm', 'N·m', output, undefined, 0, undefined),
  demoDriveTorque: numeric('轴输入', 'Tin', 'pu', control, 0, -1.5, 1.5),
  demoCounterTorque: numeric('反扭矩演示', 'Tload', 'pu', control, 0, -1.5, 1.5),
  inertiaConstant: numeric('转动惯量常数', 'Hj', 's', structure, 3, 1, 10),
  shaftInertia: numeric('转动惯量', 'J', 'kg·m²', output, undefined, 0, undefined),
  damping: numeric('增量阻尼', 'D', 'pu', structure, 0.5, 0, 3),
  shaftSpeedCommand: numeric('给定转速', 'n_cmd', 'rpm', control, 250, 0, undefined),
  rotorAngle: numeric('转子机械角', 'θm', 'rad', state, undefined, undefined, undefined),
  rotorSpeedPu: numeric('转子速度', 'ωpu', 'pu', state, 1, 0, undefined),
  shaftSpeed: numeric('转速', 'n', 'rpm', output, undefined, 0, undefined),
  machineFrequency: numeric('基波频率', 'f', 'Hz', output, undefined, 0, undefined),
  powerAngle: numeric('功角', 'δ', 'rad', output, undefined, undefined, undefined),
  kineticEnergy: numeric('动能', 'Ek', 'MJ', output, undefined, 0, undefined),
  fieldCurrentCommand: numeric('手动励磁电流', 'If,cmd', 'A', control, 100, 0, 200),
  fieldCurrent: numeric('场电流', 'If', 'A', state, undefined, 0, 200),
  poleFlux: numeric('实际磁通', 'Φ', 'Wb', output, undefined, 0, undefined),
  fluxBase: numeric('磁通基准', 'Φb', 'Wb', output, undefined, 0, undefined),
  fieldCurrentBase: numeric('场电流基准', 'Ifb', 'A', structure, 100, 100, 100),
  turnsPerPhase: numeric('串联匝数', 'N', '匝', structure, 100, 20, 300, true),
  windingFactor: numeric('绕组系数', 'kw', '1', structure, 0.95, 0.7, 1),
  internalEmf: phasor('内部基波电动势', 'E'),
  statorResistance: numeric('电枢电阻', 'Ra', 'pu', structure, 0.02, 0, 0.1),
  synchronousReactance: numeric('同步电抗', 'Xs,b', 'pu', structure, 1.2, 0.2, 3),
  directReactance: numeric('直轴电抗', 'Xd,b', 'pu', structure, 1.6, 0.2, 3),
  quadratureReactance: numeric('交轴电抗', 'Xq,b', 'pu', structure, 0.9, 0.2, 3),
  connectionMode: choice('端口拓扑类型', 'mode', '1', control, 'open', ['open', 'fixedSpeedLoad', 'island', 'grid']),
  machineKind: choice('发电机类型', 'kind', '1', structure, 'round', ['round', 'salient', 'cage']),
  loadBranch: choice('负载支路', 'type', '1', control, 'R', ['open', 'R', 'RL', 'RC']),
  loadResistance: numeric('负载电阻', 'R', 'pu', control, 1.6, 0.3, 5),
  loadInductiveReactance: numeric('额定感抗', 'XL,b', 'pu', control, 0.4, 0, 1),
  loadCapacitiveReactance: numeric('额定容抗', 'XC,b', 'pu', control, 0.4, 0.01, 1),
  gridFrequency: numeric('外部频率', 'fg', 'Hz', presetControl, 50, 45, 55),
  gridLineVoltage: numeric('电网线电压设定', 'Vg', 'pu', presetControl, 1, 0.8, 1.2),
  gridInitialPhase: numeric('电网初相', 'θg0', 'rad', preset, 0, -Math.PI, Math.PI),
  gridReactance: numeric('线路电抗', 'Xg,b', 'pu', preset, 0.1, 0.05, 0.5),
  gridPhase: numeric('电网相位', 'θg', 'rad', output, undefined, undefined, undefined),
  terminalVoltage: phasor('机端相量电压', 'Vt'),
  gridVoltage: phasor('并网点相量电压', 'Vg'),
  terminalCurrent: phasor('注入电流', 'I'),
  activePower: numeric('机端有功功率', 'P', 'MW', output, undefined, undefined, undefined),
  reactivePower: numeric('机端无功功率', 'Qe', 'Mvar', output, undefined, undefined, undefined),
  apparentPower: numeric('机端视在功率', 'abs(S)', 'MVA', output, undefined, 0, undefined),
  electromagneticPower: numeric('轴电磁功率', 'Pe', 'MW', output, undefined, undefined, undefined),
  electromagneticTorque: numeric('电磁转矩', 'T_e', 'N·m', output, undefined, undefined, undefined),
  powerFactor: numeric('功率因数', 'PF', '1', output, null, 0, 1),
  voltageCurrentPhase: numeric('电压电流相位差', '∠V−∠I', 'rad', output, null, -Math.PI, Math.PI),
  terminalLineRms: numeric('线电压有效值', 'VLL', 'V', output, undefined, 0, undefined),
  phaseVoltages: instantaneous('三相瞬时电压', 'vABC', 'V'),
  phaseCurrents: instantaneous('三相瞬时电流', 'iABC', 'A'),
  speedReference: numeric('调速参考', 'ωref', 'pu', control, 1, 0.95, 1.05),
  governorDroop: numeric('调差', 'Rgov', 'pu', preset, 0.05, 0.02, 0.1),
  gateTimeConstant: numeric('导叶执行时间', 'Tg', 's', preset, 0.3, 0.1, 2),
  gateOpenRate: numeric('导叶开启速率', 'ropen', 's⁻¹', preset, 0.25, 0.05, 1),
  gateCloseRate: numeric('导叶关闭速率', 'rclose', 's⁻¹', preset, 0.25, 0.05, 1),
  govKp: numeric('调速比例增益', 'Kp', '1', preset, 2, 0, 10),
  govKi: numeric('调速积分增益', 'Ki', 's⁻¹', preset, 0.4, 0, 2),
  govKd: numeric('调速微分增益', 'Kd', 's', preset, 0, 0, 0.1),
  govTf: numeric('调速滤波时间', 'Tf', 's', preset, 0.1, 0.03, 0.5),
  govIntegral: numeric('调速积分', 'z', 's·pu', state, 0, undefined, undefined),
  governorFilteredSpeed: numeric('滤波速度', 'yf', 'pu', state, undefined, undefined, undefined),
  governorMode: choice('调速器模式', 'govMode', '1', control, 'manual', ['manual', 'droop', 'pid']),
  avrMode: choice('励磁控制模式', 'avrMode', '1', control, 'manual', ['manual', 'auto']),
  voltageReference: numeric('AVR参考', 'Vref', 'pu', control, undefined, 0.7, 1.2),
  fieldBias: numeric('励磁偏置', 'ibias', 'pu', state, undefined, undefined, undefined),
  avrGain: numeric('AVR增益', 'Ka', '1', preset, 10, 1, 50),
  voltageFilterTime: numeric('电压滤波时间', 'Ta', 's', preset, 0.1, 0.03, 0.5),
  fieldTime: numeric('励磁时间常数', 'Te', 's', preset, 0.2, 0.05, 1),
  voltageMeasured: numeric('端电压滤波状态', 'vmeas', 'pu', state, undefined, 0, undefined),
  maxSyncPhase: numeric('同期相差阈值', 'θlim', '°', preset, 10, 1, 20),
  maxSyncFrequency: numeric('同期频差阈值', 'flim', 'Hz', preset, 0.1, 0.02, 0.5),
  maxSyncVoltage: numeric('同期电压差阈值', 'Vlim', '1', preset, 0.05, 0.01, 0.1),
  breakerCommand: choice('断路器请求', 'cmd', '1', control, 'none', ['none', 'close', 'open']),
  breakerClosed: field('断路器状态', 'closed', '1', state, 'boolean', false),
  sourcePhaseSequence: choice('源侧相序', 'seqs', '1', preset, 'ABC', ['ABC', 'ACB']),
  gridPhaseSequence: choice('电网相序', 'seqg', '1', preset, 'ABC', ['ABC', 'ACB']),
  syncPhaseError: numeric('同期相差', 'Δθ', 'rad', output, undefined, -Math.PI, Math.PI),
  syncFrequencyError: numeric('同期频差', 'Δf', 'Hz', output, undefined, undefined, undefined),
  syncVoltageError: numeric('同期相对电压差', 'ΔV', '1', output, undefined, undefined, undefined),
  inductionStatorR: numeric('异步机定子电阻', 'R1', 'pu', structure, 0.02, 0.005, 0.15),
  inductionRotorR: numeric('异步机转子电阻', 'R2′', 'pu', structure, 0.025, 0.005, 0.15),
  inductionStatorX: numeric('异步机定子漏抗', 'X1', 'pu', structure, 0.12, 0.03, 0.5),
  inductionRotorX: numeric('异步机转子漏抗', 'X2′', 'pu', structure, 0.12, 0.03, 0.5),
  inductionMagnetizingX: numeric('磁化电抗', 'Xm', 'pu', structure, 3, 0.5, 8),
  inductionSpeedCommand: numeric('异步机转速给定', 'n_ind', 'rpm', control, 1530, 0, undefined),
  synchronousSpeed: numeric('同步速', 'ns', 'rpm', output, undefined, 0, undefined),
  slip: numeric('滑差', 's', '1', output, undefined, -0.1, 0.1),
  rotorFrequency: numeric('转子频率', 'fr', 'Hz', output, undefined, 0, undefined),
  referredRotorCurrent: phasor('折算转子电流', 'I2′'),
  airGapPower: numeric('气隙功率', 'Pag', 'pu', output, undefined, undefined, undefined),
  rotorCopperLoss: numeric('转子铜损', 'Pcu2', 'pu', output, undefined, 0, undefined),
  convertedPower: numeric('机械转换功率', 'Pconv', 'pu', output, undefined, undefined, undefined),
  simulationStep: numeric('固定积分步长', 'h', 'ms', structure, 2, 1, 2, true),
  tick: numeric('整数步', 'k', '1', state, 0, 0, undefined, true),
  simulatedTime: numeric('模拟时间', 't', 's', output, 0, 0, undefined),
  playbackSpeed: numeric('播放倍率', 'speed', '1', control, 1, 0.25, 2),
});

export type ParameterKey = keyof typeof parameterSchema;
type Definition = typeof parameterSchema[ParameterKey];
type Value<D> = D extends { type: 'enum'; options: readonly (infer T)[] } ? T
  : D extends { type: 'boolean' } ? boolean
  : D extends { type: 'complex' } ? Complex
  : D extends { type: 'triple' } ? readonly [number, number, number]
  : D extends { defaultValue: null } ? number | null
  : number;

export type ParameterValues = { readonly [K in ParameterKey]: Value<typeof parameterSchema[K]> };
export type InputKey = { [K in ParameterKey]: typeof parameterSchema[K]['edit'] extends 'readonly' ? never : K }[ParameterKey];
export type ParameterInputs = Pick<ParameterValues, InputKey>;
export type ParameterPatch = Partial<ParameterValues>;

export const defaultBaseParameters: BaseParameters = Object.freeze({
  basePower: parameterSchema.basePower.defaultValue,
  baseLineVoltage: parameterSchema.baseLineVoltage.defaultValue,
  baseFrequency: parameterSchema.baseFrequency.defaultValue,
  polePairs: parameterSchema.polePairs.defaultValue,
  inertiaConstant: parameterSchema.inertiaConstant.defaultValue,
});

export function parameterDefaults(machineKind: ParameterInputs['machineKind'] = 'round'): Partial<ParameterInputs> {
  const defaults = Object.fromEntries(Object.entries(parameterSchema)
    .filter(([, entry]) => entry.edit !== 'readonly' && entry.defaultValue !== undefined)
    .map(([key, entry]) => [key, entry.defaultValue]));
  // The synchronous and induction teaching examples use different pole counts.
  if (machineKind === 'cage') {
    defaults.polePairs = inductionPolePairs;
    delete defaults.shaftSpeedCommand;
  } else {
    delete defaults.inductionSpeedCommand;
  }
  return Object.freeze({ ...defaults, machineKind });
}

export interface ValidationOptions {
  /** A reset may initialize all inputs. A preset may also initialize step controls. */
  readonly edit?: 'reset' | 'preset' | 'step' | 'readonly';
  readonly current?: ParameterPatch;
  readonly level?: 'L1' | 'L2' | 'L3';
  readonly syncDemo?: boolean;
}

export interface ParameterError {
  readonly key: string;
  readonly reason: string;
}

export type ValidationResult =
  | { readonly ok: true; readonly values: ParameterPatch }
  | { readonly ok: false; readonly errors: readonly ParameterError[] };

function validShape(entry: Definition, value: unknown): boolean {
  if (value === null) return entry.defaultValue === null;
  switch (entry.type) {
    case 'number':
      return typeof value === 'number' && Number.isFinite(value) && (!entry.integer || Number.isSafeInteger(value));
    case 'enum':
      return typeof value === 'string' && entry.options.some(option => option === value);
    case 'boolean':
      return typeof value === 'boolean';
    case 'triple':
      return Array.isArray(value) && value.length === 3 && [...value].every(Number.isFinite);
    case 'complex':
      return typeof value === 'object' && Object.keys(value).length === 2
        && Object.hasOwn(value, 're') && Object.hasOwn(value, 'im') && 're' in value && 'im' in value
        && Number.isFinite(value.re) && Number.isFinite(value.im);
  }
}

function canEdit(entry: Definition, edit: NonNullable<ValidationOptions['edit']>): boolean {
  if (edit === 'readonly' || entry.edit === 'readonly') return edit === entry.edit;
  return edit === 'reset' || edit === entry.edit || (edit === 'preset' && entry.edit === 'step');
}

const positiveReadings = new Set<ParameterKey>([
  'phaseVoltageBase', 'currentBase', 'impedanceBase', 'shaftSpeedBase', 'torqueBase',
  'shaftInertia', 'fluxBase', 'synchronousSpeed',
]);

function checkBounds(key: ParameterKey, value: unknown, entry: Definition): string | undefined {
  if (entry.type !== 'number' || typeof value !== 'number') return;
  if (positiveReadings.has(key) && value <= 0) return '必须为正数。';
  if (entry.min !== undefined && value < entry.min) return `下限为 ${entry.min} ${entry.unit}。`;
  if (entry.max !== undefined && value > entry.max) return `上限为 ${entry.max} ${entry.unit}。`;
}

function checkRelations(values: ParameterPatch, options: ValidationOptions, errors: ParameterError[]) {
  const {
    baseFrequency = parameterSchema.baseFrequency.defaultValue,
    gridFrequency = parameterSchema.gridFrequency.defaultValue,
    polePairs = values.machineKind === 'cage' ? inductionPolePairs : parameterSchema.polePairs.defaultValue,
    directReactance = parameterSchema.directReactance.defaultValue,
    quadratureReactance = parameterSchema.quadratureReactance.defaultValue,
    statorResistance = parameterSchema.statorResistance.defaultValue,
    connectionMode, loadBranch, shaftSpeedCommand, inductionSpeedCommand,
  } = values;
  if (directReactance < quadratureReactance) {
    errors.push({ key: 'directReactance', reason: '直轴电抗必须大于或等于交轴电抗。' });
  }
  if (values.machineKind === 'salient' && connectionMode === 'grid' && statorResistance !== 0) {
    errors.push({ key: 'statorResistance', reason: '凸极并网模型要求电枢电阻为零。' });
  }
  if (options.level === 'L3') {
    if (values.rotorSpeedPu !== undefined && (values.rotorSpeedPu < 0.5 || values.rotorSpeedPu > 1.3)) {
      errors.push({ key: 'rotorSpeedPu', reason: 'L3 转子速度须在 0.50～1.30 pu 内。' });
    }
    if (values.netHead !== undefined && values.netHead < 5) {
      errors.push({ key: 'netHead', reason: 'L3 净水头下限为 5 m。' });
    }
    for (const key of ['gateCommand', 'gateOpening'] as const) {
      const value = values[key];
      if (value !== undefined && value < 0.05) errors.push({ key, reason: 'L3 导叶开度下限为 0.05。' });
    }
  }
  if (shaftSpeedCommand !== undefined) {
    const rated = synchronousSpeedRpm(baseFrequency, polePairs);
    const minimum = connectionMode === 'fixedSpeedLoad' && loadBranch !== 'open' ? rated / 2 : 0;
    if (shaftSpeedCommand < minimum || shaftSpeedCommand > 2 * rated) {
      errors.push({ key: 'shaftSpeedCommand', reason: `允许范围为 ${minimum}～${2 * rated} rpm。` });
    }
  }
  if (inductionSpeedCommand !== undefined) {
    const synchronous = synchronousSpeedRpm(gridFrequency, values.polePairs ?? inductionPolePairs);
    if (inductionSpeedCommand < 0.9 * synchronous || inductionSpeedCommand > 1.1 * synchronous) {
      errors.push({ key: 'inductionSpeedCommand', reason: '异步机转速须在同步速的 0.90～1.10 倍内。' });
    }
  }
  if (!options.syncDemo) {
    for (const key of ['sourcePhaseSequence', 'gridPhaseSequence'] as const) {
      if (values[key] === 'ACB') errors.push({ key, reason: 'ACB 仅用于同期演示。' });
    }
  }
  if (values.rotorFrequency !== undefined && values.rotorFrequency > 0.1 * gridFrequency) {
    errors.push({ key: 'rotorFrequency', reason: '转子频率不得超过电网频率的 0.1 倍。' });
  }
  if (values.poleFlux !== undefined && values.fluxBase !== undefined && values.poleFlux > 1.433 * values.fluxBase) {
    errors.push({ key: 'poleFlux', reason: '磁通超过基准磁通的 1.433 倍。' });
  }
  if (values.gridVoltage !== undefined) {
    const { re, im } = values.gridVoltage;
    const amplitude = Math.hypot(re, im);
    // A polar-to-Cartesian conversion can round an endpoint by one ULP.
    if (amplitude < 0.8 - Number.EPSILON || amplitude > 1.2 + Number.EPSILON) {
      errors.push({ key: 'gridVoltage', reason: '并网点电压幅值须在 0.80～1.20 pu 内。' });
    }
  }
}

/** Validate a patch atomically against previously validated scenario values. */
export function validateParameters(input: unknown, options: ValidationOptions = {}): ValidationResult {
  if (input === null || typeof input !== 'object' || Array.isArray(input)
    || ![null, Object.prototype].includes(Object.getPrototypeOf(input))) {
    return { ok: false, errors: [{ key: '', reason: '参数必须是键值对象。' }] };
  }
  const errors: ParameterError[] = [];
  const values: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) {
    if (!Object.hasOwn(parameterSchema, key)) {
      errors.push({ key, reason: '未知参数键。' });
      continue;
    }
    const name = key as ParameterKey;
    const entry = parameterSchema[name];
    if (!canEdit(entry, options.edit ?? 'reset')) {
      errors.push({ key, reason: '当前操作不允许修改该参数。' });
    } else if (!validShape(entry, value)) {
      errors.push({ key, reason: `参数类型或数值无效，要求 ${entry.type}（${entry.unit}）。` });
    } else {
      const reason = checkBounds(name, value, entry);
      if (reason) errors.push({ key, reason });
      else if (Array.isArray(value)) values[key] = Object.freeze([...value]);
      else if (value !== null && typeof value === 'object' && 're' in value && 'im' in value) {
        values[key] = Object.freeze({ re: value.re, im: value.im });
      } else values[key] = value;
    }
  }
  if (!errors.length) checkRelations({ ...options.current, ...values }, options, errors);
  return errors.length ? { ok: false, errors } : { ok: true, values: Object.freeze(values) };
}
