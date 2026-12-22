/**
 * Deterministic end-to-end scenario demonstrations for #338:
 *  1. Lost bike (Glassbone 01: medicine courier destroyed at seep lip -> cargo drops on last
 *     standable tile -> blocked compulsory drop activates documented return route -> surviving
 *     bike recovers & delivers without duplicating rewards).
 *  2. Stranded bus (Ironbloom 01: separated K-9 & Cybertruck search party -> hidden contacts
 *     never leak -> scan alone rejected -> live witnesses un-stall May & Brother -> anti-shield
 *     guard blocks civilian meat-shielding -> both buses roll through Gate 47).
 *  3. Order issued during a conversation (Glassbone 01 side street: urgent move order mid-line
 *     immediately honors input, drops optional speech cleanly, archives unread verbatim text +
 *     sound descriptions, preserves errand state, and proves reversible bay-return & single reward).
 *
 * Pure deterministic module: zero DOM, storage, fs, net, engine, ui, factionLore, or i18n imports.
 */

import {
  createCampaignKnowledgeViewer,
  type CampaignKnowledgeSimLike,
  type CampaignKnowledgeWorld,
} from '../knowledgeGate.js';
import { CampaignActorsController } from './couriersAndRescues.js';
import type {
  CampaignActorInvariantReport,
  CarriedObjectRecord,
  CivilianShieldCheckResult,
  ConversationRecord,
  HandoverWitnessResult,
  KnowledgeGateContext,
  PartySubGroupRecord,
  ProjectedVisibleActorSnapshot,
  ProtectedCivilianRecord,
  ReversibleErrandRecord,
  StandabilityGridAdapter,
  StandableLocation,
  StoredConversationEntry,
} from './types.js';

interface CircleFog {
  readonly circles: Array<{ readonly x: number; readonly z: number; readonly r: number }>;
  readonly sim: CampaignKnowledgeSimLike;
  readonly world: CampaignKnowledgeWorld;
  readonly ctx: KnowledgeGateContext;
}

function createDemoKnowledgeContext(
  scenarioId: string,
  initialCircles: readonly { readonly x: number; readonly z: number; readonly r: number }[],
  worldOverrides?: Partial<CampaignKnowledgeWorld>
): CircleFog {
  const circles = initialCircles.map((c) => ({ ...c }));
  const fog = {
    isWorldVisible: (wx: number, wz: number): boolean => circles.some((c) => Math.hypot(wx - c.x, wz - c.z) <= c.r),
  };
  const sim: CampaignKnowledgeSimLike = {
    tick: 10,
    time: 0.5,
    tileSize: 2,
    localTeam: 0,
    playerTeam: 0,
    fog,
    getTeamFog: (team: number) => (team === 0 ? fog : null),
    units: [],
  };
  const world: CampaignKnowledgeWorld = {
    scenarioId,
    clues: worldOverrides?.clues ?? [],
    contacts: worldOverrides?.contacts ?? [],
    structures: worldOverrides?.structures ?? [],
    bridges: worldOverrides?.bridges ?? [],
    publicDispatches: worldOverrides?.publicDispatches ?? [],
    sensoryCues: worldOverrides?.sensoryCues ?? [],
    activeScans: worldOverrides?.activeScans ?? [],
    teamLedgers: worldOverrides?.teamLedgers ?? {},
  };
  const viewer = createCampaignKnowledgeViewer({ viewerTeam: 0, mode: 'player' });
  return { circles, sim, world, ctx: { sim, world, viewer } };
}

// =============================================================================
// Demonstration 1: Lost Bike (Glassbone 01 · Blackout Megaplex)
// =============================================================================

