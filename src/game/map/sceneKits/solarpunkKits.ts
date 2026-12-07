/**
 * Exclusive Solarpunk SceneKit registry for Helios Commons (`assetPack === 'solarpunk'`).
 *
 * Includes:
 * - 14 scenic kits (1 Hero, 5 Major, 7 Minor including 2 cover-field kits, + 1 start-view kit)
 * - 1 edge-portal anchor kit (`sp_edge_gateway_portal`)
 * - Solarpunk objective rule framing kits (`sp_rule_*`)
 * - Solarpunk hazard/crystal-terrace grounding kits (`sp_hazard_*`)
 *
 * Strictly independent of src/engine, src/ui, and src/ai, with zero transcendental maths.
 * All light & emitter hues stay strictly outside MALFUTURE's 4 reserved hazard hue bands (#80).
 */

import { SOLARPUNK_COLORS } from '../solarpunkPools.js';
import { makeObjectiveRuleKit } from './ruleObjectives.js';
import {
  landNucleus,
  landSat,
  landSite,
  type CoverFieldSpec,
  type FieldId,
  type KitRule,
  type LinkClass,
  type PartSpec,
  type SceneAccess,
  type SceneKit,
  type SceneTier,
  type ZoneId,
} from './types.js';

const HALF_PI = 1.5707963267948966;

const ALL_ZONES: ZoneId[] = [
  'energy_belt',
  'industrial_fringe',
  'scrap_wastes',
  'crystal_blight',
  'waterfront',
  'border',
  'market_fringe',
  'open_flats',
];

const NO_PAD = { padRadius: 0, padBiome: 'none' as const, markings: 'none' as const, stain: 'none' as const };
const CONC_PAD = { padRadius: 1, padBiome: 'concrete' as const, markings: 'none' as const, stain: 'none' as const };

function passableSat(propType: string, dx: number, dz: number, dyaw?: number): PartSpec {
  return {
    propType,
    dx,
    dz,
    ...(dyaw !== undefined ? { dyaw } : {}),
    surface: 'land',
    blocksPath: false,
    optional: true,
  };
}

function makeSpScenicKit(cfg: {
  id: string;
  name: string;
  zones: ZoneId[];
  tier: SceneTier;
  want: Array<[FieldId, number]>;
  spacing: number;
  access: SceneAccess;
  nucleus: string;
  satellites: PartSpec[];
  pad?: boolean;
  needs?: LinkClass[];
  feeds?: LinkClass[];
  lightY: number;
  lightColor: string;
  lightRadius: number;
  lightIntensity: number;
  dynamic?: boolean;
  extraLights?: SceneKit['lights'];
  emitterColor: string;
  emitterIntensity: number;
  emitterDx?: number;
  emitterDz?: number;
  extraEmitters?: SceneKit['emitters'];
  sign?: { dx: number; dz: number; propType: string };
  sound: string;
  coverField?: CoverFieldSpec;
  maxCount: number;
}): SceneKit {
  return {
    id: cfg.id,
    name: cfg.name,
    zones: cfg.zones,
    tier: cfg.tier,
    site: landSite(cfg.want, cfg.spacing, [5, 5]),
    access: cfg.access,
    nucleus: landNucleus(cfg.nucleus),
    satellites: cfg.satellites,
    ground: cfg.pad ? CONC_PAD : NO_PAD,
    ...(cfg.needs ? { needs: cfg.needs } : {}),
    ...(cfg.feeds ? { feeds: cfg.feeds } : {}),
    lights: [
      {
        dx: 0,
        dz: 0,
        y: cfg.lightY,
        color: cfg.lightColor,
        radius: cfg.lightRadius,
        intensity: cfg.lightIntensity,
        dynamic: Boolean(cfg.dynamic),
      },
      ...(cfg.extraLights ?? []),
    ],
    emitters: [
      {
        dx: cfg.emitterDx ?? 0,
        dz: cfg.emitterDz ?? 0,
        kind: 'mist',
        intensity: cfg.emitterIntensity,
        color: cfg.emitterColor,
        sound: cfg.sound,
      },
      ...(cfg.extraEmitters ?? []),
    ],
    signs: cfg.sign ? [cfg.sign] : [],
    sound: cfg.sound,
    soundId: cfg.sound,
    ...(cfg.coverField ? { coverField: cfg.coverField } : {}),
    states: ['intact'],
    blocking: 'offLane',
    maxCount: cfg.maxCount,
  };
}

