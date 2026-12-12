/** Camera-facing light and ink over physical wreckage. All clocks come from
 * the same authoritative event data used for the HUD and mesh pass. */
import { clamp, smoothstep } from '../math.js';
import {
  emitFxBeamRibbon,
  emitFxBillboard,
  emitFxGroundSquare,
  type SubRendererCameraLike,
  type SubRgbColor,
  type FxQuadColorRawFn,
} from './subRendererCommon.js';
import { entryPose, hullPoint, fallingRock, type Point, type Surface, type DisasterView } from './cataclysmMeshes.js';
import { fieldProgress, meteor, METEORS, vortex, VORTEX_RADIUS } from '../../game/sim/fieldDisasters.js';

const heat = [1, 0.28, 0.045],
  sun = [1, 0.65, 0.09],
  ice = [0.31, 0.89, 1],
  white = [1.1, 1.13, 1.24],
  ink = [0.07, 0.026, 0.127],
  violet = [0.58, 0.28, 1];
const tau = Math.PI * 2;
const part = (v: number) => v - Math.floor(v);
const noise = (i: number) => part(Math.sin(i * 117.33 + 17) * 31417.751);
function at(x: number, y: number, z: number): Point {
  return { x, y, z };
}
function polar(p: Point, a: number, r: number, h: number): Point {
  return at(p.x + r * Math.cos(a), p.y + h, p.z + r * Math.sin(a));
}
type Within = (x: number, z: number, pad?: number) => boolean;
export function drawCataclysm(
  raw: FxQuadColorRawFn,
  cam: SubRendererCameraLike | null,
  d: DisasterView,
  ground: Surface,
  inBounds: Within,
  visible: Within,
  acid: { x: number; z: number } | null,
  clock: number,
  still: boolean,
  solar: boolean
) {
  const puff = (
    p: Point,
    w: number,
    h: number,
    c: SubRgbColor,
    opacity: number,
    mode: number,
    age = 0,
    seed = 0,
    over = 0
  ) => {
    if (opacity > 0.008 && w > 0.005 && h > 0.005)
      emitFxBillboard(raw, p.x, p.y, p.z, w, h, cam, c, 0, opacity, mode, over, age, seed);
  };
  const streak = (a: Point, b: Point, w: number, c: SubRgbColor, opacity: number, mode = 0, over = 0) => {
    if (opacity > 0.008 && w > 0.002)
      emitFxBeamRibbon(raw, a.x, a.y, a.z, b.x, b.y, b.z, w, cam, c, 0, opacity, mode, over);
  };
  const warn = (p: Point, r: number, t: number, c: SubRgbColor) => {
    emitFxGroundSquare(raw, p.x, p.y, p.z, r * 1.19, c, 0, 0.29 + 0.18 * t, 85, 1, clock * 0.59, p.z);
    for (let i = 0; i < 7; i++) {
      const a = (i * tau) / 7 + 0.31;
      const outer = polar(p, a, r, 0.05),
        inner = polar(p, a, r * (0.83 - 0.12 * t), 0.06);
      streak(polar(outer, a - 1.57, r * 0.075, 0), inner, r * 0.012, c, 0.89, 0, 1);
      streak(polar(outer, a + 1.57, r * 0.075, 0), inner, r * 0.012, c, 0.89, 0, 1);
    }
  };
  const entry = d.warningReticle;
  if (entry && inBounds(entry.wx, entry.wz, 64)) {
    const p = at(entry.wx, ground(entry.wx, entry.wz) + 0.2, entry.wz);
    const a = entry.corridorStart;
    warn(p, 22, 1 - entry.timeLeft / entry.duration, heat);
    if (a)
      for (let i = 0; i < 13; i++) {
        const f = part(i / 13 - clock * 0.38);
        const point = (k: number) =>
          at(p.x + (a.x - p.x) * k * 0.33, p.y + (a.y - p.y) * k * 0.33, p.z + (a.z - p.z) * k * 0.33);
        streak(point(f), point(f + 0.045), 0.21, i % 2 ? heat : sun, 0.92 * (1 - f * f), 0, 1);
      }
  }
  if (d.freighterPos) {
    const f = entryPose(d.freighterPos, ground, still);
    if (inBounds(f.x, f.z, 135)) {
      const t = clock;
      for (const side of [-1, 1]) {
        // Plumes emerge from individual exhaust bells. Damaged engines splutter out of phase.
        for (const [i, x] of [1.01, 2.72, 3.89].entries()) {
          const z = [-7.54, -7.36, -6.81][i],
            y = [-0.04, 0.1, -0.1][i],
            scale = i === 2 ? 0.48 : 1;
          const o = hullPoint(f, side * x, y, z),
            length = scale * (6.4 + 1.9 * Math.sin(t * 9 + side * 5 + i * 11));
          const col = side < 0 && i === 1 ? heat : ice;
          streak(hullPoint(f, x * side, y, z - length), o, 4.7 * scale, col, 0.87, 84);
          puff(o, 5 * scale, 5 * scale, col, 0.67, 1);
        }
        for (let j = 0; j < 10; j++) {
          const x = side * (0.41 + j * 0.455),
            z = 8.1 - Math.abs(x) * 1.96;
          const tip = hullPoint(f, x, -0.057, z);
          const tail = hullPoint(f, x * 1.28, -0.28, z - (3.6 + noise(j + side) * 4.9 + Math.sin(j * 31 + t * 8.8)));
          streak(tail, tip, 1.77, heat, 0.86, 84);
          streak(hullPoint(f, x * 1.14, -0.16, z - 2.04), tip, 0.42, sun, 0.92);
          const phase = part(t * (0.7 + 0.1 * side) + j * 0.319);
          puff(
            hullPoint(f, x * (1 + phase * 0.33), 0.33 + phase * 1.9, z - phase * 9),
            3 + phase * 3,
            2.9 + phase * 3.4,
            heat,
            (1 - phase) * 0.89,
            80,
            phase,
            j * 0.66
          );
        }
      }
    }
  }
  // Only one leading ground front is needed for each simultaneous pair of shocks.
  for (const wave of d.shockwaves ?? []) {
    if (wave.maxRadius === 44 || !inBounds(wave.x, wave.z, wave.maxRadius + 8)) continue;
    const p = at(wave.x, wave.y, wave.z),
      a = clamp(1 - wave.life / wave.maxLife, 0, 1),
      s = wave.maxRadius / 56;
    const rad = wave.maxRadius * Math.sqrt(a);
    emitFxGroundSquare(raw, p.x, p.y + 0.22, p.z, rad * 1.16, heat, 0, (1 - a) * 0.88, 41, 0, a, wave.id);
    if (!still)
      for (let i = 0; i < 26; i++) {
        const g = (tau * i) / 26 + noise(i) * 0.086,
          r = rad * (0.8 + 0.24 * noise(i - 7)),
          rise = Math.sin(Math.PI * a);
        const foot = polar(p, g, r, 0.9 + rise * (2 + 4 * noise(i * 0.22)));
        puff(foot, s * 8.6, s * (3.6 + rise * 5), heat, (1 - a) * 0.91, 80, 0.31 + 0.62 * a, i * 1.62);
        const u = clamp(a * (1.33 + 0.69 * noise(i + 5)), 0, 1);
        const arc = (t: number) =>
          polar(p, g, r * (0.44 + t * 0.35), s * (2 + t * (1 - t) * (72 + noise(i * 0.37) * 63)));
        if (u < 1) streak(arc(Math.max(0, u - 0.146)), arc(u), s * (0.42 + 0.7 * noise(i)), sun, 1 - u, 84);
      }
    // Stem and overhanging rolling crown, with the reactor breach punching up through the ash.
    const size = s * (0.17 + 0.83 * smoothstep(0, 0.23, a));
    for (let i = 0; i < (still ? 6 : 19); i++) {
      const k = i / 19,
        phase = 4.58 * i + wave.id;
      const stem = i < 5;
      const h = stem ? 3 + i * 5 * a : 5 + 26 * Math.sqrt(a) + Math.sin(phase * 4) * 5.9;
      const radius = stem ? 2 : (5 + 13 * a) * (0.56 + noise(i) * 0.7);
      const pt = polar(p, phase + clock * 0.19, radius * size, h * s);
      const r = size * (9 + noise(i + 4) * 9);
      puff(
        pt,
        r,
        r * (stem ? 1.4 : 0.91),
        i % 4 ? heat : sun,
        (still ? 0.42 : 0.97) * (1 - smoothstep(0.68, 1, a)),
        80,
        a * 0.83 + k * 0.13,
        i * 1.7
      );
    }
    if (!still && a < 0.18) {
      const alpha = 1 - smoothstep(0.022, 0.18, a);
      puff(at(p.x, p.y + 4, p.z), 33 * s, 21 * s, [1, 0.8, 0.4], alpha * 0.91, 1);
      puff(at(p.x, p.y + 4, p.z), 62 * s, 1.57 * s, white, alpha * 0.88, 1);
    }
  }
  for (const bolt of d.lightningBolts ?? []) {
    if (!inBounds(bolt.x, bolt.z, 45) || !visible(bolt.x, bolt.z)) continue;
    const age = clamp(1 - bolt.life / bolt.maxLife, 0, 1);
    const fade = still ? 0.43 : Math.pow(1 - age, 0.61) * (0.84 + 0.16 * Math.cos(age * 16));
    const fork = (line: number[][], thick: number) => {
      for (let i = 1; i < line.length; i++) {
        const a = line[i - 1],
          b = line[i];
        const p = at(a[0], a[1], a[2]),
          q = at(b[0], b[1], b[2]);
        const w = thick * (1 - (0.41 * i) / line.length);
        streak(p, q, w * 3.9, violet, fade * 0.22);
        streak(p, q, w * 1.58, ink, fade);
        streak(p, q, w * 1.21, [0.32, 0.62, 1], fade);
        streak(p, q, w * 0.51, white, fade);
        if (!still && thick > 0.18) {
          const j = polar(p, i * 4.53 + bolt.id, 2.7 + noise(i) * 3, -1.7);
          streak(p, j, w * 0.31, ice, fade * 0.91);
          streak(j, polar(j, i * 5.29, 2.88, -2.31), w * 0.16, white, fade);
        }
      }
    };
    const hit = at(bolt.x, bolt.y, bolt.z);
    for (let i = 0; i < (still ? 3 : 9); i++) {
      const dir = i * 2.4 + bolt.id;
      const forkAt = polar(hit, dir, 2.77, 0.45);
      streak(hit, forkAt, 0.114, white, fade);
      streak(forkAt, polar(hit, dir + 0.41, 5 + age * 4, 0.04), 0.068, ice, fade);
      puff(polar(hit, dir, 5 + age * 6, 14 + noise(i) * 10), 9, 5, violet, 0.53 * fade, 83, age, i * 0.52);
    }
    fork(bolt.trunk, 0.51);
    for (const branch of bolt.branches) fork(branch, 0.17);
    puff(hit, 6, 4, ice, fade * 0.86, 1);
  }
  const active = d.activeDisaster;
  if (!active) return;
  if (d.ionStormActive && inBounds(active.wx, active.wz, 58)) {
    for (let i = 0; i < 12; i++) {
      const angle = i * 2.4 + clock * 0.073,
        len = 17 + noise(i) * 11;
      const pt = polar(at(active.wx, 0, active.wz), angle, len, 13 + noise(i + 1) * 6);
      puff(pt, 13, 6, i % 3 ? violet : ice, 0.39 * Math.min(1, active.timeLeft), 83, clock * 0.29, i * 0.81);
    }
  }
  if (acid && inBounds(acid.x, acid.z, 36)) {
    const lime = solar ? [0.29, 1, 0.86] : [0.71, 1, 0.104];
    for (let i = 0; i < 11; i++) {
      const a = i * 2.399,
        dist = i === 0 ? 0 : 2.2 + noise(i + 3) * 14;
      const x = acid.x + Math.sin(a) * dist,
        z = acid.z + Math.cos(a) * dist;
      const y = ground(x, z);
      const t = part(clock * (0.31 + noise(i + 1) * 0.19) + i * 0.171);
      const pressure = d.acidLevelOffset * (0.23 + 0.77 * Math.sin(t * Math.PI) ** 2);
      const rise = (i ? 4.4 + noise(i) * 9.9 : 18) * pressure;
      const width = (i ? 2.3 : 4.1) * (0.54 + pressure * 0.72);
      puff(at(x, y + rise * 0.42, z), width, rise * 0.69, lime, 0.93, 81, t, i * 0.8);
      puff(at(x, y + 0.47, z), width * 1.99, width * 0.64, lime, 0.75, 83, t, i * 0.36);
      if (!still)
        for (let j = 0; j < 5; j++) {
          const k = part(t * 3 + j * 0.27),
            g = j * 2.41 + i;
          const pos = (f: number) =>
            polar(at(x, y, z), g, width * f * 1.72, rise * (0.57 + f * (1 - f) * 1.79 - f * 0.54));
          streak(pos(Math.max(0, k - 0.058)), pos(k), 0.153, lime, 0.97, 84);
          puff(pos(k), 0.34, 0.34, lime, 0.91, 1);
        }
    }
  }
  const progress = fieldProgress(active);
  if (active.type === 'meteor_shower') {
    for (let i = 0; i < METEORS; i++) {
      const { x, z, at: when, radius } = meteor(active, i);
      const left = (when - progress) * active.duration;
      if (left > 3.3 || left < -2.4 || !inBounds(x, z, 42)) continue;
      const y = ground(x, z),
        point = at(x, y + 0.22, z);
      if (left > 0) warn(point, radius, 1 - left / 3.3, sun);
      if (left <= 1.22 && left > 0) {
        const head = fallingRock(x, y, z, 1 - left / 1.22);
        for (let j = -2; j <= 2; j++) {
          const tail = at(head.x - 20 + j * 2, head.y + 31, head.z + 12 + j * 1.2);
          streak(tail, head, j === 0 ? 2.17 : 0.66, j === 0 ? sun : heat, 0.96, 84);
        }
        puff(head, 4, 4, heat, 0.89, 1);
      } else if (left <= 0) {
        const age = -left / 2.4;
        for (let j = 0; j < 6; j++)
          puff(
            polar(point, j * 2.4, age * radius, age * 9 + noise(j) * 2),
            radius * 0.81,
            radius,
            heat,
            0.94 * (1 - age),
            80,
            age,
            j * 0.46
          );
      }
    }
  }
  if (active.type === 'gravity_vortex') {
    const v = vortex(active, progress);
    if (!inBounds(v.x, v.z, 38)) return;
    const p = at(v.x, ground(v.x, v.z) + 0.38, v.z);
    const open = smoothstep(0, 0.11, progress) * smoothstep(0, 0.08, 1 - progress);
    const center = at(p.x, p.y + open * 9, p.z);
    if (progress < 0.12) warn(p, VORTEX_RADIUS, progress / 0.12, ice);
    for (let i = 0; i < 6; i++) {
      const q = vortex(active, progress + i * 0.03);
      puff(at(q.x, ground(q.x, q.z) + 0.64, q.z), 0.63, 0.46, ice, 0.6 * (1 - i / 6), 1);
    }
    emitFxGroundSquare(raw, p.x, p.y, p.z, 14, violet, 0, open * 0.69, 85, 0, clock * 0.45, active.id);
    for (let j = 0; j < 6; j++) {
      const loc = (t: number) =>
        polar(p, j * 2.4 + clock * 2.54 - t * 5.2, open * (VORTEX_RADIUS * (1 - t) + 1.4), open * 9 * t * t);
      for (let i = 0; i < 14; i++)
        streak(loc(i / 14), loc((i + 1) / 14), 0.035 + i * 0.019, j % 3 ? ice : violet, open * (0.26 + i * 0.036));
    }
    puff(center, open * 12, open * 12, white, 0.99, 82, clock, active.id);
  }
}
