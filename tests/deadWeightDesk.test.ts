import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { OPERATIONS, operationFor } from '../src/game/campaign/deadWeight/book.js';
import { WAR_REVISION } from '../src/game/campaign/deadWeight/history.js';
import { buildWarHomeScenario } from '../src/game/campaign/deadWeight/home.js';
import { WAR_VISITS, homeForChapter } from '../src/game/campaign/deadWeight/preparations.js';
import {
  chooseWarHome,
  clearTransientCampaign,
  hasWarAccess,
  mustPreserveCampaign,
  openWarStore,
  readTransientCampaign,
  recordWarVictory,
  warCarryover,
  warHistory,
  writeTransientCampaign,
} from '../src/game/campaign/deadWeight/records.js';
import { applyWarRoster, resolveWarRoster } from '../src/game/campaign/deadWeight/roster.js';
import { CampaignScenarioEngine } from '../src/game/campaign/runtime/scenarioEngine.js';
import { getCampaignChapterRosterForTeam } from '../src/game/campaign/chapterRoster.js';
import {
  createFreshCampaignProfileStore,
  recordMissionVictory,
  resetCommandProfile,
  startCampaignRun,
  type CampaignProfileStore,
} from '../src/game/campaign/profiles.js';
import {
  parseAndMigrateCampaignProfiles,
  serializeCampaignProfileEnvelope,
} from '../src/game/campaign/profileMigrations.js';
import { CAMPAIGN_COMMAND_ORDER, makeMissionId, type CampaignMissionIndex } from '../src/game/campaign/types.js';
import { legendRoster } from '../src/game/legendRoster.js';
import { loadCampaignMap } from '../src/game/map/campaign/loader.js';
import { warHomeMapSpec } from '../src/game/map/campaign/warMap.js';
import { CAMPAIGN_PROFILE_STORAGE_KEY, StorageManager } from '../src/game/storageManager.js';
import { DeadWeightDesk } from '../src/ui/deadWeightDesk.js';
import { mountWarHome } from '../src/ui/deadWeightHome.js';
import { WarProgress } from '../src/ui/warProgress.js';
import { continueAt, missionRequest } from '../src/ui/deadWeightDeskModel.js';
import type { CampaignLaunchRequest } from '../src/ui/frontCampaign.js';
import { installFrontHarness } from './uiBatchHelpers.js';

const at = '2026-04-09T12:06:00.000Z';
const fresh = () => openWarStore(createFreshCampaignProfileStore(at));
function mountDesk(useLocalStorage = true) {
  const h = installFrontHarness();
  const storage = new StorageManager({
    useWorker: false,
    localStorage: useLocalStorage ? (h.storage as unknown as Storage) : null,
    indexedDB: null,
  });
  const launches: CampaignLaunchRequest[] = [];
  const desk = new DeadWeightDesk(h.body as unknown as HTMLElement, {
    storage,
    onLaunch(request) {
      launches.push(request);
    },
  });
  function dispose() {
    desk.destroy();
    storage.destroy();
    h.restore();
  }
  return { desk, storage, launches, local: h.storage, dispose };
}

function roundtrip(store: CampaignProfileStore) {
  return parseAndMigrateCampaignProfiles(serializeCampaignProfileEnvelope(store), { markInterruptedRuns: false }).store;
}
function oldProgress() {
  let store = createFreshCampaignProfileStore(at);
  for (const n of [1, 2, 3, 4, 5] as const)
    store = recordMissionVictory(store, {
      missionId: makeMissionId('ironbloom', n),
      durationSec: n * 215,
      timestampIso: at,
    }).store;
  const { profile } = startCampaignRun(store, {
    commandId: 'ironbloom',
    scenarioId: 'ironbloom-06',
    runId: 'prev',
    kind: 'mission',
    timestampIso: at,
  });
  return { ...store, commands: { ...store.commands, ironbloom: { ...profile, legendMemento: 'second' as const } } };
}

