import { MAP_SIZE, TILE_SIZE, clamp } from '../../engine/math.js';
import { buildFilletedMaglevPath, getBridgeObbList, type BridgeObb, type FilletedClosedPath } from './maglevPath.js';
import type { GameMapLike, WorldTilePoint } from './constants.js';
import { maglevClearance } from './maglevClearance.js';

interface Anchor {
  x: number;
  z: number;
}

// Only vertical overpasses present on the original line may remain. Test
// continuous spans against each padded bridge rectangle, including the seam.
function intersectsBridge(path: FilletedClosedPath, br: BridgeObb) {
  return path.points.some((p, i) => {
    const q = path.points[(i + 1) % path.points.length];
    const hx = (q.x - p.x) * 0.5,
      hz = (q.z - p.z) * 0.5;
    const dx = p.x + hx - br.cx,
      dz = p.z + hz - br.cz;
    const along = dx * br.dx + dz * br.dz,
      across = dx * br.px + dz * br.pz;
    const u = hx * br.dx + hz * br.dz,
      v = hx * br.px + hz * br.pz;
    const l = br.halfLen + 1.5,
      w = br.halfWid + 1.5;
    return (
      Math.abs(along) <= l + Math.abs(u) &&
      Math.abs(across) <= w + Math.abs(v) &&
      Math.abs(v * along - u * across) <= Math.abs(v) * l + Math.abs(u) * w
    );
  });
}

/**
 * Relays and landmarks have already passed fairness and reachability checks.
 * Bend the railway locally instead of moving those objectives or their roads.
 * A point in the middle of a long run gets a new bend. At a corner, move the
 * existing waypoint instead, so there is enough length for the curve.
 */
export function clearRailObjectives(map: GameMapLike, initial: WorldTilePoint[], anchors: Anchor[]) {
  const original = buildFilletedMaglevPath(initial);
  const bridges = getBridgeObbList(map.bridges).filter((br) => !intersectsBridge(original, br));
  const gap = 2.65;
  let route = initial;
  for (const obj of anchors) {
    if (maglevClearance(route, obj.x, obj.z) >= gap) continue;
    let bestDist = Infinity,
      nearest = 0,
      t = 0;
    for (let i = 0; i < route.length; i++) {
      const a = route[i],
        b = route[(i + 1) % route.length],
        dx = b.x - a.x,
        dz = b.z - a.z;
      const f = clamp(((obj.x - a.x) * dx + (obj.z - a.z) * dz) / (dx * dx + dz * dz || 1), 0, 1);
      const d2 = (obj.x - a.x - f * dx) ** 2 + (obj.z - a.z - f * dz) ** 2;
      if (d2 < bestDist) {
        nearest = i;
        t = f;
        bestDist = d2;
      }
    }
    const next = (nearest + 1) % route.length,
      a = route[nearest],
      b = route[next];
    const dx = b.x - a.x,
      dz = b.z - a.z,
      length = Math.hypot(dx, dz);
    if (!length) continue;
    const insert = length * Math.min(t, 1 - t) > 13;
    const move = t < 0.5 ? nearest : next;
    const cx = insert ? a.x + dx * t : route[move].x,
      cz = insert ? a.z + dz * t : route[move].z;
    const preferred = (obj.x - a.x) * dz - (obj.z - a.z) * dx > 0 ? -1 : 1;
    // Validate the finished fillets, including every earlier objective and
    // bridge, not just the new waypoint. Prefer the smallest safe deviation.
    const protectedSites = anchors.filter((p) => p !== obj && maglevClearance(route, p.x, p.z) >= gap);
    search: for (let offset = TILE_SIZE; offset <= 14; offset += TILE_SIZE) {
      for (const sign of [preferred, -preferred]) {
        const tx = clamp(Math.floor((cx + (sign * offset * dz) / length) / TILE_SIZE), 6, MAP_SIZE - 7);
        const tz = clamp(Math.floor((cz - (sign * offset * dx) / length) / TILE_SIZE), 6, MAP_SIZE - 7);
        const candidate = route.slice();
        candidate.splice(insert ? nearest + 1 : move, insert ? 0 : 1, { tx, tz, ...map.tileToWorld(tx, tz) });
        if (maglevClearance(candidate, obj.x, obj.z) < gap) continue;
        if (protectedSites.some((p) => maglevClearance(candidate, p.x, p.z) < gap)) continue;
        const path = buildFilletedMaglevPath(candidate);
        if (bridges.some((br) => intersectsBridge(path, br))) continue;
        route = candidate;
        break search;
      }
    }
  }
  return route;
}

/** A terminal requires a straight approach for both the 5.4 m platform and
 * the locomotive overhang. Retain sub-tile centres so its flanking platforms
 * straddle the actual rails even on a diagonal line. */
export function platformCandidates(route: WorldTilePoint[]) {
  const path = buildFilletedMaglevPath(route);
  const candidates: WorldTilePoint[] = [];
  for (const [i, a] of path.points.entries()) {
    const len = (path.points[i + 1]?.cumDist ?? path.totalLen) - a.cumDist;
    const dx = Math.sin(a.yaw),
      dz = Math.cos(a.yaw);
    for (let d = 6; d <= len - 6; d += TILE_SIZE * 0.5) {
      const x = a.x + dx * d,
        z = a.z + dz * d;
      candidates.push({ x, z, tx: Math.floor(x / TILE_SIZE), tz: Math.floor(z / TILE_SIZE) });
    }
  }
  return candidates;
}
