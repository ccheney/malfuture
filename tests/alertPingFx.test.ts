import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { ALERT_PING, fxDronesAndTrafficMethods } from '../src/engine/render/fxDronesAndTraffic.js';

type PingCtx = ThisParameterType<typeof fxDronesAndTrafficMethods._pushAlertPingsFx>;
type PingSim = Parameters<typeof fxDronesAndTrafficMethods._pushAlertPingsFx>[0];
type Ring = { radius: number; alpha: number; emissive: number };
type Beam = { height: number; halfW: number; alpha: number; emissive: number };
type Dot = { y: number; size: number; alpha: number; emissive: number };
type Ping = { kind: string; x: number; z: number; life: number };

const FRAMES = 200;

/** Draws the given pings for FRAMES frames and returns every ring, beam and dot pushed. */
function drawPings(alertPings: Ping[]): { rings: Ring[]; beams: Beam[]; dots: Dot[] } {
  const rings: Ring[] = [];
  const beams: Beam[] = [];
  const dots: Dot[] = [];
  const ctx = {
    sampleTerrainHeight: () => 0,
    _pushFxQuadRaw: (...a: number[]) => {
      rings.push({ radius: (a[3] - a[0]) / 2, alpha: a[16], emissive: a[15] });
    },
    _pushVerticalColumn: (
      _x: number,
      _y: number,
      _z: number,
      height: number,
      halfW: number,
      _camera: unknown,
      _col: unknown,
      emissive: number,
      alpha: number
    ) => {
      beams.push({ height, halfW, alpha, emissive });
    },
    _pushBillboardQuad: (
      _x: number,
      y: number,
      _z: number,
      w: number,
      _h: number,
      _camera: unknown,
      _col: unknown,
      emissive: number,
      alpha: number
    ) => {
      dots.push({ y, size: w, alpha, emissive });
    },
  } as unknown as PingCtx;
  const sim = { alertPings } as unknown as PingSim;
  const bounds = { minX: -100, maxX: 100, minZ: -100, maxZ: 100 };
  for (let f = 0; f < FRAMES; f++) {
    fxDronesAndTrafficMethods._pushAlertPingsFx.call(ctx, sim, {} as never, f * 0.013, bounds);
  }
  return { rings, beams, dots };
}

const max = <T>(list: T[], pick: (v: T) => number) => Math.max(...list.map(pick));
const min = <T>(list: T[], pick: (v: T) => number) => Math.min(...list.map(pick));

test('alert pings draw one small, dim ring with a short beam and a small dot', () => {
  const { rings, beams, dots } = drawPings([
    { kind: 'attack', x: 10, z: 10, life: 3 },
    { kind: 'unit_attack', x: 20, z: 10, life: 3 },
    { kind: 'info', x: 30, z: 10, life: 3 },
    { kind: 'superweapon', x: 40, z: 10, life: 3 },
    { kind: 'attack', x: 50, z: 10, life: 0 },
    { kind: 'info', x: 60, z: 10, life: -1 },
  ]);

  assert.equal(rings.length, FRAMES * 4, 'one ring per live ping each frame, none for spent pings');
  assert.equal(beams.length, FRAMES * 4, 'one beam per live ping each frame, none for spent pings');
  assert.equal(dots.length, FRAMES * 4, 'one dot per live ping each frame, none for spent pings');

  assert.ok(max(rings, (r) => r.radius) <= ALERT_PING.ringMaxRadius + 1e-6, 'the ring stops at its max radius');
  assert.ok(max(rings, (r) => r.radius) >= 2, 'the ring grows wide enough to see');
  assert.ok(ALERT_PING.ringMaxRadius <= 3.0, 'the ring grows to about half its old 5.6 radius');
  assert.ok(max(rings, (r) => r.alpha) <= 0.55 + 1e-6, 'the ring is translucent');
  assert.ok(max(rings, (r) => r.alpha) > 0.1, 'the ring is visible');
  assert.ok(max(beams, (b) => b.height) <= 4.75, 'the beam is under half its old 9.5 height');
  assert.ok(min(beams, (b) => b.height) >= 3, 'the beam is tall enough to see');
  assert.ok(max(beams, (b) => b.halfW) <= 0.08 + 1e-6, 'the beam is thin');
  assert.ok(min(beams, (b) => b.halfW) > 0, 'the beam has width');
  assert.ok(max(beams, (b) => b.alpha) <= 0.24 + 1e-6, 'the beam is faint');
  assert.ok(min(beams, (b) => b.alpha) > 0.1, 'the beam is visible');
  assert.ok(max(dots, (d) => d.size) <= 0.45 + 1e-6, 'the dot is under half its old 0.95 size');
  assert.ok(max(dots, (d) => d.size) >= 0.3, 'the dot is big enough to see');
  assert.ok(max(dots, (d) => d.alpha) <= 0.65 + 1e-6, 'the dot is dim');
  assert.ok(min(dots, (d) => d.alpha) > 0.1, 'the dot is visible');
  for (const e of [...rings, ...beams, ...dots]) {
    assert.ok(e.emissive <= 1.4 + 1e-6, 'pings glow less than before');
    assert.ok(e.emissive > 0, 'pings still glow');
  }
});

test('an alert ping fades out over its last second of life', () => {
  const full = drawPings([{ kind: 'attack', x: 10, z: 10, life: 3 }]);
  const fading = drawPings([{ kind: 'attack', x: 10, z: 10, life: 0.5 }]);

  assert.equal(fading.rings.length, FRAMES, 'a fading ping still draws its ring');
  assert.equal(fading.beams.length, FRAMES, 'a fading ping still draws its beam');
  assert.equal(fading.dots.length, FRAMES, 'a fading ping still draws its dot');
  for (let f = 0; f < FRAMES; f++) {
    assert.ok(fading.rings[f].alpha <= full.rings[f].alpha * 0.5 + 1e-6, 'the ring fades with the ping');
    assert.ok(fading.beams[f].alpha <= full.beams[f].alpha * 0.5 + 1e-6, 'the beam fades with the ping');
    assert.ok(fading.dots[f].alpha <= full.dots[f].alpha * 0.5 + 1e-6, 'the dot fades with the ping');
  }
  assert.ok(max(fading.beams, (b) => b.alpha) > 0, 'a fading ping is still visible');
  assert.ok(max(fading.dots, (d) => d.alpha) > 0, 'a fading ping is still visible');
});
