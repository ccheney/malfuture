import { describe, test, vi } from 'vite-plus/test';
import assert from 'node:assert/strict';
import {
  MAPS,
  MAP_CATALOG,
  PROCEDURAL_OPTIONS,
  SIEGE_MAP_BY_ID,
  getMapsForMode,
  getSelectableMapPlayerCounts,
} from '../src/game/config.js';
import { generateMap } from '../src/game/mapGen.js';
import { DialogsController } from '../src/ui/dialogs.js';
import {
  buildBattlefieldSpecs,
  computeBiomeFilterOptions,
  computePlayerFilterOptions,
  formatMapPlayerBadge,
  getModeMapPool,
  mapMatchesPlayerFilter,
  stepModeMapPool,
} from '../src/ui/frontMapBrowser.js';
import { generateMapData, keepMap, mapKey, type MapRequest } from '../src/game/matchMap.js';
import { MODE_SETTING_FIELDS } from '../src/ui/lobbyModeBriefs.js';
import { drawWorldGraphDiagram } from '../src/ui/worldGraphDiagram.js';
import { writeOutTables } from '../vite.config.js';
import {
  buildModeToggleNav,
  installFrontHarness,
  overrideGlobals,
  readRepoFile,
  type FrontFakeElement,
} from './uiBatchHelpers.js';

function installMapBrowserHarness() {
  const { byId, reg, skirmishDialog, restore } = installFrontHarness({
    elementOpts: {
      width: 340,
      height: 340,
      nonBubblingTypes: new Set(['change', 'input', 'keydown', 'cancel']),
    },
  });
  const get = (id: string): FrontFakeElement => byId.get(id)!;
  const appendSpecs = (host: FrontFakeElement, specs: ReadonlyArray<readonly [string, string]>) => {
    for (const [id, tag] of specs) host.appendChild(reg(id, tag));
  };
  skirmishDialog.dataset.frontView = 'menu';

  const frontMenu = reg('front-menu', 'section');
  const menuChrome = reg('front-menu-top-chrome');
  appendSpecs(menuChrome, [
    ['lobby-history-badge', 'div'],
    ['btn-lobby-settings', 'button'],
  ]);
  frontMenu.append(menuChrome, reg('front-mode-list'), reg('front-brief', 'section'));

  const siegeIncWrap = reg('lobby-siege-include-wrap', 'label');
  siegeIncWrap.hidden = true;
  siegeIncWrap.appendChild(reg('lobby-siege-include-skirmish', 'input', 'fs-sw', { type: 'checkbox', role: 'switch' }));

  const colBf = reg('', 'section', 'fs-col fs-col-battlefield');
  colBf.appendChild(siegeIncWrap);
  appendSpecs(colBf, [
    ['lobby-map-pos', 'span'],
    ['lobby-map-preview', 'canvas'],
    ['lobby-preview-badge', 'span'],
    ['lobby-preview-name', 'div'],
    ['lobby-preview-tag', 'div'],
    ['lobby-preview-specs', 'dl'],
    ['lobby-preview-desc', 'p'],
    ['btn-map-prev', 'button'],
    ['btn-change-map', 'button'],
    ['btn-map-next', 'button'],
  ]);

  const matchSetup = reg('match-setup', 'div', 'front-setup');
  matchSetup.hidden = true;
  matchSetup.append(
    reg('btn-setup-back', 'button'),
    buildModeToggleNav(reg, { navCls: 'fs-mtabs', btnCls: 'fs-mtab', includeAriaSelected: true }),
    reg('setup-top-chrome'),
    reg('setup-mp-bar-slot'),
    reg('lobby-mode-brief', 'section'),
    colBf,
    reg('lobby-roster-list'),
    reg('lobby-team-presets'),
    reg('lobby-roster-count'),
    reg('lobby-credits-group'),
    reg('lobby-mutators-host'),
    reg('lobby-summary-pill'),
    reg('btn-guided-skirmish', 'button'),
    reg('btn-resume-skirmish', 'button'),
    reg('btn-deploy-skirmish', 'button')
  );

  const detailMap = reg('maps-detail-map', 'div');
  appendSpecs(detailMap, [
    ['maps-detail-preview', 'canvas'],
    ['maps-detail-badge', 'span'],
    ['maps-detail-name', 'div'],
    ['maps-detail-tag', 'div'],
    ['maps-detail-desc', 'p'],
    ['maps-detail-specs', 'dl'],
  ]);

  const procPanel = reg('lobby-procedural-panel', 'div');
  procPanel.hidden = true;
  const procPlayersGroup = reg('proc-players-group', 'div');
  for (const p of ['2', '3', '4', '6']) {
    procPlayersGroup.appendChild(reg('', 'button', 'bt lobby-seg-btn', { 'data-players': p }));
  }
  const addProcOption = (
    key: string,
    attr: string,
    items: ReadonlyArray<{ id: string }>,
    defaultVal: string,
    hasDesc = false
  ) => {
    const valEl = reg(`proc-${key}-val`, 'span');
    const grp = reg(`proc-${key}-group`, 'div');
    for (const item of items) {
      grp.appendChild(reg('', 'button', 'bt', { [attr]: item.id }));
    }
    const sel = reg(`proc-${key}`, 'select');
    sel.value = defaultVal;
    procPanel.append(valEl, grp);
    if (hasDesc) procPanel.appendChild(reg(`proc-${key}-desc`, 'p'));
    procPanel.appendChild(sel);
  };
  procPanel.append(reg('proc-players-val', 'span'), procPlayersGroup);
  addProcOption('theme', 'data-proc-theme', PROCEDURAL_OPTIONS.themes, 'megacity', true);
  addProcOption('resources', 'data-proc-resources', PROCEDURAL_OPTIONS.resources, 'standard');
  addProcOption('urban', 'data-proc-urban', PROCEDURAL_OPTIONS.urbanDensity, 'standard');
  addProcOption('water', 'data-proc-water', PROCEDURAL_OPTIONS.waterLevel, 'rivers');
  const procSeed = reg('proc-seed', 'input');
  procSeed.value = '1337';
  procPanel.append(procSeed, reg('btn-proc-randomize', 'button'));

  const frontMaps = reg('front-maps', 'section', 'fm-subview maps-view');
  frontMaps.hidden = true;
  appendSpecs(frontMaps, [
    ['btn-maps-back', 'button'],
    ['maps-mode-badge', 'span'],
    ['maps-shown-count', 'span'],
    ['front-maps-top-chrome', 'div'],
    ['maps-filter-players', 'div'],
    ['maps-filter-biomes', 'div'],
    ['lobby-map-cards', 'div'],
  ]);
  frontMaps.append(detailMap, procPanel, reg('btn-maps-confirm', 'button'));

  const frontMp = reg('front-multiplayer', 'section');
  frontMp.hidden = true;
  skirmishDialog.append(frontMenu, matchSetup, frontMaps, frontMp);

  return { byId, get, colBf, restore };
}

