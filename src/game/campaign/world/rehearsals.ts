/**
 * Deterministic scripted rehearsals for campaign world dynamics (#339):
 *  1. Stalled haulers on a warning/closing temporary bridge (mid-change restore + fallback detour)
 *  2. Atmospheric weather grounding during an active airlift (loaded final approach protected,
 *     new departures paused/rerouted via ground pads, zero ineligible vehicle/Core boarding)
 *  3. Alternate return route after primary gallery seals with 100% critical people & cargo audit
 *
 * Pure deterministic module: zero DOM, storage, fs, net, engine/render, UI, or i18n imports.
 */

import {
  FLOODED_HARBOR_CAMPAIGN_SPEC,
  NARROW_STREET_CAMPAIGN_SPEC,
  NIGHT_PHARMACY_BASE_CAMPAIGN_SPEC,
  loadCampaignMap,
  type CampaignGameMap,
} from '../../map/campaign/index.js';
import { BIOME, type TilePoint } from '../../map/constants.js';
import { DROPSHIP_CAPACITY, DROPSHIP_COOLDOWN } from '../../sim/airliftRules.js';
import { CAMPAIGN_SIM_DT } from '../runtime/types.js';
import { CampaignWorldDynamicsEngine } from './dynamics.js';
import {
  CAMPAIGN_TILE_WORLD_UNITS,
  type AnyCampaignDynamicFeatureSpec,
  type CampaignCriticalManifestAudit,
  type CampaignWorldDynamicsConfig,
  type CampaignWorldScheduledEvent,
  type MovementClassPassability,
} from './types.js';

const TILE_SIZE = CAMPAIGN_TILE_WORLD_UNITS;

