import { SAVE_VERSION } from '../src/game/sim/saveVersion.js';
import assert from 'node:assert/strict';
import { describe, test } from 'vite-plus/test';
import { CAMPAIGN_AUDIO_CUE_MAP } from '../src/engine/campaign/audioCueSheet.js';
import { CAMPAIGN_SCORE_TRACK_MAP } from '../src/engine/campaign/scoreCatalog.js';
import { CAMPAIGN_SFX_CATALOG_MAP } from '../src/engine/campaign/sfxCatalog.js';
import { CampaignSfxController } from '../src/engine/campaign/sfxController.js';
import { VOICE_LINE_BY_ID } from '../src/engine/campaign/voiceCatalog.js';
import { resolveHorizonPassPlan } from '../src/engine/render/livingSurface.js';
import {
  CAMPAIGN_LAST_LIFT_DOCKED_EVENT_ID,
  captureCampaignCheckpointBundle,
  createCampaignCheckpointStore,
  resolveRestartOptions,
  saveCampaignCheckpointToStore,
  type CampaignCheckpointSimLike,
} from '../src/game/campaign/checkpoints.js';
import {
  CoreRelaySystem,
  ORIGINAL_CORE_ID,
  createDefaultDockingLine,
  createDefaultEnemyExits,
  createDefaultRelayPlates,
} from '../src/game/campaign/coreRelay/index.js';
import { createCampaignEventBus } from '../src/game/campaign/events.js';
import {
  FRACTURE_CODA_SCORE_CUE_ID,
  FRACTURE_CODA_SCORE_TRACK_ID,
  FRACTURE_SEQUENCE_STAGE_ORDER,
  FRACTURE_SEQUENCE_STAGES,
  FRACTURE_THREE_NOTE_CHIME_CUE_ID,
  FractureStageController,
  buildJointYardStageLayout,
  buildWitnessedDispatchesForCommand,
  createWitnessedDispatchPublicBroadcasts,
  recordFractureDockingInCheckpointStore,
  serializeFractureStageCheckpoint,
  validateFractureStageContracts,
  verifyFractureStageCheckpoint,
  type FractureSequenceStageId,
  type WhiteLineInteractionKind,
} from '../src/game/campaign/finale/index.js';
import {
  createCampaignKnowledgeViewer,
  projectCampaignCaptionObservation,
  projectCampaignHudObservation,
  type CampaignKnowledgeSimLike,
  type CampaignKnowledgeWorld,
} from '../src/game/campaign/knowledgeGate.js';
import { CampaignScenarioEngine } from '../src/game/campaign/runtime/scenarioEngine.js';
import { CAMPAIGN_COMMAND_ORDER, CAMPAIGN_ENDING_ID, type CampaignCommandId } from '../src/game/campaign/types.js';

function createMockFoggedSimForKnowledgeGate(): CampaignKnowledgeSimLike {
  return {
    tick: 120,
    time: 6,
    tileSize: 2,
    fog: {
      isVisible: () => false,
      isWorldVisible: () => false,
      isExplored: () => false,
      isWorldExplored: () => false,
    },
    units: [{ id: 700, type: 'tank', team: 1, x: 40, z: 40, hp: 200, maxHp: 200 }],
    buildings: [],
  };
}

function createMinimalCheckpointSim(commandId: CampaignCommandId): CampaignCheckpointSimLike {
  const engine = new CampaignScenarioEngine({
    id: CAMPAIGN_ENDING_ID,
    title: 'The last lift',
    commandId,
    objectives: [{ id: 'dock-core', title: 'Bring the Singularity Core home', priority: 'primary', kind: 'deliver' }],
    checkpoints: [
      {
        id: 'before-white-line-dock',
        label: 'Before white line docking',
        beforeIrreversibleEventId: CAMPAIGN_LAST_LIFT_DOCKED_EVENT_ID,
        preservedFields: [
          'road_state',
          'civilians',
          'attached_parcels',
          'public_knowledge',
          'remaining_windows',
          'line_versions',
          'paid_favors',
        ],
        preventDuplicateFavorPayout: true,
      },
    ],
  });
  return {
    tick: 42,
    time: 2.1,
    localTeam: 0,
    playerTeam: 0,
    teams: [{ id: 0, defeated: false, surrendered: false, credits: 0, alloy: 0 }],
    units: [],
    buildings: [],
    campaignRuntime: engine,
    serializeState: () => ({
      v: SAVE_VERSION,
      mapgenVersion: 1,
      tick: 42,
      teams: [{ id: 0, defeated: false, surrendered: false }],
    }),
    restoreState: () => true,
  };
}

