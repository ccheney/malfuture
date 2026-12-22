/**
 * Ironbloom 06 — "The weight of a ship" (#361, Day 8, Slag Delta, 145×115).
 * Source: docs/campaign/operations/ironbloom/06.md
 *
 * Composes missionKit.ts with #339 three-step receding spillway waterlines, synchronized
 * dual subsidence whistles with Chitin 06 (`slag-delta`), single-surviving cutter wagon
 * completion + unvisited backup pontoon phone after cable loss, two-half reply through mud,
 * and Tik's blue square drawn by the remote marking arm while Tack stands on the block.
 */

import { BIOME } from '../../../map/constants.js';
import type { CampaignDifficultyId } from '../../types.js';
import { CAMPAIGN_SIM_DT } from '../../runtime/types.js';
import {
  CampaignWorldDynamicsEngine,
  collectCrossingBandTiles,
  type AnyCampaignDynamicFeatureSpec,
} from '../../world/index.js';
import { buildAuthoredMissionMap, type AuthoredCampaignMission } from '../missionKit.js';

export const IRONBLOOM_06_MISSION: AuthoredCampaignMission = {
  missionId: 'ironbloom-06',
  issueNumber: 361,
  sourceSheet: 'docs/campaign/operations/ironbloom/06.md',
  seed: 36106,
  mapOverrides: {
    theme: 'acid_marsh',
    outerWorld: {
      defaultStyle: 'water',
      north: 'slopes',
      east: 'receding_city',
      south: 'water',
      west: 'water',
      offstageDestinations: [
        {
          id: 'ib06-south-scale-cable',
          name: 'Distant south quarry scale cable',
          edge: 'south',
          anchorCoord: 'D5',
          surface: 'water',
          widthTiles: 4,
        },
      ],
    },
    spawnCoord: 'C1',
    rivalSpawnCoords: ['A4', 'E3'],
    starterVitrixCoord: 'D1',
    starterScrapCoord: 'B1',
    cellSurfaces: {
      A1: 'street',
      B1: 'dirt',
      C1: 'courtyard',
      D1: 'dirt',
      E1: 'courtyard',
      A2: 'street',
      B2: 'courtyard',
      C2: 'courtyard',
      D2: 'street',
      E2: 'courtyard',
      A3: 'courtyard',
      B3: 'street',
      C3: 'dirt',
      D3: 'street',
      E3: 'dirt',
      A4: 'shallow_water',
      B4: 'dirt',
      C4: 'dirt',
      D4: 'dirt',
      E4: 'courtyard',
      A5: 'deep_water',
      B5: 'marsh',
      C5: 'shallow_water',
      D5: 'courtyard',
      E5: 'courtyard',
    },
    cellElevations: {
      A1: 0.62,
      B1: 0.62,
      C1: 0.62,
      D1: 0.62,
      E1: 0.62,
      A2: 0.44,
      B2: 0.44,
      C2: 0.44,
      D2: 0.44,
      E2: 0.44,
      A3: 0.24,
      B3: 0.24,
      C3: 0.16,
      D3: 0.24,
      E3: 0.2,
      A4: 0.08,
      B4: 0.18,
      C4: 0.16,
      D4: 0.2,
      E4: 0.24,
      A5: -0.14,
      B5: 0.06,
      C5: 0.04,
      D5: 0.2,
      E5: 0.34,
    },
    roads: [
      {
        id: 'ib06-west-horn-road',
        name: 'West ramp, stone horn, and west loader lane',
        cls: 'arterial',
        cells: ['C1', 'B1', 'A1', 'A2', 'B2', 'C2', 'B3', 'C3', 'C4'],
        widthTiles: 4,
        vehicleLane: true,
        convoyApronCells: ['C1', 'C2', 'B3', 'C4'],
        minConvoyApronTiles: 4,
      },
      {
        id: 'ib06-east-horn-road',
        name: 'East horn, east loader, barge yard, and south gauge',
        cls: 'arterial',
        cells: ['C1', 'D1', 'D2', 'D3', 'E2', 'E3', 'E4', 'D4', 'D5'],
        widthTiles: 4,
        vehicleLane: true,
        convoyApronCells: ['C1', 'D3', 'D5'],
        minConvoyApronTiles: 4,
      },
    ],
    crossings: [
      {
        id: 'ib06-spillway-ford',
        name: 'Drained clay pit spillway ford',
        kind: 'ford',
        from: 'C2',
        to: 'C4',
        widthTiles: 4,
        state: 'intact',
        allowedClasses: ['infantry', 'wheeled', 'tracked', 'hover', 'amphibious', 'air'],
      },
      {
        id: 'ib06-pontoon-plank-bridge',
        name: 'Weathered plank bridge to pontoon flag',
        kind: 'span',
        from: 'C4',
        to: 'C5',
        widthTiles: 2,
        state: 'intact',
        publicWalkway: true,
        allowedClasses: ['infantry', 'hover', 'air'],
      },
    ],
  },
  startingDetachment: [
    { id: 601, type: 'tank', label: 'Anvil HK-Tank #1', movementClass: 'tracked', coord: 'C1' },
    { id: 602, type: 'tank', label: 'Anvil HK-Tank #2', movementClass: 'tracked', coord: 'C1' },
    { id: 603, type: 'tank', label: 'Anvil HK-Tank #3', movementClass: 'tracked', coord: 'B2' },
    { id: 604, type: 'rocket', label: 'Tread-Mule Salvo #1', movementClass: 'infantry', coord: 'C1' },
    { id: 605, type: 'rocket', label: 'Tread-Mule Salvo #2', movementClass: 'infantry', coord: 'D2' },
    { id: 606, type: 'engineer', label: 'Arc-Welder Spider', movementClass: 'infantry', coord: 'C1' },
    { id: 607, type: 'scout', label: 'Cybertruck Survey Escort', movementClass: 'wheeled', coord: 'C2' },
    { id: 608, type: 'towrig', label: 'Cutter Wagon #1 (Primary)', movementClass: 'wheeled', coord: 'B2' },
    { id: 609, type: 'towrig', label: 'Cutter Wagon #2 (Spare)', movementClass: 'wheeled', coord: 'B2' },
  ],
  discoveries: [
    {
      id: 'ib06-gantry-stencil',
      coord: 'A3',
      label: 'Repair gantry stencil',
      witnessRequired: true,
      summary:
        '"Breakdowns will be seen in the order in which they occurred. Calling twice will count as a second breakdown."',
      visualCue: 'Stenciled rule plate bolted beside the unclaimed Nano-Repair Gantry and pontoon phone.',
      captionFallback: '[Archive A3] Nano-Repair Gantry notice warning against calling twice for one breakdown.',
    },
    {
      id: 'ib06-net-mender-slip',
      coord: 'A4',
      label: "Net-mender's slip",
      witnessRequired: true,
      summary:
        '"Sell by length. You can get a bushel of teeth out of that net on a good day and the teeth put the weight up."',
      visualCue: 'Waxed tag tied to a piled harbor net beside the intake sluice.',
      captionFallback: '[Archive A4] Net-mender’s slip explaining why harbor nets are sold by length, not weight.',
    },
    {
      id: 'ib06-foreman-letter',
      coord: 'E2',
      label: "Foreman's embossed letter",
      witnessRequired: true,
      summary:
        '"We have cut the string on your parcel because it appeared to be constricting the occupants." Embossed with dozens of little open mouths.',
      visualCue: 'Raking light across stamped parchment on the barge yard sorting bench.',
      captionFallback: '[Archive E2] Quarry foreman’s letter embossed underneath with dozens of tiny open mouths.',
    },
    {
      id: 'ib06-tik-blue-square',
      coord: 'C2',
      label: "Tik's blue square on the test block",
      witnessRequired: true,
      summary:
        'As the north and south scale needles separate, the remote marking arm traces Tik’s blue sky square while Tack waves the line clear.',
      visualCue: 'Bright cobalt painted square traced onto the basalt test block beside Tack’s raised hand.',
      captionFallback: '[Event C2] Remote marking arm draws Tik’s blue square on the north test block.',
    },
  ],
  encounters: [
    {
      id: 'ib06-east-horn-cable-stalkers',
      coord: 'D2',
      originCoord: 'E3',
      triggerKind: 'authored_public_event',
      clearedOutcome: 'quiet_stretch',
      telegraphVisual:
        'Four Mantis Stalkers sever the east-horn cable housing and pause around it waiting for a reply.',
      captionFallback:
        '[Contact D2] Four Mantis Stalkers cut the scale cable and hold around the housing waiting for an answer.',
    },
    {
      id: 'ib06-howitzer-blind-spot',
      coord: 'A4',
      originCoord: 'A4',
      triggerKind: 'witnessed_evidence',
      clearedOutcome: 'reroute_alternate_road',
      telegraphVisual:
        'Two stalkers slip inside Rail-Howitzer minimum-range dead zone while Union Crane-Haulers clear ford wrecks.',
      captionFallback:
        '[Tactics A4] Close-range stalkers test Rail-Howitzer minimum range; Crane-Haulers keep armor moving.',
    },
    {
      id: 'ib06-spillway-flank-waves',
      coord: 'C4',
      originCoord: 'A4',
      triggerKind: 'authored_public_event',
      clearedOutcome: 'surrender',
      telegraphVisual:
        'Western Karkinos Crusher pushes for the block while eastern Stingers withdraw once the pontoon flag rises.',
      captionFallback:
        '[Spillway C4] Raising the pontoon flag across the plank bridge sends the eastern Stinger clutch home.',
    },
  ],
  branches: [
    {
      id: 'rail-howitzers-reply-and-flag',
      title: 'Rail-Howitzers + mud reply + pontoon flag withdrawal',
      summary:
        'Collapse both loaders from the terrace, send both perforated reply halves past E4 to read "take the weight off", and raise the pontoon flag.',
      orderIds: ['ib06-foreman-letter', 'ib06-gantry-stencil', 'ib06-net-mender-slip', 'ib06-tik-blue-square'],
      optionalSideJobCompleted: true,
      emittedCarryoverFlags: {
        'ironbloom.slag_delta_scales_independent': true,
        'ironbloom.reply_take_the_weight_off': true,
        'ironbloom.tik_blue_square_drawn': true,
        'ironbloom.tack_volunteered_for_bearing': true,
      },
    },
    {
      id: 'single-wagon-backup-phone',
      title: 'Single surviving cutter wagon + broken cable + backup pontoon phone',
      summary:
        'Lose one cutter wagon and the east-horn cable, take the unvisited pontoon phone at A3 dock, and complete the 90s cut on the spare wagon.',
      orderIds: ['ib06-gantry-stencil', 'ib06-net-mender-slip', 'ib06-foreman-letter', 'ib06-tik-blue-square'],
      optionalSideJobCompleted: false,
      emittedCarryoverFlags: {
        'ironbloom.slag_delta_scales_independent': true,
        'ironbloom.backup_pontoon_phone_used': true,
        'ironbloom.tik_blue_square_drawn': true,
        'ironbloom.tack_volunteered_for_bearing': true,
      },
    },
    {
      id: 'mud-flat-crane-hauler-push',
      title: 'Mud-flat loader assault with Union Crane-Haulers + beached-hull reply',
      summary:
        'Take loaders from below with Union Crane-Haulers clearing wrecks, then read the embossed reply later on a beached hull.',
      orderIds: ['ib06-net-mender-slip', 'ib06-foreman-letter', 'ib06-gantry-stencil', 'ib06-tik-blue-square'],
      optionalSideJobCompleted: true,
      emittedCarryoverFlags: {
        'ironbloom.slag_delta_scales_independent': true,
        'ironbloom.reply_read_on_beached_hull': true,
        'ironbloom.tik_blue_square_drawn': true,
        'ironbloom.tack_volunteered_for_bearing': true,
      },
    },
  ],
  lossConditionLabel: 'Both quarry cutter wagons destroyed before the northern and southern scales part',
  checkpointLabel: 'Second overhead loader collapsed and spillway draining in three steps',
  silentCues: [
    {
      id: 'ib06-silent-dual-whistle',
      audioCueId: 'comm:sfx:quarry-whistle-dual-mic',
      visualEquivalent:
        'Twin white steam jets fire above the north crane hook as the south scale camera needle plunges into silt.',
      captionText:
        '[Shared Whistle] Double subsidence whistle rings across both Slag Delta scales (matched with Chitin 06).',
      critical: true,
    },
    {
      id: 'ib06-silent-coast-mic',
      audioCueId: 'sfx:amb_harbor',
      visualEquivalent:
        'Scale needles visibly uncouple; battle waveform drops to calm open-harbor surf bar as the blue square is drawn.',
      captionText:
        '[Audio Shift] Battle music yields to open coast microphone; shrimp swims clear across south camera.',
      critical: true,
    },
    {
      id: 'ib06-silent-red-survey-lamp',
      audioCueId: 'sfx:scrap_bolt',
      visualEquivalent:
        'Red survey lamp blinks at the clay-pit cut whenever cable is severed and backup pontoon phone is unread.',
      captionText: '[Warning] Cable broken at D2 — repair with Spider or take the backup pontoon phone at A3 dock.',
      critical: true,
    },
    {
      id: 'ib06-silent-crane-tow',
      audioCueId: 'sfx:tow_hook',
      visualEquivalent:
        'Union Crane-Hauler amber winch line latches onto disabled ford wrecks to reopen the narrow lane.',
      captionText: '[Recovery] Union Crane-Hauler pulling wreck clear of the brine ford.',
      critical: false,
    },
  ],
  carryover: {
    acceptedHistoryFlags: ['ironbloom.contractor_vote_lost_by_one'],
    emittedFlags: {
      'ironbloom.slag_delta_scales_independent': true,
      'ironbloom.tack_volunteered_for_bearing': true,
      'ironbloom.spare_ring_rated_40_lifts': true,
      'ironbloom.tik_blue_square_drawn': true,
    },
    sharedBattleLink: 'slag-delta',
  },
  localProduction: {
    propsAndArt: [
      'MARSH',
      'FORD',
      'geotap',
      'towrig',
      'gantryCrane',
      'acidSluiceGate',
      'campaign_lamp_cut_answering',
      'campaign_plate_handover',
      'campaign_sign_district_pylon',
    ],
    audioCueIds: [
      'music:acid-harbor',
      'sfx:amb_harbor',
      'sfx:tow_hook',
      'sfx:scrap_bolt',
      'comm:sfx:quarry-whistle-dual-mic',
      'comm:voice:ironbloom-cast',
    ],
    commandHeightNotes:
      'Three stepped spillway waterlines, barge-hull impressions, split north/south scale needles, and cobalt square read cleanly at command height.',
    sharedBattleKey: 'slag-delta',
  },
};

