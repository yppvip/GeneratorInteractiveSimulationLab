import { parameterSchema, validateParameters, type ParameterInputs, type ParameterValues } from '../../sim/contracts/parameters';

export type HydraulicInputs = Pick<ParameterInputs,
  'waterDensity' | 'gravity' | 'headBase' | 'flowBase' | 'netHead' | 'gateCommand'
>;

export type HydraulicReadings = Pick<ParameterValues,
  'gateOpening' | 'waterFlowPu' | 'flow' | 'turbineHead' | 'hydraulicPower'
>;

export const hydraulicDefaults: HydraulicInputs = Object.freeze({
  waterDensity: parameterSchema.waterDensity.defaultValue,
  gravity: parameterSchema.gravity.defaultValue,
  headBase: parameterSchema.headBase.defaultValue,
  flowBase: parameterSchema.flowBase.defaultValue,
  netHead: parameterSchema.netHead.defaultValue,
  gateCommand: parameterSchema.gateCommand.defaultValue,
});

/** M01 L1. The net head already accounts for fixed site losses. */
export function calculateHydraulics(inputs: Partial<HydraulicInputs> = {}): HydraulicReadings {
  const values = { ...hydraulicDefaults, ...inputs };
  const validation = validateParameters(values, { level: 'L1' });
  if (!validation.ok) {
    throw new RangeError(validation.errors.map(error => `${error.key} ${error.reason}`).join(' '));
  }

  const { waterDensity, gravity, headBase, flowBase, netHead, gateCommand } = values;
  const gateOpening = gateCommand;
  const turbineHead = netHead;
  const waterFlowPu = gateOpening * Math.sqrt(turbineHead / headBase);
  return hydraulicReadings({ waterDensity, gravity, flowBase }, gateOpening, waterFlowPu, turbineHead);
}

export function hydraulicReadings(
  { waterDensity, gravity, flowBase }: Pick<HydraulicInputs, 'waterDensity' | 'gravity' | 'flowBase'>,
  gateOpening: number, waterFlowPu: number, turbineHead: number,
): HydraulicReadings {
  const flow = flowBase * waterFlowPu;
  const hydraulicPower = waterDensity * gravity * turbineHead * flow / 1e6;
  return Object.freeze({ gateOpening, waterFlowPu, flow, turbineHead, hydraulicPower });
}
