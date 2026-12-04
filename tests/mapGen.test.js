import { test } from 'vitest';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { MAP_SIZE, TILE_SIZE, WORLD_SIZE } from '../src/engine/math.js';
import { SIM_DT, MAP_CATALOG } from '../src/game/config.js';
import {
  MAPGEN_VERSION,
  generateMap,
  generateProceduralMap,
  resolveMapSeed,
  getSpawnZoneBounds,
  buildTerrainMesh,
  deformTerrainVertices,
  queryWhereRoadGoes,
  findRoadLinksAtTile,
  areBasesConnectedByPavedLinks,
  BIOME,
  TERRAIN_VERTEX_STRIDE,
} from '../src/game/mapGen.js';
import { buildCpuModels, getBuildingModel } from '../src/assets/models.js';
import { EXPANSION_MAPS } from '../src/game/expansionConfig.js';
import { WAVE2_MAPS } from '../src/game/wave2MapConfig.js';
import { WAVE4_CITY_PROP_STATS } from '../src/assets/cityPropsWave4.js';
import { WAVE5_CITY_PROP_STATS } from '../src/assets/cityPropsWave5.js';
import { WAVE6_CITY_PROP_STATS, WAVE6_PASSABLE_PROP_TYPES } from '../src/assets/cityPropsWave6.js';
import {
  WAVE7_CITY_PROP_STATS,
  WAVE7_PASSABLE_PROP_TYPES,
  WAVE7_CRASHED_HULK_PARTS,
} from '../src/assets/cityPropsWave7.js';
import {
  DEAD_COLOR_STYLE,
  HAZARD_FAMILY_HUES,
  HAZARD_RESERVED_HUE_SET,
  SKYLINE_SIGN_PROP_TYPES,
  isTileInStartViewport,
} from '../src/game/map/constants.js';
import { ARCHETYPE_THEMES, NATURAL_SETS, getThemeAllowedKitIds } from '../src/game/map/mapThemes.js';
import { PROP_SPECS } from '../src/game/sim/propsAndCraters.js';

const CORE_PROP_TYPES = [
  'treeCluster',
  'bushMoss',
  'sporeFern',
  'megaTower',
  'cyberSpire',
  'habBlock',
  'arcologyBlock',
  'megaplexBlock',
  'skylineCitadel',
  'urbanCanopyBlock',
  'pyramidZiggurat',
  'hexArcology',
  'neonShantyStack',
  'dataMonolith',
  'domeConservatory',
  'vertSignTower',
  'refinerySiloBlock',
  'cantileverPlaza',
  'commsRelayTower',
  'transitArcade',
  'industrialComplex',
  'ruinedOverpass',
  'holoBillboard',
  'neonSign',
  'pipeBridge',
  'cyberCrateCluster',
  'cyberFence',
  'streetLamp',
  'parkedCar',
  'acidIslet',
  'skyDrone',
  'rockCrag',
  'neoPagoda',
  'holoMall',
  'skybridgeTwin',
  'ramenArcade',
  'corpPyramid',
  'neonBillboardStack',
  'monorailGantry',
  'serverVault',
];

const REGISTERED_PROP_TYPES = new Set([
  ...CORE_PROP_TYPES,
  ...Object.keys(WAVE4_CITY_PROP_STATS),
  ...Object.keys(WAVE5_CITY_PROP_STATS),
  ...Object.keys(WAVE6_CITY_PROP_STATS),
  ...Object.keys(WAVE7_CITY_PROP_STATS),
]);
import { Pathfinder } from '../src/game/pathfinding.js';
import { FOG_VISIBLE } from '../src/game/fogOfWar.js';
import { Simulation } from '../src/game/simulation.js';
import { findDistrictHighwayEntries } from '../src/game/map/worldGraph.js';
import {
  buildLinkCoreMask,
  buildLinkLaneClearanceMask,
  GATEWAY_SIGN_MOUNT_TYPES,
} from '../src/game/map/networkDressing.js';
import { getZoneAt } from '../src/game/map/landUse.js';
import { auditMap } from '../src/game/map/mapAudit.js';
import { classifyRoadLinkWeights, ROAD_WEIGHT_HIGHWAY, ROAD_WEIGHT_SPUR } from '../src/game/sim/cityAmbient.js';
import { assertAllFinite, placeNearSpawn } from './helpers.js';

// 1. Map Generation & Terrain Mesh
for (const mapId of ['rustbasin', 'bridgehead', 'caldera']) {
  test(`Map generation & 14-float mesh (${mapId})`, () => {
    const mapA = generateMap(mapId);
    const mapB = generateMap(mapId);
    assert.equal(mapA.heights.length, MAP_SIZE * MAP_SIZE);
    assert.equal(mapA.biomes.length, MAP_SIZE * MAP_SIZE);
    assert.equal(mapA.moisture.length, MAP_SIZE * MAP_SIZE);
    assert.equal(mapA.walkGrid.length, MAP_SIZE * MAP_SIZE);
    assert.equal(mapA.buildGrid.length, MAP_SIZE * MAP_SIZE);
    assert.deepEqual(mapA.heights, mapB.heights, 'Map heights must be deterministic');
    assert.deepEqual(mapA.biomes, mapB.biomes, 'Map biomes must be deterministic');
    assertAllFinite(mapA.heights, `${mapId}.heights`);
    assertAllFinite(mapA.moisture, `${mapId}.moisture`);

    assert.equal(mapA.spawns.length, 2);
    for (const s of mapA.spawns) {
      const idx = s.tz * MAP_SIZE + s.tx;
      assert.equal(mapA.walkGrid[idx], 1, 'Spawn must be walkable');
      assert.equal(mapA.buildGrid[idx], 1, 'Spawn must be buildable');
    }
    assert.ok(mapA.seepNodes.length >= 4, 'Map must have seep nodes');
    assert.ok(mapA.initialCrystals.length >= 20, 'Map must have initial crystals');

    // Verify spawns are connected via A* (both smoothed & unsmoothed)
    const pf = new Pathfinder(mapA);
    const rawPath = pf.findPath(mapA.spawns[0].tx, mapA.spawns[0].tz, mapA.spawns[1].tx, mapA.spawns[1].tz, {
      smooth: false,
    });
    assert.ok(rawPath.length > 40, `${mapId} spawns must be connected by walkable path`);
    const smoothPath = pf.findPath(mapA.spawns[0].tx, mapA.spawns[0].tz, mapA.spawns[1].tx, mapA.spawns[1].tz);
    assert.ok(smoothPath.length >= 2);
    assert.equal(smoothPath[smoothPath.length - 1].tx, mapA.spawns[1].tx);
    assert.equal(smoothPath[smoothPath.length - 1].tz, mapA.spawns[1].tz);

    // Verify terrain mesh 14-float format & zero NaNs
    const mesh = buildTerrainMesh(mapA);
    assert.equal(mesh.vertices.length, MAP_SIZE * MAP_SIZE * 4 * TERRAIN_VERTEX_STRIDE);
    assert.equal(mesh.indices.length, MAP_SIZE * MAP_SIZE * 6);
    assertAllFinite(mesh.vertices, `${mapId}.mesh.vertices`);

    // Check normal lengths & UV bounds
    for (let v = 0; v < 200; v++) {
      const off = v * 17 * TERRAIN_VERTEX_STRIDE;
      if (off + 13 >= mesh.vertices.length) break;
      const nLen = Math.hypot(mesh.vertices[off + 3], mesh.vertices[off + 4], mesh.vertices[off + 5]);
      assert.ok(Math.abs(nLen - 1.0) < 1e-3, 'Normal must be unit length');
      assert.ok(mesh.vertices[off + 12] >= 0 && mesh.vertices[off + 12] <= 1, 'U in [0,1]');
      assert.ok(mesh.vertices[off + 13] >= 0 && mesh.vertices[off + 13] <= 1, 'V in [0,1]');
    }

    // Verify helper methods
    const h = mapA.getHeightAtWorld(25, 135);
    assert.ok(Number.isFinite(h));
    const hOob = mapA.getHeightAtWorld(-50, 999);
    assert.ok(Number.isFinite(hOob));
    const tile = mapA.worldToTile(25, 135);
    assert.ok(mapA.inBounds(tile.tx, tile.tz));
    const world = mapA.tileToWorld(tile.tx, tile.tz);
    assert.ok(world.x >= 0 && world.x <= WORLD_SIZE);
  });
}

// 8. A* Pathfinding Corner-Cut Prevention & Fallback
test('A* pathfinding prevents diagonal corner cutting and falls back to nearest walkable', () => {
  const map = generateMap('caldera');
  map.walkGrid.fill(1);
  map.walkGrid[20 * MAP_SIZE + 20] = 0;
  map.walkGrid[21 * MAP_SIZE + 21] = 0;

  const pf = new Pathfinder(map);
  const path = pf.findPath(20, 21, 21, 20, { smooth: false });
  assert.ok(path.length >= 4, 'Path must route around diagonal wall instead of cutting corner');
  for (let i = 1; i < path.length; i++) {
    const dx = path[i].tx - path[i - 1].tx;
    const dz = path[i].tz - path[i - 1].tz;
    if (dx !== 0 && dz !== 0) {
      assert.ok(pf.isTileWalkable(path[i - 1].tx + dx, path[i - 1].tz), 'No diagonal corner cut X');
      assert.ok(pf.isTileWalkable(path[i - 1].tx, path[i - 1].tz + dz), 'No diagonal corner cut Z');
    }
  }

  map.walkGrid[30 * MAP_SIZE + 30] = 0;
  const fallback = pf.findPath(25, 30, 30, 30);
  assert.ok(fallback.length > 0, 'Blocked goal should fall back to nearest walkable tile');
  const last = fallback[fallback.length - 1];
  assert.ok(pf.isTileWalkable(last.tx, last.tz));
});

// 13. Dense Cyberpunk Urban Map Overhaul, Salvage Relays & Opening Reconnaissance Vista
test('Ultra-dense cyberpunk map props (1800-4800, all active types, >=1400 urban structures), 6 Salvage Relays, 15x15 concrete pads, clear 21x21 build zones, and Opening Vista', () => {
  const allowedProps = new Set([...REGISTERED_PROP_TYPES, ...WAVE7_CRASHED_HULK_PARTS]);
  const WATER_OR_BRIDGE_PROPS = new Set([
    'acidIslet',
    'skyDrone',
    'floatingChannelBuoy',
    'mooredCargoBarge',
    'acidSluiceGate',
    'bridgePierColumn',
    'bridgeSuspensionPylon',
    'bridgeAbutmentWall',
    'viaductPier',
    'viaductDeck',
    'causewayCulvert',
  ]);
  const DIORAMA_CONCRETE_PAD_PROPS = new Set([
    ...Object.keys(WAVE6_CITY_PROP_STATS),
    ...Object.keys(WAVE7_CITY_PROP_STATS),
    'holoBillboard',
    'streetLamp',
    'cyberCrateCluster',
    'neonSign',
    'monorailStation',
    'monorailGantry',
  ]);
  const urbanTypes = new Set([
    'megaTower',
    'cyberSpire',
    'habBlock',
    'arcologyBlock',
    'megaplexBlock',
    'skylineCitadel',
    'urbanCanopyBlock',
    'pyramidZiggurat',
    'hexArcology',
    'neonShantyStack',
    'dataMonolith',
    'domeConservatory',
    'vertSignTower',
    'refinerySiloBlock',
    'cantileverPlaza',
    'commsRelayTower',
    'transitArcade',
    'industrialComplex',
    'ruinedOverpass',
    'holoBillboard',
    'neonSign',
    'pipeBridge',
    'cyberCrateCluster',
    'cyberFence',
    'streetLamp',
    'parkedCar',
    'skyDrone',
    'neoPagoda',
    'holoMall',
    'skybridgeTwin',
    'ramenArcade',
    'corpPyramid',
    'neonBillboardStack',
    'monorailGantry',
    'serverVault',
    ...Object.keys(WAVE4_CITY_PROP_STATS).filter((k) => WAVE4_CITY_PROP_STATS[k]?.kind !== 'nature'),
    ...Object.keys(WAVE5_CITY_PROP_STATS).filter((k) => WAVE5_CITY_PROP_STATS[k]?.kind !== 'nature'),
    ...Object.keys(WAVE6_CITY_PROP_STATS).filter((k) => WAVE6_CITY_PROP_STATS[k]?.kind !== 'nature'),
    ...Object.keys(WAVE7_CITY_PROP_STATS).filter((k) => WAVE7_CITY_PROP_STATS[k]?.kind !== 'nature'),
  ]);

  for (const mapId of ['rustbasin', 'bridgehead', 'caldera']) {
    const map = generateMap(mapId);
    assert.ok(
      map.props.length >= 1800 && map.props.length <= 4800,
      `${mapId}: expected 1800-4800 props across condensed Wave 4 districts, got ${map.props.length}`
    );
    assert.equal(map.salvageNodes.length, 6, `${mapId}: expected 6 Salvage Relays`);

    const seenTypes = new Set();
    let urbanCount = 0;
    const crystalIdxSet = new Set(map.initialCrystals.map((c) => c.tz * MAP_SIZE + c.tx));
    const sw = map.spawns[0];
    const ne = map.spawns[1];
    const swB = getSpawnZoneBounds(sw);
    const neB = getSpawnZoneBounds(ne);
    const linkLaneMask = buildLinkLaneClearanceMask(map);

    for (const p of map.props) {
      assert.ok(allowedProps.has(p.type), `Invalid prop type: ${p.type}`);
      seenTypes.add(p.type);
      if (urbanTypes.has(p.type)) urbanCount++;
      assertAllFinite([p.x, p.y, p.z, p.yaw, p.scale], `${mapId}.prop(${p.type})`);

      const tile = map.worldToTile(p.x, p.z);
      const idx = tile.tz * MAP_SIZE + tile.tx;
      const isNonBlockingAmbient = p.type === 'skyDrone' || p.type === 'acidIslet';
      if (!WAVE6_PASSABLE_PROP_TYPES.has(p.type) && !WAVE7_PASSABLE_PROP_TYPES.has(p.type)) {
        assert.notEqual(
          map.biomes[idx],
          BIOME.ASPHALT,
          `${mapId}: blocking prop (${p.type}) must not block asphalt road`
        );
        if (!isNonBlockingAmbient && !PROP_SPECS[p.type]?.passable) {
          assert.equal(
            linkLaneMask[idx],
            0,
            `${mapId}: blocking prop ${p.type} (${p.stage}) must keep link lane clearance at (${tile.tx},${tile.tz})`
          );
        }
      }
      if (!DIORAMA_CONCRETE_PAD_PROPS.has(p.type)) {
        assert.notEqual(map.biomes[idx], BIOME.CONCRETE, `${mapId}: prop (${p.type}) must not sit on concrete pad`);
      }
      assert.ok(!crystalIdxSet.has(idx), `${mapId}: prop must not cover crystal tile`);
      if (!WATER_OR_BRIDGE_PROPS.has(p.type)) {
        assert.notEqual(map.biomes[idx], BIOME.SEEP, `${mapId}: land prop (${p.type}) must not sit on SEEP`);
      }

      const inSwZone = tile.tx >= swB.minX && tile.tx <= swB.maxX && tile.tz >= swB.minZ && tile.tz <= swB.maxZ;
      const inNeZone = tile.tx >= neB.minX && tile.tx <= neB.maxX && tile.tz >= neB.minZ && tile.tz <= neB.maxZ;
      assert.ok(
        !inSwZone && !inNeZone,
        `${mapId}: prop at (${tile.tx},${tile.tz}) must stay clear of 21x21 spawn build zones`
      );
    }
    const graphBridgeProps = new Set(['highwayCloverleaf', 'ruinedOverpass', 'pipeBridge']);
    for (const p of map.props) {
      if (graphBridgeProps.has(p.type)) {
        assert.ok(
          p.stage !== 'scatter' && p.stage !== 'frontier_hardware',
          `${mapId}: bridge-shaped prop ${p.type} must not be placed by scatter (stage=${p.stage})`
        );
      }
    }
    // Theme-scoped representation floor: every map uses only kits its MapTheme allows and differs regionally by districtStyle
    assert.ok(map.mapTheme, `${mapId}: expected map.mapTheme to be resolved`);
    const allowedKitIds = getThemeAllowedKitIds(map.mapTheme);
    for (const site of map.sceneSites || []) {
      if (!site.rule && !site.hazardKind) {
        assert.ok(
          allowedKitIds.has(site.kitId),
          `${mapId}: sceneSite ${site.id} uses disallowed kit "${site.kitId}" for theme "${map.mapTheme.id}"`
        );
      }
    }
    assert.ok(
      seenTypes.size >= 38,
      `${mapId}: expected >= 38 represented prop categories under theme "${map.mapTheme.id}", got ${seenTypes.size}`
    );
    assert.ok(
      urbanCount >= 1400,
      `${mapId}: expected >= 1400 urban/industrial structures in condensed districts, got ${urbanCount}`
    );

    // Verify expanded AoE4 concrete pads are 15x15 (225 tiles), while 21x21 spawn zone remains walkable & buildable
    let swConcrete = 0;
    for (let tz = swB.minZ; tz <= swB.maxZ; tz++) {
      for (let tx = swB.minX; tx <= swB.maxX; tx++) {
        const idx = tz * MAP_SIZE + tx;
        assert.equal(map.walkGrid[idx], 1, `${mapId}: 21x21 spawn zone must be walkable`);
        assert.equal(map.buildGrid[idx], 1, `${mapId}: 21x21 spawn zone must be buildable`);
        if (map.biomes[idx] === BIOME.CONCRETE) swConcrete++;
      }
    }
    assert.equal(swConcrete, 225, `${mapId}: concrete pad around SW spawn should be 15x15 (225 tiles)`);
  }

  // Opening Reconnaissance Vista: radial reveal around Team 0 spawn + nearest crystal cluster revealed
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false });
  const spawn0 = sim.map.spawns[0];
  assert.equal(sim.fog.getVisibility(spawn0.tx + 15, spawn0.tz - 5), FOG_VISIBLE);
  assert.equal(
    sim.fog.getVisibility(spawn0.tx + 12, spawn0.tz - 12),
    FOG_VISIBLE,
    'Nearest crystal cluster must be revealed on init'
  );
});

// 24 (Test #26). Destructible City Building Obstacles & Collapse Path Clearing
test('Destructible city building obstacles populate propGrid, block paths, collapse under AoE splash, and clear walkability', () => {
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false });
  assert.ok(
    sim.destructibleProps.length >= 1000,
    `Expected >= 1000 destructible urban props, got ${sim.destructibleProps.length}`
  );

  let blockedTileCount = 0;
  for (let i = 0; i < sim.pathfinder.propGrid.length; i++) {
    if (sim.pathfinder.propGrid[i] === 1) blockedTileCount++;
  }
  assert.ok(blockedTileCount >= 800, `Expected >= 800 propGrid obstacle tiles, got ${blockedTileCount}`);

  // SW <-> NE remains fully pathable with city obstacles populated
  const sw = sim.map.spawns[0];
  const ne = sim.map.spawns[1];
  const crossPath = sim.pathfinder.findPath(sw.tx, sw.tz, ne.tx, ne.tz, { smooth: false });
  assert.ok(crossPath.length > 40, 'SW <-> NE must remain fully pathable around intact city buildings');
  for (const step of crossPath) {
    assert.equal(
      sim.pathfinder.propGrid[step.tz * MAP_SIZE + step.tx],
      0,
      `Ground path step (${step.tx},${step.tz}) must never step through intact propGrid obstacle`
    );
  }

  // Pick an intact non-explosive building with blocked tile(s) and walkable neighbors
  const decodeTile = (t) =>
    typeof t === 'number'
      ? { tx: t % MAP_SIZE, tz: Math.floor(t / MAP_SIZE), idx: t }
      : { tx: t.tx, tz: t.tz, idx: t.tz * MAP_SIZE + t.tx };
  const targetProp = sim.destructibleProps.find((p) => {
    if (
      p.state !== 'intact' ||
      p.explosive ||
      !p.blocksPath ||
      !Array.isArray(p.blockedTiles) ||
      p.blockedTiles.length === 0
    )
      return false;
    const tiles = p.blockedTiles.map(decodeTile);
    if (!tiles.every((t) => t.tx > 4 && t.tx < MAP_SIZE - 5 && t.tz > 4 && t.tz < MAP_SIZE - 5)) return false;
    const anchor = tiles[0];
    return (
      sim.pathfinder.isTileWalkable(anchor.tx - 2, anchor.tz) &&
      sim.pathfinder.isTileWalkable(anchor.tx + 2, anchor.tz) &&
      sim.pathfinder.findPath(anchor.tx - 2, anchor.tz, anchor.tx + 2, anchor.tz, { smooth: false }).length > 0
    );
  });
  assert.ok(targetProp, 'Must find an intact destructible city building with walkable neighbors');

  const targetTiles = targetProp.blockedTiles.map(decodeTile);
  const blockedSet = new Set(targetTiles.map((t) => t.idx));
  const anchor = targetTiles[0];
  assert.equal(sim.pathfinder.propGrid[anchor.idx], 1, 'Intact building tile must be marked in propGrid');
  assert.equal(sim.pathfinder.isTileWalkable(anchor.tx, anchor.tz), false, 'Intact building tile must not be walkable');

  // Path across the building routes around it while intact
  const detour = sim.pathfinder.findPath(anchor.tx - 2, anchor.tz, anchor.tx + 2, anchor.tz, { smooth: false });
  assert.ok(detour.length > 0, 'Detour around intact building must exist');
  for (const step of detour) {
    assert.equal(
      blockedSet.has(step.tz * MAP_SIZE + step.tx),
      false,
      'Ground unit path must not pass through intact building'
    );
  }

  // AoE splash destroys building -> 'collapsing' -> 'destroyed' and clears propGrid
  const propsVerBefore = sim.propsVersion;
  sim._applySplash(targetProp.x, targetProp.z, 3.5, targetProp.maxHp * 2.5, null);
  assert.equal(targetProp.state, 'collapsing', 'Heavy AoE splash must transition building to collapsing');
  assert.ok(sim.propsVersion > propsVerBefore, 'Collapsing building must increment propsVersion');
  assert.ok(
    sim.effects.some((e) => e.type === 'building_collapse' && e.blastProfile === 'building_collapse'),
    'Non-explosive collapse must emit building_collapse FX'
  );

  // Step through 1.35s collapse duration (~32 ticks = 1.6s)
  for (let i = 0; i < 32; i++) sim.step(SIM_DT);
  assert.equal(targetProp.state, 'destroyed', 'Building must reach destroyed state after collapse');
  assert.equal(targetProp.scale, 0, 'Destroyed building scale must collapse to 0');
  assert.equal(targetProp.blocksPath, false, 'Destroyed building must no longer block paths');
  for (const t of targetTiles) {
    assert.equal(sim.pathfinder.propGrid[t.idx], 0, `Destroyed building tile (${t.tx},${t.tz}) must clear propGrid`);
    assert.equal(
      sim.pathfinder.isTileWalkable(t.tx, t.tz),
      true,
      `Destroyed building tile (${t.tx},${t.tz}) must become walkable`
    );
  }
});

