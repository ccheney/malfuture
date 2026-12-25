import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vite-plus/test';
import { SIEGE_PROTOCOL_CONFIG, SURVIVAL_MAPS, getMapsForMode } from '../src/game/config.js';
import { generateMap } from '../src/game/mapGen.js';
import { keepMap, keptMap } from '../src/game/matchMap.js';
import { Simulation, type SimulationOptions } from '../src/game/simulation.js';
import type { SiegeConfig } from '../src/game/types.js';
import { BootSplashController } from '../src/ui/bootSplash.js';
import {
  DialogsController,
  clearSiegeBestMemoryFallback,
  loadSiegePersonalBests,
  recordSiegePersonalBest,
} from '../src/ui/dialogs.js';
import { formatSiegeBestBadge, getSiegePersonalBest, makeSiegeBestKey } from '../src/ui/matchHistory.js';
import { captureSkirmishSetup, normalizeSkirmishSetup, skirmishSetupToOptions } from '../src/ui/skirmishSetupStore.js';
import { drawWorldGraphDiagram, extractWorldGraphDiagramData } from '../src/ui/worldGraphDiagram.js';
import {
  asSimMap,
  createRecordingCanvasCtx,
  getWaveSurvival,
  installModeLobbyDom,
  makeTwoPlayerHumanMpSlots,
} from './modeBatchHelpers.js';
import { createFakeElement } from './testDom.js';