test('new campaign retains the old record, access and memento without reviving a stale run', () => {
  const old = oldProgress();
  const converted = openWarStore(old);
  const restored = roundtrip(converted);
  assert.equal(restored.campaignRevision, WAR_REVISION);
  assert.equal(restored.legacyCampaign?.commands.ironbloom.activeRun?.runId, 'prev');
  assert.equal(restored.legacyCampaign?.commands.ironbloom.missionRecords['ironbloom-05'].bestDurationSec, 1075);
  assert.deepEqual(restored.commands.ironbloom.unlockedMissionIds, old.commands.ironbloom.unlockedMissionIds);
  assert.deepEqual(restored.commands.ironbloom.completedMissionIds, []);
  assert.equal(restored.commands.ironbloom.activeRun, null);
  assert.equal(continueAt(restored.commands.ironbloom), 1);
  assert.equal(hasWarAccess(restored, 'ironbloom'), true);
  assert.equal(legendRoster(restored).ironbloom, 'second');
  assert.equal(openWarStore(restored), restored);
  const jump = missionRequest(restored.commands.ironbloom, operationFor('ironbloom-06')!);
  assert.equal(jump.isReplay, false);
  assert.equal(jump.checkpoint, undefined);
  assert.deepEqual(warCarryover(restored.commands.ironbloom, 6), {});
  const modified = recordWarVictory(restored, { missionId: 'ironbloom-06', storyFlags: { 'dw:plan:I6': 'B' } }).store;
  assert.deepEqual(modified.commands.ironbloom.completedMissionIds, ['ironbloom-06']);
  assert.equal(modified.commands.ironbloom.unlockedMissionIds.length, 7);
  assert.equal(continueAt(modified.commands.ironbloom), 1);
  assert.deepEqual(modified.legacyCampaign, restored.legacyCampaign);
  assert.equal(old.commands.ironbloom.activeRun?.runId, 'prev');
  const repaired = parseAndMigrateCampaignProfiles(
    serializeCampaignProfileEnvelope(modified, { writeState: 'writing' }),
    {
      rawBackup: serializeCampaignProfileEnvelope(old),
      markInterruptedRuns: false,
    }
  );
  assert.equal(repaired.status, 'recovered_interrupted_write');
  assert.equal(repaired.store.campaignRevision, undefined);
  assert.equal(repaired.store.commands.ironbloom.activeRun?.runId, 'prev');
});

test('a migrated final operation records each plan separately and counts only new victories', async () => {
  const { desk, storage, dispose } = mountDesk(false);
  try {
    const old = recordMissionVictory(oldProgress(), { missionId: 'ironbloom-08', allowOutOfOrder: true }).store;
    let store = recordWarVictory(openWarStore(old), { missionId: 'ironbloom-09', ending: 'B', durationSec: 94 }).store;
    assert.ok((await storage.saveCampaignProfiles(store)).ok);
    const view = await desk.open({ selectedCommandId: 'ironbloom' });
    const count = () =>
      desk.commandRail.querySelector('[data-campaign-command="ironbloom"]')!.querySelector('.dwd-count')!;
    assert.equal(view.selectedCommand.statusBadge, '1 / 9');
    assert.equal(count().textContent, '1/9');
    assert.equal(desk.btnPrimary.dataset.warDeploy, 'ironbloom-01');
    assert.ok(desk.root.querySelector('#btn-war-pentad'));
    desk.btnReplayToggle.click();
    assert.equal(desk.root.querySelector('[data-war-film]'), null);
    assert.equal(desk.root.querySelector('[data-war-tab="endings"]'), null);
    desk.root.querySelector<HTMLButtonElement>('[data-war-tab="results"]')!.click();
    assert.equal(desk.root.querySelectorAll('[data-war-outcome]').length, 1);
    assert.match(desk.root.querySelector('[data-war-outcome="ironbloom-09-B"]')!.textContent!, /01:34/);
    assert.equal(desk.root.querySelector('[data-war-outcome="ironbloom-09-A"]'), null);
    assert.equal(desk.root.querySelector('[data-war-film]'), null);
    desk.root.querySelector<HTMLButtonElement>('[data-campaign-replay-target="ironbloom-09"]')!.click();
    assert.equal(desk.btnPrimary.dataset.warDeploy, 'ironbloom-09');
    assert.equal(desk.isReplayOpen, false);
    desk.close();
    store = recordWarVictory(store, { missionId: 'ironbloom-09', ending: 'A', durationSec: 123 }).store;
    for (const index of [1, 2, 3, 4, 5, 6, 7, 8] as const)
      store = recordWarVictory(store, { missionId: makeMissionId('ironbloom', index) }).store;
    assert.ok((await storage.saveCampaignProfiles(store)).ok);
    await desk.open({ selectedCommandId: 'ironbloom' });
    assert.equal(count().textContent, '✓');
    desk.btnReplayToggle.click();
    desk.root.querySelector<HTMLButtonElement>('[data-war-tab="results"]')!.click();
    assert.equal(desk.root.querySelectorAll('[data-war-outcome]').length, 2);
    assert.match(desk.root.querySelector('[data-war-outcome="ironbloom-09-A"]')!.textContent!, /02:03/);
    assert.match(desk.root.querySelector('[data-war-outcome="ironbloom-09-B"]')!.textContent!, /01:34/);
  } finally {
    dispose();
  }
});

