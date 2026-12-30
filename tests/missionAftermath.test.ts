import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { MissionAftermath } from '../src/engine/render/missionAftermath.js';
import { cityFrame } from '../src/game/sim/cityPresentation.js';
import { advance, battle } from '../tools/deadWeightTrial.js';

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