// 25 (Test #27). Dynamic Terrain Craters, Crater Slowdown, Material-Specific Explosions & Living City Traffic/Civilians
test('Dynamic terrain craters, crater slowdown vs Gunships, material-specific blastProfiles + AoE, and living city traffic/civilians', () => {
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false });
  assert.ok(sim.map.craterDepth instanceof Float32Array && sim.map.craterDepth.length === MAP_SIZE * MAP_SIZE);

  // 1. Dynamic terrain craters lower cornerHeights, set craterDepth, update dirty bounds, and deform mesh cleanly
  const cTx = 46;
  const cTz = 46;
  const cIdx = cTz * MAP_SIZE + cTx;
  sim.map.biomes[cIdx] = BIOME.DIRT;
  const cWorld = sim.map.tileToWorld(cTx, cTz);
  const stride = MAP_SIZE + 1;
  const cornerBefore = sim.map.cornerHeights[cTz * stride + cTx];
  const terrainVerBefore = sim.terrainVersion;

  sim.createCrater(cWorld.x, cWorld.z, 4.5, 0.72);
  assert.ok(sim.craters.length >= 1, 'createCrater must record crater');
  assert.ok(sim.terrainVersion > terrainVerBefore, 'createCrater must increment terrainVersion');
  assert.ok(sim.terrainDirtyBounds !== null, 'createCrater must populate terrainDirtyBounds');
  assert.ok(
    sim.map.cornerHeights[cTz * stride + cTx] < cornerBefore - 0.25,
    'createCrater must depress cornerHeights at crater center'
  );
  assert.ok(sim.map.craterDepth[cIdx] > 0.5, `createCrater must set craterDepth (got ${sim.map.craterDepth[cIdx]})`);

  // Verify deformTerrainVertices runs cleanly with 0 NaNs
  const mesh = buildTerrainMesh(sim.map);
  const b = sim.terrainDirtyBounds;
  const deformed = deformTerrainVertices(sim.map, mesh.vertices, b.minTx, b.maxTx, b.minTz, b.maxTz);
  assert.ok(
    deformed && deformed.minTileIdx <= deformed.maxTileIdx,
    'deformTerrainVertices must return valid tile range'
  );
  assertAllFinite(
    mesh.vertices.subarray(deformed.minTileIdx * 56, (deformed.maxTileIdx + 1) * 56),
    'deformed terrain vertices'
  );

  // 2. Ground units slow inside deep craters while flying Gunships maintain full speed
  const simSpeed = new Simulation({ mapId: 'caldera', enableAI: false });
  simSpeed.map.walkGrid.fill(1);
  simSpeed.map.biomes.fill(0);
  simSpeed.pathfinder.propGrid.fill(0);
  simSpeed.map.craterDepth.fill(0);
  simSpeed.hazards.cryoLeaks = [];
  // Carve cratered strip along z = 96..104 (tile tz = 48..52), leave z = 128..136 (tz = 64..68) flat
  for (let tx = 30; tx <= 55; tx++) {
    for (let tz = 47; tz <= 53; tz++) {
      simSpeed.map.craterDepth[tz * MAP_SIZE + tx] = 0.95;
    }
  }
  const tankCrater = simSpeed.spawnUnit(0, 'tank', 64, 100);
  const tankFlat = simSpeed.spawnUnit(0, 'tank', 64, 132);
  const shipCrater = simSpeed.spawnUnit(0, 'gunship', 64, 100);
  const shipFlat = simSpeed.spawnUnit(0, 'gunship', 64, 132);
  simSpeed.issueMove([tankCrater.id], 104, 100);
  simSpeed.issueMove([tankFlat.id], 104, 132);
  simSpeed.issueMove([shipCrater.id], 104, 100);
  simSpeed.issueMove([shipFlat.id], 104, 132);
  for (let i = 0; i < 30; i++) simSpeed.step(SIM_DT);

  const tankCraterDist = tankCrater.x - 64;
  const tankFlatDist = tankFlat.x - 64;
  const shipCraterDist = shipCrater.x - 64;
  const shipFlatDist = shipFlat.x - 64;
  assert.ok(
    tankCraterDist < tankFlatDist * 0.72,
    `Ground tank must slow down in deep craters (crater=${tankCraterDist.toFixed(2)}, flat=${tankFlatDist.toFixed(2)})`
  );
  assert.ok(
    Math.abs(shipCraterDist - shipFlatDist) < 0.25,
    `Flying Gunship must keep full speed over craters (crater=${shipCraterDist.toFixed(2)}, flat=${shipFlatDist.toFixed(2)})`
  );

  // 3. Material-specific blastProfile FX & collateral AoE on unit/building kills
  const simFx = new Simulation({ mapId: 'caldera', enableAI: false });
  simFx.map.walkGrid.fill(1);
  simFx.pathfinder.propGrid.fill(0);

  const checkUnitBlast = (type, wx, wz, expectedProfile, opts = {}) => {
    const startIdx = simFx.effects.length;
    const victim = simFx.spawnUnit(1, type, wx, wz);
    const bystander = opts.checkAoE ? simFx.spawnUnit(0, 'tank', wx + 1.5, wz) : null;
    const bystanderHp0 = bystander ? bystander.hp : 0;
    simFx.damageUnit(victim, 99999);
    const newFx = simFx.effects.slice(startIdx);
    const match = newFx.find((e) => e.type === 'explosion' && e.blastProfile === expectedProfile);
    assert.ok(match, `Killing ${type} must emit blastProfile='${expectedProfile}'`);
    assert.ok(Number.isFinite(match.id) && match.id > 0, 'Emitted explosion FX must have monotonic id');
    if (opts.expectToxic) {
      assert.equal(match.toxic, true, `Killing ${type} must set toxic=true`);
    }
    if (opts.checkAoE) {
      assert.ok(bystander.hp < bystanderHp0, `Killing ${type} must deal collateral death AoE`);
    }
    if (opts.expectEmp) {
      assert.ok((bystander.empTimer || 0) > 0, `Killing ${type} must apply collateral EMP stun`);
    }
  };

  checkUnitBlast('harvester', 70, 70, 'crystal_vitrix');
  checkUnitBlast('flamer', 86, 70, 'fuel_thermobaric', { checkAoE: true });
  checkUnitBlast('empwalker', 102, 70, 'emp_plasma', { checkAoE: true, expectEmp: true });
  checkUnitBlast('gunship', 118, 70, 'air_crash');
  checkUnitBlast('droid', 134, 70, 'cyber_droid');
  checkUnitBlast('purge', 150, 70, 'cyber_droid', { expectToxic: true });
  checkUnitBlast('tank', 166, 70, 'heavy_armor', { checkAoE: true });

  // Building kill emits distinct blastProfile + collateral AoE
  const pwr = placeNearSpawn(simFx, 0, 'power', { free: true, instant: true }, -6, -1);
  assert.ok(pwr);
  const nearBldTank = simFx.spawnUnit(1, 'tank', pwr.x + 2.5, pwr.z);
  const nearBldHp0 = nearBldTank.hp;
  const fxBeforeBld = simFx.effects.length;
  simFx.damageBuilding(pwr, 99999);
  const bldFx = simFx.effects.slice(fxBeforeBld);
  assert.ok(
    bldFx.some((e) => e.type === 'explosion' && e.blastProfile === 'fuel_thermobaric'),
    'Killing Power Plant must emit fuel_thermobaric explosion FX'
  );
  assert.ok(nearBldTank.hp < nearBldHp0, 'Building death must deal collateral AoE damage');

  // Verify strictly monotonic effect IDs across all emitted effects
  for (let i = 1; i < simFx.effects.length; i++) {
    if (simFx.effects[i - 1].id && simFx.effects[i].id) {
      assert.ok(simFx.effects[i].id > simFx.effects[i - 1].id, 'Effect IDs must be strictly monotonic');
    }
  }

  // 4. Living Ambient City (10x Traffic + 3 Altitude Skyways): hoverTraffic, groundTraffic, civilians move & civilians panic on blasts
  assert.ok(sim.hoverTraffic.length >= 600, `Expected >= 600 hoverTraffic, got ${sim.hoverTraffic.length}`);
  assert.ok(sim.groundTraffic.length >= 500, `Expected >= 500 groundTraffic, got ${sim.groundTraffic.length}`);
  assert.ok(sim.civilians.length >= 400, `Expected >= 400 civilians, got ${sim.civilians.length}`);

  const tierCounts = [0, 0, 0];
  const tierSpeedSums = [0, 0, 0];
  for (const h of sim.hoverTraffic) {
    assertAllFinite([h.x, h.y, h.z, h.yaw, h.vx, h.vz, h.scale], 'hoverTraffic');
    if (h.tier >= 0 && h.tier <= 2) {
      tierCounts[h.tier]++;
      tierSpeedSums[h.tier] += Math.hypot(h.vx, h.vz);
    }
  }
  assert.ok(
    tierCounts[0] >= 150 && tierCounts[1] >= 150 && tierCounts[2] >= 150,
    `All 3 hoverTraffic altitude tiers populated: ${tierCounts.join('/')}`
  );
  assert.ok(
    tierSpeedSums[2] / tierCounts[2] > tierSpeedSums[0] / tierCounts[0],
    'High-altitude skyway tier must cruise faster than low street-canyon tier'
  );
  for (const g of sim.groundTraffic) {
    assertAllFinite([g.x, g.y, g.z, g.yaw, g.speed, g.scale], 'groundTraffic');
  }
  for (const c of sim.civilians) {
    assertAllFinite([c.x, c.y, c.z, c.yaw, c.vx, c.vz, c.scale], 'civilians');
  }

  const hoverSnap = sim.hoverTraffic.map((h) => [h.x, h.z]);
  const groundSnap = sim.groundTraffic.map((g) => [g.x, g.z]);
  const civSnap = sim.civilians.map((c) => [c.x, c.z]);

  for (let i = 0; i < 20; i++) sim.step(SIM_DT);

  const hoverMoved = sim.hoverTraffic.filter(
    (h, i) => Math.hypot(h.x - hoverSnap[i][0], h.z - hoverSnap[i][1]) > 1.0
  ).length;
  const groundMoved = sim.groundTraffic.filter(
    (g, i) => g.alive && Math.hypot(g.x - groundSnap[i][0], g.z - groundSnap[i][1]) > 0.25
  ).length;
  const civMoved = sim.civilians.filter((c, i) => Math.hypot(c.x - civSnap[i][0], c.z - civSnap[i][1]) > 0.25).length;
  assert.ok(hoverMoved >= 400, `Hover traffic must move (moved=${hoverMoved})`);
  assert.ok(groundMoved >= 150, `Ground traffic must move along roads (moved=${groundMoved})`);
  assert.ok(civMoved >= 150, `Civilians must stroll along sidewalks (moved=${civMoved})`);

  // Blast near a civilian triggers panic & sprint away
  let testCiv = null;
  let escDx = -1;
  let escDz = 0;
  for (const c of sim.civilians) {
    if (c.panicking) continue;
    for (const [dx, dz] of [
      [-1, 0],
      [1, 0],
      [0, -1],
      [0, 1],
    ]) {
      let clear = true;
      for (let dist = 0; dist <= 6; dist += 0.5) {
        const t = sim.map.worldToTile(c.x + dx * dist, c.z + dz * dist);
        if (
          !sim.map.inBounds(t.tx, t.tz) ||
          !sim.pathfinder.isTileWalkable(t.tx, t.tz) ||
          sim.map.biomes[t.tz * MAP_SIZE + t.tx] === BIOME.SEEP
        ) {
          clear = false;
          break;
        }
      }
      const bx = c.x - dx * 2.0;
      const bz = c.z - dz * 2.0;
      if (sim.destructibleProps.some((p) => p.state === 'intact' && Math.hypot(p.x - bx, p.z - bz) < 5.0)) {
        clear = false;
      }
      if (clear) {
        testCiv = c;
        escDx = dx;
        escDz = dz;
        break;
      }
    }
    if (testCiv) break;
  }
  assert.ok(testCiv, 'Must find a calm civilian with clear escape lane');
  const blastX = testCiv.x - escDx * 2.0;
  const blastZ = testCiv.z - escDz * 2.0;
  const doomed = sim.spawnUnit(1, 'tank', blastX, blastZ);
  sim.damageUnit(doomed, 99999);
  assert.equal(testCiv.panicking, true, 'Nearby explosion must trigger civilian panic');
  assert.ok(testCiv.panicTimer > 3.0, 'Panicked civilian must have active panicTimer');
  const distBeforeSprint = Math.hypot(testCiv.x - blastX, testCiv.z - blastZ);
  for (let i = 0; i < 25; i++) sim.step(SIM_DT);
  const distAfterSprint = Math.hypot(testCiv.x - blastX, testCiv.z - blastZ);
  assert.ok(
    distAfterSprint > distBeforeSprint + 1.2,
    `Panicked civilian must sprint away from blast (before=${distBeforeSprint.toFixed(2)}, after=${distAfterSprint.toFixed(2)})`
  );
});

// ============================================================================
// PHASE 2: 12 PRE-BUILT MAPS, PROCEDURAL GENERATOR, CHITIN COVENANT, 6P ALLIANCES & 42-TRACK OST
// ============================================================================

// 26 (Test #28). All 17 Pre-Built Maps (2P/3P/4P/6P): Spawn Counts, Connectivity, Prop Invariants
test('All 21 pre-built maps (12 core + 5 Wave 1 + 4 Wave 2): spawn counts, A* connectivity, dense urban props, and zero invalid placements', () => {
  const prebuilt = MAP_CATALOG.filter((m) => m.id !== 'procedural');
  assert.equal(prebuilt.length, 21, `Expected 21 pre-built maps in MAP_CATALOG, got ${prebuilt.length}`);

  const WATER_OR_BRIDGE_PREBUILT = new Set([
    'acidIslet',
    'skyDrone',
    'floatingChannelBuoy',
    'mooredCargoBarge',
    'acidSluiceGate',
    'bridgePierColumn',
    'bridgeSuspensionPylon',
    'bridgeAbutmentWall',
    'viaductPier',
    'viaductDeck',
    'causewayCulvert',
  ]);
  const CONCRETE_PAD_PREBUILT = new Set([
    ...Object.keys(WAVE6_CITY_PROP_STATS),
    ...Object.keys(WAVE7_CITY_PROP_STATS),
    'holoBillboard',
    'streetLamp',
    'cyberCrateCluster',
    'neonSign',
    'monorailStation',
    'monorailGantry',
  ]);

  const globalSeenTypes = new Set();
  for (const entry of prebuilt) {
    const map = generateMap(entry.id);
    assert.ok(map.mapTheme, `${entry.id}: expected map.mapTheme`);
    const allowedKitIds = getThemeAllowedKitIds(map.mapTheme);
    const natAllowed = NATURAL_SETS[map.mapTheme.naturalSet]?.allowedProps;
    for (const site of map.sceneSites || []) {
      if (!site.rule && !site.hazardKind) {
        assert.ok(
          allowedKitIds.has(site.kitId),
          `${entry.id}: site ${site.id} kit "${site.kitId}" disallowed by theme "${map.mapTheme.id}"`
        );
      }
    }
    assert.equal(
      map.spawns.length,
      entry.players,
      `${entry.id}: expected ${entry.players} spawns, got ${map.spawns.length}`
    );
    assert.ok(
      map.props.length >= 1600 && map.props.length <= 4800,
      `${entry.id}: expected 1600-4800 condensed district props, got ${map.props.length}`
    );
    assertAllFinite(map.heights, `${entry.id}.heights`);
    assertAllFinite(map.cornerHeights, `${entry.id}.cornerHeights`);

    const spawnBounds = map.spawns.map((s) => getSpawnZoneBounds(s));
    const crystalSet = new Set(map.initialCrystals.map((c) => c.tz * MAP_SIZE + c.tx));
    const seenTypes = new Set();

    for (const p of map.props) {
      seenTypes.add(p.type);
      globalSeenTypes.add(p.type);
      if (
        natAllowed &&
        (p.stage === 'acid_islet' ||
          p.stage === 'rock_crag' ||
          p.stage === 'tree_cluster' ||
          p.stage === 'spore_fern' ||
          p.stage === 'bush_moss')
      ) {
        assert.ok(
          natAllowed.has(p.type),
          `${entry.id}: natural prop "${p.type}" disallowed by naturalSet "${map.mapTheme.naturalSet}"`
        );
      }
      const tile = map.worldToTile(p.x, p.z);
      const idx = tile.tz * MAP_SIZE + tile.tx;
      if (!WAVE6_PASSABLE_PROP_TYPES.has(p.type) && !WAVE7_PASSABLE_PROP_TYPES.has(p.type)) {
        assert.notEqual(map.biomes[idx], BIOME.ASPHALT, `${entry.id}: blocking prop (${p.type}) on ASPHALT`);
      }
      if (!CONCRETE_PAD_PREBUILT.has(p.type)) {
        assert.notEqual(map.biomes[idx], BIOME.CONCRETE, `${entry.id}: prop (${p.type}) on CONCRETE`);
      }
      assert.ok(!crystalSet.has(idx), `${entry.id}: prop on crystal tile`);
      if (!WATER_OR_BRIDGE_PREBUILT.has(p.type)) {
        assert.notEqual(map.biomes[idx], BIOME.SEEP, `${entry.id}: land prop ${p.type} on SEEP`);
      }
      for (const b of spawnBounds) {
        assert.ok(
          !(tile.tx >= b.minX && tile.tx <= b.maxX && tile.tz >= b.minZ && tile.tz <= b.maxZ),
          `${entry.id}: prop inside 21x21 spawn build zone`
        );
      }
    }
    assert.ok(
      seenTypes.size >= 36,
      `${entry.id}: expected >= 36 represented prop types under theme "${map.mapTheme.id}", got ${seenTypes.size}`
    );

    // Distinct urban regions on one map differ in district colorStyle
    if (map.urbanDistricts.length >= 2) {
      const districtStylesSeen = new Set();
      for (let di = 0; di < map.urbanDistricts.length; di++) {
        const d = map.urbanDistricts[di];
        for (const p of map.props) {
          if (p.colorStyle < 0 || p.colorStyle === DEAD_COLOR_STYLE) continue;
          const pt = map.worldToTile(p.x, p.z);
          if (Math.hypot(pt.tx - d.cx, pt.tz - d.cz) <= d.radius) {
            districtStylesSeen.add(p.colorStyle);
          }
        }
      }
      assert.ok(
        districtStylesSeen.size >= 2,
        `${entry.id}: expected >= 2 distinct districtStyles across regions, got ${[...districtStylesSeen].join(',')}`
      );
    }

    // All spawns connected via A* with propGrid active AND intact paved worldGraph links (#46)
    const pf = new Pathfinder(map);
    for (let i = 1; i < map.spawns.length; i++) {
      const pathTo0 = pf.findPath(map.spawns[0].tx, map.spawns[0].tz, map.spawns[i].tx, map.spawns[i].tz);
      assert.ok(pathTo0.length >= 2, `${entry.id}: spawn 0 <-> spawn ${i} must be A* connected`);
    }
    assert.equal(
      areBasesConnectedByPavedLinks(map.worldGraph),
      true,
      `${entry.id}: spawns must be connected by intact paved links (highway/arterial) in worldGraph (#46)`
    );
  }

  for (const procTheme of ['wasteland', 'megacity', 'acid_marsh', 'voltaic_caldera']) {
    const pm = generateProceduralMap({ players: 2, theme: procTheme, seed: 4242 });
    for (const p of pm.props) globalSeenTypes.add(p.type);
  }
  // Viaduct piers/decks only spawn on maps with plateau-to-plateau dry valleys (br.kind === 'viaduct')
  for (const s of [111, 222, 333, 444, 555, 666, 777, 888]) {
    const dryPm = generateProceduralMap({ players: 2, theme: 'voltaic_caldera', waterLevel: 'dry', seed: s });
    for (const p of dryPm.props) globalSeenTypes.add(p.type);
    if (globalSeenTypes.has('viaductPier') && globalSeenTypes.has('viaductDeck')) break;
  }
  const CONDITIONAL_CROSSING_ONLY = new Set(['viaductPier', 'viaductDeck']);
  const missingWave7 = [...Object.keys(WAVE7_CITY_PROP_STATS), ...WAVE7_CRASHED_HULK_PARTS].filter(
    (t) => !CONDITIONAL_CROSSING_ONLY.has(t) && !globalSeenTypes.has(t)
  );
  assert.deepEqual(
    missingWave7,
    [],
    `Every Wave 7 prop type must appear on at least one map (missing: ${missingWave7.join(', ')})`
  );
});

// 27 (Test #29). Procedural Map Generator (2P/3P/4P/6P, Themes, Resource/Urban/Water Scaling, Determinism)
test('Procedural map generator supports 2P/3P/4P/6P, themes, resource/urban/water scaling, connectivity, and seed determinism', () => {
  const configs = [
    { players: 2, theme: 'megacity', resources: 'standard', urbanDensity: 'dense', waterLevel: 'rivers', seed: 10101 },
    { players: 3, theme: 'wasteland', resources: 'scarce', urbanDensity: 'sparse', waterLevel: 'dry', seed: 20202 },
    {
      players: 4,
      theme: 'acid_marsh',
      resources: 'rich',
      urbanDensity: 'standard',
      waterLevel: 'islands',
      seed: 30303,
    },
    {
      players: 6,
      theme: 'voltaic_caldera',
      resources: 'abundant',
      urbanDensity: 'dense',
      waterLevel: 'rivers',
      seed: 40404,
    },
  ];

  const maps = configs.map((cfg) => generateMap('procedural', cfg.seed, cfg));
  for (let i = 0; i < configs.length; i++) {
    const cfg = configs[i];
    const map = maps[i];
    assert.equal(map.id, 'procedural');
    assert.equal(map.spawns.length, cfg.players, `procedural ${cfg.players}P spawn count`);
    assertAllFinite(map.heights, `procedural(${cfg.theme}).heights`);
    assertAllFinite(map.cornerHeights, `procedural(${cfg.theme}).cornerHeights`);

    const pf = new Pathfinder(map);
    for (let s = 1; s < map.spawns.length; s++) {
      const path = pf.findPath(map.spawns[0].tx, map.spawns[0].tz, map.spawns[s].tx, map.spawns[s].tz);
      assert.ok(path.length >= 2, `procedural(${cfg.theme}): spawn 0 <-> ${s} connected`);
    }
    assert.equal(
      areBasesConnectedByPavedLinks(map.worldGraph),
      true,
      `procedural(${cfg.theme}): spawns must be connected by intact paved links in worldGraph (#46)`
    );
  }

  // Determinism with same seed
  const repeat = generateProceduralMap(configs[2]);
  assert.deepEqual(repeat.heights, maps[2].heights, 'Procedural heights must be deterministic for same seed');
  assert.deepEqual(repeat.biomes, maps[2].biomes, 'Procedural biomes must be deterministic for same seed');
  assert.equal(repeat.props.length, maps[2].props.length, 'Procedural prop counts must be deterministic');

  // Scaling checks: dense > sparse props, abundant > scarce crystals, islands/rivers > dry seep tiles
  assert.ok(
    maps[0].props.length > maps[1].props.length + 1000,
    'Dense urbanDensity must produce more props than sparse'
  );
  assert.ok(
    maps[3].initialCrystals.length > maps[1].initialCrystals.length,
    'Abundant resources must produce more crystals than scarce'
  );
  const countSeep = (m) => {
    let n = 0;
    for (let k = 0; k < m.biomes.length; k++) if (m.biomes[k] === BIOME.SEEP) n++;
    return n;
  };
  assert.ok(countSeep(maps[2]) > countSeep(maps[1]), 'Islands waterLevel must have more SEEP water tiles than dry');
});

