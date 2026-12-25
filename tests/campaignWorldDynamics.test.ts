import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { MAP_SIZE, TILE_SIZE } from '../src/engine/math.js';
import { createCampaignEventBus, isValidCampaignEventEnvelope } from '../src/game/campaign/events.js';
import {
  CampaignWorldDynamicsEngine,
  collectCrossingBandTiles,
  evaluateCampaignAirliftBoarding,
  runAlternateReturnRouteRehearsal,
  runStalledHaulersRehearsal,
  runWeatherClosingAirliftRehearsal,
  validateWorldDynamicsConfig,
  type AnyCampaignDynamicFeatureSpec,
  type CampaignWorldDynamicsConfig,
} from '../src/game/campaign/world/index.js';
import {
  FLOODED_HARBOR_CAMPAIGN_SPEC,
  NARROW_STREET_CAMPAIGN_SPEC,
  NIGHT_PHARMACY_BASE_CAMPAIGN_SPEC,
  loadCampaignMap,
} from '../src/game/map/campaign/index.js';
import { BIOME } from '../src/game/map/constants.js';
import { DROPSHIP_CAPACITY, DROPSHIP_COOLDOWN } from '../src/game/sim/airliftRules.js';

function tileIdx(tx: number, tz: number): number {
  return tz * MAP_SIZE + tx;
}

const BRIDGE_CLOSED_PASSABILITY = {
  infantry: false,
  wheeled: false,
  tracked: false,
  hover: true,
  amphibious: false,
  air: true,
} as const;

