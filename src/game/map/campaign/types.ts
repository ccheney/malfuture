/**
 * Contracts for authored 5x5 (A1..E5) campaign maps materialized inside the 192x192 tile world.
 * Pure deterministic types & constants: zero DOM, storage, net, engine/render, UI, or i18n imports.
 */

import type {
  CampaignBasePreset,
  CampaignCommandId,
  CampaignFootprint,
  CampaignHomeVisitId,
  CampaignMissionId,
  SurveyGridCol,
  SurveyGridCoord,
  SurveyGridRow,
} from '../../campaign/types.js';
import type { GameMapLike, PlaceKind, TilePoint } from '../constants.js';

export type CampaignMovementClass = 'infantry' | 'wheeled' | 'tracked' | 'hover' | 'amphibious' | 'air';

export const CAMPAIGN_MOVEMENT_CLASSES = [
  'infantry',
  'wheeled',
  'tracked',
  'hover',
  'amphibious',
  'air',
] as const satisfies readonly CampaignMovementClass[];

export type CampaignCardinalEdge = 'north' | 'south' | 'east' | 'west';

export type CampaignOuterEdgeStyle = 'water' | 'slopes' | 'receding_city' | 'offstage_road';

export type CampaignCellSurface =
  | 'street'
  | 'courtyard'
  | 'dirt'
  | 'marsh'
  | 'shallow_water'
  | 'deep_water'
  | 'seep'
  | 'cliff';

export type CampaignBoundaryBarrierKind = 'cliff' | 'building' | 'deep_water' | 'seep' | 'fence';

export type CampaignCrossingKind = 'ramp' | 'span' | 'bridge' | 'ford' | 'path' | 'portal' | 'alley';

export interface CampaignTileRect {
  readonly minTx: number;
  readonly maxTx: number;
  readonly minTz: number;
  readonly maxTz: number;
}

export interface CampaignPlayBounds extends CampaignTileRect {
  readonly widthTiles: number;
  readonly heightTiles: number;
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
}

export interface CampaignOffstageDestinationSpec {
  readonly id: string;
  readonly name: string;
  readonly edge: CampaignCardinalEdge;
  readonly anchorCoord: SurveyGridCoord;
  readonly surface?: 'asphalt' | 'water' | 'dirt';
  readonly widthTiles?: number;
}

export interface CampaignOuterWorldSpec {
  readonly defaultStyle: CampaignOuterEdgeStyle;
  readonly north?: CampaignOuterEdgeStyle;
  readonly south?: CampaignOuterEdgeStyle;
  readonly east?: CampaignOuterEdgeStyle;
  readonly west?: CampaignOuterEdgeStyle;
  readonly waterElevation?: number;
  readonly slopeElevation?: number;
  readonly cityElevation?: number;
  readonly offstageDestinations?: readonly CampaignOffstageDestinationSpec[];
}

export interface CampaignCellBlockerSpec {
  readonly minU: number;
  readonly maxU: number;
  readonly minV: number;
  readonly maxV: number;
  readonly kind: CampaignBoundaryBarrierKind;
  readonly elevation?: number;
  readonly postCarve?: boolean;
}

export interface CampaignCellPropSpec {
  readonly type: string;
  readonly u: number;
  readonly v: number;
  readonly yaw?: number;
  readonly scale?: number;
  readonly colorStyle?: number;
}

export interface CampaignCellSpec {
  readonly coord: SurveyGridCoord;
  readonly name: string;
  readonly surface: CampaignCellSurface;
  readonly elevation: number;
  readonly buildable: boolean;
  readonly noBuildReason?: string;
  readonly infantryOnly?: boolean;
  readonly landmarkKind?: PlaceKind;
  readonly tags?: readonly string[];
  readonly blockers?: readonly CampaignCellBlockerSpec[];
  readonly props?: readonly CampaignCellPropSpec[];
}

export interface CampaignClosedBoundarySpec {
  readonly from: SurveyGridCoord;
  readonly to: SurveyGridCoord;
  readonly kind: CampaignBoundaryBarrierKind;
  readonly thicknessTiles?: number;
  readonly elevation?: number;
}

