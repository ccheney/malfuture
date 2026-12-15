import { FIELD_DISPATCHES } from '../../game/campaign/narrative/fieldDispatches.js';
/**
 * Campaign Cast, Source Permissions, Timed Transcripts, Locale Variants, and
 * Spatial/Medium Filter Catalog for MALFUTURE: The Last District (#348).
 *
 * Preserves speaker identities across private, public, orbital, gate, and
 * unreliable radio recordings using 40 packaged local MP3 recordings under
 * `assets/sfx/voices/en/campaign/` (34 ElevenLabs MCP masters in flow
 * `pRUcXEmpdNppwtKXbNm2` + 6 acoustic medium/transition derivations).
 *
 * Zero remote playback URLs at runtime: every packaged path routes through
 * `resolveAssetUrl` from `../assetUrl.js`.
 */
import { resolveAssetUrl } from '../assetUrl.js';
import { BCP47_SPEECH_LANG, DEFAULT_LOCALE, SUPPORTED_LOCALES, type SupportedLocale } from '../../i18n/types.js';
import type { CampaignCommandId } from './audioTypes.js';

export type VoiceMedium =
  | 'private_close'
  | 'radio_unreliable'
  | 'public_tannoy'
  | 'gate_megaphone'
  | 'orbital_telemetry'
  | 'street_witness';

export type VoicePriority = 'urgent_order' | 'mandatory' | 'optional_bark' | 'ambient_radio';

export type DirectorVoiceState = 'borrowed_gale' | 'midbreath_shift' | 'native_unfiltered';

export type VoiceReadingCondition =
  | 'default'
  | 'visit_completed'
  | 'visit_missed'
  | 'venn_open_speaker'
  | 'venn_thin_cab'
  | 'spire_breakup'
  | 'gate_scale'
  | 'gate_present'
  | 'gate_archival'
  | 'radio_relay'
  | 'shaft_fading'
  | 'director_pre_change'
  | 'director_midbreath'
  | 'director_post_change';

export type ElevenLabsVoiceCategory = 'premade' | 'professional';

export interface VoiceSourcePermission {
  readonly status: 'approved_local_synthesis';
  readonly provider: 'elevenlabs_mcp';
  readonly accountTier: 'starter';
  readonly licenseBasis: string;
  readonly attributionNote: string;
  readonly remotePlaybackAllowed: false;
}

export interface VoiceCastEntry {
  readonly speakerId: string;
  readonly displayName: string;
  readonly faction: CampaignCommandId | 'neutral';
  readonly role: string;
  readonly requiredCoreCast: boolean;
  readonly voiceId: string;
  readonly voiceName: string;
  readonly elevenLabsCategory: ElevenLabsVoiceCategory;
  readonly alternateVoiceId?: string;
  readonly alternateVoiceName?: string;
  readonly alternateVoiceCategory?: ElevenLabsVoiceCategory;
  readonly vocalDirection: string;
  readonly identityInvariants: string;
  readonly supportedMediums: readonly VoiceMedium[];
  readonly sourcePermission: VoiceSourcePermission;
}

export interface VoiceMediumFilterPreset {
  readonly medium: VoiceMedium;
  readonly label: string;
  readonly silentMediumBadge: string;
  readonly highpassHz: number;
  readonly lowpassHz: number;
  readonly presencePeakHz: number;
  readonly presencePeakDb: number;
  readonly intelligibilityPocketHz: 2700;
  readonly intelligibilityGainDb: number;
  readonly sfxDuckNotchHz: 2700;
  readonly musicDuckNotchHz: 2350;
  readonly duckSfxDb: number;
  readonly duckMusicDb: number;
  readonly duckAmbienceDb: number;
  readonly earlyReflectionDelaysMs: readonly number[];
  readonly earlyReflectionGains: readonly number[];
  readonly compressionRatio: number;
  readonly rfNoiseFloorDb: number | null;
  readonly acousticNotes: string;
}

export interface TimedTranscriptCue {
  readonly startMs: number;
  readonly endMs: number;
  readonly text: string;
  readonly speaker: string;
  readonly medium: VoiceMedium;
  readonly audioCueDescription: string;
}

export interface SilentVoiceEquivalent {
  readonly speakerLabel: string;
  readonly mediumBadge: string;
  readonly fullText: string;
  readonly audioDescription: string;
}

export interface CampaignVoiceEntry {
  readonly id: string;
  readonly lineId: string;
  readonly narrativeRegisterId: string | null;
  readonly commissionCueId: string;
  readonly speakerId: string;
  readonly displaySpeaker: string;
  readonly faction: CampaignCommandId | 'neutral';
  readonly priority: VoicePriority;
  readonly interruptible: boolean;
  readonly medium: VoiceMedium;
  readonly readingCondition: VoiceReadingCondition;
  readonly directorVoiceState?: DirectorVoiceState;
  readonly alternateOf?: string;
  readonly homeVisitChapterId?: string;
  readonly stem: string;
  readonly packagedPath: string;
  readonly availableLocales: readonly SupportedLocale[];
  readonly sourceIds: readonly string[];
  readonly voiceIds: readonly string[];
  readonly modelId: 'eleven_flash_v2_5';
  readonly durationMs: number;
  readonly integratedLufs: number;
  readonly truePeakDbfs: number;
  readonly spectralCentroidHz: number;
  readonly lowBandRatioPct: number;
  readonly presenceBandRatioPct: number;
  readonly highBandRatioPct: number;
  readonly timedTranscript: readonly TimedTranscriptCue[];
  readonly silentEquivalent: SilentVoiceEquivalent;
}

export interface ResolvedVoiceLocaleAsset {
  readonly entryId: string;
  readonly requestedLocale: SupportedLocale;
  readonly resolvedLocale: SupportedLocale;
  readonly fallbackUsed: boolean;
  readonly subtitleLangTag: string;
  readonly packagedPath: string;
  readonly expectedLocalePath: string;
  readonly url: string;
}

export interface VoiceAcousticPairMetrics {
  readonly id: string;
  readonly label: string;
  readonly speakerId: string;
  readonly medium: VoiceMedium;
  readonly durationMs: number;
  readonly integratedLufs: number;
  readonly truePeakDbfs: number;
  readonly spectralCentroidHz: number;
  readonly lowBandRatioPct: number;
  readonly presenceBandRatioPct: number;
  readonly highBandRatioPct: number;
}

export const CAMPAIGN_VOICE_FLOW_ID = 'pRUcXEmpdNppwtKXbNm2' as const;
export const CAMPAIGN_VOICE_MODEL_ID = 'eleven_flash_v2_5' as const;
export const SPEECH_INTELLIGIBILITY_POCKET_HZ = 2700 as const;
export const MUSIC_VOICE_DUCK_NOTCH_HZ = 2350 as const;

const VOICE_PERMISSION_PREMADE: VoiceSourcePermission = Object.freeze({
  status: 'approved_local_synthesis',
  provider: 'elevenlabs_mcp',
  accountTier: 'starter',
  licenseBasis:
    'ElevenLabs Starter paid-tier commercial synthesis rights for premade voices; local campaign packaging authorized by Issue #348.',
  attributionNote: 'ElevenLabs premade voice synthesized locally; raw voice model not redistributed.',
  remotePlaybackAllowed: false,
});

const VOICE_PERMISSION_LIBRARY: VoiceSourcePermission = Object.freeze({
  status: 'approved_local_synthesis',
  provider: 'elevenlabs_mcp',
  accountTier: 'starter',
  licenseBasis:
    'ElevenLabs Starter paid-tier commercial synthesis rights for Voice Library professional voices; local campaign packaging authorized by Issue #348.',
  attributionNote: 'ElevenLabs Voice Library voice synthesized locally; no talent endorsement implied.',
  remotePlaybackAllowed: false,
});

const EN_ONLY_LOCALES: readonly SupportedLocale[] = Object.freeze(['en']);

export const VOICE_MEDIUM_FILTER_PRESETS: Readonly<Record<VoiceMedium, VoiceMediumFilterPreset>> = Object.freeze({
  private_close: Object.freeze({
    medium: 'private_close',
    label: 'Private Close Intercom / Room Mic',
    silentMediumBadge: '[PRIVATE LINE]',
    highpassHz: 85,
    lowpassHz: 11500,
    presencePeakHz: 2700,
    presencePeakDb: 1.6,
    intelligibilityPocketHz: 2700,
    intelligibilityGainDb: 1.6,
    sfxDuckNotchHz: 2700,
    musicDuckNotchHz: 2350,
    duckSfxDb: -6.0,
    duckMusicDb: -5.5,
    duckAmbienceDb: -3.0,
    earlyReflectionDelaysMs: Object.freeze([]),
    earlyReflectionGains: Object.freeze([]),
    compressionRatio: 2.4,
    rfNoiseFloorDb: null,
    acousticNotes: 'Full vocal body and uncolored consonant detail for intimate quarters, cabs, and unfiltered speech.',
  }),
  orbital_telemetry: Object.freeze({
    medium: 'orbital_telemetry',
    label: 'Orbital Telemetry & Gold Faceplate Link',
    silentMediumBadge: '[ORBITAL TELEMETRY]',
    highpassHz: 260,
    lowpassHz: 3650,
    presencePeakHz: 1450,
    presencePeakDb: 2.2,
    intelligibilityPocketHz: 2700,
    intelligibilityGainDb: 2.8,
    sfxDuckNotchHz: 2700,
    musicDuckNotchHz: 2350,
    duckSfxDb: -6.5,
    duckMusicDb: -6.0,
    duckAmbienceDb: -3.5,
    earlyReflectionDelaysMs: Object.freeze([]),
    earlyReflectionGains: Object.freeze([]),
    compressionRatio: 4.0,
    rfNoiseFloorDb: null,
    acousticNotes:
      'Sterile zero-air orbital bandpass with 1.45 kHz faceplate sheen; drops away when Gale’s borrowed voice is revoked.',
  }),
  public_tannoy: Object.freeze({
    medium: 'public_tannoy',
    label: 'Civic Hall / Foundry PA Tannoy',
    silentMediumBadge: '[PUBLIC TANNOY]',
    highpassHz: 190,
    lowpassHz: 5200,
    presencePeakHz: 2700,
    presencePeakDb: 2.6,
    intelligibilityPocketHz: 2700,
    intelligibilityGainDb: 2.6,
    sfxDuckNotchHz: 2700,
    musicDuckNotchHz: 2350,
    duckSfxDb: -7.0,
    duckMusicDb: -6.0,
    duckAmbienceDb: -3.5,
    earlyReflectionDelaysMs: Object.freeze([42, 96]),
    earlyReflectionGains: Object.freeze([0.2, 0.1]),
    compressionRatio: 3.2,
    rfNoiseFloorDb: null,
    acousticNotes: 'Assembly hall, platform speaker, and foundry dispatch horn with short architectural slapback.',
  }),
  gate_megaphone: Object.freeze({
    medium: 'gate_megaphone',
    label: 'Gate 47 Industrial Horn & Steel Well',
    silentMediumBadge: '[GATE 47 MEGAPHONE]',
    highpassHz: 280,
    lowpassHz: 3450,
    presencePeakHz: 2050,
    presencePeakDb: 3.4,
    intelligibilityPocketHz: 2700,
    intelligibilityGainDb: 2.2,
    sfxDuckNotchHz: 2700,
    musicDuckNotchHz: 2350,
    duckSfxDb: -7.5,
    duckMusicDb: -6.5,
    duckAmbienceDb: -4.0,
    earlyReflectionDelaysMs: Object.freeze([54, 122, 210]),
    earlyReflectionGains: Object.freeze([0.28, 0.17, 0.08]),
    compressionRatio: 3.8,
    rfNoiseFloorDb: -38,
    acousticNotes:
      'Ironbloom Gate 47 municipal horn and steel elevator-well reflection; archival variant narrows highs to 2.55 kHz.',
  }),
  radio_unreliable: Object.freeze({
    medium: 'radio_unreliable',
    label: 'Unreliable Street / Cab / Relay Radio',
    silentMediumBadge: '[UNRELIABLE RADIO]',
    highpassHz: 380,
    lowpassHz: 2800,
    presencePeakHz: 1900,
    presencePeakDb: 2.6,
    intelligibilityPocketHz: 2700,
    intelligibilityGainDb: 1.8,
    sfxDuckNotchHz: 2700,
    musicDuckNotchHz: 2350,
    duckSfxDb: -6.5,
    duckMusicDb: -6.0,
    duckAmbienceDb: -3.5,
    earlyReflectionDelaysMs: Object.freeze([24]),
    earlyReflectionGains: Object.freeze([0.12]),
    compressionRatio: 4.2,
    rfNoiseFloorDb: -34,
    acousticNotes:
      'Narrow communications bandpass with controlled RF floor and optional carrier dips while holding core voice timbre.',
  }),
  street_witness: Object.freeze({
    medium: 'street_witness',
    label: 'Open-Air Street / Quay / Platform Witness',
    silentMediumBadge: '[STREET WITNESS]',
    highpassHz: 95,
    lowpassHz: 9500,
    presencePeakHz: 2700,
    presencePeakDb: 1.8,
    intelligibilityPocketHz: 2700,
    intelligibilityGainDb: 1.8,
    sfxDuckNotchHz: 2700,
    musicDuckNotchHz: 2350,
    duckSfxDb: -5.5,
    duckMusicDb: -5.0,
    duckAmbienceDb: -2.5,
    earlyReflectionDelaysMs: Object.freeze([28, 68]),
    earlyReflectionGains: Object.freeze([0.13, 0.06]),
    compressionRatio: 2.6,
    rfNoiseFloorDb: null,
    acousticNotes:
      'Direct outdoor speech over wet concrete, stone piers, and open concourses with brief wall reflections.',
  }),
});

