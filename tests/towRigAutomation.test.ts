import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { MAP_SIZE, TILE_SIZE } from '../src/engine/math.js';
import { SIM_DT, UNITS } from '../src/game/config.js';
import { Simulation, type SimUnitState } from '../src/game/simulation.js';
import {
  TOW_AUTO_FAIL_COOLDOWN_S,
  TOW_AUTO_HOT_ZONE_S,
  TOW_AUTO_LOW_HP,
  TOW_AUTO_RETREAT_S,
  TOW_AUTO_GUARD_LEASH,
  TOW_AUTO_HOME_LEASH,
  TOW_AUTO_MANUAL_RESUME_S,
  TOW_AUTO_PASS_TICKS,
  type TowAutoEntry,
} from '../src/game/towRigAutomation.js';
import { placeNearSpawn } from './helpers.js';
import { must, strat } from './simBatchHelpers.js';

type Wreck = Simulation['wreckage'][number];

function makeSim(): Simulation {
  return new Simulation({ mapId: 'rustbasin', playerFaction: 'rustborn', aiFaction: 'aurelia', enableAI: false });
}

function setup(): { sim: Simulation; ref: NonNullable<ReturnType<typeof placeNearSpawn>> } {
  const sim = makeSim();
  const ref = must(placeNearSpawn(sim, 0, 'refinery'), 'refinery placed');
  return { sim, ref };
}

/** A walkable point `dist` units along the ground path from the refinery toward the map centre. */
function pointAlongPath(sim: Simulation, from: { x: number; z: number }, dist: number): { x: number; z: number } {
  const probe = must(sim.spawnUnit(0, 'towrig', from.x, from.z, 0));
  const path = sim._computePathForUnit(probe, 192, 192);
  probe.hp = 0;
  sim.units.splice(sim.units.indexOf(probe), 1);
  sim.unitById.delete(probe.id);
  let walked = 0;
  let prev = { x: probe.x, z: probe.z };
  for (const p of path) {
    const seg = Math.hypot(p.x - prev.x, p.z - prev.z);
    if (walked + seg >= dist) {
      const t = (dist - walked) / seg;
      return { x: prev.x + (p.x - prev.x) * t, z: prev.z + (p.z - prev.z) * t };
    }
    walked += seg;
    prev = p;
  }
  assert.fail(`path from base is shorter than ${dist}`);
}

function pushWreck(sim: Simulation, at: { x: number; z: number }): Wreck {
  sim._pushWreckage(at.x, at.z);
  return sim.wreckage[sim.wreckage.length - 1];
}

function entryOf(sim: Simulation, rig: SimUnitState): TowAutoEntry | undefined {
  return strat(sim).towAuto.entries.get(rig.id);
}

function run(sim: Simulation, seconds: number, until?: () => boolean): void {
  const ticks = Math.round(seconds / SIM_DT);
  for (let i = 0; i < ticks; i++) {
    sim.step(SIM_DT);
    if (until?.()) return;
  }
}

/** Puts a spotter back at base at once, so nobody on its team sees the far field any more. */
function pullBack(spotter: SimUnitState, ref: { x: number; z: number }): void {
  spotter.x = ref.x + 2;
  spotter.z = ref.z + 6;
  spotter.path = [];
  spotter.moveGoal = null;
  spotter.state = 'IDLE';
}

/** Pulls starting escorts behind the refinery so only a dedicated test spotter illuminates far wrecks. */
function pullBackStartingEscorts(sim: Simulation, ref: { x: number; z: number }): void {
  for (const u of sim.units) {
    if (u.team === 0 && (u.type === 'scout' || u.type === 'droid')) {
      pullBack(u, ref);
      u.stance = 'hold';
    }
  }
}

/** Steps to the next automation pass so the rigs have just been looked at. */
function runPass(sim: Simulation): void {
  do sim.step(SIM_DT);
  while (sim.tick % TOW_AUTO_PASS_TICKS !== 0);
}

/** Drops a wreck `dist` along the path from the refinery, with a scout on Hold keeping it in sight. */
function spottedWreck(
  sim: Simulation,
  ref: { x: number; z: number },
  dist: number
): { spot: { x: number; z: number }; wreck: Wreck } {
  const spot = pointAlongPath(sim, ref, dist);
  const wreck = pushWreck(sim, spot);
  must(sim.spawnUnit(0, 'scout', spot.x + 1, spot.z, 0)).stance = 'hold';
  return { spot, wreck };
}

/** A rig 40 out with a wreck beside it, steps until it is hauling that wreck home. */
function haulUnderway(): { sim: Simulation; ref: { x: number; z: number }; rig: SimUnitState; wreck: Wreck } {
  const { sim, ref } = setup();
  const spot = pointAlongPath(sim, ref, 40);
  const rig = must(sim.spawnUnit(0, 'towrig', spot.x, spot.z, 0));
  const wreck = pushWreck(sim, { x: spot.x + 2, z: spot.z });
  run(sim, 3, () => rig.towingTargetId === wreck.id && rig.state === 'MOVING');
  return { sim, ref, rig, wreck };
}

/** Steps a live sim and its restored copy side by side, failing on the first tick they differ. */
function stepInParity(
  sim: Simulation,
  re: Simulation,
  rig: SimUnitState,
  seconds: number,
  extra: (s: Simulation) => unknown
): void {
  const rr = must(re.unitById.get(rig.id));
  for (let i = 0; i < Math.round(seconds / SIM_DT); i++) {
    sim.step(SIM_DT);
    re.step(SIM_DT);
    const live = JSON.stringify([entryOf(sim, rig), extra(sim)]);
    const restored = JSON.stringify([entryOf(re, rr), extra(re)]);
    if (live !== restored || rig.x !== rr.x || rig.z !== rr.z) {
      assert.fail(`diverged at tick ${sim.tick}: ${live} vs ${restored}`);
    }
  }
}

