/**
 * Live Browser & Desktop Campaign Session Controller (`src/ui/campaignSession.ts`).
 *
 * Bridges the Campaign Command Desk (`src/ui/frontCampaign.ts`) to the live WebGL2
 * Simulation, intact-Vesper Living Surface renderer, Broadcast/Opening Film stage
 * (`src/ui/campaignBroadcast.ts`), Campaign HUD & Briefing Book (`src/ui/campaignHud.ts`),
 * Walkable Home Visit & Day-12 Finale interactive panels (`src/ui/campaignInteractivePanels.ts`),
 * Vesper Street Archive Drawer (`src/ui/campaignArchive.ts`), live radio/voice/chime/score
 * feed (`src/engine/campaign/liveAudioBridge.ts` + `src/game/campaign/narrative/liveRadioFeed.ts`),
 * chapter roster policy (`src/game/campaign/chapterRoster.ts`), and isolated campaign
 * profile storage (`src/game/storageManager.ts`).
 */

import { mapCampaignDifficultyToAi } from '../game/campaign/finale/pentadSkirmish.js';
import { campaignRival } from '../game/campaign/runtime/opposition.js';
import { sideJobStory } from '../game/campaign/runtime/sideJobStories.js';
import { legendBadge } from './legendHud.js';
import {
  captureCampaignCheckpointBundle,
  restoreCampaignCheckpointBundle,
  serializeCampaignCheckpointBundle,
  verifyCampaignCheckpointBundle,
  type CampaignCheckpointSimLike,
} from '../game/campaign/checkpoints.js';
import { VOICE_LINE_BY_ID } from '../engine/campaign/voiceCatalog.js';
import {
  createCampaignLiveAudioPlayer,
  type CampaignAudioVolumes,
  type CampaignDistrictAmbienceKind,
  type CampaignLiveAudioPlayer,
  type CampaignLiveScoreRole,
} from '../engine/campaign/liveAudioBridge.js';
import {
  createArchiveLedgerFromProfile,
  syncArchiveLedgerToProfile,
  type ArchiveEncounterLedger,
} from '../game/campaign/archive/index.js';
import {
  CampaignBroadcastPlayer,
  resolveBroadcastScript,
  type BroadcastBriefingRecord,
} from '../game/campaign/broadcasts/index.js';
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
import { didJuneDriveLimousine } from '../game/campaign/content/aurelia/home.js';
import { homeMapForVisit } from '../game/campaign/content/homeMaps.js';
import { loadAuthoredCampaignMissionMap, loadLastLiftCampaignMap } from '../game/campaign/content/index.js';
import type { FractureHorizonState } from '../game/campaign/finale/index.js';
import { getHomeFavorsForMission, getHomeOutingSpec, openHomeSessionFromStore } from '../game/campaign/homes/index.js';
import type { CampaignKnowledgeSimLike } from '../game/campaign/knowledgeGate.js';
import {
  buildFoWSafeKnowledgeAndCaptions,
  resolveDiscoveryDispatch,
  resolveMissionOpeningDispatches,
  resolveObjectiveEventDispatch,
  type LiveCampaignRadioDispatch,
  type LiveRadioFeedItemInput,
} from '../game/campaign/narrative/liveRadioFeed.js';
import {
  createFreshCampaignProfileStore,
  declineHomeVisit,
  recordHomeVisitChoice,
  recordLastFreightCard,
  recordMissionVictory,
  recordWorldPrologue,
  resolveHistoricalChapterPlans,
  startCampaignRun,
  updateActiveRunCheckpoint,
  type CampaignCommandProfileRecord,
  type CampaignDiscoveryRecord,
  type CampaignProfileStore,
} from '../game/campaign/profiles.js';
import { authoringScenario } from '../game/campaign/runtime/liveMissionBuilder.js';
import {
  CampaignScenarioEngine,
  buildLiveCampaignScenarioDef,
  buildLiveEndingScenarioDef,
  buildLiveHomeVisitScenarioDef,
  resolveCampaignCellWorldCenter,
  type CampaignScenarioRuntimeDef,
  type CampaignSimAdapter,
} from '../game/campaign/runtime/index.js';
import {
  CAMPAIGN_ENDING_ID,
  SURVEY_GRID_COORDS,
  buildChapterPlansForMission,
  type CampaignBroadcastId,
  type CampaignCommandId,
  type CampaignDifficultyId,
  type CampaignHomeVisitId,
  type CampaignMissionDef,
  type CampaignMissionId,
  type CampaignMissionIndex,
  type SurveyGridCoord,
} from '../game/campaign/types.js';
import { loadCampaignMap, type CampaignGameMap } from '../game/map/campaign/index.js';
import type { CampaignProfilePersistenceLoadResult, StorageManager } from '../game/storageManager.js';
import { createCampaignArchiveDrawer, type CampaignArchiveDrawer } from './campaignArchive.js';
import { CampaignCoach, type CampaignControls } from './campaignCoach.js';
import type { ProloguePlayback } from './campaignPrologue.js';
import { factionOpening, missionClosingScenes, playCampaignStory, type StoryScene } from './campaignStory.js';
import { CampaignPictures } from './campaignPictures.js';
import { createCampaignBroadcastStage, type CampaignBroadcastStage } from './campaignBroadcast.js';
import { createCampaignHudController, type CampaignHudController } from './campaignHud.js';
import {
  createCampaignInteractivePanels,
  type CampaignInteractivePanelsController,
  type InteractiveSimLike,
} from './campaignInteractivePanels.js';
import { buildArchiveReaderContextForProfile, type CampaignLaunchRequest } from './frontCampaign.js';
import { prefersReducedMotion } from './introSettings.js';

export interface CampaignMatchLaunchPayload {
  readonly request: CampaignLaunchRequest;
  readonly map: CampaignGameMap;
  readonly scenarioDef: CampaignScenarioRuntimeDef;
  readonly aiFaction: CampaignCommandId;
  readonly aiDifficulty: 'easy' | 'normal' | 'hard';
  readonly seed: number;
  readonly startPaused: boolean;
  readonly enableAI: false;
}

export interface CampaignLiveSimHandle {
  readonly tick?: number;
  readonly time?: number;
  readonly tileSize?: number;
  readonly gameOver?: boolean;
  readonly campaignRuntime?: CampaignScenarioEngine | null;
  readonly fog?: {
    readonly isWorldVisible?: (wx: number, wz: number) => boolean;
    readonly isWorldExplored?: (wx: number, wz: number) => boolean;
    readonly isVisible?: (tx: number, tz: number) => boolean;
    readonly isExplored?: (tx: number, tz: number) => boolean;
  } | null;
  readonly units?: ReadonlyArray<{
    readonly id: number;
    readonly team: number;
    readonly x: number;
    readonly z: number;
    readonly hp: number;
    readonly maxHp?: number;
    readonly dead?: boolean;
  }>;
  readonly buildings?: ReadonlyArray<{
    readonly id: number;
    readonly team: number;
    readonly x: number;
    readonly z: number;
    readonly hp: number;
  }>;
  readonly issueMove?: (unitIds: number | number[], wx: number, wz: number) => void;
}

