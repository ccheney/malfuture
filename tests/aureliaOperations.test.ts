import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { CAMPAIGN_CATALOG } from '../src/game/campaign/catalog.js';
import {
  attachCampaignChapterRoster,
  createCampaignChapterRosterFromPlans,
} from '../src/game/campaign/chapterRoster.js';
import { loadAuthoredCampaignMissionMap } from '../src/game/campaign/content/index.js';
import { buildLiveCampaignScenarioDef, collectCampaignWorldMarkers } from '../src/game/campaign/runtime/index.js';
import type { SurveyGridCoord } from '../src/game/campaign/types.js';
import { SIM_DT } from '../src/game/config.js';
import { Simulation } from '../src/game/simulation.js';
import type { Field } from '../src/game/sim/operations/types.js';
import { runOperation } from '../src/game/sim/operations/director.js';
import { aureliaGoals } from '../src/game/sim/operations/aurelia.js';
import { findFreePlacementSpot } from './modeBatchHelpers.js';
import { runPilot } from '../tools/campaign/runPilot.js';

function expedition(chapter: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9, seed?: number) {
  const spec = CAMPAIGN_CATALOG.commands.aurelia.missions[chapter - 1];
  const map = loadAuthoredCampaignMissionMap(spec.id, { seed });
  const campaignScenario = buildLiveCampaignScenarioDef(spec, map);
  const sim = new Simulation(map as unknown as Simulation['map'], {
    campaignScenario,
    playerFaction: 'aurelia',
    localTeam: 0,
    aiFaction: 'rustborn',
    seed: map.seed,
    enableAI: false,
  }) as Field;
  const policy = createCampaignChapterRosterFromPlans(spec.commandId, spec.index, spec.chapterPlans);
  attachCampaignChapterRoster(sim, policy);
  sim.step(SIM_DT);
  const goal = campaignScenario.objectives.find((o) => aureliaGoals[o.id])!;
  const state = () => sim.campaignRuntime!.getState();
  const signed = (at: SurveyGridCoord) => Boolean(state().flags['obj:' + goal.id + ':coord:' + at]);
  const wait = (until: () => boolean, ticks = 2300) => {
    let left = ticks;
    while (!until() && !sim.gameOver && left-- > 0) sim.step(SIM_DT);
    assert.ok(until(), spec.id + ' at ' + sim.time.toFixed(1) + 's · ' + state().flags['stage:' + goal.id]);
  };
  const ids = (type: string) =>
    sim.units.filter((u) => u.team === 0 && u.type === type && u.hp > 0 && !u.dead).map((u) => u.id);
  const move = (id: number, coord: SurveyGridCoord) => {
    const target = map.campaign.cells[coord].worldCenter;
    sim.issueMove(id, target.x, target.z);
    wait(() => {
      const unit = sim.unitById.get(id);
      return !!unit && Math.hypot(unit.x - target.x, unit.z - target.z) <= 10.5;
    });
  };
  function build(type: string) {
    const site = findFreePlacementSpot(sim, 0, type);
    assert.ok(site);
    const structure = sim.placeBuilding(0, type, site.tx, site.tz);
    assert.ok(structure);
    wait(() => structure.buildProgress >= 1);
    return structure;
  }
  const pilot = (id = goal.id) => {
    const def = campaignScenario.objectives.find((o) => o.id === id)!;
    assert.ok(runPilot({ sim, map, def, build: () => false }));
  };
  return { sim, map, state, goal, wait, ids, move, signed, build, pilot };
}

