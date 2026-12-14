/**
 * Pure Deterministic Live Campaign Radio, Voice Cue & FoW-Safe Caption Resolver.
 *
 * Bridges live mission openings, objective activations/completions, and witnessed
 * field discoveries to packaged character voice recordings (`VOICE_LINE_BY_ID` keys),
 * packaged campaign SFX cues, authored `CAMPAIGN_SCRIPT_REGISTER` lines across all
 * 45 missions / 15 home visits / Day-12 finale, and FoW-gated `knowledgeGate.ts`
 * observations for `campaignHud.ts`.
 *
 * Strict deterministic domain purity: zero DOM, storage, clock, RNG, UI, engine,
 * network, or i18n imports.
 */

import { getCampaignCommand, getCampaignHomeVisit, getCampaignMission } from '../catalog.js';
import {
  createCampaignKnowledgeViewer,
  projectCampaignCaptionObservation,
  projectCampaignHudObservation,
  type CampaignCaptionObservation,
  type CampaignFogLike,
  type CampaignHudObservation,
  type CampaignKnowledgeSimLike,
  type CampaignKnowledgeViewer,
  type CampaignKnowledgeWorld,
  type CampaignPublicDispatch,
  type CampaignRumorOrAddress,
  type CampaignSensoryCue,
  type CampaignTeamKnowledgeLedger,
} from '../knowledgeGate.js';
import {
  CAMPAIGN_WORLD_TILE_SIZE,
  DEFAULT_KNOWLEDGE_BOUNDARY,
  SURVEY_GRID_COLS,
  SURVEY_GRID_COORDS,
  SURVEY_GRID_ROWS,
  type SurveyGridCoord,
} from '../types.js';
import { CAST_BY_ID, FACTION_CALLSIGNS } from './cast.js';
import { getPlayerScriptEntryById, getScriptEntriesForChapter } from './register/index.js';
import type { CampaignChapterId, CampaignCommandId, ScriptEntry, ScriptVariant } from './types.js';

export interface LiveCampaignRadioDispatch {
  readonly id: string;
  readonly speaker: string;
  readonly roleLabel?: string;
  readonly text: string;
  readonly coord?: SurveyGridCoord;
  readonly voiceCueId?: string;
  readonly sfxCueId?: string;
}

export type CampaignStoryFlagsInput =
  | Readonly<Record<string, boolean | number | string | undefined>>
  | ReadonlySet<string>
  | readonly string[]
  | null
  | undefined;

export interface LiveRadioFeedItemInput {
  readonly dispatch: LiveCampaignRadioDispatch;
  readonly emittedAtTick?: number;
  readonly emittedAtSimSec?: number;
  readonly requiresSight?: boolean;
}

export interface CampaignKnowledgeContext {
  readonly sim: CampaignKnowledgeSimLike;
  readonly world: CampaignKnowledgeWorld;
  readonly viewer: CampaignKnowledgeViewer;
}

export interface BuildFoWSafeKnowledgeParams {
  readonly scenarioId: string;
  readonly commandId?: CampaignCommandId;
  readonly dispatches: readonly (LiveCampaignRadioDispatch | LiveRadioFeedItemInput)[];
  readonly visibleCoords?: ReadonlySet<SurveyGridCoord> | readonly SurveyGridCoord[];
  readonly exploredCoords?: ReadonlySet<SurveyGridCoord> | readonly SurveyGridCoord[];
  readonly briefedCoords?: ReadonlySet<SurveyGridCoord> | readonly SurveyGridCoord[];
  readonly sim?: CampaignKnowledgeSimLike | null;
  readonly viewerTeam?: number;
  readonly tick?: number;
  readonly timeSec?: number;
  readonly cellCenters?: Partial<Readonly<Record<SurveyGridCoord, { readonly x: number; readonly z: number }>>>;
}

export interface FoWSafeKnowledgeAndCaptionsResult {
  readonly knowledgeContext: CampaignKnowledgeContext;
  readonly hudObservation: CampaignHudObservation;
  readonly captionObservation: CampaignCaptionObservation;
}

interface CommandLeadVoiceSpec {
  readonly primarySpeakerId: string;
  readonly secondarySpeakerId: string;
  readonly witnessSpeakerId: string;
  readonly defaultRoleLabel: string;
  readonly witnessRoleLabel: string;
  readonly discoverySfxCueId: string;
  readonly radioSfxCueId: string;
}

const COMMAND_LEAD_VOICES: Readonly<Record<CampaignCommandId, CommandLeadVoiceSpec>> = Object.freeze({
  ironbloom: Object.freeze({
    primarySpeakerId: 'venn',
    secondarySpeakerId: 'tack',
    witnessSpeakerId: 'tack',
    defaultRoleLabel: 'Union Chair',
    witnessRoleLabel: 'Arc-Welder',
    discoverySfxCueId: 'comm:sfx:cooling-steel-ticks',
    radioSfxCueId: 'comm:sfx:foundry-hammer-horns',
  }),
  glassbone: Object.freeze({
    primarySpeakerId: 'pell',
    secondarySpeakerId: 'index',
    witnessSpeakerId: 'pell',
    defaultRoleLabel: 'Senior Courier',
    witnessRoleLabel: 'Senior Courier',
    discoverySfxCueId: 'comm:sfx:glassbone-bottle-tones',
    radioSfxCueId: 'comm:sfx:glassbone-knit-catcher-coin',
  }),
  chitin: Object.freeze({
    primarySpeakerId: 'long-mother',
    secondarySpeakerId: 'tik',
    witnessSpeakerId: 'tik',
    defaultRoleLabel: 'Covenant Elder',
    witnessRoleLabel: 'Solo Runner',
    discoverySfxCueId: 'comm:sfx:chitin-spoon-empty-cup',
    radioSfxCueId: 'comm:sfx:chitin-filter-pipes-feet',
  }),
  aurelia: Object.freeze({
    primarySpeakerId: 'june',
    secondarySpeakerId: 'orris',
    witnessSpeakerId: 'june',
    defaultRoleLabel: 'Deputy Director',
    witnessRoleLabel: 'Deputy Director',
    discoverySfxCueId: 'comm:sfx:aurelia-ballot-drum-breath',
    radioSfxCueId: 'comm:sfx:aurelia-dawn-glass-nails',
  }),
  rustborn: Object.freeze({
    primarySpeakerId: 'aunt-coil',
    secondarySpeakerId: 'sunday',
    witnessSpeakerId: 'aunt-coil',
    defaultRoleLabel: 'Rolling Garage',
    witnessRoleLabel: 'Rolling Garage',
    discoverySfxCueId: 'comm:sfx:rustborn-tin-pavement-bell',
    radioSfxCueId: 'comm:sfx:rustborn-gearbox-belt-sign',
  }),
});

const SPEAKER_ROLE_LABELS: Readonly<Record<string, string>> = Object.freeze({
  venn: 'Union Chair',
  tack: 'Arc-Welder',
  'forge-marshal': 'Gate 47 · Forge-Marshal',
  'gate-scale': 'Gate 47 Threshold Scale',
  may: 'Shift Bus #1',
  bast: 'Weigh Office Clerk',
  'election-engineer': 'Ballot Engineer',
  'quarry-foreman': 'Quarry Foreman',
  'radio-announcer': 'District PA Broadcast',
  'noreen-fruit': '88.4 Synth Broadcast',
  pell: 'Senior Courier',
  index: 'Liability Desk',
  asta: 'Saint Orra Bed 12',
  rill: 'Courier Runner',
  'dart-driver': 'Refraction Dart',
  'glassbone-runner': 'Street Runner',
  'freight-attendant': 'Baths Freight Desk',
  tik: 'Solo Voice',
  'long-mother': 'Covenant Elder',
  reed: 'Taxonomist',
  'chitin-nestmate': 'Salt Gardens Brood',
  'chitin-keeper': 'Nursery Keeper',
  'chitin-messenger': 'Bridge Messenger',
  'orbital-director': 'Orbital Director',
  june: 'Deputy Director',
  orris: 'First Director',
  soma: 'Sea-Gate Inspector',
  fen: 'Head Gardener',
  'onn-bureau-chief': 'ONN Survey Desk',
  'harbor-control': 'Pier Watch',
  'aunt-coil': 'Rolling Garage',
  sunday: 'Mayor of Sunday',
  'registry-clerk': 'Customs Registry',
  'nine-driver': 'Number Nine Tram',
  'yard-clerk': 'Joint Yard Loading Floor',
  sweeper: 'Night Service Sweeper',
  dispatch: 'District Dispatch',
});