/** A guest sim (team 1) brought up to date from the host's net snapshot. */
function guestOf(sim: Simulation): Simulation {
  const guest = new Simulation({
    mapId: 'rustbasin',
    playerFaction: 'rustborn',
    aiFaction: 'aurelia',
    enableAI: false,
    isNetClient: true,
    localTeam: 1,
  });
  guest.applyNetSnapshot(JSON.parse(JSON.stringify(sim.packNetSnapshot(0))));
  return guest;
}

test('free tow rigs each claim a different visible wreck, the spare rig guards, and both wrecks reach the refinery', () => {
  const { sim, ref } = setup();
  const a = pointAlongPath(sim, ref, 10);
  const b = pointAlongPath(sim, ref, 18);
  const wA = pushWreck(sim, a);
  const wB = pushWreck(sim, b);
  const rigs = [0, 1, 2].map((i) => must(sim.spawnUnit(0, 'towrig', ref.x + i, ref.z + 3, 0)));
  runPass(sim);

  const targets = rigs.map((r) => entryOf(sim, r)?.targetId ?? null);
  const claimed = targets.filter((t) => t != null);
  assert.equal(claimed.length, 2, `two rigs claim a wreck, got ${JSON.stringify(targets)}`);
  assert.equal(new Set(claimed).size, 2, 'no two rigs claim the same wreck');
  assert.deepEqual(new Set(claimed), new Set([wA.id, wB.id]));
  const spare = rigs.find((r) => entryOf(sim, r)?.targetId == null);
  assert.equal(entryOf(sim, must(spare))?.mode, 'guard', 'the rig left over guards');

  const rawScrapBefore = sim.teams[0].rawScrap;
  run(sim, 60, () => sim.wreckage.every((w) => w.id !== wA.id && w.id !== wB.id));
  assert.ok(
    sim.wreckage.every((w) => w.id !== wA.id && w.id !== wB.id),
    'both wrecks are towed home'
  );
  assert.ok(sim.teams[0].rawScrap > rawScrapBefore, 'delivered wrecks deposit Raw Scrap');

  // Adding a Scrap Smelter converts the delivered Raw Scrap into refined Alloy.
  const smelter = placeNearSpawn(sim, 0, 'extractor');
  assert.ok(smelter, 'Scrap Smelter placed to smelt towed wrecks');
  const rawBeforeSmelt = sim.teams[0].rawScrap;
  const alloyBeforeSmelt = sim.teams[0].alloy;
  run(sim, 4);
  assert.ok(sim.teams[0].rawScrap < rawBeforeSmelt, 'Scrap Smelter drains towed Raw Scrap');
  assert.ok(sim.teams[0].alloy > alloyBeforeSmelt + 10, 'towed Raw Scrap converts into refined Alloy');
});

test('a rig sent after a wreck turns back when the team loses sight of it', () => {
  const { sim, ref } = setup();
  pullBackStartingEscorts(sim, ref);
  // Inside the home leash, out of the base buildings' sight.
  const far = pointAlongPath(sim, ref, 50);
  const wreck = pushWreck(sim, far);
  const spotter = must(sim.spawnUnit(0, 'scout', far.x + 1, far.z, 0));
  const rig = must(sim.spawnUnit(0, 'towrig', ref.x, ref.z + 3, 0));
  runPass(sim);
  assert.equal(entryOf(sim, rig)?.mode, 'fetch');
  assert.equal(entryOf(sim, rig)?.targetId, wreck.id);

  // The spotter pulls back to base: nobody on the team can see the wreck now.
  pullBack(spotter, ref);
  run(sim, 2.5);
  const e = must(entryOf(sim, rig));
  assert.equal(e.mode, 'guard', 'the claim is dropped');
  assert.equal(e.targetId, null);
  assert.ok(
    sim.wreckage.some((w) => w.id === wreck.id),
    'the wreck is still out there'
  );
  const goal = must(rig.moveGoal, 'the rig has somewhere to go');
  assert.ok(Math.hypot(goal.x - far.x, goal.z - far.z) > 12, 'the rig goes back to guarding, not on to the wreck');
});

test('a player order takes a rig off auto-salvage until it has sat idle, then it goes back to work', () => {
  const { sim, ref } = setup();
  const wreck = pushWreck(sim, pointAlongPath(sim, ref, 14));
  const rig = must(sim.spawnUnit(0, 'towrig', ref.x, ref.z + 3, 0));
  const parkAt = pointAlongPath(sim, ref, 5);
  assert.ok(sim.executeNetCommand(0, 'move', { unitIds: [rig.id], x: parkAt.x, z: parkAt.z }));
  run(sim, 2);
  const e = must(entryOf(sim, rig));
  assert.equal(e.manual, true, 'the player order is in charge');
  assert.equal(e.targetId, null, 'no wreck is claimed while the order runs');

  run(sim, TOW_AUTO_MANUAL_RESUME_S + 3, () => entryOf(sim, rig)?.manual === false);
  assert.equal(entryOf(sim, rig)?.manual, false, 'idle long enough, the automation takes the rig back');
  run(sim, 40, () => !sim.wreckage.some((w) => w.id === wreck.id));
  assert.ok(!sim.wreckage.some((w) => w.id === wreck.id), 'the rig then salvages the wreck');
});

test('Hold stance keeps a rig out of auto-salvage', () => {
  const { sim, ref } = setup();
  pushWreck(sim, pointAlongPath(sim, ref, 12));
  const rig = must(sim.spawnUnit(0, 'towrig', ref.x, ref.z + 3, 0));
  sim.setUnitStance([rig.id], 'hold');
  run(sim, 3);
  assert.equal(entryOf(sim, rig)?.targetId ?? null, null);
  assert.equal(rig.state, 'IDLE');
});

