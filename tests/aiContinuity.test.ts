import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { Simulation } from '../src/game/simulation.js';
import { aiOf, computeCheckpointHash } from './simBatchHelpers.js';
// @ts-expect-error benchmark scenarios are untyped
import { deployArmies, matchConfig } from '../tools/bench/scenarios.mjs';

const duel = { mapId: 'rustbasin', seed: 1337, difficulty: 'normal' };
function advance(sim: Simulation, n: number) {
  for (let i = 0; i < n; i++) sim.step();
}
function reload(sim: Simulation, opts: ConstructorParameters<typeof Simulation>[0]) {
  const restored = new Simulation(opts);
  assert.ok(restored.restoreState(JSON.parse(JSON.stringify(sim.serializeState()))));
  return restored;
}

// Log at call time: commands can mutate their arguments and identical final
// checkpoints alone don't prove a commander issued the same orders.
function trace(sim: Simulation) {
  const events: string[] = [];
  const economy: number[] = [];
  const squads: number[] = [];
  for (const key of [
    'issueMove',
    'issueAttack',
    'issueEngineerAction',
    'executeNetCommand',
    'queueProduction',
    'queueResearch',
    'placeBuilding',
  ] as const) {
    const original = sim[key];
    Object.defineProperty(sim, key, {
      configurable: true,
      value: (...args: unknown[]) => {
        events.push(JSON.stringify([sim.tick, key, ...args]));
        return Reflect.apply(original, sim, args);
      },
    });
  }
  for (let i = 0; i < sim.aiControllers.length; i++) {
    const ai = aiOf(sim, i);
    const update = ai.economy.update.bind(ai.economy);
    ai.economy.update = (...args) => {
      events.push(JSON.stringify([sim.tick, ai.team, 'economy', ai.lastGoal]));
      economy.push(sim.tick);
      return update(...args);
    };
    const tactical = ai.squads.update.bind(ai.squads);
    ai.squads.update = (...args) => {
      events.push(JSON.stringify([sim.tick, ai.team, 'squads']));
      squads.push(sim.tick);
      return tactical(...args);
    };
  }
  return { events, economy, squads };
}
function compare(a: Simulation, b: Simulation, ticks: number, command?: (sim: Simulation) => void) {
  const left = trace(a);
  const right = trace(b);
  for (let n = 0; n < ticks && !a.gameOver; n++) {
    for (const sim of [a, b]) {
      command?.(sim);
      sim.step();
    }
    const tick = 'first divergence at tick ' + a.tick;
    assert.deepEqual(right.events.splice(0), left.events.splice(0), tick + ' command or goal');
    for (let i = 0; i < a.aiControllers.length; i++) {
      const ai = aiOf(a, i),
        copy = aiOf(b, i);
      assert.deepEqual(copy.lastGoal, ai.lastGoal, tick + ' goal, team ' + ai.team);
      assert.deepEqual(copy.squads.lastWaveIds, ai.squads.lastWaveIds, tick + ' assault, team ' + ai.team);
    }
    assert.equal(a.units.length, b.units.length, tick + ' survivors');
    for (let i = 0; i < a.units.length; i++) {
      const u = a.units[i],
        v = b.units[i];
      if (
        u.id !== v.id ||
        u.team !== v.team ||
        u.hp !== v.hp ||
        u.x !== v.x ||
        u.z !== v.z ||
        u.state !== v.state ||
        u.attackTargetId !== v.attackTargetId
      ) {
        assert.fail(tick + ' unit ' + u.id + ' team ' + u.team + ' ' + JSON.stringify([u, v]));
      }
    }
    assert.deepEqual(a._recentLosses, b._recentLosses, tick + ' losses');
    for (let team = 0; team < a.teams.length; team++) {
      assert.equal(a.teams[team].credits, b.teams[team].credits, tick + ' credits, team ' + team);
      assert.equal(a.teams[team].alloy, b.teams[team].alloy, tick + ' alloy, team ' + team);
    }
    assert.equal(a.gameOver, b.gameOver, tick + ' end');
    assert.equal(a.winner, b.winner, tick + ' winner');
    assert.equal(computeCheckpointHash(a), computeCheckpointHash(b), tick + ' checkpoint');
  }
  return left;
}

test('Normal keeps its 60-second macro schedule, actual squad orders and resources through JSON', () => {
  const sim = new Simulation(duel);
  advance(sim, 1200);
  const restored = reload(sim, duel);
  assert.equal(aiOf(restored, 0)._elapsed, aiOf(sim, 0)._elapsed);
  const result = compare(sim, restored, 120);
  assert.equal(result.economy.length, 4);
  assert.deepEqual(result.squads, result.economy);
});

