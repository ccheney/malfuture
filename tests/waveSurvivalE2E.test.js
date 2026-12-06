import { describe, test } from 'vitest';
import assert from 'node:assert/strict';
import { SIM_DT } from '../src/game/config.js';
import { FOG_UNEXPLORED, FOG_VISIBLE } from '../src/game/fogOfWar.js';
import { generateMap } from '../src/game/mapGen.js';
import {
  PlaybackController,
  REPLAY_SIM_VERSION,
  ReplayManager,
  computeSimCheckpointHash,
} from '../src/game/replayManager.js';
import { ReplayEventTracker, buildReplaySummary } from '../src/game/replaySession.js';
import { Simulation } from '../src/game/simulation.js';
import { NetSession } from '../src/net/netSync.js';
import { WebMcpBridge } from '../src/net/webmcp.js';

const ALL_E2E_MAPS = ['bastion_caldera', 'spire_causeway', 'deadlock_precinct', 'quadrant_megaplex'];

function clone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function stepTicks(sim, ticks) {
  for (let i = 0; i < ticks; i++) {
    sim.step(SIM_DT);
  }
}

function assertNoNaNsInSim(sim, label) {
  assert.ok(Number.isFinite(sim.time), `${label}: sim.time finite`);
  assert.ok(Number.isFinite(sim.tick), `${label}: sim.tick finite`);
  for (const ts of sim.teams) {
    if (!ts) continue;
    assert.ok(Number.isFinite(ts.credits), `${label}: team ${ts.id} credits finite`);
    assert.ok(Number.isFinite(ts.alloy), `${label}: team ${ts.id} alloy finite`);
  }
  for (const u of sim.units) {
    if (!u) continue;
    assert.ok(
      Number.isFinite(u.x) && Number.isFinite(u.z) && Number.isFinite(u.hp),
      `${label}: unit ${u.id} (${u.type}) finite coords/hp (${u.x}, ${u.z}, ${u.hp})`
    );
  }
  for (const b of sim.buildings) {
    if (!b) continue;
    assert.ok(
      Number.isFinite(b.x) && Number.isFinite(b.z) && Number.isFinite(b.hp),
      `${label}: building ${b.id} (${b.type}) finite coords/hp (${b.x}, ${b.z}, ${b.hp})`
    );
  }
  if (sim.waveSurvival) {
    const ws = sim.waveSurvival.getSnapshot();
    assert.ok(Number.isFinite(ws.wave), `${label}: ws.wave finite`);
    assert.ok(Number.isFinite(ws.phaseTimeLeft), `${label}: ws.phaseTimeLeft finite`);
    assert.ok(Number.isFinite(ws.timeToNextWave), `${label}: ws.timeToNextWave finite`);
    assert.ok(Number.isFinite(ws.score), `${label}: ws.score finite`);
    assert.ok(Number.isFinite(ws.remainingHostiles), `${label}: ws.remainingHostiles finite`);
  }
}

function makeSiegeSlots(playerCount, { isHuman = true, difficulty = 'brutal' } = {}) {
  const factions = ['ironbloom', 'aurelia', 'glassbone', 'rustborn'];
  const slots = [];
  for (let i = 0; i < playerCount; i++) {
    slots.push({
      isHuman,
      faction: factions[i % factions.length],
      allianceTeam: 1,
      difficulty,
    });
  }
  slots.push({
    isHuman: false,
    isWaveDirector: true,
    faction: 'chitin',
    allianceTeam: 99,
  });
  return slots;
}

function makeWebMcpCaller(opts = {}) {
  const registered = new Map();
  const modelContext = {
    registerTool(tool, { signal } = {}) {
      registered.set(tool.name, tool);
      signal?.addEventListener('abort', () => registered.delete(tool.name));
    },
  };
  const bridge = new WebMcpBridge({ modelContext, allowDevTools: false, ...opts });
  const call = async (name, args = {}) => {
    const tool = registered.get(name);
    assert.ok(tool, `tool ${name} is registered`);
    return JSON.parse(await tool.execute(args));
  };
  return { bridge, registered, call };
}

