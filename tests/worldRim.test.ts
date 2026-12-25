import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { Camera } from '../src/engine/camera.js';
import { WORLD_SIZE } from '../src/engine/math.js';
import { buildHomeworld, buildIntactVesper, CITY_SPHERE } from '../src/engine/render/homeworld.js';
import { framePentad, pentadShot } from '../src/engine/render/pentadCamera.js';
import { liftedHomeworldOrigin, pentadLiftPose, setPentadLift } from '../src/engine/render/pentadLift.js';
import { buildWorldRim, drawWorldRim, initWorldRim } from '../src/engine/render/worldRim.js';
import type { RendererContext } from '../src/engine/render/programsAndBuffers.js';
import { terrainPassMethods } from '../src/engine/render/terrainPass.js';
import { VERTEX_STRIDE_FLOATS } from '../src/engine/gl.js';
import { BIOME } from '../src/game/map/constants.js';

test('Pentad holds on the ground, lifts off and restores the ordinary orbit before the Yard handover', () => {
  const renderer = {};
  const orbit: [number, number, number] = [925, -2116, 33];
  const radius = 833;
  const center = WORLD_SIZE / 2;
  setPentadLift(renderer, 0);
  const ground = pentadLiftPose(renderer, 48);
  assert.ok(ground);
  assert.equal(pentadLiftPose({}, 48), null);
  const [x, y, z] = liftedHomeworldOrigin(orbit, WORLD_SIZE, radius, ground);
  assert.equal(x, center);
  assert.equal(z, center);
  assert.ok(y + radius < -27 && y + radius > -50);

  const base = { x: 279, z: 318, height: 48, yaw: Math.PI / 4 };
  for (const aspect of [16 / 9, 4 / 3, 9 / 16]) {
    const camera = new Camera({ aspect });
    let distance = 0;
    for (let t = 3; t <= 12; t += 0.25) {
      const shot = pentadShot(t, aspect, base, false);
      framePentad(camera, shot);
      setPentadLift(renderer, shot.lift);
      const pose = pentadLiftPose(renderer, camera.eye[1]);
      assert.ok(pose);
      const [px, py, pz] = liftedHomeworldOrigin(orbit, WORLD_SIZE, radius, pose);
      const next = Math.hypot(px - camera.eye[0], py - camera.eye[1], pz - camera.eye[2]);
      assert.ok(next > distance, 'Vesper recedes continuously through the ascent');
      distance = next;
      if (t !== 12) continue;
      // Sample the sphere against the actual final framing. Vesper has its
      // own far plane in terrainCel.vert, so check projected X and Y only.
      const project = (x: number, y: number, z: number) => camera.worldToScreen(x, y, z, aspect, 1);
      const edges = [0, WORLD_SIZE];
      const right = Math.max(...edges.flatMap((x) => edges.map((z) => project(x, 0, z)!.x)));
      for (let i = -8; i <= 8; i++) {
        const band = radius * Math.sqrt(1 - (i / 8) ** 2);
        for (let angle = 0; angle < Math.PI * 2; angle += Math.PI / 12) {
          const p = project(px + band * Math.cos(angle), py + (radius * i) / 8, pz + band * Math.sin(angle));
          assert.ok(p && p.x > right && p.x < aspect && p.y > 0 && p.y < 1, 'full sphere clears the slab and frame');
        }
      }
    }
    framePentad(camera, pentadShot(20, aspect, base, false));
    assert.equal(pentadLiftPose(renderer, camera.eye[1]), null);
  }
  setPentadLift(renderer, null);
  assert.equal(pentadLiftPose(renderer, 577), null);
});

