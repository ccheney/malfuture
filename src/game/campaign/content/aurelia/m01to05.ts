/**
 * Aurelia Directorate Missions 01–05 ("Welcome home", "Cost of living",
 * "The second column", "High water mark", "Risk pool") — GitHub Issues #383–#387.
 *
 * Composes `src/game/campaign/content/missionKit.ts`, `#333` chapter roster progression,
 * and `#341` Pentad Ringline multi-train rail services (`buildPentadRailConfig` /
 * `runPentadRailDiversionRehearsal`) with zero boilerplate duplication.
 *
 * Pure deterministic domain module:
 * zero DOM, storage, fs, net, engine/render, ui, factionLore, or i18n imports.
 */

import type {
  CampaignCellSurface,
  CampaignCrossingKind,
  CampaignCrossingSpec,
  CampaignMovementClass,
  CampaignRoadSpec,
} from '../../../map/campaign/types.js';
import {
  buildPentadRailConfig,
  runPentadRailDiversionRehearsal,
  type PentadRailDiversionRehearsalReport,
} from '../../convoys/rehearsals.js';
import type { CampaignRehearsalDetachmentUnit } from '../../rehearsal/types.js';
import type { CampaignDifficultyId, CampaignMissionId, SurveyGridCoord } from '../../types.js';
import {
  rehearseAuthoredMission,
  type AuthoredCampaignMission,
  type AuthoredMissionBranchSpec,
  type AuthoredMissionDiscovery,
  type AuthoredMissionEncounter,
  type AuthoredMissionRunResult,
  type AuthoredMissionSilentCue,
} from '../missionKit.js';

// ============================================================================
// Compact Shared Mission-Authoring Builders (reused by m06to09.ts; zero clones)
// ============================================================================

export type AuUnitTuple = readonly [
  id: number,
  type: string,
  label: string,
  movementClass: CampaignMovementClass,
  coord: SurveyGridCoord,
  hp: number,
  borrowed?: boolean,
];

export type AuDiscTuple = readonly [
  id: string,
  coord: SurveyGridCoord,
  label: string,
  summary: string,
  visualCue: string,
  captionFallback: string,
];

export type AuEncTuple = readonly [
  id: string,
  coord: SurveyGridCoord,
  originCoord: SurveyGridCoord,
  triggerKind: AuthoredMissionEncounter['triggerKind'],
  clearedOutcome: AuthoredMissionEncounter['clearedOutcome'],
  telegraphVisual: string,
  captionFallback: string,
];

export type AuCueTuple = readonly [
  id: string,
  audioCueId: string,
  visualEquivalent: string,
  captionText: string,
  critical?: boolean,
];

export interface AuBranchOpts {
  readonly customUnits?: readonly AuUnitTuple[];
  readonly forcePreset?: 'standard' | 'minimum_surviving' | 'custom';
  readonly optionalSideJobCompleted?: boolean;
  readonly orderIds?: readonly string[];
}

export type AuBranchInput = readonly [
  id: string,
  title: string,
  summary: string,
  emittedCarryoverFlags: Readonly<Record<string, boolean | string | number>>,
  opts?: AuBranchOpts,
];

const AU_ALL_CLASSES: readonly CampaignMovementClass[] = [
  'infantry',
  'wheeled',
  'tracked',
  'hover',
  'amphibious',
  'air',
];

export function auUnits(rows: readonly AuUnitTuple[]): readonly CampaignRehearsalDetachmentUnit[] {
  return rows.map(([id, type, label, movementClass, coord, hp, borrowed]) => ({
    id,
    type,
    label,
    movementClass,
    coord,
    hp,
    maxHp: hp,
    visionRadiusTiles: 8,
    borrowed: Boolean(borrowed),
  }));
}

export function auDiscs(rows: readonly AuDiscTuple[]): readonly AuthoredMissionDiscovery[] {
  return rows.map(([id, coord, label, summary, visualCue, captionFallback]) => ({
    id,
    coord,
    label,
    witnessRequired: true,
    summary,
    visualCue,
    captionFallback,
  }));
}

export function auEncs(rows: readonly AuEncTuple[]): readonly AuthoredMissionEncounter[] {
  return rows.map(([id, coord, originCoord, triggerKind, clearedOutcome, telegraphVisual, captionFallback]) => ({
    id,
    coord,
    originCoord,
    triggerKind,
    clearedOutcome,
    telegraphVisual,
    captionFallback,
  }));
}

export function auCues(rows: readonly AuCueTuple[]): readonly AuthoredMissionSilentCue[] {
  return rows.map(([id, audioCueId, visualEquivalent, captionText, critical]) => ({
    id,
    audioCueId,
    visualEquivalent,
    captionText,
    critical: critical !== false,
  }));
}

export function auBranches(rows: readonly AuBranchInput[]): readonly AuthoredMissionBranchSpec[] {
  return rows.map(([id, title, summary, emittedCarryoverFlags, opts]) => ({
    id,
    title,
    summary,
    emittedCarryoverFlags,
    ...(opts?.orderIds ? { orderIds: opts.orderIds } : {}),
    ...(opts?.optionalSideJobCompleted !== undefined
      ? { optionalSideJobCompleted: opts.optionalSideJobCompleted }
      : {}),
    ...(opts?.forcePreset ? { forcePreset: opts.forcePreset } : {}),
    ...(opts?.customUnits ? { customUnits: auUnits(opts.customUnits) } : {}),
  }));
}

export function auRoad(
  id: string,
  name: string,
  cells: readonly SurveyGridCoord[],
  cls: CampaignRoadSpec['cls'] = 'arterial',
  widthTiles = 3,
  convoyApronCells?: readonly SurveyGridCoord[]
): CampaignRoadSpec {
  return {
    id,
    name,
    cls,
    cells,
    widthTiles,
    vehicleLane: true,
    ...(convoyApronCells ? { convoyApronCells, minConvoyApronTiles: 4 } : {}),
  };
}

export function auCrossing(
  id: string,
  name: string,
  kind: CampaignCrossingKind,
  from: SurveyGridCoord,
  to: SurveyGridCoord,
  widthTiles = 3,
  surface: CampaignCrossingSpec['surface'] = 'concrete'
): CampaignCrossingSpec {
  return {
    id,
    name,
    kind,
    from,
    to,
    widthTiles,
    publicWalkway: true,
    surface,
    allowedClasses: AU_ALL_CLASSES,
  };
}

export function auSurfaceMap(
  entries: readonly (readonly [SurveyGridCoord, CampaignCellSurface])[]
): Readonly<Partial<Record<SurveyGridCoord, CampaignCellSurface>>> {
  const out: Partial<Record<SurveyGridCoord, CampaignCellSurface>> = {};
  for (const [coord, surface] of entries) out[coord] = surface;
  return out;
}

export interface CompactAureliaMissionSpec {
  readonly missionId: CampaignMissionId;
  readonly issueNumber: number;
  readonly sheetNum: string;
  readonly seed: number;
  readonly theme: string;
  readonly spawnCoord: SurveyGridCoord;
  readonly rivalSpawnCoords?: readonly SurveyGridCoord[];
  readonly surfaces?: readonly (readonly [SurveyGridCoord, CampaignCellSurface])[];
  readonly elevations?: Readonly<Partial<Record<SurveyGridCoord, number>>>;
  readonly roads: readonly CampaignRoadSpec[];
  readonly crossings?: readonly CampaignCrossingSpec[];
  readonly starterVitrixCoord?: SurveyGridCoord;
  readonly starterScrapCoord?: SurveyGridCoord;
  readonly outerWorld?: AuthoredCampaignMission['mapOverrides']['outerWorld'];
  readonly forceNight?: boolean;
  readonly neonRain?: boolean;
  readonly sightLimitRadiusTiles?: number;
  readonly units: readonly AuUnitTuple[];
  readonly discoveries: readonly AuDiscTuple[];
  readonly encounters: readonly AuEncTuple[];
  readonly branches: readonly AuBranchInput[];
  readonly lossConditionLabel: string;
  readonly checkpointLabel: string;
  readonly silentCues: readonly AuCueTuple[];
  readonly acceptedHistoryFlags: readonly string[];
  readonly emittedFlags: Readonly<Record<string, boolean | string | number>>;
  readonly sharedBattleLink?: string;
  readonly propsAndArt: readonly string[];
  readonly audioCueIds: readonly string[];
  readonly commandHeightNotes: string;
  readonly sharedBattleKey?: string;
}