test('rigs on AI teams, on net clients and in Tactical Gauntlet are left alone', () => {
  {
    // No AI controller runs here, but the team is not human: its rigs stay with the AI's own tow logic.
    const sim = makeSim();
    const ref1 = must(placeNearSpawn(sim, 1, 'refinery'), 'refinery placed');
    pushWreck(sim, pointAlongPath(sim, ref1, 12));
    const rig = must(sim.spawnUnit(1, 'towrig', ref1.x, ref1.z + 3, 0));
    assert.equal(sim.teams[1].isHuman, false);
    run(sim, 2);
    assert.equal(entryOf(sim, rig), undefined, 'AI teams keep the squad commander tow logic');
    assert.equal(rig.state, 'IDLE');
  }
  {
    const { sim, ref } = setup();
    const rig = must(sim.spawnUnit(0, 'towrig', ref.x, ref.z + 3, 0));
    sim.isNetClient = true;
    strat(sim).towAuto.update(SIM_DT);
    strat(sim).towAuto.noteManualOrder([rig.id]);
    assert.equal(strat(sim).towAuto.entries.size, 0, 'net clients never run it');
  }
  {
    const { sim } = setup();
    const gauntlet = { active: true } as unknown as NonNullable<Simulation['tacticalGauntlet']>;
    sim.tacticalGauntlet = gauntlet;
    assert.equal(strat(sim).towAuto.isTeamAutomated(0), false, 'Gauntlet commando rigs stay manual');
  }
});

test('an idle rig with nothing to tow escorts the harvester', () => {
  const { sim, ref } = setup();
  const harv = must(sim.units.find((u) => u.team === 0 && u.type === 'harvester'));
  const start = pointAlongPath(sim, ref, 30);
  const rig = must(sim.spawnUnit(0, 'towrig', start.x, start.z, 0));
  runPass(sim);
  runPass(sim);
  const goal = must(rig.moveGoal, 'the rig is sent somewhere');
  assert.ok(Math.hypot(goal.x - harv.x, goal.z - harv.z) < TOW_AUTO_GUARD_LEASH, 'it heads for the harvester');
  assert.equal(entryOf(sim, rig)?.mode, 'guard');
});

test('a tow order out of range drives the rig over and latches, even once the team loses sight', () => {
  const { sim, ref } = setup();
  const far = pointAlongPath(sim, ref, 60);
  const wreck = pushWreck(sim, far);
  const spotter = must(sim.spawnUnit(0, 'scout', far.x + 1, far.z, 0));
  const rig = must(sim.spawnUnit(0, 'towrig', ref.x, ref.z + 3, 0));
  assert.ok(
    sim.executeNetCommand(0, 'towTarget', { unitIds: [rig.id], targetId: wreck.id, targetKind: 'wreck' }),
    'out-of-range tow order is accepted'
  );
  const e = must(entryOf(sim, rig));
  assert.equal(e.mode, 'fetch');
  assert.equal(e.manualJob, true);
  pullBack(spotter, ref);
  run(sim, 40, () => rig.towingTargetId === wreck.id);
  assert.equal(rig.towingTargetId, wreck.id, 'the rig latches on arrival');
});

test('auto-salvage state survives save/restore and the net snapshot', () => {
  const { sim, wreck, rig } = fetchUnderway();
  const before = must(entryOf(sim, rig));
  assert.equal(before.mode, 'fetch');
  assert.equal(before.targetId, wreck.id);

  const restored = makeSim();
  restored.restoreState(sim.serializeState());
  const after = must(strat(restored).towAuto.entries.get(rig.id), 'entry restored');
  assert.deepEqual(after, before);

  const guest = makeSim();
  strat(guest).applyNet(JSON.parse(JSON.stringify(strat(sim).packNet())));
  const net = must(strat(guest).towAuto.entries.get(rig.id), 'entry applied from net');
  assert.equal(net.mode, 'fetch');
  assert.equal(net.targetKind, 'wreck');
  assert.equal(net.targetId, wreck.id);
  assert.equal(net.manual, false);
});

test('towTarget honours the target kind when a wreck id matches a stunned enemy id', () => {
  const { sim, ref } = setup();
  const rig = must(sim.spawnUnit(0, 'towrig', ref.x, ref.z + 3, 0));
  const foe = must(sim.spawnUnit(1, 'tank', rig.x + 2, rig.z, 0));
  foe.empTimer = 5;
  const wreck = pushWreck(sim, { x: rig.x - 2, z: rig.z });
  wreck.id = foe.id;
  const res = strat(sim).towTarget(rig, { id: foe.id, kind: 'wreck' });
  assert.ok(res && res.targetKind === 'wreck', 'the wreck is latched, not the stunned tank');
});

test('rigs leave wrecks guarded by visible enemy units alone, and drop a claim when enemies show up', () => {
  const { sim, ref } = setup();
  const spot = pointAlongPath(sim, ref, 14);
  const wreck = pushWreck(sim, spot);
  const rig = must(sim.spawnUnit(0, 'towrig', ref.x, ref.z + 3, 0));
  runPass(sim);
  assert.equal(entryOf(sim, rig)?.targetId, wreck.id, 'an unguarded wreck is claimed');

  const tank = must(sim.spawnUnit(1, 'tank', spot.x + 2, spot.z, 0));
  tank.stance = 'hold';
  runPass(sim);
  assert.equal(entryOf(sim, rig)?.targetId ?? null, null, 'the claim is dropped once an enemy tank stands by it');

  const rig2 = must(sim.spawnUnit(0, 'towrig', ref.x + 1, ref.z + 3, 0));
  runPass(sim);
  assert.equal(entryOf(sim, rig2)?.targetId ?? null, null, 'no fresh rig takes it while the tank is there');
});

