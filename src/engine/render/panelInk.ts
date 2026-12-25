import { SeededRNG, clamp } from '../math.js';

export const PANEL_INK_SIZE = 512;

/**
 * Tileable 2D periodic value noise in [0, 1] with wrap-around lattice size `period`.
 */
export function makePeriodicGrid(period: number, seed: number): (u: number, v: number) => number {
  const rng = new SeededRNG(seed);
  const grid = new Float32Array(period * period);
  for (let i = 0; i < grid.length; i++) {
    grid[i] = rng.next();
  }
  return (u: number, v: number): number => {
    const x = (((u % 1) + 1) % 1) * period;
    const y = (((v % 1) + 1) % 1) * period;
    const x0 = Math.floor(x) % period;
    const y0 = Math.floor(y) % period;
    const x1 = (x0 + 1) % period;
    const y1 = (y0 + 1) % period;
    const fx = x - Math.floor(x);
    const fy = y - Math.floor(y);
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);

    const n00 = grid[y0 * period + x0];
    const n10 = grid[y0 * period + x1];
    const n01 = grid[y1 * period + x0];
    const n11 = grid[y1 * period + x1];

    const nx0 = n00 + (n10 - n00) * sx;
    const nx1 = n01 + (n11 - n01) * sx;
    return nx0 + (nx1 - nx0) * sy;
  };
}

/**
 * Tileable 2D periodic Worley/Voronoi edge distance (F2 - F1) for organic stone/concrete fractures.
 */
function makePeriodicWorleyEdge(cells: number, seed: number): (u: number, v: number) => number {
  const rng = new SeededRNG(seed);
  const px = new Float32Array(cells * cells);
  const py = new Float32Array(cells * cells);
  for (let i = 0; i < cells * cells; i++) {
    px[i] = 0.14 + rng.next() * 0.72;
    py[i] = 0.14 + rng.next() * 0.72;
  }

  return (u: number, v: number): number => {
    const gx = (((u % 1) + 1) % 1) * cells;
    const gy = (((v % 1) + 1) % 1) * cells;
    const ix = Math.floor(gx);
    const iy = Math.floor(gy);
    let f1 = 99.0;
    let f2 = 99.0;

    for (let oy = -1; oy <= 1; oy++) {
      const cy = (iy + oy + cells) % cells;
      for (let ox = -1; ox <= 1; ox++) {
        const cx = (ix + ox + cells) % cells;
        const idx = cy * cells + cx;
        const sx = ix + ox + px[idx];
        const sy = iy + oy + py[idx];
        const dx = sx - gx;
        const dy = sy - gy;
        const d = Math.hypot(dx, dy);
        if (d < f1) {
          f2 = f1;
          f1 = d;
        } else if (d < f2) {
          f2 = d;
        }
      }
    }
    return f2 - f1;
  };
}

/**
 * A seamlessly tileable 512x512 Moebius / Ligne-Claire Panel Ink & Surface Atlas:
 *   R: Crisp hand-inked industrial metal panel seams, recessed sub-panels, louvers, and rivet dots (0.0 ink line, 1.0 clean)
 *   G: Organic concrete/stone fracture cracks & dry stipple dots (0.0 ink crack/dot, 1.0 clean)
 *   B: Animated comic water-ripple contour noise
 *   A: Warm Moebius brush variation
 */
