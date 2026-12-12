import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { MAP_SIZE } from '../src/engine/math.js';
import { SIM_DT, UNITS } from '../src/game/config.js';
import { Simulation } from '../src/game/simulation.js';
import { FOG_VISIBLE, FogOfWar } from '../src/game/fogOfWar.js';
import { DROPSHIP_CAPACITY, DROPSHIP_COOLDOWN, DROPSHIP_RANGE } from '../src/game/sim/airliftRules.js';
import { stepAirlifts } from '../src/game/sim/airlift.js';
import { reconstructFullNetSnapshot } from '../src/game/sim/netCommands.js';
import { NetSession } from '../src/net/netSync.js';
import { encodeBinarySnapshot, decodeBinarySnapshot } from '../src/net/snapshotBinary.js';
import { computeCheckpointHash } from './simBatchHelpers.js';
import { placeNearSpawn } from './helpers.js';

function scene(guest = false) {
  const sim = new Simulation({ mapId: 'rustbasin', seed: 1337, enableAI: false, isNetClient: guest });
  sim.weather.enabled = false;
  return sim;
}

// A clear pavement patch west of the industrial towers on this seed.
const x = 57,
  z = 349;

test('A shuttle departing across its own flight deck survives the opening windstorm', () => {
  const sim = scene();
  sim.weather.enabled = true;
  sim.weather.windSpeed = 14.5;
  const pad = placeNearSpawn(sim, 0, 'helipad')!;
  assert.ok(pad && placeNearSpawn(sim, 0, 'tech'));
  sim.teams[0].credits = 15000;
  sim.teams[0].alloy = 5000;
  assert.ok(sim.queueProduction(0, 'vehicle', 'dropship'));
  sim._updateProduction(100);
  const shuttle = sim.units.at(-1)!;
  assert.equal(shuttle.type, 'dropship');
  for (let i = 0; i < 70; i++) sim.step();
  assert.equal(shuttle.hp, shuttle.maxHp);
  assert.equal(shuttle.state, 'IDLE');
  const droid = sim.spawnUnit(0, 'rocket', shuttle.x, shuttle.z)!;
  assert.ok(sim.loadDropship(0, [droid.id], shuttle.id));
  assert.equal(shuttle.passengerCount, 1);
});

test('Trained shuttles meet infantry outside the pad, avoiding a blocked default rally but honoring an explicit one', () => {
  const sim = scene();
  const team = sim.teams[0];
  const pad = placeNearSpawn(sim, 0, 'helipad')!;
  assert.ok(pad && placeNearSpawn(sim, 0, 'tech'));
  team.credits = 15000;
  team.alloy = 5000;
  pad.rallyPoint = { x: pad.x, z: pad.z };
  const train = () => {
    assert.ok(sim.queueProduction(0, 'vehicle', 'dropship'));
    sim._updateProduction(100);
    const unit = sim.units.at(-1)!;
    assert.equal(unit.type, 'dropship');
    assert.ok(sim.pathfinder.isWorldWalkable(unit.x, unit.z));
    return unit;
  };
  const first = train();
  assert.equal(first.state, 'IDLE');
  const droid = sim.spawnUnit(0, 'droid', first.x, first.z)!;
  assert.ok(sim.loadDropship(0, [droid.id], first.id));
  assert.equal(first.passengerCount, 1);
  sim.setRallyPoint(pad.id, pad.x, pad.z);
  const second = train();
  assert.deepEqual(second.moveGoal, pad.rallyPoint);
});