test('all 45 first victories, 15 district decisions and 10 final plans persist by faction', () => {
  let store = fresh();
  assert.equal(OPERATIONS.length, 45);
  assert.equal(WAR_VISITS.length, 15);
  for (const op of OPERATIONS) {
    const { id, code, commandId, index } = op;
    const visit = homeForChapter(commandId, index);
    if (visit) {
      const choice = index === 2 ? 'A' : index === 5 ? 'B' : 'skip';
      assert.equal(store.commands[commandId].homeVisitStates[visit.id], 'available');
      store = roundtrip(chooseWarHome(store, visit.id, choice, at));
      assert.equal(chooseWarHome(store, visit.id, 'A', at), store);
      assert.equal(warCarryover(store.commands[commandId], index)['dw:home'], choice === 'skip' ? undefined : choice);
    } else assert.equal(warCarryover(store.commands[commandId], index)['dw:home'], undefined);
    if (index === 9) assert.throws(() => recordWarVictory(store, { missionId: id }));
    store = roundtrip(
      recordWarVictory(store, {
        missionId: id,
        storyFlags: {
          ['dw:plan:' + code]: 'A',
          ['dw:result:' + code + ':seen']: true,
          'dw:actor:hostile': 900,
          'dw:home': 'B',
        },
        durationSec: index * 40,
        timestampIso: at,
        ...(index === 9 ? { ending: 'A' as const } : {}),
      }).store
    );
    const first = warHistory(store.commands[commandId], index)!.first;
    assert.equal(Object.keys(first.flags).length, 2 * index);
    assert.equal(first.duration, index * 40);
    assert.equal(first.flags['dw:home'], undefined);
    assert.equal(hasWarAccess(store, commandId), index === 9);
    assert.equal(legendRoster(store)[commandId], index === 9 ? 'first' : undefined);
    if (index === 9) {
      store = recordWarVictory(store, { missionId: id, ending: 'B', durationSec: 4 }).store;
      store = roundtrip(recordWarVictory(store, { missionId: id, ending: 'A', durationSec: 6 }).store);
      const end = warHistory(store.commands[commandId], 9)!;
      assert.deepEqual(first, end.first);
      assert.deepEqual(Object.keys(end.endings!), ['A', 'B']);
      assert.equal(end.endings?.B?.duration, 4);
      assert.equal(end.replay?.duration, 6);
      assert.equal(legendRoster(store)[commandId], 'first');
      assert.equal(store.commands[commandId].lastFreightCard, null);
    }
  }
  assert.equal(Object.keys(legendRoster(store)).length, 5);
  for (const id of CAMPAIGN_COMMAND_ORDER) assert.equal(store.commands[id].endingCompleted, true);
  const reset = resetCommandProfile(store, 'chitin');
  assert.equal(legendRoster(reset).chitin, 'first');
  assert.equal(reset.commands.chitin.endingCompleted, false);
  assert.equal(reset.commands.rustborn.endingCompleted, true);
});

