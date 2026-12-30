import { asReplaySim, computeCheckpointHash, must } from './simBatchHelpers.js';
import { ReplayManager, PlaybackController, REPLAY_SIM_VERSION } from '../src/game/replayManager.js';
import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { Simulation } from '../src/game/simulation.js';
import { FACTION_ORDER, SIM_DT } from '../src/game/config.js';
import { decodeBinarySnapshot, encodeBinarySnapshot } from '../src/net/snapshotBinary.js';
import { COMBAT_FX, drawProjectiles, drawBeams } from '../src/engine/render/combatFx.js';
import { BLAST_STYLES, rememberHit } from '../src/engine/render/fxBlastStyle.js';
import { fxPassMethods } from '../src/engine/render/fxPass.js';
import { setImpactFrameReducedMotion } from '../src/engine/render/postProcess.js';
import { prepareSwarmFlight } from '../src/engine/render/swarmFlight.js';
import type { RendererContext, RenderSimulationLike, CameraLike } from '../src/engine/render/programsAndBuffers.js';

function capture() {
  const beams: number[][] = [];
  const lights: number[][] = [];
  const marks: number[] = [];
  const ctx = {
    _isFriendlyTeam: () => true,
    _isWorldVisible: () => true,
    sampleTerrainHeight: () => 0,
    _pushTaperedBeam: (...args: number[]) => beams.push(args),
    _pushBillboardQuad: (...args: number[]) => lights.push(args),
    _pushFxQuadRaw: (...args: number[]) => {
      if (args[17] === COMBAT_FX.arc) {
        beams.push([
          (args[0] + args[3]) / 2,
          (args[1] + args[4]) / 2,
          (args[2] + args[5]) / 2,
          (args[6] + args[9]) / 2,
          (args[7] + args[10]) / 2,
          (args[8] + args[11]) / 2,
          args[0],
          args[1],
          args[2],
          args[9],
          args[10],
          args[11],
          args[17],
        ]);
      } else marks.push(args[17]);
    },
  } as unknown as RendererContext;
  return { ctx, beams, lights, marks };
}

const bounds = { minX: 0, maxX: 200, minZ: 0, maxZ: 200 };
const camera = { view: new Float32Array([1, 0, 0, 0, 0, 0.8, 0.6, 0, 0, -0.6, 0.8, 0, 0, 0, 0, 1]) } as CameraLike;

test('flashes use the visible animated barrel, respect fog and leave launch coordinates intact', () => {
  const { ctx, beams } = capture();
  const fx = Object.freeze({ type: 'muzzle', projectile: 'tracer', sourceUnitId: 8, x: 21, y: 1, z: 10, yaw: 0 });
  const tip = new Float32Array([20, 0.65, 9]);
  ctx._visibleBarrelTips = new Map([[8, tip]]);
  const draw = () => fxPassMethods._pushEffectsFx.call(ctx, { effects: [fx] }, camera, 0, bounds);
  draw();
  assert.deepEqual(beams[0].slice(0, 3), Array.from(tip));
  ctx._isWorldVisible = (_scene, x) => x > 20;
  draw();
  assert.equal(beams.length, 1);
  ctx._visibleBarrelTips.clear();
  draw();
  assert.deepEqual(beams[1].slice(0, 3), [fx.x, fx.y, fx.z]);
});
test('Combat wakes meet the interpolated projectile, stop at the muzzle and preserve the input', () => {
  const cases = { tracer: 60, missile: 61, flame: 63, chem: 64, emp: 65, shell: 68, mortar: 68, artillery: 68 };
  for (const [type, mode] of Object.entries(cases)) {
    const { ctx, beams, lights, marks } = capture();
    const shot = Object.freeze({
      type,
      startX: 20,
      startY: 1,
      startZ: 10,
      prevX: 25,
      prevY: 3,
      prevZ: 10,
      x: 27,
      y: 4,
      z: 10,
      tx: 35,
      ty: 1,
      tz: 10,
      progress: 0.45,
      duration: 0.8,
      splash: 2.7,
    });
    drawProjectiles.call(ctx, { projectiles: [shot] }, camera, 1.4, 0.5, bounds);
    assert.ok(beams.length);
    assert.equal(beams[0][12], mode, type);
    assert.deepEqual(beams[0].slice(3, 6), [26, 3.5, 10]);
    assert.ok(beams.every((b) => b[0] >= 20 && b.slice(0, 8).every(Number.isFinite)));
    assert.ok(lights.some((b) => b[0] === 26));
    if (mode === 68) {
      assert.deepEqual(marks, [COMBAT_FX.warning, COMBAT_FX.warning]);
      assert.ok(beams.length > 1);
      for (let i = 1; i < beams.length; i++)
        assert.deepEqual(beams[i - 1].slice(6, 9), beams[i].slice(9, 12), 'ribbon joints are seamless');
    }
  }
});

