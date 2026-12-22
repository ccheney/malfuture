import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { getCampaignCommand, getCampaignMission } from '../src/game/campaign/catalog.js';
import {
  captureCampaignCheckpointBundle,
  restoreCampaignCheckpointBundle,
  type CampaignCheckpointSimLike,
} from '../src/game/campaign/checkpoints.js';
import { loadAuthoredCampaignMissionMap } from '../src/game/campaign/content/index.js';
import { createFreshCampaignProfileStore, recordMissionVictory } from '../src/game/campaign/profiles.js';
import { buildLiveCampaignScenarioDef, CampaignScenarioEngine } from '../src/game/campaign/runtime/index.js';
import { campaignRival } from '../src/game/campaign/runtime/opposition.js';
import { CAMPAIGN_COMMAND_ORDER, type CampaignMissionId } from '../src/game/campaign/types.js';
import { FACTIONS } from '../src/game/config.js';
import { Simulation } from '../src/game/simulation.js';
import { StorageManager } from '../src/game/storageManager.js';
import { createCampaignSessionController, type CampaignSessionHost } from '../src/ui/campaignSession.js';
import { buildCampaignMenuViewModel } from '../src/ui/frontCampaign.js';
import { installFrontHarness } from './uiBatchHelpers.js';

test('all 45 chapters specify their own opposition', () => {
  const expected = {
    ironbloom: 'rustborn rustborn rustborn glassbone ironbloom chitin ironbloom ironbloom aurelia',
    glassbone: 'glassbone glassbone glassbone glassbone glassbone glassbone glassbone glassbone glassbone',
    chitin: 'ironbloom rustborn aurelia rustborn aurelia ironbloom chitin chitin aurelia',
    aurelia: 'rustborn aurelia chitin rustborn aurelia aurelia aurelia aurelia aurelia',
    rustborn: 'rustborn rustborn ironbloom aurelia rustborn rustborn rustborn rustborn rustborn',
  };
  for (const command of CAMPAIGN_COMMAND_ORDER) {
    const rivals = getCampaignCommand(command).missions.map(({ id }) => campaignRival(id));
    assert.equal(rivals.join(' '), expected[command]);
  }
  assert.equal(campaignRival('glassbone-visit-2', 'aurelia'), 'aurelia');
  assert.equal(campaignRival('the-fracture-last-lift', 'chitin'), 'chitin');
});

test('a local opponent stays hostile and scripted through a legacy checkpoint and a guest snapshot', () => {
  const mission = getCampaignMission('glassbone-06')!;
  const play = (guest = false) => {
    const map = loadAuthoredCampaignMissionMap(mission.id);
    const approaches = map.campaign.factionSpawns.filter((s) => s.role === 'rival');
    assert.ok(approaches.length > 1 && approaches.every((s) => s.team === 1 && s.faction === 'glassbone'));
    return new Simulation(map as unknown as Simulation['map'], {
      seed: map.seed,
      slots: [
        { faction: 'glassbone', isHuman: true },
        { faction: 'chitin', name: 'Previous rival' },
        { faction: 'rustborn', name: 'Third seat' },
      ],
      enableAI: true,
      isNetClient: guest,
      campaignScenario: guest ? null : { definition: buildLiveCampaignScenarioDef(mission, map) },
    });
  };
  const assertRivals = (sim: Simulation) => {
    assert.equal(sim.teams[0].faction, 'glassbone');
    assert.equal(sim.teams[1].faction, 'glassbone');
    assert.equal(sim.teams[1].name, FACTIONS.glassbone.name);
    assert.equal(sim.teams[2].faction, 'rustborn');
    assert.equal(sim.teams[2].name, 'Third seat');
    assert.equal(sim.isEnemyTeam(0, 1), true);
    assert.equal(sim.aiControllers.length, 0);
    assert.equal(sim.enableAIForTeam(1), false);
  };
  const sim = play();
  assertRivals(sim);
  // The original campaign picked Chitin for every Glassbone chapter.
  sim.teams[1].faction = 'chitin';
  sim.teams[1].name = 'AI Commander 2';
  const checkpoint = sim as unknown as CampaignCheckpointSimLike;
  const bundle = captureCampaignCheckpointBundle(checkpoint, { checkpointId: mission.id + ':street' });
  assert.ok(restoreCampaignCheckpointBundle(checkpoint, bundle, { expectedMissionId: mission.id }).ok);
  assertRivals(sim);
  const guest = play(true);
  assert.equal(guest.teams[1].faction, 'chitin');
  assert.ok(guest.applyNetSnapshot(sim.packNetSnapshot()));
  assertRivals(guest);
});

test('a campaign save overrides the skirmish controller only when its runtime loads', () => {
  const options = { seed: 991, mapId: 'rustbasin', playerFaction: 'ironbloom', aiFaction: 'glassbone' };
  const sim = new Simulation(options);
  assert.equal(sim.teams[1].faction, 'glassbone');
  assert.equal(sim.aiControllers.length, 1);
  assert.ok(sim.restoreState(sim.serializeState()));
  assert.equal(sim.aiControllers.length, 1);
  const campaign = new Simulation({
    ...options,
    campaignScenario: { id: 'ironbloom-06', title: 'Dock', commandId: 'ironbloom', objectives: [] },
  });
  assert.equal(campaign.teams[1].faction, 'chitin');
  assert.ok(sim.restoreState(campaign.serializeState()));
  assert.equal(sim.teams[1].faction, 'chitin');
  assert.equal(sim.aiControllers.length, 0);
  assert.equal(sim.ai, null);
});