const MISSION_SFX_BY_ID: Readonly<Record<string, string>> = Object.freeze({
  'ironbloom-01': 'comm:sfx:foundry-hammer-horns',
  'ironbloom-02': 'comm:sfx:cooling-steel-ticks',
  'ironbloom-03': 'comm:sfx:suspended-piano-plank',
  'ironbloom-04': 'comm:sfx:maglev-tannoy-lid',
  'ironbloom-05': 'comm:sfx:rolling-mill-whistle-cut',
  'ironbloom-06': 'comm:sfx:quarry-whistle-dual-mic',
  'ironbloom-07': 'comm:sfx:foundry-hammer-horns',
  'ironbloom-08': 'comm:sfx:foundry-gate-brakes-chalk',
  'ironbloom-09': 'comm:sfx:foundry-gate-brakes-chalk',
  'glassbone-01': 'comm:sfx:glassbone-knit-catcher-coin',
  'glassbone-02': 'comm:sfx:glassbone-bottle-tones',
  'glassbone-03': 'camp:sfx:shutter-latch-phone',
  'glassbone-04': 'comm:sfx:maglev-tannoy-lid',
  'glassbone-05': 'camp:sfx:shutter-latch-phone',
  'glassbone-06': 'comm:sfx:glassbone-water-door-brushes',
  'glassbone-07': 'camp:sfx:wet-parcel-ring',
  'glassbone-08': 'comm:sfx:glassbone-bath-shoes-freight',
  'glassbone-09': 'comm:sfx:glassbone-bath-shoes-freight',
  'chitin-01': 'comm:sfx:chitin-spoon-empty-cup',
  'chitin-02': 'comm:sfx:chitin-fare-gate-six-tooth',
  'chitin-03': 'comm:sfx:chitin-tap-shutoff-bite',
  'chitin-04': 'comm:sfx:chitin-wet-hood-drip',
  'chitin-05': 'comm:sfx:chitin-tap-shutoff-bite',
  'chitin-06': 'comm:sfx:quarry-whistle-dual-mic',
  'chitin-07': 'comm:sfx:chitin-filter-pipes-feet',
  'chitin-08': 'comm:sfx:chitin-spoon-empty-cup',
  'chitin-09': 'comm:sfx:chitin-filter-pipes-feet',
  'aurelia-01': 'camp:sfx:harbor-flood-gate',
  'aurelia-02': 'comm:sfx:aurelia-dawn-glass-nails',
  'aurelia-03': 'camp:sfx:white-front-crystal-crack',
  'aurelia-04': 'comm:sfx:rustborn-printer-concrete',
  'aurelia-05': 'comm:sfx:maglev-tannoy-lid',
  'aurelia-06': 'comm:sfx:aurelia-dawn-glass-nails',
  'aurelia-07': 'comm:sfx:aurelia-ballot-drum-breath',
  'aurelia-08': 'comm:sfx:aurelia-ballot-drum-breath',
  'aurelia-09': 'comm:sfx:aurelia-pier-shelter-bird',
  'rustborn-01': 'comm:sfx:rustborn-gearbox-belt-sign',
  'rustborn-02': 'comm:sfx:rustborn-tin-pavement-bell',
  'rustborn-03': 'comm:sfx:suspended-piano-plank',
  'rustborn-04': 'comm:sfx:rustborn-printer-concrete',
  'rustborn-05': 'comm:sfx:rustborn-gearbox-belt-sign',
  'rustborn-06': 'comm:sfx:rustborn-tin-pavement-bell',
  'rustborn-07': 'comm:sfx:rustborn-printer-concrete',
  'rustborn-08': 'comm:sfx:rustborn-tin-pavement-bell',
  'rustborn-09': 'comm:sfx:rustborn-gearbox-belt-sign',
});

const VALID_SURVEY_COORD_SET: ReadonlySet<string> = new Set<string>(SURVEY_GRID_COORDS);

function isValidSurveyCoord(value: string | undefined): value is SurveyGridCoord {
  return typeof value === 'string' && VALID_SURVEY_COORD_SET.has(value);
}

function hasStoryFlag(flags: CampaignStoryFlagsInput, key: string): boolean {
  if (!flags) return false;
  if (Array.isArray(flags)) {
    return flags.includes(key);
  }
  if (flags instanceof Set) {
    return flags.has(key);
  }
  const record = flags as Readonly<Record<string, boolean | number | string | undefined>>;
  const val = record[key];
  return Boolean(val);
}

function hasAnyStoryFlag(flags: CampaignStoryFlagsInput, keys: readonly string[]): boolean {
  for (let i = 0; i < keys.length; i++) {
    if (hasStoryFlag(flags, keys[i])) return true;
  }
  return false;
}

function resolveSpeakerDisplay(
  speakerId: string,
  commandId: CampaignCommandId
): {
  readonly speaker: string;
  readonly roleLabel: string;
} {
  if (speakerId === 'noreen-fruit') {
    return { speaker: 'Noreen Fruit (88.4 Radio)', roleLabel: SPEAKER_ROLE_LABELS['noreen-fruit'] };
  }
  const cast = CAST_BY_ID.get(speakerId);
  if (cast) {
    return {
      speaker: cast.name,
      roleLabel: SPEAKER_ROLE_LABELS[speakerId] ?? FACTION_CALLSIGNS[commandId].factionName,
    };
  }
  return {
    speaker: FACTION_CALLSIGNS[commandId].displayTitle,
    roleLabel: SPEAKER_ROLE_LABELS[speakerId] ?? FACTION_CALLSIGNS[commandId].factionName,
  };
}

function resolvePrimaryMissionCoord(missionId: string): SurveyGridCoord | undefined {
  const mission = getCampaignMission(missionId);
  if (!mission) return undefined;
  for (const obj of mission.objectives) {
    if (obj.priority === 'hidden') continue;
    const first = obj.targetCoords?.[0];
    if (first && isValidSurveyCoord(first)) return first;
  }
  return undefined;
}

function selectActiveVariant(entry: ScriptEntry, storyFlags: CampaignStoryFlagsInput): ScriptVariant | null {
  for (const variant of entry.variants) {
    const req = variant.knowledgePrerequisite.requiredFlags;
    const excl = variant.knowledgePrerequisite.excludedFlags;
    if (req && req.length > 0 && req.every((flag) => hasStoryFlag(storyFlags, flag))) {
      return variant;
    }
    if (hasStoryFlag(storyFlags, variant.conditionKey)) {
      return variant;
    }
    if (excl && excl.length > 0 && (!req || req.length === 0) && storyFlags != null) {
      const anyExcluded = excl.some((flag) => hasStoryFlag(storyFlags, flag));
      if (!anyExcluded && hasStoryFlag(storyFlags, `eval:${variant.id}`)) {
        return variant;
      }
    }
  }
  return null;
}

function makeDispatch(params: {
  readonly id: string;
  readonly speaker: string;
  readonly roleLabel?: string;
  readonly text: string;
  readonly coord?: SurveyGridCoord;
  readonly voiceCueId?: string;
  readonly sfxCueId?: string;
}): LiveCampaignRadioDispatch {
  return Object.freeze({
    id: params.id,
    speaker: params.speaker,
    ...(params.roleLabel ? { roleLabel: params.roleLabel } : {}),
    text: params.text,
    ...(params.coord ? { coord: params.coord } : {}),
    ...(params.voiceCueId ? { voiceCueId: params.voiceCueId } : {}),
    ...(params.sfxCueId ? { sfxCueId: params.sfxCueId } : {}),
  });
}

