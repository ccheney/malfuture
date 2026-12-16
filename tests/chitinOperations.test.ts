import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { MAP_SIZE } from '../src/engine/math.js';
import { getCampaignMission } from '../src/game/campaign/catalog.js';
import {
  attachCampaignChapterRoster,
  createCampaignChapterRosterFromPlans,
} from '../src/game/campaign/chapterRoster.js';
import { loadAuthoredCampaignMissionMap } from '../src/game/campaign/content/index.js';
import { buildLiveCampaignScenarioDef, collectCampaignWorldMarkers } from '../src/game/campaign/runtime/index.js';
import type { SurveyGridCoord as Coord } from '../src/game/campaign/types.js';
import { SIM_DT } from '../src/game/config.js';
import { Simulation } from '../src/game/simulation.js';

function launch(id: 'chitin-04' | 'chitin-05' | 'chitin-09') {
  const spec = getCampaignMission(id)!;
  const seed = 40000 + 100 * spec.index;
  const map = loadAuthoredCampaignMissionMap(id, { seed });
  const sim = new Simulation(map as unknown as Simulation['map'], {
    seed,
    playerFaction: 'chitin',
    aiFaction: 'aurelia',
    localTeam: 0,
    enableAI: false,
    campaignScenario: buildLiveCampaignScenarioDef(spec, map),
  });
  attachCampaignChapterRoster(sim, createCampaignChapterRosterFromPlans('chitin', spec.index, spec.chapterPlans));
  const tick = () => sim.step(SIM_DT);
  const until = (condition: () => boolean, limit = 2300) => {
    for (let i = 0; i < limit && !condition() && !sim.gameOver; i++) tick();
    assert.ok(condition(), id + ' stalled at ' + Math.round(sim.time));
  };
  const flag = (key: string) => sim.campaignRuntime!.getFlag(key);
  const done = (goal: string) => flag('obj:' + id + ':' + goal + ':done') === true;
  const ids = (type: string) => sim.units.filter((u) => u.team === 0 && !u.dead && u.type === type).map((u) => u.id);
  const move = (unit: number, c: Coord) => {
    const { x, z } = map.campaign.cells[c].worldCenter;
    sim.issueMove(unit, x, z);
    until(() => {
      const u = sim.unitById.get(unit)!;
      return Math.hypot(u.x - x, u.z - z) < 7;
    });
  };
  tick();
  if (id === 'chitin-09') move(ids('droid')[0], 'A3');
  else {
    const yard = sim.buildings.find((b) => b.type === 'yard' && b.team === 0)!;
    const type = id === 'chitin-04' ? 'radar' : 'tech';
    let placed = false;
    for (let r = 2; r <= 18 && !placed; r++)
      for (let dz = -r; dz <= r && !placed; dz++)
        for (let dx = -r; dx <= r && !placed; dx++) {
          if (sim.getPlacementFailureReason(0, type, yard.tx + dx, yard.tz + dz) === null)
            placed = !!sim.placeBuilding(0, type, yard.tx + dx, yard.tz + dz);
        }
    assert.ok(placed);
  }
  until(() => flag('obj:' + spec.objectives[0].id + ':done') === true);
  tick();
  const graze = (c: 'B2' | 'C4') => {
    const i = Number(flag('ch09:root:' + c));
    const worker = ids('harvester')[0];
    if (sim.unitById.get(worker)!.cargo > 0) {
      sim.issueReturnCargo(worker);
      until(() => sim.unitById.get(worker)?.cargo === 0);
    }
    sim.issueHarvest(worker, i % MAP_SIZE, Math.floor(i / MAP_SIZE));
  };
  return { sim, map, move, flag, ids, until, tick, done, graze };
}

