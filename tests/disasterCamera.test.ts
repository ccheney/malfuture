import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { WORLD_SIZE } from '../src/engine/math.js';
import {
  ORBITAL_CRASH_CAMERA_HEIGHT,
  beginDisasterCameraPose,
  orbitalCrashCameraFocus,
  resolveDisasterCameraTakeover,
  stepDisasterCameraPose,
} from '../src/engine/disasterCamera.js';
import { SIM_DT } from '../src/game/config.js';
import { generateMap } from '../src/game/mapGen.js';
import { Simulation } from '../src/game/simulation.js';

const MAIN_SRC = readFileSync(new URL('../src/app/frameLoop.ts', import.meta.url), 'utf8');

function makeSim(gameMode: 'siege_protocol' | 'skirmish', seed = 2026): Simulation {
  const map = generateMap('quadrant_megaplex', seed);
  return new Simulation(map, {
    enableAI: false,
    seed,
    ...(gameMode === 'siege_protocol'
      ? {
          gameMode,
          siegeConfig: {
            variant: 'endless',
            difficulty: 'standard',
            defeatRule: 'essential',
            graceSec: 1,
          },
        }
      : {}),
  });
}

function takeoverOf(sim: Simulation) {
  return resolveDisasterCameraTakeover(sim.disasters, {
    gameOver: Boolean(sim.gameOver),
    worldSize: WORLD_SIZE,
  });
}

interface ActiveOrbitalCrashLike {
  type?: string;
  phase?: string;
  skipCinematic?: boolean;
  timeLeft: number;
  elapsed: number;
  wx: number;
  wz: number;
  freighterPos?: { progress: number } | null;
  corridorStart?: { x: number; z: number } | null;
  corridorEnd?: { x: number; z: number } | null;
}

/** The takeover a guest resolves from the disaster state the host sends. */
function guestTakeoverOf(sim: Simulation) {
  const packed = JSON.parse(JSON.stringify(sim.disasters.packNet!()));
  return resolveDisasterCameraTakeover(packed, { gameOver: false, worldSize: WORLD_SIZE });
}

function makeCamera() {
  return {
    targetX: 60,
    targetZ: 300,
    goalTargetX: 60,
    goalTargetZ: 300,
    height: 48,
    goalHeight: 48,
    yaw: 0.4,
    goalYaw: 0.4,
    minHeight: 18,
    maxHeight: 110,
    worldMin: 4,
    worldMax: WORLD_SIZE - 4,
  };
}

