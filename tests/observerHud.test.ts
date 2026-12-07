import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { SIM_DT, UNITS } from '../src/game/config.js';
import { createPovSimView } from '../src/game/observerGate.js';
import { LOCKED_CLICK_FORWARD_SELECTOR } from '../src/game/input.js';
import { Simulation } from '../src/game/simulation.js';
import { shouldActivateFtue } from '../src/ui/ftueCoach.js';
import { ObserverHud, computeObserverSnapshot, formatStat } from '../src/ui/observerHud.js';
import { placeNearSpawn } from './helpers.js';
import {
  createFrontFakeElement,
  createProxyCanvas2dCtx,
  overrideGlobals,
  type FrontFakeElement,
} from './uiBatchHelpers.js';

type ObsSimArg = Parameters<typeof computeObserverSnapshot>[0];
type SimOpts = NonNullable<ConstructorParameters<typeof Simulation>[0]>;

// Two AI commanders watched by a spectator, as in the owner's Gemini vs ChatGPT match.
const aiVsAiOptions = (extra: Partial<SimOpts> = {}): SimOpts => ({
  mapId: 'rustbasin',
  seed: 77,
  localTeam: -1,
  dayNightEnabled: false,
  weatherEnabled: false,
  slots: [
    {
      isHuman: false,
      name: 'Gemini',
      faction: 'ironbloom',
      difficulty: 'hard',
      allianceTeam: 1,
      colorIndex: 0,
    },
    {
      isHuman: false,
      name: 'ChatGPT',
      faction: 'glassbone',
      difficulty: 'hard',
      allianceTeam: 2,
      colorIndex: 1,
    },
  ],
  ...extra,
});

interface ObsEvent {
  type: string;
  target: ObsElement;
  key?: string;
  code?: string;
  detail?: number;
  defaultPrevented?: boolean;
  propagationStopped?: boolean;
  preventDefault(): void;
  stopPropagation(): void;
}

interface ObsElement extends FrontFakeElement {
  min: string;
  max: string;
  children: ObsElement[];
  parentNode: ObsElement | null;
  dispatch(type: string, init?: Partial<ObsEvent>): ObsEvent;
}

interface ObsDoc {
  activeElement: ObsElement | null;
  body: { classList: FrontFakeElement['classList'] };
  createElement(tag: string): ObsElement;
  getElementById(): null;
}

/** Minimal DOM built on FrontFakeElement with root-relative isConnected and synchronous dispatch(). */
function makeDom(): { root: ObsElement; briefing: ObsElement; doc: ObsDoc } {
  const domRoots: { root: ObsElement | null; doc: ObsDoc | null } = { root: null, doc: null };
  const makeEl = (tag: string): ObsElement => {
    const el = createFrontFakeElement(tag, '', { width: 0, height: 0 }) as unknown as ObsElement;
    el.min = '';
    el.max = '';
    el.getContext = (() => createProxyCanvas2dCtx()) as unknown as ObsElement['getContext'];
    Object.defineProperty(el, 'isConnected', {
      configurable: true,
      enumerable: true,
      get() {
        let cur: ObsElement = el;
        while (cur.parentNode) cur = cur.parentNode;
        return cur === domRoots.root;
      },
    });
    el.dispatch = (type: string, init: Partial<ObsEvent> = {}) => {
      let stopped = false;
      const ev: ObsEvent = {
        type,
        target: el,
        ...init,
        preventDefault() {
          ev.defaultPrevented = true;
        },
        stopPropagation() {
          stopped = true;
        },
      };
      for (let cur: ObsElement | null = el; cur && !stopped; cur = cur.parentNode) {
        for (const fn of cur._listeners.get(type) || []) fn(ev as unknown as Parameters<typeof fn>[0]);
      }
      ev.propagationStopped = stopped;
      return ev;
    };
    return el;
  };
  const root = makeEl('div');
  domRoots.root = root;
  const briefing = makeEl('div');
  const doc: ObsDoc = {
    activeElement: null,
    body: { classList: makeEl('body').classList },
    createElement: makeEl,
    getElementById: () => null,
  };
  domRoots.doc = doc;
  return { root, briefing, doc };
}

