import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { findFreePlacementSpot } from './modeBatchHelpers.js';
import { runPilot } from '../tools/campaign/runPilot.js';
import { SIM_DT } from '../src/game/config.js';
import { Simulation } from '../src/game/simulation.js';
import type { SurveyGridCoord } from '../src/game/campaign/types.js';
import { getCampaignMission } from '../src/game/campaign/catalog.js';
import {
  attachCampaignChapterRoster,
  createCampaignChapterRosterFromPlans,
} from '../src/game/campaign/chapterRoster.js';
import { loadAuthoredCampaignMissionMap } from '../src/game/campaign/content/index.js';
import { buildLiveCampaignScenarioDef, collectCampaignWorldMarkers } from '../src/game/campaign/runtime/index.js';

const freight = 'ironbloom-04:capture-freight-offices';
const mill = 'ironbloom-05:capture-power-house';

function shift(
  id: 'ironbloom-03' | 'ironbloom-04' | 'ironbloom-05' | 'ironbloom-07' | 'ironbloom-08' | 'ironbloom-09'
) {
  const mission = getCampaignMission(id)!;
  const seed = 40000 + mission.index * 100;
  const map = loadAuthoredCampaignMissionMap(id, { seed });
  const sim = new Simulation(map as unknown as Simulation['map'], {
    seed,
    playerFaction: 'ironbloom',
    aiFaction: 'aurelia',
    localTeam: 0,
    enableAI: false,
    campaignScenario: buildLiveCampaignScenarioDef(mission, map),
  });
  attachCampaignChapterRoster(
    sim,
    createCampaignChapterRosterFromPlans('ironbloom', mission.index, mission.chapterPlans)
  );
  const tick = () => sim.step(SIM_DT);
  const until = (condition: () => boolean, label: string, ticks = 2000) => {
    for (let i = 0; i < ticks && !sim.gameOver && !condition(); i++) tick();
    assert.ok(condition(), label);
  };
  const team = (type: string) => sim.units.filter((u) => u.team === 0 && u.hp > 0 && u.type === type);
  const send = (type: string, at: SurveyGridCoord, attackMove = false, squad = team(type)) => {
    assert.ok(squad.length, type);
    const { x, z } = map.campaign.cells[at].worldCenter;
    sim.issueMove(
      squad.map((u) => u.id),
      x,
      z,
      { attackMove }
    );
    until(() => squad.some((u) => u.hp > 0 && Math.hypot(u.x - x, u.z - z) < 8), type + ' at ' + at);
  };
  const engine = () => sim.campaignRuntime!;
  const status = (key: string) => engine().getState().objectives[key].status;
  tick();
  const pilot = (key: string) => {
    const def = engine().definition.objectives.find((o) => o.id === key)!;
    assert.ok(runPilot({ sim, map, def, build: () => false }));
    until(() => status(key) === 'completed', key);
  };
  return { sim, engine, map, tick, until, team, send, status, pilot };
}

test('Bast’s optional office attracts a real collection car and its loss leaves the mold route open', () => {
  const { sim, engine, until, tick, pilot, send, status } = shift('ironbloom-03');
  const id = 'ironbloom-03:preserve-weigh-office';
  assert.equal(engine().definition.objectives.find((d) => d.id === id)?.priority, 'optional');
  const office = Number(engine().getFlag('ib03:office'));
  assert.equal(sim.buildingById.get(office)?.team, 0);
  send('scout', 'C3');
  until(() => !!engine().getFlag('ib03:collection'), 'A collection car leaves the cutting sheds');
  assert.ok(sim.units.some((u) => u.team === 1 && u.attackTargetId === office));
  const incoming = sim.serializeState();
  pilot(id);
  assert.equal(engine().getFlag('ironbloom.ledger_source'), 'bast_ledger');
  assert.ok(sim.restoreState(incoming));
  sim.buildingById.get(office)!.hp = 0;
  tick();
  assert.equal(engine().getFlag('ironbloom.ledger_source'), 'tack_pay_slip');
  assert.equal(status(id), 'failed');
  assert.equal(engine().outcome, 'running');
});

