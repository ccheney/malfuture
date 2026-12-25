/**
 * Off-thread OPFS + CompressionStream('gzip') Storage Worker for MALFUTURE.
 * Pure ES module with zero runtime npm dependencies.
 *
 * Also exports shared gzip/metadata helpers reused by StorageManager fallbacks.
 */

export const SAVE_SLOT_IDS = Object.freeze(['autosave', 'slot-1', 'slot-2', 'slot-3', 'slot-4', 'slot-5'] as const);
export const LEGACY_AUTOSAVE_KEY = 'malfuture_autosave_v1';

const SAVES_DIR = 'saves';
const REPLAYS_DIR = 'replays';

export interface SaveSlotMeta {
  slotId: string;
  name?: string;
  occupied: boolean;
  savedAt: number | null;
  summary: Record<string, unknown> | null;
  byteLength: number;
  uncompressedBytes?: number;
  compressed?: boolean;
}

export interface ReplayMeta {
  replayId: string;
  savedAt: number;
  byteLength: number;
  [key: string]: unknown;
}

export interface SavePayloadLike {
  name?: string;
  savedAt?: number;
  summary?: Record<string, unknown> | null;
  [key: string]: unknown;
}

interface SyncAccessHandleLike {
  getSize: () => number;
  read: (buffer: Uint8Array, options?: { at?: number }) => number;
  truncate: (newSize: number) => void;
  write: (buffer: Uint8Array, options?: { at?: number }) => number;
  flush: () => void;
  close?: () => void;
}

interface OpfsFileHandle extends FileSystemFileHandle {
  createSyncAccessHandle?: () => Promise<SyncAccessHandleLike>;
  move?: (dir: FileSystemDirectoryHandle, name: string) => Promise<void>;
}

interface OpfsDirectoryHandle extends FileSystemDirectoryHandle {
  getFileHandle(name: string, options?: FileSystemGetFileOptions): Promise<OpfsFileHandle>;
}

interface WorkerMessageInput {
  id?: unknown;
  action?: string;
  slotId?: unknown;
  payload?: SavePayloadLike;
  jsonBytes?: Uint8Array | ArrayBufferLike;
  metaInput?: SavePayloadLike;
  includeEmpty?: unknown;
  replayId?: unknown;
  bytes?: Uint8Array | ArrayBufferLike;
  meta?: Record<string, unknown> | null;
}

function getErrorInfo(err: unknown): { name: string; code: number | undefined; message: string } {
  if (err && typeof err === 'object') {
    const record = err as Record<string, unknown>;
    return {
      name: typeof record.name === 'string' ? record.name : '',
      code: typeof record.code === 'number' ? record.code : undefined,
      message: typeof record.message === 'string' ? record.message : '',
    };
  }
  return { name: '', code: undefined, message: String(err || '') };
}

export function sanitizeSlotId(slotId: unknown): string {
  const raw = String(slotId ?? '').trim();
  const clean = raw.replace(/[^a-zA-Z0-9_-]/g, '');
  if (!clean) {
    throw new Error(`Invalid save slot id: "${raw}"`);
  }
  return clean;
}

export function isGzipSupported(): boolean {
  return typeof CompressionStream === 'function' && typeof DecompressionStream === 'function';
}

export function isGzipBytes(bytes: unknown): bytes is Uint8Array {
  return bytes instanceof Uint8Array && bytes.byteLength >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
}

export function isQuotaExceededError(err: unknown): boolean {
  if (!err) return false;
  const info = getErrorInfo(err);
  if (info.name === 'QuotaExceededError' || info.name === 'NS_ERROR_DOM_QUOTA_REACHED') return true;
  if (info.code === 22 || info.code === 1014) return true;
  const msg = info.message.toLowerCase();
  return msg.includes('quota');
}