type CardGraphs = typeof import('../src/ui/presetCardGraphs.js');
const CARD_GRAPHS = '../src/ui/presetCardGraphs.js';

/** The card graphs as a build writes them out. */
let written: Promise<CardGraphs> | undefined;
const builtCardGraphs = () => (written ??= writeCardGraphs());

async function writeCardGraphs(): Promise<CardGraphs> {
  const code = await writeOutTables().load('C:\\any\\src\\ui\\presetCardGraphs.ts');
  return (await import(`data:text/javascript,${encodeURIComponent(code!)}`)) as CardGraphs;
}

const pendingCards = (dialogs: DialogsController) => dialogs._cardQueue.map((job) => job.mapId);

/** Opens the map browser with this answer to its download of the card graphs, on a clock that stands still. */
async function openBrowserWith(download: () => Promise<CardGraphs>) {
  const { dom, close } = await answerDownloadWith(download);
  const dialogs = new DialogsController();
  dialogs.openSkirmish({ view: 'setup' });
  dom.get('btn-change-map').click();
  return { dialogs, all: pendingCards(dialogs).length, close };
}

async function answerDownloadWith(download: () => Promise<CardGraphs>) {
  // An earlier test's download may still be on its way. It must not answer this one.
  await import('../src/ui/presetCardGraphs.js');
  vi.doMock(CARD_GRAPHS, download);
  const dom = installMapBrowserHarness();
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const close = () => {
    vi.useRealTimers();
    vi.doUnmock(CARD_GRAPHS);
    dom.restore();
  };
  return { dom, close };
}

const recordCalls = (said: string[]): ProxyHandler<object> => ({
  get:
    (_, name) =>
    (...args: unknown[]) =>
      void said.push(`${String(name)}(${JSON.stringify(args)})`),
  set: (_, name, value) => said.push(`${String(name)}=${value}`) > 0,
});

/** Asks for the small lobby picture of a map. `said` fills up when it is drawn, `made` when the page made its graph. */
function smallMap(dialogs: DialogsController, mapId: string) {
  const made: string[] = [];
  const make = dialogs._buildCardGraph;
  dialogs._buildCardGraph = function (...card) {
    if (!this._peekCardGraph(...card)) made.push(card[0]);
    return make.apply(this, card);
  };
  const said: string[] = [];
  const getContext = () => new Proxy({}, recordCalls(said));
  const canvas = { width: 136, height: 136, isConnected: true, getContext } as unknown as HTMLCanvasElement;
  dialogs._renderFrontThumbnail(mapId, canvas);
  return { said, made };
}

/** Everything a drawing asks of its canvas, in order. */
function drawnBy(draw: (ctx: CanvasRenderingContext2D) => void): string[] {
  const said: string[] = [];
  const ctx = new Proxy({}, recordCalls(said));
  draw(ctx as CanvasRenderingContext2D);
  return said;
}

