import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { SIM_DT } from '../src/game/config.js';
import { Simulation, type SimUnitState } from '../src/game/simulation.js';
import {
  TOW_AUTO_GUARD_LEASH,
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

/** Steps to the next automation pass so the rigs have just been looked at. */
function runPass(sim: Simulation): void {
  do sim.step(SIM_DT);
  while (sim.tick % TOW_AUTO_PASS_TICKS !== 0);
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

  const alloyBefore = sim.teams[0].alloy;
  run(sim, 60, () => sim.wreckage.every((w) => w.id !== wA.id && w.id !== wB.id));
  assert.ok(
    sim.wreckage.every((w) => w.id !== wA.id && w.id !== wB.id),
    'both wrecks are towed home'
  );
  assert.ok(sim.teams[0].alloy > alloyBefore, 'delivered wrecks pay Alloy');
});

test('a rig sent after a wreck turns back when the team loses sight of it', () => {
  const { sim, ref } = setup();
  const far = pointAlongPath(sim, ref, 72);
  const wreck = pushWreck(sim, far);
  const spotter = must(sim.spawnUnit(0, 'scout', far.x + 1, far.z, 0));
  const rig = must(sim.spawnUnit(0, 'towrig', ref.x, ref.z + 3, 0));
  runPass(sim);
  assert.equal(entryOf(sim, rig)?.mode, 'fetch');
  assert.equal(entryOf(sim, rig)?.targetId, wreck.id);

  // The spotter pulls back to base: nobody on the team can see the wreck now.
  spotter.x = ref.x + 2;
  spotter.z = ref.z + 6;
  spotter.path = [];
  run(sim, 2.5);
  const e = must(entryOf(sim, rig));
  assert.equal(e.mode, 'guard', 'the claim is dropped');
  assert.equal(e.targetId, null);
  assert.ok(
    sim.wreckage.some((w) => w.id === wreck.id),
    'the wreck is still out there'
  );
  const goal = must(rig.moveGoal, 'the rig has somewhere to go');
  assert.ok(Math.hypot(goal.x - far.x, goal.z - far.z) > 30, 'the rig heads back toward base, not to the wreck');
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
    const { sim, ref } = setup();
    pushWreck(sim, pointAlongPath(sim, ref, 12));
    const rig = must(sim.spawnUnit(0, 'towrig', ref.x, ref.z + 3, 0));
    sim.aiControllers.push({ team: 0, update: () => {} });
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

test('a tow order out of range drives the rig over and latches, even outside team sight', () => {
  const { sim, ref } = setup();
  const wreck = pushWreck(sim, pointAlongPath(sim, ref, 34));
  const rig = must(sim.spawnUnit(0, 'towrig', ref.x, ref.z + 3, 0));
  assert.ok(
    sim.executeNetCommand(0, 'towTarget', { unitIds: [rig.id], targetId: wreck.id, targetKind: 'wreck' }),
    'out-of-range tow order is accepted'
  );
  const e = must(entryOf(sim, rig));
  assert.equal(e.mode, 'fetch');
  assert.equal(e.manualJob, true);
  run(sim, 30, () => rig.towingTargetId === wreck.id);
  assert.equal(rig.towingTargetId, wreck.id, 'the rig latches on arrival');
});

test('auto-salvage state survives save/restore and the net snapshot', () => {
  const { sim, ref } = setup();
  const far = pointAlongPath(sim, ref, 60);
  const wreck = pushWreck(sim, far);
  must(sim.spawnUnit(0, 'scout', far.x + 1, far.z, 0));
  const rig = must(sim.spawnUnit(0, 'towrig', ref.x, ref.z + 3, 0));
  runPass(sim);
  const before = must(entryOf(sim, rig));
  assert.equal(before.mode, 'fetch');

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
    const wreck = pushWreck(sim, pointAlongPath(sim, ref, 44));
    const rig = must(sim.spawnUnit(0, 'towrig', ref.x, ref.z + 3, 0));
    sim.setUnitStance([rig.id], 'hold');
    assert.ok(sim.executeNetCommand(0, 'towTarget', { unitIds: [rig.id], targetId: wreck.id, targetKind: 'wreck' }));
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
