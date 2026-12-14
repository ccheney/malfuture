import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import {
  CampaignConvoyDirector,
  buildPentadRailConfig,
  buildSchoolConvoyConfig,
  computeTractorPullProfile,
  evaluateConvoyAirliftRequest,
  runPentadRailDiversionRehearsal,
  runSchoolConvoyLastTractorRehearsal,
  runSharedHarborLoadingQueueRehearsal,
  validateSharedSpaceConfig,
  type CampaignConvoyDirectorConfig,
  type PassengerAndSafetyAudit,
} from '../src/game/campaign/convoys/index.js';
import { TRACTOR_COUNT_RULES } from '../src/game/campaign/narrative/continuity.js';
import { CAMPAIGN_SIM_DT } from '../src/game/campaign/runtime/types.js';
import { DROPSHIP_CAPACITY, DROPSHIP_COOLDOWN, DROPSHIP_RANGE } from '../src/game/sim/airliftRules.js';
import { Simulation } from '../src/game/simulation.js';
import { WorldMechanics, type WorldMechanicsSimLike } from '../src/game/worldMechanics.js';

function assertCleanSafetyAudit(audit: PassengerAndSafetyAudit): void {
  assert.equal(audit.passengersConserved, true);
  assert.equal(audit.lostPassengers, 0);
  assert.equal(audit.airliftBanIntact, true);
  assert.equal(audit.allWalkwaysMinTwoAbreast, true);
  assert.equal(audit.anyWalkwayBlockedByQueue, false);
  assert.equal(audit.anyConvoySegmentSplit, false);
}

test('Pentad Ringline rail rehearsal: 5 timed arrivals, diversion, occupied berths, hot platform, unlisted lift conversion, and deterministic replay', () => {
  const report = runPentadRailDiversionRehearsal('standard');
  assert.equal(report.passed, true, `Expected Pentad rail rehearsal to pass: ${JSON.stringify(report)}`);
  assert.equal(report.validationValid, true);
  assert.equal(report.allFiveServicesCleared, true);
  assert.equal(report.clearedServiceCount, 5);
  assert.equal(report.diversionUsedOnCommuter, true, 'Last commuter must use its one-shot relief-loop diversion');
  assert.equal(report.secondDiversionRejected, true, 'Second diversion on the same rail service must be rejected');
  assert.equal(report.occupiedBerthHeldUntilLuggageCleared, true, 'Berth must stay occupied until last luggage clears');
  assert.equal(report.unlistedRejectedBeforeConversion, true, 'Unlisted service must wait before lift conversion');
  assert.equal(report.unlistedDockedAfterConversion, true, 'Unlisted service must dock once lift is converted');
  assert.equal(report.lateArrivalDockedSafely, true, 'Diverted late arrival must dock safely within margin');
  assert.equal(report.lastPossibleArrivalDocked, true, 'Unlisted train must dock inside last possible arrival window');
  assert.equal(report.hotPlatformStandClearObserved, true, 'Passengers must stand clear while berth is under fire');
  assert.equal(report.straddlingRailCarObserved, true, 'Multi-car rail consist must straddle areas on approach/spurs');
  assertCleanSafetyAudit(report.audit);

  // Verify deterministic replay hash
  const replay = runPentadRailDiversionRehearsal('standard');
  assert.equal(replay.stateHash, report.stateHash);

  // Gentle difficulty grants +30s rear-car margin and still completes cleanly
  const gentle = runPentadRailDiversionRehearsal('gentle');
  assert.equal(gentle.passed, true);
  assert.equal(gentle.allFiveServicesCleared, true);
});