test('a tow the player orders runs on a Hold rig up to the latch, and a player latch hauls home', () => {
  {
    const { sim, ref } = setup();
    // Far enough out that no drop-off is in reach when it latches.
    const far = pointAlongPath(sim, ref, 44);
    const wreck = pushWreck(sim, far);
    const spotter = must(sim.spawnUnit(0, 'scout', far.x + 1, far.z, 0));
    const rig = must(sim.spawnUnit(0, 'towrig', ref.x, ref.z + 3, 0));
    sim.setUnitStance([rig.id], 'hold');
    assert.ok(sim.executeNetCommand(0, 'towTarget', { unitIds: [rig.id], targetId: wreck.id, targetKind: 'wreck' }));
    pullBack(spotter, ref);
    run(sim, 30, () => rig.towingTargetId === wreck.id);
    assert.equal(rig.towingTargetId, wreck.id, 'the Hold rig still drives over and latches');
    run(sim, 3);
    assert.equal(entryOf(sim, rig)?.mode, 'guard', 'Hold keeps it from hauling on its own');
    assert.equal(rig.towingTargetId, wreck.id, 'the load stays on the tether');
    assert.equal(rig.state, 'IDLE', 'the rig waits where it latched');
  }
  {
    const { sim, ref } = setup();
    const spot = pointAlongPath(sim, ref, 12);
    const rig = must(sim.spawnUnit(0, 'towrig', spot.x, spot.z, 0));
    sim.issueStop([rig.id]);
    assert.equal(entryOf(sim, rig)?.manual, true);
    const wreck = pushWreck(sim, { x: spot.x + 2, z: spot.z });
    assert.ok(sim.executeNetCommand(0, 'towTarget', { unitIds: [rig.id], targetId: wreck.id, targetKind: 'wreck' }));
    assert.equal(entryOf(sim, rig)?.manual, false, 'latching hands the rig back to the automation');
    run(sim, 30, () => !sim.wreckage.some((w) => w.id === wreck.id));
    assert.ok(!sim.wreckage.some((w) => w.id === wreck.id), 'and it delivers the load without waiting');
  }
});

/** Walls a hollow ring of tiles round a point: the inside is open ground no rig can reach. */
function ringOff(sim: Simulation, at: { x: number; z: number }, rTiles = 3): void {
  const cx = Math.floor(at.x / TILE_SIZE);
  const cz = Math.floor(at.z / TILE_SIZE);
  for (let dz = -rTiles; dz <= rTiles; dz++) {
    for (let dx = -rTiles; dx <= rTiles; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dz)) !== rTiles) continue;
      sim.pathfinder.propGrid[(cz + dz) * MAP_SIZE + (cx + dx)] = 1;
    }
  }
  const pf = sim.pathfinder as unknown as { _gridVersion?: number };
  pf._gridVersion = (pf._gridVersion || 0) + 1;
}

/** Two walled-off wrecks in sight of the base, and one rig. */
function unreachableSetup() {
  const { sim, ref } = setup();
  const a = pointAlongPath(sim, ref, 14);
  const b = pointAlongPath(sim, ref, 24);
  const wrecks = [pushWreck(sim, a), pushWreck(sim, b)];
  ringOff(sim, a);
  ringOff(sim, b);
  must(sim.spawnUnit(0, 'scout', b.x + 6, b.z + 6, 0));
  const rig = must(sim.spawnUnit(0, 'towrig', ref.x, ref.z + 3, 0));
  return { sim, ref, a, b, wrecks, rig };
}

/** Counts route searches any tow rig makes toward one of these points. */
function countPathsTo(sim: Simulation, spots: Array<{ x: number; z: number }>): () => number {
  let n = 0;
  const orig = sim._computePathForUnit.bind(sim);
  sim._computePathForUnit = (u, tx, tz) => {
    if (u.type === 'towrig' && spots.some((p) => Math.hypot(p.x - tx, p.z - tz) < 2)) n++;
    return orig(u, tx, tz);
  };
  return () => n;
}

test('a rig with two unreachable wrecks tries each once per cooldown instead of flipping between them', () => {
  const { sim, ref, a, b, wrecks, rig } = unreachableSetup();
  const paths = countPathsTo(sim, [a, b]);
  let changes = 0;
  let last = '';
  const seconds = 2 * TOW_AUTO_FAIL_COOLDOWN_S + 5;
  for (let i = 0; i < Math.round(seconds / SIM_DT); i++) {
    sim.step(SIM_DT);
    const e = entryOf(sim, rig);
    const k = `${e?.mode}:${e?.targetId}`;
    if (k !== last) changes++;
    last = k;
  }
  // Each wreck once at the start and once after each cooldown runs out.
  assert.ok(paths() <= 2 * 3, `route searches toward the wrecks stay bounded, got ${paths()}`);
  assert.ok(changes <= 4, `the claim does not flip back and forth, got ${changes} changes`);
  assert.equal(entryOf(sim, rig)?.mode, 'guard');

  // The memory is the team's: a fresh rig does not try them either.
  const before = paths();
  const rig2 = must(sim.spawnUnit(0, 'towrig', ref.x + 1, ref.z + 3, 0));
  runPass(sim);
  runPass(sim);
  assert.equal(entryOf(sim, rig2)?.targetId ?? null, null);
  assert.equal(paths(), before, 'no route search toward a wreck the team already failed');
  assert.ok(
    wrecks.every((w) => sim.wreckage.includes(w)),
    'the wrecks are still there'
  );
});

test('a save taken right after a rig is sent at an unreachable wreck plays out the same once restored', () => {
  const { sim, a, b, rig } = unreachableSetup();
  runPass(sim);
  assert.ok(strat(sim).towAuto.failed.size > 0, 'the first wreck is already marked as unreachable');
  const re = makeSim();
  re.restoreState(JSON.parse(JSON.stringify(sim.serializeState())));
  // The walls are test-only grid edits, not part of the save.
  ringOff(re, a);
  ringOff(re, b);
  stepInParity(sim, re, rig, TOW_AUTO_FAIL_COOLDOWN_S + 10, (s) => strat(s).towAuto.serializeFailed());
});

