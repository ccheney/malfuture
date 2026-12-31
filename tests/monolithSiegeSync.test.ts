import { describe, test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MAP_SIZE } from '../src/engine/math.js';
import { MONOLITH_SIEGE_CONFIG, SIM_DT, getMapsForMode } from '../src/game/config.js';
import { generateMap } from '../src/game/mapGen.js';
import { PlaybackController, ReplayManager, REPLAY_SIM_VERSION } from '../src/game/replayManager.js';
import { ReplayEventTracker, buildReplaySummary } from '../src/game/replaySession.js';
import { reconstructFullNetSnapshot } from '../src/game/sim/netCommands.js';
import { Simulation, type SimulationOptions } from '../src/game/simulation.js';
import type { MonolithSiegeConfig } from '../src/game/types.js';
import {
  NetSession,
  deriveMonolithSiegeSplit,
  normalizeMonolithSlotRoles,
  setMonolithSlotRole,
  swapMonolithSlotRoles,
  type LobbySlot,
  type LobbyState,
  type NetSessionOptions,
} from '../src/net/netSync.js';
import {
  DialogsController,
  buildSwapSidesRematchOptions,
  computeMonolithSiegeDebriefStats,
  getDebriefTeamRows,
} from '../src/ui/dialogs.js';
import { HUDController, getMonolithSiegeViewState } from '../src/ui/hud.js';
import { MinimapController, getVisibleCitadelPerimeterMarkers } from '../src/ui/minimap.js';
import { ObserverHud } from '../src/ui/observerHud.js';
import { captureSkirmishSetup, normalizeSkirmishSetup, skirmishSetupToOptions } from '../src/ui/skirmishSetupStore.js';
import { createFakeCanvasCtx, createFakeElement } from './testDom.js';
import { stepSeconds, stepTicks } from './testModeHelpers.js';
import {
  asHudSim,
  asMinimapSim,
  asReplaySim,
  asSimMap,
  buildReplayHeaderTeams,
  checkpointHash,
  installModeLobbyDom,
  makeFakeRoomNetPair,
  makeMonolithSim,
} from './modeBatchHelpers.js';

function installMonolithDom() {
  return installModeLobbyDom({ includeMonolith: true });
}

// =========================================================================
// 1. HTML, CSS & Map Catalog Wiring
// =========================================================================

