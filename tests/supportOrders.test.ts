import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { Simulation } from '../src/game/simulation.js';
import { SIM_DT } from '../src/game/config.js';
import { must } from './simBatchHelpers.js';
import { InputController, type InputSimLike } from '../src/game/input.js';
import { Mat4 } from '../src/engine/math.js';

function column() {
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false, seed: 88 });
  const spawn = (type: string) => must(sim.spawnUnit(0, type, 82, 82));
  const tank = spawn('tank'),
    rig = spawn('logistics'),
    flagship = spawn('leviathan');
  const ids = [tank.id, rig.id, flagship.id];
  return { sim, tank, rig, flagship, ids };
}

test('the airborne repair drone can be targeted at its projected height, never in fog or at its shadow', () => {
  const input = Object.assign(Object.create(InputController.prototype) as InputController, {
    camera: { viewProj: Mat4.identity(new Float32Array(16)) },
    pointerClientX: 500,
    pointerClientY: 250,
    _getCanvasRect: () => ({ width: 1000, height: 1000 }),
    _isWorldVisible: (): boolean => true,
  });
  const drone = { id: 17, team: 1, hp: 170, x: 0, y: 0.5, z: 0, ownerUnitId: 45 };
  const sim = { repairDrones: [drone] } as unknown as InputSimLike;
  const pick = () => input._pickHostileDrone(sim, (team) => team === 1);
  assert.equal(pick()?.id, 17);
  input.pointerClientY = 500;
  assert.equal(pick(), null);
  input.pointerClientY = 250;
  input._isWorldVisible = () => false;
  assert.equal(pick(), null);
});

test('support follows the armed line at separate depths, respects hold, stop and direct orders', () => {
  const { sim, tank, rig, flagship, ids } = column();
  sim.issueMove(ids, tank.x + 40, tank.z, { attackMove: true });
  for (const u of [rig, flagship]) assert.deepEqual(u.supportOrder?.escortIds, [tank.id]);
  assert.equal(rig.supportOrder?.x, -4);
  assert.equal(flagship.supportOrder?.x, -8);
  sim.setUnitStance([rig.id], 'hold');
  assert.equal(rig.state, 'IDLE');
  assert.equal(rig.supportOrder, undefined);
  sim.issueMove([rig.id], 40, 60);
  assert.equal(rig.state, 'MOVING');
  sim.issueStop(ids);
  assert.equal(flagship.supportOrder, undefined);
  sim.issueMove(ids, tank.x + 40, tank.z, { attackMove: true });
  sim.issueMove([flagship.id], 110, 90);
  assert.equal(flagship.supportOrder, undefined);
  sim.setUnitStance([rig.id], 'aggressive');
  sim.issueMove(ids, tank.x + 40, tank.z, { attackMove: true });
  tank.hp = 0;
  sim._updateCombatUnit(rig, SIM_DT);
  assert.equal(rig.state, 'IDLE');
  assert.equal(rig.supportOrder, undefined);
});

test('support orders persist through active and queued movement, snapshot and save', () => {
  const { sim, tank, rig, flagship, ids } = column();
  sim.issueMove(ids, tank.x + 40, tank.z, { attackMove: true });
  sim.issueMove(ids, tank.x, tank.z + 40, { attackMove: true, queue: true });
  const guest = column().sim;
  guest.applyNetSnapshot(sim.packNetSnapshot());
  const restored = column().sim;
  restored.restoreState(sim.serializeState());
  for (const copy of [guest, restored]) {
    const escort = must(copy.unitById.get(rig.id));
    assert.deepEqual(escort.supportOrder, rig.supportOrder);
    assert.deepEqual(escort.waypoints[0]?.supportOrder, rig.waypoints[0]?.supportOrder);
    assert.ok(escort.waypoints[0]?.supportOrder);
    assert.equal(copy.unitById.get(flagship.id)?.weapon, null);
    copy._advanceWaypointOrPatrol(escort);
    assert.ok(escort.supportOrder);
  }
});

test('rear vehicles take the new rear position on a queued reversal without running through the fight', () => {
  const { sim, tank, rig } = column();
  const ids = [tank.id, rig.id];
  sim.issueMove(ids, tank.x + 40, tank.z, { attackMove: true });
  sim.issueMove(ids, tank.x + 5, tank.z, { attackMove: true, queue: true });
  assert.ok(rig.supportOrder!.x < 0);
  sim._advanceWaypointOrPatrol(tank);
  sim._updateCombatUnit(rig, SIM_DT);
  assert.ok(rig.supportOrder!.x > 0);
  assert.equal(rig.waypoints.length, 0);
});

test('support vehicles cannot take a Salvage Relay alone or contest a hostile capture', () => {
  const { sim, rig, flagship } = column();
  const node = sim.salvageNodes[0];
  node.owner = -1;
  for (const u of [rig, flagship]) {
    u.x = node.x;
    u.z = node.z;
  }
  sim._rebuildUnitSpatialGrid();
  sim._updateSalvageAndAlloy(4);
  assert.equal(node.owner, -1);
  const rival = must(sim.spawnUnit(1, 'scout', node.x, node.z));
  rival.x = node.x;
  rival.z = node.z;
  sim._unitGridBuiltTick = -1;
  sim._updateSalvageAndAlloy(4);
  assert.equal(node.owner, 1);
});
