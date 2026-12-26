// HUD redesign (#129, #130-#145): behaviour of the restyled HUD surfaces.
import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  HUDController,
  getCurrentOrderTarget,
  getOrderPathPoints,
  getProducerTab,
  getProducerTabForSelection,
} from '../src/ui/hud.js';
import { HudV2 } from '../src/ui/hudV2.js';
import { BUILDINGS, getDefName } from '../src/game/config.js';
import { Simulation } from '../src/game/simulation.js';
import { loadLocaleCatalog, setActiveCatalog, SUPPORTED_LOCALES } from '../src/i18n/index.js';
import { getEntityInspectorData, getMultiSelectionSummary } from '../src/game/entityStats.js';
import { HoloCommsController } from '../src/ui/holoComms.js';
import { DialogsController, getManualHotkeys, reducedMotionDataset } from '../src/ui/dialogs.js';
import {
  DEFAULT_SETTINGS,
  SETTINGS_STORAGE_KEY,
  loadStoredSettings,
  saveStoredSettings,
} from '../src/ui/settingsStore.js';
import { INTRO_SETTINGS_STORAGE_KEY } from '../src/ui/introSettings.js';
import { MinimapController, getDistrictStyleHex } from '../src/ui/minimap.js';
import {
  DEFAULT_KEYBINDS,
  KEYBINDS_STORAGE_KEY,
  createKeybindSync,
  getKeybindRefusal,
  isValidBindableKeyCode,
  normalizeKeybindMap,
  loadKeybindMap,
  resolveKeybindCollision,
  saveKeybindMap,
  type KeybindMap,
} from '../src/game/input.js';
import {
  COLORBLIND_MODES,
  getSemanticPalette,
  getTeamColor,
  setActiveColorblindMode,
  type ColorblindMode,
} from '../src/assets/palette.js';
import { Camera, CAMERA_DEFAULTS } from '../src/engine/camera.js';
import {
  advanceLobbySceneIndex,
  LOBBY_ENTRANCE_END_ANIMATIONS,
  LobbyStage,
  LOBBY_SCENE_STORAGE_KEY,
  LOBBY_SCENES,
  lobbySceneSources,
  readLobbySceneIndex,
} from '../src/ui/lobbyStage.js';
import {
  CINEMATIC_RETURN_GLIDE_DURATION_SEC,
  OPENING_GLIDE_DURATION_SEC,
  canCancelCameraGlide,
  createCameraGlide,
  isCameraGlideLocked,
  stepCameraGlide,
} from '../src/engine/cameraGlide.js';
import { createFakeElement, createMockStorage, type FakeElement, type MockStorage } from './testDom.js';
import { installPerfGovernorMockEnv, overrideGlobals, readRepoFile, splitTopLevelSelectors } from './uiBatchHelpers.js';

const rootDir = path.resolve(import.meta.dirname, '..');
const read = readRepoFile;

type InspectorSimArg = Parameters<typeof getEntityInspectorData>[0];

function findCssRuleBlock(css: string, sel: string): string {
  const at = css.indexOf(`\n${sel} {`);
  assert.ok(at >= 0, `${sel} rule`);
  return css.slice(at, css.indexOf('}', at));
}

function createRustbasinWithYard() {
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false });
  const yard = sim.buildings.find((b) => b.team === 0 && b.type === 'yard');
  assert.ok(yard, 'team 0 yard exists');
  return { sim, yard };
}

/** A localStorage stand-in shared by the settings, keybind, lobby and intro keys. */
function memoryStorage(seed: Record<string, string> = {}): MockStorage & { store: Map<string, string> } {
  const storage = createMockStorage();
  for (const [k, v] of Object.entries(seed)) storage.setItem(k, v);
  return Object.assign(storage, { store: storage._store });
}

/** A text node stand-in: `_setText` only writes `textContent`. */
const fakeEl = () => ({
  textContent: '',
  title: '',
  hidden: false,
  dataset: {} as Record<string, string | undefined>,
  classList: { toggle() {}, add() {}, remove() {}, contains: () => false },
  style: { setProperty() {} },
  setAttribute() {},
});

/** A HUDController with no DOM: only the fields the method under test reads. */
function bareHud(fields: Record<string, unknown> = {}) {
  const hud = Object.create(HUDController.prototype);
  hud._domCache = {};
  hud._activeFaction = 'ironbloom';
  return Object.assign(hud, fields);
}

test('the diplomacy drawer mounts outside the ribbon and is not clipped by it (#144)', () => {
  const hudV2 = read('src', 'ui', 'hudV2.ts');
  const mountLine = hudV2.split('\n').find((l) => l.includes('this._ensureDiplomacyDrawer('));
  assert.ok(mountLine, 'mount calls _ensureDiplomacyDrawer');
  assert.ok(!mountLine.includes('sysBarHost'), `drawer is not mounted into the ribbon: ${mountLine.trim()}`);
  assert.ok(!hudV2.includes("getElementById('hud-system-bar')"), 'hudV2 does not look up the ribbon controls');
  const css = read('styles', 'hudV2.css');
  const rule = css.match(/\n\.hudv2-diplomacy-drawer \{([^}]*)\}/);
  assert.ok(rule, 'drawer rule exists');
  assert.match(rule[1], /position:\s*fixed/);
  assert.ok(!css.includes('.hud-system-bar > .hudv2-diplomacy-drawer'), 'no rule for the old ribbon host');
});

test('the ribbon VTX rate returns to the income after storage stops being full (#131)', () => {
  const vtxRateEl = fakeEl();
  const hud = bareHud({ vtxRateEl, hudV2: { lastVtxPerMin: 440 } });
  const sim = { localTeam: 0, teams: [], buildings: [], units: [] };
  hud._updateEconomyAndPower(sim, {
    credits: 1500,
    storageCap: 1500,
    alloy: 0,
    alloyStorageCap: 600,
  });
  assert.equal(vtxRateEl.textContent, 'FULL');
  hud._updateEconomyAndPower(sim, {
    credits: 900,
    storageCap: 1500,
    alloy: 0,
    alloyStorageCap: 600,
  });
  assert.equal(vtxRateEl.textContent, '+440/m');
  // Only HUDController writes the ribbon figure.
  assert.ok(!read('src', 'ui', 'hudV2.ts').includes("'ribbon-vtx-rate'"));
});

test('Settings offers only the simulation speeds applySettings keeps (#138)', () => {
  const main = read('src', 'main.ts');
  // applySettings keeps 2 and turns every other value into 1.
  assert.match(main, /simSpeed: \(patch\.simSpeed \?\? settings\.simSpeed\) === 2 \? 2 : 1/);
  const supported = new Set([1, 2]);
  const offered = [...read('index.html').matchAll(/data-sim-speed="(\d+)"/g)].map((m) => Number(m[1]));
  assert.deepEqual(offered, [1, 2]);
  for (const v of offered) assert.ok(supported.has(v), `${v}× is applied as ${v}×`);
  // Each speed button starts with aria-pressed.
  for (const m of read('index.html').matchAll(/<button[^>]*data-sim-speed="\d+"[^>]*>/g)) {
    assert.match(m[0], /aria-pressed="(true|false)"/);
  }
});

test('Settings has no unsaved-changes counter: changes apply and save live (#138)', () => {
  const dialogs = read('src', 'ui', 'dialogs.ts');
  assert.ok(!dialogs.includes('bumpSettingsDirty'), 'no counter that only counts up');
  assert.ok(!dialogs.includes('UNSAVED CHANGE'));
  // applySettings saves every change.
  const main = read('src', 'main.ts');
  const apply = main.slice(main.indexOf('const applySettings'), main.indexOf('const applySettings') + 6000);
  assert.match(apply, /saveSettings\(\);/);
});

test('debrief rows: the local team is YOU, other humans by callsign, every team shown (#142)', async () => {
  const { getDebriefTeamRows } = await import('../src/ui/dialogs.js');
  const teams = [
    { id: 0, faction: 'ironbloom', isHuman: true, callsign: 'Vex' },
    { id: 1, faction: 'chitin', isHuman: true, callsign: '<img src=x onerror=alert(1)>' },
    { id: 2, faction: 'aurelia', isHuman: false },
    { id: 3, faction: 'glassbone', isHuman: false },
    { id: 4, faction: 'rustborn', isHuman: true, callsign: '' },
    { id: 5, faction: 'ironbloom', isHuman: false },
  ];
  const rows = getDebriefTeamRows(teams, 1);
  assert.equal(rows.length, 6, 'teams 5 and 6 are shown');
  assert.equal(rows.filter((r) => r.label.startsWith('YOU')).length, 1, 'one YOU');
  assert.ok(rows[1].label.startsWith('YOU · '), 'the local team is YOU');
  assert.ok(rows[0].label.startsWith('VEX · '), `other human by callsign: ${rows[0].label}`);
  assert.equal(rows[0].tone, 'is-human');
  assert.ok(rows[4].label.startsWith('COMMANDER 5 · '), 'human without a callsign');
  assert.ok(rows[5].label.startsWith('AI COMMANDER 6 · '));
  // Callsigns are text: the chips are written with textContent, never innerHTML.
  const dialogs = read('src', 'ui', 'dialogs.ts');
  const block = dialogs.slice(
    dialogs.indexOf('getDebriefTeamRows(Array'),
    dialogs.indexOf('getDebriefTeamRows(Array') + 400
  );
  assert.match(block, /chip\.textContent = row\.label/);
  assert.ok(!block.includes('innerHTML'));
  // main.ts passes the local team and the callsigns.
  const main = read('src', 'main.ts');
  assert.match(main, /localTeam,\n\s*teams: \(finishedSim\.teams/);
  assert.match(main, /callsign: t\.isHuman \? endgameCallsigns\[t\.id\]/);
});

test('toasts go to the toast stack and the alert button shows sim alerts only (#136)', async () => {
  const { getAlertButtonState, toastToneForMessage } = await import('../src/ui/hud.js');
  const pushed: unknown[][] = [];
  const hud = bareHud({ hudV2: { pushToast: (...args: unknown[]) => pushed.push(args) } });
  hud.showToast('⚠ BASE UNDER ATTACK — [B] JUMP', 4200);
  hud.showToast('Requires Vitrix Refinery', 2200);
  assert.deepEqual(
    pushed.map((p) => [p[0], p[2]]),
    [
      ['⚠ BASE UNDER ATTACK — [B] JUMP', 'alert'],
      ['Requires Vitrix Refinery', 'info'],
    ]
  );
  assert.equal(toastToneForMessage('$ INSUFFICIENT FUNDS'), 'warning');
  assert.equal(toastToneForMessage('✓ UNIT READY'), 'success');

  // No alert: the button is hidden whatever toasts are live.
  assert.deepEqual(getAlertButtonState(null, null), { hasAlert: false, urgent: false, text: '' });
  // A real attack is urgent and reads UNDER ATTACK beside the B keycap.
  assert.deepEqual(getAlertButtonState({ kind: 'attack', label: 'BASE UNDER ATTACK' }, null), {
    hasAlert: true,
    urgent: true,
    text: 'UNDER ATTACK',
  });
  assert.equal(
    getAlertButtonState(null, { type: 'popcap', message: 'Population Cap reached' }).text,
    'Population Cap reached'
  );
  assert.ok(!read('src', 'ui', 'hud.ts').includes('_toastMessage'), 'the alert button has no toast text source');
});

test('funds toasts name the item and both shortfalls, from the cost the sim charges (#133, #136)', async () => {
  const { computeBuildShortfall, formatFundsToastDetail, getEffectiveItemCost } = await import('../src/ui/hud.js');
  // A team with a cost multiplier: the sim charges getEffectiveCost on VTX and Alloy.
  const sim = {
    teams: [{ faction: 'chitin' }],
    getEffectiveCost: (_team: number, c: number) => Math.round(c * 0.85),
    strategy: { getDirectiveBonuses: () => ({ researchCostMult: 0.8 }) },
  };
  assert.deepEqual(getEffectiveItemCost(sim, 0, 'building', { cost: 1000, alloyCost: 100 }), {
    vtx: 850,
    alloy: 85,
  });
  assert.deepEqual(getEffectiveItemCost(sim, 0, 'unit', { cost: 600, alloyCost: 40 }), {
    vtx: 510,
    alloy: 34,
  });
  // Research: the directive multiplier on VTX, the base Alloy (queueResearch).
  assert.deepEqual(getEffectiveItemCost(sim, 0, 'research', { cost: 1000, alloyCost: 50 }), {
    vtx: 800,
    alloy: 50,
  });
  // 90 Alloy pays an 85-Alloy building: no shortfall shown although the base cost is 100.
  const eff = getEffectiveItemCost(sim, 0, 'building', { cost: 1000, alloyCost: 100 });
  assert.equal(computeBuildShortfall(eff.vtx, eff.alloy, 900, 90).isShort, false);
  const sf = computeBuildShortfall(eff.vtx, eff.alloy, 500, 20);
  assert.equal(formatFundsToastDetail('Brood Forge', sf), 'Brood Forge is short $350 and 65 Alloy.');

  const main = read('src', 'main.ts');
  assert.equal((main.match(/pushFundsToast\('(building|unit|research)'/g) || []).length, 3, 'one per kind');
  assert.ok(!main.includes('hud.showToast?.(detail'), 'the structure shortfall is shown once');
  const hud = read('src', 'ui', 'hud.ts');
  assert.ok(!/computeBuildShortfall\([^)]*def\.alloyCost/.test(hud), 'cards do not use the base Alloy cost');
});

test('power buttons have four distinct states and the cooldown fill starts full (#135)', async () => {
  const { getPowerButtonState } = await import('../src/ui/hud.js');
  assert.equal(getPowerButtonState(false, 0, 60, false).state, 'locked');
  assert.equal(getPowerButtonState(true, 0, 60, false).state, 'ready');
  assert.equal(getPowerButtonState(true, 0, 60, true).state, 'active');
  const cd = getPowerButtonState(true, 45, 45, false);
  assert.equal(cd.state, 'cooldown');
  assert.equal(cd.fillPct, 100, 'a 45 s reduced cooldown starts at 100%, not 75% of a 60 s base');

  // The sim reports the cooldown castPower sets.
  const { Simulation } = await import('../src/game/simulation.js');
  const { POWERS } = await import('../src/game/config.js');
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false });
  assert.equal(sim.getPowerFullCooldown(0, 'emp_shockwave'), POWERS.emp_shockwave.cooldown);
  sim.teams[0].research.add('upg_swarm_ai');
  assert.equal(
    sim.getPowerFullCooldown(0, 'emp_shockwave'),
    POWERS.emp_shockwave.reducedCooldown ?? POWERS.emp_shockwave.cooldown
  );

  // Cooldown is styled apart from locked: solid border, not the dashed locked look.
  const css = read('styles', 'hud', 'inspector.css');
  const rule = css.match(/\.power-btn\.cooldown,\s*\.power-btn\.cooldown:disabled \{([^}]*)\}/);
  assert.ok(rule, 'cooldown overrides the disabled look');
  assert.match(rule[1], /border-style:\s*solid/);
  assert.match(rule[1], /opacity:\s*1/);
});

test('surrender: one two-step control in the menu, hidden during replay playback (#143)', async () => {
  const { isCommandMenuSurrenderShown } = await import('../src/ui/dialogs.js');
  assert.equal(isCommandMenuSurrenderShown(true, true), true);
  assert.equal(isCommandMenuSurrenderShown(true, false), false, 'replay playback has no team to surrender');
  assert.equal(isCommandMenuSurrenderShown(false, true), false);
  const html = read('index.html');
  assert.equal((html.match(/id="btn-[a-z-]*surrender"/g) || []).length, 1, 'only #btn-surrender remains');
  assert.ok(!html.includes('btn-lobby-surrender'));
  assert.ok(!read('src', 'ui', 'dialogs.ts').includes('btnLobbySurrender'));
  assert.match(read('src', 'main.ts'), /canSurrender: !replayManager\.playback/);
});

test('build cards: one state per card from the classifier, each with its CSS look (#133)', async () => {
  const { getBuildCardState, formatRequirement } = await import('../src/ui/hud.js');
  const base = {
    kind: 'unit',
    prereqsMet: true,
    isDone: false,
    isPlacing: false,
    inProgress: false,
    isShort: false,
    isPopCapped: false,
  };
  const cases: Array<[Partial<typeof base>, string]> = [
    [{}, 'available'],
    [{ kind: 'building', isPlacing: true }, 'placing'],
    [{ kind: 'building', inProgress: true }, 'constructing'],
    [{ inProgress: true }, 'training'],
    [{ kind: 'research', inProgress: true }, 'training'],
    [{ isShort: true }, 'short'],
    [{ prereqsMet: false, isShort: true }, 'locked'],
    [{ kind: 'research', isDone: true, prereqsMet: false }, 'done'],
    [{ isPopCapped: true, isShort: true }, 'popcapped'],
  ];
  for (const [over, want] of cases) {
    assert.equal(getBuildCardState({ ...base, ...over }), want, JSON.stringify(over));
  }
  // Eight states from the classifier plus hover/focus in CSS make the board's nine.
  const css = read('styles', 'hud', 'commandDock.css');
  for (const sel of [
    '.prod-card:hover:not(:disabled)',
    '.prod-card:focus-visible:not(:disabled)',
    '.prod-card.lk',
    '.prod-card.pc',
    '.prod-card.ab',
    '.prod-card.na',
    '.prod-card.is-pop-capped',
    '.prod-card.research-done',
  ]) {
    assert.ok(css.includes(sel), `${sel} has a rule`);
  }
  const hud = read('src', 'ui', 'hud.ts');
  assert.match(hud, /btn\.dataset\.cardState = cardState/);
  // A single construction site has no ×1 badge; training queues show ×1 and up.
  assert.match(hud, /count > \(kind === 'building' \? 1 : 0\)/);
  // Requirement lines say met or not in words.
  assert.equal(formatRequirement('Vitrix Refinery', true, false), 'Vitrix Refinery ✓ MET');
  assert.equal(formatRequirement('Vitrix Refinery', false, false), 'Vitrix Refinery — NOT BUILT');
  assert.equal(formatRequirement('Sat Optics', false, true), 'Sat Optics — NOT RESEARCHED');
});

test("inspector: today's critical threshold, notes as descriptions, toned chips, REPAIR and SELL (#134)", async () => {
  const hud = read('src', 'ui', 'hud.ts');
  assert.match(hud, /hpRatio < 0\.3 \? ' crit pulse'/, 'critical stays below 30%');
  assert.ok(!/hpRatio < 0\.25/.test(hud));
  // Per-entity notes extend #inspector-desc and carry no instruction.
  assert.ok(!/inspectorHint\.textContent = extras\.hint/.test(hud));
  for (const src of [read('src', 'ui', 'hudV2.ts'), read('src', 'ui', 'expansionHud.ts')]) {
    for (const line of src.split('\n').filter((l) => /^\s*hint = /.test(l))) {
      assert.ok(!/SPRING MANUALLY|ADVANCE TO STAGE|RETURN CORE TO/.test(line), line.trim());
    }
  }
  // One tone per modifier kind.
  const { sim, yard } = createRustbasinWithYard();
  const tank = sim.spawnUnit(0, 'tank', yard.x + 8, yard.z + 8);
  assert.ok(tank, 'tank spawned');
  tank.vetRank = 1;
  tank.state = 'IDLE';
  tank.empTimer = 2;
  const tones = getEntityInspectorData(sim as unknown as InspectorSimArg, tank)
    .buffs.map((b) => b.tone)
    .filter((t): t is NonNullable<typeof t> => Boolean(t));
  for (const t of ['veterancy', 'idle', 'emp'] as const) assert.ok(tones.includes(t), `${t} chip: ${tones}`);
  const css = read('styles', 'hud', 'inspector.css');
  for (const t of ['veterancy', 'cover', 'repair', 'power', 'emp', 'harvest', 'idle']) {
    assert.ok(css.includes(`.insp-buff-chip[data-tone='${t}']`), `${t} tone styled`);
  }
  // Structure actions.
  const html = read('index.html');
  assert.ok(html.includes('id="cmd-repair"') && html.includes('id="cmd-sell"'));
  const main = read('src', 'main.ts');
  assert.match(main, /onCommandRepair: \(\) =>/);
  assert.match(main, /onCommandSell: \(\) =>/);
});

test('hotkey filter matches keys typed without spaces (#140)', async () => {
  const { MANUAL_HOTKEYS, filterManualHotkeys, getManualHotkeys } = await import('../src/ui/dialogs.js');
  const hits = filterManualHotkeys(MANUAL_HOTKEYS, 'wasd', 'ALL');
  assert.equal(hits.length, 1);
  assert.deepEqual(hits[0].keys, ['W A S D', 'Arrows']);
  assert.equal(filterManualHotkeys(MANUAL_HOTKEYS, 'qe', 'CAMERA').length, 1);
  // The Field Manual rows carry the faction's names (#125).
  const chitin = getManualHotkeys('chitin');
  assert.equal(chitin.length, MANUAL_HOTKEYS.length);
  assert.ok(!chitin.some((e) => /Hold Esc/.test(e.desc)), 'no instruction text');
});

test('tech tree: done research is its own state and the legend lists every state the graph shows (#139)', async () => {
  const { TECH_NODE_STATUSES, getTechNodeStatus } = await import('../src/ui/dialogs.js');
  const base = {
    prereqsMet: true,
    owned: false,
    placing: false,
    queued: false,
    researchDone: false,
  };
  const produced = new Set([
    getTechNodeStatus({ ...base, kind: 'building', owned: true }).status,
    getTechNodeStatus({ ...base, kind: 'building', placing: true }).status,
    getTechNodeStatus({ ...base, kind: 'building', queued: true }).status,
    getTechNodeStatus({ ...base, kind: 'building' }).status,
    getTechNodeStatus({ ...base, kind: 'building', prereqsMet: false }).status,
    getTechNodeStatus({ ...base, kind: 'research', researchDone: true }).status,
    getTechNodeStatus({ ...base, kind: 'research', queued: true }).status,
    getTechNodeStatus({ ...base, kind: 'power' }).status,
  ]);
  assert.deepEqual([...produced].sort(), [...TECH_NODE_STATUSES].sort());
  assert.equal(getTechNodeStatus({ ...base, kind: 'research', researchDone: true }).status, 'done');
  const html = read('index.html');
  const legend = html.slice(
    html.indexOf('class="tech-legend"'),
    html.indexOf('</div>', html.indexOf('class="tech-legend"'))
  );
  const pills = [...legend.matchAll(/class="ch tech-pill ([a-z-]+)"/g)].map((m) => m[1]);
  assert.deepEqual(pills, [...TECH_NODE_STATUSES]);
  const css = read('styles', 'hud', 'techTree.css');
  for (const st of TECH_NODE_STATUSES) {
    for (const sel of [`.tech-pill.${st}`, `.tech-graph-node.${st}`, `.tech-node-badge.${st}`]) {
      assert.ok(css.includes(`${sel} {`), `${sel} styled`);
    }
  }
});