type CastRow = readonly [
  speakerId: string,
  displayName: string,
  faction: CampaignCommandId | 'neutral',
  role: string,
  requiredCoreCast: boolean,
  voiceId: string,
  voiceName: string,
  category: ElevenLabsVoiceCategory,
  vocalDirection: string,
  identityInvariants: string,
  mediums: readonly VoiceMedium[],
  alt?: readonly [voiceId: string, voiceName: string, category: ElevenLabsVoiceCategory],
];

const CAST_ROWS: readonly CastRow[] = [
  [
    'pell',
    'Pell',
    'glassbone',
    'Senior Glassbone courier who falsely signed for the Bell in Year 0',
    true,
    'XrExE9yKIg1WjnnlVkGX',
    'Matilda - Knowledgable, Professional',
    'premade',
    'Weary, matter-of-fact American alto with unhurried precision and dry night-shift warmth.',
    'Steady low-mid alto phrasing and measured pauses remain recognizable from private office to brass quarry radio.',
    ['private_close', 'street_witness', 'radio_unreliable'],
  ],
  [
    'tik',
    'Tik',
    'chitin',
    'Young runaway Mantis claiming a singular private voice outside the Covenant chorus',
    true,
    'cgSgspJ2msm6clMCkdW9',
    'Jessica - Playful, Bright, Warm',
    'premade',
    'Light, bright, youthful singular voice — clear and unblurred, never layered into insect buzz.',
    'High youthful cadence stays distinct from Long Mother even when fading through bathhouse shaft radio.',
    ['private_close', 'radio_unreliable'],
  ],
  [
    'aunt-coil',
    'Aunt Coil',
    'rustborn',
    'Scrapjack’s salvage partner who forged Sunday’s axle and steers the runaway school',
    true,
    'cVOjvbxC2c4mOyGcx3AH',
    'Jessica- Engaging, textured, grounded',
    'professional',
    'Smoky, textured, sardonic road-mechanic alto with brisk comic timing.',
    'Dry cadence and smoky timbre cut cleanly across garage intercom and narrowband causeway CB radio.',
    ['private_close', 'radio_unreliable'],
  ],
  [
    'venn',
    'Chair Venn',
    'ironbloom',
    'Long-serving Ironbloom union chair who taught Gate Forty-Seven to walk',
    true,
    'pqHfZKP75CvOlQylNhV4',
    'Bill - Wise, Mature, Balanced',
    'premade',
    'Weathered older American baritone with deliberate union-hall authority and quiet ironies.',
    'Deep measured phrasing survives both foundry PA tannoy and the aggressively thinned M8 cab mic.',
    ['public_tannoy', 'radio_unreliable', 'private_close'],
  ],
  [
    'orris',
    'First Director Orris',
    'aurelia',
    'Aurelia executive sharing half a gold faceplate with June; stays on Kite after the Fracture',
    true,
    'JBFqnCBsd6RMkjVDRZzb',
    'George - Warm, Captivating Storyteller',
    'premade',
    'Poised British boardroom baritone — civil, understated, and devastatingly dry.',
    'British RP rhythm and crisp consonants remain unmistakable even through Spire carrier dropouts.',
    ['orbital_telemetry', 'public_tannoy', 'radio_unreliable', 'private_close'],
  ],
  [
    'june',
    'June',
    'aurelia',
    'Orris’s successor built from spare memory; rescues the viaduct sweeper and opens the second column',
    true,
    'EXAVITQu4vr4xnSDxMaL',
    'Sarah - Mature, Reassuring, Confident',
    'premade',
    'Calm, attentive young American voice with quiet resolve and unhurried clarity.',
    'Direct American clarity separates her immediately from Orris even when speaking from the same gold faceplate.',
    ['private_close', 'radio_unreliable', 'orbital_telemetry'],
  ],
  [
    'orbital-director',
    'Orbital Director',
    'aurelia',
    'Aurelia commander; speaks with Grandmother Gale’s inherited voice until Day 11 broadcast revokes it',
    true,
    'pFZP5JQG7iQjIQuC4Bku',
    'Lily - Velvety Actress',
    'premade',
    'Pre-change (Days 1–11): weighted patrician British RP throat-mic (Grandmother Gale). Post-change (M8/M9): small, delicate, unfiltered native voice.',
    'Speaker ID stays `orbital-director` across the M8 mid-breath shift while vocal timbre and medium drop from orbital telemetry to bare close mic.',
    ['orbital_telemetry', 'private_close'],
    ['lx89UDneDIMTZMGHnvS1', 'Bloom - Soft, Sweet & Feminine', 'professional'],
  ],
  [
    'forge-marshal',
    'Gate 47 (Forge-Marshal)',
    'ironbloom',
    'Former West Gate of Pentad; speaks its municipal greeting decades apart and warns units clear of the leaf',
    true,
    'nPczCjzI2devNBz1zQrb',
    'Brian - Deep, Resonant and Comforting',
    'premade',
    'Calm, resonant civic baritone projected through a massive iron gate horn and elevator well.',
    'Identical calm civic baritone anchors Gate 47 across Day 1 scale checks, Day 12 lowering, and archival tape.',
    ['gate_megaphone'],
  ],
  [
    'gate-scale',
    'Gate 47 Scale',
    'ironbloom',
    'Automated threshold scale at Gate Forty-Seven weighing incoming shift buses',
    true,
    'nPczCjzI2devNBz1zQrb',
    'Brian - Deep, Resonant and Comforting',
    'premade',
    'Measured municipal tonnage callout through Gate 47’s iron bay horn.',
    'Shares Gate 47’s core municipal voice so players recognize the threshold door as one continuous body.',
    ['gate_megaphone'],
  ],
  [
    'tack',
    'Tack',
    'ironbloom',
    'Arc-Welder Spider who weighs as much as a lunch box and rides the spare ring',
    false,
    'iP95p4xoKVk53GoZ742B',
    'Chris - Charming, Down-to-Earth',
    'premade',
    'Warm, quick-footed working-class American voice — earnest, wry, never pompous.',
    'Grounded conversational pace distinguishes Tack cleanly from Venn’s elder baritone and Gate 47’s horn.',
    ['street_witness', 'private_close'],
  ],
  [
    'nine-driver',
    'Number Nine Tram Driver',
    'neutral',
    'Porcelain-faced municipal tram machine holding Nim’s 83-year freight ticket',
    true,
    'cjVigY5qzO86Huf0OWal',
    'Eric - Smooth, Trustworthy',
    'premade',
    'Polite, unruffled municipal transit tenor delivering absurd logistics as routine passenger service.',
    'Calm polite cadence holds identically from the Day 0 flooded opening film to the Day 12 white-line radio.',
    ['public_tannoy', 'radio_unreliable'],
  ],
  [
    'sweeper',
    'Night Service Sweeper',
    'neutral',
    'Small viaduct road machine with a worn wire brush rescued by June’s ceremonial limousine',
    true,
    'SAz9YHcvj6GT2YYXdXww',
    'River - Relaxed, Neutral, Informative',
    'premade',
    'Dry, unhurried, gender-neutral civic machine cadence with deadpan timing.',
    'Flat, candid neutrality carries unmistakably from the Day 5 viaduct call to the Day 10 Pentad carpet.',
    ['radio_unreliable', 'street_witness'],
  ],
  [
    'sunday',
    'Mayor Sunday',
    'rustborn',
    'Sentient mobile kitchen and 40-year mayor of the rolling town of Sunday',
    false,
    'hpp4J3VqNfWAUOO0d1Us',
    'Bella - Professional, Bright, Warm',
    'premade',
    'Warm, grounded, unflappable matriarchal alto with sharp civic humor.',
    'Warm steady phrasing contrasts with Aunt Coil’s rougher edge across both Pentad PA and School road.',
    ['public_tannoy', 'street_witness'],
  ],
  [
    'long-mother',
    'Long Mother',
    'chitin',
    'Oldest voice in the Chitin Covenant who narrows from chorus to a single sheltering speaker',
    false,
    'xlicDQTKpL4FQEp0IehJ',
    'Autumn - Velvet Authority',
    'professional',
    'Deep, smoky, unhurried alto carrying immense patience and weight.',
    'Low resonant authority creates maximum contrast with Tik’s bright, light solo voice.',
    ['street_witness', 'private_close'],
  ],
  [
    'noreen-fruit',
    'Noreen Fruit (88.4 Radio)',
    'neutral',
    'Late-night host of 88.4 Synth Broadcast connecting Kite callers and Vesper listeners',
    true,
    'Xb7hH8MSUJpSbSDYk0k2',
    'Alice - Clear, Engaging Educator',
    'premade',
    'Warm, articulate British late-night radio host with gracious deadpan corrections.',
    'Warm radio-host phrasing stays crisp inside narrow 88.4 FM band-limiting.',
    ['radio_unreliable'],
  ],
  [
    'radio-announcer',
    'Union & Public Broadcast Announcer',
    'ironbloom',
    'Civic broadcast announcer reading Triad recall orders and public frequency notices',
    true,
    'onwK4e9ZLuTAKqWW03F9',
    'Daniel - Steady Broadcaster',
    'premade',
    'Crisp, formal British public-service broadcaster reading legalistic traps dead straight.',
    'Formal broadcast enunciation separates civic/union bulletins from faction commanders.',
    ['public_tannoy'],
  ],
  [
    'yard-clerk',
    'Joint Yard Clerk',
    'neutral',
    'Joint Construction Yard loading-floor clerk calling Helios and Triad during the Fracture',
    false,
    'onwK4e9ZLuTAKqWW03F9',
    'Daniel - Steady Broadcaster',
    'premade',
    'Steady municipal dispatcher tone cutting cleanly through Fracture radio traffic.',
    'Shares civic broadcast cadence while tagged explicitly as Joint Yard Clerk.',
    ['public_tannoy'],
  ],
  [
    'salvager-orange-cab',
    'Orange-Cab Salvager',
    'neutral',
    'Pentad Concourse salvager lifting the legless passenger onto his orange cab roof to hear the Bell',
    false,
    'CwhRBWXzGAHq8TQ4Fs17',
    'Roger - Laid-Back, Casual, Resonant',
    'premade',
    'Laid-back, resonant street salvager with amused fatalism.',
    'Relaxed baritone cuts naturally over Pentad crowd noise.',
    ['street_witness'],
  ],
];

