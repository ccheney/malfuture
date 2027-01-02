import { uiById, uiQueryAll } from '../deferredDom.js';
import { hudInfoCard, presenting, presentInfoCard } from './infoCard.js';
import { disposeDom, listenerOptions, ownCleanup, ownObserver } from '../lifetime.js';
import { getActiveUiScale } from '../uiScale.js';
import { drawLegendSignals } from '../legendSignals.js';
import {
  BUILDINGS,
  UNITS,
  RESEARCH,
  POWERS,
  VETERANCY,
  getDefName,
  getDefShort,
  getDefDesc,
  getUiTabLabel,
} from '../../game/config.js';
import { PALETTE, getActiveColorblindMode, getSemanticPalette, getTeamColor } from '../../assets/palette.js';
import {
  DEFAULT_KEYBINDS,
  formatKeyCodeLabel,
  keyCodeToAriaShortcut,
  normalizeKeybindMap,
  type KeybindMap,
} from '../../game/input.js';
import { clamp, projectToScreen, type ScreenProjection } from '../../engine/math.js';
import { listAmbientSoundtrackTracks } from '../../engine/music.js';
import { LogisticsBayStrip } from '../supportHud.js';
import { commandCoreOffer } from '../../game/sim/commandCore.js';
import {
  getCampaignChapterRosterForTeam,
  getCampaignHudRosterView,
  type CampaignHudRosterView,
  type CampaignPowerId,
  type CampaignProductionTabId,
  type CampaignRosterSimLike,
} from '../../game/campaign/chapterRoster.js';
import { repairModeLabel } from '../repairControl.js';
import { getLocalizedTrackTag, getLocalizedTrackTitle } from '../../i18n/catalogFormat.js';
import { t } from '../../i18n/format.js';
import { ExpansionHud } from '../expansionHud.js';
import { HudV2 } from '../hudV2.js';
import { type AlertToastOptions } from '../alertStack.js';
import { isTeamResearchDone } from '../../net/modeTelemetry.js';
import { reserveButtonLabels, writeText } from '../domUtils.js';
import {
  attachFallbackTooltip,
  closePopover,
  isPopoverOpen,
  openPopover,
  positionAnchoredFallback,
  supportsAnchorPositioning,
  supportsNativePopover,
  wirePopoverAria,
} from '../popoverHelpers.js';
import { type FactionId, type PowerDef, type SimulationLike } from '../../game/types.js';
import {
  resolveHudTeamColorHex,
  type NomadicCaravanViewState,
  type MonolithSiegeViewState,
  type GauntletHudViewState,
  type HudControllerCallbacks,
  type PerfGovernorState,
  type HudMusicTrack,
  type HudMultiplayerStatus,
  type HudChatMessage,
  type HudChatTranslationPatch,
  type HudMusicPlaybackState,
  type HudSimLike,
  type HudEntityDef,
  getProducerTabForSelection,
  toastToneForMessage,
  type ProductionCardEntry,
  TAB_SVGS,
  getEntityIconHtml,
  autoTuneLabel,
  updatePerfGovernorPill,
  getRibbonTip,
} from './viewModels.js';
import {
  hideOrFallbackInspector,
  updateInspector,
  type FactionInspectorAction,
  buildFactionInspectorActions,
  renderMapObjectInspector,
} from './inspectorPanel.js';
import {
  rebuildTabGrid,
  updateProductionCards,
  renderBuildInfoCard,
  collectCompletedBuildingSets,
} from './productionGrid.js';
import { updateTacticalStrip, updateCommanderPowers, updateEconomyAndPower, updateRawBadge } from './tacticalStrip.js';
import {
  drawEntityOverlays,
  drawHarvesterTethers,
  drawWaypointAndPatrolPaths,
  drawFloatingPopups,
  drawOrderMarkers,
  drawCampaignObjectivePins,
  drawDoomsdayStrikeReticles,
  drawMapObjectOverlay,
} from './entityOverlays.js';
import {
  updateMonolithSiegeHud,
  updateNomadicCaravanHud,
  updateDoomsdayStack,
  updateWaveTracker,
  updateGauntletHud,
} from './modeIndicators.js';

export class HUDController {
  overlayCanvas: HTMLCanvasElement;
  overlayCtx: CanvasRenderingContext2D | null;
  cb: HudControllerCallbacks;

  activeTab: string;
  readOnlyMode: boolean = false;
  _builtTab: string | null;
  _builtFaction: string | null = null;
  _cards: Map<string, ProductionCardEntry>;

  appEl: HTMLElement | null;
  clockEl: HTMLElement | null;
  alertBtn: HTMLButtonElement | null;
  alertTextEl: HTMLElement | null;
  btnHarv: HTMLButtonElement | null;
  btnSalv: HTMLButtonElement | null;
  btnArmy: HTMLButtonElement | null;
  btnHome: HTMLButtonElement | null;
  harvCountEl: HTMLElement | null;
  salvCountEl: HTMLElement | null;
  armyCountEl: HTMLElement | null;
  orbitalPillEl: HTMLElement | null;
  orbitalTextEl: HTMLElement | null;
  envPillEl: HTMLElement | null;
  envIconEl: HTMLElement | null;
  envTextEl: HTMLElement | null = document.getElementById('env-status-text');
  waveTrackerPillEl: HTMLElement | null = uiById('wave-tracker-pill');
  waveNumEl: HTMLElement | null = uiById('wave-tracker-num');
  wavePhaseEl: HTMLElement | null = uiById('wave-tracker-phase');
  waveTimerEl: HTMLElement | null = uiById('wave-tracker-timer');
  waveProgressEl: HTMLElement | null = uiById('wave-tracker-progress');
  waveFillEl: HTMLElement | null = uiById('wave-tracker-fill');
  waveHostilesEl: HTMLElement | null = uiById('wave-tracker-hostiles');
  waveEventEl: HTMLElement | null = uiById('wave-tracker-event');
  waveScoreEl: HTMLElement | null = uiById('wave-tracker-score');
  waveTelegraphBannerEl: HTMLElement | null = uiById('wave-telegraph-banner');
  waveTelegraphThreatEl: HTMLElement | null = uiById('wave-telegraph-threat');
  waveTelegraphPortalsEl: HTMLElement | null = uiById('wave-telegraph-portals');
  waveTelegraphCompEl: HTMLElement | null = uiById('wave-telegraph-comp');
  doomsdayStackEl: HTMLElement | null = uiById('doomsday-stack');
  doomsdayAlertEl: HTMLElement | null = uiById('doomsday-stack-alert');
  doomsdayRowsEl: HTMLElement | null = uiById('doomsday-stack-rows');
  _doomsdayRowPool: Array<{
    row: HTMLDivElement;
    label: HTMLButtonElement;
    chipsWrap: HTMLElement;
    chips: HTMLButtonElement[];
    idleChip: HTMLSpanElement;
    structKey: string;
  }> = [];
  nomadicPillEl: HTMLElement | null = uiById('nomadic-caravan-pill');
  nomadicStatusEl: HTMLElement | null = uiById('nomadic-caravan-status');
  nomadicFootprintEl: HTMLElement | null = uiById('nomadic-caravan-footprint');
  nomadicActionBtn: HTMLButtonElement | null = uiById('nomadic-action-btn') as HTMLButtonElement | null;
  nomadicActionKeyEl: HTMLElement | null = uiById('nomadic-action-key');
  nomadicActionLabelEl: HTMLElement | null = uiById('nomadic-action-label');
  nomadicIntegrityBarEl: HTMLElement | null = uiById('nomadic-integrity-bar');
  nomadicIntegrityFillEl: HTMLElement | null = uiById('nomadic-integrity-fill');
  nomadicIntegrityTextEl: HTMLElement | null = uiById('nomadic-integrity-text');
  nomadicReserveBarEl: HTMLElement | null = uiById('nomadic-reserve-bar');
  nomadicReserveFillEl: HTMLElement | null = uiById('nomadic-reserve-fill');
  nomadicReserveTextEl: HTMLElement | null = uiById('nomadic-reserve-text');
  _nomadicLocalPeakByAnchor: Map<string, number> = new Map();
  _nomadicLastView: NomadicCaravanViewState | null = null;
  monolithPillEl: HTMLElement | null = uiById('monolith-siege-pill');
  monolithRoleBadgeEl: HTMLElement | null = uiById('monolith-role-badge');
  monolithPhaseBadgeEl: HTMLElement | null = uiById('monolith-phase-badge');
  monolithClockTimerEl: HTMLElement | null = uiById('monolith-clock-timer');
  monolithClockProgressEl: HTMLElement | null = uiById('monolith-clock-progress');
  monolithClockFillEl: HTMLElement | null = uiById('monolith-clock-fill');
  monolithOuterBarEl: HTMLElement | null = uiById('monolith-outer-bar');
  monolithOuterFillEl: HTMLElement | null = uiById('monolith-outer-fill');
  monolithOuterTextEl: HTMLElement | null = uiById('monolith-outer-text');
  monolithKeepBarEl: HTMLElement | null = uiById('monolith-keep-bar');
  monolithKeepFillEl: HTMLElement | null = uiById('monolith-keep-fill');
  monolithKeepTextEl: HTMLElement | null = uiById('monolith-keep-text');
  _monolithLastView: MonolithSiegeViewState | null = null;
  gauntletObjPillEl: HTMLElement | null = uiById('gauntlet-objectives-pill');
  gauntletOpBadgeEl: HTMLElement | null = uiById('gauntlet-op-badge');
  gauntletMedalBadgeEl: HTMLElement | null = uiById('gauntlet-medal-badge');
  gauntletSkydropBadgeEl: HTMLElement | null = uiById('gauntlet-skydrop-badge');
  gauntletClockTimerEl: HTMLElement | null = uiById('gauntlet-clock-timer');
  gauntletObjListEl: HTMLElement | null = uiById('gauntlet-objectives-list');
  gauntletCheckpointsEl: HTMLElement | null = uiById('gauntlet-checkpoints-row');
  gauntletSquadPanelEl: HTMLElement | null = uiById('gauntlet-squad-panel');
  gauntletSquadCountEl: HTMLElement | null = uiById('gauntlet-squad-count');
  btnGauntletSelectAll: HTMLButtonElement | null = uiById('btn-gauntlet-select-all') as HTMLButtonElement | null;
  gauntletSquadListEl: HTMLElement | null = uiById('gauntlet-squad-list');
  buildTabsEl!: HTMLElement | null;
  sidebarFooterEl!: HTMLElement | null;
  powersBarEl: HTMLElement | null = uiById('powers-bar');
  ribbonResourcesEls: HTMLElement[];
  _gauntletObjPool: Array<{
    btn: HTMLButtonElement;
    pri: HTMLSpanElement;
    lbl: HTMLSpanElement;
    prog: HTMLSpanElement;
    sig: string;
  }> = [];
  _gauntletCheckpointPool: Array<{
    btn: HTMLButtonElement;
    dot: HTMLSpanElement;
    lbl: HTMLSpanElement;
    sig: string;
  }> = [];
  _gauntletSquadPool: Array<{
    btn: HTMLButtonElement;
    topRow: HTMLDivElement;
    role: HTMLSpanElement;
    name: HTMLSpanElement;
    status: HTMLSpanElement;
    hpText: HTMLSpanElement;
    barTrack: HTMLDivElement;
    barFill: HTMLDivElement;
    sig: string;
  }> = [];
  _gauntletLastView: GauntletHudViewState | null = null;
  btnTech: HTMLButtonElement | null;
  btnSpeed: HTMLButtonElement | null;
  btnPause: HTMLButtonElement | null;
  btnMute: HTMLButtonElement | null;
  btnMusic: HTMLButtonElement | null;
  btnMusicNext: HTMLButtonElement | null;
  btnMusicPicker: HTMLButtonElement | null;
  musicModeBadge: HTMLElement | null;
  musicTrackTitle: HTMLElement | null;
  musicJukeboxPopover: HTMLElement | null;
  musicJukeboxCount: HTMLElement | null;
  musicJukeboxModeBtn: HTMLButtonElement | null;
  musicJukeboxEq: HTMLElement | null;
  musicJukeboxNowTitle: HTMLElement | null;
  musicJukeboxNowTag: HTMLElement | null;
  btnJukeboxPrev: HTMLButtonElement | null;
  btnJukeboxPlay: HTMLButtonElement | null;
  btnJukeboxNext: HTMLButtonElement | null;
  musicJukeboxVol: HTMLInputElement | null;
  musicJukeboxVolPct: HTMLElement | null;
  musicJukeboxTabs: HTMLElement | null;
  musicJukeboxList: HTMLElement | null;
  _musicCatalog: HudMusicTrack[];
  _jukeboxOpen: boolean;
  _jukeboxFilter: string;
  _lastActiveTrackId: string | null;
  btnSettings: HTMLButtonElement | null;
  btnHelp: HTMLButtonElement | null;
  btnMenu: HTMLButtonElement | null;

  btnPowerEmp: HTMLButtonElement | null;
  powerEmpStatus: HTMLElement | null;
  btnPowerRecon: HTMLButtonElement | null;
  powerReconStatus: HTMLElement | null;
  btnPowerCatalyst: HTMLButtonElement | null;
  powerCatalystStatus: HTMLElement | null;

  modeBanner: HTMLElement | null;
  modeBannerIconEl: HTMLElement | null;
  modeBannerText: HTMLElement | null;
  pauseBanner: HTMLElement | null;
  placementTagEl: HTMLElement | null;
  alertJumpEl: HTMLElement | null;
  alertKeyEl: HTMLElement | null;
  _pointerX: number;
  _pointerY: number;

  debugPanel: HTMLElement | null;
  debugText: HTMLElement | null;

  creditsEl: HTMLElement | null;
  vtxRateEl: HTMLElement | null;
  vtxRawBadgeEl: HTMLElement | null;
  resVtxModEl: HTMLElement | null;
  resAlloyModEl: HTMLElement | null;
  alloyEl: HTMLElement | null;
  alloyRateEl: HTMLElement | null;
  alloyRawBadgeEl: HTMLElement | null;
  popRowEl: HTMLElement | null;
  popValEl: HTMLElement | null;
  popQueuedEl: HTMLElement | null;
  popStorageFillEl: HTMLElement | null;
  resPowerRowEl: HTMLElement | null;
  powerDeltaEl: HTMLElement | null;
  powerBarFillEl: HTMLElement | null;
  storageFillEl: HTMLElement | null;
  storageTextEl: HTMLElement | null;
  alloyStorageFillEl: HTMLElement | null;
  alloyStorageTextEl: HTMLElement | null;
  lowPowerBanner: HTMLElement | null;
  buildInfoCard: HTMLElement | null;
  perfPillEl: HTMLElement | null;
  _activeInfoTrigger: HTMLElement | null;
  _activeInfoMeta: { kind: string; def: HudEntityDef; key?: string } | null;
  _lastSim: HudSimLike | null;
  _cardTooltipCleanups: Array<() => void>;
  _dockTooltipCleanups: Array<() => void>;
  _buffTooltipCleanups: Array<() => void>;

  powerReadoutEl: HTMLElement | null;

  productionGrid: HTMLElement | null;
  btnRepair: HTMLButtonElement | null;
  btnSell: HTMLButtonElement | null;
  btnCancelBuild: HTMLButtonElement | null;

  inspectorCard: HTMLElement | null;
  inspectorEmblem: HTMLElement | null;
  inspectorEmblemCount: HTMLElement | null;
  inspectorName: HTMLElement | null;
  inspectorSub: HTMLElement | null;
  inspectorVet: HTMLElement | null;
  inspectorKills: HTMLElement | null;
  inspectorRad: HTMLElement | null;
  inspectorEmp: HTMLElement | null;
  inspectorPower: HTMLElement | null;
  inspectorHpFill: HTMLElement | null;
  inspectorHpText: HTMLElement | null;
  inspectorHpRow: HTMLElement | null;
  inspectorHpLabel: HTMLElement | null;
  inspectorCargoRow: HTMLElement | null;
  inspectorCargoLabel: HTMLElement | null;
  inspectorCargoFill: HTMLElement | null;
  inspectorCargoText: HTMLElement | null;
  logisticsBays: LogisticsBayStrip | null = null;
  inspectorDroneRow: HTMLElement | null = null;
  inspectorDroneFill: HTMLElement | null = null;
  inspectorDroneText: HTMLElement | null = null;
  _yardProgFillEl: HTMLElement | null;
  _yardProgLabelEl: HTMLElement | null;
  _launchpadProgFillEl: HTMLElement | null;
  _launchpadProgLabelEl: HTMLElement | null;
  inspectorDesc: HTMLElement | null;
  /** Description from the stats block; per-entity notes are appended to it. */
  _inspectorBaseDesc = '';
  inspectorStats: HTMLElement | null;
  inspectorBuffs: HTMLElement | null;
  inspectorHint: HTMLElement | null;
  inspectorSquadStrip: HTMLElement | null;
  inspectorActionsEl: HTMLElement | null;
  _lastStatsKey: string;

  cmdAttackMove: HTMLButtonElement | null;
  cmdBasePatrol: HTMLButtonElement | null;
  cmdPatrol: HTMLButtonElement | null;
  cmdStop: HTMLButtonElement | null;
  cmdPackYard: HTMLButtonElement | null;
  cmdDeployMcv: HTMLButtonElement | null;
  stanceGroup: HTMLElement | null;
  stanceBtns: HTMLButtonElement[];
  cmdReturn: HTMLButtonElement | null;
  cmdRally: HTMLButtonElement | null;
  cmdRepair: HTMLButtonElement | null;
  cmdSell: HTMLButtonElement | null;
  cmdPowerToggle: HTMLButtonElement | null;
  cmdCancelConstruction: HTMLButtonElement | null = null;

  _lastInspectorKey: string;
  _lastSquadKey: string;
  _activeFaction: string = 'ironbloom';
  _factionIcons: Record<string, string> | null;
  _selectedUnfinishedIds: number[];
  _catHeaders: Map<string, HTMLElement>;
  _collapsedCats: Set<string>;
  _expandedLockedCats: Set<string>;
  _compactLockedCats: boolean;
  _compactToggleBtn: HTMLButtonElement | null = null;
  _prereqHighlightTimer: ReturnType<typeof setTimeout> | null = null;
  _keybinds: KeybindMap;
  _domCache: Record<string, unknown>;
  _tabRail: { tabBtn: HTMLElement; name: string; barEl: HTMLElement | null }[] | null = null;

  _mpStatusEl: HTMLElement | null;
  _mpReconnectBtn: HTMLButtonElement | null;
  _chatRoot: HTMLElement | null;
  _chatFeed: HTMLElement | null;
  _chatForm: HTMLFormElement | null;
  _chatInput: HTMLInputElement | null;
  _chatScopeBtn: HTMLButtonElement | null;
  _chatScope: string;
  _chatOpen: boolean;
  _chatFadeTimer: ReturnType<typeof setTimeout> | null;
  _chatMsgSeq: number;
  _expBadgesHost: HTMLElement | null = null;
  _expBadgesEl: HTMLElement | null = null;
  _expActionsEl: HTMLElement | null = null;
  _expActionHandlers: Map<string, () => void> = new Map();
  _lastExpKey: string = '';
  _lastHudSimTick: number = -1;
  _lastCatLockSig: string = '';
  _lastHudUpdateMs: number = 0;
  _lastHudSelKey: string = '';
  _lastProducerTabSelKey: string = '';
  _builtRosterKey: string = '';
  _wasCampaignRosterRestricted: boolean = false;
  _lastBuildInfoKey: string = '';
  _buildInfoVtxChip: HTMLElement | null = null;
  _buildInfoAlloyChip: HTMLElement | null = null;
  _powerFillEls: Map<string, HTMLElement | null> = new Map();
  _lastMapObjKey: string = '';
  _overlaySelectedSet: Set<number> = new Set();
  _inspectorSelectedSet: Set<number> = new Set();
  /** Sim time of the newest hit alert already used to refresh a combat chip. */
  _lastAlertTouchTime = -1;
  _cmdPackKeySpan: HTMLSpanElement | null = null;
  _lastPackTarget = '';
  _cmdPackTextNode: HTMLSpanElement | null = null;
  _cmdPowerLedSpan: HTMLSpanElement | null = null;
  _cmdPowerTextSpan: HTMLSpanElement | null = null;
  _lastPackYardState: boolean | null = null;
  _cmdDeployText: string | null = null;
  _lastPowerToggleOff: boolean | null = null;
  _cachedDialogs: HTMLDialogElement[] | null = null;
  _projScratch: ScreenProjection = { x: 0, y: 0, ndcZ: 0, visible: false };
  _projScratch2: ScreenProjection = { x: 0, y: 0, ndcZ: 0, visible: false };

