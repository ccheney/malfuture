/** Absolute-time flight and exhaust. A new observer can join halfway through
 * the dive without needing any particle or transform history from the host. */
import type { StructuralBreakup } from '../../game/types.js';
import { CRASH_LIFT } from '../../game/sim/airCrash.js';
import { Mat4, clamp, lerp } from '../math.js';
import { COMBAT_FX } from './combatFx.js';
import { BLAST_MODE } from './destruction.js';
import { blastStyle, teamBlastStyle } from './fxBlastStyle.js';
import type { CameraLike, RendererContext, RenderSimulationLike, RgbTuple } from './programsAndBuffers.js';

const ash: RgbTuple = [0.21, 0.2, 0.26];
const sand: RgbTuple = [0.51, 0.39, 0.34];
const plume = Mat4.create();

export function crashFrame(out: Float32Array, b: StructuralBreakup, age: number, reduced: boolean): Float32Array {
  const hit = b.crash!;
  const t = clamp(age / hit.at, 0, 1);
  const spin = (b.id & 1 ? -1 : 1) * (reduced ? 0.12 : 1);
  // Roll a fighter over its wing. A damaged gunship loses yaw authority,
  // whereas the dropship lists into the engine it lost, still under lift.
  const fighter = b.type === 'interceptor';
  const heavy = b.type === 'dropship';
  const roll = fighter ? 7.46 * t : heavy ? 1.07 * t * t : 0.84 * t + 0.36 * Math.sin(6 * t);
  const pitch = (heavy ? 0.51 : fighter ? 0.94 : 0.74) * t * t - 0.13 * Math.sin(Math.PI * t);
  const yaw = b.yaw + spin * (heavy ? 0.69 : fighter ? 0.27 : 4.81) * t * (0.45 + 0.55 * t);
  return Mat4.fromTRS(
    out,
    lerp(b.x, hit.x, t),
    lerp(b.y, hit.y, t * t) + CRASH_LIFT * hit.at * t * (1 - t),
    lerp(b.z, hit.z, t),
    pitch,
    yaw,
    roll * spin,
    1,
    1,
    1
  );
}

