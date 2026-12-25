import { expect, it, vi } from 'vitest';
import { SIM_DT } from '../src/game/config.js';
import { Simulation } from '../src/game/simulation.js';
import { StorageManager } from '../src/game/storageManager.js';
import { createFreshCampaignProfileStore, recordMissionVictory } from '../src/game/campaign/profiles.js';
import { CAMPAIGN_ENDING_ID, makeMissionId, type CampaignMissionIndex } from '../src/game/campaign/types.js';
import { CAMPAIGN_CATALOG } from '../src/game/campaign/catalog.js';
import { createCampaignSessionController } from '../src/ui/campaignSession.js';
import { buildCampaignMenuViewModel } from '../src/ui/frontCampaign.js';
import { installFrontHarness } from './uiBatchHelpers.js';
import { orbitalFrontFor, crossingReport } from '../src/game/campaign/finale/orbitalFront.js';
import { buildPentadSkirmish, ORBITAL_DISTRICTS } from '../src/game/campaign/finale/pentadSkirmish.js';

it('only offers district travel in the five-command offline match, including after a save round trip', () => {
  const orbitalFront = { command: 'glassbone', difficulty: 'hard' } as const;
  for (const id of ORBITAL_DISTRICTS) {
    const opts = { ...buildPentadSkirmish('glassbone', 'hard', id), orbitalFront };
    expect(orbitalFrontFor(JSON.parse(JSON.stringify(opts)))).toEqual(orbitalFront);
    for (const patch of [
      { orbitalFront: undefined },
      { isReplay: true },
      { isNetClient: true },
      { isMultiplayer: true },
      { slots: opts.slots.slice(0, 4) },
      { mapId: 'rustbasin' },
      { gameMode: 'siege_protocol' },
      { localTeam: -1 },
      { playerFaction: 'chitin' },
    ]) {
      expect(orbitalFrontFor({ ...opts, ...patch })).toBeUndefined();
    }
    expect(crossingReport(id, true)).not.toMatch(/undefined/);
    expect(crossingReport(id, false)).not.toEqual(crossingReport(id, true));
  }
});

