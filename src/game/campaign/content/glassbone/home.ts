/**
 * Playable Glassbone Collective Home ("The dead-letter office") and all three
 * optional Garment Ward assignments (#352):
 *   1. After M1 (The long way round) — "Do not bend"
 *   2. After M4 (Signed in passing)  — "Care of the bearer"
 *   3. After M7 (Damages)            — "Three minutes of street"
 *
 * Composes `#330` authored 25-cell campaign maps, `#335` rehearsal runner specs,
 * and `#342` walkable home session / favor persistence / archive replay isolation.
 *
 * Pure deterministic domain module:
 * zero DOM, storage, fs, net, engine/render, UI, factionLore, or i18n imports.
 */

import {
  openHomeSessionFromStore,
  readCommandHomeFavorLedger,
  type CampaignHomeCommitResult,
  type CampaignHomeDepartResult,
  type CampaignHomeSession,
} from '../../homes/index.js';
import {
  loadCampaignMap,
  validateCampaignMapLayout,
  type CampaignCellSpec,
  type CampaignCellSurface,
  type CampaignGameMap,
  type CampaignMapSpec,
  type CampaignMapValidationResult,
  type CampaignMovementClass,
} from '../../../map/campaign/index.js';
import type { CampaignCommandProfileRecord, CampaignProfileStore } from '../../profiles.js';
import type { CampaignRehearsalRequest } from '../../rehearsal/types.js';
import {
  SURVEY_GRID_COORDS,
  type CampaignHomeVisitId,
  type CampaignHomeVisitIndex,
  type SurveyGridCoord,
} from '../../types.js';

export const DEAD_LETTER_OFFICE_SCHEMA_VERSION = 1 as const;
export const GLASSBONE_HOME_ID = 'glassbone-home' as const;
export const GLASSBONE_HOME_SOURCE_SHEET = 'docs/campaign/operations/glassbone/home.md' as const;

export type DeadLetterOfficeStageId = 'after_m1' | 'after_m4' | 'after_m7' | 'after_ending';
export type PellChairPosition = 'by_stop' | 'platform_end';
export type HotPressStateId = 'press_state_dry_standby' | 'press_state_wet_shirt_steam';
export type StreetSlideId =
  | 'fish_seller'
  | 'tram_stop'
  | 'tied_dog'
  | 'dry_cleaner_awning'
  | 'freight_lift'
  | 'back_alley';
export type StreetReconstructionKind = 'fish_and_tram' | 'back_alley_turn';
export type OutdoorScreenState = 'changing_storefronts' | 'blank_apron' | 'solitary_back_alley' | 'brown_dog_in_rain';

export interface DeadLetterCaptionCue {
  readonly seq: number;
  readonly audioCueId: string;
  readonly variantId?: string;
  readonly visibleSignalKind: string;
  readonly visualEquivalent: string;
  readonly captionText: string;
  readonly silentPlaySufficient: true;
}

export interface DeadLetterOfficeArtHooks {
  readonly homeId: typeof GLASSBONE_HOME_ID;
  readonly sourceSheet: typeof GLASSBONE_HOME_SOURCE_SHEET;
  readonly onHandProps: readonly ['alleyWeaveMill', 'skybridgeTwin', 'alleyRecordStall', 'vertSignTower'];
  readonly commissions: readonly [
    'comm-paper-receipt-and-stamp-kit',
    'comm-platform-crowds-and-seated-actors',
    'comm-working-shutters-and-windows',
    'comm-glassbone-optical-and-mirror-rig',
    'comm-faction-audio-foley-pack',
  ];
  readonly audio: {
    readonly homeMusicIds: readonly ['music:azure-overpass', 'music:glassbone-resonance'];
    readonly postFractureMusicIds: readonly ['comm:score:glassbone-piano-lesson', 'music:glass-atrium'];
    readonly rainAmbienceCueId: 'sfx:amb_rain_metal';
    readonly hotPressCueId: 'comm:amb:glassbone-home-hot-press';
    readonly hotPressDryVariantId: 'press_state_dry_standby';
    readonly hotPressWetVariantId: 'press_state_wet_shirt_steam';
    readonly chimeCueId: 'chime:2note:glassbone';
    readonly voiceCastCueId: 'comm:voice:glassbone-cast';
    readonly missedVisit1VoiceLineId: 'voice:pell:optional-route-bark';
  };
}

export const DEAD_LETTER_OFFICE_ART_HOOKS: DeadLetterOfficeArtHooks = Object.freeze({
  homeId: GLASSBONE_HOME_ID,
  sourceSheet: GLASSBONE_HOME_SOURCE_SHEET,
  onHandProps: Object.freeze(['alleyWeaveMill', 'skybridgeTwin', 'alleyRecordStall', 'vertSignTower'] as const),
  commissions: Object.freeze([
    'comm-paper-receipt-and-stamp-kit',
    'comm-platform-crowds-and-seated-actors',
    'comm-working-shutters-and-windows',
    'comm-glassbone-optical-and-mirror-rig',
    'comm-faction-audio-foley-pack',
  ] as const),
  audio: Object.freeze({
    homeMusicIds: Object.freeze(['music:azure-overpass', 'music:glassbone-resonance'] as const),
    postFractureMusicIds: Object.freeze(['comm:score:glassbone-piano-lesson', 'music:glass-atrium'] as const),
    rainAmbienceCueId: 'sfx:amb_rain_metal',
    hotPressCueId: 'comm:amb:glassbone-home-hot-press',
    hotPressDryVariantId: 'press_state_dry_standby',
    hotPressWetVariantId: 'press_state_wet_shirt_steam',
    chimeCueId: 'chime:2note:glassbone',
    voiceCastCueId: 'comm:voice:glassbone-cast',
    missedVisit1VoiceLineId: 'voice:pell:optional-route-bark',
  }),
});

export interface DeadLetterOfficeStageSnapshot {
  readonly stageId: DeadLetterOfficeStageId;
  readonly visitId: CampaignHomeVisitId | null;
  readonly assignmentTitle: string | null;
  readonly mailStackHeight: number;
  readonly pellChairPosition: PellChairPosition;
  readonly pellChairCoord: SurveyGridCoord;
  readonly officeEmptySeatOccupied: false;
  readonly southLaneState: OutdoorScreenState;
  readonly musicCueId: string;
  readonly ambienceCueIds: readonly string[];
  readonly hotPressDefaultState: HotPressStateId;
  readonly activeCommissionIds: readonly string[];
  readonly scenerySummary: string;
  readonly ambientCaption: string;
  readonly visualAmbientCue: string;
}