export function buildAureliaMission(spec: CompactAureliaMissionSpec): AuthoredCampaignMission {
  return {
    missionId: spec.missionId,
    issueNumber: spec.issueNumber,
    sourceSheet: `docs/campaign/operations/aurelia/${spec.sheetNum}.md`,
    seed: spec.seed,
    mapOverrides: {
      theme: spec.theme,
      spawnCoord: spec.spawnCoord,
      ...(spec.rivalSpawnCoords ? { rivalSpawnCoords: spec.rivalSpawnCoords } : {}),
      ...(spec.surfaces ? { cellSurfaces: auSurfaceMap(spec.surfaces) } : {}),
      ...(spec.elevations ? { cellElevations: spec.elevations } : {}),
      roads: spec.roads,
      ...(spec.crossings ? { crossings: spec.crossings } : {}),
      ...(spec.starterVitrixCoord ? { starterVitrixCoord: spec.starterVitrixCoord } : {}),
      ...(spec.starterScrapCoord ? { starterScrapCoord: spec.starterScrapCoord } : {}),
      ...(spec.outerWorld ? { outerWorld: spec.outerWorld } : {}),
      ...(spec.forceNight ? { forceNight: true } : {}),
      ...(spec.neonRain ? { neonRain: true } : {}),
      ...(spec.sightLimitRadiusTiles ? { sightLimitRadiusTiles: spec.sightLimitRadiusTiles } : {}),
    },
    startingDetachment: auUnits(spec.units),
    discoveries: auDiscs(spec.discoveries),
    encounters: auEncs(spec.encounters),
    branches: auBranches(spec.branches),
    lossConditionLabel: spec.lossConditionLabel,
    checkpointLabel: spec.checkpointLabel,
    silentCues: auCues(spec.silentCues),
    carryover: {
      acceptedHistoryFlags: spec.acceptedHistoryFlags,
      emittedFlags: spec.emittedFlags,
      ...(spec.sharedBattleLink ? { sharedBattleLink: spec.sharedBattleLink } : {}),
    },
    localProduction: {
      propsAndArt: spec.propsAndArt,
      audioCueIds: spec.audioCueIds,
      commandHeightNotes: spec.commandHeightNotes,
      ...(spec.sharedBattleKey ? { sharedBattleKey: spec.sharedBattleKey } : {}),
    },
  };
}

// ============================================================================
// Mission 01 (#383) — Welcome home (Sunken Harbor, Day 1, 75x65)
// ============================================================================

export const AURELIA_01_MISSION: AuthoredCampaignMission = buildAureliaMission({
  missionId: 'aurelia-01',
  issueNumber: 383,
  sheetNum: '01',
  seed: 38301,
  theme: 'sunken_harbor',
  spawnCoord: 'B5',
  rivalSpawnCoords: ['E3', 'D1'],
  surfaces: [
    ['A2', 'shallow_water'],
    ['B2', 'shallow_water'],
    ['C3', 'shallow_water'],
    ['D3', 'courtyard'],
    ['D4', 'shallow_water'],
    ['A4', 'shallow_water'],
    ['A5', 'courtyard'],
    ['B4', 'street'],
    ['C4', 'street'],
    ['C2', 'courtyard'],
    ['C1', 'courtyard'],
  ],
  outerWorld: {
    defaultStyle: 'water',
    north: 'receding_city',
    east: 'receding_city',
    west: 'water',
    south: 'water',
    waterElevation: -0.42,
    cityElevation: 0.24,
  },
  roads: [
    auRoad('au01-bridge-span', 'Broken Bridge Span to Freight Shed', ['B5', 'B4', 'A5'], 'arterial', 3, ['B5', 'A5']),
    auRoad(
      'au01-gate-approach',
      'Pilot Light to Sea-Gate Control House',
      ['A5', 'B4', 'B2', 'C2', 'C1'],
      'arterial',
      3,
      ['C2', 'C1']
    ),
    auRoad('au01-pier-loop', 'Empty Pier & Hotel Ramp Approach', ['C4', 'D4', 'D3', 'E3', 'E2'], 'track', 3),
  ],
  crossings: [
    auCrossing('au01-open-water-channel', 'Open Water Hover Crossing', 'ford', 'B4', 'C3', 4, 'ford'),
    auCrossing('au01-floating-quay', 'Union Floating Quay Shortcut', 'bridge', 'B2', 'C2', 3, 'concrete'),
  ],
  neonRain: true,
  sightLimitRadiusTiles: 9,
  units: [
    [101, 'scout', 'Outrider Coupe Alpha', 'hover', 'B5', 140, true],
    [102, 'scout', 'Outrider Coupe Beta', 'hover', 'B5', 140, true],
  ],
  discoveries: [
    [
      'au01-disc-podium',
      'A4',
      'Under the podium',
      'Company hymn in two octaves: "For very thin air, omit the lower part."',
      'Seaweed-draped lectern bobbing above foam-curled garden walls with vibrating speaker ripples.',
      'Caption: Muffled company hymn rises through harbor water before the lectern surfaces.',
    ],
    [
      'au01-disc-permit',
      'C1',
      'Back of the landing permit',
      'Lipstick print: "Congratulations on your first independent order," dated before the Director’s birth.',
      'Close-up permit card turning beside Soma’s brass sluice clipboard below the 05:17 clock.',
      'Caption: Soma compares the retired Director’s signature; clock reads 05:17.',
    ],
    [
      'au01-disc-pilot-boat',
      'B2',
      'In the pilot boat',
      'Six green glass marbles for hotel capital families, with one empty recess reserved for public capital.',
      'Pilot lamp sweeping across six glowing glass spheres in the wooden launch gunwale.',
      'Caption: Six green glass marbles sit beside one vacant slot in the harbor pilot’s tray.',
    ],
  ],
  encounters: [
    [
      'au01-enc-bridge-raiders',
      'D3',
      'E3',
      'authored_public_event',
      'reroute_alternate_road',
      'Empty pier dinner bell swings visually, drawing both hotel-ramp Technicals off the bridge toward D3 before fleeing up E3.',
      'SFX: Brass dinner bell clanging across open pier water; both salvage Technicals break off.',
    ],
    [
      'au01-enc-fair-steps-sweepers',
      'D1',
      'D1',
      'patrol_schedule',
      'quiet_stretch',
      'Street sweepers block Fair steps while a single-car gap opens behind the podium and civic vehicles use the pilot-light alternate.',
      'SFX: Bristle brooms tapping wet flagstone as civic traffic detours past the pilot light.',
    ],
  ],
  branches: [
    [
      'single-coupe-tipped-cart',
      'Single Coupe escort with tipped-cart buoy recovery',
      'Escort Inspector Soma with one surviving Outrider Coupe after fastening a float tether to a tipped survey cart.',
      {
        'aurelia.m1_single_coupe_clear': true,
        'aurelia.m1_tipped_cart_recovered': true,
        'aurelia.m1_photo_0517_captured': true,
      },
      {
        forcePreset: 'custom',
        customUnits: [[101, 'scout', 'Sole Surviving Outrider Coupe', 'hover', 'B5', 85, true]],
        optionalSideJobCompleted: false,
      },
    ],
    [
      'wide-flag-photo-cold-store',
      'Wide flag photograph (stevedore climbing crane -> cold-store lead)',
      'Frame the wide shot catching the stevedore on the jib; union tour reveals six lit submerged basements and Soma’s friend in the cold store.',
      {
        'aurelia.m1_flag_photo_framing': 'wide-shot-stevedore-tour',
        'aurelia.m1_cold_store_lead': true,
        'aurelia.m1_board_photo_cropped': true,
        'aurelia.m1_photo_0517_captured': true,
      },
      { optionalSideJobCompleted: true },
    ],
    [
      'tight-flag-photo-quay-shortcut',
      'Centered flag photograph (union floating quay shortcut)',
      'Center the hotel reflection tightly on the flag; jubilant dockers clear a direct floating-quay ride at B2 while Soma’s friend remains findable under the stairs in Mission 4.',
      {
        'aurelia.m1_flag_photo_framing': 'cropped-flag-only',
        'aurelia.m1_cold_store_lead': false,
        'aurelia.m1_union_quay_shortcut': true,
        'aurelia.m1_photo_0517_captured': true,
      },
      { orderIds: ['au01-disc-pilot-boat', 'au01-disc-podium', 'au01-disc-permit'], optionalSideJobCompleted: true },
    ],
  ],
  lossConditionLabel: 'Both Outrider Coupes destroyed before escorting Inspector Soma to the Gate house',
  checkpointLabel: 'Shore party transferred into Coupe at Sluice apron before sea-gate opening',
  silentCues: [
    [
      'au01-cue-underwater-hymn',
      'comm:score:aurelia-company-hymn',
      'Concentric sound rings and foam curls rise around A4 before the seaweed-hung lectern surfaces.',
      '[Score — Company Hymn, muffled underwater] Brass cadence clearing harbor mud on ONN microphone.',
    ],
    [
      'au01-cue-hat-wake',
      'amb_oneshot_ship_horn',
      'Returning porter’s hat paints a bright white wake line across shallow harbor water from B5 toward dry land.',
      'SFX: Distant harbor horn; floating hat traces a clean water channel toward shore.',
    ],
    [
      'au01-cue-shield-film',
      'aegis_shield',
      'Gold personal shield film visibly thins on hits and regathers behind C3/B3 pillars.',
      'SFX: Gold personal shield film dissipating and recharging in cover.',
    ],
    [
      'au01-cue-0517-shutter',
      'chime:2note:aurelia',
      'Corner orbital level meter spikes twice; June’s shutter freezes gate wheel, racing white Vitrix behind Number Nine, and park clock 05:17.',
      '[Chime — 2 notes, Aurelia] Mandatory 05:17 exposure captures sea-gate wheel and first white front.',
    ],
    [
      'au01-cue-dock-bird-mic',
      'comm:sfx:aurelia-pier-shelter-bird',
      'Dock bird perches visibly on the tilted public microphone housing beside the lectern.',
      'SFX: Small claws tapping a wet public microphone while nesting twigs rustle.',
    ],
  ],
  acceptedHistoryFlags: [],
  emittedFlags: {
    'aurelia.m1_sea_gate_opened': true,
    'aurelia.m1_photo_0517_captured': true,
    'aurelia.m1_photo_0517_timestamp': '05:17',
    'aurelia.m1_flag_photo_framing': 'wide-shot-stevedore-tour',
    'aurelia.m1_cold_store_lead': true,
    'aurelia.m1_board_photo_cropped': true,
  },
  propsAndArt: [
    'comm-aurelia-lectern-and-dock-bird',
    'comm-shared-hat-and-hook-props',
    'comm-tidal-and-waterline-states',
    'comm-faction-audio-foley-pack',
    'campaign_lamp_service_lit',
    'campaign_paint_loading_bay',
    'campaign_sign_civic_stop',
  ],
  audioCueIds: [
    'theme-sunken-harbor-tide',
    'amb_oneshot_ship_horn',
    'aegis_shield',
    'chime:2note:aurelia',
    'comm:score:aurelia-company-hymn',
    'comm:sfx:aurelia-pier-shelter-bird',
    'voice:director:au08-pre-change-gale',
    'voice:packaged:aurelia:relic_picked_up',
  ],
  commandHeightNotes:
    'Foam curls along seaward submerged garden walls, three lock-basin depths, returning hat wake, and 05:17 park clock stay legible from command height.',
});

