import { expect, test } from 'vitest';
import { dynamicModel, dynamicPresets } from '../../src/labs/sync/dynamicModel';
import { SAMPLE_CAPACITY } from '../../src/sim/core/history';
import { event, setup } from '../fixtures/rotor';

test('TC-PERF 孤网 PID 与 AVR 负荷阶跃后推进 600 s，核对每步功率及历史容量', () => {
  let now = 0;
  const engine = setup(dynamicModel, { inputs: { ...dynamicPresets.pid, simulationStep: 2 }, now: () => now });
  expect(engine.schedule(event(engine, 500, 1, { loadResistance: 1.2 })).status).toBe('accepted');
  expect(engine.play().accepted).toBe(true);
  let maximumResidual = 0;
  let maximumSamples = 0;
  for (let batch = 0; batch < 12000; batch++) {
    now += 50;
    const result = engine.advanceBatch();
    if (result.advancedTicks !== 25 || result.pendingTicks !== 0) throw new Error('仿真未按固定步长推进。');
    for (const { frame: { data, point, tick } } of result.commits) {
      // The engine validates all state, derivative, algebraic and observation values before committing.
      const residual = data.mechanicalPower! - data.electromagneticPower! - Number(point.algebraic.dampingPower)
        - Number(point.algebraic.acceleratingPowerPu) * point.context.inputs.basePower!;
      if (!Number.isFinite(residual)) throw new Error('功率余额非有限值，tick ' + tick);
      maximumResidual = Math.max(maximumResidual, Math.abs(residual));
    }
    if (batch % 200 === 199) maximumSamples = Math.max(maximumSamples, engine.history.samples.rows.length);
  }
  const { clock, frame, diagnostic } = engine.snapshot;
  const { samples, events } = engine.history;
  expect(clock).toMatchObject({ status: 'running', tick: 300000, simulatedTime: 600 });
  expect(diagnostic).toBeNull();
  expect(frame!.data.machineFrequency).toBeCloseTo(50, 5);
  expect(maximumResidual).toBeLessThan(1e-8);
  expect(maximumSamples).toBe(SAMPLE_CAPACITY);
  expect(samples).toMatchObject({ truncated: true, firstTick: 50, lastTick: 300000 });
  expect(samples.rows).toHaveLength(SAMPLE_CAPACITY);
  expect(events.truncated).toBe(false);
  expect(events.rows[0]).toMatchObject({ kind: 'command', outcome: { status: 'applied', appliedTick: 500 } });
  console.log({ maximumResidual, frequencyHz: frame!.data.machineFrequency, events: events.rows.length });
}, 180000);
