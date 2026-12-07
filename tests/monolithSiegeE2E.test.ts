import { describe, test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { MAP_SIZE } from '../src/engine/math.js';
import { SIM_DT } from '../src/game/config.js';
import { FOG_EXPLORED, FOG_UNEXPLORED, FOG_VISIBLE } from '../src/game/fogOfWar.js';
import type { MonolithSiegeConfig } from '../src/game/types.js';
import { getMonolithSiegeViewState } from '../src/ui/hud.js';
import { deepClone, stepSeconds, stepTicks } from './testModeHelpers.js';
import {
  asHudSim,
  assertEndedWebMcpStatus,
  assertNoNaNsInModeSim,
  assertWebMcpModeIsolation,
  checkpointHash,
  makeFogToggleWebMcp,
  makeGuestOnlineWebMcp,
  makeMonolithSim,
  makeMonolithSlots,
  matchWinner,
  runHostGuestSnapshotSync,
  runReplaySeekRoundtrip,
} from './modeBatchHelpers.js';

describe('Monolith Siege E2E Balance Soak, Sync Parity & WebMCP Readouts (#199)', () => {
  // =========================================================================
  // 1. Headless AI vs AI Soak Across Signature Maps & Skirmish Fallback
  // =========================================================================

  test('1v1 & 1v2 AI vs AI soak on monolith_citadel, iron_bastion, and Skirmish fallback stays deterministic with zero NaNs', () => {
    const configs: Array<{
      label: string;
      mapId: string;
      def: number;
      atk: number;
      tier: MonolithSiegeConfig['citadelTier'];
      seed: number;
      ticks: number;
    }> = [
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
      {
        label: '1v1-iron_bastion',
        mapId: 'iron_bastion',
        def: 1,
        atk: 1,
        tier: 'standard',
        seed: 1993,
        ticks: 1200,
      },
      {
        label: '1v2-iron_bastion',
        mapId: 'iron_bastion',
        def: 1,
        atk: 2,
        tier: 'fortified',
        seed: 1994,
        ticks: 1100,
      },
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
      const slots = makeMonolithSlots(cfg.def, cfg.atk, 'brutal');
      const monolithSiegeConfig: Partial<MonolithSiegeConfig> = {
        siegeDurationSec: 900,
        citadelTier: cfg.tier,
        defenderResources: 'boosted',
      };
      const simA = makeMonolithSim({
        mapId: cfg.mapId,
        seed: cfg.seed,
        enableAI: true,
        slots,
        monolithSiegeConfig,
      });
      const simB = makeMonolithSim({
        mapId: cfg.mapId,
        seed: cfg.seed,
        enableAI: true,
        slots,
        monolithSiegeConfig,
      });

      assert.ok(simA.monolithSiege);
      const msInit = simA.monolithSiege.getState();
      assert.equal(msInit.defenderTeams.length, cfg.def, `${cfg.label}: defender team count`);
      assert.equal(msInit.attackerTeams.length, cfg.atk, `${cfg.label}: attacker team count`);
      assert.ok(msInit.integrity.outerBaileyTotal >= 12, `${cfg.label}: outer bailey stamped`);
      assert.ok(msInit.integrity.innerKeepTotal >= 4, `${cfg.label}: inner keep stamped`);

      for (let t = 0; t < cfg.ticks; t++) {
        simA.step(SIM_DT);
        simB.step(SIM_DT);
        if (t % 400 === 0) {
          assertNoNaNsInModeSim(simA, `${cfg.label}@${t}`);
        }
      }

      assertNoNaNsInModeSim(simA, `${cfg.label}@end`);
      assert.equal(simA.rng.state, simB.rng.state, `${cfg.label}: deterministic RNG`);
      assert.equal(checkpointHash(simA), checkpointHash(simB), `${cfg.label}: deterministic checkpoint hash`);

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
      slots: makeMonolithSlots(1, 2, 'hard'),
      monolithSiegeConfig: {
        siegeDurationSec: 900,
        citadelTier: 'standard',
        defenderResources: 'boosted',
      },
    });
    assert.ok(reliefSim.monolithSiege);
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
    const reliefOutcome = matchWinner(reliefSim);
    assert.deepEqual(reliefOutcome.winningTeams, [0]);

    // 2b. Attacker Citadel-fall victory across intact -> outer_bailey -> inner_keep -> collapsed
    const fallSim = makeMonolithSim({
      mapId: 'iron_bastion',
      seed: 19911,
      enableAI: false,
      slots: makeMonolithSlots(1, 2, 'hard'),
      monolithSiegeConfig: {
        siegeDurationSec: 1200,
        citadelTier: 'fortified',
        defenderResources: 'standard',
      },
    });
    assert.ok(fallSim.monolithSiege);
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
    const fallOutcome = matchWinner(fallSim);
    assert.deepEqual(fallOutcome.winningTeams, [1, 2]);
  });

  // =========================================================================
  // 3. Save/Load, Replay v2 Seek Determinism & P2P Snapshot Parity
  // =========================================================================

  test('Save/Load, Replay v2 backward/forward seek, and host-authoritative P2P snapshot parity hold in Monolith Siege', async () => {
    const slots = makeMonolithSlots(1, 2, 'hard');
    const cfg: Partial<MonolithSiegeConfig> = {
      siegeDurationSec: 1200,
      citadelTier: 'fortified',
      defenderResources: 'boosted',
    };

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
    assert.equal(restored.restoreState(deepClone(saved)), true);
    assert.equal(restored.gameMode, 'monolith_siege');
    assert.equal(checkpointHash(restored), checkpointHash(simA));
    stepTicks(simA, 200);
    stepTicks(restored, 200);
    assert.equal(checkpointHash(restored), checkpointHash(simA));
    assert.ok(restored.monolithSiege && simA.monolithSiege);
    assert.deepEqual(restored.monolithSiege.getState(), simA.monolithSiege.getState());
    assertNoNaNsInModeSim(restored, 'save-restore-end');

    // 3b. Host-authoritative P2P full + delta snapshot parity + Guest WebMCP readout
    const hostSim = makeMonolithSim({
      mapId: 'iron_bastion',
      seed: 19921,
      enableAI: true,
      slots: makeMonolithSlots(1, 1, 'hard'),
      monolithSiegeConfig: cfg,
      localTeam: 0,
    });
    const guestSim = makeMonolithSim({
      mapId: 'iron_bastion',
      seed: 19921,
      enableAI: false,
      slots: makeMonolithSlots(1, 1, 'hard'),
      monolithSiegeConfig: cfg,
      localTeam: 1,
      isNetClient: true,
    });

    runHostGuestSnapshotSync(hostSim, guestSim, {
      hostCallsign: 'HostCitadel',
      guestCallsign: 'GuestSieger',
      roomCode: 'MONOLITH-E2E',
    });
    assert.ok(hostSim.monolithSiege && guestSim.monolithSiege);
    const hostMs = hostSim.monolithSiege.getState();
    const guestMs = guestSim.monolithSiege.getState();
    assert.equal(guestMs.siegeDurationSec, hostMs.siegeDurationSec);
    assert.equal(guestMs.citadelTier, hostMs.citadelTier);
    assert.ok(Math.abs(guestMs.clockRemainingSec - hostMs.clockRemainingSec) <= 0.05);
    assert.deepEqual(guestMs.integrity, hostMs.integrity);
    assertNoNaNsInModeSim(guestSim, 'p2p-guest-end');

    const guestMcp = makeGuestOnlineWebMcp(guestSim, { localTeam: 1, lastSnapshotAt: 1000, rttMs: 18, now: 1050 });
    const gStatus = await guestMcp.call('get_match_status');
    const gTac = await guestMcp.call('get_tactical_snapshot');
    const gMs = gStatus.monolithSiege as Record<string, unknown>;
    assert.equal(gStatus.mode, 'multiplayer');
    assert.equal(gStatus.gameMode, 'monolith_siege');
    assert.equal(gMs.role, 'attacker');
    assert.equal(gMs.citadelRevealed, false);
    assert.equal(gMs.citadelCenter, null, 'Guest Attacker cannot see unscouted Citadel');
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
    const pbSim = makeMonolithSim({
      mapId: 'monolith_citadel',
      seed: 19922,
      enableAI: true,
      slots,
      monolithSiegeConfig: cfg,
    });
    await runReplaySeekRoundtrip({
      recSim,
      pbSim,
      header: {
        mapId: 'monolith_citadel',
        seed: 19922,
        gameMode: 'monolith_siege',
        monolithSiegeConfig: cfg,
        matchConfig: {
          mapId: 'monolith_citadel',
          seed: 19922,
          gameMode: 'monolith_siege',
          monolithSiegeConfig: cfg,
          slots,
        },
      },
      totalTicks: 1200,
      seekTicks: [1000, 400, 1200],
      label: 'monolith-siege',
    });
  });

  // =========================================================================
  // 4. WebMCP Schema Isolation, HUD Parity & Strict FoW Readouts
  // =========================================================================

  test('WebMCP get_match_status & get_tactical_snapshot expose Monolith Siege readouts with strict FoW and zero cross-mode leakage', async () => {
    await assertWebMcpModeIsolation('monolithSiege', ['skirmish', 'siege_protocol', 'superweapon_race', 'nomadic_mcv']);

    // 4e. Monolith Siege 1v2 across Defender, Attacker (FoW-gated), Observer (-1), Replay POV, ignoreFog, and Ended
    const slots = [
      { isHuman: true, faction: 'ironbloom', siegeRole: 'defender' as const, allianceTeam: 1 },
      { isHuman: false, faction: 'glassbone', siegeRole: 'attacker' as const, allianceTeam: 2 },
      { isHuman: false, faction: 'rustborn', siegeRole: 'attacker' as const, allianceTeam: 2 },
    ];
    const sim = makeMonolithSim({
      mapId: 'monolith_citadel',
      seed: 19950,
      enableAI: false,
      slots,
      monolithSiegeConfig: {
        siegeDurationSec: 900,
        citadelTier: 'fortified',
        defenderResources: 'abundant',
      },
    });
    assert.ok(sim.monolithSiege);

    const { bridge, call, state: mcpState } = makeFogToggleWebMcp(sim);

    // Defender view: full Citadel coordinates & parity with Topbar Siege Clock HUD
    const defStatus = await call('get_match_status');
    const defTac = await call('get_tactical_snapshot');
    const defMs = defStatus.monolithSiege as Record<string, unknown>;
    const defHud = getMonolithSiegeViewState(asHudSim(sim), 0, false);
    assert.ok(defHud);
    assert.equal(defStatus.gameMode, 'monolith_siege');
    assert.equal((defTac.match as Record<string, unknown>).gameMode, 'monolith_siege');
    assert.deepEqual(defTac.monolithSiege, defStatus.monolithSiege);
    assert.equal(defMs.role, 'defender');
    assert.equal(defMs.siegeDurationSec, 900);
    assert.equal(defMs.citadelTier, 'fortified');
    assert.equal(defMs.defenderResources, 'abundant');
    assert.equal(defMs.breachPhase, 'intact');
    assert.equal(defMs.citadelIntegrityPct, defHud.totalPct);
    assert.equal(defMs.outerBaileyPct, defHud.outerPct);
    assert.equal(defMs.innerKeepPct, defHud.keepPct);
    assert.equal(defMs.citadelRevealed, true);
    assert.ok(defMs.citadelCenter !== null);
    assert.deepEqual(defMs.defenderTeams, [0]);
    assert.deepEqual(defMs.attackerTeams, [1, 2]);

    // Attacker (team 1) with unexplored Citadel: citadelCenter strictly masked, integrity % matches HUD
    mcpState.localTeam = 1;
    sim.teamFogs[1].grid.fill(FOG_UNEXPLORED);
    const atkBlindStatus = await call('get_match_status');
    const atkBlindTac = await call('get_tactical_snapshot');
    const atkBlindMs = atkBlindStatus.monolithSiege as Record<string, unknown>;
    const atkHudBlind = getMonolithSiegeViewState(asHudSim(sim), 1, false);
    assert.ok(atkHudBlind);
    assert.equal(atkBlindMs.role, 'attacker');
    assert.equal(atkBlindMs.citadelRevealed, false);
    assert.equal(atkBlindMs.citadelCenter, null, 'Unexplored Citadel center never leaks to Attacker');
    assert.equal((atkBlindTac.monolithSiege as Record<string, unknown>).citadelCenter, null);
    assert.equal(atkBlindMs.citadelIntegrityPct, atkHudBlind.totalPct);
    assert.equal(atkBlindMs.outerBaileyPct, atkHudBlind.outerPct);
    assert.equal(atkBlindMs.innerKeepPct, atkHudBlind.keepPct);

    // Attacker legitimately explores Citadel center -> revealed cleanly
    const cc = sim.monolithSiege.citadelCenter;
    assert.ok(cc);
    sim.teamFogs[1].grid[cc.tz * MAP_SIZE + cc.tx] = FOG_EXPLORED;
    const atkExploredStatus = await call('get_match_status');
    const atkExploredMs = atkExploredStatus.monolithSiege as Record<string, unknown>;
    assert.equal(atkExploredMs.citadelRevealed, true);
    assert.equal((atkExploredMs.citadelCenter as { tx: number; tz: number }).tx, cc.tx);
    assert.equal((atkExploredMs.citadelCenter as { tx: number; tz: number }).tz, cc.tz);

    // Reset team 2 fog to unexplored for Replay POV vs Observer vs ignoreFog checks
    mcpState.localTeam = 2;
    sim.teamFogs[2].grid.fill(FOG_UNEXPLORED);
    const atk2Blind = (await call('get_match_status')).monolithSiege as Record<string, unknown>;
    assert.equal(atk2Blind.citadelRevealed, false);
    assert.equal(atk2Blind.citadelCenter, null);

    // Observer (-1) sees full Citadel intel
    mcpState.localTeam = -1;
    mcpState.observing = true;
    const obsStatus = (await call('get_match_status')).monolithSiege as Record<string, unknown>;
    assert.equal(obsStatus.role, 'observer');
    assert.equal(obsStatus.citadelRevealed, true);
    assert.ok(obsStatus.citadelCenter !== null);

    // Replay POV (localTeam = 2, ignoreFog = false) enforces Attacker FoW strictly
    mcpState.localTeam = 2;
    const povStatus = (await call('get_match_status')).monolithSiege as Record<string, unknown>;
    assert.equal(povStatus.role, 'attacker');
    assert.equal(povStatus.citadelRevealed, false);
    assert.equal(povStatus.citadelCenter, null);

    // ignoreFog = true reveals Citadel center
    mcpState.ignoreFog = true;
    const unmaskedTac = (await call('get_tactical_snapshot')).monolithSiege as Record<string, unknown>;
    assert.equal(unmaskedTac.citadelRevealed, true);
    assert.ok(unmaskedTac.citadelCenter !== null);

    // Breach outer bailey + advance clock -> integrity & breachPhase stay synced with HUD
    mcpState.ignoreFog = false;
    mcpState.observing = false;
    mcpState.localTeam = 0;
    const outerIds = sim.monolithSiege.outerBaileyBaseline.map((e) => e.id);
    for (let i = 0; i < Math.ceil(outerIds.length * 0.45); i++) {
      const b = sim.buildingById.get(outerIds[i]);
      if (b) b.hp = 0;
    }
    sim._cleanupDead();
    stepSeconds(sim, 5);
    const breachedStatus = (await call('get_match_status')).monolithSiege as Record<string, unknown>;
    const breachedHud = getMonolithSiegeViewState(asHudSim(sim), 0, false);
    assert.ok(breachedHud);
    assert.equal(breachedStatus.breachPhase, 'outer_bailey');
    assert.equal(breachedStatus.outerBaileyPct, breachedHud.outerPct);
    assert.equal(breachedStatus.citadelIntegrityPct, breachedHud.totalPct);

    // End screen keeps get_match_status registered with final Monolith Siege readout
    sim.monolithSiege.clockRemainingSec = 0.2;
    stepSeconds(sim, 0.5);
    assert.equal(sim.gameOver, true);
    assert.equal(sim.victoryReason, 'orbital_relief');
    const endedStatus = await assertEndedWebMcpStatus(bridge, call, 'monolith_siege', 'victory');
    const endedMs = endedStatus.monolithSiege as Record<string, unknown>;
    assert.equal(endedMs.reliefArrived, true);
    assert.equal(endedMs.timeRemainingSec, 0);

    // Ensure FOG_VISIBLE constant also remains valid if used for live-vision check
    sim.teamFogs[2].grid[cc.tz * MAP_SIZE + cc.tx] = FOG_VISIBLE;
    mcpState.localTeam = 2;
    const endedAtkSpot = await call('get_match_status');
    assert.equal((endedAtkSpot.monolithSiege as Record<string, unknown>).citadelRevealed, true);
    assert.equal(endedAtkSpot.localResult, 'defeat');

    bridge.destroy();
  });
});
