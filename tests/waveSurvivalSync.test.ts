import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { SIM_DT } from '../src/game/config.js';
import { generateMap } from '../src/game/mapGen.js';
import { PlaybackController, ReplayManager, resolveMatchWinner } from '../src/game/replayManager.js';
import { ReplayEventTracker, buildReplaySummary, handOffSlotToAi } from '../src/game/replaySession.js';
import { reconstructFullNetSnapshot } from '../src/game/sim/netCommands.js';
import { Simulation } from '../src/game/simulation.js';
import { ObserverHud } from '../src/ui/observerHud.js';
import {
  asNetSim,
  asObserverSim,
  asReplaySim,
  asSimMap,
  buildReplayHeaderTeams,
  checkpointHash,
  getWaveSurvival,
  makeMultiPeerMesh,
  makeWaveSurvivalSim,
  placeBuildingNearTeam,
  startModeReplayRecording,
  wireAndLaunchMultiPeerMatch,
  type WaveSimOpts,
} from './modeBatchHelpers.js';
import { createFakeElement, installGlobalFakeDom } from './testDom.js';
import { deepClone, stepTicks } from './testModeHelpers.js';

function makeSiegeSim(opts: WaveSimOpts = {}): Simulation {
  return makeWaveSurvivalSim({
    mapId: opts.mapId || 'quadrant_megaplex',
    seed: opts.seed ?? 4187,
    siegeConfig: {
      variant: 'endless',
      difficulty: 'standard',
      defeatRule: 'essential',
      graceSec: 4,
      ...(opts.siegeConfig || {}),
    },
    ...opts,
  });
}

function assertFullSimBitParity(simA: Simulation, simB: Simulation, label: string): void {
  assert.equal(simA.tick, simB.tick, `${label}: tick`);
  assert.equal(simA.time, simB.time, `${label}: time`);
  assert.equal(simA.rng.state, simB.rng.state, `${label}: main RNG`);
  assert.equal(simA.nextEntityId, simB.nextEntityId, `${label}: nextEntityId`);
  assert.equal(simA.gameOver, simB.gameOver, `${label}: gameOver`);
  assert.equal(simA.winner, simB.winner, `${label}: winner`);
  assert.equal(simA.victoryReason, simB.victoryReason, `${label}: victoryReason`);
  assert.equal(checkpointHash(simA), checkpointHash(simB), `${label}: checkpoint hash`);

  const wsA = getWaveSurvival(simA);
  const wsB = getWaveSurvival(simB);
  assert.equal(wsA.rng.state >>> 0, wsB.rng.state >>> 0, `${label}: wave RNG`);
  assert.deepEqual(wsA.serialize(), wsB.serialize(), `${label}: serialized wave state`);
  assert.deepEqual(wsA.getSnapshot(), wsB.getSnapshot(), `${label}: wave snapshot`);

  assert.equal(simA.units.length, simB.units.length, `${label}: unit count`);
  for (let i = 0; i < simA.units.length; i++) {
    const ua = simA.units[i];
    const ub = simB.units[i];
    assert.equal(ua.id, ub.id, `${label}: unit[${i}].id`);
    assert.equal(ua.hp, ub.hp, `${label}: unit[${i}].hp`);
    assert.equal(ua.x, ub.x, `${label}: unit[${i}].x`);
    assert.equal(ua.z, ub.z, `${label}: unit[${i}].z`);
    assert.equal(ua.cooldown, ub.cooldown, `${label}: unit[${i}].cooldown`);
  }

  assert.equal(simA.buildings.length, simB.buildings.length, `${label}: building count`);
  for (let i = 0; i < simA.buildings.length; i++) {
    const ba = simA.buildings[i];
    const bb = simB.buildings[i];
    assert.equal(ba.id, bb.id, `${label}: building[${i}].id`);
    assert.equal(ba.hp, bb.hp, `${label}: building[${i}].hp`);
    assert.equal(ba.cooldown, bb.cooldown, `${label}: building[${i}].cooldown`);
  }
}

