import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { Simulation } from '../src/game/simulation.js';
import { stepStructuralDebris } from '../src/game/sim/structuralDebris.js';
import { reconstructFullNetSnapshot } from '../src/game/sim/netCommands.js';
import { encodeBinarySnapshot, decodeBinarySnapshot } from '../src/net/snapshotBinary.js';
import { prepareBreakups, drawBurningSections } from '../src/engine/render/structuralDebris.js';
import { Mat4 } from '../src/engine/math.js';
import { buildCpuModels } from '../src/assets/models.js';
import { crashFrame } from '../src/engine/render/airCrash.js';
import {
  getUnitVisualScale,
  type RendererContext,
  type RenderSimulationLike,
  type CameraLike,
} from '../src/engine/render/programsAndBuffers.js';

function field(isNetClient = false) {
  return new Simulation({
    mapId: 'rustbasin',
    seed: 447,
    enableAI: false,
    isNetClient,
    playerFaction: 'ironbloom',
    aiFaction: 'rustborn',
  });
}

function loseAircraft(sim: Simulation, type: string, x = 104) {
  const plane = sim.spawnUnit(1, type, x, 122, Math.PI / 2)!;
  plane.vx = 9;
  sim.damageUnit(plane, 1e6, { team: 0 }, { projectile: 'missile' });
  sim._cleanupDead();
  const b = sim.structuralBreakups.find((e) => e.id === plane.id && e.unit);
  assert.ok(b?.crash, type);
  return { plane, b, hit: b.crash };
}

test('Downed aircraft drift before a single physical ground impact, leaving the wreck at touchdown', () => {
  const sim = field();
  const damage = [];
  for (const [i, type] of ['interceptor', 'gunship', 'dropship'].entries()) {
    const { plane, b, hit } = loseAircraft(sim, type, 72 + i * 32);
    assert.ok(hit.x > plane.x + 4 && hit.at > 0.7);
    assert.ok(!sim.units.includes(plane));
    assert.equal(sim.stats[0].kills, i + 1);
    assert.equal(sim.stats[1].unitsLost, i + 1);
    const tank = sim.spawnUnit(0, 'tank', hit.x, hit.z)!;
    const ally = sim.spawnUnit(1, 'tank', hit.x + 1.4, hit.z)!;
    const otherAircraft = sim.spawnUnit(1, 'gunship', hit.x, hit.z)!;
    const far = sim.spawnUnit(1, 'droid', hit.x + 8, hit.z)!;
    sim._rebuildUnitSpatialGrid();
    sim.time = b.startedAt + hit.at - 0.001;
    stepStructuralDebris(sim);
    assert.equal(b.nextImpact, 0);
    assert.equal(tank.hp, tank.maxHp);
    assert.equal(ally.hp, ally.maxHp);
    assert.equal(sim.wreckage.length, i);
    sim.time += 0.001;
    stepStructuralDebris(sim);
    assert.equal(b.nextImpact, 1);
    const hp = tank.hp;
    damage.push(tank.maxHp - hp);
    assert.ok(hp < tank.maxHp && ally.hp < ally.maxHp);
    assert.equal(far.hp, far.maxHp);
    assert.equal(otherAircraft.hp, otherAircraft.maxHp);
    const wreck = sim.wreckage.at(-1)!;
    assert.equal(wreck.x, hit.x);
    assert.equal(wreck.z, hit.z);
    assert.ok(sim.effects.some((f) => f.blastProfile === 'air_crash' && f.x === hit.x && f.z === hit.z));
    assert.ok(sim.drainAudioEvents().some((e) => e.blastKind === 'air_impact' && e.wx === hit.x && e.wz === hit.z));
    stepStructuralDebris(sim);
    assert.equal(tank.hp, hp);
    assert.equal(sim.wreckage.length, i + 1);
    sim.time += 1.52;
    stepStructuralDebris(sim);
    assert.ok(!sim.structuralBreakups.includes(b));
  }
  assert.ok(damage[0] < damage[1] && damage[1] < damage[2]);
});

