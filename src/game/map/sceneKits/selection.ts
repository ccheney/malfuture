/**
 * Per-map scene kit selection (#22, #55).
 *
 * Objective kits are always used. Scenic kits are chosen per map: the anchor-bound kits whose anchor
 * the map has (severed overpass, edge portals, tunnels, highway junctions), then kits drawn from the
 * map theme's pool on the map's own seeded stream, so maps of one theme share a character and two
 * seeds of one theme still differ. A preset reads the `theme` of its catalog entry; a procedural map
 * reads its configured theme. Kits outside the pool follow as reserves, used only when a drawn kit
 * finds no site on the map. Pure and deterministic.
 */

import type { SceneKit } from './types.js';

/** Scenic kits used on one map (the #55 table). */
export const SCENIC_KITS_PER_MAP_MIN = 10;
export const SCENIC_KITS_PER_MAP_MAX = 14;

/** Scenic sites on one map (the #55 table); objective kits are not counted. */
export const SCENIC_SITES_PER_MAP_MIN = 40;
export const SCENIC_SITES_PER_MAP_MAX = 60;

/** Scenic kit pools by map theme, in no particular order (the draw is seeded). */
export const THEME_SCENE_KIT_POOLS: Readonly<Record<string, readonly string[]>> = {
  megacity: [
    'billboard_forest',
    'transit_kiosk_plaza',
    'neon_shanty_cluster',
    'roadside_motor_pool',
    'logistics_helipad_depot',
    'crate_depot',
    'highway_toll_checkpoint',
    'frontier_sign_gantry',
    'monorail_transfer_overpass',
    'orbital_refuel_stop',
    'comm_array_outpost',
    'grid_power_substation',
    'listening_post',
    'hydroponic_outpost',
  ],
  wasteland: [
    'convoy_wreckage',
    'scrap_salvage_lot',
    'relay_checkpoint',
    'solar_field',
    'roadside_motor_pool',
    'comm_array_outpost',
    'listening_post',
    'crate_depot',
    'orbital_refuel_stop',
    'frontier_sign_gantry',
    'highway_toll_checkpoint',
    'neon_shanty_cluster',
    'grid_power_substation',
    'capacitor_bank',
  ],
  acid_marsh: [
    'acid_sluice_control',
    'marsh_monitoring_rig',
    'water_works',
    'pump_station',
    'waterfront_cargo_harbor',
    'bio_conservatory_glade',
    'hydroponic_outpost',
    'scrap_salvage_lot',
    'relay_checkpoint',
    'comm_array_outpost',
    'convoy_wreckage',
    'listening_post',
    'neon_shanty_cluster',
  ],
  voltaic_caldera: [
    'geothermal_flare_station',
    'capacitor_bank',
    'grid_power_substation',
    'solar_field',
    'pump_station',
    'listening_post',
    'comm_array_outpost',
    'relay_checkpoint',
    'logistics_helipad_depot',
    'convoy_wreckage',
    'scrap_salvage_lot',
    'water_works',
    'monorail_transfer_overpass',
  ],
};

/** Minimal seeded stream: `next()` in [0, 1). */
export interface SelectionRng {
  next(): number;
}

export interface SceneKitSelection {
  /** Objective kits, in registry order. */
  objective: SceneKit[];
  /** Anchor-bound scenic kits whose anchor exists on this map. */
  anchored: SceneKit[];
  /** Theme-pool kits in draw order; the first `drawTarget` are the map's picks, the rest reserves. */
  drawn: SceneKit[];
  /** Kits outside the theme pool, in draw order, used only when the drawn kits find too few sites. */
  reserves: SceneKit[];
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
 * Choose the map's scene kits. `hasAnchor` says whether an anchor-bound kit's anchor exists here.
 * The kit target is drawn in [10, 14] and the scenic site target in [42, 54], leaving headroom on
 * both sides of the #55 site range for kits that find fewer or more sites than their share.
 */
export function selectSceneKits(
  kits: readonly SceneKit[],
  theme: string | undefined,
  rng: SelectionRng,
  hasAnchor: (kit: SceneKit) => boolean
): SceneKitSelection {
  const objective = kits.filter((k) => Boolean(k.rule));
  const scenic = kits.filter((k) => !k.rule);
  const anchored = scenic.filter((k) => k.anchorBind !== undefined && hasAnchor(k));
  const pool = THEME_SCENE_KIT_POOLS[theme ?? ''] ?? THEME_SCENE_KIT_POOLS.wasteland;
  const poolSet = new Set(pool);
  const free = scenic.filter((k) => k.anchorBind === undefined);
  const drawn = seededShuffle(
    free.filter((k) => poolSet.has(k.id)),
    rng
  );
  const reserves = seededShuffle(
    free.filter((k) => !poolSet.has(k.id)),
    rng
  );
  const span = SCENIC_KITS_PER_MAP_MAX - SCENIC_KITS_PER_MAP_MIN + 1;
  const kitTarget = SCENIC_KITS_PER_MAP_MIN + Math.floor(rng.next() * span);
  const siteTarget = 42 + Math.floor(rng.next() * 13);
  return { objective, anchored, drawn, reserves, kitTarget, siteTarget };
}
