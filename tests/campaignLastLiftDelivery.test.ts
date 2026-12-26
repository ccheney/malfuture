import { SAVE_VERSION } from '../src/game/sim/saveVersion.js';
import assert from 'node:assert/strict';
import { describe, test } from 'vite-plus/test';
import { CAMPAIGN_AUDIO_CUE_MAP } from '../src/engine/campaign/audioCueSheet.js';
import { CAMPAIGN_SCORE_TRACK_MAP } from '../src/engine/campaign/scoreCatalog.js';
import { CAMPAIGN_SFX_CATALOG_MAP } from '../src/engine/campaign/sfxCatalog.js';
import { VOICE_LINE_BY_ID } from '../src/engine/campaign/voiceCatalog.js';
import {
  captureCampaignCheckpointBundle,
  createCampaignCheckpointStore,
  resolveRestartOptions,
  saveCampaignCheckpointToStore,
  type CampaignCheckpointSimLike,
} from '../src/game/campaign/checkpoints.js';
import { CAMPAIGN_ENDING } from '../src/game/campaign/ending.js';
import { createCampaignEventBus } from '../src/game/campaign/events.js';
import {
  CAMPAIGN_LAST_LIFT_COMMITTED_EVENT_ID,
  FractureStageController,
  LAST_LIFT_ASCENT_DURATION_MS,
  LAST_LIFT_CLOSING_BEATS,
  LAST_LIFT_DELIVERY_RULES,
  LAST_LIFT_EPILOGUE_STAGE_ORDER,
  LAST_LIFT_PICTURE_REST_MS,
  LAST_LIFT_REFLECTION_HOLD_MS,
  LastLiftDeliveryController,
  buildEpilogueStages,
  buildRoadLiftSpec,
  recordLastLiftCommitmentInCheckpointStore,
  resolveLastLiftCarryover,
  resolveLastLiftOutcome,
  serializeLastLiftCheckpoint,
  validateLastLiftDeliveryContracts,
  verifyLastLiftCheckpoint,
  type LastLiftEpilogueStageId,
} from '../src/game/campaign/finale/index.js';
import {
  createFreshCampaignProfileStore,
  recordMissionVictory,
  startCampaignRun,
  type CampaignProfileStore,
} from '../src/game/campaign/profiles.js';
import { CampaignScenarioEngine, computeCanonicalHash } from '../src/game/campaign/runtime/scenarioEngine.js';
import {
  CAMPAIGN_COMMAND_ORDER,
  CAMPAIGN_ENDING_ID,
  DEFAULT_CHECKPOINT_PRESERVED_FIELDS,
  makeMissionId,
  type CampaignCommandId,
  type CampaignMissionIndex,
} from '../src/game/campaign/types.js';
import { generateMap } from '../src/game/mapGen.js';
import {
  ASCENDANCE_DURATION,
  MAX_VAULT_CORES,
  RELIC_CARRIER_SPEED_MULT,
  RelicSystem,
  getVaultTierSpecs,
  type RelicSimLike,
} from '../src/game/relicSystem.js';

function assertCueExistsInPackagedCatalogs(cueId: string, context: string): void {
  const exists =
    CAMPAIGN_AUDIO_CUE_MAP.has(cueId) || CAMPAIGN_SFX_CATALOG_MAP.has(cueId) || VOICE_LINE_BY_ID.has(cueId);
  assert.equal(exists, true, `Audio cue "${cueId}" (${context}) must exist in packaged #346/#347/#348 catalogs`);
}

function unlockCommandThroughMissionNine(
  baseStore: CampaignProfileStore,
  commandId: CampaignCommandId
): CampaignProfileStore {
  let store = baseStore;
  for (let i = 1; i <= 9; i++) {
    const res = recordMissionVictory(store, {
      missionId: makeMissionId(commandId, i as CampaignMissionIndex),
      timestampIso: `2026-06-01T0${i}:00:00.000Z`,
    });
    store = res.store;
  }
  return store;
}

function hashSkirmishMapSnapshot(mapId: string, seed: number): string {
  const map = generateMap(mapId, seed);
  return computeCanonicalHash({
    mapId,
    seed,
    size: map.size,
    heightSample: Array.from(map.heights.slice(0, 512)),
    biomeSample: Array.from(map.biomes.slice(0, 512)),
    spawns: map.spawns,
    crystalCount: map.initialCrystals.length,
    salvageCount: map.salvageNodes.length,
    propCount: map.props.length,
    relicSpawns: map.relicSpawns,
  });
}

function createMinimalRelicSimForTest(): RelicSimLike {
  return {
    time: 0,
    tick: 0,
    gameOver: false,
    winner: null,
    victoryReason: null,
    mutators: { relics: true, relicVictory: true },
    map: {
      size: 192,
      spawns: [
        { tx: 20, tz: 20 },
        { tx: 160, tz: 160 },
      ],
    } as never,
    teams: [
      { id: 0, faction: 'ironbloom', defeated: false, credits: 1000, alloy: 200 } as never,
      { id: 1, faction: 'glassbone', defeated: false, credits: 1000, alloy: 200 } as never,
    ],
    units: [],
    buildings: [
      { id: 1, type: 'yard', team: 0, hp: 2000, maxHp: 2000, complete: true, x: 40, z: 40 } as never,
      { id: 2, type: 'tech', team: 0, hp: 1000, maxHp: 1000, complete: true, x: 52, z: 40 } as never,
    ],
    popups: [],
    isEnemyTeam: (a: number, b: number) => a !== b,
    _getAlliance: (t: number) => t,
  };
}

function createLastLiftCheckpointSim(commandId: CampaignCommandId): CampaignCheckpointSimLike {
  const runtime = new CampaignScenarioEngine({
    id: CAMPAIGN_ENDING_ID,
    title: 'Last lift bell commitment',
    commandId,
    objectives: [
      { id: 'ring-freight-bell', title: 'Ring the brass freight bell', priority: 'primary', kind: 'choice' },
    ],
    checkpoints: [
      {
        id: 'before-freight-bell',
        label: 'Before ringing the brass freight bell',
        beforeIrreversibleEventId: CAMPAIGN_LAST_LIFT_COMMITTED_EVENT_ID,
        preservedFields: DEFAULT_CHECKPOINT_PRESERVED_FIELDS,
        preventDuplicateFavorPayout: true,
      },
    ],
  });
  return {
    tick: 120,
    time: 6.0,
    campaignRuntime: runtime,
    serializeState: () => ({ v: SAVE_VERSION, mapgenVersion: 1, tick: 120, teams: [{ id: 0, defeated: false }] }),
    restoreState: () => true,
  };
}

