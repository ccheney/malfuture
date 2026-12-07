/**
 * MapTheme contract, natural scatter sets, theme packs, and deterministic helpers (#78, #79).
 * Strictly independent of src/engine/render, src/ui, and src/ai, with zero non-deterministic calls.
 */

import { DISTRICT_STYLE_NEONS } from '../../assets/palette.js';
import type { MapTheme, NaturalSetId, ZoneId } from '../types.js';
import { hazardHueBandOf, type HazardHueFamily } from './constants.js';
import { SOLARPUNK_THEME_KIT_IDS } from './sceneKits/solarpunkKits.js';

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
  solarpunk_garden: makeNaturalSet(
    'solarpunk_garden',
    ['spMossyLimestoneCrag', 'spSandstoneOutcrop'],
    ['spBanyanGrove', 'spBlossomTree', 'spCypressPair', 'spBambooClump'],
    ['spLotusReedBed'],
    ['spWildflowerTuft', 'spWildflowerTuft', 'spTerracedPlanter'],
    ['spGardenIslet'],
    ['spWindChimeTotem']
  ),
};

type ThemeLookPreset = Pick<MapTheme, 'districtStyles' | 'naturalSet' | 'sky' | 'signTone' | 'ambience' | 'music'>;

const MEGACITY_RAIN_LOOK: ThemeLookPreset = {
  districtStyles: [0, 4, 6],
  naturalSet: 'urban_scrub',
  sky: { time: 0.24, lockNight: false, weatherBias: 'rain', haze: '#697fa3' },
  signTone: 'corporate',
  ambience: 'urban_hum',
  music: 'neon_pulse',
};

const MEGACITY_BLACKOUT_LOOK: ThemeLookPreset = {
  districtStyles: [0, 4, 6],
  naturalSet: 'urban_scrub',
  sky: { time: 0.08, lockNight: true, weatherBias: 'neon_rain', haze: '#4d6086' },
  signTone: 'blackout',
  ambience: 'undercity_rain',
  music: 'undercity_neon',
};

const VOLTAIC_CALDERA_LOOK: ThemeLookPreset = {
  districtStyles: [3, 4, 9],
  naturalSet: 'volcanic',
  sky: { time: 0.26, lockNight: false, weatherBias: 'windstorm', haze: '#6f6582' },
  signTone: 'industrial',
  ambience: 'voltaic_arc',
  music: 'reactor_surge',
};

const SOLARPUNK_COMMONS_LOOK: Omit<MapTheme, 'id' | 'brief' | 'propTypeFloor'> = {
  assetPack: 'solarpunk',
  ground: ['#7f8f64', '#5a6849', '#b8a982'],
  zoneMix: {
    market_fringe: 1.45,
    waterfront: 1.4,
    open_flats: 1.25,
    energy_belt: 1.15,
    border: 1.05,
    industrial_fringe: 0.9,
    crystal_blight: 0.85,
    scrap_wastes: 0.7,
  },
  hero: 'sp_helios_conservatory',
  kits: [...SOLARPUNK_THEME_KIT_IDS],
  districtStyles: [11, 12, 13, 14],
  naturalSet: 'solarpunk_garden',
  sky: { time: 0.34, lockNight: false, weatherBias: 'clear', haze: '#bfe0d4' },
  signTone: 'solarpunk',
  ambience: 'solarpunk_garden',
  music: 'solarpunk_commons',
};

const URBAN_FORTRESS_KITS: readonly string[] = [
  'monorail_transfer_overpass',
  'highway_toll_checkpoint',
  'logistics_helipad_depot',
  'acid_sluice_control',
  'billboard_forest',
  'transit_kiosk_plaza',
  'neon_shanty_cluster',
  'comm_array_outpost',
  'container_freight_yard',
  'border_wall_checkpoint',
  'shanty_settlement', // cover field host (#112)
  'megastructure_remnant', // cover field host (#112)
  'sign_boneyard_lot', // cover field host (#112)
];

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
    ...MEGACITY_RAIN_LOOK,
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
    ...VOLTAIC_CALDERA_LOOK,
  },
  solarpunk: {
    id: 'solarpunk',
    brief: 'Sunlit biophilic garden terraces, turquoise freshwater canals, and Art Nouveau eco-districts.',
    ...SOLARPUNK_COMMONS_LOOK,
  },
};

const PRESET_MAP_THEMES_SHARED_CONCOURSE: Omit<MapTheme, 'id' | 'brief' | 'propTypeFloor'> = {
  ground: ['#40424c', '#292a32', '#5c5e6c'],
  zoneMix: {
    market_fringe: 1.6,
    border: 1.3,
    industrial_fringe: 1.2,
    open_flats: 0.9,
  },
  hero: 'shanty_settlement',
  kits: [
    'shanty_settlement',
    'highway_toll_checkpoint',
    'monorail_transfer_overpass',
    'logistics_helipad_depot',
    'neon_shanty_cluster',
    'transit_kiosk_plaza',
    'billboard_forest',
    'roadside_motor_pool',
    'comm_array_outpost',
    'crate_depot',
    'container_freight_yard',
    'sign_boneyard_lot',
    'megastructure_remnant',
  ],
  districtStyles: [0, 6, 4, 7],
  naturalSet: 'urban_scrub',
  sky: { time: 0.21, lockNight: false, weatherBias: 'clear', haze: '#747da0' },
  signTone: 'corporate',
  ambience: 'metro_ring',
  music: 'six_sector_groove',
};

