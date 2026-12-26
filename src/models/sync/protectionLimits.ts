import type { ModelLimit } from '../../sim/contracts/model';
import { wrapAngle } from '../../sim/math/perUnit';

/** M05. Stop before solving a motor or turbine outside the dynamic speed domain. */
export function speedProtection(speedPu: number) {
  if (!Number.isFinite(speedPu)) return { ok: false as const, reason: '转速须为有限值。' };
  if (speedPu > 1.3) return { ok: false as const, reason: '转子超速，超过 1.30 pu。' };
  if (speedPu < 0.5) return { ok: false as const, reason: '转子低速，低于 0.50 pu。' };
  return null;
}

export const lossOfSynchronism = { ok: false, reason: '功角达到失步阈值。' } as const;

export function powerAngleGuard(delta: number) {
  return Math.abs(wrapAngle(delta)) - Math.PI / 2;
}

/** M10. The independent source may slip freely while the breaker is open. */
export const powerAngleLimit: ModelLimit = {
  id: 'loss-of-synchronism',
  direction: 'rising',
  guard: ({ context, algebraic }) => context.discrete.closed ? powerAngleGuard(Number(algebraic.powerAngle)) : -1,
  handle: () => lossOfSynchronism,
};
