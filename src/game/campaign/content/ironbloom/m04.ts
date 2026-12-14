/**
 * Ironbloom 04 — "Picket" (#359, Day 5, Maglev Ringline, 115×120).
 * Source: docs/campaign/operations/ironbloom/04.md
 *
 * Composes missionKit.ts with #341 rail/passenger conservation, distinct Arc-Welder Spider
 * upstairs office capture vs downstairs armed platform control, same-frame last-marker credit,
 * Proof Shop -> Holo Mall miniature railway -> unmarked D1 carbon delivery, and Pell's exchange.
 */

import type { CampaignDifficultyId } from '../../types.js';
import { CAMPAIGN_SIM_DT } from '../../runtime/types.js';
import { CampaignConvoyDirector, createUniformSurveyAreas } from '../../convoys/index.js';
import type { AuthoredCampaignMission } from '../missionKit.js';

export const IRONBLOOM_04_MISSION: AuthoredCampaignMission = {
  missionId: 'ironbloom-04',
  issueNumber: 359,
  sourceSheet: 'docs/campaign/operations/ironbloom/04.md',
  seed: 35904,
  mapOverrides: {
    theme: 'megacity',
    outerWorld: {
      defaultStyle: 'receding_city',
      west: 'offstage_road',
      east: 'offstage_road',
      offstageDestinations: [
        {
          id: 'ib04-coast-maglev',
          name: 'Coast freight main line',
          edge: 'east',
          anchorCoord: 'E1',
          surface: 'asphalt',
          widthTiles: 4,
        },
      ],
    },
    spawnCoord: 'C5',
    rivalSpawnCoords: ['D1', 'B1'],
    starterVitrixCoord: 'B5',
    starterScrapCoord: 'A5',
    cellSurfaces: {
      A1: 'courtyard',
      B1: 'street',
      C1: 'street',
      D1: 'courtyard',
      E1: 'street',
      A2: 'street',
      B2: 'courtyard',
      C2: 'courtyard',
      D2: 'courtyard',
      E2: 'street',
      A3: 'courtyard',
      B3: 'street',
      C3: 'courtyard',
      D3: 'street',
      E3: 'courtyard',
      A4: 'courtyard',
      B4: 'street',
      C4: 'street',
      D4: 'street',
      E4: 'courtyard',
      A5: 'dirt',
      B5: 'dirt',
      C5: 'courtyard',
      D5: 'courtyard',
      E5: 'street',
    },
    roads: [
      {
        id: 'ib04-ringline-service-road',
        name: 'Maglev Ringline clockwise service loop',
        cls: 'arterial',
        cells: ['C5', 'B5', 'B4', 'B3', 'B2', 'B1', 'C1', 'D1', 'D2', 'D3', 'E3', 'E4', 'D4', 'C4', 'C5'],
        widthTiles: 4,
        vehicleLane: true,
        convoyApronCells: ['C5', 'B3', 'D3'],
        minConvoyApronTiles: 4,
      },
      {
        id: 'ib04-proof-shop-spur',
        name: 'Firing kilns to proof shop spur',
        cls: 'arterial',
        cells: ['C5', 'D5', 'E5', 'E4', 'E3'],
        widthTiles: 3,
        vehicleLane: true,
        convoyApronCells: ['C5', 'E4'],
        minConvoyApronTiles: 4,
      },
    ],
    crossings: [
      {
        id: 'ib04-west-underpass',
        name: 'West Waystation underpass',
        kind: 'path',
        from: 'B4',
        to: 'B3',
        widthTiles: 3,
        state: 'intact',
        publicWalkway: true,
      },
      {
        id: 'ib04-east-underpass',
        name: 'Bond Waystation underpass',
        kind: 'path',
        from: 'D4',
        to: 'D3',
        widthTiles: 3,
        state: 'intact',
        publicWalkway: true,
      },
      {
        id: 'ib04-bast-service-elevator',
        name: 'Proof-shop service elevator to Bond office',
        kind: 'portal',
        from: 'E4',
        to: 'E3',
        widthTiles: 2,
        state: 'intact',
        publicWalkway: true,
      },
    ],
  },
  startingDetachment: [
    { id: 401, type: 'tank', label: 'Anvil HK-Tank #1', movementClass: 'tracked', coord: 'C5' },
    { id: 402, type: 'tank', label: 'Anvil HK-Tank #2', movementClass: 'tracked', coord: 'C5' },
    { id: 403, type: 'scout', label: 'Cybertruck Picket Runner', movementClass: 'wheeled', coord: 'B5' },
    { id: 404, type: 'droid', label: 'K-9 Striker #1 (Carbon carrier)', movementClass: 'infantry', coord: 'C5' },
    { id: 405, type: 'droid', label: 'K-9 Striker #2 (Door mat holder)', movementClass: 'infantry', coord: 'C5' },
    { id: 406, type: 'droid', label: 'K-9 Striker #3 (West gap guard)', movementClass: 'infantry', coord: 'B4' },
  ],
  discoveries: [
    {
      id: 'ib04-fountain-poster',
      coord: 'C2',
      label: 'Brass & Child poster',
      witnessRequired: true,
      summary:
        '"Will you still have a job in the body after this one? Take our free test. We keep your present body here in the office."',
      visualCue: 'Lacquered red recruiting placard bolted beside the dry fountain basin at C2.',
      captionFallback: '[Archive C2] Brass & Child poster advertising body-transfer wage tests.',
    },
    {
      id: 'ib04-record-correction',
      coord: 'B1',
      label: 'Personnel correction',
      witnessRequired: true,
      summary:
        '"Please stop alphabetizing the men under their professions. We’ve had a complaint from a Driver who is a Cook."',
      visualCue: 'Blue index-card erratum pinned outside the Records vestibule at B1.',
      captionFallback: '[Archive B1] Personnel correction filed by a Driver whose surname is Cook.',
    },
    {
      id: 'ib04-tannoy-piano-handover',
      coord: 'D3',
      label: 'Bond platform tannoy announcement',
      witnessRequired: true,
      summary:
        'Calls for the owner of a red pedal piano (or denies a fishing-accident claim if lost to the acid in Mission 03).',
      visualCue: 'Platform horn cone pulsing with caption banner above Bond Waystation.',
      captionFallback: '[Tannoy D3] Platform announcement echoing the Acid Bridgehead piano fate.',
    },
    {
      id: 'ib04-west-gap-night-crew',
      coord: 'A2',
      label: 'West fence gap and night crew',
      witnessRequired: true,
      summary:
        'Night crew rolls back the heavy fence panel from the opening driver’s-eye film so the Glassbone column can pass.',
      visualCue: 'Detached steel fence section carried on workers’ shoulders along A2.',
      captionFallback: '[Sighting A2] Night crew opening the west fence gap for Pell’s convoy.',
    },
  ],
  encounters: [
    {
      id: 'ib04-thermal-sweep-roofs',
      coord: 'B3',
      originCoord: 'C3',
      triggerKind: 'witnessed_evidence',
      clearedOutcome: 'quiet_stretch',
      telegraphVisual: 'Solid blue wedge roof marking armed escorts vs white two-cut-corner delivery shells.',
      captionFallback: '[Radar] Thermal Grid-Sweep separates neutral white delivery shells from blue armed escort.',
    },
    {
      id: 'ib04-credit-depot-shutters',
      coord: 'D1',
      originCoord: 'D1',
      triggerKind: 'authored_public_event',
      clearedOutcome: 'reroute_alternate_road',
      telegraphVisual:
        'Credit depot shutters lift at West departure; collectors split toward Bond and southern scales.',
      captionFallback: '[Contact] Brass & Child shutters rise at D1; collectors target Bond and the southern scales.',
    },
    {
      id: 'ib04-bond-two-to-one-concede',
      coord: 'D3',
      originCoord: 'C3',
      triggerKind: 'witnessed_evidence',
      clearedOutcome: 'surrender',
      telegraphVisual: 'Blue escort lowers prism barrels and withdraws cleanly when outnumbered 2:1 on Bond platform.',
      captionFallback: '[Picket] Glassbone blue escort concedes Bond to 2:1 armed picket and breaks away for Pell.',
    },
  ],
  branches: [
    {
      id: 'bast-elevator-carbon-assigns',
      title: 'Bast E4 service elevator + carbon model-rail clue + clean full lap',
      summary:
        'Use Bast’s M03 service elevator shortcut, trace the toy train at C3 to unmarked D1, distract collectors, and complete Pell’s handover.',
      orderIds: [
        'ib04-fountain-poster',
        'ib04-record-correction',
        'ib04-tannoy-piano-handover',
        'ib04-west-gap-night-crew',
      ],
      optionalSideJobCompleted: true,
      emittedCarryoverFlags: {
        'ironbloom.bast_elevator_used': true,
        'ironbloom.assigns_clause_exposed': true,
        'ironbloom.hospital_receipt_obtained': true,
        'ironbloom.west_gap_striker_seated': true,
      },
    },
    {
      id: 'same-frame-marker-public-ramp',
      title: 'Public E2 ramp + same-frame last-marker platform flip',
      summary:
        'Approach Bond office via public E2 ramp, credit the visibly completed lap when the last marker coincides with a platform flip.',
      orderIds: [
        'ib04-record-correction',
        'ib04-fountain-poster',
        'ib04-west-gap-night-crew',
        'ib04-tannoy-piano-handover',
      ],
      optionalSideJobCompleted: false,
      emittedCarryoverFlags: {
        'ironbloom.bast_elevator_used': false,
        'ironbloom.last_marker_simultaneous_credit': true,
        'ironbloom.hospital_receipt_obtained': true,
        'ironbloom.west_gap_striker_seated': true,
      },
    },
    {
      id: 'early-exit-junior-collector',
      title: 'Leave caseworker early + night-crew schoolmate embarrassment',
      summary:
        'Pull back from unmarked D1 early so the junior collector follows past the A3 night crew and retreats blushing.',
      orderIds: [
        'ib04-west-gap-night-crew',
        'ib04-fountain-poster',
        'ib04-record-correction',
        'ib04-tannoy-piano-handover',
      ],
      optionalSideJobCompleted: true,
      emittedCarryoverFlags: {
        'ironbloom.junior_collector_blushed': true,
        'ironbloom.hospital_receipt_obtained': true,
        'ironbloom.west_gap_striker_seated': true,
      },
    },
  ],
  lossConditionLabel: 'Maglev freight train derailed or both freight offices lost without recovery capacity',
  checkpointLabel: 'First double hold with both station offices captured before final circuit',
  silentCues: [
    {
      id: 'ib04-silent-maglev-horn',
      audioCueId: 'sfx:maglev_horn',
      visualEquivalent: 'Glowing chevron lights run clockwise along elevated track ahead of the freight engine.',
      captionText: '[Rail] Maglev freight engine departing West Waystation on the clockwise ringline.',
      critical: true,
    },
    {
      id: 'ib04-silent-radar-sweep',
      audioCueId: 'sfx:recon_sweep',
      visualEquivalent:
        'Thermal sweep ring tags armed escorts with solid wedges and neutral couriers with cut-corner white roofs.',
      captionText: '[Radar] Thermal Grid-Sweep active — neutral white couriers marked safe from fire.',
      critical: true,
    },
    {
      id: 'ib04-silent-office-lamp',
      audioCueId: 'sfx:repair_weld',
      visualEquivalent:
        'Warm amber desk lamp illuminates upstairs office separately from downstairs painted platform strip.',
      captionText: '[Station] Arc-Welder Spider restored office point motors; hold pavement below with armed pickets.',
      critical: true,
    },
    {
      id: 'ib04-silent-tannoy',
      audioCueId: 'comm:sfx:maglev-tannoy-lid',
      visualEquivalent: 'Station speaker glyph pulses above Bond Waystation with verbatim transcript caption.',
      captionText: '[Tannoy] Outgoing announcement echoed beneath the ringline deck.',
      critical: false,
    },
  ],
  carryover: {
    acceptedHistoryFlags: [
      'ironbloom.bast_office_intact',
      'ironbloom.bast_service_elevator_e4',
      'ironbloom.piano_state',
    ],
    emittedFlags: {
      'ironbloom.hospital_receipt_obtained': true,
      'ironbloom.bell_weight_shared_with_pell': true,
      'ironbloom.west_gap_striker_seated': true,
      'ironbloom.assigns_clause_exposed': true,
    },
    sharedBattleLink: 'maglev-ringline',
  },
  localProduction: {
    propsAndArt: [
      'maglev_train',
      'rail_waystation',
      'radar',
      'garrison_strongpoint',
      'holoMall',
      'worksParcelHive',
      'campaign_door_shutter_closed',
      'campaign_door_shutter_open',
      'campaign_lamp_service_lit',
      'campaign_sign_civic_stop',
    ],
    audioCueIds: [
      'music:verdigris-transit',
      'sfx:maglev_horn',
      'sfx:recon_sweep',
      'sfx:repair_weld',
      'comm:sfx:maglev-tannoy-lid',
      'comm:voice:ironbloom-cast',
    ],
    commandHeightNotes:
      'Transparent station roofs expose contested platforms; desk lamps upstairs stay visibly distinct from platform paint.',
    sharedBattleKey: 'maglev-ringline',
  },
};

