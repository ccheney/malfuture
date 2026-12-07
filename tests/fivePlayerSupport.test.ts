import { describe, test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import {
  MAP_CATALOG,
  MAPS,
  PROCEDURAL_OPTIONS,
  getMapsForMode,
  getSelectableMapPlayerCounts,
} from '../src/game/config.js';
import type { MapId, MapTheme, NaturalSetId, SignTone } from '../src/game/types.js';
import { DialogsController } from '../src/ui/dialogs.js';
import { getMapSupportedPlayerCounts } from '../src/ui/frontCommanders.js';
import {
  computeBiomeFilterOptions,
  computePlayerFilterOptions,
  formatMapPlayerBadge,
  getModeMapPool,
  mapMatchesPlayerFilter,
} from '../src/ui/frontMapBrowser.js';
import {
  PROCEDURAL_PLAYER_COUNTS,
  captureSkirmishSetup,
  normalizeSkirmishSetup,
  parseSkirmishSetup,
  serializeSkirmishSetup,
  skirmishSetupToOptions,
} from '../src/ui/skirmishSetupStore.js';
import { createDirectHostGuestLobby } from './simBatchHelpers.js';
import { buildModeToggleNav, installFrontHarness, type FrontFakeElement } from './uiBatchHelpers.js';

function installLobbyHarness() {
  const { byId, reg, skirmishDialog, restore } = installFrontHarness({
    elementOpts: { width: 240, height: 240, canvasCtx: 'null' },
  });
  const elements: ReadonlyArray<readonly [string, string, string?]> = [
    ['lobby-roster-count', 'span', 'lb fc-roster-line'],
    ['lobby-map-player-counts', 'div', 'seg fc-hdr-seg'],
    ['lobby-team-presets', 'div', 'seg fc-hdr-seg'],
    ['lobby-roster-list', 'div', 'fc-roster'],
    ['lobby-summary-pill', 'div'],
  ];
  const setupRoot = reg('match-setup', 'div');
  setupRoot.appendChild(buildModeToggleNav(reg, { navCls: '', btnCls: 'fs-mtab' }));
  for (const [id, tag, cls] of elements) {
    setupRoot.appendChild(reg(id, tag, cls));
  }
  byId.get('lobby-map-player-counts')!.hidden = true;
  skirmishDialog.appendChild(setupRoot);

  return {
    get: (id: string): FrontFakeElement => {
      const el = byId.get(id);
      assert.ok(el, `Missing element #${id}`);
      return el;
    },
    restore,
  };
}

describe('5-Player Support & Helios Commons Type/Catalog Contracts', () => {
  test('core Solarpunk types and MAP_CATALOG registration match contract', () => {
    // Compile-time + runtime checks for Solarpunk contracts in src/game/types.ts
    const naturalSet: NaturalSetId = 'solarpunk_garden';
    const signTone: SignTone = 'solarpunk';
    const mapId: MapId = 'helios_commons';
    const themeStub: Pick<MapTheme, 'naturalSet' | 'signTone' | 'assetPack'> = {
      naturalSet,
      signTone,
      assetPack: 'solarpunk',
    };
    assert.equal(themeStub.naturalSet, 'solarpunk_garden');
    assert.equal(themeStub.signTone, 'solarpunk');
    assert.equal(themeStub.assetPack, 'solarpunk');

    const heliosIdx = MAP_CATALOG.findIndex((m) => m.id === mapId);
    const procIdx = MAP_CATALOG.findIndex((m) => m.id === 'procedural');
    assert.ok(heliosIdx >= 0, 'helios_commons is present in MAP_CATALOG');
    assert.ok(procIdx > heliosIdx, 'helios_commons appears before procedural in MAP_CATALOG');

    const meta = MAPS.helios_commons;
    assert.ok(meta, 'MAPS includes helios_commons');
    assert.equal(meta.name, 'Helios Commons');
    assert.equal(meta.players, 4);
    assert.deepEqual(meta.supportedPlayers, [2, 3, 4, 5, 6]);
    assert.equal(meta.theme, 'solarpunk');
    assert.equal(meta.tag, 'Solarpunk 2–6P');
    assert.equal(meta.layout, 'radial_terrace');
    assert.ok(
      getMapsForMode('skirmish').some((m) => m.id === 'helios_commons'),
      'getMapsForMode("skirmish") includes helios_commons'
    );

    // Multi-player-count selector gating leaves all existing fixed/expansion/wave2 maps unchanged
    assert.deepEqual(getSelectableMapPlayerCounts('helios_commons'), [2, 3, 4, 5, 6]);
    assert.deepEqual(getSelectableMapPlayerCounts('caravan_wastes'), [2, 4, 5, 6]);
    assert.deepEqual(getSelectableMapPlayerCounts('monolith_citadel'), [2, 3, 4]);
    assert.equal(getSelectableMapPlayerCounts('rustbasin'), null);
    assert.equal(getSelectableMapPlayerCounts('six_sector_ring'), null);
    assert.equal(getSelectableMapPlayerCounts('maglev_ringline'), null);
    assert.equal(getSelectableMapPlayerCounts('sunken_harbor'), null);
    assert.equal(getSelectableMapPlayerCounts('procedural'), null);
  });

  test('frontMapBrowser surfaces 5P filter chip, 2-6P badge, and matches helios_commons across 2/3/4/5/6P without altering existing maps', () => {
    const skirmishPool = getModeMapPool('skirmish');
    const helios = skirmishPool.presetMaps.find((m) => m.id === 'helios_commons');
    assert.ok(helios, 'helios_commons is in skirmish preset pool');

    // Badge formatting
    assert.equal(formatMapPlayerBadge(helios), '2-6P');
    assert.equal(formatMapPlayerBadge(MAPS.rustbasin), '2P');
    assert.equal(formatMapPlayerBadge(MAPS.maglev_ringline), '4P');
    assert.equal(formatMapPlayerBadge(MAPS.caravan_wastes), '2/4/5/6P');
    assert.equal(formatMapPlayerBadge(MAPS.monolith_citadel), '2-4P');

    // Player filter matching for helios_commons across 2, 3, 4, 5, 6
    for (const p of ['2', '3', '4', '5', '6']) {
      assert.equal(mapMatchesPlayerFilter(helios, p), true, `helios_commons matches ${p}P`);
    }
    assert.equal(mapMatchesPlayerFilter(helios, '1'), false);
    assert.equal(mapMatchesPlayerFilter(MAPS.rustbasin, '5'), false);
    assert.equal(
      mapMatchesPlayerFilter(MAPS.maglev_ringline, '6'),
      false,
      'legacy expansion map keeps fixed 4P filter'
    );

    // Filter chips include 5P and cross-filter cleanly with SOLARPUNK biome
    const playerOpts = computePlayerFilterOptions(skirmishPool.presetMaps, 'all', 'all');
    assert.deepEqual(
      playerOpts.map((o) => o.id),
      ['all', '2', '3', '4', '5', '6']
    );
    const fiveOpt = playerOpts.find((o) => o.id === '5');
    assert.equal(fiveOpt?.label, '5P');
    assert.equal(fiveOpt?.count, 6);

    const biomeOpts = computeBiomeFilterOptions(skirmishPool.presetMaps, '5', 'all');
    const spBiome = biomeOpts.find((o) => o.id === 'solarpunk');
    assert.equal(spBiome?.label, 'SOLARPUNK');
    assert.equal(spBiome?.count, 1);
    assert.equal(biomeOpts[0].count, 6);

    // Commanders column player-count switcher exposes 2-6P on helios_commons only in compatible modes
    assert.deepEqual(getMapSupportedPlayerCounts('helios_commons', 'skirmish', false), [2, 3, 4, 5, 6]);
    assert.deepEqual(getMapSupportedPlayerCounts('helios_commons', 'superweapon_race', false), [2, 3, 4, 5, 6]);
    assert.equal(getMapSupportedPlayerCounts('helios_commons', 'skirmish', true), null);
    assert.equal(getMapSupportedPlayerCounts('helios_commons', 'siege_protocol', false), null);
    assert.equal(getMapSupportedPlayerCounts('helios_commons', 'tactical_gauntlet', false), null);
    assert.equal(getMapSupportedPlayerCounts('maglev_ringline', 'skirmish', false), null);
  });

  test('skirmishSetupStore round-trips 2/3/4/5/6P on helios_commons and procedural maps', () => {
    assert.deepEqual([...PROCEDURAL_PLAYER_COUNTS], [2, 3, 4, 5, 6]);
    assert.deepEqual(PROCEDURAL_OPTIONS.players, [2, 3, 4, 5, 6]);

    for (const count of [2, 3, 4, 5, 6]) {
      const slots = Array.from({ length: count }, (_, idx) => ({
        isHuman: idx === 0,
        faction: idx === 0 ? 'aurelia' : 'ironbloom',
        difficulty: idx === 0 ? undefined : 'hard',
        allianceTeam: idx + 1,
        colorIndex: idx,
      }));
      const captured = captureSkirmishSetup(
        {
          gameMode: 'skirmish',
          mapId: 'helios_commons',
          startingCredits: 3000,
          slots,
        },
        count
      );
      assert.equal(captured.mapId, 'helios_commons');
      assert.equal(captured.players, count);
      assert.equal(captured.slots.length, count);

      const roundTripped = parseSkirmishSetup(serializeSkirmishSetup(captured));
      assert.ok(roundTripped);
      assert.equal(roundTripped.players, count);
      assert.equal(roundTripped.slots.length, count);
      assert.equal(roundTripped.slots[0].faction, 'aurelia');

      const opts = skirmishSetupToOptions(roundTripped);
      assert.equal(opts.mapId, 'helios_commons');
      assert.equal(opts.players, count);
      assert.equal((opts.slots as unknown[]).length, count);
    }

    // Out-of-range count on helios_commons falls back to its default (4)
    const fallback = normalizeSkirmishSetup({
      version: 1,
      mapId: 'helios_commons',
      players: 7,
      slots: [],
    });
    assert.equal(fallback?.players, 4);
    assert.equal(fallback?.slots.length, 4);

    // Existing fixed maps remain locked to their own count even if players: 5 is stored
    const fixedTwo = normalizeSkirmishSetup({
      version: 1,
      mapId: 'rustbasin',
      players: 5,
      slots: [{ faction: 'ironbloom' }, { faction: 'glassbone' }, { faction: 'chitin' }],
    });
    assert.equal(fixedTwo?.players, 2);
    assert.equal(fixedTwo?.slots.length, 2);

    const fixedExp = normalizeSkirmishSetup({
      version: 1,
      mapId: 'maglev_ringline',
      players: 6,
      slots: [],
    });
    assert.equal(fixedExp?.players, 4);

    // Procedural now accepts players: 5 and rejects out-of-range counts (e.g. 7)
    const procFive = normalizeSkirmishSetup({
      version: 1,
      mapId: 'procedural',
      procedural: { players: 5, theme: 'megacity' },
      slots: [],
    });
    assert.equal(procFive?.procedural?.players, 5);
    assert.equal(procFive?.players, 5);

    const procBad = normalizeSkirmishSetup({
      version: 1,
      mapId: 'procedural',
      procedural: { players: 7, theme: 'megacity' },
      slots: [],
    });
    assert.equal(procBad?.procedural?.players, undefined);
  });

  test('DialogsController switches 2-6P cleanly on helios_commons, renders 5P team presets, and keeps other maps locked', () => {
    const dom = installLobbyHarness();
    try {
      const dialogs = new DialogsController();

      // Selecting helios_commons from 5P filter activates 5 players
      dialogs._commitSelectedMap('helios_commons', '5');
      assert.equal(dialogs.lobbyState.mapId, 'helios_commons');
      assert.equal(dialogs.lobbyState.category, '5');
      assert.equal(dialogs._getActivePlayerCount(), 5);
      assert.equal(dom.get('lobby-roster-count').textContent, '5 COMMANDERS');
      assert.equal(dom.get('lobby-roster-list').children.length, 5);
      assert.equal(dom.get('lobby-map-player-counts').hidden, false);
      assert.deepEqual(
        dom.get('lobby-map-player-counts').children.map((b) => b.textContent),
        ['2P', '3P', '4P', '5P', '6P']
      );
      assert.deepEqual(
        dom.get('lobby-team-presets').children.map((b) => b.textContent),
        ['FFA', '3v2']
      );

      // 3v2 preset assigns 3 players to team 1 and 2 players to team 2
      dialogs._applyTeamPreset('3v2', 5);
      assert.deepEqual(
        dialogs.lobbyState.slots.slice(0, 5).map((s) => s.allianceTeam),
        [1, 1, 1, 2, 2]
      );

      // Switching counts 2 -> 3 -> 4 -> 5 -> 6 keeps helios_commons selected
      for (const count of [2, 3, 4, 5, 6]) {
        dialogs._selectMapCategory(String(count));
        assert.equal(dialogs.lobbyState.mapId, 'helios_commons');
        assert.equal(dialogs._getActivePlayerCount(), count);
        assert.equal(dialogs.getSkirmishOptions().slots.length, count);
      }

      // Restore 5P helios_commons from skirmishSetupStore options
      const saved5 = captureSkirmishSetup(dialogs.lobbyState, 5);
      dialogs._commitSelectedMap('rustbasin');
      assert.equal(dialogs._getActivePlayerCount(), 2);
      dialogs.setSkirmishOptions(skirmishSetupToOptions(saved5));
      assert.equal(dialogs.lobbyState.mapId, 'helios_commons');
      assert.equal(dialogs._getActivePlayerCount(), 5);

      // Quick Match 5P targets a 5P-capable map cleanly
      const qm5 = dialogs._buildQuickMatchLobbyConfig(5);
      assert.equal(mapMatchesPlayerFilter(MAPS[qm5.mapId], '5'), true);
      assert.equal(qm5.playerCount, 5);
      assert.equal(qm5.slots.length, 5);

      // Preview spawn fallback for 5P returns 5 distinct radial points
      const pts5 = dialogs._getPreviewSpawnCoords('radial_terrace', 5);
      assert.equal(pts5.length, 5);
      assert.equal(new Set(pts5.map(([x, z]) => `${x.toFixed(3)},${z.toFixed(3)}`)).size, 5);
    } finally {
      dom.restore();
    }
  });

  test('netSync host-guest lobby round-trips 5-player helios_commons room and dialogs sync cleanly', () => {
    const { hostSession, guestSession } = createDirectHostGuestLobby({
      roomCode: 'SOLR-5000',
      lobbyConfig: {
        mapId: 'helios_commons',
        playerCount: 5,
        procedural: { enabled: false, players: 5, theme: 'megacity', seed: 24101 },
      },
    });

    assert.equal(hostSession.lobbyState?.mapId, 'helios_commons');
    assert.equal(hostSession.lobbyState?.slots.length, 5);
    assert.equal(hostSession.lobbyState?.procedural.players, 5);

    assert.equal(guestSession.lobbyState?.mapId, 'helios_commons');
    assert.equal(guestSession.lobbyState?.slots.length, 5);
    assert.equal(guestSession.lobbyState?.procedural.players, 5);

    // Host resizes 5 -> 6 -> 3 -> 5 and updates procedural.players cleanly
    assert.equal(hostSession.updateLobbyConfig({ playerCount: 6, procedural: { enabled: false, players: 6 } }), true);
    assert.equal(guestSession.lobbyState?.slots.length, 6);
    assert.equal(hostSession.updateLobbyConfig({ playerCount: 3, procedural: { enabled: false, players: 3 } }), true);
    assert.equal(guestSession.lobbyState?.slots.length, 3);
    assert.equal(hostSession.updateLobbyConfig({ playerCount: 5, procedural: { enabled: false, players: 5 } }), true);
    assert.equal(guestSession.lobbyState?.slots.length, 5);
    assert.equal(guestSession.lobbyState?.procedural.players, 5);

    // DialogsController syncs 5P multiplayer lobby payload into 5 active seats
    const dom = installLobbyHarness();
    try {
      const dialogs = new DialogsController();
      dialogs.syncMultiplayerState({
        roomCode: 'SOLR-5000',
        role: 'guest',
        localTeam: 1,
        gameMode: 'skirmish',
        mapId: 'helios_commons',
        procedural: guestSession.lobbyState?.procedural,
        slots: guestSession.lobbyState?.slots,
      });
      assert.equal(dialogs.lobbyState.mapId, 'helios_commons');
      assert.equal(dialogs.lobbyState.category, '5');
      assert.equal(dialogs._getActivePlayerCount(), 5);
    } finally {
      dom.restore();
    }
  });
});