test('Reserve liners count once and change the price. Sending the convoy instead costs the final garden.', () => {
  const { sim, goal, ids, move, state } = expedition(3);
  // Exercise the reserve contract independently of the preceding workshop
  // research. All supply and movement here come from the actual starting yard.
  const step = () => runOperation(aureliaGoals[goal.id], sim, goal, state(), SIM_DT, () => false);
  const [first, second, third] = ids('droid');
  const [car] = ids('scout');
  move(first, 'C1');
  assert.equal(step(), false);
  move(car, 'A2');
  assert.equal(step(), false);
  assert.equal(step(), false);
  assert.equal(state().counters['reserve:cells'], 2);
  const before = sim.serializeState();
  move(second, 'C1');
  const bank = sim.teams[0].credits;
  assert.equal(step(), true);
  assert.equal(sim.teams[0].credits, bank - 480);
  assert.equal(state().flags['aurelia.m3_last_garden_standing'], true);
  assert.ok(sim.restoreState(before));
  move(second, 'C3');
  assert.equal(step(), false);
  move(third, 'C3');
  const saved = sim.teams[0].credits;
  assert.equal(step(), false);
  assert.equal(state().flags['reserve:released'], true);
  assert.equal(sim.units.filter((u) => u.team === 1).length, 2);
  for (let i = 0; i < 298; i++) assert.equal(step(), false);
  assert.equal(step(), true);
  assert.equal(sim.teams[0].credits, saved);
  assert.equal(state().flags['aurelia.m3_last_garden_standing'], false);
});

test('High water mark requires a live interception and an Auditor, with a dry diversion at the free span', () => {
  const { sim, build, ids, move, state, wait, goal } = expedition(4);
  build('radar');
  assert.ok(sim.queueProduction(0, 'droid', 'engineer'));
  wait(() => ids('engineer').length === 1);
  const [first, second] = ids('scout');
  move(first, 'C4');
  assert.notEqual(state().flags['deed:held'], true);
  move(second, 'C4');
  assert.notEqual(state().flags['deed:held'], true);
  move(ids('engineer')[0], 'D2');
  assert.equal(state().flags['deed:held'], true);
  assert.equal(state().flags['deed:stop'], 'E4');
  assert.equal(state().objectives[goal.id].status, 'active');
  const clock = state().counters['deed:route_ms'];
  const snapshot = sim.serializeState();
  assert.ok(sim.restoreState(snapshot));
  sim.step(SIM_DT);
  assert.equal(state().counters['deed:route_ms'], clock);
  move(ids('engineer')[0], 'E4');
  assert.equal(state().flags['deed:printing'], 'E4');
  const vault = sim.buildingById.get(Number(state().flags['deed:press']));
  assert.equal(vault?.team, 0);
  const print = sim.serializeState();
  assert.ok(sim.sellBuilding(0, vault!.id));
  wait(() => state().outcome === 'defeat', 10);
  assert.ok(sim.restoreState(print));
  assert.equal(state().outcome, 'running');
  const booth = sim.map.campaign.cells.E4.worldCenter;
  sim.issueMove([...ids('scout'), ...ids('droid')], booth.x, booth.z);
  wait(() => state().outcome === 'victory', 2800);
  assert.equal(state().counters['deed:print'], 90000);
  assert.equal(state().flags['aurelia.m4_deed_stop_boarded'], 4);
});

test('An unescorted Auditor can board with a live scan at the moving printer', () => {
  const { sim, map, ids, state, build, wait, move } = expedition(4);
  build('radar');
  assert.ok(sim.queueProduction(0, 'droid', 'engineer'));
  wait(() => ids('engineer').length === 1);
  move(ids('engineer')[0], 'D2');
  assert.ok(sim.queueProduction(0, 'droid', 'engineer'));
  wait(() => ids('engineer').length === 2);
  move(ids('engineer')[1], 'C3');
  wait(() => state().flags['deed:stop'] === 'C3');
  assert.equal(state().outcome, 'running');
  const p = map.campaign.cells.C3.worldCenter;
  assert.ok(sim.castPower(0, 'recon_sweep', p.x, p.z));
  wait(() => state().flags['deed:printing'] === 'C3', 5);
  assert.equal(state().outcome, 'running');
  assert.equal(state().flags['aurelia.m4_deed_office_printed'], undefined);
  assert.equal(state().flags['aurelia.m4_deed_stop_boarded'], 2);
});

