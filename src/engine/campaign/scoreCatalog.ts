/**
 * Campaign Score Catalog, Named Library Audit & Mix-Role Profiles (#346).
 * Pure browser- and offline-safe registry pairing all 11 Suno MCP campaign score tracks
 * (`assets/music/campaign/*.mp3`) with the 46 audited existing library tracks (`assets/music/*.mp3`)
 * across all 5 commands, all 5 core mix roles (briefing, battle, quiet, handoff, aftermath),
 * opening film, and the Fracture-only three-note chime resolution.
 */
import { resolveAssetUrl } from '../assetUrl.js';
import { CAMPAIGN_AUDIO_SCENE_MAP } from './audioCueSheet.js';
import {
  CAMPAIGN_COMMANDS,
  CATEGORY_LOUDNESS_BUDGETS,
  SHARED_ENDING_SCENE_ID,
  type CampaignCommandId,
  type ChimeUnlockGate,
} from './audioTypes.js';

export const CAMPAIGN_SCORE_MIX_ROLES = [
  'opening',
  'briefing',
  'quiet',
  'battle',
  'handoff',
  'fracture',
  'aftermath',
] as const;
export type CampaignScoreMixRole = (typeof CAMPAIGN_SCORE_MIX_ROLES)[number];

export const CORE_CAMPAIGN_MIX_ROLES = ['briefing', 'battle', 'quiet', 'handoff', 'aftermath'] as const;
export type CoreCampaignMixRole = (typeof CORE_CAMPAIGN_MIX_ROLES)[number];

export type CampaignScoreSourceKind = 'campaign_suno_mcp' | 'library_existing';

export interface CampaignScoreTrackSpec {
  readonly id: string;
  readonly cueId: string;
  readonly title: string;
  readonly assetPath: string;
  readonly mixRole: CampaignScoreMixRole;
  readonly secondaryRoles: readonly CampaignScoreMixRole[];
  readonly command: CampaignCommandId | null;
  readonly unlockGate: ChimeUnlockGate;
  readonly containsCompleteThreeNoteChime: boolean;
  readonly sourceId: string;
  readonly winningClipId: string;
  readonly rejectedSiblingIds: readonly string[];
  readonly model: 'v6';
  readonly downloadCreditSpent: 0 | 1;
  readonly bpm: number;
  readonly key: string;
  readonly mood: string;
  readonly durationSec: number;
  readonly integratedLufs: number;
  readonly truePeakDbfs: number;
  readonly transitionNotes: string;
  readonly captionFallback: string;
}

export interface LibraryTrackAuditRecord {
  readonly id: string;
  readonly title: string;
  readonly assetPath: string;
  readonly bpm: number;
  readonly mood: 'ambient' | 'battle' | 'cataclysm';
  readonly beatless: boolean;
  readonly measuredDurationSec: number;
  readonly measuredLufs: number;
  readonly measuredTruePeakDbfs: number;
  readonly playbackGainTrimDb: number;
  readonly defaultMixRole: CampaignScoreMixRole;
  readonly scenes: readonly string[];
  readonly auditStatus: 'within_budget' | 'runtime_trim_applied';
}

export interface LibraryStingerAuditRecord {
  readonly id: string;
  readonly title: string;
  readonly assetPath: string;
  readonly measuredDurationSec: number;
  readonly measuredLufs: number;
  readonly measuredTruePeakDbfs: number;
}

export interface CommandRoleMixSlot {
  readonly primaryTrackId: string;
  readonly alternateTrackIds: readonly string[];
}

export type CommandScoreMixProfile = Readonly<Record<CampaignScoreMixRole, CommandRoleMixSlot>>;

export interface ScoreTransitionRule {
  readonly from: CampaignScoreMixRole | '*';
  readonly to: CampaignScoreMixRole;
  readonly crossfadeSec: number;
  readonly curve: 'equal_power' | 'breath_cut' | 'quick_fade';
  readonly notes: string;
}

export interface ResolvedScoreTrack {
  readonly id: string;
  readonly title: string;
  readonly sourceKind: CampaignScoreSourceKind;
  readonly assetPath: string;
  readonly url: string;
  readonly bpm: number;
  readonly key: string;
  readonly mood: string;
  readonly durationSec: number;
  readonly integratedLufs: number;
  readonly truePeakDbfs: number;
  readonly playbackGainTrimDb: number;
  readonly unlockGate: ChimeUnlockGate;
  readonly containsCompleteThreeNoteChime: boolean;
  readonly mixRole: CampaignScoreMixRole;
  readonly captionFallback: string;
}

export interface CampaignScoreValidationIssue {
  readonly code:
    | 'MISSING_FILE'
    | 'INVALID_PROVENANCE'
    | 'LOUDNESS_OUT_OF_RANGE'
    | 'TRUE_PEAK_EXCEEDED'
    | 'THREE_NOTE_CHIME_LEAK'
    | 'MISSING_MIX_ROLE'
    | 'UNKNOWN_PROFILE_TRACK'
    | 'REMOTE_URL_LEAK';
  readonly subject: string;
  readonly message: string;
}

export interface CampaignScoreValidationReport {
  readonly ok: boolean;
  readonly issues: readonly CampaignScoreValidationIssue[];
  readonly stats: {
    readonly campaignTracks: number;
    readonly auditedLibraryTracks: number;
    readonly auditedLibraryStingers: number;
    readonly trimmedLibraryTracks: number;
    readonly commandsCovered: number;
    readonly fractureOnlyScoreTracks: number;
  };
}

/** Suno MCP download credit ledger for #346 (18 starting, 10 spent, 8 reserved). */
export const CAMPAIGN_SCORE_CREDIT_LEDGER = {
  startingDownloadCredits: 18,
  downloadCreditsSpent: 10,
  downloadCreditsRemaining: 8,
  reused328ClipId: '4dc9c2b4-c98e-4238-925c-92e6979d92e0',
  maxAllowedDownloads: 10,
} as const;

type CampaignTrackTuple = readonly [
  id: string,
  cueId: string,
  title: string,
  mixRole: CampaignScoreMixRole,
  secondaryRoles: readonly CampaignScoreMixRole[],
  command: CampaignCommandId | null,
  unlockGate: ChimeUnlockGate,
  containsCompleteThreeNoteChime: boolean,
  winningClipId: string,
  rejectedSiblingIds: readonly string[],
  downloadCreditSpent: 0 | 1,
  bpm: number,
  key: string,
  mood: string,
  durationSec: number,
  integratedLufs: number,
  truePeakDbfs: number,
  transitionNotes: string,
  captionFallback: string,
];

