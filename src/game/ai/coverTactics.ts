/**
 * AI use of infantry cover fields (#112).
 *
 * What "the AI uses cover" means in play:
 * - A defending or staging infantry group stands in a known field within reach of home, on the
 *   team's own side of the nearest known enemy base.
 * - An attacking infantry group stages through a known field near its target when one exists.
 *
 * Callers pass only fields the team has explored (`AIPerceptionSnapshot.knownCoverFields`), so
 * the AI never goes for a field it has not seen. These helpers are pure.
 */

export interface CoverSpot {
  id?: string;
  x: number;
  z: number;
  radius: number;
}

/** How far from home (world units) a field may be to serve as the staging position. */
export const COVER_STAGING_REACH = 150;
/** A field this close to home (world units) is part of the base: the garrison reserve may hold it too. */
export const COVER_RESERVE_REACH = 45;
/** Most infantry the commander holds in a staging field at once. */
export const COVER_FIELD_CAPACITY = 6;
/** An attack staging field must be within this distance of the target (world units). */
export const COVER_ATTACK_STAGING_RANGE = 40;
/** A unit closer than `radius * COVER_SEATED_FRACTION` to the field centre counts as in place. */
export const COVER_SEATED_FRACTION = 0.75;

function d2(ax: number, az: number, bx: number, bz: number): number {
  return Math.hypot(ax - bx, az - bz);
}

function isUsable(f: CoverSpot | null | undefined): f is CoverSpot {
  return Boolean(f && Number.isFinite(f.x) && Number.isFinite(f.z) && f.radius > 0);
}

function tieBreak(a: CoverSpot, b: CoverSpot): number {
  const ia = String(a.id ?? '');
  const ib = String(b.id ?? '');
  if (ia !== ib) return ia < ib ? -1 : 1;
  return a.x - b.x || a.z - b.z;
}

function pickBestCoverField(
  fields: ReadonlyArray<CoverSpot | null | undefined>,
  scoreField: (f: CoverSpot) => number | null
): CoverSpot | null {
  let best: CoverSpot | null = null;
  let bestD = Infinity;
  for (let i = 0; i < fields.length; i++) {
    const f = fields[i];
    if (!isUsable(f)) continue;
    const dist = scoreField(f);
    if (dist === null) continue;
    if (dist < bestD || (dist === bestD && best && tieBreak(f, best) < 0)) {
      best = f;
      bestD = dist;
    }
  }
  return best;
}

/**
 * Staging field for a defending or idle infantry group: the known field nearest home within
 * `reach`, and nearer home than `enemyAnchor` (the nearest known enemy base) when one is known.
 */
export function pickStagingCoverField(
  fields: ReadonlyArray<CoverSpot | null | undefined>,
  home: { x: number; z: number },
  enemyAnchor: { x: number; z: number } | null,
  reach = COVER_STAGING_REACH
): CoverSpot | null {
  return pickBestCoverField(fields, (f) => {
    const dHome = d2(f.x, f.z, home.x, home.z);
    if (dHome > reach) return null;
    if (enemyAnchor && dHome >= d2(f.x, f.z, enemyAnchor.x, enemyAnchor.z)) return null;
    return dHome;
  });
}

/**
 * Staging field for an attacking infantry group at `from` going for `target`: a known field more
 * than 10 and at most `range` from the target, on the approach (nearer `from` than the target is)
 * and more than 14 from the group. The one nearest the target wins.
 */
export function pickAttackCoverField(
  fields: ReadonlyArray<CoverSpot | null | undefined>,
  target: { x: number; z: number },
  from: { x: number; z: number },
  range = COVER_ATTACK_STAGING_RANGE
): CoverSpot | null {
  const dFromTarget = d2(from.x, from.z, target.x, target.z);
  return pickBestCoverField(fields, (f) => {
    const dTarget = d2(f.x, f.z, target.x, target.z);
    if (dTarget <= 10 || dTarget > range) return null;
    const dFrom = d2(f.x, f.z, from.x, from.z);
    if (dFrom <= 14 || dFrom >= dFromTarget) return null;
    return dTarget;
  });
}
