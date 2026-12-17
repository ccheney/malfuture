import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { buildIntactVesper } from '../src/engine/render/homeworld.js';
import { VERTEX_STRIDE } from '../src/engine/meshBuilder.js';
import { kiteSwing } from '../src/engine/render/story/prologue.js';
import { Mat4, TILE_SIZE } from '../src/engine/math.js';
import { BIOME } from '../src/game/map/constants.js';
import { loadLastLiftCampaignMap } from '../src/game/campaign/content/index.js';
import { loadLocation } from '../src/engine/render/story/locations.js';
import { Composition, type StoryObject } from '../src/engine/render/story/compose.js';
import { StoryCamera } from '../src/engine/render/story/camera.js';
import { direct } from '../src/engine/render/story/direction.js';
import { launchPose, stageLaunches, type StoryLaunch } from '../src/engine/render/story/launch.js';
import { parkedStackPose } from '../src/game/launchpadStack.js';
import { sceneTrack } from '../src/game/campaign/broadcasts/recordings.js';
import cuts from '../src/game/campaign/broadcasts/sceneCuts.json';
import type { CampaignCommandId } from '../src/game/campaign/types.js';
import { timedPictures } from '../src/ui/campaignPictures.js';
import type { RenderSimulationLike } from '../src/engine/render/programsAndBuffers.js';

function matrix(p: StoryObject) {
  const rad = Math.PI / 180;
  return Mat4.fromTRS(Mat4.create(), p.x, p.y, p.z, p.pitch * rad, p.yaw * rad, p.roll * rad, p.sx, p.sy, p.sz);
}

// Check the rendered axes in the moving coat's own frame. The upper sleeve
// intentionally overlaps the shoulder socket. From the elbow through the
// fingertips, allow a cuff's radius around the rib cage and waist.
function armClearance(body: StoryObject, forearm: StoryObject, upper: StoryObject, hand: StoryObject, label: string) {
  const local = Mat4.create();
  Mat4.invert(local, matrix(body));
  const elbow = Mat4.transformPoint(matrix(forearm), 0, 1, 0);
  assert.ok(Math.hypot(elbow[0] - upper.x, elbow[1] - upper.y, elbow[2] - upper.z) < 1e-5, label + ' elbow');
  assert.ok(Math.hypot(hand.x - forearm.x, hand.y - forearm.y, hand.z - forearm.z) < 1e-5, label + ' wrist');
  for (const [piece, length] of [
    [forearm, 1],
    [upper, 0.4],
    [hand, -0.131],
  ] as const) {
    if (piece !== hand) assert.ok(Math.abs(piece.sx / body.sx - 0.304) < 0.0001, label + ' sleeve length');
    const pose = matrix(piece);
    Mat4.multiply(pose, local, pose);
    for (let j = 0; j <= 10; j++) {
      const [x, y, z] = Mat4.transformPoint(pose, 0, (length * j) / 10, 0);
      if (y > 0.78 && y < 1.43) assert.ok(Math.hypot(x / 0.269, z / 0.21) >= 1, label + ' intersects torso');
    }
  }
}

test('Number Nine cast keeps wrists and elbows clear through turns, prop work and rescues', () => {
  const c = new Composition();
  let turns = 0;
  for (const [id, script] of Object.entries(cuts)) {
    const voice = Object.keys(script.recordings)[0];
    const track = sceneTrack(id, voice === 'world' ? undefined : (voice as CampaignCommandId));
    const shots = timedPictures(track);
    for (const [i, shot] of shots.entries()) {
      const span = (shots[i + 1]?.startMs ?? track.durationMs) - shot.startMs;
      const turning = shot.art === 'w-anyone';
      const frames = turning ? 181 : 25;
      for (let j = 0; j < frames; j++) {
        c.sample(track, shots, shot.startMs + (span * j) / frames, false, direct);
        for (const [index, body] of c.objects.entries()) {
          if (!/^nine\w+Body$/.test(body.model)) continue;
          const label = shot.art + ' ' + body.model + ' frame ' + j;
          if (turning && body.model === 'nineDriverBody') turns++;
          // The actor emits two chains in order, each followed by its glove.
          for (const offset of [5, 11]) {
            const indexOfArm = index + offset;
            const sleeve = c.objects[indexOfArm];
            assert.equal(sleeve.model, body.model.replace(/Body$/, 'Arm'), label);
            armClearance(body, sleeve, c.objects[indexOfArm + 1], c.objects[indexOfArm + 2], label);
          }
        }
      }
    }
  }
  assert.equal(turns, 181);
});