describe('Monolith Siege Lobby, HUD & Sync (#198)', () => {
  test('index.html, CSS modules, and getMapsForMode expose Monolith Siege controls & maps', () => {
    const root = process.cwd();
    const html = readFileSync(join(root, 'index.html'), 'utf8');
    for (const id of [
      'btn-gamemode-monolith',
      'lobby-monolith-panel',
      'monolith-role-group',
      'btn-monolith-swap-sides',
      'monolith-duration-group',
      'monolith-tier-group',
      'monolith-siege-pill',
      'monolith-role-badge',
      'monolith-phase-badge',
      'monolith-clock-timer',
      'monolith-outer-bar',
      'monolith-keep-bar',
      'btn-endgame-swap-sides',
    ]) {
      assert.ok(html.includes(`id="${id}"`), `index.html missing #${id}`);
    }
    assert.ok(html.includes('data-game-mode="monolith_siege"'));

    const lobbyCss = readFileSync(join(root, 'styles/hud/lobbyRosterSettings.css'), 'utf8');
    const topbarCss = readFileSync(join(root, 'styles/hud/topbar.css'), 'utf8');
    const observerCss = readFileSync(join(root, 'styles/hud/observer.css'), 'utf8');
    assert.ok(lobbyCss.includes('.lobby-monolith-panel'));
    assert.ok(topbarCss.includes('.monolith-siege-pill'));
    assert.ok(observerCss.includes('.obs-event-marker.is-citadel_breach'));

    const maps = getMapsForMode('monolith_siege');
    assert.equal(maps[0].id, 'monolith_citadel');
    assert.equal(maps[1].id, 'iron_bastion');
    assert.ok(
      maps.some((m) => m.id === 'rustbasin'),
      'includes compatible skirmish maps'
    );
  });

  // =========================================================================
  // 2. Role Enforcement Helpers, Lobby Role Selector & skirmishSetupStore
  // =========================================================================

  test('role helpers enforce >= 1 Defender and >= 1 Attacker and swap cleanly', () => {
    const slots: Array<{ siegeRole?: 'defender' | 'attacker'; allianceTeam?: number }> = [
      { siegeRole: 'attacker' },
      { siegeRole: 'attacker' },
      { siegeRole: 'attacker' },
    ];
    normalizeMonolithSlotRoles(slots);
    assert.equal(slots[0].siegeRole, 'defender');
    assert.equal(slots[0].allianceTeam, 1);
    assert.equal(slots[1].siegeRole, 'attacker');
    assert.equal(slots[1].allianceTeam, 2);
    assert.equal(deriveMonolithSiegeSplit(slots), '1v2');

    // Setting the only Defender to Attacker automatically flips another slot to Defender
    setMonolithSlotRole(slots, 0, 'attacker');
    assert.ok(slots.some((s) => s.siegeRole === 'defender'));
    assert.ok(slots.some((s) => s.siegeRole === 'attacker'));

    // Swap flips every side cleanly
    const twoVtwo: Array<{ siegeRole?: 'defender' | 'attacker'; allianceTeam?: number }> = [
      { siegeRole: 'defender' },
      { siegeRole: 'defender' },
      { siegeRole: 'attacker' },
      { siegeRole: 'attacker' },
    ];
    assert.equal(deriveMonolithSiegeSplit(twoVtwo), '2v2');
    swapMonolithSlotRoles(twoVtwo);
    assert.deepEqual(
      twoVtwo.map((s) => s.siegeRole),
      ['attacker', 'attacker', 'defender', 'defender']
    );
    assert.deepEqual(
      twoVtwo.map((s) => s.allianceTeam),
      [2, 2, 1, 1]
    );
  });

  test('DialogsController lobby switches to monolith_siege, exposes Role/Swap/Duration/Tier, and exports options', () => {
    const harness = installMonolithDom();
    try {
      const dialogs = new DialogsController();
      harness.get('btn-gamemode-monolith').click();
      assert.equal(dialogs.lobbyState.gameMode, 'monolith_siege');
      assert.equal(dialogs.lobbyState.mapId, 'monolith_citadel');
      assert.equal(harness.get('lobby-monolith-panel').hidden, false);

      // Select 15m duration & Fortified tier
      const durBtn = harness.get('monolith-duration-group').querySelector('[data-monolith-duration="900"]');
      assert.ok(durBtn);
      durBtn.click();
      const tierBtn = harness.get('monolith-tier-group').querySelector('[data-monolith-tier="fortified"]');
      assert.ok(tierBtn);
      tierBtn.click();
      assert.deepEqual(dialogs.lobbyState.monolithSiegeConfig, {
        siegeDurationSec: 900,
        citadelTier: 'fortified',
        defenderResources: MONOLITH_SIEGE_CONFIG.defaults.defenderResources,
      });
      // Each rule row says what its selected option does
      assert.equal(
        harness.get('monolith-duration-desc').textContent,
        'Defenders win if at least one holds out until orbital relief lands after 15 minutes.'
      );
      assert.match(harness.get('monolith-tier-desc').textContent, /^T3 Yard behind T2 walls/);
      assert.match(
        harness.get('monolith-role-desc').textContent,
        /^Defenders get at least 3,000 VTX and 700 Alloy.*40%/
      );
      assert.match(harness.get('lobby-monolith-hint').textContent, /^1 Defender vs 1 Attacker$/);

      // Switching from 2P Skirmish keeps 2P (1v1) on monolith_citadel: slot 0 Defender, slot 1 Attacker
      let opts = dialogs.getSkirmishOptions() as {
        gameMode?: string;
        slots: Array<{ siegeRole?: string; allianceTeam?: number }>;
      };
      assert.equal(opts.gameMode, 'monolith_siege');
      assert.equal(opts.slots.length, 2);
      assert.equal(opts.slots[0].siegeRole, 'defender');
      assert.equal(opts.slots[1].siegeRole, 'attacker');

      // Switching to 4P tab scales monolith_citadel to 4 slots (1v3): slot 0 Defender, slots 1..3 Attackers
      harness.get('tab-map-4p').click();
      opts = dialogs.getSkirmishOptions() as {
        gameMode?: string;
        slots: Array<{ siegeRole?: string; allianceTeam?: number }>;
      };
      assert.equal(opts.slots.length, 4);
      assert.equal(opts.slots[0].siegeRole, 'defender');
      assert.equal(opts.slots[1].siegeRole, 'attacker');
      assert.equal(opts.slots[3].siegeRole, 'attacker');

      // 1-click Swap Sides flips Attacker/Defender teams cleanly
      harness.get('btn-monolith-swap-sides').click();
      opts = dialogs.getSkirmishOptions() as {
        gameMode?: string;
        slots: Array<{ siegeRole?: string; allianceTeam?: number }>;
      };
      assert.equal(opts.slots[0].siegeRole, 'attacker');
      assert.equal(opts.slots[0].allianceTeam, 2);
      assert.equal(opts.slots[1].siegeRole, 'defender');
      assert.equal(opts.slots[1].allianceTeam, 1);
      assert.match(
        harness.get('monolith-role-desc').textContent,
        /^Attackers start with 1,500 VTX and 200 Alloy.*×1\.40/,
        'the line follows the local side'
      );
      assert.ok(opts.slots.some((s) => s.siegeRole === 'defender'));
      assert.ok(opts.slots.some((s) => s.siegeRole === 'attacker'));

      // Switching away clears monolith panel
      harness.get('btn-gamemode-skirmish').click();
      assert.equal(dialogs.lobbyState.gameMode, 'skirmish');
      assert.equal(harness.get('lobby-monolith-panel').hidden, true);
    } finally {
      harness.restore();
    }
  });

  test('skirmishSetupStore round-trips monolith_siege, monolithSiegeConfig, and slot siegeRole', () => {
    const captured = captureSkirmishSetup(
      {
        gameMode: 'monolith_siege',
        monolithSiegeConfig: {
          siegeDurationSec: 1500,
          citadelTier: 'fortified',
          defenderResources: 'abundant',
        },
        mapId: 'iron_bastion',
        startingCredits: 3000,
        slots: [
          {
            isHuman: true,
            faction: 'aurelia',
            siegeRole: 'attacker',
            allianceTeam: 2,
            colorIndex: 0,
          },
          {
            isHuman: false,
            faction: 'ironbloom',
            difficulty: 'brutal',
            siegeRole: 'defender',
            allianceTeam: 1,
            colorIndex: 1,
          },
          {
            isHuman: false,
            faction: 'chitin',
            difficulty: 'hard',
            siegeRole: 'attacker',
            allianceTeam: 2,
            colorIndex: 2,
          },
        ],
      },
      3
    );
    assert.equal(captured.gameMode, 'monolith_siege');
    assert.equal(captured.players, 3);
    assert.deepEqual(captured.monolithSiegeConfig, {
      siegeDurationSec: 1500,
      citadelTier: 'fortified',
      defenderResources: 'abundant',
    });
    assert.deepEqual(
      captured.slots.map((s) => s.siegeRole),
      ['attacker', 'defender', 'attacker']
    );

    const normalized = normalizeSkirmishSetup(JSON.parse(JSON.stringify(captured)));
    assert.ok(normalized);
    assert.equal(normalized.gameMode, 'monolith_siege');
    assert.equal(normalized.slots[0].siegeRole, 'attacker');
    assert.equal(normalized.slots[1].siegeRole, 'defender');

    const restoredOpts = skirmishSetupToOptions(normalized) as {
      gameMode?: string;
      monolithPlayers?: number;
      monolithSiegeConfig?: { citadelTier?: string };
      slots?: Array<{ siegeRole?: string }>;
    } | null;
    assert.ok(restoredOpts);
    assert.equal(restoredOpts.gameMode, 'monolith_siege');
    assert.equal(restoredOpts.monolithPlayers, 3);
    assert.equal(restoredOpts.monolithSiegeConfig?.citadelTier, 'fortified');
    assert.equal(restoredOpts.slots?.[1]?.siegeRole, 'defender');
  });

  // =========================================================================
  // 3. Siege Clock HUD Pill (#227 DOM Caching) & Minimap Perimeter FoW
  // =========================================================================

  test('Topbar Siege Clock Pill caches DOM writes (#227), reflects breach phases, and enforces FoW jump guard', () => {
    const harness = installMonolithDom();
    try {
      let jumpedTo: { x: number; z: number } | null = null;
      const hud = new HUDController(createFakeElement('canvas') as unknown as HTMLCanvasElement, {
        onJumpToTarget: (pos: { x: number; z: number }) => {
          jumpedTo = pos;
        },
      });

      // Hidden in Skirmish
      const skirmMap = generateMap('rustbasin', 101);
      const skirmSim = new Simulation(asSimMap(skirmMap), {
        enableAI: false,
        seed: 101,
        gameMode: 'skirmish',
      });
      hud._updateMonolithSiegeHud(asHudSim(skirmSim), {});
      assert.equal(harness.get('monolith-siege-pill').hidden, true);

      // Defender POV in Monolith Siege
      const simDef = makeMonolithSim({
        seed: 19802,
        monolithSiegeConfig: { siegeDurationSec: 900, citadelTier: 'standard' },
        slots: [
          { isHuman: true, faction: 'ironbloom', siegeRole: 'defender', allianceTeam: 1 },
          { isHuman: false, faction: 'glassbone', siegeRole: 'attacker', allianceTeam: 2 },
        ],
        localTeam: 0,
      });
      const defView = getMonolithSiegeViewState(asHudSim(simDef), 0, false);
      assert.ok(defView);
      assert.equal(defView.visible, true);
      assert.equal(defView.role, 'defender');
      assert.equal(defView.phaseText, 'HOLDOUT');
      assert.equal(defView.timerText, '15:00');
      assert.equal(defView.citadelRevealed, true);
      assert.ok(defView.targetX !== null && defView.targetZ !== null);

      hud._updateMonolithSiegeHud(asHudSim(simDef), {});
      const pill = harness.get('monolith-siege-pill');
      const clockEl = harness.get('monolith-clock-timer');
      const outerFill = harness.get('monolith-outer-fill');
      assert.equal(pill.hidden, false);
      assert.equal(clockEl.textContent, '15:00');

      // #227 DOM cache: repeated update with no state change writes zero DOM mutations
      const textWrites1 = clockEl._textWrites;
      const widthWrites1 = outerFill._styleWidthWrites;
      hud._updateMonolithSiegeHud(asHudSim(simDef), {});
      assert.equal(clockEl._textWrites, textWrites1);
      assert.equal(outerFill._styleWidthWrites, widthWrites1);

      // Click pill as Defender jumps to Citadel
      assert.equal(hud.handleMonolithPillJump(), true);
      assert.ok(jumpedTo && Number.isFinite((jumpedTo as { x: number }).x));

      // Attacker POV with unexplored fog cannot jump to Citadel
      jumpedTo = null;
      const simAtk = makeMonolithSim({
        seed: 19803,
        slots: [
          { isHuman: true, faction: 'ironbloom', siegeRole: 'attacker', allianceTeam: 2 },
          { isHuman: false, faction: 'glassbone', siegeRole: 'defender', allianceTeam: 1 },
        ],
        localTeam: 0,
      });
      assert.ok(simAtk.monolithSiege?.citadelCenter);
      const cc = simAtk.monolithSiege.citadelCenter;
      simAtk.teamFogs[0].grid[cc.tz * MAP_SIZE + cc.tx] = 0;
      const atkViewHidden = getMonolithSiegeViewState(asHudSim(simAtk), 0, false);
      assert.ok(atkViewHidden);
      assert.equal(atkViewHidden.role, 'attacker');
      assert.equal(atkViewHidden.citadelRevealed, false);
      assert.equal(atkViewHidden.targetX, null);
      hud._updateMonolithSiegeHud(asHudSim(simAtk), {});
      assert.equal(hud.handleMonolithPillJump(), false);
      assert.equal(jumpedTo, null);

      // Transition to outer_bailey breach updates badge
      const outerId = simAtk.monolithSiege.outerBaileyBaseline[0].id;
      const outerB = simAtk.buildingById.get(outerId);
      assert.ok(outerB);
      outerB.hp = 0;
      simAtk._cleanupDead();
      simAtk.step(SIM_DT);
      const breachView = getMonolithSiegeViewState(asHudSim(simAtk), 0, true);
      assert.ok(breachView);
      assert.equal(breachView.phase, 'outer_bailey');
      assert.equal(breachView.phaseText, 'OUTER BAILEY');
    } finally {
      harness.restore();
    }
  });

  test('Minimap Citadel perimeter markers strictly respect Fog of War for Attackers', () => {
    const harness = installMonolithDom();
    try {
      const sim = makeMonolithSim({
        seed: 19804,
        slots: [
          { isHuman: true, faction: 'aurelia', siegeRole: 'attacker', allianceTeam: 2 },
          { isHuman: false, faction: 'ironbloom', siegeRole: 'defender', allianceTeam: 1 },
        ],
        localTeam: 0,
      });
      // Ensure Attacker (team 0) has completely unexplored fog
      sim.teamFogs[0].grid.fill(0);
      const mSim = asMinimapSim(sim);
      const hiddenAtk = getVisibleCitadelPerimeterMarkers(mSim, 0, false);
      assert.equal(hiddenAtk.visible, false);
      assert.equal(hiddenAtk.center, null);
      assert.equal(hiddenAtk.markers.length, 0);

      // Defender (team 1) and Observer (-1) see full Citadel perimeter
      const defMarkers = getVisibleCitadelPerimeterMarkers(mSim, 1, false);
      assert.equal(defMarkers.visible, true);
      assert.ok(defMarkers.center !== null);
      assert.ok(defMarkers.markers.length > 0);
      const obsMarkers = getVisibleCitadelPerimeterMarkers(mSim, -1, false);
      assert.equal(obsMarkers.visible, true);
      assert.equal(obsMarkers.markers.length, defMarkers.markers.length);

      // Once Attacker scouts a Citadel perimeter building tile, only explored markers appear
      const scoutTarget = defMarkers.markers[0];
      sim.teamFogs[0].grid[scoutTarget.tz * MAP_SIZE + scoutTarget.tx] = 2;
      const partialAtk = getVisibleCitadelPerimeterMarkers(mSim, 0, false);
      assert.equal(partialAtk.visible, true);
      assert.ok(partialAtk.markers.some((m) => m.id === scoutTarget.id));
      assert.ok(partialAtk.markers.length < defMarkers.markers.length);

      // MinimapController renders Citadel perimeter without throwing
      const canvas = createFakeElement('canvas');
      const minimap = new MinimapController(canvas as unknown as HTMLCanvasElement);
      minimap._drawCitadelPerimeter(
        createFakeCanvasCtx() as unknown as CanvasRenderingContext2D,
        mSim,
        1,
        false,
        200,
        200,
        1.5
      );
    } finally {
      harness.restore();
    }
  });

  // =========================================================================
  // 4. Endgame Debrief & Swap Sides Rematch
  // =========================================================================

  test('Endgame Debrief renders Role, Time Held/Breach, Citadel HP, and Swap Sides Rematch flips teams', () => {
    const harness = installMonolithDom();
    try {
      let swapRematchCfg: Record<string, unknown> | null = null;
      const dialogs = new DialogsController({
        onSwapSidesRematch: (cfg) => {
          swapRematchCfg = cfg as unknown as Record<string, unknown>;
        },
      });
      dialogs.setSkirmishOptions({
        gameMode: 'monolith_siege',
        mapId: 'monolith_citadel',
        monolithSiegeConfig: {
          siegeDurationSec: 1200,
          citadelTier: 'fortified',
          defenderResources: 'boosted',
        },
        slots: [
          {
            slotIndex: 0,
            isHuman: true,
            faction: 'ironbloom',
            siegeRole: 'defender',
            allianceTeam: 1,
          },
          {
            slotIndex: 1,
            isHuman: false,
            faction: 'glassbone',
            siegeRole: 'attacker',
            allianceTeam: 2,
          },
        ],
      });

      const msStats = {
        role: 'defender' as const,
        victory: true,
        victoryReason: 'orbital_relief',
        elapsedSec: 1200,
        siegeDurationSec: 1200,
        clockRemainingSec: 0,
        reliefArrived: true,
        citadelTier: 'fortified' as const,
        citadelHpRemaining: 9500,
        citadelMaxHp: 12000,
        citadelHpPct: 0.792,
        outerBaileyStanding: 8,
        outerBaileyTotal: 12,
        innerKeepStanding: 5,
        innerKeepTotal: 5,
        phase: 'outer_bailey' as const,
        firstOuterBreachAtSec: 610,
        firstInnerBreachAtSec: null,
      };
      const cells = computeMonolithSiegeDebriefStats(msStats, {
        enemiesDestroyed: 42,
        unitsLost: 11,
        creditsHarvested: 8200,
        unitsTrained: 30,
      });
      assert.equal(cells[0].label, 'ROLE');
      assert.equal(cells[0].value, 'DEFENDER');
      assert.equal(cells[1].label, 'TIME HELD');
      assert.equal(cells[1].value, '20:00');
      assert.equal(cells[2].label, 'CITADEL HP REMAINING');
      assert.equal(cells[2].value, '79%');

      const teamRows = getDebriefTeamRows(
        [
          { id: 0, faction: 'ironbloom', siegeRole: 'defender', isHuman: true },
          { id: 1, faction: 'glassbone', siegeRole: 'attacker', isHuman: false },
        ],
        0
      );
      assert.ok(teamRows[0].label.includes('[DEF]'));
      assert.ok(teamRows[1].label.includes('[ATK]'));

      dialogs.openEndgame({
        victory: true,
        gameMode: 'monolith_siege',
        canRematch: true,
        monolithStats: msStats,
        mapName: 'Monolith Citadel',
        localTeam: 0,
        teams: [
          { id: 0, faction: 'ironbloom', siegeRole: 'defender', isHuman: true },
          { id: 1, faction: 'glassbone', siegeRole: 'attacker', isHuman: false },
        ],
        stats: {
          duration: 1200,
          enemiesDestroyed: 42,
          unitsLost: 11,
          creditsHarvested: 8200,
          unitsTrained: 30,
        },
      });

      assert.equal(harness.get('btn-endgame-swap-sides').hidden, false);
      assert.equal(harness.get('endgame-kicker').textContent, 'MONOLITH SIEGE // CITADEL HELD');

      // Trigger Swap Sides Rematch close
      harness.get('endgame-dialog').close('swap-sides');
      assert.ok(swapRematchCfg);
      const rematch = swapRematchCfg as {
        gameMode?: string;
        slots?: Array<{ siegeRole?: string; allianceTeam?: number }>;
      };
      assert.equal(rematch.gameMode, 'monolith_siege');
      assert.equal(rematch.slots?.[0]?.siegeRole, 'attacker');
      assert.equal(rematch.slots?.[0]?.allianceTeam, 2);
      assert.equal(rematch.slots?.[1]?.siegeRole, 'defender');
      assert.equal(rematch.slots?.[1]?.allianceTeam, 1);

      const flippedHelper = buildSwapSidesRematchOptions(
        swapRematchCfg as Parameters<typeof buildSwapSidesRematchOptions>[0]
      );
      assert.ok(flippedHelper);
      assert.equal(flippedHelper.slots?.[0]?.siegeRole, 'defender');
      assert.equal(flippedHelper.slots?.[1]?.siegeRole, 'attacker');
    } finally {
      harness.restore();
    }
  });

  // =========================================================================
  // 5. P2P NetSession Lobby + Snapshot + Save/Load + Replay v2 Parity
  // =========================================================================

  test('P2P NetSession syncs Monolith Siege lobby roles, Swap Sides, and host->guest snapshots', async () => {
    const { hostNet, guestNet, getGuestLobbyState, getHostMatchStart, getGuestMatchStart } =
      makeFakeRoomNetPair('MALF-MS98');

    await hostNet.host('HostCmd', {
      gameMode: 'monolith_siege',
      mapId: 'monolith_citadel',
      monolithSiegeConfig: { siegeDurationSec: 1500, citadelTier: 'fortified' },
      playerCount: 2,
      slots: [
        { slotIndex: 0, type: 'human', faction: 'ironbloom', siegeRole: 'defender' } as LobbySlot,
        { slotIndex: 1, type: 'open', faction: 'glassbone', siegeRole: 'attacker' } as LobbySlot,
      ],
    });
    await guestNet.join('MALF-MS98', 'GuestCmd');

    const gls = getGuestLobbyState();
    assert.ok(gls);
    assert.equal(gls.gameMode, 'monolith_siege');
    assert.deepEqual(gls.monolithSiegeConfig, {
      siegeDurationSec: 1500,
      citadelTier: 'fortified',
      defenderResources: 'boosted',
    });
    assert.equal(gls.slots[0].siegeRole, 'defender');
    assert.equal(gls.slots[1].siegeRole, 'attacker');

    // Host clicks Swap Sides -> guest immediately receives flipped roles
    hostNet.updateLobbyConfig({ swapMonolithSides: true });
    const gls2 = getGuestLobbyState();
    assert.ok(gls2);
    assert.equal(gls2.slots[0].siegeRole, 'attacker');
    assert.equal(gls2.slots[0].allianceTeam, 2);
    assert.equal(gls2.slots[1].siegeRole, 'defender');
    assert.equal(gls2.slots[1].allianceTeam, 1);

    // Launch match and verify ResolvedMatchConfig + host->guest full & delta snapshots
    hostNet.launchMatch();
    const hms = getHostMatchStart();
    const gms = getGuestMatchStart();
    assert.ok(hms && gms);
    assert.equal(hms.matchConfig.gameMode, 'monolith_siege');
    assert.equal(gms.matchConfig.slots?.[0]?.siegeRole, 'attacker');
    assert.equal(gms.matchConfig.slots?.[1]?.siegeRole, 'defender');

    const map = asSimMap(
      generateMap('monolith_citadel', hms.mapSeed, {
        players: 2,
        siegeSplit: deriveMonolithSiegeSplit(hms.matchConfig.slots || []),
      })
    );
    const hostSim = new Simulation(map, {
      ...(hms.matchConfig as unknown as SimulationOptions),
      enableAI: false,
      localTeam: 0,
    });
    const guestSim = new Simulation(map, {
      ...(gms.matchConfig as unknown as SimulationOptions),
      enableAI: false,
      localTeam: 1,
      isNetClient: true,
    });

    const fullSnap = hostSim.packNetSnapshot();
    guestSim.applyNetSnapshot(fullSnap);
    assert.ok(hostSim.monolithSiege && guestSim.monolithSiege);
    assert.deepEqual(guestSim.monolithSiege.getState(), hostSim.monolithSiege.getState());
    assert.equal(guestSim.teams[0].siegeRole, 'attacker');
    assert.equal(guestSim.teams[1].siegeRole, 'defender');

    stepSeconds(hostSim, 3);
    const outerId = hostSim.monolithSiege.outerBaileyBaseline[0].id;
    const outerBuilding = hostSim.buildingById.get(outerId);
    assert.ok(outerBuilding);
    outerBuilding.hp = 0;
    hostSim._cleanupDead();
    hostSim.step(SIM_DT);

    const deltaSnap = hostSim.packNetSnapshot(0, fullSnap);
    const mergedSnap = reconstructFullNetSnapshot(fullSnap, deltaSnap);
    guestSim.applyNetSnapshot(mergedSnap);
    assert.equal(guestSim.monolithSiege.getState().integrity.phase, 'outer_bailey');
    assert.equal(
      Math.round(guestSim.monolithSiege.getState().clockRemainingSec * 10),
      Math.round(hostSim.monolithSiege.getState().clockRemainingSec * 10)
    );
  });

  test('Replay v2, ReplayEventTracker (citadel_breach), checkpoint hashes, Save/Load & ObserverHud work end-to-end', async () => {
    const harness = installMonolithDom();
    try {
      const sim = makeMonolithSim({
        seed: 19805,
        mapId: 'iron_bastion',
        players: 2,
        siegeSplit: '1v1',
        monolithSiegeConfig: {
          siegeDurationSec: 900,
          citadelTier: 'standard',
          defenderResources: 'boosted',
        },
        slots: [
          { isHuman: true, faction: 'aurelia', siegeRole: 'defender', allianceTeam: 1 },
          { isHuman: false, faction: 'rustborn', siegeRole: 'attacker', allianceTeam: 2 },
        ],
      });
      assert.ok(sim.monolithSiege);

      const recorder = new ReplayManager();
      const tracker = new ReplayEventTracker();
      recorder.startRecording({
        simVersion: REPLAY_SIM_VERSION,
        mapId: 'iron_bastion',
        seed: 19805,
        gameMode: 'monolith_siege',
        monolithSiegeConfig: sim.monolithSiegeConfig ?? undefined,
        matchConfig: {
          gameMode: 'monolith_siege',
          monolithSiegeConfig: sim.monolithSiegeConfig ?? undefined,
        },
        teams: buildReplayHeaderTeams(sim),
        localTeam: 0,
      });
      recorder.recordCheckpoint(0, checkpointHash(sim));

      // Step 20 ticks, breach Outer Bailey, verify citadel_breach event & checkpoint hash change
      const h0 = checkpointHash(sim);
      stepTicks(sim, 20);
      const h1 = checkpointHash(sim);
      assert.notEqual(h0, h1, 'checkpoint hash reflects Monolith Siege clock progression');

      const outerId = sim.monolithSiege.outerBaileyBaseline[0].id;
      const outerBuilding = sim.buildingById.get(outerId);
      assert.ok(outerBuilding);
      outerBuilding.hp = 0;
      sim._cleanupDead();
      sim.step(SIM_DT);
      const eventsAfterOuter = tracker.collect(sim);
      assert.ok(
        eventsAfterOuter.some((e) => e.type === 'citadel_breach' && e.label.includes('OUTER BAILEY')),
        'emits citadel_breach marker on Outer Bailey breach'
      );

      // Save/Restore round-trip preserves exact breach timestamp, clock, and roles
      const saved = sim.serializeState();
      const map2 = asSimMap(generateMap('iron_bastion', 19805, { players: 2, siegeSplit: '1v1' }));
      const restored = new Simulation(map2, {
        enableAI: false,
        seed: 19805,
        gameMode: 'monolith_siege',
      });
      assert.equal(restored.restoreState(saved), true);
      assert.ok(restored.monolithSiege);
      assert.deepEqual(restored.monolithSiege.getState(), sim.monolithSiege.getState());
      assert.equal(checkpointHash(restored), checkpointHash(sim));

      // Breach Inner Keep and collapse Citadel
      for (const entry of sim.monolithSiege.innerKeepBaseline) {
        const b = sim.buildingById.get(entry.id);
        if (b) b.hp = 0;
      }
      sim._cleanupDead();
      sim.step(SIM_DT);
      const eventsAfterCollapse = tracker.collect(sim);
      assert.ok(
        eventsAfterCollapse.some((e) => e.type === 'citadel_breach' && e.label.includes('COLLAPSED')),
        'emits citadel_breach marker on Citadel collapse'
      );

      recorder.recordCheckpoint(sim.tick, checkpointHash(sim));
      const summary = buildReplaySummary(sim);
      const replayData = recorder.stopRecording(sim.tick, summary);

      // Export & Re-import gzipped Replay v2
      const gzBytes = await recorder.exportReplayBytes(replayData);
      const imported = await recorder.importReplayData(gzBytes);
      assert.equal(imported.header.matchConfig?.gameMode, 'monolith_siege');
      assert.deepEqual(imported.header.matchConfig?.monolithSiegeConfig, {
        siegeDurationSec: 900,
        citadelTier: 'standard',
        defenderResources: 'boosted',
      });
      assert.equal(imported.header.teams[0].siegeRole, 'defender');
      assert.equal(imported.header.teams[1].siegeRole, 'attacker');

      // Playback verification against fresh simulation
      const pbSim = makeMonolithSim({
        seed: 19805,
        mapId: 'iron_bastion',
        players: 2,
        siegeSplit: '1v1',
        monolithSiegeConfig: imported.header.matchConfig?.monolithSiegeConfig as
          | Partial<MonolithSiegeConfig>
          | undefined,
        slots: imported.header.teams,
      });
      let mismatch: unknown = null;
      const pb = new PlaybackController(imported, {
        sim: asReplaySim(pbSim),
        autoPlay: false,
        onCheckpointMismatch: (info) => {
          mismatch = info;
        },
      });
      pb.seekToTick(20);
      assert.equal(mismatch, null);
      assert.ok(pbSim.monolithSiege);
      assert.equal(Math.round(pbSim.monolithSiege.clockRemainingSec * 10), 8990);

      // ObserverHud briefing card includes MONOLITH SIEGE tag
      const obsHud = new ObserverHud();
      obsHud.showBriefingCard(imported, { onWatch: () => {}, onLobby: () => {} });
      const metaEl = harness.get('replay-briefing-overlay').querySelector('.replay-briefing-meta');
      assert.ok(metaEl);
      const metaText = metaEl.textContent;
      assert.ok(metaText.includes('MONOLITH SIEGE ·'), `expected MONOLITH SIEGE tag in: ${metaText}`);
    } finally {
      harness.restore();
    }
  });

  test('Monolith Siege 2v1 slot role patch updates lobby atomically and derives 2v1 split', () => {
    assert.equal(
      deriveMonolithSiegeSplit([{ siegeRole: 'defender' }, { siegeRole: 'defender' }, { siegeRole: 'attacker' }], 3),
      '2v1'
    );
    const fakeRoom = {
      isHost: true,
      peers: new Map(),
      roomCode: 'M2V1TEST',
      lobbyConfig: null as unknown,
      updateLobbyConfig(cfg: unknown) {
        this.lobbyConfig = cfg;
      },
      broadcastLobbyState() {},
      broadcast() {},
      send() {},
    };
    const session = new NetSession({
      room: fakeRoom as unknown as NonNullable<NetSessionOptions['room']>,
    });
    session.role = 'host';
    session.lobbyState = {
      gameMode: 'monolith_siege',
      mapId: 'monolith_citadel',
      monolithSiegeConfig: { ...MONOLITH_SIEGE_CONFIG.defaults },
      slots: [
        {
          slotIndex: 0,
          type: 'human',
          faction: 'ironbloom',
          siegeRole: 'defender',
          allianceTeam: 1,
        } as LobbySlot,
        { slotIndex: 1, type: 'ai', faction: 'aurelia', siegeRole: 'attacker', allianceTeam: 2 } as LobbySlot,
        { slotIndex: 2, type: 'ai', faction: 'glassbone', siegeRole: 'attacker', allianceTeam: 2 } as LobbySlot,
      ],
    } as LobbyState;
    assert.equal(session.updateLobbyConfig({ monolithSlotRoles: ['defender', 'defender', 'attacker'] }), true);
    assert.equal(session.lobbyState.slots[0].siegeRole, 'defender');
    assert.equal(session.lobbyState.slots[0].allianceTeam, 1);
    assert.equal(session.lobbyState.slots[1].siegeRole, 'defender');
    assert.equal(session.lobbyState.slots[1].allianceTeam, 1);
    assert.equal(session.lobbyState.slots[2].siegeRole, 'attacker');
    assert.equal(session.lobbyState.slots[2].allianceTeam, 2);
  });
});
