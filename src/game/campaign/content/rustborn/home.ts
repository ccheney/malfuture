/**
 * Rustborn Nomads walkable home ("The rolling garage") and all three optional
 * home assignments ("The mile of teeth", "Legal tender", "The first delivery") (#355).
 *
 * Composes on `#330` (25-cell 65x45 service yard map + validation), `#335` (rehearsal runner),
 * and `#342` (walkable home sessions, returning favors, archive replay, zero-leakage departure).
 *
 * Pure deterministic domain module: zero DOM, storage, fs, net, engine/render, ui,
 * factionLore, or i18n imports.
 */

import { loadCampaignMap, validateCampaignMapLayout } from '../../../map/campaign/index.js';
import type {
  CampaignCellPropSpec,
  CampaignCellSpec,
  CampaignCellSurface,
  CampaignGameMap,
  CampaignMapLoadOptions,
  CampaignMapSpec,
  CampaignMapValidationResult,
  CampaignMovementClass,
} from '../../../map/campaign/index.js';
import { SURVEY_GRID_COORDS, makeMissionId } from '../../types.js';
import type { CampaignHomeVisitId, CampaignMissionId, CampaignMissionIndex, SurveyGridCoord } from '../../types.js';
import { CAMPAIGN_CATALOG } from '../../catalog.js';
import {
  createFreshCampaignProfileStore,
  recordMissionVictory,
  type CampaignCommandProfileRecord,
  type CampaignProfileStore,
} from '../../profiles.js';
import { runCampaignRehearsal } from '../../rehearsal/index.js';
import type {
  CampaignRehearsalDetachmentUnit,
  CampaignRehearsalReport,
  CampaignRehearsalStep,
} from '../../rehearsal/index.js';
import type { CampaignScenarioRuntimeDef } from '../../runtime/index.js';
import {
  getHomeFavorsForMission,
  getWalkableHomeSpec,
  openHomeSessionFromStore,
  readCommandHomeFavorLedger,
} from '../../homes/index.js';
import type {
  CampaignHomeCommitResult,
  CampaignHomeDepartResult,
  CampaignHomeFavorEffect,
  CampaignHomeFavorLedger,
  CampaignHomeSession,
  CampaignNextMissionLaunchPlan,
} from '../../homes/index.js';

export type RustbornHomeStopId = 'post_m1' | 'post_m4' | 'post_m7' | 'post_ending';

export type RustbornGarageMotionMode = 'rolling_on_flatbeds' | 'stopped_ramps_lowered';

export type RustbornRoadBackdropId =
  | 'roadside_cement_animals'
  | 'toll_plaza_frontage'
  | 'franchise_office_street'
  | 'post_fracture_stopped_road';

export type RustbornPortraitOutcomeKind = 'horizon_match' | 'garden_fence_slowdown' | 'blurred_spin_salon';

export interface RustbornCaptionCue {
  readonly id: string;
  readonly cueId: string;
  readonly visualHook: string;
  readonly text: string;
}

export interface RustbornStopAudioProfile {
  readonly stop: RustbornHomeStopId;
  readonly scoreTrackId: string;
  readonly ambientIds: readonly string[];
  readonly sfxIds: readonly string[];
  readonly voiceIds: readonly string[];
  readonly captionKeys: readonly string[];
  readonly mixChangeNote: string;
}

export interface RustbornHomeArtAndAudioPack {
  readonly homeId: 'rustborn-home';
  readonly commandId: 'rustborn';
  readonly title: 'The rolling garage';
  readonly sourceSheet: 'docs/campaign/operations/rustborn/home.md';
  readonly footprint: { readonly widthTiles: 65; readonly heightTiles: 45 };
  readonly onHandIds: readonly string[];
  readonly onHandSummary: readonly string[];
  readonly commissionRefs: readonly string[];
  readonly commissionDeliverables: readonly string[];
  readonly districtSkins: readonly string[];
  readonly silhouetteHooks: Readonly<Record<string, string>>;
  readonly landmarkProps: Readonly<Partial<Record<SurveyGridCoord, readonly string[]>>>;
  readonly audioByStop: Readonly<Record<RustbornHomeStopId, RustbornStopAudioProfile>>;
  readonly captions: Readonly<Record<string, RustbornCaptionCue>>;
}

export interface RustbornAxleLiftState {
  readonly wrongAxleOnLift: boolean;
  readonly sheetState: 'laid_out_on_white_sheet' | 'rolled_tight_empty';
  readonly matchingOldWeldCount: 3;
  readonly quotationCredits: number | null;
  readonly quoteNote: string;
}

export interface RustbornCoilDepartureInvariant {
  readonly coilPresentInGarage: boolean;
  readonly coilMissingAtDeparture: boolean;
  readonly coilDoorState: 'open_to_coil' | 'quiet_empty';
  readonly garageWallFoldedBack: boolean;
  readonly axleSheetRolledEmpty: boolean;
  readonly invariantSatisfied: boolean;
}

export interface RustbornHomeCarryForwardLedger {
  readonly commandId: 'rustborn';
  readonly souvenirTicket: {
    readonly carried: boolean;
    readonly skipsTurnoutWaitInM2: boolean;
    readonly mirrorHouseTagSwinging: boolean;
    readonly postmanKeysInspected: 0 | 111;
    readonly choiceId: string | null;
    readonly targetMissionId: 'rustborn-02';
  };
  readonly propertyPortrait: {
    readonly carried: boolean;
    readonly outcomeKind: RustbornPortraitOutcomeKind | null;
    readonly stationaryBuildingRateActive: boolean;
    readonly skipsClaimsTentInM5: boolean;
    readonly spinSalonDateMarkedOnCalendar: boolean;
    readonly radioCriticSavagesShow: boolean;
    readonly choiceId: string | null;
    readonly missedVisitVoiceCueId: 'voice:coil:optional-missed-visit-bark' | null;
    readonly targetMissionId: 'rustborn-05';
  };
  readonly printedStreetAddress: {
    readonly streetName: string;
    readonly isCustomMintedName: boolean;
    readonly source: 'rustborn_07_salvaged_type' | 'default_route_04';
    readonly streetProvedByBookkeeperCoin: boolean;
    readonly childrenGotSweets: boolean;
    readonly debtCollectorJoinedSchool: boolean;
    readonly inkedOnTravelingOfficeAndKiteSoil: boolean;
    readonly targetMissionIds: readonly ['rustborn-08', 'the-fracture-last-lift'];
  };
  readonly coilDeparture: RustbornCoilDepartureInvariant;
  readonly favorLedger: CampaignHomeFavorLedger;
}

export interface RustbornGarageStopSnapshot {
  readonly stop: RustbornHomeStopId;
  readonly heading: string;
  readonly unlockedAfterMissionId: CampaignMissionId | null;
  readonly visitId: CampaignHomeVisitId | null;
  readonly postEnding: boolean;
  readonly roadBackdrop: RustbornRoadBackdropId;
  readonly surroundingRoadNote: string;
  readonly motionMode: RustbornGarageMotionMode;
  readonly flatbedPlayCoords: readonly SurveyGridCoord[];
  readonly loadingRampsLowered: boolean;
  readonly beltRoadSignLooping: boolean;
  readonly axleLift: RustbornAxleLiftState;
  readonly coilDeparture: RustbornCoilDepartureInvariant;
  readonly audio: RustbornStopAudioProfile;
  readonly captions: readonly RustbornCaptionCue[];
  readonly odometerReading: string;
  readonly frontDoorKnockAfter84Years: boolean;
  readonly epilogueSummary: string | null;
  readonly archivedReplayVisits: readonly CampaignHomeVisitId[];
  readonly carryForward: RustbornHomeCarryForwardLedger;
}

const RUSTBORN_YARD_CLASSES: readonly CampaignMovementClass[] = [
  'infantry',
  'wheeled',
  'tracked',
  'hover',
  'amphibious',
  'air',
];

const FLATBED_INTERIOR_COORDS: readonly SurveyGridCoord[] = Object.freeze(['B3', 'C3', 'D3', 'C2']);

const RUSTBORN_CAPTIONS: Readonly<Record<string, RustbornCaptionCue>> = Object.freeze({
  belt_sign_loop: Object.freeze({
    id: 'belt_sign_loop',
    cueId: 'comm:sfx:rustborn-gearbox-belt-sign',
    visualHook: 'Unbolted tin highway sign clatters round the luggage belt past the open garage windows.',
    text: 'SFX: two recurring gearbox knocks and a tin road sign cycling around a rubber luggage belt.',
  }),
  loose_speaker: Object.freeze({
    id: 'loose_speaker',
    cueId: 'amb_highway',
    visualHook: 'Loose passenger-door speaker rattles softly against sheet metal as the briefing starts.',
    text: 'SFX: dry desert wind across open flatbed decking and a crackling passenger-door speaker.',
  }),
  fan_belt_chime: Object.freeze({
    id: 'fan_belt_chime',
    cueId: 'chime:2note:rustborn',
    visualHook: 'Cab alternator light clicks dark as the fan belt coasts down for two distant highway bells.',
    text: '[Chime — 2 notes, Rustborn] Diesel fan belt shuts off so two distant bell notes carry through.',
  }),
  brass_booth_teeth: Object.freeze({
    id: 'brass_booth_teeth',
    cueId: 'tow_hook',
    visualHook: 'Brass teeth click upward one by one in the roadside booth while cement alligator jaws widen.',
    text: 'SFX: heavy brass teeth clacking up in the ticket booth and winch cable pulling keys from stone jaws.',
  }),
  postman_house_keys: Object.freeze({
    id: 'postman_house_keys',
    cueId: 'scrap_bolt',
    visualHook: 'A hundred and eleven tiny metal house tags chime as one swings onto the rearview mirror.',
    text: 'SFX: handful of tin house-shaped key tags chiming together inside a canvas postman’s sack.',
  }),
  slit_scan_shutter: Object.freeze({
    id: 'slit_scan_shutter',
    cueId: 'amb_highway',
    visualHook: 'Painted horizon curtain drops level with Sunday’s moving kitchen while the film strip advances.',
    text: 'SFX: slit-scan camera shutter gliding across film and fresh tax paper slapped onto the passenger door.',
  }),
  spin_salon_critic: Object.freeze({
    id: 'spin_salon_critic',
    cueId: 'voice:coil:optional-missed-visit-bark',
    visualHook: 'Grease pencil circles a date on the garage wall calendar while the service-stop radio crackles.',
    text: 'SFX: grease pencil circling a calendar square, then a scorching late-night radio art review.',
  }),
  step_chain_radio: Object.freeze({
    id: 'step_chain_radio',
    cueId: 'comm:sfx:rustborn-tin-pavement-bell',
    visualHook: 'Fast car radio needle pulses in time with a rattling porch-step chain and stove smoke.',
    text: 'SFX: fast cab radio picking up rattling front-step chains and a lone coin spinning onto a desk.',
  }),
  empty_axle_wind: Object.freeze({
    id: 'empty_axle_wind',
    cueId: 'amb_highway',
    visualHook: 'Garage rear wall stands folded back to the highway wind; white axle sheet lies rolled empty.',
    text: 'SFX: empty highway wind moving across folded canvas and an unbolted lift with Coil gone.',
  }),
  closing_front_knock: Object.freeze({
    id: 'closing_front_knock',
    cueId: 'comm:sfx:rustborn-closing-knock',
    visualHook:
      'Sunday’s odometer rolls cleanly to 000000, the diesel switches off, and three knocks ring at the door.',
    text: 'SFX: mechanical odometer clicking to zeroes, idling diesel cutting off, then three front-door knocks.',
  }),
});