test('the window travels with the tram and the boy stands on the seat through the bend', () => {
  const c = new Composition(),
    track = sceneTrack('of-02-municipal-pool'),
    shots = timedPictures(track);
  for (let t = 0; t < track.durationMs; t += 147) {
    c.sample(track, shots, t, false, direct);
    const car = c.objects.find((o) => o.model === 'nineTram')!;
    const local = Mat4.create();
    Mat4.invert(local, matrix(car));
    for (const name of ['nineBoyHand', 'nineFarPalm', 'nineBoot']) {
      const part = c.objects.find((o) => o.model === name)!;
      const [, height, z] = Mat4.transformPoint(local, part.x, part.y, part.z);
      if (name === 'nineBoot') assert.ok(Math.abs(height - 0.11 * part.sx - 1.105) < 0.001, c.art);
      else assert.ok(Math.abs(z + 1.36) < 0.001, c.art);
    }
  }
});

test('launchpad poses stay continuous at ignition, separation and arbitrary playback seeks', () => {
  const site: StoryLaunch = { mode: 'flight', x: -0.429, y: 0.13, z: -14.769, age: 0, scale: 2.2 };
  const at = launchPose(site).rocket;
  const parked = parkedStackPose(site.x, site.y, site.z, site.scale);
  for (const kind of ['ship', 'booster'] as const) assert.ok(Math.abs(parked[kind].y - at[kind].y) < 1e-6);
  const origin = [139, 4.5, 192];
  for (const age of [1.1, 4.1, 5.7, 2.2, 0]) {
    const sample = { ...site, age };
    const pose = launchPose(sample).rocket;
    const placed = launchPose(sample, origin).rocket;
    for (const stage of ['ship', 'booster'] as const) {
      for (const [i, axis] of (['x', 'y', 'z'] as const).entries()) {
        assert.ok(Math.abs(placed[stage][axis] - origin[i] - pose[stage][axis]) < 1e-6);
      }
    }
    if (age > 4.8) assert.ok(placed.ship.y > placed.booster.y + 4 * site.scale);
  }
  const stage = {} as RenderSimulationLike;
  const shot = new Composition();
  stageLaunches(stage, [site], origin, shot.effects, 'ironbloom');
  assert.equal(stage.buildings?.[0].type, 'launchpad');
  assert.ok(stage.orbitalSats?.[0].launchingRockets?.[0].ship?.visible);
  assert.ok(shot.effects.some((e) => e.kind === 'smoke'));
  stageLaunches(stage, [], origin, [], 'ironbloom');
  assert.deepEqual([stage.buildings, stage.orbitalSats], [[], []]);
  const live = { tick: 0 } as RenderSimulationLike;
  stageLaunches(live, [site], origin, [], 'ironbloom');
  assert.deepEqual(live, { tick: 0 });
});

test('the press stays assembled and leaves one impression only after contact, even on rewind', () => {
  const stage = new Composition();
  const recording = sceneTrack('of-05-five-waiting-vehicles'),
    shots = timedPictures(recording);
  const stamp = shots.findIndex((c) => c.art === 'w-stamped');
  const from = shots[stamp].startMs,
    length = shots[stamp + 1].startMs - from;
  for (const u of [0.1, 0.541, 0.87, 0.18]) {
    stage.sample(recording, shots, from + length * u, false, direct);
    const parts = new Map(stage.objects.map((p) => [p.model, p]));
    const die = parts.get('nineDie')!,
      press = parts.get('ninePress')!,
      box = parts.get('kiteCase')!;
    assert.equal(die.x, box.x);
    assert.equal(die.z, box.z);
    assert.ok(die.y >= press.y && die.y <= press.y + 0.33001);
    assert.equal(die.y === box.y, u === 0.541);
    assert.equal(parts.has('nineSeal'), u > 0.53);
    assert.equal(
      [...parts.keys()].some((name) => /Hand|Palm|Claw/.test(name)),
      false
    );
  }
});

