import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { getCampaignMission } from '../src/game/campaign/catalog.js';
import {
  attachCampaignChapterRoster,
  createCampaignChapterRosterFromPlans,
} from '../src/game/campaign/chapterRoster.js';
import { loadAuthoredCampaignMissionMap } from '../src/game/campaign/content/index.js';
import {
  buildLiveCampaignScenarioDef,
  objectiveCoordVisitedFlag,
} from '../src/game/campaign/runtime/liveMissionBuilder.js';
import type { SurveyGridCoord as Coord } from '../src/game/campaign/types.js';
import { SIM_DT } from '../src/game/config.js';
import { runOperation } from '../src/game/sim/operations/director.js';
import { glassboneGoals } from '../src/game/sim/operations/glassbone.js';
import type { Field } from '../src/game/sim/operations/types.js';
import { Simulation, type SimUnitState } from '../src/game/simulation.js';

function mission(chapter: 3 | 4 | 5 | 6 | 7 | 8) {
  const id = `glassbone-0${chapter}` as const;
  const spec = getCampaignMission(id)!;
  const map = loadAuthoredCampaignMissionMap(id);
  const sim = new Simulation(map as unknown as Simulation['map'], {
    seed: map.seed,
    playerFaction: 'glassbone',
    aiFaction: 'chitin',
    enableAI: false,
    weatherEnabled: false,
    localTeam: 0,
    campaignScenario: buildLiveCampaignScenarioDef(spec, map),
  });
  attachCampaignChapterRoster(
    sim,
    createCampaignChapterRosterFromPlans('glassbone', chapter, spec.chapterPlans, {
      detachmentOnly: !map.campaign.starterBase,
    })
  );
  const engine = sim.campaignRuntime!;
  const units = (type: string) =>
    sim.units.filter((u) => u.team === 0 && u.type === type && u.hp > 0 && !u.dead && !u.isDecoy);
  const tick = (n = 1) => {
    for (let i = 0; i < n && !sim.gameOver; i++) sim.step(SIM_DT);
  };
  const until = (condition: () => boolean, n = 1600) => {
    for (let i = 0; i < n && !condition() && !sim.gameOver; i++) tick();
    assert.ok(condition(), id + ' timed out at ' + Math.round(sim.time) + 's');
  };
  const send = (u: SimUnitState, at: Coord) => {
    const dest = map.campaign.cells[at].worldCenter;
    sim.issueMove(u.id, dest.x, dest.z);
    return () => u.state === 'IDLE' && Math.hypot(u.x - dest.x, u.z - dest.z) < 8;
  };
  const park = (u: SimUnitState, at: Coord) => until(send(u, at));
  function build(type: 'radar' | 'tech') {
    const yard = sim.buildings.find((b) => b.team === 0 && b.type === 'yard')!;
    for (let r = 3; r < 20; r++)
      for (let dx = -r; dx <= r; dx++)
        for (let dz = -r; dz <= r; dz++) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
          const x = yard.tx + dx,
            z = yard.tz + dz;
          if (sim.getPlacementFailureReason(0, type, x, z)) continue;
          const site = sim.placeBuilding(0, type, x, z);
          if (!site) continue;
          until(() => site.buildProgress >= 1);
          tick(2);
          return;
        }
    assert.fail('No site for ' + type);
  }
  const claimed = (coord: Coord) =>
    engine.getFlag(objectiveCoordVisitedFlag(engine.definition.objectives[0].id, coord));
  tick();
  return { sim, engine, units, tick, until, send, park, build, claimed };
}

test('auction counters charge only the registered bidder, once per rack, and receipts survive a loss', () => {
  const { sim, engine, units, park, tick } = mission(3);
  // Isolate the optional auction purchase path from the preceding research
  // order. The chapter probe exercises the simultaneous interception route.
  const def = engine.definition.objectives[1];
  const step = () => runOperation(glassboneGoals[def.id], sim as Field, def, engine.getState(), SIM_DT, () => false);
  const bike = units('scout')[0],
    runner = units('droid')[0];
  park(bike, 'C3');
  assert.equal(step(), false);
  park(runner, 'B3');
  const team = sim.teams[0];
  const credits = team.credits;
  step();
  assert.equal(team.credits, credits);
  park(bike, 'D3');
  const alloy = team.alloy;
  step();
  step();
  assert.equal(team.alloy, alloy - 220);
  assert.equal(engine.getFlag('gb03:first'), bike.id);
  bike.hp = 0;
  tick(2);
  step();
  park(runner, 'A3');
  const paid = team.alloy;
  step();
  assert.equal(team.alloy, paid);
  assert.equal(engine.getFlag('gb03:first'), runner.id);
  park(runner, 'B1');
  assert.equal(step(), false);
  park(runner, 'C3');
  step();
  park(runner, 'B3');
  const balance = team.credits;
  step();
  assert.equal(team.credits, balance - 900);
  assert.equal(engine.getFlag('gb03:second'), runner.id);
  park(runner, 'B1');
  assert.equal(step(), true);
});

test('Records needs a real Gyro-Node, a west crew and the original print clear of the tracks', () => {
  const { sim, engine, units, build, park, until } = mission(4);
  build('radar');
  const guard = units('droid')[0],
    bike = units('scout')[0];
  park(guard, 'D3');
  park(bike, 'B4');
  assert.equal(engine.getState().outcome, 'running');
  assert.ok(sim.queueProduction(0, 'droid', 'engineer'));
  until(() => units('engineer').length === 1);
  const tech = units('engineer')[0];
  park(tech, 'D3');
  until(() => engine.getFlag('gb04:print') === tech.id);
  until(() => engine.getFlag('gb04:print') === 0);
  assert.equal(engine.getState().counters['gb04:exposure'], 0);
  until(() => engine.getFlag('gb04:print') === tech.id);
  park(tech, 'B4');
  assert.equal(engine.getState().outcome, 'running');
  sim.issueMove(guard.id, bike.x, bike.z);
  until(() => engine.getState().outcome === 'victory');
});