export const DEAD_LETTER_OFFICE_STAGES: Readonly<Record<DeadLetterOfficeStageId, DeadLetterOfficeStageSnapshot>> =
  Object.freeze({
    after_m1: Object.freeze({
      stageId: 'after_m1',
      visitId: 'glassbone-visit-1',
      assignmentTitle: 'Do not bend',
      mailStackHeight: 1,
      pellChairPosition: 'by_stop',
      pellChairCoord: 'A3',
      officeEmptySeatOccupied: false,
      southLaneState: 'changing_storefronts',
      musicCueId: 'music:azure-overpass',
      ambienceCueIds: Object.freeze(['sfx:amb_rain_metal', 'comm:amb:glassbone-home-hot-press']),
      hotPressDefaultState: 'press_state_dry_standby',
      activeCommissionIds: Object.freeze(['comm-paper-receipt-and-stamp-kit', 'comm-faction-audio-foley-pack']),
      scenerySummary:
        'Drying sheets hide the piano-teacher sign north of the public stair; Pell sits close by the tram stop while the rain mailbox feeds the growing mail-stack seat.',
      ambientCaption:
        '[Room Tone] Warm dry ironing press idling downstairs under steady rain on tiled eaves; laundry lines tug three mast aerials.',
      visualAmbientCue: 'Pale vapor curl from pressing-room grate; rhythmic sway arcs over three fallen-mast aerials.',
    }),
    after_m4: Object.freeze({
      stageId: 'after_m4',
      visitId: 'glassbone-visit-2',
      assignmentTitle: 'Care of the bearer',
      mailStackHeight: 4,
      pellChairPosition: 'by_stop',
      pellChairCoord: 'A3',
      officeEmptySeatOccupied: false,
      southLaneState: 'changing_storefronts',
      musicCueId: 'music:glassbone-resonance',
      ambienceCueIds: Object.freeze(['sfx:amb_rain_metal', 'comm:amb:glassbone-home-hot-press']),
      hotPressDefaultState: 'press_state_wet_shirt_steam',
      activeCommissionIds: Object.freeze([
        'comm-platform-crowds-and-seated-actors',
        'comm-working-shutters-and-windows',
        'comm-faction-audio-foley-pack',
      ]),
      scenerySummary:
        'Four canal staircases wear competing brass plaques beneath open apartment windows facing the fallen radio mast; hot starch steams into the pressing drain.',
      ambientCaption:
        '[Room Tone] Wet shirt hissing under the hot ironing press; muffled household replies drifting from four tenement windows.',
      visualAmbientCue:
        'Thick white steam burst at pressing drain; four apartment shutters opening with visible weather vane, parrot, and sill pot.',
    }),
    after_m7: Object.freeze({
      stageId: 'after_m7',
      visitId: 'glassbone-visit-3',
      assignmentTitle: 'Three minutes of street',
      mailStackHeight: 7,
      pellChairPosition: 'platform_end',
      pellChairCoord: 'A1',
      officeEmptySeatOccupied: false,
      southLaneState: 'blank_apron',
      musicCueId: 'music:azure-overpass',
      ambienceCueIds: Object.freeze(['sfx:amb_rain_metal', 'comm:amb:glassbone-home-hot-press']),
      hotPressDefaultState: 'press_state_dry_standby',
      activeCommissionIds: Object.freeze(['comm-glassbone-optical-and-mirror-rig', 'comm-faction-audio-foley-pack']),
      scenerySummary:
        'Pell has moved her chair up to the end of the platform since Mission 5. The south lane is a blank apron chalked with five rectangles beside a slide projector and shoebox of transparencies.',
      ambientCaption:
        '[Room Tone] Quiet dry ironing press hum, steady drizzle on brick, and soft mechanical clicks from the street slide projector.',
      visualAmbientCue:
        'Five chalk rectangles lit by projector beam on blank south apron; Pell’s chair stands alone at the north platform end.',
    }),
    after_ending: Object.freeze({
      stageId: 'after_ending',
      visitId: null,
      assignmentTitle: null,
      mailStackHeight: 9,
      pellChairPosition: 'platform_end',
      pellChairCoord: 'A1',
      officeEmptySeatOccupied: false,
      southLaneState: 'brown_dog_in_rain',
      musicCueId: 'comm:score:glassbone-piano-lesson',
      ambienceCueIds: Object.freeze(['sfx:amb_rain_metal', 'comm:amb:glassbone-home-hot-press']),
      hotPressDefaultState: 'press_state_dry_standby',
      activeCommissionIds: Object.freeze([
        'comm-glassbone-optical-and-mirror-rig',
        'comm-paper-receipt-and-stamp-kit',
        'comm-faction-audio-foley-pack',
      ]),
      scenerySummary:
        'The mail stack stops growing. Pell’s chair stands at the far platform end while the empty seat inside the office stays empty in every collected account.',
      ambientCaption:
        '[Room Tone] Distant solo keyboard scale over dry pressing-room warmth and rain tapping Garment Ward eaves.',
      visualAmbientCue:
        'Unoccupied office chair beside stopped mail stack; outdoor pavement wall preserves the final projection screen.',
    }),
  });

export function resolveDeadLetterOfficeStage(
  profile: CampaignCommandProfileRecord,
  explicitStage?: DeadLetterOfficeStageId
): DeadLetterOfficeStageSnapshot {
  if (explicitStage) {
    return buildStageWithProfileMemory(DEAD_LETTER_OFFICE_STAGES[explicitStage], profile);
  }
  if (profile.endingCompleted) {
    return buildStageWithProfileMemory(DEAD_LETTER_OFFICE_STAGES.after_ending, profile);
  }
  const done = new Set(profile.completedMissionIds);
  if (done.has('glassbone-07')) {
    return buildStageWithProfileMemory(DEAD_LETTER_OFFICE_STAGES.after_m7, profile);
  }
  if (done.has('glassbone-04')) {
    const base = DEAD_LETTER_OFFICE_STAGES.after_m4;
    if (done.has('glassbone-05')) {
      return Object.freeze({ ...base, pellChairPosition: 'platform_end' as const, pellChairCoord: 'A1' as const });
    }
    return base;
  }
  return DEAD_LETTER_OFFICE_STAGES.after_m1;
}

function buildStageWithProfileMemory(
  base: DeadLetterOfficeStageSnapshot,
  profile: CampaignCommandProfileRecord
): DeadLetterOfficeStageSnapshot {
  if (base.stageId !== 'after_ending') return base;
  const v3Record = profile.homeVisitRecords['glassbone-visit-3'];
  let southLaneState: OutdoorScreenState = 'blank_apron';
  if (v3Record?.state === 'completed') {
    southLaneState =
      profile.localStoryFlags['glassbone.outdoor_screen_dog'] === true ? 'brown_dog_in_rain' : 'solitary_back_alley';
  }
  return Object.freeze({ ...base, southLaneState });
}

// ============================================================================
// Authored 25-Cell 40x65 Map — Garment Ward Vertical Slice (#330)
// ============================================================================

const GROUND_AND_HOVER: readonly CampaignMovementClass[] = ['infantry', 'wheeled', 'tracked', 'hover', 'air'];
const ALL_MOVE_CLASSES: readonly CampaignMovementClass[] = [
  'infantry',
  'wheeled',
  'tracked',
  'hover',
  'amphibious',
  'air',
];

interface GarmentCellDef {
  readonly name: string;
  readonly surface: CampaignCellSurface;
  readonly elevation: number;
  readonly landmarkKind?: CampaignCellSpec['landmarkKind'];
  readonly tags?: readonly string[];
  readonly props?: CampaignCellSpec['props'];
}

const GARMENT_WARD_CELLS: Readonly<Record<SurveyGridCoord, GarmentCellDef>> = {
  A1: {
    name: 'North Platform End',
    surface: 'street',
    elevation: 0.24,
    tags: ['platform_end', 'pell_post_m5'],
    props: [{ type: 'vertSignTower', u: 0.14, v: 0.14, yaw: 0 }],
  },
  B1: { name: 'West Tenement Roof', surface: 'courtyard', elevation: 0.24, tags: ['tenement_north'] },
  C1: {
    name: 'Piano Teacher Sign & Drying Sheets',
    surface: 'courtyard',
    elevation: 0.32,
    landmarkKind: 'scene',
    tags: ['piano_ad', 'drying_sheets', 'public_stair_top'],
  },
  D1: {
    name: 'Loom District Eaves',
    surface: 'courtyard',
    elevation: 0.48,
    tags: ['loom_district'],
    props: [{ type: 'alleyWeaveMill', u: 0.84, v: 0.14, yaw: 0 }],
  },
  E1: { name: 'Upper Roof Window & Mast Crown', surface: 'courtyard', elevation: 0.78, tags: ['roof_window', 'mast'] },

  A2: {
    name: 'Tram Timetable Stop',
    surface: 'street',
    elevation: 0.24,
    landmarkKind: 'base',
    tags: ['departure_bay', 'timetable', 'apron'],
    props: [{ type: 'campaign_sign_civic_stop', u: 0.14, v: 0.16, yaw: 0 }],
  },
  B2: { name: 'Rain Mailbox Landing', surface: 'courtyard', elevation: 0.24, tags: ['rain_mailbox'] },
  C2: {
    name: 'Rain-Fed Letter Chute',
    surface: 'courtyard',
    elevation: 0.24,
    landmarkKind: 'junction',
    tags: ['job_accept_spot', 'letter_chute'],
    props: [{ type: 'campaign_paint_loading_bay', u: 0.84, v: 0.16, yaw: 0 }],
  },
  D2: { name: 'North Mast Fitting Bay', surface: 'courtyard', elevation: 0.52, tags: ['fitting_bay_north'] },
  E2: {
    name: 'Upper Fallen Mast & First Aerial',
    surface: 'courtyard',
    elevation: 0.78,
    tags: ['fallen_mast', 'aerial_1'],
    props: [{ type: 'skybridgeTwin', u: 0.86, v: 0.14, yaw: 0 }],
  },

  A3: {
    name: 'Tram Terminus & Pell’s Chair',
    surface: 'street',
    elevation: 0.24,
    tags: ['tram_terminus', 'pell_chair'],
  },
  B3: {
    name: 'Dead-Letter Office & Mail-Stack Seat',
    surface: 'courtyard',
    elevation: 0.24,
    tags: ['roster_board', 'mail_stack', 'empty_seat'],
  },
  C3: {
    name: 'Boardinghouse Narrow Passage',
    surface: 'courtyard',
    elevation: 0.24,
    tags: ['boardinghouse_passage', 'short_route'],
  },
  D3: {
    name: 'Steaming Pressing Room & Hot Drain',
    surface: 'courtyard',
    elevation: 0.24,
    tags: ['pressing_room', 'hot_drain', 'hot_press'],
  },
  E3: {
    name: 'Mid Mast Lookout & Drying Mats',
    surface: 'courtyard',
    elevation: 0.78,
    tags: ['fallen_mast', 'drying_mats', 'aerial_2', 'mast_lookout'],
  },

  A4: { name: 'West Canal Steps Plaque', surface: 'street', elevation: 0.24, tags: ['stair_candidate_1'] },
  B4: {
    name: 'Record Shop Canal Steps',
    surface: 'street',
    elevation: 0.24,
    tags: ['stair_candidate_2', 'record_shop'],
    props: [{ type: 'alleyRecordStall', u: 0.14, v: 0.16, yaw: 0 }],
  },
  C4: {
    name: 'Tiled Public Stair & Windows',
    surface: 'street',
    elevation: 0.24,
    tags: ['public_line', 'public_stair', 'tenement_windows'],
  },
  D4: {
    name: 'South Fitting Bay & East Steps',
    surface: 'courtyard',
    elevation: 0.48,
    tags: ['fitting_bay_south', 'stair_candidate_3'],
  },
  E4: {
    name: 'Lower Mast Ramp & Canal Staircase',
    surface: 'courtyard',
    elevation: 0.56,
    tags: ['fallen_mast', 'aerial_3', 'stair_candidate_4'],
  },

  A5: { name: 'Chalk Bay One — West Storefront', surface: 'street', elevation: 0.24, tags: ['chalk_slot_0', 'apron'] },
  B5: { name: 'Chalk Bay Two — Rail & Curb', surface: 'street', elevation: 0.24, tags: ['chalk_slot_1'] },
  C5: {
    name: 'South Storefront Lane & Projection Apron',
    surface: 'street',
    elevation: 0.24,
    landmarkKind: 'district',
    tags: ['tomorrows_work', 'chalk_slot_2', 'projector_apron'],
  },
  D5: { name: 'Chalk Bay Four — Dry Cleaner Awning', surface: 'street', elevation: 0.24, tags: ['chalk_slot_3'] },
  E5: {
    name: 'Chalk Bay Five — South Lane Door & Lift',
    surface: 'street',
    elevation: 0.24,
    tags: ['chalk_slot_4', 'wooden_hand_door', 'apron'],
  },
};

