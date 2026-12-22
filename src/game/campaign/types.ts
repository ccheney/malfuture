/**
 * Shared immutable contracts for MALFUTURE · The Last District campaign catalog,
 * scenario boundaries, survey grids, progression plans, knowledge gating, and profiles.
 *
 * Pure deterministic data & contract layer: zero DOM, storage, fs, net, engine, or i18n imports.
 */

import type { FactionId } from '../types.js';

export const CAMPAIGN_CATALOG_SCHEMA_VERSION = 1 as const;
export const CAMPAIGN_SCENARIO_SCHEMA_VERSION = 1 as const;
export const CAMPAIGN_EVENT_SCHEMA_VERSION = 1 as const;
export const CAMPAIGN_PROFILE_SCHEMA_VERSION = 1 as const;
export const CAMPAIGN_WORLD_TILE_SIZE = 192 as const;

export type CampaignCommandId = FactionId;
export const CAMPAIGN_COMMAND_ORDER = [
  'ironbloom',
  'glassbone',
  'chitin',
  'aurelia',
  'rustborn',
] as const satisfies readonly CampaignCommandId[];

export type CampaignMissionIndex = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
export type CampaignMissionNumber = '01' | '02' | '03' | '04' | '05' | '06' | '07' | '08' | '09';
export type CampaignMissionId = `${CampaignCommandId}-${CampaignMissionNumber}`;
export type CampaignHomeId = `${CampaignCommandId}-home`;
export type CampaignHomeVisitIndex = 1 | 2 | 3;
export type CampaignHomeVisitUnlockMission = 1 | 4 | 7;
export type CampaignHomeVisitId = `${CampaignCommandId}-visit-${CampaignHomeVisitIndex}`;
export const CAMPAIGN_HOME_VISIT_UNLOCK_MISSIONS = [
  1, 4, 7,
] as const satisfies readonly CampaignHomeVisitUnlockMission[];

export type CampaignEndingId = 'the-fracture-last-lift';
export const CAMPAIGN_ENDING_ID: CampaignEndingId = 'the-fracture-last-lift';

export type CampaignBroadcastId =
  | 'opening-film'
  | 'broadcast-1-missing-note'
  | 'broadcast-2-after-four'
  | 'broadcast-3-public-hearing';
export const CAMPAIGN_BROADCAST_ORDER = [
  'opening-film',
  'broadcast-1-missing-note',
  'broadcast-2-after-four',
  'broadcast-3-public-hearing',
] as const satisfies readonly CampaignBroadcastId[];

export type CampaignDay = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12;
export type CampaignAct = 1 | 2 | 3;

export type SurveyGridCol = 'A' | 'B' | 'C' | 'D' | 'E';
export type SurveyGridRow = '1' | '2' | '3' | '4' | '5';
export type SurveyGridCoord = `${SurveyGridCol}${SurveyGridRow}`;

export const SURVEY_GRID_COLS = ['A', 'B', 'C', 'D', 'E'] as const satisfies readonly SurveyGridCol[];
export const SURVEY_GRID_ROWS = ['1', '2', '3', '4', '5'] as const satisfies readonly SurveyGridRow[];
export const SURVEY_GRID_COORDS: readonly SurveyGridCoord[] = SURVEY_GRID_ROWS.flatMap((row) =>
  SURVEY_GRID_COLS.map((col): SurveyGridCoord => `${col}${row}`)
);

export type SurveyGrid = Readonly<Record<SurveyGridCoord, string>>;
export type SurveyGridRows = readonly [
  readonly [string, string, string, string, string],
  readonly [string, string, string, string, string],
  readonly [string, string, string, string, string],
  readonly [string, string, string, string, string],
  readonly [string, string, string, string, string],
];

export interface CampaignFootprint {
  readonly widthTiles: number;
  readonly heightTiles: number;
}

export interface CampaignMapBoundary {
  readonly location: string;
  readonly districtTitle: string;
  readonly footprint: CampaignFootprint;
  readonly grid: SurveyGrid;
  readonly skirmishEchoMapId?: string;
  readonly allowGeneratedSkirmishOverlay: false;
  readonly minWalkwayWidthUnits: 2;
  readonly airliftSpec?: {
    readonly maxUnits: 4;
    readonly maxReachTiles: 24;
    readonly cooldownSec: 25;
  };
}

export type CampaignDifficultyId = 'gentle' | 'standard' | 'hard';
export const CAMPAIGN_DIFFICULTY_ORDER = [
  'gentle',
  'standard',
  'hard',
] as const satisfies readonly CampaignDifficultyId[];

export interface CampaignDifficultyAdjustment {
  readonly gentle: string;
  readonly standard: string;
  readonly hard: string;
  readonly retainsAllTestimonyAndChoices: true;
}

