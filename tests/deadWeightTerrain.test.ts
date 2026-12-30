import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { MAP_SIZE } from '../src/engine/math.js';
import { OPERATIONS } from '../src/game/campaign/deadWeight/book.js';
import { warScenario, warSeed, warSlots } from '../src/game/campaign/deadWeight/scenario.js';
import { captureCampaignTerrain, restoreCampaignTerrain } from '../src/game/campaign/deadWeight/terrain.js';
import { loadCampaignMap } from '../src/game/map/campaign/loader.js';
import { warMapSpec } from '../src/game/map/campaign/warMap.js';
import { Simulation } from '../src/game/simulation.js';
import { reconstructFullNetSnapshot, type NetDeltaSnapshot } from '../src/game/sim/netCommands.js';
import { decodeBinarySnapshot, encodeBinarySnapshot } from '../src/net/snapshotBinary.js';

function prizeLaw(isNetClient = false) {
  const op = OPERATIONS.find((o) => o.code === 'A4')!;
  const seed = warSeed(op.id);
  // Use the general campaign loader so grid recovery cannot depend on loadWarMap.
  const map = loadCampaignMap(warMapSpec(op), { seed });
  return new Simulation(map as unknown as ConstructorParameters<typeof Simulation>[0], {
    seed,
    campaignScenario: warScenario(op, 'standard'),
    slots: warSlots(op),
    enableAI: false,
    weatherEnabled: false,
    isNetClient,
  });
}

test('A4. Demolishing a restored factory opens the same road and rollback reinstates the old obstruction', () => {
  const live = prizeLaw();
  const resume = prizeLaw();
  const guest = prizeLaw(true);
  // The eastern corner of this foundation clears a blocked concrete tile.
  const x = 72,
    z = 113,
    idx = z * MAP_SIZE + x;
  const before = JSON.stringify(live.serializeState());
  assert.equal(live.map.walkGrid[idx], 0);
  const factory = live.placeBuilding(0, 'factory', 69, 113, { instant: true, free: true, ignoreInfluence: true });
  assert.ok(factory);
  assert.equal(live.map.walkGrid[idx], 1);
  assert.ok(resume.restoreState(JSON.parse(JSON.stringify(live.serializeState()))));
  const first = { ...live.packNetSnapshot(0), netSeq: 1 };
  assert.ok(guest.applyNetSnapshot(decodeBinarySnapshot(encodeBinarySnapshot(first)!)!));
  for (const sim of [live, resume, guest]) {
    assert.deepEqual(sim.map.walkGrid, live.map.walkGrid);
    assert.deepEqual(sim.map.buildGrid, live.map.buildGrid);
    assert.ok(!sim.pathfinder.isTileWalkable(x, z));
  }
  for (const sim of [live, resume]) {
    sim.damageBuilding(sim.buildingById.get(factory.id)!, 1e7);
    sim._cleanupDead();
    assert.ok(sim.pathfinder.isTileWalkable(x, z));
  }
  const next = live.packNetSnapshot(first.eventSeq, first);
  const delta = decodeBinarySnapshot(encodeBinarySnapshot(next)!) as NetDeltaSnapshot;
  assert.equal(delta.delta, true);
  const cleared = reconstructFullNetSnapshot(first, delta);
  assert.ok(guest.applyNetSnapshot(cleared));
  assert.ok(guest.pathfinder.isTileWalkable(x, z));
  assert.ok(live.restoreState(JSON.parse(before)));
  const rewind = live.packNetSnapshot(cleared.eventSeq, cleared);
  const rollback = decodeBinarySnapshot(encodeBinarySnapshot(rewind)!) as NetDeltaSnapshot;
  assert.equal(rollback.delta, true);
  assert.ok(guest.applyNetSnapshot(reconstructFullNetSnapshot(cleared, rollback)));
  for (const sim of [live, guest]) {
    assert.equal(sim.map.walkGrid[idx], 0);
    assert.equal(sim.map.buildGrid[idx], 0);
    assert.ok(!sim.pathfinder.isTileWalkable(x, z));
  }
});

test('campaign terrain rejects malformed pad changes atomically and accepts saves from before pad recording', () => {
  const { map } = prizeLaw();
  const { vertices, depths } = captureCampaignTerrain(map)!;
  const old = map.walkGrid[0];
  const changed = old ? 0 : 1;
  for (const build of [
    [0, 2],
    [-1, 0],
    [map.buildGrid.length, 1],
    [2, 1, 1, 0],
  ]) {
    assert.ok(!restoreCampaignTerrain(map, { vertices, depths, pads: { walk: [0, changed], build } }));
    assert.equal(map.walkGrid[0], old);
  }
  map.walkGrid[0] = changed;
  map.craterDepth![0] = 1;
  assert.ok(restoreCampaignTerrain(map, { vertices, depths }));
  assert.equal(map.walkGrid[0], changed);
  assert.equal(map.craterDepth![0], 0);
});
