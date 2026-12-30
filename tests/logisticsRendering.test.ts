import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { buildCpuModels } from '../src/assets/models.js';
import { prepareHeavyFlight, drawHeavyLinks } from '../src/engine/render/heavyFlight.js';
import { drawCommandFields } from '../src/engine/render/commandFields.js';
import { LEVIATHAN_AURA_RADIUS } from '../src/game/strategySystem.js';
import { setImpactFrameReducedMotion } from '../src/engine/render/postProcess.js';
import type { CameraLike, RendererContext, RenderSimulationLike } from '../src/engine/render/programsAndBuffers.js';

const factions = ['ironbloom', 'glassbone', 'chitin', 'aurelia', 'rustborn'];
const camera = { view: new Float32Array([1, 0, 0, 0, 0, 0.8, 0.6, 0, 0, -0.6, 0.8, 0, 0, 0, 0, 1]) } as CameraLike;
const bounds = { minX: 0, maxX: 200, minZ: 0, maxZ: 200 };
function view(visible = (x: number, z: number) => x >= 0 && z >= 0) {
  const calls: { tag: string; args: unknown[] }[] = [];
  const push =
    (tag: string) =>
    (...args: unknown[]) =>
      calls.push({ tag, args });
  const ctx = {
    sampleTerrainHeight: () => 0,
    _isFriendlyTeam: () => false,
    _isWorldVisible: (_: unknown, x: number, z: number) => visible(x, z),
    _pushTaperedBeam: push('link'),
    _pushBillboardQuad: push('light'),
    _pushGroundLine: push('ground'),
    _pushFxQuadRaw: push('quad'),
  } as unknown as RendererContext;
  return { ctx, calls };
}
function scene(faction: string) {
  return {
    time: 1,
    localTeam: 0,
    teams: [{ faction }, { faction }],
    units: [
      { type: 'logistics', id: 2, hp: 100, team: 1, x: 44, z: 45 },
      { type: 'tank', id: 3, hp: 100, team: 1, x: 47, z: 45 },
    ],
    repairDrones: [
      {
        id: 7,
        team: 1,
        hp: 180,
        x: 44,
        y: 3,
        z: 45,
        prevX: 43,
        prevZ: 45,
        prevY: 2.8,
        ownerUnitId: 2,
        slotIndex: 0,
        beamActive: true,
        beamX: 47,
        beamY: 0.72,
        beamZ: 45,
        targetId: 3,
        targetKind: 'unit',
        phase: 'repairing',
      },
    ],
  };
}
test('heavy drones use five different articulated airborne hulls and repair patterns, never the swarm meshes', () => {
  const { ambient } = buildCpuModels();
  const hulls = new Set<string>(),
    links = new Set<string>();
  for (const faction of factions) {
    const sim = scene(faction),
      before = structuredClone(sim),
      { ctx, calls } = view();
    const d = prepareHeavyFlight(ctx, sim, 1, bounds)!.pool[0];
    assert.ok(d.y > 2.65 && d.y < 3.35);
    assert.ok(!d.type.startsWith('swarm'));
    const parts = Object.values(ambient[d.type].parts);
    assert.ok(parts.length >= 2);
    assert.ok(parts.every((p) => p.mesh.vertices.every(Number.isFinite) && p.mesh.triangleCount > 0));
    hulls.add(d.type);
    drawHeavyLinks(ctx, sim, camera);
    assert.ok(calls.some((c) => c.tag === 'link' && Number(c.args[1]) > 2));
    links.add(JSON.stringify(calls.filter((c) => c.tag === 'link').map((c) => c.args.slice(0, 8))));
    assert.deepEqual(sim, before);
  }
  assert.equal(hulls.size, 5);
  assert.equal(links.size, 5);
});
test('a visible rig loss cuts beams immediately then drops its last visible drone to a ground impact', () => {
  const sim = scene('glassbone'),
    { ctx, calls } = view();
  prepareHeavyFlight(ctx, sim, 1, bounds);
  sim.repairDrones = [];
  sim.units.shift();
  sim.time += 0.05;
  const frame = prepareHeavyFlight(ctx, sim, 1, bounds)!;
  assert.equal(frame.count, 1);
  drawHeavyLinks(ctx, sim, camera);
  assert.equal(calls.filter((c) => c.tag === 'link').length, 0);
  sim.time += 0.25;
  prepareHeavyFlight(ctx, sim, 1, bounds);
  assert.ok(frame.pool[0].y < 2.85 && frame.pool[0].y > 0);
  sim.time += 0.295;
  prepareHeavyFlight(ctx, sim, 1, bounds);
  calls.length = 0;
  drawHeavyLinks(ctx, sim, camera);
  assert.ok(calls.some((c) => c.tag === 'light' && Number(c.args[1]) < 1));
  sim.time = 0;
  assert.equal(prepareHeavyFlight(ctx, sim, 1, bounds)?.count ?? 0, 0);
});
test('heavy drone links cannot point into fog or expose a concealed patient', () => {
  const sim = scene('chitin');
  for (const hidden of ['drone', 'patient', 'cloak']) {
    const { ctx, calls } = view((x) => hidden === 'cloak' || x < (hidden === 'patient' ? 46 : 43));
    Object.assign(sim.units[1], { stealthed: hidden === 'cloak' });
    const frame = prepareHeavyFlight(ctx, sim, 1, bounds);
    assert.equal(frame?.count ?? 0, hidden === 'drone' ? 0 : 1);
    drawHeavyLinks(ctx, sim, camera);
    assert.equal(calls.filter((c) => c.tag === 'link').length, 0);
  }
});
test('fleet command edges use the live radius and respect fog, EMP and reduced motion', () => {
  for (const faction of factions) {
    const sim: RenderSimulationLike = {
      time: 1,
      units: [{ id: 1, type: 'leviathan', team: 1, x: 56, z: 50, hp: 4000 }],
      teams: [{}, { faction }],
    };
    const { ctx, calls } = view((x) => x > 40);
    setImpactFrameReducedMotion(ctx, true);
    const draw = () => drawCommandFields(ctx, sim, { selectedIds: new Set([1]) }, 1, bounds);
    draw();
    const ring = calls.filter((c) => c.tag === 'ground');
    assert.ok(ring.length > 30);
    assert.ok(ring.every((c) => Number(c.args[0]) > 40 && Number(c.args[3]) > 40));
    const distance = (args: unknown[]) => Math.hypot(Number(args[0]) - 56, Number(args[2]) - 50);
    assert.ok(ring.some((c) => Math.abs(distance(c.args) - LEVIATHAN_AURA_RADIUS) < 1e-5));
    const before = JSON.stringify(calls);
    calls.length = 0;
    sim.time = 1.1;
    draw();
    assert.equal(JSON.stringify(calls), before);
    calls.length = 0;
    sim.units![0].empTimer = 0.1;
    draw();
    assert.ok(calls.filter((c) => c.tag === 'ground').length < ring.length);
    calls.length = 0;
    sim.units![0].x = 30;
    draw();
    assert.equal(calls.length, 0);
  }
});

