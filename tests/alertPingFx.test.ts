import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { ALERT_PING, fxDronesAndTrafficMethods } from '../src/engine/render/fxDronesAndTraffic.js';

type PingCtx = ThisParameterType<typeof fxDronesAndTrafficMethods._pushAlertPingsFx>;
type PingSim = Parameters<typeof fxDronesAndTrafficMethods._pushAlertPingsFx>[0];

test('alert pings draw one small, dim ring with a short beam and a small dot', () => {
  const rings: Array<{ radius: number; alpha: number; emissive: number }> = [];
  const beams: Array<{ height: number; halfW: number; alpha: number; emissive: number }> = [];
  const dots: Array<{ y: number; size: number; alpha: number; emissive: number }> = [];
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
  const sim = {
    alertPings: [
      { kind: 'attack', x: 10, z: 10, life: 3 },
      { kind: 'unit_attack', x: 20, z: 10, life: 3 },
      { kind: 'info', x: 30, z: 10, life: 3 },
      { kind: 'superweapon', x: 40, z: 10, life: 3 },
    ],
  } as unknown as PingSim;
  const bounds = { minX: -100, maxX: 100, minZ: -100, maxZ: 100 };
  const frames = 200;
  for (let f = 0; f < frames; f++) {
    fxDronesAndTrafficMethods._pushAlertPingsFx.call(ctx, sim, {} as never, f * 0.013, bounds);
  }

  assert.equal(rings.length, frames * 4, 'one ring per ping each frame');
  assert.equal(beams.length, frames * 4, 'one beam per ping each frame');
  assert.equal(dots.length, frames * 4, 'one dot per ping each frame');
  const max = <T>(list: T[], pick: (v: T) => number) => Math.max(...list.map(pick));
  assert.ok(max(rings, (r) => r.radius) <= ALERT_PING.ringMaxRadius + 1e-6, 'the ring stops at its max radius');
  assert.ok(ALERT_PING.ringMaxRadius <= 3.0, 'the ring grows to about half its old 5.6 radius');
  assert.ok(max(rings, (r) => r.alpha) <= 0.6, 'the ring is translucent');
  assert.ok(max(beams, (b) => b.height) <= 5, 'the beam is under half its old height');
  assert.ok(max(beams, (b) => b.halfW) <= 0.09, 'the beam is thin');
  assert.ok(max(beams, (b) => b.alpha) <= 0.25, 'the beam is faint');
  assert.ok(max(dots, (d) => d.size) <= 0.5, 'the dot is half its old size');
  assert.ok(max(dots, (d) => d.alpha) <= 0.7, 'the dot is dim');
  for (const e of [...rings, ...beams, ...dots]) assert.ok(e.emissive <= 1.45, 'pings glow less than before');
});