function withObserverSession(
  fn: (ctx: { root: ObsElement; briefing: ObsElement; doc: ObsDoc; sim: Simulation }) => void,
  opts: { step?: boolean } = {}
): void {
  const { root, briefing, doc } = makeDom();
  const restore = overrideGlobals({ document: doc });
  try {
    const sim = new Simulation(aiVsAiOptions({ enableAI: false }));
    if (opts.step !== false) sim.step(SIM_DT);
    fn({ root, briefing, doc, sim });
  } finally {
    restore();
  }
}

/** Enough of CSS selector matching for the forwarding list: tags, [attr], [attr="v"] and .class. */
function matchesSelectorList(el: ObsElement, selectorList: string): boolean {
  return selectorList.split(',').some((raw) => {
    const sel = raw.trim();
    const attr = /^\[([\w-]+)(?:="([^"]*)")?\]$/.exec(sel);
    if (attr) return attr[2] === undefined ? el.hasAttribute(attr[1]) : el.getAttribute(attr[1]) === attr[2];
    if (sel.startsWith('.')) return el.classList.contains(sel.slice(1));
    return el.tagName === sel.toUpperCase();
  });
}

function findAll(node: ObsElement, pred: (n: ObsElement) => boolean, out: ObsElement[] = []): ObsElement[] {
  if (pred(node)) out.push(node);
  for (const c of node.children || []) findAll(c, pred, out);
  return out;
}

const playback = {
  playing: true,
  paused: false,
  ended: false,
  speed: 1,
  currentTick: 0,
  totalTicks: 0,
  elapsedSec: 0,
  totalSec: 0,
};

test('observer snapshot reads pop, production, construction, placing and army value from the sim', () => {
  const sim = new Simulation(aiVsAiOptions({ enableAI: false }));
  // Team 0 trains a droid from a finished bay; team 1 (an AI) pays for a building and lays a foundation.
  assert.ok(placeNearSpawn(sim, 0, 'droidbay'), 'droid bay placed');
  assert.ok(placeNearSpawn(sim, 0, 'power'), 'power placed');
  sim.step(SIM_DT);
  sim.teams[0].credits = 20000;
  sim.teams[1].credits = 20000;
  sim.teams[1].alloy = 2000;
  assert.equal(sim.queueProduction(0, 'droid', 'droid'), true);
  assert.equal(sim.queueProduction(1, 'building', 'power'), true, 'AI building purchase');
  assert.equal(sim.teams[1].readyBuilding, 'power', 'AI buildings skip the queue and wait to be placed');
  const foundation = placeNearSpawn(sim, 1, 'refinery', { free: true, instant: false });
  assert.ok(foundation && (foundation.buildProgress ?? 1) < 1, 'refinery foundation under construction');
  const yard1 = sim.buildings.find((b) => b.team === 1 && b.type === 'yard');
  assert.ok(yard1, 'team 1 yard exists');
  yard1.upgradingTier = 2;
  yard1.upgradeProgress = 0.4;

  const snaps = computeObserverSnapshot(sim as unknown as ObsSimArg);
  for (let t = 0; t < 2; t++) {
    const usage = sim.getPopUsage(t);
    assert.equal(snaps[t].popUsed, usage.used, `team ${t} pop used matches getPopUsage`);
    assert.equal(snaps[t].popCap, usage.cap, `team ${t} pop cap matches getPopUsage`);
    assert.ok(usage.used > 0, 'teams start with units that count toward pop');
  }
  assert.equal(snaps[0].popQueued, sim.getPopUsage(0).queued);
  assert.ok(snaps[0].popQueued > 0);

  const q0 = snaps[0].queues;
  assert.ok(
    q0.some((q) => q.category === 'droid' && q.id === 'droid'),
    'unit queue shown'
  );
  const q1 = snaps[1].queues;
  assert.ok(
    q1.some((q) => q.category === 'placing' && q.id === 'power'),
    'paid AI building shown'
  );
  const build = q1.find((q) => q.category === 'construction' && q.id === 'refinery');
  assert.ok(build, 'foundation shown');
  assert.equal(build.pct, Math.round((foundation.buildProgress ?? 0) * 100));
  assert.ok(
    q1.some((q) => q.category === 'upgrade' && q.pct === 40),
    'yard upgrade shown'
  );

  // Army value counts only units with weapons, the same set the ARMY column counts.
  for (let t = 0; t < 2; t++) {
    let value = 0;
    let fighters = 0;
    let harvesters = 0;
    for (const u of sim.units) {
      if (u.team !== t || u.hp <= 0) continue;
      if (u.type === 'harvester') harvesters++;
      else if (u.type !== 'salvager' && !u.isSalvager && UNITS[u.type]?.weapon) {
        fighters++;
        value += Math.round((UNITS[u.type].cost || 100) + (UNITS[u.type].alloyCost || 0) * 2.5);
      }
    }
    assert.equal(snaps[t].combatUnitCount, fighters);
    assert.equal(snaps[t].armyValue, value);
    assert.equal(snaps[t].harvesters, harvesters);
    const yard = sim.buildings.find((b) => b.team === t && b.type === 'yard');
    assert.ok(yard, `team ${t} yard exists`);
    assert.equal(snaps[t].hqX, yard.x);
    assert.equal(snaps[t].hqZ, yard.z);
  }
});

