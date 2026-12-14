import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { SIM_DT } from '../src/game/config.js';
import { Simulation, type SimUnitState, type SimBuildingState } from '../src/game/simulation.js';
import { placeNearSpawn } from './helpers.js';
import { aiOf, strat, worldMech } from './simBatchHelpers.js';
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

function outpostEncounter() {
  const battle = encounter();
  const { sim, crisis, refresh } = battle;
  crisis.stage = 'alert';
  crisis.timeLeft = 220;
  strat(sim).wonderVictory.timeLeft = 220;
  const post = sim.placeBuilding(1, 'turret', 80, 45, { free: true, instant: true, ignoreInfluence: true });
  assert.ok(post);
  const spawn = (team: number, dx: number, dz: number) =>
    sim.spawnUnit(team, 'tank', post.x + dx, post.z + dz, Math.PI / 2)!;
  const column = [spawn(2, -8, 6), spawn(2, -6, 6), spawn(2, -4, 6)];
  const guards = [spawn(1, 0, 4), spawn(1, 2, 4)];
  sim.issueMove(
    column.map((u) => u.id),
    goal.x,
    goal.z,
    { attackMove: true }
  );
  refresh();
  const target = (u: SimUnitState | SimBuildingState) =>
    sim._findBestTarget(u.x, u.z, u.team, u.weapon!.range, u.weapon, u);
  return { ...battle, post, column, guards, target };
}

test('a visible column passes a rival AI outpost without provoking its turret or pulling in guards', () => {
  const { sim, post, guards, column, target, crisis, refresh } = outpostEncounter();
  const home = { x: 305, z: 325 };
  const defense = aiOf(sim).squads;
  const observed = { myBuildings: [post], underAttack: true, baseThreatPos: column[0] };
  defense._handleDefense([post], guards, column, observed, null, home, null, crisis);
  assert.equal(defense.activeDefendingIds.size, 0, 'a sighting by itself is not a raid');
  defense._handleFocusFireAndKiting(guards, { units: column, buildings: [] }, null, home, observed);
  aiOf(sim, 1).squads._handleFocusFireAndKiting(column, { units: guards, buildings: [post] }, null, home);
  for (const unit of [...guards, ...column]) {
    assert.equal(unit.attackTargetId, null);
    assert.equal(target(unit), null);
  }
  for (let i = 0; i < 15; i++) {
    sim._updateBuildings(SIM_DT);
    for (const unit of [...guards, ...column]) sim._updateCombatUnit(unit, SIM_DT);
    refresh();
  }
  assert.equal(post.cooldown, 0);
  assert.equal(target(post), null);
  assert.ok(column[0].x > post.x - 8);
  sim.issueAttack(column[0].id, post.id);
  assert.equal(target(post)?.id, column[0].id, 'a direct attack immediately breaks passage for its issuer');
  defense._handleDefense([post], guards, column, observed, null, home, null, crisis);
  assert.equal(guards[0].attackTargetId, column[0].id);
});

test('outposts continue to target lone raiders, shooters, carriers and humans during a shared countdown', () => {
  const { sim, post, column, target } = outpostEncounter();
  const [lead, second, third] = column;
  lead.hasRelicId = 4;
  assert.equal(target(post)?.id, lead.id);
  lead.hasRelicId = null;
  lead.firingRevealTimer = 0.5;
  assert.equal(target(post)?.id, lead.id);
  lead.firingRevealTimer = 0;
  sim.teams[2].isHuman = true;
  assert.equal(target(post)?.team, 2);
  sim.teams[2].isHuman = false;
  sim.teams[1].isHuman = true;
  assert.equal(target(post)?.team, 2);
  sim.teams[1].isHuman = false;
  second.hp = third.hp = 0;
  assert.equal(target(post)?.id, lead.id, 'a lone raider cannot claim formation protection');
});

test('an occupied ruin withholds its volley until a member of the passing column attacks', () => {
  const { sim, post, column, refresh } = outpostEncounter();
  const world = worldMech(sim);
  const ruin = world.garrisons[0];
  ruin.x = post.x - 6;
  ruin.z = post.z + 12;
  ruin.cooldown = 0;
  const droid = sim.spawnUnit(1, 'droid', ruin.x, ruin.z)!;
  assert.ok(world.enterGarrison(droid, ruin.id));
  refresh();
  const before = column.map((u) => u.hp);
  world._updateGarrisons(SIM_DT);
  assert.equal(ruin.cooldown, 0);
  assert.deepEqual(
    column.map((u) => u.hp),
    before
  );
  sim.issueAttack(column[0].id, post.id);
  world._updateGarrisons(SIM_DT);
  assert.ok(ruin.cooldown > 0);
  assert.ok(column[0].hp < before[0]);
});

