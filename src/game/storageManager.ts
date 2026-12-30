/**
 * Main-thread StorageManager for MALFUTURE:
 * - Primary backend: OPFS + CompressionStream('gzip') Web Worker (`./storageWorker.js`)
 * - Fallback chain: gzip-compressed async IndexedDB -> gzip/base64 localStorage -> in-memory Map
 * - Automatic one-time migration of legacy `localStorage` key `malfuture_autosave_v1`
 * - Zero runtime npm dependencies
 */

import { keepTrying } from '../engine/pageLoader.js';
import { legendRoster } from './legendRoster.js';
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
  sortSlotRecords,
} from './storageWorker.js';
import type { ReplayMeta, SavePayloadLike, SaveSlotMeta } from './storageWorker.js';
import {
  isValidCommittedCampaignEnvelope,
  mustPreserveCampaign,
  parseAndMigrateCampaignProfiles,
  serializeCampaignProfileEnvelope,
  type CampaignProfileParseResult,
} from './campaign/profileMigrations.js';
import type { CampaignProfileStore } from './campaign/profiles.js';

export { SAVE_SLOT_IDS, LEGACY_AUTOSAVE_KEY };

export const CAMPAIGN_PROFILE_STORAGE_KEY = 'malfuture.campaignProfiles.v1';
export const CAMPAIGN_PROFILE_BACKUP_KEY = 'malfuture.campaignProfiles.v1.bak';
export const CAMPAIGN_PROFILE_QUARANTINE_KEY = 'malfuture.campaignProfiles.v1.quarantine';
export const CAMPAIGN_PROFILE_LEGACY_KEYS = Object.freeze([
  'malfuture.campaignProfiles.v0',
  'malfuture_campaign_v0',
] as const);

const IDB_NAME = 'malfuture-storage-v1';
const IDB_VERSION = 1;
const IDB_SAVES_STORE = 'saves';
const IDB_REPLAYS_STORE = 'replays';
const CAMPAIGN_IDB_NAME = 'malfuture-campaign-v1';
const CAMPAIGN_IDB_VERSION = 1;
const CAMPAIGN_IDB_STORE = 'profiles';
const LS_SAVE_PREFIX = 'malfuture_save_v2:';
const LS_META_PREFIX = 'malfuture_save_v2_meta:';
const LS_REPLAY_PREFIX = 'malfuture_replay_v2:';
const LS_REPLAY_META_PREFIX = 'malfuture_replay_v2_meta:';

export type CampaignStoragePlatform = 'web' | 'desktop';

