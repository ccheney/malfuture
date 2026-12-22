import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { buildIntactVesper } from '../src/engine/render/homeworld.js';
import { VERTEX_STRIDE } from '../src/engine/meshBuilder.js';
import { kiteSwing } from '../src/engine/render/story/prologue.js';
import { Mat4, TILE_SIZE } from '../src/engine/math.js';
import { BIOME } from '../src/game/map/constants.js';
import { loadLastLiftCampaignMap } from '../src/game/campaign/content/index.js';
import { loadLocation } from '../src/engine/render/story/locations.js';
import { Composition, STORY_BOX, STORY_GLOW, type StoryObject } from '../src/engine/render/story/compose.js';
import { StoryCamera } from '../src/engine/render/story/camera.js';
import { direct } from '../src/engine/render/story/direction.js';
import { launchPose, stageLaunches, type StoryLaunch } from '../src/engine/render/story/launch.js';
import { parkedStackPose } from '../src/game/launchpadStack.js';
import { sceneTrack } from '../src/game/campaign/broadcasts/recordings.js';
import cuts from '../src/game/campaign/broadcasts/sceneCuts.json';
import type { CampaignCommandId } from '../src/game/campaign/types.js';
import { timedPictures } from '../src/ui/campaignPictures.js';
import type { RenderSimulationLike } from '../src/engine/render/programsAndBuffers.js';
import { createCampaignProps } from '../src/assets/campaign/props.js';
import { prologueModels } from '../src/assets/campaign/story/prologue.js';
import type { ModelMap } from '../src/assets/models.js';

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

function locateShotWindow(sceneId: string, art: string, voice?: CampaignCommandId) {
  const track = sceneTrack(sceneId, voice);
  const shots = timedPictures(track);
  const idx = shots.findIndex((s) => s.art === art);
  assert.ok(idx >= 0, `missing shot ${sceneId}/${art}`);
  const start = shots[idx].startMs;
  const span = (shots[idx + 1]?.startMs ?? track.durationMs) - start;
  return { track, shots, start, span };
}

test('of-01 nine-chair camera stays inside the tram hull so the exterior wall never blocks the lowering chair', () => {
  const stage = new Composition();
  const camera = new StoryCamera();
  const { track, shots, start, span } = locateShotWindow('of-01-red-bathing-cap', 'nine-chair');
  for (let i = 0; i <= 16; i++) {
    stage.sample(track, shots, start + (span * i) / 16, false, direct);
    camera.lookAt(stage.lens, 0, 0, 0);
    assert.ok(
      Math.abs(camera.eye[2]) < 1.25,
      `nine-chair camera eye z=${camera.eye[2].toFixed(3)} escaped tram hull (|z|<1.25) at step ${i}`
    );
  }
});

test('twelve-days anchors signalman crystals to the body/arm and keeps w-claims frontier bar non-coplanar', () => {
  const stage = new Composition();
  const track = sceneTrack('twelve-days');
  const shots = timedPictures(track);
  for (const art of ['p-signal', 'w-syllable']) {
    const idx = shots.findIndex((s) => s.art === art);
    assert.ok(idx >= 0, `missing ${art}`);
    const start = shots[idx].startMs;
    const span = (shots[idx + 1]?.startMs ?? track.durationMs) - start;
    stage.sample(track, shots, start + span * 0.92, false, direct);
    const crystals = stage.objects.filter((o) => o.model === 'voltaic' && o.y > 0.25);
    assert.ok(crystals.length >= 5, `${art} expected anchored body crystals, got ${crystals.length}`);
    for (const c of crystals) {
      assert.ok(
        c.x >= -0.85 && c.x <= 0.45 && c.z >= -0.35 && c.z <= 0.45,
        `${art} crystal at (${c.x.toFixed(2)}, ${c.y.toFixed(2)}, ${c.z.toFixed(2)}) drifted off signalman`
      );
    }
  }
  const claimsIdx = shots.findIndex((s) => s.art === 'w-claims');
  assert.ok(claimsIdx >= 0);
  const cStart = shots[claimsIdx].startMs;
  const cSpan = (shots[claimsIdx + 1]?.startMs ?? track.durationMs) - cStart;
  stage.sample(track, shots, cStart + cSpan * 0.5, false, direct);
  const tops = (b: { y: number; sy: number }) => b.y + b.sy * 0.5;
  const boxes = stage.objects.filter((o) => o.model === STORY_BOX || o.model === STORY_GLOW);
  const frontierBoxes = boxes.filter((b) => Math.abs(b.sy - 0.018) < 1e-4 && Math.abs(b.sx - 0.045) < 1e-4);
  const markerPads = boxes.filter((b) => Math.abs(b.sy - 0.014) < 1e-4 && Math.abs(b.sx - 0.44) < 1e-4);
  assert.equal(frontierBoxes.length, 5);
  assert.equal(markerPads.length, 5);
  for (const fb of frontierBoxes) {
    for (const mp of markerPads) {
      assert.ok(
        tops(fb) - tops(mp) >= 0.01,
        `w-claims frontier top (${tops(fb).toFixed(4)}) too close to faction pad (${tops(mp).toFixed(4)})`
      );
    }
  }
});