test('Rail service exact last possible arrival boundary vs 1-tick missed cutoff and gentle +30s margin', () => {
  const makeBoundaryConfig = (
    initialDelaySec: number,
    difficulty: 'gentle' | 'standard' = 'standard'
  ): CampaignConvoyDirectorConfig => ({
    scenarioId: `rail-boundary-${initialDelaySec}-${difficulty}`,
    difficulty,
    routes: [
      {
        id: 'approach-main',
        name: 'Direct Throat',
        kind: 'rail_approach',
        widthTiles: 4,
        waypoints: [
          { x: 10, z: 10, coord: 'A1' },
          { x: 50, z: 10, coord: 'B1' },
        ],
      },
    ],
    berths: [
      {
        id: 'berth-1',
        name: 'Platform One',
        coord: 'B1',
        x: 50,
        z: 10,
        acceptsKinds: ['rail'],
      },
    ],
    railServices: [
      {
        id: 'svc-edge',
        name: 'Last-Minute Express',
        scheduledArrivalSec: 5,
        initialDelaySec,
        lastPossibleArrivalSec: 15,
        approachRouteId: 'approach-main',
        speedUnitsPerSec: 10,
        carCount: 2,
        carSpacingWorld: 8,
        passengerCount: 20,
        luggageCount: 4,
        unloadDurationSec: 4,
      },
    ],
    strictValidation: true,
  });

  // 1. Exact last possible arrival (scheduled 5s + 10s delay = arrives at exact 15.000s cutoff!)
  const exactDirector = new CampaignConvoyDirector(makeBoundaryConfig(10, 'standard'));
  exactDirector.stepTicks(500);
  const exactSvc = exactDirector.getRailServiceState('svc-edge')!;
  assert.equal(exactSvc.status, 'cleared', 'Arrival at exact lastPossibleArrivalMs must succeed');
  assert.equal(exactSvc.arrivalClassification, 'last_possible_arrival');
  assert.equal(exactSvc.dockedAtMs, exactSvc.lastPossibleArrivalMs);
  assert.equal(exactDirector.auditPassengersAndSafety().passengersConserved, true);
  assert.equal(exactDirector.auditPassengersAndSafety().lostPassengers, 0);

  // 2. Arrives 1 tick (50 ms) past cutoff -> missed cutoff!
  const missedDirector = new CampaignConvoyDirector(makeBoundaryConfig(10.05, 'standard'));
  missedDirector.stepTicks(500);
  const missedSvc = missedDirector.getRailServiceState('svc-edge')!;
  assert.equal(missedSvc.status, 'lost_missed_cutoff', 'Arrival 50ms past cutoff must miss cutoff');
  assert.equal(missedSvc.arrivalClassification, 'missed_cutoff');

  // 3. Same +10.05s delay on gentle difficulty (+30s rear-car margin) docks safely!
  const gentleDirector = new CampaignConvoyDirector(makeBoundaryConfig(10.05, 'gentle'));
  gentleDirector.stepTicks(500);
  const gentleSvc = gentleDirector.getRailServiceState('svc-edge')!;
  assert.equal(gentleSvc.status, 'cleared', 'Gentle difficulty +30s margin must save delayed service');
  assert.equal(gentleSvc.arrivalClassification, 'late_within_margin');
});

