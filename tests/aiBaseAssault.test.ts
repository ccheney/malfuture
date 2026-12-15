import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { AI_DIFFICULTIES, SIM_DT, UNITS } from '../src/game/config.js';
import { assaultPower, chooseBaseAssault } from '../src/game/ai/baseAssault.js';
import { columnSpeed } from '../src/game/ai/timedAssault.js';
import { AIInfluenceMap } from '../src/game/ai/influenceMap.js';
import {
  AIPerception,
  type AIBuildingState,
  type AISimulationLike,
  type AIUnitState,
  type KnownGarrison,
} from '../src/game/ai/perception.js';
import type { AICommander } from '../src/game/ai.js';
import { Simulation } from '../src/game/simulation.js';
import { handleInteractiveMapPlays } from '../src/game/ai/mapTactics.js';
import { AISquadCommander } from '../src/game/ai/squadCommander.js';
import { AIUtilityBrain } from '../src/game/ai/utilityBrain.js';
import { placeNearSpawn } from './helpers.js';
import { aiOf, strat } from './simBatchHelpers.js';

function building(id: number, team: number, x: number, type = 'yard'): AIBuildingState {
  return { id, type, team, x, z: 40, tx: x / 2, tz: 20, w: 4, h: 4, hp: 900, maxHp: 900 };
}

function squad(team: number, type: string, count: number, x: number): AIUnitState[] {
  return Array.from({ length: count }, (_, i) => ({
    id: team * 10_000 + x * 20 + i,
    team,
    type,
    hp: 300,
    maxHp: 300,
    x: x + (i % 3),
    z: 40 + Math.floor(i / 3),
    weapon: UNITS[type].weapon,
    state: 'IDLE',
  }));
}

function battlefield() {
  const home = building(1, 0, 40);
  const fortified = building(2, 1, 126);
  const exposed = building(3, 2, 212);
  const army = squad(0, 'tank', 6, 53);
  const moves: Array<{ ids: number[]; x: number; attackMove?: boolean; queue?: boolean }> = [];
  const attacks: Array<{ ids: number[]; target: number | string }> = [];
  const sim: AISimulationLike = {
    time: 700,
    gameMode: 'skirmish',
    teams: [1, 2, 3, 4, 5, 6].map((allianceTeam) => ({ allianceTeam })),
    // Team 4's closer yard and the extra defenders at x=215 are hidden.
    fog: { isWorldVisible: (x) => x > 35 && x < 215 },
    buildings: [home, fortified, exposed, building(4, 4, 34), building(5, 1, 130, 'artillery')],
    units: [
      ...army,
      ...squad(1, 'tank', 10, 123),
      ...squad(2, 'tank', 7, 209),
      ...squad(2, 'siege', 12, 215),
      ...squad(3, 'tank', 12, 189),
      ...squad(5, 'harvester', 1, 94),
    ],
    issueMove: (ids, x, _z, opts) => moves.push({ ids, x, ...opts }),
    issueAttack: (ids, target) => attacks.push({ ids, target }),
  };
  const perception = new AIPerception(sim, 0, AI_DIFFICULTIES.hard);
  const cmd = new AISquadCommander(sim, 0, AI_DIFFICULTIES.hard);
  const brain = new AIUtilityBrain(0, 'ironbloom', AI_DIFFICULTIES.hard, 743);
  return { sim, home, exposed, army, perception, cmd, brain, moves, attacks };
}

test('AI deploys logistics and fleet command behind armor, then withdraws damaged support', () => {
  const { sim, home, army, cmd, perception, moves } = battlefield();
  const rig = squad(0, 'logistics', 1, 51)[0];
  const lev = squad(0, 'leviathan', 1, 52)[0];
  lev.hasRelicId = 777;
  sim.buildings = [home];
  for (const u of army) {
    u.x += 50;
    u.state = 'ATTACK_MOVE';
    cmd.lastWaveIds.add(u.id);
  }
  sim.units = [...army, rig, lev];
  sim.unitById = new Map(sim.units.map((u) => [u.id, u]));
  sim.relics = { relics: [{ id: 777, carrierId: lev.id, carrierTeam: 0, x: lev.x, z: lev.z }] };
  const advance = () => {
    moves.length = 0;
    cmd.secureCarriers();
    cmd.update(1, perception.perceive(true));
  };
  const orders = (unit: AIUnitState) => moves.filter((m) => m.ids.includes(unit.id));
  advance();
  assert.equal(assaultPower([rig, lev]), 0);
  assert.equal(cmd.relicAssignments.has(lev.id), false);
  for (const u of [rig, lev]) {
    assert.equal(orders(u).length, 1);
    assert.equal(orders(u)[0].attackMove, false);
    assert.ok(orders(u)[0].x > 85 && orders(u)[0].x < 103);
    u.x = 98;
  }
  assert.ok(orders(lev)[0].x < orders(rig)[0].x);
  rig.hp = 0.34 * rig.maxHp;
  lev.hp = 0.39 * lev.maxHp;
  advance();
  assert.equal(orders(rig)[0].x, home.x);
  assert.equal(orders(lev)[0].x, home.x);
});

