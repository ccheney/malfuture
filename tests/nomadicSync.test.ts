import { describe, test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MAP_SIZE, TILE_SIZE } from '../src/engine/math.js';
import { MAP_CATALOG, NOMAD_MAPS, SIM_DT, getMapsForMode } from '../src/game/config.js';
import { generateMap } from '../src/game/mapGen.js';
import { PlaybackController, ReplayManager, REPLAY_SIM_VERSION } from '../src/game/replayManager.js';
import { ReplayEventTracker, buildReplaySummary } from '../src/game/replaySession.js';
import { reconstructFullNetSnapshot } from '../src/game/sim/netCommands.js';
import { Simulation } from '../src/game/simulation.js';
import type { NomadicConfig } from '../src/game/types.js';
import type { LobbyState, NetMatchStartPayload } from '../src/net/netSync.js';
import {
  ALERT_MERGE_RADIUS,
  AlertStackModel,
  NOMADIC_ALERT_FAMILIES,
  alertFamilyFor,
  alertToastOptions,
} from '../src/ui/alertStack.js';
import { DialogsController } from '../src/ui/dialogs.js';
import { HUDController, getNomadicCaravanViewState } from '../src/ui/hud.js';
import { MinimapController, getVisibleHostileMcvTransits, getVisibleOasisBeacons } from '../src/ui/minimap.js';
import { ObserverHud } from '../src/ui/observerHud.js';
import { captureSkirmishSetup, normalizeSkirmishSetup, skirmishSetupToOptions } from '../src/ui/skirmishSetupStore.js';
import { createFakeElement, installGlobalFakeDom } from './testDom.js';
import { stepSeconds, stepTicks } from './testModeHelpers.js';
import {
  asHudSim,
  asMinimapSim,
  asReplaySim,
  asSimMap,
  buildReplayHeaderTeams,
  checkpointHash,
  clearLocalReservesAround,
  createRecordingCanvasCtx,
  deployStartingMcv,
  installModeLobbyDom,
  makeModeP2PMesh,
  makeNomadicSim as makeBaseNomadicSim,
  type NomadicSimOpts,
} from './modeBatchHelpers.js';

function makeNomadicSim(opts: NomadicSimOpts = {}): Simulation {
  return makeBaseNomadicSim({
    seed: 7203,
    mapId: 'caravan_wastes',
    nomadicConfig: { depletionRate: 'fast', buildingCap: 14, ...(opts.nomadicConfig || {}) },
    ...opts,
  });
}

// =========================================================================
// 1. Lobby Options, Persistence & MP Lobby Sync (#203)
// =========================================================================

