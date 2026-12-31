import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, test } from 'vite-plus/test';
import {
  MAP_CATALOG,
  SIM_DT,
  SURVIVAL_MAPS,
  getMapsForMode,
  getSelectableMapPlayerCounts,
} from '../src/game/config.js';
import { generateMap } from '../src/game/mapGen.js';
import { PlaybackController } from '../src/game/replayManager.js';
import { ReplayEventTracker, buildReplaySummary } from '../src/game/replaySession.js';
import { reconstructFullNetSnapshot } from '../src/game/sim/netCommands.js';
import { Simulation } from '../src/game/simulation.js';
import type { SuperweaponRaceConfig } from '../src/game/types.js';
import { DialogsController, normalizeSuperweaponConfig } from '../src/ui/dialogs.js';
import { getDoomsdayStackViewState, getVisibleDoomsdayStrikes } from '../src/ui/hud.js';
import { ObserverHud } from '../src/ui/observerHud.js';
import { captureSkirmishSetup, normalizeSkirmishSetup, skirmishSetupToOptions } from '../src/ui/skirmishSetupStore.js';
import {
  advanceWonderStrict,
  asHudSim,
  asNetSim,
  asObserverSim,
  asReplaySim,
  asSimMap,
  buildTwoTeamSuperweapons,
  checkpointHash,
  getStrategy,
  installModeLobbyDom,
  makeDoomsdaySim,
  makeMultiPeerMesh,
  makeTwoPlayerHumanMpSlots,
  placeBuildingNearTeam,
  startModeReplayRecording,
  wireAndLaunchMultiPeerMatch,
} from './modeBatchHelpers.js';
import { createFakeElement } from './testDom.js';
import { deepClone, stepSeconds, stepTicks } from './testModeHelpers.js';

function seedDoomsdayTechBase(sim: Simulation, includeEnemyDome = false): void {
  for (let t = 0; t < 2; t++) {
    sim.teams[t].credits = 60000;
    sim.teams[t].alloy = 30000;
    for (let i = 0; i < 6; i++) placeBuildingNearTeam(sim, t, 'power', { free: true, instant: true });
    placeBuildingNearTeam(sim, t, 'tech', { free: true, instant: true });
  }
  placeBuildingNearTeam(sim, 0, 'superweapon', { free: true, instant: true });
  if (includeEnemyDome) {
    placeBuildingNearTeam(sim, 0, 'superweapon', { free: true, instant: true });
    placeBuildingNearTeam(sim, 1, 'aegis_dome', { free: true, instant: true });
    placeBuildingNearTeam(sim, 1, 'superweapon', { free: true, instant: true });
  }
  placeBuildingNearTeam(sim, 0, 'wonder', { free: true, instant: true });
  sim.recalculateEconomy();
}

// =========================================================================
// 1. Lobby Mode Switcher, Ruleset Controls, All 21 Maps & Store Round-Trip
// =========================================================================