/** The 13 general scenic kits drawn by `PRESET_MAP_THEMES.helios_commons.kits` (hero + 5 major + 7 minor). */
export const SOLARPUNK_SCENIC_KITS: readonly SceneKit[] = [
  // 1. Hero — Iconic central Sunwell Island landmark
  makeSpScenicKit({
    id: 'sp_helios_conservatory',
    name: 'Helios Supertree Conservatory',
    zones: ALL_ZONES,
    tier: 'hero',
    want: [
      ['midMap', 4],
      ['flat', 3],
      ['nearWater', 2],
      ['nearRoad', 1],
    ],
    spacing: 28,
    access: 'arterial',
    nucleus: 'spSupertreeTower',
    satellites: [
      landSat('spConservatoryDome', 2, 0),
      landSat('spStoneFountain', -2, 0),
      landSat('spBlossomTree', 0, -2),
      landSat('spBlossomTree', 2, 2),
      passableSat('spArtNouveauLamp', -2, 2),
      passableSat('spPergolaBench', 0, 2),
    ],
    pad: true,
    feeds: ['power'],
    lightY: 4.8,
    lightColor: SOLARPUNK_COLORS.warmAmber,
    lightRadius: 15,
    lightIntensity: 0.95,
    dynamic: true,
    extraLights: [
      { dx: 2, dz: 0, y: 2.8, color: SOLARPUNK_COLORS.aquamarine, radius: 11, intensity: 0.72, dynamic: false },
    ],
    emitterColor: SOLARPUNK_COLORS.aquamarine,
    emitterIntensity: 0.75,
    extraEmitters: [{ dx: -2, dz: 0, kind: 'mist', intensity: 0.65, color: SOLARPUNK_COLORS.parchmentCream }],
    sign: { dx: -2, dz: -2, propType: 'spBotanicalSignpost' },
    sound: 'amb_sp_conservatory',
    maxCount: 2,
  }),

  // 2. Major — Residential garden-ward skyline anchors
  makeSpScenicKit({
    id: 'sp_vertical_forest_ward',
    name: 'Vertical Forest Ward',
    zones: ['market_fringe', 'open_flats', 'border', 'waterfront'],
    tier: 'major',
    want: [
      ['nearRoad', 3],
      ['flat', 2],
      ['offDistrict', 1],
    ],
    spacing: 22,
    access: 'arterial',
    nucleus: 'spVerticalForestTower',
    satellites: [
      landSat('spRammedEarthHab', 2, 0),
      landSat('spRammedEarthHab', -2, 0),
      passableSat('spArtNouveauLamp', 2, 2),
      landSat('spCypressPair', -2, -2),
      passableSat('spTerracedPlanter', 0, 2),
    ],
    pad: true,
    needs: ['power'],
    lightY: 3.4,
    lightColor: SOLARPUNK_COLORS.warmAmber,
    lightRadius: 12,
    lightIntensity: 0.84,
    dynamic: true,
    emitterColor: SOLARPUNK_COLORS.jadeMist,
    emitterIntensity: 0.55,
    sign: { dx: -2, dz: 2, propType: 'spBotanicalSignpost' },
    sound: 'amb_sp_garden',
    maxCount: 5,
  }),

  // 3. Major — District civic plazas
  makeSpScenicKit({
    id: 'sp_civic_pavilion_plaza',
    name: 'Civic Pavilion Plaza',
    zones: ['market_fringe', 'open_flats', 'waterfront', 'border'],
    tier: 'major',
    want: [
      ['nearRoad', 3],
      ['flat', 2],
    ],
    spacing: 22,
    access: 'arterial',
    nucleus: 'spArtNouveauHall',
    satellites: [
      landSat('spSundialTotem', 2, 0),
      passableSat('spPergolaBench', -2, 0),
      landSat('spStoneFountain', 0, 2),
      passableSat('spArtNouveauLamp', 2, 2),
      passableSat('spAmphoraPlanters', -2, -2),
    ],
    pad: true,
    needs: ['power'],
    lightY: 3.2,
    lightColor: SOLARPUNK_COLORS.parchmentCream,
    lightRadius: 12.5,
    lightIntensity: 0.85,
    dynamic: true,
    emitterColor: SOLARPUNK_COLORS.aquamarine,
    emitterIntensity: 0.6,
    emitterDz: 2,
    sign: { dx: -2, dz: 2, propType: 'spBotanicalSignpost' },
    sound: 'amb_sp_market',
    maxCount: 5,
  }),

  // 4. Major — Canal-bank hydrological hubs
  makeSpScenicKit({
    id: 'sp_waterwheel_aqueduct',
    name: 'Waterwheel Aqueduct Mill',
    zones: ['waterfront', 'crystal_blight', 'industrial_fringe', 'open_flats'],
    tier: 'major',
    want: [
      ['nearWater', 3],
      ['flat', 2],
      ['nearRoad', 1],
    ],
    spacing: 22,
    access: 'arterial',
    nucleus: 'spWaterwheelMill',
    satellites: [
      landSat('spBioswaleWeir', 2, 0),
      passableSat('spLotusReedBed', -2, 0),
      passableSat('spCanalMarkerPost', 2, 2),
      passableSat('spAqueductSpan', 0, -2),
      landSat('spAqueductSegment', -2, -2),
    ],
    pad: true,
    feeds: ['pipeline'],
    lightY: 2.6,
    lightColor: SOLARPUNK_COLORS.aquamarine,
    lightRadius: 11.5,
    lightIntensity: 0.82,
    dynamic: true,
    emitterColor: SOLARPUNK_COLORS.aquamarine,
    emitterIntensity: 0.78,
    sign: { dx: -2, dz: 2, propType: 'spBotanicalSignpost' },
    sound: 'amb_sp_waterwheel',
    maxCount: 5,
  }),

  // 5. Major — Boulevard hubs & start-view lit landmark
  makeSpScenicKit({
    id: 'sp_transit_garden_hub',
    name: 'Garden Ringline Transit Hub',
    zones: ['market_fringe', 'open_flats', 'border', 'energy_belt', 'industrial_fringe'],
    tier: 'major',
    want: [
      ['nearRoad', 3],
      ['flat', 2],
    ],
    spacing: 20,
    access: 'arterial',
    nucleus: 'spTransitPavilion',
    satellites: [
      passableSat('spCivicMosaicArch', 0, 2),
      passableSat('spSolarCargoTrike', 2, 0),
      passableSat('spBotanicalSignpost', -2, 2),
      passableSat('spPergolaBench', -2, 0),
      passableSat('spArtNouveauLamp', 2, -2),
    ],
    pad: true,
    needs: ['power'],
    lightY: 3.1,
    lightColor: SOLARPUNK_COLORS.warmAmber,
    lightRadius: 12.5,
    lightIntensity: 0.88,
    dynamic: true,
    emitterColor: SOLARPUNK_COLORS.softGold,
    emitterIntensity: 0.5,
    sign: { dx: 2, dz: 2, propType: 'spBotanicalSignpost' },
    sound: 'amb_sp_transit',
    maxCount: 6,
  }),

  // 6. Major — Mid-ring architectural connectors
  makeSpScenicKit({
    id: 'sp_skybridge_terrace',
    name: 'Skybridge Garden Terrace',
    zones: ['market_fringe', 'open_flats', 'waterfront', 'border'],
    tier: 'major',
    want: [
      ['flat', 2],
      ['nearRoad', 2],
      ['midMap', 1],
    ],
    spacing: 22,
    access: 'arterial',
    nucleus: 'spSkybridgeGallery',
    satellites: [
      landSat('spBanyanGrove', 2, 0),
      passableSat('spTerracedPlanter', -2, 0),
      passableSat('spTerracedPlanter', 0, 2),
      passableSat('spArtNouveauLamp', -2, 2),
    ],
    pad: true,
    needs: ['power'],
    lightY: 3.6,
    lightColor: SOLARPUNK_COLORS.coralTerracotta,
    lightRadius: 11.5,
    lightIntensity: 0.8,
    dynamic: true,
    emitterColor: SOLARPUNK_COLORS.jadeMist,
    emitterIntensity: 0.55,
    sign: { dx: 2, dz: -2, propType: 'spBotanicalSignpost' },
    sound: 'amb_sp_garden',
    maxCount: 5,
  }),

  // 7. Minor — Productive food-tech clusters
  makeSpScenicKit({
    id: 'sp_aquaponics_garden',
    name: 'Aquaponics Spiral Terrace',
    zones: ['waterfront', 'market_fringe', 'open_flats', 'crystal_blight'],
    tier: 'minor',
    want: [
      ['flat', 2],
      ['nearWater', 1],
      ['nearRoad', 1],
    ],
    spacing: 18,
    access: 'arterial',
    nucleus: 'spAquaponicsSpiral',
    satellites: [
      passableSat('spTerracedPlanter', 2, 0),
      landSat('spRainCisternTower', -2, 0),
      passableSat('spTerracedPlanter', 0, 2),
      passableSat('spAmphoraPlanters', 2, 2),
    ],
    needs: ['pipeline'],
    lightY: 2.4,
    lightColor: SOLARPUNK_COLORS.aquamarine,
    lightRadius: 9.5,
    lightIntensity: 0.72,
    emitterColor: SOLARPUNK_COLORS.aquamarine,
    emitterIntensity: 0.65,
    sign: { dx: -2, dz: 2, propType: 'spNoticeBoard' },
    sound: 'amb_sp_conservatory',
    maxCount: 6,
  }),

  // 8. Minor — Sunlit energy groves
  makeSpScenicKit({
    id: 'sp_solar_orchard',
    name: 'Helios Solar Orchard',
    zones: ['energy_belt', 'open_flats', 'border', 'scrap_wastes', 'market_fringe'],
    tier: 'minor',
    want: [
      ['flat', 2],
      ['offDistrict', 1],
    ],
    spacing: 18,
    access: 'none',
    nucleus: 'spSolarSunflower',
    satellites: [
      passableSat('spSolarCanopyArray', 2, 0),
      landSat('spBlossomTree', -2, 0),
      landSat('spSolarSunflower', 0, -2),
      passableSat('spSolarBollardRow', 0, 2),
    ],
    feeds: ['power'],
    lightY: 2.2,
    lightColor: SOLARPUNK_COLORS.softGold,
    lightRadius: 10,
    lightIntensity: 0.78,
    emitterColor: SOLARPUNK_COLORS.warmAmber,
    emitterIntensity: 0.45,
    sign: { dx: 2, dz: 2, propType: 'spBotanicalSignpost' },
    sound: 'amb_sp_garden',
    maxCount: 6,
  }),

  // 9. Minor — Outer elevated ridge power nodes
  makeSpScenicKit({
    id: 'sp_wind_ridge',
    name: 'Helix Wind-Turbine Ridge',
    zones: ['energy_belt', 'border', 'open_flats', 'scrap_wastes', 'industrial_fringe'],
    tier: 'minor',
    want: [
      ['highGround', 2],
      ['flat', 1],
      ['offDistrict', 2],
    ],
    spacing: 20,
    access: 'none',
    nucleus: 'spHelixWindTurbine',
    satellites: [
      landSat('spEarthenBatteryBank', 2, 0),
      landSat('spSandstoneOutcrop', -2, 0),
      landSat('spSolarRelayPylon', 0, -2),
      passableSat('spWindChimeTotem', 2, 2),
    ],
    feeds: ['power'],
    lightY: 3.4,
    lightColor: SOLARPUNK_COLORS.parchmentCream,
    lightRadius: 10,
    lightIntensity: 0.74,
    emitterColor: SOLARPUNK_COLORS.aquamarine,
    emitterIntensity: 0.5,
    sound: 'amb_sp_turbine',
    maxCount: 6,
  }),

  // 10. Minor (Cover Field) — Mid-ring infantry cover zones
  makeSpScenicKit({
    id: 'sp_artisan_market',
    name: 'Artisan Commons Market',
    zones: ['market_fringe', 'open_flats', 'waterfront', 'border', 'scrap_wastes'],
    tier: 'minor',
    want: [
      ['nearRoad', 2],
      ['flat', 2],
    ],
    spacing: 18,
    access: 'arterial',
    nucleus: 'spMarketPavilion',
    satellites: [
      passableSat('spAmphoraPlanters', 2, 0),
      passableSat('spSolarCargoTrike', -2, 0),
      passableSat('spNoticeBoard', 0, 2),
      passableSat('spArtNouveauLamp', 2, 2),
      passableSat('spPergolaBench', -2, 2),
    ],
    lightY: 2.2,
    lightColor: SOLARPUNK_COLORS.coralTerracotta,
    lightRadius: 10.5,
    lightIntensity: 0.82,
    dynamic: true,
    emitterColor: SOLARPUNK_COLORS.warmAmber,
    emitterIntensity: 0.5,
    sign: { dx: -2, dz: -2, propType: 'spNoticeBoard' },
    sound: 'amb_sp_market',
    coverField: { radius: 6.5, damageMult: 0.78 },
    maxCount: 6,
  }),

  // 11. Minor — Quiet flanking garden sanctuaries
  makeSpScenicKit({
    id: 'sp_seed_sanctuary',
    name: 'Seed Vault Sanctuary',
    zones: ['market_fringe', 'open_flats', 'border', 'waterfront', 'crystal_blight'],
    tier: 'minor',
    want: [
      ['flat', 2],
      ['offDistrict', 1],
    ],
    spacing: 18,
    access: 'none',
    nucleus: 'spSeedLibrary',
    satellites: [
      landSat('spCypressPair', 2, 0),
      passableSat('spWindChimeTotem', -2, 0),
      passableSat('spWildflowerTuft', 0, 2),
      passableSat('spPergolaBench', 2, 2),
    ],
    lightY: 2.4,
    lightColor: SOLARPUNK_COLORS.parchmentCream,
    lightRadius: 9.5,
    lightIntensity: 0.74,
    emitterColor: SOLARPUNK_COLORS.jadeMist,
    emitterIntensity: 0.52,
    sign: { dx: -2, dz: 2, propType: 'spBotanicalSignpost' },
    sound: 'amb_sp_garden',
    maxCount: 6,
  }),

  // 12. Minor (Cover Field) — Craft & repair hubs near expansions
  makeSpScenicKit({
    id: 'sp_bamboo_coop',
    name: 'Bamboo Maker Co-op',
    zones: ['industrial_fringe', 'open_flats', 'waterfront', 'market_fringe', 'scrap_wastes', 'border'],
    tier: 'minor',
    want: [
      ['flat', 2],
      ['nearRoad', 1],
    ],
    spacing: 18,
    access: 'arterial',
    nucleus: 'spBambooWorkshop',
    satellites: [
      landSat('spBambooClump', 2, 0),
      landSat('spToolShareKiosk', -2, 0),
      landSat('spBambooClump', 0, -2),
      passableSat('spAmphoraPlanters', 2, 2),
    ],
    lightY: 2.2,
    lightColor: SOLARPUNK_COLORS.warmAmber,
    lightRadius: 10,
    lightIntensity: 0.78,
    emitterColor: SOLARPUNK_COLORS.softGold,
    emitterIntensity: 0.48,
    sign: { dx: -2, dz: 2, propType: 'spNoticeBoard' },
    sound: 'amb_sp_market',
    coverField: { radius: 6.5, damageMult: 0.78 },
    maxCount: 6,
  }),

  // 13. Minor — Natural wetland shore framing
  makeSpScenicKit({
    id: 'sp_lotus_bioswale',
    name: 'Lotus Bioswale Weir',
    zones: ['waterfront', 'crystal_blight', 'open_flats', 'border'],
    tier: 'minor',
    want: [
      ['nearWater', 3],
      ['flat', 1],
    ],
    spacing: 18,
    access: 'none',
    nucleus: 'spBioswaleWeir',
    satellites: [
      passableSat('spLotusReedBed', 2, 0),
      landSat('spMossyLimestoneCrag', -2, 0),
      passableSat('spTimberFootbridge', 0, 2),
      passableSat('spCanalMarkerPost', 2, 2),
    ],
    lightY: 1.8,
    lightColor: SOLARPUNK_COLORS.aquamarine,
    lightRadius: 9,
    lightIntensity: 0.72,
    emitterColor: SOLARPUNK_COLORS.aquamarine,
    emitterIntensity: 0.72,
    sound: 'amb_sp_waterwheel',
    maxCount: 6,
  }),
];

