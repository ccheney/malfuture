/**
 * Live Browser & Desktop Campaign Session Controller (`src/ui/campaignSession.ts`).
 *
 * Bridges the Campaign Command Desk (`src/ui/frontCampaign.ts`) to the live WebGL2
 * Simulation, intact-Vesper Living Surface renderer, Broadcast/Opening Film stage
 * (`src/ui/campaignBroadcast.ts`), Campaign HUD & Briefing Book (`src/ui/campaignHud.ts`),
 * chapter roster policy (`src/game/campaign/chapterRoster.ts`), and isolated campaign
 * profile storage (`src/game/storageManager.ts`).
 */

import {
  createCampaignLiveAudioPlayer,
  type CampaignAudioVolumes,
  type CampaignLiveAudioPlayer,
} from '../engine/campaign/liveAudioBridge.js';
import { COMMAND_SCORE_MIX_PROFILES, resolveCampaignScoreTrack } from '../engine/campaign/scoreCatalog.js';
import { CampaignBroadcastPlayer, type BroadcastBriefingRecord } from '../game/campaign/broadcasts/index.js';
import {
  CAMPAIGN_CATALOG,
  getCampaignCommand,
  getCampaignHomeVisit,
  getCampaignMission,
} from '../game/campaign/catalog.js';
import {
  attachCampaignChapterRoster,
  clearCampaignChapterRoster,
  createCampaignChapterRosterFromPlans,
} from '../game/campaign/chapterRoster.js';
import { AURELIA_HOME_MAP_SPEC } from '../game/campaign/content/aurelia/home.js';
import { LITTLE_THINGS_MAP_SPEC } from '../game/campaign/content/chitin/home.js';
import { DEAD_LETTER_OFFICE_MAP_SPEC } from '../game/campaign/content/glassbone/home.js';
import { loadAuthoredCampaignMissionMap } from '../game/campaign/content/index.js';
import { IRONBLOOM_HOME_MAP_SPEC } from '../game/campaign/content/ironbloom/home.js';
import { RUSTBORN_HOME_MAP_SPEC } from '../game/campaign/content/rustborn/home.js';
import {
  createFreshCampaignProfileStore,
  recordHomeVisitChoice,
  recordMissionVictory,
  startCampaignRun,
  type CampaignProfileStore,
} from '../game/campaign/profiles.js';
import {
  CampaignScenarioEngine,
  buildLiveCampaignScenarioDef,
  type CampaignScenarioRuntimeDef,
  type CampaignSimAdapter,
} from '../game/campaign/runtime/index.js';
import {
  CAMPAIGN_ENDING_ID,
  buildChapterPlansForMission,
  type CampaignBroadcastId,
  type CampaignCommandId,
  type CampaignDifficultyId,
  type CampaignHomeVisitId,
  type CampaignMissionDef,
  type CampaignMissionId,
  type CampaignMissionIndex,
} from '../game/campaign/types.js';
import { loadCampaignMap, type CampaignGameMap, type CampaignMapSpec } from '../game/map/campaign/index.js';
import type { CampaignProfilePersistenceLoadResult, StorageManager } from '../game/storageManager.js';
import { createCampaignBroadcastStage, type CampaignBroadcastStage } from './campaignBroadcast.js';
import { createCampaignHudController, type CampaignHudController } from './campaignHud.js';
import type { CampaignLaunchRequest } from './frontCampaign.js';
import { prefersReducedMotion } from './introSettings.js';

export interface CampaignMatchLaunchPayload {
  readonly request: CampaignLaunchRequest;
  readonly map: CampaignGameMap;
  readonly scenarioDef: CampaignScenarioRuntimeDef;
  readonly aiFaction: CampaignCommandId;
  readonly aiDifficulty: 'easy' | 'normal' | 'hard';
  readonly seed: number;
  readonly startPaused: boolean;
}

export interface CampaignLiveSimHandle {
  readonly tick?: number;
  readonly time?: number;
  readonly gameOver?: boolean;
  readonly campaignRuntime?: CampaignScenarioEngine | null;
}

