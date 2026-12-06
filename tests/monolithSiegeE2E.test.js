import { describe, test } from 'vitest';
import assert from 'node:assert/strict';
import { MAP_SIZE, WORLD_SIZE } from '../src/engine/math.js';
import { SIM_DT } from '../src/game/config.js';
import { FOG_EXPLORED, FOG_UNEXPLORED, FOG_VISIBLE } from '../src/game/fogOfWar.js';
import { generateMap } from '../src/game/mapGen.js';
import {
  PlaybackController,
  REPLAY_SIM_VERSION,
  ReplayManager,
  computeSimCheckpointHash,
  resolveMatchWinner,
} from '../src/game/replayManager.js';
import { ReplayEventTracker, buildReplaySummary } from '../src/game/replaySession.js';
import { reconstructFullNetSnapshot } from '../src/game/sim/netCommands.js';
import { Simulation } from '../src/game/simulation.js';
import { NetSession } from '../src/net/netSync.js';
import { WebMcpBridge } from '../src/net/webmcp.js';
import { getMonolithSiegeViewState } from '../src/ui/hud.js';

function clone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function stepTicks(sim, ticks) {
  for (let i = 0; i < ticks; i++) {
    sim.step(SIM_DT);
  }
}

function stepSeconds(sim, seconds) {
  stepTicks(sim, Math.round(seconds / SIM_DT));
}

function makeSlots(defCount, atkCount, difficulty = 'hard') {
  const slots = [];
  const defFactions = ['ironbloom', 'aurelia'];
  const atkFactions = ['glassbone', 'rustborn', 'chitin'];
  for (let i = 0; i < defCount; i++) {
    slots.push({
      slotIndex: slots.length,
      isHuman: false,
      faction: defFactions[i % defFactions.length],
      difficulty,
      siegeRole: 'defender',
      allianceTeam: 1,
    });
  }
  for (let i = 0; i < atkCount; i++) {
    slots.push({
      slotIndex: slots.length,
      isHuman: false,
      faction: atkFactions[i % atkFactions.length],
      difficulty,
      siegeRole: 'attacker',
      allianceTeam: 2,
    });
  }
  return slots;
}

function makeMonolithSim(opts = {}) {
  const seed = opts.seed ?? 19901;
  const mapId = opts.mapId || 'monolith_citadel';
  const slots = opts.slots || makeSlots(1, 1, opts.difficulty ?? 'hard');
  const players = opts.players ?? slots.length;
  const siegeSplit =
    opts.siegeSplit ||
    `${slots.filter((s) => s.siegeRole === 'defender').length}v${slots.filter((s) => s.siegeRole === 'attacker').length}`;
  const map = opts.map || generateMap(mapId, seed, { players, siegeSplit });
  return new Simulation(map, {
    enableAI: opts.enableAI ?? false,
    seed,
    difficulty: opts.difficulty ?? 'hard',
    dayNightEnabled: false,
    weatherEnabled: false,
    gameMode: 'monolith_siege',
    monolithSiegeConfig: {
      siegeDurationSec: 900,
      citadelTier: 'standard',
      defenderResources: 'boosted',
      ...(opts.monolithSiegeConfig || {}),
    },
    slots,
    ...(opts.mutators ? { mutators: opts.mutators } : {}),
    ...(opts.localTeam !== undefined ? { localTeam: opts.localTeam } : {}),
    ...(opts.isNetClient !== undefined ? { isNetClient: opts.isNetClient } : {}),
  });
}