test('The Nomad crew holds the half-mold until the armed escort clears the shed', () => {
  const { sim, engine, map, pilot, until, send, status } = shift('ironbloom-03');
  const id = 'ironbloom-03:recover-half-mold';
  const yard = sim.buildings.find((b) => b.type === 'yard' && b.team === 0)!;
  for (const type of ['extractor', 'factory']) {
    const pad = findFreePlacementSpot(sim, 0, type, map.campaign.cells.B1.center, 14);
    assert.ok(pad);
    const site = sim.placeBuilding(0, type, pad.tx, pad.tz)!;
    until(() => (site.buildProgress ?? 1) >= 1, type);
    if (type === 'extractor') send('scout', 'C2');
  }
  assert.ok(sim.upgradeYard(0, yard.id));
  until(() => yard.yardTier === 2, 'Union Hall');
  assert.ok(sim.queueResearch(0, 'upg_wall_t2'));
  until(() => status(id) === 'active', 'Research complete');
  send('scout', 'D4');
  assert.ok(!engine().getFlag('cargo:unit'), 'A drive through a contested shed cannot collect the mold');
  pilot(id);
  assert.equal(engine().getFlag('cargo:unit'), 0);
});

test('Picket needs a powered radar, the right desk and a matching picket. A single Spider can start at Bond.', () => {
  const { sim, engine, map, tick, until, send, status, team } = shift('ironbloom-04');
  const pad = findFreePlacementSpot(sim, 0, 'radar', map.campaign.cells.C5.center, 8);
  assert.ok(pad);
  const radar = sim.placeBuilding(0, 'radar', pad.tx, pad.tz);
  assert.ok(radar);
  until(() => (radar.buildProgress ?? 1) >= 1, 'Radar completed');
  tick();
  assert.equal(status('ironbloom-04:scan-escort'), 'active', 'The radar has not scanned a platform');
  const west = map.campaign.cells.B3.worldCenter;
  assert.ok(sim.castPower(0, 'recon_sweep', west.x, west.z));
  until(() => status(freight) === 'active', 'West scanned');
  send('scout', 'E3');
  send('tank', 'D3', true);
  const bond = 'obj:' + freight + ':coord:E3';
  assert.ok(!engine().getFlag(bond), 'A Cybertruck cannot weld the motor');
  assert.match(String(engine().getFlag('stage:' + freight)), /Train an Arc-Welder/);
  assert.ok(sim.queueProduction(0, 'droid', 'engineer'));
  until(() => team('engineer').length === 1, 'Spider trained');
  sim.toggleBuildingPower(0, radar.id);
  send('engineer', 'E3');
  assert.ok(!engine().getFlag(bond), 'Switching equipment is offline');
  sim.toggleBuildingPower(0, radar.id);
  tick();
  assert.equal(engine().getFlag(bond), true);
  assert.equal(engine().getFlag('stage:' + freight + ':count'), '1 / 2 offices');
  const marks = collectCampaignWorldMarkers(engine(), map).filter((m) => m.id.startsWith('stage:' + freight));
  assert.deepEqual(marks.map((m) => m.coord).sort(), ['B2', 'B3']);
  const snapshot = sim.serializeState();
  assert.ok(sim.restoreState(snapshot));
  send('engineer', 'B2');
  assert.equal(engine().getFlag(bond), true);
  assert.equal(status(freight), 'active', 'The Bond picket cannot cover West');
  send('tank', 'B3', true);
  until(() => status(freight) === 'completed', 'Both motors repaired');
  assert.equal(status('ironbloom-04:hold-full-circuit'), 'active');
  assert.equal(team('engineer').length, 1);
});

