import { test } from 'vitest';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { MAP_SIZE, TILE_SIZE } from '../src/engine/math.js';
import { MAP_CATALOG } from '../src/game/config.js';
import { MAPGEN_VERSION, generateMap, generateProceduralMap, resolveMapSeed, BIOME } from '../src/game/mapGen.js';
import { WAVE6_PASSABLE_PROP_TYPES } from '../src/assets/cityPropsWave6.js';
import { WAVE7_PASSABLE_PROP_TYPES } from '../src/assets/cityPropsWave7.js';

const PASSABLE_PROP_TYPES = new Set([...WAVE6_PASSABLE_PROP_TYPES, ...WAVE7_PASSABLE_PROP_TYPES]);
import { PROP_SPECS } from '../src/game/sim/propsAndCraters.js';
import { Pathfinder } from '../src/game/pathfinding.js';
import { Simulation } from '../src/game/simulation.js';
import { findDistrictHighwayEntries } from '../src/game/map/worldGraph.js';
import {
  buildLinkCoreMask,
  buildLinkLaneClearanceMask,
  GATEWAY_SIGN_MOUNT_TYPES,
} from '../src/game/map/propPlacement.js';
import { getZoneAt } from '../src/game/map/landUse.js';
import { getThemeNaturalSet } from '../src/game/map/mapThemes.js';
import { auditMap } from '../src/game/map/mapAudit.js';
import { classifyRoadLinkWeights, ROAD_WEIGHT_HIGHWAY, ROAD_WEIGHT_SPUR } from '../src/game/sim/cityAmbient.js';
import { networkUtilitySiteKeys } from './helpers.js';

// Phase 2a (#22, #47-#55) scene kit, scene composer, land-use, place name, district dressing and
// outskirts scatter tests, split from mapGen.test.js so each file finishes in under 60 s when run alone.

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
        // A site off the road has a spur; a site on its road (portal, tunnel, interchange, toll) names its host link.
        assert.ok(
          site.spurLinkId !== null || site.hostLinkId !== null,
          `${mapId}: road-served scene ${site.id} must have a spur Link or a host Link`
        );
        if (site.spurLinkId !== null) {
          assert.ok(site.placeId !== null, `${mapId}: spur-served scene ${site.id} must have a worldGraph Place`);
        }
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
    if (PASSABLE_PROP_TYPES.has(p.type)) {
      passableSeen++;
      assert.equal(p.blocksPath, false, `Passable prop ${p.type} must not block unit paths`);
      assert.equal(p.blockedTiles.length, 0, `Passable prop ${p.type} must have empty blockedTiles`);
    }
  }
  assert.ok(passableSeen >= 6, `Expected >=6 passable Wave 6 props in simulation, saw ${passableSeen}`);
});

test('Phase 2a Tier-2 Scene Kits: >=30 kits regroup outskirts scatter, keep loose built props <40, and degrade unmet needs (#50)', async () => {
  const { DEFAULT_SCENE_KITS, TIER2_SCATTER_KITS } = await import('../src/game/map/sceneKits/index.js');
  const { composeSceneKits, planSceneSites, finalizeSceneSites, buildSceneProps } =
    await import('../src/game/map/sceneComposer.js');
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

  // A kit that needs power or a pipeline is only sited within tap reach of one.
  const bare = generateMap('rustbasin', resolveMapSeed('rustbasin'), { previewOnly: true });
  bare.worldGraph = createWorldGraph();
  bare.sceneSites = [];
  const waterWorks = TIER2_SCATTER_KITS.find((k) => k.id === 'water_works');
  assert.ok(waterWorks);
  const bareRes = composeSceneKits(bare, [{ ...waterWorks, access: 'none' }]);
  assert.equal(bareRes.sites.length, 0, 'water_works must not be sited with no power or pipeline to tap');

  // A site whose feed is lost after planning (the utility planner drops a tap it cannot dress) opens 'abandoned'.
  const preview = generateMap('rustbasin', resolveMapSeed('rustbasin'), { previewOnly: true });
  preview.sceneSites = [];
  const plan = planSceneSites(preview, [{ ...waterWorks, access: 'none' }]);
  assert.ok(plan.sites.length >= 1, 'Expected water_works to be sited beside the power and pipeline network');
  preview.worldGraph.links = preview.worldGraph.links
    .filter((l) => l.cls !== 'power' && l.cls !== 'pipeline')
    .map((l, i) => ({ ...l, id: i }));
  finalizeSceneSites(preview, plan);
  buildSceneProps(preview, plan);
  for (const ps of plan.sites) {
    assert.equal(ps.site.state, 'abandoned', `Expected unfed kit ${ps.site.id} to open 'abandoned'`);
    assert.deepEqual(ps.site.utilityLinkIds, [], `${ps.site.id}: an unfed site lists no utility links`);
  }
});