for (const difficulty of ['easy', 'normal']) {
  test(difficulty + ' serves only the opening delay still owed after successive loads', () => {
    const options = { ...duel, difficulty };
    const sim = new Simulation(options);
    const delay = aiOf(sim, 0).openingDelaySec;
    advance(sim, Math.floor(delay * 20) - 10);
    const copy = reload(reload(sim, options), options);
    const { economy } = compare(sim, copy, 27);
    assert.equal(economy.length, 1);
    assert.ok(economy[0] >= delay * 20 && economy[0] <= delay * 20 + 1);
    const resumed = reload(copy, options);
    assert.equal(aiOf(resumed, 0).thinkTimer, aiOf(sim, 0).thinkTimer);
  });
}

test('pre-assault save preserves live intel, wave ownership, input ticks and the outcome', () => {
  const options = { ...duel, difficulty: 'hard' };
  const sim = new Simulation(options);
  advance(sim, 250);
  const yard = sim.buildings.find((b) => b.team === 0 && b.type === 'yard')!;
  for (const defender of [...sim.units, ...sim.buildings])
    if (defender.team === 0 && defender !== yard) defender.hp = 0;
  yard.hp = 600;
  const scout = sim.spawnUnit(0, 'scout', yard.x + 6, yard.z)!;
  const ids = Array.from(
    { length: 6 },
    (_, i) => sim.spawnUnit(1, 'tank', yard.x + 11 + (i % 3) * 2, yard.z + Math.floor(i / 3) * 2)!.id
  );
  advance(sim, 1);
  const ai = aiOf(sim, 0);
  ai.perception.perceive(true);
  assert.ok(ai.knownEnemyBuildings.has(yard.id));
  assert.ok(ai.knownEnemyUnits.has(scout.id));
  for (const id of ids) ai.squads.lastWaveIds.add(id);
  ai.squads.waveTimer = 120;
  const copy = reload(sim, options);
  const commander = aiOf(copy, 0);
  assert.deepEqual(commander.knownEnemyBuildings, ai.knownEnemyBuildings);
  assert.deepEqual(commander.knownEnemyUnits, ai.knownEnemyUnits);
  assert.deepEqual(commander.squads.lastWaveIds, ai.squads.lastWaveIds);
  assert.equal(commander.migrationPhase, ai.migrationPhase);
  compare(sim, copy, 500, (world) => {
    if (world.tick === 251) world.issueAttack(ids, yard.id);
    if (world.tick === 269) world.issueAttack([scout.id], ids[0]);
  });
  assert.equal(sim.winner, 1);
});

test('staggered seats keep independent tactical and strategic schedules through a second combat save', () => {
  const options = matchConfig(6, 'helios_commons');
  const sim = new Simulation(options);
  deployArmies(sim, 6, 12);
  advance(sim, 80);
  const copy = reload(sim, options);
  assert.equal(copy.aiControllers.length, 6);
  assert.ok(compare(sim, copy, 60).squads.length > 6);
  const second = reload(copy, options);
  // Fresh control simulation avoids wrapping its command observers a second time.
  const control = new Simulation(options);
  deployArmies(control, 6, 12);
  advance(control, 140);
  compare(control, second, 70);
}, 20000);

test('AI-disabled worlds and guests cannot acquire commanders through a save', () => {
  const sim = new Simulation(duel);
  advance(sim, 5);
  for (const opts of [{ enableAI: false }, { isNetClient: true }]) {
    const copy = reload(sim, { ...duel, ...opts });
    assert.equal(copy.aiControllers.length, 0);
  }
  assert.equal(Object.hasOwn(sim.packNetSnapshot(0), 'commanders'), false);
});

test('older save formats are refused instead of silently restarting AI clocks', () => {
  const sim = new Simulation(duel);
  const save = sim.serializeState();
  assert.throws(() => sim.restoreState({ ...save, v: 0 }), /version/i);
});

test('overlapping tactical reservations share one registry across releases and reloads', () => {
  const sim = new Simulation(duel);
  const squads = aiOf(sim, 0).squads;
  const id = sim.units.find((u) => u.team === 1)!.id;
  squads.retreatingUnitIds.add(id);
  squads.scoutingUnitIds.add(id);
  squads.relayCaptureAssignments.set(id, 81);
  assert.equal(squads.unitRoleById.size, 1);
  assert.equal(squads._isUnitReserved(id, { allowScouting: true, allowRelay: true }), true);
  const restored = aiOf(reload(sim, duel), 0).squads;
  restored.retreatingUnitIds.delete(id);
  assert.equal(restored._isUnitReserved(id, { allowScouting: true, allowRelay: true }), false);
  assert.equal(restored._isUnitReserved(id, { allowScouting: true }), true);
  assert.equal(restored.relayCaptureAssignments.get(id), 81);
  restored._releaseUnitFromNonCriticalRoles(id);
  assert.equal(restored.unitRoleById.has(id), false);
  assert.equal(squads._isUnitReserved(id), true);
});