// 43 (Test #45). Road Buildability & Registry-Derived Prop Mesh Integrity
test('Road buildability & prop mesh integrity: structures place cleanly on BIOME.ASPHALT avenues while ground traffic yields', () => {
  const lib = buildCpuModels();
  const propKeys = Object.keys(lib.props || {});
  assert.equal(
    propKeys.length,
    REGISTERED_PROP_TYPES.size,
    `Expected prop model count (${propKeys.length}) to match wave registries (${REGISTERED_PROP_TYPES.size})`
  );
  assert.deepEqual(
    [...propKeys].sort(),
    [...REGISTERED_PROP_TYPES].sort(),
    'Model library props must match wave registries'
  );
  for (const specKey of Object.keys(PROP_SPECS)) {
    assert.ok(lib.props[specKey], `PROP_SPECS key "${specKey}" must exist in model library`);
  }
  for (const key of propKeys) {
    const mesh = lib.props[key]?.parts?.body?.mesh;
    assert.ok(mesh && mesh.vertices?.length > 0 && mesh.indices?.length > 0, `Prop ${key} must have valid geometry`);
    assertAllFinite(mesh.vertices, `props.${key}.vertices`);
  }

  const sim = new Simulation({ mapId: 'quadrant_megaplex', enableAI: false });
  sim.teams[0].credits = 9000;
  sim.teams[0].alloy = 2000;
  const sw = sim.map.spawns[0];

  // Find a BIOME.ASPHALT road tile inside player base influence zone (outside blocked props)
  let roadSpot = null;
  for (let dz = -14; dz <= 14 && !roadSpot; dz++) {
    for (let dx = -14; dx <= 14 && !roadSpot; dx++) {
      const tx = sw.tx + dx;
      const tz = sw.tz + dz;
      if (!sim.map.inBounds(tx, tz)) continue;
      const idx = tz * MAP_SIZE + tx;
      if (sim.map.biomes[idx] !== BIOME.ASPHALT) continue;
      assert.equal(sim.map.buildGrid[idx], 1, 'Asphalt road tiles must be marked buildable');
      if (sim.canPlaceBuilding(0, 'wall', tx, tz)) {
        roadSpot = { tx, tz };
      }
    }
  }
  assert.ok(roadSpot, 'Must find a buildable BIOME.ASPHALT road tile inside base influence');
  const roadWall = sim.placeBuilding(0, 'wall', roadSpot.tx, roadSpot.tz, { instant: true });
  assert.ok(roadWall, 'Players must be able to place structures/walls directly onto roads');

  // Verify ground traffic and simulation step 40 ticks cleanly without NaNs
  for (let i = 0; i < 40; i++) sim.step(SIM_DT);
  for (const car of sim.groundTraffic || []) {
    assertAllFinite([car.x, car.y, car.z, car.yaw], 'groundTraffic');
  }
});

// 64. All 5 Wave 1 Expansion Maps Generate Valid Terrain, Spawns, Roads & Expansion Metadata
test('All 5 Wave 1 Expansion Maps generate valid spawns, A* connectivity, and expansion feature placements', () => {
  assert.equal(EXPANSION_MAPS.length, 5);
  for (const entry of EXPANSION_MAPS) {
    const map = generateMap(entry.id);
    assert.equal(map.spawns.length, entry.players, `${entry.id}: expected ${entry.players} spawns`);
    assertAllFinite(map.heights, `${entry.id}.heights`);
    const pf = new Pathfinder(map);
    const s0 = map.spawns[0];
    const s1 = map.spawns[1];
    const p = pf.findPathWorld(
      (s0.tx + 0.5) * TILE_SIZE,
      (s0.tz + 0.5) * TILE_SIZE,
      (s1.tx + 0.5) * TILE_SIZE,
      (s1.tz + 0.5) * TILE_SIZE
    );
    assert.ok(p.length > 0, `${entry.id} must have valid walkable A* route between spawn 0 and 1`);
  }
});

// 70. Wave 2 Maps (Sunken Harbor, Terrace Mesa, Neon Undercity, Nomad Badlands) & Biomes
test('Wave 2 signature maps generate BIOME.WATER, FORD, RAMP, multi-tier elevation & hazards', () => {
  assert.equal(WAVE2_MAPS.length, 4);
  for (const wm of WAVE2_MAPS) {
    const map = generateMap(wm.id);
    assert.equal(map.spawns.length, wm.players, `${wm.id}: spawns mismatch`);
    let hasWaterOrFord = false;
    let hasRamp = false;
    let minH = Infinity;
    let maxH = -Infinity;
    for (let i = 0; i < map.biomes.length; i++) {
      if (map.biomes[i] === BIOME.WATER || map.biomes[i] === BIOME.FORD) hasWaterOrFord = true;
      if (map.biomes[i] === BIOME.RAMP) hasRamp = true;
      if (map.heights[i] < minH) minH = map.heights[i];
      if (map.heights[i] > maxH) maxH = map.heights[i];
    }
    assert.ok(hasWaterOrFord || wm.id === 'terrace_mesa', `${wm.id} should include water/ford tiles`);
    assert.ok(hasRamp, `${wm.id} should include driveable BIOME.RAMP tiles`);
    assert.ok(maxH - minH >= 1.5, `${wm.id} must have multi-tier terrain elevation (${(maxH - minH).toFixed(2)})`);
    assert.ok(Array.isArray(map.stealthParks) && map.stealthParks.length > 0, `${wm.id} stealthParks`);
    assert.ok(Array.isArray(map.geoVents) && map.geoVents.length > 0, `${wm.id} geoVents`);
  }
});

// 71. Movement Classes: Ground avoids WATER & slows on FORD; Hover Skimmer crosses WATER
test('Movement class pathfinding: ground tank avoids WATER & slows 0.75x on FORD, hover skimmer crosses WATER', () => {
  const sim = new Simulation({ mapId: 'sunken_harbor', enableAI: false });
  const pf = sim.pathfinder;
  const midZ = Math.floor(MAP_SIZE * 0.5);
  let waterTx = -1;
  let waterTz = -1;
  let fordTx = -1;
  let fordTz = -1;
  for (let z = 12; z < MAP_SIZE - 12 && (waterTx < 0 || fordTx < 0); z++) {
    for (let x = 12; x < MAP_SIZE - 12; x++) {
      const bm = sim.map.biomes[z * MAP_SIZE + x];
      if (bm === BIOME.WATER && waterTx < 0) {
        waterTx = x;
        waterTz = z;
      } else if (bm === BIOME.FORD && fordTx < 0) {
        fordTx = x;
        fordTz = z;
      }
    }
  }
  assert.ok(waterTx >= 0, 'sunken_harbor must have BIOME.WATER tile');
  assert.equal(
    pf.isTileWalkable(waterTx, waterTz, { teamAlliance: 1, movementClass: 'ground' }),
    false,
    'Ground blocked by WATER'
  );
  assert.equal(
    pf.isTileWalkable(waterTx, waterTz, { teamAlliance: 1, movementClass: 'hover' }),
    true,
    'Hover Skimmer glides over WATER'
  );
  assert.equal(
    pf.isTileWalkable(waterTx, waterTz, { teamAlliance: 1, movementClass: 'air' }),
    true,
    'Air flies over WATER'
  );

  if (fordTx >= 0) {
    assert.equal(
      pf.isTileWalkable(fordTx, fordTz, { teamAlliance: 1, movementClass: 'ground' }),
      true,
      'Ground crosses FORD'
    );
    const fw = sim.map.tileToWorld(fordTx, fordTz);
    const tank = sim.spawnUnit(0, 'tank', fw.x, fw.z);
    tank.x = fw.x;
    tank.z = fw.z;
    assert.ok(sim.hazards.getTerrainSpeedMult(tank) <= 0.76, 'Ground tank slows on BIOME.FORD');
    const skimmer = sim.spawnUnit(0, 'skimmer', fw.x, fw.z);
    skimmer.x = fw.x;
    skimmer.z = fw.z;
    assert.equal(sim.hazards.getTerrainSpeedMult(skimmer), 1.0, 'Hover skimmer ignores FORD slowdown');
  }
  assert.ok(midZ > 0);
});

// 88. 192x192 AoE4 Macro World, 21 Maps Connectivity & Zero-Overlap 4x4/4x3 Spawn
test('Wave 4 192x192 AoE4 Macro World: 384x384 bounds, expanded spawn pads, and zero-overlap Yard + Refinery start', () => {
  assert.equal(MAP_SIZE, 192, 'MAP_SIZE must be 192');
  assert.equal(WORLD_SIZE, 384, 'WORLD_SIZE must be 384');

  const prebuilt = MAP_CATALOG.filter((m) => m.id !== 'procedural');
  for (const entry of prebuilt) {
    const sim = new Simulation({ mapId: entry.id, enableAI: false });
    assert.equal(sim.map.heights.length, 192 * 192);
    for (let t = 0; t < sim.teams.length; t++) {
      const yard = sim.buildings.find((b) => b.team === t && b.type === 'yard');
      const ref = sim.buildings.find((b) => b.team === t && b.type === 'refinery');
      assert.ok(yard && yard.w === 4 && yard.h === 4, `${entry.id} T${t}: expected 4x4 Yard`);
      assert.ok(ref && ref.w === 4 && ref.h === 3, `${entry.id} T${t}: expected 4x3 Refinery`);
      const overlapX = yard.tx < ref.tx + ref.w && yard.tx + yard.w > ref.tx;
      const overlapZ = yard.tz < ref.tz + ref.h && yard.tz + yard.h > ref.tz;
      assert.equal(overlapX && overlapZ, false, `${entry.id} T${t}: Yard & Refinery must never overlap`);
    }
  }
});

// 89. Condensed Urban Districts & Functional Zoning (Zero Global Skyscraper Coating)
test('Wave 4 Condensed Urban Districts: skyscraper concentration inside cores & wide open battlefields', () => {
  const skyTypes = new Set([
    'megaTower',
    'cyberSpire',
    'habBlock',
    'arcologyBlock',
    'megaplexBlock',
    'skylineCitadel',
    'pyramidZiggurat',
    'hexArcology',
    'vertSignTower',
    'dataMonolith',
    'neoPagoda',
    'holoMall',
    'corpPyramid',
    'skybridgeTwin',
    'cantileverPlaza',
  ]);

  for (const mapId of ['rustbasin', 'quadrant_megaplex', 'sunken_harbor', 'terrace_mesa']) {
    const map = generateMap(mapId);
    assert.ok(
      Array.isArray(map.urbanDistricts) && map.urbanDistricts.length >= 5,
      `${mapId}: expected >= 5 condensed urbanDistricts`
    );
    assert.ok(
      map.urbanDistricts.some((d) => d.kind === 'megacity_core'),
      `${mapId}: missing megacity_core district`
    );
    assert.ok(
      map.urbanDistricts.some((d) => d.kind === 'industrial_hub'),
      `${mapId}: missing industrial_hub district`
    );
    assert.ok(
      map.urbanDistricts.some((d) => d.kind === 'bio_civic'),
      `${mapId}: missing bio_civic district`
    );

    const cores = map.urbanDistricts.filter((d) => d.kind === 'megacity_core');
    let totalSky = 0;
    let coreSky = 0;
    for (const p of map.props) {
      if (!skyTypes.has(p.type)) continue;
      totalSky++;
      const t = map.worldToTile(p.x, p.z);
      if (cores.some((d) => Math.hypot(t.tx - d.cx, t.tz - d.cz) <= d.radius + 3)) {
        coreSky++;
      }
    }
    assert.ok(totalSky >= 50, `${mapId}: expected skyscrapers inside megacity_cores (got ${totalSky})`);
    assert.ok(
      coreSky / totalSky >= 0.85,
      `${mapId}: expected >= 85% skyscrapers inside megacity_cores (got ${((coreSky * 100) / totalSky).toFixed(1)}%)`
    );

    // Measure open walkable battlefield terrain outside dense districts
    let walkable = 0;
    let openField = 0;
    for (let tz = 0; tz < MAP_SIZE; tz++) {
      for (let tx = 0; tx < MAP_SIZE; tx++) {
        if (map.walkGrid[tz * MAP_SIZE + tx] !== 1) continue;
        walkable++;
        if (!map.urbanDistricts.some((d) => Math.hypot(tx - d.cx, tz - d.cz) <= d.radius)) {
          openField++;
        }
      }
    }
    assert.ok(
      openField / Math.max(1, walkable) >= 0.4,
      `${mapId}: expected >= 40% open tactical battlefield outside districts`
    );
  }
});

// 92. AoE4 Wall/Building Vertical Presence & City-Centered Multi-Plane Hover Traffic
test('AoE4 vertical wall/building presence & city-centered multi-plane hover traffic (sparse outside hubs)', () => {
  const lib = buildCpuModels();
  for (const fac of ['ironbloom', 'glassbone', 'chitin', 'aurelia', 'rustborn']) {
    for (const wKey of ['wall', 'wallgate', 'wallturret']) {
      const m = getBuildingModel(lib, wKey, fac);
      assert.ok(m && m.bounds, `Missing ${fac}.${wKey}`);
      const h = m.bounds.maxY - m.bounds.minY;
      assert.ok(h >= 1.9, `${fac}.${wKey} must stand imposingly tall (height=${h.toFixed(2)})`);
      assert.ok(
        Math.abs(m.bounds.minX) <= 1.15 && Math.abs(m.bounds.maxX) <= 1.15,
        `${fac}.${wKey} stays inside 1x1 seam X`
      );
      assert.ok(
        Math.abs(m.bounds.minZ) <= 1.15 && Math.abs(m.bounds.maxZ) <= 1.15,
        `${fac}.${wKey} stays inside 1x1 seam Z`
      );
    }
  }

  for (const mapId of ['rustbasin', 'quadrant_megaplex']) {
    const sim = new Simulation({ mapId, enableAI: false });
    const districts = sim.map.urbanDistricts || [];
    assert.ok(districts.length >= 5);

    let minY = Infinity;
    let maxY = -Infinity;
    let inDistrictCount = 0;
    for (const h of sim.hoverTraffic) {
      if (h.y < minY) minY = h.y;
      if (h.y > maxY) maxY = h.y;
      const hx = h.x / TILE_SIZE;
      const hz = h.z / TILE_SIZE;
      if (districts.some((d) => Math.hypot(hx - d.cx, hz - d.cz) <= d.radius + 4)) {
        inDistrictCount++;
      }
    }
    const cityShare = inDistrictCount / Math.max(1, sim.hoverTraffic.length);
    assert.ok(
      cityShare >= 0.75,
      `${mapId}: >=75% hoverTraffic must concentrate in city hubs (got ${(cityShare * 100).toFixed(1)}%)`
    );
    assert.ok(
      maxY - minY >= 8.0,
      `${mapId}: multi-plane hoverTraffic vertical span >= 8.0 (got ${(maxY - minY).toFixed(2)})`
    );
  }
});

// 94. Wide Stratified Objective Scattering across 192x192 Sector
test('Wide Objective Scattering: Relics, Sacred Resonators, Tech Landmarks & Relays spread without center clumping', () => {
  const meanPairDist = (pts) => {
    let sum = 0;
    let cnt = 0;
    for (let i = 0; i < pts.length; i++) {
      for (let j = i + 1; j < pts.length; j++) {
        sum += Math.hypot(pts[i].tx - pts[j].tx, pts[i].tz - pts[j].tz);
        cnt++;
      }
    }
    return cnt > 0 ? sum / cnt : 0;
  };

  for (const args of [
    ['rustbasin', undefined, {}],
    ['blackout_megaplex', undefined, {}],
    [
      'procedural',
      5511,
      { players: 2, theme: 'megacity', resources: 'abundant', urbanDensity: 'dense', waterLevel: 'rivers' },
    ],
  ]) {
    const map = generateMap(...args);
    assert.ok(map.sacredSites.length === 3, `${args[0]}: expected 3 Sacred Sites`);
    assert.ok(map.techLandmarks.length >= 4, `${args[0]}: expected >= 4 Tech Landmarks`);
    const uniqueLandmarks = map.techLandmarks.filter((l) => l.type !== 'substation' && l.type !== 'watch_post');
    assert.equal(uniqueLandmarks.length, 4, `${args[0]}: expected 4 unique quadrant/contested Tech Landmarks`);
    assert.equal(
      map.techLandmarks.filter((l) => l.type === 'substation').length,
      map.spawns.length,
      `${args[0]}: expected 1 substation per player`
    );
    assert.equal(
      map.techLandmarks.filter((l) => l.type === 'watch_post').length,
      map.spawns.length,
      `${args[0]}: expected 1 watch_post per player`
    );
    assert.ok(map.relicSpawns.length >= 3, `${args[0]}: expected >= 3 Relics`);
    assert.ok(map.salvageNodes.length >= 4, `${args[0]}: expected >= 4 Relays`);

    assert.ok(meanPairDist(map.sacredSites) > 36, `${args[0]}: Sacred Sites must be spread across map`);
    assert.ok(meanPairDist(uniqueLandmarks) > 40, `${args[0]}: Unique Tech Landmarks must be spread across map`);
    assert.ok(meanPairDist(map.relicSpawns) > 32, `${args[0]}: Relics must be spread across map`);

    for (const obj of [...map.sacredSites, ...map.techLandmarks, ...map.relicSpawns]) {
      let minSp = Infinity;
      for (const sp of map.spawns) {
        const d = Math.hypot(obj.tx - sp.tx, obj.tz - sp.tz);
        if (d < minSp) minSp = d;
      }
      assert.ok(
        minSp >= 18,
        `${args[0]}: Victory/Landmark objective (${obj.tx},${obj.tz}) too close to spawn (${minSp.toFixed(1)}t)`
      );
    }
  }
});

// 95. Procedural Map Seed Variety Across Archetypes & Spawn Orientations
test('Procedural Map Variety: distinct archetypes, spawn layouts & guaranteed connectivity across seeds', () => {
  const seeds = [101, 202, 303, 404, 505, 606, 707, 808];
  const riverArchs = new Set();
  const spawnAngles = [];
  for (const s of seeds) {
    const map = generateMap('procedural', s, {
      players: 2,
      theme: 'megacity',
      resources: 'abundant',
      urbanDensity: 'dense',
      waterLevel: 'rivers',
    });
    assert.ok(
      map.proceduralConfig?.archetype && map.proceduralConfig?.archetypeLabel,
      `Seed ${s} missing archetypeLabel`
    );
    riverArchs.add(map.proceduralConfig.archetype);
    const a = Math.atan2(map.spawns[1].tz - map.spawns[0].tz, map.spawns[1].tx - map.spawns[0].tx);
    spawnAngles.push(a);

    const pf = new Pathfinder(map);
    const p = pf.findPath(map.spawns[0].tx, map.spawns[0].tz, map.spawns[1].tx, map.spawns[1].tz);
    assert.ok(
      p && p.length >= 2,
      `Procedural seed ${s} (${map.proceduralConfig.archetype}) spawns must remain connected`
    );
    assert.equal(
      areBasesConnectedByPavedLinks(map.worldGraph),
      true,
      `Procedural seed ${s} spawns must be connected by intact paved links in worldGraph (#46)`
    );
  }
  assert.ok(
    riverArchs.size >= 3,
    `Expected >= 3 distinct river archetypes across seeds, got ${[...riverArchs].join(', ')}`
  );

  let maxAngSpan = 0;
  for (let i = 0; i < spawnAngles.length; i++) {
    for (let j = i + 1; j < spawnAngles.length; j++) {
      let diff = Math.abs(spawnAngles[i] - spawnAngles[j]);
      if (diff > Math.PI) diff = Math.PI * 2 - diff;
      if (diff > maxAngSpan) maxAngSpan = diff;
    }
  }
  assert.ok(
    maxAngSpan > 0.7,
    `Expected varied spawn orientations across seeds (max span=${(maxAngSpan * 57.3).toFixed(1)} deg)`
  );

  const islandArchs = new Set();
  const dryArchs = new Set();
  for (const s of [111, 222, 333, 444, 555, 666]) {
    islandArchs.add(
      generateProceduralMap({ seed: s, waterLevel: 'islands', previewOnly: true }).proceduralConfig.archetype
    );
    dryArchs.add(generateProceduralMap({ seed: s, waterLevel: 'dry', previewOnly: true }).proceduralConfig.archetype);
  }
  assert.ok(islandArchs.size >= 2, `Expected >= 2 island archetypes, got ${[...islandArchs].join(', ')}`);
  assert.ok(dryArchs.size >= 3, `Expected >= 3 dry archetypes, got ${[...dryArchs].join(', ')}`);
});

