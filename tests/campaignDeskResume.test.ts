import { expect, it } from 'vitest';
import { SIM_DT } from '../src/game/config.js';
import { Simulation } from '../src/game/simulation.js';
import { StorageManager } from '../src/game/storageManager.js';
import { createCampaignSessionController } from '../src/ui/campaignSession.js';
import { buildCampaignMenuViewModel } from '../src/ui/frontCampaign.js';
import { installFrontHarness } from './uiBatchHelpers.js';

it('resumes the first bus with live units, difficulty and knowledge after an immediate return to the desk', async () => {
  const harness = installFrontHarness({ bodyQuery: true });
  const storage = new StorageManager({ useWorker: false, indexedDB: null, localStorage: null });
  const parent = document.createElement('div');
  document.body.appendChild(parent);
  let sim: Simulation;
  let may: { x: number; z: number };
  let markReady!: () => void;
  const ready = new Promise<void>((resolve) => {
    markReady = resolve;
  });
  const session = createCampaignSessionController({
    storageManager: storage,
    parentEl: parent,
    closeFrontMenu: () => {},
    openCampaignDesk: markReady,
    setPaused: () => {},
    getSim: () => sim,
    startCampaignMatch: ({ map, scenarioDef, request, seed }) => {
      may = map.campaign.cells.B3.worldCenter;
      sim = new Simulation(map as unknown as ConstructorParameters<typeof Simulation>[0], {
        seed,
        playerFaction: request.commandId,
        aiFaction: 'aurelia',
        localTeam: 0,
        enableAI: false,
        campaignScenario: scenarioDef,
      });
      return sim;
    },
  });
  const desk = async () =>
    buildCampaignMenuViewModel((await storage.loadCampaignProfiles()).store, { selectedCommandId: 'ironbloom' })
      .selectedCommand.primaryAction;
  try {
    const initial = await desk();
    await session.launch({ ...initial.launch, mode: 'resume_interrupted', difficulty: 'hard' });
    const deploy = () => parent.querySelector<HTMLButtonElement>('.chud-btn-deploy')!.click();
    deploy();
    for (let i = 0; i < 6; i++) sim!.step(SIM_DT);
    expect(sim!.campaignRuntime!.difficulty).toBe('hard');
    expect(sim!.campaignRuntime!.getState().checkpoints).toHaveLength(0);
    const runner = sim!.units.find((u) => u.team === 0)!;
    runner.x = may!.x;
    runner.z = may!.z;
    sim!.step(SIM_DT);
    const busId = sim!.campaignRuntime!.getState().flags['ib01:may_bus_unit_id'];
    expect(Number(busId)).toBeGreaterThan(0);
    const tick = sim!.tick;
    session.returnToCampaignDesk();
    await ready;
    const resumed = await desk();
    expect(resumed.launch.mode).toBe('resume_checkpoint');
    await session.launch(resumed.launch);
    expect(sim!.tick).toBe(tick);
    expect(sim!.campaignRuntime!.getState().flags['ib01:may_found']).toBe(true);
    expect(sim!.campaignRuntime!.getState().flags['ib01:brother_found']).toBe(false);
    expect(sim!.units.some((u) => u.id === busId)).toBe(true);
    expect(sim!.campaignRuntime!.difficulty).toBe('hard');
    expect(parent.querySelector('.chud-replay')).toBeNull();
    deploy();
    sim!.step(SIM_DT);
    expect(sim!.campaignRuntime!.getState().outcome).toBe('running');
    // A living bus cannot replace the lost search party.
    for (const u of sim!.units)
      if (u.team === 0 && u.id !== busId) {
        u.hp = 0;
        u.dead = true;
      }
    for (let i = 0; i < 15; i++) sim!.step(SIM_DT);
    expect(sim!.campaignRuntime!.getState().outcome).toBe('defeat');
    session.syncFrame(sim!, SIM_DT);
    parent.querySelector<HTMLButtonElement>('.chud-btn-checkpoint')!.click();
    expect(sim!.campaignRuntime!.getState().outcome).toBe('running');
    expect(sim!.units.some((u) => u.id === runner.id && u.hp > 0)).toBe(true);
  } finally {
    session.teardown();
    storage.destroy();
    harness.restore();
  }
}, 20000);