test('all 5 dynamic world feature classes enforce advance warnings, per-class collision updates, and validated fallbacks', () => {
  const map = loadCampaignMap(NIGHT_PHARMACY_BASE_CAMPAIGN_SPEC, { seed: 33910, strict: true });
  const bridgeBand = collectCrossingBandTiles(map, 'runnel-ford', 1, 2);
  const floodBand = collectCrossingBandTiles(map, 'pink-landing-ford', 1, 2);
  const galleryBand = collectCrossingBandTiles(map, 'bathhouse-link', 1, 2);
  const shedBand = collectCrossingBandTiles(map, 'blind-alley-cut', 1, 1);

  const b5Center = map.campaign.cells.B5.center;
  const steamTile = { tx: b5Center.tx + 2, tz: b5Center.tz };
  const bus = createCampaignEventBus({ scenarioId: 'all-five-features', commandId: 'ironbloom' });
  let cacheInvalidations = 0;

  const features: AnyCampaignDynamicFeatureSpec[] = [
    {
      id: 'feat-temp-bridge',
      name: 'Runnel Temporary Bridge',
      kind: 'temporary_bridge',
      coord: 'C4',
      initialState: 'open',
      tiles: bridgeBand.tiles,
      linkedCrossingIds: ['runnel-ford'],
      approachTiles: bridgeBand.approachTiles,
      warningLeadMs: 300,
      warningVisualCue: 'bridge_deck_amber_strobe',
      warningAudioCueId: 'whistle_double_blast',
      collisionEffect: {
        activeClassPassability: BRIDGE_CLOSED_PASSABILITY,
        activeWalkGridValue: 0,
        activeBuildGridValue: 0,
        activeBiomeOverride: BIOME.SEEP,
        hazardDps: 0,
        hazardKind: 'none',
      },
      reachableFallback: {
        id: 'fb-bridge-south',
        name: 'South Arcology Apron',
        kind: 'alternate_crossing',
        fromCoord: 'C4',
        toCoord: 'D4',
        requiredClasses: ['infantry', 'wheeled', 'tracked', 'hover', 'amphibious', 'air'],
      },
    },
    {
      id: 'feat-flood-level',
      name: 'Pink Landing Surge Flood',
      kind: 'flood_level',
      coord: 'C3',
      initialState: 'low',
      tiles: floodBand.tiles,
      linkedCrossingIds: ['pink-landing-ford'],
      approachTiles: floodBand.approachTiles,
      warningLeadMs: 250,
      warningVisualCue: 'spillway_waterline_foam',
      warningAudioCueId: 'spillway_siren',
      activeDurationMs: 400,
      recedeDurationMs: 300,
      collisionEffect: {
        activeClassPassability: {
          infantry: false,
          wheeled: false,
          tracked: false,
          hover: true,
          amphibious: true,
          air: true,
        },
        activeWalkGridValue: 0,
        activeBuildGridValue: 0,
        activeBiomeOverride: BIOME.WATER,
        openBiomeOverride: BIOME.FORD,
        warningSpeedMult: 0.75,
        hazardDps: 0,
        hazardKind: 'flood_current',
        waterlineSteps: 3,
      },
      reachableFallback: {
        id: 'fb-flood-east',
        name: 'East Pharmacy High Climb',
        kind: 'detour_road',
        fromCoord: 'C4',
        toCoord: 'C2',
        requiredClasses: ['infantry', 'wheeled', 'tracked', 'hover', 'amphibious', 'air'],
      },
    },
    {
      id: 'feat-steam-vent',
      name: 'Siphon Bay Geothermal Vent',
      kind: 'steam_vent',
      coord: 'B5',
      initialState: 'dormant',
      tiles: [steamTile],
      approachTiles: [b5Center],
      warningLeadMs: 200,
      warningVisualCue: 'vent_pressure_plume',
      warningAudioCueId: 'steam_hiss_warning',
      activeDurationMs: 350,
      collisionEffect: {
        activeClassPassability: {
          infantry: true,
          wheeled: true,
          tracked: true,
          hover: true,
          amphibious: true,
          air: true,
        },
        activeWalkGridValue: 1,
        activeBuildGridValue: 0,
        hazardDps: 40,
        hazardKind: 'steam_scald',
        hazardAffectedClasses: ['infantry', 'wheeled', 'tracked', 'hover', 'amphibious'],
      },
      reachableFallback: {
        id: 'fb-steam-bypass',
        name: 'West Curb Bypass',
        kind: 'detour_road',
        fromCoord: 'C5',
        toCoord: 'B4',
        requiredClasses: ['infantry', 'wheeled', 'tracked'],
      },
    },
    {
      id: 'feat-closing-gallery',
      name: 'Bathhouse Overhead Gallery',
      kind: 'closing_gallery',
      coord: 'D2',
      initialState: 'open',
      tiles: galleryBand.tiles,
      linkedCrossingIds: ['bathhouse-link'],
      approachTiles: galleryBand.approachTiles,
      warningLeadMs: 250,
      warningVisualCue: 'shutter_latch_descent',
      warningAudioCueId: 'gallery_klaxon',
      collisionEffect: {
        activeClassPassability: {
          infantry: false,
          wheeled: false,
          tracked: false,
          hover: false,
          amphibious: false,
          air: false,
        },
        activeWalkGridValue: 0,
        activeBuildGridValue: 0,
        activeBiomeOverride: BIOME.CLIFF,
        hazardDps: 0,
        hazardKind: 'shutter_crush',
      },
      reachableFallback: {
        id: 'fb-gallery-south',
        name: 'Lower Courtyard Link',
        kind: 'return_route',
        fromCoord: 'E2',
        toCoord: 'D2',
        requiredClasses: ['infantry', 'wheeled', 'tracked'],
      },
    },
    {
      id: 'feat-shed',
      name: 'Blind Alley Shuttered Shed',
      kind: 'shed',
      coord: 'B2',
      initialState: 'closed',
      tiles: shedBand.tiles,
      linkedCrossingIds: ['blind-alley-cut'],
      approachTiles: shedBand.approachTiles,
      warningLeadMs: 200,
      warningVisualCue: 'shed_latch_rattle',
      warningAudioCueId: 'shop_sign_flip',
      collisionEffect: {
        activeClassPassability: {
          infantry: false,
          wheeled: false,
          tracked: false,
          hover: false,
          amphibious: false,
          air: true,
        },
        openClassPassability: {
          infantry: true,
          wheeled: false,
          tracked: false,
          hover: true,
          amphibious: false,
          air: true,
        },
        activeWalkGridValue: 0,
        activeBuildGridValue: 0,
        activeBiomeOverride: BIOME.CLIFF,
        openBiomeOverride: BIOME.CONCRETE,
        openInfantryOnlyOverride: 1,
        hazardDps: 0,
        hazardKind: 'none',
      },
      reachableFallback: {
        id: 'fb-shed-east',
        name: 'Runnel Main Avenue',
        kind: 'detour_road',
        fromCoord: 'B3',
        toCoord: 'C2',
        requiredClasses: ['infantry', 'hover', 'air'],
      },
    },
  ];

  const engine = new CampaignWorldDynamicsEngine(map, {
    scenarioId: 'all-five-features',
    features,
    agents: [
      {
        id: 'steam-probe-infantry',
        name: 'Vent Probe Infantry',
        role: 'scout',
        movementClass: 'infantry',
        team: 0,
        startTile: steamTile,
        goalTile: steamTile,
        speedTilesPerSec: 0.1,
        maxHp: 200,
      },
      {
        id: 'steam-probe-air',
        name: 'Vent Probe Drone',
        role: 'scout',
        movementClass: 'air',
        team: 0,
        startTile: steamTile,
        goalTile: steamTile,
        speedTilesPerSec: 0.1,
        maxHp: 200,
      },
    ],
    eventBus: bus,
    pathfinder: {
      invalidateReachabilityCache: () => {
        cacheInvalidations += 1;
      },
    },
    strictValidation: true,
  });

  assert.equal(engine.validation.valid, true);
  assert.ok(engine.validation.fallbackChecks.length >= 15);

  // 1. Shed starts closed; triggering open_passage enters warning_latch BEFORE walkGrid flips.
  const shedSample = shedBand.tiles[Math.floor(shedBand.tiles.length / 2)];
  assert.equal(map.walkGrid[tileIdx(shedSample.tx, shedSample.tz)], 0);
  assert.equal(engine.isTilePassableForClass(shedSample.tx, shedSample.tz, 'infantry'), false);
  const shedTerrain = map.biomes[tileIdx(shedSample.tx, shedSample.tz)];
  const announced = cacheInvalidations;
  engine.triggerFeatureTransition('feat-shed', 'open_passage');
  assert.equal(engine.getFeatureState('feat-shed')?.state, 'warning_latch');
  // Only the terrain type changes here. Remembered routes depend on it, so the pathfinder must hear of it.
  assert.notEqual(map.biomes[tileIdx(shedSample.tx, shedSample.tz)], shedTerrain);
  assert.ok(cacheInvalidations > announced, 'a change of terrain type alone was not announced');
  assert.equal(map.walkGrid[tileIdx(shedSample.tx, shedSample.tz)], 0, 'Shed must stay closed during latch warning');
  engine.stepTicks(4); // 200 ms -> commits open_passage
  assert.equal(engine.getFeatureState('feat-shed')?.state, 'open_passage');
  assert.equal(map.walkGrid[tileIdx(shedSample.tx, shedSample.tz)], 1);
  assert.equal(engine.isTilePassableForClass(shedSample.tx, shedSample.tz, 'infantry'), true);
  assert.equal(engine.isTilePassableForClass(shedSample.tx, shedSample.tz, 'wheeled'), false);

  // Seal shed -> warning_latch preserves open state until latch completes.
  engine.triggerFeatureTransition('feat-shed', 'sealed');
  assert.equal(engine.getFeatureState('feat-shed')?.state, 'warning_latch');
  assert.equal(map.walkGrid[tileIdx(shedSample.tx, shedSample.tz)], 1, 'Shed stays open during closing latch warning');
  engine.stepTicks(4);
  assert.equal(engine.getFeatureState('feat-shed')?.state, 'sealed');
  assert.equal(map.walkGrid[tileIdx(shedSample.tx, shedSample.tz)], 0);

  // 2. Temporary bridge: open -> warning -> retracted_or_collapsed -> restored.
  const bridgeSample = bridgeBand.tiles[Math.floor(bridgeBand.tiles.length / 2)];
  const vBeforeBridge = engine.pathVersion;
  engine.triggerFeatureTransition('feat-temp-bridge', 'retracted_or_collapsed');
  assert.equal(engine.getFeatureState('feat-temp-bridge')?.state, 'warning');
  assert.equal(map.walkGrid[tileIdx(bridgeSample.tx, bridgeSample.tz)], 1, 'Bridge must stay open during warning');
  engine.stepTicks(6); // 300 ms
  assert.equal(engine.getFeatureState('feat-temp-bridge')?.state, 'retracted_or_collapsed');
  assert.equal(map.walkGrid[tileIdx(bridgeSample.tx, bridgeSample.tz)], 0);
  assert.equal(engine.isTilePassableForClass(bridgeSample.tx, bridgeSample.tz, 'wheeled'), false);
  assert.equal(engine.isTilePassableForClass(bridgeSample.tx, bridgeSample.tz, 'hover'), true);
  assert.ok(engine.pathVersion > vBeforeBridge);

  // 3. Flood level: low -> warning_rising -> flooded -> receding -> low; amphibious/hover/air stay passable!
  const floodSample = floodBand.tiles[Math.floor(floodBand.tiles.length / 2)];
  engine.triggerFeatureTransition('feat-flood-level', 'flooded');
  assert.equal(engine.getFeatureState('feat-flood-level')?.state, 'warning_rising');
  assert.equal(engine.getTileSpeedMult(floodSample.tx, floodSample.tz), 0.75);
  engine.stepTicks(5); // 250 ms -> flooded
  assert.equal(engine.getFeatureState('feat-flood-level')?.state, 'flooded');
  assert.equal(engine.getFeatureState('feat-flood-level')?.waterlineStep, 3);
  assert.equal(engine.isTilePassableForClass(floodSample.tx, floodSample.tz, 'infantry'), false);
  assert.equal(engine.isTilePassableForClass(floodSample.tx, floodSample.tz, 'wheeled'), false);
  assert.equal(engine.isTilePassableForClass(floodSample.tx, floodSample.tz, 'tracked'), false);
  assert.equal(engine.isTilePassableForClass(floodSample.tx, floodSample.tz, 'amphibious'), true);
  assert.equal(engine.isTilePassableForClass(floodSample.tx, floodSample.tz, 'hover'), true);
  assert.equal(engine.isTilePassableForClass(floodSample.tx, floodSample.tz, 'air'), true);
  engine.stepTicks(8); // 400 ms active -> receding
  assert.equal(engine.getFeatureState('feat-flood-level')?.state, 'receding');
  engine.stepTicks(6); // 300 ms receding -> low
  assert.equal(engine.getFeatureState('feat-flood-level')?.state, 'low');
  assert.equal(engine.isTilePassableForClass(floodSample.tx, floodSample.tz, 'wheeled'), true);

  // 4. Steam vent: zero damage during warning_hiss, idempotent per-tick damage during active_hazard, air immune.
  const hpBeforeWarn = engine.getAgentState('steam-probe-infantry')!.hp;
  engine.triggerFeatureTransition('feat-steam-vent', 'active_hazard');
  assert.equal(engine.getFeatureState('feat-steam-vent')?.state, 'warning_hiss');
  engine.stepTicks(3); // Still inside 200ms warning
  assert.equal(engine.getAgentState('steam-probe-infantry')!.hp, hpBeforeWarn, 'Zero damage during warning_hiss');
  engine.stepTicks(4); // Enters active_hazard and ticks inside steam
  assert.equal(engine.getFeatureState('feat-steam-vent')?.state, 'active_hazard');
  assert.ok(engine.getAgentState('steam-probe-infantry')!.hp < hpBeforeWarn, 'Ground unit takes steam damage');
  assert.equal(engine.getAgentState('steam-probe-air')!.hp, 200, 'Air unit unaffected by ground steam');
  assert.equal(engine.hasDuplicateDamageTicks(), false, 'Zero duplicate damage ticks');
  engine.stepTicks(8); // Active duration finishes -> cleared
  assert.equal(engine.getFeatureState('feat-steam-vent')?.state, 'cleared');

  // 5. Closing gallery: open -> warning_shutter -> sealed -> reopened.
  const gallerySample = galleryBand.tiles[Math.floor(galleryBand.tiles.length / 2)];
  engine.triggerFeatureTransition('feat-closing-gallery', 'sealed');
  assert.equal(engine.getFeatureState('feat-closing-gallery')?.state, 'warning_shutter');
  assert.equal(engine.isTilePassableForClass(gallerySample.tx, gallerySample.tz, 'infantry'), true);
  engine.stepTicks(5);
  assert.equal(engine.getFeatureState('feat-closing-gallery')?.state, 'sealed');
  assert.equal(engine.isTilePassableForClass(gallerySample.tx, gallerySample.tz, 'infantry'), false);
  assert.equal(engine.isTilePassableForClass(gallerySample.tx, gallerySample.tz, 'air'), false);
  engine.restoreFeatureMidChange('feat-closing-gallery', 'emergency_override');
  assert.equal(engine.getFeatureState('feat-closing-gallery')?.state, 'reopened');
  assert.equal(engine.isTilePassableForClass(gallerySample.tx, gallerySample.tz, 'infantry'), true);

  assert.ok(cacheInvalidations >= 6, 'Expected pathfinder reachability cache invalidations on collision changes');
  const busHistory = bus.getHistory();
  assert.ok(busHistory.length >= 4, 'Expected scripted route/hazard events published on CampaignEventBus');
  for (const ev of busHistory) {
    assert.equal(isValidCampaignEventEnvelope(ev), true);
  }
});

