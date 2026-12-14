/**
 * Deterministic contracts for Issue #402:
 * Joint control staging on the 55x50 Pentad Joint Yard, witnessed Day 12 relay
 * dispatches (zero remote FoW sight), indefinite white-line hold, irreversible
 * explicit return/docking order, ordered Fracture sequence (lathe -> exchange ->
 * outer & inner ring failure -> first complete 3-note departure chime),
 * horizon transition ('intact' -> 'rising' -> 'fractured'), pre/post-docking
 * checkpoint restoration without double triggers, and fixed-view reduced-motion
 * staging with full verbatim captions and plain audio descriptions.
 *
 * Pure deterministic contract layer:
 * zero DOM, storage, fs, net, engine, ui, factionLore, or i18n imports.
 */

import type {
  CoreDockingState,
  CoreJointControlState,
  CoreRelaySnapshot,
  CoreRelaySystem,
  CoreRelayUnit,
  ORIGINAL_CORE_ID,
} from '../coreRelay/index.js';
import type { CAMPAIGN_LAST_LIFT_DOCKED_EVENT_ID } from '../checkpoints.js';
import type { CampaignEventBus } from '../events.js';
import type {
  CampaignCommandId,
  CampaignEndingId,
  CampaignMapBoundary,
  CampaignMissionId,
  SurveyGridCoord,
} from '../types.js';

export const FRACTURE_STAGE_SCHEMA_VERSION = 1 as const;
export const FRACTURE_STAGE_CHECKPOINT_FORMAT = 'malfuture-fracture-stage-checkpoint' as const;

export const FRACTURE_THREE_NOTE_CHIME_CUE_ID = 'chime:3note:fracture' as const;
export const FRACTURE_CODA_SCORE_TRACK_ID = 'fracture-containment-coda' as const;
export const FRACTURE_CODA_SCORE_CUE_ID = 'comm:score:fracture-containment-coda' as const;
export const DAY12_RELAY_SCORE_TRACK_ID = 'day12-core-relay' as const;
export const DAY12_RELAY_SCORE_CUE_ID = 'score:campaign:day12-core-relay' as const;
export const JOINT_YARD_SOCKET_HUM_CUE_ID = 'camp:amb:core-socket-hum' as const;
export const JOINT_YARD_LATHE_SFX_CUE_ID = 'comm:sfx:last-lift-lathe-brass-bell' as const;

export const FRACTURE_HORIZON_ORDER = Object.freeze(['intact', 'rising', 'fractured'] as const);
export type FractureHorizonState = (typeof FRACTURE_HORIZON_ORDER)[number];

export const FRACTURE_SEQUENCE_STAGE_ORDER = Object.freeze([
  'lathe_spinup',
  'plate_exchange',
  'ring_failure_outer',
  'ring_failure_inner',
  'three_note_chime',
  'orbital_reveal',
] as const);
export type FractureSequenceStageId = (typeof FRACTURE_SEQUENCE_STAGE_ORDER)[number];

export type FractureStagePhase = 'dispatches' | 'awaiting_explicit_order' | 'fracture_sequence' | 'fractured_complete';

export type FractureDockingSide = 'pre_docking' | 'mid_fracture' | 'post_fracture';

export type RelayLegPresentationKind = 'witnessed_dispatch' | 'played_escort';

export type WhiteLineInteractionKind =
  | 'inspect_unit'
  | 'inspect_building'
  | 'inspect_passenger'
  | 'read_passenger_manifest'
  | 'camera_pan'
  | 'camera_zoom'
  | 'camera_rotate'
  | 'select_clerk'
  | 'select_unit'
  | 'look_command'
  | 'stop_command'
  | 'move_near_paint';

export type FractureStageErrorCode =
  | 'JOINT_CONTROL_NOT_GRANTED'
  | 'ALREADY_DOCKED'
  | 'EXPLICIT_RETURN_ORDER_REQUIRED'
  | 'UNAUTHORIZED_DOCK_ORDER'
  | 'DOCKING_NOT_READY'
  | 'NO_RETRY_AFTER_DOCKING'
  | 'INVALID_CHECKPOINT'
  | 'CHECKSUM_MISMATCH'
  | 'UNSUPPORTED_SCHEMA_VERSION'
  | 'RELAY_REJECTED';

export interface FractureSpeakerTurn {
  readonly speakerId: string;
  readonly speakerName: string;
  readonly line: string;
  readonly mediumBadge: string;
  readonly localTime?: string;
}