test('the net snapshot carries tow rig claims and the failed-wreck memory to a guest', () => {
  const { sim, rig } = unreachableSetup();
  runPass(sim);
  runPass(sim);
  const guest = guestOf(sim);
  const host = strat(sim).towAuto;
  const net = strat(guest).towAuto;
  assert.ok(host.failed.size > 0);
  assert.deepEqual(net.serializeFailed(), host.serializeFailed());
  assert.deepEqual(net.packNet(), host.packNet());
  assert.equal(net.entries.get(rig.id)?.mode, host.entries.get(rig.id)?.mode);
});

test('a tow order on one team leaves another team’s claim on the same wreck alone', () => {
  const { sim, ref } = setup();
  assert.ok(sim.disableAIForTeam(1), 'team 1 is a human seat');
  const spot = pointAlongPath(sim, ref, 30);
  const wreck = pushWreck(sim, spot);
  must(sim.spawnUnit(0, 'scout', spot.x + 1, spot.z, 0));
  must(sim.spawnUnit(1, 'scout', spot.x - 1, spot.z, 0));
  const rig0 = must(sim.spawnUnit(0, 'towrig', ref.x, ref.z + 3, 0));
  const rig0b = must(sim.spawnUnit(0, 'towrig', ref.x + 1, ref.z + 3, 0));
  const far = pointAlongPath(sim, ref, 45);
  const rig1 = must(sim.spawnUnit(1, 'towrig', far.x, far.z, 0));
  const order = (team: number, r: SimUnitState) =>
    sim.executeNetCommand(team, 'towTarget', { unitIds: [r.id], targetId: wreck.id, targetKind: 'wreck' });

  assert.ok(order(1, rig1));
  assert.ok(order(0, rig0));
  assert.equal(entryOf(sim, rig1)?.targetId, wreck.id, 'the other team keeps its claim');
  assert.equal(entryOf(sim, rig0)?.targetId, wreck.id);
  assert.ok(order(0, rig0b));
  assert.equal(entryOf(sim, rig0b)?.targetId, wreck.id, 'a teammate takes the job over');
  assert.equal(entryOf(sim, rig0)?.targetId ?? null, null, 'from the teammate');
  assert.equal(entryOf(sim, rig1)?.targetId, wreck.id, 'and the other team still keeps its claim');
});

test('Hold set mid-fetch or mid-haul stops the rig where it is', () => {
  {
    const { sim, rig } = fetchUnderway('field');
    assert.equal(entryOf(sim, rig)?.mode, 'fetch');
    assert.equal(rig.state, 'MOVING');
    assert.ok(sim.executeNetCommand(0, 'setStance', { unitIds: [rig.id], stance: 'hold' }));
    runPass(sim);
    assert.equal(entryOf(sim, rig)?.mode, 'guard');
    assert.equal(rig.state, 'IDLE', 'the fetch move is cancelled');
    const at = { x: rig.x, z: rig.z };
    run(sim, 5);
    assert.ok(Math.hypot(rig.x - at.x, rig.z - at.z) < 1, 'the rig stays put');
  }
  {
    const { sim, rig, wreck } = haulUnderway();
    assert.equal(entryOf(sim, rig)?.mode, 'deliver');
    assert.ok(sim.executeNetCommand(0, 'setStance', { unitIds: [rig.id], stance: 'hold' }));
    runPass(sim);
    assert.equal(rig.state, 'IDLE', 'the haul move is cancelled');
    run(sim, 10);
    assert.equal(rig.towingTargetId, wreck.id, 'the load stays on the tether');
    assert.ok(sim.wreckage.includes(wreck), 'and is not delivered');
  }
});

test('a far tow order on a target the team cannot see is refused the same as an id that names nothing', () => {
  const { sim, ref } = setup();
  const rig = must(sim.spawnUnit(0, 'towrig', ref.x, ref.z + 3, 0));
  const far = pointAlongPath(sim, ref, 100);
  const wreck = pushWreck(sim, far);
  const tank = must(sim.spawnUnit(1, 'tank', far.x + 4, far.z, 0));
  tank.empTimer = 30;
  tank.stance = 'hold';
  const ask = (targetId: number, targetKind: string) =>
    sim.executeNetCommand(0, 'towTarget', { unitIds: [rig.id], targetId, targetKind });
  const missing = 1e6;
  assert.equal(ask(wreck.id, 'wreck'), ask(missing, 'wreck'));
  assert.equal(ask(wreck.id, 'wreck'), false);
  assert.equal(ask(tank.id, 'unit'), ask(missing, 'unit'));
  assert.equal(ask(tank.id, 'unit'), false);
  assert.equal(entryOf(sim, rig)?.mode ?? 'guard', 'guard');
  assert.equal(rig.moveGoal ?? null, null, 'the rig was not sent anywhere');

  must(sim.spawnUnit(0, 'scout', far.x + 1, far.z + 1, 0));
  assert.equal(ask(wreck.id, 'wreck'), true, 'in sight, the same order goes through');
});

