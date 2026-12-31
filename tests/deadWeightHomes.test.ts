import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { buildWarHomeScenario } from '../src/game/campaign/deadWeight/home.js';
import { OPERATIONS, type Plan, type WarOperation } from '../src/game/campaign/deadWeight/book.js';
import { WAR_VISITS } from '../src/game/campaign/deadWeight/preparations.js';
import { resolveWarRoster } from '../src/game/campaign/deadWeight/roster.js';
import { warSeed, warScenario, warSlots } from '../src/game/campaign/deadWeight/scenario.js';
import { collectCampaignWorldMarkers } from '../src/game/campaign/runtime/liveMissionBuilder.js';
import { loadCampaignMap } from '../src/game/map/campaign/loader.js';
import { warHomeMapSpec, loadWarMap } from '../src/game/map/campaign/warMap.js';
import { SIM_DT } from '../src/game/config.js';
import { Simulation } from '../src/game/simulation.js';
import type { Field } from '../src/game/sim/operations/types.js';
import { Battle } from '../src/game/sim/operations/war/battle.js';
import { applyWarPreparation } from '../src/game/sim/operations/warPreparation.js';
import { advance, order } from './deadWeightArmiesSupport.js';

type MapArg = ConstructorParameters<typeof Simulation>[0];
function load(op: WarOperation, gear?: Plan) {
  const seed = warSeed(op.id);
  const sim = new Simulation(loadWarMap(op, seed) as unknown as MapArg, {
    seed,
    slots: warSlots(op),
    localTeam: 0,
    enableAI: false,
    weatherEnabled: false,
    campaignScenario: warScenario(op, 'standard', gear ? { 'dw:home': gear } : {}),
  }) as Field;
  const b = new Battle(sim, op, SIM_DT);
  advance(b, 0.15);
  return b;
}
function roster(b: Battle) {
  const counts: Record<string, number> = {};
  for (const unit of [...b.units, ...b.buildings]) {
    if (unit.team !== 0 || unit.hp <= 0) continue;
    counts[unit.type] = (counts[unit.type] ?? 0) + 1;
  }
  return counts;
}

test('All 15 districts are walkable and both pieces of evidence can be reached without committing a choice.', () => {
  assert.equal(WAR_VISITS.length, 15);
  for (const visit of WAR_VISITS) {
    const seed = warSeed(visit.id);
    const map = loadCampaignMap(warHomeMapSpec(visit.id), { seed });
    const sim = new Simulation(map as unknown as MapArg, {
      seed,
      enableAI: false,
      localTeam: 0,
      weatherEnabled: false,
      playerFaction: visit.commandId,
      aiFaction: visit.commandId === 'ironbloom' ? 'aurelia' : 'ironbloom',
      campaignScenario: buildWarHomeScenario(visit.id),
    }) as Field;
    const rt = sim.campaignRuntime!;
    const party = sim.units.filter((u) => u.team === 0);
    assert.equal(party.length, 3, visit.id);
    assert.ok(party.every((u) => u.hp > 0));
    assert.equal(collectCampaignWorldMarkers(rt, map).length, 2);
    for (const spot of visit.evidence) {
      const point = map.campaign.cells[spot.cell].worldCenter;
      sim.issueMove(
        party.map((u) => u.id),
        point.x,
        point.z
      );
      const key = 'dw:visited:' + spot.cell;
      for (let i = 0; i < 60 / SIM_DT && !rt.getFlag(key); i++) sim.step(SIM_DT);
      assert.equal(rt.getFlag(key), true, visit.id + ' ' + spot.cell);
      assert.equal(rt.getFlag('dw:lastEvidence'), spot.cell);
      assert.equal(rt.getState().outcome, 'running');
    }
    assert.equal(collectCampaignWorldMarkers(rt, map).length, 0);
    assert.equal(sim.legends.active, false, visit.id);
    assert.equal(rt.getFlag('dw:home'), undefined);
    assert.equal(rt.getFlag('dw:departed'), undefined);
  }
}, 60000);

const delivered: Record<string, Record<string, number>> = {
  I2A: { droid: 2 },
  I2B: { wall: 3 },
  I5A: { flamer: 1 },
  I5B: { engineer: 2 },
  I8A: { droid: 2, engineer: 1 },
  I8B: { tank: 1 },
  G2A: { scout: 1 },
  G5A: { engineer: 1, droid: 2 },
  G5B: { tank: 1 },
  G8B: { rocket: 2 },
  C2A: { droid: 3 },
  C2B: { wall: 3 },
  C5A: { purge: 2 },
  C8A: { siege: 1 },
  C8B: { tank: 2 },
  A2B: { droid: 2, rocket: 1 },
  A5A: { power: 1 },
  A8A: { dropship: 1 },
  A8B: { gunship: 2 },
  R2A: { salvager: 1 },
  R5A: { tank: 1 },
};
const upgrades: Record<string, readonly [string[], number]> = {
  G2B: [['vault'], 1.5],
  A2A: [['west', 'east'], 1.35],
  A5B: [['platform'], 1.5],
  R5B: [['garage'], 1.75],
  R8A: [['shop'], 1.75],
};