async function pipeBytesThroughStream(
  inputBytes: Uint8Array<ArrayBuffer>,
  transform: GenericTransformStream
): Promise<Uint8Array<ArrayBuffer>> {
  const writer = transform.writable.getWriter();
  const reader = transform.readable.getReader();
  const chunks: Uint8Array[] = [];
  let totalLen = 0;

  const readLoop = (async () => {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value && value.byteLength > 0) {
        const chunk = value instanceof Uint8Array ? value : new Uint8Array(value);
        chunks.push(chunk);
        totalLen += chunk.byteLength;
      }
    }
  })();

  const writeAll = (async () => {
    await writer.write(inputBytes);
    await writer.close();
  })();

  await Promise.all([writeAll, readLoop]);

  const out = new Uint8Array(totalLen);
  let offset = 0;
  for (let i = 0; i < chunks.length; i++) {
    out.set(chunks[i], offset);
    offset += chunks[i].byteLength;
  }
  return out;
}

function toArrayBufferUint8Array(bytes: Uint8Array | ArrayBufferLike): Uint8Array<ArrayBuffer> {
  if (bytes instanceof Uint8Array) {
    if (bytes.buffer instanceof ArrayBuffer) {
      return bytes as Uint8Array<ArrayBuffer>;
    }
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    return copy;
  }
  const view = new Uint8Array(bytes);
  const copy = new Uint8Array(view.byteLength);
  copy.set(view);
  return copy;
}

export async function gzipBytes(
  bytes: Uint8Array | ArrayBufferLike
): Promise<{ bytes: Uint8Array<ArrayBuffer>; compressed: boolean }> {
  const u8 = toArrayBufferUint8Array(bytes);
  if (typeof CompressionStream !== 'function') {
    return { bytes: u8, compressed: false };
  }
  const compressedBytes = await pipeBytesThroughStream(u8, new CompressionStream('gzip'));
  return { bytes: compressedBytes, compressed: true };
}

export async function gunzipBytes(bytes: Uint8Array | ArrayBufferLike): Promise<Uint8Array<ArrayBuffer>> {
  const u8 = toArrayBufferUint8Array(bytes);
  if (!isGzipBytes(u8)) {
    return u8;
  }
  if (typeof DecompressionStream !== 'function') {
    throw new Error('DecompressionStream("gzip") is not supported in this environment');
  }
  return pipeBytesThroughStream(u8, new DecompressionStream('gzip'));
}

export async function gzipString(text: string): Promise<{
  bytes: Uint8Array<ArrayBuffer>;
  compressed: boolean;
  uncompressedBytes: number;
}> {
  const encoded = new TextEncoder().encode(String(text));
  const res = await gzipBytes(encoded);
  return {
    bytes: res.bytes,
    compressed: res.compressed,
    uncompressedBytes: encoded.byteLength,
  };
}

export async function gunzipToString(bytes: Uint8Array | ArrayBufferLike): Promise<string> {
  const plain = await gunzipBytes(bytes);
  return new TextDecoder().decode(plain);
}

export function sanitizeSlotName(rawName: unknown): string | undefined {
  if (typeof rawName !== 'string') return undefined;
  const trimmed = rawName.trim().slice(0, 64);
  return trimmed || undefined;
}

export function buildSlotMeta(
  slotId: string,
  payload: SavePayloadLike | null | undefined,
  byteLength: number,
  uncompressedBytes: number,
  compressed: boolean
): SaveSlotMeta {
  const summary = payload?.summary && typeof payload.summary === 'object' ? { ...payload.summary } : null;
  const name = sanitizeSlotName(payload?.name) ?? sanitizeSlotName(summary?.name);
  return {
    slotId,
    ...(name ? { name } : {}),
    occupied: true,
    savedAt: typeof payload?.savedAt === 'number' && Number.isFinite(payload.savedAt) ? payload.savedAt : Date.now(),
    summary,
    byteLength: Number.isFinite(byteLength) ? byteLength : 0,
    uncompressedBytes: Number.isFinite(uncompressedBytes) ? uncompressedBytes : 0,
    compressed: Boolean(compressed),
  };
}

