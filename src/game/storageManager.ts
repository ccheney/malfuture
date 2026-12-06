/**
 * Main-thread StorageManager for MALFUTURE:
 * - Primary backend: OPFS + CompressionStream('gzip') Web Worker (`./storageWorker.js`)
 * - Fallback chain: gzip-compressed async IndexedDB -> gzip/base64 localStorage -> in-memory Map
 * - Automatic one-time migration of legacy `localStorage` key `malfuture_autosave_v1`
 * - Zero runtime npm dependencies
 */

import {
  SAVE_SLOT_IDS,
  LEGACY_AUTOSAVE_KEY,
  sanitizeSlotId,
  sanitizeSlotName,
  selectReplaysToPrune,
  isGzipSupported,
  isGzipBytes,
  isQuotaExceededError,
  gzipBytes,
  gunzipBytes,
  gzipString,
  gunzipToString,
  buildSlotMeta,
} from './storageWorker.js';
import type { ReplayMeta, SavePayloadLike, SaveSlotMeta } from './storageWorker.js';

export { SAVE_SLOT_IDS, LEGACY_AUTOSAVE_KEY };

const IDB_NAME = 'malfuture-storage-v1';
const IDB_VERSION = 1;
const IDB_SAVES_STORE = 'saves';
const IDB_REPLAYS_STORE = 'replays';
const LS_SAVE_PREFIX = 'malfuture_save_v2:';
const LS_META_PREFIX = 'malfuture_save_v2_meta:';
const LS_REPLAY_PREFIX = 'malfuture_replay_v2:';
const LS_REPLAY_META_PREFIX = 'malfuture_replay_v2_meta:';

export interface StorageManagerOptions {
  useWorker?: boolean;
  legacyKey?: string;
  localStorage?: Storage | null;
  indexedDB?: IDBFactory | null;
}

export interface StorageResult {
  ok: boolean;
  slotId?: string;
  replayId?: string;
  meta?: SaveSlotMeta | ReplayMeta | null;
  data?: unknown;
  exists?: boolean;
  slots?: SaveSlotMeta[];
  replays?: ReplayMeta[];
  bytes?: Uint8Array | null;
  errorCode?: string;
  error?: string;
}

interface PendingWorkerRequest {
  resolve: (value: StorageResult) => void;
  reject: (reason?: unknown) => void;
  timer: ReturnType<typeof setTimeout>;
}

interface MemorySaveEntry {
  meta: SaveSlotMeta;
  bytes: Uint8Array;
  compressed: boolean;
}

interface MemoryReplayEntry {
  meta: ReplayMeta;
  bytes: Uint8Array;
}

interface IdbSaveRecord {
  slotId: string;
  meta?: SaveSlotMeta;
  bytes?: Uint8Array | ArrayBufferLike;
  compressed?: boolean;
}

interface IdbReplayRecord {
  replayId: string;
  meta?: ReplayMeta;
  bytes?: Uint8Array | ArrayBufferLike;
}

function getErrMsg(err: unknown, fallback: string): string {
  if (
    err &&
    typeof err === 'object' &&
    'message' in err &&
    typeof (err as { message?: unknown }).message === 'string'
  ) {
    return (err as { message: string }).message || fallback;
  }
  return fallback;
}

function encodeBase64(u8: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(u8.buffer, u8.byteOffset, u8.byteLength).toString('base64');
  }
  const chunkSize = 0x8000;
  let bin = '';
  for (let i = 0; i < u8.length; i += chunkSize) {
    bin += String.fromCharCode(...u8.subarray(i, i + chunkSize));
  }
  return btoa(bin);
}

function decodeBase64(b64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    const buf = Buffer.from(b64, 'base64');
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  }
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

function openStorageDb(idbFactory: IDBFactory): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = idbFactory.open(IDB_NAME, IDB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_SAVES_STORE)) {
        db.createObjectStore(IDB_SAVES_STORE, { keyPath: 'slotId' });
      }
      if (!db.objectStoreNames.contains(IDB_REPLAYS_STORE)) {
        db.createObjectStore(IDB_REPLAYS_STORE, { keyPath: 'replayId' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open save storage'));
  });
}

function idbReqPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Save storage request failed'));
  });
}