export interface LostBikeDemonstrationResult {
  readonly controller: CampaignActorsController;
  readonly deathPos: { readonly x: number; readonly z: number };
  readonly droppedLocation: StandableLocation | null;
  readonly dropTileIsStandable: boolean;
  readonly returnRouteActivated: boolean;
  readonly recoveredByUnitId: number | null;
  readonly deliveredViaReturnRoute: boolean;
  readonly deliveredObject: CarriedObjectRecord | null;
  readonly retryDuplicateBlocked: boolean;
  readonly rewardPayoutCount: number;
  readonly partyWasSeparated: boolean;
  readonly invariantReport: CampaignActorInvariantReport;
}

/**
 * Glassbone 01 ("The long way round"):
 * - Yellow Delta-Bike carries the sealed medicine packet (`ordinary_cargo`), Blue Delta-Bike holds D4.
 * - Yellow bike rides from C4 standable street onto the unstandable fallen-avenue seep lip and falls.
 * - Medicine packet drops onto the last standable tile (NOT in the seep).
 * - Compulsory drop at revolving glass doors (C1) is blocked -> activates documented return route to D1.
 * - Blue bike recovers the packet, witnesses Night intake handover with live sight, delivers via return route.
 * - Restoring a checkpoint and attempting delivery again never pays the reward twice.
 */
export function runLostBikeDemonstration(): LostBikeDemonstrationResult {
  // Fallen avenue seep trench occupies x in [26..38], z in [36..44] (impassable/unstandable).
  const isInsideSeep = (x: number, z: number): boolean => x >= 26 && x <= 38 && z >= 36 && z <= 44;
  const grid: StandabilityGridAdapter = {
    tileSize: 2,
    isWorldStandable: (x: number, z: number) => !isInsideSeep(x, z),
  };

  const controller = new CampaignActorsController(
    {
      scenarioId: 'glassbone-01',
      commandId: 'glassbone',
      playerTeam: 0,
      units: [
        {
          id: 101,
          callsign: 'Yellow Delta-Bike',
          type: 'scout',
          team: 0,
          x: 30,
          z: 56,
          hp: 110,
          maxHp: 110,
          speed: 7.2,
        },
        {
          id: 102,
          callsign: 'Blue Delta-Bike',
          type: 'scout',
          team: 0,
          x: 46,
          z: 50,
          hp: 110,
          maxHp: 110,
          speed: 7.2,
        },
      ],
      partyGroups: [
        {
          id: 'courier-lane',
          label: 'Packet Courier',
          sectorCoord: 'C5',
          unitIds: [101],
          objectiveTag: 'deliver-medicine',
        },
        {
          id: 'eye-relay',
          label: 'Street-Eye Escort',
          sectorCoord: 'D4',
          unitIds: [102],
          objectiveTag: 'bridge-street-eyes',
        },
      ],
      objects: [
        {
          id: 'sealed-medicine-packet',
          label: 'Sealed Medicine Packet',
          objectClass: 'ordinary_cargo',
          cargoKind: 'medicine',
          initialCoord: 'C5',
          initialX: 30,
          initialZ: 56,
          initialCarrierUnitId: 101,
          compulsoryDropCoord: 'C1',
          compulsoryDropX: 30,
          compulsoryDropZ: 12,
          returnRoute: {
            routeId: 'yellow-threshold-intake',
            label: 'Yellow threshold to Night intake (D1)',
            returnCoord: 'D1',
            returnX: 46,
            returnZ: 12,
            waypoints: ['D4', 'D3', 'D2', 'D1'],
          },
          deliveryRewardId: 'glassbone-01-medicine-delivered',
        },
      ],
    },
    { standabilityGrid: grid }
  );

  const fogState = createDemoKnowledgeContext('glassbone-01', [
    { x: 30, z: 48, r: 14 },
    { x: 46, z: 50, r: 14 },
  ]);

  // Step 1: Separated party active (Yellow bike at C4 standable street, Blue bike holding D4).
  controller.moveUnit(101, 30, 48, 'C4');
  const partyWasSeparated = controller.isPartySeparated();
  controller.saveCheckpoint('deck-lit');

  // Step 2: Yellow bike skids onto the unstandable seep lip at B3/C3 and is destroyed.
  const deathPos = { x: 32, z: 40 };
  controller.moveUnit(101, deathPos.x, deathPos.z, 'C3');
  controller.destroyUnit(101, 'seep_edge_ambush');

  const afterDrop = controller.getCarriedObject('sealed-medicine-packet');
  const droppedLocation = afterDrop?.lastSafeDrop ?? null;
  const dropTileIsStandable = Boolean(droppedLocation && grid.isWorldStandable?.(droppedLocation.x, droppedLocation.z));

  // Step 3: Revolving glass doors at C1 block the freight fork -> documented return route to D1 activates.
  const rerouted = controller.markCompulsoryDropBlocked(
    'sealed-medicine-packet',
    'revolving_glass_doors_block_freight_fork'
  );
  const returnRouteActivated = Boolean(rerouted?.returnRouteActive && rerouted.activeDestinationCoord === 'D1');

  // Step 4: Blue bike rides to the last standable tile, recovers the packet, and delivers via D1 return route.
  controller.moveUnit(102, droppedLocation?.x ?? 30, droppedLocation?.z ?? 48, 'C4');
  const pickup = controller.pickUpObject('sealed-medicine-packet', 102);
  const recoveredByUnitId = pickup.ok ? 102 : null;

  controller.moveUnit(102, 46, 12, 'D1');
  fogState.circles.push({ x: 46, z: 12, r: 14 });
  const delivery = controller.deliverObject('sealed-medicine-packet', 102, {
    knowledgeCtx: fogState.ctx,
    handoverRequest: {
      id: 'handover-night-intake',
      kind: 'cargo_handover',
      discoveryText: 'Night clerk signed for Asta medicine packet across the yellow threshold.',
    },
  });

  // Step 5: Prove checkpoint retry cannot duplicate the delivery reward.
  const snapshotBeforeRetry = controller.serializeState();
  controller.restoreCheckpoint('deck-lit');
  const dupPayout = controller.grantOneTimeReward('glassbone-01-medicine-delivered', 'retry_duplicate_check');
  controller.restoreState(snapshotBeforeRetry, true);

  return {
    controller,
    deathPos,
    droppedLocation,
    dropTileIsStandable,
    returnRouteActivated,
    recoveredByUnitId,
    deliveredViaReturnRoute: delivery.delivered && delivery.viaReturnRoute,
    deliveredObject: delivery.object,
    retryDuplicateBlocked: !dupPayout.granted && dupPayout.alreadyPaid,
    rewardPayoutCount: controller.getRewardPayoutCount('glassbone-01-medicine-delivered'),
    partyWasSeparated,
    invariantReport: controller.auditInvariants(fogState.ctx),
  };
}

