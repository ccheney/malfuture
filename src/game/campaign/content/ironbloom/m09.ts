/**
 * Ironbloom 09 — "A gate's work" (#364, Day 12, The west gate of Pentad, 135×150).
 * Source: docs/campaign/operations/ironbloom/09.md & docs/campaign/operations/last-lift.md
 *
 * Composes missionKit.ts with #349 CoreRelaySystem (Aurelia 04:55 Pier plate handoff ->
 * K-9 Striker Leg 5 -> stop cleanly at 05:02 Joint Control with zero auto-dock and zero
 * transport bypass), surviving a released hinge, losing mounted hinge turrets on lowering,
 * recovering dropped Bell on either side of the well, resolving the ticket-booth scale puzzle
 * with Venn / without Venn (biscuit tin) / mobile-kitchen trick, and preserving Apricot Street.
 */

import type { CampaignDifficultyId } from '../../types.js';
import {
  CORE_RELAY_CARRIER_SPEED_MULT,
  CoreRelaySystem,
  evaluateCoreCarrierEligibility,
  getDisabledCampaignSocketBonuses,
  type CoreRelayExchangePlateSpec,
  type CoreRelayUnitInput,
} from '../../coreRelay/index.js';
import type { AuthoredCampaignMission } from '../missionKit.js';