function sortSlotRecords(foundMap: Map<string, SaveSlotMeta>, includeEmpty: boolean): SaveSlotMeta[] {
  const ordered: SaveSlotMeta[] = [];
  const seen = new Set<string>();
  for (const id of SAVE_SLOT_IDS) {
    seen.add(id);
    const existing = foundMap.get(id);
    if (existing) {
      ordered.push(existing);
    } else if (includeEmpty) {
      ordered.push({
        slotId: id,
        occupied: false,
        savedAt: null,
        summary: null,
        byteLength: 0,
        uncompressedBytes: 0,
        compressed: false,
      });
    }
  }
  for (const [id, meta] of foundMap.entries()) {
    if (!seen.has(id)) ordered.push(meta);
  }
  return ordered;
}

export class StorageManager {
  _options: StorageManagerOptions;
  _useWorker: boolean;
  _legacyKey: string;
  _worker: Worker | null;
  _workerReqSeq: number;
  _pending: Map<number, PendingWorkerRequest>;
  _db: IDBDatabase | null;
  _backend: string;
  _destroyed: boolean;
  _initPromise: Promise<{ backend: string; gzipSupported: boolean; workerActive: boolean; destroyed: boolean }> | null;
  _migratedLegacy: boolean;
  _memorySaves: Map<string, MemorySaveEntry>;
  _memoryReplays: Map<string, MemoryReplayEntry>;

  constructor(options: StorageManagerOptions = {}) {
    this._options = options;
    this._useWorker = options.useWorker !== false;
    this._legacyKey = options.legacyKey || LEGACY_AUTOSAVE_KEY;
    this._worker = null;
    this._workerReqSeq = 1;
    this._pending = new Map();
    this._db = null;
    this._backend = 'uninitialized';
    this._destroyed = false;
    this._initPromise = null;
    this._migratedLegacy = false;
    this._memorySaves = new Map();
    this._memoryReplays = new Map();
  }

  _getLocalStorage(): Storage | null {
    if (this._options.localStorage !== undefined) return this._options.localStorage;
    try {
      return typeof window !== 'undefined' ? window.localStorage : globalThis.localStorage || null;
    } catch {
      return null;
    }
  }

  _getIndexedDb(): IDBFactory | null {
    if (this._options.indexedDB !== undefined) return this._options.indexedDB;
    try {
      return typeof indexedDB !== 'undefined' ? indexedDB : null;
    } catch {
      return null;
    }
  }

  async init() {
    if (this._destroyed) return this.getBackendInfo();
    if (this._initPromise) return this._initPromise;

    this._initPromise = (async () => {
      const canUseWorker =
        this._useWorker &&
        typeof Worker !== 'undefined' &&
        typeof navigator !== 'undefined' &&
        typeof navigator.storage?.getDirectory === 'function';

      if (canUseWorker) {
        try {
          const ok = await this._startWorker();
          if (ok) {
            this._backend = 'opfs-worker';
          }
        } catch {
          this._terminateWorker();
        }
      }

      if (this._backend === 'uninitialized') {
        const idbFactory = this._getIndexedDb();
        if (idbFactory && typeof idbFactory.open === 'function') {
          try {
            this._db = await openStorageDb(idbFactory);
            this._backend = 'indexeddb';
          } catch {
            this._db = null;
          }
        }
      }

      if (this._backend === 'uninitialized') {
        const ls = this._getLocalStorage();
        this._backend = ls ? 'localstorage' : 'memory';
      }

      await this.migrateLegacyAutosave();
      return this.getBackendInfo();
    })();

    return this._initPromise;
  }

  async _startWorker(): Promise<boolean> {
    this._terminateWorker();
    const worker = new Worker(new URL('./storageWorker.ts', import.meta.url), { type: 'module' });
    this._worker = worker;

    worker.addEventListener('message', (event: MessageEvent<StorageResult & { id?: number }>) => {
      const msg = event?.data || ({} as StorageResult & { id?: number });
      if (typeof msg.id !== 'number') return;
      const entry = this._pending.get(msg.id);
      if (!entry) return;
      this._pending.delete(msg.id);
      clearTimeout(entry.timer);
      entry.resolve(msg);
    });

    worker.addEventListener('error', (err: ErrorEvent) => {
      this._rejectPending(new Error(err?.message || 'Storage worker failed'));
      this._terminateWorker();
      if (this._backend === 'opfs-worker') {
        this._backend = this._getIndexedDb() ? 'indexeddb' : this._getLocalStorage() ? 'localstorage' : 'memory';
      }
    });

    const res = await this._postWorker({ action: 'init' }, 4000);
    return Boolean(res?.ok);
  }