test('an AI yard is protected even when an enemy column appears to be traveling toward a third team', () => {
  const { sim, refresh } = encounter();
  const yard = sim.buildings.find((b) => b.team === 1 && b.type === 'yard')!;
  const troops = [1, 2, 3].map((i) => sim.spawnUnit(2, 'tank', yard.x + 8, yard.z + i * 2)!);
  const sentry = sim.spawnUnit(1, 'tank', yard.x + 9, yard.z)!;
  sim.issueMove(
    troops.map((u) => u.id),
    goal.x,
    goal.z
  );
  for (const u of troops) u.yaw = Math.atan2(goal.x - u.x, goal.z - u.z);
  refresh();
  const target = sim._findBestTarget(sentry.x, sentry.z, 1, 12, sentry.weapon, sentry);
  assert.ok(troops.some((u) => u.id === target?.id));
});

test('a Wonder march passes rival workers on their routes and outposts already firing elsewhere', () => {
  const { sim, a, b, refresh, acquire } = encounter();
  b.hp = 0;
  const hauler = sim.spawnUnit(2, 'salvager', a.x + 4, a.z)!;
  refresh();
  assert.equal(acquire(), undefined, 'a worker away from a post should not provoke a fight');
  strat(sim).wonderVictory.active = false;
  assert.equal(acquire(), hauler.id, 'ordinary competition resumes when the countdown ends');
  const { post, target, column, guards } = outpostEncounter();
  post.cooldown = 0.6;
  for (const guard of guards) guard.hp = 0;
  assert.equal(target(column[0]), null, 'a tower cooldown does not identify its target');
});

test('an outpost recognizes a fast straggler by motion and still responds to a direct attack', () => {
  const { sim, post, column, target, refresh } = outpostEncounter();
  const [lead, second, third] = column;
  second.hp = third.hp = 0;
  lead.vx = 4;
  lead.vz = 0;
  refresh();
  assert.equal(target(post), null);
  sim.issueAttack(lead.id, post.id);
  assert.equal(target(post)?.id, lead.id);
});

test('a committed army and its outposts keep restraint through bends and bursts of passing fire', () => {
  const { sim, post, guards, column, target, crisis } = outpostEncounter();
  const commander = aiOf(sim).squads;
  const own = guards[0];
  commander.lastWaveIds.add(own.id);
  sim.issueMove(own.id, goal.x, goal.z);
  for (const u of column) {
    u.vx = -2;
    u.vz = 4;
    u.firingRevealTimer = 1;
  }
  assert.equal(target(post), null);
  assert.equal(target(own), null);
  const patrol = guards[1];
  commander._handleDefense([post], [patrol], column, { myBuildings: [post] }, null, { x: 305, z: 325 }, null, crisis);
  assert.equal(patrol.attackTargetId, null);
  sim.issueAttack(column[0].id, post.id);
  assert.equal(target(post)?.id, column[0].id, 'a direct aggressor is still a threat');
  strat(sim).wonderVictory.active = false;
  assert.equal(target(own)?.team, 2);
});

test('a visible rival engaging the leader’s defenses keeps passage while our sighting is current', () => {
  const { sim, a, b, acquire } = encounter();
  const controller = aiOf(sim);
  const tower = placeNearSpawn(sim, 0, 'turret')!;
  assert.ok(tower);
  sim.time = 101;
  sim.issueAttack(b.id, tower.id);
  b._engagedTargetId = tower.id;
  b.firingRevealTimer = 1;
  const seen = { team: 0, lastSeen: 101 };
  controller.knownEnemyBuildings.set(tower.id, {
    ...seen,
    ...tower,
    team: 0,
    isDefense: true,
    isProduction: false,
    isYard: false,
    hpEst: tower.hp,
  });
  assert.equal(acquire(), undefined, 'a stopped battery is still helping');
  sim.time += 3;
  assert.equal(acquire(), b.id, 'a stale sighting is insufficient');
  sim.issueAttack(b.id, a.id);
  b._engagedTargetId = a.id;
  assert.equal(acquire(), b.id, 'a direct attack remains hostile');
});