async function getSubDir(name: string): Promise<OpfsDirectoryHandle> {
  const root = await navigator.storage.getDirectory();
  return (await root.getDirectoryHandle(name, { create: true })) as OpfsDirectoryHandle;
}

async function readFileBytes(dirHandle: OpfsDirectoryHandle, filename: string): Promise<Uint8Array | null> {
  try {
    const fh = await dirHandle.getFileHandle(filename, { create: false });
    if (typeof fh.createSyncAccessHandle === 'function') {
      let handle: SyncAccessHandleLike | null = null;
      try {
        handle = await fh.createSyncAccessHandle();
        const size = handle.getSize();
        const buf = new Uint8Array(size);
        if (size > 0) {
          handle.read(buf, { at: 0 });
        }
        return buf;
      } finally {
        handle?.close?.();
      }
    }
    const file = await fh.getFile();
    return new Uint8Array(await file.arrayBuffer());
  } catch (err) {
    if (getErrorInfo(err).name === 'NotFoundError') return null;
    throw err;
  }
}

async function writeFileBytes(
  dirHandle: OpfsDirectoryHandle,
  filename: string,
  bytes: Uint8Array | ArrayBufferLike
): Promise<void> {
  const u8 = toArrayBufferUint8Array(bytes);
  const fh = await dirHandle.getFileHandle(filename, { create: true });

  if (typeof fh.createSyncAccessHandle === 'function') {
    let handle: SyncAccessHandleLike | null = null;
    try {
      handle = await fh.createSyncAccessHandle();
      handle.truncate(0);
      if (u8.byteLength > 0) {
        let written = 0;
        while (written < u8.byteLength) {
          written += handle.write(u8.subarray(written), { at: written });
        }
      }
      handle.flush();
      return;
    } finally {
      handle?.close?.();
    }
  }

  let writable: FileSystemWritableFileStream | null = null;
  try {
    writable = await fh.createWritable({ keepExistingData: false });
    await writable.write(u8);
    await writable.close();
    writable = null;
  } finally {
    if (writable) {
      await writable.abort?.().catch(() => {});
    }
  }
}

async function removeFileIfExists(dirHandle: OpfsDirectoryHandle, filename: string): Promise<boolean> {
  try {
    await dirHandle.removeEntry(filename);
    return true;
  } catch (err) {
    if (getErrorInfo(err).name === 'NotFoundError') return false;
    throw err;
  }
}

async function writeFileAtomic(
  dirHandle: OpfsDirectoryHandle,
  finalName: string,
  tmpName: string,
  bytes: Uint8Array | ArrayBufferLike
): Promise<void> {
  await writeFileBytes(dirHandle, tmpName, bytes);
  const tmpHandle = await dirHandle.getFileHandle(tmpName, { create: false });
  if (typeof tmpHandle.move === 'function') {
    try {
      await tmpHandle.move(dirHandle, finalName);
      return;
    } catch {
      // Fall through to direct overwrite if move(dirHandle, name) is unsupported
    }
  }
  await writeFileBytes(dirHandle, finalName, bytes);
  await removeFileIfExists(dirHandle, tmpName).catch(() => {});
}

export function selectReplaysToPrune(
  entries: ReadonlyArray<{ replayId: string; savedAt: number }>,
  excludeReplayId?: string,
  maxToRemove = 3
): string[] {
  const candidates = entries
    .filter(
      (entry) =>
        entry &&
        entry.replayId &&
        entry.replayId !== excludeReplayId &&
        (entry.replayId.startsWith('auto-') || entry.replayId.startsWith('replay-'))
    )
    .sort((a, b) => {
      const aAuto = a.replayId.startsWith('auto-') ? 0 : 1;
      const bAuto = b.replayId.startsWith('auto-') ? 0 : 1;
      if (aAuto !== bAuto) return aAuto - bAuto;
      return (Number(a.savedAt) || 0) - (Number(b.savedAt) || 0);
    });
  return candidates.slice(0, Math.max(0, maxToRemove)).map((c) => c.replayId);
}

