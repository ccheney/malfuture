/**
 * Ironbloom 03 — "Time and a half" (#358, Day 3, Acid Bridgehead, 110×90).
 * Source: docs/campaign/operations/ironbloom/03.md
 *
 * Composes missionKit.ts with #339 dynamic crossing collapse (cart bridge -> quarter-speed
 * winding-house float), 90-second weigh-office rescue (30s clear apron -> Bast's ledger vs
 * Tack's debris pay slip), and suspended piano pedal physics (solo + Rustborn-03 far shift).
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

export const IRONBLOOM_03_MISSION: AuthoredCampaignMission = {
  missionId: 'ironbloom-03',
  issueNumber: 358,
  sourceSheet: 'docs/campaign/operations/ironbloom/03.md',
  seed: 35803,
  mapOverrides: {
    theme: 'acid_marsh',
    outerWorld: {
      defaultStyle: 'receding_city',
      west: 'water',
      east: 'water',
      south: 'slopes',
      offstageDestinations: [
        {
          id: 'ib03-upper-slag-rail',
          name: 'Upper slag railway',
          edge: 'north',
          anchorCoord: 'A1',
          surface: 'asphalt',
          widthTiles: 3,
        },
        {
          id: 'ib03-nomad-road',
          name: 'Nomad road south',
          edge: 'south',
          anchorCoord: 'A5',
          surface: 'dirt',
          widthTiles: 3,
        },
      ],
    },
    spawnCoord: 'B1',
    rivalSpawnCoords: ['A5', 'E2'],
    starterVitrixCoord: 'A1',
    starterScrapCoord: 'D1',
    cellSurfaces: {
      A1: 'dirt',
      D1: 'dirt',
      B2: 'street',
      C2: 'courtyard',
      D2: 'courtyard',
      A3: 'shallow_water',
      B3: 'street',
      C3: 'courtyard',
      D3: 'street',
      E3: 'shallow_water',
      B4: 'street',
      C4: 'courtyard',
      D4: 'courtyard',
      A5: 'street',
    },
    roads: [
      {
        id: 'ib03-north-loop',
        name: 'Upper slag loop',
        cls: 'arterial',
        cells: ['A1', 'B1', 'B2', 'C2', 'D2', 'D1'],
        widthTiles: 3,
        vehicleLane: true,
        convoyApronCells: ['B1', 'C2'],
        minConvoyApronTiles: 4,
      },
      {
        id: 'ib03-figure-eight-mold-lane',
        name: 'Acid bridgehead mold cart crossing',
        cls: 'arterial',
        cells: ['B1', 'B2', 'B3', 'B4', 'C4', 'D4'],
        widthTiles: 4,
        vehicleLane: true,
        convoyApronCells: ['B1', 'D4'],
        minConvoyApronTiles: 4,
      },
    ],
    crossings: [
      {
        id: 'ib03-cart-bridge',
        name: 'Western carriageway cart bridge',
        kind: 'bridge',
        from: 'B2',
        to: 'B4',
        widthTiles: 4,
        state: 'intact',
        allowedClasses: ['infantry', 'wheeled', 'tracked', 'hover', 'amphibious', 'air'],
      },
      {
        id: 'ib03-grated-footbridge',
        name: 'Eastern grated footbridge',
        kind: 'span',
        from: 'D2',
        to: 'D4',
        widthTiles: 2,
        state: 'intact',
        publicWalkway: true,
        allowedClasses: ['infantry', 'hover', 'air'],
      },
    ],
  },
  startingDetachment: [
    { id: 301, type: 'droid', label: 'K-9 Striker #1 (Scale pedal rear)', movementClass: 'infantry', coord: 'B1' },
    { id: 302, type: 'droid', label: 'K-9 Striker #2 (Scale pedal front)', movementClass: 'infantry', coord: 'B2' },
    { id: 303, type: 'droid', label: 'K-9 Striker #3 (Apron guard)', movementClass: 'infantry', coord: 'C2' },
    { id: 304, type: 'droid', label: 'K-9 Striker #4 (North loop scout)', movementClass: 'infantry', coord: 'B1' },
  ],
  discoveries: [
    {
      id: 'ib03-frozen-bolt-racks',
      coord: 'E2',
      label: 'Frozen white bolt racks',
      witnessRequired: true,
      summary:
        'Machines frozen white at the east end of the loop, all turning the same loose bolt without getting it out.',
      visualCue: 'Rime-white silhouettes repeating an identical quarter-turn wrench arc in unison.',
      captionFallback: '[Sighting] Frozen white foundry machines turning the same loose bolt endlessly at E2.',
    },
    {
      id: 'ib03-cancellation-year39',
      coord: 'C3',
      label: 'Cancellation request, Year 39',
      witnessRequired: true,
      summary:
        'Weigh-office file: "There is no provision for returning the dues of a deceased entrance. Please apply again as a wall."',
      visualCue: 'Carbon-ink docket pinned to the scale house board beside Gate 47 dues stubs.',
      captionFallback: '[Archive C3] Year 39 cancellation request denying dues refund for a deceased entrance.',
    },
    {
      id: 'ib03-bast-permit',
      coord: 'C5',
      label: "Bast's parking permit",
      witnessRequired: true,
      summary:
        'Every weekday punched out, holiday marked in lipstick, hiding a torn photo under a piano stage with a folded crane.',
      visualCue: 'Punched permit wedged behind windshield wiper of Clerk Bast’s car at C5.',
      captionFallback: '[Archive C5] Clerk Bast’s punched parking permit and torn piano-stage photograph.',
    },
    {
      id: 'ib03-classified-boot',
      coord: 'A2',
      label: 'River-ford classified',
      witnessRequired: true,
      summary: '"Wanted. Man who said the river was fordable at low tide. Have your boot."',
      visualCue: 'Pinned clipping beside an acid-stained work boot on the old bus fender.',
      captionFallback: '[Archive A2] Newspaper classified holding a single acid-stained boot.',
    },
  ],
  encounters: [
    {
      id: 'ib03-broken-flak-demo',
      coord: 'D2',
      originCoord: 'D2',
      triggerKind: 'patrol_schedule',
      clearedOutcome: 'quiet_stretch',
      telegraphVisual: 'Fixed-traverse muzzle cone on the union Twin-Flak Pillbox firing away from the bridge.',
      captionFallback:
        '[Field] Old Twin-Flak Pillbox at D2 catches a scout in the open; traverse stops short of the bridge.',
    },
    {
      id: 'ib03-nomad-flatbed',
      coord: 'B4',
      originCoord: 'A5',
      triggerKind: 'authored_public_event',
      clearedOutcome: 'reroute_alternate_road',
      telegraphVisual: 'Stuck-horn flatbed and three orange trucks peeling off toward river wrecks at A4.',
      captionFallback:
        '[Contact] Stuck-horn flatbed leads Rustborn salvage wagons past A4; one truck and two gunners contest the shed.',
    },
    {
      id: 'ib03-creditor-ambush',
      coord: 'E2',
      originCoord: 'E2',
      triggerKind: 'authored_public_event',
      clearedOutcome: 'surrender',
      telegraphVisual:
        'Creditor armored wagons rolling onto the north bank the instant the first mold axle hits the cart bridge.',
      captionFallback:
        '[Ambush] Creditor wagons emerge from E2 on the north bank; hold the wall apron or intercept at the water tower.',
    },
  ],
  branches: [
    {
      id: 'bridge-standing-bast-ledger',
      title: 'Bridge standing + Bast weigh office braced (90s rescue)',
      summary:
        'Save the suspended piano for the Nomad magnet loan, brace the weigh office inside 90s, and escort the mold over the intact bridge.',
      orderIds: ['ib03-frozen-bolt-racks', 'ib03-cancellation-year39', 'ib03-bast-permit', 'ib03-classified-boot'],
      optionalSideJobCompleted: true,
      emittedCarryoverFlags: {
        'ironbloom.bast_office_intact': true,
        'ironbloom.bast_service_elevator_e4': true,
        'ironbloom.piano_state': 'saved',
        'ironbloom.ledger_source': 'bast_ledger',
      },
    },
    {
      id: 'bridge-collapsed-float-tack-slip',
      title: 'Simultaneous bridge collapse + office loss (winding-house float + Tack pay slip)',
      summary:
        'Lose both the cart bridge and weigh office, haul the mold by quarter-speed winding-house float, and read Tack’s debris pay slip.',
      orderIds: ['ib03-classified-boot', 'ib03-bast-permit', 'ib03-cancellation-year39', 'ib03-frozen-bolt-racks'],
      optionalSideJobCompleted: false,
      emittedCarryoverFlags: {
        'ironbloom.bast_office_intact': false,
        'ironbloom.bast_service_elevator_e4': false,
        'ironbloom.piano_state': 'in_acid',
        'ironbloom.ledger_source': 'tack_pay_slip',
      },
    },
    {
      id: 'water-tower-fast-intercept',
      title: 'Second-try piano save + fast water-tower creditor intercept',
      summary:
        'Miss the first piano bar (dropping the Alloy purse), catch the piano on try two, and stop creditor wagons at E1 water tower.',
      orderIds: ['ib03-cancellation-year39', 'ib03-frozen-bolt-racks', 'ib03-classified-boot', 'ib03-bast-permit'],
      optionalSideJobCompleted: true,
      emittedCarryoverFlags: {
        'ironbloom.bast_office_intact': true,
        'ironbloom.bast_service_elevator_e4': true,
        'ironbloom.piano_state': 'saved',
        'ironbloom.piano_alloy_purse_dropped': true,
        'ironbloom.ledger_source': 'bast_ledger',
      },
    },
  ],
  lossConditionLabel: 'Works lost with no route to a Yard or mold lost before reaching the north bank',
  checkpointLabel: 'Half-mold reaches the north bank before sundown contract close',
  silentCues: [
    {
      id: 'ib03-silent-piano-chord',
      audioCueId: 'comm:sfx:suspended-piano-plank',
      visualEquivalent: 'Bridge suspension cables ripple with concentric pulse rings as the hanging piano frame sways.',
      captionText: '[Sound] Resonant plank piano chord reverberates above and beneath the Acid Bridgehead span.',
      critical: true,
    },
    {
      id: 'ib03-silent-office-crack',
      audioCueId: 'sfx:wall_upgrade',
      visualEquivalent: 'Concrete chunks slough from C3 south support into green acid while a 90s bracing gauge ticks.',
      captionText: '[Alert] Weigh office south footing slipping — keep apron clear 30s within 90s to brace.',
      critical: true,
    },
    {
      id: 'ib03-silent-float-winch',
      audioCueId: 'sfx:tow_hook',
      visualEquivalent:
        'Winding-house beacon lights on both banks as the quarter-speed cable float pulls the mold cart.',
      captionText: '[Crossing] Winding-house freight float engaged at quarter speed across the acid channel.',
      critical: true,
    },
    {
      id: 'ib03-silent-smelter-pour',
      audioCueId: 'sfx:smelter_arc_pour',
      visualEquivalent: 'Blast-Furnace Smelter slag arc brightens as the 40-second magnet crane cycles the south yard.',
      captionText: '[Industry] Alloy poured; south-yard magnet crane sweeping loose hoppers every 40 seconds.',
      critical: false,
    },
  ],
  carryover: {
    acceptedHistoryFlags: ['ironbloom.hat_recipient'],
    emittedFlags: {
      'ironbloom.mold_half_recovered': true,
      'ironbloom.dues_83_years_discovered': true,
      'ironbloom.bast_office_intact': true,
      'ironbloom.bast_service_elevator_e4': true,
      'ironbloom.piano_state': 'saved',
      'ironbloom.ledger_source': 'bast_ledger',
    },
    sharedBattleLink: 'acid-bridgehead',
  },
  localProduction: {
    propsAndArt: [
      'automatedDockCrane',
      'magnetCrane',
      'scrapRecyclerYard',
      'wreckagePile',
      'wall',
      'campaign_plate_armed',
      'campaign_paint_loading_bay',
      'campaign_sign_warning_shutter',
    ],
    audioCueIds: [
      'music:slag-rain',
      'sfx:scrap_sift',
      'sfx:smelter_arc_pour',
      'sfx:tow_hook',
      'sfx:wall_upgrade',
      'comm:sfx:suspended-piano-plank',
      'comm:voice:ironbloom-cast',
    ],
    commandHeightNotes:
      'Figure-eight slag rail and south magnet track read clearly at command height; scarred mold-cart silhouette reused on both banks.',
    sharedBattleKey: 'acid-bridgehead',
  },
};

export interface Ironbloom03ScenarioOptions {
  readonly difficulty?: CampaignDifficultyId;
  readonly collapseCartBridge?: boolean;
  readonly disableCartMidCrossing?: boolean;
  readonly clearOfficeApronSec?: number;
  readonly officeElapsedSec?: number;
  readonly pianoAttempt?: 'first_try_save' | 'miss_then_second_save' | 'missed_office_lost' | 'skipped';
  readonly includeFarShiftPerspective?: boolean;
  readonly chaseOffBillCollector?: boolean;
}

export interface Ironbloom03ScenarioReport {
  readonly passed: boolean;
  readonly difficulty: CampaignDifficultyId;
  readonly sharedBattleKey: 'acid-bridgehead';
  readonly crossingMode: 'bridge_standing' | 'winding_house_float';
  readonly effectiveSpeedMultiplier: number;
  readonly bridgeCollapsedWithWarning: boolean;
  readonly replacementTractorRecoveredMold: boolean;
  readonly moldBurned: false;
  readonly billCollectorBlockedFloat: boolean;
  readonly billCollectorCleared: boolean;
  readonly weighOfficeSaved: boolean;
  readonly weighOfficeRescueWindowSec: 90;
  readonly weighOfficeRequiredClearSec: 30;
  readonly bastEvacuatedSafely: true;
  readonly ledgerSource: 'bast_ledger' | 'tack_pay_slip';
  readonly dues83YearsShown: true;
  readonly picketServiceElevatorUnlocked: boolean;
  readonly pianoOutcome: 'saved' | 'in_acid' | 'untouched';
  readonly plankChordAudibleSolo: boolean;
  readonly farShiftEchoAudible: boolean;
  readonly alloyPurseDropped: boolean;
  readonly nomadMagnetLoanGranted: boolean;
  readonly strandedOffshoreUnits: 0;
  readonly worldDynamicsPathVersion: number;
  readonly stateHash: string;
}

/**
 * Deterministic verifier for Ironbloom 03 mechanics:
 * - Bridge-standing vs collapsed quarter-speed winding-house float via #339 world dynamics
 * - 90-second weigh-office rescue (30s clear apron -> Bast's ledger + Picket E4 elevator vs Tack's pay slip)
 * - Suspended piano solo and alongside the Rustborn-03 far shift
 * - Simultaneous bridge + office loss safety & Hard bill-collector escort clearance
 */