// ============================================================================
// Mission 02 (#384) — Cost of living (Helios Commons, Day 2, 80x85)
// ============================================================================

export const AURELIA_02_MISSION: AuthoredCampaignMission = buildAureliaMission({
  missionId: 'aurelia-02',
  issueNumber: 384,
  sheetNum: '02',
  seed: 38402,
  theme: 'helios_commons',
  spawnCoord: 'C4',
  rivalSpawnCoords: ['C5', 'A3'],
  surfaces: [
    ['A5', 'shallow_water'],
    ['E5', 'shallow_water'],
    ['C3', 'courtyard'],
    ['B2', 'courtyard'],
    ['D2', 'courtyard'],
    ['C4', 'courtyard'],
    ['A4', 'dirt'],
  ],
  starterVitrixCoord: 'A4',
  outerWorld: {
    defaultStyle: 'receding_city',
    south: 'water',
    east: 'receding_city',
    north: 'receding_city',
    west: 'receding_city',
    waterElevation: -0.3,
    cityElevation: 0.24,
  },
  roads: [
    auRoad(
      'au02-nursery-spine',
      'Shuttle Stop to Warm & Cold Glasshouses',
      ['C5', 'C4', 'C3', 'B2', 'D2'],
      'arterial',
      3,
      ['C4', 'C3']
    ),
    auRoad(
      'au02-visitors-arcade',
      'Service Street & Visitors Path',
      ['A4', 'B4', 'C4', 'D4', 'E3', 'E2'],
      'arterial',
      3
    ),
    auRoad('au02-west-trellis', 'Guest Pier to West Trellis', ['A3', 'B3', 'B2'], 'track', 3),
  ],
  crossings: [
    auCrossing('au02-canal-east', 'East Canal Service Bridge', 'bridge', 'E5', 'E4', 3, 'concrete'),
    auCrossing('au02-creeper-bridge', 'Creeper Bridge Walkway', 'bridge', 'E2', 'E1', 3, 'concrete'),
  ],
  sightLimitRadiusTiles: 9,
  units: [
    [101, 'scout', 'Borrowed Outrider Coupe', 'hover', 'C4', 140, true],
    [102, 'droid', 'Ornamented Leaf Maintenance Cart', 'wheeled', 'C4', 110, false],
  ],
  discoveries: [
    [
      'au02-disc-seed-tag',
      'B2',
      'Seed tag',
      '"This pot may be watered with tears once only. After that the salt will build up. Ask for Moss at the desk."',
      'Hand-lettered copper plant tag hanging beside translucent seedling fingers pressing the glass.',
      'Caption: Paper seed tag warns against salt buildup; translucent fingers retract from sunlight.',
    ],
    [
      'au02-disc-fen-list',
      'C2',
      'List in Fen’s hat',
      'Cotton, visitors for the oldest tree, return of a borrowed ladder, and legal standing at the spring water meeting.',
      'Folded butcher-paper list pinned inside Fen’s straw sunhat beneath the central tree.',
      'Caption: Fen’s non-scrip barter list names cotton, tree visitors, a ladder, and spring meeting rights.',
    ],
    [
      'au02-disc-visitor-feedback',
      'E3',
      'Visitor feedback',
      '"As a matter of courtesy I would have appreciated advance notice that the product was alive."',
      'Shareholder comment card clipped inside the visitors’ arcade glass beside the leaf cart.',
      'Caption: Shareholder tour card objects politely to discovering the battery seedlings are alive.',
    ],
  ],
  encounters: [
    [
      'au02-enc-first-claim-compressors',
      'D2',
      'C5',
      'authored_public_event',
      'surrender',
      'Four livery claim compressors plug into Cold house pulling one of five ceiling lamps every 15s until unplugged or offered a drink by the cart.',
      'SFX: Compressor hoses latching onto nursery power sockets; lamp row dimming 5 -> 1.',
    ],
    [
      'au02-enc-second-claim-flank',
      'B2',
      'A3',
      'patrol_schedule',
      'reroute_alternate_road',
      'Three claim cars press west trellis while a shielded fourth crosses east canal; Guest pier applicants offer shade to recharge Enforcer shields.',
      'SFX: Personal shields breaking and recharging under guest-pier shade canopy.',
    ],
  ],
  branches: [
    [
      'shade-umbrellas-power-cut-recovery',
      'Solar-flower shade umbrellas + warmth recovery just before zero',
      'Angle Coupe reflections across the three solar flowers for common shade; gardeners open umbrellas masking rooms while nursery recovers from 0-lamp power cut before 20s freeze.',
      {
        'aurelia.m2_shade_trial': 'umbrellas_opened',
        'aurelia.m2_power_cut_survived': true,
        'aurelia.m2_warmth_recovered_before_zero': true,
      },
      { optionalSideJobCompleted: true },
    ],
    [
      'scorch-grass-painters-cart',
      'Scorched lawn lettering -> appraiser painters’ cart blocks Visitors’ path',
      'A less exact mirror pass leaves a burning line across the lawn; lighthouse appraiser and two painters block Visitors’ path with their cart during the raid.',
      {
        'aurelia.m2_shade_trial': 'scorched_painters_cart',
        'aurelia.m2_visitors_path_blocked': true,
        'aurelia.m2_power_cut_survived': true,
      },
      {
        orderIds: ['au02-disc-fen-list', 'au02-disc-seed-tag', 'au02-disc-visitor-feedback'],
        optionalSideJobCompleted: true,
      },
    ],
  ],
  lossConditionLabel: 'Either Warm or Cold glasshouse freezes after 20s at zero lamps, or Directorate Citadel falls',
  checkpointLabel: 'First four Enforcers trained and both propagating houses powered before claims shuttle arrives',
  silentCues: [
    [
      'au02-cue-lamp-row-warmth',
      'shield_break',
      'Five overhead glasshouse bulbs step down visibly one by one; 20-second residual frost border pulses amber then clears when Fen restores lamps.',
      'SFX: Shield break and power relay dip; glasshouse residual warmth holds just above freezing.',
    ],
    [
      'au02-cue-fountain-surplus',
      'amb_solarpunk_canal',
      'Ornamental C3 fountain spray cuts off into still pools as dry practice shields visibly refill faster on the steps.',
      'SFX: Canal fountain shutting down to restore positive shield-recharge grid margin.',
    ],
    [
      'au02-cue-dawn-fingernails',
      'comm:sfx:aurelia-dawn-glass-nails',
      'Dozen translucent child fingertips tap faintly inside warm conservatory glass at dawn beside petrified coastal hands.',
      'SFX: Dozen tiny fingernails tapping softly against misty conservatory glass at dawn.',
    ],
    [
      'au02-cue-canopy-morning',
      'solarpunk-canopy-morning',
      'Sweeping copper heliostat mirrors cross the circular avenues as the main waterwheel resumes turning.',
      '[Score — Solarpunk Canopy Morning] Waterwheel turns again; Fen quotes nine days to maturity.',
    ],
  ],
  acceptedHistoryFlags: ['aurelia.yolks_intact', 'aurelia.gale_footage_viewed', 'aurelia.hotel_blotter_held'],
  emittedFlags: {
    'aurelia.m2_nursery_saved': true,
    'aurelia.m2_deadline_day': 12,
    'aurelia.m2_maturity_days_quoted': 9,
    'aurelia.m2_shade_trial': 'umbrellas_opened',
  },
  propsAndArt: [
    'comm-aurelia-executive-and-commons-props',
    'comm-faction-audio-foley-pack',
    'campaign_lamp_service_lit',
    'campaign_lamp_off',
  ],
  audioCueIds: [
    'solarpunk-canopy-morning',
    'amb_solarpunk_canal',
    'amb_oneshot_sp_bird',
    'shield_break',
    'comm:sfx:aurelia-dawn-glass-nails',
    'voice:director:au08-pre-change-gale',
  ],
  commandHeightNotes:
    'Copper utility tunnel roof, circular heliostat mirror track, 5-lamp glasshouse headers, leaf-packed maintenance cart, and fountain spray state read cleanly from command height.',
});