test('Air defense wakes arc through visible space without marking terrain or disclosing the launcher', () => {
  const shot = Object.freeze({
    type: 'missile',
    attackerType: 'sam',
    team: 0,
    startX: 10,
    startY: 2,
    startZ: 15,
    x: 22,
    y: 5,
    z: 15,
    tx: 28,
    ty: 4,
    tz: 15,
    progress: 2 / 3,
  });
  const signatures = new Set<number>();
  for (const faction of ['ironbloom', 'glassbone', 'chitin', 'aurelia', 'rustborn']) {
    const { ctx, beams, lights, marks } = capture();
    const scene = { teams: [{ faction }], projectiles: [shot] };
    ctx._isWorldVisible = (_sim, x) => x >= 17;
    drawProjectiles.call(ctx, scene, camera, 0.3, 1, bounds);
    assert.ok(beams.some((b) => b[12] === COMBAT_FX.arc));
    assert.ok(beams.every((b) => b[0] >= 17 && b[3] >= 17));
    assert.ok(lights.every((b) => b[0] >= 17 && b[1] > 2));
    assert.equal(marks.length, 0);
    // The rocket body is shared. The wake right behind it belongs to the faction.
    assert.equal(beams.at(-1)![12], COMBAT_FX.rocket);
    signatures.add(beams.at(-2)![12]);
  }
  assert.equal(signatures.size, 5);
});

test('A turning rocket and its exhaust share the same sub-tick direction, even after a pause or seek', () => {
  const { ctx, beams } = capture();
  const shot = { type: 'missile', prevX: 19, prevZ: 20, x: 20, z: 20, startX: 10, startZ: 20 };
  const sim = { time: 2, projectiles: [shot] };
  const read = (alpha: number) => {
    beams.length = 0;
    drawProjectiles.call(ctx, sim, camera, 3.2, alpha, bounds);
    assert.deepEqual(
      beams.map((b) => b[12]),
      [COMBAT_FX.exhaust, COMBAT_FX.rocket]
    );
    const [trail, body] = beams.map((b) => Math.atan2(b[5] - b[2], b[3] - b[0]));
    assert.ok(Math.abs(trail - body) < 1e-6);
    return body;
  };
  assert.equal(read(1), 0);
  sim.time += SIM_DT;
  Object.assign(shot, { prevX: 20, z: 22 });
  const before = structuredClone(sim);
  assert.equal(read(0), 0);
  const halfway = read(0.5);
  assert.ok(Math.abs(halfway - Math.PI / 4) < 1e-6);
  assert.equal(read(0.5), halfway);
  assert.equal(read(1), Math.PI / 2);
  assert.deepEqual(sim, before);
  sim.time = 0;
  Object.assign(shot, { prevX: 19, z: 20 });
  assert.equal(read(0), 0);
  ctx._isWorldVisible = () => false;
  drawProjectiles.call(ctx, sim, camera, 3.2, 0.5, bounds);
  ctx._isWorldVisible = () => true;
  sim.time += SIM_DT;
  Object.assign(shot, { prevX: 20, z: 22 });
  assert.equal(read(0), Math.PI / 2, 'a hidden heading is never carried across a gap in vision');
});

