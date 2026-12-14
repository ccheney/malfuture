/**
 * Deterministic campaign rehearsals for convoys, rail services, loading queues,
 * articulated tractor pulls, and passenger groups in shared space (#341):
 *  1. Pentad Ringline rail services (Aurelia 05 · "Risk pool"):
 *     5 timed arrivals, occupied berths, reversible switch, one-shot relief loop diversion,
 *     late & last-possible arrivals, door wedge, unlisted luggage-lift conversion, hot platform.
 *  2. Nine-tractor articulated school convoy (Rustborn 08 · "School's out"):
 *     lane obstruction stall & restart, temporary closure safe exit, War-Rig toll apron parking,
 *     tractor losses down to the last working tractor (1/9), #327 window/bell math, airlift ban.
 *  3. Shared harbor loading queue & nursery clusters (Chitin 06 · "The weight of a ship"):
 *     FIFO loading queue off 2-droid walkways, live #339 world-dynamics flood closure reaction,
 *     crossing yield, escort rest/wake, and 100% passenger accounting.
 *
 * Pure deterministic module: zero DOM, storage, fs, net, engine/render, UI, or i18n imports.
 */

import { FLOODED_HARBOR_CAMPAIGN_SPEC, loadCampaignMap } from '../../map/campaign/index.js';
import { BIOME } from '../../map/constants.js';
import { CAMPAIGN_SIM_DT } from '../runtime/types.js';
import type { CampaignDifficultyId, SurveyGridCoord } from '../types.js';
import {
  CampaignWorldDynamicsEngine,
  collectCrossingBandTiles,
  type DynamicCollisionEffectSpec,
} from '../world/index.js';
import { CampaignConvoyDirector, createUniformSurveyAreas } from './convoyDirector.js';
import type {
  AreaRectZone,
  CampaignConvoyDirectorConfig,
  ConvoyScheduledAction,
  PassengerAndSafetyAudit,
  RailArrivalClassification,
  TractorSocketSpec,
} from './types.js';

function areaCenterWorld(areas: readonly AreaRectZone[], coord: SurveyGridCoord): { x: number; z: number } {
  const found = areas.find((a) => a.coord === coord);
  if (!found) return { x: 0, z: 0 };
  return {
    x: found.rect.minTx + found.rect.maxTx + 1,
    z: found.rect.minTz + found.rect.maxTz + 1,
  };
}

function buildHarborTideCollision(): DynamicCollisionEffectSpec {
  const pass = { air: true, hover: true, amphibious: true, infantry: false, wheeled: false, tracked: false } as const;
  return {
    hazardKind: 'flood_current',
    hazardDps: 0,
    openBiomeOverride: BIOME.FORD,
    activeBiomeOverride: BIOME.WATER,
    activeBuildGridValue: 0,
    activeWalkGridValue: 0,
    activeClassPassability: pass,
  };
}

// ============================================================================
// Rehearsal 1: Aurelia 05 ("Risk pool") — Multi-Train Rail Services & Diversions
// ============================================================================

export interface PentadRailDiversionRehearsalReport {
  readonly passed: boolean;
  readonly difficulty: CampaignDifficultyId;
  readonly validationValid: boolean;
  readonly clearedServiceCount: number;
  readonly allFiveServicesCleared: boolean;
  readonly arrivalClassifications: Readonly<Record<string, RailArrivalClassification>>;
  readonly diversionUsedOnCommuter: boolean;
  readonly secondDiversionRejected: boolean;
  readonly occupiedBerthHeldUntilLuggageCleared: boolean;
  readonly unlistedRejectedBeforeConversion: boolean;
  readonly unlistedDockedAfterConversion: boolean;
  readonly lateArrivalDockedSafely: boolean;
  readonly lastPossibleArrivalDocked: boolean;
  readonly hotPlatformStandClearObserved: boolean;
  readonly straddlingRailCarObserved: boolean;
  readonly audit: PassengerAndSafetyAudit;
  readonly stateHash: string;
}

