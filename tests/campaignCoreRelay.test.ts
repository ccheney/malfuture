import assert from 'node:assert/strict';
import { describe, test } from 'vite-plus/test';
import {
  CORE_RELAY_CARRIER_SPEED_MULT,
  CORE_RELAY_CUSTODY_ORDER,
  CoreRelaySystem,
  ORIGINAL_CORE_ID,
  createDefaultDockingLine,
  createDefaultEnemyExits,
  createDefaultRelayPlates,
  createWorldDynamicsTerrainProbe,
  getCanonicalRelaySchedule,
  getDisabledCampaignSocketBonuses,
  type CoreRelayTerrainProbe,
  type CoreRelayUnitInput,
} from '../src/game/campaign/coreRelay/index.js';
import { CAMPAIGN_ENDING } from '../src/game/campaign/ending.js';
import { createCampaignEventBus, isValidCampaignEventEnvelope } from '../src/game/campaign/events.js';
import {
  CampaignWorldDynamicsEngine,
  collectCrossingBandTiles,
  type AnyCampaignDynamicFeatureSpec,
} from '../src/game/campaign/world/index.js';
import { NIGHT_PHARMACY_BASE_CAMPAIGN_SPEC, loadCampaignMap } from '../src/game/map/campaign/index.js';
import { BIOME } from '../src/game/map/constants.js';
import { ASCENDANCE_DURATION, RelicSystem, type RelicSimLike } from '../src/game/relicSystem.js';
import type { BuildingState, UnitState } from '../src/game/types.js';

function relayUnit(
  overrides: Partial<CoreRelayUnitInput> & {
    readonly id: number;
    readonly type: string;
    readonly factionId: CoreRelayUnitInput['factionId'];
  }
): CoreRelayUnitInput {
  return {
    callsign: `${overrides.factionId}-${overrides.type}-${overrides.id}`,
    team: overrides.factionId === 'enemy' ? 1 : 0,
    x: 20,
    z: 20,
    hp: 200,
    maxHp: 200,
    baseSpeed: 6.0,
    ...overrides,
  };
}

function createFiveFactionRelayHarness(playerCommandId: 'ironbloom' | 'glassbone' = 'ironbloom') {
  const bus = createCampaignEventBus({ scenarioId: 'day-12-full-relay', commandId: playerCommandId });
  const plates = createDefaultRelayPlates();
  const system = new CoreRelaySystem({
    scenarioId: 'day-12-full-relay',
    playerCommandId,
    playerTeam: 0,
    initialCoreX: 20,
    initialCoreZ: 20,
    initialCoreCoord: 'A4',
    plates,
    enemyExits: createDefaultEnemyExits(),
    dockingLine: createDefaultDockingLine(),
    eventBus: bus,
    units: [
      relayUnit({
        id: 101,
        type: 'engineer',
        displayName: 'Prism Gyro-Node',
        factionId: 'glassbone',
        x: 20,
        z: 20,
        baseSpeed: 5.0,
      }),
      relayUnit({
        id: 102,
        type: 'tank',
        displayName: 'Glassbone Backup Hull',
        factionId: 'glassbone',
        x: 24,
        z: 20,
        baseSpeed: 4.0,
      }),
      relayUnit({
        id: 201,
        type: 'droid',
        displayName: 'Mantis Stalker',
        factionId: 'chitin',
        x: 40,
        z: 20,
        baseSpeed: 6.0,
      }),
      relayUnit({
        id: 301,
        type: 'scout',
        displayName: 'Dune-Ripper Technical',
        factionId: 'rustborn',
        x: 80,
        z: 20,
        baseSpeed: 8.0,
      }),
      relayUnit({
        id: 401,
        type: 'skimmer',
        displayName: 'Valkyrie Skimmer',
        factionId: 'aurelia',
        x: 120,
        z: 20,
        baseSpeed: 7.0,
      }),
      relayUnit({
        id: 501,
        type: 'droid',
        displayName: 'K-9 Striker',
        factionId: 'ironbloom',
        x: 160,
        z: 20,
        baseSpeed: 6.0,
      }),
      relayUnit({
        id: 502,
        type: 'tank',
        displayName: 'Anvil Tank',
        factionId: 'ironbloom',
        x: 162,
        z: 20,
        baseSpeed: 4.0,
      }),
      relayUnit({
        id: 901,
        type: 'tank',
        displayName: 'Orris Receiver Tank',
        factionId: 'enemy',
        team: 1,
        x: 170,
        z: 30,
        baseSpeed: 5.0,
      }),
    ],
  });
  return { system, bus, plates };
}

type PlateStep = readonly [
  plateId: string,
  outId: number,
  inId: number,
  x: number,
  z: number,
  coord: 'E4' | 'E3' | 'A1' | 'A3',
];

const FIRST_FOUR_PLATE_STEPS: readonly PlateStep[] = [
  ['plate-glassbone-to-chitin', 101, 201, 40, 20, 'E4'],
  ['plate-chitin-to-rustborn', 201, 301, 80, 20, 'E3'],
  ['plate-rustborn-to-aurelia', 301, 401, 120, 20, 'A1'],
  ['plate-aurelia-to-ironbloom', 401, 501, 160, 20, 'A3'],
];

function runRelayHandoffSteps(system: CoreRelaySystem, steps: readonly PlateStep[]): void {
  for (const [plateId, outId, inId, x, z, coord] of steps) {
    system.moveUnit(outId, x, z, coord);
    assert.equal(
      system.executeRelayHandoff({
        plateId,
        outgoingCarrierUnitId: outId,
        incomingReceiverUnitId: inId,
      }).ok,
      true
    );
  }
}

function advanceThroughFirstFourHandoffs(system: CoreRelaySystem): void {
  assert.equal(system.pickUpCore(101).ok, true);
  runRelayHandoffSteps(system, FIRST_FOUR_PLATE_STEPS);
}

function assertReducedCarrierSpeed(system: CoreRelaySystem, unitId: number, baseSpeed: number): void {
  const actual = system.getUnit(unitId)?.effectiveSpeed ?? -1;
  assert.ok(
    Math.abs(actual - baseSpeed * CORE_RELAY_CARRIER_SPEED_MULT) < 1e-6,
    `Expected unit ${unitId} reduced speed ~${baseSpeed * CORE_RELAY_CARRIER_SPEED_MULT}, got ${actual}`
  );
}

