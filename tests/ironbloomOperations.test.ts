import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { findFreePlacementSpot } from './modeBatchHelpers.js';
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

function shift(id: 'ironbloom-04' | 'ironbloom-05') {
  const mission = getCampaignMission(id)!;
  const seed = id === 'ironbloom-04' ? 260711 : 90226;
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
  const send = (type: string, at: SurveyGridCoord, attackMove = false) => {
    const squad = team(type);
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
  return { sim, engine, map, tick, until, team, send, status };
}

test('Picket needs a powered radar, the right desk and a matching picket. A single Spider can start at Bond.', () => {
  const { sim, engine, map, tick, until, send, status, team } = shift('ironbloom-04');
  const pad = findFreePlacementSpot(sim, 0, 'radar', map.campaign.cells.C5.center, 8);
  assert.ok(pad);
  const radar = sim.placeBuilding(0, 'radar', pad.tx, pad.tz);
  assert.ok(radar);
  until(() => status(freight) === 'active', 'Radar completed');
  send('scout', 'E3');
  send('tank', 'D3');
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
});
