import { uiById, uiQuery, uiQueryAll, mountView } from '../deferredDom.js';
import { disposeDom, listenerOptions } from '../lifetime.js';
import {
  getLocalizedMapDesc,
  getLocalizedMapName,
  getLocalizedThemeDesc,
  getLocalizedThemeName,
} from '../../i18n/catalogFormat.js';
import { formatCredits, t, tPlural } from '../../i18n/format.js';
import {
  FACTIONS,
  AI_DIFFICULTIES,
  MAP_CATALOG,
  MAPS,
  SURVIVAL_MAP_BY_ID,
  NOMAD_MAP_BY_ID,
  SIEGE_MAP_BY_ID,
  GAUNTLET_MAP_BY_ID,
  PROCEDURAL_OPTIONS,
  SIEGE_PROTOCOL_CONFIG,
  MONOLITH_SIEGE_CONFIG,
  SUPERWEAPON_RACE_CONFIG,
  NOMADIC_PROTOCOL_CONFIG,
  TACTICAL_GAUNTLET_CONFIG,
  BUILDINGS,
  getMapsForMode,
  getSelectableMapPlayerCounts,
  getSuperweaponEconomyMult,
  getSuperweaponTechTimeMult,
  getNomadicReserveScale,
  getGauntletLoadoutSpec,
  normalizeSiegeConfig,
  normalizeMonolithSiegeConfig,
  normalizeSuperweaponRaceConfig,
  normalizeNomadicConfig,
  normalizeGauntletConfig,
  getDefName,
} from '../../game/config.js';
import { getTeamColor } from '../../assets/palette.js';
import { isTauriRuntime, quitTauriApp } from '../../net/tauriRuntime.js';
import {
  KEYBIND_ACTION_META,
  formatKeyCodeLabel,
  getKeybindRefusal,
  normalizeKeybindMap,
  resolveKeybindCollision,
  type KeybindActionId,
  type KeybindMap,
} from '../../game/input.js';
import { BIOME } from '../../game/mapGen.js';
import { keepMap, keptMap, lobbyMap, mapKey, type MapData } from '../../game/matchMap.js';
import { MAP_SIZE } from '../../engine/math.js';
import { cardGraphOf, makeCardGraph, type MapCardGraph } from '../mapCardGraph.js';
import { drawWorldGraphDiagram } from '../worldGraphDiagram.js';
import { ExpansionHud, EXPANSION_MUTATOR_DEFAULTS } from '../expansionHud.js';
import { isFirstTimeFtuePlayer, loadFtueState } from '../ftueCoach.js';
import {
  formatMatchHistoryBadge,
  loadGauntletMedals,
  loadMatchHistory,
  loadSiegePersonalBests,
  type MatchHistoryState,
} from '../matchHistory.js';
import { normalizeRoomCode } from '../../net/p2p.js';
import { setToggleLabel, copyTextToClipboard, setButtonPressedState, syncSelectedTabButton } from '../domUtils.js';
import { normalizeMonolithSlotRoles, setMonolithSlotRole } from '../../net/netSync.js';
import { keepTrying } from '../../engine/pageLoader.js';
import { getAssetRoot } from '../../engine/assetUrl.js';
import { type HdrStatus } from '../../engine/renderer.js';
import { LobbyStage, playLobbyEntrance } from '../lobbyStage.js';
import { MapMaker } from '../mapMaker.js';
import { focusFirstInteractive, syncRovingTabindex } from '../frontKeyboard.js';
import { bindSettingsTabs } from '../settingsTabs.js';
import { FrontViewHost, type FrontViewId } from '../frontViewHost.js';
import { FrontMenuController } from '../frontMenu.js';
import { legendBadge } from '../legendHud.js';
import { CAMPAIGN_ENABLED } from '../campaignAvailability.js';
import { type CampaignLaunchRequest, type CampaignProfileStorageLike } from '../frontCampaign.js';
import { FrontMultiplayerController } from '../frontMultiplayer.js';
import { FrontRoomController } from '../frontRoom.js';
import { FrontSetupController } from '../frontSetup.js';
import {
  FrontCommandersController,
  buildFixedTeamLabel,
  buildStepper,
  formatCommanderRosterLine,
  formatShortDifficulty,
  formatShortFaction,
  getFactionBriefData,
  getMonolithRoleAtSlot,
  getMpRoleSubline,
  getMpSlotModeDisplay,
  getSoloRoleSubline,
  renderFactionBriefCard,
  stepAiDifficulty,
  stepCycle,
  stepFaction,
  stepMpSlotMode,
} from '../frontCommanders.js';
import {
  FrontMapBrowserController,
  THEME_LABELS,
  appendMapModeRecordBadge,
  buildBattlefieldSpecs,
  type ProceduralDraftState,
} from '../frontMapBrowser.js';
import { loadSkirmishSetup, parseSeedValue, skirmishSetupToOptions } from '../skirmishSetupStore.js';
import {
  MODE_SETTING_FIELDS,
  describeModeSetting,
  getBriefOrLabel,
  getModeBrief,
  getModeSettingValue,
  type BriefRoute,
  type LobbyBriefContext,
  type LobbyGameMode,
  type ModeSettingField,
} from '../lobbyModeBriefs.js';
import {
  type FactionId,
  type GameModeId,
  type MapMeta,
  type MonolithSiegeSplit,
  type SiegeRole,
  type SimulationLike,
} from '../../game/types.js';
import {
  type TwoStepSurrenderState,
  type TwoStepSurrenderController,
  createTwoStepSurrenderController,
  type GauntletOperationId,
  GAUNTLET_DIFFICULTY_LABELS,
  isCommandMenuSurrenderShown,
  type LobbyProceduralConfig,
  type LobbySlotConfig,
  type LobbyState,
  type MultiplayerLobbyState,
  type DialogsSettingsState,
  type AutosaveSummary,
  type EndgameDebriefData,
  type OpenLobbyEntry,
  type MultiplayerChatEntry,
  type DialogsControllerOptions,
  type LobbyCardJob,
  PRESET_CARDS_WAIT_MS,
  LOBBY_SCENE_FIRST_MS,
  scheduleLobbyIdle,
  cancelLobbyIdle,
  DEFAULT_SLOT_FACTIONS,
  fillLobbySlotIdentity,
  resolveFaction,
  buildRoomInviteUrl,
  resolveLobbyGauntletConfig,
  buildLobbyProceduralPayload,
  applyLobbyProceduralPatch,
  previewRequest,
  resolveMultiCountMapMeta,
  createRosterRowShell,
  createFactionStepper,
  createMonolithRoleStepper,
  createAllianceTeamStepper,
  formatClock,
} from './viewModels.js';
import { bindTechGraphControls, applyTechFilter, openTechTree, renderTechTree } from './techTreeDialog.js';
import {
  bindPreferences,
  syncSlider,
  installSwitchFallback,
  applySettingsToUI,
  openSettings,
  syncGraphicsChip,
  setHdrStatus,
  setWakeLockSupported,
  setVoiceStatus,
  setLocalAiStatus,
  setNativeRtsStatus,
} from './settingsDialog.js';
import {
  bindArchives,
  openSavesDialog,
  renderSavesAndReplays,
  setPublishReplayState,
  resetPublishPanels,
} from './savesDialog.js';
import { openEndgame, enableEndgameReplay, setEndgameDebrief } from './endgameDialog.js';
import { bindLobbyDialog, bindLobbyEvents } from './lobbyBindings.js';
import { bindHelpControls, renderHelpHotkeys, openHelp, syncHelpManualFactionCopy } from './helpDialog.js';

export class DialogsController {
  onDeploy: (config: unknown) => void;
  onStartSkirmish: (config: unknown) => void;
  onGuidedSkirmish: (config: unknown) => void;
  onLaunchCampaign: (request: CampaignLaunchRequest) => void | Promise<void>;
  campaignStorage: CampaignProfileStorageLike | null;
  readonly campaignEnabled: boolean;
  onPauseChange: (paused: boolean) => void;
  onReplay: (config?: unknown) => void;
  onNewSeedRematch: (config?: unknown) => void;
  onSwapSidesRematch: (config?: unknown) => void;
  onContinueEndless: () => void;
  onNextOperation: (config?: unknown) => void;
  onReplayCoach: () => void;
  onUiClick: () => void;
  onSurrender: () => void;
  onLobbyOpen: (info: { isPauseMenu: boolean }) => void;
  onCommandMenuAction: (
    action: 'settings' | 'saves' | 'tech' | 'manual' | 'skirmish' | 'restart_chapter' | 'campaign_desk'
  ) => void;
  onFactionPreview: (factionId: string) => void;
  onSettingsChange: (patch: DialogsSettingsState) => void;
  onTestSfx: () => void;
  onNextTrack: () => void;
  onCycleSpeed: () => void;
  onResetSettings: () => void;
  onTechAction: (kind: string, id: string) => void;
  onResumeAutosave: () => void;
  onDiscardAutosave: () => void;
  onHostMultiplayer: (callsign: string, lobbyCfg: unknown) => void;
  onJoinMultiplayer: (code: string, callsign: string) => void;
  onQuickMatch: (callsign: string, desiredPlayers: number, lobbyCfg: unknown) => void | Promise<void>;
  onRefreshOpenLobbies: () => void;
  onTogglePublicLobby: () => void;
  onToggleSpectatorHost: () => void;
  onLeaveMultiplayer: () => void;
  onMultiplayerLobbyConfigChange: (config: unknown) => void;
  onMultiplayerHostSlotChange: (slotIndex: number, patch: Partial<LobbySlotConfig>) => void;
  onMultiplayerMySlotChange: (patch: Partial<LobbySlotConfig>) => void;
  onMultiplayerChat: (text: string, scope?: string) => void;
  onMultiplayerLaunch: (options?: unknown) => void;
  onManualCreateOffer: (callsign?: string) => void;
  onManualAcceptOffer: (offerText: string, callsign?: string) => void;
  onManualCompleteAnswer: (answerText: string) => void;
  onDownloadLocalAi: () => void;
  onInstallVoicePack: () => void;
  onToggleFullscreen: () => void;
  onOpenSaves: () => void;
  onSaveSlot: (slotId: string, customName?: string) => void;
  onLoadSlot: (slotId: string) => void;
  onDeleteSlot: (slotId: string) => void;
  onExportReplay: () => void;
  onPublishReplay: (source: 'current' | string, title: string, scope: 'endgame' | 'saves') => Promise<void> | void;
  onImportReplay: (file: File) => void;
  onPlayStoredReplay: (id: string) => void;
  onDeleteStoredReplay: (id: string) => void;
  onReplaySpeedChange: (speed: number) => void;
  onToggleChatTranslation: (enabled: boolean) => void;
  onModalOpen: () => void;
  onModalClose: () => void;
  onEndgameClose: (choice?: string) => void;

  skirmishDialog: HTMLDialogElement | null = uiById('skirmish-dialog') as HTMLDialogElement | null;
  lobbyStage!: LobbyStage;
  frontViewHost!: FrontViewHost;
  frontMenu!: FrontMenuController;
  frontMultiplayer!: FrontMultiplayerController;
  frontSetup!: FrontSetupController;
  frontMapBrowser!: FrontMapBrowserController;
  matchSetup: HTMLElement | null = uiById('match-setup');
  skirmishForm: HTMLFormElement | null = uiById('skirmish-form') as HTMLFormElement | null;
  btnSetupBack: HTMLButtonElement | null = uiById('btn-setup-back') as HTMLButtonElement | null;
  btnMapsBack: HTMLButtonElement | null = uiById('btn-maps-back') as HTMLButtonElement | null;
  _isPauseMenu = false;
  btnResumeSkirmish: HTMLButtonElement | null = uiById('btn-resume-skirmish') as HTMLButtonElement | null;
  btnDeploySkirmish: HTMLButtonElement | null = uiById('btn-deploy-skirmish') as HTMLButtonElement | null;
  btnGuidedSkirmish: HTMLButtonElement | null = uiById('btn-guided-skirmish') as HTMLButtonElement | null;
  btnEndgameNewSeed: HTMLButtonElement | null = null;
  btnEndgameSwapSides: HTMLButtonElement | null = null;
  btnEndgameContinueEndless: HTMLButtonElement | null = null;
  btnEndgamePlayAgain: HTMLButtonElement | null = null;
  btnEndgameNextOperation: HTMLButtonElement | null = null;
  _endgameCanRematch = true;
  _endgameCanSwapSides = false;
  _endgameCanContinueEndless = false;
  _endgameCanNextOperation = false;
  _endgameNextOperationId: GauntletOperationId | null = null;
  _endgameCommandDesk?: () => void;
  lobbyHistoryBadge: HTMLElement | null = uiById('lobby-history-badge');
  btnLobbySettings: HTMLButtonElement | null = uiById('btn-lobby-settings') as HTMLButtonElement | null;
  btnLobbySaves: HTMLButtonElement | null = uiById('btn-lobby-saves') as HTMLButtonElement | null;
  btnLobbyHelp: HTMLButtonElement | null = uiById('btn-lobby-help') as HTMLButtonElement | null;

  lobbySubtitle: HTMLElement | null = uiById('lobby-subtitle');
  lobbyGamemodeToggle: HTMLElement | null = uiById('lobby-gamemode-toggle');
  lobbyTheaterPanel: HTMLElement | null = uiQuery<HTMLElement>('.lobby-theater-panel');
  lobbyOptionsPanel: HTMLElement | null = uiQuery<HTMLElement>('.lobby-options-panel');
  lobbySiegePanel: HTMLElement | null = uiById('lobby-siege-panel');
  siegeVariantGroup: HTMLElement | null = uiById('siege-variant-group');
  siegeDifficultyGroup: HTMLElement | null = uiById('siege-difficulty-group');
  siegeDefeatGroup: HTMLElement | null = uiById('siege-defeat-group');
  lobbySiegeIncludeWrap: HTMLElement | null = uiById('lobby-siege-include-wrap');
  lobbySiegeIncludeSkirmish: HTMLInputElement | null = uiById(
    'lobby-siege-include-skirmish'
  ) as HTMLInputElement | null;
  lobbyDoomsdayPanel: HTMLElement | null = uiById('lobby-doomsday-panel');
  lobbyDoomsdayHint: HTMLElement | null = uiById('lobby-doomsday-hint');
  doomsdayCapGroup: HTMLElement | null = uiById('doomsday-cap-group');
  doomsdayPaceGroup: HTMLElement | null = uiById('doomsday-pace-group');
  doomsdayWonderGroup: HTMLElement | null = uiById('doomsday-wonder-group');
  lobbyNomadicPanel: HTMLElement | null = uiById('lobby-nomadic-panel');
  lobbyNomadicHint: HTMLElement | null = uiById('lobby-nomadic-hint');
  nomadicDepletionGroup: HTMLElement | null = uiById('nomadic-depletion-group');
  nomadicSuddenDeathGroup: HTMLElement | null = uiById('nomadic-sudden-death-group');
  nomadicCapGroup: HTMLElement | null = uiById('nomadic-cap-group');
  lobbyMonolithPanel: HTMLElement | null = uiById('lobby-monolith-panel');
  lobbyMonolithHint: HTMLElement | null = uiById('lobby-monolith-hint');
  monolithRoleGroup: HTMLElement | null = uiById('monolith-role-group');
  btnMonolithSwapSides: HTMLButtonElement | null = uiById('btn-monolith-swap-sides') as HTMLButtonElement | null;
  monolithDurationGroup: HTMLElement | null = uiById('monolith-duration-group');
  monolithTierGroup: HTMLElement | null = uiById('monolith-tier-group');
  lobbyGauntletPanel: HTMLElement | null = uiById('lobby-gauntlet-panel');
  lobbyGauntletHint: HTMLElement | null = uiById('lobby-gauntlet-hint');
  gauntletOperationGroup: HTMLElement | null = uiById('gauntlet-operation-group');
  gauntletLoadoutGroup: HTMLElement | null = uiById('gauntlet-loadout-group');
  gauntletDifficultyGroup: HTMLElement | null = uiById('gauntlet-difficulty-group');
  gauntletCoopGroup: HTMLElement | null = uiById('gauntlet-coop-group');
  lobbyModeBrief: HTMLElement | null = uiById('lobby-mode-brief');
  /** One line beside the mode name in the lobby header: what the mode is and what to expect. */
  lobbyModeTagline: HTMLElement | null = uiById('lobby-mode-tagline');
  lobbyModeBriefWin: HTMLElement | null = uiById('lobby-mode-brief-win');
  lobbyModeBriefLose: HTMLElement | null = uiById('lobby-mode-brief-lose');
  /** The mode setting option under the pointer or focus; its line previews that option. */
  _modeSettingPreview: { field: ModeSettingField; value: string } | null = null;
  tabMapSurvival: HTMLElement | null = uiById('tab-map-survival');
  tabMapGauntlet: HTMLElement | null = uiById('tab-map-gauntlet');

  autosaveBanner: HTMLElement | null = uiById('autosave-banner');
  autosaveBannerText: HTMLElement | null = uiById('autosave-banner-text');
  btnResumeAutosave: HTMLButtonElement | null = uiById('btn-resume-autosave') as HTMLButtonElement | null;
  btnDiscardAutosave: HTMLButtonElement | null = uiById('btn-discard-autosave') as HTMLButtonElement | null;

  mpBar: HTMLElement | null = uiById('mp-bar');
  mpLiveBar: HTMLElement | null = uiById('mp-live-bar');
  mpCallsignInput: HTMLInputElement | null = uiById('mp-callsign') as HTMLInputElement | null;
  mpCallsignLiveInput: HTMLInputElement | null = uiById('mp-callsign-live') as HTMLInputElement | null;
  mpRoomInput: HTMLInputElement | null = uiById('mp-room-input') as HTMLInputElement | null;
  btnMpJoin: HTMLButtonElement | null = uiById('btn-mp-join') as HTMLButtonElement | null;
  btnMpPublicToggle: HTMLButtonElement | null = uiById('btn-mp-public-toggle') as HTMLButtonElement | null;
  btnMpSpectatorHost: HTMLButtonElement | null = uiById('btn-mp-spectator-host') as HTMLButtonElement | null;
  btnMpSdpToggleLive: HTMLButtonElement | null = uiById('btn-mp-sdp-toggle-live') as HTMLButtonElement | null;
  mpSdpDrawer: HTMLElement | null = uiById('mp-sdp-drawer');
  mpRoomCodeBadge: HTMLElement | null = uiById('mp-room-code-badge');
  btnMpCopyCode: HTMLButtonElement | null = uiById('btn-mp-copy-code') as HTMLButtonElement | null;
  btnMpCopyLink: HTMLButtonElement | null = uiById('btn-mp-copy-link') as HTMLButtonElement | null;
  mpStatusPill: HTMLElement | null = uiById('mp-status-pill');
  mpSnapBadge: HTMLElement | null = uiById('mp-snap-badge');
  btnMpLeave: HTMLButtonElement | null = uiById('btn-mp-leave') as HTMLButtonElement | null;
  btnMpManualOffer: HTMLButtonElement | null = uiById('btn-mp-manual-offer') as HTMLButtonElement | null;
  mpManualOfferOut: HTMLTextAreaElement | null = uiById('mp-manual-offer-out') as HTMLTextAreaElement | null;
  mpManualOfferIn: HTMLTextAreaElement | null = uiById('mp-manual-offer-in') as HTMLTextAreaElement | null;
  btnMpManualAccept: HTMLButtonElement | null = uiById('btn-mp-manual-accept') as HTMLButtonElement | null;
  mpManualAnswerOut: HTMLTextAreaElement | null = uiById('mp-manual-answer-out') as HTMLTextAreaElement | null;
  mpManualAnswerIn: HTMLTextAreaElement | null = uiById('mp-manual-answer-in') as HTMLTextAreaElement | null;
  btnMpManualComplete: HTMLButtonElement | null = uiById('btn-mp-manual-complete') as HTMLButtonElement | null;
  mpChatPanel: HTMLElement | null = uiById('mp-chat-panel');
  mpChatLog: HTMLElement | null = uiById('mp-chat-log');
  mpChatInput: HTMLInputElement | null = uiById('mp-chat-input') as HTMLInputElement | null;
  btnMpChatSend: HTMLButtonElement | null = uiById('btn-mp-chat-send') as HTMLButtonElement | null;
  btnMpChatTranslate: HTMLButtonElement | null = uiById('btn-mp-chat-translate') as HTMLButtonElement | null;
  _chatShowTranslated: boolean = true;
  mpGuestWaitLabel: HTMLElement | null = uiById('mp-guest-wait-label');
  btnMpReady: HTMLButtonElement | null = uiById('btn-mp-ready') as HTMLButtonElement | null;
  btnMpLaunch: HTMLButtonElement | null = uiById('btn-mp-launch') as HTMLButtonElement | null;
  frontRoom: FrontRoomController | null = null;

  lobbySummaryPill: HTMLElement | null = uiById('lobby-summary-pill');
  lobbyLeftTabs: HTMLElement | null = uiById('lobby-left-tabs');
  lobbySetupPane: HTMLElement | null = uiById('lobby-setup-pane');
  lobbyMutatorsPane: HTMLElement | null = uiById('lobby-mutators-pane');
  lobbyMapTabs: HTMLElement | null = uiById('lobby-map-tabs');
  lobbyPrebuiltPanel: HTMLElement | null = uiById('lobby-prebuilt-panel');
  lobbyProceduralPanel: HTMLElement | null = uiById('lobby-procedural-panel');
  lobbyMapCards: HTMLElement | null = uiById('lobby-map-cards');
  lobbyPreviewCanvas: HTMLCanvasElement | null = uiById('lobby-map-preview') as HTMLCanvasElement | null;
  lobbyPreviewBadge: HTMLElement | null = uiById('lobby-preview-badge');
  lobbyPreviewName: HTMLElement | null = uiById('lobby-preview-name');
  lobbyPreviewTag: HTMLElement | null = uiById('lobby-preview-tag');
  lobbyPreviewDesc: HTMLElement | null = uiById('lobby-preview-desc');
  lobbyPreviewSpecs: HTMLElement | null = uiById('lobby-preview-specs');

  procPlayersGroup: HTMLElement | null = uiById('proc-players-group');
  procTheme: HTMLSelectElement | null = uiById('proc-theme') as HTMLSelectElement | null;
  procResources: HTMLSelectElement | null = uiById('proc-resources') as HTMLSelectElement | null;
  procUrban: HTMLSelectElement | null = uiById('proc-urban') as HTMLSelectElement | null;
  procWater: HTMLSelectElement | null = uiById('proc-water') as HTMLSelectElement | null;
  procSeed: HTMLInputElement | null = uiById('proc-seed') as HTMLInputElement | null;
  btnProcRandomize: HTMLButtonElement | null = uiById('btn-proc-randomize') as HTMLButtonElement | null;

  lobbyRosterCount: HTMLElement | null = uiById('lobby-roster-count');
  lobbyTeamPresets: HTMLElement | null = uiById('lobby-team-presets');
  lobbyRosterList: HTMLElement | null = uiById('lobby-roster-list');
  lobbyFactionBrief: HTMLElement | null = uiById('lobby-faction-brief');
  private _briefSlot = 0;
  lobbyCreditsGroup: HTMLElement | null = uiById('lobby-credits-group');
  frontCommanders!: FrontCommandersController | null;

  helpDialog: HTMLDialogElement | null = uiById('help-dialog') as HTMLDialogElement | null;
  helpHotkeyFilter: HTMLInputElement | null = uiById('help-hotkey-filter') as HTMLInputElement | null;
  helpHotkeyCount: HTMLElement | null = uiById('help-hotkey-count');
  helpHotkeyCats: HTMLElement | null = uiById('help-hotkey-cats');
  helpHotkeyRows: HTMLElement | null = uiById('help-hotkey-rows');
  helpHotkeyEmpty: HTMLElement | null = uiById('help-hotkey-empty');
  _helpCategory: string = 'ALL';
  _helpQuery: string = '';
  _helpFaction: string = 'ironbloom';
  techDialog: HTMLDialogElement | null = uiById('tech-dialog') as HTMLDialogElement | null;
  techTreeViewport: HTMLElement | null = uiById('tech-tree-viewport');
  techTreeContainer: HTMLElement | null = uiById('tech-tree-container');
  techInspector: HTMLElement | null = uiById('tech-inspector');
  techNodeTooltip: HTMLElement | null = uiById('tech-node-tooltip');
  techFilterBar: HTMLElement | null = uiById('tech-filter-bar');
  _techFilter: string = 'all';
  _techSelectedId: string = 'yard';
  _techTooltipCleanups: Array<() => void> = [];
  _factionIcons: Record<string, string> | null = null;
  settingsDialog: HTMLDialogElement | null = uiById('settings-dialog') as HTMLDialogElement | null;
  commandMenuDialog: HTMLDialogElement | null = uiById('command-menu-dialog') as HTMLDialogElement | null;
  commandMenuKicker: HTMLElement | null = uiById('command-menu-kicker');
  commandMenuFooter: HTMLElement | null = uiById('command-menu-footer');
  btnCmdResume: HTMLButtonElement | null = uiById('btn-cmd-resume') as HTMLButtonElement | null;
  btnCmdSettings: HTMLButtonElement | null = uiById('btn-cmd-settings') as HTMLButtonElement | null;
  btnCmdSaves: HTMLButtonElement | null = uiById('btn-cmd-saves') as HTMLButtonElement | null;
  btnCmdTech: HTMLButtonElement | null = uiById('btn-cmd-tech') as HTMLButtonElement | null;
  btnCmdManual: HTMLButtonElement | null = uiById('btn-cmd-manual') as HTMLButtonElement | null;
  btnCmdRestartChapter: HTMLButtonElement | null = uiById('btn-cmd-restart-chapter') as HTMLButtonElement | null;
  btnCmdSkirmish: HTMLButtonElement | null = uiById('btn-cmd-skirmish') as HTMLButtonElement | null;
  btnMenuSurrender: HTMLButtonElement | null = uiById('btn-surrender') as HTMLButtonElement | null;
  btnMenuSurrenderLabel: HTMLElement | null = uiById('btn-surrender-label');
  btnMenuSurrenderHint: HTMLElement | null = uiById('btn-surrender-hint');
  btnCmdQuit: HTMLButtonElement | null = uiById('btn-quit-desktop') as HTMLButtonElement | null;
  _surrenderCtrl!: TwoStepSurrenderController;
  _commandMenuReturnFocus: HTMLElement | null = null;
  _wasOnlineCommandMenu: boolean = false;

  setMasterVol: HTMLInputElement | null = uiById('set-master-vol') as HTMLInputElement | null;
  valMasterVol: HTMLElement | null = uiById('val-master-vol');
  setSfxVol: HTMLInputElement | null = uiById('set-sfx-vol') as HTMLInputElement | null;
  valSfxVol: HTMLElement | null = uiById('val-sfx-vol');
  setMusicVol: HTMLInputElement | null = uiById('set-music-vol') as HTMLInputElement | null;
  valMusicVol: HTMLElement | null = uiById('val-music-vol');
  setPanSpeed: HTMLInputElement | null = uiById('set-pan-speed') as HTMLInputElement | null;
  valPanSpeed: HTMLElement | null = uiById('val-pan-speed');
  setSfxMute: HTMLInputElement | null = uiById('set-sfx-mute') as HTMLInputElement | null;
  setMusicMute: HTMLInputElement | null = uiById('set-music-mute') as HTMLInputElement | null;
  setVoicesDisabled: HTMLInputElement | null = uiById('set-voices-disabled') as HTMLInputElement | null;
  setEdgeScroll: HTMLInputElement | null = uiById('set-edge-scroll') as HTMLInputElement | null;
  setShowDebug: HTMLInputElement | null = uiById('set-show-debug') as HTMLInputElement | null;
  setSimSpeed: HTMLButtonElement | null = uiById('set-sim-speed') as HTMLButtonElement | null;
  setQualityGroup: HTMLElement | null = uiById('set-quality');
  setOutlines: HTMLInputElement | null = uiById('set-outlines') as HTMLInputElement | null;
  setShadows: HTMLInputElement | null = uiById('set-shadows') as HTMLInputElement | null;
  setBloom: HTMLInputElement | null = uiById('set-bloom') as HTMLInputElement | null;
  setRayTracing: HTMLInputElement | null = uiById('set-raytracing') as HTMLInputElement | null;
  setCursorLight: HTMLInputElement | null = uiById('set-cursor-light') as HTMLInputElement | null;
  setHdr: HTMLInputElement | null = uiById('set-hdr') as HTMLInputElement | null;
  setHdrStatusEl: HTMLElement | null = uiById('set-hdr-status');
  /** What the browser calls the graphics chip, asked for when the settings open. */
  rendererName?: () => string;
  setLiveSignage: HTMLInputElement | null = uiById('set-live-signage') as HTMLInputElement | null;
  setPerfGovernor: HTMLInputElement | null = uiById('set-perf-governor') as HTMLInputElement | null;
  setWakeLock: HTMLInputElement | null = uiById('set-wake-lock') as HTMLInputElement | null;
  setWakeLockNote: HTMLElement | null = uiById('set-wake-lock-note');
  setNativeRts: HTMLInputElement | null = uiById('set-native-rts') as HTMLInputElement | null;
  btnFullscreenRts: HTMLButtonElement | null = uiById('btn-fullscreen-rts') as HTMLButtonElement | null;
  nativeRtsStatus: HTMLElement | null = uiById('native-rts-status');
  setVoiceCmd: HTMLInputElement | null = uiById('set-voice-cmd') as HTMLInputElement | null;
  btnInstallVoicePack: HTMLButtonElement | null = uiById('btn-install-voice-pack') as HTMLButtonElement | null;
  voicePackStatus: HTMLElement | null = uiById('voice-pack-status');
  setWebmcp: HTMLInputElement | null = uiById('set-webmcp') as HTMLInputElement | null;
  setLocalAi: HTMLInputElement | null = uiById('set-local-ai') as HTMLInputElement | null;
  btnDownloadLocalAi: HTMLButtonElement | null = uiById('btn-download-local-ai') as HTMLButtonElement | null;
  localAiStatus: HTMLElement | null = uiById('local-ai-status');
  setDayNight: HTMLInputElement | null = uiById('set-day-night') as HTMLInputElement | null;
  setWeather: HTMLInputElement | null = uiById('set-weather') as HTMLInputElement | null;
  setMatchIntro: HTMLSelectElement | null = uiById('set-match-intro') as HTMLSelectElement | null;
  setResetCamera: HTMLInputElement | null = uiById('set-reset-camera') as HTMLInputElement | null;
  setFtueStatus: HTMLElement | null = uiById('set-ftue-status');
  btnReplayCoach: HTMLButtonElement | null = uiById('btn-replay-coach') as HTMLButtonElement | null;
  setColorblindMode: HTMLSelectElement | null = uiById('set-colorblind-mode') as HTMLSelectElement | null;
  setCaptions: HTMLInputElement | null = uiById('set-captions') as HTMLInputElement | null;
  setSoundCaptions: HTMLInputElement | null = uiById('set-sound-captions') as HTMLInputElement | null;
  setReducedMotion: HTMLSelectElement | null = uiById('set-reduced-motion') as HTMLSelectElement | null;
  setHudScale: HTMLInputElement | null = uiById('set-hud-scale') as HTMLInputElement | null;
  valHudScale: HTMLElement | null = uiById('val-hud-scale');
  btnResetKeybinds: HTMLButtonElement | null = uiById('btn-reset-keybinds') as HTMLButtonElement | null;
  settingsKeybindsList: HTMLElement | null = uiById('settings-keybinds-list');
  settingsKeybindStatus: HTMLElement | null = uiById('settings-keybind-status');