// =========================================================================
// 1. Mid-Wave Save/Load Serialization & 600-Tick Bit-for-Bit Parity
// =========================================================================

test('Issue #187: saving mid-wave during telegraph, spawning, and active steps 600 ticks bit-for-bit identical to uninterrupted run', () => {
  const setupDefenders = (sim: Simulation): void => {
    const yard = sim.buildings.find((b) => b.team === 0 && b.type === 'yard');
    assert.ok(yard, 'defender yard exists');
    placeBuildingNearTeam(sim, 0, 'power', { free: true, instant: true }, yard);
    placeBuildingNearTeam(sim, 0, 'power', { free: true, instant: true }, yard);
    placeBuildingNearTeam(sim, 0, 'radar', { free: true, instant: true }, yard);
    placeBuildingNearTeam(sim, 0, 'turret', { free: true, instant: true }, yard);
    placeBuildingNearTeam(sim, 0, 'obelisk', { free: true, instant: true }, yard);
    sim.spawnUnit(0, 'tank', yard.x + 8, yard.z, 0);
    sim.spawnUnit(0, 'rocket', yard.x + 10, yard.z + 4, 0);
  };

  const simUninterrupted = makeSiegeSim({
    mapId: 'rustbasin',
    seed: 7187,
    siegeConfig: {
      variant: 'holdout_15',
      difficulty: 'hard',
      defeatRule: 'essential',
      graceSec: 2,
    },
  });
  const wsUnint = getWaveSurvival(simUninterrupted);
  setupDefenders(simUninterrupted);

  // Advance until telegraph phase (grace=2s = 40 ticks -> tick 40 enters telegraph)
  stepTicks(simUninterrupted, 45);
  assert.equal(wsUnint.phase, 'telegraph');
  assert.equal(wsUnint.wave, 1);
  const saveTelegraph = deepClone(simUninterrupted.serializeState());

  // Advance into spawning phase (telegraph=30s -> tick 640 enters spawning)
  while (wsUnint.phase === 'telegraph') {
    stepTicks(simUninterrupted, 1);
  }
  stepTicks(simUninterrupted, 40);
  assert.equal(wsUnint.phase, 'spawning');
  assert.ok(wsUnint.subWaves.some((sw) => sw.dispatched));
  assert.ok(wsUnint.subWaves.some((sw) => !sw.dispatched));
  const saveSpawning = deepClone(simUninterrupted.serializeState());

  // Advance into active combat phase (with projectiles/cooldowns/damage)
  while (wsUnint.phase === 'spawning') {
    stepTicks(simUninterrupted, 1);
  }
  stepTicks(simUninterrupted, 80);
  assert.equal(wsUnint.phase, 'active');
  const saveActive = deepClone(simUninterrupted.serializeState());

  const runFromSaveAndVerify = (savedSnap: ReturnType<Simulation['serializeState']>, phaseName: string): void => {
    const restored = new Simulation(asSimMap(generateMap('rustbasin', 7187)), {
      enableAI: false,
      seed: 7187,
      dayNightEnabled: false,
      weatherEnabled: false,
    });
    assert.equal(restored.restoreState(deepClone(savedSnap)), true, `${phaseName}: restoreState succeeds`);
    assert.deepEqual(
      getWaveSurvival(restored).getPortals(),
      getWaveSurvival(makeSiegeSim({ mapId: 'rustbasin', seed: 7187 })).getPortals(),
      `${phaseName}: all Breach Portals restored`
    );

    const ref = makeSiegeSim({
      mapId: 'rustbasin',
      seed: 7187,
      siegeConfig: {
        variant: 'holdout_15',
        difficulty: 'hard',
        defeatRule: 'essential',
        graceSec: 2,
      },
    });
    setupDefenders(ref);
    stepTicks(ref, Number(savedSnap.tick));
    assertFullSimBitParity(restored, ref, `${phaseName} at save tick`);

    stepTicks(restored, 600);
    stepTicks(ref, 600);
    assertFullSimBitParity(restored, ref, `${phaseName} + 600 ticks`);
  };

  runFromSaveAndVerify(saveTelegraph, 'telegraph');
  runFromSaveAndVerify(saveSpawning, 'spawning');
  runFromSaveAndVerify(saveActive, 'active');

  // Backward compatibility: pre-existing Skirmish save without gameMode/siegeConfig loads as skirmish
  const legacy = new Simulation(asSimMap(generateMap('rustbasin', 88)), { enableAI: false, seed: 88 });
  stepTicks(legacy, 20);
  const legacySaved = deepClone(legacy.serializeState()) as Record<string, unknown>;
  delete legacySaved.gameMode;
  delete legacySaved.siegeConfig;
  delete legacySaved.waveSurvival;

  // Restore legacy skirmish save ON TOP of an active Siege Protocol simulation
  assert.equal(simUninterrupted.restoreState(legacySaved as Parameters<Simulation['restoreState']>[0]), true);
  assert.equal(simUninterrupted.gameMode, 'skirmish');
  assert.equal(simUninterrupted.siegeConfig, null);
  assert.equal(simUninterrupted.waveSurvival, null);
});