// =============================================================================
// Demonstration 2: Stranded Bus (Ironbloom 01 · Triad Foundry Sand Fan)
// =============================================================================

export interface StrandedBusDemonstrationResult {
  readonly controller: CampaignActorsController;
  readonly partyGroupsAtSplit: readonly PartySubGroupRecord[];
  readonly partyWasSeparated: boolean;
  readonly beforeSightProjection: ProjectedVisibleActorSnapshot;
  readonly scanOnlyMayAttempt: HandoverWitnessResult;
  readonly mayWitnessResult: HandoverWitnessResult;
  readonly brotherWitnessResult: HandoverWitnessResult;
  readonly shieldRoleAttempt: CivilianShieldCheckResult;
  readonly shieldDamageAttempt: {
    readonly appliedDamage: number;
    readonly rejectedAsShield: boolean;
    readonly code: 'CIVILIAN_SHIELD_FORBIDDEN' | null;
  };
  readonly mayFinal: ProtectedCivilianRecord | null;
  readonly brotherFinal: ProtectedCivilianRecord | null;
  readonly springClipObject: CarriedObjectRecord | null;
  readonly invariantReport: CampaignActorInvariantReport;
}

/**
 * Ironbloom 01 ("Six minutes past"):
 * - Separated search party: West group (Striker 1) goes to May's lay-by (B3);
 *   East group (Strikers 2 & 3 + Cybertruck) goes to Brother's pit (D4).
 * - Proves hidden contacts at D4 do not leak prior to sight and radar scan alone cannot verify May's driver.
 * - Proves story-protected buses cannot be assigned or spent as meat shields (`CIVILIAN_SHIELD_FORBIDDEN`).
 * - Witnesses May & Brother, completes Tack's 8-second repair hold, un-stalls both, rolls both through Gate 47.
 */