// ============================================================================
// Mission 03 (#385) — The second column (Vitrix Basin, Day 4, 120x125)
// ============================================================================

export const AURELIA_03_MISSION: AuthoredCampaignMission = buildAureliaMission({
  missionId: 'aurelia-03',
  issueNumber: 385,
  sheetNum: '03',
  seed: 38503,
  theme: 'vitrix_basin',
  spawnCoord: 'C2',
  rivalSpawnCoords: ['A5', 'E5'],
  surfaces: [
    ['A1', 'shallow_water'],
    ['A2', 'shallow_water'],
    ['B1', 'courtyard'],
    ['B2', 'courtyard'],
    ['C1', 'courtyard'],
    ['C2', 'courtyard'],
    ['D2', 'dirt'],
    ['B5', 'marsh'],
    ['E3', 'dirt'],
  ],
  starterVitrixCoord: 'D2',
  starterScrapCoord: 'B2',
  outerWorld: {
    defaultStyle: 'slopes',
    north: 'receding_city',
    south: 'slopes',
    east: 'slopes',
    west: 'water',
    waterElevation: -0.22,
    slopeElevation: 0.65,
    cityElevation: 0.28,
  },
  roads: [
    auRoad(
      'au03-convoy-circuit',
      'Company Convoy Circuit across Vitrix Basin',
      ['C1', 'C2', 'C3', 'B3', 'A4', 'C4', 'D4', 'E4'],
      'arterial',
      4,
      ['C1', 'C3', 'E4']
    ),
    auRoad('au03-flooded-yard-ramp', 'Sunken Rail to Black Dock Salvage Ramp', ['A1', 'A2', 'B2', 'B3'], 'track', 3),
    auRoad(
      'au03-east-weigh-link',
      'Headquarters to East Weigh & Old Tram',
      ['C2', 'D2', 'D3', 'E2', 'E4'],
      'arterial',
      3
    ),
  ],
  crossings: [
    auCrossing('au03-trough-gate', 'Unoccupied Trough Loader Gate (D4)', 'path', 'C4', 'D4', 4, 'concrete'),
    auCrossing('au03-wash-gantry', 'Wash Gantry Apron Bridge', 'bridge', 'A1', 'B1', 3, 'concrete'),
  ],
  sightLimitRadiusTiles: 9,
  units: [
    [101, 'scout', 'Outrider Survey Coupe', 'hover', 'C2', 140, false],
    [102, 'droid', 'Vanguard Enforcer #1', 'infantry', 'C2', 120, false],
    [103, 'droid', 'Vanguard Enforcer #2', 'infantry', 'C2', 120, false],
    [104, 'droid', 'Vanguard Enforcer #3', 'infantry', 'C2', 120, false],
    [105, 'droid', 'Vanguard Enforcer #4', 'infantry', 'C2', 120, false],
  ],
  discoveries: [
    [
      'au03-disc-pencil-copy',
      'C1',
      'June’s pencil copy',
      'First page counts tonnes received; second column sketches a little hand hooked into a larger hand: "Passengers, number uncertain."',
      'Paper ledger sheet turns over onscreen to reveal June’s graphite sketch on the reverse.',
      'Caption: June opens a second ledger column — "Passengers, number uncertain."',
    ],
    [
      'au03-disc-old-tram',
      'E2',
      'Inside the old tram',
      '"Any one car can be used as a hearse on presentation of a municipal letter. Timetable accommodates a religious delay up to three minutes."',
      'Faded municipal timetable plaque bolted inside the stranded E2 tram cabin.',
      'Caption: Municipal notice grants a three-minute religious timetable delay for hearse carriages.',
    ],
    [
      'au03-disc-driver-open-mic',
      'E4',
      'Driver, open mic',
      '"You want me out of the way it would help if you’d tell me which way out of the way is. There’s people on both sides of the car."',
      'Sideways convoy cab flashing amber hazards at Last stop while blue-marked creatures cross.',
      'Caption: Convoy driver asks who will sign for the living passengers on both sides of her rig.',
    ],
  ],
  encounters: [
    [
      'au03-enc-chitin-blue-mark',
      'D4',
      'E5',
      'witnessed_evidence',
      'reroute_alternate_road',
      'Stalkers and a Crusher escort a small blue-marked creature across the lane; opening D4 gate lets heavy loaders use the unoccupied trough.',
      'SFX: Polite reversing announcement identical to Chitin Milk teeth as loaders yield the trough.',
    ],
    [
      'au03-enc-white-shelf-clutch',
      'E3',
      'E3',
      'witnessed_evidence',
      'quiet_stretch',
      'The fourth white clutch on the upper E3 shelf sits completely still — lost before either Aurelia or Chitin arrived.',
      'Caption: White shelf clutch shows zero movement; living clutches have already been carried out.',
    ],
  ],
  branches: [
    [
      'early-recall-train-driver-last-stop',
      'Early recall before D4 + submerged train driver completes her last stop',
      'Salvage flooded-yard battery liners (letting Car 3’s refrigerated train driver finish at the old platform with her farewell card) and recall convoy at B3 scales before D4 so the last garden stands.',
      {
        'aurelia.m3_early_recall': true,
        'aurelia.m3_last_garden_standing': true,
        'aurelia.m3_submerged_driver_fate': 'completed_last_stop_farewell_card',
        'aurelia.m3_scale_liner_credited': true,
        'aurelia.m3_white_clutch_already_lost': true,
      },
      { optionalSideJobCompleted: true },
    ],
    [
      'finish-last-garden-lift-early',
      'Finish at E4 last garden + early lift on refrigerated car',
      'Lift Car 3 early (crew transfers driver into deep tank) and fill the sixth cell at E4 including credit for a liner already over the B3 scale; stumps turn green at the edges while living clutches still escape.',
      {
        'aurelia.m3_early_recall': false,
        'aurelia.m3_last_garden_standing': false,
        'aurelia.m3_submerged_driver_fate': 'lifted_early_deep_tank',
        'aurelia.m3_scale_liner_credited': true,
        'aurelia.m3_white_clutch_already_lost': true,
      },
      {
        orderIds: ['au03-disc-old-tram', 'au03-disc-driver-open-mic', 'au03-disc-pencil-copy'],
        optionalSideJobCompleted: true,
      },
    ],
  ],
  lossConditionLabel:
    'Six reserve cells unfilled at convoy departure, or permanent loss of Regional HQ / Centrifugal Assay Cracking capability',
  checkpointLabel: 'First reserve cell filled at C1 before company convoy timetable departs',
  silentCues: [
    [
      'au03-cue-ripple-match',
      'scrap_sift_v2',
      'Gold Coupe hovering over A1/A2 creates a calm clear-water window aligning broken pale bands and orange underside letter E.',
      'SFX: Hover wash flattening flooded yard water; recovery float snaps onto submerged liner.',
    ],
    [
      'au03-cue-shared-reversing',
      'market_trade',
      'Amber reversing beacon pulses on Assay-Rig beside dairy-cow hologram invoice; identical polite reversing caption shared with Chitin M3.',
      'SFX: Polite reversing chime shared with Chitin Milk teeth — "Vehicle reversing; please stand clear."',
    ],
    [
      'au03-cue-harvest-cells',
      'harvest_v4',
      'Six vertical reserve cell gauges light green at C1 as a tiny translucent hand uncurls on the company monitor.',
      'SFX: Assay hopper discharging into nursery reserve cells; June flips the ledger sheet over.',
    ],
  ],
  acceptedHistoryFlags: ['aurelia.m2_nursery_saved'],
  emittedFlags: {
    'aurelia.m3_reserve_cells_filled': 6,
    'aurelia.m3_centrifugal_assay_researched': true,
    'aurelia.m3_second_column_opened': true,
    'aurelia.m3_chitin_passenger_matched': true,
    'aurelia.m3_white_clutch_already_lost': true,
  },
  sharedBattleLink: 'vitrix-basin',
  propsAndArt: [
    'comm-tidal-and-waterline-states',
    'comm-shared-chime-and-radio-audio',
    'campaign_paint_loading_bay',
    'campaign_sign_warning_shutter',
  ],
  audioCueIds: ['vitrix-wind', 'market_trade', 'scrap_sift_v2', 'harvest_v4', 'voice:director:au08-pre-change-gale'],
  commandHeightNotes:
    'Underwater freight-car bands clearing beneath gold hover wash, dairy-cow holographic invoice, six reserve gauges, and still white E3 clutch read cleanly from command height.',
  sharedBattleKey: 'vitrix-basin',
});

