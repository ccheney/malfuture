/** Eruptions of the acid surge. Each jet is a body of liquid in the world (shaders/liquid.glsl), so this
 * only decides where they break out, how high they reach and which drops they lose. */
import type { Point, Surface } from './cataclysmMeshes.js';
import {
  emitFxBeamRibbon,
  emitFxBillboard,
  type FxQuadColorRawFn,
  type SubRendererCameraLike,
  type SubRgbColor,
} from './subRendererCommon.js';

const JET_MODE = 123;
const DROP_MODE = 124;
const POOL_MODE = 125;
const TAU = Math.PI * 2;
const part = (v: number) => v - Math.floor(v);
const hash = (i: number) => part(Math.sin(i * 91.17 + 4.31) * 27183.123);

/** True where a jet may break the surface: open acid with nothing built over it. */
export type OpenPool = (x: number, z: number) => boolean;

const JETS = 11;
/** Jets erupt from the pool, never through a deck or a bank. The first is the surge's own spot. */
export function jetSites(focus: { x: number; z: number }, open: OpenPool): Array<{ x: number; z: number }> {
  const sites: Array<{ x: number; z: number }> = [];
  for (let i = 0; i < 260 && sites.length < JETS; i++) {
    const angle = i * 2.39996,
      far = 1.35 * Math.sqrt(i);
    const x = focus.x + Math.cos(angle) * far,
      z = focus.z + Math.sin(angle) * far;
    if (sites.some((s) => (s.x - x) ** 2 + (s.z - z) ** 2 < 14)) continue;
    if (open(x, z) && open(x + 1.1, z) && open(x - 1.1, z) && open(x, z + 1.1) && open(x, z - 1.1)) {
      sites.push({ x, z });
    }
  }
  return sites;
}

export function drawAcidJets(
  raw: FxQuadColorRawFn,
  cam: SubRendererCameraLike | null,
  sites: ReadonlyArray<{ x: number; z: number }>,
  pressure: number,
  ground: Surface,
  clock: number,
  still: boolean,
  tint: SubRgbColor
): void {
  if (pressure < 0.02) return;
  const flight = (foot: Point, angle: number, out: number, rise: number, t: number): Point => ({
    x: foot.x + Math.cos(angle) * out * t,
    y: foot.y + rise * t * (1 - t) * 4 + 0.1,
    z: foot.z + Math.sin(angle) * out * t,
  });
  for (let i = 0; i < sites.length; i++) {
    const main = i === 0;
    const run = still ? 0.42 + hash(i) * 0.2 : clock / (2.7 + 1.9 * hash(i + 2)) + hash(i);
    const cycle = Math.floor(run);
    // A short pause under a calm surface comes between two eruptions.
    const age = (run - cycle) / 0.88;
    const seed = hash(i * 3.7 + cycle * 1.3);
    const foot = { x: sites[i].x, y: ground(sites[i].x, sites[i].z), z: sites[i].z };
    const height = pressure * (main ? 11.5 : 4.2 + 5.6 * seed);
    const width = (main ? 1.45 : 0.62 + 0.5 * hash(i + cycle * 7.1)) * (0.6 + 0.4 * pressure);
    const half = width * 2.9;
    const pool = half * 1.7;
    emitFxBillboard(raw, foot.x, foot.y, foot.z, pool, pool, cam, tint, 0, 1, POOL_MODE, 1, age, seed);
    if (age >= 1) continue;
    const tall = height * 0.72 + half;
    emitFxBillboard(
      raw,
      foot.x,
      foot.y + height * 0.5,
      foot.z,
      half,
      tall,
      cam,
      tint,
      height,
      1,
      JET_MODE,
      1,
      age,
      seed
    );
    // Loose drops arc clear of the jet. They are bodies too, so a bridge hides the ones behind it.
    for (let k = 0; k < (still ? 2 : 9); k++) {
      const h = hash(k * 5.3 + i + cycle * 2.7);
      const t = (age - 0.12 - 0.07 * k) * 2.1;
      if (t <= 0 || t >= 1) continue;
      const angle = TAU * h + k,
        out = width * (2.6 + 4.4 * hash(k + i * 3.1)),
        rise = height * (0.72 + 0.5 * h);
      const a = flight(foot, angle, out, rise, Math.max(0, t - 0.03)),
        b = flight(foot, angle, out, rise, t);
      const size = width * (0.13 + 0.17 * hash(k * 1.7 + i));
      const dx = b.x - a.x,
        dy = b.y - a.y,
        dz = b.z - a.z;
      const length = Math.hypot(dx, dy, dz) || 1;
      const reach = (size * (1 + Math.min(1.2, length * 2.2))) / length;
      emitFxBeamRibbon(
        raw,
        b.x - dx * reach,
        b.y - dy * reach,
        b.z - dz * reach,
        b.x + dx * reach * 0.7,
        b.y + dy * reach * 0.7,
        b.z + dz * reach * 0.7,
        size,
        cam,
        tint,
        0,
        1,
        DROP_MODE,
        1
      );
    }
  }
}