async function cleanStaleTempFiles(dirHandle: OpfsDirectoryHandle): Promise<number> {
  let removed = 0;
  try {
    for await (const [name] of dirHandle.entries()) {
      if (name.endsWith('.tmp.gz') || name.endsWith('.tmp')) {
        if (await removeFileIfExists(dirHandle, name).catch(() => false)) {
          removed++;
        }
      }
    }
  } catch {
    // Ignore directory iteration failures
  }
  return removed;
}

async function pruneOldAutoReplays(excludeReplayId?: string): Promise<number> {
  try {
    const replaysDir = await getSubDir(REPLAYS_DIR);
    const byId = new Map<string, number>();
    const tmpRemovals: Array<Promise<boolean>> = [];
    const metaReads: Array<{ replayId: string; name: string }> = [];

    for await (const [name] of replaysDir.entries()) {
      if (name.endsWith('.tmp') || name.endsWith('.tmp.gz')) {
        tmpRemovals.push(removeFileIfExists(replaysDir, name).catch(() => false));
        continue;
      }
      if (name.endsWith('.meta.json')) {
        const replayId = name.slice(0, -'.meta.json'.length);
        if (replayId === excludeReplayId) continue;
        if (!replayId.startsWith('auto-') && !replayId.startsWith('replay-')) continue;
        metaReads.push({ replayId, name });
      } else if (name.endsWith('.malfreplay')) {
        const replayId = name.slice(0, -'.malfreplay'.length);
        if (replayId === excludeReplayId) continue;
        if (!replayId.startsWith('auto-') && !replayId.startsWith('replay-')) continue;
        if (!byId.has(replayId)) {
          byId.set(replayId, 0);
        }
      }
    }

    const decoder = new TextDecoder();
    const [tmpResults, metaResults] = await Promise.all([
      Promise.all(tmpRemovals),
      Promise.all(
        metaReads.map(async ({ replayId, name }) => {
          const raw = await readFileBytes(replaysDir, name).catch(() => null);
          let savedAt = 0;
          if (raw) {
            try {
              const meta = JSON.parse(decoder.decode(raw)) as { savedAt?: unknown };
              savedAt = Number(meta?.savedAt) || 0;
            } catch {
              savedAt = 0;
            }
          }
          return { replayId, savedAt };
        })
      ),
    ]);
    let tmpRemoved = 0;
    for (let i = 0; i < tmpResults.length; i++) {
      if (tmpResults[i]) tmpRemoved++;
    }
    for (let i = 0; i < metaResults.length; i++) {
      byId.set(metaResults[i].replayId, metaResults[i].savedAt);
    }

    const candidates = Array.from(byId.entries(), ([replayId, savedAt]) => ({ replayId, savedAt }));
    const toRemove = selectReplaysToPrune(candidates, excludeReplayId, 3);
    const removeResults = await Promise.all(
      toRemove.map(async (id) => {
        const [r1, r2, r3, r4] = await Promise.all([
          removeFileIfExists(replaysDir, `${id}.malfreplay`).catch(() => false),
          removeFileIfExists(replaysDir, `${id}.meta.json`).catch(() => false),
          removeFileIfExists(replaysDir, `${id}.tmp.gz`).catch(() => false),
          removeFileIfExists(replaysDir, `${id}.tmp`).catch(() => false),
        ]);
        return r1 || r2 || r3 || r4;
      })
    );
    let removed = 0;
    for (let i = 0; i < removeResults.length; i++) {
      if (removeResults[i]) removed++;
    }
    return removed + tmpRemoved;
  } catch {
    return 0;
  }
}

