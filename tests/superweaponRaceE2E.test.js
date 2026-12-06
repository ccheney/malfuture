import { describe, test } from 'vitest';
import assert from 'node:assert/strict';
import { MAP_SIZE, TILE_SIZE } from '../src/engine/math.js';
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
import { AEGIS_SHIELD_MAX_HP, AEGIS_SHIELD_RADIUS } from '../src/game/strategySystem.js';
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
    assert.ok(Number.isFinite(ts.credits), `${label}: team ${ts.id} credits finite`);
    assert.ok(Number.isFinite(ts.alloy), `${label}: team ${ts.id} alloy finite`);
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
  if (sim.doomsday) {
    const tel = sim.doomsday.getState(-1);
    assert.ok(Number.isFinite(tel.elapsedSec), `${label}: doomsday elapsedSec finite`);
    assert.ok(Number.isFinite(tel.wonderVictory.timeLeft), `${label}: wonderVictory.timeLeft finite`);
    for (const tm of tel.teams) {
      if (tm.nextReadySec !== null) {
        assert.ok(Number.isFinite(tm.nextReadySec), `${label}: team ${tm.team} nextReadySec finite`);
      }
      for (const c of tm.cannons) {
        assert.ok(Number.isFinite(c.cooldownRemaining), `${label}: cannon ${c.buildingId} cooldown finite`);
        assert.ok(Number.isFinite(c.chargeProgress), `${label}: cannon ${c.buildingId} chargeProgress finite`);
      }
    }
    for (const s of tel.pendingStrikes) {
      assert.ok(
        Number.isFinite(s.delayRemaining) && Number.isFinite(s.x) && Number.isFinite(s.z),
        `${label}: strike ${s.id} finite`
      );
    }
  }
}

function makeDoomsdaySim(opts = {}) {
  const seed = opts.seed ?? 2090;
  const mapId = opts.mapId || 'rustbasin';
  const players = opts.players ?? (opts.slots ? opts.slots.length : 2);
  const map = opts.map || generateMap(mapId, seed, { players });
  return new Simulation(map, {
    enableAI: opts.enableAI ?? false,
    seed,
    difficulty: opts.difficulty ?? 'hard',
    dayNightEnabled: false,
    weatherEnabled: false,
    gameMode: 'superweapon_race',
    superweaponConfig: {
      economyPace: 'fast',
      catalystCap: 2,
      catalystCooldownSec: 45,
      wonderCountdownSec: 150,
      globalTelemetry: true,
      ...(opts.superweaponConfig || {}),
    },
    ...(opts.slots ? { slots: opts.slots } : {}),
    ...(opts.mutators ? { mutators: opts.mutators } : {}),
    ...(opts.localTeam !== undefined ? { localTeam: opts.localTeam } : {}),
    ...(opts.isNetClient !== undefined ? { isNetClient: opts.isNetClient } : {}),
  });
}

function placeNearTeam(sim, team, type, options = { free: true, instant: true }) {
  const yard = sim.buildings.find((b) => b && b.team === team && b.type === 'yard' && b.hp > 0);
  const ax = yard ? yard.tx : Math.floor(MAP_SIZE / 2);
  const az = yard ? yard.tz : Math.floor(MAP_SIZE / 2);
  for (let r = 3; r <= 26; r++) {
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.abs(dx) !== r && Math.abs(dz) !== r) continue;
        const tx = ax + dx;
        const tz = az + dz;
        if (tx < 2 || tz < 2 || tx >= MAP_SIZE - 5 || tz >= MAP_SIZE - 5) continue;
        if (sim.canPlaceBuilding(team, type, tx, tz)) {
          const b = sim.placeBuilding(team, type, tx, tz, options);
          if (b) return b;
        }
      }
    }
  }
  for (let r = 4; r <= 28; r += 2) {
    for (let dz = -r; dz <= r; dz += 2) {
      for (let dx = -r; dx <= r; dx += 2) {
        const b = sim.placeBuilding(team, type, ax + dx, az + dz, {
          ignoreInfluence: true,
          ...options,
        });
        if (b) return b;
      }
    }
  }
  return null;
}

