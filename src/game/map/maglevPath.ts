import { TILE_SIZE, WORLD_SIZE, clamp } from '../../engine/math.js';

export interface FilletedPathPoint {
  x: number;
  z: number;
  yaw: number;
  cumDist: number;
}

export interface FilletedClosedPath {
  points: FilletedPathPoint[];
  totalLen: number;
}

export function buildFilletedMaglevPath(
  rawPoints: ReadonlyArray<{ x: number; z: number }>,
  cornerRadius = 8.0,
  arcSteps = 8
): FilletedClosedPath {
  const n = rawPoints.length;
  if (n < 2) return { points: [], totalLen: 0 };

  const clean: Array<{ x: number; z: number }> = [];
  for (let i = 0; i < n; i++) {
    const p = rawPoints[i];
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.z)) continue;
    const prev = clean[clean.length - 1];
    if (!prev || Math.hypot(p.x - prev.x, p.z - prev.z) > 0.5) {
      clean.push({ x: p.x, z: p.z });
    }
  }
  if (
    clean.length > 2 &&
    Math.hypot(clean[0].x - clean[clean.length - 1].x, clean[0].z - clean[clean.length - 1].z) < 0.5
  ) {
    clean.pop();
  }
  // Bridge detours can double back on the very same rail. Rounding that
  // hairpin would spin the locomotive in place and put its nose off the
  // guideway. Remove only exact retraces and resulting duplicate points.
  for (let i = 0; i < clean.length && clean.length > 3;) {
    const a = clean[(i + clean.length - 1) % clean.length],
      b = clean[i],
      c = clean[(i + 1) % clean.length];
    const dx = b.x - a.x,
      dz = b.z - a.z,
      ex = c.x - b.x,
      ez = c.z - b.z;
    if (dx * ez === dz * ex && dx * ex + dz * ez <= 0) {
      clean.splice(i, 1);
      i = Math.max(0, i - 1);
    } else i++;
  }
  const m = clean.length;
  if (m < 2) return { points: [], totalLen: 0 };

  const rawVerts: Array<{ x: number; z: number }> = [];
  if (m === 2) {
    rawVerts.push(clean[0], clean[1]);
  } else {
    for (let i = 0; i < m; i++) {
      const prev = clean[(i - 1 + m) % m];
      const curr = clean[i];
      const next = clean[(i + 1) % m];
      const inDx = prev.x - curr.x;
      const inDz = prev.z - curr.z;
      const outDx = next.x - curr.x;
      const outDz = next.z - curr.z;
      const lenIn = Math.hypot(inDx, inDz);
      const lenOut = Math.hypot(outDx, outDz);
      if (lenIn < 1e-3 || lenOut < 1e-3) {
        rawVerts.push({ x: curr.x, z: curr.z });
        continue;
      }
      const uInX = inDx / lenIn;
      const uInZ = inDz / lenIn;
      const uOutX = outDx / lenOut;
      const uOutZ = outDz / lenOut;
      const dot = clamp(-(uInX * uOutX + uInZ * uOutZ), -1, 1);
      // Skip fillet if practically collinear
      if (dot > 0.996) {
        rawVerts.push({ x: curr.x, z: curr.z });
        continue;
      }
      const r = Math.min(cornerRadius, lenIn * 0.42, lenOut * 0.42);
      const pInX = curr.x + uInX * r;
      const pInZ = curr.z + uInZ * r;
      const pOutX = curr.x + uOutX * r;
      const pOutZ = curr.z + uOutZ * r;
      const steps = Math.max(3, arcSteps);
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        const omt = 1 - t;
        const bx = omt * omt * pInX + 2 * omt * t * curr.x + t * t * pOutX;
        const bz = omt * omt * pInZ + 2 * omt * t * curr.z + t * t * pOutZ;
        const last = rawVerts[rawVerts.length - 1];
        if (!last || Math.hypot(bx - last.x, bz - last.z) > 0.15) {
          rawVerts.push({ x: bx, z: bz });
        }
      }
    }
  }

  const k = rawVerts.length;
  if (k < 2) return { points: [], totalLen: 0 };

  const points: FilletedPathPoint[] = [];
  let cumDist = 0;
  for (let i = 0; i < k; i++) {
    const a = rawVerts[i];
    const b = rawVerts[(i + 1) % k];
    const segLen = Math.hypot(b.x - a.x, b.z - a.z);
    const yaw = segLen > 1e-4 ? Math.atan2(b.x - a.x, b.z - a.z) : 0;
    points.push({ x: a.x, z: a.z, yaw, cumDist });
    cumDist += segLen;
  }

  return { points, totalLen: Math.max(0.01, cumDist) };
}