test('campaign exchange plate props separate deck course and center turntable drum top faces against 24-bit Z-fighting', () => {
  const props = createCampaignProps();
  for (const id of ['campaign_plate_idle', 'campaign_plate_armed', 'campaign_plate_handover'] as const) {
    const mesh = props[id].mesh;
    assert.ok(mesh, `missing mesh for ${id}`);
    const v = mesh.vertices;
    const idx = mesh.indices;
    const upTris: Array<{ y: number; minX: number; maxX: number; minZ: number; maxZ: number; col: string }> = [];
    for (let i = 0; i < idx.length; i += 3) {
      const a = idx[i] * VERTEX_STRIDE,
        b = idx[i + 1] * VERTEX_STRIDE,
        c = idx[i + 2] * VERTEX_STRIDE;
      const ny = (v[a + 4] + v[b + 4] + v[c + 4]) / 3;
      if (ny < 0.98) continue;
      const y = (v[a + 1] + v[b + 1] + v[c + 1]) / 3;
      const col = `${Math.round(v[a + 8] * 100)},${Math.round(v[a + 9] * 100)},${Math.round(v[a + 10] * 100)}`;
      upTris.push({
        y,
        minX: Math.min(v[a], v[b], v[c]),
        maxX: Math.max(v[a], v[b], v[c]),
        minZ: Math.min(v[a + 2], v[b + 2], v[c + 2]),
        maxZ: Math.max(v[a + 2], v[b + 2], v[c + 2]),
        col,
      });
    }
    for (let i = 0; i < upTris.length; i++) {
      for (let j = i + 1; j < upTris.length; j++) {
        const t1 = upTris[i],
          t2 = upTris[j];
        if (t1.col === t2.col) continue;
        const overlapX = t1.maxX > t2.minX + 0.005 && t2.maxX > t1.minX + 0.005;
        const overlapZ = t1.maxZ > t2.minZ + 0.005 && t2.maxZ > t1.minZ + 0.005;
        if (overlapX && overlapZ) {
          assert.ok(
            Math.abs(t1.y - t2.y) >= 0.005,
            `${id} has coplanar top faces at y=${t1.y.toFixed(4)} vs ${t2.y.toFixed(4)} (${t1.col} vs ${t2.col})`
          );
        }
      }
    }
  }
});