const PRESET_MAP_THEMES_SHARED_CALDERA: Omit<MapTheme, 'id' | 'brief' | 'propTypeFloor'> = {
  ground: ['#444854', '#2c2f38', '#686b7a'],
  zoneMix: {
    energy_belt: 1.5,
    border: 1.4,
    industrial_fringe: 1.15,
    crystal_blight: 1.1,
  },
  hero: 'geothermal_flare_station',
  kits: [
    'geothermal_flare_station',
    'sector_edge_blast_portal',
    'grid_power_substation',
    'orbital_refuel_stop',
    'solar_field',
    'capacitor_bank',
    'listening_post',
    'relay_checkpoint',
    'comm_array_outpost',
    'crate_depot',
    'substation_switchyard',
    'wind_turbine_ridge',
    'border_wall_checkpoint',
    'quarry_crusher_pit',
    'sign_boneyard_lot',
  ],
  districtStyles: [4, 7, 3],
  naturalSet: 'highland',
  sky: { time: 0.3, lockNight: false, weatherBias: 'windstorm', haze: '#78829a' },
  signTone: 'military',
  ambience: 'high_wind',
  music: 'citadel_ascent',
};

const PRESET_MAP_THEMES_SHARED_ESTUARY: Omit<MapTheme, 'id' | 'brief' | 'propTypeFloor'> = {
  ground: ['#3c4b4e', '#263235', '#586d70'],
  zoneMix: {
    waterfront: 1.55,
    border: 1.3,
    industrial_fringe: 1.25,
    market_fringe: 1.1,
  },
  hero: 'waterfront_cargo_harbor',
  kits: [
    'waterfront_cargo_harbor',
    'highway_toll_checkpoint',
    'acid_sluice_control',
    'logistics_helipad_depot',
    'water_works',
    'crate_depot',
    'marsh_monitoring_rig',
    'relay_checkpoint',
    'roadside_motor_pool',
    'pump_station',
    'container_freight_yard',
    'border_wall_checkpoint',
    'tank_farm_depot',
    'sign_boneyard_lot',
  ],
  districtStyles: [8, 4, 1],
  naturalSet: 'coastal',
  sky: { time: 0.27, lockNight: false, weatherBias: 'rain', haze: '#6c8794' },
  signTone: 'military',
  ambience: 'harbor_surf',
  music: 'grand_theater',
};

const PRESET_MAP_THEMES_SHARED_BADLANDS: Omit<MapTheme, 'id' | 'brief' | 'propTypeFloor'> = {
  ground: ['#76543d', '#4f392b', '#9e7452'],
  zoneMix: {
    scrap_wastes: 1.6,
    open_flats: 1.35,
    energy_belt: 1.15,
    border: 1.1,
  },
  hero: 'crashed_ship',
  kits: [
    'tank_farm_depot',
    'sector_edge_blast_portal',
    'convoy_wreckage',
    'orbital_refuel_stop',
    'scrap_salvage_lot',
    'pump_station',
    'frontier_sign_gantry',
    'solar_field',
    'roadside_motor_pool',
    'relay_checkpoint',
    'scrapyard_breaker',
    'landfill_flare_pit',
    'crashed_ship',
    'sign_boneyard_lot',
  ],
  districtStyles: [1, 7, 9],
  naturalSet: 'arid',
  sky: { time: 0.3, lockNight: false, weatherBias: 'windstorm', haze: '#c9a176' },
  signTone: 'frontier',
  ambience: 'dune_wind',
  music: 'nomad_convoy',
};

