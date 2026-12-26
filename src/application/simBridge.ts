import { MODEL_SCHEMA_VERSION } from '../sim/contracts/model';
import type { SimulationAction, SimulationScene, WorkerCommand } from '../sim/contracts/worker';
import { SnapshotStore } from './snapshotStore';

export class SimBridge {
  private readonly store = new SnapshotStore();
  readonly subscribe = this.store.subscribe;
  readonly getSnapshot = this.store.getSnapshot;
  private worker: Worker | null = null;
  private runId = '';
  private generation = 0;
  private seq = 0;

  connect(scene?: SimulationScene): () => void {
    this.disconnect();
    try {
      this.runId = crypto.randomUUID();
      this.generation = 0;
      this.seq = 0;
      this.store.begin(this.runId, this.generation);
      const worker = new Worker(new URL('../sim/worker/simulation.worker.ts', import.meta.url), { type: 'module' });
      this.worker = worker;
      worker.onmessage = event => {
        if (this.worker === worker) this.store.receive(event.data);
      };
      worker.onerror = () => this.fail(worker, '仿真 Worker 运行失败。');
      worker.onmessageerror = () => this.fail(worker, '仿真快照读取失败。');
      document.addEventListener('visibilitychange', this.onVisibility);
      this.post({ ...this.identity(), type: 'init', hidden: document.hidden, scene });
    } catch {
      this.disconnect();
      this.store.fail('仿真 Worker 启动失败。');
    }
    return () => this.disconnect();
  }

  send(action: SimulationAction): void {
    if (!this.worker || (action.type === 'reset' && this.store.getSnapshot().resetting)) return;
    const command = { ...this.identity(), ...action };
    if (action.type === 'reset') {
      // Invalidate in-flight publications before sending the reset for the old generation.
      this.store.begin(this.runId, ++this.generation);
    }
    this.post(command);
  }

  private identity() {
    return { schemaVersion: MODEL_SCHEMA_VERSION, runId: this.runId, generation: this.generation, seq: this.seq++ } as const;
  }

  private post(command: WorkerCommand): void {
    const worker = this.worker;
    if (!worker) return;
    try {
      worker.postMessage(command);
    } catch {
      this.fail(worker, '仿真命令发送失败。');
    }
  }

  private readonly onVisibility = () => this.send({ type: 'visibility', hidden: document.hidden });

  private fail(worker: Worker, reason: string): void {
    if (this.worker !== worker) return;
    this.disconnect();
    this.store.fail(reason);
  }

  private disconnect(): void {
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.worker?.terminate();
    this.worker = null;
  }
}
