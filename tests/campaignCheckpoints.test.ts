import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { SIM_DT } from '../src/game/config.js';
import { Simulation } from '../src/game/simulation.js';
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
import { MAPGEN_VERSION, type NetSnapshot } from '../src/game/types.js';
import {
  reconstructFullNetSnapshot,
  type NetCampaignSnapshotFields,
  type NetDeltaSnapshot,
} from '../src/game/sim/netCommands.js';
import {
  CAMPAIGN_NET_COMMAND_LIST,
  NetSession,
  SUPPORTED_COMMAND_LIST,
  SUPPORTED_COMMANDS,
  sanitizeGuestCommandPayload,
  type NetCommandAck,
  type NetRoomLike,
  type NetRoomPeer,
} from '../src/net/netSync.js';
import { decodeBinarySnapshot, encodeBinarySnapshot } from '../src/net/snapshotBinary.js';
import {
  CAMPAIGN_LAST_LIFT_DOCKED_EVENT_ID,
  captureCampaignCheckpointBundle,
  computeSimCampaignHash,
  createCampaignCheckpointStore,
  quarantineCorruptCheckpointSlot,
  recordCommittedIrreversibleEvent,
  resolveRestartOptions,
  restartCampaignMissionFresh,
  restoreCampaignCheckpointBundle,
  saveCampaignCheckpointToStore,
  serializeCampaignCheckpointBundle,
  verifyCampaignCheckpointBundle,
  type CampaignCheckpointBundle,
  type CampaignCheckpointBundleStore,
  type CampaignCheckpointSimLike,
} from '../src/game/campaign/checkpoints.js';
import {
  attachCampaignChapterRoster,
  getCampaignChapterRoster,
  resolveCampaignChapterRoster,
} from '../src/game/campaign/chapterRoster.js';
import {
  advanceCampaignKnowledgeLedger,
  createCampaignKnowledgeViewer,
  projectCampaignHudObservation,
  type CampaignKnowledgeSimLike,
  type CampaignKnowledgeWorld,
} from '../src/game/campaign/knowledgeGate.js';
import { canonicalJsonStringify, type CampaignScenarioRuntimeDef } from '../src/game/campaign/runtime/index.js';

function buildIronbloomCheckpointScenario(missionId = 'ironbloom-03', playerTeam = 0): CampaignScenarioRuntimeDef {
  return {
    id: missionId,
    title: 'Kiln Spur Rehearsal',
    commandId: 'ironbloom',
    playerTeam,
    endingRules: { replaceSkirmishEndings: true },
    initialState: {
      phaseId: 'opening',
      roadState: { 'B3-C3': 'blocked', 'C4-D4': 'open' },
      civilianStates: { foreman_kemp: 'sheltered', clerk_tack: 'waiting' },
      attachedParcels: {},
      publicKnowledgeIds: ['briefing:kiln-spur'],
      dialogueLineVersions: { gate_call: 'initial' },
      flags: { kiln_online: false },
      counters: { relays_checked: 0 },
    },
    objectives: [
      {
        id: 'obj-survey-spur',
        title: 'Inspect the upper spur and rail gate',
        priority: 'primary',
        kind: 'reach',
        completeWhen: {
          kind: 'all',
          conditions: [
            { kind: 'discovery', discoveryId: 'disc-upper-spur' },
            { kind: 'discovery', discoveryId: 'disc-rail-gate' },
          ],
        },
        requestCheckpointOnCompleteId: `${missionId}:cp:spur-checked`,
      },
      {
        id: 'obj-clear-crossing',
        title: 'Finish crossing before the kiln vent closes',
        priority: 'primary',
        kind: 'deliver',
        prerequisites: ['obj-survey-spur'],
        completeWhen: { kind: 'flag_equals', flag: 'crossing_cleared', value: true },
      },
    ],
    discoveries: [
      {
        id: 'disc-upper-spur',
        coord: 'B2',
        title: 'Upper spur switch',
        summary: 'Switch lever is still wired.',
        dialogueKey: 'gate_call',
        defaultLineVersion: 'spur_first',
        lineVersionWhenPresent: { 'disc-rail-gate': 'gate_then_spur' },
      },
      {
        id: 'disc-rail-gate',
        coord: 'C3',
        title: 'Rail gate counterweight',
        summary: 'Counterweight chain is jammed.',
      },
    ],
    timers: [
      {
        id: 'timer-kiln-window',
        label: 'Kiln cooling window',
        durationSec: 12,
        warningThresholdsSec: [10, 5],
        startTriggerId: 'trig-simultaneous-alpha',
        defeatOnExpire: true,
        expireDefeatReason: 'kiln_window_closed',
      },
      {
        id: 'timer-side-errand',
        label: 'Wet parcel delivery window',
        durationSec: 15,
        warningThresholdsSec: [12],
      },
    ],
    sideJobs: [
      {
        spec: {
          id: `${missionId}:sj:wet-parcel`,
          title: 'Carry the ringed parcel across the siding',
          acceptCoord: 'B4',
          returnCoord: 'D4',
          physicalRule: 'Parcel rings when wet; ordinary move order can abandon it.',
          canAbandonAnytime: true,
          waitsForDeliberateAction: true,
          rewardId: `${missionId}:reward:siding-favor`,
          rewardSummary: 'Siding wrench crew grants 250 Alloy and opens shortcut',
          rewardPolicy: 'once_per_campaign',
          optional: true,
        },
        targetProgress: 2,
        startTimerIdOnAccept: 'timer-side-errand',
        parcelId: 'parcel:brass-ring',
        reward: {
          id: `${missionId}:reward:siding-favor`,
          summary: 'Siding wrench crew favor',
          credits: 300,
          alloy: 150,
          storyFlags: { siding_crew_helped: true },
        },
        onCompleteRouteChange: {
          routeId: 'B3-C3',
          coords: ['B3', 'C3'],
          state: 'opened',
          reason: 'Siding crew cleared the rail barrier',
        },
        allowReacceptAfterAbandon: true,
      },
    ],
    rewards: [
      {
        id: `${missionId}:reward:spur-cache`,
        summary: 'Spur locker reserve',
        credits: 200,
        alloy: 75,
        storyFlags: { spur_cache_claimed: true },
      },
    ],
    checkpoints: [
      {
        id: `${missionId}:cp:spur-checked`,
        label: 'Upper spur inspected',
        beforeIrreversibleEventId: `${missionId}:evt:gate-drop`,
        triggerObjectiveId: 'obj-survey-spur',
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
      {
        id: `${missionId}:cp:pre-crossing`,
        label: 'Before kiln crossing',
        beforeIrreversibleEventId: `${missionId}:evt:kiln-sealed`,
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
        id: 'trig-simultaneous-alpha',
        priority: 1,
        when: {
          kind: 'all',
          conditions: [
            { kind: 'discovery', discoveryId: 'disc-upper-spur' },
            { kind: 'discovery', discoveryId: 'disc-rail-gate' },
          ],
        },
        actions: [
          { kind: 'set_phase', phaseId: 'crossing', reason: 'Both spur checks confirmed' },
          { kind: 'increment_counter', counter: 'relays_checked', delta: 1 },
          { kind: 'set_flag', flag: 'alpha_fired_first', value: true },
          { kind: 'grant_reward', rewardId: `${missionId}:reward:spur-cache` },
        ],
      },
      {
        id: 'trig-simultaneous-beta',
        priority: 2,
        when: {
          kind: 'all',
          conditions: [
            { kind: 'discovery', discoveryId: 'disc-upper-spur' },
            { kind: 'discovery', discoveryId: 'disc-rail-gate' },
          ],
        },
        actions: [
          { kind: 'increment_counter', counter: 'relays_checked', delta: 2 },
          { kind: 'set_civilian_state', civilianId: 'clerk_tack', state: 'at_crossing' },
          { kind: 'set_dialogue_line', key: 'crossing_brief', version: 'window_open' },
        ],
      },
    ],
    victoryRules: [
      {
        id: 'rule-victory',
        reason: 'campaign_victory:kiln_crossing_complete',
        when: { kind: 'objective_status', objectiveId: 'obj-clear-crossing', status: 'completed' },
      },
    ],
    defeatRules: [
      {
        id: 'rule-defeat',
        reason: 'campaign_defeat:convoy_lost',
        when: { kind: 'flag_equals', flag: 'convoy_destroyed', value: true },
      },
    ],
  };
}

function createSampleKnowledgeWorld(scenarioId: string, anchorX: number, anchorZ: number): CampaignKnowledgeWorld {
  return {
    scenarioId,
    clues: [
      {
        id: 'clue-ledger-sheet',
        kind: 'note',
        coord: 'B2',
        x: anchorX,
        z: anchorZ,
        shapeLabel: 'Metal clipboard',
        scanCanRevealShape: true,
        witnessedTitle: 'Shift ledger',
        witnessedSummary: 'Lists the kiln valve sequence.',
        noteText: 'Valve B closes at 05:10.',
        witnessRequirement: { requiresCurrentSight: true, maxDistance: 30 },
      },
    ],
    contacts: [],
    structures: [
      {
        id: 'struct-pump-house',
        label: 'Pump house',
        coord: 'B2',
        x: anchorX,
        z: anchorZ,
        ownerTeam: 0,
        status: 'intact',
        hp: 400,
        maxHp: 400,
        signText: 'PUMP 4',
      },
    ],
    bridges: [
      {
        id: 'bridge-siding',
        label: 'Siding span',
        coord: 'C3',
        x: anchorX,
        z: anchorZ,
        state: 'intact',
      },
    ],
    publicDispatches: [
      {
        id: 'disp-01',
        channel: 'municipal',
        scope: 'district',
        issuedAtTick: 1,
        issuedAtSimSec: 0.05,
        headline: 'Kiln venting scheduled',
        verbatimText: 'All rail traffic clear the kiln siding before the second bell.',
        soundDescription: 'distant steam whistle',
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
            id: 'rumor-siding',
            kind: 'phone_report',
            label: 'Siding crane operator',
            coord: 'C3',
            source: 'Yard desk',
            reportedAtTick: 0,
            reportedAtSimSec: 0,
            claim: 'Counterweight chain was seen hanging loose.',
            stale: false,
            verificationStatus: 'unverified',
          },
        ],
        receivedDispatchIds: ['disp-01'],
      },
    },
  };
}