test('visible repair rigs and active command hulls are priority targets but never provide direct firepower', () => {
  const { sim, army, cmd, attacks, home, perception } = battlefield();
  const enemy = squad(1, 'tank', 1, 60)[0];
  const rig = squad(1, 'logistics', 1, 61)[0];
  const lev = squad(1, 'leviathan', 1, 62)[0];
  const focus = () => {
    attacks.length = 0;
    const snap = perception.perceive(true)!;
    cmd._handleFocusFireAndKiting(army, cmd._collectVisibleEnemies(snap.fog ?? null, snap), null, home, snap);
    return attacks[0]?.target;
  };
  sim.units = [...army, enemy, rig, lev];
  sim.buildings = [home];
  assert.equal(focus(), rig.id);
  rig.x = 222;
  assert.equal(focus(), lev.id);
  lev.x = 222;
  assert.equal(focus(), enemy.id);
  assert.equal(assaultPower([rig, lev]), 0);
});

test('a six-player assault compares forces at one known base, including its allies', () => {
  const { sim, home, exposed, army, perception, brain } = battlefield();
  const snap = perception.perceive();
  assert.ok(snap);
  const power = assaultPower(army);
  const plan = (difficulty: string) => chooseBaseAssault(sim, 0, snap, home, power, difficulty);
  assert.equal(plan('hard')?.target.id, exposed.id);
  assert.equal(plan('hard')?.canContest, true, 'six tanks can risk facing seven on Hard');
  assert.equal(plan('normal')?.canContest, false);
  assert.equal(brain.evaluate(sim, snap).shouldAttackWave, true);
  assert.equal(assaultPower([...army, ...squad(0, 'dropship', 4, 16), ...squad(0, 'interceptor', 3, 66)]), power);
  // Team 3's nearby armor only counts once it actually defends team 2.
  assert.ok(sim.teams);
  sim.teams[3].allianceTeam = sim.teams[2].allianceTeam;
  assert.equal(plan('hard')?.canContest, false);
});

test('a visible second-stage Wonder is a more urgent objective than a nearby ordinary yard', () => {
  const { sim, home, army, perception, brain } = battlefield();
  const wonder = { ...building(12, 2, 150, 'wonder'), wonderStage: 2 };
  sim.buildings = [home, building(22, 1, 115), wonder];
  sim.units = army;
  const snap = perception.perceive()!;
  assert.equal(brain.evaluate(sim, snap).contestKind, 'wonder');
  assert.equal(chooseBaseAssault(sim, 0, snap, home, assaultPower(army), 'hard')?.target.id, wonder.id);
  sim.mutators = { wonders: false };
  assert.equal(chooseBaseAssault(sim, 0, snap, home, assaultPower(army), 'hard')?.target.id, 22);
});

test('a countdown approach can bypass a fortified front but cannot consume the remaining clock', () => {
  const field = new AIInfluenceMap(360);
  field._walkable.fill(1);
  const from = { x: 60, z: 180 },
    target = { x: 300, z: 180 };
  const direct = field.findCountdownApproach(from, target, 180)!;
  assert.ok(Math.abs(direct.z - target.z) < 10);
  field._forEachGridCell((_gx, _gz, idx, x, z) => {
    if (x > 183 && x < 292 && Math.abs(z - target.z) < 20) field.threat[idx] = 18;
  });
  const flank = field.findCountdownApproach(from, target, 180)!;
  assert.ok(Math.abs(flank.z - target.z) > 42);
  assert.ok(Math.hypot(flank.x - from.x, flank.z - from.z) + Math.hypot(flank.x - target.x, flank.z - target.z) <= 294);
  assert.equal(field.findCountdownApproach(from, target, 8), null);
  field._walkable.fill(0);
  assert.equal(field.findCountdownApproach(from, target, 100), null);
});

