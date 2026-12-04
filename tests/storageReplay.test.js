import { test } from 'vitest';
import assert from 'node:assert/strict';
import { SIM_DT } from '../src/game/config.js';
import { MAPGEN_VERSION, generateMap } from '../src/game/mapGen.js';
import { Simulation } from '../src/game/simulation.js';
import { VersionMismatchError, versionRefusalMessage } from '../src/game/versionRefusal.js';
import fs from 'node:fs';
import path from 'node:path';
import { StorageManager, SAVE_SLOT_IDS, LEGACY_AUTOSAVE_KEY } from '../src/game/storageManager.js';
import {
  isGzipSupported,
  isGzipBytes,
  gzipBytes,
  gunzipBytes,
  gzipString,
  gunzipToString,
  selectReplaysToPrune,
  sanitizeSlotName,
} from '../src/game/storageWorker.js';
import {
  ReplayManager,
  PlaybackController,
  REPLAY_FORMAT,
  REPLAY_VERSION,
  REPLAY_TICK_RATE,
  REPLAY_SIM_DT,
  VALID_PLAYBACK_SPEEDS,
} from '../src/game/replayManager.js';

function createMockLocalStorage({ quotaAtByteLimit = Infinity } = {}) {
  const store = new Map();
  let totalBytes = 0;
  let currentLimit = quotaAtByteLimit;

  return {
    get length() {
      return store.size;
    },
    _setQuotaLimit(limit) {
      currentLimit = limit;
    },
    _getTotalBytes() {
      return totalBytes;
    },
    key(index) {
      return Array.from(store.keys())[index] ?? null;
    },
    getItem(key) {
      return store.has(key) ? store.get(key) : null;
    },
    setItem(key, value) {
      const strVal = String(value);
      const prevLen = store.has(key) ? store.get(key).length : 0;
      const nextTotal = totalBytes - prevLen + strVal.length;
      if (nextTotal > currentLimit) {
        const err = new Error('Storage quota exceeded');
        err.name = 'QuotaExceededError';
        err.code = 22;
        throw err;
      }
      totalBytes = nextTotal;
      store.set(key, strVal);
    },
    removeItem(key) {
      if (store.has(key)) {
        totalBytes -= store.get(key).length;
        store.delete(key);
      }
    },
    clear() {
      store.clear();
      totalBytes = 0;
    },
    _dump() {
      return new Map(store);
    },
  };
}

function makeSampleSave(label = 'slot', tick = 120) {
  return {
    v: 1,
    savedAt: 1733245000000 + tick,
    sim: { v: 1, tick, units: [{ id: 1, type: 'tank', hp: 200 }], buildings: [] },
    matchConfig: { mapId: 'rustbasin', seed: 4242, playerFaction: 'ironbloom' },
    summary: { mapId: 'rustbasin', faction: 'ironbloom', tick, label },
  };
}

test('Gzip helpers perform lossless compression and round-trip binary & UTF-8 payloads', async () => {
  assert.equal(isGzipSupported(), true, 'Node runtime must provide CompressionStream/DecompressionStream');

  const rawText = JSON.stringify({
    title: 'POSTFLESH // MALFUTURE',
    units: Array.from({ length: 120 }, (_, i) => ({ id: i, x: i * 1.5, z: i * 2.25, faction: 'aurelia' })),
  });

  const { bytes, compressed, uncompressedBytes } = await gzipString(rawText);
  assert.equal(compressed, true);
  assert.equal(isGzipBytes(bytes), true, 'Compressed buffer must start with 0x1f 0x8b gzip header');
  assert.ok(bytes.byteLength < uncompressedBytes, 'Gzip must shrink repetitive JSON payloads');

  const restored = await gunzipToString(bytes);
  assert.equal(restored, rawText);

  const bin = new Uint8Array([1, 2, 3, 4, 250, 251, 252, 253, 254, 255]);
  const gzBin = await gzipBytes(bin);
  assert.equal(gzBin.compressed, true);
  assert.deepEqual(await gunzipBytes(gzBin.bytes), bin);

  // Uncompressed pass-through safety
  assert.deepEqual(await gunzipBytes(bin), bin);
});