/** 14. Start-view-only passable 3x3 gateway guarantee for Solarpunk spawns (#81). */
export const SOLARPUNK_START_VIEW_KIT: SceneKit = {
  id: 'sp_pergola_promenade',
  name: 'Pergola Promenade Gateway',
  zones: ALL_ZONES,
  tier: 'minor',
  site: landSite(
    [
      ['flat', 2],
      ['nearRoad', 1],
    ],
    10,
    [3, 3],
    ['spawnZone', 'resourceKeepout', 'onWater']
  ),
  access: 'none',
  nucleus: { propType: 'spCivicMosaicArch', dx: 0, dz: 0, surface: 'land', blocksPath: false },
  satellites: [
    passableSat('spVinePergolaArch', 0, 1),
    passableSat('spArtNouveauLamp', 1, 0),
    passableSat('spPergolaBench', -1, 0),
  ],
  ground: NO_PAD,
  lights: [{ dx: 0, dz: 0, y: 2.6, color: SOLARPUNK_COLORS.warmAmber, radius: 9.5, intensity: 0.78, dynamic: false }],
  emitters: [{ dx: 0, dz: 0, kind: 'mist', intensity: 0.5, color: SOLARPUNK_COLORS.softGold, sound: 'amb_sp_garden' }],
  signs: [],
  sound: 'amb_sp_garden',
  soundId: 'amb_sp_garden',
  states: ['intact'],
  blocking: 'none',
  maxCount: 6,
  startViewOnly: true,
};

