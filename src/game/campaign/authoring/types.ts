/**
 * Pure deterministic contracts for isolated campaign mission authoring & field rehearsals (#350).
 *
 * Proves a contributor can author a standalone chapter (tiny authored street, entry/exit handoffs,
 * local art overrides, detachment, courier cargo, discovery clues, conditional patrol/shutter
 * encounters, and reversible side job) completely in isolation with zero prior campaign history.
 *
 * Pure data & type layer: zero DOM, storage, fs, net, engine/render, ui, factionLore, or i18n imports.
 */

import type {
  CampaignCheckpointSpec,
  CampaignCommandId,
  CampaignDifficultyId,
  CampaignMissionId,
  CampaignMissionIndex,
  CampaignObjectiveSpec,
  CampaignSideJobSpec,
  SurveyGridCoord,
} from '../types.js';
import type { CampaignProductionTabId } from '../chapterRoster.js';
import type { CampaignScenarioOutcome } from '../runtime/types.js';
import type { CampaignActorInvariantReport, CarriedObjectState, OrdinaryCargoKind } from '../actors/types.js';
import type {
  EncounterDirectorEvent,
  EncounterDirectorEventKind,
  EncounterScenarioDef,
  EncounterValidationResult,
} from '../encounters/types.js';
import type {
  CampaignCellPropSpec,
  CampaignMapSpec,
  CampaignMapValidationResult,
  CampaignMovementClass,
} from '../../map/campaign/types.js';

export const MISSION_AUTHORING_SCHEMA_VERSION = 1 as const;

export interface MissionEntryContract {
  readonly id: string;
  readonly label: string;
  readonly requiredPriorMissions: readonly CampaignMissionId[];
  readonly requiredHistoryFlags: Readonly<Record<string, boolean | string | number>>;
  readonly spawnCoord: SurveyGridCoord;
  readonly entryBriefingNote: string;
  readonly inheritsCarryoverState: boolean;
}

export interface MissionExitContract {
  readonly id: string;
  readonly label: string;
  readonly exitCoord: SurveyGridCoord;
  readonly victoryObjectiveIds: readonly string[];
  readonly exportedFlags: Readonly<Record<string, boolean | string | number>>;
  readonly nextMissionRef: string | null;
  readonly allowsSkipOptionalRewards: boolean;
}

export interface LocalArtOverrides {
  readonly themeOverride?: string;
  readonly districtSkinIds?: readonly string[];
  readonly landmarkPropOverrides?: Readonly<Partial<Record<SurveyGridCoord, readonly CampaignCellPropSpec[]>>>;
  readonly unitSilhouetteHookIds?: Readonly<Record<string, string>>;
  readonly customCommissionRefs?: readonly string[];
  readonly paletteAccentHex?: string;
  readonly audioCueOverrides?: Readonly<{
    readonly musicTrack?: string;
    readonly ambienceCue?: string;
  }>;
}

export interface FactionUnitArchetypeFixture {
  readonly unitType: string;
  readonly callsign: string;
  readonly movementClass: CampaignMovementClass;
  readonly hp: number;
  readonly speed: number;
}

export interface FactionAuthoringFixture {
  readonly commandId: CampaignCommandId;
  readonly displayName: string;
  readonly defaultTheme: string;
  readonly palettePrimaryHex: string;
  readonly paletteAccentHex: string;
  readonly defaultDistrictSkinIds: readonly string[];
  readonly courierUnit: FactionUnitArchetypeFixture;
  readonly escortUnit: FactionUnitArchetypeFixture;
  readonly scoutUnit: FactionUnitArchetypeFixture;
  readonly unitSilhouetteHookIds: Readonly<Record<string, string>>;
  readonly signatureBuildingIds: readonly string[];
}

export type AuthoringUnitRole = 'courier' | 'escort' | 'scout' | 'specialist';

export interface AuthoringDetachmentUnitSpec {
  readonly id: number;
  readonly role: AuthoringUnitRole;
  readonly unitType: string;
  readonly callsign: string;
  readonly movementClass: CampaignMovementClass;
  readonly startCoord: SurveyGridCoord;
  readonly hp: number;
  readonly speed: number;
  readonly visionRadiusTiles?: number;
  readonly borrowed?: boolean;
}

