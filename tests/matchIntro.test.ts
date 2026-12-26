import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TILE_SIZE } from '../src/engine/math.js';
import { CAMERA_DEFAULTS, RTSCamera } from '../src/engine/camera.js';
import {
  CAMERA_PATH_FIXED_PITCH_DEG,
  applyCameraPathPose,
  buildMatchIntroPath,
  findNearestDecorationLandmark,
  sampleCameraPath,
  type IntroMapLike,
} from '../src/engine/cameraPath.js';
import { SIM_DT } from '../src/game/config.js';
import { Simulation } from '../src/game/simulation.js';
import { generateMap } from '../src/game/mapGen.js';
import {
  advanceHeldSimulation,
  clearIntroSettingsMemoryFallback,
  MatchIntroSession,
  resolveMatchCameraPose,
  shouldPlayMatchIntro,
} from '../src/ui/introSettings.js';
import { createMatchIntroOverlay } from '../src/ui/matchIntro.js';
import { SUPPORTED_COMMAND_LIST, type NetIntroStartPayload } from '../src/net/netSync.js';
import {
  assertIntroSampleOnPlayerSide,
  createIntroMultiplayerMesh,
  createIntroOverlayDomHost,
} from './mapRenderBatchHelpers.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

interface SceneSiteLike {
  x?: number;
  z?: number;
  tx: number;
  tz: number;
  name?: string;
  tier?: string;
  rule?: unknown;
  hazardKind?: unknown;
}

function selectPlayerDecorationLandmark(
  mapData: { size?: number; sceneSites?: unknown },
  spawnX: number,
  spawnZ: number,
  enemySpawns: ReadonlyArray<{ x: number; z: number }>
) {
  const best = findNearestDecorationLandmark(mapData as IntroMapLike, spawnX, spawnZ, enemySpawns);
  if (!best) return null;
  const sites = (Array.isArray(mapData?.sceneSites) ? mapData.sceneSites : []) as SceneSiteLike[];
  const matched = sites.find((s) => {
    const sx = typeof s.x === 'number' ? s.x : (s.tx + 0.5) * TILE_SIZE;
    const sz = typeof s.z === 'number' ? s.z : (s.tz + 0.5) * TILE_SIZE;
    return Math.abs(sx - best.x) < 1e-6 && Math.abs(sz - best.z) < 1e-6;
  });
  return { ...best, rule: matched?.rule, hazardKind: matched?.hazardKind };
}

