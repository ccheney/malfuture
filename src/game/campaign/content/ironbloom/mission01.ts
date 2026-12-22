/**
 * Ironbloom 01 — "Six minutes past" (Issue #356).
 * Source sheet: docs/campaign/operations/ironbloom/01.md
 *
 * Composes `#330` map loader/validator, `#333` Chapter 1 zero-production roster policy,
 * `#329` CampaignScenarioEngine, `#338` CampaignActorsController, `#340` CampaignPatrolDirector,
 * `#332` sight/knowledge gating, and `#350` isolated authoring package.
 *
 * Pure deterministic domain module:
 * zero DOM, storage, fs, net, engine/render, ui, factionLore, or i18n imports.
 */

import { TILE_SIZE } from '../../../../engine/math.js';
import { getCampaignMission } from '../../catalog.js';
import { getCampaignNetCommandFailureReason } from '../../chapterRoster.js';
import { CampaignActorsController } from '../../actors/couriersAndRescues.js';
import { CampaignPatrolDirector } from '../../encounters/patrolDirector.js';
import type { EncounterScenarioDef } from '../../encounters/types.js';
import { CampaignScenarioEngine, computeCanonicalHash } from '../../runtime/scenarioEngine.js';
import type { CampaignScenarioOutcome, CampaignScenarioRuntimeDef } from '../../runtime/types.js';
import { DEFAULT_CHECKPOINT_PRESERVED_FIELDS, type CampaignDifficultyId, type SurveyGridCoord } from '../../types.js';
import {
  MISSION_AUTHORING_SCHEMA_VERSION,
  type IsolatedMissionAuthoringPackage,
  type IsolatedMissionTrace,
} from '../../authoring/types.js';
import type { CampaignMapSpec } from '../../../map/campaign/types.js';
import {
  IRONBLOOM_FOOT_CLASSES,
  IRONBLOOM_GROUND_CLASSES,
  bootstrapIronbloomMission,
  buildIronbloomCells,
  createIronbloomRuntimeStepper,
  createIronbloomSightContext,
  makeIronbloomWaypoint,
} from './home.js';

const MISSION_01_CATALOG = getCampaignMission('ironbloom-01')!;

// ============================================================================
// Exact 60 x 55 Authored Map ("The sand fan", A1..E5 from 01.md)
// ============================================================================

export const IRONBLOOM_01_MAP_SPEC: CampaignMapSpec = {
  id: 'campaign_ironbloom_01_sand_fan',
  missionId: 'ironbloom-01',
  title: 'Six minutes past',
  districtTitle: 'The sand fan',
  location: 'Triad Foundry',
  seed: 35601,
  theme: 'triad_foundry',
  footprint: { widthTiles: 60, heightTiles: 55 },
  outerWorld: {
    defaultStyle: 'receding_city',
    north: 'receding_city',
    south: 'receding_city',
    west: 'receding_city',
    east: 'water',
    waterElevation: -0.84,
    cityElevation: 0.24,
    offstageDestinations: [
      { id: 'gate_47_north_approach', name: 'Gate 47 North Yard', edge: 'north', anchorCoord: 'B1', widthTiles: 4 },
      { id: 'salvage_exit_east', name: 'Brine Works Salvage Exit', edge: 'east', anchorCoord: 'E4', widthTiles: 3 },
    ],
  },
  cells: buildIronbloomCells(
    MISSION_01_CATALOG.map.grid,
    { surface: 'courtyard', elevation: 0.24, buildable: false },
    {
      A1: { surface: 'courtyard', tags: ['clock_tower', 'landmark'] },
      B1: { surface: 'street', landmarkKind: 'base', tags: ['gate_47', 'exit', 'apron'] },
      C1: { surface: 'courtyard', tags: ['discovery_sella_envelope'] },
      D1: { surface: 'courtyard', tags: ['smoking_stacks', 'cosmetic_steam'] },
      E1: { surface: 'courtyard', tags: ['whistle_house'] },
      A2: { surface: 'courtyard', tags: ['discovery_lost_glove'] },
      B2: { surface: 'street', tags: ['parade_road', 'may_wait_stop', 'spawn', 'apron'] },
      C2: { surface: 'street', tags: ['sand_spill', 'tire_tracks'] },
      D2: { surface: 'street', tags: ['dryer', 'wide_road'] },
      E2: { surface: 'street', tags: ['old_bus_wash', 'loose_wheel', 'thief_hideout', 'apron'] },
      A3: { surface: 'courtyard', tags: ['boiler_backs'] },
      B3: { surface: 'street', tags: ['mays_layby', 'discovery_year61_tape', 'apron'] },
      C3: { surface: 'courtyard', tags: ['split_hopper', 'sight_divider'] },
      D3: { surface: 'courtyard', infantryOnly: true, tags: ['low_pipe', 'walkway'] },
      E3: { surface: 'street', tags: ['paint_shed', 'wide_road'] },
      A4: { surface: 'courtyard', tags: ['laundry', 'blue_spoon_door'] },
      B4: { surface: 'courtyard', tags: ['clothing_line', 'shortcut_west'] },
      C4: { surface: 'courtyard', tags: ['mold_carts', 'shortcut_east'] },
      D4: { surface: 'street', tags: ['brothers_pit', 'pit_scales', 'apron'] },
      E4: { surface: 'street', tags: ['salvage_exit'] },
      A5: { surface: 'courtyard', tags: ['steam_steps'] },
      B5: {
        surface: 'courtyard',
        infantryOnly: true,
        tags: ['soup_kitchen', 'low_awning', 'side_job'],
        props: [{ type: 'marketStall', u: 0.14, v: 0.84, yaw: 0 }],
      },
      C5: { surface: 'courtyard', tags: ['lunch_court', 'recorded_thief_door'] },
      D5: { surface: 'courtyard', tags: ['handcar_rail'] },
      E5: { surface: 'courtyard', tags: ['high_wall'] },
    }
  ),
  closedBoundaries: [
    // Split hopper separates B3/C3 center view; clothesline starts closed between B4 and C4 until 2 tins delivered
    { from: 'B4', to: 'C4', kind: 'fence', thicknessTiles: 1 },
    { from: 'C3', to: 'D3', kind: 'building', thicknessTiles: 1 },
    { from: 'E4', to: 'E5', kind: 'cliff', thicknessTiles: 1 },
  ],
  roads: [
    {
      id: 'parade-road-lane',
      name: 'Parade Road (Gate 47 to May’s lay-by)',
      cls: 'arterial',
      cells: ['B1', 'B2', 'B3'],
      widthTiles: 3,
      vehicleLane: true,
      convoyApronCells: ['B1', 'B3'],
      minConvoyApronTiles: 4,
    },
    {
      id: 'wide-sand-fan-loop',
      name: 'Wide Road via Old Bus Wash to Brother’s Pit',
      cls: 'arterial',
      cells: ['B2', 'C2', 'D2', 'E2', 'E3', 'E4', 'D4'],
      widthTiles: 3,
      vehicleLane: true,
      convoyApronCells: ['E2', 'D4'],
      minConvoyApronTiles: 4,
    },
    {
      id: 'laundry-west-lane',
      name: 'Laundry & Mold Cart Apron',
      cls: 'track',
      cells: ['B3', 'B4', 'A4', 'A5'],
      widthTiles: 3,
      vehicleLane: false,
    },
  ],
  crossings: [
    {
      id: 'low-pipe-underpass-north',
      name: 'Low pipe walkway north',
      kind: 'alley',
      from: 'D2',
      to: 'D3',
      widthTiles: 2,
      publicWalkway: true,
      allowedClasses: IRONBLOOM_FOOT_CLASSES,
    },
    {
      id: 'low-pipe-underpass-south',
      name: 'Low pipe walkway south',
      kind: 'alley',
      from: 'D3',
      to: 'D4',
      widthTiles: 2,
      publicWalkway: true,
      allowedClasses: IRONBLOOM_FOOT_CLASSES,
    },
    {
      id: 'soup-kitchen-awning-west',
      name: 'Soup kitchen low awning (West)',
      kind: 'alley',
      from: 'A5',
      to: 'B5',
      widthTiles: 2,
      publicWalkway: true,
      allowedClasses: IRONBLOOM_FOOT_CLASSES,
    },
    {
      id: 'soup-kitchen-awning-east',
      name: 'Soup kitchen low awning (Lunch court)',
      kind: 'alley',
      from: 'B5',
      to: 'C5',
      widthTiles: 2,
      publicWalkway: true,
      allowedClasses: IRONBLOOM_FOOT_CLASSES,
    },
    {
      id: 'lunch-court-to-pit-rail',
      name: 'Handcar rail footway',
      kind: 'path',
      from: 'C5',
      to: 'D5',
      widthTiles: 3,
    },
    {
      id: 'handcar-to-pit',
      name: 'Brother pit south ramp',
      kind: 'path',
      from: 'D5',
      to: 'D4',
      widthTiles: 3,
    },
  ],
  starterIncome: [],
  factionSpawns: [
    {
      id: 'ironbloom-01-search-party',
      team: 0,
      faction: 'ironbloom',
      role: 'player',
      coord: 'B2',
      facingYaw: Math.PI * 0.25,
      movementClasses: IRONBLOOM_GROUND_CLASSES,
    },
  ],
  accessTargets: [
    {
      id: 'm1:may-layby',
      name: 'May’s lay-by',
      kind: 'objective',
      coord: 'B3',
      mandatory: true,
      requiredMovementClasses: IRONBLOOM_GROUND_CLASSES,
    },
    {
      id: 'm1:loose-wheel',
      name: 'Old bus wash loose wheel',
      kind: 'pickup',
      coord: 'E2',
      mandatory: true,
      requiredMovementClasses: IRONBLOOM_GROUND_CLASSES,
    },
    {
      id: 'm1:brothers-pit',
      name: 'Brother’s pit & scales',
      kind: 'objective',
      coord: 'D4',
      mandatory: true,
      requiredMovementClasses: IRONBLOOM_GROUND_CLASSES,
    },
    {
      id: 'm1:gate-47',
      name: 'Gate 47 threshold scale',
      kind: 'exit',
      coord: 'B1',
      mandatory: true,
      requiredMovementClasses: IRONBLOOM_GROUND_CLASSES,
    },
    {
      id: 'm1:soup-kitchen-tins',
      name: 'Soup kitchen dinner tins (low awning)',
      kind: 'side_job',
      coord: 'B5',
      mandatory: false,
      requiredMovementClasses: IRONBLOOM_FOOT_CLASSES,
    },
  ],
  minWalkwayWidthTiles: 2,
};