  expansionHud: ExpansionHud;
  hudV2: HudV2;

  constructor(overlayCanvas: HTMLCanvasElement, callbacks: HudControllerCallbacks = {}) {
    this.overlayCanvas = overlayCanvas;
    this.overlayCtx = overlayCanvas.getContext('2d');
    this.cb = callbacks;

    this.activeTab = 'structures';
    this._builtTab = null;
    this._cards = new Map();

    // Cached DOM refs
    this.appEl = document.getElementById('app');
    this.clockEl = document.getElementById('match-clock');
    this.alertBtn = document.getElementById('alert-ticker') as HTMLButtonElement | null;
    this.alertTextEl = document.getElementById('alert-text');
    this.btnHarv = document.getElementById('btn-harv') as HTMLButtonElement | null;
    this.btnSalv = document.getElementById('btn-salv') as HTMLButtonElement | null;
    this.btnArmy = document.getElementById('btn-army') as HTMLButtonElement | null;
    this.btnHome = document.getElementById('btn-home') as HTMLButtonElement | null;
    this.harvCountEl = document.getElementById('harv-count');
    this.salvCountEl = document.getElementById('salv-count');
    this.armyCountEl = document.getElementById('army-count');
    this.orbitalPillEl = document.getElementById('orbital-status-pill');
    this.orbitalTextEl = document.getElementById('orbital-status-text');
    this.envPillEl = document.getElementById('env-status-pill');
    this.envIconEl = document.getElementById('env-status-icon');
    this._cacheModePills();
    this.ribbonResourcesEls = uiQueryAll<HTMLElement>('.ribbon-resources');
    this._gauntletObjPool = [];
    this._gauntletCheckpointPool = [];
    this._gauntletSquadPool = [];
    this._gauntletLastView = null;
    this.btnTech = uiById('btn-tech') as HTMLButtonElement | null;
    this.btnSpeed = uiById('btn-speed') as HTMLButtonElement | null;
    this.btnPause = uiById('btn-pause') as HTMLButtonElement | null;
    this.btnMute = uiById('btn-mute') as HTMLButtonElement | null;
    this.btnMusic = uiById('btn-music') as HTMLButtonElement | null;
    this.btnMusicNext = uiById('btn-music-next') as HTMLButtonElement | null;
    this.btnMusicPicker = uiById('btn-music-picker') as HTMLButtonElement | null;
    this.musicModeBadge = uiById('music-mode-badge');
    this.musicTrackTitle = uiById('music-title');
    this.musicJukeboxPopover = uiById('music-jukebox-popover');
    this.musicJukeboxCount = uiById('music-jukebox-count');
    this.musicJukeboxModeBtn = uiById('btn-music-mode-toggle') as HTMLButtonElement | null;
    this.musicJukeboxEq = uiById('music-jukebox-eq');
    this.musicJukeboxNowTitle = uiById('music-jukebox-now-title');
    this.musicJukeboxNowTag = uiById('music-jukebox-now-tag');
    this.btnJukeboxPrev = uiById('btn-jukebox-prev') as HTMLButtonElement | null;
    this.btnJukeboxPlay = uiById('btn-jukebox-play') as HTMLButtonElement | null;
    this.btnJukeboxNext = uiById('btn-jukebox-next') as HTMLButtonElement | null;
    this.musicJukeboxVol = uiById('music-jukebox-vol') as HTMLInputElement | null;
    this.musicJukeboxVolPct = uiById('music-jukebox-vol-pct');
    this.musicJukeboxTabs = uiById('music-jukebox-tabs');
    this.musicJukeboxList = uiById('music-jukebox-list');
    this._musicCatalog =
      Array.isArray(callbacks?.musicCatalog) && callbacks.musicCatalog.length > 0
        ? callbacks.musicCatalog.filter((t) => t && t.mood === 'ambient')
        : listAmbientSoundtrackTracks(false);
    this._jukeboxOpen = false;
    this._jukeboxFilter = 'all';
    this._lastActiveTrackId = null;
    this.btnSettings = uiById('btn-settings') as HTMLButtonElement | null;
    this.btnHelp = uiById('btn-help') as HTMLButtonElement | null;
    this.btnMenu = uiById('btn-menu') as HTMLButtonElement | null;

    this.btnPowerEmp = uiById('btn-power-emp') as HTMLButtonElement | null;
    this.powerEmpStatus = uiById('power-emp-status');
    this.btnPowerRecon = uiById('btn-power-recon') as HTMLButtonElement | null;
    this.powerReconStatus = uiById('power-recon-status');
    this.btnPowerCatalyst = uiById('btn-power-catalyst') as HTMLButtonElement | null;
    this.powerCatalystStatus = uiById('power-catalyst-status');

    this.modeBanner = uiById('mode-banner');
    this.modeBannerIconEl = uiById('mode-banner-icon');
    this.modeBannerText = uiById('mode-banner-text');
    this.pauseBanner = uiById('pause-banner');
    this.placementTagEl = uiById('placement-validity-tag');
    this.alertJumpEl = document.getElementById('alert-jump-lbl');
    this.alertKeyEl = document.getElementById('alert-keycap');
    this._pointerX = 480;
    this._pointerY = 360;
    if (typeof document !== 'undefined') {
      document.addEventListener(
        'pointermove',
        (e: PointerEvent) => {
          this._pointerX = e.clientX;
          this._pointerY = e.clientY;
        },
        listenerOptions(this, { passive: true })
      );
    }

    this.debugPanel = document.getElementById('debug-panel');
    this.debugText = document.getElementById('debug-text');

    this.creditsEl = document.getElementById('credits-value');
    this.vtxRateEl = document.getElementById('ribbon-vtx-rate');
    this.vtxRawBadgeEl = document.getElementById('vtx-raw-badge');
    this.resVtxModEl = document.getElementById('res-vtx-mod');
    this.resAlloyModEl = document.getElementById('btn-alloy-market');
    this.alloyEl = document.getElementById('alloy-value');
    this.alloyRateEl = document.getElementById('alloy-rate');
    this.alloyRawBadgeEl = document.getElementById('alloy-raw-badge');
    this.popRowEl = document.getElementById('res-pop-row');
    this.popValEl = document.getElementById('res-pop-val');
    this.popQueuedEl = document.getElementById('pop-queued');
    this.popStorageFillEl = document.getElementById('pop-storage-fill');
    this.resPowerRowEl = document.getElementById('res-power-row');
    this.powerDeltaEl = document.getElementById('power-delta');
    this.powerBarFillEl = document.getElementById('power-bar-fill');
    this.storageFillEl = document.getElementById('storage-fill');
    this.storageTextEl = document.getElementById('storage-text');
    this.alloyStorageFillEl = document.getElementById('alloy-storage-fill');
    this.alloyStorageTextEl = document.getElementById('alloy-storage-text');
    this.lowPowerBanner = document.getElementById('low-power-banner');
    this.buildInfoCard = hudInfoCard(this.appEl);
    this.perfPillEl = this._ensurePerfGovernorPill();
    this._activeInfoTrigger = null;
    this._activeInfoMeta = null;
    this._lastSim = null;
    this._cardTooltipCleanups = [];
    this._dockTooltipCleanups = [];
    this._buffTooltipCleanups = [];

    this.powerReadoutEl = document.getElementById('power-readout');

    this.productionGrid = document.getElementById('production-grid');
    this.btnRepair = document.getElementById('btn-repair') as HTMLButtonElement | null;
    this.btnSell = document.getElementById('btn-sell') as HTMLButtonElement | null;
    this.btnCancelBuild = document.getElementById('btn-cancel-build') as HTMLButtonElement | null;

    // Inspector card
    this.inspectorCard = document.getElementById('inspector-card');
    this.inspectorEmblem = document.getElementById('inspector-emblem');
    this.inspectorEmblemCount = document.getElementById('inspector-emblem-count');
    this.inspectorName = document.getElementById('inspector-name');
    this.inspectorSub = document.getElementById('inspector-sub');
    this.inspectorVet = document.getElementById('inspector-vet');
    this.inspectorKills = document.getElementById('inspector-kills');
    this.inspectorRad = document.getElementById('inspector-rad');
    this.inspectorEmp = document.getElementById('inspector-emp');
    this.inspectorPower = document.getElementById('inspector-power');
    this.inspectorHpFill = document.getElementById('inspector-hp-fill');
    this.inspectorHpText = document.getElementById('inspector-hp-text');
    this.inspectorHpRow = this.inspectorHpFill?.closest<HTMLElement>('.bar-row') || null;
    this.inspectorHpLabel = this.inspectorHpRow?.querySelector<HTMLElement>('.bar-label') || null;
    this.inspectorCargoRow = document.getElementById('inspector-cargo-row');
    this.inspectorCargoLabel = this.inspectorCargoRow?.querySelector<HTMLElement>('.bar-label') || null;
    this.inspectorCargoFill = document.getElementById('inspector-cargo-fill');
    this.inspectorCargoText = document.getElementById('inspector-cargo-text');
    this._yardProgFillEl = null;
    this._yardProgLabelEl = null;
    this._launchpadProgFillEl = null;
    this._launchpadProgLabelEl = null;
    this.inspectorDesc = document.getElementById('inspector-desc');
    this.inspectorStats = document.getElementById('inspector-stats');
    this.inspectorBuffs = document.getElementById('inspector-buffs');
    this.inspectorHint = document.getElementById('inspector-hint');
    this.inspectorSquadStrip = document.getElementById('inspector-squad-strip');
    this.inspectorActionsEl = document.getElementById('inspector-actions');
    this._lastStatsKey = '';

    this.cmdAttackMove = document.getElementById('cmd-attack-move') as HTMLButtonElement | null;
    this.cmdBasePatrol = document.querySelector<HTMLButtonElement>('#cmd-base-patrol');
    this.cmdPatrol = document.getElementById('cmd-patrol') as HTMLButtonElement | null;
    this.cmdStop = document.getElementById('cmd-stop') as HTMLButtonElement | null;
    this.cmdPackYard = document.getElementById('cmd-pack-yard') as HTMLButtonElement | null;
    this.cmdDeployMcv = document.getElementById('cmd-deploy-mcv') as HTMLButtonElement | null;
    this.stanceGroup = document.getElementById('stance-group');
    this.stanceBtns = Array.from(document.querySelectorAll<HTMLButtonElement>('.stance-btn'));
    this.cmdReturn = document.getElementById('cmd-return') as HTMLButtonElement | null;
    this.cmdRally = document.getElementById('cmd-rally') as HTMLButtonElement | null;
    this.cmdRepair = document.getElementById('cmd-repair') as HTMLButtonElement | null;
    this.cmdSell = document.getElementById('cmd-sell') as HTMLButtonElement | null;
    this.cmdPowerToggle = document.getElementById('cmd-power-toggle') as HTMLButtonElement | null;

    this._lastInspectorKey = '';
    this._lastSquadKey = '';
    this._factionIcons = null;
    this._selectedUnfinishedIds = [];
    this._catHeaders = new Map();
    this._collapsedCats = new Set<string>();
    this._expandedLockedCats = new Set<string>();
    this._compactLockedCats = false;
    this._keybinds = { ...DEFAULT_KEYBINDS };
    try {
      const savedCats =
        typeof window !== 'undefined' ? window.localStorage?.getItem('malfuture_collapsed_cats_v1') : null;
      if (savedCats) {
        const parsed = JSON.parse(savedCats) as unknown;
        if (Array.isArray(parsed)) {
          for (const k of parsed) {
            if (typeof k === 'string') this._collapsedCats.add(k);
          }
        }
      }
      const savedCompact =
        typeof window !== 'undefined' ? window.localStorage?.getItem('malfuture_compact_locked_v1') : null;
      if (savedCompact === '1' || savedCompact === 'true') {
        this._compactLockedCats = true;
      }
    } catch {
      // Ignore storage failures
    }
    this._domCache = Object.create(null);

    this._mpStatusEl = null;
    this._mpReconnectBtn = null;
    this._chatRoot = null;
    this._chatFeed = null;
    this._chatForm = null;
    this._chatInput = null;
    this._chatScopeBtn = null;
    this._chatScope = 'all';
    this._chatOpen = false;
    this._chatFadeTimer = null;
    this._chatMsgSeq = 0;

    this.expansionHud = new ExpansionHud({
      callbacks: {
        onUiClick: () => this.cb.onUiClick?.(),
        onDispatchCommand: (cmd, payload) => !this.readOnlyMode && Boolean(this.cb.onDispatchCommand?.(cmd, payload)),
        onCallDropBunker: () => this.cb.onCallDropBunker?.(),
        onCallSkyDrop: () => this.cb.onCallSkyDrop?.(),
        onJumpToTarget: (pos) => this.cb.onJumpToTarget?.(pos),
        onDropCore: (ids) => this.cb.onDropCore?.(ids),
        onEjectGarrison: (gId) => this.cb.onEjectGarrison?.(gId),
        onHackBridge: (sid, bid) => this.cb.onHackBridge?.(sid, bid),
        onInfiltrateLab: (sid, bid) => this.cb.onInfiltrateLab?.(sid, bid),
      },
    });
    this.hudV2 = new HudV2({
      callbacks: {
        onUiClick: () => this.cb.onUiClick?.(),
        onJumpToAlertAt: (x, z) => this.cb.onJumpToAlertAt?.(x, z),
        onLensChange: (lens) => this.cb.onLensChange?.(lens),
        onTradeMarket: (action, amt) => this.cb.onTradeMarket?.(action, amt),
        onActivateDirective: (id) => this.cb.onActivateDirective?.(id),
        onChooseDoctrine: (id) => this.cb.onChooseDoctrine?.(id),
        onSelectGroup: (num) => this.cb.onSelectGroup?.(num),
        onSetDiplomacy: (targetTeam, stance) => this.cb.onSetDiplomacy?.(targetTeam, stance),
        onPostBounty: (targetTeam, amt) => this.cb.onPostBounty?.(targetTeam, amt),
        onSpringSleeper: (ids) => this.cb.onSpringSleeper?.(ids),
        onTriggerLockdown: (id) => this.cb.onTriggerLockdown?.(id),
        onAdvanceWonder: (id) => this.cb.onAdvanceWonder?.(id),
        onSabotageFactory: (sapperId, buildingId) => this.cb.onSabotageFactory?.(sapperId, buildingId),
      },
    });
    if (typeof document !== 'undefined') {
      this.expansionHud.mount({});
      this.hudV2.mount({});
    }
    this._initStaticChrome();
    this._initDynamicInspectorControls();
    this._initMultiplayerChrome();
    this._initStatusChipsClearance();
    this._bindEvents();
    this._bindNativePopovers();
    this._rebuildTabGrid('structures');
  }

  private _cacheModePills(): void {
    this._doomsdayRowPool = [];
    reserveButtonLabels(
      this.nomadicActionLabelEl,
      t('uiHud.nomadic.actionPack', undefined, 'PACK'),
      t('uiHud.nomadic.actionJump', undefined, 'JUMP'),
      t('uiHud.nomadic.actionLost', undefined, 'LOST')
    );
    this._nomadicLocalPeakByAnchor = new Map();
    this._nomadicLastView = null;
    this._monolithLastView = null;
    this.buildTabsEl = typeof document !== 'undefined' ? document.querySelector<HTMLElement>('.build-tabs') : null;
    this.sidebarFooterEl =
      typeof document !== 'undefined' ? document.querySelector<HTMLElement>('.sidebar-footer') : null;
  }

  _ensurePerfGovernorPill(): HTMLButtonElement | null {
    if (typeof document === 'undefined') return null;
    let pill = document.getElementById('hud-perf-pill') as HTMLButtonElement | null;
    if (!pill) {
      const strip = document.getElementById('hud-status-chips') || document.getElementById('tactical-strip');
      if (!strip) return null;
      pill = document.createElement('button');
      pill.type = 'button';
      pill.id = 'hud-perf-pill';
      pill.className = 'ch perf-governor-pill';
      pill.dataset.level = '0';
      pill.hidden = true;
      pill.setAttribute('aria-hidden', 'true');
      const dot = document.createElement('span');
      dot.className = 'perf-pill-dot';
      dot.setAttribute('aria-hidden', 'true');
      const lbl = document.createElement('span');
      lbl.className = 'perf-pill-label';
      lbl.textContent = autoTuneLabel(1);
      pill.append(dot, lbl);
      strip.appendChild(pill);
    }
    return pill;
  }

  /**
   * Updates `#hud-perf-pill` from PerfGovernor relief state.
   */
  updatePerfGovernorPill(state: PerfGovernorState | null | undefined): HTMLElement | null {
    return updatePerfGovernorPill(state, this.perfPillEl);
  }

  _initDynamicInspectorControls(): void {
    // Dynamic DRONES reserve bar row (for Drone Carriers & Drone Hives) right after cargo row
    if (this.inspectorCargoRow && this.inspectorCargoRow.parentElement) {
      const row = document.createElement('div');
      row.id = 'inspector-drone-row';
      row.className = 'bar-row drone-row';
      row.hidden = true;
      row.innerHTML =
        `<span class="bar-label bar-label-drone">${t('uiHud.inspector.drones', undefined, 'DRONES')}</span>` +
        `<div class="bar-track"><div id="inspector-drone-fill" class="bar-fill drone-fill" style="width:100%;"></div></div>` +
        `<span id="inspector-drone-text" class="bar-value">120 / 120</span>`;
      this.inspectorCargoRow.insertAdjacentElement('afterend', row);
      this.logisticsBays = new LogisticsBayStrip();
      row.insertAdjacentElement('afterend', this.logisticsBays.row);
      this.inspectorDroneRow = row;
      this.inspectorDroneFill = row.querySelector('#inspector-drone-fill');
      this.inspectorDroneText = row.querySelector('#inspector-drone-text');
    } else {
      this.inspectorDroneRow = null;
      this.inspectorDroneFill = null;
      this.inspectorDroneText = null;
    }

    // Dynamic CANCEL CONSTRUCTION (75% REFUND) button in inspector command bar
    const cmdBar =
      this.inspectorActionsEl || this.cmdPowerToggle?.parentElement || this.cmdRally?.parentElement || null;
    if (cmdBar) {
      const btn = document.createElement('button');
      btn.id = 'cmd-cancel-construction';
      btn.type = 'button';
      btn.className = 'comic-btn cmd-btn cmd-danger';
      btn.hidden = true;
      btn.textContent = t('uiHud.inspector.cancelConstruction', undefined, 'CANCEL CONSTRUCTION (75% REFUND)');
      btn.addEventListener(
        'click',
        () => {
          if (this._selectedUnfinishedIds.length > 0) {
            this.cb.onCancelConstruction?.([...this._selectedUnfinishedIds]);
          }
        },
        listenerOptions(this)
      );
      cmdBar.appendChild(btn);
      this.cmdCancelConstruction = btn;
    } else {
      this.cmdCancelConstruction = null;
    }
    this._expBadgesHost = this.inspectorPower?.parentElement || null;
    this._expBadgesEl = null;
    if (this._expBadgesHost) {
      const wrap = document.createElement('span');
      wrap.id = 'inspector-exp-badges';
      wrap.className = 'inspector-exp-badges';
      this._expBadgesHost.appendChild(wrap);
      this._expBadgesEl = wrap;
    }
    this._expActionsEl = null;
    if (cmdBar) {
      const aw = document.createElement('span');
      aw.id = 'inspector-exp-actions';
      aw.className = 'inspector-exp-actions';
      cmdBar.appendChild(aw);
      this._expActionsEl = aw;
    }
    this._lastExpKey = '';
  }

