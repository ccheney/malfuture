/**
 * Playable Chitin Covenant Home ("The place for little things") and all three
 * optional shed-leg assignments (#353):
 *   1. After M1 (The bitter patch)    — "An egg in the wall"
 *   2. After M4 (Forty hooks)         — "Please carry this taste"
 *   3. After M7 (A hole in the choir) — "The unshared meal"
 *
 * Composes `#330` authored 25-cell sloped shed-leg map, `#335` rehearsal runner
 * specs, and `#342` walkable home sessions / favor ledger / archive replay isolation,
 * while strictly keeping private memories private through the last letter ("For you").
 *
 * Pure deterministic domain module:
 * zero DOM, storage, fs, net, engine/render, UI, factionLore, or i18n imports.
 */

import type { CampaignHomeVisitId, SurveyGridCoord } from '../../types.js';
import type { CampaignCommandProfileRecord, CampaignProfileStore } from '../../profiles.js';
import type { CampaignRehearsalRequest } from '../../rehearsal/types.js';
import { loadCampaignMap } from '../../../map/campaign/loader.js';
import { validateCampaignMapLayout } from '../../../map/campaign/validator.js';
import type {
  CampaignCellSpec,
  CampaignCellSurface,
  CampaignGameMap,
  CampaignMapSpec,
  CampaignMapValidationResult,
  CampaignMovementClass,
} from '../../../map/campaign/types.js';
import { openHomeSessionFromStore, readCommandHomeFavorLedger } from '../../homes/homeSystem.js';
import type { CampaignHomeCommitResult, CampaignHomeDepartResult, CampaignHomeSession } from '../../homes/types.js';

export const LITTLE_THINGS_SCHEMA_VERSION = 1 as const;
export const CHITIN_HOME_ID = 'chitin-home' as const;
export const CHITIN_HOME_SOURCE_SHEET = 'docs/campaign/operations/chitin/home.md' as const;
export const MINERS_SEA_ENVELOPE_TEXT =
  'We will consent to three feet more of you along this shore, if that is enough. Could you please leave the house where it is?' as const;

export type LittleThingsStageId = 'after_m1' | 'after_m4' | 'after_m7' | 'after_ending';
export type BreathingWallHeight = 'resting_low' | 'swelled_high';
export type SpoonClusterOrientation = 'all_bowls_left' | 'paired_left_and_right';
export type NurseryLightStatus = 'unrestored_dark' | 'blue_moon_cradle' | 'nose_star_map';
export type TasteKind = 'sour' | 'sweet' | 'salty';
export type WaterAddressId = 'the_pool' | 'north_mine_brine_barrel' | 'pretend_sea_pond';
export type PotId = 'pot_1' | 'pot_2' | 'pot_3' | 'pot_4';
export type MealIngredient = 'young_root' | 'orange_rind' | 'salt_moth' | 'red_meat';
export type PrivateMemoryId =
  | 'priv:tik-root-pocket'
  | 'priv:wall-hole-exchanges'
  | 'priv:unshared-meal-dreams'
  | 'priv:tik-nim-afterward'
  | 'priv:last-letter-for-you';

export interface LittleThingsCaptionEntry {
  readonly index: number;
  readonly cueId: string;
  readonly visibleCueKind: string;
  readonly sightDescription: string;
  readonly captionLine: string;
  readonly chorusPublic: boolean;
}

export interface LittleThingsArtManifest {
  readonly homeId: typeof CHITIN_HOME_ID;
  readonly sourceSheet: typeof CHITIN_HOME_SOURCE_SHEET;
  readonly elderLegRemainsInanimate: true;
  readonly onHandMaterials: readonly ['sporeFern', 'marshFungus', 'rootBed', 'viridian'];
  readonly commissions: readonly [
    'comm-long-mother-colossus-kit',
    'comm-chitin-home-and-spoon-props',
    'comm-faction-audio-foley-pack',
  ];
  readonly cues: {
    readonly homeMusicId: 'music:spore-canopy';
    readonly seaSongScoreId: 'comm:score:chitin-sea-song-spoons';
    readonly chimeOneshotId: 'sfx:amb_oneshot_chime';
    readonly harborDrainAmbienceId: 'sfx:amb_harbor';
    readonly spoonCupSfxId: 'comm:sfx:chitin-spoon-empty-cup';
    readonly departureChimeId: 'chime:2note:chitin';
    readonly voiceCastId: 'comm:voice:chitin-cast';
    readonly tikSingularVoiceId: 'voice:tik:ch01-get-out';
    readonly tikSpoonBarkId: 'voice:tik:optional-spoon-bark';
    readonly longMotherVoiceId: 'voice:long-mother:ch02-feed-doors';
  };
}

export const LITTLE_THINGS_ART_MANIFEST: LittleThingsArtManifest = Object.freeze({
  homeId: CHITIN_HOME_ID,
  sourceSheet: CHITIN_HOME_SOURCE_SHEET,
  elderLegRemainsInanimate: true,
  onHandMaterials: Object.freeze(['sporeFern', 'marshFungus', 'rootBed', 'viridian'] as const),
  commissions: Object.freeze([
    'comm-long-mother-colossus-kit',
    'comm-chitin-home-and-spoon-props',
    'comm-faction-audio-foley-pack',
  ] as const),
  cues: Object.freeze({
    homeMusicId: 'music:spore-canopy',
    seaSongScoreId: 'comm:score:chitin-sea-song-spoons',
    chimeOneshotId: 'sfx:amb_oneshot_chime',
    harborDrainAmbienceId: 'sfx:amb_harbor',
    spoonCupSfxId: 'comm:sfx:chitin-spoon-empty-cup',
    departureChimeId: 'chime:2note:chitin',
    voiceCastId: 'comm:voice:chitin-cast',
    tikSingularVoiceId: 'voice:tik:ch01-get-out',
    tikSpoonBarkId: 'voice:tik:optional-spoon-bark',
    longMotherVoiceId: 'voice:long-mother:ch02-feed-doors',
  }),
});

export interface LittleThingsStageDescriptor {
  readonly stageId: LittleThingsStageId;
  readonly visitId: CampaignHomeVisitId | null;
  readonly assignmentTitle: string | null;
  readonly fixedNightMoonLit: true;
  readonly elderLegRemainsInanimate: true;
  readonly longMotherNearby: boolean;
  readonly sharedDreamsActive: boolean;
  readonly overheadFootShadowActive: boolean;
  readonly outsideLanternsLit: boolean;
  readonly breathingWallHeight: BreathingWallHeight;
  readonly spoonOrientation: SpoonClusterOrientation;
  readonly nurseryLight: NurseryLightStatus;
  readonly laundryDanceFloorActive: boolean;
  readonly lastLetterArrived: boolean;
  readonly primaryScoreCueId: string;
  readonly ambientCueIds: readonly string[];
  readonly sceneCaption: string;
  readonly visualStateNote: string;
}

