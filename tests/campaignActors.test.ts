import assert from 'node:assert/strict';
import { describe, test } from 'vite-plus/test';
import {
  BELL_CARRIER_SPEED_MULT,
  CampaignActorsController,
  canTransportLoadUnit,
  isEligibleBellCarrier,
  resolveSafeDropLocation,
  runLostBikeDemonstration,
  runOrderDuringConversationDemonstration,
  runStrandedBusDemonstration,
  type CampaignActorUnit,
  type KnowledgeGateContext,
  type ProtectedCivilianDef,
  type StandabilityGridAdapter,
} from '../src/game/campaign/actors/index.js';
import { resolveCampaignChapterRoster } from '../src/game/campaign/chapterRoster.js';
import { createCampaignKnowledgeViewer, type CampaignKnowledgeWorld } from '../src/game/campaign/knowledgeGate.js';
import { CampaignScenarioEngine } from '../src/game/campaign/runtime/index.js';

function makeUnit(
  overrides: Partial<CampaignActorUnit> & { readonly id: number; readonly type: string }
): CampaignActorUnit {
  return {
    callsign: `Unit-${overrides.id}`,
    team: 0,
    x: 20,
    z: 20,
    hp: 120,
    maxHp: 120,
    speed: 6,
    ...overrides,
  };
}

function makeFogContext(
  visiblePoints: ReadonlyArray<{ readonly x: number; readonly z: number; readonly r: number }>,
  worldPatch?: Partial<CampaignKnowledgeWorld>,
  viewerMode: 'player' | 'observer_all' = 'player'
): KnowledgeGateContext {
  const fog = {
    isWorldVisible: (wx: number, wz: number): boolean =>
      visiblePoints.some((p) => Math.hypot(wx - p.x, wz - p.z) <= p.r),
  };
  const sim = {
    tick: 40,
    time: 2,
    tileSize: 2,
    localTeam: 0,
    playerTeam: 0,
    fog,
    getTeamFog: (team: number) => (team === 0 ? fog : null),
    units: [],
  };
  const world: CampaignKnowledgeWorld = {
    scenarioId: 'test-actors',
    clues: worldPatch?.clues ?? [],
    contacts: worldPatch?.contacts ?? [],
    structures: worldPatch?.structures ?? [],
    bridges: worldPatch?.bridges ?? [],
    publicDispatches: worldPatch?.publicDispatches ?? [],
    sensoryCues: worldPatch?.sensoryCues ?? [],
    activeScans: worldPatch?.activeScans ?? [],
    teamLedgers: worldPatch?.teamLedgers ?? {},
  };
  const viewer = createCampaignKnowledgeViewer({ viewerTeam: 0, mode: viewerMode });
  return { sim, world, viewer };
}

function makeProtectedBus(overrides?: Partial<ProtectedCivilianDef>): ProtectedCivilianDef {
  return {
    id: 'civ-bus',
    name: 'Shift Bus',
    role: 'bus',
    team: 0,
    protectionPolicy: 'story_protected',
    cannotActAsShield: true,
    briefingDeclaredMortality: false,
    coord: 'B3',
    x: 24,
    z: 34,
    hp: 300,
    maxHp: 300,
    initialState: 'stalled',
    publicLineCoord: 'B2',
    publicLineX: 24,
    publicLineZ: 22,
    ...overrides,
  };
}

