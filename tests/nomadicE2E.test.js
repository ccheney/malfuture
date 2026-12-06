import { describe, test } from 'vitest';
import assert from 'node:assert/strict';
import { MAP_SIZE, TILE_SIZE, WORLD_SIZE } from '../src/engine/math.js';
import { BUILDINGS, SIM_DT } from '../src/game/config.js';
import { FOG_EXPLORED, FOG_UNEXPLORED, FOG_VISIBLE } from '../src/game/fogOfWar.js';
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
  }
  for (const b of sim.buildings) {
    if (!b) continue;
    assert.ok(
      Number.isFinite(b.x) && Number.isFinite(b.z) && Number.isFinite(b.hp),
      `${label}: building ${b.id} (${b.type}) finite coords/hp (${b.x}, ${b.z}, ${b.hp})`
    );
  }
  if (sim.nomadic) {
    const ns = sim.nomadic.getState();
    assert.ok(Number.isFinite(ns.elapsedSec), `${label}: nomadic elapsedSec finite`);
    assert.ok(Number.isFinite(ns.totalRelocations), `${label}: nomadic totalRelocations finite`);
    assert.ok(Number.isFinite(ns.director.nextOasisBloomIn), `${label}: nextOasisBloomIn finite`);
    for (const o of ns.activeOases) {
      assert.ok(Number.isFinite(o.x) && Number.isFinite(o.z), `${label}: oasis ${o.id} finite coords`);
    }
  }
}

