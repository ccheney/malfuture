import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { buildCpuModels, createModelLibrary, type CpuMesh } from '../src/assets/models.js';
import { packUnitMesh } from '../src/assets/units/meshPacking.js';
import { contactLift, MAX_SWING } from '../src/assets/units/footContact.js';
import { MeshBuilder, VERTEX_STRIDE } from '../src/engine/meshBuilder.js';
import { entityPassMethods } from '../src/engine/render/entityPass.js';
import { CAMERA_DEFAULTS, RTSCamera } from '../src/engine/camera.js';
import { Mat4, projectToScreen } from '../src/engine/math.js';
import { getUnitVisualScale, programsAndBuffersMethods } from '../src/engine/render/programsAndBuffers.js';
import {
  cargoFraction,
  cargoTint,
  composeUnitPart,
  feedVisible,
  isCollecting,
  sampleUnitPose,
} from '../src/engine/render/unitAnim.js';
import { getUnitSecondaryMotion } from '../src/engine/wave2Renderer.js';
import type {
  ModelPartLike,
  RenderEntityData,
  RendererContext,
  RenderableItem,
} from '../src/engine/render/programsAndBuffers.js';
import { FACTION_ORDER, RECOIL_KICK, SIM_DT, UNITS } from '../src/game/config.js';
import { InputController, type InputSimLike, type InputUnitLike } from '../src/game/input.js';
import { DROPSHIP_CAPACITY } from '../src/game/sim/airliftRules.js';
import { Simulation } from '../src/game/simulation.js';
import { decodeBinarySnapshot, encodeBinarySnapshot } from '../src/net/snapshotBinary.js';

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

