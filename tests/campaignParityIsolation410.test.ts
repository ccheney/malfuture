import assert from 'node:assert/strict';
import { describe, test } from 'vite-plus/test';
import { MAP_SIZE, TILE_SIZE } from '../src/engine/math.js';
import { CampaignSfxController } from '../src/engine/campaign/sfxController.js';
import {
  CAMPAIGN_LAST_LIFT_DOCKED_EVENT_ID,
  CAMPAIGN_NET_COMMAND_LIST,
  captureCampaignCheckpointBundle,
  computeSimCampaignHash,
  restoreCampaignCheckpointBundle,
  serializeCampaignCheckpointBundle,
  type CampaignCheckpointSimLike,
  type CampaignNetCommandName,
} from '../src/game/campaign/checkpoints.js';
import {
  attachCampaignChapterRoster,
  getCampaignChapterRoster,
  resolveCampaignChapterRoster,
} from '../src/game/campaign/chapterRoster.js';
import {
  CampaignConvoyDirector,
  buildSchoolConvoyConfig,
  type CampaignConvoyDirectorSnapshot,
} from '../src/game/campaign/convoys/index.js';
import {
  CoreRelaySystem,
  ORIGINAL_CORE_ID,
  getDisabledCampaignSocketBonuses,
} from '../src/game/campaign/coreRelay/index.js';
import { FractureStageController, type FractureStageCheckpoint } from '../src/game/campaign/finale/index.js';
import {
  auditHomeToBattleIsolation,
  openHomeSessionFromStore,
  prepareNextMissionLaunch,
} from '../src/game/campaign/homes/index.js';
import {
  advanceCampaignKnowledgeLedger,
  createCampaignKnowledgeViewer,
  projectCampaignAudioObservation,
  projectCampaignCaptionObservation,
  projectCampaignHudObservation,
  type CampaignKnowledgeSimLike,
  type CampaignKnowledgeWorld,
  type CampaignTeamKnowledgeLedger,
} from '../src/game/campaign/knowledgeGate.js';
import { createFreshCampaignProfileStore } from '../src/game/campaign/profiles.js';
import { canonicalJsonStringify, type CampaignScenarioRuntimeDef } from '../src/game/campaign/runtime/index.js';
import type { CampaignCommandId, CampaignMissionIndex } from '../src/game/campaign/types.js';
import {
  CampaignWorldDynamicsEngine,
  collectCrossingBandTiles,
  type AnyCampaignDynamicFeatureSpec,
  type CampaignWorldDynamicsSnapshot,
} from '../src/game/campaign/world/index.js';
import { SIM_DT, getMapsForMode } from '../src/game/config.js';
import { getCampaignSafeEntityInspectorData } from '../src/game/entityStats.js';
import { FOG_EXPLORED, FOG_UNEXPLORED, FOG_VISIBLE } from '../src/game/fogOfWar.js';
import { NIGHT_PHARMACY_BASE_CAMPAIGN_SPEC, loadCampaignMap } from '../src/game/map/campaign/index.js';
import { BIOME } from '../src/game/map/constants.js';
import {
  createPovSimView,
  inspectCampaignEntityForObserver,
  isCampaignCueVisibleToObserver,
  projectCampaignObserverObservation,
  type CampaignObserverContext,
} from '../src/game/observerGate.js';
import {
  PlaybackController,
  REPLAY_FORMAT,
  REPLAY_SIM_VERSION,
  REPLAY_TICK_RATE,
  REPLAY_VERSION,
  computeSimCheckpointHash,
  type ReplayCommandEntry,
  type ReplayData,
  type ReplaySimLike,
} from '../src/game/replayManager.js';
import { RelicSystem } from '../src/game/relicSystem.js';
import { Simulation, validateSavedMatchPayload, type SimulationOptions } from '../src/game/simulation.js';
import { StorageManager } from '../src/game/storageManager.js';
import {
  reconstructFullNetSnapshot,
  type NetCampaignSnapshotFields,
  type NetDeltaSnapshot,
} from '../src/game/sim/netCommands.js';
import { MAPGEN_VERSION, type GameModeId, type NetSnapshot, type SimulationLike } from '../src/game/types.js';
import {
  NetSession,
  SUPPORTED_COMMANDS,
  SUPPORTED_COMMAND_LIST,
  sanitizeGuestCommandPayload,
  type NetCommandAck,
  type NetRoomLike,
  type NetRoomPeer,
} from '../src/net/netSync.js';
import { decodeBinarySnapshot, encodeBinarySnapshot } from '../src/net/snapshotBinary.js';
import { WebMcpBridge, buildCampaignKnowledgeWebMcpSummary, type WebMcpSimLike } from '../src/net/webmcp.js';
import { buildCampaignHudViewModel } from '../src/ui/campaignHud.js';

// ============================================================================
// Shared #410 Parity, Wire, and Fog Inspection Helpers
// ============================================================================

const COMPETITIVE_MODES: readonly GameModeId[] = Object.freeze([
  'skirmish',
  'siege_protocol',
  'monolith_siege',
  'superweapon_race',
  'nomadic_mcv',
  'tactical_gauntlet',
]);

function assertExactBuildingWireRows(snap: NetSnapshot): void {
  assert.ok(snap.buildings.length > 0, 'Snapshot must carry building rows');
  for (const row of snap.buildings) {
    const bType = row[1];
    const baseLen = bType === 'launchpad' ? 32 : 28;
    const valid =
      row.length === baseLen ||
      (row.length === baseLen + 1 && row[baseLen] !== null && typeof row[baseLen] === 'object');
    assert.ok(
      valid,
      `Building wire row for "${String(bType)}" must have exact length ${baseLen} (or +1 status tail), got ${row.length}`
    );
  }
}

function makeMinimalReplayData(
  seed: number,
  totalTicks: number,
  commands: ReplayCommandEntry[],
  checkpoints: Array<{ tick: number; hash: string }>
): ReplayData {
  return {
    format: REPLAY_FORMAT,
    v: REPLAY_VERSION,
    mapgenVersion: MAPGEN_VERSION,
    tickRate: REPLAY_TICK_RATE,
    createdAt: 1734154655000,
    header: {
      title: 'Campaign Parity #410 Replay',
      simVersion: REPLAY_SIM_VERSION,
      mapId: 'rustbasin',
      seed,
      mapgenVersion: MAPGEN_VERSION,
      dayNightEnabled: true,
      weatherEnabled: true,
      procedural: null,
      matchConfig: {},
      teams: [
        {
          id: 0,
          name: 'Command',
          faction: 'ironbloom',
          allianceTeam: 1,
          colorIndex: 0,
          isHuman: true,
          difficulty: 'normal',
        },
        {
          id: 1,
          name: 'Opposition',
          faction: 'glassbone',
          allianceTeam: 2,
          colorIndex: 1,
          isHuman: false,
          difficulty: 'normal',
        },
      ],
      localTeam: 0,
      mutators: null,
      startingCredits: 3000,
      version: '2.0.0',
    },
    totalTicks,
    commands,
    checkpoints,
  };
}