const CAMPAIGN_TRACK_ROWS: readonly CampaignTrackTuple[] = [
  [
    'vesper-opening-nine',
    'comm:score:vesper-opening-nine',
    'Vesper Opening & Number Nine',
    'opening',
    ['briefing'],
    null,
    'campaign_open',
    false,
    '4dc9c2b4-c98e-4238-925c-92e6979d92e0',
    ['78934e48-eadd-432e-823b-ba9b7b676fa9'],
    0,
    85.0,
    'C minor',
    'intact harbor morning decaying into flooded hush',
    60.45,
    -17.4,
    -6.1,
    'Opens intact Vesper film; 1.8s equal-power crossfade to briefing or 0.15s quick-fade on skip.',
    'Score: warm harbor morning opening theme decaying into flooded hush as the Number Nine returns.',
  ],
  [
    'ironbloom-hall-march',
    'comm:score:ironbloom-hall-march',
    'Three-Hall Union March',
    'battle',
    [],
    'ironbloom',
    'campaign_open',
    false,
    '51f7b126-ea35-4856-b9f3-7beb4e23fe02',
    ['6140faf9-4f18-4fe5-8928-c36bc7eca23e'],
    1,
    114.5,
    'C minor',
    'additive industrial union battle march',
    94.46,
    -16.4,
    -3.8,
    '1.2s sharp-rise crossfade from ironbloom-band-loop or quiet-foundry; 2.4s calm-release post-battle.',
    'Score: additive union march gaining foundry stomp, kettle drums, brass, and xylophone across three halls.',
  ],
  [
    'ironbloom-band-loop',
    'comm:score:ironbloom-band-loop',
    'Time Office Machine Loop',
    'briefing',
    ['quiet'],
    'ironbloom',
    'campaign_open',
    false,
    '5063827b-d96b-4419-b4bf-12c4ff74ebdb',
    ['3feb771e-a588-4b51-8405-6b092263040f'],
    1,
    91.8,
    'C minor',
    'four-beat mechanical workyard groove',
    74.24,
    -17.8,
    -5.5,
    'Loops cleanly in Time Office briefing and band practice; 2.0s crossfade into quiet-foundry.',
    'Score: four-beat mechanical phrase built from kiln shutter, clock punch, steam kettle, and steel plates.',
  ],
  [
    'glassbone-dema-sol-club',
    'comm:score:glassbone-dema-sol-club',
    'Study for Two Railings (Dema Sol)',
    'briefing',
    ['quiet'],
    'glassbone',
    'campaign_open',
    false,
    'd403fa89-877a-4605-a110-a236a9ab3c26',
    ['c4787aa0-ec17-4048-b4d8-23e254b4d7e9'],
    1,
    115.0,
    'C minor',
    'nocturnal Blackout Megaplex dub pulse',
    74.8,
    -17.9,
    -6.5,
    'Shares 112-115 BPM groove with glassbone-resonance for tight 1.2s battle crossfades.',
    'Score: nocturnal Dema Sol club record with ceramic railing arpeggios and muted neon rain chords.',
  ],
  [
    'glassbone-piano-lesson',
    'comm:score:glassbone-piano-lesson',
    'Pell Keyboard Lesson',
    'aftermath',
    ['quiet'],
    'glassbone',
    'campaign_open',
    false,
    '21a1b013-d563-4374-9d35-e7bcb2025289',
    ['51325ceb-326d-4da8-b671-9fecf0dc6741'],
    1,
    70.2,
    'Eb major',
    'intimate solo keyboard aftermath epilogue',
    78.27,
    -18.4,
    -5.5,
    '3.0s slow orbital dissolve from fracture-containment-coda into Glassbone post-Fracture epilogue.',
    'Score: solo portable keyboard practicing a tender scale in a quiet empty office after the Fracture.',
  ],
  [
    'chitin-heartbeat-swallow',
    'comm:score:chitin-heartbeat-swallow',
    'Great Body Sub-Bass Heartbeat',
    'battle',
    [],
    'chitin',
    'campaign_open',
    false,
    '336be9fc-14ee-4ce6-8929-d19ed2cfdcec',
    ['9b19f07f-3d31-4955-90bf-b748cc551721'],
    1,
    90.0,
    'C minor',
    'subterranean living-creature battle tension',
    93.66,
    -16.4,
    -4.2,
    '1.2s low-end swell from spore-canopy into salt-atoll molt defense; 2.4s release.',
    'Score: colossal subterranean heartbeat rising beneath dark strings until it swallows the battle mix.',
  ],
  [
    'chitin-sea-song-spoons',
    'comm:score:chitin-sea-song-spoons',
    'Mine Camp Sea Song & Keeper Intervals',
    'quiet',
    ['briefing'],
    'chitin',
    'campaign_open',
    false,
    'ea5e0a7d-c6d7-466c-b992-aa2b4c4771c6',
    [
      '6e6552a7-ae7c-4992-8e6b-ce0c67573dca',
      'a65690a3-a369-4ad6-a5a8-7a7285d6831b',
      'e441ff37-94a1-47ff-9f82-651ca29f1fd7',
    ],
    1,
    74.4,
    'C minor',
    'subterranean folk lullaby with spoon taps and clay pipes',
    77.85,
    -17.9,
    -4.4,
    '2.0s equal-power crossfade with spore-canopy across Chitin home visits and M6 shelter beats.',
    'Score: quiet mine-camp sea song tapped with metal spoons over warm cello drone and clay pipe intervals.',
  ],
  [
    'aurelia-company-hymn',
    'comm:score:aurelia-company-hymn',
    'Aurelia Two-Octave Company Hymn',
    'briefing',
    ['quiet'],
    'aurelia',
    'campaign_open',
    false,
    '3c5a30af-c677-4e1e-a198-e9320715edad',
    ['86711a8c-a828-4cec-a31a-e18eab6b9727'],
    1,
    72.6,
    'C major',
    'ceremonial two-octave corporate chamber hymn',
    84.41,
    -17.9,
    -6.6,
    '2.0s crossfade into solitude-tower or 1.2s rise into aurelia-citadel.',
    'Score: austere two-octave Aurelia company hymn rising from muffled harbor water into crisp chamber brass.',
  ],
  [
    'rustborn-dance-printer',
    'comm:score:rustborn-dance-printer',
    'Impact Printer Dance Cadence',
    'battle',
    ['briefing'],
    'rustborn',
    'campaign_open',
    false,
    '19dfba08-cf78-48f8-8f03-cab70bf57a99',
    ['f0afa903-1037-4843-a08e-5ce4bf82a44f'],
    1,
    118.0,
    'C minor',
    'gritty mechanical impact-printer road funk',
    84.3,
    -16.3,
    -5.0,
    '118 BPM tempo-locks cleanly into day12-core-relay (117.3 BPM) over a 1.0s handoff crossfade.',
    'Score: rhythmic deed-office impact printer clicks accelerating into a gritty desert highway funk groove.',
  ],
  [
    'day12-core-relay',
    'score:campaign:day12-core-relay',
    'Day Twelve Five-Command Relay',
    'handoff',
    [],
    null,
    'campaign_open',
    false,
    '72835eb6-70c9-4902-9fdc-a6024afd62bd',
    ['d8597c95-0641-49b3-a9dc-49446d84dde3'],
    1,
    117.3,
    'C minor',
    'urgent five-command dawn Core handoff relay',
    94.96,
    -16.8,
    -4.6,
    'Unifies all five Day-12 Core handoff transfers (04:10-05:02); exits via 0.35s breath-cut into Fracture.',
    'Score: urgent five-command dawn relay pulse with unresolved harmonic tension under live handoff radios.',
  ],
  [
    'fracture-containment-coda',
    'comm:score:fracture-containment-coda',
    'How To Carry A Sun (Fracture Coda)',
    'fracture',
    [],
    null,
    'fracture_only',
    true,
    '546a5114-c2da-4194-a684-ed108ca51d1f',
    ['e1bfb18b-69a7-439e-b4a9-fa5a79712b68'],
    1,
    76.0,
    'C major',
    'luminous open-orbit post-Fracture resolution with resonant chime',
    100.0,
    -16.9,
    -4.1,
    'FRACTURE ONLY. Enters after 0.35s breath-cut at the third note; 3.0s dissolve into command aftermath.',
    'Score: open-orbit Fracture coda with the first complete resonant three-note chime ringout above broken Vesper.',
  ],
];

