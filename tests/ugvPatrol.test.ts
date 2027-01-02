import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { sanitizeGuestCommandPayload } from '../src/net/netSync.js';
import { decodeBinarySnapshot, encodeBinarySnapshot } from '../src/net/snapshotBinary.js';
import { SIM_DT } from '../src/game/config.js';
import { Simulation, type SimUnitState } from '../src/game/simulation.js';
import {
  UGV_PATROL_LEASH_PAD,
  UGV_PATROL_MANUAL_RESUME_S,
  UGV_PATROL_PASS_OFFSET,
  UGV_PATROL_PASS_TICKS,
  isPatrolUgvType,
  type UgvPatrolEntry,
} from '../src/game/ugvPatrolAutomation.js';
import { PLAYABLE_FACTIONS } from '../src/game/factionLore.js';
import { placeNearSpawn } from './helpers.js';
import { must, strat } from './simBatchHelpers.js';

const SIM_OPTIONS = { mapId: 'rustbasin', playerFaction: 'rustborn', aiFaction: 'aurelia', enableAI: false };

function makeSim(playerFaction = 'rustborn'): Simulation {
  return new Simulation({ ...SIM_OPTIONS, playerFaction });
}

/** Steps a live sim and its restored twin together and fails at the first tick they differ. */
function assertLockstep(sim: Simulation, twin: Simulation, seconds: number, ids: number[]): void {
  for (let i = 0; i < Math.round(seconds / SIM_DT); i++) {
    sim.step(SIM_DT);
    twin.step(SIM_DT);
    const a = JSON.stringify(strat(sim).ugvPatrol.serialize());
    const b = JSON.stringify(strat(twin).ugvPatrol.serialize());
    if (a !== b) assert.fail(`patrol state diverged at tick ${sim.tick}: ${a} vs ${b}`);
    for (const id of ids) {
      const u = sim.unitById.get(id);
      const t = twin.unitById.get(id);
      if (u?.x !== t?.x || u?.z !== t?.z || u?.hp !== t?.hp) assert.fail(`unit ${id} diverged at tick ${sim.tick}`);
    }
  }
}

function yardOf(sim: Simulation, team = 0): { x: number; z: number } {
  return must(
    sim.buildings.find((b) => b.team === team && b.type === 'yard' && b.hp > 0),
    'team has a yard'
  );
}

/** How far inside the team's influence a point is: positive inside, negative outside. */
function depth(sim: Simulation, x: number, z: number, team = 0): number {
  let best = -Infinity;
  for (const s of sim.getInfluenceSources(team)) best = Math.max(best, s.radiusWorld - Math.hypot(x - s.x, z - s.z));
  return best;
}

function entryOf(sim: Simulation, u: SimUnitState): UgvPatrolEntry | undefined {
  return strat(sim).ugvPatrol.entries.get(u.id);
}

function run(sim: Simulation, seconds: number, each?: () => void): void {
  const ticks = Math.round(seconds / SIM_DT);
  for (let i = 0; i < ticks; i++) {
    sim.step(SIM_DT);
    each?.();
  }
}

/** Steps to just after the next automation pass. */
function runPass(sim: Simulation): void {
  do sim.step(SIM_DT);
  while (sim.tick % UGV_PATROL_PASS_TICKS !== UGV_PATROL_PASS_OFFSET);
}

function spawnPack(sim: Simulation, type: string, n: number, team = 0): SimUnitState[] {
  const yard = yardOf(sim, team);
  return Array.from({ length: n }, (_, i) => must(sim.spawnUnit(team, type, yard.x + 4 + i * 1.5, yard.z + 8, 0)));
}

/** Spawns one UGV and steps until it is driving a patrol hop. */
function spawnMidHop(sim: Simulation): SimUnitState {
  const [u] = spawnPack(sim, 'droid', 1);
  run(sim, 3);
  for (let i = 0; i < 400 && u.state !== 'ATTACK_MOVE'; i++) sim.step(SIM_DT);
  assert.equal(u.state, 'ATTACK_MOVE');
  return u;
}

