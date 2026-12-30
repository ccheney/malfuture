import { mantis } from '../chitin.js';
import { outside } from '../ironbloom.js';
import type { StoryStage } from '../stage.js';

export const steel = [0.395, 0.468, 0.499],
  iron = [0.15, 0.197, 0.238],
  ink = [0.054, 0.066, 0.089];
export const fire = [1, 0.26, 0.048],
  yellow = [1, 0.616, 0.174],
  frost = [0.21, 0.826, 1],
  green = [0.651, 0.99, 0.224];
export const sides = [-1, 1] as const;
export type Vec = readonly [number, number, number];
export type Step = 'open' | 'commit' | 'radio' | 'close' | 'signal';
export const rad = Math.PI / 180;

export function ease(t: number, start = 0, end = 1) {
  const f = Math.max(0, Math.min(1, (t - start) / (end - start)));
  return f * f * (3 - 2 * f);
}

export function link(s: StoryStage, a: Vec, b: Vec, diameter: number, color: readonly number[] = iron, power = 0) {
  const dx = b[0] - a[0],
    dy = b[1] - a[1],
    dz = b[2] - a[2];
  const length = Math.hypot(dx, dy, dz);
  if (length > 0.001)
    s.box(
      a[0] + dx / 2,
      a[1] + dy / 2,
      a[2] + dz / 2,
      diameter,
      diameter,
      length,
      color,
      power,
      Math.atan2(dx, dz) / rad,
      -Math.atan2(dy, Math.hypot(dx, dz)) / rad
    );
}

/** A round travels muzzle to target. Impact debris is local to its cut. */
export function round(s: StoryStage, a: Vec, b: Vec, at = 0.51, r = 1) {
  const t = (s.u - at) * s.duration;
  if (s.reduced) {
    if (at >= 0.38 && at < 0.67) {
      s.fx('smoke', ...a, 0.38 * r, 0.54);
      s.fx('fire', ...b, 0.48 * r, 0.77);
    }
    return;
  }
  if (t < -0.24 || t > 2) return;
  if (t < 0) {
    const tail = Math.max(0, (t + 0.15) / 0.24),
      head = (t + 0.24) / 0.24;
    const p = (u: number): Vec => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u];
    link(s, p(tail), p(head), 0.053 * r, yellow, 1.3);
    s.fx('flash', ...a, 0.51 * r, 0.86 * Math.max(0, -t / 0.24));
  } else {
    s.fx('explosion', ...b, (0.42 + 1.14 * ease(t, 0, 0.37)) * r, 1 - ease(t, 0.05, 0.67));
    s.fx('sparks', ...b, r, 1 - ease(t, 0, 0.67));
    s.fx('smoke', b[0], b[1] + t * r, b[2], r * (0.46 + t * 0.63), 0.73 * (1 - ease(t, 0.7, 2)));
  }
}

export function wreck(s: StoryStage, x: number, y: number, z: number, scale = 1, yaw = 0) {
  s.put('unitWreck', x, y, z, yaw, scale * 3.36);
  s.fx('smoke', x, y + 0.44 * scale, z, 1.33 * scale, 0.83, 0.43, 1.86, 0);
  s.fx('fire', x, y + 0.32 * scale, z, 0.71 * scale, 0.88);
}

export function foundry(s: StoryStage, breached = false) {
  outside(s);
  s.night(breached ? 0.58 : 0.41);
  for (const d of sides) {
    s.put('dwMill', d * 10, 0, 0, -25 * d, 0.85);
    s.put('dwRam', d * 10, breached ? 1.5 : 2.86 + 1.34 * Math.cos(s.time * 2.44 + d), 0, -25 * d, 0.85);
    s.fx('smoke', d * 10, 5, -5, 3.67, 0.68, 2, 4, 0);
    s.fx('steam', d * 6.9, 0.2, -1.4, 1.37, 0.75, 0.4, 2.3, 0);
  }
  if (breached) wreck(s, -4.7, 0, -4, 0.92, -9);
}

export function harbor(s: StoryStage, level = 0.71) {
  s.night(0.25);
  s.water(0, level, 0, 57, 45);
  s.put('campaign_site_tideGate', -15, 0, -14, 28, 1.68);
  s.put('campaign_site_skyLift', 13, 0, -14, -27, 1.83);
  for (const d of sides) {
    s.put('gantryCrane', d * 19, 0, -4, -41 * d, 2.93);
    s.put('campaign_tower_aurelia_tower', d * 21, 0, -21, 19 * d, 1.43);
    s.fx('mist', d * 11, level, -9, 3.82, 0.57, 1.2, 0.2, 0);
  }
}

export function bedrock(s: StoryStage, start = -1, end = 1) {
  s.night(0.62);
  for (let i = -4; i <= 4; i++) {
    const x = 3.88 * i,
      z = -10.2 + Math.sin(i * 1.73);
    s.put('basaltPillows', x, 0, z - 1.5, i * 67, 4.62);
    s.put(i % 2 ? 'seep' : 'viridian', x, 0, z + 0.74, i * 37, 1.25 + 0.62 * Math.cos(i * 3));
  }
  for (const d of sides) {
    for (let i = start; i <= end; i++) {
      s.put('spMossyLimestoneCrag', d * (7.19 + Math.sin(i)), 0, i * 4, i * 57, 2.48);
      s.put('viridian', d * (5.77 + 0.83 * Math.cos(i * 3)), 0, i * 4.1, i * 52, 1.68);
    }
    s.fx('spores', d * 2.76, 1, -2, 2.27, 0.65, -0.39 * d, 0.32, 0);
  }
}

