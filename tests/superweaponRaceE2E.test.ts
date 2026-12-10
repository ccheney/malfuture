import { describe, test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { MAP_SIZE } from '../src/engine/math.js';
import { SIM_DT } from '../src/game/config.js';
import { FOG_UNEXPLORED } from '../src/game/fogOfWar.js';
import { REPLAY_SIM_VERSION, ReplayManager } from '../src/game/replayManager.js';
import { ReplayEventTracker } from '../src/game/replaySession.js';
import type { SuperweaponRaceConfig } from '../src/game/types.js';
import { AEGIS_SHIELD_MAX_HP, AEGIS_SHIELD_RADIUS } from '../src/game/strategySystem.js';
import { deepClone, stepSeconds, stepTicks } from './testModeHelpers.js';
import {
  advanceWonderStrict,
  asNetSim,
  assertEndedWebMcpStatus,
  assertNoNaNsInModeSim,
  assertWebMcpModeIsolation,
  buildReplayHeaderTeams,
  checkpointHash,
  getStrategy,
  makeDoomsdaySim,
  makeFfaSlots,
  makeFogToggleWebMcp,
  makeGuestOnlineWebMcp,
  makeModeP2PMesh,
  placeBuildingNearTeam,
  placeClusteredBuilding,
  runReplaySeekRoundtrip,
  wireAndLaunchTwoPeerMatch,
} from './modeBatchHelpers.js';

describe('Doomsday Protocol E2E, Cold-War Soak & WebMCP Readouts (#209)', () => {
  // =========================================================================
  // 1. Headless 2P & 4P FFA Cold-War Balance Soak (Zero NaNs + Determinism)
  // =========================================================================

  test('2P AI vs AI Cold-War soak advances deterministically with radar/tech escalation and zero NaNs', () => {
    const slots = [
      { isHuman: false, faction: 'aurelia', difficulty: 'hard', allianceTeam: 1 },
      { isHuman: false, faction: 'ironbloom', difficulty: 'hard', allianceTeam: 2 },
    ];
    const superweaponConfig: Partial<SuperweaponRaceConfig> = {
      economyPace: 'overdrive',
      catalystCap: 2,
      catalystCooldownSec: 45,
    };
    const simA = makeDoomsdaySim({ mapId: 'rustbasin', seed: 2091, enableAI: true, slots, superweaponConfig });
    const simB = makeDoomsdaySim({ mapId: 'rustbasin', seed: 2091, enableAI: true, slots, superweaponConfig });

    const sawRadar = [false, false];
    const sawHighTech = [false, false];
    for (let t = 0; t < 6400; t++) {
      simA.step(SIM_DT);
      simB.step(SIM_DT);
      if (t % 200 === 0) {
        assertNoNaNsInModeSim(simA, `2P-soak@${t}`);
        for (const team of [0, 1]) {
          if (simA.buildings.some((b) => b.team === team && b.type === 'radar' && b.hp > 0)) sawRadar[team] = true;
          if (
            simA.buildings.some((b) => b.team === team && (b.type === 'tech' || b.type === 'launchpad') && b.hp > 0)
          ) {
            sawHighTech[team] = true;
          }
        }
      }
      if (simA.gameOver || (t >= 3200 && sawRadar[0] && sawRadar[1] && sawHighTech[0] && sawHighTech[1])) break;
    }

    assertNoNaNsInModeSim(simA, '2P-soak-end');
    assert.equal(simA.rng.state, simB.rng.state, '2P Cold-War soak RNG deterministic');
    assert.equal(checkpointHash(simA), checkpointHash(simB), '2P checkpoint hashes match');
    assert.ok(sawRadar[0] && sawRadar[1], 'Both 2P AIs build radar');
    assert.ok(sawHighTech[0] && sawHighTech[1], 'Both 2P AIs build launchpad/tech');
  });

  test('4P FFA Cold-War soak runs cleanly across all 4 quadrants with FoW isolation and zero NaNs', () => {
    const slots = makeFfaSlots({ difficulty: 'hard' });
    const sim = makeDoomsdaySim({
      mapId: 'quadrant_megaplex',
      players: 4,
      seed: 4092,
      enableAI: true,
      slots,
      superweaponConfig: { economyPace: 'overdrive', catalystCap: 2, catalystCooldownSec: 45 },
    });
    assert.ok(sim.doomsday);

    for (let t = 0; t < 3600 && !sim.gameOver; t++) {
      sim.step(SIM_DT);
      if (t % 300 === 0) assertNoNaNsInModeSim(sim, `4P-FFA@${t}`);
    }

    assertNoNaNsInModeSim(sim, '4P-FFA-end');
    const tel = sim.doomsday.getState(0);
    assert.equal(tel.active, true);
    assert.equal(tel.teams.length, 4, '4P FFA tracks all 4 teams in global telemetry');
    assert.deepEqual(
      tel.teams.map((tm) => tm.allianceTeam),
      [1, 2, 3, 4],
      '4P FFA preserves distinct FFA alliance teams'
    );
    for (let t = 0; t < 4; t++) {
      const aliveBuildings = sim.buildings.filter((b) => b.team === t && b.hp > 0).length;
      assert.ok(aliveBuildings >= 1, `Team ${t} retains active base structures during 4P FFA soak`);
    }
  });

  // =========================================================================
  // 2. Multi-Dome Overlap (2400+ Shielding), Brownout & EMP Counterplay, Saturation
  // =========================================================================

  test('Multi-dome overlap shields 2400+ damage, brownout/EMP disable domes & launchers, and 2+ saturation strikes overload shields', () => {
    const sim = makeDoomsdaySim({
      seed: 2093,
      superweaponConfig: { catalystCap: 2, catalystCooldownSec: 45 },
    });

    // Team 0 (defender): Yard protected by 2 overlapping Aegis Domes (2 x 1400 = 2800 total barrier HP)
    const yard0 = sim.buildings.find((b) => b.team === 0 && b.type === 'yard');
    assert.ok(yard0 && sim.doomsday);
    const p0a = placeBuildingNearTeam(sim, 0, 'power');
    const p0b = placeBuildingNearTeam(sim, 0, 'power');
    const p0c = placeBuildingNearTeam(sim, 0, 'power');
    const tech0 = placeBuildingNearTeam(sim, 0, 'tech');
    const domeA = placeClusteredBuilding(sim, 0, 'aegis_dome', yard0, 10.0);
    const domeB = placeClusteredBuilding(sim, 0, 'aegis_dome', domeA || yard0, 8.0);
    const sw0 = placeClusteredBuilding(sim, 0, 'superweapon', domeA || yard0, 8.0);
    assert.ok(p0a && p0b && p0c && tech0 && domeA && domeB && sw0);
    assert.ok(Math.hypot(domeA.x - yard0.x, domeA.z - yard0.z) <= AEGIS_SHIELD_RADIUS);
    assert.ok(Math.hypot(domeB.x - yard0.x, domeB.z - yard0.z) <= AEGIS_SHIELD_RADIUS);

    // Team 1 (attacker): 2 Catalyst Cannons + tech + emptower (for EMP Shockwave counterplay)
    for (let i = 0; i < 5; i++) assert.ok(placeBuildingNearTeam(sim, 1, 'power'));
    assert.ok(placeBuildingNearTeam(sim, 1, 'tech'));
    assert.ok(placeBuildingNearTeam(sim, 1, 'emptower'));
    const sw1a = placeBuildingNearTeam(sim, 1, 'superweapon');
    const sw1b = placeBuildingNearTeam(sim, 1, 'superweapon');
    assert.ok(sw1a && sw1b);

    sim.recalculateEconomy();
    sim.step(SIM_DT);
    const domeAState = getStrategy(sim).shieldDomes.get(domeA.id);
    const domeBState = getStrategy(sim).shieldDomes.get(domeB.id);
    assert.ok(domeAState && domeBState);
    assert.equal(sim.teams[0].lowPower, false);
    assert.equal(domeAState.shieldHp, AEGIS_SHIELD_MAX_HP);
    assert.equal(domeBState.shieldHp, AEGIS_SHIELD_MAX_HP);

    // 2a. Multi-dome overlap absorbs 2400 damage cleanly with 0 hull damage to yard0
    const yardHpStart = yard0.hp;
    const totalOverlapShield = AEGIS_SHIELD_MAX_HP * 2;
    for (let hit = 0; hit < 6; hit++) {
      sim.damageBuilding(yard0, 400);
    }
    assert.equal(yard0.hp, yardHpStart, '2 overlapping Aegis Domes shield all 2400 damage');
    const combinedShieldLeft = domeAState.shieldHp + domeBState.shieldHp;
    assert.equal(
      combinedShieldLeft,
      totalOverlapShield - 2400,
      `${totalOverlapShield} - 2400 = ${totalOverlapShield - 2400} combined barrier HP remains across overlapping domes`
    );

    // Next two hits drain the remaining combined shield pool and penetrate 100 damage onto yard0
    const remA = domeAState.shieldHp;
    const remB = domeBState.shieldHp;
    sim.damageBuilding(yard0, remA);
    assert.equal(yard0.hp, yardHpStart, 'Draining first remaining dome pool deals 0 hull damage');
    sim.damageBuilding(yard0, remB + 100);
    assert.equal(domeAState.shieldHp, 0);
    assert.equal(domeBState.shieldHp, 0);
    assert.equal(yard0.hp, yardHpStart - 100, 'Only post-overload damage penetrates onto structure');

    // Reset barrier pools & yard HP to test EMP & brownout counterplay cleanly
    yard0.hp = yardHpStart;
    domeAState.shieldHp = AEGIS_SHIELD_MAX_HP;
    domeBState.shieldHp = AEGIS_SHIELD_MAX_HP;
    domeA.shieldHp = AEGIS_SHIELD_MAX_HP;
    domeB.shieldHp = AEGIS_SHIELD_MAX_HP;

    // 2b. EMP counterplay disables both Aegis Domes AND Catalyst Cannons
    assert.equal(sim.castPower(1, 'emp_shockwave', domeA.x, domeA.z), true);
    sim.step(SIM_DT);

    const empTel0 = sim.doomsday.getState(0).teams[0];
    assert.equal(empTel0.cannons[0].empDisabled, true, 'EMP flags Catalyst Cannon as empDisabled');
    assert.equal(empTel0.cannons[0].status, 'offline', 'EMP puts Catalyst Cannon offline');
    assert.equal(sim.castPower(0, 'catalyst_strike', sw1a.x, sw1a.z), false, 'EMPed launcher cannot fire');

    const yardHpBeforeEmpHit = yard0.hp;
    const domeAShieldBeforeEmpHit = domeAState.shieldHp;
    const domeBShieldBeforeEmpHit = domeBState.shieldHp;
    sim.damageBuilding(yard0, 250);
    assert.equal(yard0.hp, yardHpBeforeEmpHit - 250, 'EMPed Aegis Domes do not absorb damage');
    assert.equal(domeAState.shieldHp, domeAShieldBeforeEmpHit);
    assert.equal(domeBState.shieldHp, domeBShieldBeforeEmpHit);

    // Wait for EMP to wear off (empTimer <= 1.5) -> both resume normal operation
    stepSeconds(sim, 3.0);
    assert.equal(sim.doomsday.getState(0).teams[0].cannons[0].status, 'ready');
    const yardHpPostEmp = yard0.hp;
    sim.damageBuilding(yard0, 200);
    assert.equal(yard0.hp, yardHpPostEmp, 'Recovered Aegis Dome resumes absorbing damage after EMP fades');

    // 2c. Power-grid brownout disables both Aegis Domes and Catalyst Cannons
    for (const p of [p0a, p0b, p0c]) {
      p._deadHandled = true;
      p.hp = 0;
    }
    sim._cleanupDead();
    sim.recalculateEconomy();
    assert.equal(sim.teams[0].lowPower, true);

    const brownTel0 = sim.doomsday.getState(0).teams[0];
    assert.equal(brownTel0.lowPower, true);
    assert.equal(brownTel0.cannons[0].status, 'offline', 'Brownout puts Catalyst Cannon offline');
    assert.equal(sim.castPower(0, 'catalyst_strike', sw1a.x, sw1a.z), false, 'Browned-out launcher cannot fire');

    const yardHpBrown = yard0.hp;
    sim.damageBuilding(yard0, 200);
    assert.equal(yard0.hp, yardHpBrown - 200, 'Browned-out Aegis Dome absorbs 0 damage');

    // Restore team 0 power and isolate a fresh single Aegis Dome + Tech cluster to verify 2+ saturation strikes
    for (let i = 0; i < 4; i++) assert.ok(placeBuildingNearTeam(sim, 0, 'power'));
    sim.recalculateEconomy();
    sim.step(SIM_DT);
    assert.equal(sim.teams[0].lowPower, false);

    // Drain domeA so domeB (full 1400 HP) protects an isolated cluster where 2+ strikes overwhelm it
    domeAState.shieldHp = 0;
    domeA.shieldHp = 0;
    const isolatedSpotX = Math.min(MAP_SIZE - 12, yard0.tx + 24);
    const isolatedSpotZ = Math.min(MAP_SIZE - 12, yard0.tz + 20);
    const satDome = sim.placeBuilding(0, 'aegis_dome', isolatedSpotX, isolatedSpotZ, {
      free: true,
      instant: true,
      ignoreInfluence: true,
    });
    assert.ok(satDome);
    const satTech = placeClusteredBuilding(sim, 0, 'tech', satDome, 7.0);
    assert.ok(satTech);
    sim.step(SIM_DT);
    assert.equal(getStrategy(sim).shieldDomes.get(satDome.id)?.shieldHp, AEGIS_SHIELD_MAX_HP);
    const satTechHpBefore = satTech.hp;

    // Team 1 fires 2+ simultaneous saturation strikes from sw1a + sw1b (midpoint hits both dome & tech)
    const strikeX = (satDome.x + satTech.x) * 0.5;
    const strikeZ = (satDome.z + satTech.z) * 0.5;
    assert.equal(sim.castPower(1, 'catalyst_strike', strikeX, strikeZ), true);
    assert.equal(sim.castPower(1, 'catalyst_strike', strikeX, strikeZ), true);
    assert.equal(sim.doomsday.pendingStrikes.length, 2, 'Both Team 1 launchers queue simultaneous strikes');

    // Mid-windup (2.0s < 2.5s): zero impact damage yet
    stepSeconds(sim, 2.0);
    assert.equal(satTech.hp, satTechHpBefore, 'No saturation damage before 2.5s windup completes');

    // Post-windup: 2-launcher saturation overwhelms 1400 HP dome and damages satTech + satDome
    stepSeconds(sim, 0.7);
    assert.equal(
      getStrategy(sim).shieldDomes.get(satDome.id)?.shieldHp,
      0,
      '2-launcher saturation overloads 1400 HP dome'
    );
    assert.ok(satTech.hp < satTechHpBefore, 'Saturation overflow damages defended tech building');
  });

  // =========================================================================
  // 3. Sovereignty Spire (Wonder) 3-Stage Ascendance, Interruption & Victory
  // =========================================================================

  test('Sovereignty Spire 3-stage ascendance triggers 150s countdown, resets on destruction, and wins on completion', () => {
    const sim = makeDoomsdaySim({
      seed: 2094,
      superweaponConfig: { wonderCountdownSec: 150 },
    });
    assert.ok(sim.doomsday);
    sim.teams[0].credits = 80000;
    sim.teams[0].alloy = 30000;
    for (let i = 0; i < 4; i++) assert.ok(placeBuildingNearTeam(sim, 0, 'power'));
    assert.ok(placeBuildingNearTeam(sim, 0, 'tech'));

    const wonder1 = placeBuildingNearTeam(sim, 0, 'wonder');
    assert.ok(wonder1);
    assert.equal(advanceWonderStrict(sim, 0, wonder1.id).stage, 2);
    assert.equal(advanceWonderStrict(sim, 0, wonder1.id).stage, 3);
    assert.equal(getStrategy(sim).wonderVictory.active, true);
    assert.equal(getStrategy(sim).wonderVictory.duration, 150);

    // Step 10s into ascendance countdown, then destroy the Spire -> countdown MUST abort cleanly
    stepSeconds(sim, 10);
    assert.ok(getStrategy(sim).wonderVictory.timeLeft < 141 && getStrategy(sim).wonderVictory.timeLeft > 139);
    sim.damageBuilding(wonder1, wonder1.hp + 500);
    sim.step(SIM_DT);
    assert.equal(getStrategy(sim).wonderVictory.active, false, 'Destroying Sovereignty Spire aborts ascendance');
    assert.equal(getStrategy(sim).wonderVictory.buildingId, null);
    assert.equal(sim.gameOver, false, 'Match continues after Spire destruction');

    // Build a second Sovereignty Spire, ascend to Stage 3, and hold for full 150s countdown -> victory
    const wonder2 = placeBuildingNearTeam(sim, 0, 'wonder');
    assert.ok(wonder2);
    assert.equal(advanceWonderStrict(sim, 0, wonder2.id).stage, 2);
    assert.equal(advanceWonderStrict(sim, 0, wonder2.id).stage, 3);
    assert.equal(getStrategy(sim).wonderVictory.active, true);
    assert.equal(getStrategy(sim).wonderVictory.timeLeft, 150);

    const tel = sim.doomsday.getState(0);
    assert.equal(tel.wonderVictory.active, true);
    assert.equal(tel.teams[0].wonderStage, 3);
    assert.equal(tel.teams[0].wonderCountdownDuration, 150);

    stepSeconds(sim, 150.2);
    assert.equal(sim.gameOver, true, 'Completing 150s Wonder countdown wins the match');
    assert.equal(sim.victoryReason, 'wonder_ascendance');
    assert.equal(sim.winningTeam, 0);
  });

  // =========================================================================
  // 4. Deterministic Save/Load, Replay v2 Seek Parity & P2P Sync + Guest WebMCP
  // =========================================================================

  test('Save/Load, Replay v2 backward/forward seeks, and P2P snapshot sync preserve deterministic Doomsday state', async () => {
    const superweaponConfig: Partial<SuperweaponRaceConfig> = {
      economyPace: 'overdrive',
      catalystCap: 2,
      catalystCooldownSec: 45,
      wonderCountdownSec: 150,
      globalTelemetry: true,
    };
    const mesh = makeModeP2PMesh('HostAlpha', 'GuestBeta', 'DOOM-E2E');
    const { hostNet } = mesh;
    hostNet.lobbyState = hostNet._buildInitialLobbyState({
      mapId: 'rustbasin',
      playerCount: 2,
      gameMode: 'superweapon_race',
      superweaponConfig,
    });
    mesh.connectGuest();

    const {
      hostSim: hSim,
      guestSim: gSim,
      hostMatchStart: hStart,
    } = wireAndLaunchTwoPeerMatch(mesh, 'rustbasin', {
      players: 2,
    });
    assert.ok(hSim.doomsday && gSim.doomsday);

    // Setup Replay v2 recorder matching hostSim
    const recorder = new ReplayManager();
    const tracker = new ReplayEventTracker();
    recorder.startRecording({
      simVersion: REPLAY_SIM_VERSION,
      mapId: 'rustbasin',
      seed: hSim.seed,
      dayNightEnabled: false,
      weatherEnabled: false,
      matchConfig: {
        ...hStart.matchConfig,
        mapId: 'rustbasin',
        seed: hSim.seed,
      },
      teams: buildReplayHeaderTeams(hSim),
    } as Parameters<ReplayManager['startRecording']>[0]);
    recorder.recordCheckpoint(0, checkpointHash(hSim));

    const yard0 = hSim.buildings.find((b) => b.team === 0 && b.type === 'yard');
    const yard1 = hSim.buildings.find((b) => b.team === 1 && b.type === 'yard');
    assert.ok(yard0 && yard1);

    // Give both teams tech & superweapons via deterministic setup + recorded commands
    for (const t of [0, 1]) {
      for (let i = 0; i < 4; i++) assert.ok(placeBuildingNearTeam(hSim, t, 'power'));
      assert.ok(placeBuildingNearTeam(hSim, t, 'tech'));
    }
    const sw0 = placeBuildingNearTeam(hSim, 0, 'superweapon');
    const sw1 = placeBuildingNearTeam(hSim, 1, 'superweapon');
    const dome1 = placeClusteredBuilding(hSim, 1, 'aegis_dome', yard1, 12.0);
    assert.ok(sw0 && sw1 && dome1);

    // Capture Save/Load & sync replay baseline after setup, then advance with deterministic net commands
    const savedBeforeStrike = deepClone(hSim.serializeState());
    const savedRestored = makeDoomsdaySim({ seed: hSim.seed, mapId: 'rustbasin' });
    assert.equal(savedRestored.restoreState(savedBeforeStrike), true);
    assert.equal(checkpointHash(savedRestored), checkpointHash(hSim));

    // Issue recorded net command + Catalyst Strike on hostSim & savedRestored
    const advanceHost = (ticks: number) => {
      for (let i = 0; i < ticks; i++) {
        hSim.step(SIM_DT);
        for (const ev of tracker.collect(hSim)) {
          recorder.recordEvent(ev);
        }
        recorder.advanceTick(hSim.tick);
        if (hSim.tick % 200 === 0) {
          recorder.recordCheckpoint(hSim.tick, checkpointHash(hSim));
        }
      }
    };

    advanceHost(20);
    stepTicks(savedRestored, 20);

    // Fire Catalyst Strike at yard1 (mid-windup)
    const strikePayload = { powerId: 'catalyst_strike', x: yard1.x, z: yard1.z };
    assert.equal(hSim.executeNetCommand(0, 'usePower', strikePayload), true);
    assert.equal(savedRestored.executeNetCommand(0, 'usePower', strikePayload), true);

    advanceHost(20); // +1.0s (still in 2.5s windup)
    stepTicks(savedRestored, 20);
    assert.equal(checkpointHash(savedRestored), checkpointHash(hSim));
    assert.equal(hSim.doomsday.pendingStrikes.length, 1);

    // Sync full P2P snapshot mid-windup and verify guest WebMCP readout + FoW privacy
    hostNet.broadcastSnapshot(asNetSim(hSim), { force: true, now: 1000 });
    assert.equal(gSim.gameMode, 'superweapon_race');
    assert.equal(gSim.doomsday.pendingStrikes.length, 1);

    const guestMcp = makeGuestOnlineWebMcp(gSim, { localTeam: 1, lastSnapshotAt: 1000, rttMs: 16, now: 1050 });
    const gStatus = await guestMcp.call('get_match_status');
    const gTac = await guestMcp.call('get_tactical_snapshot');
    const gDd = gStatus.doomsday as {
      teams: Array<{ cannons: Array<{ revealed: boolean; x: number | null }> }>;
      pendingStrikes: Array<{ revealed: boolean; x: number | null }>;
    };

    assert.equal(gStatus.gameMode, 'superweapon_race');
    assert.equal(gStatus.mode, 'multiplayer');
    assert.equal((gTac.match as Record<string, unknown>).gameMode, 'superweapon_race');
    assert.equal(gDd.teams[0].cannons[0].revealed, false, 'Guest cannot see unscouted host launcher');
    assert.equal(gDd.teams[0].cannons[0].x, null);
    assert.equal(gDd.teams[1].cannons[0].revealed, true, 'Guest sees own launcher coordinates');
    assert.equal(gDd.pendingStrikes[0].revealed, true, 'Guest sees strike inbound on own base');
    assert.ok(Math.abs((gDd.pendingStrikes[0].x ?? 0) - yard1.x) <= 0.1);
    assert.deepEqual((gTac.doomsday as { pendingStrikes: unknown }).pendingStrikes, gDd.pendingStrikes);
    guestMcp.bridge.destroy();

    // Advance past 2.5s windup -> impact absorbed by dome1, sync delta snapshot
    advanceHost(40);
    stepTicks(savedRestored, 40);
    assert.equal(checkpointHash(savedRestored), checkpointHash(hSim));
    hostNet.broadcastSnapshot(asNetSim(hSim), { force: true, now: 2000 });
    assert.equal(gSim.tick, hSim.tick);
    assert.equal(gSim.doomsday.pendingStrikes.length, 0);
    assertNoNaNsInModeSim(hSim, 'p2p-host-end');
    assertNoNaNsInModeSim(gSim, 'p2p-guest-end');

    // Standalone Replay v2 deterministic recording + backward/forward seek parity
    const aiSlots = [
      { isHuman: false, faction: 'aurelia', difficulty: 'hard', allianceTeam: 1 },
      { isHuman: false, faction: 'ironbloom', difficulty: 'hard', allianceTeam: 2 },
    ];
    await runReplaySeekRoundtrip({
      recSim: makeDoomsdaySim({ seed: 2099, enableAI: true, superweaponConfig, slots: aiSlots }),
      pbSim: makeDoomsdaySim({ seed: 2099, enableAI: true, superweaponConfig, slots: aiSlots }),
      header: {
        mapId: 'rustbasin',
        seed: 2099,
        matchConfig: {
          mapId: 'rustbasin',
          seed: 2099,
          gameMode: 'superweapon_race',
          superweaponConfig,
          slots: aiSlots,
        },
      },
      totalTicks: 800,
      seekTicks: [600, 200, 800],
      label: 'doomsday',
    });
  });

  // =========================================================================
  // 5. WebMCP Readouts & Strict FoW Gating (Skirmish/Siege Parity + 4P FFA FoW)
  // =========================================================================

  test('WebMCP get_match_status & get_tactical_snapshot enforce strict Doomsday FoW gating without touching Skirmish or Siege schemas', async () => {
    await assertWebMcpModeIsolation('doomsday', ['skirmish', 'siege_protocol']);

    // 5c. Doomsday 4P FFA strict FoW gating across Solo, Observer (-1), Replay POV, ignoreFog, and Ended phase
    const ffaSlots = makeFfaSlots({ humanFirst: true });
    const sim = makeDoomsdaySim({
      mapId: 'quadrant_megaplex',
      players: 4,
      seed: 9095,
      slots: ffaSlots,
      superweaponConfig: {
        economyPace: 'fast',
        catalystCap: 2,
        catalystCooldownSec: 45,
        wonderCountdownSec: 150,
      },
    });

    for (const t of [0, 1, 2]) {
      for (let i = 0; i < 4; i++) assert.ok(placeBuildingNearTeam(sim, t, 'power'));
      assert.ok(placeBuildingNearTeam(sim, t, 'tech'));
    }
    const sw0 = placeBuildingNearTeam(sim, 0, 'superweapon');
    const sw1 = placeBuildingNearTeam(sim, 1, 'superweapon');
    const sw2 = placeBuildingNearTeam(sim, 2, 'superweapon');
    const yard0 = sim.buildings.find((b) => b.team === 0 && b.type === 'yard');
    const yard2 = sim.buildings.find((b) => b.team === 2 && b.type === 'yard');
    assert.ok(sw0 && sw1 && sw2 && yard0 && yard2);

    // Ensure Team 0's fog does NOT reveal Team 1 or Team 2
    sim.fog.grid.fill(FOG_UNEXPLORED);
    sim.fog.revealCircle(yard0.tx + 1, yard0.tz + 1, 14);
    sim.fog.revealCircle(sw0.tx + 1, sw0.tz + 1, 6);

    // Team 1 fires an enemy-on-enemy strike onto unscouted Team 2's yard
    assert.equal(sim.castPower(1, 'catalyst_strike', yard2.x, yard2.z), true);
    // Team 2 fires an inbound strike onto Team 0's yard
    assert.equal(sim.castPower(2, 'catalyst_strike', yard0.x, yard0.z), true);

    const { bridge, call, state: mcpState } = makeFogToggleWebMcp(sim);

    type DoomsdayMcpPayload = {
      active: boolean;
      config: { catalystCap: number };
      economyMult: number;
      wonderVictory: { active: boolean };
      teams: Array<{
        wonderStage: number;
        cannons: Array<{ revealed: boolean; x: number | null; z: number | null }>;
      }>;
      pendingStrikes: Array<{ team: number; revealed: boolean; x: number | null; z: number | null }>;
    };
    const getDd = (res: Record<string, unknown>) => res.doomsday as DoomsdayMcpPayload;

    const t0Status = await call('get_match_status');
    const t0Tac = await call('get_tactical_snapshot');
    assert.equal(t0Status.gameMode, 'superweapon_race');
    assert.equal((t0Tac.match as Record<string, unknown>).gameMode, 'superweapon_race');
    assert.equal(getDd(t0Status).active, true);
    assert.equal(getDd(t0Status).config.catalystCap, 2);
    assert.equal(getDd(t0Status).economyMult, 1.75);

    // Team 0 sees own launcher coordinates, hides unscouted Team 1 & Team 2 launcher coordinates
    assert.equal(getDd(t0Status).teams[0].cannons[0].revealed, true);
    assert.equal(getDd(t0Status).teams[0].cannons[0].x, sw0.x);
    assert.equal(getDd(t0Status).teams[1].cannons[0].revealed, false);
    assert.equal(getDd(t0Status).teams[1].cannons[0].x, null);
    assert.equal(getDd(t0Status).teams[1].cannons[0].z, null);
    assert.equal(getDd(t0Status).teams[2].cannons[0].revealed, false);
    assert.equal(getDd(t0Status).teams[2].cannons[0].x, null);
    assert.equal(getDd(t0Tac).teams[1].cannons[0].x, null, 'tactical snapshot masks unrevealed launcher X');

    // Enemy-on-enemy strike (Team 1 -> Team 2) stays masked; inbound strike on Team 0 is revealed!
    const hiddenStrike = getDd(t0Status).pendingStrikes.find((s) => s.team === 1);
    const inboundStrike = getDd(t0Status).pendingStrikes.find((s) => s.team === 2);
    assert.ok(hiddenStrike && inboundStrike);
    assert.equal(hiddenStrike.revealed, false);
    assert.equal(hiddenStrike.x, null, 'Unrevealed enemy-on-enemy strike target X stays hidden under FoW');
    assert.equal(hiddenStrike.z, null, 'Unrevealed enemy-on-enemy strike target Z stays hidden under FoW');
    assert.equal(inboundStrike.revealed, true);
    assert.equal(inboundStrike.x, Math.round(yard0.x * 10) / 10);
    assert.equal(inboundStrike.z, Math.round(yard0.z * 10) / 10);

    // Observer (localTeam = -1) sees ALL launchers and strikes
    mcpState.localTeam = -1;
    mcpState.observing = true;
    const obsDd = getDd(await call('get_match_status'));
    assert.equal(obsDd.teams[1].cannons[0].revealed, true);
    assert.equal(obsDd.teams[1].cannons[0].x, sw1.x);
    assert.equal(obsDd.pendingStrikes.find((s) => s.team === 1)?.revealed, true);
    assert.equal(obsDd.pendingStrikes.find((s) => s.team === 1)?.x, Math.round(yard2.x * 10) / 10);

    // Replay POV observer (localTeam = 0, ignoreFog = false) still enforces FoW gating
    mcpState.localTeam = 0;
    const povDd = getDd(await call('get_match_status'));
    assert.equal(povDd.teams[1].cannons[0].revealed, false);
    assert.equal(povDd.teams[1].cannons[0].x, null);
    assert.equal(povDd.pendingStrikes.find((s) => s.team === 1)?.x, null);

    // ignoreFog = true reveals all coordinates in get_tactical_snapshot
    mcpState.ignoreFog = true;
    const unmaskedDd = getDd(await call('get_tactical_snapshot'));
    assert.equal(unmaskedDd.teams[1].cannons[0].revealed, true);
    assert.equal(unmaskedDd.teams[1].cannons[0].x, sw1.x);
    assert.equal(unmaskedDd.pendingStrikes.find((s) => s.team === 1)?.revealed, true);
    mcpState.ignoreFog = false;
    mcpState.observing = false;

    // Legitimately scouting Team 1's superweapon reveals Team 1 while keeping Team 2 masked
    sim.fog.revealCircle(sw1.tx + 1, sw1.tz + 1, 6);
    const scoutedDd = getDd(await call('get_tactical_snapshot'));
    assert.equal(scoutedDd.teams[1].cannons[0].revealed, true);
    assert.equal(scoutedDd.teams[1].cannons[0].x, sw1.x);
    assert.equal(scoutedDd.teams[2].cannons[0].revealed, false);
    assert.equal(scoutedDd.teams[2].cannons[0].x, null);

    // End screen keeps get_match_status registered with final Doomsday readout
    sim.teams[0].credits = 80000;
    sim.teams[0].alloy = 30000;
    const wonder0 = placeBuildingNearTeam(sim, 0, 'wonder');
    assert.ok(wonder0);
    getStrategy(sim).advanceWonder(0, wonder0.id);
    getStrategy(sim).advanceWonder(0, wonder0.id);
    stepSeconds(sim, 150.2);
    assert.equal(sim.gameOver, true);
    const endedStatus = await assertEndedWebMcpStatus(bridge, call, 'superweapon_race', 'victory');
    assert.equal(endedStatus.victoryReason, 'wonder_ascendance');
    assert.equal(getDd(endedStatus).wonderVictory.active, true);
    assert.equal(getDd(endedStatus).teams[0].wonderStage, 3);

    bridge.destroy();
  });
});