test('validator rejects missing warnings, empty cues, and unreachable fallback routes', () => {
  const map = loadCampaignMap(NARROW_STREET_CAMPAIGN_SPEC, { seed: 33911, strict: true });
  const hingeBand = collectCrossingBandTiles(map, 'hinge-deck-north', 1, 3);

  const badConfig: CampaignWorldDynamicsConfig = {
    scenarioId: 'invalid-dynamics',
    features: [
      {
        id: 'bad-bridge',
        name: 'Unwarned Bridge With Unreachable Wheeled Fallback',
        kind: 'temporary_bridge',
        coord: 'D3',
        initialState: 'open',
        tiles: hingeBand.tiles,
        approachTiles: hingeBand.approachTiles,
        warningLeadMs: 0,
        warningVisualCue: '',
        warningAudioCueId: '',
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
          hazardDps: 0,
          hazardKind: 'none',
        },
        reachableFallback: {
          id: 'impossible-wheeled-alley',
          name: 'Pedestrian-only side alley (unreachable for wheeled)',
          kind: 'alternate_crossing',
          fromCoord: 'D4',
          toCoord: 'D2',
          requiredClasses: ['wheeled'],
        },
      },
    ],
  };

  const result = validateWorldDynamicsConfig(map, badConfig);
  assert.equal(result.valid, false);
  const codes = new Set(result.issues.map((i) => i.code));
  assert.ok(codes.has('INVALID_WARNING_LEAD'));
  assert.ok(codes.has('MISSING_WARNING_CUE'));
  assert.ok(codes.has('UNREACHABLE_FALLBACK_ROUTE'));

  assert.throws(
    () => new CampaignWorldDynamicsEngine(map, { ...badConfig, strictValidation: true }),
    /Invalid world dynamics config/
  );
});