export const RUSTBORN_HOME_ART_AND_AUDIO: RustbornHomeArtAndAudioPack = Object.freeze({
  homeId: 'rustborn-home',
  commandId: 'rustborn',
  title: 'The rolling garage',
  sourceSheet: 'docs/campaign/operations/rustborn/home.md',
  footprint: Object.freeze({ widthTiles: 65 as const, heightTiles: 45 as const }),
  onHandIds: Object.freeze(['alleyRepairYard', 'frontierHaulTruck', 'worksTireStop', 'holoBillboard']),
  onHandSummary: Object.freeze(['Scrap garage', 'trailer props', 'tire stop', 'circuit marquees']),
  commissionRefs: Object.freeze([
    'comm-rustborn-roadside-and-garage-props',
    'comm-sunday-mobile-convoy-structures',
    'comm-faction-audio-foley-pack',
  ]),
  commissionDeliverables: Object.freeze([
    'Traveling foreground with distant sand streaming past it',
    'set of cracked roadside animals',
    'one panoramic photograph',
    'wrong and right axles with the same three old welds',
    'sound of a sign going round and round on a belt',
  ]),
  districtSkins: Object.freeze(['alleyRepairYard', 'worksTireStop', 'worksPaddockClub']),
  silhouetteHooks: Object.freeze({
    technical: 'rustborn/scout',
    towrig: 'rustborn/towrig',
    gunner: 'rustborn/droid',
    kitchen: 'rustborn/mcv',
  }),
  landmarkProps: Object.freeze({
    A5: Object.freeze(['highwayTollBooth']),
    B2: Object.freeze(['vendingKioskRow']),
    C1: Object.freeze(['highwayGantrySpan']),
    C3: Object.freeze(['fuelCanopyBay']),
    C5: Object.freeze(['crosswalkSignalArch']),
    D2: Object.freeze(['cantileverSignMast']),
    E2: Object.freeze(['convoyWreckTruck']),
    E5: Object.freeze(['highwayLightPylon']),
  }),
  audioByStop: Object.freeze({
    post_m1: Object.freeze({
      stop: 'post_m1',
      scoreTrackId: 'rust-twilight',
      ambientIds: Object.freeze(['amb_highway']),
      sfxIds: Object.freeze(['scrap_bolt', 'tow_hook', 'comm:sfx:rustborn-gearbox-belt-sign', 'chime:2note:rustborn']),
      voiceIds: Object.freeze(['voice:coil:rb01-two-features']),
      captionKeys: Object.freeze([
        'belt_sign_loop',
        'loose_speaker',
        'fan_belt_chime',
        'brass_booth_teeth',
        'postman_house_keys',
      ]),
      mixChangeNote:
        'Stopped beside cracked roadside cement animals; belt sign clatters while brass booth teeth click upward.',
    }),
    post_m4: Object.freeze({
      stop: 'post_m4',
      scoreTrackId: 'rust-twilight',
      ambientIds: Object.freeze(['amb_highway']),
      sfxIds: Object.freeze(['scrap_bolt', 'comm:sfx:rustborn-gearbox-belt-sign', 'chime:2note:rustborn']),
      voiceIds: Object.freeze(['voice:coil:rb04-original-kite', 'voice:coil:optional-missed-visit-bark']),
      captionKeys: Object.freeze(['belt_sign_loop', 'loose_speaker', 'slit_scan_shutter', 'spin_salon_critic']),
      mixChangeNote:
        'Stopped by the sun-bleached toll plaza frontage loop; slit-scan backdrop rolls level with Sunday’s diesel.',
    }),
    post_m7: Object.freeze({
      stop: 'post_m7',
      scoreTrackId: 'rust-twilight',
      ambientIds: Object.freeze(['amb_highway']),
      sfxIds: Object.freeze(['comm:sfx:rustborn-tin-pavement-bell', 'chime:2note:rustborn']),
      voiceIds: Object.freeze(['voice:sunday:b3-ticket-601']),
      captionKeys: Object.freeze(['step_chain_radio', 'empty_axle_wind', 'fan_belt_chime']),
      mixChangeNote:
        'Highway cuts straight through the franchise office; cab radio catches rattling chains before Coil’s bay goes silent.',
    }),
    post_ending: Object.freeze({
      stop: 'post_ending',
      scoreTrackId: 'rust-twilight',
      ambientIds: Object.freeze(['amb_highway']),
      sfxIds: Object.freeze(['comm:sfx:rustborn-closing-knock']),
      voiceIds: Object.freeze(['voice:sunday:day12-making-room']),
      captionKeys: Object.freeze(['empty_axle_wind', 'closing_front_knock']),
      mixChangeNote:
        'Engine switched off at odometer 000000; folded garage canvas hushes as three knocks sound on the front door.',
    }),
  }),
  captions: RUSTBORN_CAPTIONS,
});

// ============================================================================
// Authored 25-Cell 65x45 Service Yard Map ("The rolling garage") — #330
// ============================================================================

interface RustbornCellSeed {
  readonly name: string;
  readonly surface: CampaignCellSurface;
  readonly elevation: number;
  readonly tags: readonly string[];
  readonly landmarkKind?: CampaignCellSpec['landmarkKind'];
  readonly props?: readonly CampaignCellPropSpec[];
}

const RUSTBORN_CELL_SEEDS: Readonly<Record<SurveyGridCoord, RustbornCellSeed>> = Object.freeze({
  A1: {
    name: 'Streaming Sand Verge West',
    surface: 'dirt',
    elevation: 0.26,
    tags: ['highway_verge', 'streaming_sand'],
  },
  B1: { name: 'Franchise Office Frontage', surface: 'street', elevation: 0.26, tags: ['franchise_office', 'visit_3'] },
  C1: {
    name: 'Open Highway Rear Wall',
    surface: 'street',
    elevation: 0.26,
    tags: ['tomorrows_work', 'open_back_wall', 'apron'],
    landmarkKind: 'junction',
    props: [{ type: 'highwayGantrySpan', u: 0.5, v: 0.2, yaw: 0 }],
  },
  D1: { name: 'Toll Plaza North Return', surface: 'street', elevation: 0.26, tags: ['toll_plaza', 'frontage_loop'] },
  E1: {
    name: 'Fast-Car Mail Pullout',
    surface: 'street',
    elevation: 0.26,
    tags: ['pullout_layby', 'wrong_signature', 'apron'],
  },

  A2: { name: 'Luggage Belt Sign Track', surface: 'dirt', elevation: 0.26, tags: ['belt_sign', 'windows'] },
  B2: {
    name: 'White Mirror-Board Office',
    surface: 'courtyard',
    elevation: 0.26,
    tags: ['white_boards', 'speed_match'],
    props: [{ type: 'vendingKioskRow', u: 0.14, v: 0.16, yaw: 0 }],
  },
  C2: {
    name: 'Passenger Door Briefing Speaker',
    surface: 'courtyard',
    elevation: 0.26,
    tags: ['departure_bay', 'flatbed', 'loose_speaker'],
    landmarkKind: 'junction',
  },
  D2: {
    name: 'Printed Street Sign Fork',
    surface: 'street',
    elevation: 0.26,
    tags: ['dual_street_signs', 'printed_address'],
    props: [{ type: 'cantileverSignMast', u: 0.85, v: 0.15, yaw: 0 }],
  },
  E2: {
    name: 'Neighbor Land-Train Pullout',
    surface: 'dirt',
    elevation: 0.26,
    tags: ['neighbor_vehicle', 'land_train'],
    props: [{ type: 'convoyWreckTruck', u: 0.86, v: 0.16, yaw: Math.PI * 0.5 }],
  },

  A3: {
    name: 'Developer Tray & West Shoulder',
    surface: 'dirt',
    elevation: 0.26,
    tags: ['developer_tray', 'wet_earth', 'apron'],
  },
  B3: {
    name: 'Lift & White Axle Sheet',
    surface: 'courtyard',
    elevation: 0.26,
    tags: ['roster_board', 'flatbed', 'wrong_axle'],
  },
  C3: {
    name: 'Twin-Flatbed Garage Floor',
    surface: 'courtyard',
    elevation: 0.26,
    tags: ['spawn', 'flatbed', 'visor_cupboard', 'apron'],
    landmarkKind: 'base',
    props: [{ type: 'fuelCanopyBay', u: 0.15, v: 0.15, yaw: 0 }],
  },
  D3: {
    name: 'Coil Side Door & Belt Rack',
    surface: 'courtyard',
    elevation: 0.26,
    tags: ['public_line', 'flatbed', 'coil_door'],
  },
  E3: { name: 'East Highway Service Apron', surface: 'street', elevation: 0.26, tags: ['service_apron', 'apron'] },

  A4: { name: 'Tarped Howitzer Flatbed', surface: 'dirt', elevation: 0.26, tags: ['neighbor_vehicle', 'howitzer'] },
  B4: { name: 'Frontage Camera Loop', surface: 'street', elevation: 0.26, tags: ['wheeled_backdrop', 'camera_rig'] },
  C4: { name: 'Sunday Rolling Kitchen Lane', surface: 'street', elevation: 0.26, tags: ['kitchen_lane', 'ramp_apron'] },
  D4: {
    name: 'Backdrop Curtain Drop Zone',
    surface: 'street',
    elevation: 0.26,
    tags: ['painted_horizon', 'garden_fence_curtain'],
  },
  E4: {
    name: 'Convoy Front Doors Lane',
    surface: 'street',
    elevation: 0.26,
    tags: ['minted_doors', 'burnt_sugar_stove'],
  },

  A5: {
    name: 'Ticket Booth & Brass Teeth',
    surface: 'courtyard',
    elevation: 0.26,
    tags: ['ticket_booth', 'brass_teeth', 'apron'],
    landmarkKind: 'scene',
    props: [{ type: 'highwayTollBooth', u: 0.14, v: 0.84, yaw: 0 }],
  },
  B5: {
    name: 'Two-Headed Cement Giraffe',
    surface: 'courtyard',
    elevation: 0.26,
    tags: ['cement_giraffe', 'tail_counterweight'],
  },
  C5: {
    name: 'Lowered Service Loading Ramps',
    surface: 'street',
    elevation: 0.26,
    tags: ['job_accept_spot', 'loading_ramps', 'apron'],
    landmarkKind: 'junction',
    props: [{ type: 'crosswalkSignalArch', u: 0.5, v: 0.5, yaw: 0 }],
  },
  D5: {
    name: 'Cement Camel & Horse Arch',
    surface: 'courtyard',
    elevation: 0.26,
    tags: ['cement_camel_horse', 'burnt_sugar_bend'],
  },
  E5: {
    name: 'Straw-Hatted Alligator Jaws',
    surface: 'courtyard',
    elevation: 0.26,
    tags: ['alligator_jaws', 'postman_keys_bag', 'apron'],
    landmarkKind: 'scene',
    props: [{ type: 'highwayLightPylon', u: 0.88, v: 0.86, yaw: 0 }],
  },
});