test('Mesa exposures follow a real flight across a save. A parked Coupe cannot verify a boundary on foot.', () => {
  const { sim, ids, state, move, wait, build, signed } = expedition(6);
  const pad = build('launchpad');
  move(ids('scout')[0], 'C3');
  assert.equal(signed('C3'), false);
  assert.ok(sim.launchpadAction(0, pad.id, 'build_rocket'));
  wait(() => pad.rocketStage === 'rocket_ready');
  assert.ok(sim.launchpadAction(0, pad.id, 'build_sat'));
  wait(() => pad.rocketStage === 'ready_to_launch');
  assert.ok(sim.launchpadAction(0, pad.id, 'launch'));
  wait(() => signed('C3'));
  assert.equal(state().flags['survey:objection'], true);
  assert.equal(state().flags['survey:launch'], true);
  assert.equal(signed('C1'), false);
  assert.equal(signed('A3'), false);
  const midflight = sim.serializeState();
  assert.ok(sim.restoreState(midflight));
  wait(() => signed('C1'));
  assert.equal(signed('A3'), false);
  wait(() => signed('A3'));
  assert.equal(state().flags['aurelia.m6_starshield_recovered'], true);
  assert.equal(state().outcome, 'running');
  assert.ok(sim.queueProduction(0, 'droid', 'droid'));
  wait(() => ids('droid').length > 0);
  move(ids('droid')[0], 'C3');
  wait(() => state().outcome === 'victory');
});

test('A Halo Barge clears both passengers for the offices through the opening windstorm', () => {
  const { sim, map, ids, state, goal } = expedition(8, 564419);
  const passengers = ids('engineer');
  assert.equal(passengers.length, 2);
  assert.ok(runPilot({ sim, map, def: goal, build: () => false }));
  for (const id of passengers) {
    assert.equal(state().flags['flight:' + id], true);
    assert.ok(!sim.unitById.get(id)?.hp);
  }
  assert.equal(state().objectives[goal.id].status, 'completed');
  assert.equal(state().flags['aurelia.m8_grounded_stair_fallback_used'], undefined);
  for (const c of ['C1', 'E3']) {
    const office = sim.buildingById.get(Number(state().flags['office:' + c]));
    assert.equal(office?.type, 'radar');
    assert.equal(office?.team, 0);
  }
});

test('A ground Auditor needs a staffed lift. Record can sign before Fleet, and both are needed for the watch.', () => {
  const { sim, ids, state, goal, move, signed, wait } = expedition(8);
  const [east, north] = ids('engineer');
  move(east, 'E3');
  assert.equal(signed('E3'), false);
  move(ids('scout')[0], 'D4');
  assert.equal(signed('E3'), false);
  assert.ok(sim.issueEngineerAction(east, Number(state().flags['office:E3'])));
  wait(() => signed('E3'));
  assert.equal(signed('C1'), false);
  assert.equal(state().flags['aurelia.m8_capture_order'], 'record_then_fleet');
  move(north, 'C1');
  assert.equal(signed('C1'), false);
  assert.ok(sim.issueEngineerAction(north, Number(state().flags['office:C1'])));
  wait(() => state().objectives[goal.id].status === 'completed');
  assert.equal(state().objectives['aurelia-08:protect-cradles'].status, 'active');
  assert.ok(sim.queueProduction(0, 'droid', 'engineer'));
  assert.ok(sim.queueProduction(0, 'droid', 'droid'));
  wait(() => ids('engineer').length === 1 && ids('droid').length === 1);
  const clerk = ids('engineer')[0];
  move(ids('droid')[0], 'E2');
  move(clerk, 'C4');
  assert.equal(state().counters['hold_ms:aurelia-08:protect-cradles'], undefined);
  move(clerk, 'C2');
  move(clerk, 'C4');
  assert.equal(state().counters['hold_ms:aurelia-08:protect-cradles'], undefined);
  move(ids('scout')[0], 'C4');
  move(clerk, 'E5');
  wait(() => !!state().counters['hold_ms:aurelia-08:protect-cradles']);
});