function makeNomadicSim(opts = {}) {
  const seed = opts.seed ?? 2040;
  const mapId = opts.mapId || 'caravan_wastes';
  const players = opts.players ?? (opts.slots ? opts.slots.length : 2);
  const map = opts.map || generateMap(mapId, seed, { players });
  return new Simulation(map, {
    enableAI: opts.enableAI ?? false,
    seed,
    difficulty: opts.difficulty ?? 'hard',
    dayNightEnabled: false,
    weatherEnabled: false,
    gameMode: 'nomadic_mcv',
    nomadicConfig: {
      depletionRate: 'extreme',
      suddenDeathMcv: true,
      maxYardCount: 1,
      buildingCap: 12,
      packDurationSec: 4.0,
      salvageRefundMult: 0.85,
      ...(opts.nomadicConfig || {}),
    },
    ...(opts.slots ? { slots: opts.slots } : {}),
    ...(opts.mutators ? { mutators: opts.mutators } : {}),
    ...(opts.localTeam !== undefined ? { localTeam: opts.localTeam } : {}),
    ...(opts.isNetClient !== undefined ? { isNetClient: opts.isNetClient } : {}),
  });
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

function makeP2PMesh(hostCallsign = 'HostNomad', guestCallsign = 'GuestNomad') {
  let hostNet = null;
  let guestNet = null;
  const hostPeers = new Map([['peer-guest', { peerId: 'peer-guest', callsign: guestCallsign }]]);
  const hostRoom = {
    localPeerId: 'peer-host',
    peers: hostPeers,
    getPeers: () => [...hostPeers.values()],
    getStatus: () => ({ state: 'connected' }),
    getRttMs: () => 15,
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
  hostNet.roomCode = 'NOMAD-E2E';
  hostNet._peerToSlot.set('peer-host', 0);

  const guestRoom = {
    localPeerId: 'peer-guest',
    peers: new Map(),
    getPeers: () => [{ peerId: 'peer-host', callsign: hostCallsign }],
    getStatus: () => ({ state: 'connected' }),
    getRttMs: () => 15,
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
  guestNet.roomCode = 'NOMAD-E2E';
  return {
    hostNet,
    guestNet,
    connectGuest() {
      guestNet.room.onPeerJoined({ peerId: 'peer-host' });
    },
  };
}

function clearReservesAround(sim, cx, cz, vitrixR = 38, scrapR = 46) {
  const cs = sim.crystalSim;
  const rTiles = Math.ceil(vitrixR / TILE_SIZE);
  const ctx = Math.floor(cx / TILE_SIZE);
  const ctz = Math.floor(cz / TILE_SIZE);
  for (let dz = -rTiles; dz <= rTiles; dz++) {
    const tz = ctz + dz;
    if (tz < 0 || tz >= MAP_SIZE) continue;
    for (let dx = -rTiles; dx <= rTiles; dx++) {
      const tx = ctx + dx;
      if (tx < 0 || tx >= MAP_SIZE) continue;
      const wx = (tx + 0.5) * TILE_SIZE;
      const wz = (tz + 0.5) * TILE_SIZE;
      if (Math.hypot(wx - cx, wz - cz) <= vitrixR) {
        const idx = tz * MAP_SIZE + tx;
        cs.amount[idx] = 0;
        cs.variant[idx] = 0;
      }
    }
  }
  for (const n of sim.map.seepNodes || []) {
    const wx = (n.tx + 0.5) * TILE_SIZE;
    const wz = (n.tz + 0.5) * TILE_SIZE;
    if (Math.hypot(wx - cx, wz - cz) <= vitrixR) {
      n.reserve = 0;
    }
  }
  cs._dirty = true;
  cs.rebuildRenderData();
  for (const sf of sim.scrapFields || []) {
    if (sf && Math.hypot(sf.x - cx, sf.z - cz) <= scrapR) {
      sf.amount = 0;
    }
  }
}

describe('Nomadic Protocol E2E, Multi-Relocation Soak & WebMCP Readouts (#204)', () => {
  // =========================================================================
  // 1. Headless Multi-Relocation Soak (2P & 4P Caravan Wastes + Skirmish Map)
  // =========================================================================

  test('2P AI vs AI soak on caravan_wastes achieves multiple relocations, Oasis Blooms, determinism, and zero NaNs', () => {
    const slots = [
      { slotIndex: 0, isHuman: false, faction: 'ironbloom', difficulty: 'hard', allianceTeam: 1 },
      { slotIndex: 1, isHuman: false, faction: 'rustborn', difficulty: 'hard', allianceTeam: 2 },
    ];
    const simA = makeNomadicSim({
      mapId: 'caravan_wastes',
      players: 2,
      seed: 2041,
      enableAI: true,
      slots,
      nomadicConfig: { depletionRate: 'extreme', suddenDeathMcv: true, buildingCap: 12 },
    });
    const simB = makeNomadicSim({
      mapId: 'caravan_wastes',
      players: 2,
      seed: 2041,
      enableAI: true,
      slots,
      nomadicConfig: { depletionRate: 'extreme', suddenDeathMcv: true, buildingCap: 12 },
    });

    const maxTicks = 11000; // up to 550s (9+ minutes) of simulated Nomadic gameplay
    let sawOasisBloom = false;
    let sawMultiRelocation = false;

    for (let t = 0; t < maxTicks; t++) {
      simA.step(SIM_DT);
      simB.step(SIM_DT);
      if (t % 400 === 0) {
        assertNoNaNsInSim(simA, `2P-caravan@${t}`);
      }
      const st = simA.nomadic.getState();
      if (st.director.oasisBloomsTriggered >= 1) sawOasisBloom = true;
      if (st.totalRelocations >= 2) sawMultiRelocation = true;
      if (simA.gameOver || (sawOasisBloom && sawMultiRelocation && t >= 4000)) {
        break;
      }
    }

    assertNoNaNsInSim(simA, '2P-caravan-end');
    assert.equal(simA.rng.state, simB.rng.state, '2P caravan_wastes soak RNG deterministic');
    assert.equal(computeSimCheckpointHash(simA), computeSimCheckpointHash(simB), '2P checkpoint hashes match');

    const finalState = simA.nomadic.getState();
    assert.ok(
      sawOasisBloom,
      `Expected Migration Director Oasis Bloom (got ${finalState.director.oasisBloomsTriggered})`
    );
    assert.ok(
      finalState.totalRelocations >= 2,
      `Expected >= 2 AI relocations across 2P caravan_wastes soak (got ${finalState.totalRelocations})`
    );
    for (const team of [0, 1]) {
      assert.ok(simA.stats[team].buildingsBuilt >= 2, `Team ${team} built compact base structures`);
      const nonWall = simA.buildings.filter((b) => b.team === team && b.hp > 0 && !BUILDINGS[b.type]?.isWall).length;
      assert.ok(nonWall <= 12, `Team ${team} respects buildingCap=12 (got ${nonWall})`);
    }
  });

  test('4P FFA soak on caravan_wastes runs cleanly with multi-team relocations and zero resource-drought deadlocks', () => {
    const slots = [
      { slotIndex: 0, isHuman: false, faction: 'ironbloom', difficulty: 'hard', allianceTeam: 1 },
      { slotIndex: 1, isHuman: false, faction: 'aurelia', difficulty: 'hard', allianceTeam: 2 },
      { slotIndex: 2, isHuman: false, faction: 'glassbone', difficulty: 'hard', allianceTeam: 3 },
      { slotIndex: 3, isHuman: false, faction: 'rustborn', difficulty: 'hard', allianceTeam: 4 },
    ];
    const sim = makeNomadicSim({
      mapId: 'caravan_wastes',
      players: 4,
      seed: 4042,
      enableAI: true,
      slots,
      nomadicConfig: { depletionRate: 'extreme', suddenDeathMcv: true, buildingCap: 10 },
    });

    const maxTicks = 9600; // 480s = 8 minutes
    for (let t = 0; t < maxTicks && !sim.gameOver; t++) {
      sim.step(SIM_DT);
      if (t % 400 === 0) assertNoNaNsInSim(sim, `4P-caravan@${t}`);
      const st = sim.nomadic.getState();
      if (st.totalRelocations >= 3 && st.director.oasisBloomsTriggered >= 2 && t >= 4200) {
        break;
      }
    }

    assertNoNaNsInSim(sim, '4P-caravan-end');
    const st = sim.nomadic.getState();
    assert.ok(
      st.director.oasisBloomsTriggered >= 1,
      `4P soak triggers Migration Director Oasis Blooms (got ${st.director.oasisBloomsTriggered})`
    );
    assert.ok(st.totalRelocations >= 2, `4P soak achieves multiple caravan relocations (got ${st.totalRelocations})`);
    for (let t = 0; t < 4; t++) {
      assert.ok(sim.stats[t].buildingsBuilt >= 1, `Team ${t} deployed & built in 4P FFA`);
      const nonWall = sim.buildings.filter((b) => b.team === t && b.hp > 0 && !BUILDINGS[b.type]?.isWall).length;
      assert.ok(nonWall <= 10, `Team ${t} respects buildingCap=10`);
    }
  });

  test('Skirmish map compatibility: 2P AI soak on rustbasin completes multi-relocation without deadlocks or NaNs', () => {
    const slots = [
      { slotIndex: 0, isHuman: false, faction: 'aurelia', difficulty: 'hard', allianceTeam: 1 },
      { slotIndex: 1, isHuman: false, faction: 'glassbone', difficulty: 'hard', allianceTeam: 2 },
    ];
    const sim = makeNomadicSim({
      mapId: 'rustbasin',
      players: 2,
      seed: 2043,
      enableAI: true,
      slots,
      nomadicConfig: { depletionRate: 'extreme', suddenDeathMcv: true, buildingCap: 12 },
    });

    const maxTicks = 10000;
    for (let t = 0; t < maxTicks && !sim.gameOver; t++) {
      sim.step(SIM_DT);
      if (t % 400 === 0) assertNoNaNsInSim(sim, `2P-rustbasin@${t}`);
      const st = sim.nomadic.getState();
      if (st.totalRelocations >= 2 && st.director.oasisBloomsTriggered >= 1 && t >= 3600) {
        break;
      }
    }

    assertNoNaNsInSim(sim, '2P-rustbasin-end');
    const st = sim.nomadic.getState();
    assert.ok(
      st.totalRelocations >= 2,
      `Skirmish map rustbasin achieves >= 2 AI relocations in Nomadic Protocol (got ${st.totalRelocations})`
    );
    assert.ok(st.director.oasisBloomsTriggered >= 1, 'Migration Director spawns Oasis Blooms on Skirmish map');
  });

  // =========================================================================
  // 2. Sudden Death MCV Elimination E2E
  // =========================================================================

  test('Sudden Death MCV elimination triggers immediately on losing last Yard/MCV even with surviving structures', () => {
    const slots = [
      { slotIndex: 0, isHuman: true, faction: 'ironbloom', allianceTeam: 1 },
      { slotIndex: 1, isHuman: true, faction: 'aurelia', allianceTeam: 2 },
      { slotIndex: 2, isHuman: true, faction: 'rustborn', allianceTeam: 3 },
    ];
    const sim = makeNomadicSim({
      mapId: 'caravan_wastes',
      players: 3,
      seed: 2044,
      enableAI: false,
      slots,
      nomadicConfig: { suddenDeathMcv: true },
    });

    // Team 0 deploys Yard + builds Refinery + Power, then loses Yard -> immediate Sudden Death elimination
    const mcv0 = sim.units.find((u) => u.team === 0 && u.type === 'mcv');
    const yard0 = sim.deployMcv(0, mcv0.id);
    assert.ok(yard0);
    stepSeconds(sim, 3.0);
    const ref0 = sim.placeBuilding(0, 'refinery', yard0.tx + 4, yard0.tz, { free: true, instant: true });
    assert.ok(ref0);
    assert.equal(sim.teams[0].defeated, false);

    sim.damageBuilding(yard0, yard0.hp + 500);
    sim.step(SIM_DT);
    assert.equal(sim.teams[0].defeated, true, 'Team 0 eliminated immediately when last Yard dies with 0 MCVs');
    assert.equal(sim.nomadic.getState().teamStats[0].suddenDeathEliminated, true);
    assert.equal(sim.gameOver, false, 'Match continues while Teams 1 and 2 remain alive');

    // Team 1 deploys Yard and builds a Power plant, then packs back into an MCV in transit;
    // killing the sole MCV in transit eliminates Team 1 and leaves Team 2 victorious!
    const mcv1 = sim.units.find((u) => u.team === 1 && u.type === 'mcv');
    const yard1 = sim.deployMcv(1, mcv1.id);
    assert.ok(yard1);
    stepSeconds(sim, 3.0);
    assert.ok(sim.placeBuilding(1, 'power', yard1.tx + 4, yard1.tz, { free: true, instant: true }));
    assert.equal(sim.startPackYard(1, yard1.id), true);
    stepSeconds(sim, 4.5);

    const packedMcv1 = sim.units.find((u) => u.team === 1 && u.type === 'mcv' && u.hp > 0);
    assert.ok(packedMcv1, 'Team 1 packed into MCV in transit');
    sim.damageUnit(packedMcv1, packedMcv1.hp + 500);
    sim.step(SIM_DT);

    assert.equal(sim.teams[1].defeated, true, 'Team 1 eliminated immediately when sole transit MCV dies');
    assert.equal(sim.nomadic.getState().teamStats[1].suddenDeathEliminated, true);
    assert.equal(sim.gameOver, true, 'Match ends once only Team 2 remains');
    assert.equal(sim.winningTeam, 2);
  });

  // =========================================================================
  // 3. Save/Load, Replay v2 Seek Determinism & P2P Sync E2E
  // =========================================================================

  test('Save/Load, Replay v2 backward/forward seeks, and P2P snapshot sync preserve Nomadic multi-relocation determinism', async () => {
    const nomadicConfig = {
      depletionRate: 'extreme',
      suddenDeathMcv: true,
      maxYardCount: 1,
      buildingCap: 12,
      packDurationSec: 4.0,
      salvageRefundMult: 0.85,
    };
    const { hostNet, guestNet, connectGuest } = makeP2PMesh('HostCaravan', 'GuestCaravan');
    hostNet.lobbyState = hostNet._buildInitialLobbyState({
      mapId: 'caravan_wastes',
      playerCount: 2,
      gameMode: 'nomadic_mcv',
      nomadicConfig,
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

    // Deploy Team 0 MCV, let it finish, then save/restore mid-pack + Oasis Bloom
    const mcv0 = hostSim.units.find((u) => u.team === 0 && u.type === 'mcv');
    assert.ok(hostSim.executeNetCommand(0, 'deployMcv', { unitIds: [mcv0.id] }));
    stepSeconds(hostSim, 3.0);
    const yard0 = hostSim.buildings.find((b) => b.team === 0 && b.type === 'yard');
    assert.ok(yard0);
    assert.equal(hostSim.executeNetCommand(0, 'packYard', { buildingId: yard0.id }), true);
    stepSeconds(hostSim, 1.5);
    const oasis = hostSim.nomadic.triggerOasisBloom({ tx: 72, tz: 72 });
    assert.ok(oasis);

    const savedSnap = clone(hostSim.serializeState());
    const restoredSim = makeNomadicSim({ mapId: 'caravan_wastes', seed: hostSim.seed, nomadicConfig });
    assert.equal(restoredSim.restoreState(savedSnap), true);
    assert.equal(computeSimCheckpointHash(restoredSim), computeSimCheckpointHash(hostSim));

    // Sync full P2P snapshot and verify guest WebMCP readout mid-pack
    hostNet.broadcastSnapshot(hostSim, { force: true, now: 1000 });
    assert.equal(guestSim.gameMode, 'nomadic_mcv');
    assert.deepEqual(guestSim.nomadic.getState(), hostSim.nomadic.getState());

    const guestMcp = makeWebMcpCaller({
      getSim: () => guestSim,
      getLocalTeam: () => 1,
      isOnline: () => true,
      getSessionInfo: () => ({ role: 'guest', lastSnapshotAt: 1000, rttMs: 15 }),
      now: () => 1050,
    });
    guestMcp.bridge.syncMatchState({ inMatch: true, modalOpen: false });
    const gStatus = await guestMcp.call('get_match_status');
    const gTac = await guestMcp.call('get_tactical_snapshot');

    assert.equal(gStatus.gameMode, 'nomadic_mcv');
    assert.equal(gStatus.mode, 'multiplayer');
    assert.equal(gTac.match.gameMode, 'nomadic_mcv');
    assert.equal(gStatus.nomadic.mcvStatus, 'transit');
    assert.equal(gStatus.nomadic.activeOases.length, 1);
    assert.equal(gStatus.nomadic.visibleEnemyMcvs.length, 0, 'Guest does not see packing host Yard');
    assert.deepEqual(gTac.nomadic, gStatus.nomadic);
    guestMcp.bridge.destroy();

    // Advance both host & restoredSim past pack completion and verify identical hashes + delta P2P sync
    stepSeconds(hostSim, 3.0);
    stepSeconds(restoredSim, 3.0);
    assert.equal(computeSimCheckpointHash(restoredSim), computeSimCheckpointHash(hostSim));
    hostNet.broadcastSnapshot(hostSim, { force: true, now: 2000 });
    assert.equal(guestSim.nomadic.teamRelocations[0], 1);
    assertNoNaNsInSim(hostSim, 'p2p-host-end');
    assertNoNaNsInSim(guestSim, 'p2p-guest-end');

    // Replay v2 recording with AI + natural Oasis Blooms + backward/forward seek parity
    const aiSlots = [
      { isHuman: false, faction: 'ironbloom', difficulty: 'hard', allianceTeam: 1 },
      { isHuman: false, faction: 'rustborn', difficulty: 'hard', allianceTeam: 2 },
    ];
    const recSim = makeNomadicSim({
      mapId: 'caravan_wastes',
      seed: 2049,
      enableAI: true,
      nomadicConfig,
      slots: aiSlots,
    });
    const rec = new ReplayManager();
    const trk = new ReplayEventTracker();
    rec.startRecording({
      simVersion: REPLAY_SIM_VERSION,
      mapId: 'caravan_wastes',
      seed: 2049,
      dayNightEnabled: false,
      weatherEnabled: false,
      gameMode: 'nomadic_mcv',
      nomadicConfig,
      matchConfig: {
        mapId: 'caravan_wastes',
        seed: 2049,
        gameMode: 'nomadic_mcv',
        nomadicConfig,
        slots: aiSlots,
      },
      teams: recSim.teams.map((t) => ({
        id: t.id,
        name: t.name,
        faction: t.faction,
        allianceTeam: t.allianceTeam,
        colorIndex: t.colorIndex,
        isHuman: Boolean(t.isHuman),
        difficulty: t.difficulty,
      })),
    });
    rec.recordCheckpoint(0, computeSimCheckpointHash(recSim));

    for (let t = 0; t < 3200; t++) {
      recSim.step(SIM_DT);
      for (const ev of trk.collect(recSim)) rec.recordEvent(ev);
      rec.advanceTick(recSim.tick);
      if (recSim.tick % 200 === 0) rec.recordCheckpoint(recSim.tick, computeSimCheckpointHash(recSim));
    }

    const rawReplay = rec.stopRecording(recSim.tick, buildReplaySummary(recSim));
    const imported = await rec.importReplayData(await rec.exportReplayBytes(rawReplay));
    const mismatches = [];
    const pbSim = makeNomadicSim({
      mapId: 'caravan_wastes',
      seed: 2049,
      enableAI: true,
      nomadicConfig,
      slots: aiSlots,
    });
    const pb = new PlaybackController(imported, {
      sim: pbSim,
      speed: 4,
      onCheckpointMismatch: (info) => mismatches.push(info),
    });

    pb.seekToTick(2400);
    pb.seekToTick(600);
    pb.seekToTick(3200);
    assert.deepEqual(mismatches, [], 'zero checkpoint mismatches across Nomadic Replay v2 backward/forward seeks');
    assert.equal(computeSimCheckpointHash(pb.sim), computeSimCheckpointHash(recSim));
    assertNoNaNsInSim(pb.sim, 'replay-seek-end');
  });

  // =========================================================================
  // 4. WebMCP Readouts & Strict FoW Gating (Skirmish/Siege/Doomsday Parity)
  // =========================================================================

  test('WebMCP get_match_status & get_tactical_snapshot expose Nomadic readouts with strict FoW and zero cross-mode leakage', async () => {
    // 4a. Skirmish schema untouched
    const skirmishSim = new Simulation(generateMap('rustbasin', 101), { enableAI: false, seed: 101 });
    const skirmishMcp = makeWebMcpCaller({ getSim: () => skirmishSim, getLocalTeam: () => 0 });
    skirmishMcp.bridge.syncMatchState({ inMatch: true, modalOpen: false });
    const skStatus = await skirmishMcp.call('get_match_status');
    const skTac = await skirmishMcp.call('get_tactical_snapshot');
    assert.equal('gameMode' in skStatus, false, 'skirmish get_match_status omits gameMode');
    assert.equal('nomadic' in skStatus, false, 'skirmish get_match_status omits nomadic');
    assert.equal('gameMode' in skTac.match, false, 'skirmish get_tactical_snapshot.match omits gameMode');
    assert.equal('nomadic' in skTac, false, 'skirmish get_tactical_snapshot omits nomadic');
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
    assert.equal('nomadic' in sgStatus, false, 'siege get_match_status omits nomadic');
    assert.equal('nomadic' in sgTac, false, 'siege get_tactical_snapshot omits nomadic');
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
    assert.equal('nomadic' in dmStatus, false, 'doomsday get_match_status omits nomadic');
    assert.equal('nomadic' in dmTac, false, 'doomsday get_tactical_snapshot omits nomadic');
    doomMcp.bridge.destroy();

    // 4d. Nomadic Protocol 4P FFA strict FoW gating across Solo, Observer (-1), Replay POV, ignoreFog, and Ended phase
    const ffaSlots = [
      { isHuman: true, faction: 'ironbloom', allianceTeam: 1 },
      { isHuman: false, faction: 'aurelia', allianceTeam: 2 },
      { isHuman: false, faction: 'glassbone', allianceTeam: 3 },
      { isHuman: false, faction: 'rustborn', allianceTeam: 4 },
    ];
    const sim = makeNomadicSim({
      mapId: 'caravan_wastes',
      players: 4,
      seed: 9204,
      slots: ffaSlots,
      nomadicConfig: { depletionRate: 'fast', suddenDeathMcv: true, buildingCap: 14 },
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

    // Initial MCV in transit
    const transitStatus = await call('get_match_status');
    assert.equal(transitStatus.gameMode, 'nomadic_mcv');
    assert.equal(transitStatus.nomadic.mcvStatus, 'transit');
    assert.equal(transitStatus.nomadic.suddenDeathMcv, true);
    assert.equal(transitStatus.nomadic.buildingCap, 14);
    assert.equal(transitStatus.nomadic.nonWallBuildings, 0);
    assert.equal(transitStatus.nomadic.relocationsCompleted, 0);

    // Deploy MCV -> deploying -> settled, and build Refinery -> nonWallBuildings increments
    const mcv0 = sim.units.find((u) => u.team === 0 && u.type === 'mcv');
    const yard0 = sim.deployMcv(0, mcv0.id);
    assert.ok(yard0);
    const deployingStatus = await call('get_match_status');
    assert.equal(deployingStatus.nomadic.mcvStatus, 'deploying');

    stepSeconds(sim, 3.0);
    assert.ok(sim.placeBuilding(0, 'refinery', yard0.tx + 4, yard0.tz, { free: true, instant: true }));
    const settledStatus = await call('get_match_status');
    const settledTac = await call('get_tactical_snapshot');
    assert.equal(settledStatus.nomadic.mcvStatus, 'settled');
    assert.equal(settledStatus.nomadic.nonWallBuildings, 2);
    assert.ok(settledStatus.nomadic.localReservePct >= 75, `Expected high localReservePct at spawn`);
    assert.equal(settledTac.match.gameMode, 'nomadic_mcv');
    assert.deepEqual(settledTac.nomadic, settledStatus.nomadic);

    // Deplete local reserves -> localReservePct drops near 0
    clearReservesAround(sim, yard0.x, yard0.z, 66, 66);
    const depletedStatus = await call('get_match_status');
    assert.ok(depletedStatus.nomadic.localReservePct <= 10, `Expected low localReservePct after depletion`);

    // Add both an exposed/pinged Oasis Bloom and an unexposed/unpinged hidden Oasis
    const exposedOasis = sim.nomadic.triggerOasisBloom({ tx: 72, tz: 72 });
    assert.ok(exposedOasis);
    sim.nomadic.activeOases.push({
      id: 999,
      tx: 112,
      tz: 112,
      x: (112 + 0.5) * TILE_SIZE,
      z: (112 + 0.5) * TILE_SIZE,
      radiusTiles: 4.6,
      spawnedAtSec: 12.0,
      crystalTiles: 20,
      scrapFieldId: null,
      exposed: false,
      pinged: false,
    });

    // Position Team 1 MCV across fog states
    const mcv1 = sim.units.find((u) => u.team === 1 && u.type === 'mcv');
    const mcv2 = sim.units.find((u) => u.team === 2 && u.type === 'mcv');
    assert.ok(mcv1 && mcv2);
    mcv1.x = Math.min(WORLD_SIZE - 16, yard0.x + 60);
    mcv1.z = Math.min(WORLD_SIZE - 16, yard0.z + 60);
    const etx = Math.floor(mcv1.x / TILE_SIZE);
    const etz = Math.floor(mcv1.z / TILE_SIZE);

    sim.fog.grid.fill(FOG_UNEXPLORED);
    sim.fog.revealCircle(yard0.tx + 1, yard0.tz + 1, 10);

    // Unexplored enemy MCV and unexposed oasis must NOT leak
    const fowHidden = await call('get_match_status');
    const fowHiddenTac = await call('get_tactical_snapshot');
    assert.equal(
      fowHidden.nomadic.activeOases.some((o) => o.id === exposedOasis.id),
      true
    );
    assert.equal(
      fowHidden.nomadic.activeOases.some((o) => o.id === 999),
      false,
      'Unexposed unexplored oasis stays hidden under FoW'
    );
    assert.equal(
      fowHidden.nomadic.visibleEnemyMcvs.length,
      0,
      'Unexplored enemy MCV coordinates never leak in get_match_status'
    );
    assert.equal(
      fowHiddenTac.nomadic.visibleEnemyMcvs.length,
      0,
      'Unexplored enemy MCV coordinates never leak in get_tactical_snapshot'
    );

    // Explored-only shroud (FOG_EXPLORED) still hides enemy MCV, while live vision + Stealth Park conceals it
    sim.fog.grid[etz * MAP_SIZE + etx] = FOG_EXPLORED;
    assert.equal((await call('get_match_status')).nomadic.visibleEnemyMcvs.length, 0, 'Explored-only shroud hides MCV');

    sim.fog.grid[etz * MAP_SIZE + etx] = FOG_VISIBLE;
    mcv1.inStealthPark = true;
    assert.equal(
      (await call('get_match_status')).nomadic.visibleEnemyMcvs.length,
      0,
      'Concealed enemy MCV in Stealth Bio-Park stays hidden'
    );

    // Live vision & unconcealed -> revealed cleanly (while Team 2 stays hidden)
    mcv1.inStealthPark = false;
    const spotted = await call('get_match_status');
    assert.equal(spotted.nomadic.visibleEnemyMcvs.length, 1);
    assert.equal(spotted.nomadic.visibleEnemyMcvs[0].id, mcv1.id);
    assert.equal(spotted.nomadic.visibleEnemyMcvs[0].team, 1);

    // Observer (localTeam = -1) sees ALL oases (including unexposed 999) and ALL enemy MCVs
    localTeam = -1;
    observing = true;
    const obsStatus = await call('get_match_status');
    assert.equal(obsStatus.nomadic.mcvStatus, 'observer');
    assert.equal(
      obsStatus.nomadic.activeOases.some((o) => o.id === 999),
      true,
      'Observer sees unexposed oasis'
    );
    assert.ok(obsStatus.nomadic.visibleEnemyMcvs.length >= 2, 'Observer sees all live MCVs');

    // Replay POV (localTeam = 0, ignoreFog = false) enforces FoW strictly
    localTeam = 0;
    const povStatus = await call('get_match_status');
    assert.equal(
      povStatus.nomadic.activeOases.some((o) => o.id === 999),
      false
    );
    assert.equal(
      povStatus.nomadic.visibleEnemyMcvs.some((m) => m.id === mcv2.id),
      false
    );

    // ignoreFog = true reveals unexposed oasis and all enemy MCVs
    ignoreFog = true;
    const unmaskedTac = await call('get_tactical_snapshot');
    assert.equal(
      unmaskedTac.nomadic.activeOases.some((o) => o.id === 999),
      true
    );
    assert.equal(
      unmaskedTac.nomadic.visibleEnemyMcvs.some((m) => m.id === mcv2.id),
      true
    );
    ignoreFog = false;
    observing = false;

    // Packing Yard reflects 'packing' and packProgress -> completes relocation -> 'transit'
    assert.equal(sim.startPackYard(0, yard0.id), true);
    stepSeconds(sim, 1.5);
    const packingStatus = await call('get_match_status');
    assert.equal(packingStatus.nomadic.mcvStatus, 'packing');
    assert.ok(packingStatus.nomadic.packProgress > 0 && packingStatus.nomadic.packProgress < 1);

    stepSeconds(sim, 3.0);
    const postPackStatus = await call('get_match_status');
    assert.equal(postPackStatus.nomadic.mcvStatus, 'transit');
    assert.equal(postPackStatus.nomadic.relocationsCompleted, 1);

    // End screen keeps get_match_status registered with final Nomadic readout
    for (const enemyTeam of [1, 2, 3]) {
      const emcv = sim.units.find((u) => u.team === enemyTeam && u.type === 'mcv');
      if (emcv) sim.damageUnit(emcv, emcv.hp + 500);
    }
    sim.step(SIM_DT);
    assert.equal(sim.gameOver, true);
    bridge.syncMatchState({ phase: 'ended', modalOpen: true });
    const endedStatus = await call('get_match_status');
    assert.equal(endedStatus.gameOver, true);
    assert.equal(endedStatus.gameMode, 'nomadic_mcv');
    assert.equal(endedStatus.localResult, 'victory');
    assert.equal(endedStatus.nomadic.relocationsCompleted, 1);

    bridge.destroy();
  });
});