export const CAMPAIGN_VOICE_CAST: readonly VoiceCastEntry[] = Object.freeze(
  CAST_ROWS.map((row) =>
    Object.freeze({
      speakerId: row[0],
      displayName: row[1],
      faction: row[2],
      role: row[3],
      requiredCoreCast: row[4],
      voiceId: row[5],
      voiceName: row[6],
      elevenLabsCategory: row[7],
      ...(row[11]
        ? {
            alternateVoiceId: row[11][0],
            alternateVoiceName: row[11][1],
            alternateVoiceCategory: row[11][2],
          }
        : {}),
      vocalDirection: row[8],
      identityInvariants: row[9],
      supportedMediums: Object.freeze([...row[10]]),
      sourcePermission: row[7] === 'premade' ? VOICE_PERMISSION_PREMADE : VOICE_PERMISSION_LIBRARY,
    })
  )
);

export const VOICE_CAST_BY_SPEAKER_ID: ReadonlyMap<string, VoiceCastEntry> = new Map(
  CAMPAIGN_VOICE_CAST.map((entry) => [entry.speakerId, entry])
);

const src348 = (genId: string): string => `elevenlabs:${CAMPAIGN_VOICE_FLOW_ID}:${genId}`;

type CueTuple = readonly [
  startMs: number,
  endMs: number,
  text: string,
  audioCueDescription: string,
  mediumOverride?: VoiceMedium,
];

type VoiceRow = readonly [
  id: string,
  lineId: string,
  narrativeRegisterId: string | null,
  commissionCueId: string,
  speakerId: string,
  priority: VoicePriority,
  medium: VoiceMedium,
  readingCondition: VoiceReadingCondition,
  stem: string,
  genIds: readonly string[],
  voiceIds: readonly string[],
  metrics: readonly [
    durationMs: number,
    lufs: number,
    truePeak: number,
    centroidHz: number,
    lowPct: number,
    presPct: number,
    highPct: number,
  ],
  cues: readonly CueTuple[],
  audioDescription: string,
  opts?: {
    readonly directorVoiceState?: DirectorVoiceState;
    readonly alternateOf?: string;
    readonly homeVisitChapterId?: string;
  },
];

const FIELD_MASTERS: Readonly<Record<string, readonly [string, string, VoiceRow[11]]>> = {
  'ironbloom-02': ['102JiCDvnPWoi6SQoAtJ', 'pqHfZKP75CvOlQylNhV4', [9381, -16.99, -3.51, 2932, 45.5, 30.6, 24.0]],
  'ironbloom-03': ['cQjDCqEUQ28KxcPBsPSm', 'iP95p4xoKVk53GoZ742B', [5108, -17.26, -3.26, 1601, 65.2, 25.7, 9.1]],
  'ironbloom-04': ['sNd8e9FxRSnacwOfYjZp', 'pqHfZKP75CvOlQylNhV4', [7523, -17.04, -3.4, 2855, 48.4, 28.2, 23.4]],
  'ironbloom-05': ['P4WisCkBvZrkHGlByTeV', 'iP95p4xoKVk53GoZ742B', [6362, -17.1, -3.46, 2281, 55.1, 25.4, 19.5]],
  'ironbloom-06': ['gk5pe5fijoCbb4X2mxTQ', 'iP95p4xoKVk53GoZ742B', [5805, -18.24, -3.52, 2147, 62.2, 18.8, 19.0]],
  'glassbone-02': ['EUUNnCFRbxtbG9UjHHMw', 'XrExE9yKIg1WjnnlVkGX', [6269, -17.27, -3.27, 3056, 48.2, 22.7, 29.0]],
  'glassbone-03': ['TZ2APbYvRfPigLUSq5fY', 'XrExE9yKIg1WjnnlVkGX', [6362, -17.47, -3.47, 3164, 42.7, 26.6, 30.6]],
  'glassbone-04': ['wjs10lY5a3XPXeKorJKt', 'XrExE9yKIg1WjnnlVkGX', [7988, -16.94, -3.12, 3027, 44.2, 26.6, 29.2]],
  'glassbone-06': ['MrABixqLZ0tKfHKhYHXm', 'XrExE9yKIg1WjnnlVkGX', [6223, -17.24, -3.32, 3525, 40.1, 25.2, 34.7]],
  'glassbone-07': ['PIt8rEkKULarwZl9HSf0', 'XrExE9yKIg1WjnnlVkGX', [6687, -16.9, -3.15, 3063, 41.9, 28.5, 29.6]],
  'chitin-03': ['PedPX8Va5usc3x2Z7NlW', 'cgSgspJ2msm6clMCkdW9', [3204, -17.67, -3.2, 3312, 45.3, 24.3, 30.4]],
  'chitin-04': ['9n7NPHSl7pNYjW6hdXVq', 'xlicDQTKpL4FQEp0IehJ', [6177, -17.9, -1.98, 2931, 48.4, 24.5, 27.1]],
  'chitin-05': ['fuZo6MQ2ZXxwY4Pota40', 'xlicDQTKpL4FQEp0IehJ', [6177, -18.72, -3.13, 1917, 66.4, 19.1, 14.5]],
  'chitin-06': ['ZTk2OfP6Vg9rMp6M85k1', 'cgSgspJ2msm6clMCkdW9', [4876, -17.62, -3.34, 3113, 44.0, 26.3, 29.7]],
  'chitin-07': ['YpfmvVYP9pZS8icTQouP', 'xlicDQTKpL4FQEp0IehJ', [3483, -17.53, -3.0, 2807, 49.6, 23.6, 26.8]],
  'chitin-08': ['vBOVdY9zOnQ7yDtM9LF9', 'xlicDQTKpL4FQEp0IehJ', [1997, -17.78, -3.3, 3235, 50.8, 17.2, 32.0]],
  'aurelia-02': ['FWUNsetNiec8kTpAH4UB', 'EXAVITQu4vr4xnSDxMaL', [7523, -16.16, -3.44, 2927, 54.6, 17.2, 28.2]],
  'aurelia-03': ['WOcJH9HPZzLSTIyphCGJ', 'EXAVITQu4vr4xnSDxMaL', [6409, -16.77, -4.48, 3363, 47.0, 17.7, 35.3]],
  'aurelia-04': ['ztj15Eyc87HcBUcFuEAh', 'JBFqnCBsd6RMkjVDRZzb', [5991, -16.93, -3.37, 2600, 57.9, 17.9, 24.2]],
  'aurelia-05': ['L0q2iVHOr8FTupTYVM7O', 'EXAVITQu4vr4xnSDxMaL', [6827, -16.89, -3.87, 2891, 58.1, 13.8, 28.2]],
  'aurelia-06': ['fwy8WGONTMLO2lZfHfsW', 'EXAVITQu4vr4xnSDxMaL', [6409, -17.22, -4.37, 3020, 54.9, 15.4, 29.7]],
  'aurelia-07': ['dPHWqCaOye9djpwBoKRo', 'EXAVITQu4vr4xnSDxMaL', [5805, -18.11, -4.73, 2656, 60.5, 13.0, 26.5]],
  'rustborn-02': ['z3kMpIH0rIzJAhdi0mAs', 'hpp4J3VqNfWAUOO0d1Us', [7152, -17.2, -3.53, 3753, 49.7, 13.6, 36.8]],
  'rustborn-03': ['HX9c30umfmGShin9ZJyP', 'cVOjvbxC2c4mOyGcx3AH', [6734, -17.17, -3.18, 3193, 49.4, 20.9, 29.6]],
  'rustborn-05': ['Db4jrgYV1IohrF0LRTeo', 'hpp4J3VqNfWAUOO0d1Us', [3251, -16.64, -3.63, 3097, 54.4, 14.5, 31.2]],
  'rustborn-06': ['Pkh9NGQ4fvX9TIBVVr6k', 'hpp4J3VqNfWAUOO0d1Us', [6920, -17.08, -3.54, 3821, 48.6, 12.4, 39.0]],
  'rustborn-07': ['brgzafsrjcBfV6RhgJnf', 'hpp4J3VqNfWAUOO0d1Us', [6780, -16.74, -3.58, 3824, 49.9, 13.3, 36.8]],
  'rustborn-08': ['pQ5xKH760hw2vWLq6883', 'hpp4J3VqNfWAUOO0d1Us', [4969, -15.95, -3.54, 2857, 57.6, 16.7, 25.7]],
  'glassbone-05': ['kuSLV2oygOfCcEvUyP1H', 'XrExE9yKIg1WjnnlVkGX', [6362, -17.2, -3.19, 3074, 44.6, 24.6, 30.8]],
  'glassbone-09': ['OqbZsveG7Otfe06XfSsz', 'XrExE9yKIg1WjnnlVkGX', [5248, -16.72, -3.38, 2941, 45.2, 26.5, 28.4]],
  'rustborn-09': ['4MQxcvxvCLD9fvedJgsV', 'hpp4J3VqNfWAUOO0d1Us', [7152, -17.21, -3.46, 3251, 57.3, 11.9, 30.8]],
  'aurelia-01': ['Lj0CyIZJoxiMYPKIYs3S', 'EXAVITQu4vr4xnSDxMaL', [5666, -16.91, -3.83, 3008, 55.5, 15.0, 29.5]],
  'aurelia-09': ['OBvT8nFPhukkWDaNcoRe', 'EXAVITQu4vr4xnSDxMaL', [7105, -17.22, -5.22, 2860, 56.7, 15.9, 27.4]],
  'ironbloom-08': ['1MZRVYHv5tSEVliXoJDJ', 'pqHfZKP75CvOlQylNhV4', [9706, -16.79, -3.53, 2617, 44.3, 37.0, 18.8]],
  'ironbloom-09': ['UDUAa1009fQsQuVdNhtn', 'iP95p4xoKVk53GoZ742B', [2136, -17.52, -3.46, 1666, 64.1, 26.1, 9.8]],
};
function fieldVoiceRow(missionId: string): VoiceRow {
  const { speakerId, text, voiceCueId } = FIELD_DISPATCHES[missionId];
  const [generation, voice, metrics] = FIELD_MASTERS[missionId];
  const description = 'Opening transmission from ' + VOICE_CAST_BY_SPEAKER_ID.get(speakerId)!.displayName + '.';
  return [
    voiceCueId,
    'dispatch-' + missionId,
    null,
    'comm:voice:field-dispatches',
    speakerId,
    'mandatory',
    'private_close',
    'default',
    'dispatch_' + missionId.replace('-', '_'),
    [generation],
    [voice],
    metrics,
    [[0, metrics[0], text, description]],
    description,
  ];
}