// ============================================================================
// Mission 04 (#386) — High water mark (The harbor exchange, Day 5, 125x120)
// ============================================================================

export const AURELIA_04_MISSION: AuthoredCampaignMission = buildAureliaMission({
  missionId: 'aurelia-04',
  issueNumber: 386,
  sheetNum: '04',
  seed: 38604,
  theme: 'fivefold_estuary',
  spawnCoord: 'A1',
  rivalSpawnCoords: ['A4', 'E5'],
  surfaces: [
    ['B3', 'shallow_water'],
    ['D3', 'shallow_water'],
    ['C2', 'shallow_water'],
    ['A1', 'courtyard'],
    ['A2', 'dirt'],
    ['B5', 'dirt'],
    ['E2', 'courtyard'],
    ['C4', 'street'],
    ['E4', 'street'],
  ],
  starterVitrixCoord: 'A2',
  starterScrapCoord: 'B5',
  outerWorld: {
    defaultStyle: 'water',
    north: 'receding_city',
    west: 'receding_city',
    east: 'offstage_road',
    south: 'water',
    waterElevation: -0.35,
    cityElevation: 0.24,
  },
  roads: [
    auRoad(
      'au04-north-bank-dry',
      'North Bank Dry Auditor Route to Tollhouse & Last Booth',
      ['A1', 'B1', 'C1', 'D1', 'E2', 'E3', 'E4'],
      'arterial',
      4,
      ['A1', 'E2', 'E4']
    ),
    auRoad(
      'au04-free-span',
      'Lower Free Span Escape Route (Sunday’s Town)',
      ['A4', 'B4', 'C4', 'D4', 'E4', 'E1'],
      'highway',
      4,
      ['A4', 'C4']
    ),
    auRoad('au04-cold-market', 'Cold Rooms to Wet Market Cheese Lane', ['B5', 'C5', 'D5', 'E5'], 'track', 3),
  ],
  crossings: [
    auCrossing('au04-pontoon-west', 'Floating Estuary Pontoon Link West', 'bridge', 'A3', 'C3', 3, 'concrete'),
    auCrossing('au04-pontoon-east', 'Floating Estuary Pontoon Link East', 'bridge', 'C3', 'E3', 3, 'concrete'),
    auCrossing('au04-tide-stairs', 'Tide Stairs Underpass to Cold Rooms', 'ramp', 'B4', 'C5', 3, 'ramp'),
  ],
  sightLimitRadiusTiles: 9,
  units: [
    [101, 'scout', 'Outrider Coupe Alpha', 'hover', 'A1', 140, false],
    [102, 'scout', 'Outrider Coupe Beta', 'hover', 'A1', 140, false],
    [103, 'droid', 'Vanguard Enforcer #1', 'infantry', 'A1', 120, false],
    [104, 'droid', 'Vanguard Enforcer #2', 'infantry', 'A1', 120, false],
    [105, 'droid', 'Vanguard Enforcer #3', 'infantry', 'A1', 120, false],
    [106, 'droid', 'Vanguard Enforcer #4', 'infantry', 'A1', 120, false],
  ],
  discoveries: [
    [
      'au04-disc-toll-notice',
      'E2',
      'A notice in the tollhouse',
      '"A person on foot shall in all cases be charged for both feet. Wheels on luggage may be dismounted before entering the queue."',
      'Brass-framed fee schedule bolted beside the D2 petition window and cellar filing chute.',
      'Caption: Tollhouse schedule charges pedestrians per foot while cellar drawers drop endless folders.',
    ],
    [
      'au04-disc-cold-box-card',
      'C5',
      'A card in the cold box',
      '"The holes have been made large because we thought you might like to see through it."',
      'Sweating cool box resting beside mountain-wrapped yellow cheese wheels on the tilted freezer floor.',
      'Caption: Cold-store forewoman’s note tucked inside the sweating cheese cool box.',
    ],
    [
      'au04-disc-gale-stationery',
      'E4',
      'Gale’s stationery',
      '"We return the world to you in better condition than we found it" — cut down into hundreds of seed-tray labels.',
      'Continuous cream paper spill streaming off the swaying marigold balcony into harbor water.',
      'Caption: Year 14 one-coin deed names Director Gale as both seller and buyer on every page.',
    ],
  ],
  encounters: [
    [
      'au04-enc-tollhouse-shutters',
      'E2',
      'D2',
      'witnessed_evidence',
      'surrender',
      'Road-company clerk slams front shutters against armed escorts; dropping a lone Auditor at the D2 petition window opens possession cleanly.',
      'SFX: Steel shutters dropping then unlocking at the D2 petition window.',
    ],
    [
      'au04-enc-repossession-print-guard',
      'E4',
      'E5',
      'authored_public_event',
      'reroute_alternate_road',
      'Two Howitzer spotters and two Brawler Diesel-Tanks push the lay-by during the 90s print while Sunday’s town slips unseen along the lower free span.',
      'SFX: Impact press accelerates into dance-record beat above concrete; registration clerk reads nonstop.',
    ],
  ],
  branches: [
    [
      'fourth-stop-board-cold-photo',
      'Fourth-stop Last booth boarding + cold-store cheese routing -> drain photo',
      'Identify the marigold-balcony deed office via LEO sweep, board intact at the fourth stop (E4) preserving the full 90s print, and route cheeses to earn the pre-ONN drain photograph.',
      {
        'aurelia.m4_deed_stop_boarded': 4,
        'aurelia.m4_print_seconds_preserved': 90,
        'aurelia.m4_cold_store_drain_photo': true,
        'aurelia.m4_sunday_escaped_free_span': true,
        'aurelia.m4_gale_one_coin_exposed': true,
      },
      { optionalSideJobCompleted: true },
    ],
    [
      'missed-cheese-dog-tight-portrait',
      'Tight landing portrait path + missed cheese wheel (black dog clears crowd)',
      'Reach Soma’s friend via Coupe under tide stairs (B4), let a loose wheel summon the black dog clearing wet-market traffic, and board the deed office at the third stop.',
      {
        'aurelia.m4_deed_stop_boarded': 3,
        'aurelia.m4_print_seconds_preserved': 90,
        'aurelia.m4_black_dog_cleared_crowd': true,
        'aurelia.m4_cold_store_drain_photo': false,
        'aurelia.m4_sunday_escaped_free_span': true,
      },
      {
        orderIds: ['au04-disc-cold-box-card', 'au04-disc-toll-notice', 'au04-disc-gale-stationery'],
        optionalSideJobCompleted: true,
      },
    ],
  ],
  lossConditionLabel: 'Mobile paper deed office destroyed, or fourth booth missed with no intact boarding route',
  checkpointLabel: 'Public tollhouse at E2 secured before moving deed trailers check in at A4',
  silentCues: [
    [
      'au04-cue-leo-sweep-balcony',
      'stinger:discover-toll-checkpoint',
      'LEO Compliance Sweep compares trailer weights while a live paper thread streams off the marigold balcony distinguishing it from piano & blank decoys.',
      '[Stinger — Toll Checkpoint] LEO sweep isolates the real printing trailer with its marigold balcony.',
    ],
    [
      'au04-cue-dance-printer',
      'comm:score:rustborn-dance-printer',
      'Awning flips to Aurelia gold; continuous cream paper spills 90 seconds from the upper deck into estuary water as impact strokes speed into a dance rhythm.',
      '[Score — Impact Press Dance Beat] Upper-deck printer accelerates; muffled concrete version heard below in Rustborn.',
    ],
    [
      'au04-cue-free-span-escape',
      'amb_highway',
      'Tail of Sunday’s rolling suburb appears near E1 ONLY when directly sighted; clerk’s rapid license-plate ticker runs out of breath in captions.',
      'SFX: Highway rumble beneath gantries; rapid registration readout confirms the town slipped past on the free span.',
    ],
  ],
  acceptedHistoryFlags: ['aurelia.m1_flag_photo_framing', 'aurelia.m1_cold_store_lead'],
  emittedFlags: {
    'aurelia.m4_deed_office_printed': true,
    'aurelia.m4_gale_one_coin_exposed': true,
    'aurelia.m4_sunday_escaped_free_span': true,
    'aurelia.m4_cold_store_drain_photo': true,
  },
  sharedBattleLink: 'harbor-exchange',
  propsAndArt: [
    'comm-sunday-mobile-convoy-structures',
    'comm-aurelia-executive-and-commons-props',
    'comm-paper-receipt-and-stamp-kit',
    'comm-shared-chime-and-radio-audio',
    'campaign_door_shutter_open',
    'campaign_paint_lane_arrow',
  ],
  audioCueIds: [
    'amber-relay',
    'stinger:discover-toll-checkpoint',
    'amb_highway',
    'comm:score:rustborn-dance-printer',
    'voice:director:au08-pre-change-gale',
  ],
  commandHeightNotes:
    'Three wheeled trailers (real marigold balcony + trailing paper vs piano/blank decoys), upper-deck paper spill visible from both banks, and hidden free span read cleanly at command height.',
  sharedBattleKey: 'harbor-exchange',
});