test('Phase 2a Objective Kits: every objective hosts one passable framing rule outside a 5u capture radius (#51)', async () => {
  const { RULE_OBJECTIVE_KITS, DEFAULT_SCENE_KITS } = await import('../src/game/map/sceneKits/index.js');
  // 15 from Phase 2a, plus substation, watch post, fortified ruin and cryo pump house (#56-#58).
  assert.equal(RULE_OBJECTIVE_KITS.length, 19, 'Expected 19 objective framing rule kits');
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

      // #67, #68: a kit's one declared landmark (substation yard, pump house) blocks; every other
      // part of a rule frame stays passable. Both stand outside the capture ring.
      const landmarkType = RULE_OBJECTIVE_KITS.find((k) => k.id === site.kitId)?.landmark?.propType;
      let landmarks = 0;
      for (const pid of site.propIds) {
        const prop = propById.get(pid);
        assert.ok(prop, `${mapId}: rule site ${site.id} prop ${pid} must exist in map.props`);
        if (landmarkType && prop.type === landmarkType) {
          landmarks++;
          assert.equal(PASSABLE_PROP_TYPES.has(prop.type), false, `${mapId}: ${site.id} landmark ${prop.type} blocks`);
        } else {
          assert.ok(
            PASSABLE_PROP_TYPES.has(prop.type),
            `${mapId}: rule site ${site.id} prop ${prop.type} must be passable`
          );
        }
        const dist = Math.hypot(prop.x - site.x, prop.z - site.z);
        assert.ok(
          dist >= 5.0 - 1e-4,
          `${mapId}: rule site ${site.id} prop ${prop.type} violates 5u capture radius (dist=${dist.toFixed(2)})`
        );
      }
      assert.ok(landmarks <= 1, `${mapId}: ${site.id} has at most one landmark, got ${landmarks}`);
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

test('Shared terrain fields, widened lanes, and land-use zones are pure, complete on outskirts, and deterministic (#47)', async () => {
  assert.equal(
    MAPGEN_VERSION,
    7,
    'MAPGEN_VERSION is 7 since viaduct crossings, slope ramps, MapTheme.ground, and procedural symmetry changed mapgen (#224)'
  );

  for (const relPath of ['src/game/map/fields.ts', 'src/game/map/landUse.ts']) {
    const src = fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
    assert.equal(/\bfrom\s+['"][^'"]*(?:engine|ui|ai)\b/.test(src), false, `${relPath} must not import engine/ui/ai`);
    assert.equal(
      /\b(?:Math\.(?:sin|cos|tan|atan2|pow|exp|log|sqrt|hypot|random)|Date\.now|window|document)\b/.test(src),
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
  const presetA = generateMap('bridgehead');
  const presetB = generateMap('bridgehead');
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
      /\b(?:Math\.(?:sin|cos|tan|atan2|pow|exp|log|sqrt|hypot|random)|Date\.now|window|document)\b/.test(src),
      false,
      `${relPath} must remain pure and free of transcendental maths`
    );
  }

  const { composeSceneKits, planSceneSites, finalizeSceneSites, buildSceneProps, SCENE_BASE_KEEPOUT_RADIUS } =
    await import('../src/game/map/sceneComposer.js');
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
    const mapA = generateMap(mapId, undefined, { previewOnly: true });
    const mapB = generateMap(mapId, undefined, { previewOnly: true });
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
    const spursAdded = resA.sites.filter((s) => s.spurLinkId !== null).length;
    assert.ok(spursAdded >= 2, `${mapId}: expected >= 2 road spurs added, got ${spursAdded}`);

    for (const site of resA.sites) {
      // Base keepout check (objective kits stand at their objective)
      for (const sp of site.rule ? [] : mapA.spawns) {
        assert.ok(
          Math.hypot(site.tx - sp.tx, site.tz - sp.tz) >= SCENE_BASE_KEEPOUT_RADIUS,
          `${mapId}: site ${site.id} violated base keepout radius`
        );
      }
      // Road/track-served scenic sites must join worldGraph as 'scene' Place + matching Link (objective kits add no place)
      if (site.rule) {
        assert.equal(site.placeId, null, `${mapId}: objective site ${site.id} adds no worldGraph Place`);
        assert.equal(site.spurLinkId, null, `${mapId}: objective site ${site.id} adds no spur`);
      } else if (site.access !== 'none') {
        assert.ok(site.placeId !== null, `${mapId}: road-served site ${site.id} must have a worldGraph Place`);
        const pl = mapA.worldGraph.places.find((p) => p.id === site.placeId);
        assert.ok(pl && pl.kind === 'scene', `${mapId}: site ${site.id} Place must have kind 'scene'`);
        assert.ok(site.spurLinkId !== null, `${mapId}: road-served site ${site.id} must have a spur Link`);
        const lnk = mapA.worldGraph.links.find((l) => l.id === site.spurLinkId);
        // A paved spur is a single-width arterial whichever road it joins; a track-served site gets a track.
        const spurCls = site.access === 'track' ? 'track' : 'arterial';
        assert.ok(lnk && lnk.cls === spurCls, `${mapId}: spur Link must be ${spurCls} for access ${site.access}`);
        assert.ok(lnk.from !== lnk.to && lnk.path.length >= 2, `${mapId}: spur Link must join two places`);
        const last = lnk.path[lnk.path.length - 1];
        assert.ok(
          Math.hypot(last[0] - pl.tx, last[1] - pl.tz) <= 4,
          `${mapId}: spur Link must end within reach of its scene Place`
        );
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

  // 3. A need that loses its feed after planning leaves the site 'abandoned', with signs and lights omitted
  const unmetMap = generateMap('rustbasin', undefined, { previewOnly: true });
  unmetMap.sceneSites = [];
  unmetMap.props = [];
  unmetMap.ambientEmitters = [];
  const pipeNeedKit = {
    id: 'test_needs_pipe',
    name: 'Pump House',
    zones: ['industrial_fringe', 'scrap_wastes', 'open_flats', 'energy_belt', 'border', 'waterfront', 'market_fringe'],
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
  const unmetPlan = planSceneSites(unmetMap, [pipeNeedKit]);
  assert.equal(unmetPlan.sites.length, 1, 'Expected the pipeline-fed kit to be sited beside a pipeline');
  // Every pipeline is dropped after planning, as the utility planner drops a tap it cannot dress
  unmetMap.worldGraph.links = unmetMap.worldGraph.links
    .filter((l) => l.cls !== 'pipeline')
    .map((l, i) => ({ ...l, id: i }));
  finalizeSceneSites(unmetMap, unmetPlan);
  buildSceneProps(unmetMap, unmetPlan);
  assert.equal(unmetPlan.sites[0].site.state, 'abandoned', 'An unfed pipeline need must leave the site abandoned');
  assert.equal(
    unmetMap.props.some((p) => p.type === 'cantileverSignMast'),
    false,
    'Abandoned site must omit signs'
  );
  assert.equal(unmetMap.ambientEmitters.length, 0, 'Abandoned site must omit lights/emitters');

  // 4. A blocking kit never stands on a lane, so it cannot lengthen a spawn-to-spawn walk (no rollback needed)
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
  assert.equal(synthMap.fields.lanes[32 * sz + 32], 1, 'The one-tile choke is on the spawn-to-spawn lane');
  const synthPf = new Pathfinder(synthMap);
  const synthBefore = synthPf.findPath(10, 32, 53, 32, { smooth: false }).length;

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

  const chokeRes = composeSceneKits(synthMap, [chokeKit], { useAllKits: true });
  for (const p of synthMap.props) {
    const t = synthMap.worldToTile(p.x, p.z);
    assert.equal(synthMap.fields.lanes[t.tz * sz + t.tx], 0, `Blocking scene part ${p.type} must stay off the lane`);
  }
  const synthAfterPf = new Pathfinder(synthMap);
  synthAfterPf.updatePropObstacles(
    synthMap.props.map((p) => {
      const t = synthMap.worldToTile(p.x, p.z);
      return { blocksPath: true, blockedTiles: [t.tz * sz + t.tx] };
    })
  );
  const synthAfter = synthAfterPf.findPath(10, 32, 53, 32, { smooth: false }).length;
  assert.equal(synthAfter, synthBefore, `Scenes must not lengthen the choke walk (${chokeRes.sites.length} sites)`);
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
    const mapA = generateMap(mapId);
    const mapB = generateMap(mapId);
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
  const sceneMap = generateMap('rustbasin', undefined, { previewOnly: true });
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
    generateMap('rustbasin'),
    generateMap('quadrant_megaplex'),
    generateMap('bridgehead'),
    generateMap('caldera'),
    generateProceduralMap({ players: 4, theme: 'megacity', waterLevel: 'rivers', seed: 4242 }),
  ];

  const isBlockingProp = (p) =>
    Boolean(PROP_SPECS[p.type]) &&
    p.type !== 'skyDrone' &&
    p.type !== 'acidIslet' &&
    !PASSABLE_PROP_TYPES.has(p.type) &&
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

    // 3. Link lane clearance: blocking props never sit on asphalt or intact link lanes (all stages).
    // The network's own utility sites keep their pre-scene tiles (see networkUtilitySiteKeys); the audit
    // baseline holds how many of them stand on a lane core.
    const linkLaneMask = buildLinkLaneClearanceMask(map);
    const networkSites = networkUtilitySiteKeys(map);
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
      if (networkSites.has(`${p.type}:${tx},${tz}`)) continue;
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
      // Every tile the simulation's blocking props cover (their whole footprint, not only the centre).
      const blockingPropTiles = new Set();
      for (const p of simCheck.map.props) {
        if (!p.blocksPath || p.state === 'destroyed' || !Array.isArray(p.blockedTiles)) continue;
        for (const t of p.blockedTiles) blockingPropTiles.add(typeof t === 'number' ? t : t.tz * MAP_SIZE + t.tx);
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
    const simA = new Simulation({ mapId, enableAI: false });
    const simB = new Simulation({ mapId, enableAI: false });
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
  const SCATTER_STAGES = new Set(['acid_islet', 'rock_crag', 'tree_cluster', 'spore_fern', 'bush_moss']);
  const FORBIDDEN_SCATTER_STAGES = new Set(['sky_drone', 'frontier_outpost', 'scatter']);
  // Zones are checked by the stage that placed the prop: since #77 a stage draws from its map's natural
  // set (a rock stage may place a boulder field), and each stage keeps its own land-use zones.
  const ALLOWED_ZONES_BY_STAGE = {
    acid_islet: new Set(['waterfront', 'crystal_blight', 'scrap_wastes', 'open_flats', 'border']),
    rock_crag: new Set(['energy_belt', 'border', 'scrap_wastes', 'open_flats', 'crystal_blight', 'industrial_fringe']),
    tree_cluster: new Set(['waterfront', 'market_fringe', 'crystal_blight', 'open_flats', 'border']),
    spore_fern: new Set(['crystal_blight', 'waterfront', 'scrap_wastes', 'open_flats']),
    bush_moss: new Set(['waterfront', 'crystal_blight', 'market_fringe', 'open_flats', 'border', 'scrap_wastes']),
  };
  // A stage places only natural props from its map's own natural set (#77), or its stage default.
  const stageTypes = (map) => {
    const set = getThemeNaturalSet(map.mapTheme);
    const pool = (list, fallback) => new Set(list.length > 0 ? list : [fallback]);
    return {
      acid_islet: new Set(set.isletProps),
      rock_crag: pool(set.rockProps, 'rockCrag'),
      tree_cluster: pool(set.treeProps, 'treeCluster'),
      spore_fern: pool(set.fernProps, 'sporeFern'),
      bush_moss: pool(set.bushProps, 'bushMoss'),
    };
  };

  const maps = [
    generateMap('rustbasin'),
    generateMap('bridgehead'),
    generateMap('caldera'),
    generateMap('quadrant_megaplex'),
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

    const typesByStage = stageTypes(map);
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
        typesByStage[p.stage].has(p.type),
        `${map.id}: outskirts scatter stage ${p.stage} placed ${p.type}, outside its natural set`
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
          ALLOWED_ZONES_BY_STAGE[p.stage].has(z),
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