export type CampaignBasePreset = 'none' | 'yard' | 'working_yard' | 'works' | 'district' | 'citadel' | 'citadel_t4';

export interface CampaignStartingEconomy {
  readonly basePreset: CampaignBasePreset;
  readonly credits: number;
  readonly alloy: number;
  readonly depotOverflowDelivery: true;
  readonly notes?: string;
}

export type CampaignObjectivePriority = 'primary' | 'optional' | 'hidden';
export type CampaignObjectiveKind =
  | 'reach'
  | 'escort'
  | 'capture'
  | 'defend'
  | 'build'
  | 'research'
  | 'harvest'
  | 'deliver'
  | 'clear'
  | 'relay_handoff'
  | 'choice';

export interface CampaignObjectiveSpec {
  readonly id: string;
  readonly title: string;
  readonly priority: CampaignObjectivePriority;
  readonly kind: CampaignObjectiveKind;
  readonly targetCoords?: readonly SurveyGridCoord[];
  readonly prerequisites?: readonly string[];
  readonly irreversible?: boolean;
  readonly timed?: boolean;
  readonly startsClockOnDeliberateAction?: boolean;
  readonly requiresFriendlyWitness?: boolean;
  readonly failureCondition?: string;
}

export type CampaignSideJobRewardPolicy = 'once_per_campaign';

export interface CampaignSideJobSpec {
  readonly id: string;
  readonly title: string;
  readonly acceptCoord: SurveyGridCoord;
  readonly returnCoord?: SurveyGridCoord;
  readonly physicalRule: string;
  readonly canAbandonAnytime: true;
  readonly waitsForDeliberateAction: true;
  readonly rewardId: string;
  readonly rewardSummary: string;
  readonly rewardPolicy: CampaignSideJobRewardPolicy;
  readonly optional: true;
}

export type CampaignCheckpointPreservedField =
  | 'road_state'
  | 'civilians'
  | 'attached_parcels'
  | 'public_knowledge'
  | 'remaining_windows'
  | 'line_versions'
  | 'paid_favors';

export const DEFAULT_CHECKPOINT_PRESERVED_FIELDS = [
  'road_state',
  'civilians',
  'attached_parcels',
  'public_knowledge',
  'remaining_windows',
  'line_versions',
  'paid_favors',
] as const satisfies readonly CampaignCheckpointPreservedField[];

export interface CampaignCheckpointSpec {
  readonly id: string;
  readonly label: string;
  readonly beforeIrreversibleEventId: string;
  readonly triggerObjectiveId?: string;
  readonly preservedFields: readonly CampaignCheckpointPreservedField[];
  readonly preventDuplicateFavorPayout: true;
}

export interface CampaignRetryContract {
  readonly supportsCleanRestart: true;
  readonly checkpoints: readonly CampaignCheckpointSpec[];
  readonly defeatConditions: readonly string[];
  readonly recoveryNotes: string;
}

export interface CampaignChapterPlans {
  readonly maxYardTier: 0 | 1 | 2 | 3 | 4;
  readonly buildings: readonly string[];
  readonly units: readonly string[];
  readonly research: readonly string[];
  readonly doctrines: readonly string[];
  readonly directives: readonly string[];
  readonly powers: readonly string[];
  readonly fieldOnlyCoreObjective?: boolean;
  readonly specialRules?: readonly string[];
}

export interface CampaignProgressionPolicy {
  readonly hideFuturePlans: true;
  readonly keepEarnedPlansVisibleOnPrereqLoss: true;
  readonly replayRestoresChapterCaps: true;
  readonly neverNarrowsSkirmishRoster: true;
  readonly fieldResearchPaidPerBattle: true;
  readonly doctrineLastsSingleBattle: true;
  readonly factionRestrictions: Readonly<Record<string, readonly CampaignCommandId[]>>;
}

export interface CampaignKnowledgeBoundary {
  readonly alliedSightOnlyAtStart: true;
  readonly namedDiscoveryRequiresFriendlyWitness: true;
  readonly stealthAppliesToDiscovery: true;
  readonly rememberedStructuresNeverLiveUpdate: true;
  readonly publicBroadcastsNeverTrackHiddenSquads: true;
  readonly phoneReportsReflectCallerExperience: true;
  readonly noMaterializedSurprisesOnScoutedRoad: true;
  readonly silentPlaythroughEvidenceParity: true;
  readonly briefingPreservesSkippedFilmFacts: true;
}

export interface CampaignNarrativeCues {
  readonly cast: readonly string[];
  readonly broadcastBefore?: CampaignBroadcastId;
  readonly broadcastAfter?: CampaignBroadcastId;
  readonly openingCue: string;
  readonly closingCue: string;
  readonly archiveItems?: readonly string[];
}

