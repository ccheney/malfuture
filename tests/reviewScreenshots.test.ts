import { test } from 'vite-plus/test';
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
  computeSceneReviewPoses,
  getSpawnYardCenter,
} from '../src/dev/reviewPoses.js';
import { applyReviewPoseToCamera, parseReviewUrlParams } from '../src/dev/reviewMode.js';
import type { GeneratedMap } from './mapRenderBatchHelpers.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('PRESET_MAP_IDS covers all 21 preset maps and excludes procedural', () => {
  const expected = MAP_CATALOG.filter((m) => m.id !== 'procedural').map((m) => m.id);
  assert.equal(PRESET_MAP_IDS.length, 27);
  assert.deepEqual([...PRESET_MAP_IDS], expected);
  assert.ok(!PRESET_MAP_IDS.includes('procedural'));
});

function expectedStructures(map: GeneratedMap): string[] {
  const out: string[] = [];
  if ((map.tunnels || []).length > 0) out.push('structure_tunnel_portal');
  if ((map.props || []).some((p) => p.type === 'pipeBridge')) out.push('structure_pipe_bridge');
  if (map.severedOverpass) out.push('structure_severed_overpass');
  return out;
}

test('computeReviewPoses produces deterministic overview, per-spawn, outskirts and structure poses across all 21 presets', () => {
  const seenStructures = new Set<string>();
  for (const mapId of PRESET_MAP_IDS) {
    const mapA = generateMap(mapId);
    const mapB = generateMap(mapId);
    const posesA = computeReviewPoses(mapA);
    const posesB = computeReviewPoses(mapB);

    assert.deepEqual(posesA, posesB, `${mapId}: poses must be identical across runs`);
    assert.equal(
      posesA.length,
      1 + mapA.spawns.length + 3 + expectedStructures(mapA).length,
      `${mapId}: expected 1 overview + ${mapA.spawns.length} spawns + 3 outskirts + structure close-ups`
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

    const outskirts = posesA.slice(1 + mapA.spawns.length, 4 + mapA.spawns.length);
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

    const structures = posesA.slice(4 + mapA.spawns.length);
    assert.deepEqual(
      structures.map((p) => p.id),
      expectedStructures(mapA),
      `${mapId}: one structure close-up per structure on the map`
    );
    const tileSize = mapA.worldSize / mapA.size;
    for (const p of structures) {
      assert.equal(p.kind, 'structure');
      assert.equal(p.height, REVIEW_OUTSKIRTS_HEIGHT);
      let fx: number;
      let fz: number;
      if (p.id === 'structure_tunnel_portal') {
        const tun0 = mapA.tunnels![0] as { ax?: number; az?: number; tx?: number; tz?: number };
        fx = ((tun0.ax ?? tun0.tx ?? 0) + 0.5) * tileSize;
        fz = ((tun0.az ?? tun0.tz ?? 0) + 0.5) * tileSize;
      } else if (p.id === 'structure_pipe_bridge') {
        const m = Math.min(24, mapA.worldSize * 0.12);
        const pbs = mapA.props.filter((pr) => pr.type === 'pipeBridge');
        const pb =
          pbs.find((pr) => pr.x >= m && pr.x <= mapA.worldSize - m && pr.z >= m && pr.z <= mapA.worldSize - m) ??
          pbs[0];
        fx = pb.x;
        fz = pb.z;
      } else {
        fx = (mapA.severedOverpass!.tx + 0.5) * tileSize;
        fz = (mapA.severedOverpass!.tz + 0.5) * tileSize;
      }
      assert.ok(Math.hypot(p.x - fx, p.z - fz) < 2 * tileSize, `${mapId}: ${p.id} must frame its structure`);
    }
    for (const id of expectedStructures(mapA)) seenStructures.add(id);
  }
  for (const id of ['structure_tunnel_portal', 'structure_pipe_bridge', 'structure_severed_overpass']) {
    assert.ok(seenStructures.has(id), `at least one preset must have a ${id} pose`);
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
  const mainSrc = fs.readFileSync(path.join(ROOT, 'src/app/mount.ts'), 'utf8');
  assert.ok(
    mainSrc.includes('import.meta.env.DEV ? parseReviewUrlParams'),
    'URL param parsing must be gated behind import.meta.env.DEV'
  );
  assert.ok(
    mainSrc.includes('...(import.meta.env.DEV\n      ? {\n          review:'),
    'window.__MALFUTURE__.review must be gated behind import.meta.env.DEV'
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

test('computeSceneReviewPoses frames a hero kit, an objective kit and a spur joining its road on every preset (#22)', () => {
  for (const mapId of PRESET_MAP_IDS) {
    const map = generateMap(mapId);
    const poses = computeSceneReviewPoses(map);
    assert.deepEqual(poses, computeSceneReviewPoses(generateMap(mapId)), `${mapId}: scene poses must repeat`);
    assert.deepEqual(
      poses.map((p) => p.id),
      ['scene_hero', 'scene_objective', 'scene_spur'],
      `${mapId}: expected the three scene close-ups`
    );
    const tileSize = map.worldSize / map.size;
    const near = (p: { x: number; z: number }, tx: number, tz: number, reach: number): boolean =>
      Math.hypot(p.x - (tx + 0.5) * tileSize, p.z - (tz + 0.5) * tileSize) < reach;
    const byId = Object.fromEntries(poses.map((p) => [p.id, p]));
    for (const p of poses) {
      assert.equal(p.kind, 'scene');
      assert.equal(p.height, REVIEW_OUTSKIRTS_HEIGHT);
      assert.equal(p.timeOfDay, REVIEW_NIGHT_TIME_OF_DAY);
    }
    const sites = map.sceneSites ?? [];
    assert.ok(
      sites.some((s) => !s.rule && s.tier === 'hero' && near(byId.scene_hero, s.tx, s.tz, 2 * tileSize)),
      `${mapId}: scene_hero must frame a hero scenic site`
    );
    assert.ok(
      sites.some((s) => s.rule && s.propIds.length > 0 && near(byId.scene_objective, s.tx, s.tz, 2 * tileSize)),
      `${mapId}: scene_objective must frame an objective kit with props`
    );
    const links = new Map(map.worldGraph.links.map((l) => [l.id, l]));
    assert.ok(
      sites.some((s) => {
        const l = s.rule || s.spurLinkId === null ? null : links.get(s.spurLinkId);
        if (!l) return false;
        const reach = Math.hypot(l.path[0][0] - s.tx, l.path[0][1] - s.tz) * 0.5 * tileSize + 2 * tileSize;
        return near(byId.scene_spur, l.path[0][0], l.path[0][1], reach) && near(byId.scene_spur, s.tx, s.tz, reach);
      }),
      `${mapId}: scene_spur must frame a spur between its road end and its site`
    );
  }
  // computeReviewPoses itself is unchanged: review mode appends the scene poses after it.
  const map = generateMap(PRESET_MAP_IDS[0]);
  assert.ok(computeReviewPoses(map).every((p) => p.kind !== 'scene'));
});