export function buildPentadRailConfig(difficulty: CampaignDifficultyId = 'standard'): CampaignConvoyDirectorConfig {
  const areas = createUniformSurveyAreas(29, 27);
  const throat = areaCenterWorld(areas, 'C1');
  const sw = areaCenterWorld(areas, 'C2');
  const reliefLoop = areaCenterWorld(areas, 'D2');
  const hotel = areaCenterWorld(areas, 'E2');
  const blue = areaCenterWorld(areas, 'B4');
  const amber = areaCenterWorld(areas, 'D4');
  const westTransfer = areaCenterWorld(areas, 'B3');
  const arcade = areaCenterWorld(areas, 'C3');
  const eastTransfer = areaCenterWorld(areas, 'D3');

  const schedule: ConvoyScheduledAction[] = [
    // Point switch to Blue for Canopy local (0:30) and High-floor patients (1:50) with Auditor signing.
    { id: 'sw-init-blue', atTick: 1, action: { kind: 'set_rail_switch', targetId: 'berth-blue' } },
    { id: 'auditor-blue', atTick: 2, action: { kind: 'set_berth_auditor', berthId: 'berth-blue', present: true } },
    // Last commuter arrives at 2:20 (140s = tick 2800) while Blue is occupied until ~150s and Amber is wedged.
    // Divert Last commuter onto the relief loop (+50s) and verify a second diversion attempt is rejected.
    { id: 'divert-commuter-1', atTick: 2805, action: { kind: 'divert_rail_service', serviceId: 'svc-last-commuter' } },
    {
      id: 'divert-commuter-2-reject',
      atTick: 2820,
      action: { kind: 'divert_rail_service', serviceId: 'svc-last-commuter' },
    },
    // Clear the repossession wedge on Amber, then switch to Amber for returning Last commuter.
    { id: 'clear-amber-wedge', atTick: 3200, action: { kind: 'clear_berth_wedge', berthId: 'berth-amber' } },
    // Switch to Blue for Household special (3:10 = 190s = tick 3800), then immediately flip to Amber
    // for Last commuter returning from its 50s relief loop at ~190.25s (tick 3805)!
    { id: 'sw-to-blue-household', atTick: 3785, action: { kind: 'set_rail_switch', targetId: 'berth-blue' } },
    { id: 'sw-to-amber-commuter', atTick: 3802, action: { kind: 'set_rail_switch', targetId: 'berth-amber' } },
    // Creditors contest Blue briefly (platform under fire -> passengers stand clear, train stays docked).
    { id: 'blue-under-fire', atTick: 4100, action: { kind: 'set_berth_hot', berthId: 'berth-blue', hot: true } },
    { id: 'blue-guards-clear', atTick: 4200, action: { kind: 'set_berth_hot', berthId: 'berth-blue', hot: false } },
    // Unlisted maintenance train arrives at 4:05 (245s = tick 4900). Switch points to Amber, which initially
    // rejects unlisted cars until garden benches convert the luggage lift right at the last possible window!
    { id: 'sw-to-amber-unlisted', atTick: 4880, action: { kind: 'set_rail_switch', targetId: 'berth-amber' } },
    // Unlisted has lastPossibleArrivalSec = 290 (4:05 + 45s rear-car margin). Convert luggage lift at 289.0s (tick 5780)!
    { id: 'convert-amber-lift', atTick: 5780, action: { kind: 'convert_berth_unlisted', berthId: 'berth-amber' } },
    // Verify airlift strictly rejects moving a rail carriage.
    {
      id: 'reject-railcar-airlift',
      atTick: 1000,
      action: {
        kind: 'request_airlift',
        request: {
          requestId: 'req-railcar-ban',
          subjectId: 'svc-canopy-local-car-0',
          subjectLabel: 'Canopy Local Carriage 1',
          subjectKind: 'rail_car',
          from: sw,
          to: blue,
        },
      },
    },
  ];

  return {
    scenarioId: `aurelia-05-pentad-rail-${difficulty}`,
    difficulty,
    areas,
    routes: [
      {
        id: 'pentad-throat',
        name: 'Pentad North Throat to Switch',
        kind: 'rail_approach',
        widthTiles: 4,
        waypoints: [
          { x: throat.x, z: throat.z, coord: 'C1' },
          { x: sw.x, z: sw.z, coord: 'C2' },
        ],
      },
      {
        id: 'spur-blue',
        name: 'Switch to Blue Platform',
        kind: 'rail_berth_spur',
        widthTiles: 4,
        targetBerthId: 'berth-blue',
        waypoints: [
          { x: sw.x, z: sw.z, coord: 'C2' },
          { x: blue.x, z: blue.z, coord: 'B4' },
        ],
      },
      {
        id: 'spur-amber',
        name: 'Switch to Amber Platform',
        kind: 'rail_berth_spur',
        widthTiles: 4,
        targetBerthId: 'berth-amber',
        waypoints: [
          { x: sw.x, z: sw.z, coord: 'C2' },
          { x: amber.x, z: amber.z, coord: 'D4' },
        ],
      },
      {
        id: 'pentad-relief-loop',
        name: 'East Relief Loop around Hotel',
        kind: 'rail_relief_loop',
        widthTiles: 4,
        waypoints: [
          { x: sw.x, z: sw.z, coord: 'C2' },
          { x: reliefLoop.x, z: reliefLoop.z, coord: 'D2' },
          { x: hotel.x, z: hotel.z, coord: 'E2' },
          { x: sw.x, z: sw.z, coord: 'C2' },
        ],
      },
    ],
    walkways: [
      {
        id: 'staff-arcade-walk',
        name: 'Staff Arcade Concourse (B3-C3-D3)',
        fromCoord: 'B3',
        toCoord: 'D3',
        widthTiles: 3,
        waypoints: [westTransfer, arcade, eastTransfer],
      },
    ],
    berths: [
      {
        id: 'berth-blue',
        name: 'Blue Platform (Insured)',
        coord: 'B4',
        x: blue.x,
        z: blue.z,
        acceptsKinds: ['rail'],
        approachRouteId: 'spur-blue',
      },
      {
        id: 'berth-amber',
        name: 'Amber Platform (Household)',
        coord: 'D4',
        x: amber.x,
        z: amber.z,
        acceptsKinds: ['rail'],
        initialWedged: true,
        approachRouteId: 'spur-amber',
      },
    ],
    railServices: [
      {
        id: 'svc-canopy-local',
        name: 'Canopy local',
        scheduledArrivalSec: 30,
        approachRouteId: 'pentad-throat',
        reliefLoopRouteId: 'pentad-relief-loop',
        speedUnitsPerSec: 12,
        carCount: 3,
        carSpacingWorld: 10,
        carLengthWorld: 9,
        passengerCount: 24,
        luggageCount: 6,
        unloadDurationSec: 40,
        passengerGroupId: 'pax-canopy',
      },
      {
        id: 'svc-high-floor-patients',
        name: 'High-floor patients',
        scheduledArrivalSec: 110,
        approachRouteId: 'pentad-throat',
        reliefLoopRouteId: 'pentad-relief-loop',
        speedUnitsPerSec: 12,
        carCount: 3,
        carSpacingWorld: 10,
        carLengthWorld: 9,
        passengerCount: 30,
        luggageCount: 8,
        unloadDurationSec: 70,
        auditorUnloadDurationSec: 40,
        passengerGroupId: 'pax-patients',
      },
      {
        id: 'svc-last-commuter',
        name: 'Last commuter',
        scheduledArrivalSec: 140,
        approachRouteId: 'pentad-throat',
        reliefLoopRouteId: 'pentad-relief-loop',
        speedUnitsPerSec: 12,
        carCount: 3,
        carSpacingWorld: 10,
        carLengthWorld: 9,
        passengerCount: 36,
        luggageCount: 6,
        unloadDurationSec: 50,
        passengerGroupId: 'pax-commuter',
      },
      {
        id: 'svc-household-special',
        name: 'Household special',
        scheduledArrivalSec: 190,
        approachRouteId: 'pentad-throat',
        reliefLoopRouteId: 'pentad-relief-loop',
        speedUnitsPerSec: 12,
        carCount: 4,
        carSpacingWorld: 10,
        carLengthWorld: 9,
        passengerCount: 48,
        luggageCount: 12,
        unloadDurationSec: 80,
        passengerGroupId: 'pax-household',
      },
      {
        id: 'svc-unlisted',
        name: 'Unlisted maintenance train',
        scheduledArrivalSec: 245,
        lastPossibleArrivalSec: 290,
        approachRouteId: 'pentad-throat',
        reliefLoopRouteId: 'pentad-relief-loop',
        speedUnitsPerSec: 12,
        carCount: 3,
        carSpacingWorld: 10,
        carLengthWorld: 9,
        passengerCount: 18,
        luggageCount: 4,
        unloadDurationSec: 35,
        isUnlisted: true,
        requiresConvertedBerth: true,
        passengerGroupId: 'pax-unlisted',
      },
    ],
    passengerGroups: [
      {
        id: 'pax-canopy',
        label: 'Canopy Travelers',
        kind: 'rail_passengers',
        count: 24,
        initialStatus: 'on_service',
        assignedServiceId: 'svc-canopy-local',
      },
      {
        id: 'pax-patients',
        label: 'High-Floor Patients',
        kind: 'rail_passengers',
        count: 30,
        initialStatus: 'on_service',
        assignedServiceId: 'svc-high-floor-patients',
      },
      {
        id: 'pax-commuter',
        label: 'Last Commuters',
        kind: 'commuters',
        count: 36,
        initialStatus: 'on_service',
        assignedServiceId: 'svc-last-commuter',
      },
      {
        id: 'pax-household',
        label: 'Household Policy Families',
        kind: 'rail_passengers',
        count: 48,
        initialStatus: 'on_service',
        assignedServiceId: 'svc-household-special',
      },
      {
        id: 'pax-unlisted',
        label: 'Unlisted Passengers',
        kind: 'evacuees',
        count: 18,
        initialStatus: 'on_service',
        assignedServiceId: 'svc-unlisted',
      },
    ],
    schedule,
    strictValidation: true,
  };
}