function buildRustbornCells(
  stop: RustbornHomeStopId,
  streetName?: string
): Readonly<Record<SurveyGridCoord, CampaignCellSpec>> {
  const streetTag = streetName?.trim() || 'Route 04';
  const rec: Record<string, CampaignCellSpec> = {};
  for (const coord of SURVEY_GRID_COORDS) {
    const seed = RUSTBORN_CELL_SEEDS[coord];
    let name = seed.name;
    if (stop === 'post_m7' && coord === 'D2') {
      name = `Printed Sign Fork (${streetTag})`;
    } else if (stop === 'post_m7' && coord === 'B3') {
      name = 'Lift & Rolled Empty Axle Sheet';
    } else if (stop === 'post_ending' && coord === 'D3') {
      name = 'Quiet Coil Side Door (Folded Wall)';
    }
    rec[coord] = Object.freeze({
      coord,
      name,
      surface: seed.surface,
      elevation: seed.elevation,
      buildable: false,
      noBuildReason: 'rolling_garage_service_yard',
      tags: Object.freeze([...seed.tags]),
      ...(seed.landmarkKind ? { landmarkKind: seed.landmarkKind } : {}),
      ...(seed.props ? { props: Object.freeze([...seed.props]) } : {}),
    });
  }
  return Object.freeze(rec) as Readonly<Record<SurveyGridCoord, CampaignCellSpec>>;
}

function buildRustbornLane(input: {
  readonly id: string;
  readonly name: string;
  readonly path: readonly SurveyGridCoord[];
  readonly width: number;
  readonly aprons?: readonly SurveyGridCoord[];
}) {
  return Object.freeze({
    id: input.id,
    name: input.name,
    cls: input.aprons ? ('arterial' as const) : ('track' as const),
    cells: Object.freeze([...input.path]),
    widthTiles: input.width,
    ...(input.aprons
      ? { vehicleLane: true, convoyApronCells: Object.freeze([...input.aprons]), minConvoyApronTiles: 4 }
      : {}),
  });
}

export const RUSTBORN_HOME_MAP_SPEC: CampaignMapSpec = Object.freeze({
  id: 'campaign_rustborn_home_rolling_garage',
  title: 'The rolling garage',
  districtTitle: 'Twin-flatbed scrap garage and service yard',
  location: 'Salt Highway Service Stop',
  seed: 35501,
  theme: 'rustbasin',
  footprint: Object.freeze({ widthTiles: 65, heightTiles: 45 }),
  outerWorld: Object.freeze({
    defaultStyle: 'offstage_road',
    north: 'offstage_road',
    east: 'offstage_road',
    west: 'offstage_road',
    south: 'slopes',
    slopeElevation: 1.5,
    cityElevation: 0.26,
    offstageDestinations: Object.freeze([
      Object.freeze({
        id: 'rb_west_salt_highway',
        name: 'West Salt Highway',
        edge: 'west',
        anchorCoord: 'A3',
        widthTiles: 4,
      }),
      Object.freeze({
        id: 'rb_east_franchise_road',
        name: 'East Franchise Highway',
        edge: 'east',
        anchorCoord: 'E3',
        widthTiles: 4,
      }),
      Object.freeze({
        id: 'rb_north_frontage_arterial',
        name: 'North Frontage Road',
        edge: 'north',
        anchorCoord: 'C1',
        widthTiles: 4,
      }),
    ]),
  }),
  cells: buildRustbornCells('post_m1'),
  closedBoundaries: Object.freeze([]),
  roads: Object.freeze([
    buildRustbornLane({
      id: 'rb-garage-center-highway',
      name: 'Twin-Flatbed Center Apron',
      path: ['C5', 'C4', 'C3', 'C2', 'C1'],
      width: 4,
      aprons: ['C5', 'C1'],
    }),
    buildRustbornLane({
      id: 'rb-animal-park-strip',
      name: 'Roadside Attraction Strip',
      path: ['A5', 'B5', 'C5', 'D5', 'E5'],
      width: 4,
      aprons: ['A5', 'E5'],
    }),
    buildRustbornLane({
      id: 'rb-frontage-photo-loop',
      name: 'Frontage Camera Loop',
      path: ['B4', 'C4', 'D4', 'E4', 'E3', 'E2', 'E1', 'D1', 'C1', 'B1', 'B2'],
      width: 4,
      aprons: ['B4', 'E1'],
    }),
    buildRustbornLane({
      id: 'rb-flatbed-cross-deck',
      name: 'Flatbed Service Crossway',
      path: ['A3', 'B3', 'C3', 'D3', 'E3'],
      width: 3,
    }),
  ]),
  crossings: Object.freeze([
    Object.freeze({
      id: 'rb-loading-ramp-west',
      name: 'West Loading Ramp Walk',
      kind: 'ramp',
      from: 'C4',
      to: 'B4',
      widthTiles: 3,
      publicWalkway: true,
      allowedClasses: RUSTBORN_YARD_CLASSES,
    }),
    Object.freeze({
      id: 'rb-franchise-arch-cut',
      name: 'Franchise Office Archway',
      kind: 'path',
      from: 'D2',
      to: 'E2',
      widthTiles: 3,
      publicWalkway: true,
      allowedClasses: RUSTBORN_YARD_CLASSES,
    }),
  ]),
  starterIncome: Object.freeze([]),
  factionSpawns: Object.freeze([
    Object.freeze({
      id: 'rustborn-garage-bay',
      team: 0,
      faction: 'rustborn',
      role: 'player',
      coord: 'C3',
      facingYaw: 0,
      movementClasses: RUSTBORN_YARD_CLASSES,
    }),
  ]),
  accessTargets: Object.freeze([
    Object.freeze({
      id: 'rb-target-speaker',
      name: 'Passenger Briefing Speaker',
      kind: 'exit',
      coord: 'C2',
      mandatory: true,
      requiredMovementClasses: RUSTBORN_YARD_CLASSES,
    }),
    Object.freeze({
      id: 'rb-target-ramps',
      name: 'Lowered Loading Ramps',
      kind: 'objective',
      coord: 'C5',
      mandatory: true,
      requiredMovementClasses: RUSTBORN_YARD_CLASSES,
    }),
    Object.freeze({
      id: 'rb-target-axle-lift',
      name: 'Wrong Axle on White Sheet',
      kind: 'objective',
      coord: 'B3',
      mandatory: true,
      requiredMovementClasses: RUSTBORN_YARD_CLASSES,
    }),
    Object.freeze({
      id: 'rb-target-coil-door',
      name: 'Coil Side Door',
      kind: 'objective',
      coord: 'D3',
      mandatory: true,
      requiredMovementClasses: RUSTBORN_YARD_CLASSES,
    }),
    Object.freeze({
      id: 'rb-target-ticket-booth',
      name: 'Brass Teeth Ticket Booth',
      kind: 'objective',
      coord: 'A5',
      mandatory: true,
      requiredMovementClasses: RUSTBORN_YARD_CLASSES,
    }),
    Object.freeze({
      id: 'rb-target-giraffe',
      name: 'Two-Headed Cement Giraffe',
      kind: 'objective',
      coord: 'B5',
      mandatory: true,
      requiredMovementClasses: RUSTBORN_YARD_CLASSES,
    }),
    Object.freeze({
      id: 'rb-target-camel-horse',
      name: 'Cement Camel & Horse Arch',
      kind: 'objective',
      coord: 'D5',
      mandatory: true,
      requiredMovementClasses: RUSTBORN_YARD_CLASSES,
    }),
    Object.freeze({
      id: 'rb-target-alligator',
      name: 'Straw-Hatted Alligator Jaws',
      kind: 'objective',
      coord: 'E5',
      mandatory: true,
      requiredMovementClasses: RUSTBORN_YARD_CLASSES,
    }),
    Object.freeze({
      id: 'rb-target-white-boards',
      name: 'White Mirror-Board Office',
      kind: 'objective',
      coord: 'B2',
      mandatory: true,
      requiredMovementClasses: RUSTBORN_YARD_CLASSES,
    }),
    Object.freeze({
      id: 'rb-target-curtain-drop',
      name: 'Backdrop Curtain Drop',
      kind: 'objective',
      coord: 'D4',
      mandatory: true,
      requiredMovementClasses: RUSTBORN_YARD_CLASSES,
    }),
    Object.freeze({
      id: 'rb-target-convoy-doors',
      name: 'Convoy Front Doors Lane',
      kind: 'objective',
      coord: 'E4',
      mandatory: true,
      requiredMovementClasses: RUSTBORN_YARD_CLASSES,
    }),
    Object.freeze({
      id: 'rb-target-pullout',
      name: 'Fast-Car Mail Pullout',
      kind: 'side_job',
      coord: 'E1',
      mandatory: false,
      requiredMovementClasses: RUSTBORN_YARD_CLASSES,
    }),
  ]),
  minWalkwayWidthTiles: 2,
});