  menuMasterVol: HTMLInputElement | null = uiById('menu-master-vol') as HTMLInputElement | null;
  menuValMasterVol: HTMLElement | null = uiById('menu-val-master-vol');
  menuSfxVol: HTMLInputElement | null = uiById('menu-sfx-vol') as HTMLInputElement | null;
  menuValSfxVol: HTMLElement | null = uiById('menu-val-sfx-vol');
  menuMusicVol: HTMLInputElement | null = uiById('menu-music-vol') as HTMLInputElement | null;
  menuValMusicVol: HTMLElement | null = uiById('menu-val-music-vol');
  menuQualityGroup: HTMLElement | null = uiById('menu-quality');
  menuOutlines: HTMLInputElement | null = uiById('menu-outlines') as HTMLInputElement | null;
  menuShadows: HTMLInputElement | null = uiById('menu-shadows') as HTMLInputElement | null;
  menuBloom: HTMLInputElement | null = uiById('menu-bloom') as HTMLInputElement | null;

  btnTestSfx: HTMLButtonElement | null = uiById('btn-test-sfx') as HTMLButtonElement | null;
  btnSettingsNextTrack: HTMLButtonElement | null = uiById('btn-settings-next-track') as HTMLButtonElement | null;
  btnSettingsReset: HTMLButtonElement | null = uiById('btn-settings-reset') as HTMLButtonElement | null;

  endgameDialog: HTMLDialogElement | null = uiById('endgame-dialog') as HTMLDialogElement | null;
  endgameKicker: HTMLElement | null = uiById('endgame-kicker');
  endgameTitle: HTMLElement | null = uiById('endgame-title');
  endgameSubtitle: HTMLElement | null = uiById('endgame-subtitle');
  endgameStats: HTMLElement | null = uiById('endgame-stats');
  endgameSiegeCoop: HTMLElement | null = uiById('endgame-siege-coop');
  endgameSiegeCoopRows: HTMLElement | null = uiById('endgame-siege-coop-rows');
  endgameDebrief: HTMLElement | null = uiById('endgame-debrief');
  endgameDebriefGrade: HTMLElement | null = uiById('endgame-debrief-grade');
  endgameDebriefHeadline: HTMLElement | null = uiById('endgame-debrief-headline');
  endgameDebriefTurning: HTMLElement | null = uiById('endgame-debrief-turning');
  endgameDebriefLists: HTMLElement | null = uiById('endgame-debrief-lists');
  endgameDebriefSignoff: HTMLElement | null = uiById('endgame-debrief-signoff');
  btnEndgameExportReplay: HTMLButtonElement | null = uiById('btn-endgame-export-replay') as HTMLButtonElement | null;
  btnEndgamePublishReplay: HTMLButtonElement | null = uiById('btn-endgame-publish-replay') as HTMLButtonElement | null;
  endgamePublishPanel: HTMLElement | null = uiById('endgame-publish-panel');
  endgamePublishTitle: HTMLInputElement | null = uiById('endgame-publish-title') as HTMLInputElement | null;
  btnEndgamePublishConfirm: HTMLButtonElement | null = uiById(
    'btn-endgame-publish-confirm'
  ) as HTMLButtonElement | null;
  endgamePublishStatus: HTMLElement | null = uiById('endgame-publish-status');
  endgamePublishResult: HTMLElement | null = uiById('endgame-publish-result');
  endgamePublishUrl: HTMLInputElement | null = uiById('endgame-publish-url') as HTMLInputElement | null;
  btnEndgameCopyUrl: HTMLButtonElement | null = uiById('btn-endgame-copy-url') as HTMLButtonElement | null;
  endgamePublishOpen: HTMLAnchorElement | null = uiById('endgame-publish-open') as HTMLAnchorElement | null;

  savesDialog: HTMLDialogElement | null = uiById('saves-dialog') as HTMLDialogElement | null;
  savesBackendKicker: HTMLElement | null = uiById('saves-backend-kicker');
  saveSlotNameInput: HTMLInputElement | null = uiById('save-slot-name-input') as HTMLInputElement | null;
  saveSlotsList: HTMLElement | null = uiById('save-slots-list');
  btnReplayExport: HTMLButtonElement | null = uiById('btn-replay-export') as HTMLButtonElement | null;
  btnReplayPublishCurrent: HTMLButtonElement | null = uiById('btn-replay-publish-current') as HTMLButtonElement | null;
  savesPublishPanel: HTMLElement | null = uiById('saves-publish-panel');
  savesPublishTitle: HTMLInputElement | null = uiById('saves-publish-title') as HTMLInputElement | null;
  btnSavesPublishConfirm: HTMLButtonElement | null = uiById('btn-saves-publish-confirm') as HTMLButtonElement | null;
  savesPublishStatus: HTMLElement | null = uiById('saves-publish-status');
  savesPublishResult: HTMLElement | null = uiById('saves-publish-result');
  savesPublishUrl: HTMLInputElement | null = uiById('saves-publish-url') as HTMLInputElement | null;
  btnSavesCopyUrl: HTMLButtonElement | null = uiById('btn-saves-copy-url') as HTMLButtonElement | null;
  savesPublishOpen: HTMLAnchorElement | null = uiById('saves-publish-open') as HTMLAnchorElement | null;
  _savesPublishTargetSource: string = 'current';
  btnReplayImport: HTMLButtonElement | null = uiById('btn-replay-import') as HTMLButtonElement | null;
  replayFileInput: HTMLInputElement | null = uiById('replay-file-input') as HTMLInputElement | null;
  savesReplaySpeedGroup: HTMLElement | null = uiById('saves-replay-speed-group');
  savesReplayStatus: HTMLElement | null = uiById('saves-replay-status');
  replayArchiveList: HTMLElement | null = uiById('replay-archive-list');

  hasActiveMatch: boolean = false;
  _wasPausedBeforeModal: boolean = false;
  _lastSettings!: DialogsSettingsState;
  _keybinds!: KeybindMap;
  _capturingKeybindAction: KeybindActionId | null = null;
  _onKeybindCaptureKeyDown: ((e: KeyboardEvent) => void) | null;
  _previewCacheKey: string | null;
  _previewMap: MapData | null;
  _mapMaker?: MapMaker;
  /** Canvases that still show an older map, and how to draw each once a map arrives. */
  _previewWaiting: Map<HTMLCanvasElement, () => void>;
  _cardGraphCache: Map<string, MapCardGraph>;
  _presetCards?: Readonly<Record<string, MapCardGraph>>;
  _presetCardsLoading?: Promise<void>;
  _presetCardsWait?: Promise<void>;
  _cardQueue: LobbyCardJob[];
  _cardIdleHandle: number | null;
  _previewOffscreen: HTMLCanvasElement | null;
  _previewDebounceTimer!: ReturnType<typeof setTimeout> | null;
  _mapBrowserSnapshot!: {
    procedural: LobbyProceduralConfig;
    mapId: string;
    category: string;
    siegePlayers: number | undefined;
    mapPlayerCount: number;
    slotTeams: number[];
  } | null;
  _autosaveSummary: AutosaveSummary | null;
  _autosaveNotice: string | null;
  _lobbyMode: string;
  _openLobbiesTimer: ReturnType<typeof setInterval> | null;
  mpState: MultiplayerLobbyState;
  lobbyState: LobbyState;
  lobbyMutatorsHost: HTMLElement | null;
  _mutatorHud: ExpansionHud;
  skirmishConfig?: { playerFaction?: string };
  private _dialogSeq = 0;
  _dialogOpenSeq = new WeakMap<HTMLDialogElement, number>();
  private _dialogSuppressSeq = new WeakMap<HTMLDialogElement, number>();

  constructor({
    onDeploy,
    onStartSkirmish,
    onGuidedSkirmish,
    onLaunchCampaign,
    campaignStorage,
    campaignEnabled = CAMPAIGN_ENABLED,
    onPauseChange,
    onReplay,
    onNewSeedRematch,
    onSwapSidesRematch,
    onContinueEndless,
    onNextOperation,
    onReplayCoach,
    onUiClick,
    onFactionPreview,
    onTutorialFaction,
    onSettingsChange,
    onTestSfx,
    onNextTrack,
    onCycleSpeed,
    onResetSettings,
    onTechAction,
    onResumeAutosave,
    onDiscardAutosave,
    onSurrender,
    onLobbyOpen,
    onHostMultiplayer,
    onJoinMultiplayer,
    onQuickMatch,
    onRefreshOpenLobbies,
    onTogglePublicLobby,
    onToggleSpectatorHost,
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
    onInstallVoicePack,
    onToggleFullscreen,
    onOpenSaves,
    onSaveSlot,
    onLoadSlot,
    onDeleteSlot,
    onExportReplay,
    onPublishReplay,
    onImportReplay,
    onPlayStoredReplay,
    onDeleteStoredReplay,
    onReplaySpeedChange,
    onToggleChatTranslation,
    onModalOpen,
    onModalClose,
    onEndgameClose,
    onCommandMenuAction,
  }: DialogsControllerOptions = {}) {
    const deployHandler = onStartSkirmish || onDeploy || (() => {});
    this.onDeploy = deployHandler;
    this.onStartSkirmish = deployHandler;
    this.onGuidedSkirmish = onGuidedSkirmish || deployHandler;
    this.onLaunchCampaign = onLaunchCampaign || (() => {});
    this.campaignStorage = campaignStorage ?? null;
    this.campaignEnabled = campaignEnabled;
    this.onPauseChange = onPauseChange || (() => {});
    this.onReplay = onReplay || (() => {});
    this.onNewSeedRematch = onNewSeedRematch || this.onReplay;
    this.onSwapSidesRematch = onSwapSidesRematch || this.onReplay;
    this.onContinueEndless = onContinueEndless || (() => {});
    this.onNextOperation = onNextOperation || this.onReplay;
    this.onReplayCoach = onReplayCoach || (() => {});
    this.onUiClick = onUiClick || (() => {});
    this.onSurrender = onSurrender || (() => {});
    this.onLobbyOpen = onLobbyOpen || (() => {});
    this.onCommandMenuAction = onCommandMenuAction || (() => {});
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
    this.onToggleSpectatorHost = onToggleSpectatorHost || (() => {});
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
    this.onInstallVoicePack = onInstallVoicePack || (() => {});
    this.onToggleFullscreen = onToggleFullscreen || (() => {});
    this.onOpenSaves = onOpenSaves || (() => {});
    this.onSaveSlot = onSaveSlot || (() => {});
    this.onLoadSlot = onLoadSlot || (() => {});
    this.onDeleteSlot = onDeleteSlot || (() => {});
    this.onExportReplay = onExportReplay || (() => {});
    this.onPublishReplay = onPublishReplay || (() => {});
    this.onImportReplay = onImportReplay || (() => {});
    this.onPlayStoredReplay = onPlayStoredReplay || (() => {});
    this.onDeleteStoredReplay = onDeleteStoredReplay || (() => {});
    this.onReplaySpeedChange = onReplaySpeedChange || (() => {});
    this.onToggleChatTranslation = onToggleChatTranslation || (() => {});
    this.onModalOpen = onModalOpen || (() => {});
    this.onModalClose = onModalClose || (() => {});
    this.onEndgameClose = onEndgameClose || (() => {});
    this._cacheLobbyControls();
    this._cacheModalControls();
    this._onKeybindCaptureKeyDown = null;
    this._previewCacheKey = null;
    this._previewMap = null;
    this._previewWaiting = new Map();
    this._mapMaker = new MapMaker((made) => {
      if (made) keepMap(made.key, made.data);
      // Drawing takes a canvas off the list, or puts it back when its map is still to come.
      for (const draw of [...this._previewWaiting.values()]) draw();
    });
    this._cardGraphCache = new Map();
    this._cardQueue = [];
    this._cardIdleHandle = null;
    this._previewOffscreen = null;
    this._previewDebounceTimer = null;
    this._mapBrowserSnapshot = null;
    this._autosaveSummary = null;
    this._autosaveNotice = null;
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
      isSpectatorHost: false,
      hostName: 'Commander',
      publicMode: false,
      publicListed: false,
      snapNegotiated: false,
      dataChannelOpenMs: null,
      connectionPhase: 'offline',
      trackerConnectedCount: 0,
      trackerTotalCount: 0,
      slots: [],
    };

    const procDefaults = PROCEDURAL_OPTIONS?.defaults || {};
    this.lobbyState = {
      gameMode: 'skirmish',
      siegeConfig: { ...SIEGE_PROTOCOL_CONFIG.defaults },
      monolithSiegeConfig: { ...MONOLITH_SIEGE_CONFIG.defaults },
      superweaponConfig: { ...SUPERWEAPON_RACE_CONFIG.defaults },
      nomadicConfig: { ...NOMADIC_PROTOCOL_CONFIG.defaults },
      gauntletConfig: normalizeGauntletConfig(TACTICAL_GAUNTLET_CONFIG.defaults),
      siegePlayers: 1,
      gauntletPlayers: 1,
      includeSkirmishMaps: false,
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
      modeMaps: {},
      slots: Array.from({ length: 6 }, (_, i) => ({
        slotIndex: i,
        isHuman: i === 0,
        faction: DEFAULT_SLOT_FACTIONS[i],
        difficulty: 'normal',
        allianceTeam: i + 1,
        colorIndex: i,
      })),
    };

    this.lobbyMutatorsHost = typeof document !== 'undefined' ? uiById('lobby-mutators-host') : null;
    this._mutatorHud = new ExpansionHud();
    if (this.lobbyMutatorsHost) {
      this._mutatorHud.mount({
        mutatorsContainer: this.lobbyMutatorsHost,
        mutators: this.lobbyState.mutators,
        onMutatorChange: (nextMutators) => {
          if (this._lobbyMode === 'multiplayer' && this.mpState.role === 'guest') {
            this._mutatorHud?.syncMutators?.(this.lobbyMutatorsHost, this.lobbyState.mutators);
            this.frontRoom?.syncGuestReadonlyControls(true, { mutatorsHost: this.lobbyMutatorsHost });
            return;
          }
          this.lobbyState.mutators = { ...EXPANSION_MUTATOR_DEFAULTS, ...nextMutators };
          this._renderModeBrief();
          this.frontSetup?.syncMutatorBadge(
            this._getLobbyGameMode(),
            this.lobbyState.siegeConfig?.variant,
            this.lobbyState.mutators
          );
          this._renderSummaryPill();
          this._notifyMpHostConfig();
          this.onUiClick();
        },
      });
    }
    this._initializeFrontViews(onTutorialFaction);