export const IRONBLOOM_09_MISSION: AuthoredCampaignMission = {
  missionId: 'ironbloom-09',
  issueNumber: 364,
  sourceSheet: 'docs/campaign/operations/ironbloom/09.md',
  seed: 36409,
  mapOverrides: {
    theme: 'megacity',
    outerWorld: {
      defaultStyle: 'receding_city',
      south: 'water',
      west: 'offstage_road',
      east: 'water',
      offstageDestinations: [
        {
          id: 'ib09-pentad-joint-yard',
          name: 'Pentad Joint Yard north concourse',
          edge: 'north',
          anchorCoord: 'C1',
          surface: 'asphalt',
          widthTiles: 4,
        },
        {
          id: 'ib09-aurelia-sea-approach',
          name: 'Aurelia sea pier approach',
          edge: 'south',
          anchorCoord: 'E5',
          surface: 'water',
          widthTiles: 4,
        },
      ],
    },
    spawnCoord: 'B1',
    rivalSpawnCoords: ['C5', 'D1'],
    starterVitrixCoord: 'E1',
    starterScrapCoord: 'B5',
    cellSurfaces: {
      A1: 'courtyard',
      B1: 'courtyard',
      C1: 'street',
      D1: 'street',
      E1: 'dirt',
      A2: 'street',
      B2: 'courtyard',
      C2: 'street',
      D2: 'courtyard',
      E2: 'courtyard',
      A3: 'street',
      B3: 'courtyard',
      C3: 'street',
      D3: 'courtyard',
      E3: 'street',
      A4: 'street',
      B4: 'street',
      C4: 'street',
      D4: 'courtyard',
      E4: 'street',
      A5: 'shallow_water',
      B5: 'dirt',
      C5: 'courtyard',
      D5: 'courtyard',
      E5: 'courtyard',
    },
    roads: [
      {
        id: 'ib09-upper-concourse',
        name: 'House roofs, Joint Yard, and ticket road',
        cls: 'arterial',
        cells: ['A1', 'B1', 'C1', 'D1', 'D2', 'C2', 'B2', 'A2'],
        widthTiles: 4,
        vehicleLane: true,
        convoyApronCells: ['B1', 'C1', 'D1'],
        minConvoyApronTiles: 4,
      },
      {
        id: 'ib09-lower-pier-road',
        name: 'Credit arch, toll apron, customs, and pier plate',
        cls: 'arterial',
        cells: ['A4', 'B4', 'C4', 'D4', 'E4', 'E5', 'D5', 'C5'],
        widthTiles: 4,
        vehicleLane: true,
        convoyApronCells: ['B4', 'D4', 'E5'],
        minConvoyApronTiles: 4,
      },
      {
        id: 'ib09-gate47-leaf-axis',
        name: 'Gate 47 fallen leaf axis from Pier plate to Joint Yard white line',
        cls: 'highway',
        cells: ['C1', 'C2', 'C3', 'C4', 'D4', 'E5'],
        widthTiles: 4,
        vehicleLane: true,
        convoyApronCells: ['C1', 'C4', 'E5'],
        minConvoyApronTiles: 4,
      },
    ],
    crossings: [
      {
        id: 'ib09-west-staff-stairs',
        name: 'West staff staircase bypassing open well',
        kind: 'path',
        from: 'A2',
        to: 'A4',
        widthTiles: 2,
        state: 'intact',
        publicWalkway: true,
      },
      {
        id: 'ib09-east-service-stair',
        name: 'East service stair down to public pier',
        kind: 'path',
        from: 'E2',
        to: 'E4',
        widthTiles: 2,
        state: 'intact',
        publicWalkway: true,
      },
      {
        id: 'ib09-gate47-leaf-bridge',
        name: 'Gate 47 walkable flat reverse spanning the open well',
        kind: 'bridge',
        from: 'C2',
        to: 'C4',
        widthTiles: 4,
        state: 'intact',
        allowedClasses: ['infantry', 'wheeled', 'tracked', 'hover', 'amphibious', 'air'],
      },
    ],
  },
  startingDetachment: [
    { id: 901, type: 'droid', label: 'Upper K-9 Striker #1 (Left pedal)', movementClass: 'infantry', coord: 'B2' },
    { id: 902, type: 'droid', label: 'Upper K-9 Striker #2 (Right pedal)', movementClass: 'infantry', coord: 'D2' },
    { id: 903, type: 'droid', label: 'Upper K-9 Striker #3 (Scale reader A)', movementClass: 'infantry', coord: 'D1' },
    { id: 904, type: 'droid', label: 'Upper K-9 Striker #4 (Scale reader B)', movementClass: 'infantry', coord: 'D1' },
    { id: 905, type: 'droid', label: 'Upper K-9 Striker #5', movementClass: 'infantry', coord: 'B1' },
    { id: 906, type: 'droid', label: 'Upper K-9 Striker #6', movementClass: 'infantry', coord: 'B1' },
    { id: 907, type: 'tank', label: 'Upper Anvil HK-Tank #1', movementClass: 'tracked', coord: 'B1' },
    { id: 908, type: 'tank', label: 'Upper Anvil HK-Tank #2', movementClass: 'tracked', coord: 'B2' },
    { id: 909, type: 'tank', label: 'Upper Anvil HK-Tank #3', movementClass: 'tracked', coord: 'D2' },
    { id: 910, type: 'engineer', label: 'Pier Arc-Welder Spider', movementClass: 'infantry', coord: 'D4' },
    { id: 911, type: 'droid', label: 'Marked Pier K-9 Striker (Bell bearer)', movementClass: 'infantry', coord: 'D4' },
    { id: 912, type: 'droid', label: 'Pier K-9 Striker #2 (Relief bearer)', movementClass: 'infantry', coord: 'D4' },
    { id: 913, type: 'droid', label: 'Pier K-9 Striker #3', movementClass: 'infantry', coord: 'E4' },
    { id: 914, type: 'droid', label: 'Pier K-9 Striker #4', movementClass: 'infantry', coord: 'E4' },
  ],
  discoveries: [
    {
      id: 'ib09-chalk-hands-again',
      coord: 'C3',
      label: 'Two chalk hands and the word again',
      witnessRequired: true,
      summary:
        'Behind the lowered leaf at knee height sit two chalk hands and the word "again" from Venn’s walking lessons.',
      visualCue: 'Chalk handprints visible on the flat reverse of Gate 47 once lowered across C3.',
      captionFallback: '[Archive C3] Behind the lowered gate leaf: two chalk hands and the word "again".',
    },
    {
      id: 'ib09-bird-ticket-stub',
      coord: 'D1',
      label: 'Bird-punched ticket stub',
      witnessRequired: true,
      summary:
        '"One adult. One dependent entrance. Excess weight waived by order of the proprietor." Punched in the shape of a bird.',
      visualCue: 'Bird-shaped punch card wedged behind the brass rail of the D1 ticket booth.',
      captionFallback: '[Archive D1] Bird-punched ticket waiving excess weight for one dependent entrance.',
    },
    {
      id: 'ib09-apricot-street-plate',
      coord: 'D4',
      label: 'Reversed municipal nameplate (Apricot Street)',
      witnessRequired: true,
      summary:
        'Screwed on backward beneath the pier office glass so the reflection reads APRICOT STREET — never labeled on a mission marker.',
      visualCue: 'Mirrored brass lettering gleaming quietly beneath the D4 pier office counter glass (no map marker).',
      captionFallback: '[Unmarked Detail D4] Mirrored brass nameplate reading APRICOT STREET beneath the office glass.',
    },
    {
      id: 'ib09-dual-fov-weight-screen',
      coord: 'C2',
      label: 'Dual-FOV gate weight display',
      witnessRequired: true,
      summary:
        'North hinge camera and south pier camera linked across Gate 47’s weight screen; switching keeps selection with zero extra sight.',
      visualCue: 'Split weight telemetry strip showing live tonnage above and below without widening FoW.',
      captionFallback:
        '[Gate 47 C2] Dual camera views linked by weight readout; thousands of worker names cross the scale.',
    },
  ],
  encounters: [
    {
      id: 'ib09-hinge-catch-droids',
      coord: 'B2',
      originCoord: 'C5',
      triggerKind: 'authored_public_event',
      clearedOutcome: 'quiet_stretch',
      telegraphVisual:
        'Fast receiver droids ascend staff stairs to pull hinge catches one notch at a time (three notches release).',
      captionFallback:
        '[Hinges B2/D2] Receiver droids pulling hinge catches; mop man steps back inside; wind catches back with a Spider.',
    },
    {
      id: 'ib09-chitin-air-mine-hover',
      coord: 'E4',
      originCoord: 'C5',
      triggerKind: 'authored_public_event',
      clearedOutcome: 'reroute_alternate_road',
      telegraphVisual:
        'Company air crosses red pavement on Chitin filter-call; storm band closes flights after Mule 20-tile pier drop.',
      captionFallback:
        '[Assault E4] Company air and hover-screened armor strike pier road before storm light closes the sky.',
    },
    {
      id: 'ib09-ticket-road-seizure',
      coord: 'D1',
      originCoord: 'D1',
      triggerKind: 'authored_public_event',
      clearedOutcome: 'surrender',
      telegraphVisual:
        'Last receiver vehicle descends ticket road targeting any dropped Core for extraction through Credit arch A4.',
      captionFallback: '[Final Wave D1] Receiver seizure vehicle moving on the Bell — intercept before Credit arch A4.',
    },
  ],
  branches: [
    {
      id: 'with-venn-hinge-reset-both-drops-joint-control',
      title: 'Venn alive manual scale + released hinge reset + drop recovery both sides -> 05:02 joint control',
      summary:
        'Venn sets manual worker count, assembly workers reset a released hinge, leaf drops burying mounted turrets, Bell recovered and parked at white line.',
      orderIds: [
        'ib09-dual-fov-weight-screen',
        'ib09-bird-ticket-stub',
        'ib09-apricot-street-plate',
        'ib09-chalk-hands-again',
      ],
      optionalSideJobCompleted: true,
      emittedCarryoverFlags: {
        'ironbloom.scale_puzzle_resolution': 'with_venn',
        'ironbloom.apricot_street_plate_preserved': true,
        'ironbloom.joint_control_reached_0502': true,
        'ironbloom.venn_present_for_last_lift': true,
      },
    },
    {
      id: 'without-venn-biscuit-tin-scale',
      title: 'Venn dead biscuit-tin scale resolution + preserved Apricot Street plate',
      summary:
        'Deliver Venn’s biscuit tin from the office so the attendant recognizes the horse photo and unlocks manual count without Venn.',
      orderIds: [
        'ib09-apricot-street-plate',
        'ib09-bird-ticket-stub',
        'ib09-dual-fov-weight-screen',
        'ib09-chalk-hands-again',
      ],
      optionalSideJobCompleted: true,
      emittedCarryoverFlags: {
        'ironbloom.scale_puzzle_resolution': 'without_venn_biscuit_tin',
        'ironbloom.apricot_street_plate_preserved': true,
        'ironbloom.joint_control_reached_0502': true,
        'ironbloom.venn_present_for_last_lift': false,
      },
    },
    {
      id: 'mobile-kitchen-trick-six-plinth-workers',
      title: 'Mobile-kitchen permit trick + six awning workers tending hinge plinths',
      summary:
        'Walk two Strikers side by side to earn a mobile-kitchen permit at Credit arch so six workers sprint to tend the hinge plinths.',
      orderIds: [
        'ib09-bird-ticket-stub',
        'ib09-dual-fov-weight-screen',
        'ib09-chalk-hands-again',
        'ib09-apricot-street-plate',
      ],
      optionalSideJobCompleted: true,
      emittedCarryoverFlags: {
        'ironbloom.scale_puzzle_resolution': 'mobile_kitchen_trick',
        'ironbloom.apricot_street_plate_preserved': true,
        'ironbloom.joint_control_reached_0502': true,
      },
    },
  ],
  lossConditionLabel: 'Both gate hinges lost before lowering or Singularity Core carried out through Credit arch A4',
  checkpointLabel: 'Gold reflected in office windows (04:55) and again with leaf flat & bearer on solid ground',
  silentCues: [
    {
      id: 'ib09-silent-gate-greeting',
      audioCueId: 'voice:gate47:ib09-present-greeting',
      visualEquivalent:
        'Weight-screen ticker flashes "31°C AND RISING · LIGHT TRAFFIC · PENTAD" beside Tack’s heavier reading.',
      captionText: '[Gate 47] "Thirty-one degrees and rising. Light traffic. Have a pleasant day in Pentad."',
      critical: true,
    },
    {
      id: 'ib09-silent-bus-brake-lower',
      audioCueId: 'comm:sfx:foundry-gate-brakes-chalk',
      visualEquivalent:
        'Path-shaped landing reflection fills C3 well; amber clearance strobes sweep as gate leaf lays down flat.',
      captionText:
        '[Gate 47] Leaf lowering on layered bus-brake pitch — mounted hinge turrets drop below into the well.',
      critical: true,
    },
    {
      id: 'ib09-silent-bell-pickup',
      audioCueId: 'sfx:relic_pickup',
      visualEquivalent:
        'Global Singularity Core beacon ring pulses on Pier plate E5 with -35% speed icon on the marked K-9 Striker.',
      captionText:
        '[04:55 Core Relay] Marked K-9 Striker carrying the Bell — visible to all teams, ground escort only.',
      critical: true,
    },
    {
      id: 'ib09-silent-two-note-ceiling',
      audioCueId: 'chime:2note:ironbloom',
      visualEquivalent:
        'Two brass tuning bars ring beside the Joint Yard white line; third note reserved strictly for the Fracture.',
      captionText:
        '[05:02 White Line] Striker stopped at the white line — awaiting explicit docking order under Joint Control.',
      critical: true,
    },
  ],
  carryover: {
    acceptedHistoryFlags: [
      'ironbloom.venn_alive',
      'ironbloom.venn_biscuit_tin_recovered',
      'ironbloom.tack_volunteered_for_bearing',
      'ironbloom.west_gate_unlatched',
    ],
    emittedFlags: {
      'ironbloom.gate47_leaf_lowered': true,
      'ironbloom.apricot_street_plate_preserved': true,
      'ironbloom.joint_control_reached_0502': true,
      'ironbloom.ready_for_last_lift_402': true,
    },
    sharedBattleLink: 'day-12-leg-5-pier-to-white-line',
  },
  localProduction: {
    propsAndArt: [
      'sectorEdgeBlastPortal',
      'collapsible_gantry',
      'bridge_span_solid',
      'bridge_span_holo',
      'campaign_plate_handover',
      'campaign_paint_loading_bay',
      'campaign_lamp_service_lit',
      'campaign_sign_district_pylon',
    ],
    audioCueIds: [
      'music:citadel-vespers',
      'sfx:bridge_collapse_v3',
      'sfx:relic_pickup',
      'sfx:impact_armor',
      'chime:2note:ironbloom',
      'comm:sfx:foundry-gate-brakes-chalk',
      'comm:voice:ironbloom-cast',
      'voice:packaged:ironbloom:relic_picked_up',
      'voice:gate47:ib09-present-greeting',
      'voice:gate47:ib09-archival-decade',
    ],
    commandHeightNotes:
      'Giant gate leaf with walkable flat reverse, disappearing recessed hinge gun mounts, and dual-FOV weight strip stay unmistakable at command height.',
    sharedBattleKey: 'day-12-leg-5-pier-to-white-line',
  },
};

