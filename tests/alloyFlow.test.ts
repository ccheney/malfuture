import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { MAP_SIZE } from '../src/engine/math.js';
import {
  SIM_DT,
  UNITS,
  SALVAGE_RELAY_RATE,
  SALVAGE_RELAY_RAW_SCRAP_RATE,
  SALVAGE_RELAY_VTX_RATE,
  SALVAGE_RELAY_RAW_VTX_RATE,
  URBAN_BUILDING_SALVAGE_ALLOY,
  URBAN_CLEAR_SALVAGE_CAP,
  WRECK_SALVAGE_FRACTION,
} from '../src/game/config.js';
import { BIOME, STARTER_SCRAP_ALLOY, generateMap } from '../src/game/mapGen.js';
import { isUrbanBuildingProp } from '../src/game/sim/propsAndCraters.js';
import { Simulation } from '../src/game/simulation.js';
import { formatPopupText } from '../src/ui/domUtils.js';
import { must } from './simBatchHelpers.js';

function scrapTotal(sim: Simulation): number {
  return (sim.scrapFields || []).reduce((sum, sf) => sum + (sf.amount || 0), 0);
}

function openGroundNearSpawn(sim: Simulation): { x: number; z: number } {
  const sw = sim.map.spawns[0];
  for (let r = 6; r < 30; r++) {
    for (let dx = -r; dx <= r; dx++) {
      const tx = sw.tx + dx;
      const tz = sw.tz + r;
      if (!sim.pathfinder.isTileWalkable(tx, tz)) continue;
      const w = sim.map.tileToWorld(tx, tz);
      if (sim.scrapFields.some((sf) => Math.hypot(sf.x - w.x, sf.z - w.z) <= 6)) continue;
      return { x: w.x, z: w.z };
    }
  }
  throw new Error('no open walkable ground near spawn');
}

function intactUrbanBuildingOnDirt(sim: Simulation) {
  return must(
    sim.destructibleProps.find(
      (p) =>
        p.state === 'intact' &&
        !p.explosive &&
        isUrbanBuildingProp(p) &&
        (p.blockedTiles?.length ?? 0) > 0 &&
        sim.map.biomes[p.blockedTiles[0]] === BIOME.DIRT
    )
  );
}

test('floating popups round long decimals and keep whole numbers', () => {
  assert.equal(formatPopupText('+$101.61999999953332'), '+$102');
  assert.equal(formatPopupText('+2.44A'), '+2.4A');
  assert.equal(formatPopupText('+0.05 VTX'), '+0.1 VTX');
  assert.equal(formatPopupText('+300 ALLOY'), '+300 ALLOY');
  assert.equal(formatPopupText('CAPTURED'), 'CAPTURED');
  assert.equal(formatPopupText(undefined), '');
});

test('base scrap deposits hold 14,000 Alloy on every spawn', () => {
  assert.equal(STARTER_SCRAP_ALLOY, 14000);
  const map = generateMap('rustbasin', 1);
  const starters = (map.scrapFields || []).filter((f) => f.isStarter);
  assert.ok(starters.length >= 2, `each spawn gets a base deposit (${starters.length})`);
  for (const f of starters) assert.equal(f.maxAmount, STARTER_SCRAP_ALLOY, `deposit ${f.id}`);
});

test('salvage relays pay 2 Alloy + 6 Raw Scrap and 4 VTX + 8 Raw VTX a second', () => {
  assert.equal(SALVAGE_RELAY_RATE, 2);
  assert.equal(SALVAGE_RELAY_RAW_SCRAP_RATE, 6);
  assert.equal(SALVAGE_RELAY_VTX_RATE, 4);
  assert.equal(SALVAGE_RELAY_RAW_VTX_RATE, 8);
});

test('every unit with an Alloy cost leaves 60% of it in its wreck', () => {
  assert.equal(WRECK_SALVAGE_FRACTION, 0.6);
  for (const type of ['tank', 'rocket', 'leviathan']) {
    const sim = new Simulation({ mapId: 'rustbasin', enableAI: false, weatherEnabled: false });
    const at = openGroundNearSpawn(sim);
    const unit = must(sim.spawnUnit(1, type, at.x, at.z));
    const before = scrapTotal(sim);
    sim.damageUnit(unit, 999999);
    const want = Math.round(UNITS[type].alloyCost * WRECK_SALVAGE_FRACTION);
    assert.equal(scrapTotal(sim) - before, want, `${type} wreck holds ${want} Alloy`);
  }
});