test('the swing’s fixed pivots, rope grips and seat travel together', () => {
  const stage = new Composition();
  for (let i = 0; i < 101; i++) {
    stage.objects.length = 0;
    const angle = 0.56 * Math.cos(i / 11);
    const scale = i % 2 ? 1 : 0.63;
    kiteSwing(stage, 1.5, 3, -2, angle, scale);
    const ropes = stage.objects.filter((o) => o.model === 'kiteRope');
    const seat = stage.objects.find((o) => o.model === 'kiteSeat')!;
    assert.equal(ropes.length, 2);
    ropes.forEach((rope, j) => {
      const at = matrix(rope);
      const [, top, z] = Mat4.transformPoint(at, 0, 2.452, 0);
      assert.ok(Math.abs(top - 3 - 3.486 * scale) < 1e-5 && Math.abs(z + 2) < 1e-5);
      assert.equal(seat.y, rope.y);
      const hand = stage.objects.find((o) => o.model === (j ? 'nineFarPalm' : 'nineGirlHand'))!;
      const [gx, gy, gz] = Mat4.transformPoint(at, 0, 0.424, 0);
      assert.ok(Math.hypot(hand.x - gx, hand.y - gy, hand.z - gz) < 1e-5);
    });
  }
});

test('the pre-Fracture world uses the orbital surface, towers and city materials, without exposed strata or ejecta', () => {
  const { vertices, indices } = buildIntactVesper();
  const kinds = new Set<number>();
  let min = Infinity,
    max = -Infinity;
  for (let j = 0; j < vertices.length; j += VERTEX_STRIDE) {
    kinds.add(vertices[j + 11]);
    if (vertices[j + 11] !== -7) continue;
    min = Math.min(min, vertices[j + 1]);
    max = Math.max(max, vertices[j + 1]);
  }
  assert.deepEqual(kinds, new Set([-7, -9, -11]));
  assert.ok(max > 832 && min < -832 && indices.length > 0);
  const stage = new Composition(),
    track = sceneTrack('of-06-intact-vesper-two-notes'),
    shots = timedPictures(track);
  stage.sample(track, shots, track.durationMs - 2, false, direct);
  assert.ok(stage.vesper);
  stage.sample(track, shots, 0, false, direct);
  assert.equal(stage.vesper, null);
});

test('of-04 ticket gate lifts its crossbar clear before the ticket slides forward', () => {
  const stage = new Composition();
  const track = sceneTrack('of-04-anyone-for-the-baths');
  const shots = timedPictures(track);
  const idx = shots.findIndex((s) => s.art === 'nine-ticket');
  assert.ok(idx >= 0);
  const start = shots[idx].startMs;
  const span = (shots[idx + 1]?.startMs ?? track.durationMs) - start;
  let initialCrossbarY = 0;
  let maxTicketZ = -Infinity;
  for (let i = 0; i <= 20; i++) {
    const u = i / 20;
    stage.sample(track, shots, start + span * u, false, direct);
    const crossbar = stage.objects.find((o) => o.model === 'nineTicketHead')!;
    const ticket = stage.objects.find((o) => o.model === 'nineTicket')!;
    assert.ok(crossbar && ticket);
    if (i === 0) initialCrossbarY = crossbar.y;
    maxTicketZ = Math.max(maxTicketZ, ticket.z);
    if (ticket.z > 0.1) {
      assert.ok(
        crossbar.y > initialCrossbarY + 0.1,
        `crossbar (${crossbar.y.toFixed(3)}) must clear before ticket slides (z=${ticket.z.toFixed(3)}) at u=${u}`
      );
    }
  }
  assert.ok(maxTicketZ > 0.35);
});

