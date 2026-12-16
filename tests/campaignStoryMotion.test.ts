import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { buildIntactVesper } from '../src/engine/render/homeworld.js';
import { VERTEX_STRIDE } from '../src/engine/meshBuilder.js';
import { kiteSwing } from '../src/engine/render/story/prologue.js';
import { Mat4 } from '../src/engine/math.js';
import { Composition, type StoryObject } from '../src/engine/render/story/compose.js';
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