function buildDispatchFromScriptEntry(
  entry: ScriptEntry,
  commandId: CampaignCommandId,
  storyFlags: CampaignStoryFlagsInput,
  overrides: {
    readonly idPrefix?: string;
    readonly coord?: SurveyGridCoord;
    readonly voiceCueId?: string;
    readonly sfxCueId?: string;
  } = {}
): LiveCampaignRadioDispatch {
  const matchedVariant = selectActiveVariant(entry, storyFlags);
  const speakerId = matchedVariant ? matchedVariant.speakerId : entry.speakerId;
  const text = matchedVariant ? matchedVariant.subtitle : entry.subtitle;
  const { speaker, roleLabel } = resolveSpeakerDisplay(speakerId, commandId);
  return makeDispatch({
    id: `${overrides.idPrefix ?? 'radio:open'}:${entry.chapterId}:${matchedVariant ? matchedVariant.id : entry.id}`,
    speaker,
    roleLabel,
    text,
    coord: overrides.coord,
    voiceCueId: overrides.voiceCueId,
    sfxCueId: overrides.sfxCueId,
  });
}

/**
 * Resolves 1–2 authentic character radio dispatches on mission, home-visit, or Day-12 finale deploy.
 * Pairs packaged `VOICE_LINE_BY_ID` recordings where available and covers all 45 missions,
 * 15 home visits, and `'the-fracture-last-lift'` from `CAMPAIGN_SCRIPT_REGISTER`.
 */
