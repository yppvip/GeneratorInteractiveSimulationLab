import { parameterSchema, validateParameters, type ParameterInputs } from '../../sim/contracts/parameters';
import { complex, conjugate, divide, fromPolar } from '../../sim/math/complex';
import { findStableAngle } from '../network/gridConnected';
import { gridPort, infiniteBus, type GridInputs } from '../network/infiniteBus';

export type SalientInputs = Partial<GridInputs & Pick<ParameterInputs,
  'directReactance' | 'quadratureReactance' | 'statorResistance' | 'damping'
>> & { readonly emfPu: number };

/** M04, zero resistance and balanced fundamental. Angles refer to the remote bus. */
export function solveSalientPole(input: SalientInputs, delta: number, time = 0) {
  const {
    directReactance = parameterSchema.directReactance.defaultValue,
    quadratureReactance = parameterSchema.quadratureReactance.defaultValue,
    statorResistance = 0,
    damping = parameterSchema.damping.defaultValue,
  } = input;
  const validation = validateParameters({
    machineKind: 'salient', connectionMode: 'grid', directReactance, quadratureReactance, statorResistance, damping,
  });
  if (!validation.ok) throw new RangeError(validation.errors.map(error => error.key + ' ' + error.reason).join(' '));
  if (!Number.isFinite(input.emfPu) || input.emfPu < 0 || !Number.isFinite(delta)) {
    throw new RangeError('凸极电动势须非负，电动势与功角须有限。');
  }
  const bus = infiniteBus(time, input);
  const xd = directReactance * bus.frequencyPu + bus.lineReactance;
  const xq = quadratureReactance * bus.frequencyPu + bus.lineReactance;
  const voltage = bus.gridVoltage.re;
  const excitation = input.emfPu * voltage / xd;
  const reluctance = voltage ** 2 * (1 / xq - 1 / xd);
  const activePu = excitation * Math.sin(delta) + reluctance * Math.sin(2 * delta) / 2;
  const reactivePu = excitation * Math.cos(delta)
    - voltage ** 2 * (Math.cos(delta) ** 2 / xd + Math.sin(delta) ** 2 / xq);
  const current = conjugate(divide(complex(activePu, reactivePu), bus.gridVoltage));
  const port = gridPort(bus, current, fromPolar(input.emfPu, delta));
  const stiffness = excitation * Math.cos(delta) + reluctance * Math.cos(2 * delta);
  return { ...port, delta, activePu, reactivePu, stiffness, xd, xq };
}

export function initializeSalient(input: SalientInputs, mechanicalPowerPu: number) {
  if (!Number.isFinite(mechanicalPowerPu)) throw new RangeError('轴功率须有限。');
  const damping = input.damping ?? parameterSchema.damping.defaultValue;
  const delta = findStableAngle(angle => {
    const point = solveSalientPole(input, angle);
    const dampingPu = damping * (point.frequencyPu - 1) * point.frequencyPu;
    return { stiffness: point.stiffness, acceleratingPu: mechanicalPowerPu - point.activePu - dampingPu };
  });
  return solveSalientPole(input, delta);
}
