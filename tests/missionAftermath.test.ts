import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { Camera } from '../src/engine/camera.js';
import { MissionAftermath } from '../src/engine/render/missionAftermath.js';
import { missionImpactPoint } from '../src/engine/render/missionImpactPoint.js';
import { cityFrame } from '../src/game/sim/cityPresentation.js';
import { advance, battle } from './deadWeightArmiesSupport.js';

function finalHit(code: string, targets: string[]) {
  const b = battle(code);
  advance(b, 0.5);
  for (const key of targets) b.scan(b.get(key)!);
  advance(b, 0.5);
  for (const key of targets) b.strike(key);
  advance(b);
  const { sim } = b;
  assert.ok(sim.gameOver);
  const snapshot = () =>
    JSON.stringify([
      sim.serializeState(),
      sim.effects,
      sim.beams,
      sim.popups,
      sim.lights,
      sim.alerts,
      sim._fxSeq,
      sim._netEventSeq,
      sim.audioEvents,
    ]);
  const before = snapshot();
  const playback = new MissionAftermath(sim, b.flag('cue'));
  const impacts: string[] = [];
  function draw(frames: number) {
    for (let i = 0; i < frames; i++) {
      playback.advance(1 / 60);
      playback.frame(cityFrame(sim, sim), (kind) => impacts.push(kind));
    }
    return playback.frame(cityFrame(sim, sim), () => assert.fail('redraw replayed a landing'));
  }
  function finish() {
    const settled = draw(360);
    assert.equal(playback.active, false);
    assert.ok(!settled.effects.some((fx) => fx.type === 'explosion'));
    assert.equal(draw(30), settled);
    assert.ok(snapshot() === before, 'the final render changed the battle, its save, or an event queue');
  }
  return { sim, playback, impacts, draw, finish };
}

function viewport(hud = false) {
  return {
    getBoundingClientRect: () => ({ left: 30, top: 10, width: 1280, height: 720 }),
    ownerDocument: {
      elementsFromPoint(x: number, y: number) {
        assert.ok(x >= 30 && x <= 1310 && y >= 10 && y <= 730);
        // The transparent input shield also covers the unobstructed battlefield.
        return [
          { closest: () => null },
          { closest: (selector: string) => hud && selector.includes('#command-sidebar') },
        ];
      },
    },
  } as unknown as HTMLCanvasElement;
}

test('an off-screen final hit waits for the camera and listener without spending its explosion or advancing combat', () => {
  const { sim, playback, draw, finish } = finalHit('I1', ['lead', 'rear']);
  const hit = missionImpactPoint(sim)!;
  const camera = new Camera({ targetX: 1, targetZ: 1, height: 36, yawDeg: 29, reducedMotion: false });
  const { yaw, height } = camera;
  playback.focusImpact(sim, camera, viewport());
  assert.ok(playback.panning);
  assert.equal(playback.stepCamera(camera, 0), false);
  assert.equal(camera.targetX, 1);
  assert.equal(playback.stepCamera(camera, 0.12), false);
  camera.update(0.12);
  assert.ok(camera.targetX > 1 && camera.targetX < hit.x);
  // A suspended window or menu cannot use up the impact duration.
  const held = draw(240);
  assert.ok(playback.active);
  assert.equal(held.time, sim.time);
  assert.equal(held.effects.length, 0);
  assert.equal(held.lights.length, 0);
  assert.equal(playback.stepCamera(camera, 0.24), true);
  camera.update(0.24);
  assert.equal(playback.panning, false);
  assert.equal(playback.stepCamera(camera, 0.1), false, 'the volley can be released only once');
  assert.equal(camera.targetX, hit.x);
  assert.equal(camera.targetZ, hit.z);
  assert.equal(camera.yaw, yaw);
  assert.equal(camera.height, height);
  const arrival = draw(0);
  assert.deepEqual(arrival.effects, sim.effects);
  assert.deepEqual(arrival.lights, sim.lights);
  assert.equal(arrival.time, sim.time);
  finish();
});

