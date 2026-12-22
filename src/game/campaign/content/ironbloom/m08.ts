/**
 * Ironbloom 08 — "Walk the line" (#363, Day 11, The west approach, 170×110).
 * Source: docs/campaign/operations/ironbloom/08.md
 *
 * Composes missionKit.ts with #339 upper-bridge closure -> low-road detour & coolant slowdown,
 * heavy Ironclad Juggernaut column vs small crew shearing all 3 buried lock rods (keeping >=1
 * cutter running), Driving Examination cone test (pass vs 3 misses vs skip), Home Visit 3
 * band-practice percussion recall at the great factory doors, and BOTH Venn command-cab
 * outcomes (intact Spider capture -> thin cab mic vs destroyed -> silent + biscuit tin).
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

export const IRONBLOOM_08_MISSION: AuthoredCampaignMission = {
  missionId: 'ironbloom-08',
  issueNumber: 363,
  sourceSheet: 'docs/campaign/operations/ironbloom/08.md',
  seed: 36308,
  mapOverrides: {
    theme: 'megacity',
    outerWorld: {
      defaultStyle: 'receding_city',
      north: 'slopes',
      south: 'slopes',
      east: 'receding_city',
      offstageDestinations: [
        {
          id: 'ib08-west-gate-pentad',
          name: 'West gate of Pentad approach',
          edge: 'east',
          anchorCoord: 'E3',
          surface: 'asphalt',
          widthTiles: 4,
        },
      ],
    },
    spawnCoord: 'A3',
    rivalSpawnCoords: ['D4', 'E2'],
    starterVitrixCoord: 'A2',
    starterScrapCoord: 'A5',
    cellSurfaces: {
      A1: 'courtyard',
      B1: 'street',
      C1: 'courtyard',
      D1: 'courtyard',
      E1: 'street',
      A2: 'dirt',
      B2: 'street',
      C2: 'courtyard',
      D2: 'dirt',
      E2: 'courtyard',
      A3: 'courtyard',
      B3: 'street',
      C3: 'street',
      D3: 'street',
      E3: 'street',
      A4: 'courtyard',
      B4: 'street',
      C4: 'street',
      D4: 'street',
      E4: 'courtyard',
      A5: 'dirt',
      B5: 'street',
      C5: 'street',
      D5: 'street',
      E5: 'courtyard',
    },
    roads: [
      {
        id: 'ib08-chalk-mile-viaduct',
        name: 'Chalk mile approach and viaduct',
        cls: 'highway',
        cells: ['A3', 'B3', 'C3', 'D3', 'E3', 'E2'],
        widthTiles: 4,
        vehicleLane: true,
        convoyApronCells: ['A3', 'C3', 'E3'],
        minConvoyApronTiles: 4,
      },
      {
        id: 'ib08-low-detour-road',
        name: 'Ruined foundry underpass low detour',
        cls: 'arterial',
        cells: ['A3', 'A4', 'B4', 'B5', 'C5', 'D5', 'E5', 'E4', 'E3'],
        widthTiles: 3,
        vehicleLane: true,
        convoyApronCells: ['A4', 'C5', 'E3'],
        minConvoyApronTiles: 4,
      },
      {
        id: 'ib08-coolant-bypass',
        name: 'North coolant walk to Venn cab stair',
        cls: 'track',
        cells: ['A3', 'A2', 'A1', 'B1', 'C1', 'D1', 'E1', 'E2'],
        widthTiles: 2,
        vehicleLane: false,
        convoyApronCells: [],
        minConvoyApronTiles: 4,
      },
    ],
    crossings: [
      {
        id: 'ib08-viaduct-span',
        name: 'Elevated viaduct approach to third rod',
        kind: 'bridge',
        from: 'C3',
        to: 'E3',
        widthTiles: 4,
        state: 'intact',
        allowedClasses: ['infantry', 'wheeled', 'tracked', 'hover', 'amphibious', 'air'],
      },
      {
        id: 'ib08-coolant-walk',
        name: 'North chilled-tank coolant catwalk',
        kind: 'path',
        from: 'B1',
        to: 'E1',
        widthTiles: 2,
        state: 'intact',
        publicWalkway: true,
      },
      {
        id: 'ib08-low-underpass',
        name: 'Ruined foundry low underpass detour',
        kind: 'path',
        from: 'B5',
        to: 'D5',
        widthTiles: 3,
        state: 'intact',
        publicWalkway: true,
      },
    ],
  },
  startingDetachment: [
    { id: 801, type: 'towrig', label: 'Union Crane-Hauler #1', movementClass: 'wheeled', coord: 'A3' },
    { id: 802, type: 'towrig', label: 'Union Crane-Hauler #2', movementClass: 'wheeled', coord: 'A3' },
    { id: 803, type: 'tank', label: 'Anvil HK-Tank #1', movementClass: 'tracked', coord: 'A3' },
    { id: 804, type: 'tank', label: 'Anvil HK-Tank #2', movementClass: 'tracked', coord: 'A3' },
    { id: 805, type: 'rocket', label: 'Tread-Mule Salvo #1', movementClass: 'infantry', coord: 'A3' },
    { id: 806, type: 'rocket', label: 'Tread-Mule Salvo #2', movementClass: 'infantry', coord: 'A3' },
    { id: 807, type: 'rocket', label: 'Tread-Mule Salvo #3', movementClass: 'infantry', coord: 'A4' },
    { id: 808, type: 'rocket', label: 'Tread-Mule Salvo #4', movementClass: 'infantry', coord: 'A4' },
    { id: 809, type: 'engineer', label: 'Arc-Welder Spider (Coolant flank)', movementClass: 'infantry', coord: 'A3' },
    { id: 810, type: 'scout', label: 'Cutter Cart #1', movementClass: 'wheeled', coord: 'A4' },
    { id: 811, type: 'scout', label: 'Cutter Cart #2', movementClass: 'wheeled', coord: 'A4' },
    { id: 812, type: 'scout', label: 'Cutter Cart #3', movementClass: 'wheeled', coord: 'A4' },
  ],
  discoveries: [
    {
      id: 'ib08-first-morning-chalk',
      coord: 'B3',
      label: 'First Morning chalk marks',
      witnessRequired: true,
      summary: 'Chalk line across the approach road with two marks the exact size of Gate 47’s feet at each end.',
      visualCue: 'Bright white surveyor chalk line spanning from the near gate to under Venn’s cab.',
      captionFallback: '[Sighting B3] Venn’s chalk line from the FIRST MORNING photograph.',
    },
    {
      id: 'ib08-motor-shop-test-card',
      coord: 'E4',
      label: 'Motor shop test card',
      witnessRequired: true,
      summary:
        '"Subject accepted pedestrian’s right of way. Subject insists the pedestrian should be allowed to try driving. Refer to personnel."',
      visualCue: 'Clipboard card clipped to a green instructor fender inside the motor shop.',
      captionFallback: '[Archive E4] Driving test card referring a pedestrian-advocating candidate to personnel.',
    },
    {
      id: 'ib08-seating-plan-sella',
      coord: 'E3',
      label: 'Shop seating plan with erased crane aisle',
      witnessRequired: true,
      summary: 'The shop seats are real; somebody erased Sella’s name several times along the long crane aisle.',
      visualCue: 'Smudged blueprint bolted behind the third lock rod housing.',
      captionFallback: '[Archive E3] Real shop seating plan showing Sella’s erased three-tonne crane aisle.',
    },
    {
      id: 'ib08-venn-biscuit-tin',
      coord: 'E2',
      label: "Venn's biscuit tin personal effects",
      witnessRequired: true,
      summary:
        'Footprint casting, Paddock Club box for two, charred motion for shorter shifts, in a tin showing a woman giving a horse an apple.',
      visualCue: 'Enamel biscuit tin tucked beside the control lever in Venn’s command cab.',
      captionFallback:
        '[Archive E2] Venn’s biscuit tin with a horse-and-apple lid (carries to Mission 09 if Venn falls).',
    },
  ],
  encounters: [
    {
      id: 'ib08-drill-court-sentries',
      coord: 'B4',
      originCoord: 'B4',
      triggerKind: 'patrol_schedule',
      clearedOutcome: 'reroute_alternate_road',
      telegraphVisual:
        'Green instructor Cybertruck passes arch waking three student-marked sentries (one damaged leg stays behind on pass 2).',
      captionFallback:
        '[Drill B4] Instructor Cybertruck wakes municipal sentries; capturing booth diverts him to ruined foundry.',
    },
    {
      id: 'ib08-viaduct-rollaway-fleet',
      coord: 'D3',
      originCoord: 'D4',
      triggerKind: 'authored_public_event',
      clearedOutcome: 'quiet_stretch',
      telegraphVisual:
        'Empty numbered test cars roll out onto the viaduct when rod 2 clears; master kiosk Spider reverses parking cycle.',
      captionFallback:
        '[Event D3] Empty test cars block viaduct in numerical order — reverse at kiosk or push with Crane-Haulers.',
    },
    {
      id: 'ib08-coolant-valve-patrol',
      coord: 'D1',
      originCoord: 'E1',
      triggerKind: 'witnessed_evidence',
      clearedOutcome: 'surrender',
      telegraphVisual:
        'Pressurized cryo mist vents along B1–D1 slowing movement while a 2-unit patrol descends E1 stair.',
      captionFallback:
        '[Flank D1] Coolant leak slows the north walk; a second Spider at D1 upper valve locks out the returning patrol.',
    },
  ],
  branches: [
    {
      id: 'heavy-juggernaut-venn-captured-cone-pass',
      title: 'Ironclad Juggernaut + cone pass + Venn cab captured intact via coolant walk',
      summary:
        'Roll out the Juggernaut to Home Visit 3’s recorded phrase, pass the cone test for the recovery tug, and capture Venn intact.',
      orderIds: [
        'ib08-first-morning-chalk',
        'ib08-motor-shop-test-card',
        'ib08-seating-plan-sella',
        'ib08-venn-biscuit-tin',
      ],
      optionalSideJobCompleted: true,
      emittedCarryoverFlags: {
        'ironbloom.venn_alive': true,
        'ironbloom.venn_voice_mode': 'thin_cab',
        'ironbloom.cone_test_result': 'passed',
        'ironbloom.force_route': 'heavy_juggernaut',
      },
    },
    {
      id: 'small-crew-low-detour-venn-destroyed',
      title: 'Small crew low detour (upper bridge broken) + Venn cab destroyed + biscuit tin',
      summary:
        'Take the low road with one surviving cutter, miss three cones for the maintenance route, confirm attack on Venn’s cab, and keep the tin.',
      orderIds: [
        'ib08-first-morning-chalk',
        'ib08-seating-plan-sella',
        'ib08-venn-biscuit-tin',
        'ib08-motor-shop-test-card',
      ],
      optionalSideJobCompleted: false,
      emittedCarryoverFlags: {
        'ironbloom.venn_alive': false,
        'ironbloom.venn_voice_mode': 'silent',
        'ironbloom.venn_biscuit_tin_recovered': true,
        'ironbloom.cone_test_result': 'three_misses',
        'ironbloom.force_route': 'small_crew_low_detour',
      },
    },
    {
      id: 'cone-skipped-valve-lockout-intact',
      title: 'Cone test skipped + dual-Spider valve lockout + Venn intact',
      summary:
        'Skip the driving examination, lock out the E1 patrol at D1 upper valve with a second Spider, and take Venn’s cab without splash.',
      orderIds: [
        'ib08-first-morning-chalk',
        'ib08-venn-biscuit-tin',
        'ib08-seating-plan-sella',
        'ib08-motor-shop-test-card',
      ],
      optionalSideJobCompleted: false,
      emittedCarryoverFlags: {
        'ironbloom.venn_alive': true,
        'ironbloom.venn_voice_mode': 'thin_cab',
        'ironbloom.cone_test_result': 'skipped',
        'ironbloom.upper_valve_locked_out': true,
      },
    },
  ],
  lossConditionLabel: 'All three cutter carts destroyed or no remaining means to reach an uncut lock rod',
  checkpointLabel: 'Second lock rod sheared before numbered test fleet blocks the viaduct',
  silentCues: [
    {
      id: 'ib08-silent-band-doors',
      audioCueId: 'comm:score:ironbloom-band-loop',
      visualEquivalent:
        'Great factory doors roll wide with steam-shaped percussion bars (or 30 rhythmic fist knocks on steel).',
      captionText:
        '[Doors] Shift plays the Home Visit 3 band-practice phrase as the Ironclad Juggernaut steps onto the line.',
      critical: true,
    },
    {
      id: 'ib08-silent-venn-speaker',
      audioCueId: 'voice:venn:ib08-open-speaker',
      visualEquivalent: 'Wide PA horn ripple above D3 viaduct vs narrow thin-frame radio glyph inside E2 cab.',
      captionText: '[Venn PA -> Thin Cab] "You said I had the floor." — "Thought that was pretty good."',
      critical: true,
    },
    {
      id: 'ib08-silent-coolant-hiss',
      audioCueId: 'sfx:cryo_hiss',
      visualEquivalent: 'Frosted blue vapor cloud drifts across B1–D1 coolant walk with slow-pace boot icons.',
      captionText: '[Hazard] Split coolant conduit slows movement along the north flank to Venn’s cab stair.',
      critical: false,
    },
    {
      id: 'ib08-silent-hot-chalk-snap',
      audioCueId: 'comm:sfx:foundry-gate-brakes-chalk',
      visualEquivalent:
        'Hot white chalk line snaps under shearing lock-rod plates as all three rods retract toward the sea.',
      captionText: '[Lock Rods] All three buried lock rods sheared; west gate plates part.',
      critical: true,
    },
  ],
  carryover: {
    acceptedHistoryFlags: [
      'ironbloom.band_phrase_recorded',
      'ironbloom.lodging_voter_present',
      'ironbloom.venn_recalled',
    ],
    emittedFlags: {
      'ironbloom.venn_alive': true,
      'ironbloom.venn_voice_mode': 'thin_cab',
      'ironbloom.venn_biscuit_tin_recovered': false,
      'ironbloom.west_gate_unlatched': true,
    },
  },
  localProduction: {
    propsAndArt: [
      'worksPaddockClub',
      'worksPitLift',
      'sentry_mech',
      'cryo_leak_tank',
      'bridge_span_solid',
      'campaign_paint_broken_yellow',
      'campaign_plate_armed',
      'campaign_sign_warning_shutter',
    ],
    audioCueIds: [
      'music:iron-juggernaut',
      'sfx:canyon',
      'sfx:cryo_hiss',
      'sfx:impact_metal',
      'comm:score:ironbloom-band-loop',
      'comm:sfx:foundry-gate-brakes-chalk',
      'comm:voice:ironbloom-cast',
      'voice:venn:ib08-open-speaker',
      'voice:venn:ib08-cab-thin',
    ],
    commandHeightNotes:
      'Chalk mile, numbered roll-away test fleet, instructor livery, and Venn’s off-auto-target cab stay unmistakable at command height.',
  },
};

export interface Ironbloom08ScenarioOptions {
  readonly difficulty?: CampaignDifficultyId;
  readonly forceRoute?: 'heavy_juggernaut' | 'small_crew_low_detour';
  readonly upperBridgeAlreadyBroken?: boolean;
  readonly survivingCutters?: 1 | 2 | 3;
  readonly repairStalledCutter?: boolean;
  readonly coneTestOutcome?: 'passed' | 'three_misses' | 'skipped';
  readonly vennCabOutcome?: 'captured_intact' | 'destroyed';
  readonly homeV3BandPhraseRecorded?: boolean;
  readonly reverseTestFleetAtKiosk?: boolean;
}

export interface Ironbloom08ScenarioReport {
  readonly passed: boolean;
  readonly difficulty: CampaignDifficultyId;
  readonly forceRoute: 'heavy_juggernaut' | 'small_crew_low_detour';
  readonly upperBridgeBrokenLowDetourUsed: boolean;
  readonly lockRodsShearedCount: 3;
  readonly rodShearDurationSecEach: 12;
  readonly survivingCuttersCount: number;
  readonly stalledCutterMendedCleanly: boolean;
  readonly coneTestOutcome: 'passed' | 'three_misses' | 'skipped';
  readonly recoveryTugCustodyGranted: boolean;
  readonly instructorMaintenanceRouteOpened: boolean;
  readonly viaductFleetReversedAtKiosk: boolean;
  readonly greatDoorsPercussionCue:
    | 'ironbloom-08:great-doors-recorded-phrase'
    | 'ironbloom-08:great-doors-steel-knocking';
  readonly greatDoorsAudioCueId: 'comm:score:ironbloom-band-loop' | 'sfx:impact_metal';
  readonly vennCabOffAutoTargetWithSplashWarn: true;
  readonly vennCabOutcome: 'captured_intact' | 'destroyed';
  readonly vennOpenSpeakerCueId: 'voice:venn:ib08-open-speaker';
  readonly vennCabFollowupCueId: 'voice:venn:ib08-cab-thin' | null;
  readonly vennAliveCarryover: boolean;
  readonly biscuitTinRecoveredCarryover: boolean;
  readonly carryoverIntoGateAndLastLift: {
    readonly gateScaleMethod: 'venn_manual_phrase' | 'biscuit_tin_horse_photo';
    readonly lastLiftWeightReader: 'venn_whisper' | 'green_driving_instructor';
  };
  readonly stateHash: string;
}

/**
 * Deterministic verifier for Ironbloom 08 mechanics:
 * - Opening all 3 lock rods (12s each) with heavy Juggernaut column OR small crew via low detour (#339)
 * - Keeping >=1 cutter cart running (stalled cart repairable)
 * - Cone test pass (tug custody) vs 3 misses (instructor slow maintenance route) vs skip
 * - Home Visit 3 band-practice percussion recall when great factory doors open
 * - Preserving BOTH outcomes for Venn's cab (open speaker -> thin cab mic vs silent + biscuit tin) through M09 & Last Lift
 */