export const PRESET_MAP_THEMES: Record<string, MapTheme> = {
  rustbasin: {
    id: 'rustbasin',
    brief: 'Overgrown terracotta canyon ridges flanking a luminous acid-seep valley and highway wrecks.',
    ground: ['#744c38', '#4c382f', '#9c6648'],
    zoneMix: {
      scrap_wastes: 1.55,
      industrial_fringe: 1.2,
      energy_belt: 1.1,
      waterfront: 0.9,
      open_flats: 1.1,
    },
    hero: 'crashed_ship',
    kits: [
      'crashed_ship',
      'sector_edge_blast_portal',
      'convoy_wreckage',
      'crate_depot',
      'solar_field',
      'scrap_salvage_lot',
      'frontier_sign_gantry',
      'relay_checkpoint',
      'pump_station',
      'roadside_motor_pool',
      'scrapyard_breaker',
      'quarry_crusher_pit',
      'sign_boneyard_lot',
    ],
    districtStyles: [1, 5, 7],
    naturalSet: 'arid',
    propTypeFloor: 131,
    sky: { time: 0.28, lockNight: false, weatherBias: 'windstorm', haze: '#c79772' },
    signTone: 'frontier',
    ambience: 'wind_dust',
    music: 'frontier_rust',
  },
  bridgehead: {
    id: 'bridgehead',
    brief: 'Fortified highway causeways spanning a glowing Vitrix chasm under border checkpoints.',
    ground: ['#5a453c', '#3c302c', '#7c6252'],
    zoneMix: {
      border: 1.55,
      industrial_fringe: 1.35,
      energy_belt: 1.25,
      waterfront: 1.1,
      open_flats: 0.95,
    },
    hero: 'border_wall_checkpoint',
    kits: [
      'border_wall_checkpoint',
      'sector_edge_blast_portal',
      'grid_power_substation',
      'convoy_wreckage',
      'relay_checkpoint',
      'listening_post',
      'crate_depot',
      'pump_station',
      'solar_field',
      'capacitor_bank',
      'frontier_sign_gantry',
      'substation_switchyard',
      'refinery_flare_works',
      'quarry_crusher_pit', // cover field host (#112)
    ],
    districtStyles: [3, 1, 5],
    naturalSet: 'volcanic',
    propTypeFloor: 122,
    sky: { time: 0.25, lockNight: false, weatherBias: 'clear', haze: '#8e7464' },
    signTone: 'military',
    ambience: 'frontier_wind',
    music: 'bridgehead_march',
  },
  caldera: {
    id: 'caldera',
    brief: 'Volatile central Voltaic crater ringed by geothermal flare stacks and basalt switchyards.',
    ground: ['#3c3a46', '#282732', '#645448'],
    zoneMix: {
      energy_belt: 1.65,
      crystal_blight: 1.35,
      industrial_fringe: 1.2,
      border: 1.1,
      waterfront: 0.65,
    },
    hero: 'refinery_flare_works',
    kits: [
      'refinery_flare_works',
      'sector_edge_blast_portal',
      'geothermal_flare_station',
      'grid_power_substation',
      'orbital_refuel_stop',
      'solar_field',
      'capacitor_bank',
      'listening_post',
      'crate_depot',
      'relay_checkpoint',
      'pump_station',
      'substation_switchyard',
      'tank_farm_depot',
      'wind_turbine_ridge',
      'megastructure_remnant', // cover field host (#112)
      'sign_boneyard_lot', // cover field host (#112)
    ],
    districtStyles: [3, 5, 9],
    naturalSet: 'volcanic',
    propTypeFloor: 121,
    sky: { time: 0.27, lockNight: false, weatherBias: 'windstorm', haze: '#7c6b78' },
    signTone: 'industrial',
    ambience: 'voltaic_arc',
    music: 'reactor_surge',
  },
  triad_foundry: {
    id: 'triad_foundry',
    brief: 'Three heavy smelter districts converging on a dense central megacity foundry plaza.',
    ground: ['#46444c', '#2e2d34', '#6b5548'],
    zoneMix: {
      industrial_fringe: 1.65,
      market_fringe: 1.25,
      energy_belt: 1.15,
      scrap_wastes: 1.1,
    },
    hero: 'substation_switchyard',
    kits: [
      'substation_switchyard',
      'highway_toll_checkpoint',
      'logistics_helipad_depot',
      'orbital_refuel_stop',
      'crate_depot',
      'pump_station',
      'capacitor_bank',
      'roadside_motor_pool',
      'billboard_forest',
      'transit_kiosk_plaza',
      'refinery_flare_works',
      'container_freight_yard',
      'scrapyard_breaker',
      'quarry_crusher_pit', // cover field host (#112)
    ],
    districtStyles: [1, 3, 8],
    naturalSet: 'urban_scrub',
    propTypeFloor: 128,
    sky: { time: 0.23, lockNight: false, weatherBias: 'clear', haze: '#7d7378' },
    signTone: 'industrial',
    ambience: 'foundry_press',
    music: 'smelter_drive',
  },
  hex_crossing: {
    id: 'hex_crossing',
    brief: 'Tri-axis transit boulevards radiating around a hexagonal Vitrix power nexus.',
    ground: ['#3c4554', '#262d38', '#526074'],
    zoneMix: {
      energy_belt: 1.45,
      market_fringe: 1.35,
      crystal_blight: 1.25,
      border: 1.1,
    },
    hero: 'grid_power_substation',
    kits: [
      'grid_power_substation',
      'highway_toll_checkpoint',
      'logistics_helipad_depot',
      'monorail_transfer_overpass',
      'solar_field',
      'capacitor_bank',
      'comm_array_outpost',
      'transit_kiosk_plaza',
      'billboard_forest',
      'relay_checkpoint',
      'substation_switchyard',
      'megastructure_remnant',
      'wind_turbine_ridge',
      'quarry_crusher_pit', // cover field host (#112)
    ],
    districtStyles: [4, 6, 0],
    naturalSet: 'highland',
    propTypeFloor: 121,
    sky: { time: 0.29, lockNight: false, weatherBias: 'clear', haze: '#6a82a6' },
    signTone: 'corporate',
    ambience: 'grid_hum',
    music: 'nexus_vector',
  },
  slag_delta: {
    id: 'slag_delta',
    brief: 'Three-branching acid estuary dividing chemical tank farms and marsh monitoring rigs.',
    ground: ['#364c40', '#24352c', '#526e58'],
    zoneMix: {
      waterfront: 1.6,
      crystal_blight: 1.4,
      industrial_fringe: 1.2,
      open_flats: 0.85,
    },
    hero: 'tank_farm_depot',
    kits: [
      'tank_farm_depot',
      'highway_toll_checkpoint',
      'acid_sluice_control',
      'waterfront_cargo_harbor',
      'water_works',
      'marsh_monitoring_rig',
      'pump_station',
      'hydroponic_outpost',
      'crate_depot',
      'listening_post',
      'greenhouse_farm',
      'landfill_flare_pit',
      'wind_turbine_ridge',
      'sign_boneyard_lot', // cover field host (#112)
    ],
    districtStyles: [8, 5, 2],
    naturalSet: 'marsh',
    propTypeFloor: 134,
    sky: { time: 0.32, lockNight: false, weatherBias: 'rain', haze: '#5f8a70' },
    signTone: 'industrial',
    ambience: 'marsh_mire',
    music: 'toxic_drift',
  },
  quadrant_megaplex: {
    id: 'quadrant_megaplex',
    brief: 'Four fortified megacity quadrants linked by orthogonal neon freight boulevards.',
    ground: ['#3b404d', '#252933', '#525b6e'],
    zoneMix: {
      market_fringe: 1.65,
      industrial_fringe: 1.35,
      border: 1.2,
      scrap_wastes: 0.7,
    },
    hero: 'container_freight_yard',
    kits: [
      'container_freight_yard',
      'highway_toll_checkpoint',
      'logistics_helipad_depot',
      'monorail_transfer_overpass',
      'billboard_forest',
      'transit_kiosk_plaza',
      'neon_shanty_cluster',
      'comm_array_outpost',
      'roadside_motor_pool',
      'crate_depot',
      'shanty_settlement',
      'border_wall_checkpoint',
      'megastructure_remnant',
    ],
    districtStyles: [0, 4, 6],
    naturalSet: 'urban_scrub',
    propTypeFloor: 121,
    sky: { time: 0.22, lockNight: false, weatherBias: 'rain', haze: '#687ca0' },
    signTone: 'corporate',
    ambience: 'urban_hum',
    music: 'neon_pulse',
  },
  fourway_overpass: {
    id: 'fourway_overpass',
    brief: 'Cruciform acid canals crossed by four elevated highway causeways and sluice controls.',
    ground: ['#354846', '#243230', '#4f6d66'],
    zoneMix: {
      waterfront: 1.5,
      industrial_fringe: 1.3,
      border: 1.2,
      crystal_blight: 1.15,
    },
    hero: 'acid_sluice_control',
    kits: [
      'acid_sluice_control',
      'highway_toll_checkpoint',
      'waterfront_cargo_harbor',
      'bio_conservatory_glade',
      'water_works',
      'marsh_monitoring_rig',
      'pump_station',
      'roadside_motor_pool',
      'transit_kiosk_plaza',
      'crate_depot',
      'tank_farm_depot',
      'container_freight_yard',
      'greenhouse_farm',
      'sign_boneyard_lot', // cover field host (#112)
    ],
    districtStyles: [2, 8, 4],
    naturalSet: 'marsh',
    propTypeFloor: 127,
    sky: { time: 0.3, lockNight: false, weatherBias: 'rain', haze: '#628d82' },
    signTone: 'industrial',
    ambience: 'canal_flow',
    music: 'causeway_beat',
  },
  vitrix_basin: {
    id: 'vitrix_basin',
    brief: 'Four outer command plateaus overlooking a sunken Vitrix quarry and super-deposit.',
    ground: ['#494246', '#302b2f', '#6d5e58'],
    zoneMix: {
      crystal_blight: 1.55,
      energy_belt: 1.4,
      scrap_wastes: 1.2,
      waterfront: 0.75,
    },
    hero: 'quarry_crusher_pit',
    kits: [
      'quarry_crusher_pit',
      'sector_edge_blast_portal',
      'geothermal_flare_station',
      'grid_power_substation',
      'capacitor_bank',
      'solar_field',
      'listening_post',
      'scrap_salvage_lot',
      'relay_checkpoint',
      'pump_station',
      'refinery_flare_works',
      'substation_switchyard',
      'landfill_flare_pit',
      'sign_boneyard_lot', // cover field host (#112)
    ],
    districtStyles: [5, 3, 9],
    naturalSet: 'volcanic',
    propTypeFloor: 126,
    sky: { time: 0.26, lockNight: false, weatherBias: 'clear', haze: '#7e707a' },
    signTone: 'military',
    ambience: 'crystal_chime',
    music: 'basin_tension',
  },
  pentad_concourse: {
    ...PRESET_MAP_THEMES_SHARED_CONCOURSE,
    id: 'pentad_concourse',
    brief: 'Five perimeter arcology wards orbiting a pentagonal boulevard and dense metro transit plazas.',
    propTypeFloor: 120,
    sky: { time: 0.22, lockNight: false, weatherBias: 'clear', haze: '#747da0' },
  },
  pentagon_caldera: {
    ...PRESET_MAP_THEMES_SHARED_CALDERA,
    id: 'pentagon_caldera',
    brief: 'Five elevated basalt command ridges overlooking a volatile pentagonal Voltaic crater.',
    propTypeFloor: 118,
    sky: { time: 0.29, lockNight: false, weatherBias: 'windstorm', haze: '#78829a' },
  },
  fivefold_estuary: {
    ...PRESET_MAP_THEMES_SHARED_ESTUARY,
    id: 'fivefold_estuary',
    brief: 'Five-armed glowing acid estuary bridged by five highway causeways into a central refinery island.',
    propTypeFloor: 118,
  },
  pentad_ringline: {
    id: 'pentad_ringline',
    brief: 'Five corporate arcology wards orbiting an elevated pentagonal Maglev Freight Loop and five Waystations.',
    ground: ['#3a3e4c', '#242733', '#545b70'],
    zoneMix: {
      market_fringe: 1.65,
      industrial_fringe: 1.3,
      border: 1.2,
      open_flats: 0.85,
    },
    hero: 'transit_kiosk_plaza',
    kits: [
      'transit_kiosk_plaza',
      'monorail_transfer_overpass',
      'highway_toll_checkpoint',
      'logistics_helipad_depot',
      'billboard_forest',
      'neon_shanty_cluster',
      'roadside_motor_pool',
      'comm_array_outpost',
      'crate_depot',
      'container_freight_yard',
      'shanty_settlement',
      'megastructure_remnant',
      'sign_boneyard_lot',
    ],
    districtStyles: [0, 4, 6],
    naturalSet: 'urban_scrub',
    propTypeFloor: 120,
    sky: { time: 0.23, lockNight: false, weatherBias: 'rain', haze: '#697fa3' },
    signTone: 'corporate',
    ambience: 'urban_hum',
    music: 'neon_pulse',
  },
  canyon_pentad: {
    ...PRESET_MAP_THEMES_SHARED_BADLANDS,
    id: 'canyon_pentad',
    brief: 'Five ramped badlands mesas overlooking a sunken central oasis lagoon, five fords, and canyon hazards.',
    propTypeFloor: 118,
  },
  six_sector_ring: {
    ...PRESET_MAP_THEMES_SHARED_CONCOURSE,
    id: 'six_sector_ring',
    brief: 'Six perimeter metro districts orbiting a ring boulevard and dense shanty bazaars.',
    propTypeFloor: 133,
  },
  spire_citadel_hex: {
    ...PRESET_MAP_THEMES_SHARED_CALDERA,
    id: 'spire_citadel_hex',
    brief: 'Six symmetrical bastions converging on an elevated Voltaic citadel and wind ridges.',
    propTypeFloor: 125,
  },
  grand_causeway: {
    ...PRESET_MAP_THEMES_SHARED_ESTUARY,
    id: 'grand_causeway',
    brief: 'Three western and three eastern strongholds split by a grand bridged cargo canal.',
    propTypeFloor: 125,
  },
  orbital_graveyard: {
    id: 'orbital_graveyard',
    brief: 'Gouged dreadnought impact trench strewn with crashed orbital hulks and Starfire pockets.',
    ground: ['#4a3f44', '#2e272b', '#6e5854'],
    zoneMix: {
      scrap_wastes: 1.6,
      crystal_blight: 1.45,
      energy_belt: 1.2,
      open_flats: 0.9,
    },
    hero: 'crashed_ship',
    kits: [
      'crashed_ship',
      'sector_edge_blast_portal',
      'convoy_wreckage',
      'geothermal_flare_station',
      'scrap_salvage_lot',
      'listening_post',
      'capacitor_bank',
      'relay_checkpoint',
      'frontier_sign_gantry',
      'crate_depot',
      'scrapyard_breaker',
      'megastructure_remnant',
      'quarry_crusher_pit',
    ],
    districtStyles: [3, 9, 4],
    naturalSet: 'volcanic',
    propTypeFloor: 129,
    sky: { time: 0.2, lockNight: false, weatherBias: 'windstorm', haze: '#68596e' },
    signTone: 'military',
    ambience: 'trench_static',
    music: 'graveyard_dirge',
  },
  maglev_ringline: {
    id: 'maglev_ringline',
    brief: 'Corporate arcologies and transit plazas encircling an armored elevated Maglev loop.',
    ground: ['#3e4452', '#262b35', '#5a6478'],
    zoneMix: {
      market_fringe: 1.55,
      industrial_fringe: 1.35,
      border: 1.2,
      open_flats: 0.95,
    },
    hero: 'monorail_transfer_overpass',
    kits: [
      'monorail_transfer_overpass',
      'highway_toll_checkpoint',
      'logistics_helipad_depot',
      'grid_power_substation',
      'transit_kiosk_plaza',
      'billboard_forest',
      'comm_array_outpost',
      'roadside_motor_pool',
      'crate_depot',
      'relay_checkpoint',
      'container_freight_yard',
      'substation_switchyard',
      'shanty_settlement',
    ],
    districtStyles: [4, 0, 7],
    naturalSet: 'urban_scrub',
    propTypeFloor: 125,
    sky: { time: 0.25, lockNight: false, weatherBias: 'clear', haze: '#7282a6' },
    signTone: 'corporate',
    ambience: 'maglev_rail',
    music: 'ringline_velocity',
  },
  shattered_causeway: {
    id: 'shattered_causeway',
    brief: 'Five highway bridges spanning a wide glowing acid sea and fortified bio-islands.',
    ground: ['#334b42', '#21332c', '#4b7060'],
    zoneMix: {
      waterfront: 1.65,
      crystal_blight: 1.35,
      open_flats: 0.9,
      industrial_fringe: 1.0,
    },
    hero: 'acid_sluice_control',
    kits: [
      'acid_sluice_control',
      'highway_toll_checkpoint',
      'waterfront_cargo_harbor',
      'bio_conservatory_glade',
      'water_works',
      'marsh_monitoring_rig',
      'hydroponic_outpost',
      'listening_post',
      'pump_station',
      'solar_field',
      'greenhouse_farm',
      'tank_farm_depot',
      'wind_turbine_ridge',
      'shanty_settlement', // cover field host (#112)
    ],
    districtStyles: [2, 8, 5],
    naturalSet: 'coastal',
    propTypeFloor: 124,
    sky: { time: 0.31, lockNight: false, weatherBias: 'rain', haze: '#5a8874' },
    signTone: 'bio',
    ambience: 'acid_tide',
    music: 'shattered_sea',
  },
  resonator_spire: {
    id: 'resonator_spire',
    brief: 'Concentric highland terraces climbing toward three ancient Sacred Resonators.',
    ground: ['#524c48', '#34302d', '#766b62'],
    zoneMix: {
      energy_belt: 1.45,
      crystal_blight: 1.35,
      border: 1.25,
      open_flats: 1.05,
    },
    hero: 'megastructure_remnant',
    kits: [
      'megastructure_remnant',
      'sector_edge_blast_portal',
      'geothermal_flare_station',
      'grid_power_substation',
      'solar_field',
      'listening_post',
      'capacitor_bank',
      'comm_array_outpost',
      'relay_checkpoint',
      'frontier_sign_gantry',
      'wind_turbine_ridge',
      'substation_switchyard',
      'quarry_crusher_pit',
    ],
    districtStyles: [7, 4, 6],
    naturalSet: 'highland',
    propTypeFloor: 128,
    sky: { time: 0.33, lockNight: false, weatherBias: 'clear', haze: '#8a8298' },
    signTone: 'corporate',
    ambience: 'spire_resonance',
    music: 'monolith_hymn',
  },
  blackout_megaplex: {
    id: 'blackout_megaplex',
    brief: 'Permanent neon rain beneath blackout skies, dead signage lots, and frequent Ion Storms.',
    ground: ['#2a2e3b', '#1a1d26', '#3d4558'],
    zoneMix: {
      market_fringe: 1.5,
      scrap_wastes: 1.3,
      border: 1.25,
      industrial_fringe: 1.15,
    },
    hero: 'sign_boneyard_lot',
    kits: [
      'sign_boneyard_lot',
      'highway_toll_checkpoint',
      'monorail_transfer_overpass',
      'grid_power_substation',
      'billboard_forest',
      'neon_shanty_cluster',
      'transit_kiosk_plaza',
      'comm_array_outpost',
      'listening_post',
      'roadside_motor_pool',
      'shanty_settlement',
      'megastructure_remnant',
      'substation_switchyard',
    ],
    districtStyles: [0, 6, 9],
    naturalSet: 'urban_scrub',
    propTypeFloor: 124,
    sky: { time: 0.85, lockNight: true, weatherBias: 'neon_rain', haze: '#0e172e', ionStormBias: 'frequent' },
    signTone: 'blackout',
    ambience: 'neon_downpour',
    music: 'blackout_protocol',
  },
  sunken_harbor: {
    id: 'sunken_harbor',
    brief: 'Flooded coastal port crossed by cargo piers, sluice gates, and tidal fords.',
    ground: ['#364952', '#233036', '#506b76'],
    zoneMix: {
      waterfront: 1.7,
      industrial_fringe: 1.35,
      market_fringe: 1.15,
      open_flats: 0.8,
    },
    hero: 'waterfront_cargo_harbor',
    kits: [
      'waterfront_cargo_harbor',
      'highway_toll_checkpoint',
      'acid_sluice_control',
      'logistics_helipad_depot',
      'water_works',
      'marsh_monitoring_rig',
      'crate_depot',
      'pump_station',
      'transit_kiosk_plaza',
      'hydroponic_outpost',
      'container_freight_yard',
      'tank_farm_depot',
      'shanty_settlement',
    ],
    districtStyles: [4, 8, 2],
    naturalSet: 'coastal',
    propTypeFloor: 129,
    sky: { time: 0.26, lockNight: false, weatherBias: 'rain', haze: '#5f8296' },
    signTone: 'industrial',
    ambience: 'harbor_fog',
    music: 'sunken_port',
  },
  terrace_mesa: {
    id: 'terrace_mesa',
    brief: 'Multi-tier sandstone mesas linked by switchback ramps, wind ridges, and geo vents.',
    ground: ['#7a513b', '#523628', '#a36e4e'],
    zoneMix: {
      energy_belt: 1.5,
      scrap_wastes: 1.3,
      border: 1.2,
      open_flats: 1.1,
    },
    hero: 'wind_turbine_ridge',
    kits: [
      'wind_turbine_ridge',
      'sector_edge_blast_portal',
      'geothermal_flare_station',
      'orbital_refuel_stop',
      'solar_field',
      'listening_post',
      'frontier_sign_gantry',
      'scrap_salvage_lot',
      'relay_checkpoint',
      'capacitor_bank',
      'billboard_forest',
      'comm_array_outpost',
      'refinery_flare_works',
      'sign_boneyard_lot', // cover field host (#112)
    ],
    districtStyles: [1, 7, 5],
    naturalSet: 'highland',
    propTypeFloor: 118,
    sky: { time: 0.34, lockNight: false, weatherBias: 'clear', haze: '#cc9c74' },
    signTone: 'frontier',
    ambience: 'canyon_gust',
    music: 'mesa_horizon',
  },
  neon_undercity: {
    id: 'neon_undercity',
    brief: 'Sunken eco-domes, stealth bio-parks, and live transformers beneath neon boulevards.',
    ground: ['#36404a', '#232a31', '#4c5f66'],
    zoneMix: {
      market_fringe: 1.55,
      waterfront: 1.25,
      industrial_fringe: 1.15,
      crystal_blight: 1.1,
    },
    hero: 'greenhouse_farm',
    kits: [
      'greenhouse_farm',
      'highway_toll_checkpoint',
      'bio_conservatory_glade',
      'monorail_transfer_overpass',
      'hydroponic_outpost',
      'neon_shanty_cluster',
      'transit_kiosk_plaza',
      'billboard_forest',
      'water_works',
      'comm_array_outpost',
      'sign_boneyard_lot', // cover field host (#112), in place of shanty_settlement
      'container_freight_yard',
      'substation_switchyard',
    ],
    districtStyles: [2, 6, 0],
    naturalSet: 'urban_scrub',
    propTypeFloor: 126,
    sky: { time: 0.18, lockNight: false, weatherBias: 'rain', haze: '#4d7684' },
    signTone: 'bio',
    ambience: 'undercity_rain',
    music: 'undercity_neon',
  },
  nomad_badlands: {
    ...PRESET_MAP_THEMES_SHARED_BADLANDS,
    id: 'nomad_badlands',
    brief: 'Sweeping armor dunes, oasis fords, breaker yards, and ruptured cryo pipelines.',
    propTypeFloor: 126,
  },
  caravan_wastes: {
    ...PRESET_MAP_THEMES_SHARED_BADLANDS,
    id: 'caravan_wastes',
    brief:
      'Seven canyon oasis basins linked by wide MCV highways, Stealth Bio-Park ambush gorges, and Cryo bottlenecks.',
    kits: PRESET_MAP_THEMES_SHARED_BADLANDS.kits.map((k) =>
      k === 'tank_farm_depot' ? 'crashed_ship' : k === 'crashed_ship' ? 'quarry_crusher_pit' : k
    ),
  },
  bastion_caldera: {
    id: 'bastion_caldera',
    brief: 'Elevated basalt citadel ringed by an acid moat, Starfire craters, and four highway Breach Portals.',
    ground: ['#493d44', '#2e262b', '#6d5753'],
    zoneMix: {
      crystal_blight: 1.5,
      energy_belt: 1.4,
      border: 1.25,
      scrap_wastes: 1.1,
    },
    hero: 'geothermal_flare_station',
    kits: [
      'geothermal_flare_station',
      'sector_edge_blast_portal',
      'quarry_crusher_pit', // cover field host (#112)
      'grid_power_substation',
      'capacitor_bank',
      'solar_field',
      'listening_post',
      'scrap_salvage_lot',
      'relay_checkpoint',
      'pump_station',
      'refinery_flare_works',
      'substation_switchyard',
      'landfill_flare_pit',
      'sign_boneyard_lot', // cover field host (#112)
    ],
    districtStyles: [5, 3, 9],
    naturalSet: 'volcanic',
    sky: { time: 0.28, lockNight: false, weatherBias: 'clear', haze: '#7e6a76' },
    signTone: 'military',
    ambience: 'crystal_chime',
    music: 'basin_tension',
  },
  spire_causeway: {
    id: 'spire_causeway',
    brief: 'Southern megacity fortress peninsula defending three bridges and a central viaduct across an acid bay.',
    ground: ['#354846', '#243230', '#4f6d66'],
    zoneMix: {
      waterfront: 1.55,
      industrial_fringe: 1.35,
      border: 1.25,
      crystal_blight: 1.1,
    },
    hero: 'acid_sluice_control',
    kits: [
      'acid_sluice_control',
      'sector_edge_blast_portal',
      'highway_toll_checkpoint',
      'waterfront_cargo_harbor',
      'bio_conservatory_glade',
      'water_works',
      'marsh_monitoring_rig',
      'pump_station',
      'roadside_motor_pool',
      'transit_kiosk_plaza',
      'crate_depot',
      'tank_farm_depot',
      'container_freight_yard',
      'shanty_settlement', // cover field host (#112)
      'megastructure_remnant', // cover field host (#112)
      'sign_boneyard_lot', // cover field host (#112)
    ],
    districtStyles: [2, 8, 4],
    naturalSet: 'marsh',
    sky: { time: 0.3, lockNight: false, weatherBias: 'rain', haze: '#628d82' },
    signTone: 'industrial',
    ambience: 'canal_flow',
    music: 'causeway_beat',
  },
  deadlock_precinct: {
    id: 'deadlock_precinct',
    brief: 'Neon-lit civic core surrounded by four fortified cyberpunk quadrants and a circling Maglev Freight Loop.',
    ground: ['#363b48', '#20242e', '#4f586b'],
    zoneMix: {
      market_fringe: 1.65,
      industrial_fringe: 1.35,
      border: 1.25,
      scrap_wastes: 0.75,
    },
    hero: 'container_freight_yard',
    kits: [
      'container_freight_yard',
      'sector_edge_blast_portal',
      'highway_toll_checkpoint',
      'logistics_helipad_depot',
      'monorail_transfer_overpass',
      'billboard_forest',
      'transit_kiosk_plaza',
      'neon_shanty_cluster',
      'comm_array_outpost',
      'roadside_motor_pool',
      'crate_depot',
      'relay_checkpoint',
      'substation_switchyard',
      'capacitor_bank',
      'shanty_settlement', // cover field host (#112)
      'border_wall_checkpoint',
      'megastructure_remnant', // cover field host (#112)
      'sign_boneyard_lot', // cover field host (#112)
    ],
    ...MEGACITY_BLACKOUT_LOOK,
  },
  monolith_citadel: {
    id: 'monolith_citadel',
    brief: 'Elevated 2-tier volcanic citadel above an acid moat, bridged ramp avenues, and outer Starfire rings.',
    ground: ['#493d44', '#2e262b', '#6d5753'],
    zoneMix: {
      energy_belt: 1.5,
      crystal_blight: 1.4,
      border: 1.25,
      industrial_fringe: 1.15,
    },
    hero: 'refinery_flare_works',
    kits: [
      'refinery_flare_works',
      'sector_edge_blast_portal',
      'geothermal_flare_station',
      'grid_power_substation',
      'capacitor_bank',
      'solar_field',
      'listening_post',
      'scrap_salvage_lot',
      'relay_checkpoint',
      'pump_station',
      'substation_switchyard',
      'landfill_flare_pit',
      'quarry_crusher_pit', // cover field host (#112)
      'sign_boneyard_lot', // cover field host (#112)
    ],
    ...VOLTAIC_CALDERA_LOOK,
  },
  iron_bastion: {
    id: 'iron_bastion',
    brief: 'East-ridge urban fortress behind a flooded acid canal crossed by four bridges and twin tunnel portals.',
    ground: ['#3e434f', '#282c36', '#566173'],
    zoneMix: {
      market_fringe: 1.55,
      industrial_fringe: 1.35,
      border: 1.25,
      waterfront: 1.1,
    },
    hero: 'monorail_transfer_overpass',
    kits: [...URBAN_FORTRESS_KITS],
    ...MEGACITY_RAIN_LOOK,
  },
  gauntlet_blackout: {
    id: 'gauntlet_blackout',
    brief: 'Neon-rain megacity stealth parks, live street transformers, canal locks, and an elevated Command Citadel.',
    ground: ['#363b48', '#20242e', '#4f586b'],
    zoneMix: {
      market_fringe: 1.6,
      industrial_fringe: 1.35,
      border: 1.25,
      waterfront: 1.05,
    },
    hero: 'monorail_transfer_overpass',
    kits: [...URBAN_FORTRESS_KITS],
    ...MEGACITY_BLACKOUT_LOOK,
  },
  gauntlet_cryo_pass: {
    id: 'gauntlet_cryo_pass',
    brief: 'Highland badlands canyon ridges, Cryo-Coolant choke corridor, and fortified East Canyon Citadel.',
    ground: ['#704c3a', '#4a3830', '#966346'],
    zoneMix: {
      scrap_wastes: 1.5,
      industrial_fringe: 1.3,
      border: 1.25,
      open_flats: 1.05,
    },
    hero: 'crashed_ship',
    kits: [
      'crashed_ship',
      'sector_edge_blast_portal',
      'convoy_wreckage',
      'crate_depot',
      'solar_field',
      'scrap_salvage_lot',
      'frontier_sign_gantry',
      'relay_checkpoint',
      'pump_station',
      'roadside_motor_pool',
      'scrapyard_breaker',
      'quarry_crusher_pit', // cover field host (#112)
      'shanty_settlement', // cover field host (#112)
      'sign_boneyard_lot', // cover field host (#112)
    ],
    districtStyles: [1, 5, 7],
    naturalSet: 'highland',
    sky: { time: 0.28, lockNight: false, weatherBias: 'windstorm', haze: '#c79772' },
    signTone: 'frontier',
    ambience: 'wind_dust',
    music: 'frontier_rust',
  },
  gauntlet_causeway: {
    id: 'gauntlet_causeway',
    brief: 'Coastal acid-marsh archipelago linked by destructible Holo-Bridges, island relays, and a Catalyst Bastion.',
    ground: ['#324a3e', '#23342c', '#4e6f56'],
    zoneMix: {
      waterfront: 1.55,
      crystal_blight: 1.35,
      border: 1.25,
      industrial_fringe: 1.1,
    },
    hero: 'acid_sluice_control',
    kits: [
      'acid_sluice_control',
      'highway_toll_checkpoint',
      'bio_conservatory_glade',
      'waterfront_cargo_harbor',
      'water_works',
      'marsh_monitoring_rig',
      'hydroponic_outpost',
      'pump_station',
      'listening_post',
      'tank_farm_depot',
      'shanty_settlement', // cover field host (#112)
      'megastructure_remnant', // cover field host (#112)
      'sign_boneyard_lot', // cover field host (#112)
    ],
    districtStyles: [2, 8, 5],
    naturalSet: 'coastal',
    sky: { time: 0.31, lockNight: false, weatherBias: 'rain', haze: '#5d8a72' },
    signTone: 'bio',
    ambience: 'canal_flow',
    music: 'causeway_beat',
  },
  helios_commons: {
    id: 'helios_commons',
    brief:
      'Radially terraced Solarpunk eco-city with turquoise canals, vertical forest wards, and a central conservatory.',
    ...SOLARPUNK_COMMONS_LOOK,
    propTypeFloor: 45,
  },
};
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

