import { defaultBaseParameters } from '../../sim/contracts/parameters';
import { argument, conjugate, magnitude, multiply, type Complex } from '../../sim/math/complex';
import { createPerUnitBase, fromPerUnit } from '../../sim/math/perUnit';

type ElectricalBase = ReturnType<typeof createPerUnitBase>;
const defaultBase = createPerUnitBase(defaultBaseParameters);
const MIN_APPARENT_PU = 1e-8;

/** Phase RMS phasors in pu. Positive current flows out of the source. */
export function measureTerminal(voltage: Complex, current: Complex, base: ElectricalBase = defaultBase) {
  const power = multiply(voltage, conjugate(current));
  const apparentPu = magnitude(power);
  const powerMW = base.powerBase / 1e6;
  const measurable = apparentPu >= MIN_APPARENT_PU;
  const phaseRms = fromPerUnit(magnitude(voltage), base.phaseVoltageBase);
  const currentRms = fromPerUnit(magnitude(current), base.currentBase);
  return Object.freeze({
    phaseRms, currentRms,
    phasePeak: Math.SQRT2 * phaseRms,
    currentPeak: Math.SQRT2 * currentRms,
    terminalLineRms: Math.sqrt(3) * phaseRms,
    activePower: power.re * powerMW,
    reactivePower: power.im * powerMW,
    apparentPower: apparentPu * powerMW,
    powerFactor: measurable ? Math.abs(power.re) / apparentPu : null,
    voltageCurrentPhase: measurable ? argument(power) : null,
  });
}

/** M03 shaft power includes copper loss. Zero-speed open circuit has zero torque. */
export function measureGenerator(
  internalEmf: Complex, voltage: Complex, current: Complex, statorResistance: number,
  speedPu: number, base: ElectricalBase = defaultBase,
) {
  if (!Number.isFinite(statorResistance) || statorResistance < 0) throw new RangeError('电枢电阻须为非负有限值。');
  if (!Number.isFinite(speedPu) || speedPu < 0) throw new RangeError('转速须为非负有限值。');
  const terminal = measureTerminal(voltage, current, base);
  const powerMW = base.powerBase / 1e6;
  const copperLoss = statorResistance * magnitude(current) ** 2 * powerMW;
  const electromagneticPower = multiply(internalEmf, conjugate(current)).re * powerMW;
  const residual = electromagneticPower - terminal.activePower - copperLoss;
  if (Math.abs(residual) > 1e-8 * powerMW) throw new RangeError('机端功率与铜损账本不闭合。');
  if (speedPu === 0 && magnitude(current) !== 0) throw new RangeError('零转速仅允许开路。');
  const electromagneticTorque = speedPu === 0 ? 0 : electromagneticPower * 1e6 / (base.shaftSpeedBase * speedPu);
  return Object.freeze({ ...terminal, copperLoss, electromagneticPower, electromagneticTorque });
}