function materializeGarmentCells(stage: DeadLetterOfficeStageId): Readonly<Record<SurveyGridCoord, CampaignCellSpec>> {
  const out: Record<string, CampaignCellSpec> = {};
  for (const coord of SURVEY_GRID_COORDS) {
    const def = GARMENT_WARD_CELLS[coord];
    const name =
      stage === 'after_m7' && coord === 'C5'
        ? 'Blank Projection Apron & Slide Projector'
        : stage === 'after_ending' && coord === 'C5'
          ? 'Outdoor Pavement Screen — South Apron'
          : def.name;
    out[coord] = {
      coord,
      name,
      surface: def.surface,
      elevation: def.elevation,
      buildable: false,
      noBuildReason: 'walkable_home_no_construction',
      ...(def.landmarkKind ? { landmarkKind: def.landmarkKind } : {}),
      ...(def.tags ? { tags: def.tags } : {}),
      ...(def.props ? { props: def.props } : {}),
    };
  }
  return out as Readonly<Record<SurveyGridCoord, CampaignCellSpec>>;
}

export function buildDeadLetterOfficeMapSpec(stage: DeadLetterOfficeStageId = 'after_m1'): CampaignMapSpec {
  return {
    id: stage === 'after_m1' ? 'glassbone-home' : `glassbone-home-${stage}`,
    title: 'The dead-letter office',
    districtTitle: 'Old Garment Ward (40x65 slice)',
    location: 'Above the ironing shop, Garment Ward',
    seed: 35201,
    theme: 'blackout_megaplex',
    forceNight: false,
    neonRain: true,
    footprint: { widthTiles: 40, heightTiles: 65 },
    outerWorld: {
      defaultStyle: 'receding_city',
      north: 'receding_city',
      south: 'offstage_road',
      east: 'receding_city',
      west: 'receding_city',
      cityElevation: 0.24,
      offstageDestinations: [
        { id: 'garment_upper_stair', name: 'Upper Garment Ward', edge: 'north', anchorCoord: 'C1', widthTiles: 3 },
        { id: 'tram_terminus_west', name: 'Garment Ward Tramway', edge: 'west', anchorCoord: 'A3', widthTiles: 3 },
        { id: 'canal_south_lane', name: 'Canal Storefront Lane', edge: 'south', anchorCoord: 'C5', widthTiles: 3 },
      ],
    },
    cells: materializeGarmentCells(stage),
    closedBoundaries: [],
    roads: [
      {
        id: 'tram-terminus-lane',
        name: 'West Tram Terminus Lane',
        cls: 'arterial',
        cells: ['A1', 'A2', 'A3', 'A4', 'A5'],
        widthTiles: 3,
        vehicleLane: true,
        convoyApronCells: ['A2', 'A5'],
        minConvoyApronTiles: 4,
      },
      {
        id: 'south-storefront-lane',
        name: 'South Storefront Lane',
        cls: 'arterial',
        cells: ['A5', 'B5', 'C5', 'D5', 'E5'],
        widthTiles: 3,
        vehicleLane: true,
        convoyApronCells: ['A5', 'E5'],
        minConvoyApronTiles: 4,
      },
      {
        id: 'office-cross-lane',
        name: 'Ironing Shop Cross Lane',
        cls: 'track',
        cells: ['A3', 'B3', 'C3', 'D3'],
        widthTiles: 3,
      },
    ],
    crossings: [
      {
        id: 'public-stair-c5-c4',
        name: 'Public Stair Lower Run',
        kind: 'path',
        from: 'C5',
        to: 'C4',
        widthTiles: 3,
        publicWalkway: true,
        allowedClasses: GROUND_AND_HOVER,
      },
      {
        id: 'boardinghouse-c4-c3',
        name: 'Boardinghouse Doorway',
        kind: 'alley',
        from: 'C4',
        to: 'C3',
        widthTiles: 2,
        publicWalkway: true,
        allowedClasses: GROUND_AND_HOVER,
      },
      {
        id: 'public-stair-c3-c2',
        name: 'Public Stair Chute Approach',
        kind: 'path',
        from: 'C3',
        to: 'C2',
        widthTiles: 3,
        publicWalkway: true,
        allowedClasses: GROUND_AND_HOVER,
      },
      {
        id: 'public-stair-c2-c1',
        name: 'Public Stair Piano Ad Run',
        kind: 'path',
        from: 'C2',
        to: 'C1',
        widthTiles: 3,
        publicWalkway: true,
        allowedClasses: GROUND_AND_HOVER,
      },
      {
        id: 'mast-ramp-d2-e2',
        name: 'Fallen Mast North Ramp',
        kind: 'ramp',
        from: 'D2',
        to: 'E2',
        widthTiles: 3,
        publicWalkway: true,
        allowedClasses: GROUND_AND_HOVER,
      },
      {
        id: 'mast-span-e2-e3',
        name: 'Fallen Mast Mid Span',
        kind: 'ramp',
        from: 'E2',
        to: 'E3',
        widthTiles: 3,
        publicWalkway: true,
        allowedClasses: GROUND_AND_HOVER,
      },
      {
        id: 'mast-span-e3-e4',
        name: 'Fallen Mast South Ramp',
        kind: 'ramp',
        from: 'E3',
        to: 'E4',
        widthTiles: 3,
        publicWalkway: true,
        allowedClasses: GROUND_AND_HOVER,
      },
      {
        id: 'mast-foot-e4-d4',
        name: 'Fallen Mast South Fitting Exit',
        kind: 'ramp',
        from: 'E4',
        to: 'D4',
        widthTiles: 3,
        publicWalkway: true,
        allowedClasses: GROUND_AND_HOVER,
      },
      {
        id: 'mast-crown-e2-e1',
        name: 'Upper Roof Window Approach',
        kind: 'ramp',
        from: 'E2',
        to: 'E1',
        widthTiles: 3,
        publicWalkway: true,
        allowedClasses: GROUND_AND_HOVER,
      },
    ],
    starterIncome: [],
    factionSpawns: [
      {
        id: 'glassbone-home-office',
        team: 0,
        faction: 'glassbone',
        role: 'player',
        coord: 'B3',
        facingYaw: Math.PI,
        movementClasses: ['infantry', 'wheeled', 'hover'],
      },
    ],
    accessTargets: [
      {
        id: 'gb-home-letter-chute',
        name: 'Rain-Fed Letter Chute',
        kind: 'pickup',
        coord: 'C2',
        mandatory: true,
        requiredMovementClasses: ALL_MOVE_CLASSES,
      },
      {
        id: 'gb-home-fallen-mast',
        name: 'Fallen Radio Mast & Drying Mats',
        kind: 'objective',
        coord: 'E3',
        mandatory: true,
        requiredMovementClasses: GROUND_AND_HOVER,
      },
      {
        id: 'gb-home-south-apron',
        name: 'South Storefront Lane & Projection Apron',
        kind: 'objective',
        coord: 'C5',
        mandatory: true,
        requiredMovementClasses: ALL_MOVE_CLASSES,
      },
      {
        id: 'gb-home-tram-timetable',
        name: 'Tram Timetable Departure',
        kind: 'exit',
        coord: 'A2',
        mandatory: true,
        requiredMovementClasses: ALL_MOVE_CLASSES,
      },
    ],
    minWalkwayWidthTiles: 2,
  };
}