describe('Campaign Finale Staging (#402) — Acceptance Check 1: Witnessed Dispatches, Zero Remote Sight & Skip Parity', () => {
  test('presents the four other relay legs in strict chronological order as witnessed dispatches with zero remote FoW sight across all 5 commands', () => {
    const validation = validateFractureStageContracts();
    assert.equal(validation.ok, true, `Unexpected contract violations: ${JSON.stringify(validation.violations)}`);

    const expectedOrder: readonly CampaignCommandId[] = ['glassbone', 'chitin', 'rustborn', 'aurelia', 'ironbloom'];
    const expectedCarriers: Record<
      CampaignCommandId,
      { readonly type: string; readonly name: string; readonly time: string }
    > = {
      glassbone: { type: 'engineer', name: 'Prism Gyro-Node', time: '04:10' },
      chitin: { type: 'droid', name: 'Mantis Stalker', time: '04:19' },
      rustborn: { type: 'scout', name: 'Dune-Ripper Technical', time: '04:31' },
      aurelia: { type: 'skimmer', name: 'Valkyrie Skimmer', time: '04:46' },
      ironbloom: { type: 'droid', name: 'K-9 Striker', time: '04:55' },
    };

    for (const commandId of CAMPAIGN_COMMAND_ORDER) {
      const bundle = buildWitnessedDispatchesForCommand(commandId);
      assert.equal(bundle.allFiveLegs.length, 5);
      assert.equal(bundle.otherLegDispatches.length, 4);
      assert.equal(bundle.activeCommandLeg.commandId, commandId);
      assert.equal(bundle.activeCommandLeg.presentation, 'played_escort');

      const expectedOtherCommands = expectedOrder.filter((c) => c !== commandId);
      assert.deepEqual(
        bundle.otherLegDispatches.map((d) => d.commandId),
        expectedOtherCommands
      );

      let prevOrder = 0;
      for (const dispatch of bundle.otherLegDispatches) {
        assert.ok(dispatch.order > prevOrder, 'Dispatches must remain strictly chronological');
        prevOrder = dispatch.order;
        assert.equal(dispatch.presentation, 'witnessed_dispatch');
        assert.equal(dispatch.grantsRemoteSight, false);
        assert.equal(dispatch.revealsTacticalFog, false);
        assert.equal(dispatch.observationTier, 'public_dispatch');
        assert.deepEqual(dispatch.liveTacticalSightCoords, []);
        assert.equal(dispatch.horizonState, 'intact');
        assert.equal(dispatch.chimeNoteCount, 2);
        assert.equal(dispatch.audioCueIds.includes(FRACTURE_THREE_NOTE_CHIME_CUE_ID), false);
        assert.equal(dispatch.audioCueIds.includes(FRACTURE_CODA_SCORE_CUE_ID), false);
        assert.equal(dispatch.carrierUnitType, expectedCarriers[dispatch.commandId].type);
        assert.equal(dispatch.carrierDisplayName, expectedCarriers[dispatch.commandId].name);
        assert.equal(dispatch.localTime, expectedCarriers[dispatch.commandId].time);
        assert.ok(dispatch.speakerName.length > 0);
        assert.ok(dispatch.witnessCallsign.length > 0);
        assert.ok(dispatch.handoverWitnesses.length >= 2);
        assert.ok(dispatch.plainAudioDescription.length > 20);
      }

      // Knowledge-gate FoW purity check (#332): projecting the 4 witnessed dispatches into a fogged world
      // with hidden enemy units NEVER leaks those hidden units or grants remote tactical sight.
      const projected = createWitnessedDispatchPublicBroadcasts(bundle.otherLegDispatches, 120, 6);
      assert.equal(projected.dispatches.length, 4);
      assert.equal(projected.sensoryCues.length, 4);
      for (const cue of projected.sensoryCues) {
        assert.equal(cue.x, undefined);
        assert.equal(cue.z, undefined);
        assert.equal(cue.sourceEntityId, undefined);
      }

      const knowledgeWorld: CampaignKnowledgeWorld = {
        scenarioId: CAMPAIGN_ENDING_ID,
        clues: [],
        contacts: [
          {
            id: 'hidden-enemy-escort',
            entityId: 700,
            callsign: 'Hidden Receiver Tank',
            shapeLabel: 'Heavy Tank',
            team: 1,
            coord: 'D4',
            x: 40,
            z: 40,
            alive: true,
            moving: true,
          },
        ],
        structures: [],
        bridges: [],
        publicDispatches: projected.dispatches,
        sensoryCues: projected.sensoryCues,
        teamLedgers: {
          0: {
            team: 0,
            rememberedStructures: {},
            rememberedBridges: {},
            witnessedClues: {},
            knownRumors: [],
            receivedDispatchIds: projected.dispatches.map((d) => d.id),
          },
        },
      };
      const viewer = createCampaignKnowledgeViewer({ viewerTeam: 0, mode: 'player' });
      const sim = createMockFoggedSimForKnowledgeGate();
      const hudObs = projectCampaignHudObservation(sim, knowledgeWorld, viewer);
      const capObs = projectCampaignCaptionObservation(sim, knowledgeWorld, viewer);
      assert.equal(
        hudObs.currentSight.contacts.length,
        0,
        'Witnessed dispatches must never expose hidden remote units'
      );
      assert.equal(hudObs.publicDispatches.length, 4);
      assert.equal(capObs.captions.length, 4);
      assert.ok(capObs.captions.every((c) => c.tier === 'public_dispatch' && c.channel === 'public_broadcast'));
    }
  });

  test('preserves all five carrier details, timestamps, and handover witnesses verbatim in the briefing book through partial or full skips', () => {
    // 1. Full immediate skip before playing
    const immediateSkip = new FractureStageController({ playerCommandId: 'rustborn' });
    const fullBook = immediateSkip.skipDispatches();
    assert.equal(fullBook.preservedThroughSkip, true);
    assert.deepEqual(fullBook.skippedDispatchOrders, [1, 2, 4, 5]);
    assert.deepEqual(fullBook.watchedDispatchOrders, []);
    assert.equal(fullBook.allFiveLegs.length, 5);
    assert.deepEqual(
      fullBook.allFiveLegs.map((l) => [l.order, l.localTime, l.carrierUnitType, l.carrierDisplayName]),
      [
        [1, '04:10', 'engineer', 'Prism Gyro-Node'],
        [2, '04:19', 'droid', 'Mantis Stalker'],
        [3, '04:31', 'scout', 'Dune-Ripper Technical'],
        [4, '04:46', 'skimmer', 'Valkyrie Skimmer'],
        [5, '04:55', 'droid', 'K-9 Striker'],
      ]
    );
    assert.equal(fullBook.jointHandoff.localTime, '05:02');
    assert.equal(fullBook.jointHandoff.callsign, 'SCRAPJACK');
    assert.equal(fullBook.jointHandoff.dayOneWitnessId, 'aunt-coil');
    assert.equal(fullBook.grantsRemoteSight, false);

    // 2. Partial watch + skip current + skip remaining
    const partial = new FractureStageController({ playerCommandId: 'chitin' });
    const first = partial.playDispatches();
    assert.equal(first?.localTime, '04:10');
    partial.advance(first!.durationMs); // watch 04:10 Glassbone completely
    partial.skipCurrentDispatch(); // skip 04:31 Rustborn
    const partialBook = partial.skipDispatches(); // skip 04:46 Aurelia & 04:55 Ironbloom
    assert.deepEqual(partialBook.watchedDispatchOrders, [1]);
    assert.deepEqual(partialBook.skippedDispatchOrders, [3, 4, 5]);
    assert.equal(partialBook.allFiveLegs.length, 5);
    assert.ok(partialBook.allFiveLegs.every((l) => l.handoverWitnesses.length >= 2 && l.dispatchText.length > 0));
    assert.equal(partial.auditInvariants().ok, true);
  });
});

