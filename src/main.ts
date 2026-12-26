import { cityFrame } from './game/sim/cityPresentation.js';
import { loadAgentFor, agentOrdersAllowed } from './net/agentPolicy.js';
import { offerSoloDefeat, SoloDefeatDialog } from './ui/soloDefeat.js';
/**
 * MALFUTURE Application Entry Point.
 * Bootstraps WebGL2, ComicRenderer, procedural 3D models, AudioEngine, Camera,
 * 20 Hz Simulation + AI, InputController, HUD, Minimap, and native <dialog> modals.
 */
import { createGL, uploadMesh, type CpuMeshInput } from './engine/gl.js';
import { ComicRenderer, startRendererPrograms, type RenderCameraLike } from './engine/renderer.js';
import { packModelsWhenIdle } from './engine/render/modelMeshes.js';
import { setImpactFrameReducedMotion } from './engine/render/postProcess.js';
import { setRenderFxSeeking } from './engine/render/particlePool.js';
import {
  computeVertexBounds,
  type ModelLibraryLike,
  type RenderSimulationLike,
  type RenderUiStateLike,
  type UploadedMeshLike,
} from './engine/render/programsAndBuffers.js';
import { extractSignageStateFromSim, sanitizeCallsignForSignage } from './engine/htmlSignageAtlas.js';
import { keepTrying } from './engine/pageLoader.js';
import { graphicsChipKind, readRendererName } from './engine/graphicsChip.js';
import { PerfGovernor } from './engine/perfGovernor.js';
import { FrameHold, wakeOnEvents } from './engine/frameHold.js';
import { WakeLockManager } from './engine/wakeLock.js';
import { blastCue, collectBattleActivity } from './engine/acoustics/battle.js';
import { CombatClusters } from './engine/acoustics/clusters.js';
import { MovementAudio } from './engine/movementAudio.js';
import { AudioEngine, shouldVoiceAnnounceEvent, VOICE_CUES } from './engine/audio.js';
import {
  isAlertForViewer,
  newestViewerAlertSince,
  isViewerTeam,
  shouldCombatCueHeatMusic,
  shouldPlayHudStrategySfx,
  shouldPlaySimStrategyAudio,
  type CombatCueTeams,
  type CombatMusicContext,
} from './game/visibilityHelpers.js';
import { AmbienceAudioEngine } from './engine/ambienceAudio.js';
import { MusicEngine } from './engine/music.js';
import { installCampaignFilm } from './ui/campaignFilm.js';
import { openPentad } from './ui/pentadOpening.js';
import { buildPentadSkirmish, nextOrbitalMap, PENTAD_SKIRMISH_MAP_ID } from './game/campaign/finale/pentadSkirmish.js';
import { orbitalFrontFor, crossingReport, type OrbitalFront } from './game/campaign/finale/orbitalFront.js';
import { Camera, CAMERA_DEFAULTS } from './engine/camera.js';
import {
  applyCameraPathPose,
  buildMatchIntroPath,
  findNearestDecorationLandmark,
  sampleCameraPath,
  type CameraPath,
  type CameraPose,
  type IntroMapLike,
} from './engine/cameraPath.js';
import {
  INTRO_STINGER_SKIP_FADE_SEC,
  INTRO_TITLE_START_SEC,
  INTRO_WAVE_PRE_FRONT,
  MATCH_INTRO_DURATION_SEC,
  introDayGradeAt,
  introWaveAt,
  packIntroWavePath,
} from './engine/introTimeline.js';
import {
  beginDisasterCameraPose,
  resolveDisasterCameraTakeover,
  stepDisasterCameraPose,
  type DisasterCameraPose,
  type DisasterCameraTakeover,
} from './engine/disasterCamera.js';
import {
  CINEMATIC_RETURN_GLIDE_DURATION_SEC,
  OPENING_GLIDE_DURATION_SEC,
  canCancelCameraGlide,
  createCameraGlide,
  isCameraGlideLocked,
  resolveOpeningGlideStart,
  stepCameraGlide,
  type CameraGlideState,
  type OpeningGlideMapLike,
} from './engine/cameraGlide.js';
import { buildModelsAhead, uploadModelLibrary } from './assets/modelUpload.js';
import { makeOpeningMapAhead } from './ui/openingMap.js';
import { bakePixelsAhead, carveReliefAhead } from './engine/bakedPixels.js';
import { normalizeColorblindMode, setActiveColorblindMode } from './assets/palette.js';
import {
  SIM_DT,
  FACTIONS,
  MAPS,
  SURVIVAL_MAP_BY_ID,
  NOMAD_MAP_BY_ID,
  SIEGE_MAP_BY_ID,
  GAUNTLET_MAP_BY_ID,
  BUILDINGS,
  UNITS,
  RESEARCH,
  POWERS,
  normalizeSiegeConfig,
  normalizeMonolithSiegeConfig,
  normalizeSuperweaponRaceConfig,
  normalizeNomadicConfig,
  normalizeGauntletConfig,
  getDefName,
  getHoloCueMeta,
  getSelectableMapPlayerCounts,
} from './game/config.js';
import {
  isArmyUnit,
  isGauntletCombatOrSpecialistUnit,
  isHarvesterDockUnit,
  isSalvagerDockUnit,
} from './game/tacticalGauntletSystem.js';
import { TILE_SIZE, WORLD_SIZE, clamp } from './engine/math.js';
import { type generateMap, MAPGEN_VERSION, resolveMapSeed } from './game/mapGen.js';
import { matchMap, OPENING_MAP } from './game/matchMap.js';
import { getSceneKitLore } from './game/mapObjects.js';
import { resolveSkirmishSeed } from './game/map/constants.js';
import { commandCoreOffer, queuedPopulation } from './game/sim/commandCore.js';
import { acceptsStance } from './ui/supportHud.js';
import { LEGACY_BUS_CUES } from './game/sim/economy.js';
import { Simulation, validateSavedMatchPayload, type SimUnitState } from './game/simulation.js';
import {
  dropOptimisticQueueEntry,
  isOptimisticQueueEntry,
  OPTIMISTIC_QUEUE_TTL_MS,
  pushOptimisticQueueEntry,
} from './game/sim/netSnapshotApply.js';
import { clearPendingPlacementGhost } from './engine/render/placementOverlay.js';
import { VersionMismatchError, versionRefusalMessage } from './game/versionRefusal.js';
import {
  DEFAULT_KEYBINDS,
  InputController,
  formatKeyCodeLabel,
  normalizeKeybindMap,
  createKeybindSync,
  saveKeybindMap,
  type InputAudioLike,
  type InputCameraLike,
  type InputSimLike,
  type InputUiStateLike,
} from './game/input.js';
import { VoiceCommander, type VoiceCommandResult } from './game/voiceCommander.js';
import { encodeBase64, StorageManager } from './game/storageManager.js';
import type { CampaignScenarioRuntimeDef } from './game/campaign/runtime/types.js';
import { homeView } from './game/campaign/runtime/homeView.js';
import type { CampaignGameMap } from './game/map/campaign/types.js';
import { LegendHud } from './ui/legendHud.js';
import { createCampaignSessionController, type CampaignSessionController } from './ui/campaignSession.js';
import { getCampaignHudRosterView } from './game/campaign/chapterRoster.js';
import { isCampaignDetachmentSelectionMode } from './game/campaign/runtime/index.js';
import type { SavePayloadLike } from './game/storageWorker.js';
import {
  ReplayManager,
  REPLAY_SIM_VERSION,
  resolveMatchWinner,
  KEYFRAME_INTERVAL_TICKS,
  computeSimCheckpointHash,
  type ReplayData,
  type ReplaySimLike,
} from './game/replayManager.js';
import {
  applyEnvironmentSettings,
  buildReplaySummary,
  discardPendingSimEvents as discardSimEventQueue,
  endgameSignoffCue,
  handBackSlotToHuman,
  handOffSlotToAi,
  ReplayEventTracker,
  runEnvironmentOverride,
} from './game/replaySession.js';
import { reserveButtonLabels } from './ui/domUtils.js';
import { PHONE_CARD_QUERY, takePhoneCard } from './ui/phoneCard.js';
import {
  DoomsdayCueTracker,
  HUDController,
  SiegeCueTracker,
  computeBuildShortfall,
  formatFundsToastDetail,
  getEffectiveItemCost,
  type HudSimLike,
  type PerfGovernorState,
} from './ui/hud.js';
import { alertToastOptions, unannouncedCoreCue, type AlertToastOptions } from './ui/alertStack.js';
import { MinimapController, minimapViewOptions, type MinimapCameraLike, type MinimapSimLike } from './ui/minimap.js';
import { NewSeedRematch } from './ui/newSeedRematch.js';
import { ObserverHud, computeAutoDirectorTarget } from './ui/observerHud.js';
import {
  DialogsController,
  canOfferSoloRematch,
  getReplayPovLabel,
  getReplayProgress,
  normalizeReducedMotionMode,
  reducedMotionDataset,
  type AutosaveSummary,
  type DialogsSettingsState,
  type EndgameDebriefData,
  type MultiplayerChatEntry,
  type MultiplayerLobbyState,
  type ReducedMotionMode,
  type SaveSlotSummary,
} from './ui/dialogs.js';
import { initI18n } from './i18n/index.js';
import { getContentLocale, t } from './i18n/format.js';
import {
  getLocalizedFactionName,
  getLocalizedMapIntro,
  getLocalizedMapName,
  getLocalizedModeName,
  getLocalizedThemeName,
} from './i18n/catalogFormat.js';
import {
  formatAudioAnnounceLabel,
  formatDisasterLabel,
  formatDisasterSubtitle,
  formatEntityDisplayName,
  formatNetKickReason,
  formatNetSystemChat,
} from './i18n/simFormat.js';
import type { NetKickCode, NetSystemChatEvent } from './game/simTextKeys.js';
import { BootSplashController } from './ui/bootSplash.js';
import { getTransmissionMetaForCue, HoloCommsController } from './ui/holoComms.js';
import { FtueCoachController, resetFtueState, type FtueObjectiveTarget, type FtueSimLike } from './ui/ftueCoach.js';
import { GraphicsNotice } from './ui/graphicsNotice.js';
import { UpdateNoticeController } from './ui/updateNotice.js';
import { recordMatchResult } from './ui/matchHistory.js';
import { createMatchIntroOverlay, installMatchIntroInputGuard } from './ui/matchIntro.js';
import { installSafariHintGuard, installAnchoredContainerQueries } from './ui/popoverHelpers.js';
import {
  NetSession,
  deriveMonolithSiegeSplit,
  type ChatScope,
  type HostSlotPatch,
  type LobbyConfigPatch,
  type LobbyInitInput,
  type LobbyState,
  type MatchConfigInput,
  type MySlotPatch,
  type NetCommandAck,
  type NetIntroStartPayload,
  type NetMatchStartPayload,
  type NetSnapshot,
  replayFitsGuestTransfer,
} from './net/netSync.js';
import { MatchmakerClient, STALE_JOIN_TIMEOUT_MS, localizeNetApiError } from './net/matchmaker.js';
import {
  getApiFetch,
  installTauriExternalLinkHandler,
  isTauriRuntime,
  listenTauriWindowRefocus,
} from './net/tauriRuntime.js';
import {
  installHardwareRtsCursorRefresh,
  installHardwareRtsCursors,
  paintVirtualCursor,
  scheduleHardwareCursorRefresh,
} from './ui/hardwareCursors.js';
import { HostBackgroundTicker } from './net/hostHeartbeat.js';
import { normalizeRoomCode } from './net/p2p.js';
import type { WebMcpBridge, WebMcpBridgeOptions, WebMcpSimLike } from './net/webmcp.js';
import { buildLobbyStatus } from './net/webmcp/chatLobbyTools.js';
import { ackToDispatchResult, commandFailureText } from './net/webmcp/commandResult.js';
import type { HomeOpenLobbyEntry, HomeSetupState, HomeSkirmishPatch, HomeToolActions } from './net/webmcp/homeTools.js';
import {
  resolveSessionStatus,
  resolveWebMcpPhase,
  shouldRefreshNetStatus,
  type WebMcpPhase,
  type WebMcpSessionInfo,
  type WebMcpUnifiedPhase,
} from './net/webmcp/session.js';
import {
  ObserverGate,
  PovViewCache,
  SpectatorBypass,
  isVoiceActionAllowedWhileObserving,
  isPositionalCueVisible,
  shouldEnterDefeatedObserver,
  visibleBeamImpact,
} from './game/observerGate.js';
import { LocalAiManager, FACTION_AI_PERSONAS, buildDeterministicOrbitalDebrief } from './ai/localAi.js';
import {
  computeReviewPoses,
  computeSceneReviewPoses,
  normalizeTimeOfDay,
  PRESET_MAP_IDS,
  REVIEW_FIXED_TIME_SEC,
  REVIEW_NIGHT_TIME_OF_DAY,
  type ReviewPose,
} from './dev/reviewPoses.js';
import {
  applyReviewPoseToCamera,
  parseReviewUrlParams,
  setReviewHudHidden,
  type ReviewDebugApi,
  type ReviewLoadMapOptions,
} from './dev/reviewMode.js';
import type {
  BuildingDef,
  FactionId,
  GauntletConfig,
  PartialModeConfigFields,
  PowerDef,
  ResearchDef,
  SiegeRole,
  SimulationLike,
  UnitDef,
} from './game/types.js';
import {
  MatchIntroSession,
  advanceHeldSimulation,
  isSimClockHeld,
  loadIntroSettings,
  matchStingerTiming,
  nextTrackedZoomHeight,
  markMapVisited,
  normalizeMatchIntroMode,
  prefersReducedMotion,
  resolveMatchCameraPose,
  saveIntroSettings,
  shouldPlayMatchIntro,
  shouldPlayOpeningGlide,
  type IntroCameraPose,
} from './ui/introSettings.js';
import { DEFAULT_SETTINGS, loadStoredSettings, saveStoredSettings, type MainSettings } from './ui/settingsStore.js';
import { applyUiScaleToDocument, UI_USER_SCALE_MIN, UI_USER_SCALE_MAX } from './ui/uiScale.js';
import {
  captureSkirmishSetup,
  carryRelaunchChoices,
  loadSkirmishSetup,
  saveSkirmishSetup,
  shouldRememberSkirmishSetup,
  shouldRestoreSkirmishSetup,
  skirmishSetupToOptions,
} from './ui/skirmishSetupStore.js';

let activeUserHudScale = 1;

function syncViewportUiScale(): void {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;
  applyUiScaleToDocument(document, window.innerWidth, window.innerHeight, activeUserHudScale);
}

interface ProceduralOpts {
  enabled: boolean;
  players: number;
  theme: string;
  resources: string;
  urbanDensity: string;
  waterLevel: string;
  seed: number;
  [key: string]: unknown;
}

interface MatchSlotOpt {
  name?: string;
  faction?: string;
  difficulty?: string;
  isHuman?: boolean;
  allianceTeam?: number;
  isWaveDirector?: boolean;
  siegeRole?: SiegeRole;
  [key: string]: unknown;
}

interface MatchIntroSnapshot {
  active: boolean;
  elapsed: number;
  duration: number;
  stage: 'idle' | 'curtain' | 'highway' | 'landmark' | 'settle' | 'unlock' | 'complete' | 'skipped' | 'reduced';
  mapId: string;
  mapName: string;
  reducedMotion: boolean;
}

interface MatchIntroHooks {
  onStart?: (info: MatchIntroSnapshot) => void;
  onTitleHit?: (info: MatchIntroSnapshot) => void;
  onComplete?: (info: MatchIntroSnapshot) => void;
  onSkip?: (info: MatchIntroSnapshot) => void;
}

interface MatchOpts extends PartialModeConfigFields {
  orbitalFront?: OrbitalFront;
  showPentadOpening?: boolean;
  legendSeats?: import('./game/legendRoster.js').LegendSeats;
  mapId?: string;
  map?: string;
  playerFaction?: string;
  faction?: string;
  aiFaction?: string;
  difficulty?: string;
  startingCredits?: number;
  procedural?: ProceduralOpts | null;
  mutators?: Record<string, unknown> | null;
  gauntletPlayers?: number;
  slots?: MatchSlotOpt[] | null;
  seed?: number;
  localTeam?: number;
  isNetClient?: boolean;
  isMultiplayer?: boolean;
  isReconnect?: boolean;
  isReplay?: boolean;
  matchIntroMode?: 'always' | 'first_visit' | 'never';
  resetCameraAtStart?: boolean;
  savedZoom?: number;
  onIntroStart?: (info: MatchIntroSnapshot) => void;
  onIntroTitleHit?: (info: MatchIntroSnapshot) => void;
  onIntroComplete?: (info: MatchIntroSnapshot) => void;
  onIntroSkip?: (info: MatchIntroSnapshot) => void;
  dayNightEnabled?: boolean;
  weatherEnabled?: boolean;
  timeOfDay?: number;
  startPaused?: boolean;
  immediateAudio?: boolean;
  forceFtue?: boolean;
  campaignMap?: CampaignGameMap | null;
  /** This match's own map, when it was generated ahead of the start. */
  readyMap?: ReturnType<typeof generateMap> | null;
  /** The match only runs behind the lobby, so its build icons can wait for an idle moment. */
  behindLobby?: boolean;
  campaignScenario?: CampaignScenarioRuntimeDef | null;
  enableAI?: boolean;
  [key: string]: unknown;
}

interface MainUiState extends InputUiStateLike {
  selectedIds: number[];
  mode: string;
  placement: {
    active: boolean;
    type: string | null;
    tx: number;
    tz: number;
    valid: boolean;
  };
  marquee: {
    active: boolean;
    x0: number;
    y0: number;
    x1: number;
    y1: number;
  };
  selectedMapObject: { kind: string; id: number | string } | null;
  hoveredMapObject: { kind: string; id: number | string } | null;
  unitToGroup: Map<number, number>;
  controlGroups?: Record<string, number[]>;
  orderMarkers: Array<{ wx: number; wy: number; wz: number; kind: string; bornAt: number }>;
  paused: boolean;
  simSpeed: 1 | 2;
  muted: boolean;
  musicMuted: boolean;
  showDebug: boolean;
  virtualCursor: { active: boolean; x: number; y: number; mode: string };
  /** While observing: the fog POV team the HUD shows (-1 is the all-map view). Null for a player. */
  observerPovTeam?: number | null;
  ftueTarget?: FtueObjectiveTarget | null;
  reducedMotion?: boolean;
}

interface SavedCameraState {
  x: number;
  z: number;
  yaw: number;
  pitch: number;
  height: number;
  zoom: number;
}

interface SavedMatchSummary extends AutosaveSummary {
  mapId: string;
  mapName: string;
  factionName: string;
  elapsedSec: number;
  buildings: number;
  units: number;
}

interface SavedMatchPayload extends SavePayloadLike {
  v: number;
  mapgenVersion?: number;
  savedAt: number;
  matchConfig: MatchOpts;
  camera?: SavedCameraState;
  sim: ReturnType<Simulation['serializeState']>;
  summary?: SavedMatchSummary;
}

interface MalfutureDebugApi {
  getMetrics: () => Record<string, unknown>;
  getMusicState: () => ReturnType<MusicEngine['getState']>;
  triggerBattleMusic: () => void;
  nextMusicTrack: () => void;
  getStateSummary: () => Record<string, unknown> | null;
  getSim: () => Simulation | null;
  getSettings: () => MainSettings;
  applySettings: (patch?: Partial<MainSettings>) => void;
  setWeather: (type: string, opts?: Record<string, unknown>) => boolean;
  setTimeOfDay: (t: number) => boolean;
  setDayNightEnabled: (v: unknown) => boolean;
  setWeatherEnabled: (v: unknown) => boolean;
  openSettings: () => void;
  jumpCamera: (wx: number, wz: number) => void;
  pauseForViewport: () => void;
  saveAutosave: () => boolean;
  getAutosaveSummary: () => Promise<(SavedMatchSummary & { savedAt: number }) | null>;
  resumeAutosave: () => Promise<boolean>;
  clearAutosave: () => void;
  netSession: NetSession;
  getNetStatus: () => Partial<MultiplayerLobbyState> & Record<string, unknown>;
  hostP2P: (name?: string, lobbyOpts?: LobbyInitInput) => Promise<unknown>;
  joinP2P: (code: string, name?: string) => Promise<unknown>;
  launchP2P: (matchConfig?: MatchConfigInput | null) => unknown;
  sendP2PChat: (text: string, scope?: ChatScope) => unknown;
  selectBuilding: (buildingId: number) => boolean;
  startSkirmish: (opts?: MatchOpts) => void;
  getIntroState: () => MatchIntroSnapshot;
  skipIntro: () => boolean;
  showHoloTransmission: (opts?: Parameters<HoloCommsController['showTransmission']>[0]) => void;
  getHoloCommsState: () => ReturnType<HoloCommsController['getState']>;
  registerIntroHooks: (hooks: MatchIntroHooks | null) => void;
  /** Documented, zero-cheat Agent API mirroring WebMCP tools when `navigator.modelContext` is absent (#297). */
  agent?: {
    readonly version: number;
    readonly webmcpAvailable: boolean;
    readonly modelContextSource: 'injected' | 'navigator' | 'document' | 'none';
    listTools: () => ReturnType<WebMcpBridge['listTools']>;
    invoke: (tool: string, args?: Record<string, unknown>) => Promise<Record<string, unknown>>;
    getPhase: () => WebMcpUnifiedPhase;
    getSessionStatus: () => Record<string, unknown>;
    waitForPhase: (
      targetPhase: string | string[],
      timeoutMs?: number
    ) => Promise<{ ok: boolean; phase: string; timedOut?: boolean }>;
    subscribe: (listener: (event: Record<string, unknown>) => void) => () => void;
  };
  review?: ReviewDebugApi;
}

declare global {
  interface Window {
    __MALFUTURE__?: MalfutureDebugApi;
  }
}

function getErrMsg(err: unknown, fallback = ''): string {
  if (err instanceof Error && err.message) return err.message;
  if (err && typeof err === 'object' && 'message' in err) {
    const msg = (err as { message?: unknown }).message;
    if (typeof msg === 'string' && msg) return msg;
  }
  return err != null ? String(err) : fallback;
}

const nextFrame = (): Promise<void> =>
  new Promise<void>((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    requestAnimationFrame(done);
    setTimeout(done, 48);
  });

/**
 * The phone "spectate" bypass a `?replay=` link offers. `initApp` starts it and redraws the mobile
 * gate when it changes; the lobby, saved-match restores and new matches end it through
 * `spectatorBypassEnds`, so a share link unlocks spectating only.
 */
const spectatorBypass = new SpectatorBypass();

async function main(): Promise<void> {
  const modelsBuilt = buildModelsAhead();
  const openingMapMade = makeOpeningMapAhead();
  const pixelsBaked = bakePixelsAhead();
  const storage = new StorageManager();
  const storageReady = storage.init().catch(() => {});
  const texts = initI18n().catch(() => {});
  const gameCanvas = document.getElementById('game-canvas') as HTMLCanvasElement | null;
  const overlayCanvas = document.getElementById('ui-overlay') as HTMLCanvasElement | null;
  const minimapCanvas = document.getElementById('minimap-canvas') as HTMLCanvasElement | null;
  if (!gameCanvas || !overlayCanvas || !minimapCanvas) {
    throw new Error('Required canvas elements (#game-canvas, #ui-overlay, #minimap-canvas) are missing');
  }

  // Ensure gameCanvas has valid DPR dimensions before renderer allocates FBOs
  const initDpr = Math.min(window.devicePixelRatio || 1, 2);
  gameCanvas.width = Math.max(1, Math.round((gameCanvas.clientWidth || window.innerWidth) * initDpr));
  gameCanvas.height = Math.max(1, Math.round((gameCanvas.clientHeight || window.innerHeight) * initDpr));

  const uploadMeshWithBounds = (glCtx: WebGL2RenderingContext, cpuMesh: CpuMeshInput): UploadedMeshLike => {
    const uploaded: UploadedMeshLike = uploadMesh(glCtx, cpuMesh, { edges: true });
    const verts = cpuMesh?.vertices;
    if (verts && verts.length >= 14) {
      const bounds = computeVertexBounds(verts, 14);
      if (bounds) {
        uploaded.bounds = bounds;
      }
    }
    return uploaded;
  };

  const gl = createGL(gameCanvas);
  // The driver compiles these while the texts arrive and the models are built.
  let bootSplashRef: BootSplashController | null = null;
  let inking = false;
  const programs = startRendererPrograms(gl, {
    onProgress: ({ completed, total, ratio }) => {
      if (!inking) return;
      const pct = 48 + Math.round((ratio ?? completed / Math.max(1, total)) * 34);
      bootSplashRef?.setStage(
        pct,
        t(
          'uiFront.main.boot.inkingVisualsProgress',
          { completed, total },
          `INKING COMIC VISUALS & NEON LIGHT (${completed}/${total})`
        )
      );
    },
  }).catch(() => null);
  // Production uses the same binary meshes when a worker is unavailable.
  const loadBuilders = () => keepTrying(() => import('./assets/models.js'));
  const modelsUploaded = (async () => {
    const built =
      (await modelsBuilt()) ??
      (globalThis.__MALFUTURE_NO_CAMPAIGN__
        ? await keepTrying(async () => (await import('./assets/modelGlb.js')).loadModelLibrary())
        : (await loadBuilders()).buildCpuModels({ campaign: false }));
    return uploadModelLibrary<UploadedMeshLike, WebGL2RenderingContext>(gl, uploadMeshWithBounds, built);
  })();

  await texts;
  installSafariHintGuard();
  installAnchoredContainerQueries();
  if (isTauriRuntime()) {
    document.documentElement?.classList?.add('is-tauri');
    document.body?.classList?.add('is-tauri');
  }
  installTauriExternalLinkHandler();
  installHardwareRtsCursors();
  installHardwareRtsCursorRefresh();

  const music = new MusicEngine();
  const audio = new AudioEngine({ music });
  audio.setLocale(getContentLocale());
  const ambience = new AmbienceAudioEngine();
  audio.attachMusicEngine(music);
  // Start on a shuffled beatless/calm chill track during boot
  const chillTracks = music.getCatalog().filter((t) => t.beatless);
  const bootMusicPool = chillTracks.length > 0 ? chillTracks : music.getCatalog();
  if (bootMusicPool.length > 0) {
    const bootTrack = bootMusicPool[Math.floor(Math.random() * bootMusicPool.length)];
    music.playTrack(bootTrack.id, { manual: false, immediate: true });
  }

  // Music and SFX share one AudioContext. After the first unlock, every later gesture still
  // resumes it when the browser has suspended or interrupted it (iOS calls, tab switches),
  // whatever the SFX mute says.
  function resumeAudioOnGesture(): void {
    audio.resumeContext();
    // Music turned on after the first unlock starts then, and the browser may ask for a gesture again.
    if (music._pendingStart) music.unlock();
  }
  function unlockAudio(): void {
    audio.unlock();
    ambience.unlock(audio.ctx, audio.getAmbienceOutput());
    music.unlock();
    bootSplashRef?.syncAudio?.(music.getState());
    if (music.unlocked && !music._pendingStart) {
      window.removeEventListener('pointerdown', unlockAudio, true);
      window.removeEventListener('mousedown', unlockAudio, true);
      window.removeEventListener('keydown', unlockAudio, true);
      window.removeEventListener('touchstart', unlockAudio, true);
      window.removeEventListener('click', unlockAudio, true);
      // pointerup, touchend, click and keydown carry user activation (touchstart does not on iOS).
      window.addEventListener('pointerup', resumeAudioOnGesture, { capture: true });
      window.addEventListener('touchend', resumeAudioOnGesture, { capture: true, passive: true });
      window.addEventListener('click', resumeAudioOnGesture, { capture: true });
      window.addEventListener('keydown', resumeAudioOnGesture, { capture: true });
    }
  }
  window.addEventListener('pointerdown', unlockAudio, { capture: true });
  window.addEventListener('mousedown', unlockAudio, { capture: true });
  window.addEventListener('keydown', unlockAudio, { capture: true });
  window.addEventListener('touchstart', unlockAudio, { capture: true, passive: true });
  window.addEventListener('click', unlockAudio, { capture: true });
  // Off in the settings and in a hidden tab: nothing can be heard, so stop rendering sound until the
  // tab is back in front or the player turns something on. A hidden tab with sound on plays as before.
  const syncAudioSleep = () => {
    const asleep = document.visibilityState === 'hidden' && audio.isSilent() && music.isSilent();
    audio.setAsleep(asleep);
    music.setAsleep(asleep);
  };
  window.addEventListener('online', () => {
    audio.retryLoads();
    music.retryLoads();
  });
  document.addEventListener('visibilitychange', () => {
    syncAudioSleep();
    if (document.visibilityState !== 'visible') return;
    if (!music.unlocked) {
      music.tryAutoplay(() => bootSplashRef?.syncAudio?.(music.getState()));
    } else {
      audio.resumeContext();
    }
  });

  const camera = new Camera({
    aspect: (gameCanvas.clientWidth || window.innerWidth) / Math.max(1, gameCanvas.clientHeight || window.innerHeight),
  });

  // Shared UI & Interaction state
  const uiState: MainUiState = {
    selectedIds: [],
    mode: 'normal', // 'normal' | 'attackMove' | 'rally' | 'repair' | 'sell'
    placement: {
      active: false,
      type: null,
      tx: 0,
      tz: 0,
      valid: false,
    },
    marquee: {
      active: false,
      x0: 0,
      y0: 0,
      x1: 0,
      y1: 0,
    },
    selectedMapObject: null,
    hoveredMapObject: null,
    unitToGroup: new Map<number, number>(),
    orderMarkers: [],
    paused: true,
    simSpeed: 1,
    muted: false,
    musicMuted: false,
    showDebug: false,
    virtualCursor: { active: false, x: 0, y: 0, mode: 'normal' },
  };

  const netSession = new NetSession({ localLegends: () => storage.legends });
  const matchmaker = new MatchmakerClient();
  const replayManager = new ReplayManager();
  const holoComms = new HoloCommsController({ audio });
  let matchHistoryRecorded = false;
  // The running match was started online (host or guest); the endgame offers no solo rematch then.
  let currentMatchWasMultiplayer = false;
  let staleJoinTimer: ReturnType<typeof setTimeout> | null = null;
  let sim: Simulation | null = null;
  // Comms log timestamps read the match clock shown in the top bar.
  holoComms.setClockSource(() => (sim ? sim.time : null));
  let hudRef: HUDController | null = null;
  let dialogsRef: DialogsController | null = null;
  let inputRef: InputController | null = null;
  let renderer: ComicRenderer | null = null;
  if (isTauriRuntime()) {
    void listenTauriWindowRefocus((reason) => {
      if (reason === 'blurred' || reason === 'focused') {
        inputRef?.resetInputState?.();
      }
      if (reason !== 'blurred') {
        scheduleHardwareCursorRefresh();
      }
    });
  }
  const ftueCoach = new FtueCoachController({
    onShowCard: ({ kind, type, tab }) => hudRef?.revealProductionCard(kind, type, tab),
    onHome: () => hudRef?.cb.onJumpHome?.(),
    onArmy: () => hudRef?.cb.onSelectAllArmy?.(),
    onFocusWorld: (wx, wz) => {
      camera.jumpTo(wx, wz, true);
    },
    onStatusChange: () => {
      dialogsRef?.syncFtueUi?.();
    },
  });
  let mpStatusAccum = 0;
  let lastCataclysmMusic = false;
  let lastYardHpRatio = 1.0;
  let lastYardNotice = -Infinity;
  let hadLocalYard = false;
  let defeatSequencePending = false;
  const soloDefeat = new SoloDefeatDialog();
  let defeatedObserverActive = false;
  let currentReplaySpeed = 1;
  const getLocalTeam = (): number => sim?.localTeam ?? sim?.playerTeam ?? 0;
  const getReplayRecorderState = () => ({
    recording: replayManager.isRecording(),
    playback: Boolean(replayManager.playback),
  });
  // One observer flag for every local command path: replay playback (playing, paused or seeking),
  // spectator hosting, and eliminated multiplayer players watching the remaining match are read-only.
  // Guest commands and recorded replay commands bypass it.
  const observerGate = new ObserverGate(() => {
    const localTeam = getLocalTeam();
    return {
      playbackActive: Boolean(replayManager.playback),
      spectatorHost: Boolean(netSession.isSpectatorHost),
      localTeam,
      defeatedObserver: defeatedObserverActive,
      localTeamDefeated: localTeam >= 0 && Boolean(sim?.teams?.[localTeam]?.defeated),
    };
  });
  const isObserving = (): boolean => observerGate.isObserving();
  // Fog POV while observing: a render-only view; never written into sim.localTeam.
  let povTeam = -1;
  const povViews = new PovViewCache<Simulation>();
  const getRenderSim = (): Simulation | null => {
    if (!sim) return null;
    if (!isObserving()) return sim;
    if (povTeam >= 0) {
      const v = povViews.get(sim, povTeam);
      v.refresh();
      return v.view;
    }
    // Eliminated players observing all-map keep sim.localTeam intact for endgame/net/replay,
    // while renderers, overlays, inspectors and audio read an observer view with localTeam = -1.
    if (getLocalTeam() >= 0) {
      return povViews.get(sim, -1).view;
    }
    return sim;
  };

  audio.onAnnouncement(({ cue, faction, durationSec, captions }) => {
    // The line's own length is the transmit window that drives the portrait glitch. With captions
    // off an audible line still opens the card, without its caption text or a log entry.
    holoComms.showTransmission({ cue, faction, transmitMs: Number(durationSec) * 1000, captions });
  });

  // Direct callouts with no corresponding simulation alert. Use their
  // localized headline even if both speech and captions are switched off.
  const voiceOrNotice = (cue: string, faction: string, yard?: { x: number; z: number }) => {
    if (audio.playAnnouncement(cue, faction)) return;
    const now = performance.now();
    if (cue === 'yard_under_attack' && now - lastYardNotice < 8000) return;
    if (yard) lastYardNotice = now;
    const { title, durationMs } = getTransmissionMetaForCue(cue, faction);
    hudRef?.showToast(title, durationMs, alertToastOptions(cue, yard ? 'attack' : null, yard?.x, yard?.z));
  };

  const appElForCursor = document.getElementById('app');
  const virtualCursorEl = document.getElementById('virtual-cursor-overlay');
  let lastVcActive: boolean | null = null;
  let lastVcMode = '';
  let lastVcX = NaN;
  let lastVcY = NaN;
  const updateVirtualCursorEl = (vc?: { active?: boolean; x?: number; y?: number; mode?: string } | null) => {
    const active = Boolean(vc?.active);
    if (vc?.mode && appElForCursor && appElForCursor.dataset.cursor !== vc.mode) {
      appElForCursor.dataset.cursor = vc.mode;
    }
    if (active !== lastVcActive) {
      lastVcActive = active;
      lastVcX = NaN;
      lastVcY = NaN;
      if (typeof document !== 'undefined') {
        document.body?.classList?.toggle?.('rts-fullscreen-cursor', active);
      }
      if (virtualCursorEl) {
        virtualCursorEl.hidden = !active;
        virtualCursorEl.setAttribute('aria-hidden', active ? 'false' : 'true');
        virtualCursorEl.style.display = active ? 'block' : 'none';
      }
    }
    if (!virtualCursorEl) return;
    if (active && vc) {
      const mode = vc.mode || 'normal';
      if (mode !== lastVcMode) {
        lastVcMode = mode;
        virtualCursorEl.dataset.mode = mode;
        paintVirtualCursor(virtualCursorEl, mode);
      }
      const vx = vc.x ?? 0;
      const vy = vc.y ?? 0;
      if (vx !== lastVcX || vy !== lastVcY) {
        lastVcX = vx;
        lastVcY = vy;
        virtualCursorEl.style.transform = `translate3d(${vx.toFixed(1)}px, ${vy.toFixed(1)}px, 0)`;
      }
    }
  };

  /**
   * Unified P2P command router:
   * - When P2P Guest: sends command over WebRTC to Host and returns `true` (caller skips local sim mutation).
   * - When Offline or Host: returns `false` so local execution runs authoritatively without duplication.
   */
  let lastRefusalToast = { text: '', atMs: 0 };
  /** Guest: say why the host refused an order shown early; one toast per reason in a burst (shift-click sends five). */
  const toastGuestRefusal = (ack: NetCommandAck) => {
    const text = `Order refused: ${commandFailureText(ack.reason)}`;
    const nowMs = Date.now();
    if (text === lastRefusalToast.text && nowMs - lastRefusalToast.atMs < 1500) return;
    lastRefusalToast = { text, atMs: nowMs };
    hudRef?.showToast?.(text, 2400);
  };
  /**
   * Guest: after the host answers an order the HUD showed early (placement ghost, pending queue entry),
   * drop that early copy at once if the order was refused or never sent. `sent` (an older host that
   * never answers) leaves it to its timeout.
   */
  const settleGuestOptimisticAck = (ack: NetCommandAck, dropEarlyCopy: () => boolean) => {
    if (ack.status !== 'rejected' && ack.status !== 'unsent') return;
    if (dropEarlyCopy() && ack.status === 'rejected') toastGuestRefusal(ack);
  };
  /** Guest: send an order shown early and get the host's answer; null when nothing was sent. */
  const sendGuestOptimisticCommand = (cmd: string, payload: Record<string, unknown>): Promise<NetCommandAck> | null => {
    if (sim?.isCinematicLocked?.() || isObserving() || !netSession.isGuest()) return null;
    return netSession.sendCommandAwaitAck(cmd, payload);
  };

  const frameHold = new FrameHold();
  const frameState: unknown[] = [];
  let campaignSession: CampaignSessionController | null = null;
  const dispatchCommand = (cmd: string, payload: Record<string, unknown> = {}): boolean => {
    frameHold.wake();
    if (sim?.isCinematicLocked?.()) {
      return true;
    }
    if (isObserving()) {
      return true;
    }
    if (netSession.isGuest()) {
      if (cmd === 'placeBuilding') {
        // The input layer draws a ghost for this placement right after dispatch; a refusal removes it.
        void netSession
          .sendCommandAwaitAck(cmd, payload)
          .then((ack) =>
            settleGuestOptimisticAck(ack, () =>
              clearPendingPlacementGhost(uiState, payload.type, payload.tx, payload.tz)
            )
          );
        return true;
      }
      netSession.sendCommand(cmd, payload);
      return true;
    }
    if (netSession.isHost() && netSession.isIntroHoldActive()) {
      // The host's own orders wait for the agreed start in the same queue as its guests' (#108)
      netSession.sendCommand(cmd, payload);
      return true;
    }
    if (replayManager.isRecording() && sim && !sim.gameOver) {
      replayManager.recordCommand(sim.tick, getLocalTeam(), cmd, payload);
    }
    if (sim?.campaignRuntime) campaignSession?.observeCommand(cmd, payload);
    if (cmd === 'move' && payload.attackMove && sim && Array.isArray(payload.unitIds)) {
      ftueCoach.notifyAttackMove(sim, payload.unitIds);
    }
    return false;
  };

  const buildUiNetState = (
    lobbyOverride: LobbyState | null = null
  ): Partial<MultiplayerLobbyState> & Record<string, unknown> => {
    const status = netSession.getStatus();
    const peers = netSession.getPeers();
    const mmState = matchmaker.getState();
    const rawPeerCount =
      typeof status.peerCount === 'number' && Number.isFinite(status.peerCount) ? status.peerCount : peers.length;
    const lobby = lobbyOverride || netSession.getLobbyState();
    const diag = netSession.getSessionDiagnostics();
    const transportState = typeof status.state === 'string' ? status.state : '';
    const derivedStatus = !netSession.isOnline()
      ? 'offline'
      : diag.reconnecting
        ? 'reconnecting'
        : netSession.isHostLost() || transportState === 'closed'
          ? 'disconnected'
          : diag.stalled
            ? 'stalled'
            : transportState === 'joining' || transportState === 'hosting'
              ? transportState
              : rawPeerCount > 0 || netSession.isHost()
                ? 'connected'
                : 'connecting';
    return {
      ...status,
      status: derivedStatus,
      peerCount: rawPeerCount,
      online: netSession.isOnline(),
      isHost: netSession.isHost(),
      isGuest: netSession.isGuest(),
      isSpectatorHost: netSession.isSpectatorHost,
      hostName: lobby?.hostName || netSession.callsign,
      publicMode: mmState.isPublicMode,
      publicListed: mmState.isListed,
      lobbyState: lobby,
      slots: lobby?.slots || [],
      peers,
      rttMs: netSession.getRttMs() ?? 0,
    };
  };

  const clearStaleJoinTimer = () => {
    if (staleJoinTimer) {
      clearTimeout(staleJoinTimer);
      staleJoinTimer = null;
    }
  };

  const computeMatchmakerLobbyMeta = (lobbyState: LobbyState | null | undefined) => {
    const slots = Array.isArray(lobbyState?.slots) ? lobbyState.slots : [];
    const isSpectator = Boolean(lobbyState?.isSpectatorHost ?? netSession.isSpectatorHost);
    const humanCount = slots.some((s) => s && s.type === 'human')
      ? slots.filter((s) => s && s.type === 'human').length
      : isSpectator
        ? 0
        : 1;
    const openCount = slots.filter((s) => s && s.type === 'open').length;
    const maxHumanSlots = Math.max(2, Math.max(humanCount, Math.min(6, humanCount + openCount)));
    const mapId = lobbyState?.mapId || 'rustbasin';
    const mapName =
      mapId === 'procedural'
        ? t('uiFront.maps.procedural', undefined, 'Procedural')
        : getLocalizedMapName(mapId, MAPS[mapId]?.name || mapId);
    const gameMode = lobbyState?.gameMode || 'skirmish';
    const hostName = lobbyState?.hostName || (!isSpectator ? slots[0]?.name : '') || netSession.callsign || 'Commander';
    return {
      hostName,
      players: humanCount,
      maxPlayers: maxHumanSlots,
      mapId,
      mapName,
      gameMode,
    };
  };

  const getWebMcpSessionInfo = (): WebMcpSessionInfo => {
    const diag = netSession.getSessionDiagnostics();
    return {
      role: netSession.role,
      hostLost: netSession.isHostLost(),
      lastSnapshotAt: netSession.stats.lastSnapshotAt,
      rttMs: netSession.isOnline() ? netSession.getRttMs() : null,
      roomCode: netSession.roomCode,
      inMatch: netSession.inMatch,
      peerCount: netSession.getPeers().length,
      localTeam: netSession.localTeam,
      firstSnapshotReceived: diag.firstSnapshotReceived,
      reconnecting: diag.reconnecting,
      reconnectState: diag.reconnectState,
      reconnectAttempts: diag.reconnectAttempts,
      stalled: diag.stalled,
      stallReason: diag.stallReason,
      stalledPeer: diag.stalledPeer,
      canCommand: diag.canCommand,
      canReclaimSlot: diag.canReclaimSlot,
      recoveryHint: diag.recoveryHint,
    };
  };

  const phaseWaiters = new Set<() => void>();
  const notifyPhaseWaiters = () => {
    for (const cb of [...phaseWaiters]) {
      try {
        cb();
      } catch {}
    }
  };
  let prevTime = performance.now();
  let stopHostBackgroundTicker: () => void = () => {};
  let syncHostBackgroundTicker: () => void = () => {};

  const updateHudNetStatus = () => {
    if (!hudRef) return;
    if (!netSession.isOnline()) {
      hudRef.setMultiplayerStatus({ online: false });
      return;
    }
    const lobby = netSession.getLobbyState();
    const activeSlots = (lobby?.slots || []).filter((s) => s && s.type !== 'closed').length || sim?.teams?.length || 2;
    const connection = netSession.inMatch
      ? resolveSessionStatus(getWebMcpSessionInfo(), { gameOver: Boolean(sim?.gameOver) }).state
      : netSession.isHostLost()
        ? 'disconnected'
        : 'live';
    hudRef.setMultiplayerStatus({
      online: true,
      connection,
      reconnecting: netSession.isReconnecting(),
      role: netSession.role,
      roomCode: netSession.roomCode,
      rttMs: netSession.getRttMs() ?? undefined,
      peerCount: netSession.getPeers().length,
      maxSlots: activeSlots,
    });
    notifyPhaseWaiters();
  };
  let currentMatchOpts: MatchOpts = {
    mapId: OPENING_MAP,
    map: OPENING_MAP,
    playerFaction: 'ironbloom',
    faction: 'ironbloom',
    aiFaction: 'glassbone',
    difficulty: 'normal',
    startingCredits: 1500,
    procedural: {
      enabled: false,
      players: 2,
      theme: 'megacity',
      resources: 'standard',
      urbanDensity: 'standard',
      waterLevel: 'rivers',
      seed: resolveMapSeed('procedural'),
    },
  };
  let endgameShown = false;
  // The player closed this match's end screen (the read-only WebMCP set goes with it).
  let endScreenDismissed = false;
  let accumulator = 0;
  let autosaveAccum = 0;
  let historyGuardPushed = false;

  const loadSettings = (): MainSettings => loadStoredSettings();

  const resolveEffectiveReducedMotion = (mode: ReducedMotionMode): boolean =>
    mode === 'on' ? true : mode === 'off' ? false : prefersReducedMotion();

  let settings: MainSettings = loadSettings();
  audio.setVoicesDisabled(settings.voicesDisabled);
  let savedCameraHeight: number = (() => {
    const h = loadIntroSettings().savedCameraHeight;
    return typeof h === 'number' && Number.isFinite(h) ? clamp(h, camera.minHeight, camera.maxHeight) : camera.height;
  })();
  let lastPersistedCameraHeight = savedCameraHeight;
  let cameraHeightSaveAccum = 0;
  // Goal height the zoom tracker last saw; null re-baselines on the next frame (intro end, tour end, match start)
  let zoomTrackerBaseline: number | null = null;

  const saveSettings = () => saveStoredSettings(settings, savedCameraHeight);

  const perfGovernor = new PerfGovernor({ enabled: settings.perfGovernorEnabled });
  const graphicsNotice = new GraphicsNotice({
    chipKind: () => graphicsChipKind(readRendererName(gl)),
    show: (text) => {
      const title = t('html.settings.secGraphics', undefined, 'GRAPHICS');
      hudRef?.hudV2?.pushToast?.(title, text, 'amber', 15000);
    },
    windows: /Windows/.test(navigator.userAgent),
    desktopApp: isTauriRuntime(),
  });
  const wakeLock = new WakeLockManager({ enabled: settings.wakeLockEnabled });
  const localAi = new LocalAiManager({ enabled: settings.localAiEnabled });
  let webMcp: WebMcpBridge | null = null;
  let requestAgent: (explicit: boolean) => Promise<void> = async () => {};
  const hostAllowsAgents = () => netSession.lobbyState?.allowAgents === true;
  let updateNotice: UpdateNoticeController | null = null;
  let cachedOpenLobbies: HomeOpenLobbyEntry[] = [];
  let voiceCommander: VoiceCommander | null = null;

  const syncWakeLockWanted = () => {
    const inActiveMatch = Boolean(
      sim && !sim.gameOver && !uiState.paused && dialogsRef?.hasActiveMatch && !dialogsRef?.isAnyModalOpen?.()
    );
    const inOnlineLobby = Boolean(netSession.isOnline() && !sim?.gameOver);
    const inReplay = Boolean(replayManager.playback?.playing && !replayManager.playback?.paused);
    const wanted = inActiveMatch || inOnlineLobby || inReplay;
    const reason = inOnlineLobby
      ? 'online-lobby'
      : inReplay
        ? 'replay'
        : inActiveMatch
          ? 'active-match'
          : 'paused-or-lobby';
    void wakeLock.setWanted(wanted, reason);
  };

  // Tool set by phase (#167): the match set, the status and chat tools on the end screen until the
  // player leaves it, the lobby set in a multiplayer room before launch, the home set on the
  // skirmish setup screen, or nothing.
  const currentWebMcpPhase = (): WebMcpPhase =>
    resolveWebMcpPhase({
      matchOpen: Boolean(sim && dialogsRef?.hasActiveMatch),
      gameOver: Boolean(sim?.gameOver),
      endScreenDismissed,
      online: netSession.isOnline(),
      netInMatch: netSession.inMatch,
      homeOpen: Boolean(
        !dialogsRef?.hasActiveMatch ||
        (dialogsRef?.skirmishDialog?.open && dialogsRef?.btnResumeSkirmish?.hidden !== false)
      ),
    });
  const syncWebMcp = () => {
    if (webMcp) {
      // A new multiplayer session starts a new chat log for get_chat_history
      if (!netSession.isOnline()) webMcp.clearChat();
      webMcp.syncMatchState({
        phase: currentWebMcpPhase(),
        modalOpen: Boolean(dialogsRef?.isAnyModalOpen?.()),
      });
      dialogsRef?.setWebMcpStatus?.({
        enabled: webMcp.isEnabled(),
        available: webMcp.isSupported(),
        source: webMcp.getModelContextSource(),
      });
    }
    notifyPhaseWaiters();
    updateNotice?.syncVisibility();
  };

  // Performance metrics
  const metrics: {
    fps: number;
    simMs: number;
    renderMs: number;
    camX: number;
    camZ: number;
    camH: number;
    perfGovernor: PerfGovernorState;
  } = {
    fps: 60,
    simMs: 0,
    renderMs: 0,
    camX: camera.targetX,
    camZ: camera.targetZ,
    camH: camera.height,
    perfGovernor: perfGovernor.getReliefState() as PerfGovernorState,
  };

  // Track audio triggers across sim ticks
  let lastAudioSeq = 0;
  const siegeCueTracker = new SiegeCueTracker();
  const doomsdayCueTracker = new DoomsdayCueTracker();
  /** Drop queued sim audio and alert events without playing them (after a replay seek). */
  const discardPendingSimEvents = () => {
    if (!sim) return;
    lastAudioSeq = discardSimEventQueue(sim as unknown as Parameters<typeof discardSimEventQueue>[0]);
    const cueView = (getRenderSim() || sim) as unknown as HudSimLike;
    siegeCueTracker.seedFromSim(cueView);
    doomsdayCueTracker.seedFromSim(cueView);
  };

  let lastAlertTime = -1;
  let lastReadyBuilding: string | null = null;
  let harvCycleIdx = 0;
  let salvCycleIdx = 0;

  let cameraGlide: CameraGlideState | null = null;
  const introSession = new MatchIntroSession();
  let externalMatchStarted = false;
  let introTargetPose: IntroCameraPose | null = null;
  let cameraTourPath: { path: CameraPath; elapsed: number } | null = null;
  interface ActiveMatchIntroState {
    elapsed: number;
    duration: number;
    path: CameraPath;
    defaultPose: CameraPose;
    mapId: string;
    mapName: string;
    themeLine: string;
    accentColor: string;
    factionId: string;
    mapSeed: number;
    themeMusic?: string;
    waveOriginX: number;
    waveOriginZ: number;
    wavePathLength: number;
    titleTriggered: boolean;
    ambientOpened: boolean;
    letterboxRetracted: boolean;
    reducedMotion: boolean;
    onStart?: (info: MatchIntroSnapshot) => void;
    onTitleHit?: (info: MatchIntroSnapshot) => void;
    onComplete?: (info: MatchIntroSnapshot) => void;
    onSkip?: (info: MatchIntroSnapshot) => void;
  }
  let pentad: ReturnType<typeof openPentad> | null = null;
  let activeIntro: ActiveMatchIntroState | null = null;
  let deferredIntroToast: (() => void) | null = null;
  /** How long the deploy loading screen draws the generated road network before the intro starts. */
  const LOADING_SCREEN_REVEAL_MS = 900;
  /** True while the deploy loading screen covers a match that has just started: its intro waits (#109). */
  let loadingScreenHoldsIntro = false;
  let onIntroReveal: (() => void) | null = null;
  const flushDeferredIntroToast = () => {
    const show = deferredIntroToast;
    deferredIntroToast = null;
    show?.();
  };
  let externalIntroHooks: MatchIntroHooks | null = null;
  const introOverlay = createMatchIntroOverlay(document.getElementById('app'));

  const SIGN_TONE_ACCENTS: Record<string, string> = {
    corporate: '#2cf6ff',
    industrial: '#ff8a2b',
    frontier: '#f5b841',
    bio: '#7dff5c',
    military: '#ff5263',
    blackout: '#b78cff',
  };

  const resolveThemeAccentColor = (
    theme: { signTone?: string; sky?: { haze?: string } } | null | undefined
  ): string => {
    const tone = theme?.signTone || '';
    if (tone && SIGN_TONE_ACCENTS[tone]) return SIGN_TONE_ACCENTS[tone];
    const haze = theme?.sky?.haze;
    if (typeof haze === 'string' && /^#[0-9a-fA-F]{6}$/.test(haze)) return haze;
    return '#2cf6ff';
  };

  const getIntroStage = (intro: ActiveMatchIntroState | null): MatchIntroSnapshot['stage'] => {
    if (!intro) return 'idle';
    if (intro.reducedMotion) return 'reduced';
    if (intro.elapsed < 1.0) return 'curtain';
    if (intro.elapsed < 4.0) return 'highway';
    if (intro.elapsed < 7.5) return 'landmark';
    if (intro.elapsed < 9.0) return 'settle';
    return 'unlock';
  };

  const getMatchIntroSnapshot = (): MatchIntroSnapshot => {
    if (pentad)
      return {
        active: true,
        elapsed: pentad.elapsed,
        duration: pentad.duration,
        stage: 'landmark',
        mapId: PENTAD_SKIRMISH_MAP_ID,
        mapName: 'Pentad Concourse',
        reducedMotion: resolveEffectiveReducedMotion(settings.reducedMotionMode),
      };
    if (!activeIntro) {
      return {
        active: false,
        elapsed: 0,
        duration: 0,
        stage: 'idle',
        mapId: currentMatchOpts.mapId || 'rustbasin',
        mapName: '',
        reducedMotion: false,
      };
    }
    return {
      active: true,
      elapsed: activeIntro.elapsed,
      duration: activeIntro.duration,
      stage: getIntroStage(activeIntro),
      mapId: activeIntro.mapId,
      mapName: activeIntro.mapName,
      reducedMotion: activeIntro.reducedMotion,
    };
  };

  const isMatchIntroInputLocked = (): boolean =>
    Boolean(activeIntro && !activeIntro.reducedMotion && activeIntro.elapsed < 9.0);

  const applyIntroTargetPose = (pose: IntroCameraPose | null) => {
    if (!pose) return;
    camera.targetX = pose.x;
    camera.goalTargetX = pose.x;
    camera.targetZ = pose.z;
    camera.goalTargetZ = pose.z;
    camera.height = clamp(pose.height, camera.minHeight, camera.maxHeight);
    camera.goalHeight = camera.height;
    camera.yaw = pose.yaw;
    camera.goalYaw = pose.yaw;
    camera.updateMatrices();
  };

  const hitIntroTitle = (intro: ActiveMatchIntroState, cutToBase = false) => {
    if (intro.titleTriggered) return;
    intro.titleTriggered = true;
    music.playIntroStinger(intro.mapId, intro.themeMusic);
    if (cutToBase) {
      introOverlay.showReducedMotionTitle(intro);
    } else {
      // Leave the incoming base unobstructed by placing the title on the opposite side.
      const dx = intro.defaultPose.x - camera.targetX;
      const dz = intro.defaultPose.z - camera.targetZ;
      introOverlay.showTitleCard({
        mapName: intro.mapName,
        themeLine: intro.themeLine,
        accentColor: intro.accentColor,
        alignRight: dx * Math.cos(camera.yaw) + dz * Math.sin(camera.yaw) < 0,
      });
    }
    const snap = getMatchIntroSnapshot();
    intro.onTitleHit?.(snap);
    externalIntroHooks?.onTitleHit?.(snap);
  };

  const closePentad = () => {
    if (!pentad) return;
    pentad.dispose();
    pentad = null;
    music.setSuppressed(false);
  };

  const finishMatchIntro = (skipped: boolean): boolean => {
    closePentad();
    const intro = activeIntro;
    const sessionPlaying = introSession.introPlaying;
    if (!intro && !sessionPlaying) return false;
    // A slow peer may receive the agreed start before its first title frame. Give it the
    // static title and cue without holding up play or repeating a cue that already landed.
    const cutToBase = intro && !skipped && !intro.titleTriggered;
    if (cutToBase) hitIntroTitle(intro, true);
    activeIntro = null;
    cameraGlide = null;
    const sessionRes = sessionPlaying ? (skipped ? introSession.skip() : introSession.finish()) : null;
    if (intro) {
      applyCameraPathPose(camera, intro.defaultPose);
    } else if (introTargetPose) {
      applyIntroTargetPose(introTargetPose);
    }
    // The frame that ends the intro is never recorded as a player zoom
    zoomTrackerBaseline = null;
    renderer?.clearIntroPowerWave?.();
    // Same frame as the skip: back to the map's own time of day
    renderer?.setIntroDayGrade?.(0);
    if (skipped) {
      // A skip cuts the stinger with a short fade; a natural ending lets its tail ring out under the ambient track
      music.stopIntroStinger({ fadeSec: INTRO_STINGER_SKIP_FADE_SEC });
    }
    flushDeferredIntroToast();
    if (skipped) {
      introOverlay.skipImmediate();
    } else if (!cutToBase) {
      introOverlay.setCurtainOpacity(0);
      introOverlay.retractLetterboxAndShowHud();
    }
    document.body?.classList?.remove('is-match-intro');
    document.body?.classList?.remove('intro-active');
    if (intro && !intro.ambientOpened) {
      intro.ambientOpened = true;
      music.openIntroAmbient({
        mapId: intro.mapId,
        factionId: intro.factionId,
        mapSeed: intro.mapSeed,
        themeMusic: intro.themeMusic,
      });
    }
    if (intro) {
      const snap: MatchIntroSnapshot = {
        active: false,
        elapsed: skipped ? intro.elapsed : intro.duration,
        duration: intro.duration,
        stage: skipped ? 'skipped' : 'complete',
        mapId: intro.mapId,
        mapName: intro.mapName,
        reducedMotion: intro.reducedMotion,
      };
      if (skipped) {
        intro.onSkip?.(snap);
        externalIntroHooks?.onSkip?.(snap);
      }
      intro.onComplete?.(snap);
      externalIntroHooks?.onComplete?.(snap);
    }
    const extIntro = (window as unknown as { __MALFUTURE_INTRO__?: { skip?: () => void; finish?: () => void } })
      .__MALFUTURE_INTRO__;
    if (skipped) {
      extIntro?.skip?.();
    } else {
      extIntro?.finish?.();
    }
    if (sessionRes?.shouldNotifyReady && netSession.isOnline()) {
      netSession.notifyIntroReady({ startTick: sim?.tick ?? 0 });
    }
    ftueCoach.onIntroHandover();
    return true;
  };

  const completeMatchIntro = (isSkip: boolean): boolean => finishMatchIntro(isSkip);

  /** Drop any intro state without hand-over hooks (new match, loaded save). */
  const resetMatchIntro = () => {
    closePentad();
    activeIntro = null;
    onIntroReveal = null;
    cameraGlide = null;
    cameraTourPath = null;
    deferredIntroToast = null;
    zoomTrackerBaseline = null;
    introOverlay.reset();
    renderer?.clearIntroPowerWave?.();
    renderer?.setIntroDayGrade?.(0);
    music.stopIntroStinger({ fadeSec: 0 });
    document.body?.classList?.remove('is-match-intro');
    document.body?.classList?.remove('intro-active');
  };

  /** Ends the intro at once. Only a forced path calls it (a loaded save, the test hook); no input does (#152). */
  const skipMatchIntro = (): boolean => finishMatchIntro(true);

  /**
   * The opening camera move at match start: the intro, or the locked glide when no intro plays. Input,
   * jump hotkeys, the minimap and camera tools all wait until it reaches the base (#151, #152).
   */
  const isOpeningCameraHeld = (): boolean =>
    Boolean(activeIntro) || introSession.introPlaying || isCameraGlideLocked(cameraGlide);
  let cinematicReturnCam: { x: number; z: number; height: number } | null = null;
  let wasCinematicActive = false;
  // Pose a disaster camera takeover holds (the sim's cinematic, or Siege's camera-only Dreadnought Fall)
  let disasterCameraPose: DisasterCameraPose | null = null;
  const _cinOpts = { gameOver: false, worldSize: WORLD_SIZE };
  const _cinOut: DisasterCameraTakeover = {
    mode: 'camera',
    kind: 'orbital_crash',
    label: '',
    subtitle: '',
    focusX: 0,
    focusZ: 0,
    targetHeight: 0,
  };
  const cataclysmOverlayEl = document.getElementById('cataclysm-cinematic-overlay') as HTMLElement | null;
  const cataclysmLabelEl = document.getElementById('cataclysm-cinematic-label') as HTMLElement | null;
  const cataclysmSubtitleEl = document.getElementById('cataclysm-cinematic-subtitle') as HTMLElement | null;
  let sectorNewsHeadline = '';
  let sectorNewsBatchLines: string[] = [];
  let sectorAdSlogans: string[] = [];
  let sectorShopNames: string[] = [];
  const placeKillsByName = new Map<string, number>();
  const placeLossesByName = new Map<string, number>();
  const trackedCombatCoords = new Map<
    number,
    { ref: { hp: number }; team: number; x: number; z: number; seen: number; visible: boolean }
  >();
  let combatSweepStamp = 0;
  let lastTickerRefreshSec = -999;
  let tickerFetchInFlight = false;
  let lastDestroyedBridgeCount = 0;
  let lastTickerDisaster = '';
  let lastCapturedRelics = 0;
  let lastCinKind = '';
  let lastCinTitle = '';
  let lastCinSubtitle = '';
  let lastFrameSimTick = -1;
  let lastObserverHudSig = '';
  let lastSignageExtractTick = -1;
  let lastSignageExtractSec = -999;
  let canvasCssDirty = true;
  let cachedCanvasCssW = 0;
  let cachedCanvasCssH = 0;
  let lastSyncDprCap = -1;
  let lastFrameCostKey = '';
  let lastAppliedReliefLevel = -1;
  let lastAppliedReliefDprCap: number | null = -1;
  let lastAppliedReliefDprScale = -1;
  let lastAppliedReliefAllowRtGi: boolean | null = null;
  let lastAppliedReliefShadowCadence = -1;
  let lastAppliedReliefMaxLights = -1;
  let lastAppliedReliefParticleScale = -1;
  let lastAppliedReliefAllowExtraShadows: boolean | null = null;
  const renderHoverWorld = { wx: 0, wy: 0 as number | undefined, wz: 0, active: false };
  const renderSelectedIds = new Set<number>();
  const renderUiStateObj: Record<string, any> = {
    ...uiState,
    selectedIds: renderSelectedIds,
    placement: null,
    hoverWorld: null,
    modalOpen: false,
    canvasCssWidth: 0,
  };
  let cachedLocalStorageCallsign: string | null =
    typeof localStorage !== 'undefined' ? localStorage.getItem('malfuture_callsign') : null;
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', (ev) => {
      if (ev.key === 'malfuture_callsign') cachedLocalStorageCallsign = ev.newValue;
    });
  }
  let cachedCallsignsKey = '';
  let cachedCallsignsMap: Record<number, string> = {};

  const btnVoicePtt = document.getElementById('btn-voice-ptt');
  const syncVoiceBtnUi = () => {
    if (!btnVoicePtt) return;
    btnVoicePtt.hidden = !settings.voiceCmdEnabled;
    const listening = Boolean(voiceCommander?.isListening?.());
    btnVoicePtt.classList.toggle('active', listening);
    btnVoicePtt.setAttribute('aria-pressed', String(listening));
  };

  const btnFullscreenEl = document.getElementById('btn-fullscreen') as HTMLButtonElement | null;
  if (btnFullscreenEl && isTauriRuntime()) {
    btnFullscreenEl.hidden = true;
  }
  const syncRtsStatusUi = () => {
    const isDesktop = isTauriRuntime();
    const isFs = isDesktop || (typeof document !== 'undefined' && Boolean(document.fullscreenElement));
    const kbLocked = Boolean(inputRef?.isKeyboardLocked?.());
    const ptrLocked = Boolean(inputRef?.isPointerLocked?.());
    if (btnFullscreenEl) {
      btnFullscreenEl.hidden = isDesktop;
      btnFullscreenEl.classList.toggle('active', isFs);
      btnFullscreenEl.setAttribute('aria-pressed', isFs ? 'true' : 'false');
    }
    dialogsRef?.setNativeRtsStatus?.({
      enabled: Boolean(settings.nativeRtsControls),
      fullscreen: isFs,
      keyboardLocked: kbLocked,
      pointerLocked: ptrLocked,
    });
  };

  const syncKeybinds = createKeybindSync((map) => saveKeybindMap(map));
  const applyAccessibilitySettings = () => {
    const effectiveReducedMotion = resolveEffectiveReducedMotion(settings.reducedMotionMode);
    setActiveColorblindMode(settings.colorblindMode);
    if (typeof document !== 'undefined' && document.documentElement) {
      document.documentElement.dataset.colorblind = settings.colorblindMode;
      // 'true' and 'false' are the in-game On and Off and override the OS media query in the stylesheets;
      // Auto leaves the OS setting in charge ('auto'), so a change there still applies live.
      document.documentElement.dataset.reducedMotion = reducedMotionDataset(
        settings.reducedMotionMode,
        effectiveReducedMotion
      );
      activeUserHudScale = settings.hudScale;
      syncViewportUiScale();
    }
    holoComms.setCaptionsEnabled(settings.captionsEnabled);
    holoComms.setReducedMotion(settings.reducedMotionMode === 'auto' ? null : effectiveReducedMotion);
    ftueCoach.setReducedMotion(effectiveReducedMotion);

    uiState.reducedMotion = effectiveReducedMotion;
    campaignSession?.syncAccessibilitySettings({
      soundCaptionsEnabled: Boolean(settings.soundCaptionsEnabled),
      reducedMotion: effectiveReducedMotion,
    });
    (audio as { setCaptionsEnabled?: (v: boolean) => void }).setCaptionsEnabled?.(settings.captionsEnabled);
    (camera as { setReducedMotion?: (v: boolean) => void }).setReducedMotion?.(effectiveReducedMotion);
    if (effectiveReducedMotion && activeIntro) {
      activeIntro.reducedMotion = true;
      finishMatchIntro(false);
    }
    // Impact frames, hitstop, hit tilt and the brownout flicker read this through the renderer.
    if (renderer) setImpactFrameReducedMotion(renderer, effectiveReducedMotion);
    // Only a changed map (or a receiver that has not had it yet) is pushed: re-pushing rebuilt the build grid
    // and keybind rows on every mute, speed or volume change.
    syncKeybinds(settings.keybinds, [ftueCoach, inputRef, hudRef, dialogsRef], (r, map) => {
      if (r === inputRef) inputRef?.setKeybinds?.(map, false);
      else r.setKeybinds?.(map);
    });
  };

  // In Auto mode, follow the OS reduced-motion preference live (camera shake, glides, impact frames, HUD).
  try {
    const reducedMotionQuery =
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null;
    reducedMotionQuery?.addEventListener?.('change', () => {
      if (settings.reducedMotionMode === 'auto') applyAccessibilitySettings();
    });
  } catch {
    // matchMedia unavailable: Auto mode keeps the value read at start-up.
  }

  const mergeSettingsPatch = (prev: MainSettings, patch: Partial<MainSettings>): MainSettings => ({
    ...prev,
    ...patch,
    masterVol: clamp(Number(patch.masterVol ?? prev.masterVol), 0, 1),
    sfxVol: clamp(Number(patch.sfxVol ?? prev.sfxVol), 0, 1),
    musicVol: clamp(Number(patch.musicVol ?? prev.musicVol), 0, 1),
    voicesDisabled: (patch.voicesDisabled ?? prev.voicesDisabled) === true,
    panSpeed: clamp(Number(patch.panSpeed ?? prev.panSpeed), 0.5, 2.0),
    simSpeed: (patch.simSpeed ?? prev.simSpeed) === 2 ? 2 : 1,
    quality:
      patch.quality === 'low' || patch.quality === 'medium' || patch.quality === 'high' ? patch.quality : prev.quality,
    outlines: patch.outlines !== undefined ? Boolean(patch.outlines) : Boolean(prev.outlines),
    shadows: patch.shadows !== undefined ? Boolean(patch.shadows) : Boolean(prev.shadows),
    bloom: patch.bloom !== undefined ? Boolean(patch.bloom) : Boolean(prev.bloom),
    rayTracing: patch.rayTracing !== undefined ? Boolean(patch.rayTracing) : Boolean(prev.rayTracing),
    cursorLight: patch.cursorLight !== undefined ? Boolean(patch.cursorLight) : Boolean(prev.cursorLight),
    hdrEnabled: patch.hdrEnabled !== undefined ? Boolean(patch.hdrEnabled) : Boolean(prev.hdrEnabled),
    liveSignageEnabled:
      patch.liveSignageEnabled !== undefined ? Boolean(patch.liveSignageEnabled) : Boolean(prev.liveSignageEnabled),
    perfGovernorEnabled:
      patch.perfGovernorEnabled !== undefined ? Boolean(patch.perfGovernorEnabled) : Boolean(prev.perfGovernorEnabled),
    wakeLockEnabled:
      patch.wakeLockEnabled !== undefined ? Boolean(patch.wakeLockEnabled) : Boolean(prev.wakeLockEnabled),
    nativeRtsControls:
      patch.nativeRtsControls !== undefined ? Boolean(patch.nativeRtsControls) : Boolean(prev.nativeRtsControls),
    voiceCmdEnabled:
      patch.voiceCmdEnabled !== undefined ? Boolean(patch.voiceCmdEnabled) : Boolean(prev.voiceCmdEnabled),
    webmcpEnabled: patch.webmcpEnabled !== undefined ? Boolean(patch.webmcpEnabled) : Boolean(prev.webmcpEnabled),
    localAiEnabled: patch.localAiEnabled !== undefined ? Boolean(patch.localAiEnabled) : Boolean(prev.localAiEnabled),
    dayNightEnabled:
      patch.dayNightEnabled !== undefined ? Boolean(patch.dayNightEnabled) : Boolean(prev.dayNightEnabled),
    weatherEnabled: patch.weatherEnabled !== undefined ? Boolean(patch.weatherEnabled) : Boolean(prev.weatherEnabled),
    matchIntroMode:
      patch.matchIntroMode !== undefined ? normalizeMatchIntroMode(patch.matchIntroMode) : prev.matchIntroMode,
    resetCameraAtStart:
      patch.resetCameraAtStart !== undefined ? Boolean(patch.resetCameraAtStart) : Boolean(prev.resetCameraAtStart),
    colorblindMode:
      patch.colorblindMode !== undefined ? normalizeColorblindMode(patch.colorblindMode) : prev.colorblindMode,
    captionsEnabled:
      patch.captionsEnabled !== undefined ? Boolean(patch.captionsEnabled) : Boolean(prev.captionsEnabled),
    soundCaptionsEnabled:
      patch.soundCaptionsEnabled !== undefined
        ? Boolean(patch.soundCaptionsEnabled)
        : Boolean(prev.soundCaptionsEnabled),
    reducedMotionMode:
      patch.reducedMotionMode !== undefined
        ? normalizeReducedMotionMode(patch.reducedMotionMode)
        : prev.reducedMotionMode,
    hudScale: clamp(Number(patch.hudScale ?? prev.hudScale ?? 1), UI_USER_SCALE_MIN, UI_USER_SCALE_MAX),
    keybinds: patch.keybinds ? normalizeKeybindMap(patch.keybinds) : prev.keybinds,
  });

  const applySettings = (patch: Partial<MainSettings> = {}) => {
    const prevVoice = Boolean(settings.voiceCmdEnabled);
    const prevVoicesDisabled = settings.voicesDisabled;
    settings = {
      ...mergeSettingsPatch(settings, patch),
      simSpeed: (patch.simSpeed ?? settings.simSpeed) === 2 ? 2 : 1,
    };
    frameHold.wake();
    applyAccessibilitySettings();
    uiState.muted = Boolean(settings.sfxMuted);
    uiState.musicMuted = Boolean(settings.musicMuted);
    uiState.simSpeed = settings.simSpeed;
    uiState.showDebug = Boolean(settings.showDebug);
    audio.setMasterVolume(settings.masterVol);
    audio.setVolume(settings.sfxVol);
    audio.setMuted(uiState.muted);
    if (settings.voicesDisabled !== prevVoicesDisabled) audio.setVoicesDisabled(settings.voicesDisabled);
    ambience.setMasterVolume(settings.masterVol);
    ambience.setVolume(settings.sfxVol);
    ambience.setMuted(uiState.muted);
    music.setMasterVolume(settings.masterVol);
    music.setVolume(settings.musicVol);
    music.setMuted(uiState.musicMuted);
    music.setSuppressed(Boolean(campaignSession?.isActive()));
    syncAudioSleep();
    campaignSession?.syncAudioSettings({
      master: settings.masterVol,
      music: settings.musicVol,
      sfx: settings.sfxVol,
      voice: settings.voicesDisabled ? 0 : settings.sfxVol,
      muted: uiState.muted,
      musicMuted: uiState.musicMuted,
    });
    renderer?.setGraphicsOptions({
      quality: settings.quality,
      outlines: settings.outlines,
      shadows: settings.shadows,
      bloom: settings.bloom,
      rayTracing: settings.rayTracing,
      cursorLight: settings.cursorLight,
      hdrEnabled: settings.hdrEnabled,
      liveSignage: settings.quality === 'low' ? false : settings.liveSignageEnabled,
    });
    canvasCssDirty = true;
    renderer?.setCursorLightEnabled?.(settings.cursorLight);
    perfGovernor.setEnabled(settings.perfGovernorEnabled);
    void wakeLock.setEnabled(settings.wakeLockEnabled);
    localAi.setEnabled(settings.localAiEnabled);
    webMcp?.setEnabled(settings.webmcpEnabled);
    if (patch.webmcpEnabled === true && !webMcp) void requestAgent(true);
    if (webMcp) {
      dialogsRef?.setWebMcpStatus?.({
        enabled: webMcp.isEnabled(),
        available: webMcp.isSupported(),
        source: webMcp.getModelContextSource(),
      });
    }
    voiceCommander?.setEnabled(settings.voiceCmdEnabled);
    if (!prevVoice && settings.voiceCmdEnabled) {
      voiceOrNotice('voice_online', sim?.teams?.[getLocalTeam()]?.faction || 'ironbloom');
    }
    syncVoiceBtnUi();
    if (inputRef) {
      inputRef.panSpeedMult = settings.panSpeed;
      if (typeof inputRef.setEdgeScrollEnabled === 'function') {
        inputRef.setEdgeScrollEnabled(Boolean(settings.edgeScroll));
      } else {
        inputRef.edgeScrollEnabled = Boolean(settings.edgeScroll);
      }
      if (!settings.edgeScroll && inputRef.isPointerLocked?.()) {
        inputRef.releasePointerLock?.();
      }
      inputRef.setNativeRtsControls?.(settings.nativeRtsControls);
    }
    syncRtsStatusUi();
    if (sim && !replayManager.playback) {
      sim.speed = uiState.simSpeed;
      // The replay header stores the match's starting day/night and weather, and weather draws
      // from the sim RNG, so both stay as they started while a match is recorded.
      if (applyEnvironmentSettings(sim, settings, getReplayRecorderState()) === 'refused') {
        hudRef?.showToast?.(
          t(
            'uiFront.main.envLockedRecording',
            undefined,
            'Day/night and weather stay as they started while this match is recorded'
          ),
          2600
        );
      }
    }
    dialogsRef?.applySettingsToUI(settings);
    dialogsRef?.setHdrStatus?.(renderer?.getHdrStatus?.());
    dialogsRef?.setWakeLockSupported?.(wakeLock.isSupported());
    bootSplashRef?.syncAudio?.(music.getState());
    saveSettings();
  };

  const setPaused = (paused: boolean) => {
    uiState.paused = Boolean(paused);
    if (sim) sim.paused = uiState.paused;
    ambience.setPauseMuted(uiState.paused);
    music.setPauseMuted(uiState.paused);
    campaignSession?.setPaused(uiState.paused);
    syncWakeLockWanted();
  };

  let syncReplayBarUi: () => void = () => {};
  let startReplayPlayback: (replayData: ReplayData, opts?: { pausedForBriefing?: boolean }) => void = () => {};

  const togglePause = () => {
    if (soloDefeat.open) return;
    if (replayManager.playback) {
      const pb = replayManager.playback;
      if (pb.ended) {
        startReplayPlayback(pb.replay);
      } else {
        pb.togglePause();
        setPaused(!pb.playing || pb.paused);
        syncReplayBarUi();
      }
      audio.playClick();
      return;
    }
    setPaused(!uiState.paused);
    audio.playClick();
  };

  const toggleMute = () => {
    unlockAudio();
    applySettings({ sfxMuted: !uiState.muted });
    if (!uiState.muted) audio.playClick();
  };

  const toggleMusicMute = () => {
    unlockAudio();
    applySettings({ musicMuted: !uiState.musicMuted });
    audio.playClick();
  };

  applySettings();

  let joinParam = '';
  let replayParam = '';
  try {
    const sp = new URLSearchParams(window.location.search);
    joinParam = normalizeRoomCode(sp.get('room') || sp.get('join') || '');
    replayParam = (sp.get('replay') || '').trim();
  } catch {
    // Ignore malformed query strings
  }
  const devReviewUrlOpts = import.meta.env.DEV ? parseReviewUrlParams(window.location.search) : null;
  let devReviewActive = false;
  let devReviewTimeOfDay = REVIEW_NIGHT_TIME_OF_DAY;
  let devReviewPoses: ReviewPose[] = [];

  const bootSplash = new BootSplashController({
    music,
    onUnlockAudio: unlockAudio,
    onToggleMute: toggleMusicMute,
  });
  bootSplashRef = bootSplash;
  music.tryAutoplay(() => bootSplashRef?.syncAudio?.(music.getState()));

  bootSplash.setStage(16, t('uiFront.main.boot.displayStorage', undefined, 'INITIALIZING DISPLAY & SAVE STORAGE'));
  await nextFrame();
  await storageReady;
  if (!globalThis.__MALFUTURE_NO_CAMPAIGN__)
    await storage.loadCampaignProfiles({ markInterruptedRuns: false, persistRecovery: false }).catch(() => {});
  bootSplash.setStage(34, t('uiFront.main.boot.forgingArsenal', undefined, 'FORGING PROCEDURAL 3D ARSENAL'));
  await nextFrame();
  await openingMapMade();
  const openingMap = replayParam ? null : matchMap(currentMatchOpts.mapId, undefined, currentMatchOpts.procedural);
  const models = await modelsUploaded;
  let builders: Awaited<ReturnType<typeof loadBuilders>> | undefined;
  const loadCampaignModels = async () => {
    if (!globalThis.__MALFUTURE_NO_CAMPAIGN__) builders ??= await loadBuilders();
  };

  bootSplash.setStage(48, t('uiFront.main.boot.inkingVisuals', undefined, 'INKING COMIC VISUALS & NEON LIGHT'));
  await nextFrame();
  inking = true;
  await pixelsBaked();
  carveReliefAhead();
  renderer = await ComicRenderer.createAsync(
    gameCanvas,
    models as unknown as ModelLibraryLike,
    {
      hdrEnabled: settings.hdrEnabled,
      hdrOverlay: true,
      onHdrChange: () => {
        frameHold.wake();
        dialogsRef?.setHdrStatus?.(renderer?.getHdrStatus?.());
      },
      liveSignageEnabled: settings.liveSignageEnabled,
      campaignScenery: globalThis.__MALFUTURE_NO_CAMPAIGN__
        ? undefined
        : () => {
            const scenery = builders!.createCampaignScenery(gl, uploadMeshWithBounds);
            packModelsWhenIdle(scenery);
            return scenery as unknown as NonNullable<ModelLibraryLike['props']>;
          },
    },
    programs
  );
  const campaignFilm = globalThis.__MALFUTURE_NO_CAMPAIGN__
    ? null
    : installCampaignFilm(renderer, gameCanvas, loadCampaignModels);
  applySettings();

  let dialogs!: DialogsController;
  let minimap!: MinimapController;
  let hud!: HUDController;
  let input!: InputController;
  let observerHud!: ObserverHud;
  let consumeSelectionSwaps: () => void = () => {};
  let pushMatchHistoryGuard: () => void = () => {};
  let ensureFrameLoop: () => void = () => {};

  const cycleSpeed = () => {
    applySettings({ simSpeed: uiState.simSpeed === 1 ? 2 : 1 });
    audio.playClick();
  };

  const prevMusicTrack = () => {
    unlockAudio();
    music.prevTrack?.();
    audio.playClick();
  };

  const nextMusicTrack = () => {
    unlockAudio();
    music.nextTrack();
    audio.playClick();
  };

  /**
   * Ends the running glide. The opening move (the intro or the locked glide) ends only when `force` is set:
   * a loaded save replaces it.
   */
  const cancelCameraGlide = (force = false) => {
    if (cameraTourPath) {
      // A cancelled tour still ends on the pose it started from (its last keyframe), not mid-path
      const tourKeys = cameraTourPath.path.keyframes;
      const returnKey = tourKeys[tourKeys.length - 1];
      cameraTourPath = null;
      if (returnKey) applyCameraPathPose(camera, returnKey);
    }
    if (activeIntro) {
      if (force) skipMatchIntro();
      return;
    }
    if (!cameraGlide || !canCancelCameraGlide(cameraGlide, force)) return;
    cameraGlide = null;
    camera.goalTargetX = camera.targetX;
    camera.goalTargetZ = camera.targetZ;
    camera.goalHeight = camera.height;
  };

  const resolvePlayerCallsigns = (): Record<number, string> => {
    const lobby = netSession.getLobbyState();
    const slots = Array.isArray(lobby?.slots) ? lobby.slots : [];
    const localTeam = getLocalTeam();
    const fallbackRaw =
      netSession.callsign || dialogsRef?.mpCallsignInput?.value || cachedLocalStorageCallsign || 'CMDR';
    if (dialogsRef?.mpCallsignInput?.value && dialogsRef.mpCallsignInput.value !== cachedLocalStorageCallsign) {
      cachedLocalStorageCallsign = dialogsRef.mpCallsignInput.value;
    }
    let key = `${localTeam}|${fallbackRaw}|${slots.length}`;
    for (let i = 0; i < slots.length; i++) {
      const s = slots[i];
      if (!s || s.type === 'open') continue;
      key += `|${s.type}:${s.name || ''}`;
    }
    if (key === cachedCallsignsKey) return cachedCallsignsMap;

    const map: Record<number, string> = {};
    let teamIdx = 0;
    for (let i = 0; i < slots.length; i++) {
      const s = slots[i];
      if (!s || s.type === 'open') continue;
      if (s.type === 'human' && s.name) {
        map[teamIdx] = sanitizeCallsignForSignage(s.name);
      }
      teamIdx++;
    }
    if (localTeam >= 0 && !map[localTeam]) {
      map[localTeam] = sanitizeCallsignForSignage(fallbackRaw);
    }
    cachedCallsignsKey = key;
    cachedCallsignsMap = map;
    return map;
  };

  const collectMapPlaceContext = (activeSim: Simulation | null) => {
    const mapGeo = (activeSim?.map || {}) as unknown as {
      id?: string;
      name?: string;
      seed?: number;
      mapTheme?: { id?: string; signTone?: string };
      urbanDistricts?: Array<{ name?: string; label?: string; cx?: number; cz?: number }>;
      worldGraph?: { places?: Array<{ kind?: string; name?: string; tx?: number; tz?: number }> };
      sceneSites?: Array<{
        id: string;
        kitId: string;
        name: string;
        zone?: string;
        state?: string;
        rule?: unknown;
        hazardKind?: unknown;
        tx?: number;
        tz?: number;
      }>;
    };
    // Prompts and the ticker follow the minimap rule: a place is named only once the local team has
    // explored it. Site lore is asked for any six sites, since it shows only on explored sites.
    const fogView = activeSim?.fog as unknown as { isExplored?: (tx: number, tz: number) => boolean } | undefined;
    const explored = (tx: number | undefined, tz: number | undefined): boolean =>
      typeof fogView?.isExplored !== 'function' ||
      (typeof tx === 'number' && typeof tz === 'number' && fogView.isExplored(Math.floor(tx), Math.floor(tz)));
    const districts = new Set<string>();
    for (const d of mapGeo.urbanDistricts || []) {
      const name = String(d?.name || d?.label || '').trim();
      if (name && explored(d?.cx, d?.cz)) districts.add(name);
    }
    const landmarks = new Set<string>();
    const sites: Array<{ id: string; name: string; kitId: string; zone?: string; authoredLore?: string }> = [];
    for (const s of mapGeo.sceneSites || []) {
      if (!s || s.rule || s.hazardKind || !s.name) continue;
      if (explored(s.tx, s.tz)) landmarks.add(s.name);
      if (sites.length < 6) {
        sites.push({
          id: s.id,
          name: s.name,
          kitId: s.kitId,
          zone: s.zone,
          authoredLore: getSceneKitLore(s.kitId, s.state, s.zone).lore,
        });
      }
    }
    for (const p of mapGeo.worldGraph?.places || []) {
      if (!p?.name || !explored(p.tx, p.tz)) continue;
      if (p.kind === 'district') districts.add(p.name);
      else if (p.kind === 'scene') landmarks.add(p.name);
    }
    const districtNames = [...districts];
    const landmarkNames = [...landmarks];
    return {
      mapId: mapGeo.id || currentMatchOpts.mapId || 'rustbasin',
      mapName: mapGeo.name || MAPS[mapGeo.id || currentMatchOpts.mapId || '']?.name || 'CONTESTED SECTOR',
      themeId: mapGeo.mapTheme?.id,
      signTone: mapGeo.mapTheme?.signTone,
      districtNames,
      landmarkNames,
      placeNames: [...new Set([...districtNames, ...landmarkNames])],
      sites,
      seed: mapGeo.seed,
    };
  };

  const triggerMatchStartSignageBatch = (activeSim: Simulation, factionId: string) => {
    const placeCtx = collectMapPlaceContext(activeSim);
    if (!settings.localAiEnabled) return;
    void localAi
      .generateMatchSignageCopyBatch({
        mapId: placeCtx.mapId,
        mapName: placeCtx.mapName,
        themeId: placeCtx.themeId,
        signTone: placeCtx.signTone,
        faction: factionId,
        districtNames: placeCtx.districtNames,
        landmarkNames: placeCtx.landmarkNames,
        sites: placeCtx.sites,
        seed: placeCtx.seed,
      })
      .then((batch) => {
        if (sim !== activeSim || !batch) return;
        sectorNewsBatchLines = Array.isArray(batch.tickerLines) ? batch.tickerLines : [];
        sectorAdSlogans = Array.isArray(batch.adSlogans) ? batch.adSlogans : [];
        sectorShopNames = Array.isArray(batch.shopNames) ? batch.shopNames : [];
        if (batch.tickerLines?.length > 0 && !sectorNewsHeadline) {
          sectorNewsHeadline = batch.tickerLines[0];
        }
        // Only model lines replace the authored lore; the fallback would only repeat it with a district.
        if (batch.source === 'ai' && batch.siteLore && Object.keys(batch.siteLore).length > 0 && activeSim.map) {
          const m = activeSim.map as unknown as { aiSiteLore?: Record<string, string> };
          m.aiSiteLore = { ...(m.aiSiteLore || {}), ...batch.siteLore };
        }
      })
      .catch(() => {});
  };

  // Losses near each place, for the debrief. The sim keeps no death record with the killer's team, so
  // this counts entities that leave the sim with no hit points left (deploying, packing and selling
  // keep theirs): the local team's own as losses, and enemies last seen in view as enemy losses
  // (allies and enemies in fog are not counted). Records are updated in place.
  const recordPlaceCombatStats = (activeSim: Simulation, localTeam: number) => {
    const places = (
      activeSim.map as unknown as { worldGraph?: { places?: Array<{ name?: string; tx: number; tz: number }> } }
    )?.worldGraph?.places;
    if (!Array.isArray(places) || places.length === 0) return;
    const stamp = ++combatSweepStamp;
    const fogView = activeSim.fog as unknown as { isVisible?: (tx: number, tz: number) => boolean } | null;
    const track = (ref: { hp: number }, id: number, team: number, x: number, z: number) => {
      const visible =
        team === localTeam ||
        typeof fogView?.isVisible !== 'function' ||
        fogView.isVisible(Math.floor(x / TILE_SIZE), Math.floor(z / TILE_SIZE));
      const rec = trackedCombatCoords.get(id);
      if (rec) {
        rec.ref = ref;
        rec.team = team;
        rec.x = x;
        rec.z = z;
        rec.seen = stamp;
        rec.visible = visible;
      } else {
        trackedCombatCoords.set(id, { ref, team, x, z, seen: stamp, visible });
      }
    };
    for (let i = 0; i < activeSim.units.length; i++) {
      const u = activeSim.units[i];
      if (u && !u.dead && u.hp > 0) track(u, u.id, u.team, u.x, u.z);
    }
    for (let i = 0; i < activeSim.buildings.length; i++) {
      const b = activeSim.buildings[i];
      if (b && !b.dead && b.hp > 0) track(b, b.id, b.team, b.x, b.z);
    }
    for (const [id, rec] of trackedCombatCoords) {
      if (rec.seen === stamp) continue;
      trackedCombatCoords.delete(id);
      if (rec.ref.hp > 0) continue;
      const isOwn = rec.team === localTeam;
      if (!isOwn && !(rec.visible && activeSim.isEnemyTeam(localTeam, rec.team))) continue;
      const tx = rec.x / TILE_SIZE - 0.5;
      const tz = rec.z / TILE_SIZE - 0.5;
      let nearestName = '';
      let bestDistSq = Infinity;
      for (let i = 0; i < places.length; i++) {
        const p = places[i];
        if (!p?.name) continue;
        const dSq = (p.tx - tx) * (p.tx - tx) + (p.tz - tz) * (p.tz - tz);
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          nearestName = p.name;
        }
      }
      if (!nearestName) continue;
      const byName = isOwn ? placeLossesByName : placeKillsByName;
      byName.set(nearestName, (byName.get(nearestName) ?? 0) + 1);
    }
  };

  const refreshSectorNewsTicker = (activeSim: Simulation | null, nowTimeSec: number) => {
    if (!activeSim || tickerFetchInFlight) return;
    tickerFetchInFlight = true;
    lastTickerRefreshSec = nowTimeSec;
    const localTeam = getLocalTeam();
    const ts = activeSim.teams?.[localTeam];
    const placeCtx = collectMapPlaceContext(activeSim);
    const mapGeo = (activeSim.map || {}) as unknown as {
      bridges?: Array<unknown>;
      tunnels?: Array<unknown>;
    };
    const liveBridges = activeSim.worldMechanics?.bridges || [];
    const bridgeCount = liveBridges.length > 0 ? liveBridges.length : (mapGeo.bridges?.length ?? 0);
    const intactBridges =
      liveBridges.length > 0 ? liveBridges.filter((b) => b && b.state !== 'destroyed').length : bridgeCount;
    const sw = (activeSim.buildings || []).find(
      (b) => b && !b.dead && b.hp > 0 && b.team === localTeam && b.type === 'superweapon'
    ) as { cooldown?: number; maxCooldown?: number } | undefined;
    const swPct = sw ? Math.round(clamp(1 - (sw.cooldown ?? 0) / Math.max(1, sw.maxCooldown ?? 90), 0, 1) * 100) : 0;
    const callsigns = resolvePlayerCallsigns();
    const disasterRaw = (activeSim.disasters as { activeDisaster?: { type?: string } | null } | null | undefined)
      ?.activeDisaster?.type;
    void localAi
      .generateSectorTickerHeadline({
        mapId: placeCtx.mapId,
        mapName: placeCtx.mapName,
        themeId: placeCtx.themeId,
        signTone: placeCtx.signTone,
        faction: ts?.faction || 'ironbloom',
        playerCallsign: callsigns[localTeam],
        matchTimeSec: activeSim.time ?? nowTimeSec,
        credits: ts?.credits ?? 0,
        alloy: ts?.alloy ?? 0,
        districtNames: placeCtx.districtNames,
        landmarkNames: placeCtx.landmarkNames,
        cachedBatchLines: sectorNewsBatchLines,
        bridgeCount,
        intactBridges,
        tunnelCount: Array.isArray(mapGeo.tunnels) ? mapGeo.tunnels.length : 0,
        activeDisaster: disasterRaw ? disasterRaw.replace(/_/g, ' ') : null,
        superweaponPct: swPct,
        superweaponReady: Boolean(sw && (sw.cooldown ?? 0) <= 0),
        unitsLost: (ts as { unitsLost?: number } | undefined)?.unitsLost ?? 0,
        seed: Math.floor((activeSim.time ?? nowTimeSec) / 18),
      })
      .then((res) => {
        if (sim === activeSim && res?.headline) {
          sectorNewsHeadline = res.headline;
        }
      })
      .catch(() => {})
      .finally(() => {
        tickerFetchInFlight = false;
      });
  };

  const resolveLocalYardAndCancelGlide = () => {
    if (!sim || sim.isCinematicLocked?.() || isOpeningCameraHeld()) return null;
    cancelCameraGlide();
    const localTeam = getLocalTeam();
    const yard = sim.buildings.find((b) => b && !b.dead && b.hp > 0 && b.team === localTeam && b.type === 'yard');
    return { localTeam, yard };
  };

  const jumpToHomeYard = () => {
    const resolved = resolveLocalYardAndCancelGlide();
    if (!resolved || !sim) return;
    inputRef?.goHome(sim as unknown as InputSimLike);
    audio.playClick();
  };

  const toggleFullscreen = async () => {
    if (isTauriRuntime()) return;
    unlockAudio();
    audio.playClick();
    if (typeof document === 'undefined') return;
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen?.();
      } else {
        const target = document.documentElement;
        if (typeof target?.requestFullscreen === 'function') {
          await target.requestFullscreen();
        }
        await inputRef?.syncPlatformLocks?.();
        if (settings.nativeRtsControls && settings.edgeScroll && !dialogs.isAnyModalOpen()) {
          await inputRef?.requestConfinedPointer?.();
        }
      }
    } catch {
      hudRef?.showToast?.(
        t(
          'uiFront.main.fullscreenPermission',
          undefined,
          'Fullscreen requires browser permission — try clicking again'
        ),
        2400
      );
    }
    syncRtsStatusUi();
  };
  btnFullscreenEl?.addEventListener('click', () => {
    void toggleFullscreen();
  });

  const openSettingsModal = () => {
    dialogsRef?.setHdrStatus?.(renderer?.getHdrStatus?.());
    dialogsRef?.setWakeLockSupported?.(wakeLock.isSupported());
    dialogsRef?.openSettings(settings, { currentlyPaused: uiState.paused });
    syncRtsStatusUi();
    void localAi.getStatus().then((st) => dialogsRef?.setLocalAiStatus?.(st));
    void voiceCommander?.checkAvailability?.().then((st) => dialogsRef?.setVoiceStatus?.(st));
    audio.playClick();
  };

  const jumpToAlert = () => {
    if (!sim || sim.isCinematicLocked?.() || isOpeningCameraHeld()) return;
    const activeSim = sim;
    cancelCameraGlide();
    const jumpAndLock = (x: number, z: number) => {
      camera.jumpTo(x, z);
      if (typeof audio.playRadarPing === 'function') {
        audio.playRadarPing('lock', activeSim.teams?.[getLocalTeam()]?.faction);
      } else {
        audio.playClick();
      }
    };
    const ping = typeof sim.getLatestAlertPing === 'function' ? sim.getLatestAlertPing() : null;
    const hasLivePing = Array.isArray(sim.alertPings) && sim.alertPings.length > 0;
    if (hasLivePing && ping && Number.isFinite(ping.x) && Number.isFinite(ping.z)) {
      jumpAndLock(ping.x, ping.z);
      return;
    }
    const chipJump = hudRef?.hudV2?.getLatestJumpableAlert?.();
    if (chipJump && Number.isFinite(chipJump.x) && Number.isFinite(chipJump.z)) {
      jumpAndLock(chipJump.x, chipJump.z);
      return;
    }
    const findViewerAlert = (maxAgeSec?: number): (typeof activeSim.alerts)[number] | null => {
      if (!activeSim.alerts || activeSim.alerts.length === 0) return null;
      const alertView = {
        localTeam: isObserving() ? povTeam : getLocalTeam(),
        ignoreFog: Boolean(renderer?.ignoreFog),
        isAllyTeam: (a: number, b: number) => Boolean(activeSim.isAllyTeam?.(a, b)),
      };
      const now = activeSim.time ?? 0;
      for (let i = activeSim.alerts.length - 1; i >= 0; i--) {
        const a = activeSim.alerts[i];
        if (!a || !isAlertForViewer(a, alertView)) continue;
        if (maxAgeSec !== undefined && now - (a.time ?? 0) >= maxAgeSec) break;
        // Skip alerts emitted without real world coordinates (e.g. legacy (0, 0) placeholders).
        if (!Number.isFinite(a.x) || !Number.isFinite(a.z) || (a.x === 0 && a.z === 0)) continue;
        return a;
      }
      return null;
    };
    // Match the alert ticker button: prefer a fresh viewer alert over an already-expired ping.
    const freshAlert = findViewerAlert(10.0);
    if (freshAlert) {
      jumpAndLock(freshAlert.x ?? WORLD_SIZE * 0.5, freshAlert.z ?? WORLD_SIZE * 0.5);
      return;
    }
    if (ping && Number.isFinite(ping.x) && Number.isFinite(ping.z)) {
      jumpAndLock(ping.x, ping.z);
      return;
    }
    const latest = findViewerAlert();
    if (latest) {
      jumpAndLock(latest.x ?? WORLD_SIZE * 0.5, latest.z ?? WORLD_SIZE * 0.5);
      return;
    }
    if (sim.gameMode === 'siege_protocol') {
      const wsSnap = sim.waveSurvival?.getSnapshot?.();
      const p0 = wsSnap?.activePortals?.[0];
      if (
        p0 &&
        typeof p0.x === 'number' &&
        typeof p0.z === 'number' &&
        Number.isFinite(p0.x) &&
        Number.isFinite(p0.z)
      ) {
        jumpAndLock(p0.x, p0.z);
        return;
      }
    }
    jumpToHomeYard();
  };

  const jumpToAlertAt = (x: number, z: number) => {
    if (!sim || sim.isCinematicLocked?.() || isOpeningCameraHeld()) return;
    if (!Number.isFinite(x) || !Number.isFinite(z)) return;
    cancelCameraGlide();
    camera.jumpTo(x, z);
    if (typeof audio.playRadarPing === 'function') {
      audio.playRadarPing('lock', sim.teams?.[getLocalTeam()]?.faction);
    } else {
      audio.playClick();
    }
  };

  /** Select the unit at `cycleIdx` among your matching units and centre on it. Returns the next index. */
  const selectNextWorker = (matches: (u: SimUnitState) => boolean, cycleIdx: number): number => {
    const localTeam = getLocalTeam();
    const workers = (sim?.units ?? []).filter((u) => u && u.team === localTeam && matches(u));
    if (workers.length === 0) return cycleIdx;
    const worker = workers[cycleIdx % workers.length];
    uiState.selectedIds = [worker.id];
    camera.jumpTo(worker.x ?? worker.wx ?? WORLD_SIZE * 0.5, worker.z ?? worker.wz ?? WORLD_SIZE * 0.5);
    audio.playClick();
    return (cycleIdx + 1) % workers.length;
  };

  const jumpToHarvester = () => {
    if (!sim || sim.isCinematicLocked?.() || isOpeningCameraHeld()) return;
    cancelCameraGlide();
    harvCycleIdx = selectNextWorker((u) => isHarvesterDockUnit(u), harvCycleIdx);
  };

  const jumpToSalvager = () => {
    if (!sim || sim.isCinematicLocked?.() || isOpeningCameraHeld()) return;
    cancelCameraGlide();
    salvCycleIdx = selectNextWorker((u) => isSalvagerDockUnit(u), salvCycleIdx);
  };

  const selectAllArmy = () => {
    if (!sim) return;
    const localTeam = getLocalTeam();
    const gameMode = sim.gameMode;
    const includeAllDetachment = isCampaignDetachmentSelectionMode(sim);
    const ids = sim.units
      .filter(
        (u) => u && !u.dead && u.hp > 0 && u.team === localTeam && (includeAllDetachment || isArmyUnit(u, gameMode))
      )
      .map((u) => u.id);
    if (ids.length > 0) {
      uiState.selectedIds = ids;
      audio.playClick();
    }
  };

  const openTechTree = (focusNodeId?: string) => {
    renderer?.finishFactionIcons();
    dialogs.openTechTree(sim as unknown as SimulationLike | null, {
      currentlyPaused: uiState.paused,
      focusNodeId: focusNodeId || null,
    });
    audio.playClick();
  };

  const activatePower = (powerId: string) => {
    if (!sim || isObserving()) return;
    const localTeam = getLocalTeam();
    const def = (POWERS as Record<string, PowerDef | undefined>)[powerId];
    if (!def) return;
    const team = sim.teams?.[localTeam];
    if (!team) return;

    const ownedActive = new Set<string>();
    for (const b of sim.buildings || []) {
      if (
        b &&
        !b.dead &&
        b.hp > 0 &&
        b.team === localTeam &&
        (b.buildProgress ?? 1.0) >= 1.0 &&
        !b.poweredOff &&
        (b.empTimer || 0) <= 1.5
      ) {
        ownedActive.add(b.type);
      }
    }
    const unlocked = (def.prereq || []).every((p) => ownedActive.has(p));
    const powerBlocked =
      powerId === 'catalyst_strike' &&
      (Boolean(team.lowPower) || Boolean(sim.doomsday?.active && !sim.doomsday.hasReadyLauncher(localTeam)));
    const cd = team.powerCooldowns?.[powerId] ?? 0;

    if (!unlocked || powerBlocked || cd > 0.05) return;
    const modeKey =
      powerId === 'catalyst_strike' ? 'catalyst' : powerId === 'emp_shockwave' ? 'emp_shockwave' : 'recon';
    uiState.placement.active = false;
    uiState.mode = uiState.mode === modeKey ? 'normal' : modeKey;
    audio.playClick();
  };

  const triggerAiBanter = (
    faction: string | undefined,
    event: string,
    context: Record<string, unknown> = {},
    { bypassCooldown = false }: { bypassCooldown?: boolean } = {}
  ) => {
    if (!settings.localAiEnabled) return;
    const activeSim = sim;
    const fac = faction || sim?.teams?.[getLocalTeam()]?.faction || 'ironbloom';
    void localAi.generateFactionBanter({ faction: fac, event, context, bypassCooldown }).then((res) => {
      if (!res?.text) return;
      if (!sim || sim !== activeSim || sim.gameOver || dialogsRef?.isAnyModalOpen?.()) return;
      const resolvedFaction = (res.faction || fac) as FactionId;
      const callsign = FACTION_AI_PERSONAS[resolvedFaction]?.callsign || 'COMMAND';
      holoComms.showTransmission({
        faction: resolvedFaction,
        title: `${callsign.toUpperCase()} // COMMS`,
        subtitle: res.text,
        durationMs: 3600,
        severity: event === 'yard_breach' ? 'critical' : 'normal',
      });
    });
  };

  const replayBarEl = document.getElementById('replay-playback-bar');
  const replayElapsedEl = document.getElementById('replay-elapsed');
  const replayTotalEl = document.getElementById('replay-total');
  const replayProgressEl = document.getElementById('replay-progress');
  const replayProgressFillEl = document.getElementById('replay-progress-fill');
  const btnReplayToggle = document.getElementById('btn-replay-toggle');
  reserveButtonLabels(
    btnReplayToggle,
    t('uiFront.main.replayRestart', undefined, 'RESTART'),
    t('uiFront.main.replayPause', undefined, 'PAUSE'),
    t('uiFront.saves.playBtn', undefined, 'PLAY')
  );
  const btnReplayExit = document.getElementById('btn-replay-exit');
  const replayPovSelect = document.getElementById('replay-pov-select') as HTMLSelectElement | null;
  const replayPovTrigger = document.getElementById('replay-pov-trigger') as HTMLButtonElement | null;
  const replayPovLabel = document.getElementById('replay-pov-label');
  const replayPovListbox = document.getElementById('replay-pov-listbox') as HTMLUListElement | null;
  let replayPovMode: string = 'observer';
  let activeSeekToken: { cancelled: boolean } | null = null;
  let seekResumePlaying = false;
  const replayEvents = new ReplayEventTracker();
  let lastRecordedCheckpointTick = -1;
  let observerAutoDirector = false;

  const setObserverCameraTarget = (wx: number, wz: number, immediate = false) => {
    if (isOpeningCameraHeld()) return;
    cancelCameraGlide();
    if (immediate) {
      camera.jumpTo(wx, wz);
    } else {
      camera.goalTargetX = clamp(wx, camera.worldMin, camera.worldMax);
      camera.goalTargetZ = clamp(wz, camera.worldMin, camera.worldMax);
    }
  };

  const closeReplayPovMenu = () => {
    if (!replayPovListbox || !replayPovTrigger) return;
    replayPovListbox.hidden = true;
    replayPovTrigger.setAttribute('aria-expanded', 'false');
  };

  const syncReplayPovListboxUi = (selectedVal: string) => {
    if (replayPovListbox) {
      const items = replayPovListbox.querySelectorAll<HTMLLIElement>('[role="option"]');
      for (const item of items) {
        const isSel = item.dataset.value === selectedVal;
        item.setAttribute('aria-selected', String(isSel));
        item.classList.toggle('is-active', isSel);
        if (isSel && replayPovLabel) {
          replayPovLabel.textContent =
            item.textContent || t('uiFront.replay.povObserver', undefined, 'OBSERVER · ALL MAP');
        }
      }
    } else if (replayPovSelect && replayPovLabel) {
      const opt = Array.from(replayPovSelect.options).find((o) => o.value === selectedVal);
      replayPovLabel.textContent = opt?.textContent || t('uiFront.replay.povObserver', undefined, 'OBSERVER · ALL MAP');
    }
  };

  const applyReplayPov = (pov: string) => {
    replayPovMode = pov || 'observer';
    if (!sim || !isObserving()) {
      // A player's own client keeps its own fog; only observers pick a POV.
      replayPovMode = 'observer';
      povTeam = -1;
      observerHud?.setPovMode?.(replayPovMode);
      return;
    }
    observerHud?.setPovMode?.(replayPovMode);
    if (replayPovMode === 'observer') {
      povTeam = -1;
      if (renderer) renderer.ignoreFog = true;
      if (replayPovSelect && replayPovSelect.value !== 'observer') {
        replayPovSelect.value = 'observer';
      }
      syncReplayPovListboxUi('observer');
      const obsView = (getRenderSim() || sim) as unknown as HudSimLike;
      siegeCueTracker.seedFromSim(obsView);
      doomsdayCueTracker.seedFromSim(obsView);
      return;
    }
    // The POV is a render and fog choice: the renderer, minimap and HUD read a view of the sim
    // (getRenderSim) that reports this team. sim.localTeam, sim.playerTeam and sim.fog are untouched.
    const idx = clamp(Math.floor(Number(replayPovMode) || 0), 0, Math.max(0, (sim.teams?.length || 1) - 1));
    povTeam = idx;
    if (renderer) renderer.ignoreFog = false;
    povViews.get(sim, idx).refresh();
    const povView = (getRenderSim() || sim) as unknown as HudSimLike;
    siegeCueTracker.seedFromSim(povView);
    doomsdayCueTracker.seedFromSim(povView);
    const teamFaction = sim.teams?.[idx]?.faction;
    if (teamFaction) {
      hud?.setFactionTheme(teamFaction);
    }
    if (replayPovSelect && replayPovSelect.value !== String(idx)) {
      replayPovSelect.value = String(idx);
    }
    syncReplayPovListboxUi(String(idx));
  };

  const syncReplayPovOptions = () => {
    if (!replayPovSelect || !sim) return;
    replayPovSelect.replaceChildren();
    const obsOpt = document.createElement('option');
    obsOpt.value = 'observer';
    obsOpt.textContent = getReplayPovLabel('observer', undefined, 0);
    replayPovSelect.appendChild(obsOpt);
    const teams = sim.teams || [];
    const youTeam = getLocalTeam();
    for (let i = 0; i < teams.length; i++) {
      const opt = document.createElement('option');
      opt.value = String(i);
      opt.textContent = getReplayPovLabel(i, teams[i]?.faction, youTeam);
      replayPovSelect.appendChild(opt);
    }
    const targetVal = replayPovMode === 'observer' || povTeam < 0 ? 'observer' : String(povTeam);
    replayPovSelect.value = targetVal;
    if (replayPovListbox) {
      replayPovListbox.replaceChildren();
      for (const opt of replayPovSelect.options) {
        const li = document.createElement('li');
        li.setAttribute('role', 'option');
        li.className = 'replay-pov-option';
        li.dataset.value = opt.value;
        li.id = `replay-pov-opt-${opt.value}`;
        li.tabIndex = -1;
        li.textContent = opt.textContent || opt.value;
        li.setAttribute('aria-selected', String(opt.value === targetVal));
        if (opt.value === targetVal) {
          li.classList.add('is-active');
        }
        replayPovListbox.appendChild(li);
      }
    }
    syncReplayPovListboxUi(targetVal);
  };

  replayPovSelect?.addEventListener('change', () => {
    applyReplayPov(replayPovSelect.value);
    audio.playClick();
  });

  if (replayPovTrigger && replayPovListbox) {
    const commitPovOption = (optEl: HTMLLIElement | null) => {
      if (!optEl) return;
      const val = optEl.dataset.value || 'observer';
      if (replayPovSelect) {
        replayPovSelect.value = val;
      }
      applyReplayPov(val);
      closeReplayPovMenu();
      replayPovTrigger.focus();
      audio.playClick();
    };
    const openPovMenu = (focusEdge: 'selected' | 'first' | 'last' = 'selected') => {
      replayPovListbox.hidden = false;
      replayPovTrigger.setAttribute('aria-expanded', 'true');
      const items = Array.from(replayPovListbox.querySelectorAll<HTMLLIElement>('[role="option"]'));
      const target =
        focusEdge === 'first'
          ? items[0]
          : focusEdge === 'last'
            ? items[items.length - 1]
            : items.find((el) => el.getAttribute('aria-selected') === 'true') || items[0];
      target?.focus();
    };
    replayPovTrigger.addEventListener('click', () => {
      if (replayPovListbox.hidden) openPovMenu('selected');
      else closeReplayPovMenu();
    });
    replayPovTrigger.addEventListener('keydown', (e: KeyboardEvent) => {
      if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        openPovMenu('selected');
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        openPovMenu('last');
      }
    });
    replayPovListbox.addEventListener('click', (e: MouseEvent) => {
      const li = (e.target as HTMLElement | null)?.closest<HTMLLIElement>('[role="option"]');
      commitPovOption(li || null);
    });
    replayPovListbox.addEventListener('keydown', (e: KeyboardEvent) => {
      const items = Array.from(replayPovListbox.querySelectorAll<HTMLLIElement>('[role="option"]'));
      if (items.length === 0) return;
      const curIdx = items.indexOf(document.activeElement as HTMLLIElement);
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        items[(curIdx + 1) % items.length]?.focus();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        items[(curIdx - 1 + items.length) % items.length]?.focus();
      } else if (e.key === 'Home') {
        e.preventDefault();
        items[0]?.focus();
      } else if (e.key === 'End') {
        e.preventDefault();
        items[items.length - 1]?.focus();
      } else if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        commitPovOption((document.activeElement as HTMLLIElement | null) || items[0]);
      } else if (e.key === 'Escape') {
        // Close only the list: the game's Esc handler must not also clear the selection.
        e.preventDefault();
        e.stopPropagation();
        closeReplayPovMenu();
        replayPovTrigger.focus();
      } else if (e.key === 'Tab') {
        // Tab leaves the list closed and moves focus on as usual.
        closeReplayPovMenu();
      }
    });
    document.addEventListener('pointerdown', (e: PointerEvent) => {
      if (replayPovListbox.hidden) return;
      const target = e.target as Node | null;
      if (target && !replayPovTrigger.contains(target) && !replayPovListbox.contains(target)) {
        closeReplayPovMenu();
      }
    });
  }

  syncReplayBarUi = () => {
    const pb = replayManager.playback;
    const active = Boolean(pb);
    if (replayBarEl) replayBarEl.hidden = !active || Boolean(observerHud?.active);
    if (!active || !pb) {
      closeReplayPovMenu();
      return;
    }
    const st = pb.getState();
    const prog = getReplayProgress(st.elapsedSec, st.totalSec);
    if (replayElapsedEl && replayElapsedEl.textContent !== prog.elapsed) replayElapsedEl.textContent = prog.elapsed;
    if (replayTotalEl && replayTotalEl.textContent !== prog.total) replayTotalEl.textContent = prog.total;
    if (replayProgressEl && replayProgressFillEl) {
      const w = `${prog.pct}%`;
      if (replayProgressFillEl.style.width !== w) {
        replayProgressFillEl.style.width = w;
        replayProgressEl.setAttribute('aria-valuenow', String(Math.round(prog.pct)));
        replayProgressEl.setAttribute(
          'aria-valuetext',
          t(
            'uiFront.main.replayProgressAria',
            { elapsed: prog.elapsed, total: prog.total },
            `${prog.elapsed} of ${prog.total}`
          )
        );
      }
    }
    if (btnReplayToggle) {
      btnReplayToggle.textContent = st.ended
        ? t('uiFront.main.replayRestart', undefined, 'RESTART')
        : st.playing && !st.paused
          ? t('uiFront.main.replayPause', undefined, 'PAUSE')
          : t('uiFront.saves.playBtn', undefined, 'PLAY');
    }
    if (replayBarEl) {
      for (const b of replayBarEl.querySelectorAll<HTMLElement>('[data-replay-speed]')) {
        const activeSpd = Number(b.dataset.replaySpeed) === st.speed;
        b.classList.toggle('active', activeSpd);
        b.classList.toggle('on', activeSpd);
        b.setAttribute('aria-pressed', String(activeSpd));
      }
    }
  };

  const stopReplayPlayback = () => {
    if (activeSeekToken) {
      activeSeekToken.cancelled = true;
      activeSeekToken = null;
      setRenderFxSeeking(renderer, false, sim as unknown as RenderSimulationLike | null);
    }
    observerAutoDirector = false;
    defeatedObserverActive = false;
    observerHud?.exit();
    hud?.setReadOnly?.(false);
    input?.setReadOnly?.(false);
    if (renderer) renderer.ignoreFog = false;
    povTeam = -1;
    replayPovMode = 'observer';
    povViews.clear();
    if (!replayManager.playback) return;
    replayManager.stopPlayback();
    syncReplayBarUi();
    syncWakeLockWanted();
  };

  observerHud = new ObserverHud(undefined, undefined, {
    onTogglePause: () => togglePause(),
    onSetSpeed: (speed: number) => {
      currentReplaySpeed = speed;
      replayManager.setPlaybackSpeed(speed);
      syncReplayBarUi();
      audio.playClick();
    },
    onSeekTick: (targetTick: number) => {
      const pb = replayManager.playback;
      if (!pb || !sim) return;
      if (activeSeekToken) activeSeekToken.cancelled = true;
      const token = { cancelled: false };
      const wasPlaying = activeSeekToken ? seekResumePlaying : pb.playing && !pb.paused;
      seekResumePlaying = wasPlaying;
      activeSeekToken = token;
      // Effects from fast-forwarded time spawn no particles, shake, hitstop or impact frames.
      setRenderFxSeeking(renderer, true);
      // Hold playback while the seek runs so the frame loop cannot step past the target.
      pb.pause();
      void pb
        .seekToTickAsync(targetTick, sim as unknown as ReplaySimLike, {
          chunkSize: 120,
          maxChunkMs: 28,
          signal: token,
        })
        .then(() => {
          if (token.cancelled) return;
          activeSeekToken = null;
          setRenderFxSeeking(renderer, false, sim as unknown as RenderSimulationLike);
          // Announcements and toasts queued while fast-forwarding belong to skipped time.
          discardPendingSimEvents();
          audio.clearAnnouncements?.({ stopActive: true, fadeOutSec: 0.05 });
          consumeSelectionSwaps();
          if (replayPovMode !== 'observer') {
            applyReplayPov(replayPovMode);
          }
          minimap?.invalidateTerrain();
          if (wasPlaying && !pb.ended) {
            pb.play();
            setPaused(false);
          } else {
            pb.pause();
            setPaused(true);
          }
          syncReplayBarUi();
        })
        .catch((error: unknown) => {
          // Leaves the player with a paused replay and not with one that seeks for ever.
          if (activeSeekToken === token) observerHud.cb.onCancelSeek?.();
          throw error;
        });
    },
    onCancelSeek: () => {
      const pb = replayManager.playback;
      if (!activeSeekToken || !pb || !sim) return;
      activeSeekToken.cancelled = true;
      activeSeekToken = null;
      setRenderFxSeeking(renderer, false, sim as unknown as RenderSimulationLike);
      discardPendingSimEvents();
      audio.clearAnnouncements?.({ stopActive: true, fadeOutSec: 0.05 });
      consumeSelectionSwaps();
      minimap?.invalidateTerrain();
      pb.pause();
      setPaused(true);
      syncReplayBarUi();
    },
    onSelectPov: (pov: string) => {
      applyReplayPov(pov);
      audio.playClick();
    },
    onFocusTeam: (_teamId: number, wx: number, wz: number) => {
      observerAutoDirector = false;
      observerHud?.setAutoDirector(false);
      setObserverCameraTarget(wx, wz, true);
      audio.playClick();
    },
    onToggleDirector: (enabled: boolean) => {
      observerAutoDirector = enabled;
      audio.playClick();
    },
    onExit: () => {
      if (observerHud.mode === 'live' && !replayManager.playback) {
        hud?.cb?.onOpenMenu?.();
        audio.playClick();
        return;
      }
      stopReplayPlayback();
      setPaused(true);
      dialogs.openSkirmish({ isPauseMenu: false, currentlyPaused: true, settings });
      audio.playClick();
    },
  });

  let lastFinalizedReplay: ReplayData | null = null;
  let lastFinalizedReplayBytes: Uint8Array | null = null;

  const leaveActiveMultiplayerForSolo = () => {
    clearStaleJoinTimer();
    matchmaker.closeRoom();
    if (netSession.isOnline()) {
      netSession.leave();
      updateHudNetStatus();
    }
    dialogsRef?.clearMultiplayerChat?.();
    dialogsRef?.syncMultiplayerState?.(buildUiNetState());
  };

  const showFactionIcons = (icons: Record<string, string>) => {
    hud.setFactionIcons?.(icons);
    dialogs.setFactionIcons?.(icons);
  };

  /** Get the icons of the commander chosen in the lobby ready before the match. */
  const readyLobbyIcons = (faction = dialogs._getLocalSlotFaction()) => {
    if (faction && Object.hasOwn(FACTIONS, faction)) renderer?.bakeFactionIconsWhenIdle(faction);
  };

  const initMatchMapPresentation = (resolvedPlayerFaction: string, behindLobby = false) => {
    if (!sim) return;
    renderer?.initMap(sim.map);
    perfGovernor.forgetTrials();
    minimap.invalidateTerrain();
    hud.setFactionTheme(resolvedPlayerFaction);
    audio.setLocalFaction?.(resolvedPlayerFaction);
    audio.resetMixAfterDefeat?.();
    ambience.reset();
    holoComms.preloadPortrait(resolvedPlayerFaction);
    if (behindLobby) return;
    try {
      const bakedIcons = renderer?.bakeFactionIcons?.(resolvedPlayerFaction);
      if (bakedIcons) showFactionIcons(bakedIcons);
    } catch (err) {
      console.warn('Icon bake failed:', err);
    }
  };

  const newSeedRematch = new NewSeedRematch();

  const resetPerMatchRuntimeState = () => {
    newSeedRematch.drop();
    uiState.selectedIds = [];
    uiState.mode = 'normal';
    uiState.placement = { active: false, type: null, tx: 0, tz: 0, valid: false };
    uiState.marquee.active = false;
    uiState.unitToGroup.clear();
    uiState.orderMarkers.length = 0;
    uiState.selectedMapObject = null;
    uiState.hoveredMapObject = null;

    inputRef?.groups?.clear?.();
    inputRef?.resetInputState?.();
    inputRef?.clearCameraBookmarks?.();

    hudRef?.resetForMatch?.();
    holoComms.resetForMatch?.();
    siegeCueTracker.reset();
    doomsdayCueTracker.reset();
    webMcp?.clearChat?.();
    dialogsRef?.clearMultiplayerChat?.();
    dialogsRef?.resetPublishPanels?.();

    cinematicReturnCam = null;
    wasCinematicActive = false;
    disasterCameraPose = null;
    camera.focusElevation = 0;
    lastCinKind = '';
    lastCinTitle = '';
    lastCinSubtitle = '';
    if (cataclysmOverlayEl) {
      cataclysmOverlayEl.classList.remove('is-active');
      cataclysmOverlayEl.hidden = true;
      cataclysmOverlayEl.setAttribute('aria-hidden', 'true');
    }

    deferredIntroToast = null;
    lastCataclysmMusic = false;
    sectorNewsHeadline = '';
    sectorNewsBatchLines = [];
    sectorAdSlogans = [];
    sectorShopNames = [];
    placeKillsByName.clear();
    placeLossesByName.clear();
    trackedCombatCoords.clear();
    combatSweepStamp = 0;
    lastTickerRefreshSec = -999;
    lastDestroyedBridgeCount = 0;
    lastTickerDisaster = '';
    lastCapturedRelics = 0;
    lastFrameSimTick = -1;
    lastObserverHudSig = '';
    lastSignageExtractTick = -1;
    lastSignageExtractSec = -999;
    canvasCssDirty = true;

    lastYardHpRatio = 1.0;
    lastYardNotice = -Infinity;
    hadLocalYard = false;
    accumulator = 0;
    autosaveAccum = 0;
    harvCycleIdx = 0;
    salvCycleIdx = 0;
  };

  const campaignVolumeSettings = () => ({
    master: settings.masterVol,
    music: settings.musicVol,
    sfx: settings.sfxVol,
    voice: settings.voicesDisabled ? 0 : settings.sfxVol,
    muted: uiState.muted,
    musicMuted: uiState.musicMuted,
  });

  const startSkirmish = (opts: MatchOpts = {}) => {
    if (!opts.campaignScenario) {
      campaignSession?.teardown();
    }
    localAi.releaseSessions?.();
    spectatorBypass.handle({ kind: 'start-match', isReplay: Boolean(opts.isReplay) });
    if (!opts.isReplay) {
      stopReplayPlayback();
      lastFinalizedReplay = null;
      lastFinalizedReplayBytes = null;
    }
    if (renderer) renderer.ignoreFog = false;
    const mapId = opts.mapId || opts.map || currentMatchOpts.mapId || currentMatchOpts.map || 'rustbasin';
    const localTeam = typeof opts.localTeam === 'number' && Number.isInteger(opts.localTeam) ? opts.localTeam : 0;
    const isNetClient = Boolean(opts.isNetClient);
    const rawPlayerFaction =
      opts.slots?.[localTeam]?.faction ||
      opts.playerFaction ||
      opts.faction ||
      currentMatchOpts.playerFaction ||
      currentMatchOpts.faction ||
      'ironbloom';
    const playerFaction = rawPlayerFaction === 'random' ? 'ironbloom' : rawPlayerFaction;
    const defaultAiFaction = playerFaction === 'ironbloom' ? 'glassbone' : 'ironbloom';
    const aiFaction = opts.aiFaction || opts.slots?.[1]?.faction || defaultAiFaction;
    const difficulty = opts.difficulty || opts.slots?.[1]?.difficulty || currentMatchOpts.difficulty || 'normal';
    const procedural: ProceduralOpts | null = opts.procedural
      ? { ...opts.procedural }
      : mapId === 'procedural'
        ? {
            enabled: true,
            players: currentMatchOpts.procedural?.players ?? 2,
            theme: currentMatchOpts.procedural?.theme ?? 'megacity',
            resources: currentMatchOpts.procedural?.resources ?? 'standard',
            urbanDensity: currentMatchOpts.procedural?.urbanDensity ?? 'standard',
            waterLevel: currentMatchOpts.procedural?.waterLevel ?? 'rivers',
            seed: resolveMapSeed('procedural', currentMatchOpts.procedural?.seed),
            ...(currentMatchOpts.procedural || {}),
          }
        : null;
    // A preset only honours an explicit top-level seed; procedural.seed is read for procedural maps only.
    const mapSeed = resolveSkirmishSeed(mapId, opts, procedural);
    const startingCredits = opts.startingCredits ?? currentMatchOpts.startingCredits;
    const mutators = opts.mutators ?? currentMatchOpts.mutators ?? null;
    const soloCallsignRaw = (dialogsRef?.mpCallsignInput?.value || cachedLocalStorageCallsign || 'Commander')
      .trim()
      .slice(0, 28);
    const soloCallsign = soloCallsignRaw || 'Commander';
    const slotsWithNames =
      Array.isArray(opts.slots) && opts.slots.length >= 1
        ? opts.slots.map((s, idx) => ({
            ...s,
            name:
              (s.name && String(s.name).trim().slice(0, 28)) ||
              (s.isWaveDirector
                ? 'Wave Director'
                : s.type === 'human' || s.isHuman
                  ? idx === 0
                    ? soloCallsign
                    : `Commander ${idx + 1}`
                  : `AI Commander ${idx + 1}`),
          }))
        : null;
    const rawSlots = slotsWithNames;
    const siegeFallbackMode = opts.siegeConfig ? 'siege_protocol' : undefined;
    const monolithFallbackMode = opts.monolithSiegeConfig ? 'monolith_siege' : undefined;
    const superweaponFallbackMode = opts.superweaponConfig ? 'superweapon_race' : undefined;
    const nomadicFallbackMode = opts.nomadicConfig ? 'nomadic_mcv' : undefined;
    const gauntletFallbackMode = opts.gauntletConfig || GAUNTLET_MAP_BY_ID[mapId] ? 'tactical_gauntlet' : undefined;
    const gameMode =
      opts.gameMode ||
      siegeFallbackMode ||
      monolithFallbackMode ||
      superweaponFallbackMode ||
      nomadicFallbackMode ||
      gauntletFallbackMode;
    const siegeConfig =
      gameMode === 'siege_protocol'
        ? normalizeSiegeConfig(opts.siegeConfig || currentMatchOpts.siegeConfig)
        : undefined;
    const monolithSiegeConfig =
      gameMode === 'monolith_siege'
        ? normalizeMonolithSiegeConfig(opts.monolithSiegeConfig || currentMatchOpts.monolithSiegeConfig)
        : undefined;
    const superweaponConfig =
      gameMode === 'superweapon_race'
        ? normalizeSuperweaponRaceConfig(opts.superweaponConfig || currentMatchOpts.superweaponConfig)
        : undefined;
    const nomadicConfig =
      gameMode === 'nomadic_mcv'
        ? normalizeNomadicConfig(opts.nomadicConfig || currentMatchOpts.nomadicConfig)
        : undefined;
    const gauntletConfig =
      gameMode === 'tactical_gauntlet'
        ? normalizeGauntletConfig({
            ...(currentMatchOpts.gauntletConfig || {}),
            ...(opts.gauntletConfig || {}),
            ...(GAUNTLET_MAP_BY_ID[mapId] ? { operationId: mapId } : {}),
          })
        : undefined;
    const siegeDefenderCount =
      gameMode === 'siege_protocol'
        ? Math.max(
            1,
            Math.min(
              4,
              rawSlots
                ? rawSlots.filter((s) => !s.isWaveDirector).length || 1
                : Number(opts.siegePlayers) || Number(procedural?.players) || 1
            )
          )
        : undefined;
    const gauntletPlayerCount =
      gameMode === 'tactical_gauntlet'
        ? Math.max(
            1,
            Math.min(
              2,
              rawSlots
                ? rawSlots.filter((s) => s && s.isHuman !== false && s.allianceTeam !== 2).length || 1
                : Number(opts.gauntletPlayers) || 1
            )
          )
        : undefined;
    const nomadicPlayerCount = NOMAD_MAP_BY_ID[mapId] && rawSlots && rawSlots.length > 0 ? rawSlots.length : undefined;
    const monolithPlayerCount =
      gameMode === 'monolith_siege' && SIEGE_MAP_BY_ID[mapId] && rawSlots && rawSlots.length >= 2
        ? Math.max(2, Math.min(4, rawSlots.length))
        : undefined;
    const monolithSplit =
      gameMode === 'monolith_siege' && SIEGE_MAP_BY_ID[mapId] && rawSlots && monolithPlayerCount
        ? deriveMonolithSiegeSplit(rawSlots, monolithPlayerCount)
        : undefined;

    const legendSeats =
      opts.isReplay || opts.isMultiplayer || isNetClient || netSession.isOnline()
        ? opts.legendSeats
        : !opts.campaignScenario && Object.keys(storage.legends).length
          ? { [localTeam]: storage.legends }
          : undefined;
    const orbitalFront = netSession.isOnline() ? undefined : orbitalFrontFor(opts);
    const matchConfig: MatchOpts = {
      ...(orbitalFront ? { orbitalFront } : {}),
      ...(legendSeats && (!gameMode || gameMode === 'skirmish') ? { legendSeats } : {}),
      mapId,
      map: mapId,
      procedural,
      playerFaction,
      faction: playerFaction,
      aiFaction,
      difficulty,
      startingCredits,
      mutators,
      ...(gameMode ? { gameMode } : {}),
      ...(siegeConfig ? { siegeConfig } : {}),
      ...(monolithSiegeConfig ? { monolithSiegeConfig } : {}),
      ...(superweaponConfig ? { superweaponConfig } : {}),
      ...(nomadicConfig ? { nomadicConfig } : {}),
      ...(gauntletConfig ? { gauntletConfig } : {}),
      ...(gauntletPlayerCount ? { gauntletPlayers: gauntletPlayerCount } : {}),
      slots: rawSlots,
      seed: mapSeed,
      localTeam,
      isNetClient,
    };

    currentMatchOpts = { ...matchConfig };
    currentMatchWasMultiplayer = Boolean(opts.isMultiplayer || isNetClient || netSession.isOnline());
    if (!opts.isMultiplayer && !opts.isReplay && !orbitalFront && !opts.campaignScenario) {
      dialogs.setSkirmishOptions(currentMatchOpts);
    }

    const simDayNightEnabled =
      opts.isReplay && opts.dayNightEnabled !== undefined ? Boolean(opts.dayNightEnabled) : settings.dayNightEnabled;
    const simWeatherEnabled =
      opts.isReplay && opts.weatherEnabled !== undefined ? Boolean(opts.weatherEnabled) : settings.weatherEnabled;
    const simTimeOfDay = opts.isReplay && typeof opts.timeOfDay === 'number' ? opts.timeOfDay : undefined;

    const mapGenOpts =
      procedural ||
      (SURVIVAL_MAP_BY_ID[mapId] && siegeDefenderCount
        ? { players: siegeDefenderCount }
        : NOMAD_MAP_BY_ID[mapId] && nomadicPlayerCount
          ? { players: nomadicPlayerCount }
          : SIEGE_MAP_BY_ID[mapId] && monolithPlayerCount
            ? { players: monolithPlayerCount, ...(monolithSplit ? { siegeSplit: monolithSplit } : {}) }
            : GAUNTLET_MAP_BY_ID[mapId] && gauntletPlayerCount
              ? { players: gauntletPlayerCount }
              : getSelectableMapPlayerCounts(mapId) && rawSlots && rawSlots.length >= 2
                ? { players: rawSlots.length }
                : undefined);
    const map = opts.campaignMap ?? opts.readyMap ?? matchMap(mapId, mapSeed, mapGenOpts);
    const {
      map: _ignoredMapName,
      campaignMap: _ignoredCampaignMap,
      campaignScenario,
      ...simMatchOpts
    } = matchConfig as MatchOpts;
    const activeCampaignScenario = opts.campaignScenario ?? campaignScenario ?? null;
    soloDefeat.dispose();
    sim = new Simulation(map as unknown as Simulation['map'], {
      ...simMatchOpts,
      dayNightEnabled: simDayNightEnabled,
      weatherEnabled: simWeatherEnabled,
      ...(simTimeOfDay !== undefined ? { timeOfDay: simTimeOfDay } : {}),
      ...(activeCampaignScenario ? { campaignScenario: activeCampaignScenario } : {}),
      enableAI: opts.enableAI !== undefined ? Boolean(opts.enableAI) && !isNetClient : !isNetClient,
      localTeam,
      isNetClient,
    });
    if (!slotsWithNames && sim.teams?.[0] && sim.teams[0].isHuman) {
      sim.teams[0].name = soloCallsign;
    }

    const resolvedLocalTeam = sim.localTeam ?? sim.playerTeam ?? localTeam;
    const resolvedPlayerFaction = sim.teams?.[resolvedLocalTeam]?.faction || playerFaction;
    initMatchMapPresentation(resolvedPlayerFaction, opts.behindLobby);
    updateHudNetStatus();

    resetPerMatchRuntimeState();

    endgameShown = false;
    matchHistoryRecorded = false;
    endScreenDismissed = false;
    defeatSequencePending = false;
    defeatedObserverActive = false;
    lastAudioSeq = 0;
    lastAlertTime = -1;
    lastReadyBuilding = null;

    if (!opts.isReplay) {
      replayEvents.reset();
      lastRecordedCheckpointTick = -1;
      const isLiveObserver = resolvedLocalTeam < 0;
      hud?.setReadOnly?.(isLiveObserver);
      input?.setReadOnly?.(isLiveObserver);
      povTeam = -1;
      povViews.clear();
      if (isLiveObserver) {
        replayPovMode = 'observer';
        if (renderer) renderer.ignoreFog = true;
        observerHud?.enter('live', 'observer');
      } else {
        observerHud?.exit();
      }
      if (!isNetClient) {
        replayManager.startRecording({
          simVersion: REPLAY_SIM_VERSION,
          mapId,
          seed: map?.seed ?? mapSeed,
          mapgenVersion: map?.mapgenVersion ?? MAPGEN_VERSION,
          dayNightEnabled: Boolean(sim.dayNight?.enabled),
          weatherEnabled: Boolean(sim.weather?.enabled),
          timeOfDay: sim.dayNight?.timeOfDay,
          procedural,
          matchConfig,
          teams: (sim.teams || []).map((t) => ({
            id: t.id,
            name: t.name,
            faction: t.faction,
            allianceTeam: t.allianceTeam,
            ...(t.siegeRole ? { siegeRole: t.siegeRole } : {}),
            ...(t.isWaveDirector ? { isWaveDirector: true } : {}),
            ...(t.isHostileTeam ? { isHostileTeam: true } : {}),
            colorIndex: t.colorIndex,
            isHuman: Boolean(t.isHuman),
            difficulty: t.difficulty,
          })),
          localTeam: resolvedLocalTeam,
          mutators,
          startingCredits,
          ...(gauntletConfig ? { gauntletConfig } : {}),
        });
        replayManager.recordCheckpoint(0, computeSimCheckpointHash(sim as unknown as ReplaySimLike));
        lastRecordedCheckpointTick = 0;
      } else if (replayManager.isRecording() || replayManager.getCommandCount() > 0) {
        replayManager.startRecording({});
        replayManager.stopRecording(0);
      }
    }

    // Center camera on local player's Construction Yard (or Strike Squad in Tactical Gauntlet)
    const spawn =
      sim.gameMode === 'tactical_gauntlet'
        ? sim.map?.spawns?.[0]
        : sim.map?.spawns?.[resolvedLocalTeam] || sim.map?.spawns?.[0];
    const yard = sim.buildings.find((b) => b.team === resolvedLocalTeam && b.type === 'yard');
    const gauntletLead =
      !yard && sim.gameMode === 'tactical_gauntlet'
        ? sim.units.find(
            (u) => u && !u.dead && u.hp > 0 && u.team === resolvedLocalTeam && isGauntletCombatOrSpecialistUnit(u)
          )
        : !yard
          ? sim.units.find((u) => u && !u.dead && u.hp > 0 && u.team === resolvedLocalTeam)
          : null;
    const startX = yard
      ? yard.x
      : gauntletLead
        ? gauntletLead.x
        : spawn
          ? (spawn.tx + 0.5) * TILE_SIZE
          : WORLD_SIZE * 0.2;
    const startZ = yard
      ? yard.z
      : gauntletLead
        ? gauntletLead.z
        : spawn
          ? (spawn.tz + 0.5) * TILE_SIZE
          : WORLD_SIZE * 0.8;
    camera.resetYaw(true);

    const mapGeo = (sim.map || {}) as unknown as IntroMapLike &
      OpeningGlideMapLike & {
        name?: string;
        mapTheme?: { id?: string; signTone?: string; sky?: { haze?: string }; music?: string };
        tunnels?: Array<unknown>;
        edgePortals?: Array<unknown>;
        stealthParks?: Array<unknown>;
        cryoLeaks?: Array<unknown>;
        streetTransformers?: Array<unknown>;
        collapsibleChokes?: Array<unknown>;
      };

    const rawResetCamera =
      opts.resetCameraAtStart !== undefined ? Boolean(opts.resetCameraAtStart) : Boolean(settings.resetCameraAtStart);
    const effectiveSavedHeight =
      typeof opts.savedZoom === 'number' && Number.isFinite(opts.savedZoom)
        ? clamp(opts.savedZoom, camera.minHeight, camera.maxHeight)
        : savedCameraHeight;
    const homeArrival = homeView(opts.campaignMap);
    camera.maxHeight = homeArrival ? 185 : CAMERA_DEFAULTS.maxHeight;
    const baseDefaultPose: IntroCameraPose = homeArrival ?? {
      x: startX,
      z: startZ,
      height: CAMERA_DEFAULTS.defaultHeight,
      yaw: camera.defaultYaw,
    };
    const targetPose = resolveMatchCameraPose(
      baseDefaultPose,
      effectiveSavedHeight,
      rawResetCamera,
      camera.minHeight,
      camera.maxHeight
    );
    introTargetPose = targetPose;
    const defaultPose: CameraPose = {
      x: targetPose.x,
      z: targetPose.z,
      height: targetPose.height,
      pitchDeg: CAMERA_DEFAULTS.pitchDeg,
    };

    resetMatchIntro();

    const introSettingsState = loadIntroSettings();
    const activeIntroMode = opts.isMultiplayer
      ? settings.matchIntroMode
      : (opts.matchIntroMode ?? settings.matchIntroMode);
    const effectiveRm = resolveEffectiveReducedMotion(settings.reducedMotionMode);
    const introDecision = shouldPlayMatchIntro({
      mapId,
      settings: {
        matchIntroMode: activeIntroMode,
        visitedMapIds: introSettingsState.visitedMapIds,
      },
      isReplay: Boolean(opts.isReplay),
      isReconnect: Boolean(opts.isReconnect),
      // A spectating host or teamless viewer has no base: the player intro would fly to someone else's (#123)
      isObserver: !(resolvedLocalTeam >= 0),
      startPaused: Boolean(opts.startPaused),
      reducedMotion: effectiveRm,
    });
    // Loaded saves go through restoreSavedPayload (no intro); a P2P transport reconnect never restarts the match.
    const stingerTiming = matchStingerTiming(introDecision);
    const shouldPlayIntro = introDecision.play;
    const isReducedMotionIntro = introDecision.reason === 'reduced_motion';
    // No intro: the locked opening glide still carries the camera from the map onto the base.
    const playOpeningGlide = shouldPlayOpeningGlide(introDecision, {
      reducedMotion: effectiveRm,
      startPaused: Boolean(opts.startPaused),
    });

    const introTheme = mapGeo.mapTheme?.id ?? procedural?.theme ?? 'wasteland';
    const mapDisplayName =
      mapId === 'procedural'
        ? mapGeo.name || getLocalizedThemeName(introTheme)
        : getLocalizedMapName(mapId, mapGeo.name || MAPS[mapId]?.name || mapId);
    const themeLine = getLocalizedMapIntro(mapId, introTheme);
    const accentColor = resolveThemeAccentColor(mapGeo.mapTheme);

    if (
      !globalThis.__MALFUTURE_NO_CAMPAIGN__ &&
      renderer &&
      orbitalFront &&
      opts.showPentadOpening &&
      mapId === PENTAD_SKIRMISH_MAP_ID
    ) {
      introSession.start({ playIntro: true, isMultiplayer: false, isReplay: false });
      document.body.classList.add('is-match-intro', 'intro-active');
      pentad = openPentad({
        renderer,
        camera,
        home: targetPose,
        map: (sim as unknown as RenderSimulationLike).map!,
        reducedMotion: effectiveRm,
        volumes: campaignVolumeSettings(),
        complete: finishMatchIntro,
      });
    } else if (shouldPlayIntro) {
      markMapVisited(mapId);
      introSession.start({
        playIntro: true,
        isMultiplayer: Boolean(opts.isMultiplayer),
        isReplay: Boolean(opts.isReplay),
      });
      const enemySpawns: Array<{ x: number; z: number }> = [];
      const allSpawns = Array.isArray(mapGeo.spawns) ? mapGeo.spawns : [];
      for (let i = 0; i < allSpawns.length; i++) {
        if (i === resolvedLocalTeam) continue;
        const sp = allSpawns[i];
        if (!sp) continue;
        enemySpawns.push({ x: (sp.tx + 0.5) * TILE_SIZE, z: (sp.tz + 0.5) * TILE_SIZE });
      }
      const localFog = sim.fog;
      const landmark = findNearestDecorationLandmark(mapGeo, startX, startZ, enemySpawns, (x, z) =>
        localFog.isWorldExplored(x, z)
      );
      const introPath = buildMatchIntroPath(mapGeo.worldGraph, { x: startX, z: startZ }, defaultPose, {
        landmark,
        enemySpawns,
        durationSec: MATCH_INTRO_DURATION_SEC,
        aspect: camera.aspect,
        yawRad: camera.yaw,
      });

      const startPose = sampleCameraPath(introPath, 0);
      const waveOrigin = introPath.waypoints[0] || [startPose.x, startPose.z];
      const packedWavePath = packIntroWavePath(introPath.wavePath);
      renderer?.setIntroWavePath?.(packedWavePath.data);
      // A day start is graded dark from the first frame (render only; the sim's time of day is untouched)
      renderer?.setIntroDayGrade?.(introDayGradeAt(0, true));
      applyCameraPathPose(camera, startPose);
      introOverlay.setCurtainOpacity(1.0);
      introOverlay.showLetterbox();
      document.body?.classList?.add('is-match-intro');
      document.body?.classList?.add('intro-active');
      renderer?.setIntroPowerWave?.(waveOrigin[0], waveOrigin[1], INTRO_WAVE_PRE_FRONT, 1.0);
      renderer?.warmUpMatch?.(
        sim as unknown as RenderSimulationLike,
        camera as unknown as RenderCameraLike,
        renderUiStateObj as unknown as RenderUiStateLike
      );

      activeIntro = {
        elapsed: 0,
        duration: introPath.durationSec,
        path: introPath,
        defaultPose,
        mapId,
        mapName: mapDisplayName,
        themeLine,
        accentColor,
        factionId: resolvedPlayerFaction,
        mapSeed: map?.seed ?? mapSeed,
        themeMusic: map?.mapTheme?.music,
        waveOriginX: waveOrigin[0],
        waveOriginZ: waveOrigin[1],
        wavePathLength:
          packedWavePath.count > 0
            ? packedWavePath.length
            : Math.max(96, Math.hypot(defaultPose.x - waveOrigin[0], defaultPose.z - waveOrigin[1]) + 72),
        titleTriggered: false,
        ambientOpened: false,
        letterboxRetracted: false,
        reducedMotion: false,
        onStart: opts.onIntroStart,
        onTitleHit: opts.onIntroTitleHit,
        onComplete: opts.onIntroComplete,
        onSkip: opts.onIntroSkip,
      };
      const startSnap = getMatchIntroSnapshot();
      opts.onIntroStart?.(startSnap);
      externalIntroHooks?.onStart?.(startSnap);
    } else if (isReducedMotionIntro) {
      markMapVisited(mapId);
      introSession.start({
        playIntro: false,
        isMultiplayer: Boolean(opts.isMultiplayer),
        isReplay: Boolean(opts.isReplay),
      });
      applyIntroTargetPose(targetPose);
      applyCameraPathPose(camera, defaultPose);
      renderer?.clearIntroPowerWave?.();
      renderer?.warmUpMatch?.(
        sim as unknown as RenderSimulationLike,
        camera as unknown as RenderCameraLike,
        renderUiStateObj as unknown as RenderUiStateLike
      );
    } else if (playOpeningGlide) {
      introSession.start({
        playIntro: false,
        isMultiplayer: Boolean(opts.isMultiplayer),
        isReplay: Boolean(opts.isReplay),
      });
      const glideFrom = resolveOpeningGlideStart(
        mapGeo,
        WORLD_SIZE,
        TILE_SIZE,
        CAMERA_DEFAULTS.defaultHeight,
        camera.maxHeight
      );
      camera.jumpTo(glideFrom.x, glideFrom.z, true);
      camera.height = glideFrom.height;
      camera.goalHeight = glideFrom.height;
      camera.updateMatrices();
      // Locked: the player's input waits until the camera reaches the base. "Reset camera at match
      // start" still decides the height it lands at.
      cameraGlide = createCameraGlide(
        glideFrom,
        { x: targetPose.x, z: targetPose.z, height: targetPose.height },
        OPENING_GLIDE_DURATION_SEC,
        true
      );
    } else {
      introSession.start({
        playIntro: false,
        isMultiplayer: Boolean(opts.isMultiplayer),
        isReplay: Boolean(opts.isReplay),
        isReconnect: Boolean(opts.isReconnect),
      });
      applyIntroTargetPose(targetPose);
      applyCameraPathPose(camera, defaultPose);
    }

    setPaused(Boolean(opts.startPaused));
    if (!opts.startPaused) {
      pushMatchHistoryGuard();
      if (!opts.isReplay) {
        const startPlaceCtx = collectMapPlaceContext(sim);
        triggerAiBanter(resolvedPlayerFaction, 'match_start', {
          mapId,
          mapName: startPlaceCtx.mapName,
          placeNames: startPlaceCtx.districtNames,
          landmarkNames: startPlaceCtx.landmarkNames,
        });
        triggerMatchStartSignageBatch(sim, resolvedPlayerFaction);
        const districtCount = Array.isArray(mapGeo.urbanDistricts) ? mapGeo.urbanDistricts.length : 0;
        const bridgeCount = sim.worldMechanics?.bridges?.length || mapGeo.bridges?.length || 0;
        const tunnelCount = Array.isArray(mapGeo.tunnels) ? mapGeo.tunnels.length : 0;
        const edgePortalCount = Array.isArray(mapGeo.edgePortals) ? mapGeo.edgePortals.length : 0;
        const hazardTags: string[] = [];
        if ((mapGeo.stealthParks?.length ?? 0) > 0) {
          hazardTags.push(t('uiHud.sectorIntro.hazard.stealthParks', undefined, 'STEALTH PARKS'));
        }
        if ((mapGeo.cryoLeaks?.length ?? 0) > 0) {
          hazardTags.push(t('uiHud.sectorIntro.hazard.cryoLeaks', undefined, 'CRYO LEAKS'));
        }
        if ((mapGeo.streetTransformers?.length ?? 0) > 0) {
          hazardTags.push(t('uiHud.sectorIntro.hazard.voltaicXformers', undefined, 'VOLTAIC XFORMERS'));
        }
        if ((mapGeo.collapsibleChokes?.length ?? 0) > 0) {
          hazardTags.push(t('uiHud.sectorIntro.hazard.collapsibleChokes', undefined, 'COLLAPSIBLE CHOKES'));
        }
        const callsigns = resolvePlayerCallsigns();
        const rawCallsign = callsigns[resolvedLocalTeam] || null;
        const localizedCallsign =
          rawCallsign && rawCallsign.toLowerCase() === 'commander'
            ? t('uiFront.common.commander', undefined, 'Commander')
            : rawCallsign;
        const sectorToastInfo = {
          sectorName: getLocalizedMapName(mapId, mapGeo.name || MAPS[mapId]?.name || mapId),
          districtCount,
          bridgeCount,
          tunnelCount,
          edgePortalCount,
          hazardSummary:
            hazardTags.length > 0
              ? hazardTags.join(' · ')
              : t('uiHud.sectorIntro.nominalGrid', undefined, 'NOMINAL GRID'),
          callsign: localizedCallsign,
        };
        const showSectorToast = () =>
          orbitalFront
            ? hudRef?.hudV2?.pushToast?.(
                getLocalizedFactionName(orbitalFront.command, FACTIONS[orbitalFront.command].name) +
                  ' · Five-way Skirmish',
                'Build up your Yard and scout the district. Outlast the other four commands or keep all four Cores socketed for five minutes.',
                'info',
                9000
              )
            : hudRef?.hudV2?.showSectorIntroToast?.(sectorToastInfo);
        // Held until hand-over while the intro owns the screen (the toast stack is not under the letterbox)
        if (activeIntro || pentad) deferredIntroToast = showSectorToast;
        else showSectorToast();
        lastTickerRefreshSec = 0;
      }
    }
    syncWebMcp();
    syncWakeLockWanted();
    const introPadsMusic = Boolean(activeIntro && !activeIntro.ambientOpened);
    const matchMusicContext = {
      mapId,
      factionId: resolvedPlayerFaction,
      mapSeed: map?.seed ?? mapSeed,
      themeMusic: map?.mapTheme?.music ?? '',
      immediate: Boolean(opts.immediateAudio),
    };
    if (pentad) {
      music.setSuppressed(true);
      music.setContext({ ...matchMusicContext, mode: 'ambient' });
    } else if (introPadsMusic) {
      // Stripped-back pad from the map's own beatless slot until the music opens at 7.5 s
      music.startIntroPad(matchMusicContext);
      music.preloadIntroStinger(mapId);
    } else if (stingerTiming === 'start') {
      // A short opening still gets the same cue and its paired ambient track. Start the
      // cue on reveal so none of it plays behind the solo deployment screen.
      music.openIntroAmbient(matchMusicContext);
      music.preloadIntroStinger(mapId);
      const reveal = () => {
        music.playIntroStinger(mapId, matchMusicContext.themeMusic);
        if (!isReducedMotionIntro) return;
        introOverlay.showReducedMotionTitle({ mapName: mapDisplayName, themeLine, accentColor });
        const reducedSnap: MatchIntroSnapshot = {
          active: false,
          elapsed: 0,
          duration: 0,
          stage: 'reduced',
          mapId,
          mapName: mapDisplayName,
          reducedMotion: true,
        };
        opts.onIntroStart?.(reducedSnap);
        externalIntroHooks?.onStart?.(reducedSnap);
        opts.onIntroTitleHit?.(reducedSnap);
        externalIntroHooks?.onTitleHit?.(reducedSnap);
        opts.onIntroComplete?.(reducedSnap);
        externalIntroHooks?.onComplete?.(reducedSnap);
      };
      if (loadingScreenHoldsIntro) onIntroReveal = reveal;
      else reveal();
    } else {
      music.setContext({ ...matchMusicContext, mode: opts.startPaused ? 'menu' : 'ambient' });
    }
    if (!sim.campaignRuntime && !orbitalFront) {
      ftueCoach.startMatch(sim as unknown as FtueSimLike, {
        force: Boolean(opts.forceFtue),
        gameMode: sim.gameMode,
        isObserver: !(resolvedLocalTeam >= 0),
        isReplay: Boolean(opts.isReplay),
        isMultiplayer: Boolean(opts.isMultiplayer || isNetClient || netSession.isOnline()),
        isLoadedSave: false,
        startPaused: Boolean(opts.startPaused),
        awaitHandover: Boolean(activeIntro || playOpeningGlide || loadingScreenHoldsIntro),
        localTeam: resolvedLocalTeam,
        factionId: resolvedPlayerFaction,
      });
    }
    dialogs.frontMenu.recordMatchStart({
      startPaused: opts.startPaused,
      isReplay: opts.isReplay,
      localTeam: resolvedLocalTeam,
    });
  };

  pushMatchHistoryGuard = () => {
    try {
      window.history?.pushState?.({ malfutureMatch: true }, '');
      historyGuardPushed = true;
    } catch {
      // Ignore restricted history APIs (e.g. file://)
    }
  };

  const buildSavePayload = (): SavedMatchPayload | null => {
    if (!sim || typeof sim.serializeState !== 'function') return null;
    const mapId = currentMatchOpts.mapId || currentMatchOpts.map || sim.map?.id || 'rustbasin';
    const mapName = MAPS[mapId]?.name || (mapId === 'procedural' ? 'Procedural Sector' : sim.map?.name || mapId);
    const localTeam = getLocalTeam();
    const factionId = sim.teams?.[localTeam]?.faction || currentMatchOpts.playerFaction || 'ironbloom';
    const factionName = FACTIONS[factionId]?.name || factionId;
    let p0Bldgs = 0;
    let p0Units = 0;
    for (const b of sim.buildings || []) {
      if (b && !b.dead && b.hp > 0 && b.team === localTeam) p0Bldgs++;
    }
    for (const u of sim.units || []) {
      if (u && !u.dead && u.hp > 0 && u.team === localTeam) p0Units++;
    }
    return {
      v: 1,
      mapgenVersion: sim.map?.mapgenVersion ?? MAPGEN_VERSION,
      savedAt: Date.now(),
      matchConfig: { ...currentMatchOpts },
      camera: {
        x: camera.targetX,
        z: camera.targetZ,
        yaw: camera.yaw,
        pitch: camera.pitch,
        height: camera.height,
        zoom: camera.height,
      },
      sim: sim.serializeState(),
      summary: {
        mapId,
        mapName,
        factionName,
        elapsedSec: Math.round(sim.time || 0),
        buildings: p0Bldgs,
        units: p0Units,
      },
    };
  };

  const restoreSavedPayload = (rawSaved: unknown): boolean => {
    const saved = rawSaved as Partial<SavedMatchPayload> | null | undefined;
    if (!saved || saved.v !== 1 || !saved.sim || !saved.matchConfig) {
      return false;
    }
    // Validate the outer stamp, the inner snapshot and their agreement before anything in the
    // running match is replaced. Throws a plain message; restoreState re-checks as a backstop.
    validateSavedMatchPayload(saved, MAPGEN_VERSION);
    spectatorBypass.handle({ kind: 'restore-save' });
    localAi.releaseSessions?.();
    leaveActiveMultiplayerForSolo();
    if (renderer) renderer.ignoreFog = false;
    stopReplayPlayback();
    resetMatchIntro();
    introSession.reset();
    introTargetPose = null;
    const cfg = saved.matchConfig || {};
    const mapId = cfg.mapId || cfg.map || 'rustbasin';
    const procedural = cfg.procedural ? { ...cfg.procedural } : null;
    const mapSeed = resolveMapSeed(mapId, cfg.seed, cfg.procedural?.seed ?? cfg.seed);
    const savedTeams = Array.isArray((saved.sim as { teams?: unknown[] })?.teams)
      ? ((
          saved.sim as {
            teams?: Array<{
              siegeRole?: SiegeRole;
              isHuman?: boolean;
              isHostileTeam?: boolean;
              isWaveDirector?: boolean;
            }>;
          }
        ).teams ?? [])
      : [];
    const savedTeamCount = savedTeams.length;
    const savedSiegeDefenders =
      SURVIVAL_MAP_BY_ID[mapId] && savedTeamCount > 0
        ? Math.max(1, Math.min(4, savedTeams.filter((t) => t && !t.isWaveDirector).length || 1))
        : undefined;
    const savedGauntletPlayers =
      GAUNTLET_MAP_BY_ID[mapId] && savedTeamCount > 0
        ? Math.max(1, Math.min(2, savedTeams.filter((t) => t && t.isHuman !== false && !t.isHostileTeam).length || 1))
        : undefined;
    const savedMonolithSplit =
      SIEGE_MAP_BY_ID[mapId] && savedTeamCount >= 2 ? deriveMonolithSiegeSplit(savedTeams, savedTeamCount) : undefined;
    const restoreMapOpts =
      procedural ||
      (SURVIVAL_MAP_BY_ID[mapId] && savedSiegeDefenders
        ? { players: savedSiegeDefenders }
        : NOMAD_MAP_BY_ID[mapId] && savedTeamCount > 0
          ? { players: savedTeamCount }
          : SIEGE_MAP_BY_ID[mapId] && savedTeamCount >= 2
            ? { players: savedTeamCount, ...(savedMonolithSplit ? { siegeSplit: savedMonolithSplit } : {}) }
            : GAUNTLET_MAP_BY_ID[mapId] && savedGauntletPlayers
              ? { players: savedGauntletPlayers }
              : getSelectableMapPlayerCounts(mapId) && savedTeamCount >= 2
                ? { players: savedTeamCount }
                : undefined);
    const map = matchMap(mapId, mapSeed, restoreMapOpts);

    const { map: _ignoredCfgMap, ...simCfg } = cfg;
    soloDefeat.dispose();
    sim = new Simulation(map, {
      ...simCfg,
      mapId,
      procedural,
      seed: mapSeed,
      enableAI: true,
    });

    if (typeof sim.restoreState === 'function') {
      sim.restoreState(saved.sim);
    }

    currentMatchOpts = { ...cfg, mapId, map: mapId, procedural, seed: mapSeed };
    currentMatchWasMultiplayer = false;
    if (!orbitalFrontFor(currentMatchOpts)) dialogs.setSkirmishOptions(currentMatchOpts);

    const resolvedPlayerFaction = sim.teams?.[0]?.faction || cfg.playerFaction || 'ironbloom';
    initMatchMapPresentation(resolvedPlayerFaction);

    resetPerMatchRuntimeState();
    hud?.setReadOnly?.(false);
    input?.setReadOnly?.(false);

    endgameShown = Boolean(sim.gameOver);
    matchHistoryRecorded = Boolean(sim.gameOver);
    endScreenDismissed = false;
    defeatSequencePending = false;
    defeatedObserverActive = false;
    ftueCoach.resetMatch();
    lastAudioSeq = sim.audioEvents?.length || 0;
    lastAlertTime = sim.time || -1;
    lastReadyBuilding = sim.teams?.[0]?.readyBuilding || null;
    siegeCueTracker.seedFromSim(sim as unknown as HudSimLike);
    doomsdayCueTracker.seedFromSim(sim as unknown as HudSimLike);

    if (saved.camera) {
      const cx = Number.isFinite(saved.camera.x) ? saved.camera.x : camera.targetX;
      const cz = Number.isFinite(saved.camera.z) ? saved.camera.z : camera.targetZ;
      const cyaw = Number.isFinite(saved.camera.yaw) ? saved.camera.yaw : camera.defaultYaw;
      const rawCh = saved.camera.height ?? saved.camera.zoom;
      const ch = Number.isFinite(rawCh) ? rawCh : camera.height;
      cancelCameraGlide(true);
      camera.targetX = cx;
      camera.goalTargetX = cx;
      camera.targetZ = cz;
      camera.goalTargetZ = cz;
      camera.yaw = cyaw;
      camera.goalYaw = cyaw;
      camera.height = clamp(ch, camera.minHeight, camera.maxHeight);
      camera.goalHeight = camera.height;
      camera.updateMatrices();
    } else {
      cancelCameraGlide();
    }

    dialogs._wasPausedBeforeModal = false;
    dialogs.closeAll();
    dialogs.hasActiveMatch = true;
    document.body?.classList?.remove('in-lobby');
    dialogs.setAutosaveInfo?.(null);
    setPaused(false);
    pushMatchHistoryGuard();
    syncWebMcp();
    lastCataclysmMusic = false;
    music.setContext({
      mode: 'ambient',
      mapId,
      factionId: resolvedPlayerFaction,
      mapSeed: map?.seed ?? mapSeed,
      themeMusic: map?.mapTheme?.music,
    });
    if (!sim.gameOver) dialogs.frontMenu.recordMatchStart({ localTeam: sim.localTeam ?? 0 });
    return true;
  };

  // One-time notice for an autosave refused because it came from another game version.
  let pendingAutosaveRefusal: string | null = null;
  let autosaveRefusalShown = false;
  const notifyAutosaveRefused = () => {
    if (!pendingAutosaveRefusal || autosaveRefusalShown) return;
    autosaveRefusalShown = true;
    const message = pendingAutosaveRefusal;
    pendingAutosaveRefusal = null;
    // The HUD toast strip is hidden while the lobby is open, so the lobby shows the same message
    // in the slot where the resume banner would have been.
    dialogsRef?.setAutosaveNotice?.(message);
    hudRef?.showToast?.(message, 6000);
  };

  const loadAutosavePayload = async (): Promise<SavedMatchPayload | null> => {
    try {
      const parsed = (await storage.loadAutosave()) as Partial<SavedMatchPayload> | null;
      if (!parsed || parsed.v !== 1 || !parsed.sim || !parsed.matchConfig || !parsed.summary) {
        return null;
      }
      const savedMapId = String(parsed.matchConfig.mapId || parsed.matchConfig.map || '');
      const hasCampaignRuntime = Boolean((parsed.sim as { campaignRuntime?: unknown }).campaignRuntime);
      if (savedMapId.startsWith('campaign_') || hasCampaignRuntime) {
        void storage.deleteSlot('autosave').catch(() => {});
        return null;
      }
      try {
        validateSavedMatchPayload(parsed, MAPGEN_VERSION);
      } catch (err) {
        // Incompatible autosave: drop it and tell the player once (see notifyAutosaveRefused).
        void storage.deleteSlot('autosave').catch(() => {});
        pendingAutosaveRefusal =
          err instanceof VersionMismatchError
            ? versionRefusalMessage('autosave', err.got, err.expected)
            : getErrMsg(err) || versionRefusalMessage('autosave');
        return null;
      }
      return parsed as SavedMatchPayload;
    } catch {
      return null;
    }
  };

  const getAutosaveSummary = async (): Promise<(SavedMatchSummary & { savedAt: number }) | null> => {
    const saved = await loadAutosavePayload();
    return saved && saved.summary ? { ...saved.summary, savedAt: saved.savedAt } : null;
  };

  const clearAutosave = () => {
    void storage.deleteSlot('autosave').catch(() => {});
    dialogsRef?.setAutosaveInfo?.(null);
  };

  const saveAutosave = () => {
    if (netSession.isOnline() || replayManager.playback) return false;
    if (campaignSession?.isActive() || sim?.campaignRuntime) return false;
    if (!sim || sim.gameOver || sim.winner != null) return false;
    const payload = buildSavePayload();
    if (!payload) return false;
    void storage.saveAutosave(payload).then((res) => {
      if (res && !res.ok && res.errorCode === 'QuotaExceededError') {
        hudRef?.showToast?.(
          t('uiFront.main.autosaveQuota', undefined, 'Storage quota exceeded — autosave skipped'),
          3000
        );
      }
    });
    return true;
  };

  const resumeAutosave = async () => {
    const saved = await loadAutosavePayload();
    if (!saved) {
      clearAutosave();
      notifyAutosaveRefused();
      return false;
    }
    try {
      return restoreSavedPayload(saved);
    } catch (err) {
      console.error('Failed to resume autosave:', err);
      clearAutosave();
      hudRef?.showToast?.(
        getErrMsg(err) || t('uiFront.main.resumeAutosaveFailed', undefined, 'Could not resume the saved match.'),
        5000
      );
      return false;
    }
  };

  const loadSavesDialogState = async () => {
    const [slots, replays] = await Promise.all([
      storage.listSlots({ includeEmpty: true }).catch(() => []),
      storage.listReplays().catch(() => []),
    ]);
    return {
      backendInfo: storage.getBackendInfo(),
      slots: slots as SaveSlotSummary[],
      replays,
      hasActiveMatch: Boolean(sim && !sim.gameOver && dialogsRef?.hasActiveMatch && !replayManager.playback),
      canExportReplay: Boolean(
        !replayManager.playback && (replayManager.isRecording() || replayManager.getCommandCount() > 0)
      ),
      playbackState: replayManager.playback ? replayManager.playback.getState() : { speed: currentReplaySpeed },
    };
  };

  const refreshSavesDialog = async () => {
    dialogsRef?.renderSavesAndReplays?.(await loadSavesDialogState());
  };

  const openSavesDialogWithState = async (currentlyPaused: boolean) => {
    const state = await loadSavesDialogState();
    dialogsRef?.renderSavesAndReplays?.(state);
    dialogs.openSavesDialog(state, { currentlyPaused });
  };

  startReplayPlayback = (replayData: ReplayData, opts: { pausedForBriefing?: boolean } = {}) => {
    const hdr = replayData?.header || {};
    const baseMatchCfg = (hdr.matchConfig as MatchOpts | undefined) || {};
    const mapId = hdr.mapId || baseMatchCfg.mapId || baseMatchCfg.map || 'rustbasin';
    const seed = resolveMapSeed(mapId, hdr.seed ?? baseMatchCfg.seed);
    const hdrSlots =
      Array.isArray(hdr.teams) && hdr.teams.length >= 2
        ? (hdr.teams as Array<Record<string, unknown>>).map((t, i) => ({
            ...(Array.isArray(baseMatchCfg.slots) && baseMatchCfg.slots[i] ? baseMatchCfg.slots[i] : {}),
            ...(t as MatchSlotOpt),
          }))
        : baseMatchCfg.slots || null;
    const matchCfg: MatchOpts = {
      ...baseMatchCfg,
      mapId,
      seed,
      procedural: (hdr.procedural as ProceduralOpts | null | undefined) || baseMatchCfg.procedural || null,
      mutators: (hdr.mutators as Record<string, unknown> | null | undefined) ?? baseMatchCfg.mutators ?? null,
      startingCredits: hdr.startingCredits ?? baseMatchCfg.startingCredits,
      ...(hdr.gauntletConfig ? { gauntletConfig: hdr.gauntletConfig as Partial<GauntletConfig> } : {}),
      dayNightEnabled: hdr.dayNightEnabled !== undefined ? Boolean(hdr.dayNightEnabled) : true,
      weatherEnabled: hdr.weatherEnabled !== undefined ? Boolean(hdr.weatherEnabled) : true,
      ...(typeof hdr.timeOfDay === 'number' ? { timeOfDay: hdr.timeOfDay } : {}),
      slots: hdrSlots,
      localTeam: -1,
      isReplay: true,
      startPaused: Boolean(opts.pausedForBriefing),
    };
    bootSplash?.skipImmediate();
    leaveActiveMultiplayerForSolo();
    dialogs._wasPausedBeforeModal = false;
    dialogs.closeAll();
    dialogs.hasActiveMatch = true;
    document.body?.classList?.remove('in-lobby');
    startSkirmish(matchCfg);
    hud?.setReadOnly?.(true);
    input?.setReadOnly?.(true);
    replayPovMode = 'observer';
    observerHud?.enter('replay', 'observer');
    syncReplayPovOptions();
    applyReplayPov(replayPovMode);
    const pausedForBriefing = Boolean(opts.pausedForBriefing);
    const pb = replayManager.loadReplay(replayData, {
      sim: sim as unknown as ReplaySimLike | null,
      autoPlay: !pausedForBriefing,
      speed: currentReplaySpeed,
      onCheckpointMismatch: (info) => {
        observerHud?.showDivergenceWarning(info.replaySimVersion, info.currentSimVersion, info.tick);
      },
      onDivergenceCleared: () => {
        observerHud?.hideDivergenceWarning();
      },
      onVersionNotice: (replayVersion, currentVersion) => {
        observerHud?.showVersionMismatch(replayVersion, currentVersion);
      },
      onReplayAgain: (tick) => observerHud.cb.onSeekTick?.(tick),
      onEnded: () => {
        syncReplayBarUi();
        syncWakeLockWanted();
        hudRef?.showToast?.(t('uiFront.main.replayFinished', undefined, 'Replay playback finished'), 2600);
      },
    });
    setPaused(pausedForBriefing);
    syncReplayBarUi();
    syncWakeLockWanted();
    if (!pausedForBriefing) {
      hudRef?.showToast?.(
        t('uiFront.main.replayPlaying', { speed: pb.getSpeed() }, `Playing .malfreplay (${pb.getSpeed()}×)`),
        2400
      );
    }
  };

  const publishReplayToServer = async (source: 'current' | string, customTitle: string, scope: 'endgame' | 'saves') => {
    dialogs.setPublishReplayState(scope, {
      busy: true,
      status: t('uiFront.main.publishCompressing', undefined, 'Compressing .malfreplay...'),
    });
    try {
      let data: ReplayData;
      if (source === 'current') {
        if (replayManager.playback) {
          data = replayManager.playback.replay;
        } else if (replayManager.isRecording() || replayManager.getCommandCount() > 0) {
          data = replayManager.getReplayData();
          if (sim) data.totalTicks = Math.max(data.totalTicks || 0, sim.tick || 0);
        } else if (lastFinalizedReplay) {
          data = lastFinalizedReplay;
        } else {
          const asked = netSession.isGuest() && netSession.requestReplayFromHost();
          dialogs.setPublishReplayState(scope, {
            busy: false,
            error: asked
              ? t(
                  'uiFront.main.publishAskedHost',
                  undefined,
                  'Asked the host for the match replay. Publish again once it arrives.'
                )
              : t('uiFront.main.publishNoneAvailable', undefined, 'No match replay available to publish yet.'),
          });
          return;
        }
      } else {
        const storedBytes = await storage.loadReplay(source);
        if (!storedBytes) {
          dialogs.setPublishReplayState(scope, {
            busy: false,
            error: t('uiFront.main.publishArchiveNotFound', undefined, 'Archived replay not found.'),
          });
          return;
        }
        data = await replayManager.importReplayData(storedBytes);
      }

      if (customTitle.trim()) {
        data.header.title = customTitle.trim().slice(0, 80);
      }
      const bytes = await replayManager.exportReplayBytes(data);
      const kb = (bytes.byteLength / 1024).toFixed(1);
      dialogs.setPublishReplayState(scope, {
        busy: true,
        status: t('uiFront.main.publishUploading', { kb }, `Uploading ${kb} KB...`),
      });
      const resp = await getApiFetch()('/api/replays', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          blob: encodeBase64(bytes),
          title: data.header.title || '',
        }),
      });
      const body = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        url?: string;
        id?: string;
        error?: string;
        code?: string;
      };
      if (!resp.ok || !body.ok || !body.url) {
        dialogs.setPublishReplayState(scope, {
          busy: false,
          error: localizeNetApiError(
            body.code,
            body.error ||
              t('uiFront.main.publishUploadFailed', { status: resp.status }, `Upload failed (HTTP ${resp.status})`)
          ),
        });
        return;
      }
      dialogs.setPublishReplayState(scope, {
        busy: false,
        url: body.url,
        status: t('uiFront.main.publishDoneStatus', { id: body.id ?? '' }, `Published (${body.id})`),
      });
      hudRef?.showToast?.(t('uiFront.main.publishDoneToast', undefined, 'Replay published & share link copied!'), 2800);
    } catch (err) {
      dialogs.setPublishReplayState(scope, {
        busy: false,
        error: getErrMsg(err) || t('uiFront.main.publishFailed', undefined, 'Failed to publish replay.'),
      });
    }
  };

  const exportCurrentReplay = async () => {
    const canExport = Boolean(
      replayManager.playback ||
      lastFinalizedReplay ||
      (!netSession.isGuest() && (replayManager.isRecording() || replayManager.getCommandCount() > 0))
    );
    if (!canExport) {
      if (netSession.isGuest() && netSession.requestReplayFromHost()) {
        hudRef?.showToast?.(
          t(
            'uiFront.main.exportAskedHost',
            undefined,
            'Asked the host for the match replay. Try again once it arrives.'
          ),
          2600
        );
      } else {
        hudRef?.showToast?.(t('uiFront.main.exportNoneAvailable', undefined, 'No match recording available yet'), 2200);
      }
      return;
    }
    try {
      const data = replayManager.playback
        ? replayManager.playback.replay
        : lastFinalizedReplay && (!replayManager.isRecording() || netSession.isGuest())
          ? lastFinalizedReplay
          : replayManager.getReplayData();
      if (sim && !replayManager.playback && replayManager.isRecording()) {
        data.totalTicks = Math.max(data.totalTicks || 0, sim.tick || 0);
      }
      const bytes =
        lastFinalizedReplayBytes && data === lastFinalizedReplay
          ? lastFinalizedReplayBytes
          : await replayManager.exportReplayBytes(data);
      const blobBytes = new Uint8Array(bytes.byteLength);
      blobBytes.set(bytes);
      const blob = new Blob([blobBytes], { type: 'application/gzip' });
      const mapId = data.header?.mapId || 'skirmish';
      const replayId = `replay-${mapId}-${Date.now()}`;
      const saveRes = await storage.saveReplay(replayId, bytes, {
        mapName: MAPS[mapId]?.name || mapId,
        totalTicks: data.totalTicks || 0,
        commandCount: data.commands?.length || 0,
      });
      if (saveRes && !saveRes.ok) {
        hudRef?.showToast?.(
          saveRes.errorCode === 'QuotaExceededError'
            ? t(
                'uiFront.main.exportQuotaSkippedArchive',
                undefined,
                'Storage quota exceeded — replay downloaded but not archived locally'
              )
            : saveRes.error || t('uiFront.main.exportArchiveFailed', undefined, 'Failed to archive replay locally'),
          3400
        );
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `malfuture-${mapId}-${new Date().toISOString().slice(0, 10)}.malfreplay`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      if (!saveRes || saveRes.ok) {
        const kb = (bytes.byteLength / 1024).toFixed(1);
        hudRef?.showToast?.(t('uiFront.main.exportedReplay', { kb }, `Exported .malfreplay (${kb} KB)`), 2600);
      }
      void refreshSavesDialog();
    } catch (err) {
      hudRef?.showToast?.(
        t('uiFront.main.exportFailed', { err: getErrMsg(err) }, `Replay export failed: ${getErrMsg(err)}`),
        3200
      );
    }
  };

  btnReplayToggle?.addEventListener('click', () => {
    const pb = replayManager.playback;
    if (!pb) return;
    if (pb.ended) {
      startReplayPlayback(pb.replay);
    } else {
      pb.togglePause();
      setPaused(!pb.playing || pb.paused);
      syncReplayBarUi();
      syncWakeLockWanted();
    }
    audio.playClick();
  });
  btnReplayExit?.addEventListener('click', () => {
    stopReplayPlayback();
    ambience.reset();
    setPaused(true);
    dialogs.openSkirmish({ isPauseMenu: false, currentlyPaused: true, settings });
    audio.playClick();
  });
  replayBarEl?.addEventListener('click', (e) => {
    const btn = (e.target as Element | null)?.closest?.<HTMLElement>('[data-replay-speed]');
    if (!btn) return;
    const speed = Number(btn.dataset.replaySpeed) || 1;
    currentReplaySpeed = speed;
    replayManager.setPlaybackSpeed(speed);
    syncReplayBarUi();
    audio.playClick();
  });

  /** Names the item and both shortfalls when a click cannot be paid for; silent when it can (#136). */
  const pushFundsToast = (
    kind: 'building' | 'unit' | 'research',
    def: BuildingDef | UnitDef | ResearchDef,
    faction: string | undefined
  ) => {
    if (!sim) return;
    const localTeam = getLocalTeam();
    const team = sim.teams[localTeam];
    if (!team) return;
    const eff = getEffectiveItemCost(sim as unknown as HudSimLike, localTeam, kind, def);
    const sf = computeBuildShortfall(eff.vtx, eff.alloy, team.credits ?? 0, team.alloy ?? 0);
    if (!sf.isShort) return;
    const name =
      formatEntityDisplayName(kind, def.id || '', faction || 'ironbloom') || getDefName(def, faction) || def.name;
    hud.hudV2?.pushToast?.(
      t('uiFront.main.insufficientResources', undefined, 'INSUFFICIENT RESOURCES'),
      formatFundsToastDetail(name, sf),
      'warning',
      3200
    );
    if (!sim.gameOver) audio.playAnnouncement?.('insufficient_funds', faction);
  };

  const triggerProductionClick = (kind: string, type: string, event: MouseEvent | null = null) => {
    if (!sim || isObserving()) return;
    unlockAudio();
    const localTeam = getLocalTeam();
    if (localTeam < 0) return;
    const team = sim.teams[localTeam];
    if (!team) return;

    if (kind === 'power') {
      activatePower(type);
      return;
    }

    if (kind === 'building') {
      const bDef = (BUILDINGS as Record<string, BuildingDef | undefined>)[type];
      if (!bDef) return;
      if (uiState.placement.active && uiState.placement.type === type) {
        uiState.placement.active = false;
        uiState.placement.type = null;
        audio.playClick();
        return;
      }
      if (type === 'superweapon') {
        const capFail = sim.doomsday?.getCatalystCapFailure?.(localTeam, type, { includeReadyAndQueue: true });
        if (capFail) {
          hud.showToast?.(
            t(
              'uiFront.main.catalystCapReached',
              { have: capFail.have ?? 0, need: capFail.need ?? 0 },
              `Catalyst cap reached (${capFail.have ?? 0}/${capFail.need ?? 0})`
            ),
            2200
          );
          return;
        }
      }
      if (!sim.hasPrereqs(localTeam, bDef.prereq)) {
        const reqList = (bDef.prereq || [])
          .map((p) => {
            const isBldg = Boolean((BUILDINGS as Record<string, BuildingDef | undefined>)[p]);
            const isRes = Boolean((RESEARCH as Record<string, ResearchDef | undefined>)[p]);
            if (isBldg) return formatEntityDisplayName('building', p, team.faction);
            if (isRes) return formatEntityDisplayName('research', p, team.faction);
            return p;
          })
          .join(', ');
        hud.showToast?.(t('uiFront.main.requiresPrereq', { reqs: reqList }, `Requires ${reqList}`), 2200);
        return;
      }
      const eff = getEffectiveItemCost(sim as unknown as HudSimLike, localTeam, 'building', bDef);
      const affordable =
        team.readyBuilding === type ||
        (typeof sim.canAffordBuilding === 'function'
          ? sim.canAffordBuilding(localTeam, type)
          : team.credits >= eff.vtx && (team.alloy ?? 0) >= eff.alloy);

      if (!affordable) {
        pushFundsToast('building', bDef, team.faction);
        return;
      }

      // Place-Foundation-First: immediately enter ground placement mode
      uiState.mode = 'normal';
      uiState.placement = {
        active: true,
        type,
        tx: Math.floor(camera.targetX / TILE_SIZE),
        tz: Math.floor(camera.targetZ / TILE_SIZE),
        valid: false,
      };
      inputRef?.refreshPlacement?.();
      audio.playClick();
    } else if (kind === 'research') {
      const activeSim = sim;
      const notifyResearchShortfall = () => {
        const rDef = (RESEARCH as Record<string, ResearchDef | undefined>)[type];
        if (rDef && !team.research?.has?.(type) && activeSim.hasPrereqs(localTeam, rDef.prereq)) {
          pushFundsToast('research', rDef, team.faction);
        }
      };
      if (netSession.isGuest() && !isObserving() && !sim.isCinematicLocked?.()) {
        const can = typeof sim.canQueueResearch === 'function' ? sim.canQueueResearch(localTeam, type) : true;
        const ackP = sendGuestOptimisticCommand('research', { type });
        const rDef = (RESEARCH as Record<string, ResearchDef | undefined>)[type];
        if (can) {
          const rq = team.queues?.research;
          if (Array.isArray(rq) && !rq.some((item) => item.id === type || item.type === type)) {
            const effRes = rDef
              ? getEffectiveItemCost(sim as unknown as HudSimLike, localTeam, 'research', rDef)
              : { vtx: 0, alloy: 0 };
            const pending = pushOptimisticQueueEntry(
              rq,
              { id: type, type, progress: 0, buildTime: rDef?.buildTime ?? 10 },
              { nowMs: Date.now(), cost: effRes.vtx, alloy: effRes.alloy }
            );
            void ackP?.then((ack) =>
              settleGuestOptimisticAck(ack, () => dropOptimisticQueueEntry(team.queues, pending._optId ?? 0))
            );
          }
          audio.playBuildStart();
        } else {
          notifyResearchShortfall();
        }
        return;
      }
      if (dispatchCommand('research', { type })) {
        audio.playBuildStart();
        return;
      }
      if (typeof sim.queueResearch === 'function') {
        const can = typeof sim.canQueueResearch === 'function' ? sim.canQueueResearch(localTeam, type) : true;
        if (can && sim.queueResearch(localTeam, type) !== false) {
          audio.playBuildStart();
        } else if (!can) {
          notifyResearchShortfall();
        }
      } else if (sim.canQueueProduction(localTeam, 'research', type)) {
        sim.queueProduction(localTeam, 'research', type);
        audio.playBuildStart();
      }
    } else {
      const def = UNITS[type];
      const cat = def?.category || 'droid';
      const batch = event?.shiftKey ? 5 : 1;
      const activeSim = sim;
      const commandOffer = type === 'leviathan' ? commandCoreOffer(sim, localTeam) : null;
      if (commandOffer?.coreId === null) {
        hud.showToast?.(t('uiHud.ascendance.needCore', undefined, 'Need 1 Core'), 2200);
        return;
      }
      const notifyUnitShortfall = () => {
        if (def && activeSim.hasPrereqs(localTeam, def.prereq)) {
          pushFundsToast('unit', def, team.faction);
        }
      };
      if (netSession.isGuest()) {
        const qKey = cat as 'droid' | 'vehicle';
        const q = team.queues?.[qKey];
        let pendingVtx = 0;
        let pendingAlloy = 0;
        // Pending entries are not population in getPopUsage (they are not the host's), so count them here.
        let pendingPop = 0;
        let pendingMcv = 0;
        const nowMs = Date.now();
        for (const qName of ['building', 'droid', 'vehicle', 'research'] as const) {
          const list = team.queues?.[qName];
          if (!Array.isArray(list)) continue;
          for (let qi = 0; qi < list.length; qi++) {
            const item = list[qi] as {
              type?: string;
              _optCreatedAt?: number;
              _optCost?: number;
              _optAlloy?: number;
            };
            if (isOptimisticQueueEntry(item) && nowMs - (item._optCreatedAt ?? 0) < OPTIMISTIC_QUEUE_TTL_MS) {
              pendingVtx += item._optCost ?? 0;
              pendingAlloy += item._optAlloy ?? 0;
              if (qName === 'droid' || qName === 'vehicle')
                pendingPop += queuedPopulation(item, UNITS[item.type || '']?.popCost ?? 1);
              if (item.type === 'mcv' || UNITS[item.type || '']?.isMcv) pendingMcv++;
            }
          }
        }
        const effCost = def
          ? getEffectiveItemCost(sim as unknown as HudSimLike, localTeam, 'unit', def)
          : { vtx: 0, alloy: 0 };
        let remCredits = (team.credits ?? 0) - pendingVtx;
        let remAlloy = (team.alloy ?? 0) - pendingAlloy;
        const popCost = commandOffer?.popCost ?? def?.popCost ?? 1;
        const pop = typeof sim.getPopUsage === 'function' ? sim.getPopUsage(localTeam) : null;
        let remPop = pop ? pop.cap - (pop.used + pop.queued + pendingPop) : 999;
        // Without a yard the host lets one MCV past the cap (isMcvPopCapExempt); a pending one uses it up.
        let mcvExemptLeft = pendingMcv === 0 && sim.isMcvPopCapExempt?.(localTeam, type) ? 1 : 0;
        const canPrereqs = def ? sim.hasPrereqs(localTeam, def.prereq) : false;
        let queued = 0;
        for (let i = 0; i < batch; i++) {
          const coreId = type === 'leviathan' ? commandCoreOffer(sim, localTeam).coreId : undefined;
          if (coreId === null) break;
          const ackP = sendGuestOptimisticCommand('trainUnit', { type, category: cat });
          if (
            !isObserving() &&
            !sim.isCinematicLocked?.() &&
            def &&
            canPrereqs &&
            Array.isArray(q) &&
            remCredits >= effCost.vtx &&
            remAlloy >= effCost.alloy &&
            (!popCost || remPop >= popCost || mcvExemptLeft > 0)
          ) {
            remCredits -= effCost.vtx;
            remAlloy -= effCost.alloy;
            if (!popCost || remPop >= popCost) remPop -= popCost;
            else mcvExemptLeft--;
            const pending = pushOptimisticQueueEntry(
              q,
              {
                type,
                progress: 0,
                buildTime: def.buildTime || 6,
                ...(coreId !== undefined && { commandCoreId: coreId }),
              },
              { nowMs, cost: effCost.vtx, alloy: effCost.alloy }
            );
            void ackP?.then((ack) =>
              settleGuestOptimisticAck(ack, () => dropOptimisticQueueEntry(team.queues, pending._optId ?? 0))
            );
            queued++;
          }
        }
        if (queued > 0) {
          audio.playBuildStart();
        } else if (def && canPrereqs) {
          if (popCost > 0 && pop && remPop < popCost) {
            hud.showToast?.(t('uiFront.main.popCapReached', undefined, 'Population cap reached'), 2200);
          } else {
            notifyUnitShortfall();
          }
        } else {
          audio.playBuildStart();
        }
        return;
      }
      let queued = 0;
      for (let i = 0; i < batch; i++) {
        if (sim.canQueueProduction(localTeam, cat, type)) {
          if (sim.queueProduction(localTeam, cat, type) !== false) {
            if (sim.campaignRuntime) campaignSession?.observeCommand('trainUnit');
            queued++;
            if (replayManager.isRecording() && !sim.gameOver) {
              replayManager.recordCommand(sim.tick, localTeam, 'trainUnit', { type, category: cat });
            }
          }
        } else {
          break;
        }
      }
      if (queued > 0) {
        audio.playBuildStart();
      } else {
        notifyUnitShortfall();
      }
    }
  };

  const revealDeployedMapOnLoadingScreen = () => {
    const mapData = sim?.map as
      | {
          id?: string;
          name?: string;
          size?: number;
          mapTheme?: import('./game/types.js').MapTheme | null;
          worldGraph?: import('./game/types.js').WorldGraph;
          breachPortals?: ReadonlyArray<Partial<import('./game/types.js').SiegePortalDef>>;
        }
      | undefined;
    if (mapData?.worldGraph) {
      const breachPortals =
        sim?.gameMode === 'siege_protocol' && typeof sim.waveSurvival?.getPortals === 'function'
          ? sim.waveSurvival.getPortals()
          : mapData.breachPortals;
      bootSplash.setMatchContext({
        mapId: mapData.id,
        mapName: mapData.name || MAPS[mapData.id || '']?.name || mapData.id,
        mapTheme: mapData.mapTheme ?? null,
        gameMode: sim?.gameMode,
        worldGraph: mapData.worldGraph,
        breachPortals,
        mapSize: mapData.size,
        revealedLinks: 0,
      });
      bootSplash.setRoadProgress(1);
    }
    bootSplash.setStage(72, t('uiFront.main.boot.routingRoads', undefined, 'ROUTING SECTOR ROADS'));
    setTimeout(() => {
      // The intro opens on its black curtain, so it can start under the screen's fade-out
      loadingScreenHoldsIntro = false;
      const reveal = onIntroReveal;
      onIntroReveal = null;
      reveal?.();
      bootSplash.setStage(100, t('uiFront.main.boot.sectorOnline', undefined, 'SECTOR ONLINE'));
      void bootSplash.complete({ waitForStart: false });
    }, LOADING_SCREEN_REVEAL_MS);
  };

  // The lobby setup of a solo launch is kept for the next visit (malfuture.skirmishSetup.v1). Read the
  // lobby before the launch writes the resolved factions and numeric seed back into it.
  const rememberSkirmishSetup = (trigger: string, relaunch = false) => {
    const online = netSession.isOnline();
    if (!shouldRememberSkirmishSetup({ trigger, online, lobbyRole: dialogs.mpState?.role })) return;
    const captured = captureSkirmishSetup(dialogs.lobbyState, dialogs._getActivePlayerCount());
    saveSkirmishSetup(relaunch ? carryRelaunchChoices(loadSkirmishSetup(), captured, currentMatchOpts) : captured);
  };

  const handleDeployMatch = (rawOpts: unknown = {}) => {
    const opts = (rawOpts && typeof rawOpts === 'object' ? rawOpts : {}) as MatchOpts;
    rememberSkirmishSetup(opts.forceFtue ? 'guided' : 'deploy');
    unlockAudio();
    bootSplash?.skipImmediate();
    document.body?.classList?.remove('in-lobby');
    clearStaleJoinTimer();
    matchmaker.closeRoom();
    if (netSession.isOnline()) {
      netSession.leave();
      updateHudNetStatus();
    }
    clearAutosave();
    if (!bootSplash) {
      startSkirmish({ ...opts, startPaused: false });
      return;
    }
    // Loading screen (#109): the map name and theme go up before the synchronous generation, then the
    // generated road network is drawn link by link over the warmed-up match while its intro waits.
    const mapId = String(opts.mapId || opts.map || 'rustbasin');
    loadingScreenHoldsIntro = true;
    bootSplash.showForMatch(
      {
        mapId,
        mapName: mapId === 'procedural' ? 'Procedural Sector' : MAPS[mapId]?.name || mapId,
        mapTheme: opts.procedural?.theme ?? MAPS[mapId]?.theme ?? null,
        gameMode: opts.gameMode,
      },
      12,
      'GENERATING SECTOR TOPOLOGY'
    );
    // Two frames, so the screen is painted before generation blocks the main thread
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        try {
          startSkirmish({ ...opts, startPaused: false });
        } catch (err) {
          loadingScreenHoldsIntro = false;
          bootSplash.skipImmediate();
          throw err;
        }
        revealDeployedMapOnLoadingScreen();
      })
    );
  };

  consumeSelectionSwaps = () => {
    if (!sim || !Array.isArray(sim._selectionSwaps) || sim._selectionSwaps.length === 0) return;
    const localTeam = getLocalTeam();
    while (sim._selectionSwaps.length > 0) {
      const sw = sim._selectionSwaps.shift();
      if (!sw || sw.team !== localTeam) continue;
      if (Array.isArray(uiState.selectedIds)) {
        uiState.selectedIds = uiState.selectedIds.map((id) => (id === sw.oldId ? sw.newId : id));
      }
      if (uiState.controlGroups) {
        for (const k of Object.keys(uiState.controlGroups)) {
          const arr = uiState.controlGroups[k];
          if (Array.isArray(arr)) {
            uiState.controlGroups[k] = arr.map((id) => (id === sw.oldId ? sw.newId : id));
          }
        }
      }
    }
  };

  const handlePackYard = (): boolean => {
    if (!sim) return false;
    const localTeam = getLocalTeam();
    const idSet = new Set(uiState.selectedIds || []);
    const yard = (sim.buildings || []).find(
      (b) =>
        b &&
        !b.dead &&
        b.hp > 0 &&
        b.team === localTeam &&
        b.type === 'yard' &&
        (b.buildProgress ?? 1) >= 1 &&
        idSet.has(b.id)
    );
    if (!yard) return false;
    if (!dispatchCommand('packYard', { buildingId: yard.id })) {
      sim.startPackYard?.(localTeam, yard.id);
    }
    audio.playClick();
    return true;
  };

  const handleDeployMcv = (): boolean => {
    if (!sim) return false;
    const localTeam = getLocalTeam();
    const idSet = new Set(uiState.selectedIds || []);
    const mcvs = (sim.units || []).filter(
      (u) =>
        u &&
        !u.dead &&
        u.hp > 0 &&
        u.team === localTeam &&
        (u.type === 'mcv' || UNITS[u.type]?.isMcv) &&
        idSet.has(u.id)
    );
    if (mcvs.length === 0) return false;
    const unitIds = mcvs.map((u) => u.id);
    if (!dispatchCommand('deployMcv', { unitIds })) {
      for (const id of unitIds) sim.deployMcv?.(localTeam, id);
      consumeSelectionSwaps();
    }
    audio.playClick();
    return true;
  };

  const triggerNomadicPackOrJump = () => {
    const resolved = resolveLocalYardAndCancelGlide();
    if (!resolved || !sim) return;
    const { localTeam, yard } = resolved;
    if (yard) {
      uiState.selectedIds = [yard.id];
      camera.jumpTo(yard.x, yard.z);
      if (!yard.packing && (yard.buildProgress ?? 1) >= 1 && observerGate.canCommand()) {
        if (!dispatchCommand('packYard', { buildingId: yard.id })) {
          sim.startPackYard?.(localTeam, yard.id);
        }
      }
      audio.playClick();
      return;
    }
    const mcv = sim.units.find(
      (u) => u && !u.dead && u.hp > 0 && u.team === localTeam && (u.type === 'mcv' || UNITS[u.type]?.isMcv)
    );
    if (mcv) {
      uiState.selectedIds = [mcv.id];
      camera.jumpTo(mcv.x, mcv.z);
      audio.playClick();
    }
  };

  const handlePackOrDeploy = () => {
    if (!handlePackYard() && !handleDeployMcv() && sim?.gameMode === 'nomadic_mcv') {
      triggerNomadicPackOrJump();
    }
  };

  const refreshOpenLobbies = async () => {
    const res = await matchmaker.listRooms();
    cachedOpenLobbies = Array.isArray(res.rooms)
      ? res.rooms
          .map((r) => ({
            roomCode: String(r.roomCode || r.code || ''),
            hostName: r.hostName,
            mapId: r.mapId,
            gameMode: r.gameMode || 'skirmish',
            players: typeof r.players === 'number' ? r.players : undefined,
            maxPlayers: typeof r.maxPlayers === 'number' ? r.maxPlayers : undefined,
          }))
          .filter((r) => r.roomCode.length > 0)
      : [];
    dialogsRef?.renderOpenLobbies?.(res.rooms, {
      unavailable: res.unavailable,
      error: res.error,
    });
  };

  const runQuickMatch = async (
    callsign: string,
    desiredPlayers = 0,
    rawInitialLobby: unknown = {},
    exclude: string[] = [],
    retryCount = 0
  ): Promise<void> => {
    clearStaleJoinTimer();
    const initialLobby = (
      rawInitialLobby && typeof rawInitialLobby === 'object' ? rawInitialLobby : {}
    ) as LobbyInitInput & { mapId?: string; playerCount?: number; gameMode?: string };
    const mapId = initialLobby?.mapId || 'rustbasin';
    const mapName =
      mapId === 'procedural'
        ? t('uiFront.maps.procedural', undefined, 'Procedural')
        : getLocalizedMapName(mapId, MAPS[mapId]?.name || mapId);
    const gameMode = initialLobby?.gameMode || 'skirmish';
    const defaultPlayers = Number(initialLobby?.playerCount) || 2;

    try {
      const res = await matchmaker.quickMatch({
        callsign: callsign || 'Commander',
        desiredPlayers: Number(desiredPlayers) || 0,
        defaultPlayers,
        mapId,
        mapName,
        gameMode,
        exclude,
      });

      if (res.mode === 'join' && res.roomCode) {
        const joinedCode = res.roomCode;
        await netSession.join(joinedCode, callsign || 'Commander');
        dialogsRef?.syncMultiplayerState?.(buildUiNetState());
        updateHudNetStatus();

        staleJoinTimer = setTimeout(() => {
          staleJoinTimer = null;
          if (netSession.isGuest() && netSession.roomCode === joinedCode && netSession.getStatus().peerCount === 0) {
            if (retryCount < 2) {
              hudRef?.showToast?.(
                t('uiFront.main.lobbyTimedOut', undefined, 'Lobby timed out — finding another match…'),
                3000
              );
              void runQuickMatch(callsign, desiredPlayers, initialLobby, [...exclude, joinedCode], retryCount + 1);
            } else {
              hudRef?.showToast?.(
                t('uiFront.main.couldNotReachLobby', undefined, 'Could not reach open lobby — hosting a new one'),
                3500
              );
              netSession.leave();
              void matchmaker.closeRoom().then(async () => {
                const hostInfo = await netSession.host(callsign || 'Commander', initialLobby);
                const meta = computeMatchmakerLobbyMeta(netSession.getLobbyState());
                await matchmaker.publishRoom({ roomCode: hostInfo.roomCode, ...meta }).catch(() => {});
                dialogsRef?.syncMultiplayerState?.(buildUiNetState());
                updateHudNetStatus();
              });
            }
          }
        }, STALE_JOIN_TIMEOUT_MS);
        return;
      }

      if (res.mode === 'host' && res.roomCode) {
        await netSession.host(callsign || 'Commander', initialLobby, { roomCode: res.roomCode });
        const meta = computeMatchmakerLobbyMeta(netSession.getLobbyState());
        matchmaker.syncRoom(meta);
        dialogsRef?.syncMultiplayerState?.(buildUiNetState());
        updateHudNetStatus();
        hudRef?.showToast?.(
          t(
            'uiFront.main.hostingPublicLobby',
            { code: res.roomCode },
            `Hosting public lobby ${res.roomCode} — waiting for players`
          ),
          3500
        );
      }
    } catch (err) {
      if (retryCount === 0) {
        hudRef?.showToast?.(
          getErrMsg(err) ||
            t('uiFront.main.matchmakerUnavailable', undefined, 'Matchmaker unavailable — hosting private room'),
          4000
        );
      }
      try {
        await netSession.host(callsign || 'Commander', initialLobby);
      } catch {}
      dialogsRef?.syncMultiplayerState?.(buildUiNetState());
      updateHudNetStatus();
    }
  };

  const deployOrbital = (front: OrbitalFront, mapId: string, showPentadOpening = false) => {
    unlockAudio();
    leaveActiveMultiplayerForSolo();
    dialogs.closeAll();
    dialogs.hasActiveMatch = true;
    document.body.classList.remove('in-lobby');
    startSkirmish({
      ...buildPentadSkirmish(front.command, front.difficulty, mapId),
      orbitalFront: front,
      showPentadOpening,
      resetCameraAtStart: true,
      startPaused: false,
      ...(showPentadOpening ? { matchIntroMode: 'never' as const } : {}),
    });
  };
  const currentFront = () =>
    !currentMatchWasMultiplayer && !netSession.isOnline() && !replayManager.playback && getLocalTeam() === 0
      ? orbitalFrontFor(currentMatchOpts)
      : undefined;
  const repeatOrbital = (advance: boolean) => {
    const front = currentFront();
    if (!front || !currentMatchOpts.mapId) return false;
    deployOrbital(front, advance ? nextOrbitalMap(currentMatchOpts.mapId) : currentMatchOpts.mapId);
    return true;
  };

  const launchSoloRematch = (rawOpts?: unknown): void => {
    if (repeatOrbital(false)) return;
    const opts = (rawOpts && typeof rawOpts === 'object' ? rawOpts : {}) as MatchOpts;
    rememberSkirmishSetup('playAgain', true);
    unlockAudio();
    leaveActiveMultiplayerForSolo();
    clearAutosave();
    const switchingMap = Boolean(opts.mapId && opts.mapId !== currentMatchOpts.mapId && opts.seed === undefined);
    const baseOpts: MatchOpts = switchingMap
      ? (() => {
          const { seed: _prevSeed, ...rest } = currentMatchOpts;
          return rest;
        })()
      : currentMatchOpts;
    startSkirmish({ ...baseOpts, ...opts, startPaused: false });
  };

  const syncDefeatedObserverMode = (spectate = false) => {
    if (!sim || replayManager.playback || defeatedObserverActive) return;
    if (!shouldEnterDefeatedObserver(sim)) return;
    if (!spectate && offerSoloDefeat(sim, currentMatchWasMultiplayer || netSession.isOnline())) {
      if (soloDefeat.open) return;
      const lost = sim;
      const player = lost.teams[lost.localTeam];
      setPaused(true);
      clearAutosave();
      input?.releaseLocks?.();
      hudRef?.setReadOnly?.(true);
      inputRef?.setReadOnly?.(true);
      if (!matchHistoryRecorded) {
        matchHistoryRecorded = true;
        recordMatchResult({
          victory: false,
          faction: player.faction,
          difficulty: lost.teams.find((v) => !v.isHuman)?.difficulty || currentMatchOpts.difficulty || 'normal',
        });
        dialogs.syncMatchHistoryBadge?.();
      }
      soloDefeat.show((choice) => {
        if (sim !== lost) return;
        if (choice === 'spectate') {
          syncDefeatedObserverMode(true);
          setPaused(false);
          return;
        }
        if (replayManager.isRecording())
          lastFinalizedReplay = replayManager.stopRecording(lost.tick, buildReplaySummary(lost));
        dialogs.hasActiveMatch = false;
        accumulator = 0;
        sim = null;
        if (choice === 'restart') launchSoloRematch();
        else {
          observerHud.exit();
          music.setContext({ mode: 'menu', matchOver: false });
          document.body?.classList?.add('in-lobby');
          dialogs.openSkirmish({ isPauseMenu: false, currentlyPaused: true, settings, view: 'menu' });
          syncWebMcp();
          syncWakeLockWanted();
        }
      });
      return;
    }
    defeatedObserverActive = true;
    hadLocalYard = false;
    holoComms.clearYardDamage();
    hud?.setReadOnly?.(true);
    input?.setReadOnly?.(true);
    input?._abortWallPainting?.();
    uiState.placement.active = false;
    uiState.placement.type = null;
    uiState.mode = 'normal';
    uiState.selectedIds = [];
    uiState.selectedMapObject = null;
    povTeam = -1;
    replayPovMode = 'observer';
    if (renderer) renderer.ignoreFog = true;
    observerHud?.enter('live', 'observer');
    syncReplayPovOptions();
    const obsView = (getRenderSim() || sim) as unknown as HudSimLike;
    siegeCueTracker.seedFromSim(obsView);
    doomsdayCueTracker.seedFromSim(obsView);
    hudRef?.showToast?.(t('uiFront.main.defeatedObserverMode', undefined, 'Eliminated — Observer mode active'), 3600);
    syncWebMcp();
  };

  const handleSurrender = () => {
    if (!sim || !observerGate.canSurrender(Boolean(sim.gameOver))) return;
    const localTeam = getLocalTeam();
    if (!dispatchCommand('surrender', {})) {
      sim.surrenderTeam?.(localTeam);
      syncDefeatedObserverMode();
    }
    if (netSession.isOnline()) {
      netSession.sendChat?.(t('uiFront.main.surrenderChat', undefined, 'I surrender!'), 'all');
    }
    hudRef?.showToast?.(t('uiFront.main.surrenderedToast', undefined, 'You surrendered the match.'), 2800);
    audio.playClick();
  };

  const showCampaignDesk = async (commandId?: OrbitalFront['command']) => {
    dialogs.hasActiveMatch = false;
    dialogs.openSkirmish({ isPauseMenu: false, currentlyPaused: true, settings, view: 'menu' });
    await dialogs.frontMenu.openCampaign(undefined, commandId);
  };

  if (!globalThis.__MALFUTURE_NO_CAMPAIGN__) {
    campaignSession = createCampaignSessionController({
      storageManager: storage,
      closeFrontMenu: () => {
        dialogs.frontMenu.closeCampaign({ restoreFocus: false });
        dialogs.closeAll();
        dialogs.hasActiveMatch = true;
      },
      openCampaignDesk: showCampaignDesk,
      setPaused: (paused: boolean) => {
        setPaused(paused);
      },
      setSkirmishMusicSuppressed: (suppressed: boolean) => {
        music.setSuppressed(suppressed);
      },
      setHorizonState: (horizonState) => {
        if (sim) {
          (sim as unknown as { horizonState?: 'intact' | 'rising' | 'fractured' }).horizonState = horizonState;
        }
      },
      getAudioSettings: campaignVolumeSettings,
      startPentadSkirmish: (command, difficulty) =>
        deployOrbital({ command, difficulty }, PENTAD_SKIRMISH_MAP_ID, true),
      loadCampaignModels,
      startCampaignMatch: (payload) => {
        unlockAudio();
        startSkirmish({
          mapId: payload.map.campaign.spec.id,
          campaignMap: payload.map,
          campaignScenario: payload.scenarioDef,
          playerFaction: payload.request.commandId,
          aiFaction: payload.aiFaction,
          difficulty: payload.aiDifficulty,
          seed: payload.seed,
          localTeam: 0,
          startPaused: payload.startPaused,
          enableAI: payload.enableAI,
          matchIntroMode: 'never',
          resetCameraAtStart: true,
        });
        return sim;
      },
      getSim: () => sim,
      focusLocation: (x, z) => camera.jumpTo(x, z),
      getControls: () => ({
        selectedIds: uiState.selectedIds,
        cameraX: camera.targetX,
        cameraZ: camera.targetZ,
        height: camera.height,
        groupCount: input?.groups.size ?? 0,
        placing: uiState.mode === 'place',
        placement: uiState.placement.active ? uiState.placement : null,
        paused: uiState.paused,
      }),
      isReducedMotion: () => normalizeReducedMotionMode(settings.reducedMotion) === 'on',
      isSoundCaptionsEnabled: () => Boolean(settings.soundCaptionsEnabled),
      onSoundCaptionsChange: (enabled: boolean) => {
        applySettings({ soundCaptionsEnabled: enabled });
      },
    });
  }

  dialogs = new DialogsController({
    onDeploy: handleDeployMatch,
    onStartSkirmish: handleDeployMatch,
    onGuidedSkirmish: (rawOpts: unknown = {}) => {
      const opts = (rawOpts && typeof rawOpts === 'object' ? rawOpts : {}) as MatchOpts;
      handleDeployMatch({ ...opts, forceFtue: true });
    },
    onLaunchCampaign: (request) => campaignSession?.launch(request),
    campaignStorage: storage,
    onSurrender: handleSurrender,
    onLobbyOpen: ({ isPauseMenu }) => {
      spectatorBypass.handle({
        kind: 'lobby-open',
        isPauseMenu,
        playbackActive: Boolean(replayManager.playback),
        playbackEnded: Boolean(replayManager.playback?.ended),
      });
      readyLobbyIcons();
    },
    onResumeAutosave: () => {
      unlockAudio();
      void resumeAutosave();
    },
    onDiscardAutosave: () => {
      clearAutosave();
      audio.playClick();
    },
    onDownloadLocalAi: async () => {
      if (!settings.localAiEnabled) {
        applySettings({ localAiEnabled: true });
      }
      dialogs.setLocalAiStatus?.({
        statusLabel: t('uiFront.main.localAiDownloading', { pct: 0 }, 'Downloading 0%'),
        downloading: true,
        supported: true,
        availability: 'downloading',
      });
      const res = await localAi.downloadModel({
        onProgress: (ratio) => {
          const pct = Math.round((ratio || 0) * 100);
          dialogs.setLocalAiStatus?.({
            statusLabel: t('uiFront.main.localAiDownloading', { pct }, `Downloading ${pct}%`),
            downloading: true,
            supported: true,
            availability: 'downloading',
          });
        },
      });
      const status = await localAi.getStatus();
      dialogs.setLocalAiStatus?.({
        ...status,
        statusLabel: !res?.ok && res?.stalled && res.error ? res.error : status.statusLabel,
        stalled: Boolean(!res?.ok && res?.stalled),
      });
      if (res?.ok) {
        hudRef?.showToast?.(t('uiFront.main.localAiReady', undefined, 'On-Device AI model ready'), 2400);
      } else if (res?.error) {
        hudRef?.showToast?.(res.error, 3200);
      }
    },
    onInstallVoicePack: async () => {
      dialogs.setVoiceStatus?.({
        status: 'downloading',
        supported: true,
        localAvailable: false,
        downloading: true,
      });
      const res = await voiceCommander?.installLanguagePack?.();
      const status = await voiceCommander?.checkAvailability?.();
      if (status) {
        dialogs.setVoiceStatus?.(status);
      }
      if (res?.ok) {
        applySettings({ voiceCmdEnabled: true });
        const pttLabel = formatKeyCodeLabel(normalizeKeybindMap(settings.keybinds).voicePtt);
        hudRef?.showToast?.(
          t('uiFront.main.voicePackReady', { key: pttLabel }, `On-device Voice Pack ready (Hold ${pttLabel})`),
          2600
        );
      } else {
        hudRef?.showToast?.(
          res?.error ||
            t('uiFront.main.voicePackUnavailable', undefined, 'Voice pack install unavailable in this browser'),
          3200
        );
      }
    },
    onToggleChatTranslation: (enabled: boolean) => {
      if (enabled && !settings.localAiEnabled) {
        applySettings({ localAiEnabled: true });
      }
    },
    onModalOpen: () => {
      inputRef?.releaseLocks?.();
    },
    onModalClose: () => {
      void inputRef?.onModalClose?.();
      syncWebMcp();
      syncWakeLockWanted();
    },
    onEndgameClose: (choice) => {
      if (choice !== 'new-seed') newSeedRematch.drop();
      holoComms.resetDefeatOverlay?.();
      audio.resetMixAfterDefeat?.();
      localAi.releaseSessions?.();
      endScreenDismissed = true;
      syncWebMcp();
    },
    onCommandMenuAction: async (
      action: 'settings' | 'saves' | 'tech' | 'manual' | 'skirmish' | 'restart_chapter' | 'campaign_desk'
    ) => {
      const priorPaused = netSession.isOnline() ? false : dialogs._wasPausedBeforeModal;
      if (action === 'restart_chapter') {
        await campaignSession?.restartCurrentChapter();
        return;
      }
      if (action === 'campaign_desk') {
        campaignSession?.returnToCampaignDesk();
        return;
      }
      if (action === 'settings') {
        dialogs.openSettings(settings, { currentlyPaused: priorPaused });
      } else if (action === 'saves') {
        await openSavesDialogWithState(priorPaused);
      } else if (action === 'tech') {
        renderer?.finishFactionIcons();
        dialogs.openTechTree(sim as unknown as Parameters<typeof dialogs.openTechTree>[0], {
          currentlyPaused: priorPaused,
        });
      } else if (action === 'manual') {
        dialogs.openHelp({
          currentlyPaused: priorPaused,
          factionId: sim?.teams?.[getLocalTeam()]?.faction || currentMatchOpts.playerFaction || 'ironbloom',
        });
      } else if (action === 'skirmish') {
        dialogs.openSkirmish({ isPauseMenu: true, currentlyPaused: priorPaused, settings });
      }
    },
    onOpenSaves: async () => {
      await openSavesDialogWithState(uiState.paused);
    },
    onSaveSlot: async (slotId: string, customName?: string) => {
      const payload = buildSavePayload();
      if (!payload) return;
      const res = await storage.saveSlot(slotId, payload, customName ? { name: customName } : undefined);
      const slotUpper = slotId.toUpperCase();
      if (res?.ok) {
        hudRef?.showToast?.(
          customName
            ? t(
                'uiFront.main.savedSlotNamed',
                { slot: slotUpper, name: customName },
                `Saved match to ${slotUpper} (${customName})`
              )
            : t('uiFront.main.savedSlot', { slot: slotUpper }, `Saved match to ${slotUpper}`),
          2200
        );
      } else {
        hudRef?.showToast?.(
          res?.errorCode === 'QuotaExceededError'
            ? t('uiFront.main.saveSlotQuota', undefined, 'Storage quota exceeded — unable to save slot')
            : res?.error || t('uiFront.main.saveSlotFailed', undefined, 'Failed to save slot'),
          3200
        );
      }
      await refreshSavesDialog();
    },
    onLoadSlot: async (slotId: string) => {
      unlockAudio();
      const slotUpper = slotId.toUpperCase();
      try {
        const saved = await storage.loadSlot(slotId);
        if (saved && restoreSavedPayload(saved)) {
          hudRef?.showToast?.(t('uiFront.main.loadedSlot', { slot: slotUpper }, `Loaded ${slotUpper}`), 2200);
        } else {
          hudRef?.showToast?.(
            t('uiFront.main.slotEmptyInvalid', { slot: slotUpper }, `Slot ${slotUpper} is empty or invalid`),
            2400
          );
        }
      } catch (err) {
        hudRef?.showToast?.(
          getErrMsg(err) || t('uiFront.main.loadSlotFailed', { slot: slotUpper }, `Failed to load ${slotUpper}`),
          3400
        );
      }
    },
    onDeleteSlot: async (slotId: string) => {
      await storage.deleteSlot(slotId);
      await refreshSavesDialog();
    },
    onExportReplay: () => {
      void exportCurrentReplay();
    },
    onPublishReplay: (source: 'current' | string, title: string, scope: 'endgame' | 'saves') =>
      publishReplayToServer(source, title, scope),
    onImportReplay: async (file: File) => {
      try {
        const replayData = await replayManager.importReplayData(file);
        const bytes = await replayManager.exportReplayBytes(replayData);
        const mapId = replayData.header?.mapId || 'skirmish';
        const saveRes = await storage.saveReplay(
          `import-${mapId}-${Date.now()}`,
          bytes,
          {
            mapName: MAPS[mapId]?.name || mapId,
            totalTicks: replayData.totalTicks || 0,
            commandCount: replayData.commands?.length || 0,
          },
          { transfer: true }
        );
        if (saveRes && !saveRes.ok) {
          hudRef?.showToast?.(
            saveRes.errorCode === 'QuotaExceededError'
              ? t(
                  'uiFront.main.importReplayQuota',
                  undefined,
                  'Storage quota exceeded — playing imported replay without saving to archive'
                )
              : saveRes.error ||
                  t('uiFront.main.importReplayArchiveFailed', undefined, 'Imported replay could not be archived'),
            3200
          );
        }
        startReplayPlayback(replayData);
      } catch (err) {
        const detail = getErrMsg(err);
        hudRef?.showToast?.(
          err instanceof VersionMismatchError
            ? err.message
            : t('uiFront.main.invalidReplayFile', { detail }, `Invalid .malfreplay file: ${detail}`),
          3400
        );
      }
    },
    onPlayStoredReplay: async (replayId: string) => {
      try {
        const bytes = await storage.loadReplay(replayId);
        if (!bytes) {
          hudRef?.showToast?.(t('uiFront.main.replayDataNotFound', undefined, 'Replay data not found'), 2400);
          return;
        }
        const replayData = await replayManager.importReplayData(bytes);
        startReplayPlayback(replayData);
      } catch (err) {
        const detail = getErrMsg(err);
        hudRef?.showToast?.(
          err instanceof VersionMismatchError
            ? err.message
            : t('uiFront.main.loadReplayFailed', { detail }, `Failed to load replay: ${detail}`),
          3200
        );
      }
    },
    onDeleteStoredReplay: async (replayId: string) => {
      await storage.deleteReplay(replayId);
      await refreshSavesDialog();
    },
    onReplaySpeedChange: (speed: number) => {
      currentReplaySpeed = speed;
      replayManager.setPlaybackSpeed(speed);
      syncReplayBarUi();
      void refreshSavesDialog();
    },
    onReplay: launchSoloRematch,
    onNextOperation: launchSoloRematch,
    onNewSeedRematch: (rawOpts?: unknown) => {
      if (repeatOrbital(true)) return;
      const opts = (rawOpts && typeof rawOpts === 'object' ? rawOpts : {}) as MatchOpts;
      unlockAudio();
      const online = netSession.isOnline();
      leaveActiveMultiplayerForSolo();
      clearAutosave();
      const rematchOpts = newSeedRematch.take({ ...currentMatchOpts, ...opts });
      dialogs.setSkirmishOptions(rematchOpts);
      if (!online) rememberSkirmishSetup('newSeedRematch', true);
      startSkirmish({ ...rematchOpts, startPaused: false });
    },
    onSwapSidesRematch: launchSoloRematch,
    onContinueEndless: () => {
      if (!sim || sim.gameMode !== 'siege_protocol') return;
      if (netSession.isGuest()) return;
      const continueTick = sim.tick;
      const ok = sim.continueSiegeEndless?.();
      if (!ok) return;
      if (!replayManager.playback) {
        replayManager.resumeRecording();
        replayManager.recordCommand(continueTick, Math.max(0, getLocalTeam()), 'continueSiegeEndless', {});
      }
      lastFinalizedReplay = null;
      lastFinalizedReplayBytes = null;
      netSession.resetReplayDelivery();
      if (currentMatchOpts.siegeConfig) {
        currentMatchOpts = {
          ...currentMatchOpts,
          siegeConfig: { ...currentMatchOpts.siegeConfig, variant: 'endless' },
        };
      }
      if (netSession.isHost()) {
        netSession.broadcastSnapshot(sim as unknown as SimulationLike, { force: true });
      }
      endgameShown = false;
      defeatSequencePending = false;
      matchHistoryRecorded = false;
      endScreenDismissed = false;
      setPaused(false);
      dialogs.hasActiveMatch = true;
      music.setContext({ mode: 'ambient', matchOver: false });
      siegeCueTracker.seedFromSim((getRenderSim() || sim) as unknown as HudSimLike);
      syncWebMcp();
      syncWakeLockWanted();
      const lt = getLocalTeam();
      const fac = sim.teams?.[lt]?.faction || 'ironbloom';
      hudRef?.hudV2?.pushToast?.(
        t('uiFront.main.endlessEngagedTitle', undefined, '✓ ENDLESS ESCALATION ENGAGED'),
        t('uiFront.main.endlessEngagedDetail', undefined, 'Endless wave protocol active.'),
        'success',
        4200
      );
      holoComms.showTransmission({
        cue: 'wave_cleared',
        faction: fac,
        title: t('uiFront.main.endlessHoloTitle', undefined, 'ENDLESS PROTOCOL ACTIVE'),
        subtitle: t(
          'uiFront.main.endlessHoloSubtitle',
          undefined,
          'Holdout threshold surpassed. Endless wave escalation engaged.'
        ),
        severity: 'normal',
        durationMs: 3200,
        captions: settings.captionsEnabled,
      });
      audio.playRadarPing?.('lock', fac);
    },
    onReplayCoach: () => {
      resetFtueState();
      if (
        dialogsRef?.hasActiveMatch &&
        sim &&
        !sim.gameOver &&
        !replayManager.playback &&
        !netSession.isOnline() &&
        getLocalTeam() >= 0
      ) {
        ftueCoach.forceRestart(sim as unknown as FtueSimLike, {
          localTeam: getLocalTeam(),
          factionId: sim.teams?.[getLocalTeam()]?.faction || 'ironbloom',
        });
        hudRef?.showToast?.(t('uiFront.main.coachReactivated', undefined, 'First-Match Coach reactivated'), 2400);
      } else {
        hudRef?.showToast?.(t('uiFront.main.coachReset', undefined, 'First-Match Coach reset for next skirmish'), 2400);
      }
      dialogsRef?.syncFtueUi?.();
    },
    onQuickMatch: async (callsign: string, desiredPlayers: number, initialLobby: unknown) => {
      unlockAudio();
      await runQuickMatch(callsign, desiredPlayers, initialLobby);
    },
    onRefreshOpenLobbies: () => {
      void refreshOpenLobbies();
    },
    onTogglePublicLobby: async () => {
      if (!netSession.isHost()) return;
      const mmState = matchmaker.getState();
      if (mmState.isPublicMode) {
        await matchmaker.closeRoom();
        dialogsRef?.syncMultiplayerState?.(buildUiNetState());
        hudRef?.showToast?.(t('uiFront.main.roomPrivate', undefined, 'Room set to Private (unlisted)'), 2500);
        return;
      }
      const meta = computeMatchmakerLobbyMeta(netSession.getLobbyState());
      if (meta.players >= meta.maxPlayers) {
        hudRef?.showToast?.(
          t('uiFront.main.roomOpenSlotFirst', undefined, 'Open at least one slot before listing publicly'),
          3200
        );
        return;
      }
      try {
        await matchmaker.publishRoom({
          roomCode: netSession.roomCode,
          ...meta,
        });
        dialogsRef?.syncMultiplayerState?.(buildUiNetState());
        hudRef?.showToast?.(
          t(
            'uiFront.main.roomListed',
            { code: netSession.roomCode },
            `Room ${netSession.roomCode} listed in Open Lobbies`
          ),
          2800
        );
      } catch (err) {
        hudRef?.showToast?.(
          getErrMsg(err) || t('uiFront.main.roomPublishFailed', undefined, 'Failed to publish room'),
          3500
        );
      }
    },
    onToggleSpectatorHost: () => {
      if (!netSession.isHost()) return;
      const next = !netSession.isSpectatorHost;
      if (netSession.setSpectatorHost(next)) {
        if (matchmaker.getState().isPublicMode) {
          matchmaker.syncRoom(computeMatchmakerLobbyMeta(netSession.getLobbyState()));
        }
        dialogsRef?.syncMultiplayerState?.(buildUiNetState());
        updateHudNetStatus();
        hudRef?.showToast?.(
          next
            ? t(
                'uiFront.main.observerHostEnabled',
                undefined,
                'Observer Host enabled — Slot 1 opened for a guest or AI (max 6 guests)'
              )
            : t('uiFront.main.observerHostDisabled', undefined, 'Observer Host disabled — Host reclaimed Slot 1'),
          2800
        );
      }
    },
    onHostMultiplayer: async (callsign: string, initialLobby: unknown) => {
      unlockAudio();
      clearStaleJoinTimer();
      await matchmaker.closeRoom();
      try {
        await netSession.host(callsign || 'Commander', (initialLobby as LobbyInitInput | undefined) || {});
        dialogs.syncMultiplayerState?.(buildUiNetState());
        updateHudNetStatus();
      } catch (err) {
        hudRef?.showToast?.(getErrMsg(err) || t('uiFront.main.hostRoomFailed', undefined, 'Failed to host room'), 4000);
        dialogs.syncMultiplayerState?.(buildUiNetState());
      }
    },
    onJoinMultiplayer: async (roomCode: string, callsign: string) => {
      unlockAudio();
      clearStaleJoinTimer();
      await matchmaker.closeRoom();
      try {
        await netSession.join(roomCode, callsign || 'Commander');
        dialogs.syncMultiplayerState?.(buildUiNetState());
        updateHudNetStatus();
      } catch (err) {
        hudRef?.showToast?.(getErrMsg(err) || t('uiFront.main.joinRoomFailed', undefined, 'Failed to join room'), 4000);
        dialogs.syncMultiplayerState?.(buildUiNetState());
      }
    },
    onLeaveMultiplayer: () => {
      clearStaleJoinTimer();
      matchmaker.closeRoom();
      netSession.leave();
      stopHostBackgroundTicker();
      dialogs.syncMultiplayerState?.(buildUiNetState());
      updateHudNetStatus();
      syncWebMcp();
    },
    onMultiplayerLobbyConfigChange: (patch: unknown) => {
      netSession.updateLobbyConfig((patch as LobbyConfigPatch | undefined) || {});
    },
    onMultiplayerHostSlotChange: (slotIndex: number, patch: unknown) => {
      netSession.updateHostSlot(slotIndex, (patch as HostSlotPatch | undefined) || {});
    },
    onMultiplayerMySlotChange: (patch: unknown) => {
      netSession.updateMySlot((patch as MySlotPatch | undefined) || {});
    },
    onMultiplayerChat: (text: string, scope = 'all') => {
      netSession.sendChat(text, scope as ChatScope);
    },
    onMultiplayerLaunch: (matchConfig?: unknown) => {
      unlockAudio();
      clearStaleJoinTimer();
      matchmaker.closeRoom();
      netSession.launchMatch((matchConfig as MatchConfigInput | null | undefined) || null);
    },
    onManualCreateOffer: async (callsign?: string) => {
      unlockAudio();
      try {
        const tok = await netSession.createManualInviteToken({ callsign: callsign || 'Commander' });
        dialogs.setManualOfferToken?.(tok);
        dialogs.syncMultiplayerState?.(buildUiNetState());
        updateHudNetStatus();
        return tok;
      } catch (err) {
        hudRef?.showToast?.(
          getErrMsg(err) || t('uiFront.main.manualInviteFailed', undefined, 'Failed to create manual invite'),
          4000
        );
        return '';
      }
    },
    onManualAcceptOffer: async (offerTok: string, callsign?: string) => {
      unlockAudio();
      try {
        const ans = await netSession.acceptManualOfferToken(offerTok, callsign || 'Commander');
        dialogs.setManualAnswerToken?.(ans);
        dialogs.syncMultiplayerState?.(buildUiNetState());
        updateHudNetStatus();
        return ans;
      } catch (err) {
        hudRef?.showToast?.(
          getErrMsg(err) || t('uiFront.main.manualInviteInvalid', undefined, 'Invalid manual invite token'),
          4000
        );
        return '';
      }
    },
    onManualCompleteAnswer: async (answerTok: string) => {
      try {
        await netSession.completeManualAnswerToken(answerTok);
        dialogs.syncMultiplayerState?.(buildUiNetState());
        updateHudNetStatus();
      } catch (err) {
        hudRef?.showToast?.(
          getErrMsg(err) || t('uiFront.main.manualAnswerFailed', undefined, 'Failed to apply answer token'),
          4000
        );
      }
    },
    onFactionPreview: (faction: string) => {
      unlockAudio();
      music.previewFaction(faction);
      readyLobbyIcons(faction);
    },
    onTutorialFaction: readyLobbyIcons,
    onPauseChange: (paused: boolean) => {
      if (!paused) renderer?.dropIdleIcons();
      if (!netSession.isOnline()) {
        setPaused(paused);
      }
      syncWebMcp();
      syncWakeLockWanted();
      if (!dialogsRef?.isAnyModalOpen?.()) {
        void inputRef?.syncPlatformLocks?.().then(() => syncRtsStatusUi());
      } else {
        syncRtsStatusUi();
      }
    },
    onToggleFullscreen: () => {
      void toggleFullscreen();
    },
    onUiClick: () => audio.playClick(),
    onSettingsChange: (patch: DialogsSettingsState) => applySettings(patch as Partial<MainSettings>),
    onTestSfx: () => {
      unlockAudio();
      audio.playTestPing();
    },
    onNextTrack: nextMusicTrack,
    onCycleSpeed: cycleSpeed,
    onResetSettings: () => applySettings({ ...DEFAULT_SETTINGS, keybinds: { ...DEFAULT_KEYBINDS } }),
    onTechAction: (kind: string, id: string) => {
      if (dialogsRef) dialogsRef._wasPausedBeforeModal = false;
      dialogsRef?.closeAll();
      setPaused(false);
      triggerProductionClick(kind, id);
    },
  });
  dialogsRef = dialogs;
  dialogs.rendererName = () => readRendererName(gl);

  // Wire NetSession lifecycle & sync events
  matchmaker.onStateChange = () => {
    dialogs.syncMultiplayerState?.(buildUiNetState());
  };
  netSession.onLobbyState = (lobbyState: LobbyState | null) => {
    if (netSession.isGuest()) {
      clearStaleJoinTimer();
    } else if (netSession.isHost() && matchmaker.getState().isPublicMode) {
      matchmaker.syncRoom(computeMatchmakerLobbyMeta(lobbyState));
    }
    dialogs.syncMultiplayerState?.(buildUiNetState(lobbyState));
    if (dialogs.skirmishDialog?.open) readyLobbyIcons();
    updateHudNetStatus();
    syncWebMcp();
  };
  netSession.onStatusChange = () => {
    dialogs.syncMultiplayerState?.(buildUiNetState());
    updateHudNetStatus();
    syncWakeLockWanted();
    syncWebMcp();
  };
  netSession.onChat = (msg) => {
    webMcp?.noteChat(msg);
    if (sim && replayManager.isRecording() && msg?.text && msg.scope !== 'system') {
      replayManager.recordChat(sim.tick, msg.senderTeam ?? -1, msg.senderName || 'Commander', msg.text);
    }
    const displayText =
      msg?.scope === 'system'
        ? formatNetSystemChat({
            text: msg.text || '',
            systemEvent: (msg as { systemEvent?: NetSystemChatEvent }).systemEvent,
          })
        : msg.text;
    const displayMsg = displayText !== msg.text ? { ...msg, text: displayText } : msg;
    const lineEl = dialogs.appendMultiplayerChat?.({ ...displayMsg } as MultiplayerChatEntry);
    const hudMsgId = hudRef?.appendChatMessage?.(displayMsg) ?? null;
    const targetLang = getContentLocale();
    if (
      settings.localAiEnabled &&
      msg &&
      msg.scope !== 'system' &&
      msg.text &&
      msg.senderPeerId !== netSession.localPeerId
    ) {
      void localAi.detectAndTranslate(msg.text, targetLang).then((res) => {
        if (res?.translated && res.translated !== msg.text) {
          if (lineEl) {
            dialogs.updateMultiplayerChatTranslation?.(lineEl, {
              translated: res.translated,
              sourceLang: res.sourceLang ?? undefined,
            });
          }
          const targetKey = hudMsgId ?? (msg as { id?: string | number }).id;
          if (targetKey != null) {
            hudRef?.updateMpChatTranslation?.(targetKey, {
              translated: res.translated,
              sourceLang: res.sourceLang ?? undefined,
              targetLang,
              original: msg.text,
            });
          }
        }
      });
    }
  };
  const netRoom = netSession.room as { onReconnectFailed?: (info: { reason: string; roomCode?: string }) => void };
  if (netRoom) {
    const prevReconnectFailed = netRoom.onReconnectFailed;
    netRoom.onReconnectFailed = (info) => {
      prevReconnectFailed?.(info);
      dialogs.openSdpFallbackDrawer?.(info?.reason);
      dialogs.syncMultiplayerState?.(buildUiNetState());
      updateHudNetStatus();
      // info.reason is an internal transport code; the player only needs the way forward.
      hudRef?.showToast?.(
        t('uiFront.main.reconnectFailed', undefined, 'Reconnect failed — manual invite opened'),
        4500
      );
    };
  }
  netSession.onCommand = (teamIndex: number, cmd: string, payload: Record<string, unknown>) => {
    if (sim && netSession.isHost()) {
      if (replayManager.isRecording()) {
        replayManager.recordCommand(sim.tick, teamIndex, cmd, payload);
      }
      // The result answers guests that asked for an acknowledgement (#167); the reason is a read of
      // the sender's own team only.
      if (sim.executeNetCommand?.(teamIndex, cmd, payload)) return true;
      return { ok: false, reason: sim.getNetCommandFailureReason?.(teamIndex, cmd, payload) ?? null };
    }
    return undefined;
  };
  netSession.onSnapshot = (snap: NetSnapshot) => {
    if (sim && netSession.isGuest()) {
      // The wall clock only times out this guest's pending queue entries; the sim never reads it.
      sim.applyNetSnapshot?.(snap, Date.now());
      consumeSelectionSwaps();
      syncDefeatedObserverMode();
    }
  };
  netSession.onMatchEnd = ({ winner, winningTeam, winningAlliance, victoryReason }) => {
    // Fallback only: the final snapshot (sent first, on the same ordered channel) normally ends it.
    if (sim && netSession.isGuest() && !sim.gameOver) {
      sim.gameOver = true;
      sim.winner = winner;
      if (typeof winningTeam === 'number') sim.winningTeam = winningTeam;
      if (typeof winningAlliance === 'number') sim.winningAlliance = winningAlliance;
      if (victoryReason) sim.victoryReason = victoryReason;
    }
  };
  netSession.onPeerDisconnectedInGame = (slotIdx: number, peerName: string) => {
    if (sim && netSession.isHost()) {
      // Recorded as a command so playback hands the same team to the AI on the same tick.
      handOffSlotToAi(sim as unknown as Parameters<typeof handOffSlotToAi>[0], replayManager, slotIdx);
    }
    const name = peerName || t('uiFront.main.playerFallback', { n: slotIdx + 1 }, `Player ${slotIdx + 1}`);
    hudRef?.showToast?.(t('uiFront.main.peerDisconnectedAi', { name }, `${name} disconnected — AI took command`), 4500);
    updateHudNetStatus();
  };
  netSession.onPeerReconnectedInGame = (slotIdx: number, peerName: string) => {
    if (sim && netSession.isHost()) {
      // Recorded as a command so playback restores human control on the same tick.
      handBackSlotToHuman(sim as unknown as Parameters<typeof handBackSlotToHuman>[0], replayManager, slotIdx);
      netSession.broadcastSnapshot(sim as unknown as SimulationLike, { force: true });
    }
    const name = peerName || t('uiFront.main.playerFallback', { n: slotIdx + 1 }, `Player ${slotIdx + 1}`);
    hudRef?.showToast?.(t('uiFront.main.peerReconnected', { name }, `${name} reconnected — back in command`), 4000);
    updateHudNetStatus();
  };
  netSession.onPeerResumedInGame = () => {
    if (sim) netSession.broadcastSnapshot(sim as unknown as SimulationLike, { force: true });
  };
  netSession.onHostDisconnected = (reason?: string, code?: NetKickCode) => {
    const locReason = code ? formatNetKickReason(code, reason) : reason || '';
    hudRef?.showToast?.(
      locReason
        ? t(
            'uiFront.main.hostDisconnectedReason',
            { reason: locReason },
            `Host disconnected (${locReason}) — use Reconnect to rejoin`
          )
        : t('uiFront.main.hostDisconnected', undefined, 'Host disconnected — use Reconnect to rejoin'),
      5500
    );
    updateHudNetStatus();
  };
  netSession.onError = (err: Error | string) => {
    hudRef?.showToast?.(getErrMsg(err) || t('uiFront.main.connectionError', undefined, 'Connection error'), 4000);
  };
  netSession.onMatchStart = ({
    matchConfig,
    mapSeed,
    localTeam,
    isSpectatorHost,
    isReconnect,
    role,
  }: NetMatchStartPayload) => {
    // A room can launch while the loading screen is fading. Don't let boot reopen the
    // lobby, pause the new match and mute the intro after the connection is ready.
    externalMatchStarted = true;
    unlockAudio();
    bootSplash?.skipImmediate();
    clearStaleJoinTimer();
    dialogs._wasPausedBeforeModal = false;
    dialogs.closeAll();
    dialogs.hasActiveMatch = true;
    document.body?.classList?.remove('in-lobby');
    const cfg = (matchConfig || {}) as unknown as MatchOpts;
    const cfgMapId = cfg.mapId || cfg.map || 'rustbasin';
    const resolvedSeed = resolveMapSeed(cfgMapId, mapSeed ?? cfg?.seed, mapSeed ?? cfg?.procedural?.seed ?? cfg?.seed);
    const resolvedNetTeam =
      role === 'host' && (isSpectatorHost || netSession.isSpectatorHost)
        ? -1
        : Number.isInteger(localTeam)
          ? localTeam
          : netSession.getLocalTeam();

    // Seamless in-place resume when reconnecting to the exact same running match: skip rebuilding
    // the map/WebGL scene and let the incoming host keyframe snap the simulation to live state.
    if (
      isReconnect &&
      role === 'guest' &&
      sim &&
      !sim.gameOver &&
      sim.map?.mapId === cfgMapId &&
      sim.map?.seed === resolvedSeed
    ) {
      sim.localTeam = resolvedNetTeam;
      sim.playerTeam = resolvedNetTeam;
      const isLiveObserver = resolvedNetTeam < 0 || defeatedObserverActive || shouldEnterDefeatedObserver(sim);
      hud?.setReadOnly?.(isLiveObserver);
      input?.setReadOnly?.(isLiveObserver);
      syncDefeatedObserverMode();
      setPaused(false);
      hudRef?.showToast?.(t('uiFront.main.reconnectedToMatch', undefined, 'Reconnected to match'), 3200);
      updateHudNetStatus();
      syncWebMcp();
      syncHostBackgroundTicker();
      return;
    }

    startSkirmish({
      ...cfg,
      seed: resolvedSeed,
      localTeam: resolvedNetTeam,
      isNetClient: role === 'guest',
      isMultiplayer: true,
      isReconnect: Boolean(isReconnect),
      startPaused: false,
    });
    setPaused(false);
    updateHudNetStatus();
    syncHostBackgroundTicker();
    if (!introSession.introPlaying && netSession.isOnline()) {
      netSession.notifyIntroReady({ startTick: sim?.tick ?? 0 });
    }
  };
  netSession.onIntroStart = ({ startTick }: NetIntroStartPayload) => {
    // Every peer's clock is held at the same tick, so the start needs no clock write from the wire
    accumulator = 0;
    const wasPlaying = introSession.introPlaying || Boolean(activeIntro);
    introSession.applyNetIntroStart(startTick);
    if (wasPlaying) {
      if (activeIntro) {
        finishMatchIntro(false);
      } else {
        cameraGlide = null;
        document.body?.classList?.remove('intro-active');
        document.body?.classList?.remove('is-match-intro');
        if (introTargetPose) {
          applyIntroTargetPose(introTargetPose);
        }
        (window as unknown as { __MALFUTURE_INTRO__?: { finish?: () => void } }).__MALFUTURE_INTRO__?.finish?.();
      }
    }
  };
  // Host: send the finished match's replay to guests that asked for it. netSession answers each
  // guest once per match and only after `markMatchOver()`; guests drop any other transfer.
  let replayTooLargeWarned = false;
  // Every asking guest gets the replay or a refusal it shows, so none waits for good.
  const sendFinalReplayToPeers = async (peerIds: string[]) => {
    if (!netSession.isHost() || !peerIds.length) return;
    const replay = lastFinalizedReplay;
    let bytes: Uint8Array | null = null;
    if (replay) {
      try {
        bytes = lastFinalizedReplayBytes ?? (await replayManager.exportReplayBytes(replay));
      } catch {
        bytes = null;
      }
      if (replay !== lastFinalizedReplay) bytes = null;
      else if (bytes) lastFinalizedReplayBytes = bytes;
    }
    if (bytes && !replayFitsGuestTransfer(bytes.byteLength) && !replayTooLargeWarned) {
      replayTooLargeWarned = true;
      const sizeMb = (bytes.byteLength / 1048576).toFixed(1);
      hudRef?.showToast?.(
        t(
          'uiFront.main.replayTooLargeHost',
          { sizeMb },
          `Replay is too large to send to guests (${sizeMb} MB). Export or publish it from here.`
        ),
        4200
      );
    }
    const meta = { title: replay?.header?.title || '', mapId: replay?.header?.mapId || '' };
    netSession.answerReplayRequests(peerIds, bytes, meta);
  };
  netSession.onReplayRequest = (peerId: string) => {
    void sendFinalReplayToPeers([peerId]).catch(() => netSession.refuseReplayRequest(peerId, 'unavailable'));
  };
  netSession.onReplayUnavailable = (reason) => {
    hudRef?.showToast?.(
      reason === 'too_large'
        ? t(
            'uiFront.main.replayTooLargeGuest',
            undefined,
            'The match replay is too large to send. Ask the host to publish it.'
          )
        : reason === 'already_sent'
          ? t(
              'uiFront.main.replayAlreadySent',
              undefined,
              'The host already sent the match replay, and it could not be opened here.'
            )
          : t('uiFront.main.replayNoneToSend', undefined, 'The host has no match replay to send.'),
      4200
    );
  };
  // Resolves false when the replay could not be imported, so the guest may ask again.
  netSession.onReplayReceived = async (bytes: Uint8Array, meta: Record<string, unknown>): Promise<boolean> => {
    let replayData: ReplayData;
    try {
      replayData = await replayManager.importReplayData(bytes);
    } catch (err) {
      console.warn('Failed to import replay received from host:', err);
      return false;
    }
    lastFinalizedReplay = replayData;
    lastFinalizedReplayBytes = bytes;
    const mapId = replayData.header?.mapId || (typeof meta?.mapId === 'string' ? meta.mapId : '') || 'skirmish';
    dialogs.enableEndgameReplay(replayData.header?.title || (typeof meta?.title === 'string' ? meta.title : ''));
    const sizeKb = (bytes.byteLength / 1024).toFixed(1);
    hudRef?.showToast?.(
      t('uiFront.main.replayReceived', { sizeKb }, `Match replay received from host (${sizeKb} KB)`),
      2800
    );
    try {
      await storage.saveReplay(`net-${mapId}-${Date.now()}`, bytes, {
        mapName: MAPS[mapId]?.name || mapId,
        totalTicks: replayData.totalTicks || 0,
        commandCount: replayData.commands?.length || 0,
      });
      void refreshSavesDialog();
    } catch (err) {
      // The replay is in hand for this session (export, publish, watch); only the library copy failed.
      console.warn('Failed to store replay received from host:', err);
    }
    return true;
  };

  minimap = new MinimapController(minimapCanvas, {
    onPanCamera: (wx: number, wz: number) => {
      if (sim?.isCinematicLocked?.() || isOpeningCameraHeld()) return;
      cancelCameraGlide();
      camera.jumpTo(wx, wz);
      if (sim?.campaignRuntime) campaignSession?.observeCommand('minimap');
    },
    isAttackMoveMode: () => uiState.mode === 'attackMove',
    onIssueMove: (wx: number, wz: number, queue = false, attackMove = false) => {
      if (!sim || sim.isCinematicLocked?.() || isObserving()) return;
      const localTeam = getLocalTeam();
      const selectedUnits = sim.units.filter(
        (u) => u && u.hp > 0 && u.team === localTeam && uiState.selectedIds.includes(u.id)
      );
      if (selectedUnits.length > 0) {
        const unitIds = selectedUnits.map((u) => u.id);
        const useAttackMove = Boolean(attackMove || uiState.mode === 'attackMove');
        if (!dispatchCommand('move', { unitIds, x: wx, z: wz, attackMove: useAttackMove, queue })) {
          sim.issueMove(unitIds, wx, wz, { attackMove: useAttackMove, queue });
        }
        if (uiState.mode === 'attackMove') {
          uiState.mode = 'normal';
        }
        uiState.orderMarkers.push({
          wx,
          wy: sim.map?.getHeightAtWorld?.(wx, wz) ?? 0.2,
          wz,
          kind: useAttackMove ? 'attack' : queue ? 'patrol' : 'move',
          bornAt: performance.now() * 0.001,
        });
        audio.playClick();
      } else if (uiState.mode === 'attackMove') {
        uiState.mode = 'normal';
      }
    },
  });

  const runPlayerCommand = (cmd: string, payload: Record<string, unknown> = {}): boolean => {
    if (!sim || isObserving()) return false;
    if (dispatchCommand(cmd, payload)) {
      return true;
    }
    return Boolean(sim.executeNetCommand?.(getLocalTeam(), cmd, payload));
  };

  const legendHud = new LegendHud(
    {
      audio,
      select: (id) => hudRef?.cb.onSelectUnit?.(id, true),
      focus: (p) => camera.jumpTo(p.x, p.z),
      dispatch: (payload) => runPlayerCommand('legend', payload),
      toast: (message) => hudRef?.showToast?.(message, 2800),
      pick: (e) => {
        const locked = input.isPointerLocked();
        const hit = input.screenToWorld(
          locked ? input.pointerClientX : e.clientX,
          locked ? input.pointerClientY : e.clientY
        );
        return hit ? { x: hit.wx, z: hit.wz } : null;
      },
    },
    gameCanvas
  );
  hud = new HUDController(overlayCanvas, {
    onUiClick: () => audio.playClick(),
    onReconnect: () => {
      if (netSession.reconnect()) {
        hudRef?.showToast?.(t('uiFront.main.reconnectingToHost', undefined, 'Reconnecting to host…'), 3000);
        updateHudNetStatus();
      }
    },
    onSendChat: (text: string, scope: string) => {
      if (netSession.isOnline()) {
        netSession.sendChat(text, scope as ChatScope);
      } else {
        hud.appendChatMessage({
          senderName: 'Commander',
          senderTeam: getLocalTeam(),
          text,
          scope,
          time: Date.now(),
        });
      }
    },
    onJumpHome: jumpToHomeYard,
    onJumpToAlert: jumpToAlert,
    onJumpToAlertAt: jumpToAlertAt,
    onJumpToHarvester: jumpToHarvester,
    onJumpToSalvager: jumpToSalvager,
    onSelectAllArmy: selectAllArmy,
    onOpenTechTree: openTechTree,
    onOpenSettings: openSettingsModal,
    onActivatePower: activatePower,
    onCallDropBunker: () => {
      if (!sim || replayManager.playback || isObserving()) return;
      uiState.placement.active = false;
      uiState.mode = uiState.mode === 'dropBunker' ? 'normal' : 'dropBunker';
      audio.playClick();
    },
    onCallSkyDrop: () => {
      if (!sim || replayManager.playback || isObserving()) return;
      uiState.placement.active = false;
      uiState.mode = uiState.mode === 'skyDrop' ? 'normal' : 'skyDrop';
      audio.playClick();
    },
    onDropCore: (unitIds: number[]) => {
      if (!sim || replayManager.playback) return;
      runPlayerCommand('dropRelic', { unitIds });
      audio.playClick();
    },
    onEjectGarrison: (strongpointId: number | string) => {
      if (!sim || replayManager.playback) return;
      runPlayerCommand('ungarrison', { strongpointId });
      audio.playClick();
    },
    onHackBridge: (sapperId: number, bridgeId: number) => {
      if (!sim || replayManager.playback || !sapperId) return;
      runPlayerCommand('hackBridge', { unitIds: [sapperId], bridgeId });
      audio.playClick();
    },
    onInfiltrateLab: (sapperId: number, buildingId: number) => {
      if (!sim || replayManager.playback || !sapperId || !buildingId) return;
      runPlayerCommand('attackTarget', { unitIds: [sapperId], targetId: buildingId });
      audio.playClick();
    },
    onJumpToTarget: (pos: { x: number; z: number }) => {
      if (sim?.isCinematicLocked?.()) return;
      if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.z)) return;
      camera.jumpTo?.(pos.x, pos.z);
    },
    onSelectUnit: (unitId: number, focus = false) => {
      if (!sim || !Number.isFinite(unitId)) return;
      const unit = sim.units.find((u) => u && !u.dead && u.hp > 0 && u.id === unitId);
      if (!unit) return;
      if (!isObserving() && unit.team !== getLocalTeam()) return;
      uiState.selectedIds = [unit.id];
      if (focus && !sim.isCinematicLocked?.() && !isOpeningCameraHeld()) {
        cancelCameraGlide();
        camera.jumpTo(unit.x ?? WORLD_SIZE * 0.5, unit.z ?? WORLD_SIZE * 0.5);
      }
    },
    onCycleSpeed: cycleSpeed,
    onTogglePause: () => {
      if (netSession.isOnline()) {
        hud.showToast(
          t('uiFront.main.pauseDisabledMp', undefined, 'Pause disabled during live multiplayer match'),
          2200
        );
        return;
      }
      togglePause();
    },
    onToggleMute: toggleMute,
    onToggleMusic: toggleMusicMute,
    onPrevTrack: prevMusicTrack,
    onNextTrack: nextMusicTrack,
    onMusicVolumeChange: (vol: number) => applySettings({ musicVol: vol }),
    musicCatalog: music.getCatalog(),
    onSelectTrack: (trackId: string) => {
      unlockAudio();
      music.playTrack(trackId, { manual: true });
      audio.playClick();
    },
    onSetMusicManualMode: (manual: boolean) => {
      unlockAudio();
      music.setManualMode(manual);
      audio.playClick();
    },
    onOpenHelp: () =>
      dialogs.openHelp({
        currentlyPaused: uiState.paused,
        factionId: sim?.teams?.[getLocalTeam()]?.faction || currentMatchOpts.playerFaction || 'ironbloom',
      }),
    onOpenMenu: () => {
      const localTeam = getLocalTeam();
      const facId = String(sim?.teams?.[localTeam]?.faction || settings?.playerFaction || '');
      const facFallback = FACTIONS[facId]?.name || FACTIONS[facId]?.shortName || facId;
      const facName = (
        facFallback
          ? getLocalizedFactionName(facId, facFallback)
          : t('uiFront.main.commandFallback', undefined, 'COMMAND')
      ).toUpperCase();
      const mapId = sim?.map?.id || currentMatchOpts.mapId || 'rustbasin';
      const mapName = getLocalizedMapName(mapId, MAPS[mapId]?.name || mapId).toUpperCase();
      const playersCount = sim?.teams?.length || 2;
      const modeName = getLocalizedModeName(sim?.gameMode || 'skirmish').toUpperCase();
      const modeTag =
        sim?.gameMode === 'tactical_gauntlet'
          ? modeName
          : sim?.gameMode === 'superweapon_race'
            ? t(
                'uiFront.main.modeTag.playersMode',
                { players: playersCount, mode: t('uiFront.main.modeTag.doomsdayShort', undefined, 'DOOMSDAY') },
                `${playersCount}P DOOMSDAY`
              )
            : sim?.gameMode === 'nomadic_mcv'
              ? t(
                  'uiFront.main.modeTag.playersMode',
                  { players: playersCount, mode: t('uiFront.main.modeTag.nomadicShort', undefined, 'NOMADIC') },
                  `${playersCount}P NOMADIC`
                )
              : t(
                  'uiFront.main.modeTag.playersMode',
                  { players: playersCount, mode: modeName },
                  `${playersCount}P ${modeName}`
                );
      const isCampaign = Boolean(campaignSession?.isActive());
      const campRoster =
        isCampaign && sim
          ? getCampaignHudRosterView(
              sim as unknown as Parameters<typeof getCampaignHudRosterView>[0],
              getLocalTeam(),
              sim.teams?.[getLocalTeam()]?.faction || 'ironbloom'
            )
          : null;
      dialogs.openCommandMenu({
        currentlyPaused: uiState.paused,
        isOnline: netSession.isOnline(),
        matchTimeSec: sim?.time || 0,
        subtitle: (isCampaign && campaignSession?.getMenuSubtitle()) || `${mapName} · ${modeTag} · ${facName}`,
        // Replay viewers and spectating hosts hold no team to give up.
        canSurrender: !replayManager.playback && observerGate.canSurrender(Boolean(sim?.gameOver)),
        isCampaign,
        hideTechTree: Boolean(campRoster?.restricted && !campRoster.showTechTreeButton),
      });
    },
    onToggleRepairMode: () => {
      uiState.placement.active = false;
      uiState.mode = uiState.mode === 'repair' ? 'normal' : 'repair';
      audio.playClick();
    },
    onToggleSellMode: () => {
      uiState.placement.active = false;
      uiState.mode = uiState.mode === 'sell' ? 'normal' : 'sell';
      audio.playClick();
    },
    onCancelActiveQueue: () => {
      if (!sim) return;
      const localTeam = getLocalTeam();
      if (uiState.placement.active) {
        const placingType = uiState.placement.type;
        uiState.placement.active = false;
        uiState.placement.type = null;
        if (sim.teams?.[localTeam]?.readyBuilding === placingType) {
          if (!dispatchCommand('cancelBuild', { index: 0 })) {
            sim.cancelProduction(localTeam, 'building', 0);
          }
        }
        audio.playClick();
        return;
      }
      if (hud.activeTab === 'research') {
        if (!dispatchCommand('research', { cancel: true, index: 0 })) {
          if (typeof sim.cancelResearch === 'function') {
            if (sim.cancelResearch(localTeam, 0)) audio.playClick();
          } else if (sim.cancelProduction(localTeam, 'research', 0)) {
            audio.playClick();
          }
        } else {
          audio.playClick();
        }
        return;
      }
      const cat = hud.activeTab === 'structures' ? 'building' : hud.activeTab === 'droids' ? 'droid' : 'vehicle';
      if (cat === 'building') {
        const unfinished = (sim.buildings || []).filter(
          (b) =>
            b &&
            !b.dead &&
            b.hp > 0 &&
            b.team === localTeam &&
            b.buildProgress !== undefined &&
            b.buildProgress < 1.0 &&
            uiState.selectedIds.includes(b.id)
        );
        if (unfinished.length > 0) {
          for (const b of unfinished) {
            if (!dispatchCommand('sellBuilding', { buildingId: b.id })) {
              sim.cancelConstruction?.(localTeam, b.id);
            }
          }
          const cancelled = new Set(unfinished.map((b) => b.id));
          uiState.selectedIds = uiState.selectedIds.filter((id) => !cancelled.has(id));
          audio.playClick();
          return;
        }
        if (dispatchCommand('cancelBuild', { index: 0 }) || sim.cancelProduction(localTeam, 'building', 0)) {
          audio.playClick();
        }
      } else if (
        dispatchCommand('cancelTrain', { category: cat, index: 0 }) ||
        sim.cancelProduction(localTeam, cat, 0)
      ) {
        audio.playClick();
      }
    },
    onCancelConstruction: (buildingIds: number[] = []) => {
      if (!sim || !Array.isArray(buildingIds) || buildingIds.length === 0) return;
      const localTeam = getLocalTeam();
      let any = false;
      const cancelled = new Set<number>();
      for (const buildingId of buildingIds) {
        const b = (sim.buildings || []).find(
          (item) =>
            item &&
            !item.dead &&
            item.hp > 0 &&
            item.id === buildingId &&
            item.team === localTeam &&
            item.buildProgress !== undefined &&
            item.buildProgress < 1.0
        );
        if (!b) continue;
        if (!dispatchCommand('sellBuilding', { buildingId })) {
          sim.cancelConstruction?.(localTeam, buildingId);
        }
        cancelled.add(buildingId);
        any = true;
      }
      if (any) {
        uiState.selectedIds = uiState.selectedIds.filter((id) => !cancelled.has(id));
        audio.playClick();
      }
    },
    onProductionClick: (kind: string, type: string, event?: MouseEvent) =>
      triggerProductionClick(kind, type, event ?? null),
    onProductionRightClick: (kind: string, type: string) => {
      if (!sim) return;
      const localTeam = getLocalTeam();
      const team = sim.teams[localTeam];
      if (!team) return;
      if (kind === 'research') {
        const rq = team.queues?.research || team.researchQueue || [];
        for (let i = rq.length - 1; i >= 0; i--) {
          const entry = rq[i] as { type?: string; id?: string } | string;
          const entryType = typeof entry === 'string' ? entry : entry.type || entry.id || entry;
          if (entryType === type) {
            if (!dispatchCommand('research', { cancel: true, index: i })) {
              if (typeof sim.cancelResearch === 'function') sim.cancelResearch(localTeam, i);
              else sim.cancelProduction(localTeam, 'research', i);
            }
            audio.playClick();
            break;
          }
        }
        return;
      }
      const cat = kind === 'building' ? 'building' : UNITS[type]?.category || 'droid';
      if (cat === 'building' && team.readyBuilding === type) {
        uiState.placement.active = false;
        uiState.placement.type = null;
        if (!dispatchCommand('cancelBuild', { index: 0 })) {
          sim.cancelProduction(localTeam, 'building', 0);
        }
        audio.playClick();
        return;
      }
      const q = team.queues[cat] || [];
      for (let i = q.length - 1; i >= 0; i--) {
        if (q[i].type === type) {
          if (cat === 'building') {
            if (!dispatchCommand('cancelBuild', { index: i })) sim.cancelProduction(localTeam, 'building', i);
          } else if (!dispatchCommand('cancelTrain', { category: cat, index: i })) {
            sim.cancelProduction(localTeam, cat, i);
          }
          audio.playClick();
          break;
        }
      }
    },
    onCommandAttackMove: () => {
      uiState.placement.active = false;
      uiState.mode = uiState.mode === 'attackMove' ? 'normal' : 'attackMove';
      audio.playClick();
    },
    onCommandPatrol: () => {
      uiState.placement.active = false;
      uiState.mode = uiState.mode === 'patrol' ? 'normal' : 'patrol';
      audio.playClick();
    },
    onCommandStop: () => {
      if (!sim) return;
      const localTeam = getLocalTeam();
      const ids = sim.units
        .filter((u) => u && u.hp > 0 && u.team === localTeam && uiState.selectedIds.includes(u.id))
        .map((u) => u.id);
      if (ids.length > 0) {
        if (!dispatchCommand('stop', { unitIds: ids })) {
          sim.issueStop(ids);
        }
        audio.playClick();
      }
    },
    onCommandStance: (stance: string) => {
      if (!sim) return;
      const localTeam = getLocalTeam();
      const units = sim.units.filter(
        (u) => u && u.hp > 0 && u.team === localTeam && acceptsStance(u.type) && uiState.selectedIds.includes(u.id)
      );
      if (units.length === 0) return;
      const ids = units.map((u) => u.id);
      if (!dispatchCommand('setStance', { unitIds: ids, stance })) {
        if (typeof sim.setUnitStance === 'function') {
          sim.setUnitStance(ids, stance);
        } else {
          for (const u of units) u.stance = stance;
        }
      }
      audio.playClick();
    },
    onCommandReturnCargo: () => {
      if (!sim) return;
      const localTeam = getLocalTeam();
      const harvIds = sim.units
        .filter(
          (u) => u && u.hp > 0 && u.team === localTeam && u.type === 'harvester' && uiState.selectedIds.includes(u.id)
        )
        .map((u) => u.id);
      if (harvIds.length > 0) {
        if (!dispatchCommand('harvest', { unitIds: harvIds, returnCargo: true })) {
          sim.issueReturnCargo(harvIds);
        }
        audio.playClick();
      }
    },
    onCommandRallyMode: () => {
      uiState.placement.active = false;
      uiState.mode = uiState.mode === 'rally' ? 'normal' : 'rally';
      audio.playClick();
    },
    onCommandPowerToggle: () => {
      if (!sim || replayManager.playback) return;
      const localTeam = getLocalTeam();
      const bIds = sim.buildings
        .filter((b) => b && b.hp > 0 && b.team === localTeam && uiState.selectedIds.includes(b.id))
        .map((b) => b.id);
      if (bIds.length === 0) return;
      for (const bId of bIds) {
        if (!dispatchCommand('repairBuilding', { buildingId: bId, togglePower: true })) {
          if (typeof sim.toggleBuildingPower === 'function') {
            sim.toggleBuildingPower(localTeam, bId);
          } else {
            const b = sim.buildings.find((item) => item.id === bId);
            if (b) b.powerDisabled = !b.powerDisabled;
          }
        }
      }
      if (typeof sim.toggleBuildingPower !== 'function' && !netSession.isGuest()) {
        sim.recalculateEconomy?.();
      }
      audio.playClick();
    },
    onCommandRepair: () => {
      if (!sim || replayManager.playback) return;
      const localTeam = getLocalTeam();
      for (const b of sim.buildings) {
        if (!b || b.hp <= 0 || b.team !== localTeam || !uiState.selectedIds.includes(b.id)) continue;
        if ((b.buildProgress ?? 1) < 1) continue;
        if (!dispatchCommand('repairBuilding', { buildingId: b.id })) {
          sim.repairBuilding(localTeam, b.id);
        }
      }
      audio.playClick();
    },
    onCommandSell: () => {
      if (!sim || replayManager.playback) return;
      const localTeam = getLocalTeam();
      const sold = new Set<number>();
      for (const b of sim.buildings) {
        if (!b || b.hp <= 0 || b.team !== localTeam || !uiState.selectedIds.includes(b.id)) continue;
        if ((b.buildProgress ?? 1) < 1 || b.type === 'yard') continue;
        if (!dispatchCommand('sellBuilding', { buildingId: b.id })) {
          if (typeof sim.sellBuilding === 'function') sim.sellBuilding(localTeam, b.id);
        }
        sold.add(b.id);
      }
      if (sold.size > 0) {
        uiState.selectedIds = uiState.selectedIds.filter((id) => !sold.has(id));
        audio.playUnload?.();
      }
    },
    onPackYard: handlePackYard,
    onDeployMcv: handleDeployMcv,
    onNomadicPackOrJump: triggerNomadicPackOrJump,
    onSurrender: handleSurrender,
    onLensChange: (lens: string) => minimap?.setLens?.(lens),
    onTradeMarket: (action: string, amount: number) => {
      if (!sim || replayManager.playback) return;
      if (runPlayerCommand('tradeMarket', { action, amount }) && shouldPlayHudStrategySfx(Boolean(sim.isNetClient))) {
        audio.playExpansionSfx?.('market_trade', { faction: sim.teams?.[getLocalTeam()]?.faction });
      }
    },
    onActivateDirective: (edictId: string) => {
      if (!sim || replayManager.playback) return;
      if (runPlayerCommand('setDirective', { edictId }) && shouldPlayHudStrategySfx(Boolean(sim.isNetClient))) {
        audio.playExpansionSfx?.('edict_activate', { faction: sim.teams?.[getLocalTeam()]?.faction });
      }
    },
    onChooseDoctrine: (doctrineId: string) => {
      if (!sim || replayManager.playback) return;
      if (runPlayerCommand('chooseDoctrine', { doctrineId }) && shouldPlayHudStrategySfx(Boolean(sim.isNetClient))) {
        audio.playExpansionSfx?.('edict_activate', { faction: sim.teams?.[getLocalTeam()]?.faction });
      }
    },
    onSelectGroup: (num: number) => {
      if (!sim) return;
      inputRef?._recallGroup?.(sim as unknown as InputSimLike, num);
    },
    onSetDiplomacy: (targetTeam: number, stance: string) => {
      if (!sim || replayManager.playback) return;
      runPlayerCommand('setDiplomacy', { targetTeam, stance });
    },
    onPostBounty: (targetTeam: number, amount: number) => {
      if (!sim || replayManager.playback) return;
      runPlayerCommand('postBounty', { targetTeam, amount });
    },
    onSpringSleeper: (ids: number | number[]) => {
      if (!sim || replayManager.playback) return;
      const list = Array.isArray(ids) ? ids : [ids];
      for (const buildingId of list) {
        if (runPlayerCommand('springSleeper', { buildingId }) && shouldPlayHudStrategySfx(Boolean(sim.isNetClient))) {
          const b = sim.buildings.find((item) => item && item.id === buildingId);
          audio.playExpansionSfx?.('sleeper_spring', {
            wx: b?.x,
            wz: b?.z,
            faction: sim.teams?.[getLocalTeam()]?.faction,
          });
        }
      }
    },
    onTriggerLockdown: (buildingId: number) => {
      if (!sim || replayManager.playback) return;
      if (runPlayerCommand('triggerLockdown', { buildingId }) && shouldPlayHudStrategySfx(Boolean(sim.isNetClient))) {
        const b = sim.buildings.find((item) => item && item.id === buildingId);
        audio.playExpansionSfx?.('aegis_shield', { wx: b?.x, wz: b?.z, faction: sim.teams?.[getLocalTeam()]?.faction });
      }
    },
    onAdvanceWonder: (buildingId: number) => {
      if (!sim || replayManager.playback) return;
      if (runPlayerCommand('advanceWonder', { buildingId }) && shouldPlayHudStrategySfx(Boolean(sim.isNetClient))) {
        const b = sim.buildings.find((item) => item && item.id === buildingId);
        audio.playExpansionSfx?.('wonder_stage', { wx: b?.x, wz: b?.z, faction: sim.teams?.[getLocalTeam()]?.faction });
      }
    },
    onSabotageFactory: (sapperId: number, buildingId: number) => {
      if (!sim || replayManager.playback || !sapperId || !buildingId) return;
      runPlayerCommand('sabotageFactory', { unitIds: [sapperId], buildingId });
    },
    onUpgradeYard: (buildingId: number) => {
      if (!sim || buildingId == null) return false;
      const localTeam = getLocalTeam();
      if (dispatchCommand('upgradeYard', { buildingId })) {
        audio.playClick();
        return true;
      }
      const ok = sim.upgradeYard?.(localTeam, buildingId);
      if (ok !== false) audio.playClick();
      return ok;
    },
    onCancelYardUpgrade: (buildingId: number) => {
      if (!sim || buildingId == null) return false;
      const localTeam = getLocalTeam();
      if (dispatchCommand('cancelYardUpgrade', { buildingId })) {
        audio.playClick();
        return true;
      }
      const ok = sim.cancelYardUpgrade?.(localTeam, buildingId);
      if (ok !== false) audio.playClick();
      return ok;
    },
    onUpgradeSilo: (buildingId: number) => {
      if (!sim || buildingId == null) return false;
      const ok = dispatchCommand('upgradeSilo', { buildingId }) || sim.upgradeSilo?.(getLocalTeam(), buildingId);
      if (ok !== false) audio.playClick();
      return ok;
    },
    onCancelSiloUpgrade: (buildingId: number) => {
      if (!sim || buildingId == null) return false;
      const ok =
        dispatchCommand('cancelSiloUpgrade', { buildingId }) || sim.cancelSiloUpgrade?.(getLocalTeam(), buildingId);
      if (ok !== false) audio.playClick();
      return ok;
    },
    onUpgradeFacility: (buildingId: number) => {
      if (!sim || buildingId == null) return false;
      const ok =
        dispatchCommand('upgradeFacility', { buildingId }) || sim.upgradeFacility?.(getLocalTeam(), buildingId);
      if (ok !== false) audio.playClick();
      return ok;
    },
    onCancelFacilityUpgrade: (buildingId: number) => {
      if (!sim || buildingId == null) return false;
      const ok =
        dispatchCommand('cancelFacilityUpgrade', { buildingId }) ||
        sim.cancelFacilityUpgrade?.(getLocalTeam(), buildingId);
      if (ok !== false) audio.playClick();
      return ok;
    },
    onLaunchpadAction: (buildingId: number, action: 'build_rocket' | 'build_sat' | 'launch') => {
      if (!sim || buildingId == null) return false;
      const localTeam = getLocalTeam();
      if (dispatchCommand('launchpadAction', { buildingId, action })) {
        audio.playClick();
        return true;
      }
      const ok = sim.launchpadAction?.(localTeam, buildingId, action);
      if (ok !== false) audio.playClick();
      return ok;
    },
    onDispatchCommand: (cmd: string, payload: Record<string, unknown> = {}) => runPlayerCommand(cmd, payload),
  });
  hudRef = hud;

  const dispatchInputCommand = (cmd: string, payload: Record<string, unknown> = {}): boolean => {
    if (sim?.isCinematicLocked?.()) {
      return true;
    }
    if (cmd === 'move' && !payload.attackMove && !payload.queue && sim) {
      const unitIds = Array.isArray(payload.unitIds) ? (payload.unitIds as number[]) : [];
      const wx = (payload.wx ?? payload.x) as number | undefined;
      const wz = (payload.wz ?? payload.z) as number | undefined;
      if (
        unitIds.length > 0 &&
        typeof wx === 'number' &&
        Number.isFinite(wx) &&
        typeof wz === 'number' &&
        Number.isFinite(wz)
      ) {
        const localTeam = getLocalTeam();
        const salvagerIds: number[] = [];
        const otherIds: number[] = [];
        for (const id of unitIds) {
          const u = sim.units?.find((item) => item && !item.dead && item.hp > 0 && item.id === id);
          if (u && (u.type === 'salvager' || UNITS[u.type]?.isSalvager)) {
            salvagerIds.push(id);
          } else {
            otherIds.push(id);
          }
        }
        if (salvagerIds.length > 0) {
          const scrapField = (sim.scrapFields || []).find(
            (sf) => sf && (sf.amount ?? 0) > 0 && Math.hypot(sf.x - wx, sf.z - wz) <= (sf.radius || 2.8) + 1.5
          );
          const activeSim = sim;
          const dispatchSalvageOrder = (salvagePayload: Record<string, unknown>, fallbackDirect: () => void) => {
            if (!dispatchCommand('salvage', salvagePayload)) {
              if (typeof activeSim.executeNetCommand === 'function') {
                activeSim.executeNetCommand(localTeam, 'salvage', salvagePayload);
              } else {
                fallbackDirect();
              }
            }
            if (otherIds.length > 0 && !dispatchCommand('move', { ...payload, unitIds: otherIds })) {
              activeSim.issueMove?.(otherIds, wx, wz, { attackMove: false, queue: false });
            }
            return true;
          };

          if (scrapField) {
            return dispatchSalvageOrder(
              {
                unitIds: salvagerIds,
                scrapFieldId: scrapField.id,
                x: scrapField.x,
                z: scrapField.z,
              },
              () => {
                activeSim.issueSalvage?.(salvagerIds, scrapField.id);
              }
            );
          }

          const dropBuilding = (sim.buildings || []).find(
            (b) =>
              b &&
              !b.dead &&
              b.hp > 0 &&
              b.team === localTeam &&
              (b.type === 'smelter' || b.type === 'yard') &&
              Math.hypot(b.x - wx, b.z - wz) <= Math.max(b.w || 3, b.h || 3) * TILE_SIZE * 0.65
          );
          if (dropBuilding) {
            return dispatchSalvageOrder(
              { unitIds: salvagerIds, returnCargo: true, buildingId: dropBuilding.id },
              () => {
                activeSim.issueReturnScrap?.(salvagerIds, dropBuilding.id);
              }
            );
          }
        }
      }
    }
    return dispatchCommand(cmd, payload);
  };

  const handleVoiceCommand = (cmd: VoiceCommandResult | null | undefined): boolean => {
    if (!cmd) return false;
    const localTeam = getLocalTeam();
    const localFaction = sim?.teams?.[localTeam]?.faction || 'ironbloom';
    if (isObserving() && !isVoiceActionAllowedWhileObserving(cmd.action)) {
      voiceOrNotice('voice_cmd_denied', localFaction);
      return false;
    }
    let ok = true;
    switch (cmd.action) {
      case 'selectAllArmy':
        selectAllArmy();
        break;
      case 'findIdleHarvester':
        if (sim && inputRef?.cycleIdleWorker) inputRef.cycleIdleWorker(sim as unknown as InputSimLike);
        else jumpToHarvester();
        break;
      case 'findIdleCombat':
        if (sim && inputRef?.cycleIdleCombatUnit) inputRef.cycleIdleCombatUnit(sim as unknown as InputSimLike);
        else selectAllArmy();
        break;
      case 'selectGroup':
        if (sim && typeof cmd.params?.group === 'number') {
          inputRef?._recallGroup?.(sim as unknown as InputSimLike, cmd.params.group);
        } else {
          ok = false;
        }
        break;
      case 'cameraHome':
        jumpToHomeYard();
        break;
      case 'cameraAlert':
        jumpToAlert();
        break;
      case 'cameraBookmark':
        if (typeof cmd.params?.slot === 'number') inputRef?.jumpToCameraBookmark?.(cmd.params.slot);
        else ok = false;
        break;
      case 'attackMove':
        uiState.placement.active = false;
        uiState.mode = 'attackMove';
        break;
      case 'stop':
      case 'retreat': {
        if (!sim) {
          ok = false;
          break;
        }
        const ids = sim.units
          .filter((u) => u && u.hp > 0 && u.team === localTeam && uiState.selectedIds.includes(u.id))
          .map((u) => u.id);
        if (ids.length === 0) {
          ok = false;
          break;
        }
        if (cmd.action === 'stop') {
          if (!dispatchCommand('stop', { unitIds: ids })) sim.issueStop?.(ids);
        } else {
          const yard = sim.buildings.find((b) => b && !b.dead && b.hp > 0 && b.team === localTeam && b.type === 'yard');
          const sp = sim.map?.spawns?.[localTeam] || sim.map?.spawns?.[0];
          const rx = yard ? yard.x : sp ? (sp.tx + 0.5) * TILE_SIZE : WORLD_SIZE * 0.2;
          const rz = yard ? yard.z : sp ? (sp.tz + 0.5) * TILE_SIZE : WORLD_SIZE * 0.8;
          if (!dispatchCommand('move', { unitIds: ids, x: rx, z: rz, attackMove: false, queue: false })) {
            sim.issueMove?.(ids, rx, rz, { attackMove: false, queue: false });
          }
        }
        break;
      }
      case 'packOrDeploy':
        ok = Boolean(handlePackYard() || handleDeployMcv());
        break;
      case 'build': {
        const buildingType = (cmd.params?.buildingType ?? cmd.params?.type) as string | undefined;
        if (typeof buildingType === 'string' && buildingType) {
          triggerProductionClick('building', buildingType);
        } else {
          ok = false;
        }
        break;
      }
      case 'upgradeYard': {
        const yard = sim?.buildings?.find((b) => b && !b.dead && b.hp > 0 && b.team === localTeam && b.type === 'yard');
        if (yard) {
          if (!dispatchCommand('upgradeYard', { buildingId: yard.id })) {
            sim?.upgradeYard?.(localTeam, yard.id);
          }
        } else {
          ok = false;
        }
        break;
      }
      case 'cancelBuild':
        if (sim) {
          if (!dispatchCommand('cancelBuild', { index: 0 })) sim.cancelProduction?.(localTeam, 'building', 0);
        } else {
          ok = false;
        }
        break;
      case 'train': {
        const count = Math.max(1, Math.min(5, Number(cmd.params?.count) || 1));
        const unitType = (cmd.params?.unitType ?? cmd.params?.type) as string | undefined;
        if (typeof unitType === 'string' && unitType) {
          for (let i = 0; i < count; i++) triggerProductionClick('unit', unitType);
        } else {
          ok = false;
        }
        break;
      }
      case 'power': {
        const powerType = (cmd.params?.powerType ?? cmd.params?.powerId) as string | undefined;
        if (typeof powerType === 'string' && powerType) activatePower(powerType);
        else ok = false;
        break;
      }
      case 'pause':
        if (!netSession.isOnline()) setPaused(true);
        else ok = false;
        break;
      case 'resume':
        if (!netSession.isOnline()) setPaused(false);
        else ok = false;
        break;
      case 'toggleMute':
        toggleMute();
        break;
      case 'toggleMusic':
        toggleMusicMute();
        break;
      case 'nextTrack':
        nextMusicTrack();
        break;
      default:
        ok = false;
        break;
    }
    if (ok) {
      if (!sim?.gameOver) audio.playAnnouncement?.('voice_cmd_ack', localFaction);
      const label = cmd.canonicalLabel || cmd.action;
      hudRef?.showToast?.(t('uiFront.main.voiceAck', { label }, `VOICE: ${label}`), 1800);
    } else if (!sim?.gameOver) {
      voiceOrNotice('voice_cmd_denied', localFaction);
    }
    return ok;
  };

  voiceCommander = new VoiceCommander({
    enabled: settings.voiceCmdEnabled,
    audio,
    onCommand: handleVoiceCommand,
    onInterim: (transcript: string) => {
      if (transcript) {
        hudRef?.showToast?.(t('uiFront.main.voiceInterim', { transcript }, `MIC: "${transcript}"`), 1200);
      }
    },
    onError: (errInfo: { code: string; message: string }) => {
      const detail = errInfo?.message || errInfo?.code || t('uiFront.main.voiceUnavailable', undefined, 'unavailable');
      hudRef?.showToast?.(t('uiFront.main.voiceError', { detail }, `Voice error: ${detail}`), 2400);
    },
    onUnrecognized: (transcript: string) => {
      const localFaction = sim?.teams?.[getLocalTeam()]?.faction || 'ironbloom';
      if (!sim?.gameOver) {
        if (transcript) audio.playAnnouncement('voice_cmd_denied', localFaction);
        else voiceOrNotice('voice_cmd_denied', localFaction);
      }
      if (transcript) {
        hudRef?.showToast?.(
          t('uiFront.main.voiceUnrecognized', { transcript }, `Voice unrecognized: "${transcript}"`),
          1800
        );
      }
    },
    onStatusChange: () => syncVoiceBtnUi(),
  });

  if (btnVoicePtt) {
    btnVoicePtt.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      unlockAudio();
      if (!settings.voiceCmdEnabled) {
        applySettings({ voiceCmdEnabled: true });
      }
      audio.setInputDucking?.(true);
      voiceCommander?.setPushToTalk(true);
      syncVoiceBtnUi();
    });
    const endPtt = () => {
      voiceCommander?.setPushToTalk(false);
      audio.setInputDucking?.(false);
      syncVoiceBtnUi();
    };
    btnVoicePtt.addEventListener('pointerup', endPtt);
    btnVoicePtt.addEventListener('pointercancel', endPtt);
    btnVoicePtt.addEventListener('pointerleave', () => {
      if (voiceCommander?.isListening()) {
        voiceCommander.setPushToTalk(false);
        audio.setInputDucking?.(false);
        syncVoiceBtnUi();
      }
    });
  }
  window.addEventListener(
    'keydown',
    (e) => {
      const voicePttCode = normalizeKeybindMap(settings.keybinds).voicePtt;
      if (!settings.voiceCmdEnabled || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.code !== voicePttCode) return;
      if (dialogs.isAnyModalOpen()) return;
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      e.preventDefault();
      e.stopPropagation();
      if (e.repeat) return;
      unlockAudio();
      audio.setInputDucking?.(true);
      voiceCommander?.setPushToTalk(true);
      syncVoiceBtnUi();
    },
    true
  );
  window.addEventListener(
    'keyup',
    (e) => {
      const voicePttCode = normalizeKeybindMap(settings.keybinds).voicePtt;
      if (e.code !== voicePttCode || !settings.voiceCmdEnabled) return;
      if (!dialogs.isAnyModalOpen()) {
        const tag = document.activeElement?.tagName;
        if (tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT') {
          e.preventDefault();
          e.stopPropagation();
        }
      }
      voiceCommander?.setPushToTalk(false);
      audio.setInputDucking?.(false);
      syncVoiceBtnUi();
    },
    true
  );

  // Dialogs own their own dismissal. Non-interactive scenes still offer
  // the same command surface as the front end and battlefield.
  window.addEventListener(
    'keydown',
    (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || e.repeat || dialogs.isAnyModalOpen()) return;
      const onBootSplash = Boolean(document.body?.classList?.contains('is-booting'));
      const onLobby = Boolean(document.body?.classList?.contains('in-lobby'));
      const onLockedIntro = isMatchIntroInputLocked() || Boolean(sim?.isCinematicLocked?.());
      const onBriefing = Boolean(observerHud?.briefingEl && !observerHud.briefingEl.hidden);
      if (onBootSplash || onLobby || onLockedIntro || onBriefing) {
        e.preventDefault();
        e.stopPropagation();
        dialogs.openCommandMenu({ menuOnly: true });
      }
    },
    true
  );

  // While the intro owns the screen every key, click and wheel turn is stopped in the capture phase, so it
  // never pauses the match, presses a hidden HUD button or zooms the camera (#107). None of them ends the
  // intro: the opening always plays to the base (#152).
  installMatchIntroInputGuard(window, {
    isSwallowing: () => !dialogs.isAnyModalOpen() && isMatchIntroInputLocked(),
  });

  const interruptGlideOnUserInput = (ev?: Event) => {
    if (dialogs.isAnyModalOpen()) return;
    // The opening move is never cut short by input (#152)
    if (activeIntro || introSession.introPlaying) return;
    if (sim?.isCinematicLocked?.()) return;
    if (cameraGlide || cameraTourPath) {
      cancelCameraGlide();
    }
    if (observerAutoDirector && ev) {
      const targetEl = ev.target instanceof Element ? ev.target : null;
      if (targetEl && targetEl.closest('#observer-hud-root')) return;
      if (ev instanceof KeyboardEvent) {
        if (!['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(ev.code)) {
          return;
        }
      }
      observerAutoDirector = false;
      observerHud?.setAutoDirector(false);
    }
  };
  window.addEventListener('pointerdown', interruptGlideOnUserInput, { capture: true, passive: true });
  window.addEventListener('mousedown', interruptGlideOnUserInput, { capture: true, passive: true });
  window.addEventListener('wheel', interruptGlideOnUserInput, { capture: true, passive: true });
  window.addEventListener('keydown', interruptGlideOnUserInput, { capture: true, passive: true });

  window.addEventListener('keydown', (e) => {
    if (!observerHud?.active || dialogs.isAnyModalOpen()) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (e.code === 'Digit1') {
      observerHud.setCasterTab('economy');
      e.preventDefault();
      e.stopImmediatePropagation();
    } else if (e.code === 'Digit2') {
      observerHud.setCasterTab('production');
      e.preventDefault();
      e.stopImmediatePropagation();
    } else if (e.code === 'Digit3') {
      observerHud.setCasterTab('army');
      e.preventDefault();
      e.stopImmediatePropagation();
    } else if (e.code === 'Digit4') {
      observerHud.setCasterTab('graphs');
      e.preventDefault();
      e.stopImmediatePropagation();
    } else if (e.code === 'KeyH') {
      observerHud.toggleCasterVisible();
      e.preventDefault();
      e.stopImmediatePropagation();
    } else if ((e.code === 'BracketLeft' || (e.code === 'ArrowLeft' && e.shiftKey)) && replayManager.playback) {
      const pb = replayManager.playback;
      const step = e.code === 'BracketLeft' && e.shiftKey ? 1200 : 200;
      const baseTick = pb.seeking && pb.seekTargetTick >= 0 ? pb.seekTargetTick : pb.currentTick;
      const targetTick = Math.max(0, baseTick - step);
      observerHud.cb.onSeekTick?.(targetTick);
      e.preventDefault();
      e.stopImmediatePropagation();
    } else if ((e.code === 'BracketRight' || (e.code === 'ArrowRight' && e.shiftKey)) && replayManager.playback) {
      const pb = replayManager.playback;
      const step = e.code === 'BracketRight' && e.shiftKey ? 1200 : 200;
      const baseTick = pb.seeking && pb.seekTargetTick >= 0 ? pb.seekTargetTick : pb.currentTick;
      const targetTick = Math.min(pb.totalTicks, baseTick + step);
      observerHud.cb.onSeekTick?.(targetTick);
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  });

  const isNonGameplayScreen = (): boolean => {
    if (observerHud?.briefingEl && !observerHud.briefingEl.hidden) return true;
    if (dialogsRef?.endgameDialog?.open) return true;
    if (replayManager.playback) return false;
    if (!dialogsRef?.hasActiveMatch) return true;
    if (dialogsRef?.skirmishDialog?.open && dialogsRef?.btnResumeSkirmish?.hidden !== false) return true;
    return false;
  };

  const getActiveModalHost = (): HTMLElement | null => {
    const candidates = [
      dialogsRef?.endgameDialog,
      dialogsRef?.settingsDialog,
      dialogsRef?.savesDialog,
      dialogsRef?.helpDialog,
      dialogsRef?.skirmishDialog,
    ];
    for (const dlg of candidates) {
      if (dlg?.open) return dlg;
    }
    return null;
  };

  const getHomeState = (): HomeSetupState => {
    const opts = dialogs.getSkirmishOptions() as MatchOpts;
    const lobbyMode: 'solo' | 'multiplayer' =
      netSession.isOnline() || dialogs._lobbyMode === 'multiplayer' ? 'multiplayer' : 'solo';
    const players =
      Number(opts.procedural?.enabled ? opts.procedural?.players : Array.isArray(opts.slots) ? opts.slots.length : 2) ||
      2;
    return {
      lobbyMode,
      skirmishOpen: Boolean(dialogs.skirmishDialog?.open),
      hasActiveMatch: Boolean(dialogs.hasActiveMatch),
      gameMode: opts.gameMode || 'skirmish',
      mapId: String(opts.mapId || 'rustbasin'),
      playerFaction: String(opts.playerFaction || opts.faction || 'ironbloom'),
      aiFaction: String(opts.aiFaction || 'glassbone'),
      difficulty: String(opts.difficulty || 'normal'),
      players,
      startingCredits: Number(opts.startingCredits) || 5000,
      seed: opts.procedural?.seed,
      openLobbies: [...cachedOpenLobbies],
    };
  };

  const configureHomeSkirmish = (patch: HomeSkirmishPatch): HomeSetupState => {
    const current = dialogs.getSkirmishOptions() as MatchOpts;
    const next: Record<string, unknown> = {};
    if (patch.gameMode !== undefined) {
      next.gameMode = patch.gameMode;
    } else if (current.gameMode) {
      next.gameMode = current.gameMode;
      if (current.siegeConfig) next.siegeConfig = current.siegeConfig;
      if (current.monolithSiegeConfig) next.monolithSiegeConfig = current.monolithSiegeConfig;
      if (current.superweaponConfig) next.superweaponConfig = current.superweaponConfig;
      if (current.nomadicConfig) next.nomadicConfig = current.nomadicConfig;
      if (current.gauntletConfig) next.gauntletConfig = current.gauntletConfig;
    }
    if (patch.mapId !== undefined) next.mapId = patch.mapId;
    if (patch.faction !== undefined) next.playerFaction = patch.faction;
    if (patch.aiFaction !== undefined) next.aiFaction = patch.aiFaction;
    if (patch.difficulty !== undefined) next.difficulty = patch.difficulty;
    if (patch.startingCredits !== undefined) next.startingCredits = patch.startingCredits;
    if (patch.players !== undefined || patch.seed !== undefined) {
      next.procedural = {
        ...(patch.players !== undefined ? { players: patch.players } : {}),
        ...(patch.seed !== undefined ? { seed: patch.seed } : {}),
      };
    }
    dialogs.setSkirmishOptions(next);
    return getHomeState();
  };

  const homeActions: HomeToolActions = {
    getHomeState,
    configureSkirmish: configureHomeSkirmish,
    startSkirmish: async (patch?: HomeSkirmishPatch) => {
      if (patch) {
        configureHomeSkirmish(patch);
      }
      const opts = dialogs.getSkirmishOptions();
      dialogs._wasPausedBeforeModal = false;
      dialogs.closeAll();
      dialogs.hasActiveMatch = true;
      dialogs.lobbyStage?.lower?.();
      handleDeployMatch(opts);
      syncWebMcp();
      updateNotice?.syncVisibility();
      return { ok: true, launched: getHomeState() };
    },
    joinMultiplayerLobby: async ({ action, roomCode, callsign }) => {
      unlockAudio();
      clearStaleJoinTimer();
      await matchmaker.closeRoom();
      try {
        const cleanCallsign = callsign || 'Commander';
        if (action === 'host') {
          await netSession.host(cleanCallsign, {});
        } else if (action === 'join') {
          const code =
            normalizeRoomCode(roomCode) ||
            String(roomCode || '')
              .trim()
              .toUpperCase();
          if (!code) {
            return { ok: false, error: 'A valid roomCode is required to join a multiplayer lobby' };
          }
          dialogs.openMultiplayerJoin?.(code);
          await netSession.join(code, cleanCallsign);
        } else {
          return { ok: false, error: `Unknown lobby action "${String(action)}"` };
        }
        dialogs.syncMultiplayerState?.(buildUiNetState());
        updateHudNetStatus();
        syncWebMcp();
        return {
          ok: true,
          role: netSession.role,
          roomCode: netSession.roomCode || roomCode,
          state: buildLobbyStatus(netSession),
        };
      } catch (err) {
        dialogs.syncMultiplayerState?.(buildUiNetState());
        updateHudNetStatus();
        return { ok: false, error: getErrMsg(err) || 'Failed to enter multiplayer lobby' };
      }
    },
    refreshOpenLobbies: async () => {
      await refreshOpenLobbies();
      return [...cachedOpenLobbies];
    },
  };

  const waitForUnifiedPhase = (
    targets: readonly string[],
    timeoutMs: number | undefined,
    defaultTimeoutMs: number
  ): Promise<{ ok: boolean; phase: WebMcpUnifiedPhase; timedOut?: boolean }> => {
    const current = webMcp ? webMcp.getUnifiedPhase() : 'home';
    if (targets.includes(current)) {
      return Promise.resolve({ ok: true, phase: current });
    }
    return new Promise((resolve) => {
      let done = false;
      let timer: ReturnType<typeof setTimeout> | null = null;
      const check = () => {
        if (done) return;
        const p = webMcp ? webMcp.getUnifiedPhase() : 'home';
        if (targets.includes(p)) {
          done = true;
          phaseWaiters.delete(check);
          if (timer !== null) clearTimeout(timer);
          resolve({ ok: true, phase: p });
        }
      };
      timer = setTimeout(
        () => {
          if (done) return;
          done = true;
          phaseWaiters.delete(check);
          resolve({ ok: false, phase: webMcp ? webMcp.getUnifiedPhase() : 'home', timedOut: true });
        },
        Math.max(50, Number(timeoutMs) || defaultTimeoutMs)
      );
      phaseWaiters.add(check);
    });
  };

  const webMcpOptions: WebMcpBridgeOptions = {
    getSim: () => sim as unknown as WebMcpSimLike | null,
    getLocalTeam,
    hostAllowsAgents,
    dispatchCommand: (cmd, payload, opts) => {
      frameHold.wake();
      if (isObserving()) {
        return { ok: false, error: 'Observer mode: commands are disabled' };
      }
      if (!settings.webmcpEnabled || !agentOrdersAllowed(netSession.isOnline(), hostAllowsAgents()))
        return { ok: false, error: 'Agent commands disabled for this match' };
      if (netSession.isGuest()) {
        // Resolves with the host's answer: applied, rejected (with a reason), held, or sent (no answer).
        return netSession
          .sendCommandAwaitAck(cmd, payload, opts?.requestId ? { requestId: opts.requestId } : undefined)
          .then(ackToDispatchResult);
      }
      if (netSession.isHost() && netSession.isIntroHoldActive()) {
        // Like the HUD: the host's orders wait for the agreed intro start with its guests' (#108)
        netSession.sendCommand(cmd, payload);
        return { ok: true, remote: false, status: 'held', ...(opts?.requestId ? { requestId: opts.requestId } : {}) };
      }
      if (!sim || typeof sim.executeNetCommand !== 'function') {
        return { ok: false, error: 'No active match simulation' };
      }
      const localTeam = getLocalTeam();
      const ok = Boolean(sim.executeNetCommand(localTeam, cmd, payload));
      if (ok && replayManager.isRecording() && !sim.gameOver) {
        replayManager.recordCommand(sim.tick, localTeam, cmd, payload);
      }
      const failure = ok ? null : sim.getNetCommandFailureReason?.(localTeam, cmd, payload);
      return ok
        ? { ok: true, remote: false, status: 'applied', ...(opts?.requestId ? { requestId: opts.requestId } : {}) }
        : {
            ok: false,
            remote: false,
            status: 'rejected',
            ...(opts?.requestId ? { requestId: opts.requestId } : {}),
            ...(failure
              ? { reason: failure.code, have: failure.have, need: failure.need, missing: failure.missing }
              : {}),
            error: `Command "${cmd}" failed simulation validation`,
          };
    },
    getCommandStatus: (idOrReqId) => netSession.getCommandStatus(idOrReqId),
    reconnectSession: () => {
      const started = netSession.reconnect();
      if (started) {
        updateHudNetStatus();
        notifyPhaseWaiters();
      }
      return started;
    },
    setCallsign: (callsign) => {
      const clean = dialogs.setCallsign(callsign);
      if (netSession.isOnline()) {
        netSession.updateMySlot({ name: clean });
      }
      dialogs.syncMultiplayerState?.(buildUiNetState());
      return { ok: true, callsign: clean };
    },
    setClientSettings: (patch) => {
      applySettings({ ...patch });
      return {
        ok: true,
        settings: {
          quality: settings.quality,
          sfxMuted: settings.sfxMuted,
          musicMuted: settings.musicMuted,
        },
      };
    },
    setCameraFocus: (x, z) => {
      if (sim?.isCinematicLocked?.() || isOpeningCameraHeld()) return;
      cameraTourPath = null;
      camera.jumpTo(x, z);
    },
    getCameraPose: () => ({
      x: camera.targetX,
      z: camera.targetZ,
      height: camera.height,
      pitchDeg: CAMERA_DEFAULTS.pitchDeg,
    }),
    playCameraPath: (path) => {
      // The locked opening glide is not cut short by a tour either
      if (sim?.isCinematicLocked?.() || isOpeningCameraHeld()) return false;
      cameraGlide = null;
      cameraTourPath = { path, elapsed: 0 };
      return true;
    },
    setPaused: (p) => {
      setPaused(p);
    },
    isPaused: () => uiState.paused,
    isOnline: () => netSession.isOnline(),
    isReplay: () => Boolean(replayManager.playback),
    isObserving,
    onAction: ({ summary, cmd }) => {
      const label = summary || cmd;
      hudRef?.showToast?.(t('uiFront.main.copilotAction', { label }, `CO-PILOT ACTION: ${label}`), 2200);
    },
    getSessionInfo: getWebMcpSessionInfo,
    sendChat: (text, scope) => netSession.sendChat(text, scope),
    getLobbyStatus: () => buildLobbyStatus(netSession),
    setReady: (ready) => netSession.updateMySlot({ ready }),
    waitForPhase: (targets, timeoutMs) => waitForUnifiedPhase(targets, timeoutMs, 15_000),
    homeActions,
  };
  let loadingAgent: Promise<void> | undefined;
  requestAgent = async (explicit) => {
    if (webMcp || !loadAgentFor(settings.webmcpEnabled, explicit, navigator.modelContext, document.modelContext))
      return;
    loadingAgent ??= bootSplash.offered
      .then(async () => {
        if (!settings.webmcpEnabled) return;
        const { WebMcpBridge } = await keepTrying(() => import('./net/webmcp.js'));
        if (!settings.webmcpEnabled) return;
        webMcp = new WebMcpBridge({ ...webMcpOptions, enabled: true });
        syncWebMcp();
      })
      .finally(() => {
        loadingAgent = undefined;
      });
    await loadingAgent;
  };
  void requestAgent(new URLSearchParams(location.search).get('agent') === '1');
  updateNotice = new UpdateNoticeController({ isNonGameplayScreen, getActiveModalHost });
  syncWebMcp();
  updateNotice.start();

  input = new InputController(gameCanvas, {
    camera: camera as unknown as InputCameraLike,
    getSim: () => sim as unknown as InputSimLike | null,
    uiState,
    audio: audio as unknown as InputAudioLike,
    nativeRtsControls: settings.nativeRtsControls,
    edgeScrollEnabled: settings.edgeScroll,
    onCursorChange: updateVirtualCursorEl,
    onLockChange: syncRtsStatusUi,
    dispatchCommand: dispatchInputCommand,
    onPackOrDeploy: handlePackOrDeploy,
    onUiNotify: (msg: string) => hud.showToast?.(msg, 2600),
    isModalOpen: () =>
      dialogs.isAnyModalOpen() ||
      Boolean(campaignSession?.isOverlayBlockingInput()) ||
      Boolean(
        typeof document !== 'undefined' &&
        (document.body?.classList?.contains('is-booting') || document.body?.classList?.contains('in-lobby'))
      ),
    isInputLocked: () => Boolean(sim?.isCinematicLocked?.() || isMatchIntroInputLocked() || introSession.cameraLocked),
    onToggleChat: () => {
      if (netSession.isOnline()) hud.toggleChatInput();
    },
    onTogglePause: () => {
      if (!netSession.isOnline()) togglePause();
    },
    onToggleMute: toggleMute,
    onToggleMusic: toggleMusicMute,
    onOpenMenu: () => document.getElementById('btn-menu')?.click(),
    onOpenHelp: () =>
      dialogs.openHelp({
        currentlyPaused: uiState.paused,
        factionId: sim?.teams?.[getLocalTeam()]?.faction || currentMatchOpts.playerFaction || 'ironbloom',
      }),
    onOpenTechTree: openTechTree,
    onOpenSettings: openSettingsModal,
    onJumpToAlert: jumpToAlert,
    onJumpToHarvester: jumpToHarvester,
    onJumpToSalvager: jumpToSalvager,
    onSelectAllArmy: selectAllArmy,
    onActivatePower: activatePower,
    onTriggerInspectorAction: (actionId: string) => Boolean(hudRef?.triggerInspectorAction?.(actionId)),
    onModeChange: () => {},
  });
  inputRef = input;
  const hudChatInput =
    hud._chatInput || document.getElementById('hud-mp-chat-input') || document.getElementById('hud-chat-input');
  if (hudChatInput) {
    hudChatInput.addEventListener('focus', () => {
      inputRef?.releaseLocks?.();
    });
    hudChatInput.addEventListener('blur', () => {
      void inputRef?.syncPlatformLocks?.();
    });
  }
  applySettings();

  // Resize WebGL canvas cleanly based on Graphics Quality DPR + temporary PerfGovernor relief cap
  const syncCanvasSize = (force = false) => {
    const wRaw = cachedCanvasCssW > 1 ? cachedCanvasCssW : gameCanvas.clientWidth;
    const hRaw = cachedCanvasCssH > 1 ? cachedCanvasCssH : gameCanvas.clientHeight;
    if (wRaw < 2 || hRaw < 2) return;
    const baseDpr = window.devicePixelRatio || 1;
    const baseQualityDpr =
      settings.quality === 'low'
        ? 0.75
        : settings.quality === 'medium'
          ? Math.min(baseDpr, 1.0)
          : Math.min(baseDpr, 2.0);
    const effectiveDpr = renderer?.getEffectiveDprCap?.(baseQualityDpr);
    const dpr =
      typeof effectiveDpr === 'number' && Number.isFinite(effectiveDpr) ? Math.max(0.5, effectiveDpr) : baseQualityDpr;
    if (!force && !canvasCssDirty && dpr === lastSyncDprCap) return;
    canvasCssDirty = false;
    lastSyncDprCap = dpr;
    const w = Math.max(1, Math.round(wRaw));
    const h = Math.max(1, Math.round(hRaw));
    const { quality, outlines, shadows, bloom, rayTracing, hdrEnabled } = settings;
    const frameCostKey = [w, h, baseDpr, quality, outlines, shadows, bloom, rayTracing, hdrEnabled].join();
    if (frameCostKey !== lastFrameCostKey) {
      lastFrameCostKey = frameCostKey;
      perfGovernor.forgetTrials();
    }
    const pw = Math.max(1, Math.round(w * dpr));
    const ph = Math.max(1, Math.round(h * dpr));
    if (gameCanvas.width !== pw || gameCanvas.height !== ph) {
      gameCanvas.width = pw;
      gameCanvas.height = ph;
      renderer?.resize(pw, ph);
    }
    camera.setAspect(w, h);
  };
  if (typeof ResizeObserver !== 'undefined') {
    new ResizeObserver((entries) => {
      for (let i = 0; i < entries.length; i++) {
        const cr = entries[i].contentRect;
        if (cr) {
          cachedCanvasCssW = cr.width;
          cachedCanvasCssH = cr.height;
        }
      }
      canvasCssDirty = true;
    }).observe(gameCanvas);
  }
  cachedCanvasCssW = gameCanvas.clientWidth || window.innerWidth || 0;
  cachedCanvasCssH = gameCanvas.clientHeight || window.innerHeight || 0;
  window.addEventListener('resize', () => {
    cachedCanvasCssW = gameCanvas.clientWidth;
    cachedCanvasCssH = gameCanvas.clientHeight;
    canvasCssDirty = true;
    syncCanvasSize(true);
  });

  const syncLobbyChrome = () => {
    const inLobby = Boolean(dialogs.skirmishDialog?.open || !dialogs.hasActiveMatch);
    document.body?.classList?.toggle('in-lobby', inLobby);
    updateNotice?.syncVisibility();
  };
  if (typeof MutationObserver !== 'undefined') {
    if (dialogs.skirmishDialog) {
      new MutationObserver(() => {
        syncLobbyChrome();
        syncWebMcp();
      }).observe(dialogs.skirmishDialog, {
        attributes: true,
        attributeFilter: ['open'],
      });
    }
    for (const dlg of [dialogs.endgameDialog, dialogs.settingsDialog, dialogs.savesDialog, dialogs.helpDialog]) {
      if (dlg) {
        new MutationObserver(() => {
          updateNotice?.syncVisibility();
        }).observe(dlg, {
          attributes: true,
          attributeFilter: ['open'],
        });
      }
    }
    if (observerHud?.briefingEl) {
      new MutationObserver(() => {
        updateNotice?.syncVisibility();
      }).observe(observerHud.briefingEl, {
        attributes: true,
        attributeFilter: ['hidden'],
      });
    }
  }

  let loopStarted = false;
  wakeOnEvents(frameHold, gameCanvas, () => Boolean(dialogsRef?.isAnyModalOpen?.()));

  // Browser navigation guard & lifecycle auto-save hooks
  window.addEventListener('beforeunload', (e) => {
    const matchRunning = Boolean(sim && !sim.gameOver && sim.winner == null && dialogs.hasActiveMatch);
    if (!matchRunning) return;
    saveAutosave();
    if (!dialogs.isOpen?.()) {
      e.preventDefault();
      e.returnValue = '';
    }
  });
  const stepHostSimTick = (dtSec: number) => {
    if (!sim || uiState.paused || sim.gameOver) return;
    if (replayManager.playback || isSimClockHeld(introSession) || netSession.isGuest()) return;
    const simSpeed = netSession.isOnline() ? 1 : uiState.simSpeed || 1;
    const steppedSim = sim;
    const stepped = advanceHeldSimulation(introSession, steppedSim, accumulator, dtSec, SIM_DT, simSpeed, () => {
      replayManager.advanceTick(steppedSim.tick);
      if (replayManager.isRecording()) {
        if (
          steppedSim.tick > 0 &&
          steppedSim.tick % KEYFRAME_INTERVAL_TICKS === 0 &&
          steppedSim.tick !== lastRecordedCheckpointTick
        ) {
          lastRecordedCheckpointTick = steppedSim.tick;
          replayManager.recordCheckpoint(
            steppedSim.tick,
            computeSimCheckpointHash(steppedSim as unknown as ReplaySimLike)
          );
        }
        for (const ev of replayEvents.collect(steppedSim as unknown as Parameters<typeof replayEvents.collect>[0])) {
          replayManager.recordEvent(ev);
        }
      }
    });
    accumulator = stepped.accumulator;
    if (netSession.isHost()) {
      netSession.broadcastSnapshot(steppedSim as unknown as SimulationLike);
    }
  };

  // Unthrottled Web Worker ticker keeps the host simulation and snapshots advancing when the host
  // browser tab is hidden/backgrounded (prevents multi-agent / multi-tab guest STALLED freezes, #297-#301).
  const hostBgTicker = new HostBackgroundTicker({
    intervalMs: 50,
    onTick: (dtSec) => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        hostBgTicker.stop();
        return;
      }
      if (!netSession.isHost() || !netSession.inMatch || !sim || sim.gameOver || uiState.paused) {
        hostBgTicker.stop();
        return;
      }
      stepHostSimTick(dtSec);
    },
  });
  stopHostBackgroundTicker = () => {
    hostBgTicker.stop();
  };
  syncHostBackgroundTicker = () => {
    const shouldRun =
      typeof document !== 'undefined' &&
      document.visibilityState === 'hidden' &&
      netSession.isHost() &&
      netSession.inMatch &&
      Boolean(sim && !sim.gameOver && !uiState.paused);
    if (shouldRun) {
      hostBgTicker.start();
    } else {
      hostBgTicker.stop();
    }
  };

  window.addEventListener('pagehide', () => {
    if (sim && !sim.gameOver && sim.winner == null && dialogs.hasActiveMatch) {
      saveAutosave();
    }
    hostBgTicker.destroy();
    updateNotice?.destroy();
    webMcp?.destroy?.();
    voiceCommander?.destroy?.();
    holoComms?.destroy?.();
    perfGovernor?.destroy?.();
    void wakeLock?.destroy?.();
    localAi?.destroy?.();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && sim && !sim.gameOver && sim.winner == null && dialogs.hasActiveMatch) {
      saveAutosave();
    }
    accumulator = 0;
    syncHostBackgroundTicker();
    if (document.visibilityState === 'visible') {
      prevTime = performance.now();
    }
  });
  window.addEventListener('popstate', () => {
    const matchActive = Boolean(
      sim && !sim.gameOver && sim.winner == null && dialogs.hasActiveMatch && !dialogs.isOpen?.()
    );
    if (matchActive || historyGuardPushed) {
      if (sim && !sim.gameOver && sim.winner == null && dialogs.hasActiveMatch) {
        saveAutosave();
        pushMatchHistoryGuard();
        hud.showToast(
          t('uiFront.main.navBlocked', undefined, 'Navigation blocked during match — press ESC to open Menu'),
          3600
        );
      }
    }
  });

  // Audio cue observer per frame
  const ANNOUNCE_TOASTS: Record<string, string> = {
    enemy_detected: '⚠ ENEMY DETECTED — [B] JUMP',
    under_attack: '⚠ BASE UNDER ATTACK — [B] JUMP',
    unit_under_attack: '⚠ UNIT UNDER ATTACK — [B] JUMP',
    construction_complete: '✓ CONSTRUCTION COMPLETE',
    unit_ready: '✓ UNIT READY',
    research_complete: '✦ RESEARCH COMPLETE',
    insufficient_funds: '$ INSUFFICIENT FUNDS',
    relic_detected: '◆ SINGULARITY CORE DETECTED',
    relic_picked_up: '◆ SINGULARITY CORE RECOVERED',
    relic_dropped: '◆ SINGULARITY CORE DROPPED',
    relic_secured: '◆ SINGULARITY CORE SOCKETED',
    enemy_relic: '⚠ ENEMY SEIZED SINGULARITY CORE',
    enemy_relic_socketed: '⚠ ENEMY SOCKETED SINGULARITY CORE',
    relic_stolen: '◆ SINGULARITY CORE STOLEN',
    relay_captured: '✦ SALVAGE RELAY CAPTURED',
    cache_recovered: '◈ SUPPLY CACHE RECOVERED',
    tech_captured: '⚡ NEUTRAL TECH LANDMARK ONLINE',
    orbital_warning: '☄ ORBITAL DERELICT RE-ENTRY WARNING',
    ion_storm: '⚡ VITRIX ION STORM INBOUND',
    bridge_destroyed: '✕ TRANSIT BRIDGE COLLAPSED',
    path_blocked: '⚠ HARVESTER / SALVAGER PATH BLOCKED — CLEAR OBSTRUCTION OR BUILD A GATE — [B] JUMP',
  };
  // Cues whose toast names faction kit: the text is the faction's holo-comms title (#125).
  const THEMED_ANNOUNCE_TOASTS: Record<string, readonly [string, boolean]> = {
    low_power: ['⚡', false],
    silos_full: ['◈', false],
    superweapon_ready: ['✦', true],
    harvester_under_attack: ['⚠', true],
  };
  const announceToastText = (cue: string | undefined, faction: string): string | undefined => {
    if (!cue) return undefined;
    const themed = THEMED_ANNOUNCE_TOASTS[cue];
    if (themed) {
      const suffix = themed[1] ? t('uiFront.main.announce.jumpSuffix', undefined, ' — [B] JUMP') : '';
      return `${themed[0]} ${getHoloCueMeta(cue, faction).title}${suffix}`;
    }
    const fallback = ANNOUNCE_TOASTS[cue];
    return fallback ? t(`uiFront.main.announce.${cue}`, undefined, fallback) : undefined;
  };

  const isWorldPosInViewport = (wx: number, wz: number): boolean => {
    const vw = cachedCanvasCssW > 1 ? cachedCanvasCssW : gameCanvas?.clientWidth || window.innerWidth || 0;
    const vh = cachedCanvasCssH > 1 ? cachedCanvasCssH : gameCanvas?.clientHeight || window.innerHeight || 0;
    if (vw <= 0 || vh <= 0) return false;
    const wy = sim?.map?.getHeightAtWorld?.(wx, wz) ?? 0;
    const proj = camera.worldToScreen(wx, Number.isFinite(wy) ? wy : 0, wz, vw, vh);
    if (!proj || !proj.visible) return false;
    return proj.x >= vw * 0.1 && proj.x <= vw * 0.9 && proj.y >= vh * 0.1 && proj.y <= vh * 0.9;
  };

  const movementAudio = new MovementAudio();
  const volley = new CombatClusters(audio.listener);
  const dispatchAudioCues = () => {
    if (!sim) return;
    const cueView = getRenderSim() || sim;
    const localTeam = cueView.localTeam ?? getLocalTeam();
    const localFaction = sim.teams?.[localTeam]?.faction || 'ironbloom';
    let handledBuildComplete = false;
    let handledAlert = false;
    // Fog is read from the view the renderer draws: the local team, or the replay POV team.
    const cueIgnoreFog = Boolean(renderer?.ignoreFog);
    const cueVisible = (x: number | undefined, z: number | undefined): boolean =>
      isPositionalCueVisible(cueView, cueIgnoreFog, x, z);
    movementAudio.update(cueView, cueIgnoreFog, cueVisible, camera.targetX, camera.targetZ, audio);
    // Battle music follows fights the viewer's team or an ally is in; a cue that names no team must be in sight.
    const musicView: CombatMusicContext = {
      localTeam,
      ignoreFog: cueIgnoreFog,
      isAllyTeam: (a, b) => Boolean(sim?.isAllyTeam?.(a, b)),
      isPosVisible: cueVisible,
    };
    const heatCombat = (weight: number, urgent: boolean, cue: CombatCueTeams): void => {
      if (shouldCombatCueHeatMusic(cue, musicView)) music.notifyCombat(weight, urgent);
    };
    /** The shooter and victim teams a sim combat cue (weapon, explosion, drone launch, collapse) carries. */
    const combatCue = (ev: { team?: unknown; victimTeam?: unknown }, x?: number, z?: number): CombatCueTeams => ({
      team: typeof ev.team === 'number' ? ev.team : undefined,
      victimTeam: typeof ev.victimTeam === 'number' ? ev.victimTeam : undefined,
      wx: x,
      wz: z,
    });

    // 1. Drain structured faction-tagged audio & announcer event bus (sim.drainAudioEvents)
    const drained = typeof sim.drainAudioEvents === 'function' ? sim.drainAudioEvents() : null;
    if (Array.isArray(drained) && drained.length > 0) {
      audio.observeBattle(
        collectBattleActivity(drained, audio.listener, cueVisible, (x, z) => cueView.fog.isWorldExplored(x, z))
      );
      for (let i = 0; i < drained.length; i++) {
        const ev = drained[i];
        if (!ev) continue;
        const evTeamIdx = typeof ev.team === 'number' ? ev.team : null;
        const fac = ev.faction || (evTeamIdx != null ? sim.teams?.[evTeamIdx]?.faction : undefined) || localFaction;
        const wx = ev.wx ?? ev.x;
        const wz = ev.wz ?? ev.z;
        switch (ev.kind) {
          case 'announce': {
            if (
              sim.gameMode === 'superweapon_race' &&
              (ev.cue === 'doomsday_built' ||
                ev.cue === 'superweapon_ready' ||
                ev.cue === 'wonder_stage' ||
                ev.cue === 'catalyst_launch')
            ) {
              break;
            }
            if (ev.cue === 'path_blocked') {
              audio.playAlert?.(fac);
            } else if (
              ev.cue &&
              shouldVoiceAnnounceEvent(
                { cue: ev.cue, voiced: ev.voiced, voiceForTeam: ev.voiceForTeam, wx, wz },
                {
                  gameOver: Boolean(sim.gameOver),
                  isOwnOrAlly: (team) => team === localTeam || Boolean(sim?.isAllyTeam?.(localTeam, team)),
                  inViewport: isWorldPosInViewport,
                }
              )
            ) {
              audio.playAnnouncement?.(ev.cue, fac);
            }
            if (ev.pingKind) {
              audio.playRadarPing?.(ev.pingKind, fac);
              handledAlert = true;
            }
            const toastMsg =
              announceToastText(ev.cue, fac) ||
              formatAudioAnnounceLabel(ev) ||
              (ev.cue && VOICE_CUES.includes(ev.cue) ? getTransmissionMetaForCue(ev.cue, fac).title : null);
            if (toastMsg) {
              // The alert stack merges same-family chips near each other (presentation only).
              hud.showToast?.(toastMsg, ev.pingKind ? 4200 : 2800, alertToastOptions(ev.cue, ev.pingKind, wx, wz));
            }
            if (ev.cue === 'under_attack' || ev.cue === 'unit_under_attack') {
              // The sim raises these only for the local team's own units and buildings.
              heatCombat(3.5, true, { victimTeam: localTeam, wx, wz });
              handledAlert = true;
            } else if (ev.cue === 'construction_complete') {
              handledBuildComplete = true;
            } else if (
              ev.cue === 'relic_picked_up' ||
              ev.cue === 'relic_secured' ||
              ev.cue === 'enemy_relic' ||
              ev.cue === 'enemy_relic_socketed'
            ) {
              triggerAiBanter(fac, 'relic');
            } else if (ev.cue === 'orbital_warning' || ev.cue === 'ion_storm' || ev.cue === 'acid_surge') {
              triggerAiBanter(fac, 'disaster', {
                eventName:
                  ev.cue === 'ion_storm'
                    ? 'Ion Storm'
                    : ev.cue === 'acid_surge'
                      ? 'Acid Seep Surge'
                      : 'Orbital Re-entry',
              });
            }
            break;
          }
          case 'weapon':
            heatCombat(ev.weaponType === 'rail' ? 1.2 : 0.45, false, combatCue(ev, wx, wz));
            if (ev.tx != null && !cueVisible(wx, wz)) {
              const impact = visibleBeamImpact(ev, cueVisible);
              if (impact) audio.playWeapon?.(ev.weaponType, impact.x, impact.z, localFaction);
              break;
            }
            if (!cueVisible(wx, wz)) break;
            if (wx != null && wz != null) volley.add('weapon', ev.weaponType || ev.projectile || 'tracer', wx, wz, fac);
            else audio.playWeapon(ev.weaponType || ev.projectile || 'tracer', wx, wz, fac);
            break;
          case 'explosion': {
            if (!cueVisible(wx, wz)) break;
            const big = Boolean(
              ev.big ||
              ev.size === 'large' ||
              ev.size === 'massive' ||
              ev.blastKind === 'heavy_armor' ||
              ev.blastKind === 'fuel_thermobaric'
            );
            const cue = blastCue(ev);
            if (wx != null && wz != null) volley.add('explosion', cue, wx, wz, fac);
            else audio.playExplosion(cue, wx, wz, fac);
            heatCombat(big ? 3.2 : 1.4, big, combatCue(ev, wx, wz));
            break;
          }
          case 'build_start':
            if (!cueVisible(wx, wz) && evTeamIdx !== localTeam) break;
            audio.playBuildStart?.(fac, wx, wz);
            break;
          case 'build_complete':
            if (evTeamIdx != null && evTeamIdx !== localTeam) break;
            audio.playBuildComplete?.(fac, wx, wz);
            handledBuildComplete = true;
            break;
          case 'unit_ready':
            if (evTeamIdx !== localTeam) break;
            audio.playUnitReady?.(fac, wx, wz);
            break;
          case 'research_complete':
            if (evTeamIdx !== localTeam) break;
            audio.playResearchComplete?.(fac);
            break;
          case 'drone_launch':
            if (!cueVisible(wx, wz)) break;
            audio.playWeapon('swarm', wx, wz, fac);
            audio.playDroneLaunch?.(fac, wx, wz);
            heatCombat(0.7, false, combatCue(ev, wx, wz));
            break;
          case 'drone_return':
            if (!cueVisible(wx, wz)) break;
            audio.playDroneReturn?.(fac, wx, wz);
            break;
          case 'building_collapse':
            if (!cueVisible(wx, wz)) break;
            audio.playBuildingCollapse?.(wx, wz, fac);
            heatCombat(3.6, true, combatCue(ev, wx, wz));
            break;
          case 'crater_impact':
            if (!cueVisible(wx, wz)) break;
            // No music heat: a shell's crater comes with its explosion cue, and an orbital strike with its own.
            audio.playCraterImpact?.(wx, wz, typeof ev.size === 'number' ? ev.size : Number(ev.size) || 1.0, fac);
            break;
          case 'power':
            audio.playPower?.(ev.cue || ev.powerId || '', wx, wz, fac);
            heatCombat(3.5, true, { wx, wz });
            triggerAiBanter(fac, 'superweapon', { powerId: ev.powerId || ev.cue });
            break;
          case 'radar_ping':
            audio.playRadarPing?.(ev.pingKind || 'enemy', fac);
            handledAlert = true;
            break;
          case 'relic_stolen':
            audio.playExpansionSfx?.(ev.kind, { wx, wz, faction: fac });
            // The thief's team and the robbed socket's team: a theft from the viewer counts in the fog too.
            heatCombat(2.2, true, combatCue(ev, wx, wz));
            triggerAiBanter(fac, 'relic');
            break;
          case 'recon_sweep':
            if (evTeamIdx === localTeam) audio.playReconSweep(fac);
            break;
          case 'harvest_spark':
            if (evTeamIdx === localTeam) audio.playHarvestCrunch(wx, wz, fac);
            break;
          case 'unload':
            if (evTeamIdx === localTeam) audio.playUnload(wx, wz, fac);
            break;
          case 'promote':
            if (evTeamIdx === localTeam) audio.playPromote(fac);
            break;
          case 'emp_shockwave':
          case 'emp_pulse':
            if (!cueVisible(wx, wz)) break;
            audio.playEmpShockwave(Boolean(ev.big), wx, wz, fac);
            heatCombat(ev.big ? 3.5 : 1.5, Boolean(ev.big), combatCue(ev, wx, wz));
            break;
          case 'crystal_detonate':
          case 'voltaic_burst':
          case 'catalyst_strike':
            if (!cueVisible(wx, wz)) break;
            audio.playCrystalDetonate(wx, wz, fac);
            heatCombat(4.5, true, combatCue(ev, wx, wz));
            break;
          case 'crystal_bloom':
          case 'relic_detected':
            if (cueVisible(wx, wz)) audio.playExpansionSfx('relic_detected', { wx, wz, faction: fac, gain: 0.72 });
            break;
          case 'droid_break':
          case 'slag_breach':
            if (cueVisible(wx, wz)) audio.playExplosion(ev.kind === 'slag_breach', wx, wz, fac);
            break;
          case 'chem_splash':
          case 'flame_burst':
            if (cueVisible(wx, wz))
              audio.playExpansionSfx(ev.kind === 'chem_splash' ? 'acid_surge' : 'shot_flame', {
                wx,
                wz,
                faction: fac,
                gain: 0.42,
              });
            break;
          case 'garrison_enter':
          case 'garrison_exit':
            if (cueVisible(wx, wz))
              audio.playExpansionSfx(ev.kind === 'garrison_enter' ? 'siege_anchor' : 'unload', {
                wx,
                wz,
                faction: fac,
                gain: 0.75,
              });
            break;
          case 'capture':
          case 'tech_captured':
          case 'relic_secured':
            if (evTeamIdx === localTeam || cueVisible(wx, wz))
              audio.playExpansionSfx(ev.kind === 'capture' ? 'relay_capture' : ev.kind, { wx, wz, faction: fac });
            break;
          case 'cache_recovered':
            // Ordinary pickups already emit cache_pickup. Vaults only emit cache_recovered.
            if (ev.vaultId != null && cueVisible(wx, wz))
              audio.playExpansionSfx('cache_pickup', { wx, wz, faction: fac });
            break;
          case 'catalyst_launch':
          case 'orbital_warning':
          case 'ion_storm':
            if (cueVisible(wx, wz))
              audio.playExpansionSfx(ev.kind === 'catalyst_launch' ? 'orbital_warning' : ev.kind, {
                wx,
                wz,
                faction: fac,
              });
            break;
          case 'acid_surge':
            audio.playExpansionSfx('acid_surge', { faction: fac });
            triggerAiBanter(fac, 'disaster', { eventName: 'Acid Seep Surge' });
            heatCombat(1.8, false, { wx, wz });
            break;
          case 'rocket_launch':
            if (!cueVisible(wx, wz)) break;
            audio.playRocketLaunch?.(wx, wz, fac);
            heatCombat(2.2, true, { wx, wz });
            break;
          case 'stage_sep':
            audio.playStageSep?.(wx, wz, fac);
            break;
          case 'sonic_boom':
            audio.playSonicBoom?.(wx, wz, fac);
            break;
          case 'sat_deploy':
            audio.playSatDeploy?.(wx, wz, fac);
            break;
          case 'mechazilla_catch':
            if (!cueVisible(wx, wz)) break;
            audio.playMechazillaCatch?.(wx, wz, fac);
            break;
          case 'sat_burnup':
            audio.playSatBurnup?.(wx, wz, fac);
            break;
          case 'orbital_reentry':
          case 'orbital_impact':
          case 'orbital_aftershock':
          case 'relic_pickup':
          case 'relic_alert':
          case 'relic_dropped':
          case 'ion_thunder':
            if (ev.kind === 'relic_pickup' || ev.kind === 'relic_dropped') {
              const friendly = evTeamIdx != null && (evTeamIdx === localTeam || sim.isAllyTeam(localTeam, evTeamIdx));
              const cue = unannouncedCoreCue(ev.kind, drained[i + 1], cueVisible(wx, wz), friendly);
              const notice = cue && announceToastText(cue, localFaction);
              if (notice) hud.showToast(notice, 4200, alertToastOptions(cue, 'relic', wx, wz));
            }
            audio.playExpansionSfx?.(ev.kind, {
              wx,
              wz,
              faction: fac,
              gain: ev.kind === 'orbital_impact' || ev.kind === 'orbital_aftershock' ? 1.0 : undefined,
            });
            if (
              ev.kind === 'orbital_impact' ||
              ev.kind === 'orbital_aftershock' ||
              ev.kind === 'ion_thunder' ||
              ev.kind === 'relic_alert'
            ) {
              heatCombat(3.5, true, { wx, wz });
            }
            break;
          case 'wreckage_fire':
          case 'maglev_horn':
          case 'bridge_collapse':
          case 'bridge_holo':
          case 'sacred_pulse':
          case 'wall_upgrade':
          case 'scrap_sift':
          case 'repair_weld':
          case 'logistics_lock':
          case 'logistics_down':
          case 'shield_break':
          case 'relay_capture':
          case 'cache_pickup':
          case 'crate_alarm':
          case 'impact_metal':
          case 'pounce':
          case 'airlift':
          case 'siege_anchor':
          case 'prism_refract':
          case 'cocoon_morph':
          case 'aegis_pulse':
          case 'scrap_bolt':
            if (cueVisible(wx, wz)) audio.playExpansionSfx(ev.kind, { wx, wz, faction: fac });
            break;
          case 'sleeper_spring':
          case 'sleeper_sprung':
          case 'aegis_shield':
          case 'market_trade':
          case 'edict_activate':
          case 'wonder_stage':
          case 'tow_harpoon':
          case 'tow_hook':
          case 'facility_upgrade_complete':
          case 'launchpad_payload_lock':
          case 'factory_bay_rollout':
          case 'refinery_cracker_pulse':
          case 'smelter_arc_pour':
          case 'directive_activated':
          case 'doctrine_chosen':
          case 'building_lockdown': {
            const stratOk = shouldPlaySimStrategyAudio(ev.kind, {
              evTeam: evTeamIdx,
              localTeam,
              ignoreFog: cueIgnoreFog,
              wx,
              wz,
              isPosVisible: cueVisible,
              isAllyTeam: (a, b) => Boolean(sim?.isAllyTeam?.(a, b)),
            });
            if (!stratOk) break;
            const sfxName =
              ev.kind === 'tow_harpoon'
                ? 'tow_hook'
                : ev.kind === 'sleeper_sprung'
                  ? 'sleeper_spring'
                  : ev.kind === 'directive_activated' || ev.kind === 'doctrine_chosen'
                    ? 'edict_activate'
                    : ev.kind === 'building_lockdown'
                      ? 'aegis_shield'
                      : ev.kind;
            audio.playExpansionSfx?.(sfxName, { wx, wz, faction: fac });
            break;
          }
          case 'geotap_vent':
          case 'cryo_hiss':
            audio.playExpansionSfx?.(ev.kind, { wx, wz, faction: fac });
            break;
          case 'geovent_eruption':
            if (!cueVisible(wx, wz)) break;
            audio.playExpansionSfx?.('geotap_vent', { wx, wz, faction: fac });
            heatCombat(1.5, false, { wx, wz });
            break;
          case 'cryo_boil':
          case 'cryo_flash_boil':
          case 'cryo_sealed':
            if (!cueVisible(wx, wz)) break;
            audio.playExpansionSfx?.('cryo_hiss', { wx, wz, faction: fac });
            break;
          case 'cache_drop':
            audio.playExpansionSfx?.('crate_alarm', { wx, wz, faction: fac });
            break;
          case 'salvage_scrapped':
            if (evTeamIdx !== localTeam && !cueVisible(wx, wz)) break;
            audio.playExpansionSfx?.('market_trade', { wx, wz, faction: fac });
            break;
          case 'transformer_emp':
            if (!cueVisible(wx, wz)) break;
            audio.playEmpShockwave?.(true, wx, wz, fac);
            heatCombat(2.2, true, { wx, wz });
            break;
          case 'factory_sabotaged': {
            const stratOk = shouldPlaySimStrategyAudio(ev.kind, {
              evTeam: evTeamIdx,
              victimTeam: typeof ev.victimTeam === 'number' ? ev.victimTeam : null,
              localTeam,
              ignoreFog: cueIgnoreFog,
              wx,
              wz,
              isPosVisible: cueVisible,
              isAllyTeam: (a, b) => Boolean(sim?.isAllyTeam?.(a, b)),
            });
            if (!stratOk) break;
            audio.playAlert?.(fac);
            break;
          }
          case 'diplomacy_changed':
            audio.playAlert?.(fac);
            triggerAiBanter(fac, 'setDiplomacy', {
              target: `Team ${(ev.targetTeam ?? 0) + 1}`,
              targetFaction: ev.targetFaction,
              stance: ev.stance || 'hostile',
            });
            break;
          case 'bounty_posted':
            audio.playAlert?.(fac);
            triggerAiBanter(fac, 'postBounty', {
              target: `Team ${(ev.targetTeam ?? 0) + 1}`,
              targetFaction: ev.targetFaction,
              amount: ev.amount || 500,
            });
            break;
          case 'bounty_claimed':
            audio.playAlert?.(fac);
            break;
          default:
            break;
        }
      }
    }

    for (const group of volley.drain(audio.getEffectiveMaxGlobalVoices())) {
      const { cue, x, z, faction, count } = group;
      if (group.kind === 'weapon') audio.playWeapon(String(cue), x, z, faction, count);
      else audio.playExplosion(cue, x, z, faction, count);
    }

    // 2. Legacy sim.audioEvents stream (skipped for weapon/explosion/build if already drained above)
    const hasEventBus = typeof sim.drainAudioEvents === 'function';
    if (Array.isArray(sim.audioEvents)) {
      for (let i = 0; i < sim.audioEvents.length; i++) {
        const ev = sim.audioEvents[i];
        if (!ev) continue;
        const seq = ev.seq ?? i + 1;
        if (seq <= lastAudioSeq) continue;
        lastAudioSeq = seq;
        if (
          hasEventBus &&
          (LEGACY_BUS_CUES.has(ev.type) ||
            ev.type === 'capture' ||
            ev.type === 'swarm' ||
            ev.type === 'emp_pulse' ||
            ev.type === 'explosion' ||
            ev.type === 'shot' ||
            ev.type === 'muzzle' ||
            ev.type === 'prism' ||
            ev.type === 'rail' ||
            ev.type === 'build_complete' ||
            ev.type === 'buildComplete' ||
            ev.type === 'buildStart' ||
            ev.type === 'research_complete')
        ) {
          continue;
        }

        const evX = typeof ev.x === 'number' ? ev.x : undefined;
        const evZ = typeof ev.z === 'number' ? ev.z : undefined;
        const evTeam = typeof ev.team === 'number' ? ev.team : null;
        const evFaction = typeof ev.faction === 'string' && ev.faction ? ev.faction : localFaction;
        switch (ev.type) {
          case 'explosion': {
            if (!cueVisible(evX, evZ)) break;
            const big = Boolean(ev.big || (typeof ev.radius === 'number' ? ev.radius : 0) >= 2.5);
            audio.playExplosion(big, evX, evZ, evFaction);
            heatCombat(big ? 3.2 : 1.4, big, combatCue(ev, evX, evZ));
            break;
          }
          case 'voltaic':
          case 'voltaic_burst':
          case 'crystalDetonate':
          case 'catalyst':
          case 'catalyst_strike':
            if (!cueVisible(evX, evZ)) break;
            audio.playCrystalDetonate(evX, evZ);
            heatCombat(4.5, true, combatCue(ev, evX, evZ));
            break;
          case 'shot':
          case 'muzzle': {
            if (!cueVisible(evX, evZ)) break;
            const proj =
              typeof ev.projectile === 'string' && ev.projectile
                ? ev.projectile
                : typeof ev.kind === 'string' && ev.kind
                  ? ev.kind
                  : 'tracer';
            audio.playShot(proj, evX, evZ);
            heatCombat(0.45, false, combatCue(ev, evX, evZ));
            break;
          }
          case 'prism':
          case 'beam':
            if (!cueVisible(evX, evZ)) break;
            audio.playShot('prism', evX, evZ);
            heatCombat(0.45, false, combatCue(ev, evX, evZ));
            break;
          case 'rail':
            if (!cueVisible(evX, evZ)) break;
            audio.playShot('rail', evX, evZ);
            heatCombat(1.2, false, combatCue(ev, evX, evZ));
            break;
          case 'swarm':
            if (!cueVisible(evX, evZ)) break;
            audio.playShot('swarm', evX, evZ);
            heatCombat(0.7, false, combatCue(ev, evX, evZ));
            break;
          case 'emp_shockwave':
          case 'emp_pulse':
            if (!cueVisible(evX, evZ)) break;
            audio.playEmpShockwave(Boolean(ev.big), evX, evZ);
            heatCombat(ev.big ? 3.5 : 1.5, Boolean(ev.big), combatCue(ev, evX, evZ));
            break;
          case 'harvest':
          case 'harvest_spark':
            if (evTeam == null || evTeam === localTeam) audio.playHarvestCrunch(evX, evZ);
            break;
          case 'unload':
            if (evTeam == null || evTeam === localTeam) audio.playUnload(evX, evZ);
            break;
          case 'build_complete':
          case 'buildComplete':
            if (evTeam == null || evTeam === localTeam) {
              audio.playBuildComplete(localFaction);
              handledBuildComplete = true;
            }
            break;
          case 'research_complete':
            if (evTeam == null || evTeam === localTeam) {
              audio.playResearchComplete(localFaction);
            }
            break;
          case 'capture':
          case 'promote':
            if (evTeam == null || evTeam === localTeam) {
              audio.playPromote();
            }
            break;
          case 'recon':
          case 'recon_sweep':
            if (evTeam == null || evTeam === localTeam) audio.playReconSweep();
            break;
          case 'buildStart':
            if (evTeam == null || evTeam === localTeam) audio.playBuildStart(localFaction);
            break;
          case 'attack_alert':
          case 'alert':
            if (evTeam == null || evTeam === localTeam) {
              audio.playAlert();
              heatCombat(3.5, true, { victimTeam: localTeam });
              handledAlert = true;
            }
            break;
          case 'crystal_bloom':
            if (cueVisible(evX, evZ)) {
              audio.playExpansionSfx?.('relic_detected', { wx: evX, wz: evZ, faction: evFaction, gain: 0.72 });
            }
            break;
          case 'click':
            audio.playClick();
            break;
          default:
            break;
        }
      }
    }

    const team = sim.teams[localTeam];
    if (!handledBuildComplete && team && team.readyBuilding && team.readyBuilding !== lastReadyBuilding) {
      audio.playBuildComplete();
    }
    lastReadyBuilding = team ? team.readyBuilding : null;

    if (!handledAlert && sim.alerts && sim.alerts.length > 0) {
      // Only the viewer's own alerts beep: another team's relic pickup or capture stays quiet, and every new
      // alert is marked heard so none beeps twice.
      const { alert: latest, newestTime } = newestViewerAlertSince(sim.alerts, lastAlertTime, musicView);
      lastAlertTime = newestTime;
      if (latest) {
        audio.playAlert();
        if (latest.type === 'attack' || latest.kind === 'attack') {
          heatCombat(3.5, true, { victimTeam: latest.team ?? localTeam, wx: latest.x, wz: latest.z });
        }
      }
    }

    // Shells in flight keep the music up while the viewer's side fires them or an enemy aims them at it.
    let viewerShells = 0;
    for (const p of sim.projectiles ?? []) {
      if (!p) continue;
      const inFight =
        isViewerTeam(p.team, musicView) ||
        (typeof p.targetId === 'number' && isViewerTeam(sim.findEntityById(p.targetId)?.team, musicView));
      if (inFight && ++viewerShells >= 4) break;
    }
    if (viewerShells >= 4) heatCombat(0.35, false, { team: localTeam });

    const sharedCueCallbacks = {
      onToast: (title: string, detail: string, tone: string, durationMs: number, opts?: AlertToastOptions) => {
        hud.hudV2?.pushToast?.(title, detail, tone, durationMs, opts);
      },
      onHoloComms: (opts: Parameters<HoloCommsController['showTransmission']>[0]) => {
        holoComms.showTransmission(opts);
      },
      onRadarPing: (kind: string, fac?: string) => {
        audio.playRadarPing?.(kind, fac);
      },
      onAlert: (fac?: string) => {
        audio.playAlert?.(fac);
      },
      onExpansionSfx: (kind: string, opts?: { wx?: number; wz?: number; faction?: string; gain?: number }) => {
        audio.playExpansionSfx?.(kind, opts);
      },
      onCombatMusic: (heat: number, urgent?: boolean) => {
        // Siege waves, doomsday launches and stage-3 wonders threaten every player, the viewer included.
        heatCombat(heat, Boolean(urgent), { victimTeam: localTeam });
      },
    };

    siegeCueTracker.update(
      cueView as unknown as HudSimLike,
      { localFaction, captionsEnabled: settings.captionsEnabled },
      {
        ...sharedCueCallbacks,
        onPromote: (fac) => {
          audio.playPromote?.(fac);
        },
      }
    );

    doomsdayCueTracker.update(
      cueView as unknown as HudSimLike,
      {
        localFaction,
        captionsEnabled: settings.captionsEnabled,
        ignoreFog: cueIgnoreFog,
        keybinds: settings.keybinds,
      },
      {
        ...sharedCueCallbacks,
        onAnnouncement: (cue, fac) => {
          audio.playAnnouncement?.(cue, fac);
        },
      }
    );
  };

  const getHudMusicState = () => {
    const st = music.getState();
    const campTitle = campaignSession?.getActiveTrackTitle();
    if (!campTitle) return st;
    return {
      ...st,
      trackId: '',
      title: campTitle,
      tag: 'The Last District OST',
      muted: Boolean(uiState.musicMuted),
    };
  };

  // Expose QA & Inspection API on window.__MALFUTURE__
  const agent: MalfutureDebugApi['agent'] = {
    version: 1,
    get webmcpAvailable() {
      return Boolean(webMcp?.isSupported());
    },
    get modelContextSource() {
      return webMcp ? webMcp.getModelContextSource() : 'none';
    },
    listTools: () => (webMcp ? webMcp.listTools() : []),
    invoke: async (tool: string, args: Record<string, unknown> = {}) => {
      if (!settings.webmcpEnabled) return { ok: false, error: 'Agent bridge disabled' };
      await requestAgent(true);
      return webMcp ? webMcp.invokeTool(tool, args) : { ok: false, error: 'Agent bridge not ready' };
    },
    getPhase: () => (webMcp ? webMcp.getUnifiedPhase() : 'home'),
    getSessionStatus: () => (webMcp ? webMcp.getSessionSnapshot() : { ok: false, error: 'Agent bridge not ready' }),
    waitForPhase: (targetPhase: string | string[], timeoutMs = 30_000) => {
      const targets = Array.isArray(targetPhase) ? targetPhase : [targetPhase];
      return waitForUnifiedPhase(targets, timeoutMs, 30_000);
    },
    subscribe: (listener: (event: Record<string, unknown>) => void) =>
      webMcp ? webMcp.subscribeEvents((ev) => listener(ev as unknown as Record<string, unknown>)) : () => {},
  };
  window.__MALFUTURE__ = {
    getMetrics: () => ({
      ...metrics,
      ...(typeof renderer?.getStats === 'function' ? renderer.getStats() : {}),
    }),
    getMusicState: () => getHudMusicState(),
    triggerBattleMusic: () => {
      unlockAudio();
      music.notifyCombat(8, true);
    },
    nextMusicTrack: () => {
      unlockAudio();
      music.nextTrack();
    },
    getStateSummary: () => {
      if (!sim) return null;
      const curSim = sim;
      const localTeam = getLocalTeam();
      const t0 = curSim.teams[localTeam] || curSim.teams[0];
      const t1 = curSim.teams[localTeam === 0 ? 1 : 0] || t0;
      return {
        tick: curSim.tick,
        time: curSim.time,
        paused: uiState.paused,
        localTeam,
        isNetClient: Boolean(curSim.isNetClient),
        map: curSim.map?.id,
        mapSeed: curSim.map?.seed,
        gameOver: curSim.gameOver,
        winner: curSim.winner,
        player: {
          team: localTeam,
          faction: t0.faction,
          allianceTeam: t0.allianceTeam,
          colorIndex: t0.colorIndex,
          credits: Math.floor(t0.credits),
          alloy: Math.floor(t0.alloy ?? 0),
          alloyIncome: Number((t0.alloyIncome ?? 0).toFixed(2)),
          storageCap: t0.storageCap,
          powerProduced: t0.powerProduced,
          powerConsumed: t0.powerConsumed,
          lowPower: t0.lowPower,
          readyBuilding: t0.readyBuilding,
          buildings: curSim.buildings.filter((b) => b.team === localTeam && b.hp > 0).length,
          units: curSim.units.filter((u) => u.team === localTeam && u.hp > 0).length,
        },
        ai: {
          faction: t1.faction,
          allianceTeam: t1.allianceTeam,
          colorIndex: t1.colorIndex,
          credits: Math.floor(t1.credits),
          alloy: Math.floor(t1.alloy ?? 0),
          buildings: curSim.buildings.filter((b) => b.team === t1.id && b.hp > 0).length,
          units: curSim.units.filter((u) => u.team === t1.id && u.hp > 0).length,
        },
        teams: (curSim.teams || []).map((t) => ({
          id: t.id,
          faction: t.faction,
          allianceTeam: t.allianceTeam,
          colorIndex: t.colorIndex,
          difficulty: t.difficulty,
          isHuman: Boolean(t.isHuman),
          defeated: Boolean(t.defeated),
          credits: Math.floor(t.credits ?? 0),
          alloy: Math.floor(t.alloy ?? 0),
          buildings: curSim.buildings.filter((b) => b.team === t.id && b.hp > 0).length,
          units: curSim.units.filter((u) => u.team === t.id && u.hp > 0).length,
        })),
        orbitalSat: curSim.orbitalSat ? { ...curSim.orbitalSat } : null,
        selectedIds: [...uiState.selectedIds],
      };
    },
    getSim: () => sim,
    getSettings: () => ({ ...settings }),
    applySettings,
    // Recorded matches and replays keep the environment they started with.
    setWeather: (type: string, opts: Record<string, unknown> = {}) =>
      runEnvironmentOverride(sim, getReplayRecorderState(), () => sim?.setWeather?.(type, opts) ?? false),
    setTimeOfDay: (t: number) =>
      runEnvironmentOverride(sim, getReplayRecorderState(), () => sim?.setTimeOfDay?.(t) ?? false),
    setDayNightEnabled: (v: unknown) => {
      applySettings({ dayNightEnabled: Boolean(v) });
      return Boolean(v);
    },
    setWeatherEnabled: (v: unknown) => {
      applySettings({ weatherEnabled: Boolean(v) });
      return Boolean(v);
    },
    openSettings: openSettingsModal,
    jumpCamera: (wx: number, wz: number) => {
      if (sim?.isCinematicLocked?.()) return;
      camera.jumpTo(wx, wz, true);
    },
    pauseForViewport: () => {
      if (sim && !uiState.paused) setPaused(true);
    },
    saveAutosave,
    getAutosaveSummary,
    resumeAutosave,
    clearAutosave,
    netSession,
    getNetStatus: () => buildUiNetState(),
    hostP2P: async (name = 'Commander', lobbyOpts: LobbyInitInput = {}) => {
      const code = await netSession.host(name, lobbyOpts);
      dialogs.syncMultiplayerState?.(buildUiNetState());
      updateHudNetStatus();
      return code;
    },
    joinP2P: async (code: string, name = 'Commander') => {
      const res = await netSession.join(code, name);
      dialogs.syncMultiplayerState?.(buildUiNetState());
      updateHudNetStatus();
      return res;
    },
    launchP2P: (matchConfig: MatchConfigInput | null = null) => netSession.launchMatch(matchConfig),
    sendP2PChat: (text: string, scope: ChatScope = 'all') => netSession.sendChat(text, scope),
    selectBuilding: (buildingId: number) => {
      if (!sim || buildingId == null) return false;
      const b = (sim.buildings || []).find((item) => item && !item.dead && item.hp > 0 && item.id === buildingId);
      if (!b) return false;
      uiState.selectedMapObject = null;
      uiState.selectedIds = [b.id];
      return true;
    },
    startSkirmish: (opts: MatchOpts = {}) => {
      externalMatchStarted = true;
      bootSplash?.skipImmediate();
      dialogs._wasPausedBeforeModal = false;
      dialogs.closeAll();
      dialogs.hasActiveMatch = true;
      document.body?.classList?.remove('in-lobby');
      startSkirmish({ ...opts, startPaused: false });
      setPaused(false);
      syncCanvasSize(true);
      ensureFrameLoop();
    },
    getIntroState: () => getMatchIntroSnapshot(),
    skipIntro: () => skipMatchIntro(),
    showHoloTransmission: (opts: Parameters<HoloCommsController['showTransmission']>[0] = {}) =>
      holoComms.showTransmission(opts),
    getHoloCommsState: () => holoComms.getState(),
    registerIntroHooks: (hooks: MatchIntroHooks | null) => {
      externalIntroHooks = hooks;
    },
    get agent() {
      return webMcp ? agent : undefined;
    },
    ...(import.meta.env.DEV
      ? {
          review: {
            getPresetMapIds: () => [...PRESET_MAP_IDS],
            getPoses: () => [...devReviewPoses],
            loadMap: (opts: ReviewLoadMapOptions) => {
              devReviewActive = true;
              devReviewTimeOfDay = normalizeTimeOfDay(opts.timeOfDay);
              externalMatchStarted = true;
              bootSplash?.skipImmediate();
              dialogs._wasPausedBeforeModal = false;
              dialogs.closeAll();
              dialogs.hasActiveMatch = true;
              document.body?.classList?.remove('in-lobby');
              perfGovernor.setEnabled(false);
              startSkirmish({
                mapId: opts.mapId,
                seed: opts.seed,
                startPaused: true,
                immediateAudio: false,
              });
              cameraGlide = null;
              setPaused(true);
              if (renderer) {
                renderer.ignoreFog = true;
                renderer._shadowDirty = true;
              }
              if (sim?.dayNight) {
                sim.dayNight.enabled = true;
                sim.dayNight.timeOfDay = devReviewTimeOfDay;
              }
              lastSignageExtractTick = -1;
              lastSignageExtractSec = -999;
              setReviewHudHidden(opts.hideHud ?? true);
              syncCanvasSize(true);
              ensureFrameLoop();
              devReviewPoses = sim?.map
                ? [
                    ...computeReviewPoses(sim.map, { timeOfDay: devReviewTimeOfDay }),
                    ...computeSceneReviewPoses(sim.map, { timeOfDay: devReviewTimeOfDay }),
                  ]
                : [];
              if (devReviewPoses.length > 0) {
                applyReviewPoseToCamera(camera, devReviewPoses[0], renderer);
              }
              return [...devReviewPoses];
            },
            applyPose: (poseOrId: string | number | ReviewPose) => {
              if (!devReviewActive) devReviewActive = true;
              let targetPose: ReviewPose | undefined;
              if (typeof poseOrId === 'number') {
                targetPose = devReviewPoses[poseOrId];
              } else if (typeof poseOrId === 'string') {
                targetPose = devReviewPoses.find((p) => p.id === poseOrId);
              } else if (poseOrId && typeof poseOrId === 'object') {
                targetPose = poseOrId;
              }
              if (!targetPose) return null;
              cameraGlide = null;
              if (renderer) {
                renderer.ignoreFog = true;
              }
              if (sim?.dayNight) {
                sim.dayNight.enabled = true;
                sim.dayNight.timeOfDay = targetPose.timeOfDay;
              }
              applyReviewPoseToCamera(camera, targetPose, renderer);
              lastSignageExtractTick = -1;
              lastSignageExtractSec = -999;
              return targetPose;
            },
            exit: () => {
              devReviewActive = false;
              devReviewPoses = [];
              setReviewHudHidden(false);
              if (renderer) renderer.ignoreFog = false;
              perfGovernor.setEnabled(settings.perfGovernorEnabled);
            },
          },
        }
      : {}),
  };

  // Same-origin postMessage fallback bridge for browser extensions / agents without navigator.modelContext (#297).
  window.addEventListener('message', async (ev: MessageEvent) => {
    if (ev.origin !== window.location.origin) return;
    const data = ev.data as Record<string, unknown> | null;
    if (!data || typeof data !== 'object' || typeof data.type !== 'string') return;
    const reqId = data.id;
    const reply = (payload: Record<string, unknown>) => {
      try {
        window.postMessage({ type: 'malfuture:agent:result', id: reqId, ...payload }, window.location.origin);
      } catch {}
    };
    if (!/^malfuture:agent:(list|status|call)$/.test(data.type)) return;
    await requestAgent(true).catch(() => {});
    if (data.type === 'malfuture:agent:list') {
      reply({ ok: true, tools: window.__MALFUTURE__?.agent?.listTools() ?? [] });
    } else if (data.type === 'malfuture:agent:status') {
      reply({ ok: true, status: window.__MALFUTURE__?.agent?.getSessionStatus() ?? null });
    } else if (data.type === 'malfuture:agent:call') {
      const toolName = typeof data.tool === 'string' ? data.tool : '';
      const toolArgs =
        data.args && typeof data.args === 'object' && !Array.isArray(data.args)
          ? (data.args as Record<string, unknown>)
          : {};
      void (
        window.__MALFUTURE__?.agent?.invoke(toolName, toolArgs) ??
        Promise.resolve({ ok: false, error: 'Agent bridge not ready' })
      ).then((result) => reply({ result }));
    }
  });

  // Main Animation & Fixed-Timestep Loop
  // Frame time of the last multiplayer HUD status refresh (UI only, never read by the sim)
  let lastNetStatusRefreshAt = -1;
  // What the minimap and overlay were last drawn for under the opaque lobby stage
  let coveredSim: Simulation | null = null;
  ensureFrameLoop = () => {
    if (loopStarted) return;
    loopStarted = true;
    prevTime = performance.now();
    requestAnimationFrame(frame);
  };
  function frame(now: number) {
    requestAnimationFrame(frame);

    const rawFrameMs = Math.max(0, now - prevTime);
    const rawDt = Math.min(rawFrameMs * 0.001, 0.25);
    prevTime = now;

    if (rawDt > 0.0001) {
      const instFps = 1 / rawDt;
      metrics.fps = metrics.fps * 0.9 + instFps * 0.1;
    }

    perfGovernor.recordFrameMs(rawFrameMs);
    const relief = perfGovernor.getReliefState();
    metrics.perfGovernor = relief as PerfGovernorState;
    let reliefChanged = false;
    if (
      relief.level !== lastAppliedReliefLevel ||
      relief.dprCap !== lastAppliedReliefDprCap ||
      relief.dprScale !== lastAppliedReliefDprScale ||
      relief.allowRtGi !== lastAppliedReliefAllowRtGi ||
      relief.shadowCadence !== lastAppliedReliefShadowCadence ||
      relief.maxPointLights !== lastAppliedReliefMaxLights ||
      relief.particleScale !== lastAppliedReliefParticleScale ||
      relief.allowExtraShadows !== lastAppliedReliefAllowExtraShadows
    ) {
      reliefChanged = true;
      lastAppliedReliefLevel = relief.level;
      lastAppliedReliefDprCap = relief.dprCap;
      lastAppliedReliefDprScale = relief.dprScale;
      lastAppliedReliefAllowRtGi = relief.allowRtGi;
      lastAppliedReliefShadowCadence = relief.shadowCadence;
      lastAppliedReliefMaxLights = relief.maxPointLights;
      lastAppliedReliefParticleScale = relief.particleScale;
      lastAppliedReliefAllowExtraShadows = relief.allowExtraShadows;
      renderer?.setPerfRelief({
        level: relief.level,
        dprCap: relief.dprCap,
        dprScale: relief.dprScale,
        maxParticles: relief.maxParticles,
        maxPointLights: relief.maxPointLights,
        ambientTrafficScale: relief.ambientTrafficScale,
        disableRtGi: !relief.allowRtGi,
        shadowSkip: relief.shadowCadence,
        trimAmbientFx: relief.level > 0,
        signageIntervalMs: relief.signageIntervalMs,
        maxEnvLights: relief.maxEnvLights,
        enableWetCurbSsr: relief.enableWetCurbSsr,
        particleScale: relief.particleScale,
        allowExtraShadows: relief.allowExtraShadows,
      });
    }

    if (canvasCssDirty || reliefChanged || (relief.dprCap !== null && relief.dprCap !== lastSyncDprCap)) {
      syncCanvasSize();
    }
    // About once a second while online in a match: no event fires while snapshots stop arriving,
    // so this is what shows STALLED and keeps the RTT current. The HUD writes only changed text.
    if (
      shouldRefreshNetStatus(now, lastNetStatusRefreshAt, {
        online: netSession.isOnline(),
        inMatch: netSession.inMatch,
      })
    ) {
      lastNetStatusRefreshAt = now;
      updateHudNetStatus();
    }
    // The sim's disaster cinematic, or Siege's camera-only Dreadnought Fall: either one takes the camera
    _cinOpts.gameOver = Boolean(sim?.gameOver);
    const activeCin = resolveDisasterCameraTakeover(sim?.disasters, _cinOpts, _cinOut);
    if (activeCin && !wasCinematicActive) {
      cinematicReturnCam = { x: camera.targetX, z: camera.targetZ, height: camera.height };
      disasterCameraPose = beginDisasterCameraPose(camera);
      cameraGlide = null;
      // A camera-only takeover leaves commands live, so the player keeps their pointer and keyboard locks
      if (activeCin.mode === 'cinematic') {
        input.releaseLocks?.();
        input.resetInputState?.();
      }
    } else if (wasCinematicActive && !activeCin) {
      disasterCameraPose = null;
      camera.focusElevation = 0;
      if (cataclysmOverlayEl) {
        cataclysmOverlayEl.classList.remove('is-active');
        cataclysmOverlayEl.hidden = true;
        cataclysmOverlayEl.setAttribute('aria-hidden', 'true');
      }
      if (cinematicReturnCam && sim && !sim.gameOver) {
        cameraGlide = createCameraGlide(
          { x: camera.targetX, z: camera.targetZ, height: camera.height },
          { x: cinematicReturnCam.x, z: cinematicReturnCam.z, height: cinematicReturnCam.height },
          CINEMATIC_RETURN_GLIDE_DURATION_SEC,
          false
        );
      }
      cinematicReturnCam = null;
    }
    if (activeCin && cataclysmOverlayEl) {
      const cinKind = activeCin.kind;
      const cinTitle =
        activeCin.mode === 'camera' && activeCin.label === 'DREADNOUGHT FALL'
          ? t('uiFront.main.cataclysm.dreadnoughtFall', undefined, 'DREADNOUGHT FALL')
          : formatDisasterLabel({ type: cinKind, label: activeCin.label });
      const cinSub =
        activeCin.mode === 'camera'
          ? t(
              'uiFront.main.cataclysm.dreadnoughtSubtitle',
              undefined,
              'ORBITAL DREADNOUGHT ENTERING ATMOSPHERE — CAMERA LOCKED'
            )
          : formatDisasterSubtitle({ type: cinKind, subtitle: activeCin.subtitle });
      if (!wasCinematicActive || cinKind !== lastCinKind) {
        cataclysmOverlayEl.hidden = false;
        cataclysmOverlayEl.setAttribute('aria-hidden', 'false');
        cataclysmOverlayEl.dataset.kind = cinKind;
        cataclysmOverlayEl.classList.add('is-active');
        lastCinKind = cinKind;
      }
      if (cataclysmLabelEl && cinTitle && cinTitle !== lastCinTitle) {
        lastCinTitle = cinTitle;
        cataclysmLabelEl.textContent = cinTitle;
      }
      if (cataclysmSubtitleEl && cinSub && cinSub !== lastCinSubtitle) {
        lastCinSubtitle = cinSub;
        cataclysmSubtitleEl.textContent = cinSub;
      }
    }
    wasCinematicActive = Boolean(activeCin);
    if (!activeCin) {
      lastCinKind = '';
      lastCinTitle = '';
      lastCinSubtitle = '';
    }

    input.update(rawDt);
    if (activeCin) {
      // Written after input every frame, paused or not: pans, zooms, turns and jumps cannot move the view
      if (!disasterCameraPose) disasterCameraPose = beginDisasterCameraPose(camera);
      const takeoverRunning = !uiState.paused && !dialogs.isAnyModalOpen();
      stepDisasterCameraPose(disasterCameraPose, activeCin, camera, rawDt, takeoverRunning);
    } else if (pentad) {
      pentad.tick(rawDt, uiState.paused || dialogs.isAnyModalOpen() || document.hidden);
    } else if (activeIntro && !loadingScreenHoldsIntro && !uiState.paused && !dialogs.isAnyModalOpen()) {
      activeIntro.elapsed += rawDt;
      const tSec = activeIntro.elapsed;
      const pose = sampleCameraPath(activeIntro.path, tSec);
      applyCameraPathPose(camera, pose);

      // 0..1s: fade from black curtain
      const u = clamp(tSec, 0, 1);
      const curtainOpacity = 1 - u * u * (3 - 2 * u);
      introOverlay.setCurtainOpacity(curtainOpacity);

      // 1..4s: render-only power-up wave travelling far -> near along the road the camera follows
      const wave = introWaveAt(tSec, activeIntro.wavePathLength);
      if (wave.weight > 0) {
        renderer?.setIntroPowerWave?.(activeIntro.waveOriginX, activeIntro.waveOriginZ, wave.front, wave.weight);
      } else {
        renderer?.clearIntroPowerWave?.();
      }
      // Day-start grade: dark while the wave runs, released to the map's own time of day by hand-over
      renderer?.setIntroDayGrade?.(introDayGradeAt(tSec, true));

      // Leave the full reading window before the camera hands off to the HUD.
      if (tSec >= INTRO_TITLE_START_SEC) hitIntroTitle(activeIntro);

      // 7.5s: settle on default Yard pose + open ambient music
      if (tSec >= 7.5 && !activeIntro.ambientOpened) {
        activeIntro.ambientOpened = true;
        music.openIntroAmbient({
          mapId: activeIntro.mapId,
          factionId: activeIntro.factionId,
          mapSeed: activeIntro.mapSeed,
          themeMusic: activeIntro.themeMusic,
        });
      }

      // 9.0s: retract letterbox bars & fade HUD in
      if (tSec >= 9.0 && !activeIntro.letterboxRetracted) {
        activeIntro.letterboxRetracted = true;
        introOverlay.retractLetterboxAndShowHud();
        document.body?.classList?.remove('is-match-intro');
        flushDeferredIntroToast();
      }

      if (tSec >= activeIntro.duration) {
        finishMatchIntro(false);
      }
    } else if (cameraTourPath && !uiState.paused && !dialogs.isAnyModalOpen()) {
      cameraTourPath.elapsed += rawDt;
      const tourPose = sampleCameraPath(cameraTourPath.path, cameraTourPath.elapsed);
      applyCameraPathPose(camera, tourPose);
      if (tourPose.done || cameraTourPath.elapsed >= cameraTourPath.path.durationSec) {
        cameraTourPath = null;
      }
    } else if (observerAutoDirector && sim && !uiState.paused && !dialogs.isAnyModalOpen() && !cameraGlide) {
      const target = computeAutoDirectorTarget(
        sim as unknown as Parameters<typeof computeAutoDirectorTarget>[0],
        observerHud.directorState,
        now * 0.001
      );
      if (target) {
        const blend = clamp(1 - Math.exp(-rawDt * 2.2), 0, 1);
        const gx = clamp(target.wx, camera.worldMin, camera.worldMax);
        const gz = clamp(target.wz, camera.worldMin, camera.worldMax);
        camera.goalTargetX = camera.goalTargetX + (gx - camera.goalTargetX) * blend;
        camera.goalTargetZ = camera.goalTargetZ + (gz - camera.goalTargetZ) * blend;
      }
    } else if (cameraGlide) {
      // The glide waits while paused or behind a menu. A locked glide still pins the camera then, so
      // a pan made while paused cannot move the view off the glide's path.
      const glideRunning = !uiState.paused && !dialogs.isAnyModalOpen();
      if ((glideRunning || cameraGlide.locked) && stepCameraGlide(cameraGlide, camera, glideRunning ? rawDt : 0)) {
        if (introSession.introPlaying) {
          completeMatchIntro(false);
        } else {
          cameraGlide = null;
          ftueCoach.onIntroHandover();
        }
      }
    }
    camera.update(rawDt);
    const zoomTrackerIdle =
      introSession.introPlaying ||
      Boolean(activeIntro) ||
      Boolean(cameraTourPath) ||
      Boolean(cameraGlide) ||
      Boolean(activeCin);
    if (zoomTrackerIdle || !dialogs.hasActiveMatch) {
      // Scripted camera moves (intro, tour, glide, cinematic) are never a player zoom
      zoomTrackerBaseline = null;
    } else if (!uiState.paused) {
      const clampedGoalH = clamp(camera.goalHeight, camera.minHeight, camera.maxHeight);
      const trackedChange = nextTrackedZoomHeight(zoomTrackerBaseline, clampedGoalH);
      zoomTrackerBaseline = clampedGoalH;
      if (trackedChange !== null) {
        savedCameraHeight = trackedChange;
      }
      if (Math.abs(savedCameraHeight - lastPersistedCameraHeight) > 0.25) {
        cameraHeightSaveAccum += rawDt;
        if (cameraHeightSaveAccum >= 0.4) {
          cameraHeightSaveAccum = 0;
          lastPersistedCameraHeight = savedCameraHeight;
          saveIntroSettings({ savedCameraHeight });
        }
      } else {
        cameraHeightSaveAccum = 0;
      }
    }
    audio.setListener(camera.targetX, camera.targetZ, camera.height, camera.yaw);
    const activeSimForAmbience = dialogs.hasActiveMatch && sim && !sim.gameOver ? getRenderSim() : null;
    audio.update(
      rawDt,
      activeSeekToken ? null : activeSimForAmbience,
      Boolean(renderer?.ignoreFog),
      uiState.paused || Boolean(replayManager.playback?.paused)
    );
    const ambienceFog = activeSimForAmbience?.fog;
    ambience.update(rawDt, {
      sim: activeSimForAmbience,
      map: activeSimForAmbience?.map ?? null,
      camera,
      isExplored:
        renderer?.ignoreFog || typeof ambienceFog?.isWorldExplored !== 'function'
          ? null
          : (wx: number, wz: number) => ambienceFog.isWorldExplored(wx, wz),
    });
    if (activeSimForAmbience) {
      music.checkLandmarkDiscovery(activeSimForAmbience);
    }
    music.update(rawDt);
    holoComms.renderFrame(rawDt);

    metrics.camX = camera.targetX;
    metrics.camZ = camera.targetZ;
    metrics.camH = camera.height;

    const simT0 = performance.now();
    if (sim && !uiState.paused && !sim.gameOver) {
      if (replayManager.playback) {
        const stepped = replayManager.updatePlayback(rawDt, sim as unknown as ReplaySimLike);
        if (activeSeekToken) {
          discardPendingSimEvents();
        } else if (stepped.length > 0) {
          consumeSelectionSwaps();
          dispatchAudioCues();
        }
        syncReplayBarUi();
      } else if (isSimClockHeld(introSession)) {
        accumulator = 0;
      } else if (netSession.isGuest()) {
        sim.stepNetClient?.(rawDt, netSession.getSnapshotBuffer?.());
        syncDefeatedObserverMode();
        dispatchAudioCues();
      } else {
        stepHostSimTick(rawDt);
        syncDefeatedObserverMode();
        const simWithShake = sim as unknown as {
          cameraShake?: number;
          cameraShakeX?: number;
          cameraShakeZ?: number;
        };
        if ((simWithShake.cameraShake ?? 0) > 0) {
          const activeDis = sim.disasters?.activeDisaster;
          const shockList = sim.disasters?.shockwaves;
          const lastShock = Array.isArray(shockList) && shockList.length > 0 ? shockList[shockList.length - 1] : null;
          const shakeX = simWithShake.cameraShakeX ?? activeDis?.wx ?? lastShock?.x;
          const shakeZ = simWithShake.cameraShakeZ ?? activeDis?.wz ?? lastShock?.z;
          camera.addShake(simWithShake.cameraShake!, shakeX, shakeZ);
          simWithShake.cameraShake = 0;
          simWithShake.cameraShakeX = undefined;
          simWithShake.cameraShakeZ = undefined;
        }
        consumeSelectionSwaps();
        dispatchAudioCues();
        const catActive = Boolean(
          sim.disasters?.activeDisaster ||
          sim.relics?.relics?.some((r) => r && r.carrierId != null) ||
          sim.relics?.ascendance?.active ||
          sim.worldMechanics?.sacredVictory?.active
        );
        if (!music.manualMode && catActive !== lastCataclysmMusic && !uiState.paused && !dialogs.isOpen?.()) {
          lastCataclysmMusic = catActive;
          const exitMode =
            !catActive && (music.sustainedCombatSec >= 1.6 || music.combatHeat >= 6.0) ? 'battle' : 'ambient';
          music.setContext({ mode: catActive ? 'cataclysm' : exitMode });
        }
        if (dialogs.hasActiveMatch && !netSession.isOnline()) {
          autosaveAccum += rawDt;
          if (autosaveAccum >= 10.0) {
            autosaveAccum = 0;
            saveAutosave();
          }
        }
      }

      // Track local Construction Yard damage for holo-comms glitches & voice alerts
      const localTeam = getLocalTeam();
      const localFaction = (localTeam >= 0 ? sim.teams?.[localTeam]?.faction : undefined) || 'ironbloom';
      const yard =
        localTeam >= 0
          ? (sim.buildings || []).find((b) => b && !b.dead && b.hp > 0 && b.team === localTeam && b.type === 'yard')
          : undefined;
      if (yard && !sim.gameOver) {
        hadLocalYard = true;
        const maxHp = Math.max(1, yard.maxHp || BUILDINGS.yard?.hp || 2000);
        const hpRatio = clamp(yard.hp / maxHp, 0, 1);
        if (hpRatio < lastYardHpRatio - 0.005) {
          holoComms.notifyYardDamage(hpRatio, { faction: localFaction, forceOpen: !settings.voicesDisabled });
          if (hpRatio <= 0.25 && lastYardHpRatio > 0.25) {
            voiceOrNotice('yard_critical', localFaction, yard);
          } else {
            voiceOrNotice('yard_under_attack', localFaction, yard);
          }
          if (hpRatio <= 0.5 && lastYardHpRatio > 0.5) {
            triggerAiBanter(localFaction, 'yard_breach', { hpRatio });
          }
        } else if (hpRatio >= 0.99 && lastYardHpRatio < 0.99) {
          holoComms.clearYardDamage();
        }
        lastYardHpRatio = hpRatio;
      } else if (hadLocalYard && localTeam >= 0 && !sim.gameOver && !defeatedObserverActive) {
        hadLocalYard = false;
        lastYardHpRatio = 0;
        holoComms.notifyYardDamage(0, { faction: localFaction, forceOpen: !settings.voicesDisabled });
        voiceOrNotice('yard_lost', localFaction);
      }
    }
    if (netSession.isOnline()) {
      mpStatusAccum += rawDt;
      if (mpStatusAccum >= 0.5) {
        mpStatusAccum = 0;
        updateHudNetStatus();
      }
    }
    metrics.simMs = performance.now() - simT0;

    if (sim && !sim.gameOver && endgameShown) {
      // Host transitioned a Holdout victory into Endless mode: resume guest cleanly.
      if (dialogs.endgameDialog?.open) {
        dialogs.closeAll();
      }
      endgameShown = false;
      defeatSequencePending = false;
      matchHistoryRecorded = false;
      lastFinalizedReplay = null;
      lastFinalizedReplayBytes = null;
      netSession.resetReplayDelivery();
      endScreenDismissed = false;
      setPaused(false);
      dialogs.hasActiveMatch = true;
      music.setContext({ mode: 'ambient', matchOver: false });
      const cueView = (getRenderSim() || sim) as unknown as HudSimLike;
      siegeCueTracker.seedFromSim(cueView);
      doomsdayCueTracker.seedFromSim(cueView);
    }

    if (sim && sim.gameOver && !sim.campaignRuntime && !endgameShown && !defeatSequencePending) {
      const finishedSim = sim;
      // Guests learn the result only from a snapshot that carries it: send it now, unthrottled (a
      // no-op when the frame that ended the match already sent it).
      if (netSession.isHost()) netSession.broadcastSnapshot(finishedSim as unknown as SimulationLike);
      if (!netSession.isOnline()) clearAutosave();
      const localTeam = getLocalTeam();
      const isObserverEndgame = localTeam < 0;
      const playerTeamObj = localTeam >= 0 ? finishedSim.teams?.[localTeam] : null;
      const localFaction = playerTeamObj?.faction || finishedSim.teams?.[0]?.faction || 'ironbloom';
      const resolvedWinner = resolveMatchWinner(finishedSim as unknown as Parameters<typeof resolveMatchWinner>[0]);
      const isVictory =
        !isObserverEndgame &&
        (resolvedWinner.winningTeams.length > 0
          ? resolvedWinner.winningTeams.includes(localTeam)
          : finishedSim.winner === localTeam ||
            Boolean(finishedSim.isAllyTeam?.(localTeam, finishedSim.winner)) ||
            Boolean(playerTeamObj && !playerTeamObj.defeated && finishedSim.winner === playerTeamObj.allianceTeam));
      if (
        !matchHistoryRecorded &&
        !replayManager.playback &&
        !isObserverEndgame &&
        finishedSim.gameMode !== 'tactical_gauntlet'
      ) {
        matchHistoryRecorded = true;
        const aiOpponent = (finishedSim.teams || []).find((t) => t && !t.isHuman && t.id !== localTeam);
        const aiDifficulty =
          aiOpponent?.difficulty || (netSession.isOnline() ? null : currentMatchOpts.difficulty || 'normal');
        recordMatchResult({
          victory: isVictory,
          faction: localFaction,
          difficulty: aiDifficulty,
        });
        dialogs.syncMatchHistoryBadge?.();
      }
      if (replayManager.isRecording()) {
        lastFinalizedReplay = replayManager.stopRecording(
          finishedSim.tick,
          buildReplaySummary(finishedSim as unknown as Parameters<typeof buildReplaySummary>[0])
        );
        if (netSession.isHost()) {
          // Guests ask for the replay at their own game over; answer any that asked already.
          netSession.markMatchOver();
          replayTooLargeWarned = false;
          void sendFinalReplayToPeers(netSession.pendingReplayRequests()).catch(() => {});
        }
      } else if (netSession.isGuest()) {
        netSession.markMatchOver();
        if (!lastFinalizedReplay) netSession.requestReplayFromHost();
      }
      lastCataclysmMusic = false;
      music.setContext({ mode: 'ambient', matchOver: true });
      const st = finishedSim.stats?.[localTeam] || finishedSim.stats?.[0] || {};
      // sim.winner can hold a team id or an alliance id; read the winning teams instead when known.
      const endgameCallsigns = resolvePlayerCallsigns();
      const victoryReasonMap: Record<string, string> = {
        sacred_resonator: t(
          'uiFront.main.victoryReason.sacred_resonator',
          undefined,
          'ALL 3 SACRED RESONATORS HELD TO ASCENDANCE'
        ),
        relic_ascendance: t(
          'uiFront.main.victoryReason.relic_ascendance',
          undefined,
          'SINGULARITY CORE VAULT ASCENDANCE COMPLETE'
        ),
        wonder_ascendance: t(
          'uiFront.main.victoryReason.wonder_ascendance',
          undefined,
          'STAGE 3 WONDER ASCENDANCE COMPLETE'
        ),
        siege_holdout: t(
          'uiFront.main.victoryReason.siege_holdout',
          undefined,
          'ALL HOLDOUT WAVES REPELLED — CITADEL SECURED'
        ),
        siege_defeat: t(
          'uiFront.main.victoryReason.siege_defeat',
          undefined,
          'CITADEL DEFENSES OVERRUN BY WAVE ASSAULT'
        ),
        citadel_fallen: t(
          'uiFront.main.victoryReason.citadel_fallen',
          undefined,
          'CITADEL INNER KEEP DESTROYED — ATTACKER VICTORY'
        ),
        attackers_eliminated: t(
          'uiFront.main.victoryReason.attackers_eliminated',
          undefined,
          'ALL ATTACKING FORCES ELIMINATED — CITADEL HELD'
        ),
        orbital_relief: t(
          'uiFront.main.victoryReason.orbital_relief',
          undefined,
          'ORBITAL RELIEF ARRIVED — CITADEL SECURED'
        ),
        gauntlet_victory: t(
          'uiFront.main.victoryReason.gauntlet_victory',
          undefined,
          'PRIMARY OBJECTIVES COMPLETE — SECTOR NEUTRALIZED'
        ),
        gauntlet_defeat: t(
          'uiFront.main.victoryReason.gauntlet_defeat',
          undefined,
          'ALL STRIKE OPERATIVES LOST IN SECTOR'
        ),
      };
      const endgameMapId = finishedSim.map?.id || currentMatchOpts.mapId || '';
      const endgameMapName = endgameMapId
        ? getLocalizedMapName(endgameMapId, MAPS[endgameMapId]?.name || endgameMapId)
        : t('uiFront.main.sectorFallback', undefined, 'Sector');
      const isSiegeMatch = finishedSim.gameMode === 'siege_protocol';
      const isMonolithMatch = finishedSim.gameMode === 'monolith_siege';
      const isGauntletMatch = finishedSim.gameMode === 'tactical_gauntlet';
      const msState =
        isMonolithMatch && typeof finishedSim.monolithSiege?.getState === 'function'
          ? finishedSim.monolithSiege.getState()
          : null;
      const wsSnap =
        isSiegeMatch && typeof finishedSim.waveSurvival?.getSnapshot === 'function'
          ? finishedSim.waveSurvival.getSnapshot()
          : null;
      const tgState =
        isGauntletMatch && typeof finishedSim.tacticalGauntlet?.getState === 'function'
          ? finishedSim.tacticalGauntlet.getState()
          : null;
      const canContinueEndless = Boolean(
        isSiegeMatch &&
        isVictory &&
        !isObserverEndgame &&
        !replayManager.playback &&
        finishedSim.siegeConfig?.variant !== 'endless' &&
        (!netSession.isOnline() || netSession.isHost())
      );
      const front = currentFront();
      const nextDistrict = nextOrbitalMap(endgameMapId);
      const endgamePayload = {
        ...(front
          ? {
              orbitalFront: {
                nextMapName: getLocalizedMapName(nextDistrict, MAPS[nextDistrict]?.name ?? nextDistrict),
                dispatch: crossingReport(endgameMapId, isVictory),
                onCommandDesk: () => {
                  setPaused(true);
                  void showCampaignDesk(front.command);
                },
              },
            }
          : {}),
        victory: isVictory,
        observerMode: isObserverEndgame,
        gameMode: finishedSim.gameMode,
        isReplayPlayback: Boolean(replayManager.playback),
        canContinueEndless,
        gauntletStats:
          isGauntletMatch && tgState
            ? (() => {
                const gCfg = normalizeGauntletConfig(tgState.config);
                const opMeta = MAPS[gCfg.operationId];
                const cpList = Array.isArray(tgState.checkpoints) ? tgState.checkpoints : [];
                return {
                  operationId: gCfg.operationId,
                  operationName: t(
                    `maps.${gCfg.operationId}.shortName`,
                    undefined,
                    opMeta?.shortName || getLocalizedMapName(gCfg.operationId, opMeta?.name || gCfg.operationId)
                  ),
                  loadout: gCfg.loadout,
                  difficulty: (gCfg.difficulty === 'hard' || gCfg.difficulty === 'brutal'
                    ? gCfg.difficulty
                    : 'standard') as 'standard' | 'hard' | 'brutal',
                  victory: isVictory,
                  medal: isVictory ? tgState.medal || 'bronze' : null,
                  medalBreakdown: tgState.medalBreakdown ?? null,
                  elapsedSec: tgState.elapsedSec ?? finishedSim.time ?? 0,
                  squadAlive: tgState.aliveSquadCount ?? 0,
                  squadInitial: tgState.initialSquadCount ?? 1,
                  preservationPct: tgState.preservationPct ?? 100,
                  parGoldSec: gCfg.medalThresholds?.goldMaxTimeSec,
                  primaryCompleted: tgState.primaryCompleted ?? 0,
                  primaryTotal: tgState.primaryTotal ?? 0,
                  secondaryCompleted: tgState.secondaryCompleted ?? 0,
                  secondaryTotal: tgState.secondaryTotal ?? 0,
                  checkpointsClaimed: cpList.filter((c) => Boolean(c.reached)).length,
                  checkpointsTotal: cpList.length,
                  score: tgState.medalBreakdown?.score ?? 0,
                };
              })()
            : null,
        monolithStats:
          isMonolithMatch && msState
            ? {
                role: isObserverEndgame
                  ? ('observer' as const)
                  : playerTeamObj?.siegeRole === 'attacker'
                    ? ('attacker' as const)
                    : ('defender' as const),
                victory: isVictory,
                victoryReason: finishedSim.victoryReason || null,
                elapsedSec: msState.elapsedSec,
                siegeDurationSec: msState.siegeDurationSec,
                clockRemainingSec: msState.clockRemainingSec,
                reliefArrived: msState.reliefArrived,
                citadelTier: msState.citadelTier,
                citadelHpRemaining: msState.integrity.totalHp,
                citadelMaxHp: msState.integrity.totalMaxHp,
                citadelHpPct: msState.integrity.totalPct,
                outerBaileyStanding: msState.integrity.outerBaileyStanding,
                outerBaileyTotal: msState.integrity.outerBaileyTotal,
                innerKeepStanding: msState.integrity.innerKeepStanding,
                innerKeepTotal: msState.integrity.innerKeepTotal,
                phase: msState.integrity.phase,
                firstOuterBreachAtSec: msState.firstOuterBreachAtSec,
                firstInnerBreachAtSec: msState.firstInnerBreachAtSec,
              }
            : null,
        siegeStats:
          isSiegeMatch && wsSnap
            ? {
                mapId: finishedSim.map?.id || currentMatchOpts.mapId || 'bastion_caldera',
                wavesCleared: wsSnap.ledger?.wavesCleared ?? 0,
                targetWaves: wsSnap.targetWaves ?? null,
                survivalTimeSec: wsSnap.ledger?.survivalTimeSec ?? finishedSim.time ?? 0,
                score: wsSnap.score ?? wsSnap.ledger?.totalScore ?? 0,
                bossesDestroyed: wsSnap.ledger?.bossesDestroyed ?? 0,
                unitsKilled: wsSnap.ledger?.kills ?? 0,
                wreckageReclaimed: wsSnap.ledger?.wreckageReclaimed ?? 0,
                earlyClearBonus: wsSnap.ledger?.earlyClearBonus ?? 0,
                peakIncomePerMin: (wsSnap.ledger as { peakIncomePerMin?: number } | undefined)?.peakIncomePerMin ?? 0,
                variant: finishedSim.siegeConfig?.variant || 'endless',
                difficulty: finishedSim.siegeConfig?.difficulty || 'standard',
                ledger: wsSnap.ledger ?? null,
              }
            : null,
        canRematch: canOfferSoloRematch({
          online: netSession.isOnline(),
          multiplayer: currentMatchWasMultiplayer,
          replayPlayback: Boolean(replayManager.playback),
          observer: isObserverEndgame,
        }),
        reason: finishedSim.victoryReason ? victoryReasonMap[finishedSim.victoryReason] || undefined : undefined,
        mapName: endgameMapName,
        canExportReplay: Boolean(
          netSession.isGuest()
            ? lastFinalizedReplay
            : (!replayManager.playback && replayManager.getCommandCount() > 0) || lastFinalizedReplay
        ),
        defaultReplayTitle:
          lastFinalizedReplay?.header?.title ||
          `${(finishedSim.teams || [])
            .map((t) => t.name)
            .slice(0, 2)
            .join(' vs ')} — ${endgameMapName}`,
        stats: {
          duration: finishedSim.time,
          creditsHarvested: st.earned || st.harvested || 0,
          unitsTrained: st.unitsBuilt || 0,
          enemiesDestroyed: st.kills || 0,
          buildingsBuilt: st.buildingsBuilt || 0,
          unitsLost: st.unitsLost || 0,
        },
        localTeam,
        teams: (finishedSim.teams || []).map((t) => ({
          id: t.id,
          faction: t.faction,
          callsign: t.isHuman ? endgameCallsigns[t.id] || null : null,
          allianceTeam: t.allianceTeam,
          ...(t.siegeRole ? { siegeRole: t.siegeRole } : {}),
          ...(t.isHostileTeam ? { isHostileTeam: true } : {}),
          colorIndex: t.colorIndex,
          isHuman: Boolean(t.isHuman),
          isWaveDirector: Boolean(t.isWaveDirector),
          defeated: Boolean(t.defeated),
          kills: finishedSim.stats?.[t.id]?.kills || 0,
          unitsBuilt: finishedSim.stats?.[t.id]?.unitsBuilt || 0,
        })),
      };

      const presentEndgame = () => {
        if (endgameShown) return;
        endgameShown = true;
        defeatSequencePending = false;
        syncWebMcp();
        syncWakeLockWanted();
        audio.clearAnnouncements?.({ stopActive: true, fadeOutSec: 0.05 });
        const signoff = endgameSignoffCue({
          playback: Boolean(replayManager.playback),
          observer: isObserverEndgame,
          victory: isVictory,
        });
        if (signoff) audio.playAnnouncement?.(signoff, localFaction);
        dialogs.openEndgame(endgamePayload);
        if (dialogs.btnEndgameNewSeed?.hidden === false && !currentFront()) {
          newSeedRematch.prepare({ ...currentMatchOpts, ...dialogs.getSkirmishOptions() });
        }
        updateNotice?.syncVisibility();
        const allTrackedPlaces = new Set([...placeKillsByName.keys(), ...placeLossesByName.keys()]);
        const placeKillCounts = [...allTrackedPlaces]
          .map((placeName) => ({
            placeName,
            kills: placeKillsByName.get(placeName) ?? 0,
            losses: placeLossesByName.get(placeName) ?? 0,
          }))
          .sort((a, b) => b.kills * 2 + b.losses - (a.kills * 2 + a.losses))
          .slice(0, 6);
        const debriefSummary = {
          victory: isVictory,
          faction: localFaction,
          mapName: endgameMapName,
          // Only the places with counts (top six), not every place on the map.
          placeNames: placeKillCounts.map((p) => p.placeName),
          placeKillCounts,
          durationSec: finishedSim.time || 0,
          victoryReason: endgamePayload.reason || finishedSim.victoryReason || undefined,
          teams: endgamePayload.teams,
          creditsHarvested: st.earned || st.harvested || 0,
          unitsTrained: st.unitsBuilt || 0,
          enemiesDestroyed: st.kills || 0,
          buildingsBuilt: st.buildingsBuilt || 0,
          unitsLost: st.unitsLost || 0,
        };
        if (settings.localAiEnabled) {
          void localAi.generateOrbitalDebrief(debriefSummary).then((debrief) => {
            if (dialogs.endgameDialog?.open) {
              dialogs.setEndgameDebrief({ ...debrief } as EndgameDebriefData);
            }
          });
        } else {
          // On-device AI off: the offline debrief still fills the grade ring and the text (#142).
          dialogs.setEndgameDebrief({ ...buildDeterministicOrbitalDebrief(debriefSummary) } as EndgameDebriefData);
        }
      };

      if (!isVictory && !isObserverEndgame && !defeatedObserverActive && !replayManager.playback) {
        defeatSequencePending = true;
        audio.clearAnnouncements?.({ stopActive: true, fadeOutSec: 0.06 });
        holoComms.playSignalLossDefeat({
          faction: localFaction,
          durationMs: 2200,
          onComplete: presentEndgame,
        });
      } else {
        presentEndgame();
      }
    }

    const wasFrozen = frameHold.frozen;
    const wasDebriefSettled = frameHold.debriefSettled;
    // The next track starts whenever its file is ready, also in a pause.
    const musicShown = getHudMusicState();
    // Only frozen pictures need a change signature. Reuse the same
    // storage even for large selections and compare ids without hashing.
    if (uiState.paused || sim?.gameOver) {
      frameState[0] = sim;
      frameState[1] = sim?.tick;
      frameState[2] = uiState.paused;
      frameState[3] = uiState.mode;
      frameState[4] = uiState.placement.active;
      frameState[5] = uiState.selectedMapObject;
      frameState[6] = uiState.selectedIds.length;
      frameState[7] = dialogsRef?.isAnyModalOpen?.();
      frameState[8] = isObserving();
      frameState[9] = povTeam;
      frameState[10] = renderer?.ignoreFog;
      frameState[11] = renderer?._shadersReady;
      frameState[12] = relief.level;
      frameState[13] = musicShown?.title;
      frameState[14] = musicShown?.mode;
      frameState[15] = gameCanvas!.width;
      frameState[16] = gameCanvas!.height;
      frameState[17] = cachedCanvasCssW;
      frameState[18] = cachedCanvasCssH;
      frameState[19] = window.devicePixelRatio;
      frameState.length = 20 + uiState.selectedIds.length;
      for (let i = 0; i < uiState.selectedIds.length; i++) frameState[20 + i] = uiState.selectedIds[i];
    }
    const drawFrame = frameHold.step({
      now,
      paused: uiState.paused,
      debriefOpen: Boolean(sim?.gameOver && dialogs?.endgameDialog?.open),
      live:
        netSession.isOnline() ||
        Boolean(activeSeekToken) ||
        Boolean(campaignFilm?.showing) ||
        (import.meta.env.DEV && devReviewActive),
      animating: uiState.orderMarkers.length > 0 || uiState.marquee.active || Boolean(renderer?.catchingUp),
      view: camera.viewProj,
      state: frameState,
    });
    const covered = Boolean(dialogs?.lobbyStage?.covering);
    // The lobby is where relief recovers between matches, so it stays on the record.
    perfGovernor.setHeld(frameHold.frozen && !covered);
    if (sim && !covered && !frameHold.frozen && !activeIntro) graphicsNotice.observe(rawFrameMs, relief.level);
    if (frameHold.frozen !== wasFrozen) document.body.classList.toggle('is-picture-held', frameHold.frozen);
    if (frameHold.debriefSettled !== wasDebriefSettled) {
      document.body.classList.toggle('is-debrief-settled', frameHold.debriefSettled);
    }

    const renderT0 = performance.now();
    if (sim) {
      // Observers with a fog POV render through a view of the sim; everyone else renders the sim.
      const renderSim = getRenderSim() || sim;
      const timeSec = import.meta.env.DEV && devReviewActive ? REVIEW_FIXED_TIME_SEC : frameHold.timeSec(now);
      const simTick = sim.tick ?? -1;
      const tickChanged = simTick !== lastFrameSimTick;
      if (tickChanged) {
        lastFrameSimTick = simTick;
        recordPlaceCombatStats(sim, getLocalTeam());
      }

      const modalOpen = Boolean(dialogsRef?.isAnyModalOpen?.());
      let hoverWorld: { wx: number; wy?: number; wz: number; active: boolean } | null = null;
      if (
        !modalOpen &&
        (input.pointerInside || input.isPointerLocked()) &&
        !(input.isPointerOverHud?.() ?? input._isHudOrModalAtVirtualCursor?.())
      ) {
        const hw = input.screenToWorld(input.pointerClientX, input.pointerClientY);
        if (hw && Number.isFinite(hw.wx) && Number.isFinite(hw.wz)) {
          renderHoverWorld.wx = hw.wx;
          renderHoverWorld.wy = hw.wy;
          renderHoverWorld.wz = hw.wz;
          renderHoverWorld.active = true;
          hoverWorld = renderHoverWorld;
        }
      }
      renderSelectedIds.clear();
      for (let i = 0; i < uiState.selectedIds.length; i++) {
        renderSelectedIds.add(uiState.selectedIds[i]);
      }
      Object.assign(renderUiStateObj, uiState);
      renderUiStateObj.selectedIds = renderSelectedIds;
      renderUiStateObj.placement = uiState.placement.active ? uiState.placement : null;
      renderUiStateObj.hoverWorld = hoverWorld;
      renderUiStateObj.modalOpen = modalOpen;
      // The canvas has no border or padding. Match clientWidth's integer
      // CSS pixels without forcing layout between the render passes.
      renderUiStateObj.canvasCssWidth = Math.round(cachedCanvasCssW);
      const alpha = uiState.paused ? 1 : clamp(accumulator / SIM_DT, 0, 1);

      let hasBreakingEvent = false;
      if (tickChanged) {
        const brs = sim.worldMechanics?.bridges;
        let destroyedBridgesNow = 0;
        if (brs) {
          for (let i = 0; i < brs.length; i++) {
            if (brs[i]?.state === 'destroyed') destroyedBridgesNow++;
          }
        }
        const disasterNow = String(
          (sim.disasters as { activeDisaster?: { type?: string } | null } | undefined)?.activeDisaster?.type ?? ''
        );
        const rels = sim.relics?.relics;
        let relicsNow = 0;
        if (rels) {
          for (let i = 0; i < rels.length; i++) {
            const st = rels[i]?.socketTeam;
            if (st != null && Number(st) >= 0) relicsNow++;
          }
        }
        hasBreakingEvent =
          destroyedBridgesNow !== lastDestroyedBridgeCount ||
          disasterNow !== lastTickerDisaster ||
          relicsNow !== lastCapturedRelics;
        if (hasBreakingEvent) {
          lastDestroyedBridgeCount = destroyedBridgesNow;
          lastTickerDisaster = disasterNow;
          lastCapturedRelics = relicsNow;
        }
      }
      if (
        !uiState.paused &&
        ((hasBreakingEvent && timeSec - lastTickerRefreshSec >= 6) || timeSec - lastTickerRefreshSec >= 22)
      ) {
        refreshSectorNewsTicker(sim, timeSec);
      }
      if (drawFrame && renderer && (simTick !== lastSignageExtractTick || now * 0.001 - lastSignageExtractSec >= 0.1)) {
        lastSignageExtractTick = simTick;
        lastSignageExtractSec = now * 0.001;
        const signageState = extractSignageStateFromSim(
          renderSim,
          renderer._envUniforms,
          timeSec,
          resolvePlayerCallsigns()
        );
        const activeTickerLine =
          sectorNewsHeadline ||
          (sectorNewsBatchLines.length > 0
            ? sectorNewsBatchLines[Math.floor(timeSec / 14) % sectorNewsBatchLines.length]
            : '');
        if (activeTickerLine) {
          signageState.newsHeadline = activeTickerLine;
        }
        // Ad and shop tiles of the live atlas show the batch's slogans and shop names in turn. An empty
        // string clears the last match's line, which the atlas would otherwise keep.
        signageState.adSlogan =
          sectorAdSlogans.length > 0 ? sectorAdSlogans[Math.floor(timeSec / 20) % sectorAdSlogans.length] : '';
        signageState.shopName =
          sectorShopNames.length > 0 ? sectorShopNames[Math.floor(timeSec / 30) % sectorShopNames.length] : '';
        renderer.updateSignageState?.(signageState);
      }
      // While seeking or showing the story, both the battlefield and its
      // minimap are hidden. Only the active view owns the WebGL canvas.
      // Drawn once for each new match, so the minimap is ready when the stage lifts.
      const drawMaps = drawFrame && (!covered || coveredSim !== sim);
      coveredSim = covered ? sim : null;
      if (drawFrame && !activeSeekToken && !campaignFilm?.render()) {
        // The opaque lobby stage hides the canvas: skip the 3D pass so the lobby entrance keeps the GPU.
        if (!dialogs?.lobbyStage?.covering) {
          renderer?.render(
            pentad?.scenery ?? (cityFrame(sim, renderSim) as unknown as RenderSimulationLike),
            camera as unknown as RenderCameraLike,
            renderUiStateObj as unknown as RenderUiStateLike,
            timeSec,
            alpha
          );
        }
        if (drawMaps) {
          minimap.render(
            renderSim as unknown as MinimapSimLike,
            camera as unknown as MinimapCameraLike,
            sim.time ?? timeSec,
            minimapViewOptions(isObserving(), povTeam, Boolean(renderer?.ignoreFog))
          );
        }
      }
      uiState.observerPovTeam = isObserving() ? povTeam : null;
      (uiState as Record<string, unknown>).ignoreFog = Boolean(renderer?.ignoreFog);
      ftueCoach.update(sim as unknown as FtueSimLike, {
        paused: uiState.paused,
        modalOpen,
        introHeld: isOpeningCameraHeld() || loadingScreenHoldsIntro,
        dt: rawDt,
      });
      uiState.ftueTarget = ftueCoach.getActiveObjectiveTarget();
      (metrics as Record<string, unknown>).audioTelemetry = uiState.showDebug
        ? (audio.getAudioTelemetry?.() ?? null)
        : null;
      if (drawFrame) hud.update(renderSim as unknown as HudSimLike, uiState, metrics, musicShown);
      legendHud.sync(
        sim,
        getLocalTeam(),
        uiState.selectedIds,
        !modalOpen &&
          !isObserving() &&
          !sim.gameOver &&
          !uiState.paused &&
          !isOpeningCameraHeld() &&
          !loadingScreenHoldsIntro
      );
      campaignSession?.syncFrame(sim, rawDt);
      if (observerHud?.active) {
        const pbState = replayManager.playback ? replayManager.playback.getState() : null;
        const obsSig = `${simTick}|${observerHud.activeTab}|${observerHud.povMode}|${observerHud.graphMetric}|${observerHud.casterVisible ? 1 : 0}|${pbState ? `${pbState.paused ? 1 : 0}:${pbState.seeking ? 1 : 0}:${pbState.seekTargetTick}:${pbState.speed}:${pbState.ended ? 1 : 0}:${pbState.currentTick}:${pbState.totalTicks}` : ''}|${sim.winner ?? ''}`;
        if (obsSig !== lastObserverHudSig) {
          lastObserverHudSig = obsSig;
          observerHud.update(
            sim as unknown as Parameters<typeof observerHud.update>[0],
            pbState,
            replayManager.playback?.replay?.summary?.events || []
          );
        }
      } else if (lastObserverHudSig) {
        lastObserverHudSig = '';
      }
      if (drawMaps) {
        hud.renderOverlay(
          renderSim as unknown as HudSimLike,
          camera,
          uiState,
          timeSec,
          cachedCanvasCssW,
          cachedCanvasCssH,
          now * 0.001
        );
      }
    }
    if (drawFrame) metrics.renderMs = performance.now() - renderT0;
  }

  // Stage 4: Initialize background match & city glow map
  bootSplash.setStage(84, t('uiFront.boot.stage.terrain', undefined, 'GENERATING SECTOR TERRAIN & CITY GLOW'));
  await nextFrame();
  let deepLinkReplayHandled = false;
  let startsBackdrop = false;
  if (replayParam) {
    deepLinkReplayHandled = true;
    await bootSplash.complete({ instant: true });
    document.body?.classList?.remove('in-lobby');
    try {
      const resp = await getApiFetch()(`/api/replays?id=${encodeURIComponent(replayParam)}`);
      if (!resp.ok) {
        throw new Error(
          resp.status === 404
            ? t('uiFront.main.replayNotFoundExpired', undefined, 'Replay not found or expired.')
            : `HTTP ${resp.status}`
        );
      }
      const buf = await resp.arrayBuffer();
      const replayData = await replayManager.importReplayData(buf);
      try {
        window.history.replaceState(null, '', `/r/${encodeURIComponent(replayParam)}`);
      } catch {
        // Ignore history restrictions in sandboxed frames
      }
      startReplayPlayback(replayData, { pausedForBriefing: true });
      syncCanvasSize();
      bootSplash.syncAudio(music.getState());
      observerHud.showBriefingCard(replayData, {
        onWatch: () => {
          unlockAudio();
          const pb = replayManager.playback;
          if (pb) {
            pb.play();
            setPaused(false);
            syncReplayBarUi();
          }
          updateNotice?.syncVisibility();
        },
        onLobby: () => {
          stopReplayPlayback();
          setPaused(true);
          document.body?.classList?.add('in-lobby');
          dialogs.openSkirmish({ isPauseMenu: false, currentlyPaused: true, settings });
          updateNotice?.syncVisibility();
        },
      });
      updateNotice?.syncVisibility();
    } catch (err) {
      const reason = getErrMsg(err) || t('uiFront.main.replayLoadFailed', undefined, 'Failed to load replay.');
      // On a phone the gate comes back here; it shows the reason the replay did not load.
      spectatorBypass.end(t('uiFront.main.replayCouldNotLoad', { reason }, `Replay could not load: ${reason}`));
      startSkirmish({ ...currentMatchOpts, startPaused: true });
      dialogs.hasActiveMatch = false;
      syncCanvasSize();
      observerHud.showBriefingError(reason, () => {
        observerHud.exit();
        document.body?.classList?.add('in-lobby');
        dialogs.openSkirmish({ isPauseMenu: false, currentlyPaused: true, settings });
        updateNotice?.syncVisibility();
      });
      updateNotice?.syncVisibility();
    }
  } else if (import.meta.env.DEV && devReviewUrlOpts?.enabled) {
    const poses = window.__MALFUTURE__?.review?.loadMap({
      mapId: devReviewUrlOpts.mapId,
      seed: devReviewUrlOpts.seed,
      timeOfDay: devReviewUrlOpts.timeOfDay,
      hideHud: devReviewUrlOpts.hideHud,
    });
    if (devReviewUrlOpts.pose && poses) {
      const idx = /^\d+$/.test(devReviewUrlOpts.pose) ? Number(devReviewUrlOpts.pose) : devReviewUrlOpts.pose;
      window.__MALFUTURE__?.review?.applyPose(idx);
    }
    bootSplash.syncAudio(music.getState());
  } else {
    startsBackdrop = !externalMatchStarted;
  }

  // Stage 5: Calibrate audio, autosave banner, start render loop & open Skirmish Lobby after boot crossfade
  bootSplash.setStage(96, t('uiFront.boot.stage.calibrating', undefined, 'CALIBRATING AUDIO & COMMAND LOBBY'));
  const startButton = async () => {
    if (joinParam) return;
    await bootSplash.offered;
    await nextFrame();
    await nextFrame();
  };
  const underSplash = (async () => {
    if (startsBackdrop) {
      // Nobody sees this match: the splash covers it, and then the lobby stage does. So it makes way for the start
      // button, before it begins or half way through.
      if (!bootSplash.waitMs) await startButton();
      if (!externalMatchStarted) {
        startSkirmish({ ...currentMatchOpts, startPaused: true, readyMap: openingMap, behindLobby: true });
        dialogs.hasActiveMatch = false;
        syncWebMcp();
        updateNotice.syncVisibility();
        syncCanvasSize();
        bootSplash.syncAudio(music.getState());
      }
      await startButton();
    }
    const bootAutosave = await getAutosaveSummary();
    dialogs.setAutosaveInfo?.(bootAutosave);
    notifyAutosaveRefused();
    void localAi.getStatus().then((st) => dialogs.setLocalAiStatus?.(st));
    ensureFrameLoop();
    await nextFrame();

    // The lobby opens on the last solo setup; the boot match above has already written its own into the lobby.
    if (
      shouldRestoreSkirmishSetup({
        joining: Boolean(joinParam),
        externalMatch: externalMatchStarted,
        lobbyRole: dialogs.mpState?.role,
      })
    ) {
      const storedSetup = loadSkirmishSetup();
      if (storedSetup) dialogs.setSkirmishOptions(skirmishSetupToOptions(storedSetup));
    }
    if (!externalMatchStarted && !deepLinkReplayHandled) {
      document.body?.classList?.add('in-lobby');
      // Raise the lobby stage under the splash before it can fade: the splash then crossfades onto
      // the lobby key art, never onto the battlefield behind it.
      dialogs.lobbyStage.raise();
      void dialogs.loadPresetCardsAfterScene();
      renderer?.bakeFactionIconsWhenIdle(currentMatchOpts.playerFaction || 'ironbloom', showFactionIcons);
    }
    packModelsWhenIdle(models);
  })();
  if (deepLinkReplayHandled) await underSplash;
  else await bootSplash.complete({ instant: Boolean(joinParam) || externalMatchStarted, until: underSplash });
  if (!externalMatchStarted && !deepLinkReplayHandled) {
    syncLobbyChrome();
    dialogs.openSkirmish({ isPauseMenu: false, currentlyPaused: true, settings });
    if (joinParam) {
      dialogs.openMultiplayerJoin?.(joinParam);
      let storedCallsign = '';
      try {
        storedCallsign = (localStorage.getItem('malfuture_callsign') || '').trim();
      } catch {
        // Ignore storage failures
      }
      const callsign = (dialogs.mpCallsignInput?.value || storedCallsign || 'Commander').trim() || 'Commander';
      void netSession
        .join(joinParam, callsign)
        .then(() => {
          dialogs.syncMultiplayerState?.(buildUiNetState());
          updateHudNetStatus();
          syncWebMcp();
        })
        .catch((err) => {
          hudRef?.showToast?.(
            getErrMsg(err) || t('uiFront.main.autoJoinFailed', { code: joinParam }, `Unable to auto-join ${joinParam}`),
            3600
          );
        });
    }
  }
}

function initApp() {
  try {
    activeUserHudScale = loadStoredSettings().hudScale;
  } catch {
    activeUserHudScale = 1;
  }
  syncViewportUiScale();
  window.addEventListener('resize', syncViewportUiScale);
  const mobileGate = document.getElementById('mobile-gate');
  const mobileSpectateBtn = document.getElementById('mobile-spectate-btn');
  const mobileGateNotice = document.getElementById('mobile-gate-notice');
  const phoneCard = takePhoneCard();
  phoneCard.game = {
    say: (key, english) => t(key, undefined, english),
    spectate: () => spectatorBypass.start(),
  };

  const mq = window.matchMedia(PHONE_CARD_QUERY);
  let gameBooted = false;
  let dialogSuspendedByGate: HTMLDialogElement | null = null;

  const suspendOpenModalsForGate = () => {
    const openModals = Array.from(document.querySelectorAll<HTMLDialogElement>('dialog[open]')).filter((d) =>
      d.matches(':modal')
    );
    if (!openModals.length) return;
    // Remember the topmost modal so widening back above 960px restores the lobby or dialog cleanly.
    dialogSuspendedByGate = openModals[openModals.length - 1];
    for (const d of openModals) {
      try {
        d.dataset.gateSuspended = 'true';
        d.close();
      } catch {
        delete d.dataset.gateSuspended;
      }
    }
  };

  const restoreSuspendedModal = () => {
    const d = dialogSuspendedByGate;
    dialogSuspendedByGate = null;
    if (!d || !d.isConnected || d.open) return;
    try {
      d.showModal();
    } catch {
      // Ignore if another modal took precedence
    }
  };

  const syncGateState = (matches: boolean) => {
    // The gate stylesheet holds on narrow screens unless this class is set.
    document.documentElement.classList.toggle('spectate-bypass', spectatorBypass.active);
    syncViewportUiScale();
    const blocked = matches && !spectatorBypass.active;
    if (mobileGate) {
      mobileGate.setAttribute('aria-hidden', blocked ? 'false' : 'true');
    }
    if (blocked) {
      // Close any open modal dialog so hiding it with CSS cannot leave #mobile-gate inert.
      suspendOpenModalsForGate();
      if (gameBooted) {
        window.__MALFUTURE__?.pauseForViewport?.();
      }
    } else if (!gameBooted) {
      gameBooted = true;
      main().catch((err) => {
        console.error('MALFUTURE boot error:', err);
        document.body?.classList?.remove('is-booting');
        const splash = document.getElementById('boot-splash');
        if (splash) splash.hidden = true;
      });
    } else {
      restoreSuspendedModal();
    }
  };

  spectatorBypass.onChange = (bypass) => {
    if (!bypass.active) {
      // Once ended, the share link has done its job: the spectate button is not offered again.
      if (mobileSpectateBtn) mobileSpectateBtn.hidden = true;
      if (mobileGateNotice) {
        mobileGateNotice.textContent = bypass.notice;
        mobileGateNotice.hidden = !bypass.notice;
      }
      if (mq.matches) {
        // The way out may open a modal (the lobby) right after this; the gate hides it, and a
        // hidden modal would leave the gate inert. Close it once it has opened.
        setTimeout(() => {
          if (spectatorBypass.active || !mq.matches) return;
          for (const d of document.querySelectorAll<HTMLDialogElement>('dialog[open]')) {
            if (d.matches(':modal')) d.close();
          }
        }, 0);
      }
    }
    syncGateState(bypass.active ? false : mq.matches);
  };

  if (phoneCard.spectating) spectatorBypass.start();
  else syncGateState(mq.matches);
  if (typeof mq.addEventListener === 'function') {
    mq.addEventListener('change', (e) => syncGateState(e.matches));
  } else if (typeof mq.addListener === 'function') {
    mq.addListener((e) => syncGateState(e.matches));
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initApp, { once: true });
} else {
  initApp();
}
