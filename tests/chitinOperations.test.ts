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
import { campaignRival } from '../src/game/campaign/runtime/opposition.js';
import type { CampaignMissionId, SurveyGridCoord as Coord } from '../src/game/campaign/types.js';
import { runPilot } from '../tools/campaign/runPilot.js';
import { SIM_DT } from '../src/game/config.js';
import { Simulation } from '../src/game/simulation.js';

function chapter(id: CampaignMissionId) {
  const spec = getCampaignMission(id)!;
  const seed = 40000 + 100 * spec.index;
  const map = loadAuthoredCampaignMissionMap(id, { seed });
  const sim = new Simulation(map as unknown as Simulation['map'], {
    seed,
    playerFaction: 'chitin',
    aiFaction: campaignRival(id)!,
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
  const pilot = (index: number) => {
    const def = sim.campaignRuntime!.definition.objectives[index];
    assert.ok(runPilot({ sim, map, def, build: () => false }));
    tick();
  };
  return { sim, map, move, flag, ids, until, tick, done, pilot, spec, engine: sim.campaignRuntime! };
}

function launch(id: 'chitin-04' | 'chitin-05' | 'chitin-09') {
  const { sim, map, move, flag, ids, until, tick, done, spec } = chapter(id);
  if (id === 'chitin-09') {
    move(ids('engineer')[0], 'A3');
    assert.ok(!flag('cargo:unit'));
    move(ids('droid')[0], 'A3');
  } else {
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
    until(() => sim.buildings.some((b) => b.team === 0 && b.type === type && b.buildProgress >= 1));
    assert.ok(!flag('obj:' + spec.objectives[0].id + ':done'));
    if (id === 'chitin-04') {
      const shaft = map.campaign.cells.C4.worldCenter;
      assert.ok(sim.castPower(0, 'recon_sweep', shaft.x, shaft.z));
    } else assert.ok(sim.strategy.chooseDoctrine?.(0, 'chitin_symbiosis'));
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
  const clear = (c: Coord) => {
    const { x, z } = map.campaign.cells[c].worldCenter;
    const guards = [...ids('droid'), ...ids('scout')];
    sim.issueMove(guards, x, z, { attackMove: true });
    until(() => !sim.units.some((u) => u.team === 1 && u.hp > 0 && Math.hypot(u.x - x, u.z - z) < 10));
    const point = map.campaign.cells.B4.worldCenter;
    sim.issueMove(guards, point.x, point.z);
    until(() => !sim.units.some((u) => u.team === 0 && u.hp > 0 && Math.hypot(u.x - x, u.z - z) < 13));
  };
  clear('A2');
  move(mite, 'A2');
  assert.ok(!captured('A2'));
  move(guard, 'A1');
  assert.ok(captured('A2'));
  move(mite, 'E2');
  assert.ok(!captured('E2'));
  move(guard, 'D2');
  until(() => done('capture-fans'));
  clear('C1');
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
  sim.issueMove(mite, map.campaign.cells.C2.worldCenter.x, map.campaign.cells.C2.worldCenter.z);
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

test('The survey guards are Ironbloom K-9s. Two unhurt visitors cannot replace mending the lead pair.', () => {
  const { ids, move, done, sim, until } = chapter('chitin-01');
  assert.equal(sim.teams[1].faction, 'ironbloom');
  assert.equal(sim.units.filter((u) => u.team === 1 && u.type === 'droid').length, 2);
  const [first, ...others] = ids('droid');
  move(first, 'C2');
  const unhurt = others.filter((id) => sim.unitById.get(id)!.hp === sim.unitById.get(id)!.maxHp);
  move(unhurt[0], 'A3');
  move(unhurt[1], 'E3');
  assert.ok(!done('heal-on-green'));
  move(first, 'A3');
  until(() => done('heal-on-green'));
  const wounded = sim.unitById.get(first)!;
  assert.equal(wounded.hp, wounded.maxHp);
});

test('Supper requires distinct Grazer families. One staffed watch post cannot finish the mission.', () => {
  const { engine, sim, move, flag, ids, tick, done, until } = chapter('chitin-02');
  for (const kind of ['power', 'refinery', 'droidbay']) {
    until(() => flag('construction:type') === kind);
    const b = sim.placeBuilding(0, kind, Number(flag('construction:tx')), Number(flag('construction:tz')))!;
    until(() => b.buildProgress >= 1);
  }
  until(() => sim.stats[0].harvested > 0);
  move(ids('droid')[0], 'A1');
  const key = 'obj:chitin-02:turn-hungry-families:coord:';
  until(() => flag(key + 'A1') === true);
  const herd = sim.unitById.get(Number(flag('ch02:family:A1')))!;
  assert.equal(herd.type, 'harvester');
  assert.equal(herd.team, 0);
  engine.setCounter('hold_ms:chitin-02:turn-hungry-families', 42000);
  tick();
  assert.ok(!done('turn-hungry-families'));
  assert.ok(!flag(key + 'E2'));
});

test('A Locust Skimmer must deliver a living clutch to the Warren. A second unit cannot claim its delivery.', () => {
  const { sim, engine, tick, move, ids, flag, until, done } = chapter('chitin-03');
  engine.setFlag('obj:chitin-03:raise-warren-cuticle:done', true);
  tick();
  move(ids('droid')[0], 'A2');
  assert.ok(!flag('litter:A2'));
  const carrier = ids('scout')[0];
  move(carrier, 'A2');
  assert.equal(flag('litter:A2'), carrier);
  assert.ok(sim.units.some((u) => u.team === 1 && u.type === 'harvester'));
  move(ids('droid')[0], 'B5');
  assert.ok(!flag('litter:A2:safe'));
  move(carrier, 'B5');
  until(() => flag('litter:A2:safe') === true);
  assert.ok(!done('evacuate-clutches'));
});

test('The Weight of a Ship has a real column and capturable desk, and a lone fighter cannot collect the wards', () => {
  const { sim, move, ids, flag, until, engine, done, map, tick } = chapter('chitin-06');
  assert.equal(sim.teams[1].faction, 'ironbloom');
  assert.equal(sim.units.filter((u) => u.team === 1 && flag('ch06:column:' + u.id)).length, 5);
  const desk = sim.buildingById.get(Number(flag('ch06:desk')))!;
  assert.equal(desk.team, 1);
  const mite = ids('engineer')[0];
  move(mite, 'A1');
  assert.ok(!flag('ch06:withdrawing'));
  assert.ok(sim.issueEngineerAction(mite, desk.id));
  until(() => desk.team === 0 && flag('ch06:withdrawing') === true);
  assert.ok(!done('repel-survey-column'));
  move(ids('droid')[0], 'C2');
  until(() => done('repel-survey-column'));
  move(ids('droid')[0], 'A2');
  assert.ok(!flag('litter:A2'));
  assert.equal(engine.getState().counters['ch06:evacuation'], undefined);
  const ward = map.campaign.cells.A2.worldCenter;
  sim.issueMove(ids('droid'), ward.x, ward.z);
  until(() => !!flag('litter:A2'));
  const id = flag('litter:A2');
  assert.ok(engine.getState().counters['ch06:evacuation'] > 0);
  const saved = sim.serializeState();
  assert.ok(sim.restoreState(saved));
  assert.equal(flag('litter:A2'), id);
  assert.ok(!done('evacuate-three-wards'));
  engine.setCounter('ch06:evacuation', 299950);
  tick();
  assert.equal(flag('ch06:flooded'), true);
  assert.equal(engine.getState().outcome, 'defeat');
});

test('Severance needs two distant working nests. Losing a rooted Nexus stops the watch.', () => {
  const { sim, map, ids, move, done, pilot, flag, engine, until, tick } = chapter('chitin-07');
  const first = ids('mcv')[0];
  move(first, 'A4');
  const west = sim.deployMcv(0, first)!;
  until(() => west.buildProgress >= 1);
  assert.equal(sim.buildings.filter((b) => b.team === 0 && b.type === 'yard').length, 2);
  assert.ok(!done('establish-twin-nests'));
  pilot(0);
  assert.ok(done('establish-twin-nests'));
  assert.equal(flag('ch07:rooted'), true);
  const east = map.campaign.cells.E4.worldCenter;
  assert.ok(
    sim.buildings.some((b) => b.team === 0 && b.type === 'refinery' && Math.hypot(b.x - east.x, b.z - east.z) < 50)
  );
  west.hp = 0;
  tick();
  assert.equal(engine.getState().outcome, 'defeat');
});

test('Mine gates require a Spore-Mortar or two Mites and an independent guard at both braces', () => {
  const { engine, ids, move, flag, tick, pilot, done } = chapter('chitin-08');
  move(ids('droid')[0], 'C3');
  assert.ok(!flag('litter:C3'));
  engine.setFlag('obj:chitin-08:evacuate-work-gangs:done', true);
  tick();
  const west = 'obj:chitin-08:collapse-side-galleries:coord:A4';
  move(ids('droid')[0], 'A4');
  assert.ok(!flag(west));
  move(ids('engineer')[0], 'A4');
  assert.ok(!flag(west));
  move(ids('engineer')[1], 'A4');
  assert.equal(flag(west), true);
  assert.ok(!done('collapse-side-galleries'));
  pilot(1);
  assert.ok(done('collapse-side-galleries'));
  assert.ok(engine.getState().counters['ch08:hold'] >= 60000);
});

test('a Hive-Titan can lead the middle gang out although it carries no weapon', () => {
  const { sim, map, engine, flag, tick } = chapter('chitin-08');
  for (const board of ['A3', 'E3']) engine.setFlag('litter:' + board + ':safe', true);
  const { x, z } = map.campaign.cells.C3.worldCenter;
  const titan = sim.spawnUnit(0, 'leviathan', x, z)!;
  assert.equal(titan.weapon ?? null, null);
  tick();
  tick();
  assert.equal(flag('litter:C3'), titan.id);
});