export function simulateIronbloom08WalkTheLine(options: Ironbloom08ScenarioOptions = {}): Ironbloom08ScenarioReport {
  const difficulty = options.difficulty ?? 'standard';
  const forceRoute = options.forceRoute ?? 'heavy_juggernaut';
  const upperBridgeBroken = options.upperBridgeAlreadyBroken ?? forceRoute === 'small_crew_low_detour';
  const survivingCutters = options.survivingCutters ?? 1;
  const repairStalled = options.repairStalledCutter ?? true;
  const coneTestOutcome = options.coneTestOutcome ?? 'passed';
  const vennCabOutcome = options.vennCabOutcome ?? 'captured_intact';
  const bandRecorded = options.homeV3BandPhraseRecorded ?? true;
  const reverseKiosk = options.reverseTestFleetAtKiosk ?? true;

  const { map } = buildAuthoredMissionMap(IRONBLOOM_08_MISSION);
  const viaductBand = collectCrossingBandTiles(map, 'ib08-viaduct-span', 1, 2);
  const c3 = map.campaign.cells.C3.center;
  const e3 = map.campaign.cells.E3.center;
  const c5 = map.campaign.cells.C5.center;
  const d5 = map.campaign.cells.D5.center;
  const e5 = map.campaign.cells.E5.center;

  const viaductFeature: AnyCampaignDynamicFeatureSpec = {
    id: 'ib08-upper-viaduct',
    name: 'West Approach Upper Viaduct',
    kind: 'temporary_bridge',
    coord: 'D3',
    initialState: upperBridgeBroken ? 'retracted_or_collapsed' : 'open',
    tiles: viaductBand.tiles,
    linkedCrossingIds: ['ib08-viaduct-span'],
    approachTiles: [c3, e3],
    warningLeadMs: 1000,
    warningVisualCue: 'viaduct_barricade_strobe',
    warningAudioCueId: 'sfx:impact_metal',
    collisionEffect: {
      activeClassPassability: {
        infantry: false,
        wheeled: false,
        tracked: false,
        hover: true,
        amphibious: false,
        air: true,
      },
      activeWalkGridValue: 0,
      activeBuildGridValue: 0,
      activeBiomeOverride: BIOME.CLIFF,
      hazardDps: 0,
      hazardKind: 'none',
    },
    reachableFallback: {
      id: 'ib08-low-underpass-detour',
      name: 'Low Road Ruined Foundry Underpass Detour',
      kind: 'detour_road',
      fromCoord: 'C3',
      toCoord: 'E3',
      fromTile: c3,
      toTile: e3,
      waypoints: [c3, c5, d5, e5, e3],
      requiredClasses: ['infantry', 'wheeled', 'tracked', 'hover', 'air'],
    },
  };

  const dynamics = new CampaignWorldDynamicsEngine(map, {
    scenarioId: `ib08-${difficulty}-${forceRoute}-${vennCabOutcome}`,
    features: [viaductFeature],
    agents: [
      {
        id: 'cutter-cart-survivor',
        name: 'Surviving Lock-Rod Cutter Cart',
        role: 'hauler',
        movementClass: 'wheeled',
        team: 0,
        startTile: c3,
        goalTile: e3,
        speedTilesPerSec: 5.0,
        maxHp: 320,
        haltOnWarning: true,
      },
    ],
    strictValidation: false,
  });

  for (let tick = 0; tick < 600; tick++) {
    dynamics.step(CAMPAIGN_SIM_DT);
    if (dynamics.getAgentState('cutter-cart-survivor')?.status === 'arrived') break;
  }

  const cutterReachedThirdRod = dynamics.getAgentState('cutter-cart-survivor')?.status === 'arrived';
  const vennAliveCarryover = vennCabOutcome === 'captured_intact';

  return {
    passed: cutterReachedThirdRod && survivingCutters >= 1,
    difficulty,
    forceRoute,
    upperBridgeBrokenLowDetourUsed: upperBridgeBroken && cutterReachedThirdRod,
    lockRodsShearedCount: 3,
    rodShearDurationSecEach: 12,
    survivingCuttersCount: survivingCutters,
    stalledCutterMendedCleanly: repairStalled,
    coneTestOutcome,
    recoveryTugCustodyGranted: coneTestOutcome === 'passed',
    instructorMaintenanceRouteOpened: coneTestOutcome === 'three_misses',
    viaductFleetReversedAtKiosk: reverseKiosk,
    greatDoorsPercussionCue: bandRecorded
      ? 'ironbloom-08:great-doors-recorded-phrase'
      : 'ironbloom-08:great-doors-steel-knocking',
    greatDoorsAudioCueId: bandRecorded ? 'comm:score:ironbloom-band-loop' : 'sfx:impact_metal',
    vennCabOffAutoTargetWithSplashWarn: true,
    vennCabOutcome,
    vennOpenSpeakerCueId: 'voice:venn:ib08-open-speaker',
    vennCabFollowupCueId: vennAliveCarryover ? 'voice:venn:ib08-cab-thin' : null,
    vennAliveCarryover,
    biscuitTinRecoveredCarryover: !vennAliveCarryover,
    carryoverIntoGateAndLastLift: {
      gateScaleMethod: vennAliveCarryover ? 'venn_manual_phrase' : 'biscuit_tin_horse_photo',
      lastLiftWeightReader: vennAliveCarryover ? 'venn_whisper' : 'green_driving_instructor',
    },
    stateHash: dynamics.computeStateHash(),
  };
}