/** A walkable point straight out from the yard, `out` world units beyond the edge of the team's area. */
function pointOutside(sim: Simulation, out: number): { x: number; z: number } {
  const yard = yardOf(sim);
  const dirs = [
    [1, 0],
    [0, -1],
    [1, -1],
    [-1, 0],
    [0, 1],
  ];
  for (const [dx, dz] of dirs) {
    const len = Math.hypot(dx, dz);
    for (let d = 10; d < 300; d += 1) {
      const x = yard.x + (dx / len) * d;
      const z = yard.z + (dz / len) * d;
      if (depth(sim, x, z) > -out) continue;
      if (sim.pathfinder.isWorldWalkable(x, z, { teamId: 0, movementClass: 'ground' })) return { x, z };
      break;
    }
  }
  assert.fail(`no open ground ${out} units outside the base`);
}

test('only armed droid-class units patrol: the engineer, vehicles and aircraft do not', () => {
  assert.equal(isPatrolUgvType('droid'), true);
  assert.equal(isPatrolUgvType('rocket'), true);
  assert.equal(isPatrolUgvType('purge'), true);
  assert.equal(isPatrolUgvType('engineer'), false);
  assert.equal(isPatrolUgvType('tank'), false);
  assert.equal(isPatrolUgvType('gunship'), false);
  assert.equal(isPatrolUgvType('towrig'), false);
  assert.equal(isPatrolUgvType(undefined), false);
});

test('a pack of UGVs spreads out over the base on routes of their own and stays inside it', () => {
  const sim = makeSim();
  const pack = spawnPack(sim, 'droid', 5);
  const goals = new Map<number, Set<string>>(pack.map((u) => [u.id, new Set<string>()]));
  let worst = Infinity;
  let spreadSamples = 0;
  let spreadSum = 0;
  run(sim, 60, () => {
    for (const u of pack) {
      const e = entryOf(sim, u);
      if (e?.mode === 'travel') goals.get(u.id)!.add(`${e.goalX},${e.goalZ}`);
      worst = Math.min(worst, depth(sim, u.x, u.z));
    }
    if (sim.tick % 40 === 0 && sim.time > 20) {
      let sum = 0;
      let pairs = 0;
      for (let i = 0; i < pack.length; i++) {
        for (let j = i + 1; j < pack.length; j++) {
          sum += Math.hypot(pack[i].x - pack[j].x, pack[i].z - pack[j].z);
          pairs++;
        }
      }
      spreadSum += sum / pairs;
      spreadSamples++;
    }
  });
  const all = new Set<string>();
  for (const u of pack) {
    const g = goals.get(u.id)!;
    assert.ok(g.size >= 3, `unit ${u.id} visited ${g.size} patrol points`);
    for (const k of g) {
      assert.equal(all.has(k), false, 'no two units share a patrol point');
      all.add(k);
    }
    assert.equal(entryOf(sim, u)?.manual, false);
  }
  assert.ok(worst >= 0, `every unit stayed inside the base (worst depth ${worst.toFixed(1)})`);
  assert.ok(spreadSum / spreadSamples > 15, `the pack spread out (mean gap ${(spreadSum / spreadSamples).toFixed(1)})`);
});

test('every faction patrols with all three armed UGVs and leaves the engineer alone', () => {
  for (const faction of PLAYABLE_FACTIONS) {
    const sim = makeSim(faction);
    const yard = yardOf(sim);
    const units = ['droid', 'rocket', 'purge', 'engineer'].map((type, i) =>
      must(sim.spawnUnit(0, type, yard.x + 4 + i * 1.5, yard.z + 8, 0))
    );
    const travelled = units.map(() => 0);
    const prev = units.map((u) => ({ x: u.x, z: u.z }));
    run(sim, 10, () => {
      units.forEach((u, i) => {
        travelled[i] += Math.hypot(u.x - prev[i].x, u.z - prev[i].z);
        prev[i] = { x: u.x, z: u.z };
      });
    });
    for (let i = 0; i < 3; i++) {
      const u = units[i];
      assert.equal(entryOf(sim, u)?.manual, false, `${faction} ${u.type} is on patrol`);
      assert.ok(travelled[i] > 8, `${faction} ${u.type} drove ${travelled[i].toFixed(1)}`);
    }
    assert.equal(entryOf(sim, units[3]), undefined, `${faction} engineer is not patrolled`);
    assert.ok(travelled[3] < 1, `${faction} engineer stays put`);
  }
});