test('the final approach targets the visible countdown structure while leaving carriers out', () => {
  const { sim, home, army, cmd, perception, brain, attacks } = battlefield();
  const wonder = { ...building(7, 1, 93, 'wonder'), wonderStage: 3 };
  const distraction = building(8, 1, 59, 'turret');
  const launcher = building(9, 0, 42, 'superweapon');
  sim.strategy = { wonderVictory: { team: 1, active: true, buildingId: 7, timeLeft: 220 } };
  sim.buildings = [home, wonder, distraction, launcher];
  sim.units = army;
  const snap = perception.perceive()!;
  const threat = brain.evaluate(sim, snap).crisisState!;
  assert.equal(threat.targetBuildingId, wonder.id);
  cmd._activeCrisisState = threat;
  for (const u of army) {
    u.state = 'MOVING';
    cmd.lastWaveIds.add(u.id);
  }
  army[0].hasRelicId = 2;
  const focus = (seen: AIBuildingState[]) =>
    cmd._handleFocusFireAndKiting(army, { units: [], buildings: seen }, null, home, snap);
  focus([distraction]);
  assert.equal(attacks.length, 0, 'a location alone is insufficient for a direct order');
  focus([distraction, wonder]);
  assert.equal(attacks.length, 0, 'keep firing in passing when the Wonder is still out of range');
  for (const unit of army) unit.x = 80;
  focus([distraction, wonder]);
  assert.deepEqual(attacks, [{ ids: army.slice(1).map((u) => u.id), target: wonder.id }]);
  const powers: string[] = [];
  sim.castPower = (_team, id, x, z) => {
    powers.push([id, x, z].join('/'));
    return true;
  };
  cmd._handleTacticalAbilitiesAndPowers(
    { powerCooldowns: { recon_sweep: 12, emp_shockwave: 12, catalyst_strike: 0 } },
    [home, launcher],
    [],
    sim.fog ?? null,
    snap,
    home,
    [distraction, wonder],
    army,
    threat
  );
  assert.deepEqual(powers, ['catalyst_strike/93/40']);
});

test('Hard can break a live Wonder timer with the column already on the way', () => {
  const sim = new Simulation({ mapId: 'rustbasin', difficulty: 'hard', seed: 31781 });
  const ai = aiOf(sim);
  sim.teams[0].credits = 20000;
  sim.teams[0].alloy = 8000;
  const wonder = placeNearSpawn(sim, 0, 'wonder', { free: true, instant: true }, 5, 0)!;
  assert.ok(wonder);
  for (let stage = 2; stage <= 3; stage++)
    assert.ok(sim.executeNetCommand(0, 'advanceWonder', { buildingId: wonder.id }));
  assert.ok(strat(sim).wonderVictory.active);
  const units = [];
  for (let i = 0; i < 12; i++) {
    const u = sim.spawnUnit(ai.team, 'tank', wonder.x + 27 + (i % 4) * 2, wonder.z + Math.floor(i / 4) * 2)!;
    units.push(u.id);
    ai.squads.lastWaveIds.add(u.id);
  }
  sim.issueMove(units, wonder.x + 12, wonder.z);
  sim._updateFog();
  for (let i = 0; i < 1200 && strat(sim).wonderVictory.active; i++) sim.step(SIM_DT);
  assert.ok(wonder.hp <= 0);
  assert.equal(strat(sim).wonderVictory.active, false);
  assert.equal(sim.gameOver, false);
});

test('an imminent Wonder win redirects a marching wave once, without giving away a hidden target', () => {
  const { sim, home, cmd, perception, brain, moves, attacks } = battlefield();
  const column = squad(0, 'tank', 12, 58);
  const wonder = { ...building(12, 2, 270, 'wonder'), wonderStage: 3 };
  sim.buildings = [home, building(2, 1, 118), wonder];
  sim.units = column;
  sim.strategy = { wonderVictory: { active: true, team: 2, buildingId: 12, timeLeft: 48 } };
  for (const u of column) {
    u.state = 'MOVING';
    u.moveGoal = { x: 89, z: 40 };
    u.waypoints = [{ x: 118, z: 40 }];
    cmd.lastWaveIds.add(u.id);
  }
  const snap = perception.perceive()!;
  snap.wonderPingTarget = { team: 2, time: 700, x: 270, z: 40 };
  const goal = brain.evaluate(sim, snap);
  assert.equal(goal.crisisTargetBuildingId, null);
  assert.equal(goal.crisisStage, 'desperation');
  const respond = () => cmd._handleAttackWaves({}, column, sim.fog ?? null, snap, null, goal, home);
  respond();
  assert.equal(moves.length, 2);
  assert.equal(moves[1].x, 270);
  assert.equal(moves[1].queue, true);
  assert.equal(moves[1].ids.length, column.length);
  for (const u of column) {
    u.moveGoal = { x: 241, z: 40 };
    u.waypoints = [{ x: 270, z: 40 }];
  }
  respond();
  assert.equal(moves.length, 2, 'the queued destination already matches the imminent win');
  assert.deepEqual(attacks, [], 'the ping permits travel, not a targeted attack through fog');
});