test('of-01 mirror keeps the red bathing cap atop the raised mirror and the camera clear of the driver torso', () => {
  const stage = new Composition();
  const camera = new StoryCamera();
  const track = sceneTrack('of-01-red-bathing-cap');
  const shots = timedPictures(track);
  const idx = shots.findIndex((s) => s.art === 'nine-mirror');
  assert.ok(idx >= 0);
  const start = shots[idx].startMs;
  const span = (shots[idx + 1]?.startMs ?? track.durationMs) - start;
  for (let i = 0; i < 20; i++) {
    const u = i / 20;
    stage.sample(track, shots, start + span * u, false, direct);
    camera.lookAt(stage.lens, 0, 0, 0);
    const body = stage.objects.find((o) => o.model === 'nineDriverBody')!;
    assert.ok(body);
    const inv = Mat4.create();
    Mat4.invert(inv, matrix(body));
    const [ex, ey, ez] = Mat4.transformPoint(inv, camera.eye[0], camera.eye[1], camera.eye[2]);
    if (ey > 0.78 && ey < 1.65) {
      assert.ok(Math.hypot(ex / 0.3, ez / 0.24) >= 1, `camera intersects driver torso at u=${u}`);
    }
    if (i === 19) {
      const cap = stage.objects.find((o) => o.model === 'nineCap')!;
      const mirror = stage.objects.find((o) => o.model === 'nineMirror')!;
      assert.ok(cap && mirror);
      assert.ok(cap.y > mirror.y + 0.3, `cap (${cap.y.toFixed(3)}) should drape atop mirror (${mirror.y.toFixed(3)})`);
    }
  }
});

test('story staging clears protruding cliffs under last-lift sets without mutating the source map', () => {
  const rawBefore = loadLastLiftCampaignMap('ironbloom');
  const countCliffs = (biomes: Uint8Array) => {
    let n = 0;
    for (let i = 0; i < biomes.length; i++) if (biomes[i] === BIOME.CLIFF) n++;
    return n;
  };
  const beforeCliffs = countCliffs(rawBefore.biomes);
  const loc = loadLocation('last-lift-ironbloom', 'ironbloom');
  const [ox, , oz] = loc.origin;
  const size = loc.map.size ?? Math.round(Math.sqrt(loc.map.biomes!.length));
  const minTx = Math.max(0, Math.floor((ox - 32) / TILE_SIZE));
  const maxTx = Math.min(size - 1, Math.ceil((ox + 32) / TILE_SIZE));
  const minTz = Math.max(0, Math.floor((oz - 28) / TILE_SIZE));
  const maxTz = Math.min(size - 1, Math.ceil((oz + 28) / TILE_SIZE));
  for (let tz = minTz; tz <= maxTz; tz++) {
    for (let tx = minTx; tx <= maxTx; tx++) {
      const idx = tz * size + tx;
      assert.notEqual(loc.map.biomes![idx], BIOME.CLIFF, `cliff left on stage at (${tx},${tz})`);
      assert.ok(loc.map.heights![idx] <= 1.5, `stage height ${loc.map.heights![idx]} exceeds 1.5 at (${tx},${tz})`);
    }
  }
  assert.equal(countCliffs(loadLastLiftCampaignMap('ironbloom').biomes), beforeCliffs);
});