describe('Campaign Core Relay (#349): Five Designated Carriers, Beacon, Speed, Drops, Replacements, Bans & Socket Separation', () => {
  test('carries one original Bell across all 5 factions & 6 relay legs with exposed beacon, 0.65x speed, forced drops, and fresh plate replacements', () => {
    const schedule = getCanonicalRelaySchedule();
    assert.equal(schedule.length, 6);
    assert.deepEqual(
      schedule.map((l) => [l.order, l.localTime, l.commandId, l.carrierUnitType, l.carrierDisplayName]),
      [
        [1, '04:10', 'glassbone', 'engineer', 'Prism Gyro-Node'],
        [2, '04:19', 'chitin', 'droid', 'Mantis Stalker'],
        [3, '04:31', 'rustborn', 'scout', 'Dune-Ripper Technical'],
        [4, '04:46', 'aurelia', 'skimmer', 'Valkyrie Skimmer'],
        [5, '04:55', 'ironbloom', 'droid', 'K-9 Striker'],
        [6, '05:02', 'joint', 'droid', 'K-9 Striker'],
      ]
    );
    assert.deepEqual(
      schedule.map((l) => l.commandId),
      [...CORE_RELAY_CUSTODY_ORDER]
    );
    assert.equal(CAMPAIGN_ENDING.rules.singlePhysicalCore, true);

    const { system, bus } = createFiveFactionRelayHarness('ironbloom');
    assert.equal(system.getCoreCount(), 1);
    assert.equal(system.getCoreState().coreId, ORIGINAL_CORE_ID);

    // Leg 1 (04:10 Glassbone · Prism Gyro-Node): stealth is stripped & blocked, beacon globally exposed, speed * 0.65.
    const pickup1 = system.pickUpCore(101);
    assert.equal(pickup1.ok, true);
    assert.equal(pickup1.isSubstitute, false);
    assertReducedCarrierSpeed(system, 101, 5.0);
    assert.equal(system.getBeaconVisibility().exposed, true);
    assert.equal(system.getBeaconVisibility().visibleToAllTeams, true);
    assert.equal(system.getBeaconVisibility().stealthSuppressed, true);
    assert.equal(system.tryEnableStealth(101).code, 'STEALTH_BLOCKED_BY_BELL');
    assert.equal(system.getUnit(101)?.stealthed, false);

    // Forced drop on carrier incapacitation (EMP / stun) restores former carrier speed & exposes dropped Bell.
    const incapDrop = system.incapacitateUnit(101, 'emp_stun', 4.0);
    assert.equal(incapDrop.ok, true);
    assert.equal(system.getCoreState().state, 'dropped');
    assert.equal(system.getUnit(101)?.effectiveSpeed, 5.0);
    assert.equal(system.getBeaconVisibility().exposed, true);

    // Substitute Glassbone tank recovers the dropped Bell -> slowed to 0.65x, marked carryingAsSubstitute.
    system.moveUnit(102, 20, 20, 'A4');
    const subPickup = system.pickUpCore(102);
    assert.equal(subPickup.ok, true);
    assert.equal(subPickup.isSubstitute, true);
    assert.equal(system.getCoreState().carryingAsSubstitute, true);
    assertReducedCarrierSpeed(system, 102, 4.0);

    // Stepping a substitute onto the temporary exchange plate can first summon a fresh designated unit of that leg's type
    // without cloning the Bell, OR hand directly off to a fresh designated incoming carrier.
    system.moveUnit(102, 40, 20, 'E4');
    const plateSwap = system.requestPlateSubstituteReplacement('plate-glassbone-to-chitin', 102);
    assert.equal(plateSwap.ok, true);
    assert.equal(plateSwap.coreCount, 1);
    assert.equal(plateSwap.replacementUnit?.type, 'engineer');
    assert.equal(plateSwap.replacementUnit?.displayName, 'Prism Gyro-Node');
    assert.equal(system.getUnit(102)?.effectiveSpeed, 4.0);
    assert.equal(system.getCoreCount(), 1);

    // Drop & pick up with substitute #102 again so we also verify substitute-direct handoff spawns fresh Chitin Mantis Stalker.
    assert.equal(system.dropCore('swap_back_to_substitute').ok, true);
    assert.equal(system.pickUpCore(102).ok, true);

    // Substitute brings Bell onto Plate 1 without a staged receiver -> fresh Chitin Mantis Stalker steps onto plate!
    const handoff1 = system.executeRelayHandoff({
      plateId: 'plate-glassbone-to-chitin',
      outgoingCarrierUnitId: 102,
      spawnDesignatedReplacement: true,
    });
    assert.equal(handoff1.ok, true);
    assert.equal(handoff1.freshReplacementSpawned, true);
    assert.equal(handoff1.handoff?.usedOutgoingSubstitute, true);
    assert.equal(handoff1.receiverUnit?.type, 'droid');
    assert.equal(handoff1.receiverUnit?.displayName, 'Mantis Stalker');
    assert.equal(handoff1.receiverUnit?.factionId, 'chitin');
    assert.equal(handoff1.coreCount, 1);
    assert.equal(system.getCoreCount(), 1);
    assert.equal(system.getUnit(102)?.effectiveSpeed, 4.0);
    assert.equal(system.getCoreState().activeLegOrder, 2);
    assert.equal(system.getCoreState().custodyCommandId, 'chitin');

    // Leg 2 (Chitin): forced drop on carrier destruction -> surviving Mantis Stalker #201 recovers & passes to Rustborn.
    const spawnedMantisId = handoff1.receiverUnit!.id;
    system.moveUnit(spawnedMantisId, 60, 20, 'C3');
    const deathDrop = system.destroyUnit(spawnedMantisId, 'receiver_ambush');
    assert.equal(deathDrop.ok, true);
    assert.equal(system.getCoreState().state, 'dropped');
    system.moveUnit(201, 60, 20, 'C3');
    assert.equal(system.pickUpCore(201).ok, true);
    assertReducedCarrierSpeed(system, 201, 6.0);

    // Plate 2: Chitin -> Rustborn (Dune-Ripper Technical).
    system.moveUnit(201, 80, 20, 'E3');
    const handoff2 = system.executeRelayHandoff({
      plateId: 'plate-chitin-to-rustborn',
      outgoingCarrierUnitId: 201,
      incomingReceiverUnitId: 301,
    });
    assert.equal(handoff2.ok, true);
    assert.equal(system.getCoreState().activeLegOrder, 3);
    assert.equal(system.getCoreState().custodyCommandId, 'rustborn');
    assertReducedCarrierSpeed(system, 301, 8.0);

    // Plate 3: Rustborn -> Aurelia (Valkyrie Skimmer).
    system.moveUnit(301, 120, 20, 'A1');
    const handoff3 = system.executeRelayHandoff({
      plateId: 'plate-rustborn-to-aurelia',
      outgoingCarrierUnitId: 301,
      incomingReceiverUnitId: 401,
    });
    assert.equal(handoff3.ok, true);
    assert.equal(system.getCoreState().activeLegOrder, 4);
    assert.equal(system.getCoreState().custodyCommandId, 'aurelia');
    assertReducedCarrierSpeed(system, 401, 7.0);

    // Plate 4: Aurelia -> Ironbloom (K-9 Striker).
    system.moveUnit(401, 160, 20, 'A3');
    const handoff4 = system.executeRelayHandoff({
      plateId: 'plate-aurelia-to-ironbloom',
      outgoingCarrierUnitId: 401,
      incomingReceiverUnitId: 501,
    });
    assert.equal(handoff4.ok, true);
    assert.equal(system.getCoreState().activeLegOrder, 5);
    assert.equal(system.getCoreState().custodyCommandId, 'ironbloom');
    assertReducedCarrierSpeed(system, 501, 6.0);

    // Plate 5 / Gate call (04:55 -> 05:02): Ironbloom -> Joint command ONCE, then explicit dock order.
    system.moveUnit(501, 200, 20, 'C3');
    const jointRes = system.acceptGateCallForJointControl({
      playerCommandId: 'ironbloom',
      currentSelectionIds: [501, 502],
    });
    assert.equal(jointRes.ok, true);
    assert.equal(system.getCoreState().activeLegOrder, 6);
    assert.equal(system.getCoreState().custodyCommandId, 'joint');
    assert.equal(system.getHandoffHistory().length, 5);
    assert.equal(system.getCoreCount(), 1);
    assert.equal(system.auditInvariants().ok, true);

    const dockRes = system.issueExplicitDockOrder({ unitId: 501, team: 0, explicitReturnOrder: true });
    assert.equal(dockRes.ok, true);
    assert.equal(dockRes.docked, true);

    const published = bus.getHistory();
    assert.ok(published.every((ev) => isValidCampaignEventEnvelope(ev)));
    assert.equal(published.filter((ev) => ev.kind === 'scripted.relay_handoff').length, 5);
    assert.equal(published.filter((ev) => ev.kind === 'order.docking_committed').length, 1);
  });

  test('enforces strict no transport bypass and keeps all early skirmish socket bonuses disabled while skirmish RelicSystem stays intact', () => {
    const system = new CoreRelaySystem({
      playerCommandId: 'glassbone',
      playerTeam: 0,
      initialCoreX: 20,
      initialCoreZ: 20,
      units: [
        relayUnit({ id: 1, type: 'engineer', factionId: 'glassbone', x: 20, z: 20 }),
        relayUnit({ id: 10, type: 'gunship', factionId: 'glassbone', flying: true, x: 20, z: 20 }),
        relayUnit({ id: 11, type: 'interceptor', factionId: 'glassbone', flying: true, x: 20, z: 20 }),
        relayUnit({ id: 12, type: 'dropship', factionId: 'glassbone', flying: true, isTransport: true, x: 20, z: 20 }),
        relayUnit({ id: 13, type: 'scout', factionId: 'glassbone', isTransport: true, x: 20, z: 20 }),
        relayUnit({ id: 14, type: 'scout', factionId: 'glassbone', carryingUnitIds: [1], x: 20, z: 20 }),
        relayUnit({ id: 15, type: 'droid', factionId: 'glassbone', inTransportId: 13, x: 20, z: 20 }),
        relayUnit({ id: 16, type: 'droid', factionId: 'glassbone', garrisonedIn: 90, x: 20, z: 20 }),
        relayUnit({ id: 17, type: 'harvester', factionId: 'glassbone', isHarvester: true, x: 20, z: 20 }),
        relayUnit({ id: 18, type: 'salvager', factionId: 'glassbone', isSalvager: true, x: 20, z: 20 }),
        relayUnit({ id: 19, type: 'mcv', factionId: 'glassbone', isMcv: true, x: 20, z: 20 }),
      ],
    });

    const bannedCases: ReadonlyArray<readonly [number, string]> = [
      [10, 'aircraft'],
      [11, 'aircraft'],
      [12, 'dropship'],
      [13, 'transport'],
      [14, 'transport'],
      [15, 'embarked_in_transport'],
      [16, 'garrisoned'],
      [17, 'harvester'],
      [18, 'salvager'],
      [19, 'mobile_yard'],
    ];
    for (const [unitId, expectedCategory] of bannedCases) {
      const attempt = system.pickUpCore(unitId);
      assert.equal(attempt.ok, false, `Unit ${unitId} must be rejected`);
      assert.equal(attempt.code, 'TRANSPORT_BYPASS_FORBIDDEN');
      assert.equal(attempt.bypassCategory, expectedCategory);
    }

    // Eligible bearer picks up the Bell -> boarding any transport or airlift flight is rejected!
    assert.equal(system.pickUpCore(1).ok, true);
    assert.equal(system.attemptBoardTransport(13, 1).code, 'TRANSPORT_BYPASS_FORBIDDEN');
    assert.equal(system.attemptBoardTransport(12, 1).code, 'TRANSPORT_BYPASS_FORBIDDEN');
    assert.equal(system.attemptAirliftBearer('flight-alpha', 1).code, 'TRANSPORT_BYPASS_FORBIDDEN');

    // Campaign mode: ZERO early socket bonuses, ZERO Relic Ascendance countdown, ZERO Core cloning.
    const campaignBonuses = system.getCampaignSocketBonuses(0);
    assert.deepEqual(campaignBonuses, getDisabledCampaignSocketBonuses(0));
    assert.equal(campaignBonuses.campaignSocketBonusesDisabled, true);
    assert.equal(campaignBonuses.industrialOverdrive, false);
    assert.equal(campaignBonuses.apexProtocol, false);
    assert.equal(campaignBonuses.singularitySupercharge, false);
    assert.equal(campaignBonuses.ascendanceEnabled, false);
    assert.equal(campaignBonuses.ascendanceCountdownActive, false);
    assert.equal(campaignBonuses.ascendanceTimeLeftSec, null);
    assert.equal(campaignBonuses.yieldMult, 1);
    assert.equal(campaignBonuses.buildSpeedMult, 1);
    assert.equal(campaignBonuses.defenseDamageMult, 1);
    assert.equal(campaignBonuses.catalystCooldownMult, 1);
    assert.equal(system.attemptVaultSocket(1, 500).code, 'EARLY_SOCKET_BONUS_FORBIDDEN');
    assert.equal(system.attemptCreateDuplicateCore('clone-bell').code, 'DUPLICATE_CORE_FORBIDDEN');
    assert.equal(system.attemptConvertResonatorToCore('sacred-resonator-1').code, 'DUPLICATE_CORE_FORBIDDEN');

    // Skirmish RelicSystem (src/game/relicSystem.ts) stays 100% intact with Tiers 1/2/3 + 5-min Ascendance!
    const yard = {
      id: 700,
      type: 'yard',
      team: 0,
      x: 40,
      z: 40,
      y: 0,
      w: 3,
      h: 3,
      hp: 2500,
      maxHp: 2500,
      buildProgress: 1,
    } as unknown as BuildingState;
    const carrier = {
      id: 701,
      kind: 'unit',
      type: 'droid',
      team: 0,
      x: 40,
      y: 0,
      z: 42,
      hp: 150,
      maxHp: 150,
      speed: 6,
    } as unknown as UnitState;
    const skirmishSim: RelicSimLike = {
      time: 300,
      tick: 6000,
      gameMode: 'skirmish',
      gameOver: false,
      localTeam: 0,
      mutators: { relics: true, relicVictory: true },
      teams: [{ id: 0, faction: 'ironbloom', allianceTeam: 0 } as never],
      units: [carrier],
      buildings: [yard],
      map: { relicSpawns: [] },
      _getAlliance: (t) => t,
    };
    const skirmishRelics = new RelicSystem(skirmishSim);
    const r1 = skirmishRelics.spawnRelicAt(40, 42, { expose: true })!;
    const r2 = skirmishRelics.spawnRelicAt(40, 42, { expose: true })!;
    const r3 = skirmishRelics.spawnRelicAt(40, 42, { expose: true })!;

    assert.ok(skirmishRelics.tryPickup(carrier, r1.id));
    assert.ok(skirmishRelics.trySocket(carrier, yard));
    assert.equal(skirmishRelics.getTeamBonuses(0).industrialOverdrive, true);
    assert.equal(skirmishRelics.getTeamBonuses(0).apexProtocol, false);

    assert.ok(skirmishRelics.tryPickup(carrier, r2.id));
    assert.ok(skirmishRelics.trySocket(carrier, yard));
    assert.equal(skirmishRelics.getTeamBonuses(0).apexProtocol, true);
    assert.equal(skirmishRelics.getTeamBonuses(0).singularitySupercharge, false);

    assert.ok(skirmishRelics.tryPickup(carrier, r3.id));
    assert.ok(skirmishRelics.trySocket(carrier, yard));
    const fullBonuses = skirmishRelics.getTeamBonuses(0);
    assert.equal(fullBonuses.singularitySupercharge, true);
    assert.equal(fullBonuses.yieldMult, 1.2);
    assert.equal(fullBonuses.defenseDamageMult, 1.25);

    skirmishRelics.update(1.0);
    assert.equal(skirmishRelics.ascendance.active, true);
    assert.equal(skirmishRelics.ascendance.duration, ASCENDANCE_DURATION);
    assert.equal(skirmishRelics.ascendance.duration, 300);
  });
});