test('a small incursion draws a local response while the armored column continues to a remembered yard', () => {
  const { sim, home, exposed, army, perception, cmd, brain, attacks, moves } = battlefield();
  const reserve = squad(0, 'droid', AI_DIFFICULTIES.hard.garrisonReserve, 40);
  const [raider] = squad(1, 'droid', 1, 44);
  sim.units?.push(...reserve, raider);
  perception.perceive();
  sim.fog = { isWorldVisible: (x) => x > 35 && x < 60 };
  const snap = perception.perceive(true);
  assert.ok(snap?.underAttack);
  const goal = brain.evaluate(sim, snap);
  cmd.waveTimer = 90;
  cmd._handleDefense([home], snap.myUnits, [raider], snap, null, home);
  assert.equal(attacks[0].target, raider.id);
  assert.equal(attacks[0].ids.length, 2);
  cmd._handleAttackWaves({}, snap.myUnits, sim.fog, snap, null, goal, home);
  assert.equal(moves[0]?.attackMove, false, 'move through incidental opposition on the approach');
  assert.equal(moves[1]?.x, exposed.x);
  assert.equal(moves[1].attackMove, true);
  assert.equal(moves[1].queue, true);
  assert.deepEqual(new Set(moves[0].ids), new Set(army.map((u) => u.id)));
  assert.equal(attacks.length, 1, 'only the live raider can receive a direct attack');
  cmd._handleAttackWaves({}, snap.myUnits, sim.fog, snap, null, goal, home);
  assert.equal(moves.length, 2, 'respect wave cooldown');
});

test('a smaller Hard group can break a long pause against an unguarded base, but not against a defended one', () => {
  const { sim, home, exposed, cmd, perception, moves } = battlefield();
  const troops = [...squad(0, 'tank', 2, 55), ...squad(0, 'droid', 5, 44)];
  sim.buildings = [home, exposed];
  sim.units = [...troops, ...squad(2, 'tank', 2, 211)];
  const launch = (cooldowns: number) => {
    cmd.waveTimer = cooldowns * cmd.waveCooldownSec;
    cmd._handleAttackWaves({}, troops, null, perception.perceive(true), null, null, home);
  };
  launch(3);
  assert.equal(moves.length, 0);
  sim.units = troops;
  sim.time = 720;
  launch(2);
  assert.equal(moves.length, 0);
  launch(3);
  assert.equal(moves.at(-1)?.x, exposed.x);
  assert.equal(moves.at(-1)?.ids.length, 5);
});

test('Easy waits through its grace period and can then send a modest group at a soft target', () => {
  const { sim, home, exposed, perception, moves } = battlefield();
  const easy = new AISquadCommander(sim, 0, AI_DIFFICULTIES.easy);
  const troops = squad(0, 'droid', 7, 52);
  sim.units = troops;
  sim.buildings = [home, exposed];
  const snap = perception.perceive();
  assert.ok(snap);
  const update = () => {
    easy.waveTimer = 180;
    easy._handleAttackWaves({}, troops, null, snap, null, null, home);
  };
  sim.time = AI_DIFFICULTIES.easy.attackGraceSec - 1;
  update();
  assert.equal(moves.length, 0);
  sim.time = 500;
  update();
  assert.equal(moves.at(-1)?.x, exposed.x);
  assert.equal(moves.at(-1)?.ids.length, 5);
});

test('a large attack can recall nearby reinforcements while the base is threatened', () => {
  const { sim, home, army, perception, cmd, brain, moves } = battlefield();
  const incoming = squad(1, 'tank', 10, 44);
  sim.units?.push(...incoming);
  army[0].state = 'ATTACK_MOVE';
  cmd.lastWaveIds.add(army[0].id);
  const snap = perception.perceive();
  assert.ok(snap);
  cmd.waveTimer = 90;
  cmd._handleDefense([home], army, incoming, snap, null, home);
  assert.equal(cmd.activeDefendingIds.size, army.length);
  assert.equal(cmd.lastWaveIds.size, 0);
  cmd._handleAttackWaves({}, army, null, snap, null, brain.evaluate(sim, snap), home);
  assert.equal(moves.length, 0);
});

test('gunships can reach visible deployed Striders behind a tank screen without following them through fog', () => {
  const { sim, home, cmd, attacks, perception } = battlefield();
  const air = squad(0, 'gunship', 2, 44);
  const line = squad(0, 'tank', 3, 51);
  const [escort] = squad(1, 'tank', 1, 61);
  const [siege] = squad(1, 'siege', 1, 76);
  siege.anchored = true;
  const defenders = [...line, ...air];
  sim.units = [...defenders, escort, siege];
  sim.buildings = [home];
  const snap = perception.perceive()!;
  cmd._handleDefense([home], defenders, [escort, siege], snap, null, home);
  assert.deepEqual(attacks.find((a) => a.target === siege.id)?.ids, air.map((u) => u.id).reverse());
  assert.deepEqual(new Set(attacks.find((a) => a.target === escort.id)?.ids), new Set(line.map((u) => u.id)));
  attacks.length = 0;
  cmd._handleDefense([home], defenders, [], snap, null, home);
  assert.equal(attacks.length, 0, 'a remembered position is not a live target');
  cmd._handleDefense([home], defenders, [siege], snap, null, home);
  assert.ok(
    attacks.some((a) => a.target === siege.id),
    'the battery alone is already within firing distance of the yard'
  );
});

