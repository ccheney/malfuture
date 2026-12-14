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
    sim.step(SIM_DT);
    let decisions = 0;
    let scans = 0;
    for (const ai of commanders) {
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
    assert.ok(times[0] <= 6 && times.length >= 20);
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