test('Only the nearest four eligible infantry board. Cargo stays counted, untargetable and out of sight', () => {
  const sim = scene();
  const ship = sim.spawnUnit(0, 'dropship', x, z)!;
  const squad = ['droid', 'engineer', 'rocket', 'purge', 'droid'].map((type, i) =>
    sim.spawnUnit(0, type, x + i * 0.5, z)!
  );
  const ids = squad.map((u) => u.id);
  const enemy = sim.spawnUnit(1, 'droid', x, z)!;
  const tank = sim.spawnUnit(0, 'tank', x, z)!;
  const temporary = sim.spawnUnit(0, 'droid', x, z)!;
  temporary.isBroodling = true;
  const carrier = sim.spawnUnit(0, 'rocket', x, z)!;
  carrier.hasRelicId = 1;
  const invalid = [enemy.id, tank.id, temporary.id, carrier.id, ship.id];
  const pop = sim.getPopUsage(0).used;
  assert.equal(sim.executeNetCommand(1, 'loadDropship', { dropshipId: ship.id, unitIds: ids }), false);
  assert.equal(sim.executeNetCommand(0, 'loadDropship', { dropshipId: ship.id, unitIds: invalid }), false);
  sim._rebuildUnitSpatialGrid();
  const fog = new FogOfWar();
  squad[0].sight = 40;
  const far = sim.map.worldToTile(x + 65, z);
  const i = far.tz * MAP_SIZE + far.tx;
  fog.update(sim.units, [], 0);
  assert.equal(fog.grid[i], FOG_VISIBLE);
  assert.ok(
    sim.executeNetCommand(0, 'loadDropship', {
      dropshipId: ship.id,
      unitIds: [...invalid, ...ids.toReversed(), ...ids],
    })
  );
  assert.equal(ship.passengerCount, DROPSHIP_CAPACITY);
  assert.deepEqual(
    ship.passengers!.map((p) => p.id),
    ids.slice(0, DROPSHIP_CAPACITY)
  );
  assert.equal(sim.getPopUsage(0).used, pop);
  assert.ok(sim.findEntityById(ids[4]));
  for (const id of ids.slice(0, DROPSHIP_CAPACITY)) {
    assert.equal(sim.findEntityById(id), null);
    assert.equal(
      sim.units.some((u) => u.id === id),
      false
    );
    assert.equal(
      sim._unitGridCells.some((cell) => cell.some((u) => u.id === id)),
      false
    );
  }
  assert.equal(sim.executeNetCommand(0, 'move', { unitIds: ids.slice(0, 4), x: x + 40, z }), false);
  fog.update(sim.units, [], 0);
  assert.notEqual(fog.grid[i], FOG_VISIBLE);
  assert.equal(sim.executeNetCommand(1, 'unloadDropship', { dropshipId: ship.id, x, z }), false);
  assert.equal(sim.loadDropship(0, [ids[4]], ship.id), false);
});

test('Infantry approach the hovering pickup in strong winds, obey cancellation, and never board at a distance', () => {
  const sim = scene();
  const ship = sim.spawnUnit(0, 'dropship', x, z)!;
  const engineer = sim.spawnUnit(0, 'engineer', x - 11, z)!;
  const droid = sim.spawnUnit(0, 'droid', x - 10, z)!;
  sim.weather.enabled = true;
  sim.weather.windSpeed = 14.5;
  assert.ok(sim.loadDropship(0, [engineer.id, droid.id], ship.id));
  assert.equal(ship.passengerCount, 0);
  assert.equal(engineer.boardTargetId, ship.id);
  sim.issueStop(droid.id);
  assert.equal(droid.boardTargetId, undefined);
  const restored = scene();
  restored.restoreState(JSON.parse(JSON.stringify(sim.serializeState())));
  assert.equal(restored.unitById.get(engineer.id)?.boardTargetId, ship.id);
  for (let tick = 0; tick < 100 && !ship.passengerCount; tick++) sim.step();
  assert.equal(ship.passengerCount, 1);
  assert.equal(ship.passengers?.[0]?.id, engineer.id);
  assert.deepEqual(ship.liftOrigin, { x, z });
  assert.equal(sim.unitById.get(droid.id), droid);
  assert.ok(sim.loadDropship(0, [droid.id], ship.id));
  sim.issueMove(droid.id, x - 9, z + 2);
  assert.equal(droid.boardTargetId, undefined);
});