export const CAMPAIGN_SCORE_TRACKS: readonly CampaignScoreTrackSpec[] = CAMPAIGN_TRACK_ROWS.map(
  ([
    id,
    cueId,
    title,
    mixRole,
    secondaryRoles,
    command,
    unlockGate,
    containsCompleteThreeNoteChime,
    winningClipId,
    rejectedSiblingIds,
    downloadCreditSpent,
    bpm,
    key,
    mood,
    durationSec,
    integratedLufs,
    truePeakDbfs,
    transitionNotes,
    captionFallback,
  ]) => ({
    id,
    cueId,
    title,
    assetPath: `./assets/music/campaign/${id}.mp3`,
    mixRole,
    secondaryRoles,
    command,
    unlockGate,
    containsCompleteThreeNoteChime,
    sourceId: `suno:${winningClipId}`,
    winningClipId,
    rejectedSiblingIds,
    model: 'v6' as const,
    downloadCreditSpent,
    bpm,
    key,
    mood,
    durationSec,
    integratedLufs,
    truePeakDbfs,
    transitionNotes,
    captionFallback,
  })
);

export const CAMPAIGN_SCORE_TRACK_MAP: ReadonlyMap<string, CampaignScoreTrackSpec> = new Map(
  CAMPAIGN_SCORE_TRACKS.map((t) => [t.id, t])
);

type LibraryAuditTuple = readonly [
  id: string,
  title: string,
  bpm: number,
  mood: 'ambient' | 'battle' | 'cataclysm',
  beatless: boolean,
  durationSec: number,
  lufs: number,
  truePeakDbfs: number,
  trimDb: number,
  defaultMixRole: CampaignScoreMixRole,
  scenes: readonly string[],
];