async function handleSaveSlot(
  slotIdRaw: unknown,
  payload: SavePayloadLike | undefined,
  jsonBytesInput?: Uint8Array | ArrayBufferLike,
  metaInput?: SavePayloadLike
) {
  const slotId = sanitizeSlotId(slotIdRaw);
  const savesDir = await getSubDir(SAVES_DIR);
  let bytes: Uint8Array<ArrayBuffer>;
  let compressed: boolean;
  let uncompressedBytes: number;
  if (jsonBytesInput) {
    const rawBytes = toArrayBufferUint8Array(jsonBytesInput);
    uncompressedBytes = rawBytes.byteLength;
    const gz = await gzipBytes(rawBytes);
    bytes = gz.bytes;
    compressed = gz.compressed;
  } else {
    const json = JSON.stringify(payload);
    const gz = await gzipString(json);
    bytes = gz.bytes;
    compressed = gz.compressed;
    uncompressedBytes = gz.uncompressedBytes;
  }
  const meta = buildSlotMeta(slotId, metaInput ?? payload, bytes.byteLength, uncompressedBytes, compressed);
  const metaBytes = new TextEncoder().encode(JSON.stringify(meta));

  const finalName = `${slotId}.json.gz`;
  const tmpName = `${slotId}.tmp.gz`;
  const metaName = `${slotId}.meta.json`;

  let lastQuotaErr: unknown = null;
  for (let attempt = 0; attempt < 6; attempt++) {
    try {
      await writeFileAtomic(savesDir, finalName, tmpName, bytes);
      await writeFileBytes(savesDir, metaName, metaBytes);
      return { ok: true, slotId, meta };
    } catch (err) {
      await removeFileIfExists(savesDir, tmpName).catch(() => {});
      if (!isQuotaExceededError(err)) {
        throw err;
      }
      lastQuotaErr = err;
      const freedTemp = await cleanStaleTempFiles(savesDir);
      const pruned = await pruneOldAutoReplays();
      if (freedTemp + pruned <= 0) {
        break;
      }
    }
  }
  return {
    ok: false,
    slotId,
    errorCode: 'QuotaExceededError',
    error: getErrorInfo(lastQuotaErr).message || 'Storage quota exceeded. Delete older saves or replays to free space.',
  };
}

async function handleLoadSlot(slotIdRaw: unknown) {
  const slotId = sanitizeSlotId(slotIdRaw);
  const savesDir = await getSubDir(SAVES_DIR);
  const bytes = await readFileBytes(savesDir, `${slotId}.json.gz`);
  if (!bytes) {
    return { ok: true, slotId, data: null };
  }
  const json = await gunzipToString(bytes);
  const data = JSON.parse(json) as unknown;
  return { ok: true, slotId, data };
}

async function handleHasSlot(slotIdRaw: unknown) {
  const slotId = sanitizeSlotId(slotIdRaw);
  const savesDir = await getSubDir(SAVES_DIR);
  try {
    await savesDir.getFileHandle(`${slotId}.json.gz`, { create: false });
    const metaRaw = await readFileBytes(savesDir, `${slotId}.meta.json`);
    const meta = metaRaw ? (JSON.parse(new TextDecoder().decode(metaRaw)) as SaveSlotMeta) : { slotId, occupied: true };
    return { ok: true, slotId, exists: true, meta };
  } catch (err) {
    if (getErrorInfo(err).name === 'NotFoundError') {
      return { ok: true, slotId, exists: false, meta: null };
    }
    throw err;
  }
}

async function handleListSlots(includeEmpty = false) {
  const savesDir = await getSubDir(SAVES_DIR);
  const foundMap = new Map<string, SaveSlotMeta>();

  for await (const [name] of savesDir.entries()) {
    if (!name.endsWith('.json.gz')) continue;
    const slotId = name.slice(0, -'.json.gz'.length);
    let meta: SaveSlotMeta | null = null;
    const metaBytes = await readFileBytes(savesDir, `${slotId}.meta.json`);
    if (metaBytes) {
      try {
        meta = JSON.parse(new TextDecoder().decode(metaBytes)) as SaveSlotMeta;
      } catch {
        meta = null;
      }
    }
    if (!meta) {
      const dataBytes = await readFileBytes(savesDir, name);
      if (dataBytes) {
        try {
          const parsed = JSON.parse(await gunzipToString(dataBytes)) as SavePayloadLike;
          meta = buildSlotMeta(slotId, parsed, dataBytes.byteLength, 0, isGzipBytes(dataBytes));
        } catch {
          meta = { slotId, occupied: true, savedAt: 0, summary: null, byteLength: dataBytes.byteLength };
        }
      }
    }
    if (meta) {
      foundMap.set(slotId, { ...meta, slotId, occupied: true });
    }
  }

  return { ok: true, slots: sortSlotRecords(foundMap, includeEmpty) };
}

