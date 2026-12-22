import type { BIOME } from '../../game/map/constants.js';

export type CampaignCommandId = 'ironbloom' | 'glassbone' | 'chitin' | 'aurelia' | 'rustborn';

export type CampaignMissionIndex = '01' | '02' | '03' | '04' | '05' | '06' | '07' | '08' | '09';

export type CampaignMissionId = `${CampaignCommandId}-${CampaignMissionIndex}`;

export type CampaignHomeId = `${CampaignCommandId}-home`;

export type CampaignSheetId = CampaignMissionId | CampaignHomeId | 'last-lift';

export type HorizonStateId = 'intact' | 'rising' | 'fractured';

export type CameraHeightBandId = 'low' | 'mid' | 'high';

export type ReadabilityWeatherId = 'day' | 'rain';

export type AssetSourcePool =
  | 'building'
  | 'unit'
  | 'prop'
  | 'scenery'
  | 'districtSkin'
  | 'ambient'
  | 'debris'
  | 'expansion'
  | 'feature'
  | 'crystal'
  | 'wave2'
  | 'sceneKit'
  | 'biome'
  | 'mapTheme';

export type CityKitCategory =
  | 'district_skin'
  | 'street_civic'
  | 'industrial_port'
  | 'transit_crossing'
  | 'solarpunk_commons'
  | 'hinterland_nature'
  | 'delivery_objective';

export type CommissionCategory =
  | 'hero_prop'
  | 'vehicle_rig'
  | 'architectural_state'
  | 'crowd_actor'
  | 'decal_ui_prop'
  | 'fx_weather_overlay'
  | 'audio_cue';

export type CommissionDiscipline = 'art_3d' | 'art_2d_decal' | 'vfx_anim' | 'audio';

export type CommissionPriority = 'p0_shared_critical' | 'p1_faction_landmark' | 'p2_mission_beat' | 'p3_audio_polish';

export interface ScaleEnvelope {
  readonly label: string;
  readonly widthWorld: readonly [number, number];
  readonly heightWorld: readonly [number, number];
  readonly footprintTiles?: readonly [number, number];
  readonly notes: string;
}

export interface ScaleRuleSpec {
  readonly tileSizeWorld: number;
  readonly worldGridTiles: number;
  readonly worldSizeUnits: number;
  readonly minWalkwayTiles: number;
  readonly minVehicleLaneTiles: number;
  readonly convoyTurningApronTiles: number;
  readonly buildingSouthExitApronTiles: number;
  readonly airliftReachTiles: number;
  readonly cameraPitchDeg: number;
  readonly cameraYawDeg: number;
  readonly cameraFovDeg: number;
  readonly foregroundOcclusionRatio: number;
  readonly inkOutlineHex: string;
  readonly envelopes: readonly ScaleEnvelope[];
}

export interface CameraHeightPreset {
  readonly id: CameraHeightBandId;
  readonly label: string;
  readonly height: number;
  readonly pitchDeg: number;
  readonly yawDeg: number;
  readonly fovDeg: number;
  readonly purpose: string;
  readonly readabilityChecks: readonly string[];
}

export interface ReadabilityPlateSpec {
  readonly id: string;
  readonly heightBand: CameraHeightBandId;
  readonly weather: ReadabilityWeatherId;
  readonly timeOfDay: number;
  readonly weatherType: 'clear' | 'downpour';
  readonly precipIntensity: number;
  readonly wetness: number;
  readonly file: string;
}

export interface CityKitInventoryEntry {
  readonly id: string;
  readonly label: string;
  readonly category: CityKitCategory;
  readonly pool: AssetSourcePool;
  readonly verifiedIds: readonly string[];
  readonly representativeSheets: readonly CampaignSheetId[];
  readonly notes: string;
}

export interface FactionSilhouetteSpec {
  readonly commandId: CampaignCommandId;
  readonly name: string;
  readonly homeSheet: CampaignHomeId;
  readonly homeDistrict: string;
  readonly primaryHex: string;
  readonly secondaryHex: string;
  readonly accentHex: string;
  readonly glowHex: string;
  readonly silhouetteLanguage: string;
  readonly structuralMotifs: readonly string[];
  readonly groundReadabilityCue: string;
  readonly signatureUnitIds: readonly string[];
  readonly signatureBuildingIds: readonly string[];
  readonly signatureFeatureIds: readonly string[];
  readonly homeDistrictSkinIds: readonly string[];
  readonly preferredMapThemes: readonly string[];
  readonly artReferenceAnchor: string;
  readonly coreRelayCarrierUnitId: string;
}

export interface TerrainMaterialSpec {
  readonly biomeKey: keyof typeof BIOME;
  readonly biomeId: number;
  readonly label: string;
  readonly surfaceRole: string;
  readonly dayHex: string;
  readonly rainWetnessCue: string;
  readonly passable: boolean;
  readonly campaignUse: string;
}

export interface MapThemeRefSpec {
  readonly themeId: string;
  readonly kind: 'archetype' | 'preset';
  readonly campaignRole: string;
  readonly commands: readonly CampaignCommandId[];
}

export interface CommissionItem {
  readonly id: string;
  readonly label: string;
  readonly category: CommissionCategory;
  readonly discipline: CommissionDiscipline;
  readonly priority: CommissionPriority;
  readonly sheets: readonly CampaignSheetId[];
  readonly reuseCount: number;
  readonly summary: string;
  readonly onHandAnchors: readonly string[];
}

export interface SheetAssetAudit {
  readonly sheetId: CampaignSheetId;
  readonly commandId: CampaignCommandId | 'shared';
  readonly title: string;
  readonly docPath: string;
  readonly footprintTiles: readonly [number, number];
  readonly onHandIds: readonly string[];
  readonly onHandSummary: string;
  readonly commissionIds: readonly string[];
  readonly commissionSummary: string;
}

export interface HorizonPalette {
  readonly zenithHex: string;
  readonly horizonHex: string;
  readonly hazeHex: string;
  readonly cloudHex: string;
}

export interface HorizonLightingSpec {
  readonly sunColorHex: string;
  readonly ambientHex: string;
  readonly shadowTintHex: string;
  readonly fogStartWorld: number;
  readonly fogEndWorld: number;
}

export interface HorizonPlanetBackdropSpec {
  readonly oceanHex: string | null;
  readonly polarCapHex: string | null;
  readonly continentHex: string | null;
  readonly fissureGlowHex: string | null;
  readonly description: string;
}

export interface HorizonSpec {
  readonly id: HorizonStateId;
  readonly label: string;
  readonly campaignWindow: string;
  readonly skyPalette: HorizonPalette;
  readonly lighting: HorizonLightingSpec;
  readonly planetAndOcean: HorizonPlanetBackdropSpec;
  readonly allowedElements: readonly string[];
  readonly forbiddenElements: readonly string[];
  readonly preservesSkirmishView: boolean;
  readonly liveRendererComponents: readonly string[];
  readonly referencePlate: string;
  readonly baselineComparisonPlate?: string;
}