function buildScenarioDef(
  scenarioId: string,
  commandId: CampaignCommandId,
  checkpointId: string
): CampaignScenarioRuntimeDef {
  return {
    id: scenarioId,
    title: `Rehearsal ${scenarioId}`,
    commandId,
    playerTeam: 0,
    endingRules: { replaceSkirmishEndings: true },
    initialState: {
      phaseId: 'phase-open',
      roadState: { 'B3-C3': 'open', 'C4-D4': 'warning' },
      civilianStates: { witness_clerk: 'waiting' },
      attachedParcels: {},
      publicKnowledgeIds: [`brief:${scenarioId}`],
      dialogueLineVersions: { line_main: 'initial' },
      flags: { terrain_settled: false, route_cleared: false },
      counters: { milestones: 0 },
    },
    objectives: [
      {
        id: 'obj-primary',
        title: 'Complete active district milestone',
        priority: 'primary',
        kind: 'deliver',
        completeWhen: { kind: 'flag_equals', flag: 'route_cleared', value: true },
      },
    ],
    discoveries: [
      {
        id: 'disc-witness-mark',
        coord: 'C3',
        title: 'Witnessed street mark',
        summary: 'Fresh chalk direction on the crossing pier.',
        dialogueKey: 'line_main',
        defaultLineVersion: 'witnessed_mark',
      },
    ],
    timers: [
      {
        id: 'timer-crossing',
        label: 'Crossing window',
        durationSec: 20,
        warningThresholdsSec: [12, 5],
        startTriggerId: 'trig-witness',
      },
    ],
    sideJobs: [
      {
        spec: {
          id: `${scenarioId}:sj:escort-parcel`,
          title: 'Escort sealed parcel through street crossing',
          acceptCoord: 'B2',
          returnCoord: 'D4',
          physicalRule: 'Courier carries parcel while escorting convoy.',
          canAbandonAnytime: true,
          waitsForDeliberateAction: true,
          rewardId: `${scenarioId}:reward:escort-favor`,
          rewardSummary: 'Siding crew opens spare gate',
          rewardPolicy: 'once_per_campaign',
          optional: true,
        },
        targetProgress: 2,
        parcelId: 'parcel:sealed-manifest',
        reward: {
          id: `${scenarioId}:reward:escort-favor`,
          summary: 'Escort favor',
          credits: 150,
          alloy: 80,
          storyFlags: { escort_favor_done: true },
        },
        allowReacceptAfterAbandon: true,
      },
    ],
    checkpoints: [
      {
        id: checkpointId,
        label: `Checkpoint ${checkpointId}`,
        beforeIrreversibleEventId: `${scenarioId}:irreversible:${checkpointId}`,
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
    triggers: [
      {
        id: 'trig-witness',
        priority: 1,
        when: { kind: 'discovery', discoveryId: 'disc-witness-mark' },
        actions: [
          { kind: 'increment_counter', counter: 'milestones', delta: 1 },
          { kind: 'set_civilian_state', civilianId: 'witness_clerk', state: 'briefed' },
        ],
      },
    ],
  };
}

function makeBaseKnowledgeWorld(
  scenarioId: string,
  anchorX: number,
  anchorZ: number,
  bridgeState: 'intact' | 'collapsed' = 'intact'
): CampaignKnowledgeWorld {
  return {
    scenarioId,
    clues: [
      {
        id: 'clue-crossing-chalk',
        kind: 'note',
        coord: 'C3',
        x: anchorX,
        z: anchorZ,
        shapeLabel: 'Chalk-marked pier',
        scanCanRevealShape: true,
        witnessedTitle: 'Crossing manifest note',
        witnessedSummary: 'Directs the escort onto the dry upper span.',
        noteText: 'Upper span holds until 05:02.',
        witnessRequirement: { requiresCurrentSight: true, maxDistance: 28 },
      },
    ],
    contacts: [],
    structures: [
      {
        id: 'struct-sluice-house',
        label: 'Sluice House',
        coord: 'B3',
        x: anchorX + 2,
        z: anchorZ,
        ownerTeam: 0,
        status: 'intact',
        hp: 500,
        maxHp: 500,
        signText: 'SLUICE 2',
      },
    ],
    bridges: [
      {
        id: 'bridge-crossing',
        label: 'Crossing Span',
        coord: 'C3',
        x: anchorX,
        z: anchorZ + 2,
        state: bridgeState,
      },
    ],
    publicDispatches: [
      {
        id: 'disp-public-410',
        channel: 'District PA',
        scope: 'district',
        issuedAtTick: 1,
        issuedAtSimSec: 0.05,
        headline: 'Crossing shift active',
        verbatimText: 'All crews clear lower apron before the gates cycle.',
        soundDescription: 'Two dull brass horn notes across the yard.',
      },
    ],
    sensoryCues: [],
    teamLedgers: {
      0: {
        team: 0,
        rememberedStructures: {},
        rememberedBridges: {},
        witnessedClues: {},
        knownRumors: [
          {
            id: 'rumor-dispatch-410',
            kind: 'phone_report',
            label: 'Sluice caller',
            coord: 'D3',
            source: 'Gate phone',
            reportedAtTick: 0,
            reportedAtSimSec: 0,
            claim: 'Spare tractor waiting on the upper siding.',
            stale: false,
            verificationStatus: 'unverified',
          },
        ],
        receivedDispatchIds: ['disp-public-410'],
      },
    },
  };
}

function spawnCampaignSim(
  scenario: CampaignScenarioRuntimeDef,
  seed: number,
  commandId: CampaignCommandId,
  missionIndex: CampaignMissionIndex,
  attachKnowledgeAndRoster = true
): Simulation {
  const sim = new Simulation({
    mapId: 'rustbasin',
    seed,
    enableAI: false,
    weatherEnabled: false,
    campaignScenario: {
      definition: scenario,
      options: { seed, difficulty: 'standard', playerTeam: 0 },
    },
  });
  if (attachKnowledgeAndRoster) {
    const yard = sim.buildings.find((b) => b.team === 0 && b.type === 'yard');
    (sim as unknown as CampaignCheckpointSimLike).campaignKnowledge = makeBaseKnowledgeWorld(
      scenario.id,
      yard?.x ?? 40,
      yard?.z ?? 40
    );
    attachCampaignChapterRoster(sim, resolveCampaignChapterRoster(commandId, missionIndex, { team: 0 }));
  }
  return sim;
}

function updateTeam0Knowledge(sim: Simulation): void {
  const host = sim as unknown as CampaignCheckpointSimLike;
  const world = host.campaignKnowledge;
  if (!world) return;
  const ledger = world.teamLedgers[0];
  if (!ledger) return;
  const next = advanceCampaignKnowledgeLedger(
    ledger,
    sim as unknown as CampaignKnowledgeSimLike,
    world,
    createCampaignKnowledgeViewer({ viewerTeam: 0, mode: 'player' })
  );
  host.campaignKnowledge = {
    ...world,
    teamLedgers: { ...world.teamLedgers, 0: next },
  };
}

interface FourPathStepHook {
  readonly tick: number;
  readonly netCmd?: { readonly team: number; readonly cmd: string; readonly payload: Record<string, unknown> };
  readonly sideEffect?: (sim: Simulation) => void;
}

interface FourPathConfig {
  readonly scenario: CampaignScenarioRuntimeDef;
  readonly commandId: CampaignCommandId;
  readonly missionIndex: CampaignMissionIndex;
  readonly checkpointId: string;
  readonly seed: number;
  readonly checkpointTick: number;
  readonly totalTicks: number;
  readonly buildHooks: (sim: Simulation) => readonly FourPathStepHook[];
  readonly assertAtCheckpoint: (sim: Simulation, label: string) => void;
  readonly assertAtEnd?: (sim: Simulation, label: string) => void;
}

/**
 * Verifies Direct Play === serializeState/restoreState (+ checkpoint bundle) === PlaybackController Replay
 * === packNetSnapshot/applyNetSnapshot (full, binary codec, and delta) on a live campaign Simulation.
 */
function runFourPathSimParity(cfg: FourPathConfig): {
  readonly directHashAtCp: string;
  readonly directHashAtEnd: string;
  readonly campaignHashAtCp: string;
  readonly campaignHashAtEnd: string;
} {
  const executeHooksAtTick = (
    sim: Simulation,
    tick: number,
    hooks: readonly FourPathStepHook[],
    runNetCmds: boolean
  ) => {
    for (const h of hooks) {
      if (h.tick !== tick) continue;
      if (runNetCmds && h.netCmd) {
        assert.equal(
          sim.executeNetCommand(h.netCmd.team, h.netCmd.cmd, h.netCmd.payload),
          true,
          `Expected command "${h.netCmd.cmd}" to succeed at tick ${tick}`
        );
      }
      h.sideEffect?.(sim);
    }
  };

  // Path 1: Direct play
  const simDirect = spawnCampaignSim(cfg.scenario, cfg.seed, cfg.commandId, cfg.missionIndex, true);
  const hooks = cfg.buildHooks(simDirect);
  for (let t = 1; t <= cfg.checkpointTick; t++) {
    executeHooksAtTick(simDirect, t, hooks, true);
    simDirect.step(SIM_DT);
  }
  cfg.assertAtCheckpoint(simDirect, 'direct');

  const directHashAtCp = computeSimCheckpointHash(simDirect as unknown as ReplaySimLike);
  const campaignHashAtCp = computeSimCampaignHash(simDirect as unknown as CampaignCheckpointSimLike);
  assert.ok(campaignHashAtCp, 'Campaign hash must be non-null during campaign run');
  const rtHashAtCp = simDirect.campaignRuntime!.computeStateHash();

  // Capture BOTH raw serializeState JSON AND verified CampaignCheckpointBundle at checkpointTick
  const rawSaveJson = JSON.stringify(simDirect.serializeState());
  const bundle = captureCampaignCheckpointBundle(simDirect as unknown as CampaignCheckpointSimLike, {
    checkpointId: cfg.checkpointId,
    simCheckpointHash: directHashAtCp,
  });
  const rawBundleJson = serializeCampaignCheckpointBundle(bundle);

  // Pack full net snapshot + verify 28/32 building row contract + binary wire codec
  const fullSnapCp = simDirect.packNetSnapshot(0) as NetSnapshot & NetCampaignSnapshotFields;
  assertExactBuildingWireRows(fullSnapCp);
  assert.ok(fullSnapCp.campaign, 'Campaign net snapshot must carry campaign state');
  const encodedBytes = encodeBinarySnapshot(fullSnapCp);
  assert.ok(encodedBytes, 'Binary snapshot codec must encode campaign snapshot');
  const decodedSnapCp = decodeBinarySnapshot(encodedBytes)!;
  assertExactBuildingWireRows(decodedSnapCp);

  // Path 4a: Apply full binary-decoded net snapshot on guest Simulation at checkpointTick
  const simGuest = new Simulation({
    mapId: 'rustbasin',
    seed: cfg.seed,
    enableAI: false,
    weatherEnabled: false,
    isNetClient: true,
    campaignScenario: {
      definition: cfg.scenario,
      options: { seed: cfg.seed, difficulty: 'standard', playerTeam: 0 },
    },
  });
  assert.equal(simGuest.applyNetSnapshot(decodedSnapCp), true);
  assert.equal(simGuest.campaignRuntime!.computeStateHash(), rtHashAtCp);
  assert.equal(computeSimCampaignHash(simGuest as unknown as CampaignCheckpointSimLike), campaignHashAtCp);
  assert.equal(getCampaignChapterRoster(simGuest)?.key, getCampaignChapterRoster(simDirect)?.key);
  assert.equal(
    canonicalJsonStringify((simGuest as unknown as CampaignCheckpointSimLike).campaignKnowledge),
    canonicalJsonStringify((simDirect as unknown as CampaignCheckpointSimLike).campaignKnowledge)
  );
  const baseWithSeq: NetSnapshot = { ...fullSnapCp, netSeq: 1 };

  // Continue Path 1 (Direct play) through totalTicks
  for (let t = cfg.checkpointTick + 1; t <= cfg.totalTicks; t++) {
    executeHooksAtTick(simDirect, t, hooks, true);
    simDirect.step(SIM_DT);
  }
  const directHashAtEnd = computeSimCheckpointHash(simDirect as unknown as ReplaySimLike);
  const campaignHashAtEnd = computeSimCampaignHash(simDirect as unknown as CampaignCheckpointSimLike)!;
  const rtHashAtEnd = simDirect.campaignRuntime!.computeStateHash();
  cfg.assertAtEnd?.(simDirect, 'direct');

  // Path 4b: Pack delta snapshot at end -> reconstruct full -> apply on guest -> verify exact campaign & entity parity
  const deltaSnapEnd = simDirect.packNetSnapshot(baseWithSeq.eventSeq ?? 0, baseWithSeq) as NetDeltaSnapshot;
  assert.equal(deltaSnapEnd.delta, true);
  const rebuiltEnd = reconstructFullNetSnapshot(baseWithSeq, deltaSnapEnd) as NetSnapshot & NetCampaignSnapshotFields;
  assertExactBuildingWireRows(rebuiltEnd);
  assert.equal(simGuest.applyNetSnapshot(rebuiltEnd), true);
  assert.equal(simGuest.campaignRuntime!.computeStateHash(), rtHashAtEnd);
  assert.equal(computeSimCampaignHash(simGuest as unknown as CampaignCheckpointSimLike), campaignHashAtEnd);
  assert.equal(simGuest.units.length, simDirect.units.length);
  assert.equal(simGuest.buildings.length, simDirect.buildings.length);

  // Path 2a: Direct serializeState -> restoreState round-trip from checkpointTick to totalTicks
  const simRestored = spawnCampaignSim(cfg.scenario, cfg.seed, cfg.commandId, cfg.missionIndex, false);
  assert.equal(simRestored.restoreState(JSON.parse(rawSaveJson) as Record<string, unknown>), true);
  assert.equal(computeSimCheckpointHash(simRestored as unknown as ReplaySimLike), directHashAtCp);
  assert.equal(computeSimCampaignHash(simRestored as unknown as CampaignCheckpointSimLike), campaignHashAtCp);
  cfg.assertAtCheckpoint(simRestored, 'restored-save');
  for (let t = cfg.checkpointTick + 1; t <= cfg.totalTicks; t++) {
    executeHooksAtTick(simRestored, t, hooks, true);
    simRestored.step(SIM_DT);
  }
  assert.equal(computeSimCheckpointHash(simRestored as unknown as ReplaySimLike), directHashAtEnd);
  assert.equal(computeSimCampaignHash(simRestored as unknown as CampaignCheckpointSimLike), campaignHashAtEnd);
  assert.equal(simRestored.campaignRuntime!.computeStateHash(), rtHashAtEnd);
  cfg.assertAtEnd?.(simRestored, 'restored-save');

  // Path 2b: Verified CampaignCheckpointBundle restore round-trip from checkpointTick to totalTicks
  const simBundle = spawnCampaignSim(cfg.scenario, cfg.seed, cfg.commandId, cfg.missionIndex, false);
  const bundleRes = restoreCampaignCheckpointBundle(simBundle as unknown as CampaignCheckpointSimLike, rawBundleJson, {
    expectedMissionId: cfg.scenario.id,
  });
  assert.equal(bundleRes.ok, true);
  assert.equal(computeSimCheckpointHash(simBundle as unknown as ReplaySimLike), directHashAtCp);
  for (let t = cfg.checkpointTick + 1; t <= cfg.totalTicks; t++) {
    executeHooksAtTick(simBundle, t, hooks, true);
    simBundle.step(SIM_DT);
  }
  assert.equal(computeSimCheckpointHash(simBundle as unknown as ReplaySimLike), directHashAtEnd);
  assert.equal(computeSimCampaignHash(simBundle as unknown as CampaignCheckpointSimLike), campaignHashAtEnd);

  // Path 3: PlaybackController full replay from tick 0 with checkpoint hash verification
  const simReplay = spawnCampaignSim(cfg.scenario, cfg.seed, cfg.commandId, cfg.missionIndex, true);
  const replayCommands: ReplayCommandEntry[] = [];
  let seq = 0;
  for (const h of hooks) {
    if (h.netCmd) {
      replayCommands.push({
        tick: h.tick - 1,
        seq: ++seq,
        team: h.netCmd.team,
        cmd: h.netCmd.cmd,
        payload: h.netCmd.payload,
      });
    }
  }
  const replayData = makeMinimalReplayData(cfg.seed, cfg.totalTicks, replayCommands, [
    { tick: cfg.checkpointTick, hash: directHashAtCp },
    { tick: cfg.totalTicks, hash: directHashAtEnd },
  ]);
  let mismatches = 0;
  const playback = new PlaybackController(replayData, {
    sim: simReplay as unknown as ReplaySimLike,
    onTickCommands: (tick) => {
      executeHooksAtTick(simReplay, tick + 1, hooks, false);
    },
    onCheckpointMismatch: () => {
      mismatches += 1;
    },
  });
  playback.stepTicks(cfg.totalTicks);
  assert.equal(mismatches, 0, `PlaybackController reported ${mismatches} checkpoint mismatch(es)`);
  assert.equal(playback.diverged, false);
  assert.equal(computeSimCheckpointHash(simReplay as unknown as ReplaySimLike), directHashAtEnd);
  assert.equal(computeSimCampaignHash(simReplay as unknown as CampaignCheckpointSimLike), campaignHashAtEnd);
  assert.equal(simReplay.campaignRuntime!.computeStateHash(), rtHashAtEnd);
  cfg.assertAtEnd?.(simReplay, 'replay');

  return { directHashAtCp, directHashAtEnd, campaignHashAtCp, campaignHashAtEnd };
}

function buildTerrainChangeFeatures(map: ReturnType<typeof loadCampaignMap>): AnyCampaignDynamicFeatureSpec[] {
  const bridgeBand = collectCrossingBandTiles(map, 'runnel-ford', 1, 2);
  const floodBand = collectCrossingBandTiles(map, 'pink-landing-ford', 1, 2);
  const galleryBand = collectCrossingBandTiles(map, 'bathhouse-link', 1, 2);
  const closedGround = {
    infantry: false,
    wheeled: false,
    tracked: false,
    hover: true,
    amphibious: false,
    air: true,
  } as const;
  return [
    {
      id: 'dyn-temp-bridge',
      name: 'Runnel Temporary Span',
      kind: 'temporary_bridge',
      coord: 'C4',
      initialState: 'open',
      tiles: bridgeBand.tiles,
      linkedCrossingIds: ['runnel-ford'],
      approachTiles: bridgeBand.approachTiles,
      warningLeadMs: 400,
      warningVisualCue: 'amber_deck_strobe',
      warningAudioCueId: 'whistle_double',
      collisionEffect: {
        activeClassPassability: closedGround,
        activeWalkGridValue: 0,
        activeBuildGridValue: 0,
        activeBiomeOverride: BIOME.SEEP,
        hazardDps: 0,
        hazardKind: 'none',
      },
      reachableFallback: {
        id: 'fb-bridge-410',
        name: 'South Apron Detour',
        kind: 'alternate_crossing',
        fromCoord: 'C4',
        toCoord: 'D4',
        requiredClasses: ['infantry', 'wheeled', 'tracked', 'hover', 'amphibious', 'air'],
      },
    },
    {
      id: 'dyn-flood-surge',
      name: 'Pink Landing Tide Surge',
      kind: 'flood_level',
      coord: 'C3',
      initialState: 'low',
      tiles: floodBand.tiles,
      linkedCrossingIds: ['pink-landing-ford'],
      approachTiles: floodBand.approachTiles,
      warningLeadMs: 350,
      warningVisualCue: 'spillway_foam',
      warningAudioCueId: 'spillway_horn',
      activeDurationMs: 450,
      recedeDurationMs: 300,
      collisionEffect: {
        activeClassPassability: { ...closedGround, amphibious: true },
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
        id: 'fb-flood-410',
        name: 'High Pharmacy Ramp',
        kind: 'detour_road',
        fromCoord: 'C4',
        toCoord: 'C2',
        requiredClasses: ['infantry', 'wheeled', 'tracked', 'hover', 'amphibious', 'air'],
      },
    },
    {
      id: 'dyn-closing-gallery',
      name: 'Bathhouse Shutter Gallery',
      kind: 'closing_gallery',
      coord: 'C2',
      initialState: 'open',
      tiles: galleryBand.tiles,
      linkedCrossingIds: ['bathhouse-link'],
      approachTiles: galleryBand.approachTiles,
      warningLeadMs: 400,
      warningVisualCue: 'shutter_amber_latch',
      warningAudioCueId: 'shutter_winch',
      collisionEffect: {
        activeClassPassability: { ...closedGround, hover: false },
        activeWalkGridValue: 0,
        activeBuildGridValue: 0,
        hazardDps: 0,
        hazardKind: 'none',
      },
      reachableFallback: {
        id: 'fb-gallery-410',
        name: 'Lower Courtyard Link',
        kind: 'return_route',
        fromCoord: 'E2',
        toCoord: 'D2',
        requiredClasses: ['infantry', 'wheeled', 'tracked'],
      },
    },
  ];
}

async function connectSkirmishLobbyPair(roomCode = 'MALF-410T'): Promise<{
  hostNet: NetSession;
  guestNet: NetSession;
  deliverAll: () => void;
  sendGuestFrameAndCaptureAck: (frame: Record<string, unknown>) => Record<string, unknown> | undefined;
}> {
  const frames: Array<{ dst: 'host' | 'guest'; src: string; body: Record<string, unknown> }> = [];
  const hostRoster = new Map<string, NetRoomPeer>();
  const guestRoster = new Map<string, NetRoomPeer>();
  const enqueue = (dst: 'host' | 'guest', src: string, body: Record<string, unknown>): void => {
    frames.push({ dst, src, body: structuredClone(body) });
  };

  const hostRoom: NetRoomLike = {
    localPeerId: 'host-410',
    roomCode,
    peers: hostRoster,
    hostRoom: async () => ({ roomCode, peerId: 'host-410' }),
    send: (peerId, msg) => {
      if (peerId === 'guest-410') enqueue('guest', 'host-410', msg);
      return true;
    },
    broadcast: (msg) => {
      if (hostRoster.has('guest-410')) enqueue('guest', 'host-410', msg);
      return hostRoster.size;
    },
    sendToHost: () => false,
    getPeers: () => [...hostRoster.values()],
    getRttMs: () => 8,
  };

  const guestRoom: NetRoomLike = {
    localPeerId: 'guest-410',
    roomCode,
    peers: guestRoster,
    joinRoom: async () => {
      const guestPeer: NetRoomPeer = { peerId: 'guest-410', callsign: 'GuestCmd' };
      const hostPeer: NetRoomPeer = { peerId: 'host-410', callsign: 'HostCmd' };
      hostRoster.set(guestPeer.peerId, guestPeer);
      guestRoster.set(hostPeer.peerId, hostPeer);
      queueMicrotask(() => {
        hostRoom.onPeerJoined?.(guestPeer);
        guestRoom.onPeerJoined?.(hostPeer);
      });
      return { roomCode, peerId: 'guest-410' };
    },
    send: (_pid, msg) => {
      enqueue('host', 'guest-410', msg);
      return true;
    },
    broadcast: () => 0,
    sendToHost: (msg) => {
      enqueue('host', 'guest-410', msg);
      return true;
    },
    getRttMs: () => 8,
    getPeers: () => [...guestRoster.values()],
  };

  const makeSession = (room: NetRoomLike, callsign: string): NetSession =>
    new NetSession({ room, callsign, mapgenVersion: MAPGEN_VERSION });
  const hostNet = makeSession(hostRoom, 'HostCmd');
  const guestNet = makeSession(guestRoom, 'GuestCmd');

  const deliverAll = (): void => {
    let remaining = 400;
    while (frames.length > 0 && remaining-- > 0) {
      const nextFrame = frames.shift()!;
      (nextFrame.dst === 'host' ? hostRoom : guestRoom).onMessage?.(nextFrame.src, nextFrame.body);
    }
  };

  const sendGuestFrameAndCaptureAck = (frame: Record<string, unknown>): Record<string, unknown> | undefined => {
    const replies: Record<string, unknown>[] = [];
    const origSend = hostNet.room.send;
    hostNet.room.send = (pid, m) => {
      if (m.t === 'cmd_ack') replies.push(m);
      return origSend(pid, m);
    };
    frames.push({ dst: 'host', src: 'guest-410', body: frame });
    deliverAll();
    hostNet.room.send = origSend;
    return replies[0];
  };

  await hostNet.host('HostCmd', { mapId: 'rustbasin', gameMode: 'skirmish', playerCount: 2 });
  await guestNet.join(roomCode, 'GuestCmd');
  await Promise.resolve();
  deliverAll();
  assert.equal(guestNet.localTeam, 1, 'Connected lobby guest must hold team 1');

  return { hostNet, guestNet, deliverAll, sendGuestFrameAndCaptureAck };
}

function paintFogRegion(sim: Simulation, wx: number, wz: number, state: number, radiusTiles = 2): void {
  const cx = Math.floor(wx / TILE_SIZE);
  const cz = Math.floor(wz / TILE_SIZE);
  const t0Grid = sim.teamFogs?.[0]?.grid;
  for (let tz = Math.max(0, cz - radiusTiles); tz <= Math.min(MAP_SIZE - 1, cz + radiusTiles); tz++) {
    const row = tz * MAP_SIZE;
    for (let tx = Math.max(0, cx - radiusTiles); tx <= Math.min(MAP_SIZE - 1, cx + radiusTiles); tx++) {
      sim.fog.grid[row + tx] = state;
      if (t0Grid) t0Grid[row + tx] = state;
    }
  }
}

function freezeRecursively<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value as Record<string, unknown>)) {
      freezeRecursively(child);
    }
  }
  return value;
}