export function resolveMissionOpeningDispatches(
  commandId: CampaignCommandId,
  missionId: CampaignChapterId | string,
  storyFlags?: CampaignStoryFlagsInput
): readonly LiveCampaignRadioDispatch[] {
  const primaryCoord = resolvePrimaryMissionCoord(missionId);
  const sfxCueId = MISSION_SFX_BY_ID[missionId];

  // Explicit packaged voice-line openings (exact VOICE_LINE_BY_ID keys from voiceCatalog.ts)
  switch (missionId) {
    case 'ironbloom-01':
      return Object.freeze([
        makeDispatch({
          id: 'radio:open:ironbloom-01:venn',
          speaker: 'Chair Venn',
          roleLabel: 'Union Chair',
          text: 'Gate Forty-Seven. Excuse me, Marshal. Something came out of the baths this morning with our stamp on the paper. Bring May and Brother in.',
          coord: primaryCoord ?? 'B3',
          voiceCueId: 'voice:venn:ib01-second-shift',
          sfxCueId,
        }),
        makeDispatch({
          id: 'radio:open:ironbloom-01:tack',
          speaker: 'Tack',
          roleLabel: 'Arc-Welder',
          text: 'Neither bus has called for a relief driver. Check May’s lay-by first — I’ll meet you under Brother’s axle. Hello, Forty-Seven.',
          coord: 'D4',
          voiceCueId: 'voice:tack:ib01-hello-47',
        }),
      ]);

    case 'ironbloom-07':
      return Object.freeze([
        makeDispatch({
          id: 'radio:open:ironbloom-07:recall-announcer',
          speaker: 'Union Radio Announcer',
          roleLabel: 'District PA Broadcast',
          text: 'All hands interested in retaining the present chair may stay home. All hands interested in a change are asked to attend their workplace, which is closed.',
          coord: primaryCoord,
          voiceCueId: 'voice:radio-announcer:ib07-recall',
          sfxCueId,
        }),
        makeDispatch({
          id: 'radio:open:ironbloom-07:noreen-884',
          speaker: 'Noreen Fruit (88.4 Radio)',
          roleLabel: '88.4 Synth Broadcast',
          text: 'No commercial time after this. The fellow on Kite called about the bright green soap — I’m told it’s a blue soap. Open the halls before the recall vote closes.',
          voiceCueId: 'voice:noreen:radio-884-blue-soap',
        }),
      ]);

    case 'ironbloom-08': {
      const thinCab = hasAnyStoryFlag(storyFlags, ['venn-cab-captured', 'ib08:cab_captured', 'venn_thin_cab']);
      const missedVisit3 = hasAnyStoryFlag(storyFlags, ['missed:ironbloom-visit-3', 'ironbloom-visit-3-missed']);
      return Object.freeze([
        makeDispatch({
          id: 'radio:open:ironbloom-08:venn',
          speaker: 'Chair Venn',
          roleLabel: 'Union Chair',
          text: 'I can guarantee a seat each for the old shops — and you’re on there as my luggage. Do you remember what I told you when you fell down? You had the floor.',
          coord: primaryCoord,
          voiceCueId: thinCab ? 'voice:venn:ib08-cab-thin' : 'voice:venn:ib08-open-speaker',
          sfxCueId,
        }),
        missedVisit3
          ? makeDispatch({
              id: 'radio:open:ironbloom-08:tack-missed-v3',
              speaker: 'Tack',
              roleLabel: 'Arc-Welder',
              text: 'Hold still four seconds while I hammer this flat spot out of the rim. If you missed band practice, thirty fists on steel will do fine.',
              voiceCueId: 'voice:tack:optional-weld-bark',
            })
          : makeDispatch({
              id: 'radio:open:ironbloom-08:tack',
              speaker: 'Tack',
              roleLabel: 'Arc-Welder',
              text: 'How long has he had that key in his mouth? Hold the chalk line up the viaduct and watch the third lock rod.',
            }),
      ]);
    }

    case 'ironbloom-09':
      return Object.freeze([
        makeDispatch({
          id: 'radio:open:ironbloom-09:gate47',
          speaker: 'Gate 47 (Forge-Marshal)',
          roleLabel: 'West Gate Horn',
          text: 'Thirty-one degrees and rising. Light traffic. Have a pleasant day in Pentad. Please stand clear of the leaf.',
          coord: primaryCoord,
          voiceCueId: 'voice:gate47:ib09-present-greeting',
          sfxCueId,
        }),
        makeDispatch({
          id: 'radio:open:ironbloom-09:tack',
          speaker: 'Tack',
          roleLabel: 'Arc-Welder',
          text: 'Brought the spare ring with me. Will you let me in? I missed that voice.',
          voiceCueId: 'voice:tack:ib01-hello-47',
        }),
      ]);

    case 'glassbone-01':
      return Object.freeze([
        makeDispatch({
          id: 'radio:open:glassbone-01:pell',
          speaker: 'Pell',
          roleLabel: 'Senior Courier',
          text: 'She’ll say she doesn’t need the medicine. The glue in her chest has gone dark. Be kind to yourself. Tell her you’ve got a good job.',
          coord: primaryCoord ?? 'D1',
          voiceCueId: 'voice:pell:gb01-good-job',
          sfxCueId,
        }),
      ]);

    case 'glassbone-05':
      return Object.freeze([
        makeDispatch({
          id: 'radio:open:glassbone-05:index',
          speaker: 'Index',
          roleLabel: 'Liability Desk',
          text: 'If six people had been there, surely one of them would have looked in the mirror.',
          coord: primaryCoord,
          sfxCueId,
        }),
        makeDispatch({
          id: 'radio:open:glassbone-05:pell',
          speaker: 'Pell',
          roleLabel: 'Senior Courier',
          text: 'I signed for a bell I never touched. I asked them to wait till breakfast. I was going to get one hour’s sleep — I’d been up the whole week.',
          voiceCueId: 'voice:pell:gb05-confession',
        }),
      ]);

    case 'glassbone-08':
      return Object.freeze([
        makeDispatch({
          id: 'radio:open:glassbone-08:tik',
          speaker: 'Tik',
          roleLabel: 'Bathhouse Shaft Relay',
          text: 'Will you please get out of my room? It’s how to get out behind the shoe lockers — could I stay out here and hold the end?',
          coord: primaryCoord,
          voiceCueId: 'voice:tik:gb08-shaft-radio',
          sfxCueId,
        }),
        makeDispatch({
          id: 'radio:open:glassbone-08:pell',
          speaker: 'Pell',
          roleLabel: 'Senior Courier',
          text: 'If I leave the collective line now I can’t take you with me. Keep all four flights lit down into the baths.',
        }),
      ]);

    case 'glassbone-09':
      return Object.freeze([
        makeDispatch({
          id: 'radio:open:glassbone-09:pell',
          speaker: 'Pell',
          roleLabel: 'Senior Courier',
          text: 'Can you see that it has it? Would you say it again, please, with my name? Thank you. I’m going to get my friend out of here.',
          coord: primaryCoord,
          voiceCueId: 'voice:pell:gb09-handover-witness',
          sfxCueId,
        }),
      ]);

    case 'chitin-01':
      return Object.freeze([
        makeDispatch({
          id: 'radio:open:chitin-01:tik',
          speaker: 'Tik',
          roleLabel: 'Solo Voice',
          text: 'Will you please get out of my room? I think there’s a hole where I am when you come looking.',
          coord: primaryCoord,
          voiceCueId: 'voice:tik:ch01-get-out',
          sfxCueId,
        }),
        makeDispatch({
          id: 'radio:open:chitin-01:tik-spoon',
          speaker: 'Tik',
          roleLabel: 'Solo Voice',
          text: 'One tap on the empty tin cup means it’s just me, not the whole choir. Walk quiet over the yellow moss.',
          voiceCueId: 'voice:tik:optional-spoon-bark',
        }),
      ]);

    case 'chitin-02':
      return Object.freeze([
        makeDispatch({
          id: 'radio:open:chitin-02:long-mother',
          speaker: 'Long Mother',
          roleLabel: 'Covenant Elder',
          text: 'You remember the sound before they opened the feed doors. Put something we like on the land side of their mouths.',
          coord: primaryCoord,
          voiceCueId: 'voice:long-mother:ch02-feed-doors',
          sfxCueId,
        }),
      ]);

    case 'chitin-09':
      return Object.freeze([
        makeDispatch({
          id: 'radio:open:chitin-09:pell-relay',
          speaker: 'Pell',
          roleLabel: 'Brass Filter Radio',
          text: 'Can you see that it has it? Would you say it again, please, with my name? Thank you — I’m going to get my friend out of here.',
          coord: primaryCoord,
          voiceCueId: 'voice:pell:gb09-radio-relay',
          sfxCueId,
        }),
        makeDispatch({
          id: 'radio:open:chitin-09:messenger',
          speaker: 'Long Mother’s Foot Messenger',
          roleLabel: 'Bridge Messenger',
          text: 'We have it. Long Mother is planting her foot across the narrow bridge — carry the Bell clean to the upper mine plate.',
        }),
      ]);

    case 'aurelia-01':
      return Object.freeze([
        makeDispatch({
          id: 'radio:open:aurelia-01:director',
          speaker: 'Orbital Director',
          roleLabel: 'Orbital Telemetry',
          text: 'Will the weather be allowed to see the report? Reach Inspector Soma at the sea-gate sluice and log the 05:17 opening order.',
          coord: primaryCoord ?? 'C1',
          voiceCueId: 'voice:director:au08-pre-change-gale',
          sfxCueId,
        }),
        makeDispatch({
          id: 'radio:open:aurelia-01:june',
          speaker: 'June',
          roleLabel: 'Deputy Director',
          text: 'What’s that on the lens? Rain. Carry on — your lectern’s gone in the river and dock birds are nesting in the microphone.',
        }),
      ]);

    case 'aurelia-08': {
      const postVoice = hasAnyStoryFlag(storyFlags, [
        'director-voice-revoked',
        'au08:voice_changed',
        'director_post_change',
      ]);
      return Object.freeze([
        makeDispatch({
          id: 'radio:open:aurelia-08:june',
          speaker: 'June',
          roleLabel: 'Deputy Director',
          text: 'Can I have half an hour with mine? I need to go into an office where they’ve never seen me without it.',
          coord: primaryCoord,
          voiceCueId: 'voice:june:au08-borrow-face',
          sfxCueId,
        }),
        postVoice
          ? makeDispatch({
              id: 'radio:open:aurelia-08:director-native',
              speaker: 'Orbital Director',
              roleLabel: 'Open Pier Mic',
              text: 'Will the weather be allowed to see the report? Hold steady on the gold roof, twelve feet left. Come in slow, I’ve got the light.',
              voiceCueId: 'voice:director:au08-post-change-native',
            })
          : makeDispatch({
              id: 'radio:open:aurelia-08:orris',
              speaker: 'First Director Orris',
              roleLabel: 'First Director',
              text: 'I can still make this an act of nature. If it works, you can have my office.',
              voiceCueId: 'voice:orris:au08-act-of-nature',
            }),
      ]);
    }

    case 'aurelia-09':
      return Object.freeze([
        makeDispatch({
          id: 'radio:open:aurelia-09:director-native',
          speaker: 'Orbital Director',
          roleLabel: 'Open Pier Mic',
          text: 'Hold steady on the gold roof, twelve feet left. Come in slow, I’ve got the light.',
          coord: primaryCoord,
          voiceCueId: 'voice:director:au08-post-change-native',
          sfxCueId,
        }),
        makeDispatch({
          id: 'radio:open:aurelia-09:harbor-control',
          speaker: 'Harbor Control',
          roleLabel: 'Pier Watch',
          text: 'You keep asking how many passengers — I’m looking at a truck with a kitchen chair on it at the road-end plate.',
        }),
      ]);

    case 'rustborn-01':
      return Object.freeze([
        makeDispatch({
          id: 'radio:open:rustborn-01:coil',
          speaker: 'Aunt Coil',
          roleLabel: 'Rolling Garage',
          text: 'You’ve got that noise again. Good, you’ve got two features. Thirty-one kilos — we’ll put it on the front seat.',
          coord: primaryCoord,
          voiceCueId: 'voice:coil:rb01-two-features',
          sfxCueId,
        }),
      ]);

    case 'rustborn-04':
      return Object.freeze([
        makeDispatch({
          id: 'radio:open:rustborn-04:coil',
          speaker: 'Aunt Coil',
          roleLabel: 'Rolling Garage',
          text: 'They can have the office. We have the original original — it used to be a very good kite. And you go on the floor.',
          coord: primaryCoord,
          voiceCueId: 'voice:coil:rb04-original-kite',
          sfxCueId,
        }),
      ]);

    case 'rustborn-09':
      return Object.freeze([
        makeDispatch({
          id: 'radio:open:rustborn-09:coil',
          speaker: 'Aunt Coil',
          roleLabel: 'Rolling Garage',
          text: 'I did say we’d put it on the front seat. The child goes in the back, and I go on the floor.',
          coord: primaryCoord,
          sfxCueId,
        }),
        makeDispatch({
          id: 'radio:open:rustborn-09:sunday',
          speaker: 'Mayor Sunday',
          roleLabel: 'Mayor of Sunday',
          text: 'Room. Bet you a tire that’s the first time that gold boat’s had curtains.',
          voiceCueId: 'voice:sunday:day12-making-room',
        }),
      ]);

    case 'the-fracture-last-lift': {
      const jointEntry = getPlayerScriptEntryById('shared-last-lift-0502-callsign');
      const cmdVariant = jointEntry?.variants.find((v) => v.conditionKey === `command-${commandId}`) ?? null;
      const callsignSpeakerId = cmdVariant?.speakerId ?? FACTION_CALLSIGNS[commandId].dayOneContactId;
      const { speaker, roleLabel } = resolveSpeakerDisplay(callsignSpeakerId, commandId);
      const callsignText =
        cmdVariant?.subtitle ??
        `${FACTION_CALLSIGNS[commandId].callsign} — standing on the white paint outside the socket.`;
      return Object.freeze([
        makeDispatch({
          id: `radio:open:last-lift:${commandId}:callsign`,
          speaker,
          roleLabel,
          text: callsignText,
          coord: 'C3',
          sfxCueId: `chime:2note:${commandId}`,
        }),
        makeDispatch({
          id: 'radio:open:last-lift:nine-driver',
          speaker: 'Number Nine Tram Driver',
          roleLabel: 'Number Nine Tram',
          text: 'I’ve got a fare for the inspection shop. Thirty-one kilos, with the case. Everybody says front seat the first time.',
          coord: 'C3',
          voiceCueId: 'voice:nine-driver:white-line-fare',
          sfxCueId: 'camp:amb:core-socket-hum',
        }),
      ]);
    }
  }

  // General script-register resolution for all remaining 45 missions & 15 home visits
  const chapterEntries = getScriptEntriesForChapter(missionId as CampaignChapterId);
  if (chapterEntries.length > 0) {
    const preferred = chapterEntries.filter(
      (e) => e.kind === 'briefing' || e.kind === 'handoff' || e.kind === 'home_visit'
    );
    const chosen = (preferred.length > 0 ? preferred : chapterEntries).slice(0, 2);
    const out: LiveCampaignRadioDispatch[] = chosen.map((entry, index) =>
      buildDispatchFromScriptEntry(entry, commandId, storyFlags, {
        coord: index === 0 ? primaryCoord : undefined,
        sfxCueId: index === 0 ? sfxCueId : undefined,
      })
    );

    // Append missed-visit optional packaged barks when relevant story flags are active
    if (
      missionId === 'glassbone-04' &&
      hasAnyStoryFlag(storyFlags, ['missed:glassbone-visit-1', 'glassbone-visit-1-missed']) &&
      out.length < 2
    ) {
      out.push(
        makeDispatch({
          id: 'radio:open:glassbone-04:pell-missed-v1',
          speaker: 'Pell',
          roleLabel: 'Senior Courier',
          text: 'If you skipped the dead-letter chute, I left Asta’s glass ticket on the sill. Keep level with the train windows and clear the strip.',
          voiceCueId: 'voice:pell:optional-route-bark',
        })
      );
    } else if (
      missionId === 'aurelia-05' &&
      hasAnyStoryFlag(storyFlags, ['missed:aurelia-visit-2', 'aurelia-visit-2-missed']) &&
      out.length < 2
    ) {
      out.push(
        makeDispatch({
          id: 'radio:open:aurelia-05:june-missed-v2',
          speaker: 'June',
          roleLabel: 'Deputy Director',
          text: 'The attendant sent a company car down to the viaduct while we were in briefing. Let’s keep the second column open.',
          voiceCueId: 'voice:june:optional-missed-visit-audit',
        })
      );
    } else if (
      missionId === 'rustborn-05' &&
      hasAnyStoryFlag(storyFlags, ['missed:rustborn-visit-2', 'rustborn-visit-2-missed']) &&
      out.length < 2
    ) {
      out.push(
        makeDispatch({
          id: 'radio:open:rustborn-05:coil-missed-v2',
          speaker: 'Aunt Coil',
          roleLabel: 'Rolling Garage',
          text: 'If we skipped the photo strip on the frontage road, we’re paying full toll at the claims tent. Watch the loose axle.',
          voiceCueId: 'voice:coil:optional-missed-visit-bark',
        })
      );
    }

    return Object.freeze(out);
  }

  // Fallback for catalog mission / home visit / home hub if an ad-hoc scenarioId is passed
  const missionDef = getCampaignMission(missionId);
  const homeVisitDef = !missionDef ? getCampaignHomeVisit(missionId) : undefined;
  const cmdDef = getCampaignCommand(commandId);
  const lead = COMMAND_LEAD_VOICES[commandId];
  const { speaker, roleLabel } = resolveSpeakerDisplay(lead.primarySpeakerId, commandId);
  const fallbackText =
    missionDef?.narrative.openingCue ??
    homeVisitDef?.physicalRule ??
    `${cmdDef.name} channel open — standing orders active.`;

  return Object.freeze([
    makeDispatch({
      id: `radio:open:${missionId}:lead`,
      speaker,
      roleLabel,
      text: fallbackText,
      coord: primaryCoord,
      sfxCueId: sfxCueId ?? lead.radioSfxCueId,
    }),
  ]);
}