  _terminateWorker(): void {
    this._rejectPending(new Error('Storage worker terminated'));
    if (this._worker) {
      try {
        this._worker.terminate();
      } catch {
        // Ignore termination failures
      }
      this._worker = null;
    }
  }

  _rejectPending(err: unknown): void {
    for (const [id, entry] of this._pending.entries()) {
      this._pending.delete(id);
      clearTimeout(entry.timer);
      entry.reject(err);
    }
  }

  _postWorker(
    payload: Record<string, unknown>,
    timeoutMs = 15000,
    transfer: Transferable[] = []
  ): Promise<StorageResult> {
    if (!this._worker) {
      return Promise.reject(new Error('Storage worker is not active'));
    }
    const id = this._workerReqSeq++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this._pending.delete(id);
        reject(new Error(`Storage worker timeout for action "${String(payload?.action)}"`));
      }, timeoutMs);
      this._pending.set(id, { resolve, reject, timer });
      try {
        this._worker!.postMessage({ id, ...payload }, transfer);
      } catch (err) {
        clearTimeout(timer);
        this._pending.delete(id);
        reject(err);
      }
    });
  }

  async _ensureFallbackDb(): Promise<IDBDatabase | null> {
    if (this._db) return this._db;
    const idbFactory = this._getIndexedDb();
    if (!idbFactory || typeof idbFactory.open !== 'function') return null;
    try {
      this._db = await openStorageDb(idbFactory);
      return this._db;
    } catch {
      return null;
    }
  }

  async _fallbackPruneOldReplays(excludeReplayId?: string): Promise<number> {
    let removed = 0;

    if (this._backend === 'indexeddb') {
      const db = await this._ensureFallbackDb();
      if (db) {
        try {
          const readTx = db.transaction(IDB_REPLAYS_STORE, 'readonly');
          const all = (await idbReqPromise(readTx.objectStore(IDB_REPLAYS_STORE).getAll())) as
            | IdbReplayRecord[]
            | undefined;
          const entries = (all || [])
            .filter((rec) => rec && rec.replayId)
            .map((rec) => ({ replayId: rec.replayId, savedAt: Number(rec.meta?.savedAt) || 0 }));
          const toPrune = selectReplaysToPrune(entries, excludeReplayId, 3);
          if (toPrune.length > 0) {
            const writeTx = db.transaction(IDB_REPLAYS_STORE, 'readwrite');
            const store = writeTx.objectStore(IDB_REPLAYS_STORE);
            for (const id of toPrune) {
              await idbReqPromise(store.delete(id));
              removed++;
            }
          }
        } catch {
          // Ignore IDB prune failures
        }
      }
    }

    const ls = this._getLocalStorage();
    if (ls && this._backend !== 'memory') {
      try {
        const byId = new Map<string, number>();
        for (let i = 0; i < ls.length; i++) {
          const key = ls.key(i);
          if (!key) continue;
          if (key.startsWith(LS_REPLAY_META_PREFIX)) {
            const replayId = key.slice(LS_REPLAY_META_PREFIX.length);
            let savedAt = 0;
            try {
              const rawMeta = ls.getItem(key);
              if (rawMeta) {
                savedAt = Number((JSON.parse(rawMeta) as { savedAt?: unknown })?.savedAt) || 0;
              }
            } catch {
              savedAt = 0;
            }
            byId.set(replayId, savedAt);
          } else if (key.startsWith(LS_REPLAY_PREFIX)) {
            const replayId = key.slice(LS_REPLAY_PREFIX.length);
            if (!byId.has(replayId)) byId.set(replayId, 0);
          }
        }
        const entries = Array.from(byId.entries(), ([replayId, savedAt]) => ({ replayId, savedAt }));
        const toPrune = selectReplaysToPrune(entries, excludeReplayId, 3);
        for (const id of toPrune) {
          ls.removeItem(`${LS_REPLAY_PREFIX}${id}`);
          ls.removeItem(`${LS_REPLAY_META_PREFIX}${id}`);
          removed++;
        }
      } catch {
        // Ignore localStorage prune failures
      }
    }

    return removed;
  }

  async _fallbackSaveSlot(slotId: string, payload: SavePayloadLike, preEncodedJson?: string): Promise<StorageResult> {
    const json = preEncodedJson ?? JSON.stringify(payload);
    const { bytes, compressed, uncompressedBytes } = await gzipString(json);
    const meta = buildSlotMeta(slotId, payload, bytes.byteLength, uncompressedBytes, compressed);

    if (this._backend === 'indexeddb') {
      const db = await this._ensureFallbackDb();
      if (db) {
        for (let attempt = 0; attempt < 6; attempt++) {
          try {
            const tx = db.transaction(IDB_SAVES_STORE, 'readwrite');
            const store = tx.objectStore(IDB_SAVES_STORE);
            await idbReqPromise(store.put({ slotId, meta, bytes, compressed }));
            return { ok: true, slotId, meta };
          } catch (err) {
            if (!isQuotaExceededError(err)) break;
            const pruned = await this._fallbackPruneOldReplays();
            if (pruned <= 0) {
              return { ok: false, slotId, errorCode: 'QuotaExceededError', error: getErrMsg(err, 'Quota exceeded') };
            }
          }
        }
      }
    }

    const ls = this._getLocalStorage();
    if (ls && this._backend !== 'memory') {
      const storedValue = compressed ? `gz:${encodeBase64(bytes)}` : json;
      const metaJson = JSON.stringify(meta);
      for (let attempt = 0; attempt < 6; attempt++) {
        try {
          ls.setItem(`${LS_SAVE_PREFIX}${slotId}`, storedValue);
          ls.setItem(`${LS_META_PREFIX}${slotId}`, metaJson);
          return { ok: true, slotId, meta };
        } catch (err) {
          try {
            ls.removeItem(`${LS_SAVE_PREFIX}${slotId}`);
            ls.removeItem(`${LS_META_PREFIX}${slotId}`);
          } catch {
            // Ignore cleanup failure
          }
          if (!isQuotaExceededError(err)) break;
          const pruned = await this._fallbackPruneOldReplays();
          if (pruned <= 0) {
            return { ok: false, slotId, errorCode: 'QuotaExceededError', error: getErrMsg(err, 'Quota exceeded') };
          }
        }
      }
    }

    this._memorySaves.set(slotId, { meta, bytes, compressed });
    return { ok: true, slotId, meta };
  }

  async _fallbackLoadSlot(slotId: string): Promise<unknown> {
    if (this._backend === 'indexeddb') {
      const db = await this._ensureFallbackDb();
      if (db) {
        try {
          const tx = db.transaction(IDB_SAVES_STORE, 'readonly');
          const rec = (await idbReqPromise(tx.objectStore(IDB_SAVES_STORE).get(slotId))) as IdbSaveRecord | undefined;
          if (rec?.bytes) {
            const raw = rec.bytes instanceof Uint8Array ? rec.bytes : new Uint8Array(rec.bytes);
            const json = await gunzipToString(raw);
            return JSON.parse(json) as unknown;
          }
          const memFallback = this._memorySaves.get(slotId);
          if (memFallback) {
            return JSON.parse(await gunzipToString(memFallback.bytes)) as unknown;
          }
          return null;
        } catch {
          // Fall through to localStorage / memory
        }
      }
    }

    const ls = this._getLocalStorage();
    if (ls && this._backend !== 'memory') {
      try {
        const raw = ls.getItem(`${LS_SAVE_PREFIX}${slotId}`);
        if (raw) {
          if (raw.startsWith('gz:')) {
            const bytes = decodeBase64(raw.slice(3));
            return JSON.parse(await gunzipToString(bytes)) as unknown;
          }
          return JSON.parse(raw) as unknown;
        }
      } catch {
        return null;
      }
    }

    const mem = this._memorySaves.get(slotId);
    if (!mem) return null;
    return JSON.parse(await gunzipToString(mem.bytes)) as unknown;
  }

  async _fallbackHasSlot(slotId: string): Promise<boolean> {
    if (this._backend === 'indexeddb') {
      const db = await this._ensureFallbackDb();
      if (db) {
        try {
          const tx = db.transaction(IDB_SAVES_STORE, 'readonly');
          const rec = (await idbReqPromise(tx.objectStore(IDB_SAVES_STORE).get(slotId))) as IdbSaveRecord | undefined;
          if (rec) return true;
        } catch {
          // Fall through
        }
      }
    }
    const ls = this._getLocalStorage();
    if (ls && this._backend !== 'memory') {
      try {
        if (ls.getItem(`${LS_SAVE_PREFIX}${slotId}`) !== null) return true;
      } catch {
        // Ignore
      }
    }
    return this._memorySaves.has(slotId);
  }

  async _fallbackListSlots(includeEmpty: boolean): Promise<SaveSlotMeta[]> {
    const foundMap = new Map<string, SaveSlotMeta>();

    if (this._backend === 'indexeddb') {
      const db = await this._ensureFallbackDb();
      if (db) {
        try {
          const tx = db.transaction(IDB_SAVES_STORE, 'readonly');
          const all = (await idbReqPromise(tx.objectStore(IDB_SAVES_STORE).getAll())) as IdbSaveRecord[] | undefined;
          for (const rec of all || []) {
            if (!rec?.slotId) continue;
            const meta: SaveSlotMeta = rec.meta || {
              slotId: rec.slotId,
              occupied: true,
              savedAt: 0,
              summary: null,
              byteLength: 0,
            };
            foundMap.set(rec.slotId, { ...meta, slotId: rec.slotId, occupied: true });
          }
        } catch {
          // Ignore IDB read failures
        }
      }
    }

    const ls = this._getLocalStorage();
    if (ls && this._backend !== 'memory') {
      try {
        for (let i = 0; i < ls.length; i++) {
          const key = ls.key(i);
          if (!key || !key.startsWith(LS_SAVE_PREFIX)) continue;
          const slotId = key.slice(LS_SAVE_PREFIX.length);
          if (foundMap.has(slotId)) continue;
          let meta: SaveSlotMeta | null = null;
          const rawMeta = ls.getItem(`${LS_META_PREFIX}${slotId}`);
          if (rawMeta) {
            try {
              meta = JSON.parse(rawMeta) as SaveSlotMeta;
            } catch {
              meta = null;
            }
          }
          if (!meta) {
            meta = { slotId, occupied: true, savedAt: 0, summary: null, byteLength: 0 };
          }
          foundMap.set(slotId, { ...meta, slotId, occupied: true });
        }
      } catch {
        // Ignore localStorage failures
      }
    }

    for (const [slotId, mem] of this._memorySaves.entries()) {
      if (!foundMap.has(slotId)) {
        foundMap.set(slotId, { ...mem.meta, slotId, occupied: true });
      }
    }

    return sortSlotRecords(foundMap, includeEmpty);
  }

  async _fallbackDeleteSlot(slotId: string): Promise<StorageResult> {
    if (this._backend === 'indexeddb') {
      const db = await this._ensureFallbackDb();
      if (db) {
        try {
          const tx = db.transaction(IDB_SAVES_STORE, 'readwrite');
          await idbReqPromise(tx.objectStore(IDB_SAVES_STORE).delete(slotId));
        } catch {
          // Ignore
        }
      }
    }
    const ls = this._getLocalStorage();
    if (ls) {
      try {
        ls.removeItem(`${LS_SAVE_PREFIX}${slotId}`);
        ls.removeItem(`${LS_META_PREFIX}${slotId}`);
      } catch {
        // Ignore
      }
    }
    this._memorySaves.delete(slotId);
    return { ok: true, slotId };
  }

  async _saveSlotInternal(slotIdRaw: unknown, payload: SavePayloadLike): Promise<StorageResult> {
    const slotId = sanitizeSlotId(slotIdRaw);
    let preEncodedJson: string | undefined;
    if (this._backend === 'opfs-worker' && this._worker) {
      try {
        preEncodedJson = JSON.stringify(payload);
        const jsonBytes = new TextEncoder().encode(preEncodedJson);
        const metaInput: SavePayloadLike = {
          name: payload?.name,
          savedAt: payload?.savedAt,
          summary: payload?.summary ?? null,
        };
        const res = await this._postWorker({ action: 'saveSlot', slotId, jsonBytes, metaInput }, 15000, [
          jsonBytes.buffer,
        ]);
        if (res?.ok || res?.errorCode === 'QuotaExceededError') {
          return res;
        }
      } catch {
        this._backend = this._getIndexedDb() ? 'indexeddb' : this._getLocalStorage() ? 'localstorage' : 'memory';
      }
    }
    return this._fallbackSaveSlot(slotId, payload, preEncodedJson);
  }

  async saveSlot(slotId: unknown, payload: SavePayloadLike, options?: { name?: string }): Promise<StorageResult> {
    await this.init();
    const customName = sanitizeSlotName(options?.name);
    const effectivePayload =
      customName && payload && typeof payload === 'object' ? { ...payload, name: customName } : payload;
    return this._saveSlotInternal(slotId, effectivePayload);
  }

  async loadSlot(slotIdRaw: unknown): Promise<unknown> {
    await this.init();
    const slotId = sanitizeSlotId(slotIdRaw);
    if (this._backend === 'opfs-worker' && this._worker) {
      try {
        const res = await this._postWorker({ action: 'loadSlot', slotId });
        if (res?.ok) return res.data ?? null;
      } catch {
        // Fall through to fallback
      }
    }
    return this._fallbackLoadSlot(slotId);
  }

  async hasSlot(slotIdRaw: unknown): Promise<boolean> {
    await this.init();
    const slotId = sanitizeSlotId(slotIdRaw);
    if (this._backend === 'opfs-worker' && this._worker) {
      try {
        const res = await this._postWorker({ action: 'hasSlot', slotId });
        if (res?.ok) return Boolean(res.exists);
      } catch {
        // Fall through
      }
    }
    return this._fallbackHasSlot(slotId);
  }

  async listSlots(options: { includeEmpty?: boolean } = {}): Promise<SaveSlotMeta[]> {
    await this.init();
    const includeEmpty = Boolean(options?.includeEmpty);
    if (this._backend === 'opfs-worker' && this._worker) {
      try {
        const res = await this._postWorker({ action: 'listSlots', includeEmpty });
        if (res?.ok && Array.isArray(res.slots)) return res.slots;
      } catch {
        // Fall through
      }
    }
    return this._fallbackListSlots(includeEmpty);
  }

  async deleteSlot(slotIdRaw: unknown): Promise<StorageResult> {
    await this.init();
    const slotId = sanitizeSlotId(slotIdRaw);
    if (this._backend === 'opfs-worker' && this._worker) {
      try {
        const res = await this._postWorker({ action: 'deleteSlot', slotId });
        if (res?.ok) return res;
      } catch {
        // Fall through
      }
    }
    return this._fallbackDeleteSlot(slotId);
  }

  async saveAutosave(payload: SavePayloadLike): Promise<StorageResult> {
    return this.saveSlot('autosave', payload);
  }

  async loadAutosave(): Promise<unknown> {
    return this.loadSlot('autosave');
  }

  async hasAutosave(): Promise<boolean> {
    return this.hasSlot('autosave');
  }

  async migrateLegacyAutosave(): Promise<{
    migrated: boolean;
    reason?: string;
    slotId?: string;
    meta?: SaveSlotMeta | ReplayMeta | null;
  }> {
    if (this._migratedLegacy) {
      return { migrated: false, reason: 'already-checked' };
    }
    const ls = this._getLocalStorage();
    if (!ls) {
      this._migratedLegacy = true;
      return { migrated: false, reason: 'no-localstorage' };
    }
    let raw: string | null = null;
    try {
      raw = ls.getItem(this._legacyKey);
    } catch {
      this._migratedLegacy = true;
      return { migrated: false, reason: 'read-failed' };
    }
    if (!raw) {
      this._migratedLegacy = true;
      return { migrated: false, reason: 'not-found' };
    }
    try {
      const parsed = JSON.parse(raw) as SavePayloadLike & { v?: number; sim?: unknown; matchConfig?: unknown };
      if (!parsed || parsed.v !== 1 || !parsed.sim || !parsed.matchConfig || !parsed.summary) {
        this._migratedLegacy = true;
        return { migrated: false, reason: 'invalid-payload' };
      }
      const res = await this._saveSlotInternal('autosave', parsed);
      if (res?.ok) {
        try {
          ls.removeItem(this._legacyKey);
        } catch {
          // Ignore remove failure
        }
        this._migratedLegacy = true;
        return { migrated: true, slotId: 'autosave', meta: res.meta };
      }
      return { migrated: false, reason: res?.errorCode || 'save-failed' };
    } catch {
      this._migratedLegacy = true;
      return { migrated: false, reason: 'parse-failed' };
    }
  }

  async saveReplay(
    replayIdRaw: unknown,
    bytesOrBlob: Uint8Array | ArrayBufferLike | Blob,
    meta: Record<string, unknown> | null = null,
    options?: { transfer?: boolean }
  ): Promise<StorageResult> {
    await this.init();
    const replayId = sanitizeSlotId(replayIdRaw);
    const isBlob = Boolean(bytesOrBlob && typeof (bytesOrBlob as Blob).arrayBuffer === 'function');
    let rawBytes =
      bytesOrBlob instanceof Uint8Array
        ? bytesOrBlob
        : isBlob
          ? new Uint8Array(await (bytesOrBlob as Blob).arrayBuffer())
          : new Uint8Array(bytesOrBlob as ArrayBufferLike);

    if (this._backend === 'opfs-worker' && this._worker) {
      try {
        const canTransferInPlace =
          (isBlob || Boolean(options?.transfer)) &&
          rawBytes.buffer instanceof ArrayBuffer &&
          rawBytes.byteOffset === 0 &&
          rawBytes.byteLength === rawBytes.buffer.byteLength;
        const sendBytes = canTransferInPlace ? rawBytes : new Uint8Array(rawBytes);
        const res = await this._postWorker({ action: 'saveReplay', replayId, bytes: sendBytes, meta }, 15000, [
          sendBytes.buffer,
        ]);
        if (res?.ok || res?.errorCode === 'QuotaExceededError') return res;
        if (canTransferInPlace && isBlob) {
          rawBytes = new Uint8Array(await (bytesOrBlob as Blob).arrayBuffer());
        }
      } catch {
        if (isBlob && rawBytes.byteLength === 0) {
          rawBytes = new Uint8Array(await (bytesOrBlob as Blob).arrayBuffer());
        }
      }
    }

    const gz = isGzipBytes(rawBytes) ? { bytes: rawBytes, compressed: true } : await gzipBytes(rawBytes);
    const savedAtRaw = meta?.savedAt;
    const fullMeta: ReplayMeta = {
      replayId,
      savedAt: typeof savedAtRaw === 'number' && Number.isFinite(savedAtRaw) ? savedAtRaw : Date.now(),
      byteLength: gz.bytes.byteLength,
      ...(meta && typeof meta === 'object' ? meta : {}),
    };

    if (this._backend === 'indexeddb') {
      const db = await this._ensureFallbackDb();
      if (db) {
        for (let attempt = 0; attempt < 6; attempt++) {
          try {
            const tx = db.transaction(IDB_REPLAYS_STORE, 'readwrite');
            await idbReqPromise(tx.objectStore(IDB_REPLAYS_STORE).put({ replayId, meta: fullMeta, bytes: gz.bytes }));
            return { ok: true, replayId, meta: fullMeta };
          } catch (err) {
            if (!isQuotaExceededError(err)) break;
            const pruned = await this._fallbackPruneOldReplays(replayId);
            if (pruned <= 0) {
              return { ok: false, replayId, errorCode: 'QuotaExceededError', error: getErrMsg(err, 'Quota exceeded') };
            }
          }
        }
      }
    }

    const ls = this._getLocalStorage();
    if (ls && this._backend !== 'memory') {
      const b64 = encodeBase64(gz.bytes);
      const metaJson = JSON.stringify(fullMeta);
      for (let attempt = 0; attempt < 6; attempt++) {
        try {
          ls.setItem(`${LS_REPLAY_PREFIX}${replayId}`, b64);
          ls.setItem(`${LS_REPLAY_META_PREFIX}${replayId}`, metaJson);
          return { ok: true, replayId, meta: fullMeta };
        } catch (err) {
          try {
            ls.removeItem(`${LS_REPLAY_PREFIX}${replayId}`);
            ls.removeItem(`${LS_REPLAY_META_PREFIX}${replayId}`);
          } catch {
            // Ignore cleanup failure
          }
          if (!isQuotaExceededError(err)) break;
          const pruned = await this._fallbackPruneOldReplays(replayId);
          if (pruned <= 0) {
            return { ok: false, replayId, errorCode: 'QuotaExceededError', error: getErrMsg(err, 'Quota exceeded') };
          }
        }
      }
    }

    this._memoryReplays.set(replayId, { meta: fullMeta, bytes: gz.bytes });
    return { ok: true, replayId, meta: fullMeta };
  }

  async loadReplay(replayIdRaw: unknown): Promise<Uint8Array | null> {
    await this.init();
    const replayId = sanitizeSlotId(replayIdRaw);
    if (this._backend === 'opfs-worker' && this._worker) {
      try {
        const res = await this._postWorker({ action: 'loadReplay', replayId });
        if (res?.ok) return res.bytes ?? null;
      } catch {
        // Fall through
      }
    }
    if (this._backend === 'indexeddb') {
      const db = await this._ensureFallbackDb();
      if (db) {
        try {
          const tx = db.transaction(IDB_REPLAYS_STORE, 'readonly');
          const rec = (await idbReqPromise(tx.objectStore(IDB_REPLAYS_STORE).get(replayId))) as
            | IdbReplayRecord
            | undefined;
          if (rec?.bytes) return rec.bytes instanceof Uint8Array ? rec.bytes : new Uint8Array(rec.bytes);
        } catch {
          // Fall through
        }
      }
    }
    const ls = this._getLocalStorage();
    if (ls && this._backend !== 'memory') {
      const raw = ls.getItem(`${LS_REPLAY_PREFIX}${replayId}`);
      if (raw) return decodeBase64(raw);
    }
    return this._memoryReplays.get(replayId)?.bytes ?? null;
  }

  async listReplays(): Promise<ReplayMeta[]> {
    await this.init();
    if (this._backend === 'opfs-worker' && this._worker) {
      try {
        const res = await this._postWorker({ action: 'listReplays' });
        if (res?.ok && Array.isArray(res.replays)) return res.replays;
      } catch {
        // Fall through
      }
    }
    const list: ReplayMeta[] = [];
    if (this._backend === 'indexeddb') {
      const db = await this._ensureFallbackDb();
      if (db) {
        try {
          const tx = db.transaction(IDB_REPLAYS_STORE, 'readonly');
          const all = (await idbReqPromise(tx.objectStore(IDB_REPLAYS_STORE).getAll())) as
            | IdbReplayRecord[]
            | undefined;
          for (const rec of all || []) {
            if (rec?.meta) list.push(rec.meta);
          }
          list.sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));
          return list;
        } catch {
          // Fall through
        }
      }
    }
    const ls = this._getLocalStorage();
    if (ls && this._backend !== 'memory') {
      for (let i = 0; i < ls.length; i++) {
        const key = ls.key(i);
        if (!key || !key.startsWith(LS_REPLAY_META_PREFIX)) continue;
        try {
          const rawMeta = ls.getItem(key);
          if (rawMeta) list.push(JSON.parse(rawMeta) as ReplayMeta);
        } catch {
          // Ignore
        }
      }
      list.sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));
      return list;
    }
    for (const rec of this._memoryReplays.values()) list.push(rec.meta);
    list.sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));
    return list;
  }

  async deleteReplay(replayIdRaw: unknown): Promise<StorageResult> {
    await this.init();
    const replayId = sanitizeSlotId(replayIdRaw);
    if (this._backend === 'opfs-worker' && this._worker) {
      try {
        const res = await this._postWorker({ action: 'deleteReplay', replayId });
        if (res?.ok) return res;
      } catch {
        // Fall through
      }
    }
    if (this._backend === 'indexeddb') {
      const db = await this._ensureFallbackDb();
      if (db) {
        try {
          const tx = db.transaction(IDB_REPLAYS_STORE, 'readwrite');
          await idbReqPromise(tx.objectStore(IDB_REPLAYS_STORE).delete(replayId));
        } catch {
          // Ignore
        }
      }
    }
    const ls = this._getLocalStorage();
    if (ls) {
      try {
        ls.removeItem(`${LS_REPLAY_PREFIX}${replayId}`);
        ls.removeItem(`${LS_REPLAY_META_PREFIX}${replayId}`);
      } catch {
        // Ignore
      }
    }
    this._memoryReplays.delete(replayId);
    return { ok: true, replayId };
  }

  getBackendInfo(): { backend: string; gzipSupported: boolean; workerActive: boolean; destroyed: boolean } {
    return {
      backend: this._backend,
      gzipSupported: isGzipSupported(),
      workerActive: Boolean(this._worker),
      destroyed: this._destroyed,
    };
  }

  destroy(): void {
    this._destroyed = true;
    this._terminateWorker();
    if (this._db) {
      try {
        this._db.close();
      } catch {
        // Ignore
      }
      this._db = null;
    }
    this._memorySaves.clear();
    this._memoryReplays.clear();
    this._initPromise = null;
  }
}

export { gunzipBytes };