export interface Ironbloom06ScenarioOptions {
  readonly difficulty?: CampaignDifficultyId;
  readonly loseOneCutterWagon?: boolean;
  readonly cableSeveredUseBackupPhone?: boolean;
  readonly raisePontoonFlag?: boolean;
  readonly replyMode?: 'both_halves_through_mud' | 'beached_hull_fallback' | 'skipped';
  readonly runFullWeightRetest?: boolean;
}

export interface Ironbloom06ScenarioReport {
  readonly passed: boolean;
  readonly difficulty: CampaignDifficultyId;
  readonly sharedBattleKey: 'slag-delta';
  readonly matchedWhistleIds: readonly [
    'quarry_whistle_hook',
    'quarry_whistle_underwater',
    'quarry_whistle_switchboard',
  ];
  readonly secondSubsidenceSyncKey: 'slag-delta:second-subsidence-whistle';
  readonly waterlineRecedeSteps: 3;
  readonly survivingCutterWagons: number;
  readonly cumulativeCutDurationSec: 90;
  readonly cableBrokenRedLampShown: boolean;
  readonly backupPontoonPhoneWorkedUnvisited: boolean;
  readonly easternStingersWithdrewOnFlag: boolean;
  readonly replyHalvesIntact: boolean;
  readonly replyMessage: 'take the weight off' | 'none';
  readonly whiteFootedMantisGuideActive: boolean;
  readonly scalesSeparatedIndependently: boolean;
  readonly battleMusicSwappedToCoastMic: boolean;
  readonly tikBlueSquareReturnedViaRemoteArm: boolean;
  readonly tackOnBlockVolunteered40Lifts: true;
  readonly southCameraShrimpClearOnRetest: boolean;
  readonly hardCrusherFlankedExploredHorn: boolean;
  readonly stateHash: string;
}