// A fracture opens from below. Its plates lift a fraction before sliding
// apart. Root crystals push through the seam behind the breaking surface.
export function breach(s: StoryStage, x: number, z: number, opening: number = 1, scale = 1) {
  const k = scale;
  s.box(x, 0.018, z, k * (0.19 + 2.58 * opening), 0.033, 8.467 * k, ink);
  for (let i = -3; i <= 3; i++) {
    const u = ease(opening, -0.22 + 0.057 * i, 0.8 + 0.057 * i);
    const dx = Math.sin(i * 2.38) * 0.35;
    const centre = x + dx * k;
    for (const d of sides)
      s.put(
        'basaltPillows',
        centre + d * (0.568 + 1.09 * u) * k,
        -0.31 * k,
        z + i * k * 1.148,
        i * 31,
        k * (0.83 + 0.426 * u),
        0,
        -d * 24 * u
      );
    if (u > 0.05) {
      s.put(i % 2 ? 'viridian' : 'seep', centre, k * (-1.36 + 1.33 * u), z + i * k * 1.158, i * 48, 1.187 * k);
      if (!s.reduced && u < 0.91) s.fx('dust', centre, 0.23 * k, z + i * k * 1.158, k, 0.64);
    }
  }
}

export function pack(s: StoryStage, x: number, y: number, z: number, u: number, k = 1) {
  for (let i = -2; i <= 2; i++) {
    const j = (i * i + 2) % 3;
    mantis(
      s,
      x + (1.53 * i + 0.12 * Math.sin(i)) * k,
      y,
      z + (3.8 * u - j * 1.84 - 1.88) * k,
      -i * 5,
      k * (0.61 + 0.11 * j),
      { walk: 1, nod: 0.2, reach: ease(u, 0.57, 0.87) }
    );
  }
}

export function weigh(s: StoryStage, amount: number, x = 0, y = 0, z = -2.92) {
  s.put('dwMeter', x, y, z);
  const digits = String(Math.min(99999, Math.max(0, Math.floor(amount)))).padStart(5, '0');
  for (let i = 0; i < 5; i++) s.put('dwDigit' + digits[i], x - 0.941 + 0.449 * i, y + 2.486, z + 0.313);
}

export function dish(s: StoryStage, x: number, y: number, z: number, yaw: number, raised: number) {
  s.put('dwReceiver', x, y, z, yaw);
  s.put('dwDish', x, y + 1.966, z, yaw + 11 * Math.sin(s.time * 1.8) * raised, 1, -88 + 74 * raised);
}

export function loadCore(s: StoryStage, x = 0, z = 0, y = 0, live = 1) {
  s.put('core_socket_ring', x, y + 0.19, z, 0, 1.51);
  s.put('singularity_core', x, y + 0.56 + 0.15 * Math.sin(2.5 * s.t), z, 12 + 16 * s.t, 1.43);
  for (const d of sides) {
    s.box(x + 3.39 * d, y + 0.109, z, 3.038, 0.194, 0.374, iron);
    s.box(x + 3.39 * d, y + 0.213, z, 3.038, 0.038, 0.083, d < 0 ? fire : frost, 0.67);
    if (!s.reduced) s.fx('arc', x + 1.591 * d, y + 0.39, z, 0.138, live, -1.392 * d, 1.546, 0, d + 1);
  }
}

export function landing(s: StoryStage, x: number, y: number, z: number, compression = 0, k = 1) {
  s.put('dwShoe', x, y, z, 0, k);
  s.put('dwStrut', x, y + (2.82 - 1.66 * compression) * k, z, 0, k);
  s.put('dwHull', x, y + (12.21 - 1.66 * compression) * k, z, 0, 1.45 * k);
}

export function railLine(s: StoryStage, offset: number, sag: number, wrecked = false) {
  for (const i of [-2, -1, 0, 1, 2]) s.put('nineRails', i * 10, 0, -1.6);
  s.put('maglev_train', offset + 7.03, 0.271, -1.6, 90, 1.662);
  s.put('dwCar', offset, 0.23 - sag * 0.221, -1.6, 0, 1, 0, wrecked ? -7.75 : -sag * 1.45);
  s.put('dwCar', offset - 6.84, 0.238, -1.6);
  for (const d of sides) {
    s.put('campaign_site_signalBox', d * 11.139, 0, -8.73, -31 * d, 0.936);
    s.put('campaign_tower_glassbone_block', d * 6.276, 0, -13.846, 0, 1.064);
  }
  s.fx('rain', 0, 1, -4.2, 6.7, 0.54, 0.38, 0, 0);
  s.night(0.47);
  if (wrecked) {
    s.fx('fire', offset - 2.789, 0.557, -1.277, 1.214, 0.843);
    s.fx('smoke', offset - 2.789, 1.057, -1.277, 1.816, 0.719);
  }
}

// Orbital models share the normal perspective camera. Put the set above
// the local skyline so there are no ground tiles under a freighter.
export function starfield(s: StoryStage, height: number) {
  s.night(0.97);
  s.box(0, height - 26, 0, 148, 0.32, 142, [0.006, 0.012, 0.03]);
  s.box(0, height, -26, 140, 90, 0.4, [0.006, 0.012, 0.03]);
  for (let i = 0; i < 131; i++) {
    const x = Math.sin(21.337 * i) * 35.4;
    const y = height + Math.sin(9.196 * i) * 17.3;
    const r = 0.017 + (0.026 * (i % 5)) / 4;
    s.box(x, y, -25.71, r, r, r, i % 4 === 1 ? steel : frost, 0.71);
  }
}