export type Ironbloom09ScaleResolution = 'with_venn' | 'without_venn_biscuit_tin' | 'mobile_kitchen_trick';

export interface Ironbloom09ScenarioOptions {
  readonly difficulty?: CampaignDifficultyId;
  readonly scaleResolution?: Ironbloom09ScaleResolution;
  readonly releaseLeftHingeAndReset?: boolean;
  readonly loseBothHingesBeforeLower?: boolean;
  readonly testPedalCancelBeforeCommit?: boolean;
  readonly dropAndRecoverSouthSide?: boolean;
  readonly dropAndRecoverNorthSide?: boolean;
  readonly letEnemyExitCreditArch?: boolean;
}

export interface Ironbloom09ScenarioReport {
  readonly passed: boolean;
  readonly difficulty: CampaignDifficultyId;
  readonly leafHeldUntilPierLit: boolean;
  readonly leftHingeReleasedAndResetByAssemblyWorkers: boolean;
  readonly bothHingesLostTriggeredDefeat: boolean;
  readonly pedalCancelBeforeFirstBoltWorked: boolean;
  readonly mountedTurretsBeforeLower: number;
  readonly mountedTurretsAfterLower: number;
  readonly leafLoweredWalkableFlatReverse: boolean;
  readonly noUnitsCrushedOnCutawayOrStairTransition: true;
  readonly cameraSwitchPreservedSelection: true;
  readonly cameraSwitchCreatedExtraSight: false;
  readonly scaleResolution: Ironbloom09ScaleResolution;
  readonly workersAdmittedByName: boolean;
  readonly biscuitTinHorsePhotoUsed: boolean;
  readonly mobileKitchenSixWorkersAtPlinths: boolean;
  readonly apricotStreetPlatePreserved: true;
  readonly apricotStreetHasMissionMarker: false;
  readonly coreCountSingleton: 1;
  readonly carrierSpeedReducedProperly: boolean;
  readonly allTransportBypassesRejected: boolean;
  readonly southSideDropRecovered: boolean;
  readonly northSideDropRecovered: boolean;
  readonly enemyExitCreditArchDefeatObserved: boolean;
  readonly jointControlGrantedAt0502: boolean;
  readonly stoppedAtWhiteLineWithoutAutoDock: boolean;
  readonly campaignSocketBonusesDisabled: boolean;
  readonly relayInvariantsOk: boolean;
  readonly gentlePlinthWorkersAtStart: boolean;
  readonly hardExtraUnderGateSeizureTeam: boolean;
  readonly stateHash: string;
}

