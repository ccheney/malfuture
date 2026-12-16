/**
 * Aurelia Directorate walkable home ("A desk with a view") and all three optional
 * home assignments ("Room service", "The very big car", "Night audit") (#354).
 *
 * Composes on `#330` (25-cell authored map + validation), `#335` (rehearsal runner),
 * `#342` (walkable home sessions, favors, archive replay, zero-leakage departure),
 * and `#343` (Broadcast 3 hearing sweeper variant linkage).
 *
 * Pure deterministic domain module: zero DOM, storage, fs, net, engine/render, ui,
 * factionLore, or i18n imports.
 */

import { CAMPAIGN_CATALOG } from '../../catalog.js';
import { resolveBroadcastScript, type ResolvedBroadcastScript } from '../../broadcasts/index.js';
import {
  getHomeFavorsForMission,
  getWalkableHomeSpec,
  openHomeSessionFromStore,
  readCommandHomeFavorLedger,
  type CampaignHomeCommitResult,
  type CampaignHomeDepartResult,
  type CampaignHomeFavorEffect,
  type CampaignHomeFavorLedger,
  type CampaignHomeSession,
  type CampaignNextMissionLaunchPlan,
} from '../../homes/index.js';
import {
  createFreshCampaignProfileStore,
  recordMissionVictory,
  type CampaignCommandProfileRecord,
  type CampaignProfileStore,
} from '../../profiles.js';
import {
  runCampaignRehearsal,
  type CampaignRehearsalDetachmentUnit,
  type CampaignRehearsalReport,
  type CampaignRehearsalStep,
} from '../../rehearsal/index.js';
import type { CampaignScenarioRuntimeDef } from '../../runtime/index.js';
import {
  SURVEY_GRID_COORDS,
  makeMissionId,
  type CampaignHomeVisitId,
  type CampaignMissionId,
  type CampaignMissionIndex,
  type SurveyGridCoord,
} from '../../types.js';
import {
  loadCampaignMap,
  validateCampaignMapLayout,
  type CampaignCellPropSpec,
  type CampaignCellSpec,
  type CampaignCellSurface,
  type CampaignGameMap,
  type CampaignMapLoadOptions,
  type CampaignMapSpec,
  type CampaignMapValidationResult,
  type CampaignMovementClass,
} from '../../../map/campaign/index.js';

export type AureliaHomeStageId = 'post_m1' | 'post_m4' | 'post_m7' | 'post_ending';

export type AureliaPierTableId = 'room_cloud' | 'room_bread_car' | 'room_wedding';

export type AureliaChairPhase =
  | 'plate_on_folded_towel'
  | 'gale_stair_footage_unlocked'
  | 'listening_at_counter'
  | 'nameplate_offered'
  | 'nameplate_donated_for_lodgers'
  | 'lobby_shifts_occupied'
  | 'post_fracture_part_of_room';

export interface AureliaCaptionEquivalent {
  readonly id: string;
  readonly audioCueId: string;
  readonly visualSignal: string;
  readonly caption: string;
}

export interface AureliaHomeStageAudioSpec {
  readonly stage: AureliaHomeStageId;
  readonly musicTrackId: string;
  readonly ambienceCueIds: readonly string[];
  readonly sfxCueIds: readonly string[];
  readonly voiceCueIds: readonly string[];
  readonly captionIds: readonly string[];
  readonly ambientShiftNote: string;
}

export interface AureliaHomeArtAndAudioManifest {
  readonly homeId: 'aurelia-home';
  readonly commandId: 'aurelia';
  readonly title: 'A desk with a view';
  readonly sourceSheet: 'docs/campaign/operations/aurelia/home.md';
  readonly footprint: { readonly widthTiles: 60; readonly heightTiles: 45 };
  readonly onHandAssetIds: readonly string[];
  readonly onHandLabels: readonly string[];
  readonly commissionIds: readonly string[];
  readonly commissionItems: readonly string[];
  readonly districtSkinIds: readonly string[];
  readonly unitSilhouetteHooks: Readonly<Record<string, string>>;
  readonly localPropHooks: Readonly<Partial<Record<SurveyGridCoord, readonly string[]>>>;
  readonly audioByStage: Readonly<Record<AureliaHomeStageId, AureliaHomeStageAudioSpec>>;
  readonly captionEquivalents: Readonly<Record<string, AureliaCaptionEquivalent>>;
}

export interface AureliaHotelChairState {
  readonly sewnFeltTag: 'GALE';
  readonly originNote: string;
  readonly signaturePracticeYears: 83;
  readonly coord: SurveyGridCoord;
  readonly phase: AureliaChairPhase;
  readonly plateOnFoldedTowel: boolean;
  readonly stairFootageMinutes: 0 | 3;
  readonly brassNameplateAttached: boolean;
  readonly arrivesAfterFracture: true;
  readonly postFractureOrder: string;
}

export interface AureliaJuneFrameState {
  readonly borrowedByJune: boolean;
  readonly rightStripUnrenderedBlack: boolean;
  readonly orrisHeadTiltState:
    | 'compensating_slightly'
    | 'compensating_habitually'
    | 'catches_himself_with_june_present'
    | 'retired_on_kite_booth';
  readonly note: string;
}

export interface AureliaHearingSweeperLinkage {
  readonly visitedPersonally: boolean;
  readonly routeTaken: 'carpeted_viaduct' | 'sideways_department_store' | 'attendant_pool_car';
  readonly limoRearWindowScratched: true;
  readonly sweeperKnowsDirectorName: boolean;
  readonly clearsPathToMicrophone: boolean;
  readonly jewelryPlateInvoiceReceived: boolean;
  readonly ashtraysUnloaded: boolean;
  readonly broadcast3VoiceCueId: 'voice:sweeper:b3-visited-by-june' | 'voice:sweeper:b3-missed-visit';
  readonly missedVisitBarkCueId: 'voice:june:optional-missed-visit-audit' | null;
  readonly hearingBeatLine: string;
  readonly broadcast3Script: ResolvedBroadcastScript;
}

export interface AureliaLodgersArrangementState {
  readonly resolved: boolean;
  readonly arrangement: 'gale_nameplate_two_gold_shapes' | 'lobby_shifts_folded_visitor_pass' | 'unarranged';
  readonly twoGoldShapesInDawnWindow: boolean;
  readonly companyCarGiftedToNursery: boolean;
  readonly separateLobbyChairShifts: boolean;
  readonly juneFoldedVisitorPassSmile: boolean;
  readonly directorsRemovingFacesInCorridor: boolean;
}

export interface AureliaHomeCarryForwardSummary {
  readonly commandId: 'aurelia';
  readonly hotelChair: AureliaHotelChairState;
  readonly roomService: {
    readonly resolved: boolean;
    readonly declined: boolean;
    readonly choiceId: string | null;
    readonly yolksIntact: boolean | null;
    readonly galeFootageMinutes: 0 | 3;
    readonly hotelBlotterDuplicateSignature: boolean;
    readonly targetMissionId: 'aurelia-02';
  };
  readonly hearingSweeper: AureliaHearingSweeperLinkage;
  readonly lodgersArrangement: AureliaLodgersArrangementState;
  readonly ledger: CampaignHomeFavorLedger;
}

export interface AureliaHomeStageSnapshot {
  readonly stage: AureliaHomeStageId;
  readonly label: string;
  readonly afterMissionId: CampaignMissionId | null;
  readonly activeVisitId: CampaignHomeVisitId | null;
  readonly isPostEnding: boolean;
  readonly nightLighting: boolean;
  readonly openForecourtRatio: number;
  readonly oxygenLightsLitUpstairs: number;
  readonly tideLineNote: string;
  readonly pianoDrainingOnSteps: boolean;
  readonly directorsUnmaskedInCorridor: boolean;
  readonly juneFrame: AureliaJuneFrameState;
  readonly hotelChair: AureliaHotelChairState;
  readonly audio: AureliaHomeStageAudioSpec;
  readonly captions: readonly AureliaCaptionEquivalent[];
  readonly epilogueNote: string | null;
  readonly replayableVisitIds: readonly CampaignHomeVisitId[];
  readonly carryForward: AureliaHomeCarryForwardSummary;
}

const AURELIA_GROUND_CLASSES: readonly CampaignMovementClass[] = [
  'infantry',
  'wheeled',
  'tracked',
  'hover',
  'amphibious',
  'air',
];