export interface CampaignAssetBoundary {
  readonly onHandAssets: readonly string[];
  readonly onHandAudio: readonly string[];
  readonly commissionItems: readonly string[];
}

export type CampaignCrossLinkRelation = 'concurrent' | 'opposite_bank' | 'handoff_prev' | 'handoff_next';

export interface CampaignCrossLink {
  readonly targetMissionId: CampaignMissionId;
  readonly sharedIncident: string;
  readonly relationship: CampaignCrossLinkRelation;
  readonly runtimeDependency: false;
}

export interface CampaignMissionDef {
  readonly id: CampaignMissionId;
  readonly commandId: CampaignCommandId;
  readonly index: CampaignMissionIndex;
  readonly act: CampaignAct;
  readonly title: string;
  readonly day: CampaignDay;
  readonly durationMinutes: readonly [number, number];
  readonly sourceSheet: string;
  readonly prerequisites: readonly CampaignMissionId[];
  readonly unlocksHomeVisitId?: CampaignHomeVisitId;
  readonly unlocksEndingId?: CampaignEndingId;
  readonly map: CampaignMapBoundary;
  readonly economy: CampaignStartingEconomy;
  readonly chapterPlans: CampaignChapterPlans;
  readonly objectives: readonly CampaignObjectiveSpec[];
  readonly sideJob?: CampaignSideJobSpec;
  readonly retry: CampaignRetryContract;
  readonly difficulty: CampaignDifficultyAdjustment;
  readonly narrative: CampaignNarrativeCues;
  readonly assets: CampaignAssetBoundary;
  readonly crossLinks: readonly CampaignCrossLink[];
}

export interface CampaignHomeVisitDef {
  readonly id: CampaignHomeVisitId;
  readonly commandId: CampaignCommandId;
  readonly homeId: CampaignHomeId;
  readonly visitIndex: CampaignHomeVisitIndex;
  readonly title: string;
  readonly unlockedAfterMissionId: CampaignMissionId;
  readonly sourceSheet: string;
  readonly durationMinutes: readonly [number, number];
  readonly optional: true;
  readonly archivedIfDeclined: true;
  readonly replayNeverAltersCompletedMission: true;
  readonly physicalRule: string;
  readonly nextMissionEffect: string;
}

export interface CampaignHomeDef {
  readonly id: CampaignHomeId;
  readonly commandId: CampaignCommandId;
  readonly title: string;
  readonly sourceSheet: string;
  readonly footprint: CampaignFootprint;
  readonly fixedLandmarks: readonly string[];
  readonly noMatchmakingOrUpkeep: true;
  readonly visits: readonly [CampaignHomeVisitDef, CampaignHomeVisitDef, CampaignHomeVisitDef];
  readonly assets: CampaignAssetBoundary;
}

export interface CampaignBroadcastDef {
  readonly id: CampaignBroadcastId;
  readonly title: string;
  readonly sourceSheet: string;
  readonly timing: 'campaign_intro' | 'before_mission_1' | 'between_4_and_5' | 'mission_7_vote';
  readonly afterMissionIndex?: CampaignMissionIndex;
  readonly beforeMissionIndex?: CampaignMissionIndex;
  readonly skippableWithBriefingFallback: true;
  readonly summary: string;
}

export interface CampaignRelayHandoffLeg {
  readonly order: 1 | 2 | 3 | 4 | 5 | 6;
  readonly localTime: string;
  readonly commandId: CampaignCommandId | 'joint';
  readonly missionId?: CampaignMissionId;
  readonly carrierUnitType: string;
  readonly carrierDisplayName: string;
  readonly routeDescription: string;
  readonly campaignDetail: string;
}

export interface CampaignPassengerChoiceOption {
  readonly id: string;
  readonly label: string;
  readonly outcomeSummary: string;
}

export interface CampaignRoadLiftChoice {
  readonly commandId: CampaignCommandId;
  readonly roadName: string;
  readonly gridCoord: SurveyGridCoord;
  readonly options: readonly [CampaignPassengerChoiceOption, CampaignPassengerChoiceOption];
  readonly epilogueHook: string;
}

export interface CampaignEndingDef {
  readonly id: CampaignEndingId;
  readonly title: string;
  readonly sourceSheets: readonly string[];
  readonly durationMinutes: readonly [number, number];
  readonly map: CampaignMapBoundary;
  readonly relayLegs: readonly CampaignRelayHandoffLeg[];
  readonly roadChoices: Readonly<Record<CampaignCommandId, CampaignRoadLiftChoice>>;
  readonly rules: {
    readonly singlePhysicalCore: true;
    readonly explicitDockingOrderRequired: true;
    readonly untimedFinalLiftChoice: true;
    readonly noScoreOnFinalChoice: true;
    readonly noRetryAfterDocking: true;
    readonly neverAssumesOtherCommandComplete: true;
    readonly reducedMotionStaticFraming: true;
    readonly disallowedCarrierTypes: readonly string[];
  };
  readonly assets: CampaignAssetBoundary;
}

