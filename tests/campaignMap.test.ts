import {
  ALL_AUTHORED_CAMPAIGN_MISSION_IDS,
  loadAuthoredCampaignMissionMap,
} from '../src/game/campaign/content/index.js';
import { isWalkBlockingProp } from '../src/game/map/propPlacement.js';
import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { BUILDINGS } from '../src/game/config.js';
import { getCampaignMission, SURVEY_GRID_COORDS } from '../src/game/campaign/index.js';
import { Pathfinder } from '../src/game/pathfinding.js';
import {
  BIOME,
  buildTerrainMesh,
  generateCampaignMap,
  generateMap,
  isCampaignMap,
  isCampaignMapId,
  validateCampaignMapLayout,
  assertValidCampaignMapLayout,
  type GameMapLike,
} from '../src/game/mapGen.js';
import {
  CAMPAIGN_BUILDING_FOOTPRINTS,
  FLOODED_HARBOR_CAMPAIGN_SPEC,
  INACCESSIBLE_PICKUP_FIXTURE_SPEC,
  NARROW_STREET_CAMPAIGN_SPEC,
  NIGHT_PHARMACY_BASE_CAMPAIGN_SPEC,
  computeMovementClassReachability,
  loadCampaignMap,
  type CampaignGameMap,
  type CampaignMapSpec,
} from '../src/game/map/campaign/index.js';
import { MAP_SIZE } from '../src/engine/math.js';

function hashMapFingerprint(map: GameMapLike): string {
  let h = 2166136261 >>> 0;
  const mix = (n: number): void => {
    h ^= n >>> 0;
    h = Math.imul(h, 16777619) >>> 0;
  };
  for (let i = 0; i < map.biomes.length; i++) {
    mix(map.biomes[i]);
    mix(map.walkGrid[i]);
    mix(map.buildGrid[i]);
    mix(Math.round(map.heights[i] * 1000));
  }
  mix(map.props.length);
  mix(map.worldGraph.places.length);
  mix(map.worldGraph.links.length);
  mix(map.initialCrystals.length);
  return h.toString(16).padStart(8, '0');
}

function tileIdx(tx: number, tz: number): number {
  return tz * MAP_SIZE + tx;
}