/**
 * Resolves a character-authentic radio transmission when a mission objective activates or completes.
 * Uses packaged voice cues and `CAMPAIGN_SCRIPT_REGISTER` field-exchange lines where matched,
 * falling back to crisp in-character dispatch copy from the command's lead cast.
 */
export function resolveObjectiveEventDispatch(
  commandId: CampaignCommandId,
  missionId: CampaignChapterId | string,
  objectiveId: string,
  event: 'activated' | 'completed',
  objectiveTitle: string,
  coord?: SurveyGridCoord
): LiveCampaignRadioDispatch {
  const cleanTitle = objectiveTitle.trim() || objectiveId;
  const lowerId = `${objectiveId} ${cleanTitle}`.toLowerCase();
  const missionDef = getCampaignMission(missionId);
  const landmark = coord && missionDef?.map.grid[coord] ? missionDef.map.grid[coord] : null;
  const dispatchId = `radio:obj:${missionId}:${objectiveId}:${event}`;

  // Iconic voice-recorded objective completions
  if (event === 'completed') {
    if (missionId === 'ironbloom-01' && /\b(gate|escort|buses|threshold|47)\b/.test(lowerId)) {
      return makeDispatch({
        id: dispatchId,
        speaker: 'Gate 47 Scale',
        roleLabel: 'Gate 47 Threshold Scale',
        text: 'Ten tons even. Gate Forty-Seven threshold cleared.',
        coord,
        voiceCueId: 'voice:gate47:ib01-scale',
        sfxCueId: 'comm:sfx:foundry-gate-brakes-chalk',
      });
    }
    if (missionId === 'ironbloom-08' && /\b(venn|cab|rod|viaduct|line)\b/.test(lowerId)) {
      return makeDispatch({
        id: dispatchId,
        speaker: 'Chair Venn',
        roleLabel: 'Captured Cab Radio',
        text: 'Do you remember what I told you when you fell down? You had the floor. Thought that was pretty good.',
        coord,
        voiceCueId: 'voice:venn:ib08-cab-thin',
      });
    }
    if (missionId === 'ironbloom-09' && /\b(gate|leaf|lower|striker|relay|handoff)\b/.test(lowerId)) {
      return makeDispatch({
        id: dispatchId,
        speaker: 'Gate 47 (Forge-Marshal)',
        roleLabel: 'Archival Gate Horn',
        text: 'Thirty-one degrees and rising. Have a pleasant day in Pentad — please stand clear of the leaf.',
        coord,
        voiceCueId: 'voice:gate47:ib09-archival-decade',
        sfxCueId: 'comm:sfx:foundry-gate-brakes-chalk',
      });
    }
    if (missionId === 'glassbone-05' && /\b(witness|branch|pell|switch|isolate)\b/.test(lowerId)) {
      return makeDispatch({
        id: dispatchId,
        speaker: 'Pell',
        roleLabel: 'Senior Courier',
        text: 'I signed for a bell I never touched. I asked them to wait till breakfast — I’d been up the whole week.',
        coord,
        voiceCueId: 'voice:pell:gb05-confession',
      });
    }
    if (missionId === 'glassbone-09' && /\b(stalker|plate|handover|relay|bell|filter)\b/.test(lowerId)) {
      return makeDispatch({
        id: dispatchId,
        speaker: 'Pell',
        roleLabel: 'Senior Courier',
        text: 'Can you see that it has it? Would you say it again, please, with my name?',
        coord,
        voiceCueId: 'voice:pell:gb09-handover-witness',
      });
    }
    if (missionId === 'aurelia-07' && /\b(spire|wonder|broadcast|transmit)\b/.test(lowerId)) {
      return makeDispatch({
        id: dispatchId,
        speaker: 'Mayor Sunday',
        roleLabel: 'Pentad Hearing Feed',
        text: 'Set your heel on Helios. Now tap. Can you look me in the eye and tell me what you’ll do with ticket six hundred and one?',
        coord,
        voiceCueId: 'voice:sunday:b3-ticket-601',
      });
    }
    if (missionId === 'aurelia-08' && /\b(office|record|transmit|broadcast|hold|fleet)\b/.test(lowerId)) {
      return makeDispatch({
        id: dispatchId,
        speaker: 'Orbital Director',
        roleLabel: 'Open ONN Channel',
        text: 'Will the weather be allowed to see the report? Hold steady on the gold roof, twelve feet left — come in slow, I’ve got the light.',
        coord,
        voiceCueId: 'voice:director:au08-midbreath-shift',
      });
    }
    if (missionId === 'the-fracture-last-lift') {
      return makeDispatch({
        id: dispatchId,
        speaker: 'Joint Yard Clerk',
        roleLabel: 'Joint Yard Loading Floor',
        text: 'Helios away. Next, Triad. Can you put somebody on who can see the street?',
        coord,
        voiceCueId: 'voice:yard-clerk:day12-helios-away',
        sfxCueId: 'comm:sfx:last-lift-lathe-brass-bell',
      });
    }

    // Match authored field_exchange / handoff / side_street register entry for this mission
    const fieldEntries = getScriptEntriesForChapter(missionId as CampaignChapterId).filter(
      (e) => e.kind === 'field_exchange' || e.kind === 'handoff' || e.kind === 'side_street'
    );
    if (fieldEntries.length > 0) {
      const objList = missionDef?.objectives ?? [];
      const objIdx = Math.max(
        0,
        objList.findIndex((o) => o.id === objectiveId || objectiveId.endsWith(`:${o.id}`))
      );
      const chosen = fieldEntries[objIdx % fieldEntries.length];
      const { speaker, roleLabel } = resolveSpeakerDisplay(chosen.speakerId, commandId);
      return makeDispatch({
        id: dispatchId,
        speaker,
        roleLabel,
        text: chosen.subtitle,
        coord,
        sfxCueId: MISSION_SFX_BY_ID[missionId],
      });
    }
  }

  // Crisp in-character command radio transmission for objective activation & remaining completions
  const lead = COMMAND_LEAD_VOICES[commandId];
  const missionNum = missionDef?.index ?? 1;
  const useSecondary =
    (commandId === 'ironbloom' && missionNum >= 7) ||
    (commandId === 'chitin' && event === 'activated') ||
    (commandId === 'rustborn' && missionNum >= 6 && event === 'completed');
  const speakerId = useSecondary ? lead.secondarySpeakerId : lead.primarySpeakerId;
  const { speaker, roleLabel } = resolveSpeakerDisplay(speakerId, commandId);
  const locClause = landmark ? `${landmark}${coord ? ` (${coord})` : ''}` : coord ? `sector ${coord}` : 'the line';

  let text: string;
  if (event === 'activated') {
    switch (commandId) {
      case 'ironbloom':
        text = `New shop order on the board — ${cleanTitle} at ${locClause}. Keep the column moving.`;
        break;
      case 'glassbone':
        text = `Next stop on the route sheet: ${cleanTitle} by ${locClause}. Stay level with the glass.`;
        break;
      case 'chitin':
        text = `Listen past the chorus — ${cleanTitle} ahead at ${locClause}. Step where the stone stays warm.`;
        break;
      case 'aurelia':
        text = `Updating the active ledger: ${cleanTitle} at ${locClause}. Keep telemetry clean.`;
        break;
      case 'rustborn':
        text = `Shifting gears — ${cleanTitle} over by ${locClause}. Keep the axle out of the ditch.`;
        break;
    }
  } else {
    switch (commandId) {
      case 'ironbloom':
        text = `${cleanTitle} logged and stamped at ${locClause}. Time card’s clean.`;
        break;
      case 'glassbone':
        text = `${cleanTitle} signed and witnessed at ${locClause}. Proof of delivery holds.`;
        break;
      case 'chitin':
        text = `${cleanTitle} settled at ${locClause}. The brood remembers the mark.`;
        break;
      case 'aurelia':
        text = `${cleanTitle} confirmed on the record at ${locClause}. Standing by for next entry.`;
        break;
      case 'rustborn':
        text = `${cleanTitle} squared away at ${locClause}. Put the receipt under the wiper.`;
        break;
    }
  }

  return makeDispatch({
    id: dispatchId,
    speaker,
    roleLabel,
    text,
    coord,
    sfxCueId: event === 'completed' ? lead.radioSfxCueId : undefined,
  });
}

