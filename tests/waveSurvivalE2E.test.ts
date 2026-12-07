import assert from 'node:assert/strict';
import { describe, test } from 'vite-plus/test';
import { SIM_DT } from '../src/game/config.js';
import { FOG_UNEXPLORED, FOG_VISIBLE } from '../src/game/fogOfWar.js';
import { generateMap } from '../src/game/mapGen.js';
import { PlaybackController, REPLAY_SIM_VERSION, ReplayManager } from '../src/game/replayManager.js';
import { ReplayEventTracker, buildReplaySummary } from '../src/game/replaySession.js';
import { Simulation } from '../src/game/simulation.js';
import {
  asNetSim,
  asReplaySim,
  asSimMap,
  assertEndedWebMcpStatus,
  assertNoNaNsInModeSim,
  assertWebMcpModeIsolation,
  buildReplayHeaderTeams,
  checkpointHash,
  createNetSimFromMatchStart,
  getWaveSurvival,
  makeFogToggleWebMcp,
  makeGuestOnlineWebMcp,
  makeModeP2PMesh,
  makeSiegeSlots,
  placeBuildingNearTeam,
  wireAndLaunchTwoPeerMatch,
} from './modeBatchHelpers.js';
import { deepClone, stepTicks } from './testModeHelpers.js';

const ALL_E2E_MAPS = ['bastion_caldera', 'spire_causeway', 'deadlock_precinct', 'quadrant_megaplex'] as const;

