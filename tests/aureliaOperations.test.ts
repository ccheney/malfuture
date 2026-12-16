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

function expedition(chapter: 3 | 4 | 6 | 8 | 9, seed?: number) {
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
  return { sim, map, state, goal, wait, ids, move, signed, build };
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
  assert.equal(state().flags['deed:held'], true);
  assert.equal(state().flags['deed:stop'], 'E4');
  assert.equal(state().objectives[goal.id].status, 'active');
  const clock = state().counters['deed:route_ms'];
  const snapshot = sim.serializeState();
  assert.ok(sim.restoreState(snapshot));
  sim.step(SIM_DT);
  assert.equal(state().counters['deed:route_ms'], clock);
  move(ids('engineer')[0], 'E4');
  wait(() => state().outcome === 'victory');
  assert.equal(state().flags['aurelia.m4_deed_stop_boarded'], 4);
});

test('An unescorted Auditor can board with a live scan at the moving printer', () => {
  const { sim, map, ids, state, build, wait, move } = expedition(4);
  build('radar');
  assert.ok(sim.queueProduction(0, 'droid', 'engineer'));
  wait(() => ids('engineer').length === 1);
  move(ids('engineer')[0], 'C3');
  wait(() => state().flags['deed:stop'] === 'C3');
  assert.equal(state().outcome, 'running');
  const p = map.campaign.cells.C3.worldCenter;
  assert.ok(sim.castPower(0, 'recon_sweep', p.x, p.z));
  wait(() => state().outcome === 'victory', 5);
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
    assert.equal(sim.unitById.get(id)?.type, 'engineer');
  }
  assert.equal(state().objectives[goal.id].status, 'completed');
  assert.equal(state().flags['aurelia.m8_grounded_stair_fallback_used'], undefined);
});

test('A ground Auditor needs a staffed lift. Record can sign before Fleet, and both are needed for the watch.', () => {
  const { ids, state, goal, move, signed, wait } = expedition(8);
  const [east, north] = ids('engineer');
  move(east, 'E3');
  assert.equal(signed('E3'), false);
  move(ids('scout')[0], 'D4');
  assert.equal(signed('E3'), true);
  assert.equal(signed('C1'), false);
  assert.equal(state().flags['aurelia.m8_capture_order'], 'record_then_fleet');
  move(north, 'C1');
  wait(() => state().objectives[goal.id].status === 'completed');
  assert.equal(state().objectives['aurelia-08:protect-cradles'].status, 'active');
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
