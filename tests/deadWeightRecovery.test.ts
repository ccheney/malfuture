import assert from 'node:assert/strict';
import { test, vi } from 'vite-plus/test';
import { LINES, fieldLine } from '../src/game/campaign/deadWeight/lines.js';
import { openWarStore, readTransientCampaign, recordWarVictory } from '../src/game/campaign/deadWeight/records.js';
import { createFreshCampaignProfileStore } from '../src/game/campaign/profiles.js';
import {
  CAMPAIGN_PROFILE_BACKUP_KEY,
  CAMPAIGN_PROFILE_STORAGE_KEY,
  StorageManager,
  type CampaignProfileStorageAdapter,
} from '../src/game/storageManager.js';
import type { CampaignLiveSimHandle } from '../src/ui/campaignSession.js';
import { DeadWeightDesk } from '../src/ui/deadWeightDesk.js';
import { missionRequest } from '../src/ui/deadWeightDeskModel.js';
import { deskText } from '../src/ui/deadWeightDeskText.js';
import { WarField } from '../src/ui/warField.js';
import { WarProgress } from '../src/ui/warProgress.js';
import { createWarSession } from '../src/ui/warSession.js';
import { advance, battle } from '../tools/deadWeightTrial.js';
import { installFrontHarness } from './uiBatchHelpers.js';

function setup() {
  const h = installFrontHarness();
  const files = new Map<string, string>();
  const unreadable = new Set<string>();
  const adapter: CampaignProfileStorageAdapter = {
    platform: 'desktop',
    backendName: 'test',
    async read(key) {
      if (unreadable.has(key)) throw new Error('Read unavailable');
      return files.get(key) ?? null;
    },
    async write(key, value) {
      files.set(key, value);
    },
    async remove(key) {
      files.delete(key);
    },
  };
  const storage = new StorageManager({ desktopCampaignStorage: adapter, useWorker: false });
  const desk = new DeadWeightDesk(h.body as unknown as HTMLElement, { storage });
  const session = new WarProgress(storage);
  const fresh = openWarStore(createFreshCampaignProfileStore());
  const existing = recordWarVictory(fresh, { missionId: 'ironbloom-01', storyFlags: { 'dw:plan:I1': 'B' } }).store;
  function dispose() {
    session.close();
    desk.destroy();
    storage.destroy();
    h.restore();
  }
  return { files, unreadable, adapter, storage, desk, session, fresh, existing, dispose };
}

test('deploy gives control immediately and nearby radio calls play in order across pauses', async () => {
  const { storage, fresh, dispose } = setup();
  const game = battle('I1');
  const live = game.sim as unknown as CampaignLiveSimHandle;
  const parent = document.createElement('div');
  const voices: string[] = [];
  const controller = createWarSession({
    parentEl: parent,
    storageManager: storage,
    startCampaignMatch: () => live,
    getSim: () => live,
    closeFrontMenu: () => {},
    openCampaignDesk: () => {},
    setPaused: (value) => controller.setPaused(value),
    issueFieldOrder: () => false,
    voiceOutput(faction) {
      voices.push(faction);
      return undefined;
    },
  });
  const caption = () => parent.querySelector('.dwf-caption')?.textContent;
  const frames = (count: number) => {
    for (let i = 0; i < count; i++) controller.syncFrame(live, 0.25);
  };
  const nextCall = (pattern: RegExp) => {
    const count = voices.length;
    for (let i = 0; i < 40 && voices.length === count; i++) frames(1);
    assert.equal(voices.length, count + 1);
    assert.match(caption()!, pattern);
  };
  try {
    await controller.launch(missionRequest(fresh.commands.ironbloom, game.op));
    assert.equal(controller.isOverlayBlockingInput(), true);
    assert.equal(parent.querySelector('.dw-film'), null);
    assert.deepEqual(voices, []);
    parent.querySelector<HTMLButtonElement>('.chud-btn-deploy')!.click();
    assert.equal(controller.isOverlayBlockingInput(), false);
    advance(game, 0.2);
    frames(1);
    assert.match(caption()!, /Commander, this is Captain Venn/);
    // A crawler dies before the queued bunker warning can play.
    game.radio('I1Bunker');
    game.set('retreat', true);
    // Queue an intercept and its imitation before the initial order ends.
    game.say('B3', LINES.C1);
    game.say('D3', LINES.C8);
    game.cue('load');
    frames(1);
    controller.setPaused(true);
    frames(32);
    assert.deepEqual(voices, ['ironbloom']);
    controller.setPaused(false);
    nextCall(/B3 · Ironbloom foreman/);
    nextCall(/Tik/);
    assert.deepEqual(voices, ['ironbloom', 'ironbloom', 'chitin']);
    advance(game);
    game.say('C4', fieldLine('dw-command-G3')!);
    frames(1);
    controller.teardown();
    frames(40);
    assert.equal(voices.length, 3);
  } finally {
    controller.teardown();
    dispose();
  }
});

