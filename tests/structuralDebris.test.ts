import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { buildCpuModels } from '../src/assets/models.js';
import { Simulation } from '../src/game/simulation.js';
import { FINISH, destructionStyle } from '../src/game/destructionStyle.js';
import { debrisLanding, stepStructuralDebris } from '../src/game/sim/structuralDebris.js';
import { reconstructFullNetSnapshot } from '../src/game/sim/netCommands.js';
import { encodeBinarySnapshot, decodeBinarySnapshot } from '../src/net/snapshotBinary.js';
import { partitionPart } from '../src/engine/render/fractureMesh.js';
import { prepareBreakups } from '../src/engine/render/structuralDebris.js';
import { Mat4 } from '../src/engine/math.js';
import type { RendererContext, RenderSimulationLike } from '../src/engine/render/programsAndBuffers.js';
import { placeNearSpawn } from './helpers.js';

function scene(guest = false) {
  return new Simulation({ mapId: 'rustbasin', seed: 1337, enableAI: false, isNetClient: guest });
}

test('Every faction building can separate without dropping, duplicating or scrambling its source triangles', () => {
  const models = buildCpuModels();
  let count = 0;
  for (const [faction, group] of Object.entries(models.buildingsByFaction)) {
    for (const [name, model] of Object.entries(group)) {
      for (const [role, part] of Object.entries(model.parts)) {
        const { vertices, indices } = part.mesh;
        const pieces = partitionPart({ vao: null, vertices, indices, indexCount: indices.length, role });
        if (role === 'body') assert.ok(pieces.length >= 2, faction + ' ' + name);
        const remaining = new Map<string, number>();
        for (let i = 0; i < indices.length; i += 3) {
          const key = indices.subarray(i, i + 3).join(',');
          remaining.set(key, (remaining.get(key) ?? 0) + 1);
        }
        for (const piece of pieces) {
          assert.ok(piece.triangles.length > 0 && piece.triangles.length % 3 === 0);
          for (let i = 0; i < piece.triangles.length; i += 3) {
            // Use oriented triples because welded indices can repeat across faces.
            const key = piece.triangles.slice(i, i + 3).join(',');
            const n = remaining.get(key) ?? 0;
            assert.ok(n > 0, 'missing, reversed or duplicated triangle ' + key);
            if (n === 1) remaining.delete(key);
            else remaining.set(key, n - 1);
          }
        }
        assert.equal(remaining.size, 0);
        assert.equal(
          pieces.reduce((n, p) => n + p.triangles.length, 0),
          indices.length
        );
      }
      count++;
    }
  }
  assert.equal(count, 140);
});

test('Burning sections land on separate ticks and damage nearby ground units exactly once', () => {
  const sim = scene();
  const yard = sim.buildings[0];
  sim.damageBuilding(yard, 1e6, null, { projectile: 'shell' });
  sim._cleanupDead();
  const b = sim.structuralBreakups.find((b) => b.id === yard.id && !b.prop)!;
  assert.equal(b.impacts, 3);
  const hit = debrisLanding(b, 0);
  const ground = sim.spawnUnit(0, 'tank', hit.x, hit.z)!;
  const air = sim.spawnUnit(0, 'gunship', hit.x, hit.z)!;
  const safe = sim.spawnUnit(0, 'tank', hit.x + 18, hit.z)!;
  sim._rebuildUnitSpatialGrid();
  const hp = ground.hp;
  sim.time = hit.at - 0.01;
  stepStructuralDebris(sim);
  assert.equal(ground.hp, hp);
  sim.time = hit.at;
  stepStructuralDebris(sim);
  assert.ok(ground.hp < hp);
  assert.equal(air.hp, air.maxHp);
  assert.equal(safe.hp, safe.maxHp);
  const after = ground.hp;
  stepStructuralDebris(sim);
  assert.equal(ground.hp, after);
  assert.equal(b.nextImpact, 1);
  assert.ok(sim.effects.some((f) => f.type === 'explosion' && f.x === hit.x && f.z === hit.z));
  sim.time = 3;
  stepStructuralDebris(sim);
  assert.equal(b.nextImpact, 3);
  assert.ok(!sim.structuralBreakups.includes(b));
});