/** Complete programmatic audit of all 46 named library tracks cited in docs/campaign/audio-cue-sheet.md. */
const NAMED_LIBRARY_ROWS: readonly LibraryAuditTuple[] = [
  ['acid-harbor', 'Acid Harbor', 92, 'battle', false, 199.96, -13.1, -3.2, -3.4, 'battle', ['ironbloom-06']],
  ['acid-tempest', 'Acid Tempest', 152, 'cataclysm', false, 164.56, -14.3, -3.7, -2.2, 'battle', ['chitin-06']],
  ['amber-relay', 'Amber Relay', 94, 'ambient', false, 193.96, -14.0, -3.8, -2.5, 'briefing', ['aurelia-04']],
  ['aurelia-citadel', 'Aurelia Citadel', 108, 'battle', false, 180.0, -12.5, -0.1, -4.0, 'battle', ['aurelia-09']],
  [
    'azure-overpass',
    'Azure Overpass',
    58,
    'ambient',
    true,
    202.8,
    -16.1,
    -5.1,
    0,
    'quiet',
    ['glassbone-home', 'glassbone-visit-1', 'glassbone-visit-3'],
  ],
  [
    'bioluminescent-tide',
    'Bioluminescent Tide',
    80,
    'ambient',
    false,
    164.96,
    -15.7,
    -4.8,
    0,
    'briefing',
    ['chitin-02'],
  ],
  [
    'blast-plate-advance',
    'Blast-Plate Advance',
    130,
    'battle',
    false,
    185.2,
    -15.2,
    -4.4,
    -1.3,
    'battle',
    ['ironbloom-07'],
  ],
  ['causeway-neon', 'Causeway Neon', 102, 'battle', false, 189.96, -14.0, -4.5, -2.5, 'battle', ['rustborn-04']],
  ['chitin-stampede', 'Chitin Stampede', 144, 'battle', false, 187.16, -14.1, -2.6, -2.4, 'battle', ['chitin-05']],
  [
    'citadel-vespers',
    'Citadel Vespers',
    74,
    'ambient',
    false,
    165.6,
    -15.6,
    -4.4,
    0,
    'briefing',
    ['broadcast-3-public-hearing', 'ironbloom-09'],
  ],
  ['cobalt-drizzle', 'Cobalt Drizzle', 60, 'ambient', true, 198.36, -16.3, -4.2, 0, 'quiet', ['glassbone-01']],
  ['copper-horizon', 'Copper Horizon', 56, 'ambient', true, 204.8, -15.5, -4.6, 0, 'quiet', ['rustborn-06']],
  ['core-extraction', 'Core Extraction', 154, 'cataclysm', false, 164.24, -14.8, -3.5, -1.7, 'battle', ['chitin-09']],
  [
    'ghost-frequency',
    'Ghost Frequency',
    78,
    'ambient',
    false,
    203.2,
    -16.4,
    -4.5,
    0,
    'briefing',
    ['broadcast-2-after-four', 'glassbone-07'],
  ],
  [
    'glass-atrium',
    'Glass Atrium',
    60,
    'ambient',
    true,
    202.8,
    -16.1,
    -4.9,
    0,
    'quiet',
    ['glassbone-02', 'glassbone-closing'],
  ],
  [
    'glassbone-resonance',
    'Glassbone Resonance',
    112,
    'battle',
    false,
    153.6,
    -15.0,
    -4.7,
    -1.5,
    'battle',
    ['glassbone-home', 'glassbone-visit-2'],
  ],
  ['halcyon-foundry', 'Halcyon Foundry', 90, 'ambient', false, 165.0, -16.3, -4.4, 0, 'briefing', ['ironbloom-02']],
  ['iron-juggernaut', 'Iron Juggernaut', 142, 'cataclysm', false, 164.6, -13.8, -3.4, -2.7, 'battle', ['ironbloom-08']],
  [
    'ironbloom-foundry',
    'Ironbloom Foundry',
    98,
    'battle',
    false,
    152.76,
    -13.7,
    -3.0,
    -2.8,
    'battle',
    ['ironbloom-05'],
  ],
  [
    'low-orbit-calm',
    'Low Orbit Calm',
    54,
    'ambient',
    true,
    213.96,
    -16.0,
    -4.4,
    0,
    'quiet',
    ['aurelia-06', 'aurelia-closing', 'the-fracture-last-lift'],
  ],
  ['mycelial-drift', 'Mycelial Drift', 84, 'ambient', false, 182.24, -13.1, -4.0, -3.4, 'briefing', ['chitin-01']],
  ['neon-underpass', 'Neon Underpass', 76, 'ambient', false, 187.92, -16.3, -4.1, 0, 'briefing', ['glassbone-04']],
  ['nomad-convoy', 'Nomad Convoy', 138, 'battle', false, 150.0, -11.1, 0.3, -5.4, 'battle', ['rustborn-08']],
  ['orbital-burn', 'Orbital Burn', 138, 'battle', false, 197.2, -14.6, -2.8, -1.9, 'battle', ['aurelia-06']],
  [
    'overpass-lullaby',
    'Overpass Lullaby',
    76,
    'ambient',
    false,
    165.6,
    -16.1,
    -5.6,
    0,
    'briefing',
    [
      'transition-campaign-desk',
      'ironbloom-home',
      'ironbloom-visit-1',
      'ironbloom-visit-2',
      'ironbloom-visit-3',
      'ironbloom-closing',
    ],
  ],
  ['quiet-foundry', 'Quiet Foundry', 55, 'ambient', true, 208.0, -16.4, -4.2, 0, 'quiet', ['ironbloom-01']],
  [
    'rust-twilight',
    'Rust Twilight',
    56,
    'ambient',
    true,
    188.0,
    -16.5,
    -4.9,
    0,
    'quiet',
    [
      'transition-mission-to-home',
      'rustborn-home',
      'rustborn-visit-1',
      'rustborn-visit-2',
      'rustborn-visit-3',
      'rustborn-09',
      'rustborn-closing',
    ],
  ],
  ['rustbasin-drift', 'Rustbasin Drift', 96, 'ambient', false, 187.96, -14.9, -5.4, -1.6, 'briefing', ['rustborn-01']],
  ['rustwind-relay', 'Rustwind Relay', 84, 'ambient', false, 164.92, -15.8, -5.1, 0, 'briefing', ['rustborn-07']],
  ['scrapyard-siege', 'Scrapyard Siege', 128, 'battle', false, 181.2, -15.6, -5.6, 0, 'battle', ['rustborn-03']],
  [
    'singularity-chase',
    'Singularity Chase',
    152,
    'cataclysm',
    false,
    45.0,
    -11.0,
    0.0,
    -5.5,
    'battle',
    ['glassbone-09'],
  ],
  ['skyline-mist', 'Skyline Mist', 64, 'ambient', true, 204.0, -15.9, -4.6, 0, 'quiet', ['aurelia-08']],
  ['slag-rain', 'Slag Rain', 86, 'ambient', false, 202.0, -13.8, -4.0, -2.7, 'briefing', ['ironbloom-03']],
  [
    'solarpunk-canopy-morning',
    'Canopy Morning',
    100,
    'ambient',
    false,
    149.92,
    -14.3,
    -3.2,
    -2.2,
    'briefing',
    ['aurelia-02'],
  ],
  [
    'solarpunk-equinox-reckoning',
    'Equinox Reckoning',
    144,
    'cataclysm',
    false,
    159.8,
    -15.4,
    -4.3,
    -1.1,
    'battle',
    ['aurelia-07'],
  ],
  [
    'solitude-tower',
    'Solitude Tower',
    62,
    'ambient',
    true,
    219.2,
    -14.7,
    -3.9,
    -1.8,
    'quiet',
    ['aurelia-home', 'aurelia-visit-1', 'aurelia-visit-2', 'aurelia-visit-3'],
  ],
  [
    'spore-canopy',
    'Spore Canopy',
    62,
    'ambient',
    true,
    209.96,
    -16.6,
    -5.1,
    0,
    'quiet',
    [
      'chitin-home',
      'chitin-visit-1',
      'chitin-visit-2',
      'chitin-visit-3',
      'chitin-03',
      'chitin-07',
      'chitin-08',
      'chitin-closing',
    ],
  ],
  [
    'sublevel-haze',
    'Sublevel Haze',
    90,
    'ambient',
    false,
    213.96,
    -14.7,
    -5.2,
    -1.8,
    'briefing',
    ['glassbone-05', 'chitin-04'],
  ],
  ['sunken-garden', 'Sunken Garden', 60, 'ambient', true, 204.0, -15.5, -5.1, 0, 'quiet', ['glassbone-08']],
  [
    'tectonic-fracture',
    'Tectonic Fracture',
    136,
    'cataclysm',
    false,
    164.8,
    -14.4,
    -3.6,
    -2.1,
    'battle',
    ['the-fracture-last-lift'],
  ],
  [
    'theme-frontier-canyon-convoy',
    'Frontier Canyon Convoy',
    122,
    'battle',
    false,
    74.76,
    -16.6,
    -5.4,
    0,
    'battle',
    ['rustborn-05'],
  ],
  [
    'theme-frontier-dust-pulse',
    'Frontier Dust Pulse',
    96,
    'ambient',
    false,
    75.0,
    -16.3,
    -4.2,
    0,
    'briefing',
    ['rustborn-02'],
  ],
  [
    'theme-sunken-harbor-tide',
    'Sunken Harbor Tide',
    92,
    'ambient',
    false,
    74.8,
    -17.3,
    -5.4,
    0,
    'briefing',
    ['glassbone-06', 'aurelia-01'],
  ],
  ['velvet-megaplex', 'Velvet Megaplex', 58, 'ambient', true, 218.0, -16.5, -4.6, 0, 'quiet', ['glassbone-03']],
  [
    'verdigris-transit',
    'Verdigris Transit',
    86,
    'ambient',
    false,
    165.08,
    -15.2,
    -3.7,
    -1.3,
    'briefing',
    ['ironbloom-04', 'aurelia-05'],
  ],
  ['vitrix-wind', 'Vitrix Wind', 60, 'ambient', true, 224.96, -16.4, -4.4, 0, 'quiet', ['aurelia-03']],
];