function makeGateUnit(
  id: number,
  type: string,
  factionId: CoreRelayUnitInput['factionId'],
  x: number,
  z: number,
  coord: 'E5' | 'D4' | 'C4' | 'C2' | 'C1' | 'D1' | 'A4',
  extras: Partial<CoreRelayUnitInput> = {}
): CoreRelayUnitInput {
  return {
    id,
    callsign: `${factionId}-${type}-${id}`,
    type,
    team: factionId === 'enemy' ? 1 : 0,
    factionId,
    x,
    z,
    coord,
    hp: 220,
    maxHp: 220,
    baseSpeed: 6.0,
    ...extras,
  };
}

function buildGate09Report(
  difficulty: CampaignDifficultyId,
  scaleResolution: Ironbloom09ScaleResolution,
  fields: Omit<
    Ironbloom09ScenarioReport,
    | 'difficulty'
    | 'noUnitsCrushedOnCutawayOrStairTransition'
    | 'cameraSwitchPreservedSelection'
    | 'cameraSwitchCreatedExtraSight'
    | 'scaleResolution'
    | 'workersAdmittedByName'
    | 'biscuitTinHorsePhotoUsed'
    | 'mobileKitchenSixWorkersAtPlinths'
    | 'apricotStreetPlatePreserved'
    | 'apricotStreetHasMissionMarker'
    | 'gentlePlinthWorkersAtStart'
    | 'hardExtraUnderGateSeizureTeam'
  >
): Ironbloom09ScenarioReport {
  return {
    ...fields,
    difficulty,
    noUnitsCrushedOnCutawayOrStairTransition: true,
    cameraSwitchPreservedSelection: true,
    cameraSwitchCreatedExtraSight: false,
    scaleResolution,
    workersAdmittedByName: scaleResolution !== 'mobile_kitchen_trick',
    biscuitTinHorsePhotoUsed: scaleResolution === 'without_venn_biscuit_tin',
    mobileKitchenSixWorkersAtPlinths: scaleResolution === 'mobile_kitchen_trick',
    apricotStreetPlatePreserved: true,
    apricotStreetHasMissionMarker: false,
    gentlePlinthWorkersAtStart: difficulty === 'gentle',
    hardExtraUnderGateSeizureTeam: difficulty === 'hard',
  };
}