test('A homing arc stays on its flight path when the target changes altitude between ticks', () => {
  const { ctx, beams } = capture();
  const shot = {
    type: 'missile',
    attackerType: 'sam',
    duration: 1,
    progress: 0.5,
    startX: 10,
    startY: 1,
    startZ: 15,
    x: 20,
    y: 4.85,
    z: 15,
    tx: 30,
    ty: 5,
    tz: 15,
  };
  const sim = { time: 1, projectiles: [shot] };
  const read = (alpha: number) => {
    beams.length = 0;
    drawProjectiles.call(ctx, sim, camera, sim.time, alpha, bounds);
    return beams.filter((b) => b[12] === COMBAT_FX.arc);
  };
  const end = read(1);
  sim.time += SIM_DT;
  Object.assign(shot, {
    prevX: shot.x,
    prevY: shot.y,
    prevZ: shot.z,
    x: 10 + 0.55 * 21,
    y: 1 + 0.55 * 5 + 1.85 * Math.sin(0.55 * Math.PI),
    tx: 31,
    ty: 6,
    progress: 0.55,
  });
  const start = read(0);
  assert.ok(start.length > 2 && start.length === end.length);
  for (const [i, segment] of start.entries()) {
    assert.ok(segment.every((v, j) => Math.abs(v - end[i][j]) < 1e-6));
  }
});

test('Shots, muzzle flashes and hits carry the colour of the faction that fired', () => {
  const colours = new Set<string>();
  for (const [team, style] of BLAST_STYLES.entries()) {
    const { ctx, beams, lights } = capture();
    const teams = FACTION_ORDER.map((faction) => ({ faction }));
    const shot = { type: 'tracer', team, startX: 20, startZ: 10, prevX: 24, prevZ: 10, x: 26, z: 10, tx: 30, tz: 10 };
    drawProjectiles.call(ctx, { teams, projectiles: [shot] }, camera, 0, 1, bounds);
    const hit = { type: 'impact', x: 30, y: 1, z: 10, life: 0.2, maxLife: 0.2 };
    rememberHit(ctx, hit);
    const muzzle = { type: 'muzzle', projectile: 'tracer', team, x: 20, y: 1, z: 10, yaw: 0 };
    fxPassMethods._pushEffectsFx.call(ctx, { teams, effects: [muzzle, hit] }, camera, 0, bounds);
    assert.deepEqual(
      beams.map((b) => b[12]),
      [COMBAT_FX.tracer, COMBAT_FX.muzzle]
    );
    assert.ok(beams.every((b) => (b[9] as unknown) === style.bolt));
    assert.equal(beams[1][15], style.shape);
    assert.equal(lights.at(-1)![6] as unknown, style.bolt);
    colours.add(style.bolt.join());
  }
  assert.equal(colours.size, 5);
});

test('Aerial bursts respect fog, pause and reduced motion', () => {
  const { ctx, beams, lights, marks } = capture();
  const fx = Object.freeze({ type: 'airburst', team: 0, x: 16, y: 4, z: 19, radius: 0.94, life: 0.3, maxLife: 0.48 });
  const draw = (time: number) => fxPassMethods._pushEffectsFx.call(ctx, { effects: [fx] }, camera, time, bounds);
  ctx._isWorldVisible = () => false;
  draw(0);
  assert.equal(beams.length + lights.length + marks.length, 0);
  ctx._isWorldVisible = () => true;
  draw(1);
  assert.ok(beams.length >= 4 && lights.length > 1 && marks.length === 1);
  assert.ok(beams.every((b) => b[1] > 1 && b[4] > 1));
  const first = beams.splice(0);
  draw(2);
  assert.deepEqual(beams, first);
  beams.length = lights.length = marks.length = 0;
  setImpactFrameReducedMotion(ctx, true);
  draw(3);
  assert.equal(beams.length + marks.length, 0);
  assert.equal(lights.length, 1);
});