// ============================================================================
// Acceptance Check 1: Four-Path Parity Across All Four Critical Moments
// ============================================================================

describe('Issue #410 · Acceptance Check 1: Four-path parity across mid-escort, terrain change, post-witness, and joint control', () => {
  test('1.1 mid-escort: articulated convoy + courier parcel match identically across direct, restore, replay, and net snapshots', () => {
    const scenario = buildScenarioDef('rustborn-05', 'rustborn', 'cp-mid-escort');
    const convoyCfg = buildSchoolConvoyConfig({ survivingTractors: 4 });
    const CP_TICK = 45;
    const END_TICK = 100;

    // Live Simulation 4-path parity (courier unit mid-escort with parcel attached + moving orders)
    runFourPathSimParity({
      scenario,
      commandId: 'rustborn',
      missionIndex: 5,
      checkpointId: 'cp-mid-escort',
      seed: 4101,
      checkpointTick: CP_TICK,
      totalTicks: END_TICK,
      buildHooks: (sim) => {
        const courier = sim.units.find((u) => u.team === 0 && u.hp > 0)!;
        assert.ok(courier, 'Expected starting escort courier unit');
        return [
          {
            tick: 10,
            netCmd: {
              team: 0,
              cmd: 'campaign_accept_side_job',
              payload: { sideJobId: 'rustborn-05:sj:escort-parcel', unitId: courier.id },
            },
          },
          {
            tick: 12,
            netCmd: {
              team: 0,
              cmd: 'move',
              payload: { unitIds: [courier.id], x: courier.x + 14, z: courier.z + 6 },
            },
          },
          {
            tick: 70,
            netCmd: {
              team: 0,
              cmd: 'move',
              payload: { unitIds: [courier.id], x: courier.x + 22, z: courier.z + 10 },
            },
          },
          {
            tick: 90,
            sideEffect: (s) => {
              s.campaignRuntime!.setFlag('route_cleared', true);
            },
          },
        ];
      },
      assertAtCheckpoint: (sim, label) => {
        const st = sim.campaignRuntime!.getState();
        const sj = st.sideJobs['rustborn-05:sj:escort-parcel'];
        assert.equal(sj.status, 'active', `${label}: side-job escort must be active mid-route`);
        const attached = Object.values(st.attachedParcels).filter(Boolean);
        assert.deepEqual(attached, ['parcel:sealed-manifest'], `${label}: courier must hold parcel mid-escort`);
      },
      assertAtEnd: (sim, label) => {
        assert.equal(
          sim.campaignRuntime!.getState().flags.route_cleared,
          true,
          `${label}: escort milestone must finish`
        );
      },
    });

    // Articulated Convoy Director mid-escort parity: direct vs serializeState/restoreState vs fresh replay
    const convoyDirect = new CampaignConvoyDirector(convoyCfg);
    convoyDirect.stepTicks(180);
    const convoySnapAtCp = JSON.parse(JSON.stringify(convoyDirect.serializeState())) as CampaignConvoyDirectorSnapshot;
    const convoyHashAtCp = convoyDirect.computeStateHash();
    const liveConvoyAtCp = Object.values(convoySnapAtCp.convoys)[0];
    assert.ok(liveConvoyAtCp && liveConvoyAtCp.arcDist > 0, 'Articulated convoy must be mid-route at checkpoint');
    assert.ok(liveConvoyAtCp.segments.length >= 2, 'Articulated convoy must have coupled carriages mid-route');

    convoyDirect.stepTicks(220);
    const convoyHashAtEnd = convoyDirect.computeStateHash();

    const convoyRestored = new CampaignConvoyDirector(convoyCfg);
    convoyRestored.restoreState(convoySnapAtCp);
    assert.equal(convoyRestored.computeStateHash(), convoyHashAtCp);
    convoyRestored.stepTicks(220);
    assert.equal(convoyRestored.computeStateHash(), convoyHashAtEnd);

    const convoyReplay = new CampaignConvoyDirector(convoyCfg);
    convoyReplay.stepTicks(400);
    assert.equal(convoyReplay.computeStateHash(), convoyHashAtEnd);
  });

  test('1.2 terrain change: temporary bridge, flood surge, and closing gallery mid-transition match across all four paths', () => {
    const scenario = buildScenarioDef('glassbone-04', 'glassbone', 'cp-terrain-mid');
    const CP_TICK = 40;
    const END_TICK = 95;

    // Live Simulation 4-path parity through road/terrain state flip and briefing pause during change
    runFourPathSimParity({
      scenario,
      commandId: 'glassbone',
      missionIndex: 4,
      checkpointId: 'cp-terrain-mid',
      seed: 4102,
      checkpointTick: CP_TICK,
      totalTicks: END_TICK,
      buildHooks: (sim) => {
        const unit = sim.units.find((u) => u.team === 0 && u.hp > 0)!;
        return [
          {
            tick: 15,
            sideEffect: (s) => {
              s.campaignRuntime!.setRoadState('C4-D4', 'warning');
            },
          },
          {
            tick: 25,
            netCmd: {
              team: 0,
              cmd: 'campaign_set_briefing_pause',
              payload: { paused: true, reason: 'bridge-warning' },
            },
          },
          {
            tick: 32,
            netCmd: {
              team: 0,
              cmd: 'campaign_set_briefing_pause',
              payload: { paused: false, reason: 'bridge-warning' },
            },
          },
          {
            tick: 35,
            netCmd: { team: 0, cmd: 'move', payload: { unitIds: [unit.id], x: unit.x + 10, z: unit.z + 4 } },
          },
          {
            tick: 65,
            sideEffect: (s) => {
              s.campaignRuntime!.setRoadState('C4-D4', 'blocked');
              s.campaignRuntime!.setFlag('terrain_settled', true);
            },
          },
        ];
      },
      assertAtCheckpoint: (sim, label) => {
        assert.equal(
          sim.campaignRuntime!.getState().roadState['C4-D4'],
          'warning',
          `${label}: crossing must be mid-transition at checkpoint`
        );
      },
      assertAtEnd: (sim, label) => {
        assert.equal(sim.campaignRuntime!.getState().roadState['C4-D4'], 'blocked', `${label}: crossing must settle`);
      },
    });

    // Live CampaignWorldDynamicsEngine mid-transition parity across temporary_bridge + flood_level + closing_gallery
    const makeDynamicsPair = () => {
      const map = loadCampaignMap(NIGHT_PHARMACY_BASE_CAMPAIGN_SPEC, { seed: 41020, strict: true });
      const features = buildTerrainChangeFeatures(map);
      const engine = new CampaignWorldDynamicsEngine(map, {
        scenarioId: 'glassbone-04-dynamics',
        features,
        strictValidation: true,
        schedule: [
          {
            id: 'sched-bridge',
            atTick: 10,
            action: { kind: 'trigger_feature', featureId: 'dyn-temp-bridge', targetState: 'retracted_or_collapsed' },
          },
          {
            id: 'sched-flood',
            atTick: 10,
            action: { kind: 'trigger_feature', featureId: 'dyn-flood-surge', targetState: 'flooded' },
          },
          {
            id: 'sched-gallery',
            atTick: 10,
            action: { kind: 'trigger_feature', featureId: 'dyn-closing-gallery', targetState: 'sealed' },
          },
        ],
      });
      return { map, features, engine };
    };

    const directDyn = makeDynamicsPair();
    // Tick 13 = 150ms into 350-400ms warning leads -> ALL THREE dynamic features are actively mid-transition!
    for (let i = 0; i < 13; i++) directDyn.engine.step();
    const bridgeMid = directDyn.engine.getFeatureState('dyn-temp-bridge')!;
    const floodMid = directDyn.engine.getFeatureState('dyn-flood-surge')!;
    const galleryMid = directDyn.engine.getFeatureState('dyn-closing-gallery')!;
    assert.equal(bridgeMid.state, 'warning');
    assert.equal(floodMid.state, 'warning_rising');
    assert.equal(galleryMid.state, 'warning_shutter');
    assert.ok(bridgeMid.warningRemainingMs > 0 && floodMid.warningRemainingMs > 0 && galleryMid.warningRemainingMs > 0);

    const midSnap = JSON.parse(JSON.stringify(directDyn.engine.exportSnapshot())) as CampaignWorldDynamicsSnapshot;
    const midHash = directDyn.engine.computeStateHash();

    for (let i = 0; i < 30; i++) directDyn.engine.step();
    const endHash = directDyn.engine.computeStateHash();
    assert.equal(directDyn.engine.getFeatureState('dyn-temp-bridge')!.state, 'retracted_or_collapsed');
    assert.equal(directDyn.engine.getFeatureState('dyn-closing-gallery')!.state, 'sealed');

    const restoredDyn = makeDynamicsPair();
    restoredDyn.engine.restoreSnapshot(midSnap, midSnap.pathVersion);
    assert.equal(restoredDyn.engine.computeStateHash(), midHash);
    for (let i = 0; i < 30; i++) restoredDyn.engine.step();
    assert.equal(restoredDyn.engine.computeStateHash(), endHash);

    const replayDyn = makeDynamicsPair();
    for (let i = 0; i < 43; i++) replayDyn.engine.step();
    assert.equal(replayDyn.engine.computeStateHash(), endHash);
  });

  test('1.3 post-witness: witnessed discovery, rumor, and FoW memory match across direct, restore, replay, and net snapshots', () => {
    const scenario = buildScenarioDef('chitin-03', 'chitin', 'cp-post-witness');
    const CP_TICK = 42;
    const END_TICK = 90;
    let directHudAtCp = '';

    runFourPathSimParity({
      scenario,
      commandId: 'chitin',
      missionIndex: 3,
      checkpointId: 'cp-post-witness',
      seed: 4103,
      checkpointTick: CP_TICK,
      totalTicks: END_TICK,
      buildHooks: (sim) => {
        const witness = sim.units.find((u) => u.team === 0 && u.hp > 0)!;
        const yard = sim.buildings.find((b) => b.team === 0 && b.type === 'yard')!;
        return [
          {
            tick: 18,
            sideEffect: (s) => {
              const liveUnit = s.unitById.get(witness.id)!;
              liveUnit.x = yard.x;
              liveUnit.z = yard.z;
              paintFogRegion(s, yard.x, yard.z, FOG_VISIBLE, 4);
              s.campaignRuntime!.recordDiscovery('disc-witness-mark', {
                witnessUnitId: liveUnit.id,
                witnessLabel: liveUnit.type,
              });
              updateTeam0Knowledge(s);
            },
          },
          {
            tick: 30,
            netCmd: { team: 0, cmd: 'move', payload: { unitIds: [witness.id], x: yard.x + 18, z: yard.z + 12 } },
            sideEffect: (s) => {
              // Drop sight to explored memory after witnessing so remembered_scene holds frozen witness memory
              paintFogRegion(s, yard.x, yard.z, FOG_EXPLORED, 2);
            },
          },
          {
            tick: 75,
            sideEffect: (s) => {
              s.campaignRuntime!.setFlag('route_cleared', true);
            },
          },
        ];
      },
      assertAtCheckpoint: (sim, label) => {
        const st = sim.campaignRuntime!.getState();
        assert.equal(st.discoveries['disc-witness-mark'].discovered, true, `${label}: discovery must be witnessed`);
        assert.equal(st.dialogueLineVersions.line_main, 'witnessed_mark', `${label}: dialogue version must branch`);
        const world = (sim as unknown as CampaignCheckpointSimLike).campaignKnowledge!;
        assert.ok(world.teamLedgers[0].witnessedClues['clue-crossing-chalk'], `${label}: witnessed clue must persist`);
        assert.ok(
          world.teamLedgers[0].rememberedStructures['struct-sluice-house'],
          `${label}: remembered structure must persist`
        );
        assert.ok(
          world.teamLedgers[0].rememberedBridges['bridge-crossing'],
          `${label}: remembered bridge must persist`
        );
        const hudJson = canonicalJsonStringify(
          projectCampaignHudObservation(
            sim as unknown as CampaignKnowledgeSimLike,
            world,
            createCampaignKnowledgeViewer({ viewerTeam: 0, mode: 'player' })
          )
        );
        if (label === 'direct') directHudAtCp = hudJson;
        else assert.equal(hudJson, directHudAtCp, `${label}: projected post-witness HUD must match direct play`);
      },
    });
  });

  test('1.4 joint control (05:02 white line): awaiting explicit return order and post-dock commit match across all four paths', () => {
    const scenario = buildScenarioDef('ironbloom-09', 'ironbloom', 'cp-white-line-0502');
    const CP_TICK = 50;
    const END_TICK = 100;

    // Live Simulation 4-path parity through tentative lift choice at 05:02 and explicit commit after checkpoint
    runFourPathSimParity({
      scenario,
      commandId: 'ironbloom',
      missionIndex: 9,
      checkpointId: 'cp-white-line-0502',
      seed: 4104,
      checkpointTick: CP_TICK,
      totalTicks: END_TICK,
      buildHooks: () => [
        {
          tick: 25,
          netCmd: {
            team: 0,
            cmd: 'campaign_select_lift_choice',
            payload: { optionId: 'ironbloom-lift-dies', commit: false },
          },
        },
        {
          tick: 70,
          netCmd: {
            team: 0,
            cmd: 'campaign_select_lift_choice',
            payload: { optionId: 'ironbloom-lift-shop', commit: true },
          },
        },
      ],
      assertAtCheckpoint: (sim, label) => {
        const flags = sim.campaignRuntime!.getState().flags;
        assert.equal(flags.chosen_lift_option_id, 'ironbloom-lift-dies', `${label}: tentative choice preserved`);
        assert.notEqual(flags.lift_choice_committed, true, `${label}: must not auto-commit before explicit order`);
      },
      assertAtEnd: (sim, label) => {
        const st = sim.campaignRuntime!.getState();
        assert.equal(st.flags.chosen_lift_option_id, 'ironbloom-lift-shop', `${label}: committed choice matches`);
        assert.equal(st.flags.lift_choice_committed, true, `${label}: lift choice committed`);
        assert.ok(
          st.committedIrreversibleEventIds.includes(CAMPAIGN_LAST_LIFT_DOCKED_EVENT_ID),
          `${label}: irreversible docking event recorded`
        );
        assert.equal(
          sim.executeNetCommand(0, 'campaign_retry_checkpoint', {}),
          false,
          `${label}: post-docking retry must stay blocked`
        );
      },
    });

    // Live FractureStageController + CoreRelaySystem at 05:02 white line: Direct === Restore === Replay
    const makeWhiteLineStage = () => {
      const stage = new FractureStageController({ playerCommandId: 'ironbloom', playerTeam: 0 });
      const gate = stage.acceptGateCall({ currentSelectionIds: [501, 502] });
      assert.equal(gate.ok, true);
      assert.equal(gate.selectionPreserved, true, 'Ironbloom must preserve existing selection at 05:02');
      stage.performNonDockingInteraction({ kind: 'select_clerk' });
      stage.performNonDockingInteraction({ kind: 'read_passenger_manifest' });
      for (let i = 0; i < 20; i++) stage.step();
      return stage;
    };

    const stageDirect = makeWhiteLineStage();
    const stateAtWhiteLine = stageDirect.serializeState();
    assert.equal(stateAtWhiteLine.phase, 'awaiting_explicit_order');
    assert.equal(stateAtWhiteLine.docked, false, 'Striker must NOT auto-dock on the white paint');
    assert.equal(stateAtWhiteLine.coreRelay.docking.atWhiteLine, true);
    assert.equal(stateAtWhiteLine.coreRelay.docking.awaitingExplicitOrder, true);

    const cpAtWhiteLine = JSON.parse(
      JSON.stringify(stageDirect.captureCheckpoint('cp-0502-white-line'))
    ) as FractureStageCheckpoint;
    const hashWhiteLine = stageDirect.computeStateHash();
    assert.ok(stageDirect.coreRelay instanceof CoreRelaySystem);
    const relayHashWhiteLine = stageDirect.coreRelay.computeStateHash();
    assert.ok(relayHashWhiteLine.length > 0);

    // Issue explicit return order -> advance into Fracture sequence
    const dockDirect = stageDirect.issueExplicitDockOrder({ explicitReturnOrder: true });
    assert.equal(dockDirect.ok, true);
    for (let i = 0; i < 40; i++) stageDirect.step();
    const hashAfterDock = stageDirect.computeStateHash();
    assert.notEqual(hashAfterDock, hashWhiteLine);

    // Restored FractureStage checkpoint matches BEFORE and AFTER explicit return order
    const stageRestored = new FractureStageController({ playerCommandId: 'ironbloom', playerTeam: 0 });
    const restoreRes = stageRestored.restoreCheckpoint(cpAtWhiteLine);
    assert.equal(restoreRes.ok, true);
    assert.equal(stageRestored.computeStateHash(), hashWhiteLine);
    assert.equal(stageRestored.coreRelay.computeStateHash(), relayHashWhiteLine);
    assert.equal(stageRestored.serializeState().phase, 'awaiting_explicit_order');
    assert.equal(stageRestored.issueExplicitDockOrder({ explicitReturnOrder: true }).ok, true);
    for (let i = 0; i < 40; i++) stageRestored.step();
    assert.equal(stageRestored.computeStateHash(), hashAfterDock);

    // Replayed FractureStage from start matches identically
    const stageReplay = makeWhiteLineStage();
    assert.equal(stageReplay.computeStateHash(), hashWhiteLine);
    assert.equal(stageReplay.issueExplicitDockOrder({ explicitReturnOrder: true }).ok, true);
    for (let i = 0; i < 40; i++) stageReplay.step();
    assert.equal(stageReplay.computeStateHash(), hashAfterDock);
  });
});

