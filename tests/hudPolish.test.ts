// In-match HUD polish: chat feed fit, Reconnect chip, comms log badge and plate, endgame footer,
// and the observer-host AI-only launch gate.
import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { HUDController } from '../src/ui/hud.js';
import { HoloCommsController } from '../src/ui/holoComms.js';
import { computeRoomReadySummary } from '../src/ui/frontRoom.js';
import { HudV2 } from '../src/ui/hudV2.js';
import { DEFAULT_KEYBINDS } from '../src/game/input.js';
import { getWonderStageCost } from '../src/game/strategySystem.js';
import { isArmyUnit, isHarvesterDockUnit, isSalvagerDockUnit } from '../src/game/tacticalGauntletSystem.js';
import { classifyBonusIcon, getBonusIconSvg } from '../src/ui/bonusIcons.js';
import { computeObserverSnapshot } from '../src/ui/observerHud.js';
import { computeLobbyReadyState } from '../src/net/lobbyReady.js';
import { buildLobbyTools } from '../src/net/webmcp/chatLobbyTools.js';
import { cssRuleBody as ruleBody, readRepoFile } from './uiBatchHelpers.js';

const read = readRepoFile;

function fakeChip() {
  const classes = new Set<string>();
  const attrs: Record<string, string> = {};
  return {
    hidden: true,
    textContent: '',
    attrs,
    classes,
    setAttribute(k: string, v: string) {
      attrs[k] = v;
    },
    classList: {
      toggle(name: string, on?: boolean) {
        if (on) classes.add(name);
        else classes.delete(name);
      },
    },
  };
}

function makeComms() {
  const comms = Object.create(HoloCommsController.prototype);
  comms.captionsEnabled = true;
  comms.captionHistory = [];
  comms._captionSeq = 0;
  comms._captionUnread = 0;
  comms._clockSource = null;
  comms.logOpen = false;
  comms.rootEl = null;
  comms.doc = null;
  comms.logBtnEl = null;
  comms.logDrawerEl = null;
  comms.logListEl = null;
  comms.chipLogBtnEl = fakeChip();
  comms._emitState = () => {};
  return comms;
}

test('comms chip counts unread entries; opening the log reads them and keeps the history', () => {
  const comms = makeComms();
  const chip = comms.chipLogBtnEl;
  for (let i = 0; i < 4; i++) comms._recordCaptionEntry('ironbloom', `CUE ${i}`, 'Line', 'normal');
  assert.equal(chip.hidden, false);
  assert.equal(chip.textContent, 'COMMS (4)');
  assert.ok(chip.classes.has('has-unread'));
  assert.match(chip.attrs['aria-label'], /4 unread/);

  comms.toggleCaptionLog(true);
  assert.equal(chip.textContent, 'COMMS ▾');
  comms._recordCaptionEntry('ironbloom', 'WHILE OPEN', 'Read as it lands', 'normal');
  comms.toggleCaptionLog(false);
  assert.equal(chip.textContent, 'COMMS', 'closing the log leaves no unread count');
  assert.ok(!chip.classes.has('has-unread'));
  assert.equal(comms.captionHistory.length, 5, 'history survives closing the log');

  comms._recordCaptionEntry('ironbloom', 'NEW', 'Fresh line', 'alert');
  assert.equal(chip.textContent, 'COMMS (1)');

  comms.clearCaptionHistory();
  assert.equal(chip.hidden, true);
  assert.equal(comms._captionUnread, 0);
});

test('comms log timestamps read the match clock when one is set', () => {
  const comms = makeComms();
  comms.setClockSource(() => 136.7);
  comms._recordCaptionEntry('glassbone', 'RELAY CAPTURED', 'Tactical uplink expanded.', 'normal');
  assert.equal(comms.captionHistory[0].timeLabel, '02:16');
  comms.setClockSource(() => null);
  comms._recordCaptionEntry('glassbone', 'FALLBACK', 'Wall clock', 'normal');
  assert.match(comms.captionHistory[1].timeLabel, /^\d{2}:\d{2}$/);
});