const VOICE_ROWS: readonly VoiceRow[] = [
  // Pack 1 — comm:voice:opening-nine-driver
  [
    'voice:nine-driver:opening-baths',
    'shared-opening-film-baths',
    'shared-opening-film-baths',
    'comm:voice:opening-nine-driver',
    'nine-driver',
    'mandatory',
    'public_tannoy',
    'default',
    'nine_driver_opening_baths',
    ['9VuWl6MwYjGhyZWjGYxK'],
    ['cjVigY5qzO86Huf0OWal'],
    [1254, -16.8, -2.6, 1438, 69.8, 29.7, 0.5],
    [[0, 947, 'Anyone for the baths?', 'Tram doorway PA rings over cold seawater pouring onto dry asphalt.']],
    'Number Nine porcelain driver calls calmly over the municipal tram PA as seawater spills from the doors.',
  ],
  [
    'voice:nine-driver:white-line-fare',
    'shared-white-line-thirty-one-kilos',
    'shared-white-line-thirty-one-kilos',
    'comm:voice:opening-nine-driver',
    'nine-driver',
    'mandatory',
    'radio_unreliable',
    'default',
    'nine_driver_white_line_fare',
    ['j3bk0uiN9P2N2TxUITqF'],
    ['cjVigY5qzO86Huf0OWal'],
    [6505, -17.2, -1.8, 1779, 55.6, 43.9, 0.5],
    [
      [0, 1726, 'I’ve got a fare for the inspection shop.', 'Narrowband municipal tram radio keying open at 05:02.'],
      [
        2414,
        3958,
        'Thirty-one kilos, with the case.',
        'Steady transit cadence confirming the Singularity Core weight.',
      ],
      [
        4495,
        6200,
        'Everybody says front seat the first time.',
        'Dry municipal radio sign-off as the white line lights.',
      ],
    ],
    'Number Nine driver confirms the 31-kilo freight fare over narrowband municipal radio at the Joint Yard white line.',
  ],

  // Pack 2 — comm:voice:broadcast-1-missing-note
  [
    'voice:salvager:b1-listen-for-bell',
    'shared-b1-listen-for-bell',
    'shared-b1-listen-for-bell',
    'comm:voice:broadcast-1-missing-note',
    'salvager-orange-cab',
    'mandatory',
    'street_witness',
    'default',
    'broadcast1_missing_note_salvager',
    ['9L6xKX7pwLIWPZRgcCnc'],
    ['CwhRBWXzGAHq8TQ4Fs17'],
    [4467, -16.9, -2.1, 1351, 79.7, 19.6, 0.7],
    [
      [0, 1233, 'You listen for the Bell.', 'Open Pentad Concourse platform air after the first Resonator tone.'],
      [
        1533,
        4228,
        'Well, it wouldn’t be much of a job if we knew where it was.',
        'Amused street-level voice from the orange cab roof.',
      ],
    ],
    'Orange-cab salvager speaks across open Pentad Concourse air before the crowd hums the missing third note.',
  ],

  // Pack 3 — comm:voice:broadcast-2-night-service
  [
    'voice:sweeper:b2-night-service',
    'shared-b2-closed-section',
    'shared-b2-closed-section',
    'comm:voice:broadcast-2-night-service',
    'sweeper',
    'mandatory',
    'radio_unreliable',
    'default',
    'sweeper_night_service_call',
    ['OD8pKDU3qHU0LeJvs5pi'],
    ['SAz9YHcvj6GT2YYXdXww'],
    [5434, -16.9, -2.0, 1755, 53.7, 45.7, 0.6],
    [
      [0, 1299, 'It says every twenty minutes.', 'Tinny public callbox radio from an unlit closed viaduct stop.'],
      [1650, 2595, 'Where’s the open section?', 'Unruffled machine voice over distant white-front radio static.'],
      [3006, 3797, 'Going down’s all right.', 'Deadpan reply about viaduct stairs.'],
      [4213, 5157, 'Can you leave your face?', 'Quiet challenge across the five-faction Night Service circuit.'],
    ],
    'Night Service Sweeper calls on a narrowband viaduct line asking whether June can leave her face.',
  ],
  [
    'voice:june:b2-stop-number',
    'shared-b2-leave-your-face',
    'shared-b2-leave-your-face',
    'comm:voice:broadcast-2-night-service',
    'june',
    'mandatory',
    'radio_unreliable',
    'default',
    'june_night_service_stop_number',
    ['fEJCnXY9Q0atGjLp6gar'],
    ['EXAVITQu4vr4xnSDxMaL'],
    [2325, -17.1, -2.1, 1515, 59.5, 40.3, 0.2],
    [
      [
        0,
        2325,
        'Can you leave the brush? Give me the stop number.',
        'Clear young voice keying over the Night Service radio circuit while Orris sleeps.',
      ],
    ],
    'June cuts through the Night Service radio circuit to ask for the stranded sweeper’s stop number.',
  ],

  // Pack 4 — comm:voice:broadcast-3-public-hearing & 88.4 Radio
  [
    'voice:orris:b3-hearing-clear',
    'shared-b3-how-many-in-sunday',
    'shared-b3-how-many-in-sunday',
    'comm:voice:broadcast-3-public-hearing',
    'orris',
    'mandatory',
    'public_tannoy',
    'default',
    'orris_hearing_sunday_count',
    ['bpp6m9T4UIL9A8gcKwQS'],
    ['JBFqnCBsd6RMkjVDRZzb'],
    [6975, -17.0, -1.7, 1533, 76.5, 22.7, 0.9],
    [
      [
        0,
        2837,
        'Madam Mayor, how many people live in Sunday today?',
        'Pentad Assembly floor microphone with clear hall acoustics.',
      ],
      [3388, 4994, 'I have places for six hundred.', 'Measured executive offer over the public hearing broadcast.'],
      [5365, 6638, 'Tell me how many you want.', 'Polite assembly-hall PA close.'],
    ],
    'First Director Orris addresses Mayor Sunday clearly over the Pentad Assembly PA microphone.',
  ],
  [
    'voice:orris:b3-hearing-spire-breakup',
    'shared-b3-how-many-in-sunday',
    'shared-b3-aurelia-signal-break',
    'comm:voice:broadcast-3-public-hearing',
    'orris',
    'mandatory',
    'radio_unreliable',
    'spire_breakup',
    'orris_hearing_aurelia_breakup',
    ['bpp6m9T4UIL9A8gcKwQS'],
    ['JBFqnCBsd6RMkjVDRZzb'],
    [6870, -17.2, -1.7, 1348, 51.9, 47.9, 0.2],
    [
      [
        0,
        2802,
        'Madam Mayor, how many people live in Sunday today?',
        'Orris’s Pentad broadcast breaking through Helios static before Spire Stage 3.',
      ],
      [
        3389,
        4937,
        'I have places for six hundred.',
        'Brief RF carrier dropout hits mid-phrase; Orris’s voice remains identifiable.',
      ],
      [5373, 6586, 'Tell me how many you want.', 'Fading narrowband signal tail across Helios Commons.'],
    ],
    'Orris’s public hearing feed degrades with RF carrier dropouts across Helios until Sovereign Spire Stage 3 completes.',
    { alternateOf: 'voice:orris:b3-hearing-clear' },
  ],
  [
    'voice:sunday:b3-ticket-601',
    'shared-b3-porcelain-switch-601',
    'shared-b3-porcelain-switch-601',
    'comm:voice:broadcast-3-public-hearing',
    'sunday',
    'mandatory',
    'public_tannoy',
    'default',
    'sunday_hearing_ticket_601',
    ['Fgr7SK4B1Ok6eVYu9NbJ'],
    ['hpp4J3VqNfWAUOO0d1Us'],
    [6766, -16.9, -2.1, 1500, 74.1, 25.0, 0.9],
    [
      [
        0,
        1492,
        'Set your heel on Helios.',
        'Mayor Sunday projecting from the open kitchen screen door over the hearing mic.',
      ],
      [1931, 2595, 'Now tap.', 'Crisp pause for the pencil marks hopping on the kitchen floor.'],
      [
        2970,
        6499,
        'Can you look me in the eye and tell me what you’ll do with ticket six hundred and one?',
        'Steady challenge filling the Pentad Assembly hall.',
      ],
    ],
    'Mayor Sunday challenges Orris over the Pentad Assembly PA about ticket six hundred and one.',
  ],
  [
    'voice:sweeper:b3-missed-visit',
    'shared-b3-very-big-car',
    'shared-b3-very-big-car',
    'comm:voice:broadcast-3-public-hearing',
    'sweeper',
    'mandatory',
    'street_witness',
    'visit_missed',
    'sweeper_hearing_missed_visit',
    ['zKxLmKpiv06wjRl2uSt0'],
    ['SAz9YHcvj6GT2YYXdXww'],
    [3788, -17.3, -1.8, 2204, 57.5, 40.3, 2.2],
    [
      [
        0,
        1442,
        'Somebody sent a very big car.',
        'Sweeper speaking beside Pentad’s glass exit doors (Aurelia Visit 2 missed).',
      ],
      [
        1773,
        3447,
        'The hotel attendant told me she sent it.',
        'Alternate missed-visit line crediting the hotel attendant instead of the player.',
      ],
    ],
    'Missed-visit reading: Sweeper credits the hotel attendant when Aurelia Visit 2 was skipped.',
    { homeVisitChapterId: 'aurelia-visit-2' },
  ],
  [
    'voice:sweeper:b3-visited-by-june',
    'shared-b3-very-big-car',
    'shared-b3-june-drove-limo',
    'comm:voice:broadcast-3-public-hearing',
    'sweeper',
    'mandatory',
    'street_witness',
    'visit_completed',
    'sweeper_hearing_visited_by_june',
    ['kFfibbR70p75SFoDl9SE'],
    ['SAz9YHcvj6GT2YYXdXww'],
    [6322, -17.1, -1.9, 1711, 68.1, 30.8, 1.1],
    [
      [0, 1394, 'Somebody sent a very big car.', 'Sweeper recognizes the player directly beside Pentad’s glass doors.'],
      [1936, 3627, 'I know your voice from the viaduct, Director.', 'Completed Aurelia Visit 2 recognition cue.'],
      [
        4017,
        5992,
        'Keep walking, I’ll clear the carpet to the microphone.',
        'Wire brush clears a straight stripe to the speakers.',
      ],
    ],
    'Completed-visit reading: Sweeper recognizes the Director from Aurelia Visit 2 and clears a path to the microphone.',
    { alternateOf: 'voice:sweeper:b3-missed-visit', homeVisitChapterId: 'aurelia-visit-2' },
  ],
  [
    'voice:noreen:radio-884-blue-soap',
    'radio-884-last-request',
    null,
    'comm:voice:broadcast-3-public-hearing',
    'noreen-fruit',
    'ambient_radio',
    'radio_unreliable',
    'default',
    'noreen_radio_884_blue_soap',
    ['gf3PooYtepsf3HovfgRo'],
    ['Xb7hH8MSUJpSbSDYk0k2'],
    [8855, -16.9, -1.9, 1458, 67.2, 32.6, 0.2],
    [
      [
        0,
        2150,
        'No commercial time after this.',
        '88.4 Synth Broadcast late-night FM band-limited air check on Day 11.',
      ],
      [
        2151,
        6200,
        'The fellow on Kite called about the bright green soap in the window.',
        'Warm radio-host phrasing over soft cab-radio static.',
      ],
      [
        6201,
        8855,
        'I’m told it’s a blue soap. I do beg your pardon.',
        'Polite breathless live correction returning to the studio mic.',
      ],
    ],
    '88.4 host Noreen Fruit delivers Day 11’s final air check and corrects green soap to blue soap on live FM.',
  ],

  // Pack 5 — comm:voice:ironbloom-cast (Venn, Gate 47, Tack, Union Radio)
  [
    'voice:venn:ib01-second-shift',
    'ib-01-brief-second-shift',
    'ib-01-brief-second-shift',
    'comm:voice:ironbloom-cast',
    'venn',
    'mandatory',
    'public_tannoy',
    'default',
    'venn_ib01_second_shift',
    ['dqqiB1XwN9dpl12BD6It'],
    ['pqHfZKP75CvOlQylNhV4'],
    [9195, -17.0, -2.1, 1891, 69.2, 29.7, 1.1],
    [
      [0, 1045, 'Gate Forty-Seven.', 'Foundry yard PA tannoy opening on Day 1 morning.'],
      [1645, 2676, 'Excuse me, Marshal.', 'Venn corrects himself to the new walking title.'],
      [
        3160,
        6729,
        'Something came out of the baths this morning with our stamp on the paper.',
        'Weathered union baritone carrying across Triad Foundry.',
      ],
      [7404, 8861, 'Bring May and Brother in.', 'Direct shift-bus recovery order over foundry speaker.'],
    ],
    'Chair Venn calls Forge-Marshal over the Triad Foundry PA tannoy to recover shift buses May and Brother.',
  ],
  [
    'voice:venn:ib08-open-speaker',
    'ib-08-you-had-the-floor',
    'ib-08-you-had-the-floor',
    'comm:voice:ironbloom-cast',
    'venn',
    'mandatory',
    'public_tannoy',
    'venn_open_speaker',
    'venn_ib08_had_the_floor',
    ['uzuxaXwovfzPlO00xqN9'],
    ['pqHfZKP75CvOlQylNhV4'],
    [7523, -16.9, -2.0, 1331, 82.9, 17.0, 0.1],
    [
      [
        0,
        2818,
        'Do you remember what I told you when you fell down?',
        'Venn on the full outdoor instructor PA speaker.',
      ],
      [3631, 4864, 'You had the floor.', 'Rich low-mid open speaker recall of Day 0 walking lessons.'],
      [5690, 7207, 'Thought that was pretty good.', 'Dry, warm union chair aside echoing across the viaduct.'],
    ],
    'Chair Venn speaks across the west-approach open PA speaker with full baritone body.',
  ],
  [
    'voice:venn:ib08-cab-thin',
    'ib-08-you-had-the-floor',
    'ib-08-venn-cab-captured',
    'comm:voice:ironbloom-cast',
    'venn',
    'mandatory',
    'radio_unreliable',
    'venn_thin_cab',
    'venn_ib08_cab_thin',
    ['uzuxaXwovfzPlO00xqN9'],
    ['pqHfZKP75CvOlQylNhV4'],
    [7445, -17.0, -2.1, 1253, 58.1, 41.9, 0.0],
    [
      [
        0,
        2812,
        'Do you remember what I told you when you fell down?',
        'Same Venn performance thinned sharply through the cramped iron cab mic (520–2150 Hz).',
      ],
      [3633, 4837, 'You had the floor.', 'Dry steel-enclosure cab resonance preserves Venn’s exact cadence.'],
      [5693, 7169, 'Thought that was pretty good.', 'Thin, fragile cab-radio finish matching ironbloom-08 spec.'],
    ],
    'Thin cab-microphone alternate of Venn inside the captured third-rod cab: same voice stripped of bass body.',
    { alternateOf: 'voice:venn:ib08-open-speaker' },
  ],
  [
    'voice:gate47:ib01-scale',
    'ib-01-gate-scale-lunch',
    'ib-01-gate-scale-lunch',
    'comm:voice:ironbloom-cast',
    'gate-scale',
    'mandatory',
    'gate_megaphone',
    'gate_scale',
    'gate47_ib01_scale_ten_tons',
    ['eboUVan4Y1joIeGrwC0t'],
    ['nPczCjzI2devNBz1zQrb'],
    [3396, -16.9, -1.6, 1767, 54.7, 44.1, 1.2],
    [
      [0, 910, 'Ten tons even.', 'Gate 47 threshold horn echoes across the steel bay as both buses cross.'],
      [1334, 3115, 'Gate Forty-Seven threshold cleared.', 'Resonant iron-well reflection confirms passage.'],
    ],
    'Gate 47 threshold horn announces ten tons even across the steel foundry bay.',
  ],
  [
    'voice:gate47:ib09-present-greeting',
    'ib-09-brief-let-me-in',
    'ib-09-brief-let-me-in',
    'comm:voice:ironbloom-cast',
    'forge-marshal',
    'mandatory',
    'gate_megaphone',
    'gate_present',
    'gate47_ib09_pleasant_day',
    ['AF3EQYjol1YRUQBTvkWI'],
    ['nPczCjzI2devNBz1zQrb'],
    [7549, -17.0, -1.9, 1617, 55.3, 43.9, 0.9],
    [
      [
        0,
        1940,
        'Thirty-one degrees and rising.',
        'Gate 47 present-day municipal megaphone ringing over the elevator well.',
      ],
      [2196, 3087, 'Light traffic.', 'Industrial horn reflection inside the west gate apron.'],
      [3434, 5167, 'Have a pleasant day in Pentad.', 'Unmistakable Gate 47 civic greeting.'],
      [5605, 7172, 'Please stand clear of the leaf.', 'Pleasant warning before the giant west gate lowers.'],
    ],
    'Gate 47 speaks its pleasant municipal greeting and leaf-lowering warning through the industrial west-gate horn.',
  ],
  [
    'voice:gate47:ib09-archival-decade',
    'ib-09-brief-let-me-in',
    'ib-09-brief-let-me-in',
    'comm:voice:ironbloom-cast',
    'forge-marshal',
    'optional_bark',
    'gate_megaphone',
    'gate_archival',
    'gate47_ib09_archival_decade',
    ['AF3EQYjol1YRUQBTvkWI'],
    ['nPczCjzI2devNBz1zQrb'],
    [7575, -17.3, -1.8, 1382, 53.8, 45.9, 0.2],
    [
      [0, 1965, 'Thirty-one degrees and rising.', 'Archival decades-earlier magnetic tape playback of Gate 47’s horn.'],
      [2201, 3127, 'Light traffic.', 'Warm tape flutter and narrowed high end inside deep steel-well reverb.'],
      [
        3438,
        5208,
        'Have a pleasant day in Pentad.',
        'Identical speaker voice preserved across decades of municipal service.',
      ],
      [5611, 7198, 'Please stand clear of the leaf.', 'Archival tape tail settling into elevator-well echo.'],
    ],
    'Decades-apart archival tape recording of Gate 47: same civic baritone aged with magnetic tape warmth and deeper well echo.',
    { alternateOf: 'voice:gate47:ib09-present-greeting' },
  ],
  [
    'voice:tack:ib01-hello-47',
    'ib-01-gate-scale-lunch',
    'ib-01-gate-scale-lunch',
    'comm:voice:ironbloom-cast',
    'tack',
    'mandatory',
    'street_witness',
    'default',
    'tack_ib01_hello_47',
    ['42RZVfHWzzMBgo9ljl5U'],
    ['iP95p4xoKVk53GoZ742B'],
    [5224, -17.5, -1.8, 1522, 74.6, 24.4, 1.0],
    [
      [0, 652, 'Plus lunch.', 'Tack chimes in from beneath Brother’s axle as the scale digit rolls over.'],
      [1603, 2509, 'Hello, Forty-Seven.', 'Warm street-level greeting to the former west gate.'],
      [3099, 4881, 'Brought the spare ring with me. Will you let me in?', 'Open-air Day 12 callback at the gate sill.'],
    ],
    'Arc-Welder Tack greets Gate Forty-Seven from street level beneath the bus axle and at the Day 12 sill.',
  ],
  [
    'voice:tack:optional-weld-bark',
    'ib-bark-tack-weld',
    'ib-v3-band-practice',
    'comm:voice:ironbloom-cast',
    'tack',
    'optional_bark',
    'private_close',
    'visit_missed',
    'tack_optional_weld_bark',
    ['hHV9tt4pf1zVYELsU96Y'],
    ['iP95p4xoKVk53GoZ742B'],
    [7288, -17.4, -1.8, 1697, 74.5, 24.0, 1.5],
    [
      [
        0,
        3042,
        'Hold still four seconds while I hammer this flat spot out of the rim.',
        'Optional close-mic repair bark (interruptible by urgent orders).',
      ],
      [3694, 4847, 'If you missed band practice,', 'Missed Ironbloom Visit 3 acknowledgment.'],
      [5317, 7015, 'thirty fists on steel will do fine.', 'Good-humored close intercom wrap.'],
    ],
    'Optional interruptible weld bark from Tack covering a missed Ironbloom Visit 3 band practice.',
    { homeVisitChapterId: 'ironbloom-visit-3' },
  ],
  [
    'voice:radio-announcer:ib07-recall',
    'ib-07-brief-grammar',
    'ib-07-brief-grammar',
    'comm:voice:ironbloom-cast',
    'radio-announcer',
    'mandatory',
    'public_tannoy',
    'default',
    'radio_announcer_ib07_recall',
    ['qRm9OosrTq27WTm8fEy8'],
    ['onwK4e9ZLuTAKqWW03F9'],
    [10632, -17.0, -1.9, 1874, 59.1, 39.8, 1.1],
    [
      [
        0,
        2872,
        'All hands interested in retaining the present chair',
        'Formal Triad recall broadcast over district PA speakers.',
      ],
      [3243, 4324, 'may stay home.', 'Deadpan legalistic broadcast cadence.'],
      [
        4980,
        10334,
        'All hands interested in a change are asked to attend their workplace, which is closed.',
        'Bureaucratic catch-22 broadcast echoing across shuttered halls.',
      ],
    ],
    'Union Radio Announcer broadcasts Venn’s closed-workplace recall terms over public district PA speakers.',
  ],

  // Pack 6 — comm:voice:glassbone-cast (Pell)
  [
    'voice:pell:gb01-good-job',
    'gb-01-brief-good-job',
    'gb-01-brief-good-job',
    'comm:voice:glassbone-cast',
    'pell',
    'mandatory',
    'private_close',
    'default',
    'pell_gb01_good_job',
    ['LDz5AKBm1tSPzQ3FSpxz'],
    ['XrExE9yKIg1WjnnlVkGX'],
    [7602, -16.9, -1.7, 2125, 72.1, 23.1, 4.9],
    [
      [
        0,
        1739,
        'She’ll say she doesn’t need the medicine.',
        'Quiet private courier line at 05:40 beside Saint Orra’s.',
      ],
      [2336, 3964, 'The glue in her chest has gone dark.', 'Measured, gentle alto tone explaining Asta’s blindness.'],
      [4733, 5785, 'Be kind to yourself.', 'Close uncolored private voice.'],
      [6015, 7329, 'Tell her you’ve got a good job.', 'Quiet encouragement before entering Bed Twelve.'],
    ],
    'Pell briefs the Prism Tactician over a quiet close courier channel before visiting Asta in Bed Twelve.',
  ],
  [
    'voice:pell:gb05-confession',
    'gb-05-pell-confession',
    'gb-05-pell-confession',
    'comm:voice:glassbone-cast',
    'pell',
    'mandatory',
    'private_close',
    'default',
    'pell_gb05_confession',
    ['1GJnU5jVsCR9L0qI5eN1'],
    ['XrExE9yKIg1WjnnlVkGX'],
    [8202, -17.1, -1.7, 2075, 72.8, 22.8, 4.4],
    [
      [
        0,
        1720,
        'I signed for a bell I never touched.',
        'Bare private room tone after the three dispatch branches separate.',
      ],
      [2412, 4014, 'I asked them to wait till breakfast.', 'Tired confession from the telephone chair.'],
      [4642, 6169, 'I was going to get one hour’s sleep.', 'Close, unguarded courier voice.'],
      [6824, 7969, 'I’d been up the whole week.', 'Exhausted private admission settling into stillness.'],
    ],
    'Pell confesses over an uncolored private line to falsely signing for the Bell after staying awake a whole week.',
  ],
  [
    'voice:pell:gb09-handover-witness',
    'gb-09-witness-handover-chitin',
    'gb-09-witness-handover-chitin',
    'comm:voice:glassbone-cast',
    'pell',
    'mandatory',
    'street_witness',
    'default',
    'pell_gb09_handover_witness',
    ['3kNEh2vcOUfidYqzL6Tz'],
    ['XrExE9yKIg1WjnnlVkGX'],
    [7158, -17.1, -1.9, 2112, 81.0, 15.9, 3.1],
    [
      [
        0,
        1401,
        'Can you see that it has it?',
        'Open stone changing-room entrance at 04:19 as the Stalker lifts the Bell.',
      ],
      [
        1973,
        3975,
        'Would you say it again, please, with my name?',
        'Pell asks for an aloud witness to close her 83-year ledger.',
      ],
      [
        4629,
        6829,
        'Thank you. I’m going to get my friend out of here.',
        'Relieved street-level sign-off turning back for Asta.',
      ],
    ],
    'Pell speaks directly at the quarry filter entrance at 04:19 to witness the Bell passing to Chitin.',
  ],
  [
    'voice:pell:gb09-radio-relay',
    'gb-09-witness-handover-chitin',
    'ch-09-handoff-we-have-it',
    'comm:voice:glassbone-cast',
    'pell',
    'mandatory',
    'radio_unreliable',
    'radio_relay',
    'pell_gb09_radio_relay',
    ['3kNEh2vcOUfidYqzL6Tz'],
    ['XrExE9yKIg1WjnnlVkGX'],
    [7131, -17.1, -1.8, 1677, 65.9, 33.3, 0.8],
    [
      [
        0,
        1397,
        'Can you see that it has it?',
        'Pell heard across the narrowband brass quarry-to-filter radio from Chitin’s side.',
      ],
      [
        1975,
        3964,
        'Would you say it again, please, with my name?',
        'Midrange radio compression preserves Pell’s exact vocal identity.',
      ],
      [
        4640,
        6798,
        'Thank you. I’m going to get my friend out of here.',
        'Brass radio line closes over subterranean static.',
      ],
    ],
    'Radio-relay perspective of Pell’s 04:19 handover heard across Chitin’s narrowband brass filter receiver.',
    { alternateOf: 'voice:pell:gb09-handover-witness' },
  ],
  [
    'voice:pell:optional-route-bark',
    'gb-bark-pell-route',
    'gb-v1-do-not-bend',
    'comm:voice:glassbone-cast',
    'pell',
    'optional_bark',
    'private_close',
    'visit_missed',
    'pell_optional_route_bark',
    ['5jKh6fUq1VMYaoK1ymDO'],
    ['XrExE9yKIg1WjnnlVkGX'],
    [7419, -17.0, -1.3, 2510, 63.7, 30.8, 5.5],
    [
      [0, 1541, 'If you skipped the dead-letter chute,', 'Optional missed-visit courier bark (interruptible).'],
      [
        1929,
        3993,
        'I left Asta’s glass ticket on the sill.',
        'Practical catch-up note when Glassbone Visit 1 was missed.',
      ],
      [
        4748,
        7160,
        'Keep level with the train windows and clear the strip.',
        'Courier tactical reminder on private intercom.',
      ],
    ],
    'Optional interruptible courier bark from Pell catching up a skipped Glassbone Visit 1.',
    { homeVisitChapterId: 'glassbone-visit-1' },
  ],

  // Pack 7 — comm:voice:chitin-cast (Tik, Long Mother)
  [
    'voice:tik:ch01-get-out',
    'ch-01-opening-get-out',
    'ch-01-opening-get-out',
    'comm:voice:chitin-cast',
    'tik',
    'mandatory',
    'private_close',
    'default',
    'tik_ch01_get_out',
    ['x6ix3G12UQlFIIeUCrbe'],
    ['cgSgspJ2msm6clMCkdW9'],
    [6583, -17.0, -1.8, 1538, 73.1, 25.9, 1.0],
    [
      [
        0,
        1447,
        'Will you please get out of my room?',
        'Close singular voice — bare and distinct from the Covenant chorus.',
      ],
      [
        1960,
        4143,
        'I think there’s a hole where I am when you come looking.',
        'Quiet private insistence in the caldera bed.',
      ],
      [
        4781,
        6313,
        'Could I stay out here and hold the end?',
        'Delicate singular question outside Long Mother’s chorus.',
      ],
    ],
    'Tik speaks in a clear, unlayered singular voice inside private quarters.',
  ],
  [
    'voice:tik:gb08-shaft-radio',
    'gb-08-brief-tik-skin-map',
    'gb-08-brief-tik-skin-map',
    'comm:voice:chitin-cast',
    'tik',
    'mandatory',
    'radio_unreliable',
    'shaft_fading',
    'tik_gb08_radio_fading',
    ['x6ix3G12UQlFIIeUCrbe'],
    ['cgSgspJ2msm6clMCkdW9'],
    [6713, -17.2, -1.7, 1482, 49.3, 50.3, 0.3],
    [
      [
        0,
        1519,
        'Will you please get out of my room?',
        'Tik’s bright voice echoing and fading through a wet bathhouse relay shaft.',
      ],
      [
        1961,
        4200,
        'I think there’s a hole where I am when you come looking.',
        'Unreliable signal sway with narrowband RF hiss.',
      ],
      [
        4782,
        6354,
        'Could I stay out here and hold the end?',
        'Same bright solo timbre preserved as the shaft link fades.',
      ],
    ],
    'Unreliable fading-shaft radio relay of Tik preserving her bright solo timbre through subterranean static.',
    { alternateOf: 'voice:tik:ch01-get-out' },
  ],
  [
    'voice:tik:optional-spoon-bark',
    'ch-bark-tik-spoon',
    null,
    'comm:voice:chitin-cast',
    'tik',
    'optional_bark',
    'private_close',
    'default',
    'tik_optional_spoon_bark',
    ['O618JpUl0BVqDN72VZDq'],
    ['cgSgspJ2msm6clMCkdW9'],
    [6870, -16.9, -1.8, 1822, 61.9, 36.1, 2.0],
    [
      [
        0,
        2618,
        'One tap on the empty tin cup means it’s just me,',
        'Optional private field bark from Tik (interruptible).',
      ],
      [3201, 4049, 'not the whole choir.', 'Bright individual cadence without swarm layering.'],
      [5061, 6586, 'Walk quiet over the yellow moss.', 'Quiet trail hint across Twin Seep Caldera.'],
    ],
    'Optional interruptible field bark from Tik explaining her single tin-cup tap signal.',
  ],
  [
    'voice:long-mother:ch02-feed-doors',
    'ch-02-brief-feed-doors',
    'ch-02-brief-feed-doors',
    'comm:voice:chitin-cast',
    'long-mother',
    'mandatory',
    'street_witness',
    'default',
    'long_mother_ch02_feed_doors',
    ['RNIJQ1Ul129t53LLkAHs'],
    ['xlicDQTKpL4FQEp0IehJ'],
    [5956, -17.2, -2.4, 1766, 73.1, 25.0, 1.9],
    [
      [
        0,
        2450,
        'You remember the sound before they opened the feed doors.',
        'Deep resonant smoky alto narrowing from subterranean brood into one speaker.',
      ],
      [
        2451,
        5956,
        'You can tell me which one. I’ve had some practice at not telling.',
        'Patient, unhurried elder voice echoing gently off wet stone.',
      ],
    ],
    'Long Mother speaks in a deep, unhurried smoky alto across the calving beds and mine road.',
  ],

  // Pack 8 — comm:voice:aurelia-cast (Director Voice Change Trio, June, Orris)
  [
    'voice:director:au08-pre-change-gale',
    'au-08-act-of-nature',
    'au-08-act-of-nature',
    'comm:voice:aurelia-cast',
    'orbital-director',
    'mandatory',
    'orbital_telemetry',
    'director_pre_change',
    'director_pre_change_gale_mic',
    ['hh3T4V3tlAWCHL85iISX'],
    ['pFZP5JQG7iQjIQuC4Bku'],
    [6713, -17.0, -1.9, 1350, 73.5, 26.2, 0.3],
    [
      [
        0,
        2029,
        'Will the weather be allowed to see the report?',
        'Pre-change Director speaking through Grandmother Gale’s inherited throat-mic and orbital faceplate.',
      ],
      [
        2532,
        6434,
        'Transmitting the sea-gate order and June’s photograph to every terminal on Vesper.',
        'Composed patrician orbital telemetry just before the Directorate revokes Gale’s voice.',
      ],
    ],
    'Pre-change Orbital Director: composed patrician British voice of Grandmother Gale filtered through orbital faceplate telemetry.',
    { directorVoiceState: 'borrowed_gale' },
  ],
  [
    'voice:director:au08-midbreath-shift',
    'au-08-director-voice-change',
    'au-08-act-of-nature',
    'comm:voice:aurelia-cast',
    'orbital-director',
    'urgent_order',
    'private_close',
    'director_midbreath',
    'director_au08_midbreath_shift',
    ['hh3T4V3tlAWCHL85iISX', 'a9MAwwhIDi6XZFQOXXPv'],
    ['pFZP5JQG7iQjIQuC4Bku', 'lx89UDneDIMTZMGHnvS1'],
    [9822, -17.8, -1.7, 1124, 88.0, 11.9, 0.2],
    [
      [
        0,
        2140,
        'Will the weather be allowed to see the report?',
        'Borrowed Grandmother Gale voice on orbital telemetry just as the 05:17 packet transmits.',
        'orbital_telemetry',
      ],
      [
        2141,
        2340,
        '[Intake of breath — orbital faceplate voice revoked]',
        'Sharp intake of breath and relay click as the board strips Gale’s inherited voice away.',
        'private_close',
      ],
      [
        2341,
        5099,
        'Hold steady on the gold roof,',
        'Director’s own small, higher, unfiltered native voice emerges mid-breath.',
        'private_close',
      ],
      [5351, 6740, 'twelve feet left.', 'Bare unadorned native voice over open ONN microphone.', 'private_close'],
      [
        7018,
        9822,
        'Come in slow, I’ve got the light.',
        'Vulnerable, direct native voice guiding blind docking.',
        'private_close',
      ],
    ],
    'Canonical Aurelia M8 mid-breath voice shift: Grandmother Gale’s orbital faceplate voice cuts off on an intake of breath, revealing the Director’s small unfiltered native voice.',
    { directorVoiceState: 'midbreath_shift', alternateOf: 'voice:director:au08-pre-change-gale' },
  ],
  [
    'voice:director:au08-post-change-native',
    'au-08-director-voice-change',
    'au-08-act-of-nature',
    'comm:voice:aurelia-cast',
    'orbital-director',
    'mandatory',
    'private_close',
    'director_post_change',
    'director_post_change_native',
    ['a9MAwwhIDi6XZFQOXXPv'],
    ['lx89UDneDIMTZMGHnvS1'],
    [11494, -16.5, -2.2, 730, 97.9, 2.0, 0.0],
    [
      [
        0,
        3679,
        'Will the weather be allowed to see the report?',
        'Same canonical phrase spoken in the Director’s smaller, unfiltered native voice (zero faceplate EQ).',
      ],
      [
        4000,
        6728,
        'Hold steady on the gold roof,',
        'Soft, unadorned native voice carrying across the public pier mic.',
      ],
      [6988, 8390, 'twelve feet left.', 'Light, fragile native register guiding the docking skimmer.'],
      [8672, 11494, 'Come in slow, I’ve got the light.', 'Clear unfiltered native close as the gold panes align.'],
    ],
    'Post-change Orbital Director: same speaker ID (`orbital-director`) in her small, delicate, unfiltered native voice after Gale’s faceplate voice is reclaimed.',
    { directorVoiceState: 'native_unfiltered', alternateOf: 'voice:director:au08-pre-change-gale' },
  ],
  [
    'voice:june:au08-borrow-face',
    'au-08-brief-borrow-face',
    'au-08-brief-borrow-face',
    'comm:voice:aurelia-cast',
    'june',
    'mandatory',
    'private_close',
    'default',
    'june_au08_borrow_face',
    ['9pjnOeEQETzaJhKlz9m8'],
    ['EXAVITQu4vr4xnSDxMaL'],
    [4859, -16.9, -3.5, 1373, 86.1, 13.7, 0.2],
    [
      [
        0,
        1553,
        'Can I have half an hour with mine?',
        'June speaking quietly beside the officers’ table of pledged gold faceplates.',
      ],
      [
        1867,
        4622,
        'I need to go into an office where they’ve never seen me without it.',
        'Warm close room voice with no orbital processing.',
      ],
    ],
    'June speaks privately at the Descent Yards table before taking her half-face into the Fleet office.',
  ],
  [
    'voice:june:optional-missed-visit-audit',
    'au-bark-june-missed-visit',
    'au-v2-very-big-car',
    'comm:voice:aurelia-cast',
    'june',
    'optional_bark',
    'orbital_telemetry',
    'visit_missed',
    'june_optional_missed_visit_audit',
    ['5JFLCpnqjpCOEwLHXqSR'],
    ['EXAVITQu4vr4xnSDxMaL'],
    [6687, -16.9, -2.2, 1215, 76.2, 23.7, 0.1],
    [
      [
        0,
        4031,
        'The attendant sent a company car down to the viaduct while we were in briefing.',
        'Optional missed-visit orbital update when Aurelia Visit 2 was skipped.',
      ],
      [
        4758,
        6404,
        'Let’s keep the second column open.',
        'Composed telemetry closing (interruptible by urgent orders).',
      ],
    ],
    'Optional interruptible orbital-link bark from June noting the hotel attendant dispatched the limousine when Visit 2 was missed.',
    { homeVisitChapterId: 'aurelia-visit-2' },
  ],
  [
    'voice:orris:au08-act-of-nature',
    'au-08-act-of-nature',
    'au-08-act-of-nature',
    'comm:voice:aurelia-cast',
    'orris',
    'mandatory',
    'orbital_telemetry',
    'default',
    'orris_au08_act_of_nature',
    ['LSfkCAlVpKhhO7izmSjg'],
    ['JBFqnCBsd6RMkjVDRZzb'],
    [4415, -16.9, -1.9, 1427, 73.1, 26.7, 0.2],
    [
      [
        0,
        2043,
        'I can still make this an act of nature.',
        'Dry sterile orbital telemetry from Orris at the relay roof desk.',
      ],
      [2372, 4174, 'If it works, you can have my office.', 'Wry Day 12 private orbital call over the public pier.'],
    ],
    'First Director Orris speaks through sterile orbital telemetry offering to file the white front as an act of nature.',
  ],

  // Pack 9 — comm:voice:rustborn-cast (Aunt Coil, Sunday)
  [
    'voice:coil:rb01-two-features',
    'rb-01-brief-two-features',
    'rb-01-brief-two-features',
    'comm:voice:rustborn-cast',
    'aunt-coil',
    'mandatory',
    'private_close',
    'default',
    'coil_rb01_two_features',
    ['uDS3nfs1Ycxn8VXX9hCH'],
    ['cVOjvbxC2c4mOyGcx3AH'],
    [6531, -17.0, -3.6, 1417, 79.1, 20.1, 0.8],
    [
      [0, 1382, 'You’ve got that noise again.', 'Close rolling-garage cab voice over idling Technical diff.'],
      [1753, 3377, 'Good, you’ve got two features.', 'Dry smoky comic timing inside the garage cab.'],
      [3629, 4762, 'Thirty-one kilos.', 'Brisk salvage estimate at the Nine stop.'],
      [4984, 6275, 'We’ll put it on the front seat.', 'Confident close cab wrap.'],
    ],
    'Aunt Coil banters inside the Rolling Garage cab about gearbox knocks and putting the 31-kilo Bell on the front seat.',
  ],
  [
    'voice:coil:rb04-original-kite',
    'rb-04-brief-original-kite',
    'rb-04-brief-original-kite',
    'comm:voice:rustborn-cast',
    'aunt-coil',
    'mandatory',
    'radio_unreliable',
    'default',
    'coil_rb04_original_kite',
    ['TYu00nHwcQcWMFDqp1Ck'],
    ['cVOjvbxC2c4mOyGcx3AH'],
    [7837, -16.9, -2.1, 1321, 61.9, 37.9, 0.2],
    [
      [0, 1477, 'They can have the office.', 'Roadside CB radio narrowband cut from the Harbor Exchange free span.'],
      [1703, 3958, 'We have the original original.', 'Same smoky Coil timbre cutting through causeway static.'],
      [
        4188,
        7616,
        'It used to be a very good kite. And you go on the floor.',
        'Wry highway radio punchline onto the mine road.',
      ],
    ],
    'Aunt Coil radios across the Harbor Exchange free span over narrowband CB preserving her exact smoky voice.',
  ],
  [
    'voice:coil:optional-missed-visit-bark',
    'rb-bark-coil-missed-visit',
    'rb-v2-legal-tender-photo',
    'comm:voice:rustborn-cast',
    'aunt-coil',
    'optional_bark',
    'private_close',
    'visit_missed',
    'coil_optional_missed_visit_bark',
    ['Wv23alGy4FlHH7orMmUL'],
    ['cVOjvbxC2c4mOyGcx3AH'],
    [6034, -16.9, -3.3, 1620, 74.1, 24.4, 1.5],
    [
      [
        0,
        4241,
        'If we skipped the photo strip on the frontage road, we’re paying full toll at the claims tent.',
        'Optional missed-visit cab bark when Rustborn Visit 2 was skipped (interruptible).',
      ],
      [4479, 5798, 'Watch the loose axle.', 'Brief practical garage reminder.'],
    ],
    'Optional interruptible cab bark from Aunt Coil covering a skipped Rustborn Visit 2 stationary photograph.',
    { homeVisitChapterId: 'rustborn-visit-2' },
  ],

  // Pack 10 — comm:voice:day12-relay-last-lift
  [
    'voice:yard-clerk:day12-helios-away',
    'shared-fracture-triad-underneath',
    'shared-fracture-triad-underneath',
    'comm:voice:day12-relay-last-lift',
    'yard-clerk',
    'urgent_order',
    'public_tannoy',
    'default',
    'day12_yard_clerk_helios_away',
    ['8Zl6i5ak8GdwqQt9d5Qe'],
    ['onwK4e9ZLuTAKqWW03F9'],
    [5564, -16.8, -1.9, 2155, 58.6, 39.2, 2.2],
    [
      [0, 1012, 'Helios away.', 'Joint Construction Yard loading-floor PA rings out on the first Fracture pulse.'],
      [1506, 2765, 'Next, Triad.', 'Urgent lift-sequence callout across all five channels.'],
      [3224, 5244, 'Can you put somebody on who can see the street?', 'Sharp dispatch inquiry as Triad rises early.'],
    ],
    'Joint Yard Clerk announces Helios lifting away over the district loading-floor PA during the Fracture.',
  ],
  [
    'voice:sunday:day12-making-room',
    'shared-last-lift-school-road',
    'shared-last-lift-school-road',
    'comm:voice:day12-relay-last-lift',
    'sunday',
    'mandatory',
    'street_witness',
    'default',
    'sunday_last_lift_making_room',
    ['OGkiILZaMUh3Ms7tXgHm'],
    ['hpp4J3VqNfWAUOO0d1Us'],
    [4519, -17.1, -2.0, 1340, 81.9, 17.5, 0.6],
    [
      [0, 485, 'Room.', 'Mayor Sunday answers from the serving window on the School road lift.'],
      [
        1049,
        4221,
        'Bet you a tire that’s the first time that gold boat’s had curtains.',
        'Warm street-level aside watching Aurelia’s Valkyrie reflect her kitchen curtains.',
      ],
    ],
    'Mayor Sunday speaks directly from her kitchen serving window at the School road freight lift.',
  ],
  ...Object.keys(FIELD_DISPATCHES).map(fieldVoiceRow),
];