test('a replay fork follows the replayed battle and keeps the first record intact across interruption', () => {
  let store = fresh();
  for (let n = 1; n <= 9; n++)
    store = recordWarVictory(store, {
      missionId: makeMissionId('ironbloom', n as CampaignMissionIndex),
      storyFlags: { ['dw:plan:I' + n]: 'A', 'dw:result:I8:venn': true },
      ...(n === 9 ? { ending: 'A' as const } : {}),
    }).store;
  assert.throws(() => recordWarVictory(store, { missionId: 'ironbloom-09', fork: true, ending: 'B' }));
  store = recordWarVictory(store, {
    missionId: 'ironbloom-08',
    storyFlags: {
      'dw:result:I8:venn': false,
      'dw:plan:I8': 'B',
      'dw:result:G4:gun': true,
      'dw:plan:I1': 'B',
      'dw:site:actor': 99,
    },
  }).store;
  const fork = warCarryover(store.commands.ironbloom, 9, true);
  assert.equal(fork['dw:result:I8:venn'], false);
  assert.equal(fork['dw:plan:I1'], 'A');
  assert.equal(fork['dw:result:G4:gun'], undefined);
  assert.equal(warCarryover(store.commands.ironbloom, 9)['dw:result:I8:venn'], true);
  store = startCampaignRun(store, {
    scenarioId: 'ironbloom-09',
    kind: 'mission',
    runId: 'fork',
    warFork: true,
    commandId: 'ironbloom',
  }).store;
  store = parseAndMigrateCampaignProfiles(serializeCampaignProfileEnvelope(store)).store;
  assert.equal(store.commands.ironbloom.activeRun?.warFork, true);
  store = roundtrip(recordWarVictory(store, { missionId: 'ironbloom-09', ending: 'B' }).store);
  assert.equal(warHistory(store.commands.ironbloom, 9)?.endings?.B?.flags['dw:result:I8:venn'], false);
  assert.equal(store.commands.ironbloom.localStoryFlags['dw:result:I8:venn'], true);
  assert.equal(warHistory(store.commands.ironbloom, 9)?.first.ending, 'A');
});

test('mission equipment stays local and every fixed detachment has no production', () => {
  const sim = { localTeam: 0 };
  for (const op of OPERATIONS) {
    const roster = applyWarRoster(sim, op);
    assert.equal(getCampaignChapterRosterForTeam(sim, 0), roster);
    assert.equal(getCampaignChapterRosterForTeam(sim, 1), null);
    assert.equal(roster.hasAnyProduction, op.mode !== 'Detachment');
    assert.equal(roster.canManufactureCore, false);
    assert.equal(roster.fieldOnlyCoreObjective, op.index === 9);
  }
  const plan = (id: string) => resolveWarRoster(operationFor(id)!);
  assert.ok(plan('ironbloom-02').allowedBuildableBuildings.has('turret'));
  assert.ok(plan('rustborn-02').allowedTrainableUnits.has('scout'));
  assert.equal(plan('rustborn-02').allowedTrainableUnits.has('leviathan'), false);
  assert.equal(plan('rustborn-03').canPackYard, false);
  assert.ok(plan('rustborn-04').canPackYard);
  assert.ok(plan('rustborn-04').packableFacilities.has('factory'));
  assert.ok(plan('aurelia-07').allowedBuildableBuildings.has('wonder'));
  assert.ok(!plan('rustborn-08').allowedTrainableUnits.has('leviathan'));
  assert.ok(plan('rustborn-09').allowedTrainableUnits.has('leviathan'));
  assert.equal(plan('glassbone-08').visibleTabs.length, 0);
});