const AURELIA_CAPTIONS: Readonly<Record<string, AureliaCaptionEquivalent>> = Object.freeze({
  piano_drain: Object.freeze({
    id: 'piano_drain',
    audioCueId: 'comm:sfx:aurelia-home-draining-piano',
    visualSignal: 'Salt water drips from the tilted upright piano on the lobby steps into a shallow brass tray.',
    caption: 'SFX: badly tuned saltwater hotel piano dripping onto slack strings and draining into a metal tray.',
  }),
  harbor_horn: Object.freeze({
    id: 'harbor_horn',
    audioCueId: 'amb_oneshot_ship_horn',
    visualSignal: 'Channel buoys bob past the revolving door as distant harbor fog rolls across the salt quay.',
    caption: 'SFX: low harbor foghorn echoing across the open salt channel outside the revolving glass door.',
  }),
  orbital_chime: Object.freeze({
    id: 'orbital_chime',
    audioCueId: 'chime:2note:aurelia',
    visualSignal: 'Corner orbital telemetry level meter jumps twice in crisp gold bars then drops flat.',
    caption: '[Chime — 2 notes, Aurelia] Dry orbital telemetry feed pings twice with no outdoor air.',
  }),
  breakfast_trolley: Object.freeze({
    id: 'breakfast_trolley',
    audioCueId: 'amb_harbor',
    visualSignal: 'Trolley leg clicks down at standstill and tips a covered porcelain plate onto the table.',
    caption: 'SFX: folding trolley leg snaps down; covered porcelain breakfast tray slides gently onto linen.',
  }),
  laundry_wash: Object.freeze({
    id: 'laundry_wash',
    audioCueId: 'amb_harbor',
    visualSignal: 'Foaming laundry water turns across the pier slats; spreading yellow yolk summons a cleaner.',
    caption: 'SFX: turning wash sloshing across deck timber, followed by a damp cloth wiping salt planks.',
  }),
  revolving_plate: Object.freeze({
    id: 'revolving_plate',
    audioCueId: 'comm:sfx:aurelia-home-draining-piano',
    visualSignal:
      'Fourth breakfast plate circles inside the revolving glass door until lifted onto Gale’s green chair.',
    caption: 'SFX: revolving door glass brushing weatherstrips; warm vintage tape hiss rising at the guest desk.',
  }),
  carpet_grating: Object.freeze({
    id: 'carpet_grating',
    audioCueId: 'vehicle_move',
    visualSignal:
      'Twin tractors haul the burgundy lobby carpet roll up the boat ramp until it unrolls flat over grating.',
    caption:
      'SFX: twin airport tractor clutches easing in tandem as heavy lobby carpet slaps flat across steel grating.',
  }),
  brush_scratches: Object.freeze({
    id: 'brush_scratches',
    audioCueId: 'voice:sweeper:b3-visited-by-june',
    visualSignal:
      'Case of promotional ashtrays lifts free; rear glass lowers and stiff wire bristles score a pale fan.',
    caption: 'SFX: rear limousine glass rolling down and stiff wire sweeper bristles scraping clean across both panes.',
  }),
  jewelry_camera: Object.freeze({
    id: 'jewelry_camera',
    audioCueId: 'vehicle_move',
    visualSignal: 'Limousine exits sideways retail glass; bright camera flash pops behind the jewelry counter.',
    caption: 'SFX: tires squealing over tiled department-store floors and a crisp shutter flash from the jewelry desk.',
  }),
  hall_lamp_audit: Object.freeze({
    id: 'hall_lamp_audit',
    audioCueId: 'amb_harbor',
    visualSignal: 'Company car hood blocks the dry-alley hall lamp, casting a dark path for Night before lighting Day.',
    caption: 'SFX: quiet hall-lamp toggle and two distinct footsteps separating down the dry brick alley.',
  }),
  nameplate_or_pass: Object.freeze({
    id: 'nameplate_or_pass',
    audioCueId: 'comm:sfx:aurelia-home-draining-piano',
    visualSignal:
      'Gale’s brass nameplate unscrews cleanly, or June creases a stiff visitor pass into a smiling paper face.',
    caption: 'SFX: tiny brass plate detaching cleanly—or stiff card creasing twice into a buckled paper smile.',
  }),
  corridor_lifts: Object.freeze({
    id: 'corridor_lifts',
    audioCueId: 'solitude-tower',
    visualSignal:
      'Lifts behind the brass desk chime open; along the corridor directors lift off their gold faceplates.',
    caption: 'SFX: quiet brass lift chime and soft clicks of gold executive faceplates resting down along the hall.',
  }),
  post_fracture_calm: Object.freeze({
    id: 'post_fracture_calm',
    audioCueId: 'low-orbit-calm',
    visualSignal:
      'Painted horizon line crosses June’s claims-office glass; Gale’s chair sits dry facing the open channel.',
    caption: 'Score: calm orbital strings beneath distant radio voices and a public Kite booth phone ringing.',
  }),
});

export const AURELIA_HOME_ART_AND_AUDIO: AureliaHomeArtAndAudioManifest = Object.freeze({
  homeId: 'aurelia-home',
  commandId: 'aurelia',
  title: 'A desk with a view',
  sourceSheet: 'docs/campaign/operations/aurelia/home.md',
  footprint: Object.freeze({ widthTiles: 60 as const, heightTiles: 45 as const }),
  onHandAssetIds: Object.freeze(['tramHotel', 'estateSunDeck', 'flyingFishPier', 'RAMP', 'groundCar']),
  onHandLabels: Object.freeze(['Lobby and hotel scenery', 'pier', 'service ramp', 'civilian cars']),
  commissionIds: Object.freeze(['comm-aurelia-executive-and-commons-props', 'comm-faction-audio-foley-pack']),
  commissionItems: Object.freeze([
    'Carpet roll',
    'hotel trolley',
    'two nervous profiles on a single lampshade',
    'wheeled felt chair',
    'sound of a badly tuned piano draining into a tray',
  ]),
  districtSkinIds: Object.freeze(['worksSkyHarbor', 'worksWingHangar', 'worksJumpPad']),
  unitSilhouetteHooks: Object.freeze({
    outrider: 'aurelia/scout',
    limousine: 'aurelia/scout',
    skimmer: 'aurelia/skimmer',
    trolley: 'aurelia/droid',
    tractor: 'aurelia/engineer',
  }),
  localPropHooks: Object.freeze({
    A3: Object.freeze(['harborQuayWall']),
    A5: Object.freeze(['floatingChannelBuoy']),
    B5: Object.freeze(['crosswalkSignalArch']),
    C3: Object.freeze(['hologramProjectorPad']),
    D4: Object.freeze(['neonLanternArch']),
    D5: Object.freeze(['highwayGantrySpan']),
    E3: Object.freeze(['supplyHelipad']),
    E5: Object.freeze(['highwayLightPylon']),
  }),
  audioByStage: Object.freeze({
    post_m1: Object.freeze({
      stage: 'post_m1',
      musicTrackId: 'solitude-tower',
      ambienceCueIds: Object.freeze(['amb_harbor', 'amb_oneshot_ship_horn']),
      sfxCueIds: Object.freeze(['comm:sfx:aurelia-home-draining-piano', 'chime:2note:aurelia']),
      voiceCueIds: Object.freeze(['voice:director:au08-pre-change-gale']),
      captionIds: Object.freeze([
        'piano_drain',
        'harbor_horn',
        'orbital_chime',
        'breakfast_trolley',
        'laundry_wash',
        'revolving_plate',
      ]),
      ambientShiftNote:
        'Damp morning salt breeze off the channel; hotel piano drains into its metal tray while four breakfasts steam.',
    }),
    post_m4: Object.freeze({
      stage: 'post_m4',
      musicTrackId: 'solitude-tower',
      ambienceCueIds: Object.freeze(['amb_harbor', 'amb_oneshot_ship_horn']),
      sfxCueIds: Object.freeze(['vehicle_move', 'comm:sfx:aurelia-home-draining-piano', 'chime:2note:aurelia']),
      voiceCueIds: Object.freeze([
        'voice:sweeper:b2-night-service',
        'voice:june:b2-stop-number',
        'voice:sweeper:b3-visited-by-june',
        'voice:sweeper:b3-missed-visit',
        'voice:june:optional-missed-visit-audit',
      ]),
      captionIds: Object.freeze([
        'piano_drain',
        'carpet_grating',
        'brush_scratches',
        'jewelry_camera',
        'orbital_chime',
      ]),
      ambientShiftNote:
        'Twin tractors idle under the awning beside rolled lobby carpet; Night Service viaduct static sits on the desk.',
    }),
    post_m7: Object.freeze({
      stage: 'post_m7',
      musicTrackId: 'solitude-tower',
      ambienceCueIds: Object.freeze(['amb_harbor']),
      sfxCueIds: Object.freeze(['comm:sfx:aurelia-home-draining-piano', 'chime:2note:aurelia']),
      voiceCueIds: Object.freeze(['voice:june:au08-borrow-face', 'voice:orris:au08-act-of-nature']),
      captionIds: Object.freeze(['piano_drain', 'hall_lamp_audit', 'nameplate_or_pass', 'corridor_lifts']),
      ambientShiftNote:
        'Night tide crowds against the picture windows; only three oxygen lamps burn upstairs while lift corridors echo.',
    }),
    post_ending: Object.freeze({
      stage: 'post_ending',
      musicTrackId: 'low-orbit-calm',
      ambienceCueIds: Object.freeze(['amb_harbor']),
      sfxCueIds: Object.freeze(['comm:sfx:aurelia-home-draining-piano']),
      voiceCueIds: Object.freeze(['voice:director:au08-post-change-native', 'voice:orris:au08-act-of-nature']),
      captionIds: Object.freeze(['post_fracture_calm', 'corridor_lifts', 'piano_drain']),
      ambientShiftNote:
        'Unmasked quiet after the Fracture; low orbital calm plays while ocean light crosses June’s painted horizon line.',
    }),
  }),
  captionEquivalents: AURELIA_CAPTIONS,
});

// ============================================================================
// Authored 25-Cell 60x45 Map ("A desk with a view") — Composed on #330
// ============================================================================

type AureliaCellRow = readonly [
  coord: SurveyGridCoord,
  name: string,
  surface: CampaignCellSurface,
  elevation: number,
  tags: readonly string[],
  landmarkKind?: CampaignCellSpec['landmarkKind'],
  props?: readonly CampaignCellPropSpec[],
];

