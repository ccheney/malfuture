import assert from 'node:assert/strict';
import { describe, test } from 'vite-plus/test';
import { MAP_SIZE, TILE_SIZE } from '../src/engine/math.js';
import { SIM_DT, getGauntletLoadoutSpec, splitGauntletLoadout } from '../src/game/config.js';
import { FOG_EXPLORED, FOG_UNEXPLORED, FOG_VISIBLE } from '../src/game/fogOfWar.js';
import { reconstructFullNetSnapshot } from '../src/game/sim/netCommands.js';
import type { GauntletLoadoutId } from '../src/game/types.js';
import { getGauntletHudViewState } from '../src/ui/hud.js';
import {
  asHudSim,
  asNetSim,
  assertEndedWebMcpStatus,
  assertNoNaNsInModeSim,
  assertWebMcpModeIsolation,
  checkpointHash,
  getStrategy,
  makeFogToggleWebMcp,
  makeGauntletSim,
  makeGauntletSlots,
  makeModeP2PMesh,
  matchWinner,
  runReplaySeekRoundtrip,
} from './modeBatchHelpers.js';
import { deepClone, stepTicks } from './testModeHelpers.js';

describe('Tactical Gauntlet E2E Encounter Soak, Sync Parity & WebMCP Readouts (#214)', () => {
  // =========================================================================
  // 1. Headless Scripted Encounter Soak Across All 3 Operations
  // =========================================================================

  test('Headless scripted encounter soak across Blackout, Cryo Pass, and Causeway is deterministic with zero NaNs', () => {
    const ops: Array<{
      operationId: string;
      loadout: GauntletLoadoutId;
      players: number;
      seed: number;
      ticks: number;
    }> = [
      {
        operationId: 'gauntlet_blackout',
        loadout: 'combined_arms',
        players: 1,
        seed: 21410,
        ticks: 500,
      },
      {
        operationId: 'gauntlet_cryo_pass',
        loadout: 'heavy_breacher',
        players: 1,
        seed: 21411,
        ticks: 500,
      },
      {
        operationId: 'gauntlet_causeway',
        loadout: 'stealth_specops',
        players: 2,
        seed: 21412,
        ticks: 500,
      },
    ];

    for (const cfg of ops) {
      const simA = makeGauntletSim(cfg);
      const simB = makeGauntletSim(cfg);
      assert.ok(simA.tacticalGauntlet && simB.tacticalGauntlet);

      assert.equal(simA.aiControllers.length, 0, `${cfg.operationId}: zero macro AIController`);
      assert.equal(
        simA.buildings.some((b) => simA.tacticalGauntlet?.isPlayerTeam(b.team)),
        false,
        `${cfg.operationId}: zero player buildings spawned`
      );

      // Issue scripted advance orders toward the first checkpoint so squads probe outer sectors
      const cp0 = simA.tacticalGauntlet.checkpoints[0];
      assert.ok(cp0, `${cfg.operationId}: has first checkpoint`);
      for (const sim of [simA, simB]) {
        const tg = sim.tacticalGauntlet;
        assert.ok(tg);
        for (const pTeam of tg.playerTeams) {
          const ids = sim.units.filter((u) => u.team === pTeam && u.hp > 0).map((u) => u.id);
          assert.ok(ids.length > 0, `${cfg.operationId}: team ${pTeam} has starting units`);
          sim.issueMove(ids, cp0.x, cp0.z, { attackMove: true });
        }
      }

      for (let t = 0; t < cfg.ticks; t++) {
        simA.step(SIM_DT);
        simB.step(SIM_DT);
        if (t % 250 === 0) {
          assertNoNaNsInModeSim(simA, `${cfg.operationId}@${t}`);
        }
      }

      assertNoNaNsInModeSim(simA, `${cfg.operationId}@end`);
      assert.equal(simA.rng.state, simB.rng.state, `${cfg.operationId}: deterministic RNG`);
      assert.equal(checkpointHash(simA), checkpointHash(simB), `${cfg.operationId}: deterministic checkpoint hash`);
      assert.deepEqual(simA.tacticalGauntlet.getState(), simB.tacticalGauntlet.getState());
    }
  });

  // =========================================================================
  // 2. Total Squad Wipe -> Deterministic Defeat Across All 3 Operations
  // =========================================================================

  test('Total squad wipe resolves deterministic gauntlet_defeat across all 3 operations (1P & 2P Co-op)', () => {
    const cases: Array<{ operationId: string; loadout: GauntletLoadoutId; players: number; seed: number }> = [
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
        const tg = sim.tacticalGauntlet;
        assert.ok(tg);
        assert.equal(sim.gameOver, false);
        assert.equal(tg.getPendingSkydropCount(), 0);
        for (const u of sim.units) {
          if (tg.isPlayerTeam(u.team)) {
            u.hp = 0;
          }
        }
        sim._cleanupDead();
        sim.step(SIM_DT);
      }

      for (const sim of [simA, simB]) {
        const tg = sim.tacticalGauntlet;
        assert.ok(tg);
        const st = tg.getState();
        assert.equal(sim.gameOver, true, `${cfg.operationId}: gameOver after total wipe`);
        assert.equal(sim.victoryReason, 'gauntlet_defeat', `${cfg.operationId}: victoryReason is gauntlet_defeat`);
        assert.equal(st.outcome, 'defeat', `${cfg.operationId}: outcome is defeat`);
        assert.equal(st.aliveSquadCount, 0, `${cfg.operationId}: aliveSquadCount is 0`);
        assert.equal(st.medal, null, `${cfg.operationId}: no medal on defeat`);
        assert.equal(st.medalBreakdown, null, `${cfg.operationId}: no medalBreakdown on defeat`);
        for (const pTeam of st.playerTeams) {
          assert.equal(sim.teams[pTeam].defeated, true, `${cfg.operationId}: player team ${pTeam} marked defeated`);
        }
        const winner = matchWinner(sim);
        for (const pTeam of st.playerTeams) {
          assert.equal(
            winner.winningTeams.includes(pTeam),
            false,
            `${cfg.operationId}: wiped player ${pTeam} not in winningTeams`
          );
        }
      }
      assert.equal(checkpointHash(simA), checkpointHash(simB), `${cfg.operationId}: defeat hash deterministic`);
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
    assert.ok(tgBlackout);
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
      blackout.executeNetCommand(0, 'captureLandmark', {
        unitIds: [bSapper.id],
        landmarkId: reconLm.id,
      }),
      true
    );

    // Sapper hacks blown South Canal Bridge via executeNetCommand -> Holo-Bridge online & walkable
    const blownCanal = blackout.worldMechanics.bridges.find((b) => b.state === 'destroyed');
    assert.ok(
      blownCanal && blownCanal.kioskX !== undefined && blownCanal.kioskZ !== undefined,
      'gauntlet_blackout has blown canal bridge'
    );
    bSapper.x = blownCanal.kioskX;
    bSapper.z = blownCanal.kioskZ;
    assert.equal(
      blackout.executeNetCommand(0, 'hackBridge', {
        unitIds: [bSapper.id],
        bridgeId: blownCanal.id,
      }),
      true,
      'Sapper hackBridge command opens canal Holo-Bridge'
    );
    assert.equal(blownCanal.state, 'holo');
    const canalTiles = blownCanal.tiles as Array<{ idx: number }>;
    assert.equal(blackout.map.walkGrid[canalTiles[0].idx], 1);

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
    assert.ok(getStrategy(blackout).absorbDomeDamage(innerDome, 150).absorbed > 0);

    const subPowers = blackout.buildings.filter(
      (b) => b.team === 1 && b.type === 'power' && Math.hypot(b.x - innerObelisk.x, b.z - innerObelisk.z) > 20
    );
    assert.ok(subPowers.length >= 1);
    for (const pwr of subPowers) {
      blackout.damageBuilding(pwr, 9999, null);
    }
    blackout._cleanupDead();
    stepTicks(blackout, 2);

    assert.equal(tgBlackout.getSectorState('sec_substation_grid')?.blackedOut, true);
    assert.equal(innerObelisk.poweredOff, true);
    assert.equal(innerDome.poweredOff, true);
    assert.equal(
      getStrategy(blackout).absorbDomeDamage(innerDome, 150).absorbed,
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
    assert.deepEqual(matchWinner(blackout).winningTeams, [0]);

    // 3b. gauntlet_cryo_pass: skip secondary blackout + keep squad intact -> SILVER medal
    const cryo = makeGauntletSim({
      operationId: 'gauntlet_cryo_pass',
      loadout: 'heavy_breacher',
      players: 1,
      seed: 21431,
    });
    const tgCryo = cryo.tacticalGauntlet;
    assert.ok(tgCryo);
    stepTicks(cryo, 20);

    const cSapper = cryo.units.find((u) => u.team === 0 && u.type === 'engineer');
    const gantry = cryo.worldMechanics.techLandmarks.find((l) => l.type === 'nano_gantry');
    const skydrop = cryo.worldMechanics.techLandmarks.find((l) => l.type === 'skydrop_pad');
    assert.ok(cSapper && gantry && skydrop);
    cSapper.x = gantry.x;
    cSapper.z = gantry.z;
    assert.equal(
      cryo.executeNetCommand(0, 'captureLandmark', {
        unitIds: [cSapper.id],
        landmarkId: gantry.id,
      }),
      true
    );
    cSapper.x = skydrop.x;
    cSapper.z = skydrop.z;
    assert.equal(
      cryo.executeNetCommand(0, 'captureLandmark', {
        unitIds: [cSapper.id],
        landmarkId: skydrop.id,
      }),
      true
    );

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
    assert.equal(silverState.medalBreakdown?.secondaryPct, 0);

    // 3c. gauntlet_causeway (2P Co-op): Sapper repairs BOTH blown Holo-Bridges, solves blackout + skydrop,
    //     with heavy squad losses & over silver time -> BRONZE Victory shared across both co-op commanders
    const causeway = makeGauntletSim({
      operationId: 'gauntlet_causeway',
      loadout: 'stealth_specops',
      players: 2,
      seed: 21432,
    });
    const tgCauseway = causeway.tacticalGauntlet;
    assert.ok(tgCauseway);
    stepTicks(causeway, 20);

    const wSapper = causeway.units.find((u) => tgCauseway.isPlayerTeam(u.team) && u.type === 'engineer');
    assert.ok(wSapper);
    const blownCauses = causeway.worldMechanics.bridges.filter((b) => b.state === 'destroyed');
    assert.equal(blownCauses.length, 2, 'gauntlet_causeway starts with 2 blown Holo-Bridges');
    for (const br of blownCauses) {
      assert.ok(br.kioskX !== undefined && br.kioskZ !== undefined);
      wSapper.x = br.kioskX;
      wSapper.z = br.kioskZ;
      assert.equal(
        causeway.executeNetCommand(wSapper.team, 'hackBridge', {
          unitIds: [wSapper.id],
          bridgeId: br.id,
        }),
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
      causeway.executeNetCommand(wSapper.team, 'captureLandmark', {
        unitIds: [wSapper.id],
        landmarkId: cwSkydrop.id,
      });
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
    assert.deepEqual(matchWinner(causeway).winningTeams, [0, 1], '2P Co-op victory credits both commanders');
  });

  // =========================================================================
  // 4. 2P Co-op Squad Split, P2P SNAP Parity, Save/Load & Replay v2 Seeks
  // =========================================================================

  test('2P Co-op squad split, host-authoritative P2P SNAP parity, Save/Restore, and Replay v2 seeks hold across operations', async () => {
    // 4a. All 3 loadouts split cleanly across 2P Co-op allied teams
    for (const loadout of ['combined_arms', 'stealth_specops', 'heavy_breacher'] as const) {
      const split = splitGauntletLoadout(loadout, 2);
      const spec = getGauntletLoadoutSpec(loadout);
      assert.equal(split.length, 2);
      assert.equal(split[0].length + split[1].length, spec.totalUnits);
      const sim2p = makeGauntletSim({
        operationId: 'gauntlet_causeway',
        loadout,
        players: 2,
        seed: 21440,
      });
      assert.ok(sim2p.tacticalGauntlet);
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
    assert.ok(hostSim.tacticalGauntlet && guestSim.tacticalGauntlet);

    const mesh = makeModeP2PMesh('AlphaLead', 'BravoCoop', 'GAUNTLET-E2E');
    mesh.connectGuest();
    const guestSync: { seq: number; lastSnap: Parameters<typeof reconstructFullNetSnapshot>[0] | null } = {
      seq: 0,
      lastSnap: null,
    };
    mesh.guestNet.onSnapshot = (snap) => {
      guestSync.seq++;
      guestSync.lastSnap = reconstructFullNetSnapshot(
        guestSync.lastSnap as Parameters<typeof reconstructFullNetSnapshot>[0],
        snap as Parameters<typeof reconstructFullNetSnapshot>[1]
      );
      guestSim.applyNetSnapshot(guestSync.lastSnap, 1);
    };

    mesh.hostNet.broadcastSnapshot(asNetSim(hostSim), { force: true, now: 1000 });
    for (let step = 0; step < 10; step++) {
      stepTicks(hostSim, 20);
      mesh.hostNet.broadcastSnapshot(asNetSim(hostSim), { now: 1000 + (step + 1) * 100 });
    }
    assert.ok(guestSync.seq >= 10);

    // Trigger Sapper bridge hack + checkpoint + blackout on host and sync delta snapshot to guest
    const baseSnap = deepClone(hostSim.packNetSnapshot(0));
    const sapper = hostSim.units.find((u) => hostSim.tacticalGauntlet?.isPlayerTeam(u.team) && u.type === 'engineer');
    const blownBridge = hostSim.worldMechanics.bridges.find((b) => b.state === 'destroyed');
    const cp0 = hostSim.tacticalGauntlet.checkpoints[0];
    assert.ok(sapper && blownBridge && blownBridge.kioskX !== undefined && blownBridge.kioskZ !== undefined && cp0);
    sapper.x = blownBridge.kioskX;
    sapper.z = blownBridge.kioskZ;
    hostSim.executeNetCommand(sapper.team, 'hackBridge', {
      unitIds: [sapper.id],
      bridgeId: blownBridge.id,
    });
    const scout = hostSim.units.find((u) => hostSim.tacticalGauntlet?.isPlayerTeam(u.team) && u.type === 'scout');
    assert.ok(scout);
    scout.x = cp0.x;
    scout.z = cp0.z;
    stepTicks(hostSim, 20);

    const deltaSnap = deepClone(hostSim.packNetSnapshot(0, baseSnap));
    assert.equal((deltaSnap as unknown as Record<string, unknown>).delta, true);
    const rebuilt = reconstructFullNetSnapshot(baseSnap, deltaSnap);
    assert.equal(guestSim.applyNetSnapshot(rebuilt, 100), true);

    assert.deepEqual(guestSim.tacticalGauntlet.getState(), hostSim.tacticalGauntlet.getState());
    assert.deepEqual(guestSim.tacticalGauntlet.getAllSectors(), hostSim.tacticalGauntlet.getAllSectors());
    assert.equal(
      guestSim.worldMechanics.bridges.find((b) => b.id === blownBridge.id)?.state,
      'holo',
      'Guest syncs Holo-Bridge state'
    );
    assert.equal(getGauntletHudViewState(asHudSim(guestSim), 1).checkpoints[0].reached, true);
    assertNoNaNsInModeSim(guestSim, 'p2p-guest-end');

    // 4c. Save / Restore + Replay v2 seek determinism across all 3 operations
    const replayOps: Array<{ operationId: string; loadout: GauntletLoadoutId; players: number; seed: number }> = [
      { operationId: 'gauntlet_blackout', loadout: 'combined_arms', players: 1, seed: 21450 },
      { operationId: 'gauntlet_cryo_pass', loadout: 'heavy_breacher', players: 1, seed: 21451 },
      { operationId: 'gauntlet_causeway', loadout: 'stealth_specops', players: 2, seed: 21452 },
    ];
    for (const cfg of replayOps) {
      const recSim = makeGauntletSim(cfg);
      const slots = makeGauntletSlots(cfg.players);
      await runReplaySeekRoundtrip({
        recSim,
        pbSim: makeGauntletSim(cfg),
        header: {
          mapId: cfg.operationId,
          seed: cfg.seed,
          gameMode: 'tactical_gauntlet',
          gauntletConfig: recSim.gauntletConfig,
          matchConfig: {
            mapId: cfg.operationId,
            seed: cfg.seed,
            gameMode: 'tactical_gauntlet',
            gauntletConfig: recSim.gauntletConfig,
            slots,
          },
        },
        totalTicks: 400,
        seekTicks: [300, 100, 400],
        checkpointInterval: 100,
        label: cfg.operationId,
        onTick: (t, sim, rec) => {
          if (t === 100) {
            const cp = sim.tacticalGauntlet?.checkpoints[0];
            assert.ok(cp);
            const p0Ids = sim.units.filter((u) => u.team === 0 && u.hp > 0).map((u) => u.id);
            const payload = { unitIds: p0Ids, x: cp.x, z: cp.z, attackMove: true };
            sim.executeNetCommand(0, 'issueMove', payload);
            rec.recordCommand(sim.tick, 0, 'issueMove', payload);
          }
        },
      });

      // Save / Restore parity at tick 400
      const saved = deepClone(recSim.serializeState());
      const restored = makeGauntletSim(cfg);
      assert.equal(restored.restoreState(saved), true);
      assert.equal(checkpointHash(restored), checkpointHash(recSim));
    }
  });

  // =========================================================================
  // 5. WebMCP Readout Contract, Cross-Mode Isolation & Strict FoW Non-Leak
  // =========================================================================

  test('WebMCP get_match_status & get_tactical_snapshot expose Gauntlet readouts with strict FoW and zero cross-mode leakage', async () => {
    // 5a. Skirmish, Siege Protocol, Doomsday Protocol, Nomadic Protocol, and Monolith Siege remain untouched
    await assertWebMcpModeIsolation('gauntlet', [
      'skirmish',
      'siege_protocol',
      'superweapon_race',
      'nomadic_mcv',
      'monolith_siege',
    ]);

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

    const { bridge, call, state: mcpState } = makeFogToggleWebMcp(sim);

    // Trigger an alarm on a far hostile sector while keeping its tiles strictly unexplored/shrouded to player 0
    const tg = sim.tacticalGauntlet;
    assert.ok(tg);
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

    interface GauntletMcpReadout {
      operationId: string;
      loadoutId: string;
      difficulty: string;
      outcome: string;
      squadAlive: number;
      squadStart: number;
      checkpointsClaimed: number;
      checkpointsTotal: number;
      projectedMedal: string;
      medalBreakdown: { medal: string } | null;
      primaryCompleted: number;
      primaryTotal: number;
      secondaryCompleted: number;
      secondaryTotal: number;
      objectives: unknown[];
      alertedSectors: number;
      visibleAlertedSectors: Array<{ id: string }>;
      checkpoints: Array<{ id: string; revealed: boolean; x: number | null; z: number | null }>;
    }
    const getGauntlet = (res: Record<string, unknown>): GauntletMcpReadout => res.gauntlet as GauntletMcpReadout;

    const status = await call('get_match_status');
    const tac = await call('get_tactical_snapshot');
    const hud = getGauntletHudViewState(asHudSim(sim), 0, [], false);
    const statusG = getGauntlet(status);
    const tacG = getGauntlet(tac);

    assert.equal(status.gameMode, 'tactical_gauntlet');
    assert.equal((tac.match as Record<string, unknown>).gameMode, 'tactical_gauntlet');
    assert.deepEqual(tacG, statusG, 'get_tactical_snapshot & get_match_status gauntlet summaries match');

    assert.equal(statusG.operationId, 'gauntlet_blackout');
    assert.equal(statusG.loadoutId, 'stealth_specops');
    assert.equal(statusG.difficulty, 'hard');
    assert.equal(statusG.outcome, 'ongoing');
    assert.equal(statusG.squadAlive, hud.squadAlive);
    assert.equal(statusG.squadStart, hud.squadInitial);
    assert.equal(statusG.checkpointsClaimed, 0);
    assert.equal(statusG.checkpointsTotal, tg.checkpoints.length);
    assert.equal(statusG.projectedMedal, hud.medalPace);
    assert.equal(statusG.primaryCompleted, hud.primaryCompleted);
    assert.equal(statusG.primaryTotal, hud.primaryTotal);
    assert.equal(statusG.secondaryCompleted, hud.secondaryCompleted);
    assert.equal(statusG.secondaryTotal, hud.secondaryTotal);
    assert.equal(statusG.objectives.length, tg.objectives.length);

    // Strict FoW: unseen sector alarm, unseen Hostile Garrison units/buildings, and unreached checkpoint coords stay hidden
    assert.equal(statusG.alertedSectors, 0, 'Unseen sector alarm never leaks in alertedSectors');
    assert.deepEqual(statusG.visibleAlertedSectors, []);
    const cpSummaryHidden = statusG.checkpoints.find((c) => c.id === farCp.id);
    assert.ok(cpSummaryHidden);
    assert.equal(cpSummaryHidden.revealed, false);
    assert.equal(cpSummaryHidden.x, null, 'Unexplored unreached checkpoint x masked');
    assert.equal(cpSummaryHidden.z, null, 'Unexplored unreached checkpoint z masked');

    // Explored-only shroud (FOG_EXPLORED) also hides live sector alarm state
    sim.teamFogs[0].grid[secTz * MAP_SIZE + secTx] = FOG_EXPLORED;
    const shroudStatus = getGauntlet(await call('get_match_status'));
    assert.equal(shroudStatus.alertedSectors, 0, 'Explored-only shroud hides live sector alarm');

    // Unseen hostile units/buildings never leak in visibleEnemies
    const hostileCitadel = sim.buildings.find((b) => b.team === 1 && b.type === 'yard');
    assert.ok(hostileCitadel);
    for (let dz = 0; dz < hostileCitadel.h; dz++) {
      for (let dx = 0; dx < hostileCitadel.w; dx++) {
        sim.teamFogs[0].grid[(hostileCitadel.tz + dz) * MAP_SIZE + (hostileCitadel.tx + dx)] = FOG_UNEXPLORED;
      }
    }
    const visibleEnemies = (await call('get_visible_enemies')) as { buildings: Array<{ id: number }> };
    assert.equal(
      visibleEnemies.buildings.some((b) => b.id === hostileCitadel.id),
      false,
      'Unseen Hostile Citadel never leaks in get_visible_enemies'
    );
    const tacEnemies = tac.visibleEnemies as { buildings: Array<{ id: number }> };
    assert.equal(
      tacEnemies.buildings.some((b) => b.id === hostileCitadel.id),
      false,
      'Unseen Hostile Citadel never leaks in get_tactical_snapshot'
    );

    // Observer (-1) sees all alerted sectors & unmasked checkpoints
    mcpState.localTeam = -1;
    mcpState.observing = true;
    const obsStatus = getGauntlet(await call('get_match_status'));
    assert.equal(obsStatus.alertedSectors, 1);
    assert.equal(obsStatus.visibleAlertedSectors[0].id, 'sec_megaplex_citadel');
    assert.equal(obsStatus.checkpoints.find((c) => c.id === farCp.id)?.revealed, true);

    // Replay POV (localTeam = 0, observing = true, ignoreFog = false) strictly restores Team 0 FoW
    mcpState.localTeam = 0;
    const povStatus = getGauntlet(await call('get_match_status'));
    assert.equal(povStatus.alertedSectors, 0);
    assert.equal(povStatus.checkpoints.find((c) => c.id === farCp.id)?.revealed, false);

    // ignoreFog = true reveals alerted sectors & checkpoints in get_tactical_snapshot
    mcpState.ignoreFog = true;
    const unmaskedTac = getGauntlet(await call('get_tactical_snapshot'));
    assert.equal(unmaskedTac.alertedSectors, 1);
    assert.equal(unmaskedTac.checkpoints.find((c) => c.id === farCp.id)?.revealed, true);

    // Legitimately scouting the sector (FOG_VISIBLE) reveals the sector alarm under normal player FoW
    mcpState.ignoreFog = false;
    mcpState.observing = false;
    sim.teamFogs[0].grid[secTz * MAP_SIZE + secTx] = FOG_VISIBLE;
    const visibleAlarmStatus = getGauntlet(await call('get_match_status'));
    const visibleAlarmHud = getGauntletHudViewState(asHudSim(sim), 0, [], false);
    assert.equal(visibleAlarmStatus.alertedSectors, 1);
    assert.equal(visibleAlarmStatus.alertedSectors, visibleAlarmHud.alertedSectors);

    // End screen keeps get_match_status registered with final Victory + Medal breakdown
    for (const pwr of sim.buildings.filter((b) => b.team === 1 && b.type === 'power')) {
      sim.damageBuilding(pwr, 9999, null);
    }
    sim.damageBuilding(hostileCitadel, 99999, null);
    sim._cleanupDead();
    stepTicks(sim, 2);
    assert.equal(sim.gameOver, true);
    assert.equal(sim.victoryReason, 'gauntlet_victory');

    const endedStatus = await assertEndedWebMcpStatus(bridge, call, 'tactical_gauntlet', 'victory');
    const endedG = getGauntlet(endedStatus);
    assert.equal(endedG.outcome, 'victory');
    assert.ok(['gold', 'silver', 'bronze'].includes(endedG.projectedMedal));
    assert.ok(endedG.medalBreakdown !== null);
    assert.equal(endedG.medalBreakdown.medal, endedG.projectedMedal);

    bridge.destroy();
  });
});
