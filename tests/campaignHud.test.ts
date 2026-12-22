import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { CampaignBroadcastPlayer } from '../src/game/campaign/broadcasts/index.js';
import { CAMPAIGN_CATALOG, getCampaignMission } from '../src/game/campaign/catalog.js';
import { getAllHomeOutingSpecs, getHomeOutingSpec } from '../src/game/campaign/homes/index.js';
import {
  buildLiveCampaignScenarioDef,
  buildLiveHomeVisitScenarioDef,
  objectiveDoneFlag,
  objectiveCoordVisitedFlag,
} from '../src/game/campaign/runtime/liveMissionBuilder.js';
import { sideJobStory } from '../src/game/campaign/runtime/sideJobStories.js';
import { buildChapterRosterHudView, resolveCampaignChapterRoster } from '../src/game/campaign/chapterRoster.js';
import {
  createCampaignKnowledgeViewer,
  projectCampaignCaptionObservation,
  projectCampaignHudObservation,
  type CampaignKnowledgeSimLike,
  type CampaignKnowledgeWorld,
} from '../src/game/campaign/knowledgeGate.js';
import {
  CampaignScenarioEngine,
  createRuntimeScenarioFromMission,
} from '../src/game/campaign/runtime/scenarioEngine.js';
import {
  buildCampaignHudViewModel,
  createCampaignHudController,
  resolveNextChapterEarnedPlans,
  type CampaignHudController,
} from '../src/ui/campaignHud.js';
import { homeChoiceSummary } from '../src/ui/campaignHomeStories.js';
import { installFrontHarness } from './uiBatchHelpers.js';

const ROOT = resolve(import.meta.dirname, '..');

interface NodeLike {
  textContent?: string | null;
  hidden?: boolean | 'until-found';
  children?: ArrayLike<NodeLike>;
}

function collectVisibleText(node: NodeLike): string {
  if (node.hidden) return '';
  const parts: string[] = [];
  if (node.textContent) parts.push(node.textContent);
  if (node.children) {
    for (let i = 0; i < node.children.length; i++) {
      const childText = collectVisibleText(node.children[i]);
      if (childText) parts.push(childText);
    }
  }
  return parts.join(' ');
}

function collectAllText(node: NodeLike): string {
  const parts: string[] = [];
  if (node.textContent) parts.push(node.textContent);
  if (node.children) {
    for (let i = 0; i < node.children.length; i++) {
      const childText = collectAllText(node.children[i]);
      if (childText) parts.push(childText);
    }
  }
  return parts.join(' ');
}

function makeIronbloomMission1Engine(): {
  mission: NonNullable<ReturnType<typeof getCampaignMission>>;
  engine: CampaignScenarioEngine;
  sideJobId: string;
  rewardId: string;
  checkpointId: string;
} {
  const mission = getCampaignMission('ironbloom-01')!;
  const findObjId = mission.objectives[0].id;
  const clearObjId = mission.objectives[1].id;
  const returnObjId = mission.objectives[2].id;
  const sideJobId = mission.sideJob!.id;
  const rewardId = mission.sideJob!.rewardId;
  const checkpointId = mission.retry.checkpoints[0].id;

  const def = createRuntimeScenarioFromMission(mission, {
    discoveries: [
      {
        id: 'disc-may-bus',
        coord: 'B3',
        title: "May's lay-by",
        summary: 'May holds the first shift bus behind the split hopper.',
        requestCheckpointId: checkpointId,
      },
      {
        id: 'disc-brother-pit',
        coord: 'D4',
        title: "Brother's pit",
        summary: 'Brother is pinned by the scrap gang beside the mold carts.',
      },
    ],
    holds: [
      {
        id: 'hold-gate-47',
        label: 'Gate 47 Crossing',
        coord: 'B1',
        durationSec: 10,
        onContested: 'decay',
        onVacated: 'pause',
      },
    ],
    timers: [
      {
        id: 'timer-shift-whistle',
        label: 'Gate 47 Shift Whistle',
        durationSec: 90,
        warningThresholdsSec: [45, 15],
        defeatOnExpire: true,
        expireDefeatReason: 'Gate 47 closed before both shift buses crossed.',
        coord: 'B1',
      },
    ],
    sideJobs: [
      {
        spec: mission.sideJob!,
        targetProgress: 2,
        parcelId: 'steel-dinner-tins',
        reward: {
          id: rewardId,
          summary: mission.sideJob!.rewardSummary,
          credits: 400,
          alloy: 120,
          sideJobId,
        },
        allowReacceptAfterAbandon: true,
      },
    ],
    objectiveOverrides: {
      [findObjId]: {
        target: 2,
        counterKey: 'buses_found',
        completeWhen: { kind: 'counter_at_least', counter: 'buses_found', min: 2 },
      },
      [clearObjId]: {
        completeWhen: { kind: 'flag_equals', flag: 'pit_cleared', value: true },
      },
      [returnObjId]: {
        completeWhen: { kind: 'flag_equals', flag: 'buses_returned', value: true },
      },
    },
    extraObjectives: [
      {
        id: 'hidden-secret-ledger',
        title: 'Secret Foreman Ledger',
        priority: 'hidden',
        kind: 'reach',
        targetCoords: ['E5'],
      },
    ],
  });
  return {
    mission,
    engine: new CampaignScenarioEngine(def, { seed: 77, difficulty: 'standard' }),
    sideJobId,
    rewardId,
    checkpointId,
  };
}

function makeFogSimAndWorld(opts: {
  courierX: number;
  courierZ: number;
  courierCoord?: 'A1' | 'B3' | 'E5';
  courierVisible?: boolean;
  scanActive?: boolean;
  witnessPresent?: boolean;
  courierNote?: string;
  courierSpeech?: string;
}): { sim: CampaignKnowledgeSimLike; world: CampaignKnowledgeWorld } {
  const isVisibleAt = (wx: number, wz: number): boolean => {
    // Allied starting street near (10, 10) is always in live sight.
    if (Math.hypot(wx - 10, wz - 10) <= 20) return true;
    if (opts.courierVisible && Math.hypot(wx - opts.courierX, wz - opts.courierZ) <= 8) return true;
    return false;
  };

  const sim: CampaignKnowledgeSimLike = {
    tick: 120,
    time: 6.0,
    localTeam: 0,
    playerTeam: 0,
    tileSize: 2,
    fog: { isWorldVisible: isVisibleAt },
    units: opts.witnessPresent
      ? [{ id: 101, type: 'scout', team: 0, x: opts.courierX - 2, z: opts.courierZ - 2, hp: 100, sight: 12 }]
      : [{ id: 101, type: 'scout', team: 0, x: 10, z: 10, hp: 100, sight: 12 }],
    buildings: [],
    reconZones: opts.scanActive
      ? [{ id: 'scan-1', team: 0, x: opts.courierX, z: opts.courierZ, radius: 14, life: 5, canExposePatrol: true }]
      : [],
  };

  const world: CampaignKnowledgeWorld = {
    scenarioId: 'ironbloom-01',
    clues: [
      {
        id: 'clue-visible-sign',
        kind: 'note',
        coord: 'B1',
        x: 12,
        z: 10,
        shapeLabel: 'Gate Notice',
        scanCanRevealShape: true,
        witnessedTitle: 'Gate 47 Chalk Roster',
        witnessedSummary: 'Shift two left six minutes early.',
        noteText: 'Check lay-by before pit.',
        witnessRequirement: { requiresCurrentSight: true, maxDistance: 20 },
      },
      {
        id: 'clue-hidden-courier-papers',
        kind: 'passenger',
        coord: opts.courierCoord ?? 'E5',
        x: opts.courierX,
        z: opts.courierZ,
        moving: true,
        shapeLabel: 'Armored Van',
        scanCanRevealShape: true,
        witnessedTitle: 'Courier Dispatch Bag',
        witnessedSummary: 'Sealed docket carried by Dr. Veyra.',
        passengerIdentity: 'Dr. Veyra',
        noteText: opts.courierNote ?? 'Cipher Key 99',
        parcelSummary: 'Sealed Vial',
        witnessRequirement: { requiresCurrentSight: true, maxDistance: 10 },
      },
    ],
    contacts: [
      {
        id: 'moving-courier',
        entityId: 505,
        callsign: 'Shadow Courier 7',
        shapeLabel: 'Armored Van',
        team: 1,
        coord: opts.courierCoord ?? 'E5',
        x: opts.courierX,
        z: opts.courierZ,
        alive: true,
        moving: true,
        scanCanRevealShape: true,
        scanExposesPatrol: true,
        passengerIdentity: 'Dr. Veyra',
        noteText: opts.courierNote ?? 'Cipher Key 99',
        parcelSummary: 'Sealed Vial',
        witnessRequirement: { requiresCurrentSight: true, maxDistance: 10 },
      },
    ],
    structures: [
      {
        id: 'struct-gate-house',
        label: 'Gate 47 House',
        coord: 'B1',
        x: 10,
        z: 10,
        ownerTeam: 0,
        status: 'intact',
      },
    ],
    bridges: [],
    publicDispatches: [
      {
        id: 'disp-foundry-bell',
        channel: 'Public Frequency',
        scope: 'district',
        issuedAtTick: 60,
        issuedAtSimSec: 3,
        headline: 'Triad whistle delayed six minutes',
        verbatimText: 'All shifts hold at Gate 47 until the hopper clears.',
        soundDescription: 'Two low brass whistle notes echoing across steel yard',
        districtArea: 'Triad Foundry',
      },
    ],
    sensoryCues: [
      {
        id: 'cue-visible-whistle',
        channel: 'local_audio',
        emittedAtTick: 100,
        emittedAtSimSec: 5,
        x: 10,
        z: 10,
        coord: 'B1',
        speaker: 'Gate Keeper',
        verbatimText: 'Gate 47 winch is holding.',
        soundDescription: 'Heavy chain winch clanking over steel deck',
      },
      {
        id: 'cue-phone-stale',
        channel: 'phone_call',
        emittedAtTick: 40,
        emittedAtSimSec: 2,
        speaker: 'Bus Dispatcher',
        verbatimText: 'May was expected by the south wall.',
        soundDescription: 'Crackling public handset line',
        phoneReportId: 'rumor-old-bus',
      },
      {
        id: 'cue-hidden-courier-motor',
        channel: 'local_audio',
        emittedAtTick: 115,
        emittedAtSimSec: 5.75,
        x: opts.courierX,
        z: opts.courierZ,
        coord: opts.courierCoord ?? 'E5',
        sourceEntityId: 'moving-courier',
        sourceTeam: 1,
        speaker: 'Shadow Driver',
        verbatimText: opts.courierSpeech ?? 'Keep radio silent near sector E5.',
        soundDescription: 'Hidden twin-turbo idle in fog',
      },
    ],
    teamLedgers: {
      0: {
        team: 0,
        rememberedStructures: {
          'struct-old-wash': {
            id: 'struct-old-wash',
            label: 'Old Bus Wash',
            coord: 'E2',
            x: 150,
            z: 40,
            ownerTeam: 0,
            status: 'shutter_closed',
            observedAtTick: 10,
            observedAtSimSec: 0.5,
          },
        },
        rememberedBridges: {},
        witnessedClues: {},
        knownRumors: [
          {
            id: 'rumor-old-bus',
            kind: 'phone_report',
            label: "May's Bus Report",
            coord: 'B3',
            source: 'Bus Dispatcher',
            reportedAtTick: 40,
            reportedAtSimSec: 2,
            claim: 'Last spotted near the split hopper.',
            stale: true,
          },
        ],
        receivedPhoneCallIds: ['cue-phone-stale'],
      },
    },
  };

  return { sim, world };
}