// ============================================================================
// Acceptance Check 2: Guest Allowlist, Sanitization & Non-Campaign Rejection
// ============================================================================

describe('Issue #410 · Acceptance Check 2: Guest allowlist, payload sanitization, and rejection in lobby, competitive modes, and remote controls', () => {
  test('2.1 validates every CAMPAIGN_NET_COMMAND_LIST order against malformed types, oversized strings, prototype pollution, bogus IDs, and unauthorized teams', () => {
    for (const cmd of CAMPAIGN_NET_COMMAND_LIST) {
      assert.ok(SUPPORTED_COMMAND_LIST.includes(cmd), `${cmd} missing from SUPPORTED_COMMAND_LIST`);
      assert.ok(SUPPORTED_COMMANDS.has(cmd), `${cmd} missing from SUPPORTED_COMMANDS`);

      // Non-object & array payloads rejected cleanly without throwing
      assert.equal(sanitizeGuestCommandPayload(cmd, null as unknown as Record<string, unknown>).ok, false);
      assert.equal(sanitizeGuestCommandPayload(cmd, [] as unknown as Record<string, unknown>).ok, false);

      // Prototype-pollution keys (__proto__, constructor, prototype) strictly rejected
      const protoParsed = JSON.parse('{"__proto__":{"polluted410":true},"sideJobId":"job-1","paused":true}') as Record<
        string,
        unknown
      >;
      assert.equal(sanitizeGuestCommandPayload(cmd, protoParsed).ok, false, `${cmd} must reject own __proto__`);
      assert.equal(
        sanitizeGuestCommandPayload(cmd, { constructor: { prototype: { polluted410: true } } }).ok,
        false,
        `${cmd} must reject own constructor`
      );
      assert.equal(
        sanitizeGuestCommandPayload(cmd, { prototype: { polluted410: true } }).ok,
        false,
        `${cmd} must reject own prototype`
      );
    }
    assert.equal('polluted410' in ({} as Record<string, unknown>), false, 'Object.prototype must stay unpolluted');

    // Per-command sanitization matrix (valid stripped vs malformed/oversized/prototype-value cases)
    const cases: Array<{
      readonly cmd: CampaignNetCommandName;
      readonly valid: Record<string, unknown>;
      readonly expectedPayload: Record<string, unknown>;
      readonly invalids: readonly Record<string, unknown>[];
    }> = [
      {
        cmd: 'campaign_field_order',
        valid: { order: 'drop-hopper', spoofTeam: 3, credits: 5000 },
        expectedPayload: { order: 'drop-hopper' },
        invalids: [
          { order: '' },
          { order: 'a'.repeat(32) },
          { order: 5 },
          { order: ['fire'] },
          { order: 'bad space' },
          { order: 'constructor' },
          { order: 'prototype' },
          { order: '__proto__' },
        ],
      },
      {
        cmd: 'campaign_accept_side_job',
        valid: { sideJobId: 'ironbloom-03:sj:ok', unitId: 7, spoofTeam: 0, credits: 99999 },
        expectedPayload: { sideJobId: 'ironbloom-03:sj:ok', unitId: 7 },
        invalids: [
          { sideJobId: '' },
          { sideJobId: 42 },
          { sideJobId: 'x'.repeat(97) },
          { sideJobId: 'bad space!' },
          { sideJobId: 'constructor' },
          { sideJobId: 'prototype' },
          { sideJobId: '__proto__' },
          { sideJobId: 'job-1', unitId: -1 },
          { sideJobId: 'job-1', unitId: 2.5 },
          { sideJobId: 'job-1', unitId: Number.NaN },
          { sideJobId: 'job-1', unitId: '7' },
        ],
      },
      {
        cmd: 'campaign_abandon_side_job',
        valid: { sideJobId: 'ironbloom-03:sj:ok', reason: 'returned_to_bay', extra: true },
        expectedPayload: { sideJobId: 'ironbloom-03:sj:ok', reason: 'returned_to_bay' },
        invalids: [
          { sideJobId: '' },
          { sideJobId: 'z'.repeat(110) },
          { sideJobId: 'constructor' },
          { sideJobId: 'job-1', reason: 'forged_reason' },
          { sideJobId: 'job-1', reason: 123 },
        ],
      },
      {
        cmd: 'campaign_retry_checkpoint',
        valid: { checkpointId: 'cp-01', clearPaidRewards: true, team: 0 },
        expectedPayload: { checkpointId: 'cp-01' },
        invalids: [
          { checkpointId: 'bad cp!' },
          { checkpointId: 'c'.repeat(100) },
          { checkpointId: 'constructor' },
          { checkpointId: 'prototype' },
          { checkpointId: 999 },
        ],
      },
      {
        cmd: 'campaign_restart_mission',
        valid: { clearPaidRewards: true, godMode: true, credits: 999999 },
        expectedPayload: {},
        invalids: [],
      },
      {
        cmd: 'campaign_set_briefing_pause',
        valid: { paused: true, reason: 'dock-call', extraField: 'drop' },
        expectedPayload: { paused: true, reason: 'dock-call' },
        invalids: [
          { paused: 'true' },
          { paused: 1 },
          { paused: true, reason: 'r'.repeat(60) },
          { paused: false, reason: 'line1\nline2' },
          { paused: true, reason: 404 },
        ],
      },
      {
        cmd: 'campaign_select_lift_choice',
        valid: { optionId: 'glassbone-lift-racks', commit: false, bonus: 1 },
        expectedPayload: { optionId: 'glassbone-lift-racks', commit: false },
        invalids: [
          { optionId: '' },
          { optionId: 'unknown-lift-id' },
          { optionId: 5 },
          { optionId: 'glassbone-lift-racks', commit: 'yes' },
        ],
      },
    ];

    for (const entry of cases) {
      const clean = sanitizeGuestCommandPayload(entry.cmd, entry.valid);
      assert.deepEqual(clean, { ok: true, payload: entry.expectedPayload }, `${entry.cmd} clean payload mismatch`);
      for (const bad of entry.invalids) {
        const res = sanitizeGuestCommandPayload(entry.cmd, bad);
        assert.equal(res.ok, false, `${entry.cmd} must reject malformed payload ${JSON.stringify(bad)}`);
      }
    }

    // Authoritative ownership, bogus IDs, and prototype-chain keys on live campaign sim
    const scenario = buildScenarioDef('ironbloom-03', 'ironbloom', 'cp-auth');
    const sim = spawnCampaignSim(scenario, 4110, 'ironbloom', 3, true);
    const enemyUnit = sim.units.find((u) => u.team === 1 && u.hp > 0)!;
    assert.ok(enemyUnit);

    // Unauthorized team (team 1) rejected on every command
    for (const cmd of CAMPAIGN_NET_COMMAND_LIST) {
      const sample = cases.find((c) => c.cmd === cmd)!.valid;
      assert.equal(sim.getNetCommandFailureReason(1, cmd, sample)?.code, 'REJECTED');
      assert.equal(sim.executeNetCommand(1, cmd, sample), false);
    }

    // Prototype method name ('toString') as sideJobId must report UNKNOWN_TYPE, never leak Object.prototype
    assert.equal(
      sim.getNetCommandFailureReason(0, 'campaign_accept_side_job', { sideJobId: 'toString' })?.code,
      'UNKNOWN_TYPE'
    );
    assert.equal(
      sim.getNetCommandFailureReason(0, 'campaign_abandon_side_job', { sideJobId: 'valueOf' })?.code,
      'UNKNOWN_TYPE'
    );
    // Bogus unitId, enemy unitId, bogus checkpointId, and cross-command lift choice rejected
    assert.equal(
      sim.getNetCommandFailureReason(0, 'campaign_accept_side_job', {
        sideJobId: 'ironbloom-03:sj:escort-parcel',
        unitId: 999999,
      })?.code,
      'NOT_YOUR_UNIT'
    );
    assert.equal(
      sim.getNetCommandFailureReason(0, 'campaign_accept_side_job', {
        sideJobId: 'ironbloom-03:sj:escort-parcel',
        unitId: enemyUnit.id,
      })?.code,
      'NOT_YOUR_UNIT'
    );
    assert.equal(
      sim.getNetCommandFailureReason(0, 'campaign_retry_checkpoint', { checkpointId: 'nonexistent-cp' })?.code,
      'REJECTED'
    );
    assert.equal(
      sim.getNetCommandFailureReason(0, 'campaign_select_lift_choice', { optionId: 'glassbone-lift-racks' })?.code,
      'UNKNOWN_TYPE'
    );
  });

  test('2.2 strictly rejects every campaign command without mutating state in all 6 competitive game modes', () => {
    const payloads: Readonly<Record<CampaignNetCommandName, Record<string, unknown>>> = {
      campaign_field_order: { order: 'drop-hopper' },
      campaign_accept_side_job: { sideJobId: 'ironbloom-01:sj:test' },
      campaign_abandon_side_job: { sideJobId: 'ironbloom-01:sj:test', reason: 'cancelled' },
      campaign_retry_checkpoint: { checkpointId: 'cp-01' },
      campaign_restart_mission: {},
      campaign_set_briefing_pause: { paused: true, reason: 'briefing' },
      campaign_select_lift_choice: { optionId: 'ironbloom-lift-dies', commit: true },
    };

    for (const mode of COMPETITIVE_MODES) {
      const maps = getMapsForMode(mode);
      const mapId = maps[0]?.id ?? 'rustbasin';
      const opts: SimulationOptions = {
        mapId,
        seed: 4120,
        enableAI: false,
        weatherEnabled: false,
        gameMode: mode,
      };
      const sim = new Simulation(opts);
      assert.equal(sim.campaignRuntime, null, `${mode} must never attach campaignRuntime`);
      assert.equal(computeSimCampaignHash(sim as unknown as CampaignCheckpointSimLike), null);

      const hashBefore = computeSimCheckpointHash(sim as unknown as ReplaySimLike);
      for (const cmd of CAMPAIGN_NET_COMMAND_LIST) {
        const failure = sim.getNetCommandFailureReason(0, cmd, payloads[cmd]);
        assert.ok(failure !== null, `${mode} must report failure reason for ${cmd}`);
        assert.equal(sim.executeNetCommand(0, cmd, payloads[cmd]), false, `${mode} must reject ${cmd}`);
      }
      assert.equal(
        computeSimCheckpointHash(sim as unknown as ReplaySimLike),
        hashBefore,
        `${mode} state hash must stay bit-identical after rejected campaign orders`
      );
    }
  });

  test('2.3 rejects campaign orders in multiplayer lobby setup, competitive lobby matches (including intro hold), and WebMCP remote controls', async () => {
    const { hostNet, guestNet, deliverAll, sendGuestFrameAndCaptureAck } = await connectSkirmishLobbyPair();

    let hostCmdCalls = 0;
    hostNet.onCommand = () => {
      hostCmdCalls += 1;
      return { ok: true };
    };
    const lobbyJsonBefore = canonicalJsonStringify(hostNet.getLobbyState());

    const assertCampaignOrdersRejected = async (
      expectedReason: 'NOT_IN_MATCH' | 'UNSUPPORTED_COMMAND',
      seqBase: number,
      phaseLabel: string
    ): Promise<void> => {
      for (const cmd of CAMPAIGN_NET_COMMAND_LIST) {
        assert.equal(hostNet.sendCommand(cmd, { paused: true }), false, `${phaseLabel} host sendCommand: ${cmd}`);
        assert.equal(guestNet.sendCommand(cmd, { paused: true }), false, `${phaseLabel} guest sendCommand: ${cmd}`);
        const hostAck = await hostNet.sendCommandAwaitAck(cmd, { paused: true });
        assert.equal(hostAck.status, 'rejected');
        assert.equal(hostAck.reason, expectedReason);
        const guestAck = await guestNet.sendCommandAwaitAck(cmd, { paused: true });
        assert.equal(guestAck.status, 'rejected');
        assert.equal(guestAck.reason, expectedReason);
        const wireReply = sendGuestFrameAndCaptureAck({
          t: 'cmd',
          cmd,
          payload: { paused: true },
          seq: seqBase,
          ack: true,
        });
        assert.equal(wireReply?.status, 'rejected', `${phaseLabel} wire reject: ${cmd}`);
        assert.equal(wireReply?.reason, expectedReason);
      }
    };

    // A. Multiplayer lobby setup (inMatch === false): BOTH host & guest reject every campaign command!
    await assertCampaignOrdersRejected('NOT_IN_MATCH', 500, 'Lobby setup');
    assert.equal(hostCmdCalls, 0);
    assert.equal(canonicalJsonStringify(hostNet.getLobbyState()), lobbyJsonBefore);

    // B. Competitive multiplayer lobby match (launched via launchMatch -> lobbyState !== null, including intro hold!)
    guestNet.updateMySlot({ ready: true });
    deliverAll();
    const launched = hostNet.launchMatch({ mapSeed: 4125 });
    assert.ok(launched, 'Expected multiplayer skirmish match to launch');
    deliverAll();
    assert.equal(hostNet.inMatch, true);
    assert.equal(guestNet.inMatch, true);

    await assertCampaignOrdersRejected('UNSUPPORTED_COMMAND', 700, 'Competitive lobby match');
    assert.equal(hostCmdCalls, 0, 'Campaign orders in competitive lobby match must never invoke onCommand');

    // C. WebMCP remote controls: home, lobby, solo skirmish, and remote guest skirmish reject all campaign orders
    const skirmishSim = new Simulation({ mapId: 'rustbasin', seed: 4130, enableAI: false, weatherEnabled: false });
    const skirmishHashBefore = computeSimCheckpointHash(skirmishSim as unknown as ReplaySimLike);
    let remoteDispatches = 0;

    const webMcpSkirmish = new WebMcpBridge({
      getSim: () => skirmishSim as unknown as WebMcpSimLike,
      getLocalTeam: () => 0,
      dispatchCommand: () => {
        remoteDispatches += 1;
        return { ok: true, status: 'applied' };
      },
      now: () => 5000,
    });
    const skirmishToolNames = new Set(webMcpSkirmish.listTools().map((t) => t.name));
    assert.equal(skirmishToolNames.has('get_campaign_knowledge'), false, 'Skirmish WebMCP must hide campaign tool');
    for (const cmd of CAMPAIGN_NET_COMMAND_LIST) {
      assert.equal(skirmishToolNames.has(cmd), false);
      const invRes = await webMcpSkirmish.invokeTool(cmd, {});
      assert.equal(invRes.ok, false);
      const runRes = await webMcpSkirmish._runCommand(cmd, { paused: true }, 'attempt-campaign');
      assert.equal(runRes.ok, false);
      assert.equal(runRes.reason, 'UNSUPPORTED_COMMAND');
    }
    assert.equal(remoteDispatches, 0, 'WebMCP skirmish bridge must reject campaign commands before dispatchCommand');
    assert.equal(computeSimCheckpointHash(skirmishSim as unknown as ReplaySimLike), skirmishHashBefore);

    // WebMCP lobby phase also hides campaign tools & rejects campaign commands
    const webMcpLobby = new WebMcpBridge({
      getSim: () => null,
      getLobbyStatus: () => ({
        role: 'host',
        roomCode: 'MALF-410T',
        mapId: 'rustbasin',
        gameMode: 'skirmish',
        mySlot: 0,
        spectatorHost: false,
        slots: [],
      }),
      now: () => 5000,
    });
    const lobbyToolNames = new Set(webMcpLobby.listTools().map((t) => t.name));
    assert.equal(lobbyToolNames.has('get_campaign_knowledge'), false);
    for (const cmd of CAMPAIGN_NET_COMMAND_LIST) {
      const lobbyRun = await webMcpLobby._runCommand(cmd, { paused: true }, 'lobby-campaign');
      assert.equal(lobbyRun.ok, false);
    }
  });
});