function assert25CellsAndOuterWorld(map: CampaignGameMap, expectedMissionId: string): void {
  const mission = getCampaignMission(expectedMissionId);
  assert.ok(mission, `Expected catalog mission ${expectedMissionId}`);
  const { playBounds, cells, namedLocations, playableMask, noBuildMask } = map.campaign;

  assert.equal(playBounds.widthTiles, mission.map.footprint.widthTiles);
  assert.equal(playBounds.heightTiles, mission.map.footprint.heightTiles);
  assert.equal(namedLocations.length, 25);

  const covered = new Uint8Array(MAP_SIZE * MAP_SIZE);
  const placeNames = new Set(map.worldGraph.places.map((p) => p.name));

  for (const coord of SURVEY_GRID_COORDS) {
    const cell = cells[coord];
    assert.ok(cell, `Missing survey cell ${coord}`);
    assert.equal(cell.name, mission.map.grid[coord], `Cell ${coord} name must match campaign sheet`);
    assert.ok(placeNames.has(cell.name), `worldGraph.places missing landmark "${cell.name}" (${coord})`);
    for (let tz = cell.rect.minTz; tz <= cell.rect.maxTz; tz++) {
      for (let tx = cell.rect.minTx; tx <= cell.rect.maxTx; tx++) {
        const idx = tileIdx(tx, tz);
        assert.equal(covered[idx], 0, `Overlapping cell coverage at (${tx},${tz})`);
        covered[idx] = 1;
        assert.equal(playableMask[idx], 1, `Tile (${tx},${tz}) in ${coord} must be playable`);
      }
    }
  }

  let outerTiles = 0;
  let rampTiles = 0;
  let roadTiles = 0;
  let noBuildPlayableTiles = 0;
  for (let tz = 0; tz < MAP_SIZE; tz++) {
    for (let tx = 0; tx < MAP_SIZE; tx++) {
      const idx = tileIdx(tx, tz);
      const inPlay =
        tx >= playBounds.minTx && tx <= playBounds.maxTx && tz >= playBounds.minTz && tz <= playBounds.maxTz;
      if (inPlay) {
        assert.equal(covered[idx], 1, `Gap in 25-cell tiling at (${tx},${tz})`);
        if (map.biomes[idx] === BIOME.RAMP) rampTiles++;
        if (map.biomes[idx] === BIOME.ASPHALT) roadTiles++;
        if (noBuildMask[idx] === 1) {
          assert.equal(map.buildGrid[idx], 0, `noBuildMask tile (${tx},${tz}) must have buildGrid=0`);
          noBuildPlayableTiles++;
        }
      } else {
        outerTiles++;
        assert.equal(playableMask[idx], 0);
        assert.equal(map.walkGrid[idx], 0);
        assert.equal(map.buildGrid[idx], 0);
        assert.ok(
          Number.isFinite(map.heights[idx]) && map.heights[idx] > -3 && map.heights[idx] < 8,
          `Outer tile (${tx},${tz}) height must be continuous non-void terrain (got ${map.heights[idx]})`
        );
      }
    }
  }

  assert.ok(outerTiles > 0, 'Expected preserved outer-world horizon tiles outside playable footprint');
  assert.ok(rampTiles > 0, 'Expected authored ramp tiles');
  assert.ok(roadTiles > 0, 'Expected authored road tiles');
  assert.ok(noBuildPlayableTiles > 0, 'Expected no-build tiles inside playable bounds');
  assert.ok((map.edgePortals?.length ?? 0) > 0, 'Expected offstage destination edge portals');
  assert.ok(map.campaign.starterIncome.length > 0, 'Expected starter income deposits');
  assert.ok(map.initialCrystals.length > 0 || (map.scrapFields?.length ?? 0) > 0, 'Expected starter resources');
  assert.ok(map.spawns.length >= 2 && map.campaign.factionSpawns.length >= 2, 'Expected faction spawns');

  // Verify 192x192 terrain mesh builds cleanly across both playable footprint and outer horizon.
  const mesh = buildTerrainMesh(map);
  assert.equal(mesh.vertices.length, MAP_SIZE * MAP_SIZE * 4 * 14);
  for (let i = 0; i < mesh.vertices.length; i += 197) {
    assert.ok(Number.isFinite(mesh.vertices[i]), `Non-finite terrain mesh float at ${i}`);
  }
}

test('maps all 25 A1..E5 cells, landmarks, ramps, roads, no-build, income, spawns, and outer horizon on narrow street and flooded harbor', () => {
  const street = generateCampaignMap('campaign_narrow_street');
  const harbor = generateCampaignMap('campaign_flooded_harbor');
  const pharmacy = generateCampaignMap('campaign_night_pharmacy');

  assert.equal(isCampaignMap(street), true);
  assert.equal(isCampaignMap(harbor), true);
  assert.equal(isCampaignMap(pharmacy), true);

  assert25CellsAndOuterWorld(street, 'glassbone-01');
  assert25CellsAndOuterWorld(harbor, 'aurelia-01');
  assert25CellsAndOuterWorld(pharmacy, 'glassbone-02');

  // Outer world biomes match authored horizon styles (receding city vs coastal water + offstage causeway)
  assert.equal(harbor.biomes[tileIdx(4, 96)], BIOME.WATER, 'Harbor west horizon must be continuous open water');
  assert.equal(
    harbor.biomes[tileIdx(70, 188)],
    BIOME.WATER,
    'Harbor south horizon flanking causeway must be open water'
  );
  assert.equal(
    harbor.biomes[tileIdx(harbor.campaign.cells.C5.center.tx, 188)],
    BIOME.ASPHALT,
    'Harbor south offstage causeway must extend seamlessly to the outer rim'
  );
  assert.ok(
    street.biomes[tileIdx(4, 96)] === BIOME.CONCRETE || street.biomes[tileIdx(4, 96)] === BIOME.ASPHALT,
    'Narrow street horizon must be receding city blocks/avenues'
  );
  assert.ok(
    street.props.some((p) => p.stage === 'campaign_horizon'),
    'Narrow street receding city horizon should include deterministic distant skyline props'
  );

  // Mission ID aliases dispatch cleanly through generateMap facade
  assert.equal(isCampaignMapId('glassbone-01'), true);
  assert.equal(isCampaignMapId('aurelia-01'), true);
  assert.equal(isCampaignMapId('rustbasin'), false);
  const viaMissionId = generateMap('aurelia-01');
  assert.equal(isCampaignMap(viaMissionId), true);
  assert.equal(hashMapFingerprint(viaMissionId), hashMapFingerprint(harbor));
});