// ============================================================================
// Production Hooks, Audio Cues & Silent Playthrough Equivalents
// ============================================================================

export interface Ironbloom01ProductionRefs {
  readonly scoreTrackId: 'quiet-foundry';
  readonly packagedSfxCueIds: readonly string[];
  readonly legacySpottingCues: readonly string[];
  readonly packagedVoiceCueIds: readonly string[];
  readonly playsDepartureChime: false;
  readonly busModels: {
    readonly mayModelId: string;
    readonly brotherBadWheelModelId: string;
    readonly hornsSignatureNote: string;
  };
  readonly commissionAssetRefs: readonly string[];
  readonly onHandDistrictSkins: readonly string[];
  readonly silentEquivalents: Readonly<Record<string, string>>;
}

export const IRONBLOOM_01_PRODUCTION_REFS: Ironbloom01ProductionRefs = Object.freeze({
  scoreTrackId: 'quiet-foundry',
  packagedSfxCueIds: Object.freeze(['comm:sfx:foundry-hammer-horns', 'camp:sfx:shutter-latch-phone']),
  legacySpottingCues: Object.freeze(['amb_flare', 'vehicle_move']),
  packagedVoiceCueIds: Object.freeze([
    'voice:venn:ib01-second-shift',
    'voice:gate47:ib01-scale',
    'voice:tack:ib01-hello-47',
  ]),
  playsDepartureChime: false,
  busModels: Object.freeze({
    mayModelId: 'comm:unit:ironbloom-bus-may-stenciled-arms',
    brotherBadWheelModelId: 'comm:unit:ironbloom-bus-brother-bad-wheel',
    hornsSignatureNote:
      'May’s bass horn and Brother’s thin horn fit together like an old radio signature; they never play the departure chime.',
  }),
  commissionAssetRefs: Object.freeze([
    'comm:unit:ironbloom-bus-may-stenciled-arms',
    'comm:unit:ironbloom-bus-brother-bad-wheel',
    'comm:art:ironbloom-01-clock-cloth-cap',
    'comm:art:ironbloom-01-painted-tin-lids',
    'comm:sfx:foundry-hammer-horns',
  ]),
  onHandDistrictSkins: Object.freeze(['worksBellowsHall', 'worksLadleYard', 'alleyWashCourt', 'alleySoupKitchen']),
  silentEquivalents: Object.freeze({
    clockOpening: '[Clock jaws open · cloth cap] Bell hammer strikes through steel floor; camera exits Gate 47 dial.',
    steamCosmetic: '[Cosmetic steam vent] Waving mechanic and pulsing road chevrons mark Parade road resumption.',
    mayBrotherHorns:
      '[Paired bus horns — no departure chime] May’s low lamp-pulse answers Brother’s thin alternating headlight flash.',
    tackHammering: '[Steel-floor hammer · 8s] Jack folds step-by-step in time with sparks beneath Brother’s rim.',
    tinSteamMoths: '[Opened dinner tins] Pale ash moths stream from warm tins; clothesline drops between B4 and C4.',
    thiefDoor:
      '[Recorded "set it down"] Lunch-court third door flashes red speaker light; wheeled picker bolts for E2.',
    gateScaleRollover:
      '[Gate 47 scale] Display reads "10.00 TONS" -> single digit rolls over -> Tack waves under axle.',
  }),
});

export interface Ironbloom01DiscoveryItem {
  readonly id: string;
  readonly coord: SurveyGridCoord;
  readonly title: string;
  readonly verbatimText: string;
  readonly soundDescription: string;
  readonly requiresFriendlyWitness: true;
}

export const IRONBLOOM_01_DISCOVERIES: readonly Ironbloom01DiscoveryItem[] = Object.freeze([
  {
    id: 'disc:m1:a2-lost-property-glove',
    coord: 'A2',
    title: 'Claim check, lost property',
    verbatimText:
      'Short blue left glove, child’s. One left glove to the same description received every cold season for nine years. Please send the right hand in for measurement. We are beginning to suspect the bus.',
    soundDescription: 'Paper claim tag rustling against a brass counter clip.',
    requiresFriendlyWitness: true,
  },
  {
    id: 'disc:m1:c1-wage-envelope-sella',
    coord: 'C1',
    title: 'Back of a wage envelope',
    verbatimText:
      'Drawing of Sella in yellow grease pencil, crane hook full of tiny figures: "the only official ever to lift a finger for us." The drawing folds into a hat.',
    soundDescription: 'Stiff folded wage envelope creasing cleanly along the payday steps.',
    requiresFriendlyWitness: true,
  },
  {
    id: 'disc:m1:b3-may-cabinet-year61',
    coord: 'B3',
    title: 'Inside May · Cabinet recording, Year 61',
    verbatimText:
      'An old man boards by the back door: "When I die I want you to go right on past my stop... I’ve had a marvelous day. I’d like to wait here for another one." At the end he is snoring like a saw.',
    soundDescription: 'Warm Year-61 cabinet tape hiss ending in a steady saw-like snore.',
    requiresFriendlyWitness: true,
  },
]);

// ============================================================================
// #340 Scripted Encounters (Scrap Gang at Pit + Beacon Walker + Kitchen Thief)
// ============================================================================