export interface CampaignCommandDef {
  readonly id: CampaignCommandId;
  readonly name: string;
  readonly bookTitle: string;
  readonly roleTitle: string;
  readonly promise: string;
  readonly sourceBook: string;
  readonly recommendedFirst?: boolean;
  readonly actTitles: readonly [string, string, string];
  readonly home: CampaignHomeDef;
  readonly missions: readonly CampaignMissionDef[];
  readonly epilogueSourceAnchor: string;
}

export interface CampaignCheckpointStateFields {
  readonly roadState: Readonly<Record<string, string>>;
  readonly civilianStates: Readonly<Record<string, string>>;
  readonly attachedParcels: Readonly<Record<string, string | null>>;
  readonly publicKnowledgeIds: readonly string[];
  readonly remainingWindowsSec: Readonly<Record<string, number>>;
  readonly dialogueLineVersions: Readonly<Record<string, string>>;
}

export interface CampaignCheckpointSnapshot extends CampaignCheckpointStateFields {
  readonly schemaVersion: typeof CAMPAIGN_SCENARIO_SCHEMA_VERSION;
  readonly checkpointId: string;
  readonly scenarioId: string;
  readonly savedAtTick: number;
  readonly savedAtSimSec: number;
  readonly paidFavorIds: readonly string[];
}

export type CampaignHomeVisitRecordState = 'locked' | 'available' | 'completed' | 'declined';

export interface CampaignProfileRecordContract {
  readonly schemaVersion: typeof CAMPAIGN_PROFILE_SCHEMA_VERSION;
  readonly commandId: CampaignCommandId;
  readonly difficulty: CampaignDifficultyId;
  readonly unlockedMissionIds: readonly CampaignMissionId[];
  readonly completedMissionIds: readonly CampaignMissionId[];
  readonly homeVisitStates: Readonly<Record<CampaignHomeVisitId, CampaignHomeVisitRecordState>>;
  readonly earnedPlans: CampaignChapterPlans;
  readonly localStoryFlags: Readonly<Record<string, boolean | string | number>>;
  readonly paidSideJobRewardIds: readonly string[];
  readonly chosenLiftOptionId: string | null;
  readonly activeCheckpoint?: CampaignCheckpointSnapshot;
  readonly isolatedFromOtherCommands: true;
}

export interface CampaignScenarioContract {
  readonly schemaVersion: typeof CAMPAIGN_SCENARIO_SCHEMA_VERSION;
  readonly id: string;
  readonly title: string;
  readonly commandId: CampaignCommandId;
  readonly sourceSheet: string;
  readonly map: CampaignMapBoundary;
  readonly economy: CampaignStartingEconomy;
  readonly objectives: readonly CampaignObjectiveSpec[];
  readonly sideJobs: readonly CampaignSideJobSpec[];
  readonly retry: CampaignRetryContract;
  readonly difficulty: CampaignDifficultyAdjustment;
  readonly knowledge: CampaignKnowledgeBoundary;
}

export interface CampaignCatalog {
  readonly schemaVersion: typeof CAMPAIGN_CATALOG_SCHEMA_VERSION;
  readonly id: 'the-last-district';
  readonly title: 'MALFUTURE · The Last District';
  readonly sourceDocs: readonly string[];
  readonly commandOrder: readonly CampaignCommandId[];
  readonly commands: Readonly<Record<CampaignCommandId, CampaignCommandDef>>;
  readonly broadcasts: readonly CampaignBroadcastDef[];
  readonly ending: CampaignEndingDef;
  readonly knowledgeBoundary: CampaignKnowledgeBoundary;
  readonly progressionPolicy: CampaignProgressionPolicy;
}

export const DEFAULT_KNOWLEDGE_BOUNDARY: CampaignKnowledgeBoundary = {
  alliedSightOnlyAtStart: true,
  namedDiscoveryRequiresFriendlyWitness: true,
  stealthAppliesToDiscovery: true,
  rememberedStructuresNeverLiveUpdate: true,
  publicBroadcastsNeverTrackHiddenSquads: true,
  phoneReportsReflectCallerExperience: true,
  noMaterializedSurprisesOnScoutedRoad: true,
  silentPlaythroughEvidenceParity: true,
  briefingPreservesSkippedFilmFacts: true,
};

