import { expect, test } from 'vitest';
import { evaluateAvr, initializeAvr } from '../../src/models/control/avr';
import { evaluateGovernor, initializeGovernor } from '../../src/models/control/governor';
import { initializeGrid } from '../../src/models/network/gridConnected';
import { measureSync } from '../../src/models/network/synchronizer';
import { solveSalientPole } from '../../src/models/sync/salientPole';
import type { ParameterInputs } from '../../src/sim/contracts/parameters';
import { SimulationEngine } from '../../src/sim/core/engine';
import { createPerUnitBase } from '../../src/sim/math/perUnit';
import { instantaneousABC } from '../../src/sim/math/threePhase';
import { createModelRegistry } from '../../src/sim/worker/registry';
import {
  cageReference, excitationReference, gridAngleReference, hydraulicReference, passiveReference, rated, salientReference,
} from '../fixtures/acceptance';

const registry = createModelRegistry();

function experiment(modelId: string, inputs: Partial<ParameterInputs> = {}) {
  const engine = new SimulationEngine(registry, { modelId, modelVersion: '1', inputs, runId: 'acceptance', now: () => 0 });
  if (!engine.snapshot.frame) throw Error(engine.snapshot.diagnostic?.reason);
  return engine;
}

function check(actual: number, reference: number, tolerance = 1e-9) {
  const error = Math.abs(actual - reference);
  expect(error).toBeLessThanOrEqual(tolerance);
  return error;
}

test('TC-E01、M01、M02、M05 基准换算、水力到机械联动及恒转矩解析解', () => {
  const base = createPerUnitBase({ basePower: 10, baseLineVoltage: 6.3, baseFrequency: 50, polePairs: 12, inertiaConstant: 3 });
  const baseError = Math.max(check(base.phaseVoltageBase, rated.phaseV), check(base.currentBase, rated.currentA),
    check(base.impedanceBase, rated.impedance), check(base.ratedSpeedRpm, rated.rpm));
  let waterError = 0;
  for (const [head, gate] of [[45, 0.7], [30, 0.45], [45, 0], [0, 0.7]]) {
    const data = experiment('hydro-workbench', { netHead: head, gateCommand: gate }).snapshot.frame!.data;
    const reference = hydraulicReference(head, gate);
    waterError = Math.max(waterError, check(data.flow!, reference.flow), check(data.hydraulicPower!, reference.hydraulicMW),
      check(data.mechanicalPower!, reference.shaftMW), check(data.mechanicalTorque!, reference.torque, 1e-6) / base.torqueBase);
  }
  const rotor = experiment('hydro-rotor', { demoDriveTorque: 0.12, damping: 0 });
  const start = rotor.snapshot.frame!.data;
  for (let i = 0; i < 500; i++) expect(rotor.singleStep().accepted).toBe(true);
  const end = rotor.snapshot.frame!.data;
  const angle = end.rotorAngle! - start.rotorAngle!;
  const work = 0.12 * 10 / rated.omega * angle;
  const rotorError = Math.max(check(end.rotorSpeedPu!, 1.02), check(angle, rated.omega * 1.01),
    check(end.kineticEnergy! - start.kineticEnergy!, work));
  console.log({ baseError, waterError, rotorError });
});

test('TC-M03、M06、M07、M09 励磁、三相周期及 R/RL/RC 机端与铜损账本', () => {
  let fluxError = 0;
  for (const amps of [0, 100, 200]) {
    const data = experiment('sync-open', { fieldCurrentCommand: amps }).snapshot.frame!.data;
    const reference = excitationReference(amps);
    fluxError = Math.max(fluxError, check(data.poleFlux!, reference.flux), check(data.internalEmf!.re, reference.fluxPu));
    expect(data.powerFactor).toBeNull();
  }
  let circuitError = 0;
  let rmsError = 0;
  for (const [loadBranch, x] of [['R', 0], ['RL', 0.4], ['RC', -0.4]] as const) {
    const data = experiment('sync-fixed-load', { loadBranch }).snapshot.frame!.data;
    const reference = passiveReference(x);
    const i = data.terminalCurrent!;
    const v = data.terminalVoltage!;
    circuitError = Math.max(circuitError, check(i.re, reference.re), check(i.im, reference.im),
      check(v.re, reference.terminalRe), check(v.im, reference.terminalIm),
      check(data.activePower! / 10, reference.active), check(data.reactivePower! / 10, reference.reactive),
      check((data.electromagneticPower! - data.activePower!) / 10, reference.copperLoss),
      check(v.re + 0.02 * i.re - 1.2 * i.im, 1), check(v.im + 0.02 * i.im + 1.2 * i.re, 0));
    let squareSum = 0;
    let powerSum = 0;
    for (let k = 0; k < 200; k++) {
      const angle = 2 * Math.PI * k / 200;
      const abcV = instantaneousABC(v, angle);
      const abcI = instantaneousABC(i, angle);
      squareSum += abcV[0] ** 2;
      powerSum += abcV.reduce((sum, value, phase) => sum + value * abcI[phase], 0);
      check(abcV[0] + abcV[1] + abcV[2], 0);
    }
    rmsError = Math.max(rmsError, check(Math.sqrt(squareSum / 200), Math.hypot(reference.terminalRe, reference.terminalIm)),
      check(powerSum / 600, reference.active));
  }
  console.log({ fluxError, circuitError, rmsError });
});

