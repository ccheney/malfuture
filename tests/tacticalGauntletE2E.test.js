import { describe, test } from 'vitest';
import assert from 'node:assert/strict';
import { MAP_SIZE, TILE_SIZE, WORLD_SIZE } from '../src/engine/math.js';
import { SIM_DT, getGauntletLoadoutSpec, normalizeGauntletConfig, splitGauntletLoadout } from '../src/game/config.js';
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
import { getGauntletHudViewState } from '../src/ui/hud.js';

function clone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function stepTicks(sim, ticks) {
  for (let i = 0; i < ticks; i++) {
    sim.step(SIM_DT);
  }
}

function makeGauntletSlots(playerCount = 1, loadoutFaction = 'aurelia') {
  const slots = [];
  for (let i = 0; i < playerCount; i++) {
    slots.push({
      slotIndex: i,
      isHuman: true,
      name: `Commander ${i + 1}`,
      faction: i === 0 ? loadoutFaction : 'ironbloom',
      difficulty: 'normal',
      allianceTeam: 1,
      colorIndex: i,
    });
  }
  slots.push({
    slotIndex: playerCount,
    isHuman: false,
    name: 'Hostile Garrison',
    faction: 'glassbone',
    difficulty: 'hard',
    allianceTeam: 2,
    colorIndex: playerCount,
  });
  return slots;
}

function makeGauntletSim(opts = {}) {
  const seed = opts.seed ?? 21401;
  const operationId = opts.operationId || 'gauntlet_blackout';
  const players = opts.players ?? 1;
  const map = opts.map || generateMap(operationId, seed, { players });
  return new Simulation(map, {
    enableAI: opts.enableAI ?? true,
    seed,
    dayNightEnabled: false,
    weatherEnabled: false,
    gameMode: 'tactical_gauntlet',
    gauntletConfig: normalizeGauntletConfig({
      operationId,
      loadout: opts.loadout || 'combined_arms',
      difficulty: opts.difficulty || 'standard',
      ...(opts.gauntletConfig || {}),
    }),
    slots: opts.slots || makeGauntletSlots(players),
    ...(opts.localTeam !== undefined ? { localTeam: opts.localTeam } : {}),
    ...(opts.isNetClient !== undefined ? { isNetClient: opts.isNetClient } : {}),
  });
}