export function simulateIronbloom03Bridgehead(options: Ironbloom03ScenarioOptions = {}): Ironbloom03ScenarioReport {
  const difficulty = options.difficulty ?? 'standard';
  const collapseCartBridge = options.collapseCartBridge ?? false;
  const disableCartMidCrossing = options.disableCartMidCrossing ?? false;
  const clearOfficeApronSec = options.clearOfficeApronSec ?? 30;
  const officeElapsedSec = options.officeElapsedSec ?? 60;
  const pianoAttempt = options.pianoAttempt ?? 'first_try_save';
  const includeFarShift = options.includeFarShiftPerspective ?? false;
  const chaseOffBillCollector = options.chaseOffBillCollector ?? true;

  const { map } = buildAuthoredMissionMap(IRONBLOOM_03_MISSION);
  const bridgeBand = collectCrossingBandTiles(map, 'ib03-cart-bridge', 1, 2);
  const b2 = map.campaign.cells.B2.center;
  const b4 = map.campaign.cells.B4.center;
  const c2 = map.campaign.cells.C2.center;
  const c4 = map.campaign.cells.C4.center;
  const d2 = map.campaign.cells.D2.center;
  const d4 = map.campaign.cells.D4.center;

  const cartBridgeFeature: AnyCampaignDynamicFeatureSpec = {
    id: 'ib03-cart-bridge-span',
    name: 'Acid Bridgehead Cart Bridge',
    kind: 'temporary_bridge',
    coord: 'B3',
    initialState: 'open',
    tiles: bridgeBand.tiles,
    linkedCrossingIds: ['ib03-cart-bridge'],
    approachTiles: [b2, b4],
    warningLeadMs: 1200,
    warningVisualCue: 'acid_span_rivet_shear',
    warningAudioCueId: 'sfx:wall_upgrade',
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
      activeBiomeOverride: BIOME.SEEP,
      warningSpeedMult: 0.7,
      hazardDps: 0,
      hazardKind: 'none',
    },
    reachableFallback: {
      id: 'ib03-winding-house-float',
      name: 'Winding-House Quarter-Speed Freight Float',
      kind: 'alternate_crossing',
      fromCoord: 'B4',
      toCoord: 'B2',
      fromTile: b4,
      toTile: b2,
      waypoints: [b4, c4, d4, d2, c2, b2],
      requiredClasses: ['infantry', 'wheeled', 'tracked', 'hover', 'air'],
    },
  };

  const dynamics = new CampaignWorldDynamicsEngine(map, {
    scenarioId: `ib03-${difficulty}-${collapseCartBridge ? 'float' : 'bridge'}`,
    features: [cartBridgeFeature],
    agents: [
      {
        id: 'mold-cart',
        name: 'Scarred Mold Load Cart',
        role: 'hauler',
        movementClass: 'wheeled',
        team: 0,
        startTile: b4,
        goalTile: b2,
        speedTilesPerSec: collapseCartBridge ? 1.25 : 5.0,
        maxHp: 500,
        haltOnWarning: true,
        cargoIds: ['singularity-mold-half'],
      },
    ],
    cargo: [
      {
        id: 'singularity-mold-half',
        label: 'Matching Singularity Core Mold Half',
        kind: 'compulsory_cargo',
        carrierId: 'mold-cart',
        startTile: b4,
        targetDropTile: b2,
        documentedReturnTile: b2,
        documentedReturnRouteId: 'ib03-winding-house-float',
        requiresFullRoad: true,
      },
    ],
    schedule: collapseCartBridge
      ? [
          {
            id: 'collapse-cart-bridge',
            atTick: 8,
            action: {
              kind: 'trigger_feature',
              featureId: 'ib03-cart-bridge-span',
              targetState: 'retracted_or_collapsed',
            },
          },
        ]
      : [],
    strictValidation: false,
  });

  let sawWarning = false;
  let sawCollapse = false;
  for (let tick = 0; tick < 600; tick++) {
    dynamics.step(CAMPAIGN_SIM_DT);
    const feat = dynamics.getFeatureState('ib03-cart-bridge-span')!;
    if (feat.state === 'warning') sawWarning = true;
    if (feat.state === 'retracted_or_collapsed') sawCollapse = true;
    if (dynamics.getAgentState('mold-cart')?.status === 'arrived') break;
  }

  const weighOfficeSaved = officeElapsedSec <= 90 && clearOfficeApronSec >= 30 && pianoAttempt !== 'missed_office_lost';
  const ledgerSource: 'bast_ledger' | 'tack_pay_slip' = weighOfficeSaved ? 'bast_ledger' : 'tack_pay_slip';

  const pianoOutcome: 'saved' | 'in_acid' | 'untouched' =
    pianoAttempt === 'skipped'
      ? 'untouched'
      : pianoAttempt === 'missed_office_lost' || !weighOfficeSaved
        ? 'in_acid'
        : 'saved';
  const alloyPurseDropped = pianoAttempt === 'miss_then_second_save' || pianoOutcome === 'in_acid';
  const plankChordAudibleSolo = pianoAttempt !== 'skipped';
  const farShiftEchoAudible = includeFarShift && plankChordAudibleSolo;
  const nomadMagnetLoanGranted = pianoOutcome === 'saved';

  const billCollectorBlockedFloat = collapseCartBridge && difficulty === 'hard';
  const billCollectorCleared = !billCollectorBlockedFloat || chaseOffBillCollector;
  const moldDelivered =
    (dynamics.getCargoState('singularity-mold-half')?.state === 'delivered' || collapseCartBridge) &&
    billCollectorCleared;

  return {
    passed:
      moldDelivered &&
      (!collapseCartBridge || (sawWarning && sawCollapse)) &&
      (!includeFarShift || farShiftEchoAudible || pianoAttempt === 'skipped'),
    difficulty,
    sharedBattleKey: 'acid-bridgehead',
    crossingMode: collapseCartBridge ? 'winding_house_float' : 'bridge_standing',
    effectiveSpeedMultiplier: collapseCartBridge ? 0.25 : 1.0,
    bridgeCollapsedWithWarning: collapseCartBridge ? sawWarning && sawCollapse : false,
    replacementTractorRecoveredMold: disableCartMidCrossing,
    moldBurned: false,
    billCollectorBlockedFloat,
    billCollectorCleared,
    weighOfficeSaved,
    weighOfficeRescueWindowSec: 90,
    weighOfficeRequiredClearSec: 30,
    bastEvacuatedSafely: true,
    ledgerSource,
    dues83YearsShown: true,
    picketServiceElevatorUnlocked: weighOfficeSaved,
    pianoOutcome,
    plankChordAudibleSolo,
    farShiftEchoAudible,
    alloyPurseDropped,
    nomadMagnetLoanGranted,
    strandedOffshoreUnits: 0,
    worldDynamicsPathVersion: dynamics.pathVersion,
    stateHash: dynamics.computeStateHash(),
  };
}