test('StorageManager migrates legacy malfuture_autosave_v1, cleans old key, and handles multi-slot CRUD', async () => {
  const mockLs = createMockLocalStorage();
  const legacyPayload = makeSampleSave('legacy-autosave', 300);
  mockLs.setItem(LEGACY_AUTOSAVE_KEY, JSON.stringify(legacyPayload));

  const manager = new StorageManager({
    useWorker: false,
    indexedDB: null,
    localStorage: mockLs,
  });

  const backend = await manager.init();
  assert.equal(backend.backend, 'localstorage');
  assert.equal(mockLs.getItem(LEGACY_AUTOSAVE_KEY), null, 'Legacy key must be removed after migration');
  assert.equal(await manager.hasAutosave(), true);

  const loadedAutosave = await manager.loadAutosave();
  assert.deepEqual(loadedAutosave, legacyPayload);

  // Multi-slot save/load/list/delete across slot-1..slot-5
  assert.deepEqual(SAVE_SLOT_IDS, ['autosave', 'slot-1', 'slot-2', 'slot-3', 'slot-4', 'slot-5']);

  const s1 = makeSampleSave('alpha', 500);
  const s3 = makeSampleSave('charlie', 900);
  const res1 = await manager.saveSlot('slot-1', s1);
  const res3 = await manager.saveSlot('slot-3', s3);
  assert.equal(res1.ok, true);
  assert.equal(res1.meta.compressed, true);
  assert.equal(res3.ok, true);

  assert.equal(await manager.hasSlot('slot-1'), true);
  assert.equal(await manager.hasSlot('slot-2'), false);
  assert.deepEqual(await manager.loadSlot('slot-1'), s1);
  assert.deepEqual(await manager.loadSlot('slot-3'), s3);

  const allSlots = await manager.listSlots({ includeEmpty: true });
  assert.equal(allSlots.length, 6);
  const occupiedSlots = await manager.listSlots({ includeEmpty: false });
  assert.deepEqual(
    occupiedSlots.map((s) => s.slotId),
    ['autosave', 'slot-1', 'slot-3']
  );
  assert.equal(occupiedSlots[1].summary?.label, 'alpha');

  // Delete slot-1 and confirm removal
  await manager.deleteSlot('slot-1');
  assert.equal(await manager.hasSlot('slot-1'), false);
  assert.equal(await manager.loadSlot('slot-1'), null);

  // Replay storage CRUD
  const replayBytes = new Uint8Array([0x1f, 0x8b, 8, 0, 1, 2, 3, 4]);
  const saveRep = await manager.saveReplay('match-01', replayBytes, { mapId: 'rustbasin', totalTicks: 200 });
  assert.equal(saveRep.ok, true);
  assert.deepEqual(await manager.loadReplay('match-01'), replayBytes);
  const replays = await manager.listReplays();
  assert.equal(replays.length, 1);
  assert.equal(replays[0].replayId, 'match-01');
  await manager.deleteReplay('match-01');
  assert.equal(await manager.loadReplay('match-01'), null);

  await manager.destroy();
});

test('StorageManager handles invalid legacy payloads and QuotaExceededError cleanly without throwing', async () => {
  // Invalid legacy payload stays untouched and does not crash
  const badLs = createMockLocalStorage();
  badLs.setItem(LEGACY_AUTOSAVE_KEY, '{"v":999,"broken":true}');
  const m1 = new StorageManager({ useWorker: false, indexedDB: null, localStorage: badLs });
  await m1.init();
  assert.equal(await m1.hasAutosave(), false);
  await m1.destroy();

  // QuotaExceededError returns structured errorCode instead of throwing
  const tightLs = createMockLocalStorage({ quotaAtByteLimit: 120 });
  const m2 = new StorageManager({ useWorker: false, indexedDB: null, localStorage: tightLs });
  await m2.init();

  const hugeSave = {
    ...makeSampleSave('huge', 1000),
    noise: Array.from({ length: 500 }, (_, i) => `sector-${i}-${(i * 7919) % 1000}`),
  };
  const errRes = await m2.saveSlot('slot-2', hugeSave);
  assert.equal(errRes.ok, false);
  assert.equal(errRes.errorCode, 'QuotaExceededError');
  assert.equal(typeof errRes.error, 'string');
  await m2.destroy();
});