function placeNearYard(sim, team, type, yard, opts = {}) {
  for (let r = 4; r <= 24; r++) {
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.abs(dx) !== r && Math.abs(dz) !== r) continue;
        const b = sim.placeBuilding(team, type, yard.tx + dx, yard.tz + dz, {
          free: true,
          instant: opts.instant ?? true,
          ...opts,
        });
        if (b) return b;
      }
    }
  }
  return null;
}

function makeCoopMesh(hostCallsign = 'HostCmdr', guestCallsign = 'CoopAlly') {
  let hostNet = null;
  let guestNet = null;
  const hostPeers = new Map([['peer-guest', { peerId: 'peer-guest', callsign: guestCallsign }]]);
  const hostRoom = {
    localPeerId: 'peer-host',
    peers: hostPeers,
    getPeers: () => [...hostPeers.values()],
    getStatus: () => ({ state: 'connected' }),
    getRttMs: () => 14,
    setMaxPeers() {},
    setInMatch() {},
    close() {},
    send(peerId, msg) {
      if (peerId === 'peer-guest') guestNet.room.onMessage('peer-host', clone(msg));
      return true;
    },
    broadcast(msg, excludePeerId = null) {
      if (excludePeerId === 'peer-guest') return 0;
      guestNet.room.onMessage('peer-host', clone(msg));
      return 1;
    },
    sendToHost: () => false,
  };
  hostNet = new NetSession({ room: hostRoom, callsign: hostCallsign });
  hostNet.role = 'host';
  hostNet.localTeam = 0;
  hostNet.roomCode = 'SIEGE-E2E';
  hostNet._peerToSlot.set('peer-host', 0);

  const guestRoom = {
    localPeerId: 'peer-guest',
    peers: new Map(),
    getPeers: () => [{ peerId: 'peer-host', callsign: hostCallsign }],
    getStatus: () => ({ state: 'connected' }),
    getRttMs: () => 14,
    setMaxPeers() {},
    setInMatch() {},
    close() {},
    send: () => false,
    broadcast: () => 0,
    sendToHost(msg) {
      hostNet.room.onMessage('peer-guest', clone(msg));
      return true;
    },
  };
  guestNet = new NetSession({ room: guestRoom, callsign: guestCallsign });
  guestNet.role = 'guest';
  guestNet.roomCode = 'SIEGE-E2E';
  return {
    hostNet,
    guestNet,
    connectGuest() {
      guestNet.room.onPeerJoined({ peerId: 'peer-host' });
    },
  };
}