interface WaveMcpReadout {
  wave: number;
  phase: string;
  timeToNextWave: number;
  activeEvent: string | null;
  activePortals: unknown[];
  intelUnlocked: boolean;
  compositionPreview: unknown[] | null;
  remainingHostiles: number;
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
        const sim = new Simulation(asSimMap(map), {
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
          if (t % 400 === 0) assertNoNaNsInModeSim(sim, `${mapId}-${playerCount}P-undefended@${t}`);
        }

        assertNoNaNsInModeSim(sim, `${mapId}-${playerCount}P-undefended-end`);
        assert.equal(sim.gameOver, true, `${mapId} ${playerCount}P undefended reaches gameOver cleanly`);
        assert.equal(sim.victoryReason, 'siege_defeat');
        for (let i = 0; i < playerCount; i++) {
          assert.equal(sim.teams[i].defeated, true, `defender ${i} defeated`);
        }
        assert.equal(sim.teams[playerCount].defeated, false, 'wave director survives');
        const ws = getWaveSurvival(sim);
        assert.ok(ws.wave >= 1 && ws.wave <= 5, `lost under early waves`);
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
  ] as const) {
    test(`AI-defended ${playerCount}P base survives early waves and triggers mid-match events without NaNs on ${mapId}`, () => {
      const seed = 4189 + playerCount * 31;
      const map = generateMap(mapId, seed, { players: Math.max(2, playerCount) });
      const sim = new Simulation(asSimMap(map), {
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
      const ws = getWaveSurvival(sim);

      const maxTicks = 17000;
      for (let t = 0; t < maxTicks && !sim.gameOver; t++) {
        sim.step(SIM_DT);
        if (t % 1000 === 0) {
          assertNoNaNsInModeSim(sim, `${mapId}-${playerCount}P-ai@${t}`);
        }
        if (ws.wavesCleared >= 2 && ws.eventHistory.length >= 1) {
          break;
        }
      }

      assertNoNaNsInModeSim(sim, `${mapId}-${playerCount}P-ai-end`);
      assert.equal(sim.gameOver, false, `${mapId} ${playerCount}P AI base survives early waves`);
      assert.ok(ws.wavesCleared >= 2, `${mapId} ${playerCount}P cleared >= 2 waves (got ${ws.wavesCleared})`);
      assert.ok(
        ws.eventHistory.length >= 1,
        `${mapId} ${playerCount}P triggered mid-match events (got ${ws.eventHistory.length})`
      );
    });
  }

  // =========================================================================
  // 3. Boss Wave Escalation & Nightmare Outscaling Soak
  // =========================================================================

  test('AI-defended base fights Wave 10 Boss Leviathan escalation and falls cleanly when outscaled on Nightmare', () => {
    const seed = 6189;
    const map = generateMap('bastion_caldera', seed, { players: 2 });
    const sim = new Simulation(asSimMap(map), {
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
    const ws = getWaveSurvival(sim);

    // Phase A: Let AI build a fortified base and survive Wave 1 + mid-match event naturally
    for (let t = 0; t < 12000 && !sim.gameOver; t++) {
      sim.step(SIM_DT);
      if (t % 1000 === 0) assertNoNaNsInModeSim(sim, `boss-soak-early@${t}`);
      if (ws.wavesCleared >= 1 && ws.phase === 'lull') {
        break;
      }
    }
    assert.equal(sim.gameOver, false, 'AI base survives Wave 1 on Bastion Caldera');
    assert.ok(ws.wavesCleared >= 1, 'at least Wave 1 cleared before boss escalation');

    // Phase B: Escalate into Wave 10 Boss (Leviathan) and verify boss spawning, combat & zero deadlocks
    ws.wave = 9;
    ws.nextEventWave = 10;
    ws._enterLull(0.05);

    let sawBossWave = false;
    let sawBossUnit = false;
    for (let t = 0; t < 5000 && !sim.gameOver; t++) {
      sim.step(SIM_DT);
      if (ws.wave >= 10 && ws.isBossWave) {
        sawBossWave = true;
      }
      if (sim.units.some((u) => u && u.hp > 0 && sim.teams[u.team]?.isWaveDirector && u.type === 'leviathan')) {
        sawBossUnit = true;
      }
      if (t % 500 === 0) assertNoNaNsInModeSim(sim, `boss-soak-w10@${t}`);
      if (sawBossUnit && ws.phase === 'active' && t > 1400) break;
    }
    assert.ok(sawBossWave, 'reached Wave 10 Boss phase');
    assert.ok(sawBossUnit, 'Leviathan boss unit spawned cleanly');
    assertNoNaNsInModeSim(sim, 'boss-soak-w10-end');

    // Phase C: Escalate to Overdrive Wave 25 on Nightmare until AI base falls cleanly when outscaled
    if (!sim.gameOver) {
      ws.wave = 24;
      ws._enterLull(0.05);
      for (let t = 0; t < 12000 && !sim.gameOver; t++) {
        sim.step(SIM_DT);
        if (t % 500 === 0) assertNoNaNsInModeSim(sim, `boss-soak-outscale@${t}`);
      }
    }

    assertNoNaNsInModeSim(sim, 'boss-soak-final');
    assert.equal(sim.gameOver, true, 'AI base eventually falls when outscaled by Nightmare Overdrive');
    assert.equal(sim.victoryReason, 'siege_defeat');
    assert.equal(sim.teams[0].defeated, true);
  });

  // =========================================================================
  // 4. Mid-Match Save/Load + Replay v2 Seek + P2P Co-op Sync E2E
  // =========================================================================

  test('mid-match Save/Load, Replay v2 seek, and P2P co-op snapshot sync preserve deterministic state on bastion_caldera', async () => {
    const siegeConfig = {
      variant: 'holdout_15' as const,
      difficulty: 'hard' as const,
      defeatRule: 'essential' as const,
      graceSec: 2,
    };
    const mesh = makeModeP2PMesh('HostAlpha', 'GuestBeta', 'SIEGE-E2E');
    const { hostNet } = mesh;

    hostNet.lobbyState = hostNet._buildInitialLobbyState({
      mapId: 'bastion_caldera',
      playerCount: 2,
      gameMode: 'siege_protocol',
      siegeConfig,
    });
    mesh.connectGuest();

    const {
      hostSim: activeHost,
      guestSim: activeGuest,
      hostMatchStart: activeStart,
    } = wireAndLaunchTwoPeerMatch(mesh, 'bastion_caldera', { players: 2 });
    const hostWs = getWaveSurvival(activeHost);
    const guestWs = getWaveSurvival(activeGuest);

    const recorder = new ReplayManager();
    const tracker = new ReplayEventTracker();
    recorder.startRecording({
      simVersion: REPLAY_SIM_VERSION,
      mapId: 'bastion_caldera',
      seed: activeHost.seed,
      dayNightEnabled: false,
      weatherEnabled: false,
      matchConfig: {
        ...(activeStart.matchConfig as Record<string, unknown>),
        mapId: 'bastion_caldera',
        seed: activeHost.seed,
      },
      teams: buildReplayHeaderTeams(activeHost),
    });
    recorder.recordCheckpoint(0, checkpointHash(activeHost));

    const yard0 = activeHost.buildings.find((b) => b.team === 0 && b.type === 'yard');
    assert.ok(yard0);

    const advanceAndRecord = (ticks: number): void => {
      for (let i = 0; i < ticks; i++) {
        activeHost.step(SIM_DT);
        for (const ev of tracker.collect(activeHost)) {
          recorder.recordEvent(ev);
        }
        recorder.advanceTick(activeHost.tick);
        if (activeHost.tick % 300 === 0) {
          recorder.recordCheckpoint(activeHost.tick, checkpointHash(activeHost));
        }
      }
    };

    // Advance into Wave 1 spawning (~35s = 700 ticks) and issue a mid-match command
    advanceAndRecord(5);
    const buildPayload: Record<string, unknown> = { type: 'power', tx: yard0.tx - 4, tz: yard0.tz - 1 };
    assert.equal(activeHost.executeNetCommand(0, 'placeBuilding', buildPayload), true);
    recorder.recordCommand(activeHost.tick, 0, 'placeBuilding', buildPayload);

    advanceAndRecord(695);
    assert.equal(hostWs.phase, 'spawning');
    assert.ok(hostWs.waveUnits.size > 0);

    // Trigger an orbital supply drop event and sync full + delta P2P snapshots
    assert.equal(hostWs.triggerWaveEvent('orbital_supply_drop'), true);
    hostNet.broadcastSnapshot(asNetSim(activeHost), { force: true, now: 1000 });
    assert.equal(activeGuest.gameMode, 'siege_protocol');
    assert.equal(guestWs.wave, hostWs.wave);
    assert.equal(guestWs.activeEvent, 'orbital_supply_drop');

    // Mid-match Save/Load parity
    const saved = deepClone(activeHost.serializeState());
    const restoredSim = new Simulation(asSimMap(generateMap('bastion_caldera', activeHost.seed, { players: 2 })), {
      enableAI: false,
      seed: activeHost.seed,
      dayNightEnabled: false,
      weatherEnabled: false,
    });
    assert.equal(restoredSim.restoreState(saved), true);
    assert.equal(checkpointHash(restoredSim), checkpointHash(activeHost));

    advanceAndRecord(200);
    stepTicks(restoredSim, 200);
    assert.equal(checkpointHash(restoredSim), checkpointHash(activeHost));
    assert.deepEqual(getWaveSurvival(restoredSim).getSnapshot(), hostWs.getSnapshot());

    // Delta snapshot sync after advancement + guest WebMCP readout parity
    hostNet.broadcastSnapshot(asNetSim(activeHost), { force: true, now: 2000 });
    assert.equal(activeGuest.tick, activeHost.tick);
    assert.deepEqual(guestWs.getSnapshot().wave, hostWs.getSnapshot().wave);
    assert.deepEqual(guestWs.getSnapshot().phase, hostWs.getSnapshot().phase);

    const guestMcp = makeGuestOnlineWebMcp(activeGuest, { localTeam: 1, lastSnapshotAt: 2000, rttMs: 14, now: 2100 });
    const gStatus = await guestMcp.call('get_match_status');
    const gTac = await guestMcp.call('get_tactical_snapshot');
    const gStatusWs = gStatus.waveSurvival as WaveMcpReadout;
    const gTacWs = gTac.waveSurvival as WaveMcpReadout;
    assert.equal(gStatus.gameMode, 'siege_protocol');
    assert.equal(gStatus.mode, 'multiplayer');
    assert.equal(gStatusWs.wave, hostWs.wave);
    assert.equal(gStatusWs.activeEvent, 'orbital_supply_drop');
    assert.equal(gStatusWs.compositionPreview, null, 'guest without radar sees null preview');
    assert.equal((gTac.match as Record<string, unknown>).gameMode, 'siege_protocol');
    assert.equal(gTacWs.wave, hostWs.wave);
    assert.equal(gTacWs.compositionPreview, null, 'guest tactical snapshot gates preview');
    guestMcp.bridge.destroy();

    // Replay v2 export/import & seek backward/forward
    const rawReplay = recorder.stopRecording(activeHost.tick, buildReplaySummary(activeHost));
    const imported = await recorder.importReplayData(await recorder.exportReplayBytes(rawReplay));
    const mismatches: unknown[] = [];
    const pbSim = createNetSimFromMatchStart(activeStart, 'bastion_caldera', { isGuest: false, players: 2 });
    const pb = new PlaybackController(imported, {
      sim: asReplaySim(pbSim),
      speed: 4,
      onCheckpointMismatch: (info) => mismatches.push(info),
    });

    pb.seekToTick(700);
    pb.seekToTick(120);
    pb.seekToTick(700);
    assert.deepEqual(mismatches, [], 'zero checkpoint mismatches across Replay v2 backward/forward seeks');
    assert.equal(getWaveSurvival(pb.sim as unknown as Simulation).wave, 1);
  });

  // =========================================================================
  // 5. WebMCP Readouts & Strict FoW/Radar Gating E2E
  // =========================================================================

  test('WebMCP get_match_status & get_tactical_snapshot expose gated Siege Protocol readouts without Skirmish regressions', async () => {
    // 5a. Skirmish schema remains 100% intact when gameMode !== 'siege_protocol'
    await assertWebMcpModeIsolation('waveSurvival', ['skirmish']);

    // 5b. Siege Protocol 2P Co-op: strict Radar Recon & FoW gating across grace -> telegraph -> spawning
    const seed = 8189;
    const sim = new Simulation(asSimMap(generateMap('bastion_caldera', seed, { players: 2 })), {
      enableAI: false,
      seed,
      dayNightEnabled: false,
      weatherEnabled: false,
      gameMode: 'siege_protocol',
      siegeConfig: {
        variant: 'holdout_15',
        difficulty: 'standard',
        defeatRule: 'essential',
        graceSec: 2,
      },
      slots: makeSiegeSlots(2, { isHuman: true }),
    });
    const simWs = getWaveSurvival(sim);

    const { bridge, call, state: mcpState } = makeFogToggleWebMcp(sim);
    const getWs = (res: Record<string, unknown>): WaveMcpReadout => res.waveSurvival as WaveMcpReadout;

    // During grace: waveSurvival present, compositionPreview is null
    const graceStatus = await call('get_match_status');
    const graceTac = await call('get_tactical_snapshot');
    const graceWs = getWs(graceStatus);
    assert.equal(graceStatus.gameMode, 'siege_protocol');
    assert.equal((graceTac.match as Record<string, unknown>).gameMode, 'siege_protocol');
    assert.equal(graceWs.wave, 0);
    assert.equal(graceWs.phase, 'grace');
    assert.ok(graceWs.timeToNextWave > 0);
    assert.equal(graceWs.compositionPreview, null);
    assert.equal(getWs(graceTac).compositionPreview, null);

    // Advance into telegraph (Wave 1) with NO radar
    stepTicks(sim, 45);
    assert.equal(simWs.phase, 'telegraph');
    assert.equal(simWs.wave, 1);

    const noRadarWs = getWs(await call('get_match_status'));
    const noRadarTacWs = getWs(await call('get_tactical_snapshot'));
    assert.equal(noRadarWs.wave, 1);
    assert.equal(noRadarWs.phase, 'telegraph');
    assert.ok(noRadarWs.activePortals.length >= 1);
    assert.equal(noRadarWs.intelUnlocked, false);
    assert.equal(noRadarWs.compositionPreview, null, 'never leaks preview without radar');
    assert.equal(noRadarTacWs.compositionPreview, null, 'tactical snapshot never leaks preview without radar');

    // Radar under construction (buildProgress < 1.0) MUST NOT leak composition preview
    const yard0 = sim.buildings.find((b) => b.team === 0 && b.type === 'yard');
    assert.ok(yard0);
    assert.ok(placeBuildingNearTeam(sim, 0, 'power', { free: true, instant: true }, yard0));
    assert.ok(placeBuildingNearTeam(sim, 0, 'droidbay', { free: true, instant: true }, yard0));
    const partialRadar = placeBuildingNearTeam(sim, 0, 'radar', { free: true, instant: false }, yard0);
    assert.ok(partialRadar);
    partialRadar.buildProgress = 0.45;
    partialRadar.constructing = true;
    const partialWs = getWs(await call('get_match_status'));
    assert.equal(partialWs.intelUnlocked, false);
    assert.equal(partialWs.compositionPreview, null, 'never leaks before radar completion');

    // Observer (-1) or ignoreFog unlocks compositionPreview even before radar completion
    mcpState.localTeam = -1;
    mcpState.observing = true;
    const obsWs = getWs(await call('get_match_status'));
    assert.equal(obsWs.intelUnlocked, true);
    assert.ok(Array.isArray(obsWs.compositionPreview) && obsWs.compositionPreview.length > 0);

    // Replay POV observer (localTeam >= 0, ignoreFog: false) still enforces Team 0's radar gating
    mcpState.localTeam = 0;
    const povWs = getWs(await call('get_match_status'));
    assert.equal(povWs.intelUnlocked, false);
    assert.equal(povWs.compositionPreview, null);

    // Explicit ignoreFog: true unlocks preview
    mcpState.ignoreFog = true;
    assert.ok((getWs(await call('get_tactical_snapshot')).compositionPreview?.length ?? 0) > 0);
    mcpState.ignoreFog = false;
    mcpState.observing = false;

    // Complete radar -> unlocks compositionPreview for Team 0 AND allied co-op Team 1
    partialRadar.buildProgress = 1.0;
    partialRadar.constructing = false;
    const radarWs = getWs(await call('get_match_status'));
    assert.equal(radarWs.intelUnlocked, true);
    assert.ok((radarWs.compositionPreview?.length ?? 0) > 0);

    mcpState.localTeam = 1;
    const allyTacWs = getWs(await call('get_tactical_snapshot'));
    assert.equal(allyTacWs.intelUnlocked, true);
    assert.deepEqual(allyTacWs.compositionPreview, radarWs.compositionPreview);
    mcpState.localTeam = 0;

    // Powered-off radar re-locks compositionPreview
    partialRadar.poweredOff = true;
    assert.equal(getWs(await call('get_match_status')).compositionPreview, null);
    partialRadar.poweredOff = false;

    // Advance into spawning so Wave Director units spawn in fog -> hidden from visibleEnemies until revealed
    while (simWs.phase === 'telegraph') stepTicks(sim, 5);
    stepTicks(sim, 10);
    assert.equal(simWs.phase, 'spawning');
    assert.ok(simWs.waveUnits.size > 0);

    sim.fog.grid.fill(FOG_UNEXPLORED);
    const foggedTac = await call('get_tactical_snapshot');
    const foggedEnemies = foggedTac.visibleEnemies as { units: unknown[] };
    assert.equal(foggedEnemies.units.length, 0, 'fogged wave units hidden in visibleEnemies');
    assert.ok(getWs(foggedTac).remainingHostiles > 0);

    sim.fog.grid.fill(FOG_VISIBLE);
    const revealedTac = await call('get_tactical_snapshot');
    const revealedEnemies = revealedTac.visibleEnemies as { units: unknown[] };
    assert.ok(revealedEnemies.units.length > 0, 'revealed wave units appear in visibleEnemies');

    // End screen keeps get_match_status registered with final Siege Protocol readout
    sim.surrenderTeam(0);
    sim.surrenderTeam(1);
    assert.equal(sim.gameOver, true);
    const endedStatus = await assertEndedWebMcpStatus(bridge, call, 'siege_protocol', 'defeat');
    assert.equal(endedStatus.victoryReason, 'siege_defeat');
    assert.equal(getWs(endedStatus).wave, 1);

    bridge.destroy();
  });
});