export const DEAD_LETTER_OFFICE_MAP_SPEC: CampaignMapSpec = buildDeadLetterOfficeMapSpec('after_m1');

export function loadDeadLetterOfficeMap(
  stage: DeadLetterOfficeStageId = 'after_m1',
  seed = 35201
): { readonly map: CampaignGameMap; readonly validation: CampaignMapValidationResult } {
  const spec = buildDeadLetterOfficeMapSpec(stage);
  const map = loadCampaignMap(spec, { seed, strict: true });
  const validation = validateCampaignMapLayout(map);
  return { map, validation };
}

// ============================================================================
// Assignment Data Tables (Faithful to docs/campaign/operations/glassbone/home.md)
// ============================================================================

export interface MastAerialSpec {
  readonly id: 'aerial_1' | 'aerial_2' | 'aerial_3';
  readonly coord: SurveyGridCoord;
  readonly fittingBayCoord: SurveyGridCoord;
  readonly dryingMatCoord: SurveyGridCoord;
  readonly swingCycleTicks: number;
  readonly safeWindowTicks: readonly [number, number];
  readonly visualCue: string;
}

export const GLASSBONE_MAST_AERIALS: readonly MastAerialSpec[] = Object.freeze([
  Object.freeze({
    id: 'aerial_1',
    coord: 'E2',
    fittingBayCoord: 'D2',
    dryingMatCoord: 'E2',
    swingCycleTicks: 6,
    safeWindowTicks: [3, 5] as const,
    visualCue: 'North laundry line slackens and first tall aerial pauses clear of the mast ramp.',
  }),
  Object.freeze({
    id: 'aerial_2',
    coord: 'E3',
    fittingBayCoord: 'D3',
    dryingMatCoord: 'E3',
    swingCycleTicks: 6,
    safeWindowTicks: [2, 4] as const,
    visualCue: 'Mid-mast drying sheets pull flat; second aerial stills over the mid-roof beam.',
  }),
  Object.freeze({
    id: 'aerial_3',
    coord: 'E4',
    fittingBayCoord: 'D4',
    dryingMatCoord: 'E4',
    swingCycleTicks: 6,
    safeWindowTicks: [4, 5] as const,
    visualCue: 'South clothesline steadies; third aerial clears the canal ramp descent.',
  }),
]);

export interface CandidateStaircaseSpec {
  readonly id: 'stair_west' | 'stair_record' | 'stair_east' | 'stair_canal';
  readonly coord: SurveyGridCoord;
  readonly plaqueYear: number;
  readonly makerName: string;
  readonly movedOldPlaque: boolean;
  readonly windowClueKind: 'empty_hook' | 'parrot' | 'plant_pot' | 'weather_vane';
  readonly windowClueText: string;
  readonly windowVisualEquivalent: string;
  readonly isTruePublicStaircase: boolean;
}

export const GLASSBONE_CANDIDATE_STAIRCASES: readonly CandidateStaircaseSpec[] = Object.freeze([
  Object.freeze({
    id: 'stair_west',
    coord: 'A4',
    plaqueYear: 1894,
    makerName: 'Orr & Sons',
    movedOldPlaque: true,
    windowClueKind: 'empty_hook',
    windowClueText: 'Household slams shutter: "We moved the old brass plaque with us from Lower Canal."',
    windowVisualEquivalent: 'West sill shutter bangs shut; empty iron hook swings above an old drill scar.',
    isTruePublicStaircase: false,
  }),
  Object.freeze({
    id: 'stair_record',
    coord: 'B4',
    plaqueYear: 1908,
    makerName: 'Harrow Works',
    movedOldPlaque: true,
    windowClueKind: 'parrot',
    windowClueText: 'A window parrot squawks "Kestrel, third move!" holding a faded moving bill in its beak.',
    windowVisualEquivalent: 'Green-winged window parrot holds a folded bill stamped "3RD MOVE" visible from the mast.',
    isTruePublicStaircase: false,
  }),
  Object.freeze({
    id: 'stair_east',
    coord: 'D4',
    plaqueYear: 1916,
    makerName: 'Vane & Bell',
    movedOldPlaque: true,
    windowClueKind: 'plant_pot',
    windowClueText: 'A chalked plant pot balanced on the sill reads "Plaque carried up from Canal Foot."',
    windowVisualEquivalent: 'Terracotta sill pot rotated toward the mast displays white chalk arrow pointing east.',
    isTruePublicStaircase: false,
  }),
  Object.freeze({
    id: 'stair_canal',
    coord: 'E4',
    plaqueYear: 1887,
    makerName: 'Alder & Loom',
    movedOldPlaque: false,
    windowClueKind: 'weather_vane',
    windowClueText:
      'In the brass mouth of the upper weather vane hangs the envelope name "Alder & Loom" matching the 1887 maker plaque.',
    windowVisualEquivalent:
      'Brass weather vane beak grips stamped "ALDER & LOOM" plate aligned straight above the 1887 canal steps.',
    isTruePublicStaircase: true,
  }),
]);

export interface ProjectedWalkEvaluation {
  readonly slots: readonly [StreetSlideId, StreetSlideId, StreetSlideId, StreetSlideId, StreetSlideId];
  readonly working: boolean;
  readonly reconstructionKind: StreetReconstructionKind | null;
  readonly walkDurationSec: 180;
  readonly scored: false;
  readonly newspaperUnspoiled: boolean;
  readonly comedyBeat: string | null;
  readonly silhouetteSequence: readonly string[];
  readonly captionSummary: string;
}

/**
 * Pure deterministic evaluator for Visit 3 ("Three minutes of street").
 * Tests the resident's tiny walking silhouette across five chalk rectangles:
 *   - Working street #1 (`fish_and_tram`): fish seller before tram, dog put on tram safely,
 *     steps under dry cleaner's awning when rain starts, reaches freight lift with unspoiled newspaper.
 *   - Working street #2 (`back_alley_turn`): fish seller -> quiet back alley -> dry cleaner's awning
 *     -> freight lift (where she turns away before stepping inside), newspaper unspoiled.
 *   - Any other arrangement plays a brief silent comedy beat and resets with no score.
 */