function createCampaignSim(scenario: CampaignScenarioRuntimeDef, seed = 4242, attachExtras = true): Simulation {
  const sim = new Simulation({
    mapId: 'rustbasin',
    seed,
    enableAI: false,
    campaignScenario: {
      definition: scenario,
      options: { seed, difficulty: 'standard', playerTeam: scenario.playerTeam ?? 0 },
    },
  });
  if (attachExtras) {
    const yard = sim.buildings.find((b) => b.team === (scenario.playerTeam ?? 0) && b.type === 'yard');
    const world = createSampleKnowledgeWorld(scenario.id, yard?.x ?? 40, yard?.z ?? 40);
    (sim as unknown as CampaignCheckpointSimLike).campaignKnowledge = world;
    attachCampaignChapterRoster(sim, resolveCampaignChapterRoster('ironbloom', 3, { team: scenario.playerTeam ?? 0 }));
  }
  return sim;
}

function advanceSimKnowledge(sim: Simulation): void {
  const host = sim as unknown as CampaignCheckpointSimLike;
  const world = host.campaignKnowledge;
  if (!world) return;
  const team = sim.campaignRuntime?.playerTeam ?? 0;
  const prev = world.teamLedgers[team];
  if (!prev) return;
  const viewer = createCampaignKnowledgeViewer({ viewerTeam: team, mode: 'player' });
  const nextLedger = advanceCampaignKnowledgeLedger(prev, sim as unknown as CampaignKnowledgeSimLike, world, viewer);
  host.campaignKnowledge = {
    ...world,
    teamLedgers: {
      ...world.teamLedgers,
      [team]: nextLedger,
    },
  };
}

function createMockNetworkPair(): {
  hostNet: NetSession;
  guestNet: NetSession;
  deliverAll: () => void;
} {
  const queue: Array<{ to: 'host' | 'guest'; from: string; msg: Record<string, unknown> }> = [];
  const hostPeers = new Map<string, NetRoomPeer>();
  const guestPeers = new Map<string, NetRoomPeer>();

  const hostRoom: NetRoomLike = {
    localPeerId: 'host-0',
    roomCode: 'MALF-334C',
    peers: hostPeers,
    hostRoom: async () => ({ roomCode: 'MALF-334C', peerId: 'host-0' }),
    send: (peerId, msg) => {
      if (peerId === 'guest-1') queue.push({ to: 'guest', from: 'host-0', msg: JSON.parse(JSON.stringify(msg)) });
      return true;
    },
    broadcast: (msg) => {
      for (const pid of hostPeers.keys()) {
        if (pid === 'guest-1') queue.push({ to: 'guest', from: 'host-0', msg: JSON.parse(JSON.stringify(msg)) });
      }
      return hostPeers.size;
    },
    sendToHost: () => false,
    getPeers: () => [...hostPeers.values()],
    getRttMs: () => 12,
  };

  const guestRoom: NetRoomLike = {
    localPeerId: 'guest-1',
    roomCode: 'MALF-334C',
    peers: guestPeers,
    joinRoom: async () => ({ roomCode: 'MALF-334C', peerId: 'guest-1' }),
    send: (_pid, msg) => {
      queue.push({ to: 'host', from: 'guest-1', msg: JSON.parse(JSON.stringify(msg)) });
      return true;
    },
    broadcast: () => 0,
    sendToHost: (msg) => {
      queue.push({ to: 'host', from: 'guest-1', msg: JSON.parse(JSON.stringify(msg)) });
      return true;
    },
    getPeers: () => [...guestPeers.values()],
    getRttMs: () => 12,
  };

  const hostNet = new NetSession({ room: hostRoom, callsign: 'HostCmd', mapgenVersion: MAPGEN_VERSION });
  const guestNet = new NetSession({ room: guestRoom, callsign: 'GuestCmd', mapgenVersion: MAPGEN_VERSION });

  const deliverAll = (): void => {
    let guard = 0;
    while (queue.length > 0 && guard++ < 500) {
      const next = queue.shift()!;
      if (next.to === 'host') hostRoom.onMessage?.(next.from, next.msg);
      else guestRoom.onMessage?.(next.from, next.msg);
    }
  };

  // Bootstrap host + guest connected in an active match (team 0 = host, team 1 = guest)
  hostNet.role = 'host';
  hostNet.localPeerId = 'host-0';
  hostNet.localTeam = 0;
  hostNet.inMatch = true;
  hostNet._introStartAnnounced = true;
  hostNet._peerToSlot.set('host-0', 0);
  hostNet._peerToSlot.set('guest-1', 1);
  hostPeers.set('guest-1', { peerId: 'guest-1', callsign: 'GuestCmd' });

  guestNet.role = 'guest';
  guestNet.localPeerId = 'guest-1';
  guestNet.localTeam = 1;
  guestNet.inMatch = true;
  guestNet._introStartAnnounced = true;
  guestPeers.set('host-0', { peerId: 'host-0', callsign: 'HostCmd' });

  return { hostNet, guestNet, deliverAll };
}

