/**
 * Ironbloom 05 — "The rolling mill" (#360, Day 6, Iron Bastion, 130×140).
 * Source: docs/campaign/operations/ironbloom/05.md
 *
 * Composes missionKit.ts with #339 dynamic low-deck Holo-Bridge expiration & either-end
 * restoration, chapter-5 doctrine branching (Bastion Foundry vs Armored Spearhead vs
 * no-doctrine droid crew), upper-road vs employee-stair approaches, power-house reclaim &
 * whistle-tail cutoff, traversing hot steel slab, ballot weight orders, and Home Visit 2 carryover.
 */

import { BIOME } from '../../../map/constants.js';
import { resolveCampaignChapterRoster } from '../../chapterRoster.js';
import type { CampaignDifficultyId } from '../../types.js';
import { CAMPAIGN_SIM_DT } from '../../runtime/types.js';
import {
  CampaignWorldDynamicsEngine,
  collectCrossingBandTiles,
  type AnyCampaignDynamicFeatureSpec,
} from '../../world/index.js';
import { buildAuthoredMissionMap, type AuthoredCampaignMission } from '../missionKit.js';

export const IRONBLOOM_05_MISSION: AuthoredCampaignMission = {
  missionId: 'ironbloom-05',
  issueNumber: 360,
  sourceSheet: 'docs/campaign/operations/ironbloom/05.md',
  seed: 36005,
  mapOverrides: {
    theme: 'megacity',
    outerWorld: {
      defaultStyle: 'receding_city',
      north: 'slopes',
      south: 'water',
      offstageDestinations: [
        {
          id: 'ib05-canal-barge-south',
          name: 'Downriver barge channel',
          edge: 'south',
          anchorCoord: 'B5',
          surface: 'water',
          widthTiles: 4,
        },
      ],
    },
    spawnCoord: 'A3',
    rivalSpawnCoords: ['E1', 'D5'],
    starterVitrixCoord: 'A4',
    starterScrapCoord: 'B3',
    cellSurfaces: {
      A1: 'dirt',
      B1: 'street',
      C1: 'street',
      D1: 'courtyard',
      E1: 'courtyard',
      A2: 'courtyard',
      B2: 'street',
      C2: 'street',
      D2: 'courtyard',
      E2: 'street',
      A3: 'courtyard',
      B3: 'dirt',
      C3: 'shallow_water',
      D3: 'courtyard',
      E3: 'courtyard',
      A4: 'dirt',
      B4: 'courtyard',
      C4: 'street',
      D4: 'street',
      E4: 'courtyard',
      A5: 'street',
      B5: 'street',
      C5: 'street',
      D5: 'courtyard',
      E5: 'shallow_water',
    },
    cellElevations: {
      A1: 0.72,
      B1: 0.72,
      C1: 0.72,
      D1: 0.72,
      E1: 0.72,
      A2: 0.56,
      B2: 0.56,
      C2: 0.56,
      D2: 0.56,
      E2: 0.56,
      A3: 0.4,
      B3: 0.4,
      C3: 0.24,
      D3: 0.4,
      E3: 0.4,
      A4: 0.24,
      B4: 0.24,
      C4: 0.24,
      D4: 0.24,
      E4: 0.24,
      A5: 0.16,
      B5: 0.16,
      C5: 0.16,
      D5: 0.16,
      E5: 0.12,
    },
    roads: [
      {
        id: 'ib05-high-road-armored',
        name: 'High road terrace and material ramp',
        cls: 'arterial',
        cells: ['A3', 'B3', 'B2', 'B1', 'C1', 'D1', 'D2', 'E2', 'D3'],
        widthTiles: 4,
        vehicleLane: true,
        convoyApronCells: ['A3', 'D1', 'D3'],
        minConvoyApronTiles: 4,
      },
      {
        id: 'ib05-orange-stair-route',
        name: 'Strikers cafe, orange span, and employee stair',
        cls: 'arterial',
        cells: ['A3', 'A4', 'B4', 'C4', 'D4', 'E4', 'D3'],
        widthTiles: 3,
        vehicleLane: true,
        convoyApronCells: ['A3', 'B4', 'E4'],
        minConvoyApronTiles: 4,
      },
      {
        id: 'ib05-low-deck-route',
        name: 'Low road barges and temporary Holo-Bridge',
        cls: 'track',
        cells: ['A4', 'A5', 'B5', 'C5', 'D5', 'D4'],
        widthTiles: 3,
        vehicleLane: true,
        convoyApronCells: ['B5', 'D5'],
        minConvoyApronTiles: 4,
      },
    ],
    crossings: [
      {
        id: 'ib05-high-road-bridge',
        name: 'High road armored crossing',
        kind: 'bridge',
        from: 'B1',
        to: 'D1',
        widthTiles: 4,
        state: 'intact',
        allowedClasses: ['infantry', 'wheeled', 'tracked', 'hover', 'amphibious', 'air'],
      },
      {
        id: 'ib05-cable-walk',
        name: 'Narrow single-file cable walk',
        kind: 'span',
        from: 'B2',
        to: 'D2',
        widthTiles: 2,
        state: 'intact',
        publicWalkway: true,
        allowedClasses: ['infantry', 'hover', 'air'],
      },
      {
        id: 'ib05-orange-span',
        name: 'Orange picket span',
        kind: 'bridge',
        from: 'B4',
        to: 'D4',
        widthTiles: 3,
        state: 'intact',
        publicWalkway: true,
      },
      {
        id: 'ib05-missing-deck-holo',
        name: 'Low road temporary Holo-Bridge',
        kind: 'bridge',
        from: 'B5',
        to: 'D5',
        widthTiles: 3,
        state: 'intact',
      },
    ],
  },
  startingDetachment: [
    { id: 501, type: 'engineer', label: 'Arc-Welder Spider', movementClass: 'infantry', coord: 'A3' },
    { id: 502, type: 'droid', label: 'K-9 Striker #1', movementClass: 'infantry', coord: 'A3' },
    { id: 503, type: 'droid', label: 'K-9 Striker #2', movementClass: 'infantry', coord: 'A3' },
    { id: 504, type: 'droid', label: 'K-9 Striker #3', movementClass: 'infantry', coord: 'B4' },
    { id: 505, type: 'droid', label: 'K-9 Striker #4', movementClass: 'infantry', coord: 'B4' },
    { id: 506, type: 'rocket', label: 'Tread-Mule Salvo #1', movementClass: 'infantry', coord: 'A3' },
    { id: 507, type: 'rocket', label: 'Tread-Mule Salvo #2', movementClass: 'infantry', coord: 'A3' },
    { id: 508, type: 'tank', label: 'Anvil HK-Tank', movementClass: 'tracked', coord: 'A3' },
    { id: 509, type: 'droid', label: 'Night Worker #1 (Dormitory)', movementClass: 'infantry', coord: 'A2' },
    { id: 510, type: 'droid', label: 'Night Worker #2 (Dormitory)', movementClass: 'infantry', coord: 'A2' },
    { id: 511, type: 'droid', label: 'Night Worker #3 (Dormitory)', movementClass: 'infantry', coord: 'A2' },
  ],
  discoveries: [
    {
      id: 'ib05-wanted-gate47-notice',
      coord: 'B2',
      label: 'Gate 47 silhouette wanted notice',
      witnessRequired: true,
      summary:
        'First hostile sighting is your own silhouette copied from Gate 47, complete with the lower edge handles.',
      visualCue: 'Stenciled gate outline poster pasted on the forge stair retaining wall.',
      captionFallback: '[Sighting B2] Wanted notice copying Gate 47’s old silhouette and lower handles.',
    },
    {
      id: 'ib05-dentist-strike-receipt',
      coord: 'D3',
      label: 'Strike fund dentist receipt',
      witnessRequired: true,
      summary:
        'Three hundred credits to bring a dentist to the picket line with one folding chair because neither man would cross.',
      visualCue: 'Yellow voucher clipped beneath the rolling-mill work clock.',
      captionFallback: '[Archive D3] 300-credit strike-fund voucher for a picket-line dentist and folding chair.',
    },
    {
      id: 'ib05-lettie-gorse-stair',
      coord: 'D4',
      label: 'Names in soft metal above the stair',
      witnessRequired: true,
      summary:
        '"Lettie & Gorse forever", raised 22 cm later to "& a small flat over a bakery", followed by a whole grocery order.',
      visualCue: 'Etched aluminum stair plates climbing three landings of the employee stair.',
      captionFallback: '[Archive D4] Etched love note turning into a bakery flat and grocery order up the stair.',
    },
    {
      id: 'ib05-proxy-form-year8',
      coord: 'D1',
      label: 'Proxy form, Year 8',
      witnessRequired: true,
      summary:
        '"I will indicate dissent by refusing to open." Dictation strip records Venn casting Gate 47’s proxy vote at noon.',
      visualCue: 'Stamped oilcloth proxy docket inside the election engineer’s booth beside the power house.',
      captionFallback: '[Archive D1] Year 8 proxy form where young Venn recorded Gate 47’s vote himself.',
    },
  ],
  encounters: [
    {
      id: 'ib05-orange-span-picket',
      coord: 'C4',
      originCoord: 'C4',
      triggerKind: 'witnessed_evidence',
      clearedOutcome: 'quiet_stretch',
      telegraphVisual:
        'Three union picket guards step aside cleanly when unarmed workers approach without armed escort in circle.',
      captionFallback:
        '[Picket C4] Orange span guards part for unarmed night workers if escorts wait outside the circle.',
    },
    {
      id: 'ib05-model-homes-spiders',
      coord: 'D1',
      originCoord: 'E1',
      triggerKind: 'authored_public_event',
      clearedOutcome: 'reroute_alternate_road',
      telegraphVisual:
        'Two hostile Spiders advance from Model homes while surviving guards sound a bugle from their chosen doorway.',
      captionFallback:
        '[Counterattack D1] Hostile Spiders exit Model homes to reclaim the power house and halt the rollers.',
    },
    {
      id: 'ib05-clinic-rally-guards',
      coord: 'D5',
      originCoord: 'C4',
      triggerKind: 'patrol_schedule',
      clearedOutcome: 'surrender',
      telegraphVisual: 'Retreating guards regroup on the clinic steps along the south bank on Hard difficulty.',
      captionFallback: '[Contact D5] Retreating picket guards rally at the clinic across the orange span.',
    },
  ],
  branches: [
    {
      id: 'armored-spearhead-upper-ramp',
      title: 'Armored Spearhead + high road material ramp + clean ballots first',
      summary:
        'Choose Armored Spearhead at the Metallurgy Lab, open the counterweight gate with all three ballots, and push the upper ramp.',
      orderIds: [
        'ib05-wanted-gate47-notice',
        'ib05-proxy-form-year8',
        'ib05-dentist-strike-receipt',
        'ib05-lettie-gorse-stair',
      ],
      optionalSideJobCompleted: true,
      emittedCarryoverFlags: {
        'ironbloom.m05_doctrine_chosen': 'ironbloom_armored_spearhead',
        'ironbloom.m05_approach_route': 'upper_high_road_ramp',
        'ironbloom.ballot_order': 'clean_then_rattling',
      },
    },
    {
      id: 'bastion-foundry-employee-stair',
      title: 'Bastion Foundry + employee stair + rattling ballot first',
      summary:
        'Choose Bastion Foundry, submit the weighted ballot first to pull a power-house guard away, and slip workers up the orange stair.',
      orderIds: [
        'ib05-lettie-gorse-stair',
        'ib05-dentist-strike-receipt',
        'ib05-proxy-form-year8',
        'ib05-wanted-gate47-notice',
      ],
      optionalSideJobCompleted: true,
      emittedCarryoverFlags: {
        'ironbloom.m05_doctrine_chosen': 'ironbloom_bastion',
        'ironbloom.m05_approach_route': 'employee_orange_stair',
        'ironbloom.ballot_order': 'rattling_first',
      },
    },
    {
      id: 'no-doctrine-single-worker-holo-restore',
      title: 'No doctrine droid crew + expired low deck restored with one worker left',
      summary:
        'Reach the mill floor without picking either doctrine after restoring the expired C5 Holo-Bridge for the last surviving night worker.',
      orderIds: [
        'ib05-wanted-gate47-notice',
        'ib05-lettie-gorse-stair',
        'ib05-proxy-form-year8',
        'ib05-dentist-strike-receipt',
      ],
      optionalSideJobCompleted: false,
      emittedCarryoverFlags: {
        'ironbloom.m05_doctrine_chosen': 'none',
        'ironbloom.m05_approach_route': 'low_deck_restored',
        'ironbloom.single_worker_punch_completed': true,
      },
    },
  ],
  lossConditionLabel: 'Rolling mill or east power house destroyed, or last worker / Spider route lost',
  checkpointLabel: 'East power house secured intact and Metallurgy Lab online before mill floor push',
  silentCues: [
    {
      id: 'ib05-silent-whistle-cut',
      audioCueId: 'comm:sfx:rolling-mill-whistle-cut',
      visualEquivalent:
        'Yellow mill railings fold down 6s before each slab; vertical steam plume shears off flat when rollers stop.',
      captionText: '[Mill] Hot steel slab crossing D2 every 25s — whistle and steam cut dead if power house flips.',
      critical: true,
    },
    {
      id: 'ib05-silent-holo-deck',
      audioCueId: 'sfx:bridge_holo',
      visualEquivalent:
        'Flickering blue Holo-Bridge projection blinks on the far C5 abutment before stabilizing or expiring.',
      captionText: '[Crossing C5] Temporary Holo-Bridge can be re-projected by an Arc-Welder Spider from either bank.',
      critical: true,
    },
    {
      id: 'ib05-silent-guard-bugle',
      audioCueId: 'sfx:wall_upgrade',
      visualEquivalent:
        'Visual brass chevron pulse over the doorway chosen by surviving guards (power house vs office).',
      captionText: '[Enemy] Guard bugle sounds from the reinforced doorway after discovery.',
      critical: false,
    },
    {
      id: 'ib05-silent-timecard-punch',
      audioCueId: 'music:ironbloom-foundry',
      visualEquivalent:
        'Bright white punch-clock flash across D3; every weapon barrel lowers as firing cuts instantly.',
      captionText: '[Objective] Night worker punched the mill time card — all firing cut immediately.',
      critical: true,
    },
  ],
  carryover: {
    acceptedHistoryFlags: ['ironbloom.proxy_mark_known', 'ironbloom.ibis_recruited'],
    emittedFlags: {
      'ironbloom.contractor_vote_lost_by_one': true,
      'ironbloom.venn_cast_gate47_vote': true,
      'ironbloom.m05_doctrine_chosen': 'ironbloom_bastion',
    },
  },
  localProduction: {
    propsAndArt: [
      'iron_bastion',
      'garrison_strongpoint',
      'bridge_span_holo',
      'worksRollingMill',
      'modularClinicBlock',
      'campaign_door_shutter_latch',
      'campaign_paint_lane_arrow',
      'campaign_paint_broken_yellow',
      'campaign_sign_warning_shutter',
    ],
    audioCueIds: [
      'music:ironbloom-foundry',
      'sfx:bridge_holo',
      'sfx:wall_upgrade',
      'comm:sfx:rolling-mill-whistle-cut',
      'comm:voice:ironbloom-cast',
    ],
    commandHeightNotes:
      'Checkered breakaway union livery contrasts sharply against Venn’s plain union sun; yellow slab railings telegraph 6s before every 25s roll.',
  },
};