const BASE_STAGE_DESCRIPTORS: Readonly<Record<LittleThingsStageId, LittleThingsStageDescriptor>> = Object.freeze({
  after_m1: Object.freeze({
    stageId: 'after_m1',
    visitId: 'chitin-visit-1',
    assignmentTitle: 'An egg in the wall',
    fixedNightMoonLit: true,
    elderLegRemainsInanimate: true,
    longMotherNearby: true,
    sharedDreamsActive: true,
    overheadFootShadowActive: false,
    outsideLanternsLit: false,
    breathingWallHeight: 'resting_low',
    spoonOrientation: 'all_bowls_left',
    nurseryLight: 'unrestored_dark',
    laundryDanceFloorActive: false,
    lastLetterArrived: false,
    primaryScoreCueId: 'comm:score:chitin-sea-song-spoons',
    ambientCueIds: Object.freeze(['music:spore-canopy', 'sfx:amb_oneshot_chime', 'comm:sfx:chitin-spoon-empty-cup']),
    sceneCaption:
      '[Shed Leg] Fixed night under the shifting blue pump moon; spoons gather against the south toe fence with every bowl turned left.',
    visualStateNote: 'Blue pump glow at north rim; sloped chitin floor leaning south toward left-bowled spoon fence.',
  }),
  after_m4: Object.freeze({
    stageId: 'after_m4',
    visitId: 'chitin-visit-2',
    assignmentTitle: 'Please carry this taste',
    fixedNightMoonLit: true,
    elderLegRemainsInanimate: true,
    longMotherNearby: true,
    sharedDreamsActive: true,
    overheadFootShadowActive: true,
    outsideLanternsLit: true,
    breathingWallHeight: 'swelled_high',
    spoonOrientation: 'all_bowls_left',
    nurseryLight: 'unrestored_dark',
    laundryDanceFloorActive: false,
    lastLetterArrived: false,
    primaryScoreCueId: 'music:spore-canopy',
    ambientCueIds: Object.freeze(['sfx:amb_harbor', 'comm:sfx:chitin-spoon-empty-cup']),
    sceneCaption:
      '[Forecourt] Five dripping laundry lines hang over the wet sloped floor; outside lanterns switch on as the great body passes overhead.',
    visualStateNote:
      'Overhead shadow dims the hall while outside lanterns light; five laundry strings drip downhill to the cork-coated postman.',
  }),
  after_m7: Object.freeze({
    stageId: 'after_m7',
    visitId: 'chitin-visit-3',
    assignmentTitle: 'The unshared meal',
    fixedNightMoonLit: true,
    elderLegRemainsInanimate: true,
    longMotherNearby: false,
    sharedDreamsActive: false,
    overheadFootShadowActive: false,
    outsideLanternsLit: false,
    breathingWallHeight: 'resting_low',
    spoonOrientation: 'all_bowls_left',
    nurseryLight: 'unrestored_dark',
    laundryDanceFloorActive: false,
    lastLetterArrived: false,
    primaryScoreCueId: 'music:spore-canopy',
    ambientCueIds: Object.freeze(['sfx:amb_oneshot_chime', 'comm:sfx:chitin-spoon-empty-cup']),
    sceneCaption:
      '[Unshared Dream] Long Mother has gone elsewhere; everyone dreams separately while four cooking pots wait on the sloped floor.',
    visualStateNote: 'Four interactive pots arranged beside the hearth; outlying drone enters heading straight for A3.',
  }),
  after_ending: Object.freeze({
    stageId: 'after_ending',
    visitId: null,
    assignmentTitle: null,
    fixedNightMoonLit: true,
    elderLegRemainsInanimate: true,
    longMotherNearby: false,
    sharedDreamsActive: false,
    overheadFootShadowActive: false,
    outsideLanternsLit: true,
    breathingWallHeight: 'resting_low',
    spoonOrientation: 'paired_left_and_right',
    nurseryLight: 'unrestored_dark',
    laundryDanceFloorActive: false,
    lastLetterArrived: true,
    primaryScoreCueId: 'music:spore-canopy',
    ambientCueIds: Object.freeze(['sfx:amb_oneshot_chime', 'comm:sfx:chitin-spoon-empty-cup']),
    sceneCaption:
      '[After the Fracture] Outside lanterns shine across the quiet shed leg; a folded sheet of thin shed skin rests apart from the chorus.',
    visualStateNote:
      'Steady outside lanterns over inanimate elder shell; folded private letter waits unshared beside the blue pump.',
  }),
});

export function resolveLittleThingsStage(
  profile: CampaignCommandProfileRecord,
  explicitStage?: LittleThingsStageId
): LittleThingsStageDescriptor {
  const stageId: LittleThingsStageId =
    explicitStage ??
    (profile.endingCompleted
      ? 'after_ending'
      : profile.completedMissionIds.includes('chitin-07')
        ? 'after_m7'
        : profile.completedMissionIds.includes('chitin-04')
          ? 'after_m4'
          : 'after_m1');

  const base = BASE_STAGE_DESCRIPTORS[stageId];
  const flags = profile.localStoryFlags;
  const nurseryLight: NurseryLightStatus =
    flags['chitin.mechanical_moon_kept'] === true
      ? 'blue_moon_cradle'
      : flags['chitin.star_map_drilled'] === true
        ? 'nose_star_map'
        : 'unrestored_dark';
  const spoonOrientation: SpoonClusterOrientation =
    profile.homeVisitRecords['chitin-visit-1']?.state === 'completed' || stageId === 'after_ending'
      ? 'paired_left_and_right'
      : 'all_bowls_left';
  const laundryDanceFloorActive =
    (stageId === 'after_m7' || stageId === 'after_ending') &&
    profile.homeVisitRecords['chitin-visit-2']?.state === 'completed' &&
    flags['chitin.brine_sketch_found'] === true;

  return Object.freeze({
    ...base,
    nurseryLight,
    spoonOrientation,
    laundryDanceFloorActive,
  });
}

// ============================================================================
// Authored 25-Cell 55x55 Sloped Shed-Leg Map (#330)
// ============================================================================

const INFANTRY_WALL_CLASSES: readonly CampaignMovementClass[] = ['infantry', 'hover', 'air'];
const FLOOR_CLASSES: readonly CampaignMovementClass[] = [
  'infantry',
  'wheeled',
  'tracked',
  'hover',
  'amphibious',
  'air',
];

type ShedCellTuple = readonly [
  coord: SurveyGridCoord,
  name: string,
  surface: CampaignCellSurface,
  elevation: number,
  infantryOnly: boolean,
  landmarkKind: CampaignCellSpec['landmarkKind'] | undefined,
  tags: readonly string[],
  prop?: { readonly type: string; readonly u: number; readonly v: number },
];

/**
 * 55x55 shed-leg hall: floor slopes steadily from North (Row 1 = 1.12) to South toe end
 * (Row 5 = 0.18) so anything dropped rolls downhill toward the spoon fence and cork drain.
 * Column E (E1..E5) is the narrow crawl-space inside the east wall accessible only to small bodies.
 */
const SHED_LEG_CELL_ROWS: readonly ShedCellTuple[] = [
  ['A1', 'North Shed Rib Arch', 'courtyard', 1.12, false, undefined, ['elder_shell_inanimate']],
  ['B1', 'Nursery Cradle Alcove', 'courtyard', 1.12, false, undefined, ['nursery_cradle']],
  [
    'C1',
    'Shifting Blue Pump Moon',
    'courtyard',
    1.12,
    false,
    'scene',
    ['blue_pump_moon', 'right_eye_anchor'],
    { type: 'campaign_lamp_service_lit', u: 0.16, v: 0.16 },
  ],
  ['D1', 'Upper Breathing Wall Rim', 'courtyard', 1.12, false, undefined, ['breathing_wall']],
  ['E1', 'East Crawl Wall — Hole One', 'courtyard', 1.12, true, undefined, ['crawl_wall', 'wall_hole_1']],

  [
    'A2',
    'Overhead Foot Shadow Sill',
    'courtyard',
    0.88,
    false,
    undefined,
    ['overhead_shadow_sill'],
    { type: 'sporeFern', u: 0.18, v: 0.18 },
  ],
  ['B2', 'West Shell Rib', 'courtyard', 0.88, false, undefined, ['shell_rib']],
  ['C2', 'Tall Hanging Memory Library', 'courtyard', 0.88, false, 'junction', ['roster_board', 'hanging_library']],
  ['D2', 'North Laundry Line Anchor', 'courtyard', 0.88, false, undefined, ['laundry_lines_north']],
  ['E2', 'East Crawl Wall — Hole Two', 'courtyard', 0.88, true, undefined, ['crawl_wall', 'wall_hole_2']],

  ['A3', 'Living Chair & Nicest Things Corner', 'courtyard', 0.64, false, undefined, ['living_chair', 'nicest_things']],
  ['B3', 'Warm Pot Hearth West', 'courtyard', 0.64, false, undefined, ['pot_hearth', 'fire_source']],
  [
    'C3',
    'Central Sloped Floor & Four Pots',
    'courtyard',
    0.64,
    false,
    undefined,
    ['sloped_floor', 'four_pots'],
    { type: 'marshFungus', u: 0.18, v: 0.82 },
  ],
  ['D3', 'East Wall Crawl Approach', 'courtyard', 0.64, false, undefined, ['crawl_approach']],
  [
    'E3',
    'East Crawl Wall — Hole Three & Tin Cup',
    'courtyard',
    0.64,
    true,
    undefined,
    ['crawl_wall', 'wall_hole_3', 'tin_cup'],
  ],

  [
    'A4',
    'Expedition Rest Terrace',
    'dirt',
    0.4,
    false,
    undefined,
    ['expedition_west'],
    { type: 'bushMoss', u: 0.18, v: 0.2 },
  ],
  ['B4', 'Forecourt Current Wash', 'courtyard', 0.4, false, undefined, ['floor_current', 'laundry_lines_mid']],
  ['C4', 'Five Dripping Laundry Lines', 'courtyard', 0.4, false, undefined, ['laundry_lines_south', 'floor_current']],
  [
    'D4',
    'East Crawl Wall & Spoon Slope',
    'courtyard',
    0.4,
    false,
    undefined,
    ['job_accept_spot', 'spoon_slope'],
    { type: 'campaign_paint_loading_bay', u: 0.82, v: 0.18 },
  ],
  ['E4', 'East Crawl Wall — Hole Four', 'courtyard', 0.4, true, undefined, ['crawl_wall', 'wall_hole_4']],

  [
    'A5',
    'Expedition Fence West (Way Out)',
    'street',
    0.18,
    false,
    'base',
    ['departure_bay', 'way_out', 'apron'],
    { type: 'campaign_sign_civic_stop', u: 0.16, v: 0.18 },
  ],
  ['B5', 'Outer Shed-Leg Doorway & Lanterns', 'street', 0.18, false, undefined, ['tomorrows_work', 'outer_door']],
  [
    'C5',
    'Left-Bowled Spoon Fence & Cork Drain',
    'street',
    0.18,
    false,
    'district',
    ['public_line', 'spoon_pile', 'cork_drain', 'apron'],
  ],
  ['D5', 'Toe-End Return Apron', 'street', 0.18, false, undefined, ['toe_apron', 'apron']],
  [
    'E5',
    'East Crawl Wall — Hole Five & Far Door',
    'courtyard',
    0.18,
    true,
    undefined,
    ['crawl_wall', 'wall_hole_5', 'neighbor_door'],
  ],
];