export interface WitnessedRelayDispatch {
  readonly id: string;
  readonly order: 1 | 2 | 3 | 4 | 5;
  readonly localTime: '04:10' | '04:19' | '04:31' | '04:46' | '04:55';
  readonly commandId: CampaignCommandId;
  readonly missionId: CampaignMissionId;
  readonly presentation: RelayLegPresentationKind;
  readonly speakerId: string;
  readonly speakerName: string;
  readonly witnessCallsign: string;
  readonly handoverWitnesses: readonly string[];
  readonly carrierUnitType: string;
  readonly carrierDisplayName: string;
  readonly plateCoord: SurveyGridCoord;
  readonly location: string;
  readonly dispatchText: string;
  readonly routeSummary: string;
  readonly campaignLocalDetail: string;
  readonly plainAudioDescription: string;
  readonly visibleTell: string;
  readonly audioCueIds: readonly string[];
  readonly chimeNoteCount: 0 | 2;
  readonly durationMs: number;
  readonly horizonState: 'intact';
  readonly observationTier: 'public_dispatch';
  readonly grantsRemoteSight: false;
  readonly revealsTacticalFog: false;
  readonly liveTacticalSightCoords: readonly [];
  readonly neverCutsPlayableEscort: true;
  readonly sourceAnchor: string;
}

export interface JointHandoffBriefingEntry {
  readonly order: 6;
  readonly localTime: '05:02';
  readonly commandId: 'joint';
  readonly activeCommandId: CampaignCommandId;
  readonly carrierUnitType: 'droid';
  readonly carrierDisplayName: 'K-9 Striker';
  readonly plateCoord: SurveyGridCoord;
  readonly dayOneWitnessId: string;
  readonly dayOneWitnessName: string;
  readonly callsign: string;
  readonly greetingLine: string;
  readonly telephoneFraming: string;
  readonly plainAudioDescription: string;
  readonly grantsRemoteSight: false;
}

export interface RelayBriefingBook {
  readonly endingId: CampaignEndingId;
  readonly activeCommandId: CampaignCommandId;
  readonly allFiveLegs: readonly WitnessedRelayDispatch[];
  readonly witnessedOtherLegs: readonly WitnessedRelayDispatch[];
  readonly activeCommandLeg: WitnessedRelayDispatch;
  readonly jointHandoff: JointHandoffBriefingEntry;
  readonly preservedThroughSkip: boolean;
  readonly skippedDispatchOrders: readonly (1 | 2 | 3 | 4 | 5)[];
  readonly watchedDispatchOrders: readonly (1 | 2 | 3 | 4 | 5)[];
  readonly grantsRemoteSight: false;
  readonly clockStampsAreRecordingMarkers: true;
}

export interface JointYardStageLayout {
  readonly endingId: CampaignEndingId;
  readonly map: CampaignMapBoundary;
  readonly footprintWidthTiles: 55;
  readonly footprintHeightTiles: 50;
  readonly whiteLineCoord: SurveyGridCoord;
  readonly yardSocketCoord: SurveyGridCoord;
  readonly latheCoord: SurveyGridCoord;
  readonly strikerApproachCoord: SurveyGridCoord;
  readonly fallenGateCoord: SurveyGridCoord;
  readonly clockBoothCoord: SurveyGridCoord;
  readonly activeCommandRoadName: string;
  readonly activeCommandRoadCoord: SurveyGridCoord;
  readonly activeEnemies: 0;
  readonly allFiveCommandsReady: true;
  readonly whiteFrontHaltedAtLastTrench: true;
  readonly streetLampsLitInDaylight: true;
}

export interface FractureReducedMotionFrame {
  readonly frameId: string;
  readonly title: string;
  readonly anchorCoord: SurveyGridCoord;
  readonly compositionDescription: string;
  readonly mapChangesVisible: readonly string[];
  readonly controlReturnedCoord: SurveyGridCoord | null;
}

export interface FractureSequenceStageSpec {
  readonly id: FractureSequenceStageId;
  readonly index: number;
  readonly title: string;
  readonly durationMs: number;
  readonly horizonState: FractureHorizonState;
  readonly unlocksFracture: boolean;
  readonly soundsThirdNote: boolean;
  readonly chimeNoteCount: 0 | 3;
  readonly scoreTrackId: string;
  readonly scoreCueId: string;
  readonly audioCueIds: readonly string[];
  readonly standardCameraMotion:
    | 'yard_workshop_hold'
    | 'white_line_exchange_hold'
    | 'street_level_rising_pan'
    | 'seabed_root_track'
    | 'polar_ice_shear_hold'
    | 'orbital_pullback';
  readonly standardTransitionKind: 'cut' | 'continuous_track' | 'crossfade';
  readonly standardShakeIntensity: number;
  readonly narration: string;
  readonly turns: readonly FractureSpeakerTurn[];
  readonly plainAudioDescription: string;
  readonly visibleTell: string;
  readonly reducedMotionFrame: FractureReducedMotionFrame;
  readonly sourceAnchor: string;
}