test('pre-play briefing shows stakes, named irreversible losses, surveyed addresses, and freezes scenario clock until Deploy', () => {
  const harness = installFrontHarness({ bodyQuery: true });
  let hud: CampaignHudController | null = null;
  try {
    const { mission, engine } = makeIronbloomMission1Engine();
    engine.startTimer('timer-shift-whistle');
    const roster = resolveCampaignChapterRoster('ironbloom', 1);
    const rosterView = buildChapterRosterHudView(roster);
    let deployedCount = 0;

    hud = createCampaignHudController({
      engine,
      mission,
      parentEl: harness.body as unknown as HTMLElement,
      rosterView,
      irreversibleLosses: [
        {
          id: 'person-brother',
          kind: 'person',
          name: 'Brother (Shift Bus Two)',
          detail: 'Losing both shift crews ends the roll call.',
          coord: 'D4',
        },
      ],
      startInBriefing: true,
      onDeploy: () => {
        deployedCount += 1;
      },
    });

    assert.equal(hud.surface, 'briefing');
    assert.equal(hud.briefingBackdrop.hidden, false);
    assert.equal(hud.liveRail.hidden, true);
    assert.equal(engine.briefingPaused, true, 'Opening briefing must pause scenario clock');

    // Advance engine while briefing is open -> scene clock and active timer must NOT advance!
    const sceneBefore = engine.sceneClockSec;
    const remBefore = engine.serializeState().timers['timer-shift-whistle']?.remainingMs;
    for (let i = 0; i < 40; i++) engine.step();
    assert.equal(engine.sceneClockSec, sceneBefore, 'Briefing pause must freeze sceneClockSec');
    assert.equal(engine.serializeState().timers['timer-shift-whistle']?.remainingMs, remBefore);

    // Verify briefing renders order, stakes, named irreversible losses, and ONLY surveyed addresses
    const briefText = collectVisibleText(hud.briefingModal as unknown as NodeLike);
    assert.ok(briefText.includes('Six minutes past'));
    assert.ok(briefText.includes('PROTECT THE CONVOY'));
    assert.doesNotMatch(briefText, /IRREVERSIBLE|This choice is final/);
    assert.match(briefText, /Left-click one unit or drag a box.*Right-click/);
    assert.ok(briefText.includes('Brother (Shift Bus Two)'));
    assert.ok(briefText.includes('Gate 47 Shift Whistle'));
    assert.ok(briefText.includes('Keep at least one search vehicle'));
    assert.ok(briefText.includes('Losing either bus ends the mission.'));
    assert.ok(briefText.includes("May's lay-by"));
    assert.ok(briefText.includes('Gate 47'));
    assert.ok(briefText.includes('DETACHMENT'));
    // Must NEVER leak hidden objective or unsurveyed full street grid entries like 'Soup kitchen' or 'Clock tower'!
    assert.equal(briefText.includes('Secret Foreman Ledger'), false);
    assert.equal(briefText.includes('Clock tower'), false);
    assert.equal(briefText.includes('Soup kitchen'), false);

    assert.equal(hud.briefingModal.querySelector('.chud-intel'), null);
    const map = hud.briefingModal.querySelector<HTMLElement>('#plan-map')!;
    assert.ok(map.hidden);
    hud.briefingModal.querySelector<HTMLButtonElement>('.plan-link')!.click();
    assert.equal(map.hidden, false);
    const pins = Array.from(map.querySelectorAll<HTMLElement>('.plan-pin'));
    assert.deepEqual(pins.map((b) => b.textContent).sort(), ['B1', 'B3', 'D4', 'E2']);
    assert.equal(pins.find((b) => b.getAttribute('aria-pressed') === 'true')?.textContent, 'B3');
    assert.ok(!collectVisibleText(map as unknown as NodeLike).includes('Soup kitchen'));
    hud.briefingModal.querySelector<HTMLButtonElement>('#plan-tab-mission')!.click();
    assert.ok(map.hidden);

    // Deploy resumes engine clock and switches cleanly to concise live HUD
    hud.btnDeploy.click();
    assert.equal(deployedCount, 1);
    assert.equal(hud.surface, 'live');
    assert.equal(hud.briefingBackdrop.hidden, true);
    assert.equal(hud.liveRail.hidden, false);
    assert.equal(engine.briefingPaused, false, 'Deploy must unpause scenario clock');

    for (let i = 0; i < 20; i++) engine.step();
    assert.ok(engine.sceneClockSec > sceneBefore, 'Scene clock must resume advancing after Deploy');
    assert.ok((engine.serializeState().timers['timer-shift-whistle']?.remainingMs ?? 0) < (remBefore ?? 0));
  } finally {
    hud?.dispose();
    harness.restore();
  }
});