function buildShedLegCells(stage: LittleThingsStageId): Readonly<Record<SurveyGridCoord, CampaignCellSpec>> {
  const cells: Record<string, CampaignCellSpec> = {};
  for (const [coord, rawName, surface, elevation, infantryOnly, landmarkKind, tags, prop] of SHED_LEG_CELL_ROWS) {
    const name =
      stage === 'after_m7' && coord === 'C4'
        ? 'Postman’s Laundry Dance Floor'
        : stage === 'after_ending' && coord === 'C1'
          ? 'Blue Pump Moon & Folded Shed-Skin Letter'
          : rawName;
    cells[coord] = {
      coord,
      name,
      surface,
      elevation,
      buildable: false,
      noBuildReason: 'chitin_home_no_construction',
      ...(infantryOnly ? { infantryOnly: true } : {}),
      ...(landmarkKind ? { landmarkKind } : {}),
      tags,
      ...(prop ? { props: [{ type: prop.type, u: prop.u, v: prop.v, yaw: 0 }] } : {}),
    };
  }
  return cells as Readonly<Record<SurveyGridCoord, CampaignCellSpec>>;
}

export function buildLittleThingsMapSpec(stage: LittleThingsStageId = 'after_m1'): CampaignMapSpec {
  return {
    id: stage === 'after_m1' ? 'chitin-home' : `chitin-home-${stage}`,
    title: 'The place for little things',
    districtTitle: 'Inside the shed leg (55x55)',
    location: 'Long Mother’s cast-off leg',
    seed: 35301,
    theme: 'acid_marsh',
    forceNight: true,
    footprint: { widthTiles: 55, heightTiles: 55 },
    outerWorld: {
      defaultStyle: 'slopes',
      north: 'slopes',
      south: 'offstage_road',
      east: 'slopes',
      west: 'water',
      waterElevation: -0.65,
      slopeElevation: 1.55,
      offstageDestinations: [
        { id: 'caldera_expedition_trail', name: 'Expedition Way Out', edge: 'south', anchorCoord: 'A5', widthTiles: 3 },
        { id: 'outer_lantern_apron', name: 'Outer Shed-Leg Apron', edge: 'south', anchorCoord: 'B5', widthTiles: 3 },
      ],
    },
    cells: buildShedLegCells(stage),
    closedBoundaries: [
      // Thin chitin partition separating main hall (D) from inside-the-wall crawlway (E) except at D3->E3 & D4->E4 openings
      { from: 'D1', to: 'E1', kind: 'fence', thicknessTiles: 1 },
      { from: 'D2', to: 'E2', kind: 'fence', thicknessTiles: 1 },
      { from: 'D5', to: 'E5', kind: 'fence', thicknessTiles: 1 },
    ],
    roads: [
      {
        id: 'toe-fence-apron',
        name: 'South Toe Fence & Drain Walk',
        cls: 'arterial',
        cells: ['A5', 'B5', 'C5', 'D5'],
        widthTiles: 3,
        vehicleLane: true,
        convoyApronCells: ['A5', 'D5'],
        minConvoyApronTiles: 4,
      },
      {
        id: 'central-slope-spine',
        name: 'Central Sloped Spine',
        cls: 'track',
        cells: ['C1', 'C2', 'C3', 'C4', 'C5'],
        widthTiles: 3,
      },
    ],
    crossings: [
      {
        id: 'crawl-entry-d3-e3',
        name: 'East Wall Crawl Entry',
        kind: 'alley',
        from: 'D3',
        to: 'E3',
        widthTiles: 2,
        publicWalkway: true,
        allowedClasses: INFANTRY_WALL_CLASSES,
      },
      {
        id: 'crawl-entry-d4-e4',
        name: 'Lower Crawl Wall Opening',
        kind: 'alley',
        from: 'D4',
        to: 'E4',
        widthTiles: 2,
        publicWalkway: true,
        allowedClasses: INFANTRY_WALL_CLASSES,
      },
      {
        id: 'wall-run-e1-e2',
        name: 'Wall Hole One to Two',
        kind: 'alley',
        from: 'E1',
        to: 'E2',
        widthTiles: 2,
        publicWalkway: true,
        allowedClasses: INFANTRY_WALL_CLASSES,
      },
      {
        id: 'wall-run-e2-e3',
        name: 'Wall Hole Two to Three',
        kind: 'alley',
        from: 'E2',
        to: 'E3',
        widthTiles: 2,
        publicWalkway: true,
        allowedClasses: INFANTRY_WALL_CLASSES,
      },
      {
        id: 'wall-run-e3-e4',
        name: 'Wall Hole Three to Four',
        kind: 'alley',
        from: 'E3',
        to: 'E4',
        widthTiles: 2,
        publicWalkway: true,
        allowedClasses: INFANTRY_WALL_CLASSES,
      },
      {
        id: 'wall-run-e4-e5',
        name: 'Wall Hole Four to Five',
        kind: 'alley',
        from: 'E4',
        to: 'E5',
        widthTiles: 2,
        publicWalkway: true,
        allowedClasses: INFANTRY_WALL_CLASSES,
      },
    ],
    starterIncome: [],
    factionSpawns: [
      {
        id: 'chitin-home-hall',
        team: 0,
        faction: 'chitin',
        role: 'player',
        coord: 'C3',
        facingYaw: 0,
        movementClasses: ['infantry', 'hover'],
      },
    ],
    accessTargets: [
      {
        id: 'ch-home-blue-pump',
        name: 'Shifting Blue Pump Moon',
        kind: 'objective',
        coord: 'C1',
        mandatory: true,
        requiredMovementClasses: FLOOR_CLASSES,
      },
      {
        id: 'ch-home-east-wall-cup',
        name: 'East Wall Five Holes & Tin Cup',
        kind: 'pickup',
        coord: 'E3',
        mandatory: true,
        requiredMovementClasses: INFANTRY_WALL_CLASSES,
      },
      {
        id: 'ch-home-cork-drain',
        name: 'Left-Bowled Spoon Fence & Cork Drain',
        kind: 'objective',
        coord: 'C5',
        mandatory: true,
        requiredMovementClasses: FLOOR_CLASSES,
      },
      {
        id: 'ch-home-way-out',
        name: 'Expedition Fence West (Way Out)',
        kind: 'exit',
        coord: 'A5',
        mandatory: true,
        requiredMovementClasses: FLOOR_CLASSES,
      },
    ],
    minWalkwayWidthTiles: 2,
  };
}

export const LITTLE_THINGS_MAP_SPEC: CampaignMapSpec = buildLittleThingsMapSpec('after_m1');

export function loadLittleThingsMap(
  stage: LittleThingsStageId = 'after_m1',
  seed = 35301
): { readonly map: CampaignGameMap; readonly validation: CampaignMapValidationResult } {
  const map = loadCampaignMap(buildLittleThingsMapSpec(stage), { seed, strict: true });
  const validation = validateCampaignMapLayout(map);
  return { map, validation };
}

// ============================================================================
// Strict Private-Memory Registry & Non-Leak Contract (Through Last Letter)
// ============================================================================

export interface ChitinPrivateMemoryRecord {
  readonly id: PrivateMemoryId;
  readonly holder: 'tik' | 'swarm-oracle' | 'wall-children' | 'outlying-guest';
  readonly chapterOrigin: string;
  readonly visibility: 'private_folded';
  readonly sharedWithChorus: false;
  readonly forbiddenPublicTokens: readonly string[];
  readonly summary: string;
}