test('broken earth: rim shares all perimeter heights, and detached neighborhoods keep their own pivots', () => {
  const n = 64,
    seed = 91347;
  const terrain = Float32Array.from({ length: n * n * 4 * VERTEX_STRIDE_FLOATS }, (_, i) => Math.sin(i * 0.17));
  const biomes = new Uint8Array(n * n);
  biomes.fill(BIOME.WATER, n * n - n);
  const { mesh, heights, source, starts, ranges } = buildWorldRim({ seed, biomes }, n, terrain, [0.35, 0.32, 0.28]);
  assert.equal(heights.length, 4 * n);
  for (let k = 0; k < 4 * n; k++) {
    assert.equal(heights[k], terrain[source[k]]);
    const top = mesh.vertices.subarray(starts[k], starts[k] + 6 * VERTEX_STRIDE_FLOATS);
    let found = false;
    for (let i = 0; i < top.length; i += VERTEX_STRIDE_FLOATS) {
      if (top[i + 1] === heights[k]) found = true;
    }
    assert.ok(found, 'terrain joins the upper face at ' + k);
  }
  assert.ok(mesh.vertices.every(Number.isFinite));
  assert.ok(mesh.indices.every((i) => i < mesh.vertexCount));
  let detached = 0;
  for (let j = 0; j < ranges.length; j++) {
    const { altitude, first, end } = ranges[j];
    assert.equal(first, j ? ranges[j - 1].end : 0);
    assert.equal((end - first) % 3, 0);
    if (altitude === undefined) continue;
    detached++;
    for (let i = first; i < end; i += 3) {
      const k = mesh.indices[i] * VERTEX_STRIDE_FLOATS;
      const x = mesh.vertices[k + 12],
        z = mesh.vertices[k + 13];
      assert.equal(mesh.vertices[k + 11], -5);
      assert.ok(x < 0 || x > n * 2 || z < 0 || z > n * 2);
      for (let t = 1; t <= 2; t++) {
        const next = mesh.indices[i + t] * VERTEX_STRIDE_FLOATS;
        assert.equal(mesh.vertices[next + 12], x);
        assert.equal(mesh.vertices[next + 13], z);
        assert.equal(mesh.vertices[next + 7], mesh.vertices[k + 7]);
      }
    }
  }
  assert.equal(ranges.at(-1)?.end, mesh.indices.length);
  assert.ok(detached >= 8);
});

test('the planet splits along deep branching faults and leaves the interior clear of intact city blocks', () => {
  const width = 384;
  const { vertices, indices, vertexCount, firstParticle } = buildHomeworld(width);
  const stride = VERTEX_STRIDE_FLOATS;
  assert.ok(vertices.every(Number.isFinite));
  assert.ok(indices.every((i) => i < vertexCount));
  let branches = 0;
  let deep = false;
  for (let step = 0; step < 512; step++) {
    const k = step * stride;
    const reach = Math.hypot(vertices[k], vertices[k + 2]);
    assert.equal(vertices[k + 11], -7);
    assert.ok(Math.abs(Math.hypot(reach, vertices[k + 1]) - 833) < 0.01);
    if (reach > 490 && !deep) {
      branches++;
      deep = true;
    }
    if (reach < 330) deep = false;
  }
  assert.ok(branches >= 3);
  assert.ok(firstParticle > 0 && firstParticle < indices.length && firstParticle % 3 === 0);
  const slabs = new Set<number>();
  let bottom = Infinity,
    lit = 0,
    dark = 0;
  for (let k = 0; k < vertices.length; k += stride) {
    const kind = vertices[k + 11];
    // The last index span may be submitted by itself. The moving city
    // slabs need clearance for the full (15,7,8) orbital drift.
    if (kind !== -10) {
      const reach = Math.hypot(vertices[k], vertices[k + 1], vertices[k + 2]);
      assert.ok(reach + (kind === -12 ? Math.hypot(15, 7, 8) : 0) < CITY_SPHERE);
    }
    if (kind === -12) slabs.add(vertices[k + 13]);
    if (kind === -8) bottom = Math.min(bottom, vertices[k + 1]);
    if (kind !== -11 || vertices[k + 1] < 0) continue;
    assert.ok(Math.hypot(vertices[k], vertices[k + 2]) > width / 4);
    if (vertices[k + 12] > 0.4) lit++;
    else dark++;
  }
  assert.ok(vertices[1] - bottom > 150);
  assert.ok(lit > 0 && dark > 0);
  assert.ok(slabs.size > 1);
  for (let k = 0; k < indices.length; k += 3) {
    const first = indices[k] * stride;
    const kind = vertices[first + 11];
    assert.equal(kind === -10, k >= firstParticle);
    if (kind !== -12 && kind !== -10) continue;
    for (let j = 1; j < 3; j++) {
      const vertex = indices[k + j] * stride;
      assert.equal(vertices[vertex + 11], kind);
      assert.equal(vertices[vertex + 13], vertices[first + 13]);
    }
  }
});

