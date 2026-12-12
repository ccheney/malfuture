import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { buildCpuModels, createModelLibrary, type CpuMesh } from '../src/assets/models.js';
import { packUnitMesh } from '../src/assets/units/meshPacking.js';
import { contactLift, MAX_SWING } from '../src/assets/units/footContact.js';
import { MeshBuilder, VERTEX_STRIDE } from '../src/engine/meshBuilder.js';
import { Mat4 } from '../src/engine/math.js';
import {
  cargoFraction,
  cargoTint,
  composeUnitPart,
  feedVisible,
  isCollecting,
  sampleUnitPose,
} from '../src/engine/render/unitAnim.js';
import { getUnitSecondaryMotion } from '../src/engine/wave2Renderer.js';
import type { ModelPartLike, RenderEntityData } from '../src/engine/render/programsAndBuffers.js';
import { FACTION_ORDER, UNITS } from '../src/game/config.js';

const catalog = buildCpuModels().unitsByFaction;
const identity = Mat4.create();
const local = Mat4.create();
const world = Mat4.create();

test('every mobile model has a complete, acyclic local rig, team paint, and indexed triangles', () => {
  for (const faction of FACTION_ORDER) {
    const group = catalog[faction];
    assert.deepEqual(Object.keys(group).sort(), Object.keys(UNITS).sort());
    for (const [type, model] of Object.entries(group)) {
      const label = faction + '.' + type;
      assert.equal(model.id, type, label);
      assert.ok(model.bounds && model.bounds.maxY > 0 && model.parts.body, label);
      let painted = false;
      const u = Object.freeze({
        id: 31,
        team: 0,
        type,
        faction,
        yaw: 0.3,
        turretYaw: 1,
        cargo: 12,
        state: type === 'salvager' ? 'GATHER_SCRAP' : 'HARVESTING',
      });
      const pose = sampleUnitPose({}, u, 3.2, 0, 0, 1, 2, 'moving', false);
      const secondary = getUnitSecondaryMotion(u, 3.2);
      const parts: ModelPartLike[] = Object.entries(model.parts).map(([role, p]) => ({
        ...p,
        mesh: undefined,
        role,
        vao: null,
        indexCount: p.mesh.indices.length,
      }));
      for (const p of parts) {
        const role = p.role!;
        const seen = new Set([role]);
        let parent = p.parent;
        while (parent) {
          assert.ok(model.parts[parent] && !seen.has(parent), label + ' ' + role);
          seen.add(parent);
          parent = model.parts[parent].parent;
        }
        composeUnitPart(world, identity, local, p, u, pose, secondary, parts);
        assert.ok(world.every(Number.isFinite), label + ' ' + role);
        const mesh = model.parts[role].mesh;
        assert.ok(mesh.indices.length > 0 && mesh.indices.every((x) => x < mesh.vertexCount), label);
        assert.equal(mesh.vertices.length, mesh.vertexCount * VERTEX_STRIDE);
        for (let j = 13; j < mesh.vertices.length; j += VERTEX_STRIDE) if (mesh.vertices[j] > 0) painted = true;
        if (p.footContact) {
          for (let i = -9; i <= 9; i++) {
            const angle = (MAX_SWING * i) / 9;
            let lowest = Infinity;
            for (let j = 0; j < mesh.vertices.length; j += VERTEX_STRIDE) {
              lowest = Math.min(
                lowest,
                mesh.vertices[j + 1] * Math.cos(angle) - mesh.vertices[j + 2] * Math.sin(angle)
              );
            }
            const neutral: number = p.footContact[(p.footContact.length - 1) / 2];
            assert.ok(Math.abs(lowest + contactLift(p.footContact, angle) - neutral) < 0.009, label + ' ' + role);
          }
        }
      }
      assert.ok(painted, label);
    }
  }
});

test('each gathering rig carries a load from the working edge to the crusher, then sends two streams through the bin lip', () => {
  for (const f of FACTION_ORDER)
    for (const type of ['harvester', 'salvager']) {
      const m = catalog[f][type],
        [edge, throat, hopper] = m.feedPath!;
      const u: RenderEntityData = {
        type,
        state: type === 'salvager' ? 'GATHER_SCRAP' : 'HARVESTING',
        cargo: 12,
        cargoCapacity: 24,
        cargoCap: 24,
      };
      const pose = sampleUnitPose({}, u, 0, 0, 0, 1, 0, '', false);
      const sm = getUnitSecondaryMotion(u);
      assert.ok(isCollecting(u));
      for (const [role, cycle, point] of [
        ['feedStone', 0.07, edge],
        ['feedStone', 0.49, throat],
        ['feedChipL', 0.911, hopper],
        ['feedChipR', 0.965, hopper],
      ] as const) {
        const p = m.parts[role];
        assert.ok(p.feedPath);
        pose.cycle = cycle;
        assert.equal(feedVisible(role, pose), true);
        composeUnitPart(
          world,
          identity,
          local,
          { role, pivot: p.pivot, feedPath: p.feedPath, vao: null, indexCount: 1 },
          u,
          pose,
          sm
        );
        const d = Math.hypot(world[12] - point[0], world[13] - point[1], world[14] - point[2]);
        assert.ok(d < (role === 'feedStone' ? 0.02 : 0.3), f + ' ' + role);
      }
      assert.equal(cargoFraction(u), 0.5);
      assert.equal(isCollecting({ ...u, cargo: 24 }), false);
      assert.equal(isCollecting({ ...u, empTimer: 1 }), false);
      assert.equal(isCollecting({ ...u, state: 'MOVING' }), false);
      assert.equal(feedVisible('feedStone', { ...pose, cycle: 0.1, reduced: true }), false);
    }
  assert.notDeepEqual(cargoTint({ cargoVariant: 1 }), cargoTint({ cargoVariant: 2 }));
  assert.notDeepEqual(cargoTint({ cargoVariant: 2 }), cargoTint({ cargoVariant: 3 }));
});