describe('Campaign Finale Staging (#402) — Acceptance Check 2: Joint Control, Indefinite White-Line Wait & Non-Docking Guard', () => {
  test('stages 55x50 Joint Yard and acceptGateCallForJointControl (preserving Ironbloom selection; selecting Striker for other 4 commands)', () => {
    const expectedDayOne: Record<
      CampaignCommandId,
      { readonly callsign: string; readonly witness: string; readonly road: string }
    > = {
      ironbloom: { callsign: 'FORGE-MARSHAL', witness: 'tack', road: 'The foundry road' },
      glassbone: { callsign: 'PRISM TACTICIAN', witness: 'pell', road: 'The signal road' },
      chitin: { callsign: 'SWARM ORACLE', witness: 'tik', road: 'The mine road' },
      aurelia: { callsign: 'ORBITAL DIRECTOR', witness: 'june', road: 'The fleet road' },
      rustborn: { callsign: 'SCRAPJACK', witness: 'aunt-coil', road: 'The school road' },
    };

    for (const commandId of CAMPAIGN_COMMAND_ORDER) {
      const layout = buildJointYardStageLayout(commandId);
      assert.equal(layout.footprintWidthTiles, 55);
      assert.equal(layout.footprintHeightTiles, 50);
      assert.equal(layout.map.footprint.widthTiles, 55);
      assert.equal(layout.map.footprint.heightTiles, 50);
      assert.equal(layout.whiteLineCoord, 'C3');
      assert.equal(layout.yardSocketCoord, 'C2');
      assert.equal(layout.latheCoord, 'D3');
      assert.equal(layout.activeEnemies, 0);
      assert.equal(layout.activeCommandRoadName, expectedDayOne[commandId].road);

      const stage = new FractureStageController({ playerCommandId: commandId });
      const res = stage.acceptGateCall({ currentSelectionIds: [501, 502] });
      assert.equal(res.ok, true);
      assert.equal(res.phase, 'awaiting_explicit_order');
      assert.equal(res.strikerUnit?.displayName, 'K-9 Striker');
      assert.equal(res.strikerUnit?.carryingCoreId, ORIGINAL_CORE_ID);
      assert.equal(res.dayOneGreeting.callsign, expectedDayOne[commandId].callsign);
      assert.equal(res.dayOneGreeting.dayOneWitnessId, expectedDayOne[commandId].witness);

      if (commandId === 'ironbloom') {
        assert.equal(res.selectionPreserved, true);
        assert.deepEqual(res.selectedUnitIds, [501, 502]);
      } else {
        assert.equal(res.selectionPreserved, false);
        assert.deepEqual(res.selectedUnitIds, [501]);
      }

      // Second gate-call acceptance is strictly rejected (one-time joint transfer)
      const second = stage.acceptGateCall({ currentSelectionIds: [501] });
      assert.equal(second.ok, false);
      assert.equal(second.alreadyGranted, true);
      assert.equal(stage.auditInvariants().ok, true);
    }
  });

  test('waits indefinitely at the white paint (2,400+ ticks) and proves inspection, camera movement, reading manifests, and selecting the clerk cannot dock', () => {
    const stage = new FractureStageController({ playerCommandId: 'glassbone' });
    assert.equal(stage.acceptGateCall().ok, true);
    assert.equal(stage.phase, 'awaiting_explicit_order');

    // Step 2,400 ticks (120 full seconds at 20 Hz) — NEVER auto-docks, clerk sweeps twice with broom!
    for (let i = 0; i < 2400; i++) {
      stage.step();
    }

    const waitState = stage.getWhiteLineWaitState();
    assert.equal(waitState.atWhiteLine, true);
    assert.equal(waitState.awaitingExplicitOrder, true);
    assert.equal(waitState.docked, false);
    assert.equal(waitState.hasCountdownTimer, false);
    assert.equal(waitState.autoDockAllowed, false);
    assert.equal(waitState.waitElapsedTicks, 2400);
    assert.equal(waitState.waitElapsedMs, 120_000);
    assert.equal(waitState.clerkBroomSweepCount, 2);
    assert.equal(waitState.lathePaused, true);
    assert.equal(stage.horizonState, 'intact');
    assert.equal(stage.getSequenceProgress().fractureUnlocked, false);
    assert.equal(stage.getSequenceProgress().fractureTriggerCount, 0);

    // Exhaustively test every non-docking interaction at the paint
    const interactions: readonly WhiteLineInteractionKind[] = [
      'inspect_unit',
      'inspect_building',
      'inspect_passenger',
      'read_passenger_manifest',
      'camera_pan',
      'camera_zoom',
      'camera_rotate',
      'select_clerk',
      'select_unit',
      'look_command',
      'stop_command',
      'move_near_paint',
    ];
    for (const kind of interactions) {
      const r = stage.performNonDockingInteraction({
        kind,
        targetId: kind === 'select_clerk' ? 'yard-clerk' : 501,
        coord: 'C3',
        cameraDeltaX: 12,
        cameraDeltaZ: -8,
        cameraZoom: 1.4,
        cameraYawDeg: 35,
      });
      assert.equal(r.ok, true);
      assert.equal(r.docked, false, `Non-docking interaction "${kind}" must never dock the Striker`);
      assert.equal(r.strikerOnNearSide, true);
      assert.equal(r.phase, 'awaiting_explicit_order');
      assert.equal(r.neverAssumesOtherCommandComplete, true);
    }

    // Implicit / unauthorized docking orders are strictly rejected
    const implicitDock = stage.issueExplicitDockOrder({ explicitReturnOrder: false });
    assert.equal(implicitDock.ok, false);
    assert.equal(implicitDock.code, 'EXPLICIT_RETURN_ORDER_REQUIRED');
    assert.equal(implicitDock.docked, false);

    const wrongUnitDock = stage.issueExplicitDockOrder({ explicitReturnOrder: true, unitId: 502 });
    assert.equal(wrongUnitDock.ok, false);
    assert.equal(wrongUnitDock.code, 'UNAUTHORIZED_DOCK_ORDER');
    assert.equal(wrongUnitDock.docked, false);

    const wrongTeamDock = stage.issueExplicitDockOrder({ explicitReturnOrder: true, unitId: 501, team: 1 });
    assert.equal(wrongTeamDock.ok, false);
    assert.equal(wrongTeamDock.code, 'UNAUTHORIZED_DOCK_ORDER');
    assert.equal(wrongTeamDock.docked, false);

    assert.equal(stage.phase, 'awaiting_explicit_order');
    assert.equal(stage.getSequenceProgress().fractureTriggerCount, 0);
    assert.equal(stage.getWhiteLineWaitState().nonDockingInteractionCount, interactions.length);
    assert.equal(stage.auditInvariants().ok, true);
  });
});