test('Each of the 30 preparations changes the matching live deployment exactly once. Declining gives no grant.', () => {
  let applied = 0;
  for (const visit of WAR_VISITS) {
    const op = OPERATIONS.find((o) => o.commandId === visit.commandId && o.index === visit.chapter)!;
    const neutral = load(op);
    assert.equal(neutral.flag('equipped'), undefined);
    const base = roster(neutral);
    for (const gear of ['A', 'B'] as const) {
      const b = load(op, gear);
      const key = op.code + gear;
      const actual = roster(b);
      assert.equal(b.flag('equipped'), visit.choices[gear].title);
      applyWarPreparation(b.sim, op, gear);
      assert.deepEqual(roster(b), actual, 'duplicate grant for ' + key);
      const expected = { ...base };
      if (delivered[key]) {
        for (const [type, qty] of Object.entries(delivered[key])) expected[type] = (base[type] ?? 0) + qty;
      } else if (upgrades[key]) {
        const [sites, factor] = upgrades[key];
        for (const name of sites) assert.equal(b.get(name)?.maxHp, Math.ceil(neutral.get(name)!.maxHp * factor), key);
      } else if (key === 'C5B') {
        const roots = (b: Battle) => b.sim.crystalSim.roots.filter((n) => n > 0).length;
        assert.ok(roots(b) > roots(neutral));
      } else if (key === 'R2B') {
        const haulers = (b: Battle) => b.units.filter((u) => u.team === 0 && u.type === 'salvager');
        assert.equal(haulers(b)[0].maxHp, haulers(neutral)[0].maxHp * 2);
      } else {
        assert.ok(key === 'R8B' || key === 'G8A', key);
        assert.equal(b.flag('fitOnUse'), true);
      }
      assert.deepEqual(actual, expected, key);
      applied++;
    }
  }
  assert.equal(applied, 30);
}, 60000);

test('On-use grants apply only to the first mirror and first rebuilt War-Rig.', () => {
  const g = load(
    OPERATIONS.find((o) => o.code === 'G8')!,
    'A'
  );
  assert.ok(g.sim.executeNetCommand(0, 'legend', { action: 0 }));
  advance(g, 0.1);
  const hero = g.sim.legends.get(0)!;
  assert.ok(hero.sensor);
  assert.equal(hero.ready[0], 0);
  assert.ok(g.sim.executeNetCommand(0, 'legend', { action: 0 }));
  advance(g, 0.1);
  assert.ok(hero.ready[0] > g.now);
  assert.equal(g.flag('fitOnUse'), false);

  const r = load(
    OPERATIONS.find((o) => o.code === 'R8')!,
    'B'
  );
  order(r, 'strip');
  advance(r, 0.1);
  order(r, 'strip');
  advance(r, 0.1);
  order(r, 'buy-ram');
  advance(r, 9);
  const armor = r.unit('ram')!.maxHp;
  assert.equal(armor, 7350);
  assert.equal(r.flag('fitOnUse'), false);
  const restored = load(r.op, 'B');
  assert.ok(restored.sim.restoreState(JSON.parse(JSON.stringify(r.sim.serializeState()))));
  advance(restored, 0.4);
  assert.equal(restored.unit('ram')?.maxHp, armor);
});

test('Battle-only plans do not bypass the roster, propagate a story chassis or restrict rival armies.', () => {
  const roster = (code: string) => resolveWarRoster(OPERATIONS.find((o) => o.code === code)!);
  for (const op of OPERATIONS) {
    const policy = resolveWarRoster(op);
    assert.equal(policy.team, 0);
    assert.equal(policy.canManufactureCore, false);
    if (op.mode === 'Detachment') assert.ok(!policy.hasAnyProduction, op.code);
  }
  assert.ok(roster('I2').allowedBuildableBuildings.has('turret'));
  assert.ok(roster('A7').allowedBuildableBuildings.has('wonder'));
  assert.ok(roster('R4').packableFacilities.has('factory'));
  assert.ok(roster('R5').canPackYard);
  assert.ok(!roster('R8').allowedTrainableUnits.has('leviathan'));
});