export interface CampaignProfileStorageAdapter {
  readonly platform: CampaignStoragePlatform;
  readonly backendName: string;
  read(key: string): Promise<string | null>;
  write(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
}

// Only a successful read returning null means a slot is empty. Treating a
// rejected read as absent can turn a temporary outage into a fresh campaign
// that overwrites both copies on the next deployment.
function readCampaignCopies(adapter: CampaignProfileStorageAdapter) {
  return Promise.all([adapter.read(CAMPAIGN_PROFILE_STORAGE_KEY), adapter.read(CAMPAIGN_PROFILE_BACKUP_KEY)]);
}

export function isSessionOnlyCampaignStorage(backend: string): boolean {
  return backend === 'memory' || backend === 'desktop-memory';
}

export interface TauriCampaignScopeLike {
  readonly __TAURI_INTERNALS__?: {
    readonly invoke?: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
  };
  readonly location?: {
    readonly protocol?: string;
    readonly hostname?: string;
  };
}

export interface CampaignProfilePersistenceLoadResult extends CampaignProfileParseResult {
  readonly platform: CampaignStoragePlatform;
  readonly backend: string;
  readonly persistedRecovery: boolean;
}

export interface CampaignProfilePersistenceSaveResult {
  readonly ok: boolean;
  readonly platform: CampaignStoragePlatform;
  readonly backend: string;
  readonly sequence: number;
  readonly savedAtIso: string;
  readonly errorCode?: string;
  readonly error?: string;
}

export interface StorageManagerOptions {
  useWorker?: boolean;
  legacyKey?: string;
  localStorage?: Storage | null;
  indexedDB?: IDBFactory | null;
  desktopCampaignStorage?: CampaignProfileStorageAdapter | null;
  tauriScope?: unknown;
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

export function encodeBase64(u8: Uint8Array): string {
  // Newer WebViews can encode the exact view without building a binary string.
  const native = u8 as Uint8Array & { toBase64?: () => string };
  if (typeof native.toBase64 === 'function') return native.toBase64();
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

export function decodeBase64(b64: string): Uint8Array {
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

function openCampaignProfileDb(idbFactory: IDBFactory): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = idbFactory.open(CAMPAIGN_IDB_NAME, CAMPAIGN_IDB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(CAMPAIGN_IDB_STORE)) {
        db.createObjectStore(CAMPAIGN_IDB_STORE, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open campaign profile storage'));
  });
}

function isTauriDesktopScope(scope: unknown): boolean {
  const g = scope as TauriCampaignScopeLike | null | undefined;
  if (!g) return false;
  if (typeof g.__TAURI_INTERNALS__?.invoke === 'function') return true;
  const proto = g.location?.protocol ?? '';
  const host = (g.location?.hostname ?? '').toLowerCase();
  return proto === 'tauri:' || host === 'tauri.localhost' || host.endsWith('.tauri.localhost');
}

/**
 * Builds a Tauri v2 desktop campaign persistence adapter when `__TAURI_INTERNALS__.invoke`
 * is present in the runtime scope. Returns `null` on standard web browsers and Node.
 */
export function createTauriCampaignStorageAdapter(scope: unknown = globalThis): CampaignProfileStorageAdapter | null {
  const g = scope as TauriCampaignScopeLike | null | undefined;
  const invoke = g?.__TAURI_INTERNALS__?.invoke;
  if (typeof invoke !== 'function') return null;
  return {
    platform: 'desktop',
    backendName: 'tauri-ipc',
    async read(key: string): Promise<string | null> {
      const res = await invoke('campaign_profile_read', { key });
      return typeof res === 'string' ? res : null;
    },
    async write(key: string, value: string): Promise<void> {
      await invoke('campaign_profile_write', { key, value });
    },
    async remove(key: string): Promise<void> {
      await invoke('campaign_profile_remove', { key });
    },
  };
}

interface IdbCampaignRecord {
  key: string;
  value: string;
}

export class StorageManager {
  legends = legendRoster();
  _options: StorageManagerOptions;
  _useWorker: boolean;
  _legacyKey: string;
  _worker: Worker | null;
  _workerReqSeq: number;
  _pending: Map<number, PendingWorkerRequest>;
  _db: IDBDatabase | null;
  _campaignDb: IDBDatabase | null;
  _campaignAdapter: CampaignProfileStorageAdapter | null;
  _campaignSequence: number;
  _backend: string;
  _destroyed: boolean;
  _initPromise: Promise<{ backend: string; gzipSupported: boolean; workerActive: boolean; destroyed: boolean }> | null;
  _migratedLegacy: boolean;
  _memorySaves: Map<string, MemorySaveEntry>;
  _memoryReplays: Map<string, MemoryReplayEntry>;
  _memoryCampaignRecords: Map<string, string>;

  constructor(options: StorageManagerOptions = {}) {
    this._options = options;
    this._useWorker = options.useWorker !== false;
    this._legacyKey = options.legacyKey || LEGACY_AUTOSAVE_KEY;
    this._worker = null;
    this._workerReqSeq = 1;
    this._pending = new Map();
    this._db = null;
    this._campaignDb = null;
    this._campaignAdapter = null;
    this._campaignSequence = 0;
    this._backend = 'uninitialized';
    this._destroyed = false;
    this._initPromise = null;
    this._migratedLegacy = false;
    this._memorySaves = new Map();
    this._memoryReplays = new Map();
    this._memoryCampaignRecords = new Map();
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
          const ok = await keepTrying(() => this._startWorker(), 2);
          if (ok) {
            this._backend = 'opfs-worker';
          } else {
            this._terminateWorker();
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

  /** Fails only when the worker's script did not arrive, which is worth another try. */
  async _startWorker(): Promise<boolean> {
    this._terminateWorker();
    let worker: Worker;
    try {
      worker = new Worker(new URL('./storageWorker.ts', import.meta.url), { type: 'module' });
    } catch {
      return false; // This browser allows none.
    }
    this._worker = worker;
    let broken = false;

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
      broken = true;
      this._rejectPending(new Error(err?.message || 'Storage worker failed'));
      this._terminateWorker();
      if (this._backend === 'opfs-worker') {
        this._backend = this._getIndexedDb() ? 'indexeddb' : this._getLocalStorage() ? 'localstorage' : 'memory';
      }
    });

    try {
      const res = await this._postWorker({ action: 'init' }, 4000);
      return Boolean(res?.ok);
    } catch (error) {
      if (broken) throw error;
      return false; // It is too slow.
    }
  }

  _terminateWorker(): void {
    // As the page starts there is none. Making an error costs 40 ms there: the browser reads all of `main` for its lines.
    if (!this._worker) return;
    this._rejectPending(new Error('Storage worker terminated'));
    try {
      this._worker.terminate();
    } catch {
      // Ignore termination failures
    }
    this._worker = null;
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
        const res = await this._tryWithQuotaRetry(async () => {
          const tx = db.transaction(IDB_SAVES_STORE, 'readwrite');
          const store = tx.objectStore(IDB_SAVES_STORE);
          await idbReqPromise(store.put({ slotId, meta, bytes, compressed }));
        }, null);
        if (res.ok) return { ok: true, slotId, meta };
        if (res.quotaError) return { ok: false, slotId, errorCode: 'QuotaExceededError', error: res.quotaError };
      }
    }

    const ls = this._getLocalStorage();
    if (ls && this._backend !== 'memory') {
      const storedValue = compressed ? `gz:${encodeBase64(bytes)}` : json;
      const metaJson = JSON.stringify(meta);
      const res = await this._tryWithQuotaRetry(
        async () => {
          ls.setItem(`${LS_SAVE_PREFIX}${slotId}`, storedValue);
          ls.setItem(`${LS_META_PREFIX}${slotId}`, metaJson);
        },
        () => {
          try {
            ls.removeItem(`${LS_SAVE_PREFIX}${slotId}`);
            ls.removeItem(`${LS_META_PREFIX}${slotId}`);
          } catch {
            // Ignore cleanup failure
          }
        }
      );
      if (res.ok) return { ok: true, slotId, meta };
      if (res.quotaError) return { ok: false, slotId, errorCode: 'QuotaExceededError', error: res.quotaError };
    }

    this._memorySaves.set(slotId, { meta, bytes, compressed });
    return { ok: true, slotId, meta };
  }