/**
 * Resolves an in-character witness caption when a field discovery is recorded in live play.
 */
export function resolveDiscoveryDispatch(
  commandId: CampaignCommandId,
  missionId: CampaignChapterId | string,
  discoveryId: string,
  title: string,
  summary: string,
  coord?: SurveyGridCoord
): LiveCampaignRadioDispatch {
  const lead = COMMAND_LEAD_VOICES[commandId];
  const { speaker, roleLabel } = resolveSpeakerDisplay(lead.witnessSpeakerId, commandId);
  const cleanTitle = title.trim() || discoveryId;
  const cleanSummary = summary.trim();

  let witnessPrefix: string;
  switch (commandId) {
    case 'ironbloom':
      witnessPrefix = `Chalked it in the margin — ${cleanTitle}`;
      break;
    case 'glassbone':
      witnessPrefix = `Witnessed on the courier slip — ${cleanTitle}`;
      break;
    case 'chitin':
      witnessPrefix = `Marked apart from the choir — ${cleanTitle}`;
      break;
    case 'aurelia':
      witnessPrefix = `Entered in the second column — ${cleanTitle}`;
      break;
    case 'rustborn':
      witnessPrefix = `Tucked in the glovebox — ${cleanTitle}`;
      break;
  }

  const text = cleanSummary ? `${witnessPrefix}: ${cleanSummary}` : `${witnessPrefix}.`;

  return makeDispatch({
    id: `radio:discovery:${missionId}:${discoveryId}`,
    speaker,
    roleLabel,
    text,
    coord,
    sfxCueId: lead.discoverySfxCueId,
  });
}

function normalizeCoordSet(
  coords: ReadonlySet<SurveyGridCoord> | readonly SurveyGridCoord[] | undefined
): ReadonlySet<SurveyGridCoord> {
  if (!coords) return new Set();
  if (coords instanceof Set) return coords;
  return new Set(coords);
}

function unwrapFeedItem(item: LiveCampaignRadioDispatch | LiveRadioFeedItemInput): LiveRadioFeedItemInput {
  if ('dispatch' in item) {
    return item;
  }
  return { dispatch: item };
}

function defaultCellWorldCenter(coord: SurveyGridCoord, worldSpan: number): { readonly x: number; readonly z: number } {
  const colChar = coord[0] as (typeof SURVEY_GRID_COLS)[number];
  const rowChar = coord.slice(1) as (typeof SURVEY_GRID_ROWS)[number];
  const colIdx = Math.max(0, SURVEY_GRID_COLS.indexOf(colChar));
  const rowIdx = Math.max(0, SURVEY_GRID_ROWS.indexOf(rowChar));
  return {
    x: ((colIdx + 0.5) / SURVEY_GRID_COLS.length) * worldSpan,
    z: ((rowIdx + 0.5) / SURVEY_GRID_ROWS.length) * worldSpan,
  };
}