test('b3-03 rooftop rescue maintains continuous hand-to-hand clasps across fast and slow voices', () => {
  const stage = new Composition();
  const minPairDist = (a: StoryObject[], b: StoryObject[]) => {
    let best = Infinity;
    for (const ha of a) {
      for (const hb of b) {
        best = Math.min(best, Math.hypot(ha.x - hb.x, ha.y - hb.y, ha.z - hb.z));
      }
    }
    return best;
  };
  const handsOf = (objects: StoryObject[], bodyModel: string) => {
    const idx = objects.findIndex((o) => o.model === bodyModel);
    assert.ok(idx >= 0, `missing ${bodyModel}`);
    return [objects[idx + 7], objects[idx + 13]];
  };
  for (const voice of ['chitin', 'aurelia'] as const) {
    const track = sceneTrack('b3-03-baths-testimony', voice);
    const shots = timedPictures(track);
    const idx = shots.findIndex((s) => s.art === 'w-roofs');
    assert.ok(idx >= 0);
    const start = shots[idx].startMs;
    const span = (shots[idx + 1]?.startMs ?? track.durationMs) - start;
    for (let i = 1; i <= 19; i++) {
      const u = i / 20;
      stage.sample(track, shots, start + span * u, false, direct);
      const driverHands = handsOf(stage.objects, 'nineDriverBody');
      const daughterHands = handsOf(stage.objects, 'nineDaughterBody');
      const porterHands = handsOf(stage.objects, 'ninePorterBody');
      const girlHands = handsOf(stage.objects, 'nineGirlBody');
      assert.ok(minPairDist(driverHands, daughterHands) < 0.02, `${voice} driver/daughter clasp broke at u=${u}`);
      assert.ok(minPairDist(porterHands, girlHands) < 0.02, `${voice} porter/girl clasp broke at u=${u}`);
    }
  }
});

test('after-aurelia-children coin slot keeps Orris hands clear outside the booth wall while the coin enters', () => {
  const stage = new Composition();
  const track = sceneTrack('after-aurelia-children', 'aurelia');
  const shots = timedPictures(track);
  const idx = shots.findIndex((s) => s.art === 'z-kite-line');
  assert.ok(idx >= 0);
  const start = shots[idx].startMs;
  const span = (shots[idx + 1]?.startMs ?? track.durationMs) - start;
  let minCoinX = Infinity;
  let maxCoinX = -Infinity;
  for (let i = 0; i < 24; i++) {
    const u = i / 24;
    stage.sample(track, shots, start + span * u, false, direct);
    const coin = stage.objects.find((o) => o.model === 'auFilm_coin')!;
    assert.ok(coin, `missing auFilm_coin at u=${u}`);
    minCoinX = Math.min(minCoinX, coin.x);
    maxCoinX = Math.max(maxCoinX, coin.x);
    for (const hand of stage.objects.filter((o) => o.model === 'auFilm_hand')) {
      assert.ok(hand.x > -0.26, `Orris hand (x=${hand.x.toFixed(3)}) penetrated booth wall at u=${u}`);
    }
  }
  assert.ok(maxCoinX > 0 && minCoinX < -0.3, `coin x range [${minCoinX.toFixed(3)}, ${maxCoinX.toFixed(3)}]`);
});

test('after-hospital preserves Tack post-bearing one-leg and two-tools silhouette across every shot', () => {
  const stage = new Composition();
  const track = sceneTrack('after-hospital', 'ironbloom');
  const shots = timedPictures(track);
  for (const art of ['z-vent', 'z-heist', 'z-wake', 'z-grounded']) {
    const idx = shots.findIndex((s) => s.art === art);
    assert.ok(idx >= 0, `missing shot ${art}`);
    const start = shots[idx].startMs;
    const span = (shots[idx + 1]?.startMs ?? track.durationMs) - start;
    stage.sample(track, shots, start + span * 0.5, false, direct);
    const models = stage.objects.map((o) => o.model);
    assert.ok(models.includes('ibFilm_wires'), `${art} missing ibFilm_wires`);
    assert.ok(models.includes('unit:ironbloom:engineer:legRearR'), `${art} missing remaining rear-right leg`);
    for (const forbidden of [
      'unit:ironbloom:engineer:legFrontL',
      'unit:ironbloom:engineer:legFrontR',
      'unit:ironbloom:engineer:legRearL',
    ]) {
      assert.equal(models.includes(forbidden), false, `${art} must not emit ${forbidden} on post-bearing Tack`);
    }
  }
});