test('ironbloom desk blotter and lift-rustborn-1 unspool pad keep stacked horizontal box top faces separated', () => {
  const stage = new Composition();
  const checkNonCoplanarTops = (sceneId: string, voice: CampaignCommandId, art: string) => {
    const track = sceneTrack(sceneId, voice);
    const shots = timedPictures(track);
    const idx = shots.findIndex((s) => s.art === art);
    assert.ok(idx >= 0, `missing ${sceneId}/${art}`);
    const start = shots[idx].startMs;
    const span = (shots[idx + 1]?.startMs ?? track.durationMs) - start;
    stage.sample(track, shots, start + span * 0.5, false, direct);
    const axisBoxes = stage.objects.filter(
      (b) =>
        (b.model === STORY_BOX || b.model === STORY_GLOW) &&
        b.color &&
        Math.abs(b.yaw) < 1e-3 &&
        Math.abs(b.pitch) < 1e-3 &&
        Math.abs(b.roll) < 1e-3
    );
    for (let i = 0; i < axisBoxes.length; i++) {
      for (let j = i + 1; j < axisBoxes.length; j++) {
        const a = axisBoxes[i],
          b = axisBoxes[j];
        if (
          Math.abs(a.color![0] - b.color![0]) < 0.01 &&
          Math.abs(a.color![1] - b.color![1]) < 0.01 &&
          Math.abs(a.color![2] - b.color![2]) < 0.01
        ) {
          continue;
        }
        const ox = Math.min(a.x + a.sx * 0.5, b.x + b.sx * 0.5) - Math.max(a.x - a.sx * 0.5, b.x - b.sx * 0.5);
        const oz = Math.min(a.z + a.sz * 0.5, b.z + b.sz * 0.5) - Math.max(a.z - a.sz * 0.5, b.z - b.sz * 0.5);
        if (ox > 0.02 && oz > 0.02) {
          const topA = a.y + a.sy * 0.5;
          const topB = b.y + b.sy * 0.5;
          assert.ok(
            Math.abs(topA - topB) >= 0.002,
            `${sceneId}/${art} coplanar box tops at y=${topA.toFixed(4)} vs ${topB.toFixed(4)}`
          );
        }
      }
    }
  };
  checkNonCoplanarTops('ironbloom-07', 'ironbloom', 'pentad-order');
  checkNonCoplanarTops('lift-rustborn-1', 'rustborn', 'z-unspool');
});

test('after-pool kitchen gingham walls do not overlap coplanarly and yard-2 grate beams stay clear of the opening', () => {
  const stage = new Composition();
  const poolTrack = sceneTrack('after-pool', 'ironbloom');
  const poolShots = timedPictures(poolTrack);
  const sinkIdx = poolShots.findIndex((s) => s.art === 'z-sink');
  assert.ok(sinkIdx >= 0);
  stage.sample(poolTrack, poolShots, poolShots[sinkIdx].startMs + 500, false, direct);
  const rearGinghams = stage.objects.filter(
    (o) => o.model === 'zFilm_gingham' && Math.abs(o.yaw) < 1e-3 && Math.abs(o.pitch) < 1e-3 && o.z < -1.5
  );
  assert.equal(rearGinghams.length, 1, `expected single seamless rear gingham wall, got ${rearGinghams.length}`);

  const yardTrack = sceneTrack('yard-2', 'ironbloom');
  const yardShots = timedPictures(yardTrack);
  const grateIdx = yardShots.findIndex((s) => s.art === 'z-already-up');
  assert.ok(grateIdx >= 0);
  stage.sample(yardTrack, yardShots, yardShots[grateIdx].startMs + 500, false, direct);
  const underBeamsInGrate = stage.objects.filter(
    (o) => (o.model === STORY_BOX || o.model === STORY_GLOW) && o.y < 0.0 && Math.abs(o.x) < 1.0 && o.sz > 3.0
  );
  assert.equal(
    underBeamsInGrate.length,
    0,
    `yard-2 grate opening must not be obstructed by under-deck beams (found ${underBeamsInGrate.length})`
  );
});

test('aurelia indoor office and phone booth shots keep rain emitters outside interior enclosures', () => {
  const stage = new Composition();
  const sampleArt = (sceneId: string, art: string) => {
    const track = sceneTrack(sceneId, 'aurelia');
    const shots = timedPictures(track);
    const idx = shots.findIndex((s) => s.art === art);
    assert.ok(idx >= 0, `missing ${sceneId}/${art}`);
    stage.sample(track, shots, shots[idx].startMs + 500, false, direct);
    return stage.effects.filter((e) => e.kind === 'rain');
  };
  assert.equal(sampleArt('aurelia-01', 'a-rain').length, 0, 'aurelia-01 orbital office must not spawn indoor rain');
  for (const rain of sampleArt('aurelia-08', 'a-nature')) {
    assert.ok(rain.z + rain.size < -5.8, `aurelia-08 rain (z=${rain.z}, r=${rain.size}) leaks into office (z=-5.8)`);
  }
  for (const rain of sampleArt('after-aurelia-children', 'z-word-rain')) {
    assert.ok(
      rain.z + rain.size < -0.77,
      `after-aurelia-children rain (z=${rain.z}, r=${rain.size}) leaks inside phone booth (z=-0.77)`
    );
  }
});