test('Aircraft wreck, volatile core, and impact clock survive saves and binary snapshots, guests never inflict damage', () => {
  const host = field();
  const base = host.packNetSnapshot(0);
  const plane = host.spawnUnit(1, 'dropship', 90, 115)!;
  plane.volatileNitroCore = true;
  host.damageUnit(plane, 1e6, { team: 0 });
  host._cleanupDead();
  const crash = host.structuralBreakups[0]?.crash;
  assert.ok(crash?.nitro);
  const victim = host.spawnUnit(0, 'tank', crash.x, crash.z)!;
  host.time = crash.at / 2;
  const delta = host.packNetSnapshot(0, base);
  const peer = field(true);
  for (const wire of [host.packNetSnapshot(0), delta]) {
    const decoded = decodeBinarySnapshot(encodeBinarySnapshot(wire)!)!;
    const full = wire === delta ? reconstructFullNetSnapshot(base, decoded)! : decoded;
    peer.structuralBreakups.length = 0;
    assert.ok(peer.applyNetSnapshot(full, 160));
    assert.deepEqual(peer.structuralBreakups[0]?.crash, crash);
    peer.time = crash.at + 1;
    stepStructuralDebris(peer);
    assert.equal(peer.structuralBreakups[0].nextImpact, 0);
    assert.equal(peer.wreckage.length, 0);
  }
  const sequence = host._netEventSeq;
  const restored = field();
  assert.ok(restored.restoreState(JSON.parse(JSON.stringify(host.serializeState()))));
  for (const sim of [host, restored]) {
    assert.deepEqual(sim.structuralBreakups[0]?.crash, crash);
    sim.time = crash.at;
    sim._rebuildUnitSpatialGrid();
    stepStructuralDebris(sim);
    assert.equal(sim.wreckage.length, 1);
    const hit = sim.units.find((u) => u.id === victim.id)!;
    assert.ok(hit.maxHp - hit.hp > 100, 'core detonates at touchdown');
    assert.equal(hit.hp, victim.hp);
  }
  const landed = decodeBinarySnapshot(encodeBinarySnapshot(host.packNetSnapshot(sequence))!)!;
  assert.ok(peer.applyNetSnapshot(landed, 1200));
  assert.ok(peer.applyNetSnapshot(landed, 1250));
  assert.equal(peer.structuralBreakups[0].nextImpact, 1);
  assert.equal(peer.wreckage.length, 1);
  assert.equal(peer.drainAudioEvents().filter((cue) => cue.blastKind === 'air_impact').length, 1);
  assert.ok(restored.restoreState(JSON.parse(JSON.stringify(host.serializeState()))));
  stepStructuralDebris(restored);
  assert.equal(restored.units.find((u) => u.id === victim.id)?.hp, victim.hp);
});

test('Mirages leave no debris and a real airframe at the map edge stays inside the battlefield', () => {
  const sim = field();
  const decoy = sim.spawnUnit(1, 'gunship', 86, 106)!;
  decoy.isDecoy = true;
  sim.damageUnit(decoy, 1e6, { team: 0 }, { projectile: 'missile' });
  assert.equal(sim.structuralBreakups.length, 0);
  assert.equal(sim.stats[0].kills, 0);
  const fighter = sim.spawnUnit(1, 'interceptor', 2, 2, -Math.PI / 2)!;
  fighter.vx = -15;
  sim.damageUnit(fighter, 1e6);
  const crash = sim.structuralBreakups[0].crash!;
  assert.equal(crash.x, 2);
  assert.ok(crash.z >= 2 && Number.isFinite(crash.y));
  sim.time = crash.at + 3;
  stepStructuralDebris(sim);
  assert.equal(sim.wreckage.length, 1, 'a long tick still resolves the landing');
  assert.equal(sim.structuralBreakups.length, 0);
});

test('Crash pose follows the intact model, detaches a piece and respects fog without touching simulation state', () => {
  const sim = field();
  const models = buildCpuModels().unitsByFaction.rustborn;
  let visible = true;
  let ribbons = 0;
  const ctx = {
    _isWorldVisible: () => visible,
    _isFriendlyTeam: () => false,
    _getUnitModel: (key: string) => ({
      parts: Object.entries(models[key].parts).map(([role, p]) => ({
        ...p.mesh,
        role,
        indexCount: p.mesh.indices.length,
      })),
    }),
    _getEntityTeamColors: () => ({}),
    sampleTerrainHeight: (x: number, z: number) => sim.map.getHeightAtWorld(x, z),
    _shouldSkipPart: () => false,
    _computePartMatrix: (out: Float32Array, base: Float32Array) => out.set(base),
    _pushTaperedBeam: () => {
      ribbons++;
    },
    _pushBillboardQuad: () => {
      ribbons++;
    },
  } as unknown as RendererContext;
  const world = sim as unknown as RenderSimulationLike;
  const draw = () => prepareBreakups(ctx, world, [], sim.time, 0, null, false)!;
  for (const [i, type] of ['gunship', 'interceptor', 'dropship'].entries()) {
    const { b, hit } = loseAircraft(sim, type, 92 + i * 25);
    const original = JSON.stringify(b);
    const sc = getUnitVisualScale(type);
    const start = Mat4.fromTRS(Mat4.create(), b.x, b.y, b.z, 0, b.yaw, 0, sc, sc, sc);
    const active = draw().get(b.id)!;
    assert.ok(active.parts.length >= 3);
    assert.ok(active.parts.every((p) => p.matrix.every((v, i) => Math.abs(v - start[i]) < 0.001)));
    sim.time += hit.at * 0.67;
    const falling = draw().get(b.id)!;
    assert.ok(falling.parts.some((p) => p.progress > 0));
    assert.ok(falling.parts.some((p) => p.progress === 0 && p.cy < b.y));
    const end = crashFrame(Mat4.create(), b, hit.at, false);
    assert.ok(Math.hypot(end[12] - hit.x, end[13] - hit.y, end[14] - hit.z) < 0.001);
    ribbons = 0;
    drawBurningSections(ctx, {} as CameraLike, world, false);
    assert.ok(ribbons > 0);
    visible = false;
    ribbons = 0;
    assert.equal(draw().size, 0);
    drawBurningSections(ctx, {} as CameraLike, world, false);
    assert.equal(ribbons, 0);
    visible = true;
    assert.equal(JSON.stringify(b), original);
    sim.time += 2.6;
    stepStructuralDebris(sim);
  }
});