function sessionFixture(host: Pick<CampaignSessionHost, 'getSim' | 'startCampaignMatch'>) {
  const harness = installFrontHarness({ bodyQuery: true });
  const storage = new StorageManager({ useWorker: false, indexedDB: null, localStorage: null });
  const parent = document.body;
  let deskReady: () => void;
  const session = createCampaignSessionController({
    storageManager: storage,
    parentEl: parent,
    closeFrontMenu: () => {},
    openCampaignDesk: () => deskReady(),
    setPaused: () => {},
    ...host,
  });
  async function back() {
    const ready = new Promise<void>((resolve) => {
      deskReady = resolve;
    });
    session.returnToCampaignDesk();
    await ready;
    return (await storage.loadCampaignProfiles({ markInterruptedRuns: false })).store;
  }
  function dispose() {
    session.teardown();
    storage.destroy();
    harness.restore();
  }
  return { session, storage, parent, back, dispose };
}

function launchMission(id: CampaignMissionId, isReplay = false) {
  const mission = getCampaignMission(id)!;
  return {
    commandId: mission.commandId,
    kind: 'mission',
    scenarioId: mission.id,
    chapterIndex: mission.index,
    difficulty: 'standard',
    mode: isReplay ? 'replay_mission' : 'start_fresh',
    isReplay,
    activePlans: mission.chapterPlans,
    restrictedComparedToStanding: false,
  } as const;
}

test('Rustborn deploys against Rustborn and carries the first tractor count into chapter nine', async () => {
  const sim: { campaignRuntime?: CampaignScenarioEngine } = {};
  const { session, storage, back, dispose } = sessionFixture({
    getSim: () => sim,
    startCampaignMatch: ({ scenarioDef, aiFaction, enableAI }) => {
      assert.equal(aiFaction, 'rustborn');
      assert.equal(enableAI, false);
      sim.campaignRuntime = new CampaignScenarioEngine(scenarioDef);
      return sim;
    },
  });
  try {
    const prior = recordMissionVictory(createFreshCampaignProfileStore(), {
      missionId: 'rustborn-07',
      allowOutOfOrder: true,
    });
    assert.ok((await storage.saveCampaignProfiles(prior.store)).ok);
    for (const isReplay of [false, true]) {
      await session.launch(launchMission('rustborn-08', isReplay));
      const engine = sim.campaignRuntime!;
      engine.setFlag('rustborn.surviving_tractors', isReplay ? 9 : 2);
      assert.ok(engine.restoreState({ ...engine.getState(), outcome: 'victory' }));
      session.syncFrame(sim, 0);
      const store = await back();
      assert.equal(store.commands.rustborn.localStoryFlags['rustborn.surviving_tractors'], 2);
    }
  } finally {
    dispose();
  }
});

test('a changed chapter keeps the old checkpoint until restart and accepts its new checkpoint', async () => {
  let sim: Simulation;
  const { session, storage, parent, back, dispose } = sessionFixture({
    getSim: () => sim,
    startCampaignMatch: ({ request, scenarioDef, map, seed }) => {
      sim = new Simulation(map as unknown as Simulation['map'], {
        playerFaction: request.commandId,
        seed,
        campaignScenario: scenarioDef,
      });
      return sim;
    },
  });
  const deploy = () => parent.querySelector<HTMLButtonElement>('.chud-btn-deploy')!;
  const resume = (store: ReturnType<typeof createFreshCampaignProfileStore>) =>
    buildCampaignMenuViewModel(store, { selectedCommandId: 'ironbloom' }).selectedCommand.primaryAction.launch;
  try {
    const prior = recordMissionVictory(createFreshCampaignProfileStore(), {
      missionId: 'ironbloom-02',
      allowOutOfOrder: true,
      storyFlags: { 'ironbloom.laundry': true },
    });
    assert.ok((await storage.saveCampaignProfiles(prior.store)).ok);
    await session.launch(launchMission('ironbloom-03'));
    deploy().click();
    const engine = sim!.campaignRuntime!;
    // Simulate a valid save from before chapter-specific encounters.
    const state = engine.getState();
    const flags: Record<string, boolean | string | number> = { ...state.flags, 'old-field': true };
    delete flags['campaign:encounters'];
    assert.ok(engine.restoreState({ ...state, flags }));
    assert.ok(engine.requestCheckpoint('ironbloom-03:old'));
    const saved = await back();
    const legacy = resume(saved);
    assert.equal(legacy.mode, 'resume_checkpoint');
    assert.ok(saved.commands.ironbloom.activeRun?.checkpointBundle);
    await session.launch(legacy);
    assert.equal(sim!.campaignRuntime!.getFlag('old-field'), undefined);
    assert.match(parent.querySelector('.chud-stakes-copy')!.textContent!, /Restarting replaces its checkpoint/);
    assert.equal(deploy().textContent, 'RESTART CHAPTER');
    assert.ok(document.activeElement === parent.querySelector('.chud-briefing-modal')!.querySelector('.chud-btn-desk'));
    const unchanged = await back();
    assert.deepEqual(unchanged.commands.ironbloom, saved.commands.ironbloom);

    await session.launch(legacy);
    deploy().click();
    sim!.campaignRuntime!.setFlag('new-field', true);
    assert.ok(sim!.campaignRuntime!.requestCheckpoint('ironbloom-03:new'));
    const updated = await back();
    assert.equal(updated.commands.ironbloom.activeRun?.checkpoint?.checkpointId, 'ironbloom-03:new');
    assert.deepEqual(updated.commands.ironbloom.completedMissionIds, saved.commands.ironbloom.completedMissionIds);
    assert.deepEqual(updated.commands.ironbloom.localStoryFlags, saved.commands.ironbloom.localStoryFlags);
    await session.launch(resume(updated));
    assert.equal(sim!.campaignRuntime!.getFlag('new-field'), true);
    assert.equal(deploy().textContent, 'DEPLOY');
  } finally {
    dispose();
  }
}, 20000);