/** Anchor-bound Solarpunk valley gateway kit for map-edge roads. */
export const SOLARPUNK_EDGE_PORTAL_KIT: SceneKit = {
  id: 'sp_edge_gateway_portal',
  name: 'Valley Garden Gateway Portal',
  zones: ['border', 'open_flats', 'market_fringe'],
  tier: 'major',
  site: landSite(
    [
      ['mapEdge', 3],
      ['onRoad', 2],
    ],
    24,
    [5, 5],
    ['spawnZone', 'resourceKeepout']
  ),
  access: 'none',
  nucleus: { propType: 'spGardenGatewayPortal', dx: 0, dz: 0, surface: 'asphalt_overhead', blocksPath: false },
  satellites: [passableSat('spSolarBollardRow', 2, 0), passableSat('spArtNouveauLamp', -2, 0)],
  ground: NO_PAD,
  lights: [{ dx: 0, dz: 0, y: 3.4, color: SOLARPUNK_COLORS.warmAmber, radius: 13, intensity: 0.85, dynamic: false }],
  emitters: [
    { dx: 0, dz: 0, kind: 'mist', intensity: 0.55, color: SOLARPUNK_COLORS.aquamarine, sound: 'amb_sp_transit' },
  ],
  signs: [],
  sound: 'amb_sp_transit',
  soundId: 'amb_sp_transit',
  states: ['intact'],
  blocking: 'none',
  anchorBind: 'edgePortal',
  maxCount: 4,
};