const AURELIA_HOME_CELL_ROWS: readonly AureliaCellRow[] = [
  ['A1', 'Pier Table One (Cloud Guest)', 'courtyard', 0.28, ['pier', 'room_service', 'table_cloud']],
  ['B1', 'Dry Alley Doors 1–2', 'street', 0.28, ['dry_alley', 'night_audit', 'day_room']],
  ['C1', 'Briefing Lifts Behind Desk', 'courtyard', 0.28, ['departure_bay', 'lifts', 'apron'], 'junction'],
  ['D1', 'Dry Alley Doors 3–4', 'street', 0.28, ['dry_alley', 'night_audit', 'night_room']],
  ['E1', 'North Drop Apron', 'street', 0.28, ['drop_lane', 'apron']],

  ['A2', 'Pier Table Two (Bread Basket)', 'courtyard', 0.28, ['pier', 'room_service', 'table_bread']],
  ['B2', 'Turning Laundry Wash Deck', 'courtyard', 0.28, ['pier', 'laundry_wash', 'egg_hazard']],
  ['C2', 'North Pier Promenade', 'street', 0.28, ['pier', 'night_audit_start']],
  ['D2', 'Pier Table Three (Wedding Party)', 'courtyard', 0.28, ['pier', 'room_service', 'table_wedding']],
  ['E2', 'East Drop Lane North (Skimmer Pad)', 'street', 0.28, ['drop_lane', 'neighbor_vehicle']],

  [
    'A3',
    'West Orbital Picture Windows',
    'courtyard',
    0.28,
    ['public_line', 'orbital_windows'],
    'scene',
    [{ type: 'harborQuayWall', u: 0.1, v: 0.5, yaw: 0 }],
  ],
  ['B3', 'Incoming Board & Inspection Frame', 'courtyard', 0.28, ['roster_board', 'june_frame']],
  [
    'C3',
    'Fixed Brass Reception Desk',
    'courtyard',
    0.28,
    ['spawn', 'job_accept_spot', 'guest_register', 'apron'],
    'base',
    [{ type: 'hologramProjectorPad', u: 0.5, v: 0.5, yaw: 0 }],
  ],
  ['D3', 'Gale Green Chair Counter End', 'courtyard', 0.28, ['gale_chair', 'counter_end']],
  [
    'E3',
    'East Salt Quay Drop Lane',
    'street',
    0.28,
    ['tomorrows_work', 'drop_lane', 'apron'],
    'junction',
    [{ type: 'supplyHelipad', u: 0.5, v: 0.5, yaw: 0 }],
  ],

  ['A4', 'Draining Piano Steps', 'courtyard', 0.28, ['piano_steps', 'tide_steps']],
  ['B4', 'Tide-Lined Lobby Carpet', 'courtyard', 0.28, ['tide_carpet', 'forecourt']],
  ['C4', 'Folding Shopfront Arch', 'street', 0.28, ['south_lane', 'shopfront']],
  [
    'D4',
    'Hotel Awning & Carpet Roll Bay',
    'courtyard',
    0.28,
    ['carpet_roll', 'tractor_bay'],
    'scene',
    [{ type: 'neonLanternArch', u: 0.5, v: 0.2, yaw: 0 }],
  ],
  ['E4', 'Sideways Glass Department Store', 'street', 0.28, ['dept_store_detour', 'jewelry_counter']],

  [
    'A5',
    'Open Salt Channel',
    'deep_water',
    -0.84,
    ['open_channel', 'water'],
    'scene',
    [{ type: 'floatingChannelBuoy', u: 0.45, v: 0.5, yaw: 0 }],
  ],
  [
    'B5',
    'Salt Quay Revolving Door',
    'courtyard',
    0.28,
    ['revolving_door', 'fourth_breakfast'],
    'scene',
    [{ type: 'crosswalkSignalArch', u: 0.5, v: 0.5, yaw: 0 }],
  ],
  ['C5', 'South Boat Ramp Curve', 'street', 0.28, ['boat_ramp', 'apron']],
  [
    'D5',
    'Viaduct Return Grating',
    'street',
    0.55,
    ['viaduct_grating', 'carpet_crossing'],
    'scene',
    [{ type: 'highwayGantrySpan', u: 0.5, v: 0.5, yaw: Math.PI * 0.5 }],
  ],
  [
    'E5',
    'Viaduct Lamp Stump',
    'courtyard',
    0.8,
    ['viaduct_lamp', 'sweeper_pickup', 'apron'],
    'scene',
    [{ type: 'highwayLightPylon', u: 0.88, v: 0.14, yaw: 0 }],
  ],
];

function createAureliaCellRecord(): Readonly<Record<SurveyGridCoord, CampaignCellSpec>> {
  const cells: Record<string, CampaignCellSpec> = {};
  for (const [coord, name, surface, elevation, tags, landmarkKind, props] of AURELIA_HOME_CELL_ROWS) {
    cells[coord] = Object.freeze({
      coord,
      name,
      surface,
      elevation,
      buildable: false,
      noBuildReason: 'walkable_home_forecourt',
      tags: Object.freeze([...tags]),
      ...(landmarkKind ? { landmarkKind } : {}),
      ...(props ? { props: Object.freeze([...props]) } : {}),
    });
  }
  return Object.freeze(cells) as Readonly<Record<SurveyGridCoord, CampaignCellSpec>>;
}

function makeAureliaRoad(
  id: string,
  name: string,
  cells: readonly SurveyGridCoord[],
  widthTiles: number,
  convoyApronCells?: readonly SurveyGridCoord[]
) {
  return Object.freeze({
    id,
    name,
    cls: convoyApronCells ? ('arterial' as const) : ('track' as const),
    cells: Object.freeze([...cells]),
    widthTiles,
    ...(convoyApronCells
      ? { vehicleLane: true, convoyApronCells: Object.freeze([...convoyApronCells]), minConvoyApronTiles: 4 }
      : {}),
  });
}

export const AURELIA_HOME_MAP_SPEC: CampaignMapSpec = Object.freeze({
  id: 'campaign_aurelia_home_desk_with_a_view',
  title: 'A desk with a view',
  districtTitle: 'Prefabricated hotel lobby on a salt quay',
  location: 'Salt Quay Branch Office',
  seed: 35401,
  theme: 'solarpunk',
  footprint: Object.freeze({ widthTiles: 60, heightTiles: 45 }),
  outerWorld: Object.freeze({
    defaultStyle: 'water',
    west: 'water',
    south: 'water',
    north: 'receding_city',
    east: 'receding_city',
    waterElevation: -0.84,
    cityElevation: 0.28,
    offstageDestinations: Object.freeze([
      Object.freeze({
        id: 'au_east_drop_lane',
        name: 'East Harbor Drop Lane',
        edge: 'east',
        anchorCoord: 'E3',
        widthTiles: 4,
      }),
      Object.freeze({
        id: 'au_north_pier_channel',
        name: 'North Quay Pier',
        edge: 'north',
        anchorCoord: 'C1',
        widthTiles: 3,
      }),
      Object.freeze({
        id: 'au_west_open_channel',
        name: 'West Open Salt Channel',
        edge: 'west',
        anchorCoord: 'A3',
        surface: 'water',
        widthTiles: 5,
      }),
    ]),
  }),
  cells: createAureliaCellRecord(),
  closedBoundaries: Object.freeze([
    Object.freeze({ from: 'A5', to: 'A4', kind: 'deep_water', thicknessTiles: 1 }),
    Object.freeze({ from: 'A5', to: 'B5', kind: 'deep_water', thicknessTiles: 1 }),
  ]),
  roads: Object.freeze([
    makeAureliaRoad('au-forecourt-spine', 'Brass Desk Forecourt Spine', ['C5', 'C4', 'C3', 'C2', 'C1'], 4, [
      'C5',
      'C1',
    ]),
    makeAureliaRoad('au-east-drop-road', 'East Quay Drop Lane', ['E5', 'E4', 'E3', 'E2', 'E1'], 4, ['E5', 'E1']),
    makeAureliaRoad('au-boat-ramp-viaduct', 'Boat Ramp to Viaduct Stump', ['C5', 'D5', 'E5'], 4, ['C5', 'E5']),
    makeAureliaRoad('au-dry-alley-north', 'North Dry Alley', ['A1', 'B1', 'C1', 'D1', 'E1'], 3, ['A1', 'E1']),
    makeAureliaRoad('au-north-pier-deck', 'North Pier Breakfast Deck', ['A2', 'B2', 'C2', 'D2'], 3),
    makeAureliaRoad('au-lobby-counter-cross', 'Lobby Window-to-Quay Crossway', ['A3', 'B3', 'C3', 'D3', 'E3'], 3),
    makeAureliaRoad('au-revolving-door-curve', 'Revolving Door Apron', ['B5', 'C5'], 3),
  ]),
  crossings: Object.freeze([
    Object.freeze({
      id: 'au-pier-tables-walk',
      name: 'North Pier Table Walk',
      kind: 'path',
      from: 'A2',
      to: 'A1',
      widthTiles: 3,
      publicWalkway: true,
      allowedClasses: AURELIA_GROUND_CLASSES,
    }),
    Object.freeze({
      id: 'au-piano-steps-ramp',
      name: 'Draining Piano Steps Ramp',
      kind: 'ramp',
      from: 'A4',
      to: 'B4',
      widthTiles: 3,
      publicWalkway: true,
      allowedClasses: AURELIA_GROUND_CLASSES,
    }),
    Object.freeze({
      id: 'au-sideways-store-slope',
      name: 'Sideways Department Store Slope',
      kind: 'ramp',
      from: 'D4',
      to: 'E4',
      widthTiles: 4,
      publicWalkway: true,
      allowedClasses: AURELIA_GROUND_CLASSES,
    }),
  ]),
  starterIncome: Object.freeze([]),
  factionSpawns: Object.freeze([
    Object.freeze({
      id: 'aurelia-home-desk',
      team: 0,
      faction: 'aurelia',
      role: 'player',
      coord: 'C3',
      facingYaw: Math.PI,
      movementClasses: AURELIA_GROUND_CLASSES,
    }),
  ]),
  accessTargets: Object.freeze([
    Object.freeze({
      id: 'au-target-lifts',
      name: 'Briefing Lifts',
      kind: 'exit',
      coord: 'C1',
      mandatory: true,
      requiredMovementClasses: AURELIA_GROUND_CLASSES,
    }),
    Object.freeze({
      id: 'au-target-gale-chair',
      name: 'Gale Green Felt Chair',
      kind: 'objective',
      coord: 'D3',
      mandatory: true,
      requiredMovementClasses: AURELIA_GROUND_CLASSES,
    }),
    Object.freeze({
      id: 'au-target-table-cloud',
      name: 'Pier Table One',
      kind: 'objective',
      coord: 'A1',
      mandatory: true,
      requiredMovementClasses: AURELIA_GROUND_CLASSES,
    }),
    Object.freeze({
      id: 'au-target-table-bread',
      name: 'Pier Table Two',
      kind: 'objective',
      coord: 'A2',
      mandatory: true,
      requiredMovementClasses: AURELIA_GROUND_CLASSES,
    }),
    Object.freeze({
      id: 'au-target-table-wedding',
      name: 'Pier Table Three',
      kind: 'objective',
      coord: 'D2',
      mandatory: true,
      requiredMovementClasses: AURELIA_GROUND_CLASSES,
    }),
    Object.freeze({
      id: 'au-target-revolving-door',
      name: 'Revolving Glass Door',
      kind: 'objective',
      coord: 'B5',
      mandatory: true,
      requiredMovementClasses: AURELIA_GROUND_CLASSES,
    }),
    Object.freeze({
      id: 'au-target-carpet-awning',
      name: 'Hotel Awning Carpet Roll',
      kind: 'objective',
      coord: 'D4',
      mandatory: true,
      requiredMovementClasses: AURELIA_GROUND_CLASSES,
    }),
    Object.freeze({
      id: 'au-target-viaduct-grating',
      name: 'Viaduct Return Grating',
      kind: 'objective',
      coord: 'D5',
      mandatory: true,
      requiredMovementClasses: AURELIA_GROUND_CLASSES,
    }),
    Object.freeze({
      id: 'au-target-viaduct-lamp',
      name: 'Viaduct Lamp Stump',
      kind: 'objective',
      coord: 'E5',
      mandatory: true,
      requiredMovementClasses: AURELIA_GROUND_CLASSES,
    }),
    Object.freeze({
      id: 'au-target-dept-store',
      name: 'Sideways Department Store',
      kind: 'side_job',
      coord: 'E4',
      mandatory: false,
      requiredMovementClasses: AURELIA_GROUND_CLASSES,
    }),
    Object.freeze({
      id: 'au-target-dry-alley-west',
      name: 'Dry Alley Doors 1–2',
      kind: 'objective',
      coord: 'B1',
      mandatory: true,
      requiredMovementClasses: AURELIA_GROUND_CLASSES,
    }),
    Object.freeze({
      id: 'au-target-dry-alley-east',
      name: 'Dry Alley Doors 3–4',
      kind: 'objective',
      coord: 'D1',
      mandatory: true,
      requiredMovementClasses: AURELIA_GROUND_CLASSES,
    }),
  ]),
  minWalkwayWidthTiles: 2,
});

