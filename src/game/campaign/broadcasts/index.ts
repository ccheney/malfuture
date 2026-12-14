/**
 * Public facade for MALFUTURE · The Last District staged opening film and
 * three public broadcasts (#343).
 */

export {
  CAMPAIGN_BROADCAST_PLAYER_SCHEMA_VERSION,
  FORBIDDEN_BROADCAST_HORIZON_STATES,
  FORBIDDEN_EARLY_CHIME_CUE_ID,
  FORBIDDEN_PRE_FRACTURE_VISUAL_TAGS,
  type BroadcastBeatDef,
  type BroadcastBeatSegment,
  type BroadcastBriefingRecord,
  type BroadcastCameraMotion,
  type BroadcastHorizonState,
  type BroadcastKnownAddress,
  type BroadcastMandatoryClue,
  type BroadcastOrderDispatchRecord,
  type BroadcastOrderSpec,
  type BroadcastPerspectiveSummary,
  type BroadcastPlaybackMode,
  type BroadcastPlaybackReceipt,
  type BroadcastPlaybackState,
  type BroadcastPlaybackStatus,
  type BroadcastPlayOptions,
  type BroadcastPlayerEvent,
  type BroadcastPlayerOptions,
  type BroadcastPlayerSnapshot,
  type BroadcastReducedMotionPresentation,
  type BroadcastResolutionKind,
  type BroadcastScenarioClockHost,
  type BroadcastSpeakerTurn,
  type BroadcastStageResolutionOptions,
  type BroadcastSubtitleCue,
  type BroadcastTiming,
  type BroadcastTranscript,
  type BroadcastTranscriptEntry,
  type BroadcastValidationIssue,
  type BroadcastValidationReport,
  type BroadcastVisualOverlay,
  type ResolvedBroadcastScript,
} from './types.js';

export {
  COMMAND_BROADCAST_PERSPECTIVES,
  STAGED_BROADCAST_META,
  resolveBroadcastScript,
  validateStagedBroadcasts,
} from './scripts.js';

export {
  CampaignBroadcastPlayer,
  buildBroadcastTranscript,
  buildSubtitleCueForBeat,
  computeBeatTimeBounds,
  formatBroadcastTimestamp,
  formatBroadcastTranscriptText,
  makeBroadcastOrderKey,
} from './player.js';