describe('Issue #186: Siege Protocol lobby, co-op roster & survival map cards', () => {
  beforeEach(() => {
    clearSiegeBestMemoryFallback();
  });

  it('toggles between Skirmish (default uncluttered) and Siege Protocol with isolated settings & mutators', () => {
    const dom = installModeLobbyDom({ includeSiege: true });
    try {
      const ctrl = new DialogsController();
      const mutHost = dom.get('lobby-mutators-host');
      const mutItem = (name: string) => mutHost.querySelector(`[data-mutator="${name}"]`)?.closest('.mutator-item');

      const assertSkirmishLobbyVisible = () => {
        expect(ctrl.lobbyState.gameMode).toBe('skirmish');
        expect(dom.get('lobby-siege-panel').hidden).toBe(true);
        expect(dom.get('tab-map-survival').hidden).toBe(true);
        for (const key of ['diplomacy', 'sacredVictory', 'relicVictory']) {
          expect(mutItem(key)?.hidden).toBe(false);
        }
      };

      // Default is Skirmish: Siege panel & survival map tab remain hidden, all mutators visible
      assertSkirmishLobbyVisible();
      expect(dom.get('lobby-siege-include-wrap').hidden).toBe(true);

      // Switch to Siege Protocol: defaults to 3 signature maps, hides Skirmish-only rules
      dom.get('btn-gamemode-siege').click();
      expect(ctrl.lobbyState.gameMode).toBe('siege_protocol');
      expect(dom.get('lobby-siege-panel').hidden).toBe(false);
      expect(dom.get('lobby-siege-include-wrap').hidden).toBe(false);
      expect(dom.get('tab-map-survival').hidden).toBe(false);
      expect(ctrl.lobbyState.category).toBe('survival');
      expect(ctrl.lobbyState.mapId).toBe(SURVIVAL_MAPS[0].id);

      expect(mutItem('diplomacy')?.hidden).toBe(true);
      expect(mutItem('sacredVictory')?.hidden).toBe(true);
      expect(mutItem('relicVictory')?.hidden).toBe(true);
      expect(mutItem('disasters')?.hidden).toBe(false);
      expect(mutItem('caches')?.hidden).toBe(false);
      expect(mutItem('relics')?.hidden).toBe(false);
      expect(mutItem('bridges')?.hidden).toBe(false);
      expect(mutItem('sceneRules')?.hidden).toBe(false);

      const optsEndless = ctrl.getSkirmishOptions() as { mutators: Record<string, unknown> };
      expect(optsEndless.mutators.diplomacy).toBe(false);
      expect(optsEndless.mutators.sacredVictory).toBe(false);
      expect(optsEndless.mutators.relicVictory).toBe(false);

      // Variant Holdout 15 shows Relic Ascendance Win while keeping Endless hidden
      dom.get('siege-variant-group').querySelector('[data-siege-variant="holdout_15"]')?.click();
      expect(ctrl.lobbyState.siegeConfig?.variant).toBe('holdout_15');
      expect(mutItem('relicVictory')?.hidden).toBe(false);
      expect((ctrl.getSkirmishOptions() as { mutators: Record<string, unknown> }).mutators.relicVictory).toBe(true);

      // Difficulty + Defeat Rule toggles update siegeConfig
      dom.get('siege-difficulty-group').querySelector('[data-siege-difficulty="nightmare"]')?.click();
      dom.get('siege-defeat-group').querySelector('[data-siege-defeat="all_buildings"]')?.click();
      expect(ctrl.lobbyState.siegeConfig).toEqual({
        variant: 'holdout_15',
        difficulty: 'nightmare',
        defeatRule: 'all_buildings',
      });

      // Returning to Skirmish cleanly restores Skirmish-only rules & map tab
      dom.get('btn-gamemode-skirmish').click();
      assertSkirmishLobbyVisible();
      expect((ctrl.getSkirmishOptions() as { mutators: Record<string, unknown> }).mutators.diplomacy).toBe(true);
    } finally {
      dom.restore();
    }
  });

  it('shows only the 3 signature survival maps by default and reveals Skirmish tabs on Include Skirmish Maps', () => {
    const dom = installModeLobbyDom({ includeSiege: true });
    try {
      const ctrl = new DialogsController();
      ctrl._selectGameMode('siege_protocol');

      const sigIds = getMapsForMode('siege_protocol').map((m) => m.id);
      expect(sigIds).toEqual(['bastion_caldera', 'spire_causeway', 'deadlock_precinct']);

      const renderedIds = dom.get('lobby-map-cards').children.map((c) => c.dataset.mapId);
      expect(renderedIds).toEqual(sigIds);
      expect(dom.get('tab-map-2p').hidden).toBe(true);
      expect(dom.get('tab-map-3p').hidden).toBe(true);
      expect(dom.get('tab-map-4p').hidden).toBe(true);
      expect(dom.get('tab-map-6p').hidden).toBe(true);
      expect(dom.get('tab-map-procedural').hidden).toBe(true);

      // Toggle Include Skirmish Maps on: 2P/3P/4P/proc appear, 6P stays hidden (Siege 1-4P cap)
      ctrl._setIncludeSkirmishMaps(true);
      expect(dom.get('tab-map-2p').hidden).toBe(false);
      expect(dom.get('tab-map-3p').hidden).toBe(false);
      expect(dom.get('tab-map-4p').hidden).toBe(false);
      expect(dom.get('tab-map-6p').hidden).toBe(true);
      expect(dom.get('tab-map-procedural').hidden).toBe(false);

      // Check _buildCardGraph uses graphOnly caching without keeping whole maps (#227)
      for (const filler of ['a', 'b', 'c', 'd']) keepMap(filler, {} as never);
      const graph = ctrl._buildCardGraph('bastion_caldera', 'volcanic');
      expect(graph).toBeTruthy();
      expect(graph?.data.breachPortals?.length).toBeGreaterThanOrEqual(3);
      for (const filler of ['a', 'b', 'c', 'd']) expect(keptMap(filler)).toBeTruthy();

      // Unchecking Include Skirmish Maps returns to Survival tab cleanly
      ctrl._selectMapCategory('2');
      ctrl._setIncludeSkirmishMaps(false);
      expect(ctrl.lobbyState.category).toBe('survival');
      expect(sigIds).toContain(ctrl.lobbyState.mapId);
    } finally {
      dom.restore();
    }
  });

  it('renders Breach Portal markers on worldGraphDiagram and BootSplashController loading screen', () => {
    const survivalMap = generateMap('bastion_caldera', 4242, {
      players: 2,
      graphOnly: true,
    });
    const skirmishMap = generateMap('rustbasin', 4242, {
      players: 2,
      graphOnly: true,
    });

    const diagSurvival = extractWorldGraphDiagramData(
      survivalMap as unknown as Parameters<typeof extractWorldGraphDiagramData>[0]
    );
    assert.ok(diagSurvival);
    expect(diagSurvival.breachPortals?.length).toBeGreaterThanOrEqual(3);

    const { ctx: ctxSurvival } = createRecordingCanvasCtx();
    const statsSurvival = drawWorldGraphDiagram(ctxSurvival, diagSurvival, {
      width: 240,
      height: 160,
      showPortals: true,
    } as Parameters<typeof drawWorldGraphDiagram>[2]);
    expect(statsSurvival.portalsDrawn).toBeGreaterThanOrEqual(3);

    const { ctx: ctxSkirmish } = createRecordingCanvasCtx();
    const statsSkirmish = drawWorldGraphDiagram(
      ctxSkirmish,
      skirmishMap as unknown as Parameters<typeof drawWorldGraphDiagram>[1],
      {
        width: 240,
        height: 160,
        showPortals: true,
      } as Parameters<typeof drawWorldGraphDiagram>[2]
    );
    expect(statsSkirmish.portalsDrawn).toBe(0);

    // BootSplash deploy loading screen propagates breachPortals and siege kicker
    const dom = installModeLobbyDom({
      includeSiege: true,
      extraSetup: (h) => {
        const bootEl = h.reg('boot-splash', 'div');
        const metaEl = h.reg('boot-match-meta', 'div');
        const kicker = createFakeElement('div');
        kicker.className = 'boot-match-kicker';
        metaEl.appendChild(kicker);
        bootEl.appendChild(metaEl);
      },
    });
    try {
      const kicker = dom.get('boot-match-meta').querySelector('.boot-match-kicker');
      assert.ok(kicker);
      const boot = new BootSplashController();
      boot.setMatchContext({
        mapId: 'bastion_caldera',
        mapName: 'Bastion Caldera',
        gameMode: 'siege_protocol',
        worldGraph: survivalMap.worldGraph,
        breachPortals: (survivalMap as unknown as { breachPortals?: unknown }).breachPortals,
        mapSize: survivalMap.size,
      } as Parameters<BootSplashController['setMatchContext']>[0]);
      const state = boot.getWorldGraphState();
      expect(state.portals).toBeGreaterThanOrEqual(3);
      expect(kicker.textContent).toContain('SIEGE PROTOCOL');

      const overlayRec = createRecordingCanvasCtx();
      boot.drawWorldGraphOverlay(overlayRec.ctx, 320, 200, state.totalLinks);
      const hasPortalCore = overlayRec.calls.some(
        (c) => c.op === 'fill' && String(c.args[0] ?? '').toLowerCase() === '#ffd166'
      );
      expect(hasPortalCore).toBe(true);
    } finally {
      dom.restore();
    }
  });

  it('enforces 1P-4P co-op defender roster locked to Alliance 1 and propagates gameMode/siegeConfig', () => {
    const dom = installModeLobbyDom({ includeSiege: true });
    try {
      const ctrl = new DialogsController();
      ctrl._selectGameMode('siege_protocol');

      // 1P Solo default in Siege mode, adjustable up to 4P
      ctrl._setSiegeDefenderCount(1);
      expect(ctrl.getSkirmishOptions().slots).toHaveLength(1);
      expect(ctrl.getSkirmishOptions().slots[0].isHuman).toBe(true);
      expect(ctrl.getSkirmishOptions().slots[0].allianceTeam).toBe(1);

      ctrl._setSiegeDefenderCount(4);
      const fourSlots = ctrl.getSkirmishOptions().slots;
      expect(fourSlots).toHaveLength(4);
      for (const s of fourSlots) {
        expect(s.allianceTeam).toBe(1);
      }
      const lockedBadges = dom.get('lobby-roster-list').querySelectorAll('.lobby-ally-lock-pill');
      expect(lockedBadges).toHaveLength(4);

      // Wave Director is auto-reserved & hidden in Simulation without user config
      const opts = ctrl.getSkirmishOptions() as Record<string, unknown>;
      expect(opts.gameMode).toBe('siege_protocol');
      expect(opts.siegeConfig).toEqual(SIEGE_PROTOCOL_CONFIG.defaults);
      const map = generateMap('bastion_caldera', 1337, { players: 4 });
      const sim = new Simulation(asSimMap(map), opts as Partial<SimulationOptions>);
      expect(sim.gameMode).toBe('siege_protocol');
      expect(sim.teams).toHaveLength(5);
      for (let i = 0; i < 4; i++) {
        expect(sim.teams[i].allianceTeam).toBe(1);
        expect(Boolean(sim.teams[i].isWaveDirector)).toBe(false);
      }
      expect(sim.teams[4].isWaveDirector).toBe(true);
      expect(sim.teams[4].allianceTeam).toBe(99);
      expect(getWaveSurvival(sim).getPortals().length).toBeGreaterThanOrEqual(3);

      // Multiplayer host config clamps to <= 4 players, forces Alliance 1, keeps gameMode + siegeConfig
      ctrl.lobbyState.slots[2].allianceTeam = 3;
      ctrl.lobbyState.slots[3].allianceTeam = 4;
      const mpCfg = ctrl._buildMpLobbyConfig() as {
        gameMode?: string;
        siegeConfig?: SiegeConfig;
        slots: Array<{ allianceTeam?: number }>;
      };
      expect(mpCfg.gameMode).toBe('siege_protocol');
      expect(mpCfg.siegeConfig).toEqual(ctrl.lobbyState.siegeConfig);
      expect(mpCfg.slots.length).toBeGreaterThanOrEqual(2);
      expect(mpCfg.slots.length).toBeLessThanOrEqual(4);
      for (const s of mpCfg.slots) {
        expect(s.allianceTeam).toBe(1);
      }

      // Guest syncMultiplayerState receives Siege config and renders locked ALLY T1 badges
      ctrl.syncMultiplayerState({
        roomCode: 'SIEGE1',
        role: 'guest',
        localTeam: 1,
        gameMode: 'siege_protocol',
        siegeConfig: {
          variant: 'holdout_20',
          difficulty: 'brutal',
          defeatRule: 'all_buildings',
        },
        mapId: 'spire_causeway',
        slots: makeTwoPlayerHumanMpSlots({ guestFaction: 'voidcoil', guestAlliance: 1 }),
      });
      expect(ctrl.lobbyState.gameMode).toBe('siege_protocol');
      expect(ctrl.lobbyState.siegeConfig?.variant).toBe('holdout_20');
      expect(dom.get('lobby-roster-list').querySelectorAll('.lobby-ally-lock-pill')).toHaveLength(2);
    } finally {
      dom.restore();
    }
  });

  it('persists Siege personal bests per (mapId, difficulty, variant) and renders compact map card badges', () => {
    const dom = installModeLobbyDom({ includeSiege: true });
    try {
      const storage = dom.storage as unknown as Storage;
      const first = recordSiegePersonalBest(
        {
          mapId: 'bastion_caldera',
          variant: 'endless',
          difficulty: 'hard',
          wavesCleared: 9,
          score: 12450,
          survivalTimeSec: 615,
        },
        storage
      );
      expect(first.isNewBest).toBe(true);
      expect(first.bestWavesCleared).toBe(9);
      expect(first.bestScore).toBe(12450);

      // Different mapId/difficulty/variant has separate record slot
      const loaded = loadSiegePersonalBests(storage);
      expect(
        getSiegePersonalBest(loaded, {
          mapId: 'bastion_caldera',
          variant: 'endless',
          difficulty: 'hard',
        }).bestWavesCleared
      ).toBe(9);
      expect(
        getSiegePersonalBest(loaded, {
          mapId: 'spire_causeway',
          variant: 'endless',
          difficulty: 'hard',
        }).bestWavesCleared
      ).toBe(0);
      expect(
        makeSiegeBestKey({
          mapId: 'bastion_caldera',
          difficulty: 'hard',
          variant: 'endless',
        })
      ).toBe('bastion_caldera:hard:endless');

      const badge = formatSiegeBestBadge(
        getSiegePersonalBest(loaded, {
          mapId: 'bastion_caldera',
          variant: 'endless',
          difficulty: 'hard',
        })
      );
      expect(badge.hasRecord).toBe(true);
      expect(badge.text).toContain('W9');
      expect(badge.text).toContain('12,450');

      // Card badge updates dynamically when difficulty changes in the Siege panel
      const ctrl = new DialogsController();
      ctrl._selectGameMode('siege_protocol');
      dom.get('siege-difficulty-group').querySelector('[data-siege-difficulty="hard"]')?.click();

      const bastionCard = dom.get('lobby-map-cards').children.find((c) => c.dataset.mapId === 'bastion_caldera');
      const recordEl = bastionCard?.querySelector('.lobby-map-record-badge');
      expect(recordEl).toBeTruthy();
      expect(recordEl?.textContent).toContain('W9');
    } finally {
      dom.restore();
    }
  });

  it('round-trips Siege setup in skirmishSetupStore while keeping legacy Skirmish records untouched', () => {
    const legacy = normalizeSkirmishSetup({
      version: 1,
      mapId: 'rustbasin',
      slots: [
        { isHuman: true, faction: 'ironbloom', difficulty: 'normal', allianceTeam: 1 },
        { isHuman: false, faction: 'glassbone', difficulty: 'normal', allianceTeam: 2 },
      ],
    });
    assert.ok(legacy);
    expect(legacy.gameMode).toBeUndefined();
    expect(skirmishSetupToOptions(legacy).gameMode).toBeUndefined();

    const siege = captureSkirmishSetup(
      {
        gameMode: 'siege_protocol',
        siegeConfig: {
          variant: 'holdout_20',
          difficulty: 'brutal',
          defeatRule: 'all_buildings',
        },
        includeSkirmishMaps: true,
        mapId: 'deadlock_precinct',
        procedural: {
          enabled: false,
          players: 2,
          theme: 'megacity',
          resources: 'standard',
          urbanDensity: 'standard',
          waterLevel: 'rivers',
          seed: 99,
          seedText: '99',
        },
        startingCredits: 2800,
        mutators: {
          disasters: true,
          caches: true,
          relics: true,
          diplomacy: false,
          sacredVictory: false,
          relicVictory: false,
          bridges: true,
          sceneRules: true,
        },
        slots: [
          {
            isHuman: true,
            faction: 'verdant',
            difficulty: 'normal',
            allianceTeam: 1,
            colorIndex: 0,
          },
        ],
      },
      1
    );
    const roundTripped = normalizeSkirmishSetup(JSON.parse(JSON.stringify(siege)));
    assert.ok(roundTripped);
    expect(roundTripped.gameMode).toBe('siege_protocol');
    expect(roundTripped.siegeConfig).toEqual({
      variant: 'holdout_20',
      difficulty: 'brutal',
      defeatRule: 'all_buildings',
    });
    expect(roundTripped.includeSkirmishMaps).toBe(true);
    expect(roundTripped.slots).toHaveLength(1);
    const opts = skirmishSetupToOptions(roundTripped);
    expect(opts.gameMode).toBe('siege_protocol');
    expect((opts.siegeConfig as SiegeConfig | undefined)?.variant).toBe('holdout_20');
  });

  it('wires Siege launch and endgame personal-best mapId cleanly in src/main.ts', () => {
    const mainSrc = readFileSync(join(process.cwd(), 'src/main.ts'), 'utf8');
    expect(mainSrc).toContain('SURVIVAL_MAP_BY_ID');
    expect(mainSrc).toContain('normalizeSiegeConfig');
    expect(mainSrc).toContain('opts.slots.length >= 1');
    expect(mainSrc).toContain("finishedSim.map?.id || currentMatchOpts.mapId || 'bastion_caldera'");
  });
});