export function buildRustbornHomeMapForStop(stop: RustbornHomeStopId, streetName?: string): CampaignMapSpec {
  const street = streetName?.trim() || 'Route 04';
  const subtitleByStop: Readonly<Record<RustbornHomeStopId, string>> = {
    post_m1: 'Roadside cement animals attraction',
    post_m4: 'Sun-bleached toll plaza & frontage loop',
    post_m7: `Road through franchise office (${street})`,
    post_ending: 'Stopped post-Fracture garage — wall folded back',
  };
  return Object.freeze({
    ...RUSTBORN_HOME_MAP_SPEC,
    id: `${RUSTBORN_HOME_MAP_SPEC.id}_${stop}`,
    districtTitle: `${RUSTBORN_HOME_MAP_SPEC.districtTitle} · ${subtitleByStop[stop]}`,
    cells: buildRustbornCells(stop, street),
  });
}

export function loadRustbornHomeMap(
  stop: RustbornHomeStopId = 'post_m1',
  options: CampaignMapLoadOptions & { readonly streetName?: string } = {}
): { readonly map: CampaignGameMap; readonly validation: CampaignMapValidationResult } {
  const map = loadCampaignMap(buildRustbornHomeMapForStop(stop, options.streetName), { strict: true, ...options });
  return Object.freeze({ map, validation: validateCampaignMapLayout(map) });
}

// ============================================================================
// Carry-Forward State (Souvenir Ticket, Property Portrait, Printed Address)
// & Strict Coil Missing-At-Departure Continuity Invariant
// ============================================================================

export function resolvePrintedStreetAddressName(
  profile: CampaignCommandProfileRecord,
  overrideStreetName?: string
): {
  readonly streetName: string;
  readonly isCustomMintedName: boolean;
  readonly source: 'rustborn_07_salvaged_type' | 'default_route_04';
} {
  const raw =
    overrideStreetName ??
    (typeof profile.localStoryFlags['rustborn.street_name'] === 'string'
      ? (profile.localStoryFlags['rustborn.street_name'] as string)
      : typeof profile.localStoryFlags['rustborn-07.street_name'] === 'string'
        ? (profile.localStoryFlags['rustborn-07.street_name'] as string)
        : typeof profile.localStoryFlags['rb-07-custom-street'] === 'string'
          ? (profile.localStoryFlags['rb-07-custom-street'] as string)
          : profile.localStoryFlags['rb-07-custom-street'] === true
            ? 'NO END'
            : undefined);

  const trimmed = raw?.trim();
  if (trimmed && trimmed !== 'Route 04') {
    return Object.freeze({ streetName: trimmed, isCustomMintedName: true, source: 'rustborn_07_salvaged_type' });
  }
  return Object.freeze({ streetName: 'Route 04', isCustomMintedName: false, source: 'default_route_04' });
}

function inferRustbornStop(profile: CampaignCommandProfileRecord): RustbornHomeStopId {
  if (profile.endingCompleted) return 'post_ending';
  if (profile.completedMissionIds.includes('rustborn-07')) return 'post_m7';
  if (profile.completedMissionIds.includes('rustborn-04')) return 'post_m4';
  return 'post_m1';
}

export function resolveRustbornCoilInvariant(
  profile: CampaignCommandProfileRecord,
  stop: RustbornHomeStopId,
  atPostM7Departure = false
): RustbornCoilDepartureInvariant {
  const v3Rec = profile.homeVisitRecords['rustborn-visit-3'];
  const pastVisit3OrDeparting =
    stop === 'post_ending' ||
    atPostM7Departure ||
    v3Rec.state === 'completed' ||
    v3Rec.state === 'declined' ||
    profile.completedMissionIds.includes('rustborn-08') ||
    profile.localStoryFlags['rustborn.coil_departed'] === true;

  if (pastVisit3OrDeparting) {
    return Object.freeze({
      coilPresentInGarage: false,
      coilMissingAtDeparture: true,
      coilDoorState: 'quiet_empty',
      garageWallFoldedBack: true,
      axleSheetRolledEmpty: true,
      invariantSatisfied: true,
    });
  }
  return Object.freeze({
    coilPresentInGarage: true,
    coilMissingAtDeparture: false,
    coilDoorState: 'open_to_coil',
    garageWallFoldedBack: false,
    axleSheetRolledEmpty: false,
    invariantSatisfied: true,
  });
}

export function resolveRustbornCarryForward(
  profile: CampaignCommandProfileRecord,
  options?: {
    readonly stop?: RustbornHomeStopId;
    readonly streetName?: string;
    readonly atPostM7Departure?: boolean;
    readonly portraitOutcomeKind?: RustbornPortraitOutcomeKind | null;
  }
): RustbornHomeCarryForwardLedger {
  const stop = options?.stop ?? inferRustbornStop(profile);
  const v1 = profile.homeVisitRecords['rustborn-visit-1'];
  const v2 = profile.homeVisitRecords['rustborn-visit-2'];
  const v3 = profile.homeVisitRecords['rustborn-visit-3'];
  const flags = profile.localStoryFlags;
  const favorLedger = readCommandHomeFavorLedger(profile);

  const ticketsCarried = v1.state === 'completed' || flags['rustborn.turnout_tickets_held'] === true;
  const mirrorHouse = v1.choiceId === 'four-teeth-full-dive' || flags['rustborn.mirror_house_hung'] === true;

  const stationaryRate = v2.choiceId === 'stationary-tax-print' || flags['rustborn.stationary_tax_rate'] === true;
  const blurredSalon = v2.choiceId === 'blurred-spin-salon' || flags['rustborn.spin_salon_blur'] === true;
  const portraitOutcomeKind: RustbornPortraitOutcomeKind | null =
    options?.portraitOutcomeKind !== undefined
      ? options.portraitOutcomeKind
      : blurredSalon
        ? 'blurred_spin_salon'
        : stationaryRate
          ? flags['rustborn.garden_fence_curtain_used'] === true
            ? 'garden_fence_slowdown'
            : 'horizon_match'
          : null;

  const addr = resolvePrintedStreetAddressName(profile, options?.streetName);
  const streetProved = v3.state === 'completed' || flags['rustborn.street_coin_proved'] === true;
  const collectorJoined =
    v3.choiceId === 'pullout-wrong-signature' || flags['rustborn.collector_joined_school'] === true;
  const childrenGotSweets = v3.choiceId === 'renumber-family-front' || (streetProved && !collectorJoined);
  const coilDeparture = resolveRustbornCoilInvariant(profile, stop, Boolean(options?.atPostM7Departure));

  return Object.freeze({
    commandId: 'rustborn',
    souvenirTicket: Object.freeze({
      carried: ticketsCarried,
      skipsTurnoutWaitInM2: ticketsCarried,
      mirrorHouseTagSwinging: mirrorHouse,
      postmanKeysInspected: mirrorHouse ? 111 : 0,
      choiceId: v1.choiceId,
      targetMissionId: 'rustborn-02',
    }),
    propertyPortrait: Object.freeze({
      carried: stationaryRate || blurredSalon,
      outcomeKind: portraitOutcomeKind,
      stationaryBuildingRateActive: stationaryRate,
      skipsClaimsTentInM5: stationaryRate,
      spinSalonDateMarkedOnCalendar: blurredSalon,
      radioCriticSavagesShow: blurredSalon,
      choiceId: v2.choiceId,
      missedVisitVoiceCueId: v2.state === 'declined' ? 'voice:coil:optional-missed-visit-bark' : null,
      targetMissionId: 'rustborn-05',
    }),
    printedStreetAddress: Object.freeze({
      streetName: addr.streetName,
      isCustomMintedName: addr.isCustomMintedName,
      source: addr.source,
      streetProvedByBookkeeperCoin: streetProved,
      childrenGotSweets,
      debtCollectorJoinedSchool: collectorJoined,
      inkedOnTravelingOfficeAndKiteSoil:
        profile.completedMissionIds.includes('rustborn-07') || profile.endingCompleted || streetProved,
      targetMissionIds: Object.freeze(['rustborn-08', 'the-fracture-last-lift'] as const),
    }),
    coilDeparture,
    favorLedger,
  });
}