export const CAMPAIGN_FACTION_RESTRICTIONS: Readonly<Record<string, readonly CampaignCommandId[]>> = {
  sleeper: ['chitin', 'glassbone'],
  aegis_dome: ['aurelia', 'glassbone'],
  towrig: ['ironbloom', 'rustborn'],
  skimmer: ['aurelia', 'glassbone'],
  upg_wall_t3: ['ironbloom'],
};

export const DEFAULT_PROGRESSION_POLICY: CampaignProgressionPolicy = {
  hideFuturePlans: true,
  keepEarnedPlansVisibleOnPrereqLoss: true,
  replayRestoresChapterCaps: true,
  neverNarrowsSkirmishRoster: true,
  fieldResearchPaidPerBattle: true,
  doctrineLastsSingleBattle: true,
  factionRestrictions: CAMPAIGN_FACTION_RESTRICTIONS,
};

export const STANDARD_AIRLIFT_SPEC = {
  maxUnits: 4,
  maxReachTiles: 24,
  cooldownSec: 25,
} as const;

const FACTION_DOCTRINE_MAP: Readonly<Record<CampaignCommandId, readonly [string, string]>> = {
  ironbloom: ['ironbloom_bastion', 'ironbloom_armored_spearhead'],
  glassbone: ['glassbone_phantom_raiders', 'glassbone_prism_grid'],
  chitin: ['chitin_symbiosis', 'chitin_brood_swarm'],
  aurelia: ['aurelia_orbital_aegis', 'aurelia_precision_strike'],
  rustborn: ['rustborn_scrap_fortress', 'rustborn_diesel_convoy'],
};

const ALL_SKIRMISH_BUILDINGS = [
  'yard',
  'power',
  'refinery',
  'silo',
  'extractor',
  'alloysilo',
  'repairbay',
  'droidbay',
  'factory',
  'helipad',
  'wall',
  'wallgate',
  'wallturret',
  'turret',
  'sam',
  'hive',
  'emptower',
  'artillery',
  'obelisk',
  'radar',
  'launchpad',
  'tech',
  'superweapon',
  'geotap',
  'sleeper',
  'relay_pylon',
  'aegis_dome',
  'wonder',
] as const;

const ALL_SKIRMISH_UNITS = [
  'droid',
  'rocket',
  'engineer',
  'purge',
  'harvester',
  'salvager',
  'mcv',
  'scout',
  'flamer',
  'tank',
  'siege',
  'railgun',
  'swarmer',
  'empwalker',
  'gunship',
  'interceptor',
  'dropship',
  'logistics',
  'towrig',
  'skimmer',
  'leviathan',
] as const;

const ALL_SKIRMISH_RESEARCH = [
  'upg_rad_shield',
  'upg_harv_boost',
  'upg_crystal_cracking',
  'upg_scrap_smelting',
  'upg_logistics_net',
  'upg_armor_hp',
  'upg_voltaic_ammo',
  'upg_sensors',
  'upg_power_grid',
  'upg_sat_optics',
  'upg_ai_telemetry',
  'upg_swarm_ai',
  'upg_wall_t2',
  'upg_wall_t3',
  'upg_edict_overdrive',
  'upg_edict_silent_grid',
  'upg_edict_scorched',
] as const;

interface ChapterPlanGrant {
  readonly buildings?: readonly string[];
  readonly units?: readonly string[];
  readonly research?: readonly string[];
  readonly powers?: readonly string[];
  readonly directives?: readonly string[];
  readonly specialRules?: readonly string[];
}

const COMMON_CHAPTER_GRANTS: Readonly<Record<CampaignMissionIndex, ChapterPlanGrant>> = {
  1: {},
  2: { buildings: ['yard', 'power', 'refinery', 'droidbay'], units: ['harvester', 'droid'] },
  3: { buildings: ['extractor', 'factory', 'wall', 'wallgate'], units: ['salvager', 'scout', 'tank'] },
  4: {
    buildings: ['radar', 'turret', 'silo', 'alloysilo'],
    units: ['engineer', 'rocket'],
    research: ['upg_sensors'],
    powers: ['recon_sweep'],
  },
  5: { buildings: ['tech', 'repairbay'], research: ['upg_armor_hp'] },
  6: {
    buildings: ['relay_pylon', 'geotap'],
    units: ['mcv'],
    research: ['upg_harv_boost', 'upg_wall_t2'],
  },
  7: {
    buildings: ['sam', 'helipad'],
    units: ['gunship', 'interceptor', 'dropship'],
    research: ['upg_power_grid', 'upg_edict_overdrive', 'upg_edict_silent_grid'],
    directives: ['martial_overdrive', 'silent_grid'],
  },
  8: {
    buildings: ALL_SKIRMISH_BUILDINGS,
    units: ALL_SKIRMISH_UNITS,
    research: ALL_SKIRMISH_RESEARCH,
    powers: ['recon_sweep', 'emp_shockwave', 'catalyst_strike'],
    directives: ['martial_overdrive', 'silent_grid', 'scorched_earth'],
  },
  9: {},
};