function placeWithinDomeRange(sim, team, type, anchor, maxWorldDist = 11.5) {
  const maxTileR = Math.ceil(maxWorldDist / TILE_SIZE);
  const cand = [];
  for (let dz = -maxTileR; dz <= maxTileR; dz++) {
    for (let dx = -maxTileR; dx <= maxTileR; dx++) {
      if (dx === 0 && dz === 0) continue;
      const tx = anchor.tx + dx;
      const tz = anchor.tz + dz;
      if (tx < 2 || tz < 2 || tx >= MAP_SIZE - 5 || tz >= MAP_SIZE - 5) continue;
      const wx = (tx + 1.5) * TILE_SIZE;
      const wz = (tz + 1.5) * TILE_SIZE;
      const d = Math.hypot(wx - anchor.x, wz - anchor.z);
      if (d <= maxWorldDist) cand.push({ tx, tz, d });
    }
  }
  cand.sort((a, b) => a.d - b.d);
  for (const c of cand) {
    const b = sim.placeBuilding(team, type, c.tx, c.tz, {
      free: true,
      instant: true,
      ignoreInfluence: true,
    });
    if (b) return b;
  }
  return null;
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

function makeP2PMesh(hostCallsign = 'HostCmdr', guestCallsign = 'GuestRival') {
  let hostNet = null;
  let guestNet = null;
  const hostPeers = new Map([['peer-guest', { peerId: 'peer-guest', callsign: guestCallsign }]]);
  const hostRoom = {
    localPeerId: 'peer-host',
    peers: hostPeers,
    getPeers: () => [...hostPeers.values()],
    getStatus: () => ({ state: 'connected' }),
    getRttMs: () => 16,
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
  hostNet.roomCode = 'DOOM-E2E';
  hostNet._peerToSlot.set('peer-host', 0);

  const guestRoom = {
    localPeerId: 'peer-guest',
    peers: new Map(),
    getPeers: () => [{ peerId: 'peer-host', callsign: hostCallsign }],
    getStatus: () => ({ state: 'connected' }),
    getRttMs: () => 16,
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
  guestNet.roomCode = 'DOOM-E2E';
  return {
    hostNet,
    guestNet,
    connectGuest() {
      guestNet.room.onPeerJoined({ peerId: 'peer-host' });
    },
  };
}

describe('Doomsday Protocol E2E, Cold-War Soak & WebMCP Readouts (#209)', () => {
  // =========================================================================
  // 1. Headless 2P & 4P FFA Cold-War Balance Soak (Zero NaNs + Determinism)
  // =========================================================================

  test('2P AI vs AI Cold-War soak advances deterministically with radar/tech escalation and zero NaNs', () => {
    const slots = [
      { slotIndex: 0, isHuman: false, faction: 'aurelia', difficulty: 'hard', allianceTeam: 1 },
      { slotIndex: 1, isHuman: false, faction: 'ironbloom', difficulty: 'hard', allianceTeam: 2 },
    ];
    const simA = makeDoomsdaySim({
      mapId: 'rustbasin',
      seed: 2091,
      enableAI: true,
      slots,
      superweaponConfig: { economyPace: 'overdrive', catalystCap: 2, catalystCooldownSec: 45 },
    });
    const simB = makeDoomsdaySim({
      mapId: 'rustbasin',
      seed: 2091,
      enableAI: true,
      slots,
      superweaponConfig: { economyPace: 'overdrive', catalystCap: 2, catalystCooldownSec: 45 },
    });

    const sawRadar = [false, false];
    const sawHighTech = [false, false];
    for (let t = 0; t < 6400; t++) {
      simA.step(SIM_DT);
      simB.step(SIM_DT);
      if (t % 200 === 0) {
        assertNoNaNsInSim(simA, `2P-soak@${t}`);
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

    assertNoNaNsInSim(simA, '2P-soak-end');
    assert.equal(simA.rng.state, simB.rng.state, '2P Cold-War soak RNG deterministic');
    assert.equal(computeSimCheckpointHash(simA), computeSimCheckpointHash(simB), '2P checkpoint hashes match');
    assert.ok(sawRadar[0] && sawRadar[1], 'Both 2P AIs build radar');
    assert.ok(sawHighTech[0] && sawHighTech[1], 'Both 2P AIs build launchpad/tech');
  });

  test('4P FFA Cold-War soak runs cleanly across all 4 quadrants with FoW isolation and zero NaNs', () => {
    const slots = [
      { slotIndex: 0, isHuman: false, faction: 'ironbloom', difficulty: 'hard', allianceTeam: 1 },
      { slotIndex: 1, isHuman: false, faction: 'aurelia', difficulty: 'hard', allianceTeam: 2 },
      { slotIndex: 2, isHuman: false, faction: 'glassbone', difficulty: 'hard', allianceTeam: 3 },
      { slotIndex: 3, isHuman: false, faction: 'rustborn', difficulty: 'hard', allianceTeam: 4 },
    ];
    const sim = makeDoomsdaySim({
      mapId: 'quadrant_megaplex',
      players: 4,
      seed: 4092,
      enableAI: true,
      slots,
      superweaponConfig: { economyPace: 'overdrive', catalystCap: 2, catalystCooldownSec: 45 },
    });

    for (let t = 0; t < 3600 && !sim.gameOver; t++) {
      sim.step(SIM_DT);
      if (t % 300 === 0) assertNoNaNsInSim(sim, `4P-FFA@${t}`);
    }

    assertNoNaNsInSim(sim, '4P-FFA-end');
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
    assert.ok(yard0);
    const p0a = placeNearTeam(sim, 0, 'power');
    const p0b = placeNearTeam(sim, 0, 'power');
    const p0c = placeNearTeam(sim, 0, 'power');
    const tech0 = placeNearTeam(sim, 0, 'tech');
    const domeA = placeWithinDomeRange(sim, 0, 'aegis_dome', yard0, 10.0);
    const domeB = placeWithinDomeRange(sim, 0, 'aegis_dome', domeA || yard0, 8.0);
    const sw0 = placeWithinDomeRange(sim, 0, 'superweapon', domeA || yard0, 8.0);
    assert.ok(p0a && p0b && p0c && tech0 && domeA && domeB && sw0);
    assert.ok(Math.hypot(domeA.x - yard0.x, domeA.z - yard0.z) <= AEGIS_SHIELD_RADIUS);
    assert.ok(Math.hypot(domeB.x - yard0.x, domeB.z - yard0.z) <= AEGIS_SHIELD_RADIUS);

    // Team 1 (attacker): 2 Catalyst Cannons + tech + emptower (for EMP Shockwave counterplay)
    for (let i = 0; i < 5; i++) assert.ok(placeNearTeam(sim, 1, 'power'));
    assert.ok(placeNearTeam(sim, 1, 'tech'));
    assert.ok(placeNearTeam(sim, 1, 'emptower'));
    const sw1a = placeNearTeam(sim, 1, 'superweapon');
    const sw1b = placeNearTeam(sim, 1, 'superweapon');
    assert.ok(sw1a && sw1b);

    sim.recalculateEconomy();
    sim.step(SIM_DT);
    assert.equal(sim.teams[0].lowPower, false);
    assert.equal(sim.strategy.shieldDomes.get(domeA.id).shieldHp, AEGIS_SHIELD_MAX_HP);
    assert.equal(sim.strategy.shieldDomes.get(domeB.id).shieldHp, AEGIS_SHIELD_MAX_HP);

    // 2a. Multi-dome overlap absorbs 2400 damage cleanly with 0 hull damage to yard0
    const yardHpStart = yard0.hp;
    for (let hit = 0; hit < 6; hit++) {
      sim.damageBuilding(yard0, 400);
    }
    assert.equal(yard0.hp, yardHpStart, '2 overlapping Aegis Domes shield all 2400 damage');
    const combinedShieldLeft =
      sim.strategy.shieldDomes.get(domeA.id).shieldHp + sim.strategy.shieldDomes.get(domeB.id).shieldHp;
    assert.equal(combinedShieldLeft, 400, '2800 - 2400 = 400 combined barrier HP remains across overlapping domes');

    // Next two hits (200 + 300 = 500) drain the remaining 200 HP from each dome and penetrate 100 damage onto yard0
    sim.damageBuilding(yard0, 200);
    assert.equal(yard0.hp, yardHpStart, '7th hit drains first remaining dome pool with 0 hull damage');
    sim.damageBuilding(yard0, 300);
    assert.equal(sim.strategy.shieldDomes.get(domeA.id).shieldHp, 0);
    assert.equal(sim.strategy.shieldDomes.get(domeB.id).shieldHp, 0);
    assert.equal(yard0.hp, yardHpStart - 100, 'Only post-overload damage penetrates onto structure');

    // Reset barrier pools & yard HP to test EMP & brownout counterplay cleanly
    yard0.hp = yardHpStart;
    sim.strategy.shieldDomes.get(domeA.id).shieldHp = AEGIS_SHIELD_MAX_HP;
    sim.strategy.shieldDomes.get(domeB.id).shieldHp = AEGIS_SHIELD_MAX_HP;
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
    const domeAShieldBeforeEmpHit = sim.strategy.shieldDomes.get(domeA.id).shieldHp;
    const domeBShieldBeforeEmpHit = sim.strategy.shieldDomes.get(domeB.id).shieldHp;
    sim.damageBuilding(yard0, 250);
    assert.equal(yard0.hp, yardHpBeforeEmpHit - 250, 'EMPed Aegis Domes do not absorb damage');
    assert.equal(sim.strategy.shieldDomes.get(domeA.id).shieldHp, domeAShieldBeforeEmpHit);
    assert.equal(sim.strategy.shieldDomes.get(domeB.id).shieldHp, domeBShieldBeforeEmpHit);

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
    for (let i = 0; i < 4; i++) assert.ok(placeNearTeam(sim, 0, 'power'));
    sim.recalculateEconomy();
    sim.step(SIM_DT);
    assert.equal(sim.teams[0].lowPower, false);

    // Drain domeA so domeB (full 1400 HP) protects an isolated cluster where 2+ strikes overwhelm it
    sim.strategy.shieldDomes.get(domeA.id).shieldHp = 0;
    domeA.shieldHp = 0;
    const isolatedSpotX = Math.min(MAP_SIZE - 12, yard0.tx + 24);
    const isolatedSpotZ = Math.min(MAP_SIZE - 12, yard0.tz + 20);
    const satDome = sim.placeBuilding(0, 'aegis_dome', isolatedSpotX, isolatedSpotZ, {
      free: true,
      instant: true,
      ignoreInfluence: true,
    });
    const satTech = placeWithinDomeRange(sim, 0, 'tech', satDome, 7.0);
    assert.ok(satDome && satTech);
    sim.step(SIM_DT);
    assert.equal(sim.strategy.shieldDomes.get(satDome.id).shieldHp, AEGIS_SHIELD_MAX_HP);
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
    assert.equal(sim.strategy.shieldDomes.get(satDome.id).shieldHp, 0, '2-launcher saturation overloads 1400 HP dome');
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
    sim.teams[0].credits = 80000;
    sim.teams[0].alloy = 30000;
    for (let i = 0; i < 4; i++) assert.ok(placeNearTeam(sim, 0, 'power'));
    assert.ok(placeNearTeam(sim, 0, 'tech'));

    const wonder1 = placeNearTeam(sim, 0, 'wonder');
    assert.ok(wonder1);
    assert.equal(sim.strategy.advanceWonder(0, wonder1.id).stage, 2);
    assert.equal(sim.strategy.advanceWonder(0, wonder1.id).stage, 3);
    assert.equal(sim.strategy.wonderVictory.active, true);
    assert.equal(sim.strategy.wonderVictory.duration, 150);

    // Step 10s into ascendance countdown, then destroy the Spire -> countdown MUST abort cleanly
    stepSeconds(sim, 10);
    assert.ok(sim.strategy.wonderVictory.timeLeft < 141 && sim.strategy.wonderVictory.timeLeft > 139);
    sim.damageBuilding(wonder1, wonder1.hp + 500);
    sim.step(SIM_DT);
    assert.equal(sim.strategy.wonderVictory.active, false, 'Destroying Sovereignty Spire aborts ascendance');
    assert.equal(sim.strategy.wonderVictory.buildingId, null);
    assert.equal(sim.gameOver, false, 'Match continues after Spire destruction');

    // Build a second Sovereignty Spire, ascend to Stage 3, and hold for full 150s countdown -> victory
    const wonder2 = placeNearTeam(sim, 0, 'wonder');
    assert.ok(wonder2);
    assert.equal(sim.strategy.advanceWonder(0, wonder2.id).stage, 2);
    assert.equal(sim.strategy.advanceWonder(0, wonder2.id).stage, 3);
    assert.equal(sim.strategy.wonderVictory.active, true);
    assert.equal(sim.strategy.wonderVictory.timeLeft, 150);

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
    const superweaponConfig = {
      economyPace: 'overdrive',
      catalystCap: 2,
      catalystCooldownSec: 45,
      wonderCountdownSec: 150,
      globalTelemetry: true,
    };
    const { hostNet, guestNet, connectGuest } = makeP2PMesh('HostAlpha', 'GuestBeta');
    hostNet.lobbyState = hostNet._buildInitialLobbyState({
      mapId: 'rustbasin',
      playerCount: 2,
      gameMode: 'superweapon_race',
      superweaponConfig,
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

    // Setup Replay v2 recorder matching hostSim
    const recorder = new ReplayManager();
    const tracker = new ReplayEventTracker();
    recorder.startRecording({
      simVersion: REPLAY_SIM_VERSION,
      mapId: 'rustbasin',
      seed: hostSim.seed,
      dayNightEnabled: false,
      weatherEnabled: false,
      matchConfig: {
        ...hostMatchStart.matchConfig,
        mapId: 'rustbasin',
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
    const yard1 = hostSim.buildings.find((b) => b.team === 1 && b.type === 'yard');
    assert.ok(yard0 && yard1);

    // Give both teams tech & superweapons via deterministic setup + recorded commands
    for (const t of [0, 1]) {
      for (let i = 0; i < 4; i++) assert.ok(placeNearTeam(hostSim, t, 'power'));
      assert.ok(placeNearTeam(hostSim, t, 'tech'));
    }
    const sw0 = placeNearTeam(hostSim, 0, 'superweapon');
    const sw1 = placeNearTeam(hostSim, 1, 'superweapon');
    const dome1 = placeWithinDomeRange(hostSim, 1, 'aegis_dome', yard1, 12.0);
    assert.ok(sw0 && sw1 && dome1);

    // Capture Save/Load & sync replay baseline after setup, then advance with deterministic net commands
    const savedBeforeStrike = clone(hostSim.serializeState());
    const savedRestored = makeDoomsdaySim({ seed: hostSim.seed, mapId: 'rustbasin' });
    assert.equal(savedRestored.restoreState(savedBeforeStrike), true);
    assert.equal(computeSimCheckpointHash(savedRestored), computeSimCheckpointHash(hostSim));

    // Issue recorded net command + Catalyst Strike on hostSim & savedRestored
    const advanceHost = (ticks) => {
      for (let i = 0; i < ticks; i++) {
        hostSim.step(SIM_DT);
        for (const ev of tracker.collect(hostSim)) {
          recorder.recordEvent(ev);
        }
        recorder.advanceTick(hostSim.tick);
        if (hostSim.tick % 200 === 0) {
          recorder.recordCheckpoint(hostSim.tick, computeSimCheckpointHash(hostSim));
        }
      }
    };

    advanceHost(20);
    stepTicks(savedRestored, 20);

    // Fire Catalyst Strike at yard1 (mid-windup)
    const strikePayload = { powerId: 'catalyst_strike', x: yard1.x, z: yard1.z };
    assert.equal(hostSim.executeNetCommand(0, 'usePower', strikePayload), true);
    assert.equal(savedRestored.executeNetCommand(0, 'usePower', strikePayload), true);

    advanceHost(20); // +1.0s (still in 2.5s windup)
    stepTicks(savedRestored, 20);
    assert.equal(computeSimCheckpointHash(savedRestored), computeSimCheckpointHash(hostSim));
    assert.equal(hostSim.doomsday.pendingStrikes.length, 1);

    // Sync full P2P snapshot mid-windup and verify guest WebMCP readout + FoW privacy
    hostNet.broadcastSnapshot(hostSim, { force: true, now: 1000 });
    assert.equal(guestSim.gameMode, 'superweapon_race');
    assert.equal(guestSim.doomsday.pendingStrikes.length, 1);

    const guestMcp = makeWebMcpCaller({
      getSim: () => guestSim,
      getLocalTeam: () => 1,
      isOnline: () => true,
      getSessionInfo: () => ({ role: 'guest', lastSnapshotAt: 1000, rttMs: 16 }),
      now: () => 1050,
    });
    guestMcp.bridge.syncMatchState({ inMatch: true, modalOpen: false });
    const gStatus = await guestMcp.call('get_match_status');
    const gTac = await guestMcp.call('get_tactical_snapshot');

    assert.equal(gStatus.gameMode, 'superweapon_race');
    assert.equal(gStatus.mode, 'multiplayer');
    assert.equal(gTac.match.gameMode, 'superweapon_race');
    assert.equal(gStatus.doomsday.teams[0].cannons[0].revealed, false, 'Guest cannot see unscouted host launcher');
    assert.equal(gStatus.doomsday.teams[0].cannons[0].x, null);
    assert.equal(gStatus.doomsday.teams[1].cannons[0].revealed, true, 'Guest sees own launcher coordinates');
    assert.equal(gStatus.doomsday.pendingStrikes[0].revealed, true, 'Guest sees strike inbound on own base');
    assert.ok(Math.abs(gStatus.doomsday.pendingStrikes[0].x - yard1.x) <= 0.1);
    assert.deepEqual(gTac.doomsday.pendingStrikes, gStatus.doomsday.pendingStrikes);
    guestMcp.bridge.destroy();

    // Advance past 2.5s windup -> impact absorbed by dome1, sync delta snapshot
    advanceHost(40);
    stepTicks(savedRestored, 40);
    assert.equal(computeSimCheckpointHash(savedRestored), computeSimCheckpointHash(hostSim));
    hostNet.broadcastSnapshot(hostSim, { force: true, now: 2000 });
    assert.equal(guestSim.tick, hostSim.tick);
    assert.equal(guestSim.doomsday.pendingStrikes.length, 0);
    assertNoNaNsInSim(hostSim, 'p2p-host-end');
    assertNoNaNsInSim(guestSim, 'p2p-guest-end');

    // Standalone Replay v2 deterministic recording + backward/forward seek parity
    const rec2 = new ReplayManager();
    const trk2 = new ReplayEventTracker();
    rec2.startRecording({
      simVersion: REPLAY_SIM_VERSION,
      mapId: 'rustbasin',
      seed: 2099,
      dayNightEnabled: false,
      weatherEnabled: false,
      matchConfig: {
        mapId: 'rustbasin',
        seed: 2099,
        gameMode: 'superweapon_race',
        superweaponConfig,
        slots: [
          { isHuman: false, faction: 'aurelia', difficulty: 'hard', allianceTeam: 1 },
          { isHuman: false, faction: 'ironbloom', difficulty: 'hard', allianceTeam: 2 },
        ],
      },
      teams: [
        {
          id: 0,
          name: 'TEAM 1',
          faction: 'aurelia',
          allianceTeam: 1,
          colorIndex: 0,
          isHuman: false,
          difficulty: 'hard',
        },
        {
          id: 1,
          name: 'TEAM 2',
          faction: 'ironbloom',
          allianceTeam: 2,
          colorIndex: 1,
          isHuman: false,
          difficulty: 'hard',
        },
      ],
    });
    const recSim = makeDoomsdaySim({
      seed: 2099,
      enableAI: true,
      superweaponConfig,
      slots: [
        { isHuman: false, faction: 'aurelia', difficulty: 'hard', allianceTeam: 1 },
        { isHuman: false, faction: 'ironbloom', difficulty: 'hard', allianceTeam: 2 },
      ],
    });
    rec2.recordCheckpoint(0, computeSimCheckpointHash(recSim));
    for (let t = 0; t < 800; t++) {
      recSim.step(SIM_DT);
      for (const ev of trk2.collect(recSim)) rec2.recordEvent(ev);
      rec2.advanceTick(recSim.tick);
      if (recSim.tick % 200 === 0) rec2.recordCheckpoint(recSim.tick, computeSimCheckpointHash(recSim));
    }

    const rawReplay = rec2.stopRecording(recSim.tick, buildReplaySummary(recSim));
    const imported = await rec2.importReplayData(await rec2.exportReplayBytes(rawReplay));
    const mismatches = [];
    const pbSim = makeDoomsdaySim({
      seed: 2099,
      enableAI: true,
      superweaponConfig,
      slots: [
        { isHuman: false, faction: 'aurelia', difficulty: 'hard', allianceTeam: 1 },
        { isHuman: false, faction: 'ironbloom', difficulty: 'hard', allianceTeam: 2 },
      ],
    });
    const pb = new PlaybackController(imported, {
      sim: pbSim,
      speed: 4,
      onCheckpointMismatch: (info) => mismatches.push(info),
    });

    pb.seekToTick(600);
    pb.seekToTick(200);
    pb.seekToTick(800);
    assert.deepEqual(mismatches, [], 'zero checkpoint mismatches across Doomsday Replay v2 backward/forward seeks');
    assert.equal(computeSimCheckpointHash(pb.sim), computeSimCheckpointHash(recSim));
    assertNoNaNsInSim(pb.sim, 'replay-seek-end');
  });

  // =========================================================================
  // 5. WebMCP Readouts & Strict FoW Gating (Skirmish/Siege Parity + 4P FFA FoW)
  // =========================================================================

  test('WebMCP get_match_status & get_tactical_snapshot enforce strict Doomsday FoW gating without touching Skirmish or Siege schemas', async () => {
    // 5a. Skirmish schema remains 100% untouched
    const skirmishSim = new Simulation(generateMap('rustbasin', 101), { enableAI: false, seed: 101 });
    const skirmishMcp = makeWebMcpCaller({ getSim: () => skirmishSim, getLocalTeam: () => 0 });
    skirmishMcp.bridge.syncMatchState({ inMatch: true, modalOpen: false });
    const skStatus = await skirmishMcp.call('get_match_status');
    const skTac = await skirmishMcp.call('get_tactical_snapshot');
    assert.equal('gameMode' in skStatus, false, 'skirmish get_match_status omits gameMode');
    assert.equal('doomsday' in skStatus, false, 'skirmish get_match_status omits doomsday');
    assert.equal('gameMode' in skTac.match, false, 'skirmish get_tactical_snapshot.match omits gameMode');
    assert.equal('doomsday' in skTac, false, 'skirmish get_tactical_snapshot omits doomsday');
    skirmishMcp.bridge.destroy();

    // 5b. Siege Protocol schema remains 100% untouched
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
    assert.equal('waveSurvival' in sgStatus, true);
    assert.equal('doomsday' in sgStatus, false, 'siege get_match_status omits doomsday');
    assert.equal('doomsday' in sgTac, false, 'siege get_tactical_snapshot omits doomsday');
    siegeMcp.bridge.destroy();

    // 5c. Doomsday 4P FFA strict FoW gating across Solo, Observer (-1), Replay POV, ignoreFog, and Ended phase
    const ffaSlots = [
      { isHuman: true, faction: 'ironbloom', allianceTeam: 1 },
      { isHuman: false, faction: 'aurelia', allianceTeam: 2 },
      { isHuman: false, faction: 'glassbone', allianceTeam: 3 },
      { isHuman: false, faction: 'rustborn', allianceTeam: 4 },
    ];
    const sim = makeDoomsdaySim({
      mapId: 'quadrant_megaplex',
      players: 4,
      seed: 9095,
      slots: ffaSlots,
      superweaponConfig: { economyPace: 'fast', catalystCap: 2, catalystCooldownSec: 45, wonderCountdownSec: 150 },
    });

    for (const t of [0, 1, 2]) {
      for (let i = 0; i < 4; i++) assert.ok(placeNearTeam(sim, t, 'power'));
      assert.ok(placeNearTeam(sim, t, 'tech'));
    }
    const sw0 = placeNearTeam(sim, 0, 'superweapon');
    const sw1 = placeNearTeam(sim, 1, 'superweapon');
    const sw2 = placeNearTeam(sim, 2, 'superweapon');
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

    const t0Status = await call('get_match_status');
    const t0Tac = await call('get_tactical_snapshot');
    assert.equal(t0Status.gameMode, 'superweapon_race');
    assert.equal(t0Tac.match.gameMode, 'superweapon_race');
    assert.equal(t0Status.doomsday.active, true);
    assert.equal(t0Status.doomsday.config.catalystCap, 2);
    assert.equal(t0Status.doomsday.economyMult, 1.75);

    // Team 0 sees own launcher coordinates, hides unscouted Team 1 & Team 2 launcher coordinates
    assert.equal(t0Status.doomsday.teams[0].cannons[0].revealed, true);
    assert.equal(t0Status.doomsday.teams[0].cannons[0].x, sw0.x);
    assert.equal(t0Status.doomsday.teams[1].cannons[0].revealed, false);
    assert.equal(t0Status.doomsday.teams[1].cannons[0].x, null);
    assert.equal(t0Status.doomsday.teams[1].cannons[0].z, null);
    assert.equal(t0Status.doomsday.teams[2].cannons[0].revealed, false);
    assert.equal(t0Status.doomsday.teams[2].cannons[0].x, null);
    assert.equal(t0Tac.doomsday.teams[1].cannons[0].x, null, 'tactical snapshot masks unrevealed launcher X');

    // Enemy-on-enemy strike (Team 1 -> Team 2) stays masked; inbound strike on Team 0 is revealed!
    const hiddenStrike = t0Status.doomsday.pendingStrikes.find((s) => s.team === 1);
    const inboundStrike = t0Status.doomsday.pendingStrikes.find((s) => s.team === 2);
    assert.ok(hiddenStrike && inboundStrike);
    assert.equal(hiddenStrike.revealed, false);
    assert.equal(hiddenStrike.x, null, 'Unrevealed enemy-on-enemy strike target X stays hidden under FoW');
    assert.equal(hiddenStrike.z, null, 'Unrevealed enemy-on-enemy strike target Z stays hidden under FoW');
    assert.equal(inboundStrike.revealed, true);
    assert.equal(inboundStrike.x, Math.round(yard0.x * 10) / 10);
    assert.equal(inboundStrike.z, Math.round(yard0.z * 10) / 10);

    // Observer (localTeam = -1) sees ALL launchers and strikes
    localTeam = -1;
    observing = true;
    const obsStatus = await call('get_match_status');
    assert.equal(obsStatus.doomsday.teams[1].cannons[0].revealed, true);
    assert.equal(obsStatus.doomsday.teams[1].cannons[0].x, sw1.x);
    assert.equal(obsStatus.doomsday.pendingStrikes.find((s) => s.team === 1).revealed, true);
    assert.equal(obsStatus.doomsday.pendingStrikes.find((s) => s.team === 1).x, Math.round(yard2.x * 10) / 10);

    // Replay POV observer (localTeam = 0, ignoreFog = false) still enforces FoW gating
    localTeam = 0;
    const povStatus = await call('get_match_status');
    assert.equal(povStatus.doomsday.teams[1].cannons[0].revealed, false);
    assert.equal(povStatus.doomsday.teams[1].cannons[0].x, null);
    assert.equal(povStatus.doomsday.pendingStrikes.find((s) => s.team === 1).x, null);

    // ignoreFog = true reveals all coordinates in get_tactical_snapshot
    ignoreFog = true;
    const unmaskedTac = await call('get_tactical_snapshot');
    assert.equal(unmaskedTac.doomsday.teams[1].cannons[0].revealed, true);
    assert.equal(unmaskedTac.doomsday.teams[1].cannons[0].x, sw1.x);
    assert.equal(unmaskedTac.doomsday.pendingStrikes.find((s) => s.team === 1).revealed, true);
    ignoreFog = false;
    observing = false;

    // Legitimately scouting Team 1's superweapon reveals Team 1 while keeping Team 2 masked
    sim.fog.revealCircle(sw1.tx + 1, sw1.tz + 1, 6, FOG_VISIBLE);
    const scoutedTac = await call('get_tactical_snapshot');
    assert.equal(scoutedTac.doomsday.teams[1].cannons[0].revealed, true);
    assert.equal(scoutedTac.doomsday.teams[1].cannons[0].x, sw1.x);
    assert.equal(scoutedTac.doomsday.teams[2].cannons[0].revealed, false);
    assert.equal(scoutedTac.doomsday.teams[2].cannons[0].x, null);

    // End screen keeps get_match_status registered with final Doomsday readout
    sim.teams[0].credits = 80000;
    sim.teams[0].alloy = 30000;
    const wonder0 = placeNearTeam(sim, 0, 'wonder');
    assert.ok(wonder0);
    sim.strategy.advanceWonder(0, wonder0.id);
    sim.strategy.advanceWonder(0, wonder0.id);
    stepSeconds(sim, 150.2);
    assert.equal(sim.gameOver, true);
    bridge.syncMatchState({ phase: 'ended', modalOpen: true });
    const endedStatus = await call('get_match_status');
    assert.equal(endedStatus.gameOver, true);
    assert.equal(endedStatus.gameMode, 'superweapon_race');
    assert.equal(endedStatus.victoryReason, 'wonder_ascendance');
    assert.equal(endedStatus.localResult, 'victory');
    assert.equal(endedStatus.doomsday.wonderVictory.active, true);
    assert.equal(endedStatus.doomsday.teams[0].wonderStage, 3);

    bridge.destroy();
  });
});