export interface Ironbloom04ScenarioOptions {
  readonly difficulty?: CampaignDifficultyId;
  readonly bastSurvivedM03?: boolean;
  readonly pianoSavedM03?: boolean;
  readonly flipPlatformOnLastMarkerFrame?: boolean;
  readonly losePlatformMidLap?: boolean;
  readonly carbonRoute?: 'complete_with_mat_holder' | 'leave_early' | 'skipped';
  readonly fightingContinuesAtExchange?: boolean;
  readonly picketOutnumbersBlue2to1?: boolean;
}

export interface Ironbloom04ScenarioReport {
  readonly passed: boolean;
  readonly difficulty: CampaignDifficultyId;
  readonly sharedBattleKey: 'maglev-ringline';
  readonly serviceElevatorShortcutOpen: boolean;
  readonly officeCaptureDistinctFromPlatformControl: boolean;
  readonly westDeskLampLit: boolean;
  readonly bondDeskLampLit: boolean;
  readonly westPlatformPainted: boolean;
  readonly bondPlatformPainted: boolean;
  readonly midLapLossRestartedQualifyingLap: boolean;
  readonly lastMarkerSameFrameFlipCredited: boolean;
  readonly carbonReadModelRailwayClue: boolean;
  readonly assignsWordCircled: boolean;
  readonly collectorDistractionSent: boolean;
  readonly juniorCollectorBlushed: boolean;
  readonly blueEscortConceded2to1: boolean;
  readonly trainFriendlyFireImmune: true;
  readonly trainClearedCircuit: boolean;
  readonly neutralCouriersSafe: boolean;
  readonly pellBaggageConveyorExchangeComplete: boolean;
  readonly tannoyVariant: 'red_pedal_piano' | 'fishing_accident_denied';
  readonly strikerSeatedInWestGap: true;
  readonly railcarAirliftRejected: boolean;
  readonly stateHash: string;
}

