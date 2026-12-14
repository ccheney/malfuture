import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { SIM_DT } from '../src/game/config.js';
import { Simulation } from '../src/game/simulation.js';
import { placeNearSpawn } from './helpers.js';
import { aiOf, strat } from './simBatchHelpers.js';
import { createIdleCrisisState, type AICrisisState } from '../src/game/ai/crisisResponse.js';
import { marchingToObjective, passageObjective, passingRival } from '../src/game/ai/countdownPassage.js';

const goal = { x: 265, z: 96 };
function battlefield() {
  return new Simulation({
    mapId: 'quadrant_megaplex',
    seed: 1337,
    slots: [1, 2, 3, 1].map((allianceTeam, i) => ({
      isHuman: i === 0,
      faction: 'ironbloom' as const,
      difficulty: 'hard',
      allianceTeam,
    })),
  });
}

function encounter() {
  const sim = battlefield();
  Object.assign(strat(sim).wonderVictory, { team: 0, active: true, timeLeft: 90, buildingId: 5000 });
  const crisis: AICrisisState = {
    ...createIdleCrisisState(),
    stage: 'mobilize',
    kind: 'wonder',
    enemyTeam: 0,
    timeLeft: 90,
    targetPos: goal,
    targetBuildingId: 5000,
  };
  for (const index of [0, 1]) {
    const ai = aiOf(sim, index);
    ai.lastGoal.crisisState = crisis;
    ai.squads._activeCrisisState = crisis;
  }
  const a = sim.spawnUnit(1, 'gunship', 120, 96, Math.PI / 2)!;
  const b = sim.spawnUnit(2, 'gunship', 124, 99, Math.PI / 2)!;
  sim.issueMove(a.id, 165, 96);
  sim.issueMove(a.id, goal.x, goal.z, { attackMove: true, queue: true });
  sim.issueMove(b.id, goal.x, goal.z, { attackMove: true });
  const refresh = () => {
    sim._rebuildUnitSpatialGrid();
    sim.updateTeamFog(1);
    sim.updateTeamFog(2);
  };
  refresh();
  const acquire = () => sim._findBestTarget(a.x, a.z, a.team, 12, a.weapon, a)?.id;
  return { sim, a, b, crisis, refresh, acquire };
}

test('two ground columns bend around terrain without opening fire on each other during a Wonder countdown', () => {
  const sim = battlefield();
  const team = sim.teams[0];
  team.credits = 20000;
  team.alloy = 8000;
  const wonder = placeNearSpawn(sim, 0, 'wonder', { free: true, instant: true }, 5, 0)!;
  for (let i = 0; i < 2; i++) assert.ok(sim.executeNetCommand(0, 'advanceWonder', { buildingId: wonder.id }));
  sim.time = 300;
  // Allow both commanders to hear the public alarm before the columns meet.
  for (let i = 0; i < 10; i++) sim.step(SIM_DT);
  const columnIds = new Set<number>();
  for (const side of [1, 2]) {
    const ai = aiOf(sim, side - 1);
    const ids = [];
    for (let i = 0; i < 4; i++) {
      const x = wonder.x + 90 + (i % 2) * 2;
      const z = wonder.z + 6 * (side - 1) + Math.floor(i / 2) * 2;
      const unit = sim.spawnUnit(side, 'tank', x, z, -Math.PI / 2)!;
      ids.push(unit.id);
      columnIds.add(unit.id);
      ai.squads.lastWaveIds.add(unit.id);
    }
    sim.issueMove(ids, wonder.x + 27, wonder.z + 6 * (side - 1));
    sim.issueMove(ids, wonder.x, wonder.z, { attackMove: true, queue: true });
    sim.updateTeamFog(side);
  }
  const fire = sim._fireWeapon.bind(sim);
  sim._fireWeapon = (attacker, weapon, target) => {
    if (columnIds.has(attacker.id) && typeof target.id === 'number')
      assert.ok(!columnIds.has(target.id), 'rival responders must not exchange fire on the road');
    fire(attacker, weapon, target);
  };
  for (let i = 0; i < 92; i++) sim.step(SIM_DT);
  assert.equal(strat(sim).wonderVictory.active, true);
  for (const id of columnIds) {
    const unit = sim.unitById.get(id)!;
    assert.ok(unit.x < wonder.x + 84, 'every member of each column advanced');
  }
});

test('AI marchers pass one another on both movement legs while a real hostile timer is running', () => {
  const { sim, a, b, acquire } = encounter();
  assert.equal(sim.isEnemyTeam(1, 2), true);
  assert.equal(sim.isAllyTeam(1, 2), false);
  const initial = [a.x, b.x];
  for (let tick = 0; tick < 12; tick++) {
    assert.equal(acquire(), undefined);
    sim._updateCombatUnit(a, SIM_DT);
    sim._updateCombatUnit(b, SIM_DT);
  }
  assert.equal(a.cooldown, 0);
  assert.equal(b.cooldown, 0);
  assert.equal(b._engagedTargetId, null);
  assert.ok(a.x > initial[0] && b.x > initial[1]);
  assert.equal(sim.isEnemyTeam(1, 2), true);
  // The observer's cached goal is still present when the public clock ends.
  strat(sim).wonderVictory.active = false;
  assert.equal(acquire(), b.id);
  sim._updateCombatUnit(b, SIM_DT);
  assert.equal(b._engagedTargetId, a.id);
});