export function sampleClosedPath(
  path: FilletedClosedPath | null | undefined,
  dist: number,
  out?: { x: number; z: number; yaw: number }
): { x: number; z: number; yaw: number } {
  const pts = path?.points;
  const total = path?.totalLen || 0;
  if (!pts || pts.length === 0 || total <= 0) {
    if (out) {
      out.x = WORLD_SIZE * 0.5;
      out.z = WORLD_SIZE * 0.5;
      out.yaw = 0;
      return out;
    }
    return { x: WORLD_SIZE * 0.5, z: WORLD_SIZE * 0.5, yaw: 0 };
  }
  if (pts.length === 1) {
    if (out) {
      out.x = pts[0].x;
      out.z = pts[0].z;
      out.yaw = pts[0].yaw;
      return out;
    }
    return { x: pts[0].x, z: pts[0].z, yaw: pts[0].yaw };
  }

  const d = ((dist % total) + total) % total;
  const n = pts.length;
  let idx = n - 1;
  let lo = 0;
  let hi = n - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (pts[mid].cumDist <= d) {
      idx = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  const a = pts[idx];
  const b = pts[(idx + 1) % n];
  const nextDist = idx === n - 1 ? total : b.cumDist;
  const segLen = Math.max(1e-4, nextDist - a.cumDist);
  const t = clamp((d - a.cumDist) / segLen, 0, 1);
  const x = a.x + (b.x - a.x) * t;
  const z = a.z + (b.z - a.z) * t;
  const yaw = Math.atan2(b.x - a.x, b.z - a.z);
  if (out) {
    out.x = x;
    out.z = z;
    out.yaw = yaw;
    return out;
  }
  return { x, z, yaw };
}

/** Exact closest point on the same piecewise-linear loop used by the train. */
export function projectMaglevPath(path: FilletedClosedPath, x: number, z: number) {
  let best = Infinity,
    arcDist = 0;
  const pts = path.points;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i],
      b = pts[(i + 1) % pts.length];
    const dx = b.x - a.x,
      dz = b.z - a.z;
    const lenSq = dx * dx + dz * dz;
    if (!lenSq) continue;
    const t = clamp(((x - a.x) * dx + (z - a.z) * dz) / lenSq, 0, 1);
    const d2 = (x - a.x - t * dx) ** 2 + (z - a.z - t * dz) ** 2;
    if (d2 < best) {
      best = d2;
      arcDist = a.cumDist + t * Math.sqrt(lenSq);
    }
  }
  return { arcDist, ...sampleClosedPath(path, arcDist) };
}

const _bridgeObbCache = new WeakMap<
  ReadonlyArray<Record<string, any>>,
  { mask: number; len: number; obbs: BridgeObb[] }
>();

export interface BridgeObb {
  cx: number;
  cz: number;
  dx: number;
  dz: number;
  px: number;
  pz: number;
  halfLen: number;
  halfWid: number;
  deckY: number;
}

export function getBridgeObbList(bridges: ReadonlyArray<Record<string, any>> | undefined | null): BridgeObb[] {
  if (!Array.isArray(bridges) || bridges.length === 0) return [];
  const len = bridges.length;
  let mask = 0;
  for (let i = 0; i < len; i++) {
    const br = bridges[i];
    if (br && br.state !== 'destroyed') mask |= 1 << (i & 30);
  }
  const cached = _bridgeObbCache.get(bridges);
  if (cached && cached.len === len && cached.mask === mask) return cached.obbs;
  const out: BridgeObb[] = [];
  for (let i = 0; i < bridges.length; i++) {
    const br = bridges[i];
    if (!br || br.state === 'destroyed') continue;
    const lenTiles = Number(br.length) || 6;
    const axis = br.axis || 'z';
    const cx =
      typeof br.x === 'number'
        ? br.x
        : typeof br.wx === 'number'
          ? br.wx
          : ((Number(br.tx) || 0) + (axis === 'x' ? lenTiles * 0.5 : 0.5)) * TILE_SIZE;
    const cz =
      typeof br.z === 'number'
        ? br.z
        : typeof br.wz === 'number'
          ? br.wz
          : ((Number(br.tz) || 0) + (axis === 'z' ? lenTiles * 0.5 : 0.5)) * TILE_SIZE;
    const yaw = typeof br.yaw === 'number' && Number.isFinite(br.yaw) ? br.yaw : axis === 'x' ? Math.PI * 0.5 : 0;
    const dx = Math.sin(yaw);
    const dz = Math.cos(yaw);
    out.push({
      cx,
      cz,
      dx,
      dz,
      px: Math.cos(yaw),
      pz: -Math.sin(yaw),
      halfLen: lenTiles * TILE_SIZE * 0.5 + 1.8,
      halfWid: 3.4,
      deckY: typeof br.y === 'number' && Number.isFinite(br.y) ? br.y : 0.22,
    });
  }
  _bridgeObbCache.set(bridges, { mask, len, obbs: out });
  return out;
}

export function distanceToBridgeObb(wx: number, wz: number, obb: BridgeObb, padLong = 0, padLat = 0): number {
  const vx = wx - obb.cx;
  const vz = wz - obb.cz;
  const along = Math.abs(vx * obb.dx + vz * obb.dz) - (obb.halfLen + padLong);
  const perp = Math.abs(vx * obb.px + vz * obb.pz) - (obb.halfWid + padLat);
  const ox = Math.max(along, 0);
  const oz = Math.max(perp, 0);
  return Math.hypot(ox, oz);
}