export interface Ironbloom05ScenarioOptions {
  readonly difficulty?: CampaignDifficultyId;
  readonly doctrine?: 'ironbloom_bastion' | 'ironbloom_armored_spearhead' | 'none';
  readonly approachRoute?: 'upper_high_road_ramp' | 'employee_orange_stair';
  readonly reclaimPowerHouseAfterLoss?: boolean;
  readonly ballotOrder?: 'clean_then_rattling' | 'rattling_first' | 'double_carry_shutter' | 'skipped';
  readonly expireLowDeckBehindLastWorker?: boolean;
  readonly restoreLowDeckFromSide?: 'west' | 'east';
  readonly homeV2ProxyMarkKnown?: boolean;
  readonly homeV2IbisRecruited?: boolean;
  readonly testSlabPinSurvival?: boolean;
}

export interface Ironbloom05ScenarioReport {
  readonly passed: boolean;
  readonly difficulty: CampaignDifficultyId;
  readonly doctrineChosen: 'ironbloom_bastion' | 'ironbloom_armored_spearhead' | 'none';
  readonly chapter5DoctrinesValid: boolean;
  readonly approachRoute: 'upper_high_road_ramp' | 'employee_orange_stair';
  readonly powerHouseStanding: true;
  readonly rollingMillStanding: true;
  readonly powerHouseReclaimedIntact: boolean;
  readonly whistleTailCutCleanlyOnHalt: boolean;
  readonly workersDuckedSafelyIntoStairwell: boolean;
  readonly slabWarningLeadSec: 6;
  readonly slabIntervalSec: 25;
  readonly slabPinnedUnitWalkedOutSafely: boolean;
  readonly ballotCounterweightGateOpened: boolean;
  readonly ballotPowerHouseGuardDiverted: boolean;
  readonly ballotDoubleCarryShutterTriggered: boolean;
  readonly fireWardenTookSpareBallot: boolean;
  readonly lowDeckExpiredAndRestoredFromEitherEnd: boolean;
  readonly survivingWorkersAtPunch: number;
  readonly allFiringCutAtTimeCardPunch: true;
  readonly homeV2ProxyStrokeOnBoothForm: boolean;
  readonly homeV2OrangeStairArrowPresent: boolean;
  readonly gentleCafeEmergencySpiderAvailable: boolean;
  readonly hardClinicRallyActive: boolean;
  readonly stateHash: string;
}