test('an enemy the team cannot see does not make a rig drop its claim', () => {
  const { sim, ref } = setup();
  pullBackStartingEscorts(sim, ref);
  const far = pointAlongPath(sim, ref, 50);
  const wreck = pushWreck(sim, far);
  const sightR = (UNITS.scout.sight ?? 8) * TILE_SIZE;
  const range = must(UNITS.tank.weapon?.range);
  // The spotter sees the wreck at the edge of its sight; the tank, past the wreck, has it in range unseen.
  const sp = must(sim.spawnUnit(0, 'scout', far.x - sightR * 0.8, far.z, 0));
  sp.stance = 'hold';
  const rig = must(sim.spawnUnit(0, 'towrig', ref.x, ref.z + 3, 0));
  runPass(sim);
  assert.equal(entryOf(sim, rig)?.targetId, wreck.id);
  const tank = must(sim.spawnUnit(1, 'tank', far.x + range, far.z, 0));
  tank.stance = 'hold';
  const auto = strat(sim).towAuto as unknown as {
    buildView(team: number): unknown;
    canSee(view: unknown, x: number, z: number): boolean;
  };
  assert.equal(auto.canSee(auto.buildView(0), tank.x, tank.z), false, 'the tank is out of sight');
  runPass(sim);
  runPass(sim);
  assert.equal(entryOf(sim, rig)?.targetId, wreck.id, 'the claim stands');
});

test('AI takeover hands a team’s rigs to the AI and reclaiming the seat hands them back', () => {
  const { sim, ref } = setup();
  const rig = must(sim.spawnUnit(0, 'towrig', ref.x, ref.z + 3, 0));
  const auto = strat(sim).towAuto;
  runPass(sim);
  assert.ok(auto.entries.has(rig.id));
  assert.ok(sim.executeNetCommand(0, 'aiTakeover', { difficulty: 'normal' }));
  assert.equal(auto.isTeamAutomated(0), false);
  runPass(sim);
  assert.equal(auto.entries.has(rig.id), false, 'the AI drives the rig now');
  assert.ok(sim.executeNetCommand(0, 'humanReclaim', {}));
  assert.equal(auto.isTeamAutomated(0), true);
  runPass(sim);
  assert.ok(auto.entries.has(rig.id), 'back with the player, the rig runs on its own again');
});

test('a rig that dies or is stunned mid-job frees its wreck for a teammate', () => {
  for (const knockOut of [(r: SimUnitState) => (r.hp = 0), (r: SimUnitState) => (r.empTimer = 10)]) {
    const { sim, ref } = setup();
    const far = pointAlongPath(sim, ref, 50);
    const wreck = pushWreck(sim, far);
    must(sim.spawnUnit(0, 'scout', far.x + 1, far.z, 0));
    const rig = must(sim.spawnUnit(0, 'towrig', ref.x, ref.z + 3, 0));
    runPass(sim);
    assert.equal(entryOf(sim, rig)?.targetId, wreck.id);
    knockOut(rig);
    // Nearer the far wreck than to anything a dead rig leaves behind at base.
    const near = pointAlongPath(sim, ref, 42);
    const rig2 = must(sim.spawnUnit(0, 'towrig', near.x, near.z, 0));
    runPass(sim);
    assert.equal(entryOf(sim, rig)?.targetId ?? null, null, 'the claim is released');
    assert.equal(entryOf(sim, rig2)?.targetId, wreck.id, 'a teammate takes the wreck');
  }
});

test('towTarget only takes a finite numeric target id', () => {
  const { sim, ref } = setup();
  const rig = must(sim.spawnUnit(0, 'towrig', ref.x, ref.z + 3, 0));
  const wreck = pushWreck(sim, { x: rig.x + 2, z: rig.z });
  for (const targetId of [{ id: wreck.id, kind: 'wreck' }, String(wreck.id), Number.NaN, null]) {
    assert.equal(
      sim.executeNetCommand(0, 'towTarget', { unitIds: [rig.id], targetId, targetKind: 'wreck' }),
      false,
      `targetId ${JSON.stringify(targetId)} is refused`
    );
  }
  assert.equal(rig.towingTargetId ?? null, null);
  assert.ok(sim.executeNetCommand(0, 'towTarget', { unitIds: [rig.id], targetId: wreck.id, targetKind: 'wreck' }));
  assert.equal(rig.towingTargetId, wreck.id);
});

// ---------------------------------------------------------------------------
// Rigs keep out of fights: retreat under fire, hot zones, route danger, home leash, low health.
// ---------------------------------------------------------------------------

interface AutoInternals {
  addHotZone(team: number, x: number, z: number, now: number): void;
}

/** Keep the wreck within the home leash even on a straight road out of the base. */
function fetchUnderway(start: 'refinery' | 'field' = 'refinery'): {
  sim: Simulation;
  ref: { x: number; z: number };
  wreck: Wreck;
  rig: SimUnitState;
} {
  const { sim, ref } = setup();
  const { wreck } = spottedWreck(sim, ref, TOW_AUTO_HOME_LEASH);
  // Stop tests need open ground where harvesters leaving the refinery
  // cannot push an idle rig through unit separation.
  const at = start === 'field' ? pointAlongPath(sim, ref, 15) : { x: ref.x, z: ref.z + 3 };
  const rig = must(sim.spawnUnit(0, 'towrig', at.x, at.z, 0));
  runPass(sim);
  assert.equal(entryOf(sim, rig)?.targetId, wreck.id, 'the rig sets out for the wreck');
  run(sim, 2);
  return { sim, ref, wreck, rig };
}

function nearOwnBase(sim: Simulation, p: { x: number; z: number }, within: number): boolean {
  return sim.buildings.some((b) => b.team === 0 && b.hp > 0 && Math.hypot(p.x - b.x, p.z - b.z) <= within);
}

