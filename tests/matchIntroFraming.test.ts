import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { TILE_SIZE } from '../src/engine/math.js';
import { CAMERA_DEFAULTS } from '../src/engine/camera.js';
import {
  buildMatchIntroPath,
  CAMERA_PATH_FIXED_PITCH_DEG,
  findNearestDecorationLandmark,
  frameExcludesPoints,
  sampleCameraPath,
} from '../src/engine/cameraPath.js';
import { MAPS, SURVIVAL_MAP_BY_ID } from '../src/game/config.js';
import { generateMap } from '../src/game/mapGen.js';
import { resolveSkirmishSeed } from '../src/game/map/constants.js';
import { MATCH_INTRO_DURATION_SEC } from '../src/engine/introTimeline.js';

// Phase 6 framing (#27, #103, #111): the intro built as the match builds it, for every spawn of every preset on the
// seed a lobby deploy plays, at 16:9 and 21:9. No frame of the 10 s path holds a rival start, and the last frame is
// the default pose over the player's own start.

const ASPECTS: Array<[string, number]> = [
  ['16:9', 16 / 9],
  ['21:9', 21 / 9],
];

test('Unexplored scenery cannot steer the opening shot', () => {
  const sceneSites = [
    { x: 80, z: 60, tier: 'hero' },
    { x: 60, z: 84, tier: 'major' },
  ];
  assert.equal(
    findNearestDecorationLandmark({ sceneSites }, 60, 60, [], () => false),
    null
  );
  assert.equal(findNearestDecorationLandmark({ sceneSites }, 60, 60, [], (x) => x === 60)?.z, 84);
});

test('Framing: every map at 16:9 and 21:9 has a smooth approach, no rival starts and an exact landing (#111)', () => {
  assert.equal(MATCH_INTRO_DURATION_SEC, 10);
  const failures: string[] = [];
  let spawns = 0;
  let withLandmark = 0;
  for (const mapId of Object.keys(MAPS)) {
    const map = generateMap(mapId, resolveSkirmishSeed(mapId, {}));
    const starts = map.spawns.map((sp) => ({
      x: (sp.tx + 0.5) * TILE_SIZE,
      z: (sp.tz + 0.5) * TILE_SIZE,
    }));
    for (let si = 0; si < starts.length; si++) {
      spawns++;
      const home = starts[si];
      const rivals = starts.filter((_, i) => i !== si);
      const landmark = findNearestDecorationLandmark(map, home.x, home.z, rivals);
      if (landmark) withLandmark++;
      const defaultPose = {
        x: home.x,
        z: home.z,
        height: CAMERA_DEFAULTS.defaultHeight,
        pitchDeg: 48,
      };
      for (const [label, aspect] of ASPECTS) {
        const path = buildMatchIntroPath(map.worldGraph, home, defaultPose, {
          landmark,
          enemySpawns: rivals,
          durationSec: MATCH_INTRO_DURATION_SEC,
          aspect,
        });
        // Siege Protocol defenders share a starting plateau and can be in each other's final view.
        const enemies = SURVIVAL_MAP_BY_ID[mapId] ? [] : rivals;
        const fps = 60;
        let prev = sampleCameraPath(path, 0);
        let before = prev;
        let distance = Math.hypot(prev.x - home.x, prev.z - home.z);
        assert.ok(distance > 1, `${mapId}:${si} ${label}: motionless start`);
        for (let f = 1; f <= MATCH_INTRO_DURATION_SEC * fps; f++) {
          const p = sampleCameraPath(path, f / fps);
          if (p.pitchDeg !== CAMERA_PATH_FIXED_PITCH_DEG) failures.push(`${mapId}:${si} ${label}: pitch ${p.pitchDeg}`);
          const nextDist = Math.hypot(p.x - home.x, p.z - home.z);
          // A jump in direction can keep speed constant. Bound the vector acceleration,
          // including zoom, across every previous keyframe and at the two stationary holds.
          const acceleration =
            fps *
            fps *
            Math.hypot(
              p.x - 2 * prev.x + before.x,
              p.z - 2 * prev.z + before.z,
              p.height - 2 * prev.height + before.height
            );
          if (nextDist > distance + 1e-6 || acceleration > 15) {
            failures.push(
              `${mapId}:${si} ${label} frame ${f}: distance ${distance} to ${nextDist}, acceleration ${acceleration}`
            );
            break;
          }
          if (!frameExcludesPoints(p.x, p.z, p.height, enemies, { aspect })) {
            failures.push(`${mapId}:${si} ${label}: a rival start is in frame at ${(f / fps).toFixed(2)} s`);
            break;
          }
          before = prev;
          prev = p;
          distance = nextDist;
        }
        const end = sampleCameraPath(path, MATCH_INTRO_DURATION_SEC);
        if (end.x !== home.x || end.z !== home.z || end.height !== CAMERA_DEFAULTS.defaultHeight) {
          failures.push(`${mapId}:${si} ${label}: ends at (${end.x}, ${end.z}, ${end.height}), not the default pose`);
        }
      }
    }
  }
  assert.deepEqual(failures, [], failures.join('\n'));
  assert.equal(spawns, 138);
  assert.ok(withLandmark > 0, 'some spawns pass a landmark on the way in');
});
