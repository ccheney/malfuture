import { test } from 'vitest';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MAP_SIZE, TILE_SIZE, WORLD_SIZE } from '../src/engine/math.js';
import { CAMERA_DEFAULTS, RTSCamera } from '../src/engine/camera.js';
import {
  CAMERA_PATH_FIXED_PITCH_DEG,
  applyCameraPathPose,
  buildMatchIntroPath,
  sampleCameraPath,
} from '../src/engine/cameraPath.js';
import { collectVisibleSignageQuads, PROP_SIGNAGE_MOUNTS } from '../src/engine/render/signagePass.js';
import { MAP_CATALOG, SIM_DT } from '../src/game/config.js';
import { Simulation } from '../src/game/simulation.js';
import { generateMap, BIOME, findRoadLinksAtTile } from '../src/game/mapGen.js';
import { DEAD_COLOR_STYLE, SKYLINE_SIGN_PROP_TYPES, isTileInStartViewport } from '../src/game/map/constants.js';
import { PRESET_MAP_THEMES } from '../src/game/map/mapThemes.js';
import { getSceneKitById } from '../src/game/map/sceneKits/index.js';
import { PRESET_MAP_IDS } from '../src/game/reviewPoses.js';
import {
  advanceHeldSimulation,
  clearIntroSettingsMemoryFallback,
  MatchIntroSession,
  resolveMatchCameraPose,
  shouldPlayMatchIntro,
} from '../src/game/introSettings.js';
import { createMatchIntroOverlay } from '../src/ui/matchIntro.js';
import { NetSession, SUPPORTED_COMMAND_LIST } from '../src/net/netSync.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function createDomElementMock(tag = 'div') {
  const classes = new Set();
  const attrs = new Map();
  const styleProps = new Map();
  const el = {
    tagName: tag.toUpperCase(),
    id: '',
    hidden: false,
    textContent: '',
    children: [],
    parentNode: null,
    ownerDocument: null,
    get offsetWidth() {
      return 1280;
    },
    setAttribute(k, v) {
      attrs.set(k, String(v));
    },
    getAttribute(k) {
      return attrs.has(k) ? attrs.get(k) : null;
    },
    appendChild(child) {
      child.parentNode = el;
      el.children.push(child);
      return child;
    },
    removeChild(child) {
      const idx = el.children.indexOf(child);
      if (idx >= 0) el.children.splice(idx, 1);
      child.parentNode = null;
      return child;
    },
    classList: {
      add(...names) {
        for (const n of names) classes.add(n);
      },
      remove(...names) {
        for (const n of names) classes.delete(n);
      },
      toggle(name, force) {
        if (force === undefined) {
          if (classes.has(name)) {
            classes.delete(name);
            return false;
          }
          classes.add(name);
          return true;
        }
        if (force) classes.add(name);
        else classes.delete(name);
        return Boolean(force);
      },
      contains(name) {
        return classes.has(name);
      },
    },
    style: {
      opacity: '',
      backgroundColor: '',
      setProperty(k, v) {
        styleProps.set(k, String(v));
      },
      getPropertyValue(k) {
        return styleProps.get(k) ?? '';
      },
    },
  };
  return el;
}