test('an AI vs AI match keeps observer pop and production in step with the sim', () => {
  const sim = new Simulation(aiVsAiOptions({ enableAI: true }));
  assert.ok(sim.teams.every((t) => !t.isHuman));
  let sawConstruction = false;
  let sawUnitQueue = false;
  let sawPopAboveStart = false;
  const startPop = computeObserverSnapshot(sim as unknown as ObsSimArg).map((s) => s.popUsed);
  for (let t = 0; t < 20 * 150; t++) {
    sim.step(SIM_DT);
    if (t % 40 !== 0) continue;
    const snaps = computeObserverSnapshot(sim as unknown as ObsSimArg);
    for (let ti = 0; ti < 2; ti++) {
      const usage = sim.getPopUsage(ti);
      assert.equal(snaps[ti].popUsed, usage.used);
      assert.equal(snaps[ti].popCap, usage.cap);
      if (usage.used > startPop[ti]) sawPopAboveStart = true;
      const underConstruction = sim.buildings.some((b) => b.team === ti && b.hp > 0 && (b.buildProgress ?? 1) < 1);
      assert.equal(
        snaps[ti].queues.some((q) => q.category === 'construction'),
        underConstruction,
        'construction chips follow the foundations on the ground'
      );
      if (underConstruction) sawConstruction = true;
      if (snaps[ti].queues.some((q) => q.category === 'droid' || q.category === 'vehicle')) sawUnitQueue = true;
    }
  }
  assert.ok(sawConstruction, 'AI foundations appear in production');
  assert.ok(sawUnitQueue, 'AI unit queues appear in production');
  assert.ok(sawPopAboveStart, 'pop rises as the AIs build units');
});