test('a destroyed city building leaves a salvage pile on the host and none on a guest', () => {
  for (const guest of [false, true]) {
    const sim = new Simulation({ mapId: 'rustbasin', enableAI: false, weatherEnabled: false });
    const prop = intactUrbanBuildingOnDirt(sim);
    sim.isNetClient = guest;
    const before = scrapTotal(sim);
    sim.damageProp(prop, 99999);
    for (let i = 0; i < 32; i++) sim.step(SIM_DT);
    assert.equal(prop.state, 'destroyed');
    const want = guest ? 0 : URBAN_BUILDING_SALVAGE_ALLOY;
    assert.equal(scrapTotal(sim) - before, want, guest ? 'guests take piles from the host' : 'host drops the pile');
  }
});

// Clearing city buildings by placing a structure on them deposits URBAN_BUILDING_SALVAGE_ALLOY Raw Scrap for each,
// up to URBAN_CLEAR_SALVAGE_CAP for one placement, which a Scrap Smelter then refines into Alloy.
test('clearing city buildings by placement deposits 75 Raw Scrap each (up to 225) and smelts into Alloy', () => {
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false, weatherEnabled: false });
  // Ensure a Scrap Smelter is online so rawScrapCap >= 350 can hold the full 225 cap and smelt it into Alloy.
  const openAt = openGroundNearSpawn(sim);
  const openTile = sim.map.worldToTile(openAt.x, openAt.z);
  const smelter = sim.placeBuilding(0, 'extractor', openTile.tx, openTile.tz, {
    free: true,
    instant: true,
    ignoreInfluence: true,
  });
  assert.ok(smelter, 'Scrap Smelter placed for urban clear buffer & smelting');
  assert.ok(sim.teams[0].rawScrapCap >= URBAN_CLEAR_SALVAGE_CAP, 'rawScrapCap holds full urban clear cap');

  const seen = new Set<number>();
  let single = false;
  let capped = false;
  let smeltedVerified = false;
  for (const prop of sim.destructibleProps) {
    if (single && capped && smeltedVerified) break;
    if (prop.state !== 'intact' || !isUrbanBuildingProp(prop) || !(prop.blockedTiles?.length ?? 0)) continue;
    const t0 = prop.blockedTiles[0];
    if (seen.has(t0)) continue;
    seen.add(t0);
    const tx = t0 % MAP_SIZE;
    const tz = Math.floor(t0 / MAP_SIZE);
    const intactUrban = sim.destructibleProps.filter((p) => p.state === 'intact' && isUrbanBuildingProp(p));
    sim.teams[0].rawScrap = 0;
    sim.teams[0].alloy = 0;
    const placed = sim.placeBuilding(0, capped ? 'power' : 'yard', tx, tz, {
      free: true,
      instant: true,
      ignoreInfluence: true,
    });
    if (!placed) continue;
    const cleared = intactUrban.filter((p) => p.state === 'destroyed').length;
    if (cleared === 0) continue;
    const want = Math.min(URBAN_CLEAR_SALVAGE_CAP, cleared * URBAN_BUILDING_SALVAGE_ALLOY);
    assert.equal(sim.teams[0].rawScrap, want, `clearing ${cleared} city buildings deposits ${want} Raw Scrap`);
    assert.equal(sim.teams[0].alloy, 0, 'cleared urban scrap enters rawScrap rather than instant Alloy');
    if (!smeltedVerified) {
      for (let i = 0; i < 40; i++) sim._updateSalvageAndAlloy(SIM_DT);
      assert.ok(sim.teams[0].rawScrap < want, 'Scrap Smelter drains cleared Raw Scrap');
      assert.ok(
        sim.teams[0].alloy >= 8,
        `Scrap Smelter converts cleared Raw Scrap into Alloy (got ${sim.teams[0].alloy})`
      );
      smeltedVerified = true;
    }
    if (cleared === 1) single = true;
    if (cleared * URBAN_BUILDING_SALVAGE_ALLOY > URBAN_CLEAR_SALVAGE_CAP) capped = true;
  }
  assert.ok(single, 'a placement clears exactly one city building somewhere on the map');
  assert.ok(capped, 'a placement clears enough city buildings to reach the cap');
  assert.ok(smeltedVerified, 'cleared Raw Scrap smelts into Alloy when a Scrap Smelter is online');
});