function selectPlayerDecorationLandmark(mapData, spawnX, spawnZ, enemySpawns) {
  const sites = Array.isArray(mapData?.sceneSites) ? mapData.sceneSites : [];
  if (sites.length === 0) return null;
  const worldSz = (mapData?.size || MAP_SIZE) * TILE_SIZE;
  const midX = worldSz * 0.5;
  const midZ = worldSz * 0.5;
  const toSpawnX = spawnX - midX;
  const toSpawnZ = spawnZ - midZ;
  const spawnDist = Math.hypot(toSpawnX, toSpawnZ);

  let best = null;
  let bestScore = Infinity;
  for (let i = 0; i < sites.length; i++) {
    const s = sites[i];
    if (!s || s.rule || s.hazardKind) continue;
    const sx = typeof s.x === 'number' ? s.x : (s.tx + 0.5) * TILE_SIZE;
    const sz = typeof s.z === 'number' ? s.z : (s.tz + 0.5) * TILE_SIZE;
    if (!Number.isFinite(sx) || !Number.isFinite(sz)) continue;
    if (spawnDist > 12) {
      const dot = (sx - midX) * toSpawnX + (sz - midZ) * toSpawnZ;
      if (dot <= 0) continue;
    }
    const dPlayer = Math.hypot(sx - spawnX, sz - spawnZ);
    let safe = true;
    for (const e of enemySpawns) {
      const dEnemy = Math.hypot(sx - e.x, sz - e.z);
      if (dEnemy < 40 || dPlayer >= dEnemy - 12) {
        safe = false;
        break;
      }
    }
    if (!safe) continue;
    const distPenalty = dPlayer < 12 ? 40 + (12 - dPlayer) : dPlayer;
    const tierBonus = s.tier === 'hero' ? -10 : s.tier === 'major' ? -5 : 0;
    const score = distPenalty + tierBonus;
    if (score < bestScore) {
      bestScore = score;
      best = { x: sx, z: sz, name: s.name, rule: s.rule, hazardKind: s.hazardKind };
    }
  }
  return best;
}