test('observer cards are forwardable controls, and value updates keep every card, tab and button node', () => {
  withObserverSession(({ root, briefing, sim }) => {
    const focused: Array<{ id: number; x: number; z: number }> = [];
    const povs: string[] = [];
    const hud = new ObserverHud(root as unknown as HTMLElement, briefing as unknown as HTMLElement, {
      onFocusTeam: (id, x, z) => focused.push({ id, x, z }),
      onSelectPov: (pov) => povs.push(pov),
    });
    hud.enter('live', 'observer');
    hud.update(sim as unknown as ObsSimArg, playback);

    const scoreboard = root.children[0];
    const cards = [...scoreboard.children];
    assert.equal(cards.length, 2);
    for (const card of cards) {
      assert.equal(card.getAttribute('role'), 'button');
      assert.equal(card.getAttribute('tabindex'), '0');
      assert.ok(card.getAttribute('aria-label'));
      assert.ok(matchesSelectorList(card, LOCKED_CLICK_FORWARD_SELECTOR), 'locked clicks are forwarded to the card');
    }

    // Click and keyboard both jump to the team's yard.
    const yard1 = sim.buildings.find((b) => b.team === 1 && b.type === 'yard');
    assert.ok(yard1, 'team 1 yard exists');
    cards[1].dispatch('click');
    assert.deepEqual(focused.at(-1), { id: 1, x: yard1.x, z: yard1.z });
    const space = cards[1].dispatch('keydown', { key: ' ', code: 'Space' });
    assert.equal(space.defaultPrevented, true);
    assert.equal(focused.length, 2);

    // The card handler reads the yard at click time, not when the card was built.
    yard1.hp = 0;
    const altYard = placeNearSpawn(sim, 1, 'yard');
    assert.ok(altYard, 'replacement yard placed');
    hud.update(sim as unknown as ObsSimArg, playback);
    cards[1].dispatch('click');
    assert.deepEqual(focused.at(-1), { id: 1, x: altYard.x, z: altYard.z });

    // EYE toggles the fog POV without rebuilding the card under the cursor.
    const eye = findAll(cards[0], (n) => n.tagName === 'BUTTON')[0];
    eye.dispatch('click');
    assert.deepEqual(povs, ['0']);
    assert.equal(cards[0].classList.contains('is-pov'), true);
    assert.equal(eye.textContent, 'FoW');
    assert.equal(focused.length, 3, 'the EYE click does not also jump the camera');
    eye.dispatch('click');
    assert.deepEqual(povs, ['0', 'observer']);
    assert.equal(scoreboard.children[0], cards[0]);

    const dock = root.children[1];
    const tabButtons = [...dock.children[0].children];
    const body = dock.children[1];

    const checkStable = (label: string, extraNodes: ObsElement[] = []) => {
      sim.teams[0].credits += 1234;
      sim.teams[1].alloy += 77;
      sim.stats[0].earned += 5000;
      sim.time += 3;
      hud.update(sim as unknown as ObsSimArg, playback);
      cards.forEach((c, i) => {
        assert.equal(scoreboard.children[i], c, `${label}: card ${i} is the same node`);
        assert.equal(c.isConnected, true);
      });
      tabButtons.forEach((b, i) => assert.equal(dock.children[0].children[i], b, `${label}: tab ${i} kept`));
      for (const n of extraNodes) assert.equal(n.isConnected, true, `${label}: body node still attached`);
    };

    checkStable('economy');
    const ecoRow = body.children[0];
    checkStable('economy again', [ecoRow]);
    assert.ok(
      findAll(ecoRow, (n) => n.tagName === 'TD').some((td) =>
        td.textContent.startsWith(`$${Math.round(sim.teams[0].credits)}`)
      ),
      'economy text follows the sim in place'
    );

    tabButtons[1].dispatch('click');
    hud.update(sim as unknown as ObsSimArg, playback);
    checkStable('production', [body.children[0]]);
    // Neither team is producing: each row still says so instead of showing nothing.
    for (const row of body.children) {
      const chips = findAll(row, (n) => n.classList.contains('obs-prod-chip'));
      assert.deepEqual(
        chips.map((c) => c.textContent),
        ['QUEUES IDLE']
      );
    }

    tabButtons[3].dispatch('click');
    hud.update(sim as unknown as ObsSimArg, playback);
    const graphButtons = findAll(body, (n) => n.tagName === 'BUTTON');
    assert.equal(graphButtons.length, 3);
    checkStable('graphs', graphButtons);
    graphButtons[2].dispatch('click');
    assert.equal(hud.graphMetric, 'score');
    checkStable('graphs after metric switch', graphButtons);
    assert.equal(graphButtons[2].classList.contains('is-active'), true);
    assert.equal(graphButtons[0].classList.contains('is-active'), false);

    // Chip text: a five-digit stock and a four-digit rate sit in separate spans, and large values shorten.
    const vtxCell = findAll(cards[0], (n) => n.classList.contains('obs-metric'))[0];
    assert.equal(vtxCell.classList.contains('has-rate'), true);
    assert.equal(formatStat(99999), '99999');
    assert.equal(formatStat(123456), '123.5k');
  });
});

