/**
 * Per-map scene kit selection (#22, #55).
 *
 * Objective kits are always used. Scenic kits are chosen per map: the anchor-bound kits whose anchor
 * the map has (severed overpass, edge portals, tunnels, highway junctions), then kits drawn from the
 * map's MapTheme (#78; every preset and procedural map has one) on the map's own seeded stream, hero
 * first, so maps of one theme share a character and two seeds of one theme still differ. Reserves
 * stay inside the theme. Behind them stands a shared tail of small kits (`SHARED_SMALL_KIT_IDS`),
 * drawn only once the theme's own kits are placed and only until the #55 minimum is met. Pure and
 * deterministic.
 */

import type { MapTheme } from '../../types.js';
import { isSolarpunkTheme } from '../solarpunkPools.js';
import type { SceneKit } from './types.js';
import { TIER1_VIGNETTE_KITS } from './tier1Vignettes.js';
import { TIER2_SCATTER_KITS } from './tier2Scatter.js';

/** Scenic kits used on one map (the #55 table). */
export const SCENIC_KITS_PER_MAP_MIN = 10;
export const SCENIC_KITS_PER_MAP_MAX = 14;

/** Scenic sites on one map (the #55 table); objective kits are not counted. */
export const SCENIC_SITES_PER_MAP_MIN = 40;
export const SCENIC_SITES_PER_MAP_MAX = 60;

/**
 * Small scenic kits any theme may fall back on (#55, #78): the vignette and scatter tiers
 * (`TIER1_VIGNETTE_KITS`, `TIER2_SCATTER_KITS`) without their anchor-bound kits. No place or landmark
 * kit (`TIER3_PLACE_KITS`) is in it. They come after a theme's own kits, so a map whose theme kits
 * find too little room still reaches the #55 minimum without more copies of a landmark and without
 * raising any kit's cap.
 */
export const SHARED_SMALL_KIT_IDS: readonly string[] = [...TIER1_VIGNETTE_KITS, ...TIER2_SCATTER_KITS]
  .filter((k) => !k.rule && k.anchorBind === undefined && !k.startViewOnly)
  .map((k) => k.id);

/** Minimal seeded stream: `next()` in [0, 1). */
export interface SelectionRng {
  next(): number;
}

export interface SceneKitSelection {
  /** Objective kits, in registry order. */
  objective: SceneKit[];
  /** Anchor-bound scenic kits whose anchor exists on this map. */
  anchored: SceneKit[];
  /** Theme kits in draw order, hero first; past the kit target they are the map's reserves. */
  drawn: SceneKit[];
  /** Kits outside the theme. Always empty: a map's reserves stay inside its theme (#78). */
  reserves: SceneKit[];
  /**
   * Shared small kits outside the theme, in a seeded order (`SHARED_SMALL_KIT_IDS`). The composer draws
   * them only after the theme's kits and only while the map is under the #55 minimum. Empty with no
   * theme, where every free kit is already in the draw.
   */
  tail: SceneKit[];
  /** Total scenic kits the map aims to use (anchored + drawn), within the #55 range. */
  kitTarget: number;
  /** Scenic sites the map aims to place, within the #55 range. */
  siteTarget: number;
}

function seededShuffle<T>(items: readonly T[], rng: SelectionRng): T[] {
  const out = items.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng.next() * (i + 1));
    const t = out[i];
    out[i] = out[j];
    out[j] = t;
  }
  return out;
}

/**
 * Choose the map's scene kits (#78). This is the one place a MapTheme filters kits: the theme's own
 * kits make the pool, its hero kit is drawn first and the rest follow in a seeded order, and the
 * reserves stay inside the theme (the drawn kits past the kit target). Kit caps and spacing are the
 * registry's own. Anchor-bound kits dress structure the map already has (a tunnel, an edge portal,
 * the severed link, a highway junction), so they stand on any theme whose map has the anchor;
 * `hasAnchor` says whether it does. With no theme every free scenic kit is in the pool.
 *
 * The kit target is drawn in [10, 14] (never above the kits available) and the scenic site target in
 * [42, 54], leaving headroom on both sides of the #55 site range for kits that find fewer or more
 * sites than their share.
 */
export function selectSceneKits(
  kits: readonly SceneKit[],
  theme: MapTheme | null | undefined,
  rng: SelectionRng,
  hasAnchor: (kit: SceneKit) => boolean
): SceneKitSelection {
  const solarpunk = isSolarpunkTheme(theme);
  const isSpKit = (k: SceneKit): boolean => k.id.startsWith('sp_') || k.id.startsWith('rule_sp_');
  const matchesPack = (k: SceneKit): boolean => (solarpunk ? isSpKit(k) : !isSpKit(k));
  const objective = kits.filter((k) => Boolean(k.rule) && matchesPack(k));
  // A start-view-only kit (#81) is drawn by the start-view pass alone.
  const scenic = kits.filter((k) => !k.rule && !k.startViewOnly && matchesPack(k));
  const inTheme = theme && theme.kits.length > 0 ? new Set<string>([...theme.kits, theme.hero]) : null;
  const heroId = inTheme ? theme?.hero : undefined;
  const anchored = scenic.filter((k) => k.anchorBind !== undefined && hasAnchor(k));
  const free = scenic.filter((k) => k.anchorBind === undefined && (!inTheme || inTheme.has(k.id)));
  const hero = free.filter((k) => k.id === heroId);
  const drawn = [
    ...hero,
    ...seededShuffle(
      free.filter((k) => k.id !== heroId),
      rng
    ),
  ];
  const span = SCENIC_KITS_PER_MAP_MAX - SCENIC_KITS_PER_MAP_MIN + 1;
  const minTarget = solarpunk ? 12 : SCENIC_KITS_PER_MAP_MIN;
  const rawTarget = SCENIC_KITS_PER_MAP_MIN + Math.floor(rng.next() * span);
  const kitTarget = Math.min(anchored.length + drawn.length, Math.max(minTarget, rawTarget));
  const siteTarget = 42 + Math.floor(rng.next() * 13);
  const tailIds = new Set(SHARED_SMALL_KIT_IDS);
  const tail =
    inTheme && !solarpunk
      ? seededShuffle(
          scenic.filter((k) => tailIds.has(k.id) && !inTheme.has(k.id)),
          rng
        )
      : [];
  return { objective, anchored, drawn, reserves: [], tail, kitTarget, siteTarget };
}
