/**
 * Canonical Solarpunk prop pools, passable/blocking classifications, and zero-leakage
 * replacement tables for maps with `mapTheme.assetPack === 'solarpunk'` (Helios Commons).
 *
 * Strictly zero runtime/engine imports so map generation, scene kits, and audit modules
 * share one authoritative contract matching `src/assets/solarpunk/`.
 */

import type { MapTheme } from '../types.js';

export function isSolarpunkMap(map: { mapTheme?: MapTheme | null } | null | undefined): boolean {
  return map?.mapTheme?.assetPack === 'solarpunk';
}

export function isSolarpunkTheme(theme: MapTheme | null | undefined): boolean {
  return theme?.assetPack === 'solarpunk';
}

/** Exact 48 canonical Solarpunk prop IDs shared with `prop-modeler`. */
export const ALL_SOLARPUNK_PROP_TYPES: readonly string[] = [
  // Architecture (10)
  'spSupertreeTower',
  'spConservatoryDome',
  'spVerticalForestTower',
  'spRammedEarthHab',
  'spArtNouveauHall',
  'spAquaponicsSpiral',
  'spMarketPavilion',
  'spSeedLibrary',
  'spSkybridgeGallery',
  'spBambooWorkshop',
  // Energy & Water (8)
  'spHelixWindTurbine',
  'spSolarSunflower',
  'spSolarCanopyArray',
  'spWaterwheelMill',
  'spRainCisternTower',
  'spEarthenBatteryBank',
  'spBioswaleWeir',
  'spSolarRelayPylon',
  // Botany & Terrain (10)
  'spBanyanGrove',
  'spBlossomTree',
  'spCypressPair',
  'spBambooClump',
  'spTerracedPlanter',
  'spLotusReedBed',
  'spWildflowerTuft',
  'spMossyLimestoneCrag',
  'spSandstoneOutcrop',
  'spGardenIslet',
  // Transit & Crossings (7)
  'spStoneArchBridgePylon',
  'spVinePergolaArch',
  'spTransitPavilion',
  'spAqueductSpan',
  'spAqueductSegment',
  'spGardenGatewayPortal',
  'spTimberFootbridge',
  // Street & Community (8)
  'spArtNouveauLamp',
  'spPergolaBench',
  'spSolarCargoTrike',
  'spToolShareKiosk',
  'spAmphoraPlanters',
  'spWindChimeTotem',
  'spStoneFountain',
  'spSolarBollardRow',
  // Signage & Wayfinding (5)
  'spCivicMosaicArch',
  'spBotanicalSignpost',
  'spSundialTotem',
  'spNoticeBoard',
  'spCanalMarkerPost',
] as const;

export const ALL_SOLARPUNK_PROP_SET: ReadonlySet<string> = new Set(ALL_SOLARPUNK_PROP_TYPES);

/** Passable Solarpunk props (units walk under or over them; kerb, overhead, clutter, start-view). */
export const SOLARPUNK_PASSABLE_PROP_TYPES: ReadonlySet<string> = new Set([
  'spSolarCanopyArray',
  'spTerracedPlanter',
  'spLotusReedBed',
  'spWildflowerTuft',
  'spVinePergolaArch',
  'spAqueductSpan',
  'spGardenGatewayPortal',
  'spTimberFootbridge',
  'spArtNouveauLamp',
  'spPergolaBench',
  'spSolarCargoTrike',
  'spAmphoraPlanters',
  'spWindChimeTotem',
  'spSolarBollardRow',
  'spCivicMosaicArch',
  'spBotanicalSignpost',
  'spNoticeBoard',
  'spCanalMarkerPost',
]);

/** Non-blocking natural canal/wetland ambient props (treated like `acidIslet`). */
export const SOLARPUNK_NON_BLOCKING_AMBIENT_PROPS: ReadonlySet<string> = new Set(['spGardenIslet']);

/** Natural botany, rock, islet, and wind-chime props recognized by the outskirts natural audit. */
export const SOLARPUNK_NATURE_AND_AMBIENT_PROPS: ReadonlySet<string> = new Set([
  'spBanyanGrove',
  'spBlossomTree',
  'spCypressPair',
  'spBambooClump',
  'spTerracedPlanter',
  'spLotusReedBed',
  'spWildflowerTuft',
  'spMossyLimestoneCrag',
  'spSandstoneOutcrop',
  'spGardenIslet',
  'spWindChimeTotem',
]);

