import { uiSources } from './uiSource.js';
import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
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
  type FtueMilestoneId,
  type FtueSimBuildingLike,
  type FtueSimLike,
  type FtueSimUnitLike,
} from '../src/ui/ftueCoach.js';
import {
  MATCH_HISTORY_STORAGE_KEY,
  clearMatchHistoryMemoryFallback,
  formatMatchHistoryBadge,
  loadMatchHistory,
  recordMatchResult,
  resetMatchHistory,
} from '../src/ui/matchHistory.js';
import {
  DialogsController,
  buildNewSeedRematchOptions,
  canOfferSoloRematch,
  withFirstMatchCoach,
} from '../src/ui/dialogs.js';
import { generateMap } from '../src/game/mapGen.js';
import { Simulation } from '../src/game/simulation.js';
import { BUILDINGS, UNITS, getDefName, PLAYABLE_FACTIONS } from '../src/game/config.js';
import { createFakeElement, createMockStorage, type FakeElement } from './testDom.js';
import { createMinimalFtueSim, readRepoFile } from './uiBatchHelpers.js';

function createFtueDom(): { doc: { createElement(tag: string): FakeElement }; rootEl: FakeElement } {
  const doc = {
    createElement(tag: string): FakeElement {
      const node = createFakeElement(tag);
      node.ownerDocument = doc;
      return node;
    },
  };
  const rootEl = doc.createElement('aside');
  return { doc, rootEl };
}

