import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { TILE_SIZE } from '../src/engine/math.js';
import { SIM_DT, UNITS } from '../src/game/config.js';
import { Simulation, type SimUnitState } from '../src/game/simulation.js';
import { clearSyntheticTile } from './helpers.js';
import { must } from './simBatchHelpers.js';

const LANE_Z = 120;

/** A flat, open strip of ground without cover across the map, with nothing on it but the units a test puts there. */
function openLane(): Simulation {
  const sim = new Simulation({ mapId: 'caldera', enableAI: false });
  for (let tz = 44; tz <= 76; tz++) for (let tx = 10; tx <= 170; tx++) clearSyntheticTile(sim, tx, tz);
  sim.map.heights.fill(0);
  if (sim.hazards) sim.hazards.isUnitConcealed = () => false;
  return sim;
}

const gap = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);

function spawnBait(sim: Simulation, x: number, z: number): SimUnitState {
  const bait = must(sim.spawnUnit(1, 'scout', x, z));
  bait.weapon = null;
  bait.stance = 'hold';
  return bait;
}

/** Keeps the bait just out of reach of whoever is closest, always drawing them further along +x. */
function lure(sim: Simulation, bait: SimUnitState, army: SimUnitState[], ticks: number): number {
  const posts = army.map(({ x, z }) => ({ x, z }));
  let strayed = 0;
  for (let i = 0; i < ticks; i++) {
    bait.hp = bait.maxHp;
    const lead = Math.max(...army.map((u) => u.x));
    bait.x = Math.min(330, Math.max(bait.x, lead + 14));
    sim.step(SIM_DT);
    army.forEach((u, n) => (strayed = Math.max(strayed, gap(u, posts[n]))));
  }
  return strayed;
}

const steps = (sim: Simulation, seconds: number) => {
  for (let i = 0; i < seconds / SIM_DT; i++) sim.step(SIM_DT);
};

test('Units of a human commander start in Guard, and a change of commander changes the stance', () => {
  const sim = openLane();
  const mine = must(sim.spawnUnit(0, 'tank', 40, LANE_Z));
  const held = must(sim.spawnUnit(0, 'tank', 44, LANE_Z));
  const computer = must(sim.spawnUnit(1, 'tank', 324, LANE_Z));
  assert.equal(mine.stance, 'guard');
  assert.equal(computer.stance, 'aggressive', 'computer commanders direct their own chases');
  sim.setUnitStance([held.id], 'hold');

  assert.ok(sim.enableAIForTeam(0));
  assert.deepEqual([mine.stance, held.stance], ['aggressive', 'hold']);
  assert.ok(sim.disableAIForTeam(0));
  assert.deepEqual([mine.stance, held.stance], ['guard', 'hold']);
});

test('A raider cannot bait an idle army off its post, and the army walks back', () => {
  const sim = openLane();
  const army = Array.from({ length: 9 }, (_, i) =>
    must(sim.spawnUnit(0, 'tank', 40 + (i % 3) * 2.2, LANE_Z + Math.floor(i / 3) * 2.2))
  );
  steps(sim, 1);
  const posts = army.map(({ x, z }) => ({ x, z }));
  const sight = UNITS.tank.sight * TILE_SIZE;
  const bait = spawnBait(sim, 62, LANE_Z);
  const strayed = lure(sim, bait, army, 1200);
  assert.ok(strayed > 3, `it goes for the raider (${strayed.toFixed(1)})`);
  assert.ok(strayed < sight, `and stops within sight of its post (${strayed.toFixed(1)})`);
  // The raider got away, still in the open but beyond the leash.
  steps(sim, 12);
  army.forEach((u, i) => assert.ok(gap(u, posts[i]) < 2.5, `tank ${i} is home (${gap(u, posts[i]).toFixed(1)})`));

  // Baiting it again and again does not add up.
  for (let round = 0; round < 5; round++) {
    bait.x = 62;
    lure(sim, bait, army, 200);
    bait.x = 330;
    steps(sim, 10);
  }
  army.forEach((u, i) => assert.ok(gap(u, posts[i]) < 2.5, `tank ${i} still holds its post`));

  // Aggressive is the choice for a commander who wants the chase.
  sim.setUnitStance(
    army.map((u) => u.id),
    'aggressive'
  );
  bait.x = 62;
  const chased = lure(sim, bait, army, 600);
  assert.ok(chased > sight * 2, `aggressive tanks follow without limit (${chased.toFixed(1)})`);
});

