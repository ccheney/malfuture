import { test } from 'vitest';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  FTUE_MILESTONE_IDS,
  FTUE_STORAGE_KEY,
  FtueCoachController,
  captureFtueBaseline,
  clearFtueMemoryFallback,
  evaluateFtueMilestones,
  findNearestFtueObjective,
  isFirstTimeFtuePlayer,
  loadFtueState,
  resetFtueState,
  saveFtueState,
  shouldActivateFtue,
} from '../src/ui/ftueCoach.js';
import {
  MATCH_HISTORY_STORAGE_KEY,
  clearMatchHistoryMemoryFallback,
  formatMatchHistoryBadge,
  loadMatchHistory,
  recordMatchResult,
  resetMatchHistory,
} from '../src/ui/matchHistory.js';
import { buildGuidedSkirmishOptions, buildNewSeedRematchOptions } from '../src/ui/dialogs.js';
import { generateMap } from '../src/game/mapGen.js';
import { Simulation } from '../src/game/simulation.js';
import { PLAYABLE_FACTIONS } from '../src/game/config.js';

const rootDir = path.resolve(import.meta.dirname, '..');
const read = (...p) => fs.readFileSync(path.join(rootDir, ...p), 'utf8');

function createMemoryStorage() {
  const map = new Map();
  return {
    map,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => {
      map.set(k, String(v));
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

function createFakeDom() {
  const makeNode = (tag) => {
    const classes = new Set();
    const listeners = new Map();
    const node = {
      tagName: tag.toUpperCase(),
      id: '',
      className: '',
      textContent: '',
      hidden: false,
      type: '',
      dataset: {},
      children: [],
      parentNode: null,
      ownerDocument: null,
      attributes: new Map(),
      classList: {
        add: (...names) => names.forEach((n) => classes.add(n)),
        remove: (...names) => names.forEach((n) => classes.delete(n)),
        toggle: (name, force) => {
          if (force === undefined) {
            if (classes.has(name)) classes.delete(name);
            else classes.add(name);
          } else if (force) classes.add(name);
          else classes.delete(name);
        },
        contains: (name) => classes.has(name),
      },
      setAttribute: (k, v) => node.attributes.set(k, String(v)),
      getAttribute: (k) => node.attributes.get(k) ?? null,
      addEventListener: (ev, fn) => {
        if (!listeners.has(ev)) listeners.set(ev, []);
        listeners.get(ev).push(fn);
      },
      click: () => {
        for (const fn of listeners.get('click') || []) fn();
      },
      appendChild: (child) => {
        child.parentNode = node;
        node.children.push(child);
        return child;
      },
      append: (...items) => {
        for (const item of items) node.appendChild(item);
      },
      replaceChildren: (...items) => {
        node.children = [];
        for (const item of items) node.appendChild(item);
      },
    };
    return node;
  };
  const doc = {
    createElement: (tag) => {
      const n = makeNode(tag);
      n.ownerDocument = doc;
      return n;
    },
  };
  const rootEl = doc.createElement('aside');
  return { doc, rootEl };
}

test('FTUE persistence: postflesh.ftue.v1 saves, dismisses, resets, and falls back gracefully (#179)', () => {
  clearFtueMemoryFallback();
  const storage = createMemoryStorage();

  const initial = loadFtueState(storage);
  assert.equal(initial.version, 1);
  assert.equal(initial.completed, false);
  assert.equal(initial.dismissed, false);
  assert.equal(isFirstTimeFtuePlayer(storage), true);

  saveFtueState({ dismissed: true }, storage);
  assert.ok(storage.map.has(FTUE_STORAGE_KEY));
  assert.equal(loadFtueState(storage).dismissed, true);
  assert.equal(isFirstTimeFtuePlayer(storage), false);

  saveFtueState({ completed: true }, storage);
  const completed = loadFtueState(storage);
  assert.equal(completed.completed, true);
  assert.ok(typeof completed.completedAt === 'number' && completed.completedAt > 0);

  const reset = resetFtueState(storage);
  assert.equal(reset.completed, false);
  assert.equal(reset.dismissed, false);
  assert.equal(reset.completedAt, null);
  assert.equal(isFirstTimeFtuePlayer(storage), true);

  // Graceful fallback when storage throws (e.g. sandboxed iframe / Node)
  const throwingStorage = {
    getItem: () => {
      throw new Error('SecurityError');
    },
    setItem: () => {
      throw new Error('QuotaExceededError');
    },
  };
  const fallbackRead = loadFtueState(throwingStorage);
  assert.equal(fallbackRead.completed, false);
  saveFtueState({ completed: true }, throwingStorage);
  assert.equal(loadFtueState(null).completed, true);
  clearFtueMemoryFallback();
});

test('FTUE activation rules gate out observers, replays, multiplayer, loaded saves, and paused starts (#179)', () => {
  const fresh = { completed: false, dismissed: false };
  const done = { completed: true, dismissed: false };
  const skipped = { completed: false, dismissed: true };

  assert.equal(shouldActivateFtue({ state: fresh }), true);
  assert.equal(shouldActivateFtue({ state: done }), false);
  assert.equal(shouldActivateFtue({ state: skipped }), false);
  assert.equal(shouldActivateFtue({ state: done, force: true }), true);

  assert.equal(shouldActivateFtue({ state: fresh, isObserver: true }), false);
  assert.equal(shouldActivateFtue({ state: fresh, isReplay: true }), false);
  assert.equal(shouldActivateFtue({ state: fresh, isMultiplayer: true }), false);
  assert.equal(shouldActivateFtue({ state: fresh, isLoadedSave: true }), false);
  assert.equal(shouldActivateFtue({ state: fresh, startPaused: true }), false);
  assert.equal(shouldActivateFtue({ state: fresh, force: true, isReplay: true }), false);
  assert.equal(shouldActivateFtue({ state: fresh, force: true, isObserver: true }), false);
});

test('FTUE 5-milestone progression on real Simulation without mutating sim state (#179)', () => {
  const map = generateMap('rustbasin', 1337);
  const sim = new Simulation(map, {
    mapId: 'rustbasin',
    playerFaction: 'ironbloom',
    aiFaction: 'glassbone',
    difficulty: 'easy',
    enableAI: false,
  });

  const baseline = captureFtueBaseline(sim, 0);
  assert.ok(baseline.buildingIds.size >= 2, 'starting yard + refinery recorded in baseline');
  assert.ok(baseline.unitIds.size >= 4, 'starting harvester + escorts recorded in baseline');

  // Tick 0: starting refinery, harvester, and escorts must NOT auto-complete milestones 1-5
  let res = evaluateFtueMilestones(sim, 0, { baseline });
  assert.equal(res.completedCount, 0);
  assert.equal(res.activeStep?.id, 'build_power');

  // 1. Build Power
  sim.buildings.push({ id: 9001, team: 0, type: 'power', x: 30, z: 30, hp: 650, dead: false, buildProgress: 1 });
  res = evaluateFtueMilestones(sim, 0, { baseline });
  assert.equal(res.steps[0].done, true);
  assert.equal(res.steps[1].done, false);
  assert.equal(res.activeStep?.id, 'build_refinery');

  // 2. Build second Refinery (or deploy new Harvester)
  sim.buildings.push({ id: 9002, team: 0, type: 'refinery', x: 40, z: 30, hp: 1100, dead: false, buildProgress: 1 });
  res = evaluateFtueMilestones(sim, 0, { baseline });
  assert.equal(res.steps[1].done, true);
  assert.equal(res.steps[2].done, false);
  assert.equal(res.activeStep?.id, 'build_producer_train');

  // 3a. Build producer only -> still in progress until a combat unit is trained
  sim.buildings.push({ id: 9003, team: 0, type: 'droidbay', x: 48, z: 30, hp: 800, dead: false, buildProgress: 1 });
  res = evaluateFtueMilestones(sim, 0, { baseline });
  assert.equal(res.steps[2].done, false);
  assert.equal(res.steps[2].inProgress, true);

  // 3b. Train a combat unit (non-combat units like harvester/engineer do not satisfy step 3)
  sim.units.push({ id: 9101, team: 0, type: 'engineer', x: 48, z: 34, hp: 180, dead: false });
  res = evaluateFtueMilestones(sim, 0, { baseline });
  assert.equal(res.steps[2].done, false);

  sim.units.push({ id: 9102, team: 0, type: 'droid', x: 50, z: 34, hp: 145, dead: false });
  res = evaluateFtueMilestones(sim, 0, { baseline });
  assert.equal(res.steps[2].done, true);
  assert.equal(res.activeStep?.id, 'attack_move_or_contest');

  // Step 4 surfaces a nearest objective target + remapped Attack-Move keybind
  assert.ok(res.target, 'Step 4 exposes nearest Salvage Relay or Cover Field target');
  const remapped = evaluateFtueMilestones(sim, 0, {
    baseline,
    keybinds: { attackMove: 'KeyJ' },
  });
  assert.equal(remapped.activeStep?.keyCap, 'J');
  assert.match(remapped.activeStep?.hint || '', /\[J\]/);

  // 4. Issue Attack-Move (or contest relay/cover field)
  const combatUnit = sim.units.find((u) => u.id === 9102);
  assert.ok(combatUnit);
  combatUnit.state = 'ATTACK_MOVE';
  res = evaluateFtueMilestones(sim, 0, { baseline });
  assert.equal(res.steps[3].done, true);
  assert.equal(res.target, null);
  assert.equal(res.activeStep?.id, 'upgrade_yard');

  // 5. Upgrade Construction Yard to Tier 2
  const yard = sim.buildings.find((b) => b.team === 0 && b.type === 'yard');
  assert.ok(yard);
  yard.yardTier = 2;
  res = evaluateFtueMilestones(sim, 0, { baseline });
  assert.equal(res.steps[4].done, true);
  assert.equal(res.completedCount, 5);
  assert.equal(res.allComplete, true);
});

test('FTUE step 4 detects Salvage Relay capture and Cover Field entry, and adapts copy for all 5 factions (#179)', () => {
  const relaySim = {
    buildings: [
      { id: 1, team: 0, type: 'yard', x: 20, z: 20, hp: 2000, yardTier: 1 },
      { id: 2, team: 0, type: 'power', x: 24, z: 20, hp: 650 },
      { id: 3, team: 0, type: 'refinery', x: 30, z: 20, hp: 1100 },
      { id: 4, team: 0, type: 'factory', x: 36, z: 20, hp: 1250 },
    ],
    units: [{ id: 10, team: 0, type: 'tank', x: 90, z: 90, hp: 500 }],
    salvageNodes: [{ id: 1, x: 92, z: 90, owner: -1, captureTeam: 0 }],
    map: { coverFields: [{ id: 'cf1', label: 'Plaza Ruins', x: 140, z: 140, radius: 6.5 }] },
  };
  const relayRes = evaluateFtueMilestones(relaySim, 0);
  assert.equal(relayRes.steps[3].done, true);
  assert.equal(relayRes.activeStep?.id, 'upgrade_yard');

  const coverSim = {
    buildings: relaySim.buildings,
    units: [{ id: 10, team: 0, type: 'droid', x: 141, z: 141, hp: 145 }],
    salvageNodes: [{ id: 1, x: 300, z: 300, owner: -1, captureTeam: -1 }],
    map: { coverFields: [{ id: 'cf1', label: 'Plaza Ruins', x: 140, z: 140, radius: 6.5 }] },
  };
  const coverRes = evaluateFtueMilestones(coverSim, 0);
  assert.equal(coverRes.steps[3].done, true);

  const nearObj = findNearestFtueObjective(
    {
      buildings: [{ id: 1, team: 0, type: 'yard', x: 20, z: 20, hp: 2000 }],
      units: [],
      salvageNodes: [{ id: 1, x: 60, z: 20, owner: -1 }],
      map: { coverFields: [{ id: 'cf1', label: 'Park Cover', x: 200, z: 200, radius: 6.5 }] },
    },
    0
  );
  assert.equal(nearObj?.kind, 'salvage_relay');

  for (const factionId of PLAYABLE_FACTIONS) {
    const evalFac = evaluateFtueMilestones(
      { buildings: [{ id: 1, team: 0, type: 'yard', x: 20, z: 20, hp: 2000 }], units: [] },
      0,
      { factionId }
    );
    assert.equal(evalFac.steps.length, FTUE_MILESTONE_IDS.length);
    assert.ok(evalFac.steps[0].title.length > 0);
  }
});

test('FtueCoachController lifecycle: intro handover, skip dismissal, completion persistence & replay reset (#179)', () => {
  clearFtueMemoryFallback();
  const storage = createMemoryStorage();
  const { rootEl } = createFakeDom();
  const sim = {
    localTeam: 0,
    teams: [{ faction: 'chitin' }],
    buildings: [{ id: 1, team: 0, type: 'yard', x: 20, z: 20, hp: 2000, yardTier: 1 }],
    units: [],
    salvageNodes: [{ id: 1, x: 60, z: 20, owner: -1 }],
    map: { coverFields: [] },
  };

  const coach = new FtueCoachController({ rootEl, storage });
  const started = coach.startMatch(sim, { awaitHandover: true });
  assert.equal(started, true);
  assert.equal(rootEl.hidden, true, 'hidden while intro holds screen');

  coach.update(sim, { paused: false, modalOpen: false, introHeld: true, dt: 0.1 });
  assert.equal(rootEl.hidden, true);

  coach.update(sim, { paused: false, modalOpen: false, introHeld: false, dt: 0.1 });
  assert.equal(rootEl.hidden, false, 'reveals after intro handover');
  assert.equal(coach.getSnapshot().activeStepId, 'build_power');

  // Modal open hides coach non-destructively
  coach.update(sim, { paused: true, modalOpen: true, introHeld: false, dt: 0.1 });
  assert.equal(rootEl.hidden, true);
  coach.update(sim, { paused: false, modalOpen: false, introHeld: false, dt: 0.1 });
  assert.equal(rootEl.hidden, false);

  // Skip persists dismissed flag and stops coach
  coach.skip();
  assert.equal(loadFtueState(storage).dismissed, true);
  assert.equal(rootEl.hidden, true);
  assert.equal(coach.startMatch(sim), false, 'does not auto-start once dismissed');

  // Force restart (Replay Coach) resets persistence and runs to completion
  assert.equal(coach.forceRestart(sim), true);
  assert.equal(loadFtueState(storage).dismissed, false);
  assert.equal(rootEl.hidden, false);

  sim.buildings.push({ id: 2, team: 0, type: 'power', x: 24, z: 20, hp: 650, buildProgress: 1 });
  sim.buildings.push({ id: 3, team: 0, type: 'refinery', x: 28, z: 20, hp: 1100, buildProgress: 1 });
  sim.buildings.push({ id: 4, team: 0, type: 'droidbay', x: 34, z: 20, hp: 800, buildProgress: 1 });
  sim.units.push({ id: 10, team: 0, type: 'droid', x: 34, z: 24, hp: 145 });
  coach.notifyAttackMove();
  sim.buildings[0].yardTier = 2;

  coach.update(sim, { paused: false, modalOpen: false, introHeld: false, dt: 0.1 });
  assert.equal(loadFtueState(storage).completed, true);
  assert.equal(coach.getSnapshot().celebrating, true);
  assert.equal(rootEl.classList.contains('is-complete'), true);
});

test('Local match history (postflesh.matchHistory.v1): records faction & difficulty wins and formats badge (#179)', () => {
  clearMatchHistoryMemoryFallback();
  const storage = createMemoryStorage();

  const empty = loadMatchHistory(storage);
  assert.equal(empty.totalMatches, 0);
  assert.equal(formatMatchHistoryBadge(empty).text, 'RECORD 0W · 0M');

  recordMatchResult({ victory: true, faction: 'ironbloom', difficulty: 'easy', playedAt: 1000 }, storage);
  recordMatchResult({ victory: false, faction: 'ironbloom', difficulty: 'normal', playedAt: 2000 }, storage);
  recordMatchResult({ victory: true, faction: 'aurelia', difficulty: 'hard', playedAt: 3000 }, storage);

  assert.ok(storage.map.has(MATCH_HISTORY_STORAGE_KEY));
  const state = loadMatchHistory(storage);
  assert.equal(state.totalMatches, 3);
  assert.equal(state.totalWins, 2);
  assert.deepEqual(state.byFaction.ironbloom, { matches: 2, wins: 1 });
  assert.deepEqual(state.byFaction.aurelia, { matches: 1, wins: 1 });
  assert.deepEqual(state.byDifficulty.easy, { matches: 1, wins: 1 });
  assert.deepEqual(state.byDifficulty.normal, { matches: 1, wins: 0 });
  assert.deepEqual(state.byDifficulty.hard, { matches: 1, wins: 1 });

  const badge = formatMatchHistoryBadge(state, 'ironbloom', 'easy');
  assert.equal(badge.hasMatches, true);
  assert.equal(badge.text, '2W–1L · IRONBLOOM 1W/2M');
  assert.match(badge.title, /Factions:/);
  assert.match(badge.title, /AI Difficulty:/);

  const cleared = resetMatchHistory(storage);
  assert.equal(cleared.totalMatches, 0);
});

test('Guided Skirmish & New Seed Rematch helpers + HUD/CSS/HTML wiring invariants (#179)', () => {
  const guided = buildGuidedSkirmishOptions('aurelia');
  assert.equal(guided.mapId, 'rustbasin');
  assert.equal(guided.difficulty, 'easy');
  assert.equal(guided.playerFaction, 'aurelia');
  assert.equal(guided.forceFtue, true);
  assert.equal(guided.slots[1].difficulty, 'easy');

  const guidedRandom = buildGuidedSkirmishOptions('random');
  assert.equal(guidedRandom.playerFaction, 'ironbloom');
  assert.equal(guidedRandom.aiFaction, 'glassbone');

  const baseOpts = {
    mapId: 'rustbasin',
    playerFaction: 'chitin',
    aiFaction: 'rustborn',
    difficulty: 'hard',
    startingCredits: 3000,
    slots: [
      { slotIndex: 0, isHuman: true, faction: 'chitin', difficulty: 'normal', allianceTeam: 1 },
      { slotIndex: 1, isHuman: false, faction: 'rustborn', difficulty: 'hard', allianceTeam: 2 },
    ],
    seed: 1337,
  };
  const rematch = buildNewSeedRematchOptions(baseOpts, () => 0.42);
  assert.equal(rematch.mapId, 'procedural');
  assert.equal(rematch.procedural.enabled, true);
  assert.equal(rematch.procedural.players, 2);
  assert.equal(rematch.procedural.theme, 'wasteland');
  assert.notEqual(rematch.seed, 1337);
  assert.equal(rematch.playerFaction, 'chitin');
  assert.equal(rematch.difficulty, 'hard');
  assert.equal(rematch.startingCredits, 3000);

  // HTML hooks present
  const html = read('index.html');
  assert.ok(html.includes('id="btn-guided-skirmish"'));
  assert.ok(html.includes('id="lobby-history-badge"'));
  assert.ok(html.includes('id="btn-replay-coach"'));
  assert.ok(html.includes('id="btn-endgame-new-seed"'));

  // CSS manifest order & reduced-motion compliance
  const manifest = read('styles', 'hud.css');
  const ftueImportIdx = manifest.indexOf('./hud/ftue.css');
  const respImportIdx = manifest.indexOf('./hud/responsive.css');
  assert.ok(ftueImportIdx > 0 && ftueImportIdx < respImportIdx, 'ftue.css imported before responsive.css');

  const ftueCss = read('styles', 'hud', 'ftue.css');
  assert.match(ftueCss, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(ftueCss, /\[data-reduced-motion=['"]true['"]\]/);
  assert.ok(!/\.prod-(card|thumb|art|pop|power|lock|queue)/.test(ftueCss));
});