test('Articulated school convoy (Rustborn 08): stall & restart, safe exit, War-Rig toll apron parking, and last working tractor (1/9)', () => {
  // Verify #327 TRACTOR_COUNT_RULES parity across all 1..9 surviving tractors
  for (let n = 1; n <= 9; n++) {
    const profile = computeTractorPullProfile(n, 9, 12);
    assert.equal(profile.canPull, true);
    assert.equal(profile.crossingWindowSec, TRACTOR_COUNT_RULES.computeCrossingWindowSeconds(n));
    assert.equal(profile.bellCount, TRACTOR_COUNT_RULES.computeBellCount(n));
    assert.ok(profile.effectiveSpeedUnitsPerSec > 0, `Tractor count ${n} must retain positive pull speed`);
  }
  const zeroProfile = computeTractorPullProfile(0, 9, 12);
  assert.equal(zeroProfile.canPull, false);
  assert.equal(zeroProfile.effectiveSpeedUnitsPerSec, 0);
  assert.equal(zeroProfile.bellCount, 0);

  // Last working tractor (1/9) rehearsal
  const lastTractorReport = runSchoolConvoyLastTractorRehearsal({ survivingTractors: 1 });
  assert.equal(lastTractorReport.passed, true, `Last tractor rehearsal failed: ${JSON.stringify(lastTractorReport)}`);
  assert.equal(lastTractorReport.arrivedAtMineDoor, true);
  assert.equal(lastTractorReport.stalledOnObstruction, true, 'Must stall on lane obstruction then resume');
  assert.equal(lastTractorReport.safeExitOffBlockedCheapLane, true, 'Must safely exit closed cheap lane');
  assert.equal(lastTractorReport.warRigParkedOnTollApron, true, 'Wide War-Rig must park on D2 toll apron');
  assert.equal(lastTractorReport.finalWorkingTractors, 1);
  assert.equal(lastTractorReport.finalBellCount, 1);
  assert.equal(lastTractorReport.finalCrossingWindowSec, 90);
  assert.ok(lastTractorReport.straddlingCarriageTick !== null);
  assert.notEqual(lastTractorReport.straddlingCarriageFrontArea, lastTractorReport.straddlingCarriageRearArea);
  assert.equal(lastTractorReport.audit.passengersConserved, true);
  assert.equal(lastTractorReport.audit.airliftBanIntact, true);
  assert.equal(lastTractorReport.audit.anyConvoySegmentSplit, false);

  // Full 9/9 tractors surviving -> 138s crossing window, 9 bell rings
  const fullTractorsReport = runSchoolConvoyLastTractorRehearsal({ survivingTractors: 9 });
  assert.equal(fullTractorsReport.passed, true);
  assert.equal(fullTractorsReport.finalWorkingTractors, 9);
  assert.equal(fullTractorsReport.finalBellCount, 9);
  assert.equal(fullTractorsReport.finalCrossingWindowSec, 138);

  // 0/9 stall recovered by field mechanic -> finishes with 1 working tractor!
  const mechanicReport = runSchoolConvoyLastTractorRehearsal({ survivingTractors: 1, useMechanicRecovery: true });
  assert.equal(mechanicReport.passed, true);
  assert.equal(mechanicReport.finalWorkingTractors, 1);
  assert.equal(mechanicReport.finalBellCount, 1);

  // 0/9 tractors with 0 mechanics -> clean failure state (`failed_no_tractors`)
  const noMechDir = new CampaignConvoyDirector(buildSchoolConvoyConfig({ survivingTractors: 1 }));
  for (let i = 1; i <= 9; i++) {
    noMechDir.damageConvoyTractor('convoy-school', `tractor-${i}`, 200);
  }
  noMechDir.stepTicks(5);
  assert.equal(noMechDir.getConvoyState('convoy-school')!.status, 'failed_no_tractors');

  // Emergency brake holds articulated convoy coherently and resumes after duration
  const brakeDir = new CampaignConvoyDirector(buildSchoolConvoyConfig({ survivingTractors: 9 }));
  brakeDir.stepTicks(40);
  const arcBeforeBrake = brakeDir.getConvoyState('convoy-school')!.arcDist;
  assert.equal(brakeDir.triggerEmergencyBrake('convoy-school', 2), true);
  brakeDir.stepTicks(20); // 1 second into 2-second emergency brake
  assert.equal(brakeDir.getConvoyState('convoy-school')!.status, 'stalled');
  assert.equal(brakeDir.getConvoyState('convoy-school')!.stallReason, 'emergency_brake');
  assert.equal(brakeDir.getConvoyState('convoy-school')!.arcDist, arcBeforeBrake);
  brakeDir.stepTicks(25); // Brake releases and convoy advances
  assert.notEqual(brakeDir.getConvoyState('convoy-school')!.status, 'stalled');
  assert.ok(brakeDir.getConvoyState('convoy-school')!.arcDist > arcBeforeBrake);
});