test('mid-change restore and checkpoint rollback preserve exact positions, bump pathVersion, and prevent double damage or trapped cargo', () => {
  const map = loadCampaignMap(NIGHT_PHARMACY_BASE_CAMPAIGN_SPEC, { seed: 33912, strict: true });
  const bridgeBand = collectCrossingBandTiles(map, 'runnel-ford', 1, 3);
  const c4 = map.campaign.cells.C4.center;
  const d4 = map.campaign.cells.D4.center;
  const midBridgeTile = bridgeBand.tiles[Math.floor(bridgeBand.tiles.length / 2)];
  const baseWalkBefore = map.walkGrid[tileIdx(midBridgeTile.tx, midBridgeTile.tz)];

  const engine = new CampaignWorldDynamicsEngine(map, {
    scenarioId: 'mid-change-restore-and-checkpoint',
    features: [
      {
        id: 'mid-bridge',
        name: 'Mid-Change Span',
        kind: 'temporary_bridge',
        coord: 'C4',
        initialState: 'open',
        tiles: bridgeBand.tiles,
        linkedCrossingIds: ['runnel-ford'],
        approachTiles: [c4, d4],
        warningLeadMs: 1200,
        warningVisualCue: 'deck_warning_lights',
        warningAudioCueId: 'whistle_warning',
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
          hazardDps: 30,
          hazardKind: 'seep_burn',
        },
        reachableFallback: {
          id: 'south-apron-detour',
          name: 'South Apron Detour',
          kind: 'alternate_crossing',
          fromCoord: 'C4',
          toCoord: 'D4',
          requiredClasses: ['infantry', 'wheeled', 'tracked'],
        },
      },
    ],
    agents: [
      {
        id: 'convoy-1',
        name: 'Convoy Hauler 1',
        role: 'hauler',
        movementClass: 'wheeled',
        team: 0,
        startTile: c4,
        goalTile: d4,
        speedTilesPerSec: 4.0,
        maxHp: 300,
        haltOnWarning: true,
        cargoIds: ['parcel-ordinary'],
      },
    ],
    cargo: [
      {
        id: 'parcel-ordinary',
        label: 'Ordinary Spare Bearings',
        kind: 'ordinary_freight',
        carrierId: 'convoy-1',
        startTile: c4,
        targetDropTile: d4,
      },
    ],
    strictValidation: true,
  });

  // Save clean checkpoint before trigger.
  engine.stepTicks(5);
  engine.saveCheckpoint('pre-warning');
  const savedAgent = engine.getAgentState('convoy-1')!;

  // Trigger warning, step halfway through, then restore mid-change!
  engine.triggerFeatureTransition('mid-bridge', 'retracted_or_collapsed');
  engine.stepTicks(10);
  const posBeforeRestore = engine.getAgentState('convoy-1')!;
  const versionBeforeRestore = engine.pathVersion;
  const damageCountBeforeRestore = engine.getDamageLog().length;

  assert.equal(engine.restoreFeatureMidChange('mid-bridge', 'operator_abort'), true);

  const posAfterRestore = engine.getAgentState('convoy-1')!;
  assert.equal(posAfterRestore.x, posBeforeRestore.x, 'Mid-change restore must not teleport x');
  assert.equal(posAfterRestore.z, posBeforeRestore.z, 'Mid-change restore must not teleport z');
  assert.ok(engine.pathVersion > versionBeforeRestore, 'Mid-change restore must bump pathVersion');
  assert.equal(posAfterRestore.pathVersion, engine.pathVersion, 'Agent path must refresh immediately on restore');
  assert.equal(engine.getDamageLog().length, damageCountBeforeRestore, 'Mid-change restore must inflict zero damage');
  assert.equal(
    map.walkGrid[tileIdx(midBridgeTile.tx, midBridgeTile.tz)],
    baseWalkBefore,
    'Mid-change restore must revert walkGrid cleanly'
  );

  // Now drop cargo, close bridge completely, verify cargo stays on valid walkable tile (never trapped!).
  engine.dropCargo('parcel-ordinary', 'manual_drop', false);
  engine.triggerFeatureTransition('mid-bridge', 'retracted_or_collapsed');
  engine.stepTicks(30); // Bridge collapses after 1200ms
  assert.equal(engine.getFeatureState('mid-bridge')?.state, 'retracted_or_collapsed');
  const dropped = engine.getCargoState('parcel-ordinary')!;
  assert.equal(engine.isTilePassableForClass(dropped.tx, dropped.tz, 'infantry'), true);

  // Restore checkpoint -> reverts map collision, bumps pathVersion, restores exact saved agent coords.
  const versionBeforeCp = engine.pathVersion;
  assert.equal(engine.restoreCheckpoint('pre-warning'), true);
  assert.ok(engine.pathVersion > versionBeforeCp, 'Checkpoint restore must bump pathVersion');
  assert.equal(engine.getFeatureState('mid-bridge')?.state, 'open');
  assert.equal(map.walkGrid[tileIdx(midBridgeTile.tx, midBridgeTile.tz)], baseWalkBefore);
  const restoredAgent = engine.getAgentState('convoy-1')!;
  assert.equal(restoredAgent.x, savedAgent.x);
  assert.equal(restoredAgent.z, savedAgent.z);
  assert.equal(engine.hasDuplicateDamageTicks(), false);
  assert.equal(restoredAgent.stalePathSteps, 0);
});