export function evaluateProjectedStreetWalk(
  slots: readonly [StreetSlideId, StreetSlideId, StreetSlideId, StreetSlideId, StreetSlideId]
): ProjectedWalkEvaluation {
  const fishIdx = slots.indexOf('fish_seller');
  const tramIdx = slots.indexOf('tram_stop');
  const dogIdx = slots.indexOf('tied_dog');
  const awningIdx = slots.indexOf('dry_cleaner_awning');
  const liftIdx = slots.indexOf('freight_lift');
  const alleyIdx = slots.indexOf('back_alley');

  // Working Street #1: buys a fish before the tram, puts the dog on the tram, shelters under awning, reaches lift dry
  const hasFishBeforeTram = fishIdx >= 0 && tramIdx > fishIdx;
  const dogPutOnTram = dogIdx >= 0 && tramIdx >= 0 && Math.abs(dogIdx - tramIdx) === 1 && dogIdx > fishIdx;
  const dryBeforeLift = awningIdx >= 0 && liftIdx > awningIdx && awningIdx > Math.max(tramIdx, dogIdx);
  if (hasFishBeforeTram && dogPutOnTram && dryBeforeLift && alleyIdx === -1) {
    return Object.freeze({
      slots: Object.freeze([...slots]) as ProjectedWalkEvaluation['slots'],
      working: true,
      reconstructionKind: 'fish_and_tram',
      walkDurationSec: 180,
      scored: false,
      newspaperUnspoiled: true,
      comedyBeat: null,
      silhouetteSequence: Object.freeze([
        'Silhouette buys a wrapped fish at the corner stall.',
        'Silhouette lifts the small brown dog neatly onto the passing tram.',
        'Rain begins; silhouette ducks under the dry cleaner’s awning keeping her newspaper dry.',
        'Silhouette reaches the freight lift in exactly three minutes with an unspoiled newspaper.',
      ]),
      captionSummary:
        '[Projector — Working Street 1] She buys a fish before the tram, puts the dog on the tram, shelters under the dry cleaner’s awning, and reaches the lift with an unspoiled paper.',
    });
  }

  // Working Street #2: takes a back alley to the lift and turns away before she gets into it
  const alleyBypassesDogAndTram = alleyIdx >= 0 && dogIdx === -1 && fishIdx >= 0 && alleyIdx > fishIdx;
  const alleyShelteredToLift = awningIdx > alleyIdx && liftIdx > awningIdx;
  if (alleyBypassesDogAndTram && alleyShelteredToLift) {
    return Object.freeze({
      slots: Object.freeze([...slots]) as ProjectedWalkEvaluation['slots'],
      working: true,
      reconstructionKind: 'back_alley_turn',
      walkDurationSec: 180,
      scored: false,
      newspaperUnspoiled: true,
      comedyBeat: null,
      silhouetteSequence: Object.freeze([
        'Silhouette passes the fish stall and slips down the quiet back alley.',
        'Rain taps the awnings; silhouette keeps her newspaper crisp under the dry cleaner’s canopy.',
        'Silhouette reaches the freight lift threshold, pauses, and turns away before stepping inside.',
      ]),
      captionSummary:
        '[Projector — Working Street 2] She takes the back alley under the dry cleaner’s awning to the lift, pauses at the doors, and turns away before stepping in.',
    });
  }

  // Silent comedy failure beats (no score, immediate next run)
  let comedyBeat =
    'The silhouette loops back through an empty chalk square, shakes her folded paper, and starts again.';
  if (liftIdx === -1 || awningIdx === -1 || awningIdx > liftIdx) {
    comedyBeat =
      'Rain catches the silhouette before the dry cleaner’s awning; her newspaper wilts over her hat like a wet tent.';
  } else if (dogIdx >= 0 && (tramIdx === -1 || Math.abs(dogIdx - tramIdx) > 1 || dogIdx < fishIdx)) {
    comedyBeat =
      'The dog tied to the rail tangles its leash around her parcel and trots off with the front page of the newspaper.';
  } else if (fishIdx === -1 || (tramIdx >= 0 && tramIdx < fishIdx)) {
    comedyBeat =
      'The tram clangs past before she can reach the fish seller; she waves her umbrella at the receding tail lamps.';
  }

  return Object.freeze({
    slots: Object.freeze([...slots]) as ProjectedWalkEvaluation['slots'],
    working: false,
    reconstructionKind: null,
    walkDurationSec: 180,
    scored: false,
    newspaperUnspoiled: false,
    comedyBeat,
    silhouetteSequence: Object.freeze([
      comedyBeat,
      'Projector carousel clicks back to the start of the three minutes.',
    ]),
    captionSummary: `[Projector — Silent Comedy] ${comedyBeat}`,
  });
}

// ============================================================================
// #335 Isolated Rehearsal Request Builder for Glassbone Home Visits
// ============================================================================

export function buildDeadLetterOfficeRehearsalRequest(
  visitId: 'glassbone-visit-1' | 'glassbone-visit-2' | 'glassbone-visit-3',
  options?: { readonly seed?: number; readonly silentMode?: boolean }
): CampaignRehearsalRequest {
  const stage: DeadLetterOfficeStageId =
    visitId === 'glassbone-visit-1' ? 'after_m1' : visitId === 'glassbone-visit-2' ? 'after_m4' : 'after_m7';
  const targetCoord: SurveyGridCoord =
    visitId === 'glassbone-visit-1' ? 'E3' : visitId === 'glassbone-visit-2' ? 'E4' : 'C5';
  const mapSpec = buildDeadLetterOfficeMapSpec(stage);
  return {
    id: `rehearsal:${visitId}`,
    label: `Glassbone Home Rehearsal — ${visitId}`,
    commandId: 'glassbone',
    homeVisitId: visitId,
    mapSpec,
    seed: options?.seed ?? 35211,
    historyFlags: {
      'glassbone.home.silent_route': Boolean(options?.silentMode),
      'glassbone.home.stage': stage,
    },
    steps: [
      { simTick: 2, kind: 'unit.move', payload: { unitId: 1, coord: 'C2' } },
      { simTick: 5, kind: 'unit.move', payload: { unitId: 1, coord: targetCoord } },
      { simTick: 8, kind: 'unit.move', payload: { unitId: 1, coord: 'A2' } },
    ],
    totalTicks: 24,
  };
}

// ============================================================================
// Interactive Glassbone Dead-Letter Office Controller (Composes #342 + #330)
// ============================================================================

export interface DoNotBendState {
  readonly accepted: boolean;
  readonly routeTaken: 'none' | 'boardinghouse_passage' | 'fallen_mast';
  readonly paperCreased: boolean;
  readonly triangularCreaseCount: 0 | 2;
  readonly stilledAerialIds: readonly string[];
  readonly clearedAerialIds: readonly string[];
  readonly visitedSouthLaneGirl: boolean;
  readonly earModelLoweredOnRibbon: boolean;
  readonly childrenCanHearThroughWall: boolean;
  readonly chromeOpticsRevealed: boolean;
  readonly bottletopShapesForRill: boolean;
}

export interface CareOfBearerState {
  readonly accepted: boolean;
  readonly inspectedStairIds: readonly string[];
  readonly spottedWindowStairIds: readonly string[];
  readonly wrongDoorNoiseTriggered: boolean;
  readonly droidChalkedByCollector: boolean;
  readonly collectorSlippedInStarch: boolean;
  readonly collectorOutcome: 'none' | 'towed_clothesline' | 'left_sitting';
  readonly staircaseDebtorFactLearned: boolean;
  readonly trueStaircaseRisen: boolean;
  readonly checkPlacedInLargestShoe: boolean;
  readonly blackoutImprintTaken: boolean;
  readonly pellRecognizedPlayerName: boolean;
  readonly lastStorageBoxKeptClosed: true;
  readonly capsuleRowLampPaid: boolean;
}

export interface ThreeMinutesState {
  readonly accepted: boolean;
  readonly currentSlots: readonly [StreetSlideId, StreetSlideId, StreetSlideId, StreetSlideId, StreetSlideId] | null;
  readonly runCount: number;
  readonly silentComedyCount: number;
  readonly discoveredReconstructions: readonly StreetReconstructionKind[];
  readonly residentRequestedBackAlley: boolean;
  readonly brownDogSlippedIntoAlley: boolean;
  readonly outdoorScreenState: OutdoorScreenState;
}

export interface GlassboneDeadLetterOfficeRuntime {
  readonly homeId: typeof GLASSBONE_HOME_ID;
  readonly stage: DeadLetterOfficeStageSnapshot;
  readonly map: CampaignGameMap;
  readonly mapValidation: CampaignMapValidationResult;
  readonly session: CampaignHomeSession;
  readonly artHooks: DeadLetterOfficeArtHooks;

  isSilentMode(): boolean;
  setSilentMode(enabled: boolean): void;
  getHotPressState(): HotPressStateId;
  triggerHotPressWetShirt(): DeadLetterCaptionCue;
  returnHotPressToDry(): DeadLetterCaptionCue;
  getCaptionFeed(): readonly DeadLetterCaptionCue[];

  // Visit 1 — Do not bend
  getDoNotBendState(): DoNotBendState;
  startDoNotBend(): void;
  takeBoardinghouseShortRoute(): DoNotBendState;
  stillAerialWithSpareBike(aerialId: MastAerialSpec['id']): DoNotBendState;
  waitOutAerialInFittingBay(aerialId: MastAerialSpec['id']): DoNotBendState;
  crossMastAerial(aerialId: MastAerialSpec['id'], unsafeDuringSwing?: boolean): DoNotBendState;
  visitGirlWithWoodenHand(): DoNotBendState;
  lowerEarModelOnRibbon(): DoNotBendState;

  // Visit 2 — Care of the bearer
  getCareOfBearerState(): CareOfBearerState;
  startCareOfBearer(): void;
  inspectStairPlaque(stairId: CandidateStaircaseSpec['id']): CareOfBearerState;
  spotWindowFromMast(stairId: CandidateStaircaseSpec['id']): CareOfBearerState;
  washChalkInHotDrain(): CareOfBearerState;
  resolveStarchCollector(action: 'tow_clothesline' | 'leave_sitting'): CareOfBearerState;
  deliverInterestCheck(stairId: CandidateStaircaseSpec['id']): CareOfBearerState;