test('Checkpoint recovery while articulated carriage straddles two areas: exact coordinates, locks, passengers, and bit-exact hash', () => {
  // 1. Articulated road carriage straddling two areas during Rustborn 08 school convoy pull
  const config = buildSchoolConvoyConfig({ survivingTractors: 1 });
  const refDirector = new CampaignConvoyDirector(config);
  const testDirector = new CampaignConvoyDirector(config);

  let straddleTick = -1;
  for (let tick = 0; tick < 800; tick++) {
    refDirector.step(CAMPAIGN_SIM_DT);
    testDirector.step(CAMPAIGN_SIM_DT);
    const convoy = testDirector.getConvoyState('convoy-school')!;
    const hall = convoy.segments.find((s) => s.id === 'school-front-hall')!;
    if (hall.straddlingAreas && convoy.isStraddlingAreas && convoy.occupiedAreas.length >= 2) {
      straddleTick = testDirector.simTick;
      break;
    }
  }
  assert.ok(straddleTick > 0, 'Expected school-front-hall carriage to straddle two survey areas');

  const checkpointSnap = testDirector.saveCheckpoint('mid-crossing-straddle');
  const hashAtCheckpoint = testDirector.computeStateHash();
  const hallAtCheckpoint = checkpointSnap.convoys['convoy-school'].segments.find((s) => s.id === 'school-front-hall')!;
  assert.equal(hallAtCheckpoint.straddlingAreas, true);
  assert.notEqual(hallAtCheckpoint.frontAreaCoord, hallAtCheckpoint.rearAreaCoord);

  // Advance reference director uninterrupted to completion
  for (let i = 0; i < 2000; i++) {
    refDirector.step(CAMPAIGN_SIM_DT);
    if (refDirector.getConvoyState('convoy-school')!.status === 'arrived') break;
  }
  assert.equal(refDirector.getConvoyState('convoy-school')!.status, 'arrived');
  const expectedFinalHash = refDirector.computeStateHash();
  const expectedFinalConvoy = refDirector.getConvoyState('convoy-school')!;

  // Diverge testDirector wildly before restoring the checkpoint
  testDirector.placeLaneObstruction('school-descent-cheap', 120, 'Sabotage Wreck');
  testDirector.damageConvoyTractor('convoy-school', 'tractor-9', 90);
  testDirector.stepTicks(120);
  assert.notEqual(testDirector.computeStateHash(), hashAtCheckpoint);

  // Restore checkpoint and verify exact segment coordinates, straddling areas, passenger manifests, and hash
  assert.equal(testDirector.restoreCheckpoint('mid-crossing-straddle'), true);
  assert.equal(testDirector.computeStateHash(), hashAtCheckpoint);
  const restoredConvoy = testDirector.getConvoyState('convoy-school')!;
  const restoredHall = restoredConvoy.segments.find((s) => s.id === 'school-front-hall')!;
  assert.deepEqual(restoredHall, hallAtCheckpoint);
  assert.deepEqual(restoredConvoy.occupiedAreas, checkpointSnap.convoys['convoy-school'].occupiedAreas);

  // Continue restored director to completion -> bit-for-bit identical final state hash, zero teleport, zero split!
  for (let i = 0; i < 2000; i++) {
    testDirector.step(CAMPAIGN_SIM_DT);
    if (testDirector.getConvoyState('convoy-school')!.status === 'arrived') break;
  }
  assert.equal(
    testDirector.computeStateHash(),
    expectedFinalHash,
    'Post-restore run must match uninterrupted run hash'
  );
  assert.deepEqual(testDirector.getConvoyState('convoy-school'), expectedFinalConvoy);
  assert.equal(testDirector.auditPassengersAndSafety().anyConvoySegmentSplit, false);
  assert.ok(testDirector.getConvoyState('convoy-school')!.maxObservedStepDist <= 12 * CAMPAIGN_SIM_DT + 0.05);

  // 2. Also verify straddling rail carriage + active berth lock checkpoint restore on Pentad Ringline!
  const railCfg = buildPentadRailConfig('standard');
  const railRef = new CampaignConvoyDirector(railCfg);
  const railTest = new CampaignConvoyDirector(railCfg);
  let railStraddleCaptured = false;

  for (let tick = 0; tick < 2500; tick++) {
    railRef.step(CAMPAIGN_SIM_DT);
    railTest.step(CAMPAIGN_SIM_DT);
    const canopy = railTest.getRailServiceState('svc-canopy-local')!;
    const blue = railTest.getBerthState('berth-blue')!;
    if (canopy.committedToPoints && blue.status === 'occupied' && canopy.cars.some((c) => c.straddlingAreas)) {
      railStraddleCaptured = true;
      break;
    }
  }
  assert.equal(railStraddleCaptured, true, 'Expected rail carriage straddling two areas with locked berth');
  const railSnap = railTest.serializeState();
  const railCheckpointHash = railTest.computeStateHash();

  railRef.stepTicks(1500);
  const railExpectedHash = railRef.computeStateHash();

  // Diverge then restore via serializeState/restoreState
  railTest.setBerthHot('berth-blue', true);
  railTest.stepTicks(200);
  railTest.restoreState(railSnap);
  assert.equal(railTest.computeStateHash(), railCheckpointHash);
  railTest.stepTicks(1500);
  assert.equal(railTest.computeStateHash(), railExpectedHash);
});