function makeSpRule(
  id: string,
  name: string,
  rule: KitRule,
  tier: SceneTier,
  nucleusProp: string,
  satProps: readonly string[],
  lightColor: string,
  opts?: { sound?: string; landmarkProp?: string; emitterColor?: string; firstSatDyaw?: number }
): SceneKit {
  const coords: ReadonlyArray<readonly [number, number]> = [
    [-3, 0],
    [0, 3],
    [0, -3],
  ];
  return makeObjectiveRuleKit({
    id,
    name,
    rule,
    tier,
    nucleusProp,
    satellites: satProps.map((propType, i) =>
      passableSat(propType, coords[i][0], coords[i][1], i === 0 ? opts?.firstSatDyaw : undefined)
    ),
    lightColor,
    emitterKind: 'mist',
    emitterColor: opts?.emitterColor ?? lightColor,
    sound: opts?.sound,
    landmarkProp: opts?.landmarkProp,
  });
}

function makeSpHazardGroundingKit(
  id: string,
  name: string,
  nucleusProp: string,
  needs: Array<'pipeline' | 'power'>,
  color: string,
  sound: string
): SceneKit {
  const passableNucleus = nucleusProp === 'spVinePergolaArch' || nucleusProp === 'spSolarBollardRow';
  return {
    id,
    name,
    zones: ALL_ZONES,
    tier: 'minor',
    site: landSite([['flat', 1]], 8, [5, 5], ['spawnZone']),
    access: 'none',
    needs,
    feeds: [],
    ground: NO_PAD,
    nucleus: { propType: nucleusProp, dx: 0, dz: 0, surface: 'land', blocksPath: !passableNucleus },
    satellites: [passableSat('spSolarBollardRow', 3, 0)],
    lights: [{ dx: 0, dz: 0, color, radius: 7.5, intensity: 0.68 }],
    emitters: [{ dx: 0, dz: 0, kind: 'mist', intensity: 0.62, color }],
    signs: [],
    sound,
    soundId: sound,
    states: ['intact'],
    blocking: 'none',
    maxCount: 0,
  };
}