const FACTION_EARLY_GRANTS: Readonly<
  Record<CampaignCommandId, Readonly<Partial<Record<CampaignMissionIndex, ChapterPlanGrant>>>>
> = {
  ironbloom: {
    3: { buildings: ['turret'], research: ['upg_wall_t2'] },
    6: { units: ['siege', 'towrig'] },
    7: { buildings: ['wallturret', 'artillery'], research: ['upg_wall_t3'] },
  },
  glassbone: {
    3: { research: ['upg_crystal_cracking'] },
    5: { buildings: ['obelisk', 'aegis_dome'] },
    6: { buildings: ['sleeper'], units: ['skimmer'] },
    7: { buildings: ['emptower'], units: ['empwalker'], powers: ['emp_shockwave'] },
  },
  chitin: {
    3: { research: ['upg_rad_shield'] },
    5: { units: ['purge'], specialRules: ['chitin_mantis_to_purge_morph'] },
    6: { buildings: ['sleeper'] },
    8: { specialRules: ['chitin_crusher_morphs_unlocked'] },
  },
  aurelia: {
    3: { research: ['upg_crystal_cracking'] },
    4: { units: ['skimmer'] },
    5: { buildings: ['aegis_dome'] },
    6: { buildings: ['geotap', 'launchpad'], research: ['upg_sat_optics'] },
    7: { buildings: ['wonder'] },
  },
  rustborn: {
    3: { units: ['towrig'], research: ['upg_scrap_smelting'] },
    5: { units: ['mcv'], specialRules: ['rustborn_packable_barracks_garage_yard'] },
    6: { units: ['siege'] },
    7: { buildings: ['artillery'], research: ['upg_edict_overdrive'] },
  },
};

const YARD_TIER_BY_MISSION: Readonly<Record<CampaignMissionIndex, 0 | 1 | 2 | 3 | 4>> = {
  1: 0,
  2: 1,
  3: 2,
  4: 2,
  5: 3,
  6: 3,
  7: 3,
  8: 4,
  9: 4,
};

function isAllowedForCommand(itemId: string, commandId: CampaignCommandId): boolean {
  const allowed = CAMPAIGN_FACTION_RESTRICTIONS[itemId];
  return !allowed || allowed.includes(commandId);
}

function addFiltered(target: Set<string>, items: readonly string[] | undefined, commandId: CampaignCommandId): void {
  if (!items) return;
  for (const id of items) {
    if (isAllowedForCommand(id, commandId)) target.add(id);
  }
}

export function buildChapterPlansForMission(
  commandId: CampaignCommandId,
  missionIndex: CampaignMissionIndex
): CampaignChapterPlans {
  const buildings = new Set<string>();
  const units = new Set<string>();
  const research = new Set<string>();
  const powers = new Set<string>();
  const directives = new Set<string>();
  const specialRules = new Set<string>();

  for (let m = 1; m <= missionIndex; m++) {
    const idx = m as CampaignMissionIndex;
    for (const grant of [COMMON_CHAPTER_GRANTS[idx], FACTION_EARLY_GRANTS[commandId][idx]]) {
      if (!grant) continue;
      addFiltered(buildings, grant.buildings, commandId);
      addFiltered(units, grant.units, commandId);
      addFiltered(research, grant.research, commandId);
      addFiltered(powers, grant.powers, commandId);
      addFiltered(directives, grant.directives, commandId);
      if (grant.specialRules) {
        for (const r of grant.specialRules) specialRules.add(r);
      }
    }
  }

  return {
    maxYardTier: YARD_TIER_BY_MISSION[missionIndex],
    buildings: [...buildings],
    units: [...units],
    research: [...research],
    doctrines: missionIndex >= 5 ? [...FACTION_DOCTRINE_MAP[commandId]] : [],
    directives: [...directives],
    powers: [...powers],
    ...(missionIndex === 9 ? { fieldOnlyCoreObjective: true } : {}),
    ...(specialRules.size > 0 ? { specialRules: [...specialRules] } : {}),
  };
}

export function formatMissionNumber(index: CampaignMissionIndex): CampaignMissionNumber {
  return `0${index}` as CampaignMissionNumber;
}

export function makeMissionId(commandId: CampaignCommandId, index: CampaignMissionIndex): CampaignMissionId {
  return `${commandId}-${formatMissionNumber(index)}`;
}