export function resolveRustbornGarageStop(
  profile: CampaignCommandProfileRecord,
  options?: {
    readonly stop?: RustbornHomeStopId;
    readonly motionMode?: RustbornGarageMotionMode;
    readonly streetName?: string;
    readonly atPostM7Departure?: boolean;
  }
): RustbornGarageStopSnapshot {
  const stop = options?.stop ?? inferRustbornStop(profile);
  const motionMode: RustbornGarageMotionMode = options?.motionMode ?? 'stopped_ramps_lowered';
  const carryForward = resolveRustbornCarryForward(profile, {
    stop,
    streetName: options?.streetName,
    atPostM7Departure: options?.atPostM7Departure,
  });
  const audio = RUSTBORN_HOME_ART_AND_AUDIO.audioByStop[stop];
  const captions = Object.freeze(audio.captionKeys.map((k) => RUSTBORN_CAPTIONS[k]));
  const archivedReplayVisits = (['rustborn-visit-1', 'rustborn-visit-2', 'rustborn-visit-3'] as const).filter((vid) => {
    const rec = profile.homeVisitRecords[vid];
    return rec.state === 'completed' || rec.state === 'declined';
  });

  const roadByStop: Readonly<
    Record<
      RustbornHomeStopId,
      {
        readonly heading: string;
        readonly afterMission: CampaignMissionId | null;
        readonly visitId: CampaignHomeVisitId | null;
        readonly backdrop: RustbornRoadBackdropId;
        readonly roadNote: string;
        readonly quoteCredits: number | null;
      }
    >
  > = {
    post_m1: {
      heading: 'After Cash on collection · The mile of teeth',
      afterMission: 'rustborn-01',
      visitId: 'rustborn-visit-1',
      backdrop: 'roadside_cement_animals',
      roadNote: 'Stopped beside a row of ghastly cracked cement animals from a roadside attraction.',
      quoteCredits: 420,
    },
    post_m4: {
      heading: 'After The free span · Legal tender',
      afterMission: 'rustborn-04',
      visitId: 'rustborn-visit-2',
      backdrop: 'toll_plaza_frontage',
      roadNote: 'Stopped beside a sun-bleached toll plaza and a photographer’s wheeled slit-scan camera.',
      quoteCredits: 295,
    },
    post_m7: {
      heading: 'After No fixed address · The first delivery',
      afterMission: 'rustborn-07',
      visitId: 'rustborn-visit-3',
      backdrop: 'franchise_office_street',
      roadNote: `Stopped on ${carryForward.printedStreetAddress.streetName}, running straight through the office that sold the franchise.`,
      quoteCredits: carryForward.coilDeparture.axleSheetRolledEmpty ? null : 140,
    },
    post_ending: {
      heading: 'After the Fracture · First knock in eighty-four years',
      afterMission: 'rustborn-09',
      visitId: null,
      backdrop: 'post_fracture_stopped_road',
      roadNote: `Stopped on the orbital slab highway; Kite topsoil arrives addressed to ${carryForward.printedStreetAddress.streetName}.`,
      quoteCredits: null,
    },
  };

  const info = roadByStop[stop];
  const axleRolled = carryForward.coilDeparture.axleSheetRolledEmpty;
  const axleLift: RustbornAxleLiftState = Object.freeze({
    wrongAxleOnLift: !axleRolled,
    sheetState: axleRolled ? 'rolled_tight_empty' : 'laid_out_on_white_sheet',
    matchingOldWeldCount: 3,
    quotationCredits: info.quoteCredits,
    quoteNote: axleRolled
      ? 'The white axle sheet lies rolled tight around a long empty space on the lift; Coil is gone.'
      : `Wrong axle laid on white sheet (three matching old welds); quotation for the correct part fell to ${info.quoteCredits} credits today.`,
  });

  let epilogueSummary: string | null = null;
  if (stop === 'post_ending') {
    const liftOption = profile.lastFreightCard?.optionId;
    const soilPart =
      liftOption === 'rustborn-lift-kitchen'
        ? `Scrapjack and Sunday spread Kite’s black soil (addressed to ${carryForward.printedStreetAddress.streetName}) in a baking tray.`
        : `Scrapjack plants half of Kite’s black soil (addressed to ${carryForward.printedStreetAddress.streetName}) in a hubcap and puts the rest on the return truck to Sunday.`;
    epilogueSummary = `${soilPart} The kitchen’s odometer turns through a long row of zeroes, the engine shuts off, and someone knocks on the front door for the first time in eighty-four years.`;
  }

  return Object.freeze({
    stop,
    heading: info.heading,
    unlockedAfterMissionId: info.afterMission,
    visitId: info.visitId,
    postEnding: stop === 'post_ending',
    roadBackdrop: info.backdrop,
    surroundingRoadNote: info.roadNote,
    motionMode,
    flatbedPlayCoords: FLATBED_INTERIOR_COORDS,
    loadingRampsLowered: motionMode === 'stopped_ramps_lowered',
    beltRoadSignLooping: stop !== 'post_ending',
    axleLift,
    coilDeparture: carryForward.coilDeparture,
    audio,
    captions,
    odometerReading:
      stop === 'post_ending' ? '000000' : stop === 'post_m7' ? '999994' : stop === 'post_m4' ? '998412' : '997105',
    frontDoorKnockAfter84Years: stop === 'post_ending',
    epilogueSummary,
    archivedReplayVisits: Object.freeze(archivedReplayVisits),
    carryForward,
  });
}

// ============================================================================
// Playable Rehearsal Runners for All Three Rustborn Optional Assignments
// ============================================================================

function finishRustbornOuting(args: {
  readonly session: CampaignHomeSession;
  readonly baseStore: CampaignProfileStore;
  readonly leadUnitId: number;
  readonly actions: ReadonlyArray<{ readonly stepId: string; readonly actorId: number }>;
  readonly choiceId: string;
  readonly ts: string;
}): {
  readonly commitResult: CampaignHomeCommitResult;
  readonly departResult: CampaignHomeDepartResult | null;
  readonly store: CampaignProfileStore;
  readonly profile: CampaignCommandProfileRecord;
} {
  const { session, baseStore, leadUnitId, actions, choiceId, ts } = args;
  session.moveUnitToZone(leadUnitId, 'job_accept_spot');
  session.acceptOuting(leadUnitId);
  for (const act of actions) {
    session.performOutingStep(act.stepId, act.actorId);
  }
  session.stageOutingOutcome(choiceId);
  const commitResult = session.returnAndCommitOuting(baseStore, ts);
  const departResult =
    session.mode === 'live' ? session.departToNextMission(commitResult.store, { timestampIso: ts }) : null;
  const store = departResult?.store ?? commitResult.store;
  return { commitResult, departResult, store, profile: store.commands.rustborn };
}

function seedRustbornStoreToMission(
  targetIdx: CampaignMissionIndex,
  extraFlags?: Readonly<Record<string, boolean | string | number>>
): CampaignProfileStore {
  let store = createFreshCampaignProfileStore('2026-11-02T08:00:00.000Z');
  for (let i = 1; i <= targetIdx; i++) {
    const idx = i as CampaignMissionIndex;
    store = recordMissionVictory(store, {
      missionId: makeMissionId('rustborn', idx),
      difficulty: 'standard',
      durationSec: 340 + idx * 28,
      storyFlags: idx === targetIdx ? extraFlags : undefined,
      timestampIso: `2026-11-02T09:0${idx}:00.000Z`,
    }).store;
  }
  return store;
}

export interface RehearseRustbornMileOfTeethOptions {
  readonly store?: CampaignProfileStore;
  readonly teethRaised?: 3 | 4;
  readonly parkRigUnderGiraffeTail?: boolean;
  readonly decline?: boolean;
  readonly archiveReplay?: boolean;
  readonly timestampIso?: string;
}

export interface RustbornMileOfTeethResult {
  readonly visitId: 'rustborn-visit-1';
  readonly store: CampaignProfileStore;
  readonly session: CampaignHomeSession;
  readonly rehearsalReport: CampaignRehearsalReport;
  readonly commitResult: CampaignHomeCommitResult | null;
  readonly departResult: CampaignHomeDepartResult | null;
  readonly nextMissionPlan: CampaignNextMissionLaunchPlan | null;
  readonly giraffeSecondHeadLowered: boolean;
  readonly teethRaised: 0 | 3 | 4;
  readonly souvenirTicketsCarried: boolean;
  readonly mirrorHouseTagSwinging: boolean;
  readonly postmanKeysCount: 0 | 111;
  readonly borrowedTowRigLeakedToM2: boolean;
  readonly choiceId: string | null;
  readonly declined: boolean;
  readonly wasArchiveReplay: boolean;
  readonly mission2Favors: readonly CampaignHomeFavorEffect[];
}

