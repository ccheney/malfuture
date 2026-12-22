import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { SIM_DT } from '../src/game/config.js';
import { Simulation } from '../src/game/simulation.js';
import { getCampaignMission } from '../src/game/campaign/catalog.js';
import { loadAuthoredCampaignMissionMap } from '../src/game/campaign/content/index.js';
import { buildLiveCampaignScenarioDef, collectCampaignWorldMarkers } from '../src/game/campaign/runtime/index.js';
import { campaignFieldIdentity } from '../src/game/campaign/runtime/fieldIdentity.js';
import {
  attachCampaignChapterRoster,
  createCampaignChapterRosterFromPlans,
} from '../src/game/campaign/chapterRoster.js';

const clear = 'ironbloom-06:clear-loaders',
  cut = 'ironbloom-06:guard-cutters';
function openPit(seed = 478529) {
  const mission = getCampaignMission('ironbloom-06')!;
  const map = loadAuthoredCampaignMissionMap(mission.id, { seed });
  const sim = new Simulation(map as unknown as Simulation['map'], {
    seed,
    localTeam: 0,
    playerFaction: 'ironbloom',
    aiFaction: 'aurelia',
    enableAI: true,
    campaignScenario: buildLiveCampaignScenarioDef(mission, map),
  });
  attachCampaignChapterRoster(sim, createCampaignChapterRosterFromPlans('ironbloom', 6, mission.chapterPlans));
  const engine = () => sim.campaignRuntime!;
  const step = (count = 1) => {
    for (let i = 0; i < count && !sim.gameOver; i++) sim.step(SIM_DT);
  };
  const until = (when: () => boolean, limit = 1000) => {
    for (let i = 0; i < limit && !when() && !sim.gameOver; i++) step();
    assert.ok(when(), 'Field order stalled at ' + sim.time);
  };
  const marker = (coord: string) =>
    collectCampaignWorldMarkers(engine(), map, sim.getTeamFog(0)).find((m) => m.coord === coord)!;
  const loader = (side: 'west' | 'east') => sim.buildingById.get(Number(engine().getFlag('ib06:' + side + '-loader')))!;
  const current = (id: string) => engine().getState().objectives[id].status;
  step(5);
  return { sim, engine, map, step, until, marker, loader, current };
}

test('the quarry has real Covenant loaders on the two marked banks, not an outpost or empty clear zones', () => {
  for (const seed of [36106, 478529, 128577, 625345]) {
    const { sim, marker, engine, loader, step, current } = openPit(seed);
    assert.equal(sim.teams[1].faction, 'chitin');
    assert.equal(sim.buildings.filter((b) => b.team === 1).length, 2);
    assert.ok(!sim.aiControllers.length);
    assert.ok(sim.units.filter((u) => u.team === 1 && u.type === 'droid').length >= 4);
    for (const [site, bank, pad] of [
      ['west', 'B3', 'B2'],
      ['east', 'D3', 'D2'],
    ] as const) {
      const target = loader(site),
        pin = marker(bank),
        gun = marker(pad);
      assert.equal(campaignFieldIdentity(engine(), target)?.name, site === 'west' ? 'West loader' : 'East loader');
      assert.ok(target.hp > 0 && sim.isEnemyTeam(0, target.team));
      assert.deepEqual([pin.x, pin.z], [target.x, target.z]);
      assert.ok(Math.hypot(pin.x - gun.x, pin.z - gun.z) < 28);
    }
    // Even with the guards gone, driving a non-combatant through both stops
    // cannot disable a loader or issue the falling-water checkpoint.
    for (const u of sim.units.filter((u) => u.team === 1)) u.hp = 0;
    const spider = sim.units.find((u) => u.type === 'engineer')!;
    for (const c of ['B3', 'D3']) {
      const pt = marker(c);
      Object.assign(spider, { x: pt.x + 5, z: pt.z });
      step(2);
    }
    assert.equal(current(clear), 'active');
    assert.equal(engine().getFlag('stage:' + clear + ':count'), '0/2 disabled');
    assert.ok(!engine().getFlag('ib06:cutters'));
  }
});

test('the two terrace markers provide sight and firing range, with one loader still down after a save', () => {
  const { sim, engine, loader, marker, current, step, until, map } = openPit();
  for (const [side, at] of [
    ['west', 'B2'],
    ['east', 'D2'],
  ] as const) {
    const p = marker(at),
      b = loader(side),
      start = b.hp;
    const gun = sim.units.find((u) => u.team === 0 && u.type === 'siege' && Math.abs(u.x - p.x) < 22)!;
    assert.ok(gun);
    assert.equal(sim.getTeamFog(0).isWorldVisible?.(b.x, b.z), false);
    sim.issueMove(gun.id, p.x, p.z);
    until(() => Math.hypot(gun.x - p.x, gun.z - p.z) < 0.7);
    until(() => sim.getTeamFog(0).isWorldVisible?.(b.x, b.z) === true, 10);
    assert.equal(b.hp, start);
    assert.equal(sim.reconZones.length, 0, 'Survey cameras should not activate a tactical radar scan');
    assert.equal(marker(at), undefined, 'A staffed terrace clears its pin');
    assert.equal(sim.toggleSiegeAnchor(0, gun.id), true);
    until(() => !!gun.anchored, 36);
    assert.equal(current(clear), 'active');
    sim.issueAttack(gun.id, b.id);
    assert.equal(gun.attackTargetId, b.id);
    until(() => b.hp < start, 170);
    assert.ok(b.hp > 0);
    assert.equal(current(clear), 'active');
    until(() => b.hp <= 0, 650);
    step(4);
    if (side === 'west') {
      const save = sim.serializeState();
      assert.ok(sim.restoreState(save));
      assert.equal(current(clear), 'active');
      assert.equal(marker('B3'), undefined);
      assert.equal(engine().getFlag('stage:' + clear + ':count'), '1/2 disabled');
      assert.ok(loader('east').hp > 0);
    }
  }
  assert.equal(current(clear), 'completed');
  assert.equal(current(cut), 'active');
  assert.equal(engine().getState().checkpoints.at(-1)?.checkpointId, 'ironbloom-06:cp:spillway-falling-water');
  const wagons = sim.units.filter((u) => u.team === 0 && u.type === 'towrig');
  assert.equal(wagons.length, 2);
  const saved = sim.serializeState();
  for (const w of wagons) w.hp = 0;
  step(3);
  assert.equal(engine().getState().outcome, 'defeat');
  assert.ok(sim.restoreState(saved));
  const spare = sim.unitById.get(wagons[1].id)!;
  sim.unitById.get(wagons[0].id)!.hp = 0;
  const spill = map.campaign.cells.C4.worldCenter;
  const tank = sim.units.find((u) => u.type === 'tank' && u.team === 0)!;
  Object.assign(tank, spill);
  step(5);
  assert.equal(engine().getState().counters['hold_ms:' + cut] ?? 0, 0);
  assert.equal(engine().getState().outcome, 'running');
  sim.issueMove(spare.id, spill.x, spill.z);
  until(() => !!engine().getFlag('ib06:arrived'));
  assert.ok(sim.units.some((u) => u.team === 1 && u.type === 'tank' && u.hp > 0));
  until(() => !!engine().getFlag('ib06:second'));
  assert.ok(sim.units.some((u) => u.team === 1 && u.type === 'rocket' && u.hp > 0));
});