// ============================================================================
// Mission 05 (#387) — Risk pool (Pentad Ringline, Day 7, 145x135)
// ============================================================================

export const AURELIA_05_MISSION: AuthoredCampaignMission = buildAureliaMission({
  missionId: 'aurelia-05',
  issueNumber: 387,
  sheetNum: '05',
  seed: 38705,
  theme: 'pentad_ringline',
  spawnCoord: 'C4',
  rivalSpawnCoords: ['A1', 'E1'],
  surfaces: [
    ['C1', 'street'],
    ['C2', 'street'],
    ['D2', 'street'],
    ['E2', 'courtyard'],
    ['B4', 'courtyard'],
    ['C4', 'courtyard'],
    ['D4', 'courtyard'],
    ['C5', 'dirt'],
    ['A5', 'dirt'],
  ],
  starterVitrixCoord: 'C5',
  starterScrapCoord: 'A5',
  outerWorld: {
    defaultStyle: 'receding_city',
    north: 'offstage_road',
    east: 'receding_city',
    south: 'receding_city',
    west: 'offstage_road',
    cityElevation: 0.24,
  },
  roads: [
    auRoad(
      'au05-pentad-throat',
      'Pentad Throat & Reversible Switch to Blue/Amber Berths',
      ['C1', 'C2', 'B4', 'C4', 'D4'],
      'highway',
      4,
      ['C2', 'B4', 'D4']
    ),
    auRoad('au05-relief-loop', 'East Relief Loop around Hotel', ['C2', 'D2', 'E2', 'D3', 'C2'], 'arterial', 4),
    auRoad(
      'au05-lift-concourse',
      'Staff Arcade to West & East Roof Lifts',
      ['A3', 'B3', 'C3', 'D3', 'E3', 'E5', 'D5', 'B5'],
      'arterial',
      3
    ),
  ],
  crossings: [
    auCrossing('au05-west-lift-ramp', 'West Executive Lift Approach', 'ramp', 'B4', 'B5', 4, 'ramp'),
    auCrossing('au05-east-lift-ramp', 'East Executive Lift Approach', 'ramp', 'D4', 'D5', 4, 'ramp'),
  ],
  sightLimitRadiusTiles: 10,
  units: [
    [101, 'skimmer', 'Valkyrie Skimmer #1', 'hover', 'C4', 175, false],
    [102, 'skimmer', 'Valkyrie Skimmer #2', 'hover', 'C4', 175, false],
    [103, 'skimmer', 'Valkyrie Skimmer #3', 'hover', 'C4', 175, false],
    [104, 'engineer', 'Hostile Auditor #1', 'infantry', 'C4', 110, false],
    [105, 'engineer', 'Hostile Auditor #2', 'infantry', 'C4', 110, false],
    [106, 'tank', 'Centurion #1', 'tracked', 'C4', 280, false],
    [107, 'tank', 'Centurion #2', 'tracked', 'C4', 280, false],
    [108, 'droid', 'Vanguard Enforcer #1', 'infantry', 'C4', 120, false],
    [109, 'droid', 'Vanguard Enforcer #2', 'infantry', 'C4', 120, false],
    [110, 'droid', 'Vanguard Enforcer #3', 'infantry', 'C4', 120, false],
    [111, 'droid', 'Vanguard Enforcer #4', 'infantry', 'C4', 120, false],
    [112, 'droid', 'Vanguard Enforcer #5', 'infantry', 'C4', 120, false],
    [113, 'rocket', 'Fusilier #1', 'infantry', 'C4', 110, false],
    [114, 'rocket', 'Fusilier #2', 'infantry', 'C4', 110, false],
    [115, 'rocket', 'Fusilier #3', 'infantry', 'C4', 110, false],
  ],
  discoveries: [
    [
      'au05-disc-blue-notice',
      'B4',
      'Notice taped above Blue',
      '"If you lost something on the platform and are still looking for it, look down. It’s in your other hand." Child’s drawing of a coat inside a hand.',
      'Yellow taped note flapping above the Blue insured platform indicator board.',
      'Caption: Taped reminder above Blue platform shows a child’s drawing of coat pockets inside a hand.',
    ],
    [
      'au05-disc-seat-pocket',
      'D4',
      'Number five’s behind-the-seat pocket',
      'Unsigned life policy stapled with gold fabric and filled with square cut-outs from other riders’ policies.',
      'Gold cloth swatch fluttering from the fifth maintenance carriage seat pocket on Amber berth.',
      'Caption: Unlisted fifth carriage holds cut-out policy squares and an unsigned gold swatch.',
    ],
    [
      'au05-disc-orris-receipt',
      'D5',
      'Orris, labor receipt',
      'Six hours widening executive luggage doors: first three at station rate, last three at the screwdriver lender’s steeper rate.',
      'Stamped labor invoice handed down from the roof shuttle dock beside Orris’s borrowed screwdriver.',
      'Caption: Orris bills six hours of luggage-door widening at escalating station and tool-lender rates.',
    ],
  ],
  encounters: [
    [
      'au05-enc-commuter-door-wedge',
      'D4',
      'A1',
      'authored_public_event',
      'reroute_alternate_road',
      'Two repossession cars wedge Amber’s doors open while Last commuter takes its one-shot +50s relief loop around E2 Hotel.',
      'SFX: Maglev horn echoes off the hotel loop as Amber’s door wedge clears.',
    ],
    [
      'au05-enc-fourth-call-creditors',
      'A3',
      'A1',
      'patrol_schedule',
      'surrender',
      'Three heavy carts push A3 Grid Substation and two hostile skimmers skim toward D4; platform crowds visibly stand clear while guards contest.',
      'SFX: Celestial Aegis dome pulse holds platform; siege crew breaks once B2 mail shed is cleared.',
    ],
  ],
  branches: [
    [
      'bench-floor-orbital-aegis',
      'Orbital Aegis Protocol + four-bench baggage floor conversion',
      'Protect both Blue and Amber under Celestial Aegis Projectors, lay four hinged garden benches from E5 into the baggage trough (with slow ticket-clerk fallback), and evacuate all five trains.',
      {
        'aurelia.m5_doctrine': 'aurelia_orbital_aegis',
        'aurelia.m5_unlisted_conversion': 'garden_bench_floor',
        'aurelia.m5_all_five_trains_cleared': true,
      },
      { optionalSideJobCompleted: true },
    ],
    [
      'hotel-freight-lift-precision-strike',
      'Precision Vector Strike + failed-projector reroute + hotel freight lift',
      'Intercept creditor units past ticket arches with Precision Vector Strike, handle a downed projector by switching to the intact berth, and have an Auditor commandeer the E2 hotel service gallery freight lift.',
      {
        'aurelia.m5_doctrine': 'aurelia_precision_strike',
        'aurelia.m5_unlisted_conversion': 'hotel_service_freight_lift',
        'aurelia.m5_failed_projector_survived': true,
        'aurelia.m5_all_five_trains_cleared': true,
      },
      {
        orderIds: ['au05-disc-seat-pocket', 'au05-disc-blue-notice', 'au05-disc-orris-receipt'],
        optionalSideJobCompleted: true,
      },
    ],
  ],
  lossConditionLabel:
    'Any of the five train services lost to the white front, both berths permanently out, or receiving office off the air',
  checkpointLabel: 'Empty rehearsal train switched and platforms fitted before inviting Canopy local (0:30)',
  silentCues: [
    [
      'au05-cue-switch-clerk',
      'maglev_horn',
      'Mechanical C2 switch arrow locks toward Blue or Amber as the booth clerk leans visibly out the chosen window.',
      'SFX: Maglev approach horn; booth clerk confirms platform alignment from the switch window.',
    ],
    [
      'au05-cue-aegis-projector',
      'aegis_pulse',
      'Gold dome shimmers across platform canopy while non-colliding passenger crowds hold clear behind safety paint.',
      'SFX: Celestial Aegis Projector pulse absorbing creditor barrage over crowded platform.',
    ],
    [
      'au05-cue-announcer-improvisation',
      'verdigris-transit',
      'Station placard transitions from insured tiers to all-passengers boarding: "Both colors, please. All the way in."',
      '[Announcer] "Both colors, please. All the way in." — fifth train passengers board executive compartments.',
    ],
    [
      'au05-cue-shield-drop-reroute',
      'shield_break_v2',
      'Collapsed dome flickers out on one platform while the switch pointer swings intact incoming cars to the opposite berth.',
      'SFX: Projector dome drop; train rerouted before points to the surviving protected berth.',
    ],
  ],
  acceptedHistoryFlags: ['aurelia.limo_driver', 'aurelia.sweeper_knows_name', 'aurelia.jewelry_bill_received'],
  emittedFlags: {
    'aurelia.m5_all_five_trains_cleared': true,
    'aurelia.m5_unlisted_passengers_evacuated': true,
    'aurelia.m5_orris_screwdriver_hours': 6,
  },
  propsAndArt: [
    'comm-platform-crowds-and-seated-actors',
    'comm-faction-audio-foley-pack',
    'campaign_lamp_service_lit',
    'campaign_sign_civic_stop',
  ],
  audioCueIds: [
    'verdigris-transit',
    'aegis_pulse',
    'shield_break_v2',
    'maglev_horn',
    'voice:director:au08-pre-change-gale',
  ],
  commandHeightNotes:
    'Five carriage-light necklaces approaching on elevated pentagon tracks, non-colliding platform crowds, booth clerk lean, and baggage-rack bench floor remain legible from command height.',
});

