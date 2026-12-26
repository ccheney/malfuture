import assert from 'node:assert/strict';
import { describe, test } from 'vite-plus/test';
import { MAP_SIZE, TILE_SIZE } from '../src/engine/math.js';
import { getMapsForMode, normalizeGauntletConfig } from '../src/game/config.js';
import { generateMap } from '../src/game/mapGen.js';
import { PlaybackController, REPLAY_SIM_VERSION, ReplayManager } from '../src/game/replayManager.js';
import { ReplayEventTracker, buildReplaySummary } from '../src/game/replaySession.js';
import { Simulation } from '../src/game/simulation.js';
import type { GauntletConfig } from '../src/game/types.js';
import { alertFamilyFor, alertToastOptions } from '../src/ui/alertStack.js';
import {
  DialogsController,
  buildNextGauntletOperationOptions,
  computeGauntletDebriefStats,
  getNextGauntletOperationId,
} from '../src/ui/dialogs.js';
import { HUDController, getGauntletHudViewState } from '../src/ui/hud.js';
import {
  clearGauntletMedalsMemoryFallback,
  formatGauntletMedalBadge,
  getGauntletBestMedal,
  loadGauntletMedals,
  recordGauntletMedal,
} from '../src/ui/matchHistory.js';
import { getVisibleGauntletMarkers } from '../src/ui/minimap.js';
import { ObserverHud } from '../src/ui/observerHud.js';
import { captureSkirmishSetup, normalizeSkirmishSetup, skirmishSetupToOptions } from '../src/ui/skirmishSetupStore.js';
import {
  asHudSim,
  asMinimapSim,
  asReplaySim,
  asSimMap,
  buildReplayHeaderTeams,
  checkpointHash,
  installModeLobbyDom,
  makeFakeRoomNetPair,
  makeGauntletSim as makeBaseGauntletSim,
  makeGauntletSlots,
  type GauntletSimOpts,
  type ModeLobbyDomHarness,
} from './modeBatchHelpers.js';
import { stepTicks } from './testModeHelpers.js';

function selectGauntletLoadoutAndDiff(dom: ModeLobbyDomHarness, loadout: string, difficulty: string): void {
  dom
    .get('gauntlet-loadout-group')
    .children.find((b) => b.dataset.gauntletLoadout === loadout)
    ?.click();
  dom
    .get('gauntlet-difficulty-group')
    .children.find((b) => b.dataset.gauntletDifficulty === difficulty)
    ?.click();
}

function makeGauntletSim(opts: GauntletSimOpts = {}): Simulation {
  return makeBaseGauntletSim({
    seed: opts.seed ?? 21301,
    enableAI: opts.enableAI ?? false,
    ...opts,
  });
}