test('a passing column does not shield the leader, allied defenders, unrelated units or a direct aggressor', () => {
  const { sim, a, b, acquire, refresh } = encounter();
  const ally = sim.spawnUnit(3, 'gunship', 129, 96, Math.PI / 2)!;
  sim.issueMove(ally.id, goal.x, goal.z);
  refresh();
  assert.equal(acquire(), ally.id, 'the next valid target must win the scan');
  const owner = sim.spawnUnit(0, 'gunship', 127, 96, Math.PI / 2)!;
  sim.issueMove(owner.id, goal.x, goal.z);
  refresh();
  assert.equal(acquire(), owner.id);
  sim.issueAttack(b.id, a.id);
  assert.equal(acquire(), b.id);
  sim.issueStop(b.id);
  assert.equal(acquire(), b.id);
  sim.issueMove(b.id, 60, 96);
  b.vx = -6;
  assert.equal(acquire(), b.id, 'a rival moving away is not helping break the timer');
  b.vx = 6;
  sim.issueStop(a.id);
  assert.equal(acquire(), b.id, 'an idle defender still fights');
  sim.issueMove(a.id, 90, 96);
  assert.equal(acquire(), b.id, 'ordinary orders still use normal target acquisition');
});

test('a human seat can neither obtain nor be forced into passage, and no hidden orders are inspected', () => {
  const { sim, a, b, acquire, crisis } = encounter();
  const attack = passageObjective(sim, 1, crisis)!;
  assert.ok(marchingToObjective(a, attack));
  const seen = {
    id: b.id,
    team: b.team,
    x: b.x,
    z: b.z,
    vx: 5,
    vz: 0,
    state: 'MOVING',
    weapon: b.weapon,
    get moveGoal(): never {
      throw new Error('private rival destination');
    },
    get waypoints(): never {
      throw new Error('private rival queue');
    },
  };
  assert.ok(passingRival(sim, 1, attack, seen));
  assert.equal(
    passingRival(sim, 1, attack, {
      team: b.team,
      x: b.x,
      z: b.z,
      weapon: b.weapon,
      state: 'MOVING',
      vx: 5,
      hasRelicId: 1,
    }),
    false
  );
  sim.teams[b.team].isHuman = true;
  assert.equal(acquire(), b.id);
  sim.teams[b.team].isHuman = false;
  sim.teams[a.team].isHuman = true;
  assert.equal(acquire(), b.id);
  sim.issueAttack(a.id, b.id);
  sim._updateCombatUnit(a, SIM_DT);
  assert.equal(a.attackTargetId, b.id);
});

test('focus fire and siege kiting do not interrupt a countdown route but continue for home guards', () => {
  const { sim, a, b } = encounter();
  const cmd = aiOf(sim).squads;
  const siege = sim.spawnUnit(1, 'siege', 122, 95, Math.PI / 2)!;
  const partner = sim.spawnUnit(1, 'tank', 122, 97, Math.PI / 2)!;
  sim.issueMove([siege.id, partner.id], goal.x, goal.z, { attackMove: true });
  const guard = sim.spawnUnit(1, 'rocket', 121, 98, Math.PI / 2)!;
  const guard2 = sim.spawnUnit(1, 'rocket', 120, 100, Math.PI / 2)!;
  const units = [a, siege, partner, guard, guard2];
  cmd._handleFocusFireAndKiting(units, { units: [b], buildings: [] }, null, { x: 36, z: 120 });
  assert.equal(siege.state, 'ATTACK_MOVE');
  assert.equal(siege.attackTargetId, null);
  assert.equal(partner.attackTargetId, null);
  assert.equal(guard.attackTargetId, b.id);
  assert.equal(guard2.attackTargetId, b.id);
});

test('only the corresponding enabled public victory clock can authorize passage', () => {
  const { sim, crisis } = encounter();
  const actor = { state: 'MOVING', moveGoal: goal };
  for (const kind of ['sacred', 'relic'] as const) {
    const state = { ...crisis, kind, targetBuildingId: null };
    assert.equal(passageObjective(sim, 1, state), null);
    const timer = kind === 'sacred' ? sim.worldMechanics.sacredVictory : sim.relics.ascendance;
    assert.ok(timer);
    Object.assign(timer, { active: true, team: 0, timeLeft: 80 });
    const target = passageObjective(sim, 1, state);
    assert.ok(target && marchingToObjective(actor, target));
    assert.equal(passageObjective(sim, 1, crisis), null, 'an earlier clock supersedes the old goal');
    timer.active = false;
  }
  assert.equal(passageObjective(sim, 1, { ...crisis, timeLeft: Infinity }), null);
  sim.mutators.wonders = false;
  assert.equal(passageObjective(sim, 1, crisis), null);
  sim.mutators.wonders = true;
  sim.isNetClient = true;
  assert.equal(passageObjective(sim, 1, crisis), null, 'guests never decide who to pass');
});
