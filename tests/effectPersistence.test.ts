import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { Simulation, validateSavedSnapshot } from '../src/game/simulation.js';
import { computeSimCheckpointHash } from '../src/game/replayManager.js';
import { isUrbanBuildingProp } from '../src/game/sim/propsAndCraters.js';
import { reconstructFullNetSnapshot, type NetDeltaSnapshot } from '../src/game/sim/netCommands.js';
import { encodeBinarySnapshot, decodeBinarySnapshot } from '../src/net/snapshotBinary.js';
import { placeNearSpawn } from './helpers.js';
import { must } from './simBatchHelpers.js';

const checkpoint = (s: Simulation) =>
  computeSimCheckpointHash(s as unknown as Parameters<typeof computeSimCheckpointHash>[0]);
const options = {
  mapId: 'rustbasin',
  seed: 1337,
  enableAI: false,
  slots: (['ironbloom', 'glassbone'] as const).map((faction, i) => ({
    isHuman: true,
    faction,
    difficulty: 'brutal',
    allianceTeam: i + 1,
  })),
};
function reload(sim: Simulation) {
  const copy = new Simulation(options);
  assert.ok(copy.restoreState(JSON.parse(JSON.stringify(sim.serializeState()))));
  return copy;
}
function binary(host: Simulation, guest: Simulation, base?: ReturnType<Simulation['packNetSnapshot']>) {
  const snap = host.packNetSnapshot(0, base);
  snap.netSeq = (base?.netSeq ?? 0) + 1;
  const wire = must(decodeBinarySnapshot(must(encodeBinarySnapshot(snap))));
  if (base) assert.equal((wire as NetDeltaSnapshot).delta, true);
  const full = base ? reconstructFullNetSnapshot(base, wire as NetDeltaSnapshot) : wire;
  assert.ok(guest.applyNetSnapshot(full));
  return full;
}
test('Orbital Mirror on units and turrets survives saves, binary snapshots, refresh and expiry', () => {
  const s = new Simulation(options);
  assert.throws(() => validateSavedSnapshot({ ...s.serializeState(), v: 1 }));
  for (const type of ['power', 'power', 'power', 'radar'] as const) placeNearSpawn(s, 1, type);
  const b = must(placeNearSpawn(s, 1, 'turret'));
  const u = must(s.spawnUnit(1, 'droid', b.x + 3, b.z));
  const ranges = [u, b].map((v) => s._getEffectiveRange(1, must(v.weapon), v));
  const g = new Simulation({ ...options, localTeam: 1, isNetClient: true });
  const inspect = (sim: Simulation) => {
    const actors = [must(sim.unitById.get(u.id)), must(sim.buildingById.get(b.id))];
    return [
      sim.teams[1].powerCooldowns.recon_sweep,
      ...actors.flatMap((v) => [
        v.orbitalMirrorTimer ?? 0,
        v.orbitalMirrorRangeMult ?? 1,
        v.orbitalMirrorDmgMult ?? 1,
        sim._getEffectiveRange(1, must(v.weapon), v),
      ]),
    ];
  };
  assert.ok(s.castPower(1, 'recon_sweep', u.x, u.z));
  const hash = checkpoint(s);
  u.orbitalMirrorTimer = 14;
  assert.notEqual(checkpoint(s), hash);
  u.orbitalMirrorTimer = 15;
  let base = binary(s, g);
  assert.deepEqual(inspect(g), inspect(s));
  assert.deepEqual(inspect(g), [35, 15, 1.15, 1.2, ranges[0] * 1.15, 15, 1.15, 1.2, ranges[1] * 1.15]);
  for (let i = 0; i < 30; i++) s.step();
  const copy = reload(s);
  assert.deepEqual(inspect(copy), inspect(s));
  assert.equal(checkpoint(copy), checkpoint(s));
  base = binary(s, g, base);
  assert.deepEqual(inspect(g), inspect(s));
  for (const sim of [s, copy]) {
    sim.teams[1].powerCooldowns.recon_sweep = 0;
    assert.ok(sim.castPower(1, 'recon_sweep', u.x, u.z));
    const shooter = must(sim.unitById.get(u.id));
    const victim = must(sim.spawnUnit(0, 'harvester', u.x + 4, u.z));
    sim._fireWeapon(shooter, must(shooter.weapon), victim);
  }
  assert.equal(s.projectiles.at(-1)?.damage, copy.projectiles.at(-1)?.damage);
  base = binary(s, g, base);
  assert.deepEqual(inspect(g), inspect(s));
  for (let i = 0; i < 301; i++) s.step();
  binary(s, g, base);
  assert.deepEqual(inspect(g), inspect(s));
  assert.equal(g.unitById.get(u.id)?.orbitalMirrorDmgMult, 1);
  assert.equal(g.buildingById.get(b.id)?.orbitalMirrorTimer, 0);
});

test('Partial prop HP, the 60% collision threshold and one salvage drop survive repeated reloads and reconnects', () => {
  const s = new Simulation(options);
  const p = must(s.destructibleProps.find((v) => isUrbanBuildingProp(v) && !v.explosive && v.blocksPath));
  const inspect = (sim: Simulation) => {
    const v = must(sim._propById.get(p.propId));
    return [
      v.hp,
      v.state,
      v.blocksPath,
      v.collapseProgress,
      ...v.blockedTiles.map((i) => sim.pathfinder.propGrid[i]),
      sim.scrapFields.length,
      sim.scrapFields.reduce((n, f) => n + f.amount, 0),
    ];
  };
  const hash = checkpoint(s);
  s.damageProp(p, p.hp - 1);
  assert.notEqual(checkpoint(s), hash);
  const g = new Simulation({ ...options, isNetClient: true, localTeam: 1 });
  let base = binary(s, g);
  assert.deepEqual(inspect(g), inspect(s));
  let copy = reload(s);
  assert.deepEqual(inspect(copy), inspect(s));
  s.damageProp(p, 2);
  copy.damageProp(must(copy._propById.get(p.propId)), 2);
  for (let i = 0; i < 60; i++) {
    if ([0, 15, 18, 30].includes(i)) {
      copy = reload(copy);
      base = binary(s, g, base);
      assert.deepEqual(inspect(g), inspect(s));
      const joining = new Simulation({ ...options, isNetClient: true, localTeam: 1 });
      binary(s, joining);
      assert.deepEqual(inspect(joining), inspect(s));
    }
    assert.deepEqual(inspect(copy), inspect(s));
    s.step();
    copy.step();
  }
  assert.equal(copy.scrapFields.length, 7);
  assert.equal(checkpoint(copy), checkpoint(s));
  const before = checkpoint(copy);
  copy.scrapFields[0].amount--;
  assert.notEqual(checkpoint(copy), before);
  copy.scrapFields.pop();
  copy = reload(copy);
  for (let i = 0; i < 30; i++) copy.step();
  assert.equal(copy.scrapFields.length, 6);
});
