/**
 * MapTheme contract, natural scatter sets, theme packs, and deterministic helpers (#78, #79).
 * Strictly independent of src/engine/render, src/ui, and src/ai, with zero non-deterministic calls.
 */

import type { MapTheme, NaturalSetId, ZoneId } from '../types.js';
import type { SceneKit } from './sceneKits/types.js';
import { TIER1_VIGNETTE_KITS } from './sceneKits/tier1Vignettes.js';

const TIER1_KIT_IDS = new Set<string>(TIER1_VIGNETTE_KITS.map((k) => k.id));

export type { MapTheme };

export interface NaturalSetSpec {
  id: NaturalSetId;
  rockProps: readonly string[];
  treeProps: readonly string[];
  fernProps: readonly string[];
  bushProps: readonly string[];
  isletProps: readonly string[];
  ambientProps: readonly string[];
  allowedProps: ReadonlySet<string>;
}

function makeNaturalSet(
  id: NaturalSetId,
  rockProps: readonly string[],
  treeProps: readonly string[],
  fernProps: readonly string[],
  bushProps: readonly string[],
  isletProps: readonly string[],
  ambientProps: readonly string[]
): NaturalSetSpec {
  return {
    id,
    rockProps,
    treeProps,
    fernProps,
    bushProps,
    isletProps,
    ambientProps,
    allowedProps: new Set([...rockProps, ...treeProps, ...fernProps, ...bushProps, ...isletProps, ...ambientProps]),
  };
}

export const NATURAL_SETS: Readonly<Record<NaturalSetId, NaturalSetSpec>> = {
  arid: makeNaturalSet(
    'arid',
    ['rockCrag', 'boulderField', 'rockSpire'],
    ['deadTree', 'stumpCluster'],
    ['dryGrassTuft', 'thornScrub'],
    ['thornScrub', 'dryGrassTuft', 'bushMoss'],
    ['acidIslet'],
    ['dustDevilVortex', 'scavengerDroneFlock']
  ),
  urban_scrub: makeNaturalSet(
    'urban_scrub',
    ['rockCrag', 'boulderField'],
    ['treeCluster', 'cyberPineGrove', 'stumpCluster'],
    ['dryGrassTuft', 'sporeFern'],
    ['bushMoss', 'thornScrub', 'dryGrassTuft'],
    ['acidIslet'],
    ['scavengerDroneFlock']
  ),
  marsh: makeNaturalSet(
    'marsh',
    ['rockCrag', 'boulderField'],
    ['treeCluster', 'deadTree', 'stumpCluster'],
    ['reedBed', 'marshFungus', 'sporeFern'],
    ['bushMoss', 'reedBed', 'marshFungus'],
    ['acidIslet'],
    ['ashMothSwarm']
  ),
  volcanic: makeNaturalSet(
    'volcanic',
    ['rockSpire', 'boulderField', 'rockCrag'],
    ['deadTree', 'stumpCluster'],
    ['thornScrub', 'dryGrassTuft'],
    ['thornScrub', 'dryGrassTuft'],
    ['acidIslet'],
    ['ashMothSwarm', 'dustDevilVortex']
  ),
  coastal: makeNaturalSet(
    'coastal',
    ['boulderField', 'rockCrag'],
    ['treeCluster', 'cyberPineGrove'],
    ['reedBed', 'sporeFern'],
    ['bushMoss', 'reedBed'],
    ['acidIslet'],
    ['scavengerDroneFlock']
  ),
  highland: makeNaturalSet(
    'highland',
    ['rockSpire', 'rockCrag', 'boulderField'],
    ['cyberPineGrove', 'stumpCluster', 'deadTree'],
    ['dryGrassTuft', 'sporeFern'],
    ['thornScrub', 'bushMoss', 'dryGrassTuft'],
    ['acidIslet'],
    ['dustDevilVortex', 'ashMothSwarm']
  ),
};