describe('Campaign Finale Staging (#402) — Acceptance Check 3: Explicit Order, Ordered Fracture Sequence, Third Note & Victory Parity', () => {
  test('only explicit docking starts lathe -> exchange -> outer & inner ring failure -> first 3-note chime + horizon shift + real audio catalog gating', () => {
    const bus = createCampaignEventBus({ scenarioId: CAMPAIGN_ENDING_ID, commandId: 'aurelia' });
    const firedStages: FractureSequenceStageId[] = [];
    const emittedAudioBatches: Array<{ readonly cues: readonly string[]; readonly fractureUnlocked: boolean }> = [];
    const sfxController = new CampaignSfxController();
    sfxController.setSilentPlayMode(true);

    const stage = new FractureStageController({
      playerCommandId: 'aurelia',
      eventBus: bus,
      onSequenceStage: (spec) => firedStages.push(spec.id),
      onAudioCue: (cues, ctx) => emittedAudioBatches.push({ cues, fractureUnlocked: ctx.fractureUnlocked }),
    });

    // Before joint control, explicit dock is rejected
    assert.equal(stage.issueExplicitDockOrder({ explicitReturnOrder: true }).code, 'JOINT_CONTROL_NOT_GRANTED');

    // Accept gate call -> still intact, 3-note chime locked in CampaignSfxController!
    assert.equal(stage.acceptGateCall().ok, true);
    const earlyChimeAttempt = sfxController.trigger({
      cueId: FRACTURE_THREE_NOTE_CHIME_CUE_ID,
      nowSec: 1,
      fogState: 'visible',
      fractureUnlocked: stage.getSequenceProgress().fractureUnlocked,
    });
    assert.equal(earlyChimeAttempt.admitted, false);
    assert.equal(earlyChimeAttempt.reason, 'fracture_gate_locked');

    // Issue explicit return/docking order -> lathe_spinup starts immediately!
    const dock = stage.issueExplicitDockOrder({ explicitReturnOrder: true });
    assert.equal(dock.ok, true);
    assert.equal(dock.docked, true);
    assert.equal(dock.phase, 'fracture_sequence');
    assert.equal(dock.fractureTriggerCount, 1);
    assert.deepEqual(firedStages, ['lathe_spinup']);
    assert.equal(stage.horizonState, 'intact');
    assert.equal(stage.getSequenceProgress().latheEngaged, true);
    assert.equal(stage.getSequenceProgress().fractureUnlocked, false);
    assert.equal(stage.getSequenceProgress().chimeThreeNoteFireCount, 0);

    // Horizon render plan integration (#345): intact disables spaceSky & worldRim
    const mockCampaignMap = { isCampaignMap: true, size: 192 } as never;
    const intactPlan = resolveHorizonPassPlan(mockCampaignMap, stage.horizonState);
    assert.equal(intactPlan.mode, 'intact');
    assert.equal(intactPlan.passes.drawLivingSurface, true);
    assert.equal(intactPlan.passes.drawSpaceSky, false);

    // Advance step-by-step at 20 Hz through plate_exchange -> ring_failure_outer -> ring_failure_inner -> three_note_chime -> orbital_reveal
    let sawRisingPlan = false;
    let sawChimeUnlocked = false;
    for (let tick = 0; tick < 700 && stage.phase !== 'fractured_complete'; tick++) {
      stage.step();
      const prog = stage.getSequenceProgress();
      if (prog.horizonState === 'rising' && !sawRisingPlan) {
        const risingPlan = resolveHorizonPassPlan(mockCampaignMap, prog.horizonState);
        assert.equal(risingPlan.mode, 'rising');
        assert.equal(risingPlan.passes.drawRisingFissures, true);
        assert.equal(risingPlan.passes.drawSpaceSky, true);
        sawRisingPlan = true;
      }
      if (prog.activeStageId === 'three_note_chime' && !sawChimeUnlocked) {
        assert.equal(prog.fractureUnlocked, true);
        assert.equal(prog.threeNoteChimeSounded, true);
        assert.equal(prog.threeNoteChimeCueId, FRACTURE_THREE_NOTE_CHIME_CUE_ID);
        assert.equal(prog.codaScoreTrackId, FRACTURE_CODA_SCORE_TRACK_ID);
        assert.equal(prog.codaScoreCueId, FRACTURE_CODA_SCORE_CUE_ID);
        assert.equal(prog.chimeThreeNoteFireCount, 1);

        // Now CampaignSfxController admits chime:3note:fracture!
        const chimeAdmit = sfxController.trigger({
          cueId: FRACTURE_THREE_NOTE_CHIME_CUE_ID,
          nowSec: 40,
          fogState: 'visible',
          fractureUnlocked: prog.fractureUnlocked,
        });
        assert.equal(chimeAdmit.admitted, true);
        sawChimeUnlocked = true;
      }
    }

    assert.equal(stage.phase, 'fractured_complete');
    assert.equal(sawRisingPlan, true);
    assert.equal(sawChimeUnlocked, true);
    assert.deepEqual(firedStages, [...FRACTURE_SEQUENCE_STAGE_ORDER]);

    const finalProg = stage.getSequenceProgress();
    assert.equal(finalProg.latheEngaged, true);
    assert.equal(finalProg.plateExchangeCompleted, true);
    assert.equal(finalProg.circularTicketDiskInTray, true);
    assert.equal(finalProg.heliosStruckOffList, true);
    assert.equal(finalProg.outerRingFailed, true);
    assert.equal(finalProg.spareRingTrippedByTack, true);
    assert.equal(finalProg.innerRingFailed, true);
    assert.equal(finalProg.threeNoteChimeSounded, true);
    assert.equal(finalProg.fractureUnlocked, true);
    assert.equal(finalProg.orbitalRevealCompleted, true);
    assert.equal(finalProg.fractureTriggerCount, 1);
    assert.equal(finalProg.chimeThreeNoteFireCount, 1);
    assert.deepEqual(finalProg.horizonHistory, ['intact', 'rising', 'fractured']);
    assert.equal(finalProg.controlReturnedCoord, 'C3');
    for (const id of FRACTURE_SEQUENCE_STAGE_ORDER) {
      assert.equal(finalProg.stageFireCounts[id], 1, `Stage ${id} must fire exactly once`);
    }

    // Horizon render plan integration (#345): fractured restores full orbital skirmish backdrop
    const fracturedPlan = resolveHorizonPassPlan(mockCampaignMap, stage.horizonState);
    assert.equal(fracturedPlan.mode, 'fractured');
    assert.equal(fracturedPlan.passes.drawWorldRim, true);
    assert.equal(fracturedPlan.passes.drawHomeworld, true);
    assert.equal(fracturedPlan.passes.drawOrbitalIslands, true);

    // Every audio cue ID emitted across dispatches & Fracture exists in real #346/#347/#348 catalogs!
    assert.ok(CAMPAIGN_SCORE_TRACK_MAP.has(FRACTURE_CODA_SCORE_TRACK_ID));
    assert.equal(CAMPAIGN_SCORE_TRACK_MAP.get(FRACTURE_CODA_SCORE_TRACK_ID)?.containsCompleteThreeNoteChime, true);
    assert.ok(CAMPAIGN_SFX_CATALOG_MAP.has(FRACTURE_THREE_NOTE_CHIME_CUE_ID));
    for (const spec of FRACTURE_SEQUENCE_STAGES) {
      for (const cueId of spec.audioCueIds) {
        const exists =
          CAMPAIGN_AUDIO_CUE_MAP.has(cueId) || CAMPAIGN_SFX_CATALOG_MAP.has(cueId) || VOICE_LINE_BY_ID.has(cueId);
        assert.equal(exists, true, `Unknown audio cue ID "${cueId}" in Fracture stage "${spec.id}"`);
      }
    }
    assert.ok(emittedAudioBatches.some((b) => b.cues.includes(FRACTURE_THREE_NOTE_CHIME_CUE_ID) && b.fractureUnlocked));
    assert.equal(
      emittedAudioBatches.some((b) => b.cues.includes(FRACTURE_THREE_NOTE_CHIME_CUE_ID) && !b.fractureUnlocked),
      false
    );

    // Duplicate docking attempt is strictly blocked
    const dupDock = stage.issueExplicitDockOrder({ explicitReturnOrder: true });
    assert.equal(dupDock.ok, false);
    assert.equal(dupDock.code, 'ALREADY_DOCKED');
    assert.equal(stage.getSequenceProgress().fractureTriggerCount, 1);
    assert.equal(stage.auditInvariants().ok, true);
  });

  test('persists victory with NO secret better timer, NO speed tier bonus, and NO post-docking retry regardless of wait duration', () => {
    const fast = new FractureStageController({ playerCommandId: 'ironbloom' });
    assert.equal(fast.acceptGateCall({ currentSelectionIds: [501, 502] }).ok, true);
    for (let i = 0; i < 10; i++) fast.step();
    assert.equal(fast.issueExplicitDockOrder({ explicitReturnOrder: true }).ok, true);
    fast.advance(40_000);

    const patient = new FractureStageController({ playerCommandId: 'ironbloom' });
    assert.equal(patient.acceptGateCall({ currentSelectionIds: [501, 502] }).ok, true);
    for (let i = 0; i < 3000; i++) patient.step(); // 150 seconds waiting at the paint
    assert.equal(patient.issueExplicitDockOrder({ explicitReturnOrder: true }).ok, true);
    patient.advance(40_000);

    const fastWin = fast.getVictoryRecord();
    const patientWin = patient.getVictoryRecord();
    assert.ok(fastWin && patientWin);
    for (const rec of [fastWin, patientWin]) {
      assert.equal(rec.winEarnedOnDocking, true);
      assert.equal(rec.fractureUnlocked, true);
      assert.equal(rec.noRetryAfterDocking, true);
      assert.equal(rec.hasSpeedTierBonus, false);
      assert.equal(rec.hasSecretBetterTimer, false);
      assert.equal(rec.scorePoints, null);
      assert.equal(rec.speedGrade, null);
      assert.equal(rec.waitDurationPenalized, false);
      assert.equal(rec.noVictoryCardOverFracture, true);
      assert.equal(rec.neverAssumesOtherCommandComplete, true);
      assert.equal(rec.committedIrreversibleEventId, CAMPAIGN_LAST_LIFT_DOCKED_EVENT_ID);
    }
    assert.equal(fast.canRetryBeforeDocking(), false);
    assert.equal(patient.canRetryBeforeDocking(), false);
    assert.ok(patientWin.dockedAtTick > fastWin.dockedAtTick);
    // Entitlement fields match identically between fast-dock and 150-second patient wait
    assert.equal(patientWin.threeNoteChimeCueId, fastWin.threeNoteChimeCueId);
    assert.equal(patientWin.codaScoreTrackId, fastWin.codaScoreTrackId);
    assert.equal(patientWin.hasSpeedTierBonus, fastWin.hasSpeedTierBonus);
    assert.equal(patientWin.scorePoints, fastWin.scorePoints);
  });
});

