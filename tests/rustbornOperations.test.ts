import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { campaignFieldIdentity } from '../src/game/campaign/runtime/fieldIdentity.js';
import { getCampaignMission } from '../src/game/campaign/catalog.js';
import { loadAuthoredCampaignMissionMap } from '../src/game/campaign/content/index.js';
import { buildLiveCampaignScenarioDef, collectCampaignWorldMarkers } from '../src/game/campaign/runtime/index.js';
import type { SurveyGridCoord } from '../src/game/campaign/types.js';
import { SIM_DT } from '../src/game/config.js';
import { Simulation } from '../src/game/simulation.js';

// Small field fixtures isolate each decision. The campaign pilots exercise
// actual paths, production, side jobs and the other objectives end to end.
function district(id: `rustborn-0${1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9}`) {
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
  const put = (id: number, coord: SurveyGridCoord) =>
    Object.assign(sim.unitById.get(id)!, map.campaign.cells[coord].worldCenter);
  const actor = (flag: string) => sim.unitById.get(Number(engine().getFlag(flag)))!;
  const finishFirst = () => {
    engine().setFlag('obj:' + engine().definition.objectives[0].id + ':done', true);
    tick();
    tick();
  };
  return { sim, map, engine, state, unit, at, stageSites, tick, put, actor, finishFirst };
}