test('a rig hit on its way to a wreck drops the job, marks the spot for the team and drives home', () => {
  const { sim, ref, wreck, rig } = fetchUnderway();
  sim.damageUnit(rig, 60, null);
  runPass(sim);
  const e = must(entryOf(sim, rig));
  assert.equal(e.mode, 'retreat', 'the rig retreats');
  assert.equal(e.targetId, null, 'the claim is dropped');
  const auto = strat(sim).towAuto;
  assert.ok(
    auto.hotZones.some((h) => h.team === 0 && Math.hypot(h.x - rig.x, h.z - rig.z) < 8),
    'the hit leaves a hot zone where it happened'
  );
  assert.ok(
    auto.serializeFailed().some((r) => r[0] === 0 && r[2] === wreck.id),
    'the wreck is skipped by the whole team'
  );
  const goal = must(rig.moveGoal, 'the rig has orders');
  assert.ok(nearOwnBase(sim, goal, 16), `the rig heads home, goal ${goal.x.toFixed(1)},${goal.z.toFixed(1)}`);

  const rig2 = must(sim.spawnUnit(0, 'towrig', ref.x + 1, ref.z + 3, 0));
  runPass(sim);
  assert.equal(entryOf(sim, rig2)?.targetId ?? null, null, 'a teammate does not take the wreck either');

  run(sim, TOW_AUTO_RETREAT_S + 1);
  assert.notEqual(entryOf(sim, rig)?.mode, 'retreat', 'the rig goes back to work once it has rested');
});

test('a rig hit with no base left to go home to stops instead of driving on to the wreck', () => {
  const { sim, wreck, rig } = fetchUnderway('field');
  assert.equal(rig.state, 'MOVING');
  for (const b of sim.buildings) {
    if (b.team === 0 && ['refinery', 'smelter', 'yard', 'extractor'].includes(b.type)) b.hp = 0;
  }
  sim._cleanupDead();
  // A power plant keeps the team in the game; it is no anchor and takes no drop-offs.
  must(placeNearSpawn(sim, 0, 'power'), 'power plant placed');
  sim._checkVictory();
  assert.equal(sim.gameOver, false, 'the team is still in the game');
  assert.ok(
    !sim.buildings.some(
      (b) => b.team === 0 && b.hp > 0 && ['refinery', 'smelter', 'yard', 'extractor'].includes(b.type)
    )
  );
  sim.damageUnit(rig, 60, null);
  runPass(sim);
  assert.equal(entryOf(sim, rig)?.mode, 'retreat', 'the rig retreats');
  assert.equal(rig.state, 'IDLE', 'with no base the rig cancels the fetch move');
  const before = Math.hypot(wreck.x - rig.x, wreck.z - rig.z);
  run(sim, 2);
  const goal = rig.moveGoal;
  assert.ok(!goal || Math.hypot(goal.x - wreck.x, goal.z - wreck.z) > 4, 'the rig no longer has orders to the wreck');
  assert.ok(Math.hypot(wreck.x - rig.x, wreck.z - rig.z) >= before - 1, 'the rig does not close on the wreck');
});

test('a rig ambushed by a real enemy gun gets away and does not stop to trade shots', () => {
  const { sim, wreck, rig } = fetchUnderway();
  run(sim, 4);
  assert.equal(entryOf(sim, rig)?.mode, 'fetch', 'the rig is well out from the base');
  // An enemy tank on Hold appears just ahead of the rig, already in range.
  const dx = wreck.x - rig.x;
  const dz = wreck.z - rig.z;
  const len = Math.hypot(dx, dz);
  const tank = must(sim.spawnUnit(1, 'tank', rig.x + (dx / len) * 7, rig.z + (dz / len) * 7, 0));
  tank.stance = 'hold';
  const range = must(UNITS.tank.weapon?.range);
  const hp0 = rig.hp;
  let attacking = 0;
  let retreated = false;
  run(sim, 20, () => {
    if (rig.state === 'ATTACKING') attacking++;
    if (entryOf(sim, rig)?.mode === 'retreat') retreated = true;
    return false;
  });
  assert.ok(rig.hp > 0 && sim.units.includes(rig), 'the rig survives');
  assert.ok(rig.hp < hp0, 'the tank did hit it');
  assert.ok(retreated, 'the real hit sends the rig home');
  assert.ok(
    Math.hypot(rig.x - tank.x, rig.z - tank.z) > range,
    `the rig is out of the tank’s reach: rig ${rig.x.toFixed(1)},${rig.z.toFixed(1)} tank ${tank.x.toFixed(1)},${tank.z.toFixed(1)}`
  );
  assert.ok(nearOwnBase(sim, rig, 24), `the rig is back at the base, at ${rig.x.toFixed(1)},${rig.z.toFixed(1)}`);
  assert.ok(
    attacking * SIM_DT < 1.5,
    `the rig does not stand and fight, ${(attacking * SIM_DT).toFixed(2)}s attacking`
  );
  assert.ok(
    strat(sim).towAuto.hotZones.some((h) => h.team === 0),
    'the team remembers where it was hit'
  );
  assert.notEqual(entryOf(sim, rig)?.targetId, wreck.id, 'and the wreck is left alone');
});

test('the slow burn of radiation does not count as being shot at', () => {
  const { sim, wreck, rig } = fetchUnderway();
  for (let i = 0; i < 6; i++) {
    sim.damageUnit(rig, 6, null, { isRadiation: true });
    runPass(sim);
  }
  assert.equal(entryOf(sim, rig)?.targetId, wreck.id, 'the rig keeps its job');
  assert.equal(strat(sim).towAuto.hotZones.length, 0, 'and marks no hot zone');
});

test('a hit while hauling keeps the rig home after the delivery', () => {
  const { sim, ref, rig, wreck } = haulUnderway();
  assert.equal(rig.towingTargetId, wreck.id, 'the rig latches the wreck');
  sim.damageUnit(rig, 40, null);
  runPass(sim);
  assert.equal(entryOf(sim, rig)?.mode, 'deliver', 'a loaded rig keeps hauling home');
  run(sim, 30, () => !sim.wreckage.includes(wreck));
  assert.ok(!sim.wreckage.includes(wreck), 'the load is delivered');
  pushWreck(sim, pointAlongPath(sim, ref, 10));
  runPass(sim);
  assert.equal(entryOf(sim, rig)?.mode, 'retreat', 'and the rig rests at home before the next job');
});