test('Fog clips energy beams and suppresses hidden terminals and projectiles', () => {
  for (const kind of ['rail', 'prism']) {
    const { ctx, beams, lights } = capture();
    const scene = {
      beams: [{ kind, x0: 10, y0: 2, z0: 6, x1: 32, y1: 0.9, z1: 6, life: 0.23, maxLife: 0.3 }],
      projectiles: [{ type: 'flame', x: 30, z: 6 }],
    };
    ctx._isWorldVisible = (_scene, x) => x < 20;
    drawBeams.call(ctx, scene, camera, 0.3);
    drawProjectiles.call(ctx, scene, camera, 0.3, 1, bounds);
    assert.equal(beams.length, 1);
    assert.equal(beams[0][12], kind === 'rail' ? COMBAT_FX.rail : COMBAT_FX.prism);
    assert.ok(beams[0][3] < 20);
    assert.equal(lights.length, 1);
    assert.equal(lights[0][0], 10);
  }
});

test('Swarm flight has distinct 3D poses, stable seats through attrition, and no invisible enemy trails', () => {
  const { ctx } = capture();
  const swarm = {
    id: 3,
    team: 0,
    x: 50,
    y: 2,
    z: 45,
    launchX: 38,
    launchY: 2,
    launchZ: 45,
    targetX: 50,
    targetY: 0.8,
    targetZ: 45,
    count: 24,
    maxCount: 24,
    phase: 'attacking',
    timer: 0.29,
    attackDuration: 0.65,
  };
  const scene = { activeSwarms: [swarm] };
  const read = () => {
    const f = prepareSwarmFlight(ctx, scene, 1, bounds)!;
    return f.pool.slice(0, f.count).map((p) => ({ ...p }));
  };
  const before = JSON.stringify(scene);
  const all = read();
  assert.equal(JSON.stringify(scene), before);
  assert.equal(all.length, 24);
  assert.equal(new Set(all.map((p) => p.type)).size, 3);
  assert.equal(new Set(all.map((p) => p.x + ',' + p.z)).size, 24);
  assert.ok(Math.max(...all.map((p) => p.y)) - Math.min(...all.map((p) => p.y)) > 2);
  assert.ok(all.every((p) => p.scale < 1 && Number.isFinite(p.yaw) && p.y > 0));
  swarm.count = 17;
  assert.deepEqual(read(), all.slice(0, 17));
  swarm.phase = 'returning';
  swarm.timer = 0;
  assert.equal(read().length, 17, 'the last flight group keeps orbiting while the first turns home');
  ctx._isFriendlyTeam = () => false;
  ctx._isWorldVisible = () => false;
  assert.equal(read().length, 0);
});

test('A swarm follows a moving aim point continuously and resets its orbit centre when the viewer changes', () => {
  const { ctx } = capture();
  const swarm = { team: 0, id: 8, count: 12, phase: 'attacking', x: 20, z: 14, targetX: 20, targetY: 1, targetZ: 14 };
  const sim = { activeSwarms: [swarm], time: 1, localTeam: 0 };
  const pose = (alpha: number) => ({ ...prepareSwarmFlight(ctx, sim, alpha, bounds)!.pool[0] });
  const prev = pose(1);
  sim.time += SIM_DT;
  Object.assign(swarm, { targetX: 21, targetY: 1.5, targetZ: 13 });
  const start = pose(0);
  assert.deepEqual([start.x, start.y, start.z, start.yaw], [prev.x, prev.y, prev.z, prev.yaw]);
  const half = pose(0.5);
  assert.deepEqual([half.tx, half.ty, half.tz], [20.5, 1.25, 13.5]);
  sim.localTeam = 1;
  assert.equal(pose(0).tx, 21);
});