export function buildAureliaHomeMapForStage(stage: AureliaHomeStageId): CampaignMapSpec {
  const suffixMap: Readonly<Record<AureliaHomeStageId, string>> = {
    post_m1: 'Room service morning',
    post_m4: 'Viaduct rescue afternoon',
    post_m7: 'Night audit — three oxygen lamps left',
    post_ending: 'After the Fracture — unmasked corridor',
  };
  return Object.freeze({
    ...AURELIA_HOME_MAP_SPEC,
    id: `${AURELIA_HOME_MAP_SPEC.id}_${stage}`,
    districtTitle: `${AURELIA_HOME_MAP_SPEC.districtTitle} · ${suffixMap[stage]}`,
    forceNight: stage === 'post_m7',
    neonRain: stage === 'post_m7',
  });
}

export function loadAureliaHomeMap(
  stage: AureliaHomeStageId = 'post_m1',
  options: CampaignMapLoadOptions = {}
): { readonly map: CampaignGameMap; readonly validation: CampaignMapValidationResult } {
  const map = loadCampaignMap(buildAureliaHomeMapForStage(stage), { strict: true, ...options });
  return Object.freeze({ map, validation: validateCampaignMapLayout(map) });
}

// ============================================================================
// Hotel Chair, Sweeper Hearing Linkage, Lodgers & Changing Stage State
// ============================================================================

/** Both the carpeted viaduct and department-store detour bring June to the sweeper. */
export function didJuneDriveLimousine(profile: CampaignCommandProfileRecord): boolean {
  if (profile.commandId !== 'aurelia') return false;
  const visit = profile.homeVisitRecords?.['aurelia-visit-2'];
  const state = profile.homeVisitStates?.['aurelia-visit-2'];
  if (visit?.state === 'declined' || state === 'declined') return false;
  if (visit?.state === 'completed' || state === 'completed') return true;

  // Older profiles can have only a choice, a story flag or a visit status.
  const legacy = profile as CampaignCommandProfileRecord & {
    readonly storyFlags?: Readonly<Record<string, unknown>>;
    readonly homeVisits?: Readonly<Record<string, { readonly status?: string } | undefined>>;
  };
  const flags = profile.localStoryFlags ?? legacy.storyFlags ?? {};
  const choice = visit?.choiceId ?? flags['home.visit.aurelia-visit-2.choice'];
  return Boolean(
    choice === 'june-drives-personally' ||
    choice === 'department-store-detour' ||
    flags['home.visit.aurelia-visit-2.june-drives-personally'] ||
    flags['visit_au_2:limo_rescue'] ||
    legacy.storyFlags?.['visit_au_2:limo_rescue'] ||
    (flags['aurelia.limo_driver'] && flags['aurelia.limo_driver'] !== 'attendant-sends-car') ||
    flags['aurelia.sweeper_knows_name'] ||
    legacy.homeVisits?.['aurelia-visit-2']?.status === 'completed'
  );
}

export function resolveAureliaHearingSweeperOutcome(
  profile: CampaignCommandProfileRecord
): AureliaHearingSweeperLinkage {
  const v2Rec = profile.homeVisitRecords['aurelia-visit-2'];
  const flags = profile.localStoryFlags;
  const visitedPersonally = didJuneDriveLimousine(profile);
  const jewelryPlateInvoiceReceived =
    v2Rec.choiceId === 'department-store-detour' || flags['aurelia.jewelry_bill_received'] === true;
  const routeTaken: AureliaHearingSweeperLinkage['routeTaken'] = !visitedPersonally
    ? 'attendant_pool_car'
    : jewelryPlateInvoiceReceived
      ? 'sideways_department_store'
      : 'carpeted_viaduct';
  const broadcast3Script = resolveBroadcastScript('broadcast-3-public-hearing', 'aurelia', {
    aureliaSpireStage: 3,
    aureliaVisit2LimoDriven: visitedPersonally,
  });
  const sweeperBeat = broadcast3Script.beats.find((b) => b.id === 'b3-06-very-big-car');
  const hearingBeatLine =
    sweeperBeat?.turns
      .filter((t) => t.speakerId === 'sweeper')
      .map((t) => t.line)
      .join(' ') ?? 'Somebody sent a very big car.';

  return Object.freeze({
    visitedPersonally,
    routeTaken,
    limoRearWindowScratched: true,
    sweeperKnowsDirectorName: visitedPersonally,
    clearsPathToMicrophone: visitedPersonally,
    jewelryPlateInvoiceReceived,
    ashtraysUnloaded: visitedPersonally,
    broadcast3VoiceCueId: visitedPersonally ? 'voice:sweeper:b3-visited-by-june' : 'voice:sweeper:b3-missed-visit',
    missedVisitBarkCueId: visitedPersonally ? null : 'voice:june:optional-missed-visit-audit',
    hearingBeatLine,
    broadcast3Script,
  });
}

export function resolveAureliaHotelChairState(
  profile: CampaignCommandProfileRecord,
  stage: AureliaHomeStageId
): AureliaHotelChairState {
  const v1Rec = profile.homeVisitRecords['aurelia-visit-1'];
  const v3Rec = profile.homeVisitRecords['aurelia-visit-3'];
  const flags = profile.localStoryFlags;
  const footageUnlocked =
    v1Rec.choiceId === 'intact-yolks-gale-footage' || flags['aurelia.gale_footage_viewed'] === true;
  const nameplateDonated =
    v3Rec.choiceId === 'accept-gale-nameplate' || flags['aurelia.gale_nameplate_accepted'] === true;
  const declinedNameplate =
    v3Rec.choiceId === 'decline-nameplate-paper-face' || flags['aurelia.gale_nameplate_accepted'] === false;

  let phase: AureliaChairPhase = 'plate_on_folded_towel';
  if (stage === 'post_ending') {
    phase = 'post_fracture_part_of_room';
  } else if (stage === 'post_m7') {
    phase = nameplateDonated
      ? 'nameplate_donated_for_lodgers'
      : declinedNameplate
        ? 'lobby_shifts_occupied'
        : 'nameplate_offered';
  } else if (stage === 'post_m4') {
    phase = 'listening_at_counter';
  } else if (footageUnlocked) {
    phase = 'gale_stair_footage_unlocked';
  }

  return Object.freeze({
    sewnFeltTag: 'GALE',
    originNote:
      'Original registered movable asset that remained in the honeymoon suite when Aurelia sold the hotel building.',
    signaturePracticeYears: 83,
    coord: stage === 'post_ending' ? 'A3' : 'D3',
    phase,
    plateOnFoldedTowel: v1Rec.state === 'completed' || stage === 'post_m1',
    stairFootageMinutes: footageUnlocked ? 3 : 0,
    brassNameplateAttached: !nameplateDonated,
    arrivesAfterFracture: true,
    postFractureOrder: 'Handwritten company order classifying Gale’s wheeled green felt chair as part of the room.',
  });
}

export function resolveAureliaHomeCarryForward(
  profile: CampaignCommandProfileRecord,
  stageOverride?: AureliaHomeStageId
): AureliaHomeCarryForwardSummary {
  const stage = stageOverride ?? inferAureliaStage(profile);
  const v1Rec = profile.homeVisitRecords['aurelia-visit-1'];
  const v3Rec = profile.homeVisitRecords['aurelia-visit-3'];
  const flags = profile.localStoryFlags;
  const ledger = readCommandHomeFavorLedger(profile);

  const yolksIntact =
    v1Rec.choiceId === 'intact-yolks-gale-footage'
      ? true
      : v1Rec.choiceId === 'spilled-yolk-hotel-blotter'
        ? false
        : typeof flags['aurelia.yolks_intact'] === 'boolean'
          ? (flags['aurelia.yolks_intact'] as boolean)
          : null;

  const nameplateAccepted =
    v3Rec.choiceId === 'accept-gale-nameplate' || flags['aurelia.gale_nameplate_accepted'] === true;
  const nameplateDeclined =
    v3Rec.choiceId === 'decline-nameplate-paper-face' || flags['aurelia.gale_nameplate_accepted'] === false;

  const lodgersArrangement: AureliaLodgersArrangementState = Object.freeze({
    resolved: v3Rec.state === 'completed',
    arrangement: nameplateAccepted
      ? 'gale_nameplate_two_gold_shapes'
      : nameplateDeclined
        ? 'lobby_shifts_folded_visitor_pass'
        : 'unarranged',
    twoGoldShapesInDawnWindow: nameplateAccepted,
    companyCarGiftedToNursery: nameplateAccepted,
    separateLobbyChairShifts: nameplateDeclined,
    juneFoldedVisitorPassSmile: nameplateDeclined,
    directorsRemovingFacesInCorridor: stage === 'post_m7' || stage === 'post_ending',
  });

  return Object.freeze({
    commandId: 'aurelia',
    hotelChair: resolveAureliaHotelChairState(profile, stage),
    roomService: Object.freeze({
      resolved: v1Rec.state === 'completed',
      declined: v1Rec.state === 'declined',
      choiceId: v1Rec.choiceId,
      yolksIntact,
      galeFootageMinutes: yolksIntact === true ? 3 : 0,
      hotelBlotterDuplicateSignature: yolksIntact === false || flags['aurelia.hotel_blotter_held'] === true,
      targetMissionId: 'aurelia-02',
    }),
    hearingSweeper: resolveAureliaHearingSweeperOutcome(profile),
    lodgersArrangement,
    ledger,
  });
}