test('round-trips campaignRuntime, campaignKnowledge, and chapterRoster through serializeState/restoreState, keyframes, packNetSnapshot/applyNetSnapshot (full, delta, binary) while keeping building rows (28/32) and skirmish hashes untouched', () => {
  const scenario = buildIronbloomCheckpointScenario('ironbloom-03');
  const hostSim = createCampaignSim(scenario, 7701, true);
  const rt = hostSim.campaignRuntime!;
  const ownUnit = hostSim.units.find((u) => u.team === 0 && u.hp > 0)!;
  assert.ok(ownUnit, 'Expected starting friendly unit');

  // Record discoveries, trigger simultaneous rules + staged timer + side job + knowledge ledger update
  rt.recordDiscovery('disc-upper-spur', { witnessUnitId: ownUnit.id, witnessLabel: ownUnit.type });
  rt.recordDiscovery('disc-rail-gate', { witnessUnitId: ownUnit.id, witnessLabel: ownUnit.type });
  assert.equal(
    hostSim.executeNetCommand(0, 'campaign_accept_side_job', {
      sideJobId: 'ironbloom-03:sj:wet-parcel',
      unitId: ownUnit.id,
    }),
    true
  );
  assert.equal(
    hostSim.executeNetCommand(0, 'campaign_set_briefing_pause', { paused: true, reason: 'kiln-call' }),
    true
  );
  for (let i = 0; i < 6; i++) hostSim.step(SIM_DT);
  assert.equal(
    hostSim.executeNetCommand(0, 'campaign_set_briefing_pause', { paused: false, reason: 'kiln-call' }),
    true
  );
  for (let i = 0; i < 10; i++) hostSim.step(SIM_DT);
  advanceSimKnowledge(hostSim);

  const hashBefore = computeSimCheckpointHash(hostSim as unknown as ReplaySimLike);
  const runtimeHashBefore = rt.computeStateHash();

  // Verify building row-length contract (28 standard / 32 launchpad) stays 100% intact
  const fullSnap = hostSim.packNetSnapshot(0) as NetSnapshot & NetCampaignSnapshotFields;
  assert.ok(fullSnap.campaign, 'Campaign snapshot must include campaign payload');
  for (const row of fullSnap.buildings) {
    const bType = row[1];
    const expectedLen = bType === 'launchpad' ? 32 : 28;
    assert.ok(
      row.length === expectedLen || (row.length === expectedLen + 1 && typeof row[expectedLen] === 'object'),
      `Building snapshot row for ${String(bType)} violated 28/32 contract (len=${row.length})`
    );
  }

  // 1. serializeState -> restoreState round-trip (JSON boundary)
  const rawSaved = JSON.parse(JSON.stringify(hostSim.serializeState())) as Record<string, unknown>;
  const restoredSim = createCampaignSim(scenario, 7701, false);
  assert.equal(restoredSim.restoreState(rawSaved), true);
  assert.equal(restoredSim.campaignRuntime!.computeStateHash(), runtimeHashBefore);
  assert.equal(computeSimCheckpointHash(restoredSim as unknown as ReplaySimLike), hashBefore);
  assert.equal(getCampaignChapterRoster(restoredSim)?.key, getCampaignChapterRoster(hostSim)?.key);
  assert.equal(
    restoredSim.getNetCommandFailureReason(0, 'placeBuilding', { type: 'superweapon', tx: 20, tz: 20 })?.code,
    'UNKNOWN_TYPE',
    'Restored chapter roster must continue rejecting unearned structures'
  );
  const hostHud = projectCampaignHudObservation(
    hostSim as unknown as CampaignKnowledgeSimLike,
    (hostSim as unknown as CampaignCheckpointSimLike).campaignKnowledge!,
    createCampaignKnowledgeViewer({ viewerTeam: 0 })
  );
  const restoredHud = projectCampaignHudObservation(
    restoredSim as unknown as CampaignKnowledgeSimLike,
    (restoredSim as unknown as CampaignCheckpointSimLike).campaignKnowledge!,
    createCampaignKnowledgeViewer({ viewerTeam: 0 })
  );
  assert.equal(canonicalJsonStringify(restoredHud), canonicalJsonStringify(hostHud));

  // 2. captureKeyframe -> restoreKeyframe round-trip
  const kf = hostSim.captureKeyframe();
  const kfTick = hostSim.tick;
  for (let i = 0; i < 8; i++) hostSim.step(SIM_DT);
  assert.notEqual(computeSimCheckpointHash(hostSim as unknown as ReplaySimLike), hashBefore);
  assert.equal(hostSim.restoreKeyframe(kf), true);
  assert.equal(hostSim.tick, kfTick);
  assert.equal(hostSim.campaignRuntime!.computeStateHash(), runtimeHashBefore);
  assert.equal(computeSimCheckpointHash(hostSim as unknown as ReplaySimLike), hashBefore);

  // 3. packNetSnapshot (full + delta + binary) -> applyNetSnapshot on both campaign-aware and bare guest sims
  const guestWithScenario = new Simulation({
    mapId: 'rustbasin',
    seed: 7701,
    enableAI: false,
    isNetClient: true,
    campaignScenario: { definition: scenario, options: { seed: 7701, difficulty: 'standard' } },
  });
  const binaryBytes = encodeBinarySnapshot(fullSnap);
  assert.ok(binaryBytes, 'Campaign net snapshot must encode cleanly through binary snapshot codec');
  const wireFull = decodeBinarySnapshot(binaryBytes)!;
  assert.equal(guestWithScenario.applyNetSnapshot(wireFull), true);
  assert.equal(guestWithScenario.campaignRuntime!.computeStateHash(), runtimeHashBefore);
  assert.equal(getCampaignChapterRoster(guestWithScenario)?.key, getCampaignChapterRoster(hostSim)?.key);
  assert.equal(
    canonicalJsonStringify((guestWithScenario as unknown as CampaignCheckpointSimLike).campaignKnowledge),
    canonicalJsonStringify((hostSim as unknown as CampaignCheckpointSimLike).campaignKnowledge)
  );

  // Bare guest (constructed without campaignScenario) synthesizes mirror CampaignScenarioEngine cleanly
  const bareGuest = new Simulation({ mapId: 'rustbasin', seed: 7701, enableAI: false, isNetClient: true });
  const readBareRuntime = () => bareGuest.campaignRuntime;
  assert.equal(readBareRuntime(), null);
  assert.equal(bareGuest.applyNetSnapshot(wireFull), true);
  const mirroredRuntime = readBareRuntime();
  assert.ok(mirroredRuntime, 'Bare guest must mirror campaignRuntime from snapshot');
  assert.equal(mirroredRuntime.computeStateHash(), runtimeHashBefore);
  assert.equal(getCampaignChapterRoster(bareGuest)?.key, getCampaignChapterRoster(hostSim)?.key);

  // Delta snapshot round-trip: advance host -> pack delta -> reconstruct -> apply -> exact parity
  const baseWithSeq: NetSnapshot = { ...fullSnap, netSeq: 1 };
  assert.equal(
    hostSim.executeNetCommand(0, 'campaign_abandon_side_job', {
      sideJobId: 'ironbloom-03:sj:wet-parcel',
      reason: 'move_order',
    }),
    true
  );
  for (let i = 0; i < 5; i++) hostSim.step(SIM_DT);
  const deltaSnap = hostSim.packNetSnapshot(baseWithSeq.eventSeq ?? 0, baseWithSeq) as NetDeltaSnapshot;
  assert.equal(deltaSnap.delta, true);
  assert.ok(deltaSnap.campaign, 'Delta snapshot must include campaign when campaign state changed');
  const rebuiltFull = reconstructFullNetSnapshot(baseWithSeq, deltaSnap) as NetSnapshot & NetCampaignSnapshotFields;
  const freshFull = hostSim.packNetSnapshot(baseWithSeq.eventSeq ?? 0) as NetSnapshot & NetCampaignSnapshotFields;
  assert.deepEqual(rebuiltFull.campaign, freshFull.campaign, 'Reconstructed delta campaign state must equal full pack');
  assert.equal(guestWithScenario.applyNetSnapshot(rebuiltFull), true);
  assert.equal(guestWithScenario.campaignRuntime!.computeStateHash(), hostSim.campaignRuntime!.computeStateHash());
  assert.equal(guestWithScenario.campaignRuntime!.getState().sideJobs['ironbloom-03:sj:wet-parcel'].abandonCount, 1);

  // 4. Checkpoint hash sensitivity to campaign-only mutations
  const hBase = computeSimCheckpointHash(hostSim as unknown as ReplaySimLike);
  hostSim.campaignRuntime!.setBriefingPaused(true, 'hash-check');
  const hPaused = computeSimCheckpointHash(hostSim as unknown as ReplaySimLike);
  assert.notEqual(hPaused, hBase, 'computeSimCheckpointHash must detect briefing pause changes');
  hostSim.campaignRuntime!.setBriefingPaused(false, 'hash-check');
  hostSim.campaignRuntime!.setFlag('custom_drift_probe', true);
  const hFlag = computeSimCheckpointHash(hostSim as unknown as ReplaySimLike);
  assert.notEqual(hFlag, hBase, 'computeSimCheckpointHash must detect campaign runtime flag/timer/state drift');

  const kHost = hostSim as unknown as CampaignCheckpointSimLike;
  const kBefore = computeSimCheckpointHash(hostSim as unknown as ReplaySimLike);
  kHost.campaignKnowledge = {
    ...kHost.campaignKnowledge!,
    publicDispatches: [
      ...kHost.campaignKnowledge!.publicDispatches,
      {
        id: 'disp-02',
        channel: 'municipal',
        scope: 'district',
        issuedAtTick: hostSim.tick,
        issuedAtSimSec: hostSim.time,
        headline: 'Second bell',
        verbatimText: 'Vent cycle active.',
      },
    ],
  };
  assert.notEqual(
    computeSimCheckpointHash(hostSim as unknown as ReplaySimLike),
    kBefore,
    'computeSimCheckpointHash must detect campaign knowledge changes'
  );

  // 5. Skirmish stays 100% untouched (no campaign key in save or net snapshot; campaign hash is null)
  const skirmish = new Simulation({ mapId: 'rustbasin', seed: 7701, enableAI: false });
  assert.equal(computeSimCampaignHash(skirmish as unknown as CampaignCheckpointSimLike), null);
  assert.equal('campaign' in skirmish.serializeState(), false, 'Skirmish serializeState must omit campaign field');
  assert.equal('campaign' in skirmish.packNetSnapshot(0), false, 'Skirmish packNetSnapshot must omit campaign field');
});