test('every vertex below the board carries the negative flag its program expects', () => {
  const biomes = new Uint8Array(64 * 64).fill(BIOME.WATER);
  const rim = buildWorldRim({ seed: 91347, biomes }, 64, null, [0.35, 0.32, 0.28]).mesh;
  for (const { vertices } of [rim, buildHomeworld(128), buildIntactVesper()]) {
    let highest = -Infinity;
    for (let i = 11; i < vertices.length; i += VERTEX_STRIDE_FLOATS) highest = Math.max(highest, vertices[i]);
    assert.ok(highest <= -1, `flag ${highest}`);
  }
});

function rimScene(viewProj: Float32Array) {
  const log: string[] = [];
  const gl = new Proxy({} as Record<string, unknown>, {
    get(target, key: string) {
      if (key in target) return target[key];
      if (/^[A-Z]/.test(key)) return key.length;
      if (key.startsWith('create')) return () => ({});
      if (key === 'useProgram') return (p: { name: string }) => log.push(p.name);
      if (key.startsWith('draw')) return () => log.push('draw');
      return () => undefined;
    },
  });
  const size = 8;
  const program = (name: string) => ({ name, _uniforms: {} });
  const ctx = {
    gl,
    programs: { terrainCel: program('ground'), worldRim: program('rim') },
    mapSize: size,
    terrainMesh: { vao: {}, indexCount: size * size * 6 },
    procTex: {},
    _stats: { drawCalls: 0, triangles: 0 },
    // The view stays inside the map, so the planet below it is hidden.
    _ambientCullBounds: { minX: 4, maxX: 9, minZ: 4, maxZ: 9 },
    _uboSyncedCam: { viewProj, eye: [8, 20, 8] },
    _bindCommonLightingUniforms() {},
    _applyTerrainPlacementUniforms() {},
  } as unknown as RendererContext;
  initWorldRim(ctx, { cornerHeights: new Float32Array((size + 1) ** 2) }, [0.35, 0.32, 0.28]);
  return { ctx, log };
}

test('the rim draws in the first frame even out of sight, so its pipeline is not built in the middle of a match', () => {
  // Everything on the map lies outside this view.
  const away = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 1e6, 0, 0, 1]);
  const { ctx, log } = rimScene(away);
  drawWorldRim(ctx);
  assert.ok(log.includes('draw'));
  log.length = 0;
  drawWorldRim(ctx);
  assert.equal(log.length, 0);
  // A restored context has new programs.
  ctx.programs = { ...ctx.programs, worldRim: { _uniforms: {} } } as unknown as RendererContext['programs'];
  drawWorldRim(ctx);
  assert.ok(log.includes('draw'));
});

test('the ground pass draws the rim with its own program and hands the ground program back', () => {
  const { ctx, log } = rimScene(new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]));
  terrainPassMethods._drawTerrainGBuffer.call(ctx, null, ctx._uboSyncedCam as never, 0, null);
  assert.deepEqual(log.slice(0, 3), ['ground', 'draw', 'rim']);
  assert.equal(log[3], 'draw');
  assert.equal(log.at(-1), 'ground');
});