export interface CampaignSessionHost {
  readonly storageManager: StorageManager;
  readonly parentEl?: HTMLElement | null;
  readonly closeFrontMenu: () => void;
  readonly openCampaignDesk: () => void | Promise<void>;
  readonly setPaused: (paused: boolean) => void;
  readonly setSkirmishMusicSuppressed?: (suppressed: boolean) => void;
  readonly getAudioSettings?: () => CampaignAudioVolumes & { readonly muted?: boolean };
  readonly startCampaignMatch: (payload: CampaignMatchLaunchPayload) => CampaignLiveSimHandle | null;
  readonly getSim: () => CampaignLiveSimHandle | null;
  readonly isReducedMotion?: () => boolean;
}

export interface CampaignSessionController {
  launch(request: CampaignLaunchRequest): Promise<void>;
  restartCurrentChapter(): Promise<void>;
  returnToCampaignDesk(): void;
  getMenuSubtitle(): string | null;
  syncFrame(sim: CampaignLiveSimHandle | null, dtSec: number): void;
  syncAudioSettings(settings: CampaignAudioVolumes & { readonly muted?: boolean }): void;
  getActiveTrackTitle(): string | null;
  isActive(): boolean;
  isOverlayBlockingInput(): boolean;
  teardown(): void;
}

const HOME_MAP_BY_COMMAND: Readonly<Record<CampaignCommandId, CampaignMapSpec>> = Object.freeze({
  ironbloom: IRONBLOOM_HOME_MAP_SPEC,
  glassbone: DEAD_LETTER_OFFICE_MAP_SPEC,
  chitin: LITTLE_THINGS_MAP_SPEC,
  aurelia: AURELIA_HOME_MAP_SPEC,
  rustborn: RUSTBORN_HOME_MAP_SPEC,
});

const RIVAL_FACTION_BY_COMMAND: Readonly<Record<CampaignCommandId, CampaignCommandId>> = Object.freeze({
  ironbloom: 'aurelia',
  glassbone: 'chitin',
  chitin: 'glassbone',
  aurelia: 'rustborn',
  rustborn: 'aurelia',
});

function mapCampaignDifficultyToAi(difficulty: CampaignDifficultyId): 'easy' | 'normal' | 'hard' {
  if (difficulty === 'gentle') return 'easy';
  if (difficulty === 'hard') return 'hard';
  return 'normal';
}

function hashSeed(input: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return (h % 900_000) + 10_000;
}

function resolveBroadcastsBeforeLaunch(
  request: CampaignLaunchRequest,
  viewedBroadcastIds: readonly CampaignBroadcastId[]
): CampaignBroadcastId[] {
  if (request.isReplay || request.kind !== 'mission') return [];
  if (request.mode === 'resume_checkpoint' || request.mode === 'resume_interrupted') return [];
  const viewed = new Set(viewedBroadcastIds);
  const due: CampaignBroadcastId[] = [];
  if (request.chapterIndex === 1) {
    if (!viewed.has('opening-film')) due.push('opening-film');
    if (!viewed.has('broadcast-1-missing-note')) due.push('broadcast-1-missing-note');
  } else if (request.chapterIndex === 5 && !viewed.has('broadcast-2-after-four')) {
    due.push('broadcast-2-after-four');
  } else if (request.chapterIndex === 7 && !viewed.has('broadcast-3-public-hearing')) {
    due.push('broadcast-3-public-hearing');
  }
  return due;
}

function buildHomeVisitRuntimeDef(
  commandId: CampaignCommandId,
  visitId: CampaignHomeVisitId
): CampaignScenarioRuntimeDef {
  const visit = getCampaignHomeVisit(visitId);
  const home = CAMPAIGN_CATALOG.commands[commandId].home;
  const title = visit ? `${home.title} · ${visit.title}` : home.title;
  return {
    id: visitId,
    title,
    commandId,
    objectives: [
      {
        id: `${visitId}:obj:visit`,
        title: visit ? `${visit.title} at ${home.title}` : `Walk ${home.title}`,
        priority: 'primary',
        kind: 'deliver',
        completeWhen: { kind: 'flag_equals', flag: `${visitId}:completed`, value: true },
      },
    ],
    checkpoints: [
      {
        id: `${visitId}:cp:arrival`,
        label: `Arrival at ${home.title}`,
        beforeIrreversibleEventId: `${visitId}:departed`,
        preservedFields: ['road_state', 'civilians', 'attached_parcels'],
        preventDuplicateFavorPayout: true,
      },
    ],
  };
}