test('supports non-equal survey cell weights while keeping exact 25-cell coverage inside 192x192', () => {
  const weightedSpec: CampaignMapSpec = {
    ...NARROW_STREET_CAMPAIGN_SPEC,
    id: 'campaign_weighted_street',
    colWeights: [0.8, 1.1, 1.3, 1.0, 0.8],
    rowWeights: [1.2, 0.9, 0.9, 1.0, 1.0],
  };
  const map = loadCampaignMap(weightedSpec);
  const wA = map.campaign.cells.A1.rect.maxTx - map.campaign.cells.A1.rect.minTx + 1;
  const wC = map.campaign.cells.C1.rect.maxTx - map.campaign.cells.C1.rect.minTx + 1;
  assert.ok(wC > wA, `Expected column C (${wC}) wider than column A (${wA})`);
  assert25CellsAndOuterWorld(map, 'glassbone-01');
  const res = validateCampaignMapLayout(map);
  assert.equal(res.valid, true, res.issues.map((i) => i.message).join('\n'));
});

test('validates movement-class access across infantry, wheeled, tracked, hover, amphibious, and air with pathfinder parity', () => {
  const street = generateCampaignMap('campaign_narrow_street');
  const harbor = generateCampaignMap('campaign_flooded_harbor');

  const streetRes = assertValidCampaignMapLayout(street);
  const harborRes = assertValidCampaignMapLayout(harbor);
  assert.equal(streetRes.valid, true);
  assert.equal(harborRes.valid, true);

  // Flooded harbor: hover & amphibious cross deep water (C3) to reach Gate house (C1) & Crane seat (E2);
  // wheeled & tracked stay on shore lanes and cannot cross deep water or severed span D4.
  const b5 = harbor.campaign.cells.B5.center;
  const c1 = harbor.campaign.cells.C1.center;
  const e2 = harbor.campaign.cells.E2.center;
  const a1 = harbor.campaign.cells.A1.center;
  const harborHover = computeMovementClassReachability(harbor, b5.tx, b5.tz, 'hover');
  const harborAmphib = computeMovementClassReachability(harbor, b5.tx, b5.tz, 'amphibious');
  const harborInfantry = computeMovementClassReachability(harbor, b5.tx, b5.tz, 'infantry');
  const harborWheeled = computeMovementClassReachability(harbor, b5.tx, b5.tz, 'wheeled');
  const harborAir = computeMovementClassReachability(harbor, b5.tx, b5.tz, 'air');

  assert.equal(harborHover[tileIdx(c1.tx, c1.tz)], 1);
  assert.equal(harborHover[tileIdx(e2.tx, e2.tz)], 1);
  assert.equal(harborAmphib[tileIdx(c1.tx, c1.tz)], 1);
  assert.equal(harborAmphib[tileIdx(e2.tx, e2.tz)], 1);
  assert.equal(harborInfantry[tileIdx(c1.tx, c1.tz)], 1, 'Infantry reaches Gate house via floating quay');
  assert.equal(harborInfantry[tileIdx(e2.tx, e2.tz)], 0, 'Infantry cannot swim across deep harbor channel to E2');
  assert.equal(harborWheeled[tileIdx(c1.tx, c1.tz)], 0, 'Wheeled vehicles cannot cross floating quay or open water');
  assert.equal(harborWheeled[tileIdx(e2.tx, e2.tz)], 0, 'Wheeled vehicles cannot cross severed bridge D4');
  assert.equal(harborHover[tileIdx(a1.tx, a1.tz)], 0, 'Hover is blocked by West wall cliff at A1');
  assert.equal(harborAir[tileIdx(a1.tx, a1.tz)], 1, 'Air flies over West wall cliff inside playable bounds');
  assert.equal(harborAir[tileIdx(2, 2)], 0, 'Air tactical reach stays inside playable bounds');

  // Tracked vs wheeled distinction on marsh (A4 Lectern from A5 Freight shed)
  const a5 = harbor.campaign.cells.A5.center;
  const a4 = harbor.campaign.cells.A4.center;
  const harborTrackedFromShed = computeMovementClassReachability(harbor, a5.tx, a5.tz, 'tracked');
  const harborWheeledFromShed = computeMovementClassReachability(harbor, a5.tx, a5.tz, 'wheeled');
  assert.equal(harborTrackedFromShed[tileIdx(a4.tx, a4.tz)], 1, 'Tracked units cross marsh mud lane A4');
  assert.equal(harborWheeledFromShed[tileIdx(a4.tx, a4.tz)], 0, 'Wheeled units are blocked by marsh mud lane A4');

  // Narrow street: infantry walks 2-droid Low alley (A4); wheeled/tracked route via Hinge deck & Service ramp;
  // hover crosses seep trench (B3) while amphibious is blocked by acid seep (B3).
  const c5 = street.campaign.cells.C5.center;
  const streetA4 = street.campaign.cells.A4.center;
  const streetB3 = street.campaign.cells.B3.center;
  const streetD1 = street.campaign.cells.D1.center;
  const streetInf = computeMovementClassReachability(street, c5.tx, c5.tz, 'infantry');
  const streetWheeled = computeMovementClassReachability(street, c5.tx, c5.tz, 'wheeled');
  const streetHover = computeMovementClassReachability(street, c5.tx, c5.tz, 'hover');
  const streetAmphib = computeMovementClassReachability(street, c5.tx, c5.tz, 'amphibious');

  assert.equal(streetInf[tileIdx(streetA4.tx, streetA4.tz)], 1);
  assert.equal(streetWheeled[tileIdx(streetA4.tx, streetA4.tz)], 0, 'Wheeled blocked from infantry-only Low alley');
  assert.equal(
    streetWheeled[tileIdx(streetD1.tx, streetD1.tz)],
    1,
    'Wheeled reaches Night intake via Hinge deck + ramp'
  );
  assert.equal(streetHover[tileIdx(streetB3.tx, streetB3.tz)], 1, 'Hover glides over acid seep trench B3');
  assert.equal(streetAmphib[tileIdx(streetB3.tx, streetB3.tz)], 0, 'Amphibious blocked by acid seep trench B3');

  // Real runtime Pathfinder compatibility on both maps
  const streetPf = new Pathfinder(street);
  assert.ok(streetPf.findPath(c5.tx, c5.tz, streetD1.tx, streetD1.tz, { movementClass: 'ground' }).length >= 2);
  const harborPf = new Pathfinder(harbor);
  assert.ok(harborPf.findPath(b5.tx, b5.tz, c1.tx, c1.tz, { movementClass: 'hover' }).length >= 2);
});

