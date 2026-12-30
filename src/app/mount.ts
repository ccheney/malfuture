import { loadAgentFor, agentOrdersAllowed } from '../net/agentPolicy.js';
import { offerSoloDefeat, SoloDefeatDialog } from '../ui/soloDefeat.js';
import { createGL, uploadMesh, type CpuMeshInput } from '../engine/gl.js';
import { ComicRenderer, startRendererPrograms } from '../engine/renderer.js';
import { packModelsWhenIdle } from '../engine/render/modelMeshes.js';
import { setImpactFrameReducedMotion } from '../engine/render/postProcess.js';
import { setRenderFxSeeking } from '../engine/render/particlePool.js';
import {
  computeVertexBounds,
  type ModelLibraryLike,
  type RenderSimulationLike,
  type UploadedMeshLike,
} from '../engine/render/programsAndBuffers.js';
import { sanitizeCallsignForSignage } from '../engine/htmlSignageAtlas.js';
import { keepTrying } from '../engine/pageLoader.js';
import { graphicsChipKind, readRendererName } from '../engine/graphicsChip.js';
import { PerfGovernor } from '../engine/perfGovernor.js';
import { FrameHold, wakeOnEvents } from '../engine/frameHold.js';
import { WakeLockManager } from '../engine/wakeLock.js';
import { CombatClusters } from '../engine/acoustics/clusters.js';
import { MovementAudio } from '../engine/movementAudio.js';
import { AudioEngine } from '../engine/audio.js';
import { isAlertForViewer, shouldPlayHudStrategySfx } from '../game/visibilityHelpers.js';
import { AmbienceAudioEngine } from '../engine/ambienceAudio.js';
import { MusicEngine } from '../engine/music.js';
import { installCampaignFilm } from '../ui/campaignFilm.js';
import { openPentad } from '../ui/pentadOpening.js';
import { buildPentadSkirmish, nextOrbitalMap, PENTAD_SKIRMISH_MAP_ID } from '../game/campaign/finale/pentadSkirmish.js';
import { orbitalFrontFor, type OrbitalFront } from '../game/campaign/finale/orbitalFront.js';
import { Camera, CAMERA_DEFAULTS } from '../engine/camera.js';
import { applyCameraPathPose, type CameraPath, type CameraPose } from '../engine/cameraPath.js';
import { INTRO_STINGER_SKIP_FADE_SEC } from '../engine/introTimeline.js';
import type { DisasterCameraPose, DisasterCameraTakeover } from '../engine/disasterCamera.js';
import { canCancelCameraGlide, isCameraGlideLocked, type CameraGlideState } from '../engine/cameraGlide.js';
import { buildModelsAhead, uploadModelLibrary } from '../assets/modelUpload.js';
import { makeOpeningMapAhead } from '../ui/openingMap.js';
import { bakePixelsAhead, carveReliefAhead } from '../engine/bakedPixels.js';
import { normalizeColorblindMode, setActiveColorblindMode } from '../assets/palette.js';
import { SIM_DT, FACTIONS, MAPS, UNITS, POWERS, getDefName, getHoloCueMeta } from '../game/config.js';
import { isArmyUnit, isHarvesterDockUnit, isSalvagerDockUnit } from '../game/tacticalGauntletSystem.js';
import { TILE_SIZE, WORLD_SIZE, clamp } from '../engine/math.js';
import { type generateMap, MAPGEN_VERSION, resolveMapSeed } from '../game/mapGen.js';
import { matchMap, OPENING_MAP } from '../game/matchMap.js';
import { getSceneKitLore } from '../game/mapObjects.js';
import { acceptsStance } from '../ui/supportHud.js';
import { Simulation, validateSavedMatchPayload, type SimUnitState } from '../game/simulation.js';
import { clearPendingPlacementGhost } from '../engine/render/placementOverlay.js';
import { VersionMismatchError, versionRefusalMessage } from '../game/versionRefusal.js';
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
} from '../game/input.js';
import { VoiceCommander, type VoiceCommandResult } from '../game/voiceCommander.js';
import { StorageManager } from '../game/storageManager.js';
import type { CampaignScenarioRuntimeDef } from '../game/campaign/runtime/types.js';
import type { CampaignGameMap } from '../game/map/campaign/types.js';
import { LegendHud } from '../ui/legendHud.js';
import type { CampaignSessionController } from '../ui/campaignSession.js';
import { operationFor } from '../game/campaign/deadWeight/book.js';
import { warSlots } from '../game/campaign/deadWeight/scenario.js';
import { warHeat } from '../game/sim/operations/warEnemy/index.js';
import { createWarSession } from '../ui/warSession.js';
import { isCampaignConvoyUnit } from '../game/campaign/deadWeight/convoy.js';
import { workshopSelection } from '../ui/warWorkshopSelection.js';
import { getCampaignHudRosterView } from '../game/campaign/chapterRoster.js';
import { isCampaignDetachmentSelectionMode } from '../game/campaign/runtime/index.js';
import type { SavePayloadLike } from '../game/storageWorker.js';
import {
  ReplayManager,
  KEYFRAME_INTERVAL_TICKS,
  computeSimCheckpointHash,
  type ReplayData,
  type ReplaySimLike,
} from '../game/replayManager.js';
import {
  applyEnvironmentSettings,
  buildReplaySummary,
  discardPendingSimEvents as discardSimEventQueue,
  ReplayEventTracker,
  runEnvironmentOverride,
} from '../game/replaySession.js';
import { reserveButtonLabels } from '../ui/domUtils.js';
import { PHONE_CARD_QUERY, takePhoneCard } from '../ui/phoneCard.js';
import {
  DoomsdayCueTracker,
  HUDController,
  SiegeCueTracker,
  computeBuildShortfall,
  formatFundsToastDetail,
  getEffectiveItemCost,
  type HudSimLike,
  type PerfGovernorState,
} from '../ui/hud.js';
import { alertToastOptions } from '../ui/alertStack.js';
import { MinimapController } from '../ui/minimap.js';
import { NewSeedRematch } from '../ui/newSeedRematch.js';
import { ObserverHud } from '../ui/observerHud.js';
import {
  DialogsController,
  getReplayPovLabel,
  getReplayProgress,
  normalizeReducedMotionMode,
  reducedMotionDataset,
  type AutosaveSummary,
  type DialogsSettingsState,
  type MultiplayerLobbyState,
  type ReducedMotionMode,
  type SaveSlotSummary,
} from '../ui/dialogs.js';
import { initI18n } from '../i18n/index.js';
import { getContentLocale, t } from '../i18n/format.js';
import { getLocalizedFactionName, getLocalizedMapName, getLocalizedModeName } from '../i18n/catalogFormat.js';
import { formatEntityDisplayName } from '../i18n/simFormat.js';
import { BootSplashController } from '../ui/bootSplash.js';
import { getTransmissionMetaForCue, HoloCommsController } from '../ui/holoComms.js';
import { FtueCoachController, resetFtueState, type FtueObjectiveTarget, type FtueSimLike } from '../ui/ftueCoach.js';
import { GraphicsNotice } from '../ui/graphicsNotice.js';
import { UpdateNoticeController } from '../ui/updateNotice.js';
import { recordMatchResult } from '../ui/matchHistory.js';
import { createMatchIntroOverlay, installMatchIntroInputGuard } from '../ui/matchIntro.js';
import { installAnchoredContainerQueries } from '../ui/popoverHelpers.js';
import {
  NetSession,
  type ChatScope,
  type HostSlotPatch,
  type LobbyConfigPatch,
  type LobbyInitInput,
  type LobbyState,
  type MatchConfigInput,
  type MySlotPatch,
  type NetCommandAck,
  replayFitsGuestTransfer,
} from '../net/netSync.js';
import { MatchmakerClient } from '../net/matchmaker.js';
import {
  getApiFetch,
  installTauriExternalLinkHandler,
  isTauriRuntime,
  getTauriHousing,
  type TauriHousing,
  listenTauriWindowRefocus,
} from '../net/tauriRuntime.js';
import {
  installHardwareRtsCursorRefresh,
  installHardwareRtsCursors,
  paintVirtualCursor,
  scheduleHardwareCursorRefresh,
} from '../ui/hardwareCursors.js';
import { HostBackgroundTicker } from '../net/hostHeartbeat.js';
import { normalizeRoomCode } from '../net/p2p.js';
import type { WebMcpBridge, WebMcpBridgeOptions, WebMcpSimLike } from '../net/webmcp.js';
import { buildLobbyStatus } from '../net/webmcp/chatLobbyTools.js';
import { ackToDispatchResult, commandFailureText } from '../net/webmcp/commandResult.js';
import type {
  HomeOpenLobbyEntry,
  HomeSetupState,
  HomeSkirmishPatch,
  HomeToolActions,
} from '../net/webmcp/homeTools.js';
import {
  resolveSessionStatus,
  resolveWebMcpPhase,
  type WebMcpPhase,
  type WebMcpSessionInfo,
  type WebMcpUnifiedPhase,
} from '../net/webmcp/session.js';
import { ObserverGate, PovViewCache, SpectatorBypass, shouldEnterDefeatedObserver } from '../game/observerGate.js';
import { LocalAiManager, FACTION_AI_PERSONAS } from '../ai/localAi.js';
import {
  computeReviewPoses,
  computeSceneReviewPoses,
  normalizeTimeOfDay,
  PRESET_MAP_IDS,
  REVIEW_NIGHT_TIME_OF_DAY,
  type ReviewPose,
} from '../dev/reviewPoses.js';
import {
  applyReviewPoseToCamera,
  parseReviewUrlParams,
  setReviewHudHidden,
  type ReviewDebugApi,
  type ReviewLoadMapOptions,
} from '../dev/reviewMode.js';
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
} from '../game/types.js';
import {
  MatchIntroSession,
  advanceHeldSimulation,
  isSimClockHeld,
  loadIntroSettings,
  normalizeMatchIntroMode,
  prefersReducedMotion,
  type IntroCameraPose,
} from '../ui/introSettings.js';
import { DEFAULT_SETTINGS, loadStoredSettings, saveStoredSettings, type MainSettings } from '../ui/settingsStore.js';
import { applyUiScaleToDocument, housingRoom, UI_USER_SCALE_MIN, UI_USER_SCALE_MAX } from '../ui/uiScale.js';
import {
  captureSkirmishSetup,
  carryRelaunchChoices,
  loadSkirmishSetup,
  saveSkirmishSetup,
  shouldRememberSkirmishSetup,
  shouldRestoreSkirmishSetup,
  skirmishSetupToOptions,
} from '../ui/skirmishSetupStore.js';
import {
  startSkirmish as startSkirmishWith,
  restoreSavedPayload as restoreSavedPayloadWith,
} from './matchLifecycle.js';
import { dispatchAudioCues as dispatchAudioCuesWith } from './audioBridge.js';
import { frame as drawGameFrame } from './frameLoop.js';
import { runQuickMatch as runQuickMatchWith, bindMultiplayer } from './multiplayerSession.js';
import {
  triggerProductionClick as triggerProductionClickWith,
  handleVoiceCommand as handleVoiceCommandWith,
} from './commandHandlers.js';
import {
  publishReplayToServer as publishReplayToServerWith,
  exportCurrentReplay as exportCurrentReplayWith,
} from './replayFiles.js';
import type { GameApp } from './gameApp.js';

export let activeUserHudScale = 1;

let housing: TauriHousing | null = null;

export function syncViewportUiScale(): void {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;
  const { effectiveScale } = applyUiScaleToDocument(
    document,
    window.innerWidth,
    window.innerHeight,
    activeUserHudScale
  );
  if (housing) {
    document.documentElement.dataset.housing = housingRoom(window.innerWidth, housing.width, effectiveScale);
  }
}

/** Lay the bars at the top out around a MacBook's camera housing; see cameraHousing.css. */
async function syncHousing(): Promise<void> {
  housing = await getTauriHousing().catch(() => null);
  const root = document.documentElement;
  root.style.setProperty('--safe-top', `${housing?.height ?? 0}px`);
  root.style.setProperty('--housing-width', `${housing?.width ?? 0}px`);
  if (!housing) delete root.dataset.housing;
  syncViewportUiScale();
}

export interface ProceduralOpts {
  enabled: boolean;
  players: number;
  theme: string;
  resources: string;
  urbanDensity: string;
  waterLevel: string;
  seed: number;
  [key: string]: unknown;
}

export interface MatchSlotOpt {
  name?: string;
  faction?: string;
  difficulty?: string;
  isHuman?: boolean;
  allianceTeam?: number;
  isWaveDirector?: boolean;
  siegeRole?: SiegeRole;
  [key: string]: unknown;
}

export interface MatchIntroSnapshot {
  active: boolean;
  elapsed: number;
  duration: number;
  stage: 'idle' | 'curtain' | 'highway' | 'landmark' | 'settle' | 'unlock' | 'complete' | 'skipped' | 'reduced';
  mapId: string;
  mapName: string;
  reducedMotion: boolean;
}

export interface MatchIntroHooks {
  onStart?: (info: MatchIntroSnapshot) => void;
  onTitleHit?: (info: MatchIntroSnapshot) => void;
  onComplete?: (info: MatchIntroSnapshot) => void;
  onSkip?: (info: MatchIntroSnapshot) => void;
}

export interface MatchOpts extends PartialModeConfigFields {
  orbitalFront?: OrbitalFront;
  showPentadOpening?: boolean;
  legendSeats?: import('../game/legendRoster.js').LegendSeats;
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

export interface MainUiState extends InputUiStateLike {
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

export interface SavedCameraState {
  x: number;
  z: number;
  yaw: number;
  pitch: number;
  height: number;
  zoom: number;
}

export interface SavedMatchSummary extends AutosaveSummary {
  mapId: string;
  mapName: string;
  factionName: string;
  elapsedSec: number;
  buildings: number;
  units: number;
}

export interface SavedMatchPayload extends SavePayloadLike {
  v: number;
  mapgenVersion?: number;
  savedAt: number;
  matchConfig: MatchOpts;
  camera?: SavedCameraState;
  sim: ReturnType<Simulation['serializeState']>;
  summary?: SavedMatchSummary;
}

export interface MalfutureDebugApi {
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

export function getErrMsg(err: unknown, fallback = ''): string {
  if (err instanceof Error && err.message) return err.message;
  if (err && typeof err === 'object' && 'message' in err) {
    const msg = (err as { message?: unknown }).message;
    if (typeof msg === 'string' && msg) return msg;
  }
  return err != null ? String(err) : fallback;
}

export const nextFrame = (): Promise<void> =>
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
export const spectatorBypass = new SpectatorBypass();

export interface ActiveMatchIntroState {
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

class SessionState {
  matchHistoryRecorded = false;
  currentMatchWasMultiplayer = false;
  staleJoinTimer: ReturnType<typeof setTimeout> | null = null;
  sim: Simulation | null = null;
  hudRef: HUDController | null = null;
  dialogsRef: DialogsController | null = null;
  inputRef: InputController | null = null;
  renderer: ComicRenderer | null = null;
  mpStatusAccum = 0;
  lastCataclysmMusic = false;
  lastYardHpRatio = 1.0;
  hadLocalYard = false;
  defeatSequencePending = false;
  defeatedObserverActive = false;
  povTeam = -1;
  campaignSession: CampaignSessionController | null = null;
  prevTime!: number;
  syncHostBackgroundTicker: () => void = () => {};
  currentMatchOpts!: MatchOpts;
  endgameShown = false;
  endScreenDismissed = false;
  accumulator = 0;
  autosaveAccum = 0;
  settings!: MainSettings;
  savedCameraHeight!: number;
  lastPersistedCameraHeight!: number;
  cameraHeightSaveAccum = 0;
  zoomTrackerBaseline: number | null = null;
  webMcp: WebMcpBridge | null = null;
  updateNotice: UpdateNoticeController | null = null;
  lastAudioSeq = 0;
  lastAlertTime = -1;
  lastReadyBuilding: string | null = null;
  cameraGlide: CameraGlideState | null = null;
  externalMatchStarted = false;
  introTargetPose: IntroCameraPose | null = null;
  cameraTourPath: { path: CameraPath; elapsed: number } | null = null;
  pentad: ReturnType<typeof openPentad> | null = null;
  activeIntro: ActiveMatchIntroState | null = null;
  deferredIntroToast: (() => void) | null = null;
  loadingScreenHoldsIntro = false;
  onIntroReveal: (() => void) | null = null;
  externalIntroHooks: MatchIntroHooks | null = null;
  cinematicReturnCam: { x: number; z: number; height: number } | null = null;
  wasCinematicActive = false;
  disasterCameraPose: DisasterCameraPose | null = null;
  sectorNewsHeadline = '';
  sectorNewsBatchLines: string[] = [];
  sectorAdSlogans: string[] = [];
  sectorShopNames: string[] = [];
  lastTickerRefreshSec = -999;
  lastDestroyedBridgeCount = 0;
  lastTickerDisaster = '';
  lastCapturedRelics = 0;
  lastCinKind = '';
  lastCinTitle = '';
  lastCinSubtitle = '';
  lastFrameSimTick = -1;
  lastObserverHudSig = '';
  lastSignageExtractTick = -1;
  lastSignageExtractSec = -999;
  canvasCssDirty = true;
  cachedCanvasCssW = 0;
  cachedCanvasCssH = 0;
  lastSyncDprCap = -1;
  lastAppliedReliefLevel = -1;
  lastAppliedReliefDprCap: number | null = -1;
  lastAppliedReliefDprScale = -1;
  lastAppliedReliefAllowRtGi: boolean | null = null;
  lastAppliedReliefShadowCadence = -1;
  lastAppliedReliefMaxLights = -1;
  lastAppliedReliefParticleScale = -1;
  lastAppliedReliefAllowExtraShadows: boolean | null = null;
  cachedLocalStorageCallsign!: string | null;
  syncReplayBarUi: () => void = () => {};
  devReviewActive = false;
  dialogs!: DialogsController;
  minimap!: MinimapController;
  hud!: HUDController;
  input!: InputController;
  observerHud!: ObserverHud;
  consumeSelectionSwaps: () => void = () => {};
  pushMatchHistoryGuard: () => void = () => {};
  replayPovMode!: string;
  activeSeekToken: { cancelled: boolean } | null = null;
  lastRecordedCheckpointTick = -1;
  observerAutoDirector = false;
  lastFinalizedReplay: ReplayData | null = null;
  lastFinalizedReplayBytes: Uint8Array | null = null;
  replayTooLargeWarned = false;
  lastNetStatusRefreshAt = -1;
  coveredSim: Simulation | null = null;
}
async function mountGame(app: GameApp) {
  const live = new SessionState();
  const bindings = connect();

  const modelsBuilt = buildModelsAhead();
  const openingMapMade = makeOpeningMapAhead();
  const pixelsBaked = bakePixelsAhead();
  const storage = new StorageManager();
  app.own(() => storage.destroy());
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
  const loadBuilders = () => keepTrying(() => import('../assets/models.js'));
  const binaryModels = async () => {
    const { loadModelLibrary } = await keepTrying(() => import('../assets/modelGlb.js'));
    return keepTrying(loadModelLibrary);
  };
  const modelsUploaded = (async () => {
    const built =
      (await modelsBuilt()) ??
      (import.meta.env.PROD ? await binaryModels() : (await loadBuilders()).buildCpuModels({ campaign: false }));
    return uploadModelLibrary<UploadedMeshLike, WebGL2RenderingContext>(gl, uploadMeshWithBounds, built);
  })();

  await texts;
  if (app.disposed) return;
  installAnchoredContainerQueries();
  if (isTauriRuntime()) {
    document.documentElement?.classList?.add('is-tauri');
    document.body?.classList?.add('is-tauri');
    void syncHousing();
  }
  app.own(installTauriExternalLinkHandler());
  installHardwareRtsCursors();
  app.own(installHardwareRtsCursorRefresh());

  const music = new MusicEngine();
  const audio = new AudioEngine({ music });
  audio.setLocale(getContentLocale());
  const ambience = new AmbienceAudioEngine();
  app.own(() => music.dispose());
  app.own(() => audio.dispose());
  app.own(() => ambience.destroy());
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
      window.addEventListener('pointerup', resumeAudioOnGesture, app.events({ capture: true }));
      window.addEventListener('touchend', resumeAudioOnGesture, app.events({ capture: true, passive: true }));
      window.addEventListener('click', resumeAudioOnGesture, app.events({ capture: true }));
      window.addEventListener('keydown', resumeAudioOnGesture, app.events({ capture: true }));
    }
  }
  window.addEventListener('pointerdown', unlockAudio, app.events({ capture: true }));
  window.addEventListener('mousedown', unlockAudio, app.events({ capture: true }));
  window.addEventListener('keydown', unlockAudio, app.events({ capture: true }));
  window.addEventListener('touchstart', unlockAudio, app.events({ capture: true, passive: true }));
  window.addEventListener('click', unlockAudio, app.events({ capture: true }));
  // Off in the settings and in a hidden tab: nothing can be heard, so stop rendering sound until the
  // tab is back in front or the player turns something on. A hidden tab with sound on plays as before.
  const syncAudioSleep = () => {
    const asleep = document.visibilityState === 'hidden' && audio.isSilent() && music.isSilent();
    audio.setAsleep(asleep);
    music.setAsleep(asleep);
  };
  window.addEventListener(
    'online',
    () => {
      audio.retryLoads();
      music.retryLoads();
    },
    app.events()
  );
  document.addEventListener(
    'visibilitychange',
    () => {
      syncAudioSleep();
      if (document.visibilityState !== 'visible') return;
      if (!music.unlocked) {
        music.tryAutoplay(() => bootSplashRef?.syncAudio?.(music.getState()));
      } else {
        audio.resumeContext();
      }
    },
    app.events()
  );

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
  app.own(() => netSession.close());
  const matchmaker = new MatchmakerClient();
  const replayManager = new ReplayManager();
  const holoComms = new HoloCommsController({ audio });
  app.own(() => holoComms.destroy());