function inferAureliaStage(profile: CampaignCommandProfileRecord): AureliaHomeStageId {
  if (profile.endingCompleted) return 'post_ending';
  if (profile.completedMissionIds.includes('aurelia-07')) return 'post_m7';
  if (profile.completedMissionIds.includes('aurelia-04')) return 'post_m4';
  return 'post_m1';
}

export function resolveAureliaHomeStage(
  profile: CampaignCommandProfileRecord,
  options?: { readonly stage?: AureliaHomeStageId }
): AureliaHomeStageSnapshot {
  const stage = options?.stage ?? inferAureliaStage(profile);
  const carryForward = resolveAureliaHomeCarryForward(profile, stage);
  const audio = AURELIA_HOME_ART_AND_AUDIO.audioByStage[stage];
  const captions = Object.freeze(audio.captionIds.map((id) => AURELIA_CAPTIONS[id]));
  const replayableVisitIds = (['aurelia-visit-1', 'aurelia-visit-2', 'aurelia-visit-3'] as const).filter((vid) => {
    const rec = profile.homeVisitRecords[vid];
    return rec.state === 'completed' || rec.state === 'declined';
  });

  const stageMeta: Readonly<
    Record<
      AureliaHomeStageId,
      {
        readonly label: string;
        readonly afterMissionId: CampaignMissionId | null;
        readonly activeVisitId: CampaignHomeVisitId | null;
        readonly openForecourtRatio: number;
        readonly oxygenLights: number;
        readonly tideLineNote: string;
        readonly pianoDraining: boolean;
        readonly juneFrame: AureliaJuneFrameState;
      }
    >
  > = {
    post_m1: {
      label: 'After Welcome home · Room service',
      afterMissionId: 'aurelia-01',
      activeVisitId: 'aurelia-visit-1',
      openForecourtRatio: 0.45,
      oxygenLights: 12,
      tideLineNote: 'Salt carpet tide line is fresh beside the revolving door; four breakfasts steam on the trolley.',
      pianoDraining: true,
      juneFrame: Object.freeze({
        borrowedByJune: true,
        rightStripUnrenderedBlack: true,
        orrisHeadTiltState: 'compensating_slightly',
        note: 'June borrows the portable inspection frame; the right side of the incoming board goes unrendered black and Orris turns his head slightly.',
      }),
    },
    post_m4: {
      label: 'After High water mark · The very big car',
      afterMissionId: 'aurelia-04',
      activeVisitId: 'aurelia-visit-2',
      openForecourtRatio: 0.75,
      oxygenLights: 8,
      tideLineNote:
        'Forecourt opens south toward the folding shopfront and boat ramp; twin tractors wait under the awning.',
      pianoDraining: true,
      juneFrame: Object.freeze({
        borrowedByJune: true,
        rightStripUnrenderedBlack: true,
        orrisHeadTiltState: 'compensating_habitually',
        note: 'Orris keeps tilting his head past the missing board strip while June logs the viaduct stop number.',
      }),
    },
    post_m7: {
      label: 'After The draw · Night audit',
      afterMissionId: 'aurelia-07',
      activeVisitId: 'aurelia-visit-3',
      openForecourtRatio: 1.0,
      oxygenLights: 3,
      tideLineNote:
        'Night tide crowds outside the west windows like a silent throng; only three oxygen lights remain lit upstairs.',
      pianoDraining: true,
      juneFrame: Object.freeze({
        borrowedByJune: true,
        rightStripUnrenderedBlack: true,
        orrisHeadTiltState: 'catches_himself_with_june_present',
        note: 'Toward the end Orris catches himself tilting his head to compensate even when June is standing in the room.',
      }),
    },
    post_ending: {
      label: 'After the Fracture · A room with a view',
      afterMissionId: 'aurelia-09',
      activeVisitId: null,
      openForecourtRatio: 1.0,
      oxygenLights: 0,
      tideLineNote:
        'Gale’s green chair sits dry above the tide line facing the open channel while directors set their faces down.',
      pianoDraining: false,
      juneFrame: Object.freeze({
        borrowedByJune: false,
        rightStripUnrenderedBlack: false,
        orrisHeadTiltState: 'retired_on_kite_booth',
        note: 'June has the old claims office with a painted horizon line; Orris calls from a public booth on Kite to claim one lost planet.',
      }),
    },
  };

  const meta = stageMeta[stage];
  let epilogueNote: string | null = null;
  if (stage === 'post_ending') {
    const liftOption = profile.lastFreightCard?.optionId;
    const liftDetail =
      liftOption === 'aurelia-lift-pots'
        ? 'Gardeners brought the labeled seedlings; June spends mornings interviewing station children over radio for the new bodies.'
        : liftOption === 'aurelia-lift-children'
          ? 'Station children crowd June’s receiver to hear the gardeners across the gap describe how tall their seedling bodies are getting.'
          : 'June keeps the old claims office overlooking a passing ocean while Orris spends the afternoon on the Kite phone.';
    const lodgerNote = carryForward.lodgersArrangement.twoGoldShapesInDawnWindow
      ? 'Two small gold shapes sit in the dawn window and the station nursery keeps the company car.'
      : carryForward.lodgersArrangement.separateLobbyChairShifts
        ? 'Day and Night take calm shifts in the lobby seat beside June’s slightly smiling folded visitor pass.'
        : 'The lobby chair sits quiet above the salt line under a handwritten company order classifying it as part of the room.';
    epilogueNote = `${liftDetail} ${lodgerNote}`;
  }

  return Object.freeze({
    stage,
    label: meta.label,
    afterMissionId: meta.afterMissionId,
    activeVisitId: meta.activeVisitId,
    isPostEnding: stage === 'post_ending',
    nightLighting: stage === 'post_m7',
    openForecourtRatio: meta.openForecourtRatio,
    oxygenLightsLitUpstairs: meta.oxygenLights,
    tideLineNote: meta.tideLineNote,
    pianoDrainingOnSteps: meta.pianoDraining,
    directorsUnmaskedInCorridor: stage === 'post_m7' || stage === 'post_ending',
    juneFrame: meta.juneFrame,
    hotelChair: carryForward.hotelChair,
    audio,
    captions,
    epilogueNote,
    replayableVisitIds: Object.freeze(replayableVisitIds),
    carryForward,
  });
}

// ============================================================================
// Playable Rehearsal Runners for All Three Aurelia Optional Assignments
// ============================================================================

function commitAureliaOuting(
  session: CampaignHomeSession,
  baseStore: CampaignProfileStore,
  acceptUnitId: number,
  outingSteps: readonly (readonly [stepId: string, unitId: number])[],
  choiceId: string,
  timestampIso: string
): {
  readonly commitResult: CampaignHomeCommitResult;
  readonly departResult: CampaignHomeDepartResult | null;
  readonly finalStore: CampaignProfileStore;
  readonly finalProfile: CampaignCommandProfileRecord;
} {
  session.moveUnitToZone(acceptUnitId, 'job_accept_spot');
  session.acceptOuting(acceptUnitId);
  for (const [stepId, unitId] of outingSteps) {
    session.performOutingStep(stepId, unitId);
  }
  session.stageOutingOutcome(choiceId);
  const commitResult = session.returnAndCommitOuting(baseStore, timestampIso);
  const departResult =
    session.mode === 'live' ? session.departToNextMission(commitResult.store, { timestampIso }) : null;
  const finalStore = departResult ? departResult.store : commitResult.store;
  return { commitResult, departResult, finalStore, finalProfile: finalStore.commands.aurelia };
}

function seedAureliaStoreToMission(targetIdx: CampaignMissionIndex): CampaignProfileStore {
  let store = createFreshCampaignProfileStore('2026-11-01T08:00:00.000Z');
  for (let i = 1; i <= targetIdx; i++) {
    const idx = i as CampaignMissionIndex;
    store = recordMissionVictory(store, {
      missionId: makeMissionId('aurelia', idx),
      difficulty: 'standard',
      durationSec: 360 + idx * 30,
      timestampIso: `2026-11-01T09:0${idx}:00.000Z`,
    }).store;
  }
  return store;
}

const PIER_TABLE_COORDS: Readonly<Record<AureliaPierTableId, SurveyGridCoord>> = Object.freeze({
  room_cloud: 'A1',
  room_bread_car: 'A2',
  room_wedding: 'D2',
});

const DEFAULT_PIER_ORDER: readonly AureliaPierTableId[] = Object.freeze([
  'room_cloud',
  'room_bread_car',
  'room_wedding',
]);

export interface RehearseAureliaRoomServiceOptions {
  readonly store?: CampaignProfileStore;
  readonly tableOrder?: readonly AureliaPierTableId[];
  readonly crossLaundryWash?: boolean;
  readonly revolvingDoorStrategy?: 'chase_around_building' | 'wait_for_turn';
  readonly decline?: boolean;
  readonly archiveReplay?: boolean;
  readonly timestampIso?: string;
}

export interface AureliaRoomServiceResult {
  readonly visitId: 'aurelia-visit-1';
  readonly store: CampaignProfileStore;
  readonly session: CampaignHomeSession;
  readonly rehearsalReport: CampaignRehearsalReport;
  readonly commitResult: CampaignHomeCommitResult | null;
  readonly departResult: CampaignHomeDepartResult | null;
  readonly nextMissionPlan: CampaignNextMissionLaunchPlan | null;
  readonly tableDeliveryOrder: readonly AureliaPierTableId[];
  readonly revolvingDoorStrategy: 'chase_around_building' | 'wait_for_turn';
  readonly yolksIntact: boolean;
  readonly volunteerCleanerAppeared: boolean;
  readonly galeFootageMinutes: 0 | 3;
  readonly hotelBlotterDuplicateSignature: boolean;
  readonly chairState: AureliaHotelChairState;
  readonly choiceId: string | null;
  readonly declined: boolean;
  readonly wasArchiveReplay: boolean;
  readonly mission2Favors: readonly CampaignHomeFavorEffect[];
}