describe('Nomadic Protocol Lobby Options, Store & MP Config Sync (#203)', () => {
  test('index.html exposes Nomadic Protocol tab, settings panel, and topbar caravan pill', () => {
    const html = readFileSync(join(process.cwd(), 'index.html'), 'utf8');
    assert.ok(html.includes('data-game-mode="nomadic_mcv"'));
    assert.ok(html.includes('id="lobby-nomadic-panel"'));
    assert.ok(html.includes('id="nomadic-depletion-group"'));
    assert.ok(html.includes('id="nomadic-sudden-death-group"'));
    assert.ok(html.includes('id="nomadic-cap-group"'));
    assert.ok(html.includes('id="nomadic-caravan-pill"'));
    assert.ok(html.includes('id="nomadic-action-btn"'));
  });

  test('getMapsForMode("nomadic_mcv") features caravan_wastes first + all compatible skirmish maps', () => {
    const maps = getMapsForMode('nomadic_mcv');
    assert.equal(maps[0].id, 'caravan_wastes');
    for (const skMap of MAP_CATALOG) {
      assert.ok(
        maps.some((m) => m.id === skMap.id),
        `Expected skirmish map ${skMap.id} in nomadic_mcv catalog`
      );
    }
    assert.ok(NOMAD_MAPS[0].supportedPlayers?.includes(2));
    assert.ok(NOMAD_MAPS[0].supportedPlayers?.includes(4));
    assert.ok(NOMAD_MAPS[0].supportedPlayers?.includes(6));
  });

  test('DialogsController switches to nomadic_mcv, configures Depletion Rate / Sudden Death MCV / Footprint Cap, and lists caravan_wastes on 2P/4P/6P', () => {
    const dom = installModeLobbyDom({ includeNomadic: true });
    try {
      const dialogs = new DialogsController();
      assert.equal(dom.get('lobby-nomadic-panel').hidden, true);

      // Select Nomadic Protocol via tab button click
      dom.get('btn-gamemode-nomadic').click();
      assert.equal(dialogs._isNomadicMode(), true);
      assert.equal(dom.get('lobby-nomadic-panel').hidden, false);
      assert.equal(dom.get('lobby-subtitle').textContent, 'Nomadic Protocol');
      assert.equal(dom.get('btn-deploy-skirmish').textContent, 'Deploy Nomadic');
      assert.equal(dialogs.lobbyState.mapId, 'caravan_wastes');

      // Change Depletion Rate -> Extreme, Sudden Death -> Off, Footprint Cap -> 10
      const depExtreme = dom.get('nomadic-depletion-group').querySelector('[data-nomadic-depletion="extreme"]');
      const sdOff = dom.get('nomadic-sudden-death-group').querySelector('[data-nomadic-sudden-death="off"]');
      const cap10 = dom.get('nomadic-cap-group').querySelector('[data-nomadic-cap="10"]');
      assert.ok(depExtreme && sdOff && cap10);
      depExtreme.click();
      sdOff.click();
      cap10.click();

      const opts = dialogs.getSkirmishOptions() as {
        gameMode?: string;
        nomadicConfig?: Partial<NomadicConfig>;
      };
      assert.equal(opts.gameMode, 'nomadic_mcv');
      assert.equal(opts.nomadicConfig?.depletionRate, 'extreme');
      assert.equal(opts.nomadicConfig?.suddenDeathMcv, false);
      assert.equal(opts.nomadicConfig?.buildingCap, 10);
      assert.match(dom.get('lobby-nomadic-hint').textContent, /35% Reserves/);
      assert.match(dom.get('lobby-nomadic-hint').textContent, /Standard Defeat/);
      assert.match(dom.get('lobby-nomadic-hint').textContent, /Cap 10/);
      assert.match(dom.get('lobby-summary-pill').textContent, /Nomadic/);

      // caravan_wastes must be available on 2P, 4P, and 6P tabs alongside skirmish maps
      for (const cat of ['2', '4', '6']) {
        dialogs._selectMapCategory(cat);
        const cardIds = dom
          .get('lobby-map-cards')
          .querySelectorAll('.lobby-map-card')
          .map((c) => c.dataset.mapId);
        assert.ok(cardIds.includes('caravan_wastes'), `caravan_wastes missing on ${cat}P tab`);
        assert.ok(cardIds.length > 1, `skirmish maps missing on ${cat}P tab`);
        dialogs.lobbyState.mapId = 'caravan_wastes';
        assert.equal(dialogs._getActivePlayerCount(), Number(cat));
      }

      // Switching back to Skirmish hides panel and leaves caravan_wastes
      dom.get('btn-gamemode-skirmish').click();
      assert.equal(dialogs._isNomadicMode(), false);
      assert.equal(dom.get('lobby-nomadic-panel').hidden, true);
      assert.notEqual(dialogs.lobbyState.mapId, 'caravan_wastes');
    } finally {
      dom.restore();
    }
  });

  test('skirmishSetupStore round-trips nomadic_mcv, nomadicConfig, and 2P/6P caravan_wastes player count', () => {
    const captured = captureSkirmishSetup(
      {
        gameMode: 'nomadic_mcv',
        nomadicConfig: {
          depletionRate: 'extreme',
          suddenDeathMcv: false,
          maxYardCount: 1,
          buildingCap: 20,
          packDurationSec: 4,
          salvageRefundMult: 0.85,
        },
        mapId: 'caravan_wastes',
        startingCredits: 3000,
        slots: [
          { isHuman: true, faction: 'ironbloom', allianceTeam: 1, colorIndex: 0 },
          {
            isHuman: false,
            faction: 'glassbone',
            difficulty: 'hard',
            allianceTeam: 2,
            colorIndex: 1,
          },
        ],
      },
      2
    );
    assert.equal(captured.gameMode, 'nomadic_mcv');
    assert.equal(captured.nomadicConfig?.depletionRate, 'extreme');
    assert.equal(captured.nomadicConfig?.suddenDeathMcv, false);
    assert.equal(captured.nomadicConfig?.buildingCap, 20);
    assert.equal(captured.players, 2);

    const normalized = normalizeSkirmishSetup(JSON.parse(JSON.stringify(captured)));
    assert.ok(normalized);
    assert.equal(normalized.gameMode, 'nomadic_mcv');
    assert.equal(normalized.players, 2);
    assert.equal(normalized.nomadicConfig?.buildingCap, 20);

    const opts = skirmishSetupToOptions(normalized) as {
      gameMode?: string;
      nomadicPlayers?: number;
      nomadicConfig?: Partial<NomadicConfig>;
    } | null;
    assert.ok(opts);
    assert.equal(opts.gameMode, 'nomadic_mcv');
    assert.equal(opts.nomadicPlayers, 2);
    assert.equal(opts.nomadicConfig?.depletionRate, 'extreme');
    assert.equal(opts.nomadicConfig?.suddenDeathMcv, false);
  });

  test('NetSession syncs nomadicConfig across lobby updates, guest join, launchMatch, and mode switch', () => {
    const { hostNet, guestNet, connectGuest } = makeModeP2PMesh('NomadHost', 'NomadGuest', 'NOMD-SYNC');
    let guestLobby: LobbyState | null = null;
    let guestMatch: NetMatchStartPayload | null = null;
    let hostMatch: NetMatchStartPayload | null = null;

    hostNet.onMatchStart = (p) => {
      hostMatch = p;
    };
    guestNet.onLobbyState = (st) => {
      guestLobby = st;
    };
    guestNet.onMatchStart = (p) => {
      guestMatch = p;
    };

    hostNet.lobbyState = hostNet._buildInitialLobbyState({
      gameMode: 'nomadic_mcv',
      nomadicConfig: { depletionRate: 'extreme', suddenDeathMcv: false, buildingCap: 10 },
      mapId: 'caravan_wastes',
      playerCount: 2,
    });
    connectGuest(true);

    const getLobby = () => guestLobby as LobbyState | null;
    assert.equal(getLobby()?.gameMode, 'nomadic_mcv');
    assert.equal(getLobby()?.nomadicConfig?.depletionRate, 'extreme');
    assert.equal(getLobby()?.nomadicConfig?.suddenDeathMcv, false);
    assert.equal(getLobby()?.nomadicConfig?.buildingCap, 10);

    hostNet.updateLobbyConfig({
      nomadicConfig: { depletionRate: 'fast', suddenDeathMcv: true, buildingCap: 20 },
    });
    assert.equal(getLobby()?.nomadicConfig?.depletionRate, 'fast');
    assert.equal(getLobby()?.nomadicConfig?.suddenDeathMcv, true);
    assert.equal(getLobby()?.nomadicConfig?.buildingCap, 20);

    // Switching back to skirmish clears nomadicConfig cleanly before launch
    hostNet.updateLobbyConfig({ gameMode: 'skirmish' });
    assert.equal(getLobby()?.gameMode, 'skirmish');
    assert.equal(getLobby()?.nomadicConfig, null);

    // Switch back to nomadic_mcv and launch match
    hostNet.updateLobbyConfig({
      gameMode: 'nomadic_mcv',
      nomadicConfig: { depletionRate: 'fast', suddenDeathMcv: true, buildingCap: 20 },
    });
    hostNet.launchMatch();
    assert.equal((hostMatch as NetMatchStartPayload | null)?.matchConfig?.gameMode, 'nomadic_mcv');
    assert.equal((guestMatch as NetMatchStartPayload | null)?.matchConfig?.gameMode, 'nomadic_mcv');
    assert.equal((guestMatch as NetMatchStartPayload | null)?.matchConfig?.nomadicConfig?.buildingCap, 20);
  });
});