  async _tryWithQuotaRetry(
    writeFn: () => Promise<void>,
    onError: (() => void) | null,
    excludeReplayId?: string
  ): Promise<{ ok: true } | { ok: false; quotaError?: string }> {
    for (let attempt = 0; attempt < 6; attempt++) {
      try {
        await writeFn();
        return { ok: true };
      } catch (err) {
        onError?.();
        if (!isQuotaExceededError(err)) break;
        const pruned = await this._fallbackPruneOldReplays(excludeReplayId);
        if (pruned <= 0) {
          return { ok: false, quotaError: getErrMsg(err, 'Quota exceeded') };
        }
      }
    }
    return { ok: false };
  }

  async _readIdbRecord<T>(
    storeName: string,
    key: string
  ): Promise<{ ok: true; record: T | undefined } | { ok: false }> {
    if (this._backend !== 'indexeddb') return { ok: false };
    const db = await this._ensureFallbackDb();
    if (!db) return { ok: false };
    try {
      const tx = db.transaction(storeName, 'readonly');
      const record = (await idbReqPromise(tx.objectStore(storeName).get(key))) as T | undefined;
      return { ok: true, record };
    } catch {
      return { ok: false };
    }
  }

  async _fallbackLoadSlot(slotId: string): Promise<unknown> {
    const idbRes = await this._readIdbRecord<IdbSaveRecord>(IDB_SAVES_STORE, slotId);
    if (idbRes.ok) {
      try {
        if (idbRes.record?.bytes) {
          const raw =
            idbRes.record.bytes instanceof Uint8Array ? idbRes.record.bytes : new Uint8Array(idbRes.record.bytes);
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
    const idbRes = await this._readIdbRecord<IdbSaveRecord>(IDB_SAVES_STORE, slotId);
    if (idbRes.ok && idbRes.record) return true;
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
        const res = await this._tryWithQuotaRetry(
          async () => {
            const tx = db.transaction(IDB_REPLAYS_STORE, 'readwrite');
            await idbReqPromise(tx.objectStore(IDB_REPLAYS_STORE).put({ replayId, meta: fullMeta, bytes: gz.bytes }));
          },
          null,
          replayId
        );
        if (res.ok) return { ok: true, replayId, meta: fullMeta };
        if (res.quotaError) return { ok: false, replayId, errorCode: 'QuotaExceededError', error: res.quotaError };
      }
    }

    const ls = this._getLocalStorage();
    if (ls && this._backend !== 'memory') {
      const b64 = encodeBase64(gz.bytes);
      const metaJson = JSON.stringify(fullMeta);
      const res = await this._tryWithQuotaRetry(
        async () => {
          ls.setItem(`${LS_REPLAY_PREFIX}${replayId}`, b64);
          ls.setItem(`${LS_REPLAY_META_PREFIX}${replayId}`, metaJson);
        },
        () => {
          try {
            ls.removeItem(`${LS_REPLAY_PREFIX}${replayId}`);
            ls.removeItem(`${LS_REPLAY_META_PREFIX}${replayId}`);
          } catch {
            // Ignore cleanup failure
          }
        },
        replayId
      );
      if (res.ok) return { ok: true, replayId, meta: fullMeta };
      if (res.quotaError) return { ok: false, replayId, errorCode: 'QuotaExceededError', error: res.quotaError };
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

  _createWebViewCampaignAdapter(platform: CampaignStoragePlatform): CampaignProfileStorageAdapter {
    const db = this._campaignDb;
    if (db) {
      return {
        platform,
        backendName: platform === 'desktop' ? 'desktop-indexeddb' : 'indexeddb',
        read: async (key: string): Promise<string | null> => {
          const tx = db.transaction(CAMPAIGN_IDB_STORE, 'readonly');
          const rec = (await idbReqPromise(tx.objectStore(CAMPAIGN_IDB_STORE).get(key))) as
            | IdbCampaignRecord
            | undefined;
          return typeof rec?.value === 'string' ? rec.value : null;
        },
        write: async (key: string, value: string): Promise<void> => {
          const tx = db.transaction(CAMPAIGN_IDB_STORE, 'readwrite');
          await idbReqPromise(tx.objectStore(CAMPAIGN_IDB_STORE).put({ key, value }));
        },
        remove: async (key: string): Promise<void> => {
          const tx = db.transaction(CAMPAIGN_IDB_STORE, 'readwrite');
          await idbReqPromise(tx.objectStore(CAMPAIGN_IDB_STORE).delete(key));
        },
      };
    }

    const ls = this._getLocalStorage();
    if (ls) {
      return {
        platform,
        backendName: platform === 'desktop' ? 'desktop-localstorage' : 'localstorage',
        read: async (key: string): Promise<string | null> => ls.getItem(key),
        write: async (key: string, value: string): Promise<void> => {
          ls.setItem(key, value);
        },
        remove: async (key: string): Promise<void> => {
          ls.removeItem(key);
        },
      };
    }

    return {
      platform,
      backendName: platform === 'desktop' ? 'desktop-memory' : 'memory',
      read: async (key: string): Promise<string | null> => this._memoryCampaignRecords.get(key) ?? null,
      write: async (key: string, value: string): Promise<void> => {
        this._memoryCampaignRecords.set(key, value);
      },
      remove: async (key: string): Promise<void> => {
        this._memoryCampaignRecords.delete(key);
      },
    };
  }

  async _resolveCampaignAdapter(): Promise<CampaignProfileStorageAdapter> {
    if (this._campaignAdapter) return this._campaignAdapter;

    if (this._options.desktopCampaignStorage) {
      this._campaignAdapter = this._options.desktopCampaignStorage;
      return this._campaignAdapter;
    }

    const scope = this._options.tauriScope !== undefined ? this._options.tauriScope : globalThis;
    const tauriAdapter = createTauriCampaignStorageAdapter(scope);
    if (tauriAdapter) {
      try {
        await tauriAdapter.read(CAMPAIGN_PROFILE_STORAGE_KEY);
        this._campaignAdapter = tauriAdapter;
        return this._campaignAdapter;
      } catch {
        // Desktop binary does not expose native campaign IPC commands yet: fall back to desktop WebView storage.
      }
    }

    const idbFactory = this._getIndexedDb();
    if (!this._campaignDb && idbFactory && typeof idbFactory.open === 'function') {
      try {
        this._campaignDb = await openCampaignProfileDb(idbFactory);
      } catch {
        this._campaignDb = null;
      }
    }

    const platform: CampaignStoragePlatform = isTauriDesktopScope(scope) ? 'desktop' : 'web';
    this._campaignAdapter = this._createWebViewCampaignAdapter(platform);
    return this._campaignAdapter;
  }

  async getCampaignStorageInfo(): Promise<{ platform: CampaignStoragePlatform; backend: string }> {
    const adapter = await this._resolveCampaignAdapter();
    return { platform: adapter.platform, backend: adapter.backendName };
  }

  async loadCampaignProfiles(
    options: { nowIso?: string; markInterruptedRuns?: boolean; persistRecovery?: boolean } = {}
  ): Promise<CampaignProfilePersistenceLoadResult> {
    const adapter = await this._resolveCampaignAdapter();
    const nowIso = options.nowIso ?? new Date().toISOString();

    const [primary, rawBackup] = await readCampaignCopies(adapter);
    let rawPrimary = primary;
    let legacySource: { key: string; fromLocalStorage: boolean } | null = null;

    if (!rawPrimary && !rawBackup) {
      for (const legacyKey of CAMPAIGN_PROFILE_LEGACY_KEYS) {
        const hit = await adapter.read(legacyKey);
        if (hit) {
          rawPrimary = hit;
          legacySource = { key: legacyKey, fromLocalStorage: false };
          break;
        }
      }
      if (!rawPrimary && adapter.backendName.includes('indexeddb')) {
        const ls = this._getLocalStorage();
        if (ls) {
          for (const legacyKey of CAMPAIGN_PROFILE_LEGACY_KEYS) {
            const hit = ls.getItem(legacyKey);
            if (hit) {
              rawPrimary = hit;
              legacySource = { key: legacyKey, fromLocalStorage: true };
              break;
            }
          }
        }
      }
    }

    const parsed = parseAndMigrateCampaignProfiles(rawPrimary, {
      rawBackup,
      nowIso,
      markInterruptedRuns: options.markInterruptedRuns,
    });
    this.legends = legendRoster(parsed.store);
    this._campaignSequence = Math.max(this._campaignSequence, parsed.sequence);

    if (parsed.quarantinedRaw) {
      try {
        await adapter.write(CAMPAIGN_PROFILE_QUARANTINE_KEY, parsed.quarantinedRaw);
      } catch {
        // Ignore quarantine write failures
      }
    }

    let persistedRecovery = false;
    if (parsed.needsPersist && options.persistRecovery !== false && !mustPreserveCampaign(parsed)) {
      const saved = await this.saveCampaignProfiles(parsed.store, { nowIso });
      persistedRecovery = saved.ok;
      if (saved.ok && legacySource) {
        try {
          if (legacySource.fromLocalStorage) {
            this._getLocalStorage()?.removeItem(legacySource.key);
          } else {
            await adapter.remove(legacySource.key);
          }
        } catch {
          // Ignore legacy cleanup failures
        }
      }
    }

    return {
      ...parsed,
      platform: adapter.platform,
      backend: adapter.backendName,
      persistedRecovery,
    };
  }

  async saveCampaignProfiles(
    store: CampaignProfileStore,
    options: { nowIso?: string } = {}
  ): Promise<CampaignProfilePersistenceSaveResult> {
    const adapter = await this._resolveCampaignAdapter();
    const savedAtIso = options.nowIso ?? new Date().toISOString();
    const sequence = Math.max(this._campaignSequence, store.revision) + 1;
    const serialized = serializeCampaignProfileEnvelope(store, {
      writeState: 'committed',
      sequence,
      savedAtIso,
    });

    try {
      // Shadow-copy safety: ensure BACKUP holds a valid committed snapshot before touching PRIMARY.
      const [existingPrimary, existingBackup] = await readCampaignCopies(adapter);
      if (!isValidCommittedCampaignEnvelope(existingBackup)) {
        if (isValidCommittedCampaignEnvelope(existingPrimary) && existingPrimary) {
          await adapter.write(CAMPAIGN_PROFILE_BACKUP_KEY, existingPrimary);
        }
      }

      // Phase 1: commit new envelope to PRIMARY (if interrupted here, BACKUP remains valid & intact).
      await adapter.write(CAMPAIGN_PROFILE_STORAGE_KEY, serialized);
      this._campaignSequence = sequence;
      this.legends = legendRoster(store);

      // Phase 2: advance BACKUP shadow copy (best-effort; PRIMARY is already safely committed).
      try {
        await adapter.write(CAMPAIGN_PROFILE_BACKUP_KEY, serialized);
      } catch {
        // Primary commit already succeeded; backup will refresh on next write.
      }

      return {
        ok: true,
        platform: adapter.platform,
        backend: adapter.backendName,
        sequence,
        savedAtIso,
      };
    } catch (err) {
      return {
        ok: false,
        platform: adapter.platform,
        backend: adapter.backendName,
        sequence: this._campaignSequence,
        savedAtIso,
        errorCode: isQuotaExceededError(err) ? 'QuotaExceededError' : 'CampaignStorageWriteError',
        error: getErrMsg(err, 'Failed to save campaign profiles'),
      };
    }
  }

  async readQuarantinedCampaignProfile(): Promise<string | null> {
    const adapter = await this._resolveCampaignAdapter();
    return adapter.read(CAMPAIGN_PROFILE_QUARANTINE_KEY).catch(() => null);
  }

  async clearCampaignProfiles(): Promise<{ ok: boolean; platform: CampaignStoragePlatform; backend: string }> {
    const adapter = await this._resolveCampaignAdapter();
    const keys = [
      CAMPAIGN_PROFILE_STORAGE_KEY,
      CAMPAIGN_PROFILE_BACKUP_KEY,
      CAMPAIGN_PROFILE_QUARANTINE_KEY,
      ...CAMPAIGN_PROFILE_LEGACY_KEYS,
    ];
    for (const key of keys) {
      try {
        await adapter.remove(key);
      } catch {
        // Ignore removal errors
      }
    }
    this._campaignSequence = 0;
    this.legends = {};
    return { ok: true, platform: adapter.platform, backend: adapter.backendName };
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
    if (this._campaignDb) {
      try {
        this._campaignDb.close();
      } catch {
        // Ignore
      }
      this._campaignDb = null;
    }
    this._campaignAdapter = null;
    this._memorySaves.clear();
    this._memoryReplays.clear();
    this._memoryCampaignRecords.clear();
    this._initPromise = null;
  }
}

export { gunzipBytes };