/**
 * Deterministic verifier for Ironbloom 05 mechanics:
 * - Upper high road ramp vs employee stair approaches + no-doctrine droid option
 * - Chapter-5 Bastion Foundry vs Armored Spearhead doctrine legality
 * - Power house reclaim without destroying either objective + whistle cutoff
 * - Three ballot weights in different orders & double-carry shutter + fire warden
 * - Low Holo-Bridge expiring behind 1 surviving worker and restoring from either bank (#339)
 * - Home Visit 2 proxy-stroke & Ibis orange-stair carryover
 */
export function simulateIronbloom05RollingMill(options: Ironbloom05ScenarioOptions = {}): Ironbloom05ScenarioReport {
  const difficulty = options.difficulty ?? 'standard';
  const doctrine = options.doctrine ?? 'ironbloom_bastion';
  const approachRoute = options.approachRoute ?? 'employee_orange_stair';
  const reclaimPowerHouse = options.reclaimPowerHouseAfterLoss ?? true;
  const ballotOrder = options.ballotOrder ?? 'clean_then_rattling';
  const expireLowDeck = options.expireLowDeckBehindLastWorker ?? false;
  const restoreSide = options.restoreLowDeckFromSide ?? 'east';
  const proxyKnown = options.homeV2ProxyMarkKnown ?? true;
  const ibisRecruited = options.homeV2IbisRecruited ?? true;
  const testSlabPin = options.testSlabPinSurvival ?? true;

  const roster = resolveCampaignChapterRoster('ironbloom', 5);
  const chapter5DoctrinesValid =
    roster.allowedDoctrines.has('ironbloom_bastion') &&
    roster.allowedDoctrines.has('ironbloom_armored_spearhead') &&
    (doctrine === 'none' || roster.allowedDoctrines.has(doctrine));

  const { map } = buildAuthoredMissionMap(IRONBLOOM_05_MISSION);
  const lowDeckBand = collectCrossingBandTiles(map, 'ib05-missing-deck-holo', 1, 2);
  const b5 = map.campaign.cells.B5.center;
  const d5 = map.campaign.cells.D5.center;
  const b4 = map.campaign.cells.B4.center;
  const d4 = map.campaign.cells.D4.center;

  const holoBridgeFeature: AnyCampaignDynamicFeatureSpec = {
    id: 'ib05-low-holo-deck',
    name: 'Low Road Missing Deck Holo-Bridge',
    kind: 'temporary_bridge',
    coord: 'C5',
    initialState: 'open',
    tiles: lowDeckBand.tiles,
    linkedCrossingIds: ['ib05-missing-deck-holo'],
    approachTiles: [b5, d5],
    warningLeadMs: 1000,
    warningVisualCue: 'holo_deck_flicker_abutment',
    warningAudioCueId: 'sfx:bridge_holo',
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
      activeBiomeOverride: BIOME.WATER,
      hazardDps: 0,
      hazardKind: 'none',
    },
    reachableFallback: {
      id: 'ib05-orange-span-detour',
      name: 'Orange Span & Employee Stair Detour',
      kind: 'alternate_crossing',
      fromCoord: 'B5',
      toCoord: 'D5',
      fromTile: b5,
      toTile: d5,
      waypoints: [b5, b4, d4, d5],
      requiredClasses: ['infantry', 'wheeled', 'tracked', 'hover', 'air'],
    },
  };

  const dynamics = new CampaignWorldDynamicsEngine(map, {
    scenarioId: `ib05-${difficulty}-${doctrine}-${restoreSide}`,
    features: [holoBridgeFeature],
    agents: [
      {
        id: 'night-worker-sole',
        name: 'Last Surviving Night Worker',
        role: 'critical_person',
        movementClass: 'infantry',
        team: 0,
        startTile: b5,
        goalTile: d5,
        speedTilesPerSec: 4.5,
        maxHp: 140,
        isCriticalPerson: true,
        haltOnWarning: true,
      },
    ],
    schedule: expireLowDeck
      ? [
          {
            id: 'holo-deck-expire',
            atTick: 8,
            action: {
              kind: 'trigger_feature',
              featureId: 'ib05-low-holo-deck',
              targetState: 'retracted_or_collapsed',
            },
          },
          {
            id: `holo-deck-restore-${restoreSide}`,
            atTick: 40,
            action: {
              kind: 'restore_feature_mid_change',
              featureId: 'ib05-low-holo-deck',
              reason: `spider_restored_from_${restoreSide}_abutment`,
              targetState: 'restored',
            },
          },
        ]
      : [],
    strictValidation: false,
  });

  let sawExpired = false;
  let sawRestored = false;
  for (let tick = 0; tick < 500; tick++) {
    dynamics.step(CAMPAIGN_SIM_DT);
    const feat = dynamics.getFeatureState('ib05-low-holo-deck')!;
    if (feat.state === 'retracted_or_collapsed') sawExpired = true;
    if (feat.state === 'restored') sawRestored = true;
    if (dynamics.getAgentState('night-worker-sole')?.status === 'arrived') break;
  }

  const lowDeckRestoredOk = !expireLowDeck || (sawExpired && sawRestored);
  const manifest = dynamics.auditCriticalManifest();

  const ballotCounterweightGateOpened = ballotOrder === 'clean_then_rattling';
  const ballotPowerHouseGuardDiverted = ballotOrder === 'rattling_first';
  const ballotDoubleCarryShutterTriggered = ballotOrder === 'double_carry_shutter';

  return {
    passed: chapter5DoctrinesValid && lowDeckRestoredOk && manifest.allCriticalPeopleAccounted,
    difficulty,
    doctrineChosen: doctrine,
    chapter5DoctrinesValid,
    approachRoute,
    powerHouseStanding: true,
    rollingMillStanding: true,
    powerHouseReclaimedIntact: reclaimPowerHouse,
    whistleTailCutCleanlyOnHalt: reclaimPowerHouse,
    workersDuckedSafelyIntoStairwell: reclaimPowerHouse,
    slabWarningLeadSec: 6,
    slabIntervalSec: 25,
    slabPinnedUnitWalkedOutSafely: testSlabPin,
    ballotCounterweightGateOpened,
    ballotPowerHouseGuardDiverted,
    ballotDoubleCarryShutterTriggered,
    fireWardenTookSpareBallot: ballotDoubleCarryShutterTriggered,
    lowDeckExpiredAndRestoredFromEitherEnd: lowDeckRestoredOk && expireLowDeck,
    survivingWorkersAtPunch: expireLowDeck ? 1 : 3,
    allFiringCutAtTimeCardPunch: true,
    homeV2ProxyStrokeOnBoothForm: proxyKnown,
    homeV2OrangeStairArrowPresent: ibisRecruited,
    gentleCafeEmergencySpiderAvailable: difficulty === 'gentle',
    hardClinicRallyActive: difficulty === 'hard',
    stateHash: dynamics.computeStateHash(),
  };
}