export interface CampaignCrossingSpec {
  readonly id: string;
  readonly name: string;
  readonly kind: CampaignCrossingKind;
  readonly from: SurveyGridCoord;
  readonly to: SurveyGridCoord;
  readonly widthTiles: number;
  readonly state?: 'intact' | 'severed';
  readonly allowedClasses?: readonly CampaignMovementClass[];
  readonly publicWalkway?: boolean;
  readonly surface?: 'asphalt' | 'concrete' | 'ramp' | 'ford' | 'dirt';
  readonly offsetRatio?: number;
}

export interface CampaignRoadSpec {
  readonly id: string;
  readonly name: string;
  readonly cls: 'highway' | 'arterial' | 'track';
  readonly cells: readonly SurveyGridCoord[];
  readonly widthTiles: number;
  readonly vehicleLane?: boolean;
  readonly convoyApronCells?: readonly SurveyGridCoord[];
  readonly minConvoyApronTiles?: number;
}

export interface CampaignNoBuildZoneSpec {
  readonly id: string;
  readonly reason: string;
  readonly coord: SurveyGridCoord;
  readonly rect?: {
    readonly minU: number;
    readonly maxU: number;
    readonly minV: number;
    readonly maxV: number;
  };
}

export interface CampaignStarterDepositSpec {
  readonly id: string;
  readonly kind: 'vitrix' | 'scrap' | 'seep';
  readonly coord: SurveyGridCoord;
  readonly offset?: { readonly du?: number; readonly dv?: number };
  readonly amount: number;
  readonly variant?: number;
  readonly targetTiles?: number;
  readonly isStarter?: boolean;
}

export interface CampaignFactionSpawnSpec {
  readonly id: string;
  readonly team: number;
  readonly faction: CampaignCommandId;
  readonly role: 'player' | 'ally' | 'rival' | 'neutral';
  readonly coord: SurveyGridCoord;
  readonly offset?: { readonly du?: number; readonly dv?: number };
  readonly facingYaw?: number;
  readonly movementClasses: readonly CampaignMovementClass[];
}

export interface CampaignAccessTargetSpec {
  readonly id: string;
  readonly name: string;
  readonly kind: 'pickup' | 'objective' | 'exit' | 'side_job';
  readonly coord: SurveyGridCoord;
  readonly offset?: { readonly du?: number; readonly dv?: number };
  readonly mandatory: boolean;
  readonly requiredMovementClasses: readonly CampaignMovementClass[];
  readonly fromSpawnId?: string;
}

export interface CampaignStarterBaseSpec {
  readonly spawnId: string;
  readonly anchorCoord: SurveyGridCoord;
  readonly basePreset: Exclude<CampaignBasePreset, 'none'>;
  readonly promisedStructures: readonly string[];
  readonly requireSecondPower?: boolean;
  readonly requireReachableDeposit?: boolean;
  readonly harvesterMovementClass?: CampaignMovementClass;
  readonly buildRadiusTiles?: number;
}

export interface CampaignMapSpec {
  readonly homeVisitId?: CampaignHomeVisitId;
  readonly id: string;
  readonly missionId?: CampaignMissionId;
  readonly title: string;
  readonly districtTitle: string;
  readonly location: string;
  readonly seed: number;
  readonly theme: string;
  readonly footprint: CampaignFootprint;
  readonly origin?: TilePoint;
  readonly colWeights?: readonly [number, number, number, number, number];
  readonly rowWeights?: readonly [number, number, number, number, number];
  readonly outerWorld: CampaignOuterWorldSpec;
  readonly cells: Readonly<Record<SurveyGridCoord, CampaignCellSpec>>;
  readonly closedBoundaries: readonly CampaignClosedBoundarySpec[];
  readonly crossings: readonly CampaignCrossingSpec[];
  readonly roads: readonly CampaignRoadSpec[];
  readonly noBuildZones?: readonly CampaignNoBuildZoneSpec[];
  readonly starterIncome: readonly CampaignStarterDepositSpec[];
  readonly factionSpawns: readonly CampaignFactionSpawnSpec[];
  readonly accessTargets: readonly CampaignAccessTargetSpec[];
  readonly starterBase?: CampaignStarterBaseSpec;
  readonly minWalkwayWidthTiles?: number;
  readonly forceNight?: boolean;
  readonly neonRain?: boolean;
}

export interface CampaignMapLoadOptions {
  readonly seed?: number | string;
  readonly strict?: boolean;
}