export interface FractureCaptionEntry {
  readonly id: string;
  readonly speaker: string | null;
  readonly mediumBadge: string;
  readonly text: string;
  readonly plainAudioDescription: string;
  readonly chimeNoteCount: 0 | 2 | 3;
  readonly localTime: string | null;
}

export interface FracturePresentationProjection {
  readonly phase: FractureStagePhase;
  readonly activeCommandId: CampaignCommandId;
  readonly reducedMotion: boolean;
  readonly subtitlesEnabled: boolean;
  readonly audioDescriptionsEnabled: boolean;
  readonly silentPlayParity: true;
  readonly horizonState: FractureHorizonState;
  readonly cameraMode:
    | 'static_fixed_view'
    | 'public_circuit_cutaway'
    | 'joint_yard_tactical'
    | 'street_level_sequence'
    | 'orbital_pullback';
  readonly transitionKind: 'crossfade' | 'cut' | 'continuous_track';
  readonly cameraShakeEnabled: boolean;
  readonly cameraSweepEnabled: boolean;
  readonly cameraShakeIntensity: number;
  readonly staticComposedFrame: FractureReducedMotionFrame;
  readonly activeStageId: FractureSequenceStageId | null;
  readonly activeDispatchId: string | null;
  readonly captions: readonly FractureCaptionEntry[];
  readonly plainAudioDescriptions: readonly string[];
  readonly visibleTells: readonly string[];
  readonly activeAudioCueIds: readonly string[];
  readonly chimeNoteCount: 0 | 2 | 3;
  readonly fractureUnlocked: boolean;
  readonly activeScoreTrackId: string;
  readonly activeScoreCueId: string;
  readonly noVictoryCardOverlay: true;
  readonly controlReturnedCoord: SurveyGridCoord | null;
  readonly grantsRemoteSight: false;
}

export interface WhiteLineInteractionInput {
  readonly kind: WhiteLineInteractionKind;
  readonly targetId?: string | number;
  readonly coord?: SurveyGridCoord;
  readonly cameraDeltaX?: number;
  readonly cameraDeltaZ?: number;
  readonly cameraZoom?: number;
  readonly cameraYawDeg?: number;
}

export interface WhiteLineInteractionResult {
  readonly ok: boolean;
  readonly kind: WhiteLineInteractionKind;
  readonly docked: boolean;
  readonly phase: FractureStagePhase;
  readonly strikerOnNearSide: boolean;
  readonly interactionCount: number;
  readonly summary: string;
  readonly neverAssumesOtherCommandComplete: true;
}

export interface WhiteLineWaitState {
  readonly atWhiteLine: boolean;
  readonly awaitingExplicitOrder: boolean;
  readonly docked: boolean;
  readonly hasCountdownTimer: false;
  readonly autoDockAllowed: false;
  readonly waitElapsedMs: number;
  readonly waitElapsedTicks: number;
  readonly clerkBroomSweepCount: number;
  readonly lathePaused: boolean;
  readonly greenSocketRingActive: boolean;
  readonly nonDockingInteractionCount: number;
  readonly nonDockingInteractionsByKind: Readonly<Record<WhiteLineInteractionKind, number>>;
}

export interface FractureVictoryRecord {
  readonly endingId: CampaignEndingId;
  readonly commandId: CampaignCommandId;
  readonly callsign: string;
  readonly dayOneWitnessId: string;
  readonly dayOneWitnessName: string;
  readonly coreId: typeof ORIGINAL_CORE_ID;
  readonly dockedAtTick: number;
  readonly dockedAtSimSec: number;
  readonly strikerUnitId: number;
  readonly yardCoord: SurveyGridCoord;
  readonly whiteLineCoord: SurveyGridCoord;
  readonly winEarnedOnDocking: true;
  readonly fractureUnlocked: boolean;
  readonly threeNoteChimeCueId: typeof FRACTURE_THREE_NOTE_CHIME_CUE_ID;
  readonly codaScoreTrackId: typeof FRACTURE_CODA_SCORE_TRACK_ID;
  readonly codaScoreCueId: typeof FRACTURE_CODA_SCORE_CUE_ID;
  readonly noVictoryCardOverFracture: true;
  readonly noRetryAfterDocking: true;
  readonly hasSpeedTierBonus: false;
  readonly hasSecretBetterTimer: false;
  readonly scorePoints: null;
  readonly speedGrade: null;
  readonly waitDurationPenalized: false;
  readonly neverAssumesOtherCommandComplete: true;
  readonly committedIrreversibleEventId: typeof CAMPAIGN_LAST_LIFT_DOCKED_EVENT_ID;
}

