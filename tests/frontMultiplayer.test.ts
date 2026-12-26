import { uiSources } from './uiSource.js';
import { describe, test, vi } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { DialogsController } from '../src/ui/dialogs.js';
import {
  FRONT_MP_MODE_FILTERS,
  FRONT_MP_QUICKMATCH_SIZES,
  FrontMultiplayerController,
  computeModeFilterCounts,
  filterOpenLobbiesByMode,
  formatLobbyAge,
  formatOpenLobbyRow,
  normalizeLobbyGameMode,
} from '../src/ui/frontMultiplayer.js';
import {
  buildFrontBriefSection,
  installFrontHarness,
  mountCommandMenu,
  readRepoFile,
  type FrontFakeElement,
} from './uiBatchHelpers.js';

interface CapturedLobbyCfg {
  gameMode?: string;
}

function installMultiplayerHarness() {
  const { byId, reg, skirmishDialog, restore } = installFrontHarness({ elementOpts: { canvasCtx: 'null' } });
  const get = (id: string): FrontFakeElement => byId.get(id)!;
  const mount = (parent: FrontFakeElement, specs: ReadonlyArray<readonly [string, string?]>) => {
    for (const [id, tag] of specs) parent.appendChild(reg(id, tag));
  };
  skirmishDialog.dataset.frontView = 'menu';
  mountCommandMenu(reg);

  const menuChrome = reg('front-menu-top-chrome');
  mount(menuChrome, [['lobby-history-badge'], ['btn-lobby-settings', 'button']]);
  const continueBox = reg('front-continue');
  continueBox.hidden = true;
  mount(continueBox, [
    ['btn-resume-autosave', 'button'],
    ['btn-discard-autosave', 'button'],
  ]);
  const frontMenu = reg('front-menu', 'section');
  frontMenu.append(
    menuChrome,
    continueBox,
    reg('front-mode-list'),
    reg('btn-front-multiplayer', 'button', 'fm-mr'),
    buildFrontBriefSection(reg)
  );

  const mpSdpDrawer = reg('mp-sdp-drawer');
  mpSdpDrawer.hidden = true;
  mount(mpSdpDrawer, [
    ['btn-mp-manual-offer', 'button'],
    ['mp-manual-offer-out', 'textarea'],
    ['btn-mp-manual-accept', 'button'],
    ['mp-manual-offer-in', 'textarea'],
    ['mp-manual-answer-out', 'textarea'],
    ['btn-mp-manual-complete', 'button'],
    ['mp-manual-answer-in', 'textarea'],
  ]);
  const setupMpSdpSlot = reg('setup-mp-sdp-slot');
  setupMpSdpSlot.appendChild(mpSdpDrawer);
  const mpLiveBar = reg('mp-live-bar');
  mpLiveBar.hidden = true;
  const mpBar = reg('mp-bar', 'section');
  mpBar.hidden = true;
  mpBar.append(mpLiveBar, setupMpSdpSlot);
  const setupMpSlot = reg('setup-mp-bar-slot');
  setupMpSlot.appendChild(mpBar);

  const matchSetup = reg('match-setup');
  mount(matchSetup, [
    ['setup-top-chrome'],
    ['btn-setup-back', 'button'],
    ['lobby-subtitle', 'p'],
    ['lobby-mode-tagline', 'p'],
  ]);
  matchSetup.appendChild(setupMpSlot);
  mount(matchSetup, [
    ['btn-guided-skirmish', 'button'],
    ['btn-resume-skirmish', 'button'],
    ['btn-deploy-skirmish', 'button'],
  ]);

  const frontMaps = reg('front-maps', 'section');
  frontMaps.hidden = true;
  mount(frontMaps, [['btn-maps-back', 'button'], ['front-maps-top-chrome']]);

  const openLobbiesPanel = reg('mp-open-lobbies', 'section');
  mount(openLobbiesPanel, [
    ['mp-open-lobbies-count', 'span'],
    ['mp-lobby-mode-filters'],
    ['btn-mp-refresh-lobbies', 'button'],
    ['mp-open-lobbies-list'],
  ]);
  const frontMp = reg('front-multiplayer', 'section');
  frontMp.hidden = true;
  mount(frontMp, [
    ['btn-mp-back', 'button'],
    ['front-mp-top-chrome'],
    ['mp-callsign', 'input'],
    ['mp-qm-size'],
    ['btn-mp-quickmatch', 'button'],
    ['btn-mp-host', 'button'],
    ['mp-room-input', 'input'],
    ['btn-mp-join', 'button'],
    ['btn-mp-sdp-toggle', 'button'],
    ['front-mp-sdp-slot'],
  ]);
  get('mp-callsign').value = 'VANTA-7';
  frontMp.appendChild(openLobbiesPanel);

  skirmishDialog.append(frontMenu, matchSetup, frontMaps, frontMp);

  return { byId, get, restore };
}