test('a player order takes a UGV off patrol until it has sat idle inside the base, then it patrols again', () => {
  const sim = makeSim();
  const [u] = spawnPack(sim, 'droid', 1);
  run(sim, 4);
  const yard = yardOf(sim);
  sim.issueMove([u.id], yard.x + 6, yard.z + 10);
  const e = must(entryOf(sim, u));
  assert.equal(e.manual, true);
  for (let i = 0; i < 400 && u.state !== 'IDLE'; i++) sim.step(SIM_DT);
  assert.equal(u.state, 'IDLE');
  const parked = { x: u.x, z: u.z };
  run(sim, UGV_PATROL_MANUAL_RESUME_S - 3);
  assert.ok(Math.hypot(u.x - parked.x, u.z - parked.z) < 0.5, 'still where the player left it');
  assert.equal(e.manual, true);
  run(sim, 4);
  assert.equal(entryOf(sim, u)?.manual, false, 'back on patrol after sitting idle');
  run(sim, 5);
  assert.ok(Math.hypot(u.x - parked.x, u.z - parked.z) > 3, 'it drove off on patrol');
});

test('a shift-queued player order on a UGV mid-hop runs at once instead of waiting behind the hop', () => {
  const sim = makeSim();
  const u = spawnMidHop(sim);
  const e = must(entryOf(sim, u));
  assert.equal(e.mode, 'travel');
  const yard = yardOf(sim);
  const target = { x: yard.x - 6, z: yard.z + 10 };
  assert.ok(Math.hypot(e.goalX - target.x, e.goalZ - target.z) > 1, 'the hop goes somewhere else');
  sim.issueMove([u.id], target.x, target.z, { queue: true });
  const goal = must(u.moveGoal, 'the queued order is the current move');
  assert.ok(Math.hypot(goal.x - target.x, goal.z - target.z) < 0.5, 'it heads for the queued point');
  assert.equal(u.waypoints?.length ?? 0, 0, 'nothing left queued behind the hop');
  assert.equal(entryOf(sim, u)?.manual, true);
});

test('a UGV the player parks outside the base stays there', () => {
  const sim = makeSim();
  const [u] = spawnPack(sim, 'droid', 1);
  run(sim, 2);
  const spot = pointOutside(sim, 30);
  sim.issueMove([u.id], spot.x, spot.z);
  run(sim, 60);
  assert.ok(Math.hypot(u.x - spot.x, u.z - spot.z) < 3, 'it went where it was told and stayed');
  assert.equal(entryOf(sim, u)?.manual, true);
});

test('Hold stance stops a patrolling UGV where it is; leaving Hold sends it back on patrol', () => {
  const sim = makeSim();
  const u = spawnMidHop(sim);
  assert.ok(sim.setUnitStance([u.id], 'hold'));
  runPass(sim);
  assert.equal(u.state, 'IDLE', 'the patrol move was stopped');
  const held = { x: u.x, z: u.z };
  run(sim, 20);
  assert.ok(Math.hypot(u.x - held.x, u.z - held.z) < 0.5, 'a held unit does not patrol');
  assert.ok(sim.setUnitStance([u.id], 'aggressive'));
  run(sim, 6);
  assert.ok(Math.hypot(u.x - held.x, u.z - held.z) > 3, 'off Hold it patrols again');
});

test('a new UGV sent to a rally point inside the base starts patrolling; one sent outside stays at the rally point', () => {
  for (const inside of [true, false]) {
    const sim = makeSim();
    sim.teams[0].credits = 50000;
    const bay = must(placeNearSpawn(sim, 0, 'droidbay'), 'droid bay placed');
    const yard = yardOf(sim);
    const rally = inside ? { x: yard.x - 10, z: yard.z + 12 } : pointOutside(sim, 30);
    assert.ok(sim.setRallyPoint(bay.id, rally.x, rally.z));
    assert.ok(sim.executeNetCommand(0, 'trainUnit', { type: 'droid', category: 'droid' }));
    let unit: SimUnitState | undefined;
    for (let i = 0; i < 2000 && !unit; i++) {
      sim.step(SIM_DT);
      unit = sim.units.find((u) => u.team === 0 && u.type === 'droid' && u.id > bay.id);
    }
    const u = must(unit, 'droid trained');
    assert.equal(entryOf(sim, u)?.manual, !inside);
    run(sim, 45);
    if (inside) {
      assert.equal(entryOf(sim, u)?.manual, false, 'on patrol');
      assert.ok(Math.hypot(u.x - rally.x, u.z - rally.z) > 3 || entryOf(sim, u)?.mode === 'dwell', 'patrolling');
      assert.ok(depth(sim, u.x, u.z) >= 0);
    } else {
      assert.ok(Math.hypot(u.x - rally.x, u.z - rally.z) < 3, 'waits at the far rally point');
      assert.equal(entryOf(sim, u)?.manual, true);
    }
  }
});