test('Pending impacts survive saves and full and delta snapshots without guest-side damage', () => {
  const host = scene();
  const base = host.packNetSnapshot(0);
  const yard = host.buildings[0];
  host.damageBuilding(yard, 1e6, { team: 1 }, { projectile: 'prism' });
  host._cleanupDead();
  host.time = 1;
  stepStructuralDebris(host);
  const diff = host.packNetSnapshot(0, base);
  const net = reconstructFullNetSnapshot(base, decodeBinarySnapshot(encodeBinarySnapshot(diff)!)!);
  assert.ok(net);
  const peer = scene(true);
  peer.applyNetSnapshot(net, 100);
  const entry = peer.structuralBreakups.find((b) => b.id === yard.id)!;
  assert.equal(entry.finish, FINISH.prism);
  assert.equal(entry.nextImpact, 1);
  peer.time = 2;
  stepStructuralDebris(peer);
  assert.equal(entry.nextImpact, 1);
  const restored = scene();
  assert.ok(restored.restoreState(host.serializeState()));
  const pending = restored.structuralBreakups.find((b) => b.id === yard.id)!;
  assert.deepEqual(debrisLanding(pending, 1), debrisLanding(entry, 1));
  assert.equal(pending.nextImpact, 1);
  restored.time = 1.25;
  stepStructuralDebris(restored);
  assert.equal(pending.nextImpact, 2);
  assert.equal(host.structuralBreakups[0].nextImpact, 1);
  assert.equal(restored.effects.filter((f) => f.type === 'explosion' && f.blastProfile === 'debris_puff').length, 1);
});

test('The actual killing hit takes precedence over attacker loadout for armor, structures and scenery', () => {
  const sim = scene();
  const shooter = sim.spawnUnit(0, 'tank', 70, 100)!;
  const target = sim.spawnUnit(1, 'tank', 80, 100)!;
  const radar = placeNearSpawn(sim, 0, 'radar', { free: true, instant: true })!;
  const prop = sim.destructibleProps.find((p) => p.type === 'megaTower')!;
  sim.damageUnit(target, 1e6, shooter, { projectile: 'prism' });
  sim.damageBuilding(radar, 1e6, shooter, { projectile: 'rail' });
  sim.damageProp(prop, 1e6, shooter, 'chem');
  assert.equal(sim.structuralBreakups.find((b) => b.id === target.id && b.unit)?.finish, FINISH.prism);
  assert.equal(sim.structuralBreakups.find((b) => b.id === radar.id && !b.prop)?.finish, FINISH.rail);
  assert.equal(sim.structuralBreakups.find((b) => b.id === prop.propId && b.prop)?.finish, FINISH.corrosive);
  assert.equal(sim.effects.find((f) => f.destruction === 'armor')?.finish, FINISH.prism);
  assert.equal(destructionStyle('flame'), FINISH.thermal);
  assert.equal(destructionStyle('emp_pulse'), FINISH.emp);
  assert.equal(destructionStyle('artillery'), FINISH.explosive);
  assert.equal(destructionStyle('swarm'), FINISH.swarm);
});

test('Fragment poses match the intact mesh, respect fog, and reach the scheduled impact positions', () => {
  const sim = scene();
  const b = sim.buildings[0];
  sim.damageBuilding(b, 1e6);
  const event = sim.structuralBreakups[0];
  const mesh = buildCpuModels().buildings.yard.parts.body.mesh;
  const source = { nativeScale: true, parts: [{ ...mesh, role: 'body', indexCount: mesh.indices.length }] };
  const ctx = {
    _isWorldVisible: () => true,
    _getBuildingModel: () => source,
    _getEntityTeamColors: () => ({}),
    sampleTerrainHeight: () => 0,
    _shouldSkipPart: () => false,
    _computePartMatrix: (out: Float32Array, base: Float32Array) => out.set(base),
  } as unknown as RendererContext;
  const draw = () => prepareBreakups(ctx, sim as unknown as RenderSimulationLike, [], sim.time, 0, null, false)!;
  const active = draw().get(b.id)!;
  assert.ok(active.parts.length >= 3);
  const intact = Mat4.fromTRS(Mat4.create(), b.x, b.y, b.z, 0, 0, 0, 1, 1, 1);
  for (const p of active.parts) {
    assert.ok(p.matrix.every((v, i) => Math.abs(v - intact[i]) < 0.0001));
  }
  for (let i = 0; i < 3; i++) {
    const hit = debrisLanding(event, i);
    sim.time = hit.at;
    const part = draw()
      .get(b.id)!
      .parts.find((p) => p.burn && p.landing === hit.at)!;
    assert.ok(Math.hypot(part.cx - hit.x, part.cy, part.cz - hit.z) < 0.0001);
  }
  ctx._isWorldVisible = () => false;
  assert.equal(draw().size, 0);
});