test('visible hits keep the current framing, HUD-covered hits snap with reduced motion, and hidden wins stay put', () => {
  const { sim, playback } = finalHit('I1', ['lead', 'rear']);
  const hit = missionImpactPoint(sim)!;
  const camera = new Camera({ targetX: hit.x + 8, targetZ: hit.z, reducedMotion: true });
  const x = camera.targetX;
  playback.focusImpact(sim, camera, viewport());
  assert.equal(playback.panning, false);
  assert.equal(camera.targetX, x);
  const obscured = new MissionAftermath(sim, undefined);
  obscured.focusImpact(sim, camera, viewport(true));
  assert.ok(obscured.stepCamera(camera, 1 / 60));
  assert.equal(camera.targetX, hit.x);
  assert.equal(camera.targetZ, hit.z);
  camera.jumpTo(1, 1, true);
  for (const unavailable of [{ fog: { isWorldVisible: () => false } }, { _recentLosses: [] }]) {
    const field = Object.assign(Object.create(sim), unavailable);
    const quiet = new MissionAftermath(field, undefined);
    quiet.focusImpact(field, camera, viewport());
    assert.equal(quiet.panning, false);
    assert.equal(camera.targetX, 1);
    assert.equal(camera.targetZ, 1);
  }
});

test('the last crawler explodes on the field while the winning tick stays frozen', () => {
  const { sim, draw, playback, finish } = finalHit('I1', ['lead', 'rear']);
  const hit = sim.effects.find((fx) => fx.destruction === 'vehicle')!;
  const view = draw(12);
  assert.ok(view.effects.find((fx) => fx.id === hit.id)!.life < hit.life);
  assert.ok(view.time > sim.time);
  assert.equal(view.fog, sim.fog);
  assert.equal(view.tick, sim.tick);
  draw(108);
  assert.ok(playback.active);
  finish();
});

test('a bunker defeat plays the pending debris contacts exactly once without applying damage', () => {
  const { sim, draw, impacts, finish } = finalHit('I1', ['bunker']);
  const collapse = sim.structuralBreakups.find((b) => b.type === 'wallgate')!;
  assert.ok(collapse.impacts > 0);
  assert.equal(
    draw(24).effects.some((fx) => fx.blastProfile === 'debris_puff'),
    false
  );
  const first = draw(39).effects.find((fx) => fx.blastProfile === 'debris_puff');
  assert.ok(first?.id);
  finish();
  // Retrying this exact collapse must still emit particles in a renderer
  // that remembers the previous attempt's effect IDs.
  const retry = new MissionAftermath(sim, undefined);
  for (let i = 0; i < 10; i++) retry.advance(0.1);
  const again = retry.frame(cityFrame(sim, sim), () => {}).effects.find((fx) => fx.blastProfile === 'debris_puff');
  assert.ok(again?.id && again.id !== first.id);
  assert.deepEqual(impacts, Array(collapse.impacts).fill('debris_puff'));
  assert.equal(collapse.nextImpact, 0);
});

test('the command barge falls and flashes at touchdown without starting another combat tick', () => {
  const { sim, draw, impacts, finish } = finalHit('I7', ['barge']);
  const hull = sim.structuralBreakups.find((b) => b.crash)!;
  const crash = hull.crash!;
  draw(Math.floor((hull.startedAt + crash.at - sim.time) * 60) - 2);
  assert.equal(impacts.length, 0);
  const landed = draw(5);
  assert.ok(landed.effects.some((fx) => fx.blastProfile === 'air_crash' && fx.x === crash.x && fx.z === crash.z));
  assert.ok(landed.lights.some((light) => light.x === crash.x && light.z === crash.z));
  finish();
  assert.deepEqual(impacts, ['air_impact']);
});

test('unseen deaths and old cues cannot lengthen a quiet ending or give away a crash', () => {
  const { sim } = finalHit('I7', ['barge']);
  const fogged = Object.create(sim, { fog: { value: { isWorldVisible: () => false } } });
  const quiet = new MissionAftermath(fogged, sim.tick - 2 + '|hit');
  const salvo = new MissionAftermath(fogged, sim.tick - 1 + '|hit');
  for (let i = 0; i < 10; i++) {
    quiet.advance(0.1);
    salvo.advance(0.1);
  }
  assert.equal(quiet.active, false);
  assert.ok(salvo.active);
  for (let i = 0; i < 24; i++) salvo.advance(0.1);
  const view = salvo.frame(fogged, () => assert.fail('hidden impact was audible'));
  assert.ok(!view.effects.some((fx) => fx.blastProfile === 'air_crash'));
});