export function rehearseAureliaRoomService(options: RehearseAureliaRoomServiceOptions = {}): AureliaRoomServiceResult {
  const baseStore = options.store ?? seedAureliaStoreToMission(1);
  const ts = options.timestampIso ?? '2026-11-01T10:15:00.000Z';
  const order: readonly AureliaPierTableId[] =
    options.tableOrder && options.tableOrder.length === 3 ? options.tableOrder : DEFAULT_PIER_ORDER;
  const crossLaundry = Boolean(options.crossLaundryWash);
  const revolvingStrategy = options.revolvingDoorStrategy ?? 'wait_for_turn';
  const choiceId = crossLaundry ? 'spilled-yolk-hotel-blotter' : 'intact-yolks-gale-footage';

  const session = openHomeSessionFromStore(baseStore, 'aurelia', 'aurelia-visit-1', {
    mode: options.archiveReplay ? 'archive_replay' : undefined,
  });
  const [outrider, trolley] = session.getUnits();

  // Build spatial rehearsal on the authored 60x45 Salt Quay map (#330 + #335)
  const units: readonly CampaignRehearsalDetachmentUnit[] = [
    { id: 411, type: 'scout', label: 'Outrider Coupe', movementClass: 'hover', coord: 'C3', hp: 130, borrowed: true },
    {
      id: 412,
      type: 'droid',
      label: 'Hotel Breakfast Trolley',
      movementClass: 'wheeled',
      coord: 'C3',
      hp: 100,
      borrowed: false,
    },
  ];

  const steps: CampaignRehearsalStep[] = [
    { simTick: 2, kind: 'unit.move', payload: { unitId: 411, coord: 'C3' } },
    { simTick: 3, kind: 'parcel.pickup', payload: { parcelId: 'four-cooked-breakfasts', unitId: 412 } },
  ];
  let tick = 6;
  if (crossLaundry) {
    steps.push({
      simTick: tick,
      kind: 'unit.move',
      payload: { unitId: 412, coord: 'B2', witnessDiscoveryId: 'laundry-wash-spill' },
    });
    tick += 4;
  }
  for (const tbl of order) {
    const coord = PIER_TABLE_COORDS[tbl];
    steps.push({ simTick: tick, kind: 'unit.move', payload: { unitId: 411, coord } });
    steps.push({
      simTick: tick + 2,
      kind: 'unit.move',
      payload: { unitId: 412, coord, witnessDiscoveryId: `served-${tbl}` },
    });
    tick += 6;
  }
  if (revolvingStrategy === 'chase_around_building') {
    steps.push({ simTick: tick, kind: 'unit.move', payload: { unitId: 411, coord: 'B4' } });
    tick += 3;
  }
  steps.push(
    {
      simTick: tick,
      kind: 'unit.move',
      payload: { unitId: 412, coord: 'B5', witnessDiscoveryId: 'fourth-breakfast-revolving' },
    },
    {
      simTick: tick + 4,
      kind: 'unit.move',
      payload: { unitId: 412, coord: 'D3', witnessDiscoveryId: 'gale-chair-discovered' },
    },
    { simTick: tick + 6, kind: 'parcel.deliver', payload: { parcelId: 'four-cooked-breakfasts', coord: 'D3' } },
    { simTick: tick + 8, kind: 'trigger.fire', payload: { triggerId: 'room-service-resolved' } }
  );

  const scenario: CampaignScenarioRuntimeDef = {
    id: 'aurelia-visit-1:room-service',
    title: 'Room service',
    commandId: 'aurelia',
    objectives: [
      {
        id: 'au-v1:serve-three-tables',
        title: 'Serve the three pier tables sharing Room 404 in any order',
        priority: 'primary',
        kind: 'reach',
        targetCoords: ['A1', 'A2', 'D2'],
        completeWhen: {
          kind: 'discoveries_all',
          discoveryIds: ['served-room_cloud', 'served-room_bread_car', 'served-room_wedding'],
        },
      },
      {
        id: 'au-v1:deliver-gale-chair',
        title: 'Catch the fourth breakfast in the revolving door and serve Gale’s green felt chair',
        priority: 'primary',
        kind: 'deliver',
        targetCoords: ['B5', 'D3'],
        prerequisites: ['au-v1:serve-three-tables'],
        completeWhen: { kind: 'flag_equals', flag: 'room_service_complete', value: true },
      },
    ],
    discoveries: [
      {
        id: 'served-room_cloud',
        coord: 'A1',
        title: 'Table 1 · Cloud guest',
        summary: 'Likes the round yellow bit when a cloud goes away.',
      },
      {
        id: 'served-room_bread_car',
        coord: 'A2',
        title: 'Table 2 · Bread basket car',
        summary: 'Tiny car running up and down the bread basket.',
      },
      {
        id: 'served-room_wedding',
        coord: 'D2',
        title: 'Table 3 · Wedding party',
        summary: 'Younger groom steals toast under the table.',
      },
      {
        id: 'laundry-wash-spill',
        coord: 'B2',
        title: 'Turning laundry wash',
        summary: 'Covered eggs shift; volunteer cleaner produces the hotel blotter.',
      },
      {
        id: 'fourth-breakfast-revolving',
        coord: 'B5',
        title: 'Revolving door tray',
        summary: 'Last breakfast circles through the revolving door.',
      },
      {
        id: 'gale-chair-discovered',
        coord: 'D3',
        title: 'Gale’s green chair',
        summary: 'Name GALE sewn into green felt; only movable asset left from honeymoon suite.',
      },
    ],
    triggers: [
      {
        id: 'room-service-resolved',
        actions: [
          { kind: 'set_flag', flag: 'room_service_complete', value: true },
          { kind: 'set_flag', flag: 'aurelia.yolks_intact', value: !crossLaundry },
        ],
      },
    ],
    checkpoints: [
      {
        id: 'aurelia-visit-1:cp:pier-start',
        label: 'Before serving pier tables',
        beforeIrreversibleEventId: 'aurelia-visit-1:evt:plate-served',
        preservedFields: [
          'road_state',
          'civilians',
          'attached_parcels',
          'public_knowledge',
          'remaining_windows',
          'line_versions',
          'paid_favors',
        ],
        preventDuplicateFavorPayout: true,
      },
    ],
  };

  const rehearsalReport = runCampaignRehearsal({
    id: `rehearsal-aurelia-v1-${choiceId}`,
    commandId: 'aurelia',
    homeVisitId: 'aurelia-visit-1',
    mapSpec: buildAureliaHomeMapForStage('post_m1'),
    scenario,
    seed: 35411,
    forcePreset: { preset: 'custom', label: 'Outrider + Hotel Trolley', units, credits: 0, alloy: 0 },
    parcels: [
      { id: 'four-cooked-breakfasts', name: 'Four cooked breakfasts on hotel trolley', coord: 'C3', mandatory: true },
    ],
    steps,
    totalTicks: tick + 16,
  });

  if (options.decline && session.mode === 'live') {
    const departResult = session.departToNextMission(baseStore, { timestampIso: ts });
    return Object.freeze({
      visitId: 'aurelia-visit-1',
      store: departResult.store,
      session,
      rehearsalReport,
      commitResult: null,
      departResult,
      nextMissionPlan: departResult.nextMissionPlan,
      tableDeliveryOrder: Object.freeze([...order]),
      revolvingDoorStrategy: revolvingStrategy,
      yolksIntact: false,
      volunteerCleanerAppeared: false,
      galeFootageMinutes: 0,
      hotelBlotterDuplicateSignature: false,
      chairState: resolveAureliaHotelChairState(departResult.profile, 'post_m1'),
      choiceId: null,
      declined: true,
      wasArchiveReplay: false,
      mission2Favors: getHomeFavorsForMission(departResult.profile, 'aurelia-02'),
    });
  }

  const { commitResult, departResult, finalStore, finalProfile } = commitAureliaOuting(
    session,
    baseStore,
    outrider.id,
    [
      ['serve-pier-tables', trolley.id],
      ['catch-revolving-plate', trolley.id],
    ],
    choiceId,
    ts
  );

  return Object.freeze({
    visitId: 'aurelia-visit-1',
    store: finalStore,
    session,
    rehearsalReport,
    commitResult,
    departResult,
    nextMissionPlan: departResult?.nextMissionPlan ?? null,
    tableDeliveryOrder: Object.freeze([...order]),
    revolvingDoorStrategy: revolvingStrategy,
    yolksIntact: !crossLaundry,
    volunteerCleanerAppeared: crossLaundry,
    galeFootageMinutes: crossLaundry ? 0 : 3,
    hotelBlotterDuplicateSignature: crossLaundry,
    chairState: resolveAureliaHotelChairState(finalProfile, 'post_m1'),
    choiceId,
    declined: false,
    wasArchiveReplay: commitResult.wasArchiveReplay,
    mission2Favors: getHomeFavorsForMission(finalProfile, 'aurelia-02'),
  });
}

export interface RehearseAureliaVeryBigCarOptions {
  readonly store?: CampaignProfileStore;
  readonly route?: 'carpeted_viaduct' | 'department_store_detour';
  readonly removeAshtrays?: boolean;
  readonly decline?: boolean;
  readonly archiveReplay?: boolean;
  readonly timestampIso?: string;
}

export interface AureliaVeryBigCarResult {
  readonly visitId: 'aurelia-visit-2';
  readonly store: CampaignProfileStore;
  readonly session: CampaignHomeSession;
  readonly rehearsalReport: CampaignRehearsalReport;
  readonly commitResult: CampaignHomeCommitResult | null;
  readonly departResult: CampaignHomeDepartResult | null;
  readonly nextMissionPlan: CampaignNextMissionLaunchPlan | null;
  readonly routeTaken: 'carpeted_viaduct' | 'department_store_detour' | 'attendant_pool_car';
  readonly ashtraysUnloaded: boolean;
  readonly rearWindowScratchedByBrush: boolean;
  readonly jewelryPlateBillIssued: boolean;
  readonly hearingSweeper: AureliaHearingSweeperLinkage;
  readonly choiceId: string | null;
  readonly declined: boolean;
  readonly wasArchiveReplay: boolean;
  readonly mission7Favors: readonly CampaignHomeFavorEffect[];
}