export function runPentadRailDiversionRehearsal(
  difficulty: CampaignDifficultyId = 'standard'
): PentadRailDiversionRehearsalReport {
  const director = new CampaignConvoyDirector(buildPentadRailConfig(difficulty));
  const serviceIds = [
    'svc-canopy-local',
    'svc-high-floor-patients',
    'svc-last-commuter',
    'svc-household-special',
    'svc-unlisted',
  ];

  let occupiedBerthHeldUntilLuggageCleared = true;
  let unlistedRejectedBeforeConversion = false;
  let straddlingRailCarObserved = false;

  for (let tick = 0; tick < 7500; tick++) {
    director.step(CAMPAIGN_SIM_DT);

    const blue = director.getBerthState('berth-blue')!;
    if (blue.status === 'open' && (blue.remainingPassengers > 0 || blue.remainingLuggage > 0)) {
      occupiedBerthHeldUntilLuggageCleared = false;
    }
    const amber = director.getBerthState('berth-amber')!;
    const unlisted = director.getRailServiceState('svc-unlisted')!;
    if (unlisted.status === 'waiting_apron' && !amber.convertedForUnlisted) {
      unlistedRejectedBeforeConversion = true;
    }

    for (const id of serviceIds) {
      const svc = director.getRailServiceState(id)!;
      if (svc.isStraddlingAreas && svc.cars.some((c) => c.straddlingAreas)) {
        straddlingRailCarObserved = true;
      }
    }

    const allDone = serviceIds.every((id) => {
      const st = director.getRailServiceState(id)!.status;
      return st === 'cleared' || st === 'lost_missed_cutoff' || st === 'lost_no_berth';
    });
    if (allDone) break;
  }

  const classifications: Record<string, RailArrivalClassification> = {};
  let clearedCount = 0;
  for (const id of serviceIds) {
    const svc = director.getRailServiceState(id)!;
    classifications[id] = svc.arrivalClassification;
    if (svc.status === 'cleared') clearedCount += 1;
  }

  const commuter = director.getRailServiceState('svc-last-commuter')!;
  const unlisted = director.getRailServiceState('svc-unlisted')!;
  const householdPax = director.getPassengerGroupState('pax-household')!;
  const audit = director.auditPassengersAndSafety();

  const lateArrivalDockedSafely =
    commuter.status === 'cleared' && commuter.arrivalClassification === 'late_within_margin';
  const lastPossibleArrivalDocked =
    unlisted.status === 'cleared' &&
    (difficulty === 'gentle'
      ? unlisted.arrivalClassification === 'late_within_margin' ||
        unlisted.arrivalClassification === 'last_possible_arrival'
      : unlisted.arrivalClassification === 'last_possible_arrival');
  const hotPlatformStandClearObserved = householdPax.hotHoldCount >= 1;
  const secondDiversionRejected = commuter.diversionRejectCount >= 1;
  const unlistedDockedAfterConversion =
    unlisted.status === 'cleared' && director.getBerthState('berth-amber')!.convertedForUnlisted;

  const passed =
    director.validation.valid &&
    clearedCount === 5 &&
    commuter.diversionUsed &&
    secondDiversionRejected &&
    occupiedBerthHeldUntilLuggageCleared &&
    unlistedRejectedBeforeConversion &&
    unlistedDockedAfterConversion &&
    lateArrivalDockedSafely &&
    lastPossibleArrivalDocked &&
    hotPlatformStandClearObserved &&
    straddlingRailCarObserved &&
    audit.passengersConserved &&
    audit.lostPassengers === 0 &&
    audit.airliftBanIntact &&
    audit.allWalkwaysMinTwoAbreast;

  return {
    passed,
    difficulty,
    validationValid: director.validation.valid,
    clearedServiceCount: clearedCount,
    allFiveServicesCleared: clearedCount === 5,
    arrivalClassifications: classifications,
    diversionUsedOnCommuter: commuter.diversionUsed,
    secondDiversionRejected,
    occupiedBerthHeldUntilLuggageCleared,
    unlistedRejectedBeforeConversion,
    unlistedDockedAfterConversion,
    lateArrivalDockedSafely,
    lastPossibleArrivalDocked,
    hotPlatformStandClearObserved,
    straddlingRailCarObserved,
    audit,
    stateHash: director.computeStateHash(),
  };
}