/** The map fields region colours read: its theme, hazards and districts. */
export interface RegionStyleSource {
  mapTheme?: MapTheme | null;
  geoVents?: ReadonlyArray<unknown> | null;
  cryoLeaks?: ReadonlyArray<unknown> | null;
  streetTransformers?: ReadonlyArray<unknown> | null;
  seepNodes?: ReadonlyArray<unknown> | null;
  urbanDistricts?: ReadonlyArray<{ cx: number; cz: number }> | null;
}

/** Hazard hue families present on a map (#80): heat vents, cryo leaks, EMP transformers, acid seeps. */
export function hazardFamiliesOnMap(map: RegionStyleSource): Set<HazardHueFamily> {
  const out = new Set<HazardHueFamily>();
  if ((map.geoVents?.length ?? 0) > 0) out.add('heat');
  if ((map.cryoLeaks?.length ?? 0) > 0) out.add('cryo');
  if ((map.streetTransformers?.length ?? 0) > 0) out.add('emp');
  if ((map.seepNodes?.length ?? 0) > 0) out.add('acid');
  return out;
}

/** Whether neither neon of district style `style` sits in the hue band of one of `families` (#80). */
export function isStyleClearOfHazards(style: number, families: ReadonlySet<HazardHueFamily>): boolean {
  const n = DISTRICT_STYLE_NEONS[style];
  if (!n) return false;
  const a = hazardHueBandOf([n[0], n[1], n[2]]);
  const b = hazardHueBandOf([n[3], n[4], n[5]]);
  return !(a && families.has(a)) && !(b && families.has(b));
}