it('records the actual freight choice and Legend before giving control to a new match', async () => {
  const harness = installFrontHarness({ bodyQuery: true });
  const parent = document.createElement('div');
  document.body.appendChild(parent);
  const storage = new StorageManager({ useWorker: false, indexedDB: null, localStorage: null });
  const commandId = 'rustborn';
  let store = createFreshCampaignProfileStore();
  for (let i = 1; i <= 9; i++) {
    store = recordMissionVictory(store, {
      missionId: makeMissionId(commandId, i as CampaignMissionIndex),
      difficulty: 'hard',
      durationSec: 100,
      timestampIso: '2026-12-10T12:34:00.000Z',
    }).store;
  }
  await storage.saveCampaignProfiles(store);
  let sim: Simulation;
  const started = vi.fn();
  const showDesk = vi.fn();
  const session = createCampaignSessionController({
    storageManager: storage,
    parentEl: parent,
    closeFrontMenu: vi.fn(),
    openCampaignDesk: showDesk,
    setPaused: vi.fn(),
    getSim: () => sim,
    startCampaignMatch(payload) {
      const { map, request, seed, scenarioDef } = payload;
      sim = new Simulation(map as unknown as ConstructorParameters<typeof Simulation>[0], {
        playerFaction: request.commandId,
        aiFaction: payload.aiFaction,
        seed,
        enableAI: false,
        localTeam: 0,
        campaignScenario: scenarioDef,
      });
      return sim;
    },
    startPentadSkirmish(command, difficulty) {
      started(command, difficulty, storage.legends[command]);
    },
  });
  try {
    const action = buildCampaignMenuViewModel(store, { selectedCommandId: commandId }).selectedCommand.primaryAction;
    expect(action.launch.kind).toBe('ending');
    await session.launch({ ...action.launch, difficulty: 'hard', mode: 'resume_interrupted' });
    function click(selector: string) {
      const btn = parent.querySelector<HTMLButtonElement>(selector);
      expect(btn, selector).toBeTruthy();
      btn!.click();
    }
    click('.chud-btn-deploy');
    const runtime = sim!.campaignRuntime!;
    runtime.setFlag('ending:at_white_line', true);
    session.syncFrame(sim!, 0.2);
    click('.chud-finale-btn-dock');
    for (let i = 0; i < 7; i++) click('.cb-btn-skip');
    parent.querySelectorAll<HTMLButtonElement>('.chud-booth-btn-hold')[1].click();
    click('.chud-finale-btn-primary');
    for (let i = 0; i < 5; i++) click('.cb-btn-skip');
    expect(started).not.toHaveBeenCalled();
    click('.chud-finale-btn-primary');
    expect(runtime.getFlag(CAMPAIGN_ENDING_ID + ':docked')).toBe(true);
    for (let i = 0; i < 6; i++) sim!.step(SIM_DT);
    session.syncFrame(sim!, 0.2);
    expect(runtime.getState().outcome).toBe('victory');
    await vi.waitFor(() => expect(started).toHaveBeenCalledTimes(1));
    expect(session.isActive()).toBe(false);
    const completed = (await storage.loadCampaignProfiles()).store;
    const profile = completed.commands[commandId];
    expect(profile.endingCompleted).toBe(true);
    expect(profile.lastFreightCard?.optionId).toBe(CAMPAIGN_CATALOG.ending.roadChoices.rustborn.options[1].id);
    expect(profile.legendMemento).toBeTruthy();
    expect(started).toHaveBeenCalledWith(commandId, 'hard', profile.legendMemento);
    expect(profile.activeRun).toBeNull();
    const replay = buildCampaignMenuViewModel(completed, { selectedCommandId: commandId }).selectedCommand
      .pentadLaunch!;
    await session.launch({ ...replay, difficulty: 'gentle' });
    expect(started).toHaveBeenLastCalledWith(commandId, 'gentle', profile.legendMemento);
    expect((await storage.loadCampaignProfiles()).store.commands[commandId].lastFreightCard).toEqual(
      profile.lastFreightCard
    );
    await session.launch({ ...replay, commandId: 'aurelia' });
    expect(started).toHaveBeenCalledTimes(2);
    expect(showDesk).toHaveBeenCalledWith('aurelia');
  } finally {
    session.teardown();
    harness.restore();
  }
});

it('waits for the campaign models before starting a match, and returns to the desk without them', async () => {
  const harness = installFrontHarness({ bodyQuery: true });
  const storage = new StorageManager({ useWorker: false, indexedDB: null, localStorage: null });
  const store = createFreshCampaignProfileStore();
  const { launch } = buildCampaignMenuViewModel(store, { selectedCommandId: 'ironbloom' }).selectedCommand
    .primaryAction;
  const fetched = Promise.withResolvers<void>();
  const loadCampaignModels = vi.fn(() => fetched.promise);
  const startCampaignMatch = vi.fn(() => null);
  const openCampaignDesk = vi.fn();
  const closeFrontMenu = vi.fn();
  const session = createCampaignSessionController({
    storageManager: storage,
    closeFrontMenu,
    openCampaignDesk,
    setPaused: vi.fn(),
    getSim: () => null,
    loadCampaignModels,
    startCampaignMatch,
  });
  try {
    const started = session.launch({ ...launch, difficulty: 'hard' });
    await vi.waitFor(() => expect(loadCampaignModels).toHaveBeenCalledOnce());
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(startCampaignMatch).not.toHaveBeenCalled();
    fetched.resolve();
    await started;
    expect(startCampaignMatch).toHaveBeenCalledOnce();
    expect(openCampaignDesk).not.toHaveBeenCalled();

    closeFrontMenu.mockClear();
    loadCampaignModels.mockRejectedValueOnce(new Error('offline'));
    await session.launch({ ...launch, difficulty: 'hard' });
    expect(startCampaignMatch).toHaveBeenCalledOnce();
    expect(closeFrontMenu).not.toHaveBeenCalled();
    expect(openCampaignDesk).toHaveBeenCalledExactlyOnceWith('ironbloom');
    expect(session.isActive()).toBe(false);
  } finally {
    session.teardown();
    harness.restore();
  }
});