  _setText(key: string, el: HTMLElement | null | undefined, val: string): void {
    if (!el || this._domCache[key] === val) return;
    this._domCache[key] = val;
    writeText(el, val);
  }

  _setStyleWidth(key: string, el: HTMLElement | null | undefined, val: string): void {
    if (!el || this._domCache[key] === val) return;
    this._domCache[key] = val;
    el.style.width = val;
  }

  _setStyleHeight(key: string, el: HTMLElement | null | undefined, val: string): void {
    if (!el || this._domCache[key] === val) return;
    this._domCache[key] = val;
    el.style.height = val;
  }

  _setClass(key: string, el: HTMLElement | null | undefined, val: string): void {
    if (!el || this._domCache[key] === val) return;
    this._domCache[key] = val;
    el.className = val;
  }

  _setHidden(key: string, el: HTMLElement | null | undefined, val: unknown): void {
    const b = Boolean(val);
    if (!el || this._domCache[key] === b) return;
    this._domCache[key] = b;
    el.hidden = b;
  }

  /**
   * Notices go to the toast stack, never to the alert button: the alert button shows sim alerts
   * and pings only (#136).
   */
  showToast(message: string, durationMs = 3000, opts: AlertToastOptions = {}): void {
    const text = String(message || '').trim();
    if (!text) return;
    // The LOW POWER banner pinned at the base of the stack already says it: no reminder chip.
    if (opts.family === 'power' && this._domCache.lowPower === false) return;
    this.hudV2?.pushToast?.(text, '', toastToneForMessage(text), durationMs, opts);
  }

  _initMultiplayerChrome(): void {
    if (typeof document === 'undefined') return;

    // 1. Compact P2P status pill inside #hud-status-chips (hidden when offline)
    const strip = document.getElementById('hud-status-chips') || document.getElementById('tactical-strip');
    if (strip && !document.getElementById('hud-mp-status-pill')) {
      const pill = document.createElement('div');
      pill.id = 'hud-mp-status-pill';
      pill.className = 'ch hud-mp-status-pill';
      pill.hidden = true;
      pill.style.display = 'none';
      strip.appendChild(pill);
      this._mpStatusEl = pill;

      const reconnectBtn = document.createElement('button');
      reconnectBtn.id = 'hud-mp-reconnect-btn';
      reconnectBtn.type = 'button';
      reconnectBtn.className = 'ch hud-mp-reconnect-btn';
      reconnectBtn.textContent = t('uiHud.mp.reconnect', undefined, 'RECONNECT');
      reconnectBtn.hidden = true;
      // `.ch` sets display:inline-flex, which beats the [hidden] attribute: start with display:none
      // so offline and AI matches never show it.
      reconnectBtn.style.cssText =
        'display:none;cursor:pointer;margin-left:4px;padding:2px 8px;border:1px solid rgba(126,249,255,0.65);background:rgba(12,30,44,0.92);color:#7ef9ff;font-weight:700;letter-spacing:0.06em;';
      reconnectBtn.addEventListener(
        'click',
        () => {
          this.cb.onUiClick?.();
          this.cb.onReconnect?.();
        },
        listenerOptions(this)
      );
      strip.appendChild(reconnectBtn);
      this._mpReconnectBtn = reconnectBtn;
    }

    // 2. Floating bottom-left P2P chat feed + Enter-to-send input (zero CSS file conflict)
    if (this.appEl && !document.getElementById('hud-mp-chat')) {
      const root = document.createElement('div');
      root.id = 'hud-mp-chat';
      root.style.cssText = [
        'position:fixed',
        'left:14px',
        'bottom:268px',
        'width:310px',
        'z-index:28',
        'display:flex',
        'flex-direction:column',
        'gap:6px',
        'pointer-events:none',
        'transition:opacity 240ms ease',
        'opacity:0',
      ].join(';');

      const feed = document.createElement('div');
      feed.id = 'hud-mp-chat-feed';
      // Newest line sits at the bottom; when lines overflow, the oldest clip at the top and
      // _fitChatFeed drops them, so the latest message is always readable in full.
      feed.style.cssText = [
        'display:flex',
        'flex-direction:column',
        'justify-content:flex-end',
        'gap:3px',
        'max-height:142px',
        'overflow:hidden',
        'padding:0',
      ].join(';');

      const form = document.createElement('form');
      form.id = 'hud-mp-chat-form';
      form.hidden = true;
      form.style.cssText = [
        'display:none',
        'align-items:center',
        'gap:5px',
        'padding:5px 6px',
        'background:rgba(13,17,24,0.92)',
        'border:1px solid rgba(44,246,255,0.65)',
        'border-radius:0',
        'box-shadow:0 6px 20px rgba(0,0,0,0.55)',
        'pointer-events:auto',
      ].join(';');

      const scopeBtn = document.createElement('button');
      scopeBtn.type = 'button';
      scopeBtn.textContent = t('uiHud.chat.scopeAll', undefined, 'ALL');
      reserveButtonLabels(scopeBtn, scopeBtn.textContent, t('uiHud.chat.scopeAlly', undefined, 'ALLY'));
      scopeBtn.title = t('uiHud.chat.scopeToggleTip', undefined, 'Toggle All / Ally chat');
      scopeBtn.style.cssText = [
        'padding:3px 6px',
        'border:1px solid rgba(44,246,255,0.5)',
        'border-radius:0',
        'background:rgba(24,42,56,0.9)',
        'color:#7ef9ff',
        'font:700 10px/1 ui-monospace,monospace',
        'cursor:pointer',
        'flex:0 0 auto',
      ].join(';');
      scopeBtn.addEventListener(
        'click',
        () => {
          this._chatScope = this._chatScope === 'all' ? 'ally' : 'all';
          scopeBtn.textContent =
            this._chatScope === 'ally'
              ? t('uiHud.chat.scopeAlly', undefined, 'ALLY')
              : t('uiHud.chat.scopeAll', undefined, 'ALL');
          scopeBtn.style.color = this._chatScope === 'ally' ? '#8bff54' : '#7ef9ff';
          scopeBtn.style.borderColor = this._chatScope === 'ally' ? 'rgba(139,255,84,0.6)' : 'rgba(44,246,255,0.5)';
          this._chatInput?.focus();
        },
        listenerOptions(this)
      );

      const input = document.createElement('input');
      input.type = 'text';
      input.id = 'hud-mp-chat-input';
      input.maxLength = 160;
      input.autocomplete = 'off';
      input.placeholder = t('uiHud.chat.placeholder', undefined, 'Type a message… (Enter to send, Esc to close)');
      input.style.cssText = [
        'flex:1 1 auto',
        'min-width:0',
        'background:transparent',
        'border:none',
        'outline:none',
        'color:#f1f5f9',
        'font:600 12px/1.3 system-ui,-apple-system,sans-serif',
      ].join(';');

      input.addEventListener(
        'keydown',
        (e) => {
          e.stopPropagation();
          if (e.key === 'Escape') {
            e.preventDefault();
            this.closeChatInput();
          }
        },
        listenerOptions(this)
      );

      form.addEventListener(
        'submit',
        (e) => {
          e.preventDefault();
          const text = input.value.trim();
          input.value = '';
          if (text) {
            this.cb.onSendChat?.(text, this._chatScope);
          }
          this.closeChatInput();
        },
        listenerOptions(this)
      );

      form.append(scopeBtn, input);
      root.append(feed, form);
      this.appEl.appendChild(root);

      this._chatRoot = root;
      this._chatFeed = feed;
      this._chatForm = form;
      this._chatInput = input;
      this._chatScopeBtn = scopeBtn;
    }
  }

  setMultiplayerStatus(info: HudMultiplayerStatus | null = null): void {
    if (!this._mpStatusEl) return;
    if (!info || !info.online) {
      if (this._domCache.mpOnline !== false) {
        this._domCache.mpOnline = false;
        this._mpStatusEl.hidden = true;
        this._mpStatusEl.style.display = 'none';
      }
      if (this._mpReconnectBtn) {
        this._mpReconnectBtn.hidden = true;
        this._mpReconnectBtn.style.display = 'none';
        this._domCache.mpShowReconnect = false;
      }
      return;
    }
    const isReconnecting = Boolean(info.reconnecting);
    const roleTag = isReconnecting
      ? t('uiHud.mp.reconnecting', undefined, 'RECONNECTING')
      : info.connection === 'disconnected'
        ? t('uiHud.mp.disconnected', undefined, 'DISCONNECTED')
        : info.connection === 'stalled'
          ? t('uiHud.mp.stalled', undefined, 'STALLED')
          : info.role === 'host'
            ? t('uiHud.mp.host', undefined, 'HOST')
            : t('uiHud.mp.online', undefined, 'ONLINE');
    const parts = [roleTag];
    if (info.roomCode) parts.push(info.roomCode);
    if (info.role === 'host' && info.maxSlots) {
      parts.push(`${Math.max(1, (info.peerCount || 0) + 1)}/${info.maxSlots}`);
    }
    if (
      !isReconnecting &&
      info.connection !== 'disconnected' &&
      typeof info.rttMs === 'number' &&
      Number.isFinite(info.rttMs) &&
      info.rttMs >= 0
    ) {
      parts.push(`${Math.round(info.rttMs)}ms`);
    }
    const label = parts.join(' · ');
    if (this._domCache.mpOnline !== true) {
      this._domCache.mpOnline = true;
      this._mpStatusEl.hidden = false;
      this._mpStatusEl.style.display = 'inline-flex';
    }
    this._setText('mpStatusLabel', this._mpStatusEl, label);
    if (this._mpReconnectBtn) {
      const showReconnect = info.role === 'guest' && info.connection === 'disconnected' && !isReconnecting;
      if (this._domCache.mpShowReconnect !== showReconnect) {
        this._domCache.mpShowReconnect = showReconnect;
        this._mpReconnectBtn.hidden = !showReconnect;
        this._mpReconnectBtn.style.display = showReconnect ? 'inline-flex' : 'none';
      }
    }
  }

  _renderHudChatLine(line: HTMLElement): void {
    line.replaceChildren();
    const senderColor = line.dataset.senderColor || '#7ef9ff';
    const who = document.createElement('span');
    who.style.color = senderColor;
    who.style.fontWeight = '800';
    who.textContent = line.dataset.senderPrefix || '';

    const orig = line.dataset.originalText || '';
    const trans = line.dataset.translatedText || '';
    const hasTrans = Boolean(trans && trans !== orig);
    const showTrans = Boolean(hasTrans && line.dataset.showTranslated !== '0');

    const body = document.createElement('span');
    body.textContent = showTrans ? trans : orig;
    line.append(who, body);

    if (hasTrans) {
      const src = (line.dataset.sourceLang || 'AI').toUpperCase();
      const tgt = (line.dataset.targetLang || 'EN').toUpperCase();
      const pill = document.createElement('button');
      pill.type = 'button';
      pill.className = `hud-mp-chat-trans-pill ${showTrans ? 'is-translated' : 'is-original'}`;
      pill.dataset.mode = showTrans ? 'translated' : 'original';
      pill.setAttribute('aria-pressed', String(showTrans));
      pill.setAttribute(
        'aria-label',
        showTrans
          ? t(
              'uiHud.chat.transAriaTranslated',
              { src, tgt },
              `Translated from ${src} to ${tgt}. Click to see the original.`
            )
          : t('uiHud.chat.transAriaOriginal', { src }, `Original message in ${src}. Click to see the translation.`)
      );
      pill.title = showTrans
        ? t('uiHud.chat.transTipTranslated', { src, tgt }, `Translated from ${src} to ${tgt} · Click for the original`)
        : t(
            'uiHud.chat.transTipOriginal',
            { src, tgt },
            `Original (${src}) · Click for the translation (${src} → ${tgt})`
          );
      pill.textContent = showTrans ? `[${src}→${tgt}]` : t('uiHud.chat.transOrigPill', { src }, `[ORIG ${src}]`);
      pill.addEventListener(
        'click',
        (e: MouseEvent) => {
          e.stopPropagation();
          line.dataset.showTranslated = line.dataset.showTranslated === '0' ? '1' : '0';
          this._renderHudChatLine(line);
          this._fitChatFeed();
          this._scheduleChatFade();
        },
        listenerOptions(this)
      );
      line.appendChild(pill);
    }
  }

  pushMpChatMessage(msg: HudChatMessage | null | undefined): string | null {
    return this.appendChatMessage(msg);
  }

  appendChatMessage(msg: HudChatMessage | null | undefined): string | null {
    if (!msg || !this._chatFeed || !this._chatRoot) return null;
    const rawId = msg.msgId ?? msg.id;
    const msgId = rawId != null && String(rawId).trim() !== '' ? String(rawId) : `hud-msg-${++this._chatMsgSeq}`;

    const line = document.createElement('div');
    line.className = 'hud-mp-chat-line';
    const isSystem = msg.scope === 'system';
    const isAlly = msg.scope === 'ally';
    const senderColor = isSystem
      ? '#f5c438'
      : isAlly
        ? '#8bff54'
        : typeof msg.senderTeam === 'number' && Number.isFinite(msg.senderTeam) && msg.senderTeam >= 0
          ? getTeamColor(msg.senderTeam).primaryHex
          : '#7ef9ff';

    line.style.cssText = [
      'padding:4px 8px',
      'border-radius:4px',
      'background:rgba(12,16,23,0.78)',
      `border-left:2px solid ${senderColor}`,
      'color:#e2e8f0',
      'font:600 11.5px/1.35 system-ui,-apple-system,sans-serif',
      'word-break:break-word',
      'text-shadow:0 1px 2px rgba(0,0,0,0.8)',
    ].join(';');

    const tag = isSystem
      ? t('uiHud.chat.tagSys', undefined, '[SYS]')
      : isAlly
        ? t('uiHud.chat.tagAlly', undefined, '[ALLY]')
        : '';
    line.dataset.msgId = msgId;
    line.dataset.senderColor = senderColor;
    const defaultSender = t('uiHud.chat.defaultCommander', undefined, 'Commander');
    line.dataset.senderPrefix = isSystem ? `${tag} ` : `${tag ? `${tag} ` : ''}${msg.senderName || defaultSender}: `;
    line.dataset.originalText = String(msg.originalText ?? msg.text ?? '');
    line.dataset.translatedText = String(msg.translatedText ?? '');
    line.dataset.sourceLang = String(msg.sourceLang ?? '');
    line.dataset.targetLang = String(msg.targetLang ?? 'en');
    line.dataset.showTranslated = msg.translatedText ? '1' : '0';

    this._renderHudChatLine(line);
    this._chatFeed.appendChild(line);
    while (this._chatFeed.children.length > 6) {
      (this._chatFeed.firstChild as ChildNode | null)?.remove?.();
    }
    this._fitChatFeed();

    this._chatRoot.style.opacity = '1';
    this._scheduleChatFade();
    return msgId;
  }

  updateMpChatTranslation(msgId: string | number | null | undefined, patch: HudChatTranslationPatch = {}): boolean {
    if (msgId == null || !this._chatFeed) return false;
    const key = String(msgId);
    let targetLine: HTMLElement | null = null;
    for (const child of this._chatFeed.children) {
      const el = child as HTMLElement;
      if (el.dataset?.msgId === key) {
        targetLine = el;
        break;
      }
    }
    if (!targetLine || !patch.translated) return false;
    const orig = patch.original != null ? String(patch.original) : targetLine.dataset.originalText || '';
    const translated = String(patch.translated);
    if (!translated || translated === orig) return false;

    targetLine.dataset.originalText = orig;
    targetLine.dataset.translatedText = translated;
    targetLine.dataset.sourceLang = String(patch.sourceLang || targetLine.dataset.sourceLang || 'AI');
    targetLine.dataset.targetLang = String(patch.targetLang || targetLine.dataset.targetLang || 'EN');
    targetLine.dataset.showTranslated = '1';
    this._renderHudChatLine(targetLine);
    this._fitChatFeed();
    if (this._chatRoot) {
      this._chatRoot.style.opacity = '1';
    }
    this._scheduleChatFade();
    return true;
  }

  /** Drops the oldest chat lines until the rest fit the feed, so no line shows cut off. */
  _fitChatFeed(): void {
    const feed = this._chatFeed;
    if (!feed || typeof feed.clientHeight !== 'number') return;
    const limit = feed.clientHeight;
    if (!(limit > 0)) return;
    while (feed.children.length > 1) {
      const first = feed.firstElementChild as HTMLElement | null;
      const last = feed.lastElementChild as HTMLElement | null;
      if (!first || !last) break;
      const contentHeight = last.offsetTop + last.offsetHeight - first.offsetTop;
      if (!(contentHeight > limit + 1)) break;
      first.remove();
    }
  }

  _scheduleChatFade(): void {
    if (this._chatFadeTimer) clearTimeout(this._chatFadeTimer);
    if (this._chatOpen) return;
    this._chatFadeTimer = setTimeout(() => {
      if (!this._chatOpen && this._chatRoot) {
        this._chatRoot.style.opacity = '0';
      }
    }, 8000);
  }

  toggleChatInput(): void {
    if (this._chatOpen) {
      this.closeChatInput();
    } else {
      this.openChatInput();
    }
  }

  openChatInput(): void {
    if (!this._chatRoot || !this._chatForm || !this._chatInput) return;
    this._chatOpen = true;
    if (this._chatFadeTimer) {
      clearTimeout(this._chatFadeTimer);
      this._chatFadeTimer = null;
    }
    this._chatRoot.style.opacity = '1';
    this._chatForm.hidden = false;
    this._chatForm.style.display = 'flex';
    this._chatInput.focus();
  }

  closeChatInput(): void {
    if (!this._chatForm || !this._chatInput) return;
    this._chatOpen = false;
    this._chatInput.blur();
    this._chatForm.hidden = true;
    this._chatForm.style.display = 'none';
    if (this._chatFeed && this._chatFeed.children.length > 0) {
      this._scheduleChatFade();
    } else if (this._chatRoot) {
      this._chatRoot.style.opacity = '0';
    }
  }

  clearChatHistory(): void {
    this.closeChatInput();
    this._chatFeed?.replaceChildren?.();
    this._chatMsgSeq = 0;
    if (this._chatFadeTimer) {
      clearTimeout(this._chatFadeTimer);
      this._chatFadeTimer = null;
    }
    if (this._chatRoot) {
      this._chatRoot.style.opacity = '0';
    }
  }

  resetForMatch(): void {
    this.clearChatHistory();
    this.hudV2?.resetForMatch?.();
    this._lastAlertTouchTime = -1;
    this._lastHudSimTick = -1;
    this._lastHudSelKey = '';
  }

  _initStaticChrome(): void {
    // Tab icons
    for (const tab of ['structures', 'droids', 'vehicles', 'research']) {
      const el = document.getElementById(`tab-icon-${tab}`);
      if (el) el.innerHTML = TAB_SVGS[tab];
    }
    // The inspector card has no fixed height: publish it so the left intel column ends above it.
    const card = this.inspectorCard;
    if (card && typeof ResizeObserver !== 'undefined') {
      const root = document.documentElement;
      ownObserver(
        this,
        new ResizeObserver(() => {
          const cardZoom = getActiveUiScale();
          const h = card.hidden ? 0 : Math.ceil(card.getBoundingClientRect().height / cardZoom);
          root.style.setProperty('--inspector-card-h', `${h}px`);
        })
      ).observe(card);
    }
  }