// ============================================================================
// Rehearsal 2: Rustborn 08 ("School's out") — Articulated Convoy & Last Tractor
// ============================================================================

export interface SchoolConvoyRehearsalOptions {
  readonly survivingTractors?: number;
  readonly useMechanicRecovery?: boolean;
}

export interface SchoolConvoyRehearsalReport {
  readonly passed: boolean;
  readonly validationValid: boolean;
  readonly arrivedAtMineDoor: boolean;
  readonly stalledOnObstruction: boolean;
  readonly safeExitOffBlockedCheapLane: boolean;
  readonly warRigParkedOnTollApron: boolean;
  readonly straddlingCarriageTick: number | null;
  readonly straddlingCarriageFrontArea: SurveyGridCoord | null;
  readonly straddlingCarriageRearArea: SurveyGridCoord | null;
  readonly finalWorkingTractors: number;
  readonly finalBellCount: number;
  readonly finalCrossingWindowSec: number;
  readonly maxObservedCouplingDrift: number;
  readonly audit: PassengerAndSafetyAudit;
  readonly stateHash: string;
}

const SCHOOL_PUPIL_NAMES = [
  'Nora (Teapot)',
  'Bram',
  'Silla',
  'Kett',
  'Opal (Goose)',
  'Tarn',
  'Vesa',
  'Doro',
  'Lina (Model Room)',
] as const;