test('the last faction chosen while a save loads wins over the prior chapter and opening default', async () => {
  const { desk, dispose } = mountDesk();
  try {
    await desk.open({ selectedCommandId: 'aurelia' });
    assert.equal(desk.btnPrimary.dataset.warDeploy, 'aurelia-01');
    desk.close();
    const opening = desk.open({ selectedCommandId: 'chitin' });
    assert.equal(desk.btnPrimary.dataset.warDeploy, undefined);
    assert.equal(desk.root.dataset.operation, undefined);
    assert.equal(document.activeElement, desk.root.querySelector('[data-campaign-command="chitin"]'));
    assert.ok(desk.btnPrimary.disabled);
    assert.ok(desk.btnReset.disabled);
    desk.selectCommand('rustborn');
    desk.root.querySelector<HTMLButtonElement>('[data-campaign-command="glassbone"]')!.click();
    await opening;
    assert.equal(desk.selectedCommandId, 'glassbone');
    assert.equal(desk.btnPrimary.dataset.warDeploy, 'glassbone-01');
    assert.ok(!desk.btnPrimary.disabled && !desk.btnReset.disabled);
  } finally {
    dispose();
  }
});

test('the desk can prepare, deploy and inspect battle and refit records without any film controls', async () => {
  const { desk, storage, launches: launched, dispose } = mountDesk();
  const press = (selector: string) => {
    const b = desk.root.querySelector<HTMLButtonElement>(selector);
    assert.ok(b, selector);
    b.click();
  };
  try {
    const next = recordWarVictory(fresh(), {
      missionId: 'ironbloom-01',
      storyFlags: { 'dw:plan:I1': 'A', 'dw:result:I1:press': true },
    }).store;
    await storage.saveCampaignProfiles(next);
    await desk.open();
    assert.equal(desk.commandRail.querySelectorAll('button').length, 5);
    assert.equal(desk.btnPrimary.dataset.warDeploy, 'ironbloom-02');
    assert.equal(desk.root.querySelector('#btn-war-prologue'), null);
    assert.equal(desk.root.querySelector('.dwd-objective')!.textContent, operationFor('ironbloom-02')!.objective);
    press('#btn-campaign-visit');
    assert.equal(launched[0].kind, 'home_visit');
    for (const key of ['A', 'B', 'skip']) {
      const open = '[data-war-inspect="' + key + '"]';
      press(open);
      assert.ok(desk.root.querySelector('[data-war-preview="' + key + '"]'));
      assert.equal(desk.root.querySelector('[data-war-selected]'), null);
      assert.ok(desk.root.querySelector<HTMLButtonElement>('[data-war-commit]')!.disabled);
      desk.handleControllerInput('back');
      assert.equal(document.activeElement, desk.root.querySelector(open));
    }
    desk.btnPrimary.click();
    assert.equal(desk.root.querySelector('[data-war-layer="replace"]'), null);
    assert.ok(desk.root.querySelector('[data-war-layer="refit"]'));
    assert.equal(desk.root.querySelectorAll('[data-war-home]').length, 3);
    assert.equal(desk.root.querySelectorAll('[data-war-commit]').length, 1);
    assert.ok(desk.root.querySelector<HTMLButtonElement>('[data-war-commit]')!.disabled);
    assert.equal(launched.length, 1);
    press('[data-war-home="A"]');
    assert.ok(desk.root.querySelector('[data-war-cell="C4"]'));
    assert.ok(desk.root.querySelector('[data-war-selected="A"]'));
    press('[data-war-home="B"]');
    assert.ok(desk.root.querySelector('[data-war-cell="B3"]'));
    assert.ok(desk.root.querySelector('[data-war-selected="B"]'));
    assert.equal(desk.root.querySelector('[data-war-cell="C4"]'), null);
    assert.equal(desk.store.commands.ironbloom.homeVisitStates['ironbloom-visit-1'], 'available');
    press('#btn-war-dismiss');
    assert.equal(launched.length, 1);
    desk.btnPrimary.click();
    assert.ok(desk.root.querySelector<HTMLButtonElement>('[data-war-commit]')!.disabled);
    press('[data-war-home="B"]');
    press('[data-war-commit]');
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    assert.equal(launched[1].scenarioId, 'ironbloom-02');
    assert.equal(launched[1].warPrepared, 'B');
    assert.ok(desk.root.querySelector('[data-war-equipped="B"]'));
    assert.equal(
      (await storage.loadCampaignProfiles()).store.commands.ironbloom.homeVisitRecords['ironbloom-visit-1'].choiceId,
      'B'
    );
    desk.btnReplayToggle.click();
    assert.match(desk.root.textContent, /Punch In/i);
    assert.match(desk.root.querySelector('.dwd-take')!.textContent!, /A · /);
    assert.doesNotMatch(desk.root.textContent, /last lift|the bell|missing note|prologue|opening film|aftermath/i);
    assert.equal(desk.root.querySelector('[data-war-film]'), null);
    press('[data-war-tab="visits"]');
    const refit = homeForChapter('ironbloom', 2)!.choices.B;
    const record = desk.root.querySelector('.dwd-record')!;
    assert.ok(record.textContent!.includes(refit.title));
    assert.ok(record.textContent!.includes(refit.effect));
    press('[data-war-tab="results"]');
    assert.equal(desk.root.querySelectorAll('[data-war-outcome]').length, 0);
    assert.equal(desk.root.querySelectorAll('[data-war-film]').length, 0);
  } finally {
    dispose();
  }
});