/** Number of regions a map's colours split into: its four quadrants. */
export const MAP_REGION_COUNT = 4;

/**
 * One district style per region (quadrant), all different (#78): the theme's styles that keep out of
 * the hazard bands of `families` (#80), in pack order, then the other clear styles 0-9 in order until
 * there is one per region. The palettes themselves are not repainted.
 */
export function resolveRegionStyles(
  theme: MapTheme | null | undefined,
  families: ReadonlySet<HazardHueFamily>
): number[] {
  const pool: number[] = [];
  for (const st of theme?.districtStyles ?? []) {
    if (!pool.includes(st) && isStyleClearOfHazards(st, families)) pool.push(st);
  }
  if (theme?.assetPack !== 'solarpunk') {
    const cyberpunkMax = Math.min(10, DISTRICT_STYLE_NEONS.length);
    for (let st = 0; st < cyberpunkMax && pool.length < MAP_REGION_COUNT; st++) {
      if (!pool.includes(st) && isStyleClearOfHazards(st, families)) pool.push(st);
    }
  }
  if (pool.length === 0) pool.push(...(theme?.districtStyles?.length ? theme.districtStyles : [4]));
  return Array.from({ length: MAP_REGION_COUNT }, (_, q) => pool[q % pool.length]);
}

const REGION_STYLE_CACHE = new WeakMap<object, number[]>();