describe('Last Lift Delivery (#403) — Acceptance Check 1: Active-Road Two Groups, Reversible Reservation, Bell Commit & Zero Pressure', () => {
  test('exposes strictly the 2 groups for the active road, rejects all 8 options from other roads, and enforces zero countdown/score/forced rescue/shield', () => {
    const audit = validateLastLiftDeliveryContracts();
    assert.equal(audit.ok, true, `Unexpected contract violations: ${JSON.stringify(audit.violations)}`);

    for (const commandId of CAMPAIGN_COMMAND_ORDER) {
      const delivery = new LastLiftDeliveryController({ playerCommandId: commandId });
      const roadSpec = delivery.getRoadLiftSpec();
      const groups = delivery.getAvailableGroups();
      const endingRoad = CAMPAIGN_ENDING.roadChoices[commandId];

      assert.equal(groups.length, 2, `${commandId} must expose strictly 2 passenger groups`);
      assert.equal(roadSpec.roadName, endingRoad.roadName);
      assert.equal(roadSpec.gridCoord, endingRoad.gridCoord);
      assert.equal(roadSpec.otherFourRoadsHidden, true);
      assert.equal(roadSpec.otherFourRoadsChosenGroups, null);
      assert.deepEqual(
        groups.map((g) => g.optionId),
        endingRoad.options.map((o) => o.id)
      );
      assert.ok(groups.every((g) => g.commandId === commandId && g.canUseAsShield === false));

      const rules = delivery.getDeliveryRules();
      assert.equal(rules, LAST_LIFT_DELIVERY_RULES);
      assert.equal(rules.countdownSec, null);
      assert.equal(rules.scorePoints, null);
      assert.equal(rules.forcedRescue, false);
      assert.equal(rules.canUseAsShield, false);
      assert.equal(rules.requiresOtherFactionWins, false);
      assert.equal(rules.withheldSixthEnding, false);

      // Every option from the other 4 roads is rejected across listen, reserve, and bell ring!
      for (const otherCmd of CAMPAIGN_COMMAND_ORDER) {
        if (otherCmd === commandId) continue;
        for (const foreignOpt of CAMPAIGN_ENDING.roadChoices[otherCmd].options) {
          assert.equal(delivery.listenToGroup(foreignOpt.id).code, 'WRONG_ROAD_OPTION');
          assert.equal(delivery.reserveGroup(foreignOpt.id).code, 'WRONG_ROAD_OPTION');
          assert.equal(delivery.ringFreightBell({ optionId: foreignOpt.id }).code, 'WRONG_ROAD_OPTION');
        }
      }
      assert.equal(delivery.listenToGroup('nonexistent-option').code, 'UNKNOWN_OPTION');
      assert.equal(
        delivery.attemptUsePassengerAsShield(groups[0].optionId).code,
        'PASSENGERS_CANNOT_BE_USED_AS_SHIELD'
      );
      assert.equal(delivery.attemptUsePassengerAsShield(groups[0].optionId).canUseAsShield, false);
      assert.equal(delivery.auditInvariants().ok, true);
    }
  });

  test('lets player listen to both groups, wait indefinitely, reserve Group A, reverse to Group B, release back, and commit ONLY by ringing the brass bell', () => {
    const delivery = new LastLiftDeliveryController({ playerCommandId: 'ironbloom' });
    const [dies, shop] = delivery.getAvailableGroups();

    // Listen to both waiting groups (verbatim transcripts & silent-play descriptions)
    const callA = delivery.listenToGroup(dies.optionId);
    assert.equal(callA.ok, true);
    assert.equal(callA.bothGroupsHeard, false);
    assert.ok(callA.group!.callTurns.some((t) => t.line.includes('Take the dies.')));

    const callB = delivery.listenToGroup(shop.optionId);
    assert.equal(callB.ok, true);
    assert.equal(callB.bothGroupsHeard, true);
    assert.deepEqual(callB.heardOptionIds, [dies.optionId, shop.optionId]);
    assert.ok(callB.group!.callTurns.some((t) => t.line.includes('Ask him what you make it in.')));

    // Cannot ring bell without an active reservation at the operating booth
    assert.equal(delivery.ringFreightBell().code, 'NO_RESERVATION');

    // Reserve Group A -> still uncommitted
    const resA = delivery.reserveGroup(dies.optionId);
    assert.equal(resA.ok, true);
    assert.equal(resA.reservedOptionId, dies.optionId);
    assert.equal(resA.reversedFromOptionId, null);
    assert.equal(resA.committed, false);

    // Reverse reservation directly to Group B
    const resB = delivery.reserveGroup(shop.optionId);
    assert.equal(resB.ok, true);
    assert.equal(resB.reservedOptionId, shop.optionId);
    assert.equal(resB.reversedFromOptionId, dies.optionId);
    assert.equal(resB.reservationReversalCount, 1);
    assert.equal(resB.committed, false);

    // Move away from booth before ringing the bell -> gives the card back!
    const released = delivery.releaseReservation('moved_away');
    assert.equal(released.ok, true);
    assert.equal(released.releasedOptionId, shop.optionId);
    assert.equal(released.reservedOptionId, null);
    assert.equal(released.cardReturnCount, 1);
    assert.equal(delivery.ringFreightBell().code, 'NO_RESERVATION');

    // Re-reserve Group B, then wait 2,400 ticks (120 seconds) — NEVER auto-commits or penalizes!
    assert.equal(delivery.reserveGroup(shop.optionId).ok, true);
    for (let i = 0; i < 2400; i++) delivery.step();

    const waitState = delivery.getChoiceState();
    assert.equal(waitState.phase, 'passenger_choice');
    assert.equal(waitState.waitElapsedTicks, 2400);
    assert.equal(waitState.waitElapsedMs, 120_000);
    assert.equal(waitState.committed, false);
    assert.equal(waitState.bellRung, false);
    assert.equal(waitState.countdownSec, null);
    assert.equal(waitState.scorePoints, null);
    assert.equal(waitState.forcedRescue, false);
    assert.equal(waitState.canUseAsShield, false);

    // Implicit bell ring or mismatched optionId rejected
    assert.equal(delivery.ringFreightBell({ explicitBellRing: false }).code, 'EXPLICIT_BELL_RING_REQUIRED');
    assert.equal(delivery.ringFreightBell({ optionId: dies.optionId }).code, 'RESERVATION_MISMATCH');
    assert.equal(delivery.getChoiceState().committed, false);

    // Explicit bell ring commits ONCE and locks reservation/reversal/double bell!
    const committed = delivery.ringFreightBell({ explicitBellRing: true });
    assert.equal(committed.ok, true);
    assert.equal(committed.committed, true);
    assert.equal(committed.bellRingCount, 1);
    assert.equal(committed.phase, 'lift_ascent');
    assert.equal(committed.committedOptionId, shop.optionId);
    assert.deepEqual(committed.freightCard?.heardOptionIds, [shop.optionId, dies.optionId]);

    assert.equal(delivery.ringFreightBell().code, 'ALREADY_COMMITTED');
    assert.equal(delivery.reserveGroup(dies.optionId).code, 'ALREADY_COMMITTED');
    assert.equal(delivery.releaseReservation().code, 'ALREADY_COMMITTED');
    assert.equal(delivery.getChoiceState().bellRingCount, 1);
    assert.equal(delivery.auditInvariants().ok, true);
  });
});