describe('Campaign Core Relay (#349): Hard Rejection Guards & Environmental Drop Recovery (#339)', () => {
  test('rejects duplicate pickups, double handoffs, and unauthorized relay orders with structured error codes', () => {
    const { system } = createFiveFactionRelayHarness('glassbone');

    // Wrong faction attempting pickup during Leg 1 (glassbone) -> UNAUTHORIZED_RELAY_ORDER.
    system.moveUnit(201, 20, 20, 'A4');
    assert.equal(system.pickUpCore(201).code, 'UNAUTHORIZED_RELAY_ORDER');

    // Enemy cannot seize Bell while staged (before field pickup/drop) -> UNAUTHORIZED_RELAY_ORDER.
    system.moveUnit(901, 20, 20, 'A4');
    assert.equal(system.pickUpCore(901).code, 'UNAUTHORIZED_RELAY_ORDER');

    // Authorized Glassbone carrier picks up Bell -> duplicate pickup by backup tank rejected with ALREADY_CARRIED.
    assert.equal(system.pickUpCore(101).ok, true);
    system.moveUnit(102, 20, 20, 'A4');
    assert.equal(system.pickUpCore(102).code, 'ALREADY_CARRIED');

    // Out-of-sequence plate & wrong acting command / team & non-carrier handoff -> UNAUTHORIZED_RELAY_ORDER.
    system.moveUnit(101, 40, 20, 'E4');
    assert.equal(
      system.executeRelayHandoff({
        plateId: 'plate-chitin-to-rustborn',
        outgoingCarrierUnitId: 101,
        incomingReceiverUnitId: 301,
      }).code,
      'UNAUTHORIZED_RELAY_ORDER'
    );
    assert.equal(
      system.executeRelayHandoff({
        plateId: 'plate-glassbone-to-chitin',
        outgoingCarrierUnitId: 102,
        incomingReceiverUnitId: 201,
      }).code,
      'UNAUTHORIZED_RELAY_ORDER'
    );
    assert.equal(
      system.executeRelayHandoff({
        plateId: 'plate-glassbone-to-chitin',
        outgoingCarrierUnitId: 101,
        incomingReceiverUnitId: 201,
        actingCommandId: 'rustborn',
      }).code,
      'UNAUTHORIZED_RELAY_ORDER'
    );
    assert.equal(
      system.executeRelayHandoff({
        plateId: 'plate-glassbone-to-chitin',
        outgoingCarrierUnitId: 101,
        incomingReceiverUnitId: 201,
        actingTeam: 9,
      }).code,
      'UNAUTHORIZED_RELAY_ORDER'
    );
    // Wrong-faction receiver staged on Plate 1 -> UNAUTHORIZED_RELAY_ORDER.
    system.moveUnit(301, 40, 20, 'E4');
    assert.equal(
      system.executeRelayHandoff({
        plateId: 'plate-glassbone-to-chitin',
        outgoingCarrierUnitId: 101,
        incomingReceiverUnitId: 301,
      }).code,
      'UNAUTHORIZED_RELAY_ORDER'
    );

    // Premature joint control transfer during Leg 1 -> UNAUTHORIZED_RELAY_ORDER.
    assert.equal(system.acceptGateCallForJointControl().code, 'UNAUTHORIZED_RELAY_ORDER');

    // Execute Plate 1 cleanly once, then attempt double handoff -> HANDOFF_ALREADY_COMPLETED!
    system.moveUnit(201, 40, 20, 'E4');
    const first = system.executeRelayHandoff({
      plateId: 'plate-glassbone-to-chitin',
      outgoingCarrierUnitId: 101,
      incomingReceiverUnitId: 201,
    });
    assert.equal(first.ok, true);

    const doubleHandoff = system.executeRelayHandoff({
      plateId: 'plate-glassbone-to-chitin',
      outgoingCarrierUnitId: 201,
      incomingReceiverUnitId: 201,
    });
    assert.equal(doubleHandoff.ok, false);
    assert.equal(doubleHandoff.alreadyCompleted, true);
    assert.equal(doubleHandoff.code, 'HANDOFF_ALREADY_COMPLETED');
    assert.equal(
      system.requestPlateSubstituteReplacement('plate-glassbone-to-chitin', 201).code,
      'HANDOFF_ALREADY_COMPLETED'
    );
    assert.equal(system.getHandoffHistory().length, 1);
    assert.equal(system.getCoreCount(), 1);
    assert.equal(system.auditInvariants().ok, true);
  });

  test('recovers a Bell dropped over water onto nearest standable shore/quay tile on carrier bank', () => {
    // River channel spans tx=10..16 (water). West bank is tx<=9, east bank is tx>=17.
    const waterProbe: CoreRelayTerrainProbe = {
      tileSize: 2,
      mapWidthTiles: 30,
      mapHeightTiles: 30,
      isWaterTile: (tx, _tz) => tx >= 10 && tx <= 16,
      isGroundStandable: (tx, tz) => tx >= 0 && tx < 30 && tz >= 0 && tz < 30 && !(tx >= 10 && tx <= 16),
      getTileHazard: (tx, tz) => {
        if (tx >= 10 && tx <= 16) {
          return { kind: 'water', featureId: 'harbor-inlet', featureState: 'water', approachTiles: [] };
        }
        return tx >= 0 && tx < 30 && tz >= 0 && tz < 30
          ? null
          : { kind: 'unstandable', featureId: null, featureState: 'oob', approachTiles: [] };
      },
    };

    const system = new CoreRelaySystem({
      playerCommandId: 'aurelia',
      initialLegOrder: 4,
      initialCoreX: 17, // tile (8, 10) on west bank
      initialCoreZ: 21,
      initialCoreCoord: 'D4',
      terrainProbe: waterProbe,
      units: [
        relayUnit({
          id: 401,
          type: 'skimmer',
          displayName: 'Valkyrie Skimmer',
          factionId: 'aurelia',
          movementClass: 'hover',
          x: 17,
          z: 21,
          coord: 'D4',
        }),
      ],
    });

    assert.equal(system.pickUpCore(401).ok, true);
    // Skimmer launches from west quay tile (9, 10) and hovers deep into water at tile (15, 13),
    // which is geometrically closer to the EAST bank (tx=17) than the west bank (tx=9)!
    system.moveUnit(401, 19, 21, 'D4'); // tile (9, 10) -> west shore
    system.moveUnit(401, 31, 27, 'C3'); // tile (15, 13) -> deep water closer to east bank

    const drop = system.destroyUnit(401, 'fleet_barrage_over_water');
    assert.equal(drop.ok, true);
    assert.equal(drop.environmentalRecovery?.relocated, true);
    assert.equal(drop.environmentalRecovery?.hazardKind, 'water');
    assert.equal(drop.environmentalRecovery?.recoveryKind, 'water_bank_shore');

    // Must recover onto the carrier's WEST bank shore tile (tx=9, tz=13), NOT the opposite east bank (tx=17)!
    const loc = drop.dropLocation!;
    assert.equal(loc.tx, 9);
    assert.equal(loc.tz, 13);
    assert.equal(waterProbe.isWaterTile(loc.tx, loc.tz), false);
    assert.equal(waterProbe.isGroundStandable(loc.tx, loc.tz), true);
    assert.equal(system.auditInvariants().ok, true);
  });

  test('integrates with #339 CampaignWorldDynamicsEngine to recover drops in a closing shutter, collapsing bridge, and rising flood', () => {
    const campaignMap = loadCampaignMap(NIGHT_PHARMACY_BASE_CAMPAIGN_SPEC, { seed: 34901, strict: true });
    const buildBandFeature = (params: {
      readonly id: string;
      readonly name: string;
      readonly kind: 'temporary_bridge' | 'flood_level' | 'closing_gallery';
      readonly crossingId: string;
      readonly coord: 'C4' | 'C3' | 'D2';
      readonly initialState: 'open' | 'low';
      readonly hoverPass: boolean;
      readonly amphibiousPass: boolean;
      readonly airPass: boolean;
      readonly biome: number;
      readonly hazardKind: 'none' | 'flood_current' | 'shutter_crush';
      readonly fbKind: 'alternate_crossing' | 'detour_road' | 'return_route';
      readonly fbFrom: 'C4' | 'E2';
      readonly fbTo: 'D4' | 'C2' | 'D2';
    }): {
      readonly band: ReturnType<typeof collectCrossingBandTiles>;
      readonly spec: AnyCampaignDynamicFeatureSpec;
    } => {
      const band = collectCrossingBandTiles(campaignMap, params.crossingId, 1, 2);
      const spec = {
        id: params.id,
        name: params.name,
        kind: params.kind,
        coord: params.coord,
        initialState: params.initialState,
        tiles: band.tiles,
        linkedCrossingIds: [params.crossingId],
        approachTiles: band.approachTiles,
        warningLeadMs: 250,
        warningVisualCue: `${params.id}_cue`,
        warningAudioCueId: `${params.id}_sfx`,
        collisionEffect: {
          activeClassPassability: {
            infantry: false,
            wheeled: false,
            tracked: false,
            hover: params.hoverPass,
            amphibious: params.amphibiousPass,
            air: params.airPass,
          },
          activeWalkGridValue: 0,
          activeBuildGridValue: 0,
          activeBiomeOverride: params.biome,
          hazardDps: 0,
          hazardKind: params.hazardKind,
        },
        reachableFallback: {
          id: `fb-${params.id}`,
          name: `Fallback for ${params.name}`,
          kind: params.fbKind,
          fromCoord: params.fbFrom,
          toCoord: params.fbTo,
          requiredClasses: ['infantry', 'wheeled', 'tracked'],
        },
      } as AnyCampaignDynamicFeatureSpec;
      return { band, spec };
    };

    const bridgeBuilt = buildBandFeature({
      id: 'dyn-collapsing-bridge',
      name: 'Runnel Bridge',
      kind: 'temporary_bridge',
      crossingId: 'runnel-ford',
      coord: 'C4',
      initialState: 'open',
      hoverPass: true,
      amphibiousPass: false,
      airPass: true,
      biome: BIOME.SEEP,
      hazardKind: 'none',
      fbKind: 'alternate_crossing',
      fbFrom: 'C4',
      fbTo: 'D4',
    });
    const floodBuilt = buildBandFeature({
      id: 'dyn-rising-flood',
      name: 'Landing Surge',
      kind: 'flood_level',
      crossingId: 'pink-landing-ford',
      coord: 'C3',
      initialState: 'low',
      hoverPass: true,
      amphibiousPass: true,
      airPass: true,
      biome: BIOME.WATER,
      hazardKind: 'flood_current',
      fbKind: 'detour_road',
      fbFrom: 'C4',
      fbTo: 'C2',
    });
    const galleryBuilt = buildBandFeature({
      id: 'dyn-closing-shutter',
      name: 'Bathhouse Shutter',
      kind: 'closing_gallery',
      crossingId: 'bathhouse-link',
      coord: 'D2',
      initialState: 'open',
      hoverPass: false,
      amphibiousPass: false,
      airPass: false,
      biome: BIOME.CLIFF,
      hazardKind: 'shutter_crush',
      fbKind: 'return_route',
      fbFrom: 'E2',
      fbTo: 'D2',
    });

    const bridgeBand = bridgeBuilt.band;
    const floodBand = floodBuilt.band;
    const galleryBand = galleryBuilt.band;
    const features: AnyCampaignDynamicFeatureSpec[] = [bridgeBuilt.spec, floodBuilt.spec, galleryBuilt.spec];

    const worldEngine = new CampaignWorldDynamicsEngine(campaignMap, {
      scenarioId: 'core-relay-hazards-339',
      features,
      strictValidation: true,
    });
    const probe = createWorldDynamicsTerrainProbe(worldEngine, features);
    const tileCenter = (t: { readonly tx: number; readonly tz: number }) => ({
      x: (t.tx + 0.5) * 2,
      z: (t.tz + 0.5) * 2,
    });

    // 1. Closing shutter / gallery: drop inside closing shutter ejects cleanly to nearest open approach tile BEFORE seal!
    const galleryTile = galleryBand.tiles[Math.floor(galleryBand.tiles.length / 2)];
    const gallerySafeStart = galleryBand.approachTiles.find((t) => probe.isGroundStandable(t.tx, t.tz))!;
    const shutterStartW = tileCenter(gallerySafeStart);
    const shutterMidW = tileCenter(galleryTile);

    const shutterRelay = new CoreRelaySystem({
      playerCommandId: 'glassbone',
      initialLegOrder: 1,
      initialCoreX: shutterStartW.x,
      initialCoreZ: shutterStartW.z,
      initialCoreCoord: 'D2',
      terrainProbe: probe,
      units: [
        relayUnit({
          id: 1,
          type: 'engineer',
          factionId: 'glassbone',
          x: shutterStartW.x,
          z: shutterStartW.z,
          coord: 'D2',
        }),
      ],
    });
    assert.equal(shutterRelay.pickUpCore(1).ok, true);
    shutterRelay.moveUnit(1, shutterMidW.x, shutterMidW.z, 'D2');

    // Shutter starts closing (warning_shutter), then carrier drops Bell inside the gallery!
    assert.equal(worldEngine.triggerFeatureTransition('dyn-closing-shutter', 'sealed'), true);
    assert.equal(worldEngine.getFeatureState('dyn-closing-shutter')?.state, 'warning_shutter');
    const shutterDrop = shutterRelay.destroyUnit(1, 'shutter_closing_drop');
    assert.equal(shutterDrop.ok, true);
    assert.equal(shutterDrop.environmentalRecovery?.relocated, true);
    assert.equal(shutterDrop.environmentalRecovery?.hazardKind, 'closing_shutter');
    assert.equal(shutterDrop.environmentalRecovery?.recoveryKind, 'closing_shutter_eject');

    const shutterTileKeys = new Set(galleryBand.tiles.map((t) => `${t.tx},${t.tz}`));
    const ejectedLoc = shutterDrop.dropLocation!;
    assert.equal(shutterTileKeys.has(`${ejectedLoc.tx},${ejectedLoc.tz}`), false);
    assert.ok(
      galleryBand.approachTiles.some((t) => t.tx === ejectedLoc.tx && t.tz === ejectedLoc.tz),
      'Ejected Bell must land on an open shutter approach tile'
    );

    // Finish sealing the shutter -> Bell remains completely standable and recoverable outside the sealed gallery!
    for (let i = 0; i < 8; i++) worldEngine.step();
    assert.equal(worldEngine.getFeatureState('dyn-closing-shutter')?.state, 'sealed');
    assert.equal(probe.isGroundStandable(ejectedLoc.tx, ejectedLoc.tz), true);
    assert.equal(shutterRelay.auditInvariants().ok, true);

    // 2. Collapsing road / bridge: carrier crosses from solid ground onto open temporary bridge, bridge collapses ->
    // Bell settles on the last stable standable tile on the approachable side!
    const bridgeTile = bridgeBand.tiles[Math.floor(bridgeBand.tiles.length / 2)];
    const bridgeApproach = bridgeBand.approachTiles.find((t) => probe.isGroundStandable(t.tx, t.tz))!;
    const bridgeStartW = tileCenter(bridgeApproach);
    const bridgeMidW = tileCenter(bridgeTile);

    const bridgeRelay = new CoreRelaySystem({
      playerCommandId: 'rustborn',
      initialLegOrder: 3,
      initialCoreX: bridgeStartW.x,
      initialCoreZ: bridgeStartW.z,
      initialCoreCoord: 'C4',
      terrainProbe: probe,
      units: [
        relayUnit({ id: 2, type: 'scout', factionId: 'rustborn', x: bridgeStartW.x, z: bridgeStartW.z, coord: 'C4' }),
      ],
    });
    assert.equal(bridgeRelay.pickUpCore(2).ok, true);
    // Carrier steps onto the still-open temporary bridge, then drops the Bell as the bridge starts collapsing.
    bridgeRelay.moveUnit(2, bridgeMidW.x, bridgeMidW.z, 'C4');
    assert.equal(worldEngine.triggerFeatureTransition('dyn-collapsing-bridge', 'retracted_or_collapsed'), true);
    const bridgeDrop = bridgeRelay.destroyUnit(2, 'bridge_collapse');
    assert.equal(bridgeDrop.ok, true);
    assert.equal(bridgeDrop.environmentalRecovery?.relocated, true);
    assert.equal(bridgeDrop.environmentalRecovery?.hazardKind, 'collapsing_road');
    assert.equal(bridgeDrop.environmentalRecovery?.recoveryKind, 'collapsing_road_settle');
    assert.equal(bridgeDrop.dropLocation?.tx, bridgeApproach.tx);
    assert.equal(bridgeDrop.dropLocation?.tz, bridgeApproach.tz);

    // Complete full bridge collapse -> Bell remains on stable approachable ground!
    for (let i = 0; i < 8; i++) worldEngine.step();
    assert.equal(worldEngine.getFeatureState('dyn-collapsing-bridge')?.state, 'retracted_or_collapsed');
    assert.equal(probe.isGroundStandable(bridgeDrop.dropLocation!.tx, bridgeDrop.dropLocation!.tz), true);
    assert.equal(bridgeRelay.auditInvariants().ok, true);

    // 3. Dropped Bell sitting on dry ford when #339 flood_level rises -> step() auto-relocates to dry bank!
    const floodTile = floodBand.tiles.find((t) => probe.isGroundStandable(t.tx, t.tz))!;
    const floodApproach = floodBand.approachTiles.find((t) => probe.isGroundStandable(t.tx, t.tz))!;
    const floodStartW = tileCenter(floodApproach);
    const floodMidW = tileCenter(floodTile);

    const floodRelay = new CoreRelaySystem({
      playerCommandId: 'chitin',
      initialLegOrder: 2,
      initialCoreX: floodStartW.x,
      initialCoreZ: floodStartW.z,
      initialCoreCoord: 'C3',
      terrainProbe: probe,
      units: [
        relayUnit({ id: 3, type: 'droid', factionId: 'chitin', x: floodStartW.x, z: floodStartW.z, coord: 'C3' }),
      ],
    });
    assert.equal(floodRelay.pickUpCore(3).ok, true);
    floodRelay.moveUnit(3, floodMidW.x, floodMidW.z, 'C3');
    assert.equal(floodRelay.dropCore('tactical_setdown').ok, true);
    assert.equal(floodRelay.getCoreState().tx, floodTile.tx);

    // Now the flood triggers AFTER the drop -> stepping CoreRelaySystem recovers Bell onto dry shore!
    assert.equal(worldEngine.triggerFeatureTransition('dyn-rising-flood', 'flooded'), true);
    for (let i = 0; i < 8; i++) worldEngine.step();
    assert.equal(worldEngine.getFeatureState('dyn-rising-flood')?.state, 'flooded');

    floodRelay.step();
    const afterFlood = floodRelay.getCoreState();
    assert.equal(probe.isWaterTile(afterFlood.tx, afterFlood.tz), false);
    assert.equal(probe.isGroundStandable(afterFlood.tx, afterFlood.tz), true);
    assert.equal(floodRelay.getEnvironmentalRecoveries().at(-1)?.trigger, 'hazard_tick');
    assert.equal(floodRelay.auditInvariants().ok, true);
  });
});