describe('Issue #208: Doomsday Protocol lobby ruleset controls, setup store & main wiring', () => {
  it('switches cleanly between Skirmish, Siege Protocol, and Doomsday Protocol across all 21 2P-6P + procedural maps', () => {
    const dom = installModeLobbyDom({ includeDoomsday: true, includeSiege: true });
    try {
      const ctrl = new DialogsController();

      // Default is Skirmish: Doomsday panel hidden
      expect(ctrl.lobbyState.gameMode).toBe('skirmish');
      expect(dom.get('lobby-doomsday-panel').hidden).toBe(true);
      expect(dom.get('lobby-siege-panel').hidden).toBe(true);

      // Switch to Doomsday Protocol
      dom.get('btn-gamemode-doomsday').click();
      expect(ctrl.lobbyState.gameMode).toBe('superweapon_race');
      expect(dom.get('skirmish-dialog').dataset.gameMode).toBe('superweapon_race');
      expect(dom.get('lobby-subtitle').textContent).toBe('Doomsday Protocol');
      expect(dom.get('lobby-doomsday-panel').hidden).toBe(false);
      expect(dom.get('lobby-siege-panel').hidden).toBe(true);
      expect(dom.get('tab-map-survival').hidden).toBe(true);
      expect(dom.get('tab-map-2p').hidden).toBe(false);
      expect(dom.get('tab-map-3p').hidden).toBe(false);
      expect(dom.get('tab-map-4p').hidden).toBe(false);
      expect(dom.get('tab-map-6p').hidden).toBe(false);
      expect(dom.get('tab-map-procedural').hidden).toBe(false);

      // All 21 existing 2P-6P maps + procedural are available in Doomsday Protocol
      const nonProcMaps = MAP_CATALOG.filter((m) => m.id !== 'procedural');
      expect(nonProcMaps).toHaveLength(27);
      const modeMaps = getMapsForMode('superweapon_race');
      expect(modeMaps.filter((m) => m.id !== 'procedural').map((m) => m.id)).toEqual(nonProcMaps.map((m) => m.id));
      expect(modeMaps.some((m) => m.id === 'procedural')).toBe(true);

      // Check rendered map cards across 2P, 3P, 4P, 6P filters in the Map Browser (led by Custom Seed)
      for (const cat of ['2', '3', '4', '6']) {
        ctrl.frontMapBrowser?.setPlayerFilter(cat);
        const expectedIds = [
          'procedural',
          ...nonProcMaps
            .filter((m) => getSelectableMapPlayerCounts(m.id)?.includes(Number(cat)) ?? m.players === Number(cat))
            .map((m) => m.id),
        ];
        const renderedIds = dom.get('lobby-map-cards').children.map((c) => c.dataset.mapId);
        expect(renderedIds).toEqual(expectedIds);
      }

      // Ruleset controls: Catalyst Cap (1 | 2 | unlimited), Economy Pace (fast | overdrive), Wonder Countdown (120 | 150 | 240)
      dom.get('doomsday-cap-group').querySelector('[data-doomsday-cap="unlimited"]')?.click();
      dom.get('doomsday-pace-group').querySelector('[data-doomsday-pace="overdrive"]')?.click();
      dom.get('doomsday-wonder-group').querySelector('[data-doomsday-wonder="120"]')?.click();

      expect(ctrl.lobbyState.superweaponConfig).toEqual({
        economyPace: 'overdrive',
        catalystCap: 'unlimited',
        catalystCooldownSec: 45,
        wonderCountdownSec: 120,
        globalTelemetry: true,
      });
      expect(dom.get('lobby-doomsday-hint').textContent).toContain('2.25×');
      expect(dom.get('lobby-doomsday-hint').textContent).toContain('Cap Unlimited');
      expect(dom.get('lobby-doomsday-hint').textContent).toContain('120s Wonder');
      expect(dom.get('lobby-doomsday-hint').textContent).toContain('-40% Tech');
      expect(dom.get('lobby-summary-pill').textContent).toContain('Doomsday');

      // Each setting carries a line saying what the selected option does
      const unlimited = 'You can build any number of Orbital Slag-Silos, each with a Catalyst strike every 45s.';
      expect(dom.get('doomsday-cap-desc').textContent).toBe(unlimited);
      expect(dom.get('doomsday-pace-desc').textContent).toContain('×2.25');
      expect(dom.get('doomsday-wonder-desc').textContent).toContain('120s');

      // Pointing at another option previews its line; leaving the panel restores the selected one
      const capOne = dom.get('doomsday-cap-group').querySelector('[data-doomsday-cap="1"]');
      assert.ok(capOne);
      capOne.dispatchEvent({ type: 'pointerover', target: capOne });
      expect(dom.get('doomsday-cap-desc').textContent).toMatch(/^One Orbital Slag-Silo per commander/);
      expect(dom.get('doomsday-cap-desc').classList.contains('is-preview')).toBe(true);
      dom.get('lobby-doomsday-panel').dispatchEvent({ type: 'pointerleave', target: dom.get('lobby-doomsday-panel') });
      expect(dom.get('doomsday-cap-desc').textContent).toBe(unlimited);
      expect(dom.get('doomsday-cap-desc').classList.contains('is-preview')).toBe(false);

      // Test remaining ruleset buttons (Cap 1, Pace Fast, Wonder 240s)
      dom.get('doomsday-cap-group').querySelector('[data-doomsday-cap="1"]')?.click();
      dom.get('doomsday-pace-group').querySelector('[data-doomsday-pace="fast"]')?.click();
      dom.get('doomsday-wonder-group').querySelector('[data-doomsday-wonder="240"]')?.click();
      expect(ctrl.lobbyState.superweaponConfig).toEqual({
        economyPace: 'fast',
        catalystCap: 1,
        catalystCooldownSec: 45,
        wonderCountdownSec: 240,
        globalTelemetry: true,
      });

      const opts = ctrl.getSkirmishOptions() as Record<string, unknown>;
      expect(opts.gameMode).toBe('superweapon_race');
      expect(opts.superweaponConfig).toEqual({
        economyPace: 'fast',
        catalystCap: 1,
        catalystCooldownSec: 45,
        wonderCountdownSec: 240,
        globalTelemetry: true,
      });

      // Switching to Siege Protocol and back to Doomsday preserves superweaponConfig & returns from survival maps
      dom.get('btn-gamemode-siege').click();
      expect({
        gameMode: ctrl.lobbyState.gameMode,
        siegeHidden: dom.get('lobby-siege-panel').hidden,
        doomsdayHidden: dom.get('lobby-doomsday-panel').hidden,
        onSurvivalMap: SURVIVAL_MAPS.some((m) => m.id === ctrl.lobbyState.mapId),
      }).toEqual({
        gameMode: 'siege_protocol',
        siegeHidden: false,
        doomsdayHidden: true,
        onSurvivalMap: true,
      });

      dom.get('btn-gamemode-doomsday').click();
      expect(ctrl.lobbyState.gameMode).toBe('superweapon_race');
      expect(dom.get('lobby-doomsday-panel').hidden).toBe(false);
      expect(dom.get('lobby-siege-panel').hidden).toBe(true);
      expect(SURVIVAL_MAPS.some((m) => m.id === ctrl.lobbyState.mapId)).toBe(false);
      expect(ctrl.lobbyState.superweaponConfig?.catalystCap).toBe(1);

      // Switching back to Skirmish keeps Skirmish flow 100% intact
      dom.get('btn-gamemode-skirmish').click();
      expect(ctrl.lobbyState.gameMode).toBe('skirmish');
      expect(dom.get('lobby-doomsday-panel').hidden).toBe(true);
      const skirmishOpts = ctrl.getSkirmishOptions() as Record<string, unknown>;
      expect(skirmishOpts.gameMode).toBe('skirmish');
      expect(skirmishOpts.superweaponConfig).toBeUndefined();

      // Guest syncMultiplayerState receives Doomsday config and locks Doomsday panel read-only
      ctrl.syncMultiplayerState({
        roomCode: 'DOOM1',
        role: 'guest',
        localTeam: 1,
        gameMode: 'superweapon_race',
        superweaponConfig: {
          economyPace: 'overdrive',
          catalystCap: 'unlimited',
          wonderCountdownSec: 120,
        },
        mapId: 'six_sector_ring',
        slots: makeTwoPlayerHumanMpSlots({ guestFaction: 'glassbone', guestAlliance: 2 }),
      });
      expect(ctrl.lobbyState.gameMode).toBe('superweapon_race');
      expect(ctrl.lobbyState.superweaponConfig?.economyPace).toBe('overdrive');
      expect(ctrl.lobbyState.superweaponConfig?.catalystCap).toBe('unlimited');
      expect(ctrl.lobbyState.superweaponConfig?.wonderCountdownSec).toBe(120);
      expect(dom.get('lobby-doomsday-panel').hidden).toBe(false);
      expect(dom.get('lobby-doomsday-panel').classList.contains('is-readonly')).toBe(true);
      expect(dom.get('btn-gamemode-doomsday').disabled).toBe(true);
    } finally {
      dom.restore();
    }
  });

  it('persists superweapon_race & superweaponConfig through skirmishSetupStore, setSkirmishOptions, and HTML/main.ts wiring', () => {
    const dom = installModeLobbyDom({ includeDoomsday: true, includeSiege: true });
    try {
      expect(
        normalizeSuperweaponConfig({
          economyPace: 'overdrive',
          catalystCap: 'unlimited',
          wonderCountdownSec: 240,
        })
      ).toEqual({
        economyPace: 'overdrive',
        catalystCap: 'unlimited',
        catalystCooldownSec: 45,
        wonderCountdownSec: 240,
        globalTelemetry: true,
      });

      const captured = captureSkirmishSetup(
        {
          gameMode: 'superweapon_race',
          superweaponConfig: {
            economyPace: 'overdrive',
            catalystCap: 1,
            catalystCooldownSec: 45,
            wonderCountdownSec: 120,
            globalTelemetry: true,
          },
          mapId: 'quadrant_megaplex',
          procedural: { enabled: false, players: 4, theme: 'megacity', seedText: '1337' },
          startingCredits: 3000,
          slots: [
            { isHuman: true, faction: 'ironbloom', allianceTeam: 1 },
            { isHuman: false, faction: 'glassbone', difficulty: 'hard', allianceTeam: 2 },
            { isHuman: false, faction: 'chitin', difficulty: 'hard', allianceTeam: 3 },
            { isHuman: false, faction: 'aurelia', difficulty: 'hard', allianceTeam: 4 },
          ],
        },
        4
      );
      const restoredRecord = normalizeSkirmishSetup(deepClone(captured));
      assert.ok(restoredRecord);
      expect(restoredRecord.gameMode).toBe('superweapon_race');
      expect(restoredRecord.superweaponConfig).toEqual({
        economyPace: 'overdrive',
        catalystCap: 1,
        catalystCooldownSec: 45,
        wonderCountdownSec: 120,
        globalTelemetry: true,
      });

      const opts = skirmishSetupToOptions(restoredRecord);
      expect(opts.gameMode).toBe('superweapon_race');
      expect((opts.superweaponConfig as SuperweaponRaceConfig | undefined)?.wonderCountdownSec).toBe(120);

      const ctrl = new DialogsController();
      ctrl.setSkirmishOptions(opts);
      expect(ctrl.lobbyState.gameMode).toBe('superweapon_race');
      expect(ctrl.lobbyState.superweaponConfig).toEqual(restoredRecord.superweaponConfig);
      expect(dom.get('lobby-doomsday-panel').hidden).toBe(false);
      expect(dom.get('doomsday-cap-group').querySelector('[data-doomsday-cap="1"]')?.classList.contains('active')).toBe(
        true
      );
      expect(
        dom.get('doomsday-pace-group').querySelector('[data-doomsday-pace="overdrive"]')?.classList.contains('active')
      ).toBe(true);
      expect(
        dom.get('doomsday-wonder-group').querySelector('[data-doomsday-wonder="120"]')?.classList.contains('active')
      ).toBe(true);

      const html = readFileSync(join(process.cwd(), 'index.html'), 'utf8');
      expect(html).toContain('id="btn-gamemode-doomsday"');
      expect(html).toContain('data-game-mode="superweapon_race"');
      expect(html).toContain('id="lobby-doomsday-panel"');
      expect(html).toContain('id="doomsday-cap-group"');
      expect(html).toContain('id="doomsday-pace-group"');
      expect(html).toContain('id="doomsday-wonder-group"');

      const mainSrc = readFileSync(join(process.cwd(), 'src/app/matchLifecycle.ts'), 'utf8');
      expect(mainSrc).toContain('normalizeSuperweaponRaceConfig');
      expect(mainSrc).toContain("opts.superweaponConfig ? 'superweapon_race'");
    } finally {
      dom.restore();
    }
  });
});

