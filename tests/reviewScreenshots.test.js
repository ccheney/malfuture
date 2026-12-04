import { test } from 'vitest';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CAMERA_DEFAULTS, RTSCamera } from '../src/engine/camera.js';
import { MAP_CATALOG } from '../src/game/config.js';
import { generateMap } from '../src/game/mapGen.js';
import {
  PRESET_MAP_IDS,
  REVIEW_NIGHT_TIME_OF_DAY,
  REVIEW_OUTSKIRTS_HEIGHT,
  computeReviewPoses,
  getSpawnYardCenter,
} from '../src/game/reviewPoses.js';
import { applyReviewPoseToCamera, parseReviewUrlParams } from '../src/dev/reviewMode.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('PRESET_MAP_IDS covers all 21 preset maps and excludes procedural', () => {
  const expected = MAP_CATALOG.filter((m) => m.id !== 'procedural').map((m) => m.id);
  assert.equal(PRESET_MAP_IDS.length, 21);
  assert.deepEqual([...PRESET_MAP_IDS], expected);
  assert.ok(!PRESET_MAP_IDS.includes('procedural'));
});

test('computeReviewPoses produces deterministic overview, per-spawn, and outskirts poses across all 21 presets', () => {
  for (const mapId of PRESET_MAP_IDS) {
    const mapA = generateMap(mapId, 1337);
    const mapB = generateMap(mapId, 1337);
    const posesA = computeReviewPoses(mapA);
    const posesB = computeReviewPoses(mapB);

    assert.deepEqual(posesA, posesB, `${mapId}: poses must be identical across runs`);
    assert.equal(
      posesA.length,
      1 + mapA.spawns.length + 3,
      `${mapId}: expected 1 overview + ${mapA.spawns.length} spawns + 3 outskirts`
    );

    const overview = posesA[0];
    assert.equal(overview.id, 'night_overview');
    assert.equal(overview.kind, 'night_overview');
    assert.equal(overview.x, mapA.worldSize * 0.5);
    assert.equal(overview.z, mapA.worldSize * 0.5);
    assert.equal(overview.height, CAMERA_DEFAULTS.maxHeight);
    assert.equal(overview.timeOfDay, REVIEW_NIGHT_TIME_OF_DAY);

    for (let i = 0; i < mapA.spawns.length; i++) {
      const spPose = posesA[1 + i];
      const expectedCenter = getSpawnYardCenter(mapA.spawns[i], mapA.size, mapA.worldSize / mapA.size);
      assert.equal(spPose.id, `spawn_${i}`);
      assert.equal(spPose.kind, 'spawn');
      assert.equal(spPose.x, expectedCenter.x);
      assert.equal(spPose.z, expectedCenter.z);
      assert.equal(spPose.height, CAMERA_DEFAULTS.defaultHeight);
      assert.equal(spPose.timeOfDay, REVIEW_NIGHT_TIME_OF_DAY);
    }

    const outskirts = posesA.slice(1 + mapA.spawns.length);
    assert.equal(outskirts.length, 3);
    for (let i = 0; i < outskirts.length; i++) {
      const p = outskirts[i];
      assert.equal(p.id, `outskirts_${i}`);
      assert.equal(p.kind, 'outskirts');
      assert.equal(p.height, REVIEW_OUTSKIRTS_HEIGHT);
      assert.equal(p.timeOfDay, REVIEW_NIGHT_TIME_OF_DAY);
      assert.ok(p.x >= 20 && p.x <= mapA.worldSize - 20, `${mapId} outskirts_${i} x out of bounds: ${p.x}`);
      assert.ok(p.z >= 20 && p.z <= mapA.worldSize - 20, `${mapId} outskirts_${i} z out of bounds: ${p.z}`);
    }
  }
});

test('parseReviewUrlParams and applyReviewPoseToCamera behave deterministically', () => {
  assert.equal(parseReviewUrlParams(''), null);
  assert.equal(parseReviewUrlParams('?map=rustbasin'), null);
  assert.equal(parseReviewUrlParams('?review=0&map=rustbasin'), null);

  const parsed = parseReviewUrlParams('?review=1&map=blackout_megaplex&seed=1337&tod=0.85&pose=spawn_1&hud=0');
  assert.deepEqual(parsed, {
    enabled: true,
    mapId: 'blackout_megaplex',
    seed: 1337,
    timeOfDay: 0.85,
    pose: 'spawn_1',
    hideHud: true,
  });

  const cam = new RTSCamera();
  const rendererMock = { _shadowDirty: false };
  applyReviewPoseToCamera(
    cam,
    {
      id: 'outskirts_0',
      kind: 'outskirts',
      label: 'Outskirts',
      x: 123.5,
      z: 245.25,
      height: 30,
      yawDeg: 45,
      timeOfDay: 0.85,
    },
    rendererMock
  );

  assert.equal(cam.targetX, 123.5);
  assert.equal(cam.goalTargetX, 123.5);
  assert.equal(cam.targetZ, 245.25);
  assert.equal(cam.goalTargetZ, 245.25);
  assert.equal(cam.height, 30);
  assert.equal(cam.goalHeight, 30);
  assert.equal(rendererMock._shadowDirty, true);
});

test('Dev review URL hook and API are strictly gated behind import.meta.env.DEV in main.ts', () => {
  const mainSrc = fs.readFileSync(path.join(ROOT, 'src/main.ts'), 'utf8');
  assert.ok(
    mainSrc.includes('import.meta.env.DEV ? parseReviewUrlParams'),
    'URL param parsing must be gated behind import.meta.env.DEV'
  );
  assert.ok(
    mainSrc.includes('...(import.meta.env.DEV\n      ? {\n          review:'),
    'window.__POSTFLESH__.review must be gated behind import.meta.env.DEV'
  );
  assert.ok(
    mainSrc.includes('if (import.meta.env.DEV && devReviewUrlOpts?.enabled)'),
    'Review auto-boot must be gated behind import.meta.env.DEV'
  );
});

test('Review screenshot output folder is git-ignored and the manifest claims no pixel hash', () => {
  const gitignore = fs.readFileSync(path.resolve(process.cwd(), '.gitignore'), 'utf8');
  assert.ok(gitignore.split(/\r?\n/).includes('.review-screenshots/'), '.review-screenshots/ must be git-ignored');
  const tool = fs.readFileSync(path.resolve(process.cwd(), 'tools/capture-review-screenshots.mjs'), 'utf8');
  assert.match(tool, /path\.resolve\(ROOT, '\.review-screenshots'\)/, 'default output stays in the ignored folder');
  assert.doesNotMatch(tool, /sha256|createHash/, 'animated frames differ by bytes, so the manifest stores no hash');
});