test('Range follows the first pickup, even under wind or new boarding. Blocked zones retain the whole squad', () => {
  const sim = scene();
  const ship = sim.spawnUnit(0, 'dropship', x, z)!;
  const units = [sim.spawnUnit(0, 'rocket', x, z)!, sim.spawnUnit(0, 'droid', x - 8, z)!];
  assert.ok(sim.loadDropship(0, [units[0].id], ship.id));
  ship.x = x - 8;
  assert.ok(sim.loadDropship(0, [units[1].id], ship.id));
  assert.deepEqual(ship.liftOrigin, { x, z });
  assert.equal(sim.unloadDropship(0, ship.id, x - DROPSHIP_RANGE - 1, z), false);
  assert.equal(sim.unloadDropship(0, ship.id, NaN, z), false);
  assert.equal(sim.executeNetCommand(0, 'move', { unitIds: [ship.id], x: x + 50, z }), false);
  assert.equal(sim.executeNetCommand(0, 'move', { unitIds: [ship.id], x, z, bx: x + 52, bz: z, patrol: true }), false);
  sim.issueMove(ship.id, x - DROPSHIP_RANGE - 1, z);
  sim.issuePatrol(ship.id, x, z, x + DROPSHIP_RANGE + 5, z);
  assert.equal(ship.state, 'IDLE');
  ship.x = x + DROPSHIP_RANGE + 1;
  stepAirlifts(sim, SIM_DT);
  assert.equal(ship.x, x + DROPSHIP_RANGE);
  ship.x = x;
  assert.ok(sim.unloadDropship(0, ship.id, x - 8, z));
  sim.issueStop(ship.id);
  assert.equal(ship.dropTarget, undefined);
  const t = sim.map.worldToTile(x, z);
  const oldGrid = sim.pathfinder.buildingGrid.slice();
  for (let iz = -2; iz <= 2; iz++)
    for (let ix = -2; ix <= 2; ix++) {
      if (ix || iz) sim.pathfinder.buildingGrid[(t.tz + iz) * MAP_SIZE + t.tx + ix] = 1;
    }
  assert.equal(sim.unloadDropship(0, ship.id, x, z), false);
  assert.equal(ship.passengerCount, 2);
  assert.ok(ship.pathBlocked);
  assert.ok(units.every((u) => !sim.unitById.has(u.id)));
  sim.pathfinder.buildingGrid[t.tz * MAP_SIZE + t.tx] = 1;
  const stranded = sim.spawnUnit(0, 'droid', x - 12, z)!;
  sim.issueMove(stranded.id, x - 8, z);
  const previous = stranded.moveGoal;
  assert.equal(sim.loadDropship(0, [stranded.id], ship.id), false);
  assert.equal(stranded.moveGoal, previous);
  sim.pathfinder.buildingGrid.set(oldGrid);
  const blocker = sim.spawnUnit(0, 'tank', x, z)!;
  const rngState = sim.rng.state;
  const next = sim.nextEntityId;
  assert.ok(sim.unloadDropship(0, ship.id, x, z));
  assert.equal(sim.nextEntityId, next);
  assert.equal(sim.rng.state, rngState);
  const deployed = units.map((u) => sim.unitById.get(u.id)!);
  assert.ok(deployed.every((u) => Math.hypot(u.x - blocker.x, u.z - blocker.z) >= u.radius + blocker.radius));
  assert.ok(Math.hypot(deployed[0].x - deployed[1].x, deployed[0].z - deployed[1].z) >= 1);
  assert.equal(ship.liftCooldown, DROPSHIP_COOLDOWN);
  assert.equal(sim.loadDropship(0, [units[0].id], ship.id), false);
  stepAirlifts(sim, DROPSHIP_COOLDOWN);
  assert.ok(sim.loadDropship(0, [units[0].id], ship.id));
});

test('A distant drop does not probe terrain in fog. A newly obstructed landing keeps the passengers safe', () => {
  const sim = scene();
  const ship = sim.spawnUnit(0, 'dropship', x, z)!;
  const droid = sim.spawnUnit(0, 'droid', x, z)!;
  assert.ok(sim.loadDropship(0, [droid.id], ship.id));
  const target = { x: x - 34, z };
  const tile = sim.map.worldToTile(target.x, target.z);
  const index = tile.tz * MAP_SIZE + tile.tx;
  sim.fog.reset();
  sim.pathfinder.buildingGrid[index] = 1;
  assert.ok(sim.unloadDropship(0, ship.id, target.x, target.z));
  assert.deepEqual(ship.dropTarget, target);
  assert.equal(sim.fog.grid[index], 0);
  assert.ok(!ship.pathBlocked);
  ship.x = target.x;
  ship.empTimer = 1;
  stepAirlifts(sim, SIM_DT);
  assert.deepEqual(ship.dropTarget, target);
  ship.empTimer = 0;
  stepAirlifts(sim, SIM_DT);
  assert.equal(ship.dropTarget, undefined);
  assert.ok(ship.pathBlocked);
  assert.equal(ship.passengerCount, 1);
  assert.ok(!sim.unitById.has(droid.id));
  assert.ok(sim.unloadDropship(0, ship.id, x, z));
});