export interface FractureSequenceProgress {
  readonly activeStageId: FractureSequenceStageId | null;
  readonly activeStageIndex: number | null;
  readonly activeStageElapsedMs: number;
  readonly totalSequenceElapsedMs: number;
  readonly totalSequenceDurationMs: number;
  readonly latheEngaged: boolean;
  readonly plateExchangeCompleted: boolean;
  readonly circularTicketDiskInTray: boolean;
  readonly heliosStruckOffList: boolean;
  readonly outerRingFailed: boolean;
  readonly spareRingTrippedByTack: boolean;
  readonly innerRingFailed: boolean;
  readonly threeNoteChimeSounded: boolean;
  readonly fractureUnlocked: boolean;
  readonly orbitalRevealCompleted: boolean;
  readonly threeNoteChimeCueId: typeof FRACTURE_THREE_NOTE_CHIME_CUE_ID | null;
  readonly codaScoreTrackId: typeof FRACTURE_CODA_SCORE_TRACK_ID | null;
  readonly codaScoreCueId: typeof FRACTURE_CODA_SCORE_CUE_ID | null;
  readonly firedStageOrder: readonly FractureSequenceStageId[];
  readonly stageFireCounts: Readonly<Record<FractureSequenceStageId, number>>;
  readonly fractureTriggerCount: number;
  readonly chimeThreeNoteFireCount: number;
  readonly horizonState: FractureHorizonState;
  readonly horizonHistory: readonly FractureHorizonState[];
  readonly controlReturnedCoord: SurveyGridCoord | null;
}

export interface FractureAcceptGateCallOptions {
  readonly currentSelectionIds?: readonly number[];
  readonly carrierUnitId?: number;
  readonly actingTeam?: number;
}

export interface FractureAcceptGateCallResult {
  readonly ok: boolean;
  readonly code: FractureStageErrorCode | null;
  readonly reason: string | null;
  readonly alreadyGranted: boolean;
  readonly phase: FractureStagePhase;
  readonly strikerUnit: CoreRelayUnit | null;
  readonly jointControl: CoreJointControlState;
  readonly docking: CoreDockingState;
  readonly selectedUnitIds: readonly number[];
  readonly selectionPreserved: boolean;
  readonly jointYard: JointYardStageLayout;
  readonly dayOneGreeting: JointHandoffBriefingEntry;
  readonly briefingBook: RelayBriefingBook;
}

export interface FractureDockOrderRequest {
  readonly explicitReturnOrder: boolean;
  readonly unitId?: number;
  readonly team?: number;
}

export interface FractureDockOrderResult {
  readonly ok: boolean;
  readonly code: FractureStageErrorCode | null;
  readonly reason: string | null;
  readonly docked: boolean;
  readonly phase: FractureStagePhase;
  readonly fractureTriggerCount: number;
  readonly victoryRecord: FractureVictoryRecord | null;
  readonly sequence: FractureSequenceProgress;
  readonly docking: CoreDockingState;
}

export type FractureStageEventKind =
  | 'dispatch.started'
  | 'dispatch.completed'
  | 'dispatch.skipped'
  | 'joint_control.accepted'
  | 'white_line.waiting'
  | 'white_line.clerk_broom_sweep'
  | 'white_line.non_docking_interaction'
  | 'docking.rejected'
  | 'docking.committed'
  | 'fracture.stage_entered'
  | 'fracture.chime_unlocked'
  | 'fracture.horizon_changed'
  | 'fracture.completed'
  | 'checkpoint.restored';

export interface FractureStageEvent {
  readonly seq: number;
  readonly simTick: number;
  readonly kind: FractureStageEventKind;
  readonly summary: string;
  readonly details: Readonly<Record<string, unknown>>;
}

