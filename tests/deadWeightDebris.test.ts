import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { reconstructFullNetSnapshot, type NetDeltaSnapshot } from '../src/game/sim/netCommands.js';
import { decodeBinarySnapshot, encodeBinarySnapshot } from '../src/net/snapshotBinary.js';
import { chitin } from '../tools/deadWeightBrood.js';
import { battle, runTrial } from '../tools/deadWeightTrial.js';

test('C5 tow rigs pursue the same wreck after every accepted save and finish on the original tick', () => {
  const uninterrupted = runTrial('C5', chitin.C5A);
  let resumes = 0;
  const resumed = runTrial('C5', chitin.C5A, { onResume: () => resumes++ });
  assert.ok(resumes >= 2);
  assert.ok(uninterrupted.flag('win'));
  assert.equal(resumed.flag('plan:C5'), 'A');
  assert.equal(resumed.sim.tick, uninterrupted.sim.tick);
  assert.equal(resumed.sim._debrisSeq, uninterrupted.sim._debrisSeq);
  assert.deepEqual(resumed.sim.wreckage, uninterrupted.sim.wreckage);
}, 30000);

test('debris IDs survive removal of the newest wreck, rollback, and a pre-counter save', () => {
  const { sim } = battle('C5');
  sim._pushWreckage(115, 115);
  sim._pushRubble(118, 118);
  sim._pushWreckage(121, 121);
  const removed = sim.wreckage.pop()!;
  const snap = JSON.stringify(sim.serializeState());
  sim._pushRubble(127, 127);
  sim._pushWreckage(130, 130);
  assert.ok(sim.restoreState(JSON.parse(snap)));
  sim._pushWreckage(124, 124);
  assert.equal(sim.wreckage.at(-1)?.id, removed.id + 1);
  const older = JSON.parse(snap);
  delete older.nextDebrisId;
  assert.ok(sim.restoreState(older));
  const highest = Math.max(...sim.rubblePiles.map((p) => p.id), ...sim.wreckage.map((p) => p.id));
  sim._pushRubble(133, 133);
  assert.equal(sim.rubblePiles.at(-1)?.id, highest + 1);
});

test('binary and delta snapshots carry the allocator and private campaign state only in full views', () => {
  const b = battle('G7');
  const { sim } = b;
  const guest = battle('G7', 'standard', true).sim;
  sim._pushWreckage(115, 115);
  const first = { ...sim.packNetSnapshot(0), netSeq: 1 };
  const wire = decodeBinarySnapshot(encodeBinarySnapshot(first)!)!;
  assert.ok(guest.applyNetSnapshot(wire));
  assert.equal(guest._debrisSeq, sim._debrisSeq);
  sim._pushRubble(118, 118);
  sim._pushWreckage(121, 121);
  const changed = sim.packNetSnapshot(first.eventSeq, first);
  const delta = decodeBinarySnapshot(encodeBinarySnapshot(changed)!) as NetDeltaSnapshot;
  assert.equal(delta.delta, true);
  const second = reconstructFullNetSnapshot(first, delta);
  assert.ok(guest.applyNetSnapshot(second));
  assert.equal(guest._debrisSeq, sim._debrisSeq);
  const same = sim.packNetSnapshot(second.eventSeq, second);
  assert.equal(reconstructFullNetSnapshot(second, same as NetDeltaSnapshot).nextDebrisId, sim._debrisSeq);
  assert.ok(Object.hasOwn(wire, 'campaign'));
  assert.ok(Object.hasOwn(second, 'campaign'));
  assert.equal(first.nextDebrisId, wire.nextDebrisId);
  const scoped = sim.packNetSnapshot(0, first, null, 1);
  assert.ok(!Object.hasOwn(scoped, 'delta'), 'Changing audience must discard a private baseline');
  b.set('enemy:orders', 'ambush');
  sim._pushRubble(126, 126);
  const update = sim.packNetSnapshot(scoped.eventSeq, scoped, null, 1);
  const projected = decodeBinarySnapshot(encodeBinarySnapshot(update)!) as NetDeltaSnapshot;
  assert.equal(projected.delta, true);
  for (const packet of [scoped, projected]) {
    assert.ok(!Object.hasOwn(packet, 'nextDebrisId'));
    assert.ok(!Object.hasOwn(packet, 'campaign'));
  }
  assert.ok(!Object.hasOwn(reconstructFullNetSnapshot(scoped, projected), 'campaign'));
});