test('comms card keeps the .pl dark inner plate under its scanlines', () => {
  const css = read('styles', 'hud', 'holoComms.css');
  const body = ruleBody(css, '#holo-comms-panel::before');
  assert.match(body, /inset:\s*1px/);
  assert.match(body, /z-index:\s*-1/);
  assert.match(body, /var\(--holo-bg\)/);
  assert.match(body, /#05080d/, 'opaque base so the faction --ln tint shows only as the border');
  assert.doesNotMatch(body, /mix-blend-mode/);
});

test('Reconnect chip stays hidden offline even when it was never shown', () => {
  const hud = Object.create(HUDController.prototype);
  hud._domCache = Object.create(null);
  hud._mpStatusEl = { hidden: true, style: { display: '' } };
  hud._mpReconnectBtn = { hidden: true, style: { display: '' } };
  hud.setMultiplayerStatus(null);
  assert.equal(hud._mpReconnectBtn.hidden, true);
  assert.equal(hud._mpReconnectBtn.style.display, 'none');
  assert.equal(hud._mpStatusEl.style.display, 'none');

  const css = read('styles', 'hud', 'topbar.css');
  assert.match(ruleBody(css, '.hud-status-chips > [hidden]'), /display:\s*none\s*!important/);
});

test('chat feed drops whole old lines so the newest stays readable', () => {
  const hud = Object.create(HUDController.prototype);
  interface ChatLine {
    offsetHeight: number;
    offsetTop: number;
    remove(): void;
  }
  const lines: ChatLine[] = [];
  const feed = {
    clientHeight: 142,
    get children() {
      return lines;
    },
    get firstElementChild() {
      return lines[0] || null;
    },
    get lastElementChild() {
      return lines[lines.length - 1] || null;
    },
  };
  const layout = () => {
    let y = 0;
    for (const l of lines) {
      l.offsetTop = y;
      y += l.offsetHeight + 3;
    }
  };
  const add = (h: number) => {
    const line: ChatLine = {
      offsetHeight: h,
      offsetTop: 0,
      remove() {
        lines.splice(lines.indexOf(line), 1);
        layout();
      },
    };
    lines.push(line);
    layout();
  };
  hud._chatFeed = feed;
  add(42);
  add(58);
  hud._fitChatFeed();
  assert.equal(lines.length, 2, 'two lines that fit both stay');
  add(58);
  hud._fitChatFeed();
  assert.equal(lines.length, 2, 'the oldest line goes once three no longer fit');
  assert.equal(lines[1].offsetTop + lines[1].offsetHeight - lines[0].offsetTop <= 142, true);
  add(400);
  hud._fitChatFeed();
  assert.equal(lines.length, 1, 'a single tall line is kept');

  const src = read('src', 'ui', 'hud.ts');
  assert.match(src, /'justify-content:flex-end'/, 'feed anchors lines to the bottom');
});

test('endgame footer wraps its buttons instead of overflowing the plate', () => {
  const css = read('styles', 'hud', 'lobbyRosterSettings.css');
  const footer = ruleBody(css, '.endgame-footer');
  assert.match(footer, /flex-wrap:\s*wrap/);
  assert.match(footer, /height:\s*auto/);
  const actions = ruleBody(css, '.endgame-footer-actions');
  assert.match(actions, /flex-wrap:\s*wrap/);
  assert.match(actions, /justify-content:\s*flex-end/);
  assert.match(actions, /margin-left:\s*auto/);
});

test('observer host can launch an AI-only room', () => {
  const ai = (ready = false) => ({ type: 'ai', ready });
  assert.deepEqual(computeRoomReadySummary([ai(), ai(), ai(), ai()]), {
    readyCount: 0,
    totalHumans: 0,
    allReady: true,
    label: 'AI ONLY · READY',
  });
  // Open slots fill with AI at launch.
  assert.equal(computeRoomReadySummary([ai(), { type: 'open' }]).allReady, true);
  assert.equal(computeRoomReadySummary([ai(), { type: 'closed' }]).allReady, false, 'one commander is no match');
  assert.equal(computeRoomReadySummary([]).allReady, false);
  assert.equal(
    computeRoomReadySummary([ai(), ai()], 'tactical_gauntlet').allReady,
    false,
    'Gauntlet drops AI co-op slots, so it needs a human'
  );
  // Humans still gate the launch.
  assert.equal(computeRoomReadySummary([{ type: 'human', ready: false }, ai()]).allReady, false);
  assert.equal(computeRoomReadySummary([{ type: 'human', ready: true }, ai()]).allReady, true);
});

test('ARMY and F2 include the fighting line and both mobile support roles', () => {
  assert.equal(isArmyUnit({ type: 'leviathan', hp: 12000 }), true);
  assert.equal(isArmyUnit({ type: 'logistics', hp: 1000 }), true);
  assert.equal(isArmyUnit({ type: 'salvager', hp: 300, isSalvager: true }), false, 'salvage crawler');
  assert.equal(isArmyUnit({ type: 'harvester', hp: 300 }), false);
  assert.equal(isArmyUnit({ type: 'towrig', hp: 500 }), false, 'crane hauler is non-combat support');
  assert.equal(isArmyUnit({ type: 'mcv', hp: 900 }), false);
  assert.equal(isArmyUnit({ type: 'engineer', hp: 120 }), false);
  assert.equal(isArmyUnit({ type: 'scout', hp: 200 }), true);
  assert.equal(isArmyUnit({ type: 'tank', hp: 0 }), false, 'dead units never count');
  assert.equal(isArmyUnit({ type: 'engineer', hp: 120 }, 'tactical_gauntlet'), true, 'Gauntlet specialists');
  assert.equal(isArmyUnit({ type: 'towrig', hp: 500 }, 'tactical_gauntlet'), true, 'Gauntlet towrig specialist');
  assert.equal(isArmyUnit({ type: 'salvager', hp: 300 }, 'tactical_gauntlet'), false);

  assert.equal(isHarvesterDockUnit({ type: 'harvester', hp: 300 }), true);
  assert.equal(isHarvesterDockUnit({ type: 'towrig', hp: 500 }), true, 'crane hauler belongs in harvester button');
  assert.equal(isHarvesterDockUnit({ type: 'towrig', hp: 0 }), false);
  assert.equal(isHarvesterDockUnit({ type: 'tank', hp: 500 }), false);

  assert.equal(isHarvesterDockUnit({ type: 'salvager', hp: 300 }), false);
  assert.equal(isSalvagerDockUnit({ type: 'salvager', hp: 300, isSalvager: true }), true, 'crawlers have their own');
  assert.equal(isSalvagerDockUnit({ type: 'salvager', hp: 0 }), false);
  assert.equal(isSalvagerDockUnit({ type: 'harvester', hp: 300 }), false);
  assert.equal(isSalvagerDockUnit({ type: 'engineer', hp: 120 }), false);

  assert.match(read('src', 'ui', 'hud.ts'), /if \(isHarvesterDockUnit\(u\)\) harvCount\+\+/);
  assert.match(
    read('src', 'app', 'mount.ts'),
    /isHarvesterDockUnit\(u\)/,
    'Harvester button/I hotkey cycles towrigs too'
  );
  assert.match(read('src', 'ui', 'hud.ts'), /else if \(isArmyUnit\(u, gameMode\)\) armyCount\+\+/);
  assert.match(read('src', 'app', 'mount.ts'), /isArmyUnit\(u, gameMode\)/, 'F2 select uses the same rule');
});

test('Inspector and Core Vault bonus chips render compact SVG icons with full text on hover', () => {
  assert.equal(classifyBonusIcon('Rolled Blast-Plate +20% HP', undefined, 'buff'), 'shield');
  assert.equal(classifyBonusIcon('Depleted-Slag Shells +25% DMG', undefined, 'buff'), 'damage');
  assert.equal(classifyBonusIcon('Foundry Ballistic Core +20% ROF', undefined, 'buff'), 'speed');
  assert.equal(classifyBonusIcon('Union Watch-Optics +3 Sight', undefined, 'buff'), 'optics');
  assert.equal(classifyBonusIcon('Ironclad Aura (+15% DMG & Armor)', undefined, 'buff'), 'aura');
  assert.equal(classifyBonusIcon('+20% VTX & Alloy Yield', undefined, 'buff'), 'yield');
  assert.equal(classifyBonusIcon('Orbital Drop-Bunker', undefined, 'buff'), 'drop');
  assert.match(getBonusIconSvg('Rolled Blast-Plate +20% HP'), /^<svg viewBox="0 0 16 16"/);

  assert.match(read('src', 'ui', 'hud.ts'), /chip\.innerHTML = getBonusIconSvg\(b\.label, b\.tone, b\.kind\)/);
  assert.match(read('src', 'ui', 'expansionHud.ts'), /chip\.innerHTML = getBonusIconSvg\(label, undefined, 'buff'\)/);
  assert.equal(DEFAULT_KEYBINDS.selectAllArmy, 'KeyF', 'Select All Army defaults to Mac-friendly F key');
  assert.equal(DEFAULT_KEYBINDS.toggleDebug, 'Semicolon');
  assert.doesNotMatch(
    read('src', 'ui', 'expansionHud.ts'),
    /const count = Math\.min\(5, relicsList\.length\)/,
    'Core Vault strip must count all relics including 6th+ cores from Dreadnought crashes or Vaults'
  );
});

test('Advance Monolith shows the stage price and stays off until it can be paid', () => {
  assert.deepEqual(getWonderStageCost({ getEffectiveCost: (_t, c) => Math.round(c * 0.9) }, 0), {
    vtx: 1980,
    alloy: 675,
  });
  const base = getWonderStageCost(null, 0);

  const hv2 = Object.create(HudV2.prototype);
  hv2._activeFaction = 'ironbloom';
  hv2._keybinds = { ...DEFAULT_KEYBINDS };
  const team = { faction: 'ironbloom', credits: 1000, alloy: 900 };
  const sim = {
    localTeam: 0,
    buildings: [{ id: 3, team: 0, type: 'wonder', buildProgress: 1, hp: 900, dead: false, wonderStage: 1 }],
    units: [],
    teams: [team],
  };
  const poor = hv2.getStrategyInspectorExtras(sim, { selectedIds: [3] });
  const poorAction = poor.actions.find((a: { id: string }) => a.id === 'advance-wonder');
  assert.equal(poorAction.disabled, true);
  assert.ok(poor.hint.includes(`Stage 2 costs $${base.vtx.toLocaleString('en-US')} + ${base.alloy} Alloy`), poor.hint);
  assert.ok(poor.hint.includes(`$${(base.vtx - 1000).toLocaleString('en-US')} short`), poor.hint);
  assert.match(poorAction.title, /short/);

  team.credits = 5000;
  const rich = hv2.getStrategyInspectorExtras(sim, { selectedIds: [3] });
  const richAction = rich.actions.find((a: { id: string }) => a.id === 'advance-wonder');
  assert.equal(richAction.disabled, false);
  assert.doesNotMatch(rich.hint, /short/);
  assert.match(rich.hint, /Stage 3 starts the victory countdown/);
});

test('Advance Monolith tooltip follows the shortfall without rebuilding the button', () => {
  const btn = { title: 'Stage 2 costs $2,200 + 750 Alloy: $1,200 and 300 Alloy short' };
  const queried: string[] = [];
  const hud = Object.create(HUDController.prototype);
  hud._expActionsEl = {
    querySelector(sel: string) {
      queried.push(sel);
      return sel === 'button[data-action-id="advance-wonder"]' ? btn : null;
    },
  };
  hud._syncExpActionTitles([
    { id: 'advance-wonder', title: 'Stage 2 costs $2,200 + 750 Alloy: $200 short' },
    { id: 'gone', title: 'no button' },
  ]);
  assert.equal(btn.title, 'Stage 2 costs $2,200 + 750 Alloy: $200 short', 'same node, new title');
  assert.deepEqual(queried, ['button[data-action-id="advance-wonder"]', 'button[data-action-id="gone"]']);
  hud._syncExpActionTitles([{ id: 'advance-wonder' }]);
  assert.equal(btn.title, '', 'a dropped title clears');

  // The rebuild key leaves titles out, and the render syncs them every pass.
  const src = read('src', 'ui', 'hud.ts');
  assert.match(
    src,
    /extras\.actions\.map\(\(a\) => a\.id \+ ':' \+ a\.label \+ ':' \+ String\(Boolean\(a\.disabled\)\)\)/
  );
  assert.match(src, /this\._syncExpActionTitles\(extras\.actions\);/);
});

test('get_lobby_status canLaunch follows the room Launch gate', () => {
  type SlotStub = { type: 'ai' | 'human' | 'open' | 'closed'; ready: boolean };
  const ai = (): SlotStub => ({ type: 'ai', ready: false });
  const human = (ready: boolean): SlotStub => ({ type: 'human', ready });
  const cases: Array<[SlotStub[], string | undefined]> = [
    [[ai(), ai()], undefined],
    [[ai(), { type: 'open', ready: false }], undefined],
    [[ai(), { type: 'closed', ready: false }], undefined],
    [[ai(), ai()], 'tactical_gauntlet'],
    [[human(false), ai()], undefined],
    [[human(true), ai()], undefined],
    [[], undefined],
  ];
  for (const [slots, mode] of cases) {
    assert.equal(computeLobbyReadyState(slots, mode).allReady, computeRoomReadySummary(slots, mode).allReady);
  }

  let lobby: Record<string, unknown> | null = null;
  type LobbyDeps = Parameters<typeof buildLobbyTools>[0];
  const tools = buildLobbyTools({
    wrapTool: (def, handler) => ({
      ...def,
      execute: handler as unknown as (args: Record<string, unknown>, client?: unknown) => string | Promise<string>,
    }),
    chatLog: null as unknown as LobbyDeps['chatLog'],
    isOnline: () => true,
    isObserving: () => false,
    now: () => 0,
    sendChat: null,
    getLobbyStatus: () => lobby as ReturnType<NonNullable<LobbyDeps['getLobbyStatus']>>,
    setReady: null,
    onAction: () => {},
  });
  interface LobbyStatusResult {
    allHumansReady: boolean;
    canLaunch: boolean;
    gameMode?: string;
  }
  const status = (slots: SlotStub[], gameMode?: string): LobbyStatusResult => {
    lobby = {
      role: 'host',
      roomCode: 'ABCD',
      mapId: 'rustbasin',
      ...(gameMode ? { gameMode } : {}),
      mySlot: null,
      spectatorHost: true,
      slots: slots.map((s, i) => ({
        slotIndex: i,
        name: '',
        faction: 'ironbloom',
        allianceTeam: i,
        isMe: false,
        ...s,
      })),
    };
    return tools.getLobbyStatus.execute({}) as unknown as LobbyStatusResult;
  };
  const aiOnly = status([ai(), ai()]);
  assert.equal(aiOnly.allHumansReady, false, 'no humans: allHumansReady keeps its meaning');
  assert.equal(aiOnly.canLaunch, true, 'an observer host can launch two AI commanders');
  const gauntlet = status([ai(), ai()], 'tactical_gauntlet');
  assert.equal(gauntlet.gameMode, 'tactical_gauntlet');
  assert.equal(gauntlet.canLaunch, false, 'Gauntlet needs a human');
  assert.equal(status([human(false), ai()]).canLaunch, false);
  const ready = status([human(true), ai()]);
  assert.equal(ready.allHumansReady, true);
  assert.equal(ready.canLaunch, true);
});

test('observer ARMY count uses the player HUD rule, Gauntlet specialists included', () => {
  type ObsSimArg = Parameters<typeof computeObserverSnapshot>[0];
  const sim = (gameMode: string) =>
    ({
      gameMode,
      time: 0,
      teams: [{ faction: 'ironbloom', credits: 0, alloy: 0 }],
      units: [
        { id: 1, team: 0, type: 'scout', hp: 200 },
        { id: 2, team: 0, type: 'engineer', hp: 120 },
        { id: 3, team: 0, type: 'harvester', hp: 300 },
        { id: 4, team: 0, type: 'salvager', hp: 300, isSalvager: true },
      ],
      buildings: [],
      salvageNodes: [],
      stats: [],
    }) as unknown as ObsSimArg;
  const skirmish = computeObserverSnapshot(sim('skirmish'))[0];
  assert.equal(skirmish.combatUnitCount, 1, 'engineers are not army in a skirmish');
  assert.equal(skirmish.harvesters, 1);
  assert.equal(skirmish.salvagers, 1);
  const gauntlet = computeObserverSnapshot(sim('tactical_gauntlet'))[0];
  assert.equal(gauntlet.combatUnitCount, 2, 'Gauntlet specialists count, as on the player HUD');
  assert.ok(gauntlet.armyValue > skirmish.armyValue);
  assert.match(read('src', 'ui', 'observerHud.ts'), /else if \(isArmyUnit\(u, gameMode\)\)/);
});

test('status chip clearance fits again when --hud-scale changes', () => {
  const src = read('src', 'ui', 'hud.ts');
  const body = src.slice(src.indexOf('_initStatusChipsClearance(): void {'), src.indexOf('_bindEvents(): void {'));
  assert.match(body, /new MutationObserver\(/);
  assert.match(body, /getPropertyValue\('--hud-scale'\)/);
  assert.match(body, /requestAnimationFrame\(fit\)/);
  assert.match(body, /attributeFilter: \['style'\]/);
});

test('building inspector buttons, observer panels, and holo-comms match sharp angular OS aesthetic and top-right alignment', () => {
  const inspCss = read('styles', 'hud', 'inspector.css');
  const cmdBtn = ruleBody(inspCss, '.inspector-card .cmd-btn');
  assert.match(cmdBtn, /border-radius:\s*0;/, 'inspector action buttons use sharp corners');
  assert.match(cmdBtn, /font-family:\s*var\(--font-display\)/, 'inspector action buttons match tactical display font');
  assert.match(
    inspCss,
    /\.inspector-card \.cmd-btn\.dg,\s*\.inspector-card \.cmd-btn\.cmd-danger/,
    'sell button keeps danger styling'
  );

  const obsCss = read('styles', 'hud', 'observer.css');
  assert.match(ruleBody(obsCss, '.obs-bottom-bar'), /border-radius:\s*0;/);
  assert.match(ruleBody(obsCss, '.obs-caster-dock'), /border-radius:\s*0;/);
  assert.match(ruleBody(obsCss, '.obs-btn'), /border-radius:\s*0;/);
  assert.match(obsCss, /\.obs-btn:focus-visible/, 'observer buttons provide focus-visible rings');
  assert.match(ruleBody(obsCss, 'body.observer-mode #inspector-card'), /position:\s*fixed;/);

  const holoCss = read('styles', 'hud', 'holoComms.css');
  const holoBody = holoCss.slice(holoCss.indexOf('#holo-comms-panel,\n.holo-comms-panel {'));
  assert.match(
    holoBody,
    /top:\s*68px;\s*right:\s*312px;\s*bottom:\s*auto;/,
    'holo-comms aligns top-right beside minimap'
  );
  assert.match(holoCss, /#app:has\(>\s*\.hudv2-diplomacy-drawer:not\(\[hidden\]\)\)\s*#holo-comms-panel/);
  assert.match(holoCss, /#app:has\(>\s*\.doomsday-stack:not\(\[hidden\]\)\)\s*#holo-comms-panel/);

  const topbarCss = read('styles', 'hud', 'topbar.css');
  assert.doesNotMatch(topbarCss, /var\(--ink-muted\)/, 'no undefined --ink-muted references remain');
  assert.match(ruleBody(topbarCss, '.replay-playback-bar'), /clip-path:\s*none;/, 'replay POV dropdown is not clipped');
});
