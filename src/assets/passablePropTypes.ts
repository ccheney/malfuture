/**
 * Pure data-only list of Wave 6 and Wave 7 passable city prop IDs (arches, grates,
 * pads, clutter, and low natural props that units walk under or over).
 *
 * Strictly zero runtime imports so map generation, scene kits, and audit modules
 * can query passable prop types without loading `src/engine`.
 */

export const WAVE6_PASSABLE_PROP_TYPES = new Set<string>([
  'highwayGantrySpan',
  'crosswalkSignalArch',
  'tunnelPortalArch',
  'tunnelRoofVentDeck',
  'sectorEdgeBlastPortal',
  'neonLanternArch',
  'supplyHelipad',
  'steamVentGrate',
  'hologramProjectorPad',
  'overgrownConservatoryArch',
]);

export const ENERGY_SIGNAL_PASSABLE_PROP_TYPES: string[] = [];
export const EXTRACTION_PROCESS_PASSABLE_PROP_TYPES: string[] = [];
export const LOGISTICS_WASTE_PASSABLE_PROP_TYPES: string[] = ['droneChargingPad', 'scrapPileSmall'];
export const RUINS_MEGASTRUCTURE_PASSABLE_PROP_TYPES: readonly string[] = ['megastructureRib', 'fallenDeckSlab'];
export const CROSSING_HARDWARE_PASSABLE_PROP_TYPES: readonly string[] = [
  'viaductDeck',
  'roofedTunnelPortal',
  'causewayCulvert',
  'interchangeRamp',
  'reflectorPostRow',
];
export const SETTLEMENT_PASSABLE_PROP_TYPES: readonly string[] = ['shrineGate', 'stringLightPole', 'frontierBrazier'];
export const BORDER_SECURITY_PASSABLE_PROP_TYPES: ReadonlyArray<string> = ['chevronPostRow'];
export const GROUND_CLUTTER_PASSABLE_PROP_TYPES: ReadonlyArray<string> = [
  'barrelCluster',
  'tyreStack',
  'coneRow',
  'cableSpool',
  'palletStack',
  'tarpedCargo',
  'scavengerDroneFlock',
  'frontierHaulTruck',
  'dustDevilVortex',
  'ashMothSwarm',
];
export const NATURAL_VARIETY_PASSABLE_PROP_TYPES: ReadonlyArray<string> = [
  'reedBed',
  'dryGrassTuft',
  'thornScrub',
  'marshFungus',
];

export const WAVE7_PASSABLE_PROP_TYPES = new Set<string>([
  ...ENERGY_SIGNAL_PASSABLE_PROP_TYPES,
  ...EXTRACTION_PROCESS_PASSABLE_PROP_TYPES,
  ...LOGISTICS_WASTE_PASSABLE_PROP_TYPES,
  ...RUINS_MEGASTRUCTURE_PASSABLE_PROP_TYPES,
  ...CROSSING_HARDWARE_PASSABLE_PROP_TYPES,
  ...SETTLEMENT_PASSABLE_PROP_TYPES,
  ...BORDER_SECURITY_PASSABLE_PROP_TYPES,
  ...NATURAL_VARIETY_PASSABLE_PROP_TYPES,
  ...GROUND_CLUTTER_PASSABLE_PROP_TYPES,
]);

export const SOLARPUNK_PASSABLE_PROP_TYPES = new Set<string>([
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

export const PASSABLE_CITY_PROP_TYPES = new Set<string>([
  ...WAVE6_PASSABLE_PROP_TYPES,
  ...WAVE7_PASSABLE_PROP_TYPES,
  ...SOLARPUNK_PASSABLE_PROP_TYPES,
]);