describe('Tactical Gauntlet UI, Lobby, HUD & Sync (#213)', () => {
  test('Lobby Operation/Loadout/Difficulty/1P-2P picker, medal badges & Skirmish preservation', () => {
    clearGauntletMedalsMemoryFallback();
    const dom = installModeLobbyDom({ includeGauntlet: true });
    try {
      recordGauntletMedal({
        operationId: 'gauntlet_blackout',
        medal: 'gold',
        difficulty: 'hard',
        score: 2150,
        timeSec: 310,
        preservationPct: 95,
        secondaryCompleted: 2,
        secondaryTotal: 2,
      });

      const dialogs = new DialogsController();
      const gTab = dom.get('btn-gamemode-gauntlet');
      gTab.click();

      assert.equal(dialogs._isGauntletMode(), true);
      assert.equal(dom.get('lobby-gauntlet-panel').hidden, false);
      assert.equal(dom.query('.lobby-options-panel').hidden, true);
      assert.equal(dom.get('btn-guided-skirmish').hidden, true);
      assert.equal(dom.get('tab-map-gauntlet').hidden, false);
      assert.equal(dom.get('tab-map-2p').hidden, true);
      assert.equal(dom.get('lobby-subtitle').textContent, 'Tactical Gauntlet');

      // Operation cards render the 3 operations and earned Gold medal badge
      const cards = dom.get('lobby-map-cards').children;
      assert.equal(cards.length, getMapsForMode('tactical_gauntlet').length);
      const blackoutCard = cards.find((c) => c.dataset.mapId === 'gauntlet_blackout');
      assert.ok(blackoutCard, 'Blackout card rendered');
      const medalBadgeEl = blackoutCard.querySelector('.gauntlet-medal-badge');
      assert.ok(medalBadgeEl, 'Gold medal badge rendered on Blackout card');
      assert.equal(medalBadgeEl.textContent, 'GOLD');
      assert.equal(medalBadgeEl.classList.contains('medal-gold'), true);

      // Select Cryo Pass via Battlefield operation cards, Stealth Spec-Ops, Hard difficulty, and 2P Co-op
      const cryoCard = cards.find((c) => c.dataset.mapId === 'gauntlet_cryo_pass');
      assert.ok(cryoCard, 'Cryo Pass card rendered');
      cryoCard.click();
      dialogs.frontMapBrowser?.commit();
      selectGauntletLoadoutAndDiff(dom, 'stealth_specops', 'hard');
      const coop2Btn = dom.get('gauntlet-coop-group').children.find((b) => b.dataset.gauntletPlayers === '2');
      assert.ok(coop2Btn);
      assert.equal(coop2Btn.disabled, true);
      assert.equal(coop2Btn.title, 'Available in Multiplayer Co-op');
      coop2Btn.click();

      // Solo remains 1P-locked when 2P Co-op is disabled
      assert.equal(dom.get('lobby-preview-name').textContent, 'Operation Cryo Pass');
      assert.match(dom.get('lobby-preview-desc').textContent, /canyon assault/i);
      assert.match(dom.get('gauntlet-loadout-desc').textContent, /^Squad of 10: 2 Skimmers/);
      assert.equal(
        dom.get('gauntlet-difficulty-desc').textContent,
        'The Hostile Garrison is commanded by the Hard AI.'
      );
      assert.equal(dom.get('gauntlet-players-desc').textContent, 'You run the whole operation alone.');
      assert.equal(dom.get('lobby-gauntlet-hint').textContent, 'Operation Cryo Pass · 1P Solo');
      const soloOpts = dialogs.getSkirmishOptions() as {
        gauntletPlayers?: number;
        slots: Array<{ isHuman?: boolean; allianceTeam?: number }>;
      };
      assert.equal(soloOpts.gauntletPlayers, 1);
      assert.equal(soloOpts.slots.length, 2);
      assert.equal(soloOpts.slots[0].isHuman, true);
      assert.equal(soloOpts.slots[1].isHuman, false);
      assert.equal(soloOpts.slots[1].allianceTeam, 2);

      // Switching to Multiplayer Co-op unlocks 2P Co-op cleanly
      dialogs.setLobbyMode('multiplayer');
      assert.equal(coop2Btn.disabled, false);
      coop2Btn.click();
      assert.match(dom.get('gauntlet-players-desc').textContent, /^Two players/);
      assert.equal(dom.get('lobby-gauntlet-hint').textContent, 'Operation Cryo Pass · 2P Co-op');

      const opts = dialogs.getSkirmishOptions() as {
        gameMode?: string;
        mapId: string;
        gauntletPlayers?: number;
        gauntletConfig?: GauntletConfig;
        slots: Array<{ isHuman?: boolean; allianceTeam?: number }>;
      };
      assert.equal(opts.gameMode, 'tactical_gauntlet');
      assert.equal(opts.mapId, 'gauntlet_cryo_pass');
      assert.equal(opts.gauntletPlayers, 2);
      assert.equal(opts.gauntletConfig?.operationId, 'gauntlet_cryo_pass');
      assert.equal(opts.gauntletConfig?.loadout, 'stealth_specops');
      assert.equal(opts.gauntletConfig?.difficulty, 'hard');
      assert.equal(opts.slots.length, 3);
      assert.equal(opts.slots[0].isHuman, true);
      assert.equal(opts.slots[0].allianceTeam, 1);
      assert.equal(opts.slots[1].isHuman, true);
      assert.equal(opts.slots[1].allianceTeam, 1);
      assert.equal(opts.slots[2].isHuman, false);
      assert.equal(opts.slots[2].allianceTeam, 2);

      // Skirmish setup store captures and restores Gauntlet setup cleanly (in multiplayer)
      const captured = captureSkirmishSetup(dialogs.lobbyState, dialogs._getActivePlayerCount());
      const normalized = normalizeSkirmishSetup(captured);
      assert.ok(normalized);
      assert.equal(normalized.gameMode, 'tactical_gauntlet');
      assert.equal(normalized.mapId, 'gauntlet_cryo_pass');
      assert.equal(normalized.players, 2);
      const restoredOpts = skirmishSetupToOptions(normalized);
      assert.equal(restoredOpts.gameMode, 'tactical_gauntlet');
      assert.equal((restoredOpts.gauntletConfig as GauntletConfig | undefined)?.loadout, 'stealth_specops');
      assert.equal(restoredOpts.gauntletPlayers, 2);

      dialogs.setLobbyMode('solo');
      assert.equal((dialogs.getSkirmishOptions() as { gauntletPlayers?: number }).gauntletPlayers, 1);

      // Switching back to Skirmish keeps base Skirmish lobby chrome 100% intact and resets slot 2 back to AI
      dom.get('btn-gamemode-skirmish').click();
      assert.equal(dialogs._isGauntletMode(), false);
      assert.equal(dom.get('lobby-gauntlet-panel').hidden, true);
      assert.equal(dom.query('.lobby-options-panel').hidden, false);
      assert.equal(dom.get('tab-map-2p').hidden, false);
      assert.equal(dom.get('tab-map-gauntlet').hidden, true);
      assert.equal(dialogs.lobbyState.slots[0].isHuman, true);
      assert.equal(dialogs.lobbyState.slots[1].isHuman, false);
      const slot2Row = dom.get('lobby-roster-list').children[1];
      assert.ok(slot2Row, 'Skirmish Slot 2 roster row rendered');
      assert.ok(
        slot2Row.querySelector('.lobby-slot-diff'),
        'Skirmish Slot 2 renders AI difficulty stepper after leaving 2P Co-op Gauntlet'
      );
      assert.equal(slot2Row.querySelector('.lobby-human-pill'), null, 'Skirmish Slot 2 must not keep HUMAN pill');

      // Toggling Gauntlet 2P Co-op (multiplayer) -> Siege Protocol also resets slot 2 back to AI
      dialogs.setLobbyMode('multiplayer');
      dom.get('btn-gamemode-gauntlet').click();
      dom
        .get('gauntlet-coop-group')
        .children.find((b) => b.dataset.gauntletPlayers === '2')
        ?.click();
      assert.equal(dialogs.lobbyState.slots[1].isHuman, true);
      dom.get('btn-gamemode-siege').click();
      assert.equal(dialogs.lobbyState.slots[0].isHuman, true);
      assert.equal(dialogs.lobbyState.slots[1].isHuman, false);
      dialogs.setLobbyMode('solo');

      // Medal store keeps higher medal rank (Silver does not overwrite Gold)
      const dupComp = recordGauntletMedal({
        operationId: 'gauntlet_blackout',
        medal: 'silver',
        difficulty: 'hard',
        score: 9999,
      });
      assert.equal(dupComp.isNewBest, false);
      const best = getGauntletBestMedal(loadGauntletMedals(), { operationId: 'gauntlet_blackout' });
      assert.ok(best);
      assert.equal(best.bestMedal, 'gold');
      assert.equal(formatGauntletMedalBadge(best)?.text, 'GOLD');
    } finally {
      clearGauntletMedalsMemoryFallback();
      dom.restore();
    }
  });

  test('No-base RTT HUD hides base tabs in Gauntlet, leaves Skirmish untouched, selects specialists, and satisfies #227 zero-DOM-write cache', () => {
    const dom = installModeLobbyDom({ includeGauntlet: true });
    try {
      const selectedUnitCalls: Array<{ id: number; focus?: boolean }> = [];
      const jumpedTargets: Array<{ x: number; z: number }> = [];
      let selectAllCalls = 0;
      const canvas = dom.get('lobby-map-preview') as unknown as HTMLCanvasElement;
      const hud = new HUDController(canvas, {
        onSelectUnit: (id: number, focus?: boolean) => selectedUnitCalls.push({ id, focus }),
        onJumpToTarget: (pos: { x: number; z: number }) => jumpedTargets.push(pos),
        onSelectAllArmy: () => {
          selectAllCalls++;
        },
      });

      const sim = makeGauntletSim({
        operationId: 'gauntlet_blackout',
        loadout: 'combined_arms',
        players: 1,
      });
      stepTicks(sim, 2);

      // Verify specialists exist in Combined-Arms loadout and appear first in Squad Roster
      const view = getGauntletHudViewState(asHudSim(sim), 0, []);
      assert.equal(view.visible, true);
      assert.equal(view.objectives.length >= 2, true);
      const sapper = view.squad.find((u) => u.type === 'engineer');
      const towrig = view.squad.find((u) => u.type === 'towrig');
      assert.ok(sapper, 'Sapper present in Combined-Arms squad roster');
      assert.ok(towrig, 'Tow-Rig present in Combined-Arms squad roster');
      assert.equal(sapper.roleTag, 'SAPPER');
      assert.equal(towrig.roleTag, 'TOW-RIG');

      // Update HUD in Tactical Gauntlet -> base chrome hidden, RTT panels shown
      hud.update(asHudSim(sim), { selectedIds: [sapper.id] });
      assert.equal(dom.query('.build-tabs').hidden, true);
      assert.equal(dom.get('btn-tech').hidden, true);
      assert.equal(dom.get('production-grid').hidden, true);
      assert.equal(dom.query('.sidebar-footer').hidden, true);
      assert.equal(dom.get('powers-bar').hidden, true);
      assert.equal(dom.get('btn-home').hidden, true);
      assert.equal(dom.get('btn-harv').hidden, true);
      assert.equal(dom.get('btn-salv').hidden, true);
      assert.equal(dom.query('.ribbon-resources').hidden, true);
      assert.equal(dom.get('gauntlet-objectives-pill').hidden, false);
      assert.equal(dom.get('gauntlet-squad-panel').hidden, false);

      // Click Sapper and Tow-Rig roster rows -> triggers onSelectUnit(id, true)
      const squadRows = dom.get('gauntlet-squad-list').children.filter((c) => !c.hidden);
      assert.equal(squadRows.length, view.squad.length);
      const sapperRow = squadRows.find((r) => Number(r.dataset.unitId) === sapper.id);
      const towRow = squadRows.find((r) => Number(r.dataset.unitId) === towrig.id);
      assert.ok(sapperRow && towRow);
      sapperRow.click();
      towRow.click();
      assert.deepEqual(selectedUnitCalls, [
        { id: sapper.id, focus: true },
        { id: towrig.id, focus: true },
      ]);

      // Click primary objective row -> jumps camera to objective coordinates
      const objRow = dom.get('gauntlet-objectives-list').children.find((c) => !c.hidden && c.dataset.jumpX);
      assert.ok(objRow, 'Objective jump row present');
      objRow.click();
      assert.equal(jumpedTargets.length, 1);

      // Click ALL button -> invokes onSelectAllArmy
      dom.get('btn-gauntlet-select-all').click();
      assert.equal(selectAllCalls, 1);

      // #227 DOM cache check: steady-frame hud.update causes zero element creation and zero writes on pooled rows
      const createdBefore = dom.getCreatedCount();
      const badgeBefore = dom.get('gauntlet-op-badge')._textWrites;
      const sapperNameEl = sapperRow.querySelector('.gauntlet-squad-name');
      const sapperFillEl = sapperRow.querySelector('.gauntlet-squad-fill');
      assert.ok(sapperNameEl && sapperFillEl);
      const sapperWritesBefore = sapperNameEl._textWrites;
      const sapperWidthBefore = sapperFillEl._styleWidthWrites;
      hud.update(asHudSim(sim), { selectedIds: [sapper.id] });
      assert.equal(dom.getCreatedCount(), createdBefore, 'Zero allocations on steady frame');
      assert.equal(dom.get('gauntlet-op-badge')._textWrites, badgeBefore, 'Zero badge text writes on steady frame');
      assert.equal(sapperNameEl._textWrites, sapperWritesBefore, 'Zero squad name writes on steady frame');
      assert.equal(sapperFillEl._styleWidthWrites, sapperWidthBefore, 'Zero squad bar width writes on steady frame');

      // Switching to a Skirmish sim restores all base-building chrome
      const skirmishMap = generateMap('rustbasin', 1337, { players: 2 });
      const skirmishSim = new Simulation(asSimMap(skirmishMap), {
        enableAI: false,
        seed: 1337,
        gameMode: 'skirmish',
      });
      hud.update(asHudSim(skirmishSim), { selectedIds: [] });
      assert.equal(dom.query('.build-tabs').hidden, false);
      assert.equal(dom.get('btn-tech').hidden, false);
      assert.equal(dom.get('production-grid').hidden, false);
      assert.equal(dom.query('.sidebar-footer').hidden, false);
      assert.equal(dom.get('powers-bar').hidden, false);
      assert.equal(dom.get('gauntlet-objectives-pill').hidden, true);
      assert.equal(dom.get('gauntlet-squad-panel').hidden, true);
    } finally {
      dom.restore();
    }
  });

  test('Minimap objective/checkpoint markers, strict FoW on sector alarms & alertStack families', () => {
    const sim = makeGauntletSim({ operationId: 'gauntlet_blackout', players: 1 });
    stepTicks(sim, 2);
    assert.ok(sim.tacticalGauntlet);

    const sectors = sim.tacticalGauntlet.getAllSectors();
    assert.ok(sectors.length > 0);
    const farSector = sectors[sectors.length - 1];
    // Force sector into alarmed state while outside player sight
    const secRuntime = sim.tacticalGauntlet.sectors.get(farSector.id);
    assert.ok(secRuntime);
    secRuntime.alarmState = 'alarmed';
    secRuntime.alarmTimer = 8;

    const tx = Math.floor(secRuntime.anchorX / TILE_SIZE);
    const tz = Math.floor(secRuntime.anchorZ / TILE_SIZE);
    if (sim.teamFogs?.[0]?.grid) {
      sim.teamFogs[0].grid[tz * MAP_SIZE + tx] = 0;
    }

    const foggedMarkers = getVisibleGauntletMarkers(asMinimapSim(sim), 0, false);
    assert.equal(foggedMarkers.visible, true);
    assert.equal(foggedMarkers.objectives.length >= 2, true);
    assert.equal(
      foggedMarkers.sectorAlarms.some((s) => s.id === farSector.id),
      false,
      'Unseen sector alarm must remain hidden under FoW'
    );

    const observerMarkers = getVisibleGauntletMarkers(asMinimapSim(sim), -1, false);
    assert.equal(
      observerMarkers.sectorAlarms.some((s) => s.id === farSector.id),
      true,
      'Observer POV sees all alarmed sectors'
    );

    if (sim.teamFogs?.[0]?.grid) {
      sim.teamFogs[0].grid[tz * MAP_SIZE + tx] = 2;
    }
    const scoutedMarkers = getVisibleGauntletMarkers(asMinimapSim(sim), 0, false);
    assert.equal(
      scoutedMarkers.sectorAlarms.some((s) => s.id === farSector.id),
      true,
      'Visible sector alarm appears on minimap once scouted'
    );

    // alertStack families
    assert.equal(alertFamilyFor('objective_complete', 'objective_complete'), 'objective_complete');
    assert.equal(alertFamilyFor('checkpoint_claimed', 'checkpoint_claimed'), 'checkpoint_claimed');
    assert.equal(alertFamilyFor('sector_alarm', 'sector_alarm'), 'sector_alarm');
    const toastOpts = alertToastOptions('sector_alarm', 'sector_alarm', 120, 140);
    assert.equal(toastOpts.family, 'sector_alarm');
    assert.equal(toastOpts.jump, true);
    assert.equal(toastOpts.x, 120);
    assert.equal(toastOpts.z, 140);
  });

  test('Endgame Debrief Medal stats + Retry Operation & Next Operation actions', () => {
    clearGauntletMedalsMemoryFallback();
    const dom = installModeLobbyDom({ includeGauntlet: true });
    try {
      const nextCalls: Array<Record<string, unknown>> = [];
      const retryCalls: Array<Record<string, unknown>> = [];
      const dialogs = new DialogsController({
        onReplay: (opts) => {
          retryCalls.push(opts as Record<string, unknown>);
        },
        onNextOperation: (opts) => {
          nextCalls.push(opts as Record<string, unknown>);
        },
      });

      // Set up lobby on Operation 1 (Blackout), Stealth Spec-Ops, Hard, 2P Co-op
      dom.get('btn-gamemode-gauntlet').click();
      selectGauntletLoadoutAndDiff(dom, 'stealth_specops', 'hard');
      dom
        .get('gauntlet-coop-group')
        .children.find((b) => b.dataset.gauntletPlayers === '2')
        ?.click();

      const gStats = {
        operationId: 'gauntlet_blackout',
        operationName: 'Operation Blackout',
        loadout: 'stealth_specops' as const,
        difficulty: 'hard' as const,
        victory: true,
        medal: 'gold' as const,
        elapsedSec: 285,
        squadAlive: 9,
        squadInitial: 9,
        preservationPct: 100,
        parGoldSec: 360,
        primaryCompleted: 2,
        primaryTotal: 2,
        secondaryCompleted: 1,
        secondaryTotal: 1,
        checkpointsClaimed: 2,
        checkpointsTotal: 2,
        score: 2650,
      };

      const tiles = computeGauntletDebriefStats(gStats, {
        isNewBest: true,
        previousBestMedal: null,
        bestMedal: 'gold',
        bestScore: 2650,
        bestTimeSec: 285,
      });
      assert.equal(tiles[0].value, 'GOLD');
      assert.equal(tiles[0].badge, 'NEW MEDAL');
      assert.equal(tiles[2].value, '100%');
      assert.equal(tiles[3].value, '1 / 1');

      const debriefTeams = makeGauntletSlots(2).map((s, id) => ({ ...s, id }));
      dialogs.openEndgame({
        victory: true,
        gameMode: 'tactical_gauntlet',
        gauntletStats: gStats,
        mapName: 'Operation Blackout',
        teams: debriefTeams,
      });

      assert.equal(dom.get('btn-endgame-new-seed').hidden, true);
      assert.equal(dom.get('btn-endgame-play-again').textContent, 'RETRY OPERATION');
      assert.equal(dom.get('btn-endgame-next-operation').hidden, false);
      assert.equal(getNextGauntletOperationId('gauntlet_blackout'), 'gauntlet_cryo_pass');

      // Retry Operation fires onReplay with current operation
      dom.get('endgame-dialog').close('replay');
      assert.equal(retryCalls.length, 1);
      assert.equal(retryCalls[0].mapId, 'gauntlet_blackout');

      // Reopen and trigger Next Operation -> advances to Cryo Pass keeping loadout/difficulty/2P co-op
      dialogs.openEndgame({
        victory: true,
        gameMode: 'tactical_gauntlet',
        gauntletStats: gStats,
        mapName: 'Operation Blackout',
        teams: debriefTeams,
      });
      dom.get('endgame-dialog').close('next-operation');
      assert.equal(nextCalls.length, 1);
      assert.equal(nextCalls[0].gameMode, 'tactical_gauntlet');
      assert.equal(nextCalls[0].mapId, 'gauntlet_cryo_pass');
      const nextCfg = nextCalls[0].gauntletConfig as GauntletConfig;
      assert.equal(nextCfg.operationId, 'gauntlet_cryo_pass');
      assert.equal(nextCfg.loadout, 'stealth_specops');
      assert.equal(nextCfg.difficulty, 'hard');
      assert.equal(nextCalls[0].gauntletPlayers, 1);

      // Verify helper advances Cryo Pass -> Causeway -> null and preserves explicit 2P count
      const nextOp = getNextGauntletOperationId('gauntlet_cryo_pass');
      assert.ok(nextOp);
      const afterCryo = buildNextGauntletOperationOptions({ ...nextCalls[0], gauntletPlayers: 2 }, nextOp) as Record<
        string,
        unknown
      >;
      assert.equal(afterCryo.mapId, 'gauntlet_causeway');
      assert.equal(afterCryo.gauntletPlayers, 2);
      assert.equal(getNextGauntletOperationId('gauntlet_causeway'), null);
    } finally {
      clearGauntletMedalsMemoryFallback();
      dom.restore();
    }
  });

  test('Save/Load, Replay v2 timeline/seek parity, ObserverHud banner & 2P Co-op P2P sync', async () => {
    const dom = installModeLobbyDom({ includeGauntlet: true });
    try {
      // 1. Mid-operation Save/Load bit-for-bit parity (2P Co-op)
      const seed = 21377;
      const simA = makeGauntletSim({
        operationId: 'gauntlet_blackout',
        loadout: 'combined_arms',
        difficulty: 'hard',
        players: 2,
        seed,
      });
      stepTicks(simA, 40);
      // Claim first checkpoint cleanly if present
      const cp0 = simA.tacticalGauntlet?.checkpoints[0];
      if (cp0) {
        cp0.reached = true;
        cp0.reachedAtSec = simA.time;
        cp0.reachedByTeam = 0;
      }
      const hashBeforeSave = checkpointHash(simA);
      const savedSim = simA.serializeState();

      const mapRestore = generateMap('gauntlet_blackout', seed, { players: 2 });
      const simRestored = new Simulation(asSimMap(mapRestore), {
        enableAI: false,
        seed,
        dayNightEnabled: false,
        weatherEnabled: false,
        gameMode: 'tactical_gauntlet',
        gauntletConfig: normalizeGauntletConfig({
          operationId: 'gauntlet_blackout',
          loadout: 'combined_arms',
          difficulty: 'hard',
        }),
        slots: makeGauntletSlots(2),
      });
      simRestored.restoreState(savedSim);
      assert.equal(checkpointHash(simRestored), hashBeforeSave, 'Save/Load produces identical checkpoint hash');
      assert.equal(
        getGauntletHudViewState(asHudSim(simRestored), 0).checkpoints[0]?.reached,
        getGauntletHudViewState(asHudSim(simA), 0).checkpoints[0]?.reached
      );

      // 2. Replay v2 recording, objective_complete/checkpoint_claimed events, ObserverHud & seek determinism
      const replayMgr = new ReplayManager();
      const tracker = new ReplayEventTracker();
      const rSim = makeGauntletSim({ operationId: 'gauntlet_blackout', players: 1, seed: 21388 });
      replayMgr.startRecording({
        simVersion: REPLAY_SIM_VERSION,
        mapId: 'gauntlet_blackout',
        seed: 21388,
        mapgenVersion: rSim.map.mapgenVersion,
        gameMode: 'tactical_gauntlet',
        gauntletConfig: rSim.gauntletConfig ?? undefined,
        matchConfig: {
          gameMode: 'tactical_gauntlet',
          mapId: 'gauntlet_blackout',
          gauntletConfig: rSim.gauntletConfig ?? undefined,
        },
        teams: buildReplayHeaderTeams(rSim),
        localTeam: 0,
      });
      tracker.reset();
      replayMgr.recordCheckpoint(0, checkpointHash(rSim));
      stepTicks(rSim, 20);
      replayMgr.recordCheckpoint(rSim.tick, checkpointHash(rSim));

      // Verify ReplayEventTracker emits checkpoint_claimed & objective_complete markers
      const evtSim = makeGauntletSim({ operationId: 'gauntlet_blackout', players: 1, seed: 21388 });
      if (evtSim.tacticalGauntlet?.checkpoints[0]) {
        evtSim.tacticalGauntlet.checkpoints[0].reached = true;
        evtSim.tacticalGauntlet.checkpoints[0].reachedAtSec = 1.0;
      }
      if (evtSim.tacticalGauntlet?.objectives[0]) {
        evtSim.tacticalGauntlet.objectives[0].completed = true;
        evtSim.tacticalGauntlet.objectives[0].completedAtSec = 1.5;
      }
      for (const ev of tracker.collect(evtSim)) {
        replayMgr.recordEvent(ev);
      }

      const replayData = replayMgr.stopRecording(rSim.tick, buildReplaySummary(rSim));
      assert.equal(
        (replayData.header.matchConfig?.gauntletConfig as GauntletConfig | undefined)?.operationId,
        'gauntlet_blackout'
      );
      const eventTypes = (replayData.summary?.events ?? []).map((e) => e.type);
      assert.ok(eventTypes.includes('checkpoint_claimed'), 'Replay summary captures checkpoint_claimed');
      assert.ok(eventTypes.includes('objective_complete'), 'Replay summary captures objective_complete');

      // ObserverHud displays TACTICAL GAUNTLET · banner prefix directly from recorded replayData
      const observerHud = new ObserverHud();
      observerHud.showBriefingCard(replayData, { onWatch: () => {}, onLobby: () => {} });
      const modeLine = dom.get('replay-briefing-overlay').querySelector('.replay-briefing-meta');
      assert.ok(modeLine && modeLine.textContent.startsWith('TACTICAL GAUNTLET · '));

      // PlaybackController seeks to tick 0 cleanly and replays without divergence
      const pbSim = makeGauntletSim({ operationId: 'gauntlet_blackout', players: 1, seed: 21388 });
      let mismatchCount = 0;
      const pb = new PlaybackController(replayData, {
        sim: asReplaySim(pbSim),
        autoPlay: false,
        onCheckpointMismatch: () => {
          mismatchCount++;
        },
      });
      pb.seekToTick(20);
      assert.equal(mismatchCount, 0);
      assert.equal(pbSim.tick, 20);
      pb.seekToTick(0);
      assert.equal(mismatchCount, 0);
      assert.equal(pbSim.tick, 0);

      // 3. 2P Co-op P2P NetSession lobby -> launchMatch -> SNAP full snapshot parity
      const { hostNet, guestNet, getGuestLobbyState, getHostMatchStart, getGuestMatchStart } =
        makeFakeRoomNetPair('MALF-G213');

      await hostNet.host('Lead', {
        gameMode: 'tactical_gauntlet',
        mapId: 'gauntlet_cryo_pass',
        gauntletConfig: {
          operationId: 'gauntlet_cryo_pass',
          loadout: 'heavy_breacher',
          difficulty: 'brutal',
        },
        playerCount: 2,
        slots: [
          { slotIndex: 0, type: 'human', faction: 'aurelia', allianceTeam: 1 },
          { slotIndex: 1, type: 'open', faction: 'ironbloom', allianceTeam: 1 },
        ],
      });
      await guestNet.join('MALF-G213', 'Partner');

      const syncedLobby = getGuestLobbyState();
      assert.ok(syncedLobby);
      assert.equal(syncedLobby.gameMode, 'tactical_gauntlet');
      assert.equal(syncedLobby.gauntletConfig?.operationId, 'gauntlet_cryo_pass');
      assert.equal(syncedLobby.gauntletConfig?.loadout, 'heavy_breacher');
      assert.equal(syncedLobby.gauntletConfig?.difficulty, 'brutal');

      hostNet.launchMatch();
      const hStart = getHostMatchStart();
      const gStart = getGuestMatchStart();
      assert.ok(hStart && gStart);
      const launchCfg = hStart.matchConfig as unknown as {
        gameMode?: string;
        mapId?: string;
        slots: Array<{ isHuman?: boolean; allianceTeam?: number }>;
      };
      assert.equal(launchCfg.gameMode, 'tactical_gauntlet');
      assert.equal(launchCfg.mapId, 'gauntlet_cryo_pass');
      assert.equal(launchCfg.slots.length, 3);
      assert.equal(launchCfg.slots[0].isHuman, true);
      assert.equal(launchCfg.slots[0].allianceTeam, 1);
      assert.equal(launchCfg.slots[1].isHuman, true);
      assert.equal(launchCfg.slots[1].allianceTeam, 1);
      assert.equal(launchCfg.slots[2].isHuman, false);
      assert.equal(launchCfg.slots[2].allianceTeam, 2);

      // Full snapshot sync between P0 host sim and P1 co-op guest sim using launched matchConfig
      const mpMap = generateMap('gauntlet_cryo_pass', hStart.mapSeed, { players: 2 });
      const p0Sim = new Simulation(asSimMap(mpMap), {
        ...(hStart.matchConfig as Record<string, unknown>),
        enableAI: false,
        localTeam: 0,
      });
      stepTicks(p0Sim, 25);
      const fullSnap = p0Sim.packNetSnapshot(0);
      const p1Sim = new Simulation(asSimMap(mpMap), {
        ...(gStart.matchConfig as Record<string, unknown>),
        enableAI: false,
        localTeam: 1,
        isNetClient: true,
      });
      p1Sim.applyNetSnapshot(fullSnap, 0);
      assert.ok(p0Sim.tacticalGauntlet && p1Sim.tacticalGauntlet);
      assert.equal(p1Sim.tacticalGauntlet.config.loadout, 'heavy_breacher');
      assert.equal(p1Sim.tacticalGauntlet.config.difficulty, 'brutal');
      assert.equal(p1Sim.tacticalGauntlet.objectives.length, p0Sim.tacticalGauntlet.objectives.length);
      assert.equal(p1Sim.tacticalGauntlet.checkpoints.length, p0Sim.tacticalGauntlet.checkpoints.length);
      assert.ok(
        getGauntletHudViewState(asHudSim(p1Sim), 1).squad.length > 0,
        'Co-op Partner receives split squad slice'
      );
    } finally {
      dom.restore();
    }
  });
});
