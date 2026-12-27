import { describe, test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import {
  NetSession,
  type HostSlotPatch,
  type LobbyConfigPatch,
  type LobbyInitInput,
  type NetRoomLike,
} from '../src/net/netSync.js';
import { DialogsController } from '../src/ui/dialogs.js';
import { EXPANSION_MUTATOR_DEFAULTS } from '../src/ui/expansionHud.js';
import {
  FRONT_SETUP_MODE_META,
  countActiveMutators,
  formatModeSettingChosenLabel,
  getSetupModeMeta,
} from '../src/ui/frontSetup.js';
import {
  MODE_SETTING_FIELDS,
  describeModeSetting,
  getModeBrief,
  type LobbyGameMode,
} from '../src/ui/lobbyModeBriefs.js';
import {
  buildModeRulePanel,
  buildModeToggleNav,
  installFrontHarness,
  mountCommandMenu,
  readRepoFile,
  type FrontFakeElement,
} from './uiBatchHelpers.js';

function installSetupHarness() {
  const { byId, reg, skirmishDialog, restore } = installFrontHarness({ elementOpts: { canvasCtx: 'null' } });
  const get = (id: string): FrontFakeElement => byId.get(id)!;
  skirmishDialog.dataset.frontView = 'menu';
  mountCommandMenu(reg);

  const frontMenu = reg('front-menu', 'section');
  const menuChrome = reg('front-menu-top-chrome');
  menuChrome.append(reg('lobby-history-badge'), reg('btn-lobby-settings', 'button'));
  frontMenu.append(menuChrome, reg('front-mode-list'), reg('front-brief', 'section'));

  const setupMpSlot = reg('setup-mp-bar-slot');
  const mpBar = reg('mp-bar', 'section');
  mpBar.hidden = true;
  setupMpSlot.appendChild(mpBar);

  const modeBrief = reg('lobby-mode-brief', 'section', 'fs-hdr');
  for (const [id, tag] of [
    ['lobby-subtitle', 'h1'],
    ['lobby-mode-kind', 'span'],
    ['lobby-mode-tagline', 'p'],
    ['lobby-mode-brief-win', 'div'],
    ['lobby-mode-brief-lose', 'div'],
  ] as const) {
    modeBrief.appendChild(reg(id, tag));
  }

  const leftTabs = reg('lobby-left-tabs', 'div', 'fs-rules-tabs', { role: 'tablist' });
  const tabSetup = reg('tab-lobby-setup', 'button', 'lobby-left-tab fs-ptab', {
    role: 'tab',
    'data-left-tab': 'setup',
    'aria-selected': 'true',
  });
  const tabMutators = reg('tab-lobby-mutators', 'button', 'lobby-left-tab fs-ptab', {
    role: 'tab',
    'data-left-tab': 'mutators',
    'aria-selected': 'false',
  });
  tabMutators.appendChild(reg('lobby-mutators-count', 'span', 'nm fs-mut-count'));
  leftTabs.append(tabSetup, tabMutators);

  const setupPane = reg('lobby-setup-pane', 'div', 'fs-rules-pane');
  const siegePanel = buildModeRulePanel(reg, 'lobby-siege-panel', [
    ['siege-variant', ['endless', 'holdout_15', 'holdout_20']],
    ['siege-difficulty', ['standard', 'hard', 'brutal', 'nightmare']],
    ['siege-defeat', ['essential', 'all_buildings']],
  ]);
  const doomsdayPanel = buildModeRulePanel(reg, 'lobby-doomsday-panel', [
    ['doomsday-cap', ['1', '2', 'unlimited']],
    ['doomsday-pace', ['fast', 'overdrive']],
    ['doomsday-wonder', ['120', '150', '240']],
  ]);
  const nomadicPanel = buildModeRulePanel(reg, 'lobby-nomadic-panel', [
    ['nomadic-depletion', ['fast', 'extreme']],
    ['nomadic-sudden-death', ['on', 'off']],
    ['nomadic-cap', ['10', '14', '20']],
  ]);
  const monolithPanel = buildModeRulePanel(reg, 'lobby-monolith-panel', [
    ['monolith-role', ['defender', 'attacker']],
    ['monolith-duration', ['900', '1200', '1500']],
    ['monolith-tier', ['standard', 'fortified']],
  ]);
  const gauntletPanel = buildModeRulePanel(reg, 'lobby-gauntlet-panel', [
    ['gauntlet-operation', ['gauntlet_blackout', 'gauntlet_cryo_pass', 'gauntlet_causeway']],
    ['gauntlet-loadout', ['combined_arms', 'stealth_specops', 'heavy_breacher']],
    ['gauntlet-difficulty', ['standard', 'hard', 'brutal']],
    ['gauntlet-players', ['1', '2']],
  ]);
  const optionsPanel = reg('', 'section', 'lobby-options-panel');
  optionsPanel.appendChild(reg('lobby-credits-val', 'span'));
  const creditsGroup = reg('lobby-credits-group', 'div', 'lobby-seg-group');
  for (const c of ['1000', '1500', '3000', '7500']) {
    creditsGroup.appendChild(reg('', 'button', 'lobby-seg-btn', { 'data-credits': c }));
  }
  optionsPanel.appendChild(creditsGroup);
  setupPane.append(siegePanel, doomsdayPanel, nomadicPanel, monolithPanel, gauntletPanel, optionsPanel);

  const mutatorsPane = reg('lobby-mutators-pane', 'div', 'fs-muts-pane');
  mutatorsPane.hidden = true;
  mutatorsPane.appendChild(reg('lobby-mutators-host', 'div'));

  const matchSetup = reg('match-setup', 'div', 'front-setup');
  matchSetup.hidden = true;
  const btnResume = reg('btn-resume-skirmish', 'button');
  btnResume.hidden = true;
  matchSetup.append(
    reg('btn-setup-back', 'button'),
    buildModeToggleNav(reg, { navCls: 'fs-mtabs', btnCls: 'lobby-mode-btn fs-mtab', includeAriaSelected: true }),
    reg('setup-top-chrome'),
    setupMpSlot,
    modeBrief,
    leftTabs,
    setupPane,
    mutatorsPane,
    reg('lobby-summary-pill', 'div'),
    reg('btn-guided-skirmish', 'button'),
    btnResume,
    reg('btn-deploy-skirmish', 'button')
  );

  const frontMaps = reg('front-maps', 'section');
  frontMaps.hidden = true;
  const frontMp = reg('front-multiplayer', 'section');
  frontMp.hidden = true;
  skirmishDialog.append(frontMenu, matchSetup, frontMaps, frontMp);

  return { byId, get, restore };
}

describe('Issue #282: Match setup frame, mode tabs, header and Rules column', () => {
  test('index.html, hud.css and frontSetup.css implement the full-screen setup frame and non-scrolling Rules column', () => {
    const html = readRepoFile('index.html');
    const hudCss = readRepoFile('styles', 'hud.css');
    const setupCss = readRepoFile('styles', 'hud', 'frontSetup.css');

    assert.match(hudCss, /@import\s+['"]\.\/hud\/frontSetup\.css['"];/);

    // Frame geometry: 64px top bar, 80px header, 372/612/344 columns, 72px footer
    assert.match(
      setupCss,
      /#skirmish-dialog\[data-front-view='setup'\]\s*\{[\s\S]*?width:\s*var\(--ui-vw,\s*100vw\);[\s\S]*?height:\s*var\(--ui-vh,\s*100vh\);/
    );
    assert.match(setupCss, /\.fs-tb\s*\{[\s\S]*?height:\s*calc\(64px \+ var\(--bar-top\)\);/);
    assert.match(setupCss, /\.fs-hdr\s*\{[\s\S]*?height:\s*80px;/);
    assert.match(
      setupCss,
      /\.fs-cols\s*\{[\s\S]*?grid-template-columns:\s*minmax\(0,\s*372fr\)\s+minmax\(0,\s*612fr\)\s+minmax\(0,\s*344fr\);/
    );
    assert.match(setupCss, /\.fs-ft\.lobby-actions\s*\{[\s\S]*?height:\s*72px;/);

    // Rules column panes do not scroll at 1440x900
    assert.match(
      setupCss,
      /\.fs-col-rules #lobby-setup-pane\.fs-rules-pane,\s*\.fs-col-rules #lobby-mutators-pane\.fs-muts-pane\s*\{[\s\S]*?overflow:\s*hidden;/
    );

    // Reduced-motion invariant in frontSetup.css
    const rmHead = '@media (prefers-reduced-motion: reduce) {';
    const rmStart = setupCss.indexOf(rmHead);
    assert.ok(rmStart >= 0, 'frontSetup.css defines prefers-reduced-motion block');
    assert.match(setupCss.slice(rmStart), /:where\(:root:not\(\[data-reduced-motion='false'\]\)\)/);
    assert.match(setupCss, /:root\[data-reduced-motion='true'\]/);

    // HTML structure: mode tabs have <b>Name</b><small>Kind</small>, header holds WIN/LOSE chips, *-hint removed
    assert.ok(html.includes('id="lobby-mode-kind"'));
    assert.ok(html.includes('id="lobby-mutators-count"'));
    assert.ok(html.includes('id="lobby-credits-val"'));
    assert.ok(html.includes('id="skirmish-title"'));
    for (const hintId of [
      'lobby-siege-hint',
      'lobby-doomsday-hint',
      'lobby-nomadic-hint',
      'lobby-monolith-hint',
      'lobby-gauntlet-hint',
    ]) {
      assert.equal(html.includes(hintId), false, `${hintId} removed from index.html`);
    }
    for (const mode of Object.keys(FRONT_SETUP_MODE_META) as LobbyGameMode[]) {
      for (const field of MODE_SETTING_FIELDS[mode]) {
        assert.ok(html.includes(`id="${field}-val"`), `${field} has chosen-value readout in index.html`);
      }
    }
  });

  test('countActiveMutators and getSetupModeMeta reflect mode visibility rules accurately', () => {
    assert.equal(countActiveMutators('skirmish', 'endless', EXPANSION_MUTATOR_DEFAULTS), 9);
    assert.equal(countActiveMutators('siege_protocol', 'endless', EXPANSION_MUTATOR_DEFAULTS), 6);
    assert.equal(countActiveMutators('siege_protocol', 'holdout_15', EXPANSION_MUTATOR_DEFAULTS), 7);
    assert.equal(countActiveMutators('monolith_siege', 'endless', EXPANSION_MUTATOR_DEFAULTS), 5);
    assert.equal(countActiveMutators('tactical_gauntlet', 'endless', EXPANSION_MUTATOR_DEFAULTS), 5);
    assert.equal(
      countActiveMutators('skirmish', 'endless', {
        ...EXPANSION_MUTATOR_DEFAULTS,
        relics: false,
        wonders: false,
        caches: 'off',
        disasters: 'off',
      }),
      4
    );

    assert.equal(getSetupModeMeta('tactical_gauntlet').rulesTabTitle, 'OPERATION');
    assert.equal(formatModeSettingChosenLabel('monolith-duration', '900'), '15M');
  });

  test('HUD scale tracks its slider on load, drag and reset. Escape dismisses only the topmost layer', () => {
    const { reg, restore, skirmishDialog } = installFrontHarness();
    try {
      const settings = reg('settings-dialog', 'dialog');
      const menu = mountCommandMenu(reg);
      const slider = Object.assign(reg('set-hud-scale', 'input'), { min: '75', max: '115', value: '100' });
      const output = reg('val-hud-scale', 'output');
      settings.append(slider, output);
      const changes: number[] = [];
      const dialogs = new DialogsController({
        onSettingsChange: (patch) => {
          if (patch.hudScale != null) changes.push(patch.hudScale);
        },
      });
      dialogs.openSkirmish();
      dialogs.openCommandMenu({ menuOnly: true });
      dialogs.openSettings({ hudScale: 0.9 });
      assert.equal(slider.style.getPropertyValue('--v'), '37.5%');
      for (const [val, expected] of [
        ['75', '0.0%'],
        ['115', '100.0%'],
      ]) {
        slider.value = val;
        slider.dispatchEvent({ type: 'input' });
        assert.equal(slider.style.getPropertyValue('--v'), expected);
        assert.equal(output.textContent, val + '%');
      }
      assert.deepEqual(changes, [0.75, 1.15]);
      dialogs.applySettingsToUI({ hudScale: 1 });
      assert.equal(slider.style.getPropertyValue('--v'), '62.5%');
      document.dispatchEvent({ type: 'keydown', key: 'Escape' } as KeyboardEvent);
      assert.equal(settings.open, false);
      assert.equal(menu.open, true);
      document.dispatchEvent({ type: 'keydown', key: 'Escape' } as KeyboardEvent);
      assert.equal(menu.open, false);
      assert.equal(skirmishDialog.open, true);
    } finally {
      restore();
    }
  });

  test('Mode tabs switch through all 6 modes, preserve per-mode map & settings, update header/Rules, and Escape opens the Command Menu', () => {
    const dom = installSetupHarness();
    try {
      const dialogs = new DialogsController();
      dialogs.openSkirmish({ isPauseMenu: false, view: 'setup' });
      assert.equal(dialogs.frontViewHost.currentView, 'setup');

      // Solo Skirmish: Guided Skirmish visible, 4 win routes in header, tab says MATCH RULES
      assert.equal(dom.get('btn-guided-skirmish').hidden, false);
      assert.equal(dom.get('tab-lobby-setup').textContent, 'MATCH RULES');
      assert.equal(dom.get('lobby-mode-kind').textContent, 'Base Conquest');
      assert.equal(dom.get('lobby-mode-brief-win').children.length, 4);
      assert.equal(dom.get('lobby-mode-brief-lose').children.length, 1);
      assert.equal(dom.get('lobby-mutators-count').textContent, '9');

      // Pick a 6P map and $3,000 credits in Skirmish
      dialogs.lobbyState.category = '6';
      dialogs.lobbyState.mapId = 'six_sector_ring';
      dom.get('lobby-credits-group').querySelector('[data-credits="3000"]')?.click();
      assert.equal(dom.get('lobby-credits-val').textContent, '$3,000');

      // 1. Switch to Siege Protocol: customize map & settings
      dom.get('btn-gamemode-siege').click();
      assert.equal(dialogs.lobbyState.gameMode, 'siege_protocol');
      assert.equal(dom.get('btn-guided-skirmish').hidden, true);
      assert.equal(dom.get('tab-lobby-setup').textContent, 'SIEGE RULES');
      assert.equal(dom.get('lobby-mutators-count').textContent, '6');
      dom.get('siege-variant-group').querySelector('[data-siege-variant="holdout_15"]')?.click();
      assert.equal(dom.get('siege-variant-val').textContent, 'HOLDOUT · 15 WAVES');
      assert.equal(dom.get('lobby-mutators-count').textContent, '7');
      dialogs.lobbyState.mapId = 'spire_causeway';

      // 2. Switch to Monolith Siege: customize map & settings
      dom.get('btn-gamemode-monolith').click();
      assert.equal(dialogs.lobbyState.gameMode, 'monolith_siege');
      assert.equal(dom.get('tab-lobby-setup').textContent, 'MONOLITH RULES');
      assert.equal(dom.get('lobby-mutators-count').textContent, '5');
      dialogs.lobbyState.mapId = 'iron_bastion';
      dialogs.lobbyState.category = '3';
      dom.get('monolith-duration-group').querySelector('[data-monolith-duration="900"]')?.click();
      assert.equal(dom.get('monolith-duration-val').textContent, '15M');

      // 3. Switch to Doomsday Protocol: customize map & settings
      dom.get('btn-gamemode-doomsday').click();
      assert.equal(dialogs.lobbyState.gameMode, 'superweapon_race');
      assert.equal(dom.get('tab-lobby-setup').textContent, 'DOOMSDAY RULES');
      dialogs.lobbyState.mapId = 'orbital_graveyard';
      dialogs.lobbyState.category = '4';
      dom.get('doomsday-pace-group').querySelector('[data-doomsday-pace="overdrive"]')?.click();
      assert.equal(dom.get('doomsday-pace-val').textContent, 'OVERDRIVE');

      // 4. Switch to Nomadic Protocol: customize map & settings
      dom.get('btn-gamemode-nomadic').click();
      assert.equal(dialogs.lobbyState.gameMode, 'nomadic_mcv');
      assert.equal(dom.get('tab-lobby-setup').textContent, 'NOMADIC RULES');
      dialogs.lobbyState.mapId = 'nomad_badlands';
      dialogs.lobbyState.category = '6';
      dom.get('nomadic-cap-group').querySelector('[data-nomadic-cap="20"]')?.click();
      assert.equal(dom.get('nomadic-cap-val').textContent, '20 (EXPANDED)');

      // 5. Switch to Tactical Gauntlet: customize operation (via Battlefield picker) & loadout
      dom.get('btn-gamemode-gauntlet').click();
      assert.equal(dialogs.lobbyState.gameMode, 'tactical_gauntlet');
      assert.equal(dom.get('tab-lobby-setup').textContent, 'OPERATION');
      dialogs.frontMapBrowser.stepMap(1);
      dom.get('gauntlet-loadout-group').querySelector('[data-gauntlet-loadout="heavy_breacher"]')?.click();
      assert.equal(dialogs.lobbyState.gauntletConfig?.operationId, 'gauntlet_cryo_pass');
      assert.equal(dom.get('gauntlet-loadout-val').textContent, 'HEAVY BREACHER');
      assert.equal(
        dom.get('gauntlet-loadout-desc').textContent,
        describeModeSetting('gauntlet-loadout', 'heavy_breacher')
      );

      // Cycle back through all 6 modes and verify each keeps its chosen map and settings!
      dom.get('btn-gamemode-nomadic').click();
      assert.equal(dialogs.lobbyState.mapId, 'nomad_badlands');
      assert.equal(dialogs.lobbyState.nomadicConfig?.buildingCap, 20);

      dom.get('btn-gamemode-doomsday').click();
      assert.equal(dialogs.lobbyState.mapId, 'orbital_graveyard');
      assert.equal(dialogs.lobbyState.superweaponConfig?.economyPace, 'overdrive');

      dom.get('btn-gamemode-monolith').click();
      assert.equal(dialogs.lobbyState.mapId, 'iron_bastion');
      assert.equal(dialogs.lobbyState.category, '3');
      assert.equal(dialogs.lobbyState.monolithSiegeConfig?.siegeDurationSec, 900);

      dom.get('btn-gamemode-siege').click();
      assert.equal(dialogs.lobbyState.mapId, 'spire_causeway');
      assert.equal(dialogs.lobbyState.siegeConfig?.variant, 'holdout_15');

      dom.get('btn-gamemode-gauntlet').click();
      assert.equal(dialogs.lobbyState.mapId, 'gauntlet_cryo_pass');
      assert.equal(dialogs.lobbyState.gauntletConfig?.loadout, 'heavy_breacher');

      dom.get('btn-gamemode-skirmish').click();
      assert.equal(dialogs.lobbyState.mapId, 'six_sector_ring');
      assert.equal(dialogs.lobbyState.category, '6');
      assert.equal(dialogs.lobbyState.startingCredits, 3000);
      assert.equal(dom.get('btn-guided-skirmish').hidden, false);

      // ArrowRight on focused mode tab switches to next mode
      const skirmishTab = dom.get('btn-gamemode-skirmish');
      skirmishTab.focus();
      dom.get('lobby-gamemode-toggle').dispatchEvent({ type: 'keydown', key: 'ArrowRight', target: skirmishTab });
      assert.equal(dialogs.lobbyState.gameMode, 'siege_protocol');

      // Mutators tab switches pane and updates active count on toggle
      dom.get('tab-lobby-mutators').click();
      assert.equal(dom.get('lobby-setup-pane').hidden, true);
      assert.equal(dom.get('lobby-mutators-pane').hidden, false);
      assert.equal(dom.get('tab-lobby-mutators').classList.contains('on'), true);
      assert.equal(getModeBrief('siege_protocol', { siegeConfig: { variant: 'holdout_15' } }).name, 'Siege Protocol');

      const dialog = dom.get('skirmish-dialog');
      for (const type of ['keydown', 'cancel']) {
        dialog.dispatchEvent({ type, key: 'Escape', target: dialog });
        assert.equal(dialog.open, true);
        assert.equal(dom.get('command-menu-dialog').open, true);
        assert.equal(dialogs.frontViewHost.currentView, 'setup');
        dom.get('btn-cmd-resume').click();
        assert.equal(dom.get('lobby-mutators-pane').hidden, false);
      }
      dom.get('btn-setup-back').click();
      assert.equal(dialogs.frontViewHost.currentView, 'menu');
    } finally {
      dom.restore();
    }
  });

  test('multiplayer host can switch cleanly across all 6 modes without sync stomping the selection', async () => {
    const dom = installSetupHarness();
    try {
      const hostRoom: NetRoomLike = {
        roomCode: 'MALF-HOST',
        localPeerId: 'host-1',
        hostRoom: async () => ({ roomCode: 'MALF-HOST', peerId: 'host-1' }),
        broadcast: () => 0,
        send: () => true,
        sendToHost: () => false,
        getPeers: () => [],
        getRttMs: () => null,
        close: () => {},
        getStatus: () => ({ role: 'host', state: 'hosting', peerCount: 0, roomCode: 'MALF-HOST' }),
      };
      const hostNet = new NetSession({ room: hostRoom, callsign: 'HostCmd' });

      const dialogs = new DialogsController({
        onMultiplayerLobbyConfigChange: (patch) => {
          hostNet.updateLobbyConfig((patch as LobbyConfigPatch) || {});
        },
        onMultiplayerHostSlotChange: (slotIndex, patch) => {
          hostNet.updateHostSlot(slotIndex, (patch as HostSlotPatch) || {});
        },
      });
      hostNet.onLobbyState = (lobby) => {
        dialogs.syncMultiplayerState({
          role: hostNet.role,
          roomCode: hostNet.roomCode,
          localTeam: hostNet.localTeam,
          localPeerId: hostNet.localPeerId,
          lobbyState: lobby,
          slots: lobby?.slots || [],
        });
      };

      dialogs.setLobbyMode('multiplayer');
      dialogs.setFrontView('setup');
      await hostNet.host('HostCmd', dialogs._buildMpLobbyConfig() as LobbyInitInput);

      assert.equal(dialogs.lobbyState.gameMode, 'skirmish');
      assert.equal(hostNet.lobbyState?.gameMode, 'skirmish');

      // Customize 4P 2v2 skirmish alliances before entering co-op/asymmetric modes
      dialogs.lobbyState.category = '4';
      dialogs.lobbyState.mapId = 'quadrant_megaplex';
      dialogs.lobbyState.slots[0].allianceTeam = 1;
      dialogs.lobbyState.slots[1].allianceTeam = 1;
      dialogs.lobbyState.slots[2].allianceTeam = 2;
      dialogs.lobbyState.slots[3].allianceTeam = 2;
      dialogs._notifyMpHostConfig();
      for (let i = 0; i < 4; i++) {
        hostNet.updateHostSlot(i, { allianceTeam: dialogs.lobbyState.slots[i].allianceTeam });
      }

      const modeButtons: Array<[string, LobbyGameMode]> = [
        ['btn-gamemode-siege', 'siege_protocol'],
        ['btn-gamemode-skirmish', 'skirmish'],
        ['btn-gamemode-monolith', 'monolith_siege'],
        ['btn-gamemode-siege', 'siege_protocol'],
        ['btn-gamemode-doomsday', 'superweapon_race'],
        ['btn-gamemode-nomadic', 'nomadic_mcv'],
        ['btn-gamemode-gauntlet', 'tactical_gauntlet'],
        ['btn-gamemode-skirmish', 'skirmish'],
        ['btn-gamemode-monolith', 'monolith_siege'],
        ['btn-gamemode-gauntlet', 'tactical_gauntlet'],
        ['btn-gamemode-nomadic', 'nomadic_mcv'],
        ['btn-gamemode-monolith', 'monolith_siege'],
        ['btn-gamemode-doomsday', 'superweapon_race'],
      ];

      for (const [btnId, expectedMode] of modeButtons) {
        dom.get(btnId).click();
        assert.equal(dialogs.lobbyState.gameMode, expectedMode, `UI mode after clicking ${btnId}`);
        assert.equal(hostNet.lobbyState?.gameMode, expectedMode, `NetSession mode after clicking ${btnId}`);
        assert.equal(dom.get(btnId).getAttribute('aria-selected'), 'true', `${btnId} selected`);
        if (expectedMode === 'siege_protocol' || expectedMode === 'tactical_gauntlet') {
          assert.ok(
            (hostNet.lobbyState?.slots || []).every((s) => s.allianceTeam === 1),
            `${expectedMode} places all slots on co-op team 1`
          );
        }
      }

      // Returning from Siege Protocol restores the host's saved 2v2 alliances on Skirmish
      dom.get('btn-gamemode-siege').click();
      assert.equal(hostNet.lobbyState?.gameMode, 'siege_protocol');
      dom.get('btn-gamemode-skirmish').click();
      assert.equal(hostNet.lobbyState?.gameMode, 'skirmish');
      assert.deepEqual(
        (hostNet.lobbyState?.slots || []).map((s) => s.allianceTeam),
        [1, 1, 2, 2]
      );
    } finally {
      dom.restore();
    }
  });
});