describe('Campaign Actors: Ordinary Cargo vs. Original Singularity Core (the Bell)', () => {
  test('ordinary cargo drops on last standable tile, enforces height/road rules, relays, and activates return route', () => {
    const blockedWater = (x: number, z: number): boolean => x >= 30 && x <= 40 && z >= 30 && z <= 40;
    const grid: StandabilityGridAdapter = {
      tileSize: 2,
      isWorldStandable: (x, z) => !blockedWater(x, z),
    };

    const ctrl = new CampaignActorsController(
      {
        scenarioId: 'cargo-rules',
        commandId: 'ironbloom',
        units: [
          makeUnit({ id: 1, callsign: 'K-9 Striker', type: 'droid', x: 24, z: 24, vehicleHeightClass: 'low' }),
          makeUnit({ id: 2, callsign: 'Cybertruck', type: 'scout', x: 24, z: 24, vehicleHeightClass: 'tall' }),
          makeUnit({ id: 3, callsign: 'Dropship', type: 'dropship', x: 24, z: 24, flying: true, isTransport: true }),
          makeUnit({ id: 4, callsign: 'Relay Striker', type: 'droid', x: 26, z: 26, vehicleHeightClass: 'low' }),
        ],
        objects: [
          {
            id: 'dinner-tin',
            label: 'Steel Dinner Tin',
            objectClass: 'ordinary_cargo',
            cargoKind: 'dinner_tin',
            initialCoord: 'B5',
            initialX: 24,
            initialZ: 24,
            maxCarrierHeightClass: 'low',
            requiresFullRoad: true,
            compulsoryDropCoord: 'C4',
            compulsoryDropX: 50,
            compulsoryDropZ: 50,
            returnRoute: {
              routeId: 'laundry-alternate',
              label: 'Laundry back door return route',
              returnCoord: 'B4',
              returnX: 26,
              returnZ: 28,
              waypoints: ['B5', 'B4'],
            },
            deliveryRewardId: 'tin-delivery-reward',
          },
        ],
      },
      { standabilityGrid: grid }
    );

    // Tall truck cannot fit under low awning; aircraft cannot airlift full-road cargo.
    assert.equal(ctrl.pickUpObject('dinner-tin', 2).code, 'CARGO_VEHICLE_TOO_TALL');
    assert.equal(ctrl.pickUpObject('dinner-tin', 3).code, 'CARGO_FULL_ROAD_AIRLIFT_FORBIDDEN');

    // Low K-9 Striker picks up the tin cleanly, relays to Striker #4, and voluntarily drops/re-picks safely.
    assert.equal(ctrl.pickUpObject('dinner-tin', 1).ok, true);
    assert.equal(ctrl.relayObjectBetweenUnits('dinner-tin', 1, 4).ok, true);
    assert.equal(ctrl.getCarriedObject('dinner-tin')?.carrierUnitId, 4);
    assert.equal(ctrl.dropObject('dinner-tin', 'manual_pass').dropped, true);
    assert.equal(ctrl.pickUpObject('dinner-tin', 1).ok, true);

    // Full-road cargo carrier cannot be boarded onto an airlift dropship.
    const loadCheck = canTransportLoadUnit(ctrl.getUnit(3), ctrl.getUnit(1), ctrl.getCarriedObjects());
    assert.equal(loadCheck.eligible, false);
    assert.equal(loadCheck.code, 'CARGO_FULL_ROAD_AIRLIFT_FORBIDDEN');

    // Courier advances onto standable lip (28, 28), then falls inside unstandable water (34, 34).
    ctrl.moveUnit(1, 28, 28, 'B4');
    ctrl.moveUnit(1, 34, 34, 'C4');
    const death = ctrl.destroyUnit(1, 'water_edge_loss');
    assert.deepEqual(death.droppedObjectIds, ['dinner-tin']);

    const dropped = ctrl.getCarriedObject('dinner-tin');
    assert.equal(dropped?.state, 'dropped');
    assert.equal(dropped?.x, 28);
    assert.equal(dropped?.z, 28);
    assert.equal(grid.isWorldStandable?.(dropped!.x, dropped!.z), true);

    // Nearest standable search fallback also avoids unstandable edge even with no prior standable pos.
    const fallbackSpot = resolveSafeDropLocation({ x: 34, z: 34 }, null, grid, 'C4', 2);
    assert.equal(grid.isWorldStandable?.(fallbackSpot.x, fallbackSpot.z), true);

    // Surviving Striker #4 recovers tin, compulsory drop blocks -> documented return route activates & delivers.
    ctrl.moveUnit(4, 28, 28, 'B4');
    assert.equal(ctrl.pickUpObject('dinner-tin', 4).ok, true);
    ctrl.markCompulsoryDropBlocked('dinner-tin', 'collapsed_awning');
    ctrl.moveUnit(4, 26, 28, 'B4');
    const delivered = ctrl.deliverObject('dinner-tin', 4);
    assert.equal(delivered.delivered, true);
    assert.equal(delivered.viaReturnRoute, true);
    assert.equal(delivered.rewardGranted, true);
    assert.equal(ctrl.auditInvariants().ok, true);
  });

  test('Singularity Core (the Bell) enforces uniqueness, carrier bans, slowdown, recovery, enemy exit, and single handoff', () => {
    const ctrl = new CampaignActorsController({
      scenarioId: 'the-fracture-last-lift',
      commandId: 'ironbloom',
      units: [
        makeUnit({ id: 10, callsign: 'K-9 Striker', type: 'droid', x: 20, z: 20, speed: 6.0 }),
        makeUnit({ id: 11, callsign: 'Backup Tank', type: 'tank', x: 22, z: 20, speed: 4.0 }),
        makeUnit({ id: 12, callsign: 'Gunship', type: 'gunship', x: 20, z: 20, flying: true }),
        makeUnit({ id: 13, callsign: 'Dropship', type: 'dropship', x: 20, z: 20, flying: true, isTransport: true }),
        makeUnit({ id: 14, callsign: 'Harvester', type: 'harvester', x: 20, z: 20, isHarvester: true }),
        makeUnit({ id: 15, callsign: 'Salvager', type: 'salvager', x: 20, z: 20, isSalvager: true }),
        makeUnit({ id: 16, callsign: 'Mobile Yard', type: 'mcv', x: 20, z: 20, isMcv: true }),
        makeUnit({ id: 17, callsign: 'APC Transport', type: 'scout', x: 20, z: 20, isTransport: true }),
        makeUnit({ id: 20, callsign: 'Loaded Carrier', type: 'scout', x: 20, z: 20, carryingUnitIds: [10] }),
        makeUnit({ id: 21, callsign: 'Embarked Droid', type: 'droid', x: 20, z: 20, inTransportId: 17 }),
        makeUnit({ id: 18, callsign: 'Garrisoned Droid', type: 'droid', x: 20, z: 20, garrisonedIn: 500 }),
        makeUnit({ id: 19, callsign: 'EMP Droid', type: 'droid', x: 20, z: 20, empTimer: 3.0 }),
        makeUnit({ id: 80, callsign: 'Enemy Raider', type: 'tank', team: 1, x: 20, z: 20, speed: 5.0 }),
      ],
      objects: [
        {
          id: 'original-bell',
          label: 'Original Singularity Core',
          objectClass: 'singularity_core',
          initialCoord: 'C4',
          initialX: 20,
          initialZ: 20,
          enemyExitCoord: 'E5',
          enemyExitX: 80,
          enemyExitZ: 80,
          enemyExitRadius: 5,
          relayHandoffPlate: {
            coord: 'C3',
            x: 30,
            z: 30,
            radius: 4,
            expectedSubstituteUnitType: 'droid',
          },
        },
      ],
    });

    // Attempting to register a second Singularity Core is strictly forbidden.
    assert.throws(
      () =>
        ctrl.registerCarriedObject({
          id: 'duplicate-bell',
          label: 'Illegal Clone Bell',
          objectClass: 'singularity_core',
          initialCoord: 'A1',
          initialX: 4,
          initialZ: 4,
        }),
      /SINGULARITY_CORE_DUPLICATE_FORBIDDEN/
    );

    // Every prohibited carrier category is rejected with its explicit guard code.
    const expectedBans: ReadonlyArray<readonly [number, string]> = [
      [12, 'BELL_AIRCRAFT_FORBIDDEN'],
      [13, 'BELL_AIRCRAFT_FORBIDDEN'],
      [14, 'BELL_HARVESTER_FORBIDDEN'],
      [15, 'BELL_SALVAGER_FORBIDDEN'],
      [16, 'BELL_MOBILE_YARD_FORBIDDEN'],
      [17, 'BELL_TRANSPORT_FORBIDDEN'],
      [20, 'BELL_TRANSPORT_FORBIDDEN'],
      [21, 'BELL_TRANSPORT_FORBIDDEN'],
      [18, 'BELL_UNIT_GARRISONED'],
      [19, 'BELL_UNIT_EMP_DISABLED'],
    ];
    for (const [unitId, expectedCode] of expectedBans) {
      const res = ctrl.pickUpObject('original-bell', unitId);
      assert.equal(res.ok, false, `Unit ${unitId} must not carry the Bell`);
      assert.equal(res.code, expectedCode);
    }

    // Eligible ground unit picks up the Bell, suffers carrier speed penalty, and cannot board any transport.
    assert.equal(isEligibleBellCarrier(ctrl.getUnit(10), ctrl.getCarriedObjects()).eligible, true);
    assert.equal(ctrl.pickUpObject('original-bell', 10).ok, true);
    assert.ok(Math.abs(ctrl.getUnitEffectiveSpeed(10) - 6.0 * BELL_CARRIER_SPEED_MULT) < 1e-6);

    const boardTransport = canTransportLoadUnit(ctrl.getUnit(17), ctrl.getUnit(10), ctrl.getCarriedObjects());
    assert.equal(boardTransport.eligible, false);
    assert.equal(boardTransport.code, 'BELL_TRANSPORT_FORBIDDEN');

    // Relay handoff plate steps a fresh substitute unit of the named type onto the plate ONCE without cloning Core.
    ctrl.moveUnit(10, 30, 30, 'C3');
    const handoff1 = ctrl.completeBellRelayHandoff('original-bell', 10, {
      callsign: 'Joint Yard K-9',
      type: 'droid',
      speed: 5.5,
    });
    assert.equal(handoff1.ok, true);
    assert.ok(handoff1.receiverUnit && handoff1.receiverUnit.id !== 10);
    assert.equal(ctrl.getCarriedObjects().filter((o) => o.objectClass === 'singularity_core').length, 1);

    const handoff2 = ctrl.completeBellRelayHandoff('original-bell', handoff1.receiverUnit!.id);
    assert.equal(handoff2.ok, false);
    assert.equal(handoff2.alreadyCompleted, true);

    // Carrier falls -> Bell drops where carrier fell -> friendly backup tank recovers -> then enemy steals & escapes.
    ctrl.moveUnit(handoff1.receiverUnit!.id, 42, 42, 'D4');
    ctrl.destroyUnit(handoff1.receiverUnit!.id);
    const droppedBell = ctrl.getCarriedObject('original-bell');
    assert.equal(droppedBell?.state, 'dropped');
    assert.equal(droppedBell?.x, 42);
    assert.equal(droppedBell?.z, 42);

    ctrl.moveUnit(11, 42, 42, 'D4');
    assert.equal(ctrl.pickUpObject('original-bell', 11).ok, true);
    assert.equal(ctrl.getCarriedObject('original-bell')?.recoveryCount, 1);

    ctrl.destroyUnit(11);
    ctrl.moveUnit(80, 42, 42, 'D4');
    assert.equal(ctrl.pickUpObject('original-bell', 80).ok, true);
    assert.equal(ctrl.getCarriedObject('original-bell')?.state, 'stolen_by_enemy');

    ctrl.moveUnit(80, 80, 80, 'E5');
    assert.equal(ctrl.getCarriedObject('original-bell')?.state, 'departed_enemy_exit');
    assert.equal(ctrl.auditInvariants().ok, true);
  });
});