describe('Last Lift Delivery (#403) — Acceptance Check 2: All 10 Outcomes, Local Modifiers & #331 Profile Manifest Parity', () => {
  test('verifies all 10 outcomes across all 5 commands including Venn, Rill, Tik, growers/lodgers, and printed street / 1..9 tractor bells', () => {
    const resolvedOutcomeIds = new Set<string>();

    // 1. Ironbloom (dies & shop) x Venn alive vs dead + Apricot Street
    for (const optionId of ['ironbloom-lift-dies', 'ironbloom-lift-shop'] as const) {
      const alive = resolveLastLiftOutcome('ironbloom', optionId, resolveLastLiftCarryover({ vennAlive: true }))!;
      const dead = resolveLastLiftOutcome('ironbloom', optionId, resolveLastLiftCarryover({ vennAlive: false }))!;
      resolvedOutcomeIds.add(alive.outcomeId);
      assert.equal(alive.localModifierDetails.vennAlive, true);
      assert.equal(alive.localModifierDetails.weightReader, 'Chair Venn');
      assert.equal(dead.localModifierDetails.vennAlive, false);
      assert.equal(dead.localModifierDetails.weightReader, 'Green driving instructor');
      assert.equal(alive.localModifierDetails.apricotStreetName, 'Apricot Street');
      assert.equal(alive.localModifierDetails.tackLegsMissing, 3);
      assert.equal(alive.localModifierDetails.twoLoadsFit, false);
      assert.ok(alive.localModifierSummary.includes('Chair Venn whispers the old gate weight'));
      assert.ok(dead.localModifierSummary.includes('green driving instructor reads'));

      const closingAlive = buildEpilogueStages('ironbloom', alive, resolveLastLiftCarryover({ vennAlive: true }))[2];
      const closingDead = buildEpilogueStages('ironbloom', dead, resolveLastLiftCarryover({ vennAlive: false }))[2];
      assert.ok(closingAlive.narration.includes('Chair Venn'));
      assert.ok(closingAlive.narration.includes('Apricot Street'));
      assert.ok(closingDead.narration.includes('without Venn'));
    }

    // 2. Glassbone (racks & charts) x Rill kept voice vs silent + staircase continuity
    for (const optionId of ['glassbone-lift-racks', 'glassbone-lift-charts'] as const) {
      const voiced = resolveLastLiftOutcome(
        'glassbone',
        optionId,
        resolveLastLiftCarryover({ rillKeptVoice: true, staircaseAccountSettled: true })
      )!;
      const silent = resolveLastLiftOutcome(
        'glassbone',
        optionId,
        resolveLastLiftCarryover({ rillKeptVoice: false, staircaseAccountSettled: false })
      )!;
      resolvedOutcomeIds.add(voiced.outcomeId);
      assert.equal(voiced.localModifierDetails.rillKeptVoice, true);
      assert.equal(voiced.localModifierDetails.cardNumberReader, 'Rill (aloud, mouth wide open)');
      assert.equal(silent.localModifierDetails.rillKeptVoice, false);
      assert.equal(silent.localModifierDetails.cardNumberReader, 'Pell (stamped in silence)');
      assert.equal(
        voiced.localModifierDetails.keyboardSender,
        optionId === 'glassbone-lift-racks' ? 'young dispatch office' : 'retired hospital wing'
      );
      assert.ok(voiced.localModifierSummary.includes('mouth wide open'));
      assert.ok(voiced.localModifierSummary.includes('staircase'));
    }

    // 3. Chitin (Long Mother & nursery) — Tik NEVER visible during ascent; private "For you" letter reveals her ride
    const chMother = resolveLastLiftOutcome('chitin', 'chitin-lift-long-mother', resolveLastLiftCarryover())!;
    const chNursery = resolveLastLiftOutcome('chitin', 'chitin-lift-nursery', resolveLastLiftCarryover())!;
    resolvedOutcomeIds.add(chMother.outcomeId);
    resolvedOutcomeIds.add(chNursery.outcomeId);
    assert.equal(chMother.tikVisibleDuringAscent, false);
    assert.equal(chNursery.tikVisibleDuringAscent, false);
    assert.equal(chMother.localModifierDetails.tikSlabLocation, 'across_the_gap_with_nursery');
    assert.equal(chNursery.localModifierDetails.tikSlabLocation, 'across_the_gap_with_long_mother');
    assert.equal(chMother.localModifierDetails.tikPrivateNote, 'For you');
    assert.equal(chMother.localModifierDetails.sharedWithChorus, false);
    assert.ok(chMother.arrivalOutcome.includes('silver fish'));
    assert.ok(chNursery.arrivalOutcome.includes('rattles all the spoons'));

    const chMotherClose = buildEpilogueStages('chitin', chMother, resolveLastLiftCarryover())[2];
    const chNurseryClose = buildEpilogueStages('chitin', chNursery, resolveLastLiftCarryover())[2];
    assert.ok(chMotherClose.narration.includes('warm nursery you left across the gap'));
    assert.ok(chNurseryClose.narration.includes('Long Mother waiting across the gap'));
    assert.ok(chMotherClose.narration.includes('"For you."'));
    assert.ok(chMotherClose.narration.includes('fold it back up'));

    // 4. Aurelia (pots/growers & children) — Gale's chair always arrives + hotel lodgers continuity
    for (const optionId of ['aurelia-lift-pots', 'aurelia-lift-children'] as const) {
      const withPlate = resolveLastLiftOutcome(
        'aurelia',
        optionId,
        resolveLastLiftCarryover({ hotelLodgersGaleNameplate: true })
      )!;
      const lobbyShifts = resolveLastLiftOutcome(
        'aurelia',
        optionId,
        resolveLastLiftCarryover({ hotelLodgersGaleNameplate: false })
      )!;
      resolvedOutcomeIds.add(withPlate.outcomeId);
      assert.equal(withPlate.localModifierDetails.galeGuestChairArrives, true);
      assert.equal(withPlate.localModifierDetails.guestChairClassification, 'part of the room');
      assert.equal(withPlate.localModifierDetails.hotelLodgersGaleNameplate, true);
      assert.equal(lobbyShifts.localModifierDetails.hotelLodgersGaleNameplate, false);
      assert.ok(withPlate.localModifierSummary.includes('hotel lodgers'));
      const closing = buildEpilogueStages('aurelia', withPlate, resolveLastLiftCarryover())[2];
      assert.ok(closing.narration.includes('They wore the same gold face.'));
      assert.ok(closing.narration.includes('what you can see from your window'));
      assert.ok(
        optionId === 'aurelia-lift-pots'
          ? closing.narration.includes('interviewing station children over the radio')
          : closing.narration.includes('crowd round June’s receiver')
      );
    }

    // 5. Rustborn (school & kitchen) — printed street name + exact tractor bell count 1..9!
    const rbSchool = resolveLastLiftOutcome(
      'rustborn',
      'rustborn-lift-school',
      resolveLastLiftCarryover({ printedStreetName: 'NO END', survivingTractorCount: 7 })
    )!;
    resolvedOutcomeIds.add(rbSchool.outcomeId);
    assert.equal(rbSchool.localModifierDetails.printedStreetName, 'NO END');
    assert.equal(rbSchool.localModifierDetails.schoolBellCount, 0);
    assert.equal(rbSchool.localModifierDetails.soilVessel, 'hubcap and return truck');
    assert.ok(rbSchool.arrivalOutcome.includes('name of the pickle'));
    assert.ok(
      buildEpilogueStages(
        'rustborn',
        rbSchool,
        resolveLastLiftCarryover({ printedStreetName: 'NO END' })
      )[2].narration.includes('addressed directly to "NO END"')
    );

    // Exhaustively check every surviving tractor count 1..9 (plus clamp 0->1 and 15->9) for kitchen bell count!
    for (const [raw, expected] of [
      [0, 1],
      [1, 1],
      [2, 2],
      [3, 3],
      [4, 4],
      [5, 5],
      [6, 6],
      [7, 7],
      [8, 8],
      [9, 9],
      [15, 9],
    ] as const) {
      const carry = resolveLastLiftCarryover({ printedStreetName: 'END INN', survivingTractorCount: raw });
      const rbKitchen = resolveLastLiftOutcome('rustborn', 'rustborn-lift-kitchen', carry)!;
      resolvedOutcomeIds.add(rbKitchen.outcomeId);
      assert.equal(rbKitchen.localModifierDetails.survivingTractorCount, expected);
      assert.equal(rbKitchen.localModifierDetails.schoolBellCount, expected);
      assert.equal(rbKitchen.localModifierDetails.coilPanBellContinues, true);
      assert.equal(rbKitchen.localModifierDetails.printedStreetName, 'END INN');
      assert.equal(rbKitchen.localModifierDetails.soilVessel, 'baking tray');
      assert.ok(rbKitchen.arrivalOutcome.includes(`${expected} ${expected === 1 ? 'time' : 'times'}`));
    }

    // All 10 distinct outcomes accounted for!
    assert.equal(resolvedOutcomeIds.size, 10);
  });

  test('commits ONE CampaignFreightManifestCard via #331 recordLastFreightCard preserving both heard calls and isolating each command on first play and replay', () => {
    let store = createFreshCampaignProfileStore('2026-06-01T00:00:00.000Z');
    store = unlockCommandThroughMissionNine(store, 'glassbone');
    store = startCampaignRun(store, {
      commandId: 'glassbone',
      kind: 'ending',
      scenarioId: CAMPAIGN_ENDING_ID,
      runId: 'gb-last-lift-1',
      timestampIso: '2026-06-01T10:00:00.000Z',
    }).store;

    const firstPlay = new LastLiftDeliveryController({
      playerCommandId: 'glassbone',
      profile: store.commands.glassbone,
      dockedAtIso: '2026-06-01T10:05:00.000Z',
    });
    const [racks, charts] = firstPlay.getAvailableGroups();
    assert.equal(firstPlay.listenToGroup(racks.optionId).ok, true);
    assert.equal(firstPlay.listenToGroup(charts.optionId).ok, true);
    assert.equal(firstPlay.reserveGroup(racks.optionId).ok, true);

    const commitRes = firstPlay.ringFreightBell({
      profileStore: store,
      timestampIso: '2026-06-01T10:08:00.000Z',
    });
    assert.equal(commitRes.ok, true);
    assert.ok(commitRes.profileStore);
    store = commitRes.profileStore!;

    // Single committed manifest preserves chosen option AND both heard calls (`heardOptionIds.length === 2`)!
    const gbProfile = store.commands.glassbone;
    assert.equal(gbProfile.endingCompleted, true);
    assert.equal(gbProfile.chosenLiftOptionId, racks.optionId);
    assert.equal(gbProfile.lastFreightCard?.optionId, racks.optionId);
    assert.equal(gbProfile.lastFreightCard?.heardOptionIds.length, 2);
    assert.ok(gbProfile.lastFreightCard?.heardOptionIds.includes(racks.optionId));
    assert.ok(gbProfile.lastFreightCard?.heardOptionIds.includes(charts.optionId));
    assert.equal(gbProfile.lastFreightCard?.replayCount, 0);

    // Other 4 commands remain 100% untouched and uncompleted!
    for (const otherCmd of CAMPAIGN_COMMAND_ORDER) {
      if (otherCmd === 'glassbone') continue;
      assert.equal(store.commands[otherCmd].endingCompleted, false);
      assert.equal(store.commands[otherCmd].chosenLiftOptionId, null);
      assert.equal(store.commands[otherCmd].lastFreightCard, null);
      assert.deepEqual(store.commands[otherCmd].completedMissionIds, []);
    }

    // On replay choosing the alternate option, original committed manifest stays intact while replayCount increments!
    const replay = new LastLiftDeliveryController({
      playerCommandId: 'glassbone',
      profile: store.commands.glassbone,
    });
    assert.equal(replay.listenToGroup(charts.optionId).ok, true);
    assert.equal(replay.reserveGroup(charts.optionId).ok, true);
    const replayCommit = replay.ringFreightBell({
      profileStore: store,
      isReplay: true,
      timestampIso: '2026-06-02T10:08:00.000Z',
    });
    assert.equal(replayCommit.ok, true);
    assert.equal(replayCommit.preservedOriginalChoice, true);
    assert.equal(replayCommit.profileStore!.commands.glassbone.chosenLiftOptionId, racks.optionId);
    assert.equal(replayCommit.profileStore!.commands.glassbone.lastFreightCard?.optionId, racks.optionId);
    assert.equal(replayCommit.profileStore!.commands.glassbone.lastFreightCard?.heardOptionIds.length, 2);
    assert.equal(replayCommit.profileStore!.commands.glassbone.lastFreightCard?.replayCount, 1);
  });
});