export function drawCrashTrail(
  ctx: RendererContext,
  camera: CameraLike,
  sim: RenderSimulationLike | null | undefined,
  b: StructuralBreakup,
  age: number,
  reduced: boolean
): void {
  const hit = b.crash!;
  const since = age - hit.at;
  const scale = b.span;
  const { shape, flame, accent } = blastStyle(teamBlastStyle(sim, b.team));
  const step = reduced || (ctx.perfRelief?.particleScale ?? 1) < 0.6 ? 0.12 : 0.068;
  const exhausts = b.type === 'dropship' && !reduced ? 2 : 1;
  const side = b.id & 1 ? 1 : -1;
  // Sample the failing nacelle on the same rotating frame as the actual mesh.
  // Fire cools to soot in place, with fresh jets joining the head of the trail.
  for (let engine = 0; engine < exhausts; engine++) {
    let px = 0,
      py = 0,
      pz = 0;
    let visible = false;
    const offset = side * scale * (engine ? -0.68 : 0.62);
    const first = Math.max(engine ? hit.at * 0.47 : 0, age - 0.89);
    const last = Math.min(age, hit.at);
    for (let stamp = Math.ceil(first / step) * step; stamp < last + step; stamp += step) {
      const sample = Math.min(stamp, last);
      if (sample < first) break;
      const t = (age - sample) / 0.9;
      // The moving tip hasn't reached the next fixed emission point yet.
      // Keep its size and drift continuous when that point joins the wake.
      const seed = b.id * 0.73 + sample * 7.3 + engine;
      crashFrame(plume, b, sample, reduced);
      const x = plume[12] + offset * plume[0] - scale * plume[8] * 0.46 + Math.sin(seed) * t * 0.35;
      const y = plume[13] + offset * plume[1] - scale * plume[9] * 0.46 + t * (0.71 + 0.46 * t);
      const z = plume[14] + offset * plume[2] - scale * plume[10] * 0.46 + Math.cos(seed) * t * 0.35;
      if (!ctx._isWorldVisible(sim, x, z)) {
        visible = false;
        continue;
      }
      const r = scale * (0.29 + t * 1.39 + 0.086 * Math.cos(seed * 5)) * (engine ? 0.72 : 1);
      const opacity = (1 - t * t) * (reduced ? 0.45 : 0.87);
      if (visible && !reduced && t < 0.28) {
        const fade = clamp((0.28 - t) / 0.08, 0, 1);
        ctx._pushTaperedBeam(
          px,
          py,
          pz,
          x,
          y,
          z,
          r * 0.71,
          r,
          camera,
          flame,
          0,
          opacity * fade,
          COMBAT_FX.fire,
          0,
          seed
        );
      }
      const fire = t < 0.44;
      if (fire && !reduced && t > 0.045) {
        // Flecks shear away from the burning engine before the smoke cools.
        const sx = Math.sin(seed * 3.11);
        const sz = Math.cos(seed * 3.11);
        const lift = Math.cos(seed) * 2.8 - t * 4;
        const ax = x + sx * 2.7 * t;
        const ay = y + lift * t;
        const az = z + sz * 2.7 * t;
        if (ctx._isWorldVisible(sim, ax, az) && ctx._isWorldVisible(sim, ax - sx * 0.16, az - sz * 0.16)) {
          ctx._pushTaperedBeam(
            ax - sx * 0.16,
            ay - lift * 0.06,
            az - sz * 0.16,
            ax,
            ay,
            az,
            0.022,
            0.062,
            camera,
            accent,
            0.3,
            1 - 2 * t,
            BLAST_MODE.spark,
            0,
            seed
          );
        }
      }
      ctx._pushBillboardQuad(
        x,
        y,
        z,
        r,
        r * 1.18,
        camera,
        fire ? flame : ash,
        (fire ? shape * 64 : 0) + r * 0.8,
        reduced ? 0.6 : 1,
        fire ? BLAST_MODE.billow : BLAST_MODE.puff,
        0,
        0.06 + t * 0.94,
        seed
      );
      px = x;
      py = y;
      pz = z;
      visible = true;
    }
  }
  // Stagger secondary fuel pockets down the skid path and lift dust on both flanks.
  if (since <= 0 || since >= 1.22 || !ctx._isWorldVisible(sim, hit.x, hit.z)) return;
  const yaw = Math.atan2(hit.x - b.x, hit.z - b.z);
  const forwardX = Math.sin(yaw);
  const forwardZ = Math.cos(yaw);
  for (let i = 0; i < (reduced ? 2 : 7); i++) {
    const dust = i >= 3;
    const t = (since - (dust ? 0.03 : 0.082 * i)) / (dust ? 0.81 : 1.03);
    if (t <= 0 || t >= 1) continue;
    const ahead = scale * (dust ? (i < 5 ? -0.31 : 1.28) : 1.36 * i);
    const across = scale * (i & 1 ? 1 : -1) * (dust ? 3.2 * Math.sqrt(t) : 0.65);
    const x = hit.x + forwardX * ahead + forwardZ * across;
    const z = hit.z + forwardZ * ahead - forwardX * across;
    if (!ctx._isWorldVisible(sim, x, z)) continue;
    const y = ctx.sampleTerrainHeight(x, z) + (dust ? 0.29 + 0.43 * t : 0.67 + t * scale * 2.5);
    const r = scale * (0.32 + Math.sqrt(t) * (dust ? 2.06 : 2.74));
    ctx._pushBillboardQuad(
      x,
      y,
      z,
      r,
      r * (dust ? 0.61 : 1.36),
      camera,
      dust ? sand : flame,
      (dust ? 0 : shape * 64) + r * 0.8,
      1,
      dust ? BLAST_MODE.puff : BLAST_MODE.billow,
      0,
      t,
      b.id * 0.59 + i
    );
  }
}