describe('Campaign Actors: Witnesses, Protected Civilians, Shift Spares & Non-Leakage', () => {
  test('handover witnesses require live friendly sight and reject scans, dark ground, and concealed targets', () => {
    const ctrl = new CampaignActorsController({
      scenarioId: 'witness-parity',
      commandId: 'glassbone',
      units: [
        makeUnit({ id: 1, callsign: 'Scout Bike', type: 'scout', x: 50, z: 50 }),
        makeUnit({ id: 2, callsign: 'Hidden Raider', type: 'scout', team: 1, x: 90, z: 90, stealthed: true }),
      ],
    });

    const scanCtx = makeFogContext([{ x: 10, z: 10, r: 8 }], {
      activeScans: [{ id: 'radar-1', team: 0, x: 50, z: 50, radius: 12, life: 10 }],
    });

    // Dark ground with radar scan yields SCAN_ONLY_NOT_WITNESS — never verifies slip or handover.
    const scanAttempt = ctrl.verifyHandoverWitness(
      {
        id: 'slip-1',
        kind: 'read_slip',
        subjectId: 'weigh-slip',
        coord: 'C3',
        x: 50,
        z: 50,
        discoveryText: 'Weight 10t',
      },
      scanCtx
    );
    assert.equal(scanAttempt.verified, false);
    assert.equal(scanAttempt.code, 'SCAN_ONLY_NOT_WITNESS');
    assert.equal(scanAttempt.discoveryMode, 'shape_contact');
    assert.equal(scanAttempt.revealedText, null);

    // Concealed target behind shutter is rejected even inside sight.
    const sightCtx = makeFogContext([{ x: 50, z: 50, r: 12 }]);
    const concealedAttempt = ctrl.verifyHandoverWitness(
      {
        id: 'shutter-1',
        kind: 'cargo_handover',
        subjectId: 'locked-bay',
        coord: 'C3',
        x: 50,
        z: 50,
        behindClosedShutter: true,
        discoveryText: 'Secret manifest',
      },
      sightCtx
    );
    assert.equal(concealedAttempt.verified, false);
    assert.equal(concealedAttempt.code, 'TARGET_CONCEALED');
    assert.equal(concealedAttempt.revealedText, null);

    // Live friendly witness in current sight succeeds.
    const okAttempt = ctrl.verifyHandoverWitness(
      {
        id: 'slip-1',
        kind: 'read_slip',
        subjectId: 'weigh-slip',
        coord: 'C3',
        x: 50,
        z: 50,
        discoveryText: 'Weight 10t confirmed',
        rewardId: 'slip-bonus',
      },
      sightCtx
    );
    assert.equal(okAttempt.verified, true);
    assert.equal(okAttempt.witnessUnitId, 1);
    assert.equal(okAttempt.discoveryMode, 'witnessed_discovery');
    assert.equal(okAttempt.revealedText, 'Weight 10t confirmed');
    assert.equal(okAttempt.rewardGranted, true);

    // Hidden/stealthed enemy movement out of sight never alters the player's projected readout.
    const projA = ctrl.projectForViewer(sightCtx);
    ctrl.moveUnit(2, 92, 88, 'E5');
    const projB = ctrl.projectForViewer(sightCtx);
    assert.deepEqual(projA, projB);
    assert.equal(
      projA.visibleUnits.some((u) => u.id === 2),
      false
    );
    assert.ok(projA.concealedContactIds.includes('unit:2'));
  });

  test('protected civilians enforce anti-shield guards, public-line retreats, and upfront mortality declarations', () => {
    const ctrl = new CampaignActorsController({
      scenarioId: 'civilian-rules',
      commandId: 'ironbloom',
      civilians: [makeProtectedBus()],
    });

    // Rejects vulnerable civilians that omit upfront briefing mortality warnings.
    assert.throws(
      () =>
        ctrl.registerCivilian(
          makeProtectedBus({
            id: 'undeclared-civ',
            protectionPolicy: 'vulnerable_declared',
            briefingDeclaredMortality: false,
          })
        ),
      /UNDECLARED_CIVILIAN_MORTALITY/
    );

    // Accepts vulnerable civilian when briefing mortality is explicitly declared upfront.
    ctrl.registerCivilian(
      makeProtectedBus({
        id: 'declared-civ',
        name: 'Declared Escort Medic',
        protectionPolicy: 'vulnerable_declared',
        briefingDeclaredMortality: true,
        briefingMortalityWarning: 'If the ambulance medic dies, the hospital shift fails.',
        hp: 80,
        maxHp: 80,
      })
    );

    // Neither story-protected nor declared-vulnerable civilians can EVER act as a combat shield.
    for (const role of ['shield', 'meat_shield', 'screen', 'intercept', 'absorb', 'decoy']) {
      const res = ctrl.assignCivilianRole('civ-bus', role);
      assert.equal(res.allowed, false);
      assert.equal(res.code, 'CIVILIAN_SHIELD_FORBIDDEN');
    }

    const soakAttempt = ctrl.resolveIncomingDamageForCivilian('civ-bus', 150, { meantForEscortUnitId: 201 });
    assert.equal(soakAttempt.rejectedAsShield, true);
    assert.equal(soakAttempt.code, 'CIVILIAN_SHIELD_FORBIDDEN');
    assert.equal(soakAttempt.appliedDamage, 0);
    assert.equal(soakAttempt.civilian?.hp, 300);

    // Under direct ambient pressure, story-protected bus retreats safely to public line without dying.
    const pressure = ctrl.resolveIncomingDamageForCivilian('civ-bus', 999);
    assert.equal(pressure.rejectedAsShield, false);
    assert.equal(pressure.civilian?.hp, 1);
    assert.equal(pressure.civilian?.state, 'at_public_line');
    assert.equal(pressure.civilian?.coord, 'B2');

    // Declared-vulnerable civilian can fail the job if killed by direct non-shield combat damage.
    const fatal = ctrl.resolveIncomingDamageForCivilian('declared-civ', 200);
    assert.equal(fatal.civilian?.state, 'lost');
    assert.equal(ctrl.auditInvariants().ok, true);
  });

  test('emergency shift spare waits for clear road and never unlocks unearned production plans', () => {
    const ch1Roster = resolveCampaignChapterRoster('ironbloom', 1);
    assert.equal(ch1Roster.hasAnyProduction, false);
    assert.equal(ch1Roster.allowedTrainableUnits.has('harvester'), false);

    const ctrl = new CampaignActorsController({
      scenarioId: 'ironbloom-02-early',
      commandId: 'ironbloom',
      units: [
        makeUnit({ id: 49, callsign: 'Backup Harvester', type: 'harvester', x: 28, z: 28, isHarvester: true }),
        makeUnit({ id: 50, callsign: 'Sole Free Harvester', type: 'harvester', x: 30, z: 30, isHarvester: true }),
        makeUnit({ id: 99, callsign: 'Road Raider', type: 'scout', team: 1, x: 12, z: 12 }),
      ],
      shiftSpares: [
        {
          id: 'shift-spare-harv',
          team: 0,
          workerUnitType: 'harvester',
          entryCoord: 'A1',
          entryX: 8,
          entryZ: 8,
          roadCheckPoints: [
            { x: 8, z: 8 },
            { x: 14, z: 14 },
          ],
          roadClearRadius: 8,
          maxDispatches: 1,
          grantsProductionPlan: false,
        },
      ],
    });

    // Losing one harvester while another still lives keeps shift spare on standby.
    const firstLoss = ctrl.destroyUnit(49, 'early_poke');
    assert.deepEqual(firstLoss.queuedShiftSpareIds, []);
    assert.equal(ctrl.getShiftSpare('shift-spare-harv')?.status, 'standby');

    // Destroying the sole remaining free harvester automatically queues the off-map shift spare.
    const loss = ctrl.destroyUnit(50, 'raider_ambush');
    assert.deepEqual(loss.queuedShiftSpareIds, ['shift-spare-harv']);
    assert.equal(ctrl.getShiftSpare('shift-spare-harv')?.status, 'queued_waiting_clear_road');

    // While the road raider blocks the entry road, spare waits for the player to clear it.
    const blocked = ctrl.dispatchShiftSpare('shift-spare-harv', { rosterPolicy: ch1Roster });
    assert.equal(blocked.dispatched, false);
    assert.equal(blocked.reason, 'ROAD_NOT_CLEAR');
    assert.equal(blocked.grantedPlanIds.length, 0);

    // Clear the road raider -> shift spare dispatches cleanly without granting ANY production plan.
    ctrl.destroyUnit(99, 'escort_cleared_road');
    const dispatched = ctrl.dispatchShiftSpare('shift-spare-harv', { rosterPolicy: ch1Roster });
    assert.equal(dispatched.dispatched, true);
    assert.equal(dispatched.spawnedUnit?.type, 'harvester');
    assert.equal(dispatched.grantedPlanIds.length, 0);
    assert.equal(ch1Roster.hasAnyProduction, false);
    assert.equal(ch1Roster.allowedTrainableUnits.has('harvester'), false);
    assert.equal(ctrl.auditInvariants(undefined, ch1Roster).ok, true);
  });
});