function clampCoord(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

const GROUND_BLOCKED_HOVER_AIR_OPEN: MovementClassPassability = {
  infantry: false,
  wheeled: false,
  tracked: false,
  hover: true,
  amphibious: false,
  air: true,
};

const FLOOD_PASSABILITY: MovementClassPassability = {
  infantry: false,
  wheeled: false,
  tracked: false,
  hover: true,
  amphibious: true,
  air: true,
};

const SEALED_GALLERY_PASSABILITY: MovementClassPassability = {
  infantry: false,
  wheeled: false,
  tracked: false,
  hover: false,
  amphibious: false,
  air: false,
};

const SHED_CLOSED_PASSABILITY: MovementClassPassability = {
  infantry: false,
  wheeled: false,
  tracked: false,
  hover: false,
  amphibious: false,
  air: true,
};

const SHED_OPEN_INFANTRY_PASSABILITY: MovementClassPassability = {
  infantry: true,
  wheeled: false,
  tracked: false,
  hover: true,
  amphibious: false,
  air: true,
};

const STEAM_HAZARD_PASSABILITY: MovementClassPassability = {
  infantry: true,
  wheeled: true,
  tracked: true,
  hover: true,
  amphibious: true,
  air: true,
};

/**
 * Collect an airtight band of tiles across an authored campaign crossing so closing it leaves
 * zero 1-tile shoulder leaks around the centerline.
 */
export function collectCrossingBandTiles(
  map: CampaignGameMap,
  crossingId: string,
  bandHalfLen = 1,
  perpHalfWidth = 3
): { readonly tiles: TilePoint[]; readonly approachTiles: TilePoint[] } {
  const cr = map.campaign.crossings.find((c) => c.id === crossingId);
  if (!cr || cr.tiles.length === 0) {
    throw new Error(`Campaign map "${map.id}" missing crossing "${crossingId}".`);
  }
  const b = map.campaign.playBounds;
  const horizontal = Math.abs(cr.b.tx - cr.a.tx) >= Math.abs(cr.b.tz - cr.a.tz);
  const mid = cr.tiles[Math.floor(cr.tiles.length / 2)];
  const dxSpan = horizontal ? bandHalfLen : perpHalfWidth;
  const dzSpan = horizontal ? perpHalfWidth : bandHalfLen;
  const seen = new Set<number>();
  const tiles: TilePoint[] = [];

  for (let dz = -dzSpan; dz <= dzSpan; dz++) {
    const tz = clampCoord(mid.tz + dz, b.minTz, b.maxTz);
    for (let dx = -dxSpan; dx <= dxSpan; dx++) {
      const tx = clampCoord(mid.tx + dx, b.minTx, b.maxTx);
      const key = tz * 256 + tx;
      if (seen.has(key)) continue;
      seen.add(key);
      tiles.push({ tx, tz });
    }
  }
  return {
    tiles,
    approachTiles: [
      { tx: cr.a.tx, tz: cr.a.tz },
      { tx: cr.b.tx, tz: cr.b.tz },
    ],
  };
}

function collectTilePatch(map: CampaignGameMap, center: TilePoint, radius: number): TilePoint[] {
  const b = map.campaign.playBounds;
  const out: TilePoint[] = [];
  for (let dz = -radius; dz <= radius; dz++) {
    const tz = clampCoord(center.tz + dz, b.minTz, b.maxTz);
    for (let dx = -radius; dx <= radius; dx++) {
      const tx = clampCoord(center.tx + dx, b.minTx, b.maxTx);
      out.push({ tx, tz });
    }
  }
  return out;
}

// ============================================================================
// Rehearsal 1: Stalled Haulers (Temporary Bridge Warning + Mid-Change Restore / Fallback)
// ============================================================================

export type StalledHaulersMode = 'mid_change_restore' | 'full_close_fallback';

export interface StalledHaulersRehearsalReport {
  readonly mode: StalledHaulersMode;
  readonly passed: boolean;
  readonly validationValid: boolean;
  readonly warningFiredBeforeClosure: boolean;
  readonly haulerStalledSafelyOffClosingTiles: boolean;
  readonly midChangeRestoredCleanly: boolean;
  readonly fallbackDetourActivated: boolean;
  readonly pathVersionBeforeEvent: number;
  readonly pathVersionAfterEvent: number;
  readonly maxSingleTickDisplacement: number;
  readonly maxAllowedSingleTickStep: number;
  readonly teleportDetected: boolean;
  readonly doubleDamageDetected: boolean;
  readonly stalePathSteps: number;
  readonly deliveriesCompleted: number;
  readonly finalHaulerRouteUsed: 'primary' | 'fallback_return_route' | 'restored_primary';
  readonly stateHash: string;
}

export function runStalledHaulersRehearsal(
  mode: StalledHaulersMode = 'mid_change_restore',
  seed = 33901
): StalledHaulersRehearsalReport {
  const map = loadCampaignMap(NIGHT_PHARMACY_BASE_CAMPAIGN_SPEC, { seed, strict: true });
  const bridgeBand = collectCrossingBandTiles(map, 'runnel-ford', 1, 3);
  const c4Center = map.campaign.cells.C4.center;
  const d4Center = map.campaign.cells.D4.center;
  const c5Center = map.campaign.cells.C5.center;
  const d5Center = map.campaign.cells.D5.center;

  const bridgeFeature: AnyCampaignDynamicFeatureSpec = {
    id: 'runnel-timber-span',
    name: 'Runnel Temporary Timber Span',
    kind: 'temporary_bridge',
    coord: 'C4',
    initialState: 'open',
    tiles: bridgeBand.tiles,
    linkedCrossingIds: ['runnel-ford'],
    approachTiles: [c4Center, d4Center],
    warningLeadMs: 1500,
    warningVisualCue: 'span_strobe_deck_flash',
    warningAudioCueId: 'whistle_double_blast',
    collisionEffect: {
      activeClassPassability: GROUND_BLOCKED_HOVER_AIR_OPEN,
      activeWalkGridValue: 0,
      activeBuildGridValue: 0,
      activeBiomeOverride: BIOME.SEEP,
      warningSpeedMult: 0.85,
      hazardDps: 0,
      hazardKind: 'none',
    },
    reachableFallback: {
      id: 'south-arcology-bypass',
      name: 'South Arcology Apron Bypass (C4 -> C5 -> D5 -> D4)',
      kind: 'alternate_crossing',
      fromCoord: 'C4',
      toCoord: 'D4',
      fromTile: c4Center,
      toTile: d4Center,
      waypoints: [c4Center, c5Center, d5Center, d4Center],
      crossingIds: ['arcology-wing-link'],
      requiredClasses: ['infantry', 'wheeled', 'tracked', 'hover', 'amphibious', 'air'],
    },
  };

  const schedule: CampaignWorldScheduledEvent[] =
    mode === 'mid_change_restore'
      ? [
          {
            id: 'bridge-warn',
            atTick: 12,
            action: { kind: 'trigger_feature', featureId: 'runnel-timber-span', targetState: 'retracted_or_collapsed' },
          },
          {
            id: 'bridge-restore-mid-warning',
            atTick: 32,
            action: {
              kind: 'restore_feature_mid_change',
              featureId: 'runnel-timber-span',
              reason: 'winch_brake_reengaged',
            },
          },
        ]
      : [
          {
            id: 'bridge-warn',
            atTick: 12,
            action: { kind: 'trigger_feature', featureId: 'runnel-timber-span', targetState: 'retracted_or_collapsed' },
          },
        ];

  const speedTilesPerSec = 4.5;
  const config: CampaignWorldDynamicsConfig = {
    scenarioId: `rehearsal-stalled-haulers-${mode}`,
    features: [bridgeFeature],
    agents: [
      {
        id: 'hauler-alpha',
        name: 'Union Crane-Hauler Alpha',
        role: 'hauler',
        movementClass: 'wheeled',
        team: 0,
        startTile: c4Center,
        goalTile: d4Center,
        speedTilesPerSec,
        maxHp: 420,
        haltOnWarning: true,
        cargoIds: ['spillway-counterweight'],
      },
      {
        id: 'hauler-beta',
        name: 'Tread-Mule Escort Beta',
        role: 'hauler',
        movementClass: 'tracked',
        team: 0,
        startTile: { tx: c4Center.tx - 1, tz: c4Center.tz },
        goalTile: d4Center,
        speedTilesPerSec: 4.0,
        maxHp: 380,
        haltOnWarning: true,
      },
    ],
    cargo: [
      {
        id: 'spillway-counterweight',
        label: 'North Scale Counterweight Crate',
        kind: 'compulsory_cargo',
        carrierId: 'hauler-alpha',
        startTile: c4Center,
        targetDropTile: d4Center,
        documentedReturnTile: d4Center,
        documentedReturnRouteId: 'south-arcology-bypass',
        requiresFullRoad: true,
      },
    ],
    schedule,
    strictValidation: true,
  };

  const engine = new CampaignWorldDynamicsEngine(map, config);
  const pathVersionBeforeEvent = engine.pathVersion;

  const closingTileKeys = new Set(bridgeBand.tiles.map((t) => `${t.tx},${t.tz}`));
  let sawWarning = false;
  let sawClosure = false;
  let warningBeforeClosure = false;
  let haulerStalledSafely = false;

  for (let tick = 0; tick < 360; tick++) {
    engine.step(CAMPAIGN_SIM_DT);
    const feat = engine.getFeatureState('runnel-timber-span')!;
    const alpha = engine.getAgentState('hauler-alpha')!;

    if (feat.state === 'warning') {
      sawWarning = true;
      if (!sawClosure) warningBeforeClosure = true;
    }
    if (feat.state === 'retracted_or_collapsed') {
      sawClosure = true;
    }
    if (alpha.status === 'halted_for_warning' && !closingTileKeys.has(`${alpha.tx},${alpha.tz}`)) {
      haulerStalledSafely = true;
    }
    const beta = engine.getAgentState('hauler-beta')!;
    if (alpha.status === 'arrived' && beta.status === 'arrived') {
      break;
    }
  }

  const alphaFinal = engine.getAgentState('hauler-alpha')!;
  const betaFinal = engine.getAgentState('hauler-beta')!;
  const cargoFinal = engine.getCargoState('spillway-counterweight')!;
  const featFinal = engine.getFeatureState('runnel-timber-span')!;

  const maxAllowedStep = speedTilesPerSec * TILE_SIZE * CAMPAIGN_SIM_DT + 0.3;
  const maxObs = Math.max(alphaFinal.maxObservedStepDist, betaFinal.maxObservedStepDist);
  const teleportDetected = maxObs > maxAllowedStep;
  const doubleDamageDetected = engine.hasDuplicateDamageTicks();
  const stalePathSteps = alphaFinal.stalePathSteps + betaFinal.stalePathSteps;
  const deliveriesCompleted = cargoFinal.state === 'delivered' ? 1 : 0;
  const midChangeRestoredCleanly =
    mode === 'mid_change_restore' ? featFinal.midChangeRestoreCount === 1 && featFinal.state === 'restored' : true;
  const fallbackDetourActivated =
    mode === 'full_close_fallback'
      ? alphaFinal.routeUsed === 'fallback_return_route' && alphaFinal.rerouteCount >= 1
      : true;

  const passed =
    engine.validation.valid &&
    sawWarning &&
    warningBeforeClosure &&
    haulerStalledSafely &&
    midChangeRestoredCleanly &&
    fallbackDetourActivated &&
    engine.pathVersion > pathVersionBeforeEvent &&
    !teleportDetected &&
    !doubleDamageDetected &&
    stalePathSteps === 0 &&
    alphaFinal.status === 'arrived' &&
    betaFinal.status === 'arrived' &&
    deliveriesCompleted === 1;

  return {
    mode,
    passed,
    validationValid: engine.validation.valid,
    warningFiredBeforeClosure: sawWarning && warningBeforeClosure,
    haulerStalledSafelyOffClosingTiles: haulerStalledSafely,
    midChangeRestoredCleanly,
    fallbackDetourActivated,
    pathVersionBeforeEvent,
    pathVersionAfterEvent: engine.pathVersion,
    maxSingleTickDisplacement: Math.round(maxObs * 1000) / 1000,
    maxAllowedSingleTickStep: Math.round(maxAllowedStep * 1000) / 1000,
    teleportDetected,
    doubleDamageDetected,
    stalePathSteps,
    deliveriesCompleted,
    finalHaulerRouteUsed: alphaFinal.routeUsed,
    stateHash: engine.computeStateHash(),
  };
}

// ============================================================================
// Rehearsal 2: Weather Closing During an Airlift (Sunken Harbor, field-guide.md)
// ============================================================================

export interface WeatherClosingAirliftRehearsalReport {
  readonly passed: boolean;
  readonly validationValid: boolean;
  readonly warningFiredBeforeGrounding: boolean;
  readonly loadedFinalApproachCompletedSafely: boolean;
  readonly landedCooldownMs: number;
  readonly newDeparturePausedDuringGrounding: boolean;
  readonly groundFallbackAssigned: boolean;
  readonly resumedAfterWeatherCleared: boolean;
  readonly vehiclesBoarded: number;
  readonly coreBearersBoarded: number;
  readonly roadParcelsBoarded: number;
  readonly ineligibleBoardingAttemptsBlocked: number;
  readonly floodDifferentiatedClasses: boolean;
  readonly doubleDamageDetected: boolean;
  readonly stateHash: string;
}

export function runWeatherClosingAirliftRehearsal(seed = 33902): WeatherClosingAirliftRehearsalReport {
  const map = loadCampaignMap(FLOODED_HARBOR_CAMPAIGN_SPEC, { seed, strict: true });
  const padSouthTile = map.campaign.cells.B4.center;
  const padMidTile = map.campaign.cells.B3.center;
  const padNorthTile = map.campaign.cells.C2.center;
  const padFarTile = map.campaign.cells.E1.center;

  const shoalBand = collectCrossingBandTiles(map, 'pillar-shoal-ford', 1, 2);
  const floodFeature: AnyCampaignDynamicFeatureSpec = {
    id: 'harbor-surge-tide',
    name: 'Sunken Harbor Surge Tide',
    kind: 'flood_level',
    coord: 'B3',
    initialState: 'low',
    tiles: shoalBand.tiles,
    linkedCrossingIds: ['pillar-shoal-ford'],
    approachTiles: [padSouthTile, padMidTile],
    warningLeadMs: 1000,
    warningVisualCue: 'waterline_surge_foam',
    warningAudioCueId: 'amb_harbor_surge_horn',
    activeDurationMs: 2500,
    recedeDurationMs: 1000,
    collisionEffect: {
      activeClassPassability: FLOOD_PASSABILITY,
      activeWalkGridValue: 0,
      activeBuildGridValue: 0,
      activeBiomeOverride: BIOME.WATER,
      openBiomeOverride: BIOME.FORD,
      warningSpeedMult: 0.75,
      activeSpeedMult: 0.8,
      hazardDps: 0,
      hazardKind: 'flood_current',
      waterlineSteps: 3,
    },
    reachableFallback: {
      id: 'amphibious-harbor-channel',
      name: 'Open Harbor Water Amphibious & Hover Lane',
      kind: 'alternate_crossing',
      fromCoord: 'B4',
      toCoord: 'C2',
      fromTile: padSouthTile,
      toTile: padNorthTile,
      requiredClasses: ['amphibious', 'hover', 'air'],
    },
  };

  // Position lift-alpha already loaded & committed to final approach 8 world units from pad-north.
  const northWorldX = (padNorthTile.tx + 0.5) * TILE_SIZE;
  const northWorldZ = (padNorthTile.tz + 0.5) * TILE_SIZE;

  const config: CampaignWorldDynamicsConfig = {
    scenarioId: 'rehearsal-weather-closing-airlift',
    features: [floodFeature],
    weatherWindows: [
      {
        id: 'harbor-squall-front',
        name: 'Sunken Harbor Atmospheric Grounding Squall',
        warningLeadMs: 800,
        warningVisualCue: 'harbor_squall_sheet_rain',
        warningAudioCueId: 'amb_rain_metal',
        groundingDurationMs: 2400,
        clearingDurationMs: 600,
        windSpeedMult: 0.55,
        visibilityMult: 0.65,
        groundedPadIds: ['pad-south', 'pad-mid'],
        reachableFallback: {
          id: 'ground-pad-quay-chain',
          name: 'Floating Quay Intermediate Pad Ground Route',
          kind: 'ground_pad_chain',
          fromCoord: 'B4',
          toCoord: 'C2',
          fromTile: padSouthTile,
          toTile: padNorthTile,
          requiredClasses: ['infantry', 'hover', 'amphibious', 'air'],
        },
      },
    ],
    landingPads: [
      {
        id: 'pad-south',
        name: 'Near Ramp Staging Pad',
        coord: 'B4',
        tile: padSouthTile,
        groundFallbackCoord: 'B3',
        groundFallbackTile: padMidTile,
      },
      {
        id: 'pad-mid',
        name: 'Bridge Pillars Intermediate Pad',
        coord: 'B3',
        tile: padMidTile,
        groundFallbackCoord: 'C2',
        groundFallbackTile: padNorthTile,
      },
      { id: 'pad-north', name: 'Sluice Apron Landing Pad', coord: 'C2', tile: padNorthTile },
      { id: 'pad-far', name: 'Market Roofs Out-Of-Range Pad', coord: 'E1', tile: padFarTile },
    ],
    airliftFlights: [
      {
        id: 'lift-alpha',
        callsign: 'Aurelia Lift 01',
        team: 0,
        originPadId: 'pad-mid',
        destinationPadId: 'pad-north',
        x: northWorldX - 8.0,
        z: northWorldZ,
        speedUnitsPerSec: 6.0,
        initialPhase: 'final_approach',
        finalApproachRadiusUnits: 12.0,
        passengers: [
          { id: 'droid-1', name: 'Aurelia Ward Droid 1', category: 'droid', movementClass: 'infantry' },
          { id: 'droid-2', name: 'Aurelia Ward Droid 2', category: 'droid', movementClass: 'infantry' },
          { id: 'droid-3', name: 'Aurelia Ward Droid 3', category: 'droid', movementClass: 'infantry' },
        ],
      },
      {
        id: 'lift-beta',
        callsign: 'Aurelia Lift 02',
        team: 0,
        originPadId: 'pad-south',
        destinationPadId: 'pad-mid',
        speedUnitsPerSec: 12.0,
        initialPhase: 'staging',
        passengers: [],
      },
    ],
    schedule: [
      // Board 2 eligible droids onto lift-beta, then attempt disallowed boardings (vehicle, Core bearer, full-road parcel, 5th seat, out-of-range).
      {
        id: 'board-droid-4',
        atTick: 2,
        action: {
          kind: 'attempt_airlift_board',
          flightId: 'lift-beta',
          passenger: { id: 'droid-4', name: 'Quay Scout 4', category: 'droid', movementClass: 'infantry' },
        },
      },
      {
        id: 'board-droid-5',
        atTick: 3,
        action: {
          kind: 'attempt_airlift_board',
          flightId: 'lift-beta',
          passenger: { id: 'droid-5', name: 'Quay Scout 5', category: 'droid', movementClass: 'infantry' },
        },
      },
      {
        id: 'reject-vehicle-board',
        atTick: 4,
        action: {
          kind: 'attempt_airlift_board',
          flightId: 'lift-beta',
          passenger: { id: 'survey-truck', name: 'Shore Survey Cart', category: 'vehicle', movementClass: 'wheeled' },
        },
      },
      {
        id: 'reject-core-board',
        atTick: 5,
        action: {
          kind: 'attempt_airlift_board',
          flightId: 'lift-beta',
          passenger: {
            id: 'core-bearer',
            name: 'Original Bell Carrier',
            category: 'droid',
            movementClass: 'infantry',
            carriesCore: true,
            hasRelicId: 'original-bell',
          },
        },
      },
      {
        id: 'reject-road-parcel-board',
        atTick: 6,
        action: {
          kind: 'attempt_airlift_board',
          flightId: 'lift-beta',
          passenger: {
            id: 'heavy-parcel-droid',
            name: 'Full-Road Parcel Carrier',
            category: 'droid',
            movementClass: 'infantry',
            carriesFullRoadParcel: true,
          },
        },
      },
      {
        id: 'reject-out-of-range-launch',
        atTick: 7,
        action: { kind: 'request_airlift_launch', flightId: 'lift-beta', destinationPadId: 'pad-far' },
      },
      // Trigger weather closing while lift-alpha is in loaded final approach + surge tide.
      {
        id: 'trigger-squall',
        atTick: 8,
        action: { kind: 'trigger_weather', weatherWindowId: 'harbor-squall-front' },
      },
      {
        id: 'trigger-flood',
        atTick: 8,
        action: { kind: 'trigger_feature', featureId: 'harbor-surge-tide', targetState: 'flooded' },
      },
      // Request new departure for lift-beta during active grounding (tick 30 -> 1500ms, grounded since tick 24).
      {
        id: 'launch-beta-during-grounding',
        atTick: 30,
        action: { kind: 'request_airlift_launch', flightId: 'lift-beta', destinationPadId: 'pad-mid' },
      },
    ],
    strictValidation: true,
  };

  const engine = new CampaignWorldDynamicsEngine(map, config);
  let sawWeatherWarning = false;
  let sawGrounding = false;
  let warningBeforeGrounding = false;
  let floodDifferentiated = false;
  let landedCooldownMs = 0;

  for (let tick = 0; tick < 240; tick++) {
    engine.step(CAMPAIGN_SIM_DT);
    const weather = engine.getWeatherState();
    if (weather.phase === 'warning_squall') {
      sawWeatherWarning = true;
      if (!sawGrounding) warningBeforeGrounding = true;
    }
    if (weather.phase === 'grounded') {
      sawGrounding = true;
    }

    const tide = engine.getFeatureState('harbor-surge-tide')!;
    if (tide.state === 'flooded') {
      const sample = shoalBand.tiles[Math.floor(shoalBand.tiles.length / 2)];
      const groundBlocked =
        !engine.isTilePassableForClass(sample.tx, sample.tz, 'infantry') &&
        !engine.isTilePassableForClass(sample.tx, sample.tz, 'wheeled') &&
        !engine.isTilePassableForClass(sample.tx, sample.tz, 'tracked');
      const amphHoverAirOpen =
        engine.isTilePassableForClass(sample.tx, sample.tz, 'amphibious') &&
        engine.isTilePassableForClass(sample.tx, sample.tz, 'hover') &&
        engine.isTilePassableForClass(sample.tx, sample.tz, 'air');
      if (groundBlocked && amphHoverAirOpen) {
        floodDifferentiated = true;
      }
    }

    const alpha = engine.getAirliftState('lift-alpha')!;
    if (alpha.completedLifts === 1 && landedCooldownMs === 0) {
      landedCooldownMs = alpha.liftCooldownMs;
    }
    const beta = engine.getAirliftState('lift-beta')!;
    if (alpha.completedLifts === 1 && beta.completedLifts === 1 && weather.phase === 'clear') {
      break;
    }
  }

  const alphaFinal = engine.getAirliftState('lift-alpha')!;
  const betaFinal = engine.getAirliftState('lift-beta')!;
  const allBoardedPassengers = [...alphaFinal.passengers, ...betaFinal.passengers];
  const allUnloadedIds = new Set([...alphaFinal.unloadedPassengerIds, ...betaFinal.unloadedPassengerIds]);

  const vehiclesBoarded =
    allBoardedPassengers.filter((p) => p.category !== 'droid').length + (allUnloadedIds.has('survey-truck') ? 1 : 0);
  const coreBearersBoarded =
    allBoardedPassengers.filter((p) => p.carriesCore || p.hasRelicId != null).length +
    (allUnloadedIds.has('core-bearer') ? 1 : 0);
  const roadParcelsBoarded =
    allBoardedPassengers.filter((p) => p.carriesFullRoadParcel).length +
    (allUnloadedIds.has('heavy-parcel-droid') ? 1 : 0);

  const rejections = engine.getRejectedBoardings();
  const loadedFinalApproachCompletedSafely =
    alphaFinal.protectedFinalApproach &&
    alphaFinal.completedLifts === 1 &&
    alphaFinal.unloadedPassengerIds.length === 3 &&
    alphaFinal.unloadedPassengerIds.length <= DROPSHIP_CAPACITY;
  const newDeparturePausedDuringGrounding = betaFinal.groundedHoldCount >= 1;
  const groundFallbackAssigned = betaFinal.groundFallbackPadId !== null;
  const resumedAfterWeatherCleared =
    betaFinal.completedLifts === 1 &&
    betaFinal.unloadedPassengerIds.includes('droid-4') &&
    betaFinal.unloadedPassengerIds.includes('droid-5');

  const passed =
    engine.validation.valid &&
    sawWeatherWarning &&
    sawGrounding &&
    warningBeforeGrounding &&
    loadedFinalApproachCompletedSafely &&
    landedCooldownMs === DROPSHIP_COOLDOWN * 1000 &&
    newDeparturePausedDuringGrounding &&
    groundFallbackAssigned &&
    resumedAfterWeatherCleared &&
    vehiclesBoarded === 0 &&
    coreBearersBoarded === 0 &&
    roadParcelsBoarded === 0 &&
    rejections.length >= 4 &&
    floodDifferentiated &&
    !engine.hasDuplicateDamageTicks();

  return {
    passed,
    validationValid: engine.validation.valid,
    warningFiredBeforeGrounding: sawWeatherWarning && sawGrounding && warningBeforeGrounding,
    loadedFinalApproachCompletedSafely,
    landedCooldownMs,
    newDeparturePausedDuringGrounding,
    groundFallbackAssigned,
    resumedAfterWeatherCleared,
    vehiclesBoarded,
    coreBearersBoarded,
    roadParcelsBoarded,
    ineligibleBoardingAttemptsBlocked: rejections.length,
    floodDifferentiatedClasses: floodDifferentiated,
    doubleDamageDetected: engine.hasDuplicateDamageTicks(),
    stateHash: engine.computeStateHash(),
  };
}

// ============================================================================
// Rehearsal 3: Alternate Return Route with All Critical People Accounted For
// ============================================================================

export interface AlternateReturnRouteRehearsalReport {
  readonly passed: boolean;
  readonly validationValid: boolean;
  readonly gallerySealedAfterWarning: boolean;
  readonly shedOpenedAfterLatchWarning: boolean;
  readonly steamVentWarnedAndCleared: boolean;
  readonly droppedFreightSettledWalkably: boolean;
  readonly compulsoryCargoDeliveredViaFallback: boolean;
  readonly criticalManifest: CampaignCriticalManifestAudit;
  readonly allCriticalPeopleArrivedOnFallback: boolean;
  readonly teleportDetected: boolean;
  readonly doubleDamageDetected: boolean;
  readonly stalePathSteps: number;
  readonly stateHash: string;
}

export function runAlternateReturnRouteRehearsal(seed = 33903): AlternateReturnRouteRehearsalReport {
  const map = loadCampaignMap(NARROW_STREET_CAMPAIGN_SPEC, { seed, strict: true });

  const galleryBand = collectCrossingBandTiles(map, 'hinge-deck-north', 1, 3);
  const shedBand = collectCrossingBandTiles(map, 'salt-alley-baths', 1, 2);

  const d2Center = map.campaign.cells.D2.center;
  const c5Center = map.campaign.cells.C5.center;
  const d5Cell = map.campaign.cells.D5;
  const steamAnchor: TilePoint = { tx: d5Cell.rect.maxTx - 1, tz: d5Cell.rect.maxTz - 1 };
  const steamTiles = collectTilePatch(map, steamAnchor, 1);

  const shedFeature: AnyCampaignDynamicFeatureSpec = {
    id: 'salt-alley-shed',
    name: 'Cassette Baths Shuttered Shed Shortcut',
    kind: 'shed',
    coord: 'E4',
    initialState: 'closed',
    tiles: shedBand.tiles,
    linkedCrossingIds: ['salt-alley-baths'],
    approachTiles: shedBand.approachTiles,
    warningLeadMs: 600,
    warningVisualCue: 'shed_latch_rattle',
    warningAudioCueId: 'shop_sign_flip',
    collisionEffect: {
      activeClassPassability: SHED_CLOSED_PASSABILITY,
      openClassPassability: SHED_OPEN_INFANTRY_PASSABILITY,
      activeWalkGridValue: 0,
      activeBuildGridValue: 0,
      activeBiomeOverride: BIOME.CLIFF,
      openBiomeOverride: BIOME.CONCRETE,
      openInfantryOnlyOverride: 1,
      hazardDps: 0,
      hazardKind: 'none',
    },
    reachableFallback: {
      id: 'west-low-alley-walk',
      name: 'West Low Alley Pedestrian Fallback (D2 -> A2 -> A3 -> A4 -> A5 -> C5)',
      kind: 'detour_road',
      fromCoord: 'D2',
      toCoord: 'C5',
      fromTile: d2Center,
      toTile: c5Center,
      requiredClasses: ['infantry', 'hover', 'air'],
    },
  };

  const galleryFeature: AnyCampaignDynamicFeatureSpec = {
    id: 'hinge-deck-gallery',
    name: 'Hinge Deck Overhead Closing Gallery',
    kind: 'closing_gallery',
    coord: 'D3',
    initialState: 'open',
    tiles: galleryBand.tiles,
    linkedCrossingIds: ['hinge-deck-north'],
    approachTiles: galleryBand.approachTiles,
    warningLeadMs: 900,
    warningVisualCue: 'shutter_latch_motion',
    warningAudioCueId: 'gallery_shutter_bell',
    collisionEffect: {
      activeClassPassability: SEALED_GALLERY_PASSABILITY,
      activeWalkGridValue: 0,
      activeBuildGridValue: 0,
      activeBiomeOverride: BIOME.CLIFF,
      hazardDps: 0,
      hazardKind: 'shutter_crush',
    },
    reachableFallback: {
      id: 'east-salt-alley-return',
      name: 'East Salt Alley & Shed Return Route (D2 -> E2 -> E3 -> E4 -> E5 -> D5 -> C5)',
      kind: 'return_route',
      fromCoord: 'D2',
      toCoord: 'C5',
      fromTile: d2Center,
      toTile: c5Center,
      crossingIds: ['roof-tanks-link', 'rear-stair-north', 'rear-stair-south', 'salt-alley-baths', 'salt-alley-entry'],
      requiredClasses: ['infantry', 'hover', 'air'],
      unlockedByFeatureId: 'salt-alley-shed',
    },
  };

  const steamFeature: AnyCampaignDynamicFeatureSpec = {
    id: 'washhouse-steam-vent',
    name: 'Washhouse Exhaust Steam Vent',
    kind: 'steam_vent',
    coord: 'D5',
    initialState: 'dormant',
    tiles: steamTiles,
    approachTiles: [{ tx: d5Cell.center.tx, tz: d5Cell.center.tz }],
    warningLeadMs: 700,
    warningVisualCue: 'vent_pressure_plume',
    warningAudioCueId: 'steam_plume_hiss',
    activeDurationMs: 1400,
    collisionEffect: {
      activeClassPassability: STEAM_HAZARD_PASSABILITY,
      activeWalkGridValue: 1,
      activeBuildGridValue: 0,
      warningSpeedMult: 0.9,
      activeSpeedMult: 0.7,
      hazardDps: 24,
      hazardKind: 'steam_scald',
      hazardAffectedClasses: ['infantry', 'wheeled', 'tracked', 'hover', 'amphibious'],
    },
    reachableFallback: {
      id: 'south-curb-steam-bypass',
      name: 'South Curb Bypass Around Washhouse Vent',
      kind: 'detour_road',
      fromCoord: 'E5',
      toCoord: 'C5',
      fromTile: map.campaign.cells.E5.center,
      toTile: c5Center,
      requiredClasses: ['infantry', 'hover', 'air'],
    },
  };

  const speedTilesPerSec = 5.5;
  const config: CampaignWorldDynamicsConfig = {
    scenarioId: 'rehearsal-alternate-return-route',
    features: [shedFeature, galleryFeature, steamFeature],
    agents: [
      {
        id: 'person-dr-vey',
        name: 'Dr. Mara Vey',
        role: 'critical_person',
        movementClass: 'infantry',
        team: 0,
        startTile: d2Center,
        goalTile: c5Center,
        speedTilesPerSec,
        maxHp: 180,
        isCriticalPerson: true,
        publicLineFallbackTile: map.campaign.cells.E2.center,
      },
      {
        id: 'person-boy-rill',
        name: 'Delivery Frame Boy Rill',
        role: 'critical_person',
        movementClass: 'infantry',
        team: 0,
        startTile: { tx: d2Center.tx + 1, tz: d2Center.tz },
        goalTile: c5Center,
        speedTilesPerSec,
        maxHp: 150,
        isCriticalPerson: true,
        publicLineFallbackTile: map.campaign.cells.E2.center,
      },
      {
        id: 'person-clerk-orin',
        name: 'Dispatch Clerk Orin',
        role: 'critical_person',
        movementClass: 'infantry',
        team: 0,
        startTile: { tx: d2Center.tx, tz: d2Center.tz - 1 },
        goalTile: c5Center,
        speedTilesPerSec,
        maxHp: 160,
        isCriticalPerson: true,
        publicLineFallbackTile: map.campaign.cells.E2.center,
        cargoIds: ['sealed-medicine-manifest'],
      },
      {
        id: 'spare-courier',
        name: 'Spare Freight Runner',
        role: 'courier',
        movementClass: 'infantry',
        team: 0,
        startTile: { tx: d2Center.tx - 1, tz: d2Center.tz },
        goalTile: c5Center,
        speedTilesPerSec,
        maxHp: 120,
        cargoIds: ['spare-glass-crate'],
      },
    ],
    cargo: [
      {
        id: 'sealed-medicine-manifest',
        label: 'Saint Orra Sealed Medicine Manifest',
        kind: 'compulsory_cargo',
        carrierId: 'person-clerk-orin',
        startTile: { tx: d2Center.tx, tz: d2Center.tz - 1 },
        targetDropTile: c5Center,
        documentedReturnTile: c5Center,
        documentedReturnRouteId: 'east-salt-alley-return',
      },
      {
        id: 'spare-glass-crate',
        label: 'Ordinary Glass Bottle Crate',
        kind: 'ordinary_freight',
        carrierId: 'spare-courier',
        startTile: { tx: d2Center.tx - 1, tz: d2Center.tz },
        targetDropTile: c5Center,
      },
    ],
    schedule: [
      {
        id: 'open-east-shed',
        atTick: 2,
        action: { kind: 'trigger_feature', featureId: 'salt-alley-shed', targetState: 'open_passage' },
      },
      {
        id: 'seal-hinge-gallery',
        atTick: 4,
        action: { kind: 'trigger_feature', featureId: 'hinge-deck-gallery', targetState: 'sealed' },
      },
      {
        id: 'trigger-washhouse-steam',
        atTick: 10,
        action: { kind: 'trigger_feature', featureId: 'washhouse-steam-vent', targetState: 'active_hazard' },
      },
      {
        id: 'drop-ordinary-crate-under-pressure',
        atTick: 18,
        action: {
          kind: 'drop_cargo',
          cargoId: 'spare-glass-crate',
          reason: 'courier_disabled_near_shutter',
          disableCarrier: true,
        },
      },
    ],
    strictValidation: true,
  };

  const engine = new CampaignWorldDynamicsEngine(map, config);
  let sawGalleryWarn = false;
  let sawShedLatchWarn = false;
  let sawSteamWarn = false;
  let sawSteamActive = false;

  for (let tick = 0; tick < 600; tick++) {
    engine.step(CAMPAIGN_SIM_DT);
    if (engine.getFeatureState('hinge-deck-gallery')!.state === 'warning_shutter') sawGalleryWarn = true;
    if (engine.getFeatureState('salt-alley-shed')!.state === 'warning_latch') sawShedLatchWarn = true;
    const steamState = engine.getFeatureState('washhouse-steam-vent')!.state;
    if (steamState === 'warning_hiss') sawSteamWarn = true;
    if (steamState === 'active_hazard') sawSteamActive = true;

    const vey = engine.getAgentState('person-dr-vey')!;
    const rill = engine.getAgentState('person-boy-rill')!;
    const orin = engine.getAgentState('person-clerk-orin')!;
    if (
      vey.status === 'arrived' &&
      rill.status === 'arrived' &&
      orin.status === 'arrived' &&
      steamState === 'cleared'
    ) {
      break;
    }
  }

  const galleryFinal = engine.getFeatureState('hinge-deck-gallery')!;
  const shedFinal = engine.getFeatureState('salt-alley-shed')!;
  const steamFinal = engine.getFeatureState('washhouse-steam-vent')!;
  const manifest = engine.auditCriticalManifest();
  const compulsoryCargo = engine.getCargoState('sealed-medicine-manifest')!;
  const droppedCrate = engine.getCargoState('spare-glass-crate')!;

  const peopleStates = ['person-dr-vey', 'person-boy-rill', 'person-clerk-orin'].map((id) => engine.getAgentState(id)!);
  const allCriticalPeopleArrivedOnFallback = peopleStates.every(
    (p) => p.status === 'arrived' && p.routeUsed === 'fallback_return_route'
  );
  const maxAllowedStep = speedTilesPerSec * TILE_SIZE * CAMPAIGN_SIM_DT + 0.3;
  const maxObs = Math.max(...peopleStates.map((p) => p.maxObservedStepDist));
  const teleportDetected = maxObs > maxAllowedStep;
  const stalePathSteps = peopleStates.reduce((acc, p) => acc + p.stalePathSteps, 0);
  const doubleDamageDetected = engine.hasDuplicateDamageTicks();

  const gallerySealedAfterWarning = sawGalleryWarn && galleryFinal.state === 'sealed';
  const shedOpenedAfterLatchWarning = sawShedLatchWarn && shedFinal.state === 'open_passage';
  const steamVentWarnedAndCleared = sawSteamWarn && sawSteamActive && steamFinal.state === 'cleared';
  const droppedFreightSettledWalkably =
    droppedCrate.state === 'dropped_on_ground' &&
    engine.isTilePassableForClass(droppedCrate.tx, droppedCrate.tz, 'infantry');
  const compulsoryCargoDeliveredViaFallback = compulsoryCargo.state === 'delivered';

  const passed =
    engine.validation.valid &&
    gallerySealedAfterWarning &&
    shedOpenedAfterLatchWarning &&
    steamVentWarnedAndCleared &&
    droppedFreightSettledWalkably &&
    compulsoryCargoDeliveredViaFallback &&
    manifest.allCriticalPeopleAccounted &&
    manifest.totalCriticalPeople === 3 &&
    manifest.allCargoSafe &&
    allCriticalPeopleArrivedOnFallback &&
    !teleportDetected &&
    !doubleDamageDetected &&
    stalePathSteps === 0;

  return {
    passed,
    validationValid: engine.validation.valid,
    gallerySealedAfterWarning,
    shedOpenedAfterLatchWarning,
    steamVentWarnedAndCleared,
    droppedFreightSettledWalkably,
    compulsoryCargoDeliveredViaFallback,
    criticalManifest: manifest,
    allCriticalPeopleArrivedOnFallback,
    teleportDetected,
    doubleDamageDetected,
    stalePathSteps,
    stateHash: engine.computeStateHash(),
  };
}