describe('Issue #284: Battlefield column and full-screen map browser', () => {
  test('index.html, lobbyMaps.css, and lobbyModeBriefs.ts implement Battlefield column, Map Browser, no scrolling setup list, and reduced-motion gate', () => {
    const html = readRepoFile('index.html');
    const mapsCss = readRepoFile('styles', 'hud', 'lobbyMaps.css');

    // No scrolling map list in Setup (#lobby-map-tabs / #lobby-prebuilt-panel / #tab-map-* removed)
    assert.equal(html.includes('id="lobby-map-tabs"'), false);
    assert.equal(html.includes('id="lobby-prebuilt-panel"'), false);
    assert.equal(html.includes('id="tab-map-2p"'), false);

    // Tactical Gauntlet operation picker replaced by Battlefield pool
    assert.equal(html.includes('id="gauntlet-operation-group"'), false);
    assert.equal(MODE_SETTING_FIELDS.tactical_gauntlet.includes('gauntlet-operation'), false);

    // Battlefield column elements inside #match-setup
    for (const id of [
      'lobby-siege-include-skirmish',
      'lobby-map-pos',
      'lobby-map-preview',
      'lobby-preview-badge',
      'lobby-preview-name',
      'lobby-preview-tag',
      'lobby-preview-specs',
      'lobby-preview-desc',
      'btn-map-prev',
      'btn-change-map',
      'btn-map-next',
    ]) {
      assert.ok(html.includes(`id="${id}"`), `#${id} exists in index.html`);
    }

    // Full-screen Map Browser elements inside #front-maps
    for (const id of [
      'btn-maps-back',
      'front-maps-top-chrome',
      'maps-filter-players',
      'maps-filter-biomes',
      'lobby-map-cards',
      'maps-detail-preview',
      'lobby-procedural-panel',
      'proc-players-group',
      'proc-theme',
      'proc-resources',
      'proc-urban',
      'proc-water',
      'proc-seed',
      'btn-proc-randomize',
      'btn-maps-confirm',
    ]) {
      assert.ok(html.includes(`id="${id}"`), `#${id} exists in #front-maps`);
    }
    assert.ok(html.includes('SELECT BATTLEFIELD'));

    // CSS geometry & typography invariants
    assert.match(mapsCss, /#lobby-preview-name\s*\{[\s\S]*?font-size:\s*22px;/);
    assert.match(mapsCss, /\.lobby-preview-desc\s*\{[\s\S]*?--lobby-desc-lines:\s*2;/);
    assert.match(mapsCss, /\.maps-gr\s*\{[\s\S]*?grid-template-columns:\s*repeat\(5,\s*minmax\(0,\s*1fr\)\);/);
    assert.match(
      mapsCss,
      /\.maps-main\s*\{[\s\S]*?grid-template-columns:\s*minmax\(0,\s*968fr\)\s+minmax\(340px,\s*384fr\);/
    );

    // Reduced-motion CSS invariant
    const rmHead = '@media (prefers-reduced-motion: reduce) {';
    const rmStart = mapsCss.indexOf(rmHead);
    assert.ok(rmStart >= 0, 'lobbyMaps.css defines prefers-reduced-motion block');
    assert.match(mapsCss.slice(rmStart), /:where\(:root:not\(\[data-reduced-motion='false'\]\)\)/);
    assert.match(mapsCss, /:root\[data-reduced-motion='true'\]/);
  });

  test('pure pool, filter, spec, and step helpers match mode rules and Siege 4P cap', () => {
    const skirmishPool = getModeMapPool('skirmish');
    assert.equal(skirmishPool.presetMaps.length, 27);
    assert.equal(skirmishPool.allowsCustomSeed, true);

    const siegeDefault = getModeMapPool('siege_protocol', { includeSkirmishMaps: false });
    assert.equal(siegeDefault.presetMaps.length, 3);
    assert.equal(siegeDefault.allowsCustomSeed, false);

    const siegeExpanded = getModeMapPool('siege_protocol', { includeSkirmishMaps: true });
    assert.equal(siegeExpanded.presetMaps.length, 20);
    assert.equal(siegeExpanded.allowsCustomSeed, true);
    assert.equal(
      siegeExpanded.presetMaps.some((m) => m.players > 4),
      false,
      'Siege pool excludes 6P maps'
    );

    const gauntletPool = getModeMapPool('tactical_gauntlet');
    assert.equal(gauntletPool.presetMaps.length, 3);
    assert.equal(gauntletPool.allowsCustomSeed, false);

    // Specs: 4 for catalog maps, 2 (BIOME, TYPE) for mode maps
    const catalogSpecs = buildBattlefieldSpecs(MAP_CATALOG[0]);
    assert.deepEqual(
      catalogSpecs.map((s) => s.label),
      ['BIOME', 'VITRIX', 'URBAN', 'LAYOUT']
    );
    const siegeSpecs = buildBattlefieldSpecs(getMapsForMode('siege_protocol')[0]);
    assert.deepEqual(
      siegeSpecs.map((s) => s.label),
      ['BIOME', 'TYPE']
    );
    const procSpecs = buildBattlefieldSpecs(MAP_CATALOG[0], {
      isProcedural: true,
      procedural: {
        theme: 'acid_marsh',
        resources: 'rich',
        urbanDensity: 'dense',
        waterLevel: 'islands',
      },
    });
    assert.deepEqual(procSpecs, [
      { label: 'BIOME', value: 'Acid Marsh' },
      { label: 'VITRIX', value: 'Rich' },
      { label: 'URBAN', value: 'Dense' },
      { label: 'LAYOUT', value: 'Islands' },
    ]);

    // Player & biome cross-filters
    const pOpts = computePlayerFilterOptions(skirmishPool.presetMaps, 'all', 'megacity');
    assert.equal(pOpts[0].label, 'ALL');
    assert.equal(pOpts[0].count, skirmishPool.presetMaps.filter((m) => m.theme === 'megacity').length);
    const bOpts = computeBiomeFilterOptions(skirmishPool.presetMaps, '6', 'all');
    assert.equal(bOpts[0].count, 6);

    // Nomad multi-player map matches 2P, 4P, 6P
    const caravan = getMapsForMode('nomadic_mcv').find((m) => m.id === 'caravan_wastes')!;
    assert.equal(mapMatchesPlayerFilter(caravan, '2'), true);
    assert.equal(mapMatchesPlayerFilter(caravan, '3'), false);
    assert.equal(mapMatchesPlayerFilter(caravan, '4'), true);
    assert.equal(mapMatchesPlayerFilter(caravan, '5'), true);
    assert.equal(mapMatchesPlayerFilter(caravan, '6'), true);
    assert.equal(formatMapPlayerBadge(caravan), '2/4/5/6P');

    // Prev/Next wrapping
    const first = skirmishPool.presetMaps[0];
    const last = skirmishPool.presetMaps[skirmishPool.presetMaps.length - 1];
    assert.equal(stepModeMapPool(skirmishPool.presetMaps, first.id, -1)?.id, last.id);
    assert.equal(stepModeMapPool(skirmishPool.presetMaps, last.id, 1)?.id, first.id);
    assert.equal(stepModeMapPool(skirmishPool.presetMaps, 'procedural', 1)?.id, first.id);
  });

  test('closed-lobby match updates skip map generation until setup is opened', () => {
    const dom = installMapBrowserHarness();
    try {
      const dialogs = new DialogsController();
      const rendered: string[] = [];
      dialogs._renderMapPreviewCanvas = () => {
        rendered.push(dialogs.lobbyState.mapId);
        return null;
      };
      dialogs.setSkirmishOptions({ mapId: 'bridgehead' });
      assert.equal(dialogs.getSkirmishOptions().mapId, 'bridgehead');
      assert.deepEqual(rendered, []);
      dialogs.openSkirmish({ view: 'setup' });
      assert.deepEqual(rendered, ['bridgehead']);
      assert.equal(dom.get('lobby-map-cards').children.length, 0);
      dialogs.setSkirmishOptions({ mapId: 'caldera' });
      assert.deepEqual(rendered, ['bridgehead', 'caldera']);
      dom.get('btn-change-map').click();
      assert.equal(dom.get('lobby-map-cards').children.length, 28);
      assert.equal(dom.get('maps-detail-name').textContent, dom.get('lobby-preview-name').textContent);
      assert.deepEqual(rendered, ['bridgehead', 'caldera', 'caldera']);
    } finally {
      dom.restore();
    }
  });

  test('a chosen map is made by the worker, and the old picture stays up until it arrives', () => {
    const dom = installMapBrowserHarness();
    const asked: MapRequest[] = [];
    let worker!: Worker;
    const restoreWorker = overrideGlobals({
      Worker: class {
        constructor() {
          worker = this as unknown as Worker;
        }
        postMessage(request: MapRequest) {
          asked.push(request);
        }
        terminate() {}
      },
    });
    const reply = () => {
      const request = asked.at(-1)!;
      worker.onmessage?.({ data: { key: mapKey(...request), data: generateMapData(...request) } } as MessageEvent);
    };
    try {
      const dialogs = new DialogsController();
      const drawn: string[] = [];
      const lobbyCanvas = dom.get('lobby-map-preview') as unknown as HTMLCanvasElement;
      const detailCanvas = dom.get('maps-detail-preview') as unknown as HTMLCanvasElement;
      for (const [name, canvas] of Object.entries({ lobbyCanvas, detailCanvas })) {
        const ctx = canvas.getContext('2d')!;
        ctx.clearRect = () => void drawn.push(`${name} ${JSON.parse(dialogs._previewCacheKey!)[0]}`);
        canvas.getContext = (() => ctx) as unknown as HTMLCanvasElement['getContext'];
      }
      const askedFor = () => asked.map(([mapId]) => mapId);

      dialogs.openSkirmish({ view: 'setup' });
      assert.deepEqual([askedFor(), drawn], [['rustbasin'], []]);
      reply();
      assert.deepEqual(drawn, ['lobbyCanvas rustbasin']);

      // Two quick steps: the picture for the first is never drawn, because it is no longer the choice.
      dialogs.setSkirmishOptions({ mapId: 'bridgehead' });
      dialogs.setSkirmishOptions({ mapId: 'caldera' });
      assert.deepEqual([askedFor(), drawn.length], [['rustbasin', 'bridgehead'], 1]);
      reply();
      assert.deepEqual([askedFor(), drawn.length], [['rustbasin', 'bridgehead', 'caldera'], 1]);
      reply();
      assert.deepEqual(drawn.slice(1), ['lobbyCanvas caldera']);

      // Back to a map that is already made: drawn at once, and nobody is asked.
      dialogs.setSkirmishOptions({ mapId: 'rustbasin' });
      assert.deepEqual([asked.length, drawn.slice(2)], [3, ['lobbyCanvas rustbasin']]);

      // The browser's own canvas waits in the same way.
      dom.get('btn-change-map').click();
      drawn.length = 0;
      dom.get('lobby-map-cards').querySelector('[data-map-id="helios_commons"]')?.click();
      assert.deepEqual([asked.length, askedFor()[3], drawn], [4, 'helios_commons', []]);
      reply();
      assert.equal(drawn.length, 1);
      assert.equal(drawn[0], 'detailCanvas helios_commons');

      // A map that arrives after the choice has moved on to one already made stays off the canvas.
      drawn.length = 0;
      dom.get('lobby-map-cards').querySelector('[data-map-id="sunken_harbor"]')?.click();
      dom.get('lobby-map-cards').querySelector('[data-map-id="helios_commons"]')?.click();
      assert.deepEqual([asked.length, drawn.length], [5, 1]);
      reply();
      assert.equal(drawn.length, 1);

      // A worker that breaks hands the choice back to the page, which makes the map itself.
      drawn.length = 0;
      dom.get('lobby-map-cards').querySelector('[data-map-id="caldera"]')?.click();
      dom.get('lobby-map-cards').querySelector('[data-map-id="six_sector_ring"]')?.click();
      assert.deepEqual([asked.length, askedFor()[5]], [6, 'six_sector_ring']);
      drawn.length = 0;
      worker.onerror?.({} as ErrorEvent);
      assert.equal(drawn.length, 1);
      assert.equal(drawn[0], 'detailCanvas six_sector_ring');
      assert.equal(asked.length, 6);
    } finally {
      restoreWorker();
      dom.restore();
    }
  });

  test('Battlefield column Prev/Next, Siege switch, two-click Map Browser selection, Custom Seed, and Escape work end-to-end', () => {
    const dom = installMapBrowserHarness();
    try {
      const dialogs = new DialogsController();
      dialogs.openSkirmish({ isPauseMenu: false, view: 'setup' });

      // Initial Skirmish Battlefield column: 1 / 27, 4 catalog specs, full desc in title
      assert.equal(dom.get('lobby-map-pos').textContent, '1 / 27');
      assert.equal(dom.get('lobby-preview-name').textContent, 'Rustbasin Gulch');
      assert.equal(dom.get('lobby-preview-specs').children.length, 4);
      assert.equal(dom.get('lobby-preview-desc').title.length > 20, true);
      assert.equal(dom.get('lobby-siege-include-wrap').hidden, true);

      // Next / Prev step through Skirmish pool cleanly
      dom.get('btn-map-next').click();
      assert.equal(dialogs.lobbyState.mapId, 'bridgehead');
      assert.equal(dom.get('lobby-map-pos').textContent, '2 / 27');
      dom.get('btn-map-prev').click();
      assert.equal(dialogs.lobbyState.mapId, 'rustbasin');
      assert.equal(dom.get('lobby-map-pos').textContent, '1 / 27');

      // Two-click map selection via CHANGE MAP -> Map Browser -> Filter -> Card -> Confirm
      dom.get('btn-change-map').click();
      assert.equal(dialogs.frontViewHost.currentView, 'maps');
      assert.equal(dom.get('front-maps').hidden, false);
      assert.equal(dom.get('maps-shown-count').textContent, '27 OF 27 MAPS');

      // Custom Seed leads grid on Skirmish
      const cards = dom.get('lobby-map-cards').children;
      assert.equal(cards[0].dataset.mapId, 'procedural');
      assert.equal(cards.length, 28);

      // Filter to 6P maps
      dom.get('maps-filter-players').querySelector('[data-player-filter="6"]')?.click();
      assert.equal(dom.get('maps-shown-count').textContent, '6 OF 27 MAPS');

      // Click Six-Sector Ring card: previews in Detail panel without committing yet
      dom.get('lobby-map-cards').querySelector('[data-map-id="six_sector_ring"]')?.click();
      assert.equal(dom.get('maps-detail-name').textContent, 'Six-Sector Ring');
      assert.equal(dialogs.lobbyState.mapId, 'rustbasin');

      // Confirm Map commits selection and returns to Setup
      dom.get('btn-maps-confirm').click();
      assert.equal(dialogs.frontViewHost.currentView, 'setup');
      assert.equal(dialogs.lobbyState.mapId, 'six_sector_ring');
      assert.equal(dom.get('lobby-preview-name').textContent, 'Six-Sector Ring');
      assert.equal(dom.get('lobby-map-pos').textContent, '13 / 27');

      // Custom Seed card opens #lobby-procedural-panel with theme desc from PROCEDURAL_OPTIONS & dice roll
      dom.get('btn-change-map').click();
      dom.get('lobby-map-cards').querySelector('#btn-maps-custom-seed')?.click();
      assert.equal(dom.get('maps-detail-map').hidden, true);
      assert.equal(dom.get('lobby-procedural-panel').hidden, false);
      dom.get('proc-theme-group').querySelector('[data-proc-theme="acid_marsh"]')?.click();
      assert.equal(dom.get('proc-theme').value, 'acid_marsh');
      assert.equal(
        dom.get('proc-theme-desc').textContent,
        PROCEDURAL_OPTIONS.themes.find((t) => t.id === 'acid_marsh')?.desc
      );
      dom.get('btn-proc-randomize').click();
      const rolledSeed = dom.get('proc-seed').value;
      assert.ok(Number(rolledSeed) >= 10000);
      dom.get('btn-maps-confirm').click();
      assert.equal(dialogs.lobbyState.mapId, 'procedural');
      assert.equal(dialogs.lobbyState.procedural.enabled, true);
      assert.equal(dialogs.lobbyState.procedural.theme, 'acid_marsh');

      // Escape in 'maps' view returns cleanly to 'setup' without changing active map
      dom.get('btn-change-map').click();
      assert.equal(dialogs.frontViewHost.currentView, 'maps');
      dom.get('lobby-map-cards').querySelector('[data-map-id="caldera"]')?.click();
      dom.get('skirmish-dialog').dispatchEvent({ type: 'keydown', key: 'Escape', target: dom.get('skirmish-dialog') });
      assert.equal(dialogs.frontViewHost.currentView, 'setup');
      assert.equal(dialogs.lobbyState.mapId, 'procedural');

      // Siege Protocol: 1 / 3 -> SKIRMISH MAPS switch -> 1 / 20 (max 4P) + Custom Seed capped at 4P
      dom.get('btn-gamemode-siege').click();
      assert.equal(dom.get('lobby-siege-include-wrap').hidden, false);
      assert.equal(dom.get('lobby-map-pos').textContent, '1 / 3');
      assert.equal(dom.get('lobby-preview-specs').children.length, 2);
      dom.get('btn-change-map').click();
      assert.equal(dom.get('lobby-map-cards').querySelector('#btn-maps-custom-seed'), null);
      dom.get('btn-maps-back').click();

      dom.get('lobby-siege-include-skirmish').click();
      assert.equal(dom.get('lobby-map-pos').textContent, '1 / 20');
      dom.get('btn-change-map').click();
      const siegeCustom = dom.get('lobby-map-cards').querySelector('#btn-maps-custom-seed');
      assert.ok(siegeCustom, 'Custom Seed enabled when Siege Skirmish Maps is on');
      siegeCustom.click();
      assert.equal(dom.get('proc-players-group').querySelector('[data-players="6"]')?.hidden, true);
      dom.get('btn-maps-back').click();

      // Tactical Gauntlet: 3 operations, no Custom Seed, Prev/Next updates operationId
      dom.get('btn-gamemode-gauntlet').click();
      assert.equal(dom.get('lobby-map-pos').textContent, '1 / 3');
      assert.equal(dom.get('lobby-preview-specs').children.length, 2);
      dom.get('btn-map-next').click();
      assert.equal(dialogs.lobbyState.gauntletConfig?.operationId, 'gauntlet_cryo_pass');
      assert.equal(dom.get('lobby-map-pos').textContent, '2 / 3');
      dom.get('btn-change-map').click();
      assert.equal(dom.get('lobby-map-cards').querySelector('#btn-maps-custom-seed'), null);
      assert.equal(dom.get('lobby-map-cards').children.length, 3);
      dom.get('btn-maps-back').click();

      // Guest read-only locks Battlefield controls
      dialogs.setLobbyMode('multiplayer');
      dialogs.mpState.role = 'guest';
      dialogs._renderLobbyAll();
      assert.equal(dom.get('btn-change-map').disabled, true);
      assert.equal(dom.get('btn-map-prev').disabled, true);
      assert.equal(dom.get('btn-map-next').disabled, true);
    } finally {
      dom.restore();
    }
  });

  test('every card the browser can show is drawn from the build, just as its own map would draw it', async () => {
    const { presetCardGraphs } = await builtCardGraphs();
    const dom = installMapBrowserHarness();
    try {
      const dialogs = new DialogsController();
      dialogs._renderMapPreviewCanvas = () => null;
      // A whole map that is at hand draws its own card, so there must be none.
      for (const filler of ['a', 'b', 'c', 'd']) keepMap(filler, {} as never);
      const madeByPage: string[] = [];
      const shown = new Map<string, () => void>();
      const draw = dialogs._drawCardGraph;
      dialogs._drawCardGraph = function (job, graph) {
        const { siegeSplit, graphKey } = this._resolveMultiCountMapMeta(job.mapId, job.players);
        draw.call(this, job, graph);
        shown.set(graphKey, () => {
          const map = generateMap(job.mapId, undefined, { graphOnly: true, players: job.players, siegeSplit });
          const look = { width: 160, height: 160, drawBackdrop: true, compact: true, accentColor: graph.accentColor };
          const [ours, theirs] = [graph.data, map].map((data) =>
            drawnBy((ctx) => drawWorldGraphDiagram(ctx, data, look))
          );
          assert.ok(ours.length > 100, graphKey);
          assert.deepEqual(ours, theirs, graphKey);
        });
      };
      dialogs._presetCards = presetCardGraphs;

      const open = () => {
        dialogs.openSkirmish({ view: 'setup' });
        dom.get('btn-change-map').click();
        assert.deepEqual(pendingCards(dialogs), []);
        for (const filter of dom.get('maps-filter-players').querySelectorAll('[data-player-filter]')) {
          filter.click();
          assert.deepEqual(pendingCards(dialogs), []);
        }
        assert.ok(dom.get('lobby-map-cards').querySelectorAll('.is-pending').length === 0);
      };
      for (const mode of Object.keys(MODE_SETTING_FIELDS) as Array<keyof typeof MODE_SETTING_FIELDS>) {
        dialogs._selectGameMode(mode);
        open();
      }
      dialogs._selectGameMode('siege_protocol');
      dialogs._setIncludeSkirmishMaps(true);
      open();

      const { defender: d, attacker: a } = { defender: 'defender', attacker: 'attacker' } as const;
      for (const roles of [[d, a], [d, a, a], [d, d, a], [d, d, a, a], [d, a, a, a], []]) {
        dialogs._selectGameMode('monolith_siege');
        dialogs.openSkirmish({ view: 'setup' });
        for (const [i, slot] of dialogs.lobbyState.slots.entries()) slot.siegeRole = roles[i];
        dialogs.frontMapBrowser!.renderBrowser();
        assert.deepEqual(pendingCards(dialogs), []);
      }
      assert.deepEqual(madeByPage, []);
      // Nothing is missing, and nothing is downloaded that neither a card nor a small lobby map shows.
      const keys = new Set(shown.keys());
      for (const count of [1, 2, 3, 4, 5, 6]) {
        const lobby = {
          _getActivePlayerCount: () => count,
          _resolveMultiCountMapMeta: dialogs._resolveMultiCountMapMeta,
        };
        for (const id of Object.keys(MAPS)) {
          if (id !== 'procedural') keys.add(lobby._resolveMultiCountMapMeta(id).graphKey);
        }
      }
      assert.deepEqual([...keys].sort(), Object.keys(presetCardGraphs).sort());
      for (const { id } of MAP_CATALOG) {
        if (id !== 'procedural') assert.ok(shown.has(id) || getSelectableMapPlayerCounts(id), id);
      }
      for (const id of Object.keys(SIEGE_MAP_BY_ID)) assert.ok(shown.has(`${id}:4:1v3`), id);
      for (const compare of shown.values()) compare();
    } finally {
      dom.restore();
    }
  });

  test('cards whose graphs do not arrive are made by the page, one at a time, until they do', async () => {
    const built = await builtCardGraphs();
    const download = Promise.withResolvers<CardGraphs>();
    const { dialogs, all, close } = await openBrowserWith(() => download.promise);
    try {
      const made: string[] = [];
      const make = dialogs._buildCardGraph;
      dialogs._buildCardGraph = function (...card) {
        made.push(card[0]);
        return make.apply(this, card);
      };
      assert.ok(all > 20);
      await vi.advanceTimersByTimeAsync(300);
      assert.equal(pendingCards(dialogs).length, all, 'a short wait first');
      await vi.advanceTimersByTimeAsync(100 + 16);
      assert.equal(pendingCards(dialogs).length, all - 1);
      await vi.advanceTimersByTimeAsync(16);
      assert.equal(pendingCards(dialogs).length, all - 2);
      download.resolve(built);
      vi.useRealTimers();
      await vi.waitFor(() => assert.deepEqual(pendingCards(dialogs), []), 60_000);
      assert.equal(made.length, 2);
    } finally {
      close();
    }
  });

  test('a page that cannot download the card graphs makes its own without waiting', async () => {
    const { dialogs, all, close } = await openBrowserWith(() => Promise.reject(new Error('offline')));
    try {
      await dialogs._presetCardsLoading;
      await vi.advanceTimersByTimeAsync(16);
      assert.equal(pendingCards(dialogs).length, all - 1);
    } finally {
      close();
    }
  });

  test('a small lobby map is drawn from the build, and the page makes the same one if the download fails or is late', async () => {
    const built = await builtCardGraphs();
    const late = Promise.withResolvers<CardGraphs>();
    const pictures: string[][] = [];
    for (const [download, waitMs, madeByPage] of [
      [() => Promise.resolve(built), 0, []],
      [() => Promise.reject(new Error('offline')), 0, ['triad_foundry']],
      [() => late.promise, 400, ['triad_foundry']],
    ] as Array<[() => Promise<CardGraphs>, number, string[]]>) {
      const { close } = await answerDownloadWith(download);
      try {
        // A whole map that is at hand draws its own card, so there must be none.
        for (const filler of ['a', 'b', 'c', 'd']) keepMap(filler, {} as never);
        const dialogs = new DialogsController();
        const { said, made } = smallMap(dialogs, 'triad_foundry');
        if (waitMs) {
          await vi.advanceTimersByTimeAsync(waitMs - 100);
          assert.deepEqual(made, [], 'a short wait first');
          await vi.advanceTimersByTimeAsync(100);
        } else await dialogs.loadPresetCards();
        await vi.advanceTimersByTimeAsync(16);
        assert.deepEqual(made, madeByPage);
        assert.ok(said.length > 100);
        pictures.push(said);
      } finally {
        close();
      }
    }
    assert.deepEqual(pictures[1], pictures[0]);
    assert.deepEqual(pictures[2], pictures[0]);
  });

  test('the card graphs make way for the lobby background, unless a small map needs one first', async () => {
    const built = await builtCardGraphs();
    /** A lobby whose background picture has not arrived. */
    const openLobby = async () => {
      const download = vi.fn(() => Promise.resolve(built));
      const { close } = await answerDownloadWith(download);
      for (const filler of ['a', 'b', 'c', 'd']) keepMap(filler, {} as never);
      const dialogs = new DialogsController();
      const scene = Promise.withResolvers<void>();
      dialogs.lobbyStage.img = { complete: false, decode: () => scene.promise } as unknown as HTMLImageElement;
      void dialogs.loadPresetCardsAfterScene();
      await vi.advanceTimersByTimeAsync(1000);
      assert.equal(download.mock.calls.length, 0, 'the picture goes first');
      return { dialogs, download, scene, close };
    };
    const downloads = async (lobby: Awaited<ReturnType<typeof openLobby>>, act: () => void, waitMs = 0) => {
      try {
        act();
        await vi.advanceTimersByTimeAsync(waitMs);
        await vi.waitFor(() => assert.equal(lobby.download.mock.calls.length, 1));
      } finally {
        lobby.close();
      }
    };

    for (const arrives of [true, false]) {
      const lobby = await openLobby();
      await downloads(lobby, () => (arrives ? lobby.scene.resolve() : lobby.scene.reject(new Error('gone'))));
    }
    // The picture never comes.
    const lobby = await openLobby();
    await vi.advanceTimersByTimeAsync(2900);
    assert.equal(lobby.download.mock.calls.length, 0);
    await downloads(lobby, () => {}, 100);

    // The player points at a mode first. The line is slow, so its small map does not wait for the download.
    const early = await openLobby();
    early.download.mockReturnValue(new Promise(() => {}));
    try {
      const { made } = smallMap(early.dialogs, 'triad_foundry');
      await vi.advanceTimersByTimeAsync(16);
      assert.deepEqual(made, ['triad_foundry']);
      await vi.waitFor(() => assert.equal(early.download.mock.calls.length, 1));
    } finally {
      early.close();
    }
  });

  test('the page downloads the card graphs with the lobby, not with the game', () => {
    const sources = import.meta.glob<string>('../src/**/*.ts', { eager: true, query: '?raw', import: 'default' });
    const users = Object.entries(sources).filter(([, code]) => /['"][^'"]*\/presetCardGraphs\.js['"]/.test(code));
    assert.deepEqual(
      users.map(([file]) => file),
      ['../src/ui/dialogs/controller.ts']
    );
    assert.doesNotMatch(users[0][1], /from '[^']*presetCardGraphs\.js'/);
    assert.match(
      sources['../src/app/mount.ts'],
      /lobbyStage\.raise\(\);\s+void live\.dialogs\.loadPresetCardsAfterScene\(\);/
    );
  });
});