export function runStrandedBusDemonstration(): StrandedBusDemonstrationResult {
  const controller = new CampaignActorsController({
    scenarioId: 'ironbloom-01',
    commandId: 'ironbloom',
    playerTeam: 0,
    units: [
      {
        id: 201,
        callsign: 'K-9 Striker 1',
        type: 'droid',
        team: 0,
        x: 24,
        z: 16,
        hp: 90,
        maxHp: 90,
        speed: 5.5,
        vehicleHeightClass: 'low',
      },
      {
        id: 202,
        callsign: 'K-9 Striker 2',
        type: 'droid',
        team: 0,
        x: 30,
        z: 18,
        hp: 90,
        maxHp: 90,
        speed: 5.5,
        vehicleHeightClass: 'low',
      },
      {
        id: 203,
        callsign: 'K-9 Striker 3',
        type: 'droid',
        team: 0,
        x: 32,
        z: 18,
        hp: 90,
        maxHp: 90,
        speed: 5.5,
        vehicleHeightClass: 'low',
      },
      {
        id: 204,
        callsign: 'Cybertruck',
        type: 'scout',
        team: 0,
        x: 34,
        z: 20,
        hp: 180,
        maxHp: 180,
        speed: 6.4,
        vehicleHeightClass: 'tall',
      },
      // Hidden scrap-gang units at Brother's pit (D4) — unseen at start.
      {
        id: 901,
        callsign: 'Pit Cutter A',
        type: 'droid',
        team: 1,
        x: 52,
        z: 46,
        hp: 80,
        maxHp: 80,
        speed: 3.5,
        concealed: true,
      },
      {
        id: 902,
        callsign: 'Beacon Walker',
        type: 'scout',
        team: 1,
        x: 54,
        z: 44,
        hp: 120,
        maxHp: 120,
        speed: 4.0,
        stealthed: true,
      },
    ],
    partyGroups: [
      { id: 'search-west', label: 'May Lay-by Scout', sectorCoord: 'B2', unitIds: [201], objectiveTag: 'find-may' },
      {
        id: 'search-east',
        label: 'Pit Rescue Detachment',
        sectorCoord: 'C2',
        unitIds: [202, 203, 204],
        objectiveTag: 'free-brother',
      },
    ],
    objects: [
      {
        id: 'brother-spring-clip',
        label: 'Spring clip scratched BROTHER',
        objectClass: 'ordinary_cargo',
        cargoKind: 'spring_clip',
        initialCoord: 'B3',
        initialX: 24,
        initialZ: 34,
      },
    ],
    civilians: [
      {
        id: 'bus-may',
        name: 'Shift Bus May',
        role: 'bus',
        team: 0,
        protectionPolicy: 'story_protected',
        cannotActAsShield: true,
        briefingDeclaredMortality: false,
        coord: 'B3',
        x: 24,
        z: 34,
        hp: 400,
        maxHp: 400,
        initialState: 'stalled',
        publicLineCoord: 'B2',
        publicLineX: 24,
        publicLineZ: 22,
        extractionCoord: 'B1',
        extractionX: 24,
        extractionZ: 10,
        extractionRadius: 4,
        requiresWitnessToUnstall: true,
        escortProximityRadius: 8,
        unstallRewardId: 'ironbloom-01-may-unstalled',
        extractionRewardId: 'ironbloom-01-may-gate47',
      },
      {
        id: 'bus-brother',
        name: 'Shift Bus Brother',
        role: 'bus',
        team: 0,
        protectionPolicy: 'story_protected',
        cannotActAsShield: true,
        briefingDeclaredMortality: false,
        coord: 'D4',
        x: 52,
        z: 46,
        hp: 360,
        maxHp: 360,
        initialState: 'waiting_for_recovery',
        publicLineCoord: 'B2',
        publicLineX: 24,
        publicLineZ: 22,
        extractionCoord: 'B1',
        extractionX: 24,
        extractionZ: 10,
        extractionRadius: 4,
        requiresWitnessToUnstall: true,
        escortProximityRadius: 8,
        repairHoldSec: 8,
        startsHidden: true,
        unstallRewardId: 'ironbloom-01-brother-unstalled',
        extractionRewardId: 'ironbloom-01-brother-gate47',
      },
    ],
  });

  // Start with sight only near Gate 47 / Parade road plus a radar scan over B3 (not live witness sight!).
  const fogState = createDemoKnowledgeContext('ironbloom-01', [{ x: 26, z: 16, r: 10 }], {
    activeScans: [{ id: 'scan-layby', team: 0, x: 24, z: 34, radius: 10, life: 10 }],
  });

  // Verify hidden contacts at D4 (and unseen Brother bus) do NOT leak prior to sight.
  const beforeSightProjection = controller.projectForViewer(fogState.ctx);

  // Radar scan alone at B3 must NOT verify the relief driver or spring clip handover.
  const scanOnlyMayAttempt = controller.verifyHandoverWitness(
    {
      id: 'may-relief-driver-scan-check',
      kind: 'identify_driver',
      subjectId: 'bus-may',
      coord: 'B3',
      x: 24,
      z: 34,
      discoveryText: 'Relief driver steps down with BROTHER spring clip.',
    },
    fogState.ctx
  );

  // Split party simultaneously: West group reaches May at B3; East group advances toward Brother's pit at D4.
  controller.moveUnit(201, 24, 34, 'B3');
  controller.moveUnit(202, 50, 46, 'D4');
  controller.moveUnit(203, 52, 48, 'D4');
  controller.moveUnit(204, 48, 42, 'D4');
  const partyGroupsAtSplit = controller.getPartyGroups();
  const partyWasSeparated = controller.isPartySeparated();

  // Bring live allied sight onto both B3 and D4.
  fogState.circles.push({ x: 24, z: 34, r: 12 }, { x: 52, z: 46, r: 12 });

  // Witness May, pick up the BROTHER spring clip, and un-stall May to Parade road (B2).
  const mayWitnessResult = controller.witnessCivilian('bus-may', fogState.ctx);
  controller.pickUpObject('brother-spring-clip', 201);
  controller.unstallCivilian('bus-may', fogState.ctx);
  controller.moveCivilian('bus-may', 24, 22, 'B2', 201);

  // Prove neither bus can be assigned or spent as a combat meat shield.
  const shieldRoleAttempt = controller.assignCivilianRole('bus-may', 'meat_shield');
  const shieldDmg = controller.resolveIncomingDamageForCivilian('bus-brother', 95, {
    meantForEscortUnitId: 202,
  });

  // Witness Brother at D4 and stand beside the bus for Tack's 8-second repair hold (160 ticks @ 50ms).
  const brotherWitnessResult = controller.witnessCivilian('bus-brother', fogState.ctx);
  for (let i = 0; i < 160; i++) {
    controller.step(50);
  }
  controller.unstallCivilian('bus-brother', fogState.ctx);

  // Both buses roll through Gate 47 (B1) under escort.
  const mayGate = controller.moveCivilian('bus-may', 24, 10, 'B1', 201);
  const brotherGate = controller.moveCivilian('bus-brother', 24, 10, 'B1', 202);

  return {
    controller,
    partyGroupsAtSplit,
    partyWasSeparated,
    beforeSightProjection,
    scanOnlyMayAttempt,
    mayWitnessResult,
    brotherWitnessResult,
    shieldRoleAttempt,
    shieldDamageAttempt: {
      appliedDamage: shieldDmg.appliedDamage,
      rejectedAsShield: shieldDmg.rejectedAsShield,
      code: shieldDmg.code,
    },
    mayFinal: mayGate.civilian,
    brotherFinal: brotherGate.civilian,
    springClipObject: controller.getCarriedObject('brother-spring-clip'),
    invariantReport: controller.auditInvariants(fogState.ctx),
  };
}

