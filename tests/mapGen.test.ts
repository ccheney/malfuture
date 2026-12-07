import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { MAP_SIZE, TILE_SIZE, WORLD_SIZE } from '../src/engine/math.js';
import { SIM_DT, MAP_CATALOG } from '../src/game/config.js';
import {
  generateMap,
  generateProceduralMap,
  resolveMapSeed,
  resolveThemeGroundColors,
  getSpawnZoneBounds,
  buildTerrainMesh,
  deformTerrainVertices,
  areBasesConnectedByPavedLinks,
  BIOME,
  TERRAIN_VERTEX_STRIDE,
  PROP_ID_STAGES,
  propStageKey24,
  deriveStablePropId,
} from '../src/game/mapGen.js';
import { buildCpuModels, getBuildingModel } from '../src/assets/models.js';
import { PALETTE } from '../src/assets/palette.js';
import { EXPANSION_MAPS } from '../src/game/expansionConfig.js';
import { WAVE2_MAPS } from '../src/game/wave2MapConfig.js';
import { PASSABLE_CITY_PROP_TYPES } from '../src/assets/passablePropTypes.js';
import { SOLARPUNK_PROP_STATS } from '../src/assets/solarpunk/index.js';
import { WAVE4_CITY_PROP_STATS } from '../src/assets/cityPropsWave4.js';
import { WAVE5_CITY_PROP_STATS } from '../src/assets/cityPropsWave5.js';
import { WAVE6_CITY_PROP_STATS, WAVE6_PASSABLE_PROP_TYPES } from '../src/assets/cityPropsWave6.js';
import {
  WAVE7_CITY_PROP_STATS,
  WAVE7_CRASHED_HULK_PARTS,
  WAVE7_PASSABLE_PROP_TYPES,
} from '../src/assets/cityPropsWave7.js';
import { PROP_SPECS } from '../src/game/sim/propsAndCraters.js';