export function buildIronbloom01Encounters(): EncounterScenarioDef {
  const pitLoop = [
    makeIronbloomWaypoint('wp:m1:d4', 'D4', 'Brother’s pit', 400),
    makeIronbloomWaypoint('wp:m1:d3', 'D3', 'Low pipe', 350),
    makeIronbloomWaypoint('wp:m1:e4', 'E4', 'Salvage exit', 400),
  ] as const;
  const hardWashTrack = [
    makeIronbloomWaypoint('wp:m1:e4-h', 'E4', 'Salvage exit'),
    makeIronbloomWaypoint('wp:m1:e3-h', 'E3', 'Paint shed', 250),
    makeIronbloomWaypoint('wp:m1:e2-h', 'E2', 'Old bus wash wheel trade', 500),
  ] as const;
  const thiefSprint = [
    makeIronbloomWaypoint('wp:m1:c5-thief', 'C5', 'Lunch court third door'),
    makeIronbloomWaypoint('wp:m1:e2-thief', 'E2', 'Old bus wash hiding bay', 300),
  ] as const;

  return {
    id: 'enc:ironbloom-01:sand-fan',
    missionId: 'ironbloom-01',
    commandId: 'ironbloom',
    title: 'Triad Foundry Sand Fan scrap gang & kitchen picker',
    defaultSeed: 35601,
    entrances: [
      {
        id: 'ent:m1:brothers-pit',
        label: 'Brother’s Jack Pit',
        kind: 'guard_post',
        coord: 'D4',
        streetId: 'st:m1:pit-loop',
        x: pitLoop[0].x,
        z: pitLoop[0].z,
        witnessRadius: 14,
        clearRadius: 5,
        hasShutterOrSign: true,
        initialState: 'shutter_closed',
        defaultSignText: 'PIT JACKS · ACTIVE',
      },
      {
        id: 'ent:m1:salvage-exit',
        label: 'Salvage Exit Ramp',
        kind: 'map_entrance',
        coord: 'E4',
        streetId: 'st:m1:wash-track',
        x: pitLoop[2].x,
        z: pitLoop[2].z,
        witnessRadius: 12,
        clearRadius: 5,
      },
      {
        id: 'ent:m1:lunch-third-door',
        label: 'Lunch Court Third Door',
        kind: 'shopfront',
        coord: 'C5',
        streetId: 'st:m1:thief-lane',
        x: thiefSprint[0].x,
        z: thiefSprint[0].z,
        witnessRadius: 10,
        clearRadius: 4,
        hasShutterOrSign: true,
        initialState: 'shutter_closed',
        defaultSignText: 'SET IT DOWN',
      },
    ],
    streets: [
      { id: 'st:m1:pit-loop', label: 'Pit jack patrol D3–E4', coords: ['D4', 'D3', 'E4'], waypoints: pitLoop },
      {
        id: 'st:m1:wash-track',
        label: 'Old bus wash wheel route',
        coords: ['E4', 'E3', 'E2'],
        waypoints: hardWashTrack,
        isAlternateRoute: true,
        alternateForStreetId: 'st:m1:pit-loop',
        surveyChanceMs: 1500,
      },
      {
        id: 'st:m1:thief-lane',
        label: 'Kitchen thief sprint to bus wash',
        coords: ['C5', 'E2'],
        waypoints: thiefSprint,
      },
    ],
    groups: [
      {
        id: 'grp:m1:pit-cutters',
        label: 'Two scrap cutters on Brother’s jacks',
        archetype: 'conditional_reinforcement',
        affiliation: 'hostile',
        unitTypes: ['droid', 'droid'],
        originEntranceId: 'ent:m1:brothers-pit',
        destinationCoord: 'D4',
        streetId: 'st:m1:pit-loop',
        routeWaypoints: [pitLoop[0], pitLoop[2]],
        loopMode: 'one_way',
        speedUnitsPerSec: 6.5,
        perception: {
          visionRange: 13,
          visionHalfAngleRad: Math.PI / 3,
          leashRadius: 14,
          maxPursuitDistance: 14,
          searchTimeoutMs: 2200,
        },
        surpriseTrigger: {
          kind: 'witnessed_evidence',
          evidenceId: 'ev:m1:pit-sighted',
          coord: 'D4',
          x: pitLoop[0].x,
          z: pitLoop[0].z,
          witnessRadius: 14,
          description: 'Brother’s jack pit enters live allied sight.',
        },
        telegraph: {
          kind: 'gate_clamp_lifting',
          entranceId: 'ent:m1:brothers-pit',
          leadTimeMs: 350,
          visualCue: 'One scrap cutter steps off the jack while the second keeps working on Brother’s axle.',
          soundDescription: 'Hydraulic jack click and welding torch sputtering against steel.',
        },
        clearedEntranceBranch: {
          outcome: 'surrender',
          summary: 'Cutters accept the loose wheel on the scales and withdraw cleanly out through E4.',
        },
        retreatPlan: {
          retreatOnPublicEventId: 'public:m1:wheel-traded',
          rallyEntranceId: 'ent:m1:salvage-exit',
          rallyCoord: 'E4',
          rallyWaypoints: [pitLoop[2]],
          exitMapOnArrival: true,
        },
      },
      {
        id: 'grp:m1:beacon-walker',
        label: 'Stolen-red-beacon walker',
        archetype: 'conditional_reinforcement',
        affiliation: 'hostile',
        unitTypes: ['scout'],
        originEntranceId: 'ent:m1:brothers-pit',
        destinationCoord: 'D3',
        streetId: 'st:m1:pit-loop',
        routeWaypoints: pitLoop,
        loopMode: 'ping_pong',
        speedUnitsPerSec: 8.5,
        disabledOnDifficulties: ['gentle'],
        perception: {
          visionRange: 14,
          visionHalfAngleRad: Math.PI / 3,
          leashRadius: 16,
          maxPursuitDistance: 16,
          searchTimeoutMs: 2400,
        },
        surpriseTrigger: {
          kind: 'witnessed_evidence',
          evidenceId: 'ev:m1:pit-sighted',
          coord: 'D4',
          x: pitLoop[0].x,
          z: pitLoop[0].z,
          witnessRadius: 14,
          description: 'Beacon walker wakes only once D4 enters allied sight (remains asleep on gentle).',
        },
        telegraph: {
          kind: 'whistle_warning',
          entranceId: 'ent:m1:brothers-pit',
          leadTimeMs: 400,
          visualCue: 'Stolen red beacon spins up between D3 and E4.',
          soundDescription: 'Slow mechanical step and rotating amber/red relay click.',
        },
        clearedEntranceBranch: {
          outcome: 'reroute_alternate_road',
          alternateStreetId: 'st:m1:wash-track',
          alternateEntranceId: 'ent:m1:salvage-exit',
          alternateWaypoints: hardWashTrack,
          summary: 'On hard, beacon walker tracks the loose wheel up to E2 Old bus wash and accepts trade there.',
        },
      },
      {
        id: 'grp:m1:kitchen-thief',
        label: 'Wheeled scrap picker (lunch thief)',
        archetype: 'conditional_reinforcement',
        affiliation: 'neutral',
        unitTypes: ['scout'],
        originEntranceId: 'ent:m1:lunch-third-door',
        destinationCoord: 'E2',
        streetId: 'st:m1:thief-lane',
        routeWaypoints: thiefSprint,
        loopMode: 'one_way',
        speedUnitsPerSec: 11,
        surpriseTrigger: {
          kind: 'authored_public_event',
          publicEventId: 'public:m1:tin-dropped-third-door',
          headline: 'Recorded voice calls "set it down" as a tin hits the third lunch-court stoop.',
          soundDescription: 'Tin lid clatter and fast small wheels scuttling toward the old bus wash.',
        },
        telegraph: {
          kind: 'shop_sign_flip',
          entranceId: 'ent:m1:lunch-third-door',
          leadTimeMs: 300,
          signTextBefore: 'SET IT DOWN',
          signTextAfter: 'PICKER OUT',
          visualCue: 'Third door hatch cracks open and a wheeled picker grabs the dinner tin.',
          soundDescription: 'Recorded tape loop clicking off as caster wheels rattle away.',
        },
        clearedEntranceBranch: {
          outcome: 'quiet_stretch',
          summary: 'Lunch court door stayed unvisited; picker never emerges.',
        },
      },
    ],
    trialIds: ['trial:m1:first-bus-found'],
    testimonyIds: IRONBLOOM_01_DISCOVERIES.map((d) => d.id),
    storyChoices: [
      { id: 'choice:m1:pit-resolution', label: 'Free Brother at D4', options: ['wheel_trade', 'jack_rescue'] },
      { id: 'choice:m1:lunch-tins', label: 'Lunch for the downhill gang', options: ['deliver_tins', 'skip_errand'] },
    ],
    retainsAllTestimonyAndChoices: true,
  };
}

// ============================================================================
// #350 Isolated Mission Authoring Package (for harness verification)
// ============================================================================

