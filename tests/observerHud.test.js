import { test } from 'vitest';
import assert from 'node:assert/strict';
import { SIM_DT, UNITS } from '../src/game/config.js';
import { createPovSimView } from '../src/game/observerGate.js';
import { LOCKED_CLICK_FORWARD_SELECTOR } from '../src/game/input.js';
import { Simulation } from '../src/game/simulation.js';
import { shouldActivateFtue } from '../src/ui/ftueCoach.js';
import { ObserverHud, computeObserverSnapshot, formatStat } from '../src/ui/observerHud.js';
import { placeNearSpawn } from './helpers.js';

// Two AI commanders watched by a spectator, as in the owner's Gemini vs ChatGPT match.
const aiVsAiOptions = (extra = {}) => ({
  mapId: 'rustbasin',
  seed: 77,
  localTeam: -1,
  dayNightEnabled: false,
  weatherEnabled: false,
  slots: [
    { isHuman: false, name: 'Gemini', faction: 'ironbloom', difficulty: 'hard', allianceTeam: 1, colorIndex: 0 },
    { isHuman: false, name: 'ChatGPT', faction: 'glassbone', difficulty: 'hard', allianceTeam: 2, colorIndex: 1 },
  ],
  ...extra,
});

/** Minimal DOM: parent links, attributes, classes and listeners, enough for ObserverHud. */
function makeDom() {
  const domRoots = { root: null, doc: null };
  const makeEl = (tag) => {
    const attrs = new Map();
    const classes = new Set();
    const listeners = new Map();
    const el = {
      tagName: String(tag).toUpperCase(),
      parentNode: null,
      children: [],
      hidden: false,
      title: '',
      type: '',
      value: '',
      min: '',
      max: '',
      textContent: '',
      dataset: {},
      style: { setProperty() {} },
      get className() {
        return [...classes].join(' ');
      },
      set className(v) {
        classes.clear();
        for (const c of String(v).split(/\s+/)) if (c) classes.add(c);
      },
      classList: {
        add: (...c) => c.forEach((x) => classes.add(x)),
        remove: (...c) => c.forEach((x) => classes.delete(x)),
        toggle: (c, force) => {
          const on = force === undefined ? !classes.has(c) : Boolean(force);
          if (on) classes.add(c);
          else classes.delete(c);
          return on;
        },
        contains: (c) => classes.has(c),
      },
      get isConnected() {
        let cur = this;
        while (cur.parentNode) cur = cur.parentNode;
        return cur === domRoots.root;
      },
      append(...nodes) {
        for (const n of nodes) this.appendChild(n);
      },
      appendChild(n) {
        if (n.parentNode) n.parentNode.children.splice(n.parentNode.children.indexOf(n), 1);
        n.parentNode = this;
        this.children.push(n);
        return n;
      },
      replaceChildren(...nodes) {
        for (const c of this.children) c.parentNode = null;
        this.children.length = 0;
        this.append(...nodes);
      },
      setAttribute(k, v) {
        attrs.set(k, String(v));
      },
      getAttribute(k) {
        return attrs.get(k) ?? null;
      },
      hasAttribute(k) {
        return attrs.has(k);
      },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      focus() {
        domRoots.doc.activeElement = el;
      },
      blur() {
        if (domRoots.doc.activeElement === el) domRoots.doc.activeElement = null;
      },
      dispatch(type, init = {}) {
        let stopped = false;
        const ev = {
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
        for (let cur = el; cur && !stopped; cur = cur.parentNode) {
          for (const fn of cur._listeners.get(type) || []) fn(ev);
        }
        ev.propagationStopped = stopped;
        return ev;
      },
      _listeners: listeners,
      getContext: () => new Proxy({}, { get: () => () => {}, set: () => true }),
      width: 0,
      height: 0,
    };
    return el;
  };
  const root = makeEl('div');
  domRoots.root = root;
  const briefing = makeEl('div');
  const doc = {
    activeElement: null,
    body: { classList: makeEl('body').classList },
    createElement: makeEl,
    getElementById: () => null,
  };
  domRoots.doc = doc;
  return { root, briefing, doc };
}

/** Enough of CSS selector matching for the forwarding list: tags, [attr], [attr="v"] and .class. */
function matchesSelectorList(el, selectorList) {
  return selectorList.split(',').some((raw) => {
    const sel = raw.trim();
    const attr = /^\[([\w-]+)(?:="([^"]*)")?\]$/.exec(sel);
    if (attr) return attr[2] === undefined ? el.hasAttribute(attr[1]) : el.getAttribute(attr[1]) === attr[2];
    if (sel.startsWith('.')) return el.classList.contains(sel.slice(1));
    return el.tagName === sel.toUpperCase();
  });
}

function findAll(node, pred, out = []) {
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
  assert.ok(foundation && foundation.buildProgress < 1, 'refinery foundation under construction');
  const yard1 = sim.buildings.find((b) => b.team === 1 && b.type === 'yard');
  yard1.upgradingTier = 2;
  yard1.upgradeProgress = 0.4;

  const snaps = computeObserverSnapshot(sim);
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
  assert.equal(build.pct, Math.round(foundation.buildProgress * 100));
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
  const startPop = computeObserverSnapshot(sim).map((s) => s.popUsed);
  for (let t = 0; t < 20 * 150; t++) {
    sim.step(SIM_DT);
    if (t % 40 !== 0) continue;
    const snaps = computeObserverSnapshot(sim);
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
  const prevDoc = globalThis.document;
  const { root, briefing, doc } = makeDom();
  globalThis.document = doc;
  try {
    const sim = new Simulation(aiVsAiOptions({ enableAI: false }));
    sim.step(SIM_DT);
    const focused = [];
    const povs = [];
    const hud = new ObserverHud(root, briefing, {
      onFocusTeam: (id, x, z) => focused.push({ id, x, z }),
      onSelectPov: (pov) => povs.push(pov),
    });
    hud.enter('live', 'observer');
    hud.update(sim, playback);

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
    cards[1].dispatch('click');
    assert.deepEqual(focused.at(-1), { id: 1, x: yard1.x, z: yard1.z });
    const space = cards[1].dispatch('keydown', { key: ' ', code: 'Space' });
    assert.equal(space.defaultPrevented, true);
    assert.equal(focused.length, 2);

    // The card handler reads the yard at click time, not when the card was built.
    yard1.hp = 0;
    const altYard = placeNearSpawn(sim, 1, 'yard');
    hud.update(sim, playback);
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

    const checkStable = (label, extraNodes = []) => {
      sim.teams[0].credits += 1234;
      sim.teams[1].alloy += 77;
      sim.stats[0].earned += 5000;
      sim.time += 3;
      hud.update(sim, playback);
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
    hud.update(sim, playback);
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
    hud.update(sim, playback);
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
  } finally {
    globalThis.document = prevDoc;
  }
});

test('replay timeline markers are forwardable controls that seek', () => {
  const prevDoc = globalThis.document;
  const { root, briefing, doc } = makeDom();
  globalThis.document = doc;
  try {
    const sim = new Simulation(aiVsAiOptions({ enableAI: false }));
    const seeks = [];
    const hud = new ObserverHud(root, briefing, { onSeekTick: (t) => seeks.push(t) });
    hud.enter('replay', 'observer');
    const events = [{ tick: 600, type: 'battle', label: 'First clash' }];
    hud.update(sim, { ...playback, totalTicks: 2400, totalSec: 120 }, events);
    const markers = findAll(root, (n) => n.classList.contains('obs-event-marker'));
    assert.equal(markers.length, 1);
    assert.ok(matchesSelectorList(markers[0], LOCKED_CLICK_FORWARD_SELECTOR));
    markers[0].dispatch('click');
    markers[0].dispatch('keydown', { key: 'Enter', code: 'Enter' });
    assert.deepEqual(seeks, [600, 600]);
  } finally {
    globalThis.document = prevDoc;
  }
});

/** Space as the browser routes it: to the focused element first, then to the window pause hotkey. */
function pressSpace(doc, onPause) {
  const target = doc.activeElement;
  if (target) {
    const ev = target.dispatch('keydown', { key: ' ', code: 'Space' });
    if (ev.propagationStopped) return false;
  }
  onPause();
  return true;
}

test('a mouse click on a card or marker drops focus, so Space still reaches the pause hotkey', () => {
  const prevDoc = globalThis.document;
  const { root, briefing, doc } = makeDom();
  globalThis.document = doc;
  try {
    const sim = new Simulation(aiVsAiOptions({ enableAI: false }));
    sim.step(SIM_DT);
    const focused = [];
    const seeks = [];
    let pauses = 0;
    const hud = new ObserverHud(root, briefing, {
      onFocusTeam: (id) => focused.push(id),
      onSeekTick: (t) => seeks.push(t),
    });
    hud.enter('replay', 'observer');
    hud.update(sim, { ...playback, totalTicks: 2400, totalSec: 120 }, [{ tick: 600, type: 'battle', label: 'Clash' }]);
    const card = root.children[0].children[1];
    const marker = findAll(root, (n) => n.classList.contains('obs-event-marker'))[0];

    for (const [el, label] of [
      [card, 'card'],
      [marker, 'marker'],
    ]) {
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
  } finally {
    globalThis.document = prevDoc;
  }
});

test('createPovSimView bumps exploredVersion when team fog advances and FTUE coach disables in tactical_gauntlet', () => {
  const sim = new Simulation(aiVsAiOptions({ enableAI: false }));
  sim.step(SIM_DT);
  const pov = createPovSimView(sim, 0);
  const v0 = pov.view.fog.exploredVersion;
  sim.teamFogs[0].revealCircle(12, 12, 6);
  pov.refresh();
  assert.ok(pov.view.fog.exploredVersion > v0, 'POV exploredVersion advances after fog reveal');

  assert.equal(
    shouldActivateFtue({
      isReplayPlayback: false,
      observerMode: false,
      isMultiplayer: false,
      dismissed: false,
      completedCount: 0,
      gameMode: 'tactical_gauntlet',
    }),
    false
  );
  assert.equal(
    shouldActivateFtue({
      isReplayPlayback: false,
      observerMode: false,
      isMultiplayer: false,
      dismissed: false,
      completedCount: 0,
      gameMode: 'skirmish',
    }),
    true
  );
});