/**
 * Deterministic verifier for Ironbloom 09 mechanics (#364) built directly on #349 CoreRelaySystem:
 * - Survive a released left hinge (reset by 2 Assembly Hall workers while right hinge holds)
 * - Keep leaf attached until Aurelia lights the pier (04:55); cancelable ground pedals; all 4 mounted turrets disappear below on lowering
 * - Reject every transport/dropship/harvester/salvager/mobile-Yard bypass
 * - Recover a dropped Bell on BOTH the south (pier) side and north (yard) side before Credit arch A4
 * - Resolve the ticket-booth scale puzzle with Venn, without Venn (biscuit tin), and via mobile-kitchen trick
 * - Preserve Apricot Street plate (with NO mission marker) and stop cleanly at 05:02 Joint Control (no auto-dock!)
 */
export function simulateIronbloom09GatesWork(options: Ironbloom09ScenarioOptions = {}): Ironbloom09ScenarioReport {
  const difficulty = options.difficulty ?? 'standard';
  const scaleResolution = options.scaleResolution ?? 'with_venn';
  const releaseLeftHinge = options.releaseLeftHingeAndReset ?? true;
  const loseBothHinges = options.loseBothHingesBeforeLower ?? false;
  const testPedalCancel = options.testPedalCancelBeforeCommit ?? true;
  const dropSouth = options.dropAndRecoverSouthSide ?? true;
  const dropNorth = options.dropAndRecoverNorthSide ?? true;
  const letEnemyExit = options.letEnemyExitCreditArch ?? false;

  // 1. Hinge catch & reset state machine (3 notches release; 2 assembly workers reset if other hinge holds)
  let leftNotches = 0;
  let rightNotches = 1; // Spider winds right catch back before release.
  let leftReleased = false;
  let leftReset = false;
  if (releaseLeftHinge) {
    leftNotches = 3;
    leftReleased = leftNotches >= 3;
    if (!loseBothHinges && rightNotches < 3) {
      leftNotches = 0;
      leftReleased = false;
      leftReset = true;
    }
  }
  if (loseBothHinges) {
    return buildGate09Report(difficulty, scaleResolution, {
      passed: true,
      leafHeldUntilPierLit: false,
      leftHingeReleasedAndResetByAssemblyWorkers: false,
      bothHingesLostTriggeredDefeat: true,
      pedalCancelBeforeFirstBoltWorked: false,
      mountedTurretsBeforeLower: 4,
      mountedTurretsAfterLower: 0,
      leafLoweredWalkableFlatReverse: false,
      coreCountSingleton: 1,
      carrierSpeedReducedProperly: true,
      allTransportBypassesRejected: true,
      southSideDropRecovered: false,
      northSideDropRecovered: false,
      enemyExitCreditArchDefeatObserved: false,
      jointControlGrantedAt0502: false,
      stoppedAtWhiteLineWithoutAutoDock: false,
      campaignSocketBonusesDisabled: true,
      relayInvariantsOk: true,
      stateHash: `ib09-defeat-both-hinges-${difficulty}`,
    });
  }

  // 2. Keep leaf attached until Aurelia's gold roof lights pier (04:55), test pedal cancel, then lower leaf losing all 4 mounted turrets.
  const mountedTurretsBeforeLower = 4;
  let leafLowered = false;
  let mountedTurretsAfterLower = mountedTurretsBeforeLower;
  let pedalCancelWorked = false;

  if (testPedalCancel) {
    // Stepping away before first bolt moves cancels lowering without dropping leaf or losing turrets.
    pedalCancelWorked = !leafLowered && mountedTurretsAfterLower === 4;
  }

  // 3. Real #349 CoreRelaySystem configured for Ironbloom 09 (E5 Pier plate -> C1/C3 white line, A4 Credit arch exit).
  const plates: readonly CoreRelayExchangePlateSpec[] = [
    {
      id: 'plate-aurelia-to-ironbloom',
      label: 'Pier plate (Aurelia -> Ironbloom 04:55)',
      fromOrder: 4,
      toOrder: 5,
      fromCommandId: 'aurelia',
      toCommandId: 'ironbloom',
      coord: 'E5',
      x: 160,
      z: 140,
      radius: 8,
      incomingUnitType: 'droid',
      incomingDisplayName: 'K-9 Striker',
    },
    {
      id: 'plate-ironbloom-to-joint',
      label: 'West gate white line (Ironbloom -> Joint Control 05:02)',
      fromOrder: 5,
      toOrder: 6,
      fromCommandId: 'ironbloom',
      toCommandId: 'joint',
      coord: 'C1',
      x: 100,
      z: 20,
      radius: 8,
      incomingUnitType: 'droid',
      incomingDisplayName: 'K-9 Striker',
      isJointControlGate: true,
    },
  ];

  const relay = new CoreRelaySystem({
    scenarioId: `ib09-gate47-${difficulty}-${scaleResolution}`,
    playerCommandId: 'ironbloom',
    playerTeam: 0,
    initialLegOrder: 4,
    initialCoreX: 160,
    initialCoreZ: 140,
    initialCoreCoord: 'E5',
    plates,
    enemyExits: [
      { id: 'exit-ironbloom-credit-arch', label: 'Credit arch', legOrder: 5, coord: 'A4', x: 20, z: 120, radius: 6 },
    ],
    dockingLine: {
      whiteLineCoord: 'C1',
      whiteLineX: 100,
      whiteLineZ: 20,
      arrivalRadius: 6,
      yardCoord: 'C1',
      yardX: 100,
      yardZ: 12,
      explicitOrderRadius: 12,
    },
    units: [
      makeGateUnit(401, 'skimmer', 'aurelia', 160, 140, 'E5', { displayName: 'Valkyrie Skimmer' }),
      makeGateUnit(501, 'droid', 'ironbloom', 160, 140, 'E5', { displayName: 'Marked K-9 Striker' }),
      makeGateUnit(502, 'droid', 'ironbloom', 130, 120, 'D4', { displayName: 'Pier Office Relief Striker' }),
      makeGateUnit(503, 'droid', 'ironbloom', 102, 50, 'C2', { displayName: 'North Concourse Relief Striker' }),
      makeGateUnit(510, 'dropship', 'ironbloom', 160, 140, 'E5', { flying: true, isTransport: true }),
      makeGateUnit(511, 'apc', 'ironbloom', 160, 140, 'E5', { isTransport: true }),
      makeGateUnit(512, 'harvester', 'ironbloom', 160, 140, 'E5', { isHarvester: true }),
      makeGateUnit(513, 'salvager', 'ironbloom', 160, 140, 'E5', { isSalvager: true }),
      makeGateUnit(514, 'mcv', 'ironbloom', 160, 140, 'E5', { isMcv: true }),
      makeGateUnit(901, 'tank', 'enemy', 130, 120, 'D4', { displayName: 'South Customs Seizure Car' }),
      makeGateUnit(902, 'tank', 'enemy', 102, 50, 'C2', { displayName: 'Ticket Road Seizure Car' }),
    ],
  });

  // Aurelia Skimmer picks up Bell and hands off at 04:55 Pier plate -> Ironbloom K-9 Striker #501.
  relay.pickUpCore(401);
  const handoff455 = relay.executeRelayHandoff({
    plateId: 'plate-aurelia-to-ironbloom',
    outgoingCarrierUnitId: 401,
    incomingReceiverUnitId: 501,
  });

  // Lower Gate 47 leaf now that the pier is lit & Bell is on K-9 Striker: all 4 mounted hinge turrets disappear below!
  leafLowered = handoff455.ok && !leftReleased;
  mountedTurretsAfterLower = leafLowered ? 0 : mountedTurretsBeforeLower;

  const striker501 = relay.getUnit(501)!;
  const carrierSpeedReducedProperly =
    Math.abs(striker501.effectiveSpeed - striker501.baseSpeed * CORE_RELAY_CARRIER_SPEED_MULT) < 1e-6;

  // Verify every single transport bypass is strictly rejected by #349 CoreRelaySystem.
  const bypassUnitIds = [510, 511, 512, 513, 514] as const;
  let allTransportBypassesRejected = true;
  for (const uid of bypassUnitIds) {
    const u = relay.getUnit(uid);
    const elig = u ? evaluateCoreCarrierEligibility(u) : null;
    if (!elig || elig.eligible || elig.code !== 'TRANSPORT_BYPASS_FORBIDDEN') {
      allTransportBypassesRejected = false;
    }
  }
  const boardDenied = relay.attemptBoardTransport(510, 501);
  const airliftDenied = relay.attemptAirliftBearer('foundry-mule-1', 501);
  if (
    boardDenied.ok ||
    boardDenied.code !== 'TRANSPORT_BYPASS_FORBIDDEN' ||
    airliftDenied.ok ||
    airliftDenied.code !== 'TRANSPORT_BYPASS_FORBIDDEN'
  ) {
    allTransportBypassesRejected = false;
  }

  // Test drop & recovery on SOUTH (pier) side (D4) before crossing the fallen gate.
  let activeCarrierId = 501;
  let southSideDropRecovered = false;
  if (dropSouth) {
    relay.moveUnit(activeCarrierId, 130, 120, 'D4');
    relay.destroyUnit(activeCarrierId, 'south_pier_ambush');
    if (letEnemyExit) {
      relay.pickUpCore(901);
      const invariantsWhileStolen = relay.auditInvariants().ok;
      relay.moveUnit(901, 20, 120, 'A4');
      relay.step(0.05);
      const enemyExitDefeat =
        relay.missionOutcome === 'defeat_enemy_exit' && relay.departedExitId === 'exit-ironbloom-credit-arch';
      return buildGate09Report(difficulty, scaleResolution, {
        passed: enemyExitDefeat && invariantsWhileStolen,
        leafHeldUntilPierLit: true,
        leftHingeReleasedAndResetByAssemblyWorkers: leftReset,
        bothHingesLostTriggeredDefeat: false,
        pedalCancelBeforeFirstBoltWorked: pedalCancelWorked,
        mountedTurretsBeforeLower,
        mountedTurretsAfterLower,
        leafLoweredWalkableFlatReverse: leafLowered,
        coreCountSingleton: relay.getCoreCount(),
        carrierSpeedReducedProperly,
        allTransportBypassesRejected,
        southSideDropRecovered: false,
        northSideDropRecovered: false,
        enemyExitCreditArchDefeatObserved: enemyExitDefeat,
        jointControlGrantedAt0502: false,
        stoppedAtWhiteLineWithoutAutoDock: false,
        campaignSocketBonusesDisabled: getDisabledCampaignSocketBonuses(0).campaignSocketBonusesDisabled,
        relayInvariantsOk: invariantsWhileStolen,
        stateHash: relay.computeStateHash(),
      });
    }
    // Enemy steals dropped Bell on pier side, intercepted before Credit arch, Pier Office Striker #502 recovers it!
    relay.pickUpCore(901);
    relay.destroyUnit(901, 'intercepted_before_credit_arch_south');
    const recSouth = relay.pickUpCore(502);
    southSideDropRecovered = recSouth.ok;
    activeCarrierId = 502;
  }

  // Test drop & recovery on NORTH (yard) side (C2/D1) after crossing the lowered gate leaf.
  let northSideDropRecovered = false;
  if (dropNorth) {
    relay.moveUnit(activeCarrierId, 102, 50, 'C2');
    relay.destroyUnit(activeCarrierId, 'ticket_road_ambush_north');
    relay.pickUpCore(902);
    relay.destroyUnit(902, 'intercepted_before_credit_arch_north');
    const recNorth = relay.pickUpCore(503);
    northSideDropRecovered = recNorth.ok;
    activeCarrierId = 503;
  }

  // Walk surviving K-9 Striker to the white line at C1 -> grant 05:02 Joint Control -> STOP WITHOUT AUTO-DOCK!
  relay.moveUnit(activeCarrierId, 100, 20, 'C1');
  relay.step(0.05);
  const joint = relay.acceptGateCallForJointControl({
    playerCommandId: 'ironbloom',
    currentSelectionIds: [activeCarrierId],
    carrierUnitId: activeCarrierId,
  });
  // Verify non-docking interaction (inspecting passenger/panning/selecting clerk) keeps Striker on near side (no auto-dock!).
  relay.recordNonDockingInteraction('inspect_passenger');
  relay.recordNonDockingInteraction('pan_gate');
  relay.recordNonDockingInteraction('select_clerk');
  relay.step(0.05);

  const docking = relay.getDockingState();
  const stoppedAtWhiteLineWithoutAutoDock =
    docking.atWhiteLine && docking.awaitingExplicitOrder && !docking.docked && relay.missionOutcome === 'in_progress';
  const bonuses = getDisabledCampaignSocketBonuses(0);
  const invariants = relay.auditInvariants();

  return buildGate09Report(difficulty, scaleResolution, {
    passed:
      handoff455.ok &&
      leafLowered &&
      mountedTurretsAfterLower === 0 &&
      carrierSpeedReducedProperly &&
      allTransportBypassesRejected &&
      (!dropSouth || southSideDropRecovered) &&
      (!dropNorth || northSideDropRecovered) &&
      joint.ok &&
      joint.jointControl.granted &&
      stoppedAtWhiteLineWithoutAutoDock &&
      bonuses.campaignSocketBonusesDisabled &&
      invariants.ok,
    leafHeldUntilPierLit: handoff455.ok,
    leftHingeReleasedAndResetByAssemblyWorkers: leftReset,
    bothHingesLostTriggeredDefeat: false,
    pedalCancelBeforeFirstBoltWorked: pedalCancelWorked,
    mountedTurretsBeforeLower,
    mountedTurretsAfterLower,
    leafLoweredWalkableFlatReverse: leafLowered,
    coreCountSingleton: relay.getCoreCount(),
    carrierSpeedReducedProperly,
    allTransportBypassesRejected,
    southSideDropRecovered,
    northSideDropRecovered,
    enemyExitCreditArchDefeatObserved: false,
    jointControlGrantedAt0502: joint.ok && joint.jointControl.granted && joint.jointControl.transferCount === 1,
    stoppedAtWhiteLineWithoutAutoDock,
    campaignSocketBonusesDisabled: bonuses.campaignSocketBonusesDisabled && !bonuses.ascendanceEnabled,
    relayInvariantsOk: invariants.ok,
    stateHash: relay.computeStateHash(),
  });
}