test('Shared harbor loading queue (Chitin 06) + live #339 world-dynamics flood closure, crossing yield, and 2-droid walkways', () => {
  const report = runSharedHarborLoadingQueueRehearsal(34103);
  assert.equal(report.passed, true, `Shared harbor rehearsal failed: ${JSON.stringify(report)}`);
  assert.equal(report.validationValid, true);
  assert.equal(report.allThreeLoadersServicedFifo, true, 'Queued loaders must service strictly in FIFO order');
  assert.equal(report.berthServicedCount, 3);
  assert.equal(report.liveWorldFloodMirrored, true, 'Live #339 flood_level closure must mirror into convoy director');
  assert.equal(report.nurseryClustersArrived, 3, 'All three nursery passenger clusters must reach safe ground');
  assert.equal(report.crossingYieldObserved, true, 'Walking groups must yield at active vehicle crossings');
  assert.equal(report.fallbackWalkwayRerouteObserved, true, 'Flooded walkway must reroute onto fallback 2-droid path');
  assert.equal(report.escortRestAndWakeObserved, true, 'Unescorted ward must rest then resume when escorted');
  assertCleanSafetyAudit(report.audit);

  // Replay determinism
  const second = runSharedHarborLoadingQueueRehearsal(34103);
  assert.equal(second.stateHash, report.stateHash);
});

test('Shared-space validator catches narrow (<2) walkways, undersized aprons, unmitigated turn radii, and invalid tractor counts', () => {
  const badResult = validateSharedSpaceConfig({
    routes: [
      {
        id: 'tight-alley',
        name: 'Tight Alley',
        kind: 'convoy_road',
        widthTiles: 2,
        minTurnRadiusWorld: 4,
        entryApronSizeTiles: 2,
        exitApronSizeTiles: 2,
        waypoints: [
          { x: 0, z: 0 },
          { x: 20, z: 0 },
        ],
      },
    ],
    walkways: [
      {
        id: 'single-file-ledge',
        name: 'Too Narrow Ledge',
        fromCoord: 'A1',
        toCoord: 'B1',
        widthTiles: 1,
        waypoints: [
          { x: 0, z: 4 },
          { x: 10, z: 4 },
        ],
      },
    ],
    convoys: [
      {
        id: 'oversized-convoy',
        name: 'Oversized School',
        routeId: 'tight-alley',
        baseSpeedUnitsPerSec: 8,
        couplingSpacingWorld: 8,
        minTurnRadiusWorld: 10,
        widthTiles: 3,
        requiredApronTiles: 4,
        tractors: Array.from({ length: 10 }, (_, idx) => ({
          id: `t-${idx}`,
          axleIndex: idx + 1,
          maxHp: 100,
        })),
        segments: [{ id: 's-1', role: 'lead_tractor', lengthWorld: 6, widthTiles: 3 }],
      },
    ],
  });

  assert.equal(badResult.valid, false);
  const codes = new Set(badResult.issues.map((i) => i.code));
  assert.equal(codes.has('NARROW_PUBLIC_WALKWAY'), true);
  assert.equal(codes.has('INSUFFICIENT_TURNING_APRON'), true);
  assert.equal(codes.has('CONVOY_TURN_RADIUS_VIOLATION'), true);
  assert.equal(codes.has('INVALID_TRACTOR_COUNT'), true);
});