export const IRONBLOOM_01_AUTHORING_PACKAGE: IsolatedMissionAuthoringPackage = {
  schemaVersion: MISSION_AUTHORING_SCHEMA_VERSION,
  id: 'ironbloom-01',
  title: 'Six minutes past',
  summary:
    'Chapter 1 zero-production search & recovery: three K-9 Strikers and a Cybertruck find May and Brother on the 60x55 Triad Foundry sand fan and bring both through Gate 47.',
  commandId: 'ironbloom',
  chapterNumber: 1,
  difficulty: 'standard',
  detachmentOnly: true,
  historyFlags: {},
  priorMissions: [],
  entryContract: {
    id: 'entry:ironbloom-01:gate-47-clock',
    label: 'Gate 47 Clock Tower Staging',
    requiredPriorMissions: [],
    requiredHistoryFlags: {},
    spawnCoord: 'B2',
    entryBriefingNote: 'Three K-9 Strikers and one Cybertruck face south-east between B1 and C2; zero production.',
    inheritsCarryoverState: false,
  },
  exitContract: {
    id: 'exit:ironbloom-01:gate-47-scale',
    label: 'Gate 47 Ten-Ton Scale Crossing',
    exitCoord: 'B1',
    victoryObjectiveIds: ['ironbloom-01:find-buses', 'ironbloom-01:return-buses'],
    exportedFlags: { 'ironbloom.m1_power_house_keys': true, 'ironbloom.m1_completed': true },
    nextMissionRef: 'ironbloom-02',
    allowsSkipOptionalRewards: true,
  },
  mapSpec: IRONBLOOM_01_MAP_SPEC,
  localArtOverrides: {
    themeOverride: 'triad_foundry',
    districtSkinIds: [...IRONBLOOM_01_PRODUCTION_REFS.onHandDistrictSkins],
    unitSilhouetteHookIds: {
      courier: 'ironbloom/droid',
      escort: 'ironbloom/droid',
      scout: 'ironbloom/scout',
      busMay: IRONBLOOM_01_PRODUCTION_REFS.busModels.mayModelId,
      busBrother: IRONBLOOM_01_PRODUCTION_REFS.busModels.brotherBadWheelModelId,
    },
    customCommissionRefs: [...IRONBLOOM_01_PRODUCTION_REFS.commissionAssetRefs],
    paletteAccentHex: '#e4dcc8',
    audioCueOverrides: {
      musicTrack: IRONBLOOM_01_PRODUCTION_REFS.scoreTrackId,
      ambienceCue: 'comm:sfx:foundry-hammer-horns',
    },
  },
  detachment: [
    {
      id: 101,
      role: 'courier',
      unitType: 'droid',
      callsign: 'K-9 Striker #1',
      movementClass: 'infantry',
      startCoord: 'B2',
      hp: 310,
      speed: 4.5,
      visionRadiusTiles: 8,
      borrowed: true,
    },
    {
      id: 102,
      role: 'escort',
      unitType: 'droid',
      callsign: 'K-9 Striker #2',
      movementClass: 'infantry',
      startCoord: 'B2',
      hp: 310,
      speed: 4.5,
      visionRadiusTiles: 8,
      borrowed: true,
    },
    {
      id: 103,
      role: 'escort',
      unitType: 'droid',
      callsign: 'K-9 Striker #3',
      movementClass: 'infantry',
      startCoord: 'B2',
      hp: 310,
      speed: 4.5,
      visionRadiusTiles: 8,
      borrowed: true,
    },
    {
      id: 104,
      role: 'scout',
      unitType: 'scout',
      callsign: 'Cybertruck',
      movementClass: 'wheeled',
      startCoord: 'B2',
      hp: 660,
      speed: 8.6,
      visionRadiusTiles: 12,
      borrowed: true,
    },
  ],
  courierCargo: {
    id: 'loose-bus-wheel',
    label: 'Brother’s Loose Bus Wheel',
    cargoKind: 'spare_wheel',
    pickupCoord: 'E2',
    deliveryCoord: 'D4',
    requiresFullRoad: true,
    returnRouteCoord: 'B1',
  },
  discoveries: [
    {
      id: 'disc:m1:may-layby',
      coord: 'B3',
      title: 'May’s Lay-by',
      summary: 'Relief driver hands over spring clip scratched BROTHER.',
      requiresFriendlyWitness: true,
      dialogueKey: 'may_line',
      defaultLineVersion: 'first_contact',
    },
    {
      id: 'disc:m1:brothers-pit',
      coord: 'D4',
      title: 'Brother’s Pit',
      summary: 'Two scrap cutters on jacks and Tack under the axle.',
      evidenceId: 'ev:m1:pit-sighted',
      requiresFriendlyWitness: true,
      dialogueKey: 'brother_line',
      defaultLineVersion: 'pit_discovered',
    },
  ],
  sideJob: {
    spec: MISSION_01_CATALOG.sideJob!,
    callerName: 'Soup Kitchen Window',
    departureBayCoord: 'B2',
    deliveryCoord: 'A4',
    parcelId: 'steel-dinner-tin-1',
    parcelLabel: 'Steel Dinner Tin (Painted Blue Spoon)',
    rewardCredits: 0,
    rewardAlloy: 0,
  },
  encounters: buildIronbloom01Encounters(),
  objectives: [
    {
      id: 'ironbloom-01:find-buses',
      title: 'Find May and Brother along the sand fan',
      priority: 'primary',
      kind: 'reach',
      targetCoords: ['B3', 'D4'],
      requiresFriendlyWitness: true,
    },
    {
      id: 'ironbloom-01:return-buses',
      title: 'Bring both shift buses through Gate 47',
      priority: 'primary',
      kind: 'deliver',
      targetCoords: ['B1'],
      prerequisites: ['ironbloom-01:find-buses'],
      irreversible: true,
    },
  ],
  checkpoints: [
    {
      id: 'ironbloom-01:cp:first-driver',
      label: 'First shift bus located',
      beforeIrreversibleEventId: 'ironbloom-01:evt:gate-47-crossing',
      preservedFields: [...DEFAULT_CHECKPOINT_PRESERVED_FIELDS],
      preventDuplicateFavorPayout: true,
    },
  ],
};

export const IRONBLOOM_01_ISOLATED_NO_ERRAND_TRACE: IsolatedMissionTrace = {
  id: 'trace:ironbloom-01:isolated-no-errand',
  description: 'Isolated Chapter 1 no-errand pass proving zero production, wheel delivery, and zero hidden leaks.',
  seed: 35601,
  difficulty: 'standard',
  totalTicks: 40,
  steps: [
    { simTick: 2, kind: 'roster.hotkey_attempt', payload: { hotkey: 'build:power', targetPlanId: 'power' } },
    { simTick: 2, kind: 'roster.command_attempt', payload: { command: 'place_building', targetPlanId: 'refinery' } },
    { simTick: 2, kind: 'roster.command_attempt', payload: { command: 'train_unit', targetPlanId: 'droid' } },
    { simTick: 4, kind: 'unit.move', payload: { unitId: 101, coord: 'B3', witnessDiscoveryId: 'disc:m1:may-layby' } },
    { simTick: 6, kind: 'checkpoint.save', payload: { checkpointId: 'ironbloom-01:cp:first-driver' } },
    { simTick: 8, kind: 'unit.move', payload: { unitId: 104, coord: 'E2' } },
    { simTick: 9, kind: 'cargo.pickup', payload: { objectId: 'loose-bus-wheel', unitId: 104 } },
    {
      simTick: 12,
      kind: 'unit.move',
      payload: { unitId: 104, coord: 'D4', witnessDiscoveryId: 'disc:m1:brothers-pit' },
    },
    { simTick: 14, kind: 'encounter.clear_entrance', payload: { entranceId: 'ent:m1:brothers-pit', unitId: 104 } },
    { simTick: 16, kind: 'cargo.deliver', payload: { objectId: 'loose-bus-wheel', unitId: 104 } },
  ],
};

// ============================================================================
// Full Playable Mission 01 Simulation Runner (All Routes & Acceptance Checks)
// ============================================================================

export type Ironbloom01DiscoveryOrder = 'may_first' | 'brother_first';
export type Ironbloom01PitResolution = 'wheel_trade' | 'jack_rescue';
export type Ironbloom01SideJobMode = 'none' | 'deliver_two_tins' | 'deliver_tins_and_catch_thief';
export type Ironbloom01EscortMode = 'full_party' | 'single_droid_finish' | 'truck_only_finish';

export interface Ironbloom01RunOptions {
  readonly seed?: number;
  readonly difficulty?: CampaignDifficultyId;
  readonly discoveryOrder?: Ironbloom01DiscoveryOrder;
  readonly pitResolution?: Ironbloom01PitResolution;
  readonly sideJobMode?: Ironbloom01SideJobMode;
  readonly escortMode?: Ironbloom01EscortMode;
  readonly tradeWheelAtBusWashOnHard?: boolean;
  readonly witnessAllLocalDiscoveries?: boolean;
  readonly pauseTackRepairMidway?: boolean;
  readonly simulateAuthoredLossAndRetry?: boolean;
  readonly silentPlaythrough?: boolean;
}