test('The Ringline counts the actual rear car at Bond and West, even across a checkpoint', () => {
  const { sim, engine, map, until, tick, pilot, status } = shift('ironbloom-04');
  const lap = 'ironbloom-04:hold-full-circuit';
  const site = findFreePlacementSpot(sim, 0, 'radar', map.campaign.cells.C5.center, 8)!;
  const radar = sim.placeBuilding(0, 'radar', site.tx, site.tz)!;
  until(() => (radar.buildProgress ?? 1) >= 1, 'Radar online');
  pilot('ironbloom-04:scan-escort');
  pilot(freight);
  const reached = (c: SurveyGridCoord) => !!engine().getFlag('obj:' + lap + ':coord:' + c);
  until(() => reached('D3'), 'Rear car arrived at Bond');
  assert.ok(!reached('B3'));
  assert.equal(status(lap), 'active');
  const atBond = sim.serializeState();
  sim.worldMechanics!.damageTrain(10000);
  tick();
  assert.equal(engine().getFlag('rail:lost'), true);
  assert.equal(engine().outcome, 'defeat');
  assert.ok(sim.restoreState(atBond));
  assert.ok(reached('D3'));
  pilot(lap);
  assert.ok(reached('B3'));
  assert.equal(sim.worldMechanics!.maglev!.train!.dockedStationId, 'B3');
  assert.ok(engine().getState().counters['hold_ms:' + lap] >= 36000);
});

test('The rolling mill requires capture, grid power and a defended approach, even after a reload', () => {
  const { sim, engine, tick, until, team, send, status } = shift('ironbloom-05');
  const id = Number(engine().getFlag('ib05:plant'));
  const plant = sim.buildingById.get(id)!;
  const initial = sim.teams[0].powerProduced;
  send('engineer', 'D1');
  assert.equal(plant.team, 1);
  assert.equal(status(mill), 'active', 'Proximity is not ownership');
  assert.ok(sim.issueEngineerAction(team('engineer')[0].id, id));
  until(() => plant.team === 0, 'Power house captured');
  assert.ok(sim.teams[0].powerProduced > initial);
  assert.equal(status(mill), 'active', 'The mill still needs a safe landing');
  assert.equal(team('engineer').length, 0, 'Standard capture consumed the Spider');
  const captured = sim.serializeState();
  send('scout', 'D4');
  assert.equal(status(mill), 'active', 'Vehicle cannot hold the employee stair');
  sim.toggleBuildingPower(0, id);
  send('droid', 'D4');
  assert.equal(status(mill), 'active', 'Turbine is switched off');
  sim.toggleBuildingPower(0, id);
  tick();
  assert.equal(status(mill), 'completed');
  assert.equal(engine().getFlag('ironbloom.m05_approach_route'), 'employee_orange_stair');
  assert.ok(sim.restoreState(captured));
  assert.equal(sim.buildingById.get(id)?.team, 0);
  send('scout', 'C1');
  assert.equal(status(mill), 'completed');
  assert.equal(engine().getFlag('ironbloom.m05_approach_route'), 'upper_high_road_ramp');
  assert.equal(status('ironbloom-05:escort-mill-workers'), 'active');
});

test('A ruined power house stays ruined. A Spider and a second crew can reconnect the loan lab.', () => {
  const { sim, engine, tick, until, team, send, status } = shift('ironbloom-05');
  const id = Number(engine().getFlag('ib05:plant'));
  const plant = sim.buildingById.get(id)!;
  send('engineer', 'D1');
  sim.issueAttack(
    team('droid').map((u) => u.id),
    id
  );
  until(() => plant.hp <= 0, 'Plant destroyed', 4800);
  tick();
  assert.equal(status(mill), 'active');
  assert.equal(engine().getFlag('stage:' + mill + ':count'), 'Emergency feed');
  const wreck = sim.serializeState();
  assert.ok(sim.restoreState(wreck));
  tick();
  assert.equal(engine().getFlag('ib05:plant'), id);
  assert.ok(!sim.buildings.some((b) => b.id === id && b.hp > 0));
  send('scout', 'E4');
  assert.equal(status(mill), 'completed');
  assert.equal(engine().getFlag('ib05:emergency_feed'), true);
  const lab = sim.buildingById.get(Number(engine().getFlag('ib05:loan')));
  assert.equal(lab?.type, 'tech');
  assert.equal(lab?.team, 0);
  assert.ok(sim.executeNetCommand(0, 'chooseDoctrine', { doctrineId: 'ironbloom_bastion' }));
});