test('a UGV chasing a fleeing enemy turns back once it is well outside the base and does not chase again', () => {
  for (const type of ['droid', 'rocket', 'purge']) chaseAndReturn(type);
});

function chaseAndReturn(type: string): void {
  const sim = makeSim();
  const [u] = spawnPack(sim, type, 1);
  run(sim, 2);
  const lure = pointOutside(sim, 2);
  const far = pointOutside(sim, 120);
  // Park the patroller at the edge with the bait in sight, then let the bait run.
  u.x = lure.x;
  u.z = lure.z;
  u.path = [];
  u.moveGoal = null;
  u.state = 'IDLE';
  const bait = must(sim.spawnUnit(1, 'droid', lure.x + (far.x - lure.x) * 0.04, lure.z + (far.z - lure.z) * 0.04, 0));
  bait.hp = bait.maxHp = 1e9;
  sim.issueMove([bait.id], far.x, far.z);
  let worst = Infinity;
  let returns = 0;
  let prevMode = entryOf(sim, u)?.mode;
  run(sim, 40, () => {
    worst = Math.min(worst, depth(sim, u.x, u.z));
    const mode = entryOf(sim, u)?.mode;
    if (mode === 'return' && prevMode !== 'return') returns++;
    prevMode = mode;
  });
  assert.ok(returns >= 1, `${type} was called back`);
  assert.ok(returns <= 2, `${type} did not yo-yo (${returns} call-backs)`);
  assert.ok(worst > -(UGV_PATROL_LEASH_PAD + 6), `${type} never got far out (worst depth ${worst.toFixed(1)})`);
  assert.ok(depth(sim, u.x, u.z) >= 0, `${type} is back inside the base`);
  assert.equal(entryOf(sim, u)?.manual, false, `${type} is still on patrol`);
}

test('patrolling UGVs attack an enemy that walks into the base, stay on patrol, and a save mid-fight replays the same', () => {
  const sim = makeSim();
  const pack = spawnPack(sim, 'droid', 3);
  run(sim, 8);
  // Hold one unit at its patrol stop so the intruder meets one stopped unit and others on the move.
  const sentry = pack[0];
  for (let i = 0; i < 400 && !(entryOf(sim, sentry)?.mode === 'dwell' && sentry.state === 'IDLE'); i++)
    sim.step(SIM_DT);
  const post = must(entryOf(sim, sentry));
  const resumeAt = post.until;
  post.until = sim.time + 120;
  const start = pointOutside(sim, 4);
  const enemy = must(sim.spawnUnit(1, 'droid', start.x, start.z, 0));
  enemy.hp = enemy.maxHp = 1400;
  sim.issueMove([enemy.id], sentry.x, sentry.z);
  const firing = new Set<string>();
  const fire = sim._fireWeapon.bind(sim);
  sim._fireWeapon = (attacker, weapon, target) => {
    const shooter = pack.find((u) => u.id === attacker.id);
    if (shooter && target.id === enemy.id) firing.add(must(entryOf(sim, shooter)).mode);
    fire(attacker, weapon, target);
  };
  let twin: Simulation | null = null;
  for (let i = 0; i < Math.round(60 / SIM_DT) && enemy.hp > 0; i++) {
    sim.step(SIM_DT);
    if (!twin && enemy.hp < enemy.maxHp) {
      twin = makeSim();
      assert.ok(twin.restoreState(JSON.parse(JSON.stringify(sim.serializeState()))));
      assertLockstep(sim, twin, 6, [...pack.map((u) => u.id), enemy.id]);
    }
    for (const u of pack) {
      if (u.hp > 0) assert.equal(entryOf(sim, u)?.manual, false, 'a fight is not a player order');
    }
  }
  assert.ok(twin, 'the save was replayed during combat');
  assert.ok(enemy.hp <= 0, 'the intruder was destroyed');
  assert.ok(firing.has('travel') && firing.has('dwell'), `units fought from patrol drives and stops: ${[...firing]}`);
  const alive = pack.filter((u) => u.hp > 0);
  assert.ok(alive.length > 0);
  // If the sentry survived, release the test's forced pause before checking
  // that every surviving unit resumes choosing its own destinations.
  if (post.mode === 'dwell') post.until = resumeAt;
  const seqAfterFight = alive.map((u) => must(entryOf(sim, u)).seq);
  run(sim, 15);
  alive.forEach((u, i) => assert.ok(must(entryOf(sim, u)).seq > seqAfterFight[i], 'it picked a new patrol point'));
});