test('rejects inaccessible mandatory pickup with actionable pickup ID, cell, and movement class', () => {
  const invalidMap = loadCampaignMap(INACCESSIBLE_PICKUP_FIXTURE_SPEC);
  const result = validateCampaignMapLayout(invalidMap);

  assert.equal(result.valid, false);
  const pickupIssues = result.issues.filter((i) => i.code === 'INACCESSIBLE_MANDATORY_PICKUP');
  assert.equal(pickupIssues.length, 2, 'Expected rejection for both infantry and wheeled');
  assert.deepEqual(
    pickupIssues.map((i) => i.movementClass),
    ['infantry', 'wheeled']
  );
  for (const issue of pickupIssues) {
    assert.equal(issue.targetId, 'sealed-vial-pickup');
    assert.equal(issue.coord, 'E1');
    assert.ok(issue.message.includes('sealed-vial-pickup'));
    assert.ok(issue.message.includes('E1'));
    assert.ok(issue.message.includes(issue.movementClass!));
  }

  assert.throws(
    () => loadCampaignMap(INACCESSIBLE_PICKUP_FIXTURE_SPEC, { strict: true }),
    /INACCESSIBLE_MANDATORY_PICKUP[\s\S]*sealed-vial-pickup[\s\S]*E1/
  );
  assert.throws(() => assertValidCampaignMapLayout(invalidMap), /sealed-vial-pickup/);
});