function checkStartViewportReadability(map, spawnIdx) {
  const sp = map.spawns[spawnIdx];
  const size = map.size;
  const spawnX = (sp.tx + 0.5) * TILE_SIZE;
  const spawnZ = (sp.tz + 0.5) * TILE_SIZE;

  // 1. Road link attached to player base + road exits default 16:9 start viewport
  const places = map.worldGraph?.places || [];
  const basePlace = places.find((p) => p.kind === 'base' && Math.hypot(p.tx - sp.tx, p.tz - sp.tz) <= 14);
  const roadLinks = (map.worldGraph?.links || []).filter(
    (l) =>
      basePlace &&
      (l.from === basePlace.id || l.to === basePlace.id) &&
      (l.cls === 'highway' || l.cls === 'arterial' || l.cls === 'track')
  );
  const asphaltLinksAtBase = findRoadLinksAtTile(map.worldGraph, sp.tx, sp.tz, 14);

  const visited = new Set();
  const queue = [];
  for (let dz = -12; dz <= 12; dz++) {
    for (let dx = -12; dx <= 12; dx++) {
      if (dx * dx + dz * dz > 144) continue;
      const rtx = sp.tx + dx;
      const rtz = sp.tz + dz;
      if (rtx < 0 || rtx >= size || rtz < 0 || rtz >= size) continue;
      const idx = rtz * size + rtx;
      if (map.biomes[idx] === BIOME.ASPHALT) {
        visited.add(idx);
        queue.push(idx);
      }
    }
  }
  let roadExitsViewport = false;
  for (let qi = 0; qi < queue.length && !roadExitsViewport; qi++) {
    const idx = queue[qi];
    const tx = idx % size;
    const tz = (idx - tx) / size;
    if (!isTileInStartViewport(sp.tx, sp.tz, tx, tz, 16 / 9)) continue;
    if (tx <= 2 || tx >= size - 3 || tz <= 2 || tz >= size - 3) {
      roadExitsViewport = true;
      break;
    }
    for (let dz = -1; dz <= 1 && !roadExitsViewport; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dz === 0) continue;
        const ntx = tx + dx;
        const ntz = tz + dz;
        if (ntx < 0 || ntx >= size || ntz < 0 || ntz >= size) continue;
        const nIdx = ntz * size + ntx;
        if (map.biomes[nIdx] !== BIOME.ASPHALT) continue;
        if (!isTileInStartViewport(sp.tx, sp.tz, ntx, ntz, 16 / 9)) {
          roadExitsViewport = true;
          break;
        }
        if (!visited.has(nIdx)) {
          visited.add(nIdx);
          queue.push(nIdx);
        }
      }
    }
  }

  // 2. Lit scene / emitter inside start viewport outside 21x21 Yard build-pad
  const outsideYardPad = (tx, tz) => Math.abs(tx - sp.tx) > 10 || Math.abs(tz - sp.tz) > 10;
  const litScene = (map.sceneSites || []).find((s) => {
    if (s.rule || s.hazardKind || s.state === 'abandoned') return false;
    const kit = getSceneKitById(s.kitId);
    if (!kit || !Array.isArray(kit.lights) || kit.lights.length === 0) return false;
    if (!outsideYardPad(s.tx, s.tz)) return false;
    return isTileInStartViewport(sp.tx, sp.tz, s.tx, s.tz, 16 / 9);
  });

  // 3. Skyline/street sign in the start viewport via collectVisibleSignageQuads + prop mounts
  const cam = new RTSCamera({ height: CAMERA_DEFAULTS.defaultHeight });
  cam.jumpTo(spawnX, spawnZ, true);
  const camBounds = {
    minX: spawnX - 64,
    maxX: spawnX + 64,
    minZ: spawnZ - 64,
    maxZ: spawnZ + 64,
  };
  const quads = collectVisibleSignageQuads({
    staticProps: map.props || [],
    waystations: map.waystations || [],
    buildings: [],
    sim: { map, fog: null },
    camBounds,
    camTargetX: spawnX,
    camTargetZ: spawnZ,
    ignoreFog: true,
  });
  const liveViewportQuads = quads.filter((q) => {
    if (q.dead) return false;
    const qtx = Math.floor(q.cx / TILE_SIZE);
    const qtz = Math.floor(q.cz / TILE_SIZE);
    return (
      isTileInStartViewport(sp.tx, sp.tz, qtx, qtz, 16 / 9) || Boolean(cam.worldToScreen(q.cx, q.cy, q.cz, 1600, 900))
    );
  });
  const hasSkylineMountProp = (map.props || []).some((p) => {
    if (!SKYLINE_SIGN_PROP_TYPES.has(p.type)) return false;
    if (p.colorStyle === DEAD_COLOR_STYLE) return false;
    if (!p.stage || !p.stage.startsWith('scene_')) return false;
    const mounts = PROP_SIGNAGE_MOUNTS[p.type];
    if (!mounts || mounts.every((m) => m.dead)) return false;
    const pt = map.worldToTile(p.x, p.z);
    if (!outsideYardPad(pt.tx, pt.tz)) return false;
    return isTileInStartViewport(sp.tx, sp.tz, pt.tx, pt.tz, 16 / 9);
  });

  return {
    hasBasePlace: Boolean(basePlace),
    roadLinksCount: roadLinks.length,
    asphaltLinksCount: asphaltLinksAtBase.length,
    roadExitsViewport,
    litScene: litScene || null,
    liveViewportQuadCount: liveViewportQuads.length,
    hasSkylineMountProp,
  };
}

