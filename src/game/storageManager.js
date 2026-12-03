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
  isGzipSupported,
  isGzipBytes,
  isQuotaExceededError,
  gzipBytes,
  gunzipBytes,
  gzipString,
  gunzipToString,
  buildSlotMeta,
} from './storageWorker.js';

export { SAVE_SLOT_IDS, LEGACY_AUTOSAVE_KEY };

const IDB_NAME = 'malfuture-storage-v1';
const IDB_VERSION = 1;
const IDB_SAVES_STORE = 'saves';
const IDB_REPLAYS_STORE = 'replays';
const LS_SAVE_PREFIX = 'malfuture_save_v2:';
const LS_META_PREFIX = 'malfuture_save_v2_meta:';
const LS_REPLAY_PREFIX = 'malfuture_replay_v2:';
const LS_REPLAY_META_PREFIX = 'malfuture_replay_v2_meta:';

function encodeBase64(u8) {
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

function decodeBase64(b64) {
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

function openStorageDb(idbFactory) {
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
    req.onerror = () => reject(req.error || new Error('Failed to open IndexedDB'));
  });
}

function idbReqPromise(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB request failed'));
  });
}

function sortSlotRecords(foundMap, includeEmpty) {
  const ordered = [];
  const seen = new Set();
  for (const id of SAVE_SLOT_IDS) {
    seen.add(id);
    if (foundMap.has(id)) {
      ordered.push(foundMap.get(id));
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
  constructor(options = {}) {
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

  _getLocalStorage() {
    if (this._options.localStorage !== undefined) return this._options.localStorage;
    try {
      return typeof window !== 'undefined' ? window.localStorage : globalThis.localStorage || null;
    } catch {
      return null;
    }
  }

  _getIndexedDb() {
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

  async _startWorker() {
    this._terminateWorker();
    const worker = new Worker(new URL('./storageWorker.js', import.meta.url), { type: 'module' });
    this._worker = worker;

    worker.addEventListener('message', (event) => {
      const msg = event?.data || {};
      const entry = this._pending.get(msg.id);
      if (!entry) return;
      this._pending.delete(msg.id);
      clearTimeout(entry.timer);
      entry.resolve(msg);
    });

    worker.addEventListener('error', (err) => {
      this._rejectPending(new Error(err?.message || 'Storage worker failed'));
      this._terminateWorker();
      if (this._backend === 'opfs-worker') {
        this._backend = this._getIndexedDb() ? 'indexeddb' : this._getLocalStorage() ? 'localstorage' : 'memory';
      }
    });

    const res = await this._postWorker({ action: 'init' }, 4000);
    return Boolean(res?.ok);
  }

  _terminateWorker() {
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

  _rejectPending(err) {
    for (const [id, entry] of this._pending.entries()) {
      this._pending.delete(id);
      clearTimeout(entry.timer);
      entry.reject(err);
    }
  }

  _postWorker(payload, timeoutMs = 15000, transfer = []) {
    if (!this._worker) {
      return Promise.reject(new Error('Storage worker is not active'));
    }
    const id = this._workerReqSeq++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this._pending.delete(id);
        reject(new Error(`Storage worker timeout for action "${payload?.action}"`));
      }, timeoutMs);
      this._pending.set(id, { resolve, reject, timer });
      try {
        this._worker.postMessage({ id, ...payload }, transfer);
      } catch (err) {
        clearTimeout(timer);
        this._pending.delete(id);
        reject(err);
      }
    });
  }

  async _ensureFallbackDb() {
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

  async _fallbackSaveSlot(slotId, payload) {
    const json = JSON.stringify(payload);
    const { bytes, compressed, uncompressedBytes } = await gzipString(json);
    const meta = buildSlotMeta(slotId, payload, bytes.byteLength, uncompressedBytes, compressed);

    if (this._backend === 'indexeddb') {
      const db = await this._ensureFallbackDb();
      if (db) {
        try {
          const tx = db.transaction(IDB_SAVES_STORE, 'readwrite');
          const store = tx.objectStore(IDB_SAVES_STORE);
          await idbReqPromise(store.put({ slotId, meta, bytes, compressed }));
          return { ok: true, slotId, meta };
        } catch (err) {
          if (isQuotaExceededError(err)) {
            return { ok: false, slotId, errorCode: 'QuotaExceededError', error: err.message || 'Quota exceeded' };
          }
        }
      }
    }

    const ls = this._getLocalStorage();
    if (ls && this._backend !== 'memory') {
      try {
        const storedValue = compressed ? `gz:${encodeBase64(bytes)}` : json;
        ls.setItem(`${LS_SAVE_PREFIX}${slotId}`, storedValue);
        ls.setItem(`${LS_META_PREFIX}${slotId}`, JSON.stringify(meta));
        return { ok: true, slotId, meta };
      } catch (err) {
        if (isQuotaExceededError(err)) {
          return { ok: false, slotId, errorCode: 'QuotaExceededError', error: err.message || 'Quota exceeded' };
        }
      }
    }

    this._memorySaves.set(slotId, { meta, bytes, compressed });
    return { ok: true, slotId, meta };
  }

  async _fallbackLoadSlot(slotId) {
    if (this._backend === 'indexeddb') {
      const db = await this._ensureFallbackDb();
      if (db) {
        try {
          const tx = db.transaction(IDB_SAVES_STORE, 'readonly');
          const rec = await idbReqPromise(tx.objectStore(IDB_SAVES_STORE).get(slotId));
          if (rec?.bytes) {
            const raw = rec.bytes instanceof Uint8Array ? rec.bytes : new Uint8Array(rec.bytes);
            const json = await gunzipToString(raw);
            return JSON.parse(json);
          }
          if (this._memorySaves.has(slotId)) {
            const mem = this._memorySaves.get(slotId);
            return JSON.parse(await gunzipToString(mem.bytes));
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
            return JSON.parse(await gunzipToString(bytes));
          }
          return JSON.parse(raw);
        }
      } catch {
        return null;
      }
    }

    const mem = this._memorySaves.get(slotId);
    if (!mem) return null;
    return JSON.parse(await gunzipToString(mem.bytes));
  }

  async _fallbackHasSlot(slotId) {
    if (this._backend === 'indexeddb') {
      const db = await this._ensureFallbackDb();
      if (db) {
        try {
          const tx = db.transaction(IDB_SAVES_STORE, 'readonly');
          const rec = await idbReqPromise(tx.objectStore(IDB_SAVES_STORE).get(slotId));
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

  async _fallbackListSlots(includeEmpty) {
    const foundMap = new Map();

    if (this._backend === 'indexeddb') {
      const db = await this._ensureFallbackDb();
      if (db) {
        try {
          const tx = db.transaction(IDB_SAVES_STORE, 'readonly');
          const all = await idbReqPromise(tx.objectStore(IDB_SAVES_STORE).getAll());
          for (const rec of all || []) {
            if (!rec?.slotId) continue;
            const meta = rec.meta || { slotId: rec.slotId, occupied: true, savedAt: 0, summary: null };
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
          let meta = null;
          const rawMeta = ls.getItem(`${LS_META_PREFIX}${slotId}`);
          if (rawMeta) {
            try {
              meta = JSON.parse(rawMeta);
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

  async _fallbackDeleteSlot(slotId) {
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

  async _saveSlotInternal(slotIdRaw, payload) {
    const slotId = sanitizeSlotId(slotIdRaw);
    if (this._backend === 'opfs-worker' && this._worker) {
      try {
        const res = await this._postWorker({ action: 'saveSlot', slotId, payload });
        if (res?.ok || res?.errorCode === 'QuotaExceededError') {
          return res;
        }
      } catch {
        this._backend = this._getIndexedDb() ? 'indexeddb' : this._getLocalStorage() ? 'localstorage' : 'memory';
      }
    }
    return this._fallbackSaveSlot(slotId, payload);
  }

  async saveSlot(slotId, payload) {
    await this.init();
    return this._saveSlotInternal(slotId, payload);
  }

  async loadSlot(slotIdRaw) {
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

  async hasSlot(slotIdRaw) {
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

  async listSlots(options = {}) {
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

  async deleteSlot(slotIdRaw) {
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

  async saveAutosave(payload) {
    return this.saveSlot('autosave', payload);
  }

  async loadAutosave() {
    return this.loadSlot('autosave');
  }

  async hasAutosave() {
    return this.hasSlot('autosave');
  }

  async migrateLegacyAutosave() {
    if (this._migratedLegacy) {
      return { migrated: false, reason: 'already-checked' };
    }
    const ls = this._getLocalStorage();
    if (!ls) {
      this._migratedLegacy = true;
      return { migrated: false, reason: 'no-localstorage' };
    }
    let raw = null;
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
      const parsed = JSON.parse(raw);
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

  async saveReplay(replayIdRaw, bytesOrBlob, meta = null) {
    await this.init();
    const replayId = sanitizeSlotId(replayIdRaw);
    const rawBytes =
      bytesOrBlob instanceof Uint8Array
        ? bytesOrBlob
        : bytesOrBlob && typeof bytesOrBlob.arrayBuffer === 'function'
          ? new Uint8Array(await bytesOrBlob.arrayBuffer())
          : new Uint8Array(bytesOrBlob);

    if (this._backend === 'opfs-worker' && this._worker) {
      try {
        const copy = new Uint8Array(rawBytes);
        const res = await this._postWorker({ action: 'saveReplay', replayId, bytes: copy, meta }, 15000, [copy.buffer]);
        if (res?.ok || res?.errorCode === 'QuotaExceededError') return res;
      } catch {
        // Fall through
      }
    }

    const gz = isGzipBytes(rawBytes) ? { bytes: rawBytes, compressed: true } : await gzipBytes(rawBytes);
    const fullMeta = {
      replayId,
      savedAt: Number.isFinite(meta?.savedAt) ? meta.savedAt : Date.now(),
      byteLength: gz.bytes.byteLength,
      ...(meta && typeof meta === 'object' ? meta : {}),
    };

    if (this._backend === 'indexeddb') {
      const db = await this._ensureFallbackDb();
      if (db) {
        try {
          const tx = db.transaction(IDB_REPLAYS_STORE, 'readwrite');
          await idbReqPromise(tx.objectStore(IDB_REPLAYS_STORE).put({ replayId, meta: fullMeta, bytes: gz.bytes }));
          return { ok: true, replayId, meta: fullMeta };
        } catch (err) {
          if (isQuotaExceededError(err)) {
            return { ok: false, replayId, errorCode: 'QuotaExceededError', error: err.message || 'Quota exceeded' };
          }
        }
      }
    }

    const ls = this._getLocalStorage();
    if (ls && this._backend !== 'memory') {
      try {
        ls.setItem(`${LS_REPLAY_PREFIX}${replayId}`, encodeBase64(gz.bytes));
        ls.setItem(`${LS_REPLAY_META_PREFIX}${replayId}`, JSON.stringify(fullMeta));
        return { ok: true, replayId, meta: fullMeta };
      } catch (err) {
        if (isQuotaExceededError(err)) {
          return { ok: false, replayId, errorCode: 'QuotaExceededError', error: err.message || 'Quota exceeded' };
        }
      }
    }

    this._memoryReplays.set(replayId, { meta: fullMeta, bytes: gz.bytes });
    return { ok: true, replayId, meta: fullMeta };
  }

  async loadReplay(replayIdRaw) {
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
          const rec = await idbReqPromise(tx.objectStore(IDB_REPLAYS_STORE).get(replayId));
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

  async listReplays() {
    await this.init();
    if (this._backend === 'opfs-worker' && this._worker) {
      try {
        const res = await this._postWorker({ action: 'listReplays' });
        if (res?.ok && Array.isArray(res.replays)) return res.replays;
      } catch {
        // Fall through
      }
    }
    const list = [];
    if (this._backend === 'indexeddb') {
      const db = await this._ensureFallbackDb();
      if (db) {
        try {
          const tx = db.transaction(IDB_REPLAYS_STORE, 'readonly');
          const all = await idbReqPromise(tx.objectStore(IDB_REPLAYS_STORE).getAll());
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
          list.push(JSON.parse(ls.getItem(key)));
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

  async deleteReplay(replayIdRaw) {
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

  getBackendInfo() {
    return {
      backend: this._backend,
      gzipSupported: isGzipSupported(),
      workerActive: Boolean(this._worker),
      destroyed: this._destroyed,
    };
  }

  destroy() {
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