test('each pending operation requires a deliberate choice and remembers standard deployment on reload', async () => {
  const { desk, storage, launches, dispose } = mountDesk();
  try {
    let store = fresh();
    for (const visit of WAR_VISITS) {
      const command = visit.commandId;
      const profile = store.commands[command];
      for (let n = profile.completedMissionIds.length + 1; n < visit.chapter; n++) {
        store = recordWarVictory(store, { missionId: makeMissionId(command, n as CampaignMissionIndex) }).store;
      }
      await storage.saveCampaignProfiles(store);
      await desk.open({ selectedCommandId: command });
      const before = launches.length;
      desk.btnPrimary.click();
      assert.equal(desk.root.querySelectorAll('[data-war-home]').length, 3, visit.id);
      for (const key of ['A', 'B', 'skip'] as const) {
        const row = desk.root.querySelector<HTMLButtonElement>('[data-war-home="' + key + '"]')!;
        assert.equal(row.getAttribute('aria-pressed'), 'false');
        if (key !== 'skip') {
          assert.ok(row.querySelector('.dw-refit-model'));
          assert.ok(row.textContent?.includes(visit.choices[key].effect));
        }
      }
      const confirm = desk.root.querySelector<HTMLButtonElement>('[data-war-commit]')!;
      assert.equal(confirm.disabled, true);
      desk.root.querySelector<HTMLButtonElement>('[data-war-home="skip"]')!.click();
      assert.equal(confirm.disabled, false);
      assert.equal(desk.store.commands[command].homeVisitStates[visit.id], 'available');
      assert.equal(launches.length, before);
      confirm.click();
      confirm.click();
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      assert.equal(launches.length, before + 1);
      assert.equal(launches.at(-1)?.warPrepared, 'skip');
      desk.close();
      await desk.open({ selectedCommandId: command });
      assert.ok(desk.root.querySelector('[data-war-equipped="skip"]'));
      desk.btnPrimary.click();
      assert.equal(desk.root.querySelector('[data-war-home]'), null);
      assert.equal(launches.at(-1)?.warPrepared, undefined);
      store = (await storage.loadCampaignProfiles()).store;
      assert.equal(store.commands[command].homeVisitStates[visit.id], 'declined');
      desk.close();
    }
  } finally {
    dispose();
  }
});