test('airlift boarding enforces DROPSHIP_CAPACITY (4), cooldown, and rejects vehicles, Core bearers, and full-road parcels', () => {
  const flight = {
    phase: 'staging' as const,
    passengers: [
      { id: 'd1', name: 'D1', category: 'droid' as const, movementClass: 'infantry' as const },
      { id: 'd2', name: 'D2', category: 'droid' as const, movementClass: 'infantry' as const },
      { id: 'd3', name: 'D3', category: 'droid' as const, movementClass: 'infantry' as const },
    ],
    liftCooldownMs: 0,
  };
  const droid = { id: 'd4', name: 'D4', category: 'droid' as const, movementClass: 'infantry' as const };
  assert.equal(evaluateCampaignAirliftBoarding(droid, flight, 'clear').allowed, true);
  assert.equal(
    evaluateCampaignAirliftBoarding(
      { id: 'd5', name: 'D5', category: 'droid', movementClass: 'infantry' },
      { ...flight, passengers: [...flight.passengers, droid] },
      'clear'
    ).reason,
    'capacity_full'
  );
  assert.equal(DROPSHIP_CAPACITY, 4);
  assert.equal(
    evaluateCampaignAirliftBoarding(droid, { ...flight, liftCooldownMs: 5000 }, 'clear').reason,
    'airlift_cooldown_active'
  );
  assert.equal(evaluateCampaignAirliftBoarding(droid, flight, 'grounded').reason, 'atmospheric_grounding_active');
  assert.equal(
    evaluateCampaignAirliftBoarding(
      { id: 'v1', name: 'Tank', category: 'vehicle', movementClass: 'tracked' },
      flight,
      'clear'
    ).reason,
    'vehicle_or_non_droid_ineligible'
  );
  assert.equal(
    evaluateCampaignAirliftBoarding({ ...droid, carriesCore: true }, flight, 'clear').reason,
    'core_bearer_ineligible'
  );
  assert.equal(
    evaluateCampaignAirliftBoarding({ ...droid, carriesFullRoadParcel: true }, flight, 'clear').reason,
    'full_road_parcel_ineligible'
  );
});