test('broadcast scenes keep b3-03 dock neutral, recess w-roofs mullions, and seat b3-01 nursery LEDs proud of the gold bench rim', () => {
  const stage = new Composition();
  // 1. b3-03 w-empty-dock must never leak Chitin crystal models into historical testimony
  const b303 = sceneTrack('b3-03-baths-testimony', 'chitin');
  const b303Shots = timedPictures(b303);
  const dockIdx = b303Shots.findIndex((s) => s.art === 'w-empty-dock');
  assert.ok(dockIdx >= 0);
  stage.sample(b303, b303Shots, b303Shots[dockIdx].startMs + 500, false, direct);
  for (const obj of stage.objects) {
    assert.equal(
      obj.model.includes(':chitin:'),
      false,
      `b3-03 w-empty-dock leaked Chitin asset ${obj.model} into historical testimony`
    );
  }
  // 2. b3-03 w-roofs window mullions must sit recessed behind the parapet +Z face (no coplanar overlap)
  const roofsIdx = b303Shots.findIndex((s) => s.art === 'w-roofs');
  assert.ok(roofsIdx >= 0);
  stage.sample(b303, b303Shots, b303Shots[roofsIdx].startMs + 500, false, direct);
  const roofsBoxes = stage.objects.filter(
    (o) => (o.model === STORY_BOX || o.model === STORY_GLOW) && Math.abs(o.yaw) < 1e-3 && o.color
  );
  const parapet = roofsBoxes.find((b) => Math.abs(b.z + 1.85) < 0.02 && b.sx > 8);
  assert.ok(parapet, 'missing w-roofs parapet');
  const mullions = roofsBoxes.filter((b) => Math.abs(b.z + 1.85) < 0.06 && b.sx < 0.5 && b.sy > 1.2);
  assert.ok(mullions.length >= 2, 'missing w-roofs mullions');
  for (const m of mullions) {
    assert.ok(
      Math.abs(m.z + m.sz * 0.5 - (parapet.z + parapet.sz * 0.5)) >= 0.02,
      `w-roofs mullion +Z (${(m.z + m.sz * 0.5).toFixed(3)}) coplanar with parapet (${(parapet.z + parapet.sz * 0.5).toFixed(3)})`
    );
  }
  // 3. b3-01 w-nursery cyan LED strips sit cleanly above the gold bench rim (y=0.9245)
  const b301 = sceneTrack('b3-01-opening-exchange', 'ironbloom');
  const b301Shots = timedPictures(b301);
  const nursIdx = b301Shots.findIndex((s) => s.art === 'w-nursery');
  assert.ok(nursIdx >= 0);
  stage.sample(b301, b301Shots, b301Shots[nursIdx].startMs + 500, false, direct);
  const cyanStrips = stage.objects.filter(
    (o) =>
      o.model === STORY_GLOW && o.color && o.color[1] > 0.7 && o.color[2] > 0.7 && Math.abs(Math.abs(o.x) - 1.592) < 0.1
  );
  assert.ok(cyanStrips.length >= 2, 'missing w-nursery cyan bench LED strips');
  for (const strip of cyanStrips) {
    assert.ok(
      strip.y + strip.sy * 0.5 >= 0.94,
      `w-nursery cyan LED strip top (${(strip.y + strip.sy * 0.5).toFixed(4)}) too close to gold bench rim`
    );
  }
});

