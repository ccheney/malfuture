import { describe, test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { getMapsForMode } from '../src/game/config.js';
import { DialogsController } from '../src/ui/dialogs.js';
import { FRONT_VIEWS, FrontViewHost, normalizeFrontView } from '../src/ui/frontViewHost.js';
import { FRONT_MENU_MODES, formatContinueState, getModeMenuMeta } from '../src/ui/frontMenu.js';
import { getModeBrief } from '../src/ui/lobbyModeBriefs.js';
import { saveSkirmishSetup } from '../src/ui/skirmishSetupStore.js';
import { buildFrontBriefSection, installFrontHarness, readRepoFile, type FrontFakeElement } from './uiBatchHelpers.js';

interface CapturedDeployConfig {
  gameMode?: string;
  mapId?: string;
  startingCredits?: number;
  playerFaction?: string;
  forceFtue?: boolean;
}

function installMenuHarness() {
  const { byId, reg, skirmishDialog, storage, restore } = installFrontHarness({ elementOpts: { canvasCtx: 'null' } });
  const get = (id: string): FrontFakeElement => byId.get(id)!;
  const hiddenEl = (id: string, tag = 'div') => {
    const el = reg(id, tag);
    el.hidden = true;
    return el;
  };
  skirmishDialog.dataset.frontView = 'menu';

  const menuChrome = reg('front-menu-top-chrome');
  menuChrome.append(reg('lobby-history-badge'), reg('btn-lobby-settings', 'button'));

  const btnResumeAutosave = reg('btn-resume-autosave', 'button');
  btnResumeAutosave.append(
    reg('front-continue-title', 'b'),
    reg('front-continue-sub', 'small'),
    reg('front-continue-time', 'span')
  );
  const continueBox = hiddenEl('front-continue');
  continueBox.append(btnResumeAutosave, reg('btn-discard-autosave', 'button'));

  const frontMenu = reg('front-menu', 'section');
  frontMenu.append(
    menuChrome,
    continueBox,
    reg('front-mode-list'),
    reg('btn-front-multiplayer', 'button', 'fm-mr'),
    buildFrontBriefSection(reg),
    ...['btn-front-guided-skirmish', 'btn-lobby-saves', 'btn-lobby-help', 'btn-front-settings'].map((id) =>
      reg(id, 'button')
    )
  );

  const setupMpSdpSlot = reg('setup-mp-sdp-slot');
  setupMpSdpSlot.appendChild(hiddenEl('mp-sdp-drawer'));
  const mpBar = hiddenEl('mp-bar', 'section');
  mpBar.appendChild(setupMpSdpSlot);
  const setupMpSlot = reg('setup-mp-bar-slot');
  setupMpSlot.appendChild(mpBar);

  const matchSetup = reg('match-setup');
  matchSetup.append(
    reg('setup-top-chrome'),
    reg('btn-setup-back', 'button'),
    reg('lobby-subtitle', 'p'),
    reg('lobby-mode-tagline', 'p'),
    setupMpSlot,
    reg('btn-guided-skirmish', 'button'),
    hiddenEl('btn-resume-skirmish', 'button'),
    reg('btn-deploy-skirmish', 'button')
  );

  const frontMaps = hiddenEl('front-maps', 'section');
  frontMaps.append(reg('btn-maps-back', 'button'), reg('front-maps-top-chrome'));

  const mpCallsign = reg('mp-callsign', 'input');
  mpCallsign.value = 'Commander';
  const frontMp = hiddenEl('front-multiplayer', 'section');
  frontMp.append(
    reg('btn-mp-back', 'button'),
    reg('front-mp-top-chrome'),
    mpCallsign,
    reg('mp-room-input', 'input'),
    reg('btn-mp-join', 'button'),
    reg('front-mp-sdp-slot')
  );

  skirmishDialog.append(frontMenu, matchSetup, frontMaps, frontMp);

  return { byId, get, mockLocalStorage: storage, restore };
}

describe('Issue #288: View host, entry points and main menu', () => {
  test('index.html, tokens.css and lobbyModeBriefs.ts reflect #288 structure, rename and Base Conquest kind', () => {
    const html = readRepoFile('index.html');
    const tokensCss = readRepoFile('styles', 'hud', 'tokens.css');
    const entranceCss = readRepoFile('styles', 'hud', 'lobbyEntrance.css');
    const frontCss = readRepoFile('styles', 'hud', 'frontMenu.css');

    assert.match(tokensCss, /--gauntlet-accent:\s*#4d8dff;/);
    assert.ok(html.includes('id="front-menu"'));
    assert.ok(html.includes('id="match-setup"'));
    assert.ok(!html.includes('id="main-menu"'), '#main-menu renamed to #match-setup');
    assert.ok(!html.includes('id="lobby-mode-toggle"'), '#lobby-mode-toggle removed');
    assert.ok(!entranceCss.includes('#main-menu'), 'lobbyEntrance.css uses #match-setup');
    assert.ok(entranceCss.includes('#match-setup'));

    // One element per shared chrome ID
    for (const id of ['lobby-history-badge', 'btn-lobby-settings', 'btn-lobby-saves', 'btn-lobby-help', 'mp-bar']) {
      assert.equal(html.match(new RegExp(`id="${id}"`, 'g'))?.length, 1, `exactly one #${id}`);
    }

    // Guided Skirmish stays in #match-setup footer while menu has its own Guided button
    assert.ok(html.includes('id="btn-guided-skirmish"'));
    assert.ok(html.includes('id="btn-front-guided-skirmish"'));
    assert.ok(html.includes('Base Conquest:'));
    assert.ok(!html.includes('Classic RTS'));
    assert.equal(getModeBrief('skirmish').kind, 'Base Conquest');

    // Reduced-motion invariant in frontMenu.css
    const rmHead = '@media (prefers-reduced-motion: reduce) {';
    const rmStart = frontCss.indexOf(rmHead);
    assert.ok(rmStart >= 0, 'frontMenu.css defines prefers-reduced-motion block');
    assert.match(frontCss.slice(rmStart), /:where\(:root:not\(\[data-reduced-motion='false'\]\)\)/);

    // .fm-brief must suppress .pl's default `boot` animation at rest so removing .is-entering does not flash
    assert.match(
      frontCss,
      /\.fm-brief\s*\{[^}]*animation:\s*none;/,
      '.fm-brief sets animation: none at rest to avoid replaying .pl boot after lobby entrance ends'
    );
  });

  test('FrontViewHost displays one view at a time and moves shared chrome without duplicating IDs', () => {
    const dom = installMenuHarness();
    try {
      const dialog = dom.get('skirmish-dialog');
      const host = new FrontViewHost(dialog as unknown as HTMLDialogElement);
      assert.equal(host.currentView, 'menu');
      assert.equal(normalizeFrontView('unknown'), 'menu');

      for (const view of FRONT_VIEWS) {
        host.showView(view);
        assert.equal(dialog.dataset.frontView, view);
        for (const other of FRONT_VIEWS) {
          assert.equal(host.views[other]?.hidden, other !== view, `${other} hidden when ${view} active`);
        }
        assert.equal(dom.get('lobby-history-badge').parentNode, host.chromeSlots[view] as unknown);
        assert.equal(dom.get('btn-lobby-settings').parentNode, host.chromeSlots[view] as unknown);
      }

      host.showView('multiplayer');
      assert.equal(dom.get('mp-sdp-drawer').parentNode, dom.get('front-mp-sdp-slot'));
      assert.equal(dom.get('mp-bar').parentNode, dom.get('setup-mp-bar-slot'));
      host.showView('setup');
      assert.equal(dom.get('mp-sdp-drawer').parentNode, dom.get('setup-mp-sdp-slot'));
      assert.equal(dom.get('mp-bar').parentNode, dom.get('setup-mp-bar-slot'));
    } finally {
      dom.restore();
    }
  });

  test('getModeMenuMeta derives player ranges, map counts and thumbnails from getMapsForMode', () => {
    for (const mode of FRONT_MENU_MODES) {
      const meta = getModeMenuMeta(mode);
      const maps = getMapsForMode(mode);
      const presetCount = maps.filter((m) => m.id !== 'procedural').length;
      assert.equal(meta.stripMaps.length, 3, `${mode} has 3 strip maps`);
      if (mode === 'siege_protocol') {
        assert.equal(meta.playerRange, '1-4P CO-OP');
        assert.equal(meta.mapsLine, `${presetCount} SURVIVAL MAPS + SKIRMISH MAPS`);
      } else if (mode === 'tactical_gauntlet') {
        assert.equal(meta.playerRange, '1-2P CO-OP');
        assert.equal(meta.mapsLine, `${presetCount} OPERATIONS`);
      } else if (mode === 'monolith_siege') {
        assert.equal(meta.playerRange, '2-6P · DEF vs ATK');
        assert.equal(meta.mapsLine, `${presetCount} MAPS + CUSTOM SEED`);
      } else {
        assert.equal(meta.playerRange, '2-6P');
        assert.equal(meta.mapsLine, `${presetCount} MAPS + CUSTOM SEED`);
      }
    }
  });

  test('Main menu hover previews Brief, click opens Setup, Host Online hosts mode, Multiplayer opens MP view', () => {
    const dom = installMenuHarness();
    try {
      const hosted: Array<{ callsign: string; cfg: CapturedDeployConfig }> = [];
      const deployed: CapturedDeployConfig[] = [];
      const guided: CapturedDeployConfig[] = [];
      let resumedAutosave = 0;
      let discardedAutosave = 0;

      const dialogs = new DialogsController({
        onDeploy: (cfg) => {
          deployed.push(cfg as CapturedDeployConfig);
        },
        onGuidedSkirmish: (cfg) => {
          guided.push(cfg as CapturedDeployConfig);
        },
        onHostMultiplayer: (callsign, cfg) => {
          hosted.push({ callsign, cfg: cfg as CapturedDeployConfig });
        },
        onResumeAutosave: () => {
          resumedAutosave++;
        },
        onDiscardAutosave: () => {
          discardedAutosave++;
        },
      });

      // Boot lands on Menu
      dialogs.openSkirmish({ isPauseMenu: false, currentlyPaused: true });
      assert.equal(dialogs.frontViewHost.currentView, 'menu');
      assert.equal(dom.get('front-continue').hidden, true);

      // Hovering a mode row updates Brief without switching lobbyState.gameMode yet
      const nomadRow = dom.get('front-mode-list').children.find((b) => b.dataset.frontMode === 'nomadic_mcv')!;
      nomadRow.dispatchEvent({ type: 'pointerover', target: nomadRow });
      assert.equal(dom.get('front-brief-name').textContent, 'NOMADIC PROTOCOL');
      assert.equal(dom.get('front-brief-kind').textContent, 'MOBILE BASE SURVIVAL');
      assert.equal(dialogs.lobbyState.gameMode, 'skirmish');
      assert.ok(dom.get('front-brief-win').children.length >= 2);
      assert.ok(dom.get('front-brief-lose').children[0].title.length > 10);

      // Clicking MATCH SETUP opens Setup on the hovered mode
      dom.get('btn-front-match-setup').click();
      assert.equal(dialogs.frontViewHost.currentView, 'setup');
      assert.equal(dialogs.lobbyState.gameMode, 'nomadic_mcv');

      // Back returns to Menu
      dom.get('btn-setup-back').click();
      assert.equal(dialogs.frontViewHost.currentView, 'menu');

      // Clicking a mode row directly opens Setup on that mode
      const gauntletRow = dom.get('front-mode-list').children.find((b) => b.dataset.frontMode === 'tactical_gauntlet')!;
      gauntletRow.click();
      assert.equal(dialogs.frontViewHost.currentView, 'setup');
      assert.equal(dialogs.lobbyState.gameMode, 'tactical_gauntlet');
      assert.equal(dom.get('btn-guided-skirmish').hidden, true);

      // Back to Menu, hover Doomsday and click HOST ONLINE
      dom.get('btn-setup-back').click();
      const doomRow = dom.get('front-mode-list').children.find((b) => b.dataset.frontMode === 'superweapon_race')!;
      doomRow.dispatchEvent({ type: 'focusin', target: doomRow });
      dom.get('btn-front-host-online').click();
      assert.equal(dialogs.frontViewHost.currentView, 'setup');
      assert.equal(dialogs._lobbyMode, 'multiplayer');
      assert.equal(hosted.length, 1);
      assert.equal(hosted[0].cfg.gameMode, 'superweapon_race');

      // Back to Menu, click MULTIPLAYER row -> multiplayer view
      dom.get('btn-setup-back').click();
      dom.get('btn-front-multiplayer').click();
      assert.equal(dialogs.frontViewHost.currentView, 'multiplayer');
      assert.equal(dialogs._lobbyMode, 'multiplayer');
      assert.equal(dom.get('front-multiplayer').hidden, false);
      assert.equal(dom.get('mp-bar').hidden, true);
      dom.get('btn-mp-back').click();
      assert.equal(dialogs.frontViewHost.currentView, 'menu');
      assert.equal(dialogs._lobbyMode, 'solo');

      // Continue: autosave resume & discard
      dialogs.setAutosaveInfo({
        mapId: 'rustbasin',
        mapName: 'Rustbasin Gulch',
        elapsedSec: 462,
        buildings: 5,
        units: 12,
      });
      assert.equal(dom.get('front-continue').hidden, false);
      assert.equal(dom.get('front-continue-title').textContent, 'CONTINUE');
      assert.equal(dom.get('front-continue-time').textContent, '07:42');
      dom.get('btn-resume-autosave').click();
      assert.equal(resumedAutosave, 1);
      dom.get('btn-discard-autosave').click();
      assert.equal(discardedAutosave, 1);
      assert.equal(dom.get('front-continue').hidden, true);

      // Guided Skirmish on menu switches back to Skirmish & closes with guided (forceFtue)
      dialogs._selectGameMode('siege_protocol');
      dom.get('btn-front-guided-skirmish').click();
      assert.equal(guided.length, 1);
      assert.equal(guided[0].gameMode, 'skirmish');
      assert.equal(guided[0].forceFtue, true);

      // Guided Skirmish restores the saved Skirmish setup from skirmishSetupStore even after unlaunched Setup edits
      saveSkirmishSetup({
        version: 1,
        gameMode: 'skirmish',
        mapId: 'quadrant_megaplex',
        startingCredits: 3000,
        slots: [
          { isHuman: true, faction: 'chitin', allianceTeam: 1 },
          { isHuman: false, faction: 'glassbone', difficulty: 'hard', allianceTeam: 2 },
          { isHuman: false, faction: 'aurelia', difficulty: 'normal', allianceTeam: 3 },
          { isHuman: false, faction: 'rustborn', difficulty: 'normal', allianceTeam: 4 },
        ],
      });
      dialogs.openSkirmish({ isPauseMenu: false, currentlyPaused: true });
      dialogs.setFrontView('setup');
      dialogs.lobbyState.mapId = 'rustbasin';
      dialogs.lobbyState.startingCredits = 1000;
      dialogs._selectGameMode('nomadic_mcv');
      dom.get('btn-setup-back').click();
      dom.get('btn-front-guided-skirmish').click();
      assert.equal(guided.length, 2);
      assert.equal(guided[1].gameMode, 'skirmish');
      assert.equal(guided[1].mapId, 'quadrant_megaplex');
      assert.equal(guided[1].startingCredits, 3000);
      assert.equal(guided[1].playerFaction, 'chitin');
      assert.equal(guided[1].forceFtue, true);

      // Returning to 'menu' refreshes Brief win routes (after mutator edits) and Continue card
      dialogs.openSkirmish({ isPauseMenu: false, currentlyPaused: true });
      dialogs.frontMenu.setSelectedMode('skirmish');
      dialogs.setFrontView('setup');
      dialogs.lobbyState.mutators.relicVictory = false;
      dialogs.lobbyState.mutators.sacredVictory = false;
      dialogs._autosaveSummary = {
        mapId: 'quadrant_megaplex',
        mapName: 'Quadrant Megaplex',
        elapsedSec: 125,
        buildings: 4,
        units: 9,
      };
      dialogs.setFrontView('menu');
      const winLines = dom.get('front-brief-win').children.map((li) => li.textContent);
      assert.equal(
        winLines.some((t) => t.startsWith('Relics for') || t.startsWith('3 Resonators for')),
        false
      );
      assert.equal(dom.get('front-continue').hidden, false);
      assert.equal(dom.get('front-continue-time').textContent, '02:05');
      dialogs._autosaveSummary = null;
      dialogs.skirmishDialog?.close('');

      // Pause menu entry -> Menu with Continue reading RESUME BATTLE and btnResumeSkirmish visible
      dialogs.hasActiveMatch = true;
      dialogs.openSkirmish({ isPauseMenu: true, currentlyPaused: false });
      assert.equal(dialogs.frontViewHost.currentView, 'menu');
      assert.equal(dom.get('btn-resume-skirmish').hidden, false);
      assert.equal(dom.get('front-continue').hidden, false);
      assert.equal(dom.get('front-continue-title').textContent, 'RESUME BATTLE');
      assert.equal(dom.get('btn-discard-autosave').hidden, true);
      dom.get('btn-resume-autosave').click();
      assert.equal(dom.get('skirmish-dialog').open, false);

      // openMultiplayerJoin lands on Room setup ('setup' view) even if menu is already open
      dialogs.hasActiveMatch = false;
      dialogs.openSkirmish({ isPauseMenu: false, currentlyPaused: true });
      assert.equal(dialogs.frontViewHost.currentView, 'menu');
      dialogs.openMultiplayerJoin('MALF-2880');
      assert.equal(dialogs.frontViewHost.currentView, 'setup');
      assert.equal(dialogs._lobbyMode, 'multiplayer');
      assert.equal(dom.get('mp-room-input').value, 'MALF-2880');
    } finally {
      dom.restore();
    }
  });

  test('formatContinueState and entry points in main.ts & dialogs.ts match #288 table', () => {
    assert.equal(
      formatContinueState({
        isPauseMenu: false,
        hasActiveMatch: false,
        autosaveSummary: null,
        autosaveNotice: null,
      }).visible,
      false
    );
    const pause = formatContinueState({
      isPauseMenu: true,
      hasActiveMatch: true,
      autosaveSummary: { mapName: 'Old', elapsedSec: 30 },
      autosaveNotice: null,
      activeMode: 'monolith_siege',
      activeMapName: 'Monolith Citadel',
      activePlayers: 4,
    });
    assert.equal(pause.kind, 'resume_battle');
    assert.equal(pause.title, 'RESUME BATTLE');
    assert.equal(pause.canDiscard, false);

    const dialogsSrc = readRepoFile('src', 'ui', 'dialogs.ts');
    assert.match(dialogsSrc, /rv === 'setup'\) \{\s*this\.openSkirmish\(\{ isPauseMenu: false, view: 'setup' \}\)/);
    assert.match(dialogsSrc, /openMultiplayerJoin[\s\S]*?view: 'setup'/);
  });
});
