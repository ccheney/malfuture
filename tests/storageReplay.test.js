import { test } from 'vitest';
import assert from 'node:assert/strict';
import { MAP_CATALOG, SIM_DT } from '../src/game/config.js';
import { MAPGEN_VERSION, generateMap, resolveMapSeed } from '../src/game/mapGen.js';
import { TILE_SIZE } from '../src/engine/math.js';
import { FOG_EXPLORED, FOG_VISIBLE } from '../src/game/fogOfWar.js';
import { getRememberedTechLandmark } from '../src/game/fogMemory.js';
import { describeMapObject } from '../src/game/mapObjects.js';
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
  computeSimCheckpointHash,
  REPLAY_FORMAT,
  REPLAY_VERSION,
  REPLAY_SIM_VERSION,
  REPLAY_TICK_RATE,
  REPLAY_SIM_DT,
  VALID_PLAYBACK_SPEEDS,
  environmentTogglesLocked,
  replaySimVersionDiffers,
  resolveMatchWinner,
  collectRelicEvents,
  validateAndNormalizeReplay,
  MAX_REPLAY_COMMANDS,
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

test('20 Hz .malfreplay v2 recording, gzipped export/import, and 0.5x–8x PlaybackController parity against Simulation', async () => {
  assert.equal(REPLAY_FORMAT, 'malfreplay');
  assert.equal(REPLAY_VERSION, 2);
  assert.equal(REPLAY_TICK_RATE, 20);
  assert.equal(REPLAY_SIM_DT, SIM_DT);
  assert.deepEqual(VALID_PLAYBACK_SPEEDS, [0.5, 1, 2, 4, 8]);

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

test('Phase 2b (#63): serializeState/restoreState and ReplayManager preserve substation, watch_post, fortified_ruin, sealed cryo leaks, crossing kinds, collapsed tunnels, worldGraph state, and sceneRules', async () => {
  // 1. Save/restore round-trip on orbital_graveyard (has substation, watch_post, fortified_ruin, cryoLeaks, causeway, tunnels)
  const simA = new Simulation({ mapId: 'orbital_graveyard', seed: 1337, enableAI: false });
  const subs = simA.worldMechanics.techLandmarks.filter((l) => l.type === 'substation');
  const wps = simA.worldMechanics.techLandmarks.filter((l) => l.type === 'watch_post');
  const ruins = simA.worldMechanics.garrisons.filter((g) => g.type === 'fortified_ruin');
  const tunnels = simA.worldMechanics.collapsibleChokes.filter((c) => c.kind === 'tunnel');
  // Since the Phase 1 span rule, the short spans here are built as bridges; causeway kind parity is
  // checked on shattered_causeway in the net snapshot test. Any span works for the round trip.
  const causeways = simA.worldMechanics.bridges.filter((b) => b.kind === 'causeway' || b.kind === 'bridge');
  assert.ok(subs.length >= 2, 'Expected multiple substations with unique IDs');
  assert.ok(wps.length >= 2, 'Expected multiple watch_posts with unique IDs');
  assert.ok(ruins.length >= 1, 'Expected fortified_ruin garrison');
  assert.ok(tunnels.length >= 1, 'Expected tunnel choke');
  assert.ok(causeways.length >= 1, 'Expected a bridge or causeway span');
  assert.equal(new Set(subs.map((s) => s.id)).size, subs.length, 'Substation IDs must be unique');
  assert.equal(new Set(wps.map((w) => w.id)).size, wps.length, 'Watch Post IDs must be unique');

  // Inject a viaduct crossing into both map/worldMechanics to cover viaduct kind too
  const viaductLink = simA.map.worldGraph.links.find((l) => l.cls === 'highway' && l.state === 'intact');
  assert.ok(viaductLink, 'Expected highway link in worldGraph');
  const vTile = viaductLink.path[Math.floor(viaductLink.path.length / 2)] || [72, 72];
  viaductLink.crossings.push({
    kind: 'viaduct',
    a: [vTile[0], vTile[1]],
    b: [vTile[0] + 2, vTile[1]],
    bridgeId: 'viaduct_test',
  });
  const vIdx = vTile[1] * 144 + vTile[0];
  simA.worldMechanics.bridges.push({
    id: 'viaduct_test',
    kind: 'viaduct',
    tx: vTile[0],
    tz: vTile[1],
    length: 4,
    axis: 'x',
    yaw: Math.PI * 0.5,
    x: (vTile[0] + 0.5) * 2,
    y: 0.3,
    z: (vTile[1] + 0.5) * 2,
    kioskTx: vTile[0],
    kioskTz: vTile[1],
    kioskX: (vTile[0] + 0.5) * 2,
    kioskZ: (vTile[1] + 0.5) * 2,
    state: 'intact',
    hp: 800,
    maxHp: 800,
    holoTeam: -1,
    tiles: [{ tx: vTile[0], tz: vTile[1], idx: vIdx, prevWalk: 1 }],
  });

  // Capture substation_0 & watch_post_0 for team 0, partial capture on substation_1 for team 1
  const engSub = simA.spawnUnit(0, 'engineer', subs[0].x, subs[0].z);
  assert.ok(simA.worldMechanics.captureLandmark(engSub, subs[0].id));
  subs[1].captureTeam = 1;
  subs[1].captureProgress = 0.65;
  const engWp = simA.spawnUnit(0, 'engineer', wps[0].x, wps[0].z);
  assert.ok(simA.worldMechanics.captureLandmark(engWp, wps[0].id));
  // Remove engWp so watch_post_0 radar vision is the sole vision source at wps[0]
  simA.units = simA.units.filter((u) => u.id !== engWp.id);

  // Garrison 2 infantry into fortified_ruin and damage it
  const ruin = ruins[0];
  const d1 = simA.spawnUnit(0, 'droid', ruin.x, ruin.z);
  const r1 = simA.spawnUnit(0, 'rocket', ruin.x, ruin.z);
  assert.equal(simA.worldMechanics.enterGarrison(d1, ruin.id), true);
  assert.equal(simA.worldMechanics.enterGarrison(r1, ruin.id), true);
  simA.worldMechanics.damageGarrison(ruin.id, 150);

  // Seal cryo_leak_0 via engineer contact; leave cryo_leak_1 unsealed
  const leak0 = simA.hazards.cryoLeaks[0];
  const leak1 = simA.hazards.cryoLeaks[1];
  assert.ok(leak0 && leak1);
  const engLeak = simA.spawnUnit(0, 'engineer', leak0.pumpX, leak0.pumpZ);
  assert.ok(simA.hazards.sealCryoLeak(engLeak, leak0.id));

  // Destroy causeway & viaduct; collapse tunnel choke
  const causeway = causeways[0];
  assert.equal(simA.worldMechanics.destroyBridge(causeway.id), true);
  assert.equal(simA.worldMechanics.destroyBridge('viaduct_test'), true);
  const tunnel = tunnels[0];
  assert.equal(simA.worldMechanics.collapseChoke(tunnel.id), true);

  const saved = simA.serializeState();
  const simB = new Simulation({ mapId: 'orbital_graveyard', seed: 1337, enableAI: false });
  simB.worldMechanics.bridges.push({
    ...simA.worldMechanics.bridges.find((b) => b.id === 'viaduct_test'),
    state: 'intact',
    hp: 800,
    tiles: [{ tx: vTile[0], tz: vTile[1], idx: vIdx, prevWalk: 1 }],
  });
  assert.equal(simB.restoreState(saved), true);

  // Verify substation & watch_post
  const sub0B = simB.worldMechanics.techLandmarks.find((l) => l.id === subs[0].id);
  const sub1B = simB.worldMechanics.techLandmarks.find((l) => l.id === subs[1].id);
  const wp0B = simB.worldMechanics.techLandmarks.find((l) => l.id === wps[0].id);
  assert.equal(sub0B?.owner, 0);
  assert.equal(sub1B?.captureTeam, 1);
  assert.equal(sub1B?.captureProgress, 0.65);
  assert.equal(simB.worldMechanics.getTeamPowerBonus(0), 60);
  assert.equal(wp0B?.owner, 0);
  assert.equal(
    simB.fog.isWorldVisible(wp0B.x, wp0B.z),
    true,
    'Restored watch_post must reveal radar vision immediately'
  );

  // Verify fortified_ruin
  const ruinB = simB.worldMechanics.garrisons.find((g) => g.id === ruin.id);
  assert.equal(ruinB?.owner, 0);
  assert.equal(ruinB?.maxOccupants, 3);
  assert.equal(ruinB?.occupants.length, 2);
  assert.equal(ruinB?.hp, ruin.hp);
  assert.equal(simB.worldMechanics.ejectGarrison(0, ruin.id).length, 2);

  // Verify sealed vs unsealed cryo leaks
  const leak0B = simB.hazards.cryoLeaks.find((c) => c.id === leak0.id);
  const leak1B = simB.hazards.cryoLeaks.find((c) => c.id === leak1.id);
  assert.equal(leak0B?.sealed, true);
  assert.equal(leak1B?.sealed, false);
  const tankAtSealed = simB.spawnUnit(0, 'tank', leak0B.x, leak0B.z);
  assert.equal(simB.hazards.getTerrainSpeedMult(tankAtSealed), 1.0);
  assert.equal(simB.hazards.triggerFlashBoil(leak0B.x, leak0B.z, 2.0), 0);

  // Verify crossing kinds, collapsed tunnel, walkability & worldGraph link states
  const causewayB = simB.worldMechanics.bridges.find((b) => b.id === causeway.id);
  const viaductB = simB.worldMechanics.bridges.find((b) => b.id === 'viaduct_test');
  const tunnelB = simB.worldMechanics.collapsibleChokes.find((c) => c.id === tunnel.id);
  assert.equal(causewayB?.kind, causeway.kind);
  assert.equal(causewayB?.state, 'destroyed');
  assert.equal(viaductB?.kind, 'viaduct');
  assert.equal(viaductB?.state, 'destroyed');
  assert.equal(tunnelB?.kind, 'tunnel');
  assert.equal(tunnelB?.state, 'collapsed');
  assert.equal(
    simB.map.walkGrid[tunnelB.tiles[0].idx],
    0,
    'Collapsed tunnel must remain non-walkable after restoreState'
  );
  const matchingTunnelLinks = simB.map.worldGraph.links.filter((l) =>
    l.crossings.some(
      (cr) =>
        cr.kind === 'tunnel' &&
        Math.hypot((cr.a[0] + cr.b[0]) * 0.5 - tunnelB.tx, (cr.a[1] + cr.b[1]) * 0.5 - tunnelB.tz) <= 10
    )
  );
  if (matchingTunnelLinks.length > 0) {
    assert.ok(
      matchingTunnelLinks.every((l) => l.state === 'severed'),
      'Restored collapsed tunnel link must be severed'
    );
  }
  const matchingCausewayLinks = simB.map.worldGraph.links.filter((l) =>
    l.crossings.some((cr) => cr.bridgeId === causeway.id)
  );
  if (matchingCausewayLinks.length > 0) {
    assert.ok(
      matchingCausewayLinks.every((l) => l.state === 'severed'),
      'Restored destroyed causeway link must be severed'
    );
  }

  // Verify sceneRules: false round-trip via save/restore and .malfreplay PlaybackController
  const simOff = new Simulation({
    mapId: 'orbital_graveyard',
    seed: 1337,
    enableAI: false,
    mutators: { sceneRules: false },
  });
  const savedOff = simOff.serializeState();
  const simOffRestored = new Simulation({ mapId: 'orbital_graveyard', seed: 1337, enableAI: false });
  assert.equal(simOffRestored.restoreState(savedOff), true);
  assert.equal(simOffRestored.mutators.sceneRules, false);

  const matchOptsReplay = {
    mapId: 'orbital_graveyard',
    seed: 1337,
    enableAI: false,
    mutators: { sceneRules: false },
  };
  const simLiveRep = new Simulation(matchOptsReplay);
  const subRep = simLiveRep.worldMechanics.techLandmarks.find((l) => l.type === 'substation');
  const engRep = simLiveRep.spawnUnit(0, 'engineer', subRep.x, subRep.z);
  const rec = new ReplayManager();
  rec.startRecording({
    mapId: matchOptsReplay.mapId,
    seed: matchOptsReplay.seed,
    localTeam: 0,
    mutators: matchOptsReplay.mutators,
  });
  simLiveRep.executeNetCommand(0, 'captureLandmark', { unitIds: [engRep.id], landmarkId: subRep.id });
  rec.recordCommand(0, 0, 'captureLandmark', { unitIds: [engRep.id], landmarkId: subRep.id });
  for (let t = 0; t < 10; t++) {
    simLiveRep.step(SIM_DT);
    rec.advanceTick(t + 1);
  }
  const repBytes = await rec.exportReplayBytes(rec.stopRecording(10));
  const importedRep = await rec.importReplayData(repBytes);
  assert.equal(importedRep.header.mutators?.sceneRules, false, 'Replay header must preserve sceneRules mutator');
  const simPlayRep = new Simulation({ ...matchOptsReplay, mutators: importedRep.header.mutators });
  simPlayRep.spawnUnit(0, 'engineer', subRep.x, subRep.z);
  const player = new PlaybackController(importedRep, { sim: simPlayRep, speed: 1 });
  player.stepTicks(10, simPlayRep);
  assert.equal(
    simPlayRep.worldMechanics.getTeamPowerBonus(0),
    0,
    'Substation stays inert during sceneRules=false replay'
  );
  assert.equal(simPlayRep.worldMechanics.getTeamPowerBonus(0), simLiveRep.worldMechanics.getTeamPowerBonus(0));
});

// #59: restore loads chokes before bridges and re-blocks every closed crossing last, so a save with
// every span destroyed and every choke and tunnel collapsed loads with the same walk grid, on every preset.
test('Phase 2b (#59): a save with every bridge destroyed and every choke collapsed restores the same walk grid on every preset', () => {
  for (const { id: mapId } of MAP_CATALOG.filter((m) => m.id !== 'procedural')) {
    const seed = resolveMapSeed(mapId);
    const simA = new Simulation({ mapId, seed, enableAI: false });
    const wm = simA.worldMechanics;
    for (const b of wm.bridges) wm.destroyBridge(b.id);
    for (const c of wm.collapsibleChokes) wm.collapseChoke(c.id);
    const walkA = new Uint8Array(simA.map.walkGrid);
    const simB = new Simulation({ mapId, seed, enableAI: false });
    assert.equal(simB.restoreState(simA.serializeState()), true, `${mapId}: restore`);
    assert.deepEqual(new Uint8Array(simB.map.walkGrid), walkA, `${mapId}: restored walk grid matches the saved one`);
    assert.deepEqual(
      simB.map.worldGraph.links.map((l) => l.state),
      simA.map.worldGraph.links.map((l) => l.state),
      `${mapId}: restored link states match`
    );
  }
});

// #61: what a team last saw under fog is saved with the match. A landmark captured in sight, then
// lost out of sight, still shows its last-seen owner after a load.
test('Phase 2b (#61): fog memory survives save and load, and an object never seen shows its generated state', () => {
  const simA = new Simulation({ mapId: 'orbital_graveyard', seed: 1337, enableAI: false });
  const lm = simA.worldMechanics.techLandmarks.find((l) => l.type === 'substation');
  const other = simA.worldMechanics.techLandmarks.find((l) => l !== lm && l.type === 'watch_post');
  assert.ok(lm && other);
  const fog = simA.getTeamFog(0).grid;
  const size = Math.round(Math.sqrt(fog.length));
  const tileOf = (o) => Math.floor(o.z / TILE_SIZE) * size + Math.floor(o.x / TILE_SIZE);

  // Seen while team 1 holds it.
  fog.fill(FOG_EXPLORED);
  fog[tileOf(lm)] = FOG_VISIBLE;
  lm.owner = 1;
  assert.equal(getRememberedTechLandmark(simA, lm, 0).owner, 1);
  // Lost to team 0 out of sight: the memory keeps team 1.
  fog[tileOf(lm)] = FOG_EXPLORED;
  lm.owner = 0;
  assert.equal(getRememberedTechLandmark(simA, lm, 0).owner, 1, 'out of sight: last-seen owner');
  // Captured out of sight and never seen: the generated state (unowned), not the live owner.
  other.owner = 1;
  assert.equal(getRememberedTechLandmark(simA, other, 0).owner, -1, 'never seen: generated state');

  const simB = new Simulation({ mapId: 'orbital_graveyard', seed: 1337, enableAI: false });
  assert.equal(simB.restoreState(simA.serializeState()), true);
  const lmB = simB.worldMechanics.techLandmarks.find((l) => l.id === lm.id);
  const otherB = simB.worldMechanics.techLandmarks.find((l) => l.id === other.id);
  assert.equal(lmB.owner, 0, 'live owner restored');
  assert.notEqual(simB.getTeamFog(0).grid[tileOf(lmB)], FOG_VISIBLE, 'the landmark is out of sight after load');
  assert.equal(getRememberedTechLandmark(simB, lmB, 0).owner, 1, 'after load: last-seen owner');
  assert.equal(getRememberedTechLandmark(simB, otherB, 0).owner, -1, 'after load: never seen stays unowned');
  const card = describeMapObject(simB, { kind: 'tech_landmark', id: lmB.id }, 0);
  assert.match(card.subtitle, /LANDMARK · /, 'inspector shows the last-seen owner, not CLAIMABLE');
  assert.notEqual(card.subtitle, 'TECH LANDMARK · CLAIMABLE');
});

test('Issue #123 Phase 1: Replay v2 drops v1, threads 28-char callsigns, verifies checkpoints & seeks deterministically', async () => {
  const longCallsignA = 'Cmdr_LongCallsign_28Chars_01';
  const longCallsignB = 'Rival_LongCallsign_28Chars_2';
  assert.equal(longCallsignA.length, 28);
  assert.equal(longCallsignB.length, 28);

  const matchOpts = {
    mapId: 'rustbasin',
    seed: 9191,
    difficulty: 'normal',
    enableAI: false,
    dayNightEnabled: false,
    weatherEnabled: false,
    timeOfDay: 0.72,
    slots: [
      { faction: 'ironbloom', isHuman: true, name: `${longCallsignA}EXTRA`, allianceTeam: 1 },
      { faction: 'glassbone', isHuman: false, name: `${longCallsignB}EXTRA`, allianceTeam: 2 },
    ],
  };

  const simLive = new Simulation(matchOpts);
  assert.equal(simLive.teams[0].name, longCallsignA, 'Simulation must clamp and keep 28-char callsign');
  assert.equal(simLive.teams[1].name, longCallsignB);

  const restoredCheck = new Simulation({ mapId: 'rustbasin', seed: 9191, enableAI: false });
  assert.equal(restoredCheck.restoreState(simLive.serializeState()), true);
  assert.equal(restoredCheck.teams[0].name, longCallsignA, 'serializeState/restoreState must preserve 28-char name');
  assert.equal(restoredCheck.teams[1].name, longCallsignB);

  const recorder = new ReplayManager();
  recorder.startRecording({
    simVersion: REPLAY_SIM_VERSION,
    mapId: matchOpts.mapId,
    seed: matchOpts.seed,
    dayNightEnabled: false,
    weatherEnabled: false,
    timeOfDay: 0.72,
    localTeam: -1,
    teams: simLive.teams.map((t) => ({
      id: t.id,
      name: t.name,
      faction: t.faction,
      allianceTeam: t.allianceTeam,
      colorIndex: t.colorIndex,
      isHuman: Boolean(t.isHuman),
      difficulty: t.difficulty,
    })),
  });

  const yard = simLive.buildings.find((b) => b.team === 0 && b.type === 'yard');
  assert.ok(yard);
  recorder.recordCheckpoint(0, computeSimCheckpointHash(simLive));
  recorder.recordChat(12, 0, longCallsignA, 'GLHF!');
  recorder.recordEvent({ tick: 40, type: 'battle', label: 'SKIRMISH OPENING', x: yard.x, z: yard.z });

  const totalTicks = 640; // spans across keyframe boundary at tick 600
  for (let tick = 0; tick < totalTicks; tick++) {
    if (tick === 20) {
      const p = { type: 'droid', category: 'droid' };
      simLive.executeNetCommand(0, 'trainUnit', p);
      recorder.recordCommand(tick, 0, 'trainUnit', p);
    }
    simLive.step(SIM_DT);
    recorder.advanceTick(tick + 1);
    if (simLive.tick === 600) {
      recorder.recordCheckpoint(600, computeSimCheckpointHash(simLive));
    }
  }
  const replayV2 = recorder.stopRecording(totalTicks, {
    winner: 0,
    victoryReason: 'total_annihilation',
    durationSec: totalTicks / 20,
    teams: simLive.teams.map((t) => ({ id: t.id, name: t.name, faction: t.faction })),
  });
  const finalHash = computeSimCheckpointHash(simLive);

  assert.equal(replayV2.v, 2);
  assert.equal(replayV2.header.teams[0].name, longCallsignA);
  assert.equal(replayV2.header.dayNightEnabled, false);
  assert.equal(replayV2.header.weatherEnabled, false);
  assert.equal(replayV2.header.timeOfDay, 0.72);
  assert.equal(replayV2.chat.length, 1);
  assert.equal(replayV2.summary.events.length, 1);
  assert.equal(replayV2.checkpoints.length, 2);

  // Reject v1 replay payloads cleanly
  const v1Payload = { ...JSON.parse(JSON.stringify(replayV2)), v: 1 };
  await assert.rejects(() => recorder.importReplayData(JSON.stringify(v1Payload)));

  // Deterministic seeking forward & backward across keyframe 600
  const simSeek = new Simulation(matchOpts);
  const pbSeek = new PlaybackController(replayV2, { sim: simSeek });
  pbSeek.seekToTick(totalTicks, simSeek);
  assert.equal(computeSimCheckpointHash(simSeek), finalHash, 'Forward seek to end must match live hash');

  pbSeek.seekToTick(120, simSeek);
  assert.equal(simSeek.tick, 120, 'Rewind seek to tick 120 via keyframe 0');

  await pbSeek.seekToTickAsync(totalTicks, simSeek, { chunkSize: 80 });
  assert.equal(computeSimCheckpointHash(simSeek), finalHash, 'Async seek after rewind must match live hash');

  // Checkpoint mismatch detection
  const tampered = JSON.parse(JSON.stringify(replayV2));
  tampered.checkpoints = [{ tick: 1, hash: 'deadbeef' }];
  let mismatchInfo = null;
  const simMismatch = new Simulation(matchOpts);
  const pbMismatch = new PlaybackController(tampered, {
    sim: simMismatch,
    onCheckpointMismatch: (info) => {
      mismatchInfo = info;
    },
  });
  pbMismatch.stepTick(simMismatch);
  assert.ok(mismatchInfo, 'Checkpoint hash mismatch must trigger onCheckpointMismatch');
  assert.equal(mismatchInfo.expected, 'deadbeef');
});

test('Issue #123: rewinding a replay with an AI team and seeking forward reaches the same state as continuous play (4800 ticks)', () => {
  // The AI team plays from its own controller state; the human team gets recorded commands.
  const opts = () => ({
    mapId: 'rustbasin',
    seed: 4242,
    difficulty: 'normal',
    enableAI: true,
    localTeam: -1,
    dayNightEnabled: false,
    weatherEnabled: false,
    slots: [
      { faction: 'ironbloom', isHuman: true },
      { faction: 'glassbone', isHuman: false },
    ],
  });
  const recorder = new ReplayManager();
  recorder.startRecording({
    mapId: 'rustbasin',
    seed: 4242,
    localTeam: -1,
    dayNightEnabled: false,
    weatherEnabled: false,
    teams: [
      { id: 0, isHuman: true, faction: 'ironbloom' },
      { id: 1, isHuman: false, faction: 'glassbone' },
    ],
  });
  for (const tick of [40, 400, 1300, 2600, 3900]) {
    recorder.recordCommand(tick, 0, 'trainUnit', { type: 'droid', category: 'droid' });
  }
  const bare = recorder.stopRecording(4800);

  // Continuous play from tick 0 (no keyframe restored), keeping each 600-tick checkpoint as the
  // recorder would. The rewind then runs on the same controller and sim.
  const checkpoints = new Map();
  const mismatches = [];
  const pb = new PlaybackController(bare, {
    sim: new Simulation(opts()),
    onCheckpointMismatch: (i) => mismatches.push(i),
    onTickCommands: (tick) => {
      if (tick % 600 === 0 && !checkpoints.has(tick)) checkpoints.set(tick, computeSimCheckpointHash(pb.sim));
    },
  });
  pb.seekToTick(4800);
  const continuousHash = computeSimCheckpointHash(pb.sim);
  checkpoints.set(4800, continuousHash);
  assert.equal(pb.sim.tick, 4800);
  assert.equal(checkpoints.size, 9);
  pb._checkpointsByTick = checkpoints;
  const kfTicks = [...pb._keyframes.keys()].sort((a, b) => a - b);
  assert.deepEqual(kfTicks, [0, 600, 1200, 1800, 2400, 3000, 3600, 4200, 4800]);

  // Rewind to 700 (restores the 600 keyframe), drop the later keyframes so the forward seek has
  // to simulate, and seek to 4800 again. Every checkpoint is compared on the way.
  pb.seekToTick(700);
  assert.equal(pb.currentTick, 700);
  assert.equal(pb.sim.tick, 700);
  for (const t of kfTicks) if (t > 600) pb._keyframes.delete(t);
  pb.seekToTick(4800);
  assert.equal(pb.sim.tick, 4800);
  assert.equal(computeSimCheckpointHash(pb.sim), continuousHash, 'rewind then forward matches continuous play');
  assert.deepEqual(mismatches, [], 'every checkpoint compared during the seeks matched');
  assert.equal(pb.diverged, false);
});

test('Issue #123: seeks compare checkpoints, clear a divergence when they restart before it, check tick 0, thin keyframes and block update', async () => {
  const opts = () => ({
    mapId: 'rustbasin',
    seed: 77,
    enableAI: false,
    localTeam: -1,
    dayNightEnabled: false,
    weatherEnabled: false,
  });
  const rec = new ReplayManager();
  rec.startRecording({ mapId: 'rustbasin', seed: 77, localTeam: -1, dayNightEnabled: false, weatherEnabled: false });
  const bare = rec.stopRecording(1800);
  const ref = new Simulation(opts());
  const goodCp = [{ tick: 0, hash: computeSimCheckpointHash(ref) }];
  for (let t = 1; t <= 1800; t++) {
    ref.step(SIM_DT);
    if (t % 600 === 0) goodCp.push({ tick: t, hash: computeSimCheckpointHash(ref) });
  }

  // A wrong checkpoint at 1200 is caught during a seek, cleared by a seek that restarts before
  // it, and caught again when the seek passes it.
  const bad = goodCp.map((c) => (c.tick === 1200 ? { ...c, hash: 'deadbeef' } : c));
  const events = [];
  const pb = new PlaybackController(
    { ...bare, checkpoints: bad },
    {
      sim: new Simulation(opts()),
      onCheckpointMismatch: (i) => events.push(`mismatch@${i.tick}`),
      onDivergenceCleared: () => events.push('cleared'),
    }
  );
  pb.seekToTick(1800);
  assert.equal(pb.diverged, true);
  assert.equal(pb.divergedAtTick, 1200);
  pb.seekToTick(700);
  assert.equal(pb.diverged, false, 'restarting from the 600 keyframe, before the mismatch, clears it');
  for (const k of [...pb._keyframes.keys()]) if (k > 600) pb._keyframes.delete(k);
  pb.seekToTick(1500);
  assert.deepEqual(events, ['mismatch@1200', 'cleared', 'mismatch@1200']);

  // Tick 0 is compared when playback starts.
  const zero = [];
  new PlaybackController(
    { ...bare, checkpoints: [{ tick: 0, hash: 'deadbeef' }] },
    { sim: new Simulation(opts()), onCheckpointMismatch: (i) => zero.push(i.tick) }
  );
  assert.deepEqual(zero, [0]);

  // Keyframe budget: tick 0 and the newest stay; seeks still match continuous play.
  const thin = new PlaybackController(
    { ...bare, checkpoints: goodCp },
    { sim: new Simulation(opts()), maxKeyframes: 3 }
  );
  thin.seekToTick(1800);
  const kept = [...thin._keyframes.keys()].sort((a, b) => a - b);
  assert.equal(kept.length, 3);
  assert.equal(kept[0], 0);
  assert.equal(kept[kept.length - 1], 1800);
  thin.seekToTick(100);
  thin.seekToTick(1800);
  assert.equal(computeSimCheckpointHash(thin.sim), goodCp[goodCp.length - 1].hash);
  assert.equal(thin.diverged, false);

  // The frame loop steps nothing while an async seek is between chunks.
  const pbA = new PlaybackController({ ...bare, checkpoints: goodCp }, { sim: new Simulation(opts()), autoPlay: true });
  const seekP = pbA.seekToTickAsync(300, pbA.sim, { chunkSize: 100 });
  assert.equal(pbA.seeking, true);
  assert.deepEqual(pbA.update(0.25), []);
  await seekP;
  assert.equal(pbA.seeking, false);
  assert.equal(pbA.currentTick, 300);
});

test('Issue #123: an AI takeover after a disconnect is recorded and plays back to the same checkpoint; environment toggles lock while recording', async () => {
  const opts = () => ({
    mapId: 'rustbasin',
    seed: 3131,
    enableAI: false,
    localTeam: -1,
    dayNightEnabled: false,
    weatherEnabled: false,
    slots: [
      { faction: 'ironbloom', isHuman: true },
      { faction: 'chitin', isHuman: true },
    ],
  });
  // Live host: team 1's player drops at tick 200 and the AI takes the team over.
  const live = new Simulation(opts());
  const recorder = new ReplayManager();
  recorder.startRecording({
    mapId: 'rustbasin',
    seed: 3131,
    localTeam: -1,
    dayNightEnabled: false,
    weatherEnabled: false,
  });
  for (let t = 0; t < 900; t++) {
    if (t === 200) {
      assert.equal(live.executeNetCommand(1, 'aiTakeover', { difficulty: 'normal' }), true);
      recorder.recordCommand(live.tick, 1, 'aiTakeover', { difficulty: 'normal' });
    }
    live.step(SIM_DT);
  }
  assert.equal(live.teams[1].isHuman, false);
  const liveHash = computeSimCheckpointHash(live);
  const data = recorder.stopRecording(900);
  data.checkpoints = [{ tick: 900, hash: liveHash }];

  const mismatches = [];
  const pb = new PlaybackController(data, {
    sim: new Simulation(opts()),
    onCheckpointMismatch: (i) => mismatches.push(i),
  });
  pb.seekToTick(900);
  assert.equal(computeSimCheckpointHash(pb.sim), liveHash, 'playback hands the team to the AI on the same tick');
  assert.deepEqual(mismatches, []);

  // Without the recorded takeover the team stays idle on playback and the match differs.
  const idle = new PlaybackController({ ...data, commands: [] }, { sim: new Simulation(opts()) });
  idle.seekToTick(900);
  assert.notEqual(computeSimCheckpointHash(idle.sim), liveHash);

  // A replay cannot smuggle a prototype key in as the AI difficulty.
  const odd = new Simulation(opts());
  assert.equal(odd.executeNetCommand(1, 'aiTakeover', { difficulty: 'constructor' }), true);
  assert.equal(odd.teams[1].difficulty, 'normal');

  // Day/night and weather: locked while a live match records and during playback.
  assert.equal(environmentTogglesLocked({ recording: true, gameOver: false, playback: false }), true);
  assert.equal(environmentTogglesLocked({ recording: false, gameOver: false, playback: true }), true);
  assert.equal(environmentTogglesLocked({ recording: true, gameOver: true, playback: false }), false);
  assert.equal(environmentTogglesLocked({ recording: false, gameOver: false, playback: false }), false);
  const mainSrc = fs.readFileSync(path.resolve('src/main.ts'), 'utf8');
  const applyIdx = mainSrc.indexOf('environmentTogglesLocked({');
  assert.ok(applyIdx > 0, 'applySettings asks the lock before touching the sim');
  assert.ok(
    mainSrc.indexOf('sim.setWeatherEnabled?.(settings.weatherEnabled)', applyIdx) > applyIdx,
    'the weather toggle is applied only in the unlocked branch'
  );
});

test('Issue #123: replays recorded under older simulation rules are reported as a version mismatch', () => {
  assert.equal(REPLAY_SIM_VERSION, '2.1.0', 'bumped for the launchpad command rework');
  assert.equal(replaySimVersionDiffers({ simVersion: '2.0.0' }), true);
  assert.equal(replaySimVersionDiffers({ simVersion: REPLAY_SIM_VERSION }), false);
  assert.equal(replaySimVersionDiffers({}), false);
  assert.equal(replaySimVersionDiffers(null), false);
  const mainSrc = fs.readFileSync(path.resolve('src/main.ts'), 'utf8');
  assert.match(mainSrc, /if \(versionDiffers\) \{\s*observerHud\?\.showVersionMismatch\(/);
});

test('Issue #123: the replay summary records the winning alliance and its teams, and relic captures', () => {
  const t = (id, allianceTeam, defeated = false) => ({ id, allianceTeam, defeated });
  // Two teams: sim.winner holds a team id.
  assert.deepEqual(resolveMatchWinner({ gameOver: true, winner: 1, teams: [t(0, 1, true), t(1, 2)] }), {
    winner: 2,
    winningTeams: [1],
  });
  // 2v2 elimination: the one alliance left standing, whatever sim.winner holds (here the local team).
  const teams4 = [t(0, 1), t(1, 1, true), t(2, 2, true), t(3, 2, true)];
  assert.deepEqual(resolveMatchWinner({ gameOver: true, winner: 0, teams: teams4 }), {
    winner: 1,
    winningTeams: [0, 1],
  });
  // FFA, lone human beaten with two alliances alive: sim.winner is an alliance id.
  const ffa = [t(0, 1, true), t(1, 2), t(2, 3)];
  assert.deepEqual(resolveMatchWinner({ gameOver: true, winner: 3, teams: ffa }), { winner: 3, winningTeams: [2] });
  // Objective victories take the alliance from the system that ended the match, not the local team.
  const alive = [t(0, 1), t(1, 2), t(2, 3)];
  assert.deepEqual(
    resolveMatchWinner({
      gameOver: true,
      winner: 0,
      victoryReason: 'relic_ascendance',
      teams: alive,
      relics: { ascendance: { alliance: 3 } },
    }),
    { winner: 3, winningTeams: [2] }
  );
  assert.deepEqual(
    resolveMatchWinner({
      gameOver: true,
      winner: 0,
      victoryReason: 'wonder_ascendance',
      teams: alive,
      strategy: { wonderVictory: { alliance: 2 } },
    }),
    { winner: 2, winningTeams: [1] }
  );
  assert.deepEqual(
    resolveMatchWinner({
      gameOver: true,
      winner: 0,
      victoryReason: 'sacred_resonator',
      teams: alive,
      worldMechanics: { sacredVictory: { alliance: 1 } },
    }),
    { winner: 1, winningTeams: [0] }
  );
  // Draw and unfinished matches record no winner.
  assert.deepEqual(resolveMatchWinner({ gameOver: true, winner: -1, teams: alive }), {
    winner: null,
    winningTeams: [],
  });
  assert.deepEqual(resolveMatchWinner({ gameOver: false, winner: 0, teams: alive }), {
    winner: null,
    winningTeams: [],
  });

  // The recorder keeps both fields through stopRecording and an export round trip.
  const rm = new ReplayManager();
  rm.startRecording({
    mapId: 'rustbasin',
    teams: [
      { id: 0, allianceTeam: 1 },
      { id: 1, allianceTeam: 1 },
      { id: 2, allianceTeam: 2 },
    ],
  });
  const seen = new Map();
  const names = (team) => `T${team}`;
  const relics = [{ id: 5, x: 10, z: 20, carrierTeam: -1, socketTeam: -1, socketBuildingId: null }];
  assert.deepEqual(collectRelicEvents(relics, seen, 10, names), []);
  relics[0].carrierTeam = 2;
  const picked = collectRelicEvents(relics, seen, 20, names);
  assert.equal(picked.length, 1);
  assert.equal(picked[0].type, 'relic');
  assert.equal(picked[0].team, 2);
  assert.match(picked[0].label, /T2 CAPTURED A RELIC/);
  assert.deepEqual(collectRelicEvents(relics, seen, 21, names), [], 'no repeat while the holder is unchanged');
  Object.assign(relics[0], { carrierTeam: -1, socketTeam: 2, socketBuildingId: 99 });
  const secured = collectRelicEvents(relics, seen, 30, names);
  assert.match(secured[0].label, /T2 SECURED A RELIC/);
  for (const ev of [...picked, ...secured]) rm.recordEvent(ev);
  const data = rm.stopRecording(40, { winner: 1, winningTeams: [1, 0, 7], victoryReason: 'elimination' });
  assert.equal(data.summary.winner, 1);
  assert.deepEqual(data.summary.winningTeams, [0, 1], 'unknown team ids are dropped');
  assert.deepEqual(
    data.summary.events.filter((e) => e.type === 'relic').map((e) => e.tick),
    [20, 30]
  );
  const back = validateAndNormalizeReplay(JSON.parse(JSON.stringify(data)));
  assert.deepEqual(back.summary.winningTeams, [0, 1]);
});

test('Issue #123: loading a replay checks team count, command count and string fields', () => {
  const rm = new ReplayManager();
  rm.startRecording({ mapId: 'rustbasin', teams: [{ id: 0 }, { id: 1 }] });
  const base = JSON.parse(JSON.stringify(rm.stopRecording(10)));
  assert.doesNotThrow(() => validateAndNormalizeReplay(base));
  const withHeader = (patch) => ({ ...base, header: { ...base.header, ...patch } });
  assert.throws(() => validateAndNormalizeReplay(withHeader({ teams: [{ id: 0 }] })), /2 to 6 teams/);
  assert.throws(
    () => validateAndNormalizeReplay(withHeader({ teams: Array.from({ length: 7 }, (_, id) => ({ id })) })),
    /2 to 6 teams/
  );
  assert.throws(() => validateAndNormalizeReplay(withHeader({ teams: [{ id: 0 }, 'x'] })), /team 1 must be an object/);
  assert.throws(
    () => validateAndNormalizeReplay(withHeader({ teams: [{ id: 0, name: 7 }, { id: 1 }] })),
    /name must be a string/
  );
  assert.throws(() => validateAndNormalizeReplay(withHeader({ mapId: 42 })), /header\.mapId must be a string/);
  assert.throws(() => validateAndNormalizeReplay(withHeader({ title: { a: 1 } })), /header\.title must be a string/);
  const tooMany = { ...base, commands: new Array(MAX_REPLAY_COMMANDS + 1) }; // sparse: checked before it is read
  assert.throws(() => validateAndNormalizeReplay(tooMany), /more than 200000 commands/);
});
