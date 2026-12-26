import {
  defaultBaseParameters, parameterSchema, validateParameters, type ParameterValues,
} from '../../sim/contracts/parameters';
import { createPerUnitBase } from '../../sim/math/perUnit';

export type TurbineInputs = Pick<ParameterValues, 'hydraulicPower'>
  & Partial<Pick<ParameterValues, 'turbineEfficiency' | 'rotorSpeedPu' | 'shaftSpeedBase'>>;

export type TurbineReadings = Pick<ParameterValues, 'mechanicalPower' | 'mechanicalTorque'> & {
  readonly powerLoss: number; // MW
};

const { shaftSpeedBase: defaultSpeedBase } = createPerUnitBase(defaultBaseParameters);

/** M02 water-driven shaft. Speeds outside the M05 operating range cannot supply torque. */
export function calculateTurbine({
  hydraulicPower,
  turbineEfficiency = parameterSchema.turbineEfficiency.defaultValue,
  rotorSpeedPu = parameterSchema.rotorSpeedPu.defaultValue,
  shaftSpeedBase = defaultSpeedBase,
}: TurbineInputs): TurbineReadings {
  const efficiency = validateParameters({ turbineEfficiency }, { edit: 'preset' });
  const shaft = validateParameters({ hydraulicPower, rotorSpeedPu, shaftSpeedBase }, { edit: 'readonly', level: 'L3' });
  if (!efficiency.ok || !shaft.ok) {
    const errors = [...(efficiency.ok ? [] : efficiency.errors), ...(shaft.ok ? [] : shaft.errors)];
    throw new RangeError(errors.map(error => `${error.key} ${error.reason}`).join(' '));
  }
  const mechanicalPower = turbineEfficiency * hydraulicPower;
  const mechanicalTorque = mechanicalPower * 1e6 / (shaftSpeedBase * rotorSpeedPu);
  if (!Number.isFinite(mechanicalTorque)) throw new RangeError('mechanicalTorque 驱动转矩超出数值范围。');
  return Object.freeze({ mechanicalPower, mechanicalTorque, powerLoss: hydraulicPower - mechanicalPower });
}
