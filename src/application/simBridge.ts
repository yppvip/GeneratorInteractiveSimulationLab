import { MODEL_SCHEMA_VERSION } from '../sim/contracts/model';
import type { SimulationAction, SimulationScene, WorkerCommand, WorkerSnapshot } from '../sim/contracts/worker';
import { SnapshotStore } from './snapshotStore';

export class SimBridge {
  private readonly store = new SnapshotStore();
  readonly subscribe = this.store.subscribe;
  readonly getSnapshot = this.store.getSnapshot;
  private worker: Worker | null = null;
  private cancelRestore?: () => void;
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
      this.attach(this.createWorker());
      this.post({ ...this.identity(), type: 'init', hidden: document.hidden, scene });
    } catch {
      this.disconnect();
      this.store.fail('仿真 Worker 启动失败。');
    }
    return () => this.disconnect();
  }

  /** Keep the current run available until the candidate Worker has verified the replay. */
  restore(scene: SimulationScene & Required<Pick<SimulationScene, 'replay'>>): Promise<void> {
    this.cancelRestore?.();
    const runId = crypto.randomUUID();
    return new Promise((resolve, reject) => {
      const worker = this.createWorker();
      const fail = (message: string) => {
        worker.terminate();
        this.cancelRestore = undefined;
        reject(new Error(message));
      };
      this.cancelRestore = () => fail('实验已切换，恢复已取消。');
      worker.onerror = () => fail('恢复失败，请检查模型版本、初值和事件。');
      worker.onmessageerror = () => fail('恢复快照读取失败。');
      worker.onmessage = ({ data }: MessageEvent<WorkerSnapshot>) => {
        if (data.runId !== runId || data.generation !== 0 || data.schemaVersion !== MODEL_SCHEMA_VERSION ||
          !data.frame || data.clock.status === 'faulted' || data.frame.tick !== scene.replay.final.tick) {
          return fail('恢复结果与记录不匹配。');
        }
        this.cancelRestore = undefined;
        this.disconnect();
        this.runId = runId;
        this.generation = 0;
        this.seq = 1;
        for (const row of scene.replay.events) {
          if (row.kind === 'command') this.seq = Math.max(this.seq, row.outcome.event.seq + 1);
        }
        this.store.begin(runId, 0);
        this.attach(worker);
        this.store.receive(data);
        resolve();
      };
      const command: WorkerCommand = {
        schemaVersion: MODEL_SCHEMA_VERSION, runId, generation: 0, seq: 0, type: 'init', hidden: document.hidden, scene,
      };
      try {
        worker.postMessage(command);
      } catch {
        fail('无法发送实验记录。');
      }
    });
  }

  private createWorker() {
    return new Worker(new URL('../sim/worker/simulation.worker.ts', import.meta.url), { type: 'module' });
  }

  private attach(worker: Worker) {
    this.worker = worker;
    worker.onmessage = event => {
      if (this.worker === worker) this.store.receive(event.data);
    };
    worker.onerror = () => this.fail(worker, '仿真 Worker 运行失败。');
    worker.onmessageerror = () => this.fail(worker, '仿真快照读取失败。');
    document.addEventListener('visibilitychange', this.onVisibility);
  }

  send(action: SimulationAction): number | undefined {
    if (!this.worker || (action.type === 'reset' && this.store.getSnapshot().resetting)) return;
    if (action.type !== 'visibility') this.cancelRestore?.();
    const command = { ...this.identity(), ...action };
    if (action.type === 'reset') {
      // Invalidate in-flight publications before sending the reset for the old generation.
      this.store.begin(this.runId, ++this.generation);
    }
    this.post(command);
    return command.seq;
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

  disconnect(): void {
    this.cancelRestore?.();
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.worker?.terminate();
    this.worker = null;
  }
}