test('a team with two bases patrols each with its own units, and a team with no yard does not patrol', () => {
  const sim = makeSim();
  const yardA = yardOf(sim);
  let yardB: { x: number; z: number } | null = null;
  for (let r = 0; r < 20 && !yardB; r++) {
    for (let dx = -r; dx <= r && !yardB; dx++) {
      if (sim.canPlaceBuilding(0, 'yard', 96 + dx, 96 + r, { ignoreInfluence: true, free: true })) {
        yardB = sim.placeBuilding(0, 'yard', 96 + dx, 96 + r, { free: true, instant: true, ignoreInfluence: true });
      }
    }
  }
  const b = must(yardB, 'second yard placed');
  const homeA = [0, 1].map((i) => must(sim.spawnUnit(0, 'droid', yardA.x + 4 + i * 1.5, yardA.z + 8, 0)));
  const homeB = [0, 1].map((i) => must(sim.spawnUnit(0, 'droid', b.x + 2 + i * 1.5, b.z + 8, 0)));
  const gap = Math.hypot(yardA.x - b.x, yardA.z - b.z);
  run(sim, 40, () => {
    for (const u of homeA) assert.ok(Math.hypot(u.x - yardA.x, u.z - yardA.z) < gap / 2, 'A units stay at base A');
    for (const u of homeB) assert.ok(Math.hypot(u.x - b.x, u.z - b.z) < gap / 2, 'B units stay at base B');
  });
  for (const u of [...homeA, ...homeB]) assert.ok(must(entryOf(sim, u)).seq > 3, `unit ${u.id} patrolled`);

  const attacker = must(sim.spawnUnit(1, 'tank', 300, 300));
  const yard = must(sim.buildings.find((x) => x === yardA));
  sim.damageBuilding(yard, 10, attacker);
  assert.ok(homeA.some((u) => entryOf(sim, u)?.mode === 'defend'));
  assert.ok(homeB.every((u) => entryOf(sim, u)?.mode !== 'defend'));
  for (const y of sim.buildings.filter((x) => x.team === 0 && x.type === 'yard')) sim.damageBuilding(y, y.maxHp + 5000);
  run(sim, 50);
  const parked = homeA.map((u) => ({ x: u.x, z: u.z }));
  run(sim, 15);
  homeA.forEach((u, i) => assert.ok(Math.hypot(u.x - parked[i].x, u.z - parked[i].z) < 0.5, 'no yard, no patrol'));
});

test('UGVs with AI disabled, on net clients and in Tactical Gauntlet are left alone', () => {
  {
    const sim = makeSim();
    const [u] = spawnPack(sim, 'droid', 1, 1);
    const start = { x: u.x, z: u.z };
    assert.equal(sim.teams[1].isHuman, false);
    run(sim, 10);
    assert.equal(entryOf(sim, u), undefined);
    assert.ok(Math.hypot(u.x - start.x, u.z - start.z) < 1, 'a disabled opponent must stay put');
  }
  {
    const sim = makeSim();
    const [u] = spawnPack(sim, 'droid', 1);
    sim.isNetClient = true;
    for (let i = 0; i < UGV_PATROL_PASS_TICKS * 3; i++) {
      sim.tick++;
      strat(sim).ugvPatrol.update(SIM_DT);
    }
    strat(sim).ugvPatrol.noteManualOrder([u.id]);
    assert.equal(strat(sim).ugvPatrol.entries.size, 0, 'net clients never run it');
  }
  {
    const sim = makeSim();
    sim.tacticalGauntlet = { active: true } as unknown as NonNullable<Simulation['tacticalGauntlet']>;
    assert.equal(strat(sim).ugvPatrol.isTeamAutomated(0), false, 'Gauntlet commandos stay manual');
  }
});