  /**
   * The status chips (left 12px) and the mode pill column `#top-left-hud` share the row under the
   * top bar. Online play adds the link pill (and Reconnect), perf relief adds AUTO-TUNE and long
   * weather labels widen the row, so when the chips reach into a column that shows a pill, the
   * column drops below the chips instead of covering them.
   */
  _initStatusChipsClearance(): void {
    if (typeof document === 'undefined' || typeof window === 'undefined' || typeof ResizeObserver === 'undefined') {
      return;
    }
    const chips = document.getElementById('hud-status-chips');
    const column = document.getElementById('top-left-hud');
    const intel = document.getElementById('hud-intel-column');
    if (!chips || !column) return;
    const fit = (): void => {
      column.style.removeProperty('top');
      intel?.style.removeProperty('top');
      const c = chips.getBoundingClientRect();
      if (c.width <= 0 || c.height <= 0) return;
      const t = column.getBoundingClientRect();
      if (t.height > 0 && c.right + 8 > t.left && c.left < t.right && c.top < t.bottom && c.bottom > t.top) {
        // `top` is scaled by the column's own zoom (--hud-scale), so convert back from viewport px.
        const zoom = getActiveUiScale();
        column.style.top = `${Math.ceil((c.bottom + 8) / zoom)}px`;
      }
      if (intel) {
        const ir = intel.getBoundingClientRect();
        if (ir.height > 0 && c.bottom + 6 > ir.top && c.left < ir.right && c.right > ir.left) {
          const izoom = getActiveUiScale();
          intel.style.top = `${Math.ceil((c.bottom + 8) / izoom)}px`;
        }
      }
      const chudRail = document.querySelector<HTMLElement>('.chud-rail');
      if (chudRail && !chudRail.hidden) {
        chudRail.style.removeProperty('top');
        const rr = chudRail.getBoundingClientRect();
        if (rr.height > 0 && c.bottom + 6 > rr.top && c.left < rr.right && c.right > rr.left) {
          const rzoom = getActiveUiScale();
          chudRail.style.top = `${Math.ceil((c.bottom + 8) / rzoom)}px`;
        }
      }
    };
    const ro = ownObserver(this, new ResizeObserver(fit));
    ro.observe(chips);
    ro.observe(column);
    if (intel) ro.observe(intel);
    window.addEventListener('resize', fit, listenerOptions(this));
    // A new --hud-scale (Settings, mid-match) zooms the column without resizing what the
    // ResizeObserver watches, so fit again once the new scale has laid out.
    if (typeof MutationObserver !== 'undefined' && document.documentElement) {
      let scheduled = 0;
      ownCleanup(this, () => {
        if (scheduled) cancelAnimationFrame(scheduled);
      });
      let lastScale = document.documentElement.style.getPropertyValue('--hud-scale');
      ownObserver(
        this,
        new MutationObserver(() => {
          const scale = document.documentElement.style.getPropertyValue('--hud-scale');
          if (scale === lastScale) return;
          lastScale = scale;
          if (!scheduled)
            scheduled = requestAnimationFrame(() => {
              scheduled = 0;
              fit();
            });
        })
      ).observe(document.documentElement, { attributes: true, attributeFilter: ['style'] });
    }
  }