export function rehearseRustbornMileOfTeeth(
  options: RehearseRustbornMileOfTeethOptions = {}
): RustbornMileOfTeethResult {
  const baseStore = options.store ?? seedRustbornStoreToMission(1);
  const ts = options.timestampIso ?? '2026-11-02T10:15:00.000Z';
  const teeth = options.teethRaised ?? 4;
  const lowerGiraffe = options.parkRigUnderGiraffeTail !== false;
  const choiceId = teeth === 4 ? 'four-teeth-full-dive' : 'three-teeth-tow-hook';

  const session = openHomeSessionFromStore(baseStore, 'rustborn', 'rustborn-visit-1', {
    mode: options.archiveReplay ? 'archive_replay' : undefined,
  });
  const [tech, towRig] = session.getUnits();

  const units: readonly CampaignRehearsalDetachmentUnit[] = [
    {
      id: 511,
      type: 'scout',
      label: 'Empty Technical',
      movementClass: 'wheeled',
      coord: 'C5',
      hp: 130,
      borrowed: false,
    },
    {
      id: 512,
      type: 'towrig',
      label: 'Visit Heavy Tow-Rig',
      movementClass: 'tracked',
      coord: 'C5',
      hp: 220,
      borrowed: true,
    },
  ];

  const steps: CampaignRehearsalStep[] = [
    // Audit Chapter 1 roster rule: borrowed Tow-Rig must stay denied for production
    { simTick: 2, kind: 'production.request', payload: { category: 'unit', itemId: 'towrig' } },
  ];
  let tick = 5;
  if (lowerGiraffe) {
    steps.push({
      simTick: tick,
      kind: 'unit.move',
      payload: { unitId: 512, coord: 'B5', witnessDiscoveryId: 'giraffe-tail-risen' },
    });
    tick += 4;
  }
  steps.push(
    { simTick: tick, kind: 'unit.move', payload: { unitId: 511, coord: 'B5' } },
    {
      simTick: tick + 4,
      kind: 'unit.move',
      payload: { unitId: 511, coord: 'D5', witnessDiscoveryId: 'camel-and-horse-cleared' },
    },
    {
      simTick: tick + 8,
      kind: 'unit.move',
      payload: { unitId: 511, coord: 'A5', witnessDiscoveryId: 'brass-teeth-raised' },
    },
    {
      simTick: tick + 12,
      kind: 'unit.move',
      payload: { unitId: 511, coord: 'E5', witnessDiscoveryId: 'alligator-jaws-opened' },
    },
    { simTick: tick + 14, kind: 'parcel.pickup', payload: { parcelId: 'garage-visor-keys', unitId: 511 } }
  );
  if (teeth === 4) {
    steps.push(
      { simTick: tick + 16, kind: 'parcel.pickup', payload: { parcelId: 'postman-111-house-keys', unitId: 512 } },
      {
        simTick: tick + 20,
        kind: 'unit.move',
        payload: { unitId: 512, coord: 'D3', witnessDiscoveryId: 'coil-house-tag-selected' },
      },
      { simTick: tick + 22, kind: 'parcel.deliver', payload: { parcelId: 'postman-111-house-keys', coord: 'D3' } }
    );
  }
  steps.push(
    { simTick: tick + 24, kind: 'unit.move', payload: { unitId: 511, coord: 'C3' } },
    { simTick: tick + 26, kind: 'parcel.deliver', payload: { parcelId: 'garage-visor-keys', coord: 'C3' } },
    { simTick: tick + 28, kind: 'trigger.fire', payload: { triggerId: 'mile-of-teeth-done' } }
  );

  const scenario: CampaignScenarioRuntimeDef = {
    id: 'rustborn-visit-1:mile-of-teeth',
    title: 'The mile of teeth',
    commandId: 'rustborn',
    objectives: [
      {
        id: 'rb-v1:tip-giraffe',
        title: 'Park Tow-Rig behind the two-headed giraffe so the Technical sees one set of arrows',
        priority: 'primary',
        kind: 'reach',
        targetCoords: ['B5'],
        completeWhen: { kind: 'discovery', discoveryId: 'giraffe-tail-risen' },
      },
      {
        id: 'rb-v1:retrieve-garage-keys',
        title: 'Clear camel and horse to raise brass teeth and retrieve garage keys from the straw-hatted alligator',
        priority: 'primary',
        kind: 'deliver',
        targetCoords: ['D5', 'A5', 'E5', 'C3'],
        prerequisites: ['rb-v1:tip-giraffe'],
        completeWhen: { kind: 'flag_equals', flag: 'garage_keys_returned', value: true },
      },
    ],
    discoveries: [
      {
        id: 'giraffe-tail-risen',
        coord: 'B5',
        title: 'Giraffe second head lowered',
        summary: 'Parking the Rig under the tail leaves one clear set of arrows.',
      },
      {
        id: 'camel-and-horse-cleared',
        coord: 'D5',
        title: 'Camel & horse cleared',
        summary: 'Each animal raises another brass tooth at the ticket booth.',
      },
      {
        id: 'brass-teeth-raised',
        coord: 'A5',
        title: 'Brass teeth in booth',
        summary: `${teeth} brass teeth stand up to open the alligator exit jaws.`,
      },
      {
        id: 'alligator-jaws-opened',
        coord: 'E5',
        title: 'Alligator jaws open',
        summary: 'Three teeth fit the tow hook; four admit the whole car and postman’s bag of 111 keys.',
      },
      {
        id: 'coil-house-tag-selected',
        coord: 'D3',
        title: 'House key before the kitchen',
        summary: 'Coil picks out the metal house tag from before Sunday and hangs it on the mirror.',
      },
    ],
    triggers: [
      {
        id: 'mile-of-teeth-done',
        actions: [{ kind: 'set_flag', flag: 'garage_keys_returned', value: true }],
      },
    ],
    checkpoints: [
      {
        id: 'rustborn-visit-1:cp:animal-park',
        label: 'Before entering cement animal park',
        beforeIrreversibleEventId: 'rustborn-visit-1:evt:keys-recovered',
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
    id: `rehearsal-rustborn-v1-${teeth}-teeth`,
    commandId: 'rustborn',
    homeVisitId: 'rustborn-visit-1',
    mapSpec: buildRustbornHomeMapForStop('post_m1'),
    scenario,
    seed: 35511,
    forcePreset: { preset: 'custom', label: 'Technical + Borrowed Tow-Rig', units, credits: 0, alloy: 0 },
    parcels: [
      { id: 'garage-visor-keys', name: 'Garage visor cupboard keys', coord: 'E5', mandatory: true },
      { id: 'postman-111-house-keys', name: 'Postman bag of 111 house-tagged keys', coord: 'E5', mandatory: false },
    ],
    steps,
    totalTicks: tick + 34,
  });

  if (options.decline && session.mode === 'live') {
    const departResult = session.departToNextMission(baseStore, { timestampIso: ts });
    return Object.freeze({
      visitId: 'rustborn-visit-1',
      store: departResult.store,
      session,
      rehearsalReport,
      commitResult: null,
      departResult,
      nextMissionPlan: departResult.nextMissionPlan,
      giraffeSecondHeadLowered: false,
      teethRaised: 0,
      souvenirTicketsCarried: false,
      mirrorHouseTagSwinging: false,
      postmanKeysCount: 0,
      borrowedTowRigLeakedToM2: Boolean(departResult.nextMissionPlan?.chapterPlans.units.includes('towrig')),
      choiceId: null,
      declined: true,
      wasArchiveReplay: false,
      mission2Favors: getHomeFavorsForMission(departResult.profile, 'rustborn-02'),
    });
  }

  const done = finishRustbornOuting({
    session,
    baseStore,
    leadUnitId: tech.id,
    actions: [
      { stepId: 'tip-giraffe-tail', actorId: towRig.id },
      { stepId: 'clear-four-animals', actorId: tech.id },
    ],
    choiceId,
    ts,
  });
  const { commitResult, departResult, store: finalStore, profile: finalProfile } = done;

  return Object.freeze({
    visitId: 'rustborn-visit-1',
    store: finalStore,
    session,
    rehearsalReport,
    commitResult,
    departResult,
    nextMissionPlan: departResult?.nextMissionPlan ?? null,
    giraffeSecondHeadLowered: lowerGiraffe,
    teethRaised: teeth,
    souvenirTicketsCarried: true,
    mirrorHouseTagSwinging: teeth === 4,
    postmanKeysCount: teeth === 4 ? 111 : 0,
    borrowedTowRigLeakedToM2: Boolean(departResult?.nextMissionPlan?.chapterPlans.units.includes('towrig')),
    choiceId,
    declined: false,
    wasArchiveReplay: commitResult.wasArchiveReplay,
    mission2Favors: getHomeFavorsForMission(finalProfile, 'rustborn-02'),
  });
}

export interface RehearseRustbornLegalTenderOptions {
  readonly store?: CampaignProfileStore;
  readonly photoOutcome?: RustbornPortraitOutcomeKind;
  readonly decline?: boolean;
  readonly archiveReplay?: boolean;
  readonly timestampIso?: string;
}

export interface RustbornLegalTenderResult {
  readonly visitId: 'rustborn-visit-2';
  readonly store: CampaignProfileStore;
  readonly session: CampaignHomeSession;
  readonly rehearsalReport: CampaignRehearsalReport;
  readonly commitResult: CampaignHomeCommitResult | null;
  readonly departResult: CampaignHomeDepartResult | null;
  readonly nextMissionPlan: CampaignNextMissionLaunchPlan | null;
  readonly photoOutcome: RustbornPortraitOutcomeKind | null;
  readonly projectedPreviewAvoidedReflexTest: true;
  readonly gardenFenceMadeSundaySlowDown: boolean;
  readonly stationaryBuildingRateWon: boolean;
  readonly spinSalonCriticScheduled: boolean;
  readonly missedVisitCoilBarkCueId: 'voice:coil:optional-missed-visit-bark' | null;
  readonly choiceId: string | null;
  readonly declined: boolean;
  readonly wasArchiveReplay: boolean;
  readonly mission5Favors: readonly CampaignHomeFavorEffect[];
}

export function rehearseRustbornLegalTender(
  options: RehearseRustbornLegalTenderOptions = {}
): RustbornLegalTenderResult {
  const baseStore = options.store ?? seedRustbornStoreToMission(4);
  const ts = options.timestampIso ?? '2026-11-05T14:15:00.000Z';
  const outcome = options.photoOutcome ?? 'garden_fence_slowdown';
  const choiceId = outcome === 'blurred_spin_salon' ? 'blurred-spin-salon' : 'stationary-tax-print';

  const session = openHomeSessionFromStore(baseStore, 'rustborn', 'rustborn-visit-2', {
    mode: options.archiveReplay ? 'archive_replay' : undefined,
  });
  const [rig, platformGunner, boardGunner] = session.getUnits();

  const units: readonly CampaignRehearsalDetachmentUnit[] = [
    {
      id: 521,
      type: 'towrig',
      label: 'Tow-Rig Backdrop Hauler',
      movementClass: 'tracked',
      coord: 'B4',
      hp: 220,
      borrowed: false,
    },
    {
      id: 522,
      type: 'droid',
      label: 'Platform Gunner',
      movementClass: 'infantry',
      coord: 'C4',
      hp: 105,
      borrowed: false,
    },
    {
      id: 523,
      type: 'droid',
      label: 'Mirror-Board Gunner',
      movementClass: 'infantry',
      coord: 'B2',
      hp: 105,
      borrowed: false,
    },
  ];

  const curtainDiscovery =
    outcome === 'garden_fence_slowdown'
      ? 'garden-fence-curtain-dropped'
      : outcome === 'horizon_match'
        ? 'painted-horizon-matched'
        : 'blurred-spin-salon-shot';

  const steps: CampaignRehearsalStep[] = [
    { simTick: 2, kind: 'parcel.pickup', payload: { parcelId: 'wheeled-backdrop-rig', unitId: 521 } },
    {
      simTick: 5,
      kind: 'unit.move',
      payload: { unitId: 523, coord: 'B2', witnessDiscoveryId: 'white-board-mirror-flash' },
    },
    { simTick: 9, kind: 'unit.move', payload: { unitId: 521, coord: 'C4' } },
    { simTick: 12, kind: 'unit.move', payload: { unitId: 522, coord: 'D4', witnessDiscoveryId: curtainDiscovery } },
    { simTick: 15, kind: 'unit.move', payload: { unitId: 521, coord: 'D4' } },
    { simTick: 18, kind: 'parcel.deliver', payload: { parcelId: 'wheeled-backdrop-rig', coord: 'A3' } },
    {
      simTick: 20,
      kind: 'unit.move',
      payload: { unitId: 522, coord: 'A3', witnessDiscoveryId: 'developer-tray-wet-earth' },
    },
    { simTick: 22, kind: 'trigger.fire', payload: { triggerId: 'legal-tender-developed' } },
  ];

  const scenario: CampaignScenarioRuntimeDef = {
    id: 'rustborn-visit-2:legal-tender',
    title: 'Legal tender',
    commandId: 'rustborn',
    objectives: [
      {
        id: 'rb-v2:match-speed',
        title: 'Flash the empty white board in the driver’s mirror so the wheeled backdrop paces Sunday',
        priority: 'primary',
        kind: 'reach',
        targetCoords: ['B2', 'B4'],
        completeWhen: { kind: 'discovery', discoveryId: 'white-board-mirror-flash' },
      },
      {
        id: 'rb-v2:expose-strip',
        title: 'Drop the horizon or flipped garden-fence curtain and develop the property portrait',
        priority: 'primary',
        kind: 'deliver',
        targetCoords: ['D4', 'A3'],
        prerequisites: ['rb-v2:match-speed'],
        completeWhen: { kind: 'flag_equals', flag: 'property_portrait_developed', value: true },
      },
    ],
    discoveries: [
      {
        id: 'white-board-mirror-flash',
        coord: 'B2',
        title: 'Mirror speed-match preview',
        summary: 'Projected preview matches Sunday’s rolling speed without a reflex test.',
      },
      {
        id: 'painted-horizon-matched',
        coord: 'D4',
        title: 'Painted horizon & illegal fruit',
        summary: 'Tree with illegal fruit and three apartment blocks stand perfectly still beside Sunday.',
      },
      {
        id: 'garden-fence-curtain-dropped',
        coord: 'D4',
        title: 'Flipped garden-fence curtain',
        summary: 'Sunday recognizes where she grew up and slows down of her own accord.',
      },
      {
        id: 'blurred-spin-salon-shot',
        coord: 'D4',
        title: 'Motion-blurred Spin Salon frame',
        summary: 'Photographer buys the blur for the Spin Salon and marks the exhibition date.',
      },
      {
        id: 'developer-tray-wet-earth',
        coord: 'A3',
        title: 'Developer tray scent',
        summary: 'Developer smells of the wet earth under the houses.',
      },
    ],
    triggers: [
      {
        id: 'legal-tender-developed',
        actions: [{ kind: 'set_flag', flag: 'property_portrait_developed', value: true }],
      },
    ],
    checkpoints: [
      {
        id: 'rustborn-visit-2:cp:frontage-loop',
        label: 'Before second lap curtain drop',
        beforeIrreversibleEventId: 'rustborn-visit-2:evt:film-developed',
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
    id: `rehearsal-rustborn-v2-${outcome}`,
    commandId: 'rustborn',
    homeVisitId: 'rustborn-visit-2',
    mapSpec: buildRustbornHomeMapForStop('post_m4'),
    scenario,
    seed: 35521,
    forcePreset: { preset: 'custom', label: 'Tow-Rig + Two Gunners', units, credits: 0, alloy: 0 },
    parcels: [
      { id: 'wheeled-backdrop-rig', name: 'Photographer wheeled slit-scan backdrop', coord: 'B4', mandatory: true },
    ],
    steps,
    totalTicks: 28,
  });

  if (options.decline && session.mode === 'live') {
    const departResult = session.departToNextMission(baseStore, { timestampIso: ts });
    return Object.freeze({
      visitId: 'rustborn-visit-2',
      store: departResult.store,
      session,
      rehearsalReport,
      commitResult: null,
      departResult,
      nextMissionPlan: departResult.nextMissionPlan,
      photoOutcome: null,
      projectedPreviewAvoidedReflexTest: true,
      gardenFenceMadeSundaySlowDown: false,
      stationaryBuildingRateWon: false,
      spinSalonCriticScheduled: false,
      missedVisitCoilBarkCueId: 'voice:coil:optional-missed-visit-bark',
      choiceId: null,
      declined: true,
      wasArchiveReplay: false,
      mission5Favors: getHomeFavorsForMission(departResult.profile, 'rustborn-05'),
    });
  }

  const done = finishRustbornOuting({
    session,
    baseStore,
    leadUnitId: rig.id,
    actions: [
      { stepId: 'match-sunday-speed', actorId: boardGunner.id },
      { stepId: 'drop-garden-curtain', actorId: platformGunner.id },
    ],
    choiceId,
    ts,
  });
  const { commitResult, departResult, store: finalStore, profile: finalProfile } = done;

  return Object.freeze({
    visitId: 'rustborn-visit-2',
    store: finalStore,
    session,
    rehearsalReport,
    commitResult,
    departResult,
    nextMissionPlan: departResult?.nextMissionPlan ?? null,
    photoOutcome: outcome,
    projectedPreviewAvoidedReflexTest: true,
    gardenFenceMadeSundaySlowDown: outcome === 'garden_fence_slowdown',
    stationaryBuildingRateWon: outcome !== 'blurred_spin_salon',
    spinSalonCriticScheduled: outcome === 'blurred_spin_salon',
    missedVisitCoilBarkCueId: null,
    choiceId,
    declined: false,
    wasArchiveReplay: commitResult.wasArchiveReplay,
    mission5Favors: getHomeFavorsForMission(finalProfile, 'rustborn-05'),
  });
}

export interface RehearseRustbornFirstDeliveryOptions {
  readonly store?: CampaignProfileStore;
  readonly streetName?: string;
  readonly deliveryMethod?: 'renumber-family-front' | 'pullout-wrong-signature';
  readonly elapsedMinutes?: number;
  readonly decline?: boolean;
  readonly archiveReplay?: boolean;
  readonly timestampIso?: string;
}

export interface RustbornFirstDeliveryResult {
  readonly visitId: 'rustborn-visit-3';
  readonly store: CampaignProfileStore;
  readonly session: CampaignHomeSession;
  readonly rehearsalReport: CampaignRehearsalReport;
  readonly commitResult: CampaignHomeCommitResult | null;
  readonly departResult: CampaignHomeDepartResult | null;
  readonly nextMissionPlan: CampaignNextMissionLaunchPlan | null;
  readonly printedStreetName: string;
  readonly elapsedMinutes: number;
  readonly latePenaltyApplied: false;
  readonly bookkeeperCoinProvedStreet: boolean;
  readonly childrenGotSweets: boolean;
  readonly debtCollectorJoinedSchool: boolean;
  readonly coilDeparture: RustbornCoilDepartureInvariant;
  readonly choiceId: string | null;
  readonly declined: boolean;
  readonly wasArchiveReplay: boolean;
  readonly mission8Favors: readonly CampaignHomeFavorEffect[];
}

export function rehearseRustbornFirstDelivery(
  options: RehearseRustbornFirstDeliveryOptions = {}
): RustbornFirstDeliveryResult {
  const baseStore =
    options.store ??
    seedRustbornStoreToMission(7, options.streetName ? { 'rustborn.street_name': options.streetName } : undefined);
  const ts = options.timestampIso ?? '2026-11-10T18:30:00.000Z';
  const resolvedAddr = resolvePrintedStreetAddressName(baseStore.commands.rustborn, options.streetName);
  const streetName = resolvedAddr.streetName;
  const choiceId = options.deliveryMethod ?? 'renumber-family-front';
  const elapsedMinutes = Math.max(1, options.elapsedMinutes ?? 4);

  const session = openHomeSessionFromStore(baseStore, 'rustborn', 'rustborn-visit-3', {
    mode: options.archiveReplay ? 'archive_replay' : undefined,
  });
  const [fastTech, boxTech] = session.getUnits();

  const units: readonly CampaignRehearsalDetachmentUnit[] = [
    {
      id: 531,
      type: 'scout',
      label: 'Fast Technical Lead',
      movementClass: 'wheeled',
      coord: 'C5',
      hp: 130,
      borrowed: false,
    },
    {
      id: 532,
      type: 'scout',
      label: 'Wage-Box Technical',
      movementClass: 'wheeled',
      coord: 'C5',
      hp: 130,
      borrowed: false,
    },
  ];

  const deliveryCoord: SurveyGridCoord = choiceId === 'pullout-wrong-signature' ? 'E1' : 'E4';
  const steps: CampaignRehearsalStep[] = [
    { simTick: 2, kind: 'parcel.pickup', payload: { parcelId: 'burnt-sugar-wage-box', unitId: 532 } },
    {
      simTick: 6,
      kind: 'unit.move',
      payload: { unitId: 531, coord: 'D2', witnessDiscoveryId: 'dual-street-signs-read' },
    },
    {
      simTick: 10,
      kind: 'unit.move',
      payload: { unitId: 531, coord: 'D5', witnessDiscoveryId: 'burnt-sugar-and-step-chain' },
    },
    {
      simTick: 14,
      kind: 'unit.move',
      payload: { unitId: 532, coord: deliveryCoord, witnessDiscoveryId: 'wage-tin-delivered' },
    },
    { simTick: 16, kind: 'parcel.deliver', payload: { parcelId: 'burnt-sugar-wage-box', coord: deliveryCoord } },
    {
      simTick: 20,
      kind: 'unit.move',
      payload: { unitId: 531, coord: 'D3', witnessDiscoveryId: 'coil-missing-rolled-axle-sheet' },
    },
    { simTick: 22, kind: 'trigger.fire', payload: { triggerId: 'first-delivery-finished' } },
  ];

  const scenario: CampaignScenarioRuntimeDef = {
    id: 'rustborn-visit-3:first-delivery',
    title: 'The first delivery',
    commandId: 'rustborn',
    objectives: [
      {
        id: 'rb-v3:track-burnt-sugar',
        title: `Read the printed ${streetName} signs and follow burnt sugar & rattling porch steps`,
        priority: 'primary',
        kind: 'reach',
        targetCoords: ['D2', 'D5'],
        completeWhen: {
          kind: 'discoveries_all',
          discoveryIds: ['dual-street-signs-read', 'burnt-sugar-and-step-chain'],
        },
      },
      {
        id: 'rb-v3:deliver-and-return-home',
        title: 'Deliver the overdue wage box and return to the garage to find Coil gone',
        priority: 'primary',
        kind: 'deliver',
        targetCoords: [deliveryCoord, 'D3'],
        prerequisites: ['rb-v3:track-burnt-sugar'],
        completeWhen: { kind: 'flag_equals', flag: 'first_delivery_complete', value: true },
      },
    ],
    discoveries: [
      {
        id: 'dual-street-signs-read',
        coord: 'D2',
        title: `Dual street signs (${streetName})`,
        summary: 'Fresh black ink sign sits directly over an old painted outline.',
      },
      {
        id: 'burnt-sugar-and-step-chain',
        coord: 'D5',
        title: 'Burnt sugar & rattling chain',
        summary: 'Fast cab radio catches the chain under the wheel-changing family’s steps.',
      },
      {
        id: 'wage-tin-delivered',
        coord: deliveryCoord,
        title: 'Tins of sweets & lone coin',
        summary: 'Single bookkeeper’s coin rolls out proving the new street is in business.',
      },
      {
        id: 'coil-missing-rolled-axle-sheet',
        coord: 'D3',
        title: 'Coil missing at departure',
        summary: 'Garage wall folded back; axle sheet rolled tight around a long empty place.',
      },
    ],
    triggers: [
      {
        id: 'first-delivery-finished',
        actions: [
          { kind: 'set_flag', flag: 'first_delivery_complete', value: true },
          { kind: 'set_flag', flag: 'rustborn.coil_departed', value: true },
        ],
      },
    ],
    checkpoints: [
      {
        id: 'rustborn-visit-3:cp:convoy-start',
        label: 'Before sorting numbered convoy mail',
        beforeIrreversibleEventId: 'rustborn-visit-3:evt:coil-departure',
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
    id: `rehearsal-rustborn-v3-${choiceId}`,
    commandId: 'rustborn',
    homeVisitId: 'rustborn-visit-3',
    mapSpec: buildRustbornHomeMapForStop('post_m7', streetName),
    scenario,
    seed: 35531,
    forcePreset: { preset: 'custom', label: 'Two Mail Technicals', units, credits: 0, alloy: 0 },
    parcels: [
      { id: 'burnt-sugar-wage-box', name: 'Heavy box of overdue complimentary sweets', coord: 'C5', mandatory: true },
    ],
    steps,
    totalTicks: 28,
  });

  if (options.decline && session.mode === 'live') {
    const departResult = session.departToNextMission(baseStore, { timestampIso: ts });
    const coilDeparture = resolveRustbornCoilInvariant(departResult.profile, 'post_m7', true);
    return Object.freeze({
      visitId: 'rustborn-visit-3',
      store: departResult.store,
      session,
      rehearsalReport,
      commitResult: null,
      departResult,
      nextMissionPlan: departResult.nextMissionPlan,
      printedStreetName: streetName,
      elapsedMinutes,
      latePenaltyApplied: false,
      bookkeeperCoinProvedStreet: false,
      childrenGotSweets: false,
      debtCollectorJoinedSchool: false,
      coilDeparture,
      choiceId: null,
      declined: true,
      wasArchiveReplay: false,
      mission8Favors: getHomeFavorsForMission(departResult.profile, 'rustborn-08'),
    });
  }

  const done = finishRustbornOuting({
    session,
    baseStore,
    leadUnitId: fastTech.id,
    actions: [
      { stepId: 'follow-burnt-sugar', actorId: fastTech.id },
      { stepId: 'deliver-wage-tin', actorId: boxTech.id },
    ],
    choiceId,
    ts,
  });
  const { commitResult, departResult, store: finalStore, profile: finalProfile } = done;
  const coilDeparture = resolveRustbornCoilInvariant(finalProfile, 'post_m7', true);

  return Object.freeze({
    visitId: 'rustborn-visit-3',
    store: finalStore,
    session,
    rehearsalReport,
    commitResult,
    departResult,
    nextMissionPlan: departResult?.nextMissionPlan ?? null,
    printedStreetName: streetName,
    elapsedMinutes,
    latePenaltyApplied: false,
    bookkeeperCoinProvedStreet: true,
    childrenGotSweets: choiceId === 'renumber-family-front',
    debtCollectorJoinedSchool: choiceId === 'pullout-wrong-signature',
    coilDeparture,
    choiceId,
    declined: false,
    wasArchiveReplay: commitResult.wasArchiveReplay,
    mission8Favors: getHomeFavorsForMission(finalProfile, 'rustborn-08'),
  });
}

// ============================================================================
// Post-Ending Revisit & Archive Replay (Record-Preserving)
// ============================================================================

export interface RustbornPostEndingRevisitResult {
  readonly postEndingSession: CampaignHomeSession;
  readonly stopSnapshot: RustbornGarageStopSnapshot;
  readonly archiveSession: CampaignHomeSession;
  readonly archiveCommit: CampaignHomeCommitResult;
  readonly recordPreservedUnchanged: boolean;
  readonly store: CampaignProfileStore;
}

export function revisitRustbornGaragePostEnding(
  store: CampaignProfileStore,
  replayVisitId: CampaignHomeVisitId,
  options?: { readonly choiceId?: string; readonly streetName?: string; readonly timestampIso?: string }
): RustbornPostEndingRevisitResult {
  const before = store.commands.rustborn;
  const postEndingSession = openHomeSessionFromStore(store, 'rustborn', null);
  const stopSnapshot = resolveRustbornGarageStop(before, { stop: 'post_ending', streetName: options?.streetName });

  const archiveSession = openHomeSessionFromStore(store, 'rustborn', replayVisitId);
  const [leadUnit] = archiveSession.getUnits();
  archiveSession.moveUnitToZone(leadUnit.id, 'job_accept_spot');
  archiveSession.acceptOuting(leadUnit.id);
  for (const step of archiveSession.outingSpec!.steps) {
    archiveSession.performOutingStep(step.id, leadUnit.id);
  }
  const pickedChoice = options?.choiceId ?? archiveSession.outingSpec!.choices[0].id;
  archiveSession.stageOutingOutcome(pickedChoice);
  const archiveCommit = archiveSession.returnAndCommitOuting(
    store,
    options?.timestampIso ?? '2026-11-16T12:00:00.000Z'
  );
  const after = archiveCommit.profile;

  const sameField = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
  const recordPreservedUnchanged =
    archiveCommit.wasArchiveReplay &&
    archiveCommit.newlyPaidRewardIds.length === 0 &&
    sameField(after.completedMissionIds, before.completedMissionIds) &&
    sameField(after.earnedPlans, before.earnedPlans) &&
    sameField(after.paidSideJobRewardIds, before.paidSideJobRewardIds) &&
    sameField(after.localStoryFlags, before.localStoryFlags) &&
    sameField(after.lastFreightCard, before.lastFreightCard) &&
    after.homeVisitRecords[replayVisitId].state === before.homeVisitRecords[replayVisitId].state &&
    after.homeVisitRecords[replayVisitId].choiceId === before.homeVisitRecords[replayVisitId].choiceId;

  return Object.freeze({
    postEndingSession,
    stopSnapshot,
    archiveSession,
    archiveCommit,
    recordPreservedUnchanged,
    store: archiveCommit.store,
  });
}

export function getRustbornHomeBundleSummary(): {
  readonly homeSpec: ReturnType<typeof getWalkableHomeSpec>;
  readonly catalogHome: typeof CAMPAIGN_CATALOG.commands.rustborn.home;
  readonly mapSpec: CampaignMapSpec;
  readonly artAndAudio: RustbornHomeArtAndAudioPack;
  readonly surveyCellCount: number;
} {
  return Object.freeze({
    homeSpec: getWalkableHomeSpec('rustborn'),
    catalogHome: CAMPAIGN_CATALOG.commands.rustborn.home,
    mapSpec: RUSTBORN_HOME_MAP_SPEC,
    artAndAudio: RUSTBORN_HOME_ART_AND_AUDIO,
    surveyCellCount: SURVEY_GRID_COORDS.length,
  });
}