test('with on-device AI off the debrief uses the offline grade and text (#142)', async () => {
  const { buildDeterministicOrbitalDebrief } = await import('../src/ai/localAi.js');
  const d = buildDeterministicOrbitalDebrief({
    victory: true,
    faction: 'chitin',
    durationSec: 600,
    enemiesDestroyed: 20,
  });
  assert.match(d.tacticalGrade, /^[SABCD]/);
  assert.equal(d.source, 'fallback');
  const main = read('src', 'main.ts');
  assert.match(main, /dialogs\.setEndgameDebrief\(\{ \.\.\.buildDeterministicOrbitalDebrief\(debriefSummary\) \}/);
});

test('command menu: six items that each open their surface, focus ring, Esc opens it (#143)', () => {
  const html = read('index.html');
  const menu = html.slice(
    html.indexOf('id="command-menu-dialog"'),
    html.indexOf('</dialog>', html.indexOf('id="command-menu-dialog"'))
  );
  const items = [...menu.matchAll(/id="(btn-cmd-[a-z]+)"/g)].map((m) => m[1]);
  assert.deepEqual(items, [
    'btn-cmd-resume',
    'btn-cmd-settings',
    'btn-cmd-saves',
    'btn-cmd-tech',
    'btn-cmd-manual',
    'btn-cmd-skirmish',
  ]);
  const dialogs = read('src', 'ui', 'dialogs.ts');
  for (const action of ['settings', 'saves', 'tech', 'manual', 'skirmish']) {
    assert.ok(dialogs.includes(`navTo('${action}')`), `${action} item navigates`);
    assert.ok(read('src', 'main.ts').includes(`action === '${action}'`), `main.ts opens ${action}`);
  }
  assert.match(dialogs, /this\.btnCmdResume\?\.addEventListener\(\s*'click',\s*\(\) => \{\s*dialog\.close\('resume'\)/);
  assert.match(read('styles', 'hud', 'modals.css'), /\.mi:focus-visible \{[^}]*inset 0 0 0 2px/);
  assert.match(read('styles', 'hud', 'commandDock.css'), /\.build-tab:focus-visible \{[^}]*inset 0 0 0 2px/);
  // Esc with nothing selected or pending opens the menu.
  const input = read('src', 'game', 'input.ts');
  assert.match(input, /\} else \{\s*this\.onOpenMenu\(\);\s*\}/);
  // A surface opened from the menu returns focus to MENU when it closes.
  assert.match(dialogs, /document\.addEventListener\(\s*'close'/);
});

test('the auto-tune pill names its level in every language and blames only the frame rate', async () => {
  const { updatePerfGovernorPill } = await import('../src/ui/hud.js');
  const { PerfGovernor, PERF_RELIEF_LEVELS } = await import('../src/engine/perfGovernor.js');
  const gov = new PerfGovernor();
  const nominal = gov.getReliefState();
  gov.destroy();
  const { pill, restore } = installPerfGovernorMockEnv();
  const lbl = { textContent: '' };
  const attrs: Record<string, string> = {};
  pill.querySelector = (sel: string) => (sel === '.perf-pill-dot' ? { className: '' } : lbl);
  pill.setAttribute = (name?: string, value?: string) => void (attrs[name ?? ''] = value ?? '');
  const seen = new Set<string>();
  try {
    for (const locale of SUPPORTED_LOCALES) {
      const catalog = await loadLocaleCatalog(locale);
      setActiveCatalog(locale, catalog);
      for (const level of [1, 2, 3, 4] as const) {
        // The state exactly as the governor reports it: it must not bring its own English words.
        const state = { ...nominal, ...PERF_RELIEF_LEVELS[level], pressureState: 'critical' as const };
        updatePerfGovernorPill(state, pill as unknown as HTMLElement);
        const tooltip = String(pill.dataset.tooltip);
        assert.equal(lbl.textContent, catalog['uiHud.perf.autoTune'].replace('{level}', String(level)));
        assert.ok(lbl.textContent.endsWith(String(level)), `${locale}: ${lbl.textContent}`);
        assert.ok(tooltip.includes(`DPR ×${PERF_RELIEF_LEVELS[level].dprScale.toFixed(2)}`), `${locale}: ${tooltip}`);
        assert.doesNotMatch(`${lbl.textContent} ${tooltip}`, /[{}]|critical|thermal/i);
        assert.equal(attrs['aria-label'], `${lbl.textContent}: ${tooltip}`);
        if (level === 1) seen.add(tooltip);
      }
    }
  } finally {
    setActiveCatalog('en', await loadLocaleCatalog('en'));
    restore();
  }
  assert.equal(seen.size, SUPPORTED_LOCALES.length, 'every language has its own tooltip');
});

test('PerfGovernor relief: the body carries levels 0 to 4 and every HUD blur drops (#145)', async () => {
  const { updatePerfGovernorPill } = await import('../src/ui/hud.js');
  const { pill, bodyDataset, restore } = installPerfGovernorMockEnv();
  try {
    updatePerfGovernorPill({ enabled: true, level: 4, pressureState: 'critical' }, pill as unknown as HTMLElement);
    assert.equal(bodyDataset.perfLevel, '4');
    assert.equal(pill.dataset.level, '2', 'the pill keeps two tones');
  } finally {
    restore();
  }
  const tokens = read('styles', 'hud', 'tokens.css');
  const relief = tokens.slice(tokens.indexOf("body[data-perf-level]:not([data-perf-level='0'])"));
  for (const sel of [
    '.pl',
    '.comic-panel',
    '.hudv2-directives-row',
    '.hudv2-doctrine-strip',
    '#cataclysm-banner',
    '#ascendance-banner',
  ]) {
    assert.ok(relief.slice(0, 400).includes(sel), `${sel} loses its blur under relief`);
  }
  // Reduced motion stops the boot splash too.
  const loading = read('styles', 'loading.css');
  const rm = loading.slice(loading.lastIndexOf('@media (prefers-reduced-motion: reduce)'));
  for (const sel of [
    '.boot-bg-img',
    '.boot-pulse-dot',
    '.boot-progress-fill::after',
    '.boot-eq-bars span',
    '.boot-start-wrap',
    '.boot-start-btn::after',
  ]) {
    assert.ok(rm.includes(sel), `${sel} stops under reduced motion`);
  }
  assert.ok(
    !/^\s*\.(cataclysm|ascendance)-banner,/m.test(read('styles', 'expansion.css')),
    'banner selectors use the ids'
  );
});

test('holo-comms has a seven-bar voice meter and holds still under reduced motion (#137)', () => {
  const holo = read('src', 'ui', 'holoComms.ts');
  const meter = holo.match(/<span class="holo-comms-meter"[^>]*>((?:<i><\/i>)+)<\/span>/);
  assert.ok(meter, 'meter markup');
  assert.equal((meter[1].match(/<i><\/i>/g) || []).length, 7);
  assert.match(holo, /matchMedia\('\(prefers-reduced-motion: reduce\)'\)/);
  assert.match(holo, /if \(!this\._reducedMotion\) this\._phase \+= dt;/);
  assert.match(read('styles', 'hud', 'holoComms.css'), /\.holo-comms-meter > i \{/);
});

test('the control kit has hover, focus, active and disabled states and five chip tones (#130)', () => {
  const tokens = read('styles', 'hud', 'tokens.css');
  for (const sel of [
    '.sw:hover:not(',
    '.sw:focus-visible',
    '.sw:active:not(',
    '.sw:disabled',
    '.rg:hover:not(:disabled)::-webkit-slider-thumb',
    '.rg:focus-visible',
    '.rg:active:not(:disabled)::-webkit-slider-thumb',
    '.rg:disabled',
    '.in:hover:not(',
    '.in:focus-visible',
    '.in:disabled',
    '.dd-opt:active:not(',
    ".dd-opt[aria-disabled='true']",
  ]) {
    assert.ok(tokens.includes(sel), `${sel} is styled`);
  }
  for (const tone of ['neutral', 'info', 'ok', 'warn', 'alert']) {
    assert.match(tokens, new RegExp(`\\.ch\\.ch-${tone} \\{`), `chip tone ${tone}`);
  }
});

test('the ribbon uses the tooltip plate, keys as keycaps, and no native title (#130)', async () => {
  const { getRibbonTip } = await import('../src/ui/hud.js');
  const html = read('index.html');
  const ribbon = html.slice(
    html.indexOf('<header id="tactical-strip"'),
    html.indexOf('</header>', html.indexOf('<header id="tactical-strip"'))
  );
  assert.equal((ribbon.match(/\stitle="/g) || []).length, 0, 'no native title in the ribbon');
  assert.ok((ribbon.match(/\sdata-tip="/g) || []).length >= 15);
  assert.doesNotMatch(ribbon, /Click to open|Hold V or Click|\(Space \/ P\)/);
  assert.match(ribbon, /id="btn-voice-ptt"[^>]*data-tip-keys="`"/);
  assert.deepEqual(getRibbonTip({ tip: 'Pause / Resume', tipKeys: 'SPACE P' }), {
    title: 'Pause / Resume',
    detail: '',
    keys: ['SPACE', 'P'],
  });
  assert.match(read('src', 'ui', 'hud.ts'), /querySelectorAll<HTMLElement>\('#tactical-strip \[data-tip\]'\)/);
});

test('no title or subhint tells the player what to press (#129)', () => {
  const html = read('index.html');
  for (const text of [
    'Hold Esc to exit fullscreen when key lock is active',
    'Click or B',
    'Ctrl+1 to assign',
    'Click to open Black-Market Exchange',
    'Hold V or Click',
    'Click to copy Room Code',
  ]) {
    assert.ok(!html.includes(text), `"${text}" is gone`);
  }
  assert.doesNotMatch(read('src', 'ui', 'hudV2.ts'), /to assign\)/);
  assert.match(html, /id="alert-ticker"[^>]*aria-keyshortcuts="B"/);
});

test('layout: settings status is a short state, the inspector has no fixed height, and 1280 fits the dock (#138, #145)', async () => {
  const { getNativeRtsStatusText } = await import('../src/ui/dialogs.js');
  const states = [
    {},
    { enabled: true },
    { enabled: true, fullscreen: true },
    { enabled: true, fullscreen: true, keyboardLocked: true },
    { enabled: true, fullscreen: true, pointerLocked: true },
  ].map(getNativeRtsStatusText);
  assert.deepEqual(states, [
    'OFF',
    'ON · WINDOWED',
    'FULLSCREEN · UNLOCKED',
    'LOCKED · KEYS',
    'LOCKED · KEYS + CURSOR',
  ]);
  for (const s of states) assert.ok(s.length <= 24 && !/PRESS|CLICK/.test(s), s);

  const inspector = read('styles', 'hud', 'inspector.css');
  const card = inspector.slice(
    inspector.indexOf('.inspector-card {'),
    inspector.indexOf('}', inspector.indexOf('.inspector-card {'))
  );
  // No fixed height: the card grows to fit what it shows (owner: no scrolling in this window).
  assert.doesNotMatch(card, /\n\s*(height|max-height|min-height):/);
  const responsive = read('styles', 'hud', 'responsive.css');
  const narrow = responsive.slice(
    responsive.indexOf('@media (max-width: 1420px)'),
    responsive.indexOf('@media (max-height: 850px)')
  );
  // Only its width narrows at 1420 and below.
  assert.doesNotMatch(narrow, /\.inspector-card \{[^}]*height/);
  assert.match(narrow, /\.inspector-card \{\s*width: 420px;\s*\}/);
  assert.doesNotMatch(narrow, /\.inspector-emblem-wrap/);
  assert.match(inspector, /\.inspector-emblem-wrap \{[^}]*width: 56px;\s*height: 56px;/);
  assert.match(read('styles', 'hud', 'topbar.css'), /flex: 0 1 140px;\s*\/\*[^*]*\*\/\s*min-width: max-content;/);
});

test('optional fixes: valid alloy button markup, quiet status chips, no dead progress layer, fonts ship once (#130, #131, #133)', () => {
  const html = read('index.html');
  const alloy = html.slice(
    html.indexOf('<button type="button" id="btn-alloy-market"'),
    html.indexOf('</button>', html.indexOf('id="btn-alloy-market"'))
  );
  assert.doesNotMatch(alloy, /<div/);
  assert.doesNotMatch(html, /id="hud-status-chips"[^>]*role="status"/);
  assert.ok(!read('src', 'ui', 'hud.ts').includes("'prod-progress'"));
  assert.match(read('vite.config.ts'), /parts\[0\] === 'fonts' && name\.endsWith\('\.woff2'\)\) return false;/);
});

test('per-frame HUD work: the tab rail is looked up once and the debug panel writes text only (#132)', () => {
  const hud = read('src', 'ui', 'hud.ts');
  assert.match(hud, /this\._tabRail \?\?= Array\.from\(document\.querySelectorAll<HTMLElement>\('\.build-tab'\)/);
  assert.doesNotMatch(hud, /simEl\.innerHTML|renderEl\.innerHTML/);
  assert.doesNotMatch(read('src', 'ui', 'hudV2.ts'), /getElementById\('ribbon-vtx-rate'\)/);
});

test('saves and replay bar: no drop sentence or placeholder, SAVED chip, progress with elapsed and total, POV by player and faction (#141)', async () => {
  const { getReplayPovLabel, getReplayProgress } = await import('../src/ui/dialogs.js');
  const html = read('index.html');
  assert.ok(!html.includes('saves-replay-drop-hint'));
  assert.ok(!html.includes('onto this window'));
  assert.doesNotMatch(html, /id="save-slot-name-input"[^>]*placeholder=/);
  assert.match(html, /<label class="lb saves-label" for="save-slot-name-input"(?:\s+[^>]*)?>/);
  const dialogs = read('src', 'ui', 'dialogs.ts');
  assert.ok(!dialogs.includes('onto this window'));
  assert.match(dialogs, /chip\.className = 'ch ch-ok sl-chip';\s*chip\.textContent = 'SAVED';/);

  const bar = html.slice(
    html.indexOf('<div id="replay-playback-bar"'),
    html.indexOf('</div>\n\n      <!-- Debug Stats')
  );
  assert.equal((bar.match(/\sstyle="/g) || []).length, 0, 'no inline styles in the replay bar');
  for (const id of [
    'replay-elapsed',
    'replay-progress',
    'replay-progress-fill',
    'replay-total',
    'replay-pov-select',
    'btn-replay-exit',
  ]) {
    assert.ok(bar.includes(`id="${id}"`), id);
  }
  assert.deepEqual(getReplayProgress(75, 300), { elapsed: '01:15', total: '05:00', pct: 25 });
  assert.deepEqual(getReplayProgress(400, 300), { elapsed: '05:00', total: '05:00', pct: 100 });
  assert.deepEqual(getReplayProgress(10, 0), { elapsed: '00:10', total: '00:00', pct: 0 });

  assert.equal(getReplayPovLabel(0, 'ironbloom', 0), 'YOU · IRONBLOOM SYNDICATE');
  assert.match(getReplayPovLabel(1, 'glassbone', 0), /^P2 · [A-Z ]+$/);
  assert.equal(getReplayPovLabel('observer', undefined, 0), 'OBSERVER · ALL MAP');
  const main = read('src', 'main.ts');
  assert.ok(!main.includes('(FoW)'));
  const povKeys = main.slice(main.indexOf("replayPovListbox.addEventListener('keydown'"));
  assert.match(povKeys.slice(0, 1600), /e\.key === 'Escape'\) \{[^}]*e\.stopPropagation\(\);/);
  assert.match(povKeys.slice(0, 1800), /e\.key === 'Tab'\) \{[^}]*closeReplayPovMenu\(\);/);
  assert.match(main, /opt\.textContent = getReplayPovLabel\(i, teams\[i\]\?\.faction, youTeam\);/);
});

test('inspector: the command row sits outside the details, under them (#134)', () => {
  const html = read('index.html');
  const card = html.slice(
    html.indexOf('<section id="inspector-card"'),
    html.indexOf('</section>', html.indexOf('<section id="inspector-card"'))
  );
  const detailsStart = card.indexOf('<div class="inspector-details">');
  const actionsStart = card.indexOf('<div id="inspector-actions"');
  assert.ok(detailsStart > 0 && actionsStart > detailsStart);
  // Walk the details element to its closing tag: the command row must come after it.
  let depth = 0;
  let detailsEnd = -1;
  const tag = /<(\/?)div\b[^>]*>/g;
  tag.lastIndex = detailsStart;
  for (let m; (m = tag.exec(card));) {
    depth += m[1] ? -1 : 1;
    if (depth === 0) {
      detailsEnd = m.index;
      break;
    }
  }
  assert.ok(detailsEnd > 0 && actionsStart > detailsEnd, 'the command row is outside .inspector-details');
  for (const id of ['cmd-stance-agg', 'cmd-pack-yard', 'cmd-sell', 'cmd-power-toggle', 'cmd-repair']) {
    assert.ok(card.indexOf(`id="${id}"`) > actionsStart, `${id} sits in the pinned row`);
  }
  const css = read('styles', 'hud', 'inspector.css');
  assert.doesNotMatch(findCssRuleBlock(css, '.inspector-details'), /overflow/);
  assert.match(findCssRuleBlock(css, '.inspector-card > .inspector-actions'), /flex: none;/);
  assert.match(findCssRuleBlock(css, '.inspector-actions'), /flex-wrap: wrap;/);
  // Dynamic commands (yard upgrade, launchpad, lockdown, abilities) are appended to the pinned row.
  const hud = read('src', 'ui', 'hud.ts');
  assert.match(hud, /this\.inspectorActionsEl = document\.getElementById\('inspector-actions'\)/);
  assert.match(hud, /aw\.id = 'inspector-exp-actions';[\s\S]{0,80}cmdBar\.appendChild\(aw\);/);
});

test('JetBrains Mono ships once, as one variable @font-face with a weight range (#130)', () => {
  const tokens = read('styles', 'hud', 'tokens.css');
  const faces = tokens.match(/@font-face \{[^}]*font-family: 'JetBrains Mono';[^}]*\}/g) || [];
  assert.equal(faces.length, 1);
  assert.match(faces[0], /font-weight: 400 800;/);
  assert.match(faces[0], /jetbrains-mono-variable\.woff2/);
  assert.ok(!fs.existsSync(path.join(rootDir, 'assets', 'fonts', 'jetbrains-mono-700.woff2')));
});

test('inspector: each landmark tag is its own chip and ownership shows once (#134)', () => {
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false, seed: 4242 });
  const post = sim.worldMechanics.techLandmarks.find((l) => l.type === 'watch_post');
  assert.ok(post, 'watch_post landmark exists');
  post.owner = 0;
  post.captureTeam = -1;
  post.captureProgress = 0;

  const restore = overrideGlobals({
    document: { createElement: (tag: string) => createFakeElement(tag) },
  });
  try {
    const badges = createFakeElement('span');
    const hud = bareHud({ _expBadgesEl: badges, _lastMapObjKey: '' });
    hud._renderMapObjectInspector(sim, {
      selectedMapObject: { kind: 'tech_landmark', id: post.id },
    });

    const labels = badges.children.map((c) => c.textContent);
    assert.deepEqual(labels, ['ONLINE · YOUR CONTROL', 'TECH FACILITY', '10-TILE RADAR', 'SCOUT POST']);
    for (const chip of badges.children) {
      assert.equal(chip.tagName, 'SPAN');
      assert.ok(chip.className.split(' ').includes('ch'), `${chip.textContent} is a chip: ${chip.className}`);
    }
    assert.equal(labels.filter((l) => l.includes('YOUR CONTROL')).length, 1, 'ownership shows once');
  } finally {
    restore();
  }
  // The tag wrapper lays its chips out in the badge row instead of as inline text.
  assert.match(read('styles', 'hud', 'inspector.css'), /\.inspector-exp-badges \{\s*display: contents;/);
});

test('the opening camera glide always reaches the base, whatever the player does meanwhile', () => {
  const from = { x: 220, z: 210, height: CAMERA_DEFAULTS.defaultHeight + 16 };
  const to = { x: 60, z: 330, height: CAMERA_DEFAULTS.defaultHeight };
  const camera = Object.assign(new Camera(), { height: from.height, goalHeight: from.height });
  camera.jumpTo(from.x, from.z, true);
  const glide = createCameraGlide(from, to, OPENING_GLIDE_DURATION_SEC, true);

  assert.equal(isCameraGlideLocked(glide), true);
  assert.equal(canCancelCameraGlide(glide), false, 'a click, drag, key or wheel does not cancel the opening');
  assert.equal(canCancelCameraGlide(glide, true), true, 'loading a save still replaces it');

  // Paused: the glide holds where it is, and a pan made meanwhile does not move the view.
  stepCameraGlide(glide, camera, 0.5);
  const heldX = camera.targetX;
  camera.panBy(60, 60);
  camera.update(1 / 60);
  stepCameraGlide(glide, camera, 0);
  camera.update(1 / 60);
  assert.ok(Math.abs(camera.targetX - heldX) < 1e-9, 'a paused opening glide pins the camera');

  let done = false;
  let frames = 0;
  while (!done && frames < 600) {
    // The player's input between frames: drag pan, wheel zoom, Q/E turn and a minimap jump.
    camera.panBy(40, -25);
    camera.zoomBy(30);
    camera.nudgeYaw(0.3);
    camera.jumpTo(10, 10, true);
    done = stepCameraGlide(glide, camera, 1 / 60);
    camera.update(1 / 60);
    frames++;
  }
  assert.ok(done, 'the glide finishes');
  assert.ok(
    Math.abs(frames / 60 - (OPENING_GLIDE_DURATION_SEC - 0.5)) < 0.05,
    `runs its full length (${frames} frames)`
  );
  assert.ok(Math.abs(camera.targetX - to.x) < 1e-6 && Math.abs(camera.targetZ - to.z) < 1e-6, 'ends on the base');
  assert.ok(Math.abs(camera.height - to.height) < 1e-6, 'ends at the default height');
  assert.ok(Math.abs(camera.yaw - camera.defaultYaw) < 1e-9, 'Q/E cannot turn the view mid-glide');

  // The short return glide after a disaster cinematic stays interruptible.
  const back = createCameraGlide(to, from, CINEMATIC_RETURN_GLIDE_DURATION_SEC, false);
  assert.equal(canCancelCameraGlide(back), true);
  assert.equal(isCameraGlideLocked(back), false);

  // The match start makes the locked glide, and every user camera jump checks the lock first.
  const main = read('src', 'main.ts');
  assert.match(main, /createCameraGlide\([^;]*OPENING_GLIDE_DURATION_SEC,\s*true\s*\)/);
  assert.match(main, /createCameraGlide\([^;]*CINEMATIC_RETURN_GLIDE_DURATION_SEC,\s*false\s*\)/);
  assert.match(
    main,
    /const resolveLocalYardAndCancelGlide = \(\) => \{\s*if \([^\n]*isOpeningCameraHeld\(\)\) return null;/
  );
  assert.match(main, /const jumpToHomeYard = \(\) => \{\s*const resolved = resolveLocalYardAndCancelGlide\(\);/);
  for (const fn of ['jumpToAlert', 'jumpToHarvester']) {
    assert.match(main, new RegExp(`const ${fn} = \\(\\) => \\{\\s*if \\([^\\n]*isOpeningCameraHeld\\(\\)\\) return;`));
  }
  assert.match(main, /onPanCamera: \(wx: number, wz: number\) => \{\s*if \([^\n]*isOpeningCameraHeld\(\)\) return;/);
});

test('settings switches keep the knob inside the track when on', () => {
  const css = read('styles', 'hud', 'lobbyRosterSettings.css');
  const rule = (sel: string) => {
    const i = css.indexOf(`${sel} {`);
    assert.ok(i >= 0, `${sel} rule exists`);
    return css.slice(i, css.indexOf('}', i));
  };
  const px = (body: string, prop: string) =>
    Number(new RegExp(`(?:^|\\n)\\s*${prop}:\\s*(-?[\\d.]+)px`).exec(body)?.[1]);
  const track = rule('.pf-switch');
  const knob = rule('.pf-switch::after');
  const on = rule('.pf-switch:checked::after');
  const borderMatch = /border:\s*([\d.]+)px/.exec(track);
  assert.ok(borderMatch, 'track border exists');
  const inner = px(track, 'width') - 2 * Number(borderMatch[1]);
  const offInset = px(knob, 'left');
  assert.equal(
    px(on, 'left') + px(knob, 'width'),
    inner - offInset,
    'on, the knob sits as far in from the right as it does from the left off'
  );
  // Browsers without the native switch get the fallback class; it must not move the knob again.
  const fallback = rule('.pf-switch.pf-switch-fallback:checked::after');
  assert.doesNotMatch(fallback, /transform|left:/);
});

test('build cards: the pop badge is a corner tag and no later sheet covers the icon', () => {
  // The manifest's cascade order; a card rule in a later sheet silently overrides the dock's.
  const manifest = read('styles', 'hud.css');
  const sheets = [...manifest.matchAll(/@import '\.\/hud\/([\w-]+\.css)';/g)].map((m) => m[1]);
  const dockAt = sheets.indexOf('commandDock.css');
  assert.ok(dockAt >= 0, 'commandDock.css is in the manifest');

  const rulesFor = (css: string, selector: string): string[] => {
    const out: string[] = [];
    for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const sels = m[1].split(',').map((s) => s.trim());
      if (sels.includes(selector)) out.push(m[2]);
    }
    return out;
  };
  const props = (body: string): Record<string, string> =>
    Object.fromEntries(
      body
        .split(';')
        .map((d) => d.trim())
        .filter(Boolean)
        .map((d) => [d.slice(0, d.indexOf(':')).trim(), d.slice(d.indexOf(':') + 1).trim()])
    );

  // No sheet after the dock restyles a build card part
  for (const sheet of sheets.slice(dockAt + 1)) {
    const css = read('styles', 'hud', sheet);
    for (const m of css.matchAll(/([^{}]+)\{/g)) {
      assert.ok(
        !/\.prod-(card|thumb|art|pop|power|lock|queue)/.test(m[1]),
        `${sheet} restyles a build card: ${m[1].trim()}`
      );
    }
  }

  const dock = read('styles', 'hud', 'commandDock.css');
  const pop = rulesFor(dock, '.prod-pop-badge').map(props);
  assert.equal(pop.length, 1, 'one pop badge rule');
  assert.equal(pop[0].right, '3px');
  assert.equal(pop[0].bottom, '3px');
  assert.ok(!('top' in pop[0]) && !('left' in pop[0]) && !('inset' in pop[0]), 'anchored to one corner, not stretched');

  // The build time keeps the top-left corner to itself
  const power = props(rulesFor(dock, '.prod-power')[0]);
  assert.equal(power.left, '3px');
  assert.equal(power.top, '3px');

  // The pop-capped card keeps the dock's amber tag, with no dimming of the whole card
  const capped = props(rulesFor(dock, '.prod-card.is-pop-capped')[0]);
  assert.ok(!('opacity' in capped) && !('filter' in capped));
});

test('minimap: no decorative radar sweep turns over the map', () => {
  assert.ok(!read('index.html').includes('minimap-sweep'), 'the sweep element is gone');
  assert.ok(!read('styles', 'hud', 'commandDock.css').includes('.minimap-sweep'), 'and its rule');
  // The lobby still uses the shared keyframes
  assert.ok(read('styles', 'hud', 'tokens.css').includes('@keyframes sweep'));
});

test('queued orders: each dashed leg starts where the previous one ends', () => {
  const xz = (pts: ReadonlyArray<{ x: number; z: number }>) => pts.map((p) => [p.x, p.z]);
  // One move, then a Shift-queued point: the move is the live goal, the queued point follows it.
  const moving = {
    x: 52,
    z: 330,
    state: 'MOVING',
    moveGoal: { x: 40, z: 300 },
    waypoints: [{ x: 75, z: 290 }],
  };
  assert.deepEqual(xz(getOrderPathPoints(moving)), [
    [52, 330],
    [40, 300],
    [75, 290],
  ]);
  const attackMove = {
    ...moving,
    state: 'ATTACK_MOVE',
    waypoints: [
      { x: 75, z: 290 },
      { x: 60, z: 340 },
    ],
  };
  assert.deepEqual(xz(getOrderPathPoints(attackMove)), [
    [52, 330],
    [40, 300],
    [75, 290],
    [60, 340],
  ]);
  // An attack with a point queued behind it: the line runs to the target where it is now, not to the move goal
  // left over from an earlier order. A target that is gone drops that leg.
  const tank = { id: 40, x: 64, z: 310 };
  const sim = {
    units: [tank],
    buildings: [{ id: 50, type: 'refinery', x: 20, z: 360 }],
    scrapFields: [],
  };
  const attacking = { ...moving, state: 'ATTACKING', attackTargetId: 40 };
  assert.deepEqual(xz(getOrderPathPoints(attacking, sim)), [
    [52, 330],
    [64, 310],
    [75, 290],
  ]);
  assert.deepEqual(xz(getOrderPathPoints({ ...attacking, attackTargetId: 41 }, sim)), [
    [52, 330],
    [75, 290],
  ]);
  // The sim's own lookup is used when it has one.
  const lookup = { findEntityById: (id: unknown) => (id === 'neutral:7' ? { x: 1, z: 2 } : null) };
  assert.deepEqual(getCurrentOrderTarget({ state: 'ATTACKING', attackTargetId: 'neutral:7' }, lookup), { x: 1, z: 2 });
  // The sim keeps chasing an enemy unit into fog, so that leg is dropped while the enemy cannot be seen. A building
  // stays where it was seen, and a friendly target is never hidden.
  const fogged = { isWorldVisible: (x: number) => x < 0 };
  const enemyTank = { id: 60, team: 1, x: 64, z: 310 };
  const enemyYard = { id: 61, team: 1, kind: 'building', x: 80, z: 300 };
  const ownTank = { id: 62, team: 0, x: 70, z: 305 };
  const foggedSim = { units: [enemyTank, ownTank], buildings: [enemyYard], fog: fogged };
  const shooter = { team: 0, state: 'ATTACKING' };
  assert.equal(getCurrentOrderTarget({ ...shooter, attackTargetId: 60 }, foggedSim), null);
  assert.deepEqual(getCurrentOrderTarget({ ...shooter, attackTargetId: 61 }, foggedSim), {
    x: 80,
    z: 300,
  });
  assert.deepEqual(getCurrentOrderTarget({ ...shooter, attackTargetId: 62 }, foggedSim), {
    x: 70,
    z: 305,
  });
  const clearSim = { ...foggedSim, fog: { isWorldVisible: () => true } };
  assert.deepEqual(getCurrentOrderTarget({ ...shooter, attackTargetId: 60 }, clearSim), {
    x: 64,
    z: 310,
  });
  // A unit shooting a prop: the leg ends at the prop, found by its `propId` in the sim's destructible props. A
  // destroyed prop, or one the sim no longer holds, adds no leg.
  const pylon = { propId: 9, id: 1, x: 44, z: 318, state: 'intact' };
  const propSim = { destructibleProps: [pylon, { propId: 10, x: 1, z: 1, state: 'destroyed' }] };
  const propShooter = { state: 'ATTACK_PROP' };
  assert.deepEqual(getCurrentOrderTarget({ ...propShooter, attackPropId: 9 }, propSim), {
    x: 44,
    z: 318,
  });
  assert.equal(getCurrentOrderTarget({ ...propShooter, attackPropId: 10 }, propSim), null);
  assert.equal(getCurrentOrderTarget({ ...propShooter, attackPropId: 1 }, propSim), null);
  assert.equal(getCurrentOrderTarget({ ...propShooter, attackPropId: 11 }, propSim), null);
  // A harvester sent to a crystal, with a move queued behind it: crystal first. Its move goal is stale.
  const harvester = {
    x: 30,
    z: 340,
    state: 'MOVE_TO_CRYSTAL',
    targetCrystal: { tx: 10, tz: 20 },
    moveGoal: { x: 999, z: 999 },
    waypoints: [{ x: 75, z: 290 }],
  };
  const tile = (tx: number, tz: number) => ({ x: tx * 4 + 2, z: tz * 4 + 2 });
  assert.deepEqual(xz(getOrderPathPoints(harvester, { ...sim, map: { tileToWorld: tile } })), [
    [30, 340],
    [42, 82],
    [75, 290],
  ]);
  assert.deepEqual(getCurrentOrderTarget({ state: 'RETURN_REFINERY', targetRefineryId: 50 }, sim), {
    x: 20,
    z: 360,
  });
  assert.equal(getCurrentOrderTarget({ state: 'RETURN_REFINERY', targetRefineryId: null }, sim), null);
  assert.deepEqual(
    getCurrentOrderTarget({ state: 'MOVE_TO_SCRAP', targetScrapId: 3 }, { scrapFields: [{ id: 3, x: 5, z: 6 }] }),
    { x: 5, z: 6 }
  );
  assert.equal(getCurrentOrderTarget({ state: 'IDLE', moveGoal: { x: 1, z: 1 } }, sim), null);
  assert.deepEqual(getOrderPathPoints({ ...moving, state: 'IDLE', waypoints: [] }), []);
  // A patrol starts at the point the unit is heading to and goes round the loop back to it.
  const patrol = {
    x: 10,
    z: 10,
    state: 'ATTACK_MOVE',
    patrolIndex: 1,
    patrolPoints: [
      { x: 0, z: 0 },
      { x: 20, z: 0 },
    ],
  };
  assert.deepEqual(xz(getOrderPathPoints(patrol)), [
    [10, 10],
    [20, 0],
    [0, 0],
    [20, 0],
  ]);
});

test('queued orders: the ground pass draws no second path from the unit', () => {
  const overlay = read('src', 'engine', 'render', 'placementOverlay.ts');
  assert.ok(!/u\.waypoints|u\.patrolPoints/.test(overlay), 'unit paths are drawn once, by the HUD overlay');
  const hud = read('src', 'ui', 'hud.ts');
  const draw = hud.slice(hud.indexOf('  _drawWaypointAndPatrolPaths('));
  assert.match(draw.slice(0, 1200), /getOrderPathPoints\(u, sim/);
});

test('selecting a producer opens the build tab of what it makes', () => {
  assert.equal(getProducerTab('yard'), 'structures');
  assert.equal(getProducerTab('droidbay'), 'droids');
  assert.equal(getProducerTab('factory'), 'vehicles');
  assert.equal(getProducerTab('helipad'), 'vehicles');
  for (const type of ['power', 'refinery', 'turret', 'tech', 'radar']) assert.equal(getProducerTab(type), null, type);

  const buildings = [
    { id: 1, type: 'yard', team: 0 },
    { id: 2, type: 'factory', team: 0 },
    { id: 3, type: 'factory', team: 0 },
    { id: 4, type: 'droidbay', team: 0 },
    { id: 5, type: 'power', team: 0 },
    { id: 6, type: 'factory', team: 1 },
  ];
  const units = [{ id: 9, type: 'tank', team: 0 }];
  const pick = (ids: number[]) => getProducerTabForSelection(ids, units, buildings, 0);
  assert.equal(pick([2]), 'vehicles');
  assert.equal(pick([2, 3]), 'vehicles');
  assert.equal(pick([4]), 'droids');
  assert.equal(pick([1]), 'structures');
  assert.equal(pick([5]), null, 'a power plant leaves the tab alone');
  assert.equal(pick([6]), null, "an enemy's factory leaves the tab alone");
  assert.equal(pick([2, 4]), null, 'producers of two tabs leave the tab alone');
  assert.equal(pick([2, 9]), null, 'a selection with units leaves the tab alone');
  assert.equal(pick([]), null);

  const opened: string[] = [];
  const hud = bareHud({ activeTab: 'structures', readOnlyMode: false, _lastProducerTabSelKey: '' });
  hud.setTab = (tab: string) => {
    opened.push(tab);
    hud.activeTab = tab;
  };
  const sim = { units, buildings };
  hud._followSelectedProducerTab(sim, { selectedIds: [2] }, 0);
  assert.deepEqual(opened, ['vehicles']);
  // The player picks Structures while the factory stays selected: the next frames keep that tab.
  hud.activeTab = 'structures';
  hud._followSelectedProducerTab(sim, { selectedIds: [2] }, 0);
  hud._followSelectedProducerTab(sim, { selectedIds: [2] }, 0);
  assert.equal(hud.activeTab, 'structures');
  hud._followSelectedProducerTab(sim, { selectedIds: [4] }, 0);
  assert.deepEqual(opened, ['vehicles', 'droids']);
  hud._followSelectedProducerTab(sim, { selectedIds: [2], placement: { active: true } }, 0);
  assert.deepEqual(opened, ['vehicles', 'droids'], 'no switch while placing a structure');
});

test('top bar: the track title gets the room the bar has to spare', () => {
  const topbar = read('styles', 'hud', 'topbar.css');
  const btn = topbar.match(/\n\.music-picker-btn \{([^}]*)\}/);
  assert.ok(btn, 'track button rule exists');
  // The width follows the window, not the title, so a track change never reflows the bar.
  assert.match(btn[1], /width:\s*clamp\(132px,\s*calc\(var\(--ui-vw,\s*100vw\) - 1284px\),\s*300px\)/);
  const title = topbar.match(/\n\.music-track-title \{([^}]*)\}/);
  assert.ok(title, 'track title rule exists');
  assert.match(title[1], /min-width:\s*0/);
  assert.match(title[1], /text-overflow:\s*ellipsis/);
  // Below 1500px there is no room for the mood badge: it leaves the screen but stays for screen readers.
  const narrow = topbar.match(/@media \(max-width: 1499px\) \{\s*\.music-mode-badge \{([^}]*)\}/);
  assert.ok(narrow, 'the badge is hidden below 1500px');
  assert.match(narrow[1], /clip:\s*rect\(0, 0, 0, 0\)/);
  const responsive = read('styles', 'hud', 'responsive.css');
  assert.match(
    responsive,
    /\.music-picker-btn \{\s*width:\s*clamp\(96px,\s*calc\(var\(--ui-vw,\s*100vw\) - 1272px\),\s*148px\);/
  );
  // The HUD rewrites the badge class every update, so the markup cannot hide it.
  assert.match(read('index.html'), /<span id="music-mode-badge" class="music-mode-badge"(?:\s+[^>]*)?>/);
});

test('skirmish setup: the map card keeps one height for every map', () => {
  const css = read('styles', 'hud', 'lobbyMaps.css');
  const rule = (selector: string) => {
    const m = css.match(new RegExp(`\\n${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\{([^}]*)\\}`));
    assert.ok(m, `${selector} rule exists`);
    return m[1];
  };
  // The description is a fixed two lines, clamped, so a long one cannot push the Battlefield controls down.
  const desc = rule('.lobby-preview-desc');
  assert.match(desc, /--lobby-desc-lines:\s*2/);
  assert.match(desc, /height:\s*calc\(1\.45em \* var\(--lobby-desc-lines\)\)/);
  assert.match(desc, /-webkit-line-clamp:\s*var\(--lobby-desc-lines\)/);
  assert.match(desc, /overflow:\s*hidden/);
  // Pills sit three to a row in a two-row block, two to a row in a three-row block when the card is narrow.
  const legend = rule('.lobby-spawn-legend');
  assert.match(legend, /display:\s*grid/);
  assert.match(legend, /grid-template-columns:\s*repeat\(3,/);
  assert.match(legend, /height:\s*calc\(var\(--lobby-legend-row\) \* 2 \+ 5px\)/);
  assert.match(rule('.lobby-preview-intel'), /container-type:\s*inline-size/);
  assert.match(
    css,
    /@container \(max-width: 259px\) \{\s*\.lobby-spawn-legend \{\s*grid-template-columns:\s*repeat\(2,[^}]*height:\s*calc\(var\(--lobby-legend-row\) \* 3 \+ 10px\)/
  );
  // A long name ellipsizes instead of wrapping the tag chip onto a second line.
  assert.match(rule('#lobby-preview-name'), /min-width:\s*0/);
  const chip = rule('.lobby-preview-head .lobby-tag-chip');
  assert.match(chip, /flex-shrink:\s*0/);
  assert.match(chip, /white-space:\s*nowrap/);
  // The clamped text stays readable in the tooltip.
  assert.match(read('src', 'ui', 'dialogs.ts'), /this\.lobbyPreviewDesc\.title = desc/);
});

test('accessibility keybinds: defaults, persistence, reserved keys, and collision swaps (#176)', () => {
  const storage = memoryStorage();
  const { store } = storage;

  assert.equal(isValidBindableKeyCode('Escape'), false);
  assert.equal(isValidBindableKeyCode('KeyW'), true);
  const { map: classic, swappedWith: pan } = resolveKeybindCollision({ ...DEFAULT_KEYBINDS }, 'attackMove', 'KeyA');
  assert.equal(pan, 'panLeft');
  assert.equal(classic.panLeft, 'KeyG');
  assert.equal(new Set(Object.values(classic)).size, Object.keys(classic).length);
  assert.equal(isValidBindableKeyCode('F1'), false);
  assert.equal(isValidBindableKeyCode('KeyJ'), true);

  // Swap collision when assigning KeyZ (stop) to attackMove
  const { map: swapped, swappedWith } = resolveKeybindCollision({ ...DEFAULT_KEYBINDS }, 'attackMove', 'KeyZ');
  assert.equal(swappedWith, 'stop');
  assert.equal(swapped.attackMove, 'KeyZ');
  assert.equal(swapped.stop, DEFAULT_KEYBINDS.attackMove);

  saveKeybindMap(swapped, storage);
  assert.ok(store.has(KEYBINDS_STORAGE_KEY));
  const reloaded = loadKeybindMap(storage);
  assert.equal(reloaded.attackMove, 'KeyZ');
  assert.equal(reloaded.stop, 'KeyG');

  // Dynamic manual hotkeys reflect remaps while 1-arg default remains intact
  const defaultList = getManualHotkeys('chitin');
  assert.equal(defaultList.length, 19);
  const remappedList = getManualHotkeys('ironbloom', swapped);
  assert.equal(remappedList.length, 19);
  const ordersRow = remappedList.find((e) => e.desc.startsWith('Attack-Move / Stop'));
  assert.ok(ordersRow);
  assert.equal(ordersRow.keys[0], 'Z');
  assert.equal(ordersRow.keys[1], 'G');
});

test('accessibility palettes: all 5 colorblind modes differentiate friendly vs enemy tokens (#176)', () => {
  try {
    for (const mode of COLORBLIND_MODES) {
      setActiveColorblindMode(mode);
      const sem = getSemanticPalette(mode);
      assert.notEqual(sem.friendlyHex, sem.enemyHex, `${mode} distinguishes friendly vs enemy`);
      assert.notEqual(sem.validHex, sem.invalidHex, `${mode} distinguishes valid vs invalid`);
      const t0 = getTeamColor(0, mode);
      const t1 = getTeamColor(1, mode);
      assert.notEqual(t0.primaryHex, t1.primaryHex, `${mode} team 0 vs team 1 distinct`);
      const districts = getDistrictStyleHex(mode);
      assert.ok(Array.isArray(districts) && districts.length >= 10);
    }
  } finally {
    setActiveColorblindMode('normal');
  }
});

test('accessibility captions, reduced-motion override, double-tooltip guard, and strategy keyHints (#176, #177)', () => {
  const comms = Object.create(HoloCommsController.prototype);
  comms.captionsEnabled = true;
  comms.captionHistory = [];
  comms._captionSeq = 0;
  comms._reducedMotion = false;
  comms._reducedMotionOverride = null;
  comms.logOpen = false;
  comms.setCaptionsEnabled(false);
  assert.equal(comms.captionsEnabled, false);
  comms.setReducedMotion(true);
  assert.equal(comms._reducedMotion, true);
  comms.setReducedMotion(false);
  assert.equal(comms._reducedMotion, false);
  comms._recordCaptionEntry('ironbloom', 'TEST CUE', 'Sector scanned', 'normal');
  assert.equal(comms.captionHistory.length, 1);
  comms.clearCaptionHistory();
  assert.equal(comms.captionHistory.length, 0);

  // Strategy inspector keyHints are all populated
  const hv2 = Object.create(HudV2.prototype);
  hv2._activeFaction = 'ironbloom';
  hv2._keybinds = { ...DEFAULT_KEYBINDS };
  const fakeSim = {
    localTeam: 0,
    buildings: [
      { id: 1, team: 0, type: 'sleeper', isSleeper: true, state: 'armed', hp: 100, dead: false },
      { id: 2, team: 0, type: 'factory', buildProgress: 1, hp: 500, dead: false },
      { id: 3, team: 0, type: 'wonder', buildProgress: 1, hp: 900, dead: false },
      { id: 5, team: 1, type: 'factory', buildProgress: 1, hp: 500, dead: false, x: 15, z: 10 },
    ],
    units: [{ id: 4, team: 0, type: 'engineer', hp: 120, dead: false, x: 10, z: 10 }],
    teams: [{ faction: 'ironbloom' }],
    sleeperSys: null,
    strategy: {
      getWonderProgress: () => ({
        stage: 1,
        maxStage: 3,
        active: false,
        completed: false,
        canAdvance: true,
        nextCost: 400,
      }),
    },
  };
  const sleeperExtras = hv2.getStrategyInspectorExtras(fakeSim, { selectedIds: [1] });
  const sleeperAction = sleeperExtras.actions.find((a: { id: string; keyHint?: string }) => a.id === 'sleeper-spring');
  assert.equal(sleeperAction?.keyHint, 'J');

  const lockdownExtras = hv2.getStrategyInspectorExtras(fakeSim, { selectedIds: [2] });
  assert.equal(
    lockdownExtras.actions.find((a: { id: string; keyHint?: string }) => a.id === 'compound-lockdown')?.keyHint,
    'L'
  );

  const wonderExtras = hv2.getStrategyInspectorExtras(fakeSim, { selectedIds: [3] });
  assert.equal(
    wonderExtras.actions.find((a: { id: string; keyHint?: string }) => a.id === 'advance-wonder')?.keyHint,
    'Y'
  );

  const saboExtras = hv2.getStrategyInspectorExtras(fakeSim, { selectedIds: [4] });
  assert.equal(
    saboExtras.actions.find((a: { id: string; keyHint?: string }) => a.id === 'sabotage-factory')?.keyHint,
    'K'
  );

  // Reduced-motion attribute rule present across animated HUD stylesheets
  for (const sheet of ['tokens.css', 'holoComms.css', 'commandDock.css', 'inspector.css', 'topbar.css', 'modals.css']) {
    const css = read('styles', 'hud', sheet);
    assert.match(css, /\[data-reduced-motion=['"]true['"]\]/, `${sheet} honors [data-reduced-motion='true']`);
  }
});

/** Every `selector { body }` rule in a stylesheet (innermost braces, so rules inside @media too). */
const cssRules = (css: string) =>
  [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({
    sel: m[1].trim(),
    body: m[2],
  }));

test('inspector: nothing in the card scrolls, and no line is wider or taller than its box (owner feedback)', async () => {
  // Every rule that styles a part of the inspector card, in all the sheets that can.
  const sheets = [
    'styles/hud/inspector.css',
    'styles/hud/responsive.css',
    'styles/hud/tokens.css',
    'styles/hudV2.css',
    'styles/expansion.css',
  ];
  const cardPart =
    /inspector-(card|top|details|stats|buffs|badges|exp|desc|hint|header|title|actions|emblem)|insp-|squad-(strip|chip)|#inspector-|stance-group|\.bar-(row|track)|yard-(upg|upgrade|cancel|max)/;
  // Decorative clips only: the emblem square, the HP and yard-upgrade bar tracks, the stance group.
  const decorativeClip = new Set(['.inspector-emblem-wrap', '.bar-track', '.yard-upgrade-track', '.stance-group']);
  let checked = 0;
  for (const file of sheets) {
    for (const { sel, body } of cssRules(read(...file.split('/')))) {
      if (!cardPart.test(sel) || /tech-insp|observer-mode/.test(sel)) continue;
      checked++;
      assert.doesNotMatch(body, /overflow(-[xy])?:\s*(auto|scroll)/, `${file}: ${sel} must not scroll`);
      if (/overflow(-[xy])?:\s*hidden|text-overflow/.test(body)) {
        assert.ok(decorativeClip.has(sel), `${file}: ${sel} clips its content`);
      }
    }
  }
  assert.ok(checked > 30, `found the inspector rules (${checked})`);

  const css = read('styles', 'hud', 'inspector.css');
  // Text boxes size to their text: no fixed height, and long labels wrap inside the chip.
  for (const sel of [
    '.inspector-card',
    '.inspector-details',
    '.inspector-buffs',
    '.inspector-stats',
    '.insp-buff-chip',
  ]) {
    assert.doesNotMatch(findCssRuleBlock(css, sel), /\n\s*(height|max-height):/, `${sel} has no fixed height`);
  }
  assert.match(
    findCssRuleBlock(css, '.insp-buff-chip'),
    /min-height: 20px;[\s\S]*max-width: 100%;[\s\S]*white-space: normal;/
  );
  assert.match(findCssRuleBlock(css, '.inspector-badges .ch'), /height: auto;[\s\S]*white-space: normal;/);
  assert.match(findCssRuleBlock(css, '.inspector-badges'), /max-width: 64%;/);
  assert.match(findCssRuleBlock(css, '.inspector-buffs'), /flex-wrap: wrap;/);
  assert.match(findCssRuleBlock(css, '.inspector-actions'), /flex-wrap: wrap;/);
  // At 1420 px and narrower every card, the map-object one too, ends left of the dock (x = 444).
  assert.match(
    read('styles', 'hud', 'responsive.css'),
    /@media \(max-width: 1420px\) \{[\s\S]*?\.inspector-card\.is-map-object \{\s*width: 420px;/
  );
  // The left intel column ends above whatever height the card has, published by the HUD.
  assert.match(
    read('styles', 'hud', 'responsive.css'),
    /max-height: calc\(var\(--ui-vh,\s*100vh\) - 110px - var\(--inspector-card-h, 222px\)\);/
  );
  assert.match(read('src', 'ui', 'hud.ts'), /root\.style\.setProperty\('--inspector-card-h', `\$\{h\}px`\)/);

  // The relic vault chip from the owner's screenshot is one short chip; its bonuses are its tooltip.
  const { sim, yard } = createRustbasinWithYard();
  sim.relics.getTeamBonuses = () => ({ tier: 3, coreCount: 3 }) as ReturnType<typeof sim.relics.getTeamBonuses>;
  const a = sim.spawnUnit(0, 'tank', yard.x + 8, yard.z + 8);
  const b = sim.spawnUnit(0, 'harvester', yard.x + 10, yard.z + 8);
  assert.ok(a && b, 'units spawned');
  const relic = getEntityInspectorData(sim as unknown as InspectorSimArg, a).buffs.find((x) =>
    x.label.startsWith('Relic Vault')
  );
  assert.ok(relic, 'relic buff present');
  assert.equal(relic.label, 'Relic Vault T3 · 3 Cores');
  assert.match(relic.title ?? '', /\+20% VTX & Alloy Yield\n\+15% Build Speed/);
  // A mixed squad keeps the chip (the summary shows at most six).
  assert.ok(
    getMultiSelectionSummary(sim as unknown as InspectorSimArg, [a, b], false).buffs.some(
      (x) => x.label === relic.label
    )
  );
});

test('debrief grade ring: on a short screen the body scrolls, the ring keeps its size and the label stays below it', () => {
  // The ring SVG is absolutely positioned at a fixed size. If .gr (or .endgame-main) may shrink, a short
  // dialog squeezes the box and TACTICAL GRADE rides up into the ring (owner screenshot).
  const sheets = ['styles/hud/lobbyRosterSettings.css', 'styles/hud/responsive.css', 'styles/hud/tokens.css'];
  const rules = sheets.flatMap((f) => cssRules(read(...f.split('/'))).map((r) => ({ ...r, file: f })));
  const base = (sel: string) => {
    const r = rules.find((x) => x.sel === sel);
    assert.ok(r, `${sel} rule exists`);
    return r.body;
  };
  const px = (body: string, prop: string) => Number(new RegExp(`(?:^|\\n)\\s*${prop}:\\s*([\\d.]+)px`).exec(body)?.[1]);

  assert.match(base('.endgame-main'), /flex:\s*1 0 auto;/, '.endgame-main grows but never shrinks');
  assert.match(base('.gr'), /flex:\s*none;/, '.gr never shrinks below the ring');
  assert.equal(px(base('.gr'), 'height'), px(base('.gr-svg'), 'height'), 'the box is as tall as the ring');
  assert.equal(px(base('.gr'), 'width'), px(base('.gr-svg'), 'width'), 'the box is as wide as the ring');
  assert.match(base('.endgame-body'), /overflow:\s*auto;/, 'a short dialog scrolls its body instead');

  // No later rule (media queries included) gives either box its shrink back.
  for (const { sel, body, file } of rules) {
    const parts = sel.split(',').map((s) => s.trim());
    if (!parts.some((s) => /(^|\s)(\.gr|\.endgame-main)$/.test(s))) continue;
    assert.doesNotMatch(body, /flex-shrink:\s*[1-9]|min-height:\s*0[;\s]|flex:\s*1;/, `${file}: ${sel}`);
  }
});

test('alert stack: one stack at the bottom-left, above the inspector, LOW POWER at its base (owner feedback)', () => {
  const html = read('index.html');
  const slice = (open: string, close: string) =>
    html.slice(html.indexOf(open), html.indexOf(close, html.indexOf(open)));
  const bottomLeft = slice('<div id="bottom-left-stack"', '<section id="inspector-card"');
  assert.match(
    bottomLeft,
    /^<div id="bottom-left-stack"[^>]*>\s*<!--[^>]*-->\s*<div id="alert-stack" class="alert-stack">/
  );
  const order = ['id="hudv2-toast-stack"', 'id="alert-ticker"', 'id="low-power-banner"'].map((id) =>
    bottomLeft.indexOf(id)
  );
  assert.ok(
    order.every((i) => i > 0),
    'chips, alert button and LOW POWER are in the stack'
  );
  assert.deepEqual(
    [...order].sort((x, y) => x - y),
    order,
    'chips above the alert button above LOW POWER'
  );
  assert.match(html, /id="alert-ticker"[^>]*aria-keyshortcuts="B"/);
  const top = slice('<div id="top-left-hud"', '<!-- Debug Stats');
  for (const id of ['alert-ticker', 'low-power-banner', 'hudv2-toast-stack']) {
    assert.ok(!top.includes(`id="${id}"`), `${id} left the top-centre stack`);
    assert.equal(html.split(`id="${id}"`).length, 2, `one #${id}`);
  }
  // The HUD keeps the page's stack where it is instead of moving it into #app.
  assert.match(read('src', 'ui', 'hudV2.ts'), /this\.toastStackEl = existing;\s*if \(!explicitHost\) return;/);

  // The stack flows in .bottom-left-stack (no fixed position of its own) and clears its neighbours.
  const v2 = read('styles', 'hudV2.css');
  const toastStack = v2.slice(
    v2.indexOf('\n.hudv2-toast-stack {'),
    v2.indexOf('}', v2.indexOf('\n.hudv2-toast-stack {'))
  );
  assert.doesNotMatch(toastStack, /position|top:|right:/);
  assert.ok(
    !v2.includes('.hudv2-toast-stack {\n  top: 104px;'),
    'no diplomacy offset for a stack that is not up there'
  );
  const insp = read('styles', 'hud', 'inspector.css');
  const num = (src: string, sel: string, prop: string): number => {
    const at = src.indexOf(`\n${sel} {`);
    assert.ok(at >= 0, sel);
    const m = new RegExp(`\\n\\s*${prop}: (\\d+)px;`).exec(src.slice(at, src.indexOf('}', at)));
    assert.ok(m, `${sel} ${prop}`);
    return Number(m[1]);
  };
  assert.match(insp, /\n\.alert-stack \{\s*display: flex;\s*flex-direction: column;/);
  const stackRight = num(insp, '.bottom-left-stack', 'left') + num(insp, '.alert-stack', 'width');
  const comms = read('styles', 'hud', 'holoComms.css');
  const commsSlice = comms.slice(comms.indexOf('#holo-comms-panel,'));
  const commsWMatch = /\n\s*width: (\d+)px;/.exec(commsSlice);
  const commsRightMatch = /\n\s*right: (\d+)px;/.exec(commsSlice);
  assert.ok(commsWMatch && commsRightMatch, 'comms width and right exist');
  const commsW = Number(commsWMatch[1]);
  const commsRight = Number(commsRightMatch[1]);
  for (const vw of [1024, 1280]) assert.ok(stackRight < vw - commsRight - commsW, `clear of holo-comms at ${vw} px`);
  const narrowDockMatch = /\.tactical-dock \{\s*left: (\d+)px;/.exec(read('styles', 'hud', 'responsive.css'));
  assert.ok(narrowDockMatch, 'narrow dock left exists');
  const narrowDockLeft = Number(narrowDockMatch[1]);
  assert.ok(stackRight < Math.min(narrowDockLeft, num(insp, '.tactical-dock', 'left')), 'clear of the tactical dock');
  // Short windows show three chips at most, so a tall card and the stack stay under the top bar.
  assert.match(
    read('styles', 'hud', 'responsive.css'),
    /@media \(max-height: 850px\) \{[\s\S]*?\.hudv2-toast-stack > \.hudv2-toast:nth-last-child\(n \+ 4\) \{\s*display: none;/
  );
  // Viewers: the minimap holds the bottom-left corner, so the stack goes left of the caster dock.
  assert.match(
    read('styles', 'hud', 'observer.css'),
    /body\.observer-mode #alert-stack \{\s*position: fixed;\s*top: 68px;\s*right: 368px;/
  );
});

test('alert stack: alerts of one family in one place merge into one chip; other places stay apart', async () => {
  const {
    ALERT_COMBAT_TTL_MS,
    ALERT_MERGE_RADIUS,
    ALERT_STACK_CAP,
    AlertStackModel,
    alertFamilyFor,
    alertToastOptions,
    shouldShowAlertTicker,
    splitJumpSuffix,
  } = await import('../src/ui/alertStack.js');
  // The sim already drops same-kind pings within 24 units: the merge radius must reach further.
  assert.ok(ALERT_MERGE_RADIUS > 24);
  assert.equal(ALERT_STACK_CAP, 4);
  for (const [cue, kind] of [
    ['under_attack', 'attack'],
    ['unit_under_attack', 'unit_attack'],
    ['harvester_under_attack', 'unit_attack'],
    ['enemy_detected', 'enemy'],
  ]) {
    assert.equal(alertFamilyFor(cue, kind), 'combat', cue);
  }
  assert.equal(alertFamilyFor('low_power', null), 'power');
  assert.equal(alertFamilyFor('construction_complete', null), null);
  assert.deepEqual(alertToastOptions('enemy_detected', 'enemy', 40, 60), {
    family: 'combat',
    severity: 1,
    x: 40,
    z: 60,
  });
  assert.deepEqual(alertToastOptions('construction_complete', undefined, 40, 60), {
    family: null,
    severity: 0,
  });
  assert.deepEqual(splitJumpSuffix('⚠ UNIT UNDER ATTACK — [B] JUMP'), {
    text: '⚠ UNIT UNDER ATTACK',
    jump: true,
  });
  assert.deepEqual(splitJumpSuffix('✓ UNIT READY'), { text: '✓ UNIT READY', jump: false });

  // The owner's case: enemy detected, then two unit attacks in the same area, is one chip.
  const m = new AlertStackModel();
  const combat = (title: string, severity: number, x: number, z: number) => ({
    title,
    tone: 'alert',
    ttlMs: 4200,
    family: 'combat',
    severity,
    x,
    z,
    jump: true,
  });
  m.push(combat('⚠ ENEMY DETECTED', 1, 100, 100), 0);
  m.push(combat('⚠ UNIT UNDER ATTACK', 2, 110, 104), 900);
  const third = m.push(combat('⚠ UNIT UNDER ATTACK', 2, 126, 98), 2100);
  assert.equal(third.merged, true);
  assert.equal(m.live(2100).length, 1);
  assert.equal(third.chip.count, 3);
  assert.equal(third.chip.title, '⚠ UNIT UNDER ATTACK', 'the attack outranks the detection');
  // A lower-severity alert there counts but keeps the attack title.
  assert.equal(m.push(combat('⚠ ENEMY DETECTED', 1, 120, 100), 2500).chip.title, '⚠ UNIT UNDER ATTACK');
  // An attack on a second front is its own chip.
  const far = m.push(combat('⚠ BASE UNDER ATTACK', 4, 300, 300), 3000);
  assert.equal(far.merged, false);
  assert.equal(m.live(3000).length, 2);
  // Another family in the same place is its own chip too.
  m.push(
    {
      title: '◆ SINGULARITY CORE DETECTED',
      tone: 'amber',
      ttlMs: 4200,
      family: 'ping:relic',
      x: 110,
      z: 100,
    },
    3100
  );
  assert.equal(m.live(3100).length, 3);
  // Outside combat a place merges only the same event: dropped after detected is a new chip.
  const relic = (title: string) => ({
    title,
    tone: 'amber',
    ttlMs: 4200,
    family: 'ping:relic',
    x: 112,
    z: 100,
  });
  assert.equal(m.push(relic('◆ SINGULARITY CORE DROPPED'), 3200).merged, false);
  assert.equal(m.push(relic('◆ SINGULARITY CORE DETECTED'), 3300).merged, true);
  // After the window a new alert there is a new chip.
  const later = 2500 + ALERT_COMBAT_TTL_MS + 1;
  assert.equal(m.push(combat('⚠ UNIT UNDER ATTACK', 2, 110, 104), later).merged, false);

  // Notices with no place merge by their text.
  const n = new AlertStackModel();
  for (let i = 0; i < 3; i++) n.push({ title: '✓ UNIT READY', tone: 'success', ttlMs: 2800 }, i * 500);
  assert.equal(n.live(1000).length, 1);
  assert.equal(n.live(1000)[0].count, 3);

  // At most four chips: the one refreshed longest ago makes room.
  const c = new AlertStackModel();
  for (let i = 0; i < 6; i++) {
    const r = c.push({ title: `NOTICE ${i}`, tone: 'info', ttlMs: 5000 }, i * 100);
    if (i >= ALERT_STACK_CAP) assert.equal(r.evicted.length, 1);
  }
  assert.deepEqual(
    c.live(600).map((x) => x.title),
    ['NOTICE 2', 'NOTICE 3', 'NOTICE 4', 'NOTICE 5']
  );

  // One owner for a fight from first ping to quiet: the chip, refreshed by each hit, and never the
  // alert button. Hits every 3.9 s (the sim repeats a hit alert at most every 4 s) for 20 s.
  const f = new AlertStackModel();
  f.push(combat('⚠ UNIT UNDER ATTACK', 2, 100, 100), 0);
  let nextHit = 3900;
  for (let t = 0; t <= 40000; t += 250) {
    if (t === nextHit && t <= 20000) {
      assert.ok(f.touch('combat', 104, 98, t), `hit at ${t} ms finds the chip`);
      nextHit += 3900;
    }
    f.prune(t);
    const live = f.live(t).length;
    const lastHit = nextHit - 3900;
    assert.equal(live, t < lastHit + ALERT_COMBAT_TTL_MS ? 1 : 0, `one chip while the fight goes on (${t} ms)`);
    const urgent = { hasAlert: t < lastHit + 10000, urgent: true };
    assert.equal(
      shouldShowAlertTicker(urgent, live, t - f.lastNoticeAt),
      false,
      `no alert button for an attack (${t} ms)`
    );
  }
  assert.equal(f.chips.length, 0);
  assert.equal(f.touch('combat', 100, 100, 41000), null, 'a hit with no chip adds none');
  // The alert button is a fallback: a quiet stack and a non-attack alert.
  assert.equal(shouldShowAlertTicker({ hasAlert: true, urgent: false }, 0, 10000), true);
  assert.equal(shouldShowAlertTicker({ hasAlert: true, urgent: false }, 1, 10000), false);
  assert.equal(shouldShowAlertTicker({ hasAlert: true, urgent: false }, 0, 4000), false);
});

test('alert stack: the HUD merges chips, keeps the LOW POWER reminder out, and main passes the place', async () => {
  const { HudV2 } = await import('../src/ui/hudV2.js');
  const v2 = new HudV2();
  const opts = { family: 'combat', severity: 2, x: 100, z: 100 };
  const id1 = v2.pushToast('⚠ UNIT UNDER ATTACK — [B] JUMP', '', 'alert', 4200, opts);
  const id2 = v2.pushToast('⚠ UNIT UNDER ATTACK — [B] JUMP', '', 'alert', 4200, {
    ...opts,
    x: 112,
  });
  assert.equal(id2, id1, 'merged into the first chip');
  assert.equal(v2.getToasts().length, 1);
  assert.equal(v2.alertModel.chips[0].title, '⚠ UNIT UNDER ATTACK');
  assert.equal(v2.alertModel.chips[0].count, 2);
  assert.notEqual(v2.pushToast('⚠ UNIT UNDER ATTACK — [B] JUMP', '', 'alert', 4200, { ...opts, x: 260 }), id1);
  assert.equal(v2.getAlertStackActivity().live, 2);
  v2.dispose();

  const pushed: unknown[][] = [];
  const hud = bareHud({ hudV2: { pushToast: (...args: unknown[]) => pushed.push(args) } });
  hud._domCache.lowPower = false; // the LOW POWER banner is showing
  hud.showToast('⚡ GRID BROWNOUT', 2800, { family: 'power', severity: 0 });
  assert.equal(pushed.length, 0, 'the banner already says it');
  hud._domCache.lowPower = true;
  hud.showToast('⚡ GRID BROWNOUT', 2800, { family: 'power', severity: 0 });
  assert.equal(pushed.length, 1);

  const main = read('src', 'main.ts');
  assert.match(
    main,
    /hud\.showToast\?\.\(toastMsg, ev\.pingKind \? 4200 : 2800, alertToastOptions\(ev\.cue, ev\.pingKind, wx, wz\)\);/
  );
  // A placed chip jumps to its own place; [B] still jumps to the latest sim alert ping.
  assert.match(main, /onJumpToAlertAt: jumpToAlertAt,/);
  assert.match(read('src', 'ui', 'hudV2.ts'), /this\.cb\.onJumpToAlertAt\(c\.x, c\.z\);\s*return;/);
  assert.match(
    main,
    /const ping = typeof sim\.getLatestAlertPing === 'function' \? sim\.getLatestAlertPing\(\) : null;/
  );
});

test('lobby stage: WebP key art ships at 1600 and 2560 for every scene', () => {
  assert.deepEqual(LOBBY_SCENES, ['lobby-bg', 'lobby-bg_alt1', 'lobby-bg_alt2']);
  for (const scene of LOBBY_SCENES) {
    for (const w of [1600, 2560]) {
      const file = path.join(rootDir, 'assets', 'lobby-bg', `${scene}-${w}.webp`);
      assert.ok(fs.existsSync(file), `${scene}-${w}.webp exists`);
      const head = fs.readFileSync(file).subarray(0, 12);
      assert.equal(head.subarray(0, 4).toString('latin1'), 'RIFF');
      assert.equal(head.subarray(8, 12).toString('latin1'), 'WEBP');
      if (w === 2560) assert.ok(fs.statSync(file).size < 360 * 1024, `${scene}-2560.webp stays small`);
    }
  }
});

test('lobby stage: a plain <img> with relative ./assets/lobby-bg/ URLs, never a CSS url()', () => {
  const html = read('index.html');
  const stage = html.match(/<div id="lobby-stage" class="lobby-stage" hidden aria-hidden="true">([\s\S]*?)\n  <\/div>/);
  assert.ok(stage, 'the stage sits in index.html, hidden until raised');
  const img = stage[1].match(/<img class="lobby-stage-img"[^>]*>/);
  assert.ok(img, 'the stage holds the key art as an <img>');
  assert.match(img[0], /src="\.\/assets\/lobby-bg\/lobby-bg-2560\.webp"/);
  assert.match(
    img[0],
    /srcset="\.\/assets\/lobby-bg\/lobby-bg-1600\.webp 1600w, \.\/assets\/lobby-bg\/lobby-bg-2560\.webp 2560w"/
  );
  // Lazy while hidden, so the HTML default never downloads a scene the rotation will not show.
  assert.match(img[0], /loading="lazy"/);
  // It is a body-level layer, outside #app (whose children the lobby hides) and before it.
  assert.ok(html.indexOf('id="lobby-stage"') < html.indexOf('<div id="app">'));
  const css = read('styles', 'hud', 'lobbyEntrance.css');
  assert.doesNotMatch(css, /url\(/, 'no CSS url(): Vite would hash and ship the art twice');
  assert.match(read('styles', 'hud.css'), /@import '\.\/hud\/lobbyEntrance\.css';/);
  const src = lobbySceneSources(1);
  assert.equal(src.src, './assets/lobby-bg/lobby-bg_alt1-2560.webp');
  assert.equal(
    src.srcset,
    './assets/lobby-bg/lobby-bg_alt1-1600.webp 1600w, ./assets/lobby-bg/lobby-bg_alt1-2560.webp 2560w'
  );
  // The stage is opaque from its first frame; only the scene inside it fades up from black.
  const rule = css.match(/\n\.lobby-stage \{([^}]*)\}/);
  assert.ok(rule);
  assert.match(rule[1], /background-color:\s*#04070c/);
  assert.match(rule[1], /z-index:\s*8990/);
  // The layer itself only animates on the way out; the fade-up is on the scene inside it.
  assert.doesNotMatch(css, /\n\.lobby-stage\.is-raised \{/);
});

test('lobby stage: scenes rotate one per opening, starting from lobby-bg', () => {
  const storage = memoryStorage();
  const { store } = storage;
  assert.equal(readLobbySceneIndex(storage), 0, 'a first visit shows lobby-bg');
  const shown: string[] = [];
  for (let i = 0; i < 5; i++) {
    const idx = readLobbySceneIndex(storage);
    shown.push(LOBBY_SCENES[idx]);
    advanceLobbySceneIndex(storage, idx);
  }
  assert.deepEqual(shown, ['lobby-bg', 'lobby-bg_alt1', 'lobby-bg_alt2', 'lobby-bg', 'lobby-bg_alt1']);
  store.set(LOBBY_SCENE_STORAGE_KEY, 'junk');
  assert.equal(readLobbySceneIndex(storage), 0);
  store.set(LOBBY_SCENE_STORAGE_KEY, '7');
  assert.equal(readLobbySceneIndex(storage), 1);
  const throwing = {
    getItem: () => {
      throw new Error('denied');
    },
    setItem: () => {
      throw new Error('denied');
    },
  };
  assert.equal(readLobbySceneIndex(throwing), 0);
  assert.equal(advanceLobbySceneIndex(throwing, 2), 0);
  // Raising is idempotent, so boot raising the stage and the dialog opening advance it once.
  const ts = read('src', 'ui', 'lobbyStage.ts');
  assert.match(ts, /raise\(\): void \{[\s\S]*?if \(this\.raised\) return;/);
});

test('lobby stage: reduced motion drops the drift and unfold for a short fade', () => {
  const css = read('styles', 'hud', 'lobbyEntrance.css');
  const at = css.indexOf('@media (prefers-reduced-motion: reduce)');
  assert.ok(at >= 0);
  const block = css.slice(at);
  assert.match(block, /\.lobby-stage\.is-raised \.lobby-stage-img[^{]*\{\s*animation:\s*none/);
  assert.match(block, /\.lobby-stage-scene \{\s*animation:\s*lobbyReducedIn 150ms/);
  assert.match(block, /#skirmish-dialog\.is-entering \{\s*animation:\s*lobbyReducedIn 150ms/);
  assert.match(block, /#skirmish-dialog\.is-entering \.lobby-fx \{\s*display:\s*none/);
  assert.match(block, /#skirmish-dialog:not\(\[open\]\) \{\s*transform:\s*none/);
  // The panel hands its fill to the effect layer only when motion is allowed (and the in-game setting is not On).
  assert.match(
    css,
    /@media \(prefers-reduced-motion: no-preference\) \{\s*:where\(:root:not\(\[data-reduced-motion='true'\]\)\) #skirmish-dialog\.is-entering \{\s*background:\s*transparent/
  );
  // Both endings clear the entrance classes.
  assert.match(
    read('src', 'ui', 'lobbyStage.ts'),
    /LOBBY_ENTRANCE_END_ANIMATIONS = \['lobbyFxOut', 'lobbyReducedIn'\]/
  );
});

test('lobby entrance: only transform, opacity and clip-path animate', () => {
  const css = read('styles', 'hud', 'lobbyEntrance.css');
  for (const m of css.matchAll(/@keyframes (\w+) \{([\s\S]*?)\n\}/g)) {
    const props = [...m[2].matchAll(/^\s*([a-z-]+):/gm)].map((p) => p[1]);
    for (const prop of props) {
      assert.ok(['transform', 'opacity', 'clip-path'].includes(prop), `@keyframes ${m[1]} animates ${prop}`);
    }
  }
});

test('lobby stage: every open path covers the canvas before the splash or debrief can reveal it', () => {
  const main = read('src', 'main.ts');
  // Boot: raised under the splash before complete() starts its fade.
  const raiseAt = main.indexOf('dialogs.lobbyStage.raise();');
  const completeAt = main.indexOf(
    'await bootSplash.complete({ instant: Boolean(joinParam) || externalMatchStarted, until: underSplash });'
  );
  assert.ok(raiseAt > 0 && completeAt > raiseAt, 'the stage is raised before the splash fades');
  const dialogs = read('src', 'ui', 'dialogs.ts');
  // Every other path goes through openSkirmish, which raises before showModal.
  const openAt = dialogs.indexOf('\n  openSkirmish({');
  assert.ok(openAt > 0);
  const open = [dialogs.slice(openAt, dialogs.indexOf('\n  _syncCommandSurrenderUi(', openAt))];
  const r = open[0].indexOf('stage?.raise();');
  const s = open[0].indexOf('this.skirmishDialog.showModal();');
  const p = open[0].indexOf('playLobbyEntrance(this.skirmishDialog, stage);');
  assert.ok(r > 0 && s > r && p > s, 'raise, then showModal, then the entrance');
  // CHANGE SETUP raises on the submit, before the queued close event opens the lobby.
  assert.match(
    dialogs,
    /endgameDialog\.addEventListener\(\s*'submit'[\s\S]*?submitter\?\.value === 'setup'\) this\.lobbyStage\.raise\(\)/
  );
  // A close lowers the stage only if nothing reopened the lobby since.
  assert.match(
    dialogs,
    /if \(!skirmishDialog\.open\) \{\s*endLobbyEntrance\(skirmishDialog\);\s*this\.lobbyStage\.lower\(\);/
  );
  // The stage replaces the blurred battlefield backdrop.
  assert.match(
    read('styles', 'hud', 'lobbyEntrance.css'),
    /#skirmish-dialog::backdrop \{\s*background:\s*transparent;\s*backdrop-filter:\s*none;/
  );
  // The splash scene waits in black while booting; its fade-up starts with the splash fade.
  assert.match(read('styles', 'hud', 'lobbyEntrance.css'), /body\.is-booting \.lobby-stage-scene \{\s*opacity:\s*0;/);
});

test('lobby stage: a match start lowers the stage even when the lobby never opened, so the battlefield draws', () => {
  const root = createFakeElement('div');
  root.hidden = true;
  const storage = memoryStorage();
  const stage = new LobbyStage(root as unknown as HTMLElement, { storage });
  assert.equal(stage.covering, false, 'hidden at first');
  stage.raise();
  assert.equal(stage.covering, true, 'raised under the splash');
  assert.equal(root.hidden, false);
  // Without the stylesheet's fade it goes at once; covering drops as soon as lowering starts.
  stage.lower();
  assert.equal(stage.covering, false);
  assert.equal(root.hidden, true);
  stage.lower();
  assert.equal(root.hidden, true, 'lowering twice is harmless');

  // Every match start calls closeAll, which lowers the stage unless the lobby is still open.
  const dialogs = read('src', 'ui', 'dialogs.ts');
  const closeAll = dialogs.slice(dialogs.indexOf('\n  closeAll(): void {'));
  assert.match(closeAll, /if \(!this\.skirmishDialog\?\.open\) this\.lobbyStage\?\.lower\(\);/);
  // The frame loop skips the 3D pass only while the stage covers the canvas.
  assert.match(read('src', 'main.ts'), /if \(!dialogs\?\.lobbyStage\?\.covering\) \{\s*renderer\?\.render\(/);
});

test('Settings dropdowns keep a fixed width so their row labels stay readable', () => {
  // .lobby-select is width: 100% for the lobby cards; in a settings switch row that crushed the
  // .rl label (flex: 1; min-width: 0) to 0 px, so the label wrapped one word per line.
  const css = read('styles', 'hud', 'lobbyRosterSettings.css');
  const rule = css.slice(css.indexOf('\n.setting-select {'), css.indexOf('}', css.indexOf('\n.setting-select {')));
  assert.match(rule, /flex: 0 0 auto;/);
  assert.match(rule, /\bwidth: \d+px;/);
  const html = read('index.html');
  for (const id of ['set-match-intro', 'set-colorblind-mode', 'set-reduced-motion']) {
    assert.match(html, new RegExp(`<select id="${id}" class="lobby-select setting-select"`));
  }
});

test('Skirmish Setup footer keeps Deploy Skirmish inside the dialog down to the mobile gate', () => {
  // At 1024 px the footer held 1,049 px of fixed-size content in a 950 px row, so Deploy Skirmish
  // ran 63 px past the window. The summary pill is the one item that shrinks, with an ellipsis.
  // The rule whose whole selector is `selector` (not a selector list that ends with it).
  const ruleOf = (css: string, selector: string) => {
    let at = css.indexOf(`\n${selector} {`);
    while (at > 0 && css[at - 1] === ',') at = css.indexOf(`\n${selector} {`, at + 1);
    assert.ok(at >= 0, `${selector} rule`);
    return css.slice(at, css.indexOf('}', at));
  };
  const pill = ruleOf(read('styles', 'hud', 'modals.css'), '.lobby-summary-pill');
  assert.match(pill, /flex: 0 1 auto;/);
  assert.match(pill, /min-width: 0;/);
  assert.match(pill, /overflow: hidden;/);
  assert.match(pill, /text-overflow: ellipsis;/);
  assert.doesNotMatch(pill, /flex-shrink: 0;/);

  const roster = read('styles', 'hud', 'lobbyRosterSettings.css');
  assert.match(ruleOf(roster, '.lobby-actions-left'), /flex-shrink: 0;/);
  const right = ruleOf(roster, '.lobby-actions-right');
  assert.match(right, /min-width: 0;/);
  assert.match(right, /justify-content: flex-end;/);
  assert.match(
    roster,
    /\.lobby-actions \.dialog-btn,\n\.lobby-actions \.mp-footer-hint \{\n {2}flex-shrink: 0;\n {2}white-space: nowrap;/
  );

  // Below 1180 px the buttons tighten so the pill still shows text at the 960 px gate.
  const responsive = read('styles', 'hud', 'responsive.css');
  const narrow = responsive.slice(responsive.indexOf('@media (max-width: 1180px)'));
  const block = narrow.slice(0, narrow.indexOf('\n}\n'));
  assert.match(block, /\.lobby-actions \.dialog-btn\.secondary \{\n {4}padding: 0 10px;/);
  assert.match(block, /\.lobby-actions \.lobby-deploy-btn \{\n {4}padding: 0 20px;/);

  const html = read('index.html');
  const footer = html.slice(html.indexOf('<div class="lobby-actions-right">'));
  assert.ok(
    footer.indexOf('id="lobby-summary-pill"') < footer.indexOf('id="btn-deploy-skirmish"'),
    'pill sits before Deploy Skirmish in the right group'
  );
});

// Settings persistence: every setting survives a reload.

type StoredSettingsShape = ReturnType<typeof loadStoredSettings>;

/**
 * What applySettings does with a patch before it saves: merge, mirror keybinds to their own key, write.
 * main.ts's merge is a closure, so the browser check covers it; this covers what reaches storage.
 */
function applyAndSave(
  storage: MockStorage,
  prev: StoredSettingsShape,
  patch: Partial<StoredSettingsShape>
): StoredSettingsShape {
  const next: StoredSettingsShape = { ...prev, ...patch };
  saveKeybindMap(next.keybinds, storage);
  saveStoredSettings(next, null, storage);
  return next;
}

/** The patch each Settings control, hotkey and audio toggle sends, set to a value that is not the default. */
const { map: reboundKeys } = resolveKeybindCollision({ ...DEFAULT_KEYBINDS }, 'attackMove', 'KeyZ');
const NON_DEFAULT_PATCHES: Record<string, Partial<StoredSettingsShape>> = {
  masterVol: { masterVol: 40 / 100 }, // slider 0..100
  sfxVol: { sfxVol: 25 / 100 },
  musicVol: { musicVol: 10 / 100 }, // also the HUD jukebox volume
  sfxMuted: { sfxMuted: true }, // switch and M hotkey
  musicMuted: { musicMuted: true }, // switch, N hotkey and boot splash music toggle
  voicesDisabled: { voicesDisabled: true },
  panSpeed: { panSpeed: 175 / 100 }, // slider 50..200
  edgeScroll: { edgeScroll: false },
  simSpeed: { simSpeed: 2 }, // 1x/2x buttons and the speed hotkey
  showDebug: { showDebug: true },
  quality: { quality: 'low' },
  outlines: { outlines: false },
  shadows: { shadows: false },
  bloom: { bloom: false },
  rayTracing: { rayTracing: false },
  cursorLight: { cursorLight: false },
  hdrEnabled: { hdrEnabled: false },
  liveSignageEnabled: { liveSignageEnabled: false },
  perfGovernorEnabled: { perfGovernorEnabled: false },
  wakeLockEnabled: { wakeLockEnabled: false },
  nativeRtsControls: { nativeRtsControls: false },
  voiceCmdEnabled: { voiceCmdEnabled: true },
  webmcpEnabled: { webmcpEnabled: false },
  localAiEnabled: { localAiEnabled: false },
  dayNightEnabled: { dayNightEnabled: false },
  weatherEnabled: { weatherEnabled: false },
  matchIntroMode: { matchIntroMode: 'never' },
  resetCameraAtStart: { resetCameraAtStart: true },
  colorblindMode: { colorblindMode: 'tritanopia' },
  captionsEnabled: { captionsEnabled: false },
  soundCaptionsEnabled: { soundCaptionsEnabled: true },
  reducedMotionMode: { reducedMotionMode: 'on' },
  hudScale: { hudScale: 110 / 100 }, // slider 90..115
  keybinds: { keybinds: { ...reboundKeys } }, // keybind editor
};

test('Settings persistence: every setting keeps a non-default value through a reload', () => {
  const keys = Object.keys(DEFAULT_SETTINGS).filter((k) => k !== 'rtsDefaultsV2' && k !== 'introDefaultV2');
  assert.deepEqual(Object.keys(NON_DEFAULT_PATCHES).sort(), keys.sort(), 'every setting has a round-trip case');

  const defaultsRecord = DEFAULT_SETTINGS as unknown as Record<string, unknown>;
  for (const [key, patch] of Object.entries(NON_DEFAULT_PATCHES)) {
    const patchRec = patch as Record<string, unknown>;
    assert.notDeepEqual(patchRec[key], defaultsRecord[key], `${key} case is a non-default value`);
    const storage = memoryStorage();
    applyAndSave(storage, loadStoredSettings(storage), patch);
    const reloaded = loadStoredSettings(storage) as unknown as Record<string, unknown>;
    assert.deepEqual(reloaded[key], patchRec[key], `${key} survives a reload`);
  }

  // All at once, then RESET DEFAULTS
  const storage = memoryStorage();
  let settings = loadStoredSettings(storage);
  for (const patch of Object.values(NON_DEFAULT_PATCHES)) settings = applyAndSave(storage, settings, patch);
  const reloaded = loadStoredSettings(storage);
  const reloadedRec = reloaded as unknown as Record<string, unknown>;
  for (const [key, patch] of Object.entries(NON_DEFAULT_PATCHES)) {
    assert.deepEqual(reloadedRec[key], (patch as Record<string, unknown>)[key], key);
  }
  assert.equal(JSON.parse(storage.getItem(INTRO_SETTINGS_STORAGE_KEY) || '{}').matchIntroMode, 'never');
  assert.equal(JSON.parse(storage.getItem(KEYBINDS_STORAGE_KEY) || '{}').attackMove, 'KeyZ');

  applyAndSave(storage, reloaded, { ...DEFAULT_SETTINGS, keybinds: { ...DEFAULT_KEYBINDS } });
  assert.deepEqual(loadStoredSettings(storage), {
    ...DEFAULT_SETTINGS,
    keybinds: { ...DEFAULT_KEYBINDS },
  });

  // The slider ends stay in range
  for (const hudScale of [0.9, 1.15]) {
    const s = memoryStorage();
    applyAndSave(s, loadStoredSettings(s), { hudScale });
    assert.equal(loadStoredSettings(s).hudScale, hudScale);
  }
});

test('Settings persistence: voices default on and their switch leaves sound, captions and local commands alone', () => {
  assert.equal(loadStoredSettings(memoryStorage()).voicesDisabled, false);
  const storage = memoryStorage({
    [SETTINGS_STORAGE_KEY]: JSON.stringify({ captionsEnabled: false, voiceCmdEnabled: true }),
  });
  const old = loadStoredSettings(storage);
  assert.equal(old.voicesDisabled, false);
  applyAndSave(storage, old, { voicesDisabled: true });
  const muted = loadStoredSettings(storage);
  assert.deepEqual(muted, { ...old, voicesDisabled: true });
  applyAndSave(storage, muted, { voicesDisabled: false });
  assert.deepEqual(loadStoredSettings(storage), old);
});

test('Settings persistence: every Settings control and hotkey writes a real settings key through applySettings', () => {
  const dialogsSrc = read('src', 'ui', 'dialogs.ts');
  const mainSrc = read('src', 'main.ts');
  const known = new Set(Object.keys(DEFAULT_SETTINGS));
  const bound = [...dialogsSrc.matchAll(/bind(?:Switch|Slider)\(this\.\w+,(?:\s*this\.\w+,)?\s*'(\w+)'\)/g)].map(
    (m) => m[1]
  );
  assert.ok(bound.length >= 25, `found ${bound.length} bound controls`);
  for (const key of bound) assert.ok(known.has(key), `control key ${key} is a stored setting`);
  for (const m of dialogsSrc.matchAll(/this\.onSettingsChange\(\{ (\w+):/g)) {
    assert.ok(known.has(m[1]), `onSettingsChange key ${m[1]} is a stored setting`);
  }
  // Hotkeys and audio toggles go through applySettings, which saves
  assert.match(
    mainSrc,
    /const toggleMute = \(\) => \{\s*unlockAudio\(\);\s*applySettings\(\{ sfxMuted: !uiState\.muted \}\)/
  );
  assert.match(
    mainSrc,
    /const toggleMusicMute = \(\) => \{\s*unlockAudio\(\);\s*applySettings\(\{ musicMuted: !uiState\.musicMuted \}\)/
  );
  assert.match(
    mainSrc,
    /const cycleSpeed = \(\) => \{\s*applySettings\(\{ simSpeed: uiState\.simSpeed === 1 \? 2 : 1 \}\)/
  );
  assert.match(mainSrc, /new BootSplashController\(\{[^}]*onToggleMute: toggleMusicMute/);
  assert.match(mainSrc, /onMusicVolumeChange: \(vol: number\) => applySettings\(\{ musicVol: vol \}\)/);
  assert.match(mainSrc, /const saveSettings = \(\) => saveStoredSettings\(settings, savedCameraHeight\)/);
  assert.match(mainSrc, /const loadSettings = \(\): MainSettings => loadStoredSettings\(\)/);
});

test('Settings persistence: the settings key wins over the keybind and intro mirrors; corrupt values fall back', () => {
  const custom = { ...DEFAULT_KEYBINDS, attackMove: 'KeyZ', stop: DEFAULT_KEYBINDS.attackMove };
  const stale = { ...DEFAULT_KEYBINDS, attackMove: 'KeyJ' };
  const both = memoryStorage({
    [SETTINGS_STORAGE_KEY]: JSON.stringify({
      rtsDefaultsV2: true,
      keybinds: custom,
      matchIntroMode: 'never',
      resetCameraAtStart: true,
    }),
    [KEYBINDS_STORAGE_KEY]: JSON.stringify(stale),
    [INTRO_SETTINGS_STORAGE_KEY]: JSON.stringify({
      matchIntroMode: 'always',
      resetCameraAtStart: false,
    }),
  });
  const a = loadStoredSettings(both);
  assert.equal(a.keybinds.attackMove, 'KeyZ');
  assert.equal(a.matchIntroMode, 'never');
  assert.equal(a.resetCameraAtStart, true);

  // A settings key without those fields (older save) reads them from the mirrors
  const mirrorsOnly = memoryStorage({
    [SETTINGS_STORAGE_KEY]: JSON.stringify({ rtsDefaultsV2: true, masterVol: 0.3 }),
    [KEYBINDS_STORAGE_KEY]: JSON.stringify(stale),
    [INTRO_SETTINGS_STORAGE_KEY]: JSON.stringify({
      matchIntroMode: 'always',
      resetCameraAtStart: true,
    }),
  });
  const b = loadStoredSettings(mirrorsOnly);
  assert.equal(b.keybinds.attackMove, 'KeyJ');
  assert.equal(b.matchIntroMode, 'always');
  assert.equal(b.resetCameraAtStart, true);
  assert.equal(b.masterVol, 0.3);

  // Legacy pre-migration 'first_visit' upgrades to 'always'; explicit post-migration 'first_visit' persists
  const legacyFirstVisit = loadStoredSettings(
    memoryStorage({
      [SETTINGS_STORAGE_KEY]: JSON.stringify({ rtsDefaultsV2: true, matchIntroMode: 'first_visit' }),
      [INTRO_SETTINGS_STORAGE_KEY]: JSON.stringify({ matchIntroMode: 'first_visit', visitedMapIds: ['rustbasin'] }),
    })
  );
  assert.equal(legacyFirstVisit.matchIntroMode, 'always');
  const explicitFirstVisit = memoryStorage();
  applyAndSave(explicitFirstVisit, loadStoredSettings(explicitFirstVisit), { matchIntroMode: 'first_visit' });
  assert.equal(loadStoredSettings(explicitFirstVisit).matchIntroMode, 'first_visit');

  // No settings key at all (first boot)
  const firstBoot = loadStoredSettings(memoryStorage({ [KEYBINDS_STORAGE_KEY]: JSON.stringify(stale) }));
  assert.equal(firstBoot.keybinds.attackMove, 'KeyJ');
  assert.equal(firstBoot.masterVol, DEFAULT_SETTINGS.masterVol);

  // Corrupt numbers fall back to the default instead of NaN; out-of-range numbers clamp
  const corrupt = loadStoredSettings(
    memoryStorage({
      [SETTINGS_STORAGE_KEY]: JSON.stringify({
        masterVol: 'loud',
        sfxVol: null,
        panSpeed: {},
        hudScale: 'big',
        musicVol: 7,
      }),
    })
  );
  assert.equal(corrupt.masterVol, DEFAULT_SETTINGS.masterVol);
  assert.equal(corrupt.sfxVol, DEFAULT_SETTINGS.sfxVol);
  assert.equal(corrupt.panSpeed, DEFAULT_SETTINGS.panSpeed);
  assert.equal(corrupt.hudScale, 1);
  assert.equal(corrupt.musicVol, 1);
  for (const raw of ['{broken', 'null', '[]', '42']) {
    assert.deepEqual(loadStoredSettings(memoryStorage({ [SETTINGS_STORAGE_KEY]: raw })), {
      ...DEFAULT_SETTINGS,
      keybinds: { ...DEFAULT_KEYBINDS },
    });
  }
});

test('Settings persistence: the Settings dialog shows the reloaded values', () => {
  const storage = memoryStorage();
  let settings = loadStoredSettings(storage);
  for (const patch of Object.values(NON_DEFAULT_PATCHES)) settings = applyAndSave(storage, settings, patch);
  const reloaded = loadStoredSettings(storage);

  const input = (min = 0, max = 100) => {
    const attrs: Record<string, string> = { role: 'switch' };
    return {
      value: '',
      min: String(min),
      max: String(max),
      checked: false,
      disabled: false,
      title: '',
      style: { setProperty() {} },
      attrs,
      getAttribute(k: string) {
        return attrs[k] ?? null;
      },
      setAttribute(k: string, v: unknown) {
        attrs[k] = String(v);
      },
    };
  };
  interface QualityBtnStub {
    dataset: { quality: string };
    active: boolean;
    classList: { toggle(_c: string, on?: boolean): void };
    setAttribute(): void;
  }
  const qualityBtns: QualityBtnStub[] = ['low', 'medium', 'high'].map((q) => {
    const btn: QualityBtnStub = {
      dataset: { quality: q },
      active: false,
      classList: {
        toggle(_c: string, on?: boolean) {
          btn.active = Boolean(on);
        },
      },
      setAttribute() {},
    };
    return btn;
  });
  let shownKeybinds: KeybindMap | null = null;
  const ui = Object.create(DialogsController.prototype);
  Object.assign(ui, {
    _lastSettings: {},
    setMasterVol: input(),
    setSfxVol: input(),
    setMusicVol: input(),
    setPanSpeed: input(50, 200),
    menuMasterVol: input(),
    menuSfxVol: input(),
    menuMusicVol: input(),
    valMasterVol: fakeEl(),
    valSfxVol: fakeEl(),
    valMusicVol: fakeEl(),
    valPanSpeed: fakeEl(),
    menuValMasterVol: fakeEl(),
    menuValSfxVol: fakeEl(),
    menuValMusicVol: fakeEl(),
    valHudScale: fakeEl(),
    setHudScale: input(90, 115),
    setMatchIntro: input(),
    setColorblindMode: input(),
    setReducedMotion: input(),
    setSimSpeed: fakeEl(),
    setQualityGroup: { querySelectorAll: () => qualityBtns },
    menuQualityGroup: null,
    setKeybinds(k: KeybindMap) {
      shownKeybinds = k;
    },
  });
  const switches: Record<string, keyof StoredSettingsShape> = {
    setSfxMute: 'sfxMuted',
    setMusicMute: 'musicMuted',
    setVoicesDisabled: 'voicesDisabled',
    setEdgeScroll: 'edgeScroll',
    setShowDebug: 'showDebug',
    setOutlines: 'outlines',
    setShadows: 'shadows',
    setBloom: 'bloom',
    setRayTracing: 'rayTracing',
    setCursorLight: 'cursorLight',
    setHdr: 'hdrEnabled',
    setPerfGovernor: 'perfGovernorEnabled',
    setWakeLock: 'wakeLockEnabled',
    setNativeRts: 'nativeRtsControls',
    setVoiceCmd: 'voiceCmdEnabled',
    setWebmcp: 'webmcpEnabled',
    setLocalAi: 'localAiEnabled',
    setDayNight: 'dayNightEnabled',
    setWeather: 'weatherEnabled',
    setResetCamera: 'resetCameraAtStart',
    setCaptions: 'captionsEnabled',
    setSoundCaptions: 'soundCaptionsEnabled',
    menuOutlines: 'outlines',
    menuShadows: 'shadows',
    menuBloom: 'bloom',
  };
  for (const field of Object.keys(switches)) ui[field] = input();
  ui.setLiveSignage = input();
  ui.applySettingsToUI(reloaded);

  assert.equal(ui.setMasterVol.value, '40');
  assert.equal(ui.setSfxVol.value, '25');
  assert.equal(ui.setMusicVol.value, '10');
  assert.equal(ui.menuMusicVol.value, '10');
  assert.equal(ui.setPanSpeed.value, '175');
  assert.equal(ui.valPanSpeed.textContent, '175%');
  assert.equal(ui.setHudScale.value, '110');
  assert.equal(ui.valHudScale.textContent, '110%');
  assert.equal(ui.setMatchIntro.value, 'never');
  assert.equal(ui.setColorblindMode.value, 'tritanopia');
  assert.equal(ui.setReducedMotion.value, 'on');
  assert.equal(ui.setSimSpeed.textContent, '2×');
  assert.equal(qualityBtns.find((b) => b.active)?.dataset.quality, 'low');
  assert.equal((shownKeybinds as KeybindMap | null)?.attackMove, 'KeyZ');
  for (const [field, key] of Object.entries(switches)) {
    assert.equal(ui[field].checked, reloaded[key], `${field} shows ${key}`);
    assert.equal(ui[field].attrs['aria-checked'], String(reloaded[key]), `${field} aria-checked`);
  }
  // Low quality turns live signage off and locks the switch
  assert.equal(ui.setLiveSignage.checked, false);
  assert.equal(ui.setLiveSignage.disabled, true);
});

// ---------------------------------------------------------------------------------------------
// Colour-vision modes on the battlefield, team presets, and the Standard-mode HUD colours.
// ---------------------------------------------------------------------------------------------

interface RecordedDrawOp {
  op: 'fill' | 'stroke' | 'fillRect' | 'strokeRect' | 'fillText';
  style: string;
  path?: Array<'arc' | 'line'>;
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  text?: string;
}

/** Canvas 2D stand-in that records every fill and stroke with the style in force at the time. */
function makeRecordingCtx(): { ops: RecordedDrawOp[] } & Record<string, unknown> {
  const ops: RecordedDrawOp[] = [];
  const state: { fillStyle: string; strokeStyle: string; path: Array<'arc' | 'line'>; [k: string]: unknown } = {
    fillStyle: '#000',
    strokeStyle: '#000',
    path: [],
  };
  const ctx = new Proxy(state, {
    get(target, prop) {
      if (prop === 'ops') return ops;
      if (typeof prop === 'string' && prop in target) return target[prop];
      if (prop === 'beginPath') return () => (target.path = []);
      if (prop === 'moveTo' || prop === 'lineTo' || prop === 'arc')
        return () => target.path.push(prop === 'arc' ? 'arc' : 'line');
      if (prop === 'fill') return () => ops.push({ op: 'fill', style: target.fillStyle, path: [...target.path] });
      if (prop === 'stroke') return () => ops.push({ op: 'stroke', style: target.strokeStyle, path: [...target.path] });
      if (prop === 'fillRect')
        return (x: number, y: number, w: number, h: number) =>
          ops.push({ op: 'fillRect', style: target.fillStyle, x, y, w, h });
      if (prop === 'strokeRect') return () => ops.push({ op: 'strokeRect', style: target.strokeStyle });
      if (prop === 'fillText')
        return (t: unknown) => ops.push({ op: 'fillText', style: target.fillStyle, text: String(t) });
      if (prop === 'measureText') return (t: unknown) => ({ width: String(t).length * 6 });
      return () => {};
    },
    set(target, prop, value) {
      if (typeof prop === 'string') target[prop] = value;
      return true;
    },
  });
  return ctx as unknown as { ops: RecordedDrawOp[] } & Record<string, unknown>;
}

/** A view-projection that maps world x/z onto the screen with every point visible. */
function flatViewProj() {
  const vp = new Float32Array(16);
  vp[0] = 0.01;
  vp[5] = 0.01;
  vp[15] = 1;
  return vp;
}

test('colour-vision modes reach the 3D battlefield: team colours, cache, observer and placement footprint', async () => {
  const { lightingMethods } = await import('../src/engine/render/lighting.js');
  const { placementOverlayMethods } = await import('../src/engine/render/placementOverlay.js');
  const { resolveObserverTeamColor } = await import('../src/ui/observerHud.js');
  const { PALETTE } = await import('../src/assets/palette.js');
  const { getFactionColors } = await import('../src/engine/render/programsAndBuffers.js');
  const sim = { teams: [{ faction: 'ironbloom' }, { faction: 'glassbone' }] };
  type RendererCtx = ThisParameterType<typeof lightingMethods._getEntityTeamColors>;
  const renderer = {} as unknown as RendererCtx;
  try {
    setActiveColorblindMode('normal');
    // Standard 1v1: faction colours, unchanged.
    assert.deepEqual(
      [...lightingMethods._getEntityTeamColors.call(renderer, sim, { team: 1 }).primary],
      [...getFactionColors('glassbone').primary]
    );
    assert.equal(resolveObserverTeamColor(sim, 1), PALETTE.factions.glassbone.primaryHex);

    // Switching mode mid-match, on the same renderer, recolours through the team preset.
    setActiveColorblindMode('deuteranopia');
    const t1 = getTeamColor(1, 'deuteranopia');
    assert.deepEqual(
      [...lightingMethods._getEntityTeamColors.call(renderer, sim, { team: 1 }).primary],
      [...t1.primary]
    );
    assert.deepEqual(
      [
        ...lightingMethods._getEntityTeamColors.call(renderer, sim, {
          team: 1,
          faction: 'glassbone',
        }).primary,
      ],
      [...t1.primary],
      'entities that carry their faction follow the mode too'
    );
    assert.equal(resolveObserverTeamColor(sim, 1), t1.primaryHex);

    // And back: the cache does not hold the colour-vision colours over.
    setActiveColorblindMode('normal');
    assert.deepEqual(
      [...lightingMethods._getEntityTeamColors.call(renderer, sim, { team: 1 }).primary],
      [...getFactionColors('glassbone').primary]
    );

    // Placement footprint: Standard green/red, colour-vision valid/invalid.
    const footprint = (valid: boolean) => {
      const quads: number[][] = [];
      const ctx = {
        sampleTerrainHeight: () => 0,
        _pushFxQuadRaw: (...a: number[]) => quads.push(a.slice(12, 15)),
        _pushFxQuad() {},
        _pushGroundLine() {},
        _getEntityTeamColors: () => ({ primary: [1, 1, 1] }),
      };
      const ui = { placement: { type: 'power', tx: 10, tz: 10, valid, w: 2, h: 2 } };
      placementOverlayMethods._pushPlacementOverlay.call(
        ctx as unknown as RendererCtx,
        { localTeam: 0, buildings: [] },
        ui,
        1
      );
      return quads[0];
    };
    assert.deepEqual(footprint(true), [...PALETTE.fx.selectGreen]);
    assert.deepEqual(footprint(false), [...PALETTE.fx.attackRed]);
    for (const mode of ['deuteranopia', 'tritanopia', 'high_contrast'] as const satisfies readonly ColorblindMode[]) {
      setActiveColorblindMode(mode);
      const sem = getSemanticPalette(mode);
      assert.deepEqual(footprint(true), [...sem.validRgb], `${mode} valid footprint`);
      assert.deepEqual(footprint(false), [...sem.invalidRgb], `${mode} invalid footprint`);
    }
  } finally {
    setActiveColorblindMode('normal');
  }
});

// CIE76 colour difference, optionally as seen with a colour-vision deficiency (Machado et al. 2009, severity 1).
const CVD_MATRICES: Record<string, number[][]> = {
  deuteranopia: [
    [0.367322, 0.860646, -0.227968],
    [0.280085, 0.672501, 0.047413],
    [-0.01182, 0.04294, 0.968881],
  ],
  protanopia: [
    [0.152286, 1.052583, -0.204868],
    [0.114503, 0.786281, 0.099216],
    [-0.003882, -0.048116, 1.051998],
  ],
  tritanopia: [
    [1.255528, -0.076749, -0.178779],
    [-0.078411, 0.930809, 0.147602],
    [0.004733, 0.691367, 0.3039],
  ],
};
const srgbToLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const linearToSrgb = (c: number) => {
  const v = Math.min(1, Math.max(0, c));
  return v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055;
};
function hexToLab(hex: string, mode: string | null): [number, number, number] {
  let rgb = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const m = mode ? CVD_MATRICES[mode] : undefined;
  if (m) {
    const l = rgb.map(srgbToLinear);
    rgb = m.map((r) => linearToSrgb(r[0] * l[0] + r[1] * l[1] + r[2] * l[2]));
  }
  const [r, g, b] = rgb.map(srgbToLinear);
  const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : ((24389 / 27) * t + 16) / 116);
  const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047);
  const y = f(0.2126 * r + 0.7152 * g + 0.0722 * b);
  const z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
/** The smaller of the plain difference and the difference as seen in the mode's colour vision. */
function colourDistance(a: string, b: string, mode: string): number {
  const d = (m: string | null) => {
    const p = hexToLab(a, m);
    const q = hexToLab(b, m);
    return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
  };
  return Math.min(d(null), d(mode));
}

test('colour-vision team presets stay clear of the semantic colours and of each other', () => {
  // 22 sits above every collision the review found (the closest, Tritanopia team 1 against own HP-high, was 20.7).
  const MIN_DE = 22;
  for (const mode of COLORBLIND_MODES) {
    if (mode === 'normal') continue; // Standard keeps its original colours; 1v1 uses faction colours there.
    const sem = getSemanticPalette(mode);
    // Own side, allies, neutral, health and valid ground. The enemy red family is left out: an enemy
    // team may wear the colour an enemy is meant to have.
    const reserved = {
      friendly: sem.friendlyHex,
      ally: sem.allyHex,
      neutral: sem.neutralHex,
      hpHigh: sem.hpHighHex,
      hpMid: sem.hpMidHex,
      valid: sem.validHex,
      warning: sem.warningHex,
    };
    const teams = [0, 1, 2, 3, 4, 5].map((i) => getTeamColor(i, mode).primaryHex);
    teams.forEach((hex, i) => {
      for (const [role, rhex] of Object.entries(reserved)) {
        const d = colourDistance(hex, rhex, mode);
        assert.ok(d >= MIN_DE, `${mode}: team ${i} ${hex} vs ${role} ${rhex} only ${d.toFixed(1)} apart`);
      }
      for (let j = i + 1; j < teams.length; j++) {
        const d = colourDistance(hex, teams[j], mode);
        assert.ok(d >= MIN_DE, `${mode}: team ${i} ${hex} vs team ${j} ${teams[j]} only ${d.toFixed(1)} apart`);
      }
    });
  }
});

test('minimap own units follow the colour-vision mode and keep their Standard tints', () => {
  const mini = Object.create(MinimapController.prototype);
  try {
    setActiveColorblindMode('normal');
    assert.equal(mini._ownUnitHex('#2cf6ff'), '#2cf6ff');
    assert.equal(mini._ownUnitHex('#f5c438'), '#f5c438');
    for (const mode of [
      'deuteranopia',
      'protanopia',
      'tritanopia',
      'high_contrast',
    ] as const satisfies readonly ColorblindMode[]) {
      setActiveColorblindMode(mode);
      assert.equal(mini._ownUnitHex('#f5c438'), getSemanticPalette(mode).friendlyHex);
    }
  } finally {
    setActiveColorblindMode('normal');
  }
  const src = read('src', 'ui', 'minimap.ts');
  assert.doesNotMatch(src, /u\.team === playerTeam \? '#2cf6ff'/, 'own gunship colour is not hard-coded');
  assert.doesNotMatch(src, /\? '#ff9f43' : '#f5c438'\) :/, 'own harvester colour is not hard-coded');
});

test('placement label follows the pointer without rewriting unchanged attributes', () => {
  const hidden: boolean[] = [];
  const validity: string[] = [];
  const placementTagEl = {
    get offsetHeight(): number {
      throw Error('placement label must not measure height');
    },
    style: { transform: '' },
    set hidden(value: boolean) {
      hidden.push(value);
    },
    dataset: {
      set valid(value: string) {
        validity.push(value);
      },
      get valid() {
        return validity.at(-1) ?? '';
      },
    },
  };
  const hud = bareHud({ placementTagEl, _pointerX: 50, _pointerY: 80 });
  hud._updateCursorAndModeBanner({});
  hud._updateCursorAndModeBanner({});
  const placement = { active: true, valid: true };
  hud._updateCursorAndModeBanner({ placement });
  const first = placementTagEl.style.transform;
  hud._pointerX += 50;
  const original = Object.getOwnPropertyDescriptor(globalThis, 'getComputedStyle');
  let reads = 0;
  try {
    Object.defineProperty(globalThis, 'getComputedStyle', {
      configurable: true,
      value: () => {
        reads++;
        return { zoom: '1' };
      },
    });
    hud._updateCursorAndModeBanner({ placement });
    assert.equal(reads, 0);
  } finally {
    if (original) Object.defineProperty(globalThis, 'getComputedStyle', original);
    else Reflect.deleteProperty(globalThis, 'getComputedStyle');
  }
  assert.notEqual(placementTagEl.style.transform, first);
  placement.valid = false;
  hud._updateCursorAndModeBanner({ placement });
  hud._updateCursorAndModeBanner({});
  assert.deepEqual(hidden, [true, false, true]);
  assert.deepEqual(validity, ['true', 'false']);
});

test('floating text sets up the canvas once and only for visible popups', () => {
  const hud = Object.create(HUDController.prototype);
  hud._projScratch = { x: 0, y: 0, ndcZ: 0, visible: true };
  const ctx = makeRecordingCtx();
  const calls: string[] = [];
  ctx.save = () => calls.push('save');
  ctx.restore = () => calls.push('restore');
  Object.defineProperty(ctx, 'font', {
    set() {
      calls.push('font');
    },
  });
  const hidden = { x: 5, z: 5, text: 'hidden', team: 1 };
  const outside = { x: 1000, z: 5, text: 'outside', team: 0 };
  const vp = flatViewProj();
  vp[2] = 0.01; // Put the second popup beyond the far plane.
  const sim = { localTeam: 0, fog: { isWorldVisible: () => false }, popups: [hidden, outside] };
  hud._drawFloatingPopups(ctx, sim, vp, 800, 600);
  assert.deepEqual(calls, []);
  sim.popups.push({ ...hidden, team: 0, text: '+12' }, { ...hidden, team: 0, text: '+23' });
  hud._drawFloatingPopups(ctx, sim, vp, 800, 600);
  assert.deepEqual(calls, ['save', 'font', 'restore']);
  assert.deepEqual(
    ctx.ops.map((op) => op.text),
    ['+12', '+23']
  );
});

test('a damaged unit you did not select gets a slim bar; only the selection gets the framed one', () => {
  const hud = Object.create(HUDController.prototype);
  hud._projScratch = { x: 0, y: 0, ndcZ: 0, visible: true };
  hud._overlaySelectedSet = new Set();
  const sim = {
    localTeam: 0,
    teams: [{ faction: 'ironbloom' }, { faction: 'glassbone' }],
    units: [
      { id: 1, team: 0, type: 'tank', hp: 60, maxHp: 100, x: 10, z: 10 },
      { id: 2, team: 0, type: 'harvester', hp: 60, maxHp: 100, x: 30, z: 10 },
      { id: 3, team: 1, type: 'tank', hp: 60, maxHp: 100, x: 50, z: 10 },
    ],
    buildings: [],
    repairDrones: [],
  };
  // Every unit's rectangles, by which third of the row they are in: frame (selected only), bed, fill.
  const bars = (selectedIds: number[]) => {
    const ctx = makeRecordingCtx();
    hud._drawEntityOverlays(ctx, sim, { selectedIds }, flatViewProj(), 800, 600);
    const rects = ctx.ops.filter((o) => o.op === 'fillRect');
    return [440, 520, 600].map((cx) => rects.filter((o) => Math.abs((o.x ?? 0) + (o.w ?? 0) / 2 - cx) < 30));
  };
  const green = getSemanticPalette('normal').friendlyHex;
  const [tank, hauler, enemy] = bars([1]);
  assert.equal(tank.length, 3);
  assert.deepEqual([tank[0].style, tank[0].w, tank[0].h], [green, 32, 10], 'a frame in the selection colour');
  assert.equal(tank[2].h, 4);
  assert.equal(hauler.length, 2, 'no frame on a hauler outside the selection');
  assert.equal(hauler[1].h, 2);
  assert.equal(enemy[1].h, 4, 'enemy bars keep their size: you aim by them');

  const [, chosenHauler] = bars([2]);
  assert.equal(chosenHauler[0].style, green, 'a selected hauler looks as selected as a tank');
  assert.equal(chosenHauler[2].h, 4);
});

test('Standard mode draws the HUD overlay colours from before the colour-vision work', () => {
  const hud = Object.create(HUDController.prototype);
  hud._projScratch = { x: 0, y: 0, ndcZ: 0, visible: true };
  hud._projScratch2 = { x: 0, y: 0, ndcZ: 0, visible: true };
  hud._overlaySelectedSet = new Set();
  const vp = flatViewProj();
  const markers = () => [
    { kind: 'attack', wx: 10, wz: 10, bornAt: 0 },
    { kind: 'harvest', wx: 20, wz: 20, bornAt: 0 },
  ];
  const sim = {
    localTeam: 0,
    teams: [{ faction: 'ironbloom' }, { faction: 'glassbone' }],
    units: [],
    buildings: [
      { id: 7, team: 1, type: 'power', hp: 50, maxHp: 400, x: 30, z: 30 },
      { id: 8, team: 1, type: 'power', hp: 300, maxHp: 400, x: 40, z: 40 },
    ],
    repairDrones: [],
  };
  try {
    setActiveColorblindMode('normal');
    let ctx = makeRecordingCtx();
    hud._drawOrderMarkers(ctx, { orderMarkers: markers() }, vp, 800, 600, 0.1);
    // The marker outline is the coloured stroke that follows the dark backing stroke of the same path.
    const orders = (ops: RecordedDrawOp[]) =>
      ops
        .filter((o, i) => o.op === 'stroke' && o.style !== '#111318' && ops[i - 1]?.style === '#111318')
        .map((o) => [o.style, o.path?.includes('arc') ? 'ring' : o.path?.length === 12 ? 'ticks' : 'diamond']);
    // Markers draw newest first.
    assert.deepEqual(
      orders(ctx.ops),
      [
        ['#2cf6ff', 'ticks'],
        ['#ff463d', 'ticks'],
      ],
      'Standard orders retain their colours and leave the centre open'
    );

    ctx = makeRecordingCtx();
    hud._drawEntityOverlays(ctx, sim, { selectedIds: [] }, vp, 800, 600);
    const bars = ctx.ops.filter((o) => o.op === 'fillRect' && o.h === 5).map((o) => o.style);
    assert.ok(bars.includes('#e25236'), 'Standard 1v1 enemy building HP bar keeps #e25236');
    // Building enemy marker at <= 25% HP is filled with the enemy colour, not the dark stripe colour.
    const markerFills = ctx.ops.filter((o) => o.op === 'fill').map((o) => o.style);
    assert.equal(markerFills.length, 2);
    for (const f of markerFills) assert.equal(f, getSemanticPalette('normal').enemyHex);

    setActiveColorblindMode('deuteranopia');
    ctx = makeRecordingCtx();
    hud._drawOrderMarkers(ctx, { orderMarkers: markers() }, vp, 800, 600, 0.1);
    assert.deepEqual(
      orders(ctx.ops),
      [
        [getSemanticPalette('deuteranopia').allyHex, 'ticks'],
        [getSemanticPalette('deuteranopia').enemyHex, 'diamond'],
      ],
      'colour-vision attack marker is a diamond'
    );
  } finally {
    setActiveColorblindMode('normal');
  }

  const sem = getSemanticPalette('normal');
  assert.equal(sem.validHex, '#3df2b8', 'Standard wall-line valid outline');
  assert.equal(sem.invalidHex, '#ff5a52', 'Standard wall-line invalid outline');
  const hudSrc = read('src', 'ui', 'hud.ts');
  assert.match(hudSrc, /stdColors \? '#a8ff4a' : sem\.friendlyHex/, 'Standard marquee outline');
  assert.match(hudSrc, /stdColors \? \(segs > 0 \? '#b8fff0' : '#ffb8b2'\)/, 'Standard wall-line text tints');
  assert.match(hudSrc, /`\$\{glyphs \? '✓ ' : ''\}VALID GROUND`/, 'placement tag glyphs only in colour-vision modes');
});

/** Splits a selector list on its top-level commas (not the ones inside `:not(...)` or `:where(...)`). */
const splitSelectors = (sel: string): string[] => splitTopLevelSelectors(sel, false);

test('Reduced Motion On ends the lobby entrance and stops the drift; Off wins over the OS setting', () => {
  // The root attribute: On and Off are explicit, Auto leaves the OS media query in charge.
  assert.equal(reducedMotionDataset('on', true), 'true');
  assert.equal(reducedMotionDataset('on', false), 'true');
  assert.equal(reducedMotionDataset('off', true), 'false');
  assert.equal(reducedMotionDataset('auto', true), 'true');
  assert.equal(reducedMotionDataset('auto', false), 'auto');
  assert.match(read('src', 'main.ts'), /dataset\.reducedMotion = reducedMotionDataset\(/);

  // Every rule in an OS reduced-motion block steps aside when the in-game setting is Off.
  const offGate = ":where(:root:not([data-reduced-motion='false']))";
  const sheets = [
    ...fs.readdirSync(path.join(rootDir, 'styles')).map((f) => `styles/${f}`),
    ...fs.readdirSync(path.join(rootDir, 'styles', 'hud')).map((f) => `styles/hud/${f}`),
  ].filter((f) => f.endsWith('.css'));
  let gated = 0;
  for (const file of sheets) {
    const css = read(...file.split('/')).replace(/\/\*[\s\S]*?\*\//g, '');
    const head = '@media (prefers-reduced-motion: reduce) {';
    for (let i = css.indexOf(head); i >= 0; i = css.indexOf(head, i + 1)) {
      let depth = 1;
      let k = i + head.length;
      while (depth) {
        if (css[k] === '{') depth++;
        else if (css[k] === '}') depth--;
        k++;
      }
      for (const { sel } of cssRules(css.slice(i + head.length, k - 1))) {
        for (const one of splitSelectors(sel)) {
          assert.ok(one.trim().startsWith(offGate), `${file}: "${one.trim()}" ignores the in-game Off setting`);
          gated++;
        }
      }
    }
  }
  assert.ok(gated > 40, `checked ${gated} reduced-motion selectors`);

  // In-game On: the lobby entrance swaps to the short fade whose end clears it, the fx layers are
  // hidden, and the scene stops drifting.
  const lobby = read('styles', 'hud', 'lobbyEntrance.css');
  const onRule = (selector: string) =>
    cssRules(lobby).find((r) =>
      splitSelectors(r.sel).some((s) => s.trim() === `:root[data-reduced-motion='true'] ${selector}`)
    );
  assert.match(onRule('#skirmish-dialog.is-entering')?.body || '', /animation:\s*lobbyReducedIn/);
  assert.match(onRule('#skirmish-dialog.is-entering .lobby-fx')?.body || '', /display:\s*none/);
  assert.match(onRule('.lobby-stage.is-raised .lobby-stage-img')?.body || '', /animation:\s*none/);
  assert.ok(LOBBY_ENTRANCE_END_ANIMATIONS.includes('lobbyReducedIn'));
  // The full-motion transparent panel is not used while On, and is used while Off whatever the OS says.
  assert.match(lobby, /:where\(:root:not\(\[data-reduced-motion='true'\]\)\) #skirmish-dialog\.is-entering \{/);
  assert.match(
    lobby,
    /:root\[data-reduced-motion='false'\] #skirmish-dialog\.is-entering \{\s*background: transparent/
  );

  // The blanket animation kill leaves the lobby entrance layers to their own rules.
  const tokens = read('styles', 'hud', 'tokens.css');
  for (const prefix of [offGate, ":root[data-reduced-motion='true']"]) {
    const kill = cssRules(tokens).find((r) => r.sel.includes(`${prefix} .comic-dialog`));
    assert.ok(kill, `${prefix} blanket kill present`);
    for (const one of splitSelectors(kill.sel).filter((s) => s.includes('.comic-dialog'))) {
      assert.match(one, /:not\(\.lobby-fx, \.lobby-fx \*\)/, `${one.trim()} exempts the lobby fx`);
    }
  }
});

test('HUD scale zooms each HUD block once: no --hud-scale zoom inside another (#176)', () => {
  // Every simple `.class` / `#id` rule that applies the HUD scale as a zoom.
  const zoomed = new Set();
  for (const dir of [['styles'], ['styles', 'hud']]) {
    for (const f of fs.readdirSync(path.join(rootDir, ...dir)).filter((n) => n.endsWith('.css'))) {
      for (const { sel, body } of cssRules(read(...dir, f))) {
        if (!/zoom:\s*var\(--hud-scale/.test(body)) continue;
        for (const one of splitSelectors(sel)) {
          const m = one.trim().match(/^([.#])([\w-]+)$/);
          assert.ok(m, `${f}: HUD-scale zoom on a simple class or id selector (got "${one.trim()}")`);
          zoomed.add(one.trim());
        }
      }
    }
  }
  assert.ok(zoomed.has('#command-sidebar'));
  assert.ok(!zoomed.has('.build-tabs'), 'the build-tab rail inherits the sidebar zoom');

  // Walk index.html and the panels mounted from script; no zoomed element sits inside another.
  const html = read('index.html').replace(/<!--[\s\S]*?-->/g, '');
  const voidTags = new Set([
    'area',
    'base',
    'br',
    'col',
    'embed',
    'hr',
    'img',
    'input',
    'link',
    'meta',
    'source',
    'wbr',
  ]);
  const stack: Array<{ tag: string; attrs: string; zoom: boolean }> = [];
  let checked = 0;
  for (const m of html.matchAll(/<(\/?)([a-zA-Z][\w-]*)([^>]*?)(\/?)>/g)) {
    const [, close, tag, attrs, selfClose] = m;
    if (close) {
      while (stack.length && stack.pop()?.tag !== tag);
      continue;
    }
    const id = attrs.match(/\bid="([^"]+)"/)?.[1];
    const classes = (attrs.match(/\bclass="([^"]+)"/)?.[1] || '').split(/\s+/);
    const zoom = Boolean((id && zoomed.has(`#${id}`)) || classes.some((c) => zoomed.has(`.${c}`)));
    if (zoom) {
      checked++;
      const outer = stack.find((s) => s.zoom);
      assert.ok(!outer, `<${tag} ${attrs.trim()}> is zoomed inside an already zoomed <${outer?.tag} ${outer?.attrs}>`);
    }
    if (!selfClose && !voidTags.has(tag.toLowerCase())) stack.push({ tag, attrs: attrs.trim(), zoom });
  }
  assert.ok(checked >= 6, `checked ${checked} zoomed HUD blocks`);
  // The first-match coach panel is mounted on #app, which has no zoom of its own.
  assert.match(read('src', 'ui', 'ftueCoach.ts'), /document\.getElementById\('app'\) \|\| document\.body/);
});

// ---------------------------------------------------------------------------------------------
// Keybinds: pushes, the editor, unsafe keys, and live key labels.
// ---------------------------------------------------------------------------------------------

function withFakeDom<T>(
  elements: Record<string, FakeElement>,
  fn: () => T,
  extra: { document?: Record<string, unknown>; window?: Record<string, unknown> } = {}
): T {
  const restore = overrideGlobals({
    document: {
      documentElement: createFakeElement('html'),
      body: createFakeElement('body'),
      createElement: (t: string) => createFakeElement(t),
      getElementById: (id: string) => elements[`#${id}`] || null,
      querySelector: (sel: string) => elements[sel] || null,
      querySelectorAll: () => [],
      ...extra.document,
    },
    window: { addEventListener() {}, removeEventListener() {}, ...extra.window },
  });
  try {
    return fn();
  } finally {
    restore();
  }
}

test('settings changes push keybinds only when the map changed, once per receiver (#176)', () => {
  const saved: KeybindMap[] = [];
  const sync = createKeybindSync((m) => saved.push(m));
  const pushes: string[] = [];
  const hud = { setKeybinds: () => pushes.push('hud') };
  const dialogs = { setKeybinds: () => pushes.push('dialogs') };
  const push = (r: { setKeybinds?: (m: KeybindMap) => unknown }, m: KeybindMap) => {
    r.setKeybinds?.(m);
  };
  const map = { ...DEFAULT_KEYBINDS };
  // Boot: the HUD and dialogs do not exist yet; they get the map when they appear.
  assert.equal(sync(map, [null, null], push), 0);
  assert.equal(sync({ ...map }, [hud, dialogs], push), 2);
  // Mute, music, speed and volume changes re-apply an equal map: nothing is rebuilt or saved again.
  for (let i = 0; i < 5; i++) assert.equal(sync({ ...map }, [hud, dialogs], push), 0);
  assert.deepEqual(pushes, ['hud', 'dialogs']);
  assert.equal(saved.length, 1);
  // A remap reaches everyone once.
  assert.equal(sync({ ...map, stop: 'KeyJ', springSleeper: 'KeyZ' }, [hud, dialogs], push), 2);
  assert.equal(saved.length, 2);

  const main = read('src', 'main.ts');
  const body = main.slice(main.indexOf('const applyAccessibilitySettings'), main.indexOf('const mergeSettingsPatch'));
  assert.match(body, /syncKeybinds\(settings\.keybinds, \[ftueCoach, inputRef, hudRef, dialogsRef\]/);
  assert.doesNotMatch(body, /hudRef\?\.setKeybinds|dialogsRef\?\.setKeybinds|saveKeybindMap\(/);
});

test('keybind editor: named buttons, focus kept through a capture, live status, unsafe keys refused (#176)', () => {
  const list = createFakeElement('div', 'settings-keybinds-list');
  const status = createFakeElement('span', 'settings-keybind-status');
  interface FakeKeyEvent {
    code: string;
    preventDefault(): void;
    stopPropagation(): void;
  }
  let captureHandler: ((ev: FakeKeyEvent) => void) | null = null;
  const patches: Array<{ keybinds?: KeybindMap }> = [];
  const dialogs = Object.create(DialogsController.prototype);
  Object.assign(dialogs, {
    settingsKeybindsList: list,
    settingsKeybindStatus: status,
    _keybinds: { ...DEFAULT_KEYBINDS },
    _capturingKeybindAction: null,
    _onKeybindCaptureKeyDown: null,
    _helpFaction: 'ironbloom',
    _helpQuery: '',
    _helpCategory: 'ALL',
    helpDialog: null,
    setVoiceCmd: { checked: true },
    onUiClick() {},
    onSettingsChange: (p: { keybinds?: KeybindMap }) => patches.push(p),
  });
  const key = (code: string): FakeKeyEvent => ({ code, preventDefault() {}, stopPropagation() {} });
  withFakeDom(
    {},
    () => {
      dialogs._renderKeybindRows();
      const stopBtn = () => list.querySelectorAll('.setting-keybind-btn').find((b) => b.dataset.action === 'stop');
      const btn = stopBtn();
      assert.ok(btn, 'stop button exists');
      assert.equal(btn.textContent, 'Z');
      assert.equal(btn.getAttribute('aria-label'), 'Stop Units: Z');

      dialogs._startKeybindCapture('stop');
      assert.equal(stopBtn(), btn, 'starting a capture keeps the same button, so focus stays on it');
      assert.equal(btn.getAttribute('aria-label'), 'Stop Units: press a key');
      assert.equal(btn.getAttribute('aria-pressed'), 'true');

      assert.ok(captureHandler, 'capture handler registered');
      captureHandler(key('F5'));
      assert.match(status.textContent, /Function keys are reserved/);
      captureHandler(key('KeyV'));
      assert.match(status.textContent, /push-to-talk/);
      assert.equal(patches.length, 0, 'refused keys bind nothing');

      captureHandler(key('Backslash'));
      assert.equal(stopBtn(), btn, 'finishing a capture keeps the same button');
      assert.equal(btn.getAttribute('aria-label'), 'Stop Units: \\');
      assert.equal(patches.at(-1)?.keybinds?.stop, 'Backslash');
    },
    {
      window: {
        addEventListener: (_t: string, fn: (ev: FakeKeyEvent) => void) => (captureHandler = fn),
        removeEventListener() {},
      },
    }
  );

  // A swap may not move V onto another action while voice commands are on.
  dialogs._keybinds = { ...DEFAULT_KEYBINDS };
  withFakeDom(
    {},
    () => {
      dialogs._renderKeybindRows();
      dialogs._startKeybindCapture('powerRecon'); // V
      assert.ok(captureHandler, 'capture handler registered');
      captureHandler(key('KeyX')); // EMP would get V
      assert.match(status.textContent, /cannot take V/);
    },
    {
      window: {
        addEventListener: (_t: string, fn: (ev: FakeKeyEvent) => void) => (captureHandler = fn),
        removeEventListener() {},
      },
    }
  );

  const html = read('index.html');
  assert.match(
    html,
    /id="settings-keybind-status" class="[^"]*settings-keybinds-status[^"]*" role="status" aria-live="polite"/
  );
  assert.match(read('styles', 'hud', 'lobbyRosterSettings.css'), /\.settings-keybinds-status \{/);

  // Unsafe keys: function keys are reserved, and a stored F5 binding falls back to the default.
  for (const f of ['F5', 'F11', 'F12']) assert.equal(isValidBindableKeyCode(f), false, `${f} is reserved`);
  assert.equal(normalizeKeybindMap({ ...DEFAULT_KEYBINDS, powerEmp: 'F5' }).powerEmp, DEFAULT_KEYBINDS.powerEmp);
  assert.equal(getKeybindRefusal('KeyV', { voiceCommandsOn: false }), null);
  assert.match(getKeybindRefusal('KeyV', { voiceCommandsOn: true }) ?? '', /push-to-talk/);
  for (const k of ['KeyH', 'BracketLeft', 'BracketRight']) {
    assert.equal(getKeybindRefusal(k, {}), null);
    assert.match(getKeybindRefusal(k, { observing: true }) ?? '', /observer view/);
  }
});

test('power buttons keep their visible state as the name; remapped keys reach titles and shortcuts (#176, #177)', () => {
  const mk = (id: string) => createFakeElement('button', id);
  const els: Record<string, FakeElement> = {
    '#btn-power-emp': mk('btn-power-emp'),
    '#btn-power-recon': mk('btn-power-recon'),
    '#btn-power-catalyst': mk('btn-power-catalyst'),
    '#cmd-attack-move': mk('cmd-attack-move'),
    '#cmd-stop': mk('cmd-stop'),
    '#btn-tech': mk('btn-tech'),
    '#alert-ticker': mk('alert-ticker'),
  };
  const hud = Object.create(HUDController.prototype);
  Object.assign(hud, {
    _activeFaction: 'ironbloom',
    btnPowerEmp: els['#btn-power-emp'],
    btnPowerRecon: els['#btn-power-recon'],
    btnPowerCatalyst: els['#btn-power-catalyst'],
    productionGrid: null,
  });
  withFakeDom(els, () => {
    hud.setKeybinds({
      ...DEFAULT_KEYBINDS,
      stop: 'KeyJ',
      springSleeper: 'KeyZ',
      attackMove: 'KeyF',
      selectAllArmy: 'KeyG',
    });
  });
  const emp = els['#btn-power-emp'];
  assert.equal(emp.getAttribute('aria-label'), null, 'no aria-label hides the LOCKED / cooldown status');
  const descId = emp.getAttribute('aria-describedby');
  const desc = emp.querySelector(`#${descId}`);
  assert.ok(desc && desc.hidden && /\(X\): /.test(desc.textContent), 'name, key and description in the description');
  assert.equal(els['#cmd-stop'].title, 'Stop (J)');
  assert.equal(els['#cmd-attack-move'].title, 'Attack-Move (F)');
  assert.match(els['#btn-tech'].title, /\(T\)$/);
  assert.equal(els['#alert-ticker'].getAttribute('aria-keyshortcuts'), 'B');
  withFakeDom(els, () => hud.setKeybinds({ ...DEFAULT_KEYBINDS, jumpAlert: 'Slash' }));
  assert.equal(els['#alert-ticker'].getAttribute('aria-keyshortcuts'), '/');
  assert.doesNotMatch(read('index.html'), /id="btn-power-[a-z]+"[^>]*aria-label/);

  // Command menu resume and tech dialog keycaps follow the bindings.
  const resume = createFakeElement('span');
  const techEsc = createFakeElement('span');
  const dialogs = Object.create(DialogsController.prototype);
  Object.assign(dialogs, {
    settingsKeybindsList: null,
    helpDialog: null,
    _helpFaction: 'ironbloom',
    _helpQuery: '',
    _helpCategory: 'ALL',
  });
  withFakeDom({ '#btn-cmd-resume .k': resume, '#tech-dialog .dh-esc': techEsc }, () =>
    dialogs.setKeybinds({
      ...DEFAULT_KEYBINDS,
      pauseAlt: 'KeyF',
      selectAllArmy: 'Space',
      techTree: 'KeyY',
      advanceWonder: 'KeyT',
    })
  );
  assert.equal(resume.textContent, 'F');
  assert.equal(techEsc.textContent, 'Y');

  // The Field Manual lists chat and the strategy actions, with remapped keys.
  const rows = getManualHotkeys('ironbloom', {
    ...DEFAULT_KEYBINDS,
    chat: 'Backslash',
    springSleeper: 'KeyU',
    packDeploy: 'KeyJ',
  });
  assert.deepEqual(rows.find((r) => r.desc.startsWith('Open chat'))?.keys, ['\\']);
  assert.deepEqual(rows.find((r) => r.desc.startsWith('Spring Sleeper'))?.keys, ['U', 'L', 'Y', 'K']);
});

test('low power names the faction power plant without instructions; compact toggle uses is-active (#177)', () => {
  const hud = Object.create(HUDController.prototype);
  const shown: Array<[string, string, string]> = [];
  hud._highlightDockCard = (kind: string, id: string, text: string) => shown.push([kind, id, text]);
  hud._guideMissingPrerequisite(
    { localTeam: 0, teams: [{ faction: 'chitin' }], buildings: [] },
    'power',
    'catalyst_strike',
    [],
    true
  );
  const plant = getDefName(BUILDINGS.power, 'chitin').toUpperCase();
  assert.deepEqual(shown[0], ['building', 'power', `LOW POWER · ${plant}`]);
  assert.doesNotMatch(shown[0][2], /Build|Turbine/);

  assert.match(read('src', 'ui', 'hud.ts'), /'bt prod-compact-btn is-active'/);
  assert.doesNotMatch(read('src', 'ui', 'hud.ts'), /prod-compact-btn on'/);
  assert.match(read('styles', 'hud', 'commandDock.css'), /\.prod-compact-btn\.is-active/);
});

test('Issue #223: ExpansionHud mutator-only mount does not hijack live HUD widgets or callbacks', async () => {
  const { ExpansionHud } = await import('../src/ui/expansionHud.js');
  const elementsById = new Map<string, FakeElement>();
  const makeMockEl = (tag: string): FakeElement => {
    const el = createFakeElement(tag || 'div');
    let idVal = '';
    let htmlVal = '';
    Object.defineProperty(el, 'id', {
      configurable: true,
      enumerable: true,
      get: () => idVal,
      set(v: string) {
        idVal = String(v || '');
        if (idVal) elementsById.set(idVal, el);
      },
    });
    const baseQuerySelector = el.querySelector.bind(el);
    el.querySelector = (sel: string) =>
      sel.startsWith('#') ? elementsById.get(sel.slice(1)) || null : baseQuerySelector(sel);
    Object.defineProperty(el, 'innerHTML', {
      configurable: true,
      enumerable: true,
      get: () => htmlVal,
      set(html: string) {
        htmlVal = html;
        if (html.includes('id="btn-calldown-bunker"')) {
          const vaultToggle = makeMockEl('button');
          vaultToggle.id = 'relic-vault-toggle-btn';
          const bunker = makeMockEl('button');
          bunker.id = 'btn-calldown-bunker';
          const skydrop = makeMockEl('button');
          skydrop.id = 'btn-calldown-skydrop';
          const calldowns = makeMockEl('div');
          calldowns.id = 'expansion-calldowns';
          calldowns.append(bunker, skydrop);
          el.append(vaultToggle, calldowns);
        } else if (html.includes('id="cataclysm-jump-btn"')) {
          const jump = makeMockEl('button');
          jump.id = 'cataclysm-jump-btn';
          el.append(jump);
        } else if (html.includes('id="owned-anchors-list"')) {
          const list = makeMockEl('div');
          list.id = 'owned-anchors-list';
          el.append(list);
        }
      },
    });
    return el;
  };
  const intelCol = makeMockEl('div');
  intelCol.id = 'hud-intel-column';
  const mutatorsHost = makeMockEl('div');
  mutatorsHost.id = 'lobby-mutators-host';

  const restore = overrideGlobals({
    document: {
      body: makeMockEl('body'),
      createElement: (tag: string) => makeMockEl(tag),
      getElementById: (id: string) => elementsById.get(id) || null,
      addEventListener() {},
      removeEventListener() {},
    },
  });
  try {
    // 1. DialogsController mounts mutators-only before HUDController mounts
    const mutatorHud = new ExpansionHud();
    mutatorHud.mount({
      mutatorsContainer: mutatorsHost as unknown as HTMLElement,
      mutators: {},
      onMutatorChange: () => {},
    });
    assert.equal(elementsById.has('relic-vault-strip'), false, 'mutator mount must not build vault strip');
    assert.equal(elementsById.has('cataclysm-banner'), false, 'mutator mount must not build cataclysm banner');
    assert.equal(elementsById.has('owned-anchors-strip'), false, 'mutator mount must not build anchors strip');

    // 2. HUDController mounts real ExpansionHud afterwards and binds all callbacks
    let bunkerCalls = 0;
    let skyDropCalls = 0;
    const jumped: Array<{ x: number; z: number }> = [];
    const liveHud = new ExpansionHud({
      callbacks: {
        onCallDropBunker: () => bunkerCalls++,
        onCallSkyDrop: () => skyDropCalls++,
        onJumpToTarget: (pos) => jumped.push(pos),
      },
    });
    liveHud.mount({});
    (liveHud as unknown as { _lastCataclysmTarget: { x: number; z: number } })._lastCataclysmTarget = { x: 42, z: 84 };
    elementsById.get('btn-calldown-bunker')?.dispatchEvent({ type: 'click', stopPropagation() {} });
    elementsById.get('btn-calldown-skydrop')?.dispatchEvent({ type: 'click', stopPropagation() {} });
    elementsById.get('cataclysm-jump-btn')?.dispatchEvent({ type: 'click', stopPropagation() {} });
    const anchorBtn = makeMockEl('button');
    anchorBtn.className = 'owned-anchor-chip';
    anchorBtn.dataset = { x: '12', z: '34' };
    elementsById.get('owned-anchors-list')?.appendChild(anchorBtn);
    elementsById.get('owned-anchors-list')?.dispatchEvent({ type: 'click', target: anchorBtn });

    assert.equal(bunkerCalls, 1);
    assert.equal(skyDropCalls, 1);
    assert.deepEqual(jumped, [
      { x: 42, z: 84 },
      { x: 12, z: 34 },
    ]);
  } finally {
    restore();
  }
});

test('Issue #223: --lime token alias, #hudv2-command-bar placement/observer/intro, and HudV2/CSS guards', async () => {
  const tokens = read('styles', 'hud', 'tokens.css');
  assert.match(tokens, /--lime:\s*var\(--acid-lime\);/);
  assert.match(tokens, /\.rts-virtual-hover:is\([^)]*\.prod-card[^)]*\.build-tab[^)]*\.dock-btn/);

  const hudV2Css = read('styles', 'hudV2.css');
  assert.match(
    hudV2Css,
    /\.hudv2-command-bar\s*\{\s*position:\s*fixed;\s*right:\s*354px;\s*bottom:\s*108px;\s*z-index:\s*19;[\s\S]*zoom:\s*var\(--hud-scale,\s*1\);/
  );
  assert.match(hudV2Css, /:root\[data-reduced-motion='true'\]\s+\.hudv2-directive-btn\.is-active/);
  assert.doesNotMatch(hudV2Css, /hudv2-edict-btn|hudv2-squad-btn/);

  for (const rel of [
    ['styles', 'expansion.css'],
    ['styles', 'loading.css'],
    ['styles', 'hud', 'lobbyEntrance.css'],
  ]) {
    assert.match(read(...rel), /:root\[data-reduced-motion='true'\]/, `${rel.join('/')} honors data-reduced-motion`);
  }

  const { MATCH_INTRO_HUD_IDS } = await import('../src/ui/matchIntro.js');
  assert.ok(MATCH_INTRO_HUD_IDS.includes('hudv2-command-bar'));
  assert.match(read('styles', 'hud', 'observer.css'), /body\.observer-mode #hudv2-command-bar/);

  // _updateDirectivesAndDoctrines skips playerTeam < 0 and hides command bar
  const hv2 = Object.create(HudV2.prototype);
  let cmdHidden = false;
  hv2.commandBarEl = {
    get hidden() {
      return cmdHidden;
    },
    set hidden(v) {
      cmdHidden = Boolean(v);
    },
  };
  hv2._domCache = Object.create(null);
  hv2._setHidden = (k: string, el: { hidden: boolean } | null, v: boolean) => {
    hv2._domCache[k] = v;
    if (el) el.hidden = v;
  };
  hv2._updateDirectivesAndDoctrines({ teams: [{ faction: 'ironbloom' }] }, -1, {}, null, null);
  assert.equal(cmdHidden, true);

  // Settings keybind status class & 0.5x / 8x replay buttons
  const html = read('index.html');
  assert.match(html, /id="settings-keybind-status" class="nm settings-keybinds-status"/);
  assert.match(html, /class="bt nm replay-speed-btn" data-replay-speed="0\.5"/);
  assert.match(html, /class="bt nm replay-speed-btn" data-replay-speed="8"/);
});

test('Issue #223: dialogs.closeAll suppresses stale dialog close macrotasks and resets publish panels', async () => {
  const { DialogsController } = await import('../src/ui/dialogs.js');
  let endgameCloseCount = 0;
  let pauseChangeCount = 0;
  const mkDialog = () => {
    const listeners = new Map<string, Array<() => void>>();
    return {
      open: false,
      returnValue: '',
      addEventListener: (t: string, fn: () => void) => {
        let arr = listeners.get(t);
        if (!arr) {
          arr = [];
          listeners.set(t, arr);
        }
        arr.push(fn);
      },
      showModal() {
        this.open = true;
      },
      close(rv = '') {
        this.open = false;
        this.returnValue = rv;
        // Simulate browser macrotask close event firing after closeAll() returns
        queueMicrotask(() => {
          for (const fn of listeners.get('close') || []) fn();
        });
      },
      contains: () => false,
    };
  };

  const ctrl = Object.create(DialogsController.prototype);
  ctrl._dialogSeq = 0;
  ctrl._dialogOpenSeq = new WeakMap();
  ctrl._dialogSuppressSeq = new WeakMap();
  ctrl.skirmishDialog = mkDialog();
  ctrl.helpDialog = mkDialog();
  ctrl.techDialog = mkDialog();
  ctrl.settingsDialog = mkDialog();
  ctrl.savesDialog = mkDialog();
  ctrl.endgameDialog = mkDialog();
  ctrl.commandMenuDialog = mkDialog();
  ctrl._wasPausedBeforeModal = false;
  ctrl._endgameCanRematch = true;
  ctrl._stopOpenLobbiesPolling = () => {};
  ctrl.lobbyStage = { lower() {} };
  ctrl.onEndgameClose = () => endgameCloseCount++;
  ctrl.onPauseChange = () => pauseChangeCount++;
  ctrl.onUiClick = () => {};
  ctrl.onModalClose = () => {};
  ctrl.isAnyModalOpen = () => false;

  // Bind close handlers like _bindEvents
  ctrl.endgameDialog.addEventListener('close', () => {
    if (ctrl._shouldIgnoreSuppressedClose(ctrl.endgameDialog)) return;
    ctrl.onEndgameClose();
  });
  ctrl.skirmishDialog.addEventListener('close', () => {
    if (ctrl._shouldIgnoreSuppressedClose(ctrl.skirmishDialog)) return;
    ctrl.onPauseChange(false);
  });

  ctrl._markDialogOpened(ctrl.endgameDialog);
  ctrl.endgameDialog.showModal();
  ctrl._markDialogOpened(ctrl.skirmishDialog);
  ctrl.skirmishDialog.showModal();

  ctrl.closeAll();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(endgameCloseCount, 1, 'closeAll fires onEndgameClose exactly once');
  assert.equal(pauseChangeCount, 0, 'suppressed skirmishDialog close does not leak onPauseChange');

  // Re-opening and closing normally fires onEndgameClose again
  ctrl._markDialogOpened(ctrl.endgameDialog);
  ctrl.endgameDialog.showModal();
  ctrl.endgameDialog.close('');
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(endgameCloseCount, 2);

  // resetPublishPanels hides and clears both publish panels
  ctrl.savesPublishPanel = { hidden: false };
  ctrl.savesPublishTitle = { value: 'Old Replay' };
  ctrl.savesPublishStatus = { textContent: 'Published!' };
  ctrl.savesPublishResult = { hidden: false };
  ctrl.savesPublishUrl = { value: 'https://malfuture.com/r/123' };
  ctrl.btnSavesPublishConfirm = { disabled: true };
  ctrl.endgamePublishPanel = { hidden: false };
  ctrl.endgamePublishTitle = { value: 'Old' };
  ctrl.endgamePublishStatus = { textContent: 'Done' };
  ctrl.endgamePublishResult = { hidden: false };
  ctrl.endgamePublishUrl = { value: 'https://malfuture.com/r/456' };
  ctrl.btnEndgamePublishConfirm = { disabled: true };
  ctrl.resetPublishPanels();
  assert.equal(ctrl.savesPublishPanel.hidden, true);
  assert.equal(ctrl.savesPublishTitle.value, '');
  assert.equal(ctrl.savesPublishUrl.value, '');
  assert.equal(ctrl.btnSavesPublishConfirm.disabled, false);
  assert.equal(ctrl.endgamePublishPanel.hidden, true);
});

test('Issue #223: InputController pointercancel/Escape wall abort, KeyZ non-combat stop, bookmark yaw/height, voicePtt', async () => {
  const { InputController, KEYBIND_ACTION_META } = await import('../src/game/input.js');
  assert.ok(
    KEYBIND_ACTION_META.some((m) => m.id === 'voicePtt' && m.defaultCode === 'Backquote'),
    'voicePtt is rebindable and does not collide with KeyV powerRecon'
  );
  assert.equal(DEFAULT_KEYBINDS.powerRecon, 'KeyV');
  assert.equal(DEFAULT_KEYBINDS.voicePtt, 'Backquote');

  const voiceEntry = getManualHotkeys('ironbloom', { ...DEFAULT_KEYBINDS, voicePtt: 'Slash' }).find((e) =>
    e.desc.includes('Voice Commander')
  );
  assert.equal(voiceEntry?.keys[0], '/ (Voice ON)');

  // Wall painting abort on resetInputState / pointercancel, KeyZ stops non-combat units, bookmark restores yaw/height
  const fakeCam = {
    targetX: 10,
    targetZ: 20,
    goalTargetX: 10,
    goalTargetZ: 20,
    yaw: 0.78,
    goalYaw: 0.78,
    height: 36,
    goalHeight: 36,
    minHeight: 14,
    maxHeight: 80,
    jumpTo(x: number, z: number) {
      this.goalTargetX = x;
      this.goalTargetZ = z;
    },
  };
  const stoppedIds: number[] = [];
  const fakeSim = {
    localTeam: 0,
    units: [
      { id: 11, type: 'harvester', team: 0, hp: 100, dead: false },
      { id: 12, type: 'engineer', team: 0, hp: 80, dead: false },
    ],
    buildings: [],
    issueStop(ids: number[]) {
      stoppedIds.push(...ids);
    },
  };
  const canvasListeners = new Map<string, Array<(ev: Record<string, unknown>) => void>>();
  const fakeCanvas = {
    clientWidth: 1280,
    clientHeight: 720,
    style: { cursor: '' },
    addEventListener: (t: string, fn: (ev: Record<string, unknown>) => void) => {
      let arr = canvasListeners.get(t);
      if (!arr) {
        arr = [];
        canvasListeners.set(t, arr);
      }
      arr.push(fn);
    },
    hasPointerCapture: () => false,
    setPointerCapture() {},
    releasePointerCapture() {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 1280, height: 720 }),
  };
  const uiState = {
    mode: 'normal',
    selectedIds: [11, 12],
    orderMarkers: [],
    marquee: { active: false, x0: null, y0: null, x1: null, y1: null },
    placement: {
      active: true,
      type: 'wall',
      tx: 5,
      tz: 5,
      valid: true,
      lineTiles: [{ tx: 5, tz: 5, valid: true }],
      lineCount: 1,
    },
  };
  const restore = overrideGlobals({
    window: { addEventListener() {}, removeEventListener() {} },
    document: { documentElement: { addEventListener() {} }, addEventListener() {} },
  });
  const cycled: string[] = [];
  try {
    type InputOpts = ConstructorParameters<typeof InputController>[1];
    const ic = new InputController(fakeCanvas as unknown as HTMLCanvasElement, {
      camera: fakeCam as unknown as InputOpts['camera'],
      getSim: () => fakeSim as unknown as ReturnType<InputOpts['getSim']>,
      uiState,
      nativeRtsControls: true,
      onJumpToHarvester: () => cycled.push('hauler'),
      onJumpToSalvager: () => cycled.push('crawler'),
    });
    let committed = 0;
    const icAny = ic as unknown as {
      _commitWallDragLine: () => boolean;
      _wallPainting: boolean;
      _leftDown: boolean;
      _onKeyDown: (ev: Record<string, unknown>) => void;
      saveCameraBookmark: (slot: number) => unknown;
      jumpToCameraBookmark: (slot: number) => boolean;
    };
    icAny._commitWallDragLine = () => {
      committed++;
      return true;
    };
    icAny._wallPainting = true;
    icAny._leftDown = true;
    for (const fn of canvasListeners.get('pointercancel') || []) {
      fn({ type: 'pointercancel', button: 0, pointerId: 1 });
    }
    assert.equal(committed, 0, 'pointercancel must not commit wall purchases');
    assert.equal(icAny._wallPainting, false);
    assert.equal(uiState.placement.lineTiles, null);

    // I cycles the haulers and Shift+I the salvage crawlers, on whichever key the player bound.
    const press = (code: string, shiftKey: boolean) =>
      icAny._onKeyDown({ code, metaKey: false, ctrlKey: false, altKey: false, shiftKey });
    press('KeyI', false);
    press('KeyI', true);
    assert.deepEqual(cycled, ['hauler', 'crawler']);

    // KeyZ stops harvester & engineer (non-combat units)
    icAny._onKeyDown({ code: 'KeyZ', metaKey: false, ctrlKey: false, altKey: false, shiftKey: false });
    assert.deepEqual(stoppedIds, [11, 12]);

    // Bookmark saves and restores yaw & height
    fakeCam.yaw = 1.25;
    fakeCam.height = 48;
    fakeCam.goalTargetX = 50;
    fakeCam.goalTargetZ = 60;
    icAny.saveCameraBookmark(3);
    fakeCam.yaw = 0.5;
    fakeCam.goalYaw = 0.5;
    fakeCam.height = 22;
    fakeCam.goalHeight = 22;
    assert.equal(icAny.jumpToCameraBookmark(3), true);
    assert.equal(fakeCam.goalTargetX, 50);
    assert.equal(fakeCam.goalTargetZ, 60);
    assert.equal(fakeCam.goalYaw, 1.25);
    assert.equal(fakeCam.goalHeight, 48);
    ic.destroy();
  } finally {
    restore();
  }
});

test('black market: BUY 100 spends the shown price and really buys 100 Alloy', async () => {
  const { HudV2 } = await import('../src/ui/hudV2.js');
  const trades: Array<[string, number]> = [];
  const v2 = new HudV2({
    callbacks: { onTradeMarket: (action: string, amount: number) => trades.push([action, amount]) },
  });
  v2._buyHundredAlloy();
  assert.equal(trades.length, 0, 'no trade before the HUD has read a price');

  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false, weatherEnabled: false });
  sim.step(1 / 20); // the exchange refreshes its price every tick
  const team = sim.teams[0];
  team.credits = 3000;
  team.alloy = 0;
  const strat = sim.strategy as unknown as { marketPrice: number };
  v2.marketBarEl = { querySelector: () => null } as unknown as HTMLElement;
  v2._updateEconomyAndMarket(sim, team, strat, null);
  v2._buyHundredAlloy();
  assert.deepEqual(trades, [['buy_alloy', strat.marketPrice]], 'the click spends the shown price');

  assert.ok(sim.executeNetCommand(0, 'tradeMarket', { action: 'buy_alloy', amount: trades[0][1] }));
  assert.ok(Math.abs(team.alloy - 100) < 1, `one click buys 100 Alloy (got ${team.alloy})`);
  assert.equal(team.credits, 3000 - trades[0][1]);
  v2.dispose();
});

test('HUD VTX/min estimator tracks large boosted harvester deposits (>= 450) and ignores spending/smelting', async () => {
  const { HudV2 } = await import('../src/ui/hudV2.js');
  const v2 = new HudV2({});
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false, weatherEnabled: false });
  const team = sim.teams[0];
  team.storageCap = 50000;
  team.credits = 1000;
  sim.stats[0].earned = 0;

  // Prime estimator at t=10
  sim.time = 10;
  v2._estimateVtxPerMin(sim, team, null);

  // Two large 640-VTX boosted Voltaic deposits while also spending 900 VTX on production
  sim.time = 20;
  sim.depositCredits(0, 640);
  team.credits -= 900; // net credits dropped, but gross VTX earned rose by 640
  v2._estimateVtxPerMin(sim, team, null);

  sim.time = 30;
  sim.depositCredits(0, 640);
  const rate = v2._estimateVtxPerMin(sim, team, null);
  assert.ok(
    rate >= 3000 && rate <= 4500,
    `Expected ~3840 VTX/min from 1280 VTX earned over 20s despite spending and >450 deposits (got ${rate})`
  );
  v2.dispose();
});

test('jumpToAlert prioritizes live pings and fresh viewer alerts over expired _lastAlertPing and skips (0, 0)', () => {
  const main = read('src', 'main.ts');
  assert.match(main, /const hasLivePing = Array\.isArray\(sim\.alertPings\) && sim\.alertPings\.length > 0;/);
  assert.match(main, /const freshAlert = findViewerAlert\(10\.0\);/);
  assert.match(main, /\(a\.x === 0 && a\.z === 0\)/);
});