  _bindEvents(): void {
    // Build tabs
    for (const btn of document.querySelectorAll<HTMLElement>('.build-tab')) {
      btn.addEventListener(
        'click',
        () => {
          const tab = btn.dataset.tab;
          if (!tab) return;
          this.setTab(tab);
          this.cb.onUiClick?.();
        },
        listenerOptions(this)
      );
    }

    this.alertBtn?.addEventListener(
      'click',
      () => {
        this.cb.onJumpToAlert?.();
      },
      listenerOptions(this)
    );
    this.btnHome?.addEventListener('click', () => this.cb.onJumpHome?.(), listenerOptions(this));
    this.btnHarv?.addEventListener('click', () => this.cb.onJumpToHarvester?.(), listenerOptions(this));
    this.btnSalv?.addEventListener('click', () => this.cb.onJumpToSalvager?.(), listenerOptions(this));
    this.btnArmy?.addEventListener('click', () => this.cb.onSelectAllArmy?.(), listenerOptions(this));
    this.btnTech?.addEventListener('click', () => this.cb.onOpenTechTree?.(), listenerOptions(this));
    this.btnSettings?.addEventListener('click', () => this.cb.onOpenSettings?.(), listenerOptions(this));
    this.btnSpeed?.addEventListener('click', () => this.cb.onCycleSpeed?.(), listenerOptions(this));
    this.btnPause?.addEventListener('click', () => this.cb.onTogglePause?.(), listenerOptions(this));
    this.btnMute?.addEventListener('click', () => this.cb.onToggleMute?.(), listenerOptions(this));
    this.btnMusic?.addEventListener('click', () => this.cb.onToggleMusic?.(), listenerOptions(this));
    this.btnMusicNext?.addEventListener('click', () => this.cb.onNextTrack?.(), listenerOptions(this));
    this.btnMusicPicker?.addEventListener(
      'click',
      (e: MouseEvent) => {
        if (this.btnMusicPicker?.hasAttribute('popovertarget') && supportsNativePopover(this.musicJukeboxPopover)) {
          return;
        }
        e.stopPropagation();
        this._setJukeboxOpen(!this._jukeboxOpen);
      },
      listenerOptions(this)
    );
    this.musicJukeboxModeBtn?.addEventListener(
      'click',
      (e: MouseEvent) => {
        e.stopPropagation();
        const nextManual = !this._domCache.musicManualMode;
        this.cb.onSetMusicManualMode?.(nextManual);
      },
      listenerOptions(this)
    );
    this.btnJukeboxPrev?.addEventListener(
      'click',
      (e: MouseEvent) => {
        e.stopPropagation();
        this.cb.onPrevTrack?.();
      },
      listenerOptions(this)
    );
    this.btnJukeboxPlay?.addEventListener(
      'click',
      (e: MouseEvent) => {
        e.stopPropagation();
        this.cb.onToggleMusic?.();
      },
      listenerOptions(this)
    );
    this.btnJukeboxNext?.addEventListener(
      'click',
      (e: MouseEvent) => {
        e.stopPropagation();
        this.cb.onNextTrack?.();
      },
      listenerOptions(this)
    );
    this.musicJukeboxVol?.addEventListener(
      'input',
      () => {
        const val = Math.max(0, Math.min(100, Number(this.musicJukeboxVol?.value || 0)));
        this.musicJukeboxVol?.style.setProperty('--v', `${val}%`);
        if (this.musicJukeboxVolPct) {
          this.musicJukeboxVolPct.textContent = `${Math.round(val)}%`;
        }
        this.cb.onMusicVolumeChange?.(val / 100);
      },
      listenerOptions(this)
    );
    const musicJukeboxTabs = this.musicJukeboxTabs;
    musicJukeboxTabs?.addEventListener(
      'click',
      (e: MouseEvent) => {
        const btn = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-mood]');
        if (!btn) return;
        this._jukeboxFilter = btn.dataset.mood || 'all';
        for (const tab of musicJukeboxTabs.querySelectorAll<HTMLElement>('[data-mood]')) {
          const active = tab.dataset.mood === this._jukeboxFilter;
          tab.classList.toggle('is-active', active);
          tab.classList.toggle('on', active);
          tab.setAttribute('aria-selected', String(active));
        }
        this._renderJukeboxList();
      },
      listenerOptions(this)
    );
    this.btnHelp?.addEventListener('click', () => this.cb.onOpenHelp?.(), listenerOptions(this));
    this.btnMenu?.addEventListener('click', () => this.cb.onOpenMenu?.(), listenerOptions(this));
    this.doomsdayRowsEl?.addEventListener(
      'click',
      (e: MouseEvent) => {
        const target = (e.target as HTMLElement | null)?.closest<HTMLElement>(
          '.doomsday-chip[data-revealed="true"], .doomsday-row-team[data-revealed="true"], .doomsday-row[data-revealed="true"]'
        );
        if (target) {
          this.handleDoomsdayTargetClick(target);
        }
      },
      listenerOptions(this)
    );
    this.nomadicActionBtn?.addEventListener(
      'click',
      (e: MouseEvent) => {
        e.stopPropagation();
        this.handleNomadicActionClick();
      },
      listenerOptions(this)
    );
    this.nomadicPillEl?.addEventListener(
      'click',
      () => {
        this.handleNomadicPillJump();
      },
      listenerOptions(this)
    );
    this.monolithPillEl?.addEventListener(
      'click',
      () => {
        this.handleMonolithPillJump();
      },
      listenerOptions(this)
    );
    const onJumpCoordClick = (e: MouseEvent) => {
      const btn = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-jump-x]');
      if (!btn) return;
      const x = Number(btn.dataset.jumpX);
      const z = Number(btn.dataset.jumpZ);
      if (Number.isFinite(x) && Number.isFinite(z)) {
        this.cb.onUiClick?.();
        this.cb.onJumpToTarget?.({ x, z });
      }
    };
    this.gauntletObjListEl?.addEventListener('click', onJumpCoordClick, listenerOptions(this));
    this.gauntletCheckpointsEl?.addEventListener('click', onJumpCoordClick, listenerOptions(this));
    this.gauntletSquadListEl?.addEventListener(
      'click',
      (e: MouseEvent) => {
        const btn = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-unit-id]');
        if (!btn) return;
        const uid = Number(btn.dataset.unitId);
        if (Number.isFinite(uid)) {
          this.handleGauntletSquadUnitClick(uid);
        }
      },
      listenerOptions(this)
    );
    this.btnGauntletSelectAll?.addEventListener(
      'click',
      () => {
        this.cb.onUiClick?.();
        this.cb.onSelectAllArmy?.();
      },
      listenerOptions(this)
    );

    this.btnPowerEmp?.addEventListener(
      'click',
      () => this._handlePowerClick('emp_shockwave', this.btnPowerEmp),
      listenerOptions(this)
    );
    this.btnPowerRecon?.addEventListener(
      'click',
      () => this._handlePowerClick('recon_sweep', this.btnPowerRecon),
      listenerOptions(this)
    );
    this.btnPowerCatalyst?.addEventListener(
      'click',
      () => this._handlePowerClick('catalyst_strike', this.btnPowerCatalyst),
      listenerOptions(this)
    );

    this.btnRepair?.addEventListener('click', () => this.cb.onToggleRepairMode?.(), listenerOptions(this));
    this.btnSell?.addEventListener('click', () => this.cb.onToggleSellMode?.(), listenerOptions(this));
    this.btnCancelBuild?.addEventListener('click', () => this.cb.onCancelActiveQueue?.(), listenerOptions(this));

    this.cmdAttackMove?.addEventListener('click', () => this.cb.onCommandAttackMove?.(), listenerOptions(this));
    this.cmdBasePatrol?.addEventListener(
      'click',
      () => {
        this.cb.onCommandBasePatrol?.(this.cmdBasePatrol?.getAttribute('aria-pressed') === 'false');
      },
      listenerOptions(this)
    );
    this.cmdPatrol?.addEventListener('click', () => this.cb.onCommandPatrol?.(), listenerOptions(this));
    this.cmdStop?.addEventListener('click', () => this.cb.onCommandStop?.(), listenerOptions(this));
    this.cmdPackYard?.addEventListener('click', () => this.cb.onPackYard?.(), listenerOptions(this));
    this.cmdDeployMcv?.addEventListener('click', () => this.cb.onDeployMcv?.(), listenerOptions(this));
    for (const btn of this.stanceBtns) {
      btn.addEventListener(
        'click',
        () => {
          const stance = btn.dataset.stance;
          if (stance) this.cb.onCommandStance?.(stance);
        },
        listenerOptions(this)
      );
    }
    this.cmdReturn?.addEventListener('click', () => this.cb.onCommandReturnCargo?.(), listenerOptions(this));
    this.cmdRally?.addEventListener('click', () => this.cb.onCommandRallyMode?.(), listenerOptions(this));
    this.cmdRepair?.addEventListener('click', () => this.cb.onCommandRepair?.(), listenerOptions(this));
    this.cmdSell?.addEventListener('click', () => this.cb.onCommandSell?.(), listenerOptions(this));
    this.cmdPowerToggle?.addEventListener('click', () => this.cb.onCommandPowerToggle?.(), listenerOptions(this));
  }

  _bindNativePopovers(): void {
    if (typeof document === 'undefined') return;

    // 1. Soundtrack Jukebox native `popover="auto"` + `popovertarget`
    const jukeboxPopover = this.musicJukeboxPopover;
    if (jukeboxPopover) {
      jukeboxPopover.setAttribute('popover', 'auto');
      jukeboxPopover.removeAttribute('hidden');
      if (this.btnMusicPicker) {
        this.btnMusicPicker.setAttribute('popovertarget', 'music-jukebox-popover');
        ownCleanup(this, wirePopoverAria(this.btnMusicPicker, jukeboxPopover, { kind: 'dialog' }));
      }
      jukeboxPopover.addEventListener(
        'beforetoggle',
        (e: Event) => {
          const toggleEvt = e as ToggleEvent;
          if (toggleEvt.newState === 'open') {
            this._renderJukeboxList();
            if (!supportsAnchorPositioning() && this.btnMusicPicker) {
              positionAnchoredFallback(this.btnMusicPicker, jukeboxPopover, {
                placement: 'bottom-end',
                gap: 6,
              });
            }
          }
        },
        listenerOptions(this, { capture: true })
      );
      jukeboxPopover.addEventListener(
        'toggle',
        (e: Event) => {
          const toggleEvt = e as ToggleEvent;
          const open = toggleEvt.newState ? toggleEvt.newState === 'open' : isPopoverOpen(jukeboxPopover);
          this._jukeboxOpen = open;
          if (open) {
            this._renderJukeboxList();
          }
        },
        listenerOptions(this, { capture: true })
      );

      if (!supportsNativePopover(jukeboxPopover)) {
        document.addEventListener(
          'click',
          (e: MouseEvent) => {
            if (!this._jukeboxOpen) return;
            const target = e.target as Node | null;
            if ((target && jukeboxPopover.contains(target)) || (target && this.btnMusicPicker?.contains(target))) {
              return;
            }
            this._setJukeboxOpen(false);
          },
          listenerOptions(this)
        );
        document.addEventListener(
          'keydown',
          (e: KeyboardEvent) => {
            if (e.key === 'Escape' && this._jukeboxOpen) {
              this._setJukeboxOpen(false);
            }
          },
          listenerOptions(this)
        );
      }
    }

    // 2. Build Info Card (`popover="hint"`) shared across Production Cards & Tactical Dock buttons
    const buildInfoCard = this.buildInfoCard;
    if (buildInfoCard) {
      buildInfoCard.setAttribute('popover', 'hint');
      if (!buildInfoCard.hasAttribute('role')) {
        buildInfoCard.setAttribute('role', 'tooltip');
      }
      buildInfoCard.addEventListener(
        'toggle',
        (e: Event) => {
          const toggleEvt = e as ToggleEvent;
          if (toggleEvt.newState === 'closed') {
            this._activeInfoTrigger = null;
            this._activeInfoMeta = null;
          }
        },
        listenerOptions(this, { capture: true })
      );

      const dockEntries: Array<{ btn: HTMLElement | null; kind: string; def: HudEntityDef; key?: string }> = [
        { btn: this.btnPowerEmp, kind: 'power', def: POWERS.emp_shockwave as unknown as HudEntityDef, key: 'X' },
        { btn: this.btnPowerRecon, kind: 'power', def: POWERS.recon_sweep as unknown as HudEntityDef, key: 'V' },
        {
          btn: this.btnPowerCatalyst,
          kind: 'power',
          def: POWERS.catalyst_strike as unknown as HudEntityDef,
          key: 'C',
        },
        {
          btn: this.btnHome,
          kind: 'dock',
          def: {
            id: 'dock_home',
            name: t('uiHud.dock.home.name', undefined, 'Jump to Headquarters'),
            key: 'H',
            tierText: 'HOTKEY [H]',
            desc: t('uiHud.dock.home.desc', undefined, 'Centers the camera on your main Construction Yard or MCV.'),
          } as unknown as HudEntityDef,
        },
        {
          btn: this.btnHarv,
          kind: 'dock',
          def: {
            id: 'dock_harv',
            name: t('uiHud.dock.harv.name', undefined, 'Cycle Harvesters'),
            key: 'I',
            tierText: 'HOTKEY [I]',
            desc: t(
              'uiHud.dock.harv.desc',
              undefined,
              'Selects the next active Vitrix Harvester and centers the camera on it.'
            ),
          } as unknown as HudEntityDef,
        },
        {
          btn: this.btnSalv,
          kind: 'dock',
          def: {
            id: 'dock_salv',
            name: t('uiHud.dock.cycleHarvTitle', { harv: UNITS.salvager.name }, `Cycle ${UNITS.salvager.name}s`),
            key: '⇧I',
            tierText: 'HOTKEY [⇧I]',
          } as unknown as HudEntityDef,
        },
        {
          btn: this.btnArmy,
          kind: 'dock',
          def: {
            id: 'dock_army',
            name: t('uiHud.dock.army.name', undefined, 'Select Combat Army'),
            key: 'F',
            tierText: 'HOTKEY [F]',
            desc: t('uiHud.dock.army.desc', undefined, 'Selects all your combat droids, vehicles and aircraft.'),
          } as unknown as HudEntityDef,
        },
      ];

      for (const entry of dockEntries) {
        if (!entry.btn || !entry.def) continue;
        const entryKey = entry.key || (entry.def.key as string) || '';
        const cleanup = attachFallbackTooltip(
          entry.btn,
          buildInfoCard,
          () => {
            this._activeInfoTrigger = entry.btn;
            const liveKey = this._getHotkeyForDefId(entry.def.id) || entryKey;
            this._activeInfoMeta = { kind: entry.kind, def: entry.def, key: liveKey };
            this._renderBuildInfoCard(entry.kind, entry.def, this._lastSim, liveKey);
          },
          { placement: 'top', gap: 10 }
        );
        this._dockTooltipCleanups.push(cleanup);
      }
    }

    // 3. Performance Governor pill (`#hud-perf-pill`) tooltip via `#build-info-card`
    if (this.perfPillEl && this.buildInfoCard) {
      ownCleanup(
        this,
        attachFallbackTooltip(
          this.perfPillEl,
          this.buildInfoCard,
          (trigger, popover) => {
            const tip =
              trigger.dataset.tooltip ||
              t('uiHud.perf.nominalTooltip', undefined, 'The game is running at your full graphics settings.');
            const lvl = Number(trigger.dataset.level || 0);
            const title =
              lvl > 0
                ? autoTuneLabel(Number(document.body.dataset.perfLevel || lvl))
                : t('uiHud.perf.governorTitle', undefined, 'PERFORMANCE GOVERNOR');
            this._renderSimpleTooltip(popover, title, tip, lvl >= 2 ? 'crit' : lvl === 1 ? 'warn' : 'info');
          },
          { placement: 'bottom', gap: 8 }
        )
      );
    }

    // 4. Ribbon controls and resource modules: the tooltip plate replaces native `title`.
    //    Each trigger carries `data-tip`, an optional `data-tip-detail` (live values) and
    //    `data-tip-keys` (rendered as keycaps, never as a sentence).
    if (this.buildInfoCard) {
      for (const el of document.querySelectorAll<HTMLElement>('#tactical-strip [data-tip]')) {
        ownCleanup(
          this,
          attachFallbackTooltip(
            el,
            this.buildInfoCard,
            (trigger, popover) => {
              const tip = getRibbonTip(trigger.dataset);
              this._renderSimpleTooltip(popover, tip.title, tip.detail, 'info', tip.keys);
            },
            { placement: 'bottom', gap: 8 }
          )
        );
      }
    }
  }

  _renderSimpleTooltip(
    popoverEl: HTMLElement | null,
    title: string,
    body: string,
    tone = 'info',
    keys: readonly string[] = []
  ): void {
    if (!popoverEl) return;
    presentInfoCard(popoverEl, 'simple');
    popoverEl.dataset.tone = tone;
    popoverEl.replaceChildren();
    const hdr = document.createElement('div');
    hdr.className = 'hud-tip-title';
    hdr.textContent = String(title || t('uiHud.tooltip.infoFallback', undefined, 'INFO'));
    for (const key of keys) {
      const cap = document.createElement('span');
      cap.className = 'k hud-tip-key';
      cap.textContent = key;
      hdr.append(cap);
    }
    popoverEl.append(hdr);
    if (body) {
      const desc = document.createElement('div');
      desc.className = 'hud-tip-body';
      desc.textContent = String(body);
      popoverEl.append(desc);
    }
  }

  setKeybinds(keybinds: Partial<KeybindMap> | null | undefined): void {
    this._keybinds = normalizeKeybindMap(keybinds);
    this.hudV2?.setKeybinds?.(this._keybinds);
    const kb = this._keybinds;
    if (typeof document !== 'undefined') {
      const setBadge = (sel: string, code: string) => {
        const el = document.querySelector<HTMLElement>(sel);
        if (el) el.textContent = formatKeyCodeLabel(code);
      };
      setBadge('#alert-keycap', kb.jumpAlert);
      setBadge('.pause-keycap', kb.pauseAlt);
      setBadge('#cmd-attack-move .cmd-key', kb.attackMove);
      setBadge('#cmd-stop .cmd-key', kb.stop);
      setBadge('#cmd-pack-yard .cmd-key', kb.packDeploy);
      setBadge('#cmd-deploy-mcv .cmd-key', kb.packDeploy);
      setBadge('#nomadic-action-key', kb.packDeploy);
      setBadge('#btn-home .k', kb.homeYard);
      setBadge('#btn-harv .k', kb.harvester);
      const salvKey = document.querySelector<HTMLElement>('#btn-salv .k');
      if (salvKey) salvKey.textContent = this._getHotkeyForDefId('dock_salv');
      setBadge('#btn-army .k', kb.selectAllArmy);
      setBadge('#btn-gauntlet-select-all .k', kb.selectAllArmy);
      setBadge('#btn-power-emp .power-key', kb.powerEmp);
      setBadge('#btn-power-recon .power-key', kb.powerRecon);
      setBadge('#btn-power-catalyst .power-key', kb.powerCatalyst);
      setBadge('#btn-tech .cmd-key', kb.techTree);

      // Titles and shortcut attributes that name a key follow the bindings too.
      const setTitle = (sel: string, text: string) => {
        const el = document.querySelector<HTMLElement>(sel);
        if (el) el.title = text;
      };
      setTitle(
        '#cmd-attack-move',
        t(
          'uiHud.cmd.attackMoveTitle',
          { key: formatKeyCodeLabel(kb.attackMove) },
          `Attack-Move (${formatKeyCodeLabel(kb.attackMove)})`
        )
      );
      setTitle(
        '#cmd-stop',
        t('uiHud.cmd.stopTitle', { key: formatKeyCodeLabel(kb.stop) }, `Stop (${formatKeyCodeLabel(kb.stop)})`)
      );
      setTitle(
        '#cmd-pack-yard',
        t(
          'uiHud.cmd.packYardTitle',
          { key: formatKeyCodeLabel(kb.packDeploy) },
          `Pack into Mobile MCV (${formatKeyCodeLabel(kb.packDeploy)})`
        )
      );
      setTitle(
        '#cmd-deploy-mcv',
        t(
          'uiHud.cmd.deployMcvTitle',
          { key: formatKeyCodeLabel(kb.packDeploy) },
          `Deploy MCV (${formatKeyCodeLabel(kb.packDeploy)})`
        )
      );
      setTitle(
        '#btn-tech',
        t(
          'uiHud.cmd.techTreeTitle',
          { key: formatKeyCodeLabel(kb.techTree) },
          `Open the Tech Tree (${formatKeyCodeLabel(kb.techTree)})`
        )
      );
      setTitle(
        '#btn-gauntlet-select-all',
        t(
          'uiHud.cmd.selectAllSquadTitle',
          { key: formatKeyCodeLabel(kb.selectAllArmy) },
          `Select All Squad Units (${formatKeyCodeLabel(kb.selectAllArmy)})`
        )
      );
      document.getElementById('nomadic-action-btn')?.setAttribute('data-tip-keys', formatKeyCodeLabel(kb.packDeploy));
      document.getElementById('alert-ticker')?.setAttribute('aria-keyshortcuts', keyCodeToAriaShortcut(kb.jumpAlert));
      document.getElementById('btn-voice-ptt')?.setAttribute('data-tip-keys', formatKeyCodeLabel(kb.voicePtt));
      document
        .getElementById('btn-pause')
        ?.setAttribute('data-tip-keys', `${formatKeyCodeLabel(kb.pauseAlt)} ${formatKeyCodeLabel(kb.pause)}`);
      document.getElementById('btn-music')?.setAttribute('data-tip-keys', formatKeyCodeLabel(kb.muteMusic));
      document.getElementById('btn-mute')?.setAttribute('data-tip-keys', formatKeyCodeLabel(kb.muteSfx));
      document.getElementById('btn-settings')?.setAttribute('data-tip-keys', formatKeyCodeLabel(kb.settings));
    }
    if (this._cmdPackKeySpan) {
      this._cmdPackKeySpan.textContent = formatKeyCodeLabel(kb.packDeploy);
    }
    this._lastExpKey = '';
    this._lastBuildInfoKey = '';
    this.setFactionTheme(this._activeFaction);
  }

  _getHotkeyForDefId(defId: string): string {
    const kb = this._keybinds || DEFAULT_KEYBINDS;
    switch (defId) {
      case 'dock_home':
        return formatKeyCodeLabel(kb.homeYard);
      case 'dock_harv':
        return formatKeyCodeLabel(kb.harvester);
      case 'dock_salv':
        return `⇧${formatKeyCodeLabel(kb.harvester)}`;
      case 'dock_army':
        return formatKeyCodeLabel(kb.selectAllArmy);
      case 'emp_shockwave':
        return formatKeyCodeLabel(kb.powerEmp);
      case 'recon_sweep':
        return formatKeyCodeLabel(kb.powerRecon);
      case 'catalyst_strike':
        return formatKeyCodeLabel(kb.powerCatalyst);
      default:
        return '';
    }
  }

  private _handlePowerClick(powerId: string, btn: HTMLButtonElement | null): void {
    if (this._lastSim) {
      const playerTeam = this._lastSim.localTeam ?? this._lastSim.playerTeam ?? 0;
      const rosterView = getCampaignHudRosterView(
        this._lastSim as unknown as CampaignRosterSimLike,
        playerTeam,
        this._lastSim.teams?.[playerTeam]?.faction || this._activeFaction
      );
      if (rosterView.restricted && !rosterView.visiblePowers.includes(powerId as CampaignPowerId)) {
        return;
      }
    }
    if (btn?.classList.contains('lk') && this._lastSim) {
      const def = (POWERS as Record<string, PowerDef | undefined>)[powerId];
      const playerTeam = this._lastSim.localTeam ?? this._lastSim.playerTeam ?? 0;
      const team = this._lastSim.teams?.[playerTeam] || {};
      const lowPowerBlocked =
        powerId === 'catalyst_strike' &&
        Boolean(team.lowPower) &&
        Boolean((def?.prereq || []).every((p) => this._lastSim?.hasPrereqs?.(playerTeam, [p])));
      this._guideMissingPrerequisite(this._lastSim, 'power', powerId, def?.prereq || [], lowPowerBlocked);
      return;
    }
    this.cb.onActivatePower?.(powerId);
  }

  _guideMissingPrerequisite(
    sim: HudSimLike,
    targetKind: 'building' | 'unit' | 'research' | 'power',
    targetId: string,
    prereqs: readonly string[],
    lowPowerBlocked = false
  ): void {
    const playerTeam = sim.localTeam ?? sim.playerTeam ?? 0;
    const team = sim.teams?.[playerTeam] || {};
    const factionId = team.faction || this._activeFaction || 'ironbloom';

    if (lowPowerBlocked) {
      // A terse status naming this faction's power plant; the highlighted card shows what to build.
      const plantName = (getDefName(BUILDINGS.power, factionId) || 'Power Plant').toUpperCase();
      this._highlightDockCard(
        'building',
        'power',
        t('uiHud.prereq.lowPowerPlant', { plant: plantName }, `LOW POWER · ${plantName}`)
      );
      return;
    }

    const ownedTypes = new Set<string>();
    for (const b of sim.buildings || []) {
      if (b && !b.dead && b.hp > 0 && b.team === playerTeam) {
        ownedTypes.add(b.type);
      }
    }
    const isResDone = (id: string): boolean => isTeamResearchDone(sim, playerTeam, team, id);

    const missingId = prereqs.find((p) => !ownedTypes.has(p) && !isResDone(p)) || null;
    if (!missingId) {
      if (targetKind === 'unit' && targetId === 'leviathan' && commandCoreOffer(sim, playerTeam).coreId === null) {
        this.showToast(t('uiHud.ascendance.needCore', undefined, 'Need 1 Core'), 2400);
      } else if (targetKind === 'power') {
        this.cb.onOpenTechTree?.(targetId);
      }
      return;
    }

    const bDef = (BUILDINGS as Record<string, HudEntityDef | undefined>)[missingId];
    const rDef = (RESEARCH as Record<string, HudEntityDef | undefined>)[missingId];
    const reqDef = bDef || rDef;
    const reqKind: 'building' | 'research' | null = bDef ? 'building' : rDef ? 'research' : null;
    const reqName = reqDef ? getDefName(reqDef, factionId) : missingId.toUpperCase();
    const reqPrereqs: string[] = reqDef?.prereq || [];
    const reqUnlocked = reqPrereqs.every((p) => ownedTypes.has(p) || isResDone(p));

    if (reqKind && reqUnlocked && (reqKind === 'research' || reqDef?.buildable !== false)) {
      this._highlightDockCard(reqKind, missingId, t('uiHud.prereq.requires', { name: reqName }, `Requires ${reqName}`));
      return;
    }

    const guideRoster = getCampaignHudRosterView(sim as unknown as CampaignRosterSimLike, playerTeam, factionId);
    if (guideRoster.restricted && !guideRoster.showTechTreeButton) {
      if (reqKind) {
        this._highlightDockCard(
          reqKind,
          missingId,
          t('uiHud.prereq.requires', { name: reqName }, `Requires ${reqName}`)
        );
      }
      return;
    }

    this.cb.onOpenTechTree?.(missingId);
  }

  private _highlightDockCard(kind: 'building' | 'research', id: string, toastMsg: string): void {
    this.revealProductionCard(kind, id, kind === 'research' ? 'research' : 'structures', true);
    this.showToast(toastMsg, 2400);
  }

  revealProductionCard(kind: 'building' | 'unit' | 'research', id: string, targetTab: string, focus = false): void {
    if (this.activeTab !== targetTab) {
      this.setTab(targetTab);
    }
    const entry = this._cards.get(`${kind}:${id}`);
    if (entry?.btn) {
      const catKey = entry.btn.dataset.catKey;
      if (catKey && entry.btn.classList.contains('is-cat-collapsed')) {
        this._collapsedCats.delete(catKey);
        this._expandedLockedCats.add(catKey);
        const hdr = this.productionGrid?.querySelector<HTMLElement>(`.prod-cat-header[data-cat-key="${catKey}"]`);
        hdr?.classList.remove('is-collapsed');
        hdr?.setAttribute('aria-expanded', 'true');
        for (const card of this.productionGrid?.querySelectorAll<HTMLElement>('.prod-card') || []) {
          if (card.dataset.catKey === catKey) card.classList.remove('is-cat-collapsed');
        }
      }
      for (const c of this._cards.values()) {
        c.btn.classList.remove('is-prereq-highlight');
      }
      entry.btn.classList.add('is-prereq-highlight');
      entry.btn.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
      // Pointer focus opens the card tooltip over the coach. Keep keyboard navigation intact.
      if (focus || document.activeElement?.matches?.(':focus-visible')) entry.btn.focus?.({ preventScroll: true });
      if (this._prereqHighlightTimer) clearTimeout(this._prereqHighlightTimer);
      this._prereqHighlightTimer = setTimeout(() => {
        entry.btn.classList.remove('is-prereq-highlight');
        this._prereqHighlightTimer = null;
      }, 2400);
    }
  }

  /** Updates the tooltip of each built inspector action button in place, so a hovered button keeps its node. */
  _syncExpActionTitles(
    actions: readonly { id: string; title?: string; accentCyan?: boolean; disabled?: boolean }[]
  ): void {
    const host = this._expActionsEl;
    if (!host) return;
    for (const a of actions) {
      const btn = host.querySelector<HTMLButtonElement>(`button[data-action-id="${a.id}"]`);
      if (!btn) continue;
      const title = a.title || '';
      if (btn.title !== title) btn.title = title;
      if (btn.style && a.accentCyan !== undefined) {
        const cyanOn = Boolean(a.accentCyan && !a.disabled);
        btn.style.background = cyanOn ? '#2be8ff' : '';
        btn.style.color = cyanOn ? '#06121a' : '';
        btn.style.borderColor = cyanOn ? '#2be8ff' : '';
      }
    }
  }

  triggerInspectorAction(actionId: string): boolean {
    if (!this._expActionsEl || this.readOnlyMode) return false;
    const btn = this._expActionsEl.querySelector<HTMLButtonElement>(`button[data-action-id="${actionId}"]`);
    if (!btn || btn.disabled || btn.hidden) return false;
    btn.click();
    return true;
  }

  setFactionTheme(factionId: string): void {
    const resolved = factionId || 'ironbloom';
    this._activeFaction = resolved;
    const pal = PALETTE.factions[resolved as FactionId] || PALETTE.factions.ironbloom;
    document.documentElement.style.setProperty('--faction-primary', pal.primaryHex);
    document.documentElement.style.setProperty('--faction-secondary', pal.secondaryHex);

    for (const btn of document.querySelectorAll<HTMLElement>('.build-tab')) {
      const tabId = btn.dataset.tab || '';
      const lbl = btn.querySelector<HTMLElement>('.tab-label');
      if (lbl && tabId) {
        lbl.textContent = getUiTabLabel(tabId, resolved);
      }
    }

    const yardName = getDefName(BUILDINGS.yard, resolved) || 'Construction Yard';
    const harvName = getDefName(UNITS.harvester, resolved) || 'Harvester';
    const kb = this._keybinds || DEFAULT_KEYBINDS;
    if (this.btnHome) {
      this.btnHome.removeAttribute('title');
      this.btnHome.setAttribute(
        'aria-label',
        t(
          'uiHud.dock.jumpToYardAria',
          { yard: yardName, key: formatKeyCodeLabel(kb.homeYard) },
          `Jump to ${yardName} (${formatKeyCodeLabel(kb.homeYard)})`
        )
      );
    }
    const salvName = getDefName(UNITS.salvager, resolved) || 'Salvage Crawler';
    const harvKey = formatKeyCodeLabel(kb.harvester);
    for (const [btn, harv, key] of [
      [this.btnHarv, harvName, harvKey],
      [this.btnSalv, salvName, `Shift+${harvKey}`],
    ] as const) {
      btn?.removeAttribute('title');
      btn?.setAttribute('aria-label', t('uiHud.dock.cycleHarvAria', { harv, key }, `Cycle ${harv}s (${key})`));
    }
    const mcvName = getDefName(UNITS.mcv, resolved) || 'MCV';
    const refineryName = getDefName(BUILDINGS.refinery, resolved) || 'Refinery';
    const packKey = formatKeyCodeLabel(kb.packDeploy);
    if (this.cmdPackYard) {
      this.cmdPackYard.title = t(
        'uiHud.cmd.packFactionYardTitle',
        { yard: yardName, mcv: mcvName, key: packKey },
        `Pack ${yardName} into ${mcvName} (${packKey})`
      );
    }
    if (this.cmdDeployMcv) {
      this.cmdDeployMcv.title = t(
        'uiHud.cmd.deployFactionMcvTitle',
        { mcv: mcvName, yard: yardName, key: packKey },
        `Deploy ${mcvName} on a clear 4×4 patch to set up ${yardName} (${packKey})`
      );
    }
    if (this.cmdReturn) {
      this.cmdReturn.title = t(
        'uiHud.cmd.returnCargoTitle',
        { refinery: refineryName },
        `Return cargo to ${refineryName}`
      );
    }

    const syncPowerButtonMeta = (btn: HTMLButtonElement | null, powerId: string, hotkey: string): void => {
      if (!btn) return;
      const def = (POWERS as Record<string, PowerDef>)[powerId];
      if (!def) return;
      const nameEl = btn.querySelector<HTMLElement>('.power-name');
      if (nameEl) nameEl.textContent = getDefShort(def, resolved).toUpperCase();
      btn.removeAttribute('title');
      // The visible content (name, key, LOCKED / cooldown status) stays the accessible name, so state changes
      // are read; the full name and description go in a description instead.
      btn.removeAttribute('aria-label');
      const descId = `${btn.id || powerId}-desc`;
      let descEl = btn.querySelector<HTMLElement>(`#${descId}`);
      if (!descEl) {
        descEl = document.createElement('span');
        descEl.id = descId;
        descEl.hidden = true;
        btn.appendChild(descEl);
      }
      descEl.textContent = `${getDefName(def, resolved)} (${hotkey}): ${getDefDesc(def, resolved)}`;
      btn.setAttribute('aria-describedby', descId);
    };
    syncPowerButtonMeta(this.btnPowerEmp, 'emp_shockwave', formatKeyCodeLabel(kb.powerEmp));
    syncPowerButtonMeta(this.btnPowerRecon, 'recon_sweep', formatKeyCodeLabel(kb.powerRecon));
    syncPowerButtonMeta(this.btnPowerCatalyst, 'catalyst_strike', formatKeyCodeLabel(kb.powerCatalyst));

    this._lastBuildInfoKey = '';
    this._builtTab = null;
    if (this.productionGrid) {
      this._rebuildTabGrid(this.activeTab);
    }
  }

  setFactionIcons(iconMap: Record<string, string> | null | undefined): void {
    this._factionIcons = iconMap && typeof iconMap === 'object' ? iconMap : null;
    for (const entry of this._cards.values()) {
      if (entry?.art && entry?.def?.id) {
        entry.art.innerHTML = getEntityIconHtml(entry.def.id, this._factionIcons);
      }
    }
    this._lastInspectorKey = '';
  }

  private _syncCampaignRosterChrome(sim: HudSimLike, playerTeam: number, isGauntlet: boolean): CampaignHudRosterView {
    const activeFaction =
      (playerTeam >= 0 ? sim.teams?.[playerTeam]?.faction : null) || this._activeFaction || 'ironbloom';
    const view = getCampaignHudRosterView(sim as unknown as CampaignRosterSimLike, playerTeam, activeFaction);
    if (isGauntlet) return view;

    const tabBtns = () =>
      typeof document !== 'undefined' ? Array.from(document.querySelectorAll<HTMLElement>('.build-tab')) : [];

    if (view.restricted) {
      this._wasCampaignRosterRestricted = true;
      if (this.buildTabsEl) this.buildTabsEl.hidden = !view.hasAnyProduction;
      if (this.productionGrid) this.productionGrid.hidden = !view.hasAnyProduction;
      if (this.sidebarFooterEl) this.sidebarFooterEl.hidden = !view.showSidebarFooter;
      if (this.btnTech) this.btnTech.hidden = !view.showTechTreeButton;
      if (this.btnHome) this.btnHome.hidden = !view.showHomeButton;
      if (this.btnHarv) this.btnHarv.hidden = !view.showHarvButton;
      if (this.btnSalv) this.btnSalv.hidden = !view.showSalvButton;
      if (this.powersBarEl) this.powersBarEl.hidden = view.visiblePowers.length === 0;

      for (const btn of tabBtns()) {
        const tabId = btn.dataset.tab as CampaignProductionTabId;
        const visible = view.visibleTabs.includes(tabId);
        btn.hidden = !visible;
        btn.setAttribute('aria-hidden', String(!visible));
        btn.tabIndex = visible ? 0 : -1;
      }

      if (view.visibleTabs.length > 0 && !view.visibleTabs.includes(this.activeTab as CampaignProductionTabId)) {
        this.setTab(view.visibleTabs[0]);
      } else if (this.productionGrid && this._builtRosterKey !== view.key) {
        this._builtTab = null;
        this._rebuildTabGrid(this.activeTab);
      }
    } else if (this._wasCampaignRosterRestricted) {
      this._wasCampaignRosterRestricted = false;
      if (this.buildTabsEl) this.buildTabsEl.hidden = false;
      if (this.productionGrid) this.productionGrid.hidden = false;
      if (this.sidebarFooterEl) this.sidebarFooterEl.hidden = false;
      if (this.btnTech) this.btnTech.hidden = false;
      if (this.btnHome) this.btnHome.hidden = false;
      if (this.btnHarv) this.btnHarv.hidden = false;
      if (this.btnSalv) this.btnSalv.hidden = false;
      if (this.powersBarEl) this.powersBarEl.hidden = false;
      for (const btn of tabBtns()) {
        btn.hidden = false;
        btn.removeAttribute('aria-hidden');
        btn.tabIndex = 0;
      }
      if (this.productionGrid && this._builtRosterKey !== view.key) {
        this._builtTab = null;
        this._rebuildTabGrid(this.activeTab);
      }
    }
    return view;
  }

  /**
   * Opens the build tab of a producer when the player selects it, such as Vehicles for a War Foundry. It acts once per
   * new selection, so a tab the player picks while the building stays selected is kept.
   */
  _followSelectedProducerTab(sim: HudSimLike, uiState: Record<string, any>, localTeam: number): void {
    const ids: number[] = Array.isArray(uiState.selectedIds) ? uiState.selectedIds : [];
    const key = ids.join(',');
    if (key === this._lastProducerTabSelKey) return;
    this._lastProducerTabSelKey = key;
    if (this.readOnlyMode || uiState.placement?.active) return;
    const tab = getProducerTabForSelection(ids, sim.units || [], sim.buildings || [], localTeam);
    if (!tab || tab === this.activeTab) return;
    const view = getCampaignHudRosterView(sim as unknown as CampaignRosterSimLike, localTeam);
    if (view.restricted && !view.visibleTabs.includes(tab as CampaignProductionTabId)) return;
    this.setTab(tab);
  }

  setTab(tab: string): void {
    if (this._lastSim) {
      const playerTeam = this._lastSim.localTeam ?? this._lastSim.playerTeam ?? 0;
      const view = getCampaignHudRosterView(this._lastSim as unknown as CampaignRosterSimLike, playerTeam);
      if (view.restricted) {
        if (view.visibleTabs.length === 0) return;
        if (!view.visibleTabs.includes(tab as CampaignProductionTabId)) {
          if (view.visibleTabs.includes(this.activeTab as CampaignProductionTabId)) return;
          tab = view.visibleTabs[0];
        }
      }
    }
    this.activeTab = tab;
    for (const btn of document.querySelectorAll<HTMLElement>('.build-tab')) {
      const isMatch = btn.dataset.tab === tab;
      btn.classList.toggle('active', isMatch);
      btn.setAttribute('aria-pressed', String(isMatch));
    }
    this._rebuildTabGrid(tab);
  }

  _pendingGridBuild: string | null = null;

  _rebuildTabGrid(tab: string): void {
    return rebuildTabGrid.call(this, tab);
  }

  setReadOnly(readOnly: boolean): void {
    const next = Boolean(readOnly);
    if (this.readOnlyMode === next) return;
    this.readOnlyMode = next;
    this._lastHudSelKey = '';
    this._lastInspectorKey = '';
    this._lastStatsKey = '';
    if (this.inspectorActionsEl && next) {
      this.inspectorActionsEl.hidden = true;
    }
  }

  update(
    sim: HudSimLike | null | undefined,
    uiState: Record<string, any> = {},
    metrics: Record<string, any> = {},
    musicState: HudMusicPlaybackState | null = null
  ): void {
    if (!sim) return;
    this._lastSim = sim;
    if (this._pendingGridBuild) this._rebuildTabGrid(this._pendingGridBuild);
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const selIds = uiState.selectedIds as number[] | undefined;
    const rosterKey =
      getCampaignChapterRosterForTeam(sim as unknown as CampaignRosterSimLike, sim.localTeam ?? sim.playerTeam ?? 0)
        ?.key ?? '';
    const selKey = `${selIds?.length || 0}:${selIds?.[0] ?? ''}:${uiState.selectedMapObject?.id ?? ''}:${uiState.mode || ''}:${uiState.placement?.active ? uiState.placement.type : ''}:${uiState.paused ? 1 : 0}:${uiState.simSpeed || 1}:${uiState.muted ? 1 : 0}:${uiState.musicMuted ? 1 : 0}:${rosterKey}`;
    const tick = sim.tick;
    const infoOpen = Boolean(
      this._activeInfoTrigger &&
      this._activeInfoMeta &&
      presenting(this.buildInfoCard, 'build') &&
      isPopoverOpen(this.buildInfoCard)
    );
    if (!infoOpen) {
      this._lastBuildInfoKey = '';
      this._buildInfoVtxChip = null;
      this._buildInfoAlloyChip = null;
    }

    const heavyDue =
      tick === undefined ||
      tick !== this._lastHudSimTick ||
      selKey !== this._lastHudSelKey ||
      nowMs - this._lastHudUpdateMs >= 80;

    if (!heavyDue) {
      this._updateCursorAndModeBanner(uiState, sim);
      if (uiState.showDebug && this.debugPanel && !this.debugPanel.hidden) {
        this._updateDebugPanel(sim, uiState, metrics);
      }
      if (infoOpen && this._activeInfoMeta) {
        this._renderBuildInfoCard(
          this._activeInfoMeta.kind,
          this._activeInfoMeta.def,
          sim,
          this._activeInfoMeta.key || ''
        );
      }
      return;
    }

    this._lastHudSimTick = tick ?? -1;
    this._lastHudUpdateMs = nowMs;
    this._lastHudSelKey = selKey;

    const playerTeam = sim.localTeam ?? sim.playerTeam ?? 0;
    const team = sim.teams?.[playerTeam] || sim.players?.[playerTeam] || {};
    const observedTeamIdx =
      playerTeam >= 0 ? playerTeam : typeof uiState.observerPovTeam === 'number' ? uiState.observerPovTeam : 0;
    const liveFaction = sim.teams?.[observedTeamIdx]?.faction || team.faction || this._activeFaction || 'ironbloom';
    if (liveFaction && liveFaction !== this._builtFaction) {
      this._activeFaction = liveFaction;
      this._builtTab = null;
      this._builtFaction = null;
      if (this.productionGrid) {
        this._rebuildTabGrid(this.activeTab);
      }
    }
    const isGauntlet =
      sim.gameMode === 'tactical_gauntlet' || Boolean((sim as Record<string, any>).tacticalGauntlet?.active);
    this._updateGauntletModeChrome(isGauntlet);
    const campaignRosterView = this._syncCampaignRosterChrome(sim, playerTeam, isGauntlet);
    if (!isGauntlet) {
      this._followSelectedProducerTab(sim, uiState, playerTeam);
    }

    this._updateTacticalStrip(sim, uiState, musicState);
    if (!isGauntlet) {
      this._updateCommanderPowers(sim, team, uiState);
      this._updateEconomyAndPower(sim, team);
      if (campaignRosterView.hasAnyProduction) {
        this._updateProductionCards(sim, team, uiState);
      }
    }
    this._updateCursorAndModeBanner(uiState, sim);
    const hudUiState = this.readOnlyMode || playerTeam < 0 ? { ...uiState, readOnly: true, isObserver: true } : uiState;
    this._updateInspector(sim, hudUiState);
    this.expansionHud?.update?.(sim as unknown as SimulationLike & Record<string, any>, hudUiState);
    this.hudV2?.update?.(sim as unknown as SimulationLike & Record<string, any>, hudUiState);
    this._updateDebugPanel(sim, uiState, metrics);
    if (metrics && metrics.perfGovernor) {
      this.updatePerfGovernorPill(metrics.perfGovernor as PerfGovernorState);
    }
    if (infoOpen && this._activeInfoMeta) {
      this._renderBuildInfoCard(
        this._activeInfoMeta.kind,
        this._activeInfoMeta.def,
        sim,
        this._activeInfoMeta.key || ''
      );
    }
  }

  _renderBuildInfoCard(
    kind: string,
    def: HudEntityDef | null | undefined,
    sim: HudSimLike | null | undefined,
    hotkey = ''
  ): void {
    return renderBuildInfoCard.call(this, kind, def, sim, hotkey);
  }

  _collectCompletedBuildingSets(
    sim: HudSimLike | null | undefined,
    playerTeam: number
  ): { ownedTypes: Set<string>; onlineTypes: Set<string> } {
    return collectCompletedBuildingSets.call(this, sim, playerTeam);
  }

  _updateCommanderPowers(sim: HudSimLike, team: Record<string, any>, uiState: Record<string, any>): void {
    return updateCommanderPowers.call(this, sim, team, uiState);
  }

  _updateTacticalStrip(
    sim: HudSimLike,
    uiState: Record<string, any>,
    musicState: HudMusicPlaybackState | null = null
  ): void {
    return updateTacticalStrip.call(this, sim, uiState, musicState);
  }

  _updateGauntletModeChrome(isGauntlet: boolean): void {
    if (this._domCache.gauntletChrome === isGauntlet) return;
    this._domCache.gauntletChrome = isGauntlet;
    if (this.appEl?.dataset) {
      this.appEl.dataset.gameMode = isGauntlet ? 'tactical_gauntlet' : 'standard';
    }
    if (this.buildTabsEl) this.buildTabsEl.hidden = isGauntlet;
    if (this.btnTech) this.btnTech.hidden = isGauntlet;
    if (this.productionGrid) this.productionGrid.hidden = isGauntlet;
    if (this.sidebarFooterEl) this.sidebarFooterEl.hidden = isGauntlet;
    if (this.powersBarEl) this.powersBarEl.hidden = isGauntlet;
    if (this.btnHome) this.btnHome.hidden = isGauntlet;
    if (this.btnHarv) this.btnHarv.hidden = isGauntlet;
    if (this.btnSalv) this.btnSalv.hidden = isGauntlet;
    for (const el of this.ribbonResourcesEls) el.hidden = isGauntlet;
    if (this.gauntletSquadPanelEl) this.gauntletSquadPanelEl.hidden = !isGauntlet;
    if (this.gauntletObjPillEl) this.gauntletObjPillEl.hidden = !isGauntlet;
  }

  handleGauntletSquadUnitClick(unitId: number): boolean {
    if (!Number.isFinite(unitId)) return false;
    this.cb.onUiClick?.();
    if (typeof this.cb.onSelectUnit === 'function') {
      this.cb.onSelectUnit(unitId, true);
      return true;
    }
    const member = this._gauntletLastView?.squad.find((u) => u.id === unitId);
    if (member) {
      this.cb.onJumpToTarget?.({ x: member.x, z: member.z });
      return true;
    }
    return false;
  }

  _updateGauntletHud(sim: HudSimLike, uiState: Record<string, any> = {}): void {
    return updateGauntletHud.call(this, sim, uiState);
  }

  handleMonolithPillJump(): boolean {
    const view = this._monolithLastView;
    if (!view || !view.visible || !view.citadelRevealed || view.targetX === null || view.targetZ === null) {
      return false;
    }
    this.cb.onUiClick?.();
    this.cb.onJumpToTarget?.({ x: view.targetX, z: view.targetZ });
    return true;
  }

  _updateMonolithSiegeHud(sim: HudSimLike, uiState: Record<string, any> = {}): void {
    return updateMonolithSiegeHud.call(this, sim, uiState);
  }

  handleNomadicPillJump(): boolean {
    const view = this._nomadicLastView;
    if (!view || !view.visible || view.targetX === null || view.targetZ === null) return false;
    this.cb.onUiClick?.();
    this.cb.onJumpToTarget?.({ x: view.targetX, z: view.targetZ });
    return true;
  }

  handleNomadicActionClick(): boolean {
    const view = this._nomadicLastView;
    if (!view || !view.visible || view.actionKind === 'none') return false;
    this.cb.onUiClick?.();
    if (typeof this.cb.onNomadicPackOrJump === 'function') {
      this.cb.onNomadicPackOrJump();
      return true;
    }
    if (view.actionKind === 'pack' && typeof this.cb.onPackYard === 'function') {
      this.cb.onPackYard();
    }
    if (view.targetX !== null && view.targetZ !== null) {
      this.cb.onJumpToTarget?.({ x: view.targetX, z: view.targetZ });
    }
    return true;
  }

  _updateNomadicCaravanHud(sim: HudSimLike, uiState: Record<string, any> = {}): void {
    return updateNomadicCaravanHud.call(this, sim, uiState);
  }

  /** Handles click-to-jump on a Doomsday Countdown Stack row or chip; strictly blocked when unrevealed. */
  handleDoomsdayTargetClick(el: HTMLElement | null | undefined): boolean {
    if (!el || el.dataset?.revealed !== 'true') return false;
    const x = Number(el.dataset.x);
    const z = Number(el.dataset.z);
    if (!Number.isFinite(x) || !Number.isFinite(z)) return false;
    this.cb.onUiClick?.();
    this.cb.onJumpToTarget?.({ x, z });
    return true;
  }

  _ensureDoomsdayStackDom(): void {
    if (this.doomsdayStackEl || typeof document === 'undefined' || typeof document.createElement !== 'function') return;
    const app = this.appEl || document.getElementById('app');
    if (!app) return;
    const existing = document.getElementById('doomsday-stack');
    if (existing) {
      this.doomsdayStackEl = existing;
      this.doomsdayAlertEl = existing.querySelector('#doomsday-stack-alert');
      this.doomsdayRowsEl = existing.querySelector('#doomsday-stack-rows');
      return;
    }
    const aside = document.createElement('aside');
    aside.id = 'doomsday-stack';
    aside.className = 'pl doomsday-stack';
    aside.hidden = true;
    aside.setAttribute('aria-label', t('uiHud.doomsday.ariaStack', undefined, 'Doomsday Protocol Countdown Stack'));
    const head = document.createElement('div');
    head.className = 'doomsday-stack-head';
    const kicker = document.createElement('span');
    kicker.className = 'doomsday-stack-kicker';
    kicker.textContent = t('uiHud.doomsday.kicker', undefined, 'DOOMSDAY PROTOCOL');
    const alert = document.createElement('span');
    alert.id = 'doomsday-stack-alert';
    alert.className = 'ch doomsday-stack-alert';
    alert.hidden = true;
    alert.textContent = t('uiHud.doomsday.strikeInbound', undefined, 'STRIKE INBOUND');
    head.append(kicker, alert);
    const rows = document.createElement('div');
    rows.id = 'doomsday-stack-rows';
    rows.className = 'doomsday-stack-rows';
    aside.append(head, rows);
    app.appendChild(aside);
    this.doomsdayStackEl = aside;
    this.doomsdayAlertEl = alert;
    this.doomsdayRowsEl = rows;
    rows.addEventListener(
      'click',
      (e: MouseEvent) => {
        const target = (e.target as HTMLElement | null)?.closest<HTMLElement>(
          '.doomsday-chip[data-revealed="true"], .doomsday-row[data-revealed="true"]'
        );
        if (target) this.handleDoomsdayTargetClick(target);
      },
      listenerOptions(this)
    );
  }

  _updateDoomsdayStack(sim: HudSimLike, uiState: Record<string, any> = {}): void {
    return updateDoomsdayStack.call(this, sim, uiState);
  }

  _updateWaveTracker(sim: HudSimLike, uiState: Record<string, any> = {}): void {
    return updateWaveTracker.call(this, sim, uiState);
  }

  _setJukeboxOpen(open: boolean): void {
    this._jukeboxOpen = Boolean(open);
    if (this.musicJukeboxPopover) {
      if (this._jukeboxOpen) {
        this._renderJukeboxList();
        openPopover(this.musicJukeboxPopover, this.btnMusicPicker);
        if (!supportsAnchorPositioning() && this.btnMusicPicker) {
          positionAnchoredFallback(this.btnMusicPicker, this.musicJukeboxPopover, {
            placement: 'bottom-end',
            gap: 6,
          });
        }
      } else {
        closePopover(this.musicJukeboxPopover);
      }
    }
    if (this.btnMusicPicker) {
      this.btnMusicPicker.setAttribute('aria-expanded', String(this._jukeboxOpen));
    }
  }

  _renderJukeboxList(): void {
    if (!this.musicJukeboxList) return;
    const filter = this._jukeboxFilter || 'all';
    const items = this._musicCatalog.filter((t) => {
      if (filter === 'all') return true;
      if (filter === 'beatless') return Boolean(t.beatless);
      if (filter === 'rhythmic') return !t.beatless;
      return t.mood === filter;
    });
    if (this.musicJukeboxCount) {
      this.musicJukeboxCount.textContent = `(${items.length}/${this._musicCatalog.length})`;
    }
    this.musicJukeboxList.replaceChildren();
    for (let i = 0; i < items.length; i++) {
      const tr = items[i];
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'tr music-jukebox-row';
      row.dataset.trackId = tr.id;
      row.setAttribute('role', 'option');
      const isCur = tr.id === this._lastActiveTrackId;
      if (isCur) row.classList.add('is-active', 'on');
      row.setAttribute('aria-selected', String(isCur));

      const num = document.createElement('span');
      num.className = 'music-jukebox-row-no';
      num.textContent = String(i + 1).padStart(2, '0');

      const left = document.createElement('span');
      left.className = 'music-jukebox-row-main';
      const locTitle = getLocalizedTrackTitle(tr.id, tr.title || tr.id);
      const locTag = getLocalizedTrackTag(tr.id, tr.tag || t('uiHud.music.defaultOst', undefined, 'Malfuture OST'));
      left.textContent = locTitle;

      const meta = document.createElement('span');
      meta.className = `music-jukebox-row-mood mood-${tr.mood}`;
      const moodTxt = tr.beatless
        ? t('uiHud.music.mood.chill', undefined, 'CHILL')
        : t('uiHud.music.mood.ambient', undefined, 'AMBIENT');
      meta.textContent = `${moodTxt} · ${tr.bpm || 0}`;

      row.title = `${locTitle} — ${locTag} (${tr.bpm || 0} BPM)`;
      row.append(num, left, meta);
      row.addEventListener(
        'click',
        (e) => {
          e.stopPropagation();
          this.cb.onSelectTrack?.(tr.id);
        },
        listenerOptions(this)
      );
      this.musicJukeboxList.appendChild(row);
    }
  }

  _syncJukeboxActiveRow(): void {
    if (!this.musicJukeboxList) return;
    for (const row of this.musicJukeboxList.querySelectorAll<HTMLElement>('.music-jukebox-row')) {
      const isCur = row.dataset.trackId === this._lastActiveTrackId;
      row.classList.toggle('is-active', isCur);
      row.classList.toggle('on', isCur);
      row.setAttribute('aria-selected', String(isCur));
    }
  }

  _updateRawBadge(
    key: string,
    el: HTMLElement | null,
    label: string,
    raw: number,
    cap: number,
    rate: number,
    decimals: number
  ): void {
    return updateRawBadge.call(this, key, el, label, raw, cap, rate, decimals);
  }

  _updateEconomyAndPower(sim: HudSimLike, team: Record<string, any>): void {
    return updateEconomyAndPower.call(this, sim, team);
  }

  _updateProductionCards(sim: HudSimLike, team: Record<string, any>, uiState: Record<string, any>): void {
    return updateProductionCards.call(this, sim, team, uiState);
  }

  _updateCursorAndModeBanner(uiState: Record<string, any>, sim: HudSimLike | null = null): void {
    const mode = uiState.mode || 'normal';
    const placing = Boolean(uiState.placement?.active);
    const cursorMode = uiState.virtualCursor?.mode ?? (placing ? 'place' : mode);
    if (this.appEl && this._domCache.cursorMode !== cursorMode) {
      this._domCache.cursorMode = cursorMode;
      this.appEl.dataset.cursor = cursorMode;
    }

    const repPressed = String(mode === 'repair');
    if (this.btnRepair && this._domCache.repPressed !== repPressed) {
      this._domCache.repPressed = repPressed;
      this.btnRepair.setAttribute('aria-pressed', repPressed);
      this.btnRepair.title = repairModeLabel();
    }
    const sellPressed = String(mode === 'sell');
    if (this.btnSell && this._domCache.sellPressed !== sellPressed) {
      this._domCache.sellPressed = sellPressed;
      this.btnSell.setAttribute('aria-pressed', sellPressed);
    }

    const MODE_ICONS: Record<string, string> = {
      placing: `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M2.5 2.5h11v11h-11zM2.5 8h11M8 2.5v11"/></svg>`,
      attackMove: `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M12.5 8a4.5 4.5 0 11-9 0 4.5 4.5 0 019 0zM8 1.5v3M8 11.5v3M1.5 8h3M11.5 8h3"/></svg>`,
      patrol: `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M3 6.5a5 5 0 019-1.5M13 3v2.5h-2.5M13 9.5a5 5 0 01-9 1.5M3 13v-2.5h2.5"/></svg>`,
      rally: `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M3.5 14V2.5M3.5 3h8l-2 2.75 2 2.75h-8"/></svg>`,
      repair: `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M10.5 2a3.5 3.5 0 00-3.2 4.9L2 12.2 3.8 14l5.3-5.3A3.5 3.5 0 0014 5.5l-2.2 2.2-2-.5-.5-2L11.5 3"/></svg>`,
      sell: `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M8 2v12M11 4.5H6.5a2 2 0 000 4h3a2 2 0 010 4H5"/></svg>`,
      recon: `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M8 8l4-4M8 13.5A5.5 5.5 0 112.5 8M8 10.5A2.5 2.5 0 115.5 8"/></svg>`,
      emp_shockwave: `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M9 1L3 9h4l-1 6 6-8H8z"/></svg>`,
      catalyst: `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M8 1.5v3M8 11.5v3M1.5 8h3M11.5 8h3M3.4 3.4l2.1 2.1M10.5 10.5l2.1 2.1M12.6 3.4l-2.1 2.1M5.5 10.5l-2.1 2.1"/></svg>`,
    };

    let blockedShortLabel = '';
    if (this.modeBanner && this.modeBannerText) {
      let bannerText: string | null = null;
      let modeTone = 'cyan';
      let modeIconKey = 'placing';
      if (placing) {
        modeTone = uiState.placement.valid === false ? 'vermilion' : 'lime';
        modeIconKey = 'placing';
        const localTeam = sim?.localTeam ?? sim?.playerTeam ?? 0;
        const localFaction = sim?.teams?.[localTeam]?.faction || 'ironbloom';
        const bDef = (BUILDINGS as Record<string, HudEntityDef>)[uiState.placement.type];
        const bName = getDefName(bDef, localFaction) || uiState.placement.type;
        const bShort = getDefShort(bDef, localFaction) || bName;
        if (!uiState.placement.valid && typeof sim?.getPlacementFailureReason === 'function') {
          const reason = String(
            sim.getPlacementFailureReason(
              localTeam,
              uiState.placement.type,
              uiState.placement.tx,
              uiState.placement.tz
            ) ?? ''
          );
          const SHORT_TAG: Record<string, string> = {
            OUT_OF_INFLUENCE: t('uiHud.place.blockedOutOfRange', undefined, 'BLOCKED · OUT OF RANGE'),
            BLOCKED_BY_PROP: t('uiHud.place.blockedProp', undefined, 'BLOCKED · CLEAR PROP'),
            BLOCKED_EXIT_ZONE: t('uiHud.place.blockedExit', undefined, 'BLOCKED · EXIT CLEARANCE'),
            BLOCKED_TERRAIN: t('uiHud.place.blockedTerrain', undefined, 'BLOCKED · TERRAIN'),
            BLOCKED_ENTITY: t('uiHud.place.blockedEntity', undefined, 'BLOCKED · OBSTRUCTED'),
            BUILDING_CAP: t('uiHud.place.blockedCap', undefined, 'BLOCKED · STRUCTURE CAP'),
            YARD_CAP: t('uiHud.place.blockedYardCap', undefined, 'BLOCKED · MAX YARDS'),
            ZERO_BASE_MODE: t('uiHud.place.blockedNoBase', undefined, 'BLOCKED · NO BASE'),
          };
          blockedShortLabel = SHORT_TAG[reason] || t('uiHud.place.blockedInvalid', undefined, 'BLOCKED · INVALID');
        }
        bannerText = bDef?.continuousPlace
          ? t('uiHud.mode.paintStructure', { name: bShort }, `PAINT · ${bShort}`)
          : t('uiHud.mode.placingStructure', { name: bShort }, `PLACING · ${bShort}`);
      } else if (mode === 'attackMove') {
        bannerText = t('uiHud.mode.attackMove', undefined, 'ATTACK-MOVE TARGET');
        modeTone = 'vermilion';
        modeIconKey = 'attackMove';
      } else if (mode === 'patrol') {
        bannerText = t('uiHud.mode.patrol', undefined, 'PATROL WAYPOINT TARGET');
        modeTone = 'cyan';
        modeIconKey = 'patrol';
      } else if (mode === 'emp_shockwave') {
        const lf = sim?.teams?.[sim?.localTeam ?? sim?.playerTeam ?? 0]?.faction || this._activeFaction || 'ironbloom';
        const pName = getDefName(POWERS.emp_shockwave, lf).toUpperCase();
        bannerText = t('uiHud.mode.powerTarget', { name: pName }, `${pName} TARGET`);
        modeTone = 'orchid';
        modeIconKey = 'emp_shockwave';
      } else if (mode === 'recon') {
        const lf = sim?.teams?.[sim?.localTeam ?? sim?.playerTeam ?? 0]?.faction || this._activeFaction || 'ironbloom';
        const pName = getDefName(POWERS.recon_sweep, lf).toUpperCase();
        bannerText = t('uiHud.mode.reconTarget', { name: pName }, `${pName} TARGET SECTOR`);
        modeTone = 'cyan';
        modeIconKey = 'recon';
      } else if (mode === 'catalyst') {
        const lf = sim?.teams?.[sim?.localTeam ?? sim?.playerTeam ?? 0]?.faction || this._activeFaction || 'ironbloom';
        const pName = getDefName(POWERS.catalyst_strike, lf).toUpperCase();
        bannerText = t('uiHud.mode.powerTarget', { name: pName }, `${pName} TARGET`);
        modeTone = 'vermilion';
        modeIconKey = 'catalyst';
      } else if (mode === 'dropBunker') {
        bannerText = t('uiHud.mode.dropBunker', undefined, 'ORBITAL DROP-BUNKER TARGET');
        modeTone = 'cyan';
        modeIconKey = 'placing';
      } else if (mode === 'skyDrop') {
        bannerText = t('uiHud.mode.skyDrop', undefined, 'SKYDROP REINFORCEMENT TARGET');
        modeTone = 'cyan';
        modeIconKey = 'recon';
      } else if (mode === 'airlift') {
        bannerText = t('uiHud.airlift.dropZone', undefined, 'DROP ZONE');
        modeTone = 'amber';
        modeIconKey = 'rally';
      } else if (mode === 'rally') {
        bannerText = t('uiHud.mode.rally', undefined, 'RALLY POINT');
        modeTone = 'cyan';
        modeIconKey = 'rally';
      } else if (mode === 'repair') {
        bannerText = repairModeLabel();
        modeTone = 'lime';
        modeIconKey = 'repair';
      } else if (mode === 'sell') {
        bannerText = t('uiHud.mode.sell', undefined, 'SELL STRUCTURE');
        modeTone = 'amber';
        modeIconKey = 'sell';
      }

      if (bannerText) {
        this._setHidden('modeBanner', this.modeBanner, false);
        this._setText('modeBannerText', this.modeBannerText, bannerText);
        if (this.modeBanner.dataset.modeTone !== modeTone) {
          this.modeBanner.dataset.modeTone = modeTone;
        }
        if (this.modeBannerIconEl && this._domCache.modeIcon !== modeIconKey) {
          this._domCache.modeIcon = modeIconKey;
          this.modeBanner.dataset.modeIcon = modeIconKey;
          this.modeBannerIconEl.innerHTML = MODE_ICONS[modeIconKey] || '';
        }
      } else {
        this._setHidden('modeBanner', this.modeBanner, true);
      }
    }

    if (this.placementTagEl) {
      this._setHidden('placementTag', this.placementTagEl, !placing);
      if (placing) {
        const isValid = Boolean(uiState.placement?.valid);
        // The check and cross glyphs back up the green and red in the colour-vision modes only.
        const glyphs = getActiveColorblindMode() !== 'normal';
        const blockedText = blockedShortLabel || t('uiHud.place.blockedInvalid', undefined, 'BLOCKED · INVALID');
        const validGround = t('uiHud.place.validGround', undefined, 'VALID GROUND');
        const tagText = isValid
          ? validGround === 'VALID GROUND'
            ? `${glyphs ? '✓ ' : ''}VALID GROUND`
            : `${glyphs ? '✓ ' : ''}${validGround}`
          : glyphs
            ? `✕ ${blockedText}`
            : blockedText;
        if (this.placementTagEl.dataset.valid !== String(isValid)) this.placementTagEl.dataset.valid = String(isValid);
        this._setText('placeTagText', this.placementTagEl, tagText);
        const px = uiState.virtualCursor?.active ? Number(uiState.virtualCursor.x || 0) : this._pointerX;
        const py = uiState.virtualCursor?.active ? Number(uiState.virtualCursor.y || 0) : this._pointerY;
        const vw = typeof window !== 'undefined' ? window.innerWidth : 1440;
        const vh = typeof window !== 'undefined' ? window.innerHeight : 900;
        const tagZoom = getActiveUiScale();
        const tx = clamp(Math.round(px + 18), 16, Math.max(16, vw - Math.round(190 * tagZoom)));
        const ty = clamp(Math.round(py + 18), Math.round(68 * tagZoom), Math.max(68, vh - Math.round(40 * tagZoom)));
        this.placementTagEl.style.transform = `translate3d(${Math.round(tx / tagZoom)}px, ${Math.round(ty / tagZoom)}px, 0)`;
      }
    }
  }

  _hideOrFallbackInspector(sim: HudSimLike, uiState: Record<string, any>, clearMapObjKey: boolean): void {
    return hideOrFallbackInspector.call(this, sim, uiState, clearMapObjKey);
  }

  _updateInspector(sim: HudSimLike, uiState: Record<string, any>): void {
    return updateInspector.call(this, sim, uiState);
  }

  _dispatchFactionAction(
    sim: HudSimLike,
    playerTeam: number,
    cmd:
      | 'toggleAnchor'
      | 'morphUnit'
      | 'packFacility'
      | 'deployTrailer'
      | 'harpoonTarget'
      | 'loadDropship'
      | 'unloadDropship',
    payload: Record<string, unknown>
  ): void {
    const cbRec = this.cb as Record<string, ((...args: any[]) => any) | undefined>;
    const dispatched =
      typeof cbRec.onDispatchCommand === 'function'
        ? Boolean(cbRec.onDispatchCommand(cmd, payload))
        : typeof cbRec.dispatchCommand === 'function'
          ? Boolean(cbRec.dispatchCommand(cmd, payload))
          : false;
    if (!dispatched) {
      if (typeof sim.executeNetCommand === 'function') {
        sim.executeNetCommand(playerTeam, cmd, payload);
      } else {
        const s = sim as Record<string, any>;
        if (cmd === 'toggleAnchor') s.toggleSiegeAnchor?.(playerTeam, payload.unitIds);
        else if (cmd === 'morphUnit') s.startChitinMorph?.(playerTeam, payload.unitIds, payload.morphType);
        else if (cmd === 'packFacility') s.packRustbornFacility?.(playerTeam, payload.buildingId);
        else if (cmd === 'deployTrailer') s.deployRustbornTrailer?.(playerTeam, payload.unitId);
        else if (cmd === 'harpoonTarget') {
          const ids = Array.isArray(payload.unitIds) ? payload.unitIds : [];
          for (const id of ids) {
            const rig = (sim.units || []).find((u: any) => u && u.id === id);
            if (rig) s.strategy?.harpoonTarget?.(rig, payload.targetId);
          }
        }
      }
    }
    this.cb.onUiClick?.();
  }

  _buildFactionInspectorActions(
    sim: HudSimLike,
    uiState: Record<string, any>,
    playerTeam: number,
    factionId: string,
    ownUnits: any[],
    finishedOwnBuildings: any[]
  ): FactionInspectorAction[] {
    return buildFactionInspectorActions.call(this, sim, uiState, playerTeam, factionId, ownUnits, finishedOwnBuildings);
  }

  _renderMapObjectInspector(sim: HudSimLike, uiState: Record<string, any>): void {
    return renderMapObjectInspector.call(this, sim, uiState);
  }

  _normalizeStance(raw: unknown): string {
    const s = String(raw || 'aggressive').toLowerCase();
    if (s === 'grd' || s === 'guard') return 'guard';
    if (s === 'hld' || s === 'hold') return 'hold';
    return 'aggressive';
  }

  _getUnitVetRank(entity: Record<string, any> | null | undefined, isBuilding = false): number {
    if (isBuilding || !entity) return 0;
    if (typeof entity.veterancy === 'number') return entity.veterancy;
    if (typeof entity.vetRank === 'number') return entity.vetRank;
    if (typeof entity.rank === 'number') return entity.rank;
    const kills = entity.kills || 0;
    let rank = 0;
    for (const v of VETERANCY) {
      if (kills >= v.kills) rank = v.rank;
    }
    return rank;
  }

  _isEnemyTeam(sim: HudSimLike | null | undefined, teamA: number, teamB: number): boolean {
    if (teamA < 0 || teamB < 0 || teamA === teamB) return false;
    if (typeof sim?.isEnemyTeam === 'function') return Boolean(sim.isEnemyTeam(teamA, teamB));
    const a = sim?.teams?.[teamA]?.allianceTeam;
    const b = sim?.teams?.[teamB]?.allianceTeam;
    if (a !== undefined && b !== undefined) return a !== b;
    return true;
  }

  _appendTierUpgradeControl(
    host: HTMLElement,
    spec:
      | {
          mode: 'idle';
          titleText: string;
          costText: string;
          disabled: boolean;
          tooltip: string;
          onClick: () => void;
        }
      | {
          mode: 'upgrading';
          labelText: string;
          pct: number;
          cancelTooltip: string;
          onCancel: () => void;
        }
      | {
          mode: 'max';
          badgeText: string;
        }
  ): void {
    if (spec.mode === 'idle') {
      const bt = document.createElement('button');
      bt.type = 'button';
      bt.className = 'comic-btn cmd-btn yard-upgrade-btn';
      const titleSp = document.createElement('span');
      titleSp.className = 'yard-upg-title';
      titleSp.textContent = spec.titleText;
      const costSp = document.createElement('span');
      costSp.className = 'yard-upg-cost';
      costSp.textContent = spec.costText;
      bt.append(titleSp, costSp);
      bt.disabled = spec.disabled;
      bt.title = spec.tooltip;
      bt.addEventListener('click', spec.onClick, listenerOptions(this));
      host.appendChild(bt);
    } else if (spec.mode === 'upgrading') {
      const { wrap, statusBox, lbl, fill } = this._createUpgradeProgressBox(spec.labelText, spec.pct);
      const cancelBtn = document.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.className = 'comic-btn cmd-btn danger yard-cancel-btn';
      cancelBtn.textContent = t('uiHud.upgrade.cancelBtn', undefined, 'CANCEL UPGRADE');
      cancelBtn.title = spec.cancelTooltip;
      cancelBtn.addEventListener('click', spec.onCancel, listenerOptions(this));
      wrap.append(statusBox, cancelBtn);
      host.appendChild(wrap);
      this._yardProgLabelEl = lbl;
      this._yardProgFillEl = fill;
    } else {
      const maxBadge = document.createElement('span');
      maxBadge.className = 'badge yard-max-badge';
      maxBadge.textContent = spec.badgeText;
      host.appendChild(maxBadge);
    }
  }

  _createUpgradeProgressBox(
    labelText: string,
    pct: number
  ): { wrap: HTMLDivElement; statusBox: HTMLDivElement; lbl: HTMLSpanElement; fill: HTMLDivElement } {
    const wrap = document.createElement('div');
    wrap.className = 'yard-upgrade-wrap';
    const statusBox = document.createElement('div');
    statusBox.className = 'yard-upgrade-status';
    const lbl = document.createElement('span');
    lbl.className = 'yard-upgrade-label';
    lbl.textContent = labelText;
    const track = document.createElement('div');
    track.className = 'yard-upgrade-track';
    const fill = document.createElement('div');
    fill.className = 'yard-upgrade-fill';
    fill.style.width = `${pct}%`;
    track.appendChild(fill);
    statusBox.append(lbl, track);
    return { wrap, statusBox, lbl, fill };
  }

  _getTeamColorHex(sim: HudSimLike | null | undefined, teamId: number): string {
    return resolveHudTeamColorHex(sim, teamId);
  }

  _formatEntityState(entity: Record<string, any>, isBuilding: boolean, omitTier = false): string {
    if (isBuilding) {
      const def = (BUILDINGS as Record<string, HudEntityDef>)[entity.type];
      const isStorageSilo = entity.type === 'silo' || entity.type === 'alloysilo';
      const isFacility = entity.type === 'refinery' || entity.type === 'extractor';
      const tierPrefix = omitTier
        ? ''
        : entity.type === 'yard'
          ? `T${clamp(Math.round(entity.yardTier || 1), 1, 4)} · `
          : isFacility
            ? `T${clamp(Math.round(entity.yardTier || 1), 1, 3)} · `
            : isStorageSilo
              ? `T${clamp(Math.round(entity.yardTier || 1), 1, 2)} · `
              : def?.isWall
                ? t(
                    'uiHud.entityState.wallTierPrefix',
                    { tier: entity.wallTier || 1 },
                    `TIER ${entity.wallTier || 1} · `
                  )
                : '';
      if (entity.buildProgress !== undefined && entity.buildProgress < 1.0) {
        const pct = Math.round(clamp(entity.buildProgress, 0, 1) * 100);
        return `${tierPrefix}${t('uiHud.entityState.constructing', { pct }, `CONSTRUCTING ${pct}%`)}`;
      }
      if ((entity.type === 'yard' || isStorageSilo || isFacility) && (entity.upgradingTier || 0) > 0) {
        const pct = Math.round(clamp(entity.upgradeProgress || 0, 0, 1) * 100);
        return `${tierPrefix}${t('uiHud.entityState.upgrading', { tier: entity.upgradingTier, pct }, `UPGRADING T${entity.upgradingTier} ${pct}%`)}`;
      }
      if (entity.powerDisabled || entity.poweredOff) {
        return `${tierPrefix}${t('uiHud.entityState.poweredDown', undefined, 'POWERED DOWN')}`;
      }
      if (entity.type !== 'wonder' && entity.repairing) {
        return `${tierPrefix}${t('uiHud.entityState.repairing', undefined, 'REPAIRING')}`;
      }
      if (entity.lowPower) {
        return `${tierPrefix}${t('uiHud.entityState.offlineLowPower', undefined, 'OFFLINE — LOW POWER')}`;
      }
      return `${tierPrefix}${t('uiHud.entityState.operational', undefined, 'OPERATIONAL')}`;
    }
    if (entity.type === 'dropship' && entity.pathBlocked) {
      return t('uiHud.place.blockedEntity', undefined, 'BLOCKED · OBSTRUCTED');
    }
    if (entity.anchored) return t('uiHud.entityState.anchored', undefined, 'ANCHORED');
    if (entity.anchorTarget === true) return t('uiHud.entityState.anchoring', undefined, 'ANCHORING');
    const rawState = String(entity.state || 'idle').toLowerCase();
    const fallbackState = rawState.replace(/_/g, ' ').toUpperCase();
    return t(`uiHud.entityState.${rawState}`, undefined, fallbackState);
  }

  _updateDebugPanel(sim: HudSimLike, uiState: Record<string, any>, metrics: Record<string, any>): void {
    if (!this.debugPanel || !this.debugText) return;
    this._setHidden('debugPanel', this.debugPanel, !uiState.showDebug);
    if (!uiState.showDebug) return;

    const units = sim.units?.length || 0;
    const buildings = sim.buildings?.length || 0;
    const totalTeams = sim.teams?.length || 2;
    const aliveTeams = (sim.teams || []).filter((t: Record<string, any>) => t && !t.defeated).length || totalTeams;
    const fps = metrics.fps ? metrics.fps.toFixed(1) : '60.0';
    const simMs = metrics.simMs ? metrics.simMs.toFixed(2) : '0.00';
    const renderMs = metrics.renderMs ? metrics.renderMs.toFixed(2) : '0.00';
    const tick = sim.tick || 0;

    const fpsEl = document.getElementById('dbg-fps');
    const simEl = document.getElementById('dbg-sim');
    const renderEl = document.getElementById('dbg-render');
    const tickEl = document.getElementById('dbg-tick');
    if (fpsEl) fpsEl.textContent = fps;
    // Write only the leading number; the static " ms" unit span stays in place.
    const setLead = (el: HTMLElement | null, v: string): void => {
      const node = el?.firstChild;
      if (node && node.nodeType === 3) {
        if (node.nodeValue !== v) node.nodeValue = v;
      } else if (el) el.textContent = v;
    };
    setLead(simEl, simMs);
    setLead(renderEl, renderMs);
    if (tickEl) tickEl.textContent = String(tick);

    const at = metrics.audioTelemetry as
      | {
          state?: string;
          activeVoices?: number;
          maxGlobalVoices?: number;
          shedLevel?: number;
          underrunCount?: number;
          averageLatencyMs?: number | null;
        }
      | null
      | undefined;
    const baseText =
      `UNITS ${units} · BLDG ${buildings} · TEAMS ${aliveTeams}/${totalTeams} · MAP ${sim.map?.id || sim.mapId || 'rustbasin'}\n` +
      `CAM (${(metrics.camX || 0).toFixed(1)}, ${(metrics.camZ || 0).toFixed(1)}) H=${(metrics.camH || 0).toFixed(1)}`;
    if (at) {
      const lat = at.averageLatencyMs != null ? `${at.averageLatencyMs.toFixed(1)}ms` : 'n/a';
      this.debugText.textContent = `${baseText}\nAUDIO: ${at.state || 'closed'} | VOICES: ${at.activeVoices}/${at.maxGlobalVoices} | SHED: L${at.shedLevel} | UNDERRUNS: ${at.underrunCount} | LAT: ${lat}`;
    } else {
      this.debugText.textContent = baseText;
    }
  }

  renderOverlay(
    sim: HudSimLike | null | undefined,
    camera: { viewProj?: Float32Array | number[] } | null | undefined,
    uiState: Record<string, any>,
    timeSec = 0,
    cachedCssW = 0,
    cachedCssH = 0,
    // Order markers are stamped with the real clock and play in a paused match too.
    markerTimeSec = timeSec,
    alpha = 1
  ): void {
    const canvas = this.overlayCanvas;
    const ctx = this.overlayCtx;
    if (!canvas || !ctx || !camera) return;

    const dpr = window.devicePixelRatio || 1;
    const w = cachedCssW > 1 ? cachedCssW : canvas.clientWidth;
    const h = cachedCssH > 1 ? cachedCssH : canvas.clientHeight;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const viewProj = camera.viewProj;
    if (viewProj && sim) {
      this._drawMapObjectOverlay(ctx, sim, uiState, viewProj, w, h, timeSec);
      this._drawHarvesterTethers(ctx, sim, uiState, viewProj, w, h, alpha);
      this._drawWaypointAndPatrolPaths(ctx, sim, uiState, viewProj, w, h, alpha);
      if (sim.legends?.active)
        drawLegendSignals(ctx, sim.legends, sim.localTeam ?? -1, viewProj, w, h, alpha, uiState.selectedIds);
      this._drawEntityOverlays(ctx, sim, uiState, viewProj, w, h, alpha);
      this._drawOrderMarkers(ctx, uiState, viewProj, w, h, markerTimeSec);
      this._drawDoomsdayStrikeReticles(ctx, sim, uiState, viewProj, w, h, timeSec);
      this._drawFtueObjectiveCue(ctx, sim, uiState, viewProj, w, h, timeSec);
      this._drawCampaignObjectivePins(ctx, sim, uiState, viewProj, w, h, timeSec, alpha);
      this._drawFloatingPopups(ctx, sim, viewProj, w, h);
    }

    const sem = getSemanticPalette();
    const stdColors = getActiveColorblindMode() === 'normal';

    // Marquee selection box
    const box = uiState.marquee;
    if (box && box.active) {
      const x = Math.min(box.x0, box.x1);
      const y = Math.min(box.y0, box.y1);
      const bw = Math.abs(box.x1 - box.x0);
      const bh = Math.abs(box.y1 - box.y0);

      ctx.fillStyle = 'rgba(139, 255, 84, 0.14)';
      ctx.fillRect(x, y, bw, bh);

      ctx.strokeStyle = '#111318';
      ctx.lineWidth = 4;
      ctx.strokeRect(x, y, bw, bh);

      ctx.strokeStyle = stdColors ? '#a8ff4a' : sem.friendlyHex;
      ctx.lineWidth = 2;
      ctx.strokeRect(x, y, bw, bh);
    }

    // Wall-line drag placement cost & segment readout
    const pl = uiState?.placement;
    if (pl?.active && Array.isArray(pl.lineTiles) && pl.lineTiles.length >= 1) {
      const segs = pl.lineCount || 0;
      const costText =
        pl.lineAlloy > 0
          ? t(
              'uiHud.overlay.wallLineCostAlloy',
              { vtx: pl.lineCost || 0, alloy: pl.lineAlloy },
              `$${pl.lineCost || 0} + ${pl.lineAlloy} ALLOY`
            )
          : `$${pl.lineCost || 0}`;
      const prefix = stdColors ? '' : segs > 0 ? '✓ ' : '✕ ';
      const body =
        segs === 1
          ? t(
              'uiHud.overlay.wallLineSingle',
              { count: segs, cost: costText },
              `WALL LINE: ${segs} SEGMENT · ${costText}`
            )
          : t(
              'uiHud.overlay.wallLinePlural',
              { count: segs, cost: costText },
              `WALL LINE: ${segs} SEGMENTS · ${costText}`
            );
      const label = `${prefix}${body}`;
      ctx.font = '700 12px "Chakra Petch", "JetBrains Mono", monospace';
      const tw = ctx.measureText(label).width;
      const pw = tw + 24;
      const px = Math.round((w - pw) * 0.5);
      const py = Math.max(54, h - 94);
      ctx.fillStyle = 'rgba(10, 15, 24, 0.88)';
      ctx.fillRect(px, py, pw, 28);
      ctx.strokeStyle = segs > 0 ? sem.validHex : sem.invalidHex;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(px, py, pw, 28);
      ctx.fillStyle = stdColors ? (segs > 0 ? '#b8fff0' : '#ffb8b2') : segs > 0 ? sem.validHex : sem.invalidHex;
      ctx.textBaseline = 'middle';
      ctx.fillText(label, px + 12, py + 14);
    }

    ctx.restore();
  }

  _drawHarvesterTethers(
    ctx: CanvasRenderingContext2D,
    sim: HudSimLike,
    uiState: Record<string, any>,
    viewProj: Float32Array | number[],
    w: number,
    h: number,
    alpha = 1
  ): void {
    return drawHarvesterTethers.call(this, ctx, sim, uiState, viewProj, w, h, alpha);
  }

  _populateOverlaySelectedSet(uiState: Record<string, any>): Set<number> {
    const selectedSet = this._overlaySelectedSet;
    selectedSet.clear();
    const selIds = uiState.selectedIds || [];
    for (let i = 0; i < selIds.length; i++) selectedSet.add(selIds[i]);
    return selectedSet;
  }

  _resolveHpBarFillColor(
    sim: HudSimLike,
    teamId: number,
    playerTeam: number,
    isEnemy: boolean,
    ratio: number,
    sem: ReturnType<typeof getSemanticPalette>
  ): string {
    if (teamId === playerTeam) {
      return ratio > 0.55 ? sem.hpHighHex : ratio > 0.25 ? sem.hpMidHex : sem.hpLowHex;
    }
    if (!isEnemy) return sem.allyHex;
    return (sim.teams?.length || 2) > 2 || getActiveColorblindMode() !== 'normal'
      ? this._getTeamColorHex(sim, teamId)
      : '#e25236';
  }

  _drawOverlayShieldBar(ctx: CanvasRenderingContext2D, bx: number, by: number, bw: number, ratio: number): void {
    const sBy = by - 4;
    ctx.fillStyle = '#111318';
    ctx.fillRect(bx - 1, sBy - 1, bw + 2, 4);
    ctx.fillStyle = '#182836';
    ctx.fillRect(bx, sBy, bw, 2);
    if (ratio > 0) {
      ctx.fillStyle = '#44e8ff';
      ctx.fillRect(bx, sBy, Math.max(1, Math.round(bw * ratio)), 2);
    }
  }

  _drawOverlayDroneReserveBar(
    ctx: CanvasRenderingContext2D,
    bx: number,
    dy: number,
    bw: number,
    scrX: number,
    dRatio: number,
    barFill: string,
    textFill: string,
    label: string,
    showLabel: boolean
  ): void {
    ctx.fillStyle = '#111318';
    ctx.fillRect(bx - 1, dy - 1, bw + 2, 5);
    ctx.fillStyle = barFill;
    ctx.fillRect(bx, dy, Math.round(bw * dRatio), 3);
    if (showLabel) {
      ctx.save();
      ctx.font = 'bold 9px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.lineWidth = 2.6;
      ctx.strokeStyle = '#111318';
      ctx.strokeText(label, scrX, dy + 5);
      ctx.fillStyle = textFill;
      ctx.fillText(label, scrX, dy + 5);
      ctx.restore();
    }
  }

  _traceOverlayDiamond(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
    ctx.moveTo(x, y - r);
    ctx.lineTo(x + r, y);
    ctx.lineTo(x, y + r);
    ctx.lineTo(x - r, y);
    ctx.closePath();
  }

  _getPlayfieldOverlayBounds(w: number, h: number): { minX: number; maxX: number; minY: number; maxY: number } {
    const minX = Math.min(w * 0.35, 326);
    const maxX = Math.max(minX + 40, w - 370);
    const minY = 74;
    const maxY = Math.max(minY + 40, h - 118);
    return { minX, maxX, minY, maxY };
  }

  _computeOffscreenEdgeAnchor(
    scr: { x: number; y: number } | null | undefined,
    wx: number,
    wy: number,
    wz: number,
    viewProj: Float32Array | number[],
    bounds: { minX: number; maxX: number; minY: number; maxY: number }
  ): { ax: number; ay: number; angle: number } {
    const { minX, maxX, minY, maxY } = bounds;
    const fcx = (minX + maxX) * 0.5;
    const fcy = (minY + maxY) * 0.5;
    let dx = 0;
    let dy = -1;
    if (scr) {
      dx = scr.x - fcx;
      dy = scr.y - fcy;
    } else {
      const clipX = viewProj[0] * wx + viewProj[4] * wy + viewProj[8] * wz + viewProj[12];
      const clipY = viewProj[1] * wx + viewProj[5] * wy + viewProj[9] * wz + viewProj[13];
      const clipW = viewProj[3] * wx + viewProj[7] * wy + viewProj[11] * wz + viewProj[15];
      const sign = clipW < 0 ? -1 : 1;
      dx = clipX * sign;
      dy = -clipY * sign;
    }
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len;
    const uy = dy / len;
    const halfW = (maxX - minX) * 0.5;
    const halfH = (maxY - minY) * 0.5;
    const scaleX = Math.abs(ux) > 1e-4 ? halfW / Math.abs(ux) : Infinity;
    const scaleY = Math.abs(uy) > 1e-4 ? halfH / Math.abs(uy) : Infinity;
    const tEdge = Math.min(scaleX, scaleY);
    return {
      ax: clamp(fcx + ux * tEdge, minX, maxX),
      ay: clamp(fcy + uy * tEdge, minY, maxY),
      angle: Math.atan2(uy, ux),
    };
  }

  _drawWaypointAndPatrolPaths(
    ctx: CanvasRenderingContext2D,
    sim: HudSimLike,
    uiState: Record<string, any>,
    viewProj: Float32Array | number[],
    w: number,
    h: number,
    alpha = 1
  ): void {
    return drawWaypointAndPatrolPaths.call(this, ctx, sim, uiState, viewProj, w, h, alpha);
  }

  _drawEntityOverlays(
    ctx: CanvasRenderingContext2D,
    sim: HudSimLike,
    uiState: Record<string, any>,
    viewProj: Float32Array | number[],
    w: number,
    h: number,
    alpha = 1
  ): void {
    return drawEntityOverlays.call(this, ctx, sim, uiState, viewProj, w, h, alpha);
  }

  _drawOrderMarkers(
    ctx: CanvasRenderingContext2D,
    uiState: Record<string, any>,
    viewProj: Float32Array | number[],
    w: number,
    h: number,
    timeSec: number
  ): void {
    return drawOrderMarkers.call(this, ctx, uiState, viewProj, w, h, timeSec);
  }

  _drawFloatingPopups(
    ctx: CanvasRenderingContext2D,
    sim: HudSimLike,
    viewProj: Float32Array | number[],
    w: number,
    h: number
  ): void {
    return drawFloatingPopups.call(this, ctx, sim, viewProj, w, h);
  }

  _drawCoverFieldPerimeter(
    ctx: CanvasRenderingContext2D,
    sim: HudSimLike,
    cf: { x: number; z: number; radius: number; damageMult: number },
    viewProj: Float32Array | number[],
    w: number,
    h: number,
    selected: boolean
  ): void {
    const radius = cf.radius || 6.5;
    ctx.save();
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      for (let j = -2; j <= 2; j++) {
        const angle = ((i + j * 0.09) * Math.PI) / 4;
        const x = cf.x + Math.cos(angle) * radius,
          z = cf.z + Math.sin(angle) * radius;
        const y = (sim.map?.getHeightAtWorld?.(x, z) ?? 0) + 0.1;
        const scr = projectToScreen(x, y, z, viewProj, w, h, this._projScratch);
        if (!scr?.visible) break;
        if (j === -2) ctx.moveTo(scr.x, scr.y);
        else ctx.lineTo(scr.x, scr.y);
      }
    }
    ctx.strokeStyle = 'rgba(7,16,22,.61)';
    ctx.lineWidth = selected ? 3 : 2.5;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(131,222,236,.83)';
    ctx.lineWidth = selected ? 1.5 : 1;
    ctx.stroke();
    ctx.restore();
  }

  /** Coach Step 4 cue: a pulsing diamond on the target, or an edge chevron toward it. No text board. */
  _drawFtueObjectiveCue(
    ctx: CanvasRenderingContext2D,
    sim: HudSimLike,
    uiState: Record<string, any>,
    viewProj: Float32Array | number[],
    w: number,
    h: number,
    timeSec: number
  ): void {
    const target = uiState?.ftueTarget as
      | { kind?: string; x: number; z: number; label: string; distanceTiles?: number; attackMoveKey?: string }
      | null
      | undefined;
    if (!target || !Number.isFinite(target.x) || !Number.isFinite(target.z) || w <= 0 || h <= 0) return;

    const wy = (sim.map?.getHeightAtWorld?.(target.x, target.z) ?? 0) + 0.65;
    const scr = projectToScreen(target.x, wy, target.z, viewProj, w, h, this._projScratch);
    const reducedMotion = Boolean(uiState?.reducedMotion);
    const color = target.kind === 'salvage_relay' ? '#f5b93b' : '#2cf6ff';

    const bounds = this._getPlayfieldOverlayBounds(w, h);
    const { minX, maxX, minY, maxY } = bounds;

    if (scr && scr.visible && scr.x >= minX && scr.x <= maxX && scr.y >= minY && scr.y <= maxY) {
      const r = reducedMotion ? 16 : 15 + Math.sin(timeSec * 4.2) * 3;
      ctx.save();
      ctx.strokeStyle = 'rgba(7, 11, 17, 0.85)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      this._traceOverlayDiamond(ctx, scr.x, scr.y, r);
      ctx.stroke();

      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.restore();
      return;
    }

    // Off-screen directional chevron clamped inside unobstructed playfield frame
    const { ax, ay, angle } = this._computeOffscreenEdgeAnchor(scr, target.x, wy, target.z, viewProj, bounds);
    this._drawOffscreenChevron(ctx, ax, ay, angle, color, '#070b11', 10);
  }

  _drawOffscreenChevron(
    ctx: CanvasRenderingContext2D,
    ax: number,
    ay: number,
    angle: number,
    fillHex: string,
    strokeHex: string,
    tipX: number
  ): void {
    ctx.save();
    ctx.translate(ax, ay);
    ctx.rotate(angle);
    ctx.fillStyle = fillHex;
    ctx.strokeStyle = strokeHex;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(tipX, 0);
    ctx.lineTo(-6, -7);
    ctx.lineTo(-3, 0);
    ctx.lineTo(-6, 7);
    ctx.closePath();
    ctx.stroke();
    ctx.fill();
    ctx.restore();
  }

  _drawCampaignObjectivePins(
    ctx: CanvasRenderingContext2D,
    sim: HudSimLike,
    uiState: Record<string, any>,
    viewProj: Float32Array | number[],
    w: number,
    h: number,
    timeSec: number,
    alpha = 1
  ): void {
    return drawCampaignObjectivePins.call(this, ctx, sim, uiState, viewProj, w, h, timeSec, alpha);
  }

  _drawDoomsdayStrikeReticles(
    ctx: CanvasRenderingContext2D,
    sim: HudSimLike,
    uiState: Record<string, any>,
    viewProj: Float32Array | number[],
    w: number,
    h: number,
    timeSec: number
  ): void {
    return drawDoomsdayStrikeReticles.call(this, ctx, sim, uiState, viewProj, w, h, timeSec);
  }

  _drawMapObjectOverlay(
    ctx: CanvasRenderingContext2D,
    sim: HudSimLike,
    uiState: Record<string, any>,
    viewProj: Float32Array | number[],
    w: number,
    h: number,
    timeSec = 0
  ): void {
    return drawMapObjectOverlay.call(this, ctx, sim, uiState, viewProj, w, h, timeSec);
  }

  dispose(): void {
    disposeDom(this);
    this.expansionHud?.dispose();
    this.hudV2?.dispose();
    for (const hooks of [this._cardTooltipCleanups, this._dockTooltipCleanups, this._buffTooltipCleanups]) {
      for (const detach of hooks.splice(0)) detach();
    }
    if (this._chatFadeTimer) clearTimeout(this._chatFadeTimer);
    if (this._prereqHighlightTimer) clearTimeout(this._prereqHighlightTimer);
  }
}