export const CAMPAIGN_VOICE_LINES: readonly CampaignVoiceEntry[] = Object.freeze(
  VOICE_ROWS.map((row) => {
    const cast = VOICE_CAST_BY_SPEAKER_ID.get(row[4]);
    const displaySpeaker = cast ? cast.displayName : row[4];
    const faction = cast ? cast.faction : 'neutral';
    const medium = row[6];
    const badge = VOICE_MEDIUM_FILTER_PRESETS[medium].silentMediumBadge;
    const cues: TimedTranscriptCue[] = row[12].map((c) =>
      Object.freeze({
        startMs: c[0],
        endMs: c[1],
        text: c[2],
        speaker: displaySpeaker,
        medium: c[4] ?? medium,
        audioCueDescription: c[3],
      })
    );
    const fullText = cues
      .map((c) => c.text)
      .join(' ')
      .trim();
    const opts = row[14];
    return Object.freeze({
      id: row[0],
      lineId: row[1],
      narrativeRegisterId: row[2],
      commissionCueId: row[3],
      speakerId: row[4],
      displaySpeaker,
      faction,
      priority: row[5],
      interruptible: row[5] === 'optional_bark' || row[5] === 'ambient_radio',
      medium,
      readingCondition: row[7],
      ...(opts?.directorVoiceState ? { directorVoiceState: opts.directorVoiceState } : {}),
      ...(opts?.alternateOf ? { alternateOf: opts.alternateOf } : {}),
      ...(opts?.homeVisitChapterId ? { homeVisitChapterId: opts.homeVisitChapterId } : {}),
      stem: row[8],
      packagedPath: `assets/sfx/voices/en/campaign/${row[8]}.mp3`,
      availableLocales: EN_ONLY_LOCALES,
      sourceIds: Object.freeze(row[9].map(src348)),
      voiceIds: Object.freeze([...row[10]]),
      modelId: CAMPAIGN_VOICE_MODEL_ID,
      durationMs: row[11][0],
      integratedLufs: row[11][1],
      truePeakDbfs: row[11][2],
      spectralCentroidHz: row[11][3],
      lowBandRatioPct: row[11][4],
      presenceBandRatioPct: row[11][5],
      highBandRatioPct: row[11][6],
      timedTranscript: Object.freeze(cues),
      silentEquivalent: Object.freeze({
        speakerLabel: displaySpeaker,
        mediumBadge: badge,
        fullText,
        audioDescription: row[13],
      }),
    });
  })
);