test('enforces 2-droid walkway width, convoy turning aprons, and viable starter base placement with negative cases', () => {
  // 1. Building footprint table parity with authoritative BUILDINGS in config.ts
  for (const [bType, fp] of Object.entries(CAMPAIGN_BUILDING_FOOTPRINTS)) {
    const def = BUILDINGS[bType];
    assert.ok(def, `Unknown building ${bType} in CAMPAIGN_BUILDING_FOOTPRINTS`);
    assert.equal(fp.w, def.w, `${bType} width mismatch`);
    assert.equal(fp.h, def.h, `${bType} height mismatch`);
    const expectsApron = Boolean(
      def.trains || def.spawnsHarvester || def.spawnsSalvager || bType === 'refinery' || bType === 'extractor'
    );
    assert.equal(fp.hasExitApron, expectsApron, `${bType} south exit apron mismatch`);
  }

  // 2. Narrow walkway (< 2 droids abreast) is rejected
  const pinchedSpec: CampaignMapSpec = {
    ...NARROW_STREET_CAMPAIGN_SPEC,
    id: 'campaign_pinched_walkway',
    crossings: NARROW_STREET_CAMPAIGN_SPEC.crossings.map((cr) =>
      cr.id === 'low-alley-stairs' ? { ...cr, widthTiles: 1 } : cr
    ),
  };
  const pinchedRes = validateCampaignMapLayout(loadCampaignMap(pinchedSpec));
  assert.equal(pinchedRes.valid, false);
  assert.ok(
    pinchedRes.issues.some((i) => i.code === 'NARROW_WALKWAY' && i.targetId === 'low-alley-stairs'),
    'Expected NARROW_WALKWAY for 1-tile alley pinch'
  );

  // 3. Cramped convoy turning apron (< 4x4 flat clear square) is rejected
  const crampedApronSpec: CampaignMapSpec = {
    ...NARROW_STREET_CAMPAIGN_SPEC,
    id: 'campaign_cramped_apron',
    cells: {
      ...NARROW_STREET_CAMPAIGN_SPEC.cells,
      D4: {
        ...NARROW_STREET_CAMPAIGN_SPEC.cells.D4,
        blockers: [
          { minU: 0, maxU: 0.42, minV: 0, maxV: 1, kind: 'building', postCarve: true },
          { minU: 0.62, maxU: 1, minV: 0, maxV: 1, kind: 'building', postCarve: true },
        ],
      },
    },
  };
  const crampedRes = validateCampaignMapLayout(loadCampaignMap(crampedApronSpec));
  assert.equal(crampedRes.valid, false);
  assert.ok(
    crampedRes.issues.some((i) => i.code === 'INSUFFICIENT_CONVOY_APRON' && i.coord === 'D4'),
    'Expected INSUFFICIENT_CONVOY_APRON when D4 turning yard is narrowed below 4x4'
  );

  // 4. Valid starter base passes (promised yard + power + refinery + droidbay + 2nd power + south exit aprons + deposit)
  const pharmacy = generateCampaignMap('campaign_night_pharmacy');
  const pharmacyRes = validateCampaignMapLayout(pharmacy);
  assert.equal(pharmacyRes.valid, true, pharmacyRes.issues.map((i) => i.message).join('\n'));
  assert.equal(pharmacyRes.basePlacement.checked, true);
  assert.equal(pharmacyRes.basePlacement.viable, true);
  assert.equal(pharmacyRes.basePlacement.depositReachable, true);
  assert.equal(
    pharmacyRes.basePlacement.placements.filter((p) => p.type === 'power').length,
    2,
    'Starter base must fit a second power building alongside promised structures'
  );
  const refineryPlan = pharmacyRes.basePlacement.placements.find((p) => p.type === 'refinery');
  const droidbayPlan = pharmacyRes.basePlacement.placements.find((p) => p.type === 'droidbay');
  assert.equal(refineryPlan?.exitApron.length, 4, 'Refinery south exit apron must span width 4');
  assert.equal(droidbayPlan?.exitApron.length, 3, 'Droid Assembly south exit apron must span width 3');

  // 5. Cramped starter base without room for promised structures + 2nd power is rejected
  const crampedBaseSpec: CampaignMapSpec = {
    ...NIGHT_PHARMACY_BASE_CAMPAIGN_SPEC,
    id: 'campaign_cramped_base',
    noBuildZones: [
      { id: 'nb-b5', reason: 'test', coord: 'B5' },
      { id: 'nb-d5', reason: 'test', coord: 'D5' },
      { id: 'nb-b4', reason: 'test', coord: 'B4' },
      { id: 'nb-d4', reason: 'test', coord: 'D4' },
      { id: 'nb-c5-south', reason: 'test', coord: 'C5', rect: { minU: 0, maxU: 1, minV: 0.25, maxV: 1 } },
      { id: 'nb-c5-east', reason: 'test', coord: 'C5', rect: { minU: 0.38, maxU: 1, minV: 0, maxV: 1 } },
    ],
  };
  const crampedBaseRes = validateCampaignMapLayout(loadCampaignMap(crampedBaseSpec));
  assert.equal(crampedBaseRes.valid, false);
  assert.ok(
    crampedBaseRes.issues.some((i) => i.code === 'INVALID_BASE_PLACEMENT'),
    'Expected INVALID_BASE_PLACEMENT when starter base cannot fit promised structures + 2nd power'
  );

  // 6. Unreachable starter deposit is rejected
  const sealedDepositSpec: CampaignMapSpec = {
    ...NIGHT_PHARMACY_BASE_CAMPAIGN_SPEC,
    id: 'campaign_sealed_deposit',
    starterIncome: [
      { id: 'isolated-vitrix', kind: 'vitrix', coord: 'A1', amount: 2400, targetTiles: 8, isStarter: true },
    ],
    closedBoundaries: [
      ...NIGHT_PHARMACY_BASE_CAMPAIGN_SPEC.closedBoundaries,
      { from: 'A1', to: 'B1', kind: 'cliff', thicknessTiles: 3 },
    ],
  };
  const sealedDepositRes = validateCampaignMapLayout(loadCampaignMap(sealedDepositSpec));
  assert.equal(sealedDepositRes.valid, false);
  assert.ok(
    sealedDepositRes.issues.some((i) => i.code === 'UNREACHABLE_STARTER_DEPOSIT'),
    'Expected UNREACHABLE_STARTER_DEPOSIT when no starter deposit is reachable by harvesters'
  );
});