test('a cut branch can reconnect after a lost car, and testimony belongs to one vehicle across a save', () => {
  const { sim, engine, units, park, build, tick } = mission(5);
  build('tech');
  const tech = units('engineer')[0],
    bike = units('scout')[0],
    tank = units('tank')[0];
  const key = 'gb05:witness:B2';
  park(tech, 'B2');
  assert.ok(!engine.getFlag(key));
  park(bike, 'A2');
  assert.equal(engine.getFlag(key), bike.id);
  bike.hp = 0;
  tick(2);
  assert.equal(engine.getFlag(key), 0);
  park(tank, 'A2');
  const snapshot = sim.serializeState();
  assert.equal(sim.restoreState(snapshot), true);
  assert.equal(sim.campaignRuntime!.getFlag(key), tank.id);
  const loaded = sim.unitById.get(tank.id)!;
  park(loaded, 'C1');
  park(sim.unitById.get(tech.id)!, 'D2');
  assert.ok(!sim.campaignRuntime!.getFlag('gb05:witness:D2'));
  park(loaded, 'A5');
  assert.equal(sim.campaignRuntime!.getFlag(key), 0);
  assert.equal(sim.campaignRuntime!.getState().outcome, 'running');
});

test('a sighting needs two angles, the final Dart carries Pell, and a skimmer can recover her lens', () => {
  const { units, engine, claimed, park, tick, until, send } = mission(6);
  const dart = units('skimmer')[0],
    guard = units('droid')[0];
  park(dart, 'B4');
  assert.ok(!claimed('B5'));
  park(guard, 'B5');
  assert.equal(claimed('B5'), true);
  send(guard, 'C3');
  park(dart, 'C4');
  until(() => !!claimed('C3'));
  send(guard, 'E2');
  park(dart, 'D2');
  until(() => !!claimed('E2'));
  assert.equal(engine.getFlag('cargo:unit'), dart.id);
  dart.hp = 0;
  tick(2);
  assert.equal(engine.getFlag('cargo:dropped'), true);
  send(guard, 'D2');
  until(() => engine.getFlag('cargo:unit') === guard.id);
  assert.equal(engine.getFlag('cargo:dropped'), false);
});

test('the signal handles spring back and a bike cannot substitute for the second droid', () => {
  const { units, park, engine, send, until } = mission(7);
  const [south, east] = units('engineer');
  const [a, b] = units('droid');
  park(south, 'B4');
  assert.equal(engine.getFlag('gb07:signal:B4'), true);
  park(south, 'B1');
  assert.equal(engine.getFlag('gb07:signal:B4'), false);
  send(east, 'E2');
  park(a, 'B4');
  park(units('scout')[0], 'B4');
  until(() => engine.getFlag('gb07:signal:E2') === true);
  assert.ok(!engine.getFlag('gb07:signal:B4'));
  send(b, 'B4');
  until(() => !!engine.getFlag('gb07:signal:B4'));
  assert.equal(engine.getState().objectives[engine.definition.objectives[1].id].status, 'active');
});

test('a Gyro-Node in the Veil Manta still counts as a survivor, but losing both ends the descent', () => {
  const { units, sim, tick, engine, until } = mission(8);
  const nodes = units('engineer');
  const ship = units('dropship')[0];
  assert.ok(
    sim.loadDropship(
      0,
      nodes.map((u) => u.id),
      ship.id
    )
  );
  until(() => ship.passengerCount === 2);
  tick(3);
  assert.equal(engine.getState().outcome, 'running');
  ship.hp = 0;
  tick(3);
  assert.equal(engine.getState().outcome, 'defeat');
});

test('the last door requires Pell herself and a live Gyro-Node, even after field repair changes her id', () => {
  const { units, sim, tick, claimed, engine, park, until, send } = mission(8);
  const legend = sim.legends.get(0)!;
  const guest = sim.legends.unit(legend.id)!;
  const [node, spare] = units('engineer');
  spare.hp = 0;
  tick(2);
  park(node, 'B2');
  park(units('droid')[0], 'D2');
  assert.ok(!claimed('B2'));
  park(guest, 'D2');
  assert.equal(claimed('B2'), true);
  send(guest, 'D4');
  park(node, 'B4');
  until(() => !!claimed('D4'));
  park(node, 'C3');
  park(units('droid')[0], 'C3');
  assert.equal(engine.getState().outcome, 'running');
  guest.hp = 0;
  tick(3);
  assert.equal(legend.id, 0);
  sim.issueMove(node.id, legend.x, legend.z);
  until(() => !!legend.id);
  tick(2);
  assert.notEqual(guest.id, legend.id);
  assert.equal(engine.getFlag('legend:inspection'), legend.id);
  const resumed = sim.legends.unit(legend.id)!;
  park(resumed, 'C3');
  assert.equal(engine.getState().outcome, 'running');
  send(node, 'C3');
  until(() => engine.getState().outcome === 'victory');
});

test('Pell’s Street Eye can hold one lamp after she leaves but cannot light a circuit without a Node', () => {
  const { sim, units, park, claimed, send, until } = mission(8);
  const pell = sim.legends.unit(sim.legends.get(0)!.id)!;
  park(pell, 'B2');
  assert.ok(sim.executeNetCommand(0, 'legend', { action: 0 }));
  park(pell, 'D2');
  assert.ok(!claimed('B2'));
  send(units('engineer')[0], 'D2');
  until(() => !!claimed('B2'));
  assert.ok(claimed('D2'));
});