export const ARCHETYPE_THEMES: Record<string, MapTheme> = {
  wasteland: {
    id: 'wasteland',
    brief: 'Sun-bleached frontier highways, breaker yards, and buried orbital wreckage.',
    ground: ['#704c3a', '#4a3830', '#966346'],
    zoneMix: {
      scrap_wastes: 1.55,
      industrial_fringe: 1.25,
      energy_belt: 1.15,
      open_flats: 1.1,
      crystal_blight: 0.75,
      waterfront: 0.7,
    },
    hero: 'crashed_ship',
    kits: [
      'crashed_ship',
      'sector_edge_blast_portal',
      'convoy_wreckage',
      'crate_depot',
      'solar_field',
      'scrap_salvage_lot',
      'severed_overpass',
      'roadside_motor_pool',
      'frontier_sign_gantry',
      'relay_checkpoint',
      'pump_station',
      'scrapyard_breaker',
      'quarry_crusher_pit',
      'sign_boneyard_lot',
    ],
    districtStyles: [1, 5, 7],
    naturalSet: 'arid',
    sky: { time: 0.28, lockNight: false, weatherBias: 'windstorm', haze: '#c79772' },
    signTone: 'frontier',
    ambience: 'wind_dust',
    music: 'frontier_rust',
  },
  megacity: {
    id: 'megacity',
    brief: 'Dense corporate arcologies, elevated transit arteries, and neon freight hubs.',
    ground: ['#3e434f', '#282c36', '#566173'],
    zoneMix: {
      market_fringe: 1.55,
      industrial_fringe: 1.3,
      border: 1.25,
      waterfront: 1.05,
      scrap_wastes: 0.75,
    },
    hero: 'monorail_transfer_overpass',
    kits: [
      'monorail_transfer_overpass',
      'highway_toll_checkpoint',
      'logistics_helipad_depot',
      'acid_sluice_control',
      'billboard_forest',
      'highway_interchange',
      'transit_kiosk_plaza',
      'neon_shanty_cluster',
      'crate_depot',
      'comm_array_outpost',
      'container_freight_yard',
      'shanty_settlement',
      'megastructure_remnant',
      'border_wall_checkpoint',
    ],
    districtStyles: [0, 4, 6],
    naturalSet: 'urban_scrub',
    sky: { time: 0.24, lockNight: false, weatherBias: 'rain', haze: '#697fa3' },
    signTone: 'corporate',
    ambience: 'urban_hum',
    music: 'neon_pulse',
  },
  acid_marsh: {
    id: 'acid_marsh',
    brief: 'Contaminated delta channels, bio-conservatories, and chemical sluice stations.',
    ground: ['#324a3e', '#23342c', '#4e6f56'],
    zoneMix: {
      waterfront: 1.55,
      crystal_blight: 1.45,
      energy_belt: 1.1,
      open_flats: 0.9,
      industrial_fringe: 1.05,
    },
    hero: 'greenhouse_farm',
    kits: [
      'greenhouse_farm',
      'highway_toll_checkpoint',
      'bio_conservatory_glade',
      'acid_sluice_control',
      'waterfront_cargo_harbor',
      'water_works',
      'marsh_monitoring_rig',
      'hydroponic_outpost',
      'pump_station',
      'listening_post',
      'severed_overpass',
      'landfill_flare_pit',
      'wind_turbine_ridge',
      'tank_farm_depot',
    ],
    districtStyles: [2, 8, 5],
    naturalSet: 'marsh',
    sky: { time: 0.31, lockNight: false, weatherBias: 'rain', haze: '#5d8a72' },
    signTone: 'bio',
    ambience: 'marsh_mire',
    music: 'toxic_drift',
  },
  voltaic_caldera: {
    id: 'voltaic_caldera',
    brief: 'Basalt power grids, flare stacks, capacitor ridges, and storm-charged substations.',
    ground: ['#363844', '#262730', '#5a5046'],
    zoneMix: {
      energy_belt: 1.6,
      industrial_fringe: 1.35,
      border: 1.2,
      crystal_blight: 1.1,
      waterfront: 0.65,
    },
    hero: 'refinery_flare_works',
    kits: [
      'refinery_flare_works',
      'sector_edge_blast_portal',
      'geothermal_flare_station',
      'grid_power_substation',
      'orbital_refuel_stop',
      'wind_turbine_ridge',
      'capacitor_bank',
      'solar_field',
      'pump_station',
      'listening_post',
      'crate_depot',
      'relay_checkpoint',
      'substation_switchyard',
      'tank_farm_depot',
    ],
    districtStyles: [3, 4, 9],
    naturalSet: 'volcanic',
    sky: { time: 0.26, lockNight: false, weatherBias: 'windstorm', haze: '#6f6582' },
    signTone: 'industrial',
    ambience: 'voltaic_arc',
    music: 'reactor_surge',
  },
};

export const PRESET_MAP_THEMES: Record<string, MapTheme> = {};
export const PROCEDURAL_MAP_THEMES: Record<string, MapTheme> = {
  wasteland: ARCHETYPE_THEMES.wasteland,
  megacity: ARCHETYPE_THEMES.megacity,
  acid_marsh: ARCHETYPE_THEMES.acid_marsh,
  voltaic_caldera: ARCHETYPE_THEMES.voltaic_caldera,
};

/**
 * Resolve the canonical MapTheme for a preset or procedural map id + archetype fallback.
 */
