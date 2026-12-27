import type { ExperimentRecord } from './experimentRecord';

export interface ExperimentIndex {
  readonly id: string;
  readonly presetId: string;
  readonly createdAt: number;
  readonly tick: number;
  readonly stepMs: number;
  readonly eventCount: number;
  readonly quality: ExperimentRecord['quality'];
  readonly memoryOnly: boolean;
}

function summary(record: ExperimentRecord, memoryOnly: boolean): ExperimentIndex {
  return {
    id: record.id, presetId: record.presetId, createdAt: record.createdAt, tick: record.final.tick,
    stepMs: record.stepMs, eventCount: record.events.length, quality: record.quality, memoryOnly,
  };
}

export interface ExperimentStorage {
  put(record: ExperimentRecord): Promise<void>;
  list(presetId?: string): Promise<ExperimentIndex[]>;
  get(id: string): Promise<ExperimentRecord | undefined>;
}

function openDatabase() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('gis-lab-experiments', 1);
    request.onupgradeneeded = () => {
      const database = request.result;
      database.createObjectStore('records', { keyPath: 'id' });
      database.createObjectStore('index', { keyPath: 'id' }).createIndex('presetId', 'presetId');
    };
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('实验记录数据库升级受阻。'));
    request.onsuccess = () => {
      request.result.onversionchange = () => request.result.close();
      resolve(request.result);
    };
  });
}

async function transact<T>(mode: IDBTransactionMode, operation: (tx: IDBTransaction) => IDBRequest<T>) {
  const database = await openDatabase();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = database.transaction(['records', 'index'], mode);
      tx.onabort = () => reject(tx.error ?? new Error('实验记录事务已中止。'));
      try {
        const request = operation(tx);
        tx.oncomplete = () => resolve(request.result);
      } catch (error) {
        tx.abort();
        reject(error);
      }
    });
  } finally {
    database.close();
  }
}

const indexedStorage: ExperimentStorage = {
  async put(record) {
    await transact('readwrite', tx => {
      tx.objectStore('records').put(record);
      return tx.objectStore('index').put(summary(record, false));
    });
  },
  list: presetId => transact('readonly', tx => tx.objectStore('index').index('presetId').getAll(presetId)),
  get: id => transact('readonly', tx => tx.objectStore('records').get(id)),
};

export class ExperimentStore {
  private readonly memory = new Map<string, ExperimentRecord>();

  constructor(private readonly storage: ExperimentStorage = indexedStorage) {}

  async save(record: ExperimentRecord) {
    try {
      await this.storage.put(record);
      this.memory.delete(record.id);
      return { memoryOnly: false };
    } catch (error) {
      this.memory.set(record.id, record);
      return { memoryOnly: true, quota: error instanceof DOMException && error.name === 'QuotaExceededError' };
    }
  }

  async list(presetId?: string) {
    const entries = new Map<string, ExperimentIndex>();
    let unavailable = false;
    try {
      for (const entry of await this.storage.list(presetId)) entries.set(entry.id, entry);
    } catch {
      unavailable = true;
    }
    for (const record of this.memory.values()) {
      if (!presetId || record.presetId === presetId) entries.set(record.id, summary(record, true));
    }
    return { entries: [...entries.values()].sort((a, b) => b.createdAt - a.createdAt), unavailable };
  }

  async read(id: string) {
    const record = this.memory.get(id) ?? await this.storage.get(id);
    if (!record || record.id !== id) throw new Error('实验记录缺失或索引失效。');
    return record;
  }
}

export const experimentStore = new ExperimentStore();
