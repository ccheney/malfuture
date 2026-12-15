import { buildCampaignHudViewModel } from '../src/ui/campaignHud.js';
import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { getCampaignMission } from '../src/game/campaign/catalog.js';
import { loadAuthoredCampaignMissionMap } from '../src/game/campaign/content/index.js';
import { buildLiveCampaignScenarioDef, collectCampaignWorldMarkers } from '../src/game/campaign/runtime/index.js';
import type { CampaignMissionId, SurveyGridCoord } from '../src/game/campaign/types.js';
import { Simulation } from '../src/game/simulation.js';
import { SIM_DT } from '../src/game/config.js';

function mission(id: CampaignMissionId) {
  const spec = getCampaignMission(id)!;
  const map = loadAuthoredCampaignMissionMap(id);
  const sim = new Simulation(map as unknown as Simulation['map'], {
    seed: map.seed,
    playerFaction: spec.commandId,
    aiFaction: 'aurelia',
    enableAI: false,
    localTeam: 0,
    campaignScenario: buildLiveCampaignScenarioDef(spec, map),
  });
  const e = sim.campaignRuntime!;
  const troops = sim.units.filter((u) => u.team === 0 && u.type !== 'harvester' && u.type !== 'salvager');
  const put = (n: number, c: SurveyGridCoord) => Object.assign(troops[n], map.campaign.cells[c].worldCenter);
  const tick = () => sim.step(SIM_DT);
  tick();
  return { sim, map, e, troops, put, tick };
}

test('a spare bike cannot sign for the packet until it collects it from the street', () => {
  const { sim, map, e, troops, put, tick } = mission('glassbone-01');
  assert.equal(e.getFlag('cargo:unit'), troops[0].id);
  put(0, 'D4');
  tick();
  assert.equal(e.getState().counters['gb:lamp_ms'], undefined);
  put(1, 'B2');
  tick();
  assert.equal(e.getFlag('gb:line'), true);
  put(1, 'D1');
  tick();
  assert.equal(e.getState().outcome, 'running');
  troops[0].hp = 0;
  tick();
  assert.equal(e.getFlag('cargo:dropped'), true);
  const marker = collectCampaignWorldMarkers(e, map).find((p) => p.id === 'cargo:recovery')!;
  assert.equal(marker.coord, 'D4');
  const snapshot = sim.serializeState();
  put(1, 'D4');
  tick();
  assert.equal(e.getFlag('cargo:unit'), troops[1].id);
  assert.equal(e.getFlag('glassbone.m1.packet_carrier_color'), 'blue');
  assert.equal(sim.restoreState(snapshot), true);
  assert.equal(sim.campaignRuntime!.getFlag('cargo:dropped'), true);
  const courier = sim.units.find((u) => u.id === troops[1].id)!;
  Object.assign(courier, map.campaign.cells.D4.worldCenter);
  tick();
  Object.assign(courier, map.campaign.cells.D1.worldCenter);
  tick();
  assert.equal(sim.campaignRuntime!.getState().outcome, 'victory');
});
test('mirror permits a solo crossing and the five lamps really do expire', () => {
  const { e, put, tick } = mission('glassbone-01');
  put(0, 'D4');
  tick();
  put(0, 'B2');
  tick();
  assert.equal(e.getFlag('gb:line'), undefined);
  put(0, 'B5');
  tick();
  put(0, 'D4');
  tick();
  put(0, 'B2');
  tick();
  assert.equal(e.getFlag('glassbone.m1.solo_mirror_whistle'), true);
  e.setCounter('gb:lamp_ms', 149900);
  tick();
  assert.equal(e.getFlag('gb:lamps'), 1);
  tick();
  assert.equal(e.getState().outcome, 'defeat');
});
function checkCarrierAtLastTwoStops({ put, tick, e }: Pick<ReturnType<typeof mission>, 'put' | 'tick' | 'e'>) {
  put(1, 'C2');
  tick();
  put(1, 'C1');
  tick();
  assert.equal(e.getState().outcome, 'running');
  put(0, 'C2');
  tick();
  put(0, 'C1');
  tick();
  assert.equal(e.getState().outcome, 'victory');
}
test('both hinges need guards at the same time. The escort cannot deliver the Core by itself', () => {
  const { sim, map, e, put, tick } = mission('ironbloom-09');
  // Isolate the timing check from the picket stationed on the first hinge.
  for (const u of sim.units) if (u.team !== 0) Object.assign(u, map.campaign.cells.A5.worldCenter);
  const timer = 'hold_ms:' + e.definition.objectives[0].id;
  put(0, 'B2');
  tick();
  assert.equal(e.getState().counters[timer] ?? 0, 0);
  put(1, 'D2');
  tick();
  assert.equal(e.getState().counters[timer], 50);
  put(0, 'B1');
  tick();
  assert.equal(e.getState().counters[timer], 50);
  e.setCounter(timer, 21950);
  put(0, 'B2');
  tick();
  put(0, 'E5');
  tick();
  assert.ok(e.getFlag('cargo:unit'));
  checkCarrierAtLastTwoStops({ put, tick, e });
});
test('the survey wreck and the Technical both have to reach the garage', () => {
  const { e, put, tick, troops } = mission('rustborn-01');
  put(0, 'D4');
  tick();
  assert.ok(!e.getFlag('cargo:unit'));
  put(1, 'D4');
  tick();
  put(1, 'A4');
  tick();
  assert.ok(!e.getFlag('garage:repaired'));
  put(0, 'A4');
  tick();
  assert.equal(e.getFlag('garage:repaired'), true);
  assert.equal(troops[0].hp, troops[0].maxHp);
});
test('the five chapter-three research orders cannot be satisfied by driving through the district', () => {
  for (const id of ['aurelia-03', 'ironbloom-03', 'chitin-03', 'rustborn-03', 'glassbone-03'] as const) {
    const { e, put, tick } = mission(id);
    const order = e.definition.objectives[0];
    for (const c of order.targetCoords ?? []) {
      put(0, c);
      tick();
    }
    assert.equal(e.getState().objectives[order.id].status, 'active');
  }
});

