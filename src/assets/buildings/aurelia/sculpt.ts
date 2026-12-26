/** Shaping tools for Aurelia's yacht-like shells: skinned loops, tapered limbs, bevelled plates and glazed domes. */
import { MeshBuilder, VERTEX_STRIDE } from '../../../engine/meshBuilder.js';
import { forEachWeldedCorner } from '../../../engine/weldVertices.js';
import type { MaterialDef as Mat, Vec3Tuple as V } from '../../models.js';

type Paint = Mat | ((band: number, side: number) => Mat);

/**
 * Rounds off gentle joints and keeps hard corners. Each corner takes the area-weighted normal of the
 * faces around it that turn less than `degrees`, so broad panels stay flat and bevels roll into them.
 */
export function soften(m: MeshBuilder, degrees = 38): MeshBuilder {
  const v = m._verts;
  const limit = Math.cos((degrees * Math.PI) / 180);
  const faces = m.triangleCount;
  const area = new Float64Array(m.vertexCount);
  for (let f = 0; f < faces; f++) {
    const a = m._indices[f * 3] * VERTEX_STRIDE,
      b = m._indices[f * 3 + 1] * VERTEX_STRIDE,
      c = m._indices[f * 3 + 2] * VERTEX_STRIDE;
    const [ux, uy, uz] = [v[b] - v[a], v[b + 1] - v[a + 1], v[b + 2] - v[a + 2]];
    const [wx, wy, wz] = [v[c] - v[a], v[c + 1] - v[a + 1], v[c + 2] - v[a + 2]];
    const weight = Math.hypot(uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx);
    for (let k = 0; k < 3; k++) area[m._indices[f * 3 + k]] += weight;
  }
  const flat = v.slice();
  forEachWeldedCorner(flat, 4096, (corners, count) => {
    for (let c = 0; c < count; c++) {
      const at = corners[c];
      let [sx, sy, sz] = [0, 0, 0];
      for (let d = 0; d < count; d++) {
        const n = corners[d] + 3;
        if (flat[at + 3] * flat[n] + flat[at + 4] * flat[n + 1] + flat[at + 5] * flat[n + 2] < limit) continue;
        const weight = area[Math.floor(n / VERTEX_STRIDE)];
        sx += flat[n] * weight;
        sy += flat[n + 1] * weight;
        sz += flat[n + 2] * weight;
      }
      const length = Math.hypot(sx, sy, sz) || 1;
      v[at + 3] = sx / length;
      v[at + 4] = sy / length;
      v[at + 5] = sz / length;
    }
  });
  return m;
}

function centre(loop: V[]): V {
  const sum: V = [0, 0, 0];
  for (const p of loop) for (let i = 0; i < 3; i++) sum[i] += p[i] / loop.length;
  return sum;
}

/** Skin convex loops that share a point count. The winding follows from the direction they advance in. */
export function skin(m: MeshBuilder, loops: V[][], paint: Paint, caps = true) {
  const mat = (band: number, side: number) => (typeof paint === 'function' ? paint(band, side) : paint);
  const n = loops[0].length,
    last = loops.length - 1;
  const from = centre(loops[0]),
    to = centre(loops[last]);
  const ahead: V = [to[0] - from[0], to[1] - from[1], to[2] - from[2]];
  let turn = 0;
  for (const loop of loops) {
    const c = centre(loop);
    loop.forEach((p, i) => {
      const q = loop[(i + 1) % n];
      const [ax, ay, az] = [p[0] - c[0], p[1] - c[1], p[2] - c[2]];
      const [bx, by, bz] = [q[0] - c[0], q[1] - c[1], q[2] - c[2]];
      turn += (ay * bz - az * by) * ahead[0] + (az * bx - ax * bz) * ahead[1] + (ax * by - ay * bx) * ahead[2];
    });
  }
  for (let j = 0; j < last; j++)
    for (let i = 0; i < n; i++) {
      const k = (i + 1) % n,
        [a, b] = [loops[j], loops[j + 1]];
      if (turn < 0) m.addQuad(a[i], b[i], b[k], a[k], mat(j, i));
      else m.addQuad(a[i], a[k], b[k], b[i], mat(j, i));
    }
  if (!caps) return;
  for (let i = 1; i < n - 1; i++) {
    m.addTriangle(loops[0][0], loops[0][i], loops[0][i + 1], null, null, null, mat(0, -1), [
      -ahead[0],
      -ahead[1],
      -ahead[2],
    ]);
    m.addTriangle(loops[last][0], loops[last][i], loops[last][i + 1], null, null, null, mat(last - 1, -1), ahead);
  }
}