  // Visit 3 — Three minutes of street
  getThreeMinutesState(): ThreeMinutesState;
  startThreeMinutesOfStreet(): void;
  projectStreet(
    slots: readonly [StreetSlideId, StreetSlideId, StreetSlideId, StreetSlideId, StreetSlideId]
  ): ProjectedWalkEvaluation;
  finalizeStreetProjection(): ThreeMinutesState;

  // Commit / decline / depart / post-ending archive replay (#342)
  commitActiveAssignment(store: CampaignProfileStore, timestampIso?: string): CampaignHomeCommitResult;
  declineAndDepart(store: CampaignProfileStore, timestampIso?: string): CampaignHomeDepartResult;
}

export function openGlassboneDeadLetterOffice(
  store: CampaignProfileStore,
  visitId?: CampaignHomeVisitId | null,
  options?: { readonly silentMode?: boolean; readonly stageOverride?: DeadLetterOfficeStageId }
): GlassboneDeadLetterOfficeRuntime {
  const profile = store.commands.glassbone;
  const session = openHomeSessionFromStore(store, 'glassbone', visitId);
  const stage = resolveDeadLetterOfficeStage(profile, options?.stageOverride ?? stageFromVisit(session.visitId));
  const { map, validation: mapValidation } = loadDeadLetterOfficeMap(stage.stageId);

  let silentMode = Boolean(options?.silentMode);
  let hotPressState: HotPressStateId = stage.hotPressDefaultState;
  let captionSeq = 0;
  const captionFeed: DeadLetterCaptionCue[] = [];

  const recordCue = (
    audioCueId: string,
    visibleSignalKind: string,
    visualEquivalent: string,
    captionText: string,
    variantId?: string
  ): DeadLetterCaptionCue => {
    const cue: DeadLetterCaptionCue = Object.freeze({
      seq: ++captionSeq,
      audioCueId,
      ...(variantId ? { variantId } : {}),
      visibleSignalKind,
      visualEquivalent,
      captionText,
      silentPlaySufficient: true as const,
    });
    captionFeed.push(cue);
    return cue;
  };

  // Seed opening room-tone caption cue for silent-route parity
  recordCue(
    DEAD_LETTER_OFFICE_ART_HOOKS.audio.hotPressCueId,
    'steam_plume',
    stage.visualAmbientCue,
    stage.ambientCaption,
    hotPressState
  );

  // Visit 1 mutable state
  const v1 = {
    accepted: false,
    routeTaken: 'none' as DoNotBendState['routeTaken'],
    paperCreased: false,
    triangularCreaseCount: 0 as 0 | 2,
    stilledAerials: new Set<string>(),
    waitedAerials: new Set<string>(),
    clearedAerials: new Set<string>(),
    visitedSouthLaneGirl: false,
    earModelLoweredOnRibbon: false,
    chromeOpticsRevealed: false,
    bottletopShapesForRill: false,
  };

  // Visit 2 mutable state
  const v2 = {
    accepted: false,
    inspectedStairs: new Set<string>(),
    spottedWindows: new Set<string>(),
    wrongDoorNoiseTriggered: false,
    droidChalkedByCollector: false,
    collectorSlippedInStarch: false,
    collectorOutcome: 'none' as CareOfBearerState['collectorOutcome'],
    staircaseDebtorFactLearned: false,
    trueStaircaseRisen: false,
    checkPlacedInLargestShoe: false,
    blackoutImprintTaken: false,
    pellRecognizedPlayerName: false,
    capsuleRowLampPaid: false,
  };

  // Visit 3 mutable state
  const v3 = {
    accepted: false,
    currentSlots: null as ThreeMinutesState['currentSlots'],
    runCount: 0,
    silentComedyCount: 0,
    discovered: new Set<StreetReconstructionKind>(),
    residentRequestedBackAlley: false,
    brownDogSlippedIntoAlley: false,
    outdoorScreenState: stage.southLaneState as OutdoorScreenState,
  };

  const getDoNotBendState = (): DoNotBendState =>
    Object.freeze({
      accepted: v1.accepted,
      routeTaken: v1.routeTaken,
      paperCreased: v1.paperCreased,
      triangularCreaseCount: v1.triangularCreaseCount,
      stilledAerialIds: Object.freeze([...v1.stilledAerials]),
      clearedAerialIds: Object.freeze([...v1.clearedAerials]),
      visitedSouthLaneGirl: v1.visitedSouthLaneGirl,
      earModelLoweredOnRibbon: v1.earModelLoweredOnRibbon,
      childrenCanHearThroughWall: v1.earModelLoweredOnRibbon,
      chromeOpticsRevealed: v1.chromeOpticsRevealed,
      bottletopShapesForRill: v1.bottletopShapesForRill,
    });

  const getCareOfBearerState = (): CareOfBearerState =>
    Object.freeze({
      accepted: v2.accepted,
      inspectedStairIds: Object.freeze([...v2.inspectedStairs]),
      spottedWindowStairIds: Object.freeze([...v2.spottedWindows]),
      wrongDoorNoiseTriggered: v2.wrongDoorNoiseTriggered,
      droidChalkedByCollector: v2.droidChalkedByCollector,
      collectorSlippedInStarch: v2.collectorSlippedInStarch,
      collectorOutcome: v2.collectorOutcome,
      staircaseDebtorFactLearned: v2.staircaseDebtorFactLearned,
      trueStaircaseRisen: v2.trueStaircaseRisen,
      checkPlacedInLargestShoe: v2.checkPlacedInLargestShoe,
      blackoutImprintTaken: v2.blackoutImprintTaken,
      pellRecognizedPlayerName: v2.pellRecognizedPlayerName,
      lastStorageBoxKeptClosed: true as const,
      capsuleRowLampPaid: v2.capsuleRowLampPaid,
    });

  const getThreeMinutesState = (): ThreeMinutesState =>
    Object.freeze({
      accepted: v3.accepted,
      currentSlots: v3.currentSlots,
      runCount: v3.runCount,
      silentComedyCount: v3.silentComedyCount,
      discoveredReconstructions: Object.freeze([...v3.discovered]),
      residentRequestedBackAlley: v3.residentRequestedBackAlley,
      brownDogSlippedIntoAlley: v3.brownDogSlippedIntoAlley,
      outdoorScreenState: v3.outdoorScreenState,
    });

  const acceptAtChute = (): number => {
    const leadId = session.getUnits()[0].id;
    session.moveUnitToZone(leadId, 'job_accept_spot');
    const res = session.acceptOuting(leadId);
    if (!res.accepted) {
      throw new Error(`Failed to accept Glassbone home assignment: ${res.reason ?? 'unknown'}`);
    }
    return leadId;
  };

  return {
    homeId: GLASSBONE_HOME_ID,
    stage,
    map,
    mapValidation,
    session,
    artHooks: DEAD_LETTER_OFFICE_ART_HOOKS,

    isSilentMode: () => silentMode,
    setSilentMode: (enabled) => {
      silentMode = enabled;
    },
    getHotPressState: () => hotPressState,
    triggerHotPressWetShirt: () => {
      hotPressState = 'press_state_wet_shirt_steam';
      return recordCue(
        DEAD_LETTER_OFFICE_ART_HOOKS.audio.hotPressCueId,
        'steam_plume',
        'Dense white steam surges upward from the pressing-room grate.',
        '[Hot Press] A wet shirt drops beneath the iron; steam clamps across the pressing room.',
        'press_state_wet_shirt_steam'
      );
    },
    returnHotPressToDry: () => {
      hotPressState = 'press_state_dry_standby';
      return recordCue(
        DEAD_LETTER_OFFICE_ART_HOOKS.audio.hotPressCueId,
        'steam_plume',
        'Pressing-room grate settles back into a thin warm shimmer.',
        '[Hot Press] Ironing press settles back into warm dry room tone.',
        'press_state_dry_standby'
      );
    },
    getCaptionFeed: () => Object.freeze([...captionFeed]),

    getDoNotBendState,
    startDoNotBend: () => {
      acceptAtChute();
      v1.accepted = true;
      recordCue(
        'sfx:amb_rain_metal',
        'paper_envelope_drop',
        'Oversized white envelope slides out of the rain-fed chute with twin child addresses right-side up and upside down.',
        '[Chute] A wide envelope lands beneath the chute: two children’s handwriting on both sides.'
      );
    },
    takeBoardinghouseShortRoute: () => {
      const leadId = session.getUnits()[0].id;
      session.issueMoveOrder(leadId, { coord: 'C3', x: 40, z: 65 });
      v1.routeTaken = 'boardinghouse_passage';
      v1.paperCreased = true;
      v1.triangularCreaseCount = 2;
      recordCue(
        DEAD_LETTER_OFFICE_ART_HOOKS.audio.hotPressCueId,
        'paper_fold_triangles',
        'Envelope brushes narrow boardinghouse jambs; two crisp triangular corner folds crease permanently.',
        '[Paper Fold] The envelope is wider than the doorway — two crisp triangular corners fold and stay creased.'
      );
      return getDoNotBendState();
    },
    stillAerialWithSpareBike: (aerialId) => {
      const aerial = GLASSBONE_MAST_AERIALS.find((a) => a.id === aerialId);
      if (!aerial) throw new Error(`Unknown mast aerial "${aerialId}".`);
      const spareId = session.getUnits()[1]?.id ?? session.getUnits()[0].id;
      session.issueMoveOrder(spareId, { coord: aerial.dryingMatCoord, x: 72, z: 65 });
      v1.stilledAerials.add(aerialId);
      recordCue(
        'sfx:amb_rain_metal',
        'aerial_laundry_stilled',
        `Spare Delta-Bike pins the drying mat at ${aerial.dryingMatCoord}; ${aerial.id} locks still.`,
        `[Mast] Spare bike holds the drying mat at ${aerial.dryingMatCoord}, stopping ${aerial.id} from swinging.`
      );
      return getDoNotBendState();
    },
    waitOutAerialInFittingBay: (aerialId) => {
      const aerial = GLASSBONE_MAST_AERIALS.find((a) => a.id === aerialId);
      if (!aerial) throw new Error(`Unknown mast aerial "${aerialId}".`);
      const leadId = session.getUnits()[0].id;
      session.issueMoveOrder(leadId, { coord: aerial.fittingBayCoord, x: 56, z: 65 });
      session.step(aerial.safeWindowTicks[0] * 50);
      v1.waitedAerials.add(aerialId);
      recordCue(
        'sfx:amb_rain_metal',
        'fitting_bay_window',
        aerial.visualCue,
        `[Mast] Fitting bay clear: ${aerial.visualCue}`
      );
      return getDoNotBendState();
    },
    crossMastAerial: (aerialId, unsafeDuringSwing = false) => {
      const aerial = GLASSBONE_MAST_AERIALS.find((a) => a.id === aerialId);
      if (!aerial) throw new Error(`Unknown mast aerial "${aerialId}".`);
      const leadId = session.getUnits()[0].id;
      session.issueMoveOrder(leadId, { coord: aerial.coord, x: 72, z: 65 });
      v1.routeTaken = 'fallen_mast';
      const safe = !unsafeDuringSwing && (v1.stilledAerials.has(aerialId) || v1.waitedAerials.has(aerialId));
      if (!safe) {
        v1.paperCreased = true;
        v1.triangularCreaseCount = 2;
        recordCue(
          'sfx:amb_rain_metal',
          'paper_fold_triangles',
          `Swinging ${aerial.id} clips the wide parcel edge, folding two permanent triangular corners.`,
          `[Mast] Crossing ${aerial.id} while swinging folds two crisp triangles along the envelope margin.`
        );
      } else {
        v1.clearedAerials.add(aerialId);
        if (v1.clearedAerials.size === GLASSBONE_MAST_AERIALS.length) {
          session.performOutingStep('stabilize-drying-mats', leadId);
        }
        recordCue(
          'sfx:amb_rain_metal',
          'envelope_flat_clearance',
          `Loaded Delta-Bike passes ${aerial.id} with the wide envelope completely flat and uncreased.`,
          `[Mast] Envelope clears ${aerial.id} without a crease.`
        );
      }
      return getDoNotBendState();
    },
    visitGirlWithWoodenHand: () => {
      const leadId = session.getUnits()[0].id;
      session.issueMoveOrder(leadId, { coord: 'E5', x: 72, z: 118 });
      v1.visitedSouthLaneGirl = true;
      recordCue(
        'comm:voice:glassbone-cast',
        'south_lane_door_open',
        'A little girl with a wooden hand opens the south lane door and points up toward the roof window.',
        '[South Lane] The girl with a wooden hand meant the picture for her school friend upstairs — their families won’t let them speak through the floor.'
      );
      return getDoNotBendState();
    },
    lowerEarModelOnRibbon: () => {
      const leadId = session.getUnits()[0].id;
      session.issueMoveOrder(leadId, { coord: 'E1', x: 72, z: 14 });
      session.performOutingStep('lower-ear-model', leadId);
      v1.earModelLoweredOnRibbon = true;
      v1.bottletopShapesForRill = true;
      v1.chromeOpticsRevealed = !v1.paperCreased;
      const choiceId = v1.paperCreased ? 'boardinghouse-creased' : 'over-mast-uncreased';
      session.stageOutingOutcome(choiceId);
      recordCue(
        'comm:voice:glassbone-cast',
        'ribbon_ear_vibration_glyph',
        v1.chromeOpticsRevealed
          ? 'Uncreased paper ear lowers on a ribbon between both windows; clean corner exposes "Chrome Optics".'
          : 'Creased paper ear lowers on a ribbon between both windows while triangular folds hide the corner mark.',
        v1.chromeOpticsRevealed
          ? '[Roof Window] Ribbon-lowered inner ear lets both children speak through the wall; clean corner names Chrome Optics. They carve bottletop shapes for Rill.'
          : '[Roof Window] Ribbon-lowered inner ear lets both children speak through the wall; the corner signature stays folded away. They carve bottletop shapes for Rill.'
      );
      return getDoNotBendState();
    },

    getCareOfBearerState,
    startCareOfBearer: () => {
      acceptAtChute();
      v2.accepted = true;
      recordCue(
        'music:glassbone-resonance',
        'plaque_envelope_dispatch',
        'Parcel addressed to the last functioning public staircase on this side of the canal; four plaques gleam south.',
        '[Chute] One envelope addressed to the last functioning public staircase. Four sets of steps claim the brass plaque.'
      );
    },
    inspectStairPlaque: (stairId) => {
      const stair = GLASSBONE_CANDIDATE_STAIRCASES.find((s) => s.id === stairId);
      if (!stair) throw new Error(`Unknown staircase "${stairId}".`);
      const streetSkimmerId = session.getUnits()[0].id;
      session.issueMoveOrder(streetSkimmerId, { coord: stair.coord, x: 40, z: 92 });
      v2.inspectedStairs.add(stairId);
      if (!stair.isTruePublicStaircase) {
        v2.wrongDoorNoiseTriggered = true;
        v2.droidChalkedByCollector = true;
        recordCue(
          DEAD_LETTER_OFFICE_ART_HOOKS.audio.hotPressCueId,
          'shutter_latch_motion',
          `Wrong plaque (${stair.makerName}, ${stair.plaqueYear}) brings out a pressing-room rent collector who chalks a white claim on Skimmer #${streetSkimmerId}.`,
          `[Wrong Door] Household noise summons a rent collector from the pressing room; he chalks a claim across the street Skimmer.`
        );
      } else {
        recordCue(
          'comm:voice:glassbone-cast',
          'brass_plaque_readout',
          `Brass plaque at ${stair.coord} reads "${stair.makerName}, ${stair.plaqueYear}" — bolted into original stone.`,
          `[Plaque] Brass sign reads ${stair.makerName}, erected ${stair.plaqueYear}.`
        );
      }
      return getCareOfBearerState();
    },
    spotWindowFromMast: (stairId) => {
      const stair = GLASSBONE_CANDIDATE_STAIRCASES.find((s) => s.id === stairId);
      if (!stair) throw new Error(`Unknown staircase "${stairId}".`);
      const mastSkimmerId = session.getUnits()[1]?.id ?? session.getUnits()[0].id;
      session.issueMoveOrder(mastSkimmerId, { coord: 'E3', x: 72, z: 65 });
      v2.spottedWindows.add(stairId);
      if (stair.isTruePublicStaircase) {
        session.performOutingStep('match-plaque-and-window', mastSkimmerId);
      }
      recordCue(
        'comm:voice:glassbone-cast',
        `window_clue_${stair.windowClueKind}`,
        stair.windowVisualEquivalent,
        `[Mast View — ${stair.coord}] ${stair.windowClueText}`
      );
      return getCareOfBearerState();
    },
    washChalkInHotDrain: () => {
      const streetSkimmerId = session.getUnits()[0].id;
      session.issueMoveOrder(streetSkimmerId, { coord: 'D3', x: 56, z: 65 });
      if (v2.droidChalkedByCollector) {
        v2.collectorSlippedInStarch = true;
        hotPressState = 'press_state_wet_shirt_steam';
        recordCue(
          DEAD_LETTER_OFFICE_ART_HOOKS.audio.hotPressCueId,
          'steam_plume',
          'Hot drain steam rises as the pursuing rent collector slips flat into white pressing starch.',
          '[Pressing Drain] Trying to wash off the chalk draws the rent collector into the hot drain, where he slips in starch.',
          'press_state_wet_shirt_steam'
        );
      }
      return getCareOfBearerState();
    },
    resolveStarchCollector: (action) => {
      const streetSkimmerId = session.getUnits()[0].id;
      v2.collectorOutcome = action === 'tow_clothesline' ? 'towed_clothesline' : 'left_sitting';
      if (action === 'tow_clothesline') {
        v2.staircaseDebtorFactLearned = true;
        session.performOutingStep('tow-starch-collector', streetSkimmerId);
        recordCue(
          'comm:voice:glassbone-cast',
          'clothesline_tow_signal',
          'Clothesline tautens to haul the collector out of the starch; he waves a wet ledger at the canal steps.',
          '[Collector Rescued] Towed free on a clothesline, he confesses the debtor is the staircase itself — the public ended up charging it.'
        );
      } else {
        recordCue(
          'sfx:amb_rain_metal',
          'steam_plume',
          'Collector sits sputtering in warm starch until the pressing-room owner fetches a towel.',
          '[Pressing Drain] You leave the rent collector sitting in the starch until the owner arrives.'
        );
      }
      return getCareOfBearerState();
    },
    deliverInterestCheck: (stairId) => {
      const stair = GLASSBONE_CANDIDATE_STAIRCASES.find((s) => s.id === stairId);
      if (!stair || !stair.isTruePublicStaircase) {
        throw new Error(`Staircase "${stairId}" is not the true public staircase.`);
      }
      const streetSkimmerId = session.getUnits()[0].id;
      session.issueMoveOrder(streetSkimmerId, { coord: stair.coord, x: 72, z: 92 });
      v2.trueStaircaseRisen = true;
      v2.checkPlacedInLargestShoe = true;
      v2.blackoutImprintTaken = true;
      v2.pellRecognizedPlayerName = true;
      v2.capsuleRowLampPaid = true;
      const choiceId = v2.collectorOutcome === 'towed_clothesline' ? 'towed-collector-and-paid' : 'pay-stair-lamp-lit';
      session.stageOutingOutcome(choiceId);
      recordCue(
        'comm:voice:glassbone-cast',
        'stair_riser_storage_boxes',
        'Canal steps rise to expose blackout storage boxes; check rests inside the largest shoe; Pell leaves the last box closed.',
        '[Staircase Check] Check left in the largest shoe and imprinted for the office. Pell recognizes your name and politely leaves the last box unopened. The check pays for a lamp at the south capsule row.'
      );
      return getCareOfBearerState();
    },

    getThreeMinutesState,
    startThreeMinutesOfStreet: () => {
      acceptAtChute();
      v3.accepted = true;
      v3.outdoorScreenState = 'blank_apron';
      recordCue(
        'music:azure-overpass',
        'projector_beam_apron',
        'Five chalk rectangles illuminate across the blank south apron beside a curtain bag and shoebox of transparencies.',
        '[South Apron] A tenement resident sets up a slide projector for one final reconstruction of her three-minute walk to work.'
      );
    },
    projectStreet: (slots) => {
      const [bikeA, bikeB] = session.getUnits();
      session.issueMoveOrder(bikeA.id, { coord: 'B5', x: 24, z: 118 });
      if (bikeB) session.issueMoveOrder(bikeB.id, { coord: 'D5', x: 56, z: 118 });
      const evalRes = evaluateProjectedStreetWalk(slots);
      v3.currentSlots = evalRes.slots;
      v3.runCount += 1;
      if (evalRes.working && evalRes.reconstructionKind) {
        v3.discovered.add(evalRes.reconstructionKind);
        session.performOutingStep('align-three-minute-walk', bikeA.id);
        if (evalRes.reconstructionKind === 'back_alley_turn') {
          v3.residentRequestedBackAlley = true;
        }
        if (v3.discovered.has('fish_and_tram') && v3.discovered.has('back_alley_turn')) {
          v3.brownDogSlippedIntoAlley = true;
          session.performOutingStep('show-both-working-streets', bikeB?.id ?? bikeA.id);
        }
      } else {
        v3.silentComedyCount += 1;
      }
      recordCue(
        'music:azure-overpass',
        evalRes.working ? `projector_walk_${evalRes.reconstructionKind}` : 'projector_silent_comedy',
        evalRes.silhouetteSequence.join(' '),
        evalRes.captionSummary
      );
      return evalRes;
    },
    finalizeStreetProjection: () => {
      if (v3.discovered.size === 0) {
        throw new Error('Must project at least one working three-minute street before finalizing.');
      }
      const bothShown = v3.discovered.has('fish_and_tram') && v3.discovered.has('back_alley_turn');
      if (bothShown) {
        v3.brownDogSlippedIntoAlley = true;
        v3.outdoorScreenState = 'brown_dog_in_rain';
        session.stageOutingOutcome('dog-in-back-alley');
        recordCue(
          'sfx:amb_rain_metal',
          'outdoor_screen_brown_dog',
          'Morning wall shows a small brown dog waiting on a corner in the rain, head raised, theater lights dimming overhead.',
          '[Outdoor Screen] Shown both working streets, she sits very still and slips the small brown dog into the back alley. The office lets the silhouette stay.'
        );
      } else {
        v3.outdoorScreenState = 'solitary_back_alley';
        session.stageOutingOutcome('back-alley-only');
        recordCue(
          'sfx:amb_rain_metal',
          'outdoor_screen_back_alley',
          'Morning wall preserves the quiet back-alley silhouette turning away before the freight lift.',
          '[Outdoor Screen] She keeps the back-alley projection turning away short of the lift.'
        );
      }
      return getThreeMinutesState();
    },

    commitActiveAssignment: (targetStore, timestampIso) => {
      const result = session.returnAndCommitOuting(targetStore, timestampIso);
      if (result.wasArchiveReplay) {
        recordCue(
          'comm:voice:glassbone-cast',
          'archive_replay_sealed',
          'Archive reel rewinds cleanly without rewriting the standing dead-letter office record.',
          '[Archive Replay] Ending heard from the chapter archive; standing campaign record remains untouched.'
        );
      }
      return result;
    },
    declineAndDepart: (targetStore, timestampIso) => {
      const res = session.departToNextMission(targetStore, { timestampIso });
      if (res.declinedVisitId === 'glassbone-visit-1') {
        recordCue(
          DEAD_LETTER_OFFICE_ART_HOOKS.audio.missedVisit1VoiceLineId,
          'missed_visit_sill_ticket',
          'Asta’s glass ticket sits on the sill as the tram departs for Night pharmacy.',
          '[Pell — Missed Visit 1] If you skipped the dead-letter chute, I left Asta’s glass ticket on the sill.'
        );
      }
      return res;
    },
  };
}