// =========================================================================
// 2. Caravan HUD, 1-Click [U] Shortcut & FoW-Gated Minimap Beacons (#203)
// =========================================================================

describe('Caravan HUD Warnings, 1-Click [U] Pack/Jump & FoW-Gated Minimap Beacons (#203)', () => {
  test('getNomadicCaravanViewState tracks integrity, status transitions, and amber/red warnings below 20% local reserves', () => {
    const sim = makeNomadicSim({ seed: 7210, players: 2 });
    const hSim = asHudSim(sim);
    const mcv = sim.units.find((u) => u.team === 0 && u.type === 'mcv');
    assert.ok(mcv, 'Expected Caravan Start MCV');

    // MCV in transit before deployment
    const transitView = getNomadicCaravanViewState(hSim, 0);
    assert.equal(transitView.visible, true);
    assert.equal(transitView.statusKey, 'transit');
    assert.equal(transitView.actionLabel, 'JUMP');
    assert.equal(transitView.integrityPct, 100);

    // Deploy MCV -> Yard settled -> reserves start near 100%
    const yard = deployStartingMcv(sim, 0, 60);
    const settledView = getNomadicCaravanViewState(hSim, 0);
    assert.equal(settledView.statusKey, 'settled');
    assert.equal(settledView.actionLabel, 'PACK');
    assert.equal(settledView.reserveTone, 'ok');
    assert.equal(settledView.isLowReserve, false);
    assert.ok(settledView.reservePct >= 80, `Expected full reserves near spawn, got ${settledView.reservePct}%`);

    // Drain local crystals/seeps/scrap to ~15% -> amber warning (< 20%)
    clearLocalReservesAround(sim, yard.x, yard.z, 38, 46, 0.15);
    const amberView = getNomadicCaravanViewState(hSim, 0);
    assert.ok(amberView.reservePct > 10 && amberView.reservePct < 20, `Expected 11-19%, got ${amberView.reservePct}%`);
    assert.equal(amberView.reserveTone, 'warn');
    assert.equal(amberView.isLowReserve, true);

    // Drain to <= 5% -> red critical warning
    clearLocalReservesAround(sim, yard.x, yard.z, 38, 46, 0);
    const redView = getNomadicCaravanViewState(hSim, 0);
    assert.equal(redView.reservePct, 0);
    assert.equal(redView.reserveTone, 'danger');
    assert.equal(redView.isLowReserve, true);

    // Packing Yard reflects packing status
    sim.startPackYard(0, yard.id);
    stepSeconds(sim, 1.0);
    const packingView = getNomadicCaravanViewState(hSim, 0);
    assert.equal(packingView.statusKey, 'packing');
    assert.match(packingView.statusText, /^PACKING /);
    assert.equal(packingView.actionLabel, 'JUMP');

    // Non-nomadic mode hides Caravan HUD
    const skirmishSim = new Simulation(asSimMap(generateMap('rustbasin', 1337)), {
      enableAI: false,
      gameMode: 'skirmish',
    });
    assert.equal(getNomadicCaravanViewState(asHudSim(skirmishSim), 0).visible, false);
  });

  test('HUDController caches #nomadic-caravan-pill DOM writes (#227) and wires 1-click [U] shortcut', () => {
    const dom = installModeLobbyDom({ includeNomadic: true });
    let packJumpCalls = 0;
    const jumpTargets: Array<{ x: number; z: number }> = [];
    try {
      const hud = new HUDController(dom.get('ui-overlay') as unknown as HTMLCanvasElement, {
        onNomadicPackOrJump: () => {
          packJumpCalls++;
        },
        onJumpToTarget: (pos: { x: number; z: number }) => {
          jumpTargets.push(pos);
        },
      });
      const sim = makeNomadicSim({ seed: 7215, players: 2 });
      const yard = deployStartingMcv(sim, 0, 60);
      const hSim = asHudSim(sim);

      hud._updateNomadicCaravanHud(hSim, {});
      assert.equal(dom.get('nomadic-caravan-pill').hidden, false);
      assert.equal(dom.get('nomadic-action-label').textContent, 'PACK');
      assert.equal(dom.get('nomadic-action-key').textContent, 'U');

      // Steady-state re-invocation must not rewrite textContent when nothing changed
      const statusEl = dom.get('nomadic-caravan-status');
      const writesBefore = statusEl._textWrites;
      hud._updateNomadicCaravanHud(hSim, {});
      assert.equal(
        statusEl._textWrites,
        writesBefore,
        'Steady-state _updateNomadicCaravanHud must skip redundant DOM writes'
      );

      // Keybind update flows to [U] keycap
      hud.setKeybinds({ packDeploy: 'KeyK' });
      hud._updateNomadicCaravanHud(hSim, {});
      assert.equal(dom.get('nomadic-action-key').textContent, 'K');

      // 1-click shortcut triggers onNomadicPackOrJump without bubbling to pill jump
      dom.get('nomadic-action-btn').click();
      assert.equal(packJumpCalls, 1);
      assert.equal(jumpTargets.length, 0);

      // Clicking pill body jumps to Yard
      dom.get('nomadic-caravan-pill').click();
      assert.equal(jumpTargets.length, 1);
      assert.ok(Math.hypot(jumpTargets[0].x - yard.x, jumpTargets[0].z - yard.z) < 1);
    } finally {
      dom.restore();
    }
  });

  test('Minimap Oasis Bloom beacons & strictly FoW-gated hostile MCV transit pings + alertStack merging', () => {
    const sim = makeNomadicSim({ seed: 7220, players: 2 });
    const mSim = asMinimapSim(sim);
    assert.ok(sim.nomadic);
    const enemyMcv = sim.units.find((u) => u.team === 1 && u.type === 'mcv');
    assert.ok(enemyMcv);

    // 1. Trigger Oasis Bloom -> visible on minimap beacons
    const oasis = sim.nomadic.triggerOasisBloom({ tx: 60, tz: 60 });
    assert.ok(oasis);
    const beacons = getVisibleOasisBeacons(mSim, 0, false);
    assert.equal(beacons.length, 1);
    assert.equal(beacons[0].tx, 60);
    assert.equal(beacons[0].tz, 60);

    // 2. Strict FoW on hostile MCV transit pings:
    // Move enemy MCV into dark unexplored fog
    enemyMcv.x = 120;
    enemyMcv.z = 120;
    const etx = Math.floor(enemyMcv.x / TILE_SIZE);
    const etz = Math.floor(enemyMcv.z / TILE_SIZE);
    const idx = etz * MAP_SIZE + etx;

    sim.fog.grid[idx] = 0; // Unexplored
    assert.equal(getVisibleHostileMcvTransits(mSim, 0, false).length, 0, 'Must not leak MCV in unexplored fog');

    sim.fog.grid[idx] = 1; // Explored-only shroud
    assert.equal(getVisibleHostileMcvTransits(mSim, 0, false).length, 0, 'Must not leak MCV in explored-only shroud');

    // Live vision (fog === 2) but concealed in Stealth Bio-Park
    sim.fog.grid[idx] = 2;
    enemyMcv.inStealthPark = true;
    assert.equal(getVisibleHostileMcvTransits(mSim, 0, false).length, 0, 'Must not leak concealed MCV');

    // Live vision and un-concealed -> visible!
    enemyMcv.inStealthPark = false;
    const visibleTransits = getVisibleHostileMcvTransits(mSim, 0, false);
    assert.equal(visibleTransits.length, 1);
    assert.equal(visibleTransits[0].team, 1);

    // Observer (ignoreFog = true) sees all MCVs
    assert.ok(getVisibleHostileMcvTransits(mSim, -1, true).length >= 2);

    // environmentAndFog emits FoW-gated 'mcv_transit' alertPing when hostile MCV enters live vision
    const beforeTransitPings = sim.alertPings.filter((p) => p.kind === 'mcv_transit').length;
    enemyMcv.wasVisibleToLocal = false;
    sim.fog.revealCircle(etx, etz, 6);
    // Keep unit near friendly sight by spawning a temporary scout or placing friendly unit nearby
    const scout = sim.spawnUnit(0, 'scout', enemyMcv.x + 2, enemyMcv.z, 0);
    assert.ok(scout);
    stepTicks(sim, 4);
    const afterTransitPings = sim.alertPings.filter((p) => p.kind === 'mcv_transit').length;
    assert.ok(afterTransitPings > beforeTransitPings, 'Expected FoW-gated mcv_transit ping when scout sees enemy MCV');

    // AlertStack classification and spatial merging
    assert.ok(NOMADIC_ALERT_FAMILIES.has('oasis_bloom'));
    assert.ok(NOMADIC_ALERT_FAMILIES.has('mcv_transit'));
    assert.equal(alertFamilyFor('oasis_bloom', 'oasis'), 'oasis_bloom');
    assert.equal(alertFamilyFor('mcv_transit', 'mcv_transit'), 'mcv_transit');
    const oasisOpts = alertToastOptions('oasis_bloom', 'oasis', oasis.x, oasis.z);
    assert.equal(oasisOpts.family, 'oasis_bloom');
    assert.equal(oasisOpts.jump, true);

    const stack = new AlertStackModel(4, ALERT_MERGE_RADIUS);
    const first = stack.push(
      {
        title: 'HOSTILE MCV IN TRANSIT',
        tone: 'danger',
        ttlMs: 6000,
        family: 'mcv_transit',
        x: 100,
        z: 100,
        jump: true,
      },
      1000
    );
    assert.equal(first.merged, false);
    const second = stack.push(
      {
        title: 'HOSTILE MCV IN TRANSIT',
        tone: 'danger',
        ttlMs: 6000,
        family: 'mcv_transit',
        x: 112,
        z: 104,
        jump: true,
      },
      2500
    );
    assert.equal(second.merged, true);
    assert.equal(stack.live(3000).length, 1);

    // MinimapController renders beacons + transits cleanly
    const dom = installGlobalFakeDom({
      extraDocument: {
        createElement: (tag: string) => {
          const el = createFakeElement(tag);
          if (tag.toLowerCase() === 'canvas') {
            const ctx = createRecordingCanvasCtx().ctx;
            el.getContext = () => ctx as unknown as ReturnType<typeof el.getContext>;
          }
          return el;
        },
      },
    });
    try {
      const mmCanvas = createFakeElement('canvas', 'minimap');
      const rec = createRecordingCanvasCtx();
      mmCanvas.getContext = () => rec.ctx as unknown as ReturnType<typeof mmCanvas.getContext>;
      const minimap = new MinimapController(mmCanvas as unknown as HTMLCanvasElement);
      minimap.render(mSim, null, 1.5, { ignoreFog: false });
      assert.ok(rec.calls.length > 0);
    } finally {
      dom.restore();
    }
  });
});

