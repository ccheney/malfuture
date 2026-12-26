import { describe, test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { MAP_SIZE, TILE_SIZE, WORLD_SIZE } from '../src/engine/math.js';
import { BUILDINGS, SIM_DT } from '../src/game/config.js';
import { FOG_EXPLORED, FOG_UNEXPLORED, FOG_VISIBLE } from '../src/game/fogOfWar.js';
import type { NomadicConfig } from '../src/game/types.js';
import { deepClone, stepSeconds } from './testModeHelpers.js';
import {
  asNetSim,
  assertEndedWebMcpStatus,
  assertNoNaNsInModeSim,
  assertWebMcpModeIsolation,
  checkpointHash,
  clearLocalReservesAround,
  deployStartingMcv,
  makeFfaSlots,
  makeFogToggleWebMcp,
  makeGuestOnlineWebMcp,
  makeModeP2PMesh,
  makeNomadicSim,
  runReplaySeekRoundtrip,
  wireAndLaunchTwoPeerMatch,
} from './modeBatchHelpers.js';

describe('Nomadic Protocol E2E, Multi-Relocation Soak & WebMCP Readouts (#204)', () => {
  // =========================================================================
  // 1. Headless Multi-Relocation Soak (2P & 4P Caravan Wastes + Skirmish Map)
  // =========================================================================

  test('2P AI vs AI soak on caravan_wastes achieves multiple relocations, Oasis Blooms, determinism, and zero NaNs', () => {
    const slots = [
      { isHuman: false, faction: 'ironbloom', difficulty: 'hard', allianceTeam: 1 },
      { isHuman: false, faction: 'rustborn', difficulty: 'hard', allianceTeam: 2 },
    ];
    const nomadicConfig: Partial<NomadicConfig> = { depletionRate: 'extreme', suddenDeathMcv: true, buildingCap: 12 };
    const simA = makeNomadicSim({
      mapId: 'caravan_wastes',
      players: 2,
      seed: 2041,
      enableAI: true,
      slots,
      nomadicConfig,
    });
    const simB = makeNomadicSim({
      mapId: 'caravan_wastes',
      players: 2,
      seed: 2041,
      enableAI: true,
      slots,
      nomadicConfig,
    });
    assert.ok(simA.nomadic);

    const maxTicks = 11000; // up to 550s (9+ minutes) of simulated Nomadic gameplay
    let sawOasisBloom = false;
    let sawMultiRelocation = false;

    for (let t = 0; t < maxTicks; t++) {
      simA.step(SIM_DT);
      simB.step(SIM_DT);
      if (t % 400 === 0) {
        assertNoNaNsInModeSim(simA, `2P-caravan@${t}`);
      }
      const st = simA.nomadic.getState();
      if (st.director.oasisBloomsTriggered >= 1) sawOasisBloom = true;
      if (st.totalRelocations >= 2) sawMultiRelocation = true;
      if (simA.gameOver || (sawOasisBloom && sawMultiRelocation && t >= 4000)) {
        break;
      }
    }

    assertNoNaNsInModeSim(simA, '2P-caravan-end');
    assert.equal(simA.rng.state, simB.rng.state, '2P caravan_wastes soak RNG deterministic');
    assert.equal(checkpointHash(simA), checkpointHash(simB), '2P checkpoint hashes match');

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
    const slots = makeFfaSlots({ difficulty: 'hard' });
    const sim = makeNomadicSim({
      mapId: 'caravan_wastes',
      players: 4,
      seed: 4042,
      enableAI: true,
      slots,
      nomadicConfig: { depletionRate: 'extreme', suddenDeathMcv: true, buildingCap: 10 },
    });
    assert.ok(sim.nomadic);

    const maxTicks = 9600; // 480s = 8 minutes
    for (let t = 0; t < maxTicks && !sim.gameOver; t++) {
      sim.step(SIM_DT);
      if (t % 400 === 0) assertNoNaNsInModeSim(sim, `4P-caravan@${t}`);
      const st = sim.nomadic.getState();
      if (st.totalRelocations >= 3 && st.director.oasisBloomsTriggered >= 2 && t >= 4200) {
        break;
      }
    }

    assertNoNaNsInModeSim(sim, '4P-caravan-end');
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
      { isHuman: false, faction: 'aurelia', difficulty: 'hard', allianceTeam: 1 },
      { isHuman: false, faction: 'glassbone', difficulty: 'hard', allianceTeam: 2 },
    ];
    const sim = makeNomadicSim({
      mapId: 'rustbasin',
      players: 2,
      seed: 2043,
      enableAI: true,
      slots,
      nomadicConfig: { depletionRate: 'extreme', suddenDeathMcv: true, buildingCap: 12 },
    });
    assert.ok(sim.nomadic);

    const maxTicks = 10000;
    for (let t = 0; t < maxTicks && !sim.gameOver; t++) {
      sim.step(SIM_DT);
      if (t % 400 === 0) assertNoNaNsInModeSim(sim, `2P-rustbasin@${t}`);
      const st = sim.nomadic.getState();
      if (st.totalRelocations >= 2 && st.director.oasisBloomsTriggered >= 1 && t >= 3600) {
        break;
      }
    }

    assertNoNaNsInModeSim(sim, '2P-rustbasin-end');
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
      { isHuman: true, faction: 'ironbloom', allianceTeam: 1 },
      { isHuman: true, faction: 'aurelia', allianceTeam: 2 },
      { isHuman: true, faction: 'rustborn', allianceTeam: 3 },
    ];
    const sim = makeNomadicSim({
      mapId: 'caravan_wastes',
      players: 3,
      seed: 2044,
      enableAI: false,
      slots,
      nomadicConfig: { suddenDeathMcv: true },
    });
    assert.ok(sim.nomadic);

    // Team 0 deploys Yard + builds Refinery + Power, then loses Yard -> immediate Sudden Death elimination
    const yard0 = deployStartingMcv(sim, 0, 60);
    const ref0 = sim.placeBuilding(0, 'refinery', yard0.tx + 4, yard0.tz, {
      free: true,
      instant: true,
    });
    assert.ok(ref0);
    assert.equal(sim.teams[0].defeated, false);

    sim.damageBuilding(yard0, yard0.hp + 500);
    sim.step(SIM_DT);
    assert.equal(sim.teams[0].defeated, true, 'Team 0 eliminated immediately when last Yard dies with 0 MCVs');
    assert.equal(sim.nomadic.getState().teamStats[0].suddenDeathEliminated, true);
    assert.equal(sim.gameOver, false, 'Match continues while Teams 1 and 2 remain alive');

    // Team 1 deploys Yard and builds a Power plant, then packs back into an MCV in transit;
    // killing the sole MCV in transit eliminates Team 1 and leaves Team 2 victorious!
    const yard1 = deployStartingMcv(sim, 1, 60);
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
    const nomadicConfig: Partial<NomadicConfig> = {
      depletionRate: 'extreme',
      suddenDeathMcv: true,
      maxYardCount: 1,
      buildingCap: 12,
      packDurationSec: 4.0,
      salvageRefundMult: 0.85,
    };
    const mesh = makeModeP2PMesh('HostCaravan', 'GuestCaravan', 'NOMAD-E2E');
    const { hostNet } = mesh;
    hostNet.lobbyState = hostNet._buildInitialLobbyState({
      mapId: 'caravan_wastes',
      playerCount: 2,
      gameMode: 'nomadic_mcv',
      nomadicConfig,
    });
    mesh.connectGuest();

    const { hostSim: hSim, guestSim: gSim } = wireAndLaunchTwoPeerMatch(mesh, 'caravan_wastes', { players: 2 });
    assert.ok(hSim.nomadic && gSim.nomadic);

    // Deploy Team 0 MCV, let it finish, then save/restore mid-pack + Oasis Bloom
    const mcv0 = hSim.units.find((u) => u.team === 0 && u.type === 'mcv');
    assert.ok(mcv0);
    assert.ok(hSim.executeNetCommand(0, 'deployMcv', { unitIds: [mcv0.id] }));
    stepSeconds(hSim, 3.0);
    const yard0 = hSim.buildings.find((b) => b.team === 0 && b.type === 'yard');
    assert.ok(yard0);
    assert.equal(hSim.executeNetCommand(0, 'packYard', { buildingId: yard0.id }), true);
    stepSeconds(hSim, 1.5);
    const oasis = hSim.nomadic.triggerOasisBloom({ tx: 72, tz: 72 });
    assert.ok(oasis);

    const savedSnap = deepClone(hSim.serializeState());
    const restoredSim = makeNomadicSim({
      mapId: 'caravan_wastes',
      seed: hSim.seed,
      nomadicConfig,
    });
    assert.equal(restoredSim.restoreState(savedSnap), true);
    assert.equal(checkpointHash(restoredSim), checkpointHash(hSim));

    // Sync full P2P snapshot and verify guest WebMCP readout mid-pack
    hostNet.broadcastSnapshot(asNetSim(hSim), { force: true, now: 1000 });
    assert.equal(gSim.gameMode, 'nomadic_mcv');
    const hostState = hSim.nomadic.getState();
    const guestState = gSim.nomadic.getState();
    assert.deepEqual(guestState, {
      ...hostState,
      teamStats: {
        ...hostState.teamStats,
        0: { ...hostState.teamStats[0], buildings: 0, nonWallBuildings: 0, yards: 0 },
      },
    });
    assert.ok(!gSim.buildings.some((b) => b.id === yard0.id), 'the concealed yard stays off the wire');

    const guestMcp = makeGuestOnlineWebMcp(gSim, { localTeam: 1, lastSnapshotAt: 1000, rttMs: 15, now: 1050 });
    const gStatus = await guestMcp.call('get_match_status');
    const gTac = await guestMcp.call('get_tactical_snapshot');
    const gNom = gStatus.nomadic as Record<string, unknown>;

    assert.equal(gStatus.gameMode, 'nomadic_mcv');
    assert.equal(gStatus.mode, 'multiplayer');
    assert.equal((gTac.match as Record<string, unknown>).gameMode, 'nomadic_mcv');
    assert.equal(gNom.mcvStatus, 'transit');
    assert.equal((gNom.activeOases as unknown[]).length, 1);
    assert.equal((gNom.visibleEnemyMcvs as unknown[]).length, 0, 'Guest does not see packing host Yard');
    assert.deepEqual(gTac.nomadic, gStatus.nomadic);
    guestMcp.bridge.destroy();

    // Advance both host & restoredSim past pack completion and verify identical hashes + delta P2P sync
    stepSeconds(hSim, 3.0);
    stepSeconds(restoredSim, 3.0);
    assert.equal(checkpointHash(restoredSim), checkpointHash(hSim));
    hostNet.broadcastSnapshot(asNetSim(hSim), { force: true, now: 2000 });
    assert.equal(gSim.nomadic.teamRelocations[0], 1);
    assertNoNaNsInModeSim(hSim, 'p2p-host-end');
    assertNoNaNsInModeSim(gSim, 'p2p-guest-end');

    // Replay v2 recording with AI + natural Oasis Blooms + backward/forward seek parity
    const aiSlots = [
      { isHuman: false, faction: 'ironbloom', difficulty: 'hard', allianceTeam: 1 },
      { isHuman: false, faction: 'rustborn', difficulty: 'hard', allianceTeam: 2 },
    ];
    await runReplaySeekRoundtrip({
      recSim: makeNomadicSim({ mapId: 'caravan_wastes', seed: 2049, enableAI: true, nomadicConfig, slots: aiSlots }),
      pbSim: makeNomadicSim({ mapId: 'caravan_wastes', seed: 2049, enableAI: true, nomadicConfig, slots: aiSlots }),
      header: {
        mapId: 'caravan_wastes',
        seed: 2049,
        gameMode: 'nomadic_mcv',
        nomadicConfig,
        matchConfig: {
          mapId: 'caravan_wastes',
          seed: 2049,
          gameMode: 'nomadic_mcv',
          nomadicConfig,
          slots: aiSlots,
        },
      },
      totalTicks: 3200,
      seekTicks: [2400, 600, 3200],
      label: 'nomadic',
    });
  });

  // =========================================================================
  // 4. WebMCP Readouts & Strict FoW Gating (Skirmish/Siege/Doomsday Parity)
  // =========================================================================

  test('WebMCP get_match_status & get_tactical_snapshot expose Nomadic readouts with strict FoW and zero cross-mode leakage', async () => {
    await assertWebMcpModeIsolation('nomadic', ['skirmish', 'siege_protocol', 'superweapon_race']);

    // 4d. Nomadic Protocol 4P FFA strict FoW gating across Solo, Observer (-1), Replay POV, ignoreFog, and Ended phase
    const ffaSlots = makeFfaSlots({ humanFirst: true });
    const sim = makeNomadicSim({
      mapId: 'caravan_wastes',
      players: 4,
      seed: 9204,
      slots: ffaSlots,
      nomadicConfig: { depletionRate: 'fast', suddenDeathMcv: true, buildingCap: 14 },
    });
    assert.ok(sim.nomadic);

    const { bridge, call, state: mcpState } = makeFogToggleWebMcp(sim);

    const getNom = (res: Record<string, unknown>) =>
      res.nomadic as {
        mcvStatus: string;
        suddenDeathMcv: boolean;
        buildingCap: number;
        nonWallBuildings: number;
        relocationsCompleted: number;
        localReservePct: number;
        packProgress: number;
        activeOases: Array<{ id: number }>;
        visibleEnemyMcvs: Array<{ id: number; team: number }>;
      };

    // Initial MCV in transit
    const transitStatus = await call('get_match_status');
    assert.equal(transitStatus.gameMode, 'nomadic_mcv');
    assert.equal(getNom(transitStatus).mcvStatus, 'transit');
    assert.equal(getNom(transitStatus).suddenDeathMcv, true);
    assert.equal(getNom(transitStatus).buildingCap, 14);
    assert.equal(getNom(transitStatus).nonWallBuildings, 0);
    assert.equal(getNom(transitStatus).relocationsCompleted, 0);

    // Deploy MCV -> deploying -> settled, and build Refinery -> nonWallBuildings increments
    const mcv0 = sim.units.find((u) => u.team === 0 && u.type === 'mcv');
    assert.ok(mcv0);
    const yard0 = sim.deployMcv(0, mcv0.id);
    assert.ok(yard0);
    const deployingStatus = await call('get_match_status');
    assert.equal(getNom(deployingStatus).mcvStatus, 'deploying');

    stepSeconds(sim, 3.0);
    assert.ok(sim.placeBuilding(0, 'refinery', yard0.tx + 4, yard0.tz, { free: true, instant: true }));
    const settledStatus = await call('get_match_status');
    const settledTac = await call('get_tactical_snapshot');
    assert.equal(getNom(settledStatus).mcvStatus, 'settled');
    assert.equal(getNom(settledStatus).nonWallBuildings, 2);
    assert.ok(getNom(settledStatus).localReservePct >= 75, `Expected high localReservePct at spawn`);
    assert.equal((settledTac.match as Record<string, unknown>).gameMode, 'nomadic_mcv');
    assert.deepEqual(settledTac.nomadic, settledStatus.nomadic);

    // Deplete local reserves -> localReservePct drops near 0
    clearLocalReservesAround(sim, yard0.x, yard0.z, 66, 66);
    const depletedStatus = await call('get_match_status');
    assert.ok(getNom(depletedStatus).localReservePct <= 10, `Expected low localReservePct after depletion`);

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
      getNom(fowHidden).activeOases.some((o) => o.id === exposedOasis.id),
      true
    );
    assert.equal(
      getNom(fowHidden).activeOases.some((o) => o.id === 999),
      false,
      'Unexposed unexplored oasis stays hidden under FoW'
    );
    assert.equal(
      getNom(fowHidden).visibleEnemyMcvs.length,
      0,
      'Unexplored enemy MCV coordinates never leak in get_match_status'
    );
    assert.equal(
      getNom(fowHiddenTac).visibleEnemyMcvs.length,
      0,
      'Unexplored enemy MCV coordinates never leak in get_tactical_snapshot'
    );

    // Explored-only shroud (FOG_EXPLORED) still hides enemy MCV, while live vision + Stealth Park conceals it
    sim.fog.grid[etz * MAP_SIZE + etx] = FOG_EXPLORED;
    assert.equal(getNom(await call('get_match_status')).visibleEnemyMcvs.length, 0, 'Explored-only shroud hides MCV');

    sim.fog.grid[etz * MAP_SIZE + etx] = FOG_VISIBLE;
    mcv1.inStealthPark = true;
    assert.equal(
      getNom(await call('get_match_status')).visibleEnemyMcvs.length,
      0,
      'Concealed enemy MCV in Stealth Bio-Park stays hidden'
    );

    // Live vision & unconcealed -> revealed cleanly (while Team 2 stays hidden)
    mcv1.inStealthPark = false;
    const spotted = getNom(await call('get_match_status'));
    assert.equal(spotted.visibleEnemyMcvs.length, 1);
    assert.equal(spotted.visibleEnemyMcvs[0].id, mcv1.id);
    assert.equal(spotted.visibleEnemyMcvs[0].team, 1);

    // Observer (localTeam = -1) sees ALL oases (including unexposed 999) and ALL enemy MCVs
    mcpState.localTeam = -1;
    mcpState.observing = true;
    const obsStatus = getNom(await call('get_match_status'));
    assert.equal(obsStatus.mcvStatus, 'observer');
    assert.equal(
      obsStatus.activeOases.some((o) => o.id === 999),
      true,
      'Observer sees unexposed oasis'
    );
    assert.ok(obsStatus.visibleEnemyMcvs.length >= 2, 'Observer sees all live MCVs');

    // Replay POV (localTeam = 0, ignoreFog = false) enforces FoW strictly
    mcpState.localTeam = 0;
    const povStatus = getNom(await call('get_match_status'));
    assert.equal(
      povStatus.activeOases.some((o) => o.id === 999),
      false
    );
    assert.equal(
      povStatus.visibleEnemyMcvs.some((m) => m.id === mcv2.id),
      false
    );

    // ignoreFog = true reveals unexposed oasis and all enemy MCVs
    mcpState.ignoreFog = true;
    const unmaskedTac = getNom(await call('get_tactical_snapshot'));
    assert.equal(
      unmaskedTac.activeOases.some((o) => o.id === 999),
      true
    );
    assert.equal(
      unmaskedTac.visibleEnemyMcvs.some((m) => m.id === mcv2.id),
      true
    );
    mcpState.ignoreFog = false;
    mcpState.observing = false;

    // Packing Yard reflects 'packing' and packProgress -> completes relocation -> 'transit'
    assert.equal(sim.startPackYard(0, yard0.id), true);
    stepSeconds(sim, 1.5);
    const packingStatus = getNom(await call('get_match_status'));
    assert.equal(packingStatus.mcvStatus, 'packing');
    assert.ok(packingStatus.packProgress > 0 && packingStatus.packProgress < 1);

    stepSeconds(sim, 3.0);
    const postPackStatus = getNom(await call('get_match_status'));
    assert.equal(postPackStatus.mcvStatus, 'transit');
    assert.equal(postPackStatus.relocationsCompleted, 1);

    // End screen keeps get_match_status registered with final Nomadic readout
    for (const enemyTeam of [1, 2, 3]) {
      const emcv = sim.units.find((u) => u.team === enemyTeam && u.type === 'mcv');
      if (emcv) sim.damageUnit(emcv, emcv.hp + 500);
    }
    sim.step(SIM_DT);
    assert.equal(sim.gameOver, true);
    const endedStatus = await assertEndedWebMcpStatus(bridge, call, 'nomadic_mcv', 'victory');
    assert.equal(getNom(endedStatus).relocationsCompleted, 1);

    bridge.destroy();
  });
});