test('StorageManager prunes oldest auto-* and replay-* entries on QuotaExceededError and persists custom Save Slot names', async () => {
  // 1. selectReplaysToPrune prioritizes auto-* before replay-* and oldest savedAt first, honoring excludeReplayId
  const prunedOrder = selectReplaysToPrune(
    [
      { replayId: 'replay-2', savedAt: 200 },
      { replayId: 'replay-1', savedAt: 100 },
      { replayId: 'auto-2', savedAt: 500 },
      { replayId: 'auto-1', savedAt: 50 },
      { replayId: 'match-custom', savedAt: 10 },
    ],
    'replay-2',
    3
  );
  assert.deepEqual(prunedOrder, ['auto-1', 'auto-2', 'replay-1']);

  // 2. End-to-end QuotaExceededError recovery in StorageManager prunes old replays and completes save
  const ls = createMockLocalStorage();
  const manager = new StorageManager({ useWorker: false, indexedDB: null, localStorage: ls });
  await manager.init();

  const replayPayload = new Uint8Array(Array.from({ length: 180 }, (_, i) => (i * 17) & 0xff));
  assert.equal((await manager.saveReplay('auto-old', replayPayload, { savedAt: 1000 })).ok, true);
  assert.equal((await manager.saveReplay('replay-oldest', replayPayload, { savedAt: 2000 })).ok, true);
  assert.equal((await manager.saveReplay('replay-newer', replayPayload, { savedAt: 3000 })).ok, true);

  const bytesBeforeLimit = ls._getTotalBytes();
  // Allow enough room for the new save once auto-old + replay-oldest are pruned, but fail before pruning
  ls._setQuotaLimit(bytesBeforeLimit + 120);

  const namedSave = makeSampleSave('fortress', 420);
  const saveRes = await manager.saveSlot('slot-4', namedSave, { name: '  Iron Citadel Push  ' });
  assert.equal(saveRes.ok, true, 'saveSlot must recover from QuotaExceededError after pruning old replays');
  assert.equal(saveRes.meta?.name, 'Iron Citadel Push');

  const remainingReplays = await manager.listReplays();
  assert.equal(
    remainingReplays.some((r) => r.replayId === 'auto-old'),
    false,
    'auto-old replay must be pruned'
  );

  // Verify custom slot name persistence and 64-char trimming via sanitizeSlotName + listSlots
  const longRaw = `   ${'X'.repeat(80)}   `;
  assert.equal(sanitizeSlotName(longRaw), 'X'.repeat(64));
  const saveLong = await manager.saveSlot('slot-5', makeSampleSave('long', 600), { name: longRaw });
  assert.equal(saveLong.ok, true);

  const slots = await manager.listSlots({ includeEmpty: false });
  const slot4Meta = slots.find((s) => s.slotId === 'slot-4');
  const slot5Meta = slots.find((s) => s.slotId === 'slot-5');
  assert.equal(slot4Meta?.name, 'Iron Citadel Push');
  assert.equal(slot5Meta?.name, 'X'.repeat(64));

  await manager.destroy();
});