test('rigs skip a wreck whose straight route passes enemy guns the team can see', () => {
  const { sim, ref } = setup();
  const { spot, wreck } = spottedWreck(sim, ref, 50);
  const rig = must(sim.spawnUnit(0, 'towrig', ref.x, ref.z + 3, 0));
  // A tank two thirds of the way out, pushed off the line away from the base: the wreck itself is out of
  // its reach, but the straight route passes within it.
  const dx = spot.x - rig.x;
  const dz = spot.z - rig.z;
  const len = Math.hypot(dx, dz);
  let px = -dz / len;
  let pz = dx / len;
  const mid = { x: rig.x + dx * 0.66, z: rig.z + dz * 0.66 };
  if (Math.hypot(mid.x + px - ref.x, mid.z + pz - ref.z) < Math.hypot(mid.x - ref.x, mid.z - ref.z)) {
    px = -px;
    pz = -pz;
  }
  const tank = must(sim.spawnUnit(1, 'tank', mid.x + px * 8, mid.z + pz * 8, 0));
  tank.stance = 'hold';
  const reach = must(UNITS.tank.weapon?.range) + 3;
  assert.ok(Math.hypot(tank.x - spot.x, tank.z - spot.z) > reach, 'the wreck itself is out of the tank’s reach');
  runPass(sim);
  runPass(sim);
  assert.equal(entryOf(sim, rig)?.targetId ?? null, null, 'the rig does not drive past the tank');

  tank.hp = 0;
  sim.units.splice(sim.units.indexOf(tank), 1);
  sim.unitById.delete(tank.id);
  runPass(sim);
  assert.equal(entryOf(sim, rig)?.targetId, wreck.id, 'with the tank gone the wreck is claimed');
});

test('a hot zone keeps the team’s rigs off a wreck until it cools down', () => {
  const { sim, ref } = setup();
  const spot = pointAlongPath(sim, ref, 20);
  const wreck = pushWreck(sim, spot);
  (strat(sim).towAuto as unknown as AutoInternals).addHotZone(0, spot.x, spot.z, sim.time);
  const rig = must(sim.spawnUnit(0, 'towrig', ref.x, ref.z + 3, 0));
  runPass(sim);
  assert.equal(entryOf(sim, rig)?.targetId ?? null, null, 'no rig drives into the hot zone');
  run(sim, TOW_AUTO_HOT_ZONE_S + 5, () => entryOf(sim, rig)?.targetId === wreck.id);
  assert.equal(strat(sim).towAuto.hotZones.length, 0, 'the hot zone has expired');
  assert.equal(entryOf(sim, rig)?.targetId, wreck.id, 'then the wreck is claimed');
});

test('rigs only claim wrecks near the team’s own buildings', () => {
  const { sim, ref } = setup();
  spottedWreck(sim, ref, 84);
  const rig = must(sim.spawnUnit(0, 'towrig', ref.x, ref.z + 3, 0));
  runPass(sim);
  runPass(sim);
  assert.equal(entryOf(sim, rig)?.targetId ?? null, null, 'a wreck far from home is left alone');
});

test('a badly damaged rig waits at the base and goes back to work once repaired', () => {
  const { sim, ref } = setup();
  const wreck = pushWreck(sim, pointAlongPath(sim, ref, 14));
  const rig = must(sim.spawnUnit(0, 'towrig', ref.x, ref.z + 3, 0));
  const full = rig.maxHp ?? must(UNITS.towrig.hp);
  rig.hp = full * TOW_AUTO_LOW_HP * 0.5;
  runPass(sim);
  runPass(sim);
  assert.equal(entryOf(sim, rig)?.mode, 'retreat', 'the damaged rig stays home');
  assert.equal(entryOf(sim, rig)?.targetId ?? null, null);
  rig.hp = full;
  runPass(sim);
  runPass(sim);
  assert.equal(entryOf(sim, rig)?.targetId, wreck.id, 'repaired, it takes the wreck');
});

test('a player tow order still runs when the rig is hit', () => {
  const { sim, ref } = setup();
  const { wreck } = spottedWreck(sim, ref, 45);
  const rig = must(sim.spawnUnit(0, 'towrig', ref.x, ref.z + 3, 0));
  assert.ok(strat(sim).orderTowFetch(rig, { id: wreck.id, kind: 'wreck' }), 'the order is accepted');
  run(sim, 2);
  sim.damageUnit(rig, 60, null);
  runPass(sim);
  const e = must(entryOf(sim, rig));
  assert.equal(e.mode, 'fetch', 'the player’s job goes on');
  assert.equal(e.targetId, wreck.id);
});

test('a save taken while a rig retreats from a hot zone plays out the same once restored', () => {
  const { sim, rig } = fetchUnderway();
  sim.damageUnit(rig, 60, null);
  runPass(sim);
  assert.equal(entryOf(sim, rig)?.mode, 'retreat');
  const re = makeSim();
  re.restoreState(JSON.parse(JSON.stringify(sim.serializeState())));
  stepInParity(sim, re, rig, TOW_AUTO_RETREAT_S + 5, (s) => strat(s).towAuto.serializeHotZones());
});

test('the net snapshot carries hot zones and retreating rigs to a guest', () => {
  const { sim, rig } = fetchUnderway();
  sim.damageUnit(rig, 60, null);
  runPass(sim);
  const guest = guestOf(sim);
  const host = strat(sim).towAuto;
  const net = strat(guest).towAuto;
  assert.ok(host.hotZones.length > 0);
  assert.deepEqual(net.serializeHotZones(), host.serializeHotZones());
  assert.deepEqual(net.packNet(), host.packNet());
  assert.equal(net.entries.get(rig.id)?.mode, 'retreat');
});