test('loads narrow street and flooded harbor deterministically and leaves skirmish generation bit-for-bit unchanged', () => {
  for (const id of ['campaign_narrow_street', 'campaign_flooded_harbor', 'campaign_night_pharmacy'] as const) {
    const a = generateMap(id) as CampaignGameMap;
    const b = generateCampaignMap(id);
    assert.equal(hashMapFingerprint(a), hashMapFingerprint(b), `${id} hash mismatch across runs`);
    assert.deepEqual(Array.from(a.heights), Array.from(b.heights));
    assert.deepEqual(Array.from(a.biomes), Array.from(b.biomes));
    assert.deepEqual(Array.from(a.walkGrid), Array.from(b.walkGrid));
    assert.deepEqual(Array.from(a.buildGrid), Array.from(b.buildGrid));
    assert.deepEqual(Array.from(a.campaign.playableMask), Array.from(b.campaign.playableMask));
    assert.deepEqual(a.spawns, b.spawns);
    assert.deepEqual(a.props, b.props);
    assert.deepEqual(a.worldGraph, b.worldGraph);
  }

  assert.equal(
    hashMapFingerprint(loadCampaignMap(FLOODED_HARBOR_CAMPAIGN_SPEC)),
    hashMapFingerprint(generateMap('campaign_flooded_harbor'))
  );

  // Skirmish & procedural generation regression: untouched by campaign map loading & deterministic across runs
  const skirmishIds = ['rustbasin', 'blackout_megaplex', 'sunken_harbor', 'gauntlet_blackout'] as const;
  const beforeHashes = new Map<string, string>();
  for (const mapId of skirmishIds) {
    assert.equal(isCampaignMapId(mapId), false);
    const m = generateMap(mapId);
    assert.equal(isCampaignMap(m), false, `Skirmish map ${mapId} must not be tagged as a campaign map`);
    assert.equal(m.id, mapId);
    assert.ok(m.props.length > 1000 && m.worldGraph.places.length > 50 && m.worldGraph.links.length > 50);
    beforeHashes.set(mapId, hashMapFingerprint(m));
  }
  const procBefore = generateMap('procedural', { seed: 4242, players: 2 });
  assert.equal(isCampaignMap(procBefore), false);
  assert.equal(procBefore.isProcedural, true);
  const procHashBefore = hashMapFingerprint(procBefore);

  // Interleave campaign loads, then re-generate skirmish maps and verify bit-for-bit identical output
  generateCampaignMap('campaign_narrow_street');
  generateCampaignMap('campaign_flooded_harbor');
  generateCampaignMap('campaign_night_pharmacy');
  loadCampaignMap(INACCESSIBLE_PICKUP_FIXTURE_SPEC);

  for (const mapId of skirmishIds) {
    const again = generateMap(mapId);
    assert.equal(
      hashMapFingerprint(again),
      beforeHashes.get(mapId),
      `Skirmish map ${mapId} drifted after campaign load`
    );
  }
  const procAfter = generateMap('procedural', { seed: 4242, players: 2 });
  assert.equal(hashMapFingerprint(procAfter), procHashBefore, 'Procedural skirmish map drifted after campaign load');
});

test('all mission streets retain distinct scenery and leave the handoff squares traversable', () => {
  for (const id of ALL_AUTHORED_CAMPAIGN_MISSION_IDS) {
    const map = loadAuthoredCampaignMissionMap(id);
    const props = map.props.filter((p) => p.stage === 'campaign_cell');
    const details = props.filter((p) => !isWalkBlockingProp(p.type) && !p.type.startsWith('campaign_'));
    assert.ok(new Set(details.map((p) => p.type)).size >= 10, id);
    assert.ok(new Set(details.map((p) => (p.x < MAP_SIZE ? 0 : 1) + (p.z < MAP_SIZE ? 0 : 2))).size === 4, id);
    if (id === 'ironbloom-01') {
      const arch = props.find((p) => p.type === 'campaign_shift_clock');
      assert.ok(arch);
      assert.equal(isWalkBlockingProp(arch.type), false);
      assert.equal(map.walkGrid[arch.tz! * MAP_SIZE + arch.tx!], 1);
    }
  }
}, 30000);