export function rehearseAureliaVeryBigCar(options: RehearseAureliaVeryBigCarOptions = {}): AureliaVeryBigCarResult {
  const baseStore = options.store ?? seedAureliaStoreToMission(4);
  const ts = options.timestampIso ?? '2026-11-05T10:15:00.000Z';
  const route = options.route ?? 'carpeted_viaduct';
  const removeAshtrays = options.removeAshtrays !== false;
  const choiceId = route === 'department_store_detour' ? 'department-store-detour' : 'june-drives-personally';

  const session = openHomeSessionFromStore(baseStore, 'aurelia', 'aurelia-visit-2', {
    mode: options.archiveReplay ? 'archive_replay' : undefined,
  });
  const [limo, tractorPort, tractorStbd] = session.getUnits();

  const units: readonly CampaignRehearsalDetachmentUnit[] = [
    {
      id: 421,
      type: 'scout',
      label: 'Ceremonial Limousine',
      movementClass: 'wheeled',
      coord: 'C3',
      hp: 160,
      borrowed: true,
    },
    {
      id: 422,
      type: 'engineer',
      label: 'Airport Tractor Port',
      movementClass: 'wheeled',
      coord: 'D4',
      hp: 110,
      borrowed: true,
    },
    {
      id: 423,
      type: 'engineer',
      label: 'Airport Tractor Starboard',
      movementClass: 'wheeled',
      coord: 'D4',
      hp: 110,
      borrowed: true,
    },
  ];

  const steps: CampaignRehearsalStep[] = [
    { simTick: 2, kind: 'unit.move', payload: { unitId: 422, coord: 'D4' } },
    { simTick: 2, kind: 'unit.move', payload: { unitId: 423, coord: 'D4' } },
    { simTick: 4, kind: 'parcel.pickup', payload: { parcelId: 'lobby-carpet-roll', unitId: 422 } },
    { simTick: 8, kind: 'unit.move', payload: { unitId: 422, coord: 'C5' } },
    { simTick: 8, kind: 'unit.move', payload: { unitId: 423, coord: 'C5' } },
    {
      simTick: 14,
      kind: 'unit.move',
      payload: { unitId: 422, coord: 'D5', witnessDiscoveryId: 'viaduct-grating-bridged' },
    },
    { simTick: 14, kind: 'unit.move', payload: { unitId: 423, coord: 'D5' } },
    { simTick: 16, kind: 'parcel.deliver', payload: { parcelId: 'lobby-carpet-roll', coord: 'D5' } },
  ];

  if (route === 'department_store_detour') {
    steps.push(
      { simTick: 20, kind: 'unit.move', payload: { unitId: 421, coord: 'D4' } },
      {
        simTick: 24,
        kind: 'unit.move',
        payload: { unitId: 421, coord: 'E4', witnessDiscoveryId: 'jewelry-counter-photo' },
      }
    );
  } else {
    steps.push(
      { simTick: 20, kind: 'unit.move', payload: { unitId: 421, coord: 'C5' } },
      { simTick: 24, kind: 'unit.move', payload: { unitId: 421, coord: 'D5' } }
    );
  }
  steps.push({
    simTick: 30,
    kind: 'unit.move',
    payload: { unitId: 421, coord: 'E5', witnessDiscoveryId: 'viaduct-sweeper-reached' },
  });
  if (removeAshtrays) {
    steps.push(
      { simTick: 32, kind: 'unit.move', payload: { unitId: 423, coord: 'E5' } },
      { simTick: 34, kind: 'parcel.pickup', payload: { parcelId: 'promotional-ashtray-case', unitId: 423 } },
      { simTick: 36, kind: 'trigger.fire', payload: { triggerId: 'sweeper-boarded-limo' } }
    );
  }

  const scenario: CampaignScenarioRuntimeDef = {
    id: 'aurelia-visit-2:very-big-car',
    title: 'The very big car',
    commandId: 'aurelia',
    objectives: [
      {
        id: 'au-v2:reach-viaduct-lamp',
        title:
          'Lay lobby carpet across viaduct grating or cut through the sideways department store to reach the sweeper',
        priority: 'primary',
        kind: 'reach',
        targetCoords: ['D5', 'E5'],
        completeWhen: { kind: 'discovery', discoveryId: 'viaduct-sweeper-reached' },
      },
      {
        id: 'au-v2:lower-rear-window',
        title: 'Remove the case of promotional ashtrays so the long brush fits through both rear windows',
        priority: 'primary',
        kind: 'escort',
        targetCoords: ['E5'],
        prerequisites: ['au-v2:reach-viaduct-lamp'],
        completeWhen: { kind: 'flag_equals', flag: 'sweeper_boarded', value: true },
      },
    ],
    discoveries: [
      {
        id: 'viaduct-grating-bridged',
        coord: 'D5',
        title: 'Carpet laid over grating',
        summary: 'Roll unrolls flat across return-curve grating.',
      },
      {
        id: 'jewelry-counter-photo',
        coord: 'E4',
        title: 'Jewelry counter plate photo',
        summary: 'Clerk snaps the limousine plate and bills the branch office.',
      },
      {
        id: 'viaduct-sweeper-reached',
        coord: 'E5',
        title: 'Stranded viaduct sweeper',
        summary: 'Brush wider than freight lift; unreachable white rectangle overhead.',
      },
    ],
    triggers: [
      {
        id: 'sweeper-boarded-limo',
        actions: [
          { kind: 'set_flag', flag: 'sweeper_boarded', value: true },
          { kind: 'set_flag', flag: 'limo_glass_scratched', value: true },
        ],
      },
    ],
    checkpoints: [
      {
        id: 'aurelia-visit-2:cp:viaduct-entry',
        label: 'Before viaduct carpet approach',
        beforeIrreversibleEventId: 'aurelia-visit-2:evt:sweeper-rescue',
        preservedFields: [
          'road_state',
          'civilians',
          'attached_parcels',
          'public_knowledge',
          'remaining_windows',
          'line_versions',
          'paid_favors',
        ],
        preventDuplicateFavorPayout: true,
      },
    ],
  };

  const rehearsalReport = runCampaignRehearsal({
    id: `rehearsal-aurelia-v2-${route}`,
    commandId: 'aurelia',
    homeVisitId: 'aurelia-visit-2',
    mapSpec: buildAureliaHomeMapForStage('post_m4'),
    scenario,
    seed: 35421,
    forcePreset: { preset: 'custom', label: 'Limousine + Twin Airport Tractors', units, credits: 0, alloy: 0 },
    parcels: [
      { id: 'lobby-carpet-roll', name: 'Roll of good lobby carpet', coord: 'D4', mandatory: true },
      { id: 'promotional-ashtray-case', name: 'Case of promotional ashtrays', coord: 'E5', mandatory: false },
    ],
    steps,
    totalTicks: 46,
  });

  if (options.decline && session.mode === 'live') {
    const departResult = session.departToNextMission(baseStore, { timestampIso: ts });
    return Object.freeze({
      visitId: 'aurelia-visit-2',
      store: departResult.store,
      session,
      rehearsalReport,
      commitResult: null,
      departResult,
      nextMissionPlan: departResult.nextMissionPlan,
      routeTaken: 'attendant_pool_car',
      ashtraysUnloaded: false,
      rearWindowScratchedByBrush: true,
      jewelryPlateBillIssued: false,
      hearingSweeper: resolveAureliaHearingSweeperOutcome(departResult.profile),
      choiceId: null,
      declined: true,
      wasArchiveReplay: false,
      mission7Favors: getHomeFavorsForMission(departResult.profile, 'aurelia-07'),
    });
  }

  const v2Steps: (readonly [string, number])[] = [['roll-carpet-grating', tractorPort.id]];
  if (removeAshtrays) v2Steps.push(['clear-promotional-ashtrays', tractorStbd.id]);
  const { commitResult, departResult, finalStore, finalProfile } = commitAureliaOuting(
    session,
    baseStore,
    limo.id,
    v2Steps,
    choiceId,
    ts
  );

  return Object.freeze({
    visitId: 'aurelia-visit-2',
    store: finalStore,
    session,
    rehearsalReport,
    commitResult,
    departResult,
    nextMissionPlan: departResult?.nextMissionPlan ?? null,
    routeTaken: route,
    ashtraysUnloaded: removeAshtrays,
    rearWindowScratchedByBrush: true,
    jewelryPlateBillIssued: route === 'department_store_detour',
    hearingSweeper: resolveAureliaHearingSweeperOutcome(finalProfile),
    choiceId,
    declined: false,
    wasArchiveReplay: commitResult.wasArchiveReplay,
    mission7Favors: getHomeFavorsForMission(finalProfile, 'aurelia-07'),
  });
}

export interface RehearseAureliaNightAuditOptions {
  readonly store?: CampaignProfileStore;
  readonly arrangement?: 'accept-gale-nameplate' | 'decline-nameplate-paper-face';
  readonly triggerSameDoorArgumentFirst?: boolean;
  readonly decline?: boolean;
  readonly archiveReplay?: boolean;
  readonly timestampIso?: string;
}

export interface AureliaNightAuditResult {
  readonly visitId: 'aurelia-visit-3';
  readonly store: CampaignProfileStore;
  readonly session: CampaignHomeSession;
  readonly rehearsalReport: CampaignRehearsalReport;
  readonly commitResult: CampaignHomeCommitResult | null;
  readonly departResult: CampaignHomeDepartResult | null;
  readonly nextMissionPlan: CampaignNextMissionLaunchPlan | null;
  readonly dayDoorCoord: 'B1';
  readonly nightDoorCoord: 'D1';
  readonly sameDoorWetTowelArgumentTriggered: boolean;
  readonly lodgersArrangement: AureliaLodgersArrangementState;
  readonly chairState: AureliaHotelChairState;
  readonly choiceId: string | null;
  readonly declined: boolean;
  readonly wasArchiveReplay: boolean;
  readonly mission8Favors: readonly CampaignHomeFavorEffect[];
}