test('Rehearsal 1: stalled haulers halt off warning span, survive mid-change restore and fallback detour without teleports or stale paths', () => {
  const restoredRunA = runStalledHaulersRehearsal('mid_change_restore', 33901);
  const restoredRunB = runStalledHaulersRehearsal('mid_change_restore', 33901);
  assert.equal(restoredRunA.passed, true, JSON.stringify(restoredRunA));
  assert.equal(restoredRunA.warningFiredBeforeClosure, true);
  assert.equal(restoredRunA.haulerStalledSafelyOffClosingTiles, true);
  assert.equal(restoredRunA.midChangeRestoredCleanly, true);
  assert.equal(restoredRunA.finalHaulerRouteUsed, 'restored_primary');
  assert.equal(restoredRunA.teleportDetected, false);
  assert.equal(restoredRunA.doubleDamageDetected, false);
  assert.equal(restoredRunA.stalePathSteps, 0);
  assert.equal(restoredRunA.deliveriesCompleted, 1);
  assert.ok(restoredRunA.pathVersionAfterEvent > restoredRunA.pathVersionBeforeEvent);
  assert.equal(restoredRunA.stateHash, restoredRunB.stateHash, 'Rehearsal 1 mid_change_restore must be deterministic');

  const fallbackRun = runStalledHaulersRehearsal('full_close_fallback', 33901);
  assert.equal(fallbackRun.passed, true, JSON.stringify(fallbackRun));
  assert.equal(fallbackRun.fallbackDetourActivated, true);
  assert.equal(fallbackRun.finalHaulerRouteUsed, 'fallback_return_route');
  assert.equal(fallbackRun.teleportDetected, false);
  assert.equal(fallbackRun.doubleDamageDetected, false);
  assert.equal(fallbackRun.stalePathSteps, 0);
  assert.equal(fallbackRun.deliveriesCompleted, 1);
});