describe('Last Lift Delivery (#403) — Acceptance Check 3: Free-Camera & Reflection Reveal, Three-Part Epilogue & Real Audio Cues', () => {
  test('chains from completed #402 FractureStageController, reveals broken Vesper by free camera pan OR reflection/reduced-motion, and stages all 3 epilogue parts with real #346/#347/#348 cues', () => {
    // 1. Complete #402 FractureStageController and hand off via fromFractureStage()
    const fracture = new FractureStageController({ playerCommandId: 'aurelia', reducedMotion: false });
    assert.equal(fracture.acceptGateCall().ok, true);
    assert.equal(fracture.issueExplicitDockOrder({ explicitReturnOrder: true }).ok, true);
    fracture.advance(40_000);
    assert.equal(fracture.phase, 'fractured_complete');

    const bus = createCampaignEventBus({ scenarioId: CAMPAIGN_ENDING_ID, commandId: 'aurelia' });
    const firedStages: LastLiftEpilogueStageId[] = [];
    const emittedCues: string[] = [];

    const freeCam = LastLiftDeliveryController.fromFractureStage(fracture, {
      eventBus: bus,
      onEpilogueStage: (stage) => firedStages.push(stage.id),
      onAudioCue: (cues) => emittedCues.push(...cues),
    });

    const [pots, children] = freeCam.getAvailableGroups();
    freeCam.listenToGroup(pots.optionId);
    freeCam.listenToGroup(children.optionId);
    freeCam.reserveGroup(pots.optionId);
    assert.equal(freeCam.ringFreightBell().ok, true);
    assert.equal(freeCam.phase, 'lift_ascent');
    assert.equal(freeCam.getWorldRevealState().directCutToSpace, false);

    // Advance freight shaft ascent -> enters world_reveal (NOT directly to space!)
    freeCam.advance(LAST_LIFT_ASCENT_DURATION_MS);
    assert.equal(freeCam.phase, 'world_reveal');
    assert.equal(freeCam.getWorldRevealState().ascentCompleted, true);
    assert.equal(freeCam.getWorldRevealState().brokenWorldRevealed, false);

    // Path A: Free camera pan past the highway sign reveals broken Vesper!
    const panRes = freeCam.panCameraPastHighwaySign({ panYawDeg: 42, panDistanceTiles: 14 });
    assert.equal(panRes.ok, true);
    assert.equal(panRes.brokenWorldRevealed, true);
    assert.equal(panRes.revealMethod, 'free_camera_pan');
    assert.equal(panRes.highwaySignPassed, true);
    assert.equal(panRes.clerkOpenedOfficeBlind, false);
    assert.equal(freeCam.getWorldRevealState().vesperPolarWoundsCount, 3);

    // Picture rests for LAST_LIFT_PICTURE_REST_MS before entering Month 11 Containment
    freeCam.advance(LAST_LIFT_PICTURE_REST_MS);
    assert.equal(freeCam.phase, 'epilogue');
    assert.equal(freeCam.getEpilogueProgress().activeStageId, 'month11_containment');

    // Step through all 3 epilogue stages and inspect projections
    const stages = freeCam.getEpilogueStages()!;
    assert.deepEqual(
      stages.map((s) => s.id),
      [...LAST_LIFT_EPILOGUE_STAGE_ORDER]
    );
    assert.equal(stages[0].explainsSkirmishCoreRules, true);
    assert.equal(stages[0].skirmishCoreRulesBridge?.ascendanceDurationSec, 300);
    assert.deepEqual(stages[0].skirmishCoreRulesBridge?.safeSocketBuildings, ['yard', 'tech']);
    assert.equal(Object.keys(stages[0].fiveCommandContributions!).length, 5);
    assert.ok(stages[1].disputeReports!.forgeDispatch.includes('loaned safety case'));
    assert.ok(stages[1].disputeReports!.siveOrtStatement.includes('I knew his name so I said it'));
    assert.equal(stages[2].closingBeatKind, 'inquiry');

    // Advance past Month 11 containment -> Hospital Dispute -> Personal Closing -> Completed
    freeCam.advance(stages[0].durationMs);
    assert.equal(freeCam.getEpilogueProgress().activeStageId, 'hospital_dispute');
    freeCam.advance(stages[1].durationMs);
    assert.equal(freeCam.getEpilogueProgress().activeStageId, 'personal_closing');
    freeCam.advance(stages[2].durationMs);

    assert.equal(freeCam.phase, 'completed_ready_for_menu');
    assert.deepEqual(firedStages, [...LAST_LIFT_EPILOGUE_STAGE_ORDER]);
    assert.equal(freeCam.getEpilogueProgress().allStagesCompleted, true);
    assert.equal(freeCam.getAfterActionPhoto()?.originalPunchedDiskPresent, true);
    assert.equal(freeCam.getAfterActionPhoto()?.diskWeightKg, 31);
    assert.equal(freeCam.auditInvariants().ok, true);

    // 2. Path B (Staying with the car -> clerk opens office blind reflection reveal) & Reduced Motion!
    const stayCar = new LastLiftDeliveryController({ playerCommandId: 'chitin', reducedMotion: false });
    const [lm] = stayCar.getAvailableGroups();
    stayCar.reserveGroup(lm.optionId);
    stayCar.ringFreightBell();
    stayCar.advance(LAST_LIFT_ASCENT_DURATION_MS);
    assert.equal(stayCar.phase, 'world_reveal');

    // Player stays beside the car without panning -> clerk opens office blind after hold!
    stayCar.advance(LAST_LIFT_REFLECTION_HOLD_MS);
    assert.equal(stayCar.getWorldRevealState().brokenWorldRevealed, true);
    assert.equal(stayCar.getWorldRevealState().revealMethod, 'window_reflection');
    assert.equal(stayCar.getWorldRevealState().clerkOpenedOfficeBlind, true);
    assert.equal(stayCar.getWorldRevealState().highwaySignPassed, false);

    // Reduced-motion mode ALWAYS holds static fixed view and uses window reflection (zero sweep/shake)!
    const rmDelivery = new LastLiftDeliveryController({ playerCommandId: 'rustborn', reducedMotion: true });
    const [school, kitchen] = rmDelivery.getAvailableGroups();
    assert.equal(rmDelivery.projectPresentation().cameraMode, 'static_fixed_view');
    rmDelivery.reserveGroup(kitchen.optionId);
    rmDelivery.ringFreightBell();
    assert.equal(rmDelivery.projectPresentation().phase, 'lift_ascent');
    assert.equal(rmDelivery.projectPresentation().directCutToSpace, false);
    rmDelivery.advance(LAST_LIFT_ASCENT_DURATION_MS);

    const hashBeforeProj = rmDelivery.computeStateHash();
    const rmReveal = rmDelivery.panCameraPastHighwaySign({ panYawDeg: 60 });
    assert.equal(rmReveal.ok, true);
    assert.equal(rmReveal.revealMethod, 'window_reflection');
    assert.equal(rmReveal.clerkOpenedOfficeBlind, true);
    assert.equal(rmReveal.reducedMotionFallbackUsed, true);

    const rmProj = rmDelivery.projectPresentation({ reducedMotion: true });
    assert.equal(rmProj.cameraMode, 'static_fixed_view');
    assert.equal(rmProj.transitionKind, 'crossfade');
    assert.equal(rmProj.cameraShakeEnabled, false);
    assert.equal(rmProj.cameraSweepEnabled, false);
    assert.equal(rmProj.cameraShakeIntensity, 0);
    assert.equal(rmProj.directCutToSpace, false);
    assert.ok(rmProj.captions.length >= 2);
    assert.notEqual(rmDelivery.computeStateHash(), hashBeforeProj); // state changed from panCameraPastHighwaySign

    // Hearing the unchosen call post-commit preserves both heard calls WITHOUT mutating committedOptionId!
    const lateListen = rmDelivery.listenToGroup(school.optionId);
    assert.equal(lateListen.ok, true);
    assert.equal(lateListen.committedManifestMutated, false);
    assert.equal(rmDelivery.getFreightManifestCard()?.optionId, kitchen.optionId);
    assert.equal(rmDelivery.getFreightManifestCard()?.heardOptionIds.length, 2);

    // Explicit proceedToEpilogue() + accessibility toggle
    const epStart = rmDelivery.proceedToEpilogue();
    assert.equal(epStart.ok, true);
    assert.equal(epStart.phase, 'epilogue');
    assert.equal(epStart.activeStageId, 'month11_containment');

    const hashDuringProj = rmDelivery.computeStateHash();
    rmDelivery.projectPresentation({ reducedMotion: true });
    assert.equal(rmDelivery.computeStateHash(), hashDuringProj, 'projectPresentation must stay pure read-only');
    rmDelivery.configureAccessibility({ reducedMotion: false, subtitlesEnabled: true, audioDescriptionsEnabled: true });
    assert.equal(rmDelivery.reducedMotion, false);
    assert.equal(rmDelivery.auditInvariants().ok, true);

    // Explicit revealBrokenWorldInReflection() in standard mode opens the office blind directly
    const explicitReflect = new LastLiftDeliveryController({ playerCommandId: 'glassbone', reducedMotion: false });
    const [racks] = explicitReflect.getAvailableGroups();
    explicitReflect.reserveGroup(racks.optionId);
    explicitReflect.ringFreightBell();
    explicitReflect.advance(LAST_LIFT_ASCENT_DURATION_MS);
    const refRes = explicitReflect.revealBrokenWorldInReflection();
    assert.equal(refRes.ok, true);
    assert.equal(refRes.revealMethod, 'window_reflection');
    assert.equal(refRes.clerkOpenedOfficeBlind, true);
    assert.equal(explicitReflect.projectPresentation().cameraMode, 'office_window_reflection');

    // 3. Validate EVERY single audio cue ID across ALL 5 commands, ALL 10 outcomes, and ALL 3 epilogue chapters!
    for (const cueId of emittedCues) {
      assertCueExistsInPackagedCatalogs(cueId, 'emitted live cue');
    }
    for (const commandId of CAMPAIGN_COMMAND_ORDER) {
      const road = buildRoadLiftSpec(commandId);
      assertCueExistsInPackagedCatalogs(road.familiarHomeSoundCueId, `${commandId} home sound`);
      for (const group of road.options) {
        for (const cueId of group.audioCueIds) {
          assertCueExistsInPackagedCatalogs(cueId, `${commandId}/${group.optionId} group call`);
        }
        const outcome = resolveLastLiftOutcome(commandId, group.optionId)!;
        for (const cueId of outcome.audioCueIds) {
          assertCueExistsInPackagedCatalogs(cueId, `${commandId}/${group.optionId} outcome`);
        }
        const epStages = buildEpilogueStages(commandId, outcome, resolveLastLiftCarryover());
        assert.equal(epStages[2].closingBeatKind, LAST_LIFT_CLOSING_BEATS[commandId]);
        for (const st of epStages) {
          assert.ok(
            CAMPAIGN_SCORE_TRACK_MAP.has(st.scoreTrackId) || CAMPAIGN_AUDIO_CUE_MAP.has(st.scoreCueId),
            `Score track "${st.scoreTrackId}" / "${st.scoreCueId}" missing for ${commandId}/${st.id}`
          );
          for (const cueId of st.audioCueIds) {
            assertCueExistsInPackagedCatalogs(cueId, `${commandId}/${st.id}`);
          }
        }
      }
    }
  });
});