/** Solarpunk objective rule framing kits (used ONLY when `assetPack === 'solarpunk'`). */
export const SOLARPUNK_RULE_KITS: readonly SceneKit[] = [
  makeSpRule(
    'rule_sp_overwatch_spire',
    'Helios Observation Terrace',
    { host: 'techLandmark', type: 'overwatch_spire' },
    'hero',
    'spCivicMosaicArch',
    ['spArtNouveauLamp', 'spBotanicalSignpost', 'spSolarBollardRow'],
    SOLARPUNK_COLORS.aquamarine,
    { sound: 'amb_sp_conservatory' }
  ),
  makeSpRule(
    'rule_sp_nano_gantry',
    'Artisan Reclamation Commons',
    { host: 'techLandmark', type: 'nano_gantry' },
    'hero',
    'spSolarCanopyArray',
    ['spAmphoraPlanters', 'spArtNouveauLamp', 'spSolarBollardRow'],
    SOLARPUNK_COLORS.warmAmber,
    { sound: 'amb_sp_market' }
  ),
  makeSpRule(
    'rule_sp_skydrop_pad',
    'Glider Beacon Terrace',
    { host: 'techLandmark', type: 'skydrop_pad' },
    'hero',
    'spSolarCanopyArray',
    ['spSolarBollardRow', 'spArtNouveauLamp', 'spWindChimeTotem'],
    SOLARPUNK_COLORS.softGold,
    { sound: 'amb_sp_transit' }
  ),
  makeSpRule(
    'rule_sp_geo_reactor',
    'Solar-Thermal Core Terrace',
    { host: 'techLandmark', type: 'geo_reactor' },
    'hero',
    'spSolarCanopyArray',
    ['spSolarBollardRow', 'spTerracedPlanter', 'spArtNouveauLamp'],
    SOLARPUNK_COLORS.coralTerracotta,
    { sound: 'amb_sp_turbine' }
  ),
  makeSpRule(
    'rule_sp_substation',
    'Micro-Grid Battery Station',
    { host: 'techLandmark', type: 'substation' },
    'major',
    'spSolarCanopyArray',
    ['spSolarBollardRow', 'spArtNouveauLamp', 'spNoticeBoard'],
    SOLARPUNK_COLORS.aquamarine,
    { sound: 'amb_sp_turbine', landmarkProp: 'spEarthenBatteryBank' }
  ),
  makeSpRule(
    'rule_sp_watch_post',
    'Garden Ranger Post',
    { host: 'techLandmark', type: 'watch_post' },
    'major',
    'spBotanicalSignpost',
    ['spVinePergolaArch', 'spArtNouveauLamp', 'spPergolaBench'],
    SOLARPUNK_COLORS.parchmentCream,
    { sound: 'amb_sp_garden' }
  ),
  makeSpRule(
    'rule_sp_garrison_strongpoint',
    'Arbor Warden Pavilion',
    { host: 'garrison', type: 'garrison_strongpoint' },
    'major',
    'spVinePergolaArch',
    ['spArtNouveauLamp', 'spSolarBollardRow'],
    SOLARPUNK_COLORS.warmAmber,
    { sound: 'amb_sp_garden' }
  ),
  makeSpRule(
    'rule_sp_precinct_bunker',
    'Commons Civic Gatehouse',
    { host: 'garrison', type: 'precinct_bunker' },
    'major',
    'spCivicMosaicArch',
    ['spPergolaBench', 'spArtNouveauLamp'],
    SOLARPUNK_COLORS.parchmentCream,
    { sound: 'amb_sp_market' }
  ),
  makeSpRule(
    'rule_sp_fortified_ruin',
    'Mossy Limestone Alcove',
    { host: 'garrison', type: 'fortified_ruin' },
    'minor',
    'spTerracedPlanter',
    ['spAmphoraPlanters', 'spArtNouveauLamp'],
    SOLARPUNK_COLORS.warmAmber,
    { sound: 'amb_sp_garden' }
  ),
  makeSpRule(
    'rule_sp_collapsible_gantry',
    'Trellis Arch Crossing',
    { host: 'choke', type: 'collapsible_gantry' },
    'major',
    'spVinePergolaArch',
    ['spSolarBollardRow', 'spArtNouveauLamp'],
    SOLARPUNK_COLORS.warmAmber,
    { firstSatDyaw: HALF_PI }
  ),
  makeSpRule(
    'rule_sp_holo_arch',
    'Mosaic Avenue Arch',
    { host: 'choke', type: 'holo_arch' },
    'major',
    'spCivicMosaicArch',
    ['spSolarBollardRow', 'spArtNouveauLamp'],
    SOLARPUNK_COLORS.aquamarine
  ),
  makeSpRule(
    'rule_sp_salvage_relay',
    'Material-Cycle Relay Plaza',
    { host: 'relay' },
    'major',
    'spSolarBollardRow',
    ['spAmphoraPlanters', 'spArtNouveauLamp'],
    SOLARPUNK_COLORS.warmAmber,
    { sound: 'amb_sp_market', emitterColor: SOLARPUNK_COLORS.softGold }
  ),
  makeSpRule(
    'rule_sp_cache',
    'Harvest Supply Terrace',
    { host: 'cache' },
    'minor',
    'spAmphoraPlanters',
    ['spTerracedPlanter', 'spArtNouveauLamp'],
    SOLARPUNK_COLORS.softGold
  ),
  makeSpRule(
    'rule_sp_vault',
    'Seed Reserve Pavilion',
    { host: 'vault' },
    'major',
    'spSolarCanopyArray',
    ['spAmphoraPlanters', 'spNoticeBoard'],
    SOLARPUNK_COLORS.coralTerracotta
  ),
  makeSpRule(
    'rule_sp_relic',
    'Solstice Sanctuary Ring',
    { host: 'relic' },
    'hero',
    'spCivicMosaicArch',
    ['spVinePergolaArch', 'spWindChimeTotem', 'spArtNouveauLamp'],
    SOLARPUNK_COLORS.parchmentCream,
    { sound: 'amb_sp_conservatory' }
  ),
  makeSpRule(
    'rule_sp_stealth_park',
    'Canopy Shade Glade',
    { host: 'stealthPark' },
    'minor',
    'spVinePergolaArch',
    ['spTerracedPlanter', 'spPergolaBench'],
    SOLARPUNK_COLORS.jadeMist,
    { sound: 'amb_sp_garden' }
  ),
  makeSpRule(
    'rule_sp_waystation',
    'Ringline Eco-Transit Halt',
    { host: 'waystation' },
    'major',
    'spCivicMosaicArch',
    ['spPergolaBench', 'spBotanicalSignpost'],
    SOLARPUNK_COLORS.aquamarine,
    { sound: 'amb_sp_transit' }
  ),
  makeSpRule(
    'rule_sp_bridge',
    'Arched Canal Crossing',
    { host: 'bridge' },
    'major',
    'spVinePergolaArch',
    ['spCanalMarkerPost', 'spArtNouveauLamp'],
    SOLARPUNK_COLORS.warmAmber,
    { sound: 'amb_sp_waterwheel', emitterColor: SOLARPUNK_COLORS.aquamarine }
  ),
  makeSpRule(
    'rule_sp_cryo_pump_station',
    'Aqueduct Cooling Cistern',
    { host: 'hazardSource', hazard: 'cryo_leak' },
    'minor',
    'spSolarBollardRow',
    ['spCanalMarkerPost', 'spArtNouveauLamp'],
    SOLARPUNK_COLORS.aquamarine,
    { sound: 'amb_sp_waterwheel', landmarkProp: 'spRainCisternTower' }
  ),
];