export function panelInkPixels(): Uint8Array {
  const size = PANEL_INK_SIZE;
  const data = new Uint8Array(size * size * 4);
  const wobbleA = makePeriodicGrid(24, 5101);
  const wobbleB = makePeriodicGrid(48, 5202);
  const crackWarpU = makePeriodicGrid(10, 6103);
  const crackWarpV = makePeriodicGrid(10, 6204);
  const worleyMajor = makePeriodicWorleyEdge(6, 6305);
  const worleyMinor = makePeriodicWorleyEdge(12, 6406);
  const stippleGrid = makePeriodicGrid(96, 6507);
  const waterN1 = makePeriodicGrid(6, 7108);
  const waterN2 = makePeriodicGrid(12, 7209);
  const waterN3 = makePeriodicGrid(24, 7310);
  const brushN1 = makePeriodicGrid(6, 8111);
  const brushN2 = makePeriodicGrid(16, 8212);
  const brushN3 = makePeriodicGrid(32, 8313);

  const smoothLine = (dist: number, halfWidth: number, feather: number): number =>
    clamp((dist - halfWidth) / feather, 0, 1);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;

      // ---- R: Industrial Metal Panel Seams, Recessed Sub-Panels, Louvers & Rivets ----
      const wX = (wobbleA(u, v) - 0.5) * 0.0045 + (wobbleB(u, v) - 0.5) * 0.002;
      const wY = (wobbleA(u + 0.37, v + 0.61) - 0.5) * 0.0045 + (wobbleB(u + 0.19, v + 0.73) - 0.5) * 0.002;
      const wu = (((u + wX) % 1) + 1) % 1;
      const wv = (((v + wY) % 1) + 1) % 1;

      // 4x4 primary architectural plating grid
      const grid = 4;
      const gu = wu * grid;
      const gv = wv * grid;
      const cellX = Math.floor(gu) % grid;
      const cellY = Math.floor(gv) % grid;
      const lu = gu - Math.floor(gu); // [0, 1) inside cell
      const lv = gv - Math.floor(gv);
      const cellHash = ((cellX * 73 + cellY * 139) % 16) / 16;

      // Primary cell perimeter seam
      const edgeD = Math.min(lu, 1.0 - lu, lv, 1.0 - lv);
      let panelInk = smoothLine(edgeD, 0.011, 0.014);

      // Subtle recessed panel shading along top/left edges
      const recessShade = lu > 0.06 && lu < 0.94 && lv > 0.06 && lv < 0.94 && cellHash > 0.45 ? 0.94 : 1.0;

      // Asymmetric secondary sub-panel seams per cell
      if (cellHash < 0.35) {
        // Horizontal sub-panel seam + vertical divider
        panelInk = Math.min(panelInk, smoothLine(Math.abs(lv - 0.38), 0.008, 0.012));
        if (lv > 0.38) {
          panelInk = Math.min(panelInk, smoothLine(Math.abs(lu - 0.55), 0.008, 0.012));
        }
      } else if (cellHash < 0.68) {
        // Inset mechanical hatch rectangle
        const boxD = Math.max(Math.abs(lu - 0.5) - 0.3, Math.abs(lv - 0.5) - 0.26);
        panelInk = Math.min(panelInk, smoothLine(Math.abs(boxD), 0.009, 0.012));
      } else {
        // Vertical seam + louver vents in lower half
        panelInk = Math.min(panelInk, smoothLine(Math.abs(lu - 0.42), 0.008, 0.012));
        if (lu > 0.48 && lu < 0.88 && lv > 0.16 && lv < 0.52) {
          const slat = Math.abs(((lv * 16.0) % 1) - 0.5);
          panelInk = Math.min(panelInk, smoothLine(slat, 0.08, 0.09) * 0.72 + 0.28);
        }
      }

      // Crisp corner rivet dots
      const rInset = 0.085;
      const rx = Math.min(Math.abs(lu - rInset), Math.abs(lu - (1.0 - rInset)));
      const ry = Math.min(Math.abs(lv - rInset), Math.abs(lv - (1.0 - rInset)));
      const rivetDist = Math.hypot(rx, ry);
      const rivet = smoothLine(rivetDist, 0.014, 0.012);
      panelInk = Math.min(panelInk, rivet * 0.82 + 0.18) * recessShade;

      // ---- G: Organic Concrete/Stone Fracture Cracks & Dry Stipple Dots ----
      const cwU = u + (crackWarpU(u, v) - 0.5) * 0.085;
      const cwV = v + (crackWarpV(u, v) - 0.5) * 0.085;
      const edgeMajor = worleyMajor(cwU, cwV);
      const edgeMinor = worleyMinor(cwU + 0.17, cwV + 0.41);
      const crackMajor = smoothLine(edgeMajor, 0.012, 0.022);
      const crackMinor = smoothLine(edgeMinor, 0.008, 0.018);
      const crackMask = Math.min(crackMajor, crackMinor * 0.65 + 0.35);

      const stipple = stippleGrid(u, v);
      const dotMask = stipple > 0.83 ? 1.0 - clamp((stipple - 0.83) * 5.2, 0, 0.72) : 1.0;
      const stoneG = clamp(crackMask * dotMask, 0, 1);

      // ---- B: Animated Comic Water-Ripple Contour Noise ----
      const wn = waterN1(u, v) * 0.48 + waterN2(u, v) * 0.34 + waterN3(u, v) * 0.18;
      // Smooth wave field with crisp contour ridges when sampled twice in shader
      const contour = 0.5 + 0.5 * Math.sin(wn * Math.PI * 4.0);
      const waterB = clamp(wn * 0.62 + contour * 0.38, 0, 1);

      // ---- A: Warm Moebius Brush Variation (integer U/V periods so REPEAT wrap is seamless) ----
      const brush = brushN1(u + v, v) * 0.45 + brushN2(u, v * 2) * 0.35 + brushN3(u, v) * 0.2;
      const brushA = clamp(0.45 + brush * 0.55, 0, 1);

      const idx = (y * size + x) * 4;
      data[idx] = Math.round(clamp(panelInk, 0, 1) * 255);
      data[idx + 1] = Math.round(stoneG * 255);
      data[idx + 2] = Math.round(waterB * 255);
      data[idx + 3] = Math.round(brushA * 255);
    }
  }

  return data;
}