/** The region styles of a map, computed once per map object. */
export function regionStylesForMap(map: RegionStyleSource): number[] {
  let styles = REGION_STYLE_CACHE.get(map);
  if (!styles) {
    styles = resolveRegionStyles(map.mapTheme, hazardFamiliesOnMap(map));
    REGION_STYLE_CACHE.set(map, styles);
  }
  return styles;
}

/** Region (quadrant 0-3) of a tile: +1 east of the centre line, +2 south of it. */
export function mapRegionAt(tx: number, tz: number, size = 192): number {
  const half = size * 0.5;
  return (tx >= half ? 1 : 0) + (tz >= half ? 2 : 0);
}

/**
 * The colorStyle of a district prop or coloured scene part: its region's style (#78). A district
 * (`regionIdx` >= 0) takes the region of its centre, so one district has one colour; anything else
 * takes the region of its own tile. A map with no theme styles keeps the legacy spread.
 */
export function resolveRegionDistrictStyle(
  map: RegionStyleSource,
  regionIdx: number,
  tx: number,
  tz: number,
  size = 192
): number {
  if (Array.isArray(map.mapTheme?.districtStyles) && map.mapTheme.districtStyles.length > 0) {
    const d = regionIdx >= 0 ? map.urbanDistricts?.[regionIdx] : undefined;
    const q = d ? mapRegionAt(Math.round(d.cx), Math.round(d.cz), size) : mapRegionAt(tx, tz, size);
    return regionStylesForMap(map)[q];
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

export function getThemeZoneWeight(theme: MapTheme | undefined, zone: ZoneId): number {
  const w = theme?.zoneMix?.[zone];
  return typeof w === 'number' && Number.isFinite(w) && w >= 0 ? w : 1.0;
}