export function rehearseAureliaNightAudit(options: RehearseAureliaNightAuditOptions = {}): AureliaNightAuditResult {
  const baseStore = options.store ?? seedAureliaStoreToMission(7);
  const ts = options.timestampIso ?? '2026-11-10T22:15:00.000Z';
  const choiceId = options.arrangement ?? 'accept-gale-nameplate';
  const triggerArgument = Boolean(options.triggerSameDoorArgumentFirst);

  const session = openHomeSessionFromStore(baseStore, 'aurelia', 'aurelia-visit-3', {
    mode: options.archiveReplay ? 'archive_replay' : undefined,
  });
  const [companyCar] = session.getUnits();

  const units: readonly CampaignRehearsalDetachmentUnit[] = [
    {
      id: 431,
      type: 'scout',
      label: 'Night Audit Company Car',
      movementClass: 'wheeled',
      coord: 'C2',
      hp: 140,
      borrowed: false,
    },
  ];

  const steps: CampaignRehearsalStep[] = [{ simTick: 2, kind: 'unit.move', payload: { unitId: 431, coord: 'C2' } }];
  let tick = 6;
  if (triggerArgument) {
    steps.push({
      simTick: tick,
      kind: 'unit.move',
      payload: { unitId: 431, coord: 'B1', witnessDiscoveryId: 'same-door-wet-towel-argument' },
    });
    tick += 5;
  }
  steps.push(
    // Block the hall light to guide Night to Room 2 (D1), then back out through alley so Day enters Room 1 (B1)
    {
      simTick: tick,
      kind: 'unit.move',
      payload: { unitId: 431, coord: 'D1', witnessDiscoveryId: 'night-lodger-room-two' },
    },
    { simTick: tick + 5, kind: 'unit.move', payload: { unitId: 431, coord: 'C2' } },
    {
      simTick: tick + 9,
      kind: 'unit.move',
      payload: { unitId: 431, coord: 'B1', witnessDiscoveryId: 'day-lodger-room-one' },
    },
    {
      simTick: tick + 14,
      kind: 'unit.move',
      payload: { unitId: 431, coord: 'D3', witnessDiscoveryId: 'gale-chair-nameplate-offer' },
    },
    {
      simTick: tick + 18,
      kind: 'unit.move',
      payload: { unitId: 431, coord: 'C1', witnessDiscoveryId: 'directors-unmasked-corridor' },
    },
    { simTick: tick + 20, kind: 'trigger.fire', payload: { triggerId: 'night-audit-arranged' } }
  );

  const scenario: CampaignScenarioRuntimeDef = {
    id: 'aurelia-visit-3:night-audit',
    title: 'Night audit',
    commandId: 'aurelia',
    objectives: [
      {
        id: 'au-v3:separate-lodgers',
        title: 'Block hall light to lead Night to Room 2 then back out so Day enters Room 1',
        priority: 'primary',
        kind: 'reach',
        targetCoords: ['B1', 'D1'],
        completeWhen: { kind: 'discoveries_all', discoveryIds: ['night-lodger-room-two', 'day-lodger-room-one'] },
      },
      {
        id: 'au-v3:arrange-second-face',
        title: 'Accept Gale’s brass nameplate or let June fold a visitor pass into a second face',
        priority: 'primary',
        kind: 'choice',
        targetCoords: ['D3', 'C1'],
        prerequisites: ['au-v3:separate-lodgers'],
        completeWhen: { kind: 'flag_equals', flag: 'night_audit_complete', value: true },
      },
    ],
    discoveries: [
      {
        id: 'same-door-wet-towel-argument',
        coord: 'B1',
        title: 'Wet towel argument',
        summary: 'Day and Night collide at one door arguing over a wet towel on the bed.',
      },
      {
        id: 'night-lodger-room-two',
        coord: 'D1',
        title: 'Night led to Room 2',
        summary: 'Company car blocks hall lamp so Night follows darkness to Door 3–4.',
      },
      {
        id: 'day-lodger-room-one',
        coord: 'B1',
        title: 'Day led to Room 1',
        summary: 'Backing through alley restores the hall lamp so Day enters Door 1–2.',
      },
      {
        id: 'gale-chair-nameplate-offer',
        coord: 'D3',
        title: 'Gale’s 83-year signature',
        summary: 'Gale’s green chair offers its brass nameplate.',
      },
      {
        id: 'directors-unmasked-corridor',
        coord: 'C1',
        title: 'Corridor of unmasked directors',
        summary: 'Briefing lift opens while directors take their faces off along the corridor.',
      },
    ],
    triggers: [
      {
        id: 'night-audit-arranged',
        actions: [
          { kind: 'set_flag', flag: 'night_audit_complete', value: true },
          { kind: 'set_flag', flag: 'aurelia.gale_nameplate_accepted', value: choiceId === 'accept-gale-nameplate' },
        ],
      },
    ],
    checkpoints: [
      {
        id: 'aurelia-visit-3:cp:alley-entry',
        label: 'Before dry-alley night audit',
        beforeIrreversibleEventId: 'aurelia-visit-3:evt:lodgers-settled',
        preservedFields: [
          'road_state',
          'civilians',
          'attached_parcels',
          'public_knowledge',
          'remaining_windows',
          'line_versions',
          'paid_favors',
        ],
        preventDuplicateFavorPayout: true,
      },
    ],
  };

  const rehearsalReport = runCampaignRehearsal({
    id: `rehearsal-aurelia-v3-${choiceId}`,
    commandId: 'aurelia',
    homeVisitId: 'aurelia-visit-3',
    mapSpec: buildAureliaHomeMapForStage('post_m7'),
    scenario,
    seed: 35431,
    forcePreset: { preset: 'custom', label: 'Night Audit Company Car', units, credits: 0, alloy: 0 },
    steps,
    totalTicks: tick + 28,
  });

  if (options.decline && session.mode === 'live') {
    const departResult = session.departToNextMission(baseStore, { timestampIso: ts });
    const carry = resolveAureliaHomeCarryForward(departResult.profile, 'post_m7');
    return Object.freeze({
      visitId: 'aurelia-visit-3',
      store: departResult.store,
      session,
      rehearsalReport,
      commitResult: null,
      departResult,
      nextMissionPlan: departResult.nextMissionPlan,
      dayDoorCoord: 'B1',
      nightDoorCoord: 'D1',
      sameDoorWetTowelArgumentTriggered: triggerArgument,
      lodgersArrangement: carry.lodgersArrangement,
      chairState: carry.hotelChair,
      choiceId: null,
      declined: true,
      wasArchiveReplay: false,
      mission8Favors: getHomeFavorsForMission(departResult.profile, 'aurelia-08'),
    });
  }

  const { commitResult, departResult, finalStore, finalProfile } = commitAureliaOuting(
    session,
    baseStore,
    companyCar.id,
    [
      ['separate-day-and-night', companyCar.id],
      ['consult-gale-chair', companyCar.id],
    ],
    choiceId,
    ts
  );
  const carry = resolveAureliaHomeCarryForward(finalProfile, 'post_m7');

  return Object.freeze({
    visitId: 'aurelia-visit-3',
    store: finalStore,
    session,
    rehearsalReport,
    commitResult,
    departResult,
    nextMissionPlan: departResult?.nextMissionPlan ?? null,
    dayDoorCoord: 'B1',
    nightDoorCoord: 'D1',
    sameDoorWetTowelArgumentTriggered: triggerArgument,
    lodgersArrangement: carry.lodgersArrangement,
    chairState: carry.hotelChair,
    choiceId,
    declined: false,
    wasArchiveReplay: commitResult.wasArchiveReplay,
    mission8Favors: getHomeFavorsForMission(finalProfile, 'aurelia-08'),
  });
}

// ============================================================================
// Post-Ending Revisit & Non-Destructive Archive Replay Helper
// ============================================================================

export interface AureliaPostEndingRevisitResult {
  readonly idleSession: CampaignHomeSession;
  readonly stageSnapshot: AureliaHomeStageSnapshot;
  readonly replaySession: CampaignHomeSession;
  readonly replayCommit: CampaignHomeCommitResult;
  readonly campaignRecordUnchanged: boolean;
  readonly store: CampaignProfileStore;
}

export function revisitAureliaHomePostEnding(
  store: CampaignProfileStore,
  replayVisitId: CampaignHomeVisitId,
  replayChoiceId?: string,
  timestampIso = '2026-11-15T12:00:00.000Z'
): AureliaPostEndingRevisitResult {
  const beforeProfile = store.commands.aurelia;
  const idleSession = openHomeSessionFromStore(store, 'aurelia', null);
  const stageSnapshot = resolveAureliaHomeStage(beforeProfile, { stage: 'post_ending' });

  const replaySession = openHomeSessionFromStore(store, 'aurelia', replayVisitId);
  const unitId = replaySession.getUnits()[0].id;
  replaySession.moveUnitToZone(unitId, 'job_accept_spot');
  replaySession.acceptOuting(unitId);
  for (const step of replaySession.outingSpec!.steps) {
    replaySession.performOutingStep(step.id, unitId);
  }
  const chosenId = replayChoiceId ?? replaySession.outingSpec!.choices[0].id;
  replaySession.stageOutingOutcome(chosenId);
  const replayCommit = replaySession.returnAndCommitOuting(store, timestampIso);
  const afterProfile = replayCommit.profile;

  const campaignRecordUnchanged =
    replayCommit.wasArchiveReplay &&
    replayCommit.newlyPaidRewardIds.length === 0 &&
    JSON.stringify(afterProfile.completedMissionIds) === JSON.stringify(beforeProfile.completedMissionIds) &&
    JSON.stringify(afterProfile.earnedPlans) === JSON.stringify(beforeProfile.earnedPlans) &&
    JSON.stringify(afterProfile.paidSideJobRewardIds) === JSON.stringify(beforeProfile.paidSideJobRewardIds) &&
    JSON.stringify(afterProfile.localStoryFlags) === JSON.stringify(beforeProfile.localStoryFlags) &&
    JSON.stringify(afterProfile.lastFreightCard) === JSON.stringify(beforeProfile.lastFreightCard) &&
    afterProfile.homeVisitRecords[replayVisitId].state === beforeProfile.homeVisitRecords[replayVisitId].state &&
    afterProfile.homeVisitRecords[replayVisitId].choiceId === beforeProfile.homeVisitRecords[replayVisitId].choiceId;

  return Object.freeze({
    idleSession,
    stageSnapshot,
    replaySession,
    replayCommit,
    campaignRecordUnchanged,
    store: replayCommit.store,
  });
}

export function getAureliaHomeBundleSummary(): {
  readonly homeSpec: ReturnType<typeof getWalkableHomeSpec>;
  readonly catalogHome: typeof CAMPAIGN_CATALOG.commands.aurelia.home;
  readonly mapSpec: CampaignMapSpec;
  readonly artAndAudio: AureliaHomeArtAndAudioManifest;
  readonly surveyCellCount: number;
} {
  return Object.freeze({
    homeSpec: getWalkableHomeSpec('aurelia'),
    catalogHome: CAMPAIGN_CATALOG.commands.aurelia.home,
    mapSpec: AURELIA_HOME_MAP_SPEC,
    artAndAudio: AURELIA_HOME_ART_AND_AUDIO,
    surveyCellCount: SURVEY_GRID_COORDS.length,
  });
}