function worldPointToSurveyCoord(wx: number, wz: number, worldSpan: number): SurveyGridCoord | null {
  if (!Number.isFinite(wx) || !Number.isFinite(wz) || worldSpan <= 0) return null;
  if (wx < 0 || wz < 0 || wx > worldSpan || wz > worldSpan) return null;
  const colIdx = Math.min(
    SURVEY_GRID_COLS.length - 1,
    Math.max(0, Math.floor((wx / worldSpan) * SURVEY_GRID_COLS.length))
  );
  const rowIdx = Math.min(
    SURVEY_GRID_ROWS.length - 1,
    Math.max(0, Math.floor((wz / worldSpan) * SURVEY_GRID_ROWS.length))
  );
  return `${SURVEY_GRID_COLS[colIdx]}${SURVEY_GRID_ROWS[rowIdx]}`;
}

const DIEGETIC_SFX_CAPTION_BY_ID: Readonly<Record<string, string>> = Object.freeze({
  'comm:sfx:foundry-hammer-horns': 'Foundry shift horns echoing over drop hammers',
  'comm:sfx:cooling-steel-ticks': 'Cooling steel ticking across the casting beds',
  'comm:sfx:suspended-piano-plank': 'Upright piano chord resonating beneath the bridgehead',
  'comm:sfx:maglev-tannoy-lid': 'Platform tannoy hum and under-track hatch clatter',
  'comm:sfx:rolling-mill-whistle-cut': 'Rolling-mill steam whistle cutting sharply',
  'comm:sfx:quarry-whistle-dual-mic': 'Quarry shift whistle echoing off wet stone',
  'comm:sfx:foundry-gate-brakes-chalk': 'Heavy iron gate brakes locking on the sill',
  'comm:sfx:ironbloom-home-kettle-cards': 'Kettle whistle and time cards stamping in the rack',
  'comm:sfx:glassbone-knit-catcher-coin': 'Coin ringing into the woven fare catcher',
  'comm:sfx:glassbone-bottle-tones': 'Glass medicine vials chiming on the counter',
  'camp:sfx:shutter-latch-phone': 'Iron shutter latch clicking behind a ringing handset',
  'comm:sfx:glassbone-water-door-brushes': 'Flood-door brushes sweeping across wet tile',
  'camp:sfx:wet-parcel-ring': 'Damp parcel bell ringing at the counter',
  'comm:sfx:glassbone-bath-shoes-freight': 'Wooden bath clogs clattering by the freight lift',
  'comm:sfx:chitin-spoon-empty-cup': 'Single metal spoon tapping an empty tin cup',
  'comm:sfx:chitin-fare-gate-six-tooth': 'Six-tooth turnstile clicking one notch',
  'comm:sfx:chitin-tap-shutoff-bite': 'Water valve shutting off over dry stone',
  'comm:sfx:chitin-wet-hood-drip': 'Condensation dripping onto tunnel plating',
  'comm:sfx:chitin-filter-pipes-feet': 'Brass filter pipes humming underfoot',
  'camp:sfx:harbor-flood-gate': 'Harbor sluice gate groaning against the tide',
  'comm:sfx:aurelia-dawn-glass-nails': 'Rain tapping against high atrium glass',
  'camp:sfx:white-front-crystal-crack': 'Frost crystals cracking along the seawall',
  'comm:sfx:rustborn-printer-concrete': 'Impact printer hammering paper ribbon over concrete',
  'comm:sfx:aurelia-ballot-drum-breath': 'Brass ballot drum turning in the hall',
  'comm:sfx:aurelia-pier-shelter-bird': 'Seabird calling under the gilded pier canopy',
  'comm:sfx:aurelia-home-draining-piano': 'Distant upright piano echoing down a draining terrace',
  'comm:sfx:rustborn-gearbox-belt-sign': 'Idling diesel fan belt and swinging tin sign',
  'comm:sfx:rustborn-tin-pavement-bell': 'Roadside service bell ringing on asphalt',
  'comm:sfx:rustborn-closing-knock': 'Knuckles rapping twice on a painted door',
  'comm:sfx:last-lift-lathe-brass-bell': 'Operating-booth brass freight bell ringing clear',
  'camp:amb:core-socket-hum': 'Low containment hum rising from the Core socket',
  'chime:2note:ironbloom': 'Two-note cast-iron departure chime hanging unresolved',
  'chime:2note:glassbone': 'Two-note optical-glass departure chime hanging unresolved',
  'chime:2note:chitin': 'Two-note subterranean departure chime hanging unresolved',
  'chime:2note:aurelia': 'Two-note orbital telemetry chime hanging unresolved',
  'chime:2note:rustborn': 'Two-note roadside departure chime hanging unresolved',
});

function describeDispatchSound(dispatch: LiveCampaignRadioDispatch): string {
  if (!dispatch.sfxCueId) return '';
  return DIEGETIC_SFX_CAPTION_BY_ID[dispatch.sfxCueId] ?? '';
}

/**
 * Pure FoW-safe knowledge and caption builder for `campaignHud.ts` (`knowledgeGate.ts`).
 *
 * - Coordinates in `visibleCoords` project at `current_sight`: `voice_line` ONLY when
 *   a spoken `voiceCueId` recording is attached, `local_audio` when an unvoiced field
 *   `sfxCueId` cue is attached, or `phone_call` for text-only radio dispatches.
 * - Coordinates in `exploredCoords` / `briefedCoords` (out of current sight) project as
 *   `known_address_or_rumor` (`phone_call` / `dispatcher_note`), never claiming live sight.
 * - Unexplored coordinates NEVER enter `world`, `hudObservation`, or `captionObservation`:
 *   sight-required local cues are suppressed completely, while command-wide radio dispatches
 *   project as district `public_broadcast` captions with `coord: null`.
 */
