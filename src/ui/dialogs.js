/**
 * Native <dialog> controller for the Custom Skirmish & Procedural Map Lobby,
 * Field Manual, Interactive Node-Graph Tech Tree, System Settings, and Endgame Debrief.
 * Follows modern-web-guidance <dialog>, tabs, and customizable <select> best practices.
 */
import {
  FACTIONS,
  FACTION_ORDER,
  AI_DIFFICULTIES,
  AI_DIFFICULTY_ORDER,
  MAP_CATALOG,
  MAPS,
  PROCEDURAL_OPTIONS,
  BUILDINGS,
  UNITS,
  RESEARCH,
  POWERS,
  getDefName,
  getDefShort,
  getDefDesc,
} from '../game/config.js';
import { getTeamColor } from '../assets/palette.js';
import { generateMap, BIOME } from '../game/mapGen.js';
import { MAP_SIZE } from '../engine/math.js';
import { EMBLEM_SVGS } from './hud.js';
import { ExpansionHud, EXPANSION_MUTATOR_DEFAULTS } from './expansionHud.js';

const DEFAULT_SLOT_FACTIONS = ['ironbloom', 'glassbone', 'chitin', 'aurelia', 'rustborn', 'ironbloom'];

const FACTION_BRIEF_META = {
  ironbloom: {
    color: '#e25236',
    secondary: '#e8b339',
    role: 'HEAVY ARMOR & SIEGE',
    chips: [
      { label: '+15% HP', accent: 'ironbloom' },
      { label: '+5% FIREPOWER', accent: 'ironbloom' },
      { label: 'BLAST-PLATE DOCTRINE', accent: 'neutral' },
    ],
  },
  glassbone: {
    color: '#2b9bf0',
    secondary: '#f5c438',
    role: 'PRISM TECH & MOBILITY',
    chips: [
      { label: '+15% SPEED', accent: 'glassbone' },
      { label: '+20% HARVEST', accent: 'glassbone' },
      { label: 'EMP / PRISM RUNNERS', accent: 'neutral' },
    ],
  },
  chitin: {
    color: '#c842ff',
    secondary: '#9eff38',
    role: 'VITRIX BIO-SWARM',
    chips: [
      { label: '-15% COST · +28% BUILD', accent: 'chitin' },
      { label: '+25% HARVEST', accent: 'chitin' },
      { label: 'VITRIX IMMUNE · +6 HP/S', accent: 'viridian' },
    ],
  },
  aurelia: {
    color: '#dce8f5',
    secondary: '#f2c144',
    role: 'ORBITAL HOVER & AEGIS',
    chips: [
      { label: '+10% SPEED', accent: 'glassbone' },
      { label: '+15% SHIELDS & POWER', accent: 'neutral' },
      { label: 'VALKYRIE HOVER-LANCES', accent: 'viridian' },
    ],
  },
  rustborn: {
    color: '#d96326',
    secondary: '#f2a92c',
    role: 'SALVAGE CONVOY & SIEGE',
    chips: [
      { label: '-10% UNIT COST', accent: 'ironbloom' },
      { label: '+25% WRECK SALVAGE', accent: 'ironbloom' },
      { label: 'TOW-RIGS & BEHEMOTHS', accent: 'neutral' },
    ],
  },
  random: {
    color: '#2cf6ff',
    secondary: '#f5b93b',
    role: 'ADAPTIVE COMMAND',
    chips: [
      { label: 'IRONBLOOM', accent: 'ironbloom' },
      { label: 'GLASSBONE', accent: 'glassbone' },
      { label: 'CHITIN', accent: 'chitin' },
      { label: 'AURELIA', accent: 'neutral' },
      { label: 'RUSTBORN', accent: 'ironbloom' },
    ],
  },
};

const THEME_LABELS = Object.fromEntries((PROCEDURAL_OPTIONS?.themes || []).map((t) => [t.id, t.label]));

const RESOURCE_LABELS = Object.fromEntries((PROCEDURAL_OPTIONS?.resources || []).map((r) => [r.id, r.label]));

const URBAN_LABELS = Object.fromEntries((PROCEDURAL_OPTIONS?.urbanDensity || []).map((u) => [u.id, u.label]));

const WATER_LABELS = Object.fromEntries((PROCEDURAL_OPTIONS?.waterLevel || []).map((w) => [w.id, w.label]));

function parseSeedValue(raw) {
  const s = String(raw ?? '').trim();
  if (!s) return 1337;
  if (/^\d+$/.test(s)) {
    const n = parseInt(s, 10);
    return Number.isFinite(n) && n > 0 ? n % 2147483647 : 1337;
  }
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return (h % 999999) + 1;
}

function resolveFaction(rawFaction) {
  if (rawFaction && FACTIONS[rawFaction]) return rawFaction;
  const pool = FACTION_ORDER?.length ? FACTION_ORDER : ['ironbloom', 'glassbone', 'chitin'];
  return pool[Math.floor(Math.random() * pool.length)];
}

export class DialogsController {
  constructor({
    onDeploy,
    onStartSkirmish,
    onPauseChange,
    onReplay,
    onUiClick,
    onFactionPreview,
    onSettingsChange,
    onTestSfx,
    onNextTrack,
    onCycleSpeed,
    onResetSettings,
    onTechAction,
    onResumeAutosave,
    onDiscardAutosave,
    onSurrender,
    onHostMultiplayer,
    onJoinMultiplayer,
    onQuickMatch,
    onRefreshOpenLobbies,
    onTogglePublicLobby,
    onLeaveMultiplayer,
    onMultiplayerLobbyConfigChange,
    onMultiplayerHostSlotChange,
    onMultiplayerMySlotChange,
    onMultiplayerChat,
    onMultiplayerLaunch,
    onManualCreateOffer,
    onManualAcceptOffer,
    onManualCompleteAnswer,
    onDownloadLocalAi,
    onOpenSaves,
    onSaveSlot,
    onLoadSlot,
    onDeleteSlot,
    onExportReplay,
    onImportReplay,
    onPlayStoredReplay,
    onDeleteStoredReplay,
    onReplaySpeedChange,
    onToggleChatTranslation,
  } = {}) {
    const deployHandler = onStartSkirmish || onDeploy || (() => {});
    this.onDeploy = deployHandler;
    this.onStartSkirmish = deployHandler;
    this.onPauseChange = onPauseChange || (() => {});
    this.onReplay = onReplay || (() => {});
    this.onUiClick = onUiClick || (() => {});
    this.onSurrender = onSurrender || (() => {});
    this._surrenderResetTimer = null;
    this.onFactionPreview = onFactionPreview || (() => {});
    this.onSettingsChange = onSettingsChange || (() => {});
    this.onTestSfx = onTestSfx || (() => {});
    this.onNextTrack = onNextTrack || (() => {});
    this.onCycleSpeed = onCycleSpeed || (() => {});
    this.onResetSettings = onResetSettings || (() => {});
    this.onTechAction = onTechAction || (() => {});
    this.onResumeAutosave = onResumeAutosave || (() => {});
    this.onDiscardAutosave = onDiscardAutosave || (() => {});
    this.onHostMultiplayer = onHostMultiplayer || (() => {});
    this.onJoinMultiplayer = onJoinMultiplayer || (() => {});
    this.onQuickMatch = onQuickMatch || (() => {});
    this.onRefreshOpenLobbies = onRefreshOpenLobbies || (() => {});
    this.onTogglePublicLobby = onTogglePublicLobby || (() => {});
    this.onLeaveMultiplayer = onLeaveMultiplayer || (() => {});
    this.onMultiplayerLobbyConfigChange = onMultiplayerLobbyConfigChange || (() => {});
    this.onMultiplayerHostSlotChange = onMultiplayerHostSlotChange || (() => {});
    this.onMultiplayerMySlotChange = onMultiplayerMySlotChange || (() => {});
    this.onMultiplayerChat = onMultiplayerChat || (() => {});
    this.onMultiplayerLaunch = onMultiplayerLaunch || (() => {});
    this.onManualCreateOffer = onManualCreateOffer || (() => {});
    this.onManualAcceptOffer = onManualAcceptOffer || (() => {});
    this.onManualCompleteAnswer = onManualCompleteAnswer || (() => {});
    this.onDownloadLocalAi = onDownloadLocalAi || (() => {});
    this.onOpenSaves = onOpenSaves || (() => {});
    this.onSaveSlot = onSaveSlot || (() => {});
    this.onLoadSlot = onLoadSlot || (() => {});
    this.onDeleteSlot = onDeleteSlot || (() => {});
    this.onExportReplay = onExportReplay || (() => {});
    this.onImportReplay = onImportReplay || (() => {});
    this.onPlayStoredReplay = onPlayStoredReplay || (() => {});
    this.onDeleteStoredReplay = onDeleteStoredReplay || (() => {});
    this.onReplaySpeedChange = onReplaySpeedChange || (() => {});
    this.onToggleChatTranslation = onToggleChatTranslation || (() => {});

    // Skirmish & Custom Match Lobby refs
    this.skirmishDialog = document.getElementById('skirmish-dialog');
    this.mainMenu = document.getElementById('main-menu');
    this.skirmishForm = document.getElementById('skirmish-form');
    this.btnResumeSkirmish = document.getElementById('btn-resume-skirmish');
    this.btnDeploySkirmish = document.getElementById('btn-deploy-skirmish');
    this.btnLobbySettings = document.getElementById('btn-lobby-settings');
    this.btnLobbySaves = document.getElementById('btn-lobby-saves');
    this.btnLobbyHelp = document.getElementById('btn-lobby-help');
    this.btnLobbySurrender = document.getElementById('btn-lobby-surrender');

    this.lobbyModeToggle = document.getElementById('lobby-mode-toggle');
    this.lobbyTheaterPanel = document.querySelector('.lobby-theater-panel');
    this.lobbyOptionsPanel = document.querySelector('.lobby-options-panel');

    this.autosaveBanner = document.getElementById('autosave-banner');
    this.autosaveBannerText = document.getElementById('autosave-banner-text');
    this.btnResumeAutosave = document.getElementById('btn-resume-autosave');
    this.btnDiscardAutosave = document.getElementById('btn-discard-autosave');

    // Multiplayer (P2P) refs
    this.mpBar = document.getElementById('mp-bar');
    this.mpOfflineCard = document.getElementById('mp-offline-card');
    this.mpLiveBar = document.getElementById('mp-live-bar');
    this.mpCallsignInput = document.getElementById('mp-callsign');
    this.mpCallsignLiveInput = document.getElementById('mp-callsign-live');
    this.mpRoomInput = document.getElementById('mp-room-input');
    this.mpQmSize = document.getElementById('mp-qm-size');
    this.btnMpQuickMatch = document.getElementById('btn-mp-quickmatch');
    this.btnMpHost = document.getElementById('btn-mp-host');
    this.btnMpJoin = document.getElementById('btn-mp-join');
    this.mpOpenLobbies = document.getElementById('mp-open-lobbies');
    this.mpOpenLobbiesCount = document.getElementById('mp-open-lobbies-count');
    this.mpOpenLobbiesList = document.getElementById('mp-open-lobbies-list');
    this.btnMpRefreshLobbies = document.getElementById('btn-mp-refresh-lobbies');
    this.btnMpPublicToggle = document.getElementById('btn-mp-public-toggle');
    this.btnMpSdpToggle = document.getElementById('btn-mp-sdp-toggle');
    this.btnMpSdpToggleLive = document.getElementById('btn-mp-sdp-toggle-live');
    this.mpSdpDrawer = document.getElementById('mp-sdp-drawer');
    this.mpRoomCodeBadge = document.getElementById('mp-room-code-badge');
    this.btnMpCopyCode = document.getElementById('btn-mp-copy-code');
    this.btnMpCopyLink = document.getElementById('btn-mp-copy-link');
    this.mpStatusPill = document.getElementById('mp-status-pill');
    this.mpSnapBadge = document.getElementById('mp-snap-badge');
    this.btnMpLeave = document.getElementById('btn-mp-leave');
    this.btnMpManualOffer = document.getElementById('btn-mp-manual-offer');
    this.mpManualOfferOut = document.getElementById('mp-manual-offer-out');
    this.mpManualOfferIn = document.getElementById('mp-manual-offer-in');
    this.btnMpManualAccept = document.getElementById('btn-mp-manual-accept');
    this.mpManualAnswerOut = document.getElementById('mp-manual-answer-out');
    this.mpManualAnswerIn = document.getElementById('mp-manual-answer-in');
    this.btnMpManualComplete = document.getElementById('btn-mp-manual-complete');
    this.mpChatPanel = document.getElementById('mp-chat-panel');
    this.mpChatLog = document.getElementById('mp-chat-log');
    this.mpChatInput = document.getElementById('mp-chat-input');
    this.btnMpChatSend = document.getElementById('btn-mp-chat-send');
    this.btnMpChatTranslate = document.getElementById('btn-mp-chat-translate');
    this._chatShowTranslated = true;
    this.mpOfflineHint = document.getElementById('mp-offline-hint');
    this.mpGuestWaitLabel = document.getElementById('mp-guest-wait-label');
    this.btnMpReady = document.getElementById('btn-mp-ready');
    this.btnMpLaunch = document.getElementById('btn-mp-launch');

    this.lobbySummaryPill = document.getElementById('lobby-summary-pill');
    this.lobbyLeftTabs = document.getElementById('lobby-left-tabs');
    this.lobbySetupPane = document.getElementById('lobby-setup-pane');
    this.lobbyMutatorsPane = document.getElementById('lobby-mutators-pane');
    this.lobbyMapTabs = document.getElementById('lobby-map-tabs');
    this.lobbyPrebuiltPanel = document.getElementById('lobby-prebuilt-panel');
    this.lobbyProceduralPanel = document.getElementById('lobby-procedural-panel');
    this.lobbyMapCards = document.getElementById('lobby-map-cards');
    this.lobbyPreviewCanvas = document.getElementById('lobby-map-preview');
    this.lobbyPreviewBadge = document.getElementById('lobby-preview-badge');
    this.lobbyPreviewName = document.getElementById('lobby-preview-name');
    this.lobbyPreviewTag = document.getElementById('lobby-preview-tag');
    this.lobbyPreviewDesc = document.getElementById('lobby-preview-desc');
    this.lobbyPreviewSpecs = document.getElementById('lobby-preview-specs');
    this.lobbySpawnLegend = document.getElementById('lobby-spawn-legend');

    this.procPlayersGroup = document.getElementById('proc-players-group');
    this.procTheme = document.getElementById('proc-theme');
    this.procResources = document.getElementById('proc-resources');
    this.procUrban = document.getElementById('proc-urban');
    this.procWater = document.getElementById('proc-water');
    this.procSeed = document.getElementById('proc-seed');
    this.btnProcRandomize = document.getElementById('btn-proc-randomize');

    this.lobbyRosterCount = document.getElementById('lobby-roster-count');
    this.lobbyTeamPresets = document.getElementById('lobby-team-presets');
    this.lobbyRosterList = document.getElementById('lobby-roster-list');
    this.lobbyFactionBrief = document.getElementById('lobby-faction-brief');
    this.lobbyCreditsGroup = document.getElementById('lobby-credits-group');

    // Other Modals
    this.helpDialog = document.getElementById('help-dialog');
    this.techDialog = document.getElementById('tech-dialog');
    this.techTreeViewport = document.getElementById('tech-tree-viewport');
    this.techTreeContainer = document.getElementById('tech-tree-container');
    this.techInspector = document.getElementById('tech-inspector');
    this.techFilterBar = document.getElementById('tech-filter-bar');
    this._techFilter = 'all';
    this._techSelectedId = 'yard';
    this._factionIcons = null;
    this.settingsDialog = document.getElementById('settings-dialog');

    this.setMasterVol = document.getElementById('set-master-vol');
    this.valMasterVol = document.getElementById('val-master-vol');
    this.setSfxVol = document.getElementById('set-sfx-vol');
    this.valSfxVol = document.getElementById('val-sfx-vol');
    this.setMusicVol = document.getElementById('set-music-vol');
    this.valMusicVol = document.getElementById('val-music-vol');
    this.setPanSpeed = document.getElementById('set-pan-speed');
    this.valPanSpeed = document.getElementById('val-pan-speed');
    this.setSfxMute = document.getElementById('set-sfx-mute');
    this.setMusicMute = document.getElementById('set-music-mute');
    this.setEdgeScroll = document.getElementById('set-edge-scroll');
    this.setShowDebug = document.getElementById('set-show-debug');
    this.setSimSpeed = document.getElementById('set-sim-speed');
    this.setQualityGroup = document.getElementById('set-quality');
    this.setOutlines = document.getElementById('set-outlines');
    this.setShadows = document.getElementById('set-shadows');
    this.setBloom = document.getElementById('set-bloom');
    this.setRayTracing = document.getElementById('set-raytracing');
    this.setHdr = document.getElementById('set-hdr');
    this.setLiveSignage = document.getElementById('set-live-signage');
    this.setPerfGovernor = document.getElementById('set-perf-governor');
    this.setWakeLock = document.getElementById('set-wake-lock');
    this.setNativeRts = document.getElementById('set-native-rts');
    this.setVoiceCmd = document.getElementById('set-voice-cmd');
    this.setWebmcp = document.getElementById('set-webmcp');
    this.setLocalAi = document.getElementById('set-local-ai');
    this.btnDownloadLocalAi = document.getElementById('btn-download-local-ai');
    this.localAiStatus = document.getElementById('local-ai-status');
    this.setDayNight = document.getElementById('set-day-night');
    this.setWeather = document.getElementById('set-weather');

    // Mirrored Menu Screen Controls
    this.menuMasterVol = document.getElementById('menu-master-vol');
    this.menuValMasterVol = document.getElementById('menu-val-master-vol');
    this.menuSfxVol = document.getElementById('menu-sfx-vol');
    this.menuValSfxVol = document.getElementById('menu-val-sfx-vol');
    this.menuMusicVol = document.getElementById('menu-music-vol');
    this.menuValMusicVol = document.getElementById('menu-val-music-vol');
    this.menuQualityGroup = document.getElementById('menu-quality');
    this.menuOutlines = document.getElementById('menu-outlines');
    this.menuShadows = document.getElementById('menu-shadows');
    this.menuBloom = document.getElementById('menu-bloom');

    this.btnTestSfx = document.getElementById('btn-test-sfx');
    this.btnSettingsNextTrack = document.getElementById('btn-settings-next-track');
    this.btnSettingsReset = document.getElementById('btn-settings-reset');

    this.endgameDialog = document.getElementById('endgame-dialog');
    this.endgameKicker = document.getElementById('endgame-kicker');
    this.endgameTitle = document.getElementById('endgame-title');
    this.endgameSubtitle = document.getElementById('endgame-subtitle');
    this.endgameStats = document.getElementById('endgame-stats');
    this.endgameDebrief = document.getElementById('endgame-debrief');
    this.endgameDebriefGrade = document.getElementById('endgame-debrief-grade');
    this.endgameDebriefHeadline = document.getElementById('endgame-debrief-headline');
    this.endgameDebriefTurning = document.getElementById('endgame-debrief-turning');
    this.endgameDebriefLists = document.getElementById('endgame-debrief-lists');
    this.endgameDebriefSignoff = document.getElementById('endgame-debrief-signoff');
    this.btnEndgameExportReplay = document.getElementById('btn-endgame-export-replay');

    this.savesDialog = document.getElementById('saves-dialog');
    this.savesBackendKicker = document.getElementById('saves-backend-kicker');
    this.saveSlotsList = document.getElementById('save-slots-list');
    this.btnReplayExport = document.getElementById('btn-replay-export');
    this.btnReplayImport = document.getElementById('btn-replay-import');
    this.replayFileInput = document.getElementById('replay-file-input');
    this.savesReplaySpeedGroup = document.getElementById('saves-replay-speed-group');
    this.savesReplayStatus = document.getElementById('saves-replay-status');
    this.replayArchiveList = document.getElementById('replay-archive-list');

    this.hasActiveMatch = false;
    this._wasPausedBeforeModal = false;
    this._lastSettings = {};
    this._previewCacheKey = null;
    this._previewMap = null;
    this._previewOffscreen = null;
    this._previewDebounceTimer = null;
    this._autosaveSummary = null;
    this._lobbyMode = 'solo'; // 'solo' | 'multiplayer'
    this._openLobbiesTimer = null;
    this.mpState = {
      role: 'offline', // 'offline' | 'host' | 'guest'
      roomCode: '',
      localTeam: -1,
      localPeerId: null,
      status: 'offline',
      rttMs: 0,
      peerCount: 0,
      publicMode: false,
      publicListed: false,
      snapNegotiated: false,
      dataChannelOpenMs: null,
      connectionPhase: 'offline',
      slots: [],
    };

    const procDefaults = PROCEDURAL_OPTIONS?.defaults || {};
    this.lobbyState = {
      category: '2',
      mapId: 'rustbasin',
      procedural: {
        enabled: false,
        players: procDefaults.players || 2,
        theme: procDefaults.theme || 'megacity',
        resources: procDefaults.resources || 'standard',
        urbanDensity: procDefaults.urbanDensity || 'standard',
        waterLevel: procDefaults.waterLevel || 'rivers',
        seed: procDefaults.seed ?? 1337,
        seedText: String(procDefaults.seed ?? 1337),
      },
      startingCredits: procDefaults.startingCredits || 1500,
      mutators: { ...EXPANSION_MUTATOR_DEFAULTS },
      slots: Array.from({ length: 6 }, (_, i) => ({
        slotIndex: i,
        isHuman: i === 0,
        faction: DEFAULT_SLOT_FACTIONS[i],
        difficulty: 'normal',
        allianceTeam: i + 1,
        colorIndex: i,
      })),
    };

    this.lobbyMutatorsHost = typeof document !== 'undefined' ? document.getElementById('lobby-mutators-host') : null;
    this._mutatorHud = new ExpansionHud();
    if (this.lobbyMutatorsHost) {
      this._mutatorHud.mount({
        mutatorsContainer: this.lobbyMutatorsHost,
        mutators: this.lobbyState.mutators,
        onMutatorChange: (nextMutators) => {
          this.lobbyState.mutators = { ...EXPANSION_MUTATOR_DEFAULTS, ...nextMutators };
          this._renderSummaryPill();
          this._notifyMpHostConfig();
          this.onUiClick();
        },
      });
    }
    this._installSwitchFallback();
    this._bindEvents();
    this._bindLobbyEvents();
    this._bindTechGraphControls();
    this._installClosedByFallback();
    this._renderLobbyAll();
  }