test('The projector spends half a shield once. June restores the escort, but a vacant light still needs a guard.', () => {
  const { sim, map, ids, state, goal, move, signed, wait } = expedition(9);
  const june = sim.legends.get(0)!;
  const [one, two] = ids('skimmer');
  move(one, 'B3');
  move(june.id, 'B3');
  assert.equal(signed('B3'), false);
  const escort = sim.unitById.get(one)!;
  assert.ok(sim.legends.act(0, { action: 2 }));
  sim.step(SIM_DT);
  assert.equal(signed('B3'), true);
  assert.equal(escort.shieldHp, escort.maxShieldHp! / 2);
  wait(() => !june.photo, 150);
  assert.equal(escort.shieldHp, escort.maxShieldHp);
  move(one, 'A4');
  move(june.id, 'A4');
  assert.ok(sim.queueProduction(0, 'droid', 'engineer'));
  wait(() => ids('engineer').length === 1);
  move(ids('engineer')[0], 'A4');
  assert.equal(signed('A4'), true);
  assert.equal(state().objectives[goal.id].status, 'active');
  const marks = collectCampaignWorldMarkers(sim.campaignRuntime!, map).filter((m) =>
    m.id.startsWith('stage:' + goal.id)
  );
  assert.deepEqual(
    marks.map((m) => m.coord),
    ['B3']
  );
  move(two, 'B3');
  wait(() => state().objectives[goal.id].status === 'completed');
  assert.equal(state().objectives['aurelia-09:take-core-from-truck'].status, 'active');
});

test('The pier bell diverts the salvage Technicals before boarding or recalls them once underway', () => {
  const { sim, ids, move, state } = expedition(1);
  const [a, b] = ids('scout');
  const coast = sim.serializeState();
  move(a, 'C4');
  assert.equal(sim.units.filter((u) => u.team === 1 && u.type === 'scout').length, 2);
  move(b, 'D3');
  assert.equal(state().flags['shore:bell'], true);
  assert.ok(sim.restoreState(coast));
  move(b, 'B4');
  move(b, 'C3');
  move(b, 'D3');
  move(a, 'C4');
  assert.equal(sim.units.filter((u) => u.team === 1).length, 0);
});

test('The borrowed cart cannot stand in for the new shift. A blackout interrupts both nursery circuits.', () => {
  const { sim, build, state, ids, wait, move, goal } = expedition(2);
  const power = build('power');
  build('refinery');
  build('droidbay');
  const [a, b] = ids('droid');
  move(a, 'B2');
  move(b, 'D2');
  const clock = 'hold_ms:' + goal.id;
  assert.equal(state().counters[clock], undefined);
  assert.equal(state().flags['stage:' + goal.id + ':count'], '0 / 2 Enforcers');
  for (let i = 0; i < 2; i++) {
    wait(() => sim.canQueueProduction(0, 'droid', 'droid'));
    assert.ok(sim.queueProduction(0, 'droid', 'droid'));
  }
  wait(() => !!state().counters[clock]);
  assert.ok(sim.toggleBuildingPower(0, power.id));
  const before = state().counters[clock];
  wait(() => state().counters['nursery:drain:B2'] >= 1000, 100);
  assert.equal(state().counters[clock], before);
  const cold = sim.serializeState();
  wait(() => state().outcome === 'defeat');
  assert.equal(state().flags['nursery:frozen'], true);
  assert.ok(sim.restoreState(cold));
  sim.toggleBuildingPower(0, power.id);
  wait(() => state().counters[clock] > before, 20);
});

test('Unlisted waits on the real train until an Auditor opens the hotel lift', () => {
  const { sim, ids, move, build, goal, state, wait } = expedition(5);
  build('tech');
  const [a, b, d] = ids('skimmer');
  move(a, 'B4');
  move(b, 'D4');
  const timer = 'hold_ms:' + goal.id;
  assert.equal(state().counters[timer], undefined);
  assert.ok(sim.strategy.chooseDoctrine?.(0, 'aurelia_precision_strike'));
  move(d, 'C2');
  move(d, 'D4');
  wait(() => state().counters['rail:cleared'] === 4, 5000);
  wait(() => state().flags['stage:' + goal.id + ':B4'] === 'Unlisted · lift closed', 1800);
  const before = sim.serializeState();
  for (let i = 0; i < 250; i++) sim.step(SIM_DT);
  assert.equal(state().outcome, 'running');
  assert.equal(state().counters[timer], 40000);
  assert.ok(sim.restoreState(before));
  move(ids('engineer')[0], 'E2');
  wait(() => state().outcome === 'victory');
  assert.equal(state().counters['rail:cleared'], 5);
  assert.equal(state().flags['aurelia.m5_unlisted_conversion'], 'hotel_service_freight_lift');
});