test('20 Hz .malfreplay recording, gzipped export/import, and 1x/2x/4x PlaybackController parity against Simulation', async () => {
  assert.equal(REPLAY_FORMAT, 'malfreplay');
  assert.equal(REPLAY_VERSION, 1);
  assert.equal(REPLAY_TICK_RATE, 20);
  assert.equal(REPLAY_SIM_DT, SIM_DT);
  assert.deepEqual(VALID_PLAYBACK_SPEEDS, [1, 2, 4]);

  const matchOpts = {
    mapId: 'rustbasin',
    seed: 7711,
    difficulty: 'normal',
    enableAI: false,
    playerFaction: 'ironbloom',
  };

  const simLive = new Simulation(matchOpts);
  const recorder = new ReplayManager();
  recorder.startRecording({
    mapId: matchOpts.mapId,
    seed: matchOpts.seed,
    localTeam: 0,
    teams: simLive.teams.map((t) => ({ id: t.id, faction: t.faction, allianceTeam: t.allianceTeam })),
  });
  assert.equal(recorder.isRecording(), true);

  const yard = simLive.buildings.find((b) => b.team === 0 && b.type === 'yard');
  assert.ok(yard, 'Expected player yard');

  // Schedule deterministic commands across 160 ticks (8.0s at 20 Hz)
  const scheduled = new Map([
    [5, [{ team: 0, cmd: 'placeBuilding', payload: { type: 'power', tx: yard.tx - 4, tz: yard.tz - 1 } }]],
    [25, [{ team: 0, cmd: 'trainUnit', payload: { type: 'droid', category: 'droid' } }]],
    [
      40,
      [
        {
          team: 0,
          cmd: 'move',
          payload: {
            unitIds: simLive.units.filter((u) => u.team === 0 && u.type !== 'harvester').map((u) => u.id),
            x: yard.x + 12,
            z: yard.z + 8,
            attackMove: false,
          },
        },
      ],
    ],
  ]);

  const totalTicks = 160;
  for (let tick = 0; tick < totalTicks; tick++) {
    const cmds = scheduled.get(tick);
    if (cmds) {
      for (const entry of cmds) {
        simLive.executeNetCommand(entry.team, entry.cmd, entry.payload);
        recorder.recordCommand(tick, entry.team, entry.cmd, entry.payload);
      }
    }
    simLive.step(SIM_DT);
    recorder.advanceTick(tick + 1);
  }

  const rawReplay = recorder.stopRecording(totalTicks);
  assert.equal(recorder.isRecording(), false);
  assert.equal(recorder.getCommandCount(), 3);
  assert.equal(rawReplay.totalTicks, totalTicks);

  // Gzip export -> Blob/Uint8Array/ArrayBuffer round-trip import
  const gzBytes = await recorder.exportReplayBytes(rawReplay);
  assert.equal(isGzipBytes(gzBytes), true, 'Exported .malfreplay must be gzipped');

  const gzBlob = await recorder.exportReplayBlob(rawReplay);
  const fromBytes = await recorder.importReplayData(gzBytes);
  const fromArrayBuf = await recorder.importReplayData(
    gzBytes.buffer.slice(gzBytes.byteOffset, gzBytes.byteOffset + gzBytes.byteLength)
  );
  const fromBlob = await recorder.importReplayData(gzBlob);
  assert.deepEqual(fromBytes.commands, rawReplay.commands);
  assert.deepEqual(fromArrayBuf.totalTicks, totalTicks);
  assert.deepEqual(fromBlob.header.seed, matchOpts.seed);

  // Verify exact deterministic state parity at 1x, 2x, and 4x playback speeds
  for (const speed of VALID_PLAYBACK_SPEEDS) {
    const simReplay = new Simulation(matchOpts);
    const player = new PlaybackController(fromBytes, { sim: simReplay, speed });
    assert.equal(player.getSpeed(), speed);
    assert.equal(player.play(), true);

    let safety = 0;
    while (!player.getState().ended && safety < 500) {
      player.update(SIM_DT, simReplay);
      safety++;
    }

    const st = player.getState();
    assert.equal(st.ended, true, `Playback at ${speed}x must reach end`);
    assert.equal(st.currentTick, totalTicks);
    assert.equal(st.progress, 1);

    assert.equal(simReplay.tick, simLive.tick, `${speed}x tick parity`);
    assert.equal(simReplay.teams[0].credits, simLive.teams[0].credits, `${speed}x credits parity`);
    assert.equal(simReplay.buildings.length, simLive.buildings.length, `${speed}x building count parity`);
    assert.equal(simReplay.units.length, simLive.units.length, `${speed}x unit count parity`);

    for (let i = 0; i < simLive.units.length; i++) {
      assert.equal(simReplay.units[i].id, simLive.units[i].id);
      assert.equal(simReplay.units[i].x, simLive.units[i].x, `${speed}x unit[${i}].x parity`);
      assert.equal(simReplay.units[i].z, simLive.units[i].z, `${speed}x unit[${i}].z parity`);
      assert.equal(simReplay.units[i].hp, simLive.units[i].hp, `${speed}x unit[${i}].hp parity`);
    }
  }
});

