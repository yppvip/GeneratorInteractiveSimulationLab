// Independent references from the documented inputs. No imports from the simulator.
export const rated = {
  phaseV: 6300 / Math.sqrt(3),
  currentA: 10e6 / (Math.sqrt(3) * 6300),
  impedance: 6300 ** 2 / 10e6,
  rpm: 60 * 50 / 12,
  omega: 2 * Math.PI * 50 / 12,
};

export function hydraulicReference(head: number, gate: number) {
  const flow = 25 * gate * Math.sqrt(head / 45);
  const watts = 1000 * 9.81 * head * flow;
  return { flow, hydraulicMW: watts / 1e6, shaftMW: watts * 0.9 / 1e6, torque: watts * 0.9 / rated.omega };
}

export function excitationReference(amps: number) {
  const current = amps / 100;
  const fluxPu = current <= 1 ? current : 1 - Math.expm1(-2 * (current - 1)) / 2;
  const flux = rated.phaseV * Math.SQRT2 / (2 * Math.PI * 50 * 100 * 0.95);
  return { fluxPu, flux: flux * fluxPu };
}

// Solve the series circuit by its real and imaginary components.
export function passiveReference(loadX: number) {
  const norm = 1.62 ** 2 + (1.2 + loadX) ** 2;
  const re = 1.62 / norm;
  const im = -(1.2 + loadX) / norm;
  return {
    re, im, terminalRe: 1.6 * re - loadX * im, terminalIm: 1.6 * im + loadX * re,
    active: 1.6 / norm, reactive: loadX / norm, copperLoss: 0.02 / norm,
  };
}

// Resolve the bus voltage on the rotor axes and rotate the current back to the bus.
export function salientReference() {
  const angle = Math.PI / 6;
  const d = (1.1 - Math.cos(angle)) / 1.7;
  const q = Math.sin(angle) / 1;
  return { active: d * Math.sin(angle) + q * Math.cos(angle), reactive: d * Math.cos(angle) - q * Math.sin(angle) };
}

// Invert the sinusoidal power-angle equation on its positive-stiffness branch.
export function gridAngleReference() {
  const impedance = Math.hypot(0.02, 1.3);
  return Math.atan2(0.02, 1.3) + Math.asin((0.4 * impedance ** 2 - 0.02 * 1.1 ** 2) / (1.1 * impedance));
}

// Solve the cage circuit by nodal admittances, opening the rotor branch at zero slip.
export function cageReference(slip: number) {
  const statorNorm = 0.02 ** 2 + 0.12 ** 2;
  const g = 0.02 / statorNorm;
  const b = -0.12 / statorNorm;
  const rotorR = slip === 0 ? 0 : 0.025 / slip;
  const rotorNorm = rotorR ** 2 + 0.12 ** 2;
  const parallelG = slip === 0 ? 0 : rotorR / rotorNorm;
  const parallelB = -1 / 3 - (slip === 0 ? 0 : 0.12 / rotorNorm);
  const totalG = g + parallelG;
  const totalB = b + parallelB;
  const norm = totalG ** 2 + totalB ** 2;
  const gapRe = (g * totalG + b * totalB) / norm;
  const gapIm = (b * totalG - g * totalB) / norm;
  const inputRe = g * (1 - gapRe) + b * gapIm;
  const inputIm = b * (1 - gapRe) - g * gapIm;
  return { active: -inputRe, reactive: inputIm, gap: (gapRe ** 2 + gapIm ** 2) * parallelG };
}
