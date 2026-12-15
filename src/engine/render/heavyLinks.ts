import { lerp } from '../math.js';
import { PALETTE } from '../../assets/palette.js';
import { pushAlignedGroundQuad } from './fxPrimitives.js';
import { BLAST_MODE } from './destruction.js';
import type { HeavyFlyer } from './heavyFlight.js';
import type { CameraLike, RendererContext, RgbTuple } from './programsAndBuffers.js';

export const REPAIR_LIGHT: Record<HeavyFlyer['faction'], RgbTuple> = {
  ironbloom: [1, 0.32, 0.035],
  glassbone: [0.16, 0.79, 1],
  chitin: [0.29, 1, 0.12],
  aurelia: [1, 0.76, 0.21],
  rustborn: [0.5, 0.91, 1],
};
const WHITE: RgbTuple = [1, 0.99, 0.92],
  BRASS: RgbTuple = [0.96, 0.57, 0.12],
  VIOLET: RgbTuple = [0.8, 0.39, 1],
  CYAN: RgbTuple = [0.18, 0.93, 1];
const TAU = Math.PI * 2;

/** Screen-facing wire widths and world-space offsets keep the two jaws apart
 * even when looking nearly straight down the repair link. */
export function drawRepairLink(
  ctx: RendererContext,
  camera: CameraLike,
  d: HeavyFlyer,
  time: number,
  reduced: boolean
) {
  const color = REPAIR_LIGHT[d.faction];
  const x = d.x,
    y = d.y - 0.16,
    z = d.z;
  const tx = d.beamX,
    ty = d.beamY,
    tz = d.beamZ;
  const dx = tx - x,
    dy = ty - y,
    dz = tz - z;
  const v = camera.view;
  let px = dy * v[10] - dz * v[6],
    py = dz * v[2] - dx * v[10],
    pz = dx * v[6] - dy * v[2];
  const length = Math.hypot(px, py, pz);
  if (length < 0.001) {
    px = v[0];
    py = v[4];
    pz = v[8];
  } else {
    px /= length;
    py /= length;
    pz /= length;
  }
  const small = (ctx.perfRelief?.particleScale ?? 1) < 0.55 || (camera.height ?? 0) > 58;
  const phase = reduced ? 0 : time + d.id * 0.274;
  const cycle = (phase * 1.45) % 1;
  const strand = (
    a: number,
    b: number,
    start: number,
    end: number,
    width: number,
    col: RgbTuple,
    opacity = 1,
    emission = 1.36
  ) => {
    ctx._pushTaperedBeam(
      x + a * dx + px * start,
      y + a * dy + py * start,
      z + a * dz + pz * start,
      x + b * dx + px * end,
      y + b * dy + py * end,
      z + b * dz + pz * end,
      width,
      width,
      camera,
      col,
      emission,
      opacity,
      0
    );
  };
  switch (d.faction) {
    case 'ironbloom': {
      for (const side of [-1, 1]) {
        strand(0.01, 1, 0.235 * side, 0.066 * side, 0.095, color, 0.27);
        strand(0, 1, 0.235 * side, 0.066 * side, 0.033, color);
      }
      const count = small ? 2 : 4;
      for (let i = 0; i < count; i++) {
        const u = (cycle + i / count) % 1,
          span = 0.235 - 0.169 * u;
        const tip = Math.min(1, u + 0.058);
        for (const side of [-1, 1])
          strand(u, tip, side * span, 0, i === 0 ? 0.043 : 0.024, i === 0 ? WHITE : BRASS, 0.94);
        if (i === 0)
          ctx._pushBillboardQuad(x + tip * dx, y + tip * dy, z + tip * dz, 0.31, 0.31, camera, color, 2.5, 0.82, 1);
      }
      break;
    }
    case 'glassbone': {
      const bend = 0.34 + 0.085 * Math.sin(phase * 4);
      strand(0, bend, 0, 0, 0.105, color, 0.38);
      strand(0, bend, 0, 0, 0.033, WHITE);
      const width = small ? 1 : 2;
      for (let j = -width; j <= width; j++) {
        const facet = (j * 0.49) / width;
        strand(bend, 0.68, 0, facet, 0.026, j === 0 ? WHITE : color);
        strand(0.68, 1, facet, 0, 0.022, j % 2 ? CYAN : VIOLET);
        if (!small && j < width) {
          const next = ((j + 1) * 0.49) / width;
          const mx = x + dx * 0.68,
            my = y + dy * 0.68,
            mz = z + dz * 0.68;
          ctx._pushFxQuadRaw(
            x + dx * bend,
            y + dy * bend,
            z + dz * bend,
            mx + px * facet,
            my + py * facet,
            mz + pz * facet,
            tx,
            ty,
            tz,
            mx + px * next,
            my + py * next,
            mz + pz * next,
            0.27,
            0.61,
            1,
            1.4,
            0.23 + 0.15 * Math.sin(phase * 8 + j),
            0
          );
        }
      }
      ctx._pushBillboardQuad(
        x + bend * dx,
        y + bend * dy,
        z + bend * dz,
        0.29,
        0.29,
        camera,
        color,
        2.3,
        0.95,
        BLAST_MODE.crystal,
        0,
        0.27,
        d.id
      );
      break;
    }
    case 'chitin': {
      const segments = small ? 6 : 11;
      for (let j = 0; j < 3; j++) {
        let prev = 0;
        for (let k = 1; k <= segments; k++) {
          const a = k / segments,
            b = (k - 1) / segments;
          const wave = Math.sin(Math.PI * a) * Math.sin(a * 9 + 2.09 * j - phase * 6) * 0.26;
          strand(b, a, prev, wave, j === 0 ? 0.064 : 0.036, j === 0 ? PALETTE.factions.chitin.accent : color);
          prev = wave;
        }
        const u = (cycle + j / 3) % 1;
        const v = Math.sin(Math.PI * u) * Math.sin(u * 9 + 2.09 * j - phase * 6) * 0.26;
        ctx._pushBillboardQuad(
          x + dx * u + px * v,
          y + dy * u + py * v,
          z + dz * u + pz * v,
          0.104,
          0.104,
          camera,
          color,
          1.32,
          1,
          5
        );
        const a = (j * TAU) / 3 + phase * 0.36;
        const rx = tx + 0.25 * Math.cos(a),
          rz = tz + 0.25 * Math.sin(a);
        ctx._pushGroundLine(tx, ty, tz, rx, ty + 0.042, rz, 0.036, color, 1.2, 0.91);
        if (!small)
          for (const sign of [-1, 1]) {
            ctx._pushGroundLine(
              rx,
              ty + 0.042,
              rz,
              rx + 0.23 * Math.cos(a + sign * 0.55),
              ty + 0.016,
              rz + 0.23 * Math.sin(a + sign * 0.55),
              0.024,
              color,
              1.25,
              0.85
            );
          }
      }
      break;
    }
    case 'aurelia': {
      const high = Math.max(y, ty + 0.85);
      ctx._pushTaperedBeam(x, y, z, tx, high, tz, 0.029, 0.029, camera, color, 1.3, 0.99, 0);
      ctx._pushTaperedBeam(tx, high, tz, tx, ty, tz, 0.134, 0.39, camera, color, 1.05, 0.21, 0);
      ctx._pushTaperedBeam(tx, high, tz, tx, ty, tz, 0.026, 0.055, camera, WHITE, 1.05, 0.96, 0);
      for (let j = 0; j < 3; j++) {
        const u = (cycle + j / 3) % 1,
          r = 0.18 + 0.35 * u;
        pushAlignedGroundQuad(ctx, tx, lerp(high, ty, u), tz, r, r, j === 1 ? CYAN : color, 2, 0.91, 74);
      }
      break;
    }
    case 'rustborn': {
      const count = small ? 8 : 14;
      const sag = (u: number) => lerp(y, ty, u) - 0.87 * u * (1 - u);
      for (let j = 0; j < count; j++) {
        const a = j / count,
          b = (j + 1) / count;
        ctx._pushTaperedBeam(
          x + a * dx,
          sag(a),
          z + a * dz,
          x + b * dx,
          sag(b),
          z + b * dz,
          0.061,
          0.061,
          camera,
          PALETTE.ink,
          0,
          0.99,
          0
        );
        const inset = a + 0.012;
        const w = j % 2 ? 0.056 : 0.033;
        ctx._pushTaperedBeam(
          x + inset * dx,
          sag(inset),
          z + inset * dz,
          x + b * dx,
          sag(b),
          z + b * dz,
          w,
          w,
          camera,
          j % 2 ? BRASS : PALETTE.metal.gunmetal,
          0.38,
          1,
          0
        );
      }
      const a = cycle * 0.915,
        b = a + 0.085;
      ctx._pushTaperedBeam(
        x + a * dx,
        sag(a),
        z + a * dz,
        x + b * dx,
        sag(b),
        z + b * dz,
        0.156,
        0.156,
        camera,
        BRASS,
        0.72,
        1,
        0
      );
      ctx._pushTaperedBeam(
        x + a * dx,
        sag(a),
        z + a * dz,
        x + b * dx,
        sag(b),
        z + b * dz,
        0.044,
        0.044,
        camera,
        PALETTE.ink,
        0,
        0.95,
        0
      );
      break;
    }
  }
  const spot = 0.41 + 0.09 * Math.sin(phase * 11);
  ctx._pushBillboardQuad(tx, ty, tz, spot, spot, camera, color, 2.22, 0.86, 1);
  ctx._pushBillboardQuad(tx, ty, tz, 0.122, 0.122, camera, WHITE, 2.36, 0.91, 1);
  if (reduced || small) return;
  ctx._pushBillboardQuad(tx, ty + 0.014, tz, spot * 1.4, 0.056, camera, WHITE, 1.9, 0.73, 1);
  for (let j = 0; j < 6; j++) {
    const age = (time * 2.3 + j * 0.384) % 1;
    const a = (d.id + j) * 2.4,
      s = Math.sin(a),
      c = Math.cos(a);
    const dist = age * 0.81,
      h = ty + (1.46 - age * 1.8) * age;
    ctx._pushTaperedBeam(
      tx + dist * s,
      h,
      tz + dist * c,
      tx + (dist + 0.12) * s,
      h + (0.46 - age) * 0.125,
      tz + (dist + 0.12) * c,
      0.024,
      0.016,
      camera,
      d.faction === 'rustborn' && j % 2 ? BRASS : color,
      1.2,
      1 - age,
      BLAST_MODE.spark,
      0,
      age,
      j
    );
  }
}
