/**
 * Campaign Audio Architecture Contracts (#328).
 * Pure types, loudness/concurrency budgets, spatial visibility rules (aligned with
 * docs/battlefield-audio.md and docs/campaign/operations/field-guide.md), and
 * strict Fracture-only gating for the three-note departure chime.
 */

export const CAMPAIGN_COMMANDS = ['ironbloom', 'glassbone', 'chitin', 'aurelia', 'rustborn'] as const;
export type CampaignCommandId = (typeof CAMPAIGN_COMMANDS)[number];

export const BROADCAST_SCENE_IDS = [
  'opening-film',
  'broadcast-1-missing-note',
  'broadcast-2-after-four',
  'broadcast-3-public-hearing',
] as const;
export type BroadcastSceneId = (typeof BROADCAST_SCENE_IDS)[number];

export const TRANSFER_SCENE_IDS = [
  'transfer-0410-glassbone-to-chitin',
  'transfer-0419-chitin-to-rustborn',
  'transfer-0431-rustborn-to-aurelia',
  'transfer-0446-aurelia-to-ironbloom',
  'transfer-0455-ironbloom-to-joint-yard',
] as const;
export type TransferSceneId = (typeof TRANSFER_SCENE_IDS)[number];

export const TRANSITION_SCENE_IDS = [
  'transition-campaign-desk',
  'transition-mission-to-home',
  'transition-briefing-to-street',
] as const;
export type TransitionSceneId = (typeof TRANSITION_SCENE_IDS)[number];

export const SHARED_ENDING_SCENE_ID = 'the-fracture-last-lift' as const;
export type SharedEndingSceneId = typeof SHARED_ENDING_SCENE_ID;

export type CampaignSceneKind =
  | 'opening_film'
  | 'broadcast'
  | 'mission'
  | 'home'
  | 'home_visit'
  | 'transfer'
  | 'transition'
  | 'fracture_ending'
  | 'closing';

export type CampaignAudioCategory = 'score' | 'sfx' | 'ambience' | 'chime' | 'voice';
export type CampaignAudioSource = 'existing' | 'suno_mcp' | 'elevenlabs_mcp';
export type CampaignCommissionIssue = '#328' | '#346' | '#347' | '#348';

/**
 * Fog-of-War and sight-discipline routing rules (field-guide.md "Who saw what" &
 * docs/battlefield-audio.md):
 * - sight_required: plays only with active allied vision on the source; never leaks hidden units/props.
 * - explored_muffled: broad L/C/R muffled texture on explored-but-dark tiles (<92 wu), no unit ID.
 * - shroud_diffuse: centered low-pass bed on unexplored black terrain (<56 wu), no direction or identity.
 * - public_broadcast: district-wide radio, tannoy, or station bell; describes district events, never hidden squads.
 * - ui_global: underscore music, cutscene audio, or desk UI feedback independent of tactical fog.
 */
export type SpatialVisibilityRule =
  | 'sight_required'
  | 'explored_muffled'
  | 'shroud_diffuse'
  | 'public_broadcast'
  | 'ui_global';

export type ConcurrencyGroup =
  | 'score_deck'
  | 'ambience_bed'
  | 'ambience_oneshot'
  | 'chime_solo'
  | 'voice_queue'
  | 'sfx_world'
  | 'sfx_ui'
  | 'transfer_relay';

export type ChimeUnlockGate = 'campaign_open' | 'fracture_only';
export type ChimePerspective = CampaignCommandId | 'open_air_fracture';

export interface DepartureChimeSpec {
  readonly noteCount: 2 | 3;
  readonly unlockGate: ChimeUnlockGate;
  readonly perspective: ChimePerspective;
  readonly pitchesHz: readonly number[];
  readonly acousticTreatment: string;
}