describe('Last Lift Delivery (#403) — Acceptance Check 4: Pre/Post-Commitment Resume & Skirmish-Safe Menu Return', () => {
  test('resumes cleanly BEFORE ringing the bell (restoring heard calls & reservation for reversal and single commit) and rejects tampered checkpoints', () => {
    const live = new LastLiftDeliveryController({
      playerCommandId: 'rustborn',
      carryover: { printedStreetName: 'NO END', survivingTractorCount: 8 },
    });
    const [school, kitchen] = live.getAvailableGroups();
    live.listenToGroup(school.optionId);
    live.listenToGroup(kitchen.optionId);
    live.reserveGroup(school.optionId);
    live.advance(25_000);

    const preCp = live.captureCheckpoint('before-freight-bell');
    assert.equal(preCp.commitmentSide, 'pre_commitment');
    const serialized = serializeLastLiftCheckpoint(preCp);
    const expectedHash = live.computeStateHash();

    // Tampered checkpoint JSON rejected cleanly
    const tampered = serialized.replace('"reservationCount":1', '"reservationCount":9');
    const badVerify = verifyLastLiftCheckpoint(tampered);
    assert.equal(badVerify.ok, false);
    if (!badVerify.ok) assert.equal(badVerify.code, 'CHECKSUM_MISMATCH');

    const restored = new LastLiftDeliveryController({
      playerCommandId: 'rustborn',
      carryover: { printedStreetName: 'NO END', survivingTractorCount: 8 },
    });
    const restoreRes = restored.restoreCheckpoint(serialized);
    assert.equal(restoreRes.ok, true);
    assert.equal(restoreRes.commitmentSide, 'pre_commitment');
    assert.equal(restoreRes.bellRingCount, 0);
    assert.equal(restoreRes.committedOptionId, null);
    assert.equal(restored.computeStateHash(), expectedHash);

    // Restored state preserves both heard calls and Group A reservation, allowing reversal to Group B & single bell commit!
    assert.equal(restored.getChoiceState().bothGroupsHeard, true);
    assert.equal(restored.getChoiceState().reservedOptionId, school.optionId);
    const reversed = restored.reserveGroup(kitchen.optionId);
    assert.equal(reversed.ok, true);
    assert.equal(reversed.reversedFromOptionId, school.optionId);

    const committed = restored.ringFreightBell();
    assert.equal(committed.ok, true);
    assert.equal(committed.bellRingCount, 1);
    assert.equal(committed.committedOptionId, kitchen.optionId);
    assert.equal(committed.outcome?.localModifierDetails.schoolBellCount, 8);
    assert.equal(restored.auditInvariants().ok, true);
  });

  test('resumes cleanly AFTER ringing the bell without double bell ring, manifest mutation, or duplicate epilogue callbacks, and blocks post-commitment retry (#334)', () => {
    const live = new LastLiftDeliveryController({
      playerCommandId: 'ironbloom',
      carryover: { vennAlive: true },
    });
    const [dies, shop] = live.getAvailableGroups();
    live.listenToGroup(dies.optionId);
    live.listenToGroup(shop.optionId);
    live.reserveGroup(dies.optionId);

    const preCommitCp = live.captureCheckpoint('pre-bell-cp');

    // Commit -> advance through ascent + reflection reveal + picture rest + Month 11 containment + 2s into hospital_dispute
    assert.equal(live.ringFreightBell().ok, true);
    live.advance(LAST_LIFT_ASCENT_DURATION_MS + LAST_LIFT_REFLECTION_HOLD_MS + LAST_LIFT_PICTURE_REST_MS);
    assert.equal(live.phase, 'epilogue');
    assert.equal(live.getEpilogueProgress().activeStageId, 'month11_containment');
    live.advance(14_000); // 12_000ms finishes month11_containment, 2_000ms into hospital_dispute
    assert.equal(live.getEpilogueProgress().activeStageId, 'hospital_dispute');

    const midCp = live.captureCheckpoint('mid-epilogue-cp');
    assert.equal(midCp.commitmentSide, 'post_commitment_epilogue');
    const midHash = live.computeStateHash();

    const spyStages: LastLiftEpilogueStageId[] = [];
    const spyCues: string[][] = [];
    const restored = new LastLiftDeliveryController({
      playerCommandId: 'ironbloom',
      carryover: { vennAlive: true },
      onEpilogueStage: (s) => spyStages.push(s.id),
      onAudioCue: (cues) => spyCues.push([...cues]),
    });
    const res = restored.restoreCheckpoint(serializeLastLiftCheckpoint(midCp));
    assert.equal(res.ok, true);
    assert.equal(res.duplicateTriggersPrevented, true);
    assert.equal(res.bellRingCount, 1);
    assert.equal(res.committedOptionId, dies.optionId);
    assert.equal(restored.computeStateHash(), midHash);
    // ZERO callbacks fired on restore!
    assert.deepEqual(spyStages, []);
    assert.deepEqual(spyCues, []);

    // Cannot ring bell again, cannot change reservation, cannot mutate manifest, cannot retry pre-commitment!
    assert.equal(restored.ringFreightBell().code, 'ALREADY_COMMITTED');
    assert.equal(restored.reserveGroup(shop.optionId).code, 'ALREADY_COMMITTED');
    assert.equal(restored.restoreCheckpoint(preCommitCp, { isRetry: true }).code, 'NO_RETRY_AFTER_COMMITMENT');
    assert.equal(restored.getFreightManifestCard()?.optionId, dies.optionId);

    // Advance remaining epilogue -> ONLY unfired personal_closing fires ONCE!
    restored.advance(30_000);
    assert.equal(restored.phase, 'completed_ready_for_menu');
    assert.deepEqual(spyStages, ['personal_closing']);
    assert.equal(restored.getChoiceState().bellRingCount, 1);
    for (const id of LAST_LIFT_EPILOGUE_STAGE_ORDER) {
      assert.equal(restored.getEpilogueProgress().stageFireCounts[id], 1);
    }
    assert.equal(restored.auditInvariants().ok, true);

    // #334 checkpoint store integration: once commitment recorded, pre-bell retry checkpoint becomes non-viable
    const sim = createLastLiftCheckpointSim('ironbloom');
    const bundle = captureCampaignCheckpointBundle(sim, {
      checkpointId: 'before-freight-bell',
      beforeIrreversibleEventId: CAMPAIGN_LAST_LIFT_COMMITTED_EVENT_ID,
    });
    let cpStore = createCampaignCheckpointStore();
    cpStore = saveCampaignCheckpointToStore(cpStore, bundle);
    assert.equal(
      resolveRestartOptions(cpStore, CAMPAIGN_ENDING_ID).lastViableCheckpoint?.checkpointId,
      'before-freight-bell'
    );
    cpStore = recordLastLiftCommitmentInCheckpointStore(cpStore, CAMPAIGN_ENDING_ID);
    assert.equal(resolveRestartOptions(cpStore, CAMPAIGN_ENDING_ID).lastViableCheckpoint, null);
  });

  test('returns cleanly to main menu without changing skirmish map generation, RelicSystem socket bonuses/Ascendance, or requiring another faction win', () => {
    // Baseline skirmish map generation hash & RelicSystem contract BEFORE campaign delivery
    const mapHashBefore = hashSkirmishMapSnapshot('rustbasin', 777);
    const tierSpecsBefore = Object.fromEntries(
      CAMPAIGN_COMMAND_ORDER.map((faction) => [faction, getVaultTierSpecs(faction)])
    );

    // Complete ONLY ironbloom (0 missions won in the other 4 factions!)
    let store = createFreshCampaignProfileStore('2026-06-01T00:00:00.000Z');
    store = unlockCommandThroughMissionNine(store, 'ironbloom');
    store = startCampaignRun(store, {
      commandId: 'ironbloom',
      kind: 'ending',
      scenarioId: CAMPAIGN_ENDING_ID,
      runId: 'ib-ending-1',
      timestampIso: '2026-06-01T11:00:00.000Z',
    }).store;

    const delivery = new LastLiftDeliveryController({
      playerCommandId: 'ironbloom',
      profile: store.commands.ironbloom,
      carryover: { vennAlive: true },
    });
    assert.equal(delivery.completeAndReturnToMenu().code, 'NOT_COMMITTED');

    const [dies, shop] = delivery.getAvailableGroups();
    delivery.listenToGroup(dies.optionId);
    delivery.listenToGroup(shop.optionId);
    delivery.reserveGroup(dies.optionId);
    const bell = delivery.ringFreightBell({ profileStore: store, timestampIso: '2026-06-01T11:05:00.000Z' });
    assert.equal(bell.ok, true);
    store = bell.profileStore!;

    // Cannot return before epilogue completes
    assert.equal(delivery.completeAndReturnToMenu().code, 'EPILOGUE_NOT_COMPLETE');

    // Run ascent -> reflection reveal -> picture rest -> all 3 epilogue chapters
    delivery.advance(LAST_LIFT_ASCENT_DURATION_MS + LAST_LIFT_REFLECTION_HOLD_MS + LAST_LIFT_PICTURE_REST_MS + 40_000);
    assert.equal(delivery.phase, 'completed_ready_for_menu');

    const menuRes = delivery.completeAndReturnToMenu({
      profileStore: store,
      timestampIso: '2026-06-01T11:10:00.000Z',
    });
    assert.equal(menuRes.ok, true);
    assert.equal(menuRes.destination, 'main_menu');
    assert.equal(menuRes.endingCompleted, true);
    assert.equal(menuRes.requiresOtherFactionWins, false);
    assert.equal(menuRes.withheldSixthEnding, false);
    assert.equal(menuRes.otherCommandProgressMutated, false);
    assert.equal(menuRes.skirmishRulesUntouched, true);
    assert.equal(menuRes.skirmishContract.mapGenerationUnchanged, true);
    assert.equal(menuRes.skirmishContract.relicSocketBonusesUnchanged, true);
    assert.equal(menuRes.skirmishContract.ascendanceDurationSec, 300);
    assert.equal(menuRes.skirmishContract.maxVaultCores, 5);
    assert.equal(menuRes.skirmishContract.vaultTierCount, 3);
    assert.equal(delivery.phase, 'returned_to_menu');

    // Profile store has single-command completion cleanly persisted & activeRun cleared; other 4 commands untouched!
    const finalStore = menuRes.profileStore!;
    assert.equal(finalStore.commands.ironbloom.endingCompleted, true);
    assert.equal(finalStore.commands.ironbloom.activeRun, null);
    assert.equal(finalStore.commands.ironbloom.chosenLiftOptionId, dies.optionId);
    assert.equal(finalStore.commands.ironbloom.lastFreightCard?.heardOptionIds.length, 2);
    for (const other of ['glassbone', 'chitin', 'aurelia', 'rustborn'] as const) {
      assert.equal(finalStore.commands[other].completedMissionIds.length, 0);
      assert.equal(finalStore.commands[other].endingCompleted, false);
      assert.equal(finalStore.commands[other].lastFreightCard, null);
    }

    // Skirmish map generation hash is BIT-FOR-BIT UNCHANGED after campaign delivery!
    const mapHashAfter = hashSkirmishMapSnapshot('rustbasin', 777);
    assert.equal(mapHashAfter, mapHashBefore);

    // Modern skirmish RelicSystem socket bonuses & 5-minute Ascendance remain 100% UNTOUCHED!
    assert.equal(ASCENDANCE_DURATION, 300);
    assert.equal(MAX_VAULT_CORES, 5);
    assert.equal(RELIC_CARRIER_SPEED_MULT, 0.65);
    for (const faction of CAMPAIGN_COMMAND_ORDER) {
      assert.deepEqual(getVaultTierSpecs(faction), tierSpecsBefore[faction]);
    }
    const relicSys = new RelicSystem(createMinimalRelicSimForTest());
    assert.equal(relicSys.ascendance.duration, 300);
    assert.equal(relicSys.ascendance.timeLeft, 300);
    assert.equal(relicSys.getTeamBonuses(0).tier, 0);
    assert.equal(delivery.auditInvariants().ok, true);
  });
});