test('a failed read cannot replace a campaign with a blank profile or an older backup', async () => {
  const { files, unreadable, storage, desk, session, fresh, existing, dispose } = setup();
  try {
    assert.ok((await storage.saveCampaignProfiles(fresh)).ok);
    const older = files.get(CAMPAIGN_PROFILE_BACKUP_KEY)!;
    assert.ok((await storage.saveCampaignProfiles(existing)).ok);
    files.set(CAMPAIGN_PROFILE_BACKUP_KEY, older);
    const before = new Map(files);
    for (const key of [CAMPAIGN_PROFILE_STORAGE_KEY, CAMPAIGN_PROFILE_BACKUP_KEY]) {
      unreadable.add(key);
      await assert.rejects(storage.loadCampaignProfiles(), /Read unavailable/);
      assert.equal((await storage.saveCampaignProfiles(fresh)).ok, false);
      unreadable.clear();
      assert.deepEqual(files, before);
    }

    unreadable.add(CAMPAIGN_PROFILE_STORAGE_KEY);
    unreadable.add(CAMPAIGN_PROFILE_BACKUP_KEY);
    await desk.open();
    await desk.setDifficulty('hard');
    desk.close();
    const temp = await session.load();
    assert.ok(session.temporary);
    unreadable.clear();
    const game = battle('R1');
    const request = missionRequest(temp.commands.rustborn, game.op);
    session.victory(game.op, request, 'A', { 'dw:plan:R1': 'A' }, 40);
    await session.flush();
    assert.deepEqual(files, before);
    await desk.open({ selectedCommandId: 'ironbloom' });
    assert.equal(desk.btnPrimary.dataset.warDeploy, 'ironbloom-02');
    assert.deepEqual(files, before);
  } finally {
    dispose();
  }
});

test('a failed victory write after a 20 Hz checkpoint survives returning to the desk', async () => {
  const { storage, adapter, session, desk, existing, dispose } = setup();
  try {
    assert.ok((await storage.saveCampaignProfiles(existing)).ok);
    const profile = (await session.load()).commands.rustborn;
    const game = battle('R1');
    const request = missionRequest(profile, game.op);
    const writes: boolean[] = [];
    session.watch(game.sim as unknown as CampaignLiveSimHandle, request, false, (_, durable) => writes.push(durable));
    advance(game, 0.2);
    assert.equal(writes.length, 0);
    await session.flush();
    assert.deepEqual(writes, [true]);
    const { store } = await storage.loadCampaignProfiles({ markInterruptedRuns: false });
    const checkpoint = game.rt.getState().checkpoints[0];
    assert.equal(checkpoint.savedAtSimSec, 0.05);
    assert.equal(store.commands.rustborn.activeRun?.checkpoint?.savedAtSimSec, checkpoint.savedAtSimSec);
    assert.ok(store.commands.rustborn.activeRun?.checkpointBundle);

    const write = adapter.write;
    adapter.write = async () => {
      throw new Error('Disk temporarily full');
    };
    session.victory(game.op, request, 'B', { 'dw:plan:R1': 'B' }, 52);
    await session.flush();
    assert.ok(session.temporary);
    session.close();
    adapter.write = write;
    await desk.open({ selectedCommandId: 'rustborn' });
    assert.equal(desk.btnPrimary.dataset.warDeploy, 'rustborn-02');
    assert.equal(readTransientCampaign(storage), undefined);
    const { commands } = (await storage.loadCampaignProfiles()).store;
    assert.equal(commands.rustborn.activeRun, null);
    assert.equal(commands.rustborn.missionRecords['rustborn-01'].war?.first.flags['dw:plan:R1'], 'B');
    assert.deepEqual(commands.ironbloom.completedMissionIds, ['ironbloom-01']);
  } finally {
    dispose();
  }
});