test('concise live HUD shows status, counts, clocks, holds, and delivery markers with ZERO instructional copy or jargon', () => {
  const harness = installFrontHarness({ bodyQuery: true });
  let hud: CampaignHudController | null = null;
  try {
    const { mission, engine, sideJobId } = makeIronbloomMission1Engine();
    engine.setCounter('buses_found', 1);
    engine.startTimer('timer-shift-whistle');
    engine.setHoldPresence('hold-gate-47', 2, 0);
    engine.acceptSideJob(sideJobId, 12);
    engine.recordDiscovery('disc-may-bus', { witnessUnitId: 12, witnessLabel: 'Striker 1' });
    // Advance 5 seconds so hold reaches ~50% and timer drops to 01:25
    for (let i = 0; i < 100; i++) engine.step();
    // Contest hold briefly to verify non-color CONTESTED badge
    engine.setHoldPresence('hold-gate-47', 1, 1);
    engine.step();

    const { sim, world } = makeFogSimAndWorld({ courierX: 170, courierZ: 170 });
    const viewer = createCampaignKnowledgeViewer({ viewerTeam: 0 });
    const hudObs = projectCampaignHudObservation(sim, world, viewer);
    const capObs = projectCampaignCaptionObservation(sim, world, viewer);

    hud = createCampaignHudController({
      engine,
      mission,
      parentEl: harness.body as unknown as HTMLElement,
      hudObservation: hudObs,
      captionObservation: capObs,
      rosterView: buildChapterRosterHudView(resolveCampaignChapterRoster('ironbloom', 1)),
      startInBriefing: false,
    });

    const liveText = collectVisibleText(hud.liveRail as unknown as NodeLike);
    assert.ok(liveText.includes('ACTIVE'));
    assert.ok(liveText.includes('1/2'), 'Live HUD must show concise numeric objective progress');
    assert.ok(/\d{2}:\d{2}/.test(liveText), 'Live HUD must show formatted countdown clock');
    assert.ok(liveText.includes('CONTESTED'), 'Live HUD must show explicit hold status text');
    assert.ok(
      liveText.includes('PARCEL') && liveText.includes('Steel Dinner Tins'),
      'Live HUD must show delivery/parcel marker'
    );
    assert.ok(liveText.includes('SIDE LIVE') && liveText.includes('ABANDON'));
    assert.ok(liveText.includes('2 FIELD REPORTS'), 'Public dispatches are not discoveries');
    hud.liveRail.querySelector<HTMLButtonElement>('.field-reports-link')!.click();
    const reports = collectVisibleText(hud.bookDrawer as unknown as NodeLike);
    assert.match(reports, /Reported by Striker 1/);
    assert.doesNotMatch(reports, /WITNESSED|IRREVERSIBLE/);
    hud.closeBriefingBook();
    assert.equal(liveText.includes('/2') && liveText.includes('LOGGED /'), false);
    assert.ok(liveText.includes('DEADLINE'), 'A timer that ends the mission must be identified');

    // Strictly ZERO instructional copy and ZERO build/transport jargon on direct-DOM live HUD!
    const combinedLiveSurface = `${liveText} ${collectVisibleText(hud.captionStrip as unknown as NodeLike)}`;
    assert.equal(
      /\b(click here|press |tip:|hint:|tutorial|use this|you can |remember to |how to |try to )\b/i.test(
        combinedLiveSurface
      ),
      false,
      `Live HUD leaked instructional copy: ${combinedLiveSurface}`
    );
    assert.equal(
      /\b(websocket|webrtc|schemaversion|localstorage|simtick|json|ready)\b/i.test(combinedLiveSurface),
      false,
      `Live HUD leaked forbidden technical/READY jargon: ${combinedLiveSurface}`
    );
    // Chapter 1 detachment-only: zero future chapter plan names!
    for (const forbiddenFuture of ['Hellfire', 'Railgun', 'Superweapon', 'Tech Lab', 'Artillery', 'Dropship']) {
      assert.equal(combinedLiveSurface.includes(forbiddenFuture), false);
    }

    // Verify every rendered badge pairs a geometric glyph + explicit text label + data-shape
    const badges = hud.root.querySelectorAll('.chud-badge');
    assert.ok(badges.length >= 6, 'Expected multiple accessible status badges');
    for (const badge of badges) {
      const glyph = badge.querySelector('.chud-glyph');
      const label = badge.querySelector('.chud-badge-label');
      assert.ok(glyph && glyph.textContent.trim().length > 0, 'Every badge must include a non-color geometric glyph');
      assert.equal(glyph.getAttribute('aria-hidden'), 'true');
      assert.ok(label && label.textContent.trim().length > 0, 'Every badge must include an explicit text label');
      assert.ok(badge.getAttribute('data-shape'), 'Every badge must carry a distinct data-shape attribute');
    }
  } finally {
    hud?.dispose();
    harness.restore();
  }
});

test('skipped opening film or broadcast leaves identical mandatory orders, stakes, addresses, and clues in the briefing book (#343)', () => {
  const harness = installFrontHarness({ bodyQuery: true });
  let hudSkipped: CampaignHudController | null = null;
  try {
    const { mission, engine: engSkip } = makeIronbloomMission1Engine();
    const { engine: engWatch } = makeIronbloomMission1Engine();

    const skipPlayer = new CampaignBroadcastPlayer({ defaultCommandId: 'ironbloom', scenarioHost: engSkip });
    skipPlayer.play('opening-film', { commandId: 'ironbloom' });
    skipPlayer.skip();
    skipPlayer.play('broadcast-1-missing-note', { commandId: 'ironbloom' });
    skipPlayer.skip();

    const watchPlayer = new CampaignBroadcastPlayer({ defaultCommandId: 'ironbloom', scenarioHost: engWatch });
    const fullFilm = watchPlayer.play('opening-film', { commandId: 'ironbloom' });
    watchPlayer.advance(fullFilm.totalDurationMs);
    const fullScript = watchPlayer.play('broadcast-1-missing-note', { commandId: 'ironbloom' });
    watchPlayer.advance(fullScript.totalDurationMs);

    const vmSkip = buildCampaignHudViewModel({
      engine: engSkip,
      mission,
      broadcastBriefings: skipPlayer.getBriefingBook(),
      briefingBookOpen: true,
    });
    const vmWatch = buildCampaignHudViewModel({
      engine: engWatch,
      mission,
      broadcastBriefings: watchPlayer.getBriefingBook(),
      briefingBookOpen: true,
    });

    assert.equal(vmSkip.briefing.broadcastRecords.length, 2);
    assert.deepEqual(vmSkip.briefing.broadcastRecords, vmWatch.briefing.broadcastRecords);
    assert.deepEqual(vmSkip.briefing.knownAddresses, vmWatch.briefing.knownAddresses);

    hudSkipped = createCampaignHudController({
      engine: engSkip,
      mission,
      parentEl: harness.body as unknown as HTMLElement,
      broadcastPlayer: skipPlayer,
      startInBriefing: true,
    });
    assert.equal(
      hudSkipped.root.style.getPropertyValue('--district-art'),
      'url("./assets/campaign/gallery/ironbloom-menu.webp")'
    );
    const episodes = hudSkipped.briefingModal.querySelectorAll('.plan-episode-btn');
    assert.deepEqual(
      [...episodes].map((episode) => episode.querySelector('img')?.src),
      vmSkip.briefing.broadcastRecords.map((record) => './assets/campaign/gallery/' + record.broadcastId + '.webp')
    );
    hudSkipped.deploy();
    hudSkipped.openBriefingBook('orders');

    const bookOrdersText = collectVisibleText(hudSkipped.bookDrawer as unknown as NodeLike);
    assert.ok(bookOrdersText.includes('Number Nine'), 'Skipped opening film must stay in briefing book');
    assert.ok(bookOrdersText.includes('The Missing Note'), 'Skipped broadcast title must stay in briefing book');
    assert.doesNotMatch(bookOrdersText, /IRREVERSIBLE|This choice is final/);
    assert.match(bookOrdersText, /Current order/);
    for (const record of vmSkip.briefing.broadcastRecords) {
      assert.ok(bookOrdersText.includes(record.order));
      assert.ok(bookOrdersText.includes(record.stakes));
    }
    assert.ok(bookOrdersText.includes('Bell'), 'Skipped broadcast mandatory clue must stay in briefing book');

    hudSkipped.selectBookTab('discoveries');
    const bookAddrText = collectVisibleText(hudSkipped.bookDrawer as unknown as NodeLike);
    assert.ok(bookAddrText.includes('Pentad Concourse'), 'Skipped broadcast known address must stay in briefing book');
  } finally {
    hudSkipped?.dispose();
    harness.restore();
  }
});