export const VOICE_LINE_BY_ID: ReadonlyMap<string, CampaignVoiceEntry> = new Map(
  CAMPAIGN_VOICE_LINES.map((entry) => [entry.id, entry])
);

export const ALL_PACKAGED_CAMPAIGN_VOICE_PATHS: readonly string[] = Object.freeze(
  CAMPAIGN_VOICE_LINES.map((entry) => entry.packagedPath)
);

/**
 * Resolve a packaged campaign voice path through `resolveAssetUrl` so `/r/:id`
 * share links and desktop builds resolve against boot root with zero remote URLs.
 */
export function resolveCampaignVoiceUrl(packagedPath: string): string {
  const rel = packagedPath.startsWith('./') ? packagedPath : `./${packagedPath}`;
  return resolveAssetUrl(rel);
}

/**
 * Resolve a campaign voice recording for any of the 8 `SUPPORTED_LOCALES`,
 * aligning with `vite.config.ts`'s `assets/sfx/voices/<locale>/` slim desktop
 * bundling and falling back cleanly to `en` when localized audio is absent.
 */
export function resolveCampaignVoiceLocaleAsset(
  entryId: string,
  requestedLocale: SupportedLocale = DEFAULT_LOCALE
): ResolvedVoiceLocaleAsset | null {
  const entry = VOICE_LINE_BY_ID.get(entryId);
  if (!entry) return null;
  const safeRequested: SupportedLocale = (SUPPORTED_LOCALES as readonly string[]).includes(requestedLocale)
    ? requestedLocale
    : DEFAULT_LOCALE;
  const hasNative = entry.availableLocales.includes(safeRequested);
  const resolvedLocale: SupportedLocale = hasNative ? safeRequested : DEFAULT_LOCALE;
  const packagedPath = `assets/sfx/voices/${resolvedLocale}/campaign/${entry.stem}.mp3`;
  const expectedLocalePath = `assets/sfx/voices/${safeRequested}/campaign/${entry.stem}.mp3`;
  return Object.freeze({
    entryId: entry.id,
    requestedLocale: safeRequested,
    resolvedLocale,
    fallbackUsed: !hasNative,
    subtitleLangTag: BCP47_SPEECH_LANG[safeRequested],
    packagedPath,
    expectedLocalePath,
    url: resolveCampaignVoiceUrl(packagedPath),
  });
}