export function sortSlotRecords(foundMap: Map<string, SaveSlotMeta>, includeEmpty: boolean): SaveSlotMeta[] {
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

async function handleDeleteSlot(slotIdRaw: unknown) {
  const slotId = sanitizeSlotId(slotIdRaw);
  const savesDir = await getSubDir(SAVES_DIR);
  await removeFileIfExists(savesDir, `${slotId}.json.gz`);
  await removeFileIfExists(savesDir, `${slotId}.meta.json`);
  await removeFileIfExists(savesDir, `${slotId}.tmp.gz`);
  return { ok: true, slotId };
}

async function handleSaveReplay(
  replayIdRaw: unknown,
  bytesOrBuffer: Uint8Array | ArrayBufferLike,
  metaInput: Record<string, unknown> | null = null
) {
  const replayId = sanitizeSlotId(replayIdRaw);
  const replaysDir = await getSubDir(REPLAYS_DIR);
  const rawBytes = toArrayBufferUint8Array(bytesOrBuffer);
  const gz = isGzipBytes(rawBytes) ? { bytes: rawBytes, compressed: true } : await gzipBytes(rawBytes);
  const savedAtRaw = metaInput?.savedAt;
  const meta: ReplayMeta = {
    replayId,
    savedAt: typeof savedAtRaw === 'number' && Number.isFinite(savedAtRaw) ? savedAtRaw : Date.now(),
    byteLength: gz.bytes.byteLength,
    ...(metaInput && typeof metaInput === 'object' ? metaInput : {}),
  };
  const metaBytes = new TextEncoder().encode(JSON.stringify(meta));
  const finalName = `${replayId}.malfreplay`;
  const tmpName = `${replayId}.tmp.gz`;

  let lastQuotaErr: unknown = null;
  for (let attempt = 0; attempt < 6; attempt++) {
    try {
      await writeFileAtomic(replaysDir, finalName, tmpName, gz.bytes);
      await writeFileBytes(replaysDir, `${replayId}.meta.json`, metaBytes);
      return { ok: true, replayId, meta };
    } catch (err) {
      await removeFileIfExists(replaysDir, tmpName).catch(() => {});
      if (!isQuotaExceededError(err)) {
        throw err;
      }
      lastQuotaErr = err;
      const savesDir = await getSubDir(SAVES_DIR).catch(() => null);
      const freedSavesTemp = savesDir ? await cleanStaleTempFiles(savesDir) : 0;
      const pruned = await pruneOldAutoReplays(replayId);
      if (freedSavesTemp + pruned <= 0) {
        break;
      }
    }
  }
  return {
    ok: false,
    replayId,
    errorCode: 'QuotaExceededError',
    error: getErrorInfo(lastQuotaErr).message || 'Storage quota exceeded while saving replay.',
  };
}

async function handleLoadReplay(replayIdRaw: unknown) {
  const replayId = sanitizeSlotId(replayIdRaw);
  const replaysDir = await getSubDir(REPLAYS_DIR);
  const bytes = await readFileBytes(replaysDir, `${replayId}.malfreplay`);
  return { ok: true, replayId, bytes };
}

async function handleListReplays() {
  const replaysDir = await getSubDir(REPLAYS_DIR);
  const list: ReplayMeta[] = [];
  for await (const [name] of replaysDir.entries()) {
    if (!name.endsWith('.malfreplay')) continue;
    const replayId = name.slice(0, -'.malfreplay'.length);
    const metaBytes = await readFileBytes(replaysDir, `${replayId}.meta.json`);
    let meta: ReplayMeta = { replayId, savedAt: 0, byteLength: 0 };
    if (metaBytes) {
      try {
        meta = { ...meta, ...(JSON.parse(new TextDecoder().decode(metaBytes)) as Partial<ReplayMeta>) };
      } catch {
        // Ignore malformed metadata
      }
    }
    list.push(meta);
  }
  list.sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));
  return { ok: true, replays: list };
}

