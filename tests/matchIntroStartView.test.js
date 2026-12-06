import { test } from 'vitest';
import assert from 'node:assert/strict';
import { TILE_SIZE } from '../src/engine/math.js';
import { MAP_CATALOG } from '../src/game/config.js';
import { Simulation } from '../src/game/simulation.js';
import { generateMap, BIOME, findRoadLinksAtTile } from '../src/game/mapGen.js';
import { auditMap } from '../src/game/map/mapAudit.js';
import {
  isTileInStartViewport,
  resolveMapSeed,
  resolveSkirmishSeed,
  SKYLINE_SIGN_PROP_TYPES,
} from '../src/game/map/constants.js';
import { SCENE_BASE_KEEPOUT_RADIUS } from '../src/game/map/sceneComposer.js';
import { getSceneKitById } from '../src/game/map/sceneKits/index.js';

// Phase 6 acceptance, start viewports (#111): every preset spawn's default 16:9 frame, on the seed a lobby
// deploy plays and under the fog the player has at tick 0, when the intro hands over.

const PRESET_IDS = MAP_CATALOG.filter((m) => m.id !== 'procedural').map((m) => m.id);

// Spawns whose #81 start-view sign (a lit scene's skyline sign beyond the 18-tile base stand-off) is in the frame
// but on a tile the opening reveal leaves unexplored, so the sign is not drawn at hand-over. The opening reveal is
// a 20-tile circle round the spawn, so only signs in the 18 to 20 tile ring start explored. Measured at the played
// seeds; the list must match exactly. The cover field hosts (#112) shift the scene draw, so the lit sites at
// triad_foundry:1, slag_delta:2, spire_citadel_hex:0 and shattered_causeway:0 now stand 20 to 25 tiles out and
// joined the list (45 explored at hand-over before #112, 41 since; 39 after #224 fixes vitrix_basin:0
// start-view symmetry and restores nomad_badlands:1 viaduct routing).
const START_VIEW_SIGN_FOGGED_AT_TICK_0 = [
  'bridgehead:0',
  'triad_foundry:1',
  'slag_delta:1',
  'slag_delta:2',
  'quadrant_megaplex:0',
  'quadrant_megaplex:3',
  'fourway_overpass:0',
  'fourway_overpass:1',
  'fourway_overpass:2',
  'vitrix_basin:0',
  'vitrix_basin:1',
  'vitrix_basin:2',
  'vitrix_basin:3',
  'six_sector_ring:2',
  'spire_citadel_hex:0',
  'spire_citadel_hex:1',
  'spire_citadel_hex:2',
  'spire_citadel_hex:5',
  'orbital_graveyard:2',
  'maglev_ringline:0',
  'shattered_causeway:0',
  'shattered_causeway:1',
  'resonator_spire:3',
  'resonator_spire:5',
  'blackout_megaplex:0',
  'neon_undercity:3',
  'nomad_badlands:1',
  'nomad_badlands:5',
];

/** Skyline sign tiles of lit scene sites that are not abandoned, overgrown or ruined (the #81 audit's rule). */
function startViewSignTiles(map) {
  const ids = new Set();
  for (const site of map.sceneSites || []) {
    if (site.rule || site.hazardKind) continue;
    if (site.state === 'abandoned' || site.state === 'overgrown' || site.state === 'ruined') continue;
    if ((getSceneKitById(site.kitId)?.lights.length ?? 0) === 0) continue;
    for (const id of site.propIds) ids.add(id);
  }
  return map.props
    .filter((p) => ids.has(p.id) && SKYLINE_SIGN_PROP_TYPES.has(p.type))
    .map((p) => ({ tx: Math.floor(p.x / TILE_SIZE), tz: Math.floor(p.z / TILE_SIZE) }));
}