export interface ResolvedCampaignCell {
  readonly coord: SurveyGridCoord;
  readonly col: SurveyGridCol;
  readonly row: SurveyGridRow;
  readonly colIndex: number;
  readonly rowIndex: number;
  readonly name: string;
  readonly surface: CampaignCellSurface;
  readonly elevation: number;
  readonly buildable: boolean;
  readonly noBuildReason?: string;
  readonly infantryOnly: boolean;
  readonly rect: CampaignTileRect;
  readonly center: TilePoint;
  readonly worldCenter: { readonly x: number; readonly z: number };
  readonly placeId: number;
  readonly tags: readonly string[];
}

export interface ResolvedCampaignCrossing {
  readonly id: string;
  readonly name: string;
  readonly kind: CampaignCrossingKind;
  readonly from: SurveyGridCoord;
  readonly to: SurveyGridCoord;
  readonly widthTiles: number;
  readonly state: 'intact' | 'severed';
  readonly allowedClasses: readonly CampaignMovementClass[];
  readonly publicWalkway: boolean;
  readonly a: TilePoint;
  readonly b: TilePoint;
  readonly tiles: readonly TilePoint[];
  readonly linkId: number;
  readonly bridgeId?: string;
}

export interface ResolvedCampaignRoad {
  readonly id: string;
  readonly name: string;
  readonly cls: 'highway' | 'arterial' | 'track';
  readonly cells: readonly SurveyGridCoord[];
  readonly waypoints: readonly TilePoint[];
  readonly widthTiles: number;
  readonly vehicleLane: boolean;
  readonly convoyApronCells: readonly SurveyGridCoord[];
  readonly minConvoyApronTiles: number;
  readonly linkIds: readonly number[];
}

export interface ResolvedCampaignDeposit {
  readonly id: string;
  readonly kind: 'vitrix' | 'scrap' | 'seep';
  readonly coord: SurveyGridCoord;
  readonly tx: number;
  readonly tz: number;
  readonly amount: number;
  readonly isStarter: boolean;
  readonly placeId: number;
}

export interface ResolvedCampaignFactionSpawn {
  readonly id: string;
  readonly team: number;
  readonly faction: CampaignCommandId;
  readonly role: 'player' | 'ally' | 'rival' | 'neutral';
  readonly coord: SurveyGridCoord;
  readonly tx: number;
  readonly tz: number;
  readonly facingYaw: number;
  readonly movementClasses: readonly CampaignMovementClass[];
}

export interface ResolvedCampaignAccessTarget {
  readonly id: string;
  readonly name: string;
  readonly kind: 'pickup' | 'objective' | 'exit' | 'side_job';
  readonly coord: SurveyGridCoord;
  readonly tx: number;
  readonly tz: number;
  readonly mandatory: boolean;
  readonly requiredMovementClasses: readonly CampaignMovementClass[];
  readonly fromSpawnId?: string;
}

export interface ResolvedCampaignStarterBase {
  readonly spawnId: string;
  readonly anchorCoord: SurveyGridCoord;
  readonly anchorTx: number;
  readonly anchorTz: number;
  readonly basePreset: Exclude<CampaignBasePreset, 'none'>;
  readonly promisedStructures: readonly string[];
  readonly requireSecondPower: boolean;
  readonly requireReachableDeposit: boolean;
  readonly harvesterMovementClass: CampaignMovementClass;
  readonly buildRadiusTiles: number;
}

export interface CampaignMapRuntimeData {
  readonly specId: string;
  readonly missionId?: CampaignMissionId;
  readonly title: string;
  readonly districtTitle: string;
  readonly location: string;
  readonly playBounds: CampaignPlayBounds;
  readonly outerWorld: CampaignOuterWorldSpec;
  readonly playableMask: Uint8Array;
  readonly noBuildMask: Uint8Array;
  readonly infantryOnlyMask: Uint8Array;
  readonly cells: Readonly<Record<SurveyGridCoord, ResolvedCampaignCell>>;
  readonly namedLocations: readonly ResolvedCampaignCell[];
  readonly crossings: readonly ResolvedCampaignCrossing[];
  readonly roads: readonly ResolvedCampaignRoad[];
  readonly starterIncome: readonly ResolvedCampaignDeposit[];
  readonly factionSpawns: readonly ResolvedCampaignFactionSpawn[];
  readonly accessTargets: readonly ResolvedCampaignAccessTarget[];
  readonly starterBase?: ResolvedCampaignStarterBase;
  readonly minWalkwayWidthTiles: number;
  readonly spec: CampaignMapSpec;
}