// =========================================================================
// 2. Save/Load Serialization Mid-Windup & Bit-for-Bit Determinism
// =========================================================================

test('Issue #208: Save/Load mid-windup and mid-Wonder countdown restores Doomsday state with bit-for-bit determinism', () => {
  const seed = 7208;
  const superweaponConfig: SuperweaponRaceConfig = {
    economyPace: 'overdrive',
    catalystCap: 2,
    catalystCooldownSec: 45,
    wonderCountdownSec: 120,
    globalTelemetry: true,
  };

  const simRef = makeDoomsdaySim({ mapId: 'rustbasin', seed, superweaponConfig });
  seedDoomsdayTechBase(simRef, true);

  const dome = simRef.buildings.find((b) => b.team === 1 && b.type === 'aegis_dome');
  const wonder = simRef.buildings.find((b) => b.team === 0 && b.type === 'wonder');
  assert.ok(dome && wonder);

  // Advance Wonder to Stage 3 (120s countdown active), fire 1st cannon at t=0, step 1.0s, fire 2nd cannon at t=1.0s
  assert.equal(advanceWonderStrict(simRef, 0, wonder.id).ok, true);
  assert.equal(advanceWonderStrict(simRef, 0, wonder.id).ok, true);
  assert.equal(simRef.castPower(0, 'catalyst_strike', dome.x, dome.z), true);
  stepSeconds(simRef, 1.0);
  assert.equal(simRef.castPower(0, 'catalyst_strike', dome.x, dome.z), true);
  stepSeconds(simRef, 0.5);

  assert.ok(simRef.doomsday);
  const midState = simRef.doomsday.getState(-1);
  assert.equal(midState.pendingStrikes.length, 2, 'two active windups in flight');
  assert.equal(midState.wonderVictory.active, true);
  assert.equal(midState.wonderVictory.duration, 120);

  // Save mid-windup and restore onto a fresh sim starting in skirmish mode
  const saved = deepClone(simRef.serializeState());
  const simLoaded = new Simulation(asSimMap(generateMap('rustbasin', seed)), {
    enableAI: false,
    seed,
    dayNightEnabled: false,
    weatherEnabled: false,
    gameMode: 'skirmish',
  });
  assert.equal(simLoaded.restoreState(deepClone(saved)), true);
  assert.equal(simLoaded.gameMode, 'superweapon_race');
  assert.deepEqual(simLoaded.superweaponConfig, simRef.superweaponConfig);
  assert.equal(checkpointHash(simLoaded), checkpointHash(simRef));
  assert.ok(simLoaded.doomsday);
  assert.deepEqual(simLoaded.doomsday.serialize(), simRef.doomsday.serialize());

  // Step both past both strike impacts and 600 ticks total -> bit-for-bit parity
  stepTicks(simRef, 600);
  stepTicks(simLoaded, 600);

  assert.equal(simLoaded.tick, simRef.tick);
  assert.equal(simLoaded.time, simRef.time);
  assert.equal(simLoaded.rng.state, simRef.rng.state);
  assert.equal(simLoaded.doomsday.rng.state, simRef.doomsday.rng.state);
  assert.equal(checkpointHash(simLoaded), checkpointHash(simRef));
  assert.deepEqual(simLoaded.doomsday.serialize(), simRef.doomsday.serialize());
  assert.deepEqual(simLoaded.doomsday.getState(-1), simRef.doomsday.getState(-1));
  assert.equal(getStrategy(simLoaded).wonderVictory.timeLeft, getStrategy(simRef).wonderVictory.timeLeft);

  // Checkpoint hash detects Doomsday cooldown/strike state changes
  const hashBeforeMut = checkpointHash(simLoaded);
  const firstLauncher = Array.from(simLoaded.doomsday.launchers.values())[0];
  assert.ok(firstLauncher);
  firstLauncher.cooldownRemaining += 5;
  assert.notEqual(checkpointHash(simLoaded), hashBeforeMut, 'computeSimCheckpointHash detects Doomsday cooldown drift');

  // Legacy Skirmish save loaded onto an active Doomsday sim clears Doomsday cleanly
  const skirmish = new Simulation(asSimMap(generateMap('rustbasin', 101)), {
    enableAI: false,
    seed: 101,
    gameMode: 'skirmish',
  });
  stepTicks(skirmish, 10);
  const legacySnap = deepClone(skirmish.serializeState()) as Record<string, unknown>;
  delete legacySnap.gameMode;
  delete legacySnap.superweaponConfig;
  delete legacySnap.doomsday;
  assert.equal(simLoaded.restoreState(legacySnap as Parameters<Simulation['restoreState']>[0]), true);
  assert.equal(simLoaded.gameMode, 'skirmish');
  assert.equal(simLoaded.superweaponConfig, null);
  assert.equal(simLoaded.doomsday, null);
});