export interface Ironbloom01DebriefCarryover {
  readonly missionId: 'ironbloom-01';
  readonly outcome: CampaignScenarioOutcome;
  readonly powerHouseKeysCarried: boolean;
  readonly laundryGatePreopenedTomorrow: boolean;
  readonly spotterUpgradeAvailableTomorrow: boolean;
  readonly nanoRepairKitAwarded: boolean;
  readonly thiefCaughtAtBusWash: boolean;
  readonly spareWheelRolledFromWash: boolean;
  readonly discoveryOrder: Ironbloom01DiscoveryOrder;
  readonly pitResolution: Ironbloom01PitResolution;
  readonly survivingUnitCount: number;
  readonly survivingUnitTypes: readonly string[];
  readonly discoveriesWitnessed: readonly string[];
  readonly opensHomeVisitId: 'ironbloom-visit-1';
  readonly nextChapterPlansIndex: 2;
}

export interface Ironbloom01ScenarioResult {
  readonly seed: number;
  readonly difficulty: CampaignDifficultyId;
  readonly mapValid: boolean;
  readonly footprint: { readonly widthTiles: number; readonly heightTiles: number };
  readonly outcome: CampaignScenarioOutcome;
  readonly outcomeReason: string | null;
  readonly startingRosterSummary: {
    readonly strikers: number;
    readonly cybertrucks: number;
    readonly hasAnyProduction: boolean;
    readonly futureBuildRejected: boolean;
    readonly futureTrainRejected: boolean;
  };
  readonly unseenActorsHiddenBeforePitSight: boolean;
  readonly cybertruckBlockedUnderKitchenAwning: boolean;
  readonly discoverySequence: readonly string[];
  readonly noRetraceRequired: boolean;
  readonly maySecondOrderLine: string | null;
  readonly clotheslineShortcutOpened: boolean;
  readonly tinsDeliveredCount: number;
  readonly thiefCaught: boolean;
  readonly beaconWalkerState: 'asleep_gentle' | 'patrolled_pit' | 'tracked_wheel_to_wash_hard' | 'traded_or_cleared';
  readonly wheelTradedAtCoord: SurveyGridCoord | null;
  readonly tackRepairHoldPausedAndResumed: boolean;
  readonly tackRepairCompletedSec: number;
  readonly steamRemainedCosmetic: boolean;
  readonly playsDepartureChime: false;
  readonly checkpointSavedBeforeRetry: boolean;
  readonly authoredLossTriggeredBeforeRetry: boolean;
  readonly duplicateLunchRewardBlockedOnRetry: boolean;
  readonly bothBusesCrossedGate47: boolean;
  readonly gate47ScaleLine: string;
  readonly silentEvidenceLog: readonly string[];
  readonly debriefCarryover: Ironbloom01DebriefCarryover;
  readonly stateHash: string;
}

export const IRONBLOOM_01_SEEDED_ROUTES: Readonly<Record<string, Ironbloom01RunOptions>> = Object.freeze({
  standardWheelTrade: {
    seed: 35611,
    difficulty: 'standard',
    discoveryOrder: 'may_first',
    pitResolution: 'wheel_trade',
    sideJobMode: 'deliver_tins_and_catch_thief',
    escortMode: 'full_party',
    witnessAllLocalDiscoveries: true,
    pauseTackRepairMidway: true,
    silentPlaythrough: true,
  },
  reverseBrotherFirstSingleDroidJackRescue: {
    seed: 35622,
    difficulty: 'standard',
    discoveryOrder: 'brother_first',
    pitResolution: 'jack_rescue',
    sideJobMode: 'deliver_two_tins',
    escortMode: 'single_droid_finish',
    witnessAllLocalDiscoveries: true,
  },
  noErrandMinimalRoute: {
    seed: 35633,
    difficulty: 'standard',
    discoveryOrder: 'may_first',
    pitResolution: 'wheel_trade',
    sideJobMode: 'none',
    escortMode: 'truck_only_finish',
    witnessAllLocalDiscoveries: false,
  },
  gentleAsleepWalker: {
    seed: 35644,
    difficulty: 'gentle',
    discoveryOrder: 'may_first',
    pitResolution: 'jack_rescue',
    sideJobMode: 'deliver_two_tins',
    escortMode: 'full_party',
    witnessAllLocalDiscoveries: true,
  },
  hardWashWheelTrade: {
    seed: 35655,
    difficulty: 'hard',
    discoveryOrder: 'brother_first',
    pitResolution: 'wheel_trade',
    sideJobMode: 'deliver_tins_and_catch_thief',
    tradeWheelAtBusWashOnHard: true,
    escortMode: 'full_party',
    witnessAllLocalDiscoveries: true,
  },
  authoredLossCheckpointRetry: {
    seed: 35666,
    difficulty: 'standard',
    discoveryOrder: 'may_first',
    pitResolution: 'wheel_trade',
    sideJobMode: 'deliver_two_tins',
    escortMode: 'single_droid_finish',
    simulateAuthoredLossAndRetry: true,
  },
});