export interface AuthoringCourierCargoSpec {
  readonly id: string;
  readonly label: string;
  readonly cargoKind: OrdinaryCargoKind;
  readonly pickupCoord: SurveyGridCoord;
  readonly deliveryCoord: SurveyGridCoord;
  readonly requiresFullRoad?: boolean;
  readonly returnRouteCoord?: SurveyGridCoord;
}

export interface AuthoringDiscoveryClueSpec {
  readonly id: string;
  readonly coord: SurveyGridCoord;
  readonly title: string;
  readonly summary: string;
  /** Optional evidence ID forwarded to the #340 patrol/shutter director on witness. */
  readonly evidenceId?: string;
  readonly requiresFriendlyWitness: true;
  readonly dialogueKey?: string;
  readonly defaultLineVersion?: string;
}

export interface AuthoringSideJobSpec {
  readonly spec: CampaignSideJobSpec;
  readonly callerName: string;
  readonly departureBayCoord: SurveyGridCoord;
  readonly deliveryCoord: SurveyGridCoord;
  readonly parcelId?: string;
  readonly parcelLabel?: string;
  readonly rewardCredits: number;
  readonly rewardAlloy: number;
}

export interface IsolatedMissionAuthoringPackage {
  readonly schemaVersion: typeof MISSION_AUTHORING_SCHEMA_VERSION;
  readonly id: string;
  readonly title: string;
  readonly summary: string;
  readonly commandId: CampaignCommandId;
  readonly chapterNumber: CampaignMissionIndex;
  readonly difficulty?: CampaignDifficultyId;
  readonly detachmentOnly?: boolean;
  readonly historyFlags: Readonly<Record<string, boolean | string | number>>;
  readonly priorMissions: readonly CampaignMissionId[];
  readonly entryContract: MissionEntryContract | null;
  readonly exitContract: MissionExitContract | null;
  readonly mapSpec: CampaignMapSpec;
  readonly localArtOverrides: LocalArtOverrides;
  readonly detachment: readonly AuthoringDetachmentUnitSpec[];
  readonly courierCargo: AuthoringCourierCargoSpec;
  readonly discoveries: readonly AuthoringDiscoveryClueSpec[];
  readonly sideJob: AuthoringSideJobSpec;
  readonly encounters: EncounterScenarioDef;
  readonly objectives: readonly CampaignObjectiveSpec[];
  readonly checkpoints: readonly CampaignCheckpointSpec[];
}

export interface AuthoringFixtureSwapOptions {
  readonly commandId?: CampaignCommandId;
  readonly chapterNumber?: CampaignMissionIndex;
  readonly mapSpec?: CampaignMapSpec;
  readonly localArtOverrides?: LocalArtOverrides;
  readonly historyFlags?: Readonly<Record<string, boolean | string | number>>;
  readonly priorMissions?: readonly CampaignMissionId[];
  readonly detachmentOnly?: boolean;
  readonly difficulty?: CampaignDifficultyId;
}

export type AuthoringValidationCode =
  | 'MISSING_HANDOFF_CONTRACT'
  | 'INVALID_HANDOFF_CONTRACT'
  | 'INVALID_MAP_LAYOUT'
  | 'INVALID_ENCOUNTER_SCENARIO'
  | 'INVALID_DETACHMENT'
  | 'INVALID_COURIER_CARGO'
  | 'INVALID_SIDE_JOB'
  | 'INVALID_LOCAL_ART_OVERRIDE'
  | 'INVALID_OBJECTIVES'
  | 'INVALID_CHECKPOINTS';

export interface AuthoringValidationIssue {
  readonly code: AuthoringValidationCode;
  readonly path: string;
  readonly message: string;
  readonly suggestion?: string;
}

export interface AuthoringValidationResult {
  readonly valid: boolean;
  readonly packageId: string;
  readonly issues: readonly AuthoringValidationIssue[];
  readonly mapValidation: CampaignMapValidationResult | null;
  readonly encounterValidation: EncounterValidationResult | null;
}