test('wires all campaign commands through SUPPORTED_COMMAND_LIST, guest sanitization, NetSession acks, and netCommands ownership checks', async () => {
  for (const cmd of CAMPAIGN_NET_COMMAND_LIST) {
    assert.ok(SUPPORTED_COMMAND_LIST.includes(cmd), `Missing ${cmd} from SUPPORTED_COMMAND_LIST`);
    assert.ok(SUPPORTED_COMMANDS.has(cmd), `Missing ${cmd} from SUPPORTED_COMMANDS`);
  }

  // Strict guest payload sanitization & field stripping
  assert.equal(sanitizeGuestCommandPayload('campaign_accept_side_job', { sideJobId: '' }).ok, false);
  assert.equal(sanitizeGuestCommandPayload('campaign_accept_side_job', { sideJobId: 'bad id with spaces!' }).ok, false);
  assert.equal(sanitizeGuestCommandPayload('campaign_accept_side_job', { sideJobId: 'a'.repeat(120) }).ok, false);
  assert.equal(sanitizeGuestCommandPayload('campaign_accept_side_job', { sideJobId: 'job-1', unitId: -3 }).ok, false);
  assert.equal(sanitizeGuestCommandPayload('campaign_accept_side_job', { sideJobId: 'job-1', unitId: 1.5 }).ok, false);
  const cleanAccept = sanitizeGuestCommandPayload('campaign_accept_side_job', {
    sideJobId: 'job-1',
    unitId: 4,
    spoofTeam: 0,
    grantCredits: 999999,
  });
  assert.deepEqual(cleanAccept, { ok: true, payload: { sideJobId: 'job-1', unitId: 4 } });

  assert.equal(
    sanitizeGuestCommandPayload('campaign_abandon_side_job', { sideJobId: 'job-1', reason: 'hacked' }).ok,
    false
  );
  assert.deepEqual(sanitizeGuestCommandPayload('campaign_abandon_side_job', { sideJobId: 'job-1', extra: 1 }), {
    ok: true,
    payload: { sideJobId: 'job-1', reason: 'cancelled' },
  });

  // campaign_restart_mission ALWAYS strips clearPaidRewards and all other fields
  assert.deepEqual(sanitizeGuestCommandPayload('campaign_restart_mission', { clearPaidRewards: true, seed: 1 }), {
    ok: true,
    payload: {},
  });

  assert.equal(sanitizeGuestCommandPayload('campaign_set_briefing_pause', { paused: 'yes' }).ok, false);
  assert.equal(
    sanitizeGuestCommandPayload('campaign_set_briefing_pause', { paused: true, reason: 'bad\nline' }).ok,
    false
  );
  assert.deepEqual(
    sanitizeGuestCommandPayload('campaign_set_briefing_pause', { paused: true, reason: 'radio-brief', extra: 9 }),
    { ok: true, payload: { paused: true, reason: 'radio-brief' } }
  );

  assert.equal(sanitizeGuestCommandPayload('campaign_select_lift_choice', { optionId: 'not-a-real-lift' }).ok, false);
  assert.equal(
    sanitizeGuestCommandPayload('campaign_select_lift_choice', { optionId: 'ironbloom-lift-dies', commit: 'yes' }).ok,
    false
  );
  assert.deepEqual(
    sanitizeGuestCommandPayload('campaign_select_lift_choice', {
      optionId: 'ironbloom-lift-dies',
      commit: true,
      extra: 'drop',
    }),
    { ok: true, payload: { optionId: 'ironbloom-lift-dies', commit: true } }
  );

  // Authoritative host execution & ownership checks
  const scenario = buildIronbloomCheckpointScenario('ironbloom-03', 0);
  const sim = createCampaignSim(scenario, 8801, true);
  const ownUnit = sim.units.find((u) => u.team === 0 && u.hp > 0)!;
  const enemyUnit = sim.units.find((u) => u.team === 1 && u.hp > 0)!;
  assert.ok(ownUnit && enemyUnit);

  // Non-owner team (team 1) is rejected on EVERY campaign command
  assert.equal(
    sim.getNetCommandFailureReason(1, 'campaign_accept_side_job', { sideJobId: 'ironbloom-03:sj:wet-parcel' })?.code,
    'REJECTED'
  );
  assert.equal(
    sim.executeNetCommand(1, 'campaign_accept_side_job', { sideJobId: 'ironbloom-03:sj:wet-parcel' }),
    false
  );
  assert.equal(sim.executeNetCommand(1, 'campaign_set_briefing_pause', { paused: true }), false);
  assert.equal(sim.executeNetCommand(1, 'campaign_restart_mission', {}), false);
  assert.equal(sim.executeNetCommand(1, 'campaign_select_lift_choice', { optionId: 'ironbloom-lift-dies' }), false);

  // Owner cannot bind an enemy unit to a side job
  assert.equal(
    sim.getNetCommandFailureReason(0, 'campaign_accept_side_job', {
      sideJobId: 'ironbloom-03:sj:wet-parcel',
      unitId: enemyUnit.id,
    })?.code,
    'NOT_YOUR_UNIT'
  );
  assert.equal(
    sim.executeNetCommand(0, 'campaign_accept_side_job', {
      sideJobId: 'ironbloom-03:sj:wet-parcel',
      unitId: enemyUnit.id,
    }),
    false
  );

  // Owner accepts, pauses, abandons, checkpoints, fails, retries, restarts, and locks lift choice
  assert.equal(
    sim.executeNetCommand(0, 'campaign_accept_side_job', {
      sideJobId: 'ironbloom-03:sj:wet-parcel',
      unitId: ownUnit.id,
    }),
    true
  );
  assert.equal(sim.campaignRuntime!.getState().attachedParcels[`unit_${ownUnit.id}`], 'parcel:brass-ring');
  assert.equal(
    sim.executeNetCommand(0, 'campaign_abandon_side_job', {
      sideJobId: 'ironbloom-03:sj:wet-parcel',
      reason: 'move_order',
    }),
    true
  );
  assert.equal(sim.campaignRuntime!.getState().attachedParcels[`unit_${ownUnit.id}`], null);

  // Save checkpoint, earn one-time reward, suffer defeat -> retry via campaign_retry_checkpoint keeps reward guarded!
  sim.campaignRuntime!.requestCheckpoint('ironbloom-03:cp:spur-checked');
  assert.equal(sim.campaignRuntime!.grantOneTimeReward('ironbloom-03:reward:siding-favor').granted, true);
  sim.campaignRuntime!.setFlag('convoy_destroyed', true);
  sim.step(SIM_DT);
  assert.equal(sim.gameOver, true);
  assert.equal(sim.campaignRuntime!.outcome, 'defeat');
  assert.equal(
    sim.executeNetCommand(0, 'campaign_retry_checkpoint', { checkpointId: 'ironbloom-03:cp:spur-checked' }),
    true
  );
  assert.equal(sim.gameOver, false);
  assert.equal(sim.campaignRuntime!.outcome, 'running');
  assert.deepEqual(sim.campaignRuntime!.getState().paidRewardIds, ['ironbloom-03:reward:siding-favor']);

  // campaign_restart_mission resets mission cleanly while preserving paid rewards
  assert.equal(sim.executeNetCommand(0, 'campaign_restart_mission', { clearPaidRewards: true }), true);
  assert.equal(sim.campaignRuntime!.getState().latestCheckpointId, null);
  assert.deepEqual(sim.campaignRuntime!.getState().paidRewardIds, ['ironbloom-03:reward:siding-favor']);

  // campaign_select_lift_choice rejects other commands' lift options, allows tentative swap, locks on commit, blocks retry after docking
  assert.equal(
    sim.executeNetCommand(0, 'campaign_select_lift_choice', { optionId: 'glassbone-lift-racks' }),
    false,
    'Cross-command lift choice must be rejected'
  );
  assert.equal(sim.executeNetCommand(0, 'campaign_select_lift_choice', { optionId: 'ironbloom-lift-dies' }), true);
  assert.equal(sim.campaignRuntime!.getState().flags.chosen_lift_option_id, 'ironbloom-lift-dies');
  assert.equal(
    sim.executeNetCommand(0, 'campaign_select_lift_choice', { optionId: 'ironbloom-lift-shop', commit: true }),
    true
  );
  assert.equal(sim.campaignRuntime!.getState().flags.chosen_lift_option_id, 'ironbloom-lift-shop');
  assert.equal(sim.campaignRuntime!.getState().flags.lift_choice_committed, true);
  assert.equal(
    sim.executeNetCommand(0, 'campaign_select_lift_choice', { optionId: 'ironbloom-lift-dies' }),
    false,
    'Committed lift choice cannot be overwritten'
  );
  sim.campaignRuntime!.requestCheckpoint('ironbloom-03:cp:pre-crossing');
  assert.equal(
    sim.executeNetCommand(0, 'campaign_retry_checkpoint', {}),
    false,
    'Retry must be blocked after Fracture docking is committed'
  );

  // End-to-end NetSession wire check: guest (team 1) cannot fire team-0 campaign commands,
  // and receives clean rejected cmd_ack for invalid payloads or unauthorized ownership
  const { hostNet, guestNet, deliverAll } = createMockNetworkPair();
  const team1Scenario = buildIronbloomCheckpointScenario('ironbloom-03', 1);
  const hostCoopSim = createCampaignSim(team1Scenario, 8802, true);
  hostNet.onCommand = (team, cmd, payload) => {
    const reason = hostCoopSim.getNetCommandFailureReason(team, cmd, payload);
    const ok = hostCoopSim.executeNetCommand(team, cmd, payload);
    return ok ? { ok: true } : { ok: false, reason };
  };

  const badPromise = guestNet.sendCommandAwaitAck('campaign_set_briefing_pause', { paused: 'not-bool' });
  const goodPromise = guestNet.sendCommandAwaitAck('campaign_set_briefing_pause', {
    paused: true,
    reason: 'guest-brief',
  });
  const badLiftPromise = guestNet.sendCommandAwaitAck('campaign_select_lift_choice', {
    optionId: 'glassbone-lift-charts',
  });
  deliverAll();
  const [badAck, goodAck, badLiftAck] = (await Promise.all([
    badPromise,
    goodPromise,
    badLiftPromise,
  ])) as NetCommandAck[];
  assert.equal(badAck.status, 'rejected');
  assert.equal(goodAck.status, 'applied');
  assert.equal(hostCoopSim.campaignRuntime!.briefingPaused, true);
  assert.equal(badLiftAck.status, 'rejected');
  assert.equal(badLiftAck.reason, 'UNKNOWN_TYPE');
});