// =============================================================================
// Demonstration 3: Order Issued During a Conversation (Field Guide Rule 5)
// =============================================================================

export interface OrderDuringConversationDemoResult {
  readonly controller: CampaignActorsController;
  readonly urgentOrderHonoredImmediately: boolean;
  readonly duplicateOrderBlocked: boolean;
  readonly conversationAfterOrder: ConversationRecord | null;
  readonly storedUnreadEntries: readonly StoredConversationEntry[];
  readonly fullConversationLog: readonly StoredConversationEntry[];
  readonly errandPreservedDuringRedirect: ReversibleErrandRecord | null;
  readonly errandAfterBayReturn: ReversibleErrandRecord | null;
  readonly errandAfterReacceptAndComplete: ReversibleErrandRecord | null;
  readonly secondCompletionRewardBlocked: boolean;
  readonly rewardPayoutCount: number;
  readonly invariantReport: CampaignActorInvariantReport;
}

/**
 * Glassbone 01 side street ("A sale at one in the morning"):
 * - Blue Delta-Bike accepts the wax-record errand at Records booth (B5).
 * - Proprietor begins a 3-line optional speech with verbatim text + sound descriptions.
 * - Mid-line, player issues an urgent move order to dodge the washhouse steam plume via Salt alley (E5).
 * - Order is honored immediately on the same tick (zero input block), duplicate dispatch is blocked,
 *   optional voice drops cleanly, unread lines are archived verbatim in log, and the active errand is intact.
 * - Also demonstrates reversible return to departure bay, clean re-accept, and single-payout completion.
 */