/** True when the asphalt within 12 tiles of the spawn runs, connected, out of the spawn's 16:9 start frame. */
function roadLeavesStartFrame(map, sp) {
  const size = map.size;
  const visited = new Set();
  const queue = [];
  for (let dz = -12; dz <= 12; dz++) {
    for (let dx = -12; dx <= 12; dx++) {
      if (dx * dx + dz * dz > 144) continue;
      const tx = sp.tx + dx;
      const tz = sp.tz + dz;
      if (tx < 0 || tx >= size || tz < 0 || tz >= size) continue;
      const idx = tz * size + tx;
      if (map.biomes[idx] === BIOME.ASPHALT) {
        visited.add(idx);
        queue.push(idx);
      }
    }
  }
  for (let qi = 0; qi < queue.length; qi++) {
    const idx = queue[qi];
    const tx = idx % size;
    const tz = (idx - tx) / size;
    if (!isTileInStartViewport(sp.tx, sp.tz, tx, tz)) continue;
    if (tx <= 2 || tx >= size - 3 || tz <= 2 || tz >= size - 3) return true;
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dz === 0) continue;
        const ntx = tx + dx;
        const ntz = tz + dz;
        if (ntx < 0 || ntx >= size || ntz < 0 || ntz >= size) continue;
        const nIdx = ntz * size + ntx;
        if (map.biomes[nIdx] !== BIOME.ASPHALT) continue;
        if (!isTileInStartViewport(sp.tx, sp.tz, ntx, ntz)) return true;
        if (!visited.has(nIdx)) {
          visited.add(nIdx);
          queue.push(nIdx);
        }
      }
    }
  }
  return false;
}

test('Phase 6 Acceptance [5/5]: start viewports on the played seed: a road out of every frame, the #81 lit skyline sign at 67 of 77 spawns and explored at tick 0 at 39 (#111, #112, #224)', () => {
  assert.equal(PRESET_IDS.length, 21);
  const failures = [];
  const fogged = [];
  let spawns = 0;
  let served = 0;
  let seenAtTick0 = 0;
  for (const mapId of PRESET_IDS) {
    // The seed a default lobby deploy plays is the one the lobby card draws (#7 of the first review)
    const seed = resolveSkirmishSeed(mapId, {});
    assert.equal(seed, resolveMapSeed(mapId), `${mapId}: the lobby card and the match use one seed`);
    const map = generateMap(mapId, seed);
    assert.equal(map.seed, seed);
    // Audit before any Simulation takes the map
    const auditFilled = auditMap(map).startViewSpawnsFilled;
    const keep2 = SCENE_BASE_KEEPOUT_RADIUS * SCENE_BASE_KEEPOUT_RADIUS;
    const signs = startViewSignTiles(map);
    let filled = 0;
    for (let si = 0; si < map.spawns.length; si++) {
      spawns++;
      const sp = map.spawns[si];
      const key = `${mapId}:${si}`;
      const basePlace = (map.worldGraph?.places || []).find(
        (p) => p.kind === 'base' && Math.hypot(p.tx - sp.tx, p.tz - sp.tz) <= 14
      );
      if (!basePlace) failures.push(`${key}: no world-graph base place`);
      const linked =
        (map.worldGraph?.links || []).some((l) => basePlace && (l.from === basePlace.id || l.to === basePlace.id)) ||
        findRoadLinksAtTile(map.worldGraph, sp.tx, sp.tz, 14).length > 0;
      if (!linked) failures.push(`${key}: no road link at the base`);
      if (!roadLeavesStartFrame(map, sp)) failures.push(`${key}: no road leaves the start frame`);

      const inFrame = signs.filter(
        (t) => (t.tx - sp.tx) ** 2 + (t.tz - sp.tz) ** 2 >= keep2 && isTileInStartViewport(sp.tx, sp.tz, t.tx, t.tz)
      );
      if (inFrame.length === 0) continue;
      filled++;
      // The fog this spawn's player has when the intro hands over: the sim is held at tick 0 for the whole intro
      const sim = new Simulation({ mapId, map, seed, enableAI: false, localTeam: si });
      if (inFrame.some((t) => sim.fog.isFootprintExplored(t.tx, t.tz, 1, 1))) seenAtTick0++;
      else fogged.push(key);
    }
    served += filled;
    assert.equal(filled, auditFilled, `${mapId}: the #81 audit counts the same spawns`);
  }
  assert.deepEqual(failures, [], failures.join('\n'));
  assert.equal(spawns, 77);
  assert.equal(served, 67, 'the #81 rule serves 67 of 77 spawns');
  assert.deepEqual(
    fogged,
    START_VIEW_SIGN_FOGGED_AT_TICK_0,
    'spawns whose start-view sign is fogged are the named ones'
  );
  assert.equal(seenAtTick0, 39, 'the sign is explored at hand-over at 39 of 77 spawns');
});