export type AuthoringNetCommandName =
  | 'place_building'
  | 'placeBuilding'
  | 'queue_building'
  | 'queueBuilding'
  | 'train_unit'
  | 'trainUnit'
  | 'research'
  | 'use_power'
  | 'usePower'
  | 'choose_doctrine'
  | 'chooseDoctrine'
  | 'set_directive'
  | 'setDirective'
  | 'morph_unit'
  | 'morphUnit'
  | 'pack_yard'
  | 'packYard'
  | 'pack_facility'
  | 'packFacility'
  | 'upgrade_yard'
  | 'upgradeYard';

export type IsolatedMissionTraceStep =
  | {
      readonly simTick: number;
      readonly kind: 'unit.move';
      readonly payload: {
        readonly unitId: number;
        readonly coord: SurveyGridCoord;
        readonly witnessDiscoveryId?: string;
      };
    }
  | {
      readonly simTick: number;
      readonly kind: 'cargo.pickup';
      readonly payload: {
        readonly objectId: string;
        readonly unitId: number;
      };
    }
  | {
      readonly simTick: number;
      readonly kind: 'cargo.deliver';
      readonly payload: {
        readonly objectId: string;
        readonly unitId: number;
      };
    }
  | {
      readonly simTick: number;
      readonly kind: 'unit.destroy';
      readonly payload: {
        readonly unitId: number;
        readonly reason?: string;
        /** Optional unstandable hazard cell where the carrier falls so cargo drops on lastStandablePos. */
        readonly hazardCoord?: SurveyGridCoord;
      };
    }
  | {
      readonly simTick: number;
      readonly kind: 'side_job.accept';
      readonly payload: {
        readonly sideJobId: string;
        readonly unitId: number;
      };
    }
  | {
      readonly simTick: number;
      readonly kind: 'side_job.abandon';
      readonly payload: {
        readonly sideJobId: string;
        readonly unitId?: number;
        readonly reason: 'move_order' | 'returned_to_bay' | 'urgent_redirect';
      };
    }
  | {
      readonly simTick: number;
      readonly kind: 'side_job.complete';
      readonly payload: {
        readonly sideJobId: string;
        readonly unitId: number;
      };
    }
  | {
      readonly simTick: number;
      readonly kind: 'encounter.clear_entrance';
      readonly payload: {
        readonly entranceId: string;
        readonly unitId: number;
      };
    }
  | {
      readonly simTick: number;
      readonly kind: 'encounter.witness_evidence';
      readonly payload: {
        readonly evidenceId: string;
        readonly coord: SurveyGridCoord;
        readonly unitId: number;
      };
    }
  | {
      readonly simTick: number;
      readonly kind: 'encounter.public_event';
      readonly payload: {
        readonly publicEventId: string;
        readonly headline?: string;
        readonly soundDescription?: string;
      };
    }
  | {
      readonly simTick: number;
      readonly kind: 'roster.hotkey_attempt';
      readonly payload: {
        readonly hotkey: string;
        readonly targetPlanId?: string;
      };
    }
  | {
      readonly simTick: number;
      readonly kind: 'roster.command_attempt';
      readonly payload: {
        readonly command: AuthoringNetCommandName;
        readonly targetPlanId: string;
        readonly commandPayload?: Readonly<Record<string, unknown>>;
      };
    }
  | {
      readonly simTick: number;
      readonly kind: 'checkpoint.save';
      readonly payload: {
        readonly checkpointId: string;
      };
    }
  | {
      readonly simTick: number;
      readonly kind: 'briefing.pause';
      readonly payload: {
        readonly paused: boolean;
        readonly reason?: string;
      };
    };

export interface IsolatedMissionTrace {
  readonly id: string;
  readonly description: string;
  readonly seed: number;
  readonly difficulty?: CampaignDifficultyId;
  readonly totalTicks: number;
  readonly steps: readonly IsolatedMissionTraceStep[];
}

export interface FuturePlanAttemptAudit {
  readonly simTick: number;
  readonly channel: 'hotkey' | 'net_command';
  readonly input: string;
  readonly targetPlanId: string;
  readonly allowed: boolean;
  readonly failureCode: string | null;
  readonly reason: string;
}

export interface IsolatedMissionOrderedEvent {
  readonly seq: number;
  readonly simTick: number;
  readonly source: 'scenario' | 'actor' | 'encounter' | 'roster' | 'handoff';
  readonly kind: string;
  readonly summary: string;
  readonly details: Readonly<Record<string, unknown>>;
}