function buildEndingRuntimeDef(commandId: CampaignCommandId): CampaignScenarioRuntimeDef {
  const road = CAMPAIGN_CATALOG.ending.roadChoices[commandId];
  return {
    id: CAMPAIGN_ENDING_ID,
    title: `${CAMPAIGN_CATALOG.ending.title} · ${road.roadName}`,
    commandId,
    objectives: [
      {
        id: `${CAMPAIGN_ENDING_ID}:obj:dock`,
        title: `Bring the Singularity Core across the white line on ${road.roadName}`,
        priority: 'primary',
        kind: 'deliver',
        completeWhen: { kind: 'flag_equals', flag: `${CAMPAIGN_ENDING_ID}:docked`, value: true },
      },
    ],
    checkpoints: [
      {
        id: `${CAMPAIGN_ENDING_ID}:cp:white-line`,
        label: 'Pentad Joint Yard · White Line',
        beforeIrreversibleEventId: `${CAMPAIGN_ENDING_ID}:docked`,
        preservedFields: ['road_state', 'civilians', 'attached_parcels'],
        preventDuplicateFavorPayout: true,
      },
    ],
  };
}

function buildCampaignMapAndScenario(
  request: CampaignLaunchRequest,
  seed: number
): {
  map: CampaignGameMap;
  scenarioDef: CampaignScenarioRuntimeDef;
  missionDef: CampaignMissionDef | null;
  nextMissionTitle: string | null;
} {
  if (request.kind === 'mission') {
    const missionId = request.scenarioId as CampaignMissionId;
    const missionDef = getCampaignMission(missionId);
    if (!missionDef) {
      throw new Error(`Unknown campaign mission "${missionId}".`);
    }
    const map = loadAuthoredCampaignMissionMap(missionId, { seed });
    const scenarioDef = buildLiveCampaignScenarioDef(missionDef, map);
    const cmd = getCampaignCommand(request.commandId);
    const nextChapter = cmd.missions.find((m) => m.index === ((missionDef.index + 1) as CampaignMissionIndex)) ?? null;
    return {
      map,
      scenarioDef,
      missionDef,
      nextMissionTitle: nextChapter
        ? `Chapter ${nextChapter.index} · ${nextChapter.title}`
        : CAMPAIGN_CATALOG.ending.title,
    };
  }

  if (request.kind === 'home_visit') {
    const visitId = request.scenarioId as CampaignHomeVisitId;
    const map = loadCampaignMap(HOME_MAP_BY_COMMAND[request.commandId], { seed });
    const scenarioDef = buildHomeVisitRuntimeDef(request.commandId, visitId);
    return {
      map,
      scenarioDef,
      missionDef: null,
      nextMissionTitle: null,
    };
  }

  const finalMissionId = `${request.commandId}-09` as CampaignMissionId;
  const map = loadAuthoredCampaignMissionMap(finalMissionId, { seed });
  return {
    map,
    scenarioDef: buildEndingRuntimeDef(request.commandId),
    missionDef: null,
    nextMissionTitle: null,
  };
}