test('TC-M04、M08、M10 凸极轴分量、线路无功及圆转子平衡根', () => {
  const salient = solveSalientPole({ emfPu: 1.1 }, Math.PI / 6);
  const reference = salientReference();
  const salientError = Math.max(check(salient.activePu, reference.active), check(salient.reactivePu, reference.reactive));
  const { point } = initializeGrid({ emfPu: 1.1, mechanicalPowerPu: 0.4 });
  const i = point.terminalCurrent;
  const lineError = Math.max(check(point.terminalVoltage.re, 1 - 0.1 * i.im), check(point.terminalVoltage.im, 0.1 * i.re),
    check((point.terminal.reactivePower - point.grid.reactivePower) / 10, 0.1 * (i.re ** 2 + i.im ** 2)),
    check(point.terminal.activePower, point.grid.activePower));
  const angleError = check(point.delta, gridAngleReference());
  expect(point.stiffness).toBeGreaterThan(0);
  expect(Math.abs(point.acceleratingPu)).toBeLessThan(1e-7);
  console.log({ salientError, lineError, angleError, residualPu: point.acceleratingPu });
});

test('TC-M11、M12 调差斜率、速率限制和励磁初始导数', () => {
  const gov = initializeGovernor(0.4, 1, { governorMode: 'droop' });
  if (!gov.ok) throw Error(gov.reason);
  const droop = evaluateGovernor(gov.config, gov.state, 0.998);
  const limited = evaluateGovernor(gov.config, gov.state, 0.97);
  if (!droop.ok || !limited.ok) throw Error('调速求解失败');
  const slopeError = check((droop.algebraic.target - 0.4) / (0.998 - 1), -20);
  check(droop.derivatives[0], 0.04 / 0.3);
  check(limited.derivatives[0], 0.25);
  const avr = initializeAvr({ re: 1, im: 0 }, 100, { avrMode: 'auto' });
  if (!avr.ok) throw Error(avr.reason);
  const response = evaluateAvr({ ...avr.config, voltageReference: 1.02 }, avr.state, { re: 0.97, im: 0 });
  if (!response.ok) throw Error(response.reason);
  const avrError = Math.max(check(response.derivatives[0], -0.3), check(response.derivatives[1], 1));
  console.log({ slopeError, avrError });
});

test('TC-M13、M14 鼠笼节点导纳、滑差换向和同期最短角差', () => {
  let cageError = 0;
  for (const speed of [1470, 1500, 1530]) {
    const data = experiment('induction-cage', { machineKind: 'cage', connectionMode: 'grid', inductionSpeedCommand: speed })
      .snapshot.frame!.data;
    const slip = (1500 - speed) / 1500;
    const reference = cageReference(slip);
    cageError = Math.max(cageError, check(data.slip!, slip), check(data.activePower! / 10, reference.active),
      check(data.reactivePower! / 10, reference.reactive), check(data.airGapPower!, reference.gap));
  }
  const source = { phase: -Math.PI + 0.04, frequency: 50.1, voltage: 1.05 };
  const grid = { phase: Math.PI - 0.03, frequency: 50, voltage: 1 };
  const sync = measureSync(source, grid);
  const syncError = Math.max(check(sync.syncPhaseError, Math.atan2(Math.sin(source.phase - grid.phase), Math.cos(source.phase - grid.phase))),
    check(sync.syncFrequencyError, 0.1), check(sync.syncVoltageError, 0.05));
  console.log({ cageError, syncError });
});