// 96. Phase 1 Civil Engineering: True Arbitrary-Angle Bridges, Connected Districts & Aligned Rail/Overpass Props
test('Phase 1 Civil Engineering: validated bridge yaw & crossings, connected districts, and aligned rail/overpass placement', () => {
  const mapIds = ['rustbasin', 'bridgehead', 'sunken_harbor', 'slag_delta', 'fourway_overpass'];
  const procRivers = generateMap('procedural', 4242, {
    players: 2,
    theme: 'megacity',
    resources: 'standard',
    urbanDensity: 'standard',
    waterLevel: 'rivers',
  });
  const procDry = generateMap('procedural', 4242, {
    players: 2,
    theme: 'wasteland',
    resources: 'standard',
    urbanDensity: 'standard',
    waterLevel: 'dry',
  });

  // Dry procedural map should have zero floating bridges
  assert.equal(procDry.bridges.length, 0, 'Dry procedural map must not spawn bridges over dry dirt');

  const assertBridgeSpansObstacle = (map) => {
    for (const br of map.bridges) {
      assert.ok(Number.isFinite(br.yaw), `${map.id} ${br.id}: missing finite yaw`);
      assert.ok(br.tiles.length >= 4, `${map.id} ${br.id}: expected >= 4 bridge tiles`);
      const ax = br.ax ?? br.tx;
      const az = br.az ?? br.tz;
      const bx = br.bx ?? br.tx;
      const bz = br.bz ?? br.tz;
      const aTx = Math.max(0, Math.min(MAP_SIZE - 1, Math.round(ax)));
      const aTz = Math.max(0, Math.min(MAP_SIZE - 1, Math.round(az)));
      const bTx = Math.max(0, Math.min(MAP_SIZE - 1, Math.round(bx)));
      const bTz = Math.max(0, Math.min(MAP_SIZE - 1, Math.round(bz)));
      const endMinH = Math.min(map.heights[aTz * MAP_SIZE + aTx], map.heights[bTz * MAP_SIZE + bTx]);
      let nearObstacle = 0;
      let gorgeDipTiles = 0;
      const steps = Math.max(6, Math.ceil(Math.hypot(bx - ax, bz - az) * 1.5));
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        const tx = Math.max(3, Math.min(MAP_SIZE - 4, Math.round(ax + (bx - ax) * t)));
        const tz = Math.max(3, Math.min(MAP_SIZE - 4, Math.round(az + (bz - az) * t)));
        for (let dz = -3; dz <= 3; dz++) {
          for (let dx = -3; dx <= 3; dx++) {
            const idx = (tz + dz) * MAP_SIZE + (tx + dx);
            const nb = map.biomes[idx];
            if (nb === BIOME.WATER || nb === BIOME.SEEP || nb === BIOME.FORD || nb === BIOME.CLIFF) {
              nearObstacle++;
            }
            if (map.heights[idx] <= endMinH - 0.35) {
              gorgeDipTiles++;
            }
          }
        }
      }
      assert.ok(
        nearObstacle >= 2 || gorgeDipTiles >= 3,
        `${map.id} ${br.id}: bridge must span WATER, SEEP, FORD, or a gorge/cliff (#46)`
      );
    }
  };

  for (const entry of MAP_CATALOG) {
    if (entry.id === 'procedural') continue;
    assertBridgeSpansObstacle(generateMap(entry.id));
  }

  for (const map of [...mapIds.map((id) => generateMap(id)), procRivers]) {
    assert.ok(Array.isArray(map.urbanDistricts) && map.urbanDistricts.length >= 2, `${map.id}: missing urbanDistricts`);
    assertBridgeSpansObstacle(map);

    // Every urbanDistrict must be reachable from spawns[0]
    const pf = new Pathfinder(map);
    for (const d of map.urbanDistricts) {
      let targetTx = d.cx;
      let targetTz = d.cz;
      if (!pf.isTileWalkable(targetTx, targetTz)) {
        outer: for (let r = 1; r <= 6; r++) {
          for (let dz = -r; dz <= r; dz++) {
            for (let dx = -r; dx <= r; dx++) {
              if (pf.isTileWalkable(d.cx + dx, d.cz + dz)) {
                targetTx = d.cx + dx;
                targetTz = d.cz + dz;
                break outer;
              }
            }
          }
        }
      }
      const path = pf.findPath(map.spawns[0].tx, map.spawns[0].tz, targetTx, targetTz, { smooth: false });
      assert.ok(path.length >= 2, `${map.id}: district ${d.id} must be connected to spawn 0`);
    }

    // monorailStation must sit near maglevRoute (never random open dirt)
    const maglev = map.maglevRoute || [];
    for (const p of map.props) {
      if (p.type === 'monorailStation' && maglev.length > 0) {
        const minRailDist = Math.min(...maglev.map((pt) => Math.hypot(p.x - pt.x, p.z - pt.z)));
        assert.ok(
          minRailDist <= 14.0,
          `${map.id}: monorailStation must align near maglevRoute (dist=${minRailDist.toFixed(1)})`
        );
      }
    }
  }
});

// 97. Phase 2a Scene Kits: 12 Tier-1 Vignette Kits in Kit Registry, Spurs, Passable Arches, Emitters, Catenaries & Determinism (#49)
test('Phase 2a Scene Kits: 12 Tier-1 vignette kits compose from registry with spurs, passable props, emitters, catenaries & determinism (#49)', async () => {
  const { DEFAULT_SCENE_KITS, TIER1_VIGNETTE_KITS, getSceneKitById } =
    await import('../src/game/map/sceneKits/index.js');
  assert.equal(TIER1_VIGNETTE_KITS.length, 12, 'Expected all 12 Tier-1 vignette kits in registry');
  assert.ok(DEFAULT_SCENE_KITS.length >= 12, 'Expected >=12 kits in DEFAULT_SCENE_KITS');

  for (const mapId of ['rustbasin', 'bridgehead', 'caldera']) {
    const mA = generateMap(mapId);
    const mB = generateMap(mapId);
    assert.ok(Array.isArray(mA.sceneSites) && mA.sceneSites.length >= 10, `${mapId}: expected >=10 sceneSites`);
    assert.ok(
      Array.isArray(mA.ambientEmitters) && mA.ambientEmitters.length >= 12,
      `${mapId}: expected >=12 ambientEmitters`
    );
    assert.ok(Array.isArray(mA.catenaryLinks) && mA.catenaryLinks.length >= 2, `${mapId}: expected >=2 catenaryLinks`);
    assert.deepEqual(mA.sceneSites, mB.sceneSites, `${mapId}: sceneSites must be seed-deterministic`);
    assert.deepEqual(mA.vignettes, mB.vignettes, `${mapId}: vignettes must be seed-deterministic`);
    assert.deepEqual(mA.ambientEmitters, mB.ambientEmitters, `${mapId}: ambientEmitters must be seed-deterministic`);

    const countByKit = new Map();
    for (const site of mA.sceneSites) {
      const kit = getSceneKitById(site.kitId);
      assert.ok(kit, `${mapId}: site kitId ${site.kitId} must exist in kit registry`);
      countByKit.set(site.kitId, (countByKit.get(site.kitId) || 0) + 1);
      if (site.access !== 'none') {
        assert.ok(site.placeId !== null, `${mapId}: road-served scene ${site.id} must have a worldGraph Place`);
        assert.ok(site.spurLinkId !== null, `${mapId}: road-served scene ${site.id} must have a spur Link`);
      }
    }
    for (const kit of TIER1_VIGNETTE_KITS) {
      const count = countByKit.get(kit.id) || 0;
      const cap = kit.maxCount ?? (kit.tier === 'hero' ? 1 : kit.tier === 'major' ? 2 : 3);
      assert.ok(count <= cap, `${mapId}: kit ${kit.id} exceeded maxCount ${cap} (got ${count})`);
    }
  }

  const previewMap = generateMap('rustbasin', resolveMapSeed('rustbasin'), { previewOnly: true });
  assert.equal(previewMap.props.length, 0, 'previewOnly map must skip prop placement');

  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false });
  let passableSeen = 0;
  for (const p of sim.destructibleProps) {
    if (WAVE6_PASSABLE_PROP_TYPES.has(p.type) || WAVE7_PASSABLE_PROP_TYPES.has(p.type)) {
      passableSeen++;
      assert.equal(p.blocksPath, false, `Passable prop ${p.type} must not block unit paths`);
      assert.equal(p.blockedTiles.length, 0, `Passable prop ${p.type} must have empty blockedTiles`);
    }
  }
  assert.ok(passableSeen >= 6, `Expected >=6 passable Wave 6 props in simulation, saw ${passableSeen}`);
});

test('Phase 2a Tier-2 Scene Kits: >=30 kits regroup outskirts scatter, keep loose built props <40, and degrade unmet needs (#50)', async () => {
  const { DEFAULT_SCENE_KITS, TIER2_SCATTER_KITS } = await import('../src/game/map/sceneKits/index.js');
  const { composeSceneKits } = await import('../src/game/map/sceneComposer.js');
  const { createWorldGraph } = await import('../src/game/map/worldGraph.js');
  const { auditMap } = await import('../src/game/map/mapAudit.js');

  assert.ok(
    DEFAULT_SCENE_KITS.length >= 30,
    `Expected >=30 total kits in DEFAULT_SCENE_KITS, got ${DEFAULT_SCENE_KITS.length}`
  );
  const tier2Ids = new Set(TIER2_SCATTER_KITS.map((k) => k.id));
  for (const requiredId of [
    'solar_field',
    'listening_post',
    'water_works',
    'crate_depot',
    'billboard_forest',
    'severed_overpass',
    'highway_interchange',
    'pump_station',
  ]) {
    assert.ok(tier2Ids.has(requiredId), `Expected Tier-2 kit ${requiredId} in registry`);
  }

  for (const mapId of ['rustbasin', 'bridgehead', 'caldera']) {
    const map = generateMap(mapId);
    const report = auditMap(map);
    assert.ok(
      map.props.length >= 1800 && map.props.length <= 4800,
      `${mapId}: props out of 1800..4800 (${map.props.length})`
    );
    assert.ok(
      map.sceneSites.length >= 40,
      `${mapId}: expected >=40 composed scenes (#50), got ${map.sceneSites.length}`
    );
    assert.ok(
      report.outskirtsStructuresOutsideScene < 40,
      `${mapId}: expected <40 built structures outside scenes/links, got ${report.outskirtsStructuresOutsideScene}`
    );
    const tier2Placed = map.sceneSites.filter((s) => tier2Ids.has(s.kitId));
    assert.ok(tier2Placed.length >= 12, `${mapId}: expected >=12 Tier-2 scenes placed, got ${tier2Placed.length}`);
  }

  // Unmet power/pipeline needs on Tier-2 kits fall back cleanly to 'abandoned' state
  const preview = generateMap('rustbasin', resolveMapSeed('rustbasin'), { previewOnly: true });
  preview.worldGraph = createWorldGraph();
  const waterWorks = TIER2_SCATTER_KITS.find((k) => k.id === 'water_works');
  assert.ok(waterWorks);
  const res = composeSceneKits(preview, [{ ...waterWorks, access: 'none' }], { candidateStride: 2 });
  assert.ok(res.sites.length >= 1, 'Expected water_works to compose even without power/pipeline utility nodes');
  for (const site of res.sites) {
    assert.equal(site.state, 'abandoned', `Expected unmet needs kit ${site.id} to degrade to 'abandoned'`);
  }
});

test('Phase 3 Tier-3 Scene Kits: 14 Wave 7 places, crashed ship uses expansion parts, 40-60 scenic scenes, 0 outskirts structures outside scenes (#76)', async () => {
  const { DEFAULT_SCENE_KITS, TIER3_PLACE_KITS, getSceneKitById } = await import('../src/game/map/sceneKits/index.js');
  const { auditMap } = await import('../src/game/map/mapAudit.js');
  assert.equal(TIER3_PLACE_KITS.length, 14, 'Expected all 14 Tier-3 Wave 7 place kits in registry');
  assert.ok(DEFAULT_SCENE_KITS.length >= 30, `Expected >=30 kits total, got ${DEFAULT_SCENE_KITS.length}`);

  for (const kit of TIER3_PLACE_KITS) {
    assert.ok(Array.isArray(kit.zones) && kit.zones.length > 0, `Tier-3 kit ${kit.id} missing zones`);
    assert.ok(typeof kit.access === 'string', `Tier-3 kit ${kit.id} missing access class`);
    assert.ok(Array.isArray(kit.lights), `Tier-3 kit ${kit.id} missing lights array`);
    assert.ok(Array.isArray(kit.emitters), `Tier-3 kit ${kit.id} missing emitters array`);
    assert.ok(Array.isArray(kit.signs), `Tier-3 kit ${kit.id} missing signs array`);
    assert.ok(Array.isArray(kit.states) && kit.states.length > 0, `Tier-3 kit ${kit.id} missing states`);
    assert.ok(typeof kit.soundId === 'string' && kit.soundId.length > 0, `Tier-3 kit ${kit.id} missing soundId`);
    assert.equal(getSceneKitById(kit.id)?.id, kit.id, `Expected getSceneKitById(${kit.id}) to resolve`);
  }

  const crashedShip = getSceneKitById('crashed_ship');
  assert.ok(crashedShip, 'Expected crashed_ship kit');
  const crashedPartTypes = new Set([crashedShip.nucleus.propType, ...crashedShip.satellites.map((s) => s.propType)]);
  for (const part of WAVE7_CRASHED_HULK_PARTS) {
    assert.ok(crashedPartTypes.has(part), `crashed_ship kit must reuse ${part} from WAVE7_CRASHED_HULK_PARTS`);
  }

  for (const mapId of ['rustbasin', 'bridgehead', 'caldera']) {
    const map = generateMap(mapId);
    const report = auditMap(map);
    assert.equal(
      report.outskirtsStructuresOutsideScene,
      0,
      `${mapId}: outskirtsStructuresOutsideScene must be 0, got ${report.outskirtsStructuresOutsideScene}`
    );
    assert.ok(
      report.scenicScenesCount >= 40 && report.scenicScenesCount <= 60,
      `${mapId}: expected 40-60 scenic scenes, got ${report.scenicScenesCount}`
    );
    const nonRuleKits = new Set(map.sceneSites.filter((s) => !s.rule && !s.hazardKind).map((s) => s.kitId));
    assert.ok(nonRuleKits.size >= 10, `${mapId}: expected >=10 distinct non-rule kits placed, got ${nonRuleKits.size}`);
  }
});

test('Phase 3 MapTheme: theme contract, signTone naming, zoneMix, regional districtStyles & sky init (#78)', async () => {
  const { assignSeededPlaceNames } = await import('../src/game/map/placeNames.js');
  const { assignLandUseZones } = await import('../src/game/map/landUse.js');
  const { computeMapFields } = await import('../src/game/map/fields.js');

  for (const [id, theme] of Object.entries(ARCHETYPE_THEMES)) {
    assert.equal(theme.id, id);
    assert.ok(theme.brief.length > 10);
    assert.ok(theme.ground.length >= 2);
    assert.ok(theme.kits.length >= 10 && theme.kits.length <= 14, `${id}: kits=${theme.kits.length}`);
    assert.ok(theme.kits.includes(theme.hero), `${id}: theme.kits must include hero ${theme.hero}`);
    assert.ok(new Set(theme.districtStyles).size >= 2, `${id}: must define >=2 distinct districtStyles`);
  }

  const mapA = generateMap('rustbasin', 1337, { previewOnly: true });
  const mapB = generateMap('rustbasin', 1337, { previewOnly: true });
  mapA.mapTheme = { ...mapA.mapTheme, signTone: 'frontier' };
  mapB.mapTheme = { ...mapB.mapTheme, signTone: 'blackout' };
  assignSeededPlaceNames(mapA, 1337);
  assignSeededPlaceNames(mapB, 1337);
  const namesA = mapA.worldGraph.places.map((p) => p.name);
  const namesB = mapB.worldGraph.places.map((p) => p.name);
  assert.notDeepEqual(namesA, namesB, 'signTone must alter generated place names');
  assert.equal(new Set(namesB.map((n) => n.toLowerCase())).size, namesB.length, 'place names remain unique');

  mapA.mapTheme = { ...mapA.mapTheme, zoneMix: { scrap_wastes: 2.0, energy_belt: 0.5 } };
  mapB.mapTheme = { ...mapB.mapTheme, zoneMix: { scrap_wastes: 0.4, energy_belt: 2.0 } };
  const zonesA = assignLandUseZones(mapA, computeMapFields(mapA));
  const zonesB = assignLandUseZones(mapB, computeMapFields(mapB));
  const countZone = (z, target) => {
    const idx = z.zoneByIndex.indexOf(target);
    let n = 0;
    for (let i = 0; i < z.grid.length; i++) if (z.grid[i] === idx) n++;
    return n;
  };
  assert.ok(
    countZone(zonesA, 'scrap_wastes') > countZone(zonesB, 'scrap_wastes'),
    'zoneMix must scale land-use zone footprints'
  );

  const baseMap = generateMap('rustbasin');
  baseMap.mapTheme = {
    ...baseMap.mapTheme,
    sky: { time: 0.72, lockNight: false, weatherBias: 'rain', haze: '#102030' },
  };
  const sim = new Simulation(baseMap, { enableAI: false });
  assert.equal(sim.weather.type, 'rain');
  assert.equal(sim.weather.bias, 'rain');
  assert.ok(Math.abs(sim.dayNight.timeOfDay - 0.72) < 1e-4, `expected timeOfDay=0.72, got ${sim.dayNight.timeOfDay}`);
  const saved = sim.serializeState();
  const sim2 = new Simulation(baseMap, { enableAI: false });
  sim2.restoreState(saved);
  assert.equal(sim2.weather.type, 'rain');
  assert.equal(sim2.weather.bias, 'rain');
  assert.ok(Math.abs(sim2.dayNight.timeOfDay - 0.72) < 1e-4);

  const nightMap = generateMap('rustbasin');
  nightMap.mapTheme = {
    ...nightMap.mapTheme,
    sky: { time: 0.4, lockNight: true, weatherBias: 'neon_rain', haze: '#0c1020' },
  };
  const simNight = new Simulation(nightMap, { enableAI: false });
  assert.equal(simNight.dayNight.forceNight, true);
  assert.equal(simNight.dayNight.timeOfDay, 0.85);
  assert.equal(simNight.weather.neonRain, true);
  assert.equal(simNight.weather.type, 'rain');
});

test('Phase 3 Preset & Procedural MapThemes: 21 preset packs, 4 procedural packs, Blackout Megaplex sky, curated seeds & bump C (#79)', async () => {
  const { PRESET_MAP_THEMES, PROCEDURAL_MAP_THEMES } = await import('../src/game/map/mapThemes.js');
  const { getSceneKitById } = await import('../src/game/map/sceneKits/index.js');

  const prebuiltIds = MAP_CATALOG.filter((m) => m.id !== 'procedural').map((m) => m.id);
  assert.equal(prebuiltIds.length, 21);
  assert.equal(Object.keys(PRESET_MAP_THEMES).length, 21, 'Expected 21 preset MapTheme packs');
  assert.equal(Object.keys(PROCEDURAL_MAP_THEMES).length, 4, 'Expected 4 procedural MapTheme packs');

  for (const id of prebuiltIds) {
    const t = PRESET_MAP_THEMES[id];
    assert.ok(t, `Missing preset MapTheme for ${id}`);
    assert.equal(t.id, id);
    assert.ok(t.kits.length >= 10 && t.kits.length <= 14, `${id}: kits=${t.kits.length}`);
    assert.ok(t.kits.includes(t.hero), `${id}: missing hero ${t.hero} in kits`);
    for (const kid of t.kits) {
      assert.ok(getSceneKitById(kid), `${id}: unknown kit id "${kid}"`);
    }
    assert.ok(new Set(t.districtStyles).size >= 2, `${id}: districtStyles must have >=2 distinct values`);
  }

  const blackout = generateMap('blackout_megaplex');
  assert.equal(blackout.mapTheme.id, 'blackout_megaplex');
  assert.equal(blackout.mapTheme.sky.lockNight, true);
  assert.equal(blackout.mapTheme.sky.weatherBias, 'neon_rain');
  const simBlackout = new Simulation(blackout, { enableAI: false });
  assert.equal(simBlackout.dayNight.forceNight, true);
  assert.equal(simBlackout.dayNight.timeOfDay, 0.85);
  assert.equal(simBlackout.weather.neonRain, true);
});

