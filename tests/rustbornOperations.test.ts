import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { getCampaignMission } from '../src/game/campaign/catalog.js';
import { loadAuthoredCampaignMissionMap } from '../src/game/campaign/content/index.js';
import { buildLiveCampaignScenarioDef, collectCampaignWorldMarkers } from '../src/game/campaign/runtime/index.js';
import type { SurveyGridCoord } from '../src/game/campaign/types.js';
import { SIM_DT } from '../src/game/config.js';
import { Simulation } from '../src/game/simulation.js';

// Small field fixtures isolate each decision. The campaign pilots exercise
// actual paths, production, side jobs and the other objectives end to end.
function district(id: 'rustborn-01' | 'rustborn-03' | 'rustborn-04') {
  const map = loadAuthoredCampaignMissionMap(id);
  const sim = new Simulation(map as unknown as Simulation['map'], {
    seed: map.seed,
    playerFaction: 'rustborn',
    aiFaction: 'aurelia',
    enableAI: false,
    localTeam: 0,
    campaignScenario: buildLiveCampaignScenarioDef(getCampaignMission(id)!, map),
  });
  const tick = () => sim.step(SIM_DT);
  tick();
  const engine = () => sim.campaignRuntime!;
  const state = () => engine().getState();
  const unit = (type: string, team = 0) =>
    sim.units.find((u) => u.team === team && u.type === type && !u.dead && u.hp > 0)!;
  const at = (type: string, coord: SurveyGridCoord, team = 0) =>
    Object.assign(unit(type, team), map.campaign.cells[coord].worldCenter);
  const stageSites = () =>
    collectCampaignWorldMarkers(engine(), map)
      .filter((m) => m.id.startsWith('stage:'))
      .map((m) => m.coord);
  return { sim, map, engine, state, unit, at, stageSites, tick };
}

function repairedGarage() {
  const field = district('rustborn-01');
  field.at('towrig', 'D4');
  field.tick();
  field.at('towrig', 'A4');
  field.tick();
  assert.equal(field.engine().getFlag('garage:repaired'), true);
  return field;
}

test('The east bridge needs a diversion. The tram driver replaces a lost rubbing for the surviving rig', () => {
  const { engine, state, unit, at, tick, stageSites } = repairedGarage();
  at('scout', 'D2');
  tick();
  assert.equal(engine().getFlag('rb01:crossing'), undefined);
  at('towrig', 'B2');
  tick();
  assert.equal(engine().getFlag('rb01:crossing'), 'bridge');
  assert.equal(unit('droid', 1).state, 'ATTACK_MOVE');
  at('scout', 'D1');
  tick();
  assert.deepEqual(stageSites(), ['E1']);
  at('towrig', 'E1');
  tick();
  assert.equal(state().outcome, 'running');
  unit('scout').hp = 0;
  tick();
  assert.deepEqual(stageSites(), ['D1']);
  at('towrig', 'D1');
  tick();
  at('towrig', 'E1');
  tick();
  assert.equal(state().outcome, 'victory');
});

test('Sunday’s sandwich delivery opens the east bridge for a lone driver', () => {
  const { at, unit, state, tick } = repairedGarage();
  at('scout', 'D5');
  tick();
  at('scout', 'A4');
  tick();
  assert.equal(state().sideJobs['rustborn-01:side:bad-change'].status, 'completed');
  unit('towrig').hp = 0;
  at('scout', 'D2');
  tick();
  assert.equal(state().flags['rb01:crossing'], 'bridge');
  assert.ok(!state().flags['rb01:lure']);
});

test('A single surviving vehicle can take the ford and keep its rubbing through a save', () => {
  const { sim, state, unit, at, tick } = repairedGarage();
  unit('towrig').hp = 0;
  at('scout', 'D1');
  tick();
  at('scout', 'E1');
  tick();
  assert.equal(state().outcome, 'running');
  at('scout', 'A2');
  tick();
  at('scout', 'D1');
  tick();
  const save = sim.serializeState();
  assert.equal(sim.restoreState(save), true);
  assert.equal(state().flags['rb01:rubbing'], unit('scout').id);
  at('scout', 'E1');
  tick();
  assert.equal(state().outcome, 'victory');
});

function contract() {
  const field = district('rustborn-03');
  // Isolate the second order from the paid workshop research covered by the pilot.
  field.engine().setFlag('obj:rustborn-03:heat-kiln-stronghold:done', true);
  field.tick();
  field.tick();
  assert.equal(field.state().objectives['rustborn-03:make-contract-weight'].status, 'active');
  return field;
}