// =========================================================================
// 2. P2P Co-op Lobby, match_start, Full + Delta Snapshots & AI Takeover
// =========================================================================

test('Issue #187: P2P co-op lobby syncs gameMode & siegeConfig, delta snapshots sync wave state, and mid-match disconnect hands over to allied AI', () => {
  const mesh = makeMultiPeerMesh('HostLead', ['CoopTwo', 'CoopThree'], 'MALF-COOP');
  const { hostNet, guests, connectGuests, disconnectGuest } = mesh;

  hostNet.lobbyState = hostNet._buildInitialLobbyState({
    mapId: 'quadrant_megaplex',
    playerCount: 3,
    gameMode: 'siege_protocol',
    siegeConfig: {
      variant: 'holdout_15',
      difficulty: 'hard',
      defeatRule: 'essential',
      graceSec: 2,
    },
  });
  connectGuests();

  // Lobby state synced to all guests
  for (const g of guests) {
    assert.equal(g.net.lobbyState?.gameMode, 'siege_protocol');
    assert.deepEqual(g.net.lobbyState?.siegeConfig, {
      variant: 'holdout_15',
      difficulty: 'hard',
      defeatRule: 'essential',
      graceSec: 2,
    });
    assert.ok(g.net.lobbyState?.slots.every((s) => s.allianceTeam === 1));
  }

  // Host updates siegeConfig in lobby before launch
  assert.equal(
    hostNet.updateLobbyConfig({
      siegeConfig: {
        variant: 'holdout_20',
        difficulty: 'brutal',
        defeatRule: 'all_buildings',
        graceSec: 2,
      },
    }),
    true
  );
  for (const g of guests) {
    assert.equal(g.net.lobbyState?.siegeConfig?.variant, 'holdout_20');
    assert.equal(g.net.lobbyState?.siegeConfig?.difficulty, 'brutal');
    assert.equal(g.net.lobbyState?.siegeConfig?.defeatRule, 'all_buildings');
  }

  // Launch match -> wire match_start carries gameMode, siegeConfig & allied slots
  const { hostSim: activeHost, guestSims } = wireAndLaunchMultiPeerMatch(mesh, 'quadrant_megaplex', {
    hostEnableAI: true,
  });
  assert.equal(guestSims.size, 2);
  const hostWs = getWaveSurvival(activeHost);
  assert.equal(activeHost.gameMode, 'siege_protocol');
  assert.equal(activeHost.teams.length, 4, '3 co-op defenders + 1 Wave Director');
  assert.equal(activeHost.teams[3].isWaveDirector, true);
  for (const [pid, gSim] of guestSims.entries()) {
    assert.equal(gSim.gameMode, 'siege_protocol', `${pid} gameMode`);
    assert.deepEqual(gSim.siegeConfig, activeHost.siegeConfig, `${pid} siegeConfig`);
    assert.equal(gSim.teams.length, 4, `${pid} teams count`);
    assert.equal(gSim.teams[3].isWaveDirector, true, `${pid} Wave Director`);
    assert.equal(gSim.isAllyTeam(0, 1), true, `${pid} defenders 0 and 1 allied`);
    assert.equal(gSim.isAllyTeam(0, 2), true, `${pid} defenders 0 and 2 allied`);
    assert.equal(gSim.isAllyTeam(0, 3), false, `${pid} defenders hostile to Wave Director`);
  }

  // Host places a radar so composition preview is unlocked for co-op guests
  const yard0 = activeHost.buildings.find((b) => b.team === 0 && b.type === 'yard');
  assert.ok(yard0);
  placeBuildingNearTeam(activeHost, 0, 'power', { free: true, instant: true }, yard0);
  placeBuildingNearTeam(activeHost, 0, 'radar', { free: true, instant: true }, yard0);

  // Advance host into wave 1 spawning & trigger an event, broadcasting full + delta snapshots
  stepTicks(activeHost, 45); // telegraph
  hostNet.broadcastSnapshot(asNetSim(activeHost), { force: true, now: 1000 });
  for (const [, gSim] of guestSims.entries()) {
    assert.deepEqual(getWaveSurvival(gSim).getSnapshot(), hostWs.getSnapshot());
  }

  stepTicks(activeHost, 610); // into spawning / active
  hostWs.triggerWaveEvent('ion_storm');
  const baseFullSnap = deepClone(activeHost.packNetSnapshot(0));
  (baseFullSnap as unknown as Record<string, unknown>).netSeq = 999;
  activeHost.step(SIM_DT);
  const explicitDelta = deepClone(activeHost.packNetSnapshot(0, baseFullSnap));
  (explicitDelta as unknown as Record<string, unknown>).netSeq = 1000;
  const reconstructedExplicit = reconstructFullNetSnapshot(baseFullSnap, explicitDelta) as unknown as Record<
    string,
    unknown
  >;
  assert.equal(reconstructedExplicit.gameMode, 'siege_protocol');
  assert.deepEqual(reconstructedExplicit.siegeConfig, activeHost.siegeConfig);
  assert.ok(reconstructedExplicit.waveSurvival, 'reconstructFullNetSnapshot preserves waveSurvival');

  const prevDeltaCount = hostNet.stats.deltasSent;
  hostNet.broadcastSnapshot(asNetSim(activeHost), { force: true, now: 2000 });
  assert.ok(hostNet.stats.deltasSent > prevDeltaCount, 'delta snapshots sent to acked guests');

  for (const [pid, gSim] of guestSims.entries()) {
    const hSnap = hostWs.getSnapshot();
    const gSnap = getWaveSurvival(gSim).getSnapshot();
    assert.equal(gSnap.wave, hSnap.wave, `${pid} wave`);
    assert.equal(gSnap.phase, hSnap.phase, `${pid} phase`);
    assert.equal(gSnap.phaseTimeLeft, hSnap.phaseTimeLeft, `${pid} countdown`);
    assert.deepEqual(gSnap.activePortals, hSnap.activePortals, `${pid} incoming vectors`);
    assert.equal(gSnap.activeEvent, 'ion_storm', `${pid} active event`);
    assert.equal(gSnap.score, hSnap.score, `${pid} live score`);
    assert.deepEqual(gSnap.compositionPreview, hSnap.compositionPreview, `${pid} composition preview`);
  }

  // Verify mid-match Guest 2 disconnect -> AI takeover as allied defender
  const recorder = new ReplayManager();
  recorder.startRecording({
    mapId: 'quadrant_megaplex',
    seed: activeHost.seed,
    gameMode: 'siege_protocol',
    siegeConfig: activeHost.siegeConfig ?? undefined,
    teams: buildReplayHeaderTeams(activeHost),
  });
  hostNet.onPeerDisconnectedInGame = (slotIdx) => {
    handOffSlotToAi(activeHost, recorder, slotIdx);
  };
  disconnectGuest(1); // CoopThree (slot 2) disconnects
  assert.equal(activeHost.teams[2].isHuman, false);
  assert.equal(activeHost.teams[2].isAI, true);
  assert.equal(Boolean(activeHost.teams[2].isWaveDirector), false);
  assert.equal(activeHost.isAllyTeam(0, 2), true, 'AI takeover defender stays allied with team 0');
  assert.equal(activeHost.isAllyTeam(1, 2), true, 'AI takeover defender stays allied with remaining guest');
  assert.ok(
    activeHost.aiControllers.some((c) => c.team === 2),
    'AIController attached to disconnected co-op defender'
  );

  // Step 40 ticks -> game remains active (not ended by disconnect), remaining guest receives delta with AI takeover
  stepTicks(activeHost, 40);
  assert.equal(activeHost.gameOver, false);
  hostNet.broadcastSnapshot(asNetSim(activeHost), { force: true, now: 3000 });
  const remainingGuestSim = guestSims.get(guests[0].peerId);
  assert.ok(remainingGuestSim);
  assert.equal(remainingGuestSim.teams[2].isHuman, false);
  assert.equal(remainingGuestSim.teams[2].isAI, true);
  assert.equal(remainingGuestSim.isAllyTeam(0, 2), true);

  // Holdout win -> continueSiegeEndless resets host/guest endgame sync cleanly
  hostWs.wavesCleared = 20;
  hostWs.finalWaveCleared = true;
  activeHost._checkVictory();
  assert.equal(activeHost.gameOver, true);
  assert.equal(activeHost.victoryReason, 'siege_holdout');
  hostNet.broadcastSnapshot(asNetSim(activeHost), { force: false, now: 4000 });
  assert.equal(remainingGuestSim.gameOver, true);
  assert.ok(guests[0].net.getMatchEndInfo(), 'guest received match_end');

  assert.equal(activeHost.continueSiegeEndless(), true);
  assert.equal(activeHost.gameOver, false);
  assert.equal(activeHost.siegeConfig?.variant, 'endless');
  hostNet.broadcastSnapshot(asNetSim(activeHost), { force: true, now: 5000 });
  assert.equal(remainingGuestSim.gameOver, false);
  assert.equal(remainingGuestSim.siegeConfig?.variant, 'endless');
  assert.equal(guests[0].net.getMatchEndInfo(), null, 'match_end cleared on endless continuation');
});