test('Soma’s rescue starts at the broken span and all three carts board before the return', () => {
  const { e, put, tick } = mission('aurelia-01');
  put(0, 'A5');
  tick();
  assert.ok(!e.getFlag('cargo:unit'));
  put(0, 'C4');
  for (let i = 0; i < 100; i++) tick();
  assert.ok(!e.getFlag('cargo:unit'));
  assert.equal(e.getState().counters['soma:boarding'], 5000);
  put(0, 'B4');
  tick();
  assert.equal(e.getState().counters['soma:boarding'], 5000);
  put(0, 'C4');
  for (let i = 0; i < 80; i++) tick();
  assert.ok(e.getFlag('cargo:unit'));
  put(0, 'B4');
  tick();
  put(0, 'A5');
  tick();
  assert.equal(e.getState().objectives['aurelia-01:recover-shore-party'].status, 'completed');
  checkCarrierAtLastTwoStops({ put, tick, e });
});

test('the first pair survives the fence and mends on the living patches', () => {
  const { put, tick, troops } = mission('chitin-01');
  put(0, 'A3');
  tick();
  assert.ok(troops[0].hp > 0 && troops[0].hp < troops[0].maxHp);
  for (let i = 0; i < 24; i++) tick();
  assert.equal(troops[0].hp, troops[0].maxHp);
});

test('Keeping heat advances only with separate guards and warns before its three live raids', () => {
  const { sim, map, e, put, tick, troops } = mission('ironbloom-02');
  const id = 'ironbloom-02:hold-casting-beds';
  const key = 'hold_ms:' + id;
  const casting = () => buildCampaignHudViewModel({ engine: e }).live.objectives.find((o) => o.id === id)?.cooling;
  const arrivals = () => sim.units.filter((u) => u.team !== 0 && !u.dead && u.hp > 0);
  e.setFlag('obj:ironbloom-02:bring-foundry-online:done', true);
  for (let i = 0; i < 4; i++) tick();
  assert.equal(e.getState().objectives[id].status, 'active');
  put(0, 'B3');
  tick();
  assert.ok(casting()?.paused);
  if (troops.length < 2) {
    const east = map.campaign.cells.D3.worldCenter;
    troops.push(sim.spawnUnit(0, 'droid', east.x, east.z)!);
  }
  put(1, 'D3');
  tick();
  assert.equal(casting()?.time, 'Cools in 2:00');
  assert.match(casting()!.next, /Raid 1.*Bed one/);
  const initial = arrivals().length;
  e.setCounter(key, 5950);
  tick();
  assert.equal(arrivals().length - initial, 2);
  tick();
  assert.equal(arrivals().length - initial, 2);
  e.setCounter(key, 43950);
  tick();
  assert.equal(arrivals().length - initial, 3);
  assert.match(casting()!.next, /Raid 2.*Bed two/);
  e.setCounter(key, 90950);
  tick();
  assert.equal(arrivals().length - initial, 5);
  assert.match(casting()!.next, /Raid 3.*Both beds/);
  for (const coord of ['B1', 'D1'] as const) {
    const pos = map.campaign.cells[coord].worldCenter;
    assert.ok(
      arrivals()
        .slice(-2)
        .some((u) => Math.hypot(u.x - pos.x, u.z - pos.z) < 6)
    );
  }
  e.setCounter(key, 119950);
  tick();
  assert.equal(e.getState().outcome, 'victory');
});