test('loadout commit waits for storage, rejects double presses and keeps a failed save playable', async () => {
  const { desk, storage, launches, dispose } = mountDesk();
  const save = storage.saveCampaignProfiles.bind(storage);
  let release!: () => void;
  const hold = new Promise<void>((resolve) => {
    release = resolve;
  });
  let writes = 0;
  try {
    await save(recordWarVictory(fresh(), { missionId: 'ironbloom-01' }).store);
    await desk.open();
    storage.saveCampaignProfiles = async () => {
      writes++;
      await hold;
      throw new Error('full');
    };
    desk.btnPrimary.click();
    desk.root.querySelector<HTMLButtonElement>('[data-war-home="A"]')!.click();
    const commit = desk.root.querySelector<HTMLButtonElement>('[data-war-commit]')!;
    commit.click();
    commit.click();
    desk.handleControllerInput('confirm');
    desk.btnPrimary.click();
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    assert.equal(writes, 1);
    assert.equal(launches.length, 0);
    assert.equal(commit.disabled, true);
    release();
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    assert.equal(launches.length, 0);
    assert.ok(desk.root.querySelector('[data-war-equipped="A"]'));
    assert.ok(desk.root.textContent?.includes('Retry save'));
    storage.saveCampaignProfiles = save;
    desk.close();
    await desk.open();
    assert.equal(warCarryover((await storage.loadCampaignProfiles()).store.commands.ironbloom, 2)['dw:home'], 'A');
    desk.btnPrimary.click();
    assert.equal(launches.length, 1);
  } finally {
    release();
    dispose();
  }
});

test('district sites preview the corresponding refit and leave the choice to the player', () => {
  const h = installFrontHarness();
  const parent = h.body as unknown as HTMLElement;
  const visit = homeForChapter('ironbloom', 2)!;
  const { profile } = recordWarVictory(fresh(), { missionId: 'ironbloom-01' });
  const campaignRuntime = new CampaignScenarioEngine(buildWarHomeScenario(visit.id));
  const choices: (string | null)[] = [];
  const home = mountWarHome(parent, {
    sim: { campaignRuntime },
    map: loadCampaignMap(warHomeMapSpec(visit.id), { seed: 34 }),
    visitId: visit.id,
    profile,
    onLeave: (choice) => choices.push(choice),
  });
  try {
    const panel = parent.querySelector<HTMLElement>('.dwh-evidence')!;
    assert.equal(panel.hidden, true);
    for (const spot of visit.evidence) {
      campaignRuntime.setFlag('dw:visited:' + spot.cell, true);
      home.sync();
      const choice = visit.choices[spot.choice];
      assert.equal(panel.hidden, false);
      assert.equal(panel.querySelector('.dwd-choice-title')!.textContent, choice.title);
      assert.equal(panel.querySelector('.dwd-copy')!.textContent, choice.effect);
    }
    assert.deepEqual(choices, []);
    parent.querySelector<HTMLButtonElement>('[data-war-home="A"]')!.click();
    assert.deepEqual(choices, []);
    parent.querySelector<HTMLButtonElement>('[data-war-commit]')!.click();
    assert.deepEqual(choices, ['A']);
  } finally {
    home.dispose();
    h.restore();
  }
});

test('service records preserve both plans and can deploy the next operation on the replay branch', async () => {
  const { desk, storage, launches, dispose } = mountDesk();
  try {
    let store = recordWarVictory(fresh(), { missionId: 'ironbloom-01', storyFlags: { 'dw:plan:I1': 'A' } }).store;
    store = chooseWarHome(store, 'ironbloom-visit-1', 'B', at);
    store = recordWarVictory(store, { missionId: 'ironbloom-01', storyFlags: { 'dw:plan:I1': 'B' } }).store;
    assert.ok((await storage.saveCampaignProfiles(store)).ok);
    await desk.open();
    desk.btnReplayToggle.click();
    const takes = desk.root.querySelectorAll('.dwd-take');
    assert.equal(takes.length, 2);
    assert.match(takes[0].textContent!, /A · /);
    assert.match(takes[1].textContent!, /B · /);
    desk.root.querySelector<HTMLButtonElement>('[data-war-next="ironbloom-02"]')!.click();
    assert.equal(desk.root.querySelector('[data-war-fork="true"]')!.getAttribute('aria-pressed'), 'true');
    desk.btnPrimary.click();
    assert.equal(launches[0].scenarioId, 'ironbloom-02');
    assert.equal(launches[0].warFork, true);
  } finally {
    dispose();
  }
});

