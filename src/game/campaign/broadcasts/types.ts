/**
 * Deterministic staging, transcript, briefing-handoff, and playback contracts
 * for the Number Nine opening film and three shared public broadcasts (#343).
 *
 * Pure deterministic module: zero DOM, storage, fs, net, engine, ui, or i18n imports.
 */

import type { BroadcastRecording } from './recordings.js';
import type { CampaignEventBus } from '../events.js';
import type { CampaignBroadcastId, CampaignCommandId, SurveyGridCoord } from '../types.js';

export const CAMPAIGN_BROADCAST_PLAYER_SCHEMA_VERSION = 1 as const;

/** All four staged pre-Fracture pieces strictly display intact Vesper. */
export type BroadcastHorizonState = 'intact';

export const FORBIDDEN_BROADCAST_HORIZON_STATES = Object.freeze(['rising', 'fractured'] as const);

export const FORBIDDEN_EARLY_CHIME_CUE_ID = 'chime:3note:fracture' as const;

export const FORBIDDEN_PRE_FRACTURE_VISUAL_TAGS = Object.freeze([
  'starfield',
  'deep_space_nebula',
  'orbital_abyss_drop',
  'sheared_world_rim',
  'detached_orbital_islands',
  'fractured_homeworld_mesh',
  'polar_lava_fissures',
] as const);

export type BroadcastTiming = 'campaign_intro' | 'before_mission_1' | 'between_4_and_5' | 'mission_7_vote';

export type BroadcastCameraMotion =
  | 'tram_bend_sway'
  | 'pool_window_pan'
  | 'curb_five_vehicles_hold'
  | 'pull_up_over_intact_vesper'
  | 'concourse_queue_static'
  | 'sideways_map_tilt'
  | 'viaduct_lamp_hold'
  | 'hearing_floor_push'
  | 'kitchen_switch_close'
  | 'limousine_glass_hold'
  | 'signal_static_dropout'
  | 'static_crossfade';

export type BroadcastReducedMotionPresentation = 'static_card' | 'crossfade';

export type BroadcastVisualOverlay =
  | 'none'
  | 'aurelia_level_meter'
  | 'rustborn_fan_shutoff'
  | 'dispatch_map_sideways'
  | 'viaduct_stop_thumb'
  | 'signal_carrier_loss'
  | 'kitchen_porcelain_switch';

export type BroadcastBeatSegment = 'main' | 'opening_exchange' | 'signal_break' | 'delayed_vote';

export interface BroadcastSpeakerTurn {
  readonly speakerId: string;
  readonly speakerName: string;
  readonly line: string;
  readonly channelTag?: 'live' | 'recording' | 'public_frequency' | 'local';
}

export interface BroadcastBeatDef {
  readonly recording: BroadcastRecording;
  readonly id: string;
  readonly index: number;
  readonly title: string;
  readonly location: string;
  readonly durationMs: number;
  readonly horizonState: BroadcastHorizonState;
  readonly cameraMotion: BroadcastCameraMotion;
  readonly reducedMotionPresentation: BroadcastReducedMotionPresentation;
  readonly visualTags: readonly string[];
  readonly visualOverlay: BroadcastVisualOverlay;
  readonly audioCueIds: readonly string[];
  readonly chimeNoteCount: 0 | 2;
  readonly audioDescription: string;
  readonly turns: readonly BroadcastSpeakerTurn[];
  readonly narration: string;
  readonly sourceAnchor: string;
  readonly segment: BroadcastBeatSegment;
  readonly dispatchOrderIds: readonly string[];
}

export interface BroadcastKnownAddress {
  readonly label: string;
  readonly district: string;
  readonly coord?: SurveyGridCoord;
  readonly visibility: 'briefed_survey' | 'public_destination';
}

export interface BroadcastMandatoryClue {
  readonly id: string;
  readonly category: 'clue' | 'testimony' | 'route' | 'timeline' | 'continuity';
  readonly text: string;
  readonly sourceAnchor: string;
}

export interface BroadcastOrderSpec {
  readonly id: string;
  readonly objectiveId?: string;
  readonly issuer: string;
  readonly summary: string;
  readonly coord?: SurveyGridCoord;
  readonly triggerId?: string;
  readonly rewardId?: string;
  readonly requiredSegment: 'opening' | 'vote_complete';
}

export interface BroadcastBriefingRecord {
  readonly broadcastId: CampaignBroadcastId;
  readonly commandId: CampaignCommandId;
  readonly title: string;
  readonly timing: BroadcastTiming;
  readonly horizonState: BroadcastHorizonState;
  readonly order: string;
  readonly stakes: string;
  readonly knownAddresses: readonly BroadcastKnownAddress[];
  readonly mandatoryClues: readonly BroadcastMandatoryClue[];
  readonly dispatchBoardNote?: string;
  readonly voteDelivered: boolean;
  readonly delayedUntilSpireStage?: 3;
  readonly sealedSecretNote?: string;
}

