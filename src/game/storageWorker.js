/**
 * Off-thread OPFS + CompressionStream('gzip') Storage Worker for MALFUTURE.
 * Pure ES module with zero runtime npm dependencies.
 *
 * Also exports shared gzip/metadata helpers reused by StorageManager fallbacks.
 */

export const SAVE_SLOT_IDS = Object.freeze(['autosave', 'slot-1', 'slot-2', 'slot-3', 'slot-4', 'slot-5']);
export const LEGACY_AUTOSAVE_KEY = 'malfuture_autosave_v1';

const SAVES_DIR = 'saves';
const REPLAYS_DIR = 'replays';

export function sanitizeSlotId(slotId) {
  const raw = String(slotId ?? '').trim();
  const clean = raw.replace(/[^a-zA-Z0-9_-]/g, '');
  if (!clean) {
    throw new Error(`Invalid save slot id: "${raw}"`);
  }
  return clean;
}

export function isGzipSupported() {
  return typeof CompressionStream === 'function' && typeof DecompressionStream === 'function';
}

export function isGzipBytes(bytes) {
  return bytes instanceof Uint8Array && bytes.byteLength >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
}

export function isQuotaExceededError(err) {
  if (!err) return false;
  if (err.name === 'QuotaExceededError' || err.name === 'NS_ERROR_DOM_QUOTA_REACHED') return true;
  if (err.code === 22 || err.code === 1014) return true;
  const msg = String(err.message || '').toLowerCase();
  return msg.includes('quota');
}