test('Guard takes on anything in sight, as Aggressive does', () => {
  const sim = openLane();
  const tank = must(sim.spawnUnit(0, 'tank', 40, LANE_Z));
  const intruder = spawnBait(sim, 40 + UNITS.tank.sight * TILE_SIZE - 2, LANE_Z);
  intruder.hp = 1;
  steps(sim, 10);
  assert.ok(intruder.hp <= 0, 'the intruder is hunted down');
  assert.ok(Math.abs(tank.x - 40) < 2.5, 'and the tank is back');
});

test('A finished order makes its destination the post', () => {
  const sim = openLane();
  const tank = must(sim.spawnUnit(0, 'tank', 40, LANE_Z));
  const first = spawnBait(sim, 60, LANE_Z);
  steps(sim, 2);
  first.hp = 0;
  sim.issueMove([tank.id], 90, LANE_Z);
  sim.setUnitStance([tank.id], 'guard');
  steps(sim, 25);
  assert.ok(gap(tank, { x: 90, z: LANE_Z }) < 2, `it stays where it was sent (${tank.x.toFixed(1)})`);

  const target = spawnBait(sim, 130, LANE_Z);
  const spotter = must(sim.spawnUnit(0, 'scout', 126, LANE_Z + 6));
  spotter.weapon = null;
  sim._updateFog();
  sim.issueAttack([tank.id], target.id);
  target.hp = 40;
  steps(sim, 25);
  assert.ok(target.hp <= 0, 'an ordered attack is carried out at any distance');
  const stood = tank.x;
  assert.ok(stood > 105);
  steps(sim, 8);
  assert.ok(Math.abs(tank.x - stood) < 2, 'and the tank stays there');
});

test('An attack-move cannot be led off its route', () => {
  const sim = openLane();
  const tank = must(sim.spawnUnit(0, 'tank', 200, LANE_Z));
  const bait = spawnBait(sim, 216, LANE_Z);
  // The goal is west; the raider draws it east.
  sim.issueMove([tank.id], 120, LANE_Z, { attackMove: true });
  let east = 0;
  for (let i = 0; i < 1200; i++) {
    bait.hp = bait.maxHp;
    bait.x = Math.min(330, Math.max(216, tank.x + 14));
    sim.step(SIM_DT);
    east = Math.max(east, tank.x);
  }
  assert.ok(east > 201, 'it goes for the raider');
  assert.ok(east < 200 + UNITS.tank.sight * TILE_SIZE, `within its leash (${east.toFixed(1)})`);
  assert.ok(gap(tank, { x: 120, z: LANE_Z }) < 3, `and still arrives (${tank.x.toFixed(1)})`);
});

test('A saved chase ends at the same post', () => {
  const sim = openLane();
  const tank = must(sim.spawnUnit(0, 'tank', 40, LANE_Z));
  const bait = spawnBait(sim, 60, LANE_Z);
  steps(sim, 2);
  assert.ok(tank.x > 42);
  const copy = new Simulation({ mapId: 'caldera', enableAI: false });
  copy.restoreState(sim.serializeState());
  const restored = must(copy.unitById.get(tank.id));
  assert.equal(restored.stance, 'guard');
  assert.deepEqual(restored.guardAnchor, tank.guardAnchor);
  must(copy.unitById.get(bait.id)).hp = 0;
  steps(copy, 10);
  assert.ok(Math.abs(restored.x - 40) < 2, `home after the load (${restored.x.toFixed(1)})`);
});