export const CHITIN_PRIVATE_MEMORIES: readonly ChitinPrivateMemoryRecord[] = Object.freeze([
  Object.freeze({
    id: 'priv:tik-root-pocket',
    holder: 'tik',
    chapterOrigin: 'chitin-01',
    visibility: 'private_folded',
    sharedWithChorus: false,
    forbiddenPublicTokens: Object.freeze(['Will you please get out of my room', 'scratches in the root pocket']),
    summary: 'Tik’s solitary root pocket and privately chosen tin-cup name.',
  }),
  Object.freeze({
    id: 'priv:wall-hole-exchanges',
    holder: 'wall-children',
    chapterOrigin: 'chitin-visit-1',
    visibility: 'private_folded',
    sharedWithChorus: false,
    forbiddenPublicTokens: Object.freeze(['imaginary friend behind wall', 'two of you with the same name']),
    summary: 'Private tin-cup exchanges passed between the two children across the five wall holes.',
  }),
  Object.freeze({
    id: 'priv:unshared-meal-dreams',
    holder: 'outlying-guest',
    chapterOrigin: 'chitin-visit-3',
    visibility: 'private_folded',
    sharedWithChorus: false,
    forbiddenPublicTokens: Object.freeze(['private dream preference', 'unshared dream transcript']),
    summary: 'Unshared private dreams while Long Mother is away; no chorus reads the guest’s preference.',
  }),
  Object.freeze({
    id: 'priv:tik-nim-afterward',
    holder: 'tik',
    chapterOrigin: 'chitin-07',
    visibility: 'private_folded',
    sharedWithChorus: false,
    forbiddenPublicTokens: Object.freeze(['what Nim did afterward', 'kept from Long Mother']),
    summary: 'What Nim did afterward inside the severed memory, kept privately by Tik alone.',
  }),
  Object.freeze({
    id: 'priv:last-letter-for-you',
    holder: 'swarm-oracle',
    chapterOrigin: 'after-the-fracture',
    visibility: 'private_folded',
    sharedWithChorus: false,
    forbiddenPublicTokens: Object.freeze(['For you', 'six legs too many', 'terrible artist']),
    summary:
      'Folded shed-skin drawings of old Nim with young Long Mother and Tik across the gap, inscribed in tiny corner scratches "For you" and folded back up unshared.',
  }),
]);

export interface LastLetterPrivateReading {
  readonly readable: boolean;
  readonly reason?: 'BEFORE_FRACTURE' | 'FOLDED_PRIVATE';
  readonly foldedBackUp: true;
  readonly sharedWithChorus: false;
  readonly drawings?: readonly [string, string];
  readonly cornerInscription?: 'For you';
}

export interface ChorusShareRefusal {
  readonly memoryId: PrivateMemoryId;
  readonly shared: false;
  readonly foldedBackUp: true;
  readonly leakedToChorus: false;
  readonly reason: 'PRIVATE_MEMORY_PROTECTED';
}

export interface ChitinPrivateMemoryAudit {
  readonly ok: boolean;
  readonly elderLegInanimate: true;
  readonly protectedMemoryCount: number;
  readonly leakedTokens: readonly string[];
  readonly publicSurfaceCountAudited: number;
}

// ============================================================================
// #335 Rehearsal Request Builder for Chitin Home Visits
// ============================================================================

export function buildLittleThingsRehearsalRequest(
  visitId: 'chitin-visit-1' | 'chitin-visit-2' | 'chitin-visit-3',
  options?: { readonly seed?: number }
): CampaignRehearsalRequest {
  const stage: LittleThingsStageId =
    visitId === 'chitin-visit-1' ? 'after_m1' : visitId === 'chitin-visit-2' ? 'after_m4' : 'after_m7';
  const focusCoord: SurveyGridCoord = visitId === 'chitin-visit-1' ? 'E3' : visitId === 'chitin-visit-2' ? 'C5' : 'C3';
  return {
    id: `rehearsal:${visitId}`,
    label: `Chitin Home Rehearsal — ${visitId}`,
    commandId: 'chitin',
    homeVisitId: visitId,
    mapSpec: buildLittleThingsMapSpec(stage),
    seed: options?.seed ?? 35311,
    historyFlags: {
      'chitin.home.elder_leg_inanimate': true,
      'chitin.home.private_memories_sealed': true,
      'chitin.home.stage': stage,
    },
    steps: [
      { simTick: 2, kind: 'unit.move', payload: { unitId: 1, coord: 'D4' } },
      { simTick: 5, kind: 'unit.move', payload: { unitId: 1, coord: focusCoord } },
      { simTick: 9, kind: 'unit.move', payload: { unitId: 1, coord: 'A5' } },
    ],
    totalTicks: 24,
  };
}

// ============================================================================
// Interactive Chitin Home Controller (Composes #342 + #330 + Privacy Gate)
// ============================================================================

export type WallGiftId = 'button' | 'seed' | 'spoon';
export type WallReturnItemId = 'picture' | 'spoiled_fruit' | 'right_bowled_spoons';

export interface EggInWallState {
  readonly accepted: boolean;
  readonly eggCoord: SurveyGridCoord;
  readonly rolledUphillAttempts: number;
  readonly oldMantisUnderBluePump: boolean;
  readonly eggAnchoredAtWallHole: boolean;
  readonly lookedThroughHoleIds: readonly string[];
  readonly giftsGiven: readonly WallGiftId[];
  readonly returnsReceived: readonly WallReturnItemId[];
  readonly mechanicalMoonReceived: boolean;
  readonly nurseryLightStatus: NurseryLightStatus;
  readonly spoonOrientation: SpoonClusterOrientation;
  readonly darkSleepComplaintsReceived: boolean;
  readonly noseShapedSixthHoleDrilled: boolean;
}

export interface TasteCarrierState {
  readonly kind: TasteKind;
  readonly gathered: boolean;
  readonly wrappedInMiteSilk: boolean;
  readonly silkTurnsLeft: number;
  readonly footstepMutations: number;
  readonly state: 'fresh' | 'altered_by_foot' | 'forgotten';
}

export interface CarryTasteState {
  readonly accepted: boolean;
  readonly footstepTurns: number;
  readonly tastes: Readonly<Record<TasteKind, TasteCarrierState>>;
  readonly resolvedAddress: WaterAddressId | null;
  readonly replyArtifact: 'rusty_locker_token' | 'lift_operator_sketch' | 'pickled_apricot_independence' | null;
  readonly cinemaCoatBrineMatch: boolean;
  readonly danceFloorScheduled: boolean;
  readonly envelopeBackText: typeof MINERS_SEA_ENVELOPE_TEXT;
}

export interface CookingPotState {
  readonly id: PotId;
  readonly ingredient: MealIngredient | null;
  readonly lidClosed: boolean;
  readonly warm: boolean;
  readonly saltedByMoth: boolean;
  readonly trappedSound: string | null;
  readonly rindEatenByNeighborRoot: boolean;
}

export interface UnsharedMealState {
  readonly accepted: boolean;
  readonly longMotherAway: true;
  readonly sharedDreamsSuspended: true;
  readonly outerDoorOpened: boolean;
  readonly guestCoord: SurveyGridCoord;
  readonly guestStatus:
    | 'inspecting_nicest_things'
    | 'dug_dish_cave'
    | 'whistling_to_bed'
    | 'headed_to_coast'
    | 'folded_in_chair'
    | 'departing'
    | 'reunited_grandmother'
    | 'left_cold_pot';
  readonly wallChildSpoonTapActive: boolean;
  readonly pots: Readonly<Record<PotId, CookingPotState>>;
  readonly grandmotherIdentityFound: boolean;
  readonly doorToDoorJourneyMade: boolean;
  readonly twoPartFeastDrawingLeft: boolean;
}

export interface LittleThingsHomeRuntime {
  readonly homeId: typeof CHITIN_HOME_ID;
  readonly stage: LittleThingsStageDescriptor;
  readonly map: CampaignGameMap;
  readonly mapValidation: CampaignMapValidationResult;
  readonly session: CampaignHomeSession;
  readonly artManifest: LittleThingsArtManifest;

  // Ambient / shadow / breathing wall / captions
  triggerOverheadFootPass(active: boolean): {
    readonly roomDarkened: boolean;
    readonly outsideLanternsLit: boolean;
    readonly elderLegRemainsInanimate: true;
  };
  setBreathingWallHeight(height: BreathingWallHeight): BreathingWallHeight;
  getBreathingWallHeight(): BreathingWallHeight;
  getCaptionLog(): readonly LittleThingsCaptionEntry[];
  verifyFloorSlopesToToes(): boolean;

  // Visit 1 — An egg in the wall
  getEggInWallState(): EggInWallState;
  startEggInWall(): void;
  attemptDirectEggPickup(): EggInWallState;
  moveOldMantisUnderBluePump(): EggInWallState;
  tryOldMantisCrawlWall(): { readonly allowed: false; readonly reason: 'TOO_LARGE_FOR_EAST_WALL' };
  crawlYoungMantisThroughHole(holeIndex: 1 | 2 | 3 | 4 | 5): EggInWallState;
  passGiftThroughTinCup(gift: WallGiftId): EggInWallState;
  chooseMechanicalMoonFate(choice: 'keep-mechanical-moon' | 'return-mechanical-moon'): EggInWallState;

