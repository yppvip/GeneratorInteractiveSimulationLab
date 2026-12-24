import type { SimulationStatus } from '../contracts/lifecycle';

export type PauseReason = 'manual' | 'hidden' | 'wall-lag' | 'single-step';
export type FaultReason = 'initialization-failed' | 'tick-failed' | 'clock-invalid';

type ActiveStatus = Extract<SimulationStatus, 'loading' | 'ready' | 'running'>;

export type LifecycleState =
  | { readonly status: ActiveStatus; readonly reasonCode: null; readonly reason: null }
  | { readonly status: 'paused'; readonly reasonCode: PauseReason; readonly reason: string }
  | { readonly status: 'faulted'; readonly reasonCode: FaultReason; readonly reason: string };

export type LifecycleAction =
  | { type: 'initialized' }
  | { type: 'play' }
  | { type: 'pause'; code: Exclude<PauseReason, 'single-step'>; message: string }
  | { type: 'step' }
  | { type: 'fault'; code: FaultReason; message: string }
  | { type: 'reset' };

export function initialLifecycleState(): LifecycleState {
  return { status: 'loading', reasonCode: null, reason: null };
}

/** An illegal action returns null without changing the current lifecycle. */
export function transitionLifecycle(state: LifecycleState, action: LifecycleAction): LifecycleState | null {
  const { status } = state;
  switch (action.type) {
    case 'initialized':
      return status === 'loading' ? { status: 'ready', reasonCode: null, reason: null } : null;
    case 'play':
      return status === 'ready' || status === 'paused'
        ? { status: 'running', reasonCode: null, reason: null }
        : null;
    case 'pause':
      return status === 'running'
        ? { status: 'paused', reasonCode: action.code, reason: action.message }
        : null;
    case 'step':
      return status === 'ready' || status === 'paused'
        ? { status: 'paused', reasonCode: 'single-step', reason: '单步操作' }
        : null;
    case 'fault':
      if (action.code === 'initialization-failed'
        ? status === 'loading'
        : (status === 'ready' || status === 'running' || status === 'paused')) {
        return { status: 'faulted', reasonCode: action.code, reason: action.message };
      }
      return null;
    case 'reset':
      return status === 'loading' ? null : initialLifecycleState();
  }
}