test('Phase 3 Hazard Grounding: cause scenes, warning perimeter sq_hazard tiles, exclusive hazard hues, explored minimap marks & round-trip (#80)', async () => {
  const { PROP_SIGNAGE_MOUNTS } = await import('../src/engine/render/signagePass.js');
  const { MinimapController } = await import('../src/ui/minimap.js');

  const hazardSignTypes = new Set(
    Object.entries(PROP_SIGNAGE_MOUNTS)
      .filter(([, mounts]) => mounts.some((m) => m.slotType === 'hazard'))
      .map(([type]) => type)
  );
  assert.ok(hazardSignTypes.has('jerseyBarrierRun'), 'jerseyBarrierRun must carry sq_hazard mount');
  assert.ok(hazardSignTypes.has('checkpointBarricade'), 'checkpointBarricade must carry sq_hazard mount');

  for (const mapId of ['neon_undercity', 'terrace_mesa', 'nomad_badlands', 'sunken_harbor']) {
    const map = generateMap(mapId);
    const propById = new Map(map.props.map((p) => [p.id, p]));
    const hazardSites = map.sceneSites.filter((s) => Boolean(s.hazardKind));
    assert.ok(hazardSites.length >= 6, `${mapId}: expected grounded hazard sites`);

    for (const hs of hazardSites) {
      assert.ok(hs.propIds.length >= 1, `${mapId}: hazard site ${hs.id} must place perimeter/cause props`);
      const hasHazardSign = hs.propIds.some((pid) => hazardSignTypes.has(propById.get(pid)?.type));
      assert.ok(hasHazardSign, `${mapId}: hazard site ${hs.id} must mount sq_hazard perimeter tile`);
    }

    for (const gv of map.geoVents || []) {
      const site = hazardSites.find((s) => s.anchorId === gv.id || Math.hypot(s.tx - gv.tx, s.tz - gv.tz) <= 5.5);
      assert.ok(site, `${mapId}: geoVent ${gv.id} must have a grounded wellhead scene`);
      assert.ok(site.utilityLinkIds.length >= 1, `${mapId}: geoVent ${gv.id} must link to worldGraph pipeline`);
    }
    for (const cl of map.cryoLeaks || []) {
      const site = hazardSites.find((s) => s.anchorId === cl.id);
      assert.ok(site, `${mapId}: cryoLeak ${cl.id} must have a grounded rupture/pump scene`);
      assert.ok(site.utilityLinkIds.length >= 1, `${mapId}: cryoLeak ${cl.id} must link to worldGraph pipeline`);
    }
    for (const st of map.streetTransformers || []) {
      const site = hazardSites.find((s) => s.anchorId === st.id || Math.hypot(s.tx - st.tx, s.tz - st.tz) <= 5.5);
      assert.ok(site, `${mapId}: transformer ${st.id} must have a grounded feeder scene`);
      assert.ok(site.utilityLinkIds.length >= 1, `${mapId}: transformer ${st.id} must link to worldGraph power`);
    }

    // Regular scenic sites must never emit reserved hazard warning hues
    const hazardWorldPts = [
      ...(map.geoVents || []).map((h) => ({ x: h.x, z: h.z })),
      ...(map.cryoLeaks || []).map((h) => ({ x: h.x, z: h.z })),
      ...(map.streetTransformers || []).map((h) => ({ x: h.x, z: h.z })),
      ...(map.seepNodes || []).map((n) => map.tileToWorld(n.tx, n.tz)),
    ];
    for (const em of map.ambientEmitters || []) {
      if (em.color && HAZARD_RESERVED_HUE_SET.has(em.color.toLowerCase())) {
        const nearHazard = hazardWorldPts.some((hp) => Math.hypot(hp.x - em.x, hp.z - em.z) <= 6.0);
        assert.ok(nearHazard, `${mapId}: reserved hazard hue ${em.color} appeared outside a hazard anchor`);
      }
    }
  }

  // Minimap renders explored-only glyphs for vents, leaks, transformers, bio-parks & chokes + save/net parity
  const sim = new Simulation({ mapId: 'terrace_mesa', enableAI: false });
  const sim2 = new Simulation({ mapId: 'terrace_mesa', enableAI: false });
  sim2.restoreState(sim.serializeState());
  const netSnap = sim.packNetSnapshot(0);
  assert.equal(sim2.hazards.geoVents.length, sim.hazards.geoVents.length);
  assert.equal(sim2.applyNetSnapshot(netSnap), true);

  const strokes = [];
  const mockCtx = {
    strokeStyle: '',
    fillStyle: '',
    lineWidth: 1,
    globalAlpha: 1,
    save() {},
    restore() {},
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    arc() {},
    fill() {},
    fillRect() {},
    strokeRect() {
      strokes.push(this.strokeStyle);
    },
    stroke() {
      strokes.push(this.strokeStyle);
    },
    translate() {},
    rotate() {},
    setLineDash() {},
    fillText() {},
  };
  const fakeCtrl = {
    _entityWorldPos: MinimapController.prototype._entityWorldPos,
    _isTileExplored: MinimapController.prototype._isTileExplored,
    _isTileVisible: MinimapController.prototype._isTileVisible,
    _teamColorHex: () => '#3899ff',
  };

  // Unexplored fog draws zero hazard marks
  const fogEmpty = new Uint8Array(MAP_SIZE * MAP_SIZE);
  MinimapController.prototype._drawExpansionFeatures.call(fakeCtrl, mockCtx, sim, fogEmpty, 0, 200, 200, 0);
  assert.equal(strokes.length, 0, 'Unexplored fog must suppress all hazard minimap marks');

  // Fully explored fog draws vents (amber), leaks (cyan-white), transformers (violet), parks & chokes
  const fogFull = new Uint8Array(MAP_SIZE * MAP_SIZE).fill(1);
  MinimapController.prototype._drawExpansionFeatures.call(fakeCtrl, mockCtx, sim, fogFull, 0, 200, 200, 0);
  assert.ok(strokes.includes(HAZARD_FAMILY_HUES.heat), 'Expected geoVent amber mark on explored minimap');
  assert.ok(strokes.includes(HAZARD_FAMILY_HUES.cryo), 'Expected cryoLeak cyan-white mark on explored minimap');
  assert.ok(strokes.includes(HAZARD_FAMILY_HUES.emp), 'Expected streetTransformer violet mark on explored minimap');
  assert.ok(strokes.includes('#3ee88b'), 'Expected stealthPark mark on explored minimap');
  assert.ok(strokes.includes('#f5b93b'), 'Expected collapsibleChoke mark on explored minimap');
});

test('Phase 3 Start Viewports: 100% of spawns across all 21 presets + procedural maps show road, lit scene & skyline sign (#81)', async () => {
  const { Camera } = await import('../src/engine/camera.js');
  const { PROP_SIGNAGE_MOUNTS } = await import('../src/engine/render/signagePass.js');
  const { getSceneKitById } = await import('../src/game/map/sceneKits/index.js');
  const { SCENE_BASE_KEEPOUT_RADIUS } = await import('../src/game/map/sceneComposer.js');

  // Verify pure isTileInStartViewport agrees with RTSCamera projection at CAMERA_DEFAULTS (16:9)
  const cam = new Camera();
  cam.jumpTo(101, 101, true);
  for (const [dtx, dtz, expectIn] of [
    [18, 0, true],
    [0, -18, true],
    [19, -2, true],
    [14, -14, false],
    [-18, 0, false],
  ]) {
    const p = cam.worldToScreen((50 + dtx + 0.5) * 2, 0, (50 + dtz + 0.5) * 2, 1600, 900);
    assert.equal(
      isTileInStartViewport(50, 50, 50 + dtx, 50 + dtz, 16 / 9),
      expectIn,
      `Pure projection mismatch at offset (${dtx}, ${dtz}) (cam=${JSON.stringify(p)})`
    );
  }

  const mapsToVerify = [
    ...MAP_CATALOG.map((m) => ({ label: m.id, map: generateMap(m.id) })),
    ...[
      { players: 2, theme: 'urban', seed: 9101 },
      { players: 3, theme: 'mesa', seed: 9202 },
      { players: 4, theme: 'archipelago', seed: 9303 },
      { players: 6, theme: 'wasteland', seed: 9404 },
    ].map((cfg) => ({
      label: `procedural-${cfg.players}p-${cfg.theme}-${cfg.seed}`,
      map: generateProceduralMap({ ...cfg }),
    })),
  ];

  let checkedSpawns = 0;
  let standoffMetCount = 0;
  for (const { label, map } of mapsToVerify) {
    assert.ok(map.spawns.length >= 2, `${label}: expected >=2 spawns`);
    for (let si = 0; si < map.spawns.length; si++) {
      const sp = map.spawns[si];
      checkedSpawns++;

      // (a) Road connected to spawn apron leaves the default 16:9 start viewport frame
      const visited = new Set();
      const queue = [];
      for (let dz = -12; dz <= 12; dz++) {
        for (let dx = -12; dx <= 12; dx++) {
          if (dx * dx + dz * dz > 144) continue;
          const rtx = sp.tx + dx;
          const rtz = sp.tz + dz;
          if (rtx < 0 || rtx >= map.size || rtz < 0 || rtz >= map.size) continue;
          const idx = rtz * map.size + rtx;
          if (map.biomes[idx] === BIOME.ASPHALT) {
            visited.add(idx);
            queue.push(idx);
          }
        }
      }
      let roadExitsViewport = false;
      for (let qi = 0; qi < queue.length && !roadExitsViewport; qi++) {
        const idx = queue[qi];
        const tx = idx % map.size;
        const tz = (idx - tx) / map.size;
        if (!isTileInStartViewport(sp.tx, sp.tz, tx, tz, 16 / 9)) continue;
        if (tx <= 2 || tx >= map.size - 3 || tz <= 2 || tz >= map.size - 3) {
          roadExitsViewport = true;
          break;
        }
        for (let dz = -1; dz <= 1 && !roadExitsViewport; dz++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dz === 0) continue;
            const ntx = tx + dx;
            const ntz = tz + dz;
            if (ntx < 0 || ntx >= map.size || ntz < 0 || ntz >= map.size) continue;
            const nIdx = ntz * map.size + ntx;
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
      assert.ok(roadExitsViewport, `${label} spawn ${si} (${sp.tx},${sp.tz}): road must leave start viewport`);

      // (b) >=1 lit non-abandoned scenic site inside start viewport & strictly outside 21x21 Yard build-pad
      const outsideYardPad = (tx, tz) => Math.abs(tx - sp.tx) > 10 || Math.abs(tz - sp.tz) > 10;
      const litScene = (map.sceneSites || []).find((s) => {
        if (s.rule || s.hazardKind || s.state === 'abandoned') return false;
        const kit = getSceneKitById(s.kitId);
        if (!kit || kit.lights.length === 0) return false;
        if (!outsideYardPad(s.tx, s.tz)) return false;
        return isTileInStartViewport(sp.tx, sp.tz, s.tx, s.tz, 16 / 9);
      });
      assert.ok(
        litScene,
        `${label} spawn ${si} (${sp.tx},${sp.tz}): expected >=1 lit scenic site in start viewport outside Yard build-pad`
      );
      if (Math.hypot(litScene.tx - sp.tx, litScene.tz - sp.tz) >= SCENE_BASE_KEEPOUT_RADIUS) {
        standoffMetCount++;
      }

      // (c) >=1 live skyline sign prop inside start viewport & strictly outside 21x21 Yard build-pad
      const hasSkylineSign = (map.props || []).some((p) => {
        if (!SKYLINE_SIGN_PROP_TYPES.has(p.type)) return false;
        if (p.colorStyle === DEAD_COLOR_STYLE) return false;
        if (!p.stage || !p.stage.startsWith('scene_')) return false;
        const mounts = PROP_SIGNAGE_MOUNTS[p.type];
        if (!mounts || mounts.every((m) => m.dead)) return false;
        const pt = map.worldToTile(p.x, p.z);
        if (!outsideYardPad(pt.tx, pt.tz)) return false;
        return isTileInStartViewport(sp.tx, sp.tz, pt.tx, pt.tz, 16 / 9);
      });
      assert.ok(
        hasSkylineSign,
        `${label} spawn ${si} (${sp.tx},${sp.tz}): expected >=1 live skyline sign prop in start viewport outside Yard build-pad`
      );
    }
  }
  assert.ok(
    checkedSpawns >= 80,
    `Expected >=80 checked spawns across 21 presets + 4 procedural maps, got ${checkedSpawns}`
  );
  assert.ok(
    standoffMetCount >= Math.floor(checkedSpawns * 0.9),
    `Expected >=90% of spawns to place vista outside ${SCENE_BASE_KEEPOUT_RADIUS}t stand-off (${standoffMetCount}/${checkedSpawns})`
  );
});

test('Phase 2a Objective Kits: every objective hosts one passable framing rule outside a 5u capture radius (#51)', async () => {
  const { RULE_OBJECTIVE_KITS, DEFAULT_SCENE_KITS } = await import('../src/game/map/sceneKits/index.js');
  assert.ok(
    RULE_OBJECTIVE_KITS.length >= 17,
    `Expected >=17 objective framing rule kits, got ${RULE_OBJECTIVE_KITS.length}`
  );
  assert.ok(DEFAULT_SCENE_KITS.length >= 45, `Expected >=45 total kits with rules, got ${DEFAULT_SCENE_KITS.length}`);

  for (const mapId of ['shattered_causeway', 'resonator_spire', 'rustbasin']) {
    const map = generateMap(mapId);
    const propById = new Map(map.props.map((p) => [p.id, p]));
    const ruleSites = map.sceneSites.filter((s) => Boolean(s.rule));
    assert.ok(ruleSites.length >= 8, `${mapId}: expected >=8 objective rule sites, got ${ruleSites.length}`);

    // One anchor, one rule: verify unique host:anchorId keys
    const anchorKeys = new Set();
    for (const site of ruleSites) {
      const key = `${site.rule.host}:${site.anchorId}`;
      assert.equal(anchorKeys.has(key), false, `${mapId}: duplicate rule site for ${key}`);
      anchorKeys.add(key);
      assert.equal(site.blocking, 'none', `${mapId}: rule site ${site.id} must be blocking='none'`);

      for (const pid of site.propIds) {
        const prop = propById.get(pid);
        assert.ok(prop, `${mapId}: rule site ${site.id} prop ${pid} must exist in map.props`);
        assert.ok(
          WAVE6_PASSABLE_PROP_TYPES.has(prop.type) || WAVE7_PASSABLE_PROP_TYPES.has(prop.type),
          `${mapId}: rule site ${site.id} prop ${prop.type} must be passable`
        );
        const dist = Math.hypot(prop.x - site.x, prop.z - site.z);
        assert.ok(
          dist >= 5.0 - 1e-4,
          `${mapId}: rule site ${site.id} prop ${prop.type} violates 5u capture radius (dist=${dist.toFixed(2)})`
        );
      }
    }

    // Verify all placed objectives on the map are hosted by a rule site
    for (const lm of map.techLandmarks || []) {
      assert.ok(anchorKeys.has(`techLandmark:${lm.id}`), `${mapId}: missing rule site for techLandmark ${lm.id}`);
    }
    for (const g of map.garrisons || []) {
      assert.ok(anchorKeys.has(`garrison:${g.id}`), `${mapId}: missing rule site for garrison ${g.id}`);
    }
    for (const ch of map.collapsibleChokes || []) {
      assert.ok(anchorKeys.has(`choke:${ch.id}`), `${mapId}: missing rule site for choke ${ch.id}`);
    }
    for (const ws of map.waystations || []) {
      assert.ok(anchorKeys.has(`waystation:${ws.id}`), `${mapId}: missing rule site for waystation ${ws.id}`);
    }
    for (const br of map.bridges || []) {
      assert.ok(anchorKeys.has(`bridge:${br.id}`), `${mapId}: missing rule site for bridge ${br.id}`);
    }
    for (let ri = 0; ri < (map.salvageNodes || []).length; ri++) {
      assert.ok(anchorKeys.has(`relay:${ri + 1}`), `${mapId}: missing rule site for salvage relay ${ri + 1}`);
    }
  }
});

// 98. Maglev Freight Route avoids intersecting Bridge Spans & Pylons
test('Maglev filleted route avoids intersecting bridge spans across generated maps', async () => {
  const { buildFilletedMaglevPath, distanceToBridgeObb, getBridgeObbList } =
    await import('../src/game/worldMechanics.js');
  for (const mapId of ['rustbasin', 'bridgehead', 'caldera', 'quadrant_megaplex', 'sunken_harbor', 'maglev_ringline']) {
    const map = generateMap(mapId);
    const obbs = getBridgeObbList(map.bridges);
    if (obbs.length === 0 || !Array.isArray(map.maglevRoute) || map.maglevRoute.length < 3) continue;
    const spline = buildFilletedMaglevPath(map.maglevRoute, 8.0, 8);
    for (const sp of spline.points) {
      for (const obb of obbs) {
        const d = distanceToBridgeObb(sp.x, sp.z, obb, 1.0, 1.0);
        assert.ok(d > 0.01, `${mapId}: maglev spline point (${sp.x.toFixed(1)}, ${sp.z.toFixed(1)}) intersects bridge`);
      }
    }
  }
});

test('resolveMapSeed unifies preset and procedural seed resolution across game and tests', async () => {
  const { MAP_SEEDS } = await import('../src/game/map/constants.js');
  const seenSeeds = new Set();
  for (const entry of MAP_CATALOG) {
    if (entry.id === 'procedural') continue;
    const resolved = resolveMapSeed(entry.id);
    assert.equal(resolved, MAP_SEEDS[entry.id], `${entry.id}: resolveMapSeed must return curated seed in MAP_SEEDS`);
    assert.ok(Number.isInteger(resolved) && resolved > 0, `${entry.id}: curated seed must be positive integer`);
    seenSeeds.add(resolved);
    const map = generateMap(entry.id);
    assert.equal(map.seed, resolved, `${entry.id}: generateMap(id) must use resolveMapSeed(id)`);
  }
  assert.equal(seenSeeds.size, 21, 'All 21 preset maps must have distinct curated seeds');

  assert.equal(resolveMapSeed('rustbasin', 9876), 9876, 'Explicit preset seed override must be honored');
  assert.equal(resolveMapSeed('procedural'), 1337, 'Procedural default seed must be deterministic (1337)');
  assert.equal(resolveMapSeed('procedural', 4242), 4242, 'Explicit procedural seed override must be honored');

  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false });
  assert.equal(sim.seed, resolveMapSeed('rustbasin'));
  assert.equal(sim.map.seed, resolveMapSeed('rustbasin'));
});