export interface CampaignSessionHost {
  readonly storageManager: StorageManager;
  readonly parentEl?: HTMLElement | null;
  readonly closeFrontMenu: () => void;
  readonly openCampaignDesk: (commandId?: CampaignCommandId) => void | Promise<void>;
  readonly setPaused: (paused: boolean) => void;
  readonly setSkirmishMusicSuppressed?: (suppressed: boolean) => void;
  readonly setHorizonState?: (state: FractureHorizonState) => void;
  readonly getAudioSettings?: () => CampaignAudioVolumes;
  readonly startPentadSkirmish?: (command: CampaignCommandId, difficulty: CampaignDifficultyId) => void;
  /** Fetches the models only campaign maps use. A match must not start without them. */
  readonly loadCampaignModels?: () => Promise<void>;
  readonly startCampaignMatch: (payload: CampaignMatchLaunchPayload) => CampaignLiveSimHandle | null;
  readonly getSim: () => CampaignLiveSimHandle | null;
  readonly getControls?: () => CampaignControls;
  readonly focusLocation?: (x: number, z: number) => void;
  readonly isReducedMotion?: () => boolean;
  readonly isSoundCaptionsEnabled?: () => boolean;
  readonly onSoundCaptionsChange?: (enabled: boolean) => void;
}

export interface CampaignSessionController {
  observeCommand(cmd: string, payload?: Record<string, unknown>): void;
  launch(request: CampaignLaunchRequest): Promise<void>;
  restartCurrentChapter(): Promise<void>;
  returnToCampaignDesk(): void;
  getMenuSubtitle(): string | null;
  setPaused(paused: boolean): void;
  syncFrame(sim: CampaignLiveSimHandle | null, dtSec: number): void;
  syncAudioSettings(settings: CampaignAudioVolumes): void;
  syncAccessibilitySettings(settings: {
    readonly soundCaptionsEnabled?: boolean;
    readonly reducedMotion?: boolean;
  }): void;
  getActiveTrackTitle(): string | null;
  changeTrack?(direction: -1 | 1): boolean;
  isActive(): boolean;
  isOverlayBlockingInput(): boolean;
  teardown(): void;
}

type CheckpointStatus = 'fresh' | 'restored' | 'outdated';

const LIVE_CAPTION_LINGER_SEC = 8.5;

function hashSeed(input: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return (h % 900_000) + 10_000;
}

function resolvePostChapterHomeVisitId(
  commandId: CampaignCommandId,
  chapterIndex: CampaignMissionIndex
): CampaignHomeVisitId | null {
  if (chapterIndex === 1) return `${commandId}-visit-1` as CampaignHomeVisitId;
  if (chapterIndex === 4) return `${commandId}-visit-2` as CampaignHomeVisitId;
  if (chapterIndex === 7) return `${commandId}-visit-3` as CampaignHomeVisitId;
  return null;
}

function resolveNextChapterAfterHomeVisit(visitId: CampaignHomeVisitId): CampaignMissionIndex {
  if (visitId.endsWith('-visit-1')) return 2;
  if (visitId.endsWith('-visit-2')) return 5;
  return 8;
}

function resolveDistrictAmbienceKind(request: CampaignLaunchRequest): CampaignDistrictAmbienceKind {
  if (request.kind === 'ending') return 'joint_yard';
  if (request.kind === 'home_visit') return 'home';
  if (request.commandId === 'ironbloom') return 'foundry';
  return 'street';
}

function resolveBroadcastsBeforeLaunch(
  request: CampaignLaunchRequest,
  viewedBroadcastIds: readonly CampaignBroadcastId[]
): CampaignBroadcastId[] {
  if (request.isReplay || request.kind !== 'mission') return [];
  if (request.mode === 'resume_checkpoint' || request.mode === 'resume_interrupted') return [];
  const viewed = new Set(viewedBroadcastIds);
  const due: CampaignBroadcastId[] = [];
  if (request.chapterIndex === 5 && !viewed.has('broadcast-2-after-four')) {
    due.push('broadcast-2-after-four');
  } else if (request.chapterIndex === 7 && !viewed.has('broadcast-3-public-hearing')) {
    due.push('broadcast-3-public-hearing');
  }
  return due;
}

function buildCampaignMapAndScenario(
  request: CampaignLaunchRequest,
  commandProfile: CampaignCommandProfileRecord,
  seed: number
): {
  map: CampaignGameMap;
  scenarioDef: CampaignScenarioRuntimeDef;
  missionDef: CampaignMissionDef | null;
  nextMissionTitle: string | null;
} {
  const cmd = getCampaignCommand(request.commandId);
  if (request.kind === 'mission') {
    const missionId = request.scenarioId as CampaignMissionId;
    const missionDef = getCampaignMission(missionId);
    if (!missionDef) {
      throw new Error(`Unknown campaign mission "${missionId}".`);
    }
    const map = loadAuthoredCampaignMissionMap(missionId, { seed });
    const favorEffects = getHomeFavorsForMission(commandProfile, missionId);
    const scenarioDef = buildLiveCampaignScenarioDef(missionDef, map, {
      favorEffects,
      storyFlags: commandProfile.localStoryFlags,
    });

    const postVisitId = !request.isReplay ? resolvePostChapterHomeVisitId(request.commandId, missionDef.index) : null;
    const postVisitState = postVisitId ? commandProfile.homeVisitStates[postVisitId] : null;
    if (postVisitId && (postVisitState === 'locked' || postVisitState === 'available')) {
      const visitDef = getCampaignHomeVisit(postVisitId);
      return {
        map,
        scenarioDef,
        missionDef,
        nextMissionTitle: visitDef ? `${cmd.home.title} · ${visitDef.title}` : null,
      };
    }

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
    const map = loadCampaignMap(homeMapForVisit(visitId), { seed });
    const scenarioDef = buildLiveHomeVisitScenarioDef(request.commandId, visitId, map);
    const nextIdx = resolveNextChapterAfterHomeVisit(visitId);
    const nextChapter = cmd.missions.find((m) => m.index === nextIdx) ?? null;
    return {
      map,
      scenarioDef,
      missionDef: null,
      nextMissionTitle: !request.isReplay && nextChapter ? `Chapter ${nextChapter.index} · ${nextChapter.title}` : null,
    };
  }

  // Day-12 Finale: bespoke 55x50 Pentad Joint Yard (`last-lift`)
  const map = loadLastLiftCampaignMap(request.commandId, { seed });
  return {
    map,
    scenarioDef: buildLiveEndingScenarioDef(request.commandId, map),
    missionDef: null,
    nextMissionTitle: null,
  };
}

function collectCellWorldCenters(
  map: CampaignGameMap
): Partial<Readonly<Record<SurveyGridCoord, { readonly x: number; readonly z: number }>>> {
  const out: Partial<Record<SurveyGridCoord, { readonly x: number; readonly z: number }>> = {};
  for (const coord of SURVEY_GRID_COORDS) {
    const pos = resolveCampaignCellWorldCenter(map, coord);
    if (pos) out[coord] = pos;
  }
  return out;
}

function collectFogCoordVisibility(
  sim: CampaignLiveSimHandle,
  cellCenters: Partial<Readonly<Record<SurveyGridCoord, { readonly x: number; readonly z: number }>>>
): {
  readonly visibleCoords: ReadonlySet<SurveyGridCoord>;
  readonly exploredCoords: ReadonlySet<SurveyGridCoord>;
} {
  const visible = new Set<SurveyGridCoord>();
  const explored = new Set<SurveyGridCoord>();
  const fog = sim.fog;
  if (!fog) return { visibleCoords: visible, exploredCoords: explored };

  for (const coord of SURVEY_GRID_COORDS) {
    const pos = cellCenters[coord];
    if (!pos) continue;
    const isVis = Boolean(fog.isWorldVisible?.(pos.x, pos.z));
    const isExp = isVis || Boolean(fog.isWorldExplored?.(pos.x, pos.z));
    if (isVis) visible.add(coord);
    if (isExp) explored.add(coord);
  }
  return { visibleCoords: visible, exploredCoords: explored };
}