test('Phase 6 Acceptance [1/5]: Final intro pose === default pose with fixed 48° pitch and zoom reset/preserve behavior (#111)', () => {
  assert.equal(CAMERA_PATH_FIXED_PITCH_DEG, 48);
  assert.equal(CAMERA_DEFAULTS.pitchDeg, 48);

  const sampleMaps = ['rustbasin', 'blackout_megaplex', 'quadrant_megaplex'];
  for (const mapId of sampleMaps) {
    const map = generateMap(mapId);
    const sp0 = map.spawns[0];
    const spawnWorld = { x: (sp0.tx + 0.5) * TILE_SIZE, z: (sp0.tz + 0.5) * TILE_SIZE };
    const enemySpawns = map.spawns.slice(1).map((sp) => ({
      x: (sp.tx + 0.5) * TILE_SIZE,
      z: (sp.tz + 0.5) * TILE_SIZE,
    }));
    const baseDefault = {
      x: spawnWorld.x,
      z: spawnWorld.z,
      height: CAMERA_DEFAULTS.defaultHeight,
      yaw: CAMERA_DEFAULTS.yawDeg * (Math.PI / 180),
    };

    // 1. resetCameraAtStart === false preserves saved zoom height
    const savedZoom = 74;
    const preservedTarget = resolveMatchCameraPose(baseDefault, savedZoom, false);
    assert.equal(preservedTarget.x, spawnWorld.x);
    assert.equal(preservedTarget.z, spawnWorld.z);
    assert.equal(preservedTarget.height, savedZoom);

    const pathPreserved = buildMatchIntroPath(
      map.worldGraph,
      spawnWorld,
      { x: preservedTarget.x, z: preservedTarget.z, height: preservedTarget.height },
      { enemySpawns, durationSec: 10.0 }
    );
    assert.equal(pathPreserved.fixedPitchDeg, CAMERA_PATH_FIXED_PITCH_DEG);
    const endPreserved = sampleCameraPath(pathPreserved, pathPreserved.durationSec);
    assert.equal(endPreserved.x, preservedTarget.x);
    assert.equal(endPreserved.z, preservedTarget.z);
    assert.equal(endPreserved.height, savedZoom);
    assert.equal(endPreserved.pitchDeg, 48);
    assert.equal(endPreserved.done, true);

    const camPreserved = new RTSCamera({ height: savedZoom });
    applyCameraPathPose(camPreserved, endPreserved);
    assert.equal(camPreserved.targetX, preservedTarget.x);
    assert.equal(camPreserved.targetZ, preservedTarget.z);
    assert.equal(camPreserved.height, savedZoom);
    assert.equal(camPreserved.goalHeight, savedZoom);
    assert.ok(Math.abs(camPreserved.pitch - (CAMERA_PATH_FIXED_PITCH_DEG * Math.PI) / 180) < 1e-6);

    // 2. resetCameraAtStart === true resets height back to CAMERA_DEFAULTS.defaultHeight
    const resetTarget = resolveMatchCameraPose(baseDefault, savedZoom, true);
    assert.equal(resetTarget.x, spawnWorld.x);
    assert.equal(resetTarget.z, spawnWorld.z);
    assert.equal(resetTarget.height, CAMERA_DEFAULTS.defaultHeight);

    const pathReset = buildMatchIntroPath(
      map.worldGraph,
      spawnWorld,
      { x: resetTarget.x, z: resetTarget.z, height: resetTarget.height },
      { enemySpawns, durationSec: 10.0 }
    );
    const endReset = sampleCameraPath(pathReset, pathReset.durationSec);
    assert.equal(endReset.x, resetTarget.x);
    assert.equal(endReset.z, resetTarget.z);
    assert.equal(endReset.height, CAMERA_DEFAULTS.defaultHeight);
    assert.equal(endReset.pitchDeg, 48);

    const camReset = new RTSCamera({ height: savedZoom });
    applyCameraPathPose(camReset, endReset);
    assert.equal(camReset.height, CAMERA_DEFAULTS.defaultHeight);
    assert.equal(camReset.goalHeight, CAMERA_DEFAULTS.defaultHeight);
    assert.ok(Math.abs(camReset.pitch - (48 * Math.PI) / 180) < 1e-6);
  }
});

test('Phase 6 Acceptance [2/5]: Tiles explored by intro === 0 across full 10s path and excludes enemy bases & rule kits (#111)', () => {
  const cases: Array<[string, number]> = [
    ['blackout_megaplex', 7541],
    ['rustbasin', 104729],
  ];
  for (const [mapId, seed] of cases) {
    const sim = new Simulation({ mapId, seed, enableAI: false });
    const fogBefore = Uint8Array.from(sim.fog.grid);
    const fogVersionBefore = sim.fog.version;

    const sp0 = sim.map.spawns[0];
    const spawnWorld = { x: (sp0.tx + 0.5) * TILE_SIZE, z: (sp0.tz + 0.5) * TILE_SIZE };
    const enemySpawns = sim.map.spawns.slice(1).map((sp) => ({
      x: (sp.tx + 0.5) * TILE_SIZE,
      z: (sp.tz + 0.5) * TILE_SIZE,
    }));

    const landmark = selectPlayerDecorationLandmark(sim.map, spawnWorld.x, spawnWorld.z, enemySpawns);
    if (landmark) {
      assert.equal(Boolean(landmark.rule), false, `${mapId}: intro landmark must never be a rule kit`);
      assert.equal(Boolean(landmark.hazardKind), false, `${mapId}: intro landmark must never be a hazard site`);
    }

    const introPath = buildMatchIntroPath(
      sim.map.worldGraph as Parameters<typeof buildMatchIntroPath>[0],
      spawnWorld,
      { x: spawnWorld.x, z: spawnWorld.z, height: CAMERA_DEFAULTS.defaultHeight },
      { landmark, enemySpawns, durationSec: 10.0 }
    );

    const cam = new RTSCamera();
    const ruleSites = ((sim.map.sceneSites || []) as SceneSiteLike[]).filter((s) => Boolean(s.rule || s.hazardKind));
    assert.ok(ruleSites.length > 0, `${mapId}: fixture expects rule/hazard sites to verify exclusion`);

    // Sample every 60 Hz frame across the full 10-second intro (601 samples)
    for (let frameIdx = 0; frameIdx <= 600; frameIdx++) {
      const tSec = (frameIdx / 600) * introPath.durationSec;
      const sample = sampleCameraPath(introPath, tSec);
      applyCameraPathPose(cam, sample);
      assertIntroSampleOnPlayerSide(sample, spawnWorld, enemySpawns, `${mapId} t=${tSec.toFixed(2)}s`, 32);
    }

    // Verify 0 tiles explored and simulation untouched
    assert.deepEqual(sim.fog.grid, fogBefore, `${mapId}: intro must explore 0 tiles`);
    assert.equal(sim.fog.version, fogVersionBefore);
    assert.equal(sim.tick, 0);
  }
});