describe('Campaign Finale Staging (#402) — Acceptance Check 4: Checkpoint Restore Either Side of Docking & Fixed-View Reduced-Motion + Captions', () => {
  test('restores cleanly BEFORE docking so player can still inspect, wait, and dock once, while rejecting tampered checkpoints', () => {
    const live = new FractureStageController({ playerCommandId: 'chitin' });
    live.skipDispatches();
    assert.equal(live.acceptGateCall().ok, true);
    live.performNonDockingInteraction({ kind: 'select_clerk' });
    live.performNonDockingInteraction({ kind: 'inspect_building', coord: 'D3' });
    for (let i = 0; i < 200; i++) live.step();

    const preDockCp = live.captureCheckpoint('before-white-line-dock');
    assert.equal(preDockCp.sideOfDocking, 'pre_docking');
    const serialized = serializeFractureStageCheckpoint(preDockCp);
    const expectedHash = live.computeStateHash();

    // Tampered checkpoint JSON fails verification cleanly without mutating target
    const tampered = serialized.replace('"clerkBroomSweepCount":0', '"clerkBroomSweepCount":99');
    const badVerify = verifyFractureStageCheckpoint(tampered);
    assert.equal(badVerify.ok, false);
    if (!badVerify.ok) assert.equal(badVerify.code, 'CHECKSUM_MISMATCH');

    const restoredStages: FractureSequenceStageId[] = [];
    const restored = new FractureStageController({
      playerCommandId: 'chitin',
      onSequenceStage: (s) => restoredStages.push(s.id),
    });
    const restoreRes = restored.restoreCheckpoint(serialized);
    assert.equal(restoreRes.ok, true);
    assert.equal(restoreRes.sideOfDocking, 'pre_docking');
    assert.equal(restoreRes.phase, 'awaiting_explicit_order');
    assert.equal(restoreRes.fractureTriggerCount, 0);
    assert.equal(restored.computeStateHash(), expectedHash);
    assert.equal(restored.getBriefingBook().allFiveLegs.length, 5);
    assert.deepEqual(restoredStages, []);

    // Player can still inspect, wait, and issue explicit order ONCE
    restored.performNonDockingInteraction({ kind: 'camera_pan', cameraDeltaX: 20 });
    for (let i = 0; i < 500; i++) restored.step();
    assert.equal(restored.phase, 'awaiting_explicit_order');
    assert.equal(restored.issueExplicitDockOrder({ explicitReturnOrder: true }).ok, true);
    restored.advance(40_000);
    assert.equal(restored.phase, 'fractured_complete');
    assert.deepEqual(restoredStages, [...FRACTURE_SEQUENCE_STAGE_ORDER]);
    assert.equal(restored.getSequenceProgress().fractureTriggerCount, 1);
    assert.equal(restored.getSequenceProgress().chimeThreeNoteFireCount, 1);
    assert.equal(restored.auditInvariants().ok, true);
  });

  test('restores mid-sequence and post-Fracture saves WITHOUT firing lathe, exchange, ring failure, or third note a second time, and blocks post-docking retries (#334)', () => {
    const live = new FractureStageController({ playerCommandId: 'rustborn' });
    assert.equal(live.acceptGateCall().ok, true);
    const preDockCp = live.captureCheckpoint('pre-dock-cp');

    // Commit docking -> advance through lathe_spinup (4000ms) + plate_exchange (5500ms) + 1000ms into ring_failure_outer
    assert.equal(live.issueExplicitDockOrder({ explicitReturnOrder: true }).ok, true);
    live.advance(10_500);
    assert.equal(live.phase, 'fracture_sequence');
    assert.equal(live.getSequenceProgress().activeStageId, 'ring_failure_outer');
    assert.deepEqual(live.getSequenceProgress().firedStageOrder, [
      'lathe_spinup',
      'plate_exchange',
      'ring_failure_outer',
    ]);

    // Capture MID-SEQUENCE checkpoint and restore into a fresh controller with spies
    const midCp = live.captureCheckpoint('mid-fracture-cp');
    assert.equal(midCp.sideOfDocking, 'mid_fracture');
    const midHash = live.computeStateHash();

    const midSpyStages: FractureSequenceStageId[] = [];
    const midSpyCues: string[][] = [];
    const midRestored = new FractureStageController({
      playerCommandId: 'rustborn',
      onSequenceStage: (s) => midSpyStages.push(s.id),
      onAudioCue: (cues) => midSpyCues.push([...cues]),
    });
    const midRes = midRestored.restoreCheckpoint(serializeFractureStageCheckpoint(midCp));
    assert.equal(midRes.ok, true);
    assert.equal(midRes.sideOfDocking, 'mid_fracture');
    assert.equal(midRes.duplicateTriggersPrevented, true);
    assert.equal(midRestored.computeStateHash(), midHash);
    // ZERO callbacks fired on restore!
    assert.deepEqual(midSpyStages, []);
    assert.deepEqual(midSpyCues, []);

    // Advance remaining Fracture sequence -> ONLY unfired stages fire ONCE each!
    midRestored.advance(30_000);
    assert.equal(midRestored.phase, 'fractured_complete');
    assert.deepEqual(midSpyStages, ['ring_failure_inner', 'three_note_chime', 'orbital_reveal']);
    assert.equal(midRestored.getSequenceProgress().fractureTriggerCount, 1);
    assert.equal(midRestored.getSequenceProgress().chimeThreeNoteFireCount, 1);
    for (const id of FRACTURE_SEQUENCE_STAGE_ORDER) {
      assert.equal(midRestored.getSequenceProgress().stageFireCounts[id], 1);
    }

    // Capture POST-FRACTURE checkpoint and restore into a fresh controller with spies
    const postCp = midRestored.captureCheckpoint('post-fracture-cp');
    assert.equal(postCp.sideOfDocking, 'post_fracture');
    const postHash = midRestored.computeStateHash();

    const postSpyStages: FractureSequenceStageId[] = [];
    const postSpyCues: string[][] = [];
    const postRestored = new FractureStageController({
      playerCommandId: 'rustborn',
      onSequenceStage: (s) => postSpyStages.push(s.id),
      onAudioCue: (cues) => postSpyCues.push([...cues]),
    });
    const postRes = postRestored.restoreCheckpoint(serializeFractureStageCheckpoint(postCp));
    assert.equal(postRes.ok, true);
    assert.equal(postRes.sideOfDocking, 'post_fracture');
    assert.equal(postRes.duplicateTriggersPrevented, true);
    assert.equal(postRestored.computeStateHash(), postHash);

    // Step 1,000 more ticks & attempt duplicate dock -> ZERO second triggers!
    for (let i = 0; i < 1000; i++) postRestored.step();
    assert.equal(postRestored.issueExplicitDockOrder({ explicitReturnOrder: true }).code, 'ALREADY_DOCKED');
    assert.deepEqual(postSpyStages, []);
    assert.deepEqual(postSpyCues, []);
    assert.equal(postRestored.getSequenceProgress().fractureTriggerCount, 1);
    assert.equal(postRestored.getSequenceProgress().chimeThreeNoteFireCount, 1);
    assert.equal(postRestored.horizonState, 'fractured');
    assert.equal(postRestored.getVictoryRecord()?.fractureUnlocked, true);
    assert.equal(postRestored.auditInvariants().ok, true);

    // Attempting a pre-docking retry AFTER docking is blocked by NO_RETRY_AFTER_DOCKING
    const retryAfterDock = postRestored.restoreCheckpoint(preDockCp, { isRetry: true });
    assert.equal(retryAfterDock.ok, false);
    assert.equal(retryAfterDock.code, 'NO_RETRY_AFTER_DOCKING');
    assert.equal(postRestored.phase, 'fractured_complete');

    // Verify integration with #334 checkpoints.ts store: once docking is recorded, pre-docking retry checkpoints become non-viable!
    const sim = createMinimalCheckpointSim('rustborn');
    const bundle = captureCampaignCheckpointBundle(sim, {
      checkpointId: 'before-white-line-dock',
      beforeIrreversibleEventId: CAMPAIGN_LAST_LIFT_DOCKED_EVENT_ID,
    });
    let store = createCampaignCheckpointStore();
    store = saveCampaignCheckpointToStore(store, bundle);
    assert.equal(
      resolveRestartOptions(store, CAMPAIGN_ENDING_ID).lastViableCheckpoint?.checkpointId,
      'before-white-line-dock'
    );

    store = recordFractureDockingInCheckpointStore(store, CAMPAIGN_ENDING_ID);
    const afterDockRestart = resolveRestartOptions(store, CAMPAIGN_ENDING_ID);
    assert.equal(afterDockRestart.lastViableCheckpoint, null);
    assert.ok(afterDockRestart.diagnostics.some((d) => d.code === 'IRREVERSIBLE_ALREADY_COMMITTED'));
  });

  test('projects a fixed-view reduced-motion alternative (static frames, crossfades, zero shake/sweep) with full verbatim captions & plain audio descriptions', () => {
    const stage = new FractureStageController({
      playerCommandId: 'ironbloom',
      reducedMotion: true,
    });
    stage.playDispatches();

    const checkReducedMotionProjection = (label: string) => {
      const hashBefore = stage.computeStateHash();
      const rm = stage.projectPresentation({ reducedMotion: true });
      const std = stage.projectPresentation({ reducedMotion: false });
      assert.equal(stage.computeStateHash(), hashBefore, `projectPresentation must be read-only (${label})`);

      assert.equal(rm.reducedMotion, true);
      assert.equal(rm.cameraMode, 'static_fixed_view', `${label}: reducedMotion must hold static fixed view`);
      assert.equal(rm.transitionKind, 'crossfade', `${label}: reducedMotion must use crossfade cuts`);
      assert.equal(rm.cameraShakeEnabled, false, `${label}: reducedMotion must disable camera shake`);
      assert.equal(rm.cameraSweepEnabled, false, `${label}: reducedMotion must disable camera sweep`);
      assert.equal(rm.cameraShakeIntensity, 0, `${label}: reducedMotion must zero shake intensity`);
      assert.equal(rm.silentPlayParity, true);
      assert.equal(rm.noVictoryCardOverlay, true);
      assert.equal(rm.grantsRemoteSight, false);
      assert.ok(rm.staticComposedFrame.compositionDescription.length > 20);
      assert.ok(rm.captions.length >= 1, `${label}: must expose verbatim captions`);
      assert.ok(rm.plainAudioDescriptions.length >= 1, `${label}: must expose plain audio descriptions`);
      assert.ok(rm.visibleTells.length >= 1, `${label}: must expose non-audio visible tells`);
      assert.equal(rm.horizonState, std.horizonState, `${label}: reducedMotion must preserve exact horizon state`);
      assert.equal(
        rm.chimeNoteCount,
        std.chimeNoteCount,
        `${label}: reducedMotion must preserve exact chime note count`
      );
      return { rm, std };
    };

    // 1. Witnessed dispatch phase
    checkReducedMotionProjection('dispatches');

    // 2. White line hold phase
    assert.equal(stage.acceptGateCall({ currentSelectionIds: [501, 502] }).ok, true);
    const waitView = checkReducedMotionProjection('awaiting_explicit_order');
    assert.ok(waitView.rm.captions.some((c) => c.text.includes('FORGE-MARSHAL')));
    assert.equal(waitView.rm.controlReturnedCoord, 'C3');

    // 3. Explicit docking -> verify every single Fracture stage in reduced motion!
    assert.equal(stage.issueExplicitDockOrder({ explicitReturnOrder: true }).ok, true);

    // Stage 0: lathe_spinup
    const latheView = checkReducedMotionProjection('lathe_spinup');
    assert.equal(latheView.rm.activeStageId, 'lathe_spinup');
    assert.equal(latheView.rm.staticComposedFrame.frameId, 'rm-yard-lathe-spinup');

    // Stage 1: plate_exchange (verbatim 31 kilos & Helios/Triad turns)
    stage.advance(4000);
    const exchangeView = checkReducedMotionProjection('plate_exchange');
    assert.equal(exchangeView.rm.activeStageId, 'plate_exchange');
    const exchangeText = exchangeView.rm.captions.map((c) => c.text).join('\n');
    assert.ok(exchangeText.includes('Thirty-one kilos, with the case.'));
    assert.ok(exchangeText.includes('Helios away. Next, Triad.'));
    assert.ok(exchangeText.includes('I can see underneath it.'));

    // Stage 2: ring_failure_outer (fixed view through the laundromat glass; standard has shake, reduced has 0 shake!)
    stage.advance(5500);
    const outerView = checkReducedMotionProjection('ring_failure_outer');
    assert.equal(outerView.rm.activeStageId, 'ring_failure_outer');
    assert.equal(outerView.rm.staticComposedFrame.frameId, 'rm-laundromat-glass-skyline');
    assert.ok(outerView.rm.staticComposedFrame.compositionDescription.toLowerCase().includes('laundromat glass'));
    assert.equal(outerView.std.cameraShakeEnabled, true);
    assert.equal(outerView.rm.cameraShakeEnabled, false);

    // Stage 3: ring_failure_inner (stationary view of the morning underneath the street)
    stage.advance(5000);
    const innerView = checkReducedMotionProjection('ring_failure_inner');
    assert.equal(innerView.rm.activeStageId, 'ring_failure_inner');
    assert.equal(innerView.rm.staticComposedFrame.frameId, 'rm-morning-underneath-street');
    assert.ok(
      innerView.rm.staticComposedFrame.compositionDescription.toLowerCase().includes('morning underneath the street')
    );

    // Stage 4: three_note_chime (third note captioned in full, control returned on C3)
    stage.advance(5000);
    const chimeView = checkReducedMotionProjection('three_note_chime');
    assert.equal(chimeView.rm.activeStageId, 'three_note_chime');
    assert.equal(chimeView.rm.chimeNoteCount, 3);
    assert.equal(chimeView.rm.fractureUnlocked, true);
    assert.equal(chimeView.rm.controlReturnedCoord, 'C3');
    assert.ok(chimeView.rm.plainAudioDescriptions[0].includes('COMPLETE 3 NOTES'));

    // Stage 5: orbital_reveal & fractured_complete
    stage.advance(7000);
    const orbitalView = checkReducedMotionProjection('orbital_reveal');
    assert.equal(orbitalView.rm.activeStageId, 'orbital_reveal');
    assert.equal(orbitalView.rm.horizonState, 'fractured');
    assert.equal(orbitalView.rm.controlReturnedCoord, 'C3');

    stage.advance(5000);
    assert.equal(stage.phase, 'fractured_complete');
    checkReducedMotionProjection('fractured_complete');
    stage.configureAccessibility({ reducedMotion: false, subtitlesEnabled: true, audioDescriptionsEnabled: true });
    assert.equal(stage.reducedMotion, false);
    assert.equal(stage.auditInvariants().ok, true);
  });

  test('integrates cleanly with a live five-leg CoreRelaySystem handoff and prevents duplicate lathe firing on immediate post-docking restore', () => {
    const relay = new CoreRelaySystem({
      scenarioId: CAMPAIGN_ENDING_ID,
      playerCommandId: 'glassbone',
      playerTeam: 0,
      initialCoreX: 20,
      initialCoreZ: 20,
      initialCoreCoord: 'A4',
      plates: createDefaultRelayPlates(),
      enemyExits: createDefaultEnemyExits(),
      dockingLine: createDefaultDockingLine(),
      units: [
        {
          id: 101,
          callsign: 'gb-node',
          type: 'engineer',
          factionId: 'glassbone',
          team: 0,
          x: 20,
          z: 20,
          hp: 180,
          baseSpeed: 5,
        },
        {
          id: 201,
          callsign: 'ch-stalker',
          type: 'droid',
          factionId: 'chitin',
          team: 0,
          x: 40,
          z: 20,
          hp: 180,
          baseSpeed: 6,
        },
        {
          id: 301,
          callsign: 'rb-tech',
          type: 'scout',
          factionId: 'rustborn',
          team: 0,
          x: 80,
          z: 20,
          hp: 180,
          baseSpeed: 8,
        },
        {
          id: 401,
          callsign: 'au-skimmer',
          type: 'skimmer',
          factionId: 'aurelia',
          team: 0,
          x: 120,
          z: 20,
          hp: 180,
          baseSpeed: 7,
        },
        {
          id: 501,
          callsign: 'ib-striker',
          type: 'droid',
          factionId: 'ironbloom',
          team: 0,
          x: 160,
          z: 20,
          hp: 200,
          baseSpeed: 6,
        },
      ],
    });
    assert.equal(relay.pickUpCore(101).ok, true);
    const legs: ReadonlyArray<readonly [string, number, number, number, 'E4' | 'E3' | 'A1' | 'A3']> = [
      ['plate-glassbone-to-chitin', 101, 201, 40, 'E4'],
      ['plate-chitin-to-rustborn', 201, 301, 80, 'E3'],
      ['plate-rustborn-to-aurelia', 301, 401, 120, 'A1'],
      ['plate-aurelia-to-ironbloom', 401, 501, 160, 'A3'],
    ];
    for (const [plateId, outId, inId, x, coord] of legs) {
      relay.moveUnit(outId, x, 20, coord);
      assert.equal(
        relay.executeRelayHandoff({ plateId, outgoingCarrierUnitId: outId, incomingReceiverUnitId: inId }).ok,
        true
      );
    }
    relay.moveUnit(501, 200, 20, 'C3');

    const stage = new FractureStageController({ playerCommandId: 'glassbone', coreRelay: relay });
    const accepted = stage.acceptGateCall({ currentSelectionIds: [101] });
    assert.equal(accepted.ok, true);
    assert.equal(accepted.selectionPreserved, false);
    assert.deepEqual(accepted.selectedUnitIds, [501]);

    // Dock -> capture immediately on tick 0 of lathe_spinup -> restore -> lathe_spinup MUST NOT fire a second time!
    assert.equal(stage.issueExplicitDockOrder({ explicitReturnOrder: true }).ok, true);
    const immediateDockCp = stage.captureCheckpoint('immediate-post-dock');
    assert.equal(immediateDockCp.sideOfDocking, 'mid_fracture');

    const replaySpies: FractureSequenceStageId[] = [];
    const restored = new FractureStageController({
      playerCommandId: 'glassbone',
      onSequenceStage: (s) => replaySpies.push(s.id),
    });
    assert.equal(restored.restoreCheckpoint(immediateDockCp).ok, true);
    assert.deepEqual(replaySpies, []);

    restored.advance(40_000);
    assert.equal(restored.phase, 'fractured_complete');
    assert.deepEqual(replaySpies, [
      'plate_exchange',
      'ring_failure_outer',
      'ring_failure_inner',
      'three_note_chime',
      'orbital_reveal',
    ]);
    assert.equal(restored.getSequenceProgress().stageFireCounts.lathe_spinup, 1);
    assert.equal(restored.getSequenceProgress().fractureTriggerCount, 1);
    assert.equal(restored.getSequenceProgress().chimeThreeNoteFireCount, 1);
    assert.equal(restored.auditInvariants().ok, true);
  });
});