function assertNoNaNsInSim(sim, label) {
  assert.ok(Number.isFinite(sim.time), `${label}: sim.time finite`);
  assert.ok(Number.isFinite(sim.tick), `${label}: sim.tick finite`);
  for (const ts of sim.teams) {
    if (!ts) continue;
    assert.ok(Number.isFinite(ts.credits) && ts.credits >= 0, `${label}: team ${ts.id} credits finite & >= 0`);
    assert.ok(Number.isFinite(ts.alloy) && ts.alloy >= 0, `${label}: team ${ts.id} alloy finite & >= 0`);
    assert.ok(Number.isFinite(ts.powerProduced), `${label}: team ${ts.id} powerProduced finite`);
    assert.ok(Number.isFinite(ts.powerConsumed), `${label}: team ${ts.id} powerConsumed finite`);
  }
  for (const u of sim.units) {
    if (!u) continue;
    assert.ok(
      Number.isFinite(u.x) && Number.isFinite(u.z) && Number.isFinite(u.hp),
      `${label}: unit ${u.id} (${u.type}) finite coords/hp (${u.x}, ${u.z}, ${u.hp})`
    );
    assert.ok(u.x >= 0 && u.x <= WORLD_SIZE && u.z >= 0 && u.z <= WORLD_SIZE, `${label}: unit ${u.id} in world bounds`);
  }
  for (const b of sim.buildings) {
    if (!b) continue;
    assert.ok(
      Number.isFinite(b.x) && Number.isFinite(b.z) && Number.isFinite(b.hp),
      `${label}: building ${b.id} (${b.type}) finite coords/hp (${b.x}, ${b.z}, ${b.hp})`
    );
  }
  for (const p of sim.projectiles) {
    if (!p) continue;
    assert.ok(Number.isFinite(p.x) && Number.isFinite(p.z), `${label}: projectile finite coords`);
  }
  if (sim.monolithSiege) {
    const ms = sim.monolithSiege.getState();
    assert.ok(Number.isFinite(ms.clockRemainingSec) && ms.clockRemainingSec >= 0, `${label}: clock finite`);
    assert.ok(Number.isFinite(ms.elapsedSec) && ms.elapsedSec >= 0, `${label}: elapsedSec finite`);
    assert.ok(Number.isFinite(ms.integrity.totalPct), `${label}: integrity.totalPct finite`);
    assert.ok(Number.isFinite(ms.integrity.outerBaileyPct), `${label}: integrity.outerBaileyPct finite`);
    assert.ok(Number.isFinite(ms.integrity.innerKeepPct), `${label}: integrity.innerKeepPct finite`);
  }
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

function makeP2PMesh(hostCallsign = 'HostCitadel', guestCallsign = 'GuestSieger') {
  let hostNet = null;
  let guestNet = null;
  const hostPeers = new Map([['peer-guest', { peerId: 'peer-guest', callsign: guestCallsign }]]);
  const hostRoom = {
    localPeerId: 'peer-host',
    peers: hostPeers,
    getPeers: () => [...hostPeers.values()],
    getStatus: () => ({ state: 'connected' }),
    getRttMs: () => 18,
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
  hostNet.roomCode = 'MONOLITH-E2E';
  hostNet._peerToSlot.set('peer-host', 0);

  const guestRoom = {
    localPeerId: 'peer-guest',
    peers: new Map(),
    getPeers: () => [{ peerId: 'peer-host', callsign: hostCallsign }],
    getStatus: () => ({ state: 'connected' }),
    getRttMs: () => 18,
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
  guestNet.roomCode = 'MONOLITH-E2E';
  return {
    hostNet,
    guestNet,
    connectGuest() {
      guestNet.room.onPeerJoined({ peerId: 'peer-host' });
    },
  };
}

describe('Monolith Siege E2E Balance Soak, Sync Parity & WebMCP Readouts (#199)', () => {
  // =========================================================================
  // 1. Headless AI vs AI Soak Across Signature Maps & Skirmish Fallback
  // =========================================================================

  test('1v1 & 1v2 AI vs AI soak on monolith_citadel, iron_bastion, and Skirmish fallback stays deterministic with zero NaNs', () => {
    const configs = [
      {
        label: '1v1-monolith_citadel',
        mapId: 'monolith_citadel',
        def: 1,
        atk: 1,
        tier: 'standard',
        seed: 1991,
        ticks: 1200,
      },
      {
        label: '1v2-monolith_citadel',
        mapId: 'monolith_citadel',
        def: 1,
        atk: 2,
        tier: 'fortified',
        seed: 1992,
        ticks: 1200,
      },
      { label: '1v1-iron_bastion', mapId: 'iron_bastion', def: 1, atk: 1, tier: 'standard', seed: 1993, ticks: 1200 },
      { label: '1v2-iron_bastion', mapId: 'iron_bastion', def: 1, atk: 2, tier: 'fortified', seed: 1994, ticks: 1100 },
      {
        label: '1v1-rustbasin-fallback',
        mapId: 'rustbasin',
        def: 1,
        atk: 1,
        tier: 'standard',
        seed: 1995,
        ticks: 1000,
      },
      {
        label: '2v2-quadrant_megaplex-fallback',
        mapId: 'quadrant_megaplex',
        def: 2,
        atk: 2,
        tier: 'standard',
        seed: 1996,
        ticks: 1000,
      },
      {
        label: '1v3-monolith_citadel',
        mapId: 'monolith_citadel',
        def: 1,
        atk: 3,
        tier: 'fortified',
        seed: 1997,
        ticks: 1000,
      },
    ];

    for (const cfg of configs) {
      const slots = makeSlots(cfg.def, cfg.atk, 'brutal');
      const simA = makeMonolithSim({
        mapId: cfg.mapId,
        seed: cfg.seed,
        enableAI: true,
        slots,
        monolithSiegeConfig: { siegeDurationSec: 900, citadelTier: cfg.tier, defenderResources: 'boosted' },
      });
      const simB = makeMonolithSim({
        mapId: cfg.mapId,
        seed: cfg.seed,
        enableAI: true,
        slots,
        monolithSiegeConfig: { siegeDurationSec: 900, citadelTier: cfg.tier, defenderResources: 'boosted' },
      });

      const msInit = simA.monolithSiege.getState();
      assert.equal(msInit.defenderTeams.length, cfg.def, `${cfg.label}: defender team count`);
      assert.equal(msInit.attackerTeams.length, cfg.atk, `${cfg.label}: attacker team count`);
      assert.ok(msInit.integrity.outerBaileyTotal >= 12, `${cfg.label}: outer bailey stamped`);
      assert.ok(msInit.integrity.innerKeepTotal >= 4, `${cfg.label}: inner keep stamped`);

      for (let t = 0; t < cfg.ticks; t++) {
        simA.step(SIM_DT);
        simB.step(SIM_DT);
        if (t % 400 === 0) {
          assertNoNaNsInSim(simA, `${cfg.label}@${t}`);
        }
      }

      assertNoNaNsInSim(simA, `${cfg.label}@end`);
      assert.equal(simA.rng.state, simB.rng.state, `${cfg.label}: deterministic RNG`);
      assert.equal(
        computeSimCheckpointHash(simA),
        computeSimCheckpointHash(simB),
        `${cfg.label}: deterministic checkpoint hash`
      );

      // Both sides actively harvest, expand, and produce forces
      const defHarvested = msInit.defenderTeams.reduce((sum, t) => sum + (simA.stats[t]?.harvested || 0), 0);
      const atkHarvested = msInit.attackerTeams.reduce((sum, t) => sum + (simA.stats[t]?.harvested || 0), 0);
      const atkUnitsBuilt = msInit.attackerTeams.reduce((sum, t) => sum + (simA.stats[t]?.unitsBuilt || 0), 0);
      assert.ok(defHarvested > 10, `${cfg.label}: defenders harvested (${defHarvested})`);
      assert.ok(atkHarvested > 10, `${cfg.label}: attackers harvested (${atkHarvested})`);
      assert.ok(atkUnitsBuilt >= 2, `${cfg.label}: attackers produced forces (${atkUnitsBuilt})`);
    }
  });

  // =========================================================================
  // 2. Victory Paths: Orbital Relief Timeout & Attacker Citadel-Fall
  // =========================================================================

  test('Defender Orbital Relief timeout victory & Attacker Citadel-fall victory resolve cleanly across breach phases', () => {
    // 2a. Orbital Relief timeout victory on monolith_citadel (1v2)
    const reliefSim = makeMonolithSim({
      mapId: 'monolith_citadel',
      seed: 19910,
      enableAI: true,
      slots: makeSlots(1, 2, 'hard'),
      monolithSiegeConfig: { siegeDurationSec: 900, citadelTier: 'standard', defenderResources: 'boosted' },
    });
    stepSeconds(reliefSim, 20);
    const midState = reliefSim.monolithSiege.getState();
    assert.ok(
      Math.abs(midState.clockRemainingSec - 880) <= 0.15,
      `Siege clock ticked down 20s (got ${midState.clockRemainingSec})`
    );
    assert.equal(reliefSim.gameOver, false);

    // Advance clock to final 1.5s and step real 20 Hz simulation across 0:00
    reliefSim.monolithSiege.clockRemainingSec = 1.5;
    stepSeconds(reliefSim, 2.0);
    assert.equal(reliefSim.gameOver, true, 'Orbital Relief timeout ends match');
    assert.equal(reliefSim.victoryReason, 'orbital_relief');
    assert.equal(reliefSim.monolithSiege.isReliefArrived(), true);
    const reliefOutcome = resolveMatchWinner(reliefSim);
    assert.deepEqual(reliefOutcome.winningTeams, [0]);

    // 2b. Attacker Citadel-fall victory across intact -> outer_bailey -> inner_keep -> collapsed
    const fallSim = makeMonolithSim({
      mapId: 'iron_bastion',
      seed: 19911,
      enableAI: false,
      slots: makeSlots(1, 2, 'hard'),
      monolithSiegeConfig: { siegeDurationSec: 1200, citadelTier: 'fortified', defenderResources: 'standard' },
    });
    assert.equal(fallSim.monolithSiege.computeIntegrity().phase, 'intact');

    // Breach Outer Bailey
    const outerIds = fallSim.monolithSiege.outerBaileyBaseline.map((e) => e.id);
    for (let i = 0; i < Math.ceil(outerIds.length * 0.45); i++) {
      const b = fallSim.buildingById.get(outerIds[i]);
      if (b) b.hp = 0;
    }
    fallSim._cleanupDead();
    fallSim.step(SIM_DT);
    assert.equal(fallSim.monolithSiege.computeIntegrity().phase, 'outer_bailey');
    assert.ok(fallSim.monolithSiege.firstOuterBreachAtSec !== null);

    // Breach Inner Keep
    const innerIds = fallSim.monolithSiege.innerKeepBaseline.map((e) => e.id);
    const nonEssentialInner = innerIds.filter((id) => {
      const b = fallSim.buildingById.get(id);
      return b && b.type !== 'yard';
    });
    if (nonEssentialInner.length > 0) {
      const b = fallSim.buildingById.get(nonEssentialInner[0]);
      if (b) b.hp = 0;
    }
    fallSim._cleanupDead();
    fallSim.step(SIM_DT);
    assert.equal(fallSim.monolithSiege.computeIntegrity().phase, 'inner_keep');
    assert.ok(fallSim.monolithSiege.firstInnerBreachAtSec !== null);

    // Destroy all remaining Defender buildings -> Citadel collapses and Attackers win
    for (const b of fallSim.buildings) {
      if (b && b.team === 0 && b.hp > 0) b.hp = 0;
    }
    fallSim._cleanupDead();
    fallSim.step(SIM_DT);
    assert.equal(fallSim.monolithSiege.computeIntegrity().phase, 'collapsed');
    assert.equal(fallSim.gameOver, true);
    assert.equal(fallSim.victoryReason, 'citadel_fallen');
    const fallOutcome = resolveMatchWinner(fallSim);
    assert.deepEqual(fallOutcome.winningTeams, [1, 2]);
  });

  // =========================================================================
  // 3. Save/Load, Replay v2 Seek Determinism & P2P Snapshot Parity
  // =========================================================================

  test('Save/Load, Replay v2 backward/forward seek, and host-authoritative P2P snapshot parity hold in Monolith Siege', async () => {
    const slots = makeSlots(1, 2, 'hard');
    const cfg = { siegeDurationSec: 1200, citadelTier: 'fortified', defenderResources: 'boosted' };

    // 3a. Save / Load round-trip parity (enableAI: false, deterministic save/restore + post-restore ticks)
    const simA = makeMonolithSim({
      mapId: 'monolith_citadel',
      seed: 19920,
      enableAI: false,
      slots,
      monolithSiegeConfig: cfg,
    });
    stepTicks(simA, 600);
    const saved = simA.serializeState();
    const restored = makeMonolithSim({
      mapId: 'monolith_citadel',
      seed: 19920,
      enableAI: false,
      slots,
      monolithSiegeConfig: cfg,
    });
    assert.equal(restored.restoreState(clone(saved)), true);
    assert.equal(restored.gameMode, 'monolith_siege');
    assert.equal(computeSimCheckpointHash(restored), computeSimCheckpointHash(simA));
    stepTicks(simA, 200);
    stepTicks(restored, 200);
    assert.equal(computeSimCheckpointHash(restored), computeSimCheckpointHash(simA));
    assert.deepEqual(restored.monolithSiege.getState(), simA.monolithSiege.getState());
    assertNoNaNsInSim(restored, 'save-restore-end');

    // 3b. Host-authoritative P2P full + delta snapshot parity + Guest WebMCP readout
    const hostSim = makeMonolithSim({
      mapId: 'iron_bastion',
      seed: 19921,
      enableAI: true,
      slots: makeSlots(1, 1, 'hard'),
      monolithSiegeConfig: cfg,
      localTeam: 0,
    });
    const guestSim = makeMonolithSim({
      mapId: 'iron_bastion',
      seed: 19921,
      enableAI: false,
      slots: makeSlots(1, 1, 'hard'),
      monolithSiegeConfig: cfg,
      localTeam: 1,
      isNetClient: true,
    });

    const mesh = makeP2PMesh();
    mesh.connectGuest();
    const guestSync = { seq: 0, lastSnap: null };
    mesh.guestNet.onSnapshot = (snap) => {
      guestSync.seq++;
      guestSync.lastSnap = reconstructFullNetSnapshot(guestSync.lastSnap, snap);
      guestSim.applyNetSnapshot(guestSync.lastSnap, 0);
    };
    mesh.hostNet.broadcastSnapshot(hostSim, { force: true, now: 1000 });
    for (let step = 0; step < 20; step++) {
      stepTicks(hostSim, 20);
      mesh.hostNet.broadcastSnapshot(hostSim, { now: 1000 + (step + 1) * 100 });
    }
    assert.ok(guestSync.seq >= 20);
    const baseSnap = clone(hostSim.packNetSnapshot(0));
    stepTicks(hostSim, 20);
    const deltaSnap = clone(hostSim.packNetSnapshot(0, baseSnap));
    assert.equal(deltaSnap.delta, true);
    const rebuilt = reconstructFullNetSnapshot(baseSnap, deltaSnap);
    assert.equal(guestSim.applyNetSnapshot(rebuilt, 100), true);
    const hostMs = hostSim.monolithSiege.getState();
    const guestMs = guestSim.monolithSiege.getState();
    assert.equal(guestMs.siegeDurationSec, hostMs.siegeDurationSec);
    assert.equal(guestMs.citadelTier, hostMs.citadelTier);
    assert.ok(Math.abs(guestMs.clockRemainingSec - hostMs.clockRemainingSec) <= 0.05);
    assert.deepEqual(guestMs.integrity, hostMs.integrity);
    assertNoNaNsInSim(guestSim, 'p2p-guest-end');

    const guestMcp = makeWebMcpCaller({
      getSim: () => guestSim,
      getLocalTeam: () => 1,
      isOnline: () => true,
      getSessionInfo: () => ({ role: 'guest', lastSnapshotAt: 1000, rttMs: 18 }),
      now: () => 1050,
    });
    guestMcp.bridge.syncMatchState({ inMatch: true, modalOpen: false });
    const gStatus = await guestMcp.call('get_match_status');
    const gTac = await guestMcp.call('get_tactical_snapshot');
    assert.equal(gStatus.mode, 'multiplayer');
    assert.equal(gStatus.gameMode, 'monolith_siege');
    assert.equal(gStatus.monolithSiege.role, 'attacker');
    assert.equal(gStatus.monolithSiege.citadelRevealed, false);
    assert.equal(gStatus.monolithSiege.citadelCenter, null, 'Guest Attacker cannot see unscouted Citadel');
    assert.deepEqual(gTac.monolithSiege, gStatus.monolithSiege);
    guestMcp.bridge.destroy();

    // 3c. Replay v2 recording + compressed export/import + backward/forward seeks
    const recSim = makeMonolithSim({
      mapId: 'monolith_citadel',
      seed: 19922,
      enableAI: true,
      slots,
      monolithSiegeConfig: cfg,
    });
    const rec = new ReplayManager();
    const trk = new ReplayEventTracker();
    rec.startRecording({
      simVersion: REPLAY_SIM_VERSION,
      mapId: 'monolith_citadel',
      seed: 19922,
      dayNightEnabled: false,
      weatherEnabled: false,
      gameMode: 'monolith_siege',
      monolithSiegeConfig: cfg,
      matchConfig: {
        mapId: 'monolith_citadel',
        seed: 19922,
        gameMode: 'monolith_siege',
        monolithSiegeConfig: cfg,
        slots,
      },
      teams: recSim.teams.map((t) => ({
        id: t.id,
        name: t.name,
        faction: t.faction,
        allianceTeam: t.allianceTeam,
        colorIndex: t.colorIndex,
        isHuman: Boolean(t.isHuman),
        difficulty: t.difficulty,
        siegeRole: t.siegeRole,
      })),
    });
    rec.recordCheckpoint(0, computeSimCheckpointHash(recSim));

    for (let t = 0; t < 1200; t++) {
      recSim.step(SIM_DT);
      for (const ev of trk.collect(recSim)) rec.recordEvent(ev);
      rec.advanceTick(recSim.tick);
      if (recSim.tick % 200 === 0) rec.recordCheckpoint(recSim.tick, computeSimCheckpointHash(recSim));
    }

    const rawReplay = rec.stopRecording(recSim.tick, buildReplaySummary(recSim));
    const imported = await rec.importReplayData(await rec.exportReplayBytes(rawReplay));
    const mismatches = [];
    const pbSim = makeMonolithSim({
      mapId: 'monolith_citadel',
      seed: 19922,
      enableAI: true,
      slots,
      monolithSiegeConfig: cfg,
    });
    const pb = new PlaybackController(imported, {
      sim: pbSim,
      speed: 4,
      onCheckpointMismatch: (info) => mismatches.push(info),
    });

    pb.seekToTick(1000);
    pb.seekToTick(400);
    pb.seekToTick(1200);
    assert.deepEqual(mismatches, [], 'zero checkpoint mismatches across Monolith Siege Replay v2 seeks');
    assert.equal(computeSimCheckpointHash(pb.sim), computeSimCheckpointHash(recSim));
    assertNoNaNsInSim(pb.sim, 'replay-seek-end');
  });

  // =========================================================================
  // 4. WebMCP Schema Isolation, HUD Parity & Strict FoW Readouts
  // =========================================================================

  test('WebMCP get_match_status & get_tactical_snapshot expose Monolith Siege readouts with strict FoW and zero cross-mode leakage', async () => {
    // 4a. Skirmish schema untouched
    const skirmishSim = new Simulation(generateMap('rustbasin', 101), { enableAI: false, seed: 101 });
    const skirmishMcp = makeWebMcpCaller({ getSim: () => skirmishSim, getLocalTeam: () => 0 });
    skirmishMcp.bridge.syncMatchState({ inMatch: true, modalOpen: false });
    const skStatus = await skirmishMcp.call('get_match_status');
    const skTac = await skirmishMcp.call('get_tactical_snapshot');
    assert.equal('gameMode' in skStatus, false, 'skirmish get_match_status omits gameMode');
    assert.equal('monolithSiege' in skStatus, false, 'skirmish get_match_status omits monolithSiege');
    assert.equal('gameMode' in skTac.match, false, 'skirmish get_tactical_snapshot.match omits gameMode');
    assert.equal('monolithSiege' in skTac, false, 'skirmish get_tactical_snapshot omits monolithSiege');
    skirmishMcp.bridge.destroy();

    // 4b. Siege Protocol schema untouched
    const siegeSim = new Simulation(generateMap('bastion_caldera', 202, { players: 2 }), {
      enableAI: false,
      seed: 202,
      gameMode: 'siege_protocol',
      siegeConfig: { variant: 'holdout_15', difficulty: 'standard', defeatRule: 'essential', graceSec: 10 },
      slots: [
        { isHuman: true, faction: 'ironbloom', allianceTeam: 1 },
        { isHuman: false, isWaveDirector: true, faction: 'chitin', allianceTeam: 99 },
      ],
    });
    const siegeMcp = makeWebMcpCaller({ getSim: () => siegeSim, getLocalTeam: () => 0 });
    siegeMcp.bridge.syncMatchState({ inMatch: true, modalOpen: false });
    const sgStatus = await siegeMcp.call('get_match_status');
    const sgTac = await siegeMcp.call('get_tactical_snapshot');
    assert.equal(sgStatus.gameMode, 'siege_protocol');
    assert.equal('monolithSiege' in sgStatus, false, 'siege get_match_status omits monolithSiege');
    assert.equal('monolithSiege' in sgTac, false, 'siege get_tactical_snapshot omits monolithSiege');
    siegeMcp.bridge.destroy();

    // 4c. Doomsday Protocol schema untouched
    const doomSim = new Simulation(generateMap('rustbasin', 303, { players: 2 }), {
      enableAI: false,
      seed: 303,
      gameMode: 'superweapon_race',
      superweaponConfig: { economyPace: 'fast', catalystCap: 2, catalystCooldownSec: 45, wonderCountdownSec: 150 },
    });
    const doomMcp = makeWebMcpCaller({ getSim: () => doomSim, getLocalTeam: () => 0 });
    doomMcp.bridge.syncMatchState({ inMatch: true, modalOpen: false });
    const dmStatus = await doomMcp.call('get_match_status');
    const dmTac = await doomMcp.call('get_tactical_snapshot');
    assert.equal(dmStatus.gameMode, 'superweapon_race');
    assert.equal('monolithSiege' in dmStatus, false, 'doomsday get_match_status omits monolithSiege');
    assert.equal('monolithSiege' in dmTac, false, 'doomsday get_tactical_snapshot omits monolithSiege');
    doomMcp.bridge.destroy();

    // 4d. Nomadic Protocol schema untouched
    const nomadSim = new Simulation(generateMap('caravan_wastes', 404, { players: 2 }), {
      enableAI: false,
      seed: 404,
      gameMode: 'nomadic_mcv',
      nomadicConfig: { depletionRate: 'standard', suddenDeathMcv: true, buildingCap: 12 },
    });
    const nomadMcp = makeWebMcpCaller({ getSim: () => nomadSim, getLocalTeam: () => 0 });
    nomadMcp.bridge.syncMatchState({ inMatch: true, modalOpen: false });
    const nmStatus = await nomadMcp.call('get_match_status');
    const nmTac = await nomadMcp.call('get_tactical_snapshot');
    assert.equal(nmStatus.gameMode, 'nomadic_mcv');
    assert.equal('monolithSiege' in nmStatus, false, 'nomadic get_match_status omits monolithSiege');
    assert.equal('monolithSiege' in nmTac, false, 'nomadic get_tactical_snapshot omits monolithSiege');
    nomadMcp.bridge.destroy();

    // 4e. Monolith Siege 1v2 across Defender, Attacker (FoW-gated), Observer (-1), Replay POV, ignoreFog, and Ended
    const slots = [
      { isHuman: true, faction: 'ironbloom', siegeRole: 'defender', allianceTeam: 1 },
      { isHuman: false, faction: 'glassbone', siegeRole: 'attacker', allianceTeam: 2 },
      { isHuman: false, faction: 'rustborn', siegeRole: 'attacker', allianceTeam: 2 },
    ];
    const sim = makeMonolithSim({
      mapId: 'monolith_citadel',
      seed: 19950,
      enableAI: false,
      slots,
      monolithSiegeConfig: { siegeDurationSec: 900, citadelTier: 'fortified', defenderResources: 'abundant' },
    });

    let localTeam = 0;
    let ignoreFog = false;
    let observing = false;
    const { bridge, call } = makeWebMcpCaller({
      getSim: () => sim,
      getLocalTeam: () => localTeam,
      isObserving: () => observing,
      ignoreFog: () => ignoreFog,
    });
    bridge.syncMatchState({ inMatch: true, modalOpen: false });

    // Defender view: full Citadel coordinates & parity with Topbar Siege Clock HUD
    const defStatus = await call('get_match_status');
    const defTac = await call('get_tactical_snapshot');
    const defHud = getMonolithSiegeViewState(sim, 0, false);
    assert.equal(defStatus.gameMode, 'monolith_siege');
    assert.equal(defTac.match.gameMode, 'monolith_siege');
    assert.deepEqual(defTac.monolithSiege, defStatus.monolithSiege);
    assert.equal(defStatus.monolithSiege.role, 'defender');
    assert.equal(defStatus.monolithSiege.siegeDurationSec, 900);
    assert.equal(defStatus.monolithSiege.citadelTier, 'fortified');
    assert.equal(defStatus.monolithSiege.defenderResources, 'abundant');
    assert.equal(defStatus.monolithSiege.breachPhase, 'intact');
    assert.equal(defStatus.monolithSiege.citadelIntegrityPct, defHud.totalPct);
    assert.equal(defStatus.monolithSiege.outerBaileyPct, defHud.outerPct);
    assert.equal(defStatus.monolithSiege.innerKeepPct, defHud.keepPct);
    assert.equal(defStatus.monolithSiege.citadelRevealed, true);
    assert.ok(defStatus.monolithSiege.citadelCenter !== null);
    assert.deepEqual(defStatus.monolithSiege.defenderTeams, [0]);
    assert.deepEqual(defStatus.monolithSiege.attackerTeams, [1, 2]);

    // Attacker (team 1) with unexplored Citadel: citadelCenter strictly masked, integrity % matches HUD
    localTeam = 1;
    sim.teamFogs[1].grid.fill(FOG_UNEXPLORED);
    const atkBlindStatus = await call('get_match_status');
    const atkBlindTac = await call('get_tactical_snapshot');
    const atkHudBlind = getMonolithSiegeViewState(sim, 1, false);
    assert.equal(atkBlindStatus.monolithSiege.role, 'attacker');
    assert.equal(atkBlindStatus.monolithSiege.citadelRevealed, false);
    assert.equal(atkBlindStatus.monolithSiege.citadelCenter, null, 'Unexplored Citadel center never leaks to Attacker');
    assert.equal(atkBlindTac.monolithSiege.citadelCenter, null);
    assert.equal(atkBlindStatus.monolithSiege.citadelIntegrityPct, atkHudBlind.totalPct);
    assert.equal(atkBlindStatus.monolithSiege.outerBaileyPct, atkHudBlind.outerPct);
    assert.equal(atkBlindStatus.monolithSiege.innerKeepPct, atkHudBlind.keepPct);

    // Attacker legitimately explores Citadel center -> revealed cleanly
    const cc = sim.monolithSiege.citadelCenter;
    assert.ok(cc);
    sim.teamFogs[1].grid[cc.tz * MAP_SIZE + cc.tx] = FOG_EXPLORED;
    const atkExploredStatus = await call('get_match_status');
    assert.equal(atkExploredStatus.monolithSiege.citadelRevealed, true);
    assert.equal(atkExploredStatus.monolithSiege.citadelCenter.tx, cc.tx);
    assert.equal(atkExploredStatus.monolithSiege.citadelCenter.tz, cc.tz);

    // Reset team 2 fog to unexplored for Replay POV vs Observer vs ignoreFog checks
    localTeam = 2;
    sim.teamFogs[2].grid.fill(FOG_UNEXPLORED);
    const atk2Blind = await call('get_match_status');
    assert.equal(atk2Blind.monolithSiege.citadelRevealed, false);
    assert.equal(atk2Blind.monolithSiege.citadelCenter, null);

    // Observer (-1) sees full Citadel intel
    localTeam = -1;
    observing = true;
    const obsStatus = await call('get_match_status');
    assert.equal(obsStatus.monolithSiege.role, 'observer');
    assert.equal(obsStatus.monolithSiege.citadelRevealed, true);
    assert.ok(obsStatus.monolithSiege.citadelCenter !== null);

    // Replay POV (localTeam = 2, ignoreFog = false) enforces Attacker FoW strictly
    localTeam = 2;
    const povStatus = await call('get_match_status');
    assert.equal(povStatus.monolithSiege.role, 'attacker');
    assert.equal(povStatus.monolithSiege.citadelRevealed, false);
    assert.equal(povStatus.monolithSiege.citadelCenter, null);

    // ignoreFog = true reveals Citadel center
    ignoreFog = true;
    const unmaskedTac = await call('get_tactical_snapshot');
    assert.equal(unmaskedTac.monolithSiege.citadelRevealed, true);
    assert.ok(unmaskedTac.monolithSiege.citadelCenter !== null);

    // Breach outer bailey + advance clock -> integrity & breachPhase stay synced with HUD
    ignoreFog = false;
    observing = false;
    localTeam = 0;
    const outerIds = sim.monolithSiege.outerBaileyBaseline.map((e) => e.id);
    for (let i = 0; i < Math.ceil(outerIds.length * 0.45); i++) {
      const b = sim.buildingById.get(outerIds[i]);
      if (b) b.hp = 0;
    }
    sim._cleanupDead();
    stepSeconds(sim, 5);
    const breachedStatus = await call('get_match_status');
    const breachedHud = getMonolithSiegeViewState(sim, 0, false);
    assert.equal(breachedStatus.monolithSiege.breachPhase, 'outer_bailey');
    assert.equal(breachedStatus.monolithSiege.outerBaileyPct, breachedHud.outerPct);
    assert.equal(breachedStatus.monolithSiege.citadelIntegrityPct, breachedHud.totalPct);

    // End screen keeps get_match_status registered with final Monolith Siege readout
    sim.monolithSiege.clockRemainingSec = 0.2;
    stepSeconds(sim, 0.5);
    assert.equal(sim.gameOver, true);
    assert.equal(sim.victoryReason, 'orbital_relief');
    bridge.syncMatchState({ phase: 'ended', modalOpen: true });
    const endedStatus = await call('get_match_status');
    assert.equal(endedStatus.gameOver, true);
    assert.equal(endedStatus.gameMode, 'monolith_siege');
    assert.equal(endedStatus.localResult, 'victory');
    assert.equal(endedStatus.monolithSiege.reliefArrived, true);
    assert.equal(endedStatus.monolithSiege.timeRemainingSec, 0);

    // Ensure FOG_VISIBLE constant also remains valid if used for live-vision check
    sim.teamFogs[2].grid[cc.tz * MAP_SIZE + cc.tx] = FOG_VISIBLE;
    localTeam = 2;
    const endedAtkSpot = await call('get_match_status');
    assert.equal(endedAtkSpot.monolithSiege.citadelRevealed, true);
    assert.equal(endedAtkSpot.localResult, 'defeat');

    bridge.destroy();
  });
});