describe('Issue #285: Multiplayer view and open lobbies by mode', () => {
  test('index.html, multiplayer.css and dialogs.ts implement #front-multiplayer, remove #mp-offline-card, and gate reduced motion', () => {
    const html = readRepoFile('index.html');
    const hudCss = readRepoFile('styles', 'hud.css');
    const mpCss = readRepoFile('styles', 'hud', 'multiplayer.css');
    const dialogsTs = uiSources('dialogs');

    assert.ok(hudCss.includes("@import './hud/multiplayer.css';"));
    assert.ok(!html.includes('id="mp-offline-card"'), '#mp-offline-card removed from index.html');
    assert.ok(!dialogsTs.includes('mpOfflineCard'), 'mpOfflineCard removed from dialogs.ts');
    assert.ok(!html.includes('id="front-mp-bar-slot"'), 'interim #front-mp-bar-slot replaced by #front-multiplayer');

    // Every multiplayer element ID is unique in index.html
    for (const id of [
      'front-multiplayer',
      'btn-mp-back',
      'front-mp-top-chrome',
      'mp-callsign',
      'mp-qm-size',
      'btn-mp-quickmatch',
      'btn-mp-host',
      'mp-room-input',
      'btn-mp-join',
      'btn-mp-sdp-toggle',
      'front-mp-sdp-slot',
      'mp-open-lobbies',
      'mp-open-lobbies-count',
      'mp-lobby-mode-filters',
      'btn-mp-refresh-lobbies',
      'mp-open-lobbies-list',
      'mp-bar',
      'mp-live-bar',
      'setup-mp-sdp-slot',
      'mp-sdp-drawer',
    ]) {
      assert.equal(html.match(new RegExp(`id="${id}"`, 'g'))?.length, 1, `exactly one #${id}`);
    }

    // Left and right panels are inside #front-multiplayer and #mp-bar remains in #setup-mp-bar-slot
    const setupStart = html.indexOf('id="match-setup"');
    const mpStart = html.indexOf('id="front-multiplayer"');
    assert.ok(setupStart > 0 && mpStart > setupStart);
    assert.ok(html.indexOf('id="mp-bar"') > setupStart && html.indexOf('id="mp-bar"') < mpStart);
    assert.ok(html.indexOf('id="mp-open-lobbies"') > mpStart);
    assert.ok(html.indexOf('id="mp-callsign"') > mpStart);

    // Reduced-motion gate in multiplayer.css
    const rmHead = '@media (prefers-reduced-motion: reduce) {';
    const rmStart = mpCss.indexOf(rmHead);
    assert.ok(rmStart >= 0, 'multiplayer.css defines prefers-reduced-motion block');
    assert.match(mpCss.slice(rmStart), /:where\(:root:not\(\[data-reduced-motion='false'\]\)\)/);
  });

  test('Mode normalization, filtering, chip counts, and age formatting default missing rooms to Skirmish', () => {
    assert.equal(normalizeLobbyGameMode(undefined), 'skirmish');
    assert.equal(normalizeLobbyGameMode(''), 'skirmish');
    assert.equal(normalizeLobbyGameMode('unknown_mode'), 'skirmish');
    assert.equal(normalizeLobbyGameMode('monolith_siege'), 'monolith_siege');

    const rooms = [
      { code: 'MALF-A111', hostName: 'Alpha', mapId: 'rustbasin', players: 1, maxPlayers: 2 }, // no gameMode -> skirmish
      {
        code: 'MALF-B222',
        hostName: 'Bravo',
        gameMode: 'siege_protocol',
        mapId: 'bastion_caldera',
        players: 2,
        maxPlayers: 4,
      },
      {
        code: 'MALF-C333',
        hostName: 'Charlie',
        gameMode: 'monolith_siege',
        mapId: 'monolith_citadel',
        players: 3,
        maxPlayers: 4,
      },
      {
        code: 'MALF-D444',
        hostName: 'Delta',
        gameMode: 'skirmish',
        mapId: 'six_sector_ring',
        players: 4,
        maxPlayers: 6,
      },
    ];

    assert.equal(filterOpenLobbiesByMode(rooms, 'all').length, 4);
    assert.deepEqual(
      filterOpenLobbiesByMode(rooms, 'skirmish').map((r) => r.code),
      ['MALF-A111', 'MALF-D444']
    );
    assert.deepEqual(
      filterOpenLobbiesByMode(rooms, 'siege_protocol').map((r) => r.code),
      ['MALF-B222']
    );
    assert.deepEqual(filterOpenLobbiesByMode(rooms, 'tactical_gauntlet'), []);

    const counts = computeModeFilterCounts(rooms);
    assert.equal(counts.all, 4);
    assert.equal(counts.skirmish, 2);
    assert.equal(counts.siege_protocol, 1);
    assert.equal(counts.monolith_siege, 1);
    assert.equal(counts.superweapon_race, 0);

    const now = 1_700_000_000_000;
    assert.equal(formatLobbyAge({ ageSec: 25 }, now), '<1M');
    assert.equal(formatLobbyAge({ createdAt: now - 185_000 }, now), '3M');
    assert.equal(formatLobbyAge({ createdAt: now - 7_200_000 }, now), '2H');
    assert.equal(formatLobbyAge({}, now), '—');

    const row = formatOpenLobbyRow(
      {
        code: 'MALF-A111',
        hostName: 'Alpha',
        mapId: 'rustbasin',
        players: 1,
        maxPlayers: 2,
        createdAt: now - 120_000,
      },
      now
    );
    assert.equal(row.mode, 'skirmish');
    assert.equal(row.modeName, 'Skirmish');
    assert.equal(row.mapName, 'Rustbasin Gulch');
    assert.equal(row.slotsText, '1/2');
    assert.equal(row.fillPct, 50);
    assert.equal(row.ageText, '2M');
  });

  test('FrontMultiplayerController renders size controls, 7 mode chips, filters rooms, and wires actions', async () => {
    const dom = installMultiplayerHarness();
    try {
      const actions: Array<Record<string, unknown>> = [];
      const mp = new FrontMultiplayerController({
        onBack: () => {
          actions.push({ type: 'back' });
        },
        onQuickMatch: async (callsign, desiredPlayers) => {
          actions.push({ type: 'qm', callsign, desiredPlayers });
        },
        onHostPrivate: (callsign) => {
          actions.push({ type: 'host', callsign });
        },
        onJoinByCode: (code, callsign) => {
          actions.push({ type: 'join', code, callsign });
        },
        onRefreshLobbies: () => {
          actions.push({ type: 'refresh' });
        },
        onToggleManualLink: () => {
          actions.push({ type: 'sdp' });
        },
      });

      // Quick match size segmented buttons
      const sizeButtons = dom.get('mp-qm-size').querySelectorAll('[data-qm-size]');
      assert.equal(sizeButtons.length, FRONT_MP_QUICKMATCH_SIZES.length);
      assert.equal(mp.getQuickMatchSize(), 0);
      sizeButtons.find((b) => b.dataset.qmSize === '4')?.click();
      assert.equal(mp.getQuickMatchSize(), 4);
      assert.equal(sizeButtons.find((b) => b.dataset.qmSize === '4')?.getAttribute('aria-pressed'), 'true');
      assert.equal(sizeButtons.find((b) => b.dataset.qmSize === '0')?.getAttribute('aria-pressed'), 'false');

      dom.get('btn-mp-quickmatch').click();
      await Promise.resolve();
      assert.deepEqual(actions.pop(), { type: 'qm', callsign: 'VANTA-7', desiredPlayers: 4 });

      dom.get('btn-mp-host').click();
      assert.deepEqual(actions.pop(), { type: 'host', callsign: 'VANTA-7' });

      dom.get('mp-room-input').value = ' malf-8842 ';
      dom.get('btn-mp-join').click();
      assert.deepEqual(actions.pop(), { type: 'join', code: 'MALF-8842', callsign: 'VANTA-7' });

      dom.get('btn-mp-refresh-lobbies').click();
      assert.deepEqual(actions.pop(), { type: 'refresh' });

      dom.get('btn-mp-sdp-toggle').click();
      assert.deepEqual(actions.pop(), { type: 'sdp' });

      // Mode filter chips (ALL + 6 modes)
      const chips = dom.get('mp-lobby-mode-filters').querySelectorAll('[data-mode-filter]');
      assert.equal(chips.length, FRONT_MP_MODE_FILTERS.length);
      assert.equal(chips.length, 7);

      const now = 1_700_000_000_000;
      mp.renderOpenLobbies(
        [
          {
            code: 'MALF-SK01',
            hostName: 'Kestrel',
            mapId: 'six_sector_ring',
            players: 4,
            maxPlayers: 6,
            createdAt: now - 60_000,
          },
          {
            code: 'MALF-SG02',
            hostName: 'Halcyon',
            gameMode: 'siege_protocol',
            mapId: 'bastion_caldera',
            players: 2,
            maxPlayers: 4,
            createdAt: now - 180_000,
          },
          {
            code: 'MALF-DM03',
            hostName: 'Orbweaver',
            gameMode: 'superweapon_race',
            mapId: 'neon_undercity',
            players: 1,
            maxPlayers: 4,
            createdAt: now - 20_000,
          },
        ],
        { nowMs: now }
      );

      assert.equal(dom.get('mp-open-lobbies-count').textContent, '3');
      assert.equal(dom.get('mp-open-lobbies-list').children.length, 3);

      // Filter by Skirmish -> includes legacy room missing gameMode
      chips.find((c) => c.dataset.modeFilter === 'skirmish')?.click();
      assert.equal(dom.get('mp-open-lobbies-list').children.length, 1);
      assert.equal(dom.get('mp-open-lobbies-list').children[0].dataset.roomCode, 'MALF-SK01');
      // Join button inside the filtered row
      const joinRowBtn = dom.get('mp-open-lobbies-list').children[0].querySelector('.mp-row-join');
      joinRowBtn?.click();
      assert.deepEqual(actions.pop(), { type: 'join', code: 'MALF-SK01', callsign: 'VANTA-7' });

      // Filter by Nomadic -> empty state message
      chips.find((c) => c.dataset.modeFilter === 'nomadic_mcv')?.click();
      assert.equal(dom.get('mp-open-lobbies-list').children.length, 1);
      assert.equal(dom.get('mp-open-lobbies-list').children[0].textContent, 'NO OPEN LOBBIES FOR THIS MODE');

      // Escape & Back
      dom.get('front-multiplayer').dispatchEvent({ type: 'keydown', key: 'Escape' });
      assert.deepEqual(actions.pop(), { type: 'back' });
      dom.get('btn-mp-back').click();
      assert.deepEqual(actions.pop(), { type: 'back' });
    } finally {
      dom.restore();
    }
  });

  test('DialogsController integrates #front-multiplayer: uses chosen mode, shares #mp-sdp-drawer, handles Escape, and hides #mp-bar offline', async () => {
    const dom = installMultiplayerHarness();
    try {
      const quickMatches: Array<{ callsign: string; desiredPlayers: number; lobbyCfg: CapturedLobbyCfg }> = [];
      const hosts: Array<{ callsign: string; lobbyCfg: CapturedLobbyCfg }> = [];
      const joins: Array<{ code: string; callsign: string }> = [];
      let refreshes = 0;

      const dialogs = new DialogsController({
        onQuickMatch: (callsign, desiredPlayers, lobbyCfg) => {
          quickMatches.push({ callsign, desiredPlayers, lobbyCfg: lobbyCfg as CapturedLobbyCfg });
        },
        onHostMultiplayer: (callsign, lobbyCfg) => {
          hosts.push({ callsign, lobbyCfg: lobbyCfg as CapturedLobbyCfg });
        },
        onJoinMultiplayer: (code, callsign) => {
          joins.push({ code, callsign });
        },
        onRefreshOpenLobbies: () => {
          refreshes++;
        },
      });

      dialogs.openSkirmish({ isPauseMenu: false, currentlyPaused: true });

      // Default mode is Skirmish -> open Multiplayer -> Quick Match & Host use Skirmish
      dom.get('btn-front-multiplayer').click();
      assert.equal(dialogs.frontViewHost.currentView, 'multiplayer');
      assert.equal(dom.get('front-multiplayer').hidden, false);
      assert.equal(dom.get('mp-bar').hidden, true);
      assert.equal(dom.get('mp-sdp-drawer').parentNode, dom.get('front-mp-sdp-slot'));
      assert.ok(refreshes >= 1, 'opening multiplayer refreshes open lobbies');

      dom.get('btn-mp-quickmatch').click();
      await new Promise((r) => setTimeout(r, 0));
      assert.equal(quickMatches[0].lobbyCfg.gameMode, 'skirmish');

      // Open Manual Link drawer in multiplayer view, then switch to setup -> same element moves cleanly
      dom.get('btn-mp-sdp-toggle').click();
      assert.equal(dom.get('mp-sdp-drawer').hidden, false);
      assert.equal(dom.get('btn-mp-sdp-toggle').getAttribute('aria-expanded'), 'true');

      // Escape preserves the multiplayer view. Back returns to Main Menu.
      dom.get('skirmish-dialog').dispatchEvent({ type: 'keydown', key: 'Escape' });
      assert.equal(dialogs.skirmishDialog?.open, true);
      assert.equal(dom.get('command-menu-dialog').open, true);
      assert.equal(dialogs.frontViewHost.currentView, 'multiplayer');
      dom.get('btn-cmd-resume').click();
      assert.equal(dom.get('command-menu-dialog').open, false);
      assert.equal(dom.get('front-multiplayer').hidden, false);
      dom.get('btn-mp-back').click();
      assert.equal(dialogs.frontViewHost.currentView, 'menu');
      assert.equal(dialogs._lobbyMode, 'solo');

      // Choose Siege Protocol on main menu -> back to menu -> Multiplayer -> Quick Match & Host use Siege Protocol
      const siegeRow = dom.get('front-mode-list').children.find((b) => b.dataset.frontMode === 'siege_protocol')!;
      siegeRow.click();
      assert.equal(dialogs.frontViewHost.currentView, 'setup');
      dom.get('btn-setup-back').click();
      dom.get('btn-front-multiplayer').click();

      dom.get('mp-qm-size').querySelector('[data-qm-size="3"]')?.click();
      dom.get('btn-mp-quickmatch').click();
      await new Promise((r) => setTimeout(r, 0));
      assert.equal(quickMatches[1].desiredPlayers, 3);
      assert.equal(quickMatches[1].lobbyCfg.gameMode, 'siege_protocol');

      dom.get('btn-mp-host').click();
      assert.equal(hosts[0].lobbyCfg.gameMode, 'siege_protocol');

      // Joining/hosting enters setup with #mp-bar + #mp-live-bar visible and #mp-sdp-drawer moved to #setup-mp-sdp-slot
      dialogs.syncMultiplayerState({
        role: 'host',
        roomCode: 'MALF-9988',
        gameMode: 'siege_protocol',
        slots: [
          { slotIndex: 0, type: 'human', name: 'VANTA-7', faction: 'ironbloom', allianceTeam: 1, colorIndex: 0 },
          { slotIndex: 1, type: 'open', faction: 'glassbone', allianceTeam: 1, colorIndex: 1 },
        ],
      });
      assert.equal(dialogs.frontViewHost.currentView, 'setup');
      assert.equal(dom.get('mp-bar').hidden, false);
      assert.equal(dom.get('mp-live-bar').hidden, false);
      assert.equal(dom.get('mp-sdp-drawer').parentNode, dom.get('setup-mp-sdp-slot'));

      // Leaving room returns to multiplayer view and hides #mp-bar again
      dialogs.syncMultiplayerState({ role: 'offline', roomCode: '', slots: [] });
      assert.equal(dialogs.frontViewHost.currentView, 'multiplayer');
      assert.equal(dom.get('mp-bar').hidden, true);
      assert.equal(dom.get('mp-sdp-drawer').parentNode, dom.get('front-mp-sdp-slot'));
    } finally {
      dom.restore();
    }
  });

  test('Open lobby polling stops while the tab is hidden and refreshes at once on return', () => {
    const dom = installMultiplayerHarness();
    vi.useFakeTimers();
    try {
      let refreshes = 0;
      const dialogs = new DialogsController({ onRefreshOpenLobbies: () => refreshes++ });
      const doc = document as unknown as { hidden: boolean; dispatchEvent: (type: string) => void };
      const setHidden = (hidden: boolean) => {
        doc.hidden = hidden;
        doc.dispatchEvent('visibilitychange');
      };

      dialogs.openSkirmish({ isPauseMenu: false, currentlyPaused: true });
      dom.get('btn-front-multiplayer').click();
      refreshes = 0;
      vi.advanceTimersByTime(12_000);
      assert.equal(refreshes, 2);

      setHidden(true);
      vi.advanceTimersByTime(60_000);
      assert.equal(refreshes, 2);

      setHidden(false);
      assert.equal(refreshes, 3);
      vi.advanceTimersByTime(6000);
      assert.equal(refreshes, 4);

      // Away from the multiplayer view, returning to the tab asks for nothing
      dom.get('btn-mp-back').click();
      setHidden(true);
      setHidden(false);
      vi.advanceTimersByTime(12_000);
      assert.equal(refreshes, 4);
    } finally {
      vi.useRealTimers();
      dom.restore();
    }
  });
});