function stageFromVisit(visitId: CampaignHomeVisitId | null): DeadLetterOfficeStageId | undefined {
  if (visitId === 'glassbone-visit-1') return 'after_m1';
  if (visitId === 'glassbone-visit-2') return 'after_m4';
  if (visitId === 'glassbone-visit-3') return 'after_m7';
  return undefined;
}

export function listGlassboneHomeFavorSummary(profile: CampaignCommandProfileRecord): {
  readonly picturePreservedUncreased: boolean;
  readonly chromeOpticsKnown: boolean;
  readonly staircaseLampLit: boolean;
  readonly collectorRescued: boolean;
  readonly brownDogOutdoorScreen: boolean;
  readonly visitOrder: readonly CampaignHomeVisitIndex[];
} {
  const ledger = readCommandHomeFavorLedger(profile);
  return Object.freeze({
    picturePreservedUncreased: ledger.storyFlags['glassbone.envelope_uncreased'] === true,
    chromeOpticsKnown: ledger.storyFlags['glassbone.chrome_optics_known'] === true,
    staircaseLampLit: ledger.storyFlags['glassbone.capsule_lamp_lit'] === true,
    collectorRescued: ledger.storyFlags['glassbone.collector_rescued'] === true,
    brownDogOutdoorScreen: ledger.storyFlags['glassbone.outdoor_screen_dog'] === true,
    visitOrder: Object.freeze([1, 2, 3] as const),
  });
}