export function listCampaignVoicesBySpeaker(speakerId: string): readonly CampaignVoiceEntry[] {
  return CAMPAIGN_VOICE_LINES.filter((entry) => entry.speakerId === speakerId);
}

export function listCampaignVoicesByCommission(commissionCueId: string): readonly CampaignVoiceEntry[] {
  return CAMPAIGN_VOICE_LINES.filter((entry) => entry.commissionCueId === commissionCueId);
}

export function listCampaignVoicesByLineId(lineId: string): readonly CampaignVoiceEntry[] {
  return CAMPAIGN_VOICE_LINES.filter((entry) => entry.lineId === lineId);
}

function metricSummary(entryId: string, label: string): VoiceAcousticPairMetrics {
  const e = VOICE_LINE_BY_ID.get(entryId)!;
  return Object.freeze({
    id: e.id,
    label,
    speakerId: e.speakerId,
    medium: e.medium,
    durationMs: e.durationMs,
    integratedLufs: e.integratedLufs,
    truePeakDbfs: e.truePeakDbfs,
    spectralCentroidHz: e.spectralCentroidHz,
    lowBandRatioPct: e.lowBandRatioPct,
    presenceBandRatioPct: e.presenceBandRatioPct,
    highBandRatioPct: e.highBandRatioPct,
  });
}

