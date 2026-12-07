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
import { MAP_CATALOG } from '../src/game/config.js';
import { generateMap } from '../src/game/mapGen.js';
import { resolveSkirmishSeed } from '../src/game/map/constants.js';
import { MATCH_INTRO_DURATION_SEC } from '../src/engine/introTimeline.js';

// Phase 6 framing (#27, #103, #111): the intro built as the match builds it, for every spawn of every preset on the
// seed a lobby deploy plays, at 16:9 and 21:9. No frame of the 10 s path holds a rival start, and the last frame is
// the default pose over the player's own start.

const PRESET_IDS = MAP_CATALOG.filter((m) => m.id !== 'procedural').map((m) => m.id);
const ASPECTS: Array<[string, number]> = [
  ['16:9', 16 / 9],
  ['21:9', 21 / 9],
];

test('Framing: every preset spawn at 16:9 and 21:9 keeps each rival start out of frame and ends on the default pose (#111)', () => {
  assert.equal(MATCH_INTRO_DURATION_SEC, 10);
  const failures: string[] = [];
  let spawns = 0;
  let withLandmark = 0;
  for (const mapId of PRESET_IDS) {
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
        let framedAt: number | null = null;
        for (let f = 0; f <= MATCH_INTRO_DURATION_SEC * 30; f++) {
          const p = sampleCameraPath(path, f / 30);
          if (p.pitchDeg !== CAMERA_PATH_FIXED_PITCH_DEG) failures.push(`${mapId}:${si} ${label}: pitch ${p.pitchDeg}`);
          if (!frameExcludesPoints(p.x, p.z, p.height, rivals, { aspect })) {
            framedAt = f / 30;
            break;
          }
        }
        if (framedAt !== null)
          failures.push(`${mapId}:${si} ${label}: a rival start is in frame at ${framedAt.toFixed(2)} s`);
        const end = sampleCameraPath(path, MATCH_INTRO_DURATION_SEC);
        if (end.x !== home.x || end.z !== home.z || end.height !== CAMERA_DEFAULTS.defaultHeight) {
          failures.push(`${mapId}:${si} ${label}: ends at (${end.x}, ${end.z}, ${end.height}), not the default pose`);
        }
      }
    }
  }
  assert.deepEqual(failures, [], failures.join('\n'));
  assert.equal(spawns, 106);
  assert.ok(withLandmark > 0, 'some spawns pass a landmark on the way in');
});