test('focus fire stays on each front and leaves marching attack orders intact', () => {
  const { cmd, home, attacks } = battlefield();
  const left = squad(0, 'tank', 3, 58);
  const right = squad(0, 'tank', 3, 198);
  const marching = squad(0, 'tank', 3, 64);
  for (const u of marching) {
    cmd.lastWaveIds.add(u.id);
    u.state = 'ATTACK_MOVE';
    u.moveGoal = { x: 210, z: 40 };
  }
  const [a] = squad(2, 'droid', 1, 66);
  const [b] = squad(1, 'tank', 1, 208);
  cmd._handleFocusFireAndKiting([...left, ...right, ...marching], { units: [a, b], buildings: [] }, null, home);
  assert.deepEqual(attacks, [
    { ids: left.map((u) => u.id), target: a.id },
    { ids: right.map((u) => u.id), target: b.id },
  ]);
});

test('infantry stay out of an evacuated ruin until repairs and the nearby threat have cleared', () => {
  const { sim, cmd, home, perception } = battlefield();
  const ruin: KnownGarrison = {
    id: 12,
    type: 'fortified_ruin',
    x: 46,
    z: 40,
    owner: 0,
    occupantCount: 1,
    maxOccupants: 4,
    hp: 10,
    maxHp: 100,
    destroyed: false,
    lastSeen: 700,
  };
  const orders: string[] = [];
  sim.executeNetCommand = (_team, command) => {
    orders.push(command);
    return true;
  };
  const reserve = squad(0, 'droid', 1, 46);
  const update = () =>
    cmd._handleGarrisons(reserve, { ...perception.perceive(true), knownGarrisons: [ruin] }, null, home);
  update();
  ruin.occupantCount = 0;
  ruin.owner = -1;
  update();
  const [flamer] = squad(2, 'flamer', 1, 50);
  sim.units?.push(flamer);
  ruin.hp = 100;
  update();
  assert.deepEqual(orders, ['ungarrison']);
  sim.units?.pop();
  sim.time = 706;
  update();
  assert.deepEqual(orders, ['ungarrison', 'garrison']);
});

test('an exposed carrier attracts nearby interceptors and loses them on escape', () => {
  const { cmd, sim, home, army, attacks, perception } = battlefield();
  const [carrier] = squad(2, 'scout', 1, 197);
  sim.relics = { relics: [{ id: 7, x: 197, z: 40, carrierId: carrier.id, carrierTeam: 2, exposed: true }] };
  const snap = perception.perceive();
  assert.ok(snap);
  cmd._handleRelicReturnAndIntercept([home], army, [carrier], snap);
  assert.equal(attacks.length, 0, 'slow vehicles cannot catch a scout across the map');
  const local = squad(0, 'tank', 4, 191);
  const combined = [...army, ...local];
  cmd._handleRelicReturnAndIntercept([home], combined, [carrier], snap);
  assert.deepEqual(new Set(attacks[0].ids), new Set(local.map((u) => u.id)));
  for (const u of local) u.attackTargetId = carrier.id;
  local[0].attackTargetId = 99;
  const stopped: number[] = [];
  sim.executeNetCommand = (_team, order, payload) => {
    if (order === 'stop') stopped.push(...(payload?.unitIds as number[]));
    return true;
  };
  carrier.x += 60;
  cmd._pruneState(combined, [home], [carrier], snap);
  assert.deepEqual(new Set(stopped), new Set(local.slice(1).map((u) => u.id)));
  assert.equal(cmd.relicAssignments.size, 0);
});

test('a passing train draws local idle fire without pulling a marching army off course', () => {
  const { sim, home, army, perception } = battlefield();
  const train = { x: 58, z: 40, hp: 500 };
  sim.worldMechanics = { maglev: { active: true, train, waystations: [{ id: 34, x: 126, z: 40, owner: 1 }] } };
  const snap = perception.perceive();
  assert.ok(snap);
  const commands: { order: string; ids: number[] }[] = [];
  sim.executeNetCommand = (_team, order, payload) => {
    commands.push({ order, ids: payload?.unitIds as number[] });
    return true;
  };
  army[0].state = 'ATTACK_MOVE';
  const update = () => handleInteractiveMapPlays(sim, 0, army, snap, home, (t) => t > 0);
  const ids = update().maglevAttackUnitIds;
  assert.equal(ids.length, 3);
  assert.ok(!ids.includes(army[0].id));
  for (const u of army) if (ids.includes(u.id)) u.attackTargetId = 'maglev:train';
  update();
  train.x += 60;
  update();
  assert.deepEqual(commands, [
    { order: 'attackTarget', ids },
    { order: 'stop', ids },
  ]);
});