export function createSurveyGrid(rows: SurveyGridRows): SurveyGrid {
  const out: Record<string, string> = {};
  for (let r = 0; r < SURVEY_GRID_ROWS.length; r++) {
    for (let c = 0; c < SURVEY_GRID_COLS.length; c++) {
      out[`${SURVEY_GRID_COLS[c]}${SURVEY_GRID_ROWS[r]}`] = rows[r][c];
    }
  }
  return out as SurveyGrid;
}

export type CompactObjectiveTuple = readonly [
  id: string,
  title: string,
  priority: CampaignObjectivePriority,
  kind: CampaignObjectiveKind,
  targetCoords?: readonly SurveyGridCoord[],
  prerequisites?: readonly string[],
  irreversible?: boolean,
];

export type CompactSideJobTuple = readonly [
  id: string,
  title: string,
  acceptCoord: SurveyGridCoord,
  returnCoord: SurveyGridCoord | undefined,
  physicalRule: string,
  rewardId: string,
  rewardSummary: string,
];

export type CompactCrossLinkTuple = readonly [
  targetMissionId: CampaignMissionId,
  sharedIncident: string,
  relationship: CampaignCrossLinkRelation,
];

export type CompactHomeVisitInput = readonly [
  visitIndex: CampaignHomeVisitIndex,
  title: string,
  durationMinutes: readonly [number, number],
  physicalRule: string,
  nextMissionEffect: string,
];

export interface CompactMissionInput {
  readonly act: CampaignAct;
  readonly title: string;
  readonly day: CampaignDay;
  readonly durationMinutes: readonly [number, number];
  readonly location: string;
  readonly districtTitle: string;
  readonly footprint: readonly [number, number];
  readonly gridRows: SurveyGridRows;
  readonly skirmishEchoMapId?: string;
  readonly usesAirlift?: boolean;
  readonly base: readonly [CampaignBasePreset, number, number, string?];
  readonly objectives: readonly CompactObjectiveTuple[];
  readonly sideJob?: CompactSideJobTuple;
  readonly checkpoint: readonly [
    id: string,
    label: string,
    beforeIrreversibleEventId: string,
    triggerObjectiveId?: string,
  ];
  readonly defeat: readonly string[];
  readonly recoveryNotes: string;
  readonly difficulty: readonly [gentle: string, standard: string, hard: string];
  readonly cast: readonly string[];
  readonly broadcastBefore?: CampaignBroadcastId;
  readonly broadcastAfter?: CampaignBroadcastId;
  readonly openingCue: string;
  readonly closingCue: string;
  readonly archiveItems?: readonly string[];
  readonly onHand: readonly string[];
  readonly audio: readonly string[];
  readonly commission: readonly string[];
  readonly crossLinks?: readonly CompactCrossLinkTuple[];
}

const VISIT_UNLOCK_BY_MISSION: Readonly<Partial<Record<CampaignMissionIndex, CampaignHomeVisitIndex>>> = {
  1: 1,
  4: 2,
  7: 3,
};