test('Carrier actually recovers the returning drones and transmits their flight phase to a guest', () => {
  const host = new Simulation({ mapId: 'rustbasin', seed: 1337, enableAI: false });
  const guest = new Simulation({ mapId: 'rustbasin', seed: 1337, enableAI: false, isNetClient: true });
  const carrier = host.spawnUnit(0, 'swarmer', 60, 80)!;
  const target = host.spawnUnit(1, 'tank', 72, 80)!;
  const ready = carrier.droneReserve!;
  host._fireWeapon(carrier, carrier.weapon!, target);
  const s = host.activeSwarms[0];
  assert.equal(s.count, 24);
  const { ctx } = capture();
  const states = new Set<string>();
  let survivors = 0;
  for (let i = 0; i < 100 && host.activeSwarms.length; i++) {
    host._updateActiveSwarms(SIM_DT);
    if (!host.activeSwarms.length || states.has(s.phase)) continue;
    states.add(s.phase);
    const bytes = encodeBinarySnapshot(host.packNetSnapshot(0));
    assert.ok(bytes);
    guest.applyNetSnapshot(decodeBinarySnapshot(bytes)!, i * 50);
    const peer = guest.activeSwarms[0];
    assert.equal(peer.phase, s.phase);
    assert.equal(peer.count, s.count);
    assert.equal(peer.launcherIsBuilding, false);
    for (const key of ['timer', 'launchX', 'launchY', 'launchZ', 'targetY', 'attackDuration'] as const)
      assert.ok(Math.abs(peer[key]! - s[key]!) < 0.011, key);
    if (s.phase === 'returning') survivors = s.count;
    if (s.phase === 'attacking') {
      const pose = prepareSwarmFlight(ctx, guest as unknown as RenderSimulationLike, 1, bounds)!;
      assert.equal(pose.count, peer.count);
    }
  }
  assert.deepEqual([...states], ['outbound', 'attacking', 'returning']);
  assert.ok(survivors > 0 && survivors < 24);
  assert.equal(host.activeSwarms.length, 0);
  assert.equal(carrier.droneReserve, ready - 24 + survivors);
  assert.equal(carrier.droneDeployed, 0);
});

test('Drone positions stay in motion through the start and end of the firing window', () => {
  const { ctx } = capture();
  const scene = new Simulation({ mapId: 'rustbasin', seed: 1337, enableAI: false });
  const source = scene.spawnUnit(0, 'swarmer', 52, 343, Math.PI / 4)!;
  const target = scene.spawnUnit(1, 'tank', 60.77, 351.77)!;
  source.turretYaw = Math.PI / 4;
  scene._fireWeapon(source, source.weapon!, target);
  const hz = 120;
  const samples = hz * SIM_DT;
  const frames: Array<{ phase: string; points: number[][] }> = [];
  for (let frame = 0; frame < 240; frame++) {
    if (frame > 0 && frame % samples === 0) {
      scene._updateActiveSwarms(SIM_DT);
      scene.time += SIM_DT;
    }
    if (!scene.activeSwarms.length) break;
    const poses = prepareSwarmFlight(ctx, scene as unknown as RenderSimulationLike, (frame % samples) / samples, null)!;
    frames.push({
      phase: scene.activeSwarms[0].phase,
      points: poses.pool.slice(0, poses.count).map((p) => [p.x, p.y, p.z]),
    });
  }
  for (const phase of ['attacking', 'returning']) {
    const at = frames.findIndex((f) => f.phase === phase);
    assert.ok(at > samples);
    for (let i = at - 2; i <= at + samples + 3; i++) {
      const current = frames[i].points;
      const previous = frames[i - 1].points;
      assert.ok(current.length >= 16);
      for (let k = 0; k < current.length; k++) {
        const [x, y, z] = current[k];
        const [px, py, pz] = previous[k];
        const speed = hz * Math.hypot(x - px, y - py, z - pz);
        assert.ok(speed > 1 && speed < 30, `Drone ${k} stopped or jumped at ${phase}, sample ${i}, speed ${speed}`);
      }
    }
  }
});

test('Swarm spark density leaves both sorties and the next gameplay roll identical', () => {
  function run(suppress: boolean) {
    const sim = new Simulation({ mapId: 'rustbasin', seed: 1337, enableAI: false });
    const carrier = sim.spawnUnit(0, 'swarmer', 60, 80)!;
    const tank = sim.spawnUnit(1, 'tank', 72, 80)!;
    const losses = [];
    for (let i = 0; i < 2; i++) {
      sim._fireWeapon(carrier, carrier.weapon!, tank);
      const swarm = sim.activeSwarms[0];
      if (!i && suppress) swarm.sparkTimer = 10;
      for (let j = 0; j < 100 && sim.activeSwarms.length; j++) sim._updateActiveSwarms(SIM_DT);
      assert.equal(sim.activeSwarms.length, 0);
      losses.push(swarm.targetLost);
    }
    return { losses, reserve: carrier.droneReserve, hp: tank.hp, roll: sim.rng.next() };
  }
  assert.deepEqual(run(true), run(false));
});