describe('Siege Protocol E2E & Balance Soak (#189)', () => {
  // =========================================================================
  // 1. Undefended Base Defeat Soak (Solo 1P & Co-op 2P across all 4 maps)
  // =========================================================================

  for (const mapId of ALL_E2E_MAPS) {
    for (const playerCount of [1, 2]) {
      test(`undefended ${playerCount}P base loses cleanly without hangs or stragglers on ${mapId}`, () => {
        const seed = 1890 + playerCount * 17;
        const map = generateMap(mapId, seed, { players: Math.max(2, playerCount) });
        const sim = new Simulation(map, {
          enableAI: false,
          seed,
          dayNightEnabled: false,
          weatherEnabled: false,
          gameMode: 'siege_protocol',
          siegeConfig: {
            variant: 'endless',
            difficulty: 'standard',
            defeatRule: 'essential',
            graceSec: 1,
          },
          slots: makeSiegeSlots(playerCount, { isHuman: true }),
        });

        const maxTicks = 12000;
        for (let t = 0; t < maxTicks && !sim.gameOver; t++) {
          sim.step(SIM_DT);
          if (t % 400 === 0) assertNoNaNsInSim(sim, `${mapId}-${playerCount}P-undefended@${t}`);
        }

        assertNoNaNsInSim(sim, `${mapId}-${playerCount}P-undefended-end`);
        assert.equal(sim.gameOver, true, `${mapId} ${playerCount}P undefended reaches gameOver cleanly`);
        assert.equal(sim.victoryReason, 'siege_defeat');
        for (let i = 0; i < playerCount; i++) {
          assert.equal(sim.teams[i].defeated, true, `defender ${i} defeated`);
        }
        assert.equal(sim.teams[playerCount].defeated, false, 'wave director survives');
        assert.ok(sim.waveSurvival.wave >= 1 && sim.waveSurvival.wave <= 5, `lost under early waves`);
      });
    }
  }

  // =========================================================================
  // 2. AI-Defended Early-to-Mid Soak Across Signature Maps & Skirmish Fallback
  // =========================================================================

  for (const [mapId, playerCount] of [
    ['bastion_caldera', 1],
    ['spire_causeway', 2],
    ['deadlock_precinct', 1],
    ['quadrant_megaplex', 2],
  ]) {
    test(`AI-defended ${playerCount}P base survives early waves and triggers mid-match events without NaNs on ${mapId}`, () => {
      const seed = 4189 + playerCount * 31;
      const map = generateMap(mapId, seed, { players: Math.max(2, playerCount) });
      const sim = new Simulation(map, {
        enableAI: true,
        seed,
        dayNightEnabled: false,
        weatherEnabled: false,
        gameMode: 'siege_protocol',
        siegeConfig: {
          variant: 'endless',
          difficulty: 'standard',
          defeatRule: 'essential',
          graceSec: 160,
        },
        slots: makeSiegeSlots(playerCount, { isHuman: false, difficulty: 'brutal' }),
      });

      const maxTicks = 17000;
      for (let t = 0; t < maxTicks && !sim.gameOver; t++) {
        sim.step(SIM_DT);
        if (t % 1000 === 0) {
          assertNoNaNsInSim(sim, `${mapId}-${playerCount}P-ai@${t}`);
        }
        if (sim.waveSurvival.wavesCleared >= 2 && sim.waveSurvival.eventHistory.length >= 1) {
          break;
        }
      }

      assertNoNaNsInSim(sim, `${mapId}-${playerCount}P-ai-end`);
      assert.equal(sim.gameOver, false, `${mapId} ${playerCount}P AI base survives early waves`);
      assert.ok(
        sim.waveSurvival.wavesCleared >= 2,
        `${mapId} ${playerCount}P cleared >= 2 waves (got ${sim.waveSurvival.wavesCleared})`
      );
      assert.ok(
        sim.waveSurvival.eventHistory.length >= 1,
        `${mapId} ${playerCount}P triggered mid-match events (got ${sim.waveSurvival.eventHistory.length})`
      );
    });
  }

  // =========================================================================
  // 3. Boss Wave Escalation & Nightmare Outscaling Soak
  // =========================================================================

  test('AI-defended base fights Wave 10 Boss Leviathan escalation and falls cleanly when outscaled on Nightmare', () => {
    const seed = 6189;
    const map = generateMap('bastion_caldera', seed, { players: 2 });
    const sim = new Simulation(map, {
      enableAI: true,
      seed,
      dayNightEnabled: false,
      weatherEnabled: false,
      gameMode: 'siege_protocol',
      siegeConfig: {
        variant: 'endless',
        difficulty: 'nightmare',
        defeatRule: 'essential',
        graceSec: 160,
      },
      slots: makeSiegeSlots(1, { isHuman: false, difficulty: 'brutal' }),
    });

    // Phase A: Let AI build a fortified base and survive Wave 1 + mid-match event naturally
    for (let t = 0; t < 12000 && !sim.gameOver; t++) {
      sim.step(SIM_DT);
      if (t % 1000 === 0) assertNoNaNsInSim(sim, `boss-soak-early@${t}`);
      if (sim.waveSurvival.wavesCleared >= 1 && sim.waveSurvival.phase === 'lull') {
        break;
      }
    }
    assert.equal(sim.gameOver, false, 'AI base survives Wave 1 on Bastion Caldera');
    assert.ok(sim.waveSurvival.wavesCleared >= 1, 'at least Wave 1 cleared before boss escalation');

    // Phase B: Escalate into Wave 10 Boss (Leviathan) and verify boss spawning, combat & zero deadlocks
    sim.waveSurvival.wave = 9;
    sim.waveSurvival.nextEventWave = 10;
    sim.waveSurvival._enterLull(0.05);

    let sawBossWave = false;
    let sawBossUnit = false;
    for (let t = 0; t < 5000 && !sim.gameOver; t++) {
      sim.step(SIM_DT);
      if (sim.waveSurvival.wave >= 10 && sim.waveSurvival.isBossWave) {
        sawBossWave = true;
      }
      if (sim.units.some((u) => u && u.hp > 0 && sim.teams[u.team]?.isWaveDirector && u.type === 'leviathan')) {
        sawBossUnit = true;
      }
      if (t % 500 === 0) assertNoNaNsInSim(sim, `boss-soak-w10@${t}`);
      if (sawBossUnit && sim.waveSurvival.phase === 'active' && t > 1400) break;
    }
    assert.ok(sawBossWave, 'reached Wave 10 Boss phase');
    assert.ok(sawBossUnit, 'Leviathan boss unit spawned cleanly');
    assertNoNaNsInSim(sim, 'boss-soak-w10-end');

    // Phase C: Escalate to Overdrive Wave 25 on Nightmare until AI base falls cleanly when outscaled
    if (!sim.gameOver) {
      sim.waveSurvival.wave = 24;
      sim.waveSurvival._enterLull(0.05);
      for (let t = 0; t < 12000 && !sim.gameOver; t++) {
        sim.step(SIM_DT);
        if (t % 500 === 0) assertNoNaNsInSim(sim, `boss-soak-outscale@${t}`);
      }
    }

    assertNoNaNsInSim(sim, 'boss-soak-final');
    assert.equal(sim.gameOver, true, 'AI base eventually falls when outscaled by Nightmare Overdrive');
    assert.equal(sim.victoryReason, 'siege_defeat');
    assert.equal(sim.teams[0].defeated, true);
  });

  // =========================================================================
  // 4. Mid-Match Save/Load + Replay v2 Seek + P2P Co-op Sync E2E
  // =========================================================================

  test('mid-match Save/Load, Replay v2 seek, and P2P co-op snapshot sync preserve deterministic state on bastion_caldera', async () => {
    const siegeConfig = { variant: 'holdout_15', difficulty: 'hard', defeatRule: 'essential', graceSec: 2 };
    const { hostNet, guestNet, connectGuest } = makeCoopMesh('HostAlpha', 'GuestBeta');

    hostNet.lobbyState = hostNet._buildInitialLobbyState({
      mapId: 'bastion_caldera',
      playerCount: 2,
      gameMode: 'siege_protocol',
      siegeConfig,
    });
    connectGuest();

    let hostSim = null;
    let guestSim = null;
    let hostMatchStart = null;
    const mkFromMatchStart = (p, isGuest) => {
      const cfg = p.matchConfig;
      const map = generateMap(cfg.mapId, p.mapSeed, { players: 2 });
      return new Simulation(map, {
        ...cfg,
        seed: p.mapSeed,
        localTeam: p.localTeam,
        isNetClient: isGuest,
        enableAI: false,
        dayNightEnabled: false,
        weatherEnabled: false,
      });
    };

    hostNet.onMatchStart = (p) => {
      hostMatchStart = p;
      hostSim = mkFromMatchStart(p, false);
    };
    guestNet.onMatchStart = (p) => {
      guestSim = mkFromMatchStart(p, true);
    };
    guestNet.onSnapshot = (snap) => {
      guestSim?.applyNetSnapshot(snap, 0);
    };

    hostNet.launchMatch();
    assert.ok(hostSim && guestSim && hostMatchStart);

    const recorder = new ReplayManager();
    const tracker = new ReplayEventTracker();
    recorder.startRecording({
      simVersion: REPLAY_SIM_VERSION,
      mapId: 'bastion_caldera',
      seed: hostSim.seed,
      dayNightEnabled: false,
      weatherEnabled: false,
      matchConfig: {
        ...hostMatchStart.matchConfig,
        mapId: 'bastion_caldera',
        seed: hostSim.seed,
      },
      teams: hostSim.teams.map((t) => ({
        id: t.id,
        name: t.name,
        faction: t.faction,
        allianceTeam: t.allianceTeam,
        colorIndex: t.colorIndex,
        isHuman: Boolean(t.isHuman),
        difficulty: t.difficulty,
      })),
    });
    recorder.recordCheckpoint(0, computeSimCheckpointHash(hostSim));

    const yard0 = hostSim.buildings.find((b) => b.team === 0 && b.type === 'yard');
    assert.ok(yard0);

    const advanceAndRecord = (ticks) => {
      for (let i = 0; i < ticks; i++) {
        hostSim.step(SIM_DT);
        for (const ev of tracker.collect(hostSim)) {
          recorder.recordEvent(ev);
        }
        recorder.advanceTick(hostSim.tick);
        if (hostSim.tick % 300 === 0) {
          recorder.recordCheckpoint(hostSim.tick, computeSimCheckpointHash(hostSim));
        }
      }
    };

    // Advance into Wave 1 spawning (~35s = 700 ticks) and issue a mid-match command
    advanceAndRecord(5);
    const buildPayload = { type: 'power', tx: yard0.tx - 4, tz: yard0.tz - 1 };
    assert.equal(hostSim.executeNetCommand(0, 'placeBuilding', buildPayload), true);
    recorder.recordCommand(hostSim.tick, 0, 'placeBuilding', buildPayload);

    advanceAndRecord(695);
    assert.equal(hostSim.waveSurvival.phase, 'spawning');
    assert.ok(hostSim.waveSurvival.waveUnits.size > 0);

    // Trigger an orbital supply drop event and sync full + delta P2P snapshots
    assert.equal(hostSim.waveSurvival.triggerWaveEvent('orbital_supply_drop'), true);
    hostNet.broadcastSnapshot(hostSim, { force: true, now: 1000 });
    assert.equal(guestSim.gameMode, 'siege_protocol');
    assert.equal(guestSim.waveSurvival.wave, hostSim.waveSurvival.wave);
    assert.equal(guestSim.waveSurvival.activeEvent, 'orbital_supply_drop');

    // Mid-match Save/Load parity
    const saved = clone(hostSim.serializeState());
    const restoredSim = new Simulation(generateMap('bastion_caldera', hostSim.seed, { players: 2 }), {
      enableAI: false,
      seed: hostSim.seed,
      dayNightEnabled: false,
      weatherEnabled: false,
    });
    assert.equal(restoredSim.restoreState(saved), true);
    assert.equal(computeSimCheckpointHash(restoredSim), computeSimCheckpointHash(hostSim));

    advanceAndRecord(200);
    stepTicks(restoredSim, 200);
    assert.equal(computeSimCheckpointHash(restoredSim), computeSimCheckpointHash(hostSim));
    assert.deepEqual(restoredSim.waveSurvival.getSnapshot(), hostSim.waveSurvival.getSnapshot());

    // Delta snapshot sync after advancement + guest WebMCP readout parity
    hostNet.broadcastSnapshot(hostSim, { force: true, now: 2000 });
    assert.equal(guestSim.tick, hostSim.tick);
    assert.deepEqual(guestSim.waveSurvival.getSnapshot().wave, hostSim.waveSurvival.getSnapshot().wave);
    assert.deepEqual(guestSim.waveSurvival.getSnapshot().phase, hostSim.waveSurvival.getSnapshot().phase);

    const guestMcp = makeWebMcpCaller({
      getSim: () => guestSim,
      getLocalTeam: () => 1,
      isOnline: () => true,
      getSessionInfo: () => ({ role: 'guest', lastSnapshotAt: 2000, rttMs: 14 }),
      now: () => 2100,
    });
    guestMcp.bridge.syncMatchState({ inMatch: true, modalOpen: false });
    const gStatus = await guestMcp.call('get_match_status');
    const gTac = await guestMcp.call('get_tactical_snapshot');
    assert.equal(gStatus.gameMode, 'siege_protocol');
    assert.equal(gStatus.mode, 'multiplayer');
    assert.equal(gStatus.waveSurvival.wave, hostSim.waveSurvival.wave);
    assert.equal(gStatus.waveSurvival.activeEvent, 'orbital_supply_drop');
    assert.equal(gStatus.waveSurvival.compositionPreview, null, 'guest without radar sees null preview');
    assert.equal(gTac.match.gameMode, 'siege_protocol');
    assert.equal(gTac.waveSurvival.wave, hostSim.waveSurvival.wave);
    assert.equal(gTac.waveSurvival.compositionPreview, null, 'guest tactical snapshot gates preview');
    guestMcp.bridge.destroy();

    // Replay v2 export/import & seek backward/forward
    const rawReplay = recorder.stopRecording(hostSim.tick, buildReplaySummary(hostSim));
    const imported = await recorder.importReplayData(await recorder.exportReplayBytes(rawReplay));
    const mismatches = [];
    const pbSim = mkFromMatchStart(hostMatchStart, false);
    const pb = new PlaybackController(imported, {
      sim: pbSim,
      speed: 4,
      onCheckpointMismatch: (info) => mismatches.push(info),
    });

    pb.seekToTick(700);
    pb.seekToTick(120);
    pb.seekToTick(700);
    assert.deepEqual(mismatches, [], 'zero checkpoint mismatches across Replay v2 backward/forward seeks');
    assert.equal(pb.sim.waveSurvival.wave, 1);
  });

  // =========================================================================
  // 5. WebMCP Readouts & Strict FoW/Radar Gating E2E
  // =========================================================================

  test('WebMCP get_match_status & get_tactical_snapshot expose gated Siege Protocol readouts without Skirmish regressions', async () => {
    // 5a. Skirmish schema remains 100% intact when gameMode !== 'siege_protocol'
    const skirmishSim = new Simulation(generateMap('rustbasin', 101), { enableAI: false, seed: 101 });
    const skirmishMcp = makeWebMcpCaller({ getSim: () => skirmishSim, getLocalTeam: () => 0 });
    skirmishMcp.bridge.syncMatchState({ inMatch: true, modalOpen: false });
    const skStatus = await skirmishMcp.call('get_match_status');
    const skTac = await skirmishMcp.call('get_tactical_snapshot');
    assert.equal('gameMode' in skStatus, false, 'skirmish get_match_status omits gameMode');
    assert.equal('waveSurvival' in skStatus, false, 'skirmish get_match_status omits waveSurvival');
    assert.equal('gameMode' in skTac.match, false, 'skirmish get_tactical_snapshot.match omits gameMode');
    assert.equal('waveSurvival' in skTac, false, 'skirmish get_tactical_snapshot omits waveSurvival');
    skirmishMcp.bridge.destroy();

    // 5b. Siege Protocol 2P Co-op: strict Radar Recon & FoW gating across grace -> telegraph -> spawning
    const seed = 8189;
    const sim = new Simulation(generateMap('bastion_caldera', seed, { players: 2 }), {
      enableAI: false,
      seed,
      dayNightEnabled: false,
      weatherEnabled: false,
      gameMode: 'siege_protocol',
      siegeConfig: { variant: 'holdout_15', difficulty: 'standard', defeatRule: 'essential', graceSec: 2 },
      slots: makeSiegeSlots(2, { isHuman: true }),
    });

    let ignoreFogFlag = false;
    let observingFlag = false;
    let localTeam = 0;
    const { bridge, call } = makeWebMcpCaller({
      getSim: () => sim,
      getLocalTeam: () => localTeam,
      isObserving: () => observingFlag,
      ignoreFog: () => ignoreFogFlag,
    });
    bridge.syncMatchState({ inMatch: true, modalOpen: false });

    // During grace: waveSurvival present, compositionPreview is null
    const graceStatus = await call('get_match_status');
    const graceTac = await call('get_tactical_snapshot');
    assert.equal(graceStatus.gameMode, 'siege_protocol');
    assert.equal(graceTac.match.gameMode, 'siege_protocol');
    assert.equal(graceStatus.waveSurvival.wave, 0);
    assert.equal(graceStatus.waveSurvival.phase, 'grace');
    assert.ok(graceStatus.waveSurvival.timeToNextWave > 0);
    assert.equal(graceStatus.waveSurvival.compositionPreview, null);
    assert.equal(graceTac.waveSurvival.compositionPreview, null);

    // Advance into telegraph (Wave 1) with NO radar
    stepTicks(sim, 45);
    assert.equal(sim.waveSurvival.phase, 'telegraph');
    assert.equal(sim.waveSurvival.wave, 1);

    const noRadarStatus = await call('get_match_status');
    const noRadarTac = await call('get_tactical_snapshot');
    assert.equal(noRadarStatus.waveSurvival.wave, 1);
    assert.equal(noRadarStatus.waveSurvival.phase, 'telegraph');
    assert.ok(noRadarStatus.waveSurvival.activePortals.length >= 1);
    assert.equal(noRadarStatus.waveSurvival.intelUnlocked, false);
    assert.equal(noRadarStatus.waveSurvival.compositionPreview, null, 'never leaks preview without radar');
    assert.equal(
      noRadarTac.waveSurvival.compositionPreview,
      null,
      'tactical snapshot never leaks preview without radar'
    );

    // Radar under construction (buildProgress < 1.0) MUST NOT leak composition preview
    const yard0 = sim.buildings.find((b) => b.team === 0 && b.type === 'yard');
    assert.ok(placeNearYard(sim, 0, 'power', yard0, { instant: true }));
    assert.ok(placeNearYard(sim, 0, 'droidbay', yard0, { instant: true }));
    const partialRadar = placeNearYard(sim, 0, 'radar', yard0, { instant: false });
    assert.ok(partialRadar);
    partialRadar.buildProgress = 0.45;
    partialRadar.constructing = true;
    const partialStatus = await call('get_match_status');
    assert.equal(partialStatus.waveSurvival.intelUnlocked, false);
    assert.equal(partialStatus.waveSurvival.compositionPreview, null, 'never leaks before radar completion');

    // Observer (-1) or ignoreFog unlocks compositionPreview even before radar completion
    localTeam = -1;
    observingFlag = true;
    const obsStatus = await call('get_match_status');
    assert.equal(obsStatus.waveSurvival.intelUnlocked, true);
    assert.ok(
      Array.isArray(obsStatus.waveSurvival.compositionPreview) && obsStatus.waveSurvival.compositionPreview.length > 0
    );

    // Replay POV observer (localTeam >= 0, ignoreFog: false) still enforces Team 0's radar gating
    localTeam = 0;
    const povStatus = await call('get_match_status');
    assert.equal(povStatus.waveSurvival.intelUnlocked, false);
    assert.equal(povStatus.waveSurvival.compositionPreview, null);

    // Explicit ignoreFog: true unlocks preview
    ignoreFogFlag = true;
    assert.ok((await call('get_tactical_snapshot')).waveSurvival.compositionPreview.length > 0);
    ignoreFogFlag = false;
    observingFlag = false;

    // Complete radar -> unlocks compositionPreview for Team 0 AND allied co-op Team 1
    partialRadar.buildProgress = 1.0;
    partialRadar.constructing = false;
    const radarStatus = await call('get_match_status');
    assert.equal(radarStatus.waveSurvival.intelUnlocked, true);
    assert.ok(radarStatus.waveSurvival.compositionPreview.length > 0);

    localTeam = 1;
    const allyTac = await call('get_tactical_snapshot');
    assert.equal(allyTac.waveSurvival.intelUnlocked, true);
    assert.deepEqual(allyTac.waveSurvival.compositionPreview, radarStatus.waveSurvival.compositionPreview);
    localTeam = 0;

    // Powered-off radar re-locks compositionPreview
    partialRadar.poweredOff = true;
    assert.equal((await call('get_match_status')).waveSurvival.compositionPreview, null);
    partialRadar.poweredOff = false;

    // Advance into spawning so Wave Director units spawn in fog -> hidden from visibleEnemies until revealed
    while (sim.waveSurvival.phase === 'telegraph') stepTicks(sim, 5);
    stepTicks(sim, 10);
    assert.equal(sim.waveSurvival.phase, 'spawning');
    assert.ok(sim.waveSurvival.waveUnits.size > 0);

    sim.fog.grid.fill(FOG_UNEXPLORED);
    const foggedTac = await call('get_tactical_snapshot');
    assert.equal(foggedTac.visibleEnemies.units.length, 0, 'fogged wave units hidden in visibleEnemies');
    assert.ok(foggedTac.waveSurvival.remainingHostiles > 0);

    sim.fog.grid.fill(FOG_VISIBLE);
    const revealedTac = await call('get_tactical_snapshot');
    assert.ok(revealedTac.visibleEnemies.units.length > 0, 'revealed wave units appear in visibleEnemies');

    // End screen keeps get_match_status registered with final Siege Protocol readout
    sim.surrenderTeam(0);
    sim.surrenderTeam(1);
    assert.equal(sim.gameOver, true);
    bridge.syncMatchState({ phase: 'ended', modalOpen: true });
    const endedStatus = await call('get_match_status');
    assert.equal(endedStatus.gameOver, true);
    assert.equal(endedStatus.gameMode, 'siege_protocol');
    assert.equal(endedStatus.victoryReason, 'siege_defeat');
    assert.equal(endedStatus.localResult, 'defeat');
    assert.equal(endedStatus.waveSurvival.wave, 1);

    bridge.destroy();
  });
});
