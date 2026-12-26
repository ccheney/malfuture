import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { MAP_CATALOG, SIM_DT } from '../src/game/config.js';
import { MAPGEN_VERSION, generateMap, resolveMapSeed } from '../src/game/mapGen.js';
import { TILE_SIZE } from '../src/engine/math.js';
import { FOG_EXPLORED, FOG_VISIBLE } from '../src/game/fogOfWar.js';
import { getRememberedTechLandmark } from '../src/game/fogMemory.js';
import { describeMapObject } from '../src/game/mapObjects.js';
import { Simulation } from '../src/game/simulation.js';
import { buildReplayHeaderTeams } from './testModeHelpers.js';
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
} from '../src/game/replayManager.js';
import { DialogsController } from '../src/ui/dialogs.js';
import { EXPANSION_MUTATOR_DEFAULTS } from '../src/ui/expansionHud.js';
import {
  SKIRMISH_SETUP_STORAGE_KEY,
  captureSkirmishSetup,
  carryRelaunchChoices,
  loadSkirmishSetup,
  normalizeSkirmishSetup,
  parseSeedValue,
  parseSkirmishSetup,
  saveSkirmishSetup,
  serializeSkirmishSetup,
  shouldRememberSkirmishSetup,
  shouldRestoreSkirmishSetup,
  skirmishSetupToOptions,
} from '../src/ui/skirmishSetupStore.js';
import {
  asReplaySim,
  asSimLike,
  computeCheckpointHash,
  fogOf,
  hazardsOf,
  must,
  teamFog,
  worldMech,
} from './simBatchHelpers.js';