test('FTUE persistence: malfuture.ftue.v1 saves, dismisses, resets, and falls back gracefully (#179)', () => {
  clearFtueMemoryFallback();
  const storage = createMockStorage();

  const initial = loadFtueState(storage);
  assert.equal(initial.version, 1);
  assert.equal(initial.completed, false);
  assert.equal(initial.dismissed, false);
  assert.equal(isFirstTimeFtuePlayer(storage), true);

  saveFtueState({ dismissed: true }, storage);
  assert.ok(storage._store.has(FTUE_STORAGE_KEY));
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

test('The guided opening uses unlocked cards in every faction, with real production and automatic patrols', () => {
  const baseTips = new Set<string>();
  const defenseTips = new Set<string>();
  const factoryTips = new Set<string>();
  const earlyTips = new Set<string>();
  const armorTips = new Set<string>();
  for (const faction of PLAYABLE_FACTIONS) {
    const sim = new Simulation(generateMap('rustbasin', 1337), {
      mapId: 'rustbasin',
      playerFaction: faction,
      difficulty: 'easy',
      enableAI: false,
      startingCredits: 8000,
    });
    const baseline = captureFtueBaseline(sim);
    const ctx = { baseline, attackMoveIssued: false, keybinds: { attackMove: 'KeyJ', selectAllArmy: 'KeyO' } };
    const read = () => evaluateFtueMilestones(sim, 0, ctx);
    assert.equal(read().completedCount, 0);
    baseTips.add(read().activeStep!.advice);
    const team = sim.teams[0];
    team.alloy = 1000;
    const yard = sim.buildings.find((b) => b.team === 0 && b.type === 'yard')!;
    const place = (type: string) => {
      const step = read().activeStep;
      assert.deepEqual(step?.card, { type, kind: 'building', tab: 'structures' });
      assert.equal(sim.getBuildCostFailureReason(0, type), null);
      for (let r = 5; r <= 16; r++)
        for (let dx = -r; dx <= r; dx++)
          for (let dz = -r; dz <= r; dz++) {
            if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
            const tx = yard.tx + dx,
              tz = yard.tz + dz;
            if (sim.canPlaceBuilding(0, type, tx, tz)) {
              const observeBuild = type === 'power' || type === 'turret' || type === 'factory';
              const b = sim.placeBuilding(0, type, tx, tz, { instant: !observeBuild });
              assert.ok(b);
              if (observeBuild) {
                const progress = read().activeStep!;
                assert.equal(progress.inProgress, true);
                if (type === 'power') assert.ok(progress.advice.includes(getDefName(UNITS.harvester, faction)));
                if (type === 'turret') defenseTips.add(progress.advice);
                if (type === 'factory') factoryTips.add(progress.advice);
                for (let n = 0; n < 480 && b.buildProgress < 1; n++) sim.step();
              }
              return;
            }
          }
      assert.fail('No site for ' + type);
    };
    const train = (type: string) => {
      const step = read().activeStep;
      const cat = UNITS[type].category;
      assert.deepEqual(step?.card, { type, kind: 'unit', tab: cat === 'droid' ? 'droids' : 'vehicles' });
      assert.ok(step?.title.includes(getDefName(UNITS[type], faction)));
      assert.ok(sim.queueProduction(0, cat, type));
      assert.match(read().activeStep!.hint, /^QUEUED/);
      assert.equal(read().activeStep?.card, undefined);
      for (let i = 0; i < 340 && team.queues[cat as 'droid' | 'vehicle'].length; i++) sim.step();
    };
    place('power');
    const patrol = read();
    assert.equal(patrol.activeStep?.id, 'attack_move_or_contest');
    assert.equal(patrol.target?.kind, 'salvage_relay');
    assert.match(patrol.activeStep!.keyCap!, /^J → /);
    assert.match(patrol.activeStep!.army!, /O$/);
    ctx.attackMoveIssued = true;
    place('droidbay');
    earlyTips.add(read().activeStep!.advice);
    train('droid');
    assert.ok(read().activeStep!.advice.includes(getDefName(UNITS.salvager, faction)));
    place('extractor');
    place('turret');
    assert.ok(read().activeStep!.advice.includes(getDefName(UNITS.harvester, faction)));
    place('factory');
    assert.ok(read().activeStep!.advice.includes(getDefName(BUILDINGS.factory, faction)));
    train('harvester');
    armorTips.add(read().activeStep!.advice);
    train('tank');
    assert.equal(read().activeStep?.id, 'upgrade_yard');
    assert.match(read().activeStep!.advice, /130/);
    yard.yardTier = 2;
    assert.equal(read().allComplete, true);
    assert.equal(read().completedCount, FTUE_MILESTONE_IDS.length);
  }
  for (const lessons of [baseTips, earlyTips, defenseTips, factoryTips, armorTips]) {
    assert.equal(lessons.size, PLAYABLE_FACTIONS.length);
    for (const lesson of lessons) assert.doesNotMatch(lesson, /\{\w+\}|uiHud\./);
  }
});

test('Caravans, low power, destroyed prerequisites and early expansion adapt the current task without changing the sim', () => {
  const buildings: FtueSimBuildingLike[] = [];
  const units: FtueSimUnitLike[] = [{ id: 1, type: 'mcv', team: 0 }];
  const team = { faction: 'ironbloom', credits: 100, alloy: 50, lowPower: false };
  const sim = { buildings, units, teams: [team] };
  const baseline = captureFtueBaseline(sim);
  const completedIds = new Set<FtueMilestoneId>();
  const active = () => evaluateFtueMilestones(sim, 0, { baseline, completedIds }).activeStep!;
  assert.match(active().title, /DEPLOY/);
  const add = (type: string) => buildings.push({ id: buildings.length + 10, type, team: 0 });
  add('yard');
  assert.equal(active().card?.type, 'refinery');
  assert.equal(active().saving, true);
  add('refinery');
  add('power');
  add('droidbay');
  units.push({ id: 2, type: 'engineer', team: 0 }, { id: 3, type: 'droid', team: 1 });
  completedIds.add('attack_move_or_contest');
  assert.equal(active().card?.type, 'droid');
  team.lowPower = true;
  assert.equal(active().card?.type, 'power');
  team.lowPower = false;
  units.push({ id: 4, type: 'droid', team: 0 }, { id: 5, type: 'harvester', team: 0 });
  add('extractor');
  add('turret');
  completedIds.add('build_factory');
  assert.equal(active().card?.type, 'factory', 'a lost factory must be replaced before the hauler');
  add('factory');
  assert.equal(active().card?.type, 'harvester');
  units.push({ id: 6, type: 'harvester', team: 0 });
  const before = JSON.stringify(sim);
  assert.equal(active().card?.type, 'tank', 'a second refinery already supplied the additional worker');
  assert.equal(JSON.stringify(sim), before);
});

test('Combat units contest explored relays and cover fields (#179)', () => {
  const relaySim: FtueSimLike = {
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
  assert.equal(relayRes.steps[1].done, true);
  assert.equal(relayRes.activeStep?.id, 'build_barracks');

  const coverSim: FtueSimLike = {
    buildings: relaySim.buildings,
    units: [{ id: 10, team: 0, type: 'droid', x: 141, z: 141, hp: 145 }],
    salvageNodes: [{ id: 1, x: 300, z: 300, owner: -1, captureTeam: -1 }],
    map: { coverFields: [{ id: 'cf1', label: 'Plaza Ruins', x: 140, z: 140, radius: 6.5 }] },
  };
  const coverRes = evaluateFtueMilestones(coverSim, 0);
  assert.equal(coverRes.steps[1].done, true);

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
  const storage = createMockStorage();
  const { rootEl } = createFtueDom();
  const sim = createMinimalFtueSim('chitin') as unknown as FtueSimLike & {
    buildings: FtueSimBuildingLike[];
    units: FtueSimUnitLike[];
  };

  const coach = new FtueCoachController({ rootEl: rootEl as unknown as HTMLElement, storage });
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
  sim.buildings.push({
    id: 3,
    team: 0,
    type: 'refinery',
    x: 28,
    z: 20,
    hp: 1100,
    buildProgress: 1,
  });
  sim.buildings.push({ id: 4, team: 0, type: 'droidbay', x: 34, z: 20, hp: 800, buildProgress: 1 });
  sim.units.push({ id: 10, team: 0, type: 'droid', x: 34, z: 24, hp: 145 });
  sim.buildings.push(...['extractor', 'factory', 'turret'].map((type, i) => ({ id: 5 + i, type, team: 0 })));
  sim.units.push(...['harvester', 'harvester', 'tank'].map((type, i) => ({ id: 11 + i, type, team: 0 })));
  coach.notifyAttackMove(sim, [11]);
  coach.update(sim);
  assert.equal(coach.getSnapshot().activeStepId, 'attack_move_or_contest');
  coach.notifyAttackMove(sim, [10]);
  sim.buildings[0].yardTier = 2;

  coach.update(sim, { paused: false, modalOpen: false, introHeld: false, dt: 0.1 });
  assert.equal(loadFtueState(storage).completed, true);
  assert.equal(coach.getSnapshot().celebrating, true);
  assert.equal(rootEl.classList.contains('is-complete'), true);
});

test('Local match history (malfuture.matchHistory.v1): records faction & difficulty wins and formats badge (#179)', () => {
  clearMatchHistoryMemoryFallback();
  const storage = createMockStorage();

  const empty = loadMatchHistory(storage);
  assert.equal(empty.totalMatches, 0);
  assert.equal(formatMatchHistoryBadge(empty).text, 'RECORD 0W · 0M');

  recordMatchResult({ victory: true, faction: 'ironbloom', difficulty: 'easy', playedAt: 1000 }, storage);
  recordMatchResult({ victory: false, faction: 'ironbloom', difficulty: 'normal', playedAt: 2000 }, storage);
  recordMatchResult({ victory: true, faction: 'aurelia', difficulty: 'hard', playedAt: 3000 }, storage);

  assert.ok(storage._store.has(MATCH_HISTORY_STORAGE_KEY));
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
  const rematch = buildNewSeedRematchOptions(baseOpts, () => 0.42) as Record<string, unknown> & {
    mapId: string;
    seed: number;
    procedural?: { enabled: boolean; players: number; theme: string };
  };
  assert.equal(rematch.mapId, 'procedural');
  assert.equal(rematch.procedural?.enabled, true);
  assert.equal(rematch.procedural?.players, 2);
  assert.equal(rematch.procedural?.theme, 'wasteland');
  assert.notEqual(rematch.seed, 1337);
  assert.equal(rematch.playerFaction, 'chitin');
  assert.equal(rematch.difficulty, 'hard');
  assert.equal(rematch.startingCredits, 3000);

  // HTML hooks present
  const html = readRepoFile('index.html');
  assert.ok(html.includes('id="btn-guided-skirmish"'));
  assert.ok(html.includes('id="btn-endgame-play-again"'));
  assert.ok(html.includes('id="lobby-history-badge"'));
  assert.ok(html.includes('id="btn-replay-coach"'));
  assert.ok(html.includes('id="btn-endgame-new-seed"'));

  // CSS manifest order & reduced-motion compliance
  const manifest = readRepoFile('styles', 'hud.css');
  const ftueImportIdx = manifest.indexOf('./hud/ftue.css');
  const respImportIdx = manifest.indexOf('./hud/responsive.css');
  assert.ok(ftueImportIdx > 0 && ftueImportIdx < respImportIdx, 'ftue.css imported before responsive.css');

  const ftueCss = readRepoFile('styles', 'hud', 'ftue.css');
  assert.match(ftueCss, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(ftueCss, /\[data-reduced-motion=['"]true['"]\]/);
  assert.ok(!/\.prod-(card|thumb|art|pop|power|lock|queue)/.test(ftueCss));

  // Holo-Comms sits top-right beside the minimap (top 68px, right 312px), clear of the lower-right FTUE coach
  const holoCss = readRepoFile('styles', 'hud', 'holoComms.css');
  assert.match(holoCss, /#holo-comms-panel,\n\.holo-comms-panel \{[^}]*top: 68px;\s*right: 312px;\s*bottom: auto;/);
  const coachRule = ftueCss.slice(ftueCss.indexOf('#ftue-coach-panel,\n.ftue-coach-panel {'));
  assert.match(coachRule, /^[^}]*right: 354px;\s*bottom: 108px;/);
  assert.doesNotMatch(ftueCss, /holo-comms-panel\.is-active/);
  assert.match(ftueCss, /body\.has-command-bar #ftue-coach-panel[\s\S]*?bottom: 312px;/);
});

interface FakeFogGrid {
  size: number;
  grid: Uint8Array;
}

function makeFogGrid(size = 192): FakeFogGrid {
  return { size, grid: new Uint8Array(size * size) };
}

function exploreWorld(fog: FakeFogGrid, wx: number, wz: number, radiusTiles = 2): void {
  const cx = Math.floor(wx / 2);
  const cz = Math.floor(wz / 2);
  for (let dz = -radiusTiles; dz <= radiusTiles; dz++) {
    for (let dx = -radiusTiles; dx <= radiusTiles; dx++) {
      const tx = cx + dx;
      const tz = cz + dz;
      if (tx >= 0 && tz >= 0 && tx < fog.size && tz < fog.size) fog.grid[tz * fog.size + tx] = 1;
    }
  }
}

test('Guided Skirmish launches the lobby setup unchanged with the coach forced on (#179 review)', () => {
  const lobby = {
    lobbyState: {
      mapId: 'quadrant_megaplex',
      procedural: { enabled: false, players: 4, theme: 'megacity', seed: 4242, seedText: '4242' },
      startingCredits: 7500,
      mutators: { relics: false, disasters: 'off', diplomacy: false },
      slots: [
        { faction: 'aurelia', difficulty: 'normal', allianceTeam: 1, colorIndex: 0 },
        { faction: 'chitin', difficulty: 'hard', allianceTeam: 2, colorIndex: 3 },
        { faction: 'rustborn', difficulty: 'brutal', allianceTeam: 2, colorIndex: 4 },
        { faction: 'glassbone', difficulty: 'easy', allianceTeam: 3, colorIndex: 5 },
      ],
    },
    _getActivePlayerCount: () => 4,
  };
  const deployOpts = DialogsController.prototype.getSkirmishOptions.call(lobby as unknown as DialogsController);
  const guidedOpts = withFirstMatchCoach(
    DialogsController.prototype.getSkirmishOptions.call(lobby as unknown as DialogsController)
  );
  assert.equal(guidedOpts.forceFtue, true);
  assert.equal(guidedOpts.startingCredits, 7500);
  assert.equal(guidedOpts.mapId, 'quadrant_megaplex');
  assert.equal(guidedOpts.mutators?.relics, false);
  assert.equal(guidedOpts.mutators?.disasters, 'off');
  assert.equal(guidedOpts.slots?.length, 4);
  assert.equal(guidedOpts.slots?.[2].difficulty, 'brutal');
  const { forceFtue: _forced, ...guidedWithoutCoach } = guidedOpts;
  assert.deepEqual(guidedWithoutCoach, deployOpts, 'Guided sends exactly the Deploy Skirmish options');
  assert.equal('forceFtue' in deployOpts, false);

  // The guided close branch never writes a curated setup back over the lobby
  const src = uiSources('dialogs');
  const branch = src.slice(
    src.indexOf("rv === 'guided'"),
    src.indexOf('this.onPauseChange(this._wasPausedBeforeModal)', src.indexOf("rv === 'guided'"))
  );
  assert.match(branch, /withFirstMatchCoach\(this\.getSkirmishOptions\(\)\)/);
  assert.doesNotMatch(branch, /setSkirmishOptions/);
  assert.doesNotMatch(src, /buildGuidedSkirmishOptions/);
  const html = readRepoFile('index.html');
  assert.doesNotMatch(html, /Rustbasin Gulch vs Easy AI/);
});

test('The field objective target is fog-gated and uses the remembered relay owner (#179 review)', () => {
  const yard = { id: 1, team: 0, type: 'yard', x: 20, z: 20, hp: 2000 };
  const fog = makeFogGrid();
  const sim = {
    localTeam: 0,
    fog,
    buildings: [yard],
    units: [],
    salvageNodes: [
      { id: 1, x: 40, z: 20, owner: -1 },
      { id: 2, x: 120, z: 20, owner: -1 },
    ],
    map: { coverFields: [{ id: 'cf1', label: 'Near Cover', x: 30, z: 30, radius: 6.5 }] },
  };

  // Nothing explored: no target, even with relays and a cover field next to the base
  assert.equal(findNearestFtueObjective(sim, 0), null);

  // A farther explored relay wins over a nearer unexplored relay and an unexplored cover field
  exploreWorld(fog, 120, 20);
  let t = findNearestFtueObjective(sim, 0);
  assert.equal(t?.kind, 'salvage_relay');
  assert.equal(t?.x, 120);

  // Relay 2 seen while ours, then fog drops back to explored-only: the remembered owner skips it
  const vis = makeFogGrid();
  exploreWorld(vis, 120, 20);
  for (let i = 0; i < vis.grid.length; i++) if (vis.grid[i] === 1) vis.grid[i] = 2;
  sim.fog = vis;
  sim.salvageNodes[1].owner = 0;
  assert.equal(findNearestFtueObjective(sim, 0), null, 'visible relay owned by us is not a target');
  sim.fog = fog;
  sim.salvageNodes[1].owner = 1; // changed hands behind the fog
  assert.equal(findNearestFtueObjective(sim, 0), null, 'remembered as ours, so still skipped');

  // Explored cover field qualifies
  exploreWorld(fog, 30, 30);
  t = findNearestFtueObjective(sim, 0);
  assert.equal(t?.kind, 'cover_field');
  assert.equal(t?.label, 'NEAR COVER');

  // Without a target the step still completes on an Attack-Move
  const blind = { ...sim, fog: makeFogGrid() };
  const res = evaluateFtueMilestones(blind, 0, {
    completedIds: new Set(['build_power']),
    attackMoveIssued: false,
  });
  assert.equal(res.activeStep?.id, 'attack_move_or_contest');
  assert.equal(res.target, null);
  const done = evaluateFtueMilestones(blind, 0, {
    completedIds: new Set(['build_power']),
    attackMoveIssued: true,
  });
  assert.equal(done.steps[1].done, true);
});

test('The field objective targets only explored tiles on real presets at tick 0 (#179 review)', () => {
  for (const mapId of ['triad_foundry', 'hex_crossing', 'quadrant_megaplex', 'fourway_overpass']) {
    const map = generateMap(mapId);
    const sim = new Simulation(map, {
      mapId,
      playerFaction: 'ironbloom',
      difficulty: 'easy',
      enableAI: false,
    });
    sim.step();
    const t = findNearestFtueObjective(sim, 0);
    if (t) {
      assert.ok(sim.fog.isWorldExplored(t.x, t.z), `${mapId}: target ${t.label} sits on an explored tile`);
    }
  }
});

test('The field objective ignores harvesters, scouts and engineers near a relay; armed units count (#179 review)', () => {
  const base: FtueSimBuildingLike[] = [
    { id: 1, team: 0, type: 'yard', x: 20, z: 20, hp: 2000 },
    { id: 2, team: 0, type: 'power', x: 24, z: 20, hp: 650 },
    { id: 3, team: 0, type: 'refinery', x: 30, z: 20, hp: 1100 },
    { id: 4, team: 0, type: 'factory', x: 36, z: 20, hp: 1250 },
  ];
  const sticky = new Set<FtueMilestoneId>(['build_power']);
  for (const type of ['harvester', 'engineer', 'salvager']) {
    const sim: FtueSimLike = {
      buildings: base,
      units: [{ id: 10, team: 0, type, x: 61, z: 20, hp: 500 }],
      // The sim starts a capture for any unit type; that alone must not complete the step
      salvageNodes: [{ id: 1, x: 60, z: 20, owner: -1, captureTeam: 0 }],
      map: { coverFields: [] },
    };
    const res = evaluateFtueMilestones(sim, 0, { completedIds: sticky });
    assert.equal(res.steps[1].done, false, `${type} beside a relay does not complete the field objective`);
  }
  const armed: FtueSimLike = {
    buildings: base,
    units: [{ id: 11, team: 0, type: 'tank', x: 61, z: 20, hp: 500 }],
    salvageNodes: [{ id: 1, x: 60, z: 20, owner: -1, captureTeam: -1 }],
    map: { coverFields: [] },
  };
  assert.equal(evaluateFtueMilestones(armed, 0, { completedIds: sticky }).steps[1].done, true);
});

test('The final step shows UPGRADING during a real sim yard upgrade (#179 review)', () => {
  const map = generateMap('rustbasin', 1337);
  const sim = new Simulation(map, {
    mapId: 'rustbasin',
    playerFaction: 'ironbloom',
    difficulty: 'easy',
    enableAI: false,
  });
  const sticky = new Set<FtueMilestoneId>([...FTUE_MILESTONE_IDS.slice(0, -1)]);
  sim.teams[0].credits = 100000;
  sim.teams[0].alloy = 100000;
  assert.equal(sim.upgradeYard(0), true, 'sim accepts the yard upgrade');
  sim.step();
  const yard = sim.buildings.find((b) => b && b.team === 0 && b.type === 'yard');
  assert.ok(yard);
  assert.ok(yard.upgradingTier >= 2 && yard.upgradeProgress > 0, 'sim fields are upgradingTier/upgradeProgress');
  const res = evaluateFtueMilestones(sim, 0, { completedIds: sticky, factionId: 'ironbloom' });
  assert.equal(res.activeStep?.id, 'upgrade_yard');
  assert.equal(res.activeStep.inProgress, true);
  assert.match(res.activeStep.hint, /^UPGRADING · /);
});

test('Coach status lines are terse verb + name, never panel or key instructions (#179 review)', () => {
  for (const factionId of PLAYABLE_FACTIONS) {
    const res = evaluateFtueMilestones(
      { buildings: [{ id: 1, team: 0, type: 'yard', x: 20, z: 20, hp: 2000 }], units: [] },
      0,
      { factionId }
    );
    for (const step of res.steps) {
      assert.match(step.hint, /^([A-Z-]+ · .+)?$/, `${factionId} ${step.id}: "${step.hint}"`);
      assert.doesNotMatch(step.hint, /sidebar|\bopen\b|\bpress\b|\bselect\b|\[/i);
    }
  }
  const coachSrc = readRepoFile('src', 'ui', 'ftueCoach.ts');
  assert.doesNotMatch(coachSrc, /on the right sidebar|Finish the enemy/);
  const hudSrc = uiSources('hud');
  const cue = hudSrc.slice(hudSrc.indexOf('_drawFtueObjectiveCue('), hudSrc.indexOf('_drawMapObjectOverlay('));
  assert.doesNotMatch(cue, /fillText|ATK-MOVE/, 'the world cue draws no text board');
});

test('Endgame solo rematch buttons hide after online, replay and observer matches (#179 review)', () => {
  assert.equal(canOfferSoloRematch({}), true);
  assert.equal(canOfferSoloRematch({ online: true }), false);
  assert.equal(canOfferSoloRematch({ multiplayer: true }), false);
  assert.equal(canOfferSoloRematch({ replayPlayback: true }), false);
  assert.equal(canOfferSoloRematch({ observer: true }), false);

  const main = readRepoFile('src', 'app', 'frameLoop.ts');
  assert.match(main, /canRematch: canOfferSoloRematch\(\{/);
  const dialogsSrc = uiSources('dialogs');
  assert.match(dialogsSrc, /btnEndgameNewSeed\.hidden = !canRematch/);
  assert.match(dialogsSrc, /btnEndgamePlayAgain\.hidden = !canRematch/);
  assert.match(dialogsSrc, /rv === 'replay' && this\._endgameCanRematch/);
  assert.match(dialogsSrc, /rv === 'new-seed' && this\._endgameCanRematch/);
  // .bt sets display, so a hidden dialog button needs its own display: none
  assert.match(readRepoFile('styles', 'hud', 'modals.css'), /\.dialog-btn\[hidden\] \{\s*display: none;/);
});
