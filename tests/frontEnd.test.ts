import { describe, test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { getMapsForMode } from '../src/game/config.js';
import { DialogsController } from '../src/ui/dialogs.js';
import { FRONT_MENU_MODES, TUTORIAL_SPOTLIGHT_KEY } from '../src/ui/frontMenu.js';
import { getModeMapPool } from '../src/ui/frontMapBrowser.js';
import { EXPANSION_MUTATOR_DEFAULTS, ExpansionHud } from '../src/ui/expansionHud.js';
import type { FakeElement } from './testDom.js';
import {
  FRONT_GAME_MODE_TABS,
  buildFrontMenu,
  createFrontFakeElement,
  installFrontHarness,
  mountCommandMenu,
  readRepoFile,
  splitTopLevelSelectors,
  type FrontFakeElement,
} from './uiBatchHelpers.js';

function extractMediaBlock(css: string, mediaHeader: string): string {
  const idx = css.indexOf(mediaHeader);
  assert.ok(idx >= 0, `expected media block "${mediaHeader}"`);
  const braceStart = css.indexOf('{', idx);
  let depth = 1;
  let i = braceStart + 1;
  while (i < css.length && depth > 0) {
    if (css[i] === '{') depth++;
    else if (css[i] === '}') depth--;
    i++;
  }
  return css.slice(braceStart + 1, i - 1);
}

function matchesSimple(el: FakeElement, sel: string): boolean {
  let rest = sel.trim();
  if (!rest) return false;
  // Support compound simple selectors like `.mutator-seg-btn.active[data-mutator="caches"]` or `tag.cls[attr]`
  const tagMatch = /^([a-zA-Z][\w-]*)/.exec(rest);
  if (tagMatch) {
    if (el.tagName !== tagMatch[1].toUpperCase()) return false;
    rest = rest.slice(tagMatch[1].length);
  }
  while (rest.length > 0) {
    if (rest.startsWith('#')) {
      const m = /^#([\w-]+)/.exec(rest);
      if (!m || el.id !== m[1]) return false;
      rest = rest.slice(m[0].length);
    } else if (rest.startsWith('.')) {
      const m = /^\.([\w-]+)/.exec(rest);
      if (!m || !el.classList.contains(m[1])) return false;
      rest = rest.slice(m[0].length);
    } else if (rest.startsWith('[')) {
      const m = /^\[([^\]]+)\]/.exec(rest);
      if (!m) return false;
      const inner = m[1];
      const eq = inner.indexOf('=');
      if (eq === -1) {
        if (el.getAttribute(inner) === null) return false;
      } else {
        const k = inner.slice(0, eq);
        const v = inner.slice(eq + 1).replace(/^['"]|['"]$/g, '');
        if (el.getAttribute(k) !== v) return false;
      }
      rest = rest.slice(m[0].length);
    } else {
      return false;
    }
  }
  return true;
}

function makeFrontEndElement(tag = 'div', id = ''): FrontFakeElement {
  const el = createFrontFakeElement(tag, id, {
    width: 340,
    height: 340,
    rectWidth: 1280,
    rectHeight: 720,
    canvasCtx: 'null',
  });
  el.closest = (sel: string): FakeElement | null => {
    let cur: FakeElement | null = el;
    while (cur) {
      if (matchesSimple(cur, sel)) return cur;
      cur = cur.parentNode;
    }
    return null;
  };
  el.querySelectorAll = (sel: string): FakeElement[] => {
    const parts = sel
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const out: FakeElement[] = [];
    const walk = (node: FakeElement) => {
      for (const ch of node.children || []) {
        if (parts.some((p) => matchesSimple(ch, p))) out.push(ch);
        walk(ch);
      }
    };
    walk(el);
    return out;
  };
  el.querySelector = (sel: string): FakeElement | null => el.querySelectorAll(sel)[0] || null;
  return el;
}

function installFrontEndHarness() {
  const harness = installFrontHarness({
    createElement: makeFrontEndElement,
    extraDocument: {
      createElementNS: (_ns: string, tag: string) => makeFrontEndElement(tag),
      querySelector: (sel: string) => harness.skirmishDialog.querySelector(sel),
    },
    extraWindow: { location: { href: 'http://localhost/' } },
  });
  const { byId, reg, skirmishDialog } = harness;
  const get = (id: string): FrontFakeElement => byId.get(id)!;
  skirmishDialog.dataset.frontView = 'menu';
  mountCommandMenu(reg);

  const frontMenu = buildFrontMenu(reg);

  // #match-setup
  const matchSetup = reg('match-setup', 'div', 'front-setup');
  matchSetup.hidden = true;
  const setupHeader = reg('', 'header', 'fs-tb');
  const modeToggle = reg('lobby-gamemode-toggle', 'nav', 'fs-mtabs lobby-gamemode-toggle', { role: 'tablist' });
  for (const [id, mode] of FRONT_GAME_MODE_TABS) {
    const sel = mode === 'skirmish';
    modeToggle.appendChild(
      reg(id, 'button', `fs-mtab${sel ? ' on' : ''}`, {
        role: 'tab',
        'data-game-mode': mode,
        'aria-selected': String(sel),
        tabindex: sel ? '0' : '-1',
      })
    );
  }
  setupHeader.append(
    reg('btn-setup-back', 'button', 'fs-bk'),
    modeToggle,
    reg('setup-top-chrome', 'div', 'front-top-chrome')
  );

  const form = reg('skirmish-form', 'form', 'fs-form');
  const setupMpBarSlot = reg('setup-mp-bar-slot');
  const mpBar = reg('mp-bar', 'section', 'mp-bar');
  mpBar.hidden = true;
  const mpLiveBar = reg('mp-live-bar', 'div', 'mp-row mp-rb');
  mpLiveBar.hidden = true;
  const mpRoomCodeBadge = reg('mp-room-code-badge', 'button', 'mp-room-badge nm');
  mpRoomCodeBadge.appendChild(reg('', 'span', 'mp-btn-label'));
  const mpSnapBadge = reg('mp-snap-badge', 'span', 'mp-pill');
  mpSnapBadge.hidden = true;
  const mpBarDivider = reg('mp-bar-divider', 'span', 'mp-vr');
  mpBarDivider.hidden = true;
  const mpPublicGroup = reg('mp-public-group', 'div', 'seg mp-rb-seg', { role: 'group' });
  mpPublicGroup.hidden = true;
  mpPublicGroup.append(
    reg('btn-mp-public-toggle', 'button', 'bt mp-public-toggle', { 'aria-pressed': 'false', tabindex: '-1' }),
    reg('btn-mp-private-toggle', 'button', 'bt on', { 'aria-pressed': 'true', tabindex: '0' })
  );
  const mpSpecLabel = reg('mp-spectator-host-label', 'span', 'fs-rl3');
  mpSpecLabel.hidden = true;
  const btnMpSpec = reg('btn-mp-spectator-host', 'button', 'mp-sw', { role: 'switch', 'aria-checked': 'false' });
  btnMpSpec.hidden = true;
  mpLiveBar.append(
    mpRoomCodeBadge,
    reg('btn-mp-copy-code', 'button', 'bt mp-mini-btn'),
    reg('btn-mp-copy-link', 'button', 'bt mp-mini-btn'),
    reg('mp-status-pill', 'span', 'mp-pill'),
    mpSnapBadge,
    mpBarDivider,
    mpPublicGroup,
    mpSpecLabel,
    btnMpSpec,
    reg('btn-mp-sdp-toggle-live', 'button', 'bt mp-manual-btn', { 'aria-expanded': 'false' }),
    reg('btn-mp-leave', 'button', 'bt dg')
  );
  const callsignDock = reg('mp-callsign-live-dock');
  callsignDock.hidden = true;
  const callsignLive = reg('mp-callsign-live', 'input', 'fc-cin');
  callsignLive.value = 'Commander';
  callsignDock.appendChild(callsignLive);
  const setupSdpSlot = reg('setup-mp-sdp-slot');
  const mpSdpDrawer = reg('mp-sdp-drawer', 'div', 'mp-sdp-drawer');
  mpSdpDrawer.hidden = true;
  mpSdpDrawer.append(
    reg('btn-mp-manual-offer', 'button', 'bt'),
    reg('mp-manual-offer-out', 'textarea', 'mp-sdp-text'),
    reg('btn-mp-manual-accept', 'button', 'bt'),
    reg('mp-manual-offer-in', 'textarea', 'mp-sdp-text'),
    reg('mp-manual-answer-out', 'textarea', 'mp-sdp-text'),
    reg('btn-mp-manual-complete', 'button', 'bt'),
    reg('mp-manual-answer-in', 'textarea', 'mp-sdp-text')
  );
  setupSdpSlot.appendChild(mpSdpDrawer);
  mpBar.append(mpLiveBar, callsignDock, setupSdpSlot);
  setupMpBarSlot.appendChild(mpBar);

  const modeBrief = reg('lobby-mode-brief', 'section', 'fs-hdr');
  modeBrief.append(
    reg('lobby-subtitle', 'h1'),
    reg('lobby-mode-kind', 'span'),
    reg('lobby-mode-tagline', 'p'),
    reg('lobby-mode-brief-win', 'div'),
    reg('lobby-mode-brief-lose', 'div')
  );

  // Battlefield col
  const battlefieldCol = reg('', 'section', 'fs-col fs-col-battlefield lobby-theater-panel');
  const includeWrap = reg('lobby-siege-include-wrap', 'label');
  includeWrap.hidden = true;
  includeWrap.appendChild(reg('lobby-siege-include-skirmish', 'input', 'fs-sw', { type: 'checkbox' }));
  battlefieldCol.append(
    includeWrap,
    reg('lobby-map-pos', 'span'),
    reg('lobby-map-preview', 'canvas'),
    reg('lobby-preview-badge', 'span'),
    reg('lobby-preview-name', 'div'),
    reg('lobby-preview-tag', 'div'),
    reg('lobby-preview-specs', 'dl'),
    reg('lobby-preview-desc', 'p'),
    reg('btn-map-prev', 'button', 'bt ib'),
    reg('btn-change-map', 'button', 'bt'),
    reg('btn-map-next', 'button', 'bt ib')
  );

  // Commanders col
  const rosterCol = reg('lobby-col-roster', 'section', 'fs-col fs-col-commanders', {
    'data-compact-panel': 'roster',
  });
  const mapPlayerCounts = reg('lobby-map-player-counts', 'div', 'seg', { role: 'group' });
  mapPlayerCounts.hidden = true;
  const teamPresets = reg('lobby-team-presets', 'div', 'seg', { role: 'group' });
  const btnSwapSides = reg('btn-monolith-swap-sides', 'button', 'bt');
  btnSwapSides.hidden = true;
  const gauntletCoop = reg('gauntlet-coop-group', 'div', 'seg', { role: 'group' });
  gauntletCoop.hidden = true;
  gauntletCoop.append(
    reg('', 'button', 'bt lobby-seg-btn active', {
      'data-gauntlet-players': '1',
      'aria-pressed': 'true',
      tabindex: '0',
    }),
    reg('', 'button', 'bt lobby-seg-btn', {
      'data-gauntlet-players': '2',
      'aria-pressed': 'false',
      tabindex: '-1',
    })
  );
  const rosterCommsTabs = reg('lobby-roster-comms-tabs', 'div', 'fc-roster-comms-tabs', { role: 'tablist' });
  rosterCommsTabs.hidden = true;
  rosterCommsTabs.append(
    reg('tab-lobby-roster', 'button', 'fc-rc-tab on', {
      role: 'tab',
      'data-roster-tab': 'roster',
      'aria-selected': 'true',
      tabindex: '0',
    }),
    reg('tab-lobby-comms', 'button', 'fc-rc-tab', {
      role: 'tab',
      'data-roster-tab': 'comms',
      'aria-selected': 'false',
      tabindex: '-1',
    })
  );
  const chatPanel = reg('mp-chat-panel', 'section', 'mp-chat-panel');
  chatPanel.hidden = true;
  chatPanel.append(
    reg('btn-mp-chat-translate', 'button', 'mp-sw on'),
    reg('mp-chat-log', 'div'),
    reg('mp-chat-input', 'input'),
    reg('btn-mp-chat-send', 'button', 'bt')
  );
  rosterCol.append(
    reg('lobby-roster-count', 'span'),
    mapPlayerCounts,
    teamPresets,
    btnSwapSides,
    gauntletCoop,
    rosterCommsTabs,
    reg('lobby-roster-list', 'div', 'lobby-roster-list fc-roster'),
    reg('lobby-faction-brief', 'section', 'lobby-faction-brief'),
    chatPanel
  );

  // Rules col
  const rulesCol = reg('', 'section', 'fs-col fs-col-rules');
  const leftTabs = reg('lobby-left-tabs', 'div', 'lobby-left-tablist', { role: 'tablist' });
  const tabSetup = reg('tab-lobby-setup', 'button', 'lobby-left-tab on', {
    role: 'tab',
    'data-left-tab': 'setup',
    'aria-selected': 'true',
    tabindex: '0',
  });
  const tabMutators = reg('tab-lobby-mutators', 'button', 'lobby-left-tab', {
    role: 'tab',
    'data-left-tab': 'mutators',
    'aria-selected': 'false',
    tabindex: '-1',
  });
  tabMutators.appendChild(reg('lobby-mutators-count', 'span'));
  leftTabs.append(tabSetup, tabMutators);

  const setupPane = reg('lobby-setup-pane', 'div');
  const makeSegGroup = (id: string, attr: string, values: readonly string[], activeVal: string) => {
    const g = reg(id, 'div', 'lobby-seg-group fs-seg', { role: 'group' });
    for (const v of values) {
      const active = v === activeVal;
      g.appendChild(
        reg('', 'button', `lobby-seg-btn${active ? ' active' : ''}`, {
          [attr]: v,
          'aria-pressed': String(active),
          tabindex: active ? '0' : '-1',
        })
      );
    }
    return g;
  };

  const makeRulePanel = (
    panelId: string,
    groups: ReadonlyArray<readonly [string, string, readonly string[], string]>
  ) => {
    const panel = reg(panelId, 'section', 'lobby-panel');
    panel.hidden = true;
    for (const [id, attr, values, activeVal] of groups) {
      panel.appendChild(makeSegGroup(id, attr, values, activeVal));
    }
    return panel;
  };

  const siegePanel = makeRulePanel('lobby-siege-panel', [
    ['siege-variant-group', 'data-siege-variant', ['endless', 'holdout_15', 'holdout_20'], 'endless'],
    ['siege-difficulty-group', 'data-siege-difficulty', ['standard', 'hard', 'brutal', 'nightmare'], 'standard'],
    ['siege-defeat-group', 'data-siege-defeat', ['essential', 'all_buildings'], 'essential'],
  ]);
  const doomsdayPanel = makeRulePanel('lobby-doomsday-panel', [
    ['doomsday-cap-group', 'data-doomsday-cap', ['1', '2', 'unlimited'], '2'],
    ['doomsday-pace-group', 'data-doomsday-pace', ['fast', 'overdrive'], 'fast'],
    ['doomsday-wonder-group', 'data-doomsday-wonder', ['120', '150', '240'], '150'],
  ]);
  const nomadicPanel = makeRulePanel('lobby-nomadic-panel', [
    ['nomadic-depletion-group', 'data-nomadic-depletion', ['fast', 'extreme'], 'fast'],
    ['nomadic-sudden-death-group', 'data-nomadic-sudden-death', ['on', 'off'], 'on'],
    ['nomadic-cap-group', 'data-nomadic-cap', ['10', '14', '20'], '14'],
  ]);
  const monolithPanel = makeRulePanel('lobby-monolith-panel', [
    ['monolith-role-group', 'data-monolith-role', ['defender', 'attacker'], 'defender'],
    ['monolith-duration-group', 'data-monolith-duration', ['900', '1200', '1500'], '1200'],
    ['monolith-tier-group', 'data-monolith-tier', ['standard', 'fortified'], 'standard'],
  ]);
  const gauntletPanel = makeRulePanel('lobby-gauntlet-panel', [
    [
      'gauntlet-loadout-group',
      'data-gauntlet-loadout',
      ['combined_arms', 'stealth_specops', 'heavy_breacher'],
      'combined_arms',
    ],
    ['gauntlet-difficulty-group', 'data-gauntlet-difficulty', ['standard', 'hard', 'brutal'], 'standard'],
  ]);

  const optionsPanel = reg('', 'section', 'lobby-panel lobby-options-panel');
  optionsPanel.append(
    reg('lobby-credits-val', 'span'),
    makeSegGroup('lobby-credits-group', 'data-credits', ['1000', '1500', '3000', '7500'], '1500')
  );
  setupPane.append(siegePanel, doomsdayPanel, nomadicPanel, monolithPanel, gauntletPanel, optionsPanel);

  const mutatorsPane = reg('lobby-mutators-pane', 'div');
  mutatorsPane.hidden = true;
  const mutatorsHost = reg('lobby-mutators-host', 'div');
  const makeMutatorGroup = (id: string, mutator: string, values: readonly string[], activeVal: string) => {
    const grp = makeSegGroup(id, 'data-value', values, activeVal);
    grp.className = 'mutator-seg-group';
    for (const ch of grp.children) {
      ch.className = `mutator-seg-btn${ch.dataset.value === activeVal ? ' active' : ''}`;
      ch.dataset.mutator = mutator;
    }
    return grp;
  };
  const mutPanel = reg('', 'div', 'mutator-panel');
  mutPanel.append(
    makeMutatorGroup('mut-caches-group', 'caches', ['off', 'standard', 'chaos'], 'standard'),
    makeMutatorGroup('mut-disasters-group', 'disasters', ['off', 'rare', 'standard', 'chaos'], 'rare')
  );
  mutatorsHost.appendChild(mutPanel);
  mutatorsPane.appendChild(mutatorsHost);
  rulesCol.append(leftTabs, setupPane, mutatorsPane);

  const footer = reg('', 'footer', 'fs-ft lobby-actions');
  const btnResumeSkirmish = reg('btn-resume-skirmish', 'button', 'bt fs-resume');
  btnResumeSkirmish.hidden = true;
  const btnMpReady = reg('btn-mp-ready', 'button', 'bt mp-ready-btn');
  btnMpReady.hidden = true;
  const btnMpLaunch = reg('btn-mp-launch', 'button', 'bt pr fs-dep lobby-deploy-btn');
  btnMpLaunch.hidden = true;
  const readyCount = reg('mp-ready-count', 'span');
  readyCount.hidden = true;
  const guestWait = reg('mp-guest-wait-label', 'span');
  guestWait.hidden = true;
  footer.append(
    reg('lobby-summary-pill', 'div'),
    readyCount,
    guestWait,
    btnMpReady,
    btnMpLaunch,
    reg('btn-guided-skirmish', 'button', 'bt fs-guided'),
    btnResumeSkirmish,
    reg('btn-deploy-skirmish', 'button', 'bt pr fs-dep lobby-deploy-btn')
  );

  form.append(setupMpBarSlot, modeBrief, battlefieldCol, rosterCol, rulesCol, footer);
  matchSetup.append(setupHeader, form);

  // #front-maps
  const frontMaps = reg('front-maps', 'section', 'fm-subview maps-view');
  frontMaps.hidden = true;
  const mapsDetailMap = reg('maps-detail-map', 'div');
  mapsDetailMap.append(
    reg('maps-detail-preview', 'canvas'),
    reg('maps-detail-badge', 'span'),
    reg('maps-detail-name', 'div'),
    reg('maps-detail-tag', 'div'),
    reg('maps-detail-desc', 'p'),
    reg('maps-detail-specs', 'dl')
  );
  const procPanel = reg('lobby-procedural-panel', 'div');
  procPanel.hidden = true;
  const procSeed = reg('proc-seed', 'input', 'in');
  procSeed.value = '1337';
  procPanel.append(
    reg('proc-players-val', 'span'),
    makeSegGroup('proc-players-group', 'data-players', ['2', '3', '4', '6'], '2'),
    reg('proc-theme-val', 'span'),
    makeSegGroup(
      'proc-theme-group',
      'data-proc-theme',
      ['megacity', 'wasteland', 'acid_marsh', 'voltaic_caldera'],
      'megacity'
    ),
    reg('proc-theme-desc', 'p'),
    reg('proc-theme', 'select'),
    reg('proc-resources-val', 'span'),
    makeSegGroup('proc-resources-group', 'data-proc-resources', ['scarce', 'standard', 'rich', 'abundant'], 'standard'),
    reg('proc-resources', 'select'),
    reg('proc-urban-val', 'span'),
    makeSegGroup('proc-urban-group', 'data-proc-urban', ['sparse', 'standard', 'dense'], 'standard'),
    reg('proc-urban', 'select'),
    reg('proc-water-val', 'span'),
    makeSegGroup('proc-water-group', 'data-proc-water', ['dry', 'rivers', 'islands'], 'rivers'),
    reg('proc-water', 'select'),
    procSeed,
    reg('btn-proc-randomize', 'button', 'bt')
  );
  frontMaps.append(
    reg('btn-maps-back', 'button', 'front-back-btn maps-back-btn'),
    reg('maps-mode-badge', 'span'),
    reg('maps-shown-count', 'span'),
    reg('front-maps-top-chrome', 'div', 'front-top-chrome'),
    reg('maps-filter-players', 'div', 'seg maps-seg', { role: 'group' }),
    reg('maps-filter-biomes', 'div', 'seg maps-seg', { role: 'group' }),
    reg('lobby-map-cards', 'div', 'lobby-map-cards maps-gr', { role: 'listbox' }),
    mapsDetailMap,
    procPanel,
    reg('btn-maps-confirm', 'button', 'bt pr fs-dep maps-confirm-btn')
  );

  // #front-multiplayer
  const frontMp = reg('front-multiplayer', 'section', 'fm-subview mp-view');
  frontMp.hidden = true;
  const mpCallsign = reg('mp-callsign', 'input', 'in');
  mpCallsign.value = 'Commander';
  const mpOpenLobbies = reg('mp-open-lobbies', 'section');
  mpOpenLobbies.append(
    reg('mp-open-lobbies-count', 'span'),
    reg('mp-lobby-mode-filters', 'div', 'mp-chips', { role: 'group' }),
    reg('btn-mp-refresh-lobbies', 'button', 'bt'),
    reg('mp-open-lobbies-list', 'div')
  );
  frontMp.append(
    reg('btn-mp-back', 'button', 'front-back-btn mp-back-btn'),
    reg('front-mp-top-chrome', 'div', 'front-top-chrome'),
    mpCallsign,
    reg('mp-qm-size', 'div', 'seg mp-seg', { role: 'group' }),
    reg('btn-mp-quickmatch', 'button', 'bt pr mp-qm'),
    reg('btn-mp-host', 'button', 'bt mp-host-btn'),
    reg('mp-room-input', 'input', 'in'),
    reg('btn-mp-join', 'button', 'bt'),
    reg('btn-mp-sdp-toggle', 'button', 'mp-dis', { 'aria-expanded': 'false' }),
    reg('front-mp-sdp-slot', 'div'),
    mpOpenLobbies
  );

  skirmishDialog.append(frontMenu, matchSetup, frontMaps, frontMp);

  return { byId, get, skirmishDialog, storage: harness.storage, restore: harness.restore };
}

describe('Front End polish, keyboard, responsive & reduced-motion (#287)', () => {
  test('DOM ID contracts & single-instance shared chrome across all 4 front-end views', () => {
    const html = readRepoFile('index.html');
    const requiredIds = [
      'skirmish-dialog',
      'front-menu',
      'front-menu-top-chrome',
      'front-home',
      'front-continue',
      'btn-front-campaign',
      'btn-front-modes',
      'btn-front-multiplayer',
      'btn-front-settings',
      'front-modes',
      'btn-modes-back',
      'front-mode-list',
      'front-brief',
      'btn-front-match-setup',
      'btn-front-host-online',
      'match-setup',
      'btn-setup-back',
      'lobby-gamemode-toggle',
      'setup-top-chrome',
      'setup-mp-bar-slot',
      'mp-bar',
      'mp-live-bar',
      'mp-public-group',
      'setup-mp-sdp-slot',
      'mp-sdp-drawer',
      'lobby-mode-brief',
      'lobby-col-roster',
      'lobby-roster-comms-tabs',
      'tab-lobby-roster',
      'tab-lobby-comms',
      'lobby-roster-list',
      'lobby-faction-brief',
      'mp-chat-panel',
      'lobby-left-tabs',
      'tab-lobby-setup',
      'tab-lobby-mutators',
      'lobby-credits-group',
      'btn-deploy-skirmish',
      'front-maps',
      'btn-maps-back',
      'front-maps-top-chrome',
      'maps-filter-players',
      'maps-filter-biomes',
      'lobby-map-cards',
      'lobby-procedural-panel',
      'btn-maps-confirm',
      'front-multiplayer',
      'btn-mp-back',
      'front-mp-top-chrome',
      'mp-qm-size',
      'mp-lobby-mode-filters',
      'front-mp-sdp-slot',
    ];
    for (const id of requiredIds) {
      const matches = [...html.matchAll(new RegExp(`id="${id}"`, 'g'))];
      assert.equal(matches.length, 1, `index.html has exactly one #${id}`);
    }
    const home = html.slice(html.indexOf('id="front-home"'), html.indexOf('id="front-modes"'));
    const choices = [...home.matchAll(/<button\b[^>]*\bfm-home-choice\b[^>]*>/g)].map(
      ([tag]) => tag.match(/\bid="([^"]+)"/)?.[1]
    );
    assert.deepEqual(choices, ['btn-front-campaign', 'btn-front-modes', 'btn-front-multiplayer', 'btn-front-settings']);
    assert.doesNotMatch(home, /data-front-mode=|\bfm-mr\b/);
    assert.doesNotMatch(html, /id="btn-front-open-campaign"/);
    assert.doesNotMatch(
      html,
      /id="btn-deploy-skirmish"[^>]*\bautofocus\b/,
      'Deploy button does not steal focus from front-menu'
    );
  });

  test('Mode switching across all 6 modes, map pools, player counts, and presets', () => {
    // Map pools per mode
    const skirmishPool = getModeMapPool('skirmish');
    const siegePoolDefault = getModeMapPool('siege_protocol', { includeSkirmishMaps: false });
    const siegePoolExpanded = getModeMapPool('siege_protocol', { includeSkirmishMaps: true });
    const monolithPool = getModeMapPool('monolith_siege');
    const doomsdayPool = getModeMapPool('superweapon_race');
    const nomadicPool = getModeMapPool('nomadic_mcv');
    const gauntletPool = getModeMapPool('tactical_gauntlet');

    assert.equal(skirmishPool.allowsCustomSeed, true);
    assert.equal(siegePoolDefault.allowsCustomSeed, false);
    assert.equal(siegePoolExpanded.allowsCustomSeed, true);
    assert.ok(siegePoolExpanded.presetMaps.length > siegePoolDefault.presetMaps.length);
    assert.equal(monolithPool.allowsCustomSeed, true);
    assert.equal(doomsdayPool.allowsCustomSeed, true);
    assert.equal(nomadicPool.allowsCustomSeed, true);
    assert.equal(gauntletPool.allowsCustomSeed, false);
    assert.equal(gauntletPool.presetMaps.length, getMapsForMode('tactical_gauntlet').length);

    const dom = installFrontEndHarness();
    try {
      const dialogs = new DialogsController();
      dialogs.openSkirmish({ view: 'setup' });

      const expectedDeployLabels = {
        skirmish: 'Deploy Skirmish',
        siege_protocol: 'Deploy Siege',
        monolith_siege: 'Deploy Monolith Siege',
        superweapon_race: 'Deploy Doomsday',
        nomadic_mcv: 'Deploy Nomadic',
        tactical_gauntlet: 'Deploy Operation',
      };

      for (const mode of FRONT_MENU_MODES) {
        dialogs._selectGameMode(mode);
        assert.equal(dialogs._getLobbyGameMode(), mode);
        assert.equal(dom.skirmishDialog.dataset.gameMode, mode);
        assert.equal(dom.get('btn-deploy-skirmish').textContent, expectedDeployLabels[mode]);

        const modeTabs = dom.get('lobby-gamemode-toggle').querySelectorAll('[data-game-mode]');
        for (const tab of modeTabs) {
          const isCur = tab.dataset.gameMode === mode;
          assert.equal(tab.getAttribute('aria-selected'), String(isCur));
          assert.equal(tab.tabIndex, isCur ? 0 : -1);
        }
      }

      // Player counts & presets per mode
      dialogs._selectGameMode('skirmish');
      dialogs._selectMapCategory('6');
      assert.equal(dialogs._getActivePlayerCount(), 6);
      assert.deepEqual(
        dom.get('lobby-team-presets').children.map((b) => b.dataset.preset),
        ['ffa', '3v3', '2v2v2']
      );

      dialogs._selectGameMode('siege_protocol');
      assert.deepEqual(
        dom.get('lobby-team-presets').children.map((b) => b.dataset.siegePlayers),
        ['1', '2', '3', '4']
      );

      dialogs._selectGameMode('monolith_siege');
      assert.equal(dom.get('lobby-map-player-counts').hidden, false);
      assert.deepEqual(
        dom.get('lobby-team-presets').children.map((b) => b.dataset.monolithPreset),
        ['1v3', '2v2']
      );

      dialogs._selectGameMode('tactical_gauntlet');
      assert.equal(dom.get('gauntlet-coop-group').hidden, false);
      assert.equal(dom.get('gauntlet-coop-group').children[1].disabled, true);
    } finally {
      dom.restore();
    }
  });

  test('Full keyboard flows (boot -> Deploy, boot -> joined room), focus landing, roving tabindex & Escape chain', () => {
    const dom = installFrontEndHarness();
    try {
      dom.storage.setItem(TUTORIAL_SPOTLIGHT_KEY, 'played');
      const deployed: unknown[] = [];
      const dialogs = new DialogsController({
        onDeploy: (cfg) => deployed.push(cfg),
        onRefreshOpenLobbies: () => {},
      });

      // Home and Game Modes have independent keyboard lists.
      dialogs.openSkirmish({ view: 'menu' });
      const press = (key: string) =>
        (document.activeElement as unknown as FrontFakeElement).dispatchEvent({ type: 'keydown', key });
      assert.equal(document.activeElement?.id, 'btn-front-campaign');
      press('ArrowUp');
      assert.equal(document.activeElement?.id, 'btn-front-settings');
      press('ArrowDown');
      assert.equal(document.activeElement?.id, 'btn-front-campaign');
      press('End');
      assert.equal(document.activeElement?.id, 'btn-front-settings');
      press('Home');
      press('ArrowDown');
      assert.equal(document.activeElement?.id, 'btn-front-modes');
      press('Enter');
      assert.equal(dom.get('front-home').hidden, true);
      assert.equal(dom.get('front-modes').hidden, false);
      const modeRows = dom
        .get('front-mode-list')
        .querySelectorAll('.fm-mr')
        .filter((row) => !row.hidden);
      assert.equal(modeRows.length, FRONT_MENU_MODES.length);
      assert.equal(globalThis.document.activeElement as unknown, modeRows[0]);
      assert.equal(modeRows[0].dataset.frontMode, 'skirmish');

      // ArrowDown / End / Home / ArrowUp move between .fm-mr rows and update brief
      press('ArrowDown');
      assert.equal(globalThis.document.activeElement as unknown, modeRows[1]);
      assert.equal(dialogs.frontMenu.selectedMode, 'siege_protocol');

      press('End');
      assert.equal(globalThis.document.activeElement as unknown, modeRows.at(-1));
      assert.equal(dialogs.frontMenu.selectedMode, 'tactical_gauntlet');
      press('Home');
      press('ArrowUp');
      assert.equal(globalThis.document.activeElement as unknown, modeRows.at(-1));
      press('ArrowDown');
      assert.equal(globalThis.document.activeElement as unknown, modeRows[0]);
      assert.equal(dialogs.frontMenu.selectedMode, 'skirmish');
      press('Escape');
      assert.equal(dom.get('front-home').hidden, false);
      assert.equal(dom.get('front-modes').hidden, true);
      assert.equal(dom.get('command-menu-dialog').open, false);
      assert.equal(document.activeElement?.id, 'btn-front-modes');
      press('Enter');
      assert.equal(globalThis.document.activeElement as unknown, modeRows[0]);
      // A browser-generated dialog cancel (e.g. platform Back) has the same effect as Escape.
      assert.equal(dom.skirmishDialog.dispatchEvent('cancel'), false);
      assert.equal(dom.skirmishDialog.open, true);
      assert.equal(dom.get('command-menu-dialog').open, false);
      assert.equal(document.activeElement?.id, 'btn-front-modes');
      press('Enter');

      // Enter on mode row opens #match-setup and focuses first interactive control (#btn-setup-back)
      press('Enter');
      assert.equal(dialogs.frontViewHost.currentView, 'setup');
      assert.equal(globalThis.document.activeElement as unknown, dom.get('btn-setup-back'));

      // Roving tabindex on #lobby-gamemode-toggle with ArrowRight / Home
      const skirmishTab = dom.get('btn-gamemode-skirmish');
      skirmishTab.focus();
      skirmishTab.dispatchEvent({ type: 'keydown', key: 'ArrowRight' });
      assert.equal(dialogs._getLobbyGameMode(), 'siege_protocol');
      assert.equal(globalThis.document.activeElement as unknown, dom.get('btn-gamemode-siege'));
      assert.equal(dom.get('btn-gamemode-siege').tabIndex, 0);
      assert.equal(skirmishTab.tabIndex, -1);

      dom.get('btn-gamemode-siege').dispatchEvent({ type: 'keydown', key: 'Home' });
      assert.equal(dialogs._getLobbyGameMode(), 'skirmish');
      assert.equal(globalThis.document.activeElement as unknown, skirmishTab);

      // Roving tabindex across Credits & Rules segmented groups
      const creditsGroup = dom.get('lobby-credits-group');
      creditsGroup.children[1].click();
      assert.equal(creditsGroup.children[1].tabIndex, 0);
      assert.equal(creditsGroup.children[0].tabIndex, -1);
      creditsGroup.children[1].focus();
      creditsGroup.children[1].dispatchEvent({ type: 'keydown', key: 'ArrowRight' });
      assert.equal(dialogs.lobbyState.startingCredits, 3000);
      assert.equal(globalThis.document.activeElement as unknown, creditsGroup.children[2]);
      assert.equal(creditsGroup.children[2].tabIndex, 0);
      assert.equal(creditsGroup.children[1].tabIndex, -1);

      // Roving tabindex across Mutators segmented group (via ExpansionHud)
      const mutHost = dom.get('lobby-mutators-host');
      const cachesBtns = mutHost.querySelectorAll('.mutator-seg-btn');
      assert.equal(cachesBtns[1].tabIndex, 0);
      cachesBtns[1].focus();
      cachesBtns[1].dispatchEvent({ type: 'keydown', key: 'ArrowRight' });
      assert.equal(cachesBtns[2].classList.contains('active'), true);
      assert.equal(cachesBtns[2].tabIndex, 0);
      assert.equal(cachesBtns[1].tabIndex, -1);
      // Verify standalone ExpansionHud.bindMutators also preserves roving tabindex
      const standaloneExp = new ExpansionHud();
      standaloneExp.syncMutators(mutHost as unknown as HTMLElement, EXPANSION_MUTATOR_DEFAULTS);
      assert.equal(cachesBtns[1].tabIndex, 0);

      // Open #front-maps -> focus lands on #btn-maps-back -> Escape returns to #match-setup
      dom.get('btn-change-map').click();
      assert.equal(dialogs.frontViewHost.currentView, 'maps');
      assert.equal(globalThis.document.activeElement as unknown, dom.get('btn-maps-back'));

      // Roving tabindex on #maps-filter-players & #maps-filter-biomes
      const pFilters = dom.get('maps-filter-players').children;
      assert.equal(pFilters[0].tabIndex, 0);
      assert.equal(pFilters[1].tabIndex, -1);
      pFilters[0].focus();
      pFilters[0].dispatchEvent({ type: 'keydown', key: 'ArrowRight' });
      assert.equal(dialogs.frontMapBrowser.playerFilter, pFilters[1].getAttribute('data-player-filter'));

      // Escape closes the map selection and returns to setup.
      dom.skirmishDialog.dispatchEvent({ type: 'keydown', key: 'Escape' });
      assert.equal(dialogs.frontViewHost.currentView, 'setup');
      assert.equal(globalThis.document.activeElement as unknown, dom.get('btn-setup-back'));

      // Deploy from keyboard/submit closes dialog and invokes onDeploy
      dom.skirmishDialog.close('deploy');
      assert.equal(deployed.length, 1);

      // 2) Boot -> Multiplayer -> SDP Escape -> Joined Room
      dialogs.openSkirmish({ view: 'menu' });
      assert.equal(document.activeElement?.id, 'btn-front-campaign');
      press('ArrowDown');
      press('ArrowDown');
      assert.equal(document.activeElement?.id, 'btn-front-multiplayer');
      press('Enter');
      assert.equal(dialogs.frontViewHost.currentView, 'multiplayer');
      assert.equal(globalThis.document.activeElement as unknown, dom.get('btn-mp-back'));

      // Roving tabindex on #mp-qm-size
      const qmBtns = dom.get('mp-qm-size').children;
      assert.equal(qmBtns[0].tabIndex, 0);
      assert.equal(qmBtns[1].tabIndex, -1);
      qmBtns[0].focus();
      qmBtns[0].dispatchEvent({ type: 'keydown', key: 'ArrowRight' });
      assert.equal(dialogs.frontMultiplayer.getQuickMatchSize(), 2);
      assert.equal(qmBtns[1].tabIndex, 0);

      // Open Manual Link drawer while focused on toggle -> Escape closes drawer first, second Escape opens Command Menu
      const sdpToggle = dom.get('btn-mp-sdp-toggle');
      sdpToggle.focus();
      sdpToggle.click();
      assert.equal(dom.get('mp-sdp-drawer').hidden, false);
      dom.skirmishDialog.dispatchEvent({ type: 'keydown', key: 'Escape' });
      assert.equal(dom.get('mp-sdp-drawer').hidden, true);
      assert.equal(dialogs.frontViewHost.currentView, 'multiplayer');
      assert.equal(globalThis.document.activeElement as unknown, sdpToggle);

      dom.skirmishDialog.dispatchEvent({ type: 'keydown', key: 'Escape' });
      assert.equal(dom.get('command-menu-dialog').open, true);
      assert.equal(dialogs.frontViewHost.currentView, 'multiplayer');
      dom.get('btn-cmd-resume').click();
      dom.get('btn-mp-back').click();
      assert.equal(dialogs.frontViewHost.currentView, 'menu');
      assert.equal(document.activeElement?.id, 'btn-front-multiplayer');

      // Escape and MENU open the same surface, leaving the current view in place.
      for (const view of ['menu', 'setup'] as const) {
        dialogs.setFrontView(view);
        for (const origin of ['key', 'menu']) {
          if (origin === 'key') dom.skirmishDialog.dispatchEvent({ type: 'keydown', key: 'Escape' });
          else dom.get('btn-lobby-settings').click();
          assert.equal(dom.get('command-menu-dialog').open, true);
          assert.equal(dialogs.frontViewHost.currentView, view);
          dom.get('btn-cmd-resume').click();
          assert.equal(dom.get('command-menu-dialog').open, false);
        }
      }
      dom.get('btn-setup-back').click();
      assert.equal(dialogs.frontViewHost.currentView, 'menu');

      // Joined room: #lobby-roster-comms-tabs switches compact panel via keyboard & click
      dialogs.syncMultiplayerState({
        role: 'host',
        roomCode: 'MALF-2870',
        localTeam: 0,
        slots: Array.from({ length: 6 }, (_, i) => ({
          slotIndex: i,
          type: i === 0 ? 'human' : 'ai',
          name: i === 0 ? 'HostCmd' : `AI ${i + 1}`,
          faction: 'ironbloom',
          allianceTeam: i + 1,
          ready: true,
          colorIndex: i,
        })),
      });
      assert.equal(dialogs.frontViewHost.currentView, 'setup');
      assert.equal(dom.get('lobby-roster-comms-tabs').hidden, false);
      assert.equal(dom.get('lobby-col-roster').dataset.compactPanel, 'roster');
      const tabRoster = dom.get('tab-lobby-roster');
      const tabComms = dom.get('tab-lobby-comms');
      tabRoster.focus();
      tabRoster.dispatchEvent({ type: 'keydown', key: 'ArrowRight' });
      assert.equal(dom.get('lobby-col-roster').dataset.compactPanel, 'comms');
      assert.equal(tabComms.getAttribute('aria-selected'), 'true');
      assert.equal(tabComms.tabIndex, 0);
      assert.equal(tabRoster.tabIndex, -1);

      // Roving tabindex on #mp-public-group in room bar
      const pubBtns = dom.get('mp-public-group').children;
      assert.equal(pubBtns[1].tabIndex, 0);
      assert.equal(pubBtns[0].tabIndex, -1);

      // Online room with open #mp-sdp-drawer: Escape closes drawer first and stays in room
      const liveSdpBtn = dom.get('btn-mp-sdp-toggle-live');
      liveSdpBtn.focus();
      liveSdpBtn.click();
      assert.equal(dom.get('mp-sdp-drawer').hidden, false);
      dom.skirmishDialog.dispatchEvent({ type: 'keydown', key: 'Escape' });
      assert.equal(dom.get('mp-sdp-drawer').hidden, true);
      assert.equal(dialogs.frontViewHost.currentView, 'setup');
      assert.equal(globalThis.document.activeElement as unknown, liveSdpBtn);
      // Second Escape opens the same menu without leaving the online room.
      dom.skirmishDialog.dispatchEvent({ type: 'keydown', key: 'Escape' });
      assert.equal(dom.get('command-menu-dialog').open, true);
      assert.equal(dialogs.frontViewHost.currentView, 'setup');
    } finally {
      dom.restore();
    }
  });

  test('Roving tabindex & arrow-key navigation work across every front-end segmented group and guest focus landing', () => {
    const dom = installFrontEndHarness();
    try {
      const publicToggles: boolean[] = [];
      const dialogs = new DialogsController({
        onTogglePublicLobby: () => {
          publicToggles.push(true);
        },
      });
      dialogs.openSkirmish({ view: 'setup' });

      const verifyHorizontalRoving = (groupEl: FrontFakeElement, expectedNextFocusIdx?: number) => {
        const shown = () => groupEl.children.filter((b) => !b.hidden && !b.disabled);
        const btns = shown();
        const curIdx = btns.findIndex((b) => b.tabIndex === 0);
        assert.ok(curIdx >= 0, `${groupEl.id} has one button with tabIndex === 0`);
        for (let i = 0; i < btns.length; i++) {
          assert.equal(btns[i].tabIndex, i === curIdx ? 0 : -1, `${groupEl.id}[${i}] roving tabIndex`);
        }
        btns[curIdx].focus();
        btns[curIdx].dispatchEvent({ type: 'keydown', key: 'ArrowRight' });
        const nextIdx = expectedNextFocusIdx ?? (curIdx + 1) % btns.length;
        // The choice may have redrawn the group, so look at the buttons that are there now.
        const after = shown();
        assert.ok(
          (globalThis.document.activeElement as unknown) === after[nextIdx],
          `${groupEl.id} moves focus on ArrowRight`
        );
        assert.equal(after[nextIdx].tabIndex, 0);
        assert.equal(after[curIdx].tabIndex, -1);
      };

      // Skirmish 6P team presets
      dialogs._selectMapCategory('6');
      verifyHorizontalRoving(dom.get('lobby-team-presets'));

      // Siege Protocol rule groups
      dialogs._selectGameMode('siege_protocol');
      verifyHorizontalRoving(dom.get('siege-variant-group'));
      verifyHorizontalRoving(dom.get('siege-difficulty-group'));
      verifyHorizontalRoving(dom.get('siege-defeat-group'));

      // Monolith Siege rule groups + map player counts
      dialogs._selectGameMode('monolith_siege');
      verifyHorizontalRoving(dom.get('lobby-map-player-counts'));
      verifyHorizontalRoving(dom.get('monolith-role-group'));
      verifyHorizontalRoving(dom.get('monolith-duration-group'));
      verifyHorizontalRoving(dom.get('monolith-tier-group'));

      // Doomsday Protocol rule groups
      dialogs._selectGameMode('superweapon_race');
      verifyHorizontalRoving(dom.get('doomsday-cap-group'));
      verifyHorizontalRoving(dom.get('doomsday-pace-group'));
      verifyHorizontalRoving(dom.get('doomsday-wonder-group'));

      // Nomadic Protocol rule groups
      dialogs._selectGameMode('nomadic_mcv');
      verifyHorizontalRoving(dom.get('nomadic-depletion-group'));
      verifyHorizontalRoving(dom.get('nomadic-sudden-death-group'));
      verifyHorizontalRoving(dom.get('nomadic-cap-group'));

      // Tactical Gauntlet rule groups + 1P/2P coop group
      dialogs._selectGameMode('tactical_gauntlet');
      verifyHorizontalRoving(dom.get('gauntlet-loadout-group'));
      verifyHorizontalRoving(dom.get('gauntlet-difficulty-group'));
      assert.equal(dom.get('gauntlet-coop-group').children[0].tabIndex, 0);
      assert.equal(dom.get('gauntlet-coop-group').children[1].tabIndex, -1);

      // Map Browser filters + Custom Seed procedural segmented groups
      dialogs._selectGameMode('skirmish');
      dom.get('btn-change-map').click();
      verifyHorizontalRoving(dom.get('maps-filter-players'));
      verifyHorizontalRoving(dom.get('maps-filter-biomes'));
      dom.get('lobby-map-cards').querySelector('#btn-maps-custom-seed')?.click();
      verifyHorizontalRoving(dom.get('proc-players-group'));
      verifyHorizontalRoving(dom.get('proc-theme-group'));
      verifyHorizontalRoving(dom.get('proc-resources-group'));
      verifyHorizontalRoving(dom.get('proc-urban-group'));
      verifyHorizontalRoving(dom.get('proc-water-group'));

      // Multiplayer view mode filter chips
      dialogs.setFrontView('multiplayer');
      verifyHorizontalRoving(dom.get('mp-lobby-mode-filters'));

      // Joined room: #mp-public-group arrow key toggles public/private; guest lands focus on #btn-lobby-settings
      dialogs.syncMultiplayerState({
        role: 'host',
        roomCode: 'MALF-HOST',
        localTeam: 0,
        publicMode: false,
        slots: [
          {
            slotIndex: 0,
            type: 'human',
            name: 'Host',
            faction: 'ironbloom',
            allianceTeam: 1,
            ready: true,
            colorIndex: 0,
          },
          {
            slotIndex: 1,
            type: 'open',
            name: 'Open',
            faction: 'glassbone',
            allianceTeam: 2,
            ready: false,
            colorIndex: 1,
          },
        ],
      });
      const pubGroup = dom.get('mp-public-group');
      pubGroup.children[1].focus();
      pubGroup.children[1].dispatchEvent({ type: 'keydown', key: 'ArrowLeft' });
      assert.equal(publicToggles.length, 1);

      // Transition from menu -> guest room lands focus on first enabled visible control (#btn-lobby-settings, since back is hidden & mode tabs are disabled)
      dialogs.syncMultiplayerState({ role: 'offline', roomCode: '', slots: [] });
      dialogs.setFrontView('menu');
      dialogs.syncMultiplayerState({
        role: 'guest',
        roomCode: 'MALF-GST1',
        localTeam: 1,
        slots: [
          {
            slotIndex: 0,
            type: 'human',
            name: 'Host',
            faction: 'ironbloom',
            allianceTeam: 1,
            ready: true,
            colorIndex: 0,
          },
          {
            slotIndex: 1,
            type: 'human',
            name: 'Guest',
            faction: 'glassbone',
            allianceTeam: 2,
            ready: false,
            colorIndex: 1,
          },
        ],
      });
      assert.equal(dialogs.frontViewHost.currentView, 'setup');
      assert.equal(globalThis.document.activeElement?.id, 'btn-lobby-settings');
    } finally {
      dom.restore();
    }
  });

  test('Responsive CSS covers all 4 front-end views across all 6 breakpoints and keeps 1280x720 6P fit without roster scrollbars', () => {
    const responsive = readRepoFile('styles', 'hud', 'responsive.css');
    const breakpoints = [
      '@media (max-width: 1420px)',
      '@media (max-height: 850px)',
      '@media (max-width: 1180px)',
      '@media (max-width: 920px)',
      '@media (max-width: 720px)',
      '@media (max-width: 960px), (pointer: coarse) and (max-height: 540px)',
    ];
    const views = ['#front-menu', '#match-setup', '#front-maps', '#front-multiplayer'];

    for (const bp of breakpoints) {
      const block = extractMediaBlock(responsive, bp);
      for (const view of views) {
        assert.ok(block.includes(view), `${bp} includes rules for ${view}`);
      }
    }

    // 1280x720 (max-height: 850px): compact rows, zero roster scrollbar, Roster/Lobby Comms swap in online room
    const shortBlock = extractMediaBlock(responsive, '@media (max-height: 850px)');
    assert.match(shortBlock, /#lobby-roster-list\.fc-roster[\s\S]*overflow:\s*visible/);
    assert.match(
      shortBlock,
      /#match-setup\[data-room='true'\]\s+\.fc-roster-comms-tabs:not\(\[hidden\]\)\s*\{\s*display:\s*flex;/
    );
    assert.match(
      shortBlock,
      /#lobby-col-roster\[data-compact-panel='roster'\]\s+#mp-chat-panel\s*\{\s*display:\s*none;/
    );
    assert.match(
      shortBlock,
      /#lobby-col-roster\[data-compact-panel='comms'\]\s+#lobby-roster-list\s*\{\s*display:\s*none;/
    );

    // <= 920px: stacked columns, page scroll, roster never gets its own scrollbar
    const stackBlock = extractMediaBlock(responsive, '@media (max-width: 920px)');
    assert.match(stackBlock, /#match-setup \.fs-cols[\s\S]*grid-template-columns:\s*1fr/);
    assert.match(stackBlock, /#lobby-roster-list\.fc-roster[\s\S]*overflow:\s*visible/);
  });

  test('Reduced motion rules gate every front-end view, entrance, room bar, and SDP drawer cleanly', () => {
    const offGate = ":where(:root:not([data-reduced-motion='false']))";
    const files = [
      'styles/hud/lobbyEntrance.css',
      'styles/hud/frontMenu.css',
      'styles/hud/frontSetup.css',
      'styles/hud/lobbyMaps.css',
      'styles/hud/multiplayer.css',
    ];
    const combined = files.map((f) => readRepoFile(...f.split('/'))).join('\n');

    for (const target of [
      '#front-menu',
      '#match-setup',
      '#front-maps',
      '#front-multiplayer',
      '#mp-bar',
      '#mp-sdp-drawer',
    ]) {
      assert.ok(
        combined.includes(`${offGate} ${target}`) ||
          combined.includes(`${offGate} #skirmish-dialog.is-entering ${target}`),
        `@media (prefers-reduced-motion: reduce) covers ${target}`
      );
      assert.ok(
        combined.includes(`:root[data-reduced-motion='true'] ${target}`) ||
          combined.includes(`:root[data-reduced-motion='true'] #skirmish-dialog.is-entering ${target}`),
        `data-reduced-motion='true' covers ${target}`
      );
    }

    for (const file of files) {
      const css = readRepoFile(...file.split('/')).replace(/\/\*[\s\S]*?\*\//g, '');
      const head = '@media (prefers-reduced-motion: reduce) {';
      for (let i = css.indexOf(head); i >= 0; i = css.indexOf(head, i + 1)) {
        const block = extractMediaBlock(css.slice(i), head);
        for (const match of block.matchAll(/([^{}]+)\{[^{}]*\}/g)) {
          for (const sel of splitTopLevelSelectors(match[1])) {
            assert.ok(sel.startsWith(offGate), `${file}: "${sel}" must start with ${offGate}`);
          }
        }
      }
    }
  });

  test('CSS [hidden] always wins over front-end display rules and 1280px 6P steppers fit without truncation', () => {
    const mpCss = readRepoFile('styles', 'hud', 'multiplayer.css');
    const mapsCss = readRepoFile('styles', 'hud', 'lobbyMaps.css');
    const responsive = readRepoFile('styles', 'hud', 'responsive.css');

    // Specific high-specificity [hidden] conflicts fixed cleanly
    assert.match(mpCss, /#front-multiplayer \.mp-sdp-drawer:not\(\[hidden\]\)\s*\{/);
    assert.doesNotMatch(mpCss, /#front-multiplayer \.mp-sdp-drawer\s*\{/);
    assert.match(mpCss, /\.mp-sdp-drawer:not\(\[hidden\]\)\s*\{/);
    assert.match(mpCss, /\.fs-col-commanders #mp-chat-panel\.fc-chat:not\(\[hidden\]\)\s*\{/);
    assert.doesNotMatch(mpCss, /\.fs-col-commanders #mp-chat-panel\.fc-chat\s*\{[\s\S]*?display:\s*flex;/);
    assert.match(mpCss, /\.mp-pill\[hidden\]/);
    assert.match(mpCss, /#mp-snap-badge\[hidden\]/);
    assert.match(mpCss, /#front-multiplayer \.mp-sdp-drawer\[hidden\]/);
    assert.match(mpCss, /#mp-sdp-drawer\[hidden\]/);
    assert.match(mpCss, /\.fs-col-commanders #mp-chat-panel\.fc-chat\[hidden\]/);
    assert.match(mpCss, /#mp-chat-panel\[hidden\]/);
    assert.match(mapsCss, /\.lobby-select\[hidden\]/);

    // Audit all front-end CSS files: every selector setting display != none on a [hidden]-controllable
    // front-end container must either include :not([hidden]) or be beaten by a matching [hidden] { display: none } rule
    const frontCssFiles = [
      'styles/hud/multiplayer.css',
      'styles/hud/lobbyMaps.css',
      'styles/hud/lobbyRosterSettings.css',
      'styles/hud/frontMenu.css',
      'styles/hud/frontSetup.css',
      'styles/hud/responsive.css',
    ];
    type Specificity = readonly [number, number, number];
    const calcSpec = (sel: string): Specificity => {
      let s = sel.replace(/:where\([^)]*\)/g, '').replace(/:not\(([^)]*)\)/g, ' $1 ');
      const ids = (s.match(/#[\w-]+/g) || []).length;
      s = s.replace(/#[\w-]+/g, ' ');
      const clsAttr = (s.match(/\.[\w-]+|\[[^\]]+\]|:[a-zA-Z-]+(\([^)]*\))?/g) || []).length;
      s = s.replace(/\.[\w-]+|\[[^\]]+\]|:[a-zA-Z-]+(\([^)]*\))?/g, ' ');
      const tags = (s.match(/\b[a-zA-Z][\w-]*/g) || []).length;
      return [ids, clsAttr, tags];
    };
    const cmpSpec = (a: Specificity, b: Specificity): number => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
    const allRules: Array<{
      file: string;
      order: number;
      sel: string;
      display: string;
      important: boolean;
      spec: Specificity;
    }> = [];
    let order = 0;
    for (const file of frontCssFiles) {
      const clean = readRepoFile(...file.split('/')).replace(/\/\*[\s\S]*?\*\//g, '');
      for (const m of clean.matchAll(/([^{}@]+)\{([^{}]+)\}/g)) {
        const disp = /display\s*:\s*([^;!}]+)(!important)?/i.exec(m[2]);
        if (!disp) continue;
        for (const sel of splitTopLevelSelectors(m[1])) {
          allRules.push({
            file,
            order: order++,
            sel,
            display: disp[1].trim(),
            important: Boolean(disp[2]),
            spec: calcSpec(sel),
          });
        }
      }
    }
    const hiddenContainers = [
      { name: '#front-menu', tokens: ['#front-menu', '.front-menu'] },
      { name: '#match-setup', tokens: ['#match-setup', '.front-setup'] },
      { name: '#front-maps', tokens: ['#front-maps', '.maps-view', '.fm-subview'] },
      { name: '#front-multiplayer', tokens: ['#front-multiplayer', '.mp-view', '.fm-subview'] },
      { name: '#front-continue', tokens: ['#front-continue', '.fm-cont'] },
      { name: '#mp-bar', tokens: ['#mp-bar', '.mp-bar'] },
      { name: '#mp-live-bar', tokens: ['#mp-live-bar', '.mp-rb', '.mp-row'] },
      { name: '#mp-snap-badge', tokens: ['#mp-snap-badge', '.mp-pill'] },
      { name: '#mp-public-group', tokens: ['#mp-public-group', '.mp-rb-seg'] },
      { name: '#mp-sdp-drawer', tokens: ['#mp-sdp-drawer', '.mp-sdp-drawer'] },
      {
        name: '#lobby-roster-comms-tabs',
        tokens: ['#lobby-roster-comms-tabs', '.fc-roster-comms-tabs'],
      },
      { name: '#mp-chat-panel', tokens: ['#mp-chat-panel', '.mp-chat-panel', '.fc-chat'] },
      { name: '#lobby-faction-brief', tokens: ['#lobby-faction-brief', '.fc-fb'] },
      { name: '#lobby-setup-pane', tokens: ['#lobby-setup-pane', '.lobby-left-pane'] },
      { name: '#lobby-mutators-pane', tokens: ['#lobby-mutators-pane', '.lobby-left-pane'] },
      { name: '#maps-detail-map', tokens: ['#maps-detail-map', '.maps-detail-map'] },
      { name: '#lobby-procedural-panel', tokens: ['#lobby-procedural-panel', '.maps-proc-panel'] },
      { name: '.lobby-select', tokens: ['.lobby-select'] },
    ];
    for (const target of hiddenContainers) {
      const matchesTarget = (sel: string): boolean => {
        const last = sel.split(/\s+/).pop() || '';
        return target.tokens.some((tok) => last.includes(tok));
      };
      const showRules = allRules.filter(
        (r) => r.display !== 'none' && !r.sel.includes(':not([hidden])') && matchesTarget(r.sel)
      );
      const hideRules = allRules.filter(
        (r) =>
          r.display === 'none' &&
          r.sel.includes('[hidden]') &&
          !r.sel.includes(':not([hidden])') &&
          matchesTarget(r.sel)
      );
      assert.ok(hideRules.length > 0, `${target.name} has an explicit [hidden] { display: none } rule`);
      for (const show of showRules) {
        const beaten = hideRules.some(
          (hide) =>
            hide.important ||
            (!show.important &&
              (cmpSpec(hide.spec, show.spec) > 0 || (cmpSpec(hide.spec, show.spec) === 0 && hide.order > show.order)))
        );
        assert.ok(beaten, `${target.name}: "${show.sel}" (${show.file}) must not override [hidden]`);
      }
    }

    // 1280x720 (@media (max-width: 1420px)): wider team/role & difficulty stepper tracks and 18px chevrons
    const narrow1420 = extractMediaBlock(responsive, '@media (max-width: 1420px)');
    assert.match(
      narrow1420,
      /#match-setup \.fs-col-commanders \.lobby-slot-row\.fc-rr\s*\{[\s\S]*?grid-template-columns:\s*3px 18px minmax\(0,\s*1fr\) 138px 114px 102px;/
    );
    assert.match(narrow1420, /#match-setup \.fs-col-commanders \.fc-stp-btn\s*\{\s*width:\s*18px;\s*\}/);

    const short850 = extractMediaBlock(responsive, '@media (max-height: 850px)');
    assert.match(
      short850,
      /#match-setup\[data-room='true'\] #lobby-col-roster\[data-compact-panel='comms'\] \.fc-col-body\s*\{\s*overflow:\s*hidden;/
    );
  });

  test('Map Browser cancel reverts procedural edits even when procedural.enabled starts true, Siege clamps to 4P, and openMultiplayerJoin skips hidden focus', () => {
    const dom = installFrontEndHarness();
    try {
      const dialogs = new DialogsController();
      dialogs.openSkirmish({ view: 'setup' });

      const setSeedInput = (val: string) => {
        const seedEl = dom.get('proc-seed');
        seedEl.value = val;
        seedEl.dispatchEvent({ type: 'input', target: seedEl });
      };
      const assertProc = (players: number, seed?: number, theme?: string) => {
        assert.equal(dialogs.lobbyState.mapId, 'procedural');
        assert.equal(dialogs.lobbyState.procedural.enabled, true);
        assert.equal(dialogs.lobbyState.procedural.players, players);
        if (seed !== undefined) assert.equal(dialogs.lobbyState.procedural.seed, seed);
        if (theme !== undefined) assert.equal(dialogs.lobbyState.procedural.theme, theme);
      };

      // When procedural.enabled starts false, selecting Custom Seed + 6P and cancelling reverts everything
      assert.equal(dialogs.lobbyState.procedural.enabled, false);
      assert.equal(dialogs.lobbyState.mapId, 'rustbasin');
      dom.get('btn-change-map').click();
      dom.get('lobby-map-cards').querySelector('#btn-maps-custom-seed')?.click();
      dom.get('proc-players-group').querySelector('[data-players="6"]')?.click();
      dom.get('btn-maps-back').click();
      assert.equal(dialogs.lobbyState.procedural.enabled, false);
      assert.equal(dialogs.lobbyState.procedural.players, 2);
      assert.equal(dialogs.lobbyState.mapId, 'rustbasin');

      // Confirm a 2P Custom Seed first so procedural.enabled is ALREADY true before re-opening #front-maps
      dom.get('btn-change-map').click();
      dom.get('lobby-map-cards').querySelector('#btn-maps-custom-seed')?.click();
      setSeedInput('4242');
      dom.get('btn-maps-confirm').click();

      assertProc(2, 4242);
      const savedTeams = dialogs.lobbyState.slots.map((s) => s.allianceTeam);

      // Re-open #front-maps while procedural.enabled === true, mutate 6P + theme + seed, then cancel via Back
      dom.get('btn-change-map').click();
      assert.equal(dialogs.frontViewHost.currentView, 'maps');
      dom.get('proc-players-group').querySelector('[data-players="6"]')?.click();
      dom.get('proc-theme-group').querySelector('[data-proc-theme="acid_marsh"]')?.click();
      setSeedInput('99999');
      assert.equal(dialogs.lobbyState.procedural.players, 6);

      dom.get('btn-maps-back').click();
      assert.equal(dialogs.frontViewHost.currentView, 'setup');
      assertProc(2, 4242, 'megacity');
      assert.equal(dialogs.lobbyState.procedural.seedText, '4242');
      assert.equal(dom.get('proc-seed').value, '4242');
      assert.deepEqual(
        dialogs.lobbyState.slots.map((s) => s.allianceTeam),
        savedTeams
      );
      assert.equal(
        dom.get('proc-players-group').querySelector('[data-players="2"]')?.classList.contains('active'),
        true
      );
      assert.equal(
        dom.get('proc-players-group').querySelector('[data-players="6"]')?.classList.contains('active'),
        false
      );

      // Repeat mutation and cancel via Escape while #proc-seed is focused
      dom.get('btn-change-map').click();
      dom.get('proc-players-group').querySelector('[data-players="6"]')?.click();
      dom.get('proc-seed').focus();
      setSeedInput('77777');
      dom.skirmishDialog.dispatchEvent({
        type: 'keydown',
        key: 'Escape',
        target: dom.get('proc-seed'),
      });
      assert.equal(dialogs.frontViewHost.currentView, 'setup');
      assert.equal(dialogs.lobbyState.procedural.players, 2);
      assert.equal(dialogs.lobbyState.procedural.seed, 4242);
      assert.equal(dom.get('proc-seed').value, '4242');

      // Siege 4P clamping when restoring a saved procedural map whose players exceeded 4
      dialogs._selectGameMode('siege_protocol');
      dom.get('lobby-siege-include-skirmish').click();
      dom.get('btn-change-map').click();
      dom.get('lobby-map-cards').querySelector('#btn-maps-custom-seed')?.click();
      dom.get('btn-maps-confirm').click();
      assert.equal(dialogs.lobbyState.mapId, 'procedural');

      // Switch to Skirmish, set procedural to 6P, then switch back to Siege
      dialogs._selectGameMode('skirmish');
      dialogs.lobbyState.procedural.players = 6;
      dialogs._selectGameMode('siege_protocol');
      assertProc(4);
      assert.equal(
        dom.get('proc-players-group').querySelector('[data-players="4"]')?.classList.contains('active'),
        true
      );
      assert.equal(dom.get('proc-players-group').querySelector('[data-players="6"]')?.hidden, true);

      // openMultiplayerJoin lands on 'setup' and does not focus hidden #btn-mp-join or #mp-room-input
      dialogs.openMultiplayerJoin('MALF-4242');
      assert.equal(dialogs.frontViewHost.currentView, 'setup');
      assert.equal(dom.get('mp-room-input').value, 'MALF-4242');
      assert.notEqual(globalThis.document.activeElement as unknown, dom.get('btn-mp-join'));
      assert.notEqual(globalThis.document.activeElement as unknown, dom.get('mp-room-input'));
    } finally {
      dom.restore();
    }
  });
});
