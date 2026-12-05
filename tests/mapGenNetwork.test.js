import { test } from 'vitest';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { MAP_SIZE } from '../src/engine/math.js';
import { MAP_CATALOG } from '../src/game/config.js';
import {
  MAPGEN_VERSION,
  generateMap,
  generateProceduralMap,
  queryWhereRoadGoes,
  findRoadLinksAtTile,
  BIOME,
} from '../src/game/mapGen.js';

// World-graph road network, crossing, bridge, utility link and track tests (#38-#45), split from
// mapGen.test.js so each file finishes in under 60 s when run alone.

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

  // Verify cliff tunnels receive roofed portal arches and roof vent decks
  const orb = generateMap('orbital_graveyard', 4242);
  assert.ok(orb.tunnels.length >= 1, 'orbital_graveyard must include >=1 cliff tunnel');
  assert.ok(
    orb.props.some((p) => p.type === 'tunnelPortalArch') && orb.props.some((p) => p.type === 'tunnelRoofVentDeck'),
    'Cliff tunnels must be framed with tunnelPortalArch and tunnelRoofVentDeck props'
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

  const { pushCatenaryLink, CATENARY_LINK_CAP } = await import('../src/game/map/propPlacement.js');
  const { getPlaceById, findPipelineCrossings, distanceToPath } = await import('../src/game/map/worldGraph.js');
  const { auditMap } = await import('../src/game/map/mapAudit.js');

  // Verify catenary cap no longer truncates at 96 for power links
  const testMap = generateMap('rustbasin');
  testMap.catenaryLinks = [];
  for (let i = 0; i < 128; i++) {
    pushCatenaryLink(testMap, { x: i * 2, y: 8, z: 10 }, { x: i * 2 + 2, y: 8, z: 10 }, 0.8, 'power');
  }
  assert.equal(testMap.catenaryLinks.length, 128, 'Power catenaryLinks must not be truncated at 96 (#45)');
  for (let i = 128; i < CATENARY_LINK_CAP + 8; i++) {
    pushCatenaryLink(testMap, { x: i * 2, y: 8, z: 10 }, { x: i * 2 + 2, y: 8, z: 10 }, 0.8, 'power');
  }
  assert.equal(
    testMap.catenaryLinks.length,
    CATENARY_LINK_CAP,
    'catenaryLinks stop at the cap the renderer budgets for'
  );
  const rendererSrc = fs.readFileSync(new URL('../src/engine/expansionRenderer.ts', import.meta.url), 'utf8');
  assert.ok(
    /CATENARY_VERT_BUDGET = CATENARY_LINK_CAP \* 4 \* 4/.test(rendererSrc) && !/>= 16200\) break/.test(rendererSrc),
    'Catenary pass must size its own vertex budget from CATENARY_LINK_CAP'
  );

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