test('AI takeover and human reclaim keep an existing base patrol running', () => {
  const sim = makeSim();
  const [u] = spawnPack(sim, 'droid', 1);
  const auto = strat(sim).ugvPatrol;
  runPass(sim);
  const entry = must(auto.entries.get(u.id));
  assert.ok(sim.executeNetCommand(0, 'aiTakeover', { difficulty: 'normal' }));
  runPass(sim);
  assert.equal(auto.entries.get(u.id), entry);
  assert.ok(auto.isOnPatrol(u.id));
  assert.ok(sim.executeNetCommand(0, 'humanReclaim', {}));
  runPass(sim);
  assert.equal(auto.entries.get(u.id), entry);
  assert.ok(auto.isOnPatrol(u.id));
});

test('AI droids patrol between orders, yield to an assignment and report that state to guests', () => {
  const options = { ...SIM_OPTIONS, enableAI: true, difficulty: 'easy' };
  const sim = new Simulation(options);
  const auto = strat(sim).ugvPatrol;
  const [droid, rocket, purge] = ['droid', 'rocket', 'purge'].map((type, i) => {
    const yard = yardOf(sim, 1);
    return must(sim.spawnUnit(1, type, yard.x + 5 + i * 2, yard.z + 8));
  });
  const start = { x: droid.x, z: droid.z };
  run(sim, 4);
  for (const u of [droid, rocket, purge]) {
    assert.ok(auto.isOnPatrol(u.id), u.type);
    assert.ok(depth(sim, u.x, u.z, 1) >= 0);
  }
  assert.ok(Math.hypot(droid.x - start.x, droid.z - start.z) > 2);
  const guest = new Simulation({ ...options, isNetClient: true });
  guest.applyNetSnapshot(sim.packNetSnapshot());
  assert.deepEqual(strat(guest).ugvPatrol.packNet(), auto.packNet());

  sim.issueMove([droid.id], start.x, start.z);
  assert.equal(auto.isOnPatrol(droid.id), false);
  assert.equal(auto.entries.get(droid.id)?.manual, true);
  sim.issueStop([droid.id]);
  run(sim, UGV_PATROL_MANUAL_RESUME_S + 1);
  assert.ok(auto.isOnPatrol(droid.id), 'resume when available at home');
});

test('a save taken mid-patrol plays out the same once restored', () => {
  const sim = makeSim();
  const pack = spawnPack(sim, 'droid', 4);
  run(sim, 17.3);
  const re = makeSim();
  re.restoreState(JSON.parse(JSON.stringify(sim.serializeState())));
  assertLockstep(
    sim,
    re,
    25,
    pack.map((u) => u.id)
  );
});

test('the net snapshot carries patrol state to a guest', () => {
  const sim = makeSim();
  const [u] = spawnPack(sim, 'droid', 2);
  run(sim, 6);
  sim.issueMove([u.id], yardOf(sim).x - 8, yardOf(sim).z + 8);
  const guest = new Simulation({ ...SIM_OPTIONS, isNetClient: true, localTeam: 1 });
  guest.applyNetSnapshot(JSON.parse(JSON.stringify(sim.packNetSnapshot(0))));
  assert.deepEqual(strat(guest).ugvPatrol.packNet(), strat(sim).ugvPatrol.packNet());
  assert.equal(strat(guest).ugvPatrol.entries.get(u.id)?.manual, true);
});

test('a hundred UGVs all get patrol orders', () => {
  const sim = makeSim();
  const yard = yardOf(sim);
  const pack: SimUnitState[] = [];
  for (let i = 0; i < 100; i++) {
    pack.push(must(sim.spawnUnit(0, 'droid', yard.x - 10 + (i % 10) * 2, yard.z + 8 + Math.floor(i / 10) * 2, 0)));
  }
  run(sim, 20);
  const moved = pack.filter((u) => entryOf(sim, u)?.manual === false && entryOf(sim, u)!.seq > 0).length;
  assert.ok(moved >= 95, `${moved} of 100 UGVs are patrolling`);
});