// =========================================================================
// 3. 2P-6P P2P Lobby Sync, Full/Delta Snapshots & Strict Guest FoW
// =========================================================================

test('Issue #208: 2P, 4P, and 6P P2P lobby, match_start, full/delta snapshots, and strict FoW guest telemetry round-trip', () => {
  const cases = [
    { mapId: 'rustbasin', guests: ['Guest1'], alliances: [1, 2] },
    { mapId: 'quadrant_megaplex', guests: ['Guest1', 'Guest2', 'Guest3'], alliances: [1, 2, 1, 2] },
    {
      mapId: 'six_sector_ring',
      guests: ['Guest1', 'Guest2', 'Guest3', 'Guest4', 'Guest5'],
      alliances: [1, 2, 1, 2, 1, 2],
    },
  ];

  for (const tc of cases) {
    const mesh = makeMultiPeerMesh('HostLead', tc.guests, 'DOOM-SYNC');
    const { hostNet, guests } = mesh;
    hostNet.lobbyState = hostNet._buildInitialLobbyState({
      mapId: tc.mapId,
      playerCount: tc.guests.length + 1,
      gameMode: 'superweapon_race',
      superweaponConfig: {
        economyPace: 'fast',
        catalystCap: 2,
        wonderCountdownSec: 150,
      },
      slots: tc.alliances.map((a, idx) => ({
        slotIndex: idx,
        allianceTeam: a,
        type: idx === 0 ? 'human' : 'open',
      })),
    });
    mesh.connectGuests();

    for (const g of guests) {
      assert.equal(g.net.lobbyState?.gameMode, 'superweapon_race');
      assert.deepEqual(g.net.lobbyState?.superweaponConfig, {
        economyPace: 'fast',
        catalystCap: 2,
        catalystCooldownSec: 45,
        wonderCountdownSec: 150,
        globalTelemetry: true,
      });
    }

    // Host updates Doomsday ruleset in lobby before launch
    assert.equal(
      hostNet.updateLobbyConfig({
        superweaponConfig: {
          economyPace: 'overdrive',
          catalystCap: 'unlimited',
          wonderCountdownSec: 120,
        },
      }),
      true
    );
    for (const g of guests) {
      assert.equal(g.net.lobbyState?.superweaponConfig?.economyPace, 'overdrive');
      assert.equal(g.net.lobbyState?.superweaponConfig?.catalystCap, 'unlimited');
      assert.equal(g.net.lobbyState?.superweaponConfig?.wonderCountdownSec, 120);
    }

    const { hostSim: activeHostSim, guestSims } = wireAndLaunchMultiPeerMatch(mesh, tc.mapId);
    assert.equal(guestSims.size, tc.guests.length);
    assert.equal(activeHostSim.gameMode, 'superweapon_race');
    assert.equal(activeHostSim.superweaponConfig?.economyPace, 'overdrive');

    for (const [pid, gSim] of guestSims.entries()) {
      assert.equal(gSim.gameMode, 'superweapon_race', `${pid} gameMode`);
      assert.deepEqual(gSim.superweaponConfig, activeHostSim.superweaponConfig, `${pid} superweaponConfig`);
      assert.ok(gSim.doomsday?.active, `${pid} doomsday active`);
    }

    // Host places power + tech + superweapon on Team 0 and Team 1
    const { sw0, sw1 } = buildTwoTeamSuperweapons(activeHostSim);
    activeHostSim.step(SIM_DT);

    // Broadcast keyframe snapshot
    hostNet.broadcastSnapshot(asNetSim(activeHostSim), { force: true, now: 1000 });

    // Verify Guest 1 (Team 1, hostile to Team 0) sees counts/status but NOT unrevealed Team 0 coordinates
    const g1Sim = guestSims.get(guests[0].peerId);
    assert.ok(g1Sim?.doomsday);
    const g1View = g1Sim.doomsday.getState(g1Sim.localTeam);
    assert.equal(g1View.teams[0].cannonCount, 1);
    assert.equal(g1View.teams[0].cannons[0].status, 'ready');
    assert.equal(g1View.teams[0].cannons[0].revealed, false);
    assert.equal(g1View.teams[0].cannons[0].x, null, `${tc.mapId} guest1 must not see unrevealed host cannon X`);
    assert.equal(g1View.teams[0].cannons[0].z, null, `${tc.mapId} guest1 must not see unrevealed host cannon Z`);

    const stackView = getDoomsdayStackViewState(asHudSim(g1Sim), g1Sim.localTeam, false);
    assert.equal(stackView.visible, true);
    assert.equal(stackView.teams[0].cannons[0].revealed, false);
    assert.equal(stackView.teams[0].cannons[0].x, null);

    // In 4P/6P, Team 2 is allied with Team 0 and SHOULD see Team 0's cannon coordinates
    if (guests.length >= 2) {
      const g2Sim = guestSims.get(guests[1].peerId);
      assert.ok(g2Sim?.doomsday);
      const g2View = g2Sim.doomsday.getState(g2Sim.localTeam);
      assert.equal(g2View.teams[0].cannons[0].revealed, true);
      assert.equal(g2View.teams[0].cannons[0].x, sw0.x);
      assert.equal(g2View.teams[0].cannons[0].z, sw0.z);
    }

    // Host (Team 0) fires a strike near Team 1's yard
    const yard1 = activeHostSim.buildings.find((b) => b.team === 1 && b.type === 'yard');
    assert.ok(yard1);
    assert.equal(activeHostSim.castPower(0, 'catalyst_strike', yard1.x, yard1.z), true);
    stepSeconds(activeHostSim, 0.5);

    // Verify explicit delta reconstruction + live NetSession delta broadcast
    const baseFull = deepClone(activeHostSim.packNetSnapshot(0));
    (baseFull as unknown as Record<string, unknown>).netSeq = 500;
    activeHostSim.step(SIM_DT);
    const deltaSnap = deepClone(activeHostSim.packNetSnapshot(0, baseFull));
    (deltaSnap as unknown as Record<string, unknown>).netSeq = 501;
    assert.equal((deltaSnap as unknown as Record<string, unknown>).delta, true);
    const rebuilt = reconstructFullNetSnapshot(baseFull, deltaSnap) as unknown as Record<string, unknown>;
    assert.equal(rebuilt.gameMode, 'superweapon_race');
    assert.deepEqual(rebuilt.superweaponConfig, activeHostSim.superweaponConfig);
    assert.ok(rebuilt.doomsday);

    const prevDeltas = hostNet.stats.deltasSent;
    hostNet.broadcastSnapshot(asNetSim(activeHostSim), { force: true, now: 2000 });
    assert.ok(hostNet.stats.deltasSent > prevDeltas, `${tc.mapId} sends delta snapshots`);

    const g1AfterDelta = g1Sim.doomsday.getState(g1Sim.localTeam);
    assert.equal(g1AfterDelta.pendingStrikes.length, 1);
    assert.equal(g1AfterDelta.pendingStrikes[0].revealed, true, 'strike targeting Guest 1 base is revealed');
    assert.equal(g1AfterDelta.pendingStrikes[0].x, yard1.x);
    assert.equal(getVisibleDoomsdayStrikes(asHudSim(g1Sim), g1Sim.localTeam, false).length, 1);

    // Guest 1 cannon building charge synced
    const g1Sw1 = g1Sim.buildings.find((b) => b.id === sw1.id);
    assert.ok(g1Sw1);
    assert.equal(g1Sw1.charge, 1);

    // Host launches a 2nd strike into unexplored coordinates -> Guest 1 must NOT see target coordinates
    const sw0b = placeBuildingNearTeam(activeHostSim, 0, 'superweapon', { free: true, instant: true });
    assert.ok(sw0b);
    const unrevealedX = sw0.x;
    const unrevealedZ = sw0.z;
    activeHostSim.step(SIM_DT);
    assert.equal(activeHostSim.castPower(0, 'catalyst_strike', unrevealedX, unrevealedZ), true);
    hostNet.broadcastSnapshot(asNetSim(activeHostSim), { force: true, now: 3000 });

    const g1Strikes = g1Sim.doomsday.getState(g1Sim.localTeam).pendingStrikes;
    const hiddenStrike = g1Strikes.find((s) => s.launcherId === sw0b.id);
    assert.ok(hiddenStrike, 'pending strike count synced on guest');
    assert.equal(hiddenStrike.revealed, false);
    assert.equal(hiddenStrike.x, null, 'unrevealed strike target X hidden under FoW');
    assert.equal(hiddenStrike.z, null, 'unrevealed strike target Z hidden under FoW');

    // Once Guest 1 scouts Host's superweapon tile, coordinates reveal on Guest 1
    g1Sim.fog.revealCircle(sw0.tx + 2, sw0.tz + 2, 6);
    assert.equal(
      g1Sim.doomsday.getState(g1Sim.localTeam).teams[0].cannons[0].revealed,
      false,
      'client-only sight cannot unmask the launcher'
    );
    activeHostSim.getTeamFog(1).revealCircle(sw0.tx + 2, sw0.tz + 2, 6);
    hostNet.broadcastSnapshot(asNetSim(activeHostSim), { force: true, now: 3100 });
    const g1Scouted = g1Sim.doomsday.getState(g1Sim.localTeam);
    assert.equal(g1Scouted.teams[0].cannons[0].revealed, true);
    assert.equal(g1Scouted.teams[0].cannons[0].x, sw0.x);
  }
});