test('each civilian request names its route and offers only the benefit of that chapter', () => {
  for (const { missions } of Object.values(CAMPAIGN_CATALOG.commands)) {
    for (const mission of missions) {
      const engine = new CampaignScenarioEngine(buildLiveCampaignScenarioDef(mission), { seed: 35 });
      const sj = buildCampaignHudViewModel({ engine }).live.sideJob!;
      const story = sideJobStory(mission.id, engine.getState().flags)!;
      assert.ok(story?.request, mission.id);
      assert.equal(sj.report.line, story.request);
      assert.equal(sj.report.speaker, story.speaker);
      assert.equal(sj.report.payoff, story.reward);
      assert.deepEqual(
        sj.report.sites.map((s) => s.name),
        [mission.map.grid[mission.sideJob!.acceptCoord], mission.map.grid[mission.sideJob!.returnCoord!]]
      );
      engine.acceptSideJob(sj.id, 12);
      engine.progressSideJob(sj.id, 'accepted', 'Collected', 1);
      const active = buildCampaignHudViewModel({ engine }).live;
      assert.equal(
        active.deliveryMarkers.some((m) => m.label.toLowerCase().includes('parcel:')),
        false
      );
      engine.progressSideJob(sj.id, 'returned', 'Delivered', 1);
      const duplicate = buildCampaignHudViewModel({ engine }).live.sideJob!.report;
      assert.equal(duplicate.payoff, null);
      assert.equal(duplicate.scout, undefined);
      engine.setFlag('side:paid-now', true);
      const complete = buildCampaignHudViewModel({ engine }).live.sideJob!.report;
      const result = sideJobStory(mission.id, engine.getState().flags)!;
      assert.equal(complete.line, result.thanks);
      assert.equal(
        complete.payoff,
        result.grant.scout ? 'Scouted · ' + mission.map.grid[result.grant.scout] : result.reward
      );
      assert.equal(complete.scout, result.grant.scout);
    }
  }
});

function jobHud(
  harness: ReturnType<typeof installFrontHarness>,
  mission: NonNullable<ReturnType<typeof getCampaignMission>>,
  engine: CampaignScenarioEngine
) {
  const stops: string[] = [];
  const hud = createCampaignHudController({
    engine,
    mission,
    startInBriefing: false,
    parentEl: harness.body as unknown as HTMLElement,
    onFocusLocation: (coord) => stops.push(coord),
  });
  return { hud, stops };
}

test('the crew can locate a civilian request from the rail or log and see the missed outcome without collecting it', () => {
  const harness = installFrontHarness({ bodyQuery: true });
  const { mission, engine } = makeIronbloomMission1Engine();
  const { hud, stops } = jobHud(harness, mission, engine);
  try {
    const story = sideJobStory(mission.id, engine.getState().flags)!;
    const rail = hud.liveRail.querySelector<HTMLElement>('.chud-sidejob-bar')!;
    const request = collectVisibleText(rail);
    assert.ok(request.includes(story.speaker) && request.includes(story.request));
    assert.match(request, /Soup kitchen.*Clothing line/);
    assert.ok(request.includes(story.reward));
    assert.doesNotMatch(request, /Map |B5|B4/);
    rail.querySelector<HTMLButtonElement>('.job-place')!.click();
    hud.openBriefingBook('orders');
    const log = hud.bookDrawer.querySelector<HTMLElement>('.field-sidejob')!;
    assert.ok(collectVisibleText(log).includes(story.request));
    log.querySelectorAll<HTMLButtonElement>('.job-place')[1].click();
    assert.deepEqual(stops, ['B5', 'B4']);
    assert.equal(hud.briefingBookOpen, false);
    engine.setCounter('buses_found', 2);
    engine.setFlag('pit_cleared', true);
    engine.setFlag('buses_returned', true);
    engine.step();
    const report = collectVisibleText(hud.debriefModal);
    assert.ok(report.includes(story.missed));
    assert.equal(hud.debriefModal.querySelector('.job-payoff'), null);
  } finally {
    hud.dispose();
    harness.restore();
  }
});

test('a scout’s report links to the newly revealed site only after the crew has earned the favor', () => {
  const harness = installFrontHarness({ bodyQuery: true });
  const mission = getCampaignMission('ironbloom-08')!;
  const engine = new CampaignScenarioEngine(buildLiveCampaignScenarioDef(mission), { seed: 8 });
  const { hud, stops } = jobHud(harness, mission, engine);
  try {
    const job = mission.sideJob!;
    const rail = hud.liveRail.querySelector<HTMLElement>('.chud-sidejob-bar')!;
    assert.doesNotMatch(collectVisibleText(rail), /Old cab/);
    engine.acceptSideJob(job.id, 12);
    engine.progressSideJob(job.id, 'track', 'Test track', 2);
    engine.setFlag('side:paid-now', true);
    hud.sync();
    const scout = rail.querySelector<HTMLButtonElement>('.job-payoff')!;
    assert.equal(scout.textContent, 'Scouted · Old cab');
    scout.click();
    assert.deepEqual(stops, ['E2']);
    for (const order of mission.objectives) engine.setFlag(objectiveDoneFlag(order.id), true);
    engine.step();
    const report = collectVisibleText(hud.debriefModal);
    assert.ok(report.includes(sideJobStory(mission.id, engine.getState().flags)!.thanks));
    assert.match(report, /Scouted · Old cab/);
  } finally {
    hud.dispose();
    harness.restore();
  }
});

test('Rill’s detour is offered only while the notched bottle is still missing', () => {
  const mission = getCampaignMission('glassbone-02')!;
  const engine = new CampaignScenarioEngine(buildLiveCampaignScenarioDef(mission), { seed: 35 });
  const names = () => buildCampaignHudViewModel({ engine }).live.sideJob!.report.sites.map((s) => s.name);
  engine.acceptSideJob(mission.sideJob!.id, 12);
  assert.deepEqual(names(), ['Wing rack', 'Blue Dose']);
  engine.setFlag('gb02:key', true);
  assert.deepEqual(names(), ['Blue Dose']);
  for (const released of [true, false]) {
    const run = new CampaignScenarioEngine(buildLiveCampaignScenarioDef(mission), { seed: 35 });
    run.acceptSideJob(mission.sideJob!.id, 12);
    run.setFlag('gb02:key', released);
    run.setFlag('glassbone.m2.rill_released', released);
    run.setFlag('side:paid-now', true);
    run.progressSideJob(mission.sideJob!.id, 'shop', 'Blue Dose', 2);
    const report = buildCampaignHudViewModel({ engine: run }).live.sideJob!.report;
    assert.match(report.line, released ? /kept his voice/ : /silence/);
    assert.equal(report.payoff, released ? 'Rill keeps his voice' : '+500 Vitrix');
    assert.equal(
      report.sites.some((site) => site.name === 'Wing rack'),
      released
    );
  }
});