export function buildSchoolConvoyConfig(options: SchoolConvoyRehearsalOptions = {}): CampaignConvoyDirectorConfig {
  const surviving = Math.max(1, Math.min(9, Math.floor(options.survivingTractors ?? 1)));
  const areas = createUniformSurveyAreas(35, 29);

  const tunnel = areaCenterWorld(areas, 'A1');
  const turnout = areaCenterWorld(areas, 'B1');
  const decision = areaCenterWorld(areas, 'C3');
  const cheapLane = areaCenterWorld(areas, 'C4');
  const climbing = areaCenterWorld(areas, 'D3');
  const upperToll = areaCenterWorld(areas, 'D2');
  const mineDoor = areaCenterWorld(areas, 'E1');

  const tractors: TractorSocketSpec[] = SCHOOL_PUPIL_NAMES.map((name, i) => ({
    id: `tractor-${i + 1}`,
    axleIndex: i + 1,
    pupilName: name,
    maxHp: 120,
  }));

  const schedule: ConvoyScheduledAction[] = [
    // Close cheap lane at C4 -> convoy exits cleanly onto uphill climbing lane at C3 decision junction!
    {
      id: 'close-cheap-lane',
      atTick: 25,
      action: { kind: 'set_closure_status', closureId: 'cheap-lane-bulwark', status: 'closed' },
    },
    // Abandoned foreman's wreck blocks climbing lane -> articulated convoy stalls cleanly, then resumes once cleared!
    {
      id: 'place-foreman-wreck',
      atTick: 360,
      action: {
        kind: 'place_lane_obstruction',
        routeId: 'school-uphill-climb',
        arcDist: 56,
        label: 'Abandoned Foreman Wreck',
      },
    },
    {
      id: 'clear-foreman-wreck',
      atTick: 480,
      action: { kind: 'clear_lane_obstruction', routeId: 'school-uphill-climb' },
    },
    // Verify airlift bans on vehicles, articulated carriages, tractors, and the Singularity Core (Bell),
    // while permitting a 3-droid scout hop within 24 tiles (48 world units).
    {
      id: 'ban-warrig-airlift',
      atTick: 60,
      action: {
        kind: 'request_airlift',
        request: {
          requestId: 'req-warrig',
          subjectId: 'rust-crown-war-rig',
          subjectLabel: 'Rust-Crown War-Rig',
          subjectKind: 'vehicle',
          from: decision,
          to: upperToll,
        },
      },
    },
    {
      id: 'ban-carriage-airlift',
      atTick: 61,
      action: {
        kind: 'request_airlift',
        request: {
          requestId: 'req-school-hall',
          subjectId: 'school-front-hall',
          subjectLabel: 'Articulated School Hall',
          subjectKind: 'articulated_carriage',
          from: decision,
          to: upperToll,
        },
      },
    },
    {
      id: 'ban-bell-airlift',
      atTick: 62,
      action: {
        kind: 'request_airlift',
        request: {
          requestId: 'req-bell-core',
          subjectId: 'original-bell-core',
          subjectLabel: 'Singularity Core (Bell)',
          subjectKind: 'singularity_core_bell',
          carriesBell: true,
          hasRelicId: 'original-bell',
          from: decision,
          to: upperToll,
        },
      },
    },
    {
      id: 'allow-scout-droids',
      atTick: 65,
      action: {
        kind: 'request_airlift',
        request: {
          requestId: 'req-wrench-rats',
          subjectId: 'wrench-rat-trio',
          subjectLabel: 'Wrench-Rat Scout Trio',
          subjectKind: 'eligible_droid_squad',
          droidCount: 3,
          from: { x: decision.x, z: decision.z },
          to: { x: decision.x + 24, z: decision.z - 12 },
        },
      },
    },
  ];

  // Disable tractors sequentially down to `surviving` (e.g. 8 losses leaving tractor-9 as the last working tractor!).
  const lossCount = 9 - surviving;
  for (let k = 0; k < lossCount; k++) {
    schedule.push({
      id: `lose-tractor-${k + 1}`,
      atTick: 280 + k * 25,
      action: { kind: 'damage_tractor', convoyId: 'convoy-school', tractorId: `tractor-${k + 1}`, damage: 150 },
    });
  }

  if (options.useMechanicRecovery && lossCount > 0) {
    // Also disable the final tractor briefly to trigger all_tractors_disabled stall, then have a mechanic mend tractor-1!
    schedule.push({
      id: 'lose-last-tractor-temp',
      atTick: 280 + lossCount * 25,
      action: { kind: 'damage_tractor', convoyId: 'convoy-school', tractorId: 'tractor-9', damage: 150 },
    });
    schedule.push({
      id: 'mechanic-mend-axle',
      atTick: 310 + lossCount * 25,
      action: { kind: 'repair_tractor', convoyId: 'convoy-school', tractorId: 'tractor-1', mechanicId: 'mech-nora' },
    });
  }

  return {
    scenarioId: `rustborn-08-school-convoy-${surviving}t`,
    areas,
    routes: [
      {
        id: 'school-descent-cheap',
        name: 'School Tunnel to Cheap Lane',
        kind: 'convoy_road',
        widthTiles: 4,
        minTurnRadiusWorld: 10,
        entryApronSizeTiles: 6,
        exitApronSizeTiles: 6,
        safeExitRouteId: 'school-uphill-climb',
        safeExitArcDist: 170,
        waypoints: [
          { x: tunnel.x, z: tunnel.z, coord: 'A1', apronSizeTiles: 6 },
          { x: turnout.x, z: turnout.z, coord: 'B1', isPullout: true },
          { x: decision.x, z: decision.z, coord: 'C3', isRoundabout: true, apronSizeTiles: 6 },
          { x: cheapLane.x, z: cheapLane.z, coord: 'C4' },
        ],
      },
      {
        id: 'school-uphill-climb',
        name: 'Decision Roundabout to Mine Door',
        kind: 'convoy_road',
        widthTiles: 4,
        minTurnRadiusWorld: 10,
        entryApronSizeTiles: 6,
        exitApronSizeTiles: 6,
        waypoints: [
          { x: decision.x, z: decision.z, coord: 'C3', isRoundabout: true, apronSizeTiles: 6 },
          { x: climbing.x, z: climbing.z, coord: 'D3', isPullout: true },
          { x: upperToll.x, z: upperToll.z, coord: 'D2', apronSizeTiles: 5, maxVehicleWidthTiles: 2 },
          { x: mineDoor.x, z: mineDoor.z, coord: 'E1', apronSizeTiles: 6 },
        ],
      },
    ],
    walkways: [
      {
        id: 'steep-cut-walkway',
        name: 'Highway Coil Scout Cut',
        fromCoord: 'B3',
        toCoord: 'C2',
        widthTiles: 2,
        waypoints: [areaCenterWorld(areas, 'B3'), areaCenterWorld(areas, 'C2')],
      },
    ],
    closures: [
      {
        id: 'cheap-lane-bulwark',
        name: 'Scrap-Plate Bulwark on Cheap Lane',
        coord: 'C4',
        initialStatus: 'open',
        tiles: [{ tx: Math.floor(cheapLane.x / 2), tz: Math.floor(cheapLane.z / 2) }],
        affectedRouteIds: ['school-descent-cheap'],
        safeHoldCoord: 'C3',
        fallbackRouteId: 'school-uphill-climb',
      },
    ],
    convoys: [
      {
        id: 'convoy-school',
        name: 'Nine-Tractor Articulated School',
        routeId: 'school-descent-cheap',
        baseSpeedUnitsPerSec: 12,
        minLastTractorSpeedFraction: 0.45,
        couplingSpacingWorld: 9,
        minTurnRadiusWorld: 8,
        widthTiles: 2,
        requiredApronTiles: 4,
        movementClass: 'tracked',
        tractors,
        availableMechanics: options.useMechanicRecovery ? 2 : 0,
        segments: [
          { id: 'school-lead-tractor', role: 'lead_tractor', lengthWorld: 6, widthTiles: 2, requiresFullRoad: true },
          {
            id: 'school-front-hall',
            role: 'school_hall',
            lengthWorld: 10,
            widthTiles: 2,
            passengerCount: 18,
            requiresFullRoad: true,
          },
          {
            id: 'school-rear-class',
            role: 'carriage',
            lengthWorld: 10,
            widthTiles: 2,
            passengerCount: 16,
            cargoIds: ['school-cast-iron-bell'],
            requiresFullRoad: true,
          },
          {
            id: 'rust-crown-war-rig',
            role: 'escort_vehicle',
            lengthWorld: 7,
            widthTiles: 4,
            requiresFullRoad: true,
          },
        ],
      },
    ],
    schedule,
    strictValidation: true,
  };
}