test('The scales only pay for delivered tags, once per lot, and exclude the union mold', () => {
  const { sim, state, at, unit, tick, stageSites } = contract();
  const technical = unit('scout');
  const label = 'campaign:named_unit:' + technical.id;
  const previous = state().flags[label];
  at('scout', 'D2');
  tick();
  assert.deepEqual(state().flags[label], previous);
  at('scout', 'D5');
  tick();
  assert.equal(state().flags[label], '3 T SALVAGE');
  assert.ok(!stageSites().includes('D5'));
  at('scout', 'D4');
  at('droid', 'C4');
  tick();
  assert.equal(state().counters['rb03:weighed'], undefined);
  assert.equal(state().flags[label], '3 T SALVAGE');
  const save = sim.serializeState();
  technical.hp = 0;
  tick();
  assert.ok(stageSites().includes('D5'));
  assert.equal(sim.restoreState(save), true);
  assert.equal(state().flags[label], '3 T SALVAGE');
  at('scout', 'C4');
  at('droid', 'C4', 1);
  tick();
  assert.equal(state().counters['rb03:weighed'], undefined);
  const before = sim.teams[0].alloy;
  at('droid', 'D1', 1);
  tick();
  assert.equal(state().counters['rb03:weighed'], 3);
  assert.equal(state().flags[label], previous);
  assert.ok(sim.teams[0].alloy >= before + 60);
  at('scout', 'D5');
  tick();
  at('scout', 'C4');
  tick();
  assert.equal(state().counters['rb03:weighed'], 3);
  assert.equal(state().outcome, 'running');
});

test('Each Gunner takes just one river tag. Bast’s ledger reduces the duty on delivery', () => {
  const { sim, at, tick, state } = contract();
  at('scout', 'C1');
  tick();
  at('scout', 'C4');
  tick();
  assert.equal(state().sideJobs['rustborn-03:side:playing-our-weight'].status, 'completed');
  at('droid', 'A2');
  tick();
  const before = sim.teams[0].alloy;
  at('droid', 'C4');
  tick();
  assert.equal(state().counters['rb03:weighed'], 2);
  assert.ok(sim.teams[0].alloy >= before + 50);
  assert.ok(sim.teams[0].alloy < before + 51);
});

test('A Tow-Rig can recover all three river wrecks at once and choose how to finish the twelve tonnes', () => {
  const { map, sim, at, tick, state } = contract();
  const p = map.campaign.cells.A2.worldCenter;
  const rig = sim.spawnUnit(0, 'towrig', p.x, p.z)!;
  tick();
  assert.equal(state().attachedParcels['carrier_' + rig.id], '6 t salvage');
  at('towrig', 'C4');
  tick();
  assert.equal(state().counters['rb03:weighed'], 6);
  at('towrig', 'D4');
  at('scout', 'B3');
  at('droid', 'D3');
  tick();
  at('towrig', 'C4');
  at('scout', 'C4');
  tick();
  assert.equal(state().counters['rb03:weighed'], 11);
  assert.equal(state().outcome, 'running');
  at('droid', 'C4');
  tick();
  assert.equal(state().outcome, 'victory');
  assert.equal(state().counters['rb03:weighed'], 13);
  assert.ok(!Object.values(state().attachedParcels).some(Boolean));
});

test('The free span needs a real ping on the bluff and simultaneous operators in both clear booths', () => {
  const { map, sim, state, at, tick, stageSites } = district('rustborn-04');
  const status = () => state().objectives['rustborn-04:capture-span-drums'].status;
  at('engineer', 'B4');
  tick();
  at('engineer', 'B3');
  at('towrig', 'D3');
  tick();
  assert.equal(status(), 'active');
  assert.deepEqual(stageSites(), ['A4']);
  const yard = sim.buildings.find((b) => b.team === 0 && b.type === 'yard')!;
  let built = false;
  for (let x = -10; x <= 10 && !built; x++)
    for (let z = -10; z <= 10 && !built; z++) {
      const tx = yard.tx + x,
        tz = yard.tz + z;
      if (!sim.getPlacementFailureReason(0, 'radar', tx, tz)) built = !!sim.placeBuilding(0, 'radar', tx, tz);
    }
  assert.ok(built);
  for (let i = 0; i < 500 && !stageSites().includes('B4'); i++) tick();
  assert.deepEqual(stageSites(), ['B4']);
  const save = sim.serializeState();
  const ping = (coord: SurveyGridCoord) => {
    const p = map.campaign.cells[coord].worldCenter;
    assert.ok(sim.castPower(0, 'recon_sweep', p.x, p.z));
    tick();
  };
  ping('E1');
  assert.equal(status(), 'active');
  assert.equal(sim.restoreState(save), true);
  at('towrig', 'A4');
  ping('B4');
  assert.deepEqual(stageSites(), ['D3']);
  at('engineer', 'D3');
  at('scout', 'B3');
  tick();
  assert.deepEqual(stageSites(), ['B3']);
  at('towrig', 'B3');
  at('droid', 'B3', 1);
  tick();
  assert.equal(status(), 'active');
  at('droid', 'A1', 1);
  tick();
  assert.equal(status(), 'completed');
  assert.equal(state().objectives['rustborn-04:cross-town-free-span'].status, 'active');
}, 20000);