export const NAMED_LIBRARY_SCORE_AUDIT: readonly LibraryTrackAuditRecord[] = NAMED_LIBRARY_ROWS.map(
  ([
    id,
    title,
    bpm,
    mood,
    beatless,
    measuredDurationSec,
    measuredLufs,
    measuredTruePeakDbfs,
    playbackGainTrimDb,
    defaultMixRole,
    scenes,
  ]) => ({
    id,
    title,
    assetPath: `./assets/music/${id}.mp3`,
    bpm,
    mood,
    beatless,
    measuredDurationSec,
    measuredLufs,
    measuredTruePeakDbfs,
    playbackGainTrimDb,
    defaultMixRole,
    scenes,
    auditStatus: playbackGainTrimDb < 0 ? 'runtime_trim_applied' : 'within_budget',
  })
);

export const NAMED_LIBRARY_SCORE_MAP: ReadonlyMap<string, LibraryTrackAuditRecord> = new Map(
  NAMED_LIBRARY_SCORE_AUDIT.map((r) => [r.id, r])
);

export const NAMED_LIBRARY_STINGER_AUDIT: readonly LibraryStingerAuditRecord[] = [
  {
    id: 'discover-bio-glade',
    title: 'Bio Conservatory Discovery',
    assetPath: './assets/music/stingers/discover-bio-glade.mp3',
    measuredDurationSec: 2.0,
    measuredLufs: -16.3,
    measuredTruePeakDbfs: -5.1,
  },
  {
    id: 'discover-toll-checkpoint',
    title: 'Highway Toll Discovery',
    assetPath: './assets/music/stingers/discover-toll-checkpoint.mp3',
    measuredDurationSec: 2.0,
    measuredLufs: -14.3,
    measuredTruePeakDbfs: -2.6,
  },
  {
    id: 'discover-tunnel-portal',
    title: 'Tunnel & Sluice Discovery',
    assetPath: './assets/music/stingers/discover-tunnel-portal.mp3',
    measuredDurationSec: 2.0,
    measuredLufs: -14.9,
    measuredTruePeakDbfs: -4.7,
  },
];

export const COMMAND_SCORE_MIX_PROFILES: Readonly<Record<CampaignCommandId, CommandScoreMixProfile>> = {
  ironbloom: {
    opening: { primaryTrackId: 'vesper-opening-nine', alternateTrackIds: ['overpass-lullaby'] },
    briefing: { primaryTrackId: 'ironbloom-band-loop', alternateTrackIds: ['overpass-lullaby', 'citadel-vespers'] },
    quiet: { primaryTrackId: 'quiet-foundry', alternateTrackIds: ['overpass-lullaby', 'halcyon-foundry'] },
    battle: {
      primaryTrackId: 'ironbloom-hall-march',
      alternateTrackIds: ['blast-plate-advance', 'ironbloom-foundry', 'iron-juggernaut', 'acid-harbor', 'slag-rain'],
    },
    handoff: { primaryTrackId: 'day12-core-relay', alternateTrackIds: ['citadel-vespers', 'verdigris-transit'] },
    fracture: { primaryTrackId: 'fracture-containment-coda', alternateTrackIds: ['tectonic-fracture'] },
    aftermath: { primaryTrackId: 'overpass-lullaby', alternateTrackIds: ['quiet-foundry', 'low-orbit-calm'] },
  },
  glassbone: {
    opening: { primaryTrackId: 'vesper-opening-nine', alternateTrackIds: ['azure-overpass'] },
    briefing: { primaryTrackId: 'glassbone-dema-sol-club', alternateTrackIds: ['azure-overpass', 'ghost-frequency'] },
    quiet: {
      primaryTrackId: 'azure-overpass',
      alternateTrackIds: ['cobalt-drizzle', 'glass-atrium', 'velvet-megaplex', 'sunken-garden'],
    },
    battle: {
      primaryTrackId: 'glassbone-resonance',
      alternateTrackIds: ['singularity-chase', 'neon-underpass', 'sublevel-haze', 'ghost-frequency'],
    },
    handoff: {
      primaryTrackId: 'day12-core-relay',
      alternateTrackIds: ['singularity-chase', 'theme-sunken-harbor-tide'],
    },
    fracture: { primaryTrackId: 'fracture-containment-coda', alternateTrackIds: ['tectonic-fracture'] },
    aftermath: { primaryTrackId: 'glassbone-piano-lesson', alternateTrackIds: ['glass-atrium'] },
  },
  chitin: {
    opening: { primaryTrackId: 'vesper-opening-nine', alternateTrackIds: ['spore-canopy'] },
    briefing: { primaryTrackId: 'chitin-sea-song-spoons', alternateTrackIds: ['spore-canopy', 'mycelial-drift'] },
    quiet: {
      primaryTrackId: 'spore-canopy',
      alternateTrackIds: ['chitin-sea-song-spoons', 'bioluminescent-tide', 'mycelial-drift'],
    },
    battle: {
      primaryTrackId: 'chitin-heartbeat-swallow',
      alternateTrackIds: ['chitin-stampede', 'acid-tempest', 'core-extraction', 'sublevel-haze'],
    },
    handoff: { primaryTrackId: 'day12-core-relay', alternateTrackIds: ['core-extraction', 'mycelial-drift'] },
    fracture: { primaryTrackId: 'fracture-containment-coda', alternateTrackIds: ['tectonic-fracture'] },
    aftermath: { primaryTrackId: 'spore-canopy', alternateTrackIds: ['chitin-sea-song-spoons'] },
  },
  aurelia: {
    opening: { primaryTrackId: 'vesper-opening-nine', alternateTrackIds: ['solitude-tower'] },
    briefing: { primaryTrackId: 'aurelia-company-hymn', alternateTrackIds: ['solitude-tower', 'citadel-vespers'] },
    quiet: {
      primaryTrackId: 'solitude-tower',
      alternateTrackIds: ['aurelia-company-hymn', 'solarpunk-canopy-morning', 'vitrix-wind', 'skyline-mist'],
    },
    battle: {
      primaryTrackId: 'aurelia-citadel',
      alternateTrackIds: [
        'orbital-burn',
        'solarpunk-equinox-reckoning',
        'rustborn-dance-printer',
        'amber-relay',
        'verdigris-transit',
      ],
    },
    handoff: { primaryTrackId: 'day12-core-relay', alternateTrackIds: ['aurelia-citadel', 'amber-relay'] },
    fracture: { primaryTrackId: 'fracture-containment-coda', alternateTrackIds: ['tectonic-fracture'] },
    aftermath: { primaryTrackId: 'low-orbit-calm', alternateTrackIds: ['solitude-tower'] },
  },
  rustborn: {
    opening: { primaryTrackId: 'vesper-opening-nine', alternateTrackIds: ['rust-twilight'] },
    briefing: { primaryTrackId: 'rust-twilight', alternateTrackIds: ['rustborn-dance-printer', 'rustbasin-drift'] },
    quiet: {
      primaryTrackId: 'rust-twilight',
      alternateTrackIds: ['copper-horizon', 'theme-frontier-dust-pulse', 'rustwind-relay'],
    },
    battle: {
      primaryTrackId: 'rustborn-dance-printer',
      alternateTrackIds: ['nomad-convoy', 'scrapyard-siege', 'causeway-neon', 'theme-frontier-canyon-convoy'],
    },
    handoff: { primaryTrackId: 'day12-core-relay', alternateTrackIds: ['rustwind-relay', 'rust-twilight'] },
    fracture: { primaryTrackId: 'fracture-containment-coda', alternateTrackIds: ['tectonic-fracture'] },
    aftermath: { primaryTrackId: 'rust-twilight', alternateTrackIds: ['copper-horizon', 'glassbone-piano-lesson'] },
  },
};