export function buildFoWSafeKnowledgeAndCaptions(
  params: BuildFoWSafeKnowledgeParams
): FoWSafeKnowledgeAndCaptionsResult {
  const viewerTeam = params.viewerTeam ?? 0;
  const tick = params.tick ?? params.sim?.tick ?? 0;
  const timeSec = params.timeSec ?? params.sim?.time ?? 0;
  const tileSize = params.sim?.map?.tileSize ?? params.sim?.tileSize ?? 2;
  const mapTiles = params.sim?.map?.size ?? params.sim?.map?.width ?? CAMPAIGN_WORLD_TILE_SIZE;
  const worldSpan = Math.max(10, mapTiles * tileSize);

  const visibleSet = normalizeCoordSet(params.visibleCoords);
  const exploredRaw = normalizeCoordSet(params.exploredCoords);
  const briefedSet = normalizeCoordSet(params.briefedCoords);
  const exploredSet = new Set<SurveyGridCoord>([...exploredRaw, ...visibleSet]);

  const resolveCenter = (coord: SurveyGridCoord): { readonly x: number; readonly z: number } =>
    params.cellCenters?.[coord] ?? defaultCellWorldCenter(coord, worldSpan);

  // Build nearest-center reverse lookup when custom cellCenters are supplied so fog checks match 1:1.
  const customCenters = params.cellCenters;
  const resolveCoordAtWorld = (wx: number, wz: number): SurveyGridCoord | null => {
    if (customCenters) {
      let bestCoord: SurveyGridCoord | null = null;
      let bestDist = Infinity;
      for (const coord of SURVEY_GRID_COORDS) {
        const pt = customCenters[coord];
        if (!pt) continue;
        const d = Math.hypot(wx - pt.x, wz - pt.z);
        if (d < bestDist) {
          bestDist = d;
          bestCoord = coord;
        }
      }
      if (bestCoord && bestDist <= worldSpan * 0.25) {
        return bestCoord;
      }
    }
    return worldPointToSurveyCoord(wx, wz, worldSpan);
  };

  const hasExplicitCoordSets = params.visibleCoords !== undefined || params.exploredCoords !== undefined;
  const baseFog = params.sim?.fog ?? null;

  const checkWorldFog = (
    wx: number,
    wz: number,
    coordSet: ReadonlySet<SurveyGridCoord>,
    fallback?: (x: number, z: number) => boolean
  ): boolean => {
    if (hasExplicitCoordSets) {
      const coord = resolveCoordAtWorld(wx, wz);
      return Boolean(coord && coordSet.has(coord));
    }
    return typeof fallback === 'function' ? Boolean(fallback(wx, wz)) : false;
  };

  const checkTileFog = (
    tx: number,
    tz: number,
    coordSet: ReadonlySet<SurveyGridCoord>,
    fallback?: (x: number, z: number) => boolean
  ): boolean => {
    if (hasExplicitCoordSets) {
      const coord = resolveCoordAtWorld((tx + 0.5) * tileSize, (tz + 0.5) * tileSize);
      return Boolean(coord && coordSet.has(coord));
    }
    return typeof fallback === 'function' ? Boolean(fallback(tx, tz)) : false;
  };

  const syntheticFog: CampaignFogLike = {
    isWorldVisible: (wx: number, wz: number): boolean =>
      checkWorldFog(wx, wz, visibleSet, baseFog?.isWorldVisible?.bind(baseFog)),
    isVisible: (tx: number, tz: number): boolean => checkTileFog(tx, tz, visibleSet, baseFog?.isVisible?.bind(baseFog)),
    isWorldExplored: (wx: number, wz: number): boolean =>
      checkWorldFog(wx, wz, exploredSet, baseFog?.isWorldExplored?.bind(baseFog)),
    isExplored: (tx: number, tz: number): boolean =>
      checkTileFog(tx, tz, exploredSet, baseFog?.isExplored?.bind(baseFog)),
  };

  const gatedSim: CampaignKnowledgeSimLike = {
    ...(params.sim ?? {}),
    tick,
    time: timeSec,
    tileSize,
    localTeam: viewerTeam,
    playerTeam: viewerTeam,
    fog: syntheticFog,
  };

  const sensoryCues: CampaignSensoryCue[] = [];
  const publicDispatches: CampaignPublicDispatch[] = [];
  const knownRumors: CampaignRumorOrAddress[] = [];
  const receivedPhoneCallIds: string[] = [];
  const receivedDispatchIds: string[] = [];

  for (let i = 0; i < params.dispatches.length; i++) {
    const item = unwrapFeedItem(params.dispatches[i]);
    const d = item.dispatch;
    const emittedAtTick = item.emittedAtTick ?? tick;
    const emittedAtSimSec = item.emittedAtSimSec ?? timeSec;
    const speakerDisplay = d.roleLabel ? `${d.speaker} · ${d.roleLabel}` : d.speaker;
    const soundDescription = describeDispatchSound(d);
    const audioCueId = d.voiceCueId ?? d.sfxCueId;
    const coord = d.coord;

    const hasVoiceRecording = Boolean(d.voiceCueId);
    const hasSfxCue = Boolean(d.sfxCueId);
    const inSight = Boolean(coord && visibleSet.has(coord));
    const inExploredOrBriefed = Boolean(coord && !inSight && (exploredSet.has(coord) || briefedSet.has(coord)));

    if (inSight && coord && (hasVoiceRecording || hasSfxCue)) {
      const center = resolveCenter(coord);
      sensoryCues.push({
        id: d.id,
        channel: hasVoiceRecording ? 'voice_line' : 'local_audio',
        emittedAtTick,
        emittedAtSimSec,
        x: center.x,
        z: center.z,
        coord,
        ...(audioCueId ? { audioCueId } : {}),
        soundDescription,
        verbatimText: d.text,
        speaker: speakerDisplay,
      });
      continue;
    }

    if (item.requiresSight) {
      // Strictly suppress local sight-gated cues when their sector is not in live allied vision.
      if (coord) {
        const center = resolveCenter(coord);
        sensoryCues.push({
          id: d.id,
          channel: hasVoiceRecording ? 'voice_line' : 'local_audio',
          emittedAtTick,
          emittedAtSimSec,
          x: center.x,
          z: center.z,
          ...(audioCueId ? { audioCueId } : {}),
          soundDescription,
          verbatimText: d.text,
          speaker: speakerDisplay,
        });
      }
      continue;
    }

    if ((inSight || inExploredOrBriefed) && coord) {
      const rumorId = `rumor:${d.id}`;
      const isBriefed = briefedSet.has(coord) && !exploredSet.has(coord);
      knownRumors.push({
        id: rumorId,
        kind: isBriefed ? 'briefing_survey' : 'dispatcher_note',
        label: d.speaker,
        coord,
        source: speakerDisplay,
        reportedAtTick: emittedAtTick,
        reportedAtSimSec: emittedAtSimSec,
        claim: d.text,
        stale: !isBriefed,
      });
      receivedPhoneCallIds.push(d.id);
      sensoryCues.push({
        id: d.id,
        channel: 'phone_call',
        emittedAtTick,
        emittedAtSimSec,
        phoneReportId: rumorId,
        ...(audioCueId ? { audioCueId } : {}),
        soundDescription,
        verbatimText: d.text,
        speaker: speakerDisplay,
      });
      continue;
    }

    // District / command radio transmission (unexplored coordinates stripped completely).
    const pubId = `pub:${d.id}`;
    receivedDispatchIds.push(pubId);
    publicDispatches.push({
      id: pubId,
      channel: d.roleLabel ?? (params.commandId ? FACTION_CALLSIGNS[params.commandId].factionName : 'Command Radio'),
      scope: 'district',
      issuedAtTick: emittedAtTick,
      issuedAtSimSec: emittedAtSimSec,
      headline: d.speaker,
      verbatimText: d.text,
      soundDescription,
    });
    sensoryCues.push({
      id: d.id,
      channel: 'public_broadcast',
      emittedAtTick,
      emittedAtSimSec,
      dispatchId: pubId,
      ...(audioCueId ? { audioCueId } : {}),
      soundDescription,
      verbatimText: d.text,
      speaker: speakerDisplay,
    });
  }

  const baseWorld = params.sim?.campaignKnowledge ?? null;
  const prevLedger = baseWorld?.teamLedgers[viewerTeam];
  const mergedLedger: CampaignTeamKnowledgeLedger = {
    team: viewerTeam,
    rememberedStructures: prevLedger?.rememberedStructures ?? {},
    rememberedBridges: prevLedger?.rememberedBridges ?? {},
    witnessedClues: prevLedger?.witnessedClues ?? {},
    knownRumors: [...(prevLedger?.knownRumors ?? []), ...knownRumors],
    receivedPhoneCallIds: [...(prevLedger?.receivedPhoneCallIds ?? []), ...receivedPhoneCallIds],
    receivedDispatchIds: [...(prevLedger?.receivedDispatchIds ?? []), ...receivedDispatchIds],
  };

  const world: CampaignKnowledgeWorld = {
    scenarioId: params.scenarioId,
    boundary: baseWorld?.boundary ?? DEFAULT_KNOWLEDGE_BOUNDARY,
    clues: baseWorld?.clues ?? [],
    contacts: baseWorld?.contacts ?? [],
    structures: baseWorld?.structures ?? [],
    bridges: baseWorld?.bridges ?? [],
    publicDispatches: [...(baseWorld?.publicDispatches ?? []), ...publicDispatches],
    sensoryCues: [...(baseWorld?.sensoryCues ?? []), ...sensoryCues],
    ...(baseWorld?.activeScans ? { activeScans: baseWorld.activeScans } : {}),
    teamLedgers: {
      ...(baseWorld?.teamLedgers ?? {}),
      [viewerTeam]: mergedLedger,
    },
  };

  const viewer = createCampaignKnowledgeViewer({
    viewerTeam,
    ignoreFog: false,
    mode: 'player',
  });

  const knowledgeContext: CampaignKnowledgeContext = Object.freeze({
    sim: gatedSim,
    world,
    viewer,
  });

  const hudObservation = projectCampaignHudObservation(gatedSim, world, viewer);
  const captionObservation = projectCampaignCaptionObservation(gatedSim, world, viewer);

  return Object.freeze({
    knowledgeContext,
    hudObservation,
    captionObservation,
  });
}