test('base patrol can be disabled for a single guard or a mixed army and survives orders, saves and snapshots', () => {
  const sim = makeSim();
  const patrol = strat(sim).ugvPatrol;
  const u = spawnMidHop(sim);
  const [other] = spawnPack(sim, 'rocket', 1);
  const [tank] = spawnPack(sim, 'tank', 1);
  const enemy = must(sim.spawnUnit(1, 'droid', 300, 300));
  const unitIds = [u.id, tank.id, enemy.id];
  assert.equal(patrol.isEnabled(u.id), true);
  assert.ok(sim.executeNetCommand(0, 'setBasePatrol', { unitIds, enabled: false }));
  assert.equal(u.state, 'IDLE');
  assert.equal(patrol.isEnabled(u.id), false);
  assert.ok([other, tank, enemy].every((a) => patrol.isEnabled(a.id)));
  assert.ok(!sim.executeNetCommand(0, 'setBasePatrol', { unitIds: [enemy.id, tank.id], enabled: false }));
  assert.ok(!sanitizeGuestCommandPayload('setBasePatrol', { unitIds, enabled: 'false' }).ok);
  assert.deepEqual(
    sanitizeGuestCommandPayload('setBasePatrol', { unitIds: [u.id, -9, u.id], team: 1, enabled: false }),
    { ok: true, payload: { unitIds: [u.id], enabled: false } }
  );
  sim.issueMove([u.id], u.x + 4, u.z);
  run(sim, UGV_PATROL_MANUAL_RESUME_S + 12);
  assert.equal(u.state, 'IDLE');
  assert.ok(!patrol.isEnabled(u.id) && patrol.isOnPatrol(other.id));
  const copy = makeSim();
  assert.ok(copy.restoreState(JSON.parse(JSON.stringify(sim.serializeState()))));
  const guest = new Simulation({ ...SIM_OPTIONS, isNetClient: true });
  assert.ok(guest.applyNetSnapshot(decodeBinarySnapshot(encodeBinarySnapshot(sim.packNetSnapshot(0))!)!));
  for (const game of [guest, copy]) assert.ok(!strat(game).ugvPatrol.isEnabled(u.id));
  assert.ok(copy.executeNetCommand(0, 'setBasePatrol', { unitIds: [u.id], enabled: true }));
  run(copy, 4);
  assert.ok(strat(copy).ugvPatrol.isOnPatrol(u.id));
});

test('a hit across the base redirects only free guards and never supplies an unseen attacker as a target', () => {
  const sim = makeSim();
  const [guard, off, manual, held] = spawnPack(sim, 'droid', 4);
  const [tank] = spawnPack(sim, 'tank', 1);
  const yard = must(sim.buildings.find((v) => v.type === 'yard' && v.team === 0));
  const far = pointOutside(sim, -4);
  Object.assign(guard, far);
  const enemy = must(sim.spawnUnit(1, 'tank', 300, 300));
  runPass(sim);
  sim.executeNetCommand(0, 'setBasePatrol', { unitIds: [off.id], enabled: false });
  sim.issueMove([manual.id], far.x, far.z);
  sim.setUnitStance([held.id], 'hold');
  const goal = manual.moveGoal;
  sim.damageBuilding(yard, 15);
  assert.notEqual(entryOf(sim, guard)?.mode, 'defend');
  sim.damageBuilding(yard, 15, enemy);
  assert.equal(entryOf(sim, guard)?.mode, 'defend');
  assert.equal(guard.state, 'ATTACK_MOVE');
  assert.ok(
    !guard.attackTargetId && guard.moveGoal && Math.hypot(guard.moveGoal.x - yard.x, guard.moveGoal.z - yard.z) < 12
  );
  assert.equal(manual.moveGoal, goal);
  assert.ok([off, tank, held].every((u) => u.state === 'IDLE'));
  runPass(sim);
  assert.equal(entryOf(sim, guard)?.mode, 'defend');
  sim.issueStop(guard.id);
  assert.equal(entryOf(sim, guard)?.manual, true);
});