export const SCORE_TRANSITION_RULES: readonly ScoreTransitionRule[] = [
  {
    from: 'opening',
    to: 'briefing',
    crossfadeSec: 1.8,
    curve: 'equal_power',
    notes: 'Intact Vesper film settles into faction command desk.',
  },
  {
    from: 'briefing',
    to: 'quiet',
    crossfadeSec: 2.0,
    curve: 'equal_power',
    notes: 'Desk briefing eases into tactical patrol or home quiet.',
  },
  {
    from: 'quiet',
    to: 'battle',
    crossfadeSec: 1.2,
    curve: 'equal_power',
    notes: 'Crisp combat engagement rise with tempo lock.',
  },
  {
    from: 'briefing',
    to: 'battle',
    crossfadeSec: 1.2,
    curve: 'equal_power',
    notes: 'Immediate deployment from briefing into live skirmish.',
  },
  {
    from: 'battle',
    to: 'quiet',
    crossfadeSec: 2.4,
    curve: 'equal_power',
    notes: 'Measured cooldown release after combat clears.',
  },
  {
    from: 'battle',
    to: 'handoff',
    crossfadeSec: 1.0,
    curve: 'equal_power',
    notes: 'Urgent Day-12 relay pickup on Core transfer plate.',
  },
  {
    from: 'quiet',
    to: 'handoff',
    crossfadeSec: 1.0,
    curve: 'equal_power',
    notes: 'Day-12 radio circuit opens for handoff sequence.',
  },
  {
    from: 'handoff',
    to: 'fracture',
    crossfadeSec: 0.35,
    curve: 'breath_cut',
    notes: 'Sharp drop into open-air silence before the third note rings.',
  },
  {
    from: '*',
    to: 'fracture',
    crossfadeSec: 0.35,
    curve: 'breath_cut',
    notes: 'Breath-cut clears the deck for the Fracture-only three-note chime.',
  },
  {
    from: 'fracture',
    to: 'aftermath',
    crossfadeSec: 3.0,
    curve: 'equal_power',
    notes: 'Slow orbital dissolve into personal command epilogue.',
  },
  {
    from: '*',
    to: 'briefing',
    crossfadeSec: 1.5,
    curve: 'equal_power',
    notes: 'Standard return to command briefing desk.',
  },
  {
    from: '*',
    to: 'quiet',
    crossfadeSec: 2.0,
    curve: 'equal_power',
    notes: 'Default smooth fade into quiet hub or exploration.',
  },
  { from: '*', to: 'battle', crossfadeSec: 1.2, curve: 'equal_power', notes: 'Default combat entry crossfade.' },
  { from: '*', to: 'handoff', crossfadeSec: 1.0, curve: 'equal_power', notes: 'Default Day-12 handoff entry.' },
  { from: '*', to: 'aftermath', crossfadeSec: 2.5, curve: 'equal_power', notes: 'Default epilogue fade.' },
  { from: '*', to: 'opening', crossfadeSec: 1.5, curve: 'equal_power', notes: 'Opening film cue entry.' },
];

export function dbToLinearGain(db: number): number {
  if (!Number.isFinite(db)) return 1;
  return Math.pow(10, db / 20);
}

/** Resolve a packaged campaign or audited library score URL through resolveAssetUrl (never remote). */
export function resolveCampaignScoreUrl(trackId: string): string | null {
  const camp = CAMPAIGN_SCORE_TRACK_MAP.get(trackId);
  if (camp) return resolveAssetUrl(camp.assetPath);
  const lib = NAMED_LIBRARY_SCORE_MAP.get(trackId);
  if (lib) return resolveAssetUrl(lib.assetPath);
  return null;
}

/** Resolve full metadata + runtime URL for any packaged campaign or audited library score track. */
export function resolveCampaignScoreTrack(trackId: string): ResolvedScoreTrack | null {
  const camp = CAMPAIGN_SCORE_TRACK_MAP.get(trackId);
  if (camp) {
    return {
      id: camp.id,
      title: camp.title,
      sourceKind: 'campaign_suno_mcp',
      assetPath: camp.assetPath,
      url: resolveAssetUrl(camp.assetPath),
      bpm: camp.bpm,
      key: camp.key,
      mood: camp.mood,
      durationSec: camp.durationSec,
      integratedLufs: camp.integratedLufs,
      truePeakDbfs: camp.truePeakDbfs,
      playbackGainTrimDb: 0,
      unlockGate: camp.unlockGate,
      containsCompleteThreeNoteChime: camp.containsCompleteThreeNoteChime,
      mixRole: camp.mixRole,
      captionFallback: camp.captionFallback,
    };
  }
  const lib = NAMED_LIBRARY_SCORE_MAP.get(trackId);
  if (lib) {
    return {
      id: lib.id,
      title: lib.title,
      sourceKind: 'library_existing',
      assetPath: lib.assetPath,
      url: resolveAssetUrl(lib.assetPath),
      bpm: lib.bpm,
      key: 'C minor / modal',
      mood: lib.mood,
      durationSec: lib.measuredDurationSec,
      integratedLufs: lib.measuredLufs,
      truePeakDbfs: lib.measuredTruePeakDbfs,
      playbackGainTrimDb: lib.playbackGainTrimDb,
      unlockGate: 'campaign_open',
      containsCompleteThreeNoteChime: false,
      mixRole: lib.defaultMixRole,
      captionFallback: `Score: ${lib.title} (${lib.mood}).`,
    };
  }
  return null;
}