export function createCommandMission(
  commandId: CampaignCommandId,
  index: CampaignMissionIndex,
  spec: CompactMissionInput
): CampaignMissionDef {
  const num = formatMissionNumber(index);
  const id = `${commandId}-${num}` as CampaignMissionId;
  const prerequisites: readonly CampaignMissionId[] =
    index === 1 ? [] : [makeMissionId(commandId, (index - 1) as CampaignMissionIndex)];
  const visitIdx = VISIT_UNLOCK_BY_MISSION[index];
  const [basePreset, credits, alloy, economyNotes] = spec.base;
  const [cpId, cpLabel, beforeEvent, triggerObj] = spec.checkpoint;
  const [gentle, standard, hard] = spec.difficulty;

  return {
    id,
    commandId,
    index,
    act: spec.act,
    title: spec.title,
    day: spec.day,
    durationMinutes: spec.durationMinutes,
    sourceSheet: `docs/campaign/operations/${commandId}/${num}.md`,
    prerequisites,
    ...(visitIdx ? { unlocksHomeVisitId: `${commandId}-visit-${visitIdx}` as CampaignHomeVisitId } : {}),
    ...(index === 9 ? { unlocksEndingId: CAMPAIGN_ENDING_ID } : {}),
    map: {
      location: spec.location,
      districtTitle: spec.districtTitle,
      footprint: { widthTiles: spec.footprint[0], heightTiles: spec.footprint[1] },
      grid: createSurveyGrid(spec.gridRows),
      ...(spec.skirmishEchoMapId ? { skirmishEchoMapId: spec.skirmishEchoMapId } : {}),
      allowGeneratedSkirmishOverlay: false,
      minWalkwayWidthUnits: 2,
      ...(spec.usesAirlift ? { airliftSpec: STANDARD_AIRLIFT_SPEC } : {}),
    },
    economy: {
      basePreset,
      credits,
      alloy,
      depotOverflowDelivery: true,
      ...(economyNotes ? { notes: economyNotes } : {}),
    },
    chapterPlans: buildChapterPlansForMission(commandId, index),
    objectives: spec.objectives.map(([oid, title, priority, kind, targetCoords, prereqs, irreversible]) => ({
      id: `${id}:${oid}`,
      title,
      priority,
      kind,
      ...(targetCoords ? { targetCoords } : {}),
      ...(prereqs ? { prerequisites: prereqs.map((p) => `${id}:${p}`) } : {}),
      ...(irreversible ? { irreversible: true } : {}),
      requiresFriendlyWitness: true,
    })),
    ...(spec.sideJob
      ? {
          sideJob: {
            id: `${id}:side:${spec.sideJob[0]}`,
            title: spec.sideJob[1],
            acceptCoord: spec.sideJob[2],
            ...(spec.sideJob[3] ? { returnCoord: spec.sideJob[3] } : {}),
            physicalRule: spec.sideJob[4],
            canAbandonAnytime: true,
            waitsForDeliberateAction: true,
            rewardId: `${id}:reward:${spec.sideJob[5]}`,
            rewardSummary: spec.sideJob[6],
            rewardPolicy: 'once_per_campaign',
            optional: true,
          },
        }
      : {}),
    retry: {
      supportsCleanRestart: true,
      checkpoints: [
        {
          id: `${id}:cp:${cpId}`,
          label: cpLabel,
          beforeIrreversibleEventId: `${id}:evt:${beforeEvent}`,
          ...(triggerObj ? { triggerObjectiveId: `${id}:${triggerObj}` } : {}),
          preservedFields: DEFAULT_CHECKPOINT_PRESERVED_FIELDS,
          preventDuplicateFavorPayout: true,
        },
      ],
      defeatConditions: spec.defeat,
      recoveryNotes: spec.recoveryNotes,
    },
    difficulty: {
      gentle,
      standard,
      hard,
      retainsAllTestimonyAndChoices: true,
    },
    narrative: {
      cast: spec.cast,
      ...(spec.broadcastBefore ? { broadcastBefore: spec.broadcastBefore } : {}),
      ...(spec.broadcastAfter ? { broadcastAfter: spec.broadcastAfter } : {}),
      openingCue: spec.openingCue,
      closingCue: spec.closingCue,
      ...(spec.archiveItems ? { archiveItems: spec.archiveItems } : {}),
    },
    assets: {
      onHandAssets: spec.onHand,
      onHandAudio: spec.audio,
      commissionItems: spec.commission,
    },
    crossLinks: (spec.crossLinks ?? []).map(([targetMissionId, sharedIncident, relationship]) => ({
      targetMissionId,
      sharedIncident,
      relationship,
      runtimeDependency: false,
    })),
  };
}

export function createCommandHome(
  commandId: CampaignCommandId,
  spec: {
    readonly title: string;
    readonly footprint: readonly [number, number];
    readonly fixedLandmarks: readonly string[];
    readonly visits: readonly [CompactHomeVisitInput, CompactHomeVisitInput, CompactHomeVisitInput];
    readonly onHand: readonly string[];
    readonly audio: readonly string[];
    readonly commission: readonly string[];
  }
): CampaignHomeDef {
  const homeId: CampaignHomeId = `${commandId}-home`;
  const sourceSheet = `docs/campaign/operations/${commandId}/home.md`;
  const unlockMissionIndices = CAMPAIGN_HOME_VISIT_UNLOCK_MISSIONS;

  const visits = spec.visits.map(([visitIndex, title, durationMinutes, physicalRule, nextMissionEffect], i) => ({
    id: `${commandId}-visit-${visitIndex}` as CampaignHomeVisitId,
    commandId,
    homeId,
    visitIndex,
    title,
    unlockedAfterMissionId: makeMissionId(commandId, unlockMissionIndices[i]),
    sourceSheet,
    durationMinutes,
    optional: true as const,
    archivedIfDeclined: true as const,
    replayNeverAltersCompletedMission: true as const,
    physicalRule,
    nextMissionEffect,
  })) as unknown as readonly [CampaignHomeVisitDef, CampaignHomeVisitDef, CampaignHomeVisitDef];

  return {
    id: homeId,
    commandId,
    title: spec.title,
    sourceSheet,
    footprint: { widthTiles: spec.footprint[0], heightTiles: spec.footprint[1] },
    fixedLandmarks: spec.fixedLandmarks,
    noMatchmakingOrUpkeep: true,
    visits,
    assets: {
      onHandAssets: spec.onHand,
      onHandAudio: spec.audio,
      commissionItems: spec.commission,
    },
  };
}