    this._installSwitchFallback();
    this._bindEvents();
    this._bindLobbyEvents();
    this._bindTechGraphControls();
    this._bindHelpControls();
    this._bindCommandMenuControls();
    this._installClosedByFallback();
    // openSkirmish draws the preview before the lobby shows.
    this._renderLobbyAll(false);
  }

  private _initializeFrontViews(onTutorialFaction: ((factionId: string) => void) | undefined): void {
    this.frontViewHost = new FrontViewHost(this.skirmishDialog);
    this.frontMenu = new FrontMenuController({
      onOpenSetup: (mode) => {
        this.onUiClick();
        if (this.mpState.role === 'offline') this.setLobbyMode('solo');
        this._selectGameMode(mode);
        this.setFrontView('setup');
      },
      onHostOnline: (mode) => {
        this.onUiClick();
        this._selectGameMode(mode);
        this.setLobbyMode('multiplayer');
        this.setFrontView('setup');
        const callsign =
          (this.mpCallsignInput?.value || this.mpCallsignLiveInput?.value || 'Commander').trim() || 'Commander';
        this.onHostMultiplayer(callsign, this._buildMpLobbyConfig());
      },
      onOpenMultiplayer: () => {
        this.onUiClick();
        this.setLobbyMode('multiplayer');
        this.setFrontView('multiplayer');
        this._syncOpenLobbiesPolling();
      },
      onTutorialFaction,
      onGuidedSkirmish: (faction) => {
        this.onUiClick();
        if (this.mpState.role === 'offline') this.setLobbyMode('solo');
        const saved = loadSkirmishSetup();
        if (saved && (!saved.gameMode || saved.gameMode === 'skirmish')) {
          this.setSkirmishOptions(skirmishSetupToOptions(saved));
        } else if (this._getLobbyGameMode() !== 'skirmish') {
          this._selectGameMode('skirmish');
        }
        this.lobbyState.slots[0].faction = faction;
        this.skirmishDialog?.close('guided');
      },
      onOpenSettings: () => {
        this.onUiClick();
        this.openSettings(this._lastSettings, { currentlyPaused: true });
      },
      onLaunchCampaign: (request) => {
        this.onUiClick();
        return this.onLaunchCampaign(request);
      },
      campaignStorage: this.campaignStorage,
      campaignEnabled: this.campaignEnabled,
      getBriefContext: (mode) => this._buildFrontBriefContext(mode),
      renderMapThumbnail: (mapId, canvas) => this._renderFrontThumbnail(mapId, canvas),
    });
    this.frontMultiplayer = new FrontMultiplayerController({
      onCommandMenu: () => this.openCommandMenu({ menuOnly: true }),
      onBack: () => {
        this.setLobbyMode('solo');
        this.setFrontView('menu');
      },
      onQuickMatch: async (callsign, desiredPlayers) => {
        const lobbyCfg = this._buildQuickMatchLobbyConfig(desiredPlayers);
        await this.onQuickMatch(callsign, desiredPlayers, lobbyCfg);
      },
      onHostPrivate: (callsign) => {
        this.onHostMultiplayer(callsign, this._buildMpLobbyConfig());
      },
      onJoinByCode: (code, callsign) => {
        this.onJoinMultiplayer(code, callsign);
      },
      onRefreshLobbies: () => {
        this.onRefreshOpenLobbies();
      },
      onToggleManualLink: () => {
        this._toggleSdpDrawer();
      },
      isSdpOpen: (target) => this._isSdpEscapeTarget(target || null),
      onCloseSdp: () => {
        this._closeSdpDrawer();
      },
      onUiClick: () => {
        this.onUiClick();
      },
      renderMapThumbnail: (mapId, canvas) => this._renderFrontThumbnail(mapId, canvas),
    });
    this.frontSetup = new FrontSetupController({
      onSelectMode: (mode) => {
        if (this._lobbyMode === 'multiplayer' && this.mpState.role === 'guest') return;
        this._selectGameMode(mode);
      },
      onUiClick: () => this.onUiClick(),
    });
    this.frontCommanders = new FrontCommandersController({
      onSelectMapPlayerCount: (count) => {
        if (this._lobbyMode === 'multiplayer' && this.mpState.role === 'guest') return;
        this._selectMapCategory(String(count));
      },
      onUiClick: () => this.onUiClick(),
    });
    this.frontMapBrowser = new FrontMapBrowserController({
      getMode: () => this._getLobbyGameMode(),
      getIncludeSkirmishMaps: () => Boolean(this.lobbyState.includeSkirmishMaps),
      getSelectedMapId: () => this.lobbyState.mapId,
      isProceduralEnabled: () => Boolean(this.lobbyState.procedural.enabled),
      getProceduralState: () => ({ ...this.lobbyState.procedural }),
      setProceduralState: (patch: Partial<ProceduralDraftState>, refreshPreview = true) => {
        const next = { ...this.lobbyState.procedural, ...patch };
        if (this._isSiegeMode()) {
          next.players = Math.max(2, Math.min(4, Number(next.players) || 2));
        }
        this.lobbyState.procedural = next;
        this._renderSummaryPill();
        this._notifyMpHostConfig();
        if (refreshPreview && (this.lobbyState.procedural.enabled || this.lobbyState.mapId === 'procedural')) {
          this._schedulePreviewRender(40);
        }
      },
      getSiegeConfig: () => normalizeSiegeConfig(this.lobbyState.siegeConfig),
      isGuestReadonly: () => this._lobbyMode === 'multiplayer' && this.mpState.role === 'guest',
      onSelectStepMap: (mapId: string) => this._commitSelectedMap(mapId),
      onCommitBrowserSelection: ({ mapId, playerFilter }) => {
        this._mapBrowserSnapshot = null;
        this._commitSelectedMap(mapId, playerFilter);
        this.setFrontView('setup');
      },
      onCancelBrowser: (restoreProc) => {
        const snap = this._mapBrowserSnapshot;
        this._mapBrowserSnapshot = null;
        if (this._previewDebounceTimer) {
          clearTimeout(this._previewDebounceTimer);
          this._previewDebounceTimer = null;
        }
        if (snap) {
          this.lobbyState.procedural = {
            ...structuredClone(snap.procedural),
            seedText: snap.procedural.seedText ?? String(snap.procedural.seed),
          };
          this.lobbyState.mapId = snap.mapId;
          this.lobbyState.category = snap.category;
          if (snap.siegePlayers !== undefined) {
            this.lobbyState.siegePlayers = snap.siegePlayers;
          }
          for (let i = 0; i < Math.min(this.lobbyState.slots.length, snap.slotTeams.length); i++) {
            this.lobbyState.slots[i].allianceTeam = snap.slotTeams[i];
          }
          if (this.procSeed) {
            this.procSeed.value = this.lobbyState.procedural.seedText ?? String(this.lobbyState.procedural.seed);
          }
          this._renderLobbyAll();
          this._notifyMpHostConfig();
        } else if (restoreProc) {
          this.lobbyState.procedural = {
            ...structuredClone(restoreProc),
            seedText: restoreProc.seedText ?? String(restoreProc.seed),
          };
          if (this.procSeed) {
            this.procSeed.value = this.lobbyState.procedural.seedText ?? String(this.lobbyState.procedural.seed);
          }
          this._renderProceduralControls();
        }
        this.setFrontView('setup');
      },
      onOpenBrowserView: () => {
        this.setFrontView('maps');
      },
      queueCardThumbnail: (deps) => {
        const activeSlots = this.lobbyState.slots.slice(0, deps.players ?? this._getActivePlayerCount());
        const baseColors = activeSlots.map((s) => getTeamColor(s.colorIndex).primaryHex);
        const job: LobbyCardJob = {
          mapId: deps.mapId,
          theme: deps.theme,
          players: deps.players,
          canvas: deps.canvas,
          thumb: deps.thumb,
          baseColors,
        };
        const cached = this._peekCardGraph(deps.mapId, deps.theme, deps.players);
        if (cached) {
          this._drawCardGraph(job, cached);
        } else {
          deps.thumb.classList.add('is-pending');
          this._cardQueue.push(job);
        }
      },
      cancelCardQueue: () => this._cancelCardQueue(),
      pumpCardQueue: () => this._pumpCardQueue(),
      renderDetailPreview: (canvas, mapId) => this._renderMapPreviewCanvas(canvas, mapId),
      onUiClick: () => this.onUiClick(),
    });
    this.frontRoom = new FrontRoomController({
      getRoomCode: () => this.mpState.roomCode || '',
      getInviteUrl: () => buildRoomInviteUrl(this.mpState.roomCode, getAssetRoot(), window.location.href),
      getPublicMode: () => Boolean(this.mpState.publicMode),
      onTogglePublicLobby: () => this.onTogglePublicLobby(),
      onToggleSpectatorHost: () => this.onToggleSpectatorHost(),
      onToggleAgents: () => this.onMultiplayerLobbyConfigChange({ allowAgents: !this.mpState.allowAgents }),
      onToggleSdpDrawer: () => this._toggleSdpDrawer(),
      onLeaveRoom: () => this.onLeaveMultiplayer(),
      onSendChat: (text) => this.onMultiplayerChat(text, 'all'),
      onToggleChatTranslation: (showTranslated) => {
        this._chatShowTranslated = showTranslated;
        this.onToggleChatTranslation(showTranslated);
      },
      onToggleReady: () => {
        // Flush any uncommitted live callsign edit first so the blur/change does not race the ready toggle (#297).
        if (this.mpCallsignLiveInput && this.mpCallsignLiveInput.value.trim()) {
          const clean = this.mpCallsignLiveInput.value.trim().slice(0, 18);
          try {
            localStorage.setItem('malfuture_callsign', clean);
          } catch {}
        }
        let mySlot = this.mpState.localTeam >= 0 ? this.mpState.slots[this.mpState.localTeam] : undefined;
        if ((!mySlot || mySlot.type !== 'human') && this.mpState.localPeerId) {
          mySlot = this.mpState.slots.find((s) => s && s.type === 'human' && s.peerId === this.mpState.localPeerId);
        }
        if (!mySlot || mySlot.type !== 'human') return;
        const nextReady = !mySlot.ready;
        // Optimistically reflect toggled ready state immediately while host confirms (#297).
        mySlot.ready = nextReady;
        this.frontRoom?.syncRoomChrome({
          isOnline: this.mpState.role === 'host' || this.mpState.role === 'guest',
          isHost: this.mpState.role === 'host',
          isGuest: this.mpState.role === 'guest',
          roomCode: this.mpState.roomCode,
          peerCount: this.mpState.peerCount,
          humanCount: this.mpState.slots.filter((s) => s.type === 'human').length,
          maxSlots: this.mpState.slots.filter((s) => s.type !== 'closed').length || 2,
          rttMs: this.mpState.rttMs,
          connectionPhase: this.mpState.connectionPhase,
          trackerConnectedCount: this.mpState.trackerConnectedCount,
          trackerTotalCount: this.mpState.trackerTotalCount,
          snapNegotiated: this.mpState.snapNegotiated,
          dataChannelOpenMs: this.mpState.dataChannelOpenMs,
          publicMode: this.mpState.publicMode,
          publicListed: this.mpState.publicListed,
          isSpectatorHost: Boolean(this.mpState.isSpectatorHost),
          localTeam: mySlot.slotIndex,
          slots: this.mpState.slots,
          gameMode: this.lobbyState?.gameMode,
        });
        this.onMultiplayerMySlotChange({ ready: nextReady });
      },
      onLaunchMatch: () => this.onMultiplayerLaunch(this.getSkirmishOptions()),
      onUiClick: () => this.onUiClick(),
    });
  }

  private _cacheModalControls(): void {
    this._surrenderCtrl = createTwoStepSurrenderController({
      durationMs: 3000,
      onConfirm: () => {
        if (this.commandMenuDialog?.open) {
          this.commandMenuDialog.close('surrender');
        }
        this.onSurrender();
      },
      onStateChange: (state) => {
        this._syncCommandSurrenderUi(state);
      },
    });
    if (this.btnFullscreenRts && isTauriRuntime()) {
      this.btnFullscreenRts.hidden = true;
    }
    this._lastSettings = {};
    this._keybinds = normalizeKeybindMap(undefined);
  }

  private _cacheLobbyControls(): void {
    this.lobbyStage = new LobbyStage(uiById('lobby-stage'));
    this.btnEndgameNewSeed = uiById('btn-endgame-new-seed') as HTMLButtonElement | null;
    this.btnEndgameSwapSides = uiById('btn-endgame-swap-sides') as HTMLButtonElement | null;
    this.btnEndgameContinueEndless = uiById('btn-endgame-continue-endless') as HTMLButtonElement | null;
    this.btnEndgamePlayAgain = uiById('btn-endgame-play-again') as HTMLButtonElement | null;
    this.btnEndgameNextOperation = uiById('btn-endgame-next-operation') as HTMLButtonElement | null;
  }

  _isSiegeMode(): boolean {
    return this.lobbyState?.gameMode === 'siege_protocol';
  }

  _isMonolithSiegeMode(): boolean {
    return this.lobbyState?.gameMode === 'monolith_siege';
  }

  _isDoomsdayMode(): boolean {
    return this.lobbyState?.gameMode === 'superweapon_race';
  }

  _isNomadicMode(): boolean {
    return this.lobbyState?.gameMode === 'nomadic_mcv';
  }

  _isGauntletMode(): boolean {
    return this.lobbyState?.gameMode === 'tactical_gauntlet';
  }

  _getLobbyGameMode():
    | 'skirmish'
    | 'siege_protocol'
    | 'monolith_siege'
    | 'superweapon_race'
    | 'nomadic_mcv'
    | 'tactical_gauntlet' {
    if (this._isSiegeMode()) return 'siege_protocol';
    if (this._isMonolithSiegeMode()) return 'monolith_siege';
    if (this._isDoomsdayMode()) return 'superweapon_race';
    if (this._isNomadicMode()) return 'nomadic_mcv';
    if (this._isGauntletMode()) return 'tactical_gauntlet';
    return 'skirmish';
  }

  _getActivePlayerCount(): number {
    if (
      typeof this._isGauntletMode === 'function'
        ? this._isGauntletMode()
        : this.lobbyState?.gameMode === 'tactical_gauntlet'
    ) {
      return this._lobbyMode === 'multiplayer' ? 2 : 1;
    }
    if (
      typeof this._isSiegeMode === 'function' ? this._isSiegeMode() : this.lobbyState?.gameMode === 'siege_protocol'
    ) {
      if (this.lobbyState.procedural.enabled || this.lobbyState.mapId === 'procedural') {
        const procP = Number(this.lobbyState.procedural.players) || 2;
        return Math.max(2, Math.min(4, procP));
      }
      const mapMax = !SURVIVAL_MAP_BY_ID[this.lobbyState.mapId] ? MAPS[this.lobbyState.mapId]?.players || 4 : 4;
      const minP = this._lobbyMode === 'multiplayer' ? 2 : 1;
      return Math.max(minP, Math.min(4, mapMax, Number(this.lobbyState.siegePlayers) || minP));
    }
    if (this.lobbyState.procedural.enabled || this.lobbyState.mapId === 'procedural') {
      return this.lobbyState.procedural.players || 2;
    }
    const meta = MAPS[this.lobbyState.mapId];
    const supported = getSelectableMapPlayerCounts(meta);
    if (supported) {
      const catPlayers = Number(this.lobbyState.category);
      if (Number.isInteger(catPlayers) && supported.includes(catPlayers)) {
        return catPlayers;
      }
    }
    return meta?.players > 0 ? meta.players : 2;
  }

  _getAllianceModeLabel(slots: LobbySlotConfig[]): string {
    const teamCounts = new Map<number, number>();
    for (const s of slots) {
      teamCounts.set(s.allianceTeam, (teamCounts.get(s.allianceTeam) || 0) + 1);
    }
    const counts = [...teamCounts.values()].sort((a, b) => b - a);
    if (counts.length <= 1) return t('uiFront.lobby.allianceCoop', undefined, 'CO-OP');
    if (counts.length === slots.length) {
      return slots.length === 2
        ? '1v1'
        : t('uiFront.lobby.allianceFfa', { count: slots.length }, `${slots.length}P FFA`);
    }
    return counts.join('v');
  }

  _bindEvents(): void {
    this._bindLobbyDialog();

    const helpDialog = this.helpDialog;
    if (helpDialog) {
      helpDialog.addEventListener(
        'close',
        () => {
          if (this._shouldIgnoreSuppressedClose(helpDialog)) return;
          helpDialog.returnValue = '';
          this.onUiClick();
          if (!this.isAnyModalOpen()) {
            this.onPauseChange(this._wasPausedBeforeModal);
            this.onModalClose();
          }
        },
        listenerOptions(this)
      );
    }

    const techDialog = this.techDialog;
    if (techDialog) {
      techDialog.addEventListener(
        'close',
        () => {
          if (this._shouldIgnoreSuppressedClose(techDialog)) return;
          techDialog.returnValue = '';
          this.onUiClick();
          if (!this.isAnyModalOpen()) {
            this.onPauseChange(this._wasPausedBeforeModal);
            this.onModalClose();
          }
        },
        listenerOptions(this)
      );
    }

    const settingsDialog = this.settingsDialog;
    if (settingsDialog) {
      bindSettingsTabs(
        settingsDialog,
        () => {
          if (this._capturingKeybindAction) this._cancelKeybindCapture();
          this.onUiClick();
        },
        listenerOptions(this)
      );
      settingsDialog.addEventListener(
        'close',
        () => {
          if (this._shouldIgnoreSuppressedClose(settingsDialog)) return;
          this._cancelKeybindCapture();
          settingsDialog.returnValue = '';
          this.onUiClick();
          if (!this.isAnyModalOpen()) {
            this.onPauseChange(this._wasPausedBeforeModal);
            this.onModalClose();
          }
        },
        listenerOptions(this)
      );
    }
    this._bindPreferences();
    this.btnDownloadLocalAi?.addEventListener(
      'click',
      () => {
        this.onUiClick();
        this.onDownloadLocalAi();
      },
      listenerOptions(this)
    );
    this.btnInstallVoicePack?.addEventListener(
      'click',
      () => {
        this.onUiClick();
        this.onInstallVoicePack();
      },
      listenerOptions(this)
    );
    this.btnFullscreenRts?.addEventListener(
      'click',
      () => {
        this.onUiClick();
        this.onToggleFullscreen();
      },
      listenerOptions(this)
    );
    this.btnEndgameExportReplay?.addEventListener(
      'click',
      () => {
        this.onUiClick();
        this.onExportReplay();
      },
      listenerOptions(this)
    );
    this.btnEndgamePublishReplay?.addEventListener(
      'click',
      () => {
        this.onUiClick();
        if (this.endgamePublishPanel) {
          this.endgamePublishPanel.hidden = false;
          this.endgamePublishTitle?.focus();
        }
        if (this.endgamePublishResult) this.endgamePublishResult.hidden = true;
        if (this.endgamePublishStatus) {
          this.endgamePublishStatus.textContent = t(
            'uiFront.publish.editAndUploadEndgame',
            undefined,
            'Edit match title and click Upload & Copy Link.'
          );
        }
      },
      listenerOptions(this)
    );
    this._bindArchives();
  }

  private _bindArchives(): void {
    return bindArchives.call(this);
  }

  private _bindPreferences(): void {
    return bindPreferences.call(this);
  }

  private _bindLobbyDialog(): void {
    return bindLobbyDialog.call(this);
  }

  _bindLobbyEvents(): void {
    return bindLobbyEvents.call(this);
  }

  _buildMpLobbyConfig() {
    const isProc = Boolean(this.lobbyState.procedural.enabled || this.lobbyState.mapId === 'procedural');
    const isSiege = this._isSiegeMode();
    const isMonolith = typeof this._isMonolithSiegeMode === 'function' ? this._isMonolithSiegeMode() : false;
    const isDoomsday = this._isDoomsdayMode();
    const isNomadic = typeof this._isNomadicMode === 'function' ? this._isNomadicMode() : false;
    const isGauntlet = typeof this._isGauntletMode === 'function' ? this._isGauntletMode() : false;
    const rawCount = this._getActivePlayerCount();
    const playerCount = isSiege ? Math.max(2, Math.min(4, rawCount)) : isGauntlet ? 2 : rawCount;
    const seed = parseSeedValue(this.lobbyState.procedural.seedText ?? this.lobbyState.procedural.seed);
    if (isMonolith) {
      normalizeMonolithSlotRoles(this.lobbyState.slots, playerCount);
    }
    const gauntletCfg = isGauntlet ? resolveLobbyGauntletConfig(this.lobbyState) : undefined;
    return {
      gameMode: isSiege
        ? 'siege_protocol'
        : isMonolith
          ? 'monolith_siege'
          : isDoomsday
            ? 'superweapon_race'
            : isNomadic
              ? 'nomadic_mcv'
              : isGauntlet
                ? 'tactical_gauntlet'
                : 'skirmish',
      ...(isSiege
        ? { siegeConfig: normalizeSiegeConfig(this.lobbyState.siegeConfig || SIEGE_PROTOCOL_CONFIG.defaults) }
        : {}),
      ...(isMonolith
        ? {
            monolithSiegeConfig: normalizeMonolithSiegeConfig(
              this.lobbyState.monolithSiegeConfig || MONOLITH_SIEGE_CONFIG.defaults
            ),
            monolithSlotRoles: this.lobbyState.slots
              .slice(0, playerCount)
              .map((s): SiegeRole => (s.siegeRole === 'defender' ? 'defender' : 'attacker')),
          }
        : {}),
      ...(isDoomsday
        ? {
            superweaponConfig: normalizeSuperweaponRaceConfig(
              this.lobbyState.superweaponConfig || SUPERWEAPON_RACE_CONFIG.defaults
            ),
          }
        : {}),
      ...(isNomadic
        ? {
            nomadicConfig: normalizeNomadicConfig(this.lobbyState.nomadicConfig || NOMADIC_PROTOCOL_CONFIG.defaults),
          }
        : {}),
      ...(isGauntlet ? { gauntletConfig: gauntletCfg } : {}),
      mapId:
        isProc && !isGauntlet
          ? 'procedural'
          : this.lobbyState.mapId ||
            (isSiege
              ? 'bastion_caldera'
              : isMonolith
                ? 'monolith_citadel'
                : isNomadic
                  ? 'caravan_wastes'
                  : isGauntlet
                    ? 'gauntlet_blackout'
                    : 'rustbasin'),
      procedural: buildLobbyProceduralPayload(this.lobbyState.procedural, isProc, playerCount, seed),
      startingCredits: this.lobbyState.startingCredits || 1500,
      mutators: { ...EXPANSION_MUTATOR_DEFAULTS, ...(this.lobbyState.mutators || {}) },
      playerCount,
      ...(isSiege
        ? {
            slots: Array.from({ length: playerCount }, (_, i) => ({
              slotIndex: i,
              type: i === 0 ? 'human' : 'open',
              faction: this.lobbyState.slots[i]?.faction || DEFAULT_SLOT_FACTIONS[i % DEFAULT_SLOT_FACTIONS.length],
              allianceTeam: 1,
              aiDifficulty: this.lobbyState.slots[i]?.difficulty || 'normal',
              colorIndex: this.lobbyState.slots[i]?.colorIndex ?? i,
            })),
          }
        : isMonolith
          ? {
              slots: Array.from({ length: playerCount }, (_, i) => {
                const role: SiegeRole = this.lobbyState.slots[i]?.siegeRole === 'defender' ? 'defender' : 'attacker';
                return {
                  slotIndex: i,
                  type: i === 0 ? 'human' : 'open',
                  faction: this.lobbyState.slots[i]?.faction || DEFAULT_SLOT_FACTIONS[i % DEFAULT_SLOT_FACTIONS.length],
                  siegeRole: role,
                  allianceTeam: role === 'defender' ? 1 : 2,
                  aiDifficulty: this.lobbyState.slots[i]?.difficulty || 'normal',
                  colorIndex: this.lobbyState.slots[i]?.colorIndex ?? i,
                };
              }),
            }
          : {}),
    };
  }

  _buildQuickMatchLobbyConfig(desiredPlayers = 0) {
    const base = this._buildMpLobbyConfig();
    const curMode = typeof this._getLobbyGameMode === 'function' ? this._getLobbyGameMode() : 'skirmish';
    const isSiege = curMode === 'siege_protocol';
    const isMonolith = curMode === 'monolith_siege';
    const isGauntlet = curMode === 'tactical_gauntlet';
    const isProc = Boolean(base.procedural?.enabled || base.mapId === 'procedural');
    const rawTarget = [2, 3, 4, 5, 6].includes(Number(desiredPlayers)) ? Number(desiredPlayers) : base.playerCount;
    const targetCount = isGauntlet ? 2 : isSiege ? Math.max(2, Math.min(4, rawTarget)) : rawTarget;
    let mapId = base.mapId;
    if (isProc) {
      base.procedural.players = targetCount;
    } else if (isSiege && SURVIVAL_MAP_BY_ID[mapId]) {
      // Survival maps natively support 1P-4P co-op
    } else if (getSelectableMapPlayerCounts(MAPS[mapId])?.includes(targetCount)) {
      // Multi-player-count maps scale across supported player counts
    } else if (MAPS[mapId]?.players !== targetCount) {
      const matching = getMapsForMode(curMode).find(
        (m) => m.players === targetCount || Boolean(getSelectableMapPlayerCounts(m)?.includes(targetCount))
      );
      if (matching) {
        mapId = matching.id;
      }
    }
    const slots = Array.from({ length: targetCount }, (_, i) => {
      const role: SiegeRole | undefined = isMonolith
        ? this.lobbyState.slots[i]?.siegeRole === 'defender' || (!this.lobbyState.slots[i]?.siegeRole && i === 0)
          ? 'defender'
          : 'attacker'
        : undefined;
      return {
        slotIndex: i,
        type: i === 0 ? 'human' : 'open',
        faction: this.lobbyState.slots[i]?.faction || DEFAULT_SLOT_FACTIONS[i % DEFAULT_SLOT_FACTIONS.length],
        ...(role ? { siegeRole: role } : {}),
        allianceTeam: isSiege ? 1 : isMonolith ? (role === 'defender' ? 1 : 2) : i + 1,
        aiDifficulty: this.lobbyState.slots[i]?.difficulty || 'normal',
        colorIndex: i,
      };
    });
    if (isMonolith) {
      if (!slots.some((s) => s.siegeRole === 'defender')) {
        slots[0].siegeRole = 'defender';
        slots[0].allianceTeam = 1;
      }
      if (!slots.some((s) => s.siegeRole === 'attacker') && slots.length >= 2) {
        slots[slots.length - 1].siegeRole = 'attacker';
        slots[slots.length - 1].allianceTeam = 2;
      }
    }
    return {
      ...base,
      mapId,
      playerCount: targetCount,
      slots,
    };
  }

  _syncOpenLobbiesPolling(): void {
    const shouldPoll = Boolean(
      !document.hidden &&
      this.skirmishDialog?.open &&
      this._lobbyMode === 'multiplayer' &&
      (this.mpState.role || 'offline') === 'offline' &&
      (!this.frontViewHost || this.frontViewHost.currentView === 'multiplayer')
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
          (this.mpState.role || 'offline') === 'offline' &&
          (!this.frontViewHost || this.frontViewHost.currentView === 'multiplayer')
        ) {
          this.onRefreshOpenLobbies();
        } else {
          this._stopOpenLobbiesPolling();
        }
      }, 6000);
    }
  }

  _stopOpenLobbiesPolling(): void {
    if (this._openLobbiesTimer) {
      clearInterval(this._openLobbiesTimer);
      this._openLobbiesTimer = null;
    }
  }

  renderOpenLobbies(
    rooms: OpenLobbyEntry[] = [],
    opts: { loading?: boolean; error?: unknown; unavailable?: boolean } = {}
  ): void {
    this.frontMultiplayer?.renderOpenLobbies(rooms, opts);
  }

  _notifyMpHostConfig(): void {
    if (this._lobbyMode === 'multiplayer' && this.mpState.role === 'host') {
      this.onMultiplayerLobbyConfigChange(this._buildMpLobbyConfig());
    }
  }

  setLobbyMode(mode = 'solo'): void {
    this._lobbyMode = mode === 'multiplayer' ? 'multiplayer' : 'solo';
    if (this._lobbyMode === 'multiplayer' && this._isSiegeMode() && (this.lobbyState.siegePlayers || 1) < 2) {
      this.lobbyState.siegePlayers = 2;
    }
    if (this._isGauntletMode()) {
      const gauntletCount = this._lobbyMode === 'multiplayer' ? 2 : 1;
      this.lobbyState.gauntletPlayers = gauntletCount;
      for (let i = 0; i < 2; i++) {
        if (this.lobbyState.slots[i]) this.lobbyState.slots[i].isHuman = i < gauntletCount;
      }
      this._renderGauntletPanel();
      this._renderMapPreview();
    }
    this._renderMultiplayerChrome();
    this._renderRoster();
    this._renderSummaryPill();
    this._syncOpenLobbiesPolling();
  }

  focusFrontView(view: FrontViewId = this.frontViewHost?.currentView || 'menu'): HTMLElement | null {
    if (view === 'menu') {
      return this.frontMenu?.focusSelectedModeRow() ?? focusFirstInteractive(this.frontMenu?.root || null);
    }
    if (view === 'setup') {
      return focusFirstInteractive(this.matchSetup);
    }
    if (view === 'maps') {
      return focusFirstInteractive(this.frontMapBrowser?.root || null);
    }
    if (view === 'multiplayer') {
      return focusFirstInteractive(this.frontMultiplayer?.root || null);
    }
    return null;
  }

  _captureMapBrowserSnapshot(): void {
    this._mapBrowserSnapshot = {
      procedural: {
        ...structuredClone(this.lobbyState.procedural),
        seedText: this.lobbyState.procedural.seedText ?? String(this.lobbyState.procedural.seed),
      },
      mapId: this.lobbyState.mapId,
      category: this.lobbyState.category,
      siegePlayers: this.lobbyState.siegePlayers,
      mapPlayerCount: this._getActivePlayerCount(),
      slotTeams: this.lobbyState.slots.map((s) => s.allianceTeam),
    };
  }

  setFrontView(view: FrontViewId = 'menu'): FrontViewId {
    const prev = this.frontViewHost?.currentView;
    if (view === 'maps' && prev !== 'maps') {
      this._captureMapBrowserSnapshot();
    }
    const firstVisit = mountView(view);
    const next = this.frontViewHost ? this.frontViewHost.showView(view) : view;
    if (firstVisit) this._renderLobbyAll();
    if (prev === 'maps' && next !== 'maps') {
      this._cancelCardQueue();
    }
    if (next === 'menu') {
      this.frontMenu?.renderBrief();
      this._syncContinueSlot?.();
    } else if (next === 'maps') {
      if (prev === 'maps') this.frontMapBrowser?.renderBrowser();
      else this.frontMapBrowser?.open();
    } else if (next === 'setup') {
      this.frontMapBrowser?.syncBattlefieldColumn();
    }
    if (next === 'multiplayer') {
      this._syncOpenLobbiesPolling();
    } else {
      this._stopOpenLobbiesPolling();
    }
    if (next !== prev) {
      this.focusFrontView(next);
    }
    return next;
  }

  _buildFrontBriefContext(mode: LobbyGameMode): LobbyBriefContext {
    const activeSlots = this.lobbyState.slots.slice(0, this._getActivePlayerCount());
    const localSlot = activeSlots[0];
    const faction = localSlot?.faction || 'ironbloom';
    const superweaponName =
      mode === 'superweapon_race' && faction !== 'random' ? getDefName(BUILDINGS.superweapon, faction) : null;
    return {
      siegeConfig: this.lobbyState.siegeConfig,
      superweaponConfig: this.lobbyState.superweaponConfig,
      nomadicConfig: this.lobbyState.nomadicConfig,
      monolithConfig: this.lobbyState.monolithSiegeConfig,
      monolithRole: localSlot?.siegeRole === 'attacker' ? 'attacker' : 'defender',
      gauntletConfig: this.lobbyState.gauntletConfig,
      gauntletPlayers: this._lobbyMode === 'multiplayer' ? 2 : this.lobbyState.gauntletPlayers || 1,
      mutators: this.lobbyState.mutators,
      superweaponName,
    };
  }

  _renderFrontThumbnail(mapId: string, canvas: HTMLCanvasElement): void {
    const meta = MAPS[mapId];
    if (!meta) return;
    const baseColors = this.lobbyState.slots.slice(0, 6).map((s) => getTeamColor(s.colorIndex).primaryHex);
    const draw = (graph: MapCardGraph): void => {
      const ctx = canvas.getContext?.('2d');
      if (!ctx) return;
      drawWorldGraphDiagram(ctx, graph.data, {
        width: canvas.width,
        height: canvas.height,
        drawBackdrop: true,
        compact: true,
        accentColor: graph.accentColor,
        baseColors,
      });
    };
    const cached = this._peekCardGraph(mapId, meta.theme);
    if (cached) {
      draw(cached);
      return;
    }
    void this.loadPresetCards().then(() =>
      scheduleLobbyIdle(() => {
        if (canvas.isConnected === false) return;
        try {
          draw(this._buildCardGraph(mapId, meta.theme));
        } catch {
          // Ignore thumbnail generation failures in headless test environments
        }
      })
    );
  }

  _syncContinueSlot(): void {
    const isMp = this._lobbyMode === 'multiplayer';
    const activeMapName = MAPS[this.lobbyState.mapId]?.name || this.lobbyState.mapId || 'Active Sector';
    this.frontMenu?.syncContinue({
      isPauseMenu: Boolean(this._isPauseMenu),
      hasActiveMatch: Boolean(this.hasActiveMatch),
      autosaveSummary: this._autosaveSummary,
      autosaveNotice: this._autosaveNotice,
      activeMode: this._getLobbyGameMode(),
      activeMapName,
      activePlayers: this._getActivePlayerCount(),
    });
    if (this.autosaveBanner) {
      this.autosaveBanner.hidden = isMp || (!this._autosaveSummary && !this._autosaveNotice);
    }
  }

  setWebMcpStatus(opts: { enabled: boolean; available: boolean; source: string }): void {
    this.frontRoom?.setWebMcpStatus(opts);
  }

  setCallsign(name: string): string {
    const clean =
      String(name || '')
        .trim()
        .slice(0, 18) || 'Commander';
    try {
      localStorage.setItem('malfuture_callsign', clean);
    } catch {
      // Ignore storage failures
    }
    if (this.mpCallsignInput) this.mpCallsignInput.value = clean;
    if (this.mpCallsignLiveInput) this.mpCallsignLiveInput.value = clean;
    return clean;
  }

  openMultiplayerJoin(code = ''): void {
    this.setLobbyMode('multiplayer');
    const normalized = code ? normalizeRoomCode(code) || String(code).trim().toUpperCase() : '';
    if (this.mpRoomInput && normalized) {
      this.mpRoomInput.value = normalized;
    }
    if (this.skirmishDialog?.open) {
      this.setFrontView('setup');
    } else {
      this.openSkirmish({
        isPauseMenu: false,
        currentlyPaused: true,
        settings: this._lastSettings,
        view: 'setup',
      });
    }
    if (this.frontViewHost?.currentView === 'multiplayer') {
      if (normalized) {
        this.btnMpJoin?.focus();
      } else {
        this.mpRoomInput?.focus();
      }
    }
  }

  _isSdpEscapeTarget(target: HTMLElement | null): boolean {
    if (!this.mpSdpDrawer || this.mpSdpDrawer.hidden) return false;
    const active = typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null;
    const isInside = (el: HTMLElement | null): boolean => {
      let cur = el;
      while (cur) {
        if (
          cur === this.mpSdpDrawer ||
          cur === this.frontMultiplayer?.btnSdpToggle ||
          cur === this.frontRoom?.btnMpSdpToggleLive
        ) {
          return true;
        }
        cur = cur.parentNode as HTMLElement | null;
      }
      return false;
    };
    return isInside(active) || isInside(target);
  }

  _closeSdpDrawer(): void {
    if (!this.mpSdpDrawer) return;
    this.mpSdpDrawer.hidden = true;
    this.frontMultiplayer?.setSdpExpanded(false);
    this.frontRoom?.setSdpExpanded(false);
  }

  _toggleSdpDrawer(): void {
    if (!this.mpSdpDrawer) return;
    const nextHidden = !this.mpSdpDrawer.hidden;
    this.mpSdpDrawer.hidden = nextHidden;
    const expanded = !nextHidden;
    this.frontMultiplayer?.setSdpExpanded(expanded);
    this.frontRoom?.setSdpExpanded(expanded);
  }

  openSdpFallbackDrawer(_reason?: string): void {
    if (this.mpSdpDrawer) {
      this.mpSdpDrawer.hidden = false;
    }
    this.frontMultiplayer?.setSdpExpanded(true);
    this.frontRoom?.setSdpExpanded(true);
  }

  setManualOfferToken(tok: unknown): void {
    this.openSdpFallbackDrawer();
    if (this.mpManualOfferOut) {
      this.mpManualOfferOut.value = String(tok || '');
      this.mpManualOfferOut.focus();
      this.mpManualOfferOut.select?.();
    }
  }

  setManualAnswerToken(tok: unknown): void {
    this.openSdpFallbackDrawer();
    if (this.mpManualAnswerOut) {
      this.mpManualAnswerOut.value = String(tok || '');
      this.mpManualAnswerOut.focus();
      this.mpManualAnswerOut.select?.();
    }
  }

  _refreshChatLines(): void {
    if (this.frontRoom) {
      this.frontRoom.showTranslated = this._chatShowTranslated;
      this.frontRoom.refreshChatLines();
    }
  }

  clearMultiplayerChat(): void {
    this.frontRoom?.clearChat();
  }

  appendMultiplayerChat(msg: MultiplayerChatEntry | null | undefined): HTMLDivElement | undefined {
    if (!this.frontRoom || !msg) return undefined;
    this.frontRoom.showTranslated = this._chatShowTranslated;
    const senderTeam = typeof msg.senderTeam === 'number' ? msg.senderTeam : -1;
    const matchedSlot =
      senderTeam >= 0
        ? this.mpState.slots[senderTeam]
        : this.mpState.slots.find((s) => s.type === 'human' && s.name === msg.senderName);
    const colorIndex = matchedSlot?.colorIndex ?? (senderTeam >= 0 ? senderTeam : undefined);
    return this.frontRoom.appendChatMessage(msg, colorIndex);
  }

  updateMultiplayerChatTranslation(
    line: HTMLElement | null | undefined,
    { translated, sourceLang }: { translated?: string; sourceLang?: string } = {}
  ): void {
    if (!this.frontRoom) return;
    this.frontRoom.showTranslated = this._chatShowTranslated;
    this.frontRoom.updateChatTranslation(line, { translated, sourceLang });
  }

  syncMultiplayerState(state: Partial<MultiplayerLobbyState> & Record<string, any> = {}): void {
    if (!state || typeof state !== 'object') return;
    const prevRole = this.mpState.role || 'offline';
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
    if (lobby.allowAgents !== undefined || this.mpState.role !== prevRole)
      this.mpState.allowAgents = lobby.allowAgents === true;
    if (state.isSpectatorHost !== undefined || lobby.isSpectatorHost !== undefined) {
      this.mpState.isSpectatorHost = Boolean(state.isSpectatorHost ?? lobby.isSpectatorHost);
    }
    if (state.hostName !== undefined || lobby.hostName !== undefined) {
      this.mpState.hostName = String(state.hostName ?? lobby.hostName ?? 'Commander');
    }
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
    if (state.trackerConnectedCount !== undefined) {
      this.mpState.trackerConnectedCount = Math.max(0, Number(state.trackerConnectedCount) || 0);
    }
    if (state.trackerTotalCount !== undefined) {
      this.mpState.trackerTotalCount = Math.max(0, Number(state.trackerTotalCount) || 0);
    }
    if (Array.isArray(lobby.slots)) {
      this.mpState.slots = lobby.slots.map((s: Partial<LobbySlotConfig>, idx: number) => ({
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
        ...(s.siegeRole === 'defender' || s.siegeRole === 'attacker' ? { siegeRole: s.siegeRole } : {}),
        aiDifficulty: s.aiDifficulty || s.difficulty || 'normal',
        ready: Boolean(s.ready),
        colorIndex: s.colorIndex ?? idx,
      }));
    }

    // If entering host/guest role, ensure multiplayer room setup view is active
    const nextRole = this.mpState.role || 'offline';
    let viewChangedTo: FrontViewId | null = null;
    if (nextRole === 'host' || nextRole === 'guest') {
      this._lobbyMode = 'multiplayer';
      if (this.frontViewHost && this.frontViewHost.currentView !== 'setup') {
        this.frontViewHost.showView('setup');
        viewChangedTo = 'setup';
      }
    } else if ((prevRole === 'host' || prevRole === 'guest') && nextRole === 'offline') {
      if (
        this.skirmishDialog?.open &&
        this.frontViewHost?.currentView === 'setup' &&
        this._lobbyMode === 'multiplayer'
      ) {
        this.frontViewHost.showView('multiplayer');
        viewChangedTo = 'multiplayer';
      }
    }

    // Sync gameMode & mode-specific configs from authoritative lobby state
    if (lobby.gameMode === 'siege_protocol' || lobby.siegeConfig) {
      this.lobbyState.gameMode = 'siege_protocol';
      this.lobbyState.siegeConfig = normalizeSiegeConfig(lobby.siegeConfig);
      if (Array.isArray(lobby.slots) && lobby.slots.length >= 1) {
        this.lobbyState.siegePlayers = Math.max(1, Math.min(4, lobby.slots.length));
      }
      if (lobby.mapId && lobby.mapId !== 'procedural' && !SURVIVAL_MAP_BY_ID[lobby.mapId]) {
        this.lobbyState.includeSkirmishMaps = true;
      }
    } else if (lobby.gameMode === 'monolith_siege' || lobby.monolithSiegeConfig) {
      this.lobbyState.gameMode = 'monolith_siege';
      this.lobbyState.monolithSiegeConfig = normalizeMonolithSiegeConfig(lobby.monolithSiegeConfig);
      for (let i = 0; i < this.mpState.slots.length && i < this.lobbyState.slots.length; i++) {
        const ms = this.mpState.slots[i];
        if (ms.siegeRole === 'defender' || ms.siegeRole === 'attacker') {
          this.lobbyState.slots[i].siegeRole = ms.siegeRole;
          this.lobbyState.slots[i].allianceTeam = ms.siegeRole === 'defender' ? 1 : 2;
        }
      }
      normalizeMonolithSlotRoles(this.lobbyState.slots, Math.max(2, this.mpState.slots.length || 2));
    } else if (lobby.gameMode === 'superweapon_race' || lobby.superweaponConfig) {
      this.lobbyState.gameMode = 'superweapon_race';
      this.lobbyState.superweaponConfig = normalizeSuperweaponRaceConfig(lobby.superweaponConfig);
    } else if (lobby.gameMode === 'nomadic_mcv' || lobby.nomadicConfig) {
      this.lobbyState.gameMode = 'nomadic_mcv';
      this.lobbyState.nomadicConfig = normalizeNomadicConfig(lobby.nomadicConfig);
    } else if (lobby.gameMode === 'tactical_gauntlet' || lobby.gauntletConfig) {
      this.lobbyState.gameMode = 'tactical_gauntlet';
      this.lobbyState.gauntletConfig = normalizeGauntletConfig(lobby.gauntletConfig);
      this.lobbyState.gauntletPlayers = 2;
    } else if (lobby.gameMode === 'skirmish') {
      this.lobbyState.gameMode = 'skirmish';
    }

    // Sync map, procedural, and credits from authoritative lobby state
    if (lobby.mapId) {
      if (GAUNTLET_MAP_BY_ID[lobby.mapId] || this.lobbyState.gameMode === 'tactical_gauntlet') {
        const opId = GAUNTLET_MAP_BY_ID[lobby.mapId]
          ? lobby.mapId
          : this.lobbyState.gauntletConfig?.operationId || 'gauntlet_blackout';
        this.lobbyState.mapId = opId;
        this.lobbyState.category = 'gauntlet';
        this.lobbyState.procedural.enabled = false;
        this.lobbyState.gauntletConfig = normalizeGauntletConfig({
          ...(this.lobbyState.gauntletConfig || TACTICAL_GAUNTLET_CONFIG.defaults),
          operationId: opId as GauntletOperationId,
        });
      } else if (lobby.mapId === 'procedural' || lobby.procedural?.enabled) {
        this.lobbyState.mapId = 'procedural';
        this.lobbyState.category = 'procedural';
        this.lobbyState.procedural.enabled = true;
      } else if (SURVIVAL_MAP_BY_ID[lobby.mapId]) {
        this.lobbyState.mapId = lobby.mapId;
        this.lobbyState.category = 'survival';
        this.lobbyState.procedural.enabled = false;
      } else if (MAPS[lobby.mapId]) {
        this.lobbyState.mapId = lobby.mapId;
        const supported = getSelectableMapPlayerCounts(MAPS[lobby.mapId]);
        const slotCount = Array.isArray(lobby.slots) ? lobby.slots.length : Number(lobby.procedural?.players);
        const catP =
          supported && Number.isInteger(slotCount) && supported.includes(slotCount)
            ? slotCount
            : MAPS[lobby.mapId].players || 2;
        this.lobbyState.category = String(catP);
        this.lobbyState.procedural.enabled = false;
      }
    }
    applyLobbyProceduralPatch(this.lobbyState.procedural, lobby.procedural);
    if (lobby.startingCredits && Number.isFinite(Number(lobby.startingCredits))) {
      this.lobbyState.startingCredits = Number(lobby.startingCredits);
    }
    if (lobby.mutators && typeof lobby.mutators === 'object') {
      this.lobbyState.mutators = { ...EXPANSION_MUTATOR_DEFAULTS, ...lobby.mutators };
    }

    this._renderLobbyAll();
    this._syncOpenLobbiesPolling();
    if (viewChangedTo) {
      if (viewChangedTo === 'setup') {
        this.frontMapBrowser?.syncBattlefieldColumn();
      }
      this.focusFrontView(viewChangedTo);
    }
  }

  _renderMultiplayerChrome(): void {
    const isMp = this._lobbyMode === 'multiplayer';
    const curMode = this._getLobbyGameMode();
    const isSiege = curMode === 'siege_protocol';
    const isMonolith = curMode === 'monolith_siege';
    const isDoomsday = curMode === 'superweapon_race';
    const isNomadic = curMode === 'nomadic_mcv';
    const isGauntlet = curMode === 'tactical_gauntlet';
    const role = this.mpState.role || 'offline';
    const isOnline = isMp && (role === 'host' || role === 'guest');
    const isHost = isMp && role === 'host';
    const isGuest = isMp && role === 'guest';

    if (this.skirmishDialog) {
      this.skirmishDialog.dataset.gameMode = curMode;
    }
    if (this.lobbySubtitle) {
      this.lobbySubtitle.textContent = getModeBrief(curMode).name;
    }
    this._renderModeBrief();
    if (this.lobbyGamemodeToggle) {
      for (const btn of this.lobbyGamemodeToggle.querySelectorAll<HTMLElement>('[data-game-mode]')) {
        syncSelectedTabButton(btn, btn.dataset.gameMode === curMode, isGuest);
      }
    }
    this.frontSetup?.syncModeChrome(curMode, getModeBrief(curMode, this._getModeBriefContext()), {
      isGuest,
      mutators: this.lobbyState.mutators,
      siegeVariant: this.lobbyState.siegeConfig?.variant,
    });

    if (this.btnSetupBack) {
      this.btnSetupBack.hidden = isOnline;
    }

    // Autosave banner only in solo mode so 1280x720 height stays crisp
    if (this.autosaveBanner) {
      this.autosaveBanner.hidden = isMp || (!this._autosaveSummary && !this._autosaveNotice);
    }

    // Room bar, comms, and footer (delegated to FrontRoomController)
    const slots = this.mpState.slots.length
      ? this.mpState.slots
      : this.lobbyState.slots.slice(0, this._getActivePlayerCount());
    const isSpecHost = Boolean(this.mpState.isSpectatorHost);
    const humanCount = slots.some((s) => s.type === 'human')
      ? slots.filter((s) => s.type === 'human').length
      : isSpecHost
        ? this.mpState.peerCount || 0
        : Math.max(1, (this.mpState.peerCount || 0) + 1);
    const maxSlots = slots.length || this._getActivePlayerCount();

    this.frontRoom?.syncRoomChrome({
      isOnline,
      isHost,
      isGuest,
      roomCode: this.mpState.roomCode || 'MALF-XXXX',
      humanCount,
      maxSlots,
      peerCount: this.mpState.peerCount || 0,
      rttMs: this.mpState.rttMs || 0,
      connectionPhase: this.mpState.connectionPhase || '',
      trackerConnectedCount: this.mpState.trackerConnectedCount,
      trackerTotalCount: this.mpState.trackerTotalCount,
      snapNegotiated: this.mpState.snapNegotiated,
      dataChannelOpenMs: this.mpState.dataChannelOpenMs,
      publicMode: Boolean(this.mpState.publicMode),
      publicListed: Boolean(this.mpState.publicListed),
      isSpectatorHost: isSpecHost,
      allowAgents: this.mpState.allowAgents,
      slots: this.mpState.slots,
      localTeam: this.mpState.localTeam,
      gameMode: this.lobbyState?.gameMode,
    });

    if (isOnline && this.mpCallsignLiveInput && document.activeElement !== this.mpCallsignLiveInput) {
      const mySlot = this.mpState.localTeam >= 0 ? this.mpState.slots[this.mpState.localTeam] : null;
      const fallback = (this.mpCallsignInput?.value || 'Commander').trim() || 'Commander';
      const nextVal = mySlot?.name || (isSpecHost ? this.mpState.hostName || fallback : fallback);
      if (this.mpCallsignLiveInput.value !== nextVal) {
        this.mpCallsignLiveInput.value = nextVal;
      }
    }

    // Guest read-only styling & disabled controls across map, rules, credits, and mutators
    this.lobbyTheaterPanel?.classList.toggle('is-readonly', isGuest);
    if (this.lobbyOptionsPanel) {
      this.lobbyOptionsPanel.hidden = isGauntlet;
      this.lobbyOptionsPanel.classList.toggle('is-readonly', isGuest);
    }
    this.frontRoom?.syncGuestReadonlyControls(isGuest, {
      rulePanels: [
        this.lobbySiegePanel,
        this.lobbyMonolithPanel,
        this.lobbyDoomsdayPanel,
        this.lobbyNomadicPanel,
        this.lobbyGauntletPanel,
      ],
      creditsGroup: this.lobbyCreditsGroup,
      mutatorsHost: this.lobbyMutatorsHost,
    });

    // Swap Faction Brief <-> Live Lobby Chat when online in Multiplayer
    if (this.lobbyFactionBrief) this.lobbyFactionBrief.hidden = isOnline;
    if (this.mpChatPanel) this.mpChatPanel.hidden = !isOnline;

    // Solo action footer buttons
    if (this.btnDeploySkirmish) {
      this.btnDeploySkirmish.hidden = isMp || isOnline;
      const deployFallback = isSiege
        ? 'Deploy Siege'
        : isMonolith
          ? 'Deploy Monolith Siege'
          : isDoomsday
            ? 'Deploy Doomsday'
            : isNomadic
              ? 'Deploy Nomadic'
              : isGauntlet
                ? 'Deploy Operation'
                : 'Deploy Skirmish';
      this.btnDeploySkirmish.textContent = t(`modes.${curMode}.deployLabel`, undefined, deployFallback);
    }
    if (this.btnGuidedSkirmish) this.btnGuidedSkirmish.hidden = isMp || isOnline || curMode !== 'skirmish';
  }

  _selectGameMode(
    mode: 'skirmish' | 'siege_protocol' | 'monolith_siege' | 'superweapon_race' | 'nomadic_mcv' | 'tactical_gauntlet'
  ): void {
    const nextMode:
      | 'skirmish'
      | 'siege_protocol'
      | 'monolith_siege'
      | 'superweapon_race'
      | 'nomadic_mcv'
      | 'tactical_gauntlet' =
      mode === 'siege_protocol'
        ? 'siege_protocol'
        : mode === 'monolith_siege'
          ? 'monolith_siege'
          : mode === 'superweapon_race'
            ? 'superweapon_race'
            : mode === 'nomadic_mcv'
              ? 'nomadic_mcv'
              : mode === 'tactical_gauntlet'
                ? 'tactical_gauntlet'
                : 'skirmish';
    const curMode = this._getLobbyGameMode();
    if (nextMode === curMode) return;
    if (!this.lobbyState.modeMaps) this.lobbyState.modeMaps = {};
    this.lobbyState.modeMaps[curMode] = {
      mapId: this.lobbyState.mapId,
      category: this.lobbyState.category,
      proceduralEnabled: Boolean(this.lobbyState.procedural.enabled),
    };
    const savedModeMap = this.lobbyState.modeMaps[nextMode];
    if (curMode !== 'siege_protocol' && curMode !== 'tactical_gauntlet' && curMode !== 'monolith_siege') {
      this.lobbyState.skirmishCategory = this.lobbyState.category;
      this.lobbyState.skirmishMapId = this.lobbyState.mapId;
      this.lobbyState.skirmishAlliances = this.lobbyState.slots.map((s) => s.allianceTeam);
    }
    if (curMode === 'tactical_gauntlet' && nextMode !== 'tactical_gauntlet') {
      for (let i = 0; i < this.lobbyState.slots.length; i++) {
        this.lobbyState.slots[i].isHuman = i === 0;
      }
    }

    let restoredMpAlliances: number[] | null = null;
    if (nextMode === 'siege_protocol') {
      this.lobbyState.gameMode = 'siege_protocol';
      this.lobbyState.siegeConfig = normalizeSiegeConfig(this.lobbyState.siegeConfig);
      const mpFloor = this._lobbyMode === 'multiplayer' ? 2 : 1;
      this.lobbyState.siegePlayers = Math.max(mpFloor, Math.min(4, Number(this.lobbyState.siegePlayers) || mpFloor));
      for (let i = 0; i < 4; i++) {
        if (this.lobbyState.slots[i]) this.lobbyState.slots[i].allianceTeam = 1;
      }
      if (
        savedModeMap &&
        (this.lobbyState.includeSkirmishMaps
          ? savedModeMap.mapId === 'procedural' || MAPS[savedModeMap.mapId]
          : Boolean(SURVIVAL_MAP_BY_ID[savedModeMap.mapId]))
      ) {
        this.lobbyState.category = savedModeMap.category;
        this.lobbyState.mapId = savedModeMap.mapId;
        this.lobbyState.procedural.enabled = savedModeMap.proceduralEnabled;
      } else if (!this.lobbyState.includeSkirmishMaps) {
        this._ensureSurvivalMapSelected();
      } else if (this.lobbyState.category === '6') {
        this.lobbyState.category = '4';
        this.lobbyState.mapId = MAP_CATALOG.find((m) => m.players === 4)?.id || 'bastion_caldera';
      } else if (this.lobbyState.category === 'procedural') {
        this.lobbyState.procedural.players = Math.max(2, Math.min(4, Number(this.lobbyState.procedural.players) || 2));
      }
      if (
        this.lobbyState.procedural.enabled ||
        this.lobbyState.mapId === 'procedural' ||
        this.lobbyState.category === 'procedural'
      ) {
        this.lobbyState.procedural.players = Math.max(2, Math.min(4, Number(this.lobbyState.procedural.players) || 2));
      }
    } else {
      this.lobbyState.gameMode = nextMode;
      if (nextMode === 'superweapon_race') {
        this.lobbyState.superweaponConfig = normalizeSuperweaponRaceConfig(this.lobbyState.superweaponConfig);
      } else if (nextMode === 'nomadic_mcv') {
        this.lobbyState.nomadicConfig = normalizeNomadicConfig(this.lobbyState.nomadicConfig);
      } else if (nextMode === 'monolith_siege') {
        this.lobbyState.monolithSiegeConfig = normalizeMonolithSiegeConfig(this.lobbyState.monolithSiegeConfig);
      } else if (nextMode === 'tactical_gauntlet') {
        const opFromSaved = savedModeMap && GAUNTLET_MAP_BY_ID[savedModeMap.mapId] ? savedModeMap.mapId : undefined;
        const curOp = opFromSaved
          ? opFromSaved
          : GAUNTLET_MAP_BY_ID[this.lobbyState.gauntletConfig?.operationId || '']
            ? this.lobbyState.gauntletConfig!.operationId
            : getMapsForMode('tactical_gauntlet')[0]?.id || 'gauntlet_blackout';
        this.lobbyState.gauntletConfig = normalizeGauntletConfig({
          ...(this.lobbyState.gauntletConfig || TACTICAL_GAUNTLET_CONFIG.defaults),
          operationId: curOp as GauntletOperationId,
        });
        const lockedCount = this._lobbyMode === 'multiplayer' ? 2 : 1;
        this.lobbyState.gauntletPlayers = lockedCount;
        for (let i = 0; i < 2; i++) {
          if (this.lobbyState.slots[i]) {
            this.lobbyState.slots[i].isHuman = i < lockedCount;
            this.lobbyState.slots[i].allianceTeam = 1;
          }
        }
        this.lobbyState.category = 'gauntlet';
        this.lobbyState.mapId = curOp;
        this.lobbyState.procedural.enabled = false;
      }
      if (
        (curMode === 'siege_protocol' || curMode === 'tactical_gauntlet' || curMode === 'monolith_siege') &&
        nextMode !== 'monolith_siege' &&
        nextMode !== 'tactical_gauntlet'
      ) {
        if (Array.isArray(this.lobbyState.skirmishAlliances) && this.lobbyState.skirmishAlliances.length >= 2) {
          for (let i = 0; i < Math.min(6, this.lobbyState.slots.length); i++) {
            const savedTeam = this.lobbyState.skirmishAlliances[i];
            if (savedTeam != null) this.lobbyState.slots[i].allianceTeam = savedTeam;
          }
        } else {
          this._resetTeamsToFFA(6);
        }
        restoredMpAlliances = this.lobbyState.slots.map((s, idx) => s.allianceTeam ?? idx + 1);
      }
      const prevCat = this.lobbyState.skirmishCategory;
      const prevMap = this.lobbyState.skirmishMapId;
      const tryRestoreSavedModeMap = (mode: LobbyGameMode): boolean => {
        if (
          !savedModeMap ||
          (savedModeMap.mapId !== 'procedural' && !getMapsForMode(mode).some((m) => m.id === savedModeMap.mapId))
        ) {
          return false;
        }
        this.lobbyState.category = savedModeMap.category;
        this.lobbyState.mapId = savedModeMap.mapId;
        this.lobbyState.procedural.enabled = savedModeMap.proceduralEnabled;
        return true;
      };
      const resetDisallowedCategoryToFour = (disallowedMapLookups: ReadonlyArray<Record<string, unknown>>): void => {
        if (
          this.lobbyState.category === 'survival' ||
          this.lobbyState.category === 'gauntlet' ||
          disallowedMapLookups.some((tbl) => Boolean(tbl[this.lobbyState.mapId]))
        ) {
          this.lobbyState.category = '4';
        }
      };
      if (nextMode === 'monolith_siege') {
        if (!tryRestoreSavedModeMap('monolith_siege')) {
          resetDisallowedCategoryToFour([SURVIVAL_MAP_BY_ID, NOMAD_MAP_BY_ID, GAUNTLET_MAP_BY_ID]);
          if (this.lobbyState.category !== 'procedural') {
            const catNum = Number(this.lobbyState.category);
            const validCat = [2, 3, 4, 5, 6].includes(catNum) ? catNum : 4;
            this.lobbyState.category = String(validCat);
            if (validCat === 6) {
              if (!MAPS[this.lobbyState.mapId] || MAPS[this.lobbyState.mapId]?.players !== 6) {
                const sixMap = getMapsForMode('monolith_siege').find((m) => m.players === 6);
                this.lobbyState.mapId = sixMap?.id || 'six_sector_ring';
              }
            } else if (validCat === 5) {
              if (!getSelectableMapPlayerCounts(this.lobbyState.mapId)?.includes(5)) {
                const fiveMap = getMapsForMode('monolith_siege').find((m) =>
                  Boolean(getSelectableMapPlayerCounts(m)?.includes(5))
                );
                this.lobbyState.mapId = fiveMap?.id || 'helios_commons';
              }
            } else if (!SIEGE_MAP_BY_ID[this.lobbyState.mapId]) {
              this.lobbyState.mapId = getMapsForMode('monolith_siege')[0]?.id || 'monolith_citadel';
            }
            this.lobbyState.procedural.enabled = false;
          }
        }
        const activeP = this._getActivePlayerCount();
        normalizeMonolithSlotRoles(this.lobbyState.slots, activeP);
      } else if (nextMode === 'tactical_gauntlet') {
        this.lobbyState.category = 'gauntlet';
        this.lobbyState.procedural.enabled = false;
      } else if (nextMode === 'nomadic_mcv') {
        if (!tryRestoreSavedModeMap('nomadic_mcv')) {
          resetDisallowedCategoryToFour([SURVIVAL_MAP_BY_ID, SIEGE_MAP_BY_ID, GAUNTLET_MAP_BY_ID]);
          if (this.lobbyState.category !== 'procedural') {
            const catNum = Number(this.lobbyState.category);
            if (catNum === 3) {
              if (!MAPS[this.lobbyState.mapId] || MAPS[this.lobbyState.mapId]?.players !== 3) {
                const threeMap = getMapsForMode('nomadic_mcv').find((m) => m.players === 3);
                this.lobbyState.mapId = threeMap?.id || 'triad_foundry';
              }
            } else if (catNum === 5) {
              if (!getSelectableMapPlayerCounts(this.lobbyState.mapId)?.includes(5)) {
                const fiveMap = getMapsForMode('nomadic_mcv').find((m) =>
                  Boolean(getSelectableMapPlayerCounts(m)?.includes(5))
                );
                this.lobbyState.mapId = fiveMap?.id || 'helios_commons';
              }
            } else {
              this.lobbyState.mapId = getMapsForMode('nomadic_mcv')[0]?.id || 'caravan_wastes';
            }
            this.lobbyState.procedural.enabled = false;
          }
        }
      } else if (tryRestoreSavedModeMap(nextMode)) {
        // Restored previously chosen map for this mode
      } else if (
        (curMode === 'siege_protocol' || curMode === 'tactical_gauntlet') &&
        prevCat &&
        prevMap &&
        (prevMap === 'procedural' ||
          (MAPS[prevMap] &&
            !SURVIVAL_MAP_BY_ID[prevMap] &&
            !NOMAD_MAP_BY_ID[prevMap] &&
            !SIEGE_MAP_BY_ID[prevMap] &&
            !GAUNTLET_MAP_BY_ID[prevMap]))
      ) {
        this.lobbyState.category = prevCat;
        this.lobbyState.mapId = prevMap;
        this.lobbyState.procedural.enabled = prevCat === 'procedural' || prevMap === 'procedural';
      } else if (
        this.lobbyState.category === 'survival' ||
        this.lobbyState.category === 'gauntlet' ||
        SURVIVAL_MAP_BY_ID[this.lobbyState.mapId] ||
        NOMAD_MAP_BY_ID[this.lobbyState.mapId] ||
        SIEGE_MAP_BY_ID[this.lobbyState.mapId] ||
        GAUNTLET_MAP_BY_ID[this.lobbyState.mapId]
      ) {
        const targetP = Number(this.lobbyState.category) || 2;
        const fallbackCat = [2, 3, 4, 5, 6].includes(targetP) ? targetP : 2;
        this.lobbyState.category = String(fallbackCat);
        this.lobbyState.mapId =
          MAP_CATALOG.find(
            (m) => m.players === fallbackCat || Boolean(getSelectableMapPlayerCounts(m)?.includes(fallbackCat))
          )?.id || 'rustbasin';
        this.lobbyState.procedural.enabled = false;
      }
      if (curMode === 'monolith_siege' && nextMode !== 'monolith_siege') {
        for (const s of this.lobbyState.slots) delete s.siegeRole;
      }
    }
    this._renderLobbyAll();
    this._notifyMpHostConfig();
    if (
      restoredMpAlliances &&
      this._lobbyMode === 'multiplayer' &&
      this.mpState.role === 'host' &&
      this._getLobbyGameMode() === nextMode
    ) {
      const mpCount = Math.max(2, Math.min(6, this.mpState.slots.length || 2));
      for (let i = 0; i < mpCount; i++) {
        const desired = restoredMpAlliances[i] ?? i + 1;
        if ((this.mpState.slots[i]?.allianceTeam ?? i + 1) !== desired) {
          this.onMultiplayerHostSlotChange(i, { allianceTeam: desired });
        }
      }
    }
  }

  _setGauntletPlayerCount(_count: number): void {
    const clamped = this._lobbyMode === 'multiplayer' ? 2 : 1;
    this.lobbyState.gauntletPlayers = clamped;
    for (let i = 0; i < 2; i++) {
      if (this.lobbyState.slots[i]) {
        this.lobbyState.slots[i].isHuman = i < clamped;
        this.lobbyState.slots[i].allianceTeam = 1;
      }
    }
    this._renderLobbyAll();
    this._notifyMpHostConfig();
  }

  _setSiegeDefenderCount(count: number): void {
    const minP = this._lobbyMode === 'multiplayer' ? 2 : 1;
    const isProc = Boolean(this.lobbyState.procedural.enabled || this.lobbyState.mapId === 'procedural');
    const mapMax =
      !isProc && !SURVIVAL_MAP_BY_ID[this.lobbyState.mapId] ? MAPS[this.lobbyState.mapId]?.players || 4 : 4;
    const clamped = Math.max(minP, Math.min(4, mapMax, Math.floor(Number(count) || minP)));
    this.lobbyState.siegePlayers = clamped;
    if (isProc) {
      this.lobbyState.procedural.players = Math.max(2, Math.min(4, clamped));
    }
    for (let i = 0; i < clamped; i++) {
      if (this.lobbyState.slots[i]) this.lobbyState.slots[i].allianceTeam = 1;
    }
    this._renderLobbyAll();
    this._notifyMpHostConfig();
  }

  _commitSelectedMap(mapId: string, playerFilter = 'all'): void {
    const prevCount = this._getActivePlayerCount();
    if (mapId === 'procedural') {
      this.lobbyState.mapId = 'procedural';
      this.lobbyState.category = 'procedural';
      this.lobbyState.procedural.enabled = true;
      if (this._isSiegeMode()) {
        const clamped = Math.max(2, Math.min(4, Number(this.lobbyState.procedural.players) || 2));
        this.lobbyState.procedural.players = clamped;
        const minP = this._lobbyMode === 'multiplayer' ? 2 : 1;
        this.lobbyState.siegePlayers = Math.max(minP, Math.min(4, clamped));
      }
    } else {
      const meta = MAPS[mapId];
      this.lobbyState.mapId = mapId;
      this.lobbyState.procedural.enabled = false;
      if (this._isGauntletMode() && GAUNTLET_MAP_BY_ID[mapId]) {
        this.lobbyState.category = 'gauntlet';
        this.lobbyState.gauntletConfig = normalizeGauntletConfig({
          ...(this.lobbyState.gauntletConfig || TACTICAL_GAUNTLET_CONFIG.defaults),
          operationId: mapId as GauntletOperationId,
        });
      } else if (SURVIVAL_MAP_BY_ID[mapId]) {
        this.lobbyState.category = 'survival';
      } else if (getSelectableMapPlayerCounts(meta)) {
        const supported = getSelectableMapPlayerCounts(meta)!;
        const filterP = Number(playerFilter);
        const curCatP = Number(this.lobbyState.category);
        const nextP = supported.includes(filterP)
          ? filterP
          : supported.includes(curCatP)
            ? curCatP
            : meta.players || supported[0] || 4;
        this.lobbyState.category = String(nextP);
      } else {
        this.lobbyState.category = String(meta?.players || 2);
      }
      if (this._isSiegeMode() && !SURVIVAL_MAP_BY_ID[mapId]) {
        const minP = this._lobbyMode === 'multiplayer' ? 2 : 1;
        const mapMax = Math.min(4, meta?.players || 4);
        this.lobbyState.siegePlayers = Math.max(minP, Math.min(mapMax, Number(this.lobbyState.siegePlayers) || minP));
      }
    }
    const nextCount = this._getActivePlayerCount();
    if (this._isMonolithSiegeMode()) {
      normalizeMonolithSlotRoles(this.lobbyState.slots, nextCount);
    } else if (!this._isSiegeMode() && !this._isGauntletMode() && nextCount !== prevCount) {
      this._resetTeamsToFFA(nextCount);
    }
    this._renderLobbyAll();
    this._notifyMpHostConfig();
  }

  _ensureSurvivalMapSelected(): void {
    this.lobbyState.category = 'survival';
    this.lobbyState.procedural.enabled = false;
    if (!SURVIVAL_MAP_BY_ID[this.lobbyState.mapId]) {
      this.lobbyState.mapId = getMapsForMode('siege_protocol')[0]?.id || 'bastion_caldera';
    }
  }

  _filterMapsForPlayerCount(curMode: LobbyGameMode, targetPlayers: number): MapMeta[] {
    return getMapsForMode(curMode).filter(
      (m) => m.players === targetPlayers || Boolean(getSelectableMapPlayerCounts(m)?.includes(targetPlayers))
    );
  }

  _setIncludeSkirmishMaps(include: boolean): void {
    this.lobbyState.includeSkirmishMaps = Boolean(include);
    if (!this.lobbyState.includeSkirmishMaps && this._isSiegeMode()) {
      this._ensureSurvivalMapSelected();
    }
    this._renderLobbyAll();
    this._notifyMpHostConfig();
  }

  _selectMapCategory(cat: string): void {
    const prevCount = this._getActivePlayerCount();
    this.lobbyState.category = String(cat);
    if (cat === 'procedural') {
      this.lobbyState.procedural.enabled = true;
      this.lobbyState.mapId = 'procedural';
      if (
        typeof this._isSiegeMode === 'function' ? this._isSiegeMode() : this.lobbyState?.gameMode === 'siege_protocol'
      ) {
        this.lobbyState.procedural.players = Math.max(2, Math.min(4, Number(this.lobbyState.procedural.players) || 2));
      }
    } else if (cat === 'gauntlet') {
      this.lobbyState.procedural.enabled = false;
      const gMaps = getMapsForMode('tactical_gauntlet');
      if (!gMaps.some((m) => m.id === this.lobbyState.mapId) && gMaps.length > 0) {
        this.lobbyState.mapId = gMaps[0].id;
      }
      this.lobbyState.gauntletConfig = normalizeGauntletConfig({
        ...(this.lobbyState.gauntletConfig || TACTICAL_GAUNTLET_CONFIG.defaults),
        operationId: (GAUNTLET_MAP_BY_ID[this.lobbyState.mapId]
          ? this.lobbyState.mapId
          : 'gauntlet_blackout') as GauntletOperationId,
      });
    } else if (cat === 'survival') {
      this.lobbyState.procedural.enabled = false;
      const survivalMaps = getMapsForMode('siege_protocol');
      if (!survivalMaps.some((m) => m.id === this.lobbyState.mapId) && survivalMaps.length > 0) {
        this.lobbyState.mapId = survivalMaps[0].id;
      }
    } else {
      const targetPlayers = Number(cat) || 2;
      this.lobbyState.procedural.enabled = false;
      const curMode = typeof this._getLobbyGameMode === 'function' ? this._getLobbyGameMode() : 'skirmish';
      const mapsForCount = this._filterMapsForPlayerCount(curMode, targetPlayers);
      const currentValid = mapsForCount.some((m) => m.id === this.lobbyState.mapId);
      if (!currentValid && mapsForCount.length > 0) {
        this.lobbyState.mapId = mapsForCount[0].id;
      }
    }
    const nextCount = this._getActivePlayerCount();
    if (this._isMonolithSiegeMode()) {
      normalizeMonolithSlotRoles(this.lobbyState.slots, nextCount);
    } else if (this._isSiegeMode()) {
      if (!SURVIVAL_MAP_BY_ID[this.lobbyState.mapId] && !this.lobbyState.procedural.enabled) {
        const minP = this._lobbyMode === 'multiplayer' ? 2 : 1;
        const mapMax = MAPS[this.lobbyState.mapId]?.players || 4;
        this.lobbyState.siegePlayers = Math.max(minP, Math.min(mapMax, Number(this.lobbyState.siegePlayers) || minP));
      }
    } else if (nextCount !== prevCount) {
      this._resetTeamsToFFA(nextCount);
    }
    this._renderLobbyAll();
    this._notifyMpHostConfig();
  }

  _resetTeamsToFFA(count: number): void {
    for (let i = 0; i < Math.min(count, this.lobbyState.slots.length); i++) {
      this.lobbyState.slots[i].allianceTeam = i + 1;
    }
  }

  _applyTeamPreset(preset: string | undefined, count: number): void {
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
    } else if (preset === '3v2' && count === 5) {
      for (let i = 0; i < 5; i++) slots[i].allianceTeam = i < 3 ? 1 : 2;
    } else if (preset === '3v3' && count === 6) {
      for (let i = 0; i < 6; i++) slots[i].allianceTeam = i < 3 ? 1 : 2;
    } else if (preset === '2v2v2' && count === 6) {
      for (let i = 0; i < 6; i++) slots[i].allianceTeam = Math.floor(i / 2) + 1;
    }
  }

  _selectLeftTab(tabName = 'setup'): void {
    const active = tabName === 'mutators' ? 'mutators' : 'setup';
    if (this.frontSetup) {
      this.frontSetup.syncLeftTab(active);
      return;
    }
    if (this.lobbyLeftTabs) {
      for (const tab of this.lobbyLeftTabs.querySelectorAll<HTMLElement>('[role="tab"]')) {
        const sel = tab.dataset.leftTab === active;
        tab.setAttribute('aria-selected', String(sel));
        tab.tabIndex = sel ? 0 : -1;
      }
    }
    if (this.lobbySetupPane) this.lobbySetupPane.hidden = active !== 'setup';
    if (this.lobbyMutatorsPane) this.lobbyMutatorsPane.hidden = active !== 'mutators';
  }

  _renderLobbyAll(drawPreview = true): void {
    this._renderMultiplayerChrome();
    this._renderSiegePanel();
    this._renderMonolithPanel();
    this._renderDoomsdayPanel();
    this._renderNomadicPanel();
    this._renderGauntletPanel();
    this._renderMapTabs();
    if (drawPreview) this._renderMapCards();
    else this._cancelCardQueue();
    this._renderProceduralControls();
    this._briefSlot = 0;
    this._renderRoster();
    this._renderFactionBrief();
    this._renderCreditsGroup();
    if (this.lobbyMutatorsHost) {
      this._mutatorHud?.syncMutators?.(this.lobbyMutatorsHost, this.lobbyState.mutators);
      this._syncMutatorVisibility();
      const isGuest = this._lobbyMode === 'multiplayer' && this.mpState.role === 'guest';
      this.frontRoom?.syncGuestReadonlyControls(isGuest, { mutatorsHost: this.lobbyMutatorsHost });
    }
    this._renderMapPreview(drawPreview);
    this.frontMapBrowser?.syncBattlefieldColumn();
    this._renderSummaryPill();
    this.syncMatchHistoryBadge();
    this.syncFtueUi();
  }

  _renderSiegePanel(): void {
    const isSiege = this._isSiegeMode();
    if (!this.lobbySiegePanel) return;
    this.lobbySiegePanel.hidden = !isSiege;
    const isGuest = this._lobbyMode === 'multiplayer' && this.mpState.role === 'guest';
    this.lobbySiegePanel.classList.toggle('is-readonly', isGuest);
    if (!isSiege) return;

    const cfg = normalizeSiegeConfig(this.lobbyState.siegeConfig);
    this.lobbyState.siegeConfig = cfg;

    if (this.siegeVariantGroup) {
      for (const btn of this.siegeVariantGroup.querySelectorAll<HTMLElement>('[data-siege-variant]')) {
        const active = btn.dataset.siegeVariant === cfg.variant;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-pressed', String(active));
        btn.tabIndex = active ? 0 : -1;
      }
    }
    if (this.siegeDifficultyGroup) {
      for (const btn of this.siegeDifficultyGroup.querySelectorAll<HTMLElement>('[data-siege-difficulty]')) {
        const active = btn.dataset.siegeDifficulty === cfg.difficulty;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-pressed', String(active));
        btn.tabIndex = active ? 0 : -1;
      }
    }
    if (this.siegeDefeatGroup) {
      for (const btn of this.siegeDefeatGroup.querySelectorAll<HTMLElement>('[data-siege-defeat]')) {
        const active = btn.dataset.siegeDefeat === cfg.defeatRule;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-pressed', String(active));
        btn.tabIndex = active ? 0 : -1;
      }
    }
    this._renderModeSettingDescs('siege_protocol');
    this.frontSetup?.syncRulesValues('siege_protocol', this._getModeBriefContext(), this.lobbyState.startingCredits);
    this._renderModeBrief();
  }

  _renderDoomsdayPanel(): void {
    const isDoomsday = typeof this._isDoomsdayMode === 'function' ? this._isDoomsdayMode() : false;
    if (!this.lobbyDoomsdayPanel) return;
    this.lobbyDoomsdayPanel.hidden = !isDoomsday;
    const isGuest = this._lobbyMode === 'multiplayer' && this.mpState.role === 'guest';
    this.lobbyDoomsdayPanel.classList.toggle('is-readonly', isGuest);
    if (!isDoomsday) return;

    const cfg = normalizeSuperweaponRaceConfig(this.lobbyState.superweaponConfig);
    this.lobbyState.superweaponConfig = cfg;

    if (this.doomsdayCapGroup) {
      for (const btn of this.doomsdayCapGroup.querySelectorAll<HTMLElement>('[data-doomsday-cap]')) {
        const active = btn.dataset.doomsdayCap === String(cfg.catalystCap);
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-pressed', String(active));
        btn.tabIndex = active ? 0 : -1;
      }
    }
    if (this.doomsdayPaceGroup) {
      for (const btn of this.doomsdayPaceGroup.querySelectorAll<HTMLElement>('[data-doomsday-pace]')) {
        const active = btn.dataset.doomsdayPace === cfg.economyPace;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-pressed', String(active));
        btn.tabIndex = active ? 0 : -1;
      }
    }
    if (this.doomsdayWonderGroup) {
      for (const btn of this.doomsdayWonderGroup.querySelectorAll<HTMLElement>('[data-doomsday-wonder]')) {
        const active = Number(btn.dataset.doomsdayWonder) === cfg.wonderCountdownSec;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-pressed', String(active));
        btn.tabIndex = active ? 0 : -1;
      }
    }
    if (this.lobbyDoomsdayHint) {
      const paceMult = getSuperweaponEconomyMult(cfg.economyPace);
      const capLabel =
        cfg.catalystCap === 'unlimited'
          ? t('modes.superweapon.catalystCap.unlimited', undefined, 'Unlimited')
          : String(cfg.catalystCap);
      const techPct = Math.round((1 - getSuperweaponTechTimeMult(cfg.economyPace)) * 100);
      this.lobbyDoomsdayHint.textContent = t(
        'uiFront.lobby.doomsdayHint',
        { pace: paceMult.toFixed(2), techPct, cap: capLabel, wonderSec: cfg.wonderCountdownSec },
        `${paceMult.toFixed(2)}× Pace · -${techPct}% Tech · Cap ${capLabel} · ${cfg.wonderCountdownSec}s Wonder`
      );
    }
    this._renderModeSettingDescs('superweapon_race');
    this.frontSetup?.syncRulesValues('superweapon_race', this._getModeBriefContext(), this.lobbyState.startingCredits);
    this._renderModeBrief();
  }

  _renderNomadicPanel(): void {
    const isNomadic = typeof this._isNomadicMode === 'function' ? this._isNomadicMode() : false;
    if (!this.lobbyNomadicPanel) return;
    this.lobbyNomadicPanel.hidden = !isNomadic;
    const isGuest = this._lobbyMode === 'multiplayer' && this.mpState.role === 'guest';
    this.lobbyNomadicPanel.classList.toggle('is-readonly', isGuest);
    if (!isNomadic) return;

    const cfg = normalizeNomadicConfig(this.lobbyState.nomadicConfig);
    this.lobbyState.nomadicConfig = cfg;

    if (this.nomadicDepletionGroup) {
      for (const btn of this.nomadicDepletionGroup.querySelectorAll<HTMLElement>('[data-nomadic-depletion]')) {
        const active = btn.dataset.nomadicDepletion === cfg.depletionRate;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-pressed', String(active));
        btn.tabIndex = active ? 0 : -1;
      }
    }
    if (this.nomadicSuddenDeathGroup) {
      const sdVal = cfg.suddenDeathMcv ? 'on' : 'off';
      for (const btn of this.nomadicSuddenDeathGroup.querySelectorAll<HTMLElement>('[data-nomadic-sudden-death]')) {
        const active = btn.dataset.nomadicSuddenDeath === sdVal;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-pressed', String(active));
        btn.tabIndex = active ? 0 : -1;
      }
    }
    if (this.nomadicCapGroup) {
      for (const btn of this.nomadicCapGroup.querySelectorAll<HTMLElement>('[data-nomadic-cap]')) {
        const active = Number(btn.dataset.nomadicCap) === cfg.buildingCap;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-pressed', String(active));
        btn.tabIndex = active ? 0 : -1;
      }
    }
    if (this.lobbyNomadicHint) {
      const resPct = Math.round(getNomadicReserveScale(cfg.depletionRate) * 100);
      const packSec = Math.round(cfg.packDurationSec);
      const refundPct = Math.round(cfg.salvageRefundMult * 100);
      const sdLabel = cfg.suddenDeathMcv
        ? t('uiFront.lobby.nomadicSuddenDeath', undefined, 'Sudden Death MCV')
        : t('uiFront.lobby.nomadicStandardDefeat', undefined, 'Standard Defeat');
      this.lobbyNomadicHint.textContent = t(
        'uiFront.lobby.nomadicHint',
        { resPct, packSec, refundPct, sd: sdLabel, cap: cfg.buildingCap },
        `${resPct}% Reserves · ${packSec}s Pack · ${refundPct}% Salvage · ${sdLabel} · Cap ${cfg.buildingCap}`
      );
    }
    this._renderModeSettingDescs('nomadic_mcv');
    this.frontSetup?.syncRulesValues('nomadic_mcv', this._getModeBriefContext(), this.lobbyState.startingCredits);
    this._renderModeBrief();
  }

  /** The faction the local commander picked: their own slot in a multiplayer lobby, slot 1 otherwise. */
  _getLocalSlotFaction(): string | null {
    const isMp = this._lobbyMode === 'multiplayer';
    const localTeam = this.mpState?.localTeam ?? -1;
    const slot = isMp && localTeam >= 0 ? this.mpState.slots?.[localTeam] : this.lobbyState.slots?.[0];
    return slot?.faction || null;
  }

  /** The local commander's Monolith Siege side, read from their slot. */
  _getLocalMonolithRole(): SiegeRole {
    const isMp = this._lobbyMode === 'multiplayer' && (this.mpState.role === 'host' || this.mpState.role === 'guest');
    const slots = isMp && this.mpState.slots.length > 0 ? this.mpState.slots : this.lobbyState.slots;
    const localIdx = isMp && this.mpState.localTeam >= 0 ? this.mpState.localTeam : 0;
    return slots?.[localIdx]?.siegeRole === 'attacker' ? 'attacker' : 'defender';
  }

  _getModeBriefContext(): LobbyBriefContext {
    const faction = this._getLocalSlotFaction();
    const knownFaction = faction && Object.prototype.hasOwnProperty.call(FACTIONS, faction) ? faction : null;
    return {
      siegeConfig: this.lobbyState.siegeConfig,
      monolithConfig: this.lobbyState.monolithSiegeConfig,
      monolithRole: this._getLocalMonolithRole(),
      gauntletConfig: this.lobbyState.gauntletConfig,
      gauntletPlayers: this._getActivePlayerCount(),
      superweaponConfig: this.lobbyState.superweaponConfig,
      nomadicConfig: this.lobbyState.nomadicConfig,
      mutators: this.lobbyState.mutators,
      superweaponName: knownFaction ? getDefName(BUILDINGS.superweapon, knownFaction) : null,
    };
  }

  /** The mode header & route chips: what the selected mode is, and how it is won and lost. */
  _renderModeBrief(): void {
    if (typeof document === 'undefined') return;
    const brief = getModeBrief(this._getLobbyGameMode(), this._getModeBriefContext());
    if (this.frontSetup && (this.frontSetup.winHost || this.frontSetup.loseHost || this.frontSetup.taglineEl)) {
      this.frontSetup.syncModeHeader(brief);
      return;
    }
    if (!this.lobbyModeBrief) return;
    if (this.lobbyModeTagline) {
      this.lobbyModeTagline.textContent = brief.tagline;
      this.lobbyModeTagline.title = `${brief.kind}: ${brief.tagline}`;
    }
    const orLabel = getBriefOrLabel();
    const fill = (host: HTMLElement | null, routes: BriefRoute[]): void => {
      if (!host) return;
      host.replaceChildren(
        ...routes.map((route) => {
          const span = document.createElement('span');
          span.className = 'mode-brief-route';
          span.dataset.or = orLabel;
          span.textContent = route.text;
          span.title = route.detail;
          return span;
        })
      );
    };
    fill(this.lobbyModeBriefWin, brief.win);
    fill(this.lobbyModeBriefLose, brief.lose);
  }

  /** One line under each mode setting saying what the selected (or previewed) option does. */
  _renderModeSettingDescs(mode: LobbyGameMode): void {
    if (typeof document === 'undefined') return;
    const ctx = this._getModeBriefContext();
    for (const field of MODE_SETTING_FIELDS[mode]) {
      const el = uiById(`${field}-desc`);
      if (!el) continue;
      const selected = getModeSettingValue(field, ctx);
      const preview = this._modeSettingPreview?.field === field ? this._modeSettingPreview.value : null;
      el.textContent = describeModeSetting(field, preview ?? selected, ctx);
      el.classList?.toggle('is-preview', preview !== null && preview !== selected);
    }
  }

  _renderMonolithPanel(): void {
    const isMonolith = typeof this._isMonolithSiegeMode === 'function' ? this._isMonolithSiegeMode() : false;
    if (!this.lobbyMonolithPanel) return;
    this.lobbyMonolithPanel.hidden = !isMonolith;
    const isMp = this._lobbyMode === 'multiplayer' && (this.mpState.role === 'host' || this.mpState.role === 'guest');
    const isGuest = this._lobbyMode === 'multiplayer' && this.mpState.role === 'guest';
    this.lobbyMonolithPanel.classList.toggle('is-readonly', isGuest);
    if (!isMonolith) return;

    const cfg = normalizeMonolithSiegeConfig(this.lobbyState.monolithSiegeConfig);
    this.lobbyState.monolithSiegeConfig = cfg;

    const count = this._getActivePlayerCount();
    const activeSlots =
      isMp && this.mpState.slots.length > 0 ? this.mpState.slots : this.lobbyState.slots.slice(0, count);
    normalizeMonolithSlotRoles(activeSlots, count);
    const localRole = this._getLocalMonolithRole();

    if (this.monolithRoleGroup) {
      for (const btn of this.monolithRoleGroup.querySelectorAll<HTMLElement>('[data-monolith-role]')) {
        const active = btn.dataset.monolithRole === localRole;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-pressed', String(active));
        btn.tabIndex = active ? 0 : -1;
      }
      if (this.btnMonolithSwapSides) {
        this.btnMonolithSwapSides.hidden = isGuest;
      }
    }
    if (this.monolithDurationGroup) {
      for (const btn of this.monolithDurationGroup.querySelectorAll<HTMLElement>('[data-monolith-duration]')) {
        const active = Number(btn.dataset.monolithDuration) === cfg.siegeDurationSec;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-pressed', String(active));
        btn.tabIndex = active ? 0 : -1;
      }
    }
    if (this.monolithTierGroup) {
      for (const btn of this.monolithTierGroup.querySelectorAll<HTMLElement>('[data-monolith-tier]')) {
        const active = btn.dataset.monolithTier === cfg.citadelTier;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-pressed', String(active));
        btn.tabIndex = active ? 0 : -1;
      }
    }
    if (this.lobbyMonolithHint) {
      let defCount = 0;
      let atkCount = 0;
      for (let i = 0; i < Math.min(count, activeSlots.length); i++) {
        if (activeSlots[i]?.type === 'closed') continue;
        if (activeSlots[i]?.siegeRole === 'defender') defCount++;
        else atkCount++;
      }
      const defText = tPlural(
        'uiFront.lobby.monolithDefenders',
        defCount,
        { count: defCount },
        `${defCount} ${defCount === 1 ? 'Defender' : 'Defenders'}`
      );
      const atkText = tPlural(
        'uiFront.lobby.monolithAttackers',
        atkCount,
        { count: atkCount },
        `${atkCount} ${atkCount === 1 ? 'Attacker' : 'Attackers'}`
      );
      this.lobbyMonolithHint.textContent = t(
        'uiFront.lobby.monolithHint',
        { defenders: defText, attackers: atkText },
        `${defText} vs ${atkText}`
      );
    }
    this._renderModeSettingDescs('monolith_siege');
    this.frontSetup?.syncRulesValues('monolith_siege', this._getModeBriefContext(), this.lobbyState.startingCredits);
    this._renderModeBrief();
  }

  _renderGauntletPanel(): void {
    const isGauntlet = typeof this._isGauntletMode === 'function' ? this._isGauntletMode() : false;
    if (!this.lobbyGauntletPanel) return;
    this.lobbyGauntletPanel.hidden = !isGauntlet;
    const isGuest = this._lobbyMode === 'multiplayer' && this.mpState.role === 'guest';
    this.lobbyGauntletPanel.classList.toggle('is-readonly', isGuest);
    if (!isGauntlet) return;

    const opId = GAUNTLET_MAP_BY_ID[this.lobbyState.mapId]
      ? this.lobbyState.mapId
      : this.lobbyState.gauntletConfig?.operationId || 'gauntlet_blackout';
    const cfg = normalizeGauntletConfig({
      ...(this.lobbyState.gauntletConfig || TACTICAL_GAUNTLET_CONFIG.defaults),
      operationId: opId as GauntletOperationId,
    });
    this.lobbyState.gauntletConfig = cfg;
    const playerCount = this._getActivePlayerCount();

    if (this.gauntletOperationGroup) {
      for (const btn of this.gauntletOperationGroup.querySelectorAll<HTMLElement>('[data-gauntlet-operation]')) {
        const active = btn.dataset.gauntletOperation === cfg.operationId;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-pressed', String(active));
        btn.tabIndex = active ? 0 : -1;
      }
    }
    if (this.gauntletLoadoutGroup) {
      for (const btn of this.gauntletLoadoutGroup.querySelectorAll<HTMLElement>('[data-gauntlet-loadout]')) {
        const active = btn.dataset.gauntletLoadout === cfg.loadout;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-pressed', String(active));
        btn.tabIndex = active ? 0 : -1;
      }
    }
    if (this.gauntletDifficultyGroup) {
      for (const btn of this.gauntletDifficultyGroup.querySelectorAll<HTMLElement>('[data-gauntlet-difficulty]')) {
        const active = btn.dataset.gauntletDifficulty === cfg.difficulty;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-pressed', String(active));
        btn.tabIndex = active ? 0 : -1;
      }
    }
    if (this.gauntletCoopGroup) {
      const isMp = this._lobbyMode === 'multiplayer';
      for (const btn of this.gauntletCoopGroup.querySelectorAll<HTMLButtonElement>('[data-gauntlet-players]')) {
        const pVal = Number(btn.dataset.gauntletPlayers) || 1;
        btn.hidden = isMp && pVal < 2;
        const soloLocked = !isMp && pVal >= 2;
        btn.disabled = soloLocked;
        btn.classList?.toggle('lk', soloLocked);
        btn.title = soloLocked
          ? t('uiFront.lobby.gauntletCoopOnlyTitle', undefined, 'Available in Multiplayer Co-op')
          : '';
        const active = pVal === playerCount;
        btn.classList.toggle('active', active);
        btn.classList.toggle('on', active);
        btn.setAttribute('aria-pressed', String(active));
        btn.tabIndex = active ? 0 : -1;
      }
      syncRovingTabindex(this.gauntletCoopGroup, '[data-gauntlet-players]');
      const descEl = typeof document !== 'undefined' ? uiById('gauntlet-players-desc') : null;
      if (descEl) {
        descEl.textContent = describeModeSetting('gauntlet-players', String(playerCount), this._getModeBriefContext());
      }
    }
    if (this.lobbyGauntletHint) {
      const opName = GAUNTLET_MAP_BY_ID[cfg.operationId]
        ? getLocalizedMapName(cfg.operationId, GAUNTLET_MAP_BY_ID[cfg.operationId].name)
        : t('uiFront.lobby.customOperation', undefined, 'Custom Operation');
      const coopLabel =
        playerCount >= 2
          ? t('uiFront.lobby.coop2p', undefined, '2P Co-op')
          : t('uiFront.lobby.solo1p', undefined, '1P Solo');
      this.lobbyGauntletHint.textContent = `${opName} · ${coopLabel}`;
    }
    this._renderModeSettingDescs('tactical_gauntlet');
    this.frontSetup?.syncRulesValues('tactical_gauntlet', this._getModeBriefContext(), this.lobbyState.startingCredits);
    this._renderModeBrief();
  }

  _syncMutatorVisibility(): void {
    if (!this.lobbyMutatorsHost) return;
    const isSiege = this._isSiegeMode();
    const isMonolith = typeof this._isMonolithSiegeMode === 'function' ? this._isMonolithSiegeMode() : false;
    const isGauntlet = typeof this._isGauntletMode === 'function' ? this._isGauntletMode() : false;
    const cfg = normalizeSiegeConfig(this.lobbyState.siegeConfig);
    const toggleItem = (selector: string, hidden: boolean): void => {
      const el = this.lobbyMutatorsHost?.querySelector<HTMLElement>(selector);
      const item = el?.closest?.('.mutator-item') as HTMLElement | null;
      if (item) item.hidden = hidden;
    };
    const hideDiploAndSacred = isSiege || isMonolith || isGauntlet;
    const hideRelic = (isSiege && cfg.variant === 'endless') || isMonolith || isGauntlet;
    const hideWonders = isMonolith || isGauntlet;
    toggleItem('[data-mutator="diplomacy"]', hideDiploAndSacred);
    toggleItem('[data-mutator="sacredVictory"]', hideDiploAndSacred);
    toggleItem('[data-mutator="relicVictory"]', hideRelic);
    toggleItem('[data-mutator="wonders"]', hideWonders);
    toggleItem(
      '[data-mutator="legends"]',
      this._lobbyMode !== 'multiplayer' || this._getLobbyGameMode() !== 'skirmish'
    );
    this.frontSetup?.syncMutatorBadge(this._getLobbyGameMode(), cfg.variant, this.lobbyState.mutators);
  }

  _renderMapTabs(): void {
    const isSiege = this._isSiegeMode();
    const isGauntlet = typeof this._isGauntletMode === 'function' ? this._isGauntletMode() : false;
    const includeSkirmish = Boolean(this.lobbyState.includeSkirmishMaps);
    if (this.lobbySiegeIncludeWrap) {
      this.lobbySiegeIncludeWrap.hidden = !isSiege;
    }
    if (this.lobbySiegeIncludeSkirmish) {
      this.lobbySiegeIncludeSkirmish.checked = includeSkirmish;
      this.lobbySiegeIncludeSkirmish.setAttribute('aria-checked', String(includeSkirmish));
      this.lobbySiegeIncludeSkirmish.disabled = this._lobbyMode === 'multiplayer' && this.mpState.role === 'guest';
    }
    if (!this.lobbyMapTabs) return;
    const cat = isGauntlet ? 'gauntlet' : this.lobbyState.category;
    let activeTabId = isGauntlet ? 'tab-map-gauntlet' : isSiege ? 'tab-map-survival' : 'tab-map-2p';
    for (const tab of this.lobbyMapTabs.querySelectorAll<HTMLElement>('[role="tab"]')) {
      const tabCat = tab.dataset.category || '';
      const tabHidden = isGauntlet
        ? tabCat !== 'gauntlet'
        : tabCat === 'gauntlet'
          ? true
          : isSiege
            ? (tabCat !== 'survival' && !includeSkirmish) || tabCat === '6'
            : tabCat === 'survival';
      tab.hidden = tabHidden;
      const selected = !tabHidden && tabCat === cat;
      tab.setAttribute('aria-selected', String(selected));
      tab.tabIndex = selected ? 0 : -1;
      if (selected) activeTabId = tab.id;
    }
    const isProc = !isGauntlet && cat === 'procedural' && (!isSiege || includeSkirmish);
    if (this.lobbyPrebuiltPanel) {
      this.lobbyPrebuiltPanel.hidden = isProc;
      if (!isProc) this.lobbyPrebuiltPanel.setAttribute('aria-labelledby', activeTabId);
    }
    if (this.lobbyProceduralPanel && !this.frontMapBrowser) {
      this.lobbyProceduralPanel.hidden = !isProc;
    }
  }

  _resolveMultiCountMapMeta(
    mapId: string,
    playersOverride?: number
  ): {
    isMulti: boolean;
    players: number | undefined;
    siegeSplit: MonolithSiegeSplit | undefined;
    graphKey: string;
  } {
    return resolveMultiCountMapMeta(this, mapId, playersOverride);
  }

  /** Card graph for a preset: from the cache, a preview map already generated, or the build. Null if there is none yet. */
  _peekCardGraph(mapId: string, theme: string, playersOverride?: number): MapCardGraph | null {
    const { graphKey } = resolveMultiCountMapMeta(this, mapId, playersOverride);
    const hit = this._cardGraphCache.get(graphKey);
    if (hit) return hit;
    const previewMap = keptMap(mapKey(...previewRequest(this, mapId, undefined, playersOverride)));
    const graph = previewMap ? cardGraphOf(previewMap, theme) : this._presetCards?.[graphKey];
    if (!graph) return null;
    this._cardGraphCache.set(graphKey, graph);
    return graph;
  }

  /** Build one card graph (generates the preset's graphOnly preview once, keeps only the graph). */
  _buildCardGraph(mapId: string, theme: string, playersOverride?: number): MapCardGraph {
    const peeked = this._peekCardGraph(mapId, theme, playersOverride);
    if (peeked) return peeked;
    const { players, siegeSplit, graphKey } = resolveMultiCountMapMeta(this, mapId, playersOverride);
    const graph = makeCardGraph(mapId, theme, players, siegeSplit);
    this._cardGraphCache.set(graphKey, graph);
    return graph;
  }

  _drawCardGraph(job: LobbyCardJob, graph: MapCardGraph): void {
    const ctx = job.canvas.getContext?.('2d');
    if (ctx) {
      drawWorldGraphDiagram(ctx, graph.data, {
        width: job.canvas.width,
        height: job.canvas.height,
        drawBackdrop: true,
        compact: true,
        accentColor: graph.accentColor,
        baseColors: job.baseColors,
        ...(job.breachPortals ? { breachPortals: job.breachPortals } : {}),
      });
    }
    job.thumb.classList.remove('is-pending');
  }

  _cancelCardQueue(): void {
    this._cardQueue = [];
    if (this._cardIdleHandle !== null) {
      cancelLobbyIdle(this._cardIdleHandle);
      this._cardIdleHandle = null;
    }
  }

  /** Get the graphs once the lobby's background picture is there. A card that needs one earlier asks at once. */
  loadPresetCardsAfterScene(): Promise<void> {
    void this._waitForPresetCards();
    return this.lobbyStage.whenReady(LOBBY_SCENE_FIRST_MS).then(() => this.loadPresetCards());
  }

  _waitForPresetCards(): Promise<void> {
    return (this._presetCardsWait ??= new Promise((resolve) => setTimeout(resolve, PRESET_CARDS_WAIT_MS)));
  }

  /** Get the graphs the build made, once. Resolves when they are here, or when a card should not wait any longer. */
  loadPresetCards(): Promise<void> {
    return (this._presetCardsLoading ??= this._fetchPresetCards());
  }

  /** Draws the waiting cards that have a graph when it arrives, however late that is. */
  _fetchPresetCards(): Promise<void> {
    const load = keepTrying(() => import('../presetCardGraphs.js'))
      .then(({ presetCardGraphs }) => {
        this._presetCards = presetCardGraphs;
        this._cardQueue = this._cardQueue.filter((job) => {
          const graph = this._peekCardGraph(job.mapId, job.theme, job.players);
          if (graph) this._drawCardGraph(job, graph);
          return !graph;
        });
      })
      .catch(() => {}); // The page makes them instead.
    return Promise.race([load, this._waitForPresetCards()]);
  }

  /** Draw queued cards one per idle callback, so opening a tab never generates every map at once. */
  _pumpCardQueue(): void {
    if (this._cardQueue.length === 0) return;
    void this.loadPresetCards().then(() => this._drawNextCard());
  }

  _drawNextCard(): void {
    if (this._cardIdleHandle !== null || this._cardQueue.length === 0) return;
    this._cardIdleHandle = scheduleLobbyIdle(() => {
      this._cardIdleHandle = null;
      const job = this._cardQueue.shift();
      if (job && job.canvas.isConnected !== false) {
        try {
          this._drawCardGraph(job, this._buildCardGraph(job.mapId, job.theme, job.players));
        } catch {
          job.thumb.classList.remove('is-pending');
        }
      }
      this._drawNextCard();
    });
  }

  _renderMapCards(): void {
    if (!this.lobbyMapCards) return;
    if (this.frontMapBrowser) {
      // The full-screen browser builds its grid and detail preview on open.
      // Inline map lists have no separate view and still need live updates.
      if (this.frontMapBrowser.root && this.frontViewHost?.currentView !== 'maps') return;
      this.frontMapBrowser.renderBrowser();
      return;
    }
    if (this.lobbyState.category === 'procedural' && !this._isGauntletMode()) return;
    const isSiege = this.lobbyState?.gameMode === 'siege_protocol';
    const isGauntlet = this.lobbyState?.gameMode === 'tactical_gauntlet' || this.lobbyState.category === 'gauntlet';
    const curMode = typeof this._getLobbyGameMode === 'function' ? this._getLobbyGameMode() : 'skirmish';
    const isSurvivalCat = this.lobbyState.category === 'survival';
    const targetPlayers = Number(this.lobbyState.category) || 2;
    const maps = isGauntlet
      ? getMapsForMode('tactical_gauntlet')
      : isSurvivalCat
        ? getMapsForMode('siege_protocol')
        : this._filterMapsForPlayerCount(curMode, targetPlayers);
    this.lobbyMapCards.replaceChildren();
    this._cancelCardQueue();

    const activeCount =
      typeof this._getActivePlayerCount === 'function'
        ? this._getActivePlayerCount()
        : Number(this.lobbyState.category) || 2;
    const activeSlots = this.lobbyState.slots.slice(0, activeCount);
    const baseColors = activeSlots.map((s) => getTeamColor(s.colorIndex).primaryHex);
    const siegeCfg = normalizeSiegeConfig(this.lobbyState.siegeConfig);
    const siegeStore = isSiege ? loadSiegePersonalBests() : null;
    const gauntletStore = isGauntlet ? loadGauntletMedals() : null;

    for (const m of maps) {
      const selected = m.id === this.lobbyState.mapId;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `lobby-map-card${selected ? ' selected' : ''}`;
      btn.dataset.mapId = m.id;
      btn.setAttribute('aria-pressed', String(selected));

      const thumb = document.createElement('div');
      thumb.className = 'lobby-map-card-thumb';
      thumb.setAttribute('aria-hidden', 'true');
      const miniCanvas = document.createElement('canvas');
      miniCanvas.className = 'lobby-map-card-canvas';
      miniCanvas.width = 76;
      miniCanvas.height = 76;
      miniCanvas.setAttribute('aria-hidden', 'true');
      thumb.appendChild(miniCanvas);

      // Cached graphs draw now; the rest show a placeholder and draw one per idle callback
      const cardPlayers =
        SURVIVAL_MAP_BY_ID[m.id] || NOMAD_MAP_BY_ID[m.id] || SIEGE_MAP_BY_ID[m.id] || GAUNTLET_MAP_BY_ID[m.id]
          ? activeCount
          : undefined;
      const job: LobbyCardJob = {
        mapId: m.id,
        theme: m.theme,
        players: cardPlayers,
        canvas: miniCanvas,
        thumb,
        baseColors,
      };
      const cachedGraph = this._peekCardGraph(m.id, m.theme, cardPlayers);
      if (cachedGraph) {
        this._drawCardGraph(job, cachedGraph);
      } else {
        thumb.classList.add('is-pending');
        this._cardQueue.push(job);
      }

      const top = document.createElement('div');
      top.className = 'lobby-map-card-top';
      const nameEl = document.createElement('strong');
      nameEl.className = 'lobby-map-card-name';
      nameEl.textContent = getLocalizedMapName(m.id, m.name);

      const badges = document.createElement('div');
      badges.className = 'lobby-map-card-badges';
      appendMapModeRecordBadge(badges, {
        mapId: m.id,
        isSiege,
        isGauntlet,
        siegeStore,
        siegeCfg,
        gauntletStore,
      });
      const chip = document.createElement('span');
      chip.className = `lobby-map-theme-chip theme-${m.theme}`;
      chip.textContent = getLocalizedThemeName(m.theme, THEME_LABELS[m.theme] || m.theme);
      badges.appendChild(chip);

      top.appendChild(nameEl);
      top.appendChild(badges);
      btn.appendChild(thumb);
      btn.appendChild(top);

      btn.addEventListener(
        'click',
        () => {
          this.lobbyState.mapId = m.id;
          this.lobbyState.procedural.enabled = false;
          if (this._isSiegeMode() && !SURVIVAL_MAP_BY_ID[m.id]) {
            const minP = this._lobbyMode === 'multiplayer' ? 2 : 1;
            const mapMax = m.players || 4;
            this.lobbyState.siegePlayers = Math.max(
              minP,
              Math.min(mapMax, Number(this.lobbyState.siegePlayers) || minP)
            );
          }
          if (this._isGauntletMode() && GAUNTLET_MAP_BY_ID[m.id]) {
            this.lobbyState.gauntletConfig = normalizeGauntletConfig({
              ...(this.lobbyState.gauntletConfig || TACTICAL_GAUNTLET_CONFIG.defaults),
              operationId: m.id as GauntletOperationId,
            });
            this._renderGauntletPanel();
          }
          this._renderLobbyAll();
          this._notifyMpHostConfig();
          this.onUiClick();
        },
        listenerOptions(this)
      );
      this.lobbyMapCards.appendChild(btn);
    }
    this._pumpCardQueue();
  }

  _renderProceduralControls(): void {
    const proc = this.lobbyState.procedural;
    const isSiege = this._isSiegeMode();
    if (this.procPlayersGroup) {
      for (const btn of this.procPlayersGroup.querySelectorAll<HTMLElement>('[data-players]')) {
        const pVal = Number(btn.dataset.players);
        btn.hidden = isSiege && pVal > 4;
        const active = pVal === proc.players;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-pressed', String(active));
        btn.tabIndex = active ? 0 : -1;
      }
      syncRovingTabindex(this.procPlayersGroup, '[data-players]');
    }
    if (this.procTheme) this.procTheme.value = proc.theme;
    if (this.procResources) this.procResources.value = proc.resources;
    if (this.procUrban) this.procUrban.value = proc.urbanDensity;
    if (this.procWater) this.procWater.value = proc.waterLevel;
    if (this.procSeed && document.activeElement !== this.procSeed) {
      this.procSeed.value = proc.seedText ?? String(proc.seed);
    }
    this.frontMapBrowser?.syncProceduralControls(proc);
  }

  _renderCreditsGroup(): void {
    if (!this.lobbyCreditsGroup) return;
    for (const btn of this.lobbyCreditsGroup.querySelectorAll<HTMLElement>('[data-credits]')) {
      const active = Number(btn.dataset.credits) === this.lobbyState.startingCredits;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
      btn.tabIndex = active ? 0 : -1;
    }
    syncRovingTabindex(this.lobbyCreditsGroup, '[data-credits]');
    this.frontSetup?.syncRulesValues(
      this._getLobbyGameMode(),
      this._getModeBriefContext(),
      this.lobbyState.startingCredits
    );
  }

  _renderTeamPresets(count: number, activeSlots: LobbySlotConfig[]): void {
    if (!this.lobbyTeamPresets) return;
    this.lobbyTeamPresets.replaceChildren();
    const isGauntlet =
      typeof this._isGauntletMode === 'function'
        ? this._isGauntletMode()
        : this.lobbyState?.gameMode === 'tactical_gauntlet';
    if (isGauntlet) {
      return;
    }
    const isSiege =
      typeof this._isSiegeMode === 'function' ? this._isSiegeMode() : this.lobbyState?.gameMode === 'siege_protocol';
    if (isSiege) {
      const isProc = Boolean(this.lobbyState.procedural.enabled || this.lobbyState.mapId === 'procedural');
      const mapMax =
        !isProc && !SURVIVAL_MAP_BY_ID[this.lobbyState.mapId] ? MAPS[this.lobbyState.mapId]?.players || 4 : 4;
      const baseCounts = this._lobbyMode === 'multiplayer' ? [2, 3, 4] : [1, 2, 3, 4];
      const counts = baseCounts.filter((c) => c <= mapMax);
      for (const c of counts) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'bt lobby-preset-btn';
        btn.dataset.siegePlayers = String(c);
        setButtonPressedState(btn, count === c);
        btn.textContent =
          c === 1
            ? t('uiFront.lobby.solo1p', undefined, '1P Solo')
            : t('uiFront.lobby.coopNp', { count: c }, `${c}P Co-op`);
        this.lobbyTeamPresets.appendChild(btn);
      }
      syncRovingTabindex(this.lobbyTeamPresets, 'button');
      return;
    }
    if (typeof this._isMonolithSiegeMode === 'function' ? this._isMonolithSiegeMode() : false) {
      const defCount = activeSlots.filter((s) => s.siegeRole === 'defender').length;
      const atkCount = activeSlots.length - defCount;
      const splitLabel = `${defCount}v${atkCount}`;
      const presets =
        count === 2
          ? [{ id: '1v1', label: '1v1' }]
          : count === 3
            ? [
                { id: '1v2', label: '1v2' },
                { id: '2v1', label: '2v1' },
              ]
            : count === 4
              ? [
                  { id: '1v3', label: '1v3' },
                  { id: '2v2', label: '2v2' },
                ]
              : [];
      for (const p of presets) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'bt lobby-preset-btn';
        btn.dataset.monolithPreset = p.id;
        setButtonPressedState(btn, splitLabel === p.id);
        btn.textContent = p.label;
        this.lobbyTeamPresets.appendChild(btn);
      }
      syncRovingTabindex(this.lobbyTeamPresets, 'button');
      return;
    }
    const isNomadic = typeof this._isNomadicMode === 'function' ? this._isNomadicMode() : false;
    const isProc = Boolean(this.lobbyState?.procedural?.enabled || this.lobbyState?.mapId === 'procedural');
    if (isNomadic && !isProc && NOMAD_MAP_BY_ID[this.lobbyState?.mapId || '']) {
      return;
    }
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
            : count === 5
              ? [
                  { id: 'ffa', label: 'FFA' },
                  { id: '3v2', label: '3v2' },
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
      btn.className = 'bt lobby-preset-btn';
      btn.dataset.preset = p.id;
      setButtonPressedState(btn, (p.id === 'ffa' && modeLabel.includes('FFA')) || modeLabel === p.label);
      btn.textContent = p.label;
      this.lobbyTeamPresets.appendChild(btn);
    }
    syncRovingTabindex(this.lobbyTeamPresets, 'button');
  }

  _renderRoster(): void {
    if (!this.lobbyRosterList) return;
    if (
      this._lobbyMode === 'multiplayer' &&
      (this.mpState.role === 'host' || this.mpState.role === 'guest') &&
      this.mpState.slots.length > 0
    ) {
      this._renderMultiplayerRoster();
      return;
    }
    const curMode = typeof this._getLobbyGameMode === 'function' ? this._getLobbyGameMode() : 'skirmish';
    const isSiege = curMode === 'siege_protocol';
    const isMonolith = curMode === 'monolith_siege';
    const isGauntlet = curMode === 'tactical_gauntlet';
    const count = this._getActivePlayerCount();
    const activeSlots = this.lobbyState.slots.slice(0, count);
    if (isSiege || isGauntlet) {
      for (let i = 0; i < activeSlots.length; i++) {
        activeSlots[i].allianceTeam = 1;
        activeSlots[i].isHuman = isGauntlet ? true : i === 0;
      }
    } else {
      for (let i = 0; i < activeSlots.length; i++) {
        activeSlots[i].isHuman = i === 0;
      }
      if (isMonolith) {
        normalizeMonolithSlotRoles(activeSlots, count);
      }
    }

    const defCount = isMonolith ? activeSlots.filter((s) => s.siegeRole === 'defender').length : 0;
    const atkCount = isMonolith ? count - defCount : 0;
    if (this.lobbyRosterCount) {
      this.lobbyRosterCount.textContent = formatCommanderRosterLine({
        mode: curMode,
        playerCount: count,
        defenderCount: defCount,
        attackerCount: atkCount,
      });
    }
    this._renderTeamPresets(count, activeSlots);
    const isProc = Boolean(this.lobbyState.procedural.enabled || this.lobbyState.mapId === 'procedural');
    this.frontCommanders?.setRoomMode(false);
    this.frontCommanders?.syncHeaderControls({
      mode: curMode,
      mapId: this.lobbyState.mapId,
      isProcedural: isProc,
      playerCount: count,
      defenderCount: defCount,
      attackerCount: atkCount,
      isGuest: false,
      hasTeamPresets: Boolean(this.lobbyTeamPresets && this.lobbyTeamPresets.children.length > 0),
    });

    const doc = this.lobbyRosterList.ownerDocument || document;
    const teamList = Array.from({ length: count }, (_, idx) => idx + 1);
    this.lobbyRosterList.replaceChildren();
    if (this.lobbyRosterList.dataset) {
      this.lobbyRosterList.dataset.count = String(isGauntlet ? count + 1 : count);
    }

    for (let i = 0; i < count; i++) {
      const slot = activeSlots[i];
      const tc = getTeamColor(slot.colorIndex);
      const { row, bar, num } = createRosterRowShell(doc, i, tc.primaryHex, Boolean(slot.isHuman));

      const ally =
        isSiege || isGauntlet
          ? true
          : isMonolith
            ? getMonolithRoleAtSlot(slot.siegeRole) === getMonolithRoleAtSlot(activeSlots[0]?.siegeRole)
            : slot.allianceTeam === activeSlots[0]?.allianceTeam;

      const who = doc.createElement('button');
      who.type = 'button';
      who.className = 'fc-who';
      who.setAttribute('aria-controls', 'lobby-faction-brief');
      who.setAttribute('aria-pressed', String(i === this._briefSlot));
      who.addEventListener(
        'click',
        () => {
          this._briefSlot = i;
          for (const item of this.lobbyRosterList?.querySelectorAll('button.fc-who') ?? [])
            item.setAttribute('aria-pressed', String(item === who));
          this._renderFactionBrief();
          this.onUiClick();
        },
        listenerOptions(this)
      );
      const nameEl = doc.createElement('b');
      nameEl.className = 'lobby-slot-title';
      nameEl.textContent = slot.isHuman
        ? isGauntlet && i > 0
          ? t('uiFront.lobby.slot.coopOperative', { n: i + 1 }, `CO-OP OPERATIVE ${i + 1}`)
          : t('uiFront.common.commanderUpper', undefined, 'COMMANDER')
        : isSiege
          ? t('uiFront.lobby.slot.alliedAi', { n: i + 1 }, `ALLIED AI ${i + 1}`)
          : t('uiFront.lobby.slot.ai', { n: i + 1 }, `AI ${i + 1}`);
      const roleEl = doc.createElement('small');
      roleEl.className = 'lobby-slot-sub';
      roleEl.textContent = getSoloRoleSubline({
        slotIndex: i,
        isHuman: Boolean(slot.isHuman),
        isGauntlet,
        isAlly: ally,
      });
      who.append(nameEl, roleEl);

      const factionCell = createFactionStepper(doc, i, slot.faction, (dir) => {
        this._chooseSoloFaction(i, stepFaction(slot.faction, dir));
        this.lobbyRosterList?.children[i]
          ?.querySelector<HTMLButtonElement>(`[data-slot-control="faction"] [data-step="${dir}"]`)
          ?.focus();
      });

      let teamCell: HTMLElement;
      if (isSiege || isGauntlet) {
        slot.allianceTeam = 1;
        teamCell = buildFixedTeamLabel(
          doc,
          isSiege
            ? t('uiFront.debrief.monolith.roleDefender', undefined, 'DEFENDER')
            : t('uiFront.lobby.slot.squad', undefined, 'SQUAD'),
          {
            extraClass: 'lobby-ally-lock-pill',
            title: isGauntlet
              ? t(
                  'uiFront.lobby.slot.gauntletAllyTitle',
                  undefined,
                  'Strike squad commanders share Alliance 1 against the Hostile Garrison'
                )
              : t(
                  'uiFront.lobby.slot.siegeAllyTitle',
                  undefined,
                  'All Siege Protocol defenders share Alliance 1 against the Wave Director'
                ),
          }
        );
      } else if (isMonolith) {
        const curRole = getMonolithRoleAtSlot(slot.siegeRole);
        teamCell = createMonolithRoleStepper(doc, i, curRole, () => {
          const nextRole: SiegeRole = curRole === 'defender' ? 'attacker' : 'defender';
          setMonolithSlotRole(this.lobbyState.slots, i, nextRole, count);
          this._renderMonolithPanel();
          this._renderRoster();
          this._renderMapPreview();
          this._renderSummaryPill();
          this.onUiClick();
        });
      } else {
        const curTeam = Math.max(1, Math.min(count, Number(slot.allianceTeam) || i + 1));
        teamCell = createAllianceTeamStepper(doc, i, curTeam, (dir) => {
          slot.allianceTeam = stepCycle(teamList, curTeam, dir);
          this._renderRoster();
          this._renderMapPreview();
          this._renderSummaryPill();
          this.onUiClick();
        });
      }

      const rowChildren: HTMLElement[] = [bar, num, who, factionCell, teamCell];
      if (!slot.isHuman) {
        const diffMeta = formatShortDifficulty(slot.difficulty);
        const diffCell = buildStepper(doc, {
          control: 'diff',
          valueText: diffMeta.label,
          prevLabel: t('uiFront.lobby.slot.lowerAiDiffAria', { n: i + 1 }, `Lower AI difficulty for slot ${i + 1}`),
          nextLabel: t('uiFront.lobby.slot.raiseAiDiffAria', { n: i + 1 }, `Raise AI difficulty for slot ${i + 1}`),
          title: diffMeta.title,
          extraClass: 'lobby-slot-diff',
          onStep: (dir) => {
            slot.difficulty = stepAiDifficulty(slot.difficulty, dir);
            this._renderRoster();
            this.onUiClick();
          },
        });
        rowChildren.push(diffCell);
      }

      row.append(...rowChildren);
      this.lobbyRosterList.appendChild(row);
    }

    if (isGauntlet) {
      const gCfg = normalizeGauntletConfig(this.lobbyState.gauntletConfig);
      const diffLabel = t(
        `modes.siege.difficulty.${gCfg.difficulty}.label`,
        undefined,
        GAUNTLET_DIFFICULTY_LABELS[gCfg.difficulty] || 'Standard'
      );
      const tc = getTeamColor(2);
      const hRow = doc.createElement('div');
      hRow.className = 'lobby-slot-row fc-rr';
      hRow.style?.setProperty('--pc', tc.primaryHex);
      if (hRow.dataset) {
        hRow.dataset.slotIndex = String(count);
        hRow.dataset.gauntletHostile = 'true';
      }

      const bar = doc.createElement('i');
      bar.className = 'fc-sp';
      bar.setAttribute('aria-hidden', 'true');

      const num = doc.createElement('span');
      num.className = 'fc-no nm';
      num.textContent = String(count + 1);

      const who = doc.createElement('span');
      who.className = 'fc-who';
      const titleEl = doc.createElement('b');
      titleEl.className = 'lobby-slot-title';
      titleEl.textContent = t('uiFront.lobby.slot.hostileGarrison', undefined, 'HOSTILE GARRISON');
      const roleEl = doc.createElement('small');
      roleEl.className = 'lobby-slot-sub';
      roleEl.textContent = t('uiFront.lobby.slot.sectorDirector', undefined, 'SECTOR ENCOUNTER DIRECTOR');
      who.append(titleEl, roleEl);

      const facLabel = doc.createElement('span');
      facLabel.className = 'fc-fx';
      facLabel.textContent = t('uiFront.lobby.slot.garrisonAi', undefined, 'GARRISON AI');

      const teamPill = buildFixedTeamLabel(doc, t('uiFront.lobby.slot.hostileTeam', undefined, 'HOSTILE · T2'), {
        extraClass: 'lobby-ally-lock-pill',
      });

      const diffLabelEl = doc.createElement('span');
      diffLabelEl.className = 'fc-fx';
      diffLabelEl.textContent = diffLabel.toUpperCase();

      hRow.append(bar, num, who, facLabel, teamPill, diffLabelEl);
      this.lobbyRosterList.appendChild(hRow);
    }
  }

  _renderMultiplayerRoster(): void {
    if (!this.lobbyRosterList) return;
    const curMode: LobbyGameMode = typeof this._getLobbyGameMode === 'function' ? this._getLobbyGameMode() : 'skirmish';
    const isSiege = curMode === 'siege_protocol';
    const isMonolith = curMode === 'monolith_siege';
    const isGauntlet = curMode === 'tactical_gauntlet';
    const rawSlots = this.mpState.slots;
    const slots = isSiege ? rawSlots.slice(0, 4) : isGauntlet ? rawSlots.slice(0, 2) : rawSlots;
    const count = slots.length;
    const isHost = this.mpState.role === 'host';
    const localTeam = this.mpState.localTeam;
    if (isMonolith) {
      normalizeMonolithSlotRoles(slots, count);
    }

    const defCount = isMonolith ? slots.filter((s) => s.type !== 'closed' && s.siegeRole === 'defender').length : 0;
    const atkCount = isMonolith ? slots.filter((s) => s.type !== 'closed' && s.siegeRole !== 'defender').length : 0;
    if (this.lobbyRosterCount) {
      this.lobbyRosterCount.textContent = formatCommanderRosterLine({
        mode: curMode,
        playerCount: count,
        defenderCount: defCount,
        attackerCount: atkCount,
      });
    }
    if (isHost) {
      this._renderTeamPresets(count, slots);
    } else if (this.lobbyTeamPresets) {
      this.lobbyTeamPresets.replaceChildren();
    }
    const isProc = Boolean(this.lobbyState?.procedural?.enabled || this.lobbyState?.mapId === 'procedural');
    this.frontCommanders?.setRoomMode(true);
    this.frontCommanders?.syncHeaderControls({
      mode: curMode,
      mapId: this.lobbyState?.mapId || 'rustbasin',
      isProcedural: isProc,
      playerCount: count,
      defenderCount: defCount,
      attackerCount: atkCount,
      isGuest: !isHost,
      hasTeamPresets: Boolean(this.lobbyTeamPresets && this.lobbyTeamPresets.children.length > 0),
    });

    const doc = this.lobbyRosterList.ownerDocument || document;
    const teamList = Array.from({ length: Math.max(2, count) }, (_, idx) => idx + 1);
    this.frontRoom?.startRoster(this.lobbyRosterList, localTeam >= 0 && localTeam < count);
    const rows: HTMLElement[] = [];
    if (this.lobbyRosterList.dataset) {
      this.lobbyRosterList.dataset.count = String(count);
    }

    const localSlot = localTeam >= 0 ? slots[localTeam] : slots[0];
    for (let i = 0; i < count; i++) {
      const slot = slots[i];
      const slotType = slot.type || 'ai';
      const tc = getTeamColor(slot.colorIndex ?? i);
      const isMe = i === localTeam;
      const isHostSlot = i === 0 && !this.mpState.isSpectatorHost;
      const isHumanPeer = slotType === 'human';
      const isAI = slotType === 'ai';
      const { row, bar, num } = createRosterRowShell(doc, i, tc.primaryHex, isMe);

      const isAlly =
        isSiege || isGauntlet
          ? true
          : isMonolith
            ? getMonolithRoleAtSlot(slot.siegeRole) === getMonolithRoleAtSlot(localSlot?.siegeRole)
            : slot.allianceTeam === localSlot?.allianceTeam;

      const idCell = doc.createElement('div');
      idCell.className = 'lobby-slot-identity fc-who';
      const titleText = isHumanPeer
        ? isMe
          ? t(
              'uiFront.lobby.slot.youSuffix',
              { name: slot.name || t('uiFront.lobby.slot.playerNum', { n: i + 1 }, `Player ${i + 1}`) },
              `${slot.name || `Player ${i + 1}`} (YOU)`
            )
          : slot.name || t('uiFront.lobby.slot.playerNum', { n: i + 1 }, `Player ${i + 1}`)
        : slotType === 'open'
          ? t('uiFront.commanders.role.openSlot', undefined, 'OPEN SLOT')
          : slotType === 'closed'
            ? t('uiFront.commanders.slot.closed', undefined, 'CLOSED')
            : t('uiFront.lobby.slot.ai', { n: i + 1 }, `AI ${i + 1}`);
      const subText = getMpRoleSubline({
        isMe,
        isHostSlot,
        isSpectatorHost: Boolean(this.mpState.isSpectatorHost),
        isHumanPeer,
        slotType,
        isAlly,
      });

      if (isMe && this.frontRoom?.placeLocalCallsignInput?.(idCell, subText, slot.name || 'Commander')) {
        // Shared #mp-callsign-live moved into the local player's roster row.
      } else if (isMe && isHost && isHostSlot) {
        const callsignInput = doc.createElement('input') as HTMLInputElement;
        callsignInput.type = 'text';
        callsignInput.className = 'fc-cin';
        callsignInput.maxLength = 28;
        callsignInput.setAttribute('aria-label', t('uiFront.lobby.callsignAria', undefined, 'Callsign'));
        callsignInput.value = slot.name || 'Commander';
        const commitCallsign = (): void => {
          const clean = callsignInput.value.trim();
          if (clean && clean !== slot.name) {
            this.onMultiplayerMySlotChange({ name: clean });
          } else {
            callsignInput.value = slot.name || 'Commander';
          }
        };
        callsignInput.addEventListener('change', commitCallsign, listenerOptions(this));
        callsignInput.addEventListener(
          'keydown',
          (e: KeyboardEvent) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              commitCallsign();
              callsignInput.blur?.();
            }
          },
          listenerOptions(this)
        );
        const sub = doc.createElement('small');
        sub.className = 'lobby-slot-sub';
        sub.textContent = subText;
        idCell.append(callsignInput, sub);
      } else {
        // Peer callsigns are untrusted: the identity cell is built from text nodes, never markup.
        fillLobbySlotIdentity(idCell, i, tc, titleText, subText);
      }

      let factionCell: HTMLElement;
      const canEditFaction = isMe || (isHost && isAI);
      if (canEditFaction) {
        factionCell = createFactionStepper(doc, i, slot.faction, (dir) => {
          const nextFaction = stepFaction(slot.faction, dir);
          if (isMe && !isHost) {
            this.onMultiplayerMySlotChange({ faction: nextFaction });
          } else if (isHost) {
            this.onMultiplayerHostSlotChange(i, { faction: nextFaction });
          }
          if (isMe && nextFaction !== 'random') this.onFactionPreview(nextFaction);
          this.onUiClick();
        });
      } else {
        factionCell = doc.createElement('span');
        factionCell.className = `fc-fx${slotType === 'open' ? ' is-open' : ''}`;
        if (slotType === 'open') {
          factionCell.textContent = t('uiFront.lobby.slot.openForJoin', undefined, 'OPEN FOR JOIN');
        } else if (slotType === 'closed') {
          factionCell.textContent = '—';
        } else {
          const factionBrief = getFactionBriefData(slot.faction);
          factionCell.textContent = formatShortFaction(slot.faction);
          factionCell.title = factionBrief.tooltip;
        }
      }

      let teamCell: HTMLElement;
      const canEditTeam = !isSiege && !isGauntlet && (isMe || (isHost && slotType !== 'closed'));
      if (isSiege || isGauntlet) {
        teamCell = buildFixedTeamLabel(
          doc,
          slotType === 'closed'
            ? '—'
            : isSiege
              ? t('uiFront.debrief.monolith.roleDefender', undefined, 'DEFENDER')
              : t('uiFront.lobby.slot.squad', undefined, 'SQUAD'),
          {
            extraClass: 'lobby-ally-lock-pill',
          }
        );
      } else if (isMonolith && canEditTeam && slotType !== 'closed') {
        const curRole = getMonolithRoleAtSlot(slot.siegeRole);
        teamCell = createMonolithRoleStepper(doc, i, curRole, () => {
          const nextRole: SiegeRole = curRole === 'defender' ? 'attacker' : 'defender';
          if (isMe && !isHost) {
            this.onMultiplayerMySlotChange({ siegeRole: nextRole });
          } else if (isHost) {
            this.onMultiplayerHostSlotChange(i, { siegeRole: nextRole });
          }
          this.onUiClick();
        });
      } else if (isMonolith) {
        teamCell = buildFixedTeamLabel(
          doc,
          slotType === 'closed'
            ? '—'
            : slot.siegeRole === 'defender'
              ? t('uiFront.debrief.monolith.roleDefender', undefined, 'DEFENDER')
              : t('uiFront.debrief.monolith.roleAttacker', undefined, 'ATTACKER')
        );
      } else if (canEditTeam && slotType !== 'closed') {
        const curTeam = Math.max(1, Math.min(teamList.length, Number(slot.allianceTeam) || i + 1));
        teamCell = createAllianceTeamStepper(doc, i, curTeam, (dir) => {
          const teamNum = stepCycle(teamList, curTeam, dir);
          if (isMe && !isHost) {
            this.onMultiplayerMySlotChange({ allianceTeam: teamNum });
          } else if (isHost) {
            this.onMultiplayerHostSlotChange(i, { allianceTeam: teamNum });
          }
          this.onUiClick();
        });
      } else {
        const teamNum = slot.allianceTeam || i + 1;
        teamCell = buildFixedTeamLabel(
          doc,
          slotType === 'closed' ? '—' : t('uiFront.lobby.slot.teamNum', { n: teamNum }, `TEAM ${teamNum}`)
        );
      }

      let rightCell: HTMLElement;
      if (isHost && !isHumanPeer) {
        const disp = getMpSlotModeDisplay(slotType, slot.aiDifficulty);
        rightCell = buildStepper(doc, {
          control: 'diff',
          valueText: disp.label,
          prevLabel: t('uiFront.lobby.slot.prevModeAria', { n: i + 1 }, `Previous slot mode for slot ${i + 1}`),
          nextLabel: t('uiFront.lobby.slot.nextModeAria', { n: i + 1 }, `Next slot mode for slot ${i + 1}`),
          title: disp.title,
          extraClass: 'lobby-slot-diff',
          onStep: (dir) => {
            const next = stepMpSlotMode(slotType, slot.aiDifficulty, dir);
            this.onMultiplayerHostSlotChange(i, next);
            this.onUiClick();
          },
        });
      } else if (isMe && !isHost) {
        const rdyBtn = doc.createElement('button') as HTMLButtonElement;
        rdyBtn.type = 'button';
        rdyBtn.className = `fc-rdy mp-ready-inline-btn${slot.ready ? ' ok is-ready' : ''}`;
        setToggleLabel(
          rdyBtn,
          Boolean(slot.ready),
          t('uiFront.room.ready', undefined, 'READY'),
          t('uiFront.room.readyUp', undefined, 'READY UP')
        );
        rdyBtn.setAttribute('aria-pressed', String(Boolean(slot.ready)));
        rdyBtn.addEventListener(
          'click',
          () => {
            this.onUiClick();
            this.onMultiplayerMySlotChange({ ready: !slot.ready });
          },
          listenerOptions(this)
        );
        rightCell = rdyBtn;
      } else if (isHumanPeer) {
        const rdyBadge = doc.createElement('span');
        const isReady = isHostSlot || Boolean(slot.ready);
        rdyBadge.className = `fc-rdy${isReady ? ' ok' : ''}`;
        rdyBadge.textContent = isHostSlot
          ? t('uiFront.lobby.slot.host', undefined, 'HOST')
          : slot.ready
            ? t('uiFront.room.ready', undefined, 'READY')
            : t('uiFront.lobby.slot.notReady', undefined, 'NOT READY');
        rightCell = rdyBadge;
      } else {
        const disp = getMpSlotModeDisplay(slotType, slot.aiDifficulty);
        const badge = doc.createElement('span');
        badge.className = `fc-fx${slotType === 'open' ? ' is-open' : ''}`;
        badge.textContent = disp.label;
        badge.title = disp.title;
        rightCell = badge;
      }

      row.append(bar, num, idCell, factionCell, teamCell, rightCell);
      rows.push(row);
    }
    if (this.frontRoom) this.frontRoom.finishRoster(this.lobbyRosterList, rows, rows[localTeam]);
    else this.lobbyRosterList.replaceChildren(...rows);
  }

  private _chooseSoloFaction(index: number, faction: string): void {
    const slot = this.lobbyState.slots[index];
    if (!slot || this._lobbyMode === 'multiplayer') return;
    this._briefSlot = index;
    slot.faction = faction;
    if (slot.isHuman) {
      this._renderModeSettingDescs(this._getLobbyGameMode());
      if (faction !== 'random') this.onFactionPreview(faction);
    }
    this._renderRoster();
    this._renderFactionBrief();
    this._renderMapPreview();
    this._renderSummaryPill();
    this.onUiClick();
  }

  _renderFactionBrief() {
    if (!this.lobbyFactionBrief || this.lobbyFactionBrief.hidden) return;
    const index = this._briefSlot;
    renderFactionBriefCard(this.lobbyFactionBrief, this.lobbyState.slots[index]?.faction, index, (faction) =>
      this._chooseSoloFaction(index, faction)
    );
    if (index !== 0 || this._getLobbyGameMode() !== 'skirmish') return;
    const faction = this.lobbyState.slots[index]?.faction;
    const legends = this.campaignStorage?.legends;
    // A locked Legend names the campaign as the way to it, so it waits for the campaign.
    if (this.campaignEnabled || (faction && Object.hasOwn(legends ?? {}, faction))) {
      legendBadge(this.lobbyFactionBrief, faction, legends);
    }
  }

  _renderSummaryPill() {
    if (!this.lobbySummaryPill) return;
    const count = this._getActivePlayerCount();
    const activeSlots = this.lobbyState.slots.slice(0, count);
    const isSiege = this._isSiegeMode();
    const isMonolith = typeof this._isMonolithSiegeMode === 'function' ? this._isMonolithSiegeMode() : false;
    const isDoomsday = typeof this._isDoomsdayMode === 'function' ? this._isDoomsdayMode() : false;
    const isNomadic = typeof this._isNomadicMode === 'function' ? this._isNomadicMode() : false;
    const isGauntlet = typeof this._isGauntletMode === 'function' ? this._isGauntletMode() : false;
    const monolithCfg = isMonolith ? normalizeMonolithSiegeConfig(this.lobbyState.monolithSiegeConfig) : null;
    const doomsdayCfg = isDoomsday ? normalizeSuperweaponRaceConfig(this.lobbyState.superweaponConfig) : null;
    const nomadicCfg = isNomadic ? normalizeNomadicConfig(this.lobbyState.nomadicConfig) : null;
    const gauntletCfg = isGauntlet ? normalizeGauntletConfig(this.lobbyState.gauntletConfig) : null;
    const siegeNorm = isSiege ? normalizeSiegeConfig(this.lobbyState.siegeConfig) : null;
    const mode = siegeNorm
      ? `${t(`modes.siege.variant.${siegeNorm.variant}.label`, undefined, SIEGE_PROTOCOL_CONFIG.variants[siegeNorm.variant].label)} · ${t(`modes.siege.difficulty.${siegeNorm.difficulty}.label`, undefined, SIEGE_PROTOCOL_CONFIG.difficulties[siegeNorm.difficulty].label)}`
      : this._getAllianceModeLabel(activeSlots);
    const isProc = !isGauntlet && (this.lobbyState.procedural.enabled || this.lobbyState.mapId === 'procedural');
    const mapLabel = isProc
      ? `${getLocalizedThemeName(this.lobbyState.procedural.theme, THEME_LABELS[this.lobbyState.procedural.theme] || 'Megacity')} #${this.lobbyState.procedural.seed}`
      : getLocalizedMapName(this.lobbyState.mapId, MAPS[this.lobbyState.mapId]?.name || 'Rustbasin Gulch');
    const creditsStr = formatCredits(this.lobbyState.startingCredits);
    if (isGauntlet && gauntletCfg) {
      const loadoutLabel = t(
        `modes.gauntlet.loadout.${gauntletCfg.loadout}.name`,
        undefined,
        getGauntletLoadoutSpec(gauntletCfg.loadout).name
      );
      const diffLabel = t(
        `modes.siege.difficulty.${gauntletCfg.difficulty}.label`,
        undefined,
        GAUNTLET_DIFFICULTY_LABELS[gauntletCfg.difficulty] || 'Standard'
      );
      const coopLabel =
        count >= 2 ? t('uiFront.lobby.coop2p', undefined, '2P Co-op') : t('uiFront.lobby.solo1p', undefined, '1P Solo');
      this.lobbySummaryPill.textContent = t(
        'uiFront.lobby.summary.gauntlet',
        { coop: coopLabel, map: mapLabel, loadout: loadoutLabel, diff: diffLabel },
        `${coopLabel} Gauntlet · ${mapLabel} · ${loadoutLabel} · ${diffLabel}`
      );
    } else if (isSiege) {
      this.lobbySummaryPill.textContent = t(
        'uiFront.lobby.summary.siege',
        { count, map: mapLabel, mode, credits: creditsStr },
        `${count}P Siege · ${mapLabel} · ${mode} · ${creditsStr}`
      );
    } else if (isMonolith && monolithCfg) {
      normalizeMonolithSlotRoles(activeSlots, count);
      const localRole =
        activeSlots[0]?.siegeRole === 'attacker'
          ? t('uiFront.lobby.summary.atkShort', undefined, 'Atk')
          : t('uiFront.lobby.summary.defShort', undefined, 'Def');
      const durMin = Math.round(monolithCfg.siegeDurationSec / 60);
      const tierLbl =
        monolithCfg.citadelTier === 'fortified'
          ? t('uiFront.lobby.summary.fortified', undefined, 'Fortified')
          : t('uiFront.lobby.summary.standard', undefined, 'Standard');
      this.lobbySummaryPill.textContent = t(
        'uiFront.lobby.summary.monolith',
        { count, map: mapLabel, role: localRole, mins: durMin, tier: tierLbl, credits: creditsStr },
        `${count}P Monolith · ${mapLabel} · ${localRole} · ${durMin}m · ${tierLbl} · ${creditsStr}`
      );
    } else if (isDoomsday && doomsdayCfg) {
      const paceLabel =
        doomsdayCfg.economyPace === 'overdrive'
          ? t('uiFront.lobby.summary.overdrive', undefined, 'Overdrive')
          : t('uiFront.lobby.summary.fast', undefined, 'Fast');
      const capLabel = doomsdayCfg.catalystCap === 'unlimited' ? '∞' : String(doomsdayCfg.catalystCap);
      this.lobbySummaryPill.textContent = t(
        'uiFront.lobby.summary.doomsday',
        { count, map: mapLabel, mode, pace: paceLabel, cap: capLabel, credits: creditsStr },
        `${count}P Doomsday · ${mapLabel} · ${mode} · ${paceLabel} · Cap ${capLabel} · ${creditsStr}`
      );
    } else if (isNomadic && nomadicCfg) {
      const depLabel =
        nomadicCfg.depletionRate === 'extreme'
          ? t('uiFront.lobby.summary.extreme', undefined, 'Extreme')
          : t('uiFront.lobby.summary.fast', undefined, 'Fast');
      const sdLabel = nomadicCfg.suddenDeathMcv
        ? t('uiFront.lobby.summary.sdShort', undefined, 'SD')
        : t('uiFront.lobby.summary.stdShort', undefined, 'Std');
      this.lobbySummaryPill.textContent = t(
        'uiFront.lobby.summary.nomadic',
        { count, map: mapLabel, mode, dep: depLabel, sd: sdLabel, cap: nomadicCfg.buildingCap, credits: creditsStr },
        `${count}P Nomadic · ${mapLabel} · ${mode} · ${depLabel} · ${sdLabel} · Cap ${nomadicCfg.buildingCap} · ${creditsStr}`
      );
    } else {
      this.lobbySummaryPill.textContent = t(
        'uiFront.lobby.summary.skirmish',
        { count, map: mapLabel, mode, credits: creditsStr },
        `${count}P · ${mapLabel} · ${mode} · ${creditsStr}`
      );
    }
  }

  _getPreviewSpawnCoords(layout: string, playerCount: number): number[][] {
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
    if (playerCount === 5) {
      const pts = [];
      for (let i = 0; i < 5; i++) {
        const ang = -Math.PI / 2 + (i * Math.PI * 2) / 5;
        pts.push([0.5 + Math.cos(ang) * 0.36, 0.5 + Math.sin(ang) * 0.36]);
      }
      return pts;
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

  _bakePreviewTerrain(map: MapData | null, theme: string): void {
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
    const themePalettes: Record<string, { dry: number[]; moist: number[]; cliff: number[] }> = {
      megacity: { dry: [56, 65, 79], moist: [72, 66, 62], cliff: [62, 68, 82] },
      wasteland: { dry: [132, 86, 62], moist: [104, 76, 54], cliff: [102, 67, 50] },
      acid_marsh: { dry: [62, 74, 70], moist: [44, 82, 66], cliff: [64, 62, 58] },
      voltaic_caldera: { dry: [58, 59, 72], moist: [46, 68, 84], cliff: [74, 56, 62] },
    };
    const themeGround = themePalettes[theme] || { dry: [64, 72, 84], moist: [120, 78, 58], cliff: [90, 62, 50] };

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
      for (const c of map.initialCrystals as Array<{
        tx: number;
        tz: number;
        kind?: string;
        type?: string;
        voltaic?: boolean;
      }>) {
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

  _renderMapPreview(drawCanvas = true) {
    if (this._previewDebounceTimer) {
      clearTimeout(this._previewDebounceTimer);
      this._previewDebounceTimer = null;
    }

    const isProc = this.lobbyState.procedural.enabled || this.lobbyState.mapId === 'procedural';
    const isSiege = this._isSiegeMode();
    const isMonolith = typeof this._isMonolithSiegeMode === 'function' ? this._isMonolithSiegeMode() : false;
    const isGauntlet = typeof this._isGauntletMode === 'function' ? this._isGauntletMode() : false;
    const mapMeta = MAPS[this.lobbyState.mapId] || MAPS.rustbasin;
    const proc = this.lobbyState.procedural;
    const playerCount = this._getActivePlayerCount();
    const theme = isProc ? proc.theme : mapMeta.theme || 'wasteland';
    const seed = isProc ? parseSeedValue(proc.seedText ?? proc.seed) : parseSeedValue(mapMeta.id);

    // Update intel text & spec badges alongside canvas
    const themeLabel = getLocalizedThemeName(theme, THEME_LABELS[theme] || theme);
    if (this.lobbyPreviewBadge) {
      this.lobbyPreviewBadge.textContent =
        isSiege || isGauntlet
          ? `${playerCount === 1 ? t('uiFront.lobby.solo1pUpper', undefined, '1P SOLO') : t('uiFront.lobby.coopNpUpper', { count: playerCount }, `${playerCount}P CO-OP`)} · ${themeLabel}`
          : `${t('uiFront.common.playerCountShort', { count: playerCount }, `${playerCount}P`)} · ${themeLabel}`;
    }
    if (this.lobbyPreviewName) {
      this.lobbyPreviewName.textContent = isProc
        ? t('uiFront.lobby.preview.proceduralSector', { seed }, `Procedural Sector #${seed}`)
        : getLocalizedMapName(mapMeta.id, mapMeta.name);
    }
    if (this.lobbyPreviewTag) {
      this.lobbyPreviewTag.textContent = isProc
        ? t('uiFront.lobby.preview.seededGen', undefined, 'Seeded Gen')
        : t(
            `maps.${mapMeta.id}.tag`,
            undefined,
            mapMeta.tag || t('uiFront.lobby.preview.playerMap', { count: playerCount }, `${playerCount}P Map`)
          );
    }
    if (this.lobbyPreviewDesc) {
      const themeObj = (PROCEDURAL_OPTIONS?.themes || []).find((th) => th.id === theme);
      const desc = isProc
        ? getLocalizedThemeDesc(theme, themeObj?.desc || mapMeta.desc)
        : getLocalizedMapDesc(mapMeta.id, mapMeta.desc || mapMeta.subtitle || '');
      this.lobbyPreviewDesc.textContent = desc;
      // The card clamps the description to a fixed height; the tooltip keeps the whole text.
      this.lobbyPreviewDesc.title = desc || '';
    }

    if (this.lobbyPreviewSpecs) {
      const specs = buildBattlefieldSpecs(mapMeta, { isProcedural: isProc, procedural: proc });
      // Map settings can arrive from a peer host: build the spec list from text nodes.
      this.lobbyPreviewSpecs.replaceChildren(
        ...specs.map(({ label, value }) => {
          const row = document.createElement('div');
          const dt = document.createElement('dt');
          dt.textContent = label;
          const dd = document.createElement('dd');
          dd.textContent = value;
          dd.title = value;
          row.append(dt, dd);
          return row;
        })
      );
    }

    const activeSlots = this.lobbyState.slots.slice(0, playerCount);
    if (isMonolith) {
      normalizeMonolithSlotRoles(activeSlots, playerCount);
    }

    // Draw the map onto #lobby-map-preview
    const canvas = this.lobbyPreviewCanvas;
    if (!canvas || !drawCanvas) return;
    const previewMap = this._renderMapPreviewCanvas(canvas);
    if (isProc && this.lobbyPreviewTag && previewMap?.proceduralConfig?.archetypeLabel) {
      this.lobbyPreviewTag.textContent = previewMap.proceduralConfig.archetypeLabel;
    }
  }

  _renderMapPreviewCanvas(canvas: HTMLCanvasElement, mapIdOverride?: string): MapData | null {
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    this._previewWaiting?.delete(canvas);

    const isProc = !mapIdOverride && (this.lobbyState.procedural.enabled || this.lobbyState.mapId === 'procedural');
    const isSiege = this._isSiegeMode();
    const isMonolith = typeof this._isMonolithSiegeMode === 'function' ? this._isMonolithSiegeMode() : false;
    const isGauntlet = typeof this._isGauntletMode === 'function' ? this._isGauntletMode() : false;
    const mapMeta = MAPS[mapIdOverride || this.lobbyState.mapId] || MAPS.rustbasin;
    const proc = this.lobbyState.procedural;
    const playerCount = (() => {
      if (!mapIdOverride) return this._getActivePlayerCount();
      if (SURVIVAL_MAP_BY_ID[mapMeta.id]) return Math.max(1, Math.min(4, Number(this._getActivePlayerCount()) || 4));
      if (GAUNTLET_MAP_BY_ID[mapMeta.id]) return this._lobbyMode === 'multiplayer' ? 2 : 1;
      const supported = getSelectableMapPlayerCounts(mapMeta);
      if (supported) {
        const filterP = Number(this.frontMapBrowser?.playerFilter);
        if (Number.isInteger(filterP) && supported.includes(filterP)) return filterP;
        return mapMeta.players || 4;
      }
      return mapMeta.players > 0 ? mapMeta.players : 2;
    })();
    const theme = isProc ? proc.theme : mapMeta.theme || 'wasteland';
    const layout = isProc ? 'procedural' : mapMeta.layout || 'diagonal_river';
    const resources = isProc ? proc.resources : 'standard';
    const urbanDensity = isProc ? proc.urbanDensity : theme === 'megacity' ? 'dense' : 'standard';
    const waterLevel = isProc ? proc.waterLevel : 'dry';
    const seed = isProc ? parseSeedValue(proc.seedText ?? proc.seed) : parseSeedValue(mapMeta.id);

    const activeSlots = Array.from(
      { length: playerCount },
      (_, idx) =>
        this.lobbyState.slots[idx] || {
          colorIndex: idx,
          allianceTeam: idx + 1,
          isHuman: idx === 0,
          faction: 'ironbloom',
          difficulty: 'normal',
        }
    );
    if (isMonolith) {
      normalizeMonolithSlotRoles(activeSlots, playerCount);
    }

    const W = canvas.width;
    const H = canvas.height;
    const request = isProc
      ? previewRequest(this, 'procedural', { players: playerCount, theme, resources, urbanDensity, waterLevel, seed })
      : previewRequest(this, mapMeta.id, undefined, playerCount);
    const key = mapKey(...request);

    if (this._previewCacheKey !== key || !this._previewMap) {
      if (!keptMap(key) && this._mapMaker?.ask(request)) {
        // The old picture stays up until the worker has made the new map.
        this._previewWaiting.set(canvas, () =>
          mapIdOverride ? this._renderMapPreviewCanvas(canvas, mapIdOverride) : this._renderMapPreview()
        );
        return null;
      }
      this._previewMap = lobbyMap(...request);
      this._previewCacheKey = key;
      this._bakePreviewTerrain(this._previewMap, theme);
    }

    const previewMap = this._previewMap;
    ctx.clearRect(0, 0, W, H);
    if (this._previewOffscreen) {
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(this._previewOffscreen, 0, 0, W, H);
    }

    // Subtle glowing crystal halo pass on top of scaled terrain
    if (Array.isArray(previewMap?.initialCrystals)) {
      const sx = W / MAP_SIZE;
      const sy = H / MAP_SIZE;
      const crystals = previewMap.initialCrystals as Array<{
        tx: number;
        tz: number;
        kind?: string;
        type?: string;
        voltaic?: boolean;
      }>;
      for (let i = 0; i < crystals.length; i += 2) {
        const c = crystals[i];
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

    // Numbered Color-Coded Spawn Markers (1..N) using authoritative map.spawns (roleSpawns-aware in Monolith Siege)
    const fallbackSpawns =
      isGauntlet && Array.isArray(previewMap?.spawns) && previewMap.spawns.length >= 1
        ? activeSlots.map((_, idx) => {
            const sp = previewMap.spawns[0];
            const off = activeSlots.length > 1 ? (idx === 0 ? -0.014 : 0.014) : 0;
            return [(sp.tx + 0.5) / MAP_SIZE + off, (sp.tz + 0.5) / MAP_SIZE];
          })
        : Array.isArray(previewMap?.spawns) && previewMap.spawns.length >= playerCount
          ? previewMap.spawns.slice(0, playerCount).map((sp) => [(sp.tx + 0.5) / MAP_SIZE, (sp.tz + 0.5) / MAP_SIZE])
          : this._getPreviewSpawnCoords(layout, playerCount);
    const spawns = (() => {
      if (!isMonolith) return fallbackSpawns;
      const roleSpawns = (
        previewMap as {
          roleSpawns?: { defender?: Array<{ tx: number; tz: number }>; attacker?: Array<{ tx: number; tz: number }> };
        } | null
      )?.roleSpawns;
      const defList =
        Array.isArray(roleSpawns?.defender) && roleSpawns.defender.length > 0 ? roleSpawns.defender : null;
      const atkList =
        Array.isArray(roleSpawns?.attacker) && roleSpawns.attacker.length > 0 ? roleSpawns.attacker : null;
      if (defList || atkList) {
        const usedKeys = new Set<string>();
        const claimNext = (
          primary: Array<{ tx: number; tz: number }> | null,
          fallbackList: Array<{ tx: number; tz: number }> | null | undefined,
          preferredIdx: number
        ) => {
          const takeUnused = (cand: { tx: number; tz: number } | undefined) => {
            if (!cand) return null;
            const key = `${cand.tx},${cand.tz}`;
            if (usedKeys.has(key)) return null;
            usedKeys.add(key);
            return cand;
          };
          if (primary) {
            for (const cand of primary) {
              const hit = takeUnused(cand);
              if (hit) return hit;
            }
          }
          if (Array.isArray(fallbackList)) {
            const pref = takeUnused(fallbackList[preferredIdx]);
            if (pref) return pref;
            for (const cand of fallbackList) {
              const hit = takeUnused(cand);
              if (hit) return hit;
            }
          }
          return null;
        };
        return activeSlots.map((s, idx) => {
          const sp =
            s.siegeRole === 'defender'
              ? claimNext(defList, previewMap?.spawns, idx)
              : claimNext(atkList, previewMap?.spawns, idx);
          return sp ? [(sp.tx + 0.5) / MAP_SIZE, (sp.tz + 0.5) / MAP_SIZE] : fallbackSpawns[idx];
        });
      }
      const defCoords: number[][] = [];
      const atkCoords: number[][] = [];
      const outCoords: number[][] = new Array(activeSlots.length);
      let cursor = 0;
      for (let i = 0; i < activeSlots.length; i++) {
        if (activeSlots[i].siegeRole === 'defender') defCoords.push(fallbackSpawns[cursor++] || [0.5, 0.5]);
      }
      for (let i = 0; i < activeSlots.length; i++) {
        if (activeSlots[i].siegeRole !== 'defender') atkCoords.push(fallbackSpawns[cursor++] || [0.5, 0.5]);
      }
      let dIdx = 0;
      let aIdx = 0;
      for (let i = 0; i < activeSlots.length; i++) {
        outCoords[i] = activeSlots[i].siegeRole === 'defender' ? defCoords[dIdx++] : atkCoords[aIdx++];
      }
      return outCoords;
    })();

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

      // Alliance team mini-tag (or DEF/ATK role tag in Monolith Siege)
      if (isMonolith || (!isFFA && !isSiege)) {
        const tagText = isMonolith ? (slot.siegeRole === 'defender' ? 'DEF' : 'ATK') : `T${slot.allianceTeam}`;
        const tagW = isMonolith ? 20 : 15;
        const tagX = px + 6 > W - tagW - 3 ? px - tagW - 6 : px + 6;
        const tagY = py - 14 < 2 ? py + 4 : py - 14;
        ctx.fillStyle = 'rgba(7, 11, 17, 0.9)';
        ctx.fillRect(tagX, tagY, tagW, 10);
        ctx.fillStyle = isMonolith && slot.siegeRole === 'defender' ? '#2cf6ff' : '#f5b93b';
        ctx.font = '700 8px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.fillText(tagText, tagX + tagW * 0.5, tagY + 5.5);
      }
    }

    // Breach Portal ingress diamonds on Siege Protocol map preview
    if (isSiege && Array.isArray(previewMap?.breachPortals) && previewMap.breachPortals.length > 0) {
      const sx = W / MAP_SIZE;
      const sy = H / MAP_SIZE;
      const pr = 6;
      for (const portal of previewMap.breachPortals) {
        if (!portal || !Number.isFinite(portal.tx) || !Number.isFinite(portal.tz)) continue;
        const px = Math.round((portal.tx + 0.5) * sx);
        const py = Math.round((portal.tz + 0.5) * sy);
        ctx.fillStyle = '#ff4757';
        ctx.beginPath();
        ctx.moveTo(px, py - pr);
        ctx.lineTo(px + pr, py);
        ctx.lineTo(px, py + pr);
        ctx.lineTo(px - pr, py);
        ctx.closePath?.();
        ctx.fill();
        ctx.strokeStyle = '#070b11';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.fillStyle = '#ffd166';
        ctx.beginPath();
        ctx.arc(px, py, 2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    return previewMap;
  }

  _syncSlider(el: HTMLInputElement | null, outEl: HTMLElement | null, suffix = '%'): void {
    return syncSlider.call(this, el, outEl, suffix);
  }

  _installSwitchFallback(): void {
    return installSwitchFallback.call(this);
  }

  applySettingsToUI(settings: DialogsSettingsState = {}): void {
    return applySettingsToUI.call(this, settings);
  }

  syncMatchHistoryBadge(explicitState?: MatchHistoryState | null): void {
    if (!this.lobbyHistoryBadge) return;
    const state = explicitState ?? loadMatchHistory();
    const selFaction = this.lobbyState.slots[0]?.faction || 'ironbloom';
    const selDiff = this.lobbyState.slots[1]?.difficulty || 'normal';
    const view = formatMatchHistoryBadge(state, selFaction, selDiff);
    this.lobbyHistoryBadge.textContent = view.text;
    this.lobbyHistoryBadge.title = view.title;
    this.lobbyHistoryBadge.classList.toggle('has-matches', view.hasMatches);
  }

  syncFtueUi(): void {
    const st = loadFtueState();
    const firstTime = isFirstTimeFtuePlayer();
    if (this.btnGuidedSkirmish) {
      this.btnGuidedSkirmish.classList.toggle('is-first-time', firstTime);
    }
    this.frontMenu?.syncGuidedHighlight(firstTime);
    if (this.setFtueStatus) {
      this.setFtueStatus.textContent = st.completed
        ? t('uiFront.settings.ftue.complete', undefined, 'COMPLETE')
        : st.dismissed
          ? t('uiFront.settings.ftue.dismissed', undefined, 'DISMISSED')
          : t('uiFront.settings.ftue.active', undefined, 'ACTIVE');
    }
  }

  openSettings(...args: Parameters<typeof openSettings>): void {
    return openSettings.call(this, ...args);
  }

  _syncGraphicsChip(): void {
    return syncGraphicsChip.call(this);
  }

  setHdrStatus(hdrStatus?: HdrStatus | null): void {
    return setHdrStatus.call(this, hdrStatus);
  }

  setWakeLockSupported(supported: boolean): void {
    return setWakeLockSupported.call(this, supported);
  }

  setVoiceStatus(...args: Parameters<typeof setVoiceStatus>): void {
    return setVoiceStatus.call(this, ...args);
  }

  _installClosedByFallback(): void {
    if ('closedBy' in HTMLDialogElement.prototype) return;

    // `cancel` does not bubble: capture it here for every dialog, whenever it is mounted.
    document.addEventListener(
      'cancel',
      (e) => {
        if (e.target instanceof HTMLDialogElement && e.target.getAttribute('closedby') === 'none') e.preventDefault();
      },
      listenerOptions(this, true)
    );

    const isOutside = (e: PointerEvent, dialog: HTMLDialogElement): boolean => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };

    for (const dialog of uiQueryAll<HTMLDialogElement>('dialog[closedby="any"]')) {
      let pressedOutside = false;
      dialog.addEventListener(
        'pointerdown',
        (e) => {
          pressedOutside = isOutside(e, dialog);
        },
        listenerOptions(this)
      );
      dialog.addEventListener(
        'pointerup',
        (e) => {
          if (pressedOutside && isOutside(e, dialog)) {
            dialog.close('');
          }
        },
        listenerOptions(this)
      );
    }
  }

  isAnyModalOpen(): boolean {
    if (typeof document !== 'undefined' && document.getElementById?.('solo-defeat')?.hasAttribute?.('open'))
      return true;
    return Boolean(
      (this.skirmishDialog && this.skirmishDialog.open) ||
      (this.helpDialog && this.helpDialog.open) ||
      (this.techDialog && this.techDialog.open) ||
      (this.settingsDialog && this.settingsDialog.open) ||
      (this.savesDialog && this.savesDialog.open) ||
      (this.endgameDialog && this.endgameDialog.open) ||
      (this.commandMenuDialog && this.commandMenuDialog.open)
    );
  }

  setLocalAiStatus(...args: Parameters<typeof setLocalAiStatus>): void {
    return setLocalAiStatus.call(this, ...args);
  }

  setNativeRtsStatus(...args: Parameters<typeof setNativeRtsStatus>): void {
    return setNativeRtsStatus.call(this, ...args);
  }

  isOpen(): boolean {
    return this.isAnyModalOpen();
  }

  /**
   * Show a one-off plain message in the autosave banner slot (for example an autosave refused
   * because it came from another game version). The resume button is hidden and Discard dismisses it.
   */
  setAutosaveNotice(message: string | null | undefined): void {
    if (!message) {
      this.setAutosaveInfo(this._autosaveSummary);
      return;
    }
    this._autosaveSummary = null;
    this._autosaveNotice = message;
    if (this.autosaveBanner) {
      if (this.autosaveBannerText) this.autosaveBannerText.textContent = message;
      if (this.btnResumeAutosave) this.btnResumeAutosave.hidden = true;
      if (this.btnDiscardAutosave) {
        this.btnDiscardAutosave.textContent = t('uiFront.common.dismiss', undefined, 'Dismiss');
      }
      this.autosaveBanner.hidden = this._lobbyMode === 'multiplayer';
    }
    this._syncContinueSlot();
  }

  setAutosaveInfo(summary: AutosaveSummary | null | undefined): void {
    this._autosaveSummary = summary && typeof summary === 'object' ? summary : null;
    this._autosaveNotice = null;
    if (this.autosaveBanner) {
      if (this.btnResumeAutosave) this.btnResumeAutosave.hidden = false;
      if (this.btnDiscardAutosave) {
        this.btnDiscardAutosave.textContent = t('uiFront.common.discard', undefined, 'Discard');
      }
      if (!this._autosaveSummary) {
        this.autosaveBanner.hidden = true;
      } else {
        const rawMap = this._autosaveSummary.mapId
          ? getLocalizedMapName(this._autosaveSummary.mapId, this._autosaveSummary.mapName)
          : this._autosaveSummary.mapName;
        const mapLabel = String(rawMap || t('uiFront.menu.skirmishDefault', undefined, 'SKIRMISH')).toUpperCase();
        const clock = formatClock(this._autosaveSummary.elapsedSec ?? this._autosaveSummary.duration ?? 0);
        const bldgs = Number.isFinite(Number(this._autosaveSummary.buildings))
          ? Number(this._autosaveSummary.buildings)
          : 0;
        const units = Number.isFinite(Number(this._autosaveSummary.units)) ? Number(this._autosaveSummary.units) : 0;
        if (this.autosaveBannerText) {
          this.autosaveBannerText.textContent = t(
            'uiFront.lobby.autosaveFound',
            { map: mapLabel, clock, bldgs, units },
            `SAVED MATCH FOUND — ${mapLabel} · ${clock} · ${bldgs} BLDG · ${units} UNITS`
          );
        }
        this.autosaveBanner.hidden = this._lobbyMode === 'multiplayer';
      }
    }
    this._syncContinueSlot();
  }

  /**
   * Builds the full backward-compatible matchConfig payload for Simulation & main.js.
   */
  getSkirmishOptions() {
    const isProc = Boolean(this.lobbyState.procedural.enabled || this.lobbyState.mapId === 'procedural');
    const isSiege = this.lobbyState.gameMode === 'siege_protocol';
    const isMonolith = this.lobbyState.gameMode === 'monolith_siege';
    const isDoomsday = this.lobbyState.gameMode === 'superweapon_race';
    const isNomadic = this.lobbyState.gameMode === 'nomadic_mcv';
    const isGauntlet = this.lobbyState.gameMode === 'tactical_gauntlet';
    const hasGameModeField = 'gameMode' in this.lobbyState;
    const siegeCfg = isSiege ? normalizeSiegeConfig(this.lobbyState.siegeConfig) : undefined;
    const monolithCfg = isMonolith ? normalizeMonolithSiegeConfig(this.lobbyState.monolithSiegeConfig) : undefined;
    const superweaponCfg = isDoomsday ? normalizeSuperweaponRaceConfig(this.lobbyState.superweaponConfig) : undefined;
    const nomadicCfg = isNomadic ? normalizeNomadicConfig(this.lobbyState.nomadicConfig) : undefined;
    const gauntletCfg = isGauntlet ? resolveLobbyGauntletConfig(this.lobbyState) : undefined;
    const mapId =
      isProc && !isGauntlet
        ? 'procedural'
        : isGauntlet && gauntletCfg
          ? gauntletCfg.operationId
          : this.lobbyState.mapId ||
            (isSiege
              ? 'bastion_caldera'
              : isMonolith
                ? 'monolith_citadel'
                : isNomadic
                  ? 'caravan_wastes'
                  : 'rustbasin');
    const playerCount = this._getActivePlayerCount();
    const seed = parseSeedValue(this.lobbyState.procedural.seedText ?? this.lobbyState.procedural.seed);

    if (isMonolith) {
      normalizeMonolithSlotRoles(this.lobbyState.slots, playerCount);
    }

    const baseResolvedSlots = this.lobbyState.slots.slice(0, playerCount).map((s, idx) => {
      const role: SiegeRole | undefined = isMonolith
        ? s.siegeRole === 'defender'
          ? 'defender'
          : 'attacker'
        : undefined;
      return {
        slotIndex: idx,
        isHuman: isGauntlet ? (this._lobbyMode === 'multiplayer' ? idx < 2 : idx === 0) : idx === 0,
        faction: resolveFaction(s.faction),
        difficulty:
          idx === 0 || isGauntlet
            ? 'normal'
            : s.difficulty && AI_DIFFICULTIES[s.difficulty as keyof typeof AI_DIFFICULTIES]
              ? s.difficulty
              : 'normal',
        allianceTeam:
          isSiege || isGauntlet
            ? 1
            : isMonolith
              ? role === 'defender'
                ? 1
                : 2
              : Math.max(1, Math.min(6, Number(s.allianceTeam) || idx + 1)),
        ...(role ? { siegeRole: role } : {}),
        colorIndex: s.colorIndex ?? idx,
      };
    });
    const resolvedSlots =
      isGauntlet && gauntletCfg
        ? [
            ...baseResolvedSlots,
            {
              slotIndex: playerCount,
              isHuman: false,
              name: 'Hostile Garrison',
              faction: resolveFaction(this.lobbyState.slots[playerCount]?.faction || 'ironbloom'),
              difficulty:
                gauntletCfg.difficulty === 'brutal' ? 'brutal' : gauntletCfg.difficulty === 'hard' ? 'hard' : 'normal',
              allianceTeam: 2,
              colorIndex: this.lobbyState.slots[playerCount]?.colorIndex ?? 2,
            },
          ]
        : baseResolvedSlots;

    const playerFaction = resolvedSlots[0]?.faction || 'ironbloom';
    const aiFaction = resolvedSlots[1]?.faction || (playerFaction === 'ironbloom' ? 'glassbone' : 'ironbloom');
    const baseMutators = { ...EXPANSION_MUTATOR_DEFAULTS, ...(this.lobbyState.mutators || {}) };
    const disableDiploSacred = isSiege || isMonolith || isGauntlet;
    const disableRelic = (isSiege && siegeCfg?.variant === 'endless') || isMonolith || isGauntlet;
    const disableWonders = isMonolith || isGauntlet;
    const mutators =
      disableDiploSacred || disableRelic || disableWonders
        ? {
            ...baseMutators,
            ...(disableDiploSacred ? { diplomacy: false, sacredVictory: false } : {}),
            ...(disableRelic ? { relicVictory: false } : {}),
            ...(disableWonders ? { wonders: false } : {}),
          }
        : baseMutators;

    return {
      ...(isSiege
        ? { gameMode: 'siege_protocol' as GameModeId, siegeConfig: siegeCfg, siegePlayers: playerCount }
        : isMonolith
          ? { gameMode: 'monolith_siege' as GameModeId, monolithSiegeConfig: monolithCfg }
          : isDoomsday
            ? { gameMode: 'superweapon_race' as GameModeId, superweaponConfig: superweaponCfg }
            : isNomadic
              ? { gameMode: 'nomadic_mcv' as GameModeId, nomadicConfig: nomadicCfg }
              : isGauntlet
                ? {
                    gameMode: 'tactical_gauntlet' as GameModeId,
                    gauntletConfig: gauntletCfg,
                    gauntletPlayers: playerCount,
                  }
                : hasGameModeField
                  ? { gameMode: 'skirmish' as GameModeId }
                  : {}),
      mapId,
      procedural: buildLobbyProceduralPayload(this.lobbyState.procedural, isProc && !isGauntlet, playerCount, seed),
      playerFaction,
      aiFaction,
      startingCredits: this.lobbyState.startingCredits || 1500,
      mutators,
      slots: resolvedSlots,
      // Backward-compatible legacy aliases
      map: mapId,
      faction: playerFaction,
      difficulty: resolvedSlots[1]?.difficulty || 'normal',
      // The seed field belongs to the procedural card: a preset plays its curated seed (#79), so the
      // top-level seed, which startSkirmish and launchMatch read as an explicit override, is sent only
      // for a procedural map.
      ...(isProc && !isGauntlet ? { seed } : {}),
    };
  }

  setSkirmishOptions(opts: Record<string, any> = {}): void {
    if (!opts || typeof opts !== 'object') return;
    if (this.lobbyState) this.lobbyState.modeMaps = {};
    const isSiege = opts.gameMode === 'siege_protocol' || Boolean(opts.siegeConfig);
    const isMonolith = !isSiege && (opts.gameMode === 'monolith_siege' || Boolean(opts.monolithSiegeConfig));
    const isDoomsday =
      !isSiege && !isMonolith && (opts.gameMode === 'superweapon_race' || Boolean(opts.superweaponConfig));
    const isNomadic =
      !isSiege && !isMonolith && !isDoomsday && (opts.gameMode === 'nomadic_mcv' || Boolean(opts.nomadicConfig));
    const isGauntlet =
      !isSiege &&
      !isMonolith &&
      !isDoomsday &&
      !isNomadic &&
      (opts.gameMode === 'tactical_gauntlet' ||
        Boolean(opts.gauntletConfig) ||
        Boolean(GAUNTLET_MAP_BY_ID[opts.mapId || opts.map]));
    if (isSiege) {
      this.lobbyState.gameMode = 'siege_protocol';
      this.lobbyState.siegeConfig = normalizeSiegeConfig(opts.siegeConfig);
      if (typeof opts.includeSkirmishMaps === 'boolean') {
        this.lobbyState.includeSkirmishMaps = opts.includeSkirmishMaps;
      }
    } else if (isMonolith) {
      this.lobbyState.gameMode = 'monolith_siege';
      this.lobbyState.monolithSiegeConfig = normalizeMonolithSiegeConfig(opts.monolithSiegeConfig);
    } else if (isDoomsday) {
      this.lobbyState.gameMode = 'superweapon_race';
      this.lobbyState.superweaponConfig = normalizeSuperweaponRaceConfig(opts.superweaponConfig);
    } else if (isNomadic) {
      this.lobbyState.gameMode = 'nomadic_mcv';
      this.lobbyState.nomadicConfig = normalizeNomadicConfig(opts.nomadicConfig);
    } else if (isGauntlet) {
      this.lobbyState.gameMode = 'tactical_gauntlet';
      const opCandidate = GAUNTLET_MAP_BY_ID[opts.mapId || opts.map]
        ? opts.mapId || opts.map
        : opts.gauntletConfig?.operationId;
      this.lobbyState.gauntletConfig = normalizeGauntletConfig({
        ...(opts.gauntletConfig || {}),
        ...(opCandidate ? { operationId: opCandidate } : {}),
      });
    } else if ('gameMode' in this.lobbyState) {
      this.lobbyState.gameMode = 'skirmish';
    }

    const mapId = opts.mapId || opts.map;
    if (isGauntlet) {
      const gOpId = this.lobbyState.gauntletConfig?.operationId || 'gauntlet_blackout';
      this.lobbyState.mapId = gOpId;
      this.lobbyState.procedural.enabled = false;
      this.lobbyState.category = 'gauntlet';
    } else if (mapId) {
      if (mapId === 'procedural' || opts.procedural?.enabled) {
        this.lobbyState.mapId = 'procedural';
        this.lobbyState.category = 'procedural';
        this.lobbyState.procedural.enabled = true;
        if (isSiege) this.lobbyState.includeSkirmishMaps = true;
      } else if (SURVIVAL_MAP_BY_ID[mapId]) {
        this.lobbyState.mapId = mapId;
        this.lobbyState.procedural.enabled = false;
        this.lobbyState.category = 'survival';
      } else if (MAPS[mapId]) {
        this.lobbyState.mapId = mapId;
        this.lobbyState.procedural.enabled = false;
        const supported = getSelectableMapPlayerCounts(MAPS[mapId]);
        const reqP =
          Number(opts.players) ||
          Number(opts.nomadicPlayers) ||
          Number(opts.monolithPlayers) ||
          (Array.isArray(opts.slots) ? opts.slots.length : 0) ||
          MAPS[mapId].players ||
          2;
        const catP = supported && supported.includes(reqP) ? reqP : MAPS[mapId].players || 2;
        this.lobbyState.category = String(catP);
        if (isSiege) this.lobbyState.includeSkirmishMaps = true;
      }
    }

    applyLobbyProceduralPatch(this.lobbyState.procedural, opts.procedural);

    if (opts.startingCredits && Number.isFinite(Number(opts.startingCredits))) {
      this.lobbyState.startingCredits = Number(opts.startingCredits);
    }
    if (opts.mutators && typeof opts.mutators === 'object') {
      const nextMutators = { ...EXPANSION_MUTATOR_DEFAULTS, ...opts.mutators };
      if (isSiege || isMonolith || isGauntlet) {
        // Keep existing Skirmish diplomacy/sacred/relicVictory preferences intact when restoring restricted modes
        nextMutators.diplomacy = this.lobbyState.mutators?.diplomacy ?? EXPANSION_MUTATOR_DEFAULTS.diplomacy;
        nextMutators.sacredVictory =
          this.lobbyState.mutators?.sacredVictory ?? EXPANSION_MUTATOR_DEFAULTS.sacredVictory;
        if ((isSiege && this.lobbyState.siegeConfig?.variant === 'endless') || isMonolith || isGauntlet) {
          nextMutators.relicVictory = this.lobbyState.mutators?.relicVictory ?? EXPANSION_MUTATOR_DEFAULTS.relicVictory;
        }
        if (isMonolith || isGauntlet) {
          nextMutators.wonders = this.lobbyState.mutators?.wonders ?? EXPANSION_MUTATOR_DEFAULTS.wonders;
        }
      }
      this.lobbyState.mutators = nextMutators;
    }

    const defenderSlots = Array.isArray(opts.slots)
      ? opts.slots.filter((s: { isWaveDirector?: boolean } | null | undefined) => s && !s.isWaveDirector)
      : [];
    const gauntletHumanSlots = isGauntlet
      ? defenderSlots.filter(
          (s: { isHuman?: boolean; allianceTeam?: number; name?: string }) =>
            s.allianceTeam !== 2 &&
            s.isHuman !== false &&
            !String(s.name || '')
              .toLowerCase()
              .includes('garrison')
        )
      : [];
    if (isSiege) {
      const rawCount = Number(opts.siegePlayers) || defenderSlots.length || Number(opts.procedural?.players) || 1;
      const minP = this._lobbyMode === 'multiplayer' ? 2 : 1;
      this.lobbyState.siegePlayers = Math.max(minP, Math.min(4, Math.floor(rawCount)));
      if (this.lobbyState.procedural.enabled || this.lobbyState.mapId === 'procedural') {
        this.lobbyState.procedural.players = Math.max(2, Math.min(4, this.lobbyState.siegePlayers));
      }
    } else if (isGauntlet) {
      this.lobbyState.gauntletPlayers = this._lobbyMode === 'multiplayer' ? 2 : 1;
    }

    const incomingSlotSource = isGauntlet && gauntletHumanSlots.length > 0 ? gauntletHumanSlots : defenderSlots;
    const minIncomingSlots = isSiege || isGauntlet ? 1 : 2;
    if (incomingSlotSource.length >= minIncomingSlots) {
      for (let i = 0; i < Math.min(incomingSlotSource.length, 6); i++) {
        const src = incomingSlotSource[i];
        if (!src) continue;
        const dst = this.lobbyState.slots[i];
        if (src.faction) dst.faction = src.faction;
        if (src.difficulty) dst.difficulty = src.difficulty;
        if (isSiege || isGauntlet) {
          dst.allianceTeam = 1;
          if (isGauntlet) dst.isHuman = true;
        } else if (isMonolith) {
          const role: SiegeRole =
            src.siegeRole === 'defender' || src.siegeRole === 'attacker'
              ? src.siegeRole
              : i === 0
                ? 'defender'
                : 'attacker';
          dst.siegeRole = role;
          dst.allianceTeam = role === 'defender' ? 1 : 2;
        } else if (src.allianceTeam != null) {
          dst.allianceTeam = Number(src.allianceTeam) || i + 1;
        }
        if (src.colorIndex != null) dst.colorIndex = Number(src.colorIndex);
      }
      if (isMonolith) {
        normalizeMonolithSlotRoles(this.lobbyState.slots, Math.min(defenderSlots.length, 6));
      }
    } else {
      const pFaction = opts.playerFaction || opts.faction;
      if (pFaction && (FACTIONS[pFaction as FactionId] || pFaction === 'random')) {
        this.lobbyState.slots[0].faction = pFaction;
      }
      if (opts.aiFaction && (FACTIONS[opts.aiFaction as FactionId] || opts.aiFaction === 'random')) {
        this.lobbyState.slots[1].faction = opts.aiFaction;
      }
      if (opts.difficulty && AI_DIFFICULTIES[opts.difficulty as keyof typeof AI_DIFFICULTIES]) {
        this.lobbyState.slots[1].difficulty = opts.difficulty;
      }
    }
    if (!isGauntlet) {
      for (let i = 0; i < this.lobbyState.slots.length; i++) {
        this.lobbyState.slots[i].isHuman = i === 0;
      }
    } else {
      const isMp = this._lobbyMode === 'multiplayer';
      for (let i = 0; i < this.lobbyState.slots.length; i++) {
        this.lobbyState.slots[i].isHuman = i === 0 || (isMp && i === 1);
      }
    }

    // Starting or restoring a match also updates the next lobby setup. Keep
    // slot normalization and text in sync, but don't generate a second map
    // behind a closed dialog. openSkirmish draws it before showing the lobby.
    this._renderLobbyAll(Boolean(this.skirmishDialog?.open));
  }

  openSkirmish({
    isPauseMenu = false,
    currentlyPaused = false,
    settings = null,
    view = 'menu',
  }: {
    isPauseMenu?: boolean;
    currentlyPaused?: boolean;
    settings?: DialogsSettingsState | null;
    view?: FrontViewId;
  } = {}): void {
    if (!this.skirmishDialog || this.skirmishDialog.open) return;
    this.onLobbyOpen({ isPauseMenu });
    this._wasPausedBeforeModal = currentlyPaused;
    this._isPauseMenu = Boolean(isPauseMenu && this.hasActiveMatch);
    if (settings) this.applySettingsToUI(settings);
    if (this.btnResumeSkirmish) {
      this.btnResumeSkirmish.hidden = !(isPauseMenu && this.hasActiveMatch);
    }
    this.frontViewHost?.showView(view);
    if (view === 'menu') {
      this.frontMenu?.selectOpeningMode(this._getLobbyGameMode?.() ?? 'skirmish', this.lobbyState.slots[0]?.faction);
    }
    this._syncContinueSlot?.();
    this._renderLobbyAll();
    // The stage covers the battlefield before the dialog exists (idempotent after boot raised it).
    const stage = this.lobbyStage as LobbyStage | undefined;
    stage?.raise();
    this._markDialogOpened?.(this.skirmishDialog);
    this.skirmishDialog.showModal();
    if (stage) playLobbyEntrance(this.skirmishDialog, stage);
    this.focusFrontView?.(view);
    this.onPauseChange(true);
    this._syncOpenLobbiesPolling();
  }

  _syncCommandSurrenderUi(state: TwoStepSurrenderState): void {
    const btn = this.btnMenuSurrender;
    if (btn) {
      btn.classList.toggle('arm', state.armed);
      btn.classList.toggle('confirming', state.armed);
      btn.setAttribute('aria-pressed', String(state.armed));
    }
    if (this.btnMenuSurrenderLabel) {
      this.btnMenuSurrenderLabel.textContent = state.confirmed
        ? t('uiFront.menu.surrenderConfirmed', undefined, 'COMMAND SURRENDERED')
        : state.armed
          ? t('uiFront.menu.surrenderConfirm', undefined, 'CONFIRM SURRENDER')
          : t('uiFront.menu.surrenderMatch', undefined, 'SURRENDER MATCH');
    }
    if (this.btnMenuSurrenderHint) {
      if (state.confirmed) {
        this.btnMenuSurrenderHint.textContent = t('uiFront.menu.debriefIncoming', undefined, 'DEBRIEF INCOMING');
      } else if (state.armed) {
        const secs = Math.max(1, Math.ceil(state.remainingMs / 1000));
        this.btnMenuSurrenderHint.textContent = t('uiFront.common.secsUpper', { n: secs }, `${secs}S`);
      } else {
        this.btnMenuSurrenderHint.textContent = '';
      }
    }
  }

  _bindCommandMenuControls(): void {
    const dialog = this.commandMenuDialog;
    if (!dialog) return;

    dialog.addEventListener(
      'close',
      () => {
        if (this._shouldIgnoreSuppressedClose(dialog)) return;
        const rv = dialog.returnValue;
        dialog.returnValue = '';
        this._surrenderCtrl.cancel();
        this.onUiClick();
        if (rv !== 'nav' && !this.isAnyModalOpen()) {
          if (!this._wasOnlineCommandMenu) {
            this.onPauseChange(this._wasPausedBeforeModal);
          }
          this.onModalClose();
          const ret = this._commandMenuReturnFocus;
          this._commandMenuReturnFocus = null;
          if (rv !== 'surrender' && ret && ret.isConnected && typeof ret.focus === 'function') {
            ret.focus();
          }
        } else if (rv !== 'nav') {
          this._commandMenuReturnFocus = null;
        }
      },
      listenerOptions(this)
    );

    // A surface opened from the menu hands focus back to MENU (the menu's opener) when it closes (#143).
    document.addEventListener(
      'close',
      (e: Event) => {
        if (e.target === dialog || !this._commandMenuReturnFocus) return;
        if (this.isAnyModalOpen()) return;
        const ret = this._commandMenuReturnFocus;
        this._commandMenuReturnFocus = null;
        if (ret.isConnected && typeof ret.focus === 'function') ret.focus();
      },
      listenerOptions(this, true)
    );

    dialog.addEventListener(
      'keydown',
      (event) => {
        if (event.defaultPrevented || event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return;
        const action =
          event.code === this._keybinds.pauseAlt && event.code !== 'Space'
            ? this.btnCmdResume
            : event.code === this._keybinds.settings
              ? this.btnCmdSettings
              : event.code === this._keybinds.techTree
                ? this.btnCmdTech
                : event.code === 'F1'
                  ? this.btnCmdManual
                  : null;
        if (!action || action.hidden) return;
        event.preventDefault();
        event.stopPropagation();
        if (!event.repeat) action.click();
      },
      listenerOptions(this)
    );

    this.btnCmdResume?.addEventListener(
      'click',
      () => {
        dialog.close('resume');
      },
      listenerOptions(this)
    );

    const navTo = (
      action: 'settings' | 'saves' | 'tech' | 'manual' | 'skirmish' | 'restart_chapter' | 'campaign_desk'
    ): void => {
      // Keep the command menu behind reversible panels. Closing the panel
      // restores focus here without briefly unpausing the simulation.
      if (action === 'skirmish' || action === 'saves' || action === 'restart_chapter' || action === 'campaign_desk') {
        dialog.close('nav');
      } else {
        this.onUiClick();
      }
      this.onCommandMenuAction(action);
    };

    this.btnCmdSettings?.addEventListener('click', () => navTo('settings'), listenerOptions(this));
    this.btnCmdSaves?.addEventListener('click', () => navTo('saves'), listenerOptions(this));
    this.btnCmdTech?.addEventListener('click', () => navTo('tech'), listenerOptions(this));
    this.btnCmdManual?.addEventListener('click', () => navTo('manual'), listenerOptions(this));
    this.btnCmdRestartChapter?.addEventListener('click', () => navTo('restart_chapter'), listenerOptions(this));
    this.btnCmdSkirmish?.addEventListener(
      'click',
      () => {
        if (this.btnCmdSkirmish?.dataset.campaignMode === 'true') navTo('campaign_desk');
        else navTo('skirmish');
      },
      listenerOptions(this)
    );

    this.btnMenuSurrender?.addEventListener(
      'click',
      () => {
        this.onUiClick();
        this._surrenderCtrl.trigger();
      },
      listenerOptions(this)
    );

    this.btnCmdQuit?.addEventListener(
      'click',
      () => {
        this.onUiClick();
        void quitTauriApp();
      },
      listenerOptions(this)
    );
  }

  openCommandMenu({
    currentlyPaused = false,
    isOnline = false,
    matchTimeSec = 0,
    subtitle = '',
    canSurrender = true,
    menuOnly = false,
    isCampaign = false,
    hideTechTree = false,
  }: {
    currentlyPaused?: boolean;
    isOnline?: boolean;
    matchTimeSec?: number;
    subtitle?: string;
    /** False during replay playback: there is no team to surrender. */
    canSurrender?: boolean;
    /** True when opened from non-match screens (boot splash, main menu, intro) so match-only actions stay hidden. */
    menuOnly?: boolean;
    /** True during active campaign chapters so Restart Chapter & Campaign Desk replace skirmish controls. */
    isCampaign?: boolean;
    /** True on early campaign chapters before research unlocks. */
    hideTechTree?: boolean;
  } = {}): void {
    mountView('command-menu');
    if (!this.commandMenuDialog || this.commandMenuDialog.open) return;
    const opener = document.activeElement;
    this._commandMenuReturnFocus =
      opener instanceof HTMLElement && opener !== document.body ? opener : uiById('btn-menu');
    this._wasOnlineCommandMenu = Boolean(isOnline || menuOnly);
    if (!isOnline && !menuOnly) {
      this._wasPausedBeforeModal = currentlyPaused;
    }
    this._surrenderCtrl.cancel();
    this._syncCommandSurrenderUi(this._surrenderCtrl.getState());
    if (this.commandMenuKicker) {
      const clock = formatClock(matchTimeSec);
      this.commandMenuKicker.textContent = menuOnly
        ? t('html.front.subtitle', undefined, 'NEON MONOLITH')
        : isOnline
          ? t('uiFront.commandMenu.kickerOnline', { clock }, `ONLINE MATCH LIVE · ${clock}`)
          : t('uiFront.commandMenu.kickerPaused', { clock }, `SIMULATION PAUSED · ${clock}`);
    }
    if (this.commandMenuFooter) {
      this.commandMenuFooter.textContent = menuOnly
        ? 'MALFUTURE'
        : subtitle || t('uiFront.commandMenu.footerDefault', undefined, 'SECTOR SKIRMISH');
    }
    const resumeLabel = this.btnCmdResume?.querySelector('span[data-i18n]');
    if (resumeLabel) {
      resumeLabel.textContent = menuOnly
        ? t('html.dialogs.commandMenu.returnBtn', undefined, 'RETURN')
        : t('html.dialogs.commandMenu.resumeBtn', undefined, 'RESUME MATCH');
    }
    const resumeKbd = this.btnCmdResume?.querySelector('.k') as HTMLElement | null;
    if (resumeKbd) {
      resumeKbd.hidden = Boolean(menuOnly);
    }
    if (this.btnCmdSaves) {
      this.btnCmdSaves.hidden =
        Boolean(isCampaign) || Boolean(menuOnly && (!this.skirmishDialog?.open || this._lobbyMode === 'multiplayer'));
    }
    if (this.btnCmdTech) this.btnCmdTech.hidden = Boolean(menuOnly || hideTechTree);
    if (this.btnCmdRestartChapter) {
      this.btnCmdRestartChapter.hidden = Boolean(menuOnly || !isCampaign);
    }
    if (this.btnCmdSkirmish) {
      this.btnCmdSkirmish.hidden = Boolean(menuOnly);
      this.btnCmdSkirmish.dataset.campaignMode = isCampaign ? 'true' : 'false';
      const skirmishLabel = this.btnCmdSkirmish.querySelector('span[data-i18n]');
      if (skirmishLabel) {
        skirmishLabel.textContent = isCampaign
          ? 'CAMPAIGN DESK'
          : t('html.dialogs.commandMenu.skirmishBtn', undefined, 'SKIRMISH SETUP');
      }
    }
    if (this.btnMenuSurrender) {
      this.btnMenuSurrender.hidden =
        Boolean(menuOnly || isCampaign) || !isCommandMenuSurrenderShown(this.hasActiveMatch, canSurrender);
    }
    if (this.btnCmdQuit) {
      this.btnCmdQuit.hidden = !isTauriRuntime();
    }
    this._markDialogOpened?.(this.commandMenuDialog);
    this.commandMenuDialog.showModal();
    if (!isOnline && !menuOnly) {
      this.onPauseChange(true);
    }
  }

  _bindHelpControls(): void {
    return bindHelpControls.call(this);
  }

  setKeybinds(keybinds?: Partial<KeybindMap> | null): void {
    this._keybinds = normalizeKeybindMap(keybinds);
    this._renderKeybindRows();
    if (typeof document !== 'undefined') {
      const cmdMap: Array<[string, KeybindActionId]> = [
        ['btn-cmd-settings', 'settings'],
        ['btn-cmd-tech', 'techTree'],
      ];
      for (const [id, action] of cmdMap) {
        const badge = uiQuery<HTMLElement>(`#${id} .k`);
        if (badge) badge.textContent = formatKeyCodeLabel(this._keybinds[action]);
      }
      const resumeKey = uiQuery<HTMLElement>('#btn-cmd-resume .k');
      if (resumeKey) resumeKey.textContent = formatKeyCodeLabel(this._keybinds.pauseAlt);
      const techCloseKey = uiQuery<HTMLElement>('#tech-dialog .dh-esc');
      if (techCloseKey) techCloseKey.textContent = formatKeyCodeLabel(this._keybinds.techTree);
      const btnSettings = uiById('btn-settings');
      if (btnSettings) btnSettings.setAttribute('data-tip-keys', formatKeyCodeLabel(this._keybinds.settings));
      const btnMute = uiById('btn-mute');
      if (btnMute) btnMute.setAttribute('data-tip-keys', formatKeyCodeLabel(this._keybinds.muteSfx));
      const btnMusic = uiById('btn-music');
      if (btnMusic) btnMusic.setAttribute('data-tip-keys', formatKeyCodeLabel(this._keybinds.muteMusic));
      const btnPause = uiById('btn-pause');
      if (btnPause) {
        btnPause.setAttribute(
          'data-tip-keys',
          `${formatKeyCodeLabel(this._keybinds.pauseAlt)} ${formatKeyCodeLabel(this._keybinds.pause)}`
        );
      }
    }
    this._renderHelpHotkeys();
    if (this.helpDialog?.open) {
      this._syncHelpManualFactionCopy(this._helpFaction);
    }
  }

  _cancelKeybindCapture(): void {
    this._capturingKeybindAction = null;
    if (this._onKeybindCaptureKeyDown && typeof window !== 'undefined') {
      window.removeEventListener('keydown', this._onKeybindCaptureKeyDown, true);
    }
    this._onKeybindCaptureKeyDown = null;
    this._renderKeybindRows();
  }

  private _startKeybindCapture(actionId: KeybindActionId): void {
    if (typeof window === 'undefined') return;
    if (this._capturingKeybindAction === actionId) {
      this._cancelKeybindCapture();
      if (this.settingsKeybindStatus) {
        this.settingsKeybindStatus.textContent = t(
          'uiFront.settings.keybindCancelled',
          undefined,
          'Key capture cancelled.'
        );
      }
      return;
    }
    this._cancelKeybindCapture();
    this._capturingKeybindAction = actionId;
    this._renderKeybindRows();
    const meta = KEYBIND_ACTION_META.find((m) => m.id === actionId);
    const label = t(`uiFront.keybind.action.${actionId}`, undefined, meta?.label || actionId);
    if (this.settingsKeybindStatus) {
      this.settingsKeybindStatus.textContent = t(
        'uiFront.settings.keybindPressPrompt',
        { label },
        `Press a key for ${label} (Esc to cancel)…`
      );
    }
    const onKeyDown = (e: KeyboardEvent): void => {
      e.preventDefault();
      e.stopPropagation();
      if (e.code === 'Escape') {
        this._cancelKeybindCapture();
        this._renderKeybindRows();
        if (this.settingsKeybindStatus) {
          this.settingsKeybindStatus.textContent = t(
            'uiFront.settings.keybindCancelled',
            undefined,
            'Key capture cancelled.'
          );
        }
        return;
      }
      const refusalContext = {
        voiceCommandsOn: Boolean(this.setVoiceCmd?.checked),
        observing: typeof document !== 'undefined' && Boolean(document.body?.classList.contains('observer-mode')),
      };
      const refusal = getKeybindRefusal(e.code, refusalContext);
      if (refusal) {
        if (this.settingsKeybindStatus) this.settingsKeybindStatus.textContent = refusal;
        return;
      }
      const { map: next, swappedWith } = resolveKeybindCollision(this._keybinds, actionId, e.code);
      // A swap must not hand the old key to another action when that key is refused there (V with voice on).
      if (swappedWith && getKeybindRefusal(next[swappedWith], refusalContext)) {
        if (this.settingsKeybindStatus) {
          const swappedMeta = KEYBIND_ACTION_META.find((m) => m.id === swappedWith)?.label || swappedWith;
          const swappedName = t(`uiFront.keybind.action.${swappedWith}`, undefined, swappedMeta);
          const key1 = formatKeyCodeLabel(e.code);
          const key2 = formatKeyCodeLabel(next[swappedWith]);
          this.settingsKeybindStatus.textContent = t(
            'uiFront.settings.keybindSwapRefused',
            { key: key1, swappedName, otherKey: key2 },
            `${key1} is used by ${swappedName}, which cannot take ${key2}. Press another key (Esc to cancel).`
          );
        }
        return;
      }
      this._cancelKeybindCapture();
      this.setKeybinds(next);
      if (this.settingsKeybindStatus) {
        const keyLabel = formatKeyCodeLabel(e.code);
        const swappedLabel = swappedWith
          ? t(
              `uiFront.keybind.action.${swappedWith}`,
              undefined,
              KEYBIND_ACTION_META.find((m) => m.id === swappedWith)?.label || swappedWith
            )
          : null;
        this.settingsKeybindStatus.textContent = swappedLabel
          ? t(
              'uiFront.settings.keybindBoundSwapped',
              { label, key: keyLabel, swapped: swappedLabel },
              `Bound ${label} to ${keyLabel} (swapped ${swappedLabel}).`
            )
          : t('uiFront.settings.keybindBound', { label, key: keyLabel }, `Bound ${label} to ${keyLabel}.`);
      }
      this.onUiClick();
      this.onSettingsChange({ keybinds: { ...next } });
    };
    this._onKeybindCaptureKeyDown = onKeyDown;
    window.addEventListener('keydown', onKeyDown, listenerOptions(this, true));
  }

  /**
   * Builds the keybind rows once, then updates each key button in place, so starting or finishing a capture
   * keeps focus on the same button. Each button is named "{action}: {key}" for screen readers.
   */
  _renderKeybindRows(): void {
    const host = this.settingsKeybindsList;
    if (!host) return;
    const existing = host.querySelectorAll<HTMLButtonElement>('.setting-keybind-btn');
    if (existing.length !== KEYBIND_ACTION_META.length) {
      host.replaceChildren();
      for (const meta of KEYBIND_ACTION_META) {
        const actionId = meta.id;
        const row = document.createElement('div');
        row.className = 'setting-keybind-row';

        const info = document.createElement('span');
        info.className = 'setting-keybind-label';
        const cat = document.createElement('span');
        cat.className = 'setting-keybind-cat';
        cat.textContent = t(`uiFront.keybind.cat.${meta.category}`, undefined, meta.category);
        const name = document.createElement('span');
        name.textContent = t(`uiFront.keybind.action.${actionId}`, undefined, meta.label);
        info.append(cat, name);

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'bt setting-keybind-btn';
        btn.dataset.action = actionId;
        btn.addEventListener(
          'click',
          () => {
            this.onUiClick();
            this._startKeybindCapture(actionId);
          },
          listenerOptions(this)
        );

        row.append(info, btn);
        host.appendChild(row);
      }
    }
    for (const btn of host.querySelectorAll<HTMLButtonElement>('.setting-keybind-btn')) {
      const actionId = btn.dataset.action as KeybindActionId;
      const meta = KEYBIND_ACTION_META.find((m) => m.id === actionId);
      const label = t(`uiFront.keybind.action.${actionId}`, undefined, meta?.label || actionId);
      const capturing = this._capturingKeybindAction === actionId;
      const keyLabel = formatKeyCodeLabel(this._keybinds[actionId]);
      btn.classList.toggle('is-capturing', capturing);
      setToggleLabel(btn, capturing, t('uiFront.settings.pressKey', undefined, 'PRESS KEY…'), keyLabel);
      btn.setAttribute('aria-pressed', String(capturing));
      btn.setAttribute(
        'aria-label',
        capturing ? t('uiFront.settings.pressKeyAria', { label }, `${label}: press a key`) : `${label}: ${keyLabel}`
      );
    }
  }

  _renderHelpHotkeys(): void {
    return renderHelpHotkeys.call(this);
  }

  openHelp(...args: Parameters<typeof openHelp>): void {
    return openHelp.call(this, ...args);
  }

  _syncHelpManualFactionCopy(fac: string): void {
    return syncHelpManualFactionCopy.call(this, fac);
  }

  _bindTechGraphControls(): void {
    return bindTechGraphControls.call(this);
  }

  _applyTechFilter(): void {
    return applyTechFilter.call(this);
  }

  setFactionIcons(iconMap: Record<string, string> | null | undefined): void {
    this._factionIcons = iconMap && typeof iconMap === 'object' ? iconMap : null;
  }

  openTechTree(...args: Parameters<typeof openTechTree>): void {
    return openTechTree.call(this, ...args);
  }

  _renderTechTree(sim: (SimulationLike & Record<string, any>) | null | undefined): void {
    return renderTechTree.call(this, sim);
  }

  openEndgame(...args: Parameters<typeof openEndgame>): void {
    return openEndgame.call(this, ...args);
  }

  enableEndgameReplay(defaultReplayTitle = ''): void {
    return enableEndgameReplay.call(this, defaultReplayTitle);
  }

  setEndgameDebrief(debrief: EndgameDebriefData | null | undefined): void {
    return setEndgameDebrief.call(this, debrief);
  }

  openSavesDialog(...args: Parameters<typeof openSavesDialog>): void {
    return openSavesDialog.call(this, ...args);
  }

  renderSavesAndReplays(...args: Parameters<typeof renderSavesAndReplays>): void {
    return renderSavesAndReplays.call(this, ...args);
  }

  async _copyTextToClipboard(text: string, statusEl: HTMLElement | null, successMsg: string): Promise<boolean> {
    const copied = await copyTextToClipboard(text);
    if (statusEl) {
      statusEl.textContent = copied
        ? successMsg
        : t('uiFront.publish.copyFallback', undefined, 'Ready — copy URL from field below.');
    }
    return copied;
  }

  _createRosterRowShell(
    doc: Document,
    slotIndex: number,
    primaryHex: string,
    isHumanOrMe: boolean
  ): { row: HTMLDivElement; bar: HTMLElement; num: HTMLSpanElement } {
    return createRosterRowShell(doc, slotIndex, primaryHex, isHumanOrMe);
  }

  _createFactionStepper(doc: Document, slotIndex: number, faction: string, onStep: (dir: -1 | 1) => void): HTMLElement {
    return createFactionStepper(doc, slotIndex, faction, onStep);
  }

  _createMonolithRoleStepper(doc: Document, slotIndex: number, curRole: SiegeRole, onStep: () => void): HTMLElement {
    return createMonolithRoleStepper(doc, slotIndex, curRole, onStep);
  }

  _createAllianceTeamStepper(
    doc: Document,
    slotIndex: number,
    curTeam: number,
    onStep: (dir: -1 | 1) => void
  ): HTMLElement {
    return createAllianceTeamStepper(doc, slotIndex, curTeam, onStep);
  }

  setPublishReplayState(
    scope: 'endgame' | 'saves',
    state: { busy?: boolean; status?: string; url?: string; error?: string; defaultTitle?: string }
  ): void {
    return setPublishReplayState.call(this, scope, state);
  }

  _markDialogOpened(dialog: HTMLDialogElement | null): void {
    if (!dialog) return;
    this._dialogOpenSeq.set(dialog, ++this._dialogSeq);
    this.onModalOpen?.();
  }

  _shouldIgnoreSuppressedClose(dialog: HTMLDialogElement | null): boolean {
    if (!dialog) return false;
    if (dialog.open) return true;
    if (dialog.dataset?.gateSuspended === 'true') {
      delete dialog.dataset.gateSuspended;
      dialog.returnValue = '';
      return true;
    }
    const sup = this._dialogSuppressSeq.get(dialog) ?? 0;
    const opened = this._dialogOpenSeq.get(dialog) ?? 0;
    if (sup > opened) {
      this._dialogSuppressSeq.delete(dialog);
      dialog.returnValue = '';
      return true;
    }
    return false;
  }

  resetPublishPanels(): void {
    return resetPublishPanels.call(this);
  }

  closeAll(): void {
    const endgameWasOpen = Boolean(this.endgameDialog?.open);
    for (const d of [
      this.skirmishDialog,
      this.helpDialog,
      this.techDialog,
      this.settingsDialog,
      this.savesDialog,
      this.endgameDialog,
      this.commandMenuDialog,
    ]) {
      if (d && d.open) {
        this._dialogSuppressSeq.set(d, ++this._dialogSeq);
        d.close('');
      }
    }
    if (endgameWasOpen) {
      this._endgameCommandDesk = undefined;
      this.onEndgameClose();
    }
    // Every match start comes through here. The stage also lowers on the lobby's close event, but
    // a match can start while the lobby is not open (under the boot splash, from a replay link or
    // the dev API), and the raised stage would then hide the battlefield.
    if (!this.skirmishDialog?.open) this.lobbyStage?.lower();
    if (!this.isAnyModalOpen()) {
      this.onModalClose();
    }
  }

  dispose(): void {
    disposeDom(this);
    for (const owner of [
      this.frontMenu?.campaignDesk,
      this.frontMenu,
      this.frontMapBrowser,
      this.frontMultiplayer,
      this.frontSetup,
      this.frontCommanders,
      this.frontRoom,
      this.lobbyStage,
    ])
      disposeDom(owner);
    this._mutatorHud?.dispose();
    for (const detach of this._techTooltipCleanups.splice(0)) detach();
    if (this._previewDebounceTimer) clearTimeout(this._previewDebounceTimer);
    if (this._openLobbiesTimer) clearInterval(this._openLobbiesTimer);
    this._capturingKeybindAction = null;
    this._onKeybindCaptureKeyDown = null;
  }
}