/**
 * Strict Fracture-only three-note departure chime gate for score playback.
 * Returns true ONLY for the 'fracture' mix role at `the-fracture-last-lift` (or when explicitly unlocked).
 */
export function canPlayCompleteThreeNoteScore(
  role: CampaignScoreMixRole,
  sceneId?: string | null,
  fractureUnlocked = false
): boolean {
  if (role !== 'fracture') return false;
  if (sceneId && sceneId !== SHARED_ENDING_SCENE_ID) return false;
  return sceneId === SHARED_ENDING_SCENE_ID || fractureUnlocked;
}

export function resolveScoreTransitionRule(
  fromRole: CampaignScoreMixRole | null,
  toRole: CampaignScoreMixRole
): ScoreTransitionRule {
  if (fromRole) {
    const exact = SCORE_TRANSITION_RULES.find((r) => r.from === fromRole && r.to === toRole);
    if (exact) return exact;
  }
  const wildcard = SCORE_TRANSITION_RULES.find((r) => r.from === '*' && r.to === toRole);
  return (
    wildcard ?? {
      from: '*',
      to: toRole,
      crossfadeSec: 1.5,
      curve: 'equal_power',
      notes: 'Fallback equal-power score transition.',
    }
  );
}

export function resolveScoreTrackForRole(
  command: CampaignCommandId,
  role: CampaignScoreMixRole,
  options: {
    readonly sceneId?: string | null;
    readonly alternateIndex?: number;
    readonly fractureUnlocked?: boolean;
  } = {}
):
  | { readonly ok: true; readonly track: ResolvedScoreTrack }
  | { readonly ok: false; readonly reason: 'FRACTURE_GATE_LOCKED' | 'UNKNOWN_TRACK'; readonly message: string } {
  const slot = COMMAND_SCORE_MIX_PROFILES[command][role];
  const altIdx = options.alternateIndex;
  const chosenId =
    typeof altIdx === 'number' && altIdx >= 0 && altIdx < slot.alternateTrackIds.length
      ? slot.alternateTrackIds[altIdx]
      : slot.primaryTrackId;

  const track = resolveCampaignScoreTrack(chosenId);
  if (!track) {
    return { ok: false, reason: 'UNKNOWN_TRACK', message: `Missing score track "${chosenId}" for ${command}/${role}.` };
  }

  if (
    (track.unlockGate === 'fracture_only' || track.containsCompleteThreeNoteChime) &&
    !canPlayCompleteThreeNoteScore(role, options.sceneId, options.fractureUnlocked ?? false)
  ) {
    return {
      ok: false,
      reason: 'FRACTURE_GATE_LOCKED',
      message: `Fracture-only three-note score "${track.id}" cannot play in role "${role}" / scene "${options.sceneId ?? 'none'}" before the Fracture.`,
    };
  }
  return { ok: true, track };
}

/** Explicit scene-to-campaign-score spotlight overrides for scenes carrying #346 score commissions. */
const SCENE_PRIMARY_SCORE_OVERRIDE: Readonly<Record<string, readonly [CampaignScoreMixRole, string]>> = {
  'opening-film': ['opening', 'vesper-opening-nine'],
  'broadcast-1-missing-note': ['briefing', 'vesper-opening-nine'],
  'broadcast-2-after-four': ['briefing', 'ghost-frequency'],
  'broadcast-3-public-hearing': ['briefing', 'citadel-vespers'],
  'transition-briefing-to-street': ['briefing', 'vesper-opening-nine'],
  'transition-mission-to-home': ['quiet', 'rust-twilight'],
  'ironbloom-visit-3': ['briefing', 'ironbloom-band-loop'],
  'ironbloom-07': ['battle', 'ironbloom-hall-march'],
  'glassbone-01': ['briefing', 'glassbone-dema-sol-club'],
  'glassbone-closing': ['aftermath', 'glassbone-piano-lesson'],
  'chitin-visit-1': ['quiet', 'chitin-sea-song-spoons'],
  'chitin-05': ['battle', 'chitin-heartbeat-swallow'],
  'chitin-06': ['quiet', 'chitin-sea-song-spoons'],
  'aurelia-01': ['briefing', 'aurelia-company-hymn'],
  'aurelia-04': ['battle', 'rustborn-dance-printer'],
  [SHARED_ENDING_SCENE_ID]: ['fracture', 'fracture-containment-coda'],
};

export function resolveScoreTrackForScene(
  sceneId: string,
  command: CampaignCommandId,
  options: { readonly fractureUnlocked?: boolean } = {}
):
  | { readonly ok: true; readonly role: CampaignScoreMixRole; readonly track: ResolvedScoreTrack }
  | {
      readonly ok: false;
      readonly reason: 'FRACTURE_GATE_LOCKED' | 'UNKNOWN_SCENE' | 'UNKNOWN_TRACK';
      readonly message: string;
    } {
  const scene = CAMPAIGN_AUDIO_SCENE_MAP.get(sceneId);
  if (!scene) {
    return { ok: false, reason: 'UNKNOWN_SCENE', message: `Unknown campaign scene "${sceneId}".` };
  }

  const override = SCENE_PRIMARY_SCORE_OVERRIDE[sceneId];
  if (override) {
    const [role, trackId] = override;
    const track = resolveCampaignScoreTrack(trackId);
    if (!track) {
      return { ok: false, reason: 'UNKNOWN_TRACK', message: `Missing override track "${trackId}" for ${sceneId}.` };
    }
    if (
      (track.unlockGate === 'fracture_only' || track.containsCompleteThreeNoteChime) &&
      !canPlayCompleteThreeNoteScore(role, sceneId, options.fractureUnlocked ?? false)
    ) {
      return {
        ok: false,
        reason: 'FRACTURE_GATE_LOCKED',
        message: `Fracture-only score "${track.id}" locked for scene "${sceneId}".`,
      };
    }
    return { ok: true, role, track };
  }

  if (scene.kind === 'transfer') {
    const res = resolveScoreTrackForRole(command, 'handoff', { sceneId });
    return res.ok ? { ok: true, role: 'handoff', track: res.track } : res;
  }
  if (scene.kind === 'closing') {
    const res = resolveScoreTrackForRole(command, 'aftermath', { sceneId });
    return res.ok ? { ok: true, role: 'aftermath', track: res.track } : res;
  }
  if (scene.kind === 'transition') {
    const res = resolveScoreTrackForRole(command, 'briefing', { sceneId });
    return res.ok ? { ok: true, role: 'briefing', track: res.track } : res;
  }

  // Resolve spotted library music cue on this mission/home scene if present.
  for (const cueId of scene.cueIds) {
    if (!cueId.startsWith('music:')) continue;
    const libId = cueId.slice('music:'.length);
    const track = resolveCampaignScoreTrack(libId);
    if (track) {
      const role: CampaignScoreMixRole =
        scene.kind === 'home' || scene.kind === 'home_visit'
          ? 'quiet'
          : track.mood === 'battle' || track.mood === 'cataclysm'
            ? 'battle'
            : 'quiet';
      return { ok: true, role, track };
    }
  }

  const fallbackRole: CampaignScoreMixRole = scene.kind === 'mission' ? 'battle' : 'quiet';
  const fallback = resolveScoreTrackForRole(command, fallbackRole, { sceneId });
  return fallback.ok ? { ok: true, role: fallbackRole, track: fallback.track } : fallback;
}