test('direct play, intermediate checkpoint restore, and full replay from tick 0 produce identical sim hashes, runtime hashes, and event/reward state through simultaneous triggers, active timers, and an abandoned side trip', () => {
  const scenario = buildIronbloomCheckpointScenario('ironbloom-03', 0);
  const SEED = 9191;
  const CHECKPOINT_TICK = 50;
  const TOTAL_TICKS = 120;

  interface ScheduledSimStep {
    readonly tick: number;
    readonly run: (sim: Simulation) => void;
    readonly netCmd?: { readonly team: number; readonly cmd: string; readonly payload: Record<string, unknown> };
  }

  const buildSchedule = (unitId: number, targetX: number, targetZ: number): ScheduledSimStep[] => [
    // Tick 10: Move unit + accept side job (starts side-job timer & attaches parcel) + set tentative outstanding lift choice
    {
      tick: 10,
      netCmd: { team: 0, cmd: 'move', payload: { unitIds: [unitId], x: targetX, z: targetZ } },
      run: (s) => {
        assert.equal(s.executeNetCommand(0, 'move', { unitIds: [unitId], x: targetX, z: targetZ }), true);
      },
    },
    {
      tick: 10,
      netCmd: {
        team: 0,
        cmd: 'campaign_accept_side_job',
        payload: { sideJobId: 'ironbloom-03:sj:wet-parcel', unitId },
      },
      run: (s) => {
        assert.equal(
          s.executeNetCommand(0, 'campaign_accept_side_job', {
            sideJobId: 'ironbloom-03:sj:wet-parcel',
            unitId,
          }),
          true
        );
      },
    },
    {
      tick: 15,
      netCmd: {
        team: 0,
        cmd: 'campaign_select_lift_choice',
        payload: { optionId: 'ironbloom-lift-dies' },
      },
      run: (s) => {
        assert.equal(s.executeNetCommand(0, 'campaign_select_lift_choice', { optionId: 'ironbloom-lift-dies' }), true);
      },
    },
    // Tick 20: Simultaneous discoveries triggering BOTH trig-simultaneous-alpha (prio 1) and trig-simultaneous-beta (prio 2),
    // starting timer-kiln-window, paying spur-cache reward once, completing obj-survey-spur, and saving cp:spur-checked!
    {
      tick: 20,
      run: (s) => {
        s.campaignRuntime!.recordDiscovery('disc-upper-spur', { witnessUnitId: unitId, witnessLabel: 'droid' });
        s.campaignRuntime!.recordDiscovery('disc-rail-gate', { witnessUnitId: unitId, witnessLabel: 'droid' });
        advanceSimKnowledge(s);
      },
    },
    // Tick 30..40: Briefing pause freezes BOTH active timers (timer-kiln-window & timer-side-errand)
    {
      tick: 30,
      netCmd: { team: 0, cmd: 'campaign_set_briefing_pause', payload: { paused: true, reason: 'spur-briefing' } },
      run: (s) => {
        assert.equal(
          s.executeNetCommand(0, 'campaign_set_briefing_pause', { paused: true, reason: 'spur-briefing' }),
          true
        );
      },
    },
    {
      tick: 40,
      netCmd: { team: 0, cmd: 'campaign_set_briefing_pause', payload: { paused: false, reason: 'spur-briefing' } },
      run: (s) => {
        assert.equal(
          s.executeNetCommand(0, 'campaign_set_briefing_pause', { paused: false, reason: 'spur-briefing' }),
          true
        );
      },
    },
    // --- CHECKPOINT CAPTURE & RESTORE HAPPENS AT TICK 50 (while BOTH timers are actively running & parcel is attached!) ---
    // Tick 65: Abandon the side trip via ordinary move order + campaign_abandon_side_job (releases parcel cleanly)
    {
      tick: 65,
      netCmd: {
        team: 0,
        cmd: 'campaign_abandon_side_job',
        payload: { sideJobId: 'ironbloom-03:sj:wet-parcel', reason: 'move_order' },
      },
      run: (s) => {
        assert.equal(
          s.executeNetCommand(0, 'campaign_abandon_side_job', {
            sideJobId: 'ironbloom-03:sj:wet-parcel',
            reason: 'move_order',
          }),
          true
        );
        // Attempt duplicate grant of already-paid reward -> MUST block with zero double payout
        const dup = s.campaignRuntime!.grantOneTimeReward('ironbloom-03:reward:spur-cache', 'post-checkpoint-probe');
        assert.equal(dup.granted, false);
        assert.equal(dup.alreadyPaid, true);
      },
    },
    // Tick 95: Complete second objective cleanly while timer-kiln-window is still live
    {
      tick: 95,
      run: (s) => {
        s.campaignRuntime!.setFlag('crossing_cleared', true);
      },
    },
  ];

  const runTicks = (sim: Simulation, fromTick: number, toTick: number, schedule: ScheduledSimStep[]): void => {
    for (let t = fromTick; t <= toTick; t++) {
      for (const item of schedule) {
        if (item.tick === t) item.run(sim);
      }
      sim.step(SIM_DT);
    }
  };

  // Path A: Direct play from tick 0 to TOTAL_TICKS (capturing serialized checkpoint bundle at tick 50)
  const simDirect = createCampaignSim(scenario, SEED, true);
  const leadUnit = simDirect.units.find((u) => u.team === 0 && u.hp > 0)!;
  assert.ok(leadUnit);
  const schedule = buildSchedule(leadUnit.id, leadUnit.x + 8, leadUnit.z + 4);

  runTicks(simDirect, 1, CHECKPOINT_TICK, schedule);
  const directHashAt50 = computeSimCheckpointHash(simDirect as unknown as ReplaySimLike);
  const directRuntimeHashAt50 = simDirect.campaignRuntime!.computeStateHash();
  const stateAt50 = simDirect.campaignRuntime!.getState();
  assert.equal(stateAt50.objectives['obj-survey-spur'].status, 'completed');
  assert.equal(
    stateAt50.timers['timer-kiln-window'].status,
    'running',
    'Staged timer must be actively running at checkpoint'
  );
  assert.equal(
    stateAt50.timers['timer-side-errand'].status,
    'running',
    'Side-job timer must be actively running at checkpoint'
  );
  assert.equal(stateAt50.attachedParcels[`unit_${leadUnit.id}`], 'parcel:brass-ring');
  assert.equal(stateAt50.counters.relays_checked, 3, 'Both simultaneous triggers must have fired');

  // Capture checkpoint bundle purely (does not perturb direct play) and serialize to JSON string
  const bundle = captureCampaignCheckpointBundle(simDirect as unknown as CampaignCheckpointSimLike, {
    checkpointId: 'ironbloom-03:cp:spur-checked',
    simCheckpointHash: directHashAt50,
  });
  const rawBundleJson = serializeCampaignCheckpointBundle(bundle);

  // Finish Path A (ticks 51..120)
  runTicks(simDirect, CHECKPOINT_TICK + 1, TOTAL_TICKS, schedule);

  // Path B: Restore serialized checkpoint bundle at tick 50 into a brand-new Simulation, then run 51..120
  const simRestored = createCampaignSim(scenario, SEED, false);
  const restoreRes = restoreCampaignCheckpointBundle(
    simRestored as unknown as CampaignCheckpointSimLike,
    rawBundleJson,
    {
      expectedMissionId: 'ironbloom-03',
    }
  );
  assert.equal(restoreRes.ok, true);
  assert.equal(
    computeSimCheckpointHash(simRestored as unknown as ReplaySimLike),
    directHashAt50,
    'Immediate post-restore sim hash at tick 50 must match direct play'
  );
  assert.equal(
    simRestored.campaignRuntime!.computeStateHash(),
    directRuntimeHashAt50,
    'Immediate post-restore runtime hash at tick 50 must match direct play'
  );
  runTicks(simRestored, CHECKPOINT_TICK + 1, TOTAL_TICKS, schedule);

  // Path C: Full replay from tick 0..120 via PlaybackController checkpoint verification
  const simReplay = createCampaignSim(scenario, SEED, true);
  const replayCommands: ReplayCommandEntry[] = [];
  let cmdSeq = 0;
  for (const item of schedule) {
    if (item.netCmd) {
      replayCommands.push({
        tick: item.tick - 1,
        seq: ++cmdSeq,
        team: item.netCmd.team,
        cmd: item.netCmd.cmd,
        payload: item.netCmd.payload,
      });
    }
  }
  const replayData: ReplayData = {
    format: REPLAY_FORMAT,
    v: REPLAY_VERSION,
    mapgenVersion: MAPGEN_VERSION,
    tickRate: REPLAY_TICK_RATE,
    createdAt: 1700000000000,
    header: {
      title: 'Campaign Checkpoint Parity Test',
      simVersion: REPLAY_SIM_VERSION,
      mapId: 'rustbasin',
      seed: SEED,
      mapgenVersion: MAPGEN_VERSION,
      dayNightEnabled: true,
      weatherEnabled: true,
      procedural: null,
      matchConfig: {},
      teams: [
        {
          id: 0,
          name: 'Ironbloom',
          faction: 'ironbloom',
          allianceTeam: 1,
          colorIndex: 0,
          isHuman: true,
          difficulty: 'normal',
        },
        {
          id: 1,
          name: 'Rival',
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
    totalTicks: TOTAL_TICKS,
    commands: replayCommands,
    checkpoints: [
      { tick: CHECKPOINT_TICK, hash: directHashAt50 },
      { tick: TOTAL_TICKS, hash: computeSimCheckpointHash(simDirect as unknown as ReplaySimLike) },
    ],
  };

  let mismatchCount = 0;
  const playback = new PlaybackController(replayData, {
    sim: simReplay as unknown as ReplaySimLike,
    onTickCommands: (tick) => {
      // PlaybackController already dispatched replayCommands via sim.executeNetCommand; run scripted hooks on matching ticks
      if (tick === 19) {
        simReplay.campaignRuntime!.recordDiscovery('disc-upper-spur', {
          witnessUnitId: leadUnit.id,
          witnessLabel: 'droid',
        });
        simReplay.campaignRuntime!.recordDiscovery('disc-rail-gate', {
          witnessUnitId: leadUnit.id,
          witnessLabel: 'droid',
        });
        advanceSimKnowledge(simReplay);
      } else if (tick === 64) {
        const dup = simReplay.campaignRuntime!.grantOneTimeReward(
          'ironbloom-03:reward:spur-cache',
          'post-checkpoint-probe'
        );
        assert.equal(dup.granted, false);
        assert.equal(dup.alreadyPaid, true);
      } else if (tick === 94) {
        simReplay.campaignRuntime!.setFlag('crossing_cleared', true);
      }
    },
    onCheckpointMismatch: () => {
      mismatchCount += 1;
    },
  });
  playback.stepTicks(TOTAL_TICKS);
  assert.equal(mismatchCount, 0, 'PlaybackController must detect zero checkpoint mismatches on campaign replay');
  assert.equal(playback.diverged, false);

  // Compare ALL THREE timelines at tick 120: Direct Play === Checkpoint Restore === Full Replay
  const finalDirectSimHash = computeSimCheckpointHash(simDirect as unknown as ReplaySimLike);
  const finalRestoredSimHash = computeSimCheckpointHash(simRestored as unknown as ReplaySimLike);
  const finalReplaySimHash = computeSimCheckpointHash(simReplay as unknown as ReplaySimLike);
  assert.equal(finalRestoredSimHash, finalDirectSimHash, 'Checkpoint restore sim hash must equal direct play');
  assert.equal(finalReplaySimHash, finalDirectSimHash, 'Full replay sim hash must equal direct play');

  const finalDirectRtHash = simDirect.campaignRuntime!.computeStateHash();
  assert.equal(
    simRestored.campaignRuntime!.computeStateHash(),
    finalDirectRtHash,
    'Checkpoint restore runtime hash must equal direct play'
  );
  assert.equal(
    simReplay.campaignRuntime!.computeStateHash(),
    finalDirectRtHash,
    'Full replay runtime hash must equal direct play'
  );

  // Event log & runtime events & reward state are 100% identical with zero duplicate rewards
  assert.equal(
    canonicalJsonStringify(simRestored.campaignRuntime!.bus.exportLog()),
    canonicalJsonStringify(simDirect.campaignRuntime!.bus.exportLog()),
    'Checkpoint restore event log must match direct play byte-for-byte'
  );
  assert.equal(
    canonicalJsonStringify(simReplay.campaignRuntime!.bus.exportLog()),
    canonicalJsonStringify(simDirect.campaignRuntime!.bus.exportLog()),
    'Full replay event log must match direct play byte-for-byte'
  );
  assert.equal(
    canonicalJsonStringify(simRestored.campaignRuntime!.getRuntimeEvents()),
    canonicalJsonStringify(simDirect.campaignRuntime!.getRuntimeEvents())
  );

  const finalState = simRestored.campaignRuntime!.getState();
  assert.equal(finalState.outcome, 'victory');
  assert.equal(
    finalState.flags.chosen_lift_option_id,
    'ironbloom-lift-dies',
    'Outstanding choice must survive checkpoint restore'
  );
  assert.deepEqual(finalState.paidRewardIds, ['ironbloom-03:reward:spur-cache']);
  assert.equal(finalState.sideJobs['ironbloom-03:sj:wet-parcel'].abandonCount, 1);
  assert.equal(finalState.sideJobs['ironbloom-03:sj:wet-parcel'].lastAbandonReason, 'move_order');
  assert.equal(finalState.attachedParcels[`unit_${leadUnit.id}`], null);
  const directUnitFinal = simDirect.unitById.get(leadUnit.id)!;
  const restoredUnitFinal = simRestored.unitById.get(leadUnit.id)!;
  const replayUnitFinal = simReplay.unitById.get(leadUnit.id)!;
  assert.equal(restoredUnitFinal.x, directUnitFinal.x);
  assert.equal(restoredUnitFinal.z, directUnitFinal.z);
  assert.equal(restoredUnitFinal.cargo, directUnitFinal.cargo);
  assert.equal(replayUnitFinal.x, directUnitFinal.x);
  assert.equal(replayUnitFinal.cargo, directUnitFinal.cargo);
  assert.equal(
    simRestored.campaignRuntime!.bus.getHistory().filter((e) => e.kind === 'reward.field_grant_delivered').length,
    1,
    'One-time reward must never pay twice across restore'
  );
});

test('resolves last viable checkpoint vs fresh mission restart and recovers from corrupt or missing slots without overwriting sibling mission/command slots', () => {
  const iron01 = buildIronbloomCheckpointScenario('ironbloom-01', 0);
  const iron02 = buildIronbloomCheckpointScenario('ironbloom-02', 0);
  const glass01: CampaignScenarioRuntimeDef = {
    ...buildIronbloomCheckpointScenario('glassbone-01', 0),
    id: 'glassbone-01',
    commandId: 'glassbone',
  };

  const simIron01 = createCampaignSim(iron01, 5001, true);
  const freshInitialState = JSON.parse(JSON.stringify(simIron01.serializeState())) as Record<string, unknown>;
  const freshInitialHash = computeSimCheckpointHash(simIron01 as unknown as ReplaySimLike);

  // Advance ironbloom-01 to checkpoint #1 and checkpoint #2
  simIron01.campaignRuntime!.recordDiscovery('disc-upper-spur', { witnessLabel: 'Lead' });
  simIron01.campaignRuntime!.recordDiscovery('disc-rail-gate', { witnessLabel: 'Lead' });
  for (let i = 0; i < 10; i++) simIron01.step(SIM_DT);
  const cp1 = captureCampaignCheckpointBundle(simIron01 as unknown as CampaignCheckpointSimLike, {
    checkpointId: 'ironbloom-01:cp:spur-checked',
    simCheckpointHash: computeSimCheckpointHash(simIron01 as unknown as ReplaySimLike),
  });

  for (let i = 0; i < 12; i++) simIron01.step(SIM_DT);
  simIron01.campaignRuntime!.requestCheckpoint('ironbloom-01:cp:pre-crossing');
  const cp2 = captureCampaignCheckpointBundle(simIron01 as unknown as CampaignCheckpointSimLike, {
    checkpointId: 'ironbloom-01:cp:pre-crossing',
    simCheckpointHash: computeSimCheckpointHash(simIron01 as unknown as ReplaySimLike),
  });

  // Also create intact sibling slots for another mission (ironbloom-02) and another command (glassbone-01)
  const simIron02 = createCampaignSim(iron02, 5002, true);
  simIron02.step(SIM_DT);
  const iron02Bundle = captureCampaignCheckpointBundle(simIron02 as unknown as CampaignCheckpointSimLike, {
    checkpointId: 'ironbloom-02:cp:spur-checked',
  });
  const simGlass01 = createCampaignSim(glass01, 5003, true);
  simGlass01.step(SIM_DT);
  const glass01Bundle = captureCampaignCheckpointBundle(simGlass01 as unknown as CampaignCheckpointSimLike, {
    checkpointId: 'glassbone-01:cp:spur-checked',
  });

  let store = createCampaignCheckpointStore();
  store = saveCampaignCheckpointToStore(store, cp1, { serialize: true });
  store = saveCampaignCheckpointToStore(store, cp2, { serialize: true });
  store = saveCampaignCheckpointToStore(store, iron02Bundle, { serialize: true });
  store = saveCampaignCheckpointToStore(store, glass01Bundle, { serialize: true });

  const siblingIron02Before = canonicalJsonStringify(store.slots['ironbloom-02']);
  const siblingGlass01Before = canonicalJsonStringify(store.slots['glassbone-01']);

  // 1. Healthy mission offers both last_viable_checkpoint (cp2) and fresh_mission_restart
  const okRes = resolveRestartOptions(store, 'ironbloom-01');
  assert.equal(okRes.status, 'ok');
  assert.deepEqual(okRes.options, ['last_viable_checkpoint', 'fresh_mission_restart']);
  assert.equal(okRes.recommendedChoice, 'last_viable_checkpoint');
  assert.equal(okRes.lastViableCheckpoint?.checkpointId, 'ironbloom-01:cp:pre-crossing');
  assert.equal(okRes.quarantinedPayload, null);

  // 2. Retry from last viable checkpoint after earning a side-job favor and failing -> reward stays guarded!
  simIron01.campaignRuntime!.acceptSideJob('ironbloom-01:sj:wet-parcel');
  const firstPay = simIron01.campaignRuntime!.progressSideJob('ironbloom-01:sj:wet-parcel', 'deliver', 'Delivered', 2);
  assert.equal(firstPay.paidNow, true);
  simIron01.campaignRuntime!.setFlag('convoy_destroyed', true);
  simIron01.step(SIM_DT);
  assert.equal(simIron01.gameOver, true);

  const retryRes = restoreCampaignCheckpointBundle(
    simIron01 as unknown as CampaignCheckpointSimLike,
    okRes.lastViableCheckpoint!,
    { isRetry: true }
  );
  assert.equal(retryRes.ok, true);
  assert.equal(simIron01.gameOver, false);
  assert.equal(simIron01.campaignRuntime!.attemptNumber, 2);
  assert.ok(retryRes.ok && retryRes.blockedDuplicateRewardIds.includes('ironbloom-01:reward:siding-favor'));
  simIron01.campaignRuntime!.acceptSideJob('ironbloom-01:sj:wet-parcel');
  const secondPay = simIron01.campaignRuntime!.progressSideJob(
    'ironbloom-01:sj:wet-parcel',
    'deliver',
    'Delivered on retry',
    2
  );
  assert.equal(secondPay.completed, true);
  assert.equal(secondPay.paidNow, false, 'Retry must never pay a one-time side-job favor twice');

  // 3. Fresh mission restart restores initial tick-0 detachment while preserving paid campaign favors
  assert.equal(restartCampaignMissionFresh(simIron01 as unknown as CampaignCheckpointSimLike, freshInitialState), true);
  assert.equal(simIron01.tick, 0);
  assert.equal(simIron01.campaignRuntime!.getState().latestCheckpointId, null);
  assert.ok(simIron01.campaignRuntime!.getState().paidRewardIds.includes('ironbloom-01:reward:siding-favor'));
  assert.equal(simIron01.campaignRuntime!.grantOneTimeReward('ironbloom-01:reward:siding-favor').granted, false);
  // Explicit clearPaidRewards produces exact tick-0 fresh hash (attemptNumber reset check via fresh sim)
  const freshCheckSim = createCampaignSim(iron01, 5001, true);
  assert.equal(computeSimCheckpointHash(freshCheckSim as unknown as ReplaySimLike), freshInitialHash);

  // 4. Irreversible Fracture docking disables checkpoint retry and leaves only fresh_mission_restart
  const dockedStore = recordCommittedIrreversibleEvent(store, 'ironbloom-01', CAMPAIGN_LAST_LIFT_DOCKED_EVENT_ID);
  const dockedRes = resolveRestartOptions(dockedStore, 'ironbloom-01');
  assert.equal(dockedRes.lastViableCheckpoint, null);
  assert.deepEqual(dockedRes.fallbackOptions, ['fresh_mission_restart']);
  assert.ok(dockedRes.diagnostics.some((d) => d.code === 'IRREVERSIBLE_ALREADY_COMMITTED'));

  // 5. Missing mission slot returns clean non-throwing choice
  const missingRes = resolveRestartOptions(store, 'aurelia-01');
  assert.equal(missingRes.status, 'missing');
  assert.deepEqual(missingRes.fallbackOptions, ['fresh_mission_restart']);
  assert.equal(missingRes.lastViableCheckpoint, null);
  assert.equal(missingRes.quarantinedPayload, null);

  // 6. Corrupt slots: bad JSON, checksum mismatch, truncated payload, wrong mission ID
  const badJson = '{"format":"malfuture-campaign-checkpoint","payload":{"missionId":"ironbloom-01"';
  const tamperedObj = JSON.parse(serializeCampaignCheckpointBundle(cp2)) as CampaignCheckpointBundle;
  const tamperedJson = JSON.stringify({
    ...tamperedObj,
    payload: { ...tamperedObj.payload, savedAtTick: tamperedObj.payload.savedAtTick + 999 },
  });
  const truncatedJson = JSON.stringify({
    format: 'malfuture-campaign-checkpoint',
    schemaVersion: 1,
    missionId: 'ironbloom-01',
    checkpointId: 'cp-trunc',
    checksum: '0000000000000000',
    payload: { missionId: 'ironbloom-01' },
  });
  const wrongMissionJson = serializeCampaignCheckpointBundle(glass01Bundle);

  for (const [label, rawCorrupt, expectedCode] of [
    ['bad JSON', badJson, 'MALFORMED_JSON'],
    ['checksum mismatch', tamperedJson, 'CHECKSUM_MISMATCH'],
    ['truncated payload', truncatedJson, 'TRUNCATED_PAYLOAD'],
    ['wrong mission ID', wrongMissionJson, 'MISSION_ID_MISMATCH'],
  ] as const) {
    const corruptStore: CampaignCheckpointBundleStore = {
      ...store,
      slots: { ...store.slots, 'ironbloom-01': [rawCorrupt] },
    };
    const res = resolveRestartOptions(corruptStore, 'ironbloom-01');
    assert.equal(res.status, 'corrupt', `${label}: status must be corrupt`);
    assert.deepEqual(res.fallbackOptions, ['fresh_mission_restart'], `${label}: must offer fresh_mission_restart`);
    assert.equal(res.lastViableCheckpoint, null, `${label}: corrupt slot must not yield checkpoint`);
    assert.equal(res.quarantinedPayload, rawCorrupt, `${label}: must surface quarantinedPayload`);
    assert.equal(res.diagnostics[0]?.code, expectedCode, `${label}: expected diagnostic ${expectedCode}`);

    // Direct verify/restore must never throw and never mutate live simulation
    const verifyRes = verifyCampaignCheckpointBundle(rawCorrupt, 'ironbloom-01');
    assert.equal(verifyRes.ok, false);
    const liveHashBefore = computeSimCheckpointHash(simIron02 as unknown as ReplaySimLike);
    const badRestore = restoreCampaignCheckpointBundle(simIron02 as unknown as CampaignCheckpointSimLike, rawCorrupt, {
      expectedMissionId: 'ironbloom-01',
    });
    assert.equal(badRestore.ok, false);
    assert.equal(computeSimCheckpointHash(simIron02 as unknown as ReplaySimLike), liveHashBefore);
  }

  // 7. Mixed slot (valid cp1 + corrupt latest write): quarantines corrupt payload while STILL offering last_viable_checkpoint (cp1)!
  const mixedStore: CampaignCheckpointBundleStore = {
    ...store,
    slots: { ...store.slots, 'ironbloom-01': [serializeCampaignCheckpointBundle(cp1), tamperedJson] },
  };
  const mixedRes = resolveRestartOptions(mixedStore, 'ironbloom-01');
  assert.equal(mixedRes.status, 'corrupt');
  assert.deepEqual(mixedRes.fallbackOptions, ['last_viable_checkpoint', 'fresh_mission_restart']);
  assert.equal(mixedRes.lastViableCheckpoint?.checkpointId, 'ironbloom-01:cp:spur-checked');
  assert.equal(mixedRes.quarantinedPayload, tamperedJson);

  // 8. Non-destructive quarantine cleans ONLY ironbloom-01 and NEVER touches ironbloom-02 or glassbone-01!
  const cleaned = quarantineCorruptCheckpointSlot(mixedStore, 'ironbloom-01');
  assert.equal(cleaned.quarantinedCount, 1);
  assert.equal(cleaned.store.slots['ironbloom-01'].length, 1);
  assert.deepEqual(cleaned.store.quarantine['ironbloom-01'], [tamperedJson]);
  assert.equal(canonicalJsonStringify(cleaned.store.slots['ironbloom-02']), siblingIron02Before);
  assert.equal(canonicalJsonStringify(cleaned.store.slots['glassbone-01']), siblingGlass01Before);
  assert.equal(resolveRestartOptions(cleaned.store, 'ironbloom-02').status, 'ok');
  assert.equal(resolveRestartOptions(cleaned.store, 'glassbone-01').status, 'ok');

  // 9. Corrupt whole-store string or null never throws
  assert.equal(resolveRestartOptions(null, 'ironbloom-01').status, 'missing');
  const badStoreRes = resolveRestartOptions('{corrupt store', 'ironbloom-01');
  assert.equal(badStoreRes.status, 'corrupt');
  assert.deepEqual(badStoreRes.fallbackOptions, ['fresh_mission_restart']);
  assert.equal(badStoreRes.quarantinedPayload, '{corrupt store');
});