export function runOrderDuringConversationDemonstration(): OrderDuringConversationDemoResult {
  const controller = new CampaignActorsController({
    scenarioId: 'glassbone-01-side-street',
    commandId: 'glassbone',
    playerTeam: 0,
    units: [
      {
        id: 301,
        callsign: 'Blue Delta-Bike',
        type: 'scout',
        team: 0,
        x: 18,
        z: 60,
        hp: 110,
        maxHp: 110,
        speed: 7.2,
      },
    ],
    objects: [
      {
        id: 'wax-record-dema-sol',
        label: 'Wax Record (Study for Two Railings)',
        objectClass: 'ordinary_cargo',
        cargoKind: 'wax_record',
        initialCoord: 'B5',
        initialX: 18,
        initialZ: 60,
        departureBayCoord: 'B5',
        departureBayX: 18,
        departureBayZ: 60,
        compulsoryDropCoord: 'E4',
        compulsoryDropX: 54,
        compulsoryDropZ: 48,
        deliveryRewardId: 'hinge-deck-or-battery',
        physicalRuleNote: 'Washhouse steam at D5 warps the wax record; route via Salt alley (E5) to keep intact.',
      },
    ],
    errands: [
      {
        id: 'sale-one-am',
        title: 'A sale at one in the morning',
        callerName: 'Records Booth Proprietor',
        acceptCoord: 'B5',
        acceptX: 18,
        acceptZ: 60,
        departureBayCoord: 'B5',
        departureBayX: 18,
        departureBayZ: 60,
        deliveryCoord: 'E4',
        deliveryX: 54,
        deliveryZ: 48,
        parcelId: 'wax-record-dema-sol',
        rewardId: 'hinge-deck-or-battery',
        rewardSummary: 'Maintenance cart holds hinge deck down or yields spare battery.',
        waitsForDeliberateAction: true,
        durationSec: 90,
        physicalRule: 'Keep the wax record out of rising washhouse heat by detouring through Salt alley.',
      },
    ],
  });

  // Accept errand on deliberate contact with the records booth at B5.
  controller.acceptErrand('sale-one-am', 301);

  // Start optional 3-line conversation from the records booth proprietor.
  controller.startConversation({
    id: 'records-proprietor-chat',
    title: 'Last pressing for the cassette baths',
    optional: true,
    coord: 'B5',
    x: 18,
    z: 60,
    linkedErrandId: 'sale-one-am',
    lines: [
      {
        id: 'line-1',
        speaker: 'Records Proprietor',
        verbatimText: 'Watch the washhouse vent on the corner; the heat will bend that wax flat.',
        soundDescription: 'Warm steam hiss from the washhouse grating.',
        durationMs: 2500,
      },
      {
        id: 'line-2',
        speaker: 'Records Proprietor',
        verbatimText: 'Take Salt Alley behind the hotel if the fan stalls.',
        soundDescription: 'Rattling metal fan vanes overhead.',
        durationMs: 2500,
      },
      {
        id: 'line-3',
        speaker: 'Records Proprietor',
        verbatimText: 'Tell the baths it is the last live pressing of Dema Sol.',
        soundDescription: 'Soft needle crackle from the booth turntable.',
        durationMs: 2500,
      },
    ],
  });

  // Advance partway through line 1 (500ms < 2500ms).
  for (let i = 0; i < 10; i++) controller.step(50);

  // Issue an urgent move/redirect order mid-line!
  const urgentOrder = controller.issueUnitOrder(301, {
    orderId: 'order-dodge-washhouse-plume',
    kind: 'move',
    targetX: 54,
    targetZ: 60,
    targetCoord: 'E5',
    urgent: true,
    abandonActiveErrand: false,
  });

  // Re-issuing the exact same orderId must NEVER double-dispatch.
  const dupOrder = controller.issueUnitOrder(301, {
    orderId: 'order-dodge-washhouse-plume',
    kind: 'move',
    targetX: 54,
    targetZ: 60,
    targetCoord: 'E5',
    urgent: true,
  });

  // Advance more ticks to confirm dropped conversation does not resume or emit extra lines.
  for (let i = 0; i < 10; i++) controller.step(50);

  const conversationAfterOrder = controller.getConversation('records-proprietor-chat');
  const fullConversationLog = controller.getConversationLog();
  const storedUnreadEntries = fullConversationLog.filter((e) => e.deliveryStatus === 'stored_unread');
  const errandPreservedDuringRedirect = controller.getErrand('sale-one-am');

  // Demonstrate reversible return to departure bay (B5), then clean re-accept & completion with one-time reward.
  controller.moveUnit(301, 18, 60, 'B5');
  const bayReturn = controller.returnErrandToDepartureBay('sale-one-am', 301);
  const errandAfterBayReturn = bayReturn.errand;

  controller.acceptErrand('sale-one-am', 301);
  controller.moveUnit(301, 54, 48, 'E4');
  const completion = controller.completeErrand('sale-one-am', 301);

  // Attempting to pay the same reward a second time must be blocked.
  const secondPayout = controller.grantOneTimeReward('hinge-deck-or-battery', 'repeat_errand_attempt');

  return {
    controller,
    urgentOrderHonoredImmediately: urgentOrder.honored && urgentOrder.order?.targetCoord === 'E5',
    duplicateOrderBlocked: !dupOrder.honored && dupOrder.duplicateBlocked,
    conversationAfterOrder,
    storedUnreadEntries,
    fullConversationLog,
    errandPreservedDuringRedirect,
    errandAfterBayReturn,
    errandAfterReacceptAndComplete: completion.errand,
    secondCompletionRewardBlocked: !secondPayout.granted && secondPayout.alreadyPaid,
    rewardPayoutCount: controller.getRewardPayoutCount('hinge-deck-or-battery'),
    invariantReport: controller.auditInvariants(),
  };
}