test('Phase 6 Acceptance [3/5]: Time from skip input to camera & HUD control < 100 ms (#111)', () => {
  clearIntroSettingsMemoryFallback();

  // 1. MatchIntroSession skip from frame 0 unlocks camera & HUD synchronously in < 100 ms
  const spSession = new MatchIntroSession();
  const startWall = performance.now();
  spSession.start({ playIntro: true, isMultiplayer: false, nowMs: startWall });
  assert.equal(spSession.introPlaying, true);
  assert.equal(spSession.cameraLocked, true);
  assert.equal(spSession.hudLocked, true);
  assert.equal(spSession.simClockHeld, true);

  const skipCallT0 = performance.now();
  const spSkip = spSession.skip(skipCallT0);
  const skipCallDt = performance.now() - skipCallT0;

  assert.equal(spSkip.skipped, true);
  assert.equal(spSkip.cameraUnlocked, true);
  assert.equal(spSkip.hudUnlocked, true);
  assert.equal(spSession.introPlaying, false);
  assert.equal(spSession.cameraLocked, false);
  assert.equal(spSession.hudLocked, false);
  assert.equal(spSession.simClockHeld, false);
  assert.ok(skipCallDt < 100, `MatchIntroSession.skip() took ${skipCallDt.toFixed(3)}ms (must be < 100ms)`);
  assert.ok(spSkip.elapsedMs < 100, `Session unlock elapsed ${spSkip.elapsedMs.toFixed(3)}ms (must be < 100ms)`);

  // 2. MatchIntroOverlay.skipImmediate() synchronously hides curtain, bars, title card & restores HUD in < 100 ms
  const { bodyEl, appEl } = createIntroOverlayDomHost();

  const overlay = createMatchIntroOverlay(appEl as unknown as HTMLElement);
  bodyEl.classList.add('is-match-intro');
  overlay.setCurtainOpacity(0.75);
  overlay.showLetterbox();
  overlay.showTitleCard({
    mapName: 'Blackout Megaplex',
    themeLine: 'Nocturnal neon gridlock.',
    accentColor: '#2cf6ff',
  });

  const overlaySkipT0 = performance.now();
  overlay.skipImmediate();
  const overlaySkipDt = performance.now() - overlaySkipT0;

  assert.ok(
    overlaySkipDt < 100,
    `MatchIntroOverlay.skipImmediate() took ${overlaySkipDt.toFixed(3)}ms (must be < 100ms)`
  );
  assert.equal(overlay.root.hidden, true);
  assert.equal(overlay.titleCard.hidden, true);
  assert.equal(overlay.curtain.hidden, true);
  assert.equal(overlay.curtain.style.opacity, '0');
  assert.equal(overlay.root.classList.contains('is-letterbox'), false);
  assert.equal(overlay.root.classList.contains('is-retracting'), false);
  assert.equal(bodyEl.classList.contains('is-match-intro'), false);
  overlay.dispose();

  // 3. Verify main.ts holds input during the intro without letting it end the intro (#152)
  const mainSrc = fs.readFileSync(path.join(ROOT, 'src/app/mount.ts'), 'utf8');
  // The guard itself is driven with real events in tests/phase6Review.test.js
  assert.ok(
    mainSrc.includes('installMatchIntroInputGuard(window'),
    'src/app/mount.ts must install the capture-phase intro input guard on window'
  );
  assert.equal(
    shouldPlayMatchIntro({
      mapId: 'rustbasin',
      settings: { matchIntroMode: 'always', visitedMapIds: [] },
      reducedMotion: true,
    }).play,
    false
  );
  assert.equal(
    shouldPlayMatchIntro({
      mapId: 'rustbasin',
      settings: { matchIntroMode: 'always', visitedMapIds: [] },
      isReplay: true,
    }).play,
    false
  );
  assert.equal(
    shouldPlayMatchIntro({
      mapId: 'rustbasin',
      settings: { matchIntroMode: 'always', visitedMapIds: [] },
      isReconnect: true,
    }).play,
    false
  );
  assert.equal(
    shouldPlayMatchIntro({
      mapId: 'rustbasin',
      settings: { matchIntroMode: 'always', visitedMapIds: [] },
      isLoadedSave: true,
    }).play,
    false
  );
});