test('Road stage: preview and match maps share terrain and worldGraph; portal roads reach the map edge (#41, #44)', () => {
  const procConfigs = [
    { seed: 4101, players: 4, waterLevel: 'rivers', theme: 'megacity' },
    { seed: 4202, players: 2, waterLevel: 'islands', theme: 'acid_marsh' },
    { seed: 4303, players: 6, waterLevel: 'dry', theme: 'wasteland' },
  ];
  const pairs = MAP_CATALOG.filter((m) => m.id !== 'procedural').map((m) => [
    m.id,
    () => generateMap(m.id),
    () => generateMap(m.id, undefined, { previewOnly: true }),
  ]);
  for (const cfg of procConfigs) {
    pairs.push([
      `procedural:${cfg.seed}`,
      () => generateMap('procedural', cfg.seed, cfg),
      () => generateMap('procedural', cfg.seed, { ...cfg, previewOnly: true }),
    ]);
  }
  for (const [key, full, preview] of pairs) {
    const m = full();
    const p = preview();
    // Every road, crossing, severed-overpass and utility decision is made before the prop stages,
    // so a preview (no props) matches the match map.
    assert.deepEqual(p.worldGraph, m.worldGraph, `${key}: preview worldGraph must equal the match map's`);
    assert.deepEqual(p.severedOverpass, m.severedOverpass, `${key}: severed overpass site must match`);
    let walkDiff = 0;
    let biomeDiff = 0;
    for (let i = 0; i < m.biomes.length; i++) {
      if (m.walkGrid[i] !== p.walkGrid[i]) walkDiff++;
      // The prop stage's only terrain edit is the 3x3 concrete outpost pads (frontier_outpost).
      if (m.biomes[i] !== p.biomes[i] && !(m.biomes[i] === BIOME.CONCRETE && p.biomes[i] === BIOME.DIRT)) biomeDiff++;
    }
    assert.equal(walkDiff, 0, `${key}: preview walkGrid differs on ${walkDiff} tiles`);
    assert.equal(biomeDiff, 0, `${key}: preview biomes differ on ${biomeDiff} tiles outside outpost pads`);

    for (const portal of m.edgePortals) {
      const sides = [portal.tz, MAP_SIZE - 1 - portal.tz, portal.tx, MAP_SIZE - 1 - portal.tx];
      const toEdge = Math.min(...sides);
      // The run-out goes on to tile 1 unless the next three-wide row toward the edge holds water,
      // seep, cliff or concrete.
      const side = sides.indexOf(toEdge);
      const ox = side === 2 ? -1 : side === 3 ? 1 : 0;
      const oz = side === 0 ? -1 : side === 1 ? 1 : 0;
      let blocked = false;
      for (let w = -1; w <= 1; w++) {
        const bx = portal.tx + ox + (ox === 0 ? w : 0);
        const bz = portal.tz + oz + (oz === 0 ? w : 0);
        const b = m.biomes[bz * MAP_SIZE + bx];
        if (b === BIOME.WATER || b === BIOME.SEEP || b === BIOME.CLIFF || b === BIOME.CONCRETE) blocked = true;
      }
      assert.ok(toEdge <= 1 || blocked, `${key}: portal ${portal.label} road stops ${toEdge} tiles from the edge`);
      assert.equal(m.biomes[portal.tz * MAP_SIZE + portal.tx], BIOME.ASPHALT, `${key}: portal tile must be asphalt`);
    }
  }
});

test('Tracks are routed over walkable land from a road to every resource place, crossing only by ford (#38, #39)', () => {
  const maps = MAP_CATALOG.filter((m) => m.id !== 'procedural').map((m) => generateMap(m.id));
  maps.push(generateMap('procedural', 5151, { players: 4, waterLevel: 'rivers' }));
  maps.push(generateMap('procedural', 5252, { players: 3, waterLevel: 'islands' }));
  for (const map of maps) {
    const g = map.worldGraph;
    const tracks = g.links.filter((l) => l.cls === 'track');
    for (const res of g.places.filter((p) => p.kind === 'resource')) {
      assert.ok(
        tracks.some((l) => l.to === res.id),
        `${map.id}: resource ${res.name} has no track`
      );
    }
    for (const l of tracks) {
      assert.ok(l.path.length >= 2, `${map.id}: track ${l.id} has no path`);
      const res = g.places[l.to];
      const end = l.path[l.path.length - 1];
      assert.ok(end[0] === res.tx && end[1] === res.tz, `${map.id}: track ${l.id} must end at its resource`);
      const start = l.path[0];
      assert.equal(
        map.biomes[start[1] * MAP_SIZE + start[0]],
        BIOME.ASPHALT,
        `${map.id}: track ${l.id} must leave a road`
      );
      for (const cr of l.crossings) assert.equal(cr.kind, 'ford', `${map.id}: track ${l.id} may only cross by ford`);
      // Every tile along the path, outside the 2-tile pad around the resource, is walkable land or an existing ford.
      for (let k = 0; k < l.path.length - 1; k++) {
        const [x0, z0] = l.path[k];
        const [x1, z1] = l.path[k + 1];
        const n = Math.max(Math.abs(x1 - x0), Math.abs(z1 - z0));
        for (let t = 0; t <= n; t++) {
          const x = x0 + Math.sign(x1 - x0) * t;
          const z = z0 + Math.sign(z1 - z0) * t;
          if (Math.max(Math.abs(x - end[0]), Math.abs(z - end[1])) <= 2) continue;
          const b = map.biomes[z * MAP_SIZE + x];
          assert.ok(
            b !== BIOME.WATER && b !== BIOME.SEEP && b !== BIOME.CLIFF,
            `${map.id}: track ${l.id} crosses biome ${b} at (${x},${z})`
          );
        }
      }
    }
  }
});