test('beam endpoints follow the moving hull, disappear at an occluded midpoint and never outlive their target', () => {
  const sim = scene('rustborn');
  let fog = false;
  const { ctx } = view((x) => !fog || Math.abs(x - 45) > 0.24);
  Object.assign(sim.units[1], { prevX: 46, prevZ: 44 });
  const d = prepareHeavyFlight(ctx, sim, 0.5, bounds)!.pool[0];
  assert.equal(d.beamX, 46.5);
  assert.equal(d.beamZ, 44.5);
  fog = true;
  prepareHeavyFlight(ctx, sim, 1, bounds);
  assert.equal(d.active, false);
  fog = false;
  sim.units[1].hp = 0;
  prepareHeavyFlight(ctx, sim, 1, bounds);
  assert.equal(d.active, false);
  sim.repairDrones.length = 0;
  assert.equal(prepareHeavyFlight(ctx, sim, 1, bounds)?.count, 0, 'a redocked drone must not crash');
});

test('heavy drones keep the same pitch and repair height across tick boundaries', () => {
  const sim = scene('rustborn');
  const { ctx } = view();
  const d = sim.repairDrones[0];
  const pose = (alpha: number) => ({ ...prepareHeavyFlight(ctx, sim, alpha, bounds)!.pool[0] });
  const last = pose(1);
  sim.time += 0.05;
  d.beamY += 1;
  d.prevX = d.x;
  const before = structuredClone(sim);
  assert.equal(pose(0).beamY, last.beamY);
  assert.equal(pose(0.5).beamY, 1.22);
  assert.deepEqual(sim, before);
  const end = pose(1);
  sim.time += 0.05;
  d.beamActive = false;
  assert.equal(pose(0).pitch, end.pitch);
  assert.ok(pose(0.5).pitch < end.pitch);
});

test('command fields have five distinct rims, non-stacking marks and no leaked coverage from a hidden source', () => {
  const styles = new Set<string>();
  for (const faction of factions) {
    const sim: RenderSimulationLike = {
      localTeam: 0,
      time: 1,
      teams: [{ faction }, { faction }],
      units: [
        { id: 8, type: 'leviathan', team: 1, hp: 60, x: 50, z: 50 },
        { id: 9, type: 'leviathan', team: 1, hp: 60, x: 51, z: 50 },
        { id: 10, type: 'tank', team: 1, hp: 44, x: 50, z: 50 + LEVIATHAN_AURA_RADIUS },
        { id: 11, type: 'tank', team: 1, hp: 44, x: 50, z: 50 + LEVIATHAN_AURA_RADIUS + 0.01 },
        { id: 12, type: 'tank', team: 0, hp: 44, x: 50, z: 50 },
      ],
    };
    const { ctx, calls } = view();
    const draw = () => drawCommandFields(ctx, sim, { selectedIds: new Set([8, 9]) }, 1, bounds);
    draw();
    assert.equal(calls.filter((c) => c.tag === 'quad').length, 1);
    styles.add(JSON.stringify(calls.filter((c) => c.tag === 'ground').map((c) => c.args.slice(0, 7))));
    calls.length = 0;
    sim.units![2].z = 58;
    draw();
    assert.equal(calls.filter((c) => c.tag === 'quad').length, 1);
    calls.length = 0;
    Object.assign(sim.units![0], { stealthed: true });
    Object.assign(sim.units![1], { stealthed: true });
    draw();
    assert.equal(calls.length, 0);
  }
  assert.equal(styles.size, 5);
});