export function resolveMapTheme(mapId: string, archetypeTheme = 'wasteland'): MapTheme {
  const preset = PRESET_MAP_THEMES[mapId];
  if (preset) return preset;
  const proc = PROCEDURAL_MAP_THEMES[archetypeTheme];
  if (proc) return proc;
  return ARCHETYPE_THEMES.wasteland;
}

export const STRUCTURAL_ANCHOR_KIT_IDS: ReadonlySet<string> = new Set([
  'highway_toll_checkpoint',
  'sector_edge_blast_portal',
  'tunnel_portal_deck',
  'severed_overpass',
  'highway_interchange',
  'monorail_transfer_overpass',
]);

/**
 * Filter a SceneKit registry down to rule-objective host kits, geometry-bound infrastructure anchors,
 * and the active MapTheme's 10-14 scenic kits, prioritizing the theme's `hero` kit.
 */
export function selectThemeSceneKits(allKits: readonly SceneKit[], theme?: MapTheme | null): SceneKit[] {
  if (!theme || !Array.isArray(theme.kits) || theme.kits.length === 0) {
    return [...allKits];
  }
  const allowedScenic = new Set<string>(theme.kits);
  if (theme.hero) allowedScenic.add(theme.hero);

  const ruleKits: SceneKit[] = [];
  const heroKits: SceneKit[] = [];
  const otherScenic: SceneKit[] = [];

  for (let i = 0; i < allKits.length; i++) {
    const kit = allKits[i];
    if (kit.rule) {
      ruleKits.push(kit);
      continue;
    }
    const isStructuralAnchor =
      Boolean(kit.anchorBind) &&
      (kit.anchorBind === 'tunnel' || kit.anchorBind === 'severedLink' || kit.anchorBind === 'highwayJunction');
    if (!isStructuralAnchor && !allowedScenic.has(kit.id)) continue;
    // Keep hero & Tier-1 vignette caps strictly intact; expand Tier-2/3 caps so 10-14 kits reliably yield 40-60 scenes
    const isTier1 = TIER1_KIT_IDS.has(kit.id);
    const adjusted =
      isTier1 || kit.id === theme.hero || kit.anchorBind || kit.tier === 'hero'
        ? kit
        : kit.tier === 'major' || kit.tier === 'minor'
          ? {
              ...kit,
              maxCount: Math.max(kit.maxCount ?? 2, kit.tier === 'minor' ? 8 : 7),
              site: { ...kit.site, spacing: Math.min(kit.site.spacing, 18) },
            }
          : kit;
    if (kit.id === theme.hero) {
      heroKits.push(adjusted);
    } else {
      otherScenic.push(adjusted);
    }
  }

  return [...ruleKits, ...heroKits, ...otherScenic];
}

/**
 * Resolve a deterministic district/region colorStyle from `theme.districtStyles`, ensuring distinct
 * districts or opposite map quadrants select different palette indices.
 */
export function resolveRegionDistrictStyle(
  theme: MapTheme | undefined,
  regionIdx: number,
  tx: number,
  tz: number,
  size = 192
): number {
  const styles = theme?.districtStyles;
  if (Array.isArray(styles) && styles.length > 0) {
    if (regionIdx >= 0) {
      return styles[regionIdx % styles.length];
    }
    const half = size * 0.5;
    const quadrant = (tx >= half ? 1 : 0) + (tz >= half ? 2 : 0);
    return styles[quadrant % styles.length];
  }
  return regionIdx >= 0
    ? (regionIdx * 3 + Math.floor(tx / 32)) % 10
    : (Math.floor(tx / 24) * 3 + Math.floor(tz / 24)) % 10;
}

/**
 * Look up natural outskirts allowed prop set for a theme.
 */
export function getThemeNaturalSet(theme?: MapTheme | null): NaturalSetSpec {
  if (theme && NATURAL_SETS[theme.naturalSet]) {
    return NATURAL_SETS[theme.naturalSet];
  }
  return NATURAL_SETS.urban_scrub;
}

/**
 * Collect the complete set of prop types permitted on a map by its MapTheme (excluding legacy/urban district sets).
 */
export function getThemeAllowedKitIds(theme: MapTheme): ReadonlySet<string> {
  const s = new Set<string>([...theme.kits, 'tunnel_portal_deck', 'severed_overpass', 'highway_interchange']);
  if (theme.hero) s.add(theme.hero);
  return s;
}

export function getThemeZoneWeight(theme: MapTheme | undefined, zone: ZoneId): number {
  const w = theme?.zoneMix?.[zone];
  return typeof w === 'number' && Number.isFinite(w) && w >= 0 ? w : 1.0;
}