test('Strict airlift prohibition rejects vehicles, carriages, tractors, full-road cargo, and the Bell while allowing eligible droid squads', () => {
  const from = { x: 20, z: 20 };
  const near = { x: 20 + DROPSHIP_RANGE - 4, z: 20 };
  const tooFar = { x: 20 + DROPSHIP_RANGE + 10, z: 20 };

  // Forbidden categories
  assert.equal(
    evaluateConvoyAirliftRequest({
      requestId: 'r1',
      subjectId: 'v1',
      subjectLabel: 'Tow-Rig',
      subjectKind: 'vehicle',
      from,
      to: near,
    }).code,
    'VEHICLE_AIRLIFT_FORBIDDEN'
  );
  assert.equal(
    evaluateConvoyAirliftRequest({
      requestId: 'r2',
      subjectId: 't1',
      subjectLabel: 'School Tractor 1',
      subjectKind: 'tractor',
      from,
      to: near,
    }).code,
    'VEHICLE_AIRLIFT_FORBIDDEN'
  );
  assert.equal(
    evaluateConvoyAirliftRequest({
      requestId: 'r3',
      subjectId: 'c1',
      subjectLabel: 'School Carriage',
      subjectKind: 'articulated_carriage',
      from,
      to: near,
    }).code,
    'ARTICULATED_CARRIAGE_AIRLIFT_FORBIDDEN'
  );
  assert.equal(
    evaluateConvoyAirliftRequest({
      requestId: 'r4',
      subjectId: 'rc1',
      subjectLabel: 'Maglev Coach',
      subjectKind: 'rail_car',
      from,
      to: near,
    }).code,
    'ARTICULATED_CARRIAGE_AIRLIFT_FORBIDDEN'
  );
  assert.equal(
    evaluateConvoyAirliftRequest({
      requestId: 'r5',
      subjectId: 'p1',
      subjectLabel: 'Full-Road Boiler',
      subjectKind: 'full_road_parcel',
      carriesFullRoadParcel: true,
      from,
      to: near,
    }).code,
    'FULL_ROAD_PARCEL_AIRLIFT_FORBIDDEN'
  );
  assert.equal(
    evaluateConvoyAirliftRequest({
      requestId: 'r6',
      subjectId: 'bell',
      subjectLabel: 'Original Bell',
      subjectKind: 'singularity_core_bell',
      carriesBell: true,
      hasRelicId: 'original-bell',
      from,
      to: near,
    }).code,
    'BELL_CORE_AIRLIFT_FORBIDDEN'
  );
  assert.equal(
    evaluateConvoyAirliftRequest({
      requestId: 'r7',
      subjectId: 'droid-with-bell',
      subjectLabel: 'Bell Bearer Droid',
      subjectKind: 'eligible_droid_squad',
      droidCount: 1,
      carriesBell: true,
      from,
      to: near,
    }).code,
    'BELL_CORE_AIRLIFT_FORBIDDEN'
  );

  // Operational limits: capacity (>4), reach (>48 world units), weather grounding, cooldown (25s)
  assert.equal(
    evaluateConvoyAirliftRequest({
      requestId: 'r8',
      subjectId: 'sq-5',
      subjectLabel: '5 Droids',
      subjectKind: 'eligible_droid_squad',
      droidCount: DROPSHIP_CAPACITY + 1,
      from,
      to: near,
    }).code,
    'CAPACITY_EXCEEDED'
  );
  assert.equal(
    evaluateConvoyAirliftRequest({
      requestId: 'r9',
      subjectId: 'sq-far',
      subjectLabel: '4 Droids Far',
      subjectKind: 'eligible_droid_squad',
      droidCount: 4,
      from,
      to: tooFar,
    }).code,
    'RANGE_EXCEEDED'
  );
  assert.equal(
    evaluateConvoyAirliftRequest(
      {
        requestId: 'r10',
        subjectId: 'sq-storm',
        subjectLabel: '4 Droids Storm',
        subjectKind: 'eligible_droid_squad',
        droidCount: 4,
        from,
        to: near,
      },
      { weatherGrounded: true }
    ).code,
    'WEATHER_GROUNDED'
  );

  // Eligible 4-droid hop succeeds and enforces 25s cooldown in CampaignConvoyDirector
  const dir = new CampaignConvoyDirector({
    scenarioId: 'airlift-cooldown-check',
    routes: [
      {
        id: 'road-1',
        name: 'Road',
        kind: 'convoy_road',
        widthTiles: 4,
        waypoints: [from, near],
      },
    ],
  });
  const okLift = dir.requestAirlift({
    requestId: 'ok-1',
    subjectId: 'sq-ok',
    subjectLabel: '4 Eligible Droids',
    subjectKind: 'eligible_droid_squad',
    droidCount: 4,
    from,
    to: near,
  });
  assert.equal(okLift.allowed, true);
  const cooldownReject = dir.requestAirlift({
    requestId: 'cd-1',
    subjectId: 'sq-2',
    subjectLabel: '2 Droids During Cooldown',
    subjectKind: 'eligible_droid_squad',
    droidCount: 2,
    from,
    to: near,
  });
  assert.equal(cooldownReject.allowed, false);
  assert.equal(cooldownReject.code, 'AIRLIFT_COOLDOWN_ACTIVE');

  // After 25 seconds (500 ticks at 20Hz), airlift cooldown expires
  dir.stepTicks(DROPSHIP_COOLDOWN * 20);
  const afterCooldown = dir.requestAirlift({
    requestId: 'ok-2',
    subjectId: 'sq-3',
    subjectLabel: '2 Droids Post Cooldown',
    subjectKind: 'eligible_droid_squad',
    droidCount: 2,
    from,
    to: near,
  });
  assert.equal(afterCooldown.allowed, true);
  assert.equal(dir.auditPassengersAndSafety().airliftBanIntact, true);
});