test('a Hard mixed column reaches and destroys an unprotected scouted base after meeting its scouts', () => {
  const sim = new Simulation({ mapId: 'rustbasin', difficulty: 'hard', seed: 90210, aiFaction: 'ironbloom' });
  const target = sim.buildings.find((b) => b.team === 0 && b.type === 'yard')!;
  const home = sim.buildings.find((b) => b.team === 1 && b.type === 'yard')!;
  const commander = sim.aiControllers[0] as AICommander;
  // A deployed column 60 world units outside the target, with the enemy
  // yard observed by a scout who immediately withdraws.
  const a = Math.atan2(target.z - home.z, target.x - home.x);
  const types = [
    'tank',
    'tank',
    'rocket',
    'siege',
    'railgun',
    'tank',
    'rocket',
    'siege',
    'tank',
    'gunship',
    'tank',
    'tank',
  ];
  const column = types.map((type, i) =>
    sim.spawnUnit(
      1,
      type,
      target.x - 60 * Math.cos(a) + (i % 4) * 2,
      target.z - 60 * Math.sin(a) + Math.floor(i / 4) * 2
    )!
  );
  const scout = sim.spawnUnit(1, 'scout', target.x + 8, target.z - 3)!;
  sim.time = 660;
  sim._updateFog();
  commander.perception.perceive(true);
  commander.squads.waveTimer = 90;
  sim.issueMove(scout.id, home.x, home.z);
  let peak = 0;
  for (let i = 0; i < 100 / SIM_DT && !sim.gameOver; i++) {
    sim.step(SIM_DT);
    if (i % 20 === 0) {
      const close = column.filter((u) => u.hp > 0 && Math.hypot(u.x - target.x, u.z - target.z) <= 40);
      peak = Math.max(peak, close.length);
    }
  }
  assert.ok(peak >= 5, 'the actual troops arrive together');
  assert.equal(sim.winner, 1);
});

test('six independent commanders use the leading public Wonder clock to rally and attack as groups', () => {
  const { sim, home, moves } = battlefield();
  const target = { ...building(122, 0, 192, 'wonder'), wonderStage: 3 };
  sim.strategy = { wonderVictory: { team: 0, active: true, buildingId: target.id, timeLeft: 239, duration: 240 } };
  sim.buildings = [target, ...[1, 2, 3, 4, 5].map((t) => building(200 + t, t, 40 + t * 8))];
  sim.units = sim.teams!.flatMap((_, t) => [...squad(t, 'tank', 10, 40 + t * 8), ...squad(t, 'siege', 3, 46 + t * 8)]);
  for (const [team, state] of sim.teams!.entries()) {
    const commander = new AISquadCommander(sim, team, AI_DIFFICULTIES.hard);
    const perception = new AIPerception(sim, team, AI_DIFFICULTIES.hard);
    const brain = new AIUtilityBrain(team, 'ironbloom', AI_DIFFICULTIES.hard, team);
    const own: AIUnitState[] = sim.units.filter((u) => u.team === team);
    const snap = perception.perceive(true)!;
    const decide = (seconds: number) => {
      sim.strategy!.wonderVictory!.timeLeft = seconds;
      const goal = brain.evaluate(sim, snap);
      commander.waveTimer = 150;
      commander._handleAttackWaves(state, own, sim.fog!, snap, null, goal, home);
      return goal;
    };
    moves.length = 0;
    const initial = decide(239);
    assert.equal(initial.deferWonder, true);
    assert.equal(initial.allInPush, team !== 0);
    assert.equal(moves.length, 0, 'no premature rush across the map');
    const goal = decide(116);
    if (team === 0) {
      assert.equal(goal.shouldDefend, true);
      assert.equal(goal.shouldAttackWave, false);
      assert.equal(moves.length, 0);
    } else {
      assert.equal(moves.length, 2);
      assert.equal(moves[0].attackMove, false);
      assert.equal(moves[1].queue, true);
      assert.equal(moves[1].x, target.x);
      assert.deepEqual(new Set(moves[1].ids), new Set(own.map((u) => u.id)));
    }
  }
});