test('A doctrine and the worker from the dormitory are both needed on the mill floor', () => {
  const { sim, engine, map, until, pilot, send, status, team, tick } = shift('ironbloom-05');
  const order = 'ironbloom-05:escort-mill-workers';
  pilot(mill);
  send('droid', 'A2');
  assert.ok(!engine().getFlag('cargo:unit'));
  const pad = findFreePlacementSpot(sim, 0, 'tech', map.campaign.cells.A3.center, 14);
  assert.ok(pad);
  const lab = sim.placeBuilding(0, 'tech', pad.tx, pad.tz)!;
  until(() => (lab.buildProgress ?? 1) >= 1, 'Lab online');
  assert.ok(!engine().getFlag('cargo:unit'), 'Building the lab is not the doctrine decision');
  assert.ok(sim.executeNetCommand(0, 'chooseDoctrine', { doctrineId: 'ironbloom_armored_spearhead' }));
  tick();
  const carrier = Number(engine().getFlag('cargo:unit'));
  assert.ok(team('droid').some((u) => u.id === carrier));
  const others = [...team('scout'), ...team('droid').filter((u) => u.id !== carrier)];
  send('escort', 'D3', true, others);
  assert.equal(status(order), 'active', 'A different escort cannot punch the worker’s time card');
  const plant = Number(engine().getFlag('ib05:plant'));
  sim.toggleBuildingPower(0, plant);
  send(
    'droid',
    'D3',
    false,
    team('droid').filter((u) => u.id === carrier)
  );
  assert.equal(status(order), 'active', 'Rollers need the captured plant working');
  sim.toggleBuildingPower(0, plant);
  until(() => status(order) === 'completed', 'Worker punched in');
  assert.equal(engine().getFlag('cargo:unit'), 0);
});

test('The session lamps need a connected line. Hands needs its own delegation before a guard can count.', () => {
  const { sim, engine, map, pilot, until, tick, send, status } = shift('ironbloom-07');
  const lamps = 'ironbloom-07:power-halls',
    count = 'ironbloom-07:hold-quorum';
  for (let n = 0; n < 2; n++) {
    const pad = findFreePlacementSpot(sim, 0, 'relay_pylon', map.campaign.cells.C5.center, 8);
    assert.ok(pad);
    const pole = sim.placeBuilding(0, 'relay_pylon', pad.tx, pad.tz)!;
    until(() => (pole.buildProgress ?? 1) >= 1, 'Stanchion online');
  }
  tick();
  assert.equal(status(lamps), 'active', 'Two stanchions beside the Yard cannot feed Pole Avenue');
  pilot(lamps);
  const links = sim.buildings.filter((b) => b.type === 'relay_pylon').sort((a, b) => a.tz - b.tz);
  sim.toggleBuildingPower(0, links[1].id);
  tick();
  assert.match(String(engine().getFlag('stage:' + count)), /Stanchions/);
  sim.toggleBuildingPower(0, links[1].id);
  send('scout', 'B3');
  assert.ok(!engine().getFlag('guard:B3'));
  send('scout', 'A3');
  const saved = sim.serializeState();
  const driver = engine().getFlag('ib07:escort:B3');
  assert.ok(driver);
  sim.unitById.get(Number(driver))!.hp = 0;
  tick();
  assert.equal(engine().getFlag('ib07:escort:B3'), 0);
  assert.equal(engine().getFlag('campaign:named_unit:' + driver), '');
  send('droid', 'A3');
  assert.ok(engine().getFlag('ib07:escort:B3'), 'The delegation can board a replacement');
  assert.ok(sim.restoreState(saved));
  assert.equal(engine().getFlag('ib07:escort:B3'), driver);
  send('droid', 'B3');
  assert.ok(!engine().getFlag('guard:B3'), 'Other units left the delegates behind');
  send('scout', 'B3');
  until(() => !!engine().getFlag('guard:B3'), 'Hands seated');
  assert.equal(engine().getState().counters['hold_ms:' + count] ?? 0, 0, 'Two more halls needed');
});