export interface CampaignGameMap extends GameMapLike {
  readonly isCampaignMap: true;
  readonly campaign: CampaignMapRuntimeData;
}

export type CampaignMapValidationCode =
  | 'INVALID_PLAY_BOUNDS'
  | 'MISSING_SURVEY_CELLS'
  | 'OUTER_WORLD_DISCONTINUITY'
  | 'INACCESSIBLE_MANDATORY_PICKUP'
  | 'UNREACHABLE_MANDATORY_TARGET'
  | 'NARROW_WALKWAY'
  | 'INSUFFICIENT_CONVOY_APRON'
  | 'DISCONNECTED_CONVOY_LANE'
  | 'INVALID_BASE_PLACEMENT'
  | 'UNREACHABLE_STARTER_DEPOSIT';

export interface CampaignMapValidationIssue {
  readonly code: CampaignMapValidationCode;
  readonly targetId?: string;
  readonly coord?: SurveyGridCoord;
  readonly movementClass?: CampaignMovementClass;
  readonly message: string;
}

export interface CampaignTargetReachabilityReport {
  readonly targetId: string;
  readonly targetKind: CampaignAccessTargetSpec['kind'];
  readonly coord: SurveyGridCoord;
  readonly mandatory: boolean;
  readonly spawnId: string;
  readonly movementClass: CampaignMovementClass;
  readonly reachable: boolean;
}

export interface CampaignWalkwayReport {
  readonly crossingId: string;
  readonly from: SurveyGridCoord;
  readonly to: SurveyGridCoord;
  readonly declaredWidthTiles: number;
  readonly minObservedWidthTiles: number;
  readonly twoAbreastConnected: boolean;
}

export interface CampaignConvoyApronReport {
  readonly roadId: string;
  readonly coord: SurveyGridCoord;
  readonly requiredTiles: number;
  readonly largestClearSquareTiles: number;
  readonly valid: boolean;
}

export interface CampaignPlannedStructurePlacement {
  readonly type: string;
  readonly tx: number;
  readonly tz: number;
  readonly w: number;
  readonly h: number;
  readonly exitApron: readonly TilePoint[];
}

export interface CampaignBasePlacementReport {
  readonly checked: boolean;
  readonly viable: boolean;
  readonly requiredStructures: readonly string[];
  readonly placements: readonly CampaignPlannedStructurePlacement[];
  readonly missingStructures: readonly string[];
  readonly depositReachable: boolean;
}

export interface CampaignMapValidationResult {
  readonly valid: boolean;
  readonly mapId: string;
  readonly issues: readonly CampaignMapValidationIssue[];
  readonly reachability: readonly CampaignTargetReachabilityReport[];
  readonly walkways: readonly CampaignWalkwayReport[];
  readonly convoyAprons: readonly CampaignConvoyApronReport[];
  readonly basePlacement: CampaignBasePlacementReport;
}

export interface CampaignBuildingFootprintSpec {
  readonly w: number;
  readonly h: number;
  readonly hasExitApron: boolean;
}

/**
 * Pure footprint & south-exit-apron table mirroring `BUILDINGS` in `src/game/config.ts`
 * without importing `config.ts` (which depends on `factionLore` and map presets).
 */
export const CAMPAIGN_BUILDING_FOOTPRINTS: Readonly<Record<string, CampaignBuildingFootprintSpec>> = {
  yard: { w: 4, h: 4, hasExitApron: false },
  power: { w: 3, h: 2, hasExitApron: false },
  refinery: { w: 4, h: 3, hasExitApron: true },
  silo: { w: 2, h: 3, hasExitApron: false },
  extractor: { w: 3, h: 2, hasExitApron: true },
  alloysilo: { w: 3, h: 2, hasExitApron: false },
  droidbay: { w: 3, h: 4, hasExitApron: true },
  factory: { w: 5, h: 3, hasExitApron: true },
  radar: { w: 3, h: 2, hasExitApron: false },
  repairbay: { w: 4, h: 3, hasExitApron: false },
  helipad: { w: 4, h: 3, hasExitApron: true },
  tech: { w: 4, h: 3, hasExitApron: false },
  turret: { w: 2, h: 2, hasExitApron: false },
  sam: { w: 2, h: 2, hasExitApron: false },
  relay_pylon: { w: 1, h: 1, hasExitApron: false },
  geotap: { w: 3, h: 3, hasExitApron: false },
  aegis_dome: { w: 3, h: 3, hasExitApron: false },
};