test('worldGraph.ts remains pure plain-data and every map builds worldGraph with bases, districts, maglev, and road queries (#38)', () => {
  const wgPath = path.resolve(process.cwd(), 'src/game/map/worldGraph.ts');
  const src = fs.readFileSync(wgPath, 'utf8');
  assert.equal(/\bfrom\s+['"][^'"]*(?:engine|ui|ai)\b/.test(src), false, 'worldGraph.ts must not import engine/ui/ai');
  assert.equal(
    /\b(?:Math\.random|Date\.now|window|document|class\s+)\b/.test(src),
    false,
    'worldGraph.ts must remain pure plain data'
  );

  const sampleMaps = [
    ...MAP_CATALOG.filter((m) => m.id !== 'procedural').map((m) => generateMap(m.id)),
    generateProceduralMap({ players: 2, theme: 'megacity', waterLevel: 'rivers', seed: 1001 }),
    generateProceduralMap({ players: 4, theme: 'wasteland', waterLevel: 'dry', seed: 3002 }),
  ];

  for (const map of sampleMaps) {
    assert.equal(map.mapgenVersion, MAPGEN_VERSION);
    assert.ok(map.worldGraph && Array.isArray(map.worldGraph.places) && Array.isArray(map.worldGraph.links));

    const bases = map.worldGraph.places.filter((p) => p.kind === 'base');
    const districts = map.worldGraph.places.filter((p) => p.kind === 'district');
    assert.equal(bases.length, map.spawns.length, `${map.id}: all spawns must be base places`);
    assert.equal(districts.length, map.urbanDistricts.length, `${map.id}: all districts must be district places`);

    // Plain-data JSON round-trip check
    const roundTrip = JSON.parse(JSON.stringify(map.worldGraph));
    assert.deepEqual(roundTrip, map.worldGraph, `${map.id}: worldGraph must be strictly plain data`);

    const roadLinks = map.worldGraph.links.filter(
      (l) => l.cls === 'highway' || l.cls === 'arterial' || l.cls === 'track'
    );
    assert.ok(roadLinks.length >= 1, `${map.id}: expected road links in worldGraph`);
    if (Array.isArray(map.maglevRoute) && map.maglevRoute.length >= 2) {
      const maglevLinks = map.worldGraph.links.filter((l) => l.cls === 'maglev');
      assert.ok(maglevLinks.length >= 1, `${map.id}: expected maglev links when maglevRoute is present`);
    }

    // Direct polyline tile query
    const firstLink = roadLinks[0];
    const midPt = firstLink.path[Math.floor(firstLink.path.length / 2)];
    const exactHits = findRoadLinksAtTile(map.worldGraph, midPt[0], midPt[1]);
    assert.ok(exactHits.length >= 1, `${map.id}: findRoadLinksAtTile must hit link midpoint`);
    const exactRoutes = queryWhereRoadGoes(map.worldGraph, midPt[0], midPt[1]);
    assert.ok(exactRoutes.length >= 1 && exactRoutes[0].exact, `${map.id}: queryWhereRoadGoes must return exact route`);
    assert.ok(exactRoutes[0].from && exactRoutes[0].to, `${map.id}: route must identify from and to places`);

    // Sample asphalt tiles across the map must all resolve via queryWhereRoadGoes
    let checked = 0;
    for (let tz = 4; tz < MAP_SIZE - 4 && checked < 25; tz += 7) {
      for (let tx = 4; tx < MAP_SIZE - 4 && checked < 25; tx += 7) {
        if (map.biomes[tz * MAP_SIZE + tx] !== BIOME.ASPHALT) continue;
        const routes = queryWhereRoadGoes(map.worldGraph, tx, tz);
        assert.ok(routes.length >= 1, `${map.id}: asphalt tile (${tx},${tz}) must answer where road goes`);
        checked++;
      }
    }
    assert.ok(checked > 0, `${map.id}: expected sampled asphalt tiles`);
  }
});

test('worldGraph adds resource places with non-paving tracks, 2-4 edge portals, and detour-based settlement loops (#39)', () => {
  const sampleMaps = [
    ...MAP_CATALOG.filter((m) => m.id !== 'procedural').map((m) => generateMap(m.id)),
    generateProceduralMap({ players: 2, theme: 'megacity', waterLevel: 'rivers', seed: 1001 }),
    generateProceduralMap({ players: 3, theme: 'acid_marsh', waterLevel: 'islands', seed: 2003 }),
    generateProceduralMap({ players: 4, theme: 'voltaic_caldera', waterLevel: 'rivers', seed: 3004 }),
    generateProceduralMap({ players: 6, theme: 'wasteland', waterLevel: 'dry', seed: 4002 }),
  ];

  for (const map of sampleMaps) {
    const { worldGraph } = map;
    const portals = worldGraph.places.filter((p) => p.kind === 'portal');
    const resources = worldGraph.places.filter((p) => p.kind === 'resource');
    const settlements = worldGraph.places.filter((p) => p.kind === 'base' || p.kind === 'district');

    assert.ok(
      portals.length >= 2 && portals.length <= 4,
      `${map.id}: expected 2-4 portal places in worldGraph, got ${portals.length}`
    );
    assert.equal(
      portals.length,
      (map.edgePortals || []).length,
      `${map.id}: edgePortals must match worldGraph portals`
    );

    for (const portal of portals) {
      const idx = portal.tz * MAP_SIZE + portal.tx;
      assert.equal(map.biomes[idx], BIOME.ASPHALT, `${map.id}: portal (${portal.tx},${portal.tz}) must be asphalt`);
      assert.equal(map.walkGrid[idx], 1, `${map.id}: portal (${portal.tx},${portal.tz}) must be walkable`);
      const hasPortalLink = worldGraph.links.some(
        (l) => (l.from === portal.id || l.to === portal.id) && (l.cls === 'highway' || l.cls === 'arterial')
      );
      assert.ok(hasPortalLink, `${map.id}: portal ${portal.name} must have a highway/arterial link`);
    }

    assert.ok(
      resources.length >= map.salvageNodes.length + map.seepNodes.length,
      `${map.id}: expected resource places for salvage/seep/scrap hubs`
    );
    const trackLinks = worldGraph.links.filter((l) => l.cls === 'track');
    assert.equal(trackLinks.length, resources.length, `${map.id}: every resource place should have a track link`);

    if (settlements.length >= 3) {
      const settlementIds = new Set(settlements.map((s) => s.id));
      const settlementLinks = worldGraph.links.filter(
        (l) => (l.cls === 'highway' || l.cls === 'arterial') && settlementIds.has(l.from) && settlementIds.has(l.to)
      );
      // A connected spanning tree has N-1 edges; >= N edges confirms at least one loop chord
      assert.ok(
        settlementLinks.length >= settlements.length,
        `${map.id}: expected detour loop chord among ${settlements.length} settlements (links=${settlementLinks.length})`
      );
    }
  }
});

test('crossings.ts remains pure and a water run straddling a polyline vertex gets a bridge (#40)', async () => {
  const crossingsPath = path.resolve(process.cwd(), 'src/game/map/crossings.ts');
  const src = fs.readFileSync(crossingsPath, 'utf8');
  assert.equal(/\bfrom\s+['"][^'"]*(?:engine|ui|ai)\b/.test(src), false, 'crossings.ts must not import engine/ui/ai');
  assert.equal(/\b(?:Math\.random|Date\.now|window|document)\b/.test(src), false, 'crossings.ts must remain pure');

  const { inspectPolylineAndStampCrossings } = await import('../src/game/map/crossings.js');
  const size = 64;
  const biomes = new Uint8Array(size * size);
  const heights = new Float32Array(size * size).fill(0.2);
  const walkGrid = new Uint8Array(size * size).fill(1);
  const buildGrid = new Uint8Array(size * size).fill(1);
  const moisture = new Float32Array(size * size).fill(0.2);

  // Paint an 8-tile-wide vertical river at x = 28..35
  for (let z = 0; z < size; z++) {
    for (let x = 28; x <= 35; x++) {
      const idx = z * size + x;
      biomes[idx] = BIOME.WATER;
      heights[idx] = -0.8;
      walkGrid[idx] = 0;
      buildGrid[idx] = 0;
    }
  }

  // Polyline with a vertex at (32, 32) directly in the middle of the water run!
  const pts = [
    [16, 32],
    [32, 32],
    [48, 32],
  ];
  const autoBridges = [];
  const tunnels = [];
  const result = inspectPolylineAndStampCrossings({
    pts,
    linkClass: 'highway',
    allowBridges: true,
    allowTunnels: true,
    paintAsphalt: true,
    halfWidth: 1.45,
    biomes,
    heights,
    walkGrid,
    buildGrid,
    moisture,
    spawns: [{ tx: 8, tz: 8 }],
    roadHeight: null,
    gridSize: size,
    seenBridgeMidpoints: [],
    seenTunnelMidpoints: [],
    autoBridges,
    tunnels,
  });

  assert.equal(result.rejected, false, 'Polyline crossing water across vertex must not be rejected');
  assert.equal(autoBridges.length, 1, 'Water run straddling a polyline vertex must produce 1 bridge');
  assert.equal(result.crossings.length, 1, 'Expected 1 bridge crossing record');
  assert.equal(result.crossings[0].kind, 'bridge');
  assert.ok(result.crossings[0].a[0] <= 27 && result.crossings[0].b[0] >= 36, 'Bridge must anchor on both dry banks');
  assert.equal(biomes[32 * size + 32], BIOME.ASPHALT, 'Bridge deck at mid-river vertex must be walkable asphalt');
  assert.equal(walkGrid[32 * size + 32], 1);
});

test('buildMapBridges reads crossings from worldGraph without hard-coded map id branches (#41)', () => {
  const roadsPath = path.resolve(process.cwd(), 'src/game/map/roadsAndUrban.ts');
  const src = fs.readFileSync(roadsPath, 'utf8');
  assert.equal(/\bmap\.id\s*===\s*['"]/.test(src), false, 'buildMapBridges must not branch on hard-coded map IDs');

  for (const id of [
    'rustbasin',
    'bridgehead',
    'slag_delta',
    'fourway_overpass',
    'grand_causeway',
    'spire_citadel_hex',
  ]) {
    const map = generateMap(id);
    assert.ok(map.bridges.length >= 3, `${id}: expected >= 3 bridges built from worldGraph crossings`);
    const bridgeIdsInGraph = new Set();
    for (const link of map.worldGraph.links) {
      for (const cr of link.crossings) {
        if (cr.bridgeId) bridgeIdsInGraph.add(cr.bridgeId);
      }
    }
    for (const br of map.bridges) {
      assert.ok(bridgeIdsInGraph.has(br.id), `${id}: bridge ${br.id} must be backed by a worldGraph crossing`);
    }
  }
});

test('Every base concrete pad touches a road tile and salvage pads create no orphan asphalt fragments (#42)', () => {
  const sampleMaps = [
    ...['rustbasin', 'six_sector_ring', 'terrace_mesa', 'shattered_causeway', 'resonator_spire'].map((id) =>
      generateMap(id)
    ),
    ...[101, 202, 303].map((seed) => generateMap('procedural', seed)),
  ];

  for (const map of sampleMaps) {
    for (let i = 0; i < map.spawns.length; i++) {
      const s = map.spawns[i];
      let touchesRoad = false;
      for (let dz = -8; dz <= 8 && !touchesRoad; dz++) {
        for (let dx = -8; dx <= 8 && !touchesRoad; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== 8) continue;
          const tx = s.tx + dx;
          const tz = s.tz + dz;
          if (
            tx >= 0 &&
            tx < MAP_SIZE &&
            tz >= 0 &&
            tz < MAP_SIZE &&
            map.biomes[tz * MAP_SIZE + tx] === BIOME.ASPHALT
          ) {
            touchesRoad = true;
          }
        }
      }
      assert.ok(touchesRoad, `${map.id}(${map.seed}) spawn ${i}: concrete base pad must touch BIOME.ASPHALT`);
    }
  }
});

test('Cut-and-fill road profile varies elevation across terrain and no preset flattens all roads to one height (#43)', async () => {
  const { stampCutAndFillRoadPolyline } = await import('../src/game/map/crossings.js');

  // 1. Verify no preset flattens all road tiles to one single height, and spawns stay pathfindable
  for (const entry of MAP_CATALOG.filter((m) => m.id !== 'procedural')) {
    const map = generateMap(entry.id);
    const distinctHeights = new Set();
    for (let i = 0; i < map.biomes.length; i++) {
      if (map.biomes[i] === BIOME.ASPHALT) {
        distinctHeights.add(Math.round(map.heights[i] * 100));
      }
    }
    assert.ok(
      distinctHeights.size >= 8,
      `${entry.id}: expected cut-and-fill road elevation variation (>=8 distinct heights), got ${distinctHeights.size}`
    );
  }

  // 2. Verify flat core + smoothstep blended side skirts on a hillside
  const size = 48;
  const biomes = new Uint8Array(size * size);
  const heights = new Float32Array(size * size);
  const walkGrid = new Uint8Array(size * size).fill(1);
  const buildGrid = new Uint8Array(size * size).fill(1);
  for (let z = 0; z < size; z++) {
    for (let x = 0; x < size; x++) {
      heights[z * size + x] = 0.2 + Math.max(0, (x - 16) * 0.08);
    }
  }
  const origZ24 = heights[24 * size + 24];
  stampCutAndFillRoadPolyline({
    pts: [
      [8, 24],
      [40, 24],
    ],
    halfWidth: 1.25,
    skirtWidth: 2.0,
    biomes,
    heights,
    walkGrid,
    buildGrid,
    minFloor: 0.1,
    gridSize: size,
  });
  // Core tiles across road width share the centerline height (flat cross-section)
  assert.equal(
    Math.abs(heights[23 * size + 24] - heights[24 * size + 24]) < 1e-4,
    true,
    'Road core must be level side-to-side'
  );
  assert.equal(biomes[24 * size + 24], BIOME.ASPHALT);
  // Road rises smoothly along the hill from x=12 to x=36
  assert.ok(heights[24 * size + 36] > heights[24 * size + 12] + 0.5, 'Road elevation must rise with terrain');
  // Side skirt stays non-asphalt DIRT while blending terrain elevation
  assert.equal(biomes[26 * size + 24], BIOME.DIRT);
  assert.notEqual(heights[26 * size + 24], origZ24);
});

test('Viaduct crossings span dry low ground between plateaus and cliff tunnels get roofed portals (#43)', async () => {
  const { precomputeCrossingCandidates, inspectPolylineAndStampCrossings } =
    await import('../src/game/map/crossings.js');

  // Two high plateaus (x<=22 and x>=38 at h=1.0) separated by dry low ground (h=0.1)
  const size = 64;
  const biomes = new Uint8Array(size * size);
  const heights = new Float32Array(size * size).fill(0.1);
  const walkGrid = new Uint8Array(size * size).fill(1);
  const buildGrid = new Uint8Array(size * size).fill(1);
  const fineKeepout = new Uint8Array(size * size);
  for (let z = 0; z < size; z++) {
    for (let x = 0; x < size; x++) {
      if (x <= 22 || x >= 38) heights[z * size + x] = 1.0;
    }
  }
  const cands = precomputeCrossingCandidates({
    biomes,
    heights,
    walkGrid,
    fineKeepout,
    spawns: [{ tx: 8, tz: 8 }],
    gridSize: size,
    cellStep: 4,
    cw: Math.ceil(size / 4),
    mode: 'highway',
  });
  let hasViaductCandidate = false;
  for (const list of cands.values()) {
    if (list.some((c) => c.kind === 'viaduct')) {
      hasViaductCandidate = true;
      break;
    }
  }
  assert.ok(hasViaductCandidate, 'Plateau-to-plateau dry low ground must produce viaduct candidates');

  const autoBridges = [];
  const tunnels = [];
  const stampRes = inspectPolylineAndStampCrossings({
    pts: [
      [18, 32],
      [42, 32],
    ],
    linkClass: 'highway',
    allowBridges: true,
    allowTunnels: true,
    paintAsphalt: true,
    biomes,
    heights,
    walkGrid,
    buildGrid,
    spawns: [{ tx: 8, tz: 8 }],
    gridSize: size,
    seenBridgeMidpoints: [],
    seenTunnelMidpoints: [],
    autoBridges,
    tunnels,
  });
  assert.ok(
    stampRes.crossings.some((c) => c.kind === 'viaduct'),
    'Dry plateau-to-plateau span must record a viaduct crossing'
  );
  assert.equal(autoBridges.length, 0, 'Dry-ground viaduct must not leak into water-only autoBridges');
  assert.ok(heights[32 * size + 30] >= 0.65, 'Viaduct deck across dry low ground must stay elevated');

  // Verify cliff tunnels receive Wave 7 roofed tunnel portals and roof vent decks
  const orb = generateMap('orbital_graveyard', 4242);
  assert.ok(orb.tunnels.length >= 1, 'orbital_graveyard must include >=1 cliff tunnel');
  assert.ok(
    orb.props.some((p) => p.type === 'roofedTunnelPortal') && orb.props.some((p) => p.type === 'tunnelRoofVentDeck'),
    'Cliff tunnels must be framed with roofedTunnelPortal and tunnelRoofVentDeck props'
  );
});

test('Bridge-shaped props obey worldGraph rules: 0 cloverleafs without highway junction, <=1 severed overpass with alternate route, and bridgePropsNotOnLink === 0 (#44)', async () => {
  const dressingPath = path.resolve(process.cwd(), 'src/game/map/networkDressing.ts');
  const src = fs.readFileSync(dressingPath, 'utf8');
  assert.equal(/\bfrom\s+['"][^'"]*(?:engine|ui|ai)\b/.test(src), false, 'networkDressing.ts must stay pure');
  assert.equal(/\b(?:Math\.random|Date\.now|window|document)\b/.test(src), false, 'networkDressing.ts must stay pure');

  const { createWorldGraph, addPlace, addLink, hasAlternateRoadRoute } = await import('../src/game/map/worldGraph.js');
  const { placeGraphBridgeProps } = await import('../src/game/map/networkDressing.js');
  const { auditMap } = await import('../src/game/map/mapAudit.js');
  const { SeededRNG } = await import('../src/engine/math.js');

  // 1. Map with NO highway-highway junction places 0 highwayCloverleafs
  const baseMap = generateMap('rustbasin');
  const noJuncGraph = createWorldGraph();
  const pA = addPlace(noJuncGraph, 'base', 32, 32, 'Base A');
  const pB = addPlace(noJuncGraph, 'district', 96, 32, 'Dist B');
  const pC = addPlace(noJuncGraph, 'base', 32, 140, 'Base C');
  const pD = addPlace(noJuncGraph, 'district', 96, 140, 'Dist D');
  addLink(noJuncGraph, 'highway', pA.id, pB.id, [
    [32, 32],
    [96, 32],
  ]);
  addLink(noJuncGraph, 'highway', pC.id, pD.id, [
    [32, 140],
    [96, 140],
  ]);

  const noJuncMap = {
    ...baseMap,
    worldGraph: noJuncGraph,
    props: [],
    vignettes: [],
  };
  const occupied = new Set();
  const usedCrystals = new Set();
  const rng = new SeededRNG(12345);
  const districtTileIndex = new Int16Array(MAP_SIZE * MAP_SIZE).fill(-1);
  const crystalBuildingClearance = new Uint8Array(MAP_SIZE * MAP_SIZE);
  const propTileMap = new Uint8Array(MAP_SIZE * MAP_SIZE);
  placeGraphBridgeProps({
    map: noJuncMap,
    rng,
    occupied,
    usedCrystals,
    propTileMap,
    crystalBuildingClearance,
    districtTileIndex,
    maxPropCap: 4000,
    farEnough: () => true,
    registerProp: (type, tx, tz, sMin, sMax, yaw = 0) => {
      const w = noJuncMap.tileToWorld(tx, tz);
      const prop = {
        id: noJuncMap.props.length + 1,
        stage: 'network_bridges',
        type,
        x: w.x,
        y: 0.2,
        z: w.z,
        yaw: yaw ?? 0,
        scale: sMin,
      };
      noJuncMap.props.push(prop);
      return prop;
    },
  });
  assert.equal(
    noJuncMap.props.filter((p) => p.type === 'highwayCloverleaf').length,
    0,
    'Map without highway-highway junction must place 0 highwayCloverleaf props'
  );
  assert.equal(auditMap(noJuncMap).bridgePropsNotOnLink, 0);

  // Stray bridge-shaped props placed off-graph are caught by bridgePropsNotOnLink
  const strayW = noJuncMap.tileToWorld(90, 90);
  noJuncMap.props.push(
    { id: 9001, stage: 'test', type: 'highwayCloverleaf', x: strayW.x, y: 0.2, z: strayW.z, yaw: 0, scale: 1 },
    { id: 9002, stage: 'test', type: 'ruinedOverpass', x: strayW.x + 4, y: 0.2, z: strayW.z, yaw: 0, scale: 1 },
    { id: 9003, stage: 'test', type: 'pipeBridge', x: strayW.x + 8, y: 0.2, z: strayW.z, yaw: 0, scale: 1 }
  );
  assert.equal(auditMap(noJuncMap).bridgePropsNotOnLink, 3, 'auditMap must flag all 3 stray bridge-shaped props');

  // 2. Real maps have <= 1 severed overpass with alternate route intact & bridgePropsNotOnLink === 0
  let sawSevered = false;
  for (const id of ['rustbasin', 'caldera', 'quadrant_megaplex', 'fourway_overpass']) {
    const m = generateMap(id);
    const rep = auditMap(m);
    assert.equal(rep.bridgePropsNotOnLink, 0, `${id}: expected bridgePropsNotOnLink === 0`);
    assert.equal(rep.severedLinksWithoutAlternateRoute, 0, `${id}: severed link must keep alternate road route`);
    assert.ok(rep.severedLinksCount <= 1, `${id}: expected <= 1 severed link`);
    assert.ok(rep.bridgePropsByType.ruinedOverpass <= 1, `${id}: expected <= 1 ruinedOverpass`);

    const severed = m.worldGraph.links.filter((l) => l.state === 'severed');
    for (const sl of severed) {
      sawSevered = true;
      assert.equal(
        hasAlternateRoadRoute(m.worldGraph, sl.id, sl.from, sl.to),
        true,
        `${id}: severed link ${sl.id} must have an alternate road route`
      );
      assert.ok(
        m.vignettes.some((v) => v.kind === 'severed_overpass'),
        `${id}: severed link must record severed_overpass vignette`
      );
    }
  }
  assert.ok(sawSevered, 'Expected at least one sample map to contain a severed-overpass scene');
});

test('Power lines and pipelines route as worldGraph links with Places, raised catenary cap, and crossing-only pipeBridges (#45)', async () => {
  const dressingPath = path.resolve(process.cwd(), 'src/game/map/networkDressing.ts');
  const dressingSrc = fs.readFileSync(dressingPath, 'utf8');
  assert.equal(
    dressingSrc.includes('buildPowerCorridor(28, 30') || dressingSrc.includes('buildPowerCorridor(162, 160'),
    false,
    'Hard-coded fixed power corridors must not exist in networkDressing.ts (#45)'
  );
  assert.equal(
    fs.existsSync(path.resolve(process.cwd(), 'src/game/map/vignettes.ts')),
    false,
    'Legacy vignettes.ts must be deleted after porting to SceneKits (#49)'
  );

  const { pushCatenaryLink } = await import('../src/game/map/networkDressing.js');
  const { getPlaceById, findPipelineCrossings, distanceToPath } = await import('../src/game/map/worldGraph.js');
  const { auditMap } = await import('../src/game/map/mapAudit.js');

  // Verify catenary cap no longer truncates at 96 for power links
  const testMap = generateMap('rustbasin');
  testMap.catenaryLinks = [];
  for (let i = 0; i < 128; i++) {
    pushCatenaryLink(testMap, { x: i * 2, y: 8, z: 10 }, { x: i * 2 + 2, y: 8, z: 10 }, 0.8, 'power');
  }
  assert.equal(testMap.catenaryLinks.length, 128, 'Power catenaryLinks must not be truncated at 96 (#45)');

  let totalPipeBridges = 0;
  for (const id of ['rustbasin', 'bridgehead', 'caldera', 'six_sector_ring', 'shattered_causeway']) {
    const map = generateMap(id);
    const rep = auditMap(map);
    assert.equal(rep.utilityLinksMissingPlaceCount, 0, `${id}: all power/pipeline links must have Place at both ends`);
    assert.equal(rep.powerPylonsNotOnLink, 0, `${id}: all utilityPowerPylon props must sit on power links`);
    assert.equal(rep.bridgePropsNotOnLink, 0, `${id}: all pipeBridge props must sit at pipeline crossings`);
    assert.equal(
      map.vignettes.some((v) => v.kind === 'high_voltage_corridor'),
      false,
      `${id}: legacy high_voltage_corridor vignette must be removed`
    );

    const powerLinks = map.worldGraph.links.filter((l) => l.cls === 'power');
    const pipeLinks = map.worldGraph.links.filter((l) => l.cls === 'pipeline');
    assert.ok(powerLinks.length >= 2, `${id}: expected >= 2 power links`);
    assert.ok(pipeLinks.length >= 2, `${id}: expected >= 2 pipeline links`);
    for (const l of [...powerLinks, ...pipeLinks]) {
      assert.ok(getPlaceById(map.worldGraph, l.from), `${id}: link ${l.id} missing from Place`);
      assert.ok(getPlaceById(map.worldGraph, l.to), `${id}: link ${l.id} missing to Place`);
    }

    const pylons = map.props.filter((p) => p.type === 'utilityPowerPylon');
    const pipeRuns = map.props.filter((p) => p.type === 'pipelineSegmentRun');
    const pipeBridges = map.props.filter((p) => p.type === 'pipeBridge');
    assert.ok(pylons.length >= 4, `${id}: expected >= 4 utilityPowerPylon props along power links`);
    assert.ok(pipeRuns.length >= 4, `${id}: expected >= 4 pipelineSegmentRun props along pipeline links`);
    totalPipeBridges += pipeBridges.length;

    const crossings = findPipelineCrossings(map.worldGraph, map.biomes, MAP_SIZE);
    for (const pb of pipeBridges) {
      const t = map.worldToTile(pb.x, pb.z);
      assert.ok(
        crossings.some((c) => Math.hypot(c.tx - t.tx, c.tz - t.tz) <= 5.5),
        `${id}: pipeBridge at (${t.tx},${t.tz}) must sit at a pipeline crossing over road or water`
      );
      assert.ok(
        pipeLinks.some((l) => distanceToPath(t.tx, t.tz, l.path) <= 5.5),
        `${id}: pipeBridge must belong to a pipeline link`
      );
    }
  }
  assert.ok(
    totalPipeBridges >= 1,
    'Expected at least one pipeBridge at pipeline road/water crossings across sample maps'
  );
});

test('Shared terrain fields, widened lanes, and land-use zones are pure, complete on outskirts, and deterministic (#47)', async () => {
  assert.equal(MAPGEN_VERSION, 4, 'MAPGEN_VERSION must be bumped to 4 for Phase 3 themes & curated seeds');

  for (const relPath of ['src/game/map/fields.ts', 'src/game/map/landUse.ts']) {
    const src = fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
    assert.equal(/\bfrom\s+['"][^'"]*(?:engine|ui|ai)\b/.test(src), false, `${relPath} must not import engine/ui/ai`);
    assert.equal(
      /\b(?:Math\.(?:sin|cos|tan|atan2|pow|exp|log|sqrt|random)|Date\.now|window|document)\b/.test(src),
      false,
      `${relPath} must be pure and free of transcendental maths`
    );
  }

  const { ZONE_IDS, ZONE_NONE, buildWalkableOutskirtsMask, getZoneAt } = await import('../src/game/map/landUse.js');

  const sampleMaps = [
    generateMap('rustbasin'),
    generateMap('bridgehead'),
    generateMap('caldera'),
    generateMap('quadrant_megaplex'),
    generateMap('six_sector_ring'),
    generateProceduralMap({ players: 2, theme: 'megacity', waterLevel: 'rivers', seed: 1001 }),
    generateProceduralMap({ players: 4, theme: 'wasteland', waterLevel: 'dry', seed: 3002 }),
  ];

  for (const map of sampleMaps) {
    assert.ok(map.fields, `${map.id}: expected map.fields`);
    assert.ok(map.zones, `${map.id}: expected map.zones`);

    const { fields, zones } = map;
    const N = MAP_SIZE * MAP_SIZE;
    assert.equal(fields.slope.length, N);
    assert.equal(fields.distToWater.length, N);
    assert.equal(fields.distToCliff.length, N);
    assert.equal(fields.distToRoad.length, N);
    assert.equal(fields.distToDistrict.length, N);
    assert.equal(fields.spawnPathDistances.length, map.spawns.length);
    assert.equal(fields.lanes.length, N);
    assert.equal(zones.grid.length, N);
    assert.deepEqual(zones.zoneByIndex, ZONE_IDS);

    // Every walkable outskirts tile has exactly one valid ZoneId; non-outskirts tiles have ZONE_NONE
    const outskirts = buildWalkableOutskirtsMask(map);
    let outskirtsCount = 0;
    let laneOutskirtsCount = 0;
    const seenZones = new Set();
    for (let tz = 0; tz < MAP_SIZE; tz++) {
      for (let tx = 0; tx < MAP_SIZE; tx++) {
        const idx = tz * MAP_SIZE + tx;
        const zByte = zones.grid[idx];
        const zId = getZoneAt(zones, tx, tz);
        if (outskirts[idx]) {
          outskirtsCount++;
          assert.ok(zByte < ZONE_IDS.length, `${map.id}: outskirts tile (${tx},${tz}) missing zone`);
          assert.equal(zId, ZONE_IDS[zByte]);
          seenZones.add(zId);
          if (fields.lanes[idx]) laneOutskirtsCount++;
        } else {
          assert.equal(zByte, ZONE_NONE, `${map.id}: non-outskirts tile (${tx},${tz}) should be ZONE_NONE`);
          assert.equal(zId, null);
        }
      }
    }
    assert.ok(outskirtsCount > 5000, `${map.id}: expected substantial walkable outskirts`);
    assert.ok(seenZones.size >= 4, `${map.id}: expected >=4 distinct zones, saw ${[...seenZones].join(', ')}`);
    assert.ok(
      laneOutskirtsCount > 100 && laneOutskirtsCount < outskirtsCount * 0.75,
      `${map.id}: lanes should cover corridors without blanketing all outskirts (${laneOutskirtsCount}/${outskirtsCount})`
    );

    // Lanes cover spawns and resource fields (salvageNodes, seepNodes, initialCrystals)
    for (let si = 0; si < map.spawns.length; si++) {
      const s = map.spawns[si];
      assert.equal(fields.lanes[s.tz * MAP_SIZE + s.tx], 1, `${map.id}: spawn ${si} must lie on lane mask`);
      assert.equal(fields.spawnPathDistances[si][s.tz * MAP_SIZE + s.tx], 0);
    }
    for (const n of map.salvageNodes) {
      let nearLane = false;
      for (let dz = -4; dz <= 4 && !nearLane; dz++) {
        for (let dx = -4; dx <= 4 && !nearLane; dx++) {
          const tx = n.tx + dx;
          const tz = n.tz + dz;
          if (tx >= 0 && tx < MAP_SIZE && tz >= 0 && tz < MAP_SIZE && fields.lanes[tz * MAP_SIZE + tx]) {
            nearLane = true;
          }
        }
      }
      assert.ok(nearLane, `${map.id}: salvageNode (${n.tx},${n.tz}) must be reached by lanes`);
    }
    for (const n of map.seepNodes) {
      let nearLane = false;
      for (let dz = -5; dz <= 5 && !nearLane; dz++) {
        for (let dx = -5; dx <= 5 && !nearLane; dx++) {
          const tx = n.tx + dx;
          const tz = n.tz + dz;
          if (tx >= 0 && tx < MAP_SIZE && tz >= 0 && tz < MAP_SIZE && fields.lanes[tz * MAP_SIZE + tx]) {
            nearLane = true;
          }
        }
      }
      assert.ok(nearLane, `${map.id}: seepNode (${n.tx},${n.tz}) must be reached by lanes`);
    }
    for (const c of map.initialCrystals) {
      let nearLane = false;
      for (let dz = -6; dz <= 6 && !nearLane; dz++) {
        for (let dx = -6; dx <= 6 && !nearLane; dx++) {
          const tx = c.tx + dx;
          const tz = c.tz + dz;
          if (tx >= 0 && tx < MAP_SIZE && tz >= 0 && tz < MAP_SIZE && fields.lanes[tz * MAP_SIZE + tx]) {
            nearLane = true;
          }
        }
      }
      assert.ok(nearLane, `${map.id}: crystal (${c.tx},${c.tz}) must be near a lane`);
    }

    // Widened corridor width check: spawn-to-spawn midpoint on lane has lateral width >= 3 tiles
    const s0 = map.spawns[0];
    if (map.biomes[s0.tz * MAP_SIZE + s0.tx] !== BIOME.WATER) {
      let laneWidth = 0;
      for (let d = -2; d <= 2; d++) {
        if (fields.lanes[s0.tz * MAP_SIZE + (s0.tx + d)]) laneWidth++;
      }
      assert.ok(laneWidth >= 3, `${map.id}: lane must be widened (>=3 tiles across)`);
    }
  }

  // Determinism check across identical seeds
  const presetA = generateMap('bridgehead', 1337);
  const presetB = generateMap('bridgehead', 1337);
  assert.deepEqual(presetA.fields, presetB.fields);
  assert.deepEqual(presetA.zones, presetB.zones);

  const procA = generateProceduralMap({ players: 3, theme: 'acid_marsh', waterLevel: 'islands', seed: 7777 });
  const procB = generateProceduralMap({ players: 3, theme: 'acid_marsh', waterLevel: 'islands', seed: 7777 });
  assert.deepEqual(procA.fields, procB.fields);
  assert.deepEqual(procA.zones, procB.zones);
});

test('SceneKit contract and deterministic sceneComposer preserve base keepout, spurs, unmet-need abandonment, <=2% path delta, and Phase 1 audit invariants (#48)', async () => {
  for (const relPath of ['src/game/map/sceneKits/types.ts', 'src/game/map/sceneComposer.ts']) {
    const src = fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
    assert.equal(/\bfrom\s+['"][^'"]*(?:engine|ui|ai)\b/.test(src), false, `${relPath} must not import engine/ui/ai`);
    assert.equal(
      /\b(?:Math\.(?:sin|cos|tan|atan2|pow|exp|log|sqrt|random)|Date\.now|window|document)\b/.test(src),
      false,
      `${relPath} must remain pure and free of transcendental maths`
    );
  }

  const { composeSceneKits, SCENE_BASE_KEEPOUT_RADIUS } = await import('../src/game/map/sceneComposer.js');
  const { auditMap } = await import('../src/game/map/mapAudit.js');
  const { createWorldGraph, addPlace } = await import('../src/game/map/worldGraph.js');
  const { computeMapFields } = await import('../src/game/map/fields.js');
  const { assignLandUseZones } = await import('../src/game/map/landUse.js');

  const testKits = [
    {
      id: 'test_rule_relay',
      name: 'Breaker Scrapyard',
      zones: ['scrap_wastes', 'industrial_fringe', 'open_flats'],
      tier: 'major',
      site: {
        want: [
          ['nearRoad', 2],
          ['flat', 1],
        ],
        veto: ['spawnZone', 'resourceKeepout', 'onWater', 'lane'],
        spacing: 24,
        footprint: [5, 5],
      },
      access: 'arterial',
      nucleus: { propType: 'supplyHelipad', dx: 0, dz: 0, surface: 'land', blocksPath: false },
      satellites: [{ propType: 'steamVentGrate', dx: 2, dz: 0, surface: 'land', blocksPath: false, optional: true }],
      ground: { padRadius: 1, padBiome: 'concrete', markings: 'depot', stain: 'oil' },
      needs: ['power'],
      lights: [{ dx: 0, dz: 2, color: '#ffaa33', radius: 8, intensity: 0.8, dynamic: true }],
      emitters: [{ dx: 0, dz: 0, kind: 'flare', intensity: 0.85, color: '#ff8833' }],
      signs: [{ dx: -1, dz: 2, propType: 'cantileverSignMast', ownerTinted: true }],
      states: ['intact', 'abandoned'],
      blocking: 'none',
      rule: { host: 'relay' },
      maxCount: 2,
    },
    {
      id: 'test_refuel_depot',
      name: 'Highway Refuel Stop',
      zones: ['industrial_fringe', 'market_fringe', 'border', 'open_flats'],
      tier: 'major',
      site: {
        want: [
          ['nearRoad', 3],
          ['flat', 2],
        ],
        veto: ['spawnZone', 'resourceKeepout', 'lane', 'nearWater'],
        spacing: 26,
        footprint: [5, 5],
      },
      access: 'highway',
      nucleus: { propType: 'fuelCanopyBay', dx: 0, dz: 0, surface: 'land', blocksPath: true },
      satellites: [
        { propType: 'storageTankCluster', dx: 2, dz: -1, surface: 'land', blocksPath: true, optional: true },
        { propType: 'jerseyBarrierRun', dx: -2, dz: 1, surface: 'land', blocksPath: true, optional: true },
      ],
      ground: { padRadius: 1, padBiome: 'concrete', markings: 'lanes', stain: 'oil' },
      needs: ['power'],
      feeds: ['pipeline'],
      lights: [{ dx: 0, dz: 2, color: '#ffb84d', radius: 9, intensity: 0.8, dynamic: true }],
      emitters: [{ dx: 1, dz: -1, kind: 'steam', intensity: 0.75 }],
      signs: [{ dx: 2, dz: 2, propType: 'cantileverSignMast' }],
      states: ['intact', 'abandoned', 'ruined'],
      blocking: 'offLane',
      maxCount: 2,
    },
    {
      id: 'test_outpost_track',
      name: 'Frontier Listening Track',
      zones: ['energy_belt', 'crystal_blight', 'waterfront', 'open_flats'],
      tier: 'minor',
      site: {
        want: [
          ['offDistrict', 1],
          ['flat', 1],
        ],
        veto: ['spawnZone', 'resourceKeepout', 'lane'],
        spacing: 24,
        footprint: [3, 3],
      },
      access: 'track',
      nucleus: { propType: 'hologramProjectorPad', dx: 0, dz: 0, surface: 'land', blocksPath: false },
      satellites: [],
      ground: { padRadius: 0, padBiome: 'none' },
      lights: [],
      emitters: [{ dx: 0, dz: 0, kind: 'hologram', intensity: 0.7, color: '#44e0ff' }],
      signs: [],
      states: ['intact'],
      blocking: 'none',
      maxCount: 2,
    },
  ];

  // 1. Default generated maps expose sceneSites array
  const defaultMap = generateMap('rustbasin');
  assert.ok(Array.isArray(defaultMap.sceneSites));

  // 2. Compose kits onto real maps, verify invariants, spurs, keepouts, determinism & Phase 1 audit
  for (const mapId of ['rustbasin', 'bridgehead', 'quadrant_megaplex']) {
    const mapA = generateMap(mapId, 1337, { previewOnly: true });
    const mapB = generateMap(mapId, 1337, { previewOnly: true });
    const basePf = new Pathfinder(mapA);
    const baseSpawnDist = basePf.findPath(mapA.spawns[0].tx, mapA.spawns[0].tz, mapA.spawns[1].tx, mapA.spawns[1].tz, {
      smooth: false,
    }).length;

    const resA = composeSceneKits(mapA, testKits);
    const resB = composeSceneKits(mapB, testKits);
    assert.deepEqual(resA.sites, resB.sites, `${mapId}: sceneSites must be deterministic`);
    assert.deepEqual(mapA.props, mapB.props, `${mapId}: scene props must be deterministic`);
    assert.deepEqual(mapA.worldGraph, mapB.worldGraph, `${mapId}: worldGraph after scenes must be deterministic`);

    assert.ok(resA.sites.length >= 3, `${mapId}: expected >= 3 composed sites, got ${resA.sites.length}`);
    assert.ok(resA.spursAdded >= 2, `${mapId}: expected >= 2 road spurs added, got ${resA.spursAdded}`);

    for (const site of resA.sites) {
      // Base keepout check
      for (const sp of mapA.spawns) {
        assert.ok(
          Math.hypot(site.tx - sp.tx, site.tz - sp.tz) >= SCENE_BASE_KEEPOUT_RADIUS,
          `${mapId}: site ${site.id} violated base keepout radius`
        );
      }
      // Road/track-served sites must join worldGraph as 'scene' Place + matching Link
      if (site.access !== 'none') {
        assert.ok(site.placeId !== null, `${mapId}: road-served site ${site.id} must have a worldGraph Place`);
        const pl = mapA.worldGraph.places.find((p) => p.id === site.placeId);
        assert.ok(pl && pl.kind === 'scene', `${mapId}: site ${site.id} Place must have kind 'scene'`);
        assert.ok(site.spurLinkId !== null, `${mapId}: road-served site ${site.id} must have a spur Link`);
        const lnk = mapA.worldGraph.links.find((l) => l.id === site.spurLinkId);
        assert.ok(lnk && lnk.cls === site.access, `${mapId}: spur Link must match access class ${site.access}`);
      }
      // OffLane blocking parts stay off lanes
      if (site.blocking === 'offLane') {
        assert.equal(mapA.fields.lanes[site.tz * MAP_SIZE + site.tx], 0, `${mapId}: offLane site must stay off lanes`);
      }
    }

    // Spawn-to-spawn path length delta <= 2%
    const afterPf = new Pathfinder(mapA);
    afterPf.updatePropObstacles(
      mapA.props.map((p) => {
        const t = mapA.worldToTile(p.x, p.z);
        const passable = p.type === 'supplyHelipad' || p.type === 'steamVentGrate' || p.type === 'hologramProjectorPad';
        return { blocksPath: !passable, blockedTiles: passable ? [] : [t.tz * MAP_SIZE + t.tx] };
      })
    );
    const afterSpawnDist = afterPf.findPath(
      mapA.spawns[0].tx,
      mapA.spawns[0].tz,
      mapA.spawns[1].tx,
      mapA.spawns[1].tz,
      { smooth: false }
    ).length;
    assert.ok(afterSpawnDist >= 2, `${mapId}: spawns must remain connected after scene composition`);
    assert.ok(
      afterSpawnDist <= baseSpawnDist * 1.02 + 1,
      `${mapId}: spawn-to-spawn path delta exceeded 2% (${baseSpawnDist} -> ${afterSpawnDist})`
    );

    // Phase 1 mapAudit invariants must stay green after scene composition
    const audit = auditMap(mapA);
    assert.equal(audit.roadEndsNotAtPlace, 0, `${mapId}: roadEndsNotAtPlace must stay 0 after scene spurs`);
    assert.equal(audit.orphanAsphaltFragments, 0, `${mapId}: orphanAsphaltFragments must stay 0 after scene spurs`);
    assert.equal(audit.asphaltOnWaterNoStructure, 0, `${mapId}: asphaltOnWaterNoStructure must stay 0`);
    assert.equal(audit.utilityLinksMissingPlaceCount, 0, `${mapId}: utilityLinksMissingPlaceCount must stay 0`);
    assert.equal(audit.allSpawnsConnectedByPavedLinks, true, `${mapId}: paved spawn connectivity must hold`);
  }

  // 3. Unmet dependency ('pipeline') builds site in 'abandoned' state with lights/signs omitted
  const unmetMap = generateMap('rustbasin', 1337, { previewOnly: true });
  // Strip all pipeline links so no pipeline source exists
  unmetMap.worldGraph.links = unmetMap.worldGraph.links.filter((l) => l.cls !== 'pipeline');
  unmetMap.sceneSites = [];
  unmetMap.props = [];
  unmetMap.ambientEmitters = [];
  const pipeNeedKit = {
    id: 'test_needs_pipe',
    name: 'Pump House',
    zones: ['industrial_fringe', 'scrap_wastes', 'open_flats'],
    tier: 'minor',
    site: {
      want: [['flat', 2]],
      veto: ['spawnZone', 'resourceKeepout'],
      spacing: 20,
      footprint: [3, 3],
    },
    access: 'none',
    nucleus: { propType: 'supplyHelipad', dx: 0, dz: 0, surface: 'land', blocksPath: false },
    satellites: [],
    ground: { padRadius: 0, padBiome: 'none' },
    needs: ['pipeline'],
    lights: [{ dx: 0, dz: 1, color: '#ffaa33', radius: 8, intensity: 0.9, dynamic: true }],
    emitters: [{ dx: 0, dz: 0, kind: 'steam', intensity: 0.8 }],
    signs: [{ dx: 1, dz: 0, propType: 'cantileverSignMast' }],
    states: ['intact', 'abandoned'],
    blocking: 'none',
    maxCount: 1,
  };
  const unmetRes = composeSceneKits(unmetMap, [pipeNeedKit]);
  assert.equal(unmetRes.sites.length, 1);
  assert.equal(unmetRes.sites[0].state, 'abandoned', 'Unmet pipeline dependency must build site in abandoned state');
  assert.equal(
    unmetMap.props.some((p) => p.type === 'cantileverSignMast'),
    false,
    'Abandoned site must omit signs'
  );
  assert.equal(unmetMap.ambientEmitters.length, 0, 'Abandoned site must omit lights/emitters');
  assert.ok(unmetMap.props.length >= 1, 'Abandoned site must still place its nucleus prop');
  for (const p of unmetMap.props) {
    assert.equal(p.colorStyle, DEAD_COLOR_STYLE, 'Abandoned site props must use DEAD_COLOR_STYLE');
  }

  // 4. Fixed-order drop when a blocking site lengthens spawn-to-spawn path > 2%
  const sz = 64;
  const biomes = new Uint8Array(sz * sz).fill(BIOME.CLIFF);
  const walkGrid = new Uint8Array(sz * sz).fill(0);
  const buildGrid = new Uint8Array(sz * sz).fill(0);
  const heights = new Float32Array(sz * sz).fill(2.0);
  const moisture = new Float32Array(sz * sz).fill(0.1);
  // Carve a long corridor along z=32 and a slightly longer detour along z=44..46
  for (let x = 8; x <= 55; x++) {
    for (let z = 30; z <= 34; z++) {
      const idx = z * sz + x;
      biomes[idx] = BIOME.DIRT;
      walkGrid[idx] = 1;
      buildGrid[idx] = 1;
      heights[idx] = 0.2;
    }
  }
  // Pinch z=30..34 at x=32 down to 1 tile wide (z=32) and add a long detour around z=48 (> 10% longer)
  for (let z = 30; z <= 34; z++) {
    if (z === 32) continue;
    const idx = z * sz + 32;
    biomes[idx] = BIOME.CLIFF;
    walkGrid[idx] = 0;
    buildGrid[idx] = 0;
    heights[idx] = 2.0;
  }
  for (let z = 32; z <= 48; z++) {
    for (const x of [24, 40]) {
      const idx = z * sz + x;
      biomes[idx] = BIOME.DIRT;
      walkGrid[idx] = 1;
      buildGrid[idx] = 1;
      heights[idx] = 0.2;
    }
  }
  for (let x = 24; x <= 40; x++) {
    const idx = 48 * sz + x;
    biomes[idx] = BIOME.DIRT;
    walkGrid[idx] = 1;
    buildGrid[idx] = 1;
    heights[idx] = 0.2;
  }

  const wg = createWorldGraph();
  addPlace(wg, 'base', 10, 32, 'Base 1');
  addPlace(wg, 'base', 53, 32, 'Base 2');
  const synthMap = {
    id: 'synth_choke',
    seed: 101,
    theme: 'wasteland',
    isProcedural: true,
    expansion: false,
    terrainFeatures: {},
    forceNight: false,
    neonRain: false,
    ionStormBias: null,
    size: sz,
    tileSize: 2,
    worldSize: sz * 2,
    heights,
    cornerHeights: new Float32Array((sz + 1) * (sz + 1)).fill(0.2),
    baseCornerHeights: new Float32Array((sz + 1) * (sz + 1)).fill(0.2),
    craterDepth: new Float32Array(sz * sz),
    biomes,
    moisture,
    walkGrid,
    buildGrid,
    tiles: biomes,
    seepNodes: [],
    seeps: [],
    salvageNodes: [],
    initialCrystals: [],
    props: [],
    urbanDistricts: [],
    spawns: [
      { tx: 10, tz: 32 },
      { tx: 53, tz: 32 },
    ],
    worldGraph: wg,
    inBounds: (tx, tz) => tx >= 0 && tx < sz && tz >= 0 && tz < sz,
    worldToTile: (wx, wz) => ({ tx: Math.floor(wx / 2), tz: Math.floor(wz / 2) }),
    tileToWorld: (tx, tz) => ({ x: (tx + 0.5) * 2, z: (tz + 0.5) * 2 }),
    getHeightAtWorld: () => 0.2,
    getHeightAt: () => 0.2,
    getBiomeAtWorld: () => BIOME.DIRT,
    sculptCrater: () => null,
    flattenCraterArea: () => null,
  };
  synthMap.fields = computeMapFields(synthMap);
  synthMap.zones = assignLandUseZones(synthMap, synthMap.fields);
  // Clear lanes at (32, 32) synthetically so only Step 8 path-delta validation catches the choke blockage
  synthMap.fields.lanes.fill(0);

  const chokeKit = {
    id: 'test_choke_blocker',
    name: 'Wall Blocker',
    zones: ['open_flats'],
    tier: 'minor',
    site: {
      want: [['midMap', 5]],
      veto: ['spawnZone'],
      spacing: 12,
      footprint: [1, 1],
    },
    access: 'none',
    nucleus: { propType: 'concreteRetainingWall', dx: 0, dz: 0, surface: 'land', blocksPath: true },
    satellites: [],
    ground: { padRadius: 0, padBiome: 'none' },
    lights: [],
    emitters: [],
    signs: [],
    states: ['intact'],
    blocking: 'offLane',
    maxCount: 1,
  };

  const dropRes = composeSceneKits(synthMap, [chokeKit], { candidateStride: 1 });
  assert.equal(dropRes.droppedForValidation, 1, 'Choke-blocking site lengthening path >2% must be dropped in Step 8');
  assert.equal(dropRes.sites.length, 0, 'Dropped site must be removed from sceneSites');
  assert.equal(synthMap.props.length, 0, 'Dropped site must roll back its props cleanly');
});

test('Seeded placeNames grammar fills unique canonical names for every worldGraph Place and syncs sceneSites with zero src/ai imports (#53)', async () => {
  const { assignSeededPlaceNames } = await import('../src/game/map/placeNames.js');
  const { createWorldGraph, addPlace } = await import('../src/game/map/worldGraph.js');
  const { composeSceneKits } = await import('../src/game/map/sceneComposer.js');

  // 1. Purity check: nothing under src/game/ imports src/ai
  const gameDir = path.resolve(process.cwd(), 'src/game');
  const srcAiDir = path.resolve(process.cwd(), 'src/ai');
  const walkFiles = (dir) => {
    const out = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) out.push(...walkFiles(full));
      else if (entry.isFile() && /\.(?:ts|js)$/.test(entry.name)) out.push(full);
    }
    return out;
  };
  const importRe = /(?:\bfrom\s*|import\s*\(\s*|import\s+)['"]([^'"]+)['"]/g;
  for (const filePath of walkFiles(gameDir)) {
    const src = fs.readFileSync(filePath, 'utf8');
    let m;
    while ((m = importRe.exec(src)) !== null) {
      const spec = m[1];
      const resolved = spec.startsWith('.') ? path.resolve(path.dirname(filePath), spec) : spec;
      const hitsSrcAi =
        resolved === srcAiDir || resolved.startsWith(srcAiDir + path.sep) || /(?:^|\/)src\/ai(?:\/|$)/.test(spec);
      assert.equal(
        hitsSrcAi,
        false,
        `${path.relative(process.cwd(), filePath)} must not import from src/ai (found "${spec}")`
      );
    }
  }
  const placeNamesSrc = fs.readFileSync(path.resolve(gameDir, 'map/placeNames.ts'), 'utf8');
  assert.equal(/\b(?:Math\.random|Date\.now|window|document)\b/.test(placeNamesSrc), false);

  // 2. Identical (mapId, seed) produces identical place names across runs (presets + procedural)
  for (const mapId of ['rustbasin', 'bridgehead', 'caldera', 'maglev_ringline', 'sunken_harbor']) {
    const mapA = generateMap(mapId, 1337);
    const mapB = generateMap(mapId, 1337);
    assert.deepEqual(
      mapA.worldGraph.places.map((p) => p.name),
      mapB.worldGraph.places.map((p) => p.name),
      `${mapId}: place names must be identical across runs for same (mapId, seed)`
    );
  }
  const procA = generateProceduralMap({ players: 4, theme: 'megacity', waterLevel: 'rivers', seed: 4242 });
  const procB = generateProceduralMap({ players: 4, theme: 'megacity', waterLevel: 'rivers', seed: 4242 });
  assert.deepEqual(
    procA.worldGraph.places.map((p) => p.name),
    procB.worldGraph.places.map((p) => p.name),
    'procedural: place names must be identical across runs for same seed'
  );

  // 3. Every preset + procedural map has non-empty unique names for all worldGraph places
  const allToCheck = [
    ...MAP_CATALOG.filter((m) => m.id !== 'procedural').map((m) => generateMap(m.id)),
    procA,
    generateProceduralMap({ players: 2, theme: 'wasteland', waterLevel: 'dry', seed: 777 }),
    generateProceduralMap({ players: 6, theme: 'acid_marsh', waterLevel: 'islands', seed: 888 }),
  ];

  for (const map of allToCheck) {
    const places = map.worldGraph.places;
    assert.ok(places.length > 0, `${map.id}: expected worldGraph places`);
    const seen = new Set();
    for (const p of places) {
      assert.equal(typeof p.name, 'string', `${map.id}: place ${p.id} name must be string`);
      const trimmed = p.name.trim();
      assert.ok(trimmed.length > 0, `${map.id}: place ${p.id} (${p.kind}) must have non-empty name`);
      const key = trimmed.toLowerCase();
      assert.equal(seen.has(key), false, `${map.id}: duplicate place name "${trimmed}"`);
      seen.add(key);
    }

    // Verify urbanDistricts and edgePortals match their canonical Place names
    for (const d of map.urbanDistricts) {
      const match = places.find((p) => p.kind === 'district' && Math.hypot(p.tx - d.cx, p.tz - d.cz) <= 3);
      assert.ok(match && d.label === match.name, `${map.id}: district label "${d.label}" must match Place.name`);
    }
    for (const ep of map.edgePortals || []) {
      const match = places.find((p) => p.kind === 'portal' && Math.hypot(p.tx - ep.tx, p.tz - ep.tz) <= 3);
      assert.ok(match && ep.label === match.name, `${map.id}: portal label "${ep.label}" must match Place.name`);
    }
  }

  // 4. Sync with sceneSites when sceneSites exist (both road-linked and off-grid sites)
  const sceneMap = generateMap('rustbasin', 1337, { previewOnly: true });
  const sampleKits = [
    {
      id: 'place_name_road_kit',
      name: 'Placeholder Road Site',
      zones: ['industrial_fringe', 'scrap_wastes', 'open_flats'],
      tier: 'minor',
      site: { want: [['flat', 2]], veto: ['spawnZone', 'resourceKeepout'], spacing: 18, footprint: [3, 3] },
      access: 'arterial',
      nucleus: { propType: 'supplyHelipad', dx: 0, dz: 0, surface: 'land', blocksPath: false },
      satellites: [],
      ground: { padRadius: 0, padBiome: 'none' },
      needs: [],
      lights: [],
      emitters: [],
      signs: [],
      states: ['intact'],
      blocking: 'none',
      maxCount: 2,
    },
    {
      id: 'place_name_none_kit',
      name: 'Placeholder Unlinked Site',
      zones: ['open_flats', 'scrap_wastes'],
      tier: 'minor',
      site: { want: [['flat', 2]], veto: ['spawnZone', 'resourceKeepout'], spacing: 18, footprint: [3, 3] },
      access: 'none',
      nucleus: { propType: 'supplyHelipad', dx: 0, dz: 0, surface: 'land', blocksPath: false },
      satellites: [],
      ground: { padRadius: 0, padBiome: 'none' },
      needs: [],
      lights: [],
      emitters: [],
      signs: [],
      states: ['intact'],
      blocking: 'none',
      maxCount: 2,
    },
  ];
  composeSceneKits(sceneMap, sampleKits);
  assert.ok(sceneMap.sceneSites.length >= 2, 'Expected composed sceneSites');
  assignSeededPlaceNames(sceneMap, 1337);
  const placeById = new Map(sceneMap.worldGraph.places.map((p) => [p.id, p]));
  const siteNamesSeen = new Set();
  for (const site of sceneMap.sceneSites) {
    assert.ok(site.name && site.name.trim().length > 0, 'Every sceneSite must have non-empty name');
    assert.equal(siteNamesSeen.has(site.name.toLowerCase()), false, `Duplicate sceneSite name: ${site.name}`);
    siteNamesSeen.add(site.name.toLowerCase());
    if (site.placeId !== null) {
      const pl = placeById.get(site.placeId);
      assert.ok(pl, 'Linked sceneSite placeId must exist in worldGraph');
      assert.equal(site.name, pl.name, 'sceneSite name must stay synced with its canonical Place.name');
    }
  }

  // 5. Collision disambiguator stress test across all 6 PlaceKinds
  const stressWg = createWorldGraph();
  const kinds = ['base', 'district', 'scene', 'resource', 'junction', 'portal'];
  for (let i = 0; i < 600; i++) {
    addPlace(stressWg, kinds[i % kinds.length], 10 + (i % 160), 10 + Math.floor(i / 4), '');
  }
  assignSeededPlaceNames({ id: 'stress', seed: 999, size: 192, worldGraph: stressWg }, 999);
  const stressSeen = new Set();
  for (const p of stressWg.places) {
    assert.ok(p.name.trim().length > 0, `Stress place ${p.id} must have non-empty name`);
    const key = p.name.toLowerCase();
    assert.equal(stressSeen.has(key), false, `Stress collision detected for "${p.name}"`);
    stressSeen.add(key);
  }
});

test('District skirts, highway gateway sign mounts, link lane clearance, non-blocking track dressing, and link-weighted traffic (#52)', () => {
  const sampleMaps = [
    generateMap('rustbasin', 1337),
    generateMap('quadrant_megaplex', 1337),
    generateMap('bridgehead', 1337),
    generateMap('caldera', 1337),
    generateProceduralMap({ players: 4, theme: 'megacity', waterLevel: 'rivers', seed: 4242 }),
  ];

  const isBlockingProp = (p) =>
    (Boolean(PROP_SPECS[p.type]) || WAVE7_CRASHED_HULK_PARTS.includes(p.type)) &&
    p.type !== 'skyDrone' &&
    p.type !== 'acidIslet' &&
    !WAVE6_PASSABLE_PROP_TYPES.has(p.type) &&
    !WAVE7_PASSABLE_PROP_TYPES.has(p.type) &&
    PROP_SPECS[p.type]?.passable !== true;

  for (const map of sampleMaps) {
    // 1. Every highway link entry to a district has a gateway sign mount within 6 tiles
    const entries = findDistrictHighwayEntries(map.worldGraph, map.urbanDistricts);
    assert.ok(entries.length > 0, `${map.id}: expected highway district entries`);
    for (const entry of entries) {
      const ew = map.tileToWorld(entry.tx, entry.tz);
      const hasMount = map.props.some((p) => {
        if (!GATEWAY_SIGN_MOUNT_TYPES.has(p.type)) return false;
        const distTiles = Math.hypot(p.x - ew.x, p.z - ew.z) / TILE_SIZE;
        return distTiles <= 6.5;
      });
      assert.ok(
        hasMount,
        `${map.id}: missing gateway sign mount near highway entry (${entry.tx}, ${entry.tz}) to district ${entry.districtIndex}`
      );
    }

    // 2. District skirt props compose around district outward perimeters
    const skirtProps = map.props.filter((p) => p.stage === 'district_skirt');
    assert.ok(skirtProps.length > 0, `${map.id}: expected district_skirt perimeter props`);

    // 3. Link lane clearance: blocking props never sit on asphalt or intact link lanes (all stages)
    const linkLaneMask = buildLinkLaneClearanceMask(map);
    for (const p of map.props) {
      if (!isBlockingProp(p)) continue;
      const tx = Math.floor(p.x / TILE_SIZE);
      const tz = Math.floor(p.z / TILE_SIZE);
      if (tx < 0 || tx >= MAP_SIZE || tz < 0 || tz >= MAP_SIZE) continue;
      const idx = tz * MAP_SIZE + tx;
      assert.notEqual(
        map.biomes[idx],
        BIOME.ASPHALT,
        `${map.id}: blocking prop ${p.type} (${p.stage}) sat on ASPHALT at (${tx},${tz})`
      );
      assert.equal(
        linkLaneMask[idx],
        0,
        `${map.id}: blocking prop ${p.type} (${p.stage}) violated link lane clearance at (${tx},${tz})`
      );
    }

    // 4. Track markers remain strictly render-only and never alter walkGrid, buildGrid, or propGrid
    const simCheck = new Simulation({ mapId: map.id, mapSeed: map.seed, enableAI: false });
    const hasTrackLink = Boolean(map.worldGraph?.links?.some((l) => l.cls === 'track' && l.path.length >= 2));
    if (hasTrackLink) {
      assert.ok(Array.isArray(map.trackMarkers) && map.trackMarkers.length > 0, `${map.id}: expected trackMarkers`);
    }
    if (Array.isArray(map.trackMarkers) && map.trackMarkers.length > 0) {
      const blockingPropTiles = new Set();
      const simSpawnBounds = simCheck.map.spawns.map((sp) => getSpawnZoneBounds(sp));
      const simSalvage = simCheck.map.salvageNodes || [];
      const addBlockedIfValid = (bx, bz) => {
        if (bx < 0 || bx >= MAP_SIZE || bz < 0 || bz >= MAP_SIZE) return;
        const bIdx = bz * MAP_SIZE + bx;
        const biome = simCheck.map.biomes[bIdx];
        if (biome === BIOME.ASPHALT || biome === BIOME.CONCRETE) return;
        if (simCheck.map.walkGrid[bIdx] !== 1) return;
        if (simSpawnBounds.some((sb) => bx >= sb.minX && bx <= sb.maxX && bz >= sb.minZ && bz <= sb.maxZ)) return;
        if (simSalvage.some((sn) => Math.abs(bx - sn.tx) <= 2 && Math.abs(bz - sn.tz) <= 2)) return;
        blockingPropTiles.add(bIdx);
      };
      for (const p of simCheck.map.props) {
        if (!isBlockingProp(p)) continue;
        const fp = PROP_SPECS[p.type]?.footprint ?? 1;
        if (fp >= 2) {
          const tx0 = Math.floor(p.x / TILE_SIZE - 0.5);
          const tz0 = Math.floor(p.z / TILE_SIZE - 0.5);
          for (let dz = 0; dz < 2; dz++) {
            for (let dx = 0; dx < 2; dx++) addBlockedIfValid(tx0 + dx, tz0 + dz);
          }
        } else {
          const pt = simCheck.map.worldToTile(p.x, p.z);
          addBlockedIfValid(pt.tx, pt.tz);
        }
      }
      for (const m of map.trackMarkers) {
        assert.ok(
          m.tx >= 0 && m.tx < MAP_SIZE && m.tz >= 0 && m.tz < MAP_SIZE,
          `${map.id}: track marker out of bounds`
        );
        const idx = m.tz * MAP_SIZE + m.tx;
        assert.equal(
          simCheck.pathfinder.propGrid[idx],
          blockingPropTiles.has(idx) ? 1 : 0,
          `${map.id}: track marker must never alter propGrid at (${m.tx},${m.tz})`
        );
      }
    }
  }

  // 5. Link-weighted traffic: highways carry significantly more ground traffic per tile than spurs deterministically
  for (const mapId of ['rustbasin', 'quadrant_megaplex']) {
    const simA = new Simulation({ mapId, mapSeed: 1337, enableAI: false });
    const simB = new Simulation({ mapId, mapSeed: 1337, enableAI: false });
    assert.equal(simA.groundTraffic.length, 680, `${mapId}: expected 680 ground cars`);
    assert.deepEqual(
      simA.groundTraffic.slice(0, 40).map((c) => [c.tx, c.tz, c.nextTx, c.nextTz]),
      simB.groundTraffic.slice(0, 40).map((c) => [c.tx, c.tz, c.nextTx, c.nextTz]),
      `${mapId}: ground traffic spawns must be deterministic for same seed`
    );

    const weights = classifyRoadLinkWeights(simA.map);
    let hwTiles = 0;
    let spurTiles = 0;
    for (const [tx, tz] of simA._roadSpawnTiles) {
      const w = weights[tz * MAP_SIZE + tx];
      if (w >= ROAD_WEIGHT_HIGHWAY) hwTiles++;
      else if (w <= ROAD_WEIGHT_SPUR) spurTiles++;
    }
    let hwCars = 0;
    let spurCars = 0;
    for (const car of simA.groundTraffic) {
      const w = weights[car.tz * MAP_SIZE + car.tx];
      if (w >= ROAD_WEIGHT_HIGHWAY) hwCars++;
      else if (w <= ROAD_WEIGHT_SPUR) spurCars++;
    }
    assert.ok(hwTiles > 0, `${mapId}: expected highway spawn tiles`);
    const hwDensity = hwCars / hwTiles;
    const spurDensity = spurTiles > 0 ? spurCars / spurTiles : 0;
    assert.ok(
      hwCars > spurCars && (spurTiles === 0 || hwDensity > spurDensity * 3.0),
      `${mapId}: expected highways (cars=${hwCars}, density=${hwDensity.toFixed(2)}) to carry >3x per-tile traffic vs spurs (cars=${spurCars}, density=${spurDensity.toFixed(2)})`
    );
  }
});

test('Natural-only outskirts scatter filtered by terrain mask and zone, off scenes, districts, links & lanes (#54)', () => {
  const NATURAL_OUTSKIRTS_PROPS = new Set([
    'acidIslet',
    'rockCrag',
    'boulderField',
    'rockSpire',
    'treeCluster',
    'cyberPineGrove',
    'deadTree',
    'stumpCluster',
    'sporeFern',
    'reedBed',
    'marshFungus',
    'dryGrassTuft',
    'thornScrub',
    'bushMoss',
  ]);
  const SCATTER_STAGES = new Set(['acid_islet', 'rock_crag', 'tree_cluster', 'spore_fern', 'bush_moss']);
  const FORBIDDEN_SCATTER_STAGES = new Set(['sky_drone', 'frontier_outpost', 'scatter']);
  const rockZones = new Set([
    'energy_belt',
    'border',
    'scrap_wastes',
    'open_flats',
    'crystal_blight',
    'industrial_fringe',
  ]);
  const treeZones = new Set(['waterfront', 'market_fringe', 'crystal_blight', 'open_flats', 'border']);
  const fernZones = new Set(['crystal_blight', 'waterfront', 'scrap_wastes', 'open_flats', 'market_fringe', 'border']);
  const bushZones = new Set(['waterfront', 'crystal_blight', 'market_fringe', 'open_flats', 'border', 'scrap_wastes']);
  const ALLOWED_ZONES_BY_PROP = {
    acidIslet: new Set(['waterfront', 'crystal_blight', 'scrap_wastes', 'open_flats', 'border']),
    rockCrag: rockZones,
    boulderField: rockZones,
    rockSpire: rockZones,
    treeCluster: treeZones,
    cyberPineGrove: treeZones,
    deadTree: treeZones,
    stumpCluster: treeZones,
    sporeFern: fernZones,
    reedBed: new Set([...fernZones, ...bushZones]),
    marshFungus: new Set([...fernZones, ...bushZones]),
    dryGrassTuft: new Set([...fernZones, ...bushZones]),
    thornScrub: new Set([...fernZones, ...bushZones]),
    bushMoss: bushZones,
  };

  const maps = [
    generateMap('rustbasin', 1337),
    generateMap('bridgehead', 1337),
    generateMap('caldera', 1337),
    generateMap('quadrant_megaplex', 1337),
    generateProceduralMap({ players: 4, theme: 'megacity', waterLevel: 'rivers', seed: 4242 }),
    generateProceduralMap({ players: 4, theme: 'acid_marsh', waterLevel: 'islands', seed: 888 }),
  ];

  for (const map of maps) {
    assert.ok(
      map.props.length >= 1800 && map.props.length <= 4800,
      `${map.id}: expected prop count 1800..4800, got ${map.props.length}`
    );

    const linkCoreMask = buildLinkCoreMask(map);
    const lanesMask = map.fields?.lanes;
    const report = auditMap(map);
    assert.equal(report.outskirtsStructuresOutsideScene, 0, `${map.id}: expected 0 built scatter outside scenes/links`);
    assert.ok(
      report.emptyOutskirtsRatio >= 0.7,
      `${map.id}: expected emptyOutskirtsRatio >= 0.70, got ${report.emptyOutskirtsRatio} (${report.outskirtsTilesEmpty}/${report.outskirtsTilesTotal}, scenes=${map.sceneSites?.length}, props=${map.props.length})`
    );

    const sceneTiles = new Set();
    for (const site of map.sceneSites || []) {
      const hw = Math.max(1, Math.ceil((site.footprint?.[0] ?? 3) * 0.5));
      const hh = Math.max(1, Math.ceil((site.footprint?.[1] ?? 3) * 0.5));
      for (let dz = -hh; dz <= hh; dz++) {
        for (let dx = -hw; dx <= hw; dx++) {
          sceneTiles.add((site.tz + dz) * MAP_SIZE + (site.tx + dx));
        }
      }
    }

    let naturalScatterCount = 0;
    for (const p of map.props) {
      assert.equal(
        FORBIDDEN_SCATTER_STAGES.has(p.stage),
        false,
        `${map.id}: legacy outskirts stage ${p.stage} must be removed`
      );
      if (!SCATTER_STAGES.has(p.stage)) continue;
      naturalScatterCount++;
      assert.ok(
        NATURAL_OUTSKIRTS_PROPS.has(p.type),
        `${map.id}: outskirts scatter stage ${p.stage} placed non-natural ${p.type}`
      );

      const pt = map.worldToTile(p.x, p.z);
      const idx = pt.tz * MAP_SIZE + pt.tx;
      assert.equal(
        sceneTiles.has(idx),
        false,
        `${map.id}: ${p.type} scattered inside scene footprint at (${pt.tx},${pt.tz})`
      );
      assert.equal(linkCoreMask[idx], 0, `${map.id}: ${p.type} scattered onto linkCoreMask at (${pt.tx},${pt.tz})`);
      if (lanesMask) {
        assert.equal(lanesMask[idx], 0, `${map.id}: ${p.type} scattered onto tactical lane at (${pt.tx},${pt.tz})`);
      }
      for (const d of map.urbanDistricts) {
        assert.ok(
          Math.hypot(pt.tx - d.cx, pt.tz - d.cz) > d.radius + 2 - 1e-6,
          `${map.id}: ${p.type} scattered inside district ${d.label} footprint at (${pt.tx},${pt.tz})`
        );
      }

      const z = getZoneAt(map.zones, pt.tx, pt.tz);
      if (z !== null) {
        assert.ok(
          ALLOWED_ZONES_BY_PROP[p.type].has(z),
          `${map.id}: ${p.type} scattered in disallowed land-use zone "${z}" at (${pt.tx},${pt.tz})`
        );
      }
    }
    assert.ok(
      naturalScatterCount > 20,
      `${map.id}: expected natural terrain-filtered scatter, got ${naturalScatterCount}`
    );

    // Verify skyDrones now reside over urbanDistricts rather than outskirts
    const skyDrones = map.props.filter((p) => p.type === 'skyDrone');
    for (const sd of skyDrones) {
      const pt = map.worldToTile(sd.x, sd.z);
      const inDist = map.urbanDistricts.some((d) => Math.hypot(pt.tx - d.cx, pt.tz - d.cz) <= d.radius + 2);
      assert.ok(inDist, `${map.id}: skyDrone at (${pt.tx},${pt.tz}) must stay over urbanDistricts`);
    }
  }
});

// Phase 2b (#56-#59): Mirrored substation/watch_post, contested fortified_ruin, pump-paired cryo leaks & cutCrossings audit
test('Phase 2b (#56-#59): Mirrored tech landmarks, contested fortified ruins, pump-paired cryo leaks & crossing audit metrics', () => {
  for (const mapId of ['rustbasin', 'orbital_graveyard', 'terrace_mesa']) {
    const map = generateMap(mapId, resolveMapSeed(mapId));
    const report = auditMap(map);
    const pCount = map.spawns.length;

    const subs = map.techLandmarks.filter((l) => l.type === 'substation');
    const wps = map.techLandmarks.filter((l) => l.type === 'watch_post');
    assert.equal(subs.length, pCount, `${mapId}: expected 1 substation per player`);
    assert.equal(wps.length, pCount, `${mapId}: expected 1 watch_post per player`);
    assert.equal(new Set(map.techLandmarks.map((l) => l.id)).size, map.techLandmarks.length);

    const ruins = map.garrisons.filter((g) => g.type === 'fortified_ruin');
    assert.ok(ruins.length >= 2 && ruins.length <= 3, `${mapId}: expected 2-3 fortified_ruin anchors`);
    for (const r of ruins) {
      assert.equal(r.maxOccupants, 3, `${mapId}: fortified_ruin maxOccupants must be 3`);
      const anchor = report.anchorFairness.anchors.find((a) => a.kind === 'garrison' && a.id === r.id);
      assert.ok(anchor, `${mapId}: missing fairness report entry for ${r.id}`);
      assert.ok(anchor.nearestSpawnDistance >= 18, `${mapId}: ${r.id} spawn standoff >= 18t`);
      assert.ok(
        anchor.contestedDiffRatio <= 0.15,
        `${mapId}: ${r.id} contestedDiff <= 15% (${anchor.contestedDiffRatio})`
      );
    }

    const hazardSites = new Set(
      map.sceneSites.filter((s) => s.rule?.host === 'hazardSource').map((s) => String(s.anchorId))
    );
    for (const cl of map.cryoLeaks || []) {
      assert.ok(
        Number.isFinite(cl.pumpTx) && Number.isFinite(cl.pumpTz),
        `${mapId}: cryoLeak ${cl.id} needs pumpTx/Tz`
      );
      assert.ok(hazardSites.has(String(cl.id)), `${mapId}: cryoLeak ${cl.id} must be hosted by hazardSource rule site`);
    }

    assert.equal(typeof report.cutCrossingsDisconnectingSpawnsCount, 'number');
    assert.ok(report.cutCrossingsDisconnectingSpawnsCount >= 0);
  }
});