test('The third rod needs an uninterrupted cut. A Spider can save Venn before the final stroke.', () => {
  const { sim, engine, tick, team, pilot, send, until, status } = shift('ironbloom-08');
  const third = 'ironbloom-08:shear-third-rod';
  assert.equal(team('scout').filter((u) => engine().getFlag('ib08:cutter:' + u.id)).length, 3);
  pilot('ironbloom-08:shear-first-two-rods');
  send('tank', 'E2', true);
  assert.ok(!engine().getFlag('ib08:secured'), 'Tanks cannot secure Venn’s cab');
  send('tank', 'E3');
  for (let i = 0; i < 250; i++) tick();
  assert.equal(status(third), 'active');
  const choice = sim.serializeState();
  const cart = team('scout')[0];
  send('cutter', 'E3', false, [cart]);
  const progress = () => engine().getState().counters['ib08:cut:E3'] ?? 0;
  until(() => progress() >= 6000, 'Cut halfway');
  const partial = sim.serializeState();
  send('cutter', 'D3', false, [cart]);
  assert.equal(progress(), 0, 'Driving away loses the cut');
  assert.ok(sim.restoreState(partial));
  assert.equal(progress(), 6000);
  until(() => status(third) === 'completed', 'Finish cutting', 121);
  assert.equal(engine().getFlag('ironbloom.venn_alive'), false);
  assert.ok(sim.restoreState(choice));
  send('engineer', 'E2');
  until(() => !!engine().getFlag('ib08:secured'), 'Venn safe');
  assert.equal(status(third), 'active', 'The cab alone does not cut the last rod');
  send('cutter', 'E3', false, [team('scout')[0]]);
  until(() => status(third) === 'completed', 'Cut after rescue');
  assert.equal(engine().getFlag('ironbloom.venn_alive'), true);
});

test('New Cybertrucks do not replace lost cutters', () => {
  const { sim, engine, tick, team, until } = shift('ironbloom-08');
  assert.ok(sim.queueProduction(0, 'vehicle', 'scout'));
  until(() => team('scout').length === 4, 'A standard Cybertruck left the factory');
  for (const cart of team('scout')) if (engine().getFlag('ib08:cutter:' + cart.id)) cart.hp = 0;
  tick();
  assert.equal(team('scout').length, 1);
  assert.equal(engine().getFlag('ib08:cutters_lost'), true);
  assert.equal(engine().outcome, 'defeat');
});

test('The Bell needs a Striker and both hinge pedals still occupied when the bearer returns', () => {
  const { sim, engine, tick, team, send, until, status, pilot, map } = shift('ironbloom-09');
  const gate = 'ironbloom-09:take-bell-and-drop-leaf';
  const party = team('droid');
  send('left hinge', 'B2', true, party.slice(0, 4));
  send('right hinge', 'D2', true, party.slice(4));
  until(() => status(gate) === 'active', 'Hinges held');
  send('engineer', 'E5');
  assert.ok(!engine().getFlag('cargo:unit'));
  send('droid', 'E5');
  until(() => !!engine().getFlag('cargo:unit'), 'Bell aboard');
  const carrier = engine().getFlag('cargo:unit');
  const bearer = team('droid').find((u) => u.id === carrier)!;
  const saved = sim.serializeState();
  assert.ok(sim.restoreState(saved));
  send(
    'bearer',
    'C2',
    false,
    team('droid').filter((u) => u.id === bearer.id)
  );
  const escorts = team('droid').filter((u) => u.id !== carrier);
  send('left hinge', 'B2', true, escorts.slice(0, 2));
  tick();
  assert.equal(status(gate), 'active', 'One foot cannot lower the leaf');
  send('right hinge', 'D2', true, escorts.slice(2));
  until(() => status(gate) === 'completed', 'Both pedals pressed');
  assert.equal(engine().getFlag('cargo:unit'), carrier);
  const road = map.campaign.cells.D1.worldCenter;
  assert.ok(sim.units.some((u) => u.team === 1 && Math.hypot(u.x - road.x, u.z - road.z) < 5));
  pilot('ironbloom-09:escort-striker-yard');
  assert.equal(engine().outcome, 'victory');
});