describe('Campaign Actors: Deterministic Demonstrations & Cross-System Recovery Invariants', () => {
  test('Demonstration 1 — Lost bike (Glassbone 01): safe drop, return route, recovery, zero duplicate rewards', () => {
    const res = runLostBikeDemonstration();
    assert.equal(res.partyWasSeparated, true);
    assert.ok(res.droppedLocation, 'Dropped medicine packet must record a standable drop location');
    assert.equal(res.dropTileIsStandable, true, 'Medicine packet must drop on last standable tile, not seep');
    assert.notDeepEqual(
      { x: res.droppedLocation!.x, z: res.droppedLocation!.z },
      res.deathPos,
      'Drop location must stay outside the unstandable seep death position'
    );
    assert.equal(res.returnRouteActivated, true);
    assert.equal(res.recoveredByUnitId, 102);
    assert.equal(res.deliveredViaReturnRoute, true);
    assert.equal(res.deliveredObject?.state, 'delivered');
    assert.equal(res.deliveredObject?.coord, 'D1');
    assert.equal(res.retryDuplicateBlocked, true);
    assert.equal(res.rewardPayoutCount, 1);
    assert.equal(res.invariantReport.ok, true);
  });

  test('Demonstration 2 — Stranded bus (Ironbloom 01): separated party, FoW witness, anti-shield, Gate 47 extraction', () => {
    const res = runStrandedBusDemonstration();
    assert.equal(res.partyWasSeparated, true);
    assert.equal(res.partyGroupsAtSplit.length, 2);

    // Hidden pit enemies and hidden Brother bus must NOT leak before allied sight arrives.
    assert.equal(
      res.beforeSightProjection.visibleUnits.some((u) => u.id === 901 || u.id === 902),
      false
    );
    assert.equal(
      res.beforeSightProjection.visibleCivilians.some((c) => c.id === 'bus-brother'),
      false
    );

    // Radar scan alone cannot verify May's relief driver handover.
    assert.equal(res.scanOnlyMayAttempt.verified, false);
    assert.equal(res.scanOnlyMayAttempt.code, 'SCAN_ONLY_NOT_WITNESS');

    // Live witnesses verify both buses, anti-shield rules block meat-shielding, both extract at Gate 47.
    assert.equal(res.mayWitnessResult.verified, true);
    assert.equal(res.brotherWitnessResult.verified, true);
    assert.equal(res.shieldRoleAttempt.allowed, false);
    assert.equal(res.shieldRoleAttempt.code, 'CIVILIAN_SHIELD_FORBIDDEN');
    assert.equal(res.shieldDamageAttempt.rejectedAsShield, true);
    assert.equal(res.shieldDamageAttempt.code, 'CIVILIAN_SHIELD_FORBIDDEN');
    assert.equal(res.shieldDamageAttempt.appliedDamage, 0);
    assert.equal(res.mayFinal?.state, 'extracted');
    assert.equal(res.brotherFinal?.state, 'extracted');
    assert.equal(res.springClipObject?.carrierUnitId, 201);
    assert.equal(res.invariantReport.ok, true);
  });

  test('Demonstration 3 — Order issued during a conversation: immediate honor, unread log, reversible errand, zero dupes', () => {
    const res = runOrderDuringConversationDemonstration();
    assert.equal(res.urgentOrderHonoredImmediately, true);
    assert.equal(res.duplicateOrderBlocked, true);
    assert.equal(res.conversationAfterOrder?.status, 'dropped_by_urgent_order');
    assert.equal(res.conversationAfterOrder?.droppedByOrderId, 'order-dodge-washhouse-plume');
    assert.equal(res.storedUnreadEntries.length, 2);
    assert.equal(res.fullConversationLog.length, 3);
    assert.ok(res.fullConversationLog.every((e) => e.verbatimText.length > 0 && e.soundDescription.length > 0));

    // Active errand survives urgent redirect intact, returns cleanly to departure bay, re-accepts & pays ONCE.
    assert.equal(res.errandPreservedDuringRedirect?.status, 'active');
    assert.equal(res.errandAfterBayReturn?.status, 'returned_to_bay');
    assert.equal(res.errandAfterReacceptAndComplete?.status, 'completed');
    assert.equal(res.secondCompletionRewardBlocked, true);
    assert.equal(res.rewardPayoutCount, 1);
    assert.equal(res.invariantReport.ok, true);
  });

  test('reversible move-order errand abandon, CampaignScenarioEngine reward parity, and deterministic snapshot round-trip', () => {
    const engine = new CampaignScenarioEngine({
      id: 'glassbone-01',
      title: 'The long way round',
      commandId: 'glassbone',
      objectives: [{ id: 'deliver-medicine', title: 'Deliver medicine', priority: 'primary', kind: 'deliver' }],
      rewards: [{ id: 'shared-errand-reward', summary: 'Extra lamp minute', credits: 250 }],
    });

    const ctrl = new CampaignActorsController(
      {
        scenarioId: 'glassbone-01',
        commandId: 'glassbone',
        units: [makeUnit({ id: 7, callsign: 'Courier Bike', type: 'scout', x: 18, z: 60 })],
        objects: [
          {
            id: 'wax-parcel',
            label: 'Wax Record',
            objectClass: 'ordinary_cargo',
            cargoKind: 'wax_record',
            initialCoord: 'B5',
            initialX: 18,
            initialZ: 60,
            departureBayCoord: 'B5',
            departureBayX: 18,
            departureBayZ: 60,
            deliveryRewardId: 'shared-errand-reward',
          },
        ],
        errands: [
          {
            id: 'side-run',
            title: 'Side run',
            callerName: 'Booth Clerk',
            acceptCoord: 'B5',
            acceptX: 18,
            acceptZ: 60,
            departureBayCoord: 'B5',
            departureBayX: 18,
            departureBayZ: 60,
            deliveryCoord: 'E4',
            deliveryX: 54,
            deliveryZ: 48,
            parcelId: 'wax-parcel',
            rewardId: 'shared-errand-reward',
            rewardSummary: 'Extra lamp minute',
            waitsForDeliberateAction: true,
            durationSec: 60,
            physicalRule: 'Keep dry.',
          },
        ],
      },
      { rewardHost: engine }
    );

    // Clock stays dormant until first deliberate accept action.
    ctrl.step(500);
    assert.equal(ctrl.getErrand('side-run')?.clockStarted, false);
    assert.equal(ctrl.getErrand('side-run')?.clockElapsedMs, 0);

    // Accept, advance clock, then abandon via ordinary move order (never trapping crew).
    assert.equal(ctrl.acceptErrand('side-run', 7).accepted, true);
    ctrl.step(200);
    assert.equal(ctrl.getErrand('side-run')?.clockElapsedMs, 200);

    ctrl.saveCheckpoint('before-abandon');
    const moveAbandon = ctrl.issueUnitOrder(7, {
      orderId: 'ordinary-move-abandon',
      kind: 'move',
      targetX: 30,
      targetZ: 40,
      targetCoord: 'C4',
      urgent: false,
      abandonActiveErrand: true,
    });
    assert.equal(moveAbandon.honored, true);
    assert.equal(ctrl.getErrand('side-run')?.status, 'abandoned');
    assert.equal(ctrl.getCarriedObject('wax-parcel')?.state, 'returned_to_bay');

    // Re-accept and complete -> pays reward once across BOTH controller and CampaignScenarioEngine.
    assert.equal(ctrl.acceptErrand('side-run', 7).accepted, true);
    const done = ctrl.completeErrand('side-run', 7);
    assert.equal(done.completed, true);
    assert.equal(done.rewardGranted, true);

    // Restoring earlier checkpoint preserves paidRewardIds and blocks a second completion payout!
    assert.equal(ctrl.restoreCheckpoint('before-abandon'), true);
    const retryComplete = ctrl.completeErrand('side-run', 7);
    assert.equal(retryComplete.completed, true);
    assert.equal(retryComplete.rewardGranted, false);
    assert.equal(retryComplete.rewardAlreadyPaid, true);
    assert.equal(ctrl.getRewardPayoutCount('shared-errand-reward'), 1);

    // Full snapshot round-trip preserves exact deterministic state.
    const snap = ctrl.serializeState();
    const restored = new CampaignActorsController({ scenarioId: 'glassbone-01', commandId: 'glassbone' });
    restored.restoreState(snap);
    assert.deepEqual(restored.serializeState(), snap);
    assert.equal(restored.auditInvariants().ok, true);
  });

  test('combined recovery cycle never duplicates rewards, leaks hidden contacts, or uses civilians as shields', () => {
    const ch1Roster = resolveCampaignChapterRoster('glassbone', 1);
    const ctrl = new CampaignActorsController({
      scenarioId: 'recovery-invariant-proof',
      commandId: 'glassbone',
      units: [
        makeUnit({ id: 1, callsign: 'Courier A', type: 'scout', x: 20, z: 20 }),
        makeUnit({ id: 2, callsign: 'Courier B', type: 'scout', x: 22, z: 20 }),
        makeUnit({ id: 3, callsign: 'Free Harvester', type: 'harvester', x: 14, z: 14, isHarvester: true }),
        makeUnit({ id: 90, callsign: 'Hidden Ambush', type: 'scout', team: 1, x: 70, z: 70, stealthed: true }),
      ],
      objects: [
        {
          id: 'manifest-slip',
          label: 'Freight Manifest',
          objectClass: 'ordinary_cargo',
          cargoKind: 'manifest',
          initialCoord: 'B4',
          initialX: 20,
          initialZ: 20,
          initialCarrierUnitId: 1,
          compulsoryDropCoord: 'D1',
          compulsoryDropX: 40,
          compulsoryDropZ: 12,
          deliveryRewardId: 'manifest-reward',
        },
      ],
      civilians: [
        makeProtectedBus({
          id: 'irreplaceable-clerk',
          name: 'Station Clerk',
          role: 'clerk',
          startsHidden: true,
          x: 68,
          z: 68,
          coord: 'E4',
        }),
      ],
      shiftSpares: [
        {
          id: 'emergency-harv',
          team: 0,
          workerUnitType: 'harvester',
          entryCoord: 'A5',
          entryX: 8,
          entryZ: 40,
          roadCheckPoints: [{ x: 8, z: 40 }],
          roadClearRadius: 6,
          grantsProductionPlan: false,
        },
      ],
    });

    const ctx = makeFogContext([
      { x: 20, z: 20, r: 16 },
      { x: 40, z: 12, r: 12 },
    ]);
    const baselineView = ctrl.projectForViewer(ctx);
    assert.equal(
      baselineView.visibleUnits.some((u) => u.id === 90),
      false
    );
    assert.equal(
      baselineView.visibleCivilians.some((c) => c.id === 'irreplaceable-clerk'),
      false
    );

    // Drop & recovery cycle + checkpoint retry + shift spare dispatch + shield rejection.
    ctrl.saveCheckpoint('pre-recovery');
    ctrl.destroyUnit(1, 'ambush');
    ctrl.destroyUnit(3, 'harvester_lost');
    assert.equal(ctrl.pickUpObject('manifest-slip', 2).ok, true);
    ctrl.moveUnit(2, 40, 12, 'D1');
    assert.equal(ctrl.deliverObject('manifest-slip', 2, { knowledgeCtx: ctx }).rewardGranted, true);
    assert.equal(ctrl.dispatchShiftSpare('emergency-harv', { rosterPolicy: ch1Roster }).dispatched, true);

    // Move hidden enemy in fog and attempt civilian meat-shield intercept — zero leaks, zero shield soak.
    ctrl.moveUnit(90, 74, 72, 'E5');
    const afterHiddenMove = ctrl.projectForViewer(ctx);
    assert.equal(
      afterHiddenMove.visibleUnits.some((u) => u.id === 90),
      false
    );
    assert.equal(
      afterHiddenMove.visibleCivilians.some((c) => c.id === 'irreplaceable-clerk'),
      false
    );

    const shieldBlock = ctrl.resolveIncomingDamageForCivilian('irreplaceable-clerk', 80, { meantForEscortUnitId: 2 });
    assert.equal(shieldBlock.code, 'CIVILIAN_SHIELD_FORBIDDEN');
    assert.equal(shieldBlock.appliedDamage, 0);

    // Checkpoint restore and repeated reward attempt must NEVER duplicate payouts.
    assert.equal(ctrl.restoreCheckpoint('pre-recovery'), true);
    assert.equal(ctrl.grantOneTimeReward('manifest-reward', 'post_restore_retry').alreadyPaid, true);
    assert.equal(ctrl.getRewardPayoutCount('manifest-reward'), 1);
    assert.equal(ctrl.auditInvariants(ctx, ch1Roster).ok, true);
  });
});