export interface FractureStageSnapshot {
  readonly schemaVersion: typeof FRACTURE_STAGE_SCHEMA_VERSION;
  readonly endingId: CampaignEndingId;
  readonly playerCommandId: CampaignCommandId;
  readonly playerTeam: number;
  readonly simTick: number;
  readonly simMs: number;
  readonly phase: FractureStagePhase;
  readonly sideOfDocking: FractureDockingSide;
  readonly reducedMotion: boolean;
  readonly subtitlesEnabled: boolean;
  readonly audioDescriptionsEnabled: boolean;
  readonly dispatchPlaying: boolean;
  readonly activeDispatchIndex: number;
  readonly activeDispatchElapsedMs: number;
  readonly watchedDispatchOrders: readonly (1 | 2 | 3 | 4 | 5)[];
  readonly skippedDispatchOrders: readonly (1 | 2 | 3 | 4 | 5)[];
  readonly preservedThroughSkip: boolean;
  readonly waitElapsedMs: number;
  readonly waitElapsedTicks: number;
  readonly clerkBroomSweepCount: number;
  readonly nonDockingInteractionsByKind: Readonly<Record<WhiteLineInteractionKind, number>>;
  readonly docked: boolean;
  readonly dockedAtTick: number | null;
  readonly dockedAtSimSec: number | null;
  readonly fractureTriggerCount: number;
  readonly chimeThreeNoteFireCount: number;
  readonly activeStageIndex: number | null;
  readonly activeStageElapsedMs: number;
  readonly totalSequenceElapsedMs: number;
  readonly firedStageOrder: readonly FractureSequenceStageId[];
  readonly stageFireCounts: Readonly<Record<FractureSequenceStageId, number>>;
  readonly horizonState: FractureHorizonState;
  readonly horizonHistory: readonly FractureHorizonState[];
  readonly fractureUnlocked: boolean;
  readonly threeNoteChimeSounded: boolean;
  readonly controlReturnedCoord: SurveyGridCoord | null;
  readonly victoryRecord: FractureVictoryRecord | null;
  readonly committedIrreversibleEventIds: readonly string[];
  readonly coreRelay: CoreRelaySnapshot;
}

export interface FractureStageCheckpoint {
  readonly format: typeof FRACTURE_STAGE_CHECKPOINT_FORMAT;
  readonly schemaVersion: typeof FRACTURE_STAGE_SCHEMA_VERSION;
  readonly checkpointId: string;
  readonly commandId: CampaignCommandId;
  readonly sideOfDocking: FractureDockingSide;
  readonly savedAtTick: number;
  readonly checksum: string;
  readonly state: FractureStageSnapshot;
}

export type FractureCheckpointVerifyResult =
  | { readonly ok: true; readonly checkpoint: FractureStageCheckpoint }
  | { readonly ok: false; readonly code: FractureStageErrorCode; readonly message: string };

export interface FractureCheckpointRestoreResult {
  readonly ok: boolean;
  readonly code: FractureStageErrorCode | null;
  readonly reason: string | null;
  readonly sideOfDocking: FractureDockingSide | null;
  readonly phase: FractureStagePhase;
  readonly fractureTriggerCount: number;
  readonly duplicateTriggersPrevented: boolean;
}

export interface FractureStageInvariantViolation {
  readonly code:
    | 'CORE_RELAY_INVARIANT'
    | 'REMOTE_SIGHT_LEAK'
    | 'EARLY_THIRD_NOTE_LEAK'
    | 'BRIEFING_BOOK_INCOMPLETE'
    | 'DOUBLE_FRACTURE_TRIGGER'
    | 'DOUBLE_STAGE_FIRE'
    | 'HORIZON_ORDER_VIOLATION'
    | 'SECRET_TIMER_OR_RETRY_LEAK'
    | 'REDUCED_MOTION_VIOLATION';
  readonly message: string;
}

export interface FractureStageInvariantReport {
  readonly ok: boolean;
  readonly violations: readonly FractureStageInvariantViolation[];
}

export interface FractureStageConfig {
  readonly playerCommandId: CampaignCommandId;
  readonly playerTeam?: number;
  readonly reducedMotion?: boolean;
  readonly subtitlesEnabled?: boolean;
  readonly audioDescriptionsEnabled?: boolean;
  readonly coreRelay?: CoreRelaySystem;
  readonly eventBus?: CampaignEventBus;
  readonly onSequenceStage?: (stage: FractureSequenceStageSpec) => void;
  readonly onAudioCue?: (cueIds: readonly string[], context: { readonly fractureUnlocked: boolean }) => void;
}