  // Visit 2 — Please carry this taste
  getCarryTasteState(): CarryTasteState;
  startCarryTaste(): void;
  gatherLaundryTaste(kind: TasteKind): CarryTasteState;
  wrapTasteWithWeaverMite(kind: TasteKind): CarryTasteState;
  advanceFootstepTurn(): CarryTasteState;
  deliverTastesToCorkPostman(): CarryTasteState;

  // Visit 3 — The unshared meal
  getUnsharedMealState(): UnsharedMealState;
  startUnsharedMeal(): void;
  carryIngredientWithYoungMantis(potId: PotId, ingredient: MealIngredient): UnsharedMealState;
  moveFireWithOldMantis(potId: PotId): UnsharedMealState;
  setPotLidWithOldMantis(potId: PotId, closed: boolean): UnsharedMealState;
  openOuterDoor(): UnsharedMealState;
  servePotToGuest(potId: PotId): UnsharedMealState;
  triggerGuestDepartureAndWallSpoonTap(): UnsharedMealState;
  closeColdPotOnSpoonTap(potId: PotId): UnsharedMealState;
  letGuestLeaveWithoutRecognition(): UnsharedMealState;

  // Strict privacy & last-letter gate
  inspectChorusPublicView(): {
    readonly publicLine: string;
    readonly rosterBoardTitle: string;
    readonly publicMemories: readonly string[];
    readonly privateMemoriesExposed: 0;
  };
  attemptShareWithChorus(memoryId: PrivateMemoryId): ChorusShareRefusal;
  openFoldedLastLetter(
    reader: 'swarm-oracle' | 'covenant-chorus' | 'long-mother' | 'public-line'
  ): LastLetterPrivateReading;
  auditPrivateMemoryNonLeak(profile?: CampaignCommandProfileRecord): ChitinPrivateMemoryAudit;

  // Commit / decline / depart / archive replay (#342)
  commitActiveVisit(store: CampaignProfileStore, timestampIso?: string): CampaignHomeCommitResult;
  declineAndDepart(store: CampaignProfileStore, timestampIso?: string): CampaignHomeDepartResult;
}