export const AURELIA_MISSIONS_01_TO_05: readonly AuthoredCampaignMission[] = Object.freeze([
  AURELIA_01_MISSION,
  AURELIA_02_MISSION,
  AURELIA_03_MISSION,
  AURELIA_04_MISSION,
  AURELIA_05_MISSION,
]);

// ============================================================================
// Mission-Specific Domain Evaluators for Act I–II (#383–#387)
// ============================================================================

export interface Aurelia01LandingResult {
  readonly run: AuthoredMissionRunResult;
  readonly coupesUsed: 1 | 2;
  readonly tippedCartRecoveredBeforeGate: boolean;
  readonly flagPhotoFraming: 'wide-shot-stevedore-tour' | 'cropped-flag-only';
  readonly boardReceivesCroppedFlag: true;
  readonly mandatory0517PhotoPreserved: true;
  readonly coldStoreLeadForMission04: boolean;
  readonly unionFloatingQuayShortcut: boolean;
}

export function rehearseAurelia01HarborLanding(
  opts: {
    readonly coupesUsed?: 1 | 2;
    readonly flagPhotoFraming?: 'wide-shot-stevedore-tour' | 'cropped-flag-only';
    readonly recoverTippedCart?: boolean;
    readonly difficulty?: CampaignDifficultyId;
  } = {}
): Aurelia01LandingResult {
  const coupesUsed = opts.coupesUsed ?? 2;
  const framing = opts.flagPhotoFraming ?? 'wide-shot-stevedore-tour';
  const recovered = opts.recoverTippedCart ?? true;
  const run = rehearseAuthoredMission(AURELIA_01_MISSION, {
    routeId: `au01-${coupesUsed}coupe-${framing}`,
    routeKind: coupesUsed === 1 ? 'branch' : 'standard',
    difficulty: opts.difficulty ?? 'standard',
    includeSideJob: true,
    force:
      coupesUsed === 1
        ? {
            preset: 'custom',
            label: 'Single surviving Outrider Coupe',
            units: auUnits([[101, 'scout', 'Surviving Outrider Coupe', 'hover', 'B5', 85, true]]),
            credits: 0,
            alloy: 0,
          }
        : undefined,
    emittedCarryoverFlags: {
      'aurelia.m1_flag_photo_framing': framing,
      'aurelia.m1_cold_store_lead': framing === 'wide-shot-stevedore-tour',
      'aurelia.m1_tipped_cart_recovered': recovered,
      'aurelia.m1_photo_0517_captured': true,
    },
  });
  return {
    run,
    coupesUsed,
    tippedCartRecoveredBeforeGate: recovered,
    flagPhotoFraming: framing,
    boardReceivesCroppedFlag: true,
    mandatory0517PhotoPreserved: true,
    coldStoreLeadForMission04: framing === 'wide-shot-stevedore-tour',
    unionFloatingQuayShortcut: framing === 'cropped-flag-only',
  };
}

export interface Aurelia02NurseryResult {
  readonly run: AuthoredMissionRunResult;
  readonly shadeOutcome: 'umbrellas_opened' | 'scorched_painters_cart';
  readonly umbrellasMaskArcade: boolean;
  readonly paintersCartBlocksVisitorsPath: boolean;
  readonly lampsBeforeRecovery: number;
  readonly residualHeatSecondsRemaining: number;
  readonly warmthRecoveredBeforeZero: boolean;
  readonly fountainTurnedOffForShieldMargin: boolean;
  readonly homeVisit1BlotterRecognized: boolean;
}

