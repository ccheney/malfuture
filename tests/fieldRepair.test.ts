import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { REPAIR_CONFIG } from '../src/game/config.js';
import { applyCybertruckWeldAura, type FactionMechanicsSimLike } from '../src/game/sim/factionMechanics.js';
import { Simulation } from '../src/game/simulation.js';
import { placeNearSpawn } from './helpers.js';
import { must, strat, worldMech } from './simBatchHelpers.js';

const rate = REPAIR_CONFIG.fieldAlloyPerHp;

function close(actual: number, expected: number) {
  assert.ok(Math.abs(actual - expected) < 1e-8, `expected ${expected}, got ${actual}`);
}

for (const type of ['towrig', 'scout'] as const) {
  test(`${type} spends the provider's Alloy on allied vehicles only for HP restored`, () => {
    const sim = new Simulation({
      mapId: 'hex_crossing',
      enableAI: false,
      slots: ['ironbloom', 'aurelia', 'rustborn'].map((faction, i) => ({
        faction,
        isHuman: true,
        allianceTeam: i === 2 ? 2 : 1,
      })),
    });
    const [provider, ally] = sim.teams;
    const yard = must(sim.buildings.find((b) => b.team === 0 && b.type === 'yard'));
    const source = must(sim.spawnUnit(0, type, yard.x + 5, yard.z + 8));
    const tank = must(sim.spawnUnit(1, 'tank', source.x + 1, source.z));
    const shield = tank.shieldHp;
    const funds = ally.alloy;
    const allyCredits = ally.credits;
    const repair = () => {
      if (type === 'towrig') strat(sim)._updateTows(0.5);
      else applyCybertruckWeldAura(sim as unknown as FactionMechanicsSimLike, source, 0.5);
    };
    tank.hp -= 30;
    const damaged = tank.hp;
    provider.alloy = 0;
    const credits = provider.credits;
    repair();
    assert.equal(tank.hp, damaged);
    assert.equal(provider.credits, credits);

    provider.credits = 0;
    provider.alloy = 1.25 * rate;
    repair();
    close(tank.hp, damaged + 1.25);
    close(provider.alloy, 0);
    close(provider.alloyDrain, (1.25 * rate) / 0.5);
    repair();
    close(tank.hp, damaged + 1.25);
    assert.equal(provider.credits, 0);

    provider.alloyDrain = 0;
    provider.alloy = 5;
    provider.credits = credits;
    repair();
    const expected = type === 'towrig' ? 9 : 3;
    close(tank.hp, damaged + 1.25 + expected);
    close(provider.alloy, 5 - expected * rate);
    tank.hp = tank.maxHp - 0.25;
    repair();
    repair();
    assert.equal(tank.hp, tank.maxHp);
    close(provider.alloy, 5 - (expected + 0.25) * rate);
    assert.equal(ally.alloy, funds);
    assert.equal(ally.alloyDrain, 0);
    assert.equal(ally.credits, allyCredits);
    assert.equal(provider.credits, credits);
    assert.equal(tank.shieldHp, shield);

    assert.ok(strat(sim).setDiplomacy(0, 1, 'ceasefire', { force: true }));
    tank.hp -= 10;
    repair();
    assert.equal(tank.hp, tank.maxHp - 10);
    close(provider.alloy, 5 - (expected + 0.25) * rate);
  });
}

test('a Nano-Gantry shares one Alloy balance across units and completed structures, excluding Wonders', () => {
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false });
  const team = sim.teams[0];
  const wm = worldMech(sim);
  must(wm.techLandmarks.find((lm) => lm.type === 'nano_gantry')).owner = 0;
  const yard = must(sim.buildings.find((b) => b.team === 0 && b.type === 'yard'));
  const refinery = must(sim.buildings.find((b) => b.team === 0 && b.type === 'refinery'));
  const wonder = must(placeNearSpawn(sim, 0, 'wonder'));
  const tank = must(sim.spawnUnit(0, 'tank', yard.x + 5, yard.z + 8));
  tank.hp -= 0.5;
  yard.hp -= 10;
  refinery.hp -= 10;
  refinery.buildProgress = 0.5;
  wonder.hp -= 10;
  const credits = team.credits;
  team.alloy = 0;
  wm._updateLandmarks(1);
  assert.equal(tank.hp, tank.maxHp - 0.5);
  assert.equal(yard.hp, yard.maxHp - 10);

  team.alloy = 1.75 * rate;
  wm._updateLandmarks(1);
  assert.equal(tank.hp, tank.maxHp);
  close(yard.hp, yard.maxHp - 8.75);
  close(team.alloy, 0);
  close(team.alloyDrain, 1.75 * rate);

  team.alloy = 10;
  team.alloyDrain = 0;
  tank.hp -= 10;
  tank.selfRepairCooldown = 1;
  wm._updateLandmarks(0.4);
  assert.equal(tank.hp, tank.maxHp - 10);
  close(yard.hp, yard.maxHp - 7.75);
  assert.equal(refinery.hp, refinery.maxHp - 10);
  assert.equal(wonder.hp, wonder.maxHp - 10);
  close(team.alloy, 10 - rate);
  close(team.alloyDrain, rate / 0.4);
  assert.equal(team.credits, credits);
});