export function createCampaignSessionController(host: CampaignSessionHost): CampaignSessionController {
  let active = false;
  let activeRequest: CampaignLaunchRequest | null = null;
  let activeMissionDef: CampaignMissionDef | null = null;
  let broadcastStage: CampaignBroadcastStage | null = null;
  let broadcastPlayer: CampaignBroadcastPlayer | null = null;
  let campaignHud: CampaignHudController | null = null;
  const campaignAudio: CampaignLiveAudioPlayer = createCampaignLiveAudioPlayer();
  let activeTrackTitle: string | null = null;
  let recordedBriefings: BroadcastBriefingRecord[] = [];
  let viewedBroadcastIdsThisRun: CampaignBroadcastId[] = [];
  let outcomeHandled = false;
  let lastSyncedTick = -1;
  let syncAccumSec = 0;
  let stageOpen = false;
  let launchSeq = 0;

  const resolveReducedMotion = (): boolean => host.isReducedMotion?.() ?? prefersReducedMotion();

  const teardownOverlays = (): void => {
    stageOpen = false;
    if (broadcastStage) {
      broadcastStage.dispose();
      broadcastStage = null;
    }
    if (campaignHud) {
      campaignHud.dispose();
      campaignHud = null;
    }
    broadcastPlayer = null;
  };

  const syncAudioSettings = (settings: CampaignAudioVolumes & { readonly muted?: boolean }): void => {
    campaignAudio.setVolumes(settings);
    if (settings.muted !== undefined) {
      campaignAudio.setMuted(Boolean(settings.muted));
    }
  };

  const teardown = (): void => {
    launchSeq++;
    campaignAudio.stopAll();
    host.setSkirmishMusicSuppressed?.(false);
    const appEl = typeof document !== 'undefined' ? document.getElementById('app') : null;
    if (appEl) {
      delete appEl.dataset.campaignActive;
      delete appEl.dataset.campaignDetachment;
      delete appEl.dataset.campaignNoSat;
    }
    const currentSim = host.getSim();
    if (currentSim) {
      clearCampaignChapterRoster(currentSim);
    }
    teardownOverlays();
    active = false;
    activeRequest = null;
    activeMissionDef = null;
    activeTrackTitle = null;
    recordedBriefings = [];
    viewedBroadcastIdsThisRun = [];
    outcomeHandled = false;
    lastSyncedTick = -1;
    syncAccumSec = 0;
  };

  const loadStoreSafe = async (): Promise<CampaignProfileStore> => {
    try {
      const loaded: CampaignProfilePersistenceLoadResult = await host.storageManager.loadCampaignProfiles();
      return loaded.store;
    } catch {
      return createFreshCampaignProfileStore(new Date().toISOString());
    }
  };

  const persistStoreSafe = async (store: CampaignProfileStore): Promise<void> => {
    try {
      await host.storageManager.saveCampaignProfiles(store, { nowIso: new Date().toISOString() });
    } catch {
      // Non-fatal in private/ephemeral browsing contexts.
    }
  };

  const playBroadcastQueue = (
    queue: readonly CampaignBroadcastId[],
    commandId: CampaignCommandId,
    seq: number,
    onAllComplete: () => void
  ): void => {
    if (seq !== launchSeq) return;
    if (queue.length === 0) {
      stageOpen = false;
      onAllComplete();
      return;
    }
    const [nextId, ...rest] = queue;
    if (!broadcastPlayer) {
      broadcastPlayer = new CampaignBroadcastPlayer();
    }
    if (broadcastStage) {
      broadcastStage.dispose();
      broadcastStage = null;
    }
    stageOpen = true;
    broadcastStage = createCampaignBroadcastStage({
      player: broadcastPlayer,
      audioPlayer: campaignAudio,
      parentEl: host.parentEl ?? (typeof document !== 'undefined' ? document.body : null),
      reducedMotion: resolveReducedMotion(),
      autoTick: true,
      onClose: (briefing) => {
        if (seq !== launchSeq) return;
        if (briefing) {
          recordedBriefings = [...recordedBriefings, briefing];
        }
        if (!viewedBroadcastIdsThisRun.includes(nextId)) {
          viewedBroadcastIdsThisRun = [...viewedBroadcastIdsThisRun, nextId];
        }
        broadcastStage?.dispose();
        broadcastStage = null;
        stageOpen = false;
        playBroadcastQueue(rest, commandId, seq, onAllComplete);
      },
    });
    broadcastStage.open(nextId, {
      commandId,
      mode: 'live',
    });
  };

  const mountCampaignHud = (
    sim: CampaignLiveSimHandle,
    request: CampaignLaunchRequest,
    missionDef: CampaignMissionDef | null,
    nextMissionTitle: string | null,
    wasAlreadyCompleted: boolean,
    seq: number
  ): void => {
    if (seq !== launchSeq) return;
    const engine = sim.campaignRuntime;
    if (!engine) return;
    if (campaignHud) {
      campaignHud.dispose();
      campaignHud = null;
    }
    const parentEl = host.parentEl ?? (typeof document !== 'undefined' ? document.body : null);
    campaignHud = createCampaignHudController({
      engine,
      sim: sim as unknown as CampaignSimAdapter,
      mission: missionDef,
      parentEl,
      broadcastPlayer,
      broadcastBriefings: recordedBriefings,
      isReplay: request.isReplay,
      wasAlreadyCompleted,
      nextMissionTitle,
      startInBriefing: true,
      reducedMotion: resolveReducedMotion(),
      captionsEnabled: true,
      onDeploy: () => {
        if (seq !== launchSeq) return;
        host.setPaused(false);
        const quietSlot = COMMAND_SCORE_MIX_PROFILES[request.commandId].quiet;
        const track = resolveCampaignScoreTrack(quietSlot.primaryTrackId);
        activeTrackTitle = track?.title ?? 'Quiet District';
        campaignAudio.playMissionScore(request.commandId, 'quiet');
        void (async () => {
          const store = await loadStoreSafe();
          const started = startCampaignRun(store, {
            commandId: request.commandId,
            kind: request.kind,
            scenarioId: request.scenarioId,
            runId: `${request.scenarioId}-${Date.now().toString(36)}`,
            difficulty: request.difficulty,
            timestampIso: new Date().toISOString(),
          });
          await persistStoreSafe(started.store);
        })();
      },
      onAbandonSideJob: (sideJobId) => {
        engine.abandonSideJob(sideJobId, 'cancelled');
        campaignHud?.sync();
      },
      onRetryCheckpoint: (checkpointId) => {
        outcomeHandled = false;
        engine.retryFromCheckpoint(checkpointId, sim as unknown as CampaignSimAdapter);
        host.setPaused(false);
        campaignHud?.sync();
      },
      onFreshRestart: () => {
        if (activeRequest) {
          void launch({ ...activeRequest, mode: 'clean_restart_chapter' });
        }
      },
      onProceed: () => {
        const currentReq = activeRequest;
        teardown();
        host.setPaused(true);
        if (currentReq && currentReq.kind === 'mission' && currentReq.chapterIndex < 9) {
          const cmd = getCampaignCommand(currentReq.commandId);
          const nextIdx = (currentReq.chapterIndex + 1) as CampaignMissionIndex;
          const nextMission = cmd.missions.find((m) => m.index === nextIdx);
          if (nextMission) {
            void launch({
              ...currentReq,
              scenarioId: nextMission.id,
              chapterIndex: nextIdx,
              mode: 'continue_briefing',
              isReplay: false,
              activePlans: nextMission.chapterPlans,
              restrictedComparedToStanding: false,
            });
            return;
          }
        }
        void host.openCampaignDesk();
      },
      onReplay: () => {
        if (activeRequest) {
          void launch({ ...activeRequest, mode: 'replay_mission', isReplay: true });
        }
      },
      onReturnToDesk: () => {
        teardown();
        host.setPaused(true);
        void host.openCampaignDesk();
      },
    });
    campaignHud.sync();
  };

  async function launch(request: CampaignLaunchRequest): Promise<void> {
    teardown();
    const seq = ++launchSeq;
    active = true;
    activeRequest = request;
    activeTrackTitle = 'The Number Nine';
    outcomeHandled = false;
    recordedBriefings = [];
    viewedBroadcastIdsThisRun = [];
    const initialAudio = host.getAudioSettings?.();
    if (initialAudio) syncAudioSettings(initialAudio);
    host.setSkirmishMusicSuppressed?.(true);

    const store = await loadStoreSafe();
    if (seq !== launchSeq) return;

    const commandProfile = store.commands[request.commandId];
    const wasAlreadyCompleted =
      request.kind === 'mission'
        ? commandProfile.completedMissionIds.includes(request.scenarioId as CampaignMissionId)
        : false;
    const dueBroadcasts = resolveBroadcastsBeforeLaunch(request, commandProfile.viewedBroadcastIds);

    const seed = hashSeed(`${request.commandId}:${request.scenarioId}:${request.difficulty}`);
    const { map, scenarioDef, missionDef, nextMissionTitle } = buildCampaignMapAndScenario(request, seed);
    activeMissionDef = missionDef;

    host.closeFrontMenu();

    const sim = host.startCampaignMatch({
      request,
      map,
      scenarioDef,
      aiFaction: RIVAL_FACTION_BY_COMMAND[request.commandId],
      aiDifficulty: mapCampaignDifficultyToAi(request.difficulty),
      seed,
      startPaused: true,
    });
    if (seq !== launchSeq || !sim) {
      teardown();
      return;
    }

    const resolvedPlans =
      missionDef?.chapterPlans ??
      (request.kind === 'mission'
        ? buildChapterPlansForMission(request.commandId, request.chapterIndex)
        : request.activePlans);
    const detachmentOnly =
      request.kind === 'home_visit' ||
      (request.kind === 'mission' && request.chapterIndex === 1 && resolvedPlans.maxYardTier === 0);
    const rosterPolicy = createCampaignChapterRosterFromPlans(request.commandId, request.chapterIndex, resolvedPlans, {
      detachmentOnly,
    });
    attachCampaignChapterRoster(sim, rosterPolicy);

    playBroadcastQueue(dueBroadcasts, request.commandId, seq, () => {
      mountCampaignHud(sim, request, missionDef, nextMissionTitle, wasAlreadyCompleted, seq);
    });
  }

  const handleSessionOutcome = (status: 'victory' | 'defeat', sim: CampaignLiveSimHandle): void => {
    if (outcomeHandled || !activeRequest) return;
    outcomeHandled = true;
    host.setPaused(true);

    const req = activeRequest;
    const durationSec = Math.max(1, Math.round(sim.time ?? 1));
    if (status === 'victory') {
      void (async () => {
        const store = await loadStoreSafe();
        const ts = new Date().toISOString();
        if (req.kind === 'mission') {
          const res = recordMissionVictory(store, {
            missionId: req.scenarioId as CampaignMissionId,
            commandId: req.commandId,
            difficulty: req.difficulty,
            durationSec,
            viewedBroadcastIds: viewedBroadcastIdsThisRun,
            timestampIso: ts,
          });
          await persistStoreSafe(res.store);
        } else if (req.kind === 'home_visit') {
          const res = recordHomeVisitChoice(store, {
            visitId: req.scenarioId as CampaignHomeVisitId,
            commandId: req.commandId,
            choiceId: 'completed',
            timestampIso: ts,
          });
          await persistStoreSafe(res.store);
        }
      })();
      campaignHud?.sync({ broadcastBriefings: recordedBriefings });
      campaignHud?.openDebrief();
    } else {
      campaignHud?.sync({ broadcastBriefings: recordedBriefings });
      campaignHud?.openDefeat();
    }
  };

  const syncFrame = (sim: CampaignLiveSimHandle | null, dtSec: number): void => {
    if (!active || !sim || !sim.campaignRuntime) return;
    syncAccumSec += dtSec;
    const tick = sim.tick ?? 0;
    if (tick !== lastSyncedTick || syncAccumSec >= 0.12) {
      lastSyncedTick = tick;
      syncAccumSec = 0;
      campaignHud?.sync({ broadcastBriefings: recordedBriefings });
    }
    const outcome = sim.campaignRuntime.getState().outcome;
    if (!outcomeHandled && (outcome === 'victory' || outcome === 'defeat')) {
      handleSessionOutcome(outcome, sim);
    }
  };

  const restartCurrentChapter = async (): Promise<void> => {
    if (!activeRequest) return;
    await launch({
      ...activeRequest,
      mode: 'clean_restart_chapter',
      activePlans: activeMissionDef?.chapterPlans ?? activeRequest.activePlans,
    });
  };

  const returnToCampaignDesk = (): void => {
    teardown();
    host.setPaused(true);
    void host.openCampaignDesk();
  };

  const getMenuSubtitle = (): string | null => {
    if (!active || !activeRequest) return null;
    const cmd = getCampaignCommand(activeRequest.commandId);
    const cmdName = cmd.name.toUpperCase();
    if (activeMissionDef) {
      return `CHAPTER ${activeMissionDef.index} · ${activeMissionDef.title.toUpperCase()} · ${cmdName}`;
    }
    if (activeRequest.kind === 'home_visit') {
      const visit = getCampaignHomeVisit(activeRequest.scenarioId as CampaignHomeVisitId);
      const label = visit ? visit.title.toUpperCase() : cmd.home.title.toUpperCase();
      return `${label} · ${cmdName}`;
    }
    return `${CAMPAIGN_CATALOG.ending.title.toUpperCase()} · ${cmdName}`;
  };

  return {
    launch,
    restartCurrentChapter,
    returnToCampaignDesk,
    getMenuSubtitle,
    syncFrame,
    syncAudioSettings,
    getActiveTrackTitle: () => (active ? activeTrackTitle : null),
    isActive: () => active,
    isOverlayBlockingInput: () => stageOpen || Boolean(campaignHud && activeMissionDef !== undefined && outcomeHandled),
    teardown,
  };
}