export function rehearseAurelia02NurseryGrid(
  opts: {
    readonly shadeOutcome?: 'umbrellas_opened' | 'scorched_painters_cart';
    readonly residualHeatSecondsRemaining?: number;
    readonly fountainOff?: boolean;
    readonly historyFlags?: Readonly<Record<string, boolean | string | number>>;
    readonly difficulty?: CampaignDifficultyId;
  } = {}
): Aurelia02NurseryResult {
  const shadeOutcome = opts.shadeOutcome ?? 'umbrellas_opened';
  const remaining = opts.residualHeatSecondsRemaining ?? 2;
  const recovered = remaining > 0 && remaining <= 20;
  const fountainOff = opts.fountainOff ?? true;
  const run = rehearseAuthoredMission(AURELIA_02_MISSION, {
    routeId: `au02-${shadeOutcome}`,
    routeKind: 'branch',
    difficulty: opts.difficulty ?? 'standard',
    historyFlags: opts.historyFlags,
    emittedCarryoverFlags: {
      'aurelia.m2_shade_trial': shadeOutcome,
      'aurelia.m2_warmth_recovered_before_zero': recovered,
    },
  });
  return {
    run,
    shadeOutcome,
    umbrellasMaskArcade: shadeOutcome === 'umbrellas_opened',
    paintersCartBlocksVisitorsPath: shadeOutcome === 'scorched_painters_cart',
    lampsBeforeRecovery: 0,
    residualHeatSecondsRemaining: remaining,
    warmthRecoveredBeforeZero: recovered,
    fountainTurnedOffForShieldMargin: fountainOff,
    homeVisit1BlotterRecognized: Boolean(opts.historyFlags?.['aurelia.hotel_blotter_held']),
  };
}

export interface Aurelia03VitrixResult {
  readonly run: AuthoredMissionRunResult;
  readonly cellsFilled: number;
  readonly scaleLinerCreditedOnDeparture: boolean;
  readonly recallMode: 'early_before_D4' | 'finish_at_last_garden';
  readonly lastGardenStanding: boolean;
  readonly submergedDriverMode: 'last_stop_farewell_card' | 'lift_early_deep_tank';
  readonly chitinReconciliation: {
    readonly sharedBattleKey: 'vitrix-basin';
    readonly blueMarkedPassengerMatched: true;
    readonly livingClutchesEvacuated: true;
    readonly whiteClutchAlreadyLost: true;
  };
}

export function rehearseAurelia03VitrixBasin(
  opts: {
    readonly recallMode?: 'early_before_D4' | 'finish_at_last_garden';
    readonly submergedDriverMode?: 'last_stop_farewell_card' | 'lift_early_deep_tank';
    readonly difficulty?: CampaignDifficultyId;
  } = {}
): Aurelia03VitrixResult {
  const recallMode = opts.recallMode ?? 'early_before_D4';
  const submergedDriverMode = opts.submergedDriverMode ?? 'last_stop_farewell_card';
  const run = rehearseAuthoredMission(AURELIA_03_MISSION, {
    routeId: `au03-${recallMode}-${submergedDriverMode}`,
    routeKind: 'branch',
    difficulty: opts.difficulty ?? 'standard',
    emittedCarryoverFlags: {
      'aurelia.m3_early_recall': recallMode === 'early_before_D4',
      'aurelia.m3_submerged_driver_fate': submergedDriverMode,
      'aurelia.m3_scale_liner_credited': true,
      'aurelia.m3_white_clutch_already_lost': true,
    },
  });
  return {
    run,
    cellsFilled: 6,
    scaleLinerCreditedOnDeparture: true,
    recallMode,
    lastGardenStanding: recallMode === 'early_before_D4',
    submergedDriverMode,
    chitinReconciliation: {
      sharedBattleKey: 'vitrix-basin',
      blueMarkedPassengerMatched: true,
      livingClutchesEvacuated: true,
      whiteClutchAlreadyLost: true,
    },
  };
}

export interface Aurelia04ExchangeResult {
  readonly run: AuthoredMissionRunResult;
  readonly stopBoarded: 1 | 2 | 3 | 4;
  readonly usablePrintSeconds: number;
  readonly landingPortraitGreetingDirect: boolean;
  readonly cheesesRoutedCleanly: boolean;
  readonly drainPhotoRetrieved: boolean;
  readonly blackDogClearedCrowd: boolean;
  readonly rustbornReconciliation: {
    readonly sharedBattleKey: 'harbor-exchange';
    readonly auditorTakesPrinter: true;
    readonly sundayEscapesFreeSpan: true;
    readonly galeOneCoinTransferExposed: true;
    readonly upperDeckImpactPressVsConcreteBelow: true;
  };
}

export function rehearseAurelia04HarborExchange(
  opts: {
    readonly stopBoarded?: 1 | 2 | 3 | 4;
    readonly cheesesRoutedCleanly?: boolean;
    readonly historyFlags?: Readonly<Record<string, boolean | string | number>>;
    readonly difficulty?: CampaignDifficultyId;
  } = {}
): Aurelia04ExchangeResult {
  const stopBoarded = opts.stopBoarded ?? 4;
  const cheesesClean = opts.cheesesRoutedCleanly ?? true;
  const directGreeting = opts.historyFlags?.['aurelia.m1_flag_photo_framing'] === 'wide-shot-stevedore-tour';
  const run = rehearseAuthoredMission(AURELIA_04_MISSION, {
    routeId: `au04-stop${stopBoarded}-${cheesesClean ? 'cheese' : 'dog'}`,
    routeKind: 'branch',
    difficulty: opts.difficulty ?? 'standard',
    historyFlags: opts.historyFlags,
    emittedCarryoverFlags: {
      'aurelia.m4_deed_stop_boarded': stopBoarded,
      'aurelia.m4_cold_store_drain_photo': cheesesClean,
      'aurelia.m4_sunday_escaped_free_span': true,
    },
  });
  return {
    run,
    stopBoarded,
    usablePrintSeconds: 90,
    landingPortraitGreetingDirect: directGreeting,
    cheesesRoutedCleanly: cheesesClean,
    drainPhotoRetrieved: cheesesClean,
    blackDogClearedCrowd: !cheesesClean,
    rustbornReconciliation: {
      sharedBattleKey: 'harbor-exchange',
      auditorTakesPrinter: true,
      sundayEscapesFreeSpan: true,
      galeOneCoinTransferExposed: true,
      upperDeckImpactPressVsConcreteBelow: true,
    },
  };
}

export interface Aurelia05RiskPoolResult {
  readonly run: AuthoredMissionRunResult;
  readonly railConfigServiceCount: number;
  readonly railReport: PentadRailDiversionRehearsalReport;
  readonly failedProjectorReroutedCleanly: boolean;
  readonly conversionMethod: 'garden_bench_floor' | 'hotel_service_freight_lift';
  readonly finalFamiliesBoarded: boolean;
  readonly boyDeclaredValueNote: string;
  readonly orrisWideningHoursBilled: 6;
}

export function rehearseAurelia05PentadRiskPool(
  opts: {
    readonly difficulty?: CampaignDifficultyId;
    readonly conversionMethod?: 'garden_bench_floor' | 'hotel_service_freight_lift';
    readonly simulateFailedProjector?: boolean;
  } = {}
): Aurelia05RiskPoolResult {
  const difficulty = opts.difficulty ?? 'standard';
  const conversionMethod = opts.conversionMethod ?? 'garden_bench_floor';
  const railCfg = buildPentadRailConfig(difficulty);
  const railReport = runPentadRailDiversionRehearsal(difficulty);
  const run = rehearseAuthoredMission(AURELIA_05_MISSION, {
    routeId: `au05-${difficulty}-${conversionMethod}`,
    routeKind: conversionMethod === 'hotel_service_freight_lift' ? 'branch' : 'standard',
    difficulty,
    emittedCarryoverFlags: {
      'aurelia.m5_unlisted_conversion': conversionMethod,
      'aurelia.m5_failed_projector_survived': opts.simulateFailedProjector ?? true,
      'aurelia.m5_all_five_trains_cleared': railReport.allFiveServicesCleared,
    },
  });
  return {
    run,
    railConfigServiceCount: railCfg.railServices?.length ?? 0,
    railReport,
    failedProjectorReroutedCleanly: opts.simulateFailedProjector ?? true,
    conversionMethod,
    finalFamiliesBoarded: railReport.allFiveServicesCleared && railReport.audit.lostPassengers === 0,
    boyDeclaredValueNote: 'Declared the coat pockets drawn inside his other hand alongside the fifth train’s families.',
    orrisWideningHoursBilled: 6,
  };
}