test('Forty hooks needs a Mite and an independent vent operator, then Tik and a live flap guard', () => {
  const { sim, map, move, flag, ids, done, until } = launch('chitin-04');
  const [mite] = ids('engineer');
  const [stalker, guard] = ids('droid');
  const captured = (c: Coord) => flag('obj:chitin-04:capture-fans:coord:' + c);
  move(stalker, 'C4');
  assert.ok(!captured('C4'));
  move(mite, 'C4');
  assert.ok(captured('C4'));
  move(mite, 'A2');
  assert.ok(!captured('A2'));
  move(guard, 'A1');
  assert.ok(captured('A2'));
  move(mite, 'E2');
  assert.ok(!captured('E2'));
  move(guard, 'D2');
  until(() => done('capture-fans'));
  move(mite, 'C1');
  assert.ok(!done('reach-wet-harness'));
  move(stalker, 'C3');
  assert.equal(flag('cargo:unit'), stalker);
  assert.equal(flag('cargo:name'), 'Tik');
  const saved = sim.serializeState();
  assert.ok(sim.restoreState(saved));
  assert.equal(flag('cargo:unit'), stalker);
  move(stalker, 'C1');
  assert.ok(!done('reach-wet-harness'));
  assert.ok(collectCampaignWorldMarkers(sim.campaignRuntime!, map).some((marker) => marker.coord === 'C2'));
  sim.issueMove(guard, map.campaign.cells.C2.worldCenter.x, map.campaign.cells.C2.worldCenter.z);
  until(() => done('reach-wet-harness'));
});

test('Feeding beds require simultaneous guards and divert an actual Grazer load only once', () => {
  const { sim, move, ids, until, tick } = launch('chitin-05');
  const [heart, west] = ids('droid');
  const [east] = ids('scout');
  const growth = () => sim.campaignRuntime!.getState().counters['ch05:growth'] ?? 0;
  const worker = ids('harvester')[0];
  move(heart, 'C3');
  move(west, 'B2');
  assert.ok(sim.stats[0].harvested > 0);
  assert.equal(growth(), 0);
  move(east, 'D2');
  until(() => growth() > 0);
  const first = growth();
  assert.equal(first, 2 * sim.unitById.get(worker)!.cargoCapacity);
  assert.equal(sim.unitById.get(worker)!.cargoValue, 0);
  const saved = sim.serializeState();
  assert.ok(sim.restoreState(saved));
  tick();
  assert.equal(growth(), first);
  move(heart, 'C2');
  const harvested = sim.stats[0].harvested;
  until(() => sim.stats[0].harvested >= harvested + 26);
  assert.equal(growth(), first);
});

test('Northern Viridian survives a partial save and only the actual Core can cross with the switch held', () => {
  const { sim, move, ids, flag, done, until, graze } = launch('chitin-09');
  const i = Number(flag('ch09:root:B2'));
  const carrier = Number(flag('cargo:unit'));
  const guard = ids('droid').find((n) => n !== carrier)!;
  const before = sim.crystalSim.amount[i];
  assert.ok(before > 0);
  move(guard, 'B2');
  assert.ok(!done('graze-dry-path'));
  graze('B2');
  until(() => sim.crystalSim.amount[i] < before);
  const left = sim.crystalSim.amount[i];
  assert.ok(left > 0);
  const saved = sim.serializeState();
  assert.ok(sim.restoreState(saved));
  assert.equal(sim.crystalSim.amount[i], left);
  assert.ok(sim._isHarvestableCrystalTile(i % MAP_SIZE, Math.floor(i / MAP_SIZE)));
  until(() => sim.crystalSim.amount[i] === 0);
  assert.ok(!done('graze-dry-path'));
  move(carrier, 'B2');
  assert.ok(!done('graze-dry-path'));
  move(guard, 'C2');
  until(() => done('graze-dry-path'));
  assert.equal(flag('cargo:unit'), carrier);
  assert.equal(sim.crystalSim.amount[i], 0);
  assert.ok(sim.crystalSim.amount[Number(flag('ch09:root:C4'))] > 0);
});

test('The southern cartway costs two loads and lets a lone carrier leave C2 unstaffed', () => {
  const { sim, flag, move, graze, done, until, ids } = launch('chitin-09');
  const carrier = Number(flag('cargo:unit'));
  const i = Number(flag('ch09:root:C4'));
  const north = Number(flag('ch09:root:B2'));
  const start = sim.crystalSim.amount[i];
  assert.equal(start, sim.crystalSim.amount[north] * 2);
  graze('C4');
  until(() => sim.crystalSim.amount[i] === start / 2);
  const worker = ids('harvester')[0];
  assert.equal(sim.unitById.get(worker)!.cargo, start / 2);
  move(worker, 'B5');
  assert.equal(sim.unitById.get(worker)!.cargo, 0);
  assert.equal(sim.unitById.get(worker)!.cargoValue, 0);
  assert.ok(!done('graze-dry-path'));
  graze('C4');
  until(() => sim.crystalSim.amount[i] === 0);
  move(carrier, 'C4');
  assert.ok(done('graze-dry-path'));
  assert.equal(sim.crystalSim.amount[north], start / 2);
});