test('A Coupe cannot collect the Bell. A loaded Skimmer must catch the eleven-second roof after a missed surge.', () => {
  const { sim, ids, state, wait, pilot, move } = expedition(9);
  pilot();
  const car = ids('scout').find((id) => !sim.legends.special(id))!;
  move(car, 'E4');
  assert.ok(!state().flags['cargo:unit']);
  pilot('aurelia-09:take-core-from-truck');
  const bearer = Number(state().flags['cargo:unit']);
  assert.equal(sim.unitById.get(bearer)?.type, 'skimmer');
  move(bearer, 'B3');
  wait(() => state().counters['shore:pulse'] === 11000);
  const snapshot = sim.serializeState();
  wait(() => state().counters['shore:cooling'] === 25000, 225);
  move(bearer, 'A3');
  assert.equal(state().outcome, 'running');
  assert.ok(sim.restoreState(snapshot));
  wait(() => state().counters['shore:cooling'] === 25000, 225);
  wait(() => state().counters['shore:pulse'] === 11000, 501);
  move(bearer, 'A3');
  wait(() => state().outcome === 'victory');
  assert.equal(state().flags['aurelia.m9_missed_surge_recovered'], true);
  assert.equal(state().flags['aurelia.m9_bell_handed_to_ironbloom_0455'], true);
});

test('A courier must carry the vote roll from the dial. An unpowered Spire pauses the live vote.', () => {
  const { sim, ids, build, move, state, wait, goal } = expedition(7);
  const tower = build('wonder');
  const [clerk, spare] = ids('engineer');
  for (const at of ['A2', 'C4'] as const) {
    move(clerk, at);
    wait(() => !!state().flags['spire:shipment:' + at]);
    assert.ok(sim.strategy.advanceWonder?.(0, tower.id));
  }
  wait(() => state().objectives[goal.id].status === 'active');
  move(clerk, 'C3');
  move(spare, 'E3');
  assert.equal(state().flags['cargo:unit'], clerk);
  const [a, b] = ids('tank');
  move(a, 'B4');
  move(b, 'D4');
  move(ids('scout')[0], 'D2');
  const clock = 'hold_ms:' + goal.id;
  assert.ok(!state().counters[clock]);
  move(clerk, 'E3');
  wait(() => !!state().counters[clock]);
  assert.ok(!state().flags['cargo:unit']);
  assert.ok(sim.toggleBuildingPower(0, tower.id));
  const elapsed = state().counters[clock];
  for (let t = 0; t < 30; t++) sim.step(SIM_DT);
  assert.equal(state().counters[clock], elapsed);
  sim.toggleBuildingPower(0, tower.id);
  wait(() => state().counters[clock] > elapsed, 10);
});

test('A ruined Fleet office sends an Auditor to the flight school for its duplicate', () => {
  const { sim, ids, move, state, wait, signed } = expedition(8);
  const office = sim.buildingById.get(Number(state().flags['office:C1']))!;
  assert.ok(sim.queueProduction(0, 'vehicle', 'leviathan'));
  wait(() => ids('leviathan').length > 0);
  move(ids('leviathan')[0], 'C1');
  assert.ok(sim.getTeamFog(0).isWorldVisible?.(office.x, office.z));
  sim.issueAttack(ids('leviathan'), office.id);
  wait(() => office.hp <= 0, 4800);
  move(ids('scout')[0], 'D4');
  move(ids('engineer')[0], 'C1');
  assert.equal(signed('C1'), false);
  move(ids('engineer')[0], 'B1');
  assert.equal(signed('C1'), true);
});