/** Solarpunk grounding kits for all 6 hazard/anchor families (100% Solarpunk props & safe hues). */
export const SOLARPUNK_HAZARD_GROUNDING_KITS: readonly SceneKit[] = [
  makeSpHazardGroundingKit(
    'sp_hazard_geo_wellhead',
    'Solar-Thermal Cistern',
    'spRainCisternTower',
    ['pipeline'],
    SOLARPUNK_COLORS.coralTerracotta,
    'amb_sp_turbine'
  ),
  makeSpHazardGroundingKit(
    'sp_hazard_cryo_rupture',
    'Aqueduct Sluice Gate',
    'spAqueductSegment',
    ['pipeline'],
    SOLARPUNK_COLORS.aquamarine,
    'amb_sp_waterwheel'
  ),
  makeSpHazardGroundingKit(
    'sp_hazard_transformer_node',
    'Micro-Grid Battery Pod',
    'spEarthenBatteryBank',
    ['power'],
    SOLARPUNK_COLORS.warmAmber,
    'amb_sp_turbine'
  ),
  makeSpHazardGroundingKit(
    'sp_hazard_stealth_edge',
    'Botanical Trellis Glade',
    'spVinePergolaArch',
    [],
    SOLARPUNK_COLORS.jadeMist,
    'amb_sp_garden'
  ),
  makeSpHazardGroundingKit(
    'sp_hazard_choke_perimeter',
    'Bollard Crossing Gate',
    'spSolarBollardRow',
    [],
    SOLARPUNK_COLORS.parchmentCream,
    'amb_sp_transit'
  ),
  makeSpHazardGroundingKit(
    'sp_hazard_crystal_weir',
    'Crystal Garden Weir',
    'spBioswaleWeir',
    [],
    SOLARPUNK_COLORS.aquamarine,
    'amb_sp_waterwheel'
  ),
];

export const ALL_SOLARPUNK_SCENE_KITS: readonly SceneKit[] = [
  ...SOLARPUNK_SCENIC_KITS,
  SOLARPUNK_START_VIEW_KIT,
  SOLARPUNK_EDGE_PORTAL_KIT,
  ...SOLARPUNK_RULE_KITS,
  ...SOLARPUNK_HAZARD_GROUNDING_KITS,
];

/** The 13 free scenic kit IDs placed in `PRESET_MAP_THEMES.helios_commons.kits`. */
export const SOLARPUNK_THEME_KIT_IDS: readonly string[] = SOLARPUNK_SCENIC_KITS.map((k) => k.id);