function assertNoNaNsInSim(sim, label) {
  assert.ok(Number.isFinite(sim.time), `${label}: sim.time finite`);
  assert.ok(Number.isFinite(sim.tick), `${label}: sim.tick finite`);
  for (const ts of sim.teams) {
    if (!ts) continue;
    assert.ok(Number.isFinite(ts.credits) && ts.credits >= 0, `${label}: team ${ts.id} credits finite`);
    assert.ok(Number.isFinite(ts.alloy) && ts.alloy >= 0, `${label}: team ${ts.id} alloy finite`);
  }
  for (const u of sim.units) {
    if (!u) continue;
    assert.ok(
      Number.isFinite(u.x) && Number.isFinite(u.z) && Number.isFinite(u.hp),
      `${label}: unit ${u.id} (${u.type}) finite coords/hp`
    );
    assert.ok(u.x >= 0 && u.x <= WORLD_SIZE && u.z >= 0 && u.z <= WORLD_SIZE, `${label}: unit ${u.id} in bounds`);
  }
  for (const b of sim.buildings) {
    if (!b) continue;
    assert.ok(
      Number.isFinite(b.x) && Number.isFinite(b.z) && Number.isFinite(b.hp),
      `${label}: building ${b.id} (${b.type}) finite coords/hp`
    );
  }
  for (const p of sim.projectiles) {
    if (!p) continue;
    assert.ok(Number.isFinite(p.x) && Number.isFinite(p.z), `${label}: projectile finite coords`);
  }
  if (sim.tacticalGauntlet) {
    const st = sim.tacticalGauntlet.getState();
    assert.ok(Number.isFinite(st.elapsedSec) && st.elapsedSec >= 0, `${label}: elapsedSec finite`);
    assert.ok(Number.isFinite(st.preservationPct), `${label}: preservationPct finite`);
    assert.ok(st.aliveSquadCount >= 0, `${label}: aliveSquadCount >= 0`);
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

function makeP2PMesh(hostCallsign = 'AlphaLead', guestCallsign = 'BravoCoop') {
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
  hostNet.roomCode = 'GAUNTLET-E2E';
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
  guestNet.roomCode = 'GAUNTLET-E2E';
  return {
    hostNet,
    guestNet,
    connectGuest() {
      guestNet.room.onPeerJoined({ peerId: 'peer-host' });
    },
  };
}

describe('Tactical Gauntlet E2E Encounter Soak, Sync Parity & WebMCP Readouts (#214)', () => {
  // =========================================================================
  // 1. Headless Scripted Encounter Soak Across All 3 Operations
  // =========================================================================

  test('Headless scripted encounter soak across Blackout, Cryo Pass, and Causeway is deterministic with zero NaNs', () => {
    const ops = [
      { operationId: 'gauntlet_blackout', loadout: 'combined_arms', players: 1, seed: 21410, ticks: 500 },
      { operationId: 'gauntlet_cryo_pass', loadout: 'heavy_breacher', players: 1, seed: 21411, ticks: 500 },
      { operationId: 'gauntlet_causeway', loadout: 'stealth_specops', players: 2, seed: 21412, ticks: 500 },
    ];

    for (const cfg of ops) {
      const simA = makeGauntletSim(cfg);
      const simB = makeGauntletSim(cfg);

      assert.equal(simA.aiControllers.length, 0, `${cfg.operationId}: zero macro AIController`);
      assert.equal(
        simA.buildings.some((b) => simA.tacticalGauntlet.isPlayerTeam(b.team)),
        false,
        `${cfg.operationId}: zero player buildings spawned`
      );

      // Issue scripted advance orders toward the first checkpoint so squads probe outer sectors
      const cp0 = simA.tacticalGauntlet.checkpoints[0];
      assert.ok(cp0, `${cfg.operationId}: has first checkpoint`);
      for (const sim of [simA, simB]) {
        for (const pTeam of sim.tacticalGauntlet.playerTeams) {
          const ids = sim.units.filter((u) => u.team === pTeam && u.hp > 0).map((u) => u.id);
          assert.ok(ids.length > 0, `${cfg.operationId}: team ${pTeam} has starting units`);
          sim.issueMove(ids, cp0.x, cp0.z, { attackMove: true });
        }
      }

      for (let t = 0; t < cfg.ticks; t++) {
        simA.step(SIM_DT);
        simB.step(SIM_DT);
        if (t % 250 === 0) {
          assertNoNaNsInSim(simA, `${cfg.operationId}@${t}`);
        }
      }

      assertNoNaNsInSim(simA, `${cfg.operationId}@end`);
      assert.equal(simA.rng.state, simB.rng.state, `${cfg.operationId}: deterministic RNG`);
      assert.equal(
        computeSimCheckpointHash(simA),
        computeSimCheckpointHash(simB),
        `${cfg.operationId}: deterministic checkpoint hash`
      );
      assert.deepEqual(simA.tacticalGauntlet.getState(), simB.tacticalGauntlet.getState());
    }
  });

  // =========================================================================
  // 2. Total Squad Wipe -> Deterministic Defeat Across All 3 Operations
  // =========================================================================

  test('Total squad wipe resolves deterministic gauntlet_defeat across all 3 operations (1P & 2P Co-op)', () => {
    const cases = [
      { operationId: 'gauntlet_blackout', loadout: 'combined_arms', players: 1, seed: 21420 },
      { operationId: 'gauntlet_cryo_pass', loadout: 'heavy_breacher', players: 1, seed: 21421 },
      { operationId: 'gauntlet_causeway', loadout: 'stealth_specops', players: 2, seed: 21422 },
    ];

    for (const cfg of cases) {
      const simA = makeGauntletSim(cfg);
      const simB = makeGauntletSim(cfg);
      stepTicks(simA, 40);
      stepTicks(simB, 40);

      for (const sim of [simA, simB]) {
        assert.equal(sim.gameOver, false);
        assert.equal(sim.tacticalGauntlet.getPendingSkydropCount(), 0);
        for (const u of sim.units) {
          if (sim.tacticalGauntlet.isPlayerTeam(u.team)) {
            u.hp = 0;
          }
        }
        sim._cleanupDead();
        sim.step(SIM_DT);
      }

      for (const sim of [simA, simB]) {
        const st = sim.tacticalGauntlet.getState();
        assert.equal(sim.gameOver, true, `${cfg.operationId}: gameOver after total wipe`);
        assert.equal(sim.victoryReason, 'gauntlet_defeat', `${cfg.operationId}: victoryReason is gauntlet_defeat`);
        assert.equal(st.outcome, 'defeat', `${cfg.operationId}: outcome is defeat`);
        assert.equal(st.aliveSquadCount, 0, `${cfg.operationId}: aliveSquadCount is 0`);
        assert.equal(st.medal, null, `${cfg.operationId}: no medal on defeat`);
        assert.equal(st.medalBreakdown, null, `${cfg.operationId}: no medalBreakdown on defeat`);
        for (const pTeam of st.playerTeams) {
          assert.equal(sim.teams[pTeam].defeated, true, `${cfg.operationId}: player team ${pTeam} marked defeated`);
        }
        const winner = resolveMatchWinner(sim);
        for (const pTeam of st.playerTeams) {
          assert.equal(
            winner.winningTeams.includes(pTeam),
            false,
            `${cfg.operationId}: wiped player ${pTeam} not in winningTeams`
          );
        }
      }
      assert.equal(
        computeSimCheckpointHash(simA),
        computeSimCheckpointHash(simB),
        `${cfg.operationId}: defeat hash deterministic`
      );
    }
  });

  // =========================================================================
  // 3. Puzzle Solves, Bridge Hacks, Blackouts, Victory & Gold/Silver/Bronze Medals
  // =========================================================================

  test('Scripted puzzle solves (Sapper bridge-hack, power blackout, landmarks, Citadel/Catalyst demolition) award Gold/Silver/Bronze medals across all 3 ops', () => {
    // 3a. gauntlet_blackout: full solve (Transformers + Spire + Sapper Holo-Bridge + Substation Blackout + Citadel) -> GOLD
    const blackout = makeGauntletSim({
      operationId: 'gauntlet_blackout',
      loadout: 'combined_arms',
      players: 1,
      seed: 21430,
    });
    const tgBlackout = blackout.tacticalGauntlet;
    stepTicks(blackout, 20);

    // Secondary 1: detonate the outer Bio-Park Street Transformers -> EMP-stuns outer bunkers
    const tfObj = tgBlackout.objectives.find((o) => o.id === 'obj_overload_transformers');
    const targetTfIds = new Set(tfObj?.targetTransformerIds || []);
    for (const tf of blackout.hazards.streetTransformers) {
      if (targetTfIds.size === 0 || targetTfIds.has(tf.id)) {
        blackout.hazards.damageTransformer(tf.id, 9999, { team: 0 });
      }
    }
    // Secondary 2: Sapper captures recon landmark via executeNetCommand
    const bSapper = blackout.units.find((u) => u.team === 0 && u.type === 'engineer');
    assert.ok(bSapper);
    const reconLm =
      blackout.worldMechanics.techLandmarks.find((l) => l.type === 'overwatch_spire') ||
      blackout.worldMechanics.techLandmarks.find((l) => l.type === 'skydrop_pad');
    assert.ok(reconLm);
    bSapper.x = reconLm.x;
    bSapper.z = reconLm.z;
    assert.equal(
      blackout.executeNetCommand(0, 'captureLandmark', { unitIds: [bSapper.id], landmarkId: reconLm.id }),
      true
    );

    // Sapper hacks blown South Canal Bridge via executeNetCommand -> Holo-Bridge online & walkable
    const blownCanal = blackout.worldMechanics.bridges.find((b) => b.state === 'destroyed');
    assert.ok(blownCanal, 'gauntlet_blackout has blown canal bridge');
    bSapper.x = blownCanal.kioskX;
    bSapper.z = blownCanal.kioskZ;
    assert.equal(
      blackout.executeNetCommand(0, 'hackBridge', { unitIds: [bSapper.id], bridgeId: blownCanal.id }),
      true,
      'Sapper hackBridge command opens canal Holo-Bridge'
    );
    assert.equal(blownCanal.state, 'holo');
    assert.equal(blackout.map.walkGrid[blownCanal.tiles[0].idx], 1);

    // Claim checkpoint 1 -> triggers nano_kit + skydrop queue
    const cp0 = tgBlackout.checkpoints[0];
    const scout0 = blackout.units.find((u) => u.team === 0 && u.type === 'scout');
    assert.ok(cp0 && scout0);
    scout0.x = cp0.x;
    scout0.z = cp0.z;
    stepTicks(blackout, 2);
    assert.equal(tgBlackout.getState().checkpoints[0].reached, true);

    // Primary 1: Black out Substation Grid power plants -> disables inner Obelisk & Aegis Dome shields
    const innerObelisk = blackout.buildings.find((b) => b.team === 1 && b.type === 'obelisk');
    const innerDome = blackout.buildings.find((b) => b.team === 1 && b.type === 'aegis_dome');
    assert.ok(innerObelisk && innerDome);
    assert.equal(innerObelisk.poweredOff, false);
    assert.equal(innerDome.poweredOff, false);
    assert.ok(blackout.strategy.absorbDomeDamage(innerDome, 150).absorbed > 0);

    const subPowers = blackout.buildings.filter(
      (b) => b.team === 1 && b.type === 'power' && Math.hypot(b.x - innerObelisk.x, b.z - innerObelisk.z) > 20
    );
    assert.ok(subPowers.length >= 1);
    for (const pwr of subPowers) {
      blackout.damageBuilding(pwr, 9999, null);
    }
    blackout._cleanupDead();
    stepTicks(blackout, 2);

    assert.equal(tgBlackout.getSectorState('sec_substation_grid').blackedOut, true);
    assert.equal(innerObelisk.poweredOff, true);
    assert.equal(innerDome.poweredOff, true);
    assert.equal(
      blackout.strategy.absorbDomeDamage(innerDome, 150).absorbed,
      0,
      'Blacked-out Aegis Dome absorbs 0 damage'
    );

    // Primary 2: Destroy Megaplex Command Citadel -> GOLD Victory
    const bCitadel = blackout.buildings.find((b) => b.team === 1 && b.type === 'yard');
    assert.ok(bCitadel);
    blackout.damageBuilding(bCitadel, 99999, null);
    blackout._cleanupDead();
    stepTicks(blackout, 2);

    const goldState = tgBlackout.getState();
    assert.equal(blackout.gameOver, true);
    assert.equal(blackout.victoryReason, 'gauntlet_victory');
    assert.equal(goldState.outcome, 'victory');
    assert.equal(goldState.allPrimaryComplete, true);
    assert.equal(goldState.secondaryCompleted, goldState.secondaryTotal);
    assert.equal(goldState.medal, 'gold');
    assert.ok(goldState.medalBreakdown && goldState.medalBreakdown.score > 1000);
    assert.deepEqual(resolveMatchWinner(blackout).winningTeams, [0]);

    // 3b. gauntlet_cryo_pass: skip secondary blackout + keep squad intact -> SILVER medal
    const cryo = makeGauntletSim({
      operationId: 'gauntlet_cryo_pass',
      loadout: 'heavy_breacher',
      players: 1,
      seed: 21431,
    });
    const tgCryo = cryo.tacticalGauntlet;
    stepTicks(cryo, 20);

    const cSapper = cryo.units.find((u) => u.team === 0 && u.type === 'engineer');
    const gantry = cryo.worldMechanics.techLandmarks.find((l) => l.type === 'nano_gantry');
    const skydrop = cryo.worldMechanics.techLandmarks.find((l) => l.type === 'skydrop_pad');
    assert.ok(cSapper && gantry && skydrop);
    cSapper.x = gantry.x;
    cSapper.z = gantry.z;
    assert.equal(cryo.executeNetCommand(0, 'captureLandmark', { unitIds: [cSapper.id], landmarkId: gantry.id }), true);
    cSapper.x = skydrop.x;
    cSapper.z = skydrop.z;
    assert.equal(cryo.executeNetCommand(0, 'captureLandmark', { unitIds: [cSapper.id], landmarkId: skydrop.id }), true);

    const leviathan = cryo.units.find((u) => u.team === 1 && u.type === 'leviathan');
    const canyonYard = cryo.buildings.find((b) => b.team === 1 && b.type === 'yard');
    assert.ok(leviathan && canyonYard);
    cryo.damageUnit(leviathan, 99999, null);
    cryo.damageBuilding(canyonYard, 99999, null);
    cryo._cleanupDead();
    stepTicks(cryo, 2);

    const silverState = tgCryo.getState();
    assert.equal(cryo.gameOver, true);
    assert.equal(cryo.victoryReason, 'gauntlet_victory');
    assert.equal(silverState.outcome, 'victory');
    assert.equal(silverState.secondaryCompleted, 0);
    assert.equal(silverState.medal, 'silver', 'Skipping required 100% secondary awards Silver medal');
    assert.equal(silverState.medalBreakdown.secondaryPct, 0);

    // 3c. gauntlet_causeway (2P Co-op): Sapper repairs BOTH blown Holo-Bridges, solves blackout + skydrop,
    //     with heavy squad losses & over silver time -> BRONZE Victory shared across both co-op commanders
    const causeway = makeGauntletSim({
      operationId: 'gauntlet_causeway',
      loadout: 'stealth_specops',
      players: 2,
      seed: 21432,
    });
    const tgCauseway = causeway.tacticalGauntlet;
    stepTicks(causeway, 20);

    const wSapper = causeway.units.find((u) => tgCauseway.isPlayerTeam(u.team) && u.type === 'engineer');
    assert.ok(wSapper);
    const blownCauses = causeway.worldMechanics.bridges.filter((b) => b.state === 'destroyed');
    assert.equal(blownCauses.length, 2, 'gauntlet_causeway starts with 2 blown Holo-Bridges');
    for (const br of blownCauses) {
      wSapper.x = br.kioskX;
      wSapper.z = br.kioskZ;
      assert.equal(
        causeway.executeNetCommand(wSapper.team, 'hackBridge', { unitIds: [wSapper.id], bridgeId: br.id }),
        true,
        `Sapper hackBridge repairs ${br.id}`
      );
      assert.equal(br.state, 'holo');
    }

    // Secondary: black out Bastion substations & claim skydrop pad
    for (const pwr of causeway.buildings.filter((b) => b.team === 2 && b.type === 'power')) {
      causeway.damageBuilding(pwr, 9999, null);
    }
    const cwSkydrop = causeway.worldMechanics.techLandmarks.find((l) => l.type === 'skydrop_pad');
    if (cwSkydrop) {
      wSapper.x = cwSkydrop.x;
      wSapper.z = cwSkydrop.z;
      causeway.executeNetCommand(wSapper.team, 'captureLandmark', { unitIds: [wSapper.id], landmarkId: cwSkydrop.id });
    }

    // Simulate heavy attrition (leave 2 units alive -> < 40% preservation) and elapsed time past Silver threshold
    const pUnits = causeway.units.filter((u) => tgCauseway.isPlayerTeam(u.team) && u.hp > 0);
    for (let i = 2; i < pUnits.length; i++) {
      pUnits[i].hp = 0;
    }
    tgCauseway.elapsedSec = 910;
    causeway._cleanupDead();

    // Primary: capture 2 island Salvage Relays & demolish both Catalyst Cannons
    for (const sn of causeway.salvageNodes.slice(0, 2)) {
      sn.owner = 1;
    }
    for (const cannon of causeway.buildings.filter((b) => b.team === 2 && b.type === 'superweapon')) {
      causeway.damageBuilding(cannon, 99999, null);
    }
    causeway._cleanupDead();
    stepTicks(causeway, 2);

    const bronzeState = tgCauseway.getState();
    assert.equal(causeway.gameOver, true);
    assert.equal(causeway.victoryReason, 'gauntlet_victory');
    assert.equal(bronzeState.outcome, 'victory');
    assert.equal(bronzeState.medal, 'bronze', 'Heavy losses + slow clear awards Bronze medal');
    assert.deepEqual(resolveMatchWinner(causeway).winningTeams, [0, 1], '2P Co-op victory credits both commanders');
  });

  // =========================================================================
  // 4. 2P Co-op Squad Split, P2P SNAP Parity, Save/Load & Replay v2 Seeks
  // =========================================================================

  test('2P Co-op squad split, host-authoritative P2P SNAP parity, Save/Restore, and Replay v2 seeks hold across operations', async () => {
    // 4a. All 3 loadouts split cleanly across 2P Co-op allied teams
    for (const loadout of ['combined_arms', 'stealth_specops', 'heavy_breacher']) {
      const split = splitGauntletLoadout(loadout, 2);
      const spec = getGauntletLoadoutSpec(loadout);
      assert.equal(split.length, 2);
      assert.equal(split[0].length + split[1].length, spec.totalUnits);
      const sim2p = makeGauntletSim({ operationId: 'gauntlet_causeway', loadout, players: 2, seed: 21440 });
      assert.deepEqual(sim2p.tacticalGauntlet.playerTeams, [0, 1]);
      assert.deepEqual(sim2p.tacticalGauntlet.hostileTeams, [2]);
      assert.equal(sim2p.units.filter((u) => u.team === 0 && u.hp > 0).length, split[0].length);
      assert.equal(sim2p.units.filter((u) => u.team === 1 && u.hp > 0).length, split[1].length);
    }

    // 4b. Host-authoritative P2P SNAP full + delta snapshot sync parity in 2P Co-op
    const hostSim = makeGauntletSim({
      operationId: 'gauntlet_blackout',
      loadout: 'combined_arms',
      players: 2,
      seed: 21441,
      enableAI: true,
      localTeam: 0,
    });
    const guestSim = makeGauntletSim({
      operationId: 'gauntlet_blackout',
      loadout: 'combined_arms',
      players: 2,
      seed: 21441,
      enableAI: false,
      localTeam: 1,
      isNetClient: true,
    });

    const mesh = makeP2PMesh();
    mesh.connectGuest();
    const guestSync = { seq: 0, lastSnap: null };
    mesh.guestNet.onSnapshot = (snap) => {
      guestSync.seq++;
      guestSync.lastSnap = reconstructFullNetSnapshot(guestSync.lastSnap, snap);
      guestSim.applyNetSnapshot(guestSync.lastSnap, 1);
    };

    mesh.hostNet.broadcastSnapshot(hostSim, { force: true, now: 1000 });
    for (let step = 0; step < 10; step++) {
      stepTicks(hostSim, 20);
      mesh.hostNet.broadcastSnapshot(hostSim, { now: 1000 + (step + 1) * 100 });
    }
    assert.ok(guestSync.seq >= 10);

    // Trigger Sapper bridge hack + checkpoint + blackout on host and sync delta snapshot to guest
    const baseSnap = clone(hostSim.packNetSnapshot(0));
    const sapper = hostSim.units.find((u) => hostSim.tacticalGauntlet.isPlayerTeam(u.team) && u.type === 'engineer');
    const blownBridge = hostSim.worldMechanics.bridges.find((b) => b.state === 'destroyed');
    const cp0 = hostSim.tacticalGauntlet.checkpoints[0];
    assert.ok(sapper && blownBridge && cp0);
    sapper.x = blownBridge.kioskX;
    sapper.z = blownBridge.kioskZ;
    hostSim.executeNetCommand(sapper.team, 'hackBridge', { unitIds: [sapper.id], bridgeId: blownBridge.id });
    const scout = hostSim.units.find((u) => hostSim.tacticalGauntlet.isPlayerTeam(u.team) && u.type === 'scout');
    scout.x = cp0.x;
    scout.z = cp0.z;
    stepTicks(hostSim, 20);

    const deltaSnap = clone(hostSim.packNetSnapshot(0, baseSnap));
    assert.equal(deltaSnap.delta, true);
    const rebuilt = reconstructFullNetSnapshot(baseSnap, deltaSnap);
    assert.equal(guestSim.applyNetSnapshot(rebuilt, 100), true);

    assert.deepEqual(guestSim.tacticalGauntlet.getState(), hostSim.tacticalGauntlet.getState());
    assert.deepEqual(guestSim.tacticalGauntlet.getAllSectors(), hostSim.tacticalGauntlet.getAllSectors());
    assert.equal(
      guestSim.worldMechanics.bridges.find((b) => b.id === blownBridge.id)?.state,
      'holo',
      'Guest syncs Holo-Bridge state'
    );
    assert.equal(getGauntletHudViewState(guestSim, 1).checkpoints[0].reached, true);
    assertNoNaNsInSim(guestSim, 'p2p-guest-end');

    // 4c. Save / Restore + Replay v2 seek determinism across all 3 operations
    for (const cfg of [
      { operationId: 'gauntlet_blackout', loadout: 'combined_arms', players: 1, seed: 21450 },
      { operationId: 'gauntlet_cryo_pass', loadout: 'heavy_breacher', players: 1, seed: 21451 },
      { operationId: 'gauntlet_causeway', loadout: 'stealth_specops', players: 2, seed: 21452 },
    ]) {
      const recSim = makeGauntletSim(cfg);
      const rec = new ReplayManager();
      const trk = new ReplayEventTracker();
      const slots = makeGauntletSlots(cfg.players);
      rec.startRecording({
        simVersion: REPLAY_SIM_VERSION,
        mapId: cfg.operationId,
        seed: cfg.seed,
        dayNightEnabled: false,
        weatherEnabled: false,
        gameMode: 'tactical_gauntlet',
        gauntletConfig: recSim.gauntletConfig,
        matchConfig: {
          mapId: cfg.operationId,
          seed: cfg.seed,
          gameMode: 'tactical_gauntlet',
          gauntletConfig: recSim.gauntletConfig,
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
        })),
      });
      rec.recordCheckpoint(0, computeSimCheckpointHash(recSim));

      // Issue deterministic squad advance at tick 100 via recordCommand so PlaybackController replays it identically
      for (let t = 0; t < 400; t++) {
        if (t === 100) {
          const cp = recSim.tacticalGauntlet.checkpoints[0];
          const p0Ids = recSim.units.filter((u) => u.team === 0 && u.hp > 0).map((u) => u.id);
          const payload = { unitIds: p0Ids, x: cp.x, z: cp.z, attackMove: true };
          recSim.executeNetCommand(0, 'issueMove', payload);
          rec.recordCommand(recSim.tick, 0, 'issueMove', payload);
        }
        recSim.step(SIM_DT);
        for (const ev of trk.collect(recSim)) rec.recordEvent(ev);
        rec.advanceTick(recSim.tick);
        if (recSim.tick % 100 === 0) rec.recordCheckpoint(recSim.tick, computeSimCheckpointHash(recSim));
      }

      // Save / Restore parity at tick 400
      const saved = clone(recSim.serializeState());
      const restored = makeGauntletSim(cfg);
      assert.equal(restored.restoreState(saved), true);
      assert.equal(computeSimCheckpointHash(restored), computeSimCheckpointHash(recSim));

      // Replay v2 export/import + backward/forward seek determinism
      const rawReplay = rec.stopRecording(recSim.tick, buildReplaySummary(recSim));
      const imported = await rec.importReplayData(await rec.exportReplayBytes(rawReplay));
      const mismatches = [];
      const pbSim = makeGauntletSim(cfg);
      const pb = new PlaybackController(imported, {
        sim: pbSim,
        speed: 4,
        onCheckpointMismatch: (info) => mismatches.push(info),
      });

      pb.seekToTick(300);
      pb.seekToTick(100);
      pb.seekToTick(400);
      assert.deepEqual(mismatches, [], `${cfg.operationId}: zero Replay v2 checkpoint mismatches across seeks`);
      assert.equal(computeSimCheckpointHash(pb.sim), computeSimCheckpointHash(recSim));
      assertNoNaNsInSim(pb.sim, `${cfg.operationId}-replay-end`);
    }
  });

  // =========================================================================
  // 5. WebMCP Readout Contract, Cross-Mode Isolation & Strict FoW Non-Leak
  // =========================================================================

  test('WebMCP get_match_status & get_tactical_snapshot expose Gauntlet readouts with strict FoW and zero cross-mode leakage', async () => {
    // 5a. Skirmish, Siege Protocol, Doomsday Protocol, Nomadic Protocol, and Monolith Siege remain untouched
    const skirmishSim = new Simulation(generateMap('rustbasin', 101), { enableAI: false, seed: 101 });
    const skirmishMcp = makeWebMcpCaller({ getSim: () => skirmishSim, getLocalTeam: () => 0 });
    skirmishMcp.bridge.syncMatchState({ inMatch: true, modalOpen: false });
    const skStatus = await skirmishMcp.call('get_match_status');
    const skTac = await skirmishMcp.call('get_tactical_snapshot');
    assert.equal('gameMode' in skStatus, false, 'skirmish get_match_status omits gameMode');
    assert.equal('gauntlet' in skStatus, false, 'skirmish get_match_status omits gauntlet');
    assert.equal('gameMode' in skTac.match, false, 'skirmish get_tactical_snapshot.match omits gameMode');
    assert.equal('gauntlet' in skTac, false, 'skirmish get_tactical_snapshot omits gauntlet');
    skirmishMcp.bridge.destroy();

    const otherModes = [
      {
        label: 'siege_protocol',
        sim: new Simulation(generateMap('bastion_caldera', 202, { players: 2 }), {
          enableAI: false,
          seed: 202,
          gameMode: 'siege_protocol',
          siegeConfig: { variant: 'holdout_15', difficulty: 'standard', defeatRule: 'essential', graceSec: 10 },
          slots: [
            { isHuman: true, faction: 'ironbloom', allianceTeam: 1 },
            { isHuman: false, isWaveDirector: true, faction: 'chitin', allianceTeam: 99 },
          ],
        }),
      },
      {
        label: 'superweapon_race',
        sim: new Simulation(generateMap('rustbasin', 303, { players: 2 }), {
          enableAI: false,
          seed: 303,
          gameMode: 'superweapon_race',
          superweaponConfig: { economyPace: 'fast', catalystCap: 2, catalystCooldownSec: 45, wonderCountdownSec: 150 },
        }),
      },
      {
        label: 'nomadic_mcv',
        sim: new Simulation(generateMap('caravan_wastes', 404, { players: 2 }), {
          enableAI: false,
          seed: 404,
          gameMode: 'nomadic_mcv',
          nomadicConfig: { depletionRate: 'standard', suddenDeathMcv: true, buildingCap: 12 },
        }),
      },
      {
        label: 'monolith_siege',
        sim: new Simulation(generateMap('monolith_citadel', 505, { players: 2, siegeSplit: '1v1' }), {
          enableAI: false,
          seed: 505,
          gameMode: 'monolith_siege',
          monolithSiegeConfig: { siegeDurationSec: 900, citadelTier: 'standard', defenderResources: 'boosted' },
          slots: [
            { isHuman: true, faction: 'ironbloom', siegeRole: 'defender', allianceTeam: 1 },
            { isHuman: false, faction: 'glassbone', siegeRole: 'attacker', allianceTeam: 2 },
          ],
        }),
      },
    ];
    for (const om of otherModes) {
      const caller = makeWebMcpCaller({ getSim: () => om.sim, getLocalTeam: () => 0 });
      caller.bridge.syncMatchState({ inMatch: true, modalOpen: false });
      const st = await caller.call('get_match_status');
      const tac = await caller.call('get_tactical_snapshot');
      assert.equal(st.gameMode, om.label);
      assert.equal('gauntlet' in st, false, `${om.label} get_match_status omits gauntlet`);
      assert.equal('gauntlet' in tac, false, `${om.label} get_tactical_snapshot omits gauntlet`);
      caller.bridge.destroy();
    }

    // 5b. Tactical Gauntlet WebMCP readout contract + strict FoW check (Player, Observer, Replay POV, ignoreFog, Ended)
    const sim = makeGauntletSim({
      operationId: 'gauntlet_blackout',
      loadout: 'stealth_specops',
      difficulty: 'hard',
      players: 1,
      seed: 21460,
      enableAI: true,
    });
    stepTicks(sim, 10);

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

    // Trigger an alarm on a far hostile sector while keeping its tiles strictly unexplored/shrouded to player 0
    const tg = sim.tacticalGauntlet;
    const farSector = tg.sectors.get('sec_megaplex_citadel');
    assert.ok(farSector);
    farSector.alarmState = 'alarmed';
    farSector.alarmTimer = 9.5;
    const secTx = Math.floor(farSector.anchorX / TILE_SIZE);
    const secTz = Math.floor(farSector.anchorZ / TILE_SIZE);
    sim.teamFogs[0].grid[secTz * MAP_SIZE + secTx] = FOG_UNEXPLORED;

    // Also keep checkpoint 2 unexplored & unreached
    const farCp = tg.checkpoints[tg.checkpoints.length - 1];
    assert.ok(farCp && !farCp.reached);
    const cpTx = Math.floor(farCp.x / TILE_SIZE);
    const cpTz = Math.floor(farCp.z / TILE_SIZE);
    sim.teamFogs[0].grid[cpTz * MAP_SIZE + cpTx] = FOG_UNEXPLORED;

    const status = await call('get_match_status');
    const tac = await call('get_tactical_snapshot');
    const hud = getGauntletHudViewState(sim, 0, [], false);

    assert.equal(status.gameMode, 'tactical_gauntlet');
    assert.equal(tac.match.gameMode, 'tactical_gauntlet');
    assert.deepEqual(
      tac.gauntlet,
      status.gauntlet,
      'get_tactical_snapshot & get_match_status gauntlet summaries match'
    );

    assert.equal(status.gauntlet.operationId, 'gauntlet_blackout');
    assert.equal(status.gauntlet.loadoutId, 'stealth_specops');
    assert.equal(status.gauntlet.difficulty, 'hard');
    assert.equal(status.gauntlet.outcome, 'ongoing');
    assert.equal(status.gauntlet.squadAlive, hud.squadAlive);
    assert.equal(status.gauntlet.squadStart, hud.squadInitial);
    assert.equal(status.gauntlet.checkpointsClaimed, 0);
    assert.equal(status.gauntlet.checkpointsTotal, tg.checkpoints.length);
    assert.equal(status.gauntlet.projectedMedal, hud.medalPace);
    assert.equal(status.gauntlet.primaryCompleted, hud.primaryCompleted);
    assert.equal(status.gauntlet.primaryTotal, hud.primaryTotal);
    assert.equal(status.gauntlet.secondaryCompleted, hud.secondaryCompleted);
    assert.equal(status.gauntlet.secondaryTotal, hud.secondaryTotal);
    assert.equal(status.gauntlet.objectives.length, tg.objectives.length);

    // Strict FoW: unseen sector alarm, unseen Hostile Garrison units/buildings, and unreached checkpoint coords stay hidden
    assert.equal(status.gauntlet.alertedSectors, 0, 'Unseen sector alarm never leaks in alertedSectors');
    assert.deepEqual(status.gauntlet.visibleAlertedSectors, []);
    const cpSummaryHidden = status.gauntlet.checkpoints.find((c) => c.id === farCp.id);
    assert.equal(cpSummaryHidden.revealed, false);
    assert.equal(cpSummaryHidden.x, null, 'Unexplored unreached checkpoint x masked');
    assert.equal(cpSummaryHidden.z, null, 'Unexplored unreached checkpoint z masked');

    // Explored-only shroud (FOG_EXPLORED) also hides live sector alarm state
    sim.teamFogs[0].grid[secTz * MAP_SIZE + secTx] = FOG_EXPLORED;
    const shroudStatus = await call('get_match_status');
    assert.equal(shroudStatus.gauntlet.alertedSectors, 0, 'Explored-only shroud hides live sector alarm');

    // Unseen hostile units/buildings never leak in visibleEnemies
    const hostileCitadel = sim.buildings.find((b) => b.team === 1 && b.type === 'yard');
    assert.ok(hostileCitadel);
    for (let dz = 0; dz < hostileCitadel.h; dz++) {
      for (let dx = 0; dx < hostileCitadel.w; dx++) {
        sim.teamFogs[0].grid[(hostileCitadel.tz + dz) * MAP_SIZE + (hostileCitadel.tx + dx)] = FOG_UNEXPLORED;
      }
    }
    const visibleEnemies = await call('get_visible_enemies');
    assert.equal(
      visibleEnemies.buildings.some((b) => b.id === hostileCitadel.id),
      false,
      'Unseen Hostile Citadel never leaks in get_visible_enemies'
    );
    assert.equal(
      tac.visibleEnemies.buildings.some((b) => b.id === hostileCitadel.id),
      false,
      'Unseen Hostile Citadel never leaks in get_tactical_snapshot'
    );

    // Observer (-1) sees all alerted sectors & unmasked checkpoints
    localTeam = -1;
    observing = true;
    const obsStatus = await call('get_match_status');
    assert.equal(obsStatus.gauntlet.alertedSectors, 1);
    assert.equal(obsStatus.gauntlet.visibleAlertedSectors[0].id, 'sec_megaplex_citadel');
    assert.equal(obsStatus.gauntlet.checkpoints.find((c) => c.id === farCp.id).revealed, true);

    // Replay POV (localTeam = 0, observing = true, ignoreFog = false) strictly restores Team 0 FoW
    localTeam = 0;
    const povStatus = await call('get_match_status');
    assert.equal(povStatus.gauntlet.alertedSectors, 0);
    assert.equal(povStatus.gauntlet.checkpoints.find((c) => c.id === farCp.id).revealed, false);

    // ignoreFog = true reveals alerted sectors & checkpoints in get_tactical_snapshot
    ignoreFog = true;
    const unmaskedTac = await call('get_tactical_snapshot');
    assert.equal(unmaskedTac.gauntlet.alertedSectors, 1);
    assert.equal(unmaskedTac.gauntlet.checkpoints.find((c) => c.id === farCp.id).revealed, true);

    // Legitimately scouting the sector (FOG_VISIBLE) reveals the sector alarm under normal player FoW
    ignoreFog = false;
    observing = false;
    sim.teamFogs[0].grid[secTz * MAP_SIZE + secTx] = FOG_VISIBLE;
    const visibleAlarmStatus = await call('get_match_status');
    const visibleAlarmHud = getGauntletHudViewState(sim, 0, [], false);
    assert.equal(visibleAlarmStatus.gauntlet.alertedSectors, 1);
    assert.equal(visibleAlarmStatus.gauntlet.alertedSectors, visibleAlarmHud.alertedSectors);

    // End screen keeps get_match_status registered with final Victory + Medal breakdown
    for (const pwr of sim.buildings.filter((b) => b.team === 1 && b.type === 'power')) {
      sim.damageBuilding(pwr, 9999, null);
    }
    sim.damageBuilding(hostileCitadel, 99999, null);
    sim._cleanupDead();
    stepTicks(sim, 2);
    assert.equal(sim.gameOver, true);
    assert.equal(sim.victoryReason, 'gauntlet_victory');

    bridge.syncMatchState({ phase: 'ended', modalOpen: true });
    const endedStatus = await call('get_match_status');
    assert.equal(endedStatus.gameOver, true);
    assert.equal(endedStatus.gameMode, 'tactical_gauntlet');
    assert.equal(endedStatus.localResult, 'victory');
    assert.equal(endedStatus.gauntlet.outcome, 'victory');
    assert.ok(['gold', 'silver', 'bronze'].includes(endedStatus.gauntlet.projectedMedal));
    assert.ok(endedStatus.gauntlet.medalBreakdown !== null);
    assert.equal(endedStatus.gauntlet.medalBreakdown.medal, endedStatus.gauntlet.projectedMedal);

    bridge.destroy();
  });
});