test('unknown campaign editions stay byte-identical even after changing difficulty', async () => {
  const { desk, storage, local, dispose } = mountDesk();
  try {
    const future = JSON.stringify({ ...fresh(), campaignRevision: 'future-release' });
    local.setItem(CAMPAIGN_PROFILE_STORAGE_KEY, future);
    assert.ok(mustPreserveCampaign(await storage.loadCampaignProfiles()));
    await desk.open();
    await desk.setDifficulty('hard');
    desk.close();
    await desk.open();
    assert.equal(desk.viewModel.selectedCommand.difficulty, 'hard');
    assert.equal(local.getItem(CAMPAIGN_PROFILE_STORAGE_KEY), future);
  } finally {
    dispose();
  }
});

test('a temporary command cannot roll back another command or replace a competing durable victory', () => {
  const base = roundtrip(fresh());
  const failed = recordWarVictory(base, { missionId: 'rustborn-01', storyFlags: { 'dw:plan:R1': 'A' } }).store;
  const disk = roundtrip(recordWarVictory(base, { missionId: 'aurelia-01', storyFlags: { 'dw:plan:A1': 'B' } }).store);
  const storage = {};
  writeTransientCampaign(storage, failed, base);
  assert.equal(readTransientCampaign({}), undefined);
  const merged = readTransientCampaign(storage, disk)!;
  assert.ok(merged);
  assert.deepEqual(merged.commands.aurelia, disk.commands.aurelia);
  assert.deepEqual(merged.commands.rustborn, failed.commands.rustborn);
  const concurrent = recordWarVictory(disk, { missionId: 'rustborn-01', storyFlags: { 'dw:plan:R1': 'B' } }).store;
  assert.equal(readTransientCampaign(storage, concurrent), undefined);
  clearTransientCampaign(storage, merged);
  assert.equal(readTransientCampaign(storage), undefined);
  writeTransientCampaign(storage, failed);
  assert.equal(readTransientCampaign(storage, disk), undefined);
});

test('a failed save permits deployment, preserves session progress and retries after the storage adapter recovers', async () => {
  const { desk, storage, launches, dispose } = mountDesk();
  const save = storage.saveCampaignProfiles.bind(storage);
  const session = new WarProgress(storage);
  try {
    const store = roundtrip(fresh());
    await save(store);
    storage.saveCampaignProfiles = async () => {
      throw new Error('full');
    };
    await desk.open({ selectedCommandId: 'rustborn' });
    await desk.setDifficulty('hard');
    desk.btnPrimary.click();
    assert.equal(launches[0].scenarioId, 'rustborn-01');
    assert.equal(launches[0].difficulty, 'hard');
    desk.close();
    const loaded = await session.load();
    assert.equal(loaded.commands.rustborn.difficulty, 'hard');
    session.victory(operationFor('rustborn-01')!, launches[0], 'A', { 'dw:plan:R1': 'A' }, 53);
    await session.flush();
    assert.ok(session.temporary);
    const other = recordWarVictory(store, { missionId: 'aurelia-01', storyFlags: { 'dw:plan:A1': 'B' } }).store;
    storage.saveCampaignProfiles = save;
    await save(other);
    await desk.open({ selectedCommandId: 'rustborn' });
    assert.equal(desk.btnPrimary.dataset.warDeploy, 'rustborn-02');
    const durable = (await storage.loadCampaignProfiles()).store;
    assert.deepEqual(durable.commands.rustborn.completedMissionIds, ['rustborn-01']);
    assert.equal(durable.commands.rustborn.difficulty, 'hard');
    assert.deepEqual(durable.commands.aurelia.completedMissionIds, ['aurelia-01']);
    assert.equal(readTransientCampaign(storage), undefined);
  } finally {
    session.close();
    dispose();
  }
});