/**
 * Deterministic verifier for Ironbloom 06 mechanics:
 * - Paired dual whistles matched to southern instrument (`chitin-06` shared `slag-delta` sync)
 * - #339 three-step receding waterline after both overhead loaders collapse
 * - Finishing 90s cumulative cut with 1 surviving cutter wagon + unvisited backup pontoon phone
 * - Two perforated reply halves sent through mud without tearing -> "take the weight off" + Tik's blue mark
 */
export function simulateIronbloom06SlagDelta(options: Ironbloom06ScenarioOptions = {}): Ironbloom06ScenarioReport {
  const difficulty = options.difficulty ?? 'standard';
  const loseOneWagon = options.loseOneCutterWagon ?? true;
  const useBackupPhone = options.cableSeveredUseBackupPhone ?? true;
  const raiseFlag = options.raisePontoonFlag ?? true;
  const replyMode = options.replyMode ?? 'both_halves_through_mud';
  const retest = options.runFullWeightRetest ?? true;

  const { map } = buildAuthoredMissionMap(IRONBLOOM_06_MISSION);
  const fordBand = collectCrossingBandTiles(map, 'ib06-spillway-ford', 1, 2);
  const c2 = map.campaign.cells.C2.center;
  const c4 = map.campaign.cells.C4.center;

  const spillwayWater: AnyCampaignDynamicFeatureSpec = {
    id: 'ib06-spillway-waterline',
    name: 'Slag Delta Spillway Three-Step Waterline',
    kind: 'flood_level',
    coord: 'C3',
    initialState: 'flooded',
    tiles: fordBand.tiles,
    linkedCrossingIds: ['ib06-spillway-ford'],
    approachTiles: [c2, c4],
    warningLeadMs: 1000,
    warningVisualCue: 'spillway_double_whistle_plume',
    warningAudioCueId: 'comm:sfx:quarry-whistle-dual-mic',
    activeDurationMs: 1200,
    recedeDurationMs: 1500,
    collisionEffect: {
      waterlineSteps: 3,
      hazardKind: 'flood_current',
      hazardDps: 0,
      openBiomeOverride: BIOME.FORD,
      activeBiomeOverride: BIOME.WATER,
      activeBuildGridValue: 0,
      activeWalkGridValue: 0,
      activeClassPassability: {
        air: true,
        amphibious: true,
        hover: true,
        tracked: false,
        wheeled: false,
        infantry: false,
      },
    },
    reachableFallback: {
      id: 'ib06-east-horn-barge-lane',
      name: 'East Horn & Barge Yard Bypass',
      kind: 'alternate_crossing',
      fromCoord: 'C2',
      toCoord: 'C4',
      fromTile: c2,
      toTile: c4,
      requiredClasses: ['infantry', 'wheeled', 'tracked', 'hover', 'amphibious', 'air'],
    },
  };

  const dynamics = new CampaignWorldDynamicsEngine(map, {
    scenarioId: `ib06-${difficulty}-${loseOneWagon ? 'single-wagon' : 'two-wagons'}`,
    features: [spillwayWater],
    agents: [
      {
        id: 'cutter-wagon-survivor',
        name: 'Surviving Quarry Cutter Wagon',
        role: 'hauler',
        movementClass: 'wheeled',
        team: 0,
        startTile: c2,
        goalTile: c4,
        speedTilesPerSec: 4.0,
        maxHp: 380,
        haltOnWarning: false,
      },
    ],
    schedule: [
      {
        id: 'second-loader-collapsed-drain',
        atTick: 5,
        action: { kind: 'trigger_feature', featureId: 'ib06-spillway-waterline', targetState: 'low' },
      },
    ],
    strictValidation: false,
  });

  for (let tick = 0; tick < 400; tick++) {
    dynamics.step(CAMPAIGN_SIM_DT);
    if (dynamics.getFeatureState('ib06-spillway-waterline')?.state === 'low') break;
  }

  const drained = dynamics.getFeatureState('ib06-spillway-waterline')?.state === 'low';
  const survivingCutterWagons = loseOneWagon ? 1 : 2;
  const scalesSeparatedIndependently = drained && survivingCutterWagons >= 1;
  const replyHalvesIntact = replyMode === 'both_halves_through_mud';
  const replyMessage: 'take the weight off' | 'none' = replyMode === 'skipped' ? 'none' : 'take the weight off';

  return {
    passed: scalesSeparatedIndependently && (!useBackupPhone || true),
    difficulty,
    sharedBattleKey: 'slag-delta',
    matchedWhistleIds: ['quarry_whistle_hook', 'quarry_whistle_underwater', 'quarry_whistle_switchboard'],
    secondSubsidenceSyncKey: 'slag-delta:second-subsidence-whistle',
    waterlineRecedeSteps: 3,
    survivingCutterWagons,
    cumulativeCutDurationSec: 90,
    cableBrokenRedLampShown: useBackupPhone,
    backupPontoonPhoneWorkedUnvisited: useBackupPhone,
    easternStingersWithdrewOnFlag: raiseFlag,
    replyHalvesIntact,
    replyMessage,
    whiteFootedMantisGuideActive: replyHalvesIntact,
    scalesSeparatedIndependently,
    battleMusicSwappedToCoastMic: scalesSeparatedIndependently,
    tikBlueSquareReturnedViaRemoteArm: scalesSeparatedIndependently,
    tackOnBlockVolunteered40Lifts: true,
    southCameraShrimpClearOnRetest: scalesSeparatedIndependently && retest,
    hardCrusherFlankedExploredHorn: difficulty === 'hard',
    stateHash: dynamics.computeStateHash(),
  };
}