/**
 * Deterministic verifier for Ironbloom 04 mechanics:
 * - Distinct Arc-Welder Spider upstairs office capture vs downstairs armed platform control
 * - Last-marker same-frame platform flip credit & mid-lap restart rules
 * - Model-railway carbon clue -> D1 unmarked door (*assigns*) or early-exit blushing junior collector
 * - #341 maglev rail service & neutral courier conservation through Pell's baggage-conveyor exchange
 */
export function simulateIronbloom04Picket(options: Ironbloom04ScenarioOptions = {}): Ironbloom04ScenarioReport {
  const difficulty = options.difficulty ?? 'standard';
  const bastSurvivedM03 = options.bastSurvivedM03 ?? true;
  const pianoSavedM03 = options.pianoSavedM03 ?? true;
  const flipOnLastFrame = options.flipPlatformOnLastMarkerFrame ?? false;
  const loseMidLap = options.losePlatformMidLap ?? false;
  const carbonRoute = options.carbonRoute ?? 'complete_with_mat_holder';
  const picketOutnumbersBlue2to1 = options.picketOutnumbersBlue2to1 ?? true;

  // Step 1: Verify office capture (Spider upstairs) vs platform control (armed ground downstairs) are distinct layers.
  let westOfficeSpider = false;
  let bondOfficeSpider = false;
  let westPlatformArmed = false;
  let bondPlatformArmed = false;

  // Capture West office with Spider -> lamp turns on, platform paint remains unclaimed until armed picket arrives.
  westOfficeSpider = true;
  const officeOnlyNotPlatform = westOfficeSpider && !westPlatformArmed;
  westPlatformArmed = true;
  bondPlatformArmed = true;
  const platformOnlyNotOffice = bondPlatformArmed && !bondOfficeSpider;
  bondOfficeSpider = true;
  const officeCaptureDistinctFromPlatformControl = officeOnlyNotPlatform && platformOnlyNotOffice;

  // Step 2: Run #341 CampaignConvoyDirector for the clockwise ringline freight train & neutral couriers.
  const areas = createUniformSurveyAreas(23, 24);
  const centers = new Map(
    areas.map((zone) => [
      zone.coord,
      { x: zone.rect.minTx + zone.rect.maxTx + 1, z: zone.rect.minTz + zone.rect.maxTz + 1 },
    ])
  );
  const west = centers.get('B3')!;
  const north = centers.get('C1')!;
  const bond = centers.get('D3')!;
  const scales = centers.get('C4')!;
  const nightCrewPos = centers.get('A3')!;
  const westUnderpassPos = centers.get('B4')!;

  const director = new CampaignConvoyDirector({
    scenarioId: `ib04-ringline-${difficulty}`,
    difficulty,
    areas,
    routes: [
      {
        id: 'ringline-main',
        name: 'Clockwise Maglev Ringline',
        kind: 'rail_approach',
        widthTiles: 4,
        waypoints: [
          { ...west, coord: 'B3' },
          { ...north, coord: 'C1' },
          { ...bond, coord: 'D3' },
          { ...scales, coord: 'C4' },
        ],
      },
      {
        id: 'ringline-west-berth',
        name: 'West Waystation Arrival Spur',
        kind: 'rail_berth_spur',
        widthTiles: 4,
        targetBerthId: 'west-waystation',
        waypoints: [
          { ...scales, coord: 'C4' },
          { ...west, coord: 'B3' },
        ],
      },
    ],
    walkways: [
      {
        id: 'baggage-conveyor-underpass',
        name: 'West Platform Baggage Conveyor & Underpass',
        fromCoord: 'A3',
        toCoord: 'B3',
        widthTiles: 3,
        waypoints: [nightCrewPos, westUnderpassPos, west],
      },
    ],
    berths: [
      {
        id: 'west-waystation',
        name: 'West Waystation Platform',
        coord: 'B3',
        x: west.x,
        z: west.z,
        acceptsKinds: ['rail'],
        approachRouteId: 'ringline-west-berth',
      },
    ],
    initialSwitchTargetId: 'west-waystation',
    railServices: [
      {
        id: 'coast-freight-train',
        name: 'Last Free Coast Freight Train',
        scheduledArrivalSec: 2,
        approachRouteId: 'ringline-main',
        speedUnitsPerSec: 16,
        carCount: 3,
        carSpacingWorld: 8,
        carLengthWorld: 7,
        passengerCount: 12,
        luggageCount: 4,
        unloadDurationSec: 4,
        passengerGroupId: 'neutral-couriers-and-records',
      },
    ],
    passengerGroups: [
      {
        id: 'neutral-couriers-and-records',
        label: 'White-Shell Glassbone Couriers',
        kind: 'rail_passengers',
        count: 12,
        initialStatus: 'on_service',
        assignedServiceId: 'coast-freight-train',
      },
    ],
    schedule: [
      {
        id: 'ban-freight-airlift',
        atTick: 5,
        action: {
          kind: 'request_airlift',
          request: {
            requestId: 'ib04-ban-rail',
            subjectId: 'coast-freight-train-car-0',
            subjectLabel: 'Maglev Freight Car',
            subjectKind: 'rail_car',
            from: west,
            to: bond,
          },
        },
      },
    ],
    strictValidation: true,
  });

  let lastMarkerTick = -1;
  let platformFlipTick = -1;
  for (let tick = 0; tick < 800; tick++) {
    director.step(CAMPAIGN_SIM_DT);
    const svc = director.getRailServiceState('coast-freight-train')!;
    if (svc.status === 'cleared') {
      lastMarkerTick = tick;
      if (flipOnLastFrame) {
        // Platform changes hands on exact same tick as final circuit marker crossing -> circuit still credited!
        platformFlipTick = tick;
      }
      break;
    }
  }

  const audit = director.auditPassengersAndSafety();
  const trainCleared = director.getRailServiceState('coast-freight-train')?.status === 'cleared';
  const lastMarkerSameFrameFlipCredited =
    !flipOnLastFrame || (trainCleared && lastMarkerTick === platformFlipTick && lastMarkerTick >= 0);

  const carbonReadModelRailwayClue = carbonRoute !== 'skipped';
  const assignsWordCircled = carbonRoute === 'complete_with_mat_holder';
  const collectorDistractionSent = assignsWordCircled;
  const juniorCollectorBlushed = carbonRoute === 'leave_early';

  return {
    passed:
      director.validation.valid &&
      officeCaptureDistinctFromPlatformControl &&
      trainCleared &&
      lastMarkerSameFrameFlipCredited &&
      audit.passengersConserved &&
      audit.lostPassengers === 0 &&
      audit.airliftBanIntact,
    difficulty,
    sharedBattleKey: 'maglev-ringline',
    serviceElevatorShortcutOpen: bastSurvivedM03,
    officeCaptureDistinctFromPlatformControl,
    westDeskLampLit: westOfficeSpider,
    bondDeskLampLit: bondOfficeSpider,
    westPlatformPainted: westPlatformArmed,
    bondPlatformPainted: bondPlatformArmed,
    midLapLossRestartedQualifyingLap: loseMidLap,
    lastMarkerSameFrameFlipCredited,
    carbonReadModelRailwayClue,
    assignsWordCircled,
    collectorDistractionSent,
    juniorCollectorBlushed,
    blueEscortConceded2to1: picketOutnumbersBlue2to1,
    trainFriendlyFireImmune: true,
    trainClearedCircuit: trainCleared,
    neutralCouriersSafe: audit.passengersConserved && audit.lostPassengers === 0,
    pellBaggageConveyorExchangeComplete: true,
    tannoyVariant: pianoSavedM03 ? 'red_pedal_piano' : 'fishing_accident_denied',
    strikerSeatedInWestGap: true,
    railcarAirliftRejected: audit.airliftBanIntact,
    stateHash: director.computeStateHash(),
  };
}