test('replay timeline markers are forwardable controls that seek', () => {
  withObserverSession(
    ({ root, briefing, sim }) => {
      const seeks: number[] = [];
      const hud = new ObserverHud(root as unknown as HTMLElement, briefing as unknown as HTMLElement, {
        onSeekTick: (t) => seeks.push(t),
      });
      hud.enter('replay', 'observer');
      const events = [{ tick: 600, type: 'battle', label: 'First clash' }];
      hud.update(sim as unknown as ObsSimArg, { ...playback, totalTicks: 2400, totalSec: 120 }, events);
      const markers = findAll(root, (n) => n.classList.contains('obs-event-marker'));
      assert.equal(markers.length, 1);
      assert.ok(matchesSelectorList(markers[0], LOCKED_CLICK_FORWARD_SELECTOR));
      markers[0].dispatch('click');
      markers[0].dispatch('keydown', { key: 'Enter', code: 'Enter' });
      assert.deepEqual(seeks, [600, 600]);
    },
    { step: false }
  );
});

/** Space as the browser routes it: to the focused element first, then to the window pause hotkey. */
function pressSpace(doc: ObsDoc, onPause: () => void): boolean {
  const target = doc.activeElement;
  if (target) {
    const ev = target.dispatch('keydown', { key: ' ', code: 'Space' });
    if (ev.propagationStopped) return false;
  }
  onPause();
  return true;
}

test('a mouse click on a card or marker drops focus, so Space still reaches the pause hotkey', () => {
  withObserverSession(({ root, briefing, doc, sim }) => {
    const focused: number[] = [];
    const seeks: number[] = [];
    let pauses = 0;
    const hud = new ObserverHud(root as unknown as HTMLElement, briefing as unknown as HTMLElement, {
      onFocusTeam: (id) => focused.push(id),
      onSeekTick: (t) => seeks.push(t),
    });
    hud.enter('replay', 'observer');
    hud.update(sim as unknown as ObsSimArg, { ...playback, totalTicks: 2400, totalSec: 120 }, [
      { tick: 600, type: 'battle', label: 'Clash' },
    ]);
    const card = root.children[0].children[1];
    const marker = findAll(root, (n) => n.classList.contains('obs-event-marker'))[0];

    for (const [el, label] of [
      [card, 'card'],
      [marker, 'marker'],
    ] as const) {
      // The browser focuses a tabindex element on mousedown, then fires click with detail 1.
      el.focus();
      el.dispatch('click', { detail: 1 });
      assert.notEqual(doc.activeElement, el, `${label}: a mouse click leaves no focus behind`);
      const before = pauses;
      assert.equal(
        pressSpace(doc, () => pauses++),
        true,
        `${label}: Space is not swallowed`
      );
      assert.equal(pauses, before + 1, `${label}: Space reaches the pause hotkey`);
    }
    assert.deepEqual(focused, [1], 'the Space after the card click did not jump the camera again');
    assert.deepEqual(seeks, [600], 'the Space after the marker click did not seek again');

    // Keyboard activation and forwarded pointer-lock clicks (detail 0) keep focus as before.
    card.focus();
    card.dispatch('click', { detail: 0 });
    assert.equal(doc.activeElement, card, 'a forwarded locked click keeps focus');
    assert.equal(
      pressSpace(doc, () => pauses++),
      false,
      'Space on a focused card activates the card'
    );
    assert.deepEqual(focused, [1, 1, 1]);
  });
});