test('Rehearsal 2: weather closing during airlift protects loaded final approach, pauses new lifts, and rejects ineligible passengers', () => {
  const runA = runWeatherClosingAirliftRehearsal(33902);
  const runB = runWeatherClosingAirliftRehearsal(33902);

  assert.equal(runA.passed, true, JSON.stringify(runA));
  assert.equal(runA.validationValid, true);
  assert.equal(runA.warningFiredBeforeGrounding, true);
  assert.equal(runA.loadedFinalApproachCompletedSafely, true);
  assert.equal(runA.landedCooldownMs, DROPSHIP_COOLDOWN * 1000);
  assert.equal(runA.newDeparturePausedDuringGrounding, true);
  assert.equal(runA.groundFallbackAssigned, true);
  assert.equal(runA.resumedAfterWeatherCleared, true);
  assert.equal(runA.vehiclesBoarded, 0);
  assert.equal(runA.coreBearersBoarded, 0);
  assert.equal(runA.roadParcelsBoarded, 0);
  assert.ok(runA.ineligibleBoardingAttemptsBlocked >= 4);
  assert.equal(runA.floodDifferentiatedClasses, true);
  assert.equal(runA.doubleDamageDetected, false);
  assert.equal(runA.stateHash, runB.stateHash, 'Rehearsal 2 must be deterministic');
});

test('Rehearsal 3: alternate return route after gallery seals accounts for 100% of critical people and cargo', () => {
  const runA = runAlternateReturnRouteRehearsal(33903);
  const runB = runAlternateReturnRouteRehearsal(33903);

  assert.equal(runA.passed, true, JSON.stringify(runA));
  assert.equal(runA.validationValid, true);
  assert.equal(runA.gallerySealedAfterWarning, true);
  assert.equal(runA.shedOpenedAfterLatchWarning, true);
  assert.equal(runA.steamVentWarnedAndCleared, true);
  assert.equal(runA.droppedFreightSettledWalkably, true);
  assert.equal(runA.compulsoryCargoDeliveredViaFallback, true);
  assert.equal(runA.criticalManifest.totalCriticalPeople, 3);
  assert.equal(runA.criticalManifest.accountedCriticalPeople, 3);
  assert.deepEqual(runA.criticalManifest.missingCriticalPersonIds, []);
  assert.equal(runA.criticalManifest.allCriticalPeopleAccounted, true);
  assert.deepEqual(runA.criticalManifest.stuckCargoIds, []);
  assert.equal(runA.criticalManifest.allCargoSafe, true);
  assert.equal(runA.allCriticalPeopleArrivedOnFallback, true);
  assert.equal(runA.teleportDetected, false);
  assert.equal(runA.doubleDamageDetected, false);
  assert.equal(runA.stalePathSteps, 0);
  assert.equal(runA.stateHash, runB.stateHash, 'Rehearsal 3 must be deterministic');

  // Sanity check that loaded harbor map still validates independently when unused.
  const harbor = loadCampaignMap(FLOODED_HARBOR_CAMPAIGN_SPEC, { seed: 33904, strict: true });
  assert.ok(harbor.campaign.playBounds.widthTiles * TILE_SIZE > 0);
});

