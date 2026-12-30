import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { getAssetRoot, setAssetRoot } from '../src/engine/assetUrl.js';
import { battleMix } from '../src/engine/campaign/warMix.js';
import { createWarScore, type WarAudioOutput } from '../src/engine/campaign/warSound.js';
import { battle, advance } from './deadWeightArmiesSupport.js';

test('the score follows friendly fire and the player’s own switches. Hidden forces cannot move the mix', () => {
  const b = battle('G4');
  advance(b, 1);
  const background = battleMix(b.sim, 'G4');
  assert.equal(background.interrupted, false);
  const hidden = b.units.find((u) => u.team === 1)!;
  hidden.firingRevealTimer = 9;
  hidden._lastHitTick = b.sim.tick;
  assert.deepEqual(battleMix(b.sim, 'G4'), background);
  for (const u of b.units) if (u.team === 0) u.firingRevealTimer = 2;
  assert.equal(battleMix(b.sim, 'G4').pressure, 1);
  b.set('dark', true);
  assert.equal(battleMix(b.sim, 'G4').interrupted, true);
  const forge = battle('I2');
  assert.ok(!battleMix(forge.sim, 'I2').interrupted);
  forge.strike('east');
  assert.ok(battleMix(forge.sim, 'I2').interrupted);
});

test('a lethal warning survives same-tick effects and unseen actors have no sound or dispatch', () => {
  const b = battle('I1');
  advance(b, 1);
  b.cue('rail');
  b.cue('forge');
  assert.equal(b.flag('cue'), b.sim.tick + '|rail');
  const prev = b.flag('log');
  const u = b.unit('lead')!;
  u.stealthed = true;
  u.exposedTimer = 0;
  u.firingRevealTimer = 0;
  b.say(u, 'This actor is hidden', 'load');
  assert.equal(b.flag('log'), prev);
  assert.equal(b.flag('cue'), b.sim.tick + '|rail');
});

test('music changes color at the same playback position and restores the speech band on release', () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'Audio');
  const root = getAssetRoot();
  const events: string[] = [];
  const tracks: Clip[] = [];
  class Clip {
    src = '';
    volume = 0;
    paused = true;
    constructor() {
      tracks.push(this);
    }
    play() {
      this.paused = false;
      events.push('play');
      return Promise.resolve();
    }
    pause() {
      this.paused = true;
    }
    load() {}
    removeAttribute() {}
  }
  class Param {
    value = 0;
    setTargetAtTime(v: number) {
      this.value = v;
    }
  }
  class Filter {
    type = '';
    Q = new Param();
    gain = new Param();
    frequency = new Param();
    connect() {}
    disconnect() {
      events.push('disconnect');
    }
  }
  const filters: Filter[] = [];
  const out = {
    context: {
      createBiquadFilter() {
        const f = new Filter();
        filters.push(f);
        return f;
      },
      createMediaElementSource: () => new Filter(),
      currentTime: 3,
    },
    bus: {},
  } as unknown as WarAudioOutput;
  Object.defineProperty(globalThis, 'Audio', { value: Clip, configurable: true });
  try {
    setAssetRoot('https://test.invalid/game/index.html');
    const score = createWarScore('ironbloom', () => 1, out);
    assert.equal(tracks[0].src, 'https://test.invalid/game/assets/campaign/dead-weight/ironbloom.mp3');
    const update = (i: number, duck = false, interrupt = false, paused = false) =>
      score.update(i, { pressure: 1, interrupted: interrupt }, duck, paused);
    for (let i = 0; i < 7; i++) update(i);
    assert.ok(tracks[0].volume > 0.62);
    assert.ok(filters[0].frequency.value > 16000);
    update(8, true, true);
    assert.equal(filters[0].frequency.value, 2200);
    assert.equal(filters[1].frequency.value, 2350);
    assert.ok(filters[1].gain.value < 0 && tracks[0].volume < 0.2);
    update(9);
    assert.equal(filters[1].gain.value, 0);
    assert.equal(tracks.length, 1);
    assert.deepEqual(events, ['play']);
    update(10, false, false, true);
    assert.ok(tracks[0].paused);
    update(11);
    assert.ok(!tracks[0].paused);
    score.dispose();
    assert.equal(events.filter((e) => e === 'disconnect').length, 3);
    assert.ok(tracks[0].paused);
  } finally {
    setAssetRoot(root);
    if (original) Object.defineProperty(globalThis, 'Audio', original);
    else Reflect.deleteProperty(globalThis, 'Audio');
  }
});