export interface BroadcastPerspectiveSummary {
  readonly commandId: CampaignCommandId;
  readonly commandName: string;
  readonly roleTitle: string;
  readonly chimeCueId: string;
  readonly chimePerception: string;
  readonly advanceVehicleCue: string;
}

export interface BroadcastStageResolutionOptions {
  /** Aurelia Sovereign Spire completion stage (0..3); Broadcast 3 breaks up below 3 and clears at 3. */
  readonly aureliaSpireStage?: number;
  /** Local Aurelia Visit 2 choice: personally drove the limousine to rescue the viaduct sweeper. */
  readonly aureliaVisit2LimoDriven?: boolean;
}

export interface ResolvedBroadcastScript {
  readonly id: CampaignBroadcastId;
  readonly commandId: CampaignCommandId;
  readonly title: string;
  readonly subtitle: string;
  readonly timing: BroadcastTiming;
  readonly sourceSheet: string;
  readonly horizonState: BroadcastHorizonState;
  readonly perspective: BroadcastPerspectiveSummary;
  readonly beats: readonly BroadcastBeatDef[];
  readonly totalDurationMs: number;
  readonly orders: readonly BroadcastOrderSpec[];
  readonly briefing: BroadcastBriefingRecord;
  readonly signalInterrupted: boolean;
  readonly voteDelivered: boolean;
  readonly requiredSpireStage: 3 | null;
}

export interface BroadcastSubtitleCue {
  readonly beatId: string;
  readonly beatIndex: number;
  readonly totalBeats: number;
  readonly title: string;
  readonly location: string;
  readonly startMs: number;
  readonly endMs: number;
  readonly turns: readonly BroadcastSpeakerTurn[];
  readonly narration: string;
  readonly audioDescription: string;
  readonly chimeNoteCount: 0 | 2;
  readonly visualOverlay: BroadcastVisualOverlay;
  readonly cameraMotion: BroadcastCameraMotion;
  readonly effectiveMotion: BroadcastCameraMotion;
  readonly cameraSweepEnabled: boolean;
  readonly cameraShakeEnabled: boolean;
  readonly silentPlayParity: true;
}

export interface BroadcastTranscriptEntry {
  readonly beatId: string;
  readonly index: number;
  readonly startMs: number;
  readonly endMs: number;
  readonly title: string;
  readonly location: string;
  readonly narration: string;
  readonly turns: readonly BroadcastSpeakerTurn[];
  readonly audioDescription: string;
  readonly audioCueIds: readonly string[];
  readonly chimeNoteCount: 0 | 2;
  readonly segment: BroadcastBeatSegment;
}

export interface BroadcastTranscript {
  readonly broadcastId: CampaignBroadcastId;
  readonly commandId: CampaignCommandId;
  readonly title: string;
  readonly subtitle: string;
  readonly horizonState: BroadcastHorizonState;
  readonly perspectiveLabel: string;
  readonly totalDurationMs: number;
  readonly signalInterrupted: boolean;
  readonly voteDelivered: boolean;
  readonly entries: readonly BroadcastTranscriptEntry[];
  readonly briefing: BroadcastBriefingRecord;
}

export type BroadcastPlaybackStatus = 'idle' | 'playing' | 'paused' | 'completed' | 'skipped' | 'interrupted';

export type BroadcastPlaybackMode = 'live' | 'replay';

export type BroadcastResolutionKind = 'completed' | 'skipped' | 'interrupted';

export interface BroadcastOrderDispatchRecord {
  readonly orderKey: string;
  readonly broadcastId: CampaignBroadcastId;
  readonly commandId: CampaignCommandId;
  readonly orderId: string;
  readonly objectiveId?: string;
  readonly issuer: string;
  readonly summary: string;
  readonly coord?: SurveyGridCoord;
  readonly dispatchedVia: 'playback' | 'skip' | 'seek';
  readonly dispatchSeq: number;
}

export interface BroadcastPlaybackReceipt {
  readonly broadcastId: CampaignBroadcastId;
  readonly commandId: CampaignCommandId;
  readonly completedCount: number;
  readonly skippedCount: number;
  readonly interruptedCount: number;
  readonly replayCount: number;
  readonly lastResolution: BroadcastResolutionKind;
  readonly voteDelivered: boolean;
}

/** Structural host interface satisfied directly by CampaignScenarioEngine. */
export interface BroadcastScenarioClockHost {
  readonly simTick: number;
  readonly simSec: number;
  readonly briefingPaused: boolean;
  setBriefingPaused(paused: boolean, reason?: string): void;
  readonly bus?: CampaignEventBus;
  fireTrigger?(triggerId: string): boolean;
  grantOneTimeReward?(rewardId: string, source?: string): { readonly granted: boolean; readonly alreadyPaid: boolean };
}

export interface BroadcastPlayerOptions {
  readonly defaultCommandId?: CampaignCommandId;
  readonly reducedMotion?: boolean;
  readonly subtitlesEnabled?: boolean;
  readonly audioDescriptionsEnabled?: boolean;
  readonly scenarioHost?: BroadcastScenarioClockHost | null;
  readonly onDispatchOrder?: (record: BroadcastOrderDispatchRecord) => void;
  readonly onAudioCue?: (cueIds: readonly string[], beat: BroadcastBeatDef) => void;
}