import { MAP_SEEDS } from '../src/game/map/constants.js';
import { Pathfinder } from '../src/game/pathfinding.js';
import { FOG_VISIBLE } from '../src/game/fogOfWar.js';
import { Simulation } from '../src/game/simulation.js';
import { buildLinkLaneClearanceMask } from '../src/game/map/propPlacement.js';
import {
  assertAllFinite,
  CORE_PROP_TYPES,
  networkUtilitySiteKeys,
  placeNearSpawn,
  REGISTERED_PROP_TYPES,
} from './helpers.js';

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
  // The crashed ship's hulk parts are expansion models placed as scene props (#76).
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
  const nonUrbanCore = new Set(['treeCluster', 'bushMoss', 'sporeFern', 'acidIslet', 'rockCrag']);
  const urbanTypes = new Set([
    ...CORE_PROP_TYPES.filter((t) => !nonUrbanCore.has(t)),
    ...Object.keys(WAVE4_CITY_PROP_STATS).filter((k) => WAVE4_CITY_PROP_STATS[k]?.kind !== 'nature'),
    ...Object.keys(WAVE5_CITY_PROP_STATS).filter((k) => WAVE5_CITY_PROP_STATS[k]?.kind !== 'nature'),
    ...Object.keys(WAVE6_CITY_PROP_STATS).filter((k) => WAVE6_CITY_PROP_STATS[k]?.kind !== 'nature'),
    ...Object.keys(WAVE7_CITY_PROP_STATS).filter((k) => WAVE7_CITY_PROP_STATS[k]?.kind !== 'nature'),
  ]);

  for (const mapId of ['rustbasin', 'bridgehead', 'caldera']) {
    const map = generateMap(mapId);
    const maxProps = mapId === 'helios_commons' ? 6800 : 4800;
    assert.ok(
      map.props.length >= 1800 && map.props.length <= maxProps,
      `${mapId}: expected 1800-${maxProps} props across condensed Wave 4 districts, got ${map.props.length}`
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
    const networkSites = networkUtilitySiteKeys(map);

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
        if (
          !isNonBlockingAmbient &&
          !PROP_SPECS[p.type]?.passable &&
          !networkSites.has(`${p.type}:${tile.tx},${tile.tz}`)
        ) {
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
    // #78 "Tests to replace": each preset places at least its theme's stored floor of prop types (95% of
    // the count at its played seed). Every registered type on some preset, and types per kit and natural
    // set, are checked over all 21 presets in mapGenThemes.test.js.
    const minPropTypes = map.mapTheme?.propTypeFloor ?? 0;
    assert.ok(minPropTypes > 0, `${mapId}: theme ${map.mapTheme?.id} stores a prop-type floor`);
    assert.ok(
      seenTypes.size >= minPropTypes,
      `${mapId}: expected >= ${minPropTypes} prop types under theme ${map.mapTheme?.id}, got ${seenTypes.size}`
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
  const fog0 = sim.fog as unknown as { getVisibility(tx: number, tz: number): number };
  assert.equal(fog0.getVisibility(spawn0.tx + 15, spawn0.tz - 5), FOG_VISIBLE);
  assert.equal(
    fog0.getVisibility(spawn0.tx + 12, spawn0.tz - 12),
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
  const pf = sim.pathfinder as unknown as Pathfinder;
  const crossPath = pf.findPath(sw.tx, sw.tz, ne.tx, ne.tz, { smooth: false });
  assert.ok(crossPath.length > 40, 'SW <-> NE must remain fully pathable around intact city buildings');
  for (const step of crossPath) {
    assert.equal(
      sim.pathfinder.propGrid[step.tz * MAP_SIZE + step.tx],
      0,
      `Ground path step (${step.tx},${step.tz}) must never step through intact propGrid obstacle`
    );
  }

  // Pick an intact non-explosive building with blocked tile(s) and walkable neighbors
  const decodeTile = (t: number | { tx: number; tz: number }) =>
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
      pf.findPath(anchor.tx - 2, anchor.tz, anchor.tx + 2, anchor.tz, { smooth: false }).length > 0
    );
  })!;
  assert.ok(targetProp, 'Must find an intact destructible city building with walkable neighbors');

  const targetTiles = targetProp.blockedTiles!.map(decodeTile);
  const blockedSet = new Set(targetTiles.map((t) => t.idx));
  const anchor = targetTiles[0];
  assert.equal(sim.pathfinder.propGrid[anchor.idx], 1, 'Intact building tile must be marked in propGrid');
  assert.equal(sim.pathfinder.isTileWalkable(anchor.tx, anchor.tz), false, 'Intact building tile must not be walkable');

  // Path across the building routes around it while intact
  const detour = pf.findPath(anchor.tx - 2, anchor.tz, anchor.tx + 2, anchor.tz, {
    smooth: false,
  });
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
  const simMapLike = sim.map as unknown as Parameters<typeof buildTerrainMesh>[0];
  const mesh = buildTerrainMesh(simMapLike);
  const b = sim.terrainDirtyBounds!;
  const deformed = deformTerrainVertices(simMapLike, mesh.vertices, b.minTx, b.maxTx, b.minTz, b.maxTz);
  assert.ok(
    deformed && deformed.minTileIdx <= deformed.maxTileIdx,
    'deformTerrainVertices must return valid tile range'
  );
  assertAllFinite(
    mesh.vertices.subarray(deformed.minTileIdx * 56, (deformed.maxTileIdx + 1) * 56),
    'deformed terrain vertices'
  );

  // 2. Ground units slow inside deep craters while flying Gunships maintain full speed
  const simSpeed = new Simulation({ mapId: 'caldera', enableAI: false, weatherEnabled: false });
  simSpeed.map.walkGrid.fill(1);
  simSpeed.pathfinder.propGrid.fill(0);
  simSpeed.map.craterDepth!.fill(0);
  // Carve cratered strip along z = 96..104 (tile tz = 48..52), leave z = 128..136 (tz = 64..68) flat
  for (let tx = 30; tx <= 55; tx++) {
    for (let tz = 47; tz <= 53; tz++) {
      simSpeed.map.craterDepth![tz * MAP_SIZE + tx] = 0.95;
    }
  }
  const tankCrater = simSpeed.spawnUnit(0, 'tank', 64, 100)!;
  const tankFlat = simSpeed.spawnUnit(0, 'tank', 64, 132)!;
  const shipCrater = simSpeed.spawnUnit(0, 'gunship', 64, 100)!;
  const shipFlat = simSpeed.spawnUnit(0, 'gunship', 64, 132)!;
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

  const checkUnitBlast = (
    type: Parameters<Simulation['spawnUnit']>[1],
    wx: number,
    wz: number,
    expectedProfile: string,
    opts: { checkAoE?: boolean; expectToxic?: boolean; expectEmp?: boolean } = {}
  ): void => {
    const startIdx = simFx.effects.length;
    const victim = simFx.spawnUnit(1, type, wx, wz)!;
    const bystander = opts.checkAoE ? simFx.spawnUnit(0, 'tank', wx + 1.5, wz)! : null;
    const bystanderHp0 = bystander ? bystander.hp : 0;
    simFx.damageUnit(victim, 99999);
    const newFx = simFx.effects.slice(startIdx);
    const match = newFx.find((e) => e.type === 'explosion' && e.blastProfile === expectedProfile);
    assert.ok(match, `Killing ${type} must emit blastProfile='${expectedProfile}'`);
    assert.ok(Number.isFinite(match.id) && (match.id ?? 0) > 0, 'Emitted explosion FX must have monotonic id');
    if (opts.expectToxic) {
      assert.equal(match.toxic, true, `Killing ${type} must set toxic=true`);
    }
    if (opts.checkAoE) {
      assert.ok(bystander!.hp < bystanderHp0, `Killing ${type} must deal collateral death AoE`);
    }
    if (opts.expectEmp) {
      assert.ok((bystander!.empTimer || 0) > 0, `Killing ${type} must apply collateral EMP stun`);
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
  const pwr = placeNearSpawn(simFx, 0, 'power', { free: true, instant: true }, -6, -1)!;
  assert.ok(pwr);
  const nearBldTank = simFx.spawnUnit(1, 'tank', pwr.x + 2.5, pwr.z)!;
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
    const prevId = simFx.effects[i - 1].id;
    const curId = simFx.effects[i].id;
    if (prevId && curId) {
      assert.ok(curId > prevId, 'Effect IDs must be strictly monotonic');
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
  const blastX = testCiv!.x - escDx * 2.0;
  const blastZ = testCiv!.z - escDz * 2.0;
  const doomed = sim.spawnUnit(1, 'tank', blastX, blastZ)!;
  sim.damageUnit(doomed, 99999);
  assert.equal(testCiv!.panicking, true, 'Nearby explosion must trigger civilian panic');
  assert.ok(testCiv!.panicTimer > 3.0, 'Panicked civilian must have active panicTimer');
  const distBeforeSprint = Math.hypot(testCiv!.x - blastX, testCiv!.z - blastZ);
  for (let i = 0; i < 25; i++) sim.step(SIM_DT);
  const distAfterSprint = Math.hypot(testCiv!.x - blastX, testCiv!.z - blastZ);
  assert.ok(
    distAfterSprint > distBeforeSprint + 1.2,
    `Panicked civilian must sprint away from blast (before=${distBeforeSprint.toFixed(2)}, after=${distAfterSprint.toFixed(2)})`
  );
});

// ============================================================================
// PHASE 2: 12 PRE-BUILT MAPS, PROCEDURAL GENERATOR, CHITIN COVENANT, 6P ALLIANCES & 42-TRACK OST
// ============================================================================

// 26 (Test #28). All 17 Pre-Built Maps (2P/3P/4P/6P): Spawn Counts, Connectivity, Prop Invariants
test('All 22 pre-built maps (12 core + 5 Wave 1 + 4 Wave 2 + Helios Commons): spawn counts, A* connectivity, dense urban props, and zero invalid placements', () => {
  const prebuilt = MAP_CATALOG.filter((m) => m.id !== 'procedural');
  assert.equal(prebuilt.length, 22, `Expected 22 pre-built maps in MAP_CATALOG, got ${prebuilt.length}`);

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
    'spGardenIslet',
    'spLotusReedBed',
    'spStoneArchBridgePylon',
    'spAqueductSpan',
    'spTimberFootbridge',
  ]);
  const CONCRETE_PAD_PREBUILT = new Set([
    ...Object.keys(WAVE6_CITY_PROP_STATS),
    ...Object.keys(WAVE7_CITY_PROP_STATS),
    ...Object.keys(SOLARPUNK_PROP_STATS),
    'holoBillboard',
    'streetLamp',
    'cyberCrateCluster',
    'neonSign',
    'monorailStation',
    'monorailGantry',
  ]);

  for (const entry of prebuilt) {
    const map = generateMap(entry.id);
    assert.equal(
      map.spawns.length,
      entry.players,
      `${entry.id}: expected ${entry.players} spawns, got ${map.spawns.length}`
    );
    const maxProps = entry.id === 'helios_commons' ? 6800 : 4800;
    assert.ok(
      map.props.length >= 1600 && map.props.length <= maxProps,
      `${entry.id}: expected 1600-${maxProps} condensed district props, got ${map.props.length}`
    );
    assertAllFinite(map.heights, `${entry.id}.heights`);
    assertAllFinite(map.cornerHeights, `${entry.id}.cornerHeights`);

    const spawnBounds = map.spawns.map((s) => getSpawnZoneBounds(s));
    const crystalSet = new Set(map.initialCrystals.map((c) => c.tz * MAP_SIZE + c.tx));
    const seenTypes = new Set();

    for (const p of map.props) {
      seenTypes.add(p.type);
      const tile = map.worldToTile(p.x, p.z);
      const idx = tile.tz * MAP_SIZE + tile.tx;
      if (!PASSABLE_CITY_PROP_TYPES.has(p.type)) {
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
    const minTypes = map.mapTheme?.assetPack === 'solarpunk' ? 48 : 62;
    assert.ok(
      seenTypes.size >= minTypes,
      `${entry.id}: expected >= ${minTypes} represented prop types, got ${seenTypes.size}`
    );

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
});

// 27 (Test #29). Procedural Map Generator (2P/3P/4P/6P, Themes, Resource/Urban/Water Scaling, Determinism)
test('Procedural map generator supports 2P/3P/4P/6P, themes, resource/urban/water scaling, connectivity, and seed determinism', () => {
  const configs = [
    {
      players: 2,
      theme: 'megacity',
      resources: 'standard',
      urbanDensity: 'dense',
      waterLevel: 'rivers',
      seed: 10101,
    },
    {
      players: 3,
      theme: 'wasteland',
      resources: 'scarce',
      urbanDensity: 'sparse',
      waterLevel: 'dry',
      seed: 20202,
    },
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
  const countSeep = (m: { biomes: Uint8Array }): number => {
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
    const tank = sim.spawnUnit(0, 'tank', fw.x, fw.z)!;
    tank.x = fw.x;
    tank.z = fw.z;
    assert.ok(sim.hazards.getTerrainSpeedMult!(tank) <= 0.76, 'Ground tank slows on BIOME.FORD');
    const skimmer = sim.spawnUnit(0, 'skimmer', fw.x, fw.z)!;
    skimmer.x = fw.x;
    skimmer.z = fw.z;
    assert.equal(sim.hazards.getTerrainSpeedMult!(skimmer), 1.0, 'Hover skimmer ignores FORD slowdown');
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
      if (districts.some((d) => Math.hypot(hx - d.cx, hz - d.cz) <= (d.radius ?? 0) + 4)) {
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
  const meanPairDist = (pts: ReadonlyArray<{ tx: number; tz: number }>): number => {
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

  const cases: Array<Parameters<typeof generateMap>> = [
    ['rustbasin', undefined, {}],
    ['blackout_megaplex', undefined, {}],
    [
      'procedural',
      5511,
      {
        players: 2,
        theme: 'megacity',
        resources: 'abundant',
        urbanDensity: 'dense',
        waterLevel: 'rivers',
      },
    ],
  ];
  for (const args of cases) {
    const map = generateMap(...args);
    const sacredSites = map.sacredSites ?? [];
    const techLandmarks = map.techLandmarks ?? [];
    const relicSpawns = map.relicSpawns ?? [];
    assert.ok(sacredSites.length === 3, `${args[0]}: expected 3 Sacred Sites`);
    // Phase 2b (#56): one substation and one watch post per player join the four unique landmarks.
    const uniqueLandmarks = techLandmarks.filter((l) => l.type !== 'substation' && l.type !== 'watch_post');
    assert.equal(uniqueLandmarks.length, 4, `${args[0]}: expected 4 unique Tech Landmarks`);
    assert.equal(
      techLandmarks.filter((l) => l.type === 'substation').length,
      map.spawns.length,
      `${args[0]}: expected 1 substation per player`
    );
    assert.equal(
      techLandmarks.filter((l) => l.type === 'watch_post').length,
      map.spawns.length,
      `${args[0]}: expected 1 watch_post per player`
    );
    assert.ok(relicSpawns.length >= 3, `${args[0]}: expected >= 3 Relics`);
    assert.ok(map.salvageNodes.length >= 4, `${args[0]}: expected >= 4 Relays`);

    assert.ok(meanPairDist(sacredSites) > 36, `${args[0]}: Sacred Sites must be spread across map`);
    assert.ok(meanPairDist(uniqueLandmarks) > 40, `${args[0]}: unique Tech Landmarks must be spread across map`);
    assert.ok(meanPairDist(relicSpawns) > 32, `${args[0]}: Relics must be spread across map`);

    for (const obj of [...sacredSites, ...techLandmarks, ...relicSpawns]) {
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

  const islandArchs = new Set<string | undefined>();
  const dryArchs = new Set<string | undefined>();
  for (const s of [111, 222, 333, 444, 555, 666]) {
    islandArchs.add(
      generateProceduralMap({ seed: s, waterLevel: 'islands', previewOnly: true }).proceduralConfig?.archetype
    );
    dryArchs.add(generateProceduralMap({ seed: s, waterLevel: 'dry', previewOnly: true }).proceduralConfig?.archetype);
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
  assert.equal((procDry.bridges ?? []).length, 0, 'Dry procedural map must not spawn bridges over dry dirt');

  const assertBridgeSpansObstacle = (map: ReturnType<typeof generateMap>): void => {
    const crossingKindsByBridgeId = new Map<string, Set<string>>();
    for (const link of map.worldGraph?.links || []) {
      for (const cr of link.crossings) {
        if (!cr.bridgeId) continue;
        if (!crossingKindsByBridgeId.has(cr.bridgeId)) crossingKindsByBridgeId.set(cr.bridgeId, new Set());
        crossingKindsByBridgeId.get(cr.bridgeId)!.add(cr.kind);
      }
    }
    // Every bridge must have finite yaw, cross WATER/SEEP, and have walkable dry approaches
    for (const br of map.bridges ?? []) {
      assert.ok(Number.isFinite(br.yaw), `${map.id} ${br.id}: missing finite yaw`);
      assert.ok((br.tiles?.length ?? 0) >= 4, `${map.id} ${br.id}: expected >= 4 bridge tiles`);
      assert.ok(
        br.kind === 'bridge' || br.kind === 'causeway',
        `${map.id} ${br.id}: expected kind 'bridge' or 'causeway', got ${br.kind}`
      );
      const kinds = crossingKindsByBridgeId.get(br.id);
      assert.ok(kinds, `${map.id} ${br.id}: expected at least one worldGraph crossing to name this bridge`);
      for (const kind of kinds)
        assert.equal(br.kind, kind, `${map.id} ${br.id}: kind must match every crossing naming it`);
      const ax = br.ax ?? br.tx ?? 0;
      const az = br.az ?? br.tz ?? 0;
      const bx = br.bx ?? br.tx ?? 0;
      const bz = br.bz ?? br.tz ?? 0;
      let nearWaterOrSeep = 0;
      const steps = Math.max(6, Math.ceil(Math.hypot(bx - ax, bz - az) * 1.5));
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        const tx = Math.max(3, Math.min(MAP_SIZE - 4, Math.round(ax + (bx - ax) * t)));
        const tz = Math.max(3, Math.min(MAP_SIZE - 4, Math.round(az + (bz - az) * t)));
        for (let dz = -3; dz <= 3; dz++) {
          for (let dx = -3; dx <= 3; dx++) {
            const nb = map.biomes[(tz + dz) * MAP_SIZE + (tx + dx)];
            if (nb === BIOME.WATER || nb === BIOME.SEEP) nearWaterOrSeep++;
          }
        }
      }
      assert.ok(nearWaterOrSeep >= 2, `${map.id} ${br.id}: bridge must cross WATER or SEEP, not dry land`);
    }
    for (const vd of map.viaducts || []) {
      assert.equal(vd.kind, 'viaduct', `${map.id} ${vd.id}: viaduct descriptors must carry kind 'viaduct'`);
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
      const path = pf.findPath(map.spawns[0].tx, map.spawns[0].tz, targetTx, targetTz, {
        smooth: false,
      });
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

test('resolveMapSeed unifies preset and procedural seed resolution across game and tests', () => {
  for (const entry of MAP_CATALOG) {
    if (entry.id === 'procedural') continue;
    const resolved = resolveMapSeed(entry.id);
    assert.equal(
      resolved,
      MAP_SEEDS[entry.id],
      `${entry.id}: resolveMapSeed must return the curated played seed (#79)`
    );
    const map = generateMap(entry.id);
    assert.equal(map.seed, resolved, `${entry.id}: generateMap(id) must use resolveMapSeed(id)`);
  }

  assert.equal(resolveMapSeed('rustbasin', 9876), 9876, 'Explicit preset seed override must be honored');
  assert.equal(resolveMapSeed('procedural'), 1337, 'Procedural default seed must be deterministic (1337)');
  assert.equal(resolveMapSeed('procedural', 4242), 4242, 'Explicit procedural seed override must be honored');

  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false });
  assert.equal(sim.seed, resolveMapSeed('rustbasin'));
  assert.equal(sim.map.seed, resolveMapSeed('rustbasin'));
});

test('Every prop id stage maps to a distinct, positive 24-bit stage key, and generated stages are registered (#31)', () => {
  const keys = new Map();
  for (const stage of PROP_ID_STAGES) {
    const key = propStageKey24(stage);
    assert.ok(Number.isInteger(key) && key >= 1 && key <= 0xffffff, `${stage}: stage key ${key} out of range`);
    assert.ok(!keys.has(key), `${stage} and ${keys.get(key)} share stage key ${key}; rename one`);
    keys.set(key, stage);
    const id = deriveStablePropId(stage, 0xffff, 0xfff);
    assert.ok(Number.isSafeInteger(id) && id > 0, `${stage}: prop id ${id} must be a positive safe integer`);
  }

  const seenStages = new Set<string>();
  for (const id of ['rustbasin', 'caldera', 'sunken_harbor', 'blackout_megaplex', 'nomad_badlands']) {
    for (const p of generateMap(id).props) {
      if (p.stage) seenStages.add(p.stage);
      if (p.id !== undefined) assert.ok(Number.isSafeInteger(p.id) && p.id > 0, `${id}: ${p.type} id ${p.id}`);
    }
  }
  const registeredStages: readonly string[] = PROP_ID_STAGES;
  for (const stage of seenStages) {
    assert.ok(registeredStages.includes(stage), `stage "${stage}" stamps prop ids but is not in PROP_ID_STAGES`);
  }
  assert.ok(registeredStages.includes('hazard_board'), 'hazard_board stage must be registered in PROP_ID_STAGES');
});

test('MapTheme.ground 3-color palette, 4-tile crater corner sampling, weatherBias startup, symmetry & hazard kits (#224)', async () => {
  const { terrainPassMethods } = await import('../src/engine/render/terrainPass.js');
  const { getSceneKitById } = await import('../src/game/map/sceneKits/index.js');

  // 1. Mutating only map.mapTheme.ground shifts DIRT/CLIFF vertex colors in both buildTerrainMesh and TerrainPass,
  //    and missing mapTheme falls back to PALETTE.terrain
  const mTheme = generateMap('rustbasin');
  let dirtTx = -1;
  let dirtTz = -1;
  let cliffTx = -1;
  let cliffTz = -1;
  for (let z = 20; z < MAP_SIZE - 20 && (dirtTx < 0 || cliffTx < 0); z++) {
    for (let x = 20; x < MAP_SIZE - 20; x++) {
      const b = mTheme.biomes[z * MAP_SIZE + x];
      if (dirtTx < 0 && b === BIOME.DIRT) {
        dirtTx = x;
        dirtTz = z;
      } else if (cliffTx < 0 && b === BIOME.CLIFF) {
        cliffTx = x;
        cliffTz = z;
      }
      if (dirtTx >= 0 && cliffTx >= 0) break;
    }
  }
  assert.ok(dirtTx >= 0 && cliffTx >= 0, 'Expected DIRT and CLIFF tiles on rustbasin');

  const buildPassMesh = terrainPassMethods._buildTerrainMesh as unknown as (
    m: typeof mTheme,
    size: number
  ) => ReturnType<typeof buildTerrainMesh>;
  const baseMesh = buildTerrainMesh(mTheme);
  const basePass = buildPassMesh(mTheme, MAP_SIZE);

  mTheme.mapTheme = {
    ...mTheme.mapTheme!,
    ground: ['#18d940', '#202699', '#f224a8'],
  };
  const mutMesh = buildTerrainMesh(mTheme);
  const mutPass = buildPassMesh(mTheme, MAP_SIZE);

  const sampleTiles: Array<[string, number, number]> = [
    ['DIRT', dirtTx, dirtTz],
    ['CLIFF', cliffTx, cliffTz],
  ];
  for (const [label, tx, tz] of sampleTiles) {
    const vOff = (tz * MAP_SIZE + tx) * 4 * TERRAIN_VERTEX_STRIDE + 8;
    const meshDiff =
      Math.abs(baseMesh.vertices[vOff] - mutMesh.vertices[vOff]) +
      Math.abs(baseMesh.vertices[vOff + 1] - mutMesh.vertices[vOff + 1]) +
      Math.abs(baseMesh.vertices[vOff + 2] - mutMesh.vertices[vOff + 2]);
    assert.ok(
      meshDiff > 0.08,
      `buildTerrainMesh must tint ${label} tiles from MapTheme.ground alone (diff=${meshDiff})`
    );

    const passOff = (tz * MAP_SIZE + tx) * 4 * 14 + 8;
    const passDiff =
      Math.abs(basePass.vertices[passOff] - mutPass.vertices[passOff]) +
      Math.abs(basePass.vertices[passOff + 1] - mutPass.vertices[passOff + 1]) +
      Math.abs(basePass.vertices[passOff + 2] - mutPass.vertices[passOff + 2]);
    assert.ok(
      passDiff > 0.08,
      `terrainPassMethods._buildTerrainMesh must tint ${label} tiles from MapTheme.ground alone (diff=${passDiff})`
    );
  }

  mTheme.mapTheme = undefined;
  const fallbackGround = resolveThemeGroundColors(mTheme);
  assert.equal(fallbackGround.hasThemeGround, false);
  assert.deepEqual(fallbackGround.primary, PALETTE.terrain.dirt);
  assert.deepEqual(fallbackGround.dark, PALETTE.terrain.dirtDark);
  assert.deepEqual(fallbackGround.highlight, PALETTE.terrain.sandstone);
  const fallbackPass = buildPassMesh(mTheme, MAP_SIZE);
  const cliffPassOff = (cliffTz * MAP_SIZE + cliffTx) * 4 * 14 + 8;
  const wx = cliffTx;
  const wz = cliffTz;
  const expectedMult = 0.94 + Math.sin(wx * 0.22) * Math.cos(wz * 0.24) * 0.07;
  assert.ok(
    Math.abs(fallbackPass.vertices[cliffPassOff] - Math.min(1, PALETTE.terrain.cliff[0] * expectedMult)) < 1e-4,
    'Missing mapTheme must fall back to PALETTE.terrain.cliff in TerrainPass'
  );

  // 2. Crater sculpting and deformTerrainVertices sample all 4 incident tiles at concrete pad boundaries
  const craterSim = new Simulation({ mapId: 'rustbasin', enableAI: false });
  craterSim.map.biomes.fill(BIOME.DIRT);
  craterSim.map.biomes[60 * MAP_SIZE + 60] = BIOME.CONCRETE;
  craterSim.map.heights.fill(0.5);
  craterSim.map.cornerHeights.fill(0.5);
  const cWorld = craterSim.map.tileToWorld(60, 60);
  const dWorld = craterSim.map.tileToWorld(80, 80);
  craterSim.createCrater(cWorld.x - 0.8, cWorld.z - 0.8, 3.0, 0.8);
  craterSim.createCrater(dWorld.x - 0.8, dWorld.z - 0.8, 3.0, 0.8);
  const padCornerNW = craterSim.map.cornerHeights[60 * (MAP_SIZE + 1) + 60];
  const dirtCornerNW = craterSim.map.cornerHeights[80 * (MAP_SIZE + 1) + 80];
  const craterMapLike = craterSim.map as unknown as Parameters<typeof buildTerrainMesh>[0];
  const meshCrater = buildTerrainMesh(craterMapLike);
  deformTerrainVertices(craterMapLike, meshCrater.vertices, 58, 62, 58, 62);
  const dirtCornerY =
    meshCrater.vertices[(59 * MAP_SIZE + 59) * 4 * TERRAIN_VERTEX_STRIDE + 2 * TERRAIN_VERTEX_STRIDE + 1];
  const padCornerY = meshCrater.vertices[(60 * MAP_SIZE + 60) * 4 * TERRAIN_VERTEX_STRIDE + 1];
  assert.ok(Math.abs(dirtCornerY - padCornerY) < 1e-5, 'Incident corner on pad edge must remain welded');
  assert.ok(
    padCornerNW < 0.5 && padCornerNW > dirtCornerNW,
    'Concrete pad incident tile must damp corner crater depth'
  );

  // 3. Simulation honors all sky.weatherBias variants at match start
  const windSim = new Simulation({ mapId: 'rustbasin', enableAI: false });
  assert.equal(windSim.weather.type, 'windstorm', 'rustbasin weatherBias windstorm must start in windstorm');
  assert.ok(
    windSim.weather.transitionTimer >= 60,
    `already-active weatherBias must stay active >= 60s, got ${windSim.weather.transitionTimer}`
  );
  const neonSim = new Simulation({ mapId: 'blackout_megaplex', enableAI: false });
  assert.equal(neonSim.weather.type, 'rain', 'blackout_megaplex weatherBias neon_rain must start in rain');
  assert.equal(neonSim.weather.neonRain, true, 'blackout_megaplex must enable neonRain');

  const downpourMap = generateMap('rustbasin');
  downpourMap.mapTheme = {
    ...downpourMap.mapTheme!,
    sky: { ...downpourMap.mapTheme!.sky, weatherBias: 'downpour' },
  };
  const downpourSim = new Simulation({
    mapId: 'rustbasin',
    map: downpourMap as unknown as Simulation['map'],
    enableAI: false,
  });
  assert.equal(downpourSim.weather.type, 'downpour');
  assert.ok(downpourSim.weather.intensity >= 0.85, 'downpour must initialize heavy rain intensity');

  const blizzardMap = generateMap('rustbasin');
  blizzardMap.mapTheme = {
    ...blizzardMap.mapTheme!,
    sky: { ...blizzardMap.mapTheme!.sky, weatherBias: 'blizzard' },
  };
  const blizzardSim = new Simulation({
    mapId: 'rustbasin',
    map: blizzardMap as unknown as Simulation['map'],
    enableAI: false,
  });
  assert.equal(blizzardSim.weather.type, 'blizzard');
  assert.ok(blizzardSim.weather.intensity >= 0.85 && blizzardSim.weather.snowDepth > 0);

  // 4. Procedural skirmish rotational symmetry across 2/3/4/6 players & vitrix_basin cardinal plateau symmetry
  for (const players of [2, 3, 4, 6]) {
    const proc = generateProceduralMap({
      seed: 4242,
      players,
      theme: 'wasteland',
      waterLevel: 'rivers',
    });
    assert.equal(proc.spawns.length, players, `Expected ${players} spawns for ${players}P procedural map`);
    const buildFracs = proc.spawns.map((sp) => {
      let ok = 0;
      let tot = 0;
      for (let dz = -14; dz <= 14; dz++) {
        for (let dx = -14; dx <= 14; dx++) {
          tot++;
          if (proc.buildGrid[(sp.tz + dz) * MAP_SIZE + (sp.tx + dx)] === 1) ok++;
        }
      }
      return ok / tot;
    });
    const spread = Math.max(...buildFracs) - Math.min(...buildFracs);
    assert.ok(spread <= 0.05, `${players}P procedural buildable spread around spawns too high: ${spread.toFixed(4)}`);
  }

  const vitrix = generateMap('vitrix_basin');
  const vitrixCorners = [
    vitrix.heights[12 * MAP_SIZE + 12],
    vitrix.heights[12 * MAP_SIZE + (MAP_SIZE - 13)],
    vitrix.heights[(MAP_SIZE - 13) * MAP_SIZE + 12],
    vitrix.heights[(MAP_SIZE - 13) * MAP_SIZE + (MAP_SIZE - 13)],
  ];
  assert.ok(
    Math.max(...vitrixCorners) - Math.min(...vitrixCorners) < 0.05,
    `vitrix_basin corner plateaus must be symmetric across all 4 quadrants: ${vitrixCorners.join(', ')}`
  );
  const vitrixOuterCliffs = vitrix.spawns.map((sp) => {
    const isWest = sp.tx < MAP_SIZE * 0.5;
    const isNorth = sp.tz < MAP_SIZE * 0.5;
    const axisX = Math.abs(sp.tx - MAP_SIZE * 0.5) > Math.abs(sp.tz - MAP_SIZE * 0.5);
    let outerCliffs = 0;
    let totalCliffs = 0;
    for (let dz = -12; dz <= 12; dz++) {
      for (let dx = -12; dx <= 12; dx++) {
        const tx = sp.tx + dx;
        const tz = sp.tz + dz;
        if (tx < 0 || tx >= MAP_SIZE || tz < 0 || tz >= MAP_SIZE) continue;
        if (vitrix.biomes[tz * MAP_SIZE + tx] !== BIOME.CLIFF) continue;
        totalCliffs++;
        const onOuterRim = axisX ? (isWest ? dx <= -11 : dx >= 11) : isNorth ? dz <= -11 : dz >= 11;
        if (onOuterRim) outerCliffs++;
      }
    }
    return { outerCliffs, totalCliffs };
  });
  assert.equal(
    new Set(vitrixOuterCliffs.map((c) => c.outerCliffs)).size,
    1,
    `vitrix_basin outer 12-tile cliff skirts must match across all 4 cardinal spawns: ${vitrixOuterCliffs
      .map((c) => c.outerCliffs)
      .join(', ')}`
  );
  const vitrixTotalSpread =
    Math.max(...vitrixOuterCliffs.map((c) => c.totalCliffs)) - Math.min(...vitrixOuterCliffs.map((c) => c.totalCliffs));
  assert.ok(
    vitrixTotalSpread <= 20,
    `vitrix_basin 12-tile cliff count spread across spawns too high: ${vitrixOuterCliffs
      .map((c) => c.totalCliffs)
      .join(', ')}`
  );

  // 5. makeHazardGroundingKit marks passable pieces non-blocking and preserves emitters without warningHue
  const geoKit = getSceneKitById('hazard_geo_wellhead');
  assert.ok(geoKit && geoKit.emitters.length >= 1, 'hazard_geo_wellhead must retain emitter');
  const stealthKit = getSceneKitById('hazard_stealth_edge');
  assert.ok(stealthKit, 'hazard_stealth_edge kit must exist');
  assert.equal(stealthKit.nucleus.propType, 'overgrownConservatoryArch');
  assert.equal(
    stealthKit.nucleus.blocksPath,
    false,
    'Passable overgrownConservatoryArch piece must set blocksPath: false'
  );
  assert.ok(stealthKit.emitters.length >= 1, 'hazard_stealth_edge must emit mist even when warningHue omitted');
});