function createMockLocalStorage({ quotaAtByteLimit = Infinity } = {}) {
  const store = new Map<string, string>();
  let totalBytes = 0;
  let currentLimit = quotaAtByteLimit;

  return {
    get length() {
      return store.size;
    },
    _setQuotaLimit(limit: number) {
      currentLimit = limit;
    },
    _getTotalBytes() {
      return totalBytes;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    getItem(key: string) {
      return store.has(key) ? (store.get(key) ?? null) : null;
    },
    setItem(key: string, value: string) {
      const strVal = String(value);
      const prevLen = store.has(key) ? (store.get(key)?.length ?? 0) : 0;
      const nextTotal = totalBytes - prevLen + strVal.length;
      if (nextTotal > currentLimit) {
        const err = new Error('Storage quota exceeded') as Error & { code?: number };
        err.name = 'QuotaExceededError';
        err.code = 22;
        throw err;
      }
      totalBytes = nextTotal;
      store.set(key, strVal);
    },
    removeItem(key: string) {
      if (store.has(key)) {
        totalBytes -= store.get(key)?.length ?? 0;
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
    title: 'MALFUTURE // MALFUTURE',
    units: Array.from({ length: 120 }, (_, i) => ({
      id: i,
      x: i * 1.5,
      z: i * 2.25,
      faction: 'aurelia',
    })),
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
  assert.equal(must(res1.meta).compressed, true);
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
  assert.equal((occupiedSlots[1].summary as { label?: string } | undefined)?.label, 'alpha');

  // Delete slot-1 and confirm removal
  await manager.deleteSlot('slot-1');
  assert.equal(await manager.hasSlot('slot-1'), false);
  assert.equal(await manager.loadSlot('slot-1'), null);

  // Replay storage CRUD
  const replayBytes = new Uint8Array([0x1f, 0x8b, 8, 0, 1, 2, 3, 4]);
  const saveRep = await manager.saveReplay('match-01', replayBytes, {
    mapId: 'rustbasin',
    totalTicks: 200,
  });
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
    playerFaction: 'ironbloom' as const,
  };

  const simLive = new Simulation(matchOpts);
  const recorder = new ReplayManager();
  recorder.startRecording({
    mapId: matchOpts.mapId,
    seed: matchOpts.seed,
    localTeam: 0,
    teams: simLive.teams.map((t) => ({
      id: t.id,
      faction: t.faction,
      allianceTeam: t.allianceTeam,
    })),
  });
  assert.equal(recorder.isRecording(), true);

  const yard = simLive.buildings.find((b) => b.team === 0 && b.type === 'yard');
  assert.ok(yard, 'Expected player yard');

  // Schedule deterministic commands across 160 ticks (8.0s at 20 Hz)
  const scheduled = new Map<number, Array<{ team: number; cmd: string; payload: Record<string, unknown> }>>([
    [
      5,
      [
        {
          team: 0,
          cmd: 'placeBuilding',
          payload: { type: 'power', tx: yard.tx - 4, tz: yard.tz - 1 },
        },
      ],
    ],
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
    const replaySimLike = asReplaySim(simReplay);
    const player = new PlaybackController(fromBytes, { sim: replaySimLike, speed });
    assert.equal(player.getSpeed(), speed);
    assert.equal(player.play(), true);

    let safety = 0;
    while (!player.getState().ended && safety < 500) {
      player.update(SIM_DT, replaySimLike);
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
  const map = generateMap('rustbasin');
  assert.equal(map.mapgenVersion, MAPGEN_VERSION);

  const recorder = new ReplayManager();
  recorder.startRecording({ mapId: 'rustbasin', seed: map.seed, localTeam: 0 });
  const replay = recorder.stopRecording(10);
  assert.equal(replay.mapgenVersion, MAPGEN_VERSION);
  assert.equal(replay.header.mapgenVersion, MAPGEN_VERSION);

  const unversioned = JSON.parse(JSON.stringify(replay));
  delete unversioned.mapgenVersion;
  delete unversioned.header.mapgenVersion;
  await assert.rejects(
    () => recorder.importReplayData(JSON.stringify(unversioned)),
    (err: Error & { got?: unknown; expected?: unknown }) => {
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
  const mainSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/app/mount.ts'), 'utf8');
  assert.match(mainSrc, /if \(!pendingAutosaveRefusal \|\| autosaveRefusalShown\) return;/);
  assert.match(mainSrc, /dialogs\.setAutosaveInfo\?\.\(bootAutosave\);\s*notifyAutosaveRefused\(\);/);
  assert.match(mainSrc, /dialogsRef\?\.setAutosaveNotice\?\.\(message\);/);
});

test('Phase 2b (#63): serializeState/restoreState and ReplayManager preserve substation, watch_post, fortified_ruin, sealed cryo leaks, crossing kinds, collapsed tunnels, worldGraph state, and sceneRules', async () => {
  // 1. Save/restore round-trip on orbital_graveyard (has substation, watch_post, fortified_ruin, cryoLeaks, causeway, tunnels)
  const simA = new Simulation({ mapId: 'orbital_graveyard', enableAI: false });
  const wmA = worldMech(simA);
  const hzA = hazardsOf(simA);
  const subs = wmA.techLandmarks.filter((l) => l.type === 'substation');
  const wps = wmA.techLandmarks.filter((l) => l.type === 'watch_post');
  const ruins = wmA.garrisons.filter((g) => g.type === 'fortified_ruin');
  const tunnels = wmA.collapsibleChokes.filter((c) => c.kind === 'tunnel');
  // Since the Phase 1 span rule, the short spans here are built as bridges; causeway kind parity is
  // checked on shattered_causeway in the net snapshot test. Any span works for the round trip.
  const causeways = wmA.bridges.filter((b) => b.kind === 'causeway' || b.kind === 'bridge');
  assert.ok(subs.length >= 2, 'Expected multiple substations with unique IDs');
  assert.ok(wps.length >= 2, 'Expected multiple watch_posts with unique IDs');
  assert.ok(ruins.length >= 1, 'Expected fortified_ruin garrison');
  assert.ok(tunnels.length >= 1, 'Expected tunnel choke');
  assert.ok(causeways.length >= 1, 'Expected a bridge or causeway span');
  assert.equal(new Set(subs.map((s) => s.id)).size, subs.length, 'Substation IDs must be unique');
  assert.equal(new Set(wps.map((w) => w.id)).size, wps.length, 'Watch Post IDs must be unique');

  interface WorldGraphLike {
    links: Array<{
      cls?: string;
      state?: string;
      path: Array<[number, number]>;
      crossings: Array<{ kind: string; a: [number, number]; b: [number, number]; bridgeId?: string }>;
    }>;
  }
  const graphLinks = (sim: Simulation) => (sim.map.worldGraph as unknown as WorldGraphLike | undefined)?.links ?? [];

  // Inject a viaduct crossing into both map/worldMechanics to cover viaduct kind too
  const viaductLink = must(graphLinks(simA).find((l) => l.cls === 'highway' && l.state === 'intact'));
  const vTile = viaductLink.path[Math.floor(viaductLink.path.length / 2)] || [72, 72];
  viaductLink.crossings.push({
    kind: 'viaduct',
    a: [vTile[0], vTile[1]],
    b: [vTile[0] + 2, vTile[1]],
    bridgeId: 'viaduct_test',
  });
  const vIdx = vTile[1] * 144 + vTile[0];
  wmA.bridges.push({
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
  } as any);

  // Capture substation_0 & watch_post_0 for team 0, partial capture on substation_1 for team 1
  const engSub = must(simA.spawnUnit(0, 'engineer', subs[0].x, subs[0].z));
  assert.ok(wmA.captureLandmark(engSub, subs[0].id));
  subs[1].captureTeam = 1;
  subs[1].captureProgress = 0.65;
  const engWp = must(simA.spawnUnit(0, 'engineer', wps[0].x, wps[0].z));
  assert.ok(wmA.captureLandmark(engWp, wps[0].id));
  // Remove engWp so watch_post_0 radar vision is the sole vision source at wps[0]
  simA.units = simA.units.filter((u) => u.id !== engWp.id);

  // Garrison 2 infantry into fortified_ruin and damage it
  const ruin = ruins[0];
  const d1 = must(simA.spawnUnit(0, 'droid', ruin.x, ruin.z));
  const r1 = must(simA.spawnUnit(0, 'rocket', ruin.x, ruin.z));
  assert.equal(wmA.enterGarrison(d1, ruin.id), true);
  assert.equal(wmA.enterGarrison(r1, ruin.id), true);
  wmA.damageGarrison(ruin.id, 150);

  // Seal cryo_leak_0 via engineer contact; leave cryo_leak_1 unsealed
  const leak0 = hzA.cryoLeaks[0];
  const leak1 = hzA.cryoLeaks[1];
  assert.ok(leak0 && leak1);
  const engLeak = must(simA.spawnUnit(0, 'engineer', leak0.pumpX, leak0.pumpZ));
  assert.ok(hzA.sealCryoLeak(engLeak, leak0.id));

  // Destroy causeway & viaduct; collapse tunnel choke
  const causeway = causeways[0];
  assert.equal(wmA.destroyBridge(causeway.id), true);
  assert.equal(wmA.destroyBridge('viaduct_test'), true);
  const tunnel = tunnels[0];
  assert.equal(wmA.collapseChoke(tunnel.id), true);

  const saved = simA.serializeState();
  const simB = new Simulation({ mapId: 'orbital_graveyard', enableAI: false });
  const wmB = worldMech(simB);
  const hzB = hazardsOf(simB);
  wmB.bridges.push({
    ...must(wmA.bridges.find((b) => b.id === 'viaduct_test')),
    state: 'intact',
    hp: 800,
    tiles: [{ tx: vTile[0], tz: vTile[1], idx: vIdx, prevWalk: 1 }],
  });
  assert.equal(simB.restoreState(saved), true);

  // Verify substation & watch_post
  const sub0B = wmB.techLandmarks.find((l) => l.id === subs[0].id);
  const sub1B = wmB.techLandmarks.find((l) => l.id === subs[1].id);
  const wp0B = must(wmB.techLandmarks.find((l) => l.id === wps[0].id));
  assert.equal(sub0B?.owner, 0);
  assert.equal(sub1B?.captureTeam, 1);
  assert.equal(sub1B?.captureProgress, 0.65);
  assert.equal(wmB.getTeamPowerBonus(0), 60);
  assert.equal(wp0B.owner, 0);
  assert.equal(
    fogOf(simB).isWorldVisible(wp0B.x, wp0B.z),
    true,
    'Restored watch_post must reveal radar vision immediately'
  );

  // Verify fortified_ruin
  const ruinB = wmB.garrisons.find((g) => g.id === ruin.id);
  assert.equal(ruinB?.owner, 0);
  assert.equal(ruinB?.maxOccupants, 3);
  assert.equal(ruinB?.occupants.length, 2);
  assert.equal(ruinB?.hp, ruin.hp);
  assert.equal(wmB.ejectGarrison(0, ruin.id).length, 2);

  // Verify sealed vs unsealed cryo leaks
  const leak0B = must(hzB.cryoLeaks.find((c) => c.id === leak0.id));
  const leak1B = hzB.cryoLeaks.find((c) => c.id === leak1.id);
  assert.equal(leak0B.sealed, true);
  assert.equal(leak1B?.sealed, false);
  const tankAtSealed = must(simB.spawnUnit(0, 'tank', leak0B.x, leak0B.z));
  assert.equal(hzB.getTerrainSpeedMult(tankAtSealed), 1.0);
  assert.equal(hzB.triggerFlashBoil(leak0B.x, leak0B.z, 2.0), 0);

  // Verify crossing kinds, collapsed tunnel, walkability & worldGraph link states
  const causewayB = wmB.bridges.find((b) => b.id === causeway.id);
  const viaductB = wmB.bridges.find((b) => b.id === 'viaduct_test');
  const tunnelB = must(wmB.collapsibleChokes.find((c) => c.id === tunnel.id));
  assert.equal(causewayB?.kind, causeway.kind);
  assert.equal(causewayB?.state, 'destroyed');
  assert.equal(viaductB?.kind, 'viaduct');
  assert.equal(viaductB?.state, 'destroyed');
  assert.equal(tunnelB.kind, 'tunnel');
  assert.equal(tunnelB.state, 'collapsed');
  assert.equal(
    simB.map.walkGrid[tunnelB.tiles[0].idx],
    0,
    'Collapsed tunnel must remain non-walkable after restoreState'
  );
  const linksB = graphLinks(simB);
  const matchingTunnelLinks = linksB.filter((l) =>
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
  const matchingCausewayLinks = linksB.filter((l) => l.crossings.some((cr) => cr.bridgeId === causeway.id));
  if (matchingCausewayLinks.length > 0) {
    assert.ok(
      matchingCausewayLinks.every((l) => l.state === 'severed'),
      'Restored destroyed causeway link must be severed'
    );
  }

  // Verify sceneRules: false round-trip via save/restore and .malfreplay PlaybackController
  const simOff = new Simulation({
    mapId: 'orbital_graveyard',
    enableAI: false,
    mutators: { sceneRules: false },
  });
  const savedOff = simOff.serializeState();
  const simOffRestored = new Simulation({ mapId: 'orbital_graveyard', enableAI: false });
  assert.equal(simOffRestored.restoreState(savedOff), true);
  assert.equal(simOffRestored.mutators.sceneRules, false);

  const matchOptsReplay = {
    mapId: 'orbital_graveyard',
    enableAI: false,
    mutators: { sceneRules: false },
  };
  const simLiveRep = new Simulation(matchOptsReplay);
  const subRep = must(worldMech(simLiveRep).techLandmarks.find((l) => l.type === 'substation'));
  const engRep = must(simLiveRep.spawnUnit(0, 'engineer', subRep.x, subRep.z));
  const rec = new ReplayManager();
  rec.startRecording({
    mapId: matchOptsReplay.mapId,
    seed: simLiveRep.seed,
    localTeam: 0,
    mutators: matchOptsReplay.mutators,
  });
  simLiveRep.executeNetCommand(0, 'captureLandmark', {
    unitIds: [engRep.id],
    landmarkId: subRep.id,
  });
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
  const playRepLike = asReplaySim(simPlayRep);
  const player = new PlaybackController(importedRep, { sim: playRepLike, speed: 1 });
  player.stepTicks(10, playRepLike);
  assert.equal(worldMech(simPlayRep).getTeamPowerBonus(0), 0, 'Substation stays inert during sceneRules=false replay');
  assert.equal(worldMech(simPlayRep).getTeamPowerBonus(0), worldMech(simLiveRep).getTeamPowerBonus(0));
});

// #59: restore loads chokes before bridges and re-blocks every closed crossing last, so a save with
// every span destroyed and every choke and tunnel collapsed loads with the same walk grid, on every preset.
test('Phase 2b (#59): a save with every bridge destroyed and every choke collapsed restores the same walk grid on every preset', () => {
  for (const { id: mapId } of MAP_CATALOG.filter((m) => m.id !== 'procedural')) {
    const seed = resolveMapSeed(mapId);
    const simA = new Simulation({ mapId, seed, enableAI: false });
    const wm = worldMech(simA);
    for (const b of wm.bridges) wm.destroyBridge(b.id);
    for (const c of wm.collapsibleChokes) wm.collapseChoke(c.id);
    const walkA = new Uint8Array(simA.map.walkGrid);
    const simB = new Simulation({ mapId, seed, enableAI: false });
    assert.equal(simB.restoreState(simA.serializeState()), true, `${mapId}: restore`);
    assert.deepEqual(new Uint8Array(simB.map.walkGrid), walkA, `${mapId}: restored walk grid matches the saved one`);
    const getLinkStates = (s: Simulation) =>
      ((s.map.worldGraph as unknown as { links?: Array<{ state?: string }> } | undefined)?.links ?? []).map(
        (l) => l.state
      );
    assert.deepEqual(getLinkStates(simB), getLinkStates(simA), `${mapId}: restored link states match`);
  }
});

// #61: what a team last saw under fog is saved with the match. A landmark captured in sight, then
// lost out of sight, still shows its last-seen owner after a load.
test('Phase 2b (#61): fog memory survives save and load, and an object never seen shows its generated state', () => {
  const simA = new Simulation({ mapId: 'orbital_graveyard', enableAI: false });
  const wmA = worldMech(simA);
  const yard0 = must(simA.buildings.find((b) => b.team === 0 && b.type === 'yard'));
  const substations = wmA.techLandmarks
    .filter((l) => l.type === 'substation')
    .sort((a, b) => Math.hypot(b.x - yard0.x, b.z - yard0.z) - Math.hypot(a.x - yard0.x, a.z - yard0.z));
  const lm = must(substations[0]);
  const other = must(
    wmA.techLandmarks
      .filter((l) => l !== lm && l.type === 'watch_post')
      .sort((a, b) => Math.hypot(b.x - yard0.x, b.z - yard0.z) - Math.hypot(a.x - yard0.x, a.z - yard0.z))[0]
  );
  const fog = teamFog(simA, 0).grid;
  const size = Math.round(Math.sqrt(fog.length));
  const tileOf = (o: { x: number; z: number }) => Math.floor(o.z / TILE_SIZE) * size + Math.floor(o.x / TILE_SIZE);

  // Seen while team 1 holds it.
  fog.fill(FOG_EXPLORED);
  fog[tileOf(lm)] = FOG_VISIBLE;
  lm.owner = 1;
  assert.equal(getRememberedTechLandmark(asSimLike(simA), lm, 0).owner, 1);
  // Lost to team 0 out of sight: the memory keeps team 1.
  fog[tileOf(lm)] = FOG_EXPLORED;
  lm.owner = 0;
  assert.equal(getRememberedTechLandmark(asSimLike(simA), lm, 0).owner, 1, 'out of sight: last-seen owner');
  // Captured out of sight and never seen: the generated state (unowned), not the live owner.
  other.owner = 1;
  assert.equal(getRememberedTechLandmark(asSimLike(simA), other, 0).owner, -1, 'never seen: generated state');

  const simB = new Simulation({ mapId: 'orbital_graveyard', enableAI: false });
  assert.equal(simB.restoreState(simA.serializeState()), true);
  const wmB = worldMech(simB);
  const lmB = must(wmB.techLandmarks.find((l) => l.id === lm.id));
  const otherB = must(wmB.techLandmarks.find((l) => l.id === other.id));
  assert.equal(lmB.owner, 0, 'live owner restored');
  assert.notEqual(teamFog(simB, 0).grid[tileOf(lmB)], FOG_VISIBLE, 'the landmark is out of sight after load');
  assert.equal(getRememberedTechLandmark(asSimLike(simB), lmB, 0).owner, 1, 'after load: last-seen owner');
  assert.equal(getRememberedTechLandmark(asSimLike(simB), otherB, 0).owner, -1, 'after load: never seen stays unowned');
  const card = must(describeMapObject(asSimLike(simB), { kind: 'tech_landmark', id: lmB.id }, 0));
  assert.match(card.subtitle ?? '', /LANDMARK · /, 'inspector shows the last-seen owner, not CLAIMABLE');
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

  const teamRecords = buildReplayHeaderTeams(simLive);
  const recorder = new ReplayManager();
  recorder.startRecording({
    simVersion: REPLAY_SIM_VERSION,
    mapId: matchOpts.mapId,
    seed: matchOpts.seed,
    dayNightEnabled: false,
    weatherEnabled: false,
    timeOfDay: 0.72,
    localTeam: -1,
    teams: teamRecords,
  });

  const yard = simLive.buildings.find((b) => b.team === 0 && b.type === 'yard');
  assert.ok(yard);
  recorder.recordCheckpoint(0, computeCheckpointHash(simLive));
  recorder.recordChat(12, 0, longCallsignA, 'GLHF!');
  recorder.recordEvent({
    tick: 40,
    type: 'battle',
    label: 'SKIRMISH OPENING',
    x: yard.x,
    z: yard.z,
  });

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
      recorder.recordCheckpoint(600, computeCheckpointHash(simLive));
    }
  }
  const replayV2 = recorder.stopRecording(totalTicks, {
    winner: 0,
    victoryReason: 'total_annihilation',
    durationSec: totalTicks / 20,
    teams: teamRecords,
  });
  const finalHash = computeCheckpointHash(simLive);

  assert.equal(replayV2.v, 2);
  assert.equal(replayV2.header.teams[0].name, longCallsignA);
  assert.equal(replayV2.header.dayNightEnabled, false);
  assert.equal(replayV2.header.weatherEnabled, false);
  assert.equal(replayV2.header.timeOfDay, 0.72);
  assert.equal(must(replayV2.chat).length, 1);
  assert.equal(must(replayV2.summary).events.length, 1);
  assert.equal(must(replayV2.checkpoints).length, 2);

  // Reject v1 replay payloads cleanly
  const v1Payload = { ...JSON.parse(JSON.stringify(replayV2)), v: 1 };
  await assert.rejects(() => recorder.importReplayData(JSON.stringify(v1Payload)));

  // Deterministic seeking forward & backward across keyframe 600
  const simSeek = new Simulation(matchOpts);
  const simSeekLike = asReplaySim(simSeek);
  const pbSeek = new PlaybackController(replayV2, { sim: simSeekLike });
  pbSeek.seekToTick(totalTicks, simSeekLike);
  assert.equal(computeCheckpointHash(simSeek), finalHash, 'Forward seek to end must match live hash');

  pbSeek.seekToTick(120, simSeekLike);
  assert.equal(simSeek.tick, 120, 'Rewind seek to tick 120 via keyframe 0');

  await pbSeek.seekToTickAsync(totalTicks, simSeekLike, { chunkSize: 80 });
  assert.equal(computeCheckpointHash(simSeek), finalHash, 'Async seek after rewind must match live hash');

  // Checkpoint mismatch detection
  const tampered = JSON.parse(JSON.stringify(replayV2));
  tampered.checkpoints = [{ tick: 1, hash: 'deadbeef' }];
  let mismatchInfo: { expected?: string } | null = null;
  const simMismatch = new Simulation(matchOpts);
  const simMismatchLike = asReplaySim(simMismatch);
  const pbMismatch = new PlaybackController(tampered, {
    sim: simMismatchLike,
    onCheckpointMismatch: (info) => {
      mismatchInfo = info;
    },
  });
  pbMismatch.stepTick(simMismatchLike);
  assert.equal((mismatchInfo as { expected?: string } | null)?.expected, 'deadbeef');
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
      { faction: 'ironbloom' as const, isHuman: true },
      { faction: 'glassbone' as const, isHuman: false },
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
  const checkpoints = new Map<number, string>();
  const mismatches: unknown[] = [];
  const pb = new PlaybackController(bare, {
    sim: asReplaySim(new Simulation(opts())),
    onCheckpointMismatch: (i) => mismatches.push(i),
    onTickCommands: (tick) => {
      if (tick % 600 === 0 && !checkpoints.has(tick)) checkpoints.set(tick, computeSimCheckpointHash(pb.sim));
    },
  });
  pb.seekToTick(4800);
  const continuousHash = computeSimCheckpointHash(pb.sim);
  checkpoints.set(4800, continuousHash);
  assert.equal(must(pb.sim).tick, 4800);
  assert.equal(checkpoints.size, 9);
  pb._checkpointsByTick = checkpoints;
  const kfTicks = [...pb._keyframes.keys()].sort((a, b) => a - b);
  assert.deepEqual(kfTicks, [0, 600, 1200, 1800, 2400, 3000, 3600, 4200, 4800]);

  // Rewind to 2500 (restores the 2400 keyframe, mid-match AI state), drop the later keyframes so
  // the forward seek has to simulate 2300 ticks, and seek to 4800 again. Every checkpoint is
  // compared on the way.
  pb.seekToTick(2500);
  assert.equal(pb.currentTick, 2500);
  assert.equal(must(pb.sim).tick, 2500);
  for (const t of kfTicks) if (t > 2400) pb._keyframes.delete(t);
  pb.seekToTick(4800);
  assert.equal(must(pb.sim).tick, 4800);
  assert.equal(computeSimCheckpointHash(pb.sim), continuousHash, 'rewind then forward matches continuous play');
  assert.deepEqual(mismatches, [], 'every checkpoint compared during the seeks matched');
  assert.equal(pb.diverged, false);
});

// Last Skirmish Setup (malfuture.skirmishSetup.v1)

const SLOT_FACTION_DEFAULTS = ['ironbloom', 'glassbone', 'chitin', 'aurelia', 'rustborn', 'ironbloom'];

/** A DialogsController with only the lobby state, as the constructor builds it, and no DOM. */
function bareLobby() {
  const lobby = Object.create(DialogsController.prototype);
  Object.assign(lobby, {
    _lobbyMode: 'solo',
    mpState: { role: 'offline', slots: [] },
    lobbyState: {
      category: '2',
      mapId: 'rustbasin',
      procedural: {
        enabled: false,
        players: 2,
        theme: 'megacity',
        resources: 'standard',
        urbanDensity: 'standard',
        waterLevel: 'rivers',
        seed: 1337,
        seedText: '1337',
      },
      startingCredits: 1800,
      mutators: { ...EXPANSION_MUTATOR_DEFAULTS },
      slots: Array.from({ length: 6 }, (_, i) => ({
        slotIndex: i,
        isHuman: i === 0,
        faction: SLOT_FACTION_DEFAULTS[i],
        difficulty: 'normal',
        allianceTeam: i + 1,
        colorIndex: i,
      })),
    },
    renders: 0,
    _renderLobbyAll() {
      this.renders++;
    },
    _syncOpenLobbiesPolling() {},
  });
  return lobby;
}

/** What boot does before the restore: the background match writes its options into the lobby. */
function bootedLobby() {
  const lobby = bareLobby();
  lobby.setSkirmishOptions({
    mapId: 'rustbasin',
    playerFaction: 'ironbloom',
    aiFaction: 'glassbone',
    difficulty: 'normal',
    startingCredits: 1500,
  });
  return lobby;
}

function chooseFourPlayerSetup(lobby: any) {
  const st = lobby.lobbyState;
  st.mapId = 'quadrant_megaplex';
  st.category = '4';
  st.startingCredits = 7500;
  st.mutators = {
    ...EXPANSION_MUTATOR_DEFAULTS,
    relics: false,
    disasters: 'chaos',
    diplomacy: false,
  };
  st.procedural = {
    ...st.procedural,
    theme: 'acid_marsh',
    seedText: 'neon-42',
    seed: parseSeedValue('neon-42'),
  };
  st.slots[0].faction = 'random';
  st.slots[1] = { ...st.slots[1], faction: 'chitin', difficulty: 'brutal', allianceTeam: 1 };
  st.slots[2] = { ...st.slots[2], faction: 'random', difficulty: 'easy', allianceTeam: 2 };
  st.slots[3] = { ...st.slots[3], faction: 'aurelia', difficulty: 'hard', allianceTeam: 2 };
  return lobby;
}

function memoryStore(seed: Record<string, string> = {}) {
  const store = new Map<string, string>(Object.entries(seed));
  return {
    store,
    getItem: (k: string): string | null => (store.has(k) ? (store.get(k) ?? null) : null),
    setItem: (k: string, v: string) => {
      store.set(k, String(v));
    },
  };
}

test('Skirmish Setup: the launched solo setup comes back in the lobby after a reload', () => {
  const chosen = chooseFourPlayerSetup(bootedLobby());
  const storage = memoryStore();
  saveSkirmishSetup(captureSkirmishSetup(chosen.lobbyState, chosen._getActivePlayerCount()), storage);

  const stored = JSON.parse(must(storage.getItem(SKIRMISH_SETUP_STORAGE_KEY)));
  assert.equal(stored.version, 1);
  assert.equal(stored.mapId, 'quadrant_megaplex');
  assert.equal(stored.players, 4);
  assert.equal(stored.slots.length, 4);
  assert.equal(stored.slots[0].faction, 'random', 'a random faction stays random');
  assert.equal(stored.procedural.seedText, 'neon-42', 'a typed seed stays as typed');
  assert.equal('forceFtue' in stored, false);

  const restored = bootedLobby();
  restored.setSkirmishOptions(skirmishSetupToOptions(must(loadSkirmishSetup(storage))));
  const st = restored.lobbyState;
  assert.equal(st.mapId, 'quadrant_megaplex');
  assert.equal(st.category, '4', 'the map tab follows the restored map');
  assert.equal(restored._getActivePlayerCount(), 4);
  assert.equal(st.startingCredits, 7500);
  assert.deepEqual(st.mutators, chosen.lobbyState.mutators);
  assert.equal(st.procedural.theme, 'acid_marsh');
  assert.equal(st.procedural.seedText, 'neon-42');
  assert.equal(st.procedural.seed, parseSeedValue('neon-42'));
  assert.deepEqual(
    st.slots.slice(0, 4).map((s: any) => [s.faction, s.difficulty, s.allianceTeam, s.colorIndex]),
    chosen.lobbyState.slots.slice(0, 4).map((s: any) => [s.faction, s.difficulty, s.allianceTeam, s.colorIndex])
  );
  assert.ok(restored.renders >= 2, 'the restore renders the lobby');

  // Deploy from the restored lobby sends what Deploy from the chosen lobby sends (random rolls aside)
  const a = chosen.getSkirmishOptions();
  const b = restored.getSkirmishOptions();
  for (const o of [a, b]) for (const s of o.slots) s.faction = s.faction ? 'x' : s.faction;
  assert.deepEqual(b, {
    ...a,
    playerFaction: b.playerFaction,
    aiFaction: b.aiFaction,
    faction: b.faction,
  });
});

test('Skirmish Setup: a restore shows the lobby a fresh setSkirmishOptions of the launch shows', () => {
  for (const pick of [
    (st: any) => Object.assign(st, { mapId: 'quadrant_megaplex', category: '4', startingCredits: 3000 }),
    (st: any) => {
      Object.assign(st, { mapId: 'procedural', category: 'procedural', startingCredits: 1000 });
      Object.assign(st.procedural, {
        enabled: true,
        players: 6,
        theme: 'wasteland',
        resources: 'rich',
        urbanDensity: 'dense',
        waterLevel: 'islands',
        seed: 424242,
        seedText: '424242',
      });
    },
  ]) {
    const chosen = bootedLobby();
    pick(chosen.lobbyState);
    chosen.lobbyState.slots[2].difficulty = 'hard';
    chosen.lobbyState.slots[3].allianceTeam = 1;
    const launched = bootedLobby();
    launched.setSkirmishOptions(chosen.getSkirmishOptions());
    const restored = bootedLobby();
    const record = must(
      parseSkirmishSetup(
        serializeSkirmishSetup(captureSkirmishSetup(chosen.lobbyState, chosen._getActivePlayerCount()))
      )
    );
    restored.setSkirmishOptions(skirmishSetupToOptions(record));
    assert.deepEqual(restored.lobbyState, launched.lobbyState);
  }
});

test('Skirmish Setup: every stored field is checked and a bad one falls back', () => {
  for (const raw of [
    null,
    '{oops',
    '[]',
    '"text"',
    '42',
    JSON.stringify({ version: 2, mapId: 'rustbasin', slots: [] }),
    JSON.stringify({ mapId: 'rustbasin' }),
  ]) {
    assert.equal(parseSkirmishSetup(raw), null, String(raw));
  }
  const bad = must(
    normalizeSkirmishSetup({
      version: 1,
      mapId: 'atlantis',
      procedural: { players: 7, theme: 'moon', resources: 'rich', seedText: 'x'.repeat(40) },
      startingCredits: 99999,
      mutators: { relics: 'yes', caches: 'mega', disasters: 'rare', bogus: true, diplomacy: false },
      slots: [{ faction: 'zerg' }, { faction: 'chitin', difficulty: 'godlike', allianceTeam: 9, colorIndex: 99 }],
    })
  );
  assert.deepEqual(bad, {
    version: 1,
    procedural: { resources: 'rich' },
    mutators: { disasters: 'rare', diplomacy: false },
    slots: [],
  });
  // An unknown map leaves the lobby on its own map and roster
  const lobby = bootedLobby();
  const before = structuredClone(lobby.lobbyState);
  lobby.setSkirmishOptions(skirmishSetupToOptions(bad));
  assert.equal(lobby.lobbyState.mapId, before.mapId);
  assert.equal(lobby.lobbyState.startingCredits, 1500);
  assert.deepEqual(lobby.lobbyState.slots, before.slots);
  assert.equal(lobby.lobbyState.mutators.disasters, 'rare');
  assert.equal(lobby.lobbyState.mutators.relics, EXPANSION_MUTATOR_DEFAULTS.relics);
  assert.equal('bogus' in lobby.lobbyState.mutators, false);

  // Slots are cut or padded to the seats of the chosen map; bad slot fields are dropped one by one
  const sixOnTwo = must(
    normalizeSkirmishSetup({
      version: 1,
      mapId: 'rustbasin',
      slots: [
        { isHuman: false, faction: 'random', difficulty: 'hard', allianceTeam: 1, colorIndex: 0 },
        { isHuman: true, faction: 'zerg', difficulty: 'godlike', allianceTeam: 0, colorIndex: -1 },
        { faction: 'chitin' },
        { faction: 'chitin' },
      ],
    })
  );
  assert.equal(sixOnTwo.players, 2);
  assert.deepEqual(sixOnTwo.slots, [
    { isHuman: true, faction: 'random', allianceTeam: 1, colorIndex: 0 },
    { isHuman: false },
  ]);
  const padded = must(
    normalizeSkirmishSetup({
      version: 1,
      mapId: 'procedural',
      procedural: { players: 4 },
      slots: [{ faction: 'aurelia' }],
    })
  );
  assert.equal(padded.slots.length, 4);
  assert.deepEqual(padded.slots[3], { isHuman: false });
  const restored = bootedLobby();
  restored.setSkirmishOptions(skirmishSetupToOptions(padded));
  assert.equal(restored._getActivePlayerCount(), 4);
  assert.equal(restored.lobbyState.slots[0].faction, 'aurelia');
  assert.equal(restored.lobbyState.slots[3].faction, 'aurelia', 'an empty slot keeps the lobby default');

  // A broken value in storage never throws out of the load
  const throwing = {
    getItem: () => {
      throw new Error('denied');
    },
    setItem: () => {
      throw new Error('full');
    },
  };
  assert.equal(loadSkirmishSetup(throwing), null);
  saveSkirmishSetup(sixOnTwo, throwing);
});

test('Skirmish Setup: only solo launches write it, and the stored setup stays out of rooms', () => {
  for (const trigger of ['deploy', 'guided', 'playAgain', 'newSeedRematch']) {
    assert.equal(shouldRememberSkirmishSetup({ trigger }), true, trigger);
    assert.equal(shouldRememberSkirmishSetup({ trigger, online: true }), false, `${trigger} online`);
    assert.equal(shouldRememberSkirmishSetup({ trigger, lobbyRole: 'guest' }), false, `${trigger} guest`);
    assert.equal(shouldRememberSkirmishSetup({ trigger, lobbyRole: 'host' }), false, `${trigger} host`);
  }
  for (const trigger of ['multiplayer', 'replay', 'observer', 'loadedSave', 'boot', 'external', 'review', '']) {
    assert.equal(shouldRememberSkirmishSetup({ trigger }), false, trigger);
  }
  assert.equal(shouldRestoreSkirmishSetup({}), true);
  assert.equal(shouldRestoreSkirmishSetup({ joining: true }), false);
  assert.equal(shouldRestoreSkirmishSetup({ externalMatch: true }), false);
  assert.equal(shouldRestoreSkirmishSetup({ lobbyRole: 'guest' }), false);
  assert.equal(shouldRestoreSkirmishSetup({ lobbyRole: 'host' }), false);

  // A room's config wins over a restored solo setup in the shared lobby state
  const storage = memoryStore();
  saveSkirmishSetup(captureSkirmishSetup(chooseFourPlayerSetup(bootedLobby()).lobbyState, 4), storage);
  const lobby = bootedLobby();
  lobby.setSkirmishOptions(skirmishSetupToOptions(must(loadSkirmishSetup(storage))));
  lobby.syncMultiplayerState({
    role: 'guest',
    lobbyState: {
      mapId: 'rustbasin',
      procedural: { enabled: false, players: 2, theme: 'megacity', seed: 77 },
      startingCredits: 1000,
      mutators: { relics: true },
      slots: [
        { type: 'human', faction: 'glassbone', allianceTeam: 1 },
        { type: 'human', faction: 'ironbloom', allianceTeam: 2 },
      ],
    },
  });
  assert.equal(lobby.lobbyState.mapId, 'rustbasin');
  assert.equal(lobby.lobbyState.startingCredits, 1000);
  assert.equal(lobby.lobbyState.mutators.disasters, EXPANSION_MUTATOR_DEFAULTS.disasters);
  assert.equal(lobby.lobbyState.procedural.seedText, '77');
  assert.equal(lobby.mpState.slots[0].faction, 'glassbone');
  assert.equal(
    must(storage.getItem(SKIRMISH_SETUP_STORAGE_KEY)).includes('quadrant_megaplex'),
    true,
    'a room never writes the store'
  );

  // main.ts: only Deploy, Guided, PLAY AGAIN and NEW SEED REMATCH save; the boot restore follows the boot match
  const main = fs.readFileSync(path.resolve(import.meta.dirname, '..', 'src', 'app', 'mount.ts'), 'utf8');
  const calls = [...main.matchAll(/rememberSkirmishSetup\(([^)]*)\)/g)].map((m) => m[1]);
  assert.deepEqual(
    calls.sort(),
    ["'newSeedRematch', true", "'playAgain', true", "opts.forceFtue ? 'guided' : 'deploy'"].sort()
  );
  assert.equal([...main.matchAll(/saveSkirmishSetup\(/g)].length, 1);
  const lifecycle = fs.readFileSync(path.resolve('src/app/matchLifecycle.ts'), 'utf8');
  const startBody = lifecycle.slice(
    lifecycle.indexOf('export function startSkirmish'),
    lifecycle.indexOf('export function restoreSavedPayload')
  );
  assert.ok(startBody.includes('new Simulation('));
  assert.doesNotMatch(startBody, /SkirmishSetup/);
  const bootMatch = main.lastIndexOf('startSkirmish({ ...live.currentMatchOpts, startPaused: true });');
  const restoreAt = main.indexOf('dialogs.setSkirmishOptions(skirmishSetupToOptions(storedSetup))');
  const lobbyOpen = main.lastIndexOf(
    'dialogs.openSkirmish({ isPauseMenu: false, currentlyPaused: true, settings: live.settings });'
  );
  assert.ok(
    bootMatch > 0 && restoreAt > bootMatch && lobbyOpen > restoreAt,
    'restore runs after the boot match, before the lobby opens'
  );
});

test('Skirmish Setup: PLAY AGAIN and NEW SEED REMATCH keep random factions and typed seeds', () => {
  const chosen = chooseFourPlayerSetup(bootedLobby());
  const first = captureSkirmishSetup(chosen.lobbyState, 4);
  // The launch writes the resolved factions and numeric seed back into the lobby
  const launchOpts = chosen.getSkirmishOptions();
  chosen.setSkirmishOptions(launchOpts);
  assert.notEqual(chosen.lobbyState.slots[0].faction, 'random');
  assert.equal(chosen.lobbyState.procedural.seedText, String(parseSeedValue('neon-42')));

  const again = carryRelaunchChoices(first, captureSkirmishSetup(chosen.lobbyState, 4), launchOpts);
  assert.equal(again.slots[0].faction, 'random');
  assert.equal(again.slots[2].faction, 'random');
  assert.equal(again.slots[1].faction, 'chitin');
  assert.equal(must(again.procedural).seedText, 'neon-42');

  // A faction changed since the roll, and a new rematch seed, are what is stored
  chosen.lobbyState.slots[0].faction = launchOpts.slots[0].faction === 'rustborn' ? 'glassbone' : 'rustborn';
  chosen.lobbyState.procedural.seedText = '123456';
  const rematch = carryRelaunchChoices(first, captureSkirmishSetup(chosen.lobbyState, 4), launchOpts);
  assert.notEqual(rematch.slots[0].faction, 'random');
  assert.equal(must(rematch.procedural).seedText, '123456');
  assert.deepEqual(carryRelaunchChoices(null, first, launchOpts), first);
});