test('logistics and fleet command have distinct unarmed hulls with an aligned reactor position', () => {
  for (const type of ['logistics', 'leviathan']) {
    const profiles = new Set<string>();
    for (const faction of FACTION_ORDER) {
      const model = catalog[faction][type];
      const label = faction + '.' + type;
      assert.ok(model?.bounds, label);
      assert.equal(model.radius, UNITS[type].radius, label);
      assert.ok(!model.parts.turret && !model.parts.barrel, label);
      assert.ok(Object.keys(model.parts).length > 1, label);
      profiles.add(JSON.stringify(model.bounds));
      if (type === 'leviathan') {
        const cover = model.parts.sealedCore;
        assert.ok(cover && !cover.parent, label);
        assert.ok(Math.abs(cover.pivot[1] * getUnitVisualScale(type) - 1.85) < 0.01, label);
        const part = { role: 'sealedCore', vao: {}, indexCount: cover.mesh.indices.length };
        for (const hasRelicId of [null, 0, 17]) {
          const hidden: boolean = entityPassMethods._shouldSkipPart.call(
            {} as RendererContext,
            part,
            { type, faction, hasRelicId },
            false
          );
          assert.equal(hidden, hasRelicId !== null, label);
        }
      }
    }
    assert.equal(profiles.size, FACTION_ORDER.length, type);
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

test('every articulated part moves relative to its parent over a drive, work and fire cycle', () => {
  const workStates: Record<string, string> = {
    harvester: 'HARVESTING',
    salvager: 'GATHER_SCRAP',
    engineer: 'ENGINEER_ACTION',
  };
  for (const faction of FACTION_ORDER) {
    for (const [type, model] of Object.entries(catalog[faction])) {
      const u = {
        type,
        faction,
        id: 9,
        state: 'IDLE',
        yaw: 0,
        turretYaw: 0,
        cargo: 0,
        passengerCount: 0,
        recoil: 0,
        vz: 0,
      };
      const view = {};
      const rest = new Map<string, Float32Array>();
      const moved = new Set<string>();
      for (let frame = 0; frame <= 30; frame++) {
        const t = frame * SIM_DT;
        if (frame === 1) u.state = 'MOVING';
        if (frame === 9) u.state = workStates[type] ?? 'IDLE';
        u.vz = u.state === 'MOVING' ? 3 : 0;
        if (frame >= 9 && UNITS[type].weapon) {
          u.recoil = frame === 9 ? RECOIL_KICK : 0;
          u.turretYaw = 0.7;
        }
        if (frame >= 9 && (type === 'harvester' || type === 'salvager')) u.cargo = frame - 8;
        if (frame >= 9 && type === 'dropship') u.passengerCount = 1;
        const pose = sampleUnitPose(view, u, t, 0, Math.min(t, 0.4) * 3, 1, u.vz, u.state.toLowerCase(), false);
        const sm = getUnitSecondaryMotion(u, t);
        for (const [role, part] of Object.entries(model.parts)) {
          if (role === 'body' || moved.has(role)) continue;
          // Hold the root fixed and omit ancestors so a moving parent cannot mask a frozen child.
          composeUnitPart(
            world,
            identity,
            local,
            { ...part, mesh: undefined, role, vao: null, indexCount: 1 },
            u,
            pose,
            sm
          );
          const before = rest.get(role);
          if (!before) rest.set(role, world.slice());
          else if (world.some((v, j) => Math.abs(v - before[j]) > 1e-5)) moved.add(role);
        }
      }
      for (const role of rest.keys()) assert.ok(moved.has(role), `${faction}.${type}.${role} never moved`);
    }
  }
});

test('aircraft are selectable on their actual hull centers at near, normal and far camera heights', () => {
  const w = 1920,
    h = 1080;
  for (const height of [CAMERA_DEFAULTS.minHeight, CAMERA_DEFAULTS.defaultHeight, CAMERA_DEFAULTS.maxHeight]) {
    const camera = new RTSCamera({ height, aspect: w / h, reducedMotion: true });
    const input = Object.assign(Object.create(InputController.prototype) as InputController, {
      camera,
      _getCanvasRect: () => ({ width: w, height: h }),
      _getLocalTeam: () => 0,
      screenToWorld: () => null,
    });
    for (const type of ['gunship', 'interceptor', 'dropship']) {
      const u = {
        type,
        x: camera.targetX,
        z: camera.targetZ,
        y: UNITS[type].hoverHeight!,
        team: 0,
        hp: 1,
      } as InputUnitLike;
      const sim = { units: [u] } as InputSimLike;
      const anchor = input._projectUnitToScreen(u, w, h)!;
      for (const faction of FACTION_ORDER) {
        const b = catalog[faction][type].bounds!;
        const center = (b.maxY + b.minY) * 0.5 * getUnitVisualScale(type);
        for (const bob of [-0.14, 0.14]) {
          const pixel = projectToScreen(u.x, u.y! + center + bob, u.z, camera.viewProj, w, h)!;
          assert.equal(input._pickUnitAtScreen(sim, pixel.x, pixel.y), u);
          assert.ok(Math.abs(anchor.y - pixel.y) < 22, faction + '.' + type);
        }
      }
    }
  }
});

test('aircraft lean into interpolated turns across the yaw seam and level on a replay seek or reduced motion', () => {
  const bank = (type: string) => {
    const u = Object.freeze({ type, flying: true, yaw: 0 });
    const view = {};
    const sample = (time: number, heading: number, reduced = false) =>
      sampleUnitPose(view, u, time, 0, 0, 1, 7, 'moving', reduced, heading).bank;
    assert.equal(sample(1, 3.1), 0);
    const right = sample(1.05, -3.08);
    assert.ok(right < 0);
    assert.equal(sample(0.5, 0), 0);
    assert.ok(sample(0.55, -0.1) > 0);
    assert.equal(sample(0.6, -0.2, true), 0);
    return -right;
  };
  const gunship = bank('gunship');
  assert.ok(bank('interceptor') > gunship && gunship > bank('dropship'));
});

test('all five carrier lights track cabin occupancy and disappear from empty and non-live poses', () => {
  const ctx = {} as RendererContext;
  for (const faction of FACTION_ORDER) {
    const light = catalog[faction].dropship.parts.payload;
    const part = { role: 'payload', pivot: light.pivot, vao: {}, indexCount: light.mesh.indices.length };
    for (let count = 0; count <= DROPSHIP_CAPACITY; count++) {
      const u = Object.freeze({ faction, type: 'dropship', flying: true, passengerCount: count });
      assert.equal(entityPassMethods._shouldSkipPart.call(ctx, part, u, false, null, false), true);
      assert.equal(entityPassMethods._shouldSkipPart.call(ctx, part, u, false), !count);
      if (!count) continue;
      const pose = sampleUnitPose(ctx, u, 0, 0, 0, 1, 0, 'idle', true);
      composeUnitPart(world, identity, local, part, u, pose, getUnitSecondaryMotion(u));
      assert.equal(world[0], Math.fround(count / DROPSHIP_CAPACITY));
      assert.equal(world[12], 0);
    }
  }
});

test('the four Foundry Mule lift fans tilt in their ducts and opposite neighbors counter-rotate', () => {
  const model = catalog.ironbloom.dropship;
  const u = { type: 'dropship', faction: 'ironbloom', flying: true };
  const pose = sampleUnitPose({}, u, 0.039, 0, 0, 1, 7, 'moving', false);
  const sm = getUnitSecondaryMotion(u);
  const parts = Object.entries(model.parts).map(([role, p]) => ({
    role,
    parent: p.parent,
    pivot: p.pivot,
    vao: {},
    indexCount: p.mesh.indices.length,
  }));
  for (let i = 0; i < 4; i++) {
    const fan = parts.find((p) => p.role === 'rotor' + i)!;
    assert.equal(fan.parent, 'lift' + i);
    composeUnitPart(world, identity, local, fan, u, pose, sm, parts);
    assert.ok(world[6] > 0.4, 'fan axis should tilt forward with its duct');
    assert.equal(Math.sign(world[8]), i === 0 || i === 3 ? 1 : -1);
  }
});

test('automatic fire opens the Cybertruck on the first shot and holds it between shots on host and guest', () => {
  const opts = { mapId: 'rustbasin', seed: 1337, enableAI: false, playerFaction: 'ironbloom', aiFaction: 'glassbone' };
  const host = new Simulation(opts);
  const guest = new Simulation({ ...opts, localTeam: 1, isNetClient: true });
  const scout = host.spawnUnit(0, 'scout', 60, 320);
  assert.ok(scout);
  const sync = () => {
    const wire = encodeBinarySnapshot(host.packNetSnapshot(host._netEventSeq));
    assert.ok(wire);
    const snap = decodeBinarySnapshot(wire);
    assert.ok(snap);
    guest.applyNetSnapshot(snap, host.time * 1000);
    const remote = guest.unitById.get(scout.id);
    assert.ok(remote);
    return remote;
  };
  const inspect = (view: Simulation, unit: typeof scout) => {
    const pose = sampleUnitPose(view, unit, host.time, unit.x, unit.z, 0.62, 0, unit.state.toLowerCase(), false);
    const sm = getUnitSecondaryMotion(unit, host.time);
    const part = (role: string) => {
      const mesh = catalog.ironbloom.scout.parts[role];
      composeUnitPart(
        world,
        identity,
        local,
        { ...mesh, mesh: undefined, role, vao: null, indexCount: 1 },
        unit,
        pose,
        sm
      );
      return world.slice();
    };
    return { cover: part('tonneau')[10], height: part('turret')[13], kick: sm.barrelRecoil };
  };
  const closed = inspect(host, scout);
  assert.equal(closed.cover, 1);
  assert.deepEqual(inspect(guest, sync()), closed);
  const enemy = host.spawnUnit(1, 'tank', 60, 326, Math.PI);
  assert.ok(enemy);
  let shots = 0;
  for (let tick = 0; tick < 18; tick++) {
    host.step(SIM_DT);
    const remote = sync();
    assert.equal(scout.state, 'IDLE');
    assert.equal(scout._engagedTargetId, enemy.id);
    const firing = scout.recoil === RECOIL_KICK;
    if (firing) shots++;
    for (const frame of [inspect(host, scout), inspect(guest, remote)]) {
      assert.ok(frame.cover < 0.1 && frame.height > closed.height + 0.4);
      if (firing) assert.ok(frame.kick > 0.3);
    }
    guest.stepNetClient(SIM_DT);
    if (firing) {
      const decayed = remote.recoil;
      assert.ok(decayed < 0 && decayed > scout.recoil);
      assert.equal(sync().recoil, decayed, 'duplicate snapshot must not replay the kick');
    }
  }
  assert.ok(shots >= 2);
  host.damageUnit(enemy, 1e6);
  for (let i = 0; i < 55; i++) {
    host.step(SIM_DT);
    guest.stepNetClient(SIM_DT);
  }
  assert.equal(inspect(host, scout).cover, 1);
  assert.equal(inspect(guest, sync()).cover, 1);
});

test('the scout distinguishes firing on the move from traversing, self-repair and target tracking', () => {
  const u: RenderEntityData = { type: 'scout', recoil: 0, selfRepairActive: true };
  const view = {};
  const pose = (time: number, state: string, reduced = false) =>
    sampleUnitPose(view, u, time, 0, time * 3, 1, 3, state, reduced).active;
  assert.equal(pose(0, 'idle'), 0);
  assert.equal(pose(0.1, 'attack_move'), 0);
  u._engagedTargetId = 3;
  assert.ok(pose(0.2, 'attack_move') > 0.5);
  u._engagedTargetId = null;
  assert.equal(pose(1, 'moving'), 0);
  u.recoil = RECOIL_KICK;
  assert.equal(pose(1.01, 'moving'), 1);
  u.recoil = 0;
  u.firingRevealTimer = 1.4;
  assert.equal(pose(1.3, 'moving'), 1);
  u.empTimer = 3;
  assert.equal(pose(2, 'attack_prop'), 0);
  u.empTimer = 0;
  u.firingRevealTimer = 0;
  assert.equal(pose(2.01, 'attack_prop', true), 1);
  assert.equal(pose(2.02, 'idle', true), 0);
});

test('vertex packing preserves the exact indexed attribute stream, including hard edges and mirrored parts', () => {
  const mb = new MeshBuilder(),
    wing = new MeshBuilder();
  wing.addBox(1, 1, 1, 1, 1, 1, { emissive: 0.5, factionMask: 1 });
  mb.merge(wing);
  mb.merge(wing); // A repeated panel survives the builder and exercises the whole-mesh weld.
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

test('a single slope runs from the roof crest through the windshield and hood to the front light bar', () => {
  const v = catalog.ironbloom.scout.parts.body.mesh.vertices;
  function elevation(z: number) {
    const levels: number[] = [];
    for (let j = 0; j < v.length; j += VERTEX_STRIDE) {
      if (Math.abs(v[j + 2] - z) < 1e-5) levels.push(v[j + 1]);
    }
    assert.ok(levels.length);
    return Math.max(...levels);
  }
  const ridge = elevation(0.13),
    cowl = elevation(0.788),
    nose = elevation(1.235);
  assert.ok(ridge > cowl && cowl > nose);
  assert.ok(Math.abs((ridge - cowl) / (0.788 - 0.13) - (cowl - nose) / (1.235 - 0.788)) < 1e-5);
});

test('the brake strip opens from the center when stopped and collapses inward at launch', () => {
  const b = { type: 'scout', id: 9 };
  const view = {};
  const sm = getUnitSecondaryMotion(b);
  let time = 0;
  function lights(speed: number, dt: number, reduced = false) {
    time += dt;
    const pose = sampleUnitPose(view, b, time, 0, 0, 1, speed, '', reduced);
    const bar = catalog.ironbloom.scout.parts.tailBar;
    composeUnitPart(
      world,
      identity,
      local,
      { role: 'tailBar', pivot: bar.pivot, vao: null, indexCount: 1 },
      b,
      pose,
      sm
    );
    assert.equal(world[12], 0);
    return { width: world[0], stop: pose.lights!.brake, bar: pose.lights!.bar };
  }
  assert.equal(lights(4, 0).bar, 0);
  for (const speed of [4, 3, 2, 1, 0.5, 0.25])
    assert.deepEqual(lights(speed, 0.07), { width: Math.fround(0.001), stop: 0, bar: 0 });
  const start = lights(0, 0.14);
  assert.ok(start.width > 0 && start.width < 0.5 && start.stop === 1);
  assert.ok(lights(0.04, 0.2).width > start.width);
  assert.deepEqual(lights(0, 0.25), { width: 1, stop: 1, bar: 1 });
  const closing = lights(2, 0.1);
  assert.ok(closing.width < 1 && closing.width > 0.5 && closing.stop === 0);
  assert.ok(lights(3, 0.16).width < closing.width);
  assert.equal(lights(4, 0.25).bar, 0);
  assert.equal(lights(0, 0.1, true).bar, 1);
  assert.equal(lights(3, 0.1, true).bar, 0);
});

test('a prepared joint agrees with raw rig traversal after its parent disappears or uses a different root', () => {
  function draw(normalized: boolean) {
    const ctx = {
      ...entityPassMethods,
      _modelMat: Mat4.create(),
      _localPartMat: Mat4.create(),
      _setupCrystalInstancing() {},
      _rebuildPropBatches() {},
      _setupAmbientBatches() {},
      _setupDebrisBatches() {},
    } as unknown as RendererContext;
    const joint = (role: string, parent?: string): ModelPartLike => ({
      role,
      parent,
      vao: {} as WebGLVertexArrayObject,
      indexCount: 3,
      pivot: [0.23, 0.8, -0.5],
    });
    const parts = [
      joint('torso'),
      joint('turret', 'torso'),
      joint('barrel', 'turret'),
      joint('radar', 'dish'),
      joint('dish'),
      joint('cargo'),
      joint('beacon', 'cargo'),
      joint('axle0', 'torso'),
      joint('crystal', 'missing'),
    ];
    if (normalized) {
      programsAndBuffersMethods.setModelLibrary.call(ctx, { units: { scout: { parts } } });
      assert.deepEqual(
        parts.map((p) => p._parentIndex),
        [-1, 0, -1, -1, -1, -1, 5, 0, -1]
      );
    }
    const item = {
      model: { parts },
      entity: { type: 'scout', id: 42, cargo: 12, turretYaw: 1, vx: 2, vz: 3 },
      isBuilding: false,
      wx: 10,
      wy: 1.5,
      wz: 8,
      yaw: 0.34,
      pitch: 0.07,
      roll: -0.25,
      sx: 0.62,
      sy: 0.7,
      sz: 0.68,
    } as RenderableItem;
    return [0, 1, 2].map((frame) => {
      item.entity.cargo = frame === 1 ? 0 : 12;
      item.model.independentSuspension = frame === 2;
      item._matsReady = false;
      entityPassMethods._ensurePartMats.call(ctx, item, frame / 60, null);
      return item._partMats!.map((m) => m?.slice() ?? null);
    });
  }
  const reference = draw(false);
  assert.equal(reference[1][5], null);
  assert.ok(reference[1][6]);
  assert.deepEqual(draw(true), reference);
});

test('the lifted scout keeps both axle centers fixed to the road throughout a turn and stop', () => {
  const { body, axle0, axle1 } = catalog.ironbloom.scout.parts;
  const parts = [body, axle0, axle1].map((p, i) => ({
    role: ['body', 'axle0', 'axle1'][i],
    wheelRadius: p.wheelRadius,
    pivot: p.pivot,
    vao: {} as WebGLVertexArrayObject,
    indexCount: 3,
  }));
  const ctx = {
    ...entityPassMethods,
    _modelMat: Mat4.create(),
    _localPartMat: Mat4.create(),
  } as unknown as RendererContext;
  const item = {
    isBuilding: false,
    model: { parts, independentSuspension: true },
    entity: { type: 'scout', id: 7, yaw: 0 },
    wx: 35,
    wy: 2.1,
    wz: 12,
    yaw: 0,
    sx: 0.62,
    sy: 0.62,
    sz: 0.62,
  } as RenderableItem;
  for (let n = 0; n < 80; n++) {
    const moving = n < 52;
    item._matsReady = false;
    item.entity.vz = moving ? 5 : 0;
    item.entity.prevVz = n === 52 ? 5 : item.entity.vz;
    item.entity.angularVel = moving ? 1.2 : 0;
    item.wz += item.entity.vz / 40;
    entityPassMethods._ensurePartMats.call(ctx, item, n / 40, null);
    for (let i = 1; i < 3; i++) {
      const m = item._partMats![i]!;
      assert.ok(Math.abs(m[13] - parts[i].wheelRadius! * item.sy - item.wy) < 1e-5);
    }
    const chassis = item._partMats![0]!;
    assert.ok(Math.abs(chassis[13] - (item.wy + item.sy * body.pivot[1])) < 0.001);
  }
});