export function openLittleThingsHome(
  store: CampaignProfileStore,
  visitId?: CampaignHomeVisitId | null,
  options?: { readonly stageOverride?: LittleThingsStageId }
): LittleThingsHomeRuntime {
  const profile = store.commands.chitin;
  const session = openHomeSessionFromStore(store, 'chitin', visitId);
  const stage = resolveLittleThingsStage(profile, options?.stageOverride ?? mapVisitToStage(session.visitId));
  const { map, validation: mapValidation } = loadLittleThingsMap(stage.stageId);

  let wallHeight: BreathingWallHeight = stage.breathingWallHeight;
  let captionIdx = 0;
  const captions: LittleThingsCaptionEntry[] = [];

  const pushCaption = (
    cueId: string,
    visibleCueKind: string,
    sightDescription: string,
    captionLine: string,
    chorusPublic = true
  ): LittleThingsCaptionEntry => {
    const entry: LittleThingsCaptionEntry = Object.freeze({
      index: ++captionIdx,
      cueId,
      visibleCueKind,
      sightDescription,
      captionLine,
      chorusPublic,
    });
    captions.push(entry);
    return entry;
  };

  pushCaption(stage.primaryScoreCueId, 'blue_pump_moon_pulse', stage.visualStateNote, stage.sceneCaption, true);

  // Visit 1 state
  const egg = {
    accepted: false,
    eggCoord: 'C5' as SurveyGridCoord,
    rolledUphillAttempts: 0,
    oldMantisUnderBluePump: false,
    eggAnchoredAtWallHole: false,
    lookedHoles: new Set<string>(),
    gifts: [] as WallGiftId[],
    returns: [] as WallReturnItemId[],
    mechanicalMoonReceived: false,
    nurseryLightStatus: stage.nurseryLight as NurseryLightStatus,
    spoonOrientation: stage.spoonOrientation as SpoonClusterOrientation,
    darkSleepComplaintsReceived: false,
    noseShapedSixthHoleDrilled: stage.nurseryLight === 'nose_star_map',
  };

  // Visit 2 state
  const makeTaste = (kind: TasteKind): TasteCarrierState => ({
    kind,
    gathered: false,
    wrappedInMiteSilk: false,
    silkTurnsLeft: 0,
    footstepMutations: 0,
    state: 'fresh',
  });
  const tasteRun = {
    accepted: false,
    footstepTurns: 0,
    tastes: {
      sour: makeTaste('sour'),
      sweet: makeTaste('sweet'),
      salty: makeTaste('salty'),
    } as Record<TasteKind, TasteCarrierState>,
    resolvedAddress: null as WaterAddressId | null,
    replyArtifact: null as CarryTasteState['replyArtifact'],
    cinemaCoatBrineMatch: false,
    danceFloorScheduled: stage.laundryDanceFloorActive,
  };

  // Visit 3 state
  const makePot = (id: PotId): CookingPotState => ({
    id,
    ingredient: null,
    lidClosed: false,
    warm: id === 'pot_1',
    saltedByMoth: false,
    trappedSound: null,
    rindEatenByNeighborRoot: false,
  });
  const meal = {
    accepted: false,
    outerDoorOpened: false,
    guestCoord: 'A3' as SurveyGridCoord,
    guestStatus: 'inspecting_nicest_things' as UnsharedMealState['guestStatus'],
    wallChildSpoonTapActive: false,
    pots: {
      pot_1: makePot('pot_1'),
      pot_2: makePot('pot_2'),
      pot_3: makePot('pot_3'),
      pot_4: makePot('pot_4'),
    } as Record<PotId, CookingPotState>,
    grandmotherIdentityFound: false,
    doorToDoorJourneyMade: false,
    twoPartFeastDrawingLeft: false,
  };

  const snapEgg = (): EggInWallState =>
    Object.freeze({
      accepted: egg.accepted,
      eggCoord: egg.eggCoord,
      rolledUphillAttempts: egg.rolledUphillAttempts,
      oldMantisUnderBluePump: egg.oldMantisUnderBluePump,
      eggAnchoredAtWallHole: egg.eggAnchoredAtWallHole,
      lookedThroughHoleIds: Object.freeze([...egg.lookedHoles]),
      giftsGiven: Object.freeze([...egg.gifts]),
      returnsReceived: Object.freeze([...egg.returns]),
      mechanicalMoonReceived: egg.mechanicalMoonReceived,
      nurseryLightStatus: egg.nurseryLightStatus,
      spoonOrientation: egg.spoonOrientation,
      darkSleepComplaintsReceived: egg.darkSleepComplaintsReceived,
      noseShapedSixthHoleDrilled: egg.noseShapedSixthHoleDrilled,
    });

  const snapTaste = (): CarryTasteState =>
    Object.freeze({
      accepted: tasteRun.accepted,
      footstepTurns: tasteRun.footstepTurns,
      tastes: Object.freeze({
        sour: Object.freeze({ ...tasteRun.tastes.sour }),
        sweet: Object.freeze({ ...tasteRun.tastes.sweet }),
        salty: Object.freeze({ ...tasteRun.tastes.salty }),
      }),
      resolvedAddress: tasteRun.resolvedAddress,
      replyArtifact: tasteRun.replyArtifact,
      cinemaCoatBrineMatch: tasteRun.cinemaCoatBrineMatch,
      danceFloorScheduled: tasteRun.danceFloorScheduled,
      envelopeBackText: MINERS_SEA_ENVELOPE_TEXT,
    });

  const snapMeal = (): UnsharedMealState =>
    Object.freeze({
      accepted: meal.accepted,
      longMotherAway: true as const,
      sharedDreamsSuspended: true as const,
      outerDoorOpened: meal.outerDoorOpened,
      guestCoord: meal.guestCoord,
      guestStatus: meal.guestStatus,
      wallChildSpoonTapActive: meal.wallChildSpoonTapActive,
      pots: Object.freeze({
        pot_1: Object.freeze({ ...meal.pots.pot_1 }),
        pot_2: Object.freeze({ ...meal.pots.pot_2 }),
        pot_3: Object.freeze({ ...meal.pots.pot_3 }),
        pot_4: Object.freeze({ ...meal.pots.pot_4 }),
      }),
      grandmotherIdentityFound: meal.grandmotherIdentityFound,
      doorToDoorJourneyMade: meal.doorToDoorJourneyMade,
      twoPartFeastDrawingLeft: meal.twoPartFeastDrawingLeft,
    });

  const acceptAtEastSlope = (): number => {
    const unitId = session.getUnits()[0].id;
    session.moveUnitToZone(unitId, 'job_accept_spot');
    const res = session.acceptOuting(unitId);
    if (!res.accepted) {
      throw new Error(`Failed to accept Chitin home assignment: ${res.reason ?? 'unknown'}`);
    }
    return unitId;
  };

  const applyPotInteractions = (): void => {
    const ordered: PotId[] = ['pot_1', 'pot_2', 'pot_3', 'pot_4'];
    for (let i = 0; i < ordered.length; i++) {
      const pot = meal.pots[ordered[i]];
      if (pot.ingredient === 'young_root' && !pot.lidClosed) {
        for (const neighborIdx of [i - 1, i + 1]) {
          const nId = ordered[neighborIdx];
          if (!nId) continue;
          const neighbor = meal.pots[nId];
          if (neighbor.ingredient === 'orange_rind' && !neighbor.lidClosed) {
            meal.pots[nId] = { ...neighbor, ingredient: null, rindEatenByNeighborRoot: true };
          }
        }
      }
      if (pot.warm && !pot.lidClosed && !meal.outerDoorOpened && pot.ingredient !== 'salt_moth') {
        const hasMothNearby = ordered.some((id) => meal.pots[id].ingredient === 'salt_moth');
        if (hasMothNearby) {
          meal.pots[ordered[i]] = { ...meal.pots[ordered[i]], saltedByMoth: true };
        }
      }
    }
  };

  const inspectChorusPublicView = () => {
    const pub = session.inspectIdleView('public_line', { profile });
    const board = session.inspectIdleView('roster_board', { profile });
    const publicMemories: string[] = [
      'Hanging memory library holds only earned Covenant chapter records.',
      pub.kind === 'public_line' ? pub.sceneryNote : '',
    ].filter(Boolean);
    return Object.freeze({
      publicLine: pub.kind === 'public_line' ? pub.neighborhoodLine : '',
      rosterBoardTitle: board.kind === 'roster_board' ? board.zoneLabel : 'Hanging memory library',
      publicMemories: Object.freeze(publicMemories),
      privateMemoriesExposed: 0 as const,
    });
  };

  return {
    homeId: CHITIN_HOME_ID,
    stage,
    map,
    mapValidation,
    session,
    artManifest: LITTLE_THINGS_ART_MANIFEST,

    triggerOverheadFootPass: (active) => {
      pushCaption(
        'sfx:amb_oneshot_chime',
        active ? 'overhead_shadow_lanterns_on' : 'overhead_shadow_cleared',
        active
          ? 'The great living body passes between home and sun; the shed leg darkens while outside lanterns switch on automatically.'
          : 'Shadow clears; outside lanterns dim while the elder shed leg stays still and inanimate.',
        active
          ? '[Overhead Shadow] The room darkens as the new foot passes overhead; outside lanterns light.'
          : '[Overhead Shadow] Light returns across the outside doorway.'
      );
      return Object.freeze({
        roomDarkened: active,
        outsideLanternsLit: active,
        elderLegRemainsInanimate: true as const,
      });
    },
    setBreathingWallHeight: (height) => {
      wallHeight = height;
      return wallHeight;
    },
    getBreathingWallHeight: () => wallHeight,
    getCaptionLog: () => Object.freeze([...captions]),
    verifyFloorSlopesToToes: () => {
      const r1 = map.campaign.cells.C1.elevation;
      const r2 = map.campaign.cells.C2.elevation;
      const r3 = map.campaign.cells.C3.elevation;
      const r4 = map.campaign.cells.C4.elevation;
      const r5 = map.campaign.cells.C5.elevation;
      return r1 > r2 && r2 > r3 && r3 > r4 && r4 > r5;
    },

    getEggInWallState: snapEgg,
    startEggInWall: () => {
      acceptAtEastSlope();
      egg.accepted = true;
      egg.eggCoord = 'C5';
      pushCaption(
        'comm:score:chitin-sea-song-spoons',
        'rolling_egg_spoon_pile',
        'A smooth circular egg rolls down the sloped floor into the left-bowled spoon pile at C5.',
        '[Sea Song — Turn 1] A round object rolls downhill into the spoon pile; two turns of an old sea song begin.'
      );
    },
    attemptDirectEggPickup: () => {
      egg.rolledUphillAttempts += 1;
      egg.eggCoord = 'C3';
      pushCaption(
        'comm:sfx:chitin-spoon-empty-cup',
        'egg_rolls_uphill',
        'Reaching directly for the egg makes it roll swiftly uphill toward the blue pump glow.',
        '[Slope] Trying to pick up the egg sends it rolling uphill away from your claws.'
      );
      return snapEgg();
    },
    moveOldMantisUnderBluePump: () => {
      const oldId = session.getUnits()[0].id;
      session.issueMoveOrder(oldId, { coord: 'C1', x: 55, z: 11 });
      session.performOutingStep('align-blue-eye', oldId);
      egg.oldMantisUnderBluePump = true;
      egg.eggCoord = 'E3';
      egg.eggAnchoredAtWallHole = true;
      pushCaption(
        'comm:sfx:chitin-spoon-empty-cup',
        'blue_eye_egg_anchor',
        'Old Mantis stands under the low blue pump; the egg follows the good right eye and pauses at hole three as something tugs from the far side.',
        '[Blue Pump] Under the blue light, the egg holds steady at the nearest wall hole while a tin cup appears in the opening.'
      );
      return snapEgg();
    },
    tryOldMantisCrawlWall: () =>
      Object.freeze({
        allowed: false as const,
        reason: 'TOO_LARGE_FOR_EAST_WALL' as const,
      }),
    crawlYoungMantisThroughHole: (holeIndex) => {
      const youngId = session.getUnits()[1]?.id ?? session.getUnits()[0].id;
      const holeCoord = `E${holeIndex}` as SurveyGridCoord;
      session.issueMoveOrder(youngId, { coord: holeCoord, x: 99, z: holeIndex * 20 });
      egg.lookedHoles.add(`hole_${holeIndex}`);
      pushCaption(
        'comm:sfx:chitin-spoon-empty-cup',
        'wall_hole_circle_view',
        `Young Mantis peeks through wall hole ${holeIndex} onto a bright circle of floor and a waiting tin cup.`,
        `[East Wall — Hole ${holeIndex}] Looking through the hole reveals a circle of floor; the other child sets a tin cup in the opening.`,
        false
      );
      return snapEgg();
    },
    passGiftThroughTinCup: (gift) => {
      const youngId = session.getUnits()[1]?.id ?? session.getUnits()[0].id;
      session.issueMoveOrder(youngId, { coord: 'E3', x: 99, z: 55 });
      if (!egg.gifts.includes(gift)) egg.gifts.push(gift);

      if (gift === 'button') {
        egg.returns.push('picture');
        pushCaption(
          'comm:sfx:chitin-spoon-empty-cup',
          'cup_ring_ripple',
          'Button drops into the tin cup; a small folded picture slides back through the wall hole.',
          '[Tin Cup] Passing a button earns a picture from the other side of the wall.',
          false
        );
      } else if (gift === 'seed') {
        egg.returns.push('spoiled_fruit');
        pushCaption(
          'comm:sfx:chitin-spoon-empty-cup',
          'cup_ring_ripple',
          'Seed passes across the hole; a soft piece of fruit gone off on the journey comes back.',
          '[Tin Cup] Passing a seed brings back a piece of fruit that went off on the journey.',
          false
        );
      } else {
        egg.returns.push('right_bowled_spoons');
        egg.spoonOrientation = 'paired_left_and_right';
        pushCaption(
          'comm:sfx:chitin-spoon-empty-cup',
          'reversible_spoon_cluster_flip',
          'An armful of right-bowled spoons clatters through the opening beside your left-bowled stack.',
          '[Tin Cup] Passing a spoon makes the other child roar with laughter and return with an armful of spoons, all bowls to the right.',
          false
        );
      }

      if (egg.gifts.length >= 2 && !egg.mechanicalMoonReceived) {
        egg.mechanicalMoonReceived = true;
        session.performOutingStep('trade-two-gifts', youngId);
        pushCaption(
          'sfx:amb_oneshot_chime',
          'mechanical_moon_cradle',
          'The circular egg slides through the hole: a tiny mechanical moon fitted with a cup for cradling a grub.',
          '[Egg Received] After two traded gifts, the child sends the egg through — a tiny mechanical moon with a cup for cradling a grub.'
        );
      }
      return snapEgg();
    },
    chooseMechanicalMoonFate: (choice) => {
      if (!egg.mechanicalMoonReceived) {
        throw new Error('Give two gifts through the wall holes before choosing the mechanical moon fate.');
      }
      if (choice === 'keep-mechanical-moon') {
        egg.nurseryLightStatus = 'blue_moon_cradle';
        egg.darkSleepComplaintsReceived = true;
        session.stageOutingOutcome('keep-mechanical-moon');
        pushCaption(
          'music:spore-canopy',
          'nursery_blue_light_restored',
          'Mechanical moon hangs over the nursery cradle, washing the alcove in calm blue light.',
          '[Nursery Light Restored] Keeping the mechanical moon lights the shore in Supper blue; small complaints about sleeping in the dark arrive through the wall.'
        );
      } else {
        egg.nurseryLightStatus = 'nose_star_map';
        egg.noseShapedSixthHoleDrilled = true;
        session.stageOutingOutcome('return-mechanical-moon');
        pushCaption(
          'comm:sfx:chitin-spoon-empty-cup',
          'star_map_six_holes',
          'Returned moon illuminates the five wall holes into a glowing star map with a sixth hole drilled in the shape of a nose.',
          '[Star Map] Returning the mechanical moon turns the far side of the wall into a star map with a new nose-shaped hole.'
        );
      }
      return snapEgg();
    },

    getCarryTasteState: snapTaste,
    startCarryTaste: () => {
      acceptAtEastSlope();
      tasteRun.accepted = true;
      pushCaption(
        'sfx:amb_harbor',
        'laundry_lines_dripping',
        'Five dripping laundry lines span the wet forecourt; floor current carries flavors downhill to the cork-coated postman.',
        '[Forecourt] The miners who wrote a letter to the sea ask you to carry sour, sweet, and salty tastes down to the cork postman.'
      );
    },
    gatherLaundryTaste: (kind) => {
      const youngId = session.getUnits()[1]?.id ?? session.getUnits()[0].id;
      session.issueMoveOrder(youngId, { coord: 'C4', x: 55, z: 77 });
      tasteRun.tastes[kind] = { ...tasteRun.tastes[kind], gathered: true };
      pushCaption(
        'sfx:amb_harbor',
        `taste_drop_${kind}`,
        `Young Mantis catches the ${kind} drop under a tongue on the dripping laundry line.`,
        `[Laundry Line] Gathered a ${kind} flavor along the downhill floor current.`
      );
      return snapTaste();
    },
    wrapTasteWithWeaverMite: (kind) => {
      const miteId = session.getUnits()[0].id;
      session.issueMoveOrder(miteId, { coord: 'C3', x: 55, z: 55 });
      const cur = tasteRun.tastes[kind];
      tasteRun.tastes[kind] = {
        ...cur,
        gathered: true,
        wrappedInMiteSilk: true,
        silkTurnsLeft: 2,
      };
      session.performOutingStep('wrap-sour-silk', miteId);
      pushCaption(
        'music:spore-canopy',
        `mite_silk_wrap_${kind}`,
        `Weaver Mite wraps the ${kind} flavor in glossy white thread, shielding it for two passing-foot turns.`,
        `[Mite Thread] Wrapped the ${kind} flavor in silk thread; it keeps true for two more turns.`
      );
      return snapTaste();
    },
    advanceFootstepTurn: () => {
      tasteRun.footstepTurns += 1;
      for (const kind of ['sour', 'sweet', 'salty'] as const) {
        const cur = tasteRun.tastes[kind];
        if (!cur.gathered) continue;
        if (cur.silkTurnsLeft > 0) {
          tasteRun.tastes[kind] = { ...cur, silkTurnsLeft: cur.silkTurnsLeft - 1 };
        } else {
          const nextMut = cur.footstepMutations + 1;
          const nextState: TasteCarrierState['state'] =
            kind === 'sweet' && nextMut >= 1 ? 'forgotten' : 'altered_by_foot';
          tasteRun.tastes[kind] = {
            ...cur,
            footstepMutations: nextMut,
            state: nextState,
          };
        }
      }
      return snapTaste();
    },
    deliverTastesToCorkPostman: () => {
      const youngId = session.getUnits()[1]?.id ?? session.getUnits()[0].id;
      session.issueMoveOrder(youngId, { coord: 'C5', x: 55, z: 99 });
      session.performOutingStep('deliver-to-cork-postman', youngId);

      const sourPreserved =
        tasteRun.tastes.sour.gathered &&
        tasteRun.tastes.sour.state === 'fresh' &&
        tasteRun.tastes.sour.wrappedInMiteSilk;
      const sweetForgotten = tasteRun.tastes.sweet.gathered && tasteRun.tastes.sweet.state === 'forgotten';

      if (sourPreserved) {
        tasteRun.resolvedAddress = 'north_mine_brine_barrel';
        tasteRun.replyArtifact = 'lift_operator_sketch';
        tasteRun.cinemaCoatBrineMatch = true;
        tasteRun.danceFloorScheduled = true;
        session.stageOutingOutcome('silk-wrapped-sour-brine');
        pushCaption(
          'sfx:amb_harbor',
          'brine_barrel_sketch_reveal',
          'Cork postman reads the crisp sour taste: north mine brine barrel — yielding a sketch of the lift operator and turning the lines into a dance floor.',
          `[Postman Reply] Preserved sour points to the north mine brine barrel (smelling like the cinema coat) with a sketch of the lift operator inside. Back of envelope: "${MINERS_SEA_ENVELOPE_TEXT}"`
        );
      } else if (sweetForgotten) {
        tasteRun.resolvedAddress = 'pretend_sea_pond';
        tasteRun.replyArtifact = 'pickled_apricot_independence';
        session.stageOutingOutcome('pool-or-pond-reply');
        pushCaption(
          'sfx:amb_harbor',
          'pond_apricot_reply',
          'Forgotten sweet taste routes mail to the sixty-year pretend-sea pond, returning a pickled apricot and proud assertion of independence.',
          `[Postman Reply] Forgotten sweet addresses the pond pretending for sixty years to be the sea; reply brings a pickled apricot. Back of envelope: "${MINERS_SEA_ENVELOPE_TEXT}"`
        );
      } else {
        tasteRun.resolvedAddress = 'the_pool';
        tasteRun.replyArtifact = 'rusty_locker_token';
        session.stageOutingOutcome('pool-or-pond-reply');
        pushCaption(
          'sfx:amb_harbor',
          'pool_locker_token',
          'Nearest water match addresses the pool, returning a rusty locker token down the drain.',
          `[Postman Reply] Nearest match addresses the pool, returning a rusty locker token. Back of envelope: "${MINERS_SEA_ENVELOPE_TEXT}"`
        );
      }
      return snapTaste();
    },

    getUnsharedMealState: snapMeal,
    startUnsharedMeal: () => {
      acceptAtEastSlope();
      meal.accepted = true;
      meal.guestCoord = 'A3';
      meal.guestStatus = 'inspecting_nicest_things';
      pushCaption(
        'music:spore-canopy',
        'four_pots_guest_arrival',
        'Long Mother is away; an impatient outlying drone strides straight to A3 while four cooking pots wait in the hall.',
        '[Unshared Meal] With Long Mother gone, everyone has a different dream — cook for the early guest without asking what she likes.'
      );
    },
    carryIngredientWithYoungMantis: (potId, ingredient) => {
      const youngId = session.getUnits()[1]?.id ?? session.getUnits()[0].id;
      session.issueMoveOrder(youngId, { coord: 'C3', x: 55, z: 55 });
      meal.pots[potId] = { ...meal.pots[potId], ingredient };
      applyPotInteractions();
      session.performOutingStep('tend-four-pots', youngId);
      return snapMeal();
    },
    moveFireWithOldMantis: (potId) => {
      const oldId = session.getUnits()[0].id;
      session.issueMoveOrder(oldId, { coord: 'B3', x: 33, z: 55 });
      for (const id of ['pot_1', 'pot_2', 'pot_3', 'pot_4'] as const) {
        meal.pots[id] = { ...meal.pots[id], warm: id === potId };
      }
      applyPotInteractions();
      return snapMeal();
    },
    setPotLidWithOldMantis: (potId, closed) => {
      const oldId = session.getUnits()[0].id;
      session.issueMoveOrder(oldId, { coord: 'C3', x: 55, z: 55 });
      meal.pots[potId] = { ...meal.pots[potId], lidClosed: closed };
      applyPotInteractions();
      return snapMeal();
    },
    openOuterDoor: () => {
      meal.outerDoorOpened = true;
      pushCaption(
        'sfx:amb_oneshot_chime',
        'salt_moth_exit_door',
        'Outer shed-leg door opens; the salt moth flutters out, ceasing its crystal shower.',
        '[Outer Door] Opening the door releases the salt moth from the warm pot.'
      );
      return snapMeal();
    },
    servePotToGuest: (potId) => {
      const pot = meal.pots[potId];
      if (pot.saltedByMoth) {
        meal.guestStatus = 'headed_to_coast';
        pushCaption(
          'music:spore-canopy',
          'guest_coast_impulse',
          'A mouthful of moth-shed salt makes the old drone stand briskly, recalling urgent business on the coast.',
          '[Meal] Salt crystals make the guest recall an immediate need to go to the coast.'
        );
      } else if (pot.ingredient === 'young_root') {
        meal.guestStatus = 'dug_dish_cave';
        pushCaption(
          'music:spore-canopy',
          'guest_dish_cave',
          'Guest eats the young root and promptly digs a neat little cave into your best serving dish.',
          '[Meal] Given young root, she digs a little cave right in your best dish.'
        );
      } else if (pot.ingredient === 'orange_rind') {
        meal.guestStatus = 'whistling_to_bed';
        pushCaption(
          'music:spore-canopy',
          'guest_rind_whistle',
          'Guest whistles cheerfully through the orange rind all the way up toward the sleeping beds.',
          '[Meal] Given orange rind, she whistles through the skin of it all the way up to bed.'
        );
      } else if (pot.ingredient === 'red_meat' && !pot.lidClosed) {
        meal.guestStatus = 'folded_in_chair';
        meal.guestCoord = 'A3';
        pushCaption(
          'comm:voice:chitin-cast',
          'brother_home_warm_chair',
          'Red meat left in the light hums like a brother coming home; the old drone folds herself down into the living room chair.',
          '[Meal] Red meat in the light gives off the sound of a brother coming home; she settles into the old living room chair.'
        );
      }
      return snapMeal();
    },
    triggerGuestDepartureAndWallSpoonTap: () => {
      meal.guestStatus = 'departing';
      meal.guestCoord = 'B5';
      meal.wallChildSpoonTapActive = true;
      pushCaption(
        'comm:sfx:chitin-spoon-empty-cup',
        'cup_ring_ripple',
        'As the guest turns for the door, a clean ripple rings from the east wall: the child drops his spoon into the tin cup.',
        '[East Wall — Single Tap] Bare metal spoon taps the empty tin cup behind the east wall just as the guest rises to leave.'
      );
      return snapMeal();
    },
    closeColdPotOnSpoonTap: (potId) => {
      const pot = meal.pots[potId];
      if (pot.warm || pot.ingredient !== null) {
        throw new Error(`Pot "${potId}" must be a cold empty pot to trap the spoon-cup sound.`);
      }
      if (!meal.wallChildSpoonTapActive) {
        throw new Error('Wait until the wall-child taps his spoon into the tin cup before closing the cold lid.');
      }
      const oldId = session.getUnits()[0].id;
      session.issueMoveOrder(oldId, { coord: 'E3', x: 99, z: 55 });
      meal.pots[potId] = { ...pot, lidClosed: true, trappedSound: 'comm:sfx:chitin-spoon-empty-cup' };
      meal.grandmotherIdentityFound = true;
      meal.doorToDoorJourneyMade = true;
      meal.guestStatus = 'reunited_grandmother';
      meal.guestCoord = 'E5';
      session.performOutingStep('trap-spoon-note', oldId);
      session.stageOutingOutcome('close-pot-on-spoon-reunite');
      pushCaption(
        'comm:sfx:chitin-spoon-empty-cup',
        'grandmother_door_reunion',
        'Cold pot lid seals around the tin-cup ring; the old drone rushes back, remembers her grandson, and crosses from one front door to the other.',
        '[Family Meal Restored] Closing the cold pot on the spoon-cup tap calls her back — she remembers she is his grandmother and walks between both front doors for the first time.'
      );
      return snapMeal();
    },
    letGuestLeaveWithoutRecognition: () => {
      meal.guestStatus = 'left_cold_pot';
      meal.guestCoord = 'B5';
      meal.twoPartFeastDrawingLeft = true;
      session.stageOutingOutcome('cold-pot-left-with-drawing');
      pushCaption(
        'sfx:amb_oneshot_chime',
        'cold_pot_two_part_drawing',
        'Guest leaves the cold empty pot beside the east wall; by the final morning two matching drawing halves assemble into a vast meal on an old leg under blue light.',
        '[Alternate Outcome] She sets the cold pot by the wall; on the morning of the last mission two drawing halves inside depict a vast feast across an old leg under blue light.'
      );
      return snapMeal();
    },

    inspectChorusPublicView,
    attemptShareWithChorus: (memoryId) =>
      Object.freeze({
        memoryId,
        shared: false as const,
        foldedBackUp: true as const,
        leakedToChorus: false as const,
        reason: 'PRIVATE_MEMORY_PROTECTED' as const,
      }),
    openFoldedLastLetter: (reader) => {
      if (stage.stageId !== 'after_ending' && !profile.endingCompleted) {
        return Object.freeze({
          readable: false,
          reason: 'BEFORE_FRACTURE' as const,
          foldedBackUp: true as const,
          sharedWithChorus: false as const,
        });
      }
      if (reader !== 'swarm-oracle') {
        return Object.freeze({
          readable: false,
          reason: 'FOLDED_PRIVATE' as const,
          foldedBackUp: true as const,
          sharedWithChorus: false as const,
        });
      }
      return Object.freeze({
        readable: true,
        foldedBackUp: true as const,
        sharedWithChorus: false as const,
        drawings: Object.freeze([
          'Old Nim eating from a cup across from a very young Long Mother tapping a spoon against the bottom.',
          'Tik sitting by a window with the passengers across the gap, having drawn herself six legs too many.',
        ] as const),
        cornerInscription: 'For you' as const,
      });
    },
    auditPrivateMemoryNonLeak: (auditProfile) => {
      const targetProfile = auditProfile ?? profile;
      const chorusView = inspectChorusPublicView();
      const publicBlobs: string[] = [
        chorusView.publicLine,
        chorusView.rosterBoardTitle,
        ...chorusView.publicMemories,
        ...captions.filter((c) => c.chorusPublic).map((c) => `${c.sightDescription} ${c.captionLine}`),
        ...session.getEvents().map((ev) => `${ev.summary} ${JSON.stringify(ev.details)}`),
        ...session.getConversationLog().map((line) => `${line.verbatimText} ${line.soundDescription}`),
        ...Object.entries(targetProfile.localStoryFlags).map(([k, v]) => `${k}=${String(v)}`),
      ];
      const combined = publicBlobs.join('\n').toLowerCase();
      const leakedTokens: string[] = [];
      for (const mem of CHITIN_PRIVATE_MEMORIES) {
        for (const token of mem.forbiddenPublicTokens) {
          if (combined.includes(token.toLowerCase())) {
            leakedTokens.push(`${mem.id}:${token}`);
          }
        }
      }
      return Object.freeze({
        ok: leakedTokens.length === 0,
        elderLegInanimate: true as const,
        protectedMemoryCount: CHITIN_PRIVATE_MEMORIES.length,
        leakedTokens: Object.freeze(leakedTokens),
        publicSurfaceCountAudited: publicBlobs.length,
      });
    },

    commitActiveVisit: (targetStore, timestampIso) => session.returnAndCommitOuting(targetStore, timestampIso),
    declineAndDepart: (targetStore, timestampIso) => session.departToNextMission(targetStore, { timestampIso }),
  };
}