// =========================================================================
// 4. Replay v2 Recording, Export/Import, Timeline Markers, Seek & Observer HUD
// =========================================================================

test('Issue #208: Replay v2 records Doomsday header & superweapon_built/catalyst_launch/wonder_stage markers, seeks deterministically, and renders Observer HUD', async () => {
  const seed = 9208;
  const superweaponConfig: SuperweaponRaceConfig = {
    economyPace: 'overdrive',
    catalystCap: 2,
    catalystCooldownSec: 45,
    wonderCountdownSec: 120,
    globalTelemetry: true,
  };
  const slots = [
    { isHuman: true, name: 'CmdrAlpha', faction: 'ironbloom', allianceTeam: 1 },
    {
      isHuman: false,
      name: 'CmdrBravo',
      faction: 'glassbone',
      allianceTeam: 2,
      difficulty: 'normal',
    },
  ];
  const makePreparedSim = (): Simulation => {
    const s = makeDoomsdaySim({
      mapId: 'rustbasin',
      seed,
      superweaponConfig,
      slots,
      localTeam: 0,
    });
    seedDoomsdayTechBase(s, false);
    s.doomsday?.syncNow();
    return s;
  };

  const liveSim = makePreparedSim();
  const sw0 = liveSim.buildings.find((b) => b.team === 0 && b.type === 'superweapon');
  const wonder0 = liveSim.buildings.find((b) => b.team === 0 && b.type === 'wonder');
  const yard1 = liveSim.buildings.find((b) => b.team === 1 && b.type === 'yard');
  assert.ok(sw0 && wonder0 && yard1);

  const { recorder, recordTick } = startModeReplayRecording(liveSim, {
    mapId: 'rustbasin',
    seed,
    matchConfig: {
      mapId: 'rustbasin',
      seed,
      gameMode: 'superweapon_race',
      superweaponConfig,
      slots,
    },
    checkpointInterval: 200,
  });

  for (let tick = 0; tick < 500; tick++) {
    if (tick === 20) {
      const payload: Record<string, unknown> = { powerId: 'catalyst_strike', x: yard1.x, z: yard1.z };
      assert.equal(liveSim.executeNetCommand(0, 'usePower', payload), true);
      recorder.recordCommand(tick, 0, 'usePower', payload);
    }
    if (tick === 60 || tick === 120) {
      const payload: Record<string, unknown> = { buildingId: wonder0.id };
      assert.equal(liveSim.executeNetCommand(0, 'advanceWonder', payload), true);
      recorder.recordCommand(tick, 0, 'advanceWonder', payload);
    }
    liveSim.step(SIM_DT);
    recordTick(tick + 1);
  }

  const summary = buildReplaySummary(liveSim);
  const rawReplay = recorder.stopRecording(liveSim.tick, summary);

  assert.equal(rawReplay.header.matchConfig?.gameMode, 'superweapon_race');
  assert.deepEqual(rawReplay.header.matchConfig?.superweaponConfig, superweaponConfig);

  const replayEvents = rawReplay.summary?.events ?? [];
  const eventTypes = replayEvents.map((e) => e.type);
  assert.ok(eventTypes.includes('superweapon_built'), 'emits superweapon_built timeline event');
  assert.ok(eventTypes.includes('catalyst_launch'), 'emits catalyst_launch timeline event');
  assert.ok(eventTypes.includes('wonder_stage'), 'emits wonder_stage timeline events');
  assert.equal(
    eventTypes.includes('superweapon'),
    false,
    'does not emit duplicate generic superweapon ping in superweapon_race'
  );
  assert.equal(replayEvents.filter((e) => e.type === 'wonder_stage').length, 3, 'records wonder stages 1, 2, and 3');

  // Verify Skirmish ReplayEventTracker behavior remains untouched
  const skirmishTracker = new ReplayEventTracker();
  const skirmishEvents = skirmishTracker.collect({
    tick: 100,
    gameMode: 'skirmish',
    teams: [{ id: 0, name: 'P1', defeated: false }],
    alertPings: [{ kind: 'superweapon', x: 50, z: 60, life: 5.5, duration: 5.5 }],
  } as unknown as Simulation);
  assert.equal(skirmishEvents.length, 1);
  assert.equal(skirmishEvents[0].type, 'superweapon');

  // Export -> gzip -> import round-trip
  const bytes = await recorder.exportReplayBytes(rawReplay);
  const imported = await recorder.importReplayData(bytes);
  assert.equal(imported.header.matchConfig?.gameMode, 'superweapon_race');
  assert.deepEqual(imported.header.matchConfig?.superweaponConfig, superweaponConfig);

  // PlaybackController seek forward & rewind mid-windup
  const mismatches: unknown[] = [];
  const pb = new PlaybackController(imported, {
    sim: asReplaySim(makePreparedSim()),
    speed: 4,
    onCheckpointMismatch: (info) => mismatches.push(info),
  });
  const pbSim = pb.sim as unknown as Simulation;

  // Seek to tick 400 -> zero mismatches
  pb.seekToTick(400);
  assert.deepEqual(mismatches, []);
  const hashAt400 = checkpointHash(pbSim);
  assert.ok(pbSim.doomsday);
  const ddAt400 = deepClone(pbSim.doomsday.getState(-1));

  // Rewind to mid-windup (tick 35, 0.75s after catalyst_strike at tick 20)
  pb.seekToTick(35);
  assert.equal(pbSim.doomsday.getState(-1).pendingStrikes.length, 1, 'mid-windup strike restored on rewind');
  assert.equal(pbSim.doomsday.getState(-1).wonderVictory.active, false, 'wonder countdown not started yet at tick 35');

  // Re-seek forward to 400 -> identical checkpoint hash & telemetry
  pb.seekToTick(400);
  assert.equal(checkpointHash(pbSim), hashAt400);
  assert.deepEqual(pbSim.doomsday.getState(-1), ddAt400);
  assert.deepEqual(mismatches, []);

  // ObserverHud briefing card + scrubber markers
  const dom = installModeLobbyDom({ includeDoomsday: true, includeSiege: true });
  try {
    const obsRoot = createFakeElement('div', 'observer-hud-root');
    const briefing = createFakeElement('div', 'replay-briefing-overlay');
    const seeks: number[] = [];
    const hud = new ObserverHud(obsRoot as unknown as HTMLElement, briefing as unknown as HTMLElement, {
      onSeekTick: (t: number) => seeks.push(t),
    });
    hud.showBriefingCard(imported, { onWatch() {}, onLobby() {} });
    assert.match(briefing.children[0].children[2].textContent, /DOOMSDAY PROTOCOL/);

    const importedEvents = imported.summary?.events ?? [];
    hud.enter('replay', 'observer');
    hud.update(asObserverSim(pbSim), pb.getState(), importedEvents);

    const bottomBar = obsRoot.children[2];
    const timelineRow = bottomBar.children[1];
    const trackWrap = timelineRow.children[0];
    const markersEl = trackWrap.children[0];
    const classes = markersEl.children.map((m) => m.className);
    assert.ok(classes.some((c) => c.includes('is-superweapon_built')));
    assert.ok(classes.some((c) => c.includes('is-catalyst_launch')));
    assert.ok(classes.some((c) => c.includes('is-wonder_stage')));

    const launchMarker = markersEl.children.find((m) => m.className.includes('is-catalyst_launch'));
    assert.ok(launchMarker);
    launchMarker.dispatchEvent({ type: 'click', target: launchMarker, detail: 0 });
    assert.equal(seeks.length, 1);
    const launchEvent = importedEvents.find((e) => e.type === 'catalyst_launch');
    assert.ok(launchEvent);
    assert.equal(seeks[0], launchEvent.tick);
    assert.ok(dom.byId.size >= 0);
  } finally {
    dom.restore();
  }
});