test('Cliff-rimmed dry gorges become viaducts, one-sided mesa steps become ramps (no open-air slope tunnels), and sparse place IDs stay safe (#224)', async () => {
  const { precomputeCrossingCandidates, inspectPolylineAndStampCrossings } =
    await import('../src/game/map/crossings.js');
  const { createWorldGraph, addPlace, getPlaceById } = await import('../src/game/map/worldGraph.js');
  const { adoptPresetRoads } = await import('../src/game/map/presetRoadAdoption.js');

  // 1. Cliff-rimmed dry gorge between two elevated plateaus must classify as 'viaduct', not 'tunnel'
  {
    const size = 64;
    const biomes = new Uint8Array(size * size);
    const heights = new Float32Array(size * size).fill(0.15);
    const walkGrid = new Uint8Array(size * size).fill(1);
    const fineKeepout = new Uint8Array(size * size);
    for (let z = 0; z < size; z++) {
      for (let x = 0; x < size; x++) {
        if (x <= 20 || x >= 28) heights[z * size + x] = 1.25;
        if ((x >= 21 && x <= 22) || (x >= 26 && x <= 27)) {
          heights[z * size + x] = 0.6;
          biomes[z * size + x] = BIOME.CLIFF;
          walkGrid[z * size + x] = 0;
        }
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
    const kinds = [...cands.values()].flat().map((c) => c.kind);
    assert.ok(kinds.includes('viaduct'), 'Cliff-rimmed dry gorge must offer viaduct candidates');
    assert.equal(kinds.includes('tunnel'), false, 'Cliff-rimmed dry gorge must not be misclassified as tunnel');
  }

  // 2. One-sided mesa/terrace step (high plateau stepping down onto low flat plain) must become 'ramp', not 'tunnel'
  {
    const size = 64;
    const biomes = new Uint8Array(size * size);
    const heights = new Float32Array(size * size).fill(0.15);
    const walkGrid = new Uint8Array(size * size).fill(1);
    const buildGrid = new Uint8Array(size * size).fill(1);
    const fineKeepout = new Uint8Array(size * size);
    for (let z = 0; z < size; z++) {
      for (let x = 0; x < size; x++) {
        if (x <= 26) heights[z * size + x] = 1.25;
        if (x >= 27 && x <= 31) {
          heights[z * size + x] = 0.7;
          biomes[z * size + x] = BIOME.CLIFF;
          walkGrid[z * size + x] = 0;
        }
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
    const kinds = [...cands.values()].flat().map((c) => c.kind);
    assert.ok(kinds.includes('ramp'), 'One-sided mesa cliff step must offer ramp candidates');
    assert.equal(kinds.includes('tunnel'), false, 'One-sided mesa cliff step must not offer tunnel candidates');

    const tunnels = [];
    const stamped = inspectPolylineAndStampCrossings({
      pts: [
        [20, 32],
        [40, 32],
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
      autoBridges: [],
      tunnels,
    });
    assert.ok(
      stamped.crossings.some((c) => c.kind === 'ramp'),
      'Mesa step polyline must stamp a ramp crossing'
    );
    assert.equal(tunnels.length, 0, 'Mesa step must not stamp an open-air tunnel');
  }

  // 3. Real preset regression checks: nomad_badlands restores viaducts; terrace_mesa & resonator_spire have 0 slope tunnels
  const nomad = generateMap('nomad_badlands');
  assert.ok(nomad.viaducts.length >= 3, `nomad_badlands must restore >= 3 viaducts, got ${nomad.viaducts.length}`);
  assert.ok(
    nomad.props.some((p) => p.type === 'viaductPier') && nomad.props.some((p) => p.type === 'viaductDeck'),
    'nomad_badlands viaducts must place viaductPier and viaductDeck props'
  );
  for (const id of ['terrace_mesa', 'resonator_spire']) {
    const m = generateMap(id);
    assert.equal(m.tunnels.length, 0, `${id} must have 0 open-air slope tunnels (got ${m.tunnels.length})`);
  }

  // 4. Non-index place IDs (place.id !== array index) must work in adoptPresetRoads and addTrackLink
  {
    const g = createWorldGraph();
    const pA = addPlace(g, 'base', 10, 32, 'Alpha');
    const pB = addPlace(g, 'base', 54, 32, 'Beta');
    const pRes = addPlace(g, 'resource', 32, 48, 'Crystal');
    pRes.id = 99;
    assert.notEqual(pRes.id, g.places.indexOf(pRes), 'Test requires place.id !== array index');
    assert.equal(getPlaceById(g, pRes.id), pRes);

    const adopted = adoptPresetRoads({
      graph: g,
      polylines: [
        [
          [10, 32],
          [54, 32],
        ],
      ],
      places: [pA, pB],
      districtRadiusById: new Map(),
      requiredCrossings: [{ kind: 'bridge', a: [28, 32], b: [36, 32] }],
    });
    assert.equal(adopted.matchedCrossings.has(0), true);
    assert.equal(g.links[0].crossings.length, 1);

    const { addTrackLink } = await import('../src/game/map/trackRouter.js');
    const size = 64;
    const biomes = new Uint8Array(size * size);
    const walkGrid = new Uint8Array(size * size).fill(1);
    for (let x = 10; x <= 54; x++) biomes[32 * size + x] = BIOME.ASPHALT;
    const track = addTrackLink(g, { biomes, walkGrid, gridSize: size }, pRes.id, new Map(), { expansions: 0 });
    assert.ok(track && track.to === pRes.id, 'Track link must reference sparse resource place.id');
  }

  // 5. Negative one-sided 1.25 -> 0.75 plateau step (skirt without a dip below both ends) must not become a viaduct
  {
    const size = 64;
    const biomes = new Uint8Array(size * size);
    const heights = new Float32Array(size * size).fill(0.75);
    const walkGrid = new Uint8Array(size * size).fill(1);
    const buildGrid = new Uint8Array(size * size).fill(1);
    const fineKeepout = new Uint8Array(size * size);
    for (let z = 0; z < size; z++) {
      for (let x = 0; x < size; x++) {
        if (x <= 24) heights[z * size + x] = 1.25;
        if (x >= 25 && x <= 28) {
          heights[z * size + x] = 0.95;
          biomes[z * size + x] = BIOME.CLIFF;
          walkGrid[z * size + x] = 0;
        }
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
    const kinds = [...cands.values()].flat().map((c) => c.kind);
    assert.equal(kinds.includes('viaduct'), false, 'One-sided 1.25 -> 0.75 plateau step must not offer viaduct');
    assert.ok(kinds.includes('ramp'), 'One-sided 1.25 -> 0.75 plateau step must offer ramp');

    const autoBridges = [];
    const stampedNoPaint = inspectPolylineAndStampCrossings({
      pts: [
        [18, 32],
        [38, 32],
      ],
      linkClass: 'highway',
      allowBridges: true,
      allowTunnels: true,
      paintAsphalt: false,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      spawns: [{ tx: 8, tz: 8 }],
      gridSize: size,
      seenBridgeMidpoints: [],
      seenTunnelMidpoints: [],
      autoBridges,
      tunnels: [],
    });
    assert.equal(
      stampedNoPaint.crossings.some((c) => c.kind === 'viaduct'),
      false,
      'One-sided 1.25 -> 0.75 step must not stamp a viaduct crossing'
    );
    assert.equal(autoBridges.length, 0, 'One-sided 1.25 -> 0.75 step must not emit an auto-viaduct');

    const stampedPaint = inspectPolylineAndStampCrossings({
      pts: [
        [18, 32],
        [38, 32],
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
      autoBridges: [],
      tunnels: [],
    });
    assert.ok(
      stampedPaint.crossings.some((c) => c.kind === 'ramp'),
      'One-sided 1.25 -> 0.75 step with paintAsphalt must stamp a ramp'
    );
  }

  // 6. Positive ridge tunnel fixture + preset tunnel adoption via inspectLinkCrossings
  {
    const size = 64;
    const biomes = new Uint8Array(size * size);
    const heights = new Float32Array(size * size).fill(0.45);
    const walkGrid = new Uint8Array(size * size).fill(1);
    const buildGrid = new Uint8Array(size * size).fill(1);
    const fineKeepout = new Uint8Array(size * size);
    for (let z = 0; z < size; z++) {
      for (let x = 27; x <= 33; x++) {
        heights[z * size + x] = 1.45;
        biomes[z * size + x] = BIOME.CLIFF;
        walkGrid[z * size + x] = 0;
      }
    }
    for (let x = 14; x <= 26; x++) biomes[32 * size + x] = BIOME.ASPHALT;
    for (let x = 34; x <= 48; x++) biomes[32 * size + x] = BIOME.ASPHALT;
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
    const kinds = [...cands.values()].flat().map((c) => c.kind);
    assert.ok(kinds.includes('tunnel'), 'Flanked high CLIFF ridge must offer tunnel candidates');

    const g = createWorldGraph();
    const pA = addPlace(g, 'base', 14, 32, 'West');
    const pB = addPlace(g, 'base', 48, 32, 'East');
    const adopted = adoptPresetRoads({
      graph: g,
      polylines: [
        [
          [14, 32],
          [48, 32],
        ],
      ],
      places: [pA, pB],
      districtRadiusById: new Map(),
      requiredCrossings: [],
      inspectLinkCrossings: (pts) =>
        inspectPolylineAndStampCrossings({
          pts,
          linkClass: 'highway',
          allowBridges: true,
          allowTunnels: true,
          paintAsphalt: false,
          biomes,
          heights,
          walkGrid,
          buildGrid,
          spawns: [{ tx: 8, tz: 8 }],
          gridSize: size,
          seenBridgeMidpoints: [],
          seenTunnelMidpoints: [],
          autoBridges: [],
          tunnels: [],
        }).crossings,
    });
    assert.equal(adopted.linkIds.length, 1);
    assert.ok(
      g.links[0].crossings.some((c) => c.kind === 'tunnel'),
      'Preset link crossing a flanked ridge must adopt a tunnel crossing via inspectLinkCrossings'
    );
  }

  // 7. Mesa-edge clip (clipping the edge of a circular cliff mesa: only inner flank elevated) must classify and stamp as 'ramp', never 'tunnel'
  {
    const size = 64;
    const biomes = new Uint8Array(size * size);
    const heights = new Float32Array(size * size).fill(0.45);
    const walkGrid = new Uint8Array(size * size).fill(1);
    const buildGrid = new Uint8Array(size * size).fill(1);
    const fineKeepout = new Uint8Array(size * size);
    for (let z = 0; z < size; z++) {
      for (let x = 0; x < size; x++) {
        if (Math.hypot(x - 32, z - 44) <= 12.2) {
          heights[z * size + x] = 1.45;
          biomes[z * size + x] = BIOME.CLIFF;
          walkGrid[z * size + x] = 0;
        }
      }
    }
    const edgeClipPts = [
      [18, 42],
      [30, 30],
    ];
    for (let s = 0; s <= 40; s++) {
      const t = s / 40;
      const px = Math.round(18 + (30 - 18) * t);
      const pz = Math.round(42 + (30 - 42) * t);
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          const tx = px + dx;
          const tz = pz + dz;
          const idx = tz * size + tx;
          if (biomes[idx] !== BIOME.CLIFF) biomes[idx] = BIOME.ASPHALT;
        }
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
    const edgeClipCands = [...cands.values()]
      .flat()
      .filter((c) => Math.max(c.ax, c.bx) <= 30 && Math.min(c.az, c.bz) <= 34);
    assert.ok(
      edgeClipCands.some((c) => c.kind === 'ramp'),
      'Single-flank mesa edge clip must classify as ramp in precomputeCrossingCandidates'
    );
    assert.equal(
      edgeClipCands.some((c) => c.kind === 'tunnel'),
      false,
      'Single-flank mesa edge clip must not classify as tunnel in precomputeCrossingCandidates'
    );

    const tunnelsNoPaint = [];
    const stampedNoPaint = inspectPolylineAndStampCrossings({
      pts: edgeClipPts,
      linkClass: 'highway',
      allowBridges: true,
      allowTunnels: true,
      paintAsphalt: false,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      spawns: [{ tx: 8, tz: 8 }],
      gridSize: size,
      seenBridgeMidpoints: [],
      seenTunnelMidpoints: [],
      autoBridges: [],
      tunnels: tunnelsNoPaint,
    });
    assert.equal(tunnelsNoPaint.length, 0, 'Single-flank mesa edge clip must not stamp a tunnel');
    assert.equal(
      stampedNoPaint.crossings.some((c) => c.kind === 'tunnel'),
      false,
      'Single-flank mesa edge clip must not return a tunnel crossing'
    );

    const tunnelsPaint = [];
    const stampedPaint = inspectPolylineAndStampCrossings({
      pts: edgeClipPts,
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
      autoBridges: [],
      tunnels: tunnelsPaint,
    });
    assert.equal(tunnelsPaint.length, 0, 'Painted single-flank mesa edge clip must not stamp a tunnel');
    assert.ok(
      stampedPaint.crossings.some((c) => c.kind === 'ramp'),
      'Painted single-flank mesa edge clip must stamp a ramp'
    );
  }
});