function createMultiplayerHarness({ introTimeoutMs = 5000 } = {}) {
  const peers = new Map();
  const guests = new Map();
  const wireMessages = [];
  let hostNet = null;

  const hostRoom = {
    localPeerId: 'host-1',
    peers,
    getPeers: () => [...peers.values()],
    getStatus: () => ({ state: 'connected' }),
    getRttMs: () => 8,
    close() {},
    send(peerId, msg) {
      wireMessages.push({ from: 'host-1', to: peerId, msg });
      const g = guests.get(peerId);
      if (g) g.room.onMessage('host-1', msg);
    },
    broadcast(msg) {
      wireMessages.push({ from: 'host-1', to: '*', msg });
      for (const g of guests.values()) g.room.onMessage('host-1', msg);
      return guests.size;
    },
    sendToHost() {
      return false;
    },
  };

  hostNet = new NetSession({ room: hostRoom, callsign: 'Host', introTimeoutMs });
  hostNet.role = 'host';
  hostNet.localTeam = 0;
  hostNet.roomCode = 'MALF-ACCPT';
  hostNet._peerToSlot.set('host-1', 0);
  hostNet.lobbyState = hostNet._buildInitialLobbyState({ playerCount: 3 });

  const addGuest = (peerId, callsign) => {
    let gNet = null;
    const gRoom = {
      localPeerId: peerId,
      peers: new Map(),
      getPeers: () => [{ peerId: 'host-1', callsign: 'Host' }],
      getStatus: () => ({ state: 'connected' }),
      getRttMs: () => 8,
      close() {},
      send() {},
      broadcast() {},
      sendToHost(msg) {
        wireMessages.push({ from: peerId, to: 'host-1', msg });
        hostNet.room.onMessage(peerId, msg);
        return true;
      },
    };
    gNet = new NetSession({ room: gRoom, callsign, introTimeoutMs });
    gNet.role = 'guest';
    gNet.roomCode = 'MALF-ACCPT';
    guests.set(peerId, gNet);
    peers.set(peerId, { peerId, callsign });
    gRoom.onPeerJoined({ peerId: 'host-1' });
    return gNet;
  };

  return { hostNet, addGuest, wireMessages };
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
  for (const [mapId, seed] of [
    ['blackout_megaplex', 7541],
    ['rustbasin', 104729],
  ]) {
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
      sim.map.worldGraph,
      spawnWorld,
      { x: spawnWorld.x, z: spawnWorld.z, height: CAMERA_DEFAULTS.defaultHeight },
      { landmark, enemySpawns, durationSec: 10.0 }
    );

    const cam = new RTSCamera();
    const ruleSites = (sim.map.sceneSites || []).filter((s) => Boolean(s.rule || s.hazardKind));
    assert.ok(ruleSites.length > 0, `${mapId}: fixture expects rule/hazard sites to verify exclusion`);

    // Sample every 60 Hz frame across the full 10-second intro (601 samples)
    for (let frameIdx = 0; frameIdx <= 600; frameIdx++) {
      const tSec = (frameIdx / 600) * introPath.durationSec;
      const sample = sampleCameraPath(introPath, tSec);
      applyCameraPathPose(cam, sample);

      assert.equal(sample.pitchDeg, CAMERA_PATH_FIXED_PITCH_DEG);
      assert.ok(sample.x >= 0 && sample.x <= WORLD_SIZE);
      assert.ok(sample.z >= 0 && sample.z <= WORLD_SIZE);

      const dPlayer = Math.hypot(sample.x - spawnWorld.x, sample.z - spawnWorld.z);
      for (const enemy of enemySpawns) {
        const dEnemy = Math.hypot(sample.x - enemy.x, sample.z - enemy.z);
        assert.ok(
          dPlayer <= dEnemy,
          `${mapId} t=${tSec.toFixed(2)}s: intro path crossed onto enemy side (dPlayer=${dPlayer.toFixed(1)}, dEnemy=${dEnemy.toFixed(1)})`
        );
        assert.ok(
          dEnemy >= 32,
          `${mapId} t=${tSec.toFixed(2)}s: intro path approached enemy base (dEnemy=${dEnemy.toFixed(1)})`
        );
      }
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
  const bodyEl = createDomElementMock('body');
  const appEl = createDomElementMock('div');
  appEl.id = 'app';
  const mockDoc = {
    body: bodyEl,
    createElement: (tag) => createDomElementMock(tag),
    getElementById: (id) => (id === 'app' ? appEl : null),
  };
  appEl.ownerDocument = mockDoc;

  const overlay = createMatchIntroOverlay(appEl);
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

  // 3. Verify main.ts wires immediate skip listeners & intro suppression guards
  const mainSrc = fs.readFileSync(path.join(ROOT, 'src/main.ts'), 'utf8');
  for (const evName of ['pointerdown', 'mousedown', 'click', 'wheel', 'keydown']) {
    assert.ok(
      mainSrc.includes(`window.addEventListener('${evName}', interruptGlideOnUserInput`),
      `src/main.ts must bind ${evName} for instant intro skip`
    );
  }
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
  assert.equal(SUPPORTED_COMMAND_LIST.includes('intro_ready'), false);
  assert.equal(SUPPORTED_COMMAND_LIST.includes('intro_start'), false);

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
  const mesh = createMultiplayerHarness({ introTimeoutMs: 5000 });
  const guest1 = mesh.addGuest('guest-2', 'Wing1');
  const guest2 = mesh.addGuest('guest-3', 'Wing2');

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
  const startPayloads = { host: [], g1: [], g2: [] };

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
  for (const key of ['host', 'g1', 'g2']) {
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

  for (const key of ['host', 'g1', 'g2']) {
    assert.equal(sessions[key].simClockHeld, false);
    const firstStep = advanceHeldSimulation(sessions[key], peerSims[key], 0, SIM_DT, SIM_DT, 1);
    assert.equal(firstStep.steppedTicks, 1);
    assert.equal(peerSims[key].tick, 1);
  }
  mesh.hostNet.leave();

  // 3. MP timeout fallback unblocks all peers at identical agreed startTick
  const timeoutMesh = createMultiplayerHarness({ introTimeoutMs: 35 });
  const slowGuest = timeoutMesh.addGuest('guest-slow', 'SlowPeer');
  const timeoutSessions = { host: new MatchIntroSession(), guest: new MatchIntroSession() };
  const timeoutEvents = { host: [], guest: [] };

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

test('Phase 6 Acceptance [5/5]: 100% of spawns across all 21 preset maps have road link, lit scene, and skyline/street sign in start viewport (#111)', () => {
  const presetCatalog = MAP_CATALOG.filter((m) => m.id !== 'procedural');
  assert.equal(presetCatalog.length, 21, `Expected 21 preset maps in MAP_CATALOG, got ${presetCatalog.length}`);
  assert.equal(PRESET_MAP_IDS.length, 21);
  assert.equal(Object.keys(PRESET_MAP_THEMES).length, 21);

  let totalSpawnsChecked = 0;
  for (const entry of presetCatalog) {
    assert.ok(PRESET_MAP_THEMES[entry.id], `${entry.id}: missing entry in PRESET_MAP_THEMES`);
    const map = generateMap(entry.id);
    assert.ok(map.spawns.length >= 2, `${entry.id}: expected >= 2 spawns`);

    for (let si = 0; si < map.spawns.length; si++) {
      totalSpawnsChecked++;
      const report = checkStartViewportReadability(map, si);
      assert.ok(report.hasBasePlace, `${entry.id} spawn ${si}: missing worldGraph base place`);
      assert.ok(
        report.roadLinksCount >= 1 || report.asphaltLinksCount >= 1,
        `${entry.id} spawn ${si}: missing road link connected to base`
      );
      assert.ok(report.roadExitsViewport, `${entry.id} spawn ${si}: road must exit 16:9 start viewport`);
      assert.ok(report.litScene, `${entry.id} spawn ${si}: missing lit scenic site in start viewport`);
      assert.ok(
        report.liveViewportQuadCount >= 1,
        `${entry.id} spawn ${si}: collectVisibleSignageQuads returned 0 live signs in start viewport`
      );
      assert.ok(
        report.hasSkylineMountProp,
        `${entry.id} spawn ${si}: missing live skyline sign prop in start viewport`
      );
    }
  }
  assert.ok(totalSpawnsChecked >= 66, `Expected >= 66 preset spawns checked, got ${totalSpawnsChecked}`);
});