function repairedGarage() {
  const field = district('rustborn-01');
  field.at('towrig', 'D4');
  field.tick();
  field.at('towrig', 'A4');
  field.tick();
  assert.equal(field.engine().getFlag('garage:repaired'), true);
  assert.ok(!field.sim.wreckage.some((w) => w.id === field.engine().getFlag('rb01:wreck')));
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

test('The coach waits for the actual sign carrier. Each visitor needs the right bend and gate', () => {
  const { sim, state, engine, finishFirst, actor, put, at, tick } = district('rustborn-02');
  finishFirst();
  at('scout', 'B2');
  tick();
  assert.equal(engine().getFlag('rb02:open'), undefined);
  at('droid', 'B2');
  tick();
  const news = actor('rb02:truck:0');
  put(news.id, 'E4');
  tick();
  assert.equal(state().counters['rb02:paid'], undefined);
  for (const [n, bend] of (['C2', 'D4', 'C2'] as const).entries()) {
    const visitor = actor('rb02:truck:' + n);
    put(visitor.id, bend);
    tick();
    put(visitor.id, 'E4');
    tick();
    tick();
  }
  assert.equal(state().counters['rb02:paid'], 2);
  assert.equal(state().outcome, 'running');
  const courier = at('scout', 'D5');
  tick();
  assert.equal(engine().getFlag('rb02:carrier'), undefined);
  at('droid', 'A5', 1);
  tick();
  assert.equal(state().attachedParcels['carrier_' + courier.id], 'Town sign');
  const snapshot = sim.serializeState();
  courier.hp = 0;
  tick();
  assert.equal(engine().getFlag('rb02:carrier'), 0);
  assert.ok(sim.restoreState(snapshot));
  at('scout', 'B2');
  tick();
  assert.equal(state().counters['rb02:paid'], 3);
  assert.equal(state().outcome, 'victory');
});

test('Sunday’s houses cannot start or advance while one drum is empty', () => {
  const { finishFirst, sim, engine, at, put, actor, tick, state } = district('rustborn-04');
  finishFirst();
  at('scout', 'C3');
  at('engineer', 'B3');
  tick();
  assert.equal(engine().getFlag('rb04:lot:0'), undefined);
  at('towrig', 'D3');
  tick();
  const first = actor('rb04:lot:0');
  at('engineer', 'A4');
  put(first.id, 'C3');
  tick();
  assert.equal(engine().getFlag('rb04:lot:0:mid'), undefined);
  at('engineer', 'B3');
  tick();
  put(first.id, 'E1');
  tick();
  tick();
  assert.equal(state().counters['rb04:lots'], 1);
  assert.equal(sim.units.filter((u) => state().flags['rb04:house:' + u.id]).length, 2);
  actor('rb04:lot:1').hp = 0;
  tick();
  assert.equal(state().outcome, 'defeat');
});

test('The leased Skunkworks and a spare Land-Train cannot replace the original Yard move', () => {
  const { sim, map, tick, state, engine } = district('rustborn-05');
  assert.equal(state().objectives['rustborn-05:choose-doctrine-pack'].status, 'active');
  const p = map.campaign.cells.C2.worldCenter;
  const spare = sim.spawnUnit(0, 'mcv', p.x, p.z)!;
  assert.ok(sim.strategy.chooseDoctrine?.(0, 'rustborn_scrap_fortress'));
  tick();
  assert.equal(state().objectives['rustborn-05:choose-doctrine-pack'].status, 'active');
  assert.ok(sim.startPackYard(0, Number(engine().getFlag('rb05:original'))));
  for (let i = 0; i < 80; i++) tick();
  const original = Number(engine().getFlag('rb05:original'));
  assert.notEqual(original, spare.id);
  assert.equal(sim.unitById.get(original)?.type, 'mcv');
  assert.ok(sim.deployMcv(0, spare.id));
  for (let i = 0; i < 65; i++) tick();
  assert.equal(engine().getFlag('rb05:saddle'), undefined);
  const snapshot = sim.serializeState();
  assert.ok(sim.restoreState(snapshot));
  assert.equal(engine().getFlag('rb05:original'), original);
  sim.unitById.get(original)!.hp = 0;
  tick();
  assert.equal(state().outcome, 'defeat');
});

test('The pencil needs two different rigs and artillery together. Driving the same rig across both sites leaves no trace', () => {
  const { sim, tick, state, at, put } = district('rustborn-06');
  at('droid', 'B4');
  at('towrig', 'C3');
  tick();
  at('towrig', 'B5');
  tick();
  const [school, kitchen] = sim.units.filter((u) => u.team === 0 && u.type === 'towrig');
  assert.equal(campaignFieldIdentity(sim.campaignRuntime, school)?.model, 'campaign_road_school');
  assert.equal(campaignFieldIdentity(sim.campaignRuntime, kitchen)?.model, 'campaign_road_sunday');
  put(kitchen.id, 'C3');
  tick();
  assert.equal(state().counters['rb06:strip:C3'], undefined);
  at('siege', 'C3');
  tick();
  assert.equal(state().counters['rb06:strip:C3'], 50);
  put(school.id, 'C5');
  tick();
  assert.equal(state().counters['rb06:strip:C3'], 0);
});

test('A Registry Yard is required. An engineer cannot stand in for a wheel on the fifth plate', () => {
  const { sim, tick, map, state, at, put, engine } = district('rustborn-07');
  const train = at('mcv', 'C3');
  tick();
  assert.equal(state().objectives['rustborn-07:claim-middle-island'].status, 'active');
  const yard = sim.deployMcv(0, train.id)!;
  assert.ok(yard);
  for (let i = 0; i < 60; i++) tick();
  assert.equal(state().objectives['rustborn-07:claim-middle-island'].status, 'completed');
  const cars = sim.units.filter((u) => u.team === 0 && u.type === 'scout');
  for (const [i, c] of (['C1', 'A2', 'E2', 'B5'] as const).entries()) put(cars[i].id, c);
  at('engineer', 'D5');
  tick();
  assert.equal(engine().getFlag('guard:D5'), undefined);
  assert.equal(engine().getFlag('rb07:skimmer'), true);
  const rig = at('towrig', 'D5');
  tick();
  const key = 'hold_ms:rustborn-07:hold-five-plates';
  assert.equal(state().counters[key], 50);
  Object.assign(rig, map.campaign.cells.A5.worldCenter);
  tick();
  assert.equal(state().counters[key], 0);
});

test('The school needs an unbroken crossbar at the cheap lane and a real tractor through the guarded climb', () => {
  const { map, sim, tick, at, actor, put, state, engine } = district('rustborn-08');
  const { tx, tz } = map.campaign.cells.C4.center;
  const opts = { free: true, instant: true, ignoreInfluence: true };
  const row = [-1, 0, 1].map((dx) => tx + dx);
  const wallZ = [tz, tz - 1, tz + 1, tz - 2, tz + 2].find((z) =>
    row.every((x) => sim.canPlaceBuilding(0, 'wall', x, z, opts))
  )!;
  assert.ok(wallZ);
  for (const x of [row[0], row[2]]) assert.ok(sim.placeBuilding(0, 'wall', x, wallZ, opts));
  at('scout', 'C3');
  tick();
  assert.equal(state().objectives['rustborn-08:barricade-cheap-lane'].status, 'active');
  assert.ok(sim.placeBuilding(0, 'wall', row[1], wallZ, opts));
  tick();
  assert.equal(state().objectives['rustborn-08:barricade-cheap-lane'].status, 'active');
  const school = Array.from({ length: 9 }, (_, n) => actor('rb08:tractor:' + n));
  assert.equal(campaignFieldIdentity(engine(), school[0])?.model, 'campaign_road_school');
  assert.equal(campaignFieldIdentity(engine(), school[1]), undefined);
  put(school[0].id, 'C3');
  tick();
  assert.ok(school.every((u) => u.type === 'towrig' && u.hp < u.maxHp));
  for (const tractor of school.slice(1)) tractor.hp = 0;
  put(school[0].id, 'E1');
  at('leviathan', 'D3');
  tick();
  assert.equal(engine().getFlag('obj:rustborn-08:escort-school-mine:coord:D3'), undefined);
  at('tank', 'B1', 1);
  at('scout', 'B1', 1);
  tick();
  assert.equal(state().outcome, 'running');
  put(school[0].id, 'D3');
  tick();
  put(school[0].id, 'E1');
  tick();
  assert.equal(state().outcome, 'victory');
  assert.equal(engine().getFlag('rustborn.surviving_tractors'), 1);
});

test('The two real wrecks must leave the bay. The loaded Technical must meet the school before docking', () => {
  const { map, sim, tick, at, actor, put, state, engine } = district('rustborn-09');
  engine().setFlag('rustborn.surviving_tractors', 5);
  at('scout', 'B1', 1);
  at('leviathan', 'D2');
  at('scout', 'C3');
  tick();
  assert.equal(state().objectives['rustborn-09:clear-passing-bay'].status, 'active');
  assert.equal(sim.wreckage.length, 2);
  const rigs = sim.units.filter((u) => u.team === 0 && u.type === 'towrig');
  for (const rig of rigs) put(rig.id, 'C3');
  tick();
  assert.equal(new Set(rigs.map((u) => u.towingTargetId)).size, 2);
  assert.equal(state().objectives['rustborn-09:clear-passing-bay'].status, 'active');
  for (const rig of rigs) put(rig.id, 'D3');
  tick();
  tick();
  tick();
  assert.equal(state().objectives['rustborn-09:clear-passing-bay'].status, 'completed');
  assert.equal(actor('rb09:mantis').type, 'droid');
  at('towrig', 'A5');
  tick();
  assert.ok(!engine().getFlag('cargo:unit'));
  const carrier = at('scout', 'A5');
  tick();
  assert.equal(engine().getFlag('cargo:unit'), carrier.id);
  tick();
  assert.equal(Number(engine().getFlag('rb09:deadline')) - sim.time, 114);
  at('scout', 'A1');
  tick();
  assert.equal(state().outcome, 'running');
  const save = sim.serializeState();
  const schoolId = actor('rb09:school').id;
  assert.ok(sim.restoreState(save));
  assert.equal(actor('rb09:school').id, schoolId);
  put(schoolId, 'C3');
  tick();
  assert.equal(engine().getFlag('rb09:passed'), undefined);
  at('scout', 'C3');
  tick();
  assert.equal(engine().getFlag('rb09:passed'), true);
  at('scout', 'A1');
  tick();
  assert.equal(actor('rb09:valkyrie').type, 'skimmer');
  assert.equal(state().outcome, 'running');
  Object.assign(actor('rb09:school'), map.campaign.cells.A5.worldCenter);
  tick();
  assert.equal(state().outcome, 'victory');
});