function mapVisitToStage(visitId: CampaignHomeVisitId | null): LittleThingsStageId | undefined {
  if (visitId === 'chitin-visit-1') return 'after_m1';
  if (visitId === 'chitin-visit-2') return 'after_m4';
  if (visitId === 'chitin-visit-3') return 'after_m7';
  return undefined;
}

export function readChitinHomeRestorationStatus(profile: CampaignCommandProfileRecord): {
  readonly nurseryLightRestored: boolean;
  readonly wallStarMapDrilled: boolean;
  readonly brineTasteDelivered: boolean;
  readonly familyMealReunited: boolean;
  readonly twoPartFeastDrawingLeft: boolean;
  readonly privateMemoriesSealed: true;
} {
  const ledger = readCommandHomeFavorLedger(profile);
  const v3Record = profile.homeVisitRecords['chitin-visit-3'];
  return Object.freeze({
    nurseryLightRestored: ledger.storyFlags['chitin.mechanical_moon_kept'] === true,
    wallStarMapDrilled: ledger.storyFlags['chitin.star_map_drilled'] === true,
    brineTasteDelivered: ledger.storyFlags['chitin.brine_sketch_found'] === true,
    familyMealReunited: ledger.storyFlags['chitin.grandmother_reunited'] === true,
    twoPartFeastDrawingLeft:
      v3Record?.state === 'completed' && ledger.storyFlags['chitin.grandmother_reunited'] === false,
    privateMemoriesSealed: true as const,
  });
}
