import { parameterSchema, validateParameters, type ParameterInputs } from '../../sim/contracts/parameters';
import { add, complex, magnitude, multiply, type Complex } from '../../sim/math/complex';
import { measureTerminal } from './measurements';

export type GridInputs = Pick<ParameterInputs,
  'gridFrequency' | 'gridLineVoltage' | 'gridInitialPhase' | 'gridReactance' | 'baseFrequency'
>;

/** The phasor is in the rotating bus reference. Its absolute phase is kept separately. */
export function infiniteBus(time: number, inputs: Partial<GridInputs> = {}) {
  const {
    gridFrequency = parameterSchema.gridFrequency.defaultValue,
    gridLineVoltage = parameterSchema.gridLineVoltage.defaultValue,
    gridInitialPhase = parameterSchema.gridInitialPhase.defaultValue,
    gridReactance = parameterSchema.gridReactance.defaultValue,
    baseFrequency = parameterSchema.baseFrequency.defaultValue,
  } = inputs;
  const validated = validateParameters({ gridFrequency, gridLineVoltage, gridInitialPhase, gridReactance, baseFrequency });
  if (!validated.ok) throw new RangeError(validated.errors.map(error => error.key + ' ' + error.reason).join(' '));
  if (!Number.isFinite(time) || time < 0) throw new RangeError('电网时间须为非负有限值。');
  const gridPhase = gridInitialPhase + 2 * Math.PI * gridFrequency * time;
  if (!Number.isFinite(gridPhase)) throw new RangeError('电网相位超出数值范围。');
  const frequencyPu = gridFrequency / baseFrequency;
  return Object.freeze({
    gridPhase, frequencyPu, gridFrequency,
    gridVoltage: Object.freeze(complex(gridLineVoltage)),
    lineReactance: gridReactance * frequencyPu,
  });
}

type Bus = ReturnType<typeof infiniteBus>;
type ElectricalBase = Parameters<typeof measureTerminal>[2];

/** Null current means an open breaker. The isolated machine retains its own open-circuit voltage. */
export function gridPort(bus: Bus, current: Complex | null, openVoltage: Complex, base?: ElectricalBase) {
  const terminalCurrent = Object.freeze(current ? complex(current.re, current.im) : complex(0));
  const terminalVoltage = Object.freeze(current
    ? add(bus.gridVoltage, multiply(complex(0, bus.lineReactance), terminalCurrent))
    : complex(openVoltage.re, openVoltage.im));
  const terminal = measureTerminal(terminalVoltage, terminalCurrent, base);
  const grid = measureTerminal(bus.gridVoltage, terminalCurrent, base);
  const lineReactivePu = bus.lineReactance * magnitude(terminalCurrent) ** 2;
  return Object.freeze({ ...bus, terminalCurrent, terminalVoltage, terminal, grid, lineReactivePu });
}