test('Regression guard: skirmish maglev train & waystation freight in src/game/worldMechanics.ts stays 100% unbroken', () => {
  const sim = new Simulation({ mapId: 'rustbasin', seed: 34199 });
  const wm = sim.worldMechanics as unknown as WorldMechanics;
  assert.ok(wm, 'Simulation must instantiate WorldMechanics');
  assert.equal(wm.maglev.active, true, 'Skirmish maglev freight route must initialize active');
  assert.ok(wm.maglev.waystations.length >= 2, 'Skirmish maglev must have waystations');
  assert.equal(wm.maglev.train.cars?.length, 2, 'Skirmish maglev train must retain lead + 2 trailing coaches');

  // Capture all waystations for team 0 and step until train docks and pays out freight credits + alloy
  const team0 = sim.teams[0];
  const creditsBefore = team0.credits;
  const alloyBefore = team0.alloy;
  for (const ws of wm.maglev.waystations) {
    ws.owner = 0;
    ws.passCooldown = 0;
  }

  let dockedObserved = false;
  for (let i = 0; i < 600; i++) {
    wm.update(CAMPAIGN_SIM_DT);
    if (wm.maglev.train.state === 'docked') {
      dockedObserved = true;
      break;
    }
  }
  assert.equal(dockedObserved, true, 'Skirmish maglev train must dock at owned waystation');
  assert.ok(team0.credits >= creditsBefore + 180, 'Docked skirmish maglev must pay +180 credits');
  assert.ok(team0.alloy >= alloyBefore + 65, 'Docked skirmish maglev must pay +65 alloy');

  // Verify derailment & alloy cargo drop still work
  const cargoBefore = wm.maglev.train.cargoRemaining;
  wm.maglev.train.state = 'running';
  const derailed = wm.damageTrain(9999, { attacker: { team: 1 } });
  assert.equal(derailed, true);
  assert.equal(wm.maglev.train.state, 'derailed');
  assert.equal(wm.maglev.train.cargoRemaining, cargoBefore - 1);

  // Verify serialize/restore and packNet/applyNet round-trip cleanly on skirmish WorldMechanics
  const serialized = wm.serialize();
  const netPacked = wm.packNet();
  const mirrorWm = new WorldMechanics(sim as unknown as WorldMechanicsSimLike);
  assert.equal(mirrorWm.restore(serialized), true);
  assert.equal(mirrorWm.maglev.train.state, 'derailed');
  assert.equal(mirrorWm.maglev.train.cargoRemaining, cargoBefore - 1);

  const guestWm = new WorldMechanics(sim as unknown as WorldMechanicsSimLike);
  assert.equal(guestWm.applyNet(netPacked), true);
  assert.equal(guestWm.maglev.train.state, 'derailed');
  assert.equal(guestWm.maglev.train.cars?.length, 2);
});