test('Siege Dreadnought Fall takes the camera through its impact phase without locking commands', () => {
  const sim = makeSim('siege_protocol', 6201);
  const ws = sim.waveSurvival as unknown as {
    triggerWaveEvent(kind: string, opts?: Record<string, unknown>): boolean;
  };
  assert.equal(ws.triggerWaveEvent('orbital_crash', { force: true }), true);
  const d = sim.disasters.activeDisaster as unknown as ActiveOrbitalCrashLike;
  assert.equal(d?.type, 'orbital_crash');
  assert.equal(d.skipCinematic, true, 'Siege still fires the crash without the sim cinematic');

  // Warning phase: the reticle shows, the camera stays with the player
  assert.equal(d.phase, 'warning');
  assert.equal(takeoverOf(sim), null, 'no takeover during the warning');
  let guard = 0;
  while (d.phase === 'warning' && guard++ < 400) sim.step(SIM_DT);
  assert.equal(d.phase, 'impact');

  let sawDescent = false;
  let sawCrater = false;
  guard = 0;
  while (sim.disasters.activeDisaster === (d as unknown) && d.phase === 'impact' && d.timeLeft > 0 && guard++ < 400) {
    assert.equal(sim.isCinematicLocked(), false, 'Siege keeps commands live (wave-synced disasters never hard-lock)');
    assert.equal(sim.disasters.cinematic, null, 'no sim cinematic state in Siege');
    const t = takeoverOf(sim)!;
    assert.ok(t, `camera taken at impact elapsed ${d.elapsed.toFixed(2)}s`);
    assert.equal(t.mode, 'camera');
    assert.equal(t.kind, 'orbital_crash');
    assert.equal(t.targetHeight, ORBITAL_CRASH_CAMERA_HEIGHT);
    assert.match(t.subtitle, /CAMERA LOCKED/);
    assert.doesNotMatch(t.subtitle, /COMMANDS LOCKED/);
    if (d.freighterPos) {
      sawDescent = true;
      const prog = Math.pow(d.freighterPos.progress, 1.35);
      const frac = 0.45 + 0.55 * prog;
      const ex = d.corridorStart!.x + (d.corridorEnd!.x - d.corridorStart!.x) * frac;
      const ez = d.corridorStart!.z + (d.corridorEnd!.z - d.corridorStart!.z) * frac;
      assert.ok(Math.abs(t.focusX - ex) < 1e-6 && Math.abs(t.focusZ - ez) < 1e-6, 'focus follows the falling hulk');
    } else {
      sawCrater = true;
      assert.ok(Math.abs(t.focusX - d.wx) < 1e-6 && Math.abs(t.focusZ - d.wz) < 1e-6, 'focus on the crater');
    }
    // packNet rounds timeLeft to 0.01 s, so a guest lets go up to one tick before the host does
    if (d.timeLeft >= 0.005) {
      const g = guestTakeoverOf(sim)!;
      assert.ok(g, 'a guest takes the camera from the packed disaster state');
      assert.equal(g.mode, 'camera');
      assert.ok(
        Math.abs(g.focusX - t.focusX) < 0.06 && Math.abs(g.focusZ - t.focusZ) < 0.06,
        'guest sees the host shot'
      );
    }
    sim.step(SIM_DT);
  }
  assert.ok(sawDescent, 'camera watched the descent');
  assert.ok(sawCrater, 'camera watched the impact');

  guard = 0;
  while (sim.disasters.activeDisaster && guard++ < 400) sim.step(SIM_DT);
  assert.equal(takeoverOf(sim), null, 'camera released once the crash ends');
  assert.equal(sim.isCinematicLocked(), false);
});

test('skirmish Dreadnought Fall keeps the hard cinematic, and the derived track matches its focus', () => {
  const sim = makeSim('skirmish', 4242);
  sim.disasters.triggerDisaster!('orbital_crash', { skipWarning: true });
  const d = sim.disasters.activeDisaster as unknown as ActiveOrbitalCrashLike;
  assert.equal(d?.phase, 'impact');
  let ticks = 0;
  while (sim.disasters.cinematic && ticks++ < 400) {
    const cin = sim.disasters.cinematic;
    const t = takeoverOf(sim)!;
    assert.equal(sim.isCinematicLocked(), true);
    assert.equal(t?.mode, 'cinematic');
    assert.equal(t.focusX, cin.focusX);
    assert.equal(t.focusZ, cin.focusZ);
    assert.match(t.subtitle, /ALL COMMANDS LOCKED/);
    // The camera-only track (used where the sim runs no cinematic) is the sim's own track
    if (ticks > 1 && d.phase === 'impact') {
      const f = orbitalCrashCameraFocus(d)!;
      assert.ok(Math.abs(f.x - cin.focusX) < 1e-6 && Math.abs(f.z - cin.focusZ) < 1e-6, `tick ${ticks}`);
    }
    sim.step(SIM_DT);
  }
  assert.ok(ticks > 100, 'cinematic ran for the impact phase');
});

test('no takeover once the match is over', () => {
  const sim = makeSim('siege_protocol', 6202);
  const ws = sim.waveSurvival as unknown as {
    triggerWaveEvent(kind: string, opts?: Record<string, unknown>): boolean;
  };
  ws.triggerWaveEvent('orbital_crash', { force: true, wx: 200, wz: 200 });
  let guard = 0;
  while (sim.disasters.activeDisaster?.phase === 'warning' && guard++ < 400) sim.step(SIM_DT);
  assert.ok(takeoverOf(sim));
  assert.equal(resolveDisasterCameraTakeover(sim.disasters, { gameOver: true, worldSize: WORLD_SIZE }), null);
  assert.equal(resolveDisasterCameraTakeover(null), null);
});