export interface CampaignAudioCue {
  readonly cueId: string;
  readonly label: string;
  readonly category: CampaignAudioCategory;
  readonly source: CampaignAudioSource;
  readonly commissionIssue: CampaignCommissionIssue | null;
  readonly sourceId: string;
  readonly packagedPath: string | null;
  readonly spatialVisibility: SpatialVisibilityRule;
  readonly captionFallback: string;
  readonly targetLufs: number;
  readonly truePeakMaxDbfs: number;
  readonly minIntervalSec: number;
  readonly concurrencyGroup: ConcurrencyGroup;
  readonly maxConcurrent: number;
  readonly duckingPriority: 1 | 2 | 3 | 4 | 5;
  readonly chime?: DepartureChimeSpec;
  readonly drivingPassages: readonly string[];
  readonly sceneIds: readonly string[];
}

export interface CampaignAudioScene {
  readonly sceneId: string;
  readonly kind: CampaignSceneKind;
  readonly command: CampaignCommandId | null;
  readonly title: string;
  readonly docPath: string;
  readonly allowThreeNoteChime: boolean;
  readonly cueIds: readonly string[];
  readonly notes: string;
}

export interface LoudnessRangeBudget {
  readonly minLufs: number;
  readonly maxLufs: number;
  readonly truePeakCeilingDbfs: number;
}

export const CATEGORY_LOUDNESS_BUDGETS: Readonly<Record<CampaignAudioCategory, LoudnessRangeBudget>> = {
  score: { minLufs: -22.0, maxLufs: -15.0, truePeakCeilingDbfs: -1.0 },
  ambience: { minLufs: -30.0, maxLufs: -18.0, truePeakCeilingDbfs: -1.5 },
  sfx: { minLufs: -24.0, maxLufs: -14.0, truePeakCeilingDbfs: -1.0 },
  chime: { minLufs: -21.0, maxLufs: -14.0, truePeakCeilingDbfs: -1.0 },
  voice: { minLufs: -19.0, maxLufs: -14.0, truePeakCeilingDbfs: -1.0 },
};

/** Hard concurrency ceilings aligned with AudioEngine (12 SFX voices) and AmbienceEngine (4..6 beds). */
export const CONCURRENCY_GROUP_CEILINGS: Readonly<Record<ConcurrencyGroup, number>> = {
  score_deck: 2,
  ambience_bed: 5,
  ambience_oneshot: 2,
  chime_solo: 1,
  voice_queue: 1,
  sfx_world: 4,
  sfx_ui: 2,
  transfer_relay: 1,
};

/** Dynamic EQ & ducking contract mirroring docs/battlefield-audio.md mix priorities. */
export const CAMPAIGN_MIX_DUCKING_CONTRACT = {
  speechDucksSfxNotchHz: 2700,
  speechDucksMusicNotchHz: 2350,
  chimeDucksMusicDb: -5.5,
  chimeDucksStreetBedDb: -2.5,
  ambienceHighPassHz: 70,
  silentPlayRequiresCaptions: true,
} as const;

export interface AudioValidationIssue {
  readonly code:
    | 'DUPLICATE_CUE_ID'
    | 'DUPLICATE_SCENE_ID'
    | 'UNKNOWN_SCENE_CUE'
    | 'UNREFERENCED_CUE'
    | 'MISSING_PACKAGED_FILE'
    | 'MISSING_PROVENANCE_ID'
    | 'EMPTY_CAPTION'
    | 'LOUDNESS_OUT_OF_BUDGET'
    | 'CONCURRENCY_OVER_CEILING'
    | 'THREE_NOTE_CHIME_LEAK'
    | 'MISSING_FACTION_CHIME'
    | 'MISSING_REQUIRED_SCENE'
    | 'SPATIAL_SIGHT_VIOLATION';
  readonly subject: string;
  readonly message: string;
}

export interface AudioValidationReport {
  readonly ok: boolean;
  readonly issues: readonly AudioValidationIssue[];
  readonly stats: {
    readonly totalCues: number;
    readonly existingCues: number;
    readonly auditionCues: number;
    readonly commissionCues: number;
    readonly totalScenes: number;
  };
}