test('createPovSimView bumps exploredVersion when team fog advances and FTUE coach disables in tactical_gauntlet', () => {
  const sim = new Simulation(aiVsAiOptions({ enableAI: false }));
  sim.step(SIM_DT);
  const pov = createPovSimView(sim, 0);
  const fog = pov.view.fog as unknown as { exploredVersion: number };
  const v0 = fog.exploredVersion;
  sim.teamFogs[0].revealCircle(12, 12, 6);
  pov.refresh();
  assert.ok(fog.exploredVersion > v0, 'POV exploredVersion advances after fog reveal');

  assert.equal(
    shouldActivateFtue({
      isReplay: false,
      isObserver: false,
      isMultiplayer: false,
      state: { completed: false, dismissed: false },
      gameMode: 'tactical_gauntlet',
    }),
    false
  );
  assert.equal(
    shouldActivateFtue({
      isReplay: false,
      isObserver: false,
      isMultiplayer: false,
      state: { completed: false, dismissed: false },
      gameMode: 'skirmish',
    }),
    true
  );
});

test('6-player observer scoreboard reserves live #tactical-strip width and picks balanced columns without overlap', () => {
  const { root, briefing, doc } = makeDom();
  let stripLeft = 1140;
  let stripWidth = 448;
  const fakeStrip = {
    getBoundingClientRect: () => ({ left: stripLeft, width: stripWidth, top: 12, right: stripLeft + stripWidth }),
  };
  const docWithStrip = {
    ...doc,
    getElementById: (id: string) => (id === 'tactical-strip' ? fakeStrip : null),
  };
  const listeners = new Map<string, Set<() => void>>();
  const fakeWin = {
    innerWidth: 1600,
    addEventListener(type: string, fn: () => void) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(fn);
    },
    removeEventListener(type: string, fn: () => void) {
      listeners.get(type)?.delete(fn);
    },
  };
  const restore = overrideGlobals({ document: docWithStrip, window: fakeWin });
  try {
    const sim = new Simulation({
      mapId: 'six_sector_ring',
      players: 6,
      localTeam: -1,
      enableAI: false,
      weatherEnabled: false,
    });
    sim.step(SIM_DT);
    const hud = new ObserverHud(root as unknown as HTMLElement, briefing as unknown as HTMLElement);
    hud.enter('live', 'observer');
    hud.update(sim as unknown as ObsSimArg, {
      ...playback,
      currentTick: 1,
      totalTicks: 1,
      elapsedSec: 0.05,
      totalSec: 0.05,
    });

    const scoreboard = root.children[0];
    assert.equal(scoreboard.children.length, 6, 'all 6 player cards rendered');
    assert.equal(scoreboard.dataset.teamCount, '6');
    // At 1600px with strip at x=1140 (width 448): reserve = 1600 - 1140 + 24 = 484px, avail = 1116px (< 1140px) -> 3x2 balanced grid
    assert.equal(scoreboard.style.getPropertyValue('--obs-top-right-reserve'), '484px');
    assert.equal(
      scoreboard.dataset.cols,
      '3',
      '1600px wraps 6 players into balanced 3x2 rows instead of 5+1 overlapping'
    );

    // On a 1920px screen with strip at x=1450: reserve = 494px, avail = 1426px (>= 1140px) -> single row of 6
    fakeWin.innerWidth = 1920;
    stripLeft = 1450;
    hud.syncTopRightReserve();
    assert.equal(scoreboard.style.getPropertyValue('--obs-top-right-reserve'), '494px');
    assert.equal(scoreboard.dataset.cols, '6', '1920px fits all 6 players in one clean row clear of #tactical-strip');

    // On a narrow 900px screen, reserve clears and 6 players drop to 2 columns
    fakeWin.innerWidth = 900;
    hud.syncTopRightReserve();
    assert.equal(scoreboard.style.getPropertyValue('--obs-top-right-reserve'), '');
    assert.equal(scoreboard.dataset.cols, '3');

    hud.exit();
    assert.equal(listeners.get('resize')?.size ?? 0, 0, 'exit removes resize listener');
  } finally {
    restore();
  }
});