// =========================================================================
// 3. Replay v2 Recording, Export/Import, Seek Checkpoints & Observer HUD
// =========================================================================

test('Issue #187: Replay v2 records Siege header, wave_start/boss_spawn/wave_cleared markers, seeks deterministically, and renders Observer scrubber markers', async () => {
  const seed = 5187;
  const siegeConfig = {
    variant: 'endless' as const,
    difficulty: 'standard' as const,
    defeatRule: 'essential' as const,
    graceSec: 1,
  };
  const slots = [
    { isHuman: true, name: 'DefAlpha', faction: 'ironbloom', allianceTeam: 1 },
    { isHuman: true, name: 'DefBravo', faction: 'glassbone', allianceTeam: 1 },
  ];
  const makeMatchSim = (): Simulation =>
    makeSiegeSim({
      mapId: 'rustbasin',
      seed,
      siegeConfig,
      slots,
      localTeam: 0,
    });

  const liveSim = makeMatchSim();
  assert.ok(liveSim.waveSurvival);
  const { recorder, recordTick } = startModeReplayRecording(liveSim, {
    mapId: 'rustbasin',
    seed,
    matchConfig: {
      mapId: 'rustbasin',
      seed,
      gameMode: 'siege_protocol',
      siegeConfig,
      slots,
    },
    checkpointInterval: 600,
  });

  const yard = liveSim.buildings.find((b) => b.team === 0 && b.type === 'yard');
  assert.ok(yard);

  for (let tick = 0; tick < 700; tick++) {
    if (tick === 5) {
      const payload: Record<string, unknown> = { type: 'power', tx: yard.tx - 4, tz: yard.tz - 1 };
      assert.equal(liveSim.executeNetCommand(0, 'placeBuilding', payload), true);
      recorder.recordCommand(tick, 0, 'placeBuilding', payload);
    }
    if (tick === 650) {
      // Guest disconnects mid-wave -> AI takeover recorded on exact tick
      assert.equal(handOffSlotToAi(liveSim, recorder, 1), true);
    }
    liveSim.step(SIM_DT);
    recordTick(tick + 1);
  }

  // Advance until Wave 1 finishes spawning (enters active) so killing all hostiles clears Wave 1
  while (liveSim.waveSurvival.phase !== 'active' && liveSim.tick < 1200) {
    liveSim.step(SIM_DT);
    recordTick(liveSim.tick);
  }
  assert.equal(liveSim.waveSurvival.wave, 1);
  assert.equal(liveSim.waveSurvival.phase, 'active');
  for (const u of liveSim.units) {
    if (u && liveSim.teams[u.team]?.isWaveDirector && u.hp > 0) {
      liveSim.damageUnit(u, u.hp + 9999, { team: 0, kind: 'unit' });
    }
  }
  liveSim.step(SIM_DT);
  recordTick(liveSim.tick);
  assert.equal(liveSim.waveSurvival.wavesCleared, 1, 'wave 1 cleared after all hostiles eliminated');

  // Also test boss_spawn detection via ReplayEventTracker on a Boss Wave (Wave 10)
  const bossTracker = new ReplayEventTracker();
  const bossSim = makeSiegeSim({
    mapId: 'rustbasin',
    seed: 9187,
    siegeConfig: { variant: 'endless', difficulty: 'standard', graceSec: 1 },
  });
  const bossWs = getWaveSurvival(bossSim);
  bossWs.wave = 9;
  bossWs._enterLull(0.05);
  const collectedBossEvents: ReturnType<ReplayEventTracker['collect']> = [];
  for (let t = 0; t < 55 * 20; t++) {
    bossSim.step(SIM_DT);
    for (const ev of bossTracker.collect(bossSim)) {
      collectedBossEvents.push(ev);
    }
  }
  assert.ok(
    collectedBossEvents.some((e) => e.type === 'wave_start' && (e.label ?? '').includes('WAVE 10')),
    'ReplayEventTracker emits wave_start for wave 10'
  );
  assert.ok(
    collectedBossEvents.some((e) => e.type === 'boss_spawn' && (e.label ?? '').includes('LEVIATHAN')),
    'ReplayEventTracker emits boss_spawn when Leviathan spawns'
  );

  const summary = buildReplaySummary(liveSim);
  const rawReplay = recorder.stopRecording(liveSim.tick, summary);

  assert.equal(rawReplay.header.matchConfig?.gameMode, 'siege_protocol');
  assert.deepEqual(rawReplay.header.matchConfig?.siegeConfig, {
    variant: 'endless',
    difficulty: 'standard',
    defeatRule: 'essential',
    graceSec: 1,
  });
  const rawEvents = rawReplay.summary?.events ?? [];
  assert.ok(
    rawEvents.some((e) => e.type === 'wave_start'),
    'recorded summary contains wave_start marker'
  );
  assert.ok(
    rawEvents.some((e) => e.type === 'wave_cleared'),
    'recorded summary contains wave_cleared marker'
  );

  // Export -> gzip -> import round-trip
  const bytes = await recorder.exportReplayBytes(rawReplay);
  const imported = await recorder.importReplayData(bytes);
  assert.equal(imported.header.matchConfig?.gameMode, 'siege_protocol');
  assert.deepEqual(imported.header.matchConfig?.siegeConfig, rawReplay.header.matchConfig?.siegeConfig);

  // PlaybackController parity + keyframe seek backward & forward
  const mismatches: unknown[] = [];
  const pbSim = makeMatchSim();
  const pb = new PlaybackController(imported, {
    sim: asReplaySim(pbSim),
    speed: 4,
    onCheckpointMismatch: (info) => mismatches.push(info),
  });
  const activePbSim = pb.sim as unknown as Simulation;
  const activePbWs = getWaveSurvival(activePbSim);

  // Seek to 700 (note: commands/checkpoints match up to tick 700 before the synthetic test damageUnit)
  pb.seekToTick(700);
  assert.deepEqual(mismatches, [], 'zero checkpoint mismatches on forward seek');
  const hashAt700 = checkpointHash(activePbSim);
  const waveAt700 = deepClone(activePbWs.getSnapshot());
  assert.equal(activePbSim.teams[1].isHuman, false, 'recorded aiTakeover replayed at tick 650');

  // Rewind to tick 120, then seek forward to 700 again
  pb.seekToTick(120);
  assert.equal(pb.currentTick, 120);
  assert.equal(activePbSim.teams[1].isHuman, true, 'team 1 is still human before tick 650 takeover');
  pb.seekToTick(700);
  assert.equal(checkpointHash(activePbSim), hashAt700, 'rewind + re-seek produces identical checkpoint hash');
  assert.deepEqual(activePbWs.getSnapshot(), waveAt700, 'rewind + re-seek produces identical wave state');
  assert.deepEqual(mismatches, []);

  // ObserverHud briefing card & scrubber markers
  const dom = installGlobalFakeDom();
  try {
    const root = createFakeElement('div', 'observer-hud-root');
    const briefing = createFakeElement('div', 'replay-briefing-overlay');
    const seeks: number[] = [];
    const hud = new ObserverHud(root as unknown as HTMLElement, briefing as unknown as HTMLElement, {
      onSeekTick: (t: number) => seeks.push(t),
    });

    // Include wave_start, boss_spawn, and wave_cleared in the scrubber event list
    const scrubberEvents = [
      ...(imported.summary?.events ?? []),
      ...collectedBossEvents.filter((e) => e.type === 'boss_spawn'),
    ];
    hud.showBriefingCard(imported, { onWatch() {}, onLobby() {} });
    assert.match(briefing.children[0].children[2].textContent, /SIEGE PROTOCOL/);

    hud.enter('replay', 'observer');
    hud.update(asObserverSim(activePbSim), pb.getState(), scrubberEvents);

    const bottomBar = root.children[2];
    const timelineRow = bottomBar.children[1];
    const trackWrap = timelineRow.children[0];
    const markersEl = trackWrap.children[0];
    const markerClasses = markersEl.children.map((m) => m.className);
    assert.ok(
      markerClasses.some((c) => c.includes('is-wave_start')),
      'Observer scrubber renders wave_start marker'
    );
    assert.ok(
      markerClasses.some((c) => c.includes('is-boss_spawn')),
      'Observer scrubber renders boss_spawn marker'
    );
    assert.ok(
      markerClasses.some((c) => c.includes('is-wave_cleared')),
      'Observer scrubber renders wave_cleared marker'
    );

    const bossMarker = markersEl.children.find((m) => m.className.includes('is-boss_spawn'));
    assert.ok(bossMarker);
    bossMarker.click();
    assert.equal(seeks.length, 1);
    const bossEv = scrubberEvents.find((e) => e.type === 'boss_spawn');
    assert.ok(bossEv);
    assert.equal(seeks[0], bossEv.tick);

    // Check resolveMatchWinner on Siege victory
    const winSim = {
      gameOver: true,
      winner: 0,
      winningTeam: 0,
      winningAlliance: 1,
      victoryReason: 'siege_holdout',
      teams: [
        { id: 0, allianceTeam: 1, defeated: false },
        { id: 1, allianceTeam: 1, defeated: false },
        { id: 2, allianceTeam: 99, defeated: false },
      ],
    } as unknown as Parameters<typeof resolveMatchWinner>[0];
    assert.deepEqual(resolveMatchWinner(winSim), { winner: 1, winningTeams: [0, 1] });
  } finally {
    dom.restore();
  }
});