test('takeover pose pins the camera against player input, paused or not', () => {
  const camera = makeCamera();
  const takeover = {
    mode: 'camera' as const,
    kind: 'orbital_crash',
    label: 'DREADNOUGHT FALL',
    subtitle: '',
    focusX: 220,
    focusZ: 240,
    targetHeight: ORBITAL_CRASH_CAMERA_HEIGHT,
  };
  const pose = beginDisasterCameraPose(camera);
  for (let i = 0; i < 10; i++) {
    // A pan, a zoom, a turn and a jump arrive between frames
    camera.goalTargetX += 40;
    camera.goalTargetZ -= 25;
    camera.goalHeight = 20;
    camera.goalYaw += 0.5;
    camera.targetX = 5;
    stepDisasterCameraPose(pose, takeover, camera, 1 / 60, true);
    assert.equal(camera.targetX, pose.x);
    assert.equal(camera.goalTargetX, pose.x);
    assert.equal(camera.targetZ, pose.z);
    assert.equal(camera.goalTargetZ, pose.z);
    assert.equal(camera.height, pose.height);
    assert.equal(camera.goalHeight, pose.height);
    assert.equal(camera.goalYaw, 0.4, 'heading held');
  }
  // Paused: the pose holds still, and input still cannot move the view
  const held = { x: pose.x, z: pose.z, h: pose.height };
  camera.goalTargetX = 9;
  camera.targetZ = 9;
  stepDisasterCameraPose(pose, takeover, camera, 1 / 60, false);
  assert.deepEqual([pose.x, pose.z, pose.height], [held.x, held.z, held.h]);
  assert.equal(camera.goalTargetX, held.x);
  assert.equal(camera.targetZ, held.z);
  for (let i = 0; i < 240; i++) stepDisasterCameraPose(pose, takeover, camera, 1 / 60, true);
  assert.ok(Math.abs(camera.targetX - 220) < 0.01 && Math.abs(camera.targetZ - 240) < 0.01, 'settles on the crash');
  assert.ok(Math.abs(camera.height - ORBITAL_CRASH_CAMERA_HEIGHT) < 0.01);
});

test('main.ts drives the takeover after input and keeps player locks in a camera-only takeover', () => {
  assert.match(MAIN_SRC, /const activeCin = resolveDisasterCameraTakeover\(live\.sim\?\.disasters,/);
  assert.match(
    MAIN_SRC,
    /live\.input\.update\(rawDt\);\s*if \(activeCin\) \{[\s\S]{0,400}stepDisasterCameraPose\(live\.disasterCameraPose, activeCin, camera, rawDt, takeoverRunning\)/
  );
  assert.match(
    MAIN_SRC,
    /if \(activeCin\.mode === 'cinematic'\) \{\s*live\.input\.releaseLocks\?\.\(\);\s*live\.input\.resetInputState\?\.\(\);/
  );
  assert.doesNotMatch(
    MAIN_SRC,
    /sim\?\.disasters\?\.cinematic/,
    'the frame loop reads the takeover, not the raw cinematic'
  );
});

test('the cinematic follows the hull above the terrain and settles on the crater after touchdown', () => {
  const camera = { ...makeCamera(), focusElevation: 0, reducedMotion: false };
  const pose = beginDisasterCameraPose(camera);
  const flight = { progress: 0.4, x: 133, y: 74, z: 127 };
  const takeover = resolveDisasterCameraTakeover({
    activeDisaster: { type: 'orbital_crash', phase: 'impact', wx: 200, wz: 210, timeLeft: 5, freighterPos: flight },
  });
  assert.ok(takeover);
  for (let i = 0; i < 100; i++) stepDisasterCameraPose(pose, takeover, camera, 1 / 60, true);
  assert.ok(Math.abs(camera.focusElevation - flight.y) < 0.01);
  assert.ok(Math.abs(camera.targetX - flight.x) < 0.02);
  const frozen = camera.focusElevation;
  const landing = { ...takeover, flight: null };
  stepDisasterCameraPose(pose, landing, camera, 1 / 60, false);
  assert.equal(camera.focusElevation, frozen);
  for (let i = 0; i < 100; i++) stepDisasterCameraPose(pose, landing, camera, 1 / 60, true);
  assert.ok(camera.focusElevation < 0.01);
  const reduced = { ...camera, reducedMotion: true, focusElevation: 0 };
  stepDisasterCameraPose(beginDisasterCameraPose(reduced), takeover, reduced, 0.1, true);
  assert.equal(reduced.focusElevation, 0);
});
