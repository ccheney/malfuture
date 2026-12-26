import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'vite-plus/test';
import { resolveUnitDef } from '../src/game/config.js';
import { Simulation, type SimTeamState, type SimUnitState, type SimBuildingState } from '../src/game/simulation.js';
import type { BuildingState, UnitState, TeamState } from '../src/game/types.js';
import { decodeBinarySnapshot, encodeBinarySnapshot } from '../src/net/snapshotBinary.js';
import { disastersOf, must } from './simBatchHelpers.js';

const options = { mapId: 'rustbasin', seed: 522, enableAI: false, playerFaction: 'ironbloom' };
function game(guest = false) {
  return new Simulation({ ...options, isNetClient: guest });
}

test('live entity fields are closed under type checking and clearing a field preserves the slot', () => {
  type Closed<T> = string extends keyof T ? never : true;
  const closed: [
    Closed<UnitState>,
    Closed<BuildingState>,
    Closed<TeamState>,
    Closed<SimUnitState>,
    Closed<SimBuildingState>,
    Closed<SimTeamState>,
  ] = [true, true, true, true, true, true];
  assert.ok(closed.every(Boolean));
  const root = resolve(import.meta.dirname, '../src');
  const files = [
    'main.ts',
    ...readdirSync(resolve(root, 'game'), { recursive: true, encoding: 'utf8' })
      .filter((f) => f.endsWith('.ts'))
      .map((f) => 'game/' + f),
  ];
  const fields = new Set<string>();
  for (const file of ['game/types.ts', 'game/sim/stateTypes.ts']) {
    const source = readFileSync(resolve(root, file), 'utf8');
    for (const match of source.matchAll(/export interface (?:Sim)?(?:Unit|Building)State\b[^{}]*\{([\s\S]*?)\n\}/g)) {
      for (const field of match[1].matchAll(/^  (\w+)\??:/gm)) fields.add(field[1]);
    }
  }
  assert.ok(fields.has('boardTargetId') && fields.has('_deployHpRatio'));
  for (const file of files) {
    const source = readFileSync(resolve(root, file), 'utf8');
    for (const match of source.matchAll(/\bdelete\s+([\w$]+)(?:\?*\.([\w$]+)|\[['"](\w+)['"]\])/g)) {
      assert.ok(!fields.has(match[2] ?? match[3]), file + ' deletes an entity field with ' + match[0]);
    }
  }
});

test('unit archetypes share a stable layout and only allocate their own components', () => {
  const sim = game();
  const [droid, tank, worker, salvager, transport, logistics] = [
    'droid',
    'tank',
    'harvester',
    'salvager',
    'dropship',
    'logistics',
  ].map((type, i) => must(sim.spawnUnit(0, type, 45 + i, 70)));
  const keys = Object.keys(droid);
  for (const unit of [tank, worker, salvager, transport, logistics]) assert.deepEqual(Object.keys(unit), keys);
  for (const unit of [droid, tank]) {
    assert.equal(unit.harvester, null);
    assert.equal(unit.airlift, null);
    assert.equal(unit.factionFx, null);
    assert.ok(!Object.values(unit).some((v) => v instanceof Map));
    assert.equal(unit.weapon, must(resolveUnitDef(unit.type, sim.teams[0].faction)).weapon);
    assert.ok(Object.isFrozen(unit.weapon));
  }
  assert.ok(worker.harvester && salvager.harvester && transport.airlift);
  assert.notEqual(worker.harvester.badCrystalCooldown, salvager.harvester.badCrystalCooldown);
  assert.ok(logistics.logisticsSlots?.length);
  droid.boardTargetId = transport.id;
  droid.bountyMarkTeam = 0;
  assert.equal(droid.airlift?.boardTargetId, transport.id);
  assert.equal(droid.factionFx?.bountyMarkTeam, 0);
  sim.issueStop(droid.id);
  assert.equal(droid.boardTargetId, undefined);
  assert.deepEqual(Object.keys(droid), keys);
});

test('an ion storm copies only the modified weapon and does not change other matches', () => {
  const sim = game();
  const other = game();
  const first = must(sim.spawnUnit(0, 'swarmer', 50, 50));
  const second = must(other.spawnUnit(0, 'swarmer', 50, 50));
  const weapon = must(first.weapon);
  assert.equal(second.weapon, weapon);
  const storm = disastersOf(sim);
  storm.triggerDisaster('ion_storm', { duration: 1, wx: 200, wz: 200, skipCinematic: true });
  assert.equal(first.weapon?.range, weapon.range * 0.65);
  assert.equal(second.weapon, weapon);
  storm.update(1);
  assert.equal(first.weapon?.range, weapon.range);
});

test('a replay seek shares frozen weapons across reinforcements and isolates private overrides', () => {
  const sim = game();
  const original = must(sim.spawnUnit(0, 'tank', 50, 50));
  const modified = must(sim.spawnUnit(0, 'tank', 55, 50));
  const shared = must(original.weapon);
  const custom = { ...shared, range: shared.range + 2 };
  modified.weapon = custom;
  const frame = sim.captureKeyframe();
  custom.range = 0;
  assert.ok(sim.restoreKeyframe(frame));
  const fresh = must(sim.spawnUnit(0, 'tank', 56, 50));
  assert.equal(must(sim.unitById.get(original.id)).weapon, shared);
  assert.equal(fresh.weapon, shared);
  const privateWeapon = must(must(sim.unitById.get(modified.id)).weapon);
  assert.notEqual(privateWeapon, shared);
  assert.equal(privateWeapon.range, shared.range + 2);
});

test('worker memory and active effects survive saves, replay seeks and binary guest snapshots by value', () => {
  const host = game(),
    guest = game(true),
    save = game();
  const worker = must(host.spawnUnit(0, 'harvester', 50, 60));
  const tank = must(host.spawnUnit(0, 'tank', 55, 63));
  const plain = must(host.spawnUnit(0, 'droid', 55, 64));
  worker.cargo = 8;
  worker.unloadTimer = 1.25;
  worker.harvestAnchor = { tx: 9, tz: 11 };
  must(worker.harvester).badCrystalCooldown.set(42, 18.5);
  Object.assign(tank, {
    bountyMarkTeam: 0,
    bountyTimer: 2,
    thermalMarkTimer: 4,
    thermalMarkMult: 1.5,
    slagSlowTimer: 6,
    slagSlowMult: 0.625,
  });
  const frame = host.captureKeyframe();
  const snapshot = host.packNetSnapshot();
  const data = host.serializeState();
  worker.harvester?.badCrystalCooldown.clear();
  tank.slagSlowTimer = 0;
  assert.ok(save.restoreState(JSON.parse(JSON.stringify(data))));
  assert.ok(guest.applyNetSnapshot(must(decodeBinarySnapshot(must(encodeBinarySnapshot(snapshot)))), 0));
  assert.ok(host.restoreKeyframe(frame));
  for (const sim of [host, save, guest]) {
    const copy = must(sim.unitById.get(worker.id));
    assert.equal(copy.cargo, 8);
    assert.equal(copy.unloadTimer, 1.25);
    assert.deepEqual(copy.harvestAnchor, { tx: 9, tz: 11 });
    assert.equal(copy.harvester?.badCrystalCooldown.get(42), 18.5);
    const marked = must(sim.unitById.get(tank.id));
    assert.equal(marked.bountyMarkTeam, 0);
    assert.equal(marked.thermalMarkMult, 1.5);
    assert.equal(marked.slagSlowTimer, 6);
    assert.equal(marked.slagSlowMult, 0.625);
    const unmarked = must(sim.unitById.get(plain.id));
    assert.equal(unmarked.harvester, null);
    assert.equal(unmarked.airlift, null);
    assert.equal(unmarked.factionFx, null);
  }
});