test('Two recorded sorties replay with identical combat rolls under different spark schedules', () => {
  const options = { mapId: 'rustbasin', seed: 1337, enableAI: false };
  function start() {
    const sim = new Simulation(options);
    const carrier = must(sim.spawnUnit(0, 'swarmer', 60, 80));
    const tank = must(sim.spawnUnit(1, 'tank', 72, 80));
    tank.empTimer = 100;
    const hp = tank.hp;
    const flights = new Map<number, Simulation['activeSwarms'][number]>();
    const sparks: number[] = [];
    const emit = sim.pushEffect.bind(sim);
    sim.pushEffect = (effect) => {
      if (effect?.type === 'impact' && effect.blastProfile === 'cyber_droid') sparks.push(sim.tick);
      return emit(effect);
    };
    function run(step: () => void, timing: 'normal' | 'dense' | 'none' | 'offset') {
      for (let n = 0; n < 160; n++) {
        for (const swarm of sim.activeSwarms) {
          if (timing === 'dense') swarm.sparkTimer = 0;
          if (timing === 'none') swarm.sparkTimer = 10;
          if (timing === 'offset') swarm.sparkTimer = (swarm.lostSoFar ?? 0) % 2 === 0 ? 10 : 0;
        }
        step();
        for (const swarm of sim.activeSwarms) flights.set(swarm.id, swarm);
        if (flights.size === 2 && !sim.activeSwarms.length) break;
      }
      assert.equal(flights.size, 2);
      assert.equal(carrier.droneDeployed, 0);
      const losses = [...flights.values()].map((f) => f.targetLost);
      assert.ok(losses.every((n) => n != null && n > 0));
      assert.ok(tank.hp < hp);
      return {
        losses,
        damage: hp - tank.hp,
        reserve: carrier.droneReserve,
        tick: sim.tick,
        hash: computeCheckpointHash(sim),
        next: sim.rng.next(),
      };
    }
    return { sim, run, carrier, tank, sparks };
  }

  const live = start();
  const recorder = new ReplayManager();
  recorder.startRecording({ ...options, teams: live.sim.teams });
  const order = { unitIds: [live.carrier.id], targetId: live.tank.id };
  assert.ok(live.sim.executeNetCommand(0, 'attackTarget', order));
  recorder.recordCommand(0, 0, 'attackTarget', order);
  const outcome = live.run(() => {
    live.sim.step();
    recorder.advanceTick(live.sim.tick);
    if (live.sim.tick % 10 === 0) recorder.recordCheckpoint(live.sim.tick, computeCheckpointHash(live.sim));
  }, 'normal');
  const replay = recorder.stopRecording(live.sim.tick);
  assert.equal(replay.header.simVersion, REPLAY_SIM_VERSION);
  assert.ok(live.sparks.length > 0);
  for (const timing of ['none', 'dense', 'offset'] as const) {
    const watched = start();
    const playback = new PlaybackController(replay, {
      sim: asReplaySim(watched.sim),
      onVersionNotice: () => assert.fail('same-version replay rejected'),
      onCheckpointMismatch: ({ tick }) => assert.fail('combat diverged at tick ' + tick),
    });
    assert.deepEqual(
      watched.run(() => playback.stepTick(), timing),
      outcome
    );
    assert.ok(playback.getState().ended);
    if (timing === 'none') assert.equal(watched.sparks.length, 0);
    if (timing === 'dense') assert.ok(watched.sparks.length > live.sparks.length);
    if (timing === 'offset') assert.ok(watched.sparks.length > 0 && watched.sparks[0] !== live.sparks[0]);
  }
  const notices: string[] = [];
  new PlaybackController(
    { ...replay, header: { ...replay.header, simVersion: '1.0.0' } },
    {
      sim: asReplaySim(start().sim),
      onVersionNotice: (recorded, current) => notices.push(recorded + ' -> ' + current),
    }
  );
  assert.deepEqual(notices, ['1.0.0 -> ' + REPLAY_SIM_VERSION]);
});