test('vehicle already on a closing bridge smoothly clears to same-side approach and blocked compulsory drop routes to documented return', () => {
  const map = loadCampaignMap(NIGHT_PHARMACY_BASE_CAMPAIGN_SPEC, { seed: 33920, strict: true });
  const bridgeBand = collectCrossingBandTiles(map, 'runnel-ford', 1, 2);
  const midTile = bridgeBand.tiles[Math.floor(bridgeBand.tiles.length / 2)];
  const westApproach = bridgeBand.approachTiles[0];
  const eastApproach = bridgeBand.approachTiles[1];
  const returnBay = map.campaign.cells.C5.center;

  const engine = new CampaignWorldDynamicsEngine(map, {
    scenarioId: 'on-span-retreat-and-compulsory-return',
    features: [
      {
        id: 'span-under-wheels',
        name: 'Timber Span Under Wheels',
        kind: 'temporary_bridge',
        coord: 'C4',
        initialState: 'open',
        tiles: bridgeBand.tiles,
        linkedCrossingIds: ['runnel-ford'],
        approachTiles: [westApproach, eastApproach],
        warningLeadMs: 1200,
        warningVisualCue: 'bridge_deck_flash',
        warningAudioCueId: 'whistle_warning',
        collisionEffect: {
          activeClassPassability: BRIDGE_CLOSED_PASSABILITY,
          activeWalkGridValue: 0,
          activeBuildGridValue: 0,
          activeBiomeOverride: BIOME.SEEP,
          hazardDps: 0,
          hazardKind: 'none',
        },
        reachableFallback: {
          id: 'return-to-c5',
          name: 'Documented Return Route to Arcology Bay',
          kind: 'return_route',
          fromCoord: 'C4',
          toCoord: 'C5',
          toTile: returnBay,
          requiredClasses: ['infantry', 'wheeled', 'tracked'],
        },
      },
    ],
    agents: [
      {
        id: 'mid-span-hauler',
        name: 'Mid-Span Hauler',
        role: 'hauler',
        movementClass: 'wheeled',
        team: 0,
        startTile: midTile,
        goalTile: eastApproach,
        speedTilesPerSec: 4.5,
        maxHp: 300,
        haltOnWarning: true,
      },
    ],
    cargo: [
      {
        id: 'compulsory-seal-box',
        label: 'Compulsory Drop Box',
        kind: 'compulsory_cargo',
        carrierId: null,
        startTile: westApproach,
        targetDropTile: midTile,
        documentedReturnTile: returnBay,
        documentedReturnRouteId: 'return-to-c5',
      },
    ],
    strictValidation: true,
  });

  // Trigger bridge closure while hauler is literally ON midTile, then run until closure completes.
  engine.triggerFeatureTransition('span-under-wheels', 'retracted_or_collapsed');
  engine.stepTicks(35);

  const hauler = engine.getAgentState('mid-span-hauler')!;
  const cargo = engine.getCargoState('compulsory-seal-box')!;
  const maxAllowed = 4.5 * TILE_SIZE * 0.05 + 0.3;

  assert.equal(engine.getFeatureState('span-under-wheels')?.state, 'retracted_or_collapsed');
  assert.ok(hauler.maxObservedStepDist <= maxAllowed, `Unexpected teleport step: ${hauler.maxObservedStepDist}`);
  assert.equal(engine.isTilePassableForClass(hauler.tx, hauler.tz, 'wheeled'), true, 'Hauler must rest on open tile');
  assert.equal(hauler.stalePathSteps, 0);
  assert.equal(cargo.state, 'rerouted_return', 'Blocked compulsory drop must route to documented return route');
  assert.equal(cargo.returnRouteId, 'return-to-c5');
  assert.deepEqual(cargo.assignedReturnTile, returnBay);
  assert.ok(engine.getEvents().some((e) => e.kind === 'cargo.rerouted_return'));
});