test('MAPGEN_VERSION is stamped on maps/replays and mismatched or unversioned replays are refused with a plain message', async () => {
  const map = generateMap('rustbasin', 1337);
  assert.equal(map.mapgenVersion, MAPGEN_VERSION);

  const recorder = new ReplayManager();
  recorder.startRecording({ mapId: 'rustbasin', seed: 1337, localTeam: 0 });
  const replay = recorder.stopRecording(10);
  assert.equal(replay.mapgenVersion, MAPGEN_VERSION);
  assert.equal(replay.header.mapgenVersion, MAPGEN_VERSION);

  const unversioned = JSON.parse(JSON.stringify(replay));
  delete unversioned.mapgenVersion;
  delete unversioned.header.mapgenVersion;
  await assert.rejects(
    () => recorder.importReplayData(JSON.stringify(unversioned)),
    (err) => {
      assert.equal(
        err.message,
        'This replay was recorded on an older version of the game and can no longer be played.'
      );
      assert.equal(err.got, undefined, 'version numbers stay on the error for the console');
      assert.equal(err.expected, MAPGEN_VERSION);
      return true;
    },
    'Unversioned replay must be refused with a plain message'
  );
  assert.throws(
    () => new PlaybackController(unversioned),
    /This replay was recorded on an older version of the game/,
    'PlaybackController must refuse unversioned replay with a plain message'
  );

  const olderVersion = JSON.parse(JSON.stringify(replay));
  olderVersion.mapgenVersion = MAPGEN_VERSION - 1;
  olderVersion.header.mapgenVersion = MAPGEN_VERSION - 1;
  await assert.rejects(
    () => recorder.importReplayData(JSON.stringify(olderVersion)),
    /This replay was recorded on an older version of the game and can no longer be played\./,
    'Mismatched replay version must be refused with a plain message'
  );
});

test('Version refusals share one plain wording, and an incompatible autosave is announced once', () => {
  assert.equal(
    versionRefusalMessage('autosave', 1, 2),
    'Your saved match was made on an older version of the game and could not be resumed.'
  );
  assert.equal(
    versionRefusalMessage('lobbyHost'),
    'The host is running a different version of the game. Reload to update.'
  );
  const err = new VersionMismatchError('save', 1, 2);
  assert.doesNotMatch(err.message, /\d/, 'The player message carries no version numbers');
  assert.match(err.detail, /map generator version 1, expected 2/, 'The console detail keeps the numbers');

  // main.ts drops an incompatible autosave and shows the notice once, after the boot banner is set.
  const mainSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/main.ts'), 'utf8');
  assert.match(mainSrc, /if \(!pendingAutosaveRefusal \|\| autosaveRefusalShown\) return;/);
  assert.match(mainSrc, /dialogs\.setAutosaveInfo\?\.\(bootAutosave\);\s*notifyAutosaveRefused\(\);/);
  assert.match(mainSrc, /dialogsRef\?\.setAutosaveNotice\?\.\(message\);/);
});