test('the live order and log follow the current stage even when only one marked site remains', () => {
  const harness = installFrontHarness({ bodyQuery: true });
  const { mission, engine } = makeIronbloomMission1Engine();
  const hud = createCampaignHudController({
    engine,
    mission,
    startInBriefing: false,
    parentEl: harness.body as unknown as HTMLElement,
  });
  try {
    const stage = 'stage:' + mission.objectives[0].id;
    engine.setFlag(stage, 'Find Brother');
    engine.setFlag(stage + ':count', '1 bus');
    engine.setFlag(stage + ':marked', true);
    engine.setFlag(stage + ':D4', 'BROTHER');
    hud.openBriefingBook('orders');
    const current = hud.bookDrawer.querySelector<HTMLElement>('.field-current')!;
    assert.match(collectVisibleText(current), /1 bus.*Find Brother.*Brother's pit.*BROTHER/);
    assert.doesNotMatch(collectVisibleText(current), /May's lay-by/);
    engine.setFlag(stage + ':D4', '');
    hud.sync();
    assert.equal(hud.bookDrawer.querySelector('.field-current')!.querySelector('.field-place'), null);
  } finally {
    hud.dispose();
    harness.restore();
  }
});

test('live briefings declare the actual loss rules and suppress rehearsal notes for every deployment', () => {
  for (const { missions } of Object.values(CAMPAIGN_CATALOG.commands)) {
    for (const mission of missions) {
      const engine = new CampaignScenarioEngine(buildLiveCampaignScenarioDef(mission), { seed: 35 });
      const vm = buildCampaignHudViewModel({ engine });
      const conditions = vm.briefing.irreversibleLosses.filter((l) => l.id.startsWith('defeat:'));
      assert.deepEqual(
        conditions.map((l) => l.name),
        engine.definition.defeatRules!.map((r) => r.reason),
        mission.id
      );
      assert.equal(vm.defeat.recoveryNotes, null, mission.id);
      assert.equal(vm.live.detachmentOnly, mission.economy.basePreset === 'none', mission.id);
    }
  }
});

test('an interrupted gate watch pauses and points only to the missing guard', () => {
  const mission = getCampaignMission('ironbloom-09')!;
  const engine = new CampaignScenarioEngine(buildLiveCampaignScenarioDef(mission), { seed: 35 });
  const current = () => buildCampaignHudViewModel({ engine }).live.objectives[0];
  engine.setCounter('hold_ms:' + mission.objectives[0].id, 3000);
  engine.setFlag('guard:B2', true);
  engine.setCounter('watch:staffed', 1);
  assert.equal(current().countText, 'Paused · 1/2 guarded');
  assert.equal(current().coord, 'D2');
  engine.setFlag('guard:D2', true);
  engine.setCounter('watch:staffed', 2);
  assert.equal(current().coord, null);
  assert.equal(current().countText, '19 s');
});

test('Soma’s route points to the current live stop in both the rail and the log', () => {
  const mission = getCampaignMission('aurelia-01')!;
  const engine = new CampaignScenarioEngine(buildLiveCampaignScenarioDef(mission), { seed: 35 });
  for (const [index, route] of [
    ['C4', 'B4', 'A5'],
    ['C2', 'C1'],
  ].entries()) {
    const id = mission.objectives[index].id;
    for (const coord of route) {
      const order = buildCampaignHudViewModel({ engine }).live.objectives[index];
      assert.equal(order.status, 'active');
      assert.equal(order.coord, coord);
      assert.deepEqual(
        order.markedSites?.map((s) => s.coord),
        [coord]
      );
      engine.setFlag(objectiveCoordVisitedFlag(id, order.coord!), true);
    }
    engine.setFlag(objectiveDoneFlag(id), true);
    engine.step();
  }
});

test('authored stages supersede watch clocks, cab choices and dropped cargo while an objective is active', () => {
  for (const id of ['ironbloom-02', 'ironbloom-08', 'glassbone-01'] as const) {
    const mission = getCampaignMission(id)!;
    const engine = new CampaignScenarioEngine(buildLiveCampaignScenarioDef(mission), { seed: 35 });
    engine.setFlag(objectiveDoneFlag(mission.objectives[0].id), true);
    engine.step();
    const current = () => buildCampaignHudViewModel({ engine }).live.objectives[1];
    const objective = current();
    assert.equal(objective.status, 'active');
    if (id === 'ironbloom-02') {
      engine.setCounter('hold_ms:' + objective.id, 12000);
      engine.setCounter('watch:staffed', 1);
      assert.equal(current().cooling?.paused, true);
    }
    if (id === 'ironbloom-08') assert.ok(objective.cabRoute);
    if (id === 'glassbone-01') {
      engine.setFlag('cargo:name', 'Medicine');
      engine.setFlag('cargo:dropped', true);
      engine.setCounter('gb:lamp_ms', 31000);
      assert.match(current().title, /Recover Medicine/);
      assert.equal(current().countText, '4/5 · 119 s');
      assert.deepEqual(current().markedSites, []);
    }

    const stage = 'stage:' + objective.id;
    engine.setFlag(stage, 'Clear the platform');
    engine.setFlag(stage + ':count', '3 s');
    engine.setFlag(stage + ':marked', true);
    engine.setFlag(stage + ':B1', 'Meet crew');
    const staged = current();
    assert.equal(staged.title, 'Clear the platform');
    assert.equal(staged.countText, '3 s');
    assert.equal(staged.cooling, undefined);
    assert.equal(staged.cabRoute, undefined);
    assert.equal(staged.coord, null);
    assert.deepEqual(staged.markedSites, [{ coord: 'B1', name: mission.map.grid.B1, label: 'Meet crew' }]);
    engine.setFlag(stage + ':count', '');
    engine.setFlag(stage + ':B1', '');
    assert.equal(current().countText, null);
    assert.deepEqual(current().markedSites, []);
    if (id === 'ironbloom-08') {
      engine.setFlag('ironbloom.venn_alive', true);
      engine.setFlag(objectiveDoneFlag(objective.id), true);
      engine.step();
      assert.match(current().title, /Venn survived/);
    }
  }
});

test('the old cab is a choice, with the result shown only after the third rod falls on this run', () => {
  const mission = getCampaignMission('ironbloom-08')!;
  for (const saved of [true, false]) {
    const engine = new CampaignScenarioEngine(
      buildLiveCampaignScenarioDef(mission, null, { storyFlags: { 'ironbloom.venn_alive': !saved } }),
      { seed: 8 }
    );
    const current = () => buildCampaignHudViewModel({ engine }).live.objectives[1];
    assert.match(current().title, /old cab.*third rod.*kill him/);
    engine.setFlag(objectiveDoneFlag(mission.objectives[0].id), true);
    engine.step();
    assert.equal(current().status, 'active');
    assert.equal(current().countText, null);
    assert.deepEqual(
      current().cabRoute?.map((site) => site.name),
      ['Old cab', 'Third rod']
    );
    if (saved) {
      engine.setFlag('ib08:secured', true);
      assert.match(current().title, /Venn is safe/);
      assert.deepEqual(
        current().cabRoute?.map((site) => site.name),
        ['Third rod']
      );
    }
    engine.setFlag('ironbloom.venn_alive', saved);
    engine.setFlag(objectiveDoneFlag(mission.objectives[1].id), true);
    engine.step();
    const { debrief } = buildCampaignHudViewModel({ engine });
    assert.equal(engine.outcome, 'victory');
    assert.match(debrief.objectives[1].title, saved ? /Venn survived/ : /Venn.*died/);
  }
});

test('side-job cancellation cleanly releases assigned unit & parcel from both live HUD and briefing book without duplicating rewards', () => {
  const harness = installFrontHarness({ bodyQuery: true });
  let hud: CampaignHudController | null = null;
  try {
    const { mission, engine, sideJobId } = makeIronbloomMission1Engine();
    const abandonedIds: string[] = [];

    hud = createCampaignHudController({
      engine,
      mission,
      parentEl: harness.body as unknown as HTMLElement,
      startInBriefing: false,
      onAbandonSideJob: (id) => abandonedIds.push(id),
    });

    // Accept side job with unit 42 -> active in live HUD with Abandon button
    assert.equal(engine.acceptSideJob(sideJobId, 42), true);
    hud.sync();
    assert.equal(hud.btnSideJobAbandon.hidden, false);
    assert.equal(engine.serializeState().attachedParcels.unit_42, 'steel-dinner-tins');

    // Abandon from live HUD button -> releases unit & parcel cleanly, does NOT pay reward
    hud.btnSideJobAbandon.click();
    assert.deepEqual(abandonedIds, [sideJobId]);
    let snap = engine.serializeState();
    assert.equal(snap.sideJobs[sideJobId].status, 'available');
    assert.equal(snap.sideJobs[sideJobId].assignedUnitId, null);
    assert.equal(snap.attachedParcels.unit_42, null);
    assert.equal(snap.sideJobs[sideJobId].rewardPaid, false);
    assert.equal(hud.btnSideJobAbandon.hidden, true);

    // Re-accept and abandon from inside Briefing Book Drawer
    assert.equal(engine.acceptSideJob(sideJobId, 43), true);
    hud.openBriefingBook('orders');
    assert.equal(hud.btnBookSideJobAbandon.hidden, false);
    hud.btnBookSideJobAbandon.click();
    assert.deepEqual(abandonedIds, [sideJobId, sideJobId]);
    snap = engine.serializeState();
    assert.equal(snap.sideJobs[sideJobId].assignedUnitId, null);
    assert.equal(snap.attachedParcels.unit_43, null);
    assert.equal(snap.paidRewardIds.length, 0);

    // Re-accept and complete -> reward paid strictly once
    assert.equal(engine.acceptSideJob(sideJobId, 44), true);
    engine.progressSideJob(sideJobId, 'tin-1', 'First tin delivered', 1);
    const done = engine.progressSideJob(sideJobId, 'tin-2', 'Second tin delivered', 1);
    assert.equal(done.completed, true);
    assert.equal(done.paidNow, true);
    hud.sync();
    assert.equal(hud.btnSideJobAbandon.hidden, true);
    assert.ok(collectVisibleText(hud.liveRail as unknown as NodeLike).includes('SIDE DONE'));
  } finally {
    hud?.dispose();
    harness.restore();
  }
});

test('defeat modal separates checkpoint retry vs fresh restart, preserves one-time favors, and debrief shows ONLY newly earned next-chapter plans', () => {
  const harness = installFrontHarness({ bodyQuery: true });
  let hud: CampaignHudController | null = null;
  try {
    const { mission, engine, sideJobId, rewardId, checkpointId } = makeIronbloomMission1Engine();
    const events: string[] = [];

    hud = createCampaignHudController({
      engine,
      mission,
      parentEl: harness.body as unknown as HTMLElement,
      startInBriefing: false,
      onRetryCheckpoint: (cpId) => events.push(`cp:${cpId}`),
      onFreshRestart: () => events.push('fresh'),
      onProceed: () => events.push('proceed'),
      onReturnToDesk: (from) => events.push(`desk:${from}`),
    });

    // Save a checkpoint via discovery, pay a one-time side job reward, then fail via timer expiry
    engine.recordDiscovery('disc-may-bus', { witnessUnitId: 7, witnessLabel: 'Striker 7' });
    engine.acceptSideJob(sideJobId, 7);
    engine.progressSideJob(sideJobId, 'done', 'Delivered both tins', 2);
    assert.equal(engine.serializeState().checkpoints.length, 1);

    engine.startTimer('timer-shift-whistle');
    for (let i = 0; i < 1805; i++) engine.step(); // > 90s -> expires & triggers defeat!

    assert.equal(engine.outcome, 'defeat');
    assert.equal(hud.surface, 'defeat');
    assert.equal(hud.defeatBackdrop.hidden, false);
    const defeatText = collectVisibleText(hud.defeatModal as unknown as NodeLike);
    assert.ok(defeatText.includes('OPERATION FAILED'));
    assert.ok(defeatText.includes('Gate 47 closed before both shift buses crossed.'));
    assert.ok(defeatText.includes('First shift bus located'));
    assert.ok(defeatText.includes('RETRY CHECKPOINT'));
    assert.ok(defeatText.includes('FRESH MISSION RESTART'));
    assert.equal(hud.btnRetryCheckpoint.disabled, false);

    // Retry from checkpoint -> restores running state, keeps one-time favor locked against duplicate payout!
    hud.btnRetryCheckpoint.click();
    assert.equal(engine.outcome, 'running');
    assert.equal(hud.surface, 'live');
    assert.equal(hud.defeatBackdrop.hidden, true);
    assert.equal(engine.attemptNumber, 2);
    assert.ok(engine.serializeState().paidRewardIds.includes(rewardId));

    // Trigger defeat again, then choose Fresh Mission Restart -> checkpoints cleared cleanly
    engine.startTimer('timer-shift-whistle');
    for (let i = 0; i < 1805; i++) engine.step();
    assert.equal(hud.surface, 'defeat');
    hud.btnFreshRestart.click();
    assert.equal(engine.outcome, 'running');
    assert.equal(engine.attemptNumber, 3);
    assert.equal(engine.serializeState().checkpoints.length, 0);

    // Fail BEFORE any checkpoint exists -> Retry Checkpoint is disabled cleanly
    engine.startTimer('timer-shift-whistle');
    for (let i = 0; i < 1805; i++) engine.step();
    assert.equal(hud.surface, 'defeat');
    assert.equal(hud.btnRetryCheckpoint.disabled, true);
    assert.ok(collectVisibleText(hud.defeatModal as unknown as NodeLike).includes('No Checkpoint Saved'));

    // Fresh restart -> complete all primary objectives -> Debrief modal opens automatically!
    hud.btnFreshRestart.click();
    engine.recordDiscovery('disc-may-bus', { witnessUnitId: 7, witnessLabel: 'Striker 7' });
    engine.setCounter('buses_found', 2);
    engine.setFlag('pit_cleared', true);
    engine.setFlag('buses_returned', true);
    engine.step();

    assert.equal(engine.outcome, 'victory');
    assert.equal(hud.surface, 'debrief');
    assert.equal(hud.debriefBackdrop.hidden, false);

    const debriefText = collectVisibleText(hud.debriefModal as unknown as NodeLike);
    assert.ok(debriefText.includes('OPERATION COMPLETE'));
    assert.match(debriefText, /Completed orders.*Side street · skipped.*Field reports.*New chapter plans/);
    assert.doesNotMatch(debriefText, /CLEARED|None on this operation|No field reports/);
    assert.ok(debriefText.includes("May's lay-by"), 'Debrief must show logged discoveries');
    assert.ok(
      debriefText.includes('A HAT GOING THE WRONG WAY'),
      'Mission 1 debrief proceeds to newly unlocked Home Visit'
    );

    // Also verify explicit nextMissionTitle override formats Proceed CTA cleanly
    hud.sync({ nextMissionTitle: 'Keeping heat' });
    assert.equal(hud.btnDebriefProceed.textContent, 'NEXT · KEEPING HEAT');

    // Spoiler-safe earned plans check: Ironbloom Ch1 -> Ch2 earns ONLY Chapter 2 standing plans!
    const earned = hud.viewModel.debrief.earnedPlans.map((p) => p.name);
    assert.ok(earned.length > 0, 'Winning Chapter 1 must earn Chapter 2 plans');
    assert.ok(
      earned.some((n) => /Forge Outpost/i.test(n)),
      'Ch2 unlocks Tier 1 Forge Outpost'
    );
    assert.ok(earned.some((n) => /Turbine|Refinery|Bunker|Striker|Hauler/i.test(n)));
    // Zero Chapter 3+ items may leak into Chapter 1 debrief!
    for (const futureItem of ['Radar', 'Citadel', 'Tech Lab', 'Monolith', 'Earthshaker', 'Howitzer', 'Starshield']) {
      assert.equal(
        debriefText.includes(futureItem),
        false,
        `Chapter 1 debrief leaked future chapter plan "${futureItem}": ${debriefText}`
      );
    }

    // Replay debrief never announces already-earned plans as newly unlocked
    const replayPlans = resolveNextChapterEarnedPlans({
      commandId: 'ironbloom',
      mission,
      isReplay: true,
    });
    assert.deepEqual(replayPlans.items, []);
    assert.ok(replayPlans.note?.includes('Replay'));

    hud.btnDebriefProceed.click();
    hud.btnDebriefDesk.click();
    hud.btnDebriefReplay.click();
    assert.equal(engine.outcome, 'running');
    assert.equal(hud.surface, 'live');
    assert.deepEqual(events, [`cp:${checkpointId}`, 'fresh', 'fresh', 'proceed', 'desk:debrief', 'fresh']);
  } finally {
    hud?.dispose();
    harness.restore();
  }
});

function homeVisitEngine(visitId: string) {
  const { commandId, visitId: id } = getHomeOutingSpec(visitId)!;
  return new CampaignScenarioEngine(buildLiveHomeVisitScenarioDef(commandId, id), { seed: 77, difficulty: 'standard' });
}

function finishVisit(engine: CampaignScenarioEngine, choiceId: string) {
  engine.setFlag('home:selected_choice_id', choiceId);
  engine.setFlag('home:depart_requested', true);
  engine.setFlag(`${engine.scenarioId}:completed`, true);
  engine.step();
  assert.equal(engine.outcome, 'victory');
}

test('every home debrief uses the final choice and targets its actual chapters, including later and story-only favors', () => {
  for (const outing of getAllHomeOutingSpecs()) {
    for (const choice of outing.choices) {
      const engine = homeVisitEngine(outing.visitId);
      engine.setFlag('home:outing_ready', true);
      engine.setFlag('home:selected_choice_id', outing.choices[0].id);
      assert.equal(buildCampaignHudViewModel({ engine }).debrief.visitOutcome, null);
      finishVisit(engine, choice.id);
      const { visitOutcome, earnedPlans, proceedLabel } = buildCampaignHudViewModel({ engine }).debrief;
      assert.equal(visitOutcome?.status, 'secured');
      assert.equal(visitOutcome.choice, choice.label);
      assert.equal(visitOutcome.story, homeChoiceSummary(choice));
      assert.deepEqual(earnedPlans, []);
      const next = getCampaignMission(outing.nextMissionId)!;
      assert.ok(proceedLabel.includes(`CHAPTER ${next.index} · ${next.title.toUpperCase()}`));

      const targets = [...new Set(choice.effects.flatMap((effect) => effect.targetMissionIds))].sort();
      assert.equal(visitOutcome.benefits.length, targets.length);
      targets.forEach((id, index) => {
        const mission = getCampaignMission(id)!;
        const target = visitOutcome.benefits[index];
        assert.equal(target.chapter, `Chapter ${mission.index} · ${mission.title}`);
        const count = choice.effects.filter((effect) => effect.targetMissionIds.includes(id)).length;
        assert.equal(target.details.length, count);
        assert.equal(
          target.supplies,
          mission.economy.basePreset === 'none'
            ? ''
            : `+${(350 * count).toLocaleString('en-US')} Vitrix · +${150 * count} Alloy`
        );
      });
    }
  }
});

test('the home result displays the favor, starting bonus and destination without battle boilerplate', () => {
  const harness = installFrontHarness({ bodyQuery: true });
  const engine = homeVisitEngine('ironbloom-visit-1');
  const events: string[] = [];
  const hud = createCampaignHudController({
    engine,
    parentEl: harness.body as unknown as HTMLElement,
    startInBriefing: false,
    onReplay: () => events.push('visit'),
    onOpenArchive: () => events.push('archive'),
    onProceed: () => events.push('next'),
    onReturnToDesk: () => events.push('desk'),
  });
  try {
    finishVisit(engine, 'return-to-clerk');
    const text = collectVisibleText(hud.debriefModal);
    assert.match(text, /Home visit · The time office.*A hat going the wrong way/);
    assert.match(text, /Favor secured.*Return the hat to the clerk.*The clerk catches her bus.*folded newspaper/);
    assert.match(text, /Chapter 2 · Keeping heat.*\+1,050 Vitrix · \+450 Alloy/);
    assert.match(text, /Em’s stitched hatband note/);
    assert.doesNotMatch(
      text,
      /CLEARED|STANDARD|ATTEMPT|MISSION|OPERATION|ORDERS|SIDE STREET|DISCOVERIES|FIELD REPORT|press hook/i
    );
    const result = hud.debriefModal.querySelector('.chud-visit-outcome');
    assert.ok(result);
    hud.sync();
    assert.equal(hud.debriefModal.querySelector('.chud-visit-outcome'), result);
    assert.equal(hud.btnDebriefReplay.textContent, 'REPLAY VISIT');
    assert.equal(globalThis.document.activeElement as unknown, hud.btnDebriefProceed);
    hud.btnDebriefProceed.click();
    hud.btnDebriefDesk.click();
    hud.debriefModal.querySelector<HTMLButtonElement>('.chud-btn-archive')!.click();
    hud.btnDebriefReplay.click();
    assert.deepEqual(events, ['next', 'desk', 'archive', 'visit']);
  } finally {
    hud.dispose();
    harness.restore();
  }
});

test('declines, missing choices and archive replays never promise new supplies or plans', () => {
  const harness = installFrontHarness({ bodyQuery: true });
  try {
    for (const [choiceId, isReplay, wasAlreadyCompleted, message] of [
      ['__declined__', false, false, 'Left without a favor'],
      ['missing', false, false, 'No favor recorded'],
      ['press-hook', true, false, 'Your original choice and favors are unchanged.'],
      ['press-hook', false, true, 'Your original choice and favors are unchanged.'],
    ] as const) {
      const engine = homeVisitEngine('ironbloom-visit-1');
      finishVisit(engine, choiceId);
      const hud = createCampaignHudController({
        engine,
        isReplay,
        wasAlreadyCompleted,
        parentEl: harness.body as unknown as HTMLElement,
      });
      try {
        const text = collectVisibleText(hud.debriefModal);
        assert.ok(text.includes(message));
        assert.doesNotMatch(text, /Favor secured|Vitrix|Alloy|field book plans|Return the hat to the clerk/);
        assert.equal(hud.debriefModal.querySelector('.chud-favor-chapter'), null);
        if (isReplay) {
          assert.match(text, /Hang the hat on the kiln press hook/);
          assert.equal(hud.btnDebriefProceed.textContent, 'COMMAND DESK');
          assert.equal(hud.btnDebriefDesk.hidden, true);
          hud.btnDebriefReplay.dispatchEvent({ type: 'keydown', key: 'Escape' } as unknown as Event);
          assert.equal(globalThis.document.activeElement as unknown, hud.btnDebriefProceed);
        }
      } finally {
        hud.dispose();
      }
    }
  } finally {
    harness.restore();
  }
});

test('a lost home escort offers a visit restart without disclosing provisional rewards', () => {
  const harness = installFrontHarness({ bodyQuery: true });
  const engine = homeVisitEngine('ironbloom-visit-1');
  const hud = createCampaignHudController({
    engine,
    parentEl: harness.body as unknown as HTMLElement,
    startInBriefing: false,
  });
  try {
    engine.setFlag('home:selected_choice_id', 'press-hook');
    engine.setFlag('campaign:all_friendly_lost', true);
    engine.step();
    assert.equal(hud.surface, 'defeat');
    assert.equal(hud.viewModel.debrief.visitOutcome, null);
    assert.match(collectVisibleText(hud.defeatModal), /VISIT INTERRUPTED.*Escort unit lost.*RESTART VISIT/);
    assert.doesNotMatch(collectVisibleText(hud.defeatModal), /mission|secured|Vitrix/i);
    hud.btnFreshRestart.click();
    assert.equal(engine.outcome, 'running');
  } finally {
    hud.dispose();
    harness.restore();
  }
});

test('keyboard navigation, focus trapping, focus restoration, and reduced-motion toggling work end-to-end', () => {
  const harness = installFrontHarness({ bodyQuery: true });
  let hud: CampaignHudController | null = null;
  try {
    const { mission, engine } = makeIronbloomMission1Engine();
    hud = createCampaignHudController({
      engine,
      mission,
      parentEl: harness.body as unknown as HTMLElement,
      startInBriefing: true,
      reducedMotion: false,
    });

    // Opening briefing lands focus on DEPLOY button
    assert.equal(globalThis.document.activeElement as unknown, hud.btnDeploy);

    // Tab inside briefing modal wraps cleanly between visible focusables (never escapes modal)
    hud.btnDeploy.dispatchEvent({ type: 'keydown', key: 'Tab' } as unknown as Event);
    const missionTab = hud.briefingModal.querySelector<HTMLElement>('#plan-tab-mission')!;
    assert.ok(globalThis.document.activeElement === missionTab);
    missionTab.dispatchEvent({ type: 'keydown', key: 'Tab', shiftKey: true } as unknown as Event);
    assert.equal(globalThis.document.activeElement as unknown, hud.btnDeploy);

    // Escape on pre-play briefing deploys and resumes scenario clock
    hud.btnDeploy.dispatchEvent({ type: 'keydown', key: 'Escape' } as unknown as Event);
    assert.equal(hud.surface, 'live');
    assert.equal(engine.briefingPaused, false);

    // Pressing 'B' during live play opens Briefing Book drawer and focuses active tab
    (globalThis.document as unknown as { dispatchEvent(e: Record<string, unknown>): void }).dispatchEvent({
      type: 'keydown',
      key: 'b',
    });
    assert.equal(hud.briefingBookOpen, true);
    assert.equal(hud.bookDrawer.hidden, false);
    assert.equal(hud.activeBookTab, 'orders');

    // ArrowRight roves cleanly across Briefing Book tabs (orders -> discoveries -> log -> orders)
    const tabOrders = hud.bookDrawer.querySelector('#chud-tab-orders')!;
    const tabDisc = hud.bookDrawer.querySelector('#chud-tab-discoveries')!;
    const tabLog = hud.bookDrawer.querySelector('#chud-tab-log')!;
    assert.equal(globalThis.document.activeElement as unknown, tabOrders);

    tabOrders.dispatchEvent({ type: 'keydown', key: 'ArrowRight' } as unknown as Event);
    assert.equal(hud.activeBookTab, 'discoveries');
    assert.equal(globalThis.document.activeElement as unknown, tabDisc);

    tabDisc.dispatchEvent({ type: 'keydown', key: 'ArrowRight' } as unknown as Event);
    assert.equal(hud.activeBookTab, 'log');
    assert.equal(globalThis.document.activeElement as unknown, tabLog);

    tabLog.dispatchEvent({ type: 'keydown', key: 'Home' } as unknown as Event);
    assert.equal(hud.activeBookTab, 'orders');
    assert.equal(globalThis.document.activeElement as unknown, tabOrders);

    // Escape closes Briefing Book drawer and restores focus cleanly to btnBookToggle
    tabOrders.dispatchEvent({ type: 'keydown', key: 'Escape' } as unknown as Event);
    assert.equal(hud.briefingBookOpen, false);
    assert.equal(hud.bookDrawer.hidden, true);
    assert.equal(globalThis.document.activeElement as unknown, hud.btnBookToggle);

    // Reduced-motion toggle updates DOM class and data attribute
    hud.setReducedMotion(true);
    assert.equal(hud.root.classList.contains('is-reduced-motion'), true);
    assert.equal(hud.root.getAttribute('data-reduced-motion'), 'true');

    // Defeat modal lands focus on active retry action and traps Tab cleanly
    hud.openDefeat();
    assert.equal(globalThis.document.activeElement as unknown, hud.btnFreshRestart);
    hud.btnFreshRestart.dispatchEvent({ type: 'keydown', key: 'Tab' } as unknown as Event);
    assert.equal(globalThis.document.activeElement as unknown, hud.btnDefeatDesk);
    hud.btnDefeatDesk.dispatchEvent({ type: 'keydown', key: 'Tab' } as unknown as Event);
    assert.equal(globalThis.document.activeElement as unknown, hud.btnFreshRestart);

    // Debrief modal lands focus on Proceed and traps Tab across Desk -> Replay -> Proceed
    hud.openDebrief();
    assert.equal(globalThis.document.activeElement as unknown, hud.btnDebriefProceed);
    hud.btnDebriefProceed.dispatchEvent({ type: 'keydown', key: 'Tab' } as unknown as Event);
    assert.equal(globalThis.document.activeElement as unknown, hud.btnDebriefDesk);
    hud.btnDebriefDesk.dispatchEvent({ type: 'keydown', key: 'Escape' } as unknown as Event);
    assert.equal(globalThis.document.activeElement as unknown, hud.btnDebriefDesk);
  } finally {
    hud?.dispose();
    harness.restore();
  }
});

test('unseen moving target leaks ZERO position, identity, marker, or sound caption into view-model or DOM (FoW parity #332)', () => {
  const harness = installFrontHarness({ bodyQuery: true });
  let hud: CampaignHudController | null = null;
  try {
    const { mission, engine } = makeIronbloomMission1Engine();
    const viewer = createCampaignKnowledgeViewer({ viewerTeam: 0 });

    // Position A: moving enemy courier hidden out of sight at (170, 170)
    const stateA = makeFogSimAndWorld({
      courierX: 170,
      courierZ: 170,
      courierCoord: 'E5',
      courierVisible: false,
      scanActive: false,
      witnessPresent: false,
      courierNote: 'Cipher Key 99',
      courierSpeech: 'Keep radio silent near sector E5.',
    });

    hud = createCampaignHudController({
      engine,
      mission,
      parentEl: harness.body as unknown as HTMLElement,
      knowledgeContext: { sim: stateA.sim, world: stateA.world, viewer },
      startInBriefing: false,
    });

    const forbiddenSecrets = [
      'moving-courier',
      'Shadow Courier 7',
      'Armored Van',
      'Dr. Veyra',
      'Cipher Key 99',
      'Sealed Vial',
      'Shadow Driver',
      'Keep radio silent',
      'Hidden twin-turbo',
      'E5',
      '170',
    ];

    const vmJsonA = JSON.stringify(hud.viewModel);
    const fullDomTextA = collectAllText(hud.root as unknown as NodeLike);
    for (const secret of forbiddenSecrets) {
      assert.equal(vmJsonA.includes(secret), false, `Unseen moving target leaked "${secret}" into viewModel`);
      assert.equal(fullDomTextA.includes(secret), false, `Unseen moving target leaked "${secret}" into DOM`);
    }

    // Visible captions and public dispatches STILL render cleanly for silent play!
    const captionText = collectVisibleText(hud.captionStrip as unknown as NodeLike);
    assert.ok(captionText.includes('Gate Keeper'));
    assert.ok(captionText.includes('Heavy chain winch clanking'));
    assert.ok(captionText.includes('Bus Dispatcher') && captionText.includes('STALE'));

    // Toggling captions hides the live strip while preserving full history in Briefing Book Audio Log
    hud.btnCaptionsToggle.click();
    assert.equal(hud.captionStrip.hidden, true);
    assert.equal(hud.btnCaptionsToggle.getAttribute('aria-pressed'), 'false');
    hud.openBriefingBook('log');
    assert.ok(collectVisibleText(hud.bookDrawer as unknown as NodeLike).includes('Heavy chain winch clanking'));
    hud.closeBriefingBook();
    hud.btnCaptionsToggle.click();
    assert.equal(hud.captionStrip.hidden, false);

    // Position B: unseen courier moves to (162, 158) and changes secret speech/note while STILL unseen ->
    // viewModel and rendered DOM must stay BIT-IDENTICAL!
    const stateB = makeFogSimAndWorld({
      courierX: 162,
      courierZ: 158,
      courierCoord: 'E5',
      courierVisible: false,
      scanActive: false,
      witnessPresent: false,
      courierNote: 'Alternate Secret 42',
      courierSpeech: 'Divert to north culvert.',
    });
    hud.sync({ knowledgeContext: { sim: stateB.sim, world: stateB.world, viewer } });
    assert.equal(JSON.stringify(hud.viewModel), vmJsonA, 'Hidden moving target motion must not alter viewModel');
    assert.equal(collectAllText(hud.root as unknown as NodeLike), fullDomTextA, 'Hidden motion must not alter DOM');

    // Radar scan only -> reveals shape_contact ('Armored Van' + SCAN), NEVER identity, note, parcel, or hidden audio!
    const stateScan = makeFogSimAndWorld({
      courierX: 162,
      courierZ: 158,
      courierCoord: 'E5',
      courierVisible: false,
      scanActive: true,
      witnessPresent: false,
    });
    hud.sync({ knowledgeContext: { sim: stateScan.sim, world: stateScan.world, viewer } });
    const scanText = collectVisibleText(hud.liveRail as unknown as NodeLike);
    assert.ok(scanText.includes('SCAN') && scanText.includes('Armored Van'));
    const scanDom = collectAllText(hud.root as unknown as NodeLike);
    for (const witnessOnly of ['Shadow Courier 7', 'Dr. Veyra', 'Cipher Key 99', 'Sealed Vial', 'Hidden twin-turbo']) {
      assert.equal(scanDom.includes(witnessOnly), false, `Scan leaked witness-only detail "${witnessOnly}"`);
    }

    // Friendly witness enters live sight -> reveals witnessed contact + visible local caption!
    const stateSight = makeFogSimAndWorld({
      courierX: 162,
      courierZ: 158,
      courierCoord: 'E5',
      courierVisible: true,
      scanActive: false,
      witnessPresent: true,
    });
    hud.sync({ knowledgeContext: { sim: stateSight.sim, world: stateSight.world, viewer } });
    assert.ok(collectVisibleText(hud.liveRail as unknown as NodeLike).includes('Shadow Courier 7'));
    assert.ok(collectVisibleText(hud.captionStrip as unknown as NodeLike).includes('Hidden twin-turbo'));

    // Moving courier leaves sight again -> vanishes from live HUD markers immediately (never frozen in memory!)
    hud.sync({ knowledgeContext: { sim: stateA.sim, world: stateA.world, viewer } });
    const afterLeaveRail = collectVisibleText(hud.liveRail as unknown as NodeLike);
    assert.equal(afterLeaveRail.includes('Shadow Courier 7'), false);
    assert.equal(afterLeaveRail.includes('Armored Van'), false);
    assert.equal(collectVisibleText(hud.captionStrip as unknown as NodeLike).includes('Hidden twin-turbo'), false);
  } finally {
    hud?.dispose();
    harness.restore();
  }
});

test('campaignHud.css enforces #06121a on cyan fills, non-color markers, [hidden], reduced motion, responsive layout, and hud.css cascade order', () => {
  const hudCss = readFileSync(join(ROOT, 'styles/hud.css'), 'utf8');
  const chudIdx = hudCss.indexOf("@import './hud/campaignHud.css';");
  const respIdx = hudCss.indexOf("@import './hud/responsive.css';");
  assert.ok(chudIdx > 0, 'styles/hud.css must import ./hud/campaignHud.css');
  assert.ok(chudIdx < respIdx, 'campaignHud.css must be imported before responsive.css');

  const css = readFileSync(join(ROOT, 'styles/hud/campaignHud.css'), 'utf8');
  assert.ok(css.includes('#06121a'), 'campaignHud.css must enforce #06121a foreground ink on cyan fills');
  assert.ok(
    css.includes('display: none !important;'),
    'campaignHud.css must enforce [hidden] { display: none !important; }'
  );
  assert.ok(css.includes('prefers-reduced-motion: reduce'), 'campaignHud.css must honor prefers-reduced-motion');
  assert.ok(css.includes('.is-reduced-motion'), 'campaignHud.css must honor explicit .is-reduced-motion class');
  assert.ok(
    css.includes('.chud-shape-triangle') && css.includes('.chud-shape-check'),
    'campaignHud.css must style non-color shapes'
  );
  assert.ok(css.includes('@media (max-width: 1120px)'), 'campaignHud.css must include medium viewport layout rules');
  assert.ok(css.includes('@media (max-width: 900px)'), 'campaignHud.css must include narrow viewport layout rules');
  assert.ok(css.includes('@media (max-width: 760px)'), 'campaignHud.css must collapse modal grids on small viewports');

  // Verify every cyan-filled selector block pairs color: #06121a
  assert.match(
    css,
    /\.campaign-hud-root\s+\.bt\.pr[\s\S]*?background:\s*var\(--voltaic,\s*#2cf6ff\);[\s\S]*?color:\s*#06121a;/,
    'Primary cyan buttons, active tabs, and cyan badges must explicitly set color: #06121a'
  );
});