  _getActivePlayerCount() {
    if (this.lobbyState.procedural.enabled || this.lobbyState.mapId === 'procedural') {
      return this.lobbyState.procedural.players || 2;
    }
    const meta = MAPS[this.lobbyState.mapId];
    return meta?.players > 0 ? meta.players : 2;
  }

  _getAllianceModeLabel(slots) {
    const teamCounts = new Map();
    for (const s of slots) {
      teamCounts.set(s.allianceTeam, (teamCounts.get(s.allianceTeam) || 0) + 1);
    }
    const counts = [...teamCounts.values()].sort((a, b) => b - a);
    if (counts.length <= 1) return 'CO-OP';
    if (counts.length === slots.length) return slots.length === 2 ? '1v1' : `${slots.length}P FFA`;
    return counts.join('v');
  }

  _bindEvents() {
    if (this.skirmishDialog) {
      this.skirmishDialog.addEventListener('close', () => {
        this._stopOpenLobbiesPolling();
        const rv = this.skirmishDialog.returnValue;
        this.skirmishDialog.returnValue = '';
        if (rv === 'deploy') {
          this.hasActiveMatch = true;
          this.onUiClick();
          const cfg = this.getSkirmishOptions();
          this.onDeploy(cfg);
        } else {
          this.onPauseChange(this._wasPausedBeforeModal);
        }
      });
    }

    if (this.helpDialog) {
      this.helpDialog.addEventListener('close', () => {
        this.helpDialog.returnValue = '';
        this.onUiClick();
        if (!this.isAnyModalOpen()) {
          this.onPauseChange(this._wasPausedBeforeModal);
        }
      });
    }

    if (this.techDialog) {
      this.techDialog.addEventListener('close', () => {
        this.techDialog.returnValue = '';
        this.onUiClick();
        if (!this.isAnyModalOpen()) {
          this.onPauseChange(this._wasPausedBeforeModal);
        }
      });
    }

    if (this.settingsDialog) {
      this.settingsDialog.addEventListener('close', () => {
        this.settingsDialog.returnValue = '';
        this.onUiClick();
        if (!this.isAnyModalOpen()) {
          this.onPauseChange(this._wasPausedBeforeModal);
        }
      });
    }

    const bindSlider = (el, outEl, key) => {
      if (!el) return;
      this._syncSlider(el, outEl);
      el.addEventListener('input', () => {
        this._syncSlider(el, outEl);
        this.onSettingsChange({ [key]: Number(el.value) / 100 });
      });
    };
    bindSlider(this.setMasterVol, this.valMasterVol, 'masterVol');
    bindSlider(this.setSfxVol, this.valSfxVol, 'sfxVol');
    bindSlider(this.setMusicVol, this.valMusicVol, 'musicVol');
    bindSlider(this.setPanSpeed, this.valPanSpeed, 'panSpeed');
    bindSlider(this.menuMasterVol, this.menuValMasterVol, 'masterVol');
    bindSlider(this.menuSfxVol, this.menuValSfxVol, 'sfxVol');
    bindSlider(this.menuMusicVol, this.menuValMusicVol, 'musicVol');

    const bindSwitch = (el, key) => {
      if (!el) return;
      el.addEventListener('change', () => {
        if (el.getAttribute('role') === 'switch') {
          el.setAttribute('aria-checked', String(Boolean(el.checked)));
        }
        this.onSettingsChange({ [key]: Boolean(el.checked) });
      });
    };
    bindSwitch(this.setSfxMute, 'sfxMuted');
    bindSwitch(this.setMusicMute, 'musicMuted');
    bindSwitch(this.setEdgeScroll, 'edgeScroll');
    bindSwitch(this.setShowDebug, 'showDebug');
    bindSwitch(this.setOutlines, 'outlines');
    bindSwitch(this.setShadows, 'shadows');
    bindSwitch(this.setBloom, 'bloom');
    bindSwitch(this.setRayTracing, 'rayTracing');
    bindSwitch(this.setHdr, 'hdrEnabled');
    bindSwitch(this.setLiveSignage, 'liveSignageEnabled');
    bindSwitch(this.setPerfGovernor, 'perfGovernorEnabled');
    bindSwitch(this.setWakeLock, 'wakeLockEnabled');
    bindSwitch(this.setNativeRts, 'nativeRtsControls');
    bindSwitch(this.setVoiceCmd, 'voiceCmdEnabled');
    bindSwitch(this.setWebmcp, 'webmcpEnabled');
    bindSwitch(this.setLocalAi, 'localAiEnabled');
    bindSwitch(this.setDayNight, 'dayNightEnabled');
    bindSwitch(this.setWeather, 'weatherEnabled');
    bindSwitch(this.menuOutlines, 'outlines');
    bindSwitch(this.menuShadows, 'shadows');
    bindSwitch(this.menuBloom, 'bloom');

    const bindQualityGroup = (group) => {
      if (!group) return;
      for (const btn of group.querySelectorAll('.quality-btn')) {
        btn.addEventListener('click', () => {
          const q = btn.dataset.quality;
          if (!q) return;
          this.onUiClick();
          this.onSettingsChange({ quality: q });
        });
      }
    };
    bindQualityGroup(this.setQualityGroup);
    bindQualityGroup(this.menuQualityGroup);

    this.setSimSpeed?.addEventListener('click', () => {
      this.onCycleSpeed();
    });
    this.btnTestSfx?.addEventListener('click', () => {
      this.onTestSfx();
    });
    this.btnSettingsNextTrack?.addEventListener('click', () => {
      this.onNextTrack();
    });
    this.btnSettingsReset?.addEventListener('click', () => {
      this.onUiClick();
      this.onResetSettings();
    });
    this.btnDownloadLocalAi?.addEventListener('click', () => {
      this.onUiClick();
      this.onDownloadLocalAi();
    });
    this.btnEndgameExportReplay?.addEventListener('click', () => {
      this.onUiClick();
      this.onExportReplay();
    });

    if (this.savesDialog) {
      this.savesDialog.addEventListener('close', () => {
        this.savesDialog.returnValue = '';
        this.onUiClick();
        if (!this.isAnyModalOpen()) {
          this.onPauseChange(this._wasPausedBeforeModal);
        }
      });
    }
    this.btnReplayExport?.addEventListener('click', () => {
      this.onUiClick();
      this.onExportReplay();
    });
    this.btnReplayImport?.addEventListener('click', () => {
      this.onUiClick();
      this.replayFileInput?.click();
    });
    this.replayFileInput?.addEventListener('change', () => {
      const file = this.replayFileInput?.files?.[0] || null;
      if (this.replayFileInput) this.replayFileInput.value = '';
      if (file) {
        this.onImportReplay(file);
      }
    });
    if (this.savesReplaySpeedGroup) {
      this.savesReplaySpeedGroup.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-replay-speed]');
        if (!btn) return;
        const speed = Number(btn.dataset.replaySpeed) || 1;
        this.onUiClick();
        this.onReplaySpeedChange(speed);
      });
    }

    if (this.endgameDialog) {
      this.endgameDialog.addEventListener('close', () => {
        const rv = this.endgameDialog.returnValue;
        this.endgameDialog.returnValue = '';
        this.onUiClick();
        if (rv === 'replay') {
          this.onReplay(this.getSkirmishOptions());
        } else if (rv === 'setup') {
          this.openSkirmish({ isPauseMenu: false });
        }
      });
    }
  }

  _bindLobbyEvents() {
    // Left column tabs: Commanders & Rules vs Tactical Mutators
    if (this.lobbyLeftTabs) {
      const getLeftTabs = () => [...this.lobbyLeftTabs.querySelectorAll('[role="tab"]')];
      this.lobbyLeftTabs.addEventListener('click', (e) => {
        const tab = e.target.closest('[role="tab"]');
        if (!tab) return;
        this._selectLeftTab(tab.dataset.leftTab || 'setup');
        this.onUiClick();
      });
      this.lobbyLeftTabs.addEventListener('keydown', (e) => {
        const tabs = getLeftTabs();
        const idx = tabs.indexOf(document.activeElement);
        if (idx === -1) return;
        let next = -1;
        if (e.key === 'ArrowRight') next = (idx + 1) % tabs.length;
        else if (e.key === 'ArrowLeft') next = (idx - 1 + tabs.length) % tabs.length;
        else if (e.key === 'Home') next = 0;
        else if (e.key === 'End') next = tabs.length - 1;
        if (next >= 0) {
          e.preventDefault();
          tabs[next].focus();
          this._selectLeftTab(tabs[next].dataset.leftTab || 'setup');
          this.onUiClick();
        }
      });
    }

    // Category tablist (click + arrow-key roving focus per WAI-ARIA / modern-web-guidance tabs)
    if (this.lobbyMapTabs) {
      const getTabs = () => [...this.lobbyMapTabs.querySelectorAll('[role="tab"]')];
      this.lobbyMapTabs.addEventListener('click', (e) => {
        const tab = e.target.closest('[role="tab"]');
        if (!tab) return;
        this._selectMapCategory(tab.dataset.category || '2');
        this.onUiClick();
      });
      this.lobbyMapTabs.addEventListener('keydown', (e) => {
        const tabs = getTabs();
        const idx = tabs.indexOf(document.activeElement);
        if (idx === -1) return;
        let next = -1;
        if (e.key === 'ArrowRight') next = (idx + 1) % tabs.length;
        else if (e.key === 'ArrowLeft') next = (idx - 1 + tabs.length) % tabs.length;
        else if (e.key === 'Home') next = 0;
        else if (e.key === 'End') next = tabs.length - 1;
        if (next >= 0) {
          e.preventDefault();
          tabs[next].focus();
          this._selectMapCategory(tabs[next].dataset.category || '2');
          this.onUiClick();
        }
      });
    }

    // Procedural player count segmented buttons (debounced preview redraw)
    if (this.procPlayersGroup) {
      this.procPlayersGroup.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-players]');
        if (!btn) return;
        const p = Number(btn.dataset.players);
        if (![2, 3, 4, 6].includes(p)) return;
        this.lobbyState.procedural.players = p;
        this._resetTeamsToFFA(p);
        this._renderProceduralControls();
        this._renderRoster();
        this._renderSummaryPill();
        this._schedulePreviewRender(40);
        this._notifyMpHostConfig();
        this.onUiClick();
      });
    }

    // Procedural selects & seed input (40ms debounce for buttery 60 FPS scrubbing)
    const onProcSelect = (el, key) => {
      if (!el) return;
      el.addEventListener('change', () => {
        this.lobbyState.procedural[key] = el.value;
        this._renderSummaryPill();
        this._schedulePreviewRender(40);
        this._notifyMpHostConfig();
        this.onUiClick();
      });
    };
    onProcSelect(this.procTheme, 'theme');
    onProcSelect(this.procResources, 'resources');
    onProcSelect(this.procUrban, 'urbanDensity');
    onProcSelect(this.procWater, 'waterLevel');

    if (this.procSeed) {
      this.procSeed.addEventListener('input', () => {
        this.lobbyState.procedural.seedText = this.procSeed.value;
        this.lobbyState.procedural.seed = parseSeedValue(this.procSeed.value);
        this._renderSummaryPill();
        this._schedulePreviewRender(40);
        this._notifyMpHostConfig();
      });
    }

    if (this.btnProcRandomize) {
      this.btnProcRandomize.addEventListener('click', () => {
        const nextSeed = 10000 + Math.floor(Math.random() * 899999);
        this.lobbyState.procedural.seed = nextSeed;
        this.lobbyState.procedural.seedText = String(nextSeed);
        if (this.procSeed) this.procSeed.value = String(nextSeed);
        this._renderSummaryPill();
        this._schedulePreviewRender(40);
        this._notifyMpHostConfig();
        this.onUiClick();
      });
    }

    // Starting credits segmented buttons
    if (this.lobbyCreditsGroup) {
      this.lobbyCreditsGroup.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-credits]');
        if (!btn) return;
        const credits = Number(btn.dataset.credits);
        if (!Number.isFinite(credits) || credits <= 0) return;
        this.lobbyState.startingCredits = credits;
        this._renderCreditsGroup();
        this._renderSummaryPill();
        this._notifyMpHostConfig();
        this.onUiClick();
      });
    }

    // Team quick presets
    if (this.lobbyTeamPresets) {
      this.lobbyTeamPresets.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-preset]');
        if (!btn) return;
        const preset = btn.dataset.preset;
        const count = this._getActivePlayerCount();
        this._applyTeamPreset(preset, count);
        if (this._lobbyMode === 'multiplayer' && this.mpState.role === 'host') {
          for (let i = 0; i < count; i++) {
            this.onMultiplayerHostSlotChange(i, { allianceTeam: this.lobbyState.slots[i].allianceTeam });
          }
        }
        this._renderRoster();
        this._renderMapPreview();
        this._renderSummaryPill();
        this.onUiClick();
      });
    }

    // Lobby Settings, Saves & Field Manual buttons (stacked native <dialog> modals)
    this.btnLobbySettings?.addEventListener('click', () => {
      this.onUiClick();
      this.openSettings(this._lastSettings, { currentlyPaused: true });
    });

    this.btnLobbySaves?.addEventListener('click', () => {
      this.onUiClick();
      this.onOpenSaves();
    });

    this.btnLobbyHelp?.addEventListener('click', () => {
      this.onUiClick();
      this.openHelp({ currentlyPaused: true });
    });

    this.btnLobbySurrender?.addEventListener('click', () => {
      if (!this.btnLobbySurrender) return;
      this.onUiClick();
      if (this.btnLobbySurrender.classList.contains('confirming')) {
        clearTimeout(this._surrenderResetTimer);
        this.btnLobbySurrender.classList.remove('confirming');
        this.btnLobbySurrender.textContent = 'SURRENDER';
        if (this.skirmishDialog?.open) this.skirmishDialog.close('cancel');
        this.onSurrender();
      } else {
        this.btnLobbySurrender.classList.add('confirming');
        this.btnLobbySurrender.textContent = 'CONFIRM SURRENDER?';
        clearTimeout(this._surrenderResetTimer);
        this._surrenderResetTimer = setTimeout(() => {
          if (this.btnLobbySurrender) {
            this.btnLobbySurrender.classList.remove('confirming');
            this.btnLobbySurrender.textContent = 'SURRENDER';
          }
        }, 3500);
      }
    });

    this.btnResumeAutosave?.addEventListener('click', () => {
      this.hasActiveMatch = true;
      this.onUiClick();
      this.onResumeAutosave();
    });

    this.btnDiscardAutosave?.addEventListener('click', () => {
      this.onUiClick();
      this.setAutosaveInfo(null);
      this.onDiscardAutosave();
    });

    // Top-level Lobby Mode Toggle (SOLO SKIRMISH | MULTIPLAYER (P2P))
    if (this.lobbyModeToggle) {
      this.lobbyModeToggle.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-mode]');
        if (!btn) return;
        this.setLobbyMode(btn.dataset.mode === 'multiplayer' ? 'multiplayer' : 'solo');
        this.onUiClick();
      });
    }

    // Multiplayer Host / Join / Leave / Copy / SDP / Chat / Launch / Ready / Live Callsign
    const saveCallsign = (name) => {
      try {
        localStorage.setItem('postflesh_callsign', name);
      } catch {
        // Ignore storage failures
      }
    };
    try {
      const savedName = (localStorage.getItem('postflesh_callsign') || '').trim();
      if (savedName) {
        if (this.mpCallsignInput) this.mpCallsignInput.value = savedName.slice(0, 18);
        if (this.mpCallsignLiveInput) this.mpCallsignLiveInput.value = savedName.slice(0, 18);
      }
    } catch {
      // Ignore storage failures
    }

    const getCallsign = () =>
      (this.mpCallsignInput?.value || this.mpCallsignLiveInput?.value || 'Commander').trim() || 'Commander';
    let liveCallsignTimer = null;
    const commitCallsign = (raw, { normalizeInput = false, sendLive = false } = {}) => {
      const clean = (raw || '').trim().slice(0, 18) || 'Commander';
      saveCallsign(clean);
      if (this.mpCallsignInput && this.mpCallsignInput !== document.activeElement) {
        this.mpCallsignInput.value = clean;
      }
      if (this.mpCallsignLiveInput && (normalizeInput || this.mpCallsignLiveInput !== document.activeElement)) {
        this.mpCallsignLiveInput.value = clean;
      }
      if (sendLive && (this.mpState.role === 'host' || this.mpState.role === 'guest')) {
        const mySlot = this.mpState.slots[this.mpState.localTeam];
        if (!mySlot || mySlot.name !== clean) {
          this.onMultiplayerMySlotChange({ name: clean });
        }
      }
      return clean;
    };

    this.mpCallsignInput?.addEventListener('input', () => {
      const val = this.mpCallsignInput.value;
      const trimmed = val.trim().slice(0, 18);
      if (this.mpCallsignLiveInput && this.mpCallsignLiveInput !== document.activeElement) {
        this.mpCallsignLiveInput.value = val;
      }
      if (trimmed) saveCallsign(trimmed);
    });
    this.mpCallsignInput?.addEventListener('change', () => {
      const clean = commitCallsign(this.mpCallsignInput.value, { normalizeInput: true });
      this.mpCallsignInput.value = clean;
    });

    this.mpCallsignLiveInput?.addEventListener('input', () => {
      const val = this.mpCallsignLiveInput.value;
      clearTimeout(liveCallsignTimer);
      liveCallsignTimer = setTimeout(() => {
        if (val.trim()) commitCallsign(val, { normalizeInput: false, sendLive: true });
      }, 220);
    });
    this.mpCallsignLiveInput?.addEventListener('change', () => {
      clearTimeout(liveCallsignTimer);
      commitCallsign(this.mpCallsignLiveInput.value, { normalizeInput: true, sendLive: true });
    });
    this.mpCallsignLiveInput?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        clearTimeout(liveCallsignTimer);
        commitCallsign(this.mpCallsignLiveInput.value, { normalizeInput: true, sendLive: true });
        this.mpCallsignLiveInput.blur();
      }
    });
    const flashCopied = (btn, origText) => {
      if (!btn) return;
      const prev = origText || btn.textContent;
      btn.textContent = 'COPIED ✓';
      clearTimeout(btn._copyTimer);
      btn._copyTimer = setTimeout(() => {
        btn.textContent = prev;
      }, 1200);
    };
    const copyText = (text, btn, origText) => {
      if (!text) return;
      if (navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(text).catch(() => {});
      }
      flashCopied(btn, origText);
    };

    this.btnMpQuickMatch?.addEventListener('click', async () => {
      if (this.btnMpQuickMatch.disabled) return;
      this.onUiClick();
      const desiredPlayers = Number(this.mpQmSize?.value) || 0;
      const lobbyCfg = this._buildQuickMatchLobbyConfig(desiredPlayers);
      const prevLabel = this.btnMpQuickMatch.textContent;
      this.btnMpQuickMatch.disabled = true;
      this.btnMpQuickMatch.textContent = 'Searching…';
      try {
        await this.onQuickMatch(getCallsign(), desiredPlayers, lobbyCfg);
      } finally {
        this.btnMpQuickMatch.disabled = false;
        this.btnMpQuickMatch.textContent = prevLabel;
      }
    });

    this.btnMpRefreshLobbies?.addEventListener('click', () => {
      this.onUiClick();
      this.onRefreshOpenLobbies();
    });

    this.btnMpPublicToggle?.addEventListener('click', () => {
      this.onUiClick();
      this.onTogglePublicLobby();
    });

    this.btnMpHost?.addEventListener('click', () => {
      this.onUiClick();
      this.onHostMultiplayer(getCallsign(), this._buildMpLobbyConfig());
    });

    this.btnMpJoin?.addEventListener('click', () => {
      const rawCode = (this.mpRoomInput?.value || '').trim().toUpperCase();
      if (!rawCode) {
        this.mpRoomInput?.focus();
        return;
      }
      this.onUiClick();
      this.onJoinMultiplayer(rawCode, getCallsign());
    });

    this.mpRoomInput?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        this.btnMpJoin?.click();
      }
    });

    this.btnMpLeave?.addEventListener('click', () => {
      this.onUiClick();
      this.onLeaveMultiplayer();
    });

    const toggleSdp = () => {
      if (!this.mpSdpDrawer) return;
      const nextHidden = !this.mpSdpDrawer.hidden;
      this.mpSdpDrawer.hidden = nextHidden;
      const expanded = String(!nextHidden);
      this.btnMpSdpToggle?.setAttribute('aria-expanded', expanded);
      this.btnMpSdpToggleLive?.setAttribute('aria-expanded', expanded);
      this.onUiClick();
    };
    this.btnMpSdpToggle?.addEventListener('click', toggleSdp);
    this.btnMpSdpToggleLive?.addEventListener('click', toggleSdp);

    this.mpRoomCodeBadge?.addEventListener('click', () => {
      if (!this.mpState.roomCode) return;
      this.onUiClick();
      copyText(this.mpState.roomCode, this.btnMpCopyCode, 'COPY CODE');
    });
    this.btnMpCopyCode?.addEventListener('click', () => {
      if (!this.mpState.roomCode) return;
      this.onUiClick();
      copyText(this.mpState.roomCode, this.btnMpCopyCode, 'COPY CODE');
    });
    this.btnMpCopyLink?.addEventListener('click', () => {
      if (!this.mpState.roomCode) return;
      const url = `${window.location.origin}${window.location.pathname}?room=${encodeURIComponent(this.mpState.roomCode)}`;
      this.onUiClick();
      copyText(url, this.btnMpCopyLink, 'COPY INVITE LINK');
    });

    this.btnMpManualOffer?.addEventListener('click', () => {
      this.onUiClick();
      this.onManualCreateOffer(getCallsign());
    });
    this.btnMpManualAccept?.addEventListener('click', () => {
      const tok = (this.mpManualOfferIn?.value || '').trim();
      if (!tok) return;
      this.onUiClick();
      this.onManualAcceptOffer(tok, getCallsign());
    });
    this.btnMpManualComplete?.addEventListener('click', () => {
      const tok = (this.mpManualAnswerIn?.value || '').trim();
      if (!tok) return;
      this.onUiClick();
      this.onManualCompleteAnswer(tok);
    });

    const sendChat = () => {
      const text = (this.mpChatInput?.value || '').trim();
      if (!text) return;
      this.mpChatInput.value = '';
      this.onMultiplayerChat(text, 'all');
    };
    this.btnMpChatSend?.addEventListener('click', sendChat);
    this.btnMpChatTranslate?.addEventListener('click', () => {
      this._chatShowTranslated = !this._chatShowTranslated;
      this.btnMpChatTranslate.textContent = this._chatShowTranslated ? 'Translated' : 'Original';
      this.btnMpChatTranslate.setAttribute('aria-pressed', String(this._chatShowTranslated));
      this._refreshChatLines();
      this.onToggleChatTranslation(this._chatShowTranslated);
      this.onUiClick();
    });
    this.mpChatInput?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        sendChat();
      }
    });

    this.btnMpLaunch?.addEventListener('click', () => {
      this.onUiClick();
      this.onMultiplayerLaunch(this.getSkirmishOptions());
    });

    this.btnMpReady?.addEventListener('click', () => {
      const mySlot = this.mpState.slots[this.mpState.localTeam];
      const nextReady = !mySlot?.ready;
      this.onUiClick();
      this.onMultiplayerMySlotChange({ ready: nextReady });
    });
  }

  _buildMpLobbyConfig() {
    const isProc = Boolean(this.lobbyState.procedural.enabled || this.lobbyState.mapId === 'procedural');
    const playerCount = this._getActivePlayerCount();
    const seed = parseSeedValue(this.lobbyState.procedural.seedText ?? this.lobbyState.procedural.seed);
    return {
      mapId: isProc ? 'procedural' : this.lobbyState.mapId || 'rustbasin',
      procedural: {
        enabled: isProc,
        players: playerCount,
        theme: this.lobbyState.procedural.theme || 'megacity',
        resources: this.lobbyState.procedural.resources || 'standard',
        urbanDensity: this.lobbyState.procedural.urbanDensity || 'standard',
        waterLevel: this.lobbyState.procedural.waterLevel || 'rivers',
        seed,
      },
      startingCredits: this.lobbyState.startingCredits || 1500,
      mutators: { ...EXPANSION_MUTATOR_DEFAULTS, ...(this.lobbyState.mutators || {}) },
      playerCount,
    };
  }

  _buildQuickMatchLobbyConfig(desiredPlayers = 0) {
    const base = this._buildMpLobbyConfig();
    const targetCount = [2, 3, 4, 6].includes(Number(desiredPlayers)) ? Number(desiredPlayers) : base.playerCount;
    const isProc = Boolean(base.procedural?.enabled || base.mapId === 'procedural');
    let mapId = base.mapId;
    if (isProc) {
      base.procedural.players = targetCount;
    } else if (MAPS[mapId]?.players !== targetCount) {
      const matching = MAP_CATALOG.find((m) => m.players === targetCount);
      if (matching) {
        mapId = matching.id;
      }
    }
    const slots = Array.from({ length: targetCount }, (_, i) => ({
      slotIndex: i,
      type: i === 0 ? 'human' : 'open',
      faction: this.lobbyState.slots[i]?.faction || DEFAULT_SLOT_FACTIONS[i % DEFAULT_SLOT_FACTIONS.length],
      allianceTeam: i + 1,
      aiDifficulty: this.lobbyState.slots[i]?.difficulty || 'normal',
      colorIndex: i,
    }));
    return {
      ...base,
      mapId,
      playerCount: targetCount,
      slots,
    };
  }

  _syncOpenLobbiesPolling() {
    const shouldPoll = Boolean(
      this.skirmishDialog?.open && this._lobbyMode === 'multiplayer' && (this.mpState.role || 'offline') === 'offline'
    );
    if (!shouldPoll) {
      this._stopOpenLobbiesPolling();
      return;
    }
    if (!this._openLobbiesTimer) {
      this.onRefreshOpenLobbies();
      this._openLobbiesTimer = setInterval(() => {
        if (
          this.skirmishDialog?.open &&
          this._lobbyMode === 'multiplayer' &&
          (this.mpState.role || 'offline') === 'offline'
        ) {
          this.onRefreshOpenLobbies();
        } else {
          this._stopOpenLobbiesPolling();
        }
      }, 6000);
    }
  }

  _stopOpenLobbiesPolling() {
    if (this._openLobbiesTimer) {
      clearInterval(this._openLobbiesTimer);
      this._openLobbiesTimer = null;
    }
  }

  renderOpenLobbies(rooms = [], { loading = false, error = null, unavailable = false } = {}) {
    if (!this.mpOpenLobbiesList) return;
    const list = Array.isArray(rooms) ? rooms : [];
    if (this.mpOpenLobbiesCount) {
      this.mpOpenLobbiesCount.textContent = String(list.length);
    }
    this.mpOpenLobbiesList.textContent = '';

    if (loading) {
      const msg = document.createElement('span');
      msg.className = 'mp-open-empty';
      msg.textContent = 'Checking open lobbies…';
      this.mpOpenLobbiesList.appendChild(msg);
      return;
    }

    if (unavailable || error) {
      const msg = document.createElement('span');
      msg.className = 'mp-open-empty';
      msg.textContent = 'Public matchmaking offline — use Host Private / Room Code';
      this.mpOpenLobbiesList.appendChild(msg);
      return;
    }

    if (list.length === 0) {
      const msg = document.createElement('span');
      msg.className = 'mp-open-empty';
      msg.textContent = 'No open lobbies yet — click Quick Match to host one';
      this.mpOpenLobbiesList.appendChild(msg);
      return;
    }

    const getCallsign = () =>
      (this.mpCallsignInput?.value || this.mpCallsignLiveInput?.value || 'Commander').trim() || 'Commander';
    for (const room of list) {
      const chip = document.createElement('div');
      chip.className = 'mp-lobby-chip';

      const hostEl = document.createElement('span');
      hostEl.className = 'mp-lobby-chip-host';
      hostEl.textContent = room.hostName || 'Commander';

      const mapEl = document.createElement('span');
      mapEl.className = 'mp-lobby-chip-map';
      mapEl.textContent = MAPS[room.mapId]?.name || room.mapName || 'Skirmish';

      const slotsEl = document.createElement('span');
      slotsEl.className = 'mp-lobby-chip-slots';
      slotsEl.textContent = `${room.players || 1}/${room.maxPlayers || 2}`;

      const joinBtn = document.createElement('button');
      joinBtn.type = 'button';
      joinBtn.className = 'comic-btn mp-lobby-chip-join';
      joinBtn.textContent = 'Join';
      joinBtn.addEventListener('click', () => {
        this.onUiClick();
        this.onJoinMultiplayer(room.code, getCallsign());
      });

      chip.append(hostEl, mapEl, slotsEl, joinBtn);
      this.mpOpenLobbiesList.appendChild(chip);
    }
  }

  _notifyMpHostConfig() {
    if (this._lobbyMode === 'multiplayer' && this.mpState.role === 'host') {
      this.onMultiplayerLobbyConfigChange(this._buildMpLobbyConfig());
    }
  }

  setLobbyMode(mode = 'solo') {
    this._lobbyMode = mode === 'multiplayer' ? 'multiplayer' : 'solo';
    this._renderMultiplayerChrome();
    this._renderRoster();
    this._renderSummaryPill();
    this._syncOpenLobbiesPolling();
  }

  openMultiplayerJoin(code = '') {
    this.setLobbyMode('multiplayer');
    if (this.mpRoomInput && code) {
      this.mpRoomInput.value = String(code).trim().toUpperCase();
    }
    this.openSkirmish({ isPauseMenu: false, currentlyPaused: true, settings: this._lastSettings });
    if (code) {
      this.btnMpJoin?.focus();
    } else {
      this.mpRoomInput?.focus();
    }
  }

  setManualOfferToken(tok) {
    if (this.mpSdpDrawer) this.mpSdpDrawer.hidden = false;
    if (this.mpManualOfferOut) {
      this.mpManualOfferOut.value = String(tok || '');
      this.mpManualOfferOut.focus();
      this.mpManualOfferOut.select?.();
    }
  }

  setManualAnswerToken(tok) {
    if (this.mpSdpDrawer) this.mpSdpDrawer.hidden = false;
    if (this.mpManualAnswerOut) {
      this.mpManualAnswerOut.value = String(tok || '');
      this.mpManualAnswerOut.focus();
      this.mpManualAnswerOut.select?.();
    }
  }

  _renderChatLineContent(line) {
    if (!line || line.classList.contains('is-system')) return;
    const senderName = line.dataset.senderName || 'Commander';
    const orig = line.dataset.originalText || '';
    const trans = line.dataset.translatedText || '';
    const lang = line.dataset.sourceLang || '';
    const showTrans = Boolean(this._chatShowTranslated && trans && trans !== orig);
    line.replaceChildren();
    const sender = document.createElement('span');
    sender.className = 'mp-chat-sender';
    sender.textContent = `${senderName}:`;
    const body = document.createElement('span');
    body.textContent = showTrans ? `${trans} [${lang ? lang.toUpperCase() : 'AI'}→EN]` : orig;
    line.append(sender, body);
  }

  _refreshChatLines() {
    if (!this.mpChatLog) return;
    for (const line of this.mpChatLog.children) {
      this._renderChatLineContent(line);
    }
  }

  appendMultiplayerChat(msg) {
    if (!this.mpChatLog || !msg) return;
    const line = document.createElement('div');
    const isSystem = msg.scope === 'system' || !msg.senderName;
    line.className = `mp-chat-line${isSystem ? ' is-system' : ''}`;
    if (isSystem) {
      line.textContent = `[SYS] ${msg.text || ''}`;
    } else {
      line.dataset.senderName = String(msg.senderName || 'Commander');
      line.dataset.originalText = String(msg.originalText ?? msg.text ?? '');
      line.dataset.translatedText = String(msg.translatedText ?? '');
      line.dataset.sourceLang = String(msg.sourceLang ?? '');
      this._renderChatLineContent(line);
    }
    this.mpChatLog.appendChild(line);
    while (this.mpChatLog.children.length > 80) {
      this.mpChatLog.firstElementChild?.remove();
    }
    this.mpChatLog.scrollTop = this.mpChatLog.scrollHeight;
    return line;
  }

  updateMultiplayerChatTranslation(line, { translated, sourceLang } = {}) {
    if (!line || !translated) return;
    line.dataset.translatedText = String(translated);
    if (sourceLang) line.dataset.sourceLang = String(sourceLang);
    this._renderChatLineContent(line);
  }

  syncMultiplayerState(state = {}) {
    if (!state || typeof state !== 'object') return;
    const lobby = state.lobbyState && typeof state.lobbyState === 'object' ? state.lobbyState : state;

    if (state.role) this.mpState.role = state.role;
    if (state.roomCode !== undefined || lobby.roomCode !== undefined) {
      this.mpState.roomCode = String(state.roomCode ?? lobby.roomCode ?? '');
    }
    if (state.localTeam !== undefined) this.mpState.localTeam = Number(state.localTeam);
    if (state.localPeerId !== undefined) this.mpState.localPeerId = state.localPeerId;
    if (state.status !== undefined) this.mpState.status = String(state.status);
    if (state.rttMs !== undefined) this.mpState.rttMs = Math.round(Number(state.rttMs) || 0);
    if (state.peerCount !== undefined) this.mpState.peerCount = Number(state.peerCount) || 0;
    if (state.publicMode !== undefined) this.mpState.publicMode = Boolean(state.publicMode);
    if (state.publicListed !== undefined) this.mpState.publicListed = Boolean(state.publicListed);
    if (state.snapNegotiated !== undefined) this.mpState.snapNegotiated = Boolean(state.snapNegotiated);
    if (state.dataChannelOpenMs !== undefined) {
      this.mpState.dataChannelOpenMs =
        typeof state.dataChannelOpenMs === 'number' && Number.isFinite(state.dataChannelOpenMs)
          ? Math.round(state.dataChannelOpenMs)
          : null;
    }
    if (state.connectionPhase !== undefined) this.mpState.connectionPhase = String(state.connectionPhase);
    if (Array.isArray(lobby.slots)) {
      this.mpState.slots = lobby.slots.map((s, idx) => ({
        slotIndex: s.slotIndex ?? idx,
        type: s.type || (idx === 0 ? 'human' : 'ai'),
        peerId: s.peerId || null,
        name:
          s.name ||
          (s.type === 'human'
            ? `Player ${idx + 1}`
            : s.type === 'open'
              ? 'Open Slot'
              : s.type === 'closed'
                ? 'Closed'
                : `AI Commander ${idx + 1}`),
        faction: s.faction || DEFAULT_SLOT_FACTIONS[idx % 6],
        allianceTeam: Number(s.allianceTeam) || idx + 1,
        aiDifficulty: s.aiDifficulty || s.difficulty || 'normal',
        ready: Boolean(s.ready),
        colorIndex: s.colorIndex ?? idx,
      }));
    }

    // If entering host/guest role, ensure multiplayer tab is active
    if (this.mpState.role === 'host' || this.mpState.role === 'guest') {
      this._lobbyMode = 'multiplayer';
    }

    // Sync map, procedural, and credits from authoritative lobby state
    if (lobby.mapId) {
      if (lobby.mapId === 'procedural' || lobby.procedural?.enabled) {
        this.lobbyState.mapId = 'procedural';
        this.lobbyState.category = 'procedural';
        this.lobbyState.procedural.enabled = true;
      } else if (MAPS[lobby.mapId]) {
        this.lobbyState.mapId = lobby.mapId;
        this.lobbyState.category = String(MAPS[lobby.mapId].players || 2);
        this.lobbyState.procedural.enabled = false;
      }
    }
    if (lobby.procedural && typeof lobby.procedural === 'object') {
      const p = lobby.procedural;
      if (p.players && [2, 3, 4, 6].includes(Number(p.players))) this.lobbyState.procedural.players = Number(p.players);
      if (p.theme) this.lobbyState.procedural.theme = p.theme;
      if (p.resources) this.lobbyState.procedural.resources = p.resources;
      if (p.urbanDensity) this.lobbyState.procedural.urbanDensity = p.urbanDensity;
      if (p.waterLevel) this.lobbyState.procedural.waterLevel = p.waterLevel;
      if (p.seed != null) {
        this.lobbyState.procedural.seed = parseSeedValue(p.seed);
        this.lobbyState.procedural.seedText = String(p.seed);
      }
    }
    if (lobby.startingCredits && Number.isFinite(Number(lobby.startingCredits))) {
      this.lobbyState.startingCredits = Number(lobby.startingCredits);
    }
    if (lobby.mutators && typeof lobby.mutators === 'object') {
      this.lobbyState.mutators = { ...EXPANSION_MUTATOR_DEFAULTS, ...lobby.mutators };
    }

    this._renderLobbyAll();
    this._syncOpenLobbiesPolling();
  }

  _renderMultiplayerChrome() {
    const isMp = this._lobbyMode === 'multiplayer';
    const role = this.mpState.role || 'offline';
    const isOnline = isMp && (role === 'host' || role === 'guest');
    const isHost = isMp && role === 'host';
    const isGuest = isMp && role === 'guest';

    // Mode tab toggle states
    if (this.lobbyModeToggle) {
      for (const btn of this.lobbyModeToggle.querySelectorAll('[data-mode]')) {
        const selected = btn.dataset.mode === this._lobbyMode;
        btn.setAttribute('aria-selected', String(selected));
        btn.tabIndex = selected ? 0 : -1;
      }
    }

    // Autosave banner only in solo mode so 1280x720 height stays crisp
    if (this.autosaveBanner) {
      this.autosaveBanner.hidden = isMp || !this._autosaveSummary;
    }

    // Multiplayer bar & offline/live sub-rows
    if (this.mpBar) this.mpBar.hidden = !isMp;
    if (this.mpOfflineCard) this.mpOfflineCard.hidden = isOnline;
    if (this.mpOpenLobbies) this.mpOpenLobbies.hidden = !isMp || isOnline;
    if (this.mpLiveBar) this.mpLiveBar.hidden = !isOnline;
    if (!isOnline && this.mpSnapBadge) this.mpSnapBadge.hidden = true;
    if (this.btnMpPublicToggle) {
      this.btnMpPublicToggle.hidden = !isHost;
      if (isHost) {
        const isPub = Boolean(this.mpState.publicMode);
        const isListed = Boolean(this.mpState.publicListed);
        this.btnMpPublicToggle.classList.toggle('is-public', isPub);
        this.btnMpPublicToggle.textContent = isPub ? (isListed ? 'PUBLIC · LISTED' : 'PUBLIC · FULL') : 'PRIVATE';
      }
    }

    if (isOnline) {
      const code = this.mpState.roomCode || 'MALF-XXXX';
      if (this.mpRoomCodeBadge) this.mpRoomCodeBadge.textContent = code;
      const slots = this.mpState.slots.length
        ? this.mpState.slots
        : this.lobbyState.slots.slice(0, this._getActivePlayerCount());
      const humanCount =
        slots.filter((s) => s.type === 'human').length || Math.max(1, (this.mpState.peerCount || 0) + 1);
      const maxSlots = slots.length || this._getActivePlayerCount();
      const pingPart = this.mpState.rttMs > 0 ? ` · ${this.mpState.rttMs}ms` : '';
      if (this.mpStatusPill) {
        this.mpStatusPill.textContent = isHost
          ? `HOSTING · ${humanCount}/${maxSlots}${pingPart}`
          : `JOINED · ${humanCount}/${maxSlots}${pingPart}`;
      }
      if (this.mpSnapBadge) {
        const snapLabel = this.mpState.snapNegotiated ? 'SNAP: ON' : 'SNAP: OFF';
        const dcPart = this.mpState.dataChannelOpenMs != null ? ` · DC ${this.mpState.dataChannelOpenMs}ms` : '';
        this.mpSnapBadge.textContent = `${snapLabel}${dcPart}`;
        this.mpSnapBadge.hidden = false;
      }
      if (this.mpCallsignLiveInput && document.activeElement !== this.mpCallsignLiveInput) {
        const mySlot = this.mpState.slots[this.mpState.localTeam];
        const fallback = (this.mpCallsignInput?.value || 'Commander').trim() || 'Commander';
        const nextVal = mySlot?.name || fallback;
        if (this.mpCallsignLiveInput.value !== nextVal) {
          this.mpCallsignLiveInput.value = nextVal;
        }
      }
    }

    // Guest read-only styling on map & match option panels
    this.lobbyTheaterPanel?.classList.toggle('is-readonly', isGuest);
    this.lobbyOptionsPanel?.classList.toggle('is-readonly', isGuest);

    // Swap Faction Brief <-> Live Lobby Chat when online in Multiplayer
    if (this.lobbyFactionBrief) this.lobbyFactionBrief.hidden = isOnline;
    if (this.mpChatPanel) this.mpChatPanel.hidden = !isOnline;

    // Action footer buttons
    if (this.btnDeploySkirmish) this.btnDeploySkirmish.hidden = isMp;
    if (this.mpOfflineHint) this.mpOfflineHint.hidden = !(isMp && !isOnline);
    if (this.btnMpLaunch) this.btnMpLaunch.hidden = !isHost;
    if (this.btnMpReady) {
      this.btnMpReady.hidden = !isGuest;
      if (isGuest) {
        const mySlot = this.mpState.slots[this.mpState.localTeam];
        const ready = Boolean(mySlot?.ready);
        this.btnMpReady.textContent = ready ? '✓ READY (UNREADY)' : 'READY UP';
        this.btnMpReady.classList.toggle('active', ready);
        this.btnMpReady.setAttribute('aria-pressed', String(ready));
      }
    }
    if (this.mpGuestWaitLabel) this.mpGuestWaitLabel.hidden = !isGuest;
  }

  _selectMapCategory(cat) {
    const prevCount = this._getActivePlayerCount();
    this.lobbyState.category = String(cat);
    if (cat === 'procedural') {
      this.lobbyState.procedural.enabled = true;
      this.lobbyState.mapId = 'procedural';
    } else {
      const targetPlayers = Number(cat) || 2;
      this.lobbyState.procedural.enabled = false;
      const mapsForCount = MAP_CATALOG.filter((m) => m.players === targetPlayers);
      const currentValid = mapsForCount.some((m) => m.id === this.lobbyState.mapId);
      if (!currentValid && mapsForCount.length > 0) {
        this.lobbyState.mapId = mapsForCount[0].id;
      }
    }
    const nextCount = this._getActivePlayerCount();
    if (nextCount !== prevCount) {
      this._resetTeamsToFFA(nextCount);
    }
    this._renderLobbyAll();
    this._notifyMpHostConfig();
  }

  _resetTeamsToFFA(count) {
    for (let i = 0; i < Math.min(count, this.lobbyState.slots.length); i++) {
      this.lobbyState.slots[i].allianceTeam = i + 1;
    }
  }

  _applyTeamPreset(preset, count) {
    const slots = this.lobbyState.slots;
    if (preset === 'ffa') {
      this._resetTeamsToFFA(count);
    } else if (preset === '2v1' && count === 3) {
      slots[0].allianceTeam = 1;
      slots[1].allianceTeam = 1;
      slots[2].allianceTeam = 2;
    } else if (preset === '2v2' && count === 4) {
      slots[0].allianceTeam = 1;
      slots[1].allianceTeam = 1;
      slots[2].allianceTeam = 2;
      slots[3].allianceTeam = 2;
    } else if (preset === '3v3' && count === 6) {
      for (let i = 0; i < 6; i++) slots[i].allianceTeam = i < 3 ? 1 : 2;
    } else if (preset === '2v2v2' && count === 6) {
      for (let i = 0; i < 6; i++) slots[i].allianceTeam = Math.floor(i / 2) + 1;
    }
  }

  _selectLeftTab(tabName = 'setup') {
    const active = tabName === 'mutators' ? 'mutators' : 'setup';
    if (this.lobbyLeftTabs) {
      for (const tab of this.lobbyLeftTabs.querySelectorAll('[role="tab"]')) {
        const sel = tab.dataset.leftTab === active;
        tab.setAttribute('aria-selected', String(sel));
        tab.tabIndex = sel ? 0 : -1;
      }
    }
    if (this.lobbySetupPane) this.lobbySetupPane.hidden = active !== 'setup';
    if (this.lobbyMutatorsPane) this.lobbyMutatorsPane.hidden = active !== 'mutators';
  }

  _renderLobbyAll() {
    this._renderMultiplayerChrome();
    this._renderMapTabs();
    this._renderMapCards();
    this._renderProceduralControls();
    this._renderRoster();
    this._renderFactionBrief();
    this._renderCreditsGroup();
    if (this.lobbyMutatorsHost) {
      this._mutatorHud?.syncMutators?.(this.lobbyMutatorsHost, this.lobbyState.mutators);
    }
    this._renderMapPreview();
    this._renderSummaryPill();
  }

  _renderMapTabs() {
    if (!this.lobbyMapTabs) return;
    const cat = this.lobbyState.category;
    let activeTabId = 'tab-map-2p';
    for (const tab of this.lobbyMapTabs.querySelectorAll('[role="tab"]')) {
      const selected = tab.dataset.category === cat;
      tab.setAttribute('aria-selected', String(selected));
      tab.tabIndex = selected ? 0 : -1;
      if (selected) activeTabId = tab.id;
    }
    const isProc = cat === 'procedural';
    if (this.lobbyPrebuiltPanel) {
      this.lobbyPrebuiltPanel.hidden = isProc;
      if (!isProc) this.lobbyPrebuiltPanel.setAttribute('aria-labelledby', activeTabId);
    }
    if (this.lobbyProceduralPanel) {
      this.lobbyProceduralPanel.hidden = !isProc;
    }
  }

  _renderMapCards() {
    if (!this.lobbyMapCards || this.lobbyState.category === 'procedural') return;
    const targetPlayers = Number(this.lobbyState.category) || 2;
    const maps = MAP_CATALOG.filter((m) => m.players === targetPlayers);
    this.lobbyMapCards.replaceChildren();

    for (const m of maps) {
      const selected = m.id === this.lobbyState.mapId;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `lobby-map-card${selected ? ' selected' : ''}`;
      btn.dataset.mapId = m.id;
      btn.setAttribute('aria-pressed', String(selected));

      const themeLabel = THEME_LABELS[m.theme] || m.theme;
      btn.innerHTML = `
        <div class="lobby-map-card-top">
          <strong class="lobby-map-card-name">${m.name}</strong>
          <div class="lobby-map-card-badges">
            <span class="lobby-map-theme-chip theme-${m.theme}">${themeLabel}</span>
          </div>
        </div>
      `;
      btn.addEventListener('click', () => {
        this.lobbyState.mapId = m.id;
        this.lobbyState.procedural.enabled = false;
        this._renderMapCards();
        this._renderMapPreview();
        this._renderSummaryPill();
        this._notifyMpHostConfig();
        this.onUiClick();
      });
      this.lobbyMapCards.appendChild(btn);
    }
  }

  _renderProceduralControls() {
    const proc = this.lobbyState.procedural;
    if (this.procPlayersGroup) {
      for (const btn of this.procPlayersGroup.querySelectorAll('[data-players]')) {
        const active = Number(btn.dataset.players) === proc.players;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-pressed', String(active));
      }
    }
    if (this.procTheme) this.procTheme.value = proc.theme;
    if (this.procResources) this.procResources.value = proc.resources;
    if (this.procUrban) this.procUrban.value = proc.urbanDensity;
    if (this.procWater) this.procWater.value = proc.waterLevel;
    if (this.procSeed && document.activeElement !== this.procSeed) {
      this.procSeed.value = proc.seedText ?? String(proc.seed);
    }
  }

  _renderCreditsGroup() {
    if (!this.lobbyCreditsGroup) return;
    for (const btn of this.lobbyCreditsGroup.querySelectorAll('[data-credits]')) {
      const active = Number(btn.dataset.credits) === this.lobbyState.startingCredits;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    }
  }

  _renderTeamPresets(count, activeSlots) {
    if (!this.lobbyTeamPresets) return;
    this.lobbyTeamPresets.replaceChildren();
    const presets =
      count === 2
        ? []
        : count === 3
          ? [
              { id: 'ffa', label: 'FFA' },
              { id: '2v1', label: '2v1' },
            ]
          : count === 4
            ? [
                { id: 'ffa', label: 'FFA' },
                { id: '2v2', label: '2v2' },
              ]
            : [
                { id: 'ffa', label: 'FFA' },
                { id: '3v3', label: '3v3' },
                { id: '2v2v2', label: '2v2v2' },
              ];

    const modeLabel = this._getAllianceModeLabel(activeSlots);
    for (const p of presets) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'comic-btn lobby-preset-btn';
      btn.dataset.preset = p.id;
      const isMatch = (p.id === 'ffa' && modeLabel.includes('FFA')) || modeLabel === p.label;
      btn.classList.toggle('active', isMatch);
      btn.setAttribute('aria-pressed', String(isMatch));
      btn.textContent = p.label;
      this.lobbyTeamPresets.appendChild(btn);
    }
  }

  _renderRoster() {
    if (!this.lobbyRosterList) return;
    if (
      this._lobbyMode === 'multiplayer' &&
      (this.mpState.role === 'host' || this.mpState.role === 'guest') &&
      this.mpState.slots.length > 0
    ) {
      this._renderMultiplayerRoster();
      return;
    }
    const count = this._getActivePlayerCount();
    const activeSlots = this.lobbyState.slots.slice(0, count);

    if (this.lobbyRosterCount) {
      this.lobbyRosterCount.textContent = `${count} slots · ${this._getAllianceModeLabel(activeSlots)}`;
    }
    this._renderTeamPresets(count, activeSlots);

    this.lobbyRosterList.replaceChildren();
    this.lobbyRosterList.dataset.count = String(count);

    for (let i = 0; i < count; i++) {
      const slot = activeSlots[i];
      const tc = getTeamColor(slot.colorIndex);
      const row = document.createElement('div');
      row.className = `lobby-slot-row${slot.isHuman ? ' is-human' : ''}`;
      row.dataset.slotIndex = String(i);

      // Column 1: Slot identity + Team color swatch
      const idCell = document.createElement('div');
      idCell.className = 'lobby-slot-identity';
      idCell.innerHTML = `
        <span class="lobby-slot-swatch" style="--slot-color:${tc.primaryHex};--slot-glow:${tc.glowHex}" title="${tc.name}">
          <span>${i + 1}</span>
        </span>
        <div class="lobby-slot-labels">
          <span class="lobby-slot-title">${slot.isHuman ? 'You (Commander)' : `AI Commander ${i + 1}`}</span>
          <span class="lobby-slot-sub">${slot.isHuman ? 'Local Player' : tc.name}</span>
        </div>
      `;

      // Column 2: Faction selector
      const factionSel = document.createElement('select');
      factionSel.className = 'lobby-select lobby-slot-faction';
      factionSel.name = `slotFaction_${i}`;
      factionSel.setAttribute('aria-label', slot.isHuman ? 'Your Faction' : `AI ${i + 1} Faction`);
      const factionOpts = [
        { value: 'ironbloom', label: 'Ironbloom Syndicate' },
        { value: 'glassbone', label: 'Glassbone Collective' },
        { value: 'chitin', label: 'Chitin Covenant' },
        { value: 'aurelia', label: 'Aurelia Directorate' },
        { value: 'rustborn', label: 'Rustborn Nomads' },
        { value: 'random', label: 'Random Faction' },
      ];
      for (const fo of factionOpts) {
        const opt = document.createElement('option');
        opt.value = fo.value;
        opt.textContent = fo.label;
        if (slot.faction === fo.value) opt.selected = true;
        factionSel.appendChild(opt);
      }
      factionSel.addEventListener('change', () => {
        slot.faction = factionSel.value;
        if (slot.isHuman) {
          this._renderFactionBrief();
          if (slot.faction !== 'random') {
            this.onFactionPreview(slot.faction);
          }
        }
        this._renderMapPreview();
        this._renderSummaryPill();
        this.onUiClick();
      });

      // Column 3: Difficulty (Human badge for Slot 1, select for AI)
      let diffCell;
      if (slot.isHuman) {
        diffCell = document.createElement('div');
        diffCell.className = 'lobby-human-pill';
        diffCell.textContent = 'HUMAN';
      } else {
        diffCell = document.createElement('select');
        diffCell.className = 'lobby-select lobby-slot-diff';
        diffCell.name = `slotDifficulty_${i}`;
        diffCell.setAttribute('aria-label', `AI ${i + 1} Difficulty`);
        for (const dId of AI_DIFFICULTY_ORDER) {
          const d = AI_DIFFICULTIES[dId];
          const opt = document.createElement('option');
          opt.value = d.id;
          opt.textContent = d.label;
          if (slot.difficulty === d.id) opt.selected = true;
          diffCell.appendChild(opt);
        }
        diffCell.addEventListener('change', () => {
          slot.difficulty = diffCell.value;
          this.onUiClick();
        });
      }

      // Column 4: Alliance Team selector (Team 1..6)
      const teamSel = document.createElement('select');
      teamSel.className = 'lobby-select lobby-slot-team';
      teamSel.name = `slotTeam_${i}`;
      teamSel.setAttribute('aria-label', `Slot ${i + 1} Alliance Team`);
      for (let t = 1; t <= 6; t++) {
        const opt = document.createElement('option');
        opt.value = String(t);
        opt.textContent = `Team ${t}`;
        if (slot.allianceTeam === t) opt.selected = true;
        teamSel.appendChild(opt);
      }
      teamSel.addEventListener('change', () => {
        slot.allianceTeam = Number(teamSel.value) || i + 1;
        this._renderTeamPresets(count, this.lobbyState.slots.slice(0, count));
        if (this.lobbyRosterCount) {
          this.lobbyRosterCount.textContent = `${count} SLOTS · ${this._getAllianceModeLabel(this.lobbyState.slots.slice(0, count))}`;
        }
        this._renderMapPreview();
        this._renderSummaryPill();
        this.onUiClick();
      });

      row.append(idCell, factionSel, diffCell, teamSel);
      this.lobbyRosterList.appendChild(row);
    }
  }

  _renderMultiplayerRoster() {
    const slots = this.mpState.slots;
    const count = slots.length;
    const isHost = this.mpState.role === 'host';
    const localTeam = this.mpState.localTeam;

    if (this.lobbyRosterCount) {
      this.lobbyRosterCount.textContent = `${count} SLOTS · ${this._getAllianceModeLabel(slots)}`;
    }
    if (isHost) {
      this._renderTeamPresets(count, slots);
    } else if (this.lobbyTeamPresets) {
      this.lobbyTeamPresets.replaceChildren();
    }

    this.lobbyRosterList.replaceChildren();
    this.lobbyRosterList.dataset.count = String(count);

    const factionOpts = [
      { value: 'ironbloom', label: 'Ironbloom Syndicate' },
      { value: 'glassbone', label: 'Glassbone Collective' },
      { value: 'chitin', label: 'Chitin Covenant' },
      { value: 'aurelia', label: 'Aurelia Directorate' },
      { value: 'rustborn', label: 'Rustborn Nomads' },
      { value: 'random', label: 'Random Faction' },
    ];
    const factionLabel = (v) => factionOpts.find((o) => o.value === v)?.label || 'Random';

    for (let i = 0; i < count; i++) {
      const slot = slots[i];
      const tc = getTeamColor(slot.colorIndex ?? i);
      const isMe = i === localTeam;
      const isHumanPeer = slot.type === 'human';
      const isAI = slot.type === 'ai';
      const row = document.createElement('div');
      row.className = `lobby-slot-row${isMe ? ' is-human' : ''}`;
      row.dataset.slotIndex = String(i);

      // Column 1: Slot identity + Peer name / Ready state
      const idCell = document.createElement('div');
      idCell.className = 'lobby-slot-identity';
      const titleText = isHumanPeer
        ? `${slot.name || `Player ${i + 1}`}${isMe ? ' (YOU)' : ''}`
        : slot.type === 'open'
          ? 'OPEN SLOT'
          : slot.type === 'closed'
            ? 'CLOSED'
            : `AI COMMANDER ${i + 1}`;
      const subText = isHumanPeer
        ? i === 0
          ? 'ROOM HOST'
          : slot.ready
            ? '✓ READY'
            : 'CONNECTED'
        : slot.type === 'open'
          ? 'AWAITING PEER'
          : slot.type === 'closed'
            ? 'DISABLED'
            : tc.name.toUpperCase();
      idCell.innerHTML = `
        <span class="lobby-slot-swatch" style="--slot-color:${tc.primaryHex};--slot-glow:${tc.glowHex}" title="${tc.name}">
          <span>${i + 1}</span>
        </span>
        <div class="lobby-slot-labels">
          <span class="lobby-slot-title">${titleText}</span>
          <span class="lobby-slot-sub">${subText}</span>
        </div>
      `;

      // Column 2: Faction selector (editable for own slot, or Host editing AI slots)
      let factionCell;
      const canEditFaction = isMe || (isHost && isAI);
      if (canEditFaction) {
        factionCell = document.createElement('select');
        factionCell.className = 'lobby-select lobby-slot-faction';
        factionCell.name = `mpFaction_${i}`;
        for (const fo of factionOpts) {
          const opt = document.createElement('option');
          opt.value = fo.value;
          opt.textContent = fo.label;
          if (slot.faction === fo.value) opt.selected = true;
          factionCell.appendChild(opt);
        }
        factionCell.addEventListener('change', () => {
          const nextFaction = factionCell.value;
          if (isMe && !isHost) {
            this.onMultiplayerMySlotChange({ faction: nextFaction });
          } else if (isHost) {
            this.onMultiplayerHostSlotChange(i, { faction: nextFaction });
          }
          if (isMe && nextFaction !== 'random') this.onFactionPreview(nextFaction);
          this.onUiClick();
        });
      } else {
        factionCell = document.createElement('div');
        factionCell.className = `mp-slot-badge${slot.type === 'open' ? ' is-open' : ''}`;
        factionCell.textContent =
          slot.type === 'open' ? 'OPEN FOR JOIN' : slot.type === 'closed' ? '—' : factionLabel(slot.faction);
      }

      // Column 3: Slot Type / AI Difficulty / Ready Toggle
      let midCell;
      if (isHost && !isHumanPeer) {
        midCell = document.createElement('select');
        midCell.className = 'lobby-select lobby-slot-diff';
        midCell.name = `mpSlotType_${i}`;
        const opts = [
          { value: 'open', label: 'Open Slot' },
          { value: 'ai:easy', label: 'AI · Easy' },
          { value: 'ai:normal', label: 'AI · Normal' },
          { value: 'ai:hard', label: 'AI · Hard' },
          { value: 'ai:brutal', label: 'AI · Brutal' },
          { value: 'ai:unfair', label: 'AI · Insane (Unfair 1.4×)' },
          { value: 'closed', label: 'Closed' },
        ];
        const curVal = isAI ? `ai:${slot.aiDifficulty || 'normal'}` : slot.type;
        for (const o of opts) {
          const opt = document.createElement('option');
          opt.value = o.value;
          opt.textContent = o.label;
          if (curVal === o.value) opt.selected = true;
          midCell.appendChild(opt);
        }
        midCell.addEventListener('change', () => {
          const val = midCell.value;
          if (val.startsWith('ai:')) {
            this.onMultiplayerHostSlotChange(i, { type: 'ai', aiDifficulty: val.slice(3) });
          } else {
            this.onMultiplayerHostSlotChange(i, { type: val });
          }
          this.onUiClick();
        });
      } else if (isMe && !isHost) {
        midCell = document.createElement('button');
        midCell.type = 'button';
        midCell.className = `comic-btn mp-ready-inline-btn${slot.ready ? ' is-ready' : ''}`;
        midCell.textContent = slot.ready ? '✓ READY' : 'READY?';
        midCell.setAttribute('aria-pressed', String(Boolean(slot.ready)));
        midCell.addEventListener('click', () => {
          this.onUiClick();
          this.onMultiplayerMySlotChange({ ready: !slot.ready });
        });
      } else {
        midCell = document.createElement('div');
        const cls =
          i === 0 ? ' is-host' : isHumanPeer && slot.ready ? ' is-ready' : slot.type === 'open' ? ' is-open' : '';
        midCell.className = `mp-slot-badge${cls}`;
        midCell.textContent =
          i === 0
            ? 'HOST'
            : isHumanPeer
              ? slot.ready
                ? '✓ READY'
                : 'NOT READY'
              : isAI
                ? `AI · ${(AI_DIFFICULTIES[slot.aiDifficulty]?.label || 'Normal').toUpperCase()}`
                : slot.type.toUpperCase();
      }

      // Column 4: Alliance Team selector (editable for own slot or Host)
      let teamCell;
      const canEditTeam = isMe || (isHost && slot.type !== 'closed');
      if (canEditTeam && slot.type !== 'closed') {
        teamCell = document.createElement('select');
        teamCell.className = 'lobby-select lobby-slot-team';
        teamCell.name = `mpTeam_${i}`;
        for (let t = 1; t <= 6; t++) {
          const opt = document.createElement('option');
          opt.value = String(t);
          opt.textContent = `Team ${t}`;
          if (slot.allianceTeam === t) opt.selected = true;
          teamCell.appendChild(opt);
        }
        teamCell.addEventListener('change', () => {
          const teamNum = Number(teamCell.value) || i + 1;
          if (isMe && !isHost) {
            this.onMultiplayerMySlotChange({ allianceTeam: teamNum });
          } else if (isHost) {
            this.onMultiplayerHostSlotChange(i, { allianceTeam: teamNum });
          }
          this.onUiClick();
        });
      } else {
        teamCell = document.createElement('div');
        teamCell.className = 'mp-slot-badge';
        teamCell.textContent = slot.type === 'closed' ? '—' : `Team ${slot.allianceTeam || i + 1}`;
      }

      row.append(idCell, factionCell, midCell, teamCell);
      this.lobbyRosterList.appendChild(row);
    }
  }

  _renderFactionBrief() {
    if (!this.lobbyFactionBrief) return;
    const raw = this.lobbyState.slots[0]?.faction || 'ironbloom';
    const meta = FACTION_BRIEF_META[raw] || FACTION_BRIEF_META.ironbloom;
    const fDef = FACTIONS[raw];
    const title = fDef ? fDef.name : 'Random Doctrine';
    const desc = fDef
      ? fDef.tagline
      : 'Assigns Ironbloom heavy armor, Glassbone prism mobility, or Chitin Vitrix-healing swarm at orbital drop.';

    const chipsHtml = meta.chips
      .map((c) => `<span class="faction-brief-chip accent-${c.accent}">${c.label}</span>`)
      .join('');

    this.lobbyFactionBrief.style.setProperty('--brief-accent', meta.color);
    this.lobbyFactionBrief.innerHTML = `
      <div class="faction-brief-top">
        <div class="faction-brief-id">
          <span class="faction-swatch ${raw}" style="background:${meta.color}"></span>
          <strong class="faction-brief-name">${title}</strong>
          <span class="faction-brief-role">${meta.role}</span>
        </div>
        <div class="faction-brief-chips">${chipsHtml}</div>
      </div>
      <p class="faction-brief-desc">${desc}</p>
    `;
  }

  _renderSummaryPill() {
    if (!this.lobbySummaryPill) return;
    const count = this._getActivePlayerCount();
    const activeSlots = this.lobbyState.slots.slice(0, count);
    const mode = this._getAllianceModeLabel(activeSlots);
    const isProc = this.lobbyState.procedural.enabled || this.lobbyState.mapId === 'procedural';
    const mapLabel = isProc
      ? `${THEME_LABELS[this.lobbyState.procedural.theme] || 'Megacity'} #${this.lobbyState.procedural.seed}`
      : MAPS[this.lobbyState.mapId]?.name || 'Rustbasin Gulch';
    const creditsStr = `$${this.lobbyState.startingCredits.toLocaleString()}`;
    this.lobbySummaryPill.textContent = `${count}P · ${mapLabel} · ${mode} · ${creditsStr}`;
  }

  _getPreviewSpawnCoords(layout, playerCount) {
    if (layout === 'hex_causeway') {
      return [
        [0.14, 0.2],
        [0.14, 0.5],
        [0.14, 0.8],
        [0.86, 0.2],
        [0.86, 0.5],
        [0.86, 0.8],
      ].slice(0, playerCount);
    }
    if (playerCount === 2) {
      return [
        [0.16, 0.84],
        [0.84, 0.16],
      ];
    }
    if (playerCount === 3) {
      return [
        [0.18, 0.8],
        [0.82, 0.8],
        [0.5, 0.16],
      ];
    }
    if (playerCount === 4) {
      return [
        [0.16, 0.84],
        [0.84, 0.16],
        [0.16, 0.16],
        [0.84, 0.84],
      ];
    }
    // 6P symmetrical hex perimeter
    const pts = [];
    for (let i = 0; i < 6; i++) {
      const ang = (Math.PI * 5) / 6 - (i * Math.PI) / 3;
      pts.push([0.5 + Math.cos(ang) * 0.36, 0.5 + Math.sin(ang) * 0.36]);
    }
    return pts;
  }

  _schedulePreviewRender(delayMs = 40) {
    if (this._previewDebounceTimer) {
      clearTimeout(this._previewDebounceTimer);
      this._previewDebounceTimer = null;
    }
    this._previewDebounceTimer = setTimeout(() => {
      this._previewDebounceTimer = null;
      this._renderMapPreview();
    }, delayMs);
  }

  _bakePreviewTerrain(map, theme) {
    if (!this._previewOffscreen) {
      this._previewOffscreen = document.createElement('canvas');
      this._previewOffscreen.width = MAP_SIZE;
      this._previewOffscreen.height = MAP_SIZE;
    }
    const octx = this._previewOffscreen.getContext('2d');
    if (!octx || !map?.biomes) return;

    const img = octx.createImageData(MAP_SIZE, MAP_SIZE);
    const data = img.data;
    const biomes = map.biomes;
    const heights = map.heights;
    const moisture = map.moisture;

    // Theme-aware dry dirt/pavement & cliff colors matching the 3D terrain aesthetic
    const themeGround = {
      megacity: { dry: [56, 65, 79], moist: [72, 66, 62], cliff: [62, 68, 82] },
      wasteland: { dry: [132, 86, 62], moist: [104, 76, 54], cliff: [102, 67, 50] },
      acid_marsh: { dry: [62, 74, 70], moist: [44, 82, 66], cliff: [64, 62, 58] },
      voltaic_caldera: { dry: [58, 59, 72], moist: [46, 68, 84], cliff: [74, 56, 62] },
    }[theme] || { dry: [64, 72, 84], moist: [120, 78, 58], cliff: [90, 62, 50] };

    for (let i = 0; i < MAP_SIZE * MAP_SIZE; i++) {
      const b = biomes[i];
      const h = heights ? heights[i] : 0;
      const m = moisture ? moisture[i] : 0;
      let r = 64;
      let g = 72;
      let bl = 84;

      if (b === BIOME.DIRT) {
        const wetT = Math.max(0, Math.min(1, (m - 0.35) / 0.45));
        r = themeGround.dry[0] + (themeGround.moist[0] - themeGround.dry[0]) * wetT;
        g = themeGround.dry[1] + (themeGround.moist[1] - themeGround.dry[1]) * wetT;
        bl = themeGround.dry[2] + (themeGround.moist[2] - themeGround.dry[2]) * wetT;
      } else if (b === BIOME.CONCRETE) {
        r = 114;
        g = 123;
        bl = 136;
      } else if (b === BIOME.ASPHALT) {
        r = 38;
        g = 45;
        bl = 56;
      } else if (b === BIOME.MARSH) {
        r = 40;
        g = 84;
        bl = 66;
      } else if (b === BIOME.SEEP) {
        r = 124;
        g = 224;
        bl = 102;
      } else if (b === BIOME.CLIFF) {
        r = themeGround.cliff[0];
        g = themeGround.cliff[1];
        bl = themeGround.cliff[2];
      } else if (b === BIOME.WATER) {
        r = 26;
        g = 111;
        bl = 130;
      } else if (b === BIOME.FORD) {
        r = 61;
        g = 147;
        bl = 153;
      } else if (b === BIOME.RAMP) {
        r = 122;
        g = 108;
        bl = 94;
      }

      // Subtle relief shading from terrain elevation
      const shade = 0.88 + Math.max(-0.18, Math.min(0.28, h * 0.08));
      const p = i * 4;
      data[p] = Math.max(0, Math.min(255, Math.round(r * shade)));
      data[p + 1] = Math.max(0, Math.min(255, Math.round(g * shade)));
      data[p + 2] = Math.max(0, Math.min(255, Math.round(bl * shade)));
      data[p + 3] = 255;
    }

    octx.putImageData(img, 0, 0);

    // Paint initial Vitrix crystal fields (Viridian & Voltaic)
    if (Array.isArray(map.initialCrystals)) {
      for (const c of map.initialCrystals) {
        if (!c) continue;
        const isVoltaic = c.type === 'voltaic' || c.kind === 'voltaic' || c.voltaic;
        octx.fillStyle = isVoltaic ? '#2cf6ff' : '#7ef77c';
        octx.fillRect(c.tx - 1, c.tz - 1, 2, 2);
      }
    }

    // Paint neutral Salvage Relay markers
    if (Array.isArray(map.salvageNodes)) {
      octx.fillStyle = '#f5b93b';
      for (const sn of map.salvageNodes) {
        if (!sn) continue;
        octx.fillRect(sn.tx - 1, sn.tz - 1, 3, 3);
      }
    }
  }

  _renderMapPreview() {
    if (this._previewDebounceTimer) {
      clearTimeout(this._previewDebounceTimer);
      this._previewDebounceTimer = null;
    }

    const isProc = this.lobbyState.procedural.enabled || this.lobbyState.mapId === 'procedural';
    const mapMeta = MAPS[this.lobbyState.mapId] || MAPS.rustbasin;
    const proc = this.lobbyState.procedural;
    const playerCount = this._getActivePlayerCount();
    const theme = isProc ? proc.theme : mapMeta.theme || 'wasteland';
    const layout = isProc ? 'procedural' : mapMeta.layout || 'diagonal_river';
    const resources = isProc ? proc.resources : 'standard';
    const urbanDensity = isProc ? proc.urbanDensity : theme === 'megacity' ? 'dense' : 'standard';
    const waterLevel = isProc
      ? proc.waterLevel
      : theme === 'acid_marsh' ||
          layout.includes('river') ||
          layout.includes('chasm') ||
          layout.includes('delta') ||
          layout.includes('cross') ||
          layout.includes('causeway')
        ? 'rivers'
        : 'dry';
    const seed = isProc ? parseSeedValue(proc.seedText ?? proc.seed) : parseSeedValue(mapMeta.id);

    // Update intel text & spec badges alongside canvas
    if (this.lobbyPreviewBadge) {
      this.lobbyPreviewBadge.textContent = `${playerCount}P · ${THEME_LABELS[theme] || theme}`;
    }
    if (this.lobbyPreviewName) {
      this.lobbyPreviewName.textContent = isProc ? `Procedural Sector #${seed}` : mapMeta.name;
    }
    if (this.lobbyPreviewTag) {
      this.lobbyPreviewTag.textContent = isProc ? 'Seeded Gen' : mapMeta.tag || `${playerCount}P Map`;
    }
    if (this.lobbyPreviewDesc) {
      const themeObj = (PROCEDURAL_OPTIONS?.themes || []).find((t) => t.id === theme);
      this.lobbyPreviewDesc.textContent = isProc
        ? themeObj?.desc || mapMeta.desc
        : mapMeta.desc || mapMeta.subtitle || '';
    }

    if (this.lobbyPreviewSpecs) {
      const titleCase = (str) =>
        String(str || '')
          .replace(/_/g, ' ')
          .replace(/\b\w/g, (ch) => ch.toUpperCase());
      const specs = [
        ['Biome', THEME_LABELS[theme] || theme],
        ['Vitrix', RESOURCE_LABELS[resources] || 'Standard'],
        ['Urban', URBAN_LABELS[urbanDensity] || 'Standard'],
        ['Layout', isProc ? WATER_LABELS[waterLevel] || waterLevel : titleCase(layout)],
      ];
      this.lobbyPreviewSpecs.innerHTML = specs.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('');
    }

    const activeSlots = this.lobbyState.slots.slice(0, playerCount);
    if (this.lobbySpawnLegend) {
      this.lobbySpawnLegend.innerHTML = activeSlots
        .map((s, idx) => {
          const tc = getTeamColor(s.colorIndex);
          const fShort = s.faction === 'random' ? 'RND' : FACTIONS[s.faction]?.shortName?.slice(0, 3) || 'CMD';
          return `<span class="spawn-leg-pill" title="Slot ${idx + 1} · Team ${s.allianceTeam}"><i style="background:${tc.primaryHex}"></i>${idx + 1}:${fShort}·T${s.allianceTeam}</span>`;
        })
        .join('');
    }

    // Draw fast previewOnly map onto #lobby-map-preview
    const canvas = this.lobbyPreviewCanvas;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const W = canvas.width;
    const H = canvas.height;
    const cacheKey = isProc
      ? `proc:${playerCount}:${theme}:${resources}:${urbanDensity}:${waterLevel}:${seed}`
      : `map:${mapMeta.id}`;

    if (this._previewCacheKey !== cacheKey || !this._previewMap) {
      const previewMap = isProc
        ? generateMap('procedural', seed, {
            players: playerCount,
            theme,
            resources,
            urbanDensity,
            waterLevel,
            seed,
            previewOnly: true,
          })
        : generateMap(mapMeta.id, undefined, { previewOnly: true });
      this._previewMap = previewMap;
      this._previewCacheKey = cacheKey;
      this._bakePreviewTerrain(previewMap, theme);
    }

    const previewMap = this._previewMap;
    if (isProc && this.lobbyPreviewTag) {
      this.lobbyPreviewTag.textContent = previewMap?.proceduralConfig?.archetypeLabel || 'Seeded Gen';
    }
    ctx.clearRect(0, 0, W, H);
    if (this._previewOffscreen) {
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(this._previewOffscreen, 0, 0, W, H);
    }

    // Subtle glowing crystal halo pass on top of scaled terrain
    if (Array.isArray(previewMap?.initialCrystals)) {
      const sx = W / MAP_SIZE;
      const sy = H / MAP_SIZE;
      for (let i = 0; i < previewMap.initialCrystals.length; i += 2) {
        const c = previewMap.initialCrystals[i];
        if (!c) continue;
        const isVoltaic = c.type === 'voltaic' || c.kind === 'voltaic' || c.voltaic;
        ctx.fillStyle = isVoltaic ? 'rgba(44, 246, 255, 0.24)' : 'rgba(126, 247, 124, 0.20)';
        ctx.beginPath();
        ctx.arc((c.tx + 0.5) * sx, (c.tz + 0.5) * sy, 3.6, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Tactical Radar Grid Overlay
    ctx.strokeStyle = 'rgba(44, 246, 255, 0.10)';
    ctx.lineWidth = 1;
    for (let g = 1; g < 6; g++) {
      const pos = Math.round((W * g) / 6) + 0.5;
      ctx.beginPath();
      ctx.moveTo(pos, 0);
      ctx.lineTo(pos, H);
      ctx.moveTo(0, pos);
      ctx.lineTo(W, pos);
      ctx.stroke();
    }

    // Numbered Color-Coded Spawn Markers (1..N) using authoritative map.spawns
    const spawns =
      Array.isArray(previewMap?.spawns) && previewMap.spawns.length >= playerCount
        ? previewMap.spawns.slice(0, playerCount).map((sp) => [(sp.tx + 0.5) / MAP_SIZE, (sp.tz + 0.5) / MAP_SIZE])
        : this._getPreviewSpawnCoords(layout, playerCount);

    const isFFA = this._getAllianceModeLabel(activeSlots).includes('FFA') || playerCount === 2;
    for (let i = 0; i < spawns.length; i++) {
      const [nx, ny] = spawns[i];
      const slot = activeSlots[i] || { colorIndex: i, allianceTeam: i + 1, isHuman: i === 0 };
      const tc = getTeamColor(slot.colorIndex);
      const px = Math.round(nx * W);
      const py = Math.round(ny * H);

      // Glow halo
      ctx.fillStyle = tc.primaryHex;
      ctx.globalAlpha = 0.28;
      ctx.beginPath();
      ctx.arc(px, py, 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;

      // Player 1 targeting ring
      if (slot.isHuman) {
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(px, py, 12.5, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Main numbered badge
      ctx.fillStyle = tc.primaryHex;
      ctx.beginPath();
      ctx.arc(px, py, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#070b11';
      ctx.lineWidth = 1.8;
      ctx.stroke();

      ctx.fillStyle = '#070b11';
      ctx.font = '800 10px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(i + 1), px, py + 0.5);

      // Alliance team mini-tag when playing team matches (2v2 / 3v3 / 2v1)
      if (!isFFA) {
        const tagX = px + 6 > W - 18 ? px - 21 : px + 6;
        const tagY = py - 14 < 2 ? py + 4 : py - 14;
        ctx.fillStyle = 'rgba(7, 11, 17, 0.9)';
        ctx.fillRect(tagX, tagY, 15, 10);
        ctx.fillStyle = '#f5b93b';
        ctx.font = '700 8px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.fillText(`T${slot.allianceTeam}`, tagX + 7.5, tagY + 5.5);
      }
    }
  }

  _syncSlider(el, outEl, suffix = '%') {
    if (!el) return;
    el.style.setProperty('--attr-min', el.min || '0');
    el.style.setProperty('--attr-max', el.max || '100');
    el.style.setProperty('--control-value', el.value);
    if (outEl) outEl.textContent = `${Math.round(Number(el.value))}${suffix}`;
  }

  _installSwitchFallback() {
    if ('switch' in HTMLInputElement.prototype) return;
    for (const el of document.querySelectorAll('.pf-switch')) {
      el.classList.add('pf-switch-fallback');
      el.setAttribute('role', 'switch');
      el.setAttribute('aria-checked', String(Boolean(el.checked)));
    }
  }

  applySettingsToUI(settings = {}) {
    this._lastSettings = { ...this._lastSettings, ...settings };
    const syncRange = (el, outEl, ratio) => {
      if (!el || ratio == null) return;
      el.value = String(Math.round(ratio * 100));
      this._syncSlider(el, outEl);
    };
    syncRange(this.setMasterVol, this.valMasterVol, settings.masterVol);
    syncRange(this.setSfxVol, this.valSfxVol, settings.sfxVol);
    syncRange(this.setMusicVol, this.valMusicVol, settings.musicVol);
    syncRange(this.setPanSpeed, this.valPanSpeed, settings.panSpeed);
    syncRange(this.menuMasterVol, this.menuValMasterVol, settings.masterVol);
    syncRange(this.menuSfxVol, this.menuValSfxVol, settings.sfxVol);
    syncRange(this.menuMusicVol, this.menuValMusicVol, settings.musicVol);

    const syncChk = (el, val) => {
      if (!el || val == null) return;
      el.checked = Boolean(val);
      if (el.getAttribute('role') === 'switch') {
        el.setAttribute('aria-checked', String(Boolean(val)));
      }
    };
    syncChk(this.setSfxMute, settings.sfxMuted);
    syncChk(this.setMusicMute, settings.musicMuted);
    syncChk(this.setEdgeScroll, settings.edgeScroll);
    syncChk(this.setShowDebug, settings.showDebug);
    syncChk(this.setOutlines, settings.outlines);
    syncChk(this.setShadows, settings.shadows);
    syncChk(this.setBloom, settings.bloom);
    syncChk(this.setRayTracing, settings.rayTracing);
    syncChk(this.setHdr, settings.hdrEnabled);
    syncChk(this.setLiveSignage, settings.liveSignageEnabled);
    syncChk(this.setPerfGovernor, settings.perfGovernorEnabled);
    syncChk(this.setWakeLock, settings.wakeLockEnabled);
    syncChk(this.setNativeRts, settings.nativeRtsControls);
    syncChk(this.setVoiceCmd, settings.voiceCmdEnabled);
    syncChk(this.setWebmcp, settings.webmcpEnabled);
    syncChk(this.setLocalAi, settings.localAiEnabled);
    syncChk(this.setDayNight, settings.dayNightEnabled);
    syncChk(this.setWeather, settings.weatherEnabled);
    syncChk(this.menuOutlines, settings.outlines);
    syncChk(this.menuShadows, settings.shadows);
    syncChk(this.menuBloom, settings.bloom);

    if (settings.quality) {
      for (const group of [this.setQualityGroup, this.menuQualityGroup]) {
        if (!group) continue;
        for (const btn of group.querySelectorAll('.quality-btn')) {
          const active = btn.dataset.quality === settings.quality;
          btn.classList.toggle('active', active);
          btn.setAttribute('aria-pressed', String(active));
        }
      }
    }

    if (this.setSimSpeed && settings.simSpeed != null) {
      this.setSimSpeed.textContent = `${settings.simSpeed}×`;
    }
  }

  openSettings(settings = {}, { currentlyPaused = false } = {}) {
    if (!this.settingsDialog || this.settingsDialog.open) return;
    if (!this.skirmishDialog?.open) {
      this._wasPausedBeforeModal = currentlyPaused;
    }
    this.applySettingsToUI(settings);
    this.onPauseChange(true);
    this.settingsDialog.showModal();
  }

  _installClosedByFallback() {
    if ('closedBy' in HTMLDialogElement.prototype) return;

    const isOutside = (e, dialog) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };

    for (const dialog of document.querySelectorAll('dialog[closedby="any"]')) {
      let pressedOutside = false;
      dialog.addEventListener('pointerdown', (e) => {
        pressedOutside = isOutside(e, dialog);
      });
      dialog.addEventListener('pointerup', (e) => {
        if (pressedOutside && isOutside(e, dialog)) {
          dialog.close('');
        }
      });
    }
  }

  isAnyModalOpen() {
    return Boolean(
      (this.skirmishDialog && this.skirmishDialog.open) ||
      (this.helpDialog && this.helpDialog.open) ||
      (this.techDialog && this.techDialog.open) ||
      (this.settingsDialog && this.settingsDialog.open) ||
      (this.savesDialog && this.savesDialog.open) ||
      (this.endgameDialog && this.endgameDialog.open)
    );
  }

  setLocalAiStatus({ statusLabel, downloading = false, availability = 'unavailable', supported = false } = {}) {
    if (this.localAiStatus && statusLabel) {
      this.localAiStatus.textContent = statusLabel;
    }
    if (this.btnDownloadLocalAi) {
      const canDownload = supported && (availability === 'downloadable' || availability === 'available');
      this.btnDownloadLocalAi.disabled = downloading || !canDownload;
      this.btnDownloadLocalAi.textContent = downloading
        ? 'Downloading AI…'
        : availability === 'available'
          ? 'On-Device AI Ready'
          : 'Download On-Device AI';
    }
  }

  isOpen() {
    return this.isAnyModalOpen();
  }

  setAutosaveInfo(summary) {
    this._autosaveSummary = summary && typeof summary === 'object' ? summary : null;
    if (!this.autosaveBanner) return;
    if (!this._autosaveSummary) {
      this.autosaveBanner.hidden = true;
      return;
    }
    const mapLabel = String(this._autosaveSummary.mapName || this._autosaveSummary.mapId || 'SKIRMISH').toUpperCase();
    const clock = formatClock(this._autosaveSummary.elapsedSec ?? this._autosaveSummary.duration ?? 0);
    const bldgs = Number.isFinite(Number(this._autosaveSummary.buildings))
      ? Number(this._autosaveSummary.buildings)
      : 0;
    const units = Number.isFinite(Number(this._autosaveSummary.units)) ? Number(this._autosaveSummary.units) : 0;
    if (this.autosaveBannerText) {
      this.autosaveBannerText.textContent = `SAVED MATCH FOUND — ${mapLabel} · ${clock} · ${bldgs} BLDG · ${units} UNITS`;
    }
    this.autosaveBanner.hidden = this._lobbyMode === 'multiplayer';
  }

  /**
   * Builds the full backward-compatible matchConfig payload for Simulation & main.js.
   */
  getSkirmishOptions() {
    const isProc = Boolean(this.lobbyState.procedural.enabled || this.lobbyState.mapId === 'procedural');
    const mapId = isProc ? 'procedural' : this.lobbyState.mapId || 'rustbasin';
    const playerCount = this._getActivePlayerCount();
    const seed = parseSeedValue(this.lobbyState.procedural.seedText ?? this.lobbyState.procedural.seed);

    const resolvedSlots = this.lobbyState.slots.slice(0, playerCount).map((s, idx) => ({
      slotIndex: idx,
      isHuman: idx === 0,
      faction: resolveFaction(s.faction),
      difficulty: idx === 0 ? 'normal' : AI_DIFFICULTIES[s.difficulty] ? s.difficulty : 'normal',
      allianceTeam: Math.max(1, Math.min(6, Number(s.allianceTeam) || idx + 1)),
      colorIndex: s.colorIndex ?? idx,
    }));

    const playerFaction = resolvedSlots[0]?.faction || 'ironbloom';
    const aiFaction = resolvedSlots[1]?.faction || (playerFaction === 'ironbloom' ? 'glassbone' : 'ironbloom');

    return {
      mapId,
      procedural: {
        enabled: isProc,
        players: playerCount,
        theme: this.lobbyState.procedural.theme || 'megacity',
        resources: this.lobbyState.procedural.resources || 'standard',
        urbanDensity: this.lobbyState.procedural.urbanDensity || 'standard',
        waterLevel: this.lobbyState.procedural.waterLevel || 'rivers',
        seed,
      },
      playerFaction,
      aiFaction,
      startingCredits: this.lobbyState.startingCredits || 1500,
      mutators: { ...EXPANSION_MUTATOR_DEFAULTS, ...(this.lobbyState.mutators || {}) },
      slots: resolvedSlots,
      // Backward-compatible legacy aliases
      map: mapId,
      faction: playerFaction,
      difficulty: resolvedSlots[1]?.difficulty || 'normal',
      seed,
    };
  }

  setSkirmishOptions(opts = {}) {
    if (!opts || typeof opts !== 'object') return;
    const mapId = opts.mapId || opts.map;
    if (mapId) {
      if (mapId === 'procedural' || opts.procedural?.enabled) {
        this.lobbyState.mapId = 'procedural';
        this.lobbyState.category = 'procedural';
        this.lobbyState.procedural.enabled = true;
      } else if (MAPS[mapId]) {
        this.lobbyState.mapId = mapId;
        this.lobbyState.procedural.enabled = false;
        this.lobbyState.category = String(MAPS[mapId].players || 2);
      }
    }

    if (opts.procedural && typeof opts.procedural === 'object') {
      const p = opts.procedural;
      if (p.players && [2, 3, 4, 6].includes(Number(p.players))) {
        this.lobbyState.procedural.players = Number(p.players);
      }
      if (p.theme) this.lobbyState.procedural.theme = p.theme;
      if (p.resources) this.lobbyState.procedural.resources = p.resources;
      if (p.urbanDensity) this.lobbyState.procedural.urbanDensity = p.urbanDensity;
      if (p.waterLevel) this.lobbyState.procedural.waterLevel = p.waterLevel;
      if (p.seed != null) {
        this.lobbyState.procedural.seed = parseSeedValue(p.seed);
        this.lobbyState.procedural.seedText = String(p.seed);
      }
    }

    if (opts.startingCredits && Number.isFinite(Number(opts.startingCredits))) {
      this.lobbyState.startingCredits = Number(opts.startingCredits);
    }
    if (opts.mutators && typeof opts.mutators === 'object') {
      this.lobbyState.mutators = { ...EXPANSION_MUTATOR_DEFAULTS, ...opts.mutators };
    }

    if (Array.isArray(opts.slots) && opts.slots.length >= 2) {
      for (let i = 0; i < Math.min(opts.slots.length, 6); i++) {
        const src = opts.slots[i];
        if (!src) continue;
        const dst = this.lobbyState.slots[i];
        if (src.faction) dst.faction = src.faction;
        if (src.difficulty) dst.difficulty = src.difficulty;
        if (src.allianceTeam != null) dst.allianceTeam = Number(src.allianceTeam) || i + 1;
        if (src.colorIndex != null) dst.colorIndex = Number(src.colorIndex);
      }
    } else {
      const pFaction = opts.playerFaction || opts.faction;
      if (pFaction && (FACTIONS[pFaction] || pFaction === 'random')) {
        this.lobbyState.slots[0].faction = pFaction;
      }
      if (opts.aiFaction && (FACTIONS[opts.aiFaction] || opts.aiFaction === 'random')) {
        this.lobbyState.slots[1].faction = opts.aiFaction;
      }
      if (opts.difficulty && AI_DIFFICULTIES[opts.difficulty]) {
        this.lobbyState.slots[1].difficulty = opts.difficulty;
      }
    }

    this._renderLobbyAll();
  }

  openSkirmish({ isPauseMenu = false, currentlyPaused = false, settings = null } = {}) {
    if (!this.skirmishDialog || this.skirmishDialog.open) return;
    this._wasPausedBeforeModal = currentlyPaused;
    if (settings) this.applySettingsToUI(settings);
    if (this.btnResumeSkirmish) {
      this.btnResumeSkirmish.hidden = !(isPauseMenu && this.hasActiveMatch);
    }
    if (this.btnLobbySurrender) {
      this.btnLobbySurrender.hidden = !(isPauseMenu && this.hasActiveMatch);
      this.btnLobbySurrender.classList.remove('confirming');
      this.btnLobbySurrender.textContent = 'SURRENDER';
    }
    this._renderLobbyAll();
    this.onPauseChange(true);
    this.skirmishDialog.showModal();
    this._syncOpenLobbiesPolling();
  }

  openHelp({ currentlyPaused = false } = {}) {
    if (!this.helpDialog || this.helpDialog.open) return;
    if (!this.skirmishDialog?.open) {
      this._wasPausedBeforeModal = currentlyPaused;
    }
    this.onPauseChange(true);
    this.helpDialog.showModal();
  }

  _bindTechGraphControls() {
    if (this.techFilterBar) {
      this.techFilterBar.addEventListener('click', (e) => {
        const btn = e.target.closest('.tech-filter-btn');
        if (!btn) return;
        this._techFilter = btn.dataset.filter || 'all';
        for (const b of this.techFilterBar.querySelectorAll('.tech-filter-btn')) {
          const active = b === btn;
          b.classList.toggle('active', active);
          b.setAttribute('aria-pressed', String(active));
        }
        this._applyTechFilter();
        this.onUiClick();
      });
    }

    if (this.techTreeViewport) {
      let dragging = false;
      let startX = 0;
      let startY = 0;
      let scrollL = 0;
      let scrollT = 0;
      this.techTreeViewport.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 || e.target.closest('.tech-graph-node')) return;
        dragging = true;
        startX = e.clientX;
        startY = e.clientY;
        scrollL = this.techTreeViewport.scrollLeft;
        scrollT = this.techTreeViewport.scrollTop;
        this.techTreeViewport.classList.add('is-panning');
        this.techTreeViewport.setPointerCapture?.(e.pointerId);
      });
      this.techTreeViewport.addEventListener('pointermove', (e) => {
        if (!dragging) return;
        this.techTreeViewport.scrollLeft = scrollL - (e.clientX - startX);
        this.techTreeViewport.scrollTop = scrollT - (e.clientY - startY);
      });
      const stopPan = () => {
        dragging = false;
        this.techTreeViewport.classList.remove('is-panning');
      };
      this.techTreeViewport.addEventListener('pointerup', stopPan);
      this.techTreeViewport.addEventListener('pointercancel', stopPan);
    }
  }

  _applyTechFilter() {
    if (!this.techTreeContainer) return;
    const f = this._techFilter || 'all';
    for (const node of this.techTreeContainer.querySelectorAll('.tech-graph-node')) {
      const match = f === 'all' || node.dataset.kind === f;
      node.classList.toggle('is-filtered-out', !match);
    }
  }

  setFactionIcons(iconMap) {
    this._factionIcons = iconMap && typeof iconMap === 'object' ? iconMap : null;
  }

  openTechTree(sim, { currentlyPaused = false } = {}) {
    if (!this.techDialog || this.techDialog.open) return;
    this._wasPausedBeforeModal = currentlyPaused;
    this._renderTechTree(sim);
    this.onPauseChange(true);
    this.techDialog.showModal();
    if (this.techTreeViewport) {
      this.techTreeViewport.scrollLeft = 0;
      this.techTreeViewport.scrollTop = 0;
    }
  }

  _renderTechTree(sim) {
    if (!this.techTreeContainer) return;
    this.techTreeContainer.replaceChildren();

    const playerTeam = sim?.localTeam ?? sim?.playerTeam ?? 0;
    const team = sim?.teams?.[playerTeam] || sim?.players?.[playerTeam] || {};
    const ownedBuildings = new Set();
    for (const b of sim?.buildings || []) {
      if (b && !b.dead && b.hp > 0 && b.team === playerTeam) {
        ownedBuildings.add(b.type);
      }
    }

    const queuedBuildings = new Set((team.queues?.building || []).map((q) => q.type));
    if (team.readyBuilding) queuedBuildings.add(team.readyBuilding);
    const queuedResearch = new Set((team.queues?.research || []).map((q) => q.id || q.type));

    const isResearchDone = (id) => {
      if (sim && typeof sim.hasResearch === 'function') return Boolean(sim.hasResearch(playerTeam, id));
      const r = team.research || team.upgrades || team.completedResearch;
      if (!r) return false;
      if (r instanceof Set) return r.has(id);
      if (Array.isArray(r)) return r.includes(id);
      return Boolean(r[id]);
    };

    const eras = [
      { col: 0, title: '01 // ORBITAL DROP', sub: 'Base Core' },
      { col: 1, title: '02 // CORE GRID', sub: 'Power & Refining' },
      { col: 2, title: '03 // SECTOR ASSEMBLY', sub: 'Production & Alloy' },
      { col: 3, title: '04 // TACTICAL UPLINKS', sub: 'Defense & Sat-Link' },
      { col: 4, title: '05 // SWARM & RESONANCE', sub: 'EMP, Pods & Lab' },
      { col: 5, title: '06 // APEX SYSTEMS', sub: 'Tier-3 Mastery' },
      { col: 6, title: '07 // ORBITAL STRIKE', sub: 'Superweapon' },
    ];

    const activeFaction = sim?.teams?.[playerTeam]?.faction || this.skirmishConfig?.playerFaction || 'ironbloom';
    const layoutRows = [
      { id: 'yard', col: 0, row: 3.6, kind: 'building' },

      { id: 'power', col: 1, row: 1.4, kind: 'building' },
      { id: 'refinery', col: 1, row: 5.2, kind: 'building' },
      { id: 'wall', col: 1, row: 7.6, kind: 'building' },

      {
        id: 'droidbay',
        col: 2,
        row: 1.4,
        kind: 'building',
        unlocks: [getDefShort(UNITS.droid, activeFaction), getDefShort(UNITS.rocket, activeFaction)],
      },
      { id: 'silo', col: 2, row: 2.8, kind: 'building' },
      { id: 'alloysilo', col: 2, row: 3.9, kind: 'building' },
      { id: 'extractor', col: 2, row: 5.1, kind: 'building' },
      {
        id: 'factory',
        col: 2,
        row: 6.4,
        kind: 'building',
        unlocks: [
          getDefShort(UNITS.harvester, activeFaction),
          getDefShort(UNITS.mcv, activeFaction),
          getDefShort(UNITS.scout, activeFaction),
          getDefShort(UNITS.flamer, activeFaction),
          getDefShort(UNITS.tank, activeFaction),
        ],
      },

      { id: 'turret', col: 3, row: 0.4, kind: 'building' },
      { id: 'upg_rad_shield', col: 3, row: 1.5, kind: 'research' },
      {
        id: 'radar',
        col: 3,
        row: 2.7,
        kind: 'building',
        unlocks: [
          getDefShort(UNITS.engineer, activeFaction),
          `+${getDefShort(UNITS.swarmer, activeFaction)}`,
          `+${getDefShort(UNITS.empwalker, activeFaction)}`,
        ],
      },
      { id: 'repairbay', col: 3, row: 6.4, kind: 'building' },
      { id: 'wallturret', col: 3, row: 7.6, kind: 'building' },
      { id: 'upg_wall_t2', col: 3, row: 8.7, kind: 'research' },

      { id: 'emptower', col: 4, row: 0.0, kind: 'building' },
      { id: 'upg_sensors', col: 4, row: 1.0, kind: 'research' },
      { id: 'upg_sat_optics', col: 4, row: 2.0, kind: 'research' },
      { id: 'recon_sweep', col: 4, row: 3.0, kind: 'power' },
      { id: 'sam', col: 4, row: 4.0, kind: 'building' },
      { id: 'upg_harv_boost', col: 4, row: 5.0, kind: 'research' },
      { id: 'hive', col: 4, row: 6.0, kind: 'building' },
      { id: 'upg_armor_hp', col: 4, row: 7.0, kind: 'research' },
      {
        id: 'tech',
        col: 4,
        row: 8.0,
        kind: 'building',
        unlocks: [
          `+${getDefShort(UNITS.purge, activeFaction)}`,
          `+${getDefShort(UNITS.siege, activeFaction)}`,
          `+${getDefShort(UNITS.railgun, activeFaction)}`,
        ],
      },

      { id: 'emp_shockwave', col: 5, row: 0.0, kind: 'power' },
      { id: 'upg_ai_telemetry', col: 5, row: 1.5, kind: 'research' },
      { id: 'helipad', col: 5, row: 2.7, kind: 'building', unlocks: [getDefShort(UNITS.gunship, activeFaction)] },
      { id: 'obelisk', col: 5, row: 3.8, kind: 'building' },
      { id: 'upg_voltaic_ammo', col: 5, row: 4.9, kind: 'research' },
      { id: 'upg_swarm_ai', col: 5, row: 6.0, kind: 'research' },
      { id: 'upg_power_grid', col: 5, row: 7.1, kind: 'research' },
      { id: 'superweapon', col: 5, row: 8.1, kind: 'building' },
      { id: 'upg_wall_t3', col: 5, row: 9.2, kind: 'research' },

      { id: 'catalyst_strike', col: 6, row: 8.2, kind: 'power' },
    ];

    const colW = 204;
    const colGap = 44;
    const nodeW = 204;
    const nodeH = 74;
    const rowStep = 84;
    const padX = 18;
    const headerH = 44;
    const maxRow = 9.2;

    const totalW = padX * 2 + eras.length * colW + (eras.length - 1) * colGap;
    const totalH = headerH + (maxRow + 1) * rowStep + 22;

    this.techTreeContainer.style.width = `${totalW}px`;
    this.techTreeContainer.style.height = `${totalH}px`;

    // Era column headers + vertical lane bands
    for (const era of eras) {
      const x = padX + era.col * (colW + colGap);
      const lane = document.createElement('div');
      lane.className = 'tech-era-lane';
      lane.style.left = `${x - 6}px`;
      lane.style.width = `${colW + 12}px`;
      lane.style.height = `${totalH - 12}px`;

      const head = document.createElement('div');
      head.className = 'tech-era-header';
      const titleEl = document.createElement('span');
      titleEl.className = 'tech-era-title';
      titleEl.textContent = era.title;
      const subEl = document.createElement('span');
      subEl.className = 'tech-era-sub';
      subEl.textContent = era.sub;
      head.append(titleEl, subEl);
      lane.appendChild(head);
      this.techTreeContainer.appendChild(lane);
    }

    // Build lookup for nodes & SVG edges
    const nodeMap = new Map();
    const childrenMap = new Map();
    const getDef = (kind, id) =>
      kind === 'building' ? BUILDINGS[id] : kind === 'research' ? RESEARCH[id] : POWERS[id];

    for (const spec of layoutRows) {
      const def = getDef(spec.kind, spec.id);
      if (!def) continue;
      const x = padX + spec.col * (colW + colGap);
      const y = headerH + spec.row * rowStep;
      const prereq = def.prereq || [];
      const prereqsMet = prereq.every((p) => ownedBuildings.has(p) || isResearchDone(p));

      let status = 'locked';
      let statusLabel = 'LOCKED';
      if (spec.kind === 'building') {
        if (ownedBuildings.has(spec.id)) {
          status = 'owned';
          statusLabel = 'ONLINE';
        } else if (queuedBuildings.has(spec.id)) {
          status = 'active-q';
          statusLabel = team.readyBuilding === spec.id ? 'READY' : 'BUILDING';
        } else if (prereqsMet) {
          status = 'available';
          statusLabel = 'BUILD';
        }
      } else if (spec.kind === 'research') {
        if (isResearchDone(spec.id)) {
          status = 'owned';
          statusLabel = 'DONE ✓';
        } else if (queuedResearch.has(spec.id)) {
          status = 'active-q';
          statusLabel = 'RESEARCHING';
        } else if (prereqsMet) {
          status = 'available';
          statusLabel = 'RESEARCH';
        }
      } else {
        if (prereqsMet) {
          status = 'owned';
          statusLabel = 'READY';
        }
      }

      const info = {
        ...spec,
        def,
        x,
        y,
        prereq,
        prereqsMet,
        status,
        statusLabel,
      };
      nodeMap.set(spec.id, info);
      for (const p of prereq) {
        if (!childrenMap.has(p)) childrenMap.set(p, []);
        childrenMap.get(p).push(spec.id);
      }
    }

    const collectRelatives = (startId, adjGetter) => {
      const res = new Set();
      const stack = [startId];
      while (stack.length > 0) {
        const cur = stack.pop();
        for (const next of adjGetter(cur)) {
          if (!res.has(next)) {
            res.add(next);
            stack.push(next);
          }
        }
      }
      return res;
    };

    const SVG_NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('class', 'tech-edges-svg');
    svg.setAttribute('viewBox', `0 0 ${totalW} ${totalH}`);
    svg.setAttribute('width', String(totalW));
    svg.setAttribute('height', String(totalH));

    const edgeEls = [];
    for (const node of nodeMap.values()) {
      for (const parentId of node.prereq) {
        const parent = nodeMap.get(parentId);
        if (!parent) continue;
        const x0 = parent.x + nodeW;
        const y0 = parent.y + nodeH * 0.5;
        const x1 = node.x;
        const y1 = node.y + nodeH * 0.5;
        const dx = Math.max(24, (x1 - x0) * 0.55);

        const path = document.createElementNS(SVG_NS, 'path');
        path.setAttribute('d', `M ${x0} ${y0} C ${x0 + dx} ${y0}, ${x1 - dx} ${y1}, ${x1} ${y1}`);
        const parentDone = parent.status === 'owned';
        const childDone = node.status === 'owned';
        const cls =
          childDone && parentDone
            ? 'edge-owned'
            : parentDone && (node.status === 'available' || node.status === 'active-q')
              ? 'edge-available'
              : 'edge-locked';
        path.setAttribute('class', `tech-edge ${cls}`);
        path.dataset.from = parentId;
        path.dataset.to = node.id;

        const port0 = document.createElementNS(SVG_NS, 'circle');
        port0.setAttribute('cx', String(x0));
        port0.setAttribute('cy', String(y0));
        port0.setAttribute('r', '3');
        port0.setAttribute('class', `tech-port ${cls}`);

        const port1 = document.createElementNS(SVG_NS, 'circle');
        port1.setAttribute('cx', String(x1));
        port1.setAttribute('cy', String(y1));
        port1.setAttribute('r', '3');
        port1.setAttribute('class', `tech-port ${cls}`);

        svg.append(path, port0, port1);
        edgeEls.push({ from: parentId, to: node.id, path, port0, port1 });
      }
    }
    this.techTreeContainer.appendChild(svg);

    const nodeEls = new Map();
    const renderInspector = (id) => {
      if (!this.techInspector) return;
      const n = nodeMap.get(id) || nodeMap.get('yard');
      if (!n) return;
      const { def, kind, status, statusLabel, prereq, unlocks } = n;
      const costText =
        kind === 'power' ? 'NO COST' : `$${def.cost} VTX${def.alloyCost ? ` · ${def.alloyCost} ALLOY` : ''}`;
      const pwrText = kind === 'building' && def.power ? ` · ${def.power >= 0 ? `+${def.power}` : def.power}⚡` : '';
      const timeText = kind !== 'power' && def.buildTime ? ` · ${def.buildTime}s` : '';
      const prereqBadges = prereq.length
        ? prereq
            .map((p) => {
              const met = ownedBuildings.has(p) || isResearchDone(p);
              const pDef = BUILDINGS[p] || RESEARCH[p] || UNITS[p];
              const lbl = pDef ? getDefName(pDef, activeFaction) : p.toUpperCase();
              return `<span class="tech-insp-req ${met ? 'met' : 'miss'}">${met ? '✓' : '✕'} ${lbl}</span>`;
            })
            .join('')
        : '<span class="tech-insp-req met">✓ ORBITAL DROP</span>';
      const unitBadges =
        unlocks && unlocks.length
          ? `<div class="tech-insp-unlocks">UNLOCKS: ${unlocks.map((u) => `<span>${u}</span>`).join('')}</div>`
          : '';

      const canAct =
        Boolean(sim) &&
        ((kind === 'building' &&
          def.buildable &&
          typeof sim.canQueueProduction === 'function' &&
          (sim.canQueueProduction(playerTeam, 'building', n.id) || team.readyBuilding === n.id)) ||
          (kind === 'research' &&
            typeof sim.canQueueResearch === 'function' &&
            sim.canQueueResearch(playerTeam, n.id)) ||
          (kind === 'power' && n.prereqsMet));
      const dShort = getDefShort(def, activeFaction);
      const dName = getDefName(def, activeFaction);
      const dDesc = getDefDesc(def, activeFaction);
      const actLabel =
        kind === 'building'
          ? team.readyBuilding === n.id
            ? 'PLACE STRUCTURE'
            : `BUILD ${dShort}`
          : kind === 'research'
            ? `RESEARCH ${dShort}`
            : `ARM ${dShort}`;

      this.techInspector.innerHTML = `
        <div class="tech-insp-left">
          <div class="tech-insp-head">
            <span class="tech-insp-title">${dName}</span>
            <span class="tech-node-badge ${status}">${statusLabel}</span>
            <span class="tech-insp-cost">${costText}${pwrText}${timeText}</span>
          </div>
          <p class="tech-insp-desc">${dDesc}</p>
          ${unitBadges}
        </div>
        <div class="tech-insp-right">
          <div class="tech-insp-reqs">${prereqBadges}</div>
          ${canAct ? `<button type="button" id="btn-tech-act" class="comic-btn dialog-btn primary tech-act-btn">${actLabel}</button>` : ''}
        </div>
      `;
      const actBtn = document.getElementById('btn-tech-act');
      if (actBtn) {
        actBtn.addEventListener('click', () => this.onTechAction(kind, n.id));
      }
    };

    const setFocusNode = (focusId) => {
      if (!focusId) {
        this.techTreeContainer.classList.remove('has-focus');
        for (const el of nodeEls.values()) {
          el.classList.remove('is-focused', 'is-ancestor', 'is-descendant');
        }
        for (const e of edgeEls) {
          e.path.classList.remove('is-edge-upstream', 'is-edge-downstream');
          e.port0.classList.remove('is-edge-upstream', 'is-edge-downstream');
          e.port1.classList.remove('is-edge-upstream', 'is-edge-downstream');
        }
        return;
      }

      const ancestors = collectRelatives(focusId, (id) => nodeMap.get(id)?.prereq || []);
      const descendants = collectRelatives(focusId, (id) => childrenMap.get(id) || []);
      this.techTreeContainer.classList.add('has-focus');

      for (const [id, el] of nodeEls.entries()) {
        el.classList.toggle('is-focused', id === focusId);
        el.classList.toggle('is-ancestor', ancestors.has(id));
        el.classList.toggle('is-descendant', descendants.has(id));
      }

      const upNodes = new Set([focusId, ...ancestors]);
      const downNodes = new Set([focusId, ...descendants]);
      for (const e of edgeEls) {
        const isUp = upNodes.has(e.from) && upNodes.has(e.to);
        const isDown = downNodes.has(e.from) && downNodes.has(e.to);
        e.path.classList.toggle('is-edge-upstream', isUp);
        e.path.classList.toggle('is-edge-downstream', !isUp && isDown);
        e.port0.classList.toggle('is-edge-upstream', isUp);
        e.port0.classList.toggle('is-edge-downstream', !isUp && isDown);
        e.port1.classList.toggle('is-edge-upstream', isUp);
        e.port1.classList.toggle('is-edge-downstream', !isUp && isDown);
      }
      renderInspector(focusId);
    };

    for (const n of nodeMap.values()) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `tech-graph-node ${n.status}`;
      btn.dataset.nodeId = n.id;
      btn.dataset.kind = n.kind;
      btn.style.left = `${n.x}px`;
      btn.style.top = `${n.y}px`;
      btn.style.width = `${nodeW}px`;
      btn.style.height = `${nodeH}px`;

      const icon = document.createElement('div');
      icon.className = 'tech-node-icon';
      const bakedUrl = this._factionIcons?.[n.id];
      if (bakedUrl) {
        icon.innerHTML = `<img class="tt-icon-img" src="${bakedUrl}" alt="" style="width:100%;height:100%;object-fit:contain;" draggable="false">`;
      } else {
        icon.innerHTML = EMBLEM_SVGS[n.id] || '';
      }

      const info = document.createElement('div');
      info.className = 'tech-node-info';

      const top = document.createElement('div');
      top.className = 'tech-node-top';
      const nameEl = document.createElement('span');
      nameEl.className = 'tech-node-name';
      nameEl.textContent = getDefShort(n.def, activeFaction);
      const badgeEl = document.createElement('span');
      badgeEl.className = `tech-node-badge ${n.status}`;
      badgeEl.textContent = n.statusLabel;
      top.append(nameEl, badgeEl);

      const subRow = document.createElement('div');
      subRow.className = 'tech-node-subrow';
      const kindEl = document.createElement('span');
      kindEl.className = 'tech-node-kind';
      kindEl.textContent = n.kind === 'building' ? 'BLDG' : n.kind === 'research' ? 'TECH' : 'PWR';
      const costEl = document.createElement('span');
      costEl.className = 'tech-node-cost';
      costEl.textContent =
        n.kind === 'power' ? 'ABILITY' : `$${n.def.cost}${n.def.alloyCost ? ` · ${n.def.alloyCost}A` : ''}`;
      subRow.append(kindEl, costEl);

      info.append(top, subRow);

      if (n.unlocks && n.unlocks.length > 0) {
        const unlockRow = document.createElement('div');
        unlockRow.className = 'tech-node-unlocks';
        for (const uTag of n.unlocks.slice(0, 3)) {
          const chip = document.createElement('span');
          chip.className = 'tech-unlock-chip';
          chip.textContent = uTag;
          unlockRow.appendChild(chip);
        }
        info.appendChild(unlockRow);
      } else {
        const descEl = document.createElement('div');
        descEl.className = 'tech-node-subdesc';
        descEl.textContent = getDefName(n.def, activeFaction);
        info.appendChild(descEl);
      }

      btn.append(icon, info);

      btn.addEventListener('mouseenter', () => setFocusNode(n.id));
      btn.addEventListener('focus', () => setFocusNode(n.id));
      btn.addEventListener('mouseleave', () => {
        if (this._techSelectedId) setFocusNode(this._techSelectedId);
        else setFocusNode(null);
      });
      btn.addEventListener('click', () => {
        this._techSelectedId = n.id;
        setFocusNode(n.id);
        this.onUiClick();
      });

      this.techTreeContainer.appendChild(btn);
      nodeEls.set(n.id, btn);
    }

    this._applyTechFilter();
    const initialFocus = nodeMap.has(this._techSelectedId) ? this._techSelectedId : 'yard';
    this._techSelectedId = initialFocus;
    setFocusNode(initialFocus);
  }

  openEndgame({ victory, reason, stats = {}, canExportReplay = false }) {
    if (!this.endgameDialog || this.endgameDialog.open) return;
    this.onPauseChange(true);

    if (this.endgameDebrief) {
      this.endgameDebrief.hidden = true;
    }
    if (this.btnEndgameExportReplay) {
      this.btnEndgameExportReplay.hidden = !canExportReplay;
    }

    if (this.endgameKicker) {
      this.endgameKicker.textContent = victory ? 'SECTOR SECURED' : 'COMMAND LOST';
    }
    if (this.endgameTitle) {
      this.endgameTitle.textContent = victory ? 'VICTORY' : 'DEFEAT';
      this.endgameTitle.style.color = victory ? '#a8ff4a' : '#ff463d';
    }
    if (this.endgameSubtitle) {
      this.endgameSubtitle.textContent =
        reason || (victory ? 'HOSTILE FORCES & STRUCTURES NEUTRALIZED' : 'ALL FRIENDLY STRUCTURES DESTROYED');
    }

    if (this.endgameStats) {
      this.endgameStats.replaceChildren();
      const entries = [
        ['DURATION', formatClock(stats.duration || 0)],
        ['CREDITS HARVESTED', `$${Math.round(stats.creditsHarvested || 0).toLocaleString()}`],
        ['UNITS TRAINED', String(stats.unitsTrained || 0)],
        ['ENEMIES DESTROYED', String(stats.enemiesDestroyed || 0)],
        ['STRUCTURES BUILT', String(stats.buildingsBuilt || 0)],
        ['LOSSES SUSTAINED', String(stats.unitsLost || 0)],
      ];
      for (const [label, value] of entries) {
        const tile = document.createElement('div');
        tile.className = 'stat-tile';
        const lEl = document.createElement('span');
        lEl.className = 'stat-label';
        lEl.textContent = label;
        const vEl = document.createElement('span');
        vEl.className = 'stat-value';
        vEl.textContent = value;
        tile.append(lEl, vEl);
        this.endgameStats.appendChild(tile);
      }
    }

    this.endgameDialog.showModal();
  }

  setEndgameDebrief(debrief) {
    if (!this.endgameDebrief || !debrief) return;
    if (this.endgameDebriefGrade) {
      this.endgameDebriefGrade.textContent = `GRADE ${debrief.tacticalGrade || 'B'}`;
    }
    if (this.endgameDebriefHeadline) {
      this.endgameDebriefHeadline.textContent = String(debrief.headline || '');
    }
    if (this.endgameDebriefTurning) {
      this.endgameDebriefTurning.textContent = String(debrief.turningPoint || '');
    }
    if (this.endgameDebriefLists) {
      this.endgameDebriefLists.replaceChildren();
      const buildCol = (heading, items) => {
        const wrap = document.createElement('div');
        const h = document.createElement('div');
        h.style.fontWeight = '800';
        h.style.color = '#e6f2ff';
        h.style.marginBottom = '3px';
        h.textContent = heading;
        wrap.appendChild(h);
        const ul = document.createElement('ul');
        ul.style.margin = '0';
        ul.style.paddingLeft = '16px';
        for (const item of Array.isArray(items) ? items : []) {
          const li = document.createElement('li');
          li.textContent = String(item);
          ul.appendChild(li);
        }
        wrap.appendChild(ul);
        return wrap;
      };
      this.endgameDebriefLists.append(
        buildCol('STRENGTHS', debrief.strengths),
        buildCol('IMPROVEMENTS', debrief.improvements)
      );
    }
    if (this.endgameDebriefSignoff) {
      const srcTag = debrief.source === 'on-device-ai' ? 'ON-DEVICE AI' : 'TACTICAL ARCHIVE';
      this.endgameDebriefSignoff.textContent = `${debrief.commanderSignoff || ''} · [${srcTag}]`;
    }
    this.endgameDebrief.hidden = false;
  }

  openSavesDialog(data = {}, { currentlyPaused = false } = {}) {
    if (!this.savesDialog) return;
    if (!this.skirmishDialog?.open) {
      this._wasPausedBeforeModal = currentlyPaused;
    }
    this.renderSavesAndReplays(data);
    this.onPauseChange(true);
    if (!this.savesDialog.open) {
      this.savesDialog.showModal();
    }
  }

  renderSavesAndReplays({
    backendInfo = null,
    slots = [],
    replays = [],
    hasActiveMatch = false,
    playbackState = null,
  } = {}) {
    if (this.savesBackendKicker && backendInfo) {
      const backendName = String(backendInfo.backend || 'storage').toUpperCase();
      const gz = backendInfo.gzipSupported ? 'GZIP' : 'RAW';
      this.savesBackendKicker.textContent = `${backendName} · ${gz} STORAGE`;
    }

    if (this.saveSlotsList) {
      this.saveSlotsList.replaceChildren();
      const visibleSlots = (Array.isArray(slots) ? slots : []).filter((s) => s && s.slotId !== 'autosave');
      for (const slot of visibleSlots) {
        const row = document.createElement('div');
        row.className = 'setting-switch-row';
        row.style.gap = '6px';

        const info = document.createElement('div');
        info.style.flex = '1 1 auto';
        info.style.minWidth = '0';
        const title = document.createElement('div');
        title.className = 'switch-label';
        title.textContent = String(slot.slotId || '').toUpperCase();
        const sub = document.createElement('div');
        sub.style.fontSize = '10px';
        sub.style.color = slot.occupied ? '#9fd4ff' : '#6f829a';
        if (slot.occupied && slot.summary) {
          const m = String(slot.summary.mapName || slot.summary.mapId || 'Skirmish');
          const c = formatClock(slot.summary.elapsedSec || 0);
          const kb = slot.byteLength ? ` · ${(slot.byteLength / 1024).toFixed(1)} KB` : '';
          sub.textContent = `${m} · ${c}${kb}`;
        } else {
          sub.textContent = 'Empty Slot';
        }
        info.append(title, sub);

        const actions = document.createElement('div');
        actions.style.display = 'inline-flex';
        actions.style.gap = '4px';

        const saveBtn = document.createElement('button');
        saveBtn.type = 'button';
        saveBtn.className = 'comic-btn strip-btn';
        saveBtn.textContent = 'Save';
        saveBtn.disabled = !hasActiveMatch;
        saveBtn.addEventListener('click', () => {
          this.onUiClick();
          this.onSaveSlot(slot.slotId);
        });

        const loadBtn = document.createElement('button');
        loadBtn.type = 'button';
        loadBtn.className = 'comic-btn strip-btn';
        loadBtn.textContent = 'Load';
        loadBtn.disabled = !slot.occupied;
        loadBtn.addEventListener('click', () => {
          this.onUiClick();
          this.onLoadSlot(slot.slotId);
        });

        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'comic-btn strip-btn danger-btn';
        delBtn.textContent = '✕';
        delBtn.title = 'Delete Save Slot';
        delBtn.disabled = !slot.occupied;
        delBtn.addEventListener('click', () => {
          this.onUiClick();
          this.onDeleteSlot(slot.slotId);
        });

        actions.append(saveBtn, loadBtn, delBtn);
        row.append(info, actions);
        this.saveSlotsList.appendChild(row);
      }
    }

    if (this.savesReplaySpeedGroup && playbackState) {
      const spd = Number(playbackState.speed) || 1;
      for (const btn of this.savesReplaySpeedGroup.querySelectorAll('[data-replay-speed]')) {
        const active = Number(btn.dataset.replaySpeed) === spd;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-pressed', String(active));
      }
    }

    if (this.savesReplayStatus) {
      if (playbackState && playbackState.totalTicks > 0) {
        const cur = formatClock(playbackState.elapsedSec || 0);
        const tot = formatClock(playbackState.totalSec || 0);
        this.savesReplayStatus.textContent = `Loaded: ${cur} / ${tot} (${playbackState.speed || 1}×)`;
      } else {
        this.savesReplayStatus.textContent = hasActiveMatch
          ? 'Recording 20 Hz command stream — ready to export.'
          : 'No active replay loaded.';
      }
    }

    if (this.btnReplayExport) {
      this.btnReplayExport.disabled = !hasActiveMatch;
    }

    if (this.replayArchiveList) {
      this.replayArchiveList.replaceChildren();
      const list = Array.isArray(replays) ? replays : [];
      if (list.length === 0) {
        const empty = document.createElement('div');
        empty.style.fontSize = '10.5px';
        empty.style.color = '#7b8fa8';
        empty.textContent = 'No saved .malfreplay archives yet.';
        this.replayArchiveList.appendChild(empty);
      } else {
        for (const rep of list) {
          const row = document.createElement('div');
          row.className = 'setting-switch-row';
          row.style.gap = '6px';

          const info = document.createElement('div');
          info.style.flex = '1 1 auto';
          info.style.minWidth = '0';
          const lbl = document.createElement('div');
          lbl.className = 'switch-label';
          lbl.textContent = String(rep.mapName || rep.replayId || 'Replay');
          const sub = document.createElement('div');
          sub.style.fontSize = '10px';
          sub.style.color = '#9fd4ff';
          const dur = formatClock((rep.totalTicks || 0) / 20);
          sub.textContent = `${dur} · ${rep.commandCount || 0} cmds`;
          info.append(lbl, sub);

          const actions = document.createElement('div');
          actions.style.display = 'inline-flex';
          actions.style.gap = '4px';

          const playBtn = document.createElement('button');
          playBtn.type = 'button';
          playBtn.className = 'comic-btn strip-btn';
          playBtn.textContent = 'Play';
          playBtn.addEventListener('click', () => {
            this.onUiClick();
            this.onPlayStoredReplay(rep.replayId);
          });

          const delBtn = document.createElement('button');
          delBtn.type = 'button';
          delBtn.className = 'comic-btn strip-btn danger-btn';
          delBtn.textContent = '✕';
          delBtn.addEventListener('click', () => {
            this.onUiClick();
            this.onDeleteStoredReplay(rep.replayId);
          });

          actions.append(playBtn, delBtn);
          row.append(info, actions);
          this.replayArchiveList.appendChild(row);
        }
      }
    }
  }

  closeAll() {
    for (const d of [
      this.skirmishDialog,
      this.helpDialog,
      this.techDialog,
      this.settingsDialog,
      this.savesDialog,
      this.endgameDialog,
    ]) {
      if (d && d.open) d.close('');
    }
  }
}

function formatClock(sec) {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}