export function runSchoolConvoyLastTractorRehearsal(
  options: SchoolConvoyRehearsalOptions = {}
): SchoolConvoyRehearsalReport {
  const director = new CampaignConvoyDirector(buildSchoolConvoyConfig(options));
  let stalledOnObstruction = false;
  let straddlingCarriageTick: number | null = null;
  let straddlingCarriageFrontArea: SurveyGridCoord | null = null;
  let straddlingCarriageRearArea: SurveyGridCoord | null = null;

  for (let tick = 0; tick < 2400; tick++) {
    director.step(CAMPAIGN_SIM_DT);
    const convoy = director.getConvoyState('convoy-school')!;
    if (convoy.status === 'stalled' && convoy.stallReason === 'obstruction_on_lane') {
      stalledOnObstruction = true;
    }
    if (straddlingCarriageTick === null) {
      const hall = convoy.segments.find((s) => s.id === 'school-front-hall');
      if (hall && hall.straddlingAreas) {
        straddlingCarriageTick = director.simTick;
        straddlingCarriageFrontArea = hall.frontAreaCoord;
        straddlingCarriageRearArea = hall.rearAreaCoord;
      }
    }
    if (convoy.status === 'arrived' || convoy.status === 'failed_no_tractors') break;
  }

  const finalConvoy = director.getConvoyState('convoy-school')!;
  const audit = director.auditPassengersAndSafety();
  const expectedWorking = Math.max(1, Math.min(9, Math.floor(options.survivingTractors ?? 1)));
  const warRigParkedOnTollApron = finalConvoy.parkedWideEscorts['rust-crown-war-rig'] === 'D2';

  const passed =
    director.validation.valid &&
    finalConvoy.status === 'arrived' &&
    stalledOnObstruction &&
    finalConvoy.safeExitCount >= 1 &&
    warRigParkedOnTollApron &&
    straddlingCarriageTick !== null &&
    finalConvoy.workingTractorCount === expectedWorking &&
    finalConvoy.bellCount === expectedWorking &&
    finalConvoy.crossingWindowSec === 90 + 6 * (expectedWorking - 1) &&
    audit.passengersConserved &&
    audit.lostPassengers === 0 &&
    audit.airliftBanIntact &&
    !audit.anyConvoySegmentSplit;

  return {
    passed,
    validationValid: director.validation.valid,
    arrivedAtMineDoor: finalConvoy.status === 'arrived',
    stalledOnObstruction,
    safeExitOffBlockedCheapLane: finalConvoy.safeExitCount >= 1,
    warRigParkedOnTollApron,
    straddlingCarriageTick,
    straddlingCarriageFrontArea,
    straddlingCarriageRearArea,
    finalWorkingTractors: finalConvoy.workingTractorCount,
    finalBellCount: finalConvoy.bellCount,
    finalCrossingWindowSec: finalConvoy.crossingWindowSec,
    maxObservedCouplingDrift: finalConvoy.maxObservedCouplingDrift,
    audit,
    stateHash: director.computeStateHash(),
  };
}

// ============================================================================
// Rehearsal 3: Chitin 06 ("The weight of a ship") — Loading Queue + #339 Flood
// ============================================================================

export interface SharedHarborLoadingQueueRehearsalReport {
  readonly passed: boolean;
  readonly validationValid: boolean;
  readonly allThreeLoadersServicedFifo: boolean;
  readonly berthServicedCount: number;
  readonly liveWorldFloodMirrored: boolean;
  readonly nurseryClustersArrived: number;
  readonly crossingYieldObserved: boolean;
  readonly fallbackWalkwayRerouteObserved: boolean;
  readonly escortRestAndWakeObserved: boolean;
  readonly audit: PassengerAndSafetyAudit;
  readonly stateHash: string;
}