test('of-06 bell has solid double-walled bronze cavity, hammer strikes sound bow squarely, and emits no floating glow orbs', () => {
  const models: ModelMap = {};
  prologueModels(models);
  const bellMesh = models.nineBell.mesh;
  assert.ok(bellMesh, 'missing nineBell mesh');
  let inwardWallVerts = 0;
  let outwardWallVerts = 0;
  for (let i = 0; i < bellMesh.vertices.length; i += VERTEX_STRIDE) {
    const x = bellMesh.vertices[i];
    const y = bellMesh.vertices[i + 1];
    const z = bellMesh.vertices[i + 2];
    const nx = bellMesh.vertices[i + 3];
    const nz = bellMesh.vertices[i + 5];
    const r = Math.hypot(x, z);
    if (y > 0.01 && y < 0.15 && r > 0.06) {
      const radialDot = (x * nx + z * nz) / r;
      if (radialDot < -0.5) inwardWallVerts++;
      if (radialDot > 0.5) outwardWallVerts++;
    }
  }
  assert.ok(outwardWallVerts > 100, `nineBell outer wall missing (${outwardWallVerts})`);
  assert.ok(inwardWallVerts > 100, `nineBell inner cavity wall missing (${inwardWallVerts})`);

  const stage = new Composition();
  const track = sceneTrack('of-06-intact-vesper-two-notes');
  const shots = timedPictures(track);
  // Check exact mallet-to-sound-bow contact at both chimes (7.611s and 8.347s) and zero orbs
  const bellBowSurface = [4.471, 3.419, 0.558] as const;
  for (const strikeMs of [7611, 8347]) {
    stage.sample(track, shots, strikeMs, false, direct);
    const hammer = stage.objects.find((o) => o.model === 'nineBellHammer');
    assert.ok(hammer, `missing nineBellHammer at ${strikeMs}ms`);
    const tip = Mat4.transformPoint(matrix(hammer), 0.246, 0.195, 0);
    const gap = Math.hypot(tip[0] - bellBowSurface[0], tip[1] - bellBowSurface[1], tip[2] - bellBowSurface[2]);
    assert.ok(gap < 0.02, `hammer missed bell sound bow by ${gap.toFixed(4)}m at ${strikeMs}ms`);
    assert.equal(
      stage.effects.filter((e) => e.kind === 'glow').length,
      0,
      `of-06 bell strike must not emit floating glow orb at ${strikeMs}ms`
    );
  }
  // Check hammer rebounds well clear between strikes and Vesper space pullout has zero floating glow orb
  stage.sample(track, shots, 6500, false, direct);
  const restHammer = stage.objects.find((o) => o.model === 'nineBellHammer')!;
  const restTip = Mat4.transformPoint(matrix(restHammer), 0.246, 0.195, 0);
  assert.ok(bellBowSurface[0] - restTip[0] > 0.06, 'hammer should rest cocked clear of the bell');
  stage.sample(track, shots, 12100, false, direct);
  assert.equal(stage.effects.filter((e) => e.kind === 'glow').length, 0, 'Vesper space pullout must not emit glow orb');
});

test('cinematic scenes omit disembodied mid-air fill-light glow orbs and keep of-01 chair gripped by Porter', () => {
  const stage = new Composition();
  const checks: readonly [string, string, CampaignCommandId | undefined][] = [
    ['of-01-red-bathing-cap', 'nine-platform', undefined],
    ['of-05-five-waiting-vehicles', 'w-swing', undefined],
    ['lift-chitin-0', 'water-orb', 'chitin'],
    ['yard-4', 'z-two-shores', 'ironbloom'],
  ];
  for (const [sceneId, art, voice] of checks) {
    const track = sceneTrack(sceneId, voice);
    const shots = timedPictures(track);
    const idx = shots.findIndex((s) => s.art === art);
    if (idx < 0) continue;
    const mid = shots[idx].startMs + ((shots[idx + 1]?.startMs ?? track.durationMs) - shots[idx].startMs) * 0.5;
    stage.sample(track, shots, mid, false, direct);
    const bigOrbs = stage.effects.filter((e) => e.kind === 'glow' && e.size > 0.5);
    assert.equal(bigOrbs.length, 0, `${sceneId}/${art} emitted ${bigOrbs.length} disembodied mid-air glow orbs`);
  }
  // Verify Porter hands stay locked on the lowering kitchen chair rails in of-01 nine-chair
  const { track, shots, start, span } = locateShotWindow('of-01-red-bathing-cap', 'nine-chair');
  for (const frac of [0.1, 0.5, 0.9]) {
    stage.sample(track, shots, start + span * frac, false, direct);
    const chair = stage.objects.find((o) => o.model === 'nineChair')!;
    const pIdx = stage.objects.findIndex((o) => o.model === 'ninePorterBody' && Math.abs(o.x - chair.x) < 1);
    assert.ok(chair && pIdx >= 0);
    const hands = [stage.objects[pIdx + 7], stage.objects[pIdx + 13]];
    for (const h of hands) {
      const dist = Math.hypot(h.x - chair.x, h.y - (chair.y + 0.55), h.z - chair.z);
      assert.ok(dist < 0.45, `Porter hand detached from nineChair (dist=${dist.toFixed(3)}m) at frac=${frac}`);
    }
  }
});