test('Phase 6 Acceptance [4/5]: First simulation tick across SP hold and MP peers identical (early skip-all & timeout fallback) (#111)', async () => {
  const supportedCommands: readonly string[] = SUPPORTED_COMMAND_LIST;
  assert.equal(supportedCommands.includes('intro_ready'), false);
  assert.equal(supportedCommands.includes('intro_start'), false);

  // 1. SP clock hold prevents AI head start across full 10s intro window
  const spSim = new Simulation({ mapId: 'rustbasin', seed: 1337, enableAI: true });
  const aiCreditsBefore = spSim.teams[1].credits;
  const aiUnitsBefore = spSim.units.filter((u) => u.team === 1).length;
  const spIntro = new MatchIntroSession();
  spIntro.start({ playIntro: true, isMultiplayer: false });

  let acc = 0;
  for (let i = 0; i < 600; i++) {
    const stepRes = advanceHeldSimulation(spIntro, spSim, acc, 1 / 60, SIM_DT, 1);
    acc = stepRes.accumulator;
    assert.equal(stepRes.steppedTicks, 0);
  }
  assert.equal(spSim.tick, 0);
  assert.equal(spSim.time, 0);
  assert.equal(spSim.teams[1].credits, aiCreditsBefore);
  assert.equal(spSim.units.filter((u) => u.team === 1).length, aiUnitsBefore);

  spIntro.skip();
  const postSkipStep = advanceHeldSimulation(spIntro, spSim, acc, SIM_DT, SIM_DT, 1);
  assert.equal(postSkipStep.steppedTicks, 1);
  assert.equal(spSim.tick, 1);

  // 2. MP early skip-all produces identical agreed startTick across Host + 2 Guests
  const mesh = createIntroMultiplayerMesh({ introTimeoutMs: 5000, roomCode: 'MALF-ACCPT' });
  const guest1 = mesh.addGuest('guest-2', 'Wing1');
  const guest2 = mesh.addGuest('guest-3', 'Wing2');

  const peerKeys = ['host', 'g1', 'g2'] as const;
  const sessions = {
    host: new MatchIntroSession(),
    g1: new MatchIntroSession(),
    g2: new MatchIntroSession(),
  };
  const peerSims = {
    host: new Simulation({ mapId: 'rustbasin', seed: 1337, enableAI: false }),
    g1: new Simulation({ mapId: 'rustbasin', seed: 1337, enableAI: false }),
    g2: new Simulation({ mapId: 'rustbasin', seed: 1337, enableAI: false }),
  };
  const startPayloads: Record<(typeof peerKeys)[number], NetIntroStartPayload[]> = { host: [], g1: [], g2: [] };

  mesh.hostNet.onMatchStart = () => sessions.host.start({ playIntro: true, isMultiplayer: true });
  guest1.onMatchStart = () => sessions.g1.start({ playIntro: true, isMultiplayer: true });
  guest2.onMatchStart = () => sessions.g2.start({ playIntro: true, isMultiplayer: true });

  mesh.hostNet.onIntroStart = (p) => {
    startPayloads.host.push(p);
    sessions.host.applyNetIntroStart(p.startTick);
  };
  guest1.onIntroStart = (p) => {
    startPayloads.g1.push(p);
    sessions.g1.applyNetIntroStart(p.startTick);
  };
  guest2.onIntroStart = (p) => {
    startPayloads.g2.push(p);
    sessions.g2.applyNetIntroStart(p.startTick);
  };

  mesh.hostNet.launchMatch();

  // Guest 1 skips early: unlocks local camera/HUD, holds sim tick 0
  const g1Skip = sessions.g1.skip();
  assert.equal(g1Skip.cameraUnlocked, true);
  assert.equal(g1Skip.hudUnlocked, true);
  assert.equal(sessions.g1.simClockHeld, true);
  assert.equal(guest1.notifyIntroReady(), true);
  assert.equal(startPayloads.host.length, 0);

  // Host skips next: still waiting on Guest 2
  sessions.host.skip();
  assert.equal(mesh.hostNet.notifyIntroReady({ startTick: 0 }), true);
  assert.equal(startPayloads.host.length, 0);

  // All peers still held at tick 0 before final ready
  for (const key of peerKeys) {
    const heldStep = advanceHeldSimulation(sessions[key], peerSims[key], 0, SIM_DT, SIM_DT, 1);
    assert.equal(heldStep.steppedTicks, 0);
    assert.equal(peerSims[key].tick, 0);
  }

  // Guest 2 skips last -> Host emits agreed startTick across all peers
  sessions.g2.skip();
  assert.equal(guest2.notifyIntroReady(), true);

  assert.equal(startPayloads.host.length, 1);
  assert.equal(startPayloads.g1.length, 1);
  assert.equal(startPayloads.g2.length, 1);
  assert.equal(startPayloads.host[0].reason, 'all_ready');
  assert.equal(startPayloads.host[0].timedOut, false);
  assert.equal(startPayloads.host[0].startTick, 0);
  assert.equal(startPayloads.g1[0].startTick, startPayloads.host[0].startTick);
  assert.equal(startPayloads.g2[0].startTick, startPayloads.host[0].startTick);

  for (const key of peerKeys) {
    assert.equal(sessions[key].simClockHeld, false);
    const firstStep = advanceHeldSimulation(sessions[key], peerSims[key], 0, SIM_DT, SIM_DT, 1);
    assert.equal(firstStep.steppedTicks, 1);
    assert.equal(peerSims[key].tick, 1);
  }
  mesh.hostNet.leave();

  // 3. MP timeout fallback unblocks all peers at identical agreed startTick
  const timeoutMesh = createIntroMultiplayerMesh({ introTimeoutMs: 35, roomCode: 'MALF-ACCPT' });
  const slowGuest = timeoutMesh.addGuest('guest-slow', 'SlowPeer');
  const timeoutSessions = { host: new MatchIntroSession(), guest: new MatchIntroSession() };
  const timeoutEvents: { host: NetIntroStartPayload[]; guest: NetIntroStartPayload[] } = { host: [], guest: [] };

  timeoutMesh.hostNet.onMatchStart = () => timeoutSessions.host.start({ playIntro: true, isMultiplayer: true });
  slowGuest.onMatchStart = () => timeoutSessions.guest.start({ playIntro: true, isMultiplayer: true });
  timeoutMesh.hostNet.onIntroStart = (p) => {
    timeoutEvents.host.push(p);
    timeoutSessions.host.applyNetIntroStart(p.startTick);
  };
  slowGuest.onIntroStart = (p) => {
    timeoutEvents.guest.push(p);
    timeoutSessions.guest.applyNetIntroStart(p.startTick);
  };

  timeoutMesh.hostNet.launchMatch();
  timeoutSessions.host.skip();
  timeoutMesh.hostNet.notifyIntroReady({ startTick: 0 });
  assert.equal(timeoutEvents.host.length, 0);

  await new Promise((r) => setTimeout(r, 90));
  assert.equal(timeoutEvents.host.length, 1);
  assert.equal(timeoutEvents.guest.length, 1);
  assert.equal(timeoutEvents.host[0].reason, 'timeout');
  assert.equal(timeoutEvents.host[0].timedOut, true);
  assert.equal(timeoutEvents.host[0].startTick, 0);
  assert.equal(timeoutEvents.guest[0].startTick, timeoutEvents.host[0].startTick);
  assert.equal(timeoutSessions.host.simClockHeld, false);
  assert.equal(timeoutSessions.guest.simClockHeld, false);
  timeoutMesh.hostNet.leave();
});

test('Hitches shed excess simulation time at 1x and 2x without a growing backlog', () => {
  for (const speed of [1, 2]) {
    let ticks = 0;
    const mock = { step: () => ticks++ };
    let acc = 0;
    for (let i = 0; i < 100; i++) {
      const step = advanceHeldSimulation({ simClockHeld: false }, mock, acc, 0.25, SIM_DT, speed);
      assert.equal(step.steppedTicks, speed === 2 ? 6 : 4);
      assert.ok(step.accumulator <= SIM_DT);
      acc = step.accumulator;
    }
    assert.equal(ticks, speed === 2 ? 600 : 400);
    assert.equal(
      advanceHeldSimulation({ simClockHeld: false }, mock, acc, 0.25, SIM_DT, speed, undefined, 2).steppedTicks,
      2
    );
  }
});

test('Standard ticks stay on the integer tick clock through 20,000 steps', () => {
  const s = new Simulation({ mapId: 'rustbasin', seed: 1337, enableAI: false });
  for (let i = 0; i < 20000; i++) s.step();
  assert.equal(s.tick, 20000);
  assert.equal(s.time, 20000 * SIM_DT);
}, 120000);