test('Delivery resumes after a save. Full reconnects and binary deltas preserve passengers, statuses and population', () => {
  const host = scene();
  const ship = host.spawnUnit(0, 'dropship', x, z)!;
  const u = host.spawnUnit(0, 'rocket', x, z)!;
  u.kills = 5;
  u.vetRank = 1;
  u.vetXp = 135.5;
  host._recalcUnitStats(u);
  u.hp = 105.25;
  u.popCost = 0.5;
  u.shieldHp = 0;
  u.maxShieldHp = 50;
  const used = host.getPopUsage(0).used;
  const built = host.stats[0].unitsBuilt;
  const base = host.packNetSnapshot(0);
  const guest = scene(true);
  guest.applyNetSnapshot(base, 0);
  assert.ok(host.executeNetCommand(0, 'loadDropship', { dropshipId: ship.id, unitIds: [u.id] }));
  assert.ok(host.executeNetCommand(0, 'unloadDropship', { dropshipId: ship.id, x: x - 14, z }));
  host.step();
  const packed = host.packNetSnapshot(0, base);
  const full = reconstructFullNetSnapshot(base, decodeBinarySnapshot(encodeBinarySnapshot(packed)!)!)!;
  assert.ok(guest.applyNetSnapshot(full, 100));
  const effect = guest.effects.find((fx) => fx.type === 'airlift');
  assert.equal(effect?.variant, 1);
  assert.equal(effect?.team, 0);
  assert.equal(effect?.tx, x);
  assert.equal(effect?.tz, z);
  assert.ok((effect?.ty ?? 0) > (effect?.y ?? 0));
  assert.equal(guest.unitById.has(u.id), false);
  const copy = guest.unitById.get(ship.id)!;
  assert.deepEqual(copy.passengers, ship.passengers);
  assert.deepEqual(copy.liftOrigin, ship.liftOrigin);
  assert.deepEqual(copy.dropTarget, ship.dropTarget);
  assert.equal(guest.getPopUsage(0).used, used);
  const fresh = scene(true);
  fresh.applyNetSnapshot(decodeBinarySnapshot(encodeBinarySnapshot(host.packNetSnapshot())!)!, 0);
  assert.equal(fresh.unitById.has(u.id), false);
  assert.deepEqual(fresh.unitById.get(ship.id)?.passengers, ship.passengers);
  const resumed = scene();
  assert.ok(resumed.restoreState(JSON.parse(JSON.stringify(host.serializeState()))));
  resumed.weather.enabled = false;
  assert.equal(resumed.unitById.has(u.id), false);
  const ship2 = resumed.unitById.get(ship.id)!;
  assert.deepEqual(ship2.passengers, ship.passengers);
  assert.deepEqual(ship2.dropTarget, ship.dropTarget);
  ship2.path = [];
  for (let k = 0; k < 90 && ship2.passengerCount; k++) resumed.step();
  const foot = resumed.unitById.get(u.id)!;
  assert.ok(foot);
  assert.equal(foot.hp, u.hp);
  assert.equal(foot.shieldHp, 0);
  assert.equal(foot.vetRank, 1);
  assert.equal(foot.vetXp, u.vetXp);
  assert.equal(foot.kills, u.kills);
  assert.equal(resumed.stats[0].unitsBuilt, built);
  assert.equal(resumed.getPopUsage(0).used, used);
  assert.equal(ship2.passengerCount, 0);
  assert.ok(Math.hypot(foot.x - (x - 14), foot.z - z) < 3.5);
  for (let k = 0; k < 90 && ship.passengerCount; k++) host.step();
  const delta = host.packNetSnapshot(0, full);
  const landed = reconstructFullNetSnapshot(full, decodeBinarySnapshot(encodeBinarySnapshot(delta)!)!)!;
  assert.ok(guest.applyNetSnapshot(landed, 200));
  assert.ok(guest.effects.some((fx) => fx.type === 'airlift' && fx.variant === 2));
  assert.equal(guest.stats[0].unitsBuilt, built);
  assert.equal(guest.getPopUsage(0).used, used);
  assert.equal(copy.passengerCount, 0);
  assert.equal(copy.dropTarget, undefined);
  assert.equal(copy.liftOrigin, undefined);
  assert.equal(copy.liftCooldown, DROPSHIP_COOLDOWN);
  assert.equal(guest.unitById.get(u.id)?.kills, u.kills);
  assert.equal(guest.units.filter((unit) => unit.id === u.id).length, 1);
});