export function runSharedHarborLoadingQueueRehearsal(seed = 34103): SharedHarborLoadingQueueRehearsalReport {
  const map = loadCampaignMap(FLOODED_HARBOR_CAMPAIGN_SPEC, { seed, strict: true });
  const shoalBand = collectCrossingBandTiles(map, 'pillar-shoal-ford', 1, 2);

  const worldDynamics = new CampaignWorldDynamicsEngine(map, {
    scenarioId: 'chitin-06-shared-harbor-dynamics',
    features: [
      {
        id: 'blue-channel-tide',
        name: 'Blue Channel Rising Tide',
        kind: 'flood_level',
        coord: 'B3',
        initialState: 'low',
        tiles: shoalBand.tiles,
        linkedCrossingIds: ['pillar-shoal-ford'],
        approachTiles: [map.campaign.cells.B4.center, map.campaign.cells.B3.center],
        warningLeadMs: 500,
        warningVisualCue: 'pillar_wet_line_rise',
        warningAudioCueId: 'whistle_double_blast',
        collisionEffect: buildHarborTideCollision(),
        reachableFallback: {
          id: 'harbor-hover-lane',
          name: 'Open Harbor Amphibious & Hover Lane',
          kind: 'alternate_crossing',
          fromCoord: 'B4',
          toCoord: 'C2',
          requiredClasses: ['amphibious', 'hover', 'air'],
        },
      },
    ],
    schedule: [
      {
        id: 'rise-blue-channel',
        atTick: 165,
        action: { kind: 'trigger_feature', featureId: 'blue-channel-tide', targetState: 'flooded' },
      },
    ],
    strictValidation: true,
  });

  const a5 = map.campaign.cells.A5.worldCenter;
  const b5 = map.campaign.cells.B5.worldCenter;
  const b4 = map.campaign.cells.B4.worldCenter;
  const b3 = map.campaign.cells.B3.worldCenter;
  const b2 = map.campaign.cells.B2.worldCenter;
  const c4 = map.campaign.cells.C4.worldCenter;
  const c5 = map.campaign.cells.C5.worldCenter;
  const c2 = map.campaign.cells.C2.worldCenter;
  const e4 = map.campaign.cells.E4.worldCenter;
  const e3 = map.campaign.cells.E3.worldCenter;
  const e2 = map.campaign.cells.E2.worldCenter;
  const crossingPt = { x: b4.x, z: b4.z };

  const director = new CampaignConvoyDirector({
    scenarioId: 'chitin-06-shared-harbor-loading-queue',
    map,
    worldDynamics,
    routes: [
      {
        id: 'south-quay-haul',
        name: 'South Quay Shared Freight Lane',
        kind: 'convoy_road',
        widthTiles: 3,
        entryApronSizeTiles: 4,
        exitApronSizeTiles: 4,
        crossingIds: ['shared-market-crossing'],
        waypoints: [
          { x: a5.x, z: a5.z, coord: 'A5' },
          { x: b5.x, z: b5.z, coord: 'B5' },
          { x: b4.x, z: b4.z, coord: 'B4' },
          { x: c4.x, z: c4.z, coord: 'C4' },
          { x: c5.x, z: c5.z, coord: 'C5' },
        ],
      },
    ],
    walkways: [
      {
        id: 'walk-blue-channel',
        name: 'Blue Channel Ford Walk (B4 -> B3 -> B2 -> C2)',
        fromCoord: 'B4',
        toCoord: 'C2',
        widthTiles: 2,
        fallbackWalkwayId: 'walk-ferry-trail',
        sharedCrossingIds: ['shared-market-crossing'],
        waypoints: [
          { x: b4.x - 4, z: b4.z + 4 },
          { x: b4.x, z: b4.z },
          { x: b3.x, z: b3.z },
          { x: b2.x, z: b2.z },
          { x: c2.x, z: c2.z },
        ],
      },
      {
        id: 'walk-ferry-trail',
        name: 'Dry Quay Fallback Walk (B4 -> C4 -> C5)',
        fromCoord: 'B4',
        toCoord: 'C5',
        widthTiles: 2,
        waypoints: [
          { x: b4.x - 4, z: b4.z + 4 },
          { x: b4.x, z: b4.z },
          { x: c4.x, z: c4.z },
          { x: c5.x, z: c5.z },
        ],
      },
      {
        id: 'walk-high-limestone',
        name: 'East Hotel High Rampway (E4 -> E3 -> E2)',
        fromCoord: 'E4',
        toCoord: 'E2',
        widthTiles: 3,
        waypoints: [
          { x: e4.x, z: e4.z },
          { x: e3.x, z: e3.z },
          { x: e2.x, z: e2.z },
        ],
      },
    ],
    crossings: [
      {
        id: 'shared-market-crossing',
        name: 'Market Quay Level Crossing',
        coord: 'B4',
        x: crossingPt.x,
        z: crossingPt.z,
        radiusWorld: 7.5,
        walkwayIds: ['walk-blue-channel', 'walk-ferry-trail'],
      },
    ],
    closures: [
      {
        id: 'closure-blue-tide',
        name: 'Blue Channel Tide Closure',
        coord: 'B3',
        initialStatus: 'open',
        tiles: shoalBand.tiles,
        affectedRouteIds: [],
        affectedWalkwayIds: ['walk-blue-channel'],
        linkedWorldFeatureId: 'blue-channel-tide',
        safeHoldCoord: 'B4',
        fallbackWalkwayId: 'walk-ferry-trail',
      },
    ],
    berths: [
      {
        id: 'berth-quarry-slip',
        name: 'Freight Shed Loading Slip',
        coord: 'A5',
        x: a5.x,
        z: a5.z,
        acceptsKinds: ['convoy', 'barge'],
        // Staging points sit south/west of the quay, well clear of the 2-droid walkways!
        queueStagingPoints: [
          { x: a5.x - 6, z: a5.z + 4 },
          { x: a5.x - 10, z: a5.z + 4 },
          { x: a5.x - 14, z: a5.z + 4 },
        ],
        protectedWalkwayIds: ['walk-blue-channel', 'walk-ferry-trail', 'walk-high-limestone'],
      },
    ],
    convoys: [
      {
        id: 'loader-1',
        name: 'Slipway Hauler 1',
        routeId: 'south-quay-haul',
        baseSpeedUnitsPerSec: 10,
        couplingSpacingWorld: 5,
        minTurnRadiusWorld: 6,
        widthTiles: 2,
        targetBerthId: 'berth-quarry-slip',
        berthRole: 'origin_loader',
        loadingDurationSec: 2,
        segments: [
          { id: 'l1-cab', role: 'lead_tractor', lengthWorld: 4, widthTiles: 2 },
          { id: 'l1-bed', role: 'trailer', lengthWorld: 5, widthTiles: 2, passengerCount: 4, requiresFullRoad: true },
        ],
      },
      {
        id: 'loader-2',
        name: 'Slipway Hauler 2',
        routeId: 'south-quay-haul',
        baseSpeedUnitsPerSec: 10,
        couplingSpacingWorld: 5,
        minTurnRadiusWorld: 6,
        widthTiles: 2,
        targetBerthId: 'berth-quarry-slip',
        berthRole: 'origin_loader',
        loadingDurationSec: 2,
        segments: [
          { id: 'l2-cab', role: 'lead_tractor', lengthWorld: 4, widthTiles: 2 },
          { id: 'l2-bed', role: 'trailer', lengthWorld: 5, widthTiles: 2, passengerCount: 4, requiresFullRoad: true },
        ],
      },
      {
        id: 'loader-3',
        name: 'Slipway Hauler 3',
        routeId: 'south-quay-haul',
        baseSpeedUnitsPerSec: 10,
        couplingSpacingWorld: 5,
        minTurnRadiusWorld: 6,
        widthTiles: 2,
        targetBerthId: 'berth-quarry-slip',
        berthRole: 'origin_loader',
        loadingDurationSec: 2,
        segments: [
          { id: 'l3-cab', role: 'lead_tractor', lengthWorld: 4, widthTiles: 2 },
          { id: 'l3-bed', role: 'trailer', lengthWorld: 5, widthTiles: 2, passengerCount: 4, requiresFullRoad: true },
        ],
      },
    ],
    passengerGroups: [
      {
        id: 'ward-warm',
        label: 'Warm Ward Nursery Cluster',
        kind: 'nursery_cluster',
        count: 14,
        initialStatus: 'walking',
        walkwayId: 'walk-blue-channel',
        speedUnitsPerSec: 4.5,
        hasMilkToothPaint: true,
      },
      {
        id: 'ward-shared',
        label: 'Shared Ward Nursery Cluster',
        kind: 'nursery_cluster',
        count: 16,
        initialStatus: 'walking',
        walkwayId: 'walk-blue-channel',
        speedUnitsPerSec: 4.5,
        needsEscort: true,
        escortInitiallyPresent: false,
      },
      {
        id: 'ward-small',
        label: 'Small Ward Nursery Cluster',
        kind: 'nursery_cluster',
        count: 12,
        initialStatus: 'walking',
        walkwayId: 'walk-high-limestone',
        speedUnitsPerSec: 5.0,
        needsEscort: true,
        escortInitiallyPresent: true,
      },
    ],
    schedule: [
      // Weaver Mite / Grazer reaches Shared Ward at tick 135 -> wakes right as loader-1 crosses B4!
      {
        id: 'wake-shared-ward',
        atTick: 135,
        action: { kind: 'set_passenger_escort', groupId: 'ward-shared', present: true },
      },
      // Reject airlift of full-road hauler parcel & Bell carrier!
      {
        id: 'reject-full-road-parcel',
        atTick: 45,
        action: {
          kind: 'request_airlift',
          request: {
            requestId: 'req-full-road-harbor',
            subjectId: 'heavy-scale-weight',
            subjectLabel: 'Fish Market Scale Beam',
            subjectKind: 'full_road_parcel',
            carriesFullRoadParcel: true,
            from: a5,
            to: c4,
          },
        },
      },
    ],
    strictValidation: true,
  });

  const departureOrder: string[] = [];
  let escortRestObserved = false;
  let liveWorldFloodMirrored = false;

  for (let tick = 0; tick < 1200; tick++) {
    worldDynamics.step(CAMPAIGN_SIM_DT);
    director.step(CAMPAIGN_SIM_DT);

    const sharedWard = director.getPassengerGroupState('ward-shared')!;
    if (sharedWard.status === 'resting_need_escort') {
      escortRestObserved = true;
    }
    const tideClosure = director.getClosureState('closure-blue-tide')!;
    if (tideClosure.status === 'closed') {
      liveWorldFloodMirrored = true;
    }

    for (const lid of ['loader-1', 'loader-2', 'loader-3']) {
      const st = director.getConvoyState(lid)!;
      if (st.status === 'moving' && !departureOrder.includes(lid)) {
        departureOrder.push(lid);
      }
    }

    const allLoadersDone = ['loader-1', 'loader-2', 'loader-3'].every(
      (id) => director.getConvoyState(id)!.status === 'arrived'
    );
    const allWardsDone = ['ward-warm', 'ward-shared', 'ward-small'].every(
      (id) => director.getPassengerGroupState(id)!.status === 'safe_arrived'
    );
    if (allLoadersDone && allWardsDone) break;
  }

  const berth = director.getBerthState('berth-quarry-slip')!;
  const warmWard = director.getPassengerGroupState('ward-warm')!;
  const sharedWard = director.getPassengerGroupState('ward-shared')!;
  const smallWard = director.getPassengerGroupState('ward-small')!;
  const audit = director.auditPassengersAndSafety();

  const allThreeLoadersServicedFifo =
    departureOrder.length === 3 &&
    departureOrder[0] === 'loader-1' &&
    departureOrder[1] === 'loader-2' &&
    departureOrder[2] === 'loader-3' &&
    berth.servicedCount === 3;
  const nurseryClustersArrived = [warmWard, sharedWard, smallWard].filter((w) => w.status === 'safe_arrived').length;
  const crossingYieldObserved = warmWard.crossingYieldCount + sharedWard.crossingYieldCount >= 1;
  const fallbackWalkwayRerouteObserved = warmWard.rerouteCount + sharedWard.rerouteCount >= 1;

  const passed =
    director.validation.valid &&
    allThreeLoadersServicedFifo &&
    liveWorldFloodMirrored &&
    nurseryClustersArrived === 3 &&
    crossingYieldObserved &&
    fallbackWalkwayRerouteObserved &&
    escortRestObserved &&
    audit.passengersConserved &&
    audit.lostPassengers === 0 &&
    audit.airliftBanIntact &&
    audit.allWalkwaysMinTwoAbreast &&
    !audit.anyWalkwayBlockedByQueue;

  return {
    passed,
    validationValid: director.validation.valid,
    allThreeLoadersServicedFifo,
    berthServicedCount: berth.servicedCount,
    liveWorldFloodMirrored,
    nurseryClustersArrived,
    crossingYieldObserved,
    fallbackWalkwayRerouteObserved,
    escortRestAndWakeObserved: escortRestObserved && sharedWard.status === 'safe_arrived',
    audit,
    stateHash: director.computeStateHash(),
  };
}