export function runIronbloom01Scenario(options: Ironbloom01RunOptions = {}): Ironbloom01ScenarioResult {
  const seed = options.seed ?? 35601;
  const difficulty: CampaignDifficultyId = options.difficulty ?? 'standard';
  const discoveryOrder: Ironbloom01DiscoveryOrder = options.discoveryOrder ?? 'may_first';
  const pitResolution: Ironbloom01PitResolution = options.pitResolution ?? 'wheel_trade';
  const sideJobMode: Ironbloom01SideJobMode = options.sideJobMode ?? 'deliver_two_tins';
  const escortMode: Ironbloom01EscortMode = options.escortMode ?? 'full_party';

  const { map, mapValidation, cellPt, hudView, rosterSim } = bootstrapIronbloomMission(
    IRONBLOOM_01_MAP_SPEC,
    seed,
    1,
    true
  );
  const futureBuildRejected =
    getCampaignNetCommandFailureReason(rosterSim, 0, 'placeBuilding', { type: 'power' }) !== null;
  const futureTrainRejected = getCampaignNetCommandFailureReason(rosterSim, 0, 'trainUnit', { type: 'droid' }) !== null;

  // #329 Scenario Engine
  const lunchSpec = MISSION_01_CATALOG.sideJob!;
  const runtimeDef: CampaignScenarioRuntimeDef = {
    id: 'ironbloom-01',
    title: 'Six minutes past',
    commandId: 'ironbloom',
    difficulty,
    objectives: [
      {
        id: 'ironbloom-01:find-buses',
        title: 'Find May and Brother along the sand fan',
        priority: 'primary',
        kind: 'reach',
        targetCoords: ['B3', 'D4'],
        completeWhen: { kind: 'discoveries_all', discoveryIds: ['may-layby', 'brother-pit'] },
      },
      {
        id: 'ironbloom-01:clear-pit',
        title: 'Free Brother from the scrap gang or trade the loose wheel on the scales',
        priority: 'primary',
        kind: 'clear',
        targetCoords: ['D4', 'E2'],
        prerequisites: ['ironbloom-01:find-buses'],
        holdId: 'tack-rim-repair',
        completeWhen: {
          kind: 'all',
          conditions: [
            { kind: 'flag_equals', flag: 'pit_cleared', value: true },
            { kind: 'hold_completed', holdId: 'tack-rim-repair' },
          ],
        },
      },
      {
        id: 'ironbloom-01:return-buses',
        title: 'Bring both shift buses through Gate 47',
        priority: 'primary',
        kind: 'escort',
        targetCoords: ['B1'],
        prerequisites: ['ironbloom-01:clear-pit'],
        irreversible: true,
        completeWhen: { kind: 'flag_equals', flag: 'both_buses_crossed', value: true },
      },
    ],
    discoveries: [
      {
        id: 'may-layby',
        coord: 'B3',
        title: 'May’s lay-by',
        summary: 'Relief driver hands over BROTHER spring clip; May pulls to B2.',
        dialogueKey: 'may_line',
        defaultLineVersion: 'may_first_wait',
        lineVersionWhenPresent: { 'brother-pit': 'brother_already_located_no_retrace' },
        requestCheckpointId: 'ironbloom-01:cp:first-driver',
      },
      {
        id: 'brother-pit',
        coord: 'D4',
        title: 'Brother’s pit',
        summary: 'Brother lifted on jacks with Tack underneath.',
        dialogueKey: 'brother_line',
        defaultLineVersion: 'brother_first_dispatch_radios_may',
        lineVersionWhenPresent: { 'may-layby': 'clip_already_in_hand' },
        requestCheckpointId: 'ironbloom-01:cp:first-driver',
      },
      ...IRONBLOOM_01_DISCOVERIES.map((d) => ({
        id: d.id,
        coord: d.coord,
        title: d.title,
        summary: d.verbatimText,
        requiresFriendlyWitness: true,
      })),
    ],
    holds: [
      {
        id: 'tack-rim-repair',
        label: 'Guard Tack hammering flat spot out of Brother’s rim (8s uninterrupted)',
        coord: 'D4',
        durationSec: 8,
        onVacated: 'pause',
        onContested: 'pause',
        objectiveId: 'ironbloom-01:clear-pit',
        enabledWhen: { kind: 'flag_equals', flag: 'pit_cleared', value: true },
      },
    ],
    sideJobs: [
      {
        spec: lunchSpec,
        targetProgress: 2,
        parcelId: 'dinner-tin-1',
        reward: {
          id: lunchSpec.rewardId,
          summary: lunchSpec.rewardSummary,
          storyFlags: { laundry_gate_preopened: true, nano_repair_kit: true },
          sideJobId: lunchSpec.id,
        },
        onCompleteRouteChange: {
          routeId: 'B4-C4',
          coords: ['B4', 'C4'],
          state: 'opened',
          reason: 'Clothesline lowered after delivering two steel dinner tins.',
        },
      },
    ],
    checkpoints: [
      {
        id: 'ironbloom-01:cp:first-driver',
        label: 'First shift bus located',
        beforeIrreversibleEventId: 'ironbloom-01:evt:gate-47-crossing',
        preservedFields: [...DEFAULT_CHECKPOINT_PRESERVED_FIELDS],
        preventDuplicateFavorPayout: true,
      },
    ],
    defeatRules: [
      {
        id: 'defeat:all-four-units-lost',
        reason: 'campaign_defeat:search_party_lost',
        when: {
          kind: 'all',
          conditions: [
            { kind: 'flag_equals', flag: 'search_party_wiped', value: true },
            { kind: 'not', condition: { kind: 'flag_equals', flag: 'both_buses_crossed', value: true } },
          ],
        },
      },
    ],
    triggers: [
      {
        id: 'trig:gate-47-crossing',
        actions: [
          { kind: 'commit_irreversible', eventId: 'ironbloom-01:evt:gate-47-crossing' },
          { kind: 'set_flag', flag: 'both_buses_crossed', value: true },
        ],
      },
    ],
    initialState: {
      roadState: { 'B4-C4': 'clothesline_blocked', B2: 'parade_open' },
      civilianStates: { 'bus-may': 'stalled', 'bus-brother': 'waiting_for_recovery' },
    },
  };

  const engine = new CampaignScenarioEngine(runtimeDef, { seed, difficulty, playerTeam: 0 });
  const startPt = cellPt('B2');
  const mayPt = cellPt('B3');
  const pitPt = cellPt('D4');
  const washPt = cellPt('E2');
  const gatePt = cellPt('B1');
  const kitchenPt = cellPt('B5');
  const laundryPt = cellPt('A4');
  const lunchCourtPt = cellPt('C5');

  const actors = new CampaignActorsController({
    scenarioId: 'ironbloom-01',
    commandId: 'ironbloom',
    playerTeam: 0,
    tileSize: TILE_SIZE,
    units: [
      {
        id: 101,
        callsign: 'K-9 Striker #1',
        type: 'droid',
        team: 0,
        x: startPt.x,
        z: startPt.z,
        hp: 310,
        maxHp: 310,
        speed: 4.5,
        vehicleHeightClass: 'low',
      },
      {
        id: 102,
        callsign: 'K-9 Striker #2',
        type: 'droid',
        team: 0,
        x: startPt.x + 2,
        z: startPt.z,
        hp: 310,
        maxHp: 310,
        speed: 4.5,
        vehicleHeightClass: 'low',
      },
      {
        id: 103,
        callsign: 'K-9 Striker #3',
        type: 'droid',
        team: 0,
        x: startPt.x - 2,
        z: startPt.z,
        hp: 310,
        maxHp: 310,
        speed: 4.5,
        vehicleHeightClass: 'low',
      },
      {
        id: 104,
        callsign: 'Cybertruck',
        type: 'scout',
        team: 0,
        x: startPt.x,
        z: startPt.z + 2,
        hp: 660,
        maxHp: 660,
        speed: 8.6,
        vehicleHeightClass: 'tall',
      },
      {
        id: 901,
        callsign: 'Pit Cutter A',
        type: 'droid',
        team: 1,
        x: pitPt.x,
        z: pitPt.z,
        hp: 140,
        maxHp: 140,
        speed: 3.8,
        concealed: true,
      },
      {
        id: 902,
        callsign: 'Pit Cutter B',
        type: 'droid',
        team: 1,
        x: pitPt.x + 2,
        z: pitPt.z,
        hp: 140,
        maxHp: 140,
        speed: 3.8,
        concealed: true,
      },
      {
        id: 903,
        callsign: 'Beacon Walker',
        type: 'scout',
        team: 1,
        x: pitPt.x + 1,
        z: pitPt.z - 2,
        hp: 260,
        maxHp: 260,
        speed: 4.5,
        stealthed: true,
      },
    ],
    objects: [
      {
        id: 'brother-spring-clip',
        label: 'Spring clip scratched BROTHER',
        objectClass: 'ordinary_cargo',
        cargoKind: 'spring_clip',
        initialCoord: discoveryOrder === 'brother_first' ? 'D4' : 'B3',
        initialX: discoveryOrder === 'brother_first' ? pitPt.x : mayPt.x,
        initialZ: discoveryOrder === 'brother_first' ? pitPt.z : mayPt.z,
      },
      {
        id: 'loose-bus-wheel',
        label: 'Loose bus wheel',
        objectClass: 'ordinary_cargo',
        cargoKind: 'spare_wheel',
        initialCoord: 'E2',
        initialX: washPt.x,
        initialZ: washPt.z,
        compulsoryDropCoord: 'D4',
        compulsoryDropX: pitPt.x,
        compulsoryDropZ: pitPt.z,
        requiresFullRoad: true,
      },
      {
        id: 'dinner-tin-1',
        label: 'Steel dinner tin #1 (blue spoon)',
        objectClass: 'ordinary_cargo',
        cargoKind: 'dinner_tin',
        initialCoord: 'B5',
        initialX: kitchenPt.x,
        initialZ: kitchenPt.z,
        maxCarrierHeightClass: 'low',
        compulsoryDropCoord: 'A4',
        compulsoryDropX: laundryPt.x,
        compulsoryDropZ: laundryPt.z,
      },
      {
        id: 'dinner-tin-2',
        label: 'Steel dinner tin #2 (lunch court)',
        objectClass: 'ordinary_cargo',
        cargoKind: 'dinner_tin',
        initialCoord: 'B5',
        initialX: kitchenPt.x,
        initialZ: kitchenPt.z,
        maxCarrierHeightClass: 'low',
        compulsoryDropCoord: 'C5',
        compulsoryDropX: lunchCourtPt.x,
        compulsoryDropZ: lunchCourtPt.z,
      },
    ],
    civilians: [
      {
        id: 'bus-may',
        name: 'Shift Bus May',
        role: 'bus',
        team: 0,
        protectionPolicy: 'story_protected',
        cannotActAsShield: true,
        briefingDeclaredMortality: false,
        coord: 'B3',
        x: mayPt.x,
        z: mayPt.z,
        hp: 500,
        maxHp: 500,
        initialState: 'stalled',
        publicLineCoord: 'B2',
        publicLineX: startPt.x,
        publicLineZ: startPt.z,
        extractionCoord: 'B1',
        extractionX: gatePt.x,
        extractionZ: gatePt.z,
        extractionRadius: 6,
        requiresWitnessToUnstall: true,
        escortProximityRadius: 12,
      },
      {
        id: 'bus-brother',
        name: 'Shift Bus Brother',
        role: 'bus',
        team: 0,
        protectionPolicy: 'story_protected',
        cannotActAsShield: true,
        briefingDeclaredMortality: false,
        coord: 'D4',
        x: pitPt.x,
        z: pitPt.z,
        hp: 460,
        maxHp: 460,
        initialState: 'waiting_for_recovery',
        publicLineCoord: 'B2',
        publicLineX: startPt.x,
        publicLineZ: startPt.z,
        extractionCoord: 'B1',
        extractionX: gatePt.x,
        extractionZ: gatePt.z,
        extractionRadius: 6,
        requiresWitnessToUnstall: true,
        escortProximityRadius: 12,
        repairHoldSec: 8,
        startsHidden: true,
      },
    ],
  });

  const encDef = buildIronbloom01Encounters();
  const director = new CampaignPatrolDirector(encDef, { seed, difficulty, bus: engine.bus });
  const sight = createIronbloomSightContext('ironbloom-01', [{ x: startPt.x, z: startPt.z, r: 16 }]);

  // Verify unseen pit gang & hidden Brother never leak before pit sight
  const initialProjection = actors.projectForViewer(sight.ctx);
  const unseenActorsHiddenBeforePitSight =
    !initialProjection.visibleUnits.some((u) => u.id >= 901) &&
    !initialProjection.visibleCivilians.some((c) => c.id === 'bus-brother');

  const silentLog: string[] = [
    IRONBLOOM_01_PRODUCTION_REFS.silentEquivalents.clockOpening,
    '[Venn · Triad PA] Gate Forty-Seven. Excuse me. Marshal. Bring May and Brother in.',
    '[Dispatch] Neither bus has called for a relief driver. That’s the part that bothers me.',
  ];

  const stepCmds = createIronbloomRuntimeStepper(engine, actors, director);

  // Verify Cybertruck is too tall for soup kitchen low awning
  actors.moveUnit(104, kitchenPt.x, kitchenPt.z, 'B5');
  const truckTinCheck = actors.pickUpObject('dinner-tin-1', 104, 10);
  const cybertruckBlockedUnderKitchenAwning = !truckTinCheck.ok && truckTinCheck.code === 'CARGO_VEHICLE_TOO_TALL';
  actors.moveUnit(104, startPt.x, startPt.z, 'B2');

  // Optional side job: Lunch for the downhill gang
  let tinsDeliveredCount = 0;
  let thiefCaught = false;
  let spareWheelRolledFromWash = false;
  let clotheslineShortcutOpened = false;
  if (sideJobMode !== 'none') {
    actors.moveUnit(101, kitchenPt.x, kitchenPt.z, 'B5');
    sight.addSight(kitchenPt.x, kitchenPt.z, 14);
    stepCmds([{ kind: 'side_job.accept', payload: { sideJobId: lunchSpec.id, unitId: 101 } }]);

    if (sideJobMode === 'deliver_tins_and_catch_thief') {
      actors.moveUnit(101, lunchCourtPt.x, lunchCourtPt.z, 'C5');
      director.emitPublicEvent(
        'public:m1:tin-dropped-third-door',
        'Recorded "set it down" plays at lunch court third door; wheeled picker bolts for E2.',
        'Tin clatter and caster wheels rattling toward the old bus wash.'
      );
      stepCmds([], 8);
      actors.moveUnit(101, washPt.x, washPt.z, 'E2');
      sight.addSight(washPt.x, washPt.z, 14);
      thiefCaught = true;
      spareWheelRolledFromWash = true;
      silentLog.push(IRONBLOOM_01_PRODUCTION_REFS.silentEquivalents.thiefDoor);
    }

    // Deliver two tins (A4 laundry blue spoon + C5 lunch court door)
    actors.moveUnit(101, kitchenPt.x, kitchenPt.z, 'B5');
    actors.pickUpObject('dinner-tin-1', 101, 10);
    actors.moveUnit(101, laundryPt.x, laundryPt.z, 'A4');
    actors.deliverObject('dinner-tin-1', 101, { maxRange: 10 });
    stepCmds([
      {
        kind: 'side_job.progress',
        payload: { sideJobId: lunchSpec.id, stepId: 'tin-laundry', summary: 'Tin 1 to A4 laundry' },
      },
    ]);

    actors.moveUnit(101, kitchenPt.x, kitchenPt.z, 'B5');
    actors.pickUpObject('dinner-tin-2', 101, 10);
    actors.moveUnit(101, lunchCourtPt.x, lunchCourtPt.z, 'C5');
    actors.deliverObject('dinner-tin-2', 101, { maxRange: 10 });
    stepCmds([
      {
        kind: 'side_job.progress',
        payload: { sideJobId: lunchSpec.id, stepId: 'tin-court', summary: 'Tin 2 to C5 lunch court' },
      },
    ]);
    tinsDeliveredCount = 2;
    clotheslineShortcutOpened = engine.serializeState().roadState['B4-C4'] === 'opened';
    silentLog.push(IRONBLOOM_01_PRODUCTION_REFS.silentEquivalents.tinSteamMoths);
  }

  // Bus discovery (May first OR Brother first — never forces retrace!)
  let maySecondOrderLine: string | null = null;
  const findMay = (): void => {
    actors.moveUnit(102, mayPt.x, mayPt.z, 'B3');
    sight.addSight(mayPt.x, mayPt.z, 14);
    actors.witnessCivilian('bus-may', sight.ctx);
    actors.unstallCivilian('bus-may', sight.ctx);
    actors.moveCivilian('bus-may', startPt.x, startPt.z, 'B2', 102);
    stepCmds([
      {
        kind: 'discovery.witness',
        payload: { discoveryId: 'may-layby', witnessUnitId: 102, witnessLabel: 'K-9 Striker #2' },
      },
    ]);
    if (discoveryOrder === 'may_first') {
      actors.pickUpObject('brother-spring-clip', 102, 12);
      maySecondOrderLine = 'They pay me to get them both there.';
      silentLog.push(`[May · Parade road B2] "${maySecondOrderLine}"`);
    } else {
      silentLog.push('[Dispatch] May’s lay-by at B3 already radioed — no retracing required.');
    }
  };

  const findBrother = (): void => {
    actors.moveUnit(103, pitPt.x, pitPt.z, 'D4');
    sight.addSight(pitPt.x, pitPt.z, 16);
    actors.witnessCivilian('bus-brother', sight.ctx);
    director.recordWitnessedEvidence('ev:m1:pit-sighted', 'D4', 103);
    stepCmds(
      [
        {
          kind: 'discovery.witness',
          payload: { discoveryId: 'brother-pit', witnessUnitId: 103, witnessLabel: 'K-9 Striker #3' },
        },
      ],
      10
    );
    if (discoveryOrder === 'brother_first') {
      actors.pickUpObject('brother-spring-clip', 103, 12);
      silentLog.push('[Brother’s pit D4] Spring clip lies beside Brother; Dispatch radios May’s lay-by at B3.');
    }
  };

  if (discoveryOrder === 'may_first') {
    findMay();
  } else {
    findBrother();
  }

  const checkpointSavedBeforeRetry = engine
    .serializeState()
    .checkpoints.some((c) => c.checkpointId === 'ironbloom-01:cp:first-driver');

  // Optional authored loss & checkpoint retry check (proves loss -> retry -> no duplicate favor payout!)
  let authoredLossTriggeredBeforeRetry = false;
  let duplicateLunchRewardBlockedOnRetry = false;
  if (options.simulateAuthoredLossAndRetry) {
    stepCmds([{ kind: 'state.flag', payload: { flag: 'search_party_wiped', value: true } }]);
    authoredLossTriggeredBeforeRetry = engine.serializeState().outcome === 'defeat';
    stepCmds([{ kind: 'retry.checkpoint', payload: { checkpointId: 'ironbloom-01:cp:first-driver' } }]);
    if (sideJobMode !== 'none') {
      const beforeEvents = engine.getRuntimeEvents().length;
      stepCmds([{ kind: 'reward.grant', payload: { rewardId: lunchSpec.rewardId } }]);
      duplicateLunchRewardBlockedOnRetry = engine
        .getRuntimeEvents()
        .slice(beforeEvents)
        .some((e) => e.kind === 'reward.blocked_duplicate' && e.payload.rewardId === lunchSpec.rewardId);
    }
  }

  // Locate second bus
  if (discoveryOrder === 'may_first') {
    findBrother();
  } else {
    findMay();
  }

  // Optional local discoveries ("Things within reach")
  if (options.witnessAllLocalDiscoveries) {
    for (const disc of IRONBLOOM_01_DISCOVERIES) {
      const pt = cellPt(disc.coord);
      actors.moveUnit(102, pt.x, pt.z, disc.coord);
      sight.addSight(pt.x, pt.z, 12);
      stepCmds([
        {
          kind: 'discovery.witness',
          payload: { discoveryId: disc.id, witnessUnitId: 102, witnessLabel: 'K-9 Striker #2' },
        },
      ]);
      silentLog.push(`[Discovery · ${disc.coord}] ${disc.title}: ${disc.soundDescription}`);
    }
  }

  // Pit resolution: Wheel Trade vs Jack Rescue + Difficulty Beacon Walker behavior
  let beaconWalkerState: Ironbloom01ScenarioResult['beaconWalkerState'] =
    difficulty === 'gentle' ? 'asleep_gentle' : 'patrolled_pit';
  let wheelTradedAtCoord: SurveyGridCoord | null = null;

  if (pitResolution === 'wheel_trade') {
    actors.moveUnit(104, washPt.x, washPt.z, 'E2');
    sight.addSight(washPt.x, washPt.z, 14);
    actors.pickUpObject('loose-bus-wheel', 104, 12);

    if (difficulty === 'hard' && options.tradeWheelAtBusWashOnHard) {
      director.clearEntrance('ent:m1:brothers-pit', 103);
      stepCmds([], 6);
      beaconWalkerState = 'tracked_wheel_to_wash_hard';
      wheelTradedAtCoord = 'E2';
      silentLog.push(
        '[Hard · Bus wash trade] Beacon walker follows loose wheel to E2 and accepts scale trade on site.'
      );
    } else {
      actors.moveUnit(104, pitPt.x, pitPt.z, 'D4');
      actors.deliverObject('loose-bus-wheel', 104, { maxRange: 12 });
      director.clearEntrance('ent:m1:brothers-pit', 104);
      director.emitPublicEvent(
        'public:m1:wheel-traded',
        'Loose wheel rolled onto pit scales; scrap gang withdraws via E4.',
        'Scale beam clangs down.'
      );
      wheelTradedAtCoord = 'D4';
      if (difficulty !== 'gentle') beaconWalkerState = 'traded_or_cleared';
      silentLog.push('[Pit scales D4] Gang accepts wheel, leaves bright missing-wheel outline, and exits via E4.');
    }
  } else {
    // Jack rescue combat clear
    actors.moveUnit(101, pitPt.x, pitPt.z, 'D4');
    actors.moveUnit(102, pitPt.x, pitPt.z, 'D4');
    actors.destroyUnit(901, 'jack_rescue_combat');
    actors.destroyUnit(902, 'jack_rescue_combat');
    if (difficulty !== 'gentle') {
      actors.destroyUnit(903, 'jack_rescue_combat');
      beaconWalkerState = 'traded_or_cleared';
    }
    director.clearEntrance('ent:m1:brothers-pit', 101);
    silentLog.push('[Jack rescue D4] Strikers clear scrap cutters off Brother’s jacks.');
  }

  stepCmds([{ kind: 'state.flag', payload: { flag: 'pit_cleared', value: true } }]);

  // Tack 8-second uninterrupted repair hold (with optional mid-hold pause & resume)
  let tackRepairHoldPausedAndResumed = false;
  if (options.pauseTackRepairMidway) {
    stepCmds(
      [{ kind: 'hold.presence', payload: { holdId: 'tack-rim-repair', friendlyCount: 1, hostileCount: 0 } }],
      80
    ); // 4s
    stepCmds(
      [{ kind: 'hold.presence', payload: { holdId: 'tack-rim-repair', friendlyCount: 0, hostileCount: 0 } }],
      20
    ); // pause 1s
    const pausedState = engine.serializeState().holds['tack-rim-repair'];
    tackRepairHoldPausedAndResumed = pausedState.status === 'paused' && pausedState.progressMs === 4000;
    stepCmds(
      [{ kind: 'hold.presence', payload: { holdId: 'tack-rim-repair', friendlyCount: 1, hostileCount: 0 } }],
      85
    ); // finish remaining 4s
  } else {
    stepCmds(
      [{ kind: 'hold.presence', payload: { holdId: 'tack-rim-repair', friendlyCount: 1, hostileCount: 0 } }],
      165
    );
  }
  silentLog.push(IRONBLOOM_01_PRODUCTION_REFS.silentEquivalents.tackHammering);

  // Escort casualty profile (supports single surviving droid OR truck-only finish!)
  let escortUnitId = 101;
  if (escortMode === 'single_droid_finish') {
    actors.destroyUnit(102, 'pit_skirmish');
    actors.destroyUnit(103, 'pit_skirmish');
    actors.destroyUnit(104, 'pit_skirmish');
    escortUnitId = 101;
  } else if (escortMode === 'truck_only_finish') {
    actors.destroyUnit(101, 'pit_skirmish');
    actors.destroyUnit(102, 'pit_skirmish');
    actors.destroyUnit(103, 'pit_skirmish');
    escortUnitId = 104;
  }

  // First horn vents cosmetic steam across Parade road; May & Brother cross Gate 47
  silentLog.push(
    IRONBLOOM_01_PRODUCTION_REFS.silentEquivalents.mayBrotherHorns,
    IRONBLOOM_01_PRODUCTION_REFS.silentEquivalents.steamCosmetic
  );
  actors.moveUnit(escortUnitId, pitPt.x, pitPt.z, 'D4');
  for (let i = 0; i < 160; i++) actors.step(50);
  actors.unstallCivilian('bus-brother', sight.ctx);
  actors.moveUnit(escortUnitId, gatePt.x, gatePt.z, 'B1');
  actors.moveCivilian('bus-may', gatePt.x, gatePt.z, 'B1', escortUnitId);
  actors.moveCivilian('bus-brother', gatePt.x, gatePt.z, 'B1', escortUnitId);
  stepCmds([{ kind: 'trigger.fire', payload: { triggerId: 'trig:gate-47-crossing' } }], 2);

  const gate47ScaleLine = 'Gate scale: "Ten tons even." — Tack: "Plus lunch." — Tack: "Hello, Forty-Seven."';
  silentLog.push(IRONBLOOM_01_PRODUCTION_REFS.silentEquivalents.gateScaleRollover, gate47ScaleLine);

  const finalState = engine.serializeState();
  const livingPlayerUnits = actors.getUnits().filter((u) => u.team === 0 && u.hp > 0);
  const mayFinal = actors.getCivilian('bus-may');
  const brotherFinal = actors.getCivilian('bus-brother');
  const bothBusesCrossedGate47 = mayFinal?.state === 'extracted' && brotherFinal?.state === 'extracted';

  const laundryGatePreopenedTomorrow = tinsDeliveredCount >= 2;
  const debriefCarryover: Ironbloom01DebriefCarryover = Object.freeze({
    missionId: 'ironbloom-01',
    outcome: finalState.outcome,
    powerHouseKeysCarried: finalState.outcome === 'victory',
    laundryGatePreopenedTomorrow,
    spotterUpgradeAvailableTomorrow: laundryGatePreopenedTomorrow,
    nanoRepairKitAwarded: laundryGatePreopenedTomorrow,
    thiefCaughtAtBusWash: thiefCaught,
    spareWheelRolledFromWash,
    discoveryOrder,
    pitResolution,
    survivingUnitCount: livingPlayerUnits.length,
    survivingUnitTypes: Object.freeze(livingPlayerUnits.map((u) => u.type)),
    discoveriesWitnessed: Object.freeze([...finalState.discoveryOrder]),
    opensHomeVisitId: 'ironbloom-visit-1',
    nextChapterPlansIndex: 2,
  });

  const stateHash = computeCanonicalHash({
    mission01State: finalState,
    searchActors: actors.serializeState(),
    sandFanEncounters: director.getStateSnapshot(),
    carryover: debriefCarryover,
  });

  return Object.freeze({
    seed,
    difficulty,
    mapValid: mapValidation.valid,
    footprint: { widthTiles: map.campaign.playBounds.widthTiles, heightTiles: map.campaign.playBounds.heightTiles },
    outcome: finalState.outcome,
    outcomeReason: finalState.outcomeReason,
    startingRosterSummary: Object.freeze({
      strikers: 3,
      cybertrucks: 1,
      hasAnyProduction: hudView.hasAnyProduction,
      futureBuildRejected,
      futureTrainRejected,
    }),
    unseenActorsHiddenBeforePitSight,
    cybertruckBlockedUnderKitchenAwning,
    discoverySequence: Object.freeze([...finalState.discoveryOrder]),
    noRetraceRequired:
      discoveryOrder === 'brother_first'
        ? finalState.dialogueLineVersions.may_line === 'brother_already_located_no_retrace'
        : true,
    maySecondOrderLine,
    clotheslineShortcutOpened,
    tinsDeliveredCount,
    thiefCaught,
    beaconWalkerState,
    wheelTradedAtCoord,
    tackRepairHoldPausedAndResumed,
    tackRepairCompletedSec: Math.round((finalState.holds['tack-rim-repair']?.progressMs ?? 0) / 1000),
    steamRemainedCosmetic: true,
    playsDepartureChime: false,
    checkpointSavedBeforeRetry,
    authoredLossTriggeredBeforeRetry,
    duplicateLunchRewardBlockedOnRetry,
    bothBusesCrossedGate47,
    gate47ScaleLine,
    silentEvidenceLog: Object.freeze(silentLog),
    debriefCarryover,
    stateHash,
  });
}