async function handleDeleteReplay(replayIdRaw: unknown) {
  const replayId = sanitizeSlotId(replayIdRaw);
  const replaysDir = await getSubDir(REPLAYS_DIR);
  await removeFileIfExists(replaysDir, `${replayId}.malfreplay`);
  await removeFileIfExists(replaysDir, `${replayId}.meta.json`);
  await removeFileIfExists(replaysDir, `${replayId}.tmp.gz`);
  return { ok: true, replayId };
}

async function dispatchWorkerMessage(msg: WorkerMessageInput) {
  const action = msg?.action;
  switch (action) {
    case 'init':
    case 'ping': {
      const hasOpfs = Boolean(typeof navigator !== 'undefined' && navigator.storage?.getDirectory);
      if (!hasOpfs) {
        return { ok: false, errorCode: 'UnsupportedError', error: 'Save storage unavailable' };
      }
      await getSubDir(SAVES_DIR);
      const estimate = (await navigator.storage?.estimate?.().catch(() => null)) || null;
      return {
        ok: true,
        backend: 'opfs-worker',
        gzip: isGzipSupported(),
        estimate,
      };
    }
    case 'estimate': {
      const estimate = (await navigator.storage?.estimate?.().catch(() => null)) || null;
      return { ok: true, estimate };
    }
    case 'saveSlot':
      return handleSaveSlot(msg.slotId, msg.payload, msg.jsonBytes, msg.metaInput);
    case 'loadSlot':
      return handleLoadSlot(msg.slotId);
    case 'hasSlot':
      return handleHasSlot(msg.slotId);
    case 'listSlots':
      return handleListSlots(Boolean(msg.includeEmpty));
    case 'deleteSlot':
      return handleDeleteSlot(msg.slotId);
    case 'saveReplay':
      return handleSaveReplay(msg.replayId, msg.bytes || new Uint8Array(0), msg.meta ?? null);
    case 'loadReplay':
      return handleLoadReplay(msg.replayId);
    case 'listReplays':
      return handleListReplays();
    case 'deleteReplay':
      return handleDeleteReplay(msg.replayId);
    case 'gzip':
      return { ok: true, bytes: (await gzipBytes(msg.bytes || new Uint8Array(0))).bytes };
    case 'gunzip':
      return { ok: true, bytes: await gunzipBytes(msg.bytes || new Uint8Array(0)) };
    default:
      return { ok: false, error: `Unknown storageWorker action: ${String(action)}` };
  }
}

const isWorkerScope =
  typeof self !== 'undefined' &&
  typeof self.addEventListener === 'function' &&
  typeof (self as unknown as { document?: unknown }).document === 'undefined' &&
  typeof self.postMessage === 'function';

if (isWorkerScope) {
  self.addEventListener('message', async (event: MessageEvent<WorkerMessageInput>) => {
    const msg = event?.data || {};
    const id = msg.id;
    try {
      const res = await dispatchWorkerMessage(msg);
      const transfer: Transferable[] = [];
      const resBytes = (res as { bytes?: unknown }).bytes;
      if (resBytes instanceof Uint8Array && resBytes.buffer instanceof ArrayBuffer) {
        transfer.push(resBytes.buffer);
      }
      (self as unknown as { postMessage: (msg: unknown, transfer?: Transferable[]) => void }).postMessage(
        { id, ...res },
        transfer
      );
    } catch (err) {
      const info = getErrorInfo(err);
      self.postMessage({
        id,
        ok: false,
        errorCode: isQuotaExceededError(err) ? 'QuotaExceededError' : info.name || 'StorageError',
        error: info.message || String(err || 'Storage worker error'),
      });
    }
  });
}