test('the same public window sends distant forces first and waits briefly for a paid siege unit', () => {
  const { sim, home, moves, brain, perception, cmd } = battlefield();
  const target = { ...building(401, 1, 200, 'wonder'), wonderStage: 3 };
  sim.strategy = { wonderVictory: { team: 1, active: true, buildingId: target.id, timeLeft: 158, duration: 240 } };
  sim.buildings = [home, target, building(12, 1, 195, 'artillery'), building(13, 1, 186, 'turret')];
  const army = squad(0, 'tank', 16, 40);
  sim.units = army;
  const snap = perception.perceive(true)!;
  const queued = { type: 'siege', progress: 14, buildTime: 18.5 };
  const queues = { vehicle: [queued], droid: [], building: [], research: [] };
  const dispatch = (units: AIUnitState[]) => {
    moves.length = 0;
    cmd.waveTimer = 100;
    cmd._handleAttackWaves({ queues }, units, sim.fog!, snap, null, brain.evaluate(sim, snap), home);
    return moves.at(-1)?.ids.length ?? 0;
  };
  assert.equal(dispatch(army), 0, 'finish the strider');
  queues.vehicle.length = 0;
  assert.equal(dispatch(squad(0, 'tank', 16, 130)), 0, 'short approach still has time to assemble');
  assert.equal(dispatch(army.slice(0, 3)), 0, 'do not feed an early trickle into a fort');
  assert.equal(dispatch(army), 16, 'no income and no vehicle due, take the window');
  sim.strategy.wonderVictory!.timeLeft = 47;
  queues.vehicle.push(queued);
  assert.equal(dispatch(army.slice(0, 4)), 4, 'last useful departure takes priority over reinforcements');
});

test('pressure from a neighboring rival breaks a tie between otherwise comparable objectives', () => {
  const { sim, home, perception } = battlefield();
  sim.buildings = [home, building(15, 1, 122), building(16, 2, 132)];
  sim.units = [];
  const snap = perception.perceive(true)!;
  const target = () => chooseBaseAssault(sim, 0, snap, home, 20, 'hard')!.target.team;
  assert.equal(target(), 1);
  const neighbors = snap.counterIntel!.rivals;
  neighbors.get(1)!.priority = 0;
  neighbors.get(2)!.priority = 1;
  assert.equal(target(), 2);
});

test('a scouted vault with the last missing core can draw the whole column past an easier yard', () => {
  const { sim, home, perception, cmd, moves } = battlefield();
  sim.relics = { ascendance: { active: false, totalCores: 3 } };
  sim.buildings = [home, building(12, 1, 114), building(13, 1, 154, 'tech')];
  sim.units = squad(0, 'tank', 16, 45);
  const snap = perception.perceive(true)!;
  const objective = () => chooseBaseAssault(sim, 0, snap, home, 42, 'hard')!.target;
  assert.equal(objective().id, 12);
  snap.knownRelics = [0, 0, 1].map((owner, id) => ({
    id,
    x: owner ? 154 : 40,
    z: 40,
    socketBuildingId: owner ? 13 : home.id,
    socketTeam: owner,
    carrierId: null,
    carrierTeam: -1,
    exposed: false,
    visible: true,
    lastSeen: 700,
    cooldown: 0,
  }));
  assert.equal(objective().id, 13);
  cmd.waveTimer = 250;
  cmd._handleAttackWaves({}, sim.units, sim.fog!, snap, null, null, home);
  assert.equal(moves.at(-1)?.x, 154);
  assert.equal(moves.at(-1)?.ids.length, 16 - cmd.garrisonReserve);
  snap.knownEnemyBuildings.delete(13);
  assert.equal(objective().id, 12, 'socket history cannot restore a vanished building');
});

test('a timed column keeps its tanks just ahead of the slow battery and releases them on contact', () => {
  const sim = new Simulation({ mapId: 'rustbasin', difficulty: 'brutal', seed: 31781 });
  const ai = aiOf(sim) as AICommander;
  const screen = sim.spawnUnit(ai.team, 'tank', 86, 40)!;
  const rear = sim.spawnUnit(ai.team, 'siege', 78, 40)!;
  const target = { x: 260, z: 40 };
  const clock = strat(sim).wonderVictory;
  Object.assign(clock, { active: true, timeLeft: 220, team: 0, buildingId: 4555 });
  const crisis = ai.brain.evaluate(sim, ai.perception.perceive(true)!).crisisState!;
  ai.lastGoal = { ...ai.lastGoal, crisisState: { ...crisis, targetPos: target } };
  for (const u of [screen, rear]) {
    ai.squads.lastWaveIds.add(u.id);
    Object.assign(u, {
      state: 'MOVING',
      moveGoal: { x: 211, z: 40 },
      waypoints: [target],
      x: u === screen ? 86 : 78,
      z: 40,
    });
  }
  assert.ok(screen.speed > rear.speed);
  assert.equal(columnSpeed(sim, screen), rear.speed);
  assert.equal(columnSpeed(sim, rear), rear.speed);
  rear.moveGoal!.x = 95;
  assert.equal(columnSpeed(sim, screen), screen.speed, 'different route');
  rear.moveGoal!.x = 211;
  screen.hitFlash = 1;
  assert.equal(columnSpeed(sim, screen), screen.speed, 'under fire');
  screen.hitFlash = 0;
  sim.teams[ai.team].isHuman = true;
  assert.equal(columnSpeed(sim, screen), screen.speed, 'never throttle manual groups');
  sim.teams[ai.team].isHuman = false;
  clock.active = false;
  assert.equal(columnSpeed(sim, screen), screen.speed, 'timer stopped');
});