/** One beside the route, one on it and one on the other side. */
const spawnPickets = (sim: Simulation) =>
  [
    [84, LANE_Z + 14],
    [120, LANE_Z],
    [150, LANE_Z - 14],
  ].map(([x, z]) => spawnBait(sim, x, z));

test('An attack-move goes on to its goal after each kill', () => {
  for (const stance of ['aggressive', 'guard'] as const) {
    for (const type of ['tank', 'droid', 'rocket', 'siege', 'gunship']) {
      const sim = openLane();
      sim._applyWindToFlyingUnit = () => {};
      const unit = must(sim.spawnUnit(0, type, 60, LANE_Z));
      sim.setUnitStance([unit.id], stance);
      const pickets = spawnPickets(sim);
      sim.issueMove([unit.id], 190, LANE_Z, { attackMove: true });
      steps(sim, 110);
      const who = `${stance} ${type}`;
      assert.deepEqual(
        pickets.map((e) => e.hp <= 0),
        [true, true, true],
        `${who} takes out all it passes`
      );
      assert.ok(gap(unit, { x: 190, z: LANE_Z }) < 2, `${who} arrives (${unit.x.toFixed(1)}, ${unit.z.toFixed(1)})`);
      assert.equal(unit.state, 'IDLE');
    }
  }
});

test('An Aggressive unit finishes a long fight before it marches on', () => {
  const sim = openLane();
  const tank = must(sim.spawnUnit(0, 'tank', 60, LANE_Z));
  // Aurelia's tanks fire on the move, so they drive on while they shoot.
  tank.weapon = { ...must(tank.weapon), fireOnMove: true };
  sim.setUnitStance([tank.id], 'aggressive');
  const tough = spawnBait(sim, 84, LANE_Z + 14);
  sim.issueMove([tank.id], 190, LANE_Z, { attackMove: true });
  for (let i = 0; i < 600; i++) {
    tough.hp = tough.maxHp;
    sim.step(SIM_DT);
  }
  assert.equal(tank.state, 'ATTACK_MOVE');
  assert.ok(gap(tank, tough) < 5, `it stays on its target (${gap(tank, tough).toFixed(1)})`);
  tough.hp = 0;

  // A save made right after the kill marches on as well.
  const copy = new Simulation({ mapId: 'caldera', enableAI: false });
  copy.restoreState(sim.serializeState());
  assert.equal(must(copy.unitById.get(tank.id))._engagedTargetId, tough.id);
  steps(sim, 45);
  assert.ok(gap(tank, { x: 190, z: LANE_Z }) < 2, `then arrives (${tank.x.toFixed(1)})`);
});

test('An Aggressive unit takes up its patrol and its queued orders after a kill', () => {
  const sim = openLane();
  const [patrol, column] = [60, 64].map((x) => must(sim.spawnUnit(0, 'droid', x, LANE_Z)));
  sim.setUnitStance([patrol.id, column.id], 'aggressive');
  spawnPickets(sim);
  sim.issueMove([column.id], 100, LANE_Z, { attackMove: true });
  sim.issueMove([column.id], 190, LANE_Z, { attackMove: true, queue: true });
  const goals = [
    { x: 110, z: LANE_Z },
    { x: 60, z: LANE_Z },
  ];
  patrol.patrolPoints = goals.map((p) => ({ ...p }));
  patrol.patrolIndex = 0;
  patrol.moveGoal = { ...goals[0] };
  patrol.state = 'ATTACK_MOVE';
  const nearest = [Infinity, Infinity];
  for (let i = 0; i < 1800; i++) {
    sim.step(SIM_DT);
    goals.forEach((p, n) => (nearest[n] = Math.min(nearest[n], i > 200 ? gap(patrol, p) : Infinity)));
  }
  assert.ok(
    Math.max(...nearest) < 2,
    `the patrol walks its whole beat (${nearest.map((d) => d.toFixed(1)).join(', ')})`
  );
  assert.ok(gap(column, { x: 190, z: LANE_Z }) < 2, `the column arrives (${column.x.toFixed(1)})`);
});