// =========================================================================
// 3. Save/Load, Replay v2 & P2P Parity (#203)
// =========================================================================

describe('Nomadic Protocol Save/Load, Replay v2 & P2P Parity (#203)', () => {
  test('Save/Load mid-relocation preserves packing Yard, deploying Yard, mid-transit MCV, and Oasis Blooms', () => {
    const simA = makeNomadicSim({ seed: 7230, players: 2 });
    assert.ok(simA.nomadic);
    const mcv1 = simA.units.find((u) => u.team === 1 && u.type === 'mcv');
    assert.ok(mcv1);

    // Team 0 deploys Yard, upgrades tier to 3, then starts packing (mid-pack!)
    const yard0 = deployStartingMcv(simA, 0, 60);
    yard0.yardTier = 3;
    assert.equal(simA.startPackYard(0, yard0.id), true);
    stepSeconds(simA, 1.8); // ~45% pack progress
    assert.equal(yard0.packing, true);
    assert.ok((yard0.packProgress ?? 0) > 0.3 && (yard0.packProgress ?? 0) < 0.8);

    // Team 1 issues move order to MCV (mid-transit MCV with waypoints!)
    mcv1.yardTier = 2;
    simA.executeNetCommand(1, 'move', { unitIds: [mcv1.id], x: 140, z: 140 });
    stepTicks(simA, 6);

    // Trigger an Oasis Bloom so activeOases + Oasis Scrap + Starfire crystals are live
    const oasis = simA.nomadic.triggerOasisBloom({ tx: 65, tz: 65 });
    assert.ok(oasis);

    const saved = simA.serializeState();
    const simB = makeNomadicSim({ seed: 7230, players: 2 });
    simB.restoreState(saved);
    assert.ok(simB.nomadic);

    // Verify Nomadic state & active Oases round-trip
    assert.deepEqual(simB.nomadic.getState(), simA.nomadic.getState());
    assert.equal(simB.nomadic.activeOases.length, 1);
    assert.equal(simB.scrapFields.length, simA.scrapFields.length);
    assert.ok(oasis.scrapFieldId != null && simB.scrapFieldById.get(oasis.scrapFieldId));

    // Verify packing Yard & mid-transit MCV state preserved identically
    const yard0B = simB.buildings.find((b) => b.id === yard0.id);
    assert.ok(yard0B);
    assert.equal(yard0B.packing, true);
    assert.ok(Math.abs((yard0B.packProgress ?? 0) - (yard0.packProgress ?? 0)) < 1e-6);
    assert.equal(yard0B.packDuration, yard0.packDuration);
    assert.equal(yard0B.yardTier, 3);

    const mcv1B = simB.units.find((u) => u.id === mcv1.id);
    assert.ok(mcv1B);
    assert.equal(mcv1B.yardTier, 2);
    assert.ok(Math.abs(mcv1B.x - mcv1.x) < 1e-4);

    // Step both simulations forward -> packing completes on exact same tick & preserves yardTier === 3
    stepSeconds(simA, 3.0);
    stepSeconds(simB, 3.0);
    assert.equal(checkpointHash(simB), checkpointHash(simA));
    const packedMcvA = simA.units.find((u) => u.team === 0 && u.type === 'mcv');
    const packedMcvB = simB.units.find((u) => u.team === 0 && u.type === 'mcv');
    assert.ok(packedMcvA && packedMcvB);
    assert.equal(packedMcvB.yardTier, 3);
    assert.equal(simB.nomadic.teamRelocations[0], 1);
  });

  test('Save/Load while Yard is deploying preserves _deployHpRatio and completes identically', () => {
    const simA = makeNomadicSim({ seed: 7235, players: 2 });
    const mcv0 = simA.units.find((u) => u.team === 0 && u.type === 'mcv');
    assert.ok(mcv0);
    mcv0.hp = Math.round(mcv0.maxHp * 0.6);
    const deployingYard = simA.deployMcv(0, mcv0.id);
    assert.ok(deployingYard);
    stepSeconds(simA, 0.8);
    assert.ok(deployingYard.buildProgress < 1.0);
    assert.ok(typeof deployingYard._deployHpRatio === 'number');

    const saved = simA.serializeState();
    const simB = makeNomadicSim({ seed: 7235, players: 2 });
    simB.restoreState(saved);

    const yardB = simB.buildings.find((b) => b.id === deployingYard.id);
    assert.ok(yardB && typeof yardB._deployHpRatio === 'number');
    assert.ok(Math.abs(yardB._deployHpRatio - deployingYard._deployHpRatio) < 1e-6);

    stepSeconds(simA, 2.0);
    stepSeconds(simB, 2.0);
    assert.equal(checkpointHash(simB), checkpointHash(simA));
  });

  test('P2P host -> guest snapshots round-trip NomadicState, Oasis Blooms, packing Yards, and mid-transit MCVs', () => {
    const hostSim = makeNomadicSim({ seed: 7240, players: 2, localTeam: 0 });
    const guestSim = makeNomadicSim({ seed: 7240, players: 2, localTeam: 1, isNetClient: true });
    assert.ok(hostSim.nomadic && guestSim.nomadic);

    // Deploy team 0 Yard, start packing; trigger Oasis Bloom; move team 1 MCV
    const mcv1 = hostSim.units.find((u) => u.team === 1 && u.type === 'mcv');
    assert.ok(mcv1);
    const yard0 = deployStartingMcv(hostSim, 0, 60);
    yard0.yardTier = 2;
    hostSim.startPackYard(0, yard0.id);
    stepSeconds(hostSim, 1.2);

    mcv1.yardTier = 3;
    hostSim.executeNetCommand(1, 'move', { unitIds: [mcv1.id], x: 150, z: 150 });
    stepTicks(hostSim, 4);
    const oasis = hostSim.nomadic.triggerOasisBloom({ tx: 70, tz: 70 });
    assert.ok(oasis);

    // Full snapshot sync
    const fullSnap = hostSim.packNetSnapshot();
    guestSim.applyNetSnapshot(fullSnap);

    assert.equal(guestSim.gameMode, 'nomadic_mcv');
    assert.deepEqual(guestSim.nomadic.getState(), hostSim.nomadic.getState());
    assert.equal(guestSim.nomadic.activeOases.length, 1);
    assert.ok(oasis.scrapFieldId != null && guestSim.scrapFieldById.get(oasis.scrapFieldId));

    const guestYard0 = guestSim.buildings.find((b) => b.id === yard0.id);
    assert.ok(guestYard0);
    assert.equal(guestYard0.packing, true);
    assert.ok((guestYard0.packProgress ?? 0) > 0);
    assert.equal(guestYard0.yardTier, 2);
    assert.ok(guestYard0.buildAnim < 1.0);

    const guestMcv1 = guestSim.units.find((u) => u.id === mcv1.id);
    assert.ok(guestMcv1);
    assert.equal(guestMcv1.yardTier, 3);

    // Delta snapshot after pack completes -> guest sees packed MCV & relocation increment
    stepSeconds(hostSim, 3.5);
    const deltaSnap = hostSim.packNetSnapshot(0, fullSnap);
    const reconstructed = reconstructFullNetSnapshot(fullSnap, deltaSnap);
    guestSim.applyNetSnapshot(reconstructed);

    assert.equal(guestSim.nomadic.teamRelocations[0], 1);
    const guestPackedMcv = guestSim.units.find((u) => u.team === 0 && u.type === 'mcv');
    assert.ok(guestPackedMcv);
    assert.equal(guestPackedMcv.yardTier, 2);
  });

  test('Replay v2 records mcv_relocate & oasis_bloom markers, covers NomadicState in checkpoint hash, and seeks deterministically', () => {
    const nomadicConfig: Partial<NomadicConfig> = { depletionRate: 'extreme', suddenDeathMcv: true, buildingCap: 10 };
    const sim = makeNomadicSim({ seed: 7250, players: 2, nomadicConfig });
    assert.ok(sim.nomadic);
    const tracker = new ReplayEventTracker();
    const mgr = new ReplayManager();
    mgr.startRecording({
      simVersion: REPLAY_SIM_VERSION,
      mapId: 'caravan_wastes',
      seed: 7250,
      gameMode: 'nomadic_mcv',
      nomadicConfig,
      matchConfig: {
        gameMode: 'nomadic_mcv',
        nomadicConfig,
      },
      teams: buildReplayHeaderTeams(sim),
    } as Parameters<ReplayManager['startRecording']>[0]);
    mgr.recordCheckpoint(0, checkpointHash(sim));
    const events: ReturnType<ReplayEventTracker['collect']> = [];

    const runTick = (cmdList: Array<{ team: number; cmd: string; payload: Record<string, unknown> }> = []) => {
      for (const c of cmdList) {
        sim.executeNetCommand(c.team, c.cmd, c.payload);
        mgr.recordCommand(sim.tick, c.team, c.cmd, c.payload);
      }
      sim.step(SIM_DT);
      for (const ev of tracker.collect(sim)) {
        events.push(ev);
        mgr.recordEvent(ev);
      }
    };

    // Deploy MCV, wait for deploy, then packYard -> mcv_relocate timeline marker
    const mcv0 = sim.units.find((u) => u.team === 0 && u.type === 'mcv');
    assert.ok(mcv0);
    runTick([{ team: 0, cmd: 'deployMcv', payload: { unitIds: [mcv0.id] } }]);
    for (let i = 0; i < 60; i++) runTick();
    const yard0 = sim.buildings.find((b) => b.team === 0 && b.type === 'yard');
    assert.ok(yard0);
    runTick([{ team: 0, cmd: 'packYard', payload: { buildingId: yard0.id } }]);
    for (let i = 0; i < 95; i++) runTick();

    // Advance naturally until the first Migration Director Oasis Bloom triggers (~145s) -> oasis_bloom timeline marker
    const hashBeforeOasis = checkpointHash(sim);
    for (let i = 0; i < 2960 && sim.nomadic.activeOases.length === 0; i++) runTick();
    const hashAfterOasis = checkpointHash(sim);
    assert.ok(sim.nomadic.activeOases.length >= 1, 'Expected natural Oasis Bloom during replay recording');
    assert.notEqual(hashAfterOasis, hashBeforeOasis, 'Checkpoint hash must reflect Oasis Bloom');

    assert.ok(
      events.some((e) => e.type === 'mcv_relocate' && e.team === 0),
      'Expected mcv_relocate timeline event'
    );
    assert.ok(
      events.some((e) => e.type === 'oasis_bloom'),
      'Expected oasis_bloom timeline event'
    );

    const endTick = sim.tick;
    const endHash = checkpointHash(sim);
    mgr.recordCheckpoint(endTick, endHash);
    const replay = mgr.stopRecording(endTick, buildReplaySummary(sim));
    assert.equal(replay.header.matchConfig?.gameMode, 'nomadic_mcv');
    assert.equal((replay.header.matchConfig?.nomadicConfig as { buildingCap?: number } | undefined)?.buildingCap, 10);

    // Replay playback & seek parity
    const playbackSim = makeNomadicSim({ seed: 7250, players: 2, nomadicConfig });
    const pb = new PlaybackController(replay, { sim: asReplaySim(playbackSim) });
    pb.seekToTick(endTick);
    assert.equal(checkpointHash(playbackSim), endHash);

    // ObserverHud renders NOMADIC PROTOCOL briefing tag & timeline markers
    const dom = installModeLobbyDom();
    try {
      const root = dom.get('observer-hud-root');
      const briefing = dom.get('replay-briefing-overlay');
      const obs = new ObserverHud(root as unknown as HTMLElement, briefing as unknown as HTMLElement);
      obs.showBriefingCard(replay, { onWatch() {}, onLobby() {} });
      const metaEl = briefing.querySelector('.replay-briefing-meta');
      assert.ok(metaEl);
      assert.match(metaEl.textContent, /^NOMADIC PROTOCOL · /);
      obs.enter('replay', 'observer');
      obs.update(
        playbackSim as unknown as Parameters<ObserverHud['update']>[0],
        {
          currentTick: endTick,
          totalTicks: endTick,
          speed: 1,
          playing: false,
          paused: true,
          ended: false,
          elapsedSec: endTick / 20,
          totalSec: endTick / 20,
        },
        events
      );
      const markerClasses = root.querySelectorAll('.obs-event-marker').map((m) => m.className);
      assert.ok(markerClasses.some((c) => c.includes('is-mcv_relocate')));
      assert.ok(markerClasses.some((c) => c.includes('is-oasis_bloom')));
    } finally {
      dom.restore();
    }
  });
});