for (const next of ['result', 'slow save', 'desk', 'restart'] as const) {
  test(`a pending victory is committed before ${next} and cannot show stale results`, async () => {
    const { storage, adapter, session, dispose } = setup();
    const writing = Promise.withResolvers<void>();
    const allowWrite = Promise.withResolvers<void>();
    const returned = Promise.withResolvers<void>();
    const result = vi.spyOn(WarField.prototype, 'outcome');
    const game = battle('R1');
    const live = game.sim as unknown as CampaignLiveSimHandle;
    const controller = createWarSession({
      storageManager: storage,
      startCampaignMatch: () => live,
      getSim: () => live,
      closeFrontMenu: () => {},
      openCampaignDesk: () => returned.resolve(),
      setPaused: (value) => controller.setPaused(value),
      issueFieldOrder: () => false,
    });
    try {
      session.watch(live, missionRequest((await session.load()).commands.rustborn, game.op), false);
      advance(game, 0.2);
      await session.flush();
      session.close();
      const resume = missionRequest((await session.load()).commands.rustborn, game.op);
      assert.equal(resume.mode, 'resume_checkpoint');
      await controller.launch(resume);
      const write = adapter.write;
      adapter.write = async (key, value) => {
        if (key === CAMPAIGN_PROFILE_STORAGE_KEY) {
          writing.resolve();
          await allowWrite.promise;
        }
        await write(key, value);
      };
      game.cue('hit');
      game.win('B');
      advance(game, 0.1);
      controller.syncFrame(live, 0.1);
      await writing.promise;
      assert.equal(result.mock.calls.length, 0);
      assert.ok(controller.isOverlayBlockingInput());
      assert.ok(controller.aftermath?.active);
      const frames = (count: number) => {
        for (let i = 0; i < count; i++) controller.syncFrame(live, 0.1);
      };
      if (next === 'slow save') {
        frames(40);
        assert.equal(controller.aftermath?.active, false);
        assert.equal(result.mock.calls.length, 0);
      }
      if (next === 'desk') controller.returnToCampaignDesk();
      const restart = next === 'restart' ? controller.restartCurrentChapter() : undefined;
      allowWrite.resolve();
      if (next === 'desk') await returned.promise;
      else if (restart) await restart;
      else {
        if (next === 'result') {
          controller.setPaused(true);
          frames(40);
          controller.setPaused(false);
          frames(20);
          assert.ok(controller.aftermath?.active);
          assert.equal(result.mock.calls.length, 0);
          frames(10);
        }
        await vi.waitFor(() => assert.deepEqual(result.mock.calls[0]?.slice(0, 2), [true, 'B']));
        assert.equal(result.mock.calls[0]?.[3], game.sim.time);
      }
      const saved = (await storage.loadCampaignProfiles()).store.commands.rustborn;
      assert.equal(saved.missionRecords['rustborn-01'].war?.first.flags['dw:plan:R1'], 'B');
      assert.equal(result.mock.calls.length, next === 'result' || next === 'slow save' ? 1 : 0);
    } finally {
      allowWrite.resolve();
      controller.teardown();
      result.mockRestore();
      dispose();
    }
  });
}

test('an accepted checkpoint reports a failed write and can still be recovered at the desk', async () => {
  const { storage, unreadable, session, desk, dispose } = setup();
  try {
    const game = battle('R1');
    const request = missionRequest((await session.load()).commands.rustborn, game.op);
    const writes: boolean[] = [];
    session.watch(game.sim as unknown as CampaignLiveSimHandle, request, false, (_, durable) => writes.push(durable));
    await session.flush();
    unreadable.add(CAMPAIGN_PROFILE_STORAGE_KEY);
    advance(game, 0.2);
    await session.flush();
    assert.deepEqual(writes, [false]);
    assert.ok(session.canRetry);
    session.close();
    unreadable.clear();
    await desk.open({ selectedCommandId: 'rustborn' });
    assert.ok(desk.btnPrimary.textContent.includes(deskText('resume')));
    assert.ok((await storage.loadCampaignProfiles()).store.commands.rustborn.activeRun?.checkpointBundle);
  } finally {
    dispose();
  }
});

for (const desktop of [false, true]) {
  test(`memory-only ${desktop ? 'desktop' : 'web'} checkpoints can resume without promising persistent saves`, async () => {
    const h = installFrontHarness();
    const storage = new StorageManager({
      useWorker: false,
      localStorage: null,
      indexedDB: null,
      tauriScope: desktop ? { location: { protocol: 'tauri:' } } : null,
    });
    const desk = new DeadWeightDesk(h.body as unknown as HTMLElement, { storage });
    const session = new WarProgress(storage);
    try {
      const game = battle('R1');
      const request = missionRequest((await session.load()).commands.rustborn, game.op);
      assert.ok(session.temporary);
      const writes: boolean[] = [];
      session.watch(game.sim as unknown as CampaignLiveSimHandle, request, false, (_, durable) => writes.push(durable));
      advance(game, 0.2);
      await session.flush();
      assert.deepEqual(writes, [false]);
      session.close();
      await desk.open({ selectedCommandId: 'rustborn' });
      assert.ok(desk.root.textContent.includes(deskText('noSave')));
      assert.ok(!desk.root.textContent.includes(deskText('saved')));
      assert.ok(desk.btnPrimary.textContent.includes(deskText('resume')));
      const resume = missionRequest((await session.load()).commands.rustborn, game.op);
      assert.equal(resume.mode, 'resume_checkpoint');
      assert.ok(session.restore(battle('R1').sim as unknown as CampaignLiveSimHandle, resume));
      assert.ok(session.temporary);
    } finally {
      session.close();
      desk.destroy();
      storage.destroy();
      h.restore();
    }
  });
}