export interface IsolatedMissionRehearsalReport {
  readonly schemaVersion: typeof MISSION_AUTHORING_SCHEMA_VERSION;
  readonly packageId: string;
  readonly traceId: string;
  readonly seed: number;
  readonly commandId: CampaignCommandId;
  readonly chapterNumber: CampaignMissionIndex;
  readonly mapId: string;
  readonly footprint: { readonly widthTiles: number; readonly heightTiles: number };
  readonly historyIsolation: {
    readonly zeroPriorHistory: boolean;
    readonly historyFlags: Readonly<Record<string, boolean | string | number>>;
    readonly priorMissions: readonly CampaignMissionId[];
    readonly persistentWrites: 0;
    readonly storageTouched: false;
  };
  readonly handoff: {
    readonly entryContractId: string;
    readonly exitContractId: string;
    readonly exportedFlags: Readonly<Record<string, boolean | string | number>>;
    readonly exitTriggered: boolean;
  };
  readonly validation: AuthoringValidationResult;
  readonly mapValidation: CampaignMapValidationResult;
  readonly outcome: CampaignScenarioOutcome;
  readonly outcomeReason: string | null;
  readonly finalTick: number;
  readonly elapsedBattleTimeMs: number;
  readonly discoveriesWitnessed: readonly string[];
  readonly sideJob: {
    readonly id: string;
    readonly status: string;
    readonly acceptCount: number;
    readonly abandonCount: number;
    readonly lastAbandonReason: string | null;
    readonly rewardClaimed: boolean;
  };
  readonly optionalRewardsClaimed: number;
  readonly paidRewardIds: readonly string[];
  readonly courierRecovery: {
    readonly objectId: string;
    readonly finalState: CarriedObjectState;
    readonly carrierLost: boolean;
    readonly lostCarrierUnitId: number | null;
    readonly droppedAtTile: { readonly tx: number; readonly tz: number; readonly coord?: SurveyGridCoord } | null;
    readonly dropTileStandable: boolean;
    readonly recoveredByUnitId: number | null;
    readonly recoveryCount: number;
    readonly delivered: boolean;
    readonly deliveredAtCoord: SurveyGridCoord | null;
  };
  readonly encounters: {
    readonly triggeredGroupIds: readonly string[];
    readonly telegraphedGroupIds: readonly string[];
    readonly emergedGroupIds: readonly string[];
    readonly reversedGroupIds: readonly string[];
    readonly clearedEntranceIds: readonly string[];
    readonly eventKinds: readonly EncounterDirectorEventKind[];
    readonly events: readonly EncounterDirectorEvent[];
  };
  readonly rosterEnforcement: {
    readonly policyKey: string;
    readonly commandId: CampaignCommandId;
    readonly chapterNumber: CampaignMissionIndex;
    readonly maxYardTier: 0 | 1 | 2 | 3 | 4;
    readonly hasAnyProduction: boolean;
    readonly visibleTabs: readonly CampaignProductionTabId[];
    readonly activeHotkeys: readonly string[];
    readonly allowedBuildings: readonly string[];
    readonly allowedUnits: readonly string[];
    readonly allowedResearch: readonly string[];
    readonly attempts: readonly FuturePlanAttemptAudit[];
    readonly rejectedHotkeyAttempts: number;
    readonly rejectedCommandAttempts: number;
    readonly allFutureAttemptsRejected: boolean;
  };
  readonly artProfile: {
    readonly commandId: CampaignCommandId;
    readonly mapTheme: string;
    readonly districtSkinIds: readonly string[];
    readonly unitSilhouetteHooks: Readonly<Record<string, string>>;
    readonly landmarkOverrideCoords: readonly SurveyGridCoord[];
    readonly customCommissionRefs: readonly string[];
    readonly paletteAccentHex: string;
    readonly audioCueOverrides: Readonly<{ readonly musicTrack?: string; readonly ambienceCue?: string }>;
  };
  readonly orderedEvents: readonly IsolatedMissionOrderedEvent[];
  readonly actorInvariants: CampaignActorInvariantReport;
  readonly stateHash: string;
  readonly reportHash: string;
}