test('scout axle follows distance and the cover clears the bed before the turret rises', () => {
  const u = { type: 'scout', id: 5, team: 0, yaw: 0, turretYaw: 0 };
  const view = {};
  const pose = sampleUnitPose(view, u, 1, 0, 0, 0.62, 3, 'moving', false);
  const sm = getUnitSecondaryMotion(u);
  const posePart = (role: string) => {
    const p = catalog.ironbloom.scout.parts[role];
    composeUnitPart(world, identity, local, { ...p, mesh: undefined, role, vao: null, indexCount: 1 }, u, pose, sm);
    return Array.from(world);
  };
  const closed = posePart('turret')[13];
  const radius = catalog.ironbloom.scout.parts.axle0.wheelRadius!;
  sampleUnitPose(view, u, 1.05, 0, (0.62 * radius * Math.PI) / 2, 0.62, 3, 'moving', false);
  assert.ok(Math.abs(posePart('axle0')[6] - 1) < 1e-5);
  sampleUnitPose(view, u, 1.08, 0, (0.62 * radius * Math.PI) / 2, 0.62, 0, 'attacking', false);
  assert.ok(posePart('tonneau')[10] < 0.5);
  assert.equal(posePart('turret')[13], closed);
  sampleUnitPose(view, u, 1.38, 0, (0.62 * radius * Math.PI) / 2, 0.62, 0, 'attacking', false);
  assert.ok(posePart('turret')[13] > closed + 0.33);
  assert.ok(posePart('tonneau')[10] < 0.1);
});

test('vertex packing preserves the exact indexed attribute stream, including hard edges and mirrored parts', () => {
  const mb = new MeshBuilder(),
    wing = new MeshBuilder();
  wing.addBox(1, 1, 1, 1, 1, 1, { emissive: 0.5, factionMask: 1 });
  mb.merge(wing);
  mb.merge(wing, 0, 0, 0, 0, 0, 0, -1, 1, 1);
  const mesh = mb.build(),
    source = mesh.vertices.slice(),
    order = mesh.indices.slice();
  packUnitMesh(mesh);
  assert.ok(mesh.vertices.length < source.length);
  for (let i = 0; i < order.length; i++) {
    for (let j = 0; j < VERTEX_STRIDE; j++) {
      assert.equal(mesh.vertices[mesh.indices[i] * VERTEX_STRIDE + j], source[order[i] * VERTEX_STRIDE + j]);
    }
  }
});

test('Ironbloom scout has a raised steel body, exposed twin axles and no mirror overhang', () => {
  const { body, axle0, axle1 } = catalog.ironbloom.scout.parts;
  assert.ok(body.pivot[1] > 0.1);
  for (const wheel of [axle0, axle1]) {
    assert.ok(wheel.wheelRadius && wheel.wheelRadius > 0.2);
    assert.equal(wheel.wheelRadius, wheel.pivot[1]);
    const edge = wheel.mesh.vertices;
    let bottom = Infinity;
    for (let i = 1; i < edge.length; i += VERTEX_STRIDE) bottom = Math.min(bottom, edge[i] + wheel.pivot[1]);
    assert.ok(Math.abs(bottom) < 0.001);
  }
  const v = body.mesh.vertices;
  let steel = 0,
    glass = 0;
  for (let i = 0; i < v.length; i += VERTEX_STRIDE) {
    assert.ok(Math.abs(v[i]) <= 0.46);
    if (v[i + 13] === -1) steel++;
    if (v[i + 13] === -2) glass++;
  }
  assert.ok(steel > 0 && glass > 0);
});

test('identical axle meshes share a GPU upload while their poses and distinct surfaces stay independent', () => {
  let next = 0;
  const scene = createModelLibrary<{ handle: number }, null>(null, (_mesh: CpuMesh) => ({ handle: ++next }));
  const rig = scene.unitsByFaction.ironbloom.scout.parts;
  assert.equal(rig.axle0.mesh, rig.axle1.mesh);
  assert.notEqual(rig.axle0, rig.axle1);
  assert.notDeepEqual(rig.axle0.pivot, rig.axle1.pivot);
  assert.notEqual(rig.axle0.mesh, rig.tonneau.mesh);
  const cargo = scene.unitsByFaction;
  assert.equal(cargo.chitin.harvester.parts.feedStone.mesh, cargo.rustborn.harvester.parts.feedStone.mesh);
  assert.notDeepEqual(
    cargo.chitin.harvester.parts.feedStone.feedPath,
    cargo.rustborn.harvester.parts.feedStone.feedPath
  );
});