/** Measured acoustic comparisons verifying medium shifts & Director’s voice change. */
export const VOICE_IDENTITY_ACOUSTIC_CHECKS = Object.freeze({
  directorVoiceChange: Object.freeze({
    speakerId: 'orbital-director',
    preChange: metricSummary('voice:director:au08-pre-change-gale', 'Pre-Change Borrowed Gale (Orbital Telemetry)'),
    midBreathShift: metricSummary('voice:director:au08-midbreath-shift', 'Aurelia M8 Mid-Breath Voice Shift'),
    postChange: metricSummary('voice:director:au08-post-change-native', 'Post-Change Native Unfiltered Voice'),
  }),
  gateVoices: Object.freeze({
    scale: metricSummary('voice:gate47:ib01-scale', 'Gate 47 Threshold Scale (Day 1)'),
    present: metricSummary('voice:gate47:ib09-present-greeting', 'Gate 47 Present Municipal Greeting (Day 12)'),
    archival: metricSummary('voice:gate47:ib09-archival-decade', 'Gate 47 Archival Decades-Apart Tape (Day 12)'),
  }),
  vennMediumShift: Object.freeze({
    openSpeaker: metricSummary('voice:venn:ib08-open-speaker', 'Chair Venn Open PA Speaker (M8)'),
    thinCabMic: metricSummary('voice:venn:ib08-cab-thin', 'Chair Venn Thin Cab Mic (M8)'),
  }),
  orrisRadioDegradation: Object.freeze({
    publicHearing: metricSummary('voice:orris:b3-hearing-clear', 'Orris Pentad Hearing Clear PA (B3)'),
    spireBreakup: metricSummary('voice:orris:b3-hearing-spire-breakup', 'Orris Aurelia Spire Carrier Breakup (B3)'),
  }),
  pellMediumContinuity: Object.freeze({
    privateConfession: metricSummary('voice:pell:gb05-confession', 'Pell Private Line Confession (M5)'),
    directWitness: metricSummary('voice:pell:gb09-handover-witness', 'Pell Quarry Filter Direct Witness (M9)'),
    brassRadioRelay: metricSummary('voice:pell:gb09-radio-relay', 'Pell Brass Radio Relay (Chitin M9)'),
  }),
  tikMediumContinuity: Object.freeze({
    privateClose: metricSummary('voice:tik:ch01-get-out', 'Tik Singular Private Close (M1)'),
    fadingShaftRadio: metricSummary('voice:tik:gb08-shaft-radio', 'Tik Fading Bathhouse Shaft Radio (M8)'),
  }),
});
