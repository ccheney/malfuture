import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { runPilot } from '../tools/campaign/runPilot.js';
import { getCampaignMission } from '../src/game/campaign/catalog.js';
import {
  attachCampaignChapterRoster,
  createCampaignChapterRosterFromPlans,
} from '../src/game/campaign/chapterRoster.js';
import { loadAuthoredCampaignMissionMap } from '../src/game/campaign/content/index.js';
import {
  buildLiveCampaignScenarioDef,
  collectCampaignWorldMarkers,
  objectiveCoordVisitedFlag,
} from '../src/game/campaign/runtime/liveMissionBuilder.js';
import type { SurveyGridCoord as Coord } from '../src/game/campaign/types.js';
import { SIM_DT } from '../src/game/config.js';
import { runOperation } from '../src/game/sim/operations/director.js';
import { glassboneGoals } from '../src/game/sim/operations/glassbone.js';
import type { Field } from '../src/game/sim/operations/types.js';
import { Simulation, type SimUnitState } from '../src/game/simulation.js';

function mission(chapter: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9) {
  const id = `glassbone-0${chapter}` as const;
  const spec = getCampaignMission(id)!;
  const map = loadAuthoredCampaignMissionMap(id);
  const sim = new Simulation(map as unknown as Simulation['map'], {
    seed: map.seed,
    playerFaction: 'glassbone',
    aiFaction: 'glassbone',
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
    for (let i = 0; i < n && !sim.gameOver; i++) {
      if (condition()) return;
      tick();
    }
    assert.ok(condition(), id + ' timed out at ' + Math.round(sim.time) + 's');
  };
  const send = (u: SimUnitState, at: Coord) => {
    const dest = map.campaign.cells[at].worldCenter;
    sim.issueMove(u.id, dest.x, dest.z);
    return () => u.state === 'IDLE' && Math.hypot(u.x - dest.x, u.z - dest.z) < 8;
  };
  const park = (u: SimUnitState, at: Coord) => until(send(u, at));
  function build(type: 'radar' | 'tech' | 'refinery' | 'power' | 'droidbay') {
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
  function play(index: number) {
    const def = sim.campaignRuntime!.definition.objectives[index];
    assert.equal(sim.campaignRuntime!.getState().objectives[def.id].status, 'active');
    assert.ok(runPilot({ sim, map, def, build: () => false }));
    tick(2);
  }
  tick();
  return { sim, engine, units, tick, until, send, park, build, claimed, play, map };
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
  const first = () => engine.getState().objectives[engine.definition.objectives[0].id].status;
  assert.equal(first(), 'active');
  const point = (sim as Field).map.campaign.cells.D3.worldCenter;
  assert.ok(sim.castPower(0, 'recon_sweep', point.x, point.z));
  until(() => first() === 'completed');
  const bike = units('scout')[0];
  for (const escort of units('droid')) park(escort, 'D3');
  park(bike, 'B4');
  assert.equal(engine.getState().outcome, 'running');
  assert.ok(sim.queueProduction(0, 'droid', 'engineer'));
  until(() => units('engineer').length === 1);
  const tech = units('engineer')[0];
  park(tech, 'D3');
  until(() => engine.getFlag('gb04:print') === tech.id);
  assert.equal(sim.worldMechanics.maglev!.train!.dockedStationId, 'D3');
  until(() => engine.getFlag('gb04:print') === 0);
  assert.equal(engine.getState().counters['gb04:exposure'], 0);
  until(() => engine.getFlag('gb04:print') === tech.id);
  park(tech, 'B4');
  assert.equal(engine.getState().outcome, 'running');
  sim.issueMove(
    units('droid').map((u) => u.id),
    bike.x,
    bike.z
  );
  until(() => engine.getState().outcome === 'victory');
});

test('a cut branch can reconnect after a lost car, and testimony belongs to one vehicle across a save', () => {
  const { sim, engine, units, park, build, tick } = mission(5);
  build('tech');
  assert.equal(engine.getState().objectives[engine.definition.objectives[0].id].status, 'active');
  assert.ok(sim.executeNetCommand(0, 'chooseDoctrine', { doctrineId: 'glassbone_prism_grid' }));
  tick(2);
  assert.equal(engine.getFlag('glassbone.m5.doctrine'), 'glassbone_prism_grid');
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
  park(a, 'C3');
  assert.equal(engine.getFlag('gb07:signal:B4'), false);
  assert.equal(engine.getState().counters['hold_ms:glassbone-07:stop-black-car'] ?? 0, 0);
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
  const escort = [...units('droid'), ...units('rocket')].map((u) => u.id);
  const court = (sim as Field).map.campaign.cells.D4.worldCenter;
  sim.issueMove(escort, court.x, court.z, { attackMove: true });
  until(() => !sim.units.some((u) => u.team === 1 && u.hp > 0 && !u.dead));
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

test('the district checks the moving seal at Old Stop and leaves the empty bike alone', () => {
  const { engine, units, park, send, until, sim } = mission(1);
  const [yellow, blue] = units('scout');
  const marshals = sim.units.filter((u) => u.team === 1);
  assert.equal(marshals.length, 2);
  assert.ok(marshals.every((u) => !u.weapon));
  park(yellow, 'D4');
  park(blue, 'B2');
  park(blue, 'C2');
  assert.equal(engine.getState().counters['gb01:inspection'], undefined);
  send(yellow, 'C2');
  until(() => !!engine.getState().counters['gb01:inspection']);
  park(yellow, 'D1');
  assert.equal(engine.getState().outcome, 'running');
  until(() => engine.getState().outcome === 'victory');
});

test('only pairs of Shard Skimmers can open the pharmacies, with a real collector wave at the first alarm', () => {
  const { sim, engine, units, build, park, send, until, tick } = mission(2);
  build('power');
  build('refinery');
  build('droidbay');
  const [a, b] = units('droid');
  send(a, 'C2');
  send(units('scout')[0], 'C2');
  park(b, 'B3');
  assert.equal(engine.getState().counters['watch:staffed'], 0);
  for (let n = 2; n < 4; n++) {
    until(() => sim.queueProduction(0, 'droid', 'droid'));
    until(() => units('droid').length > n);
    send(units('droid')[n], n === 2 ? 'C2' : 'B3');
  }
  until(() => engine.getState().counters['watch:staffed'] === 2);
  const clock = 'hold_ms:glassbone-02:keep-pharmacies-open';
  until(() => engine.getState().counters[clock] >= 10000);
  const initial = sim.units.filter((u) => u.team === 1);
  assert.equal(initial.length, 2);
  assert.ok(initial.every((u) => u.state === 'ATTACK_MOVE'));
  tick(2);
  assert.equal(sim.units.filter((u) => u.team === 1).length, 2);
});

test('scanning the wrong street does not identify the archive car, but the north bend bike can read it', () => {
  const { sim, engine, map, units, build, park, tick } = mission(4);
  build('radar');
  const { x, z } = map.campaign.cells.A1.worldCenter;
  assert.ok(sim.castPower(0, 'recon_sweep', x, z));
  tick(3);
  assert.ok(!engine.getFlag('gb04:source'));
  park(units('scout')[0], 'E3');
  tick();
  assert.equal(engine.getFlag('gb04:source'), 'bike');
});

test('Pell must stop at the well and take the print home. A pass along the ramp alone cannot deliver it.', () => {
  const { sim, play, engine, send, until, units, tick, map } = mission(6);
  play(0);
  const dart = units('skimmer')[0];
  assert.equal(engine.getFlag('cargo:unit'), dart.id);
  assert.ok(sim.units.some((u) => u.type === 'skimmer' && u.team === 1));
  const guards = [...units('droid'), ...units('rocket'), ...units('scout')];
  const well = map.campaign.cells.E1.worldCenter;
  sim.issueMove(
    guards.map((u) => u.id),
    well.x,
    well.z,
    { attackMove: true }
  );
  send(dart, 'E2');
  until(() => !!engine.getFlag('obj:glassbone-06:escort-pell-well:coord:E2'));
  send(dart, 'E1');
  until(() => engine.getState().counters['gb06:photo'] >= 1000);
  send(dart, 'E2');
  tick(3);
  assert.equal(engine.getState().counters['gb06:photo'], 0);
  send(dart, 'E1');
  until(() => !!engine.getFlag('glassbone.m6.photo_recovered'));
  assert.equal(engine.getState().outcome, 'running');
  assert.equal(engine.getFlag('cargo:unit'), dart.id);
  play(1);
  assert.equal(engine.getState().outcome, 'victory');
});

test('the recovery train survives a save at the siding and waits for a real Gyro-Node to board', () => {
  const { sim, engine, units, play, until, send, tick } = mission(7);
  play(0);
  const key = 'obj:glassbone-07:stop-black-car:coord:C2';
  const transit = sim.worldMechanics.maglev!.train!;
  const before = transit.x;
  tick(100);
  assert.notEqual(transit.x, before);
  for (let i = 0; i < 2; i++) assert.ok(sim.queueProduction(0, 'vehicle', 'tank'));
  until(() => units('tank').length === 2);
  for (const tank of units('tank')) send(tank, 'C3');
  until(() => !!engine.getFlag(key), 2100);
  assert.equal(transit.state, 'docked');
  assert.equal(transit.dockedStationId, 'C2');
  const save = sim.serializeState();
  assert.ok(sim.restoreState(save));
  send(units('scout')[0], 'C2');
  tick(600);
  assert.equal(sim.campaignRuntime!.getState().outcome, 'running');
  assert.equal(sim.worldMechanics.maglev!.train!.state, 'docked');
  send(units('engineer')[0], 'C2');
  until(() => sim.campaignRuntime!.getState().outcome === 'victory');
});

test('shutter bolts require the Bell at the matching sill and a second party on the bolt', () => {
  const { engine, units, sim, park, tick, send, until, map } = mission(9);
  const [node, spare] = units('engineer');
  const tanks = units('tank');
  park(tanks[0], 'A4');
  assert.ok(!engine.getFlag('cargo:unit'));
  park(node, 'A4');
  assert.equal(engine.getFlag('cargo:unit'), node.id);
  const { x, z } = map.campaign.cells.B3.worldCenter;
  sim.issueMove(
    tanks.map((u) => u.id),
    x,
    z,
    { attackMove: true }
  );
  until(() => tanks.some((u) => Math.hypot(u.x - x, u.z - z) < 8));
  tick(100);
  const bolt = 'obj:glassbone-09:open-shutters:coord:B3';
  assert.ok(!engine.getFlag(bolt));
  send(node, 'B4');
  until(() => !!engine.getFlag(bolt));
  node.hp = 0;
  tick(2);
  park(tanks[0], 'B4');
  assert.equal(engine.getFlag('cargo:dropped'), true);
  sim.issueMove(spare.id, Number(engine.getFlag('cargo:x')), Number(engine.getFlag('cargo:z')));
  until(() => engine.getFlag('cargo:unit') === spare.id);
  assert.equal(spare.stealthed, false);
});

test('the plate waits for its Mantis Stalker and resumes the same transfer after restoring a save', () => {
  const { sim, play, engine, units, send, until, tick } = mission(9);
  play(0);
  play(1);
  const courier = units('engineer')[0];
  send(courier, 'E4');
  until(() => !!engine.getFlag('gb09:mantis'));
  const id = Number(engine.getFlag('gb09:mantis'));
  const witness = sim.unitById.get(id)!;
  assert.equal(witness.team, 0);
  assert.equal(witness.type, 'droid');
  assert.equal(engine.getState().outcome, 'running');
  send(witness, 'E5');
  tick(300);
  assert.equal(engine.getState().outcome, 'running');
  send(witness, 'E4');
  until(() => engine.getState().counters['gb09:signature'] >= 1000);
  assert.ok(sim.restoreState(sim.serializeState()));
  assert.equal(sim.campaignRuntime!.getFlag('gb09:mantis'), id);
  until(() => sim.campaignRuntime!.getState().outcome === 'victory');
  assert.equal(sim.campaignRuntime!.getFlag('cargo:unit'), 0);
  assert.equal(units('droid').length, 1);
});

test('derailing the train fails either rail mission, even before the crew has reached the platform', () => {
  for (const chapter of [4, 7] as const) {
    const { sim, engine, tick } = mission(chapter);
    assert.equal(sim.worldMechanics.maglev!.train!.state, 'running');
    sim.worldMechanics.damageTrain(1000);
    tick(2);
    assert.equal(engine.getState().outcome, 'defeat');
    assert.equal(engine.getFlag('gb0' + chapter + ':derailed'), true);
  }
});

test('a collector needs a full return journey, and a save keeps its location hidden in transit', () => {
  const { sim, units, play, until, tick, map } = mission(9);
  const state = () => sim.campaignRuntime!.getState();
  play(0);
  const node = units('engineer')[0];
  node.hp = 0;
  tick(200);
  assert.equal(state().flags['cargo:dropped'], true);
  assert.ok(!state().flags['gb:collector']);
  until(() => !!state().flags['gb:confiscated']);
  const id = Number(state().flags['gb:collector']);
  assert.equal(sim.unitById.get(id)?.team, 1);
  assert.equal(state().outcome, 'running');
  assert.ok(!collectCampaignWorldMarkers(sim.campaignRuntime!, map).some((m) => m.id === 'cargo:recovery'));
  const save = sim.serializeState();
  until(() => state().counters['gb:customs'] >= 2000);
  assert.equal(state().outcome, 'running');
  until(() => state().outcome === 'defeat');
  assert.equal(state().flags['gb09:seized'], true);
  assert.ok(sim.restoreState(save));
  const taker = sim.unitById.get(id)!;
  taker.hp = 0;
  tick(2);
  assert.equal(state().flags['gb:confiscated'], false);
  const recovery = collectCampaignWorldMarkers(sim.campaignRuntime!, map).find((m) => m.id === 'cargo:recovery')!;
  assert.ok(recovery);
  const backup = units('engineer')[0];
  sim.issueMove(backup.id, recovery.x, recovery.z);
  until(() => state().flags['cargo:unit'] === backup.id);
  assert.equal(state().outcome, 'running');
});

test('the police launch can take a lost lens out through the collector gate', () => {
  const { sim, units, play, until, map, engine } = mission(6);
  play(0);
  const guards = [...units('droid'), ...units('scout')];
  const dock = map.campaign.cells.A3.worldCenter;
  sim.issueMove(
    guards.map((u) => u.id),
    dock.x,
    dock.z
  );
  units('skimmer')[0].hp = 0;
  until(() => !!engine.getFlag('gb:confiscated'));
  assert.equal(engine.getState().outcome, 'running');
  until(() => engine.getState().outcome === 'defeat');
  assert.equal(engine.getFlag('gb06:seized'), true);
});

test('stopping at the wings exchanges the packet once, including across a reload', () => {
  const { sim, units, park, send, until, tick, engine } = mission(1);
  const [yellow, blue] = units('scout');
  park(yellow, 'D4');
  park(blue, 'B2');
  park(yellow, 'B2');
  assert.equal(engine.getFlag('cargo:unit'), yellow.id);
  until(() => engine.getFlag('cargo:unit') === blue.id);
  assert.ok(sim.restoreState(sim.serializeState()));
  tick(80);
  assert.equal(sim.campaignRuntime!.getFlag('cargo:unit'), blue.id);
  assert.equal(sim.campaignRuntime!.getFlag('glassbone.m1.packet_carrier_color'), 'blue');
  send(sim.unitById.get(blue.id)!, 'D1');
  until(() => sim.campaignRuntime!.getState().outcome === 'victory');
});
