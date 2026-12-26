import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { AICommander } from '../src/game/ai.js';
import { SIM_DT } from '../src/game/config.js';
import { Simulation } from '../src/game/simulation.js';
import { aiOf } from './simBatchHelpers.js';
// @ts-expect-error untyped mjs tool
import { matchConfig } from '../tools/bench/scenarios.mjs';

test('six Brutal commanders spread their work across ticks without slowing their decision cadence', () => {
  const sim = new Simulation(matchConfig(6, 'helios_commons'));
  const commanders = sim.aiControllers.map((_, i) => aiOf(sim, i));
  assert.equal(commanders.length, 6);
  const ticks = commanders.map(() => [] as number[]);
  for (let step = 0; step < 180; step++) {
    const before = commanders.map((ai) => ({ map: ai.influenceMap._lastUpdateTime, eval: ai.brain._evalTimer }));
    sim.step(SIM_DT);
    let decisions = 0;
    let scans = 0;
    for (const ai of commanders) {
      const heavy =
        Number(ai.thinkTimer === 0) +
        Number(ai.perception._lastPerceiveTime === sim.time) +
        Number(before[ai.team].map !== ai.influenceMap._lastUpdateTime) +
        Number(ai.brain._evalTimer < before[ai.team].eval);
      assert.ok(heavy <= 1, 'a seat ran two heavy layers on one tick');
      if (ai.thinkTimer === 0) {
        ticks[ai.team].push(sim.tick);
        decisions++;
      }
      if (ai.perception._lastPerceiveTime === sim.time) scans++;
    }
    assert.ok(decisions <= 1, 'multiple commanders issued orders on the same tick');
    assert.ok(scans <= 1, 'multiple commanders refreshed perception on the same tick');
  }
  for (const times of ticks) {
    // Each seat completes three initial layers before its first orders.
    assert.ok(times[0] <= 9 && times.length >= 20);
    for (let i = 1; i < times.length; i++) {
      const interval = (times[i] - times[i - 1]) * SIM_DT;
      assert.ok(interval >= commanders[0].thinkInterval && interval <= commanders[0].thinkInterval + SIM_DT);
    }
  }
});

test('single-opponent skirmishes keep immediate first perception', () => {
  const ai = new AICommander({ teams: [{}, {}], time: SIM_DT }, 1, { difficulty: 'normal' });
  ai.update(SIM_DT);
  assert.equal(ai.perception._lastPerceiveTime, SIM_DT);
});

test('core recovery respects both opening delay and tactical cadence', () => {
  const sim = new Simulation({ mapId: 'rustbasin', seed: 1337, difficulty: 'normal' });
  const ai = aiOf(sim, 0);
  const decisions: number[] = [];
  const secure = ai.squads.secureCarriers.bind(ai.squads);
  ai.squads.secureCarriers = () => {
    decisions.push(sim.tick);
    secure();
  };
  for (let i = 0; i < 240; i++) sim.step(SIM_DT);
  assert.equal(decisions.length, 4);
  assert.ok(decisions[0] * SIM_DT >= ai.openingDelaySec);
  for (let i = 1; i < decisions.length; i++) assert.ok((decisions[i] - decisions[i - 1]) * SIM_DT >= ai.thinkInterval);
});

test('a blocked base bounds placement work and resumes at a fresh site next think', () => {
  const sim = new Simulation({ mapId: 'rustbasin', seed: 1337, difficulty: 'hard' });
  const ai = aiOf(sim, 0);
  const probes: string[] = [];
  sim.canPlaceBuilding = (_team, _type, tx, tz) => {
    probes.push(tx + ',' + tz);
    return false;
  };
  const snap = ai.perception.perceive(true)!;
  const step = () => {
    probes.length = 0;
    ai.economy.update(1, snap, ai.influenceMap, ai.lastGoal);
    assert.equal(probes.length, 64);
    return probes[0];
  };
  assert.notEqual(step(), step());
});