export interface BroadcastPlayOptions extends BroadcastStageResolutionOptions {
  readonly commandId?: CampaignCommandId;
  readonly mode?: BroadcastPlaybackMode;
  readonly pauseScenarioClock?: boolean;
  readonly reason?: string;
}

export interface BroadcastPlaybackState {
  readonly status: BroadcastPlaybackStatus;
  readonly mode: BroadcastPlaybackMode;
  readonly script: ResolvedBroadcastScript | null;
  readonly currentBeatIndex: number;
  readonly currentBeat: BroadcastBeatDef | null;
  readonly activeSubtitle: BroadcastSubtitleCue | null;
  readonly elapsedMs: number;
  readonly totalDurationMs: number;
  readonly progressRatio: number;
  readonly reducedMotion: boolean;
  readonly subtitlesEnabled: boolean;
  readonly audioDescriptionsEnabled: boolean;
  readonly holdingScenarioPause: boolean;
  readonly dispatchedOrderCount: number;
  readonly blockedDuplicateDispatchCount: number;
}

export type BroadcastPlayerEvent =
  | {
      readonly kind: 'playback.started';
      readonly broadcastId: CampaignBroadcastId;
      readonly commandId: CampaignCommandId;
      readonly mode: BroadcastPlaybackMode;
      readonly reducedMotion: boolean;
    }
  | {
      readonly kind: 'playback.beat_changed';
      readonly broadcastId: CampaignBroadcastId;
      readonly beatId: string;
      readonly beatIndex: number;
      readonly audioCueIds: readonly string[];
    }
  | {
      readonly kind: 'playback.paused';
      readonly broadcastId: CampaignBroadcastId;
      readonly elapsedMs: number;
      readonly beatIndex: number;
    }
  | {
      readonly kind: 'playback.resumed';
      readonly broadcastId: CampaignBroadcastId;
      readonly elapsedMs: number;
      readonly beatIndex: number;
    }
  | {
      readonly kind: 'playback.skipped';
      readonly broadcastId: CampaignBroadcastId;
      readonly commandId: CampaignCommandId;
      readonly mode: BroadcastPlaybackMode;
    }
  | {
      readonly kind: 'playback.completed';
      readonly broadcastId: CampaignBroadcastId;
      readonly commandId: CampaignCommandId;
      readonly mode: BroadcastPlaybackMode;
    }
  | {
      readonly kind: 'playback.interrupted';
      readonly broadcastId: CampaignBroadcastId;
      readonly commandId: CampaignCommandId;
      readonly requiredSpireStage: 3;
    }
  | {
      readonly kind: 'briefing.recorded';
      readonly broadcastId: CampaignBroadcastId;
      readonly commandId: CampaignCommandId;
      readonly resolution: BroadcastResolutionKind;
      readonly briefing: BroadcastBriefingRecord;
    }
  | {
      readonly kind: 'order.dispatched';
      readonly record: BroadcastOrderDispatchRecord;
    }
  | {
      readonly kind: 'order.duplicate_blocked';
      readonly orderKey: string;
      readonly broadcastId: CampaignBroadcastId;
      readonly commandId: CampaignCommandId;
      readonly orderId: string;
      readonly reason: 'already_dispatched' | 'replay_mode';
    };

export interface BroadcastPlayerSnapshot {
  readonly schemaVersion: typeof CAMPAIGN_BROADCAST_PLAYER_SCHEMA_VERSION;
  readonly defaultCommandId: CampaignCommandId;
  readonly reducedMotion: boolean;
  readonly subtitlesEnabled: boolean;
  readonly audioDescriptionsEnabled: boolean;
  readonly dispatchedOrderKeys: readonly string[];
  readonly dispatchedBroadcastKeys: readonly string[];
  readonly dispatchHistory: readonly BroadcastOrderDispatchRecord[];
  readonly blockedDuplicateDispatchCount: number;
  readonly briefingBook: readonly BroadcastBriefingRecord[];
  readonly receipts: readonly BroadcastPlaybackReceipt[];
}

export interface BroadcastValidationIssue {
  readonly code:
    | 'MISSING_BROADCAST'
    | 'FORBIDDEN_HORIZON'
    | 'FORBIDDEN_VISUAL_TAG'
    | 'EARLY_THIRD_NOTE'
    | 'INVALID_BEAT_DURATION'
    | 'MISSING_AUDIO_DESCRIPTION'
    | 'MISSING_BRIEFING_CONTENT'
    | 'B2_FIRST_PERSPECTIVE_MISMATCH'
    | 'AURELIA_DELAYED_VOTE_VIOLATION';
  readonly subject: string;
  readonly message: string;
}

export interface BroadcastValidationReport {
  readonly ok: boolean;
  readonly issues: readonly BroadcastValidationIssue[];
  readonly checkedScripts: number;
  readonly checkedBeats: number;
}