test('Replay seeks restore the same squad and landing. Combat changes do not resend passengers', () => {
  const sim = scene();
  const ship = sim.spawnUnit(0, 'dropship', x, z)!;
  const squad = ['droid', 'droid', 'rocket', 'engineer'].map((type) => sim.spawnUnit(0, type, x, z)!.id);
  assert.ok(sim.loadDropship(0, squad, ship.id));
  assert.ok(sim.unloadDropship(0, ship.id, x - 8, z));
  const frame = sim.captureKeyframe();
  const checkpoint = computeCheckpointHash(sim);
  const before = sim.packNetSnapshot();
  ship.maxShieldHp = 100;
  ship.shieldHp = 30;
  const change = sim.packNetSnapshot(before.eventSeq, before);
  assert.ok(change.units.some((row) => row[0] === ship.id));
  assert.ok(!JSON.stringify(change.units).includes('passengers'));
  ship.passengers![0].hp -= 10;
  assert.notEqual(computeCheckpointHash(sim), checkpoint);
  assert.ok(sim.restoreKeyframe(frame));
  assert.equal(computeCheckpointHash(sim), checkpoint);
  for (let i = 0; i < 40; i++) sim.step();
  assert.ok(squad.every((id) => sim.unitById.has(id)));
  const landed = computeCheckpointHash(sim);
  assert.ok(sim.restoreKeyframe(frame));
  assert.ok(squad.every((id) => !sim.unitById.has(id)));
  for (let i = 0; i < 40; i++) sim.step();
  assert.equal(computeCheckpointHash(sim), landed);
});

test('A transport crash records each loss once and releases all population', () => {
  const sim = scene();
  const before = sim.getPopUsage(0).used;
  const ship = sim.spawnUnit(0, 'dropship', x, z)!;
  const u = sim.spawnUnit(0, 'engineer', x, z)!;
  const killer = sim.spawnUnit(1, 'interceptor', x, z)!;
  assert.ok(sim.loadDropship(0, [u.id], ship.id));
  const lost = sim.stats[0].unitsLost;
  sim.damageUnit(ship, 1e6, killer);
  sim.killUnit(ship, killer);
  assert.equal(sim.stats[0].unitsLost, lost + 2);
  assert.equal(killer.kills, 2);
  assert.equal(sim.getPopUsage(0).used, before);
  assert.equal(sim.findEntityById(u.id), null);
  assert.equal(ship.passengerCount, 0);
  assert.equal(sim._recentLosses.filter((e) => e.id === u.id).length, 1);
  assert.ok(UNITS.dropship.cost > UNITS.gunship.cost);
  assert.equal(UNITS.dropship.weapon, null);
});

test('Guest transfer orders accept only valid ids and finite coordinates, ignoring forged cargo and team', () => {
  const net = new NetSession();
  const commands: unknown[] = [];
  net.inMatch = true;
  net._peerToSlot.set('guest', 1);
  net.onCommand = (team, cmd, payload) => {
    commands.push([team, cmd, payload]);
  };
  const send = (cmd: string, payload: Record<string, unknown>) => net._handleGuestCommand('guest', { cmd, payload });
  send('loadDropship', { dropshipId: -3, unitIds: [5] });
  send('loadDropship', { dropshipId: 1, unitIds: ['3', -2] });
  send('unloadDropship', { dropshipId: 1, x: NaN, z: 100 });
  assert.deepEqual(commands, []);
  send('loadDropship', { dropshipId: 1, unitIds: [5, 5, '7', 6], team: 0, passengers: [1] });
  send('unloadDropship', { dropshipId: 1, x: 25, z: 30, liftCooldown: 0 });
  assert.deepEqual(commands, [
    [1, 'loadDropship', { dropshipId: 1, unitIds: [5, 6] }],
    [1, 'unloadDropship', { dropshipId: 1, x: 25, z: 30 }],
  ]);
});