function evaluateDynamicScoreRole(sim: CampaignLiveSimHandle): CampaignLiveScoreRole {
  const units = sim.units ?? [];
  const fog = sim.fog;
  const friendly: Array<{ x: number; z: number; damaged: boolean }> = [];
  const visibleHostiles: Array<{ x: number; z: number }> = [];

  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (!u || u.dead || u.hp <= 0) continue;
    if (u.team === 0) {
      friendly.push({
        x: u.x,
        z: u.z,
        damaged: typeof u.maxHp === 'number' && u.maxHp > 0 && u.hp < u.maxHp * 0.92,
      });
    } else if (!fog?.isWorldVisible || fog.isWorldVisible(u.x, u.z)) {
      visibleHostiles.push({ x: u.x, z: u.z });
    }
  }

  if (visibleHostiles.length === 0) return 'quiet';

  for (let i = 0; i < friendly.length; i++) {
    const f = friendly[i];
    for (let j = 0; j < visibleHostiles.length; j++) {
      const h = visibleHostiles[j];
      const d = Math.hypot(f.x - h.x, f.z - h.z);
      if (d <= 24 || (f.damaged && d <= 36)) {
        return 'battle';
      }
    }
  }
  return 'pressure';
}

export function createCampaignSessionController(host: CampaignSessionHost): CampaignSessionController {
  let active = false;
  let activeRequest: CampaignLaunchRequest | null = null;
  let activeMissionDef: CampaignMissionDef | null = null;
  let activeMap: CampaignGameMap | null = null;
  let activeCellCenters: Partial<Readonly<Record<SurveyGridCoord, { readonly x: number; readonly z: number }>>> = {};
  let activeBriefedCoords: ReadonlySet<SurveyGridCoord> = new Set();
  let broadcastStage: CampaignBroadcastStage | null = null;
  let broadcastPlayer: CampaignBroadcastPlayer | null = null;
  let campaignHud: CampaignHudController | null = null;
  let interactivePanels: CampaignInteractivePanelsController | null = null;
  let archiveDrawer: CampaignArchiveDrawer | null = null;
  let unsubRuntimeEvents: (() => void) | null = null;

  const campaignAudio: CampaignLiveAudioPlayer = createCampaignLiveAudioPlayer();
  let recordedBriefings: BroadcastBriefingRecord[] = [];
  let viewedBroadcastIdsThisRun: CampaignBroadcastId[] = [];
  let activeRadioItems: Array<{
    readonly item: LiveRadioFeedItemInput;
    readonly expiresAtWallSec: number;
  }> = [];
  let knownObjectiveStatus = new Map<string, string>();
  let knownSideStatus: string | undefined;
  let wallClockSec = 0;
  let scoreEvalAccumSec = 0;
  let currentScoreRole: CampaignLiveScoreRole = 'quiet';
  let deployedLive = false;
  let outcomeHandled = false;
  let lastSyncedTick = -1;
  let syncAccumSec = 0;
  const resolveReducedMotion = (): boolean => host.isReducedMotion?.() ?? prefersReducedMotion();
  let coach: CampaignCoach | null = null;
  let coachAccum = 0;
  let stageOpen = false;
  let stopStory: (() => void) | null = null;
  let returnCommand: CampaignCommandId | undefined;
  let closingScenes: StoryScene[] = [];
  let closingPictures: CampaignPictures | undefined;

  // The session owns cutscenes, never the simulation. Closing, restarting or
  // returning to the desk cancels both the media and its pending continuation.
  const tell = (scenes: StoryScene[], done: () => void, prepared?: CampaignPictures, prologue?: ProloguePlayback) => {
    const parent = host.parentEl ?? (typeof document !== 'undefined' ? document.body : null);
    if (!parent || !scenes.length || typeof requestAnimationFrame !== 'function') {
      prepared?.clear();
      done();
      return;
    }
    stageOpen = true;
    stopStory = playCampaignStory(
      parent,
      campaignAudio,
      scenes,
      resolveReducedMotion(),
      () => {
        stopStory = null;
        stageOpen = false;
        done();
      },
      prepared,
      !deployedLive ? { label: 'Back to factions', back: () => returnToCampaignDesk() } : undefined,
      prologue
    );
  };
  let launchSeq = 0;

  const resolveSoundCaptions = (): boolean => Boolean(host.isSoundCaptionsEnabled?.());

  const teardownOverlays = (): void => {
    closingPictures?.clear();
    closingPictures = undefined;
    closingScenes = [];
    coach?.dispose();
    coach = null;
    stopStory?.();
    stopStory = null;
    stageOpen = false;
    if (unsubRuntimeEvents) {
      unsubRuntimeEvents();
      unsubRuntimeEvents = null;
    }
    if (broadcastStage) {
      broadcastStage.dispose();
      broadcastStage = null;
    }
    if (interactivePanels) {
      interactivePanels.dispose();
      interactivePanels = null;
    }
    if (archiveDrawer) {
      archiveDrawer.dispose();
      archiveDrawer = null;
    }
    if (campaignHud) {
      campaignHud.dispose();
      campaignHud = null;
    }
    broadcastPlayer = null;
  };

  const syncAccessibilitySettings = (acc: {
    readonly soundCaptionsEnabled?: boolean;
    readonly reducedMotion?: boolean;
  }): void => {
    if (acc.reducedMotion !== undefined) {
      campaignHud?.setReducedMotion(Boolean(acc.reducedMotion));
    }
    if (acc.soundCaptionsEnabled !== undefined && campaignHud) {
      const enabled = Boolean(acc.soundCaptionsEnabled);
      campaignHud.setShowCaptionsToggle(enabled);
      campaignHud.toggleCaptions(enabled, true);
    }
  };

  const syncAudioSettings = (settings: CampaignAudioVolumes): void => {
    campaignAudio.setVolumes(settings);
    if (settings.muted !== undefined) {
      campaignAudio.setMuted(Boolean(settings.muted));
    }
    if (settings.musicMuted !== undefined) {
      campaignAudio.setMusicMuted(Boolean(settings.musicMuted));
    }
  };

  const setPaused = (paused: boolean): void => {
    if (!active) return;
    const inCeremonyOrBriefing =
      stageOpen ||
      outcomeHandled ||
      !deployedLive ||
      Boolean(interactivePanels?.isModalBlockingInput()) ||
      Boolean(campaignHud && campaignHud.surface !== 'live');
    campaignAudio.setPaused(Boolean(paused) && !inCeremonyOrBriefing);
  };

  const teardown = (): void => {
    launchSeq++;
    campaignAudio.setPaused(false);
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
    activeMap = null;
    activeCellCenters = {};
    activeBriefedCoords = new Set();
    recordedBriefings = [];
    viewedBroadcastIdsThisRun = [];
    activeRadioItems = [];
    knownObjectiveStatus = new Map();
    wallClockSec = 0;
    scoreEvalAccumSec = 0;
    currentScoreRole = 'quiet';
    deployedLive = false;
    outcomeHandled = false;
    lastSyncedTick = -1;
    syncAccumSec = 0;
  };

  // A fast deploy, checkpoint and debrief can all occur before IndexedDB returns.
  // Order the complete read/modify/write operations, including transitions to the desk.
  let pendingWrite = Promise.resolve();
  const enqueueWrite = (task: () => Promise<void>) => {
    pendingWrite = pendingWrite.then(task).catch((err: unknown) => {
      console.warn('Campaign progress could not be saved', err instanceof Error ? err.name : 'StorageError');
    });
  };
  const showDesk = async () => {
    const seq = launchSeq;
    await pendingWrite;
    if (seq === launchSeq) await host.openCampaignDesk(returnCommand);
  };

  const loadStoreSafe = async (): Promise<CampaignProfileStore> => {
    try {
      const loaded: CampaignProfilePersistenceLoadResult = await host.storageManager.loadCampaignProfiles({
        markInterruptedRuns: false,
      });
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

  const openInMatchArchiveDrawer = async (): Promise<void> => {
    if (!activeRequest || typeof document === 'undefined') return;
    const req = activeRequest;
    await pendingWrite;
    const store = await loadStoreSafe();
    if (!active || activeRequest !== req) return;

    const parentEl = host.parentEl ?? document.getElementById('app') ?? document.body;
    if (!archiveDrawer) {
      archiveDrawer = createCampaignArchiveDrawer({
        parentEl,
        playRecording: campaignAudio.playRecording,
        onLedgerChange: (nextLedger: ArchiveEncounterLedger) => {
          enqueueWrite(async () => {
            const latest = await loadStoreSafe();
            const synced = syncArchiveLedgerToProfile(latest, nextLedger, new Date().toISOString());
            if (synced.addedIds.length > 0) {
              await persistStoreSafe(synced.store);
            }
          });
        },
      });
    }
    const profile = store.commands[req.commandId];
    const ledger = createArchiveLedgerFromProfile(profile, { timestampIso: new Date().toISOString() });
    const context = buildArchiveReaderContextForProfile(profile);
    archiveDrawer.open(
      ledger,
      req.isReplay && req.kind === 'mission'
        ? { ...context, replayMissionId: req.scenarioId as CampaignMissionId }
        : context
    );
  };

  const emitLiveRadioDispatch = (
    dispatch: LiveCampaignRadioDispatch,
    sim: CampaignLiveSimHandle | null,
    opts?: { readonly playAudio?: boolean; readonly requiresSight?: boolean }
  ): void => {
    const recording = dispatch.voiceCueId ? VOICE_LINE_BY_ID.get(dispatch.voiceCueId) : null;
    if (recording) dispatch = { ...dispatch, text: recording.silentEquivalent.fullText };
    const tick = sim?.tick ?? 0;
    const timeSec = sim?.time ?? 0;
    // Deduplicate identical dispatch IDs already active in the strip
    activeRadioItems = activeRadioItems.filter((entry) => entry.item.dispatch.id !== dispatch.id);
    activeRadioItems.push({
      item: {
        dispatch,
        emittedAtTick: tick,
        emittedAtSimSec: timeSec,
        requiresSight: opts?.requiresSight,
      },
      expiresAtWallSec: wallClockSec + Math.max(LIVE_CAPTION_LINGER_SEC, (recording?.durationMs ?? 0) / 1000 + 0.5),
    });
    if (activeRadioItems.length > 6) {
      activeRadioItems = activeRadioItems.slice(activeRadioItems.length - 6);
    }

    if (opts?.playAudio !== false) {
      if (dispatch.voiceCueId) {
        campaignAudio.playVoiceLine(dispatch.voiceCueId);
      }
      if (dispatch.sfxCueId) {
        campaignAudio.playCue(dispatch.sfxCueId);
      }
    }
  };

  const syncHudWithFoWRadio = (
    sim: CampaignLiveSimHandle,
    extra?: {
      readonly newlyGrantedPlans?: Parameters<CampaignHudController['sync']>[0] extends infer P
        ? P extends { newlyGrantedPlans?: infer G }
          ? G
          : never
        : never;
    }
  ): void => {
    if (!campaignHud || !activeRequest) return;
    activeRadioItems = activeRadioItems.filter((entry) => entry.expiresAtWallSec > wallClockSec);
    const { visibleCoords, exploredCoords } = collectFogCoordVisibility(sim, activeCellCenters);
    const projected = buildFoWSafeKnowledgeAndCaptions({
      scenarioId: activeRequest.scenarioId,
      commandId: activeRequest.commandId,
      dispatches: activeRadioItems.map((entry) => entry.item),
      visibleCoords,
      exploredCoords,
      briefedCoords: activeBriefedCoords,
      sim: sim as unknown as CampaignKnowledgeSimLike,
      viewerTeam: 0,
      tick: sim.tick ?? 0,
      timeSec: sim.time ?? 0,
      cellCenters: activeCellCenters,
    });
    campaignHud.sync({
      broadcastBriefings: recordedBriefings,
      knowledgeContext: projected.knowledgeContext,
      hudObservation: projected.hudObservation,
      captionObservation: projected.captionObservation,
      ...(extra?.newlyGrantedPlans !== undefined ? { newlyGrantedPlans: extra.newlyGrantedPlans } : {}),
    });
  };

  const playBroadcastQueue = (
    queue: readonly CampaignBroadcastId[],
    commandId: CampaignCommandId,
    store: CampaignProfileStore,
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
    campaignAudio.setPaused(false);
    const profile = store.commands[commandId];

    broadcastStage = createCampaignBroadcastStage({
      player: broadcastPlayer,
      audioPlayer: campaignAudio,
      parentEl: host.parentEl ?? (typeof document !== 'undefined' ? document.body : null),
      reducedMotion: resolveReducedMotion(),
      autoTick: true,
      navigation: { label: 'Back to factions', back: () => returnToCampaignDesk() },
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
        playBroadcastQueue(rest, commandId, store, seq, onAllComplete);
      },
    });
    broadcastStage.open(nextId, {
      commandId,
      mode: 'live',
      aureliaSpireStage: profile.completedMissionIds.includes('aurelia-07') ? 3 : 0,
      aureliaVisit2LimoDriven: didJuneDriveLimousine(profile),
    });
  };

  const mountCampaignHud = (
    sim: CampaignLiveSimHandle,
    map: CampaignGameMap,
    request: CampaignLaunchRequest,
    missionDef: CampaignMissionDef | null,
    commandProfile: CampaignCommandProfileRecord,
    nextMissionTitle: string | null,
    wasAlreadyCompleted: boolean,
    seq: number,
    checkpointStatus: CheckpointStatus
  ): void => {
    if (seq !== launchSeq) return;
    const engine = sim.campaignRuntime;
    if (!engine) return;
    if (campaignHud) {
      campaignHud.dispose();
      campaignHud = null;
    }
    if (interactivePanels) {
      interactivePanels.dispose();
      interactivePanels = null;
    }
    if (unsubRuntimeEvents) {
      unsubRuntimeEvents();
      unsubRuntimeEvents = null;
    }

    const parentEl = host.parentEl ?? (typeof document !== 'undefined' ? document.body : null);
    const cmd = getCampaignCommand(request.commandId);
    closingScenes = missionDef
      ? missionClosingScenes(missionDef, request.isReplay, didJuneDriveLimousine(commandProfile))
      : [];
    const prepareClosing = () => {
      if (!closingScenes.length || !parentEl || typeof requestAnimationFrame !== 'function') return;
      closingPictures ??= new CampaignPictures(parentEl.ownerDocument ?? document);
      closingPictures.preload(closingScenes);
    };

    const side = engine.definition.sideJobs?.[0]?.spec;
    knownSideStatus = side ? engine.getState().sideJobs[side.id]?.status : undefined;
    // Seed initial objective status map so runtime transitions emit radio transmissions once
    knownObjectiveStatus = new Map();
    for (const [objId, objState] of Object.entries(engine.getState().objectives)) {
      knownObjectiveStatus.set(objId, objState.status);
    }

    const chapterLabel = missionDef
      ? `CHAPTER ${missionDef.index} · DAY ${missionDef.day}`
      : request.kind === 'home_visit'
        ? cmd.home.title.toUpperCase()
        : 'DAY 12 · PENTAD JOINT YARD';
    const titleLabel = missionDef
      ? missionDef.title
      : request.kind === 'home_visit'
        ? (getCampaignHomeVisit(request.scenarioId as CampaignHomeVisitId)?.title ?? cmd.home.title)
        : CAMPAIGN_CATALOG.ending.title;
    const locationLabel = missionDef
      ? `${missionDef.map.location} · ${missionDef.map.districtTitle}`
      : request.kind === 'home_visit'
        ? `${cmd.home.title} · ${cmd.name}`
        : `${CAMPAIGN_CATALOG.ending.roadChoices[request.commandId].roadName} · Pentad Loading Floor`;

    interactivePanels = createCampaignInteractivePanels({
      kind: request.kind,
      isReplay: request.isReplay,
      commandId: request.commandId,
      scenarioId: request.scenarioId,
      chapterLabel,
      titleLabel,
      locationLabel,
      engine,
      map,
      sim: sim as unknown as InteractiveSimLike,
      audio: campaignAudio,
      profile: commandProfile,
      parentEl,
      reducedMotion: resolveReducedMotion(),
      onEmitRadio: (dispatch) => {
        emitLiveRadioDispatch(dispatch, sim);
        syncHudWithFoWRadio(sim);
      },
      onHorizonStateChange: (horizonState) => {
        host.setHorizonState?.(horizonState);
      },
      onOpenArchive: () => {
        void openInMatchArchiveDrawer();
      },
    });

    const restored = checkpointStatus === 'restored';
    let latestBundle = restored ? commandProfile.activeRun?.checkpointBundle : undefined;
    unsubRuntimeEvents = engine.subscribeRuntimeEvents((evt) => {
      if (seq !== launchSeq) return;
      if (evt.kind === 'discovery.recorded') {
        const discDef = engine.definition.discoveries?.find((d) => d.id === evt.payload.discoveryId);
        const dispatch = resolveDiscoveryDispatch(
          request.commandId,
          request.scenarioId,
          evt.payload.discoveryId,
          discDef?.title ?? evt.payload.discoveryId,
          discDef?.summary ?? '',
          evt.payload.coord
        );
        emitLiveRadioDispatch(dispatch, sim);
        syncHudWithFoWRadio(sim);
        return;
      }
      if (evt.kind === 'checkpoint.requested' && evt.payload.accepted && deployedLive) {
        const cp = engine.getState().checkpoints.find((entry) => entry.checkpointId === evt.payload.checkpointId);
        if (cp) {
          // Capture now, before asynchronous storage or another simulation step can change the world.
          const saved = serializeCampaignCheckpointBundle(
            captureCampaignCheckpointBundle(sim as unknown as CampaignCheckpointSimLike, {
              checkpointId: cp.checkpointId,
            })
          );
          latestBundle = saved;
          enqueueWrite(async () => {
            const latestStore = await loadStoreSafe();
            const updated = updateActiveRunCheckpoint(
              latestStore,
              request.commandId,
              cp,
              new Date().toISOString(),
              saved
            );
            await persistStoreSafe(updated);
          });
        }
      }
    });

    const openings = restored
      ? []
      : resolveMissionOpeningDispatches(request.commandId, request.scenarioId, commandProfile.localStoryFlags);
    const lead = openings[0];
    const recording = lead?.voiceCueId ? VOICE_LINE_BY_ID.get(lead.voiceCueId) : undefined;
    const playBriefing = () => {
      if (!recording || seq !== launchSeq) return;
      campaignAudio.setPaused(false);
      campaignAudio.playVoiceLine(recording.id, { interrupt: true });
    };
    campaignHud = createCampaignHudController({
      stakes: restored
        ? 'Checkpoint · ' +
          (engine.definition.checkpoints?.find((c) => c.id === request.checkpoint?.checkpointId)?.label ?? titleLabel)
        : checkpointStatus === 'outdated'
          ? 'This chapter has changed and needs a fresh deployment. Restarting replaces its checkpoint. Your victories and choices stay saved.'
          : request.mode === 'resume_checkpoint'
            ? 'This checkpoint is unavailable. Deploy starts the chapter again.'
            : undefined,
      transmission: recording
        ? { speaker: lead.speaker, text: recording.silentEquivalent.fullText, replay: playBriefing }
        : undefined,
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
      captionsEnabled: resolveSoundCaptions(),
      showCaptionsToggle: resolveSoundCaptions(),
      deferDebrief: closingScenes.length > 0 || (request.kind === 'ending' && Boolean(host.startPentadSkirmish)),
      playRecording: campaignAudio.playRecording,
      onFocusLocation: host.focusLocation
        ? (coord) => {
            const point = activeCellCenters[coord];
            if (point) host.focusLocation?.(point.x, point.z);
          }
        : undefined,
      onCaptionsToggle: (enabled) => {
        host.onSoundCaptionsChange?.(enabled);
      },
      onOpenArchive: () => {
        void openInMatchArchiveDrawer();
      },
      onDeploy: () => {
        if (seq !== launchSeq) return;
        deployedLive = true;
        prepareClosing();
        campaignAudio.setPaused(false);
        host.setPaused(false);
        currentScoreRole = 'quiet';
        campaignAudio.playCommandChime(request.commandId);
        campaignAudio.playSceneScore(request.scenarioId, request.commandId, 'quiet');
        campaignAudio.playDistrictAmbience(request.commandId, resolveDistrictAmbienceKind(request));
        for (const d of openings) {
          // The briefing already owns the first voice. Preserve the scene sound and
          // caption history on deployment without starting that take a second time.
          const spoken = d === lead && Boolean(recording);
          if (spoken && d.sfxCueId) campaignAudio.playCue(d.sfxCueId);
          emitLiveRadioDispatch(d, sim, { playAudio: !spoken });
        }
        syncHudWithFoWRadio(sim);

        if (restored) return;
        enqueueWrite(async () => {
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
        });
      },
      onAbandonSideJob: (sideJobId) => {
        engine.abandonSideJob(sideJobId, 'cancelled');
        syncHudWithFoWRadio(sim);
      },
      onRetryCheckpoint: (checkpointId) => {
        outcomeHandled = false;
        deployedLive = true;
        prepareClosing();
        if (
          !latestBundle ||
          !restoreCampaignCheckpointBundle(sim as unknown as CampaignCheckpointSimLike, latestBundle, {
            expectedMissionId: request.scenarioId,
            isRetry: true,
          }).ok
        ) {
          engine.retryFromCheckpoint(checkpointId, sim as unknown as CampaignSimAdapter);
        }
        activeRadioItems = [];
        knownObjectiveStatus = new Map(
          Object.entries(engine.getState().objectives).map(([id, obj]) => [id, obj.status])
        );
        currentScoreRole = 'quiet';
        campaignAudio.setPaused(false);
        campaignAudio.playSceneScore(request.scenarioId, request.commandId, 'quiet');
        host.setPaused(false);
        syncHudWithFoWRadio(sim);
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
        if (!currentReq) {
          void showDesk();
          return;
        }
        void (async () => {
          await pendingWrite;
          const store = await loadStoreSafe();
          const profile = store.commands[currentReq.commandId];
          const cmdDef = getCampaignCommand(currentReq.commandId);

          if (currentReq.kind === 'mission') {
            // Auto-route to newly unlocked Walkable Home Visit after Chapters 1, 4, 7 (when not replaying)
            const postVisitId = !currentReq.isReplay
              ? resolvePostChapterHomeVisitId(currentReq.commandId, currentReq.chapterIndex)
              : null;
            if (postVisitId && profile.homeVisitStates[postVisitId] === 'available') {
              await launch({
                ...currentReq,
                kind: 'home_visit',
                scenarioId: postVisitId,
                chapterIndex: currentReq.chapterIndex,
                mode: 'home_visit',
                isReplay: false,
                activePlans: resolveHistoricalChapterPlans(currentReq.commandId, currentReq.chapterIndex),
                restrictedComparedToStanding: false,
              });
              return;
            }

            if (currentReq.chapterIndex < 9) {
              const nextIdx = (currentReq.chapterIndex + 1) as CampaignMissionIndex;
              const nextMission = cmdDef.missions.find((m) => m.index === nextIdx);
              if (nextMission) {
                await launch({
                  ...currentReq,
                  kind: 'mission',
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

            if (currentReq.chapterIndex === 9) {
              await launch({
                ...currentReq,
                kind: 'ending',
                scenarioId: CAMPAIGN_ENDING_ID,
                chapterIndex: 9,
                mode: 'ending',
                isReplay: false,
              });
              return;
            }
          } else if (currentReq.kind === 'home_visit' && !currentReq.isReplay) {
            const visitId = currentReq.scenarioId as CampaignHomeVisitId;
            const nextIdx = resolveNextChapterAfterHomeVisit(visitId);
            const nextMission = cmdDef.missions.find((m) => m.index === nextIdx);
            if (nextMission && profile.unlockedMissionIds.includes(nextMission.id)) {
              await launch({
                ...currentReq,
                kind: 'mission',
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

          await host.openCampaignDesk(currentReq.commandId);
        })();
      },
      onReplay: () => {
        if (activeRequest) {
          const replayMode =
            activeRequest.kind === 'home_visit'
              ? 'replay_home_visit'
              : activeRequest.kind === 'ending'
                ? 'replay_ending'
                : 'replay_mission';
          void launch({ ...activeRequest, mode: replayMode, isReplay: true });
        }
      },
      onReturnToDesk: () => {
        teardown();
        host.setPaused(true);
        void showDesk();
      },
    });
    if (checkpointStatus === 'outdated') {
      campaignHud.btnDeploy.textContent = 'RESTART CHAPTER';
      campaignHud.btnBriefingDesk.focus();
    }
    if (missionDef && host.getControls) coach = new CampaignCoach(missionDef, campaignHud.liveRail);
    syncHudWithFoWRadio(sim);
    playBriefing();
  };

  async function launch(request: CampaignLaunchRequest): Promise<void> {
    teardown();
    const seq = ++launchSeq;
    active = true;
    activeRequest = request;
    returnCommand = request.commandId;
    outcomeHandled = false;
    deployedLive = false;
    recordedBriefings = [];
    viewedBroadcastIdsThisRun = [];
    const initialAudio = host.getAudioSettings?.();
    if (initialAudio) syncAudioSettings(initialAudio);
    host.setSkirmishMusicSuppressed?.(true);

    await pendingWrite;
    const [store, modelsReady] = await Promise.all([
      loadStoreSafe(),
      Promise.resolve(host.loadCampaignModels?.()).then(
        () => true,
        () => false
      ),
    ]);
    if (seq !== launchSeq) return;
    if (!modelsReady) {
      teardown();
      await host.openCampaignDesk(request.commandId);
      return;
    }

    const commandProfile = store.commands[request.commandId];
    if (request.mode === 'pentad_skirmish') {
      teardown();
      if (
        host.startPentadSkirmish &&
        request.kind === 'ending' &&
        commandProfile.endingCompleted &&
        commandProfile.lastFreightCard
      ) {
        host.closeFrontMenu();
        host.startPentadSkirmish(request.commandId, request.difficulty);
      } else {
        await host.openCampaignDesk(request.commandId);
      }
      return;
    }
    const wasAlreadyCompleted =
      request.kind === 'mission'
        ? commandProfile.completedMissionIds.includes(request.scenarioId as CampaignMissionId)
        : request.kind === 'home_visit'
          ? commandProfile.homeVisitStates[request.scenarioId as CampaignHomeVisitId] === 'completed' ||
            commandProfile.homeVisitStates[request.scenarioId as CampaignHomeVisitId] === 'declined'
          : commandProfile.endingCompleted;
    const dueBroadcasts = resolveBroadcastsBeforeLaunch(request, commandProfile.viewedBroadcastIds);
    // Skipping or bookmarking the prologue must never hide the first mission's evidence.
    if (request.kind === 'mission' && request.chapterIndex === 1) {
      recordedBriefings = (['opening-film', 'broadcast-1-missing-note'] as const).map(
        (id) => resolveBroadcastScript(id, request.commandId).briefing
      );
    }

    const seed = hashSeed(`${request.commandId}:${request.scenarioId}:${request.difficulty}`);
    const { map, scenarioDef, missionDef, nextMissionTitle } = buildCampaignMapAndScenario(
      request,
      commandProfile,
      seed
    );
    activeMissionDef = missionDef;
    activeMap = map;
    activeCellCenters = collectCellWorldCenters(map);

    const briefed = new Set<SurveyGridCoord>();
    for (const obj of scenarioDef.objectives) {
      if (obj.priority === 'hidden') continue;
      for (const c of obj.targetCoords ?? []) briefed.add(c);
    }
    activeBriefedCoords = briefed;

    host.closeFrontMenu();

    const sim = host.startCampaignMatch({
      request,
      map,
      scenarioDef: authoringScenario({ ...scenarioDef, difficulty: request.difficulty }),
      aiFaction: campaignRival(request.scenarioId, request.commandId),
      aiDifficulty: mapCampaignDifficultyToAi(request.difficulty),
      seed,
      startPaused: true,
      enableAI: false,
    });
    if (seq !== launchSeq || !sim) {
      teardown();
      return;
    }

    // Start every campaign map (including Day 12 white-line approach) in intact Vesper horizon until Stage 1 Fracture
    host.setHorizonState?.('intact');
    const resolvedPlans =
      missionDef?.chapterPlans ??
      (request.kind === 'mission'
        ? buildChapterPlansForMission(request.commandId, request.chapterIndex)
        : request.activePlans);
    const detachmentOnly =
      request.kind === 'home_visit' ||
      request.kind === 'ending' ||
      (request.kind === 'mission' && !map.campaign.starterBase);
    const rosterPolicy = createCampaignChapterRosterFromPlans(request.commandId, request.chapterIndex, resolvedPlans, {
      detachmentOnly,
    });
    attachCampaignChapterRoster(sim, rosterPolicy);

    let checkpointStatus: CheckpointStatus = 'fresh';
    const run = commandProfile.activeRun;
    if (request.mode === 'resume_checkpoint' && run?.scenarioId === request.scenarioId && run.checkpointBundle) {
      const checked = verifyCampaignCheckpointBundle(run.checkpointBundle, request.scenarioId);
      if (
        checked.ok &&
        checked.bundle.commandId === request.commandId &&
        checked.bundle.checkpointId === request.checkpoint?.checkpointId &&
        checked.bundle.payload.runtimeState.difficulty === request.difficulty
      ) {
        try {
          // An older field would replace the newly deployed actors and leave their objectives unwinnable.
          const encounters = sim.campaignRuntime?.getFlag('campaign:encounters');
          if (
            encounters !== undefined &&
            checked.bundle.payload.runtimeState.flags?.['campaign:encounters'] !== encounters
          ) {
            checkpointStatus = 'outdated';
          } else if (
            restoreCampaignCheckpointBundle(sim as unknown as CampaignCheckpointSimLike, checked.bundle, {
              expectedMissionId: request.scenarioId,
            }).ok
          ) {
            checkpointStatus = 'restored';
          }
        } catch {
          // A save from an incompatible simulation version must leave the profile intact.
          teardown();
          await showDesk();
          return;
        }
      }
    }
    playBroadcastQueue(dueBroadcasts, request.commandId, store, seq, () => {
      const scenes: StoryScene[] = [];
      let prologue: ProloguePlayback | undefined;
      const startScore = () => campaignAudio.playSceneScore(request.scenarioId, request.commandId, 'quiet');
      const fresh =
        request.mode !== 'resume_interrupted' &&
        request.mode !== 'resume_checkpoint' &&
        request.mode !== 'clean_restart_chapter';
      const art = request.commandId;
      if (fresh && request.kind === 'mission' && request.chapterIndex === 1) {
        scenes.push(factionOpening(art, getCampaignCommand(art).bookTitle));
        // Once started, the shared story belongs to the desk, even if the player
        // backed out midway and picked a different faction.
        if (!request.isReplay && request.mode === 'start_fresh' && store.worldPrologue === null) {
          prologue = {
            commandId: art,
            progress: null,
            save(progress) {
              if (progress === 'complete') startScore();
              enqueueWrite(async () => {
                const latest = await host.storageManager.loadCampaignProfiles({ markInterruptedRuns: false });
                if (latest.diagnostics.some((d) => d.code === 'UNSUPPORTED_SCHEMA_VERSION')) return;
                const updated = recordWorldPrologue(latest.store, progress, new Date().toISOString());
                if (updated !== latest.store) await persistStoreSafe(updated);
              });
            },
          };
        }
      } else if (fresh && request.kind === 'home_visit') {
        const visit = getCampaignHomeVisit(request.scenarioId as CampaignHomeVisitId);
        scenes.push({
          id: request.scenarioId,
          title: visit?.title ?? getCampaignCommand(art).home.title,
          art,
          commandId: request.commandId,
        });
      } else if (fresh && request.kind === 'ending') {
        scenes.push({ id: 'last-mile', title: 'The Last Mile', art: 'yard', commandId: request.commandId });
      }
      if (scenes.length && !prologue) startScore();
      tell(
        scenes,
        () =>
          mountCampaignHud(
            sim,
            map,
            request,
            missionDef,
            commandProfile,
            nextMissionTitle,
            wasAlreadyCompleted,
            seq,
            checkpointStatus
          ),
        undefined,
        prologue
      );
    });
  }

  const handleSessionOutcome = (status: 'victory' | 'defeat', sim: CampaignLiveSimHandle): void => {
    if (outcomeHandled || !activeRequest) return;
    outcomeHandled = true;
    campaignAudio.setPaused(false);
    host.setPaused(true);

    const req = activeRequest;
    currentScoreRole = 'aftermath';
    campaignAudio.playSceneScore(req.scenarioId, req.commandId, 'aftermath');

    const durationSec = Math.max(1, Math.round(sim.time ?? 1));
    const runtimeState = sim.campaignRuntime?.getState();
    const runtimeDefs = sim.campaignRuntime?.definition;

    // Collect witnessed field discoveries & completed one-time side-job reward IDs
    const witnessedDiscoveries: Array<Omit<CampaignDiscoveryRecord, 'firstWitnessedAtIso'>> = [];
    if (runtimeState && runtimeDefs?.discoveries) {
      for (const discId of runtimeState.discoveryOrder) {
        const def = runtimeDefs.discoveries.find((d) => d.id === discId);
        if (!def) continue;
        witnessedDiscoveries.push({
          id: def.id,
          kind: 'witnessed',
          title: def.title,
          summary: def.summary,
          ...(req.kind === 'mission' ? { missionId: req.scenarioId as CampaignMissionId } : {}),
          ...(req.kind === 'home_visit' ? { homeVisitId: req.scenarioId as CampaignHomeVisitId } : {}),
          coord: def.coord,
        });
      }
    }

    const paidSideJobIds: string[] = [];
    if (runtimeState && runtimeDefs?.sideJobs) {
      for (const sjDef of runtimeDefs.sideJobs) {
        const sjState = runtimeState.sideJobs[sjDef.spec.id];
        if (sjState?.status === 'completed') {
          paidSideJobIds.push(sjDef.reward?.id ?? sjDef.spec.id);
        }
      }
    }

    if (status === 'victory') {
      const viewed = [...viewedBroadcastIdsThisRun];
      enqueueWrite(async () => {
        const store = await loadStoreSafe();
        const ts = new Date().toISOString();
        if (req.kind === 'mission') {
          const storyFlagsPatch: Record<string, boolean | string | number> = {};
          // Preserve explicit outcomes for the two alternate closing readings.
          // Missing decisions must leave the existing carryover defaults alone.
          if (!req.isReplay) {
            const job = runtimeDefs?.sideJobs?.[0];
            if (job)
              storyFlagsPatch['street.' + req.scenarioId] = runtimeState?.sideJobs[job.spec.id]?.status === 'completed';
            if (req.scenarioId === 'ironbloom-01')
              storyFlagsPatch['ironbloom.laundry'] = runtimeState?.flags['ib01:tins_delivered'] === true;
            const tractors = runtimeState?.flags['rustborn.surviving_tractors'];
            if (req.scenarioId === 'rustborn-08' && typeof tractors === 'number' && Number.isFinite(tractors))
              storyFlagsPatch['rustborn.surviving_tractors'] = tractors;
          }
          const decision =
            req.scenarioId === 'ironbloom-08'
              ? 'ironbloom.venn_alive'
              : req.scenarioId === 'glassbone-02'
                ? 'glassbone.m2.rill_released'
                : null;
          if (decision && typeof runtimeState?.flags[decision] === 'boolean')
            storyFlagsPatch[decision] = runtimeState.flags[decision];
          if (req.scenarioId === 'aurelia-07') {
            storyFlagsPatch['aurelia.sovereign_spire.stage'] = 3;
          }
          const res = recordMissionVictory(store, {
            missionId: req.scenarioId as CampaignMissionId,
            commandId: req.commandId,
            difficulty: req.difficulty,
            durationSec,
            discoveries: witnessedDiscoveries,
            paidSideJobRewardIds: paidSideJobIds,
            storyFlags: storyFlagsPatch,
            viewedBroadcastIds: viewed,
            timestampIso: ts,
          });
          await persistStoreSafe(res.store);
          if (active && activeRequest === req) {
            syncHudWithFoWRadio(sim, { newlyGrantedPlans: res.grants.newlyGrantedPlans });
          }
        } else if (req.kind === 'home_visit') {
          if (req.isReplay) return;
          const visitId = req.scenarioId as CampaignHomeVisitId;
          const outing = getHomeOutingSpec(visitId);
          const rawSelected = runtimeState?.flags['home:selected_choice_id'];
          if (rawSelected === '__declined__') {
            const declined = declineHomeVisit(store, {
              visitId,
              commandId: req.commandId,
              timestampIso: ts,
            });
            await persistStoreSafe(declined.store);
          } else if (outing) {
            const validChoice = outing.choices.find((c) => c.id === rawSelected);
            if (!validChoice) return;
            try {
              const homeSession = openHomeSessionFromStore(store, req.commandId, visitId);
              const leadId = homeSession.getUnits()[0]?.id ?? 1;
              homeSession.moveUnitToZone(leadId, 'job_accept_spot');
              homeSession.acceptOuting(leadId);
              homeSession.stageOutingOutcome(validChoice.id);
              const committed = homeSession.returnAndCommitOuting(store, ts);
              await persistStoreSafe(committed.store);
            } catch {
              const fallback = recordHomeVisitChoice(store, {
                visitId,
                commandId: req.commandId,
                choiceId: validChoice.id,
                choiceSummary: validChoice.summary,
                discoveries: witnessedDiscoveries,
                timestampIso: ts,
              });
              await persistStoreSafe(fallback.store);
            }
          }
        } else if (req.kind === 'ending') {
          const road = CAMPAIGN_CATALOG.ending.roadChoices[req.commandId];
          const chosenFlag =
            runtimeState?.flags['chosen_lift_option_id'] ?? runtimeState?.flags['lift:selected_option_id'];
          const optionId =
            typeof chosenFlag === 'string' && road.options.some((o) => o.id === chosenFlag)
              ? chosenFlag
              : road.options[0].id;
          const res = recordLastFreightCard(store, {
            commandId: req.commandId,
            optionId,
            isReplay: req.isReplay,
            allowBeforeMissionNine: true,
            timestampIso: ts,
          });
          await persistStoreSafe(res.store);
          if (
            !host.startPentadSkirmish &&
            campaignHud &&
            res.profile.legendMemento &&
            !store.commands[req.commandId].legendMemento &&
            !res.wasReplay
          ) {
            legendBadge(campaignHud.debriefModal, req.commandId, { [req.commandId]: res.profile.legendMemento }, true);
          }
        }
      });
      if (req.kind === 'ending' && host.startPentadSkirmish) {
        // The manifest and the player's Legend belong to the completed
        // campaign. Finish that write before constructing a new Skirmish.
        const seq = launchSeq;
        const start = host.startPentadSkirmish;
        void pendingWrite.then(() => {
          if (seq !== launchSeq || activeRequest !== req) return;
          teardown();
          start(req.commandId, req.difficulty);
        });
        return;
      }
      syncHudWithFoWRadio(sim);
      const prepared = closingPictures;
      closingPictures = undefined;
      tell(closingScenes, () => campaignHud?.openDebrief(), prepared);
    } else {
      closingPictures?.clear();
      closingPictures = undefined;
      syncHudWithFoWRadio(sim);
      campaignHud?.openDefeat();
    }
  };

  const checkObjectiveTransitionsForRadio = (sim: CampaignLiveSimHandle): void => {
    if (!activeRequest || !sim.campaignRuntime) return;
    const engine = sim.campaignRuntime;
    const st = engine.getState();
    const job = engine.definition.sideJobs?.[0]?.spec;
    const status = job && st.sideJobs[job.id]?.status;
    if (job && status !== knownSideStatus) {
      knownSideStatus = status;
      const story = sideJobStory(engine.scenarioId, st.flags);
      if (story && status === 'completed') {
        emitLiveRadioDispatch({ id: 'radio:side:' + job.id, speaker: job.title, text: story.thanks }, sim);
      }
    }
    for (const objDef of engine.definition.objectives) {
      if (objDef.priority === 'hidden') continue;
      const curStatus = st.objectives[objDef.id]?.status;
      if (!curStatus) continue;
      const prevStatus = knownObjectiveStatus.get(objDef.id);
      if (prevStatus === curStatus) continue;
      knownObjectiveStatus.set(objDef.id, curStatus);
      if (prevStatus !== undefined && (curStatus === 'active' || curStatus === 'completed')) {
        const eventKind = curStatus === 'completed' ? 'completed' : 'activated';
        const dispatch = resolveObjectiveEventDispatch(
          activeRequest.commandId,
          activeRequest.scenarioId,
          objDef.id,
          eventKind,
          objDef.title,
          objDef.targetCoords?.[0]
        );
        emitLiveRadioDispatch(dispatch, sim);
        if (dispatch.voiceCueId === 'voice:gate47:ib01-scale') {
          const greeting = VOICE_LINE_BY_ID.get('voice:tack:ib01-hello-47');
          if (greeting)
            emitLiveRadioDispatch(
              {
                id: 'radio:gate:tack',
                speaker: 'Tack',
                text: greeting.silentEquivalent.fullText,
                voiceCueId: greeting.id,
              },
              sim
            );
        }
      }
    }
  };

  const syncFrame = (sim: CampaignLiveSimHandle | null, dtSec: number): void => {
    if (!active || !sim || !sim.campaignRuntime) return;
    wallClockSec += Math.max(0, Math.min(dtSec, 0.25));
    interactivePanels?.tick(dtSec);
    if (coach && deployedLive && !outcomeHandled && campaignHud?.surface === 'live' && host.getControls) {
      coachAccum += dtSec;
      if (coachAccum >= 0.1) {
        coachAccum = 0;
        const controls = host.getControls();
        if (campaignHud.briefingBookOpen) coach.command('book');
        let available = 0,
          selected = 0,
          buildings = 0;
        for (const unit of sim.units ?? []) {
          if (unit.team !== 0 || unit.dead || unit.hp <= 0) continue;
          available++;
          if (controls.selectedIds.includes(unit.id)) selected++;
        }
        for (const building of sim.buildings ?? []) if (building.team === 0 && building.hp > 0) buildings++;
        coach.update(controls, selected, available, buildings, sim);
      }
    }

    // Dynamic music crossfade between quiet / pressure / battle during live play
    if (
      deployedLive &&
      !outcomeHandled &&
      activeRequest?.kind === 'mission' &&
      !interactivePanels?.isModalBlockingInput()
    ) {
      scoreEvalAccumSec += dtSec;
      if (scoreEvalAccumSec >= 0.85) {
        scoreEvalAccumSec = 0;
        const desiredRole = evaluateDynamicScoreRole(sim);
        if (desiredRole !== currentScoreRole) {
          currentScoreRole = desiredRole;
          campaignAudio.playSceneScore(activeRequest.scenarioId, activeRequest.commandId, desiredRole);
        }
      }
    }

    syncAccumSec += dtSec;
    const tick = sim.tick ?? 0;
    if (tick !== lastSyncedTick || syncAccumSec >= 0.16) {
      if (tick !== lastSyncedTick && deployedLive) {
        checkObjectiveTransitionsForRadio(sim);
      }
      lastSyncedTick = tick;
      syncAccumSec = 0;
      syncHudWithFoWRadio(sim);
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

  function returnToCampaignDesk(): void {
    teardown();
    host.setPaused(true);
    void showDesk();
  }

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
    if (activeMap?.campaign.spec.id === 'last-lift') {
      return `${CAMPAIGN_CATALOG.ending.title.toUpperCase()} · PENTAD JOINT YARD · ${cmdName}`;
    }
    return `${CAMPAIGN_CATALOG.ending.title.toUpperCase()} · ${cmdName}`;
  };

  return {
    launch,
    restartCurrentChapter,
    returnToCampaignDesk,
    getMenuSubtitle,
    observeCommand: (cmd, payload) => {
      if (deployedLive && !outcomeHandled && !stageOpen) coach?.command(cmd, payload);
    },
    setPaused,
    syncFrame,
    syncAudioSettings,
    syncAccessibilitySettings,
    getActiveTrackTitle: () => (active ? (campaignAudio.getActiveTrackTitle() ?? 'The Number Nine') : null),
    isActive: () => active,
    isOverlayBlockingInput: () =>
      stageOpen ||
      Boolean(archiveDrawer?.isOpen()) ||
      Boolean(interactivePanels?.isModalBlockingInput()) ||
      Boolean(campaignHud && campaignHud.surface !== 'live'),
    teardown,
  };
}