async function pipeBytesThroughStream(inputBytes, transform) {
  const writer = transform.writable.getWriter();
  const reader = transform.readable.getReader();
  const chunks = [];
  let totalLen = 0;

  const readLoop = (async () => {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value && value.byteLength > 0) {
        chunks.push(value);
        totalLen += value.byteLength;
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

export async function gzipBytes(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (typeof CompressionStream !== 'function') {
    return { bytes: u8, compressed: false };
  }
  const compressedBytes = await pipeBytesThroughStream(u8, new CompressionStream('gzip'));
  return { bytes: compressedBytes, compressed: true };
}

export async function gunzipBytes(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (!isGzipBytes(u8)) {
    return u8;
  }
  if (typeof DecompressionStream !== 'function') {
    throw new Error('DecompressionStream("gzip") is not supported in this environment');
  }
  return pipeBytesThroughStream(u8, new DecompressionStream('gzip'));
}

export async function gzipString(text) {
  const encoded = new TextEncoder().encode(String(text));
  const res = await gzipBytes(encoded);
  return {
    bytes: res.bytes,
    compressed: res.compressed,
    uncompressedBytes: encoded.byteLength,
  };
}

export async function gunzipToString(bytes) {
  const plain = await gunzipBytes(bytes);
  return new TextDecoder().decode(plain);
}

export function buildSlotMeta(slotId, payload, byteLength, uncompressedBytes, compressed) {
  const summary = payload?.summary && typeof payload.summary === 'object' ? { ...payload.summary } : null;
  return {
    slotId,
    occupied: true,
    savedAt: Number.isFinite(payload?.savedAt) ? payload.savedAt : Date.now(),
    summary,
    byteLength: Number.isFinite(byteLength) ? byteLength : 0,
    uncompressedBytes: Number.isFinite(uncompressedBytes) ? uncompressedBytes : 0,
    compressed: Boolean(compressed),
  };
}

async function getSubDir(name) {
  const root = await navigator.storage.getDirectory();
  return root.getDirectoryHandle(name, { create: true });
}

async function readFileBytes(dirHandle, filename) {
  try {
    const fh = await dirHandle.getFileHandle(filename, { create: false });
    if (typeof fh.createSyncAccessHandle === 'function') {
      let handle = null;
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
    if (err?.name === 'NotFoundError') return null;
    throw err;
  }
}

async function writeFileBytes(dirHandle, filename, bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const fh = await dirHandle.getFileHandle(filename, { create: true });

  if (typeof fh.createSyncAccessHandle === 'function') {
    let handle = null;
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

  let writable = null;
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

async function removeFileIfExists(dirHandle, filename) {
  try {
    await dirHandle.removeEntry(filename);
    return true;
  } catch (err) {
    if (err?.name === 'NotFoundError') return false;
    throw err;
  }
}

async function writeFileAtomic(dirHandle, finalName, tmpName, bytes) {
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

async function pruneOldAutoReplays() {
  try {
    const replaysDir = await getSubDir(REPLAYS_DIR);
    const candidates = [];
    for await (const [name] of replaysDir.entries()) {
      if (name.endsWith('.tmp') || name.endsWith('.tmp.gz')) {
        await removeFileIfExists(replaysDir, name).catch(() => {});
        continue;
      }
      if (name.startsWith('auto-') && name.endsWith('.meta.json')) {
        const raw = await readFileBytes(replaysDir, name);
        if (raw) {
          try {
            const meta = JSON.parse(new TextDecoder().decode(raw));
            candidates.push({
              replayId: name.slice(0, -'.meta.json'.length),
              savedAt: Number(meta?.savedAt) || 0,
            });
          } catch {
            candidates.push({ replayId: name.slice(0, -'.meta.json'.length), savedAt: 0 });
          }
        }
      }
    }
    candidates.sort((a, b) => a.savedAt - b.savedAt);
    let removed = 0;
    for (let i = 0; i < candidates.length && i < 3; i++) {
      const id = candidates[i].replayId;
      await removeFileIfExists(replaysDir, `${id}.malfreplay`).catch(() => {});
      await removeFileIfExists(replaysDir, `${id}.meta.json`).catch(() => {});
      removed++;
    }
    return removed;
  } catch {
    return 0;
  }
}

async function cleanStaleTempFiles(dirHandle) {
  try {
    for await (const [name] of dirHandle.entries()) {
      if (name.endsWith('.tmp.gz') || name.endsWith('.tmp')) {
        await removeFileIfExists(dirHandle, name).catch(() => {});
      }
    }
  } catch {
    // Ignore directory iteration failures
  }
}

async function handleSaveSlot(slotIdRaw, payload) {
  const slotId = sanitizeSlotId(slotIdRaw);
  const savesDir = await getSubDir(SAVES_DIR);
  const json = JSON.stringify(payload);
  const { bytes, compressed, uncompressedBytes } = await gzipString(json);
  const meta = buildSlotMeta(slotId, payload, bytes.byteLength, uncompressedBytes, compressed);
  const metaBytes = new TextEncoder().encode(JSON.stringify(meta));

  const finalName = `${slotId}.json.gz`;
  const tmpName = `${slotId}.tmp.gz`;
  const metaName = `${slotId}.meta.json`;

  try {
    await writeFileAtomic(savesDir, finalName, tmpName, bytes);
    await writeFileBytes(savesDir, metaName, metaBytes);
    return { ok: true, slotId, meta };
  } catch (err) {
    await removeFileIfExists(savesDir, tmpName).catch(() => {});
    if (isQuotaExceededError(err)) {
      await cleanStaleTempFiles(savesDir);
      const pruned = await pruneOldAutoReplays();
      if (pruned > 0) {
        try {
          await writeFileAtomic(savesDir, finalName, tmpName, bytes);
          await writeFileBytes(savesDir, metaName, metaBytes);
          return { ok: true, slotId, meta };
        } catch (retryErr) {
          await removeFileIfExists(savesDir, tmpName).catch(() => {});
          if (isQuotaExceededError(retryErr)) {
            return {
              ok: false,
              slotId,
              errorCode: 'QuotaExceededError',
              error: retryErr?.message || 'Storage quota exceeded. Delete older saves or replays to free space.',
            };
          }
          throw retryErr;
        }
      }
      return {
        ok: false,
        slotId,
        errorCode: 'QuotaExceededError',
        error: err?.message || 'Storage quota exceeded. Delete older saves or replays to free space.',
      };
    }
    throw err;
  }
}

async function handleLoadSlot(slotIdRaw) {
  const slotId = sanitizeSlotId(slotIdRaw);
  const savesDir = await getSubDir(SAVES_DIR);
  const bytes = await readFileBytes(savesDir, `${slotId}.json.gz`);
  if (!bytes) {
    return { ok: true, slotId, data: null };
  }
  const json = await gunzipToString(bytes);
  const data = JSON.parse(json);
  return { ok: true, slotId, data };
}

async function handleHasSlot(slotIdRaw) {
  const slotId = sanitizeSlotId(slotIdRaw);
  const savesDir = await getSubDir(SAVES_DIR);
  try {
    await savesDir.getFileHandle(`${slotId}.json.gz`, { create: false });
    const metaRaw = await readFileBytes(savesDir, `${slotId}.meta.json`);
    const meta = metaRaw ? JSON.parse(new TextDecoder().decode(metaRaw)) : { slotId, occupied: true };
    return { ok: true, slotId, exists: true, meta };
  } catch (err) {
    if (err?.name === 'NotFoundError') {
      return { ok: true, slotId, exists: false, meta: null };
    }
    throw err;
  }
}

async function handleListSlots(includeEmpty = false) {
  const savesDir = await getSubDir(SAVES_DIR);
  const foundMap = new Map();

  for await (const [name] of savesDir.entries()) {
    if (!name.endsWith('.json.gz')) continue;
    const slotId = name.slice(0, -'.json.gz'.length);
    let meta = null;
    const metaBytes = await readFileBytes(savesDir, `${slotId}.meta.json`);
    if (metaBytes) {
      try {
        meta = JSON.parse(new TextDecoder().decode(metaBytes));
      } catch {
        meta = null;
      }
    }
    if (!meta) {
      const dataBytes = await readFileBytes(savesDir, name);
      if (dataBytes) {
        try {
          const parsed = JSON.parse(await gunzipToString(dataBytes));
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
  return { ok: true, slots: ordered };
}

async function handleDeleteSlot(slotIdRaw) {
  const slotId = sanitizeSlotId(slotIdRaw);
  const savesDir = await getSubDir(SAVES_DIR);
  await removeFileIfExists(savesDir, `${slotId}.json.gz`);
  await removeFileIfExists(savesDir, `${slotId}.meta.json`);
  await removeFileIfExists(savesDir, `${slotId}.tmp.gz`);
  return { ok: true, slotId };
}

async function handleSaveReplay(replayIdRaw, bytesOrBuffer, metaInput = null) {
  const replayId = sanitizeSlotId(replayIdRaw);
  const replaysDir = await getSubDir(REPLAYS_DIR);
  const rawBytes = bytesOrBuffer instanceof Uint8Array ? bytesOrBuffer : new Uint8Array(bytesOrBuffer);
  const gz = isGzipBytes(rawBytes) ? { bytes: rawBytes, compressed: true } : await gzipBytes(rawBytes);
  const meta = {
    replayId,
    savedAt: Number.isFinite(metaInput?.savedAt) ? metaInput.savedAt : Date.now(),
    byteLength: gz.bytes.byteLength,
    ...(metaInput && typeof metaInput === 'object' ? metaInput : {}),
  };
  const metaBytes = new TextEncoder().encode(JSON.stringify(meta));
  const finalName = `${replayId}.malfreplay`;
  const tmpName = `${replayId}.tmp.gz`;

  try {
    await writeFileAtomic(replaysDir, finalName, tmpName, gz.bytes);
    await writeFileBytes(replaysDir, `${replayId}.meta.json`, metaBytes);
    return { ok: true, replayId, meta };
  } catch (err) {
    await removeFileIfExists(replaysDir, tmpName).catch(() => {});
    if (isQuotaExceededError(err)) {
      return {
        ok: false,
        replayId,
        errorCode: 'QuotaExceededError',
        error: err?.message || 'Storage quota exceeded while saving replay.',
      };
    }
    throw err;
  }
}

async function handleLoadReplay(replayIdRaw) {
  const replayId = sanitizeSlotId(replayIdRaw);
  const replaysDir = await getSubDir(REPLAYS_DIR);
  const bytes = await readFileBytes(replaysDir, `${replayId}.malfreplay`);
  return { ok: true, replayId, bytes };
}

async function handleListReplays() {
  const replaysDir = await getSubDir(REPLAYS_DIR);
  const list = [];
  for await (const [name] of replaysDir.entries()) {
    if (!name.endsWith('.malfreplay')) continue;
    const replayId = name.slice(0, -'.malfreplay'.length);
    const metaBytes = await readFileBytes(replaysDir, `${replayId}.meta.json`);
    let meta = { replayId, savedAt: 0, byteLength: 0 };
    if (metaBytes) {
      try {
        meta = { ...meta, ...JSON.parse(new TextDecoder().decode(metaBytes)) };
      } catch {
        // Ignore malformed metadata
      }
    }
    list.push(meta);
  }
  list.sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));
  return { ok: true, replays: list };
}

async function handleDeleteReplay(replayIdRaw) {
  const replayId = sanitizeSlotId(replayIdRaw);
  const replaysDir = await getSubDir(REPLAYS_DIR);
  await removeFileIfExists(replaysDir, `${replayId}.malfreplay`);
  await removeFileIfExists(replaysDir, `${replayId}.meta.json`);
  await removeFileIfExists(replaysDir, `${replayId}.tmp.gz`);
  return { ok: true, replayId };
}

async function dispatchWorkerMessage(msg) {
  const action = msg?.action;
  switch (action) {
    case 'init':
    case 'ping': {
      const hasOpfs = Boolean(typeof navigator !== 'undefined' && navigator.storage?.getDirectory);
      if (!hasOpfs) {
        return { ok: false, errorCode: 'UnsupportedError', error: 'OPFS unavailable in worker' };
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
      return handleSaveSlot(msg.slotId, msg.payload);
    case 'loadSlot':
      return handleLoadSlot(msg.slotId);
    case 'hasSlot':
      return handleHasSlot(msg.slotId);
    case 'listSlots':
      return handleListSlots(Boolean(msg.includeEmpty));
    case 'deleteSlot':
      return handleDeleteSlot(msg.slotId);
    case 'saveReplay':
      return handleSaveReplay(msg.replayId, msg.bytes, msg.meta);
    case 'loadReplay':
      return handleLoadReplay(msg.replayId);
    case 'listReplays':
      return handleListReplays();
    case 'deleteReplay':
      return handleDeleteReplay(msg.replayId);
    default:
      return { ok: false, error: `Unknown storageWorker action: ${String(action)}` };
  }
}

const isWorkerScope =
  typeof self !== 'undefined' &&
  typeof self.addEventListener === 'function' &&
  typeof self.document === 'undefined' &&
  typeof self.postMessage === 'function';

if (isWorkerScope) {
  self.addEventListener('message', async (event) => {
    const msg = event?.data || {};
    const id = msg.id;
    try {
      const res = await dispatchWorkerMessage(msg);
      self.postMessage({ id, ...res });
    } catch (err) {
      self.postMessage({
        id,
        ok: false,
        errorCode: isQuotaExceededError(err) ? 'QuotaExceededError' : err?.name || 'StorageError',
        error: err?.message || String(err || 'Storage worker error'),
      });
    }
  });
}