  // The running match was started online (host or guest); the endgame offers no solo rematch then.

  // Comms log timestamps read the match clock shown in the top bar.
  holoComms.setClockSource(() => (live.sim ? live.sim.time : null));

  if (isTauriRuntime()) {
    void listenTauriWindowRefocus((reason) => {
      if (reason === 'blurred' || reason === 'focused') {
        live.inputRef?.resetInputState?.();
      }
      if (reason !== 'blurred') {
        void syncHousing();
        scheduleHardwareCursorRefresh();
      }
    }).then((unlisten) => app.own(unlisten));
  }
  const ftueCoach = new FtueCoachController({
    onShowCard: ({ kind, type, tab }) => live.hudRef?.revealProductionCard(kind, type, tab),
    onHome: () => live.hudRef?.cb.onJumpHome?.(),
    onArmy: () => live.hudRef?.cb.onSelectAllArmy?.(),
    onFocusWorld: (wx, wz) => {
      camera.jumpTo(wx, wz, true);
    },
    onStatusChange: () => {
      live.dialogsRef?.syncFtueUi?.();
    },
  });

  let lastYardNotice = -Infinity;

  const soloDefeat = new SoloDefeatDialog();
  app.own(() => soloDefeat.dispose());

  let currentReplaySpeed = 1;
  const getLocalTeam = (): number => live.sim?.localTeam ?? live.sim?.playerTeam ?? 0;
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
      defeatedObserver: live.defeatedObserverActive,
      localTeamDefeated: localTeam >= 0 && Boolean(live.sim?.teams?.[localTeam]?.defeated),
    };
  });
  const isObserving = (): boolean => observerGate.isObserving();
  // Fog POV while observing: a render-only view; never written into sim.localTeam.

  const povViews = new PovViewCache<Simulation>();
  const getRenderSim = (): Simulation | null => {
    if (!live.sim) return null;
    if (!isObserving()) return live.sim;
    if (live.povTeam >= 0) {
      const v = povViews.get(live.sim, live.povTeam);
      v.refresh();
      return v.view;
    }
    // Eliminated players observing all-map keep sim.localTeam intact for endgame/net/replay,
    // while renderers, overlays, inspectors and audio read an observer view with localTeam = -1.
    if (getLocalTeam() >= 0) {
      return povViews.get(live.sim, -1).view;
    }
    return live.sim;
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
    live.hudRef?.showToast(title, durationMs, alertToastOptions(cue, yard ? 'attack' : null, yard?.x, yard?.z));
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
    live.hudRef?.showToast?.(text, 2400);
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
    if (live.sim?.isCinematicLocked?.() || isObserving() || !netSession.isGuest()) return null;
    return netSession.sendCommandAwaitAck(cmd, payload);
  };

  const frameHold = new FrameHold();
  const frameState: unknown[] = [];

  const dispatchCommand = (cmd: string, payload: Record<string, unknown> = {}): boolean => {
    frameHold.wake();
    if (live.sim?.isCinematicLocked?.()) {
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
    if (replayManager.isRecording() && live.sim && !live.sim.gameOver) {
      replayManager.recordCommand(live.sim.tick, getLocalTeam(), cmd, payload);
    }
    if (live.sim?.campaignRuntime) live.campaignSession?.observeCommand(cmd, payload);
    if (cmd === 'move' && payload.attackMove && live.sim && Array.isArray(payload.unitIds)) {
      ftueCoach.notifyAttackMove(live.sim, payload.unitIds);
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
    if (live.staleJoinTimer) {
      clearTimeout(live.staleJoinTimer);
      live.staleJoinTimer = null;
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
  live.prevTime = performance.now();
  let stopHostBackgroundTicker: () => void = () => {};

  const updateHudNetStatus = () => {
    if (!live.hudRef) return;
    if (!netSession.isOnline()) {
      live.hudRef.setMultiplayerStatus({ online: false });
      return;
    }
    const lobby = netSession.getLobbyState();
    const activeSlots =
      (lobby?.slots || []).filter((s) => s && s.type !== 'closed').length || live.sim?.teams?.length || 2;
    const connection = netSession.inMatch
      ? resolveSessionStatus(getWebMcpSessionInfo(), { gameOver: Boolean(live.sim?.gameOver) }).state
      : netSession.isHostLost()
        ? 'disconnected'
        : 'live';
    live.hudRef.setMultiplayerStatus({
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
  live.currentMatchOpts = {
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

  // The player closed this match's end screen (the read-only WebMCP set goes with it).

  let historyGuardPushed = false;

  const loadSettings = (): MainSettings => loadStoredSettings();

  const resolveEffectiveReducedMotion = (mode: ReducedMotionMode): boolean =>
    mode === 'on' ? true : mode === 'off' ? false : prefersReducedMotion();

  live.settings = loadSettings();
  audio.setVoicesDisabled(live.settings.voicesDisabled);
  live.savedCameraHeight = (() => {
    const h = loadIntroSettings().savedCameraHeight;
    return typeof h === 'number' && Number.isFinite(h) ? clamp(h, camera.minHeight, camera.maxHeight) : camera.height;
  })();
  live.lastPersistedCameraHeight = live.savedCameraHeight;

  // Goal height the zoom tracker last saw; null re-baselines on the next frame (intro end, tour end, match start)

  const saveSettings = () => saveStoredSettings(live.settings, live.savedCameraHeight);

  const perfGovernor = new PerfGovernor({ enabled: live.settings.perfGovernorEnabled });
  const graphicsNotice = new GraphicsNotice({
    chipKind: () => graphicsChipKind(readRendererName(gl)),
    show: (text) => {
      const title = t('html.settings.secGraphics', undefined, 'GRAPHICS');
      live.hudRef?.hudV2?.pushToast?.(title, text, 'amber', 15000);
    },
    windows: /Windows/.test(navigator.userAgent),
    desktopApp: isTauriRuntime(),
  });
  const wakeLock = new WakeLockManager({ enabled: live.settings.wakeLockEnabled });
  const localAi = new LocalAiManager({ enabled: live.settings.localAiEnabled });

  let requestAgent: (explicit: boolean) => Promise<void> = async () => {};
  const hostAllowsAgents = () => netSession.lobbyState?.allowAgents === true;

  let cachedOpenLobbies: HomeOpenLobbyEntry[] = [];
  let voiceCommander: VoiceCommander | null = null;

  const syncWakeLockWanted = () => {
    const inActiveMatch = Boolean(
      live.sim &&
      !live.sim.gameOver &&
      !uiState.paused &&
      live.dialogsRef?.hasActiveMatch &&
      !live.dialogsRef?.isAnyModalOpen?.()
    );
    const inOnlineLobby = Boolean(netSession.isOnline() && !live.sim?.gameOver);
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
      matchOpen: Boolean(live.sim && live.dialogsRef?.hasActiveMatch),
      gameOver: Boolean(live.sim?.gameOver),
      endScreenDismissed: live.endScreenDismissed,
      online: netSession.isOnline(),
      netInMatch: netSession.inMatch,
      homeOpen: Boolean(
        !live.dialogsRef?.hasActiveMatch ||
        (live.dialogsRef?.skirmishDialog?.open && live.dialogsRef?.btnResumeSkirmish?.hidden !== false)
      ),
    });
  const syncWebMcp = () => {
    if (live.webMcp) {
      // A new multiplayer session starts a new chat log for get_chat_history
      if (!netSession.isOnline()) live.webMcp.clearChat();
      live.webMcp.syncMatchState({
        phase: currentWebMcpPhase(),
        modalOpen: Boolean(live.dialogsRef?.isAnyModalOpen?.()),
      });
      live.dialogsRef?.setWebMcpStatus?.({
        enabled: live.webMcp.isEnabled(),
        available: live.webMcp.isSupported(),
        source: live.webMcp.getModelContextSource(),
      });
    }
    notifyPhaseWaiters();
    live.updateNotice?.syncVisibility();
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

  const siegeCueTracker = new SiegeCueTracker();
  const doomsdayCueTracker = new DoomsdayCueTracker();
  /** Drop queued sim audio and alert events without playing them (after a replay seek). */
  const discardPendingSimEvents = () => {
    if (!live.sim) return;
    live.lastAudioSeq = discardSimEventQueue(live.sim as unknown as Parameters<typeof discardSimEventQueue>[0]);
    const cueView = (getRenderSim() || live.sim) as unknown as HudSimLike;
    siegeCueTracker.seedFromSim(cueView);
    doomsdayCueTracker.seedFromSim(cueView);
  };

  let harvCycleIdx = 0;
  let salvCycleIdx = 0;

  const introSession = new MatchIntroSession();

  /** How long the deploy loading screen draws the generated road network before the intro starts. */
  const LOADING_SCREEN_REVEAL_MS = 900;
  /** True while the deploy loading screen covers a match that has just started: its intro waits (#109). */

  const flushDeferredIntroToast = () => {
    const show = live.deferredIntroToast;
    live.deferredIntroToast = null;
    show?.();
  };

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
    if (live.pentad)
      return {
        active: true,
        elapsed: live.pentad.elapsed,
        duration: live.pentad.duration,
        stage: 'landmark',
        mapId: PENTAD_SKIRMISH_MAP_ID,
        mapName: 'Pentad Concourse',
        reducedMotion: resolveEffectiveReducedMotion(live.settings.reducedMotionMode),
      };
    if (!live.activeIntro) {
      return {
        active: false,
        elapsed: 0,
        duration: 0,
        stage: 'idle',
        mapId: live.currentMatchOpts.mapId || 'rustbasin',
        mapName: '',
        reducedMotion: false,
      };
    }
    return {
      active: true,
      elapsed: live.activeIntro.elapsed,
      duration: live.activeIntro.duration,
      stage: getIntroStage(live.activeIntro),
      mapId: live.activeIntro.mapId,
      mapName: live.activeIntro.mapName,
      reducedMotion: live.activeIntro.reducedMotion,
    };
  };

  const isMatchIntroInputLocked = (): boolean =>
    Boolean(live.activeIntro && !live.activeIntro.reducedMotion && live.activeIntro.elapsed < 9.0);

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
    live.externalIntroHooks?.onTitleHit?.(snap);
  };

  const closePentad = () => {
    if (!live.pentad) return;
    live.pentad.dispose();
    live.pentad = null;
    music.setSuppressed(false);
  };

  const finishMatchIntro = (skipped: boolean): boolean => {
    closePentad();
    const intro = live.activeIntro;
    const sessionPlaying = introSession.introPlaying;
    if (!intro && !sessionPlaying) return false;
    // A slow peer may receive the agreed start before its first title frame. Give it the
    // static title and cue without holding up play or repeating a cue that already landed.
    const cutToBase = intro && !skipped && !intro.titleTriggered;
    if (cutToBase) hitIntroTitle(intro, true);
    live.activeIntro = null;
    live.cameraGlide = null;
    const sessionRes = sessionPlaying ? (skipped ? introSession.skip() : introSession.finish()) : null;
    if (intro) {
      applyCameraPathPose(camera, intro.defaultPose);
    } else if (live.introTargetPose) {
      applyIntroTargetPose(live.introTargetPose);
    }
    // The frame that ends the intro is never recorded as a player zoom
    live.zoomTrackerBaseline = null;
    live.renderer?.clearIntroPowerWave?.();
    // Same frame as the skip: back to the map's own time of day
    live.renderer?.setIntroDayGrade?.(0);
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
        live.externalIntroHooks?.onSkip?.(snap);
      }
      intro.onComplete?.(snap);
      live.externalIntroHooks?.onComplete?.(snap);
    }
    const extIntro = (window as unknown as { __MALFUTURE_INTRO__?: { skip?: () => void; finish?: () => void } })
      .__MALFUTURE_INTRO__;
    if (skipped) {
      extIntro?.skip?.();
    } else {
      extIntro?.finish?.();
    }
    if (sessionRes?.shouldNotifyReady && netSession.isOnline()) {
      netSession.notifyIntroReady({ startTick: live.sim?.tick ?? 0 });
    }
    ftueCoach.onIntroHandover();
    return true;
  };

  const completeMatchIntro = (isSkip: boolean): boolean => finishMatchIntro(isSkip);

  /** Drop any intro state without hand-over hooks (new match, loaded save). */
  const resetMatchIntro = () => {
    closePentad();
    live.activeIntro = null;
    live.onIntroReveal = null;
    live.cameraGlide = null;
    live.cameraTourPath = null;
    live.deferredIntroToast = null;
    live.zoomTrackerBaseline = null;
    introOverlay.reset();
    live.renderer?.clearIntroPowerWave?.();
    live.renderer?.setIntroDayGrade?.(0);
    music.stopIntroStinger({ fadeSec: 0 });
    document.body?.classList?.remove('is-match-intro');
    document.body?.classList?.remove('intro-active');
  };

  /** Ends the intro at once. Only what ends or replaces the match calls it (a surrender, a loaded save, the test hook); no other input does (#152). */
  const skipMatchIntro = (): boolean => finishMatchIntro(true);

  /**
   * The opening camera move at match start: the intro, or the locked glide when no intro plays. Input,
   * jump hotkeys, the minimap and camera tools all wait until it reaches the base (#151, #152).
   */
  const isOpeningCameraHeld = (): boolean =>
    Boolean(live.activeIntro) || introSession.introPlaying || isCameraGlideLocked(live.cameraGlide);

  // Pose a disaster camera takeover holds (the sim's cinematic, or Siege's camera-only Dreadnought Fall)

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

  const placeKillsByName = new Map<string, number>();
  const placeLossesByName = new Map<string, number>();
  const trackedCombatCoords = new Map<
    number,
    { ref: { hp: number }; team: number; x: number; z: number; seen: number; visible: boolean }
  >();
  let combatSweepStamp = 0;

  let tickerFetchInFlight = false;

  let lastFrameCostKey = '';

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
  live.cachedLocalStorageCallsign =
    typeof localStorage !== 'undefined' ? localStorage.getItem('malfuture_callsign') : null;
  if (typeof window !== 'undefined') {
    window.addEventListener(
      'storage',
      (ev) => {
        if (ev.key === 'malfuture_callsign') live.cachedLocalStorageCallsign = ev.newValue;
      },
      app.events()
    );
  }
  let cachedCallsignsKey = '';
  let cachedCallsignsMap: Record<number, string> = {};

  const btnVoicePtt = document.getElementById('btn-voice-ptt');
  const syncVoiceBtnUi = () => {
    if (!btnVoicePtt) return;
    btnVoicePtt.hidden = !live.settings.voiceCmdEnabled;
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
    const kbLocked = Boolean(live.inputRef?.isKeyboardLocked?.());
    const ptrLocked = Boolean(live.inputRef?.isPointerLocked?.());
    if (btnFullscreenEl) {
      btnFullscreenEl.hidden = isDesktop;
      btnFullscreenEl.classList.toggle('active', isFs);
      btnFullscreenEl.setAttribute('aria-pressed', isFs ? 'true' : 'false');
    }
    live.dialogsRef?.setNativeRtsStatus?.({
      enabled: Boolean(live.settings.nativeRtsControls),
      fullscreen: isFs,
      keyboardLocked: kbLocked,
      pointerLocked: ptrLocked,
    });
  };

  const syncKeybinds = createKeybindSync((map) => saveKeybindMap(map));
  const applyAccessibilitySettings = () => {
    const effectiveReducedMotion = resolveEffectiveReducedMotion(live.settings.reducedMotionMode);
    setActiveColorblindMode(live.settings.colorblindMode);
    if (typeof document !== 'undefined' && document.documentElement) {
      document.documentElement.dataset.colorblind = live.settings.colorblindMode;
      // 'true' and 'false' are the in-game On and Off and override the OS media query in the stylesheets;
      // Auto leaves the OS setting in charge ('auto'), so a change there still applies live.
      document.documentElement.dataset.reducedMotion = reducedMotionDataset(
        live.settings.reducedMotionMode,
        effectiveReducedMotion
      );
      activeUserHudScale = live.settings.hudScale;
      syncViewportUiScale();
    }
    holoComms.setCaptionsEnabled(live.settings.captionsEnabled);
    holoComms.setReducedMotion(live.settings.reducedMotionMode === 'auto' ? null : effectiveReducedMotion);
    ftueCoach.setReducedMotion(effectiveReducedMotion);

    uiState.reducedMotion = effectiveReducedMotion;
    live.campaignSession?.syncAccessibilitySettings({
      soundCaptionsEnabled: Boolean(live.settings.soundCaptionsEnabled),
      reducedMotion: effectiveReducedMotion,
    });
    (audio as { setCaptionsEnabled?: (v: boolean) => void }).setCaptionsEnabled?.(live.settings.captionsEnabled);
    (camera as { setReducedMotion?: (v: boolean) => void }).setReducedMotion?.(effectiveReducedMotion);
    if (effectiveReducedMotion && live.activeIntro) {
      live.activeIntro.reducedMotion = true;
      finishMatchIntro(false);
    }
    // Impact frames, hitstop, hit tilt and the brownout flicker read this through the renderer.
    if (live.renderer) setImpactFrameReducedMotion(live.renderer, effectiveReducedMotion);
    // Only a changed map (or a receiver that has not had it yet) is pushed: re-pushing rebuilt the build grid
    // and keybind rows on every mute, speed or volume change.
    syncKeybinds(live.settings.keybinds, [ftueCoach, live.inputRef, live.hudRef, live.dialogsRef], (r, map) => {
      if (r === live.inputRef) live.inputRef?.setKeybinds?.(map, false);
      else r.setKeybinds?.(map);
    });
  };

  // In Auto mode, follow the OS reduced-motion preference live (camera shake, glides, impact frames, HUD).
  try {
    const reducedMotionQuery =
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null;
    reducedMotionQuery?.addEventListener?.(
      'change',
      () => {
        if (live.settings.reducedMotionMode === 'auto') applyAccessibilitySettings();
      },
      app.events()
    );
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

  const campaignVolumeSettings = () => ({
    master: live.settings.masterVol,
    music: live.settings.musicVol,
    sfx: live.settings.sfxVol,
    voice: live.settings.voicesDisabled ? 0 : live.settings.sfxVol,
    muted: uiState.muted,
    musicMuted: uiState.musicMuted,
  });

  const applySettings = (patch: Partial<MainSettings> = {}) => {
    const prevVoice = Boolean(live.settings.voiceCmdEnabled);
    const prevVoicesDisabled = live.settings.voicesDisabled;
    live.settings = {
      ...mergeSettingsPatch(live.settings, patch),
      simSpeed: (patch.simSpeed ?? live.settings.simSpeed) === 2 ? 2 : 1,
    };
    frameHold.wake();
    applyAccessibilitySettings();
    uiState.muted = Boolean(live.settings.sfxMuted);
    uiState.musicMuted = Boolean(live.settings.musicMuted);
    uiState.simSpeed = live.settings.simSpeed;
    uiState.showDebug = Boolean(live.settings.showDebug);
    audio.setMasterVolume(live.settings.masterVol);
    audio.setVolume(live.settings.sfxVol);
    audio.setMuted(uiState.muted);
    if (live.settings.voicesDisabled !== prevVoicesDisabled) audio.setVoicesDisabled(live.settings.voicesDisabled);
    ambience.setMasterVolume(live.settings.masterVol);
    ambience.setVolume(live.settings.sfxVol);
    ambience.setMuted(uiState.muted);
    music.setMasterVolume(live.settings.masterVol);
    music.setVolume(live.settings.musicVol);
    music.setMuted(uiState.musicMuted);
    music.setSuppressed(Boolean(live.campaignSession?.isActive()));
    syncAudioSleep();
    live.campaignSession?.syncAudioSettings(campaignVolumeSettings());
    live.renderer?.setGraphicsOptions({
      quality: live.settings.quality,
      outlines: live.settings.outlines,
      shadows: live.settings.shadows,
      bloom: live.settings.bloom,
      rayTracing: live.settings.rayTracing,
      cursorLight: live.settings.cursorLight,
      hdrEnabled: live.settings.hdrEnabled,
      liveSignage: live.settings.quality === 'low' ? false : live.settings.liveSignageEnabled,
    });
    live.canvasCssDirty = true;
    live.renderer?.setCursorLightEnabled?.(live.settings.cursorLight);
    perfGovernor.setEnabled(live.settings.perfGovernorEnabled);
    void wakeLock.setEnabled(live.settings.wakeLockEnabled);
    localAi.setEnabled(live.settings.localAiEnabled);
    live.webMcp?.setEnabled(live.settings.webmcpEnabled);
    if (patch.webmcpEnabled === true && !live.webMcp) void requestAgent(true);
    if (live.webMcp) {
      live.dialogsRef?.setWebMcpStatus?.({
        enabled: live.webMcp.isEnabled(),
        available: live.webMcp.isSupported(),
        source: live.webMcp.getModelContextSource(),
      });
    }
    voiceCommander?.setEnabled(live.settings.voiceCmdEnabled);
    if (!prevVoice && live.settings.voiceCmdEnabled) {
      voiceOrNotice('voice_online', live.sim?.teams?.[getLocalTeam()]?.faction || 'ironbloom');
    }
    syncVoiceBtnUi();
    if (live.inputRef) {
      live.inputRef.panSpeedMult = live.settings.panSpeed;
      if (typeof live.inputRef.setEdgeScrollEnabled === 'function') {
        live.inputRef.setEdgeScrollEnabled(Boolean(live.settings.edgeScroll));
      } else {
        live.inputRef.edgeScrollEnabled = Boolean(live.settings.edgeScroll);
      }
      if (!live.settings.edgeScroll && live.inputRef.isPointerLocked?.()) {
        live.inputRef.releasePointerLock?.();
      }
      live.inputRef.setNativeRtsControls?.(live.settings.nativeRtsControls);
    }
    syncRtsStatusUi();
    if (live.sim && !replayManager.playback) {
      live.sim.speed = uiState.simSpeed;
      // The replay header stores the match's starting day/night and weather, and weather draws
      // from the sim RNG, so both stay as they started while a match is recorded.
      if (applyEnvironmentSettings(live.sim, live.settings, getReplayRecorderState()) === 'refused') {
        live.hudRef?.showToast?.(
          t(
            'uiFront.main.envLockedRecording',
            undefined,
            'Day/night and weather stay as they started while this match is recorded'
          ),
          2600
        );
      }
    }
    live.dialogsRef?.applySettingsToUI(live.settings);
    live.dialogsRef?.setHdrStatus?.(live.renderer?.getHdrStatus?.());
    live.dialogsRef?.setWakeLockSupported?.(wakeLock.isSupported());
    bootSplashRef?.syncAudio?.(music.getState());
    saveSettings();
  };

  const setPaused = (paused: boolean) => {
    uiState.paused = Boolean(paused);
    if (live.sim) live.sim.paused = uiState.paused;
    ambience.setPauseMuted(uiState.paused);
    music.setPauseMuted(uiState.paused);
    live.campaignSession?.setPaused(uiState.paused);
    syncWakeLockWanted();
  };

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
        live.syncReplayBarUi();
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

  let devReviewTimeOfDay = REVIEW_NIGHT_TIME_OF_DAY;
  let devReviewPoses: ReviewPose[] = [];

  app.own(() => ftueCoach.dispose());
  app.own(() => perfGovernor.destroy());
  app.own(() => void wakeLock.destroy());
  app.own(() => localAi.destroy());
  const bootSplash = new BootSplashController({
    music,
    onUnlockAudio: unlockAudio,
    onToggleMute: toggleMusicMute,
  });
  bootSplashRef = bootSplash;
  music.tryAutoplay(() => bootSplashRef?.syncAudio?.(music.getState()));

  bootSplash.setStage(16, t('uiFront.main.boot.displayStorage', undefined, 'INITIALIZING DISPLAY & SAVE STORAGE'));
  app.own(() => bootSplash.destroy());
  await nextFrame();
  if (app.disposed) return;
  await storageReady;
  if (app.disposed) return;
  await storage.loadCampaignProfiles({ markInterruptedRuns: false, persistRecovery: false }).catch(() => {});
  bootSplash.setStage(34, t('uiFront.main.boot.forgingArsenal', undefined, 'FORGING PROCEDURAL 3D ARSENAL'));
  await nextFrame();
  if (app.disposed) return;
  await openingMapMade();
  if (app.disposed) return;
  const openingMap = replayParam
    ? null
    : matchMap(live.currentMatchOpts.mapId, undefined, live.currentMatchOpts.procedural);
  const models = await modelsUploaded;
  if (app.disposed) return;
  let builders: Awaited<ReturnType<typeof loadBuilders>> | undefined;
  const loadCampaignModels = async () => {
    builders ??= await loadBuilders();
  };

  bootSplash.setStage(48, t('uiFront.main.boot.inkingVisuals', undefined, 'INKING COMIC VISUALS & NEON LIGHT'));
  await nextFrame();
  if (app.disposed) return;
  inking = true;
  await pixelsBaked();
  if (app.disposed) return;
  carveReliefAhead();
  live.renderer = await ComicRenderer.createAsync(
    gameCanvas,
    models as unknown as ModelLibraryLike,
    {
      hdrEnabled: live.settings.hdrEnabled,
      hdrOverlay: true,
      onHdrChange: () => {
        frameHold.wake();
        live.dialogsRef?.setHdrStatus?.(live.renderer?.getHdrStatus?.());
      },
      liveSignageEnabled: live.settings.liveSignageEnabled,
      campaignScenery: () => {
        const scenery = builders!.createCampaignScenery(gl, uploadMeshWithBounds);
        packModelsWhenIdle(scenery);
        return scenery as unknown as NonNullable<ModelLibraryLike['props']>;
      },
    },
    programs
  );
  app.own(() => live.renderer?.dispose());
  if (app.disposed) return;
  const campaignFilm = installCampaignFilm(live.renderer, gameCanvas, loadCampaignModels);
  app.own(() => campaignFilm.dispose());
  applySettings();

  let ensureFrameLoop: () => void = () => {};

  const cycleSpeed = () => {
    applySettings({ simSpeed: uiState.simSpeed === 1 ? 2 : 1 });
    audio.playClick();
  };

  const prevMusicTrack = () => {
    unlockAudio();
    if (!live.campaignSession?.changeTrack?.(-1)) music.prevTrack?.();
    audio.playClick();
  };

  const nextMusicTrack = () => {
    unlockAudio();
    if (!live.campaignSession?.changeTrack?.(1)) music.nextTrack();
    audio.playClick();
  };

  /**
   * Ends the running glide. The opening move (the intro or the locked glide) ends only when `force` is set:
   * a loaded save replaces it.
   */
  const cancelCameraGlide = (force = false) => {
    if (live.cameraTourPath) {
      // A cancelled tour still ends on the pose it started from (its last keyframe), not mid-path
      const tourKeys = live.cameraTourPath.path.keyframes;
      const returnKey = tourKeys[tourKeys.length - 1];
      live.cameraTourPath = null;
      if (returnKey) applyCameraPathPose(camera, returnKey);
    }
    if (live.activeIntro) {
      if (force) skipMatchIntro();
      return;
    }
    if (!live.cameraGlide || !canCancelCameraGlide(live.cameraGlide, force)) return;
    live.cameraGlide = null;
    camera.goalTargetX = camera.targetX;
    camera.goalTargetZ = camera.targetZ;
    camera.goalHeight = camera.height;
  };

  const resolvePlayerCallsigns = (): Record<number, string> => {
    const lobby = netSession.getLobbyState();
    const slots = Array.isArray(lobby?.slots) ? lobby.slots : [];
    const localTeam = getLocalTeam();
    const fallbackRaw =
      netSession.callsign || live.dialogsRef?.mpCallsignInput?.value || live.cachedLocalStorageCallsign || 'CMDR';
    if (
      live.dialogsRef?.mpCallsignInput?.value &&
      live.dialogsRef.mpCallsignInput.value !== live.cachedLocalStorageCallsign
    ) {
      live.cachedLocalStorageCallsign = live.dialogsRef.mpCallsignInput.value;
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
      mapId: mapGeo.id || live.currentMatchOpts.mapId || 'rustbasin',
      mapName: mapGeo.name || MAPS[mapGeo.id || live.currentMatchOpts.mapId || '']?.name || 'CONTESTED SECTOR',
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
    if (!live.settings.localAiEnabled) return;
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
        if (live.sim !== activeSim || !batch) return;
        live.sectorNewsBatchLines = Array.isArray(batch.tickerLines) ? batch.tickerLines : [];
        live.sectorAdSlogans = Array.isArray(batch.adSlogans) ? batch.adSlogans : [];
        live.sectorShopNames = Array.isArray(batch.shopNames) ? batch.shopNames : [];
        if (batch.tickerLines?.length > 0 && !live.sectorNewsHeadline) {
          live.sectorNewsHeadline = batch.tickerLines[0];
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
    live.lastTickerRefreshSec = nowTimeSec;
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
        cachedBatchLines: live.sectorNewsBatchLines,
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
        if (live.sim === activeSim && res?.headline) {
          live.sectorNewsHeadline = res.headline;
        }
      })
      .catch(() => {})
      .finally(() => {
        tickerFetchInFlight = false;
      });
  };

  const resolveLocalYardAndCancelGlide = () => {
    if (!live.sim || live.sim.isCinematicLocked?.() || isOpeningCameraHeld()) return null;
    cancelCameraGlide();
    const localTeam = getLocalTeam();
    const yard = live.sim.buildings.find((b) => b && !b.dead && b.hp > 0 && b.team === localTeam && b.type === 'yard');
    return { localTeam, yard };
  };

  const jumpToHomeYard = () => {
    const resolved = resolveLocalYardAndCancelGlide();
    if (!resolved || !live.sim) return;
    live.inputRef?.goHome(live.sim as unknown as InputSimLike);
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
        await live.inputRef?.syncPlatformLocks?.();
        if (live.settings.nativeRtsControls && live.settings.edgeScroll && !live.dialogs.isAnyModalOpen()) {
          await live.inputRef?.requestConfinedPointer?.();
        }
      }
    } catch {
      live.hudRef?.showToast?.(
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
  btnFullscreenEl?.addEventListener(
    'click',
    () => {
      void toggleFullscreen();
    },
    app.events()
  );

  const openSettingsModal = () => {
    live.dialogsRef?.setHdrStatus?.(live.renderer?.getHdrStatus?.());
    live.dialogsRef?.setWakeLockSupported?.(wakeLock.isSupported());
    live.dialogsRef?.openSettings(live.settings, { currentlyPaused: uiState.paused });
    syncRtsStatusUi();
    void localAi.getStatus().then((st) => live.dialogsRef?.setLocalAiStatus?.(st));
    void voiceCommander?.checkAvailability?.().then((st) => live.dialogsRef?.setVoiceStatus?.(st));
    audio.playClick();
  };

  const jumpToAlert = () => {
    if (!live.sim || live.sim.isCinematicLocked?.() || isOpeningCameraHeld()) return;
    const activeSim = live.sim;
    cancelCameraGlide();
    const jumpAndLock = (x: number, z: number) => {
      camera.jumpTo(x, z);
      if (typeof audio.playRadarPing === 'function') {
        audio.playRadarPing('lock', activeSim.teams?.[getLocalTeam()]?.faction);
      } else {
        audio.playClick();
      }
    };
    const ping = typeof live.sim.getLatestAlertPing === 'function' ? live.sim.getLatestAlertPing() : null;
    const hasLivePing = Array.isArray(live.sim.alertPings) && live.sim.alertPings.length > 0;
    if (hasLivePing && ping && Number.isFinite(ping.x) && Number.isFinite(ping.z)) {
      jumpAndLock(ping.x, ping.z);
      return;
    }
    const chipJump = live.hudRef?.hudV2?.getLatestJumpableAlert?.();
    if (chipJump && Number.isFinite(chipJump.x) && Number.isFinite(chipJump.z)) {
      jumpAndLock(chipJump.x, chipJump.z);
      return;
    }
    const findViewerAlert = (maxAgeSec?: number): (typeof activeSim.alerts)[number] | null => {
      if (!activeSim.alerts || activeSim.alerts.length === 0) return null;
      const alertView = {
        localTeam: isObserving() ? live.povTeam : getLocalTeam(),
        ignoreFog: Boolean(live.renderer?.ignoreFog),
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
    if (live.sim.gameMode === 'siege_protocol') {
      const wsSnap = live.sim.waveSurvival?.getSnapshot?.();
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
    if (!live.sim || live.sim.isCinematicLocked?.() || isOpeningCameraHeld()) return;
    if (!Number.isFinite(x) || !Number.isFinite(z)) return;
    cancelCameraGlide();
    camera.jumpTo(x, z);
    if (typeof audio.playRadarPing === 'function') {
      audio.playRadarPing('lock', live.sim.teams?.[getLocalTeam()]?.faction);
    } else {
      audio.playClick();
    }
  };

  /** Select the unit at `cycleIdx` among your matching units and centre on it. Returns the next index. */
  const selectNextWorker = (matches: (u: SimUnitState) => boolean, cycleIdx: number): number => {
    const localTeam = getLocalTeam();
    const workers = (live.sim?.units ?? []).filter((u) => u && u.team === localTeam && matches(u));
    if (workers.length === 0) return cycleIdx;
    const worker = workers[cycleIdx % workers.length];
    uiState.selectedIds = [worker.id];
    camera.jumpTo(worker.x ?? worker.wx ?? WORLD_SIZE * 0.5, worker.z ?? worker.wz ?? WORLD_SIZE * 0.5);
    audio.playClick();
    return (cycleIdx + 1) % workers.length;
  };

  const jumpToHarvester = () => {
    if (!live.sim || live.sim.isCinematicLocked?.() || isOpeningCameraHeld()) return;
    cancelCameraGlide();
    harvCycleIdx = selectNextWorker((u) => isHarvesterDockUnit(u), harvCycleIdx);
  };

  const jumpToSalvager = () => {
    if (!live.sim || live.sim.isCinematicLocked?.() || isOpeningCameraHeld()) return;
    cancelCameraGlide();
    salvCycleIdx = selectNextWorker((u) => isSalvagerDockUnit(u), salvCycleIdx);
  };

  const selectAllArmy = () => {
    if (!live.sim) return;
    const localTeam = getLocalTeam();
    const gameMode = live.sim.gameMode;
    const includeAllDetachment = isCampaignDetachmentSelectionMode(live.sim);
    const ids = live.sim.units
      .filter(
        (u) =>
          u &&
          !u.dead &&
          u.hp > 0 &&
          u.team === localTeam &&
          !isCampaignConvoyUnit(live.sim, u.id) &&
          (includeAllDetachment || isArmyUnit(u, gameMode))
      )
      .map((u) => u.id);
    if (ids.length > 0) {
      uiState.selectedIds = ids;
      audio.playClick();
    }
  };

  const openTechTree = (focusNodeId?: string) => {
    live.renderer?.finishFactionIcons();
    live.dialogs.openTechTree(live.sim as unknown as SimulationLike | null, {
      currentlyPaused: uiState.paused,
      focusNodeId: focusNodeId || null,
    });
    audio.playClick();
  };

  const activatePower = (powerId: string) => {
    if (!live.sim || isObserving()) return;
    const localTeam = getLocalTeam();
    const def = (POWERS as Record<string, PowerDef | undefined>)[powerId];
    if (!def) return;
    const team = live.sim.teams?.[localTeam];
    if (!team) return;

    const ownedActive = new Set<string>();
    for (const b of live.sim.buildings || []) {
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
      (Boolean(team.lowPower) || Boolean(live.sim.doomsday?.active && !live.sim.doomsday.hasReadyLauncher(localTeam)));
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
    // Campaign broadcasts, field orders and radio already account for the battle's actual outcome.
    if (!live.settings.localAiEnabled || live.sim?.campaignRuntime) return;
    const activeSim = live.sim;
    const fac = faction || live.sim?.teams?.[getLocalTeam()]?.faction || 'ironbloom';
    void localAi.generateFactionBanter({ faction: fac, event, context, bypassCooldown }).then((res) => {
      if (!res?.text) return;
      if (!live.sim || live.sim !== activeSim || live.sim.gameOver || live.dialogsRef?.isAnyModalOpen?.()) return;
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
  live.replayPovMode = 'observer';

  let seekResumePlaying = false;
  const replayEvents = new ReplayEventTracker();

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
    live.replayPovMode = pov || 'observer';
    if (!live.sim || !isObserving()) {
      // A player's own client keeps its own fog; only observers pick a POV.
      live.replayPovMode = 'observer';
      live.povTeam = -1;
      live.observerHud?.setPovMode?.(live.replayPovMode);
      return;
    }
    live.observerHud?.setPovMode?.(live.replayPovMode);
    if (live.replayPovMode === 'observer') {
      live.povTeam = -1;
      if (live.renderer) live.renderer.ignoreFog = true;
      if (replayPovSelect && replayPovSelect.value !== 'observer') {
        replayPovSelect.value = 'observer';
      }
      syncReplayPovListboxUi('observer');
      const obsView = (getRenderSim() || live.sim) as unknown as HudSimLike;
      siegeCueTracker.seedFromSim(obsView);
      doomsdayCueTracker.seedFromSim(obsView);
      return;
    }
    // The POV is a render and fog choice: the renderer, minimap and HUD read a view of the sim
    // (getRenderSim) that reports this team. sim.localTeam, sim.playerTeam and sim.fog are untouched.
    const idx = clamp(Math.floor(Number(live.replayPovMode) || 0), 0, Math.max(0, (live.sim.teams?.length || 1) - 1));
    live.povTeam = idx;
    if (live.renderer) live.renderer.ignoreFog = false;
    povViews.get(live.sim, idx).refresh();
    const povView = (getRenderSim() || live.sim) as unknown as HudSimLike;
    siegeCueTracker.seedFromSim(povView);
    doomsdayCueTracker.seedFromSim(povView);
    const teamFaction = live.sim.teams?.[idx]?.faction;
    if (teamFaction) {
      live.hud?.setFactionTheme(teamFaction);
    }
    if (replayPovSelect && replayPovSelect.value !== String(idx)) {
      replayPovSelect.value = String(idx);
    }
    syncReplayPovListboxUi(String(idx));
  };

  const syncReplayPovOptions = () => {
    if (!replayPovSelect || !live.sim) return;
    replayPovSelect.replaceChildren();
    const obsOpt = document.createElement('option');
    obsOpt.value = 'observer';
    obsOpt.textContent = getReplayPovLabel('observer', undefined, 0);
    replayPovSelect.appendChild(obsOpt);
    const teams = live.sim.teams || [];
    const youTeam = getLocalTeam();
    for (let i = 0; i < teams.length; i++) {
      const opt = document.createElement('option');
      opt.value = String(i);
      opt.textContent = getReplayPovLabel(i, teams[i]?.faction, youTeam);
      replayPovSelect.appendChild(opt);
    }
    const targetVal = live.replayPovMode === 'observer' || live.povTeam < 0 ? 'observer' : String(live.povTeam);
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

  replayPovSelect?.addEventListener(
    'change',
    () => {
      applyReplayPov(replayPovSelect.value);
      audio.playClick();
    },
    app.events()
  );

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
    replayPovTrigger.addEventListener(
      'click',
      () => {
        if (replayPovListbox.hidden) openPovMenu('selected');
        else closeReplayPovMenu();
      },
      app.events()
    );
    replayPovTrigger.addEventListener(
      'keydown',
      (e: KeyboardEvent) => {
        if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          openPovMenu('selected');
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          openPovMenu('last');
        }
      },
      app.events()
    );
    replayPovListbox.addEventListener(
      'click',
      (e: MouseEvent) => {
        const li = (e.target as HTMLElement | null)?.closest<HTMLLIElement>('[role="option"]');
        commitPovOption(li || null);
      },
      app.events()
    );
    replayPovListbox.addEventListener(
      'keydown',
      (e: KeyboardEvent) => {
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
      },
      app.events()
    );
    document.addEventListener(
      'pointerdown',
      (e: PointerEvent) => {
        if (replayPovListbox.hidden) return;
        const target = e.target as Node | null;
        if (target && !replayPovTrigger.contains(target) && !replayPovListbox.contains(target)) {
          closeReplayPovMenu();
        }
      },
      app.events()
    );
  }

  live.syncReplayBarUi = () => {
    const pb = replayManager.playback;
    const active = Boolean(pb);
    if (replayBarEl) replayBarEl.hidden = !active || Boolean(live.observerHud?.active);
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
    if (live.activeSeekToken) {
      live.activeSeekToken.cancelled = true;
      live.activeSeekToken = null;
      setRenderFxSeeking(live.renderer, false, live.sim as unknown as RenderSimulationLike | null);
    }
    live.observerAutoDirector = false;
    live.defeatedObserverActive = false;
    live.observerHud?.exit();
    live.hud?.setReadOnly?.(false);
    live.input?.setReadOnly?.(false);
    if (live.renderer) live.renderer.ignoreFog = false;
    live.povTeam = -1;
    live.replayPovMode = 'observer';
    povViews.clear();
    if (!replayManager.playback) return;
    replayManager.stopPlayback();
    live.syncReplayBarUi();
    syncWakeLockWanted();
  };

  const finishReplaySeek = () => {
    live.activeSeekToken = null;
    setRenderFxSeeking(live.renderer, false, live.sim as unknown as RenderSimulationLike);
    // Announcements and toasts queued while fast-forwarding belong to skipped time.
    discardPendingSimEvents();
    audio.clearAnnouncements?.({ stopActive: true, fadeOutSec: 0.05 });
    live.consumeSelectionSwaps();
  };
  live.observerHud = new ObserverHud(undefined, undefined, {
    onTogglePause: () => togglePause(),
    onSetSpeed: (speed: number) => {
      currentReplaySpeed = speed;
      replayManager.setPlaybackSpeed(speed);
      live.syncReplayBarUi();
      audio.playClick();
    },
    onSeekTick: (targetTick: number) => {
      const pb = replayManager.playback;
      if (!pb || !live.sim) return;
      if (live.activeSeekToken) live.activeSeekToken.cancelled = true;
      const token = { cancelled: false };
      const wasPlaying = live.activeSeekToken ? seekResumePlaying : pb.playing && !pb.paused;
      seekResumePlaying = wasPlaying;
      live.activeSeekToken = token;
      // Effects from fast-forwarded time spawn no particles, shake, hitstop or impact frames.
      setRenderFxSeeking(live.renderer, true);
      // Hold playback while the seek runs so the frame loop cannot step past the target.
      pb.pause();
      void pb
        .seekToTickAsync(targetTick, live.sim as unknown as ReplaySimLike, {
          chunkSize: 120,
          maxChunkMs: 28,
          signal: token,
        })
        .then(() => {
          if (token.cancelled) return;
          finishReplaySeek();
          if (live.replayPovMode !== 'observer') {
            applyReplayPov(live.replayPovMode);
          }
          live.minimap?.invalidateTerrain();
          if (wasPlaying && !pb.ended) {
            pb.play();
            setPaused(false);
          } else {
            pb.pause();
            setPaused(true);
          }
          live.syncReplayBarUi();
        })
        .catch((error: unknown) => {
          // Leaves the player with a paused replay and not with one that seeks for ever.
          if (live.activeSeekToken === token) live.observerHud.cb.onCancelSeek?.();
          throw error;
        });
    },
    onCancelSeek: () => {
      const pb = replayManager.playback;
      if (!live.activeSeekToken || !pb || !live.sim) return;
      live.activeSeekToken.cancelled = true;
      finishReplaySeek();
      live.minimap?.invalidateTerrain();
      pb.pause();
      setPaused(true);
      live.syncReplayBarUi();
    },
    onSelectPov: (pov: string) => {
      applyReplayPov(pov);
      audio.playClick();
    },
    onFocusTeam: (_teamId: number, wx: number, wz: number) => {
      live.observerAutoDirector = false;
      live.observerHud?.setAutoDirector(false);
      setObserverCameraTarget(wx, wz, true);
      audio.playClick();
    },
    onToggleDirector: (enabled: boolean) => {
      live.observerAutoDirector = enabled;
      audio.playClick();
    },
    onExit: () => {
      if (live.observerHud.mode === 'live' && !replayManager.playback) {
        live.hud?.cb?.onOpenMenu?.();
        audio.playClick();
        return;
      }
      stopReplayPlayback();
      setPaused(true);
      live.dialogs.openSkirmish({ isPauseMenu: false, currentlyPaused: true, settings: live.settings });
      audio.playClick();
    },
  });

  const leaveActiveMultiplayerForSolo = () => {
    clearStaleJoinTimer();
    matchmaker.closeRoom();
    if (netSession.isOnline()) {
      netSession.leave();
      updateHudNetStatus();
    }
    live.dialogsRef?.clearMultiplayerChat?.();
    live.dialogsRef?.syncMultiplayerState?.(buildUiNetState());
  };

  const showFactionIcons = (icons: Record<string, string>) => {
    live.hud.setFactionIcons?.(icons);
    live.dialogs.setFactionIcons?.(icons);
  };

  /** Get the icons of the commander chosen in the lobby ready before the match. */
  const readyLobbyIcons = (faction = live.dialogs._getLocalSlotFaction()) => {
    if (faction && Object.hasOwn(FACTIONS, faction)) live.renderer?.bakeFactionIconsWhenIdle(faction);
  };

  const initMatchMapPresentation = (resolvedPlayerFaction: string, behindLobby = false) => {
    if (!live.sim) return;
    live.renderer?.initMap(live.sim.map);
    perfGovernor.forgetTrials();
    live.minimap.invalidateTerrain();
    live.hud.setFactionTheme(resolvedPlayerFaction);
    audio.setLocalFaction?.(resolvedPlayerFaction);
    audio.resetMixAfterDefeat?.();
    ambience.reset();
    holoComms.preloadPortrait(resolvedPlayerFaction);
    if (behindLobby) return;
    try {
      const bakedIcons = live.renderer?.bakeFactionIcons?.(resolvedPlayerFaction);
      if (bakedIcons) showFactionIcons(bakedIcons);
    } catch (err) {
      console.warn('Icon bake failed:', err);
    }
  };

  const newSeedRematch = new NewSeedRematch();
  app.own(() => newSeedRematch.drop());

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

    live.inputRef?.groups?.clear?.();
    live.inputRef?.resetInputState?.();
    live.inputRef?.clearCameraBookmarks?.();

    live.hudRef?.resetForMatch?.();
    holoComms.resetForMatch?.();
    siegeCueTracker.reset();
    doomsdayCueTracker.reset();
    live.webMcp?.clearChat?.();
    live.dialogsRef?.clearMultiplayerChat?.();
    live.dialogsRef?.resetPublishPanels?.();

    live.cinematicReturnCam = null;
    live.wasCinematicActive = false;
    live.disasterCameraPose = null;
    camera.focusElevation = 0;
    live.lastCinKind = '';
    live.lastCinTitle = '';
    live.lastCinSubtitle = '';
    if (cataclysmOverlayEl) {
      cataclysmOverlayEl.classList.remove('is-active');
      cataclysmOverlayEl.hidden = true;
      cataclysmOverlayEl.setAttribute('aria-hidden', 'true');
    }

    live.deferredIntroToast = null;
    live.lastCataclysmMusic = false;
    live.sectorNewsHeadline = '';
    live.sectorNewsBatchLines = [];
    live.sectorAdSlogans = [];
    live.sectorShopNames = [];
    placeKillsByName.clear();
    placeLossesByName.clear();
    trackedCombatCoords.clear();
    combatSweepStamp = 0;
    live.lastTickerRefreshSec = -999;
    live.lastDestroyedBridgeCount = 0;
    live.lastTickerDisaster = '';
    live.lastCapturedRelics = 0;
    live.lastFrameSimTick = -1;
    live.lastObserverHudSig = '';
    live.lastSignageExtractTick = -1;
    live.lastSignageExtractSec = -999;
    live.canvasCssDirty = true;

    live.lastYardHpRatio = 1.0;
    lastYardNotice = -Infinity;
    live.hadLocalYard = false;
    live.accumulator = 0;
    live.autosaveAccum = 0;
    harvCycleIdx = 0;
    salvCycleIdx = 0;
  };

  const startSkirmish = (opts: MatchOpts = {}): void => startSkirmishWith(bindings, opts);

  live.pushMatchHistoryGuard = () => {
    try {
      window.history?.pushState?.({ malfutureMatch: true }, '');
      historyGuardPushed = true;
    } catch {
      // Ignore restricted history APIs (e.g. file://)
    }
  };

  const buildSavePayload = (): SavedMatchPayload | null => {
    if (!live.sim || typeof live.sim.serializeState !== 'function') return null;
    const mapId = live.currentMatchOpts.mapId || live.currentMatchOpts.map || live.sim.map?.id || 'rustbasin';
    const mapName = MAPS[mapId]?.name || (mapId === 'procedural' ? 'Procedural Sector' : live.sim.map?.name || mapId);
    const localTeam = getLocalTeam();
    const factionId = live.sim.teams?.[localTeam]?.faction || live.currentMatchOpts.playerFaction || 'ironbloom';
    const factionName = FACTIONS[factionId]?.name || factionId;
    let p0Bldgs = 0;
    let p0Units = 0;
    for (const b of live.sim.buildings || []) {
      if (b && !b.dead && b.hp > 0 && b.team === localTeam) p0Bldgs++;
    }
    for (const u of live.sim.units || []) {
      if (u && !u.dead && u.hp > 0 && u.team === localTeam) p0Units++;
    }
    return {
      v: 1,
      mapgenVersion: live.sim.map?.mapgenVersion ?? MAPGEN_VERSION,
      savedAt: Date.now(),
      matchConfig: { ...live.currentMatchOpts },
      camera: {
        x: camera.targetX,
        z: camera.targetZ,
        yaw: camera.yaw,
        pitch: camera.pitch,
        height: camera.height,
        zoom: camera.height,
      },
      sim: live.sim.serializeState(),
      summary: {
        mapId,
        mapName,
        factionName,
        elapsedSec: Math.round(live.sim.time || 0),
        buildings: p0Bldgs,
        units: p0Units,
      },
    };
  };

  const restoreSavedPayload = (rawSaved: unknown): boolean => restoreSavedPayloadWith(bindings, rawSaved);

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
    live.dialogsRef?.setAutosaveNotice?.(message);
    live.hudRef?.showToast?.(message, 6000);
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
    live.dialogsRef?.setAutosaveInfo?.(null);
  };

  const saveAutosave = () => {
    if (netSession.isOnline() || replayManager.playback) return false;
    if (live.campaignSession?.isActive() || live.sim?.campaignRuntime) return false;
    if (!live.sim || live.sim.gameOver || live.sim.winner != null) return false;
    const payload = buildSavePayload();
    if (!payload) return false;
    void storage.saveAutosave(payload).then((res) => {
      if (res && !res.ok && res.errorCode === 'QuotaExceededError') {
        live.hudRef?.showToast?.(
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
      live.hudRef?.showToast?.(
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
      hasActiveMatch: Boolean(
        live.sim && !live.sim.gameOver && live.dialogsRef?.hasActiveMatch && !replayManager.playback
      ),
      canExportReplay: Boolean(
        !replayManager.playback && (replayManager.isRecording() || replayManager.getCommandCount() > 0)
      ),
      playbackState: replayManager.playback ? replayManager.playback.getState() : { speed: currentReplaySpeed },
    };
  };

  const refreshSavesDialog = async () => {
    live.dialogsRef?.renderSavesAndReplays?.(await loadSavesDialogState());
  };

  const openSavesDialogWithState = async (currentlyPaused: boolean) => {
    const state = await loadSavesDialogState();
    live.dialogsRef?.renderSavesAndReplays?.(state);
    live.dialogs.openSavesDialog(state, { currentlyPaused });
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
    live.dialogs._wasPausedBeforeModal = false;
    live.dialogs.closeAll();
    live.dialogs.hasActiveMatch = true;
    document.body?.classList?.remove('in-lobby');
    startSkirmish(matchCfg);
    live.hud?.setReadOnly?.(true);
    live.input?.setReadOnly?.(true);
    live.replayPovMode = 'observer';
    live.observerHud?.enter('replay', 'observer');
    syncReplayPovOptions();
    applyReplayPov(live.replayPovMode);
    const pausedForBriefing = Boolean(opts.pausedForBriefing);
    const pb = replayManager.loadReplay(replayData, {
      sim: live.sim as unknown as ReplaySimLike | null,
      autoPlay: !pausedForBriefing,
      speed: currentReplaySpeed,
      onCheckpointMismatch: (info) => {
        live.observerHud?.showDivergenceWarning(info.replaySimVersion, info.currentSimVersion, info.tick);
      },
      onDivergenceCleared: () => {
        live.observerHud?.hideDivergenceWarning();
      },
      onVersionNotice: (replayVersion, currentVersion) => {
        live.observerHud?.showVersionMismatch(replayVersion, currentVersion);
      },
      onReplayAgain: (tick) => live.observerHud.cb.onSeekTick?.(tick),
      onEnded: () => {
        live.syncReplayBarUi();
        syncWakeLockWanted();
        live.hudRef?.showToast?.(t('uiFront.main.replayFinished', undefined, 'Replay playback finished'), 2600);
      },
    });
    setPaused(pausedForBriefing);
    live.syncReplayBarUi();
    syncWakeLockWanted();
    if (!pausedForBriefing) {
      live.hudRef?.showToast?.(
        t('uiFront.main.replayPlaying', { speed: pb.getSpeed() }, `Playing .malfreplay (${pb.getSpeed()}×)`),
        2400
      );
    }
  };

  const publishReplayToServer = (
    source: 'current' | string,
    customTitle: string,
    scope: 'endgame' | 'saves'
  ): Promise<void> => publishReplayToServerWith(bindings, source, customTitle, scope);

  const exportCurrentReplay = (): Promise<void> => exportCurrentReplayWith(bindings);

  btnReplayToggle?.addEventListener(
    'click',
    () => {
      const pb = replayManager.playback;
      if (!pb) return;
      if (pb.ended) {
        startReplayPlayback(pb.replay);
      } else {
        pb.togglePause();
        setPaused(!pb.playing || pb.paused);
        live.syncReplayBarUi();
        syncWakeLockWanted();
      }
      audio.playClick();
    },
    app.events()
  );
  btnReplayExit?.addEventListener(
    'click',
    () => {
      stopReplayPlayback();
      ambience.reset();
      setPaused(true);
      live.dialogs.openSkirmish({ isPauseMenu: false, currentlyPaused: true, settings: live.settings });
      audio.playClick();
    },
    app.events()
  );
  replayBarEl?.addEventListener(
    'click',
    (e) => {
      const btn = (e.target as Element | null)?.closest?.<HTMLElement>('[data-replay-speed]');
      if (!btn) return;
      const speed = Number(btn.dataset.replaySpeed) || 1;
      currentReplaySpeed = speed;
      replayManager.setPlaybackSpeed(speed);
      live.syncReplayBarUi();
      audio.playClick();
    },
    app.events()
  );

  /** Names the item and both shortfalls when a click cannot be paid for; silent when it can (#136). */
  const pushFundsToast = (
    kind: 'building' | 'unit' | 'research',
    def: BuildingDef | UnitDef | ResearchDef,
    faction: string | undefined
  ) => {
    if (!live.sim) return;
    const localTeam = getLocalTeam();
    const team = live.sim.teams[localTeam];
    if (!team) return;
    const eff = getEffectiveItemCost(live.sim as unknown as HudSimLike, localTeam, kind, def);
    const sf = computeBuildShortfall(eff.vtx, eff.alloy, team.credits ?? 0, team.alloy ?? 0);
    if (!sf.isShort) return;
    const name =
      formatEntityDisplayName(kind, def.id || '', faction || 'ironbloom') || getDefName(def, faction) || def.name;
    live.hud.hudV2?.pushToast?.(
      t('uiFront.main.insufficientResources', undefined, 'INSUFFICIENT RESOURCES'),
      formatFundsToastDetail(name, sf),
      'warning',
      3200
    );
    if (!live.sim.gameOver) audio.playAnnouncement?.('insufficient_funds', faction);
  };

  const triggerProductionClick = (kind: string, type: string, event: MouseEvent | null = null): void =>
    triggerProductionClickWith(bindings, kind, type, event);

  const revealDeployedMapOnLoadingScreen = () => {
    const mapData = live.sim?.map as
      | {
          id?: string;
          name?: string;
          size?: number;
          mapTheme?: import('../game/types.js').MapTheme | null;
          worldGraph?: import('../game/types.js').WorldGraph;
          breachPortals?: ReadonlyArray<Partial<import('../game/types.js').SiegePortalDef>>;
        }
      | undefined;
    if (mapData?.worldGraph) {
      const breachPortals =
        live.sim?.gameMode === 'siege_protocol' && typeof live.sim.waveSurvival?.getPortals === 'function'
          ? live.sim.waveSurvival.getPortals()
          : mapData.breachPortals;
      bootSplash.setMatchContext({
        mapId: mapData.id,
        mapName: mapData.name || MAPS[mapData.id || '']?.name || mapData.id,
        mapTheme: mapData.mapTheme ?? null,
        gameMode: live.sim?.gameMode,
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
      live.loadingScreenHoldsIntro = false;
      const reveal = live.onIntroReveal;
      live.onIntroReveal = null;
      reveal?.();
      bootSplash.setStage(100, t('uiFront.main.boot.sectorOnline', undefined, 'SECTOR ONLINE'));
      void bootSplash.complete({ waitForStart: false });
    }, LOADING_SCREEN_REVEAL_MS);
  };

  // The lobby setup of a solo launch is kept for the next visit (malfuture.skirmishSetup.v1). Read the
  // lobby before the launch writes the resolved factions and numeric seed back into it.
  const rememberSkirmishSetup = (trigger: string, relaunch = false) => {
    const online = netSession.isOnline();
    if (!shouldRememberSkirmishSetup({ trigger, online, lobbyRole: live.dialogs.mpState?.role })) return;
    const captured = captureSkirmishSetup(live.dialogs.lobbyState, live.dialogs._getActivePlayerCount());
    saveSkirmishSetup(relaunch ? carryRelaunchChoices(loadSkirmishSetup(), captured, live.currentMatchOpts) : captured);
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
    live.loadingScreenHoldsIntro = true;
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
          live.loadingScreenHoldsIntro = false;
          bootSplash.skipImmediate();
          throw err;
        }
        revealDeployedMapOnLoadingScreen();
      })
    );
  };

  live.consumeSelectionSwaps = () => {
    if (!live.sim || !Array.isArray(live.sim._selectionSwaps) || live.sim._selectionSwaps.length === 0) return;
    const localTeam = getLocalTeam();
    while (live.sim._selectionSwaps.length > 0) {
      const sw = live.sim._selectionSwaps.shift();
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
    if (!live.sim) return false;
    const localTeam = getLocalTeam();
    const idSet = new Set(uiState.selectedIds || []);
    const yard = (live.sim.buildings || []).find(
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
      live.sim.startPackYard?.(localTeam, yard.id);
    }
    audio.playClick();
    return true;
  };

  const handleDeployMcv = (): boolean => {
    if (!live.sim) return false;
    const localTeam = getLocalTeam();
    const idSet = new Set(uiState.selectedIds || []);
    const mcvs = (live.sim.units || []).filter(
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
      for (const id of unitIds) live.sim.deployMcv?.(localTeam, id);
      live.consumeSelectionSwaps();
    }
    audio.playClick();
    return true;
  };

  const triggerNomadicPackOrJump = () => {
    const resolved = resolveLocalYardAndCancelGlide();
    if (!resolved || !live.sim) return;
    const { localTeam, yard } = resolved;
    if (yard) {
      uiState.selectedIds = [yard.id];
      camera.jumpTo(yard.x, yard.z);
      if (!yard.packing && (yard.buildProgress ?? 1) >= 1 && observerGate.canCommand()) {
        if (!dispatchCommand('packYard', { buildingId: yard.id })) {
          live.sim.startPackYard?.(localTeam, yard.id);
        }
      }
      audio.playClick();
      return;
    }
    const mcv = live.sim.units.find(
      (u) => u && !u.dead && u.hp > 0 && u.team === localTeam && (u.type === 'mcv' || UNITS[u.type]?.isMcv)
    );
    if (mcv) {
      uiState.selectedIds = [mcv.id];
      camera.jumpTo(mcv.x, mcv.z);
      audio.playClick();
    }
  };

  const handlePackOrDeploy = () => {
    if (!handlePackYard() && !handleDeployMcv() && live.sim?.gameMode === 'nomadic_mcv') {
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
    live.dialogsRef?.renderOpenLobbies?.(res.rooms, {
      unavailable: res.unavailable,
      error: res.error,
    });
  };

  const runQuickMatch = (
    callsign: string,
    desiredPlayers = 0,
    rawInitialLobby: unknown = {},
    exclude: string[] = [],
    retryCount = 0
  ): Promise<void> => runQuickMatchWith(bindings, callsign, desiredPlayers, rawInitialLobby, exclude, retryCount);

  const deployOrbital = (front: OrbitalFront, mapId: string, showPentadOpening = false) => {
    unlockAudio();
    leaveActiveMultiplayerForSolo();
    live.dialogs.closeAll();
    live.dialogs.hasActiveMatch = true;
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
    !live.currentMatchWasMultiplayer && !netSession.isOnline() && !replayManager.playback && getLocalTeam() === 0
      ? orbitalFrontFor(live.currentMatchOpts)
      : undefined;
  const repeatOrbital = (advance: boolean) => {
    const front = currentFront();
    if (!front || !live.currentMatchOpts.mapId) return false;
    deployOrbital(front, advance ? nextOrbitalMap(live.currentMatchOpts.mapId) : live.currentMatchOpts.mapId);
    return true;
  };

  const launchSoloRematch = (rawOpts?: unknown): void => {
    if (repeatOrbital(false)) return;
    const opts = (rawOpts && typeof rawOpts === 'object' ? rawOpts : {}) as MatchOpts;
    rememberSkirmishSetup('playAgain', true);
    unlockAudio();
    leaveActiveMultiplayerForSolo();
    clearAutosave();
    const switchingMap = Boolean(opts.mapId && opts.mapId !== live.currentMatchOpts.mapId && opts.seed === undefined);
    const baseOpts: MatchOpts = switchingMap
      ? (() => {
          const { seed: _prevSeed, ...rest } = live.currentMatchOpts;
          return rest;
        })()
      : live.currentMatchOpts;
    startSkirmish({ ...baseOpts, ...opts, startPaused: false });
  };

  const syncDefeatedObserverMode = (spectate = false) => {
    if (!live.sim || replayManager.playback || live.defeatedObserverActive) return;
    if (!shouldEnterDefeatedObserver(live.sim)) return;
    if (!spectate && offerSoloDefeat(live.sim, live.currentMatchWasMultiplayer || netSession.isOnline())) {
      if (soloDefeat.open) return;
      const lost = live.sim;
      const player = lost.teams[lost.localTeam];
      setPaused(true);
      clearAutosave();
      live.input?.releaseLocks?.();
      live.hudRef?.setReadOnly?.(true);
      live.inputRef?.setReadOnly?.(true);
      if (!live.matchHistoryRecorded) {
        live.matchHistoryRecorded = true;
        recordMatchResult({
          victory: false,
          faction: player.faction,
          difficulty: lost.teams.find((v) => !v.isHuman)?.difficulty || live.currentMatchOpts.difficulty || 'normal',
        });
        live.dialogs.syncMatchHistoryBadge?.();
      }
      soloDefeat.show((choice) => {
        if (live.sim !== lost) return;
        if (choice === 'spectate') {
          syncDefeatedObserverMode(true);
          setPaused(false);
          return;
        }
        if (replayManager.isRecording())
          live.lastFinalizedReplay = replayManager.stopRecording(lost.tick, buildReplaySummary(lost));
        live.dialogs.hasActiveMatch = false;
        live.accumulator = 0;
        live.sim = null;
        if (choice === 'restart') launchSoloRematch();
        else {
          live.observerHud.exit();
          music.setContext({ mode: 'menu', matchOver: false });
          document.body?.classList?.add('in-lobby');
          live.dialogs.openSkirmish({
            isPauseMenu: false,
            currentlyPaused: true,
            settings: live.settings,
            view: 'menu',
          });
          syncWebMcp();
          syncWakeLockWanted();
        }
      });
      return;
    }
    live.defeatedObserverActive = true;
    live.hadLocalYard = false;
    holoComms.clearYardDamage();
    live.hud?.setReadOnly?.(true);
    live.input?.setReadOnly?.(true);
    live.input?._abortWallPainting?.();
    uiState.placement.active = false;
    uiState.placement.type = null;
    uiState.mode = 'normal';
    uiState.selectedIds = [];
    uiState.selectedMapObject = null;
    live.povTeam = -1;
    live.replayPovMode = 'observer';
    if (live.renderer) live.renderer.ignoreFog = true;
    live.observerHud?.enter('live', 'observer');
    syncReplayPovOptions();
    const obsView = (getRenderSim() || live.sim) as unknown as HudSimLike;
    siegeCueTracker.seedFromSim(obsView);
    doomsdayCueTracker.seedFromSim(obsView);
    live.hudRef?.showToast?.(
      t('uiFront.main.defeatedObserverMode', undefined, 'Eliminated — Observer mode active'),
      3600
    );
    syncWebMcp();
  };

  const handleSurrender = () => {
    if (!live.sim || !observerGate.canSurrender(Boolean(live.sim.gameOver))) return;
    const localTeam = getLocalTeam();
    // The opening has no base left to play to, and its held clock would stop a spectator's match.
    if (!netSession.isOnline()) skipMatchIntro();
    if (!dispatchCommand('surrender', {})) {
      live.sim.surrenderTeam?.(localTeam);
      syncDefeatedObserverMode();
    }
    if (netSession.isOnline()) {
      netSession.sendChat?.(t('uiFront.main.surrenderChat', undefined, 'I surrender!'), 'all');
    }
    live.hudRef?.showToast?.(t('uiFront.main.surrenderedToast', undefined, 'You surrendered the match.'), 2800);
    audio.playClick();
  };

  const showCampaignDesk = async (commandId?: OrbitalFront['command']) => {
    live.dialogs.hasActiveMatch = false;
    live.dialogs.openSkirmish({ isPauseMenu: false, currentlyPaused: true, settings: live.settings, view: 'menu' });
    await live.dialogs.frontMenu.openCampaign(undefined, commandId);
  };

  live.campaignSession = createWarSession({
    syncWorkshopSelection() {
      if (live.sim && !isObserving()) uiState.selectedIds = workshopSelection(live.sim, uiState.selectedIds);
    },
    selectionHeat() {
      const game = live.sim;
      if (!game || uiState.selectedIds.length !== 1 || isObserving()) return null;
      const unit = game.unitById.get(uiState.selectedIds[0]);
      if (unit?.team === 0 && unit.hp > 0 && !unit.dead && unit.packedBuildingType === 'factory') return 0;
      const item = game.buildingById.get(uiState.selectedIds[0]);
      if (!item || item.team !== 0 || item.hp <= 0) return null;
      return warHeat(item, game);
    },
    issueFieldOrder(order) {
      if (!live.sim?.campaignRuntime || live.campaignSession?.isOverlayBlockingInput()) return false;
      if (dispatchCommand('campaign_field_order', { order })) return false;
      return Boolean(live.sim.executeNetCommand(0, 'campaign_field_order', { order }));
    },
    storageManager: storage,
    closeFrontMenu: () => {
      live.dialogs.frontMenu.closeCampaign({ restoreFocus: false });
      live.dialogs.closeAll();
      live.dialogs.hasActiveMatch = true;
    },
    openCampaignDesk: showCampaignDesk,
    setPaused: (paused: boolean) => {
      setPaused(paused);
    },
    setSkirmishMusicSuppressed: (suppressed: boolean) => {
      music.setSuppressed(suppressed);
    },
    setHorizonState: (horizonState) => {
      if (live.sim) {
        (live.sim as unknown as { horizonState?: 'intact' | 'rising' | 'fractured' }).horizonState = horizonState;
      }
    },
    getAudioSettings: campaignVolumeSettings,
    musicOutput: () => (audio.ctx && audio.musicGain ? { context: audio.ctx, bus: audio.musicGain } : undefined),
    startPentadSkirmish: (command, difficulty) => deployOrbital({ command, difficulty }, PENTAD_SKIRMISH_MAP_ID),
    loadCampaignModels,
    startCampaignMatch: (payload) => {
      unlockAudio();
      const op = operationFor(payload.request.scenarioId);
      startSkirmish({
        mapId: payload.map.campaign.spec.id,
        campaignMap: payload.map,
        campaignScenario: payload.scenarioDef,
        ...(op ? { slots: warSlots(op) } : {}),
        gameMode: 'skirmish',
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
      return live.sim;
    },
    getSim: () => live.sim,
    focusLocation: (x, z) => camera.jumpTo(x, z),
    frameDeployment(x, z, height) {
      camera.goalHeight = camera.height = clamp(height, camera.minHeight, camera.maxHeight);
      camera.jumpTo(x, z, true);
    },
    getControls: () => ({
      selectedIds: uiState.selectedIds,
      cameraX: camera.targetX,
      cameraZ: camera.targetZ,
      height: camera.height,
      groupCount: live.input?.groups.size ?? 0,
      placing: uiState.mode === 'place',
      placement: uiState.placement.active ? uiState.placement : null,
      paused: uiState.paused,
    }),
    isReducedMotion: () => resolveEffectiveReducedMotion(live.settings.reducedMotionMode),
    isSoundCaptionsEnabled: () => Boolean(live.settings.soundCaptionsEnabled),
    onSoundCaptionsChange: (enabled: boolean) => {
      applySettings({ soundCaptionsEnabled: enabled });
    },
  });

  live.dialogs = new DialogsController({
    onDeploy: handleDeployMatch,
    onStartSkirmish: handleDeployMatch,
    onGuidedSkirmish: (rawOpts: unknown = {}) => {
      const opts = (rawOpts && typeof rawOpts === 'object' ? rawOpts : {}) as MatchOpts;
      handleDeployMatch({ ...opts, forceFtue: true });
    },
    onLaunchCampaign: (request) => live.campaignSession?.launch(request),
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
      if (!live.settings.localAiEnabled) {
        applySettings({ localAiEnabled: true });
      }
      live.dialogs.setLocalAiStatus?.({
        statusLabel: t('uiFront.main.localAiDownloading', { pct: 0 }, 'Downloading 0%'),
        downloading: true,
        supported: true,
        availability: 'downloading',
      });
      const res = await localAi.downloadModel({
        onProgress: (ratio) => {
          const pct = Math.round((ratio || 0) * 100);
          live.dialogs.setLocalAiStatus?.({
            statusLabel: t('uiFront.main.localAiDownloading', { pct }, `Downloading ${pct}%`),
            downloading: true,
            supported: true,
            availability: 'downloading',
          });
        },
      });
      const status = await localAi.getStatus();
      live.dialogs.setLocalAiStatus?.({
        ...status,
        statusLabel: !res?.ok && res?.stalled && res.error ? res.error : status.statusLabel,
        stalled: Boolean(!res?.ok && res?.stalled),
      });
      if (res?.ok) {
        live.hudRef?.showToast?.(t('uiFront.main.localAiReady', undefined, 'On-Device AI model ready'), 2400);
      } else if (res?.error) {
        live.hudRef?.showToast?.(res.error, 3200);
      }
    },
    onInstallVoicePack: async () => {
      live.dialogs.setVoiceStatus?.({
        status: 'downloading',
        supported: true,
        localAvailable: false,
        downloading: true,
      });
      const res = await voiceCommander?.installLanguagePack?.();
      const status = await voiceCommander?.checkAvailability?.();
      if (status) {
        live.dialogs.setVoiceStatus?.(status);
      }
      if (res?.ok) {
        applySettings({ voiceCmdEnabled: true });
        const pttLabel = formatKeyCodeLabel(normalizeKeybindMap(live.settings.keybinds).voicePtt);
        live.hudRef?.showToast?.(
          t('uiFront.main.voicePackReady', { key: pttLabel }, `On-device Voice Pack ready (Hold ${pttLabel})`),
          2600
        );
      } else {
        live.hudRef?.showToast?.(
          res?.error ||
            t('uiFront.main.voicePackUnavailable', undefined, 'Voice pack install unavailable in this browser'),
          3200
        );
      }
    },
    onToggleChatTranslation: (enabled: boolean) => {
      if (enabled && !live.settings.localAiEnabled) {
        applySettings({ localAiEnabled: true });
      }
    },
    onModalOpen: () => {
      live.inputRef?.releaseLocks?.();
    },
    onModalClose: () => {
      void live.inputRef?.onModalClose?.();
      syncWebMcp();
      syncWakeLockWanted();
    },
    onEndgameClose: (choice) => {
      if (choice !== 'new-seed') newSeedRematch.drop();
      holoComms.resetDefeatOverlay?.();
      audio.resetMixAfterDefeat?.();
      localAi.releaseSessions?.();
      live.endScreenDismissed = true;
      syncWebMcp();
    },
    onCommandMenuAction: async (
      action: 'settings' | 'saves' | 'tech' | 'manual' | 'skirmish' | 'restart_chapter' | 'campaign_desk'
    ) => {
      const priorPaused = netSession.isOnline() ? false : live.dialogs._wasPausedBeforeModal;
      if (action === 'restart_chapter') {
        await live.campaignSession?.restartCurrentChapter();
        return;
      }
      if (action === 'campaign_desk') {
        live.campaignSession?.returnToCampaignDesk();
        return;
      }
      if (action === 'settings') {
        live.dialogs.openSettings(live.settings, { currentlyPaused: priorPaused });
      } else if (action === 'saves') {
        await openSavesDialogWithState(priorPaused);
      } else if (action === 'tech') {
        live.renderer?.finishFactionIcons();
        live.dialogs.openTechTree(live.sim as unknown as Parameters<typeof live.dialogs.openTechTree>[0], {
          currentlyPaused: priorPaused,
        });
      } else if (action === 'manual') {
        live.dialogs.openHelp({
          currentlyPaused: priorPaused,
          factionId: live.sim?.teams?.[getLocalTeam()]?.faction || live.currentMatchOpts.playerFaction || 'ironbloom',
        });
      } else if (action === 'skirmish') {
        live.dialogs.openSkirmish({ isPauseMenu: true, currentlyPaused: priorPaused, settings: live.settings });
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
        live.hudRef?.showToast?.(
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
        live.hudRef?.showToast?.(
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
          live.hudRef?.showToast?.(t('uiFront.main.loadedSlot', { slot: slotUpper }, `Loaded ${slotUpper}`), 2200);
        } else {
          live.hudRef?.showToast?.(
            t('uiFront.main.slotEmptyInvalid', { slot: slotUpper }, `Slot ${slotUpper} is empty or invalid`),
            2400
          );
        }
      } catch (err) {
        live.hudRef?.showToast?.(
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
          live.hudRef?.showToast?.(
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
        live.hudRef?.showToast?.(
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
          live.hudRef?.showToast?.(t('uiFront.main.replayDataNotFound', undefined, 'Replay data not found'), 2400);
          return;
        }
        const replayData = await replayManager.importReplayData(bytes);
        startReplayPlayback(replayData);
      } catch (err) {
        const detail = getErrMsg(err);
        live.hudRef?.showToast?.(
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
      live.syncReplayBarUi();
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
      const rematchOpts = newSeedRematch.take({ ...live.currentMatchOpts, ...opts });
      live.dialogs.setSkirmishOptions(rematchOpts);
      if (!online) rememberSkirmishSetup('newSeedRematch', true);
      startSkirmish({ ...rematchOpts, startPaused: false });
    },
    onSwapSidesRematch: launchSoloRematch,
    onContinueEndless: () => {
      if (!live.sim || live.sim.gameMode !== 'siege_protocol') return;
      if (netSession.isGuest()) return;
      const continueTick = live.sim.tick;
      const ok = live.sim.continueSiegeEndless?.();
      if (!ok) return;
      if (!replayManager.playback) {
        replayManager.resumeRecording();
        replayManager.recordCommand(continueTick, Math.max(0, getLocalTeam()), 'continueSiegeEndless', {});
      }
      live.lastFinalizedReplay = null;
      live.lastFinalizedReplayBytes = null;
      netSession.resetReplayDelivery();
      if (live.currentMatchOpts.siegeConfig) {
        live.currentMatchOpts = {
          ...live.currentMatchOpts,
          siegeConfig: { ...live.currentMatchOpts.siegeConfig, variant: 'endless' },
        };
      }
      if (netSession.isHost()) {
        netSession.broadcastSnapshot(live.sim as unknown as SimulationLike, { force: true });
      }
      live.endgameShown = false;
      live.defeatSequencePending = false;
      live.matchHistoryRecorded = false;
      live.endScreenDismissed = false;
      setPaused(false);
      live.dialogs.hasActiveMatch = true;
      music.setContext({ mode: 'ambient', matchOver: false });
      siegeCueTracker.seedFromSim((getRenderSim() || live.sim) as unknown as HudSimLike);
      syncWebMcp();
      syncWakeLockWanted();
      const lt = getLocalTeam();
      const fac = live.sim.teams?.[lt]?.faction || 'ironbloom';
      live.hudRef?.hudV2?.pushToast?.(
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
        captions: live.settings.captionsEnabled,
      });
      audio.playRadarPing?.('lock', fac);
    },
    onReplayCoach: () => {
      resetFtueState();
      if (
        live.dialogsRef?.hasActiveMatch &&
        live.sim &&
        !live.sim.gameOver &&
        !replayManager.playback &&
        !netSession.isOnline() &&
        getLocalTeam() >= 0
      ) {
        ftueCoach.forceRestart(live.sim as unknown as FtueSimLike, {
          localTeam: getLocalTeam(),
          factionId: live.sim.teams?.[getLocalTeam()]?.faction || 'ironbloom',
        });
        live.hudRef?.showToast?.(t('uiFront.main.coachReactivated', undefined, 'First-Match Coach reactivated'), 2400);
      } else {
        live.hudRef?.showToast?.(
          t('uiFront.main.coachReset', undefined, 'First-Match Coach reset for next skirmish'),
          2400
        );
      }
      live.dialogsRef?.syncFtueUi?.();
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
        live.dialogsRef?.syncMultiplayerState?.(buildUiNetState());
        live.hudRef?.showToast?.(t('uiFront.main.roomPrivate', undefined, 'Room set to Private (unlisted)'), 2500);
        return;
      }
      const meta = computeMatchmakerLobbyMeta(netSession.getLobbyState());
      if (meta.players >= meta.maxPlayers) {
        live.hudRef?.showToast?.(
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
        live.dialogsRef?.syncMultiplayerState?.(buildUiNetState());
        live.hudRef?.showToast?.(
          t(
            'uiFront.main.roomListed',
            { code: netSession.roomCode },
            `Room ${netSession.roomCode} listed in Open Lobbies`
          ),
          2800
        );
      } catch (err) {
        live.hudRef?.showToast?.(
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
        live.dialogsRef?.syncMultiplayerState?.(buildUiNetState());
        updateHudNetStatus();
        live.hudRef?.showToast?.(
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
        live.dialogs.syncMultiplayerState?.(buildUiNetState());
        updateHudNetStatus();
      } catch (err) {
        live.hudRef?.showToast?.(
          getErrMsg(err) || t('uiFront.main.hostRoomFailed', undefined, 'Failed to host room'),
          4000
        );
        live.dialogs.syncMultiplayerState?.(buildUiNetState());
      }
    },
    onJoinMultiplayer: async (roomCode: string, callsign: string) => {
      unlockAudio();
      clearStaleJoinTimer();
      await matchmaker.closeRoom();
      try {
        await netSession.join(roomCode, callsign || 'Commander');
        live.dialogs.syncMultiplayerState?.(buildUiNetState());
        updateHudNetStatus();
      } catch (err) {
        live.hudRef?.showToast?.(
          getErrMsg(err) || t('uiFront.main.joinRoomFailed', undefined, 'Failed to join room'),
          4000
        );
        live.dialogs.syncMultiplayerState?.(buildUiNetState());
      }
    },
    onLeaveMultiplayer: () => {
      clearStaleJoinTimer();
      matchmaker.closeRoom();
      netSession.leave();
      stopHostBackgroundTicker();
      live.dialogs.syncMultiplayerState?.(buildUiNetState());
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
        live.dialogs.setManualOfferToken?.(tok);
        live.dialogs.syncMultiplayerState?.(buildUiNetState());
        updateHudNetStatus();
        return tok;
      } catch (err) {
        live.hudRef?.showToast?.(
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
        live.dialogs.setManualAnswerToken?.(ans);
        live.dialogs.syncMultiplayerState?.(buildUiNetState());
        updateHudNetStatus();
        return ans;
      } catch (err) {
        live.hudRef?.showToast?.(
          getErrMsg(err) || t('uiFront.main.manualInviteInvalid', undefined, 'Invalid manual invite token'),
          4000
        );
        return '';
      }
    },
    onManualCompleteAnswer: async (answerTok: string) => {
      try {
        await netSession.completeManualAnswerToken(answerTok);
        live.dialogs.syncMultiplayerState?.(buildUiNetState());
        updateHudNetStatus();
      } catch (err) {
        live.hudRef?.showToast?.(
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
      if (!paused) live.renderer?.dropIdleIcons();
      if (!netSession.isOnline()) {
        setPaused(paused);
      }
      syncWebMcp();
      syncWakeLockWanted();
      if (!live.dialogsRef?.isAnyModalOpen?.()) {
        void live.inputRef?.syncPlatformLocks?.().then(() => syncRtsStatusUi());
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
      if (live.dialogsRef) live.dialogsRef._wasPausedBeforeModal = false;
      live.dialogsRef?.closeAll();
      setPaused(false);
      triggerProductionClick(kind, id);
    },
  });
  live.dialogsRef = live.dialogs;
  live.dialogs.rendererName = () => readRendererName(gl);

  // Wire NetSession lifecycle & sync events
  bindMultiplayer(bindings);
  // Host: send the finished match's replay to guests that asked for it. netSession answers each
  // guest once per match and only after `markMatchOver()`; guests drop any other transfer.

  // Every asking guest gets the replay or a refusal it shows, so none waits for good.
  const sendFinalReplayToPeers = async (peerIds: string[]) => {
    if (!netSession.isHost() || !peerIds.length) return;
    const replay = live.lastFinalizedReplay;
    let bytes: Uint8Array | null = null;
    if (replay) {
      try {
        bytes = live.lastFinalizedReplayBytes ?? (await replayManager.exportReplayBytes(replay));
      } catch {
        bytes = null;
      }
      if (replay !== live.lastFinalizedReplay) bytes = null;
      else if (bytes) live.lastFinalizedReplayBytes = bytes;
    }
    if (bytes && !replayFitsGuestTransfer(bytes.byteLength) && !live.replayTooLargeWarned) {
      live.replayTooLargeWarned = true;
      const sizeMb = (bytes.byteLength / 1048576).toFixed(1);
      live.hudRef?.showToast?.(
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
    live.hudRef?.showToast?.(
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
    live.lastFinalizedReplay = replayData;
    live.lastFinalizedReplayBytes = bytes;
    const mapId = replayData.header?.mapId || (typeof meta?.mapId === 'string' ? meta.mapId : '') || 'skirmish';
    live.dialogs.enableEndgameReplay(replayData.header?.title || (typeof meta?.title === 'string' ? meta.title : ''));
    const sizeKb = (bytes.byteLength / 1024).toFixed(1);
    live.hudRef?.showToast?.(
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

  live.minimap = new MinimapController(minimapCanvas, {
    onPanCamera: (wx: number, wz: number) => {
      if (live.sim?.isCinematicLocked?.() || isOpeningCameraHeld()) return;
      cancelCameraGlide();
      camera.jumpTo(wx, wz);
      if (live.sim?.campaignRuntime) live.campaignSession?.observeCommand('minimap');
    },
    isAttackMoveMode: () => uiState.mode === 'attackMove',
    onIssueMove: (wx: number, wz: number, queue = false, attackMove = false) => {
      if (!live.sim || live.sim.isCinematicLocked?.() || isObserving()) return;
      const localTeam = getLocalTeam();
      const selectedUnits = live.sim.units.filter(
        (u) => u && u.hp > 0 && u.team === localTeam && uiState.selectedIds.includes(u.id)
      );
      if (selectedUnits.length > 0) {
        const unitIds = selectedUnits.map((u) => u.id);
        const useAttackMove = Boolean(attackMove || uiState.mode === 'attackMove');
        if (!dispatchCommand('move', { unitIds, x: wx, z: wz, attackMove: useAttackMove, queue })) {
          live.sim.issueMove(unitIds, wx, wz, { attackMove: useAttackMove, queue });
        }
        if (uiState.mode === 'attackMove') {
          uiState.mode = 'normal';
        }
        uiState.orderMarkers.push({
          wx,
          wy: live.sim.map?.getHeightAtWorld?.(wx, wz) ?? 0.2,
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
    if (!live.sim || isObserving()) return false;
    if (dispatchCommand(cmd, payload)) {
      return true;
    }
    return Boolean(live.sim.executeNetCommand?.(getLocalTeam(), cmd, payload));
  };

  const legendHud = new LegendHud(
    {
      audio,
      select: (id) => live.hudRef?.cb.onSelectUnit?.(id, true),
      focus: (p) => camera.jumpTo(p.x, p.z),
      dispatch: (payload) => runPlayerCommand('legend', payload),
      toast: (message) => live.hudRef?.showToast?.(message, 2800),
      pick: (e) => {
        const locked = live.input.isPointerLocked();
        const hit = live.input.screenToWorld(
          locked ? live.input.pointerClientX : e.clientX,
          locked ? live.input.pointerClientY : e.clientY
        );
        return hit ? { x: hit.wx, z: hit.wz } : null;
      },
    },
    gameCanvas
  );
  live.hud = new HUDController(overlayCanvas, {
    onUiClick: () => audio.playClick(),
    onReconnect: () => {
      if (netSession.reconnect()) {
        live.hudRef?.showToast?.(t('uiFront.main.reconnectingToHost', undefined, 'Reconnecting to host…'), 3000);
        updateHudNetStatus();
      }
    },
    onSendChat: (text: string, scope: string) => {
      if (netSession.isOnline()) {
        netSession.sendChat(text, scope as ChatScope);
      } else {
        live.hud.appendChatMessage({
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
      if (!live.sim || replayManager.playback || isObserving()) return;
      uiState.placement.active = false;
      uiState.mode = uiState.mode === 'dropBunker' ? 'normal' : 'dropBunker';
      audio.playClick();
    },
    onCallSkyDrop: () => {
      if (!live.sim || replayManager.playback || isObserving()) return;
      uiState.placement.active = false;
      uiState.mode = uiState.mode === 'skyDrop' ? 'normal' : 'skyDrop';
      audio.playClick();
    },
    onDropCore: (unitIds: number[]) => {
      if (!live.sim || replayManager.playback) return;
      runPlayerCommand('dropRelic', { unitIds });
      audio.playClick();
    },
    onEjectGarrison: (strongpointId: number | string) => {
      if (!live.sim || replayManager.playback) return;
      runPlayerCommand('ungarrison', { strongpointId });
      audio.playClick();
    },
    onHackBridge: (sapperId: number, bridgeId: number) => {
      if (!live.sim || replayManager.playback || !sapperId) return;
      runPlayerCommand('hackBridge', { unitIds: [sapperId], bridgeId });
      audio.playClick();
    },
    onInfiltrateLab: (sapperId: number, buildingId: number) => {
      if (!live.sim || replayManager.playback || !sapperId || !buildingId) return;
      runPlayerCommand('attackTarget', { unitIds: [sapperId], targetId: buildingId });
      audio.playClick();
    },
    onJumpToTarget: (pos: { x: number; z: number }) => {
      if (live.sim?.isCinematicLocked?.()) return;
      if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.z)) return;
      camera.jumpTo?.(pos.x, pos.z);
    },
    onSelectUnit: (unitId: number, focus = false) => {
      if (!live.sim || !Number.isFinite(unitId)) return;
      const unit = live.sim.units.find((u) => u && !u.dead && u.hp > 0 && u.id === unitId);
      if (!unit) return;
      if (!isObserving() && unit.team !== getLocalTeam()) return;
      uiState.selectedIds = [unit.id];
      if (focus && !live.sim.isCinematicLocked?.() && !isOpeningCameraHeld()) {
        cancelCameraGlide();
        camera.jumpTo(unit.x ?? WORLD_SIZE * 0.5, unit.z ?? WORLD_SIZE * 0.5);
      }
    },
    onCycleSpeed: cycleSpeed,
    onTogglePause: () => {
      if (netSession.isOnline()) {
        live.hud.showToast(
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
      live.dialogs.openHelp({
        currentlyPaused: uiState.paused,
        factionId: live.sim?.teams?.[getLocalTeam()]?.faction || live.currentMatchOpts.playerFaction || 'ironbloom',
      }),
    onOpenMenu: () => {
      const localTeam = getLocalTeam();
      const facId = String(live.sim?.teams?.[localTeam]?.faction || live.settings?.playerFaction || '');
      const facFallback = FACTIONS[facId]?.name || FACTIONS[facId]?.shortName || facId;
      const facName = (
        facFallback
          ? getLocalizedFactionName(facId, facFallback)
          : t('uiFront.main.commandFallback', undefined, 'COMMAND')
      ).toUpperCase();
      const mapId = live.sim?.map?.id || live.currentMatchOpts.mapId || 'rustbasin';
      const mapName = getLocalizedMapName(mapId, MAPS[mapId]?.name || mapId).toUpperCase();
      const playersCount = live.sim?.teams?.length || 2;
      const modeName = getLocalizedModeName(live.sim?.gameMode || 'skirmish').toUpperCase();
      const modeTag =
        live.sim?.gameMode === 'tactical_gauntlet'
          ? modeName
          : live.sim?.gameMode === 'superweapon_race'
            ? t(
                'uiFront.main.modeTag.playersMode',
                { players: playersCount, mode: t('uiFront.main.modeTag.doomsdayShort', undefined, 'DOOMSDAY') },
                `${playersCount}P DOOMSDAY`
              )
            : live.sim?.gameMode === 'nomadic_mcv'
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
      const isCampaign = Boolean(live.campaignSession?.isActive());
      const campRoster =
        isCampaign && live.sim
          ? getCampaignHudRosterView(
              live.sim as unknown as Parameters<typeof getCampaignHudRosterView>[0],
              getLocalTeam(),
              live.sim.teams?.[getLocalTeam()]?.faction || 'ironbloom'
            )
          : null;
      live.dialogs.openCommandMenu({
        currentlyPaused: uiState.paused,
        isOnline: netSession.isOnline(),
        matchTimeSec: live.sim?.time || 0,
        subtitle: (isCampaign && live.campaignSession?.getMenuSubtitle()) || `${mapName} · ${modeTag} · ${facName}`,
        // Replay viewers and spectating hosts hold no team to give up.
        canSurrender: !replayManager.playback && observerGate.canSurrender(Boolean(live.sim?.gameOver)),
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
      if (!live.sim) return;
      const localTeam = getLocalTeam();
      if (uiState.placement.active) {
        const placingType = uiState.placement.type;
        uiState.placement.active = false;
        uiState.placement.type = null;
        if (live.sim.teams?.[localTeam]?.readyBuilding === placingType) {
          if (!dispatchCommand('cancelBuild', { index: 0 })) {
            live.sim.cancelProduction(localTeam, 'building', 0);
          }
        }
        audio.playClick();
        return;
      }
      if (live.hud.activeTab === 'research') {
        if (!dispatchCommand('research', { cancel: true, index: 0 })) {
          if (typeof live.sim.cancelResearch === 'function') {
            if (live.sim.cancelResearch(localTeam, 0)) audio.playClick();
          } else if (live.sim.cancelProduction(localTeam, 'research', 0)) {
            audio.playClick();
          }
        } else {
          audio.playClick();
        }
        return;
      }
      const cat =
        live.hud.activeTab === 'structures' ? 'building' : live.hud.activeTab === 'droids' ? 'droid' : 'vehicle';
      if (cat === 'building') {
        const unfinished = (live.sim.buildings || []).filter(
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
              live.sim.cancelConstruction?.(localTeam, b.id);
            }
          }
          const cancelled = new Set(unfinished.map((b) => b.id));
          uiState.selectedIds = uiState.selectedIds.filter((id) => !cancelled.has(id));
          audio.playClick();
          return;
        }
        if (dispatchCommand('cancelBuild', { index: 0 }) || live.sim.cancelProduction(localTeam, 'building', 0)) {
          audio.playClick();
        }
      } else if (
        dispatchCommand('cancelTrain', { category: cat, index: 0 }) ||
        live.sim.cancelProduction(localTeam, cat, 0)
      ) {
        audio.playClick();
      }
    },
    onCancelConstruction: (buildingIds: number[] = []) => {
      if (!live.sim || !Array.isArray(buildingIds) || buildingIds.length === 0) return;
      const localTeam = getLocalTeam();
      let any = false;
      const cancelled = new Set<number>();
      for (const buildingId of buildingIds) {
        const b = (live.sim.buildings || []).find(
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
          live.sim.cancelConstruction?.(localTeam, buildingId);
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
      if (!live.sim) return;
      const localTeam = getLocalTeam();
      const team = live.sim.teams[localTeam];
      if (!team) return;
      if (kind === 'research') {
        const rq = team.queues.research;
        for (let i = rq.length - 1; i >= 0; i--) {
          const entry = rq[i] as { type?: string; id?: string } | string;
          const entryType = typeof entry === 'string' ? entry : entry.type || entry.id || entry;
          if (entryType === type) {
            if (!dispatchCommand('research', { cancel: true, index: i })) {
              if (typeof live.sim.cancelResearch === 'function') live.sim.cancelResearch(localTeam, i);
              else live.sim.cancelProduction(localTeam, 'research', i);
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
          live.sim.cancelProduction(localTeam, 'building', 0);
        }
        audio.playClick();
        return;
      }
      const q = team.queues[cat] || [];
      for (let i = q.length - 1; i >= 0; i--) {
        if (q[i].type === type) {
          if (cat === 'building') {
            if (!dispatchCommand('cancelBuild', { index: i })) live.sim.cancelProduction(localTeam, 'building', i);
          } else if (!dispatchCommand('cancelTrain', { category: cat, index: i })) {
            live.sim.cancelProduction(localTeam, cat, i);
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
      if (!live.sim) return;
      const localTeam = getLocalTeam();
      const ids = live.sim.units
        .filter((u) => u && u.hp > 0 && u.team === localTeam && uiState.selectedIds.includes(u.id))
        .map((u) => u.id);
      if (ids.length > 0) {
        if (!dispatchCommand('stop', { unitIds: ids })) {
          live.sim.issueStop(ids);
        }
        audio.playClick();
      }
    },
    onCommandStance: (stance: string) => {
      if (!live.sim) return;
      const localTeam = getLocalTeam();
      const units = live.sim.units.filter(
        (u) => u && u.hp > 0 && u.team === localTeam && acceptsStance(u.type) && uiState.selectedIds.includes(u.id)
      );
      if (units.length === 0) return;
      const ids = units.map((u) => u.id);
      if (!dispatchCommand('setStance', { unitIds: ids, stance })) {
        if (typeof live.sim.setUnitStance === 'function') {
          live.sim.setUnitStance(ids, stance);
        } else {
          for (const u of units) u.stance = stance;
        }
      }
      audio.playClick();
    },
    onCommandReturnCargo: () => {
      if (!live.sim) return;
      const localTeam = getLocalTeam();
      const harvIds = live.sim.units
        .filter(
          (u) => u && u.hp > 0 && u.team === localTeam && u.type === 'harvester' && uiState.selectedIds.includes(u.id)
        )
        .map((u) => u.id);
      if (harvIds.length > 0) {
        if (!dispatchCommand('harvest', { unitIds: harvIds, returnCargo: true })) {
          live.sim.issueReturnCargo(harvIds);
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
      if (!live.sim || replayManager.playback) return;
      const localTeam = getLocalTeam();
      const bIds = live.sim.buildings
        .filter((b) => b && b.hp > 0 && b.team === localTeam && uiState.selectedIds.includes(b.id))
        .map((b) => b.id);
      if (bIds.length === 0) return;
      for (const bId of bIds) {
        if (!dispatchCommand('repairBuilding', { buildingId: bId, togglePower: true })) {
          if (typeof live.sim.toggleBuildingPower === 'function') {
            live.sim.toggleBuildingPower(localTeam, bId);
          } else {
            const b = live.sim.buildings.find((item) => item.id === bId);
            if (b) b.powerDisabled = !b.powerDisabled;
          }
        }
      }
      if (typeof live.sim.toggleBuildingPower !== 'function' && !netSession.isGuest()) {
        live.sim.recalculateEconomy?.();
      }
      audio.playClick();
    },
    onCommandRepair: () => {
      if (!live.sim || replayManager.playback) return;
      const localTeam = getLocalTeam();
      for (const b of live.sim.buildings) {
        if (!b || b.hp <= 0 || b.team !== localTeam || !uiState.selectedIds.includes(b.id)) continue;
        if ((b.buildProgress ?? 1) < 1) continue;
        if (!dispatchCommand('repairBuilding', { buildingId: b.id })) {
          live.sim.repairBuilding(localTeam, b.id);
        }
      }
      audio.playClick();
    },
    onCommandSell: () => {
      if (!live.sim || replayManager.playback) return;
      const localTeam = getLocalTeam();
      const sold = new Set<number>();
      for (const b of live.sim.buildings) {
        if (!b || b.hp <= 0 || b.team !== localTeam || !uiState.selectedIds.includes(b.id)) continue;
        if ((b.buildProgress ?? 1) < 1 || b.type === 'yard') continue;
        if (!dispatchCommand('sellBuilding', { buildingId: b.id })) {
          if (typeof live.sim.sellBuilding === 'function') live.sim.sellBuilding(localTeam, b.id);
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
    onLensChange: (lens: string) => live.minimap?.setLens?.(lens),
    onTradeMarket: (action: string, amount: number) => {
      if (!live.sim || replayManager.playback) return;
      if (
        runPlayerCommand('tradeMarket', { action, amount }) &&
        shouldPlayHudStrategySfx(Boolean(live.sim.isNetClient))
      ) {
        audio.playExpansionSfx?.('market_trade', { faction: live.sim.teams?.[getLocalTeam()]?.faction });
      }
    },
    onActivateDirective: (edictId: string) => {
      if (!live.sim || replayManager.playback) return;
      if (runPlayerCommand('setDirective', { edictId }) && shouldPlayHudStrategySfx(Boolean(live.sim.isNetClient))) {
        audio.playExpansionSfx?.('edict_activate', { faction: live.sim.teams?.[getLocalTeam()]?.faction });
      }
    },
    onChooseDoctrine: (doctrineId: string) => {
      if (!live.sim || replayManager.playback) return;
      if (
        runPlayerCommand('chooseDoctrine', { doctrineId }) &&
        shouldPlayHudStrategySfx(Boolean(live.sim.isNetClient))
      ) {
        audio.playExpansionSfx?.('edict_activate', { faction: live.sim.teams?.[getLocalTeam()]?.faction });
      }
    },
    onSelectGroup: (num: number) => {
      if (!live.sim) return;
      live.inputRef?._recallGroup?.(live.sim as unknown as InputSimLike, num);
    },
    onSetDiplomacy: (targetTeam: number, stance: string) => {
      if (!live.sim || replayManager.playback) return;
      runPlayerCommand('setDiplomacy', { targetTeam, stance });
    },
    onPostBounty: (targetTeam: number, amount: number) => {
      if (!live.sim || replayManager.playback) return;
      runPlayerCommand('postBounty', { targetTeam, amount });
    },
    onSpringSleeper: (ids: number | number[]) => {
      if (!live.sim || replayManager.playback) return;
      const list = Array.isArray(ids) ? ids : [ids];
      for (const buildingId of list) {
        if (
          runPlayerCommand('springSleeper', { buildingId }) &&
          shouldPlayHudStrategySfx(Boolean(live.sim.isNetClient))
        ) {
          const b = live.sim.buildings.find((item) => item && item.id === buildingId);
          audio.playExpansionSfx?.('sleeper_spring', {
            wx: b?.x,
            wz: b?.z,
            faction: live.sim.teams?.[getLocalTeam()]?.faction,
          });
        }
      }
    },
    onTriggerLockdown: (buildingId: number) => {
      if (!live.sim || replayManager.playback) return;
      if (
        runPlayerCommand('triggerLockdown', { buildingId }) &&
        shouldPlayHudStrategySfx(Boolean(live.sim.isNetClient))
      ) {
        const b = live.sim.buildings.find((item) => item && item.id === buildingId);
        audio.playExpansionSfx?.('aegis_shield', {
          wx: b?.x,
          wz: b?.z,
          faction: live.sim.teams?.[getLocalTeam()]?.faction,
        });
      }
    },
    onAdvanceWonder: (buildingId: number) => {
      if (!live.sim || replayManager.playback) return;
      if (
        runPlayerCommand('advanceWonder', { buildingId }) &&
        shouldPlayHudStrategySfx(Boolean(live.sim.isNetClient))
      ) {
        const b = live.sim.buildings.find((item) => item && item.id === buildingId);
        audio.playExpansionSfx?.('wonder_stage', {
          wx: b?.x,
          wz: b?.z,
          faction: live.sim.teams?.[getLocalTeam()]?.faction,
        });
      }
    },
    onSabotageFactory: (sapperId: number, buildingId: number) => {
      if (!live.sim || replayManager.playback || !sapperId || !buildingId) return;
      runPlayerCommand('sabotageFactory', { unitIds: [sapperId], buildingId });
    },
    onUpgradeYard: (buildingId: number) => {
      if (!live.sim || buildingId == null) return false;
      const localTeam = getLocalTeam();
      if (dispatchCommand('upgradeYard', { buildingId })) {
        audio.playClick();
        return true;
      }
      const ok = live.sim.upgradeYard?.(localTeam, buildingId);
      if (ok !== false) audio.playClick();
      return ok;
    },
    onCancelYardUpgrade: (buildingId: number) => {
      if (!live.sim || buildingId == null) return false;
      const localTeam = getLocalTeam();
      if (dispatchCommand('cancelYardUpgrade', { buildingId })) {
        audio.playClick();
        return true;
      }
      const ok = live.sim.cancelYardUpgrade?.(localTeam, buildingId);
      if (ok !== false) audio.playClick();
      return ok;
    },
    onUpgradeSilo: (buildingId: number) => {
      if (!live.sim || buildingId == null) return false;
      const ok = dispatchCommand('upgradeSilo', { buildingId }) || live.sim.upgradeSilo?.(getLocalTeam(), buildingId);
      if (ok !== false) audio.playClick();
      return ok;
    },
    onCancelSiloUpgrade: (buildingId: number) => {
      if (!live.sim || buildingId == null) return false;
      const ok =
        dispatchCommand('cancelSiloUpgrade', { buildingId }) ||
        live.sim.cancelSiloUpgrade?.(getLocalTeam(), buildingId);
      if (ok !== false) audio.playClick();
      return ok;
    },
    onUpgradeFacility: (buildingId: number) => {
      if (!live.sim || buildingId == null) return false;
      const ok =
        dispatchCommand('upgradeFacility', { buildingId }) || live.sim.upgradeFacility?.(getLocalTeam(), buildingId);
      if (ok !== false) audio.playClick();
      return ok;
    },
    onCancelFacilityUpgrade: (buildingId: number) => {
      if (!live.sim || buildingId == null) return false;
      const ok =
        dispatchCommand('cancelFacilityUpgrade', { buildingId }) ||
        live.sim.cancelFacilityUpgrade?.(getLocalTeam(), buildingId);
      if (ok !== false) audio.playClick();
      return ok;
    },
    onLaunchpadAction: (buildingId: number, action: 'build_rocket' | 'build_sat' | 'launch') => {
      if (!live.sim || buildingId == null) return false;
      const localTeam = getLocalTeam();
      if (dispatchCommand('launchpadAction', { buildingId, action })) {
        audio.playClick();
        return true;
      }
      const ok = live.sim.launchpadAction?.(localTeam, buildingId, action);
      if (ok !== false) audio.playClick();
      return ok;
    },
    onDispatchCommand: (cmd: string, payload: Record<string, unknown> = {}) => runPlayerCommand(cmd, payload),
  });
  live.hudRef = live.hud;

  const dispatchInputCommand = (cmd: string, payload: Record<string, unknown> = {}): boolean => {
    if (live.sim?.isCinematicLocked?.()) {
      return true;
    }
    if (cmd === 'move' && !payload.attackMove && !payload.queue && live.sim) {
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
          const u = live.sim.units?.find((item) => item && !item.dead && item.hp > 0 && item.id === id);
          if (u && (u.type === 'salvager' || UNITS[u.type]?.isSalvager)) {
            salvagerIds.push(id);
          } else {
            otherIds.push(id);
          }
        }
        if (salvagerIds.length > 0) {
          const scrapField = (live.sim.scrapFields || []).find(
            (sf) => sf && (sf.amount ?? 0) > 0 && Math.hypot(sf.x - wx, sf.z - wz) <= (sf.radius || 2.8) + 1.5
          );
          const activeSim = live.sim;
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

          const dropBuilding = (live.sim.buildings || []).find(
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

  const handleVoiceCommand = (cmd: VoiceCommandResult | null | undefined): boolean =>
    handleVoiceCommandWith(bindings, cmd);

  voiceCommander = new VoiceCommander({
    enabled: live.settings.voiceCmdEnabled,
    audio,
    onCommand: handleVoiceCommand,
    onInterim: (transcript: string) => {
      if (transcript) {
        live.hudRef?.showToast?.(t('uiFront.main.voiceInterim', { transcript }, `MIC: "${transcript}"`), 1200);
      }
    },
    onError: (errInfo: { code: string; message: string }) => {
      const detail = errInfo?.message || errInfo?.code || t('uiFront.main.voiceUnavailable', undefined, 'unavailable');
      live.hudRef?.showToast?.(t('uiFront.main.voiceError', { detail }, `Voice error: ${detail}`), 2400);
    },
    onUnrecognized: (transcript: string) => {
      const localFaction = live.sim?.teams?.[getLocalTeam()]?.faction || 'ironbloom';
      if (!live.sim?.gameOver) {
        if (transcript) audio.playAnnouncement('voice_cmd_denied', localFaction);
        else voiceOrNotice('voice_cmd_denied', localFaction);
      }
      if (transcript) {
        live.hudRef?.showToast?.(
          t('uiFront.main.voiceUnrecognized', { transcript }, `Voice unrecognized: "${transcript}"`),
          1800
        );
      }
    },
    onStatusChange: () => syncVoiceBtnUi(),
  });

  if (btnVoicePtt) {
    btnVoicePtt.addEventListener(
      'pointerdown',
      (e) => {
        e.preventDefault();
        unlockAudio();
        if (!live.settings.voiceCmdEnabled) {
          applySettings({ voiceCmdEnabled: true });
        }
        audio.setInputDucking?.(true);
        voiceCommander?.setPushToTalk(true);
        syncVoiceBtnUi();
      },
      app.events()
    );
    const endPtt = () => {
      voiceCommander?.setPushToTalk(false);
      audio.setInputDucking?.(false);
      syncVoiceBtnUi();
    };
    btnVoicePtt.addEventListener('pointerup', endPtt, app.events());
    btnVoicePtt.addEventListener('pointercancel', endPtt, app.events());
    btnVoicePtt.addEventListener(
      'pointerleave',
      () => {
        if (voiceCommander?.isListening()) {
          voiceCommander.setPushToTalk(false);
          audio.setInputDucking?.(false);
          syncVoiceBtnUi();
        }
      },
      app.events()
    );
  }
  window.addEventListener(
    'keydown',
    (e) => {
      const voicePttCode = normalizeKeybindMap(live.settings.keybinds).voicePtt;
      if (!live.settings.voiceCmdEnabled || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.code !== voicePttCode) return;
      if (live.dialogs.isAnyModalOpen()) return;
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
    app.events(true)
  );
  window.addEventListener(
    'keyup',
    (e) => {
      const voicePttCode = normalizeKeybindMap(live.settings.keybinds).voicePtt;
      if (e.code !== voicePttCode || !live.settings.voiceCmdEnabled) return;
      if (!live.dialogs.isAnyModalOpen()) {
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
    app.events(true)
  );

  // Dialogs own their own dismissal. Non-interactive scenes still offer
  // the same command surface as the front end and battlefield.
  window.addEventListener(
    'keydown',
    (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || e.repeat || live.dialogs.isAnyModalOpen()) return;
      const onBootSplash = Boolean(document.body?.classList?.contains('is-booting'));
      const onLobby = Boolean(document.body?.classList?.contains('in-lobby'));
      const onIntro = isMatchIntroInputLocked();
      const onLockedIntro = onIntro || Boolean(live.sim?.isCinematicLocked?.());
      const onBriefing = Boolean(live.observerHud?.briefingEl && !live.observerHud.briefingEl.hidden);
      if (onBootSplash || onLobby || onLockedIntro || onBriefing) {
        e.preventDefault();
        e.stopPropagation();
        // A solo player can leave the match from its first second. An online start waits for every player.
        if (onIntro && !onLobby && !live.loadingScreenHoldsIntro && !netSession.isOnline()) {
          live.hudRef?.cb.onOpenMenu?.();
        } else {
          live.dialogs.openCommandMenu({ menuOnly: true });
        }
      }
    },
    app.events(true)
  );

  // While the intro owns the screen every key, click and wheel turn is stopped in the capture phase, so it
  // never pauses the match, presses a hidden HUD button or zooms the camera (#107). None of them ends the
  // intro: the opening always plays to the base (#152).
  app.own(
    installMatchIntroInputGuard(window, {
      isSwallowing: () => !live.dialogs.isAnyModalOpen() && isMatchIntroInputLocked(),
    })
  );

  const interruptGlideOnUserInput = (ev?: Event) => {
    if (live.dialogs.isAnyModalOpen()) return;
    // The opening move is never cut short by input (#152)
    if (live.activeIntro || introSession.introPlaying) return;
    if (live.sim?.isCinematicLocked?.()) return;
    if (live.cameraGlide || live.cameraTourPath) {
      cancelCameraGlide();
    }
    if (live.observerAutoDirector && ev) {
      const targetEl = ev.target instanceof Element ? ev.target : null;
      if (targetEl && targetEl.closest('#observer-hud-root')) return;
      if (ev instanceof KeyboardEvent) {
        if (!['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(ev.code)) {
          return;
        }
      }
      live.observerAutoDirector = false;
      live.observerHud?.setAutoDirector(false);
    }
  };
  window.addEventListener('pointerdown', interruptGlideOnUserInput, app.events({ capture: true, passive: true }));
  window.addEventListener('mousedown', interruptGlideOnUserInput, app.events({ capture: true, passive: true }));
  window.addEventListener('wheel', interruptGlideOnUserInput, app.events({ capture: true, passive: true }));
  window.addEventListener('keydown', interruptGlideOnUserInput, app.events({ capture: true, passive: true }));

  window.addEventListener(
    'keydown',
    (e) => {
      if (!live.observerHud?.active || live.dialogs.isAnyModalOpen()) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.code === 'Digit1') {
        live.observerHud.setCasterTab('economy');
        e.preventDefault();
        e.stopImmediatePropagation();
      } else if (e.code === 'Digit2') {
        live.observerHud.setCasterTab('production');
        e.preventDefault();
        e.stopImmediatePropagation();
      } else if (e.code === 'Digit3') {
        live.observerHud.setCasterTab('army');
        e.preventDefault();
        e.stopImmediatePropagation();
      } else if (e.code === 'Digit4') {
        live.observerHud.setCasterTab('graphs');
        e.preventDefault();
        e.stopImmediatePropagation();
      } else if (e.code === 'KeyH') {
        live.observerHud.toggleCasterVisible();
        e.preventDefault();
        e.stopImmediatePropagation();
      } else if ((e.code === 'BracketLeft' || (e.code === 'ArrowLeft' && e.shiftKey)) && replayManager.playback) {
        const pb = replayManager.playback;
        const step = e.code === 'BracketLeft' && e.shiftKey ? 1200 : 200;
        const baseTick = pb.seeking && pb.seekTargetTick >= 0 ? pb.seekTargetTick : pb.currentTick;
        const targetTick = Math.max(0, baseTick - step);
        live.observerHud.cb.onSeekTick?.(targetTick);
        e.preventDefault();
        e.stopImmediatePropagation();
      } else if ((e.code === 'BracketRight' || (e.code === 'ArrowRight' && e.shiftKey)) && replayManager.playback) {
        const pb = replayManager.playback;
        const step = e.code === 'BracketRight' && e.shiftKey ? 1200 : 200;
        const baseTick = pb.seeking && pb.seekTargetTick >= 0 ? pb.seekTargetTick : pb.currentTick;
        const targetTick = Math.min(pb.totalTicks, baseTick + step);
        live.observerHud.cb.onSeekTick?.(targetTick);
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    },
    app.events()
  );

  const isNonGameplayScreen = (): boolean => {
    if (live.observerHud?.briefingEl && !live.observerHud.briefingEl.hidden) return true;
    if (live.dialogsRef?.endgameDialog?.open) return true;
    if (replayManager.playback) return false;
    if (!live.dialogsRef?.hasActiveMatch) return true;
    if (live.dialogsRef?.skirmishDialog?.open && live.dialogsRef?.btnResumeSkirmish?.hidden !== false) return true;
    return false;
  };

  const getActiveModalHost = (): HTMLElement | null => {
    const candidates = [
      live.dialogsRef?.endgameDialog,
      live.dialogsRef?.settingsDialog,
      live.dialogsRef?.savesDialog,
      live.dialogsRef?.helpDialog,
      live.dialogsRef?.skirmishDialog,
    ];
    for (const dlg of candidates) {
      if (dlg?.open) return dlg;
    }
    return null;
  };

  const getHomeState = (): HomeSetupState => {
    const opts = live.dialogs.getSkirmishOptions() as MatchOpts;
    const lobbyMode: 'solo' | 'multiplayer' =
      netSession.isOnline() || live.dialogs._lobbyMode === 'multiplayer' ? 'multiplayer' : 'solo';
    const players =
      Number(opts.procedural?.enabled ? opts.procedural?.players : Array.isArray(opts.slots) ? opts.slots.length : 2) ||
      2;
    return {
      lobbyMode,
      skirmishOpen: Boolean(live.dialogs.skirmishDialog?.open),
      hasActiveMatch: Boolean(live.dialogs.hasActiveMatch),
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
    const current = live.dialogs.getSkirmishOptions() as MatchOpts;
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
    live.dialogs.setSkirmishOptions(next);
    return getHomeState();
  };

  const homeActions: HomeToolActions = {
    getHomeState,
    configureSkirmish: configureHomeSkirmish,
    startSkirmish: async (patch?: HomeSkirmishPatch) => {
      if (patch) {
        configureHomeSkirmish(patch);
      }
      const opts = live.dialogs.getSkirmishOptions();
      live.dialogs._wasPausedBeforeModal = false;
      live.dialogs.closeAll();
      live.dialogs.hasActiveMatch = true;
      live.dialogs.lobbyStage?.lower?.();
      handleDeployMatch(opts);
      syncWebMcp();
      live.updateNotice?.syncVisibility();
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
          live.dialogs.openMultiplayerJoin?.(code);
          await netSession.join(code, cleanCallsign);
        } else {
          return { ok: false, error: `Unknown lobby action "${String(action)}"` };
        }
        live.dialogs.syncMultiplayerState?.(buildUiNetState());
        updateHudNetStatus();
        syncWebMcp();
        return {
          ok: true,
          role: netSession.role,
          roomCode: netSession.roomCode || roomCode,
          state: buildLobbyStatus(netSession),
        };
      } catch (err) {
        live.dialogs.syncMultiplayerState?.(buildUiNetState());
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
    const current = live.webMcp ? live.webMcp.getUnifiedPhase() : 'home';
    if (targets.includes(current)) {
      return Promise.resolve({ ok: true, phase: current });
    }
    return new Promise((resolve) => {
      let done = false;
      let timer: ReturnType<typeof setTimeout> | null = null;
      const check = () => {
        if (done) return;
        const p = live.webMcp ? live.webMcp.getUnifiedPhase() : 'home';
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
          resolve({ ok: false, phase: live.webMcp ? live.webMcp.getUnifiedPhase() : 'home', timedOut: true });
        },
        Math.max(50, Number(timeoutMs) || defaultTimeoutMs)
      );
      phaseWaiters.add(check);
    });
  };

  const webMcpOptions: WebMcpBridgeOptions = {
    getSim: () => live.sim as unknown as WebMcpSimLike | null,
    getLocalTeam,
    hostAllowsAgents,
    dispatchCommand: (cmd, payload, opts) => {
      frameHold.wake();
      if (isObserving()) {
        return { ok: false, error: 'Observer mode: commands are disabled' };
      }
      if (!live.settings.webmcpEnabled || !agentOrdersAllowed(netSession.isOnline(), hostAllowsAgents()))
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
      if (!live.sim || typeof live.sim.executeNetCommand !== 'function') {
        return { ok: false, error: 'No active match simulation' };
      }
      const localTeam = getLocalTeam();
      const ok = Boolean(live.sim.executeNetCommand(localTeam, cmd, payload));
      if (ok && replayManager.isRecording() && !live.sim.gameOver) {
        replayManager.recordCommand(live.sim.tick, localTeam, cmd, payload);
      }
      const failure = ok ? null : live.sim.getNetCommandFailureReason?.(localTeam, cmd, payload);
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
      const clean = live.dialogs.setCallsign(callsign);
      if (netSession.isOnline()) {
        netSession.updateMySlot({ name: clean });
      }
      live.dialogs.syncMultiplayerState?.(buildUiNetState());
      return { ok: true, callsign: clean };
    },
    setClientSettings: (patch) => {
      applySettings({ ...patch });
      return {
        ok: true,
        settings: {
          quality: live.settings.quality,
          sfxMuted: live.settings.sfxMuted,
          musicMuted: live.settings.musicMuted,
        },
      };
    },
    setCameraFocus: (x, z) => {
      if (live.sim?.isCinematicLocked?.() || isOpeningCameraHeld()) return;
      live.cameraTourPath = null;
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
      if (live.sim?.isCinematicLocked?.() || isOpeningCameraHeld()) return false;
      live.cameraGlide = null;
      live.cameraTourPath = { path, elapsed: 0 };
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
      live.hudRef?.showToast?.(t('uiFront.main.copilotAction', { label }, `CO-PILOT ACTION: ${label}`), 2200);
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
    if (
      live.webMcp ||
      !loadAgentFor(live.settings.webmcpEnabled, explicit, navigator.modelContext, document.modelContext)
    )
      return;
    loadingAgent ??= bootSplash.offered
      .then(async () => {
        if (app.disposed || !live.settings.webmcpEnabled) return;
        const { WebMcpBridge } = await keepTrying(() => import('../net/webmcp.js'));
        if (app.disposed || !live.settings.webmcpEnabled) return;
        live.webMcp = new WebMcpBridge({ ...webMcpOptions, enabled: true });
        syncWebMcp();
      })
      .finally(() => {
        loadingAgent = undefined;
      });
    await loadingAgent;
  };
  void requestAgent(new URLSearchParams(location.search).get('agent') === '1');
  live.updateNotice = new UpdateNoticeController({ isNonGameplayScreen, getActiveModalHost });
  syncWebMcp();
  live.updateNotice.start();

  live.input = new InputController(gameCanvas, {
    camera: camera as unknown as InputCameraLike,
    getSim: () => live.sim as unknown as InputSimLike | null,
    uiState,
    audio: audio as unknown as InputAudioLike,
    nativeRtsControls: live.settings.nativeRtsControls,
    edgeScrollEnabled: live.settings.edgeScroll,
    onCursorChange: updateVirtualCursorEl,
    onLockChange: syncRtsStatusUi,
    dispatchCommand: dispatchInputCommand,
    onPackOrDeploy: handlePackOrDeploy,
    onUiNotify: (msg: string) => live.hud.showToast?.(msg, 2600),
    isModalOpen: () =>
      live.dialogs.isAnyModalOpen() ||
      Boolean(live.campaignSession?.isOverlayBlockingInput()) ||
      Boolean(
        typeof document !== 'undefined' &&
        (document.body?.classList?.contains('is-booting') || document.body?.classList?.contains('in-lobby'))
      ),
    isInputLocked: () =>
      Boolean(live.sim?.isCinematicLocked?.() || isMatchIntroInputLocked() || introSession.cameraLocked),
    onToggleChat: () => {
      if (netSession.isOnline()) live.hud.toggleChatInput();
    },
    onTogglePause: () => {
      if (!netSession.isOnline()) togglePause();
    },
    onToggleMute: toggleMute,
    onToggleMusic: toggleMusicMute,
    onOpenMenu: () => document.getElementById('btn-menu')?.click(),
    onOpenHelp: () =>
      live.dialogs.openHelp({
        currentlyPaused: uiState.paused,
        factionId: live.sim?.teams?.[getLocalTeam()]?.faction || live.currentMatchOpts.playerFaction || 'ironbloom',
      }),
    onOpenTechTree: openTechTree,
    onOpenSettings: openSettingsModal,
    onJumpToAlert: jumpToAlert,
    onJumpToHarvester: jumpToHarvester,
    onJumpToSalvager: jumpToSalvager,
    onSelectAllArmy: selectAllArmy,
    onActivatePower: activatePower,
    onTriggerInspectorAction: (actionId: string) => Boolean(live.hudRef?.triggerInspectorAction?.(actionId)),
    onModeChange: () => {},
  });
  live.inputRef = live.input;
  const hudChatInput =
    live.hud._chatInput || document.getElementById('hud-mp-chat-input') || document.getElementById('hud-chat-input');
  if (hudChatInput) {
    hudChatInput.addEventListener(
      'focus',
      () => {
        live.inputRef?.releaseLocks?.();
      },
      app.events()
    );
    hudChatInput.addEventListener(
      'blur',
      () => {
        void live.inputRef?.syncPlatformLocks?.();
      },
      app.events()
    );
  }
  applySettings();

  // Resize WebGL canvas cleanly based on Graphics Quality DPR + temporary PerfGovernor relief cap
  const syncCanvasSize = (force = false) => {
    const wRaw = live.cachedCanvasCssW > 1 ? live.cachedCanvasCssW : gameCanvas.clientWidth;
    const hRaw = live.cachedCanvasCssH > 1 ? live.cachedCanvasCssH : gameCanvas.clientHeight;
    if (wRaw < 2 || hRaw < 2) return;
    const baseDpr = window.devicePixelRatio || 1;
    const baseQualityDpr =
      live.settings.quality === 'low'
        ? 0.75
        : live.settings.quality === 'medium'
          ? Math.min(baseDpr, 1.0)
          : Math.min(baseDpr, 2.0);
    const effectiveDpr = live.renderer?.getEffectiveDprCap?.(baseQualityDpr);
    const dpr =
      typeof effectiveDpr === 'number' && Number.isFinite(effectiveDpr) ? Math.max(0.5, effectiveDpr) : baseQualityDpr;
    if (!force && !live.canvasCssDirty && dpr === live.lastSyncDprCap) return;
    live.canvasCssDirty = false;
    live.lastSyncDprCap = dpr;
    const w = Math.max(1, Math.round(wRaw));
    const h = Math.max(1, Math.round(hRaw));
    const { quality, outlines, shadows, bloom, rayTracing, hdrEnabled } = live.settings;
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
      live.renderer?.resize(pw, ph);
    }
    camera.setAspect(w, h);
  };
  if (typeof ResizeObserver !== 'undefined') {
    app
      .watch(
        new ResizeObserver((entries) => {
          for (let i = 0; i < entries.length; i++) {
            const cr = entries[i].contentRect;
            if (cr) {
              live.cachedCanvasCssW = cr.width;
              live.cachedCanvasCssH = cr.height;
            }
          }
          live.canvasCssDirty = true;
        })
      )
      .observe(gameCanvas);
  }
  live.cachedCanvasCssW = gameCanvas.clientWidth || window.innerWidth || 0;
  live.cachedCanvasCssH = gameCanvas.clientHeight || window.innerHeight || 0;
  window.addEventListener(
    'resize',
    () => {
      live.cachedCanvasCssW = gameCanvas.clientWidth;
      live.cachedCanvasCssH = gameCanvas.clientHeight;
      live.canvasCssDirty = true;
      syncCanvasSize(true);
    },
    app.events()
  );

  const syncLobbyChrome = () => {
    const inLobby = Boolean(live.dialogs.skirmishDialog?.open || !live.dialogs.hasActiveMatch);
    document.body?.classList?.toggle('in-lobby', inLobby);
    live.updateNotice?.syncVisibility();
  };
  if (typeof MutationObserver !== 'undefined') {
    if (live.dialogs.skirmishDialog) {
      app
        .watch(
          new MutationObserver(() => {
            syncLobbyChrome();
            syncWebMcp();
          })
        )
        .observe(live.dialogs.skirmishDialog, {
          attributes: true,
          attributeFilter: ['open'],
        });
    }
    for (const dlg of [
      live.dialogs.endgameDialog,
      live.dialogs.settingsDialog,
      live.dialogs.savesDialog,
      live.dialogs.helpDialog,
    ]) {
      if (dlg) {
        app
          .watch(
            new MutationObserver(() => {
              live.updateNotice?.syncVisibility();
            })
          )
          .observe(dlg, {
            attributes: true,
            attributeFilter: ['open'],
          });
      }
    }
    if (live.observerHud?.briefingEl) {
      app
        .watch(
          new MutationObserver(() => {
            live.updateNotice?.syncVisibility();
          })
        )
        .observe(live.observerHud.briefingEl, {
          attributes: true,
          attributeFilter: ['hidden'],
        });
    }
  }

  let loopStarted = false;
  wakeOnEvents(frameHold, gameCanvas, () => Boolean(live.dialogsRef?.isAnyModalOpen?.()), app.signal);

  // Browser navigation guard & lifecycle auto-save hooks
  window.addEventListener(
    'beforeunload',
    (e) => {
      const matchRunning = Boolean(
        live.sim && !live.sim.gameOver && live.sim.winner == null && live.dialogs.hasActiveMatch
      );
      if (!matchRunning) return;
      saveAutosave();
      if (!live.dialogs.isOpen?.()) {
        e.preventDefault();
        e.returnValue = '';
      }
    },
    app.events()
  );
  const stepHostSimTick = (dtSec: number) => {
    if (!live.sim || uiState.paused || live.sim.gameOver) return;
    if (replayManager.playback || isSimClockHeld(introSession) || netSession.isGuest()) return;
    const simSpeed = netSession.isOnline() ? 1 : uiState.simSpeed || 1;
    const steppedSim = live.sim;
    const stepped = advanceHeldSimulation(introSession, steppedSim, live.accumulator, dtSec, SIM_DT, simSpeed, () => {
      replayManager.advanceTick(steppedSim.tick);
      if (replayManager.isRecording()) {
        if (
          steppedSim.tick > 0 &&
          steppedSim.tick % KEYFRAME_INTERVAL_TICKS === 0 &&
          steppedSim.tick !== live.lastRecordedCheckpointTick
        ) {
          live.lastRecordedCheckpointTick = steppedSim.tick;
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
    live.accumulator = stepped.accumulator;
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
      if (!netSession.isHost() || !netSession.inMatch || !live.sim || live.sim.gameOver || uiState.paused) {
        hostBgTicker.stop();
        return;
      }
      stepHostSimTick(dtSec);
    },
  });
  stopHostBackgroundTicker = () => {
    hostBgTicker.stop();
  };
  live.syncHostBackgroundTicker = () => {
    const shouldRun =
      typeof document !== 'undefined' &&
      document.visibilityState === 'hidden' &&
      netSession.isHost() &&
      netSession.inMatch &&
      Boolean(live.sim && !live.sim.gameOver && !uiState.paused);
    if (shouldRun) {
      hostBgTicker.start();
    } else {
      hostBgTicker.stop();
    }
  };

  window.addEventListener(
    'pagehide',
    (event) => {
      if (live.sim && !live.sim.gameOver && live.sim.winner == null && live.dialogs.hasActiveMatch) {
        saveAutosave();
      }
      if (!event.persisted) app.dispose();
    },
    app.events()
  );
  app.own(() => {
    if (live.staleJoinTimer) clearTimeout(live.staleJoinTimer);

    live.inputRef?.destroy();
    legendHud.dispose();
    live.minimap.dispose();
    live.observerHud.exit();
    live.hudRef?.dispose();
    live.dialogsRef?.dispose();

    delete window.__MALFUTURE__;
    hostBgTicker.destroy();
    live.updateNotice?.destroy();
    live.webMcp?.destroy?.();
    voiceCommander?.destroy?.();
  });
  document.addEventListener(
    'visibilitychange',
    () => {
      if (
        document.visibilityState === 'hidden' &&
        live.sim &&
        !live.sim.gameOver &&
        live.sim.winner == null &&
        live.dialogs.hasActiveMatch
      ) {
        saveAutosave();
      }
      live.accumulator = 0;
      live.syncHostBackgroundTicker();
      if (document.visibilityState === 'visible') {
        live.prevTime = performance.now();
      }
    },
    app.events()
  );
  window.addEventListener(
    'popstate',
    () => {
      const matchActive = Boolean(
        live.sim &&
        !live.sim.gameOver &&
        live.sim.winner == null &&
        live.dialogs.hasActiveMatch &&
        !live.dialogs.isOpen?.()
      );
      if (matchActive || historyGuardPushed) {
        if (live.sim && !live.sim.gameOver && live.sim.winner == null && live.dialogs.hasActiveMatch) {
          saveAutosave();
          live.pushMatchHistoryGuard();
          live.hud.showToast(
            t('uiFront.main.navBlocked', undefined, 'Navigation blocked during match — press ESC to open Menu'),
            3600
          );
        }
      }
    },
    app.events()
  );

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
    const vw = live.cachedCanvasCssW > 1 ? live.cachedCanvasCssW : gameCanvas?.clientWidth || window.innerWidth || 0;
    const vh = live.cachedCanvasCssH > 1 ? live.cachedCanvasCssH : gameCanvas?.clientHeight || window.innerHeight || 0;
    if (vw <= 0 || vh <= 0) return false;
    const wy = live.sim?.map?.getHeightAtWorld?.(wx, wz) ?? 0;
    const proj = camera.worldToScreen(wx, Number.isFinite(wy) ? wy : 0, wz, vw, vh);
    if (!proj || !proj.visible) return false;
    return proj.x >= vw * 0.1 && proj.x <= vw * 0.9 && proj.y >= vh * 0.1 && proj.y <= vh * 0.9;
  };

  const movementAudio = new MovementAudio();
  const volley = new CombatClusters(audio.listener);
  const dispatchAudioCues = (): void => dispatchAudioCuesWith(bindings);

  const getHudMusicState = () => {
    const st = music.getState();
    const campTitle = live.campaignSession?.getActiveTrackTitle();
    if (!campTitle) return st;
    return {
      ...st,
      trackId: '',
      title: campTitle,
      tag: t('uiFront.deadWeight.title', undefined, 'Dead Weight') + ' OST',
      muted: Boolean(uiState.musicMuted),
    };
  };

  // Expose QA & Inspection API on window.__MALFUTURE__
  const agent: MalfutureDebugApi['agent'] = {
    version: 1,
    get webmcpAvailable() {
      return Boolean(live.webMcp?.isSupported());
    },
    get modelContextSource() {
      return live.webMcp ? live.webMcp.getModelContextSource() : 'none';
    },
    listTools: () => (live.webMcp ? live.webMcp.listTools() : []),
    invoke: async (tool: string, args: Record<string, unknown> = {}) => {
      if (!live.settings.webmcpEnabled) return { ok: false, error: 'Agent bridge disabled' };
      await requestAgent(true);
      return live.webMcp ? live.webMcp.invokeTool(tool, args) : { ok: false, error: 'Agent bridge not ready' };
    },
    getPhase: () => (live.webMcp ? live.webMcp.getUnifiedPhase() : 'home'),
    getSessionStatus: () =>
      live.webMcp ? live.webMcp.getSessionSnapshot() : { ok: false, error: 'Agent bridge not ready' },
    waitForPhase: (targetPhase: string | string[], timeoutMs = 30_000) => {
      const targets = Array.isArray(targetPhase) ? targetPhase : [targetPhase];
      return waitForUnifiedPhase(targets, timeoutMs, 30_000);
    },
    subscribe: (listener: (event: Record<string, unknown>) => void) =>
      live.webMcp ? live.webMcp.subscribeEvents((ev) => listener(ev as unknown as Record<string, unknown>)) : () => {},
  };
  window.__MALFUTURE__ = {
    getMetrics: () => ({
      ...metrics,
      ...(typeof live.renderer?.getStats === 'function' ? live.renderer.getStats() : {}),
    }),
    getMusicState: () => getHudMusicState(),
    triggerBattleMusic: () => {
      unlockAudio();
      music.notifyCombat(8, true);
    },
    nextMusicTrack: () => {
      unlockAudio();
      if (!live.campaignSession?.changeTrack?.(1)) music.nextTrack();
    },
    getStateSummary: () => {
      if (!live.sim) return null;
      const curSim = live.sim;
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
    getSim: () => live.sim,
    getSettings: () => ({ ...live.settings }),
    applySettings,
    // Recorded matches and replays keep the environment they started with.
    setWeather: (type: string, opts: Record<string, unknown> = {}) =>
      runEnvironmentOverride(live.sim, getReplayRecorderState(), () => live.sim?.setWeather?.(type, opts) ?? false),
    setTimeOfDay: (t: number) =>
      runEnvironmentOverride(live.sim, getReplayRecorderState(), () => live.sim?.setTimeOfDay?.(t) ?? false),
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
      if (live.sim?.isCinematicLocked?.()) return;
      camera.jumpTo(wx, wz, true);
    },
    pauseForViewport: () => {
      if (live.sim && !uiState.paused) setPaused(true);
    },
    saveAutosave,
    getAutosaveSummary,
    resumeAutosave,
    clearAutosave,
    netSession,
    getNetStatus: () => buildUiNetState(),
    hostP2P: async (name = 'Commander', lobbyOpts: LobbyInitInput = {}) => {
      const code = await netSession.host(name, lobbyOpts);
      live.dialogs.syncMultiplayerState?.(buildUiNetState());
      updateHudNetStatus();
      return code;
    },
    joinP2P: async (code: string, name = 'Commander') => {
      const res = await netSession.join(code, name);
      live.dialogs.syncMultiplayerState?.(buildUiNetState());
      updateHudNetStatus();
      return res;
    },
    launchP2P: (matchConfig: MatchConfigInput | null = null) => netSession.launchMatch(matchConfig),
    sendP2PChat: (text: string, scope: ChatScope = 'all') => netSession.sendChat(text, scope),
    selectBuilding: (buildingId: number) => {
      if (!live.sim || buildingId == null) return false;
      const b = (live.sim.buildings || []).find((item) => item && !item.dead && item.hp > 0 && item.id === buildingId);
      if (!b) return false;
      uiState.selectedMapObject = null;
      uiState.selectedIds = [b.id];
      return true;
    },
    startSkirmish: (opts: MatchOpts = {}) => {
      live.externalMatchStarted = true;
      bootSplash?.skipImmediate();
      live.dialogs._wasPausedBeforeModal = false;
      live.dialogs.closeAll();
      live.dialogs.hasActiveMatch = true;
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
      live.externalIntroHooks = hooks;
    },
    get agent() {
      return live.webMcp ? agent : undefined;
    },
    ...(import.meta.env.DEV
      ? {
          review: {
            getPresetMapIds: () => [...PRESET_MAP_IDS],
            getPoses: () => [...devReviewPoses],
            loadMap: (opts: ReviewLoadMapOptions) => {
              live.devReviewActive = true;
              devReviewTimeOfDay = normalizeTimeOfDay(opts.timeOfDay);
              live.externalMatchStarted = true;
              bootSplash?.skipImmediate();
              live.dialogs._wasPausedBeforeModal = false;
              live.dialogs.closeAll();
              live.dialogs.hasActiveMatch = true;
              document.body?.classList?.remove('in-lobby');
              perfGovernor.setEnabled(false);
              startSkirmish({
                mapId: opts.mapId,
                seed: opts.seed,
                startPaused: true,
                immediateAudio: false,
              });
              live.cameraGlide = null;
              setPaused(true);
              if (live.renderer) {
                live.renderer.ignoreFog = true;
                live.renderer._shadowDirty = true;
              }
              if (live.sim?.dayNight) {
                live.sim.dayNight.enabled = true;
                live.sim.dayNight.timeOfDay = devReviewTimeOfDay;
              }
              live.lastSignageExtractTick = -1;
              live.lastSignageExtractSec = -999;
              setReviewHudHidden(opts.hideHud ?? true);
              syncCanvasSize(true);
              ensureFrameLoop();
              devReviewPoses = live.sim?.map
                ? [
                    ...computeReviewPoses(live.sim.map, { timeOfDay: devReviewTimeOfDay }),
                    ...computeSceneReviewPoses(live.sim.map, { timeOfDay: devReviewTimeOfDay }),
                  ]
                : [];
              if (devReviewPoses.length > 0) {
                applyReviewPoseToCamera(camera, devReviewPoses[0], live.renderer);
              }
              return [...devReviewPoses];
            },
            applyPose: (poseOrId: string | number | ReviewPose) => {
              if (!live.devReviewActive) live.devReviewActive = true;
              let targetPose: ReviewPose | undefined;
              if (typeof poseOrId === 'number') {
                targetPose = devReviewPoses[poseOrId];
              } else if (typeof poseOrId === 'string') {
                targetPose = devReviewPoses.find((p) => p.id === poseOrId);
              } else if (poseOrId && typeof poseOrId === 'object') {
                targetPose = poseOrId;
              }
              if (!targetPose) return null;
              live.cameraGlide = null;
              if (live.renderer) {
                live.renderer.ignoreFog = true;
              }
              if (live.sim?.dayNight) {
                live.sim.dayNight.enabled = true;
                live.sim.dayNight.timeOfDay = targetPose.timeOfDay;
              }
              applyReviewPoseToCamera(camera, targetPose, live.renderer);
              live.lastSignageExtractTick = -1;
              live.lastSignageExtractSec = -999;
              return targetPose;
            },
            exit: () => {
              live.devReviewActive = false;
              devReviewPoses = [];
              setReviewHudHidden(false);
              if (live.renderer) live.renderer.ignoreFog = false;
              perfGovernor.setEnabled(live.settings.perfGovernorEnabled);
            },
          },
        }
      : {}),
  };

  // Same-origin postMessage fallback bridge for browser extensions / agents without navigator.modelContext (#297).
  window.addEventListener(
    'message',
    async (ev: MessageEvent) => {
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
    },
    app.events()
  );

  // Main Animation & Fixed-Timestep Loop
  // Frame time of the last multiplayer HUD status refresh (UI only, never read by the sim)

  // What the minimap and overlay were last drawn for under the opaque lobby stage

  ensureFrameLoop = () => {
    if (loopStarted) return;
    loopStarted = true;
    live.prevTime = performance.now();
    app.frame(frame);
  };
  function frame(now: number) {
    drawGameFrame(bindings, now);
  }

  // Stage 4: Initialize background match & city glow map
  bootSplash.setStage(84, t('uiFront.boot.stage.terrain', undefined, 'GENERATING SECTOR TERRAIN & CITY GLOW'));
  await nextFrame();
  if (app.disposed) return;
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
      live.observerHud.showBriefingCard(replayData, {
        onWatch: () => {
          unlockAudio();
          const pb = replayManager.playback;
          if (pb) {
            pb.play();
            setPaused(false);
            live.syncReplayBarUi();
          }
          live.updateNotice?.syncVisibility();
        },
        onLobby: () => {
          stopReplayPlayback();
          setPaused(true);
          document.body?.classList?.add('in-lobby');
          live.dialogs.openSkirmish({ isPauseMenu: false, currentlyPaused: true, settings: live.settings });
          live.updateNotice?.syncVisibility();
        },
      });
      live.updateNotice?.syncVisibility();
    } catch (err) {
      const reason = getErrMsg(err) || t('uiFront.main.replayLoadFailed', undefined, 'Failed to load replay.');
      // On a phone the gate comes back here; it shows the reason the replay did not load.
      spectatorBypass.end(t('uiFront.main.replayCouldNotLoad', { reason }, `Replay could not load: ${reason}`));
      startSkirmish({ ...live.currentMatchOpts, startPaused: true });
      live.dialogs.hasActiveMatch = false;
      syncCanvasSize();
      live.observerHud.showBriefingError(reason, () => {
        live.observerHud.exit();
        document.body?.classList?.add('in-lobby');
        live.dialogs.openSkirmish({ isPauseMenu: false, currentlyPaused: true, settings: live.settings });
        live.updateNotice?.syncVisibility();
      });
      live.updateNotice?.syncVisibility();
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
    startsBackdrop = !live.externalMatchStarted;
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
      if (!live.externalMatchStarted) {
        startSkirmish({ ...live.currentMatchOpts, startPaused: true, readyMap: openingMap, behindLobby: true });
        live.dialogs.hasActiveMatch = false;
        syncWebMcp();
        live.updateNotice?.syncVisibility();
        syncCanvasSize();
        bootSplash.syncAudio(music.getState());
      }
      await startButton();
    }
    const bootAutosave = await getAutosaveSummary();
    live.dialogs.setAutosaveInfo?.(bootAutosave);
    notifyAutosaveRefused();
    void localAi.getStatus().then((st) => live.dialogs.setLocalAiStatus?.(st));
    ensureFrameLoop();
    await nextFrame();

    // The lobby opens on the last solo setup; the boot match above has already written its own into the lobby.
    if (
      shouldRestoreSkirmishSetup({
        joining: Boolean(joinParam),
        externalMatch: live.externalMatchStarted,
        lobbyRole: live.dialogs.mpState?.role,
      })
    ) {
      const storedSetup = loadSkirmishSetup();
      if (storedSetup) live.dialogs.setSkirmishOptions(skirmishSetupToOptions(storedSetup));
    }
    if (!live.externalMatchStarted && !deepLinkReplayHandled) {
      document.body?.classList?.add('in-lobby');
      // Raise the lobby stage under the splash before it can fade: the splash then crossfades onto
      // the lobby key art, never onto the battlefield behind it.
      live.dialogs.lobbyStage.raise();
      void live.dialogs.loadPresetCardsAfterScene();
      live.renderer?.bakeFactionIconsWhenIdle(live.currentMatchOpts.playerFaction || 'ironbloom', showFactionIcons);
    }
    packModelsWhenIdle(models);
  })();
  if (deepLinkReplayHandled) await underSplash;
  else await bootSplash.complete({ instant: Boolean(joinParam) || live.externalMatchStarted, until: underSplash });
  if (!live.externalMatchStarted && !deepLinkReplayHandled) {
    syncLobbyChrome();
    live.dialogs.openSkirmish({ isPauseMenu: false, currentlyPaused: true, settings: live.settings });
    if (joinParam) {
      live.dialogs.openMultiplayerJoin?.(joinParam);
      let storedCallsign = '';
      try {
        storedCallsign = (localStorage.getItem('malfuture_callsign') || '').trim();
      } catch {
        // Ignore storage failures
      }
      const callsign = (live.dialogs.mpCallsignInput?.value || storedCallsign || 'Commander').trim() || 'Commander';
      void netSession
        .join(joinParam, callsign)
        .then(() => {
          live.dialogs.syncMultiplayerState?.(buildUiNetState());
          updateHudNetStatus();
          syncWebMcp();
        })
        .catch((err) => {
          live.hudRef?.showToast?.(
            getErrMsg(err) || t('uiFront.main.autoJoinFailed', { code: joinParam }, `Unable to auto-join ${joinParam}`),
            3600
          );
        });
    }
  }
  return bindings;
  function connect() {
    return {
      live,
      app,
      get _cinOpts() {
        return _cinOpts;
      },
      get _cinOut() {
        return _cinOut;
      },
      get activatePower() {
        return activatePower;
      },
      get ambience() {
        return ambience;
      },
      get announceToastText() {
        return announceToastText;
      },
      get applyIntroTargetPose() {
        return applyIntroTargetPose;
      },
      get audio() {
        return audio;
      },
      get bootSplash() {
        return bootSplash;
      },
      get buildUiNetState() {
        return buildUiNetState;
      },
      get camera() {
        return camera;
      },
      get campaignFilm() {
        return campaignFilm;
      },
      get campaignVolumeSettings() {
        return campaignVolumeSettings;
      },
      get cancelCameraGlide() {
        return cancelCameraGlide;
      },
      get cataclysmLabelEl() {
        return cataclysmLabelEl;
      },
      get cataclysmOverlayEl() {
        return cataclysmOverlayEl;
      },
      get cataclysmSubtitleEl() {
        return cataclysmSubtitleEl;
      },
      get clearAutosave() {
        return clearAutosave;
      },
      get clearStaleJoinTimer() {
        return clearStaleJoinTimer;
      },
      get collectMapPlaceContext() {
        return collectMapPlaceContext;
      },
      get completeMatchIntro() {
        return completeMatchIntro;
      },
      get computeMatchmakerLobbyMeta() {
        return computeMatchmakerLobbyMeta;
      },
      get currentFront() {
        return currentFront;
      },
      get discardPendingSimEvents() {
        return discardPendingSimEvents;
      },
      get dispatchAudioCues() {
        return dispatchAudioCues;
      },
      get dispatchCommand() {
        return dispatchCommand;
      },
      get doomsdayCueTracker() {
        return doomsdayCueTracker;
      },
      get finishMatchIntro() {
        return finishMatchIntro;
      },
      get flushDeferredIntroToast() {
        return flushDeferredIntroToast;
      },
      get frame() {
        return frame;
      },
      get frameHold() {
        return frameHold;
      },
      get frameState() {
        return frameState;
      },
      get ftueCoach() {
        return ftueCoach;
      },
      get gameCanvas() {
        return gameCanvas;
      },
      get getHudMusicState() {
        return getHudMusicState;
      },
      get getLocalTeam() {
        return getLocalTeam;
      },
      get getMatchIntroSnapshot() {
        return getMatchIntroSnapshot;
      },
      get getRenderSim() {
        return getRenderSim;
      },
      get graphicsNotice() {
        return graphicsNotice;
      },
      get handleDeployMcv() {
        return handleDeployMcv;
      },
      get handlePackYard() {
        return handlePackYard;
      },
      get hitIntroTitle() {
        return hitIntroTitle;
      },
      get holoComms() {
        return holoComms;
      },
      get initMatchMapPresentation() {
        return initMatchMapPresentation;
      },
      get introOverlay() {
        return introOverlay;
      },
      get introSession() {
        return introSession;
      },
      get isObserving() {
        return isObserving;
      },
      get isOpeningCameraHeld() {
        return isOpeningCameraHeld;
      },
      get isWorldPosInViewport() {
        return isWorldPosInViewport;
      },
      get jumpToAlert() {
        return jumpToAlert;
      },
      get jumpToHarvester() {
        return jumpToHarvester;
      },
      get jumpToHomeYard() {
        return jumpToHomeYard;
      },
      get leaveActiveMultiplayerForSolo() {
        return leaveActiveMultiplayerForSolo;
      },
      get legendHud() {
        return legendHud;
      },
      get localAi() {
        return localAi;
      },
      get matchmaker() {
        return matchmaker;
      },
      get metrics() {
        return metrics;
      },
      get movementAudio() {
        return movementAudio;
      },
      get music() {
        return music;
      },
      get netSession() {
        return netSession;
      },
      get newSeedRematch() {
        return newSeedRematch;
      },
      get nextMusicTrack() {
        return nextMusicTrack;
      },
      get perfGovernor() {
        return perfGovernor;
      },
      get placeKillsByName() {
        return placeKillsByName;
      },
      get placeLossesByName() {
        return placeLossesByName;
      },
      get povViews() {
        return povViews;
      },
      get pushFundsToast() {
        return pushFundsToast;
      },
      get readyLobbyIcons() {
        return readyLobbyIcons;
      },
      get recordPlaceCombatStats() {
        return recordPlaceCombatStats;
      },
      get refreshSavesDialog() {
        return refreshSavesDialog;
      },
      get refreshSectorNewsTicker() {
        return refreshSectorNewsTicker;
      },
      get renderHoverWorld() {
        return renderHoverWorld;
      },
      get renderSelectedIds() {
        return renderSelectedIds;
      },
      get renderUiStateObj() {
        return renderUiStateObj;
      },
      get replayEvents() {
        return replayEvents;
      },
      get replayManager() {
        return replayManager;
      },
      get resetMatchIntro() {
        return resetMatchIntro;
      },
      get resetPerMatchRuntimeState() {
        return resetPerMatchRuntimeState;
      },
      get resolveEffectiveReducedMotion() {
        return resolveEffectiveReducedMotion;
      },
      get resolvePlayerCallsigns() {
        return resolvePlayerCallsigns;
      },
      get resolveThemeAccentColor() {
        return resolveThemeAccentColor;
      },
      get saveAutosave() {
        return saveAutosave;
      },
      get selectAllArmy() {
        return selectAllArmy;
      },
      get sendFinalReplayToPeers() {
        return sendFinalReplayToPeers;
      },
      get sendGuestOptimisticCommand() {
        return sendGuestOptimisticCommand;
      },
      get setPaused() {
        return setPaused;
      },
      get settleGuestOptimisticAck() {
        return settleGuestOptimisticAck;
      },
      get showCampaignDesk() {
        return showCampaignDesk;
      },
      get siegeCueTracker() {
        return siegeCueTracker;
      },
      get soloDefeat() {
        return soloDefeat;
      },
      get startSkirmish() {
        return startSkirmish;
      },
      get stepHostSimTick() {
        return stepHostSimTick;
      },
      get stopReplayPlayback() {
        return stopReplayPlayback;
      },
      get storage() {
        return storage;
      },
      get syncCanvasSize() {
        return syncCanvasSize;
      },
      get syncDefeatedObserverMode() {
        return syncDefeatedObserverMode;
      },
      get syncWakeLockWanted() {
        return syncWakeLockWanted;
      },
      get syncWebMcp() {
        return syncWebMcp;
      },
      get toggleMusicMute() {
        return toggleMusicMute;
      },
      get toggleMute() {
        return toggleMute;
      },
      get triggerAiBanter() {
        return triggerAiBanter;
      },
      get triggerMatchStartSignageBatch() {
        return triggerMatchStartSignageBatch;
      },
      get triggerProductionClick() {
        return triggerProductionClick;
      },
      get uiState() {
        return uiState;
      },
      get unlockAudio() {
        return unlockAudio;
      },
      get updateHudNetStatus() {
        return updateHudNetStatus;
      },
      get voiceOrNotice() {
        return voiceOrNotice;
      },
      get volley() {
        return volley;
      },
    };
  }
}

export type GameBindings = NonNullable<Awaited<ReturnType<typeof mountGame>>>;
export function initApp(app: GameApp) {
  try {
    activeUserHudScale = loadStoredSettings().hudScale;
  } catch {
    activeUserHudScale = 1;
  }
  syncViewportUiScale();
  window.addEventListener('resize', syncViewportUiScale, app.events());
  const mobileGate = document.getElementById('mobile-gate');
  const mobileSpectateBtn = document.getElementById('mobile-spectate-btn');
  const mobileGateNotice = document.getElementById('mobile-gate-notice');
  const phoneCard = takePhoneCard();
  app.own(() => phoneCard.dispose?.());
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
      mountGame(app).catch((err) => {
        if (app.disposed) return;
        app.dispose();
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

  app.own(() => {
    spectatorBypass.onChange = () => {};
    spectatorBypass.end();
  });
  if (phoneCard.spectating) spectatorBypass.start();
  else syncGateState(mq.matches);
  if (typeof mq.addEventListener === 'function') {
    mq.addEventListener('change', (e) => syncGateState(e.matches), app.events());
  } else if (typeof mq.addListener === 'function') {
    const onChange = (e: MediaQueryListEvent) => syncGateState(e.matches);
    mq.addListener(onChange);
    app.own(() => mq.removeListener(onChange));
  }
}