export function validateCampaignScoreCatalog(
  options: { readonly fileExists?: (repoRelativePath: string) => boolean } = {}
): CampaignScoreValidationReport {
  const issues: CampaignScoreValidationIssue[] = [];
  const fileExists = options.fileExists;
  const budget = CATEGORY_LOUDNESS_BUDGETS.score;

  const push = (code: CampaignScoreValidationIssue['code'], subject: string, message: string): void => {
    issues.push({ code, subject, message });
  };

  let fractureOnlyCount = 0;
  for (const tr of CAMPAIGN_SCORE_TRACKS) {
    if (!tr.sourceId.startsWith('suno:') || tr.winningClipId.length < 16) {
      push('INVALID_PROVENANCE', tr.id, `Track "${tr.id}" must record a valid Suno MCP sourceId and clip ID.`);
    }
    if (!tr.assetPath.startsWith('./assets/music/campaign/')) {
      push('REMOTE_URL_LEAK', tr.id, `Campaign score "${tr.id}" must resolve locally under ./assets/music/campaign/.`);
    }
    const resolvedUrl = resolveCampaignScoreUrl(tr.id);
    if (!resolvedUrl || /suno\.com|s3\.amazonaws\.com|cdn\d*\.suno\.ai/i.test(resolvedUrl)) {
      push('REMOTE_URL_LEAK', tr.id, `Resolved URL for "${tr.id}" must never point to a remote host.`);
    }
    if (fileExists && !fileExists(tr.assetPath.replace(/^\.\//, ''))) {
      push('MISSING_FILE', tr.id, `Missing packaged score MP3 on disk: ${tr.assetPath}`);
    }
    if (tr.integratedLufs < budget.minLufs || tr.integratedLufs > budget.maxLufs) {
      push(
        'LOUDNESS_OUT_OF_RANGE',
        tr.id,
        `Integrated loudness ${tr.integratedLufs} LUFS outside [${budget.minLufs}, ${budget.maxLufs}] LUFS.`
      );
    }
    if (tr.truePeakDbfs > -1.5) {
      push('TRUE_PEAK_EXCEEDED', tr.id, `True peak ${tr.truePeakDbfs} dBFS exceeds -1.5 dBFS campaign score ceiling.`);
    }
    if (tr.unlockGate === 'fracture_only' || tr.containsCompleteThreeNoteChime) {
      fractureOnlyCount++;
      if (tr.mixRole !== 'fracture' || tr.unlockGate !== 'fracture_only' || !tr.containsCompleteThreeNoteChime) {
        push(
          'THREE_NOTE_CHIME_LEAK',
          tr.id,
          `Fracture three-note chime score must set mixRole='fracture', unlockGate='fracture_only', containsCompleteThreeNoteChime=true.`
        );
      }
    }
  }

  if (fractureOnlyCount !== 1) {
    push(
      'THREE_NOTE_CHIME_LEAK',
      'fracture-containment-coda',
      `Expected exactly 1 Fracture-only complete three-note score cue, found ${fractureOnlyCount}.`
    );
  }

  for (const lib of NAMED_LIBRARY_SCORE_AUDIT) {
    if (fileExists && !fileExists(lib.assetPath.replace(/^\.\//, ''))) {
      push('MISSING_FILE', lib.id, `Missing audited library track on disk: ${lib.assetPath}`);
    }
  }
  for (const st of NAMED_LIBRARY_STINGER_AUDIT) {
    if (fileExists && !fileExists(st.assetPath.replace(/^\.\//, ''))) {
      push('MISSING_FILE', st.id, `Missing audited discovery stinger on disk: ${st.assetPath}`);
    }
  }

  for (const cmd of CAMPAIGN_COMMANDS) {
    const profile = COMMAND_SCORE_MIX_PROFILES[cmd];
    for (const role of CAMPAIGN_SCORE_MIX_ROLES) {
      const slot = profile?.[role];
      if (!slot || !slot.primaryTrackId) {
        push('MISSING_MIX_ROLE', `${cmd}:${role}`, `Missing mix profile slot for ${cmd}/${role}.`);
        continue;
      }
      for (const tid of [slot.primaryTrackId, ...slot.alternateTrackIds]) {
        const resolved = resolveCampaignScoreTrack(tid);
        if (!resolved) {
          push('UNKNOWN_PROFILE_TRACK', `${cmd}:${role}:${tid}`, `Unknown track "${tid}" in ${cmd}/${role}.`);
          continue;
        }
        if (
          role !== 'fracture' &&
          (resolved.unlockGate === 'fracture_only' || resolved.containsCompleteThreeNoteChime)
        ) {
          push(
            'THREE_NOTE_CHIME_LEAK',
            `${cmd}:${role}:${tid}`,
            `Pre-Fracture mix role "${role}" for ${cmd} must never reference Fracture-only three-note track "${tid}".`
          );
        }
      }
    }
  }

  return {
    ok: issues.length === 0,
    issues,
    stats: {
      campaignTracks: CAMPAIGN_SCORE_TRACKS.length,
      auditedLibraryTracks: NAMED_LIBRARY_SCORE_AUDIT.length,
      auditedLibraryStingers: NAMED_LIBRARY_STINGER_AUDIT.length,
      trimmedLibraryTracks: NAMED_LIBRARY_SCORE_AUDIT.filter((r) => r.playbackGainTrimDb < 0).length,
      commandsCovered: CAMPAIGN_COMMANDS.length,
      fractureOnlyScoreTracks: fractureOnlyCount,
    },
  };
}