describe('Campaign Core Relay (#349): Joint Control Once, No Auto-Dock, Enemy Exits, and Save/Reload Determinism', () => {
  test('transfers final K-9 Striker to joint control ONCE (preserving Ironbloom selection) and never auto-docks at the white line', () => {
    const { system } = createFiveFactionRelayHarness('ironbloom');
    advanceThroughFirstFourHandoffs(system);

    // Direct executeRelayHandoff on the gate plate is rejected without accepting the gate call.
    system.moveUnit(501, 200, 20, 'C3');
    assert.equal(
      system.executeRelayHandoff({
        plateId: 'plate-ironbloom-to-joint',
        outgoingCarrierUnitId: 501,
      }).code,
      'UNAUTHORIZED_RELAY_ORDER'
    );
    assert.equal(system.getJointControlState().gateCallPending, true);

    // Accept gate call in Ironbloom -> transfers final K-9 Striker into joint control ONCE while keeping existing selection!
    const existingSelection = [501, 502];
    const joint1 = system.acceptGateCallForJointControl({
      playerCommandId: 'ironbloom',
      currentSelectionIds: existingSelection,
    });
    assert.equal(joint1.ok, true);
    assert.equal(joint1.alreadyGranted, false);
    assert.equal(joint1.jointControl.granted, true);
    assert.equal(joint1.jointControl.transferCount, 1);
    assert.equal(joint1.jointControl.selectionPreserved, true);
    assert.deepEqual(joint1.jointControl.selectedUnitIds, [501, 502]);
    assert.equal(joint1.strikerUnit?.jointControlActive, true);

    // Attempting to accept gate call a second time is rejected strictly!
    const joint2 = system.acceptGateCallForJointControl({ playerCommandId: 'ironbloom', currentSelectionIds: [501] });
    assert.equal(joint2.ok, false);
    assert.equal(joint2.alreadyGranted, true);
    assert.equal(joint2.code, 'HANDOFF_ALREADY_COMPLETED');
    assert.equal(system.getJointControlState().transferCount, 1);

    // Move joint Striker directly onto white line AND beside the Yard socket, run 120 ticks + non-docking interactions ->
    // MUST wait for explicit docking order and NEVER auto-dock!
    system.moveUnit(501, 206, 20, 'C2');
    for (let i = 0; i < 120; i++) system.step();
    system.recordNonDockingInteraction('inspect_passenger');
    system.recordNonDockingInteraction('pan_gate');
    system.recordNonDockingInteraction('select_clerk');

    assert.equal(system.getDockingState().atWhiteLine, true);
    assert.equal(system.getDockingState().awaitingExplicitOrder, true);
    assert.equal(system.getDockingState().docked, false);
    assert.equal(system.getDockingState().nonDockingInteractionCount, 3);
    assert.equal(system.getCoreState().state, 'carried');
    assert.equal(system.missionOutcome, 'in_progress');

    // Implicit / unauthorized docking calls are rejected!
    assert.equal(
      system.issueExplicitDockOrder({ unitId: 501, team: 0, explicitReturnOrder: false }).code,
      'UNAUTHORIZED_RELAY_ORDER'
    );
    assert.equal(
      system.issueExplicitDockOrder({ unitId: 502, team: 0, explicitReturnOrder: true }).code,
      'UNAUTHORIZED_RELAY_ORDER'
    );
    assert.equal(
      system.issueExplicitDockOrder({ unitId: 501, team: 1, explicitReturnOrder: true }).code,
      'UNAUTHORIZED_RELAY_ORDER'
    );

    // Explicit player return/docking order commits docking cleanly, irreversibly, and without skirmish bonuses.
    const dock = system.issueExplicitDockOrder({ unitId: 501, team: 0, explicitReturnOrder: true });
    assert.equal(dock.ok, true);
    assert.equal(dock.docked, true);
    assert.equal(dock.docking.irreversible, true);
    assert.equal(dock.missionOutcome, 'victory_docked');
    assert.equal(system.getCoreState().state, 'docked');
    assert.equal(system.getCampaignSocketBonuses(0).industrialOverdrive, false);
    assert.equal(
      system.issueExplicitDockOrder({ unitId: 501, team: 0, explicitReturnOrder: true }).code,
      'ALREADY_DOCKED'
    );
    assert.equal(system.auditInvariants().ok, true);

    // Non-Ironbloom campaign (Glassbone): accepting gate call selects the final K-9 Striker directly (and spawns fresh Striker if substitute arrived!).
    const { system: glassboneSys } = createFiveFactionRelayHarness('glassbone');
    advanceThroughFirstFourHandoffs(glassboneSys);
    glassboneSys.destroyUnit(501, 'west_gate_fire');
    glassboneSys.moveUnit(502, 160, 20, 'A3');
    assert.equal(glassboneSys.pickUpCore(502).ok, true); // Anvil tank substitute carries Bell to gate
    glassboneSys.moveUnit(502, 200, 20, 'C3');

    const gbJoint = glassboneSys.acceptGateCallForJointControl({
      playerCommandId: 'glassbone',
      currentSelectionIds: [101],
    });
    assert.equal(gbJoint.ok, true);
    assert.equal(gbJoint.freshReplacementSpawned, true);
    assert.equal(gbJoint.strikerUnit?.type, 'droid');
    assert.equal(gbJoint.strikerUnit?.displayName, 'K-9 Striker');
    assert.equal(gbJoint.jointControl.selectionPreserved, false);
    assert.deepEqual(gbJoint.jointControl.selectedUnitIds, [gbJoint.strikerUnit!.id]);
    assert.equal(glassboneSys.getCoreCount(), 1);
  });

  test('handles enemy Bell theft with interception + recovery before exit, and clean mission defeat upon exit departure', () => {
    // 1. Enemy seizes dropped Bell, moves toward Credit Arch exit -> intercepted & recovered before departure!
    const { system, bus } = createFiveFactionRelayHarness('ironbloom');
    advanceThroughFirstFourHandoffs(system);
    system.moveUnit(501, 180, 30, 'B4');
    assert.equal(system.destroyUnit(501, 'receiver_raid').ok, true);
    assert.equal(system.getCoreState().state, 'dropped');

    system.moveUnit(901, 180, 30, 'B4');
    const enemyGrab = system.pickUpCore(901);
    assert.equal(enemyGrab.ok, true);
    assert.equal(enemyGrab.isEnemySteal, true);
    assert.equal(system.getCoreState().state, 'stolen_by_enemy');
    assert.equal(system.getCoreState().activeEnemyExitId, 'exit-ironbloom-credit-arch');
    assert.equal(system.getUnit(901)?.effectiveSpeed, 5.0 * CORE_RELAY_CARRIER_SPEED_MULT);
    assert.equal(system.getBeaconVisibility().exposed, true);

    // Move enemy part-way toward exit (200, 60), then player intercepts and destroys enemy before exit!
    system.moveUnit(901, 192, 46, 'A4');
    assert.equal(system.missionOutcome, 'in_progress');
    const intercept = system.destroyUnit(901, 'intercepted_before_arch');
    assert.equal(intercept.ok, true);
    assert.equal(intercept.wasEnemyIntercept, true);
    assert.equal(system.getCoreState().state, 'dropped');
    assert.equal(system.getCoreState().interceptionCount, 1);
    assert.equal(system.missionOutcome, 'in_progress');

    // Friendly Anvil Tank recovers Bell and finishes gate handoff + explicit dock cleanly!
    system.moveUnit(502, 192, 46, 'A4');
    assert.equal(system.pickUpCore(502).ok, true);
    assert.equal(system.getCoreState().recoveryCount, 1);
    system.moveUnit(502, 200, 20, 'C3');
    const jointAfterRecover = system.acceptGateCallForJointControl({
      playerCommandId: 'ironbloom',
      currentSelectionIds: [502],
    });
    assert.equal(jointAfterRecover.ok, true);
    assert.equal(
      system.issueExplicitDockOrder({
        unitId: jointAfterRecover.strikerUnit!.id,
        team: 0,
        explicitReturnOrder: true,
      }).missionOutcome,
      'victory_docked'
    );
    assert.equal(
      bus.getHistory().some((e) => e.kind === 'order.docking_committed'),
      true
    );

    // 2. Enemy escapes through marked exit -> clean mission defeat!
    const { system: defeatSys, bus: defeatBus } = createFiveFactionRelayHarness('ironbloom');
    advanceThroughFirstFourHandoffs(defeatSys);
    defeatSys.moveUnit(501, 190, 45, 'A4');
    defeatSys.destroyUnit(501, 'ambush');
    defeatSys.moveUnit(901, 190, 45, 'A4');
    assert.equal(defeatSys.pickUpCore(901).ok, true);
    defeatSys.moveUnit(901, 200, 60, 'A4'); // Reaches exit-ironbloom-credit-arch (radius 5)

    assert.equal(defeatSys.getCoreState().state, 'departed_enemy_exit');
    assert.equal(defeatSys.missionOutcome, 'defeat_enemy_exit');
    assert.equal(defeatSys.departedExitId, 'exit-ironbloom-credit-arch');
    assert.ok(defeatSys.defeatReason?.includes('exit-ironbloom-credit-arch'));
    assert.equal(defeatSys.pickUpCore(502).code, 'MISSION_ALREADY_ENDED');
    const defeatEvent = defeatBus.getHistory().find((e) => e.kind === 'completion.mission_finished');
    assert.equal(defeatEvent?.payload.outcome, 'defeat');
  });

  test('save and reload preserves exact custody leg, carrier, drop position, completed handoffs, and joint-control flag with zero hash drift', () => {
    const { system } = createFiveFactionRelayHarness('ironbloom');
    assert.equal(system.pickUpCore(101).ok, true);
    runRelayHandoffSteps(system, [FIRST_FOUR_PLATE_STEPS[0]]);
    system.moveUnit(201, 66, 24, 'D3');
    system.step();
    system.step();
    system.dropCore('mid_leg_save_drop');

    const midSnap = JSON.parse(JSON.stringify(system.serializeState()));
    const midHash = system.computeStateHash();

    const restored = new CoreRelaySystem({
      scenarioId: 'day-12-full-relay',
      playerCommandId: 'ironbloom',
      playerTeam: 0,
      plates: createDefaultRelayPlates(),
      enemyExits: createDefaultEnemyExits(),
      dockingLine: createDefaultDockingLine(),
    });
    assert.equal(restored.restoreState(midSnap), true);
    assert.equal(restored.computeStateHash(), midHash);
    assert.deepEqual(restored.serializeState(), system.serializeState());
    assert.equal(restored.getCoreState().activeLegOrder, 2);
    assert.equal(restored.getCoreState().carrierUnitId, null);
    assert.equal(restored.getCoreState().state, 'dropped');
    assert.equal(restored.getHandoffHistory().length, 1);
    assert.deepEqual(restored.getCoreState().lastDropLocation, system.getCoreState().lastDropLocation);
    assert.equal(restored.getJointControlState().granted, false);

    // Run identical commands on both original and restored instances through Leg 6 joint control & explicit docking!
    const finishFromLeg2 = (sys: CoreRelaySystem): string => {
      assert.equal(sys.pickUpCore(201).ok, true);
      runRelayHandoffSteps(sys, FIRST_FOUR_PLATE_STEPS.slice(1));
      sys.moveUnit(501, 200, 20, 'C3');
      assert.equal(
        sys.acceptGateCallForJointControl({ playerCommandId: 'ironbloom', currentSelectionIds: [501, 502] }).ok,
        true
      );
      sys.step();
      return sys.computeStateHash();
    };

    const preDockHashOrig = finishFromLeg2(system);
    const preDockHashRestored = finishFromLeg2(restored);
    assert.equal(preDockHashRestored, preDockHashOrig);
    assert.notEqual(preDockHashOrig, midHash);

    // Save & reload again right at the white line under joint control (before explicit docking) -> zero drift!
    const jointSnap = JSON.parse(JSON.stringify(system.serializeState()));
    const restoredAtLine = new CoreRelaySystem({
      scenarioId: 'day-12-full-relay',
      playerCommandId: 'ironbloom',
      playerTeam: 0,
      plates: createDefaultRelayPlates(),
      enemyExits: createDefaultEnemyExits(),
      dockingLine: createDefaultDockingLine(),
    });
    assert.equal(restoredAtLine.restoreState(jointSnap), true);
    assert.equal(restoredAtLine.computeStateHash(), preDockHashOrig);
    assert.equal(restoredAtLine.getJointControlState().granted, true);
    assert.equal(restoredAtLine.getJointControlState().transferCount, 1);
    assert.equal(restoredAtLine.getDockingState().docked, false);
    assert.equal(restoredAtLine.getDockingState().awaitingExplicitOrder, true);

    assert.equal(system.issueExplicitDockOrder({ unitId: 501, team: 0, explicitReturnOrder: true }).ok, true);
    assert.equal(restoredAtLine.issueExplicitDockOrder({ unitId: 501, team: 0, explicitReturnOrder: true }).ok, true);
    assert.equal(restoredAtLine.computeStateHash(), system.computeStateHash());
    assert.notEqual(restoredAtLine.computeStateHash(), preDockHashOrig);
    assert.equal(restoredAtLine.auditInvariants().ok, true);
  });
});