/** 2x2 blocking Solarpunk structures matching `PROP_SPECS` footprints. */
export const SOLARPUNK_2X2_BLOCKING_PROPS: ReadonlySet<string> = new Set([
  'spSupertreeTower',
  'spConservatoryDome',
  'spVerticalForestTower',
  'spArtNouveauHall',
  'spSkybridgeGallery',
  'spWaterwheelMill',
  'spTransitPavilion',
]);

/** Solarpunk props carrying skyline/wide/wayfinding signage mounts (#81 start-view invariant). */
export const SOLARPUNK_SKYLINE_SIGN_PROP_TYPES: readonly string[] = [
  'spCivicMosaicArch',
  'spBotanicalSignpost',
  'spSundialTotem',
  'spNoticeBoard',
  'spTransitPavilion',
  'spArtNouveauHall',
  'spVerticalForestTower',
  'spSupertreeTower',
  'spGardenGatewayPortal',
];

/** Solarpunk props tinted by the 4 dedicated Solarpunk district styles [11, 12, 13, 14]. */
export const SOLARPUNK_COLORED_PROP_TYPES: ReadonlySet<string> = new Set([
  'spSupertreeTower',
  'spConservatoryDome',
  'spVerticalForestTower',
  'spRammedEarthHab',
  'spArtNouveauHall',
  'spAquaponicsSpiral',
  'spMarketPavilion',
  'spSeedLibrary',
  'spSkybridgeGallery',
  'spBambooWorkshop',
  'spHelixWindTurbine',
  'spSolarSunflower',
  'spSolarCanopyArray',
  'spWaterwheelMill',
  'spRainCisternTower',
  'spEarthenBatteryBank',
  'spBioswaleWeir',
  'spSolarRelayPylon',
  'spStoneArchBridgePylon',
  'spVinePergolaArch',
  'spTransitPavilion',
  'spAqueductSpan',
  'spAqueductSegment',
  'spGardenGatewayPortal',
  'spArtNouveauLamp',
  'spToolShareKiosk',
  'spStoneFountain',
  'spCivicMosaicArch',
  'spBotanicalSignpost',
  'spSundialTotem',
  'spNoticeBoard',
  'spCanalMarkerPost',
]);

/** Lush Solarpunk canopy trees woven into garden-city districts & boulevards. */
export const SOLARPUNK_URBAN_TREES: readonly string[] = [
  'spBanyanGrove',
  'spBlossomTree',
  'spCypressPair',
  'spBambooClump',
];

/** Passable kerb accents substituted when a blocking district pick would close a link core. */
export const SOLARPUNK_KERB_PASSABLE_ACCENTS: readonly string[] = [
  'spArtNouveauLamp',
  'spTerracedPlanter',
  'spWildflowerTuft',
  'spPergolaBench',
  'spAmphoraPlanters',
  'spTerracedPlanter',
  'spSolarBollardRow',
  'spWindChimeTotem',
];

/** Road-facing street furniture aligned to cardinal road adjacency. */
export const SOLARPUNK_STREET_FURNITURE_TYPES: ReadonlySet<string> = new Set([
  'spArtNouveauLamp',
  'spPergolaBench',
  'spSolarCargoTrike',
  'spAmphoraPlanters',
  'spSolarBollardRow',
  'spNoticeBoard',
  'spBotanicalSignpost',
  'spTerracedPlanter',
  'spWindChimeTotem',
]);

// --- District prop pools (zero cyberpunk leakage for `urbanProps.ts`) ---

export const SOLARPUNK_MEGA_PLAZA_LANDMARKS: readonly string[] = [
  'spSupertreeTower',
  'spConservatoryDome',
  'spArtNouveauHall',
  'spTransitPavilion',
  'spStoneFountain',
  'spSundialTotem',
];