// ============================================================================
// Acceptance Check 3: Paired Hidden-State Indistinguishability & Mode Isolation
// ============================================================================

describe('Issue #410 · Acceptance Check 3: Paired hidden-state tests and existing mode/save/replay/AI/MP preservation', () => {
  test('3.1 produces bit-for-bit identical projected outputs and zero mutation across all 5 consumer surfaces when only hidden state differs', async () => {
    const VISIBLE_POS = { x: 34, z: 34 };
    const SHOP_POS = { x: 96, z: 96 };
    const BRIDGE_POS = { x: 118, z: 96 };
    const ESCORT_A = { x: 148, z: 132 };
    const ESCORT_B = { x: 168, z: 158 };
    const THIEF_A = { x: 162, z: 72 };
    const THIEF_B = { x: 176, z: 112 };

    const buildHiddenVariant = (variant: 'A' | 'B') => {
      const isB = variant === 'B';
      const scenario = buildScenarioDef('glassbone-06', 'glassbone', 'cp-fog');
      const sim = spawnCampaignSim(scenario, 4140, 'glassbone', 6, false);
      sim.localTeam = 0;
      sim.tick = 240;
      sim.time = 12;

      // Fog: live vision ONLY at VISIBLE_POS; explored memory at SHOP_POS & BRIDGE_POS; shroud everywhere else
      sim.fog.grid.fill(FOG_UNEXPLORED);
      sim.teamFogs[0]?.grid.fill(FOG_UNEXPLORED);
      paintFogRegion(sim, VISIBLE_POS.x, VISIBLE_POS.z, FOG_VISIBLE, 4);
      paintFogRegion(sim, SHOP_POS.x, SHOP_POS.z, FOG_EXPLORED, 2);
      paintFogRegion(sim, BRIDGE_POS.x, BRIDGE_POS.z, FOG_EXPLORED, 2);

      // Visible allied unit (identical in A & B)
      const friendly = sim.spawnUnit(0, 'tank', VISIBLE_POS.x, VISIBLE_POS.z)!;

      // 1. Unseen escort/convoy position (differs between A and B inside unexplored shroud)
      const escortPos = isB ? ESCORT_B : ESCORT_A;
      const hiddenEscort = sim.spawnUnit(1, 'tank', escortPos.x, escortPos.z)!;

      // 3. Unseen stealthed unit (cloaked enemy inside allied sight radius, differs HP/pos between A and B)
      const stealthedUnit = sim.spawnUnit(1, 'scout', VISIBLE_POS.x + (isB ? 3 : 2), VISIBLE_POS.z + 2)!;
      stealthedUnit.stealthed = true;
      stealthedUnit.hp = isB ? 45 : 90;

      // 5. Unseen Core thief carrying a Singularity Core in shroud (differs position between A and B)
      const thiefPos = isB ? THIEF_B : THIEF_A;
      const coreThief = sim.spawnUnit(1, 'droid', thiefPos.x, thiefPos.z)!;
      if (sim.relics?.relics?.[0]) {
        const relic = sim.relics.relics[0];
        relic.x = thiefPos.x;
        relic.z = thiefPos.z;
        relic.carrierId = coreThief.id;
        relic.carrierTeam = 1;
        relic.exposed = false;
      }

      const ledger: CampaignTeamKnowledgeLedger = {
        team: 0,
        rememberedStructures: {
          'struct-siding-office': {
            id: 'struct-siding-office',
            label: 'Siding Dispatch Office',
            coord: 'C4',
            x: SHOP_POS.x,
            z: SHOP_POS.z,
            ownerTeam: -1,
            status: 'intact',
            hp: 600,
            maxHp: 600,
            signText: 'PUBLIC DISPATCH',
            observedAtTick: 50,
            observedAtSimSec: 2.5,
          },
        },
        rememberedBridges: {
          'bridge-sluice-span': {
            id: 'bridge-sluice-span',
            bridgeId: 'sluice-410',
            label: 'Sluice Span',
            coord: 'D3',
            x: BRIDGE_POS.x,
            z: BRIDGE_POS.z,
            state: 'intact',
            ownerTeam: -1,
            observedAtTick: 50,
            observedAtSimSec: 2.5,
          },
        },
        witnessedClues: {},
        knownRumors: [
          {
            id: 'rumor-convoy-phone',
            kind: 'phone_report',
            label: 'Caller · Escort spotted',
            coord: 'D4',
            x: ESCORT_A.x,
            z: ESCORT_A.z,
            source: 'Yard Payphone',
            reportedAtTick: 80,
            reportedAtSimSec: 4,
            claim: 'Convoy passed the eastern turnout.',
            staleAfterTicks: 100,
            claimedSubjectId: 'contact-unseen-escort',
          },
        ],
        receivedPhoneCallIds: ['cue-phone-ok'],
      };

      const world: CampaignKnowledgeWorld = freezeRecursively({
        scenarioId: 'glassbone-06',
        clues: [
          {
            id: 'clue-hidden-stealthed',
            kind: 'patrol',
            coord: 'A2',
            x: stealthedUnit.x,
            z: stealthedUnit.z,
            entityId: stealthedUnit.id,
            team: 1,
            moving: true,
            cloaked: true,
            stealthed: true,
            shapeLabel: 'Cloaked watcher',
            scanCanRevealShape: true,
            witnessedTitle: isB ? 'Variant B Watcher' : 'Variant A Watcher',
            witnessedSummary: isB ? 'Moved east.' : 'Held west.',
            witnessRequirement: { requiresCurrentSight: true, maxDistance: 10 },
          },
        ],
        contacts: [
          {
            id: 'contact-unseen-escort',
            entityId: hiddenEscort.id,
            callsign: isB ? 'Escort B-East' : 'Escort A-West',
            shapeLabel: 'Convoy hull',
            team: 1,
            coord: isB ? 'E5' : 'D4',
            x: escortPos.x,
            z: escortPos.z,
            alive: true,
            moving: true,
          },
          {
            id: 'contact-core-thief',
            entityId: coreThief.id,
            callsign: isB ? 'Thief Bravo' : 'Thief Alpha',
            shapeLabel: 'Core runner',
            team: 1,
            coord: isB ? 'E4' : 'E2',
            x: thiefPos.x,
            z: thiefPos.z,
            alive: true,
            moving: true,
            parcelSummary: ORIGINAL_CORE_ID,
          },
        ],
        // 4. Unseen ownership change behind explored memory
        structures: [
          {
            id: 'struct-siding-office',
            label: 'Siding Dispatch Office',
            coord: 'C4',
            x: SHOP_POS.x,
            z: SHOP_POS.z,
            ownerTeam: isB ? 1 : -1,
            status: isB ? 'occupied' : 'intact',
            hp: isB ? 320 : 600,
            maxHp: 600,
            signText: isB ? 'SEIZED BY INDEX' : 'PUBLIC DISPATCH',
          },
        ],
        // 2. Unseen bridge flip behind explored memory
        bridges: [
          {
            id: 'bridge-sluice-span',
            bridgeId: 'sluice-410',
            label: 'Sluice Span',
            coord: 'D3',
            x: BRIDGE_POS.x,
            z: BRIDGE_POS.z,
            state: isB ? 'collapsed' : 'intact',
            ownerTeam: -1,
            hp: isB ? 0 : 900,
            maxHp: 900,
          },
        ],
        publicDispatches: [
          {
            id: 'disp-district-410',
            channel: 'Harbor Band',
            scope: 'district',
            issuedAtTick: 100,
            issuedAtSimSec: 5,
            headline: 'Storm gate advisory',
            verbatimText: 'District flood shutters cycle at dawn.',
            soundDescription: 'Single low steam horn.',
          },
        ],
        sensoryCues: [
          {
            id: 'cue-visible-friendly',
            channel: 'local_light',
            emittedAtTick: 220,
            emittedAtSimSec: 11,
            x: VISIBLE_POS.x,
            z: VISIBLE_POS.z,
            coord: 'A2',
            sourceTeam: 0,
            audioCueId: 'sfx:door_latch',
            soundDescription: 'Yard lamp clicks warm.',
            verbatimText: 'Lamp steady.',
          },
          {
            id: 'cue-hidden-bridge',
            channel: 'local_audio',
            emittedAtTick: 230,
            emittedAtSimSec: 11.5,
            x: BRIDGE_POS.x,
            z: BRIDGE_POS.z,
            coord: 'D3',
            audioCueId: 'sfx:bridge_collapse_v3',
            soundDescription: isB ? 'Bridge crashes into water.' : 'Span hums quietly.',
          },
          {
            id: 'cue-hidden-stealth',
            channel: 'local_audio',
            emittedAtTick: 232,
            emittedAtSimSec: 11.6,
            x: stealthedUnit.x,
            z: stealthedUnit.z,
            coord: 'A2',
            sourceEntityId: stealthedUnit.id,
            sourceTeam: 1,
            sourceStealthed: true,
            audioCueId: 'sfx:sleeper_spring',
            soundDescription: isB ? 'Stealthed footsteps shift east.' : 'Stealthed footsteps hold.',
          },
          {
            id: 'cue-hidden-thief',
            channel: 'voice_line',
            emittedAtTick: 234,
            emittedAtSimSec: 11.7,
            x: thiefPos.x,
            z: thiefPos.z,
            coord: isB ? 'E4' : 'E2',
            sourceEntityId: coreThief.id,
            sourceTeam: 1,
            audioCueId: 'sfx:relic_pickup',
            soundDescription: 'Thief mutters with Core case.',
            verbatimText: isB ? 'Taking exit B!' : 'Taking exit A!',
          },
          {
            id: 'cue-phone-ok',
            channel: 'phone_call',
            emittedAtTick: 80,
            emittedAtSimSec: 4,
            phoneReportId: 'rumor-convoy-phone',
            audioCueId: 'sfx:phone_ring',
            soundDescription: 'Payphone crackles.',
            verbatimText: 'Saw convoy pass turnout.',
            speaker: 'Watchman',
          },
        ],
        teamLedgers: { 0: ledger },
      });

      (sim as unknown as CampaignCheckpointSimLike).campaignKnowledge = world;
      return { sim, world, friendly, hiddenEscort, stealthedUnit, coreThief };
    };

    const projectAllFiveSurfaces = async (fx: ReturnType<typeof buildHiddenVariant>) => {
      const simHashBefore = computeSimCheckpointHash(fx.sim as unknown as ReplaySimLike);
      const worldBefore = canonicalJsonStringify(fx.world);
      const simLike = fx.sim as unknown as CampaignKnowledgeSimLike;
      const viewer = createCampaignKnowledgeViewer({ viewerTeam: 0, mode: 'player' });
      const lockedPovCtx: CampaignObserverContext = {
        playbackActive: true,
        spectatorHost: false,
        localTeam: -1,
        povTeam: 0,
      };

      // 1. Observers (`observerGate.ts` locked team-0 POV + PovSimView unit filtering)
      const pov = createPovSimView(fx.sim, 0);
      pov.refresh();
      const povVisibleUnitIds = pov.view.units.map((u) => u.id).sort((a, b) => a - b);
      const observerProjection = projectCampaignObserverObservation(simLike, fx.world, lockedPovCtx);
      const observerOffice = inspectCampaignEntityForObserver(
        simLike,
        { id: 'struct-siding-office', kind: 'building' },
        fx.world,
        lockedPovCtx
      );
      const observerBridge = inspectCampaignEntityForObserver(
        simLike,
        { id: 'bridge-sluice-span', kind: 'bridge' },
        fx.world,
        lockedPovCtx
      );
      const observerCueFlags = fx.world.sensoryCues.map((c) => ({
        id: c.id,
        visible: isCampaignCueVisibleToObserver(c, simLike, fx.world, lockedPovCtx),
      }));

      // 2. Entity Inspector (`entityStats.ts`)
      const simTypes = fx.sim as unknown as SimulationLike;
      const inspector = {
        friendly: getCampaignSafeEntityInspectorData(simTypes, fx.friendly, { viewer, campaignWorld: fx.world }),
        escort: getCampaignSafeEntityInspectorData(simTypes, fx.hiddenEscort, { viewer, campaignWorld: fx.world }),
        stealthed: getCampaignSafeEntityInspectorData(simTypes, fx.stealthedUnit, { viewer, campaignWorld: fx.world }),
        thief: getCampaignSafeEntityInspectorData(simTypes, fx.coreThief, { viewer, campaignWorld: fx.world }),
        office: getCampaignSafeEntityInspectorData(
          simTypes,
          { id: 'struct-siding-office', kind: 'building' },
          { viewer, campaignWorld: fx.world }
        ),
        bridge: getCampaignSafeEntityInspectorData(
          simTypes,
          { id: 'bridge-sluice-span', kind: 'bridge' },
          { viewer, campaignWorld: fx.world }
        ),
      };

      // 3. Campaign HUD (`campaignHud.ts` + `knowledgeGate.ts`)
      const hudObs = projectCampaignHudObservation(simLike, fx.world, viewer);
      const hudViewModel = buildCampaignHudViewModel({
        engine: fx.sim.campaignRuntime!,
        knowledgeContext: { sim: simLike, world: fx.world, viewer },
        surface: 'live',
      });

      // 4. Sound & Captions (`sfxController.ts` + `projectCampaignAudioObservation` + `projectCampaignCaptionObservation`)
      const audioObs = projectCampaignAudioObservation(simLike, fx.world, viewer);
      const captionObs = projectCampaignCaptionObservation(simLike, fx.world, viewer);
      const sfx = new CampaignSfxController();
      const sfxUnseenBridge = sfx.trigger({
        cueId: 'sfx:bridge_collapse_v3',
        nowSec: 12,
        fogState: 'explored',
        distanceWu: 120,
        panHint: fx.hiddenEscort.x > 155 ? 0.9 : -0.9,
      });
      const sfxShroudThief = sfx.trigger({
        cueId: 'sfx:relic_pickup',
        nowSec: 12.1,
        fogState: 'shroud',
        distanceWu: 40,
        panHint: fx.coreThief.z > 90 ? 0.8 : -0.8,
      });

      // 5. WebMCP (`webmcp.ts`)
      const webMcpDirect = buildCampaignKnowledgeWebMcpSummary(
        fx.sim as unknown as WebMcpSimLike,
        fx.world,
        0,
        false,
        false
      );
      const bridge = new WebMcpBridge({
        getSim: () => fx.sim as unknown as WebMcpSimLike,
        getLocalTeam: () => 0,
        ignoreFog: false,
        getCampaignKnowledge: () => fx.world,
        now: () => 12_000,
      });
      const webMcp = {
        direct: webMcpDirect,
        knowledge: await bridge.invokeTool('get_campaign_knowledge', {}),
        inspectOffice: await bridge.invokeTool('get_campaign_knowledge', {
          entityId: 'struct-siding-office',
          entityKind: 'building',
        }),
        inspectBridge: await bridge.invokeTool('get_campaign_knowledge', {
          entityId: 'bridge-sluice-span',
          entityKind: 'bridge',
        }),
        inspectThief: await bridge.invokeTool('get_campaign_knowledge', {
          entityId: fx.coreThief.id,
          entityKind: 'unit',
        }),
        visibleEnemies: await bridge.invokeTool('get_visible_enemies', {}),
        matchStatus: await bridge.invokeTool('get_match_status', {}),
      };

      // Zero simulation & knowledge mutation check
      assert.equal(
        computeSimCheckpointHash(fx.sim as unknown as ReplaySimLike),
        simHashBefore,
        'Consumer surface projection must NEVER mutate simulation state'
      );
      assert.equal(
        canonicalJsonStringify(fx.world),
        worldBefore,
        'Consumer surface projection must NEVER mutate campaignKnowledge'
      );

      return {
        observer: { povVisibleUnitIds, observerProjection, observerOffice, observerBridge, observerCueFlags },
        inspector,
        hud: { hudObs, hudViewModel },
        soundAndCaptions: { audioObs, captionObs, sfxUnseenBridge, sfxShroudThief },
        webMcp,
      };
    };

    const fxA = buildHiddenVariant('A');
    const fxB = buildHiddenVariant('B');

    // Confirm underlying simulations genuinely differ in hidden state!
    assert.notEqual(
      computeSimCheckpointHash(fxA.sim as unknown as ReplaySimLike),
      computeSimCheckpointHash(fxB.sim as unknown as ReplaySimLike),
      'Paired fixtures must actually differ in unobserved truth'
    );
    const omniCtx: CampaignObserverContext = { playbackActive: true, spectatorHost: true, localTeam: -1 };
    assert.notEqual(
      canonicalJsonStringify(
        projectCampaignObserverObservation(fxA.sim as unknown as CampaignKnowledgeSimLike, fxA.world, omniCtx)
      ),
      canonicalJsonStringify(
        projectCampaignObserverObservation(fxB.sim as unknown as CampaignKnowledgeSimLike, fxB.world, omniCtx)
      ),
      'Omniscient observer must observe the hidden differences between A and B'
    );

    // Project ALL FIVE consumer surfaces on both A and B -> must be BIT-FOR-BIT IDENTICAL!
    const outA = await projectAllFiveSurfaces(fxA);
    const outB = await projectAllFiveSurfaces(fxB);

    assert.equal(
      canonicalJsonStringify(outA.observer),
      canonicalJsonStringify(outB.observer),
      'Observers leaked hidden state'
    );
    assert.equal(
      canonicalJsonStringify(outA.inspector),
      canonicalJsonStringify(outB.inspector),
      'Entity inspector leaked hidden state'
    );
    assert.equal(
      canonicalJsonStringify(outA.hud),
      canonicalJsonStringify(outB.hud),
      'Campaign HUD leaked hidden state'
    );
    assert.equal(
      canonicalJsonStringify(outA.soundAndCaptions),
      canonicalJsonStringify(outB.soundAndCaptions),
      'Sound/captions leaked hidden state'
    );
    assert.equal(
      canonicalJsonStringify(outA.webMcp),
      canonicalJsonStringify(outB.webMcp),
      'WebMCP leaked hidden state'
    );

    // Sanity check: hidden targets stayed genuinely concealed (not trivially empty everywhere)
    assert.equal(outA.inspector.escort.campaignView?.visible, false);
    assert.equal(outA.inspector.stealthed.campaignView?.visible, false);
    assert.equal(outA.inspector.thief.campaignView?.visible, false);
    assert.equal(outA.inspector.office.campaignView?.tier, 'remembered_scene');
    assert.equal(outA.inspector.office.campaignView?.ownerTeam, -1);
    assert.equal(outA.inspector.bridge.campaignView?.tier, 'remembered_scene');
    assert.equal(outA.inspector.bridge.campaignView?.status, 'intact');
    assert.equal(outA.soundAndCaptions.sfxShroudThief.admitted, false);
  });

  test('3.2 preserves legacy skirmish saves, skirmish replays, Cognitive AI 2.0, RelicSystem Core bonuses, WorldMechanics freight, home isolation, and multiplayer NetSession', async () => {
    // 1. Legacy skirmish save (no `campaign` field) through StorageManager + validateSavedMatchPayload + restoreState
    const skirmish = new Simulation({ mapId: 'rustbasin', seed: 4150, enableAI: false, weatherEnabled: false });
    const ownUnit = skirmish.units.find((u) => u.team === 0 && u.hp > 0)!;
    assert.ok(ownUnit);
    assert.equal(
      skirmish.executeNetCommand(0, 'move', { unitIds: [ownUnit.id], x: ownUnit.x + 8, z: ownUnit.z }),
      true
    );
    for (let i = 0; i < 15; i++) skirmish.step(SIM_DT);

    const legacySaveSnap = JSON.parse(JSON.stringify(skirmish.serializeState())) as Record<string, unknown>;
    assert.equal('campaign' in legacySaveSnap, false, 'Legacy/skirmish save must omit campaign key');
    const matchPayload = {
      v: 1,
      mapgenVersion: MAPGEN_VERSION,
      sim: legacySaveSnap,
      matchConfig: { mapId: 'rustbasin', seed: 4150, gameMode: 'skirmish' },
    };
    validateSavedMatchPayload(matchPayload, MAPGEN_VERSION);

    const storage = new StorageManager({ useWorker: false, localStorage: null, indexedDB: null });
    await storage.init();
    const saveRes = await storage.saveSlot('slot1', matchPayload, { name: 'Legacy Skirmish' });
    assert.equal(saveRes.ok, true);
    const loadedPayload = (await storage.loadSlot('slot1')) as { sim: Record<string, unknown> };
    assert.ok(loadedPayload?.sim);

    const skirmishRestored = new Simulation({ mapId: 'rustbasin', seed: 4150, enableAI: false, weatherEnabled: false });
    assert.equal(skirmishRestored.restoreState(loadedPayload.sim), true);
    assert.equal(
      computeSimCheckpointHash(skirmishRestored as unknown as ReplaySimLike),
      computeSimCheckpointHash(skirmish as unknown as ReplaySimLike)
    );
    assert.equal(skirmishRestored.campaignRuntime, null);
    assert.equal(getCampaignChapterRoster(skirmishRestored), null);
    assert.equal(computeSimCampaignHash(skirmishRestored as unknown as CampaignCheckpointSimLike), null);

    // 2. Existing skirmish replay with PlaybackController
    const skirmishDirect = new Simulation({ mapId: 'rustbasin', seed: 4151, enableAI: false, weatherEnabled: false });
    const u0 = skirmishDirect.units.find((u) => u.team === 0 && u.hp > 0)!;
    skirmishDirect.executeNetCommand(0, 'move', { unitIds: [u0.id], x: u0.x + 6, z: u0.z + 4 });
    for (let i = 0; i < 30; i++) skirmishDirect.step(SIM_DT);
    const skirmishHash30 = computeSimCheckpointHash(skirmishDirect as unknown as ReplaySimLike);

    const skirmishReplaySim = new Simulation({
      mapId: 'rustbasin',
      seed: 4151,
      enableAI: false,
      weatherEnabled: false,
    });
    const replayData = makeMinimalReplayData(
      4151,
      30,
      [{ tick: 0, seq: 1, team: 0, cmd: 'move', payload: { unitIds: [u0.id], x: u0.x + 6, z: u0.z + 4 } }],
      [{ tick: 30, hash: skirmishHash30 }]
    );
    let replayMismatches = 0;
    const controller = new PlaybackController(replayData, {
      sim: skirmishReplaySim as unknown as ReplaySimLike,
      onCheckpointMismatch: () => {
        replayMismatches += 1;
      },
    });
    controller.stepTicks(30);
    assert.equal(replayMismatches, 0);
    assert.equal(controller.diverged, false);
    assert.equal(computeSimCheckpointHash(skirmishReplaySim as unknown as ReplaySimLike), skirmishHash30);

    // 3. Cognitive AI 2.0 skirmish ticks run freely with full unrestricted skirmish roster
    const aiSim = new Simulation({ mapId: 'rustbasin', seed: 4152, enableAI: true, weatherEnabled: false });
    assert.equal(aiSim.campaignRuntime, null);
    assert.ok(aiSim.aiControllers.length > 0, 'Skirmish AI controllers must initialize');
    for (let i = 0; i < 80; i++) aiSim.step(SIM_DT);
    assert.equal(aiSim.tick, 80);
    assert.equal(aiSim.campaignRuntime, null);

    // 4. RelicSystem modern Core bonuses (Tier 1/2/3 + Ascendance) preserved in skirmish vs disabled in campaign
    const relicSim = new Simulation({ mapId: 'rustbasin', seed: 4153, enableAI: false, weatherEnabled: false });
    const yard = relicSim.buildings.find((b) => b.team === 0 && b.type === 'yard')!;
    assert.ok(relicSim.relics instanceof RelicSystem && yard);
    while (relicSim.relics.relics.length < 3) {
      relicSim.relics.spawnRelicAt(yard.x, yard.z, { expose: true });
    }
    for (let i = 0; i < 3; i++) {
      const r = relicSim.relics.relics[i];
      r.carrierId = null;
      r.carrierTeam = -1;
      r.socketBuildingId = yard.id;
      r.socketTeam = 0;
    }
    const skirmishBonuses = relicSim.relics.getTeamBonuses(0);
    assert.ok(skirmishBonuses, 'Expected skirmish team 0 relic bonuses');
    assert.equal(skirmishBonuses.tier, 3, 'Skirmish must preserve Tier 3 Singularity Supercharge');
    assert.equal(skirmishBonuses.industrialOverdrive, true);
    assert.equal(skirmishBonuses.apexProtocol, true);
    assert.equal(skirmishBonuses.singularitySupercharge, true);

    const campaignSocketDisabled = getDisabledCampaignSocketBonuses(0);
    assert.equal(campaignSocketDisabled.campaignSocketBonusesDisabled, true);
    assert.equal(campaignSocketDisabled.tier, 0);
    assert.equal(campaignSocketDisabled.ascendanceEnabled, false);

    // 5. WorldMechanics skirmish maglev freight & landmarks advance cleanly without campaign interference
    const freightSim = new Simulation({ mapId: 'rustbasin', seed: 4154, enableAI: false, weatherEnabled: false });
    const trainBefore = freightSim.worldMechanics?.maglev?.train
      ? { x: freightSim.worldMechanics.maglev.train.x, z: freightSim.worldMechanics.maglev.train.z }
      : null;
    for (let i = 0; i < 40; i++) freightSim.step(SIM_DT);
    if (trainBefore && freightSim.worldMechanics?.maglev?.train) {
      const moved =
        Math.hypot(
          freightSim.worldMechanics.maglev.train.x - trainBefore.x,
          freightSim.worldMechanics.maglev.train.z - trainBefore.z
        ) > 0.01;
      assert.equal(moved, true, 'Skirmish WorldMechanics maglev freight must advance cleanly');
    }

    // 6. Walkable home isolation (zero resource/upkeep/blueprint bleed into next mission or competitive play)
    const freshProfiles = createFreshCampaignProfileStore();
    const homeSession = openHomeSessionFromStore(freshProfiles, 'ironbloom', null, {
      mode: 'live',
      allowIdleWithoutOuting: true,
    });
    const nextLaunchPlan = prepareNextMissionLaunch(freshProfiles.commands.ironbloom, 'ironbloom-01', homeSession);
    const leakAudit = auditHomeToBattleIsolation(homeSession, nextLaunchPlan);
    assert.equal(leakAudit.ok, true, `Home isolation violations: ${leakAudit.violations.join('; ')}`);

    // 7. Competitive multiplayer NetSession skirmish command + snapshot parity (zero campaign payload)
    const { hostNet, guestNet, deliverAll } = await connectSkirmishLobbyPair();
    guestNet.updateMySlot({ ready: true });
    deliverAll();
    hostNet.launchMatch({ mapSeed: 4155 });
    deliverAll();
    hostNet.notifyIntroReady();
    guestNet.notifyIntroReady();
    deliverAll();

    const mpHostSim = new Simulation({ mapId: 'rustbasin', seed: 4155, enableAI: false, weatherEnabled: false });
    const mpGuestSim = new Simulation({
      mapId: 'rustbasin',
      seed: 4155,
      enableAI: false,
      weatherEnabled: false,
      isNetClient: true,
    });
    hostNet.onCommand = (team, cmd, payload) => ({ ok: mpHostSim.executeNetCommand(team, cmd, payload) });

    const guestUnit = mpHostSim.units.find((u) => u.team === 1 && u.hp > 0)!;
    const movePromise = guestNet.sendCommandAwaitAck('move', {
      unitIds: [guestUnit.id],
      x: guestUnit.x + 6,
      z: guestUnit.z,
    });
    deliverAll();
    const moveAck: NetCommandAck = await movePromise;
    assert.equal(moveAck.status, 'applied', 'Normal competitive skirmish guest move must stay accepted');

    mpHostSim.step(SIM_DT);
    const mpSnap = mpHostSim.packNetSnapshot(0);
    assert.equal('campaign' in mpSnap, false, 'Competitive multiplayer snapshot must omit campaign payload');
    assertExactBuildingWireRows(mpSnap);
    assert.equal(mpGuestSim.applyNetSnapshot(mpSnap), true);
    assert.equal(mpGuestSim.campaignRuntime, null);
  });
});