test('an artillery crew clears a visible forward defense before resuming its queued approach', () => {
  const { sim, home, cmd, perception, brain, moves, attacks } = battlefield();
  const enemy = { ...building(401, 1, 210, 'wonder'), wonderStage: 3 };
  const tower = building(402, 1, 122, 'obelisk');
  const bystander = building(403, 2, 110, 'turret');
  const crew = squad(0, 'siege', 1, 100);
  sim.units = crew;
  sim.buildings = [home, enemy, tower, bystander];
  sim.strategy = { wonderVictory: { active: true, team: 1, buildingId: enemy.id, timeLeft: 135 } };
  const snap = perception.perceive(true)!;
  cmd._activeCrisisState = brain.evaluate(sim, snap).crisisState!;
  const u = crew[0];
  u.state = 'MOVING';
  u.moveGoal = { x: 155, z: 40 };
  u.waypoints = [{ x: 210, z: 40 }];
  cmd.lastWaveIds.add(u.id);
  const action = (buildings: AIBuildingState[]) =>
    cmd._handleFocusFireAndKiting(crew, { units: [], buildings }, null, home, snap);
  action([bystander]);
  assert.equal(attacks.length, 0);
  action([bystander, tower]);
  assert.deepEqual(attacks, [{ ids: [u.id], target: tower.id }]);
  assert.deepEqual(
    moves.map((m) => [m.x, m.queue]),
    [
      [155, true],
      [210, true],
    ]
  );
  u.attackTargetId = tower.id;
  action([tower]);
  assert.equal(attacks.length, 1, 'no restart while the tower is engaged');
});

function observeSiege(clock: boolean) {
  const { sim, home, cmd, brain, perception, moves } = battlefield();
  const site = { ...building(50, 1, 128, clock ? 'wonder' : 'yard'), wonderStage: 3 };
  const defenders = squad(1, 'tank', 12, 131);
  const rivals = squad(2, 'tank', 8, 115);
  const own = squad(0, 'tank', 8, 62);
  sim.units = [...own, ...defenders, ...rivals];
  sim.buildings = [home, site];
  if (clock)
    sim.strategy = { wonderVictory: { team: 1, buildingId: site.id, active: true, timeLeft: 220, duration: 240 } };
  perception.perceive(true);
  sim.time = 701;
  const act = (left: number, visible = true, now = 701) => {
    sim.time = now;
    sim.units = [...own, ...defenders.slice(0, left)];
    sim.fog = { isWorldVisible: () => visible };
    const snap = perception.perceive(true)!;
    const goal = brain.evaluate(sim, snap, null, 1.5);
    cmd.waveTimer = 3;
    moves.length = 0;
    cmd._handleAttackWaves({}, own, sim.fog, snap, null, goal, home);
    return snap;
  };
  return { act, moves, own, site };
}

test('a nearby army exploits visible losses after the first besieger is gone, even with a full-health target', () => {
  for (const clock of [false, true]) {
    const { act, moves, own, site } = observeSiege(clock);
    const snap = act(3);
    assert.ok(snap.battleOpenings?.length);
    assert.equal(moves.at(-1)?.x, site.x);
    assert.ok(moves.at(-1)!.ids.length >= 5);
    assert.ok(moves.at(-1)!.ids.every((id) => own.some((u) => u.id === id)));
    assert.equal(act(12, true, 702).battleOpenings?.length, 0, 'a rebuilt screen closes the opening');
    assert.equal(moves.length, 0);
  }
});

test('lost sight, a strong defense and a distant or tiny force cannot trigger an opportunistic wave', () => {
  for (const clock of [false, true]) {
    const blind = observeSiege(clock);
    blind.act(0, false);
    assert.equal(blind.moves.length, 0, 'the first attackers might also have left the fogged battlefield');
    const { act, moves } = observeSiege(clock);
    assert.equal(act(11).battleOpenings?.length, 0);
    assert.equal(moves.length, 0);
    assert.equal(act(0, false, 702).battleOpenings?.length, 0);
    assert.equal(moves.length, 0);
    assert.equal(act(0, true, 703).battleOpenings?.length, 0);
    const far = observeSiege(clock);
    for (const u of far.own) u.z += 245;
    far.act(0);
    assert.equal(far.moves.length, 0);
    const small = observeSiege(clock);
    small.own.length = 3;
    small.act(0);
    assert.equal(small.moves.length, 0);
    const stale = observeSiege(clock);
    assert.equal(stale.act(0, true, 733).battleOpenings?.length, 0);
    assert.equal(stale.moves.length, 0);
  }
});