export const SOLARPUNK_MEGA_TOWERS: readonly string[] = [
  'spVerticalForestTower',
  'spSkybridgeGallery',
  'spArtNouveauHall',
  'spAquaponicsSpiral',
  'spSeedLibrary',
];

export const SOLARPUNK_MEGA_MID_BLOCKS: readonly string[] = [
  'spRammedEarthHab',
  'spMarketPavilion',
  'spSeedLibrary',
  'spAquaponicsSpiral',
  'spBambooWorkshop',
  'spToolShareKiosk',
];

export const SOLARPUNK_MEGA_STREET_ACCENTS: readonly string[] = [
  'spArtNouveauLamp',
  'spTerracedPlanter',
  'spWildflowerTuft',
  'spPergolaBench',
  'spSolarCargoTrike',
  'spAmphoraPlanters',
  'spNoticeBoard',
  'spTerracedPlanter',
  'spSolarBollardRow',
  'spWindChimeTotem',
];

export const SOLARPUNK_INDUSTRIAL_PROPS: readonly string[] = [
  'spWaterwheelMill',
  'spHelixWindTurbine',
  'spSolarSunflower',
  'spRainCisternTower',
  'spEarthenBatteryBank',
  'spBambooWorkshop',
  'spAquaponicsSpiral',
  'spBioswaleWeir',
];

export const SOLARPUNK_INDUSTRIAL_ACCENTS: readonly string[] = [
  'spSolarCanopyArray',
  'spToolShareKiosk',
  'spAmphoraPlanters',
  'spSolarBollardRow',
  'spSolarCargoTrike',
  'spNoticeBoard',
];

export const SOLARPUNK_BIO_CIVIC_PROPS: readonly string[] = [
  'spConservatoryDome',
  'spArtNouveauHall',
  'spSeedLibrary',
  'spMarketPavilion',
  'spRammedEarthHab',
  'spAquaponicsSpiral',
  'spStoneFountain',
  'spBioswaleWeir',
];

export const SOLARPUNK_BIO_CIVIC_ACCENTS: readonly string[] = [
  'spTerracedPlanter',
  'spWildflowerTuft',
  'spLotusReedBed',
  'spSolarCanopyArray',
  'spPergolaBench',
  'spToolShareKiosk',
  'spSundialTotem',
  'spWindChimeTotem',
  'spStoneFountain',
];

export const SOLARPUNK_SAFE_1X1_FALLBACKS: readonly string[] = [
  'spRammedEarthHab',
  'spMarketPavilion',
  'spSeedLibrary',
  'spAquaponicsSpiral',
  'spBambooWorkshop',
];

export const SOLARPUNK_SKIRT_DEPOT_POOLS: Readonly<
  Record<'industrial_hub' | 'bio_civic' | 'megacity_core', readonly string[]>
> = {
  industrial_hub: ['spEarthenBatteryBank', 'spRainCisternTower', 'spSolarCanopyArray', 'spAmphoraPlanters'],
  bio_civic: ['spSolarCanopyArray', 'spTerracedPlanter', 'spToolShareKiosk', 'spAmphoraPlanters'],
  megacity_core: ['spTransitPavilion', 'spMarketPavilion', 'spToolShareKiosk', 'spSolarCanopyArray'],
};

/** Utility plan prop type substitution when `assetPack === 'solarpunk'`. */
export const SOLARPUNK_UTILITY_PROP_MAP: Readonly<
  Record<'utilityPowerPylon' | 'pipelineSegmentRun' | 'pipelineJunctionValve' | 'pipeBridge', string>
> = {
  utilityPowerPylon: 'spSolarRelayPylon',
  pipelineSegmentRun: 'spAqueductSegment',
  pipelineJunctionValve: 'spBioswaleWeir',
  pipeBridge: 'spAqueductSpan',
};

/** Safe Solarpunk lighting/emitter palette (strictly outside MALFUTURE's 4 hazard hue bands #80). */
export const SOLARPUNK_COLORS = {
  warmAmber: '#efc56a',
  coralTerracotta: '#e68364',
  aquamarine: '#48bfb4',
  parchmentCream: '#f4e8ce',
  softGold: '#f0cf7d',
  jadeMist: '#5cc9b8',
} as const;