type Joint = [x: number, y: number, z: number, radius: number, material?: Mat];
/** A limb, hose or horn: an n-sided section swept through joints with their own radii. */
export function bone(m: MeshBuilder, joints: Joint[], n: number, mat: Mat, flat = 1) {
  const loops = joints.map(([x, y, z, r], i): V[] => {
    const a = joints[Math.max(0, i - 1)],
      b = joints[Math.min(joints.length - 1, i + 1)];
    let [tx, ty, tz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const l = Math.hypot(tx, ty, tz) || 1;
    [tx, ty, tz] = [tx / l, ty / l, tz / l];
    const up: V = Math.abs(ty) < 0.9 ? [0, 1, 0] : [0, 0, 1];
    let [bx, by, bz] = [ty * up[2] - tz * up[1], tz * up[0] - tx * up[2], tx * up[1] - ty * up[0]];
    const k = Math.hypot(bx, by, bz) || 1;
    [bx, by, bz] = [bx / k, by / k, bz / k];
    const [nx, ny, nz] = [by * tz - bz * ty, bz * tx - bx * tz, bx * ty - by * tx];
    return Array.from({ length: n }, (_, s) => {
      const angle = ((s + 0.5) / n) * Math.PI * 2;
      const c = Math.cos(angle) * r,
        q = Math.sin(angle) * r * flat;
      return [x + bx * c + nx * q, y + by * c + ny * q, z + bz * c + nz * q];
    });
  });
  skin(m, loops, (band) => joints[band + 1][4] ?? mat);
}

/** Thick armour cut from a convex outline in XY, bevelled on the face it turns towards +Z. */
export function plate(outline: [number, number][], depth: number, bevel: number, face: Mat, edge: Mat): MeshBuilder {
  const n = outline.length;
  let area = 0;
  outline.forEach(([x, y], i) => {
    const [u, w] = outline[(i + 1) % n];
    area += x * w - u * y;
  });
  const sign = Math.sign(area);
  const inset = outline.map(([x, y], i): V => {
    const [ax, ay] = outline[(i + n - 1) % n],
      [bx, by] = outline[(i + 1) % n];
    const la = Math.hypot(x - ax, y - ay),
      lb = Math.hypot(bx - x, by - y);
    const [px, py] = [(-sign * (y - ay)) / la, (sign * (x - ax)) / la];
    const [qx, qy] = [(-sign * (by - y)) / lb, (sign * (bx - x)) / lb];
    const reach = bevel / Math.max(0.3, 1 + px * qx + py * qy);
    return [x + (px + qx) * reach, y + (py + qy) * reach, depth];
  });
  const m = new MeshBuilder();
  const rim = (z: number) => outline.map(([x, y]): V => [x, y, z]);
  skin(m, [rim(0), rim(depth - bevel), inset], (band, side) => (side < 0 && band ? face : edge));
  return m;
}

/** Ribbed glasshouse. Every facet edge of the glazing runs along a gilded rib. */
export function glasshouse(
  m: MeshBuilder,
  [x, y, z]: V,
  [r, h]: [number, number],
  { ribs = 8, rows = 3, open = 0.16, width = 0.11, squash = 1 },
  glass: (row: number, pane: number) => Mat,
  rib: Mat
) {
  const loops: V[][] = [];
  for (let j = 0; j <= rows; j++) {
    const lift = (Math.PI / 2) * (1 - open) * (j / rows);
    const ring = Math.cos(lift) * r;
    loops.push(
      Array.from({ length: ribs * 2 }, (_, i): V => {
        const a = ((Math.floor(i / 2) + (i % 2 ? width : -width)) / ribs) * Math.PI * 2;
        return [x + Math.sin(a) * ring, y + Math.sin(lift) * h, z + Math.cos(a) * ring * squash];
      })
    );
  }
  skin(m, loops, (band, side) => (side < 0 || side % 2 === 0 ? rib : glass(band, side >> 1)));
}

/**
 * A yacht hull. Each frame has a flat keel, a widest beam, a gunwale and a narrower crowned deck, so the
 * topsides, shoulders and deck can each carry their own colour from bow to stern.
 */
type Frame = [z: number, beam: number, keel: number, water: number, gunwale: number, deck: number, dx?: number];
export interface Livery {
  deck: Mat;
  shoulder: Mat;
  side: Mat;
  keel: Mat;
}
export function hull(m: MeshBuilder, x: number, rows: Frame[], { deck, shoulder, side, keel }: Livery, crown = 0.46) {
  const panels = [keel, keel, side, shoulder, deck, shoulder, side, keel];
  const loops = rows.map(([z, w, y0, y1, y2, y3, dx = 0]): V[] => {
    const c = x + dx;
    return [
      [c - w * 0.5, y0, z],
      [c + w * 0.5, y0, z],
      [c + w, y1, z],
      [c + w * 0.86, y2, z],
      [c + w * crown, y3, z],
      [c - w * crown, y3, z],
      [c - w * 0.86, y2, z],
      [c - w, y1, z],
    ];
  });
  skin(m, loops, (_, i) => (i < 0 ? keel : panels[i]));
}

type Station = [x: number, y: number, halfWidth: number, thickness: number, top?: Mat];
/**
 * A sail or petal swept through an XY path, widest across Z. Run the path from the ground up and in
 * towards the middle, and the crest faces out. The rim on both sides takes the trim colour.
 */
export function sweep(m: MeshBuilder, path: Station[], top: Mat, trim: Mat, under: Mat) {
  const loops = path.map(([x, y, w, t], i): V[] => {
    const [ax, ay] = path[Math.max(0, i - 1)],
      [bx, by] = path[Math.min(path.length - 1, i + 1)];
    const l = Math.hypot(bx - ax, by - ay) || 1;
    const [nx, ny] = [((by - ay) / l) * t, (-(bx - ax) / l) * t];
    return [
      [x + nx, y + ny, w * 0.7],
      [x, y, w],
      [x - nx, y - ny, w * 0.6],
      [x - nx, y - ny, -w * 0.6],
      [x, y, -w],
      [x + nx, y + ny, -w * 0.7],
    ];
  });
  skin(m, loops, (band, side) => (side === 5 ? (path[band + 1][4] ?? top) : side === 2 ? under : trim));
}
