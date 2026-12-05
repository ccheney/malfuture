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
  getTechTreeEraHeaders,
} from '../game/config.js';
import { getTeamColor } from '../assets/palette.js';
import { generateMap, BIOME } from '../game/mapGen.js';
import { MAP_SIZE } from '../engine/math.js';
import { EMBLEM_SVGS } from './hud.js';
import { ExpansionHud, EXPANSION_MUTATOR_DEFAULTS, type ExpansionMutators } from './expansionHud.js';
import { attachFallbackTooltip } from './popoverHelpers.js';
import { normalizeRoomCode } from '../net/p2p.js';
import { getAssetRoot } from '../engine/assetUrl.js';
import type { HdrStatus } from '../engine/renderer.js';
import type { BuildingDef, FactionId, PowerDef, ResearchDef, SimulationLike, UnitDef } from '../game/types.js';

export interface LobbyProceduralConfig {
  enabled: boolean;
  players: number;
  theme: string;
  resources: string;
  urbanDensity: string;
  waterLevel: string;
  seed: number;
  seedText: string;
}

export interface LobbySlotConfig {
  slotIndex: number;
  isHuman?: boolean;
  faction: string;
  difficulty?: string;
  aiDifficulty?: string;
  allianceTeam: number;
  colorIndex: number;
  isSelf?: boolean;
  connected?: boolean;
  ready?: boolean;
  kind?: string;
  type?: string;
  peerId?: string | null;
  callsign?: string;
  name?: string;
}

export interface LobbyState {
  category: string;
  mapId: string;
  procedural: LobbyProceduralConfig;
  startingCredits: number;
  mutators: ExpansionMutators;
  slots: LobbySlotConfig[];
}

export interface MultiplayerLobbyState {
  role: string;
  roomCode: string;
  localTeam: number;
  localPeerId: string | null;
  status: string;
  rttMs: number;
  peerCount: number;
  maxSlots?: number;
  isSpectatorHost?: boolean;
  hostName?: string;
  publicMode: boolean;
  publicListed: boolean;
  snapNegotiated: boolean;
  dataChannelOpenMs: number | null;
  connectionPhase: string;
  trackerConnectedCount?: number;
  trackerTotalCount?: number;
  slots: LobbySlotConfig[];
  lobbyConfig?: Partial<LobbyState>;
  playerCount?: number;
  callsign?: string;
  error?: string;
  [key: string]: unknown;
}

export interface DialogsSettingsState {
  masterVol?: number;
  sfxVol?: number;
  musicVol?: number;
  panSpeed?: number;
  sfxMute?: boolean;
  sfxMuted?: boolean;
  musicMute?: boolean;
  musicMuted?: boolean;
  edgeScroll?: boolean;
  showDebug?: boolean;
  simSpeed?: number;
  quality?: string;
  outlines?: boolean;
  shadows?: boolean;
  bloom?: boolean;
  rayTracing?: boolean;
  cursorLight?: boolean;
  hdr?: boolean;
  hdrEnabled?: boolean;
  liveSignage?: boolean;
  liveSignageEnabled?: boolean;
  perfGovernor?: boolean;
  perfGovernorEnabled?: boolean;
  wakeLock?: boolean;
  wakeLockEnabled?: boolean;
  nativeRts?: boolean;
  nativeRtsControls?: boolean;
  voiceCmd?: boolean;
  voiceCmdEnabled?: boolean;
  webmcp?: boolean;
  webmcpEnabled?: boolean;
  localAi?: boolean;
  localAiEnabled?: boolean;
  dayNight?: boolean;
  dayNightEnabled?: boolean;
  weather?: boolean;
  weatherEnabled?: boolean;
  [key: string]: unknown;
}

export interface AutosaveSummary {
  savedAt?: number | string;
  mapName?: string;
  mapId?: string;
  factionName?: string;
  elapsedSec?: number;
  duration?: number;
  buildings?: number;
  units?: number;
  [key: string]: unknown;
}

export interface SaveSlotSummary {
  id?: string;
  slotId: string;
  name?: string;
  occupied?: boolean;
  byteLength?: number;
  summary?: AutosaveSummary | null;
  label?: string;
  mapName?: string;
  faction?: string;
  savedAt?: number | string | null;
  elapsedSec?: number;
  [key: string]: unknown;
}

export interface StoredReplaySummary {
  id?: string;
  replayId: string;
  mapName?: string;
  savedAt?: number | string;
  durationSec?: number;
  totalTicks?: number;
  commandCount?: number;
  victory?: boolean;
  [key: string]: unknown;
}

export interface EndgameDebriefData {
  grade?: string;
  tacticalGrade?: string;
  headline?: string;
  turningPoint?: string;
  strengths?: string[];
  mistakes?: string[];
  improvements?: string[];
  signoff?: string;
  commanderSignoff?: string;
  source?: string;
  [key: string]: unknown;
}

export interface OpenLobbyEntry {
  roomCode?: string;
  code?: string;
  hostName?: string;
  mapId?: string;
  mapName?: string;
  playerCount?: number;
  players?: number;
  maxPlayers?: number;
  ageSec?: number;
  [key: string]: unknown;
}

export interface MultiplayerChatEntry {
  scope?: string;
  senderName?: string;
  callsign?: string;
  text?: string;
  originalText?: string;
  translatedText?: string;
  sourceLang?: string;
  isSystem?: boolean;
  isLocal?: boolean;
  [key: string]: unknown;
}

export interface DialogsControllerOptions {
  onDeploy?: (config: unknown) => void;
  onStartSkirmish?: (config: unknown) => void;
  onPauseChange?: (paused: boolean) => void;
  onReplay?: (config?: unknown) => void;
  onUiClick?: () => void;
  onFactionPreview?: (factionId: string) => void;
  onSettingsChange?: (patch: DialogsSettingsState) => void;
  onTestSfx?: () => void;
  onNextTrack?: () => void;
  onCycleSpeed?: () => void;
  onResetSettings?: () => void;
  onTechAction?: (kind: string, id: string) => void;
  onResumeAutosave?: () => void;
  onDiscardAutosave?: () => void;
  onSurrender?: () => void;
  /** The lobby dialog opened, as the pause menu or as the match setup. */
  onLobbyOpen?: (info: { isPauseMenu: boolean }) => void;
  onHostMultiplayer?: (callsign: string, lobbyCfg: unknown) => void;
  onJoinMultiplayer?: (code: string, callsign: string) => void;
  onQuickMatch?: (callsign: string, desiredPlayers: number, lobbyCfg: unknown) => void | Promise<void>;
  onRefreshOpenLobbies?: () => void;
  onTogglePublicLobby?: () => void;
  onToggleSpectatorHost?: () => void;
  onLeaveMultiplayer?: () => void;
  onMultiplayerLobbyConfigChange?: (config: unknown) => void;
  onMultiplayerHostSlotChange?: (slotIndex: number, patch: Partial<LobbySlotConfig>) => void;
  onMultiplayerMySlotChange?: (patch: Partial<LobbySlotConfig>) => void;
  onMultiplayerChat?: (text: string, scope?: string) => void;
  onMultiplayerLaunch?: (options?: unknown) => void;
  onManualCreateOffer?: (callsign?: string) => void;
  onManualAcceptOffer?: (offerText: string, callsign?: string) => void;
  onManualCompleteAnswer?: (answerText: string) => void;
  onDownloadLocalAi?: () => void;
  onInstallVoicePack?: () => void;
  onToggleFullscreen?: () => void;
  onOpenSaves?: () => void;
  onSaveSlot?: (slotId: string, customName?: string) => void;
  onLoadSlot?: (slotId: string) => void;
  onDeleteSlot?: (slotId: string) => void;
  onExportReplay?: () => void;
  onPublishReplay?: (source: 'current' | string, title: string, scope: 'endgame' | 'saves') => Promise<void> | void;
  onImportReplay?: (file: File) => void;
  onPlayStoredReplay?: (id: string) => void;
  onDeleteStoredReplay?: (id: string) => void;
  onReplaySpeedChange?: (speed: number) => void;
  onToggleChatTranslation?: (enabled: boolean) => void;
  onModalClose?: () => void;
  onEndgameClose?: () => void;
}

type GeneratedMapPreview = ReturnType<typeof generateMap>;
type TechEntityDef = (BuildingDef | UnitDef | ResearchDef | PowerDef) & Record<string, any>;
type TechGraphNode = {
  id: string;
  kind: string;
  col: number;
  row: number;
  unlocks?: string[];
  reqs?: string[];
  prereq: string[];
  prereqsMet: boolean;
  status: string;
  statusLabel: string;
  def: TechEntityDef;
  x: number;
  y: number;
};

/** Tech tree node layout (id, column, row, kind); unlock chips come from `getTechTreeUnlocks`. */
export const TECH_TREE_LAYOUT: ReadonlyArray<{ id: string; col: number; row: number; kind: string }> = [
  { id: 'yard', col: 0, row: 3.6, kind: 'building' },

  { id: 'power', col: 1, row: 1.4, kind: 'building' },
  { id: 'refinery', col: 1, row: 5.2, kind: 'building' },
  { id: 'wall', col: 1, row: 7.6, kind: 'building' },

  { id: 'droidbay', col: 2, row: 1.4, kind: 'building' },
  { id: 'silo', col: 2, row: 2.8, kind: 'building' },
  { id: 'alloysilo', col: 2, row: 3.9, kind: 'building' },
  { id: 'extractor', col: 2, row: 5.1, kind: 'building' },
  { id: 'factory', col: 2, row: 6.4, kind: 'building' },

  { id: 'turret', col: 3, row: 0.4, kind: 'building' },
  { id: 'upg_rad_shield', col: 3, row: 1.5, kind: 'research' },
  { id: 'radar', col: 3, row: 2.7, kind: 'building' },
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
  { id: 'tech', col: 4, row: 8.0, kind: 'building' },
  { id: 'launchpad', col: 4, row: 9.0, kind: 'building' },
  { id: 'upg_edict_overdrive', col: 4, row: 10.0, kind: 'research' },
  { id: 'upg_edict_silent_grid', col: 4, row: 11.0, kind: 'research' },

  { id: 'emp_shockwave', col: 5, row: 0.0, kind: 'power' },
  { id: 'upg_ai_telemetry', col: 5, row: 1.5, kind: 'research' },
  { id: 'helipad', col: 5, row: 2.7, kind: 'building' },
  { id: 'obelisk', col: 5, row: 3.8, kind: 'building' },
  { id: 'upg_voltaic_ammo', col: 5, row: 4.9, kind: 'research' },
  { id: 'upg_swarm_ai', col: 5, row: 6.0, kind: 'research' },
  { id: 'upg_power_grid', col: 5, row: 7.1, kind: 'research' },
  { id: 'superweapon', col: 5, row: 8.1, kind: 'building' },
  { id: 'upg_wall_t3', col: 5, row: 9.2, kind: 'research' },
  { id: 'upg_edict_scorched', col: 5, row: 10.3, kind: 'research' },

  { id: 'catalyst_strike', col: 6, row: 8.2, kind: 'power' },
];

export interface TechTreeUnlock {
  readonly id: string;
  readonly kind: 'unit' | 'building';
  /** True when the definition lists more than one prerequisite (rendered with a `+`). */
  readonly needsMore: boolean;
}

/**
 * Unlock chips for each tech tree node, read from the `prereq` of the unit and
 * building definitions. A definition that is not a node of its own is listed
 * under its last prerequisite, so each chip appears once and every chip's
 * definition names that node as a prerequisite.
 */
export function getTechTreeUnlocks(nodeIds: ReadonlySet<string>): Map<string, TechTreeUnlock[]> {
  const out = new Map<string, TechTreeUnlock[]>();
  const defs: Array<[string, 'unit' | 'building', readonly string[]]> = [
    ...Object.entries(UNITS).map(([id, def]): [string, 'unit', readonly string[]] => [id, 'unit', def.prereq || []]),
    ...Object.entries(BUILDINGS).map(([id, def]): [string, 'building', readonly string[]] => [
      id,
      'building',
      def.prereq || [],
    ]),
  ];
  for (const [id, kind, prereq] of defs) {
    if (nodeIds.has(id) || prereq.length === 0) continue;
    const anchor = prereq[prereq.length - 1];
    if (!nodeIds.has(anchor)) continue;
    let list = out.get(anchor);
    if (!list) {
      list = [];
      out.set(anchor, list);
    }
    list.push({ id, kind, needsMore: prereq.length > 1 });
  }
  return out;
}

const DEFAULT_SLOT_FACTIONS: string[] = ['ironbloom', 'glassbone', 'chitin', 'aurelia', 'rustborn', 'ironbloom'];

const FACTION_BRIEF_META: Record<
  string,
  { color: string; secondary: string; role: string; chips: Array<{ label: string; accent: string }> }
> = {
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

/**
 * Fills a lobby roster identity cell (swatch, slot number, title, sub-label) using text nodes only.
 * The title can carry a peer-supplied callsign, so it must never be parsed as markup.
 */
export function fillLobbySlotIdentity(
  idCell: HTMLElement,
  index: number,
  tc: { primaryHex: string; glowHex: string; name: string },
  titleText: string,
  subText: string
): void {
  const doc = idCell.ownerDocument || document;
  const swatch = doc.createElement('span');
  swatch.className = 'lobby-slot-swatch';
  swatch.style.setProperty('--slot-color', tc.primaryHex);
  swatch.style.setProperty('--slot-glow', tc.glowHex);
  swatch.title = tc.name;
  const num = doc.createElement('span');
  num.textContent = String(index + 1);
  swatch.appendChild(num);
  const labels = doc.createElement('div');
  labels.className = 'lobby-slot-labels';
  const title = doc.createElement('span');
  title.className = 'lobby-slot-title';
  title.textContent = String(titleText ?? '');
  const sub = doc.createElement('span');
  sub.className = 'lobby-slot-sub';
  sub.textContent = String(subText ?? '');
  labels.append(title, sub);
  idCell.replaceChildren(swatch, labels);
}

function parseSeedValue(raw: unknown): number {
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

function resolveFaction(rawFaction: unknown): string {
  const key = typeof rawFaction === 'string' ? rawFaction : '';
  if (key && FACTIONS[key as FactionId]) return key;
  const pool = FACTION_ORDER?.length ? FACTION_ORDER : ['ironbloom', 'glassbone', 'chitin'];
  return pool[Math.floor(Math.random() * pool.length)];
}

/**
 * The invite link for a room. It is built from the app root captured at boot, not from the current
 * address: after a share link the address bar reads `/r/<id>`, which opens the replay, not the room.
 */
export function buildRoomInviteUrl(roomCode: string, bootRoot: string | null, currentHref: string): string {
  const root = bootRoot || new URL('/', currentHref).href;
  const url = new URL(root);
  url.search = '';
  url.hash = '';
  url.searchParams.set('room', roomCode);
  return url.href;
}

export class DialogsController {
  onDeploy: (config: unknown) => void;
  onStartSkirmish: (config: unknown) => void;
  onPauseChange: (paused: boolean) => void;
  onReplay: (config?: unknown) => void;
  onUiClick: () => void;
  onSurrender: () => void;
  onLobbyOpen: (info: { isPauseMenu: boolean }) => void;
  _surrenderResetTimer: ReturnType<typeof setTimeout> | null;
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
  onModalClose: () => void;
  onEndgameClose: () => void;

  skirmishDialog: HTMLDialogElement | null;
  mainMenu: HTMLElement | null;
  skirmishForm: HTMLFormElement | null;
  btnResumeSkirmish: HTMLButtonElement | null;
  btnDeploySkirmish: HTMLButtonElement | null;
  btnLobbySettings: HTMLButtonElement | null;
  btnLobbySaves: HTMLButtonElement | null;
  btnLobbyHelp: HTMLButtonElement | null;
  btnLobbySurrender: HTMLButtonElement | null;

  lobbyModeToggle: HTMLElement | null;
  lobbyTheaterPanel: HTMLElement | null;
  lobbyOptionsPanel: HTMLElement | null;

  autosaveBanner: HTMLElement | null;
  autosaveBannerText: HTMLElement | null;
  btnResumeAutosave: HTMLButtonElement | null;
  btnDiscardAutosave: HTMLButtonElement | null;

  mpBar: HTMLElement | null;
  mpOfflineCard: HTMLElement | null;
  mpLiveBar: HTMLElement | null;
  mpCallsignInput: HTMLInputElement | null;
  mpCallsignLiveInput: HTMLInputElement | null;
  mpRoomInput: HTMLInputElement | null;
  mpQmSize: HTMLSelectElement | null;
  btnMpQuickMatch: HTMLButtonElement | null;
  btnMpHost: HTMLButtonElement | null;
  btnMpJoin: HTMLButtonElement | null;
  mpOpenLobbies: HTMLElement | null;
  mpOpenLobbiesCount: HTMLElement | null;
  mpOpenLobbiesList: HTMLElement | null;
  btnMpRefreshLobbies: HTMLButtonElement | null;
  btnMpPublicToggle: HTMLButtonElement | null;
  btnMpSpectatorHost: HTMLButtonElement | null;
  btnMpSdpToggle: HTMLButtonElement | null;
  btnMpSdpToggleLive: HTMLButtonElement | null;
  mpSdpDrawer: HTMLElement | null;
  mpRoomCodeBadge: HTMLElement | null;
  btnMpCopyCode: HTMLButtonElement | null;
  btnMpCopyLink: HTMLButtonElement | null;
  mpStatusPill: HTMLElement | null;
  mpSnapBadge: HTMLElement | null;
  btnMpLeave: HTMLButtonElement | null;
  btnMpManualOffer: HTMLButtonElement | null;
  mpManualOfferOut: HTMLTextAreaElement | null;
  mpManualOfferIn: HTMLTextAreaElement | null;
  btnMpManualAccept: HTMLButtonElement | null;
  mpManualAnswerOut: HTMLTextAreaElement | null;
  mpManualAnswerIn: HTMLTextAreaElement | null;
  btnMpManualComplete: HTMLButtonElement | null;
  mpChatPanel: HTMLElement | null;
  mpChatLog: HTMLElement | null;
  mpChatInput: HTMLInputElement | null;
  btnMpChatSend: HTMLButtonElement | null;
  btnMpChatTranslate: HTMLButtonElement | null;
  _chatShowTranslated: boolean;
  mpOfflineHint: HTMLElement | null;
  mpGuestWaitLabel: HTMLElement | null;
  btnMpReady: HTMLButtonElement | null;
  btnMpLaunch: HTMLButtonElement | null;

  lobbySummaryPill: HTMLElement | null;
  lobbyLeftTabs: HTMLElement | null;
  lobbySetupPane: HTMLElement | null;
  lobbyMutatorsPane: HTMLElement | null;
  lobbyMapTabs: HTMLElement | null;
  lobbyPrebuiltPanel: HTMLElement | null;
  lobbyProceduralPanel: HTMLElement | null;
  lobbyMapCards: HTMLElement | null;
  lobbyPreviewCanvas: HTMLCanvasElement | null;
  lobbyPreviewBadge: HTMLElement | null;
  lobbyPreviewName: HTMLElement | null;
  lobbyPreviewTag: HTMLElement | null;
  lobbyPreviewDesc: HTMLElement | null;
  lobbyPreviewSpecs: HTMLElement | null;
  lobbySpawnLegend: HTMLElement | null;

  procPlayersGroup: HTMLElement | null;
  procTheme: HTMLSelectElement | null;
  procResources: HTMLSelectElement | null;
  procUrban: HTMLSelectElement | null;
  procWater: HTMLSelectElement | null;
  procSeed: HTMLInputElement | null;
  btnProcRandomize: HTMLButtonElement | null;

  lobbyRosterCount: HTMLElement | null;
  lobbyTeamPresets: HTMLElement | null;
  lobbyRosterList: HTMLElement | null;
  lobbyFactionBrief: HTMLElement | null;
  lobbyCreditsGroup: HTMLElement | null;

  helpDialog: HTMLDialogElement | null;
  techDialog: HTMLDialogElement | null;
  techTreeViewport: HTMLElement | null;
  techTreeContainer: HTMLElement | null;
  techInspector: HTMLElement | null;
  techNodeTooltip: HTMLElement | null;
  techFilterBar: HTMLElement | null;
  _techFilter: string;
  _techSelectedId: string;
  _techTooltipCleanups: Array<() => void>;
  _factionIcons: Record<string, string> | null;
  settingsDialog: HTMLDialogElement | null;

  setMasterVol: HTMLInputElement | null;
  valMasterVol: HTMLElement | null;
  setSfxVol: HTMLInputElement | null;
  valSfxVol: HTMLElement | null;
  setMusicVol: HTMLInputElement | null;
  valMusicVol: HTMLElement | null;
  setPanSpeed: HTMLInputElement | null;
  valPanSpeed: HTMLElement | null;
  setSfxMute: HTMLInputElement | null;
  setMusicMute: HTMLInputElement | null;
  setEdgeScroll: HTMLInputElement | null;
  setShowDebug: HTMLInputElement | null;
  setSimSpeed: HTMLButtonElement | null;
  setQualityGroup: HTMLElement | null;
  setOutlines: HTMLInputElement | null;
  setShadows: HTMLInputElement | null;
  setBloom: HTMLInputElement | null;
  setRayTracing: HTMLInputElement | null;
  setCursorLight: HTMLInputElement | null;
  setHdr: HTMLInputElement | null;
  setHdrStatusEl: HTMLElement | null;
  setLiveSignage: HTMLInputElement | null;
  setPerfGovernor: HTMLInputElement | null;
  setWakeLock: HTMLInputElement | null;
  setWakeLockNote: HTMLElement | null;
  setNativeRts: HTMLInputElement | null;
  btnFullscreenRts: HTMLButtonElement | null;
  nativeRtsStatus: HTMLElement | null;
  setVoiceCmd: HTMLInputElement | null;
  btnInstallVoicePack: HTMLButtonElement | null;
  voicePackStatus: HTMLElement | null;
  setWebmcp: HTMLInputElement | null;
  setLocalAi: HTMLInputElement | null;
  btnDownloadLocalAi: HTMLButtonElement | null;
  localAiStatus: HTMLElement | null;
  setDayNight: HTMLInputElement | null;
  setWeather: HTMLInputElement | null;

  menuMasterVol: HTMLInputElement | null;
  menuValMasterVol: HTMLElement | null;
  menuSfxVol: HTMLInputElement | null;
  menuValSfxVol: HTMLElement | null;
  menuMusicVol: HTMLInputElement | null;
  menuValMusicVol: HTMLElement | null;
  menuQualityGroup: HTMLElement | null;
  menuOutlines: HTMLInputElement | null;
  menuShadows: HTMLInputElement | null;
  menuBloom: HTMLInputElement | null;

  btnTestSfx: HTMLButtonElement | null;
  btnSettingsNextTrack: HTMLButtonElement | null;
  btnSettingsReset: HTMLButtonElement | null;

  endgameDialog: HTMLDialogElement | null;
  endgameKicker: HTMLElement | null;
  endgameTitle: HTMLElement | null;
  endgameSubtitle: HTMLElement | null;
  endgameStats: HTMLElement | null;
  endgameDebrief: HTMLElement | null;
  endgameDebriefGrade: HTMLElement | null;
  endgameDebriefHeadline: HTMLElement | null;
  endgameDebriefTurning: HTMLElement | null;
  endgameDebriefLists: HTMLElement | null;
  endgameDebriefSignoff: HTMLElement | null;
  btnEndgameExportReplay: HTMLButtonElement | null;
  btnEndgamePublishReplay: HTMLButtonElement | null;
  endgamePublishPanel: HTMLElement | null;
  endgamePublishTitle: HTMLInputElement | null;
  btnEndgamePublishConfirm: HTMLButtonElement | null;
  endgamePublishStatus: HTMLElement | null;
  endgamePublishResult: HTMLElement | null;
  endgamePublishUrl: HTMLInputElement | null;
  btnEndgameCopyUrl: HTMLButtonElement | null;
  endgamePublishOpen: HTMLAnchorElement | null;

  savesDialog: HTMLDialogElement | null;
  savesBackendKicker: HTMLElement | null;
  saveSlotNameInput: HTMLInputElement | null;
  saveSlotsList: HTMLElement | null;
  btnReplayExport: HTMLButtonElement | null;
  btnReplayPublishCurrent: HTMLButtonElement | null;
  savesPublishPanel: HTMLElement | null;
  savesPublishTitle: HTMLInputElement | null;
  btnSavesPublishConfirm: HTMLButtonElement | null;
  savesPublishStatus: HTMLElement | null;
  savesPublishResult: HTMLElement | null;
  savesPublishUrl: HTMLInputElement | null;
  btnSavesCopyUrl: HTMLButtonElement | null;
  savesPublishOpen: HTMLAnchorElement | null;
  _savesPublishTargetSource: string = 'current';
  btnReplayImport: HTMLButtonElement | null;
  replayFileInput: HTMLInputElement | null;
  savesReplayDropHint: HTMLElement | null;
  savesReplaySpeedGroup: HTMLElement | null;
  savesReplayStatus: HTMLElement | null;
  replayArchiveList: HTMLElement | null;

  hasActiveMatch: boolean;
  _wasPausedBeforeModal: boolean;
  _lastSettings: DialogsSettingsState;
  _previewCacheKey: string | null;
  _previewMap: GeneratedMapPreview | null;
  _previewOffscreen: HTMLCanvasElement | null;
  _previewDebounceTimer: ReturnType<typeof setTimeout> | null;
  _autosaveSummary: AutosaveSummary | null;
  _autosaveNotice: string | null;
  _lobbyMode: string;
  _openLobbiesTimer: ReturnType<typeof setInterval> | null;
  mpState: MultiplayerLobbyState;
  lobbyState: LobbyState;
  lobbyMutatorsHost: HTMLElement | null;
  _mutatorHud: ExpansionHud;
  skirmishConfig?: { playerFaction?: string };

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
    onModalClose,
    onEndgameClose,
  }: DialogsControllerOptions = {}) {
    const deployHandler = onStartSkirmish || onDeploy || (() => {});
    this.onDeploy = deployHandler;
    this.onStartSkirmish = deployHandler;
    this.onPauseChange = onPauseChange || (() => {});
    this.onReplay = onReplay || (() => {});
    this.onUiClick = onUiClick || (() => {});
    this.onSurrender = onSurrender || (() => {});
    this.onLobbyOpen = onLobbyOpen || (() => {});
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
    this.onModalClose = onModalClose || (() => {});
    this.onEndgameClose = onEndgameClose || (() => {});

    // Skirmish & Custom Match Lobby refs
    this.skirmishDialog = document.getElementById('skirmish-dialog') as HTMLDialogElement | null;
    this.mainMenu = document.getElementById('main-menu');
    this.skirmishForm = document.getElementById('skirmish-form') as HTMLFormElement | null;
    this.btnResumeSkirmish = document.getElementById('btn-resume-skirmish') as HTMLButtonElement | null;
    this.btnDeploySkirmish = document.getElementById('btn-deploy-skirmish') as HTMLButtonElement | null;
    this.btnLobbySettings = document.getElementById('btn-lobby-settings') as HTMLButtonElement | null;
    this.btnLobbySaves = document.getElementById('btn-lobby-saves') as HTMLButtonElement | null;
    this.btnLobbyHelp = document.getElementById('btn-lobby-help') as HTMLButtonElement | null;
    this.btnLobbySurrender = document.getElementById('btn-lobby-surrender') as HTMLButtonElement | null;

    this.lobbyModeToggle = document.getElementById('lobby-mode-toggle');
    this.lobbyTheaterPanel = document.querySelector<HTMLElement>('.lobby-theater-panel');
    this.lobbyOptionsPanel = document.querySelector<HTMLElement>('.lobby-options-panel');

    this.autosaveBanner = document.getElementById('autosave-banner');
    this.autosaveBannerText = document.getElementById('autosave-banner-text');
    this.btnResumeAutosave = document.getElementById('btn-resume-autosave') as HTMLButtonElement | null;
    this.btnDiscardAutosave = document.getElementById('btn-discard-autosave') as HTMLButtonElement | null;

    // Multiplayer (P2P) refs
    this.mpBar = document.getElementById('mp-bar');
    this.mpOfflineCard = document.getElementById('mp-offline-card');
    this.mpLiveBar = document.getElementById('mp-live-bar');
    this.mpCallsignInput = document.getElementById('mp-callsign') as HTMLInputElement | null;
    this.mpCallsignLiveInput = document.getElementById('mp-callsign-live') as HTMLInputElement | null;
    this.mpRoomInput = document.getElementById('mp-room-input') as HTMLInputElement | null;
    this.mpQmSize = document.getElementById('mp-qm-size') as HTMLSelectElement | null;
    this.btnMpQuickMatch = document.getElementById('btn-mp-quickmatch') as HTMLButtonElement | null;
    this.btnMpHost = document.getElementById('btn-mp-host') as HTMLButtonElement | null;
    this.btnMpJoin = document.getElementById('btn-mp-join') as HTMLButtonElement | null;
    this.mpOpenLobbies = document.getElementById('mp-open-lobbies');
    this.mpOpenLobbiesCount = document.getElementById('mp-open-lobbies-count');
    this.mpOpenLobbiesList = document.getElementById('mp-open-lobbies-list');
    this.btnMpRefreshLobbies = document.getElementById('btn-mp-refresh-lobbies') as HTMLButtonElement | null;
    this.btnMpPublicToggle = document.getElementById('btn-mp-public-toggle') as HTMLButtonElement | null;
    this.btnMpSpectatorHost = document.getElementById('btn-mp-spectator-host') as HTMLButtonElement | null;
    this.btnMpSdpToggle = document.getElementById('btn-mp-sdp-toggle') as HTMLButtonElement | null;
    this.btnMpSdpToggleLive = document.getElementById('btn-mp-sdp-toggle-live') as HTMLButtonElement | null;
    this.mpSdpDrawer = document.getElementById('mp-sdp-drawer');
    this.mpRoomCodeBadge = document.getElementById('mp-room-code-badge');
    this.btnMpCopyCode = document.getElementById('btn-mp-copy-code') as HTMLButtonElement | null;
    this.btnMpCopyLink = document.getElementById('btn-mp-copy-link') as HTMLButtonElement | null;
    this.mpStatusPill = document.getElementById('mp-status-pill');
    this.mpSnapBadge = document.getElementById('mp-snap-badge');
    this.btnMpLeave = document.getElementById('btn-mp-leave') as HTMLButtonElement | null;
    this.btnMpManualOffer = document.getElementById('btn-mp-manual-offer') as HTMLButtonElement | null;
    this.mpManualOfferOut = document.getElementById('mp-manual-offer-out') as HTMLTextAreaElement | null;
    this.mpManualOfferIn = document.getElementById('mp-manual-offer-in') as HTMLTextAreaElement | null;
    this.btnMpManualAccept = document.getElementById('btn-mp-manual-accept') as HTMLButtonElement | null;
    this.mpManualAnswerOut = document.getElementById('mp-manual-answer-out') as HTMLTextAreaElement | null;
    this.mpManualAnswerIn = document.getElementById('mp-manual-answer-in') as HTMLTextAreaElement | null;
    this.btnMpManualComplete = document.getElementById('btn-mp-manual-complete') as HTMLButtonElement | null;
    this.mpChatPanel = document.getElementById('mp-chat-panel');
    this.mpChatLog = document.getElementById('mp-chat-log');
    this.mpChatInput = document.getElementById('mp-chat-input') as HTMLInputElement | null;
    this.btnMpChatSend = document.getElementById('btn-mp-chat-send') as HTMLButtonElement | null;
    this.btnMpChatTranslate = document.getElementById('btn-mp-chat-translate') as HTMLButtonElement | null;
    this._chatShowTranslated = true;
    this.mpOfflineHint = document.getElementById('mp-offline-hint');
    this.mpGuestWaitLabel = document.getElementById('mp-guest-wait-label');
    this.btnMpReady = document.getElementById('btn-mp-ready') as HTMLButtonElement | null;
    this.btnMpLaunch = document.getElementById('btn-mp-launch') as HTMLButtonElement | null;

    this.lobbySummaryPill = document.getElementById('lobby-summary-pill');
    this.lobbyLeftTabs = document.getElementById('lobby-left-tabs');
    this.lobbySetupPane = document.getElementById('lobby-setup-pane');
    this.lobbyMutatorsPane = document.getElementById('lobby-mutators-pane');
    this.lobbyMapTabs = document.getElementById('lobby-map-tabs');
    this.lobbyPrebuiltPanel = document.getElementById('lobby-prebuilt-panel');
    this.lobbyProceduralPanel = document.getElementById('lobby-procedural-panel');
    this.lobbyMapCards = document.getElementById('lobby-map-cards');
    this.lobbyPreviewCanvas = document.getElementById('lobby-map-preview') as HTMLCanvasElement | null;
    this.lobbyPreviewBadge = document.getElementById('lobby-preview-badge');
    this.lobbyPreviewName = document.getElementById('lobby-preview-name');
    this.lobbyPreviewTag = document.getElementById('lobby-preview-tag');
    this.lobbyPreviewDesc = document.getElementById('lobby-preview-desc');
    this.lobbyPreviewSpecs = document.getElementById('lobby-preview-specs');
    this.lobbySpawnLegend = document.getElementById('lobby-spawn-legend');

    this.procPlayersGroup = document.getElementById('proc-players-group');
    this.procTheme = document.getElementById('proc-theme') as HTMLSelectElement | null;
    this.procResources = document.getElementById('proc-resources') as HTMLSelectElement | null;
    this.procUrban = document.getElementById('proc-urban') as HTMLSelectElement | null;
    this.procWater = document.getElementById('proc-water') as HTMLSelectElement | null;
    this.procSeed = document.getElementById('proc-seed') as HTMLInputElement | null;
    this.btnProcRandomize = document.getElementById('btn-proc-randomize') as HTMLButtonElement | null;

    this.lobbyRosterCount = document.getElementById('lobby-roster-count');
    this.lobbyTeamPresets = document.getElementById('lobby-team-presets');
    this.lobbyRosterList = document.getElementById('lobby-roster-list');
    this.lobbyFactionBrief = document.getElementById('lobby-faction-brief');
    this.lobbyCreditsGroup = document.getElementById('lobby-credits-group');

    // Other Modals
    this.helpDialog = document.getElementById('help-dialog') as HTMLDialogElement | null;
    this.techDialog = document.getElementById('tech-dialog') as HTMLDialogElement | null;
    this.techTreeViewport = document.getElementById('tech-tree-viewport');
    this.techTreeContainer = document.getElementById('tech-tree-container');
    this.techInspector = document.getElementById('tech-inspector');
    this.techNodeTooltip = document.getElementById('tech-node-tooltip');
    this.techFilterBar = document.getElementById('tech-filter-bar');
    this._techFilter = 'all';
    this._techSelectedId = 'yard';
    this._techTooltipCleanups = [];
    this._factionIcons = null;
    this.settingsDialog = document.getElementById('settings-dialog') as HTMLDialogElement | null;

    this.setMasterVol = document.getElementById('set-master-vol') as HTMLInputElement | null;
    this.valMasterVol = document.getElementById('val-master-vol');
    this.setSfxVol = document.getElementById('set-sfx-vol') as HTMLInputElement | null;
    this.valSfxVol = document.getElementById('val-sfx-vol');
    this.setMusicVol = document.getElementById('set-music-vol') as HTMLInputElement | null;
    this.valMusicVol = document.getElementById('val-music-vol');
    this.setPanSpeed = document.getElementById('set-pan-speed') as HTMLInputElement | null;
    this.valPanSpeed = document.getElementById('val-pan-speed');
    this.setSfxMute = document.getElementById('set-sfx-mute') as HTMLInputElement | null;
    this.setMusicMute = document.getElementById('set-music-mute') as HTMLInputElement | null;
    this.setEdgeScroll = document.getElementById('set-edge-scroll') as HTMLInputElement | null;
    this.setShowDebug = document.getElementById('set-show-debug') as HTMLInputElement | null;
    this.setSimSpeed = document.getElementById('set-sim-speed') as HTMLButtonElement | null;
    this.setQualityGroup = document.getElementById('set-quality');
    this.setOutlines = document.getElementById('set-outlines') as HTMLInputElement | null;
    this.setShadows = document.getElementById('set-shadows') as HTMLInputElement | null;
    this.setBloom = document.getElementById('set-bloom') as HTMLInputElement | null;
    this.setRayTracing = document.getElementById('set-raytracing') as HTMLInputElement | null;
    this.setCursorLight = document.getElementById('set-cursor-light') as HTMLInputElement | null;
    this.setHdr = document.getElementById('set-hdr') as HTMLInputElement | null;
    this.setHdrStatusEl = document.getElementById('set-hdr-status');
    this.setLiveSignage = document.getElementById('set-live-signage') as HTMLInputElement | null;
    this.setPerfGovernor = document.getElementById('set-perf-governor') as HTMLInputElement | null;
    this.setWakeLock = document.getElementById('set-wake-lock') as HTMLInputElement | null;
    this.setWakeLockNote = document.getElementById('set-wake-lock-note');
    this.setNativeRts = document.getElementById('set-native-rts') as HTMLInputElement | null;
    this.btnFullscreenRts = document.getElementById('btn-fullscreen-rts') as HTMLButtonElement | null;
    this.nativeRtsStatus = document.getElementById('native-rts-status');
    this.setVoiceCmd = document.getElementById('set-voice-cmd') as HTMLInputElement | null;
    this.btnInstallVoicePack = document.getElementById('btn-install-voice-pack') as HTMLButtonElement | null;
    this.voicePackStatus = document.getElementById('voice-pack-status');
    this.setWebmcp = document.getElementById('set-webmcp') as HTMLInputElement | null;
    this.setLocalAi = document.getElementById('set-local-ai') as HTMLInputElement | null;
    this.btnDownloadLocalAi = document.getElementById('btn-download-local-ai') as HTMLButtonElement | null;
    this.localAiStatus = document.getElementById('local-ai-status');
    this.setDayNight = document.getElementById('set-day-night') as HTMLInputElement | null;
    this.setWeather = document.getElementById('set-weather') as HTMLInputElement | null;

    // Mirrored Menu Screen Controls
    this.menuMasterVol = document.getElementById('menu-master-vol') as HTMLInputElement | null;
    this.menuValMasterVol = document.getElementById('menu-val-master-vol');
    this.menuSfxVol = document.getElementById('menu-sfx-vol') as HTMLInputElement | null;
    this.menuValSfxVol = document.getElementById('menu-val-sfx-vol');
    this.menuMusicVol = document.getElementById('menu-music-vol') as HTMLInputElement | null;
    this.menuValMusicVol = document.getElementById('menu-val-music-vol');
    this.menuQualityGroup = document.getElementById('menu-quality');
    this.menuOutlines = document.getElementById('menu-outlines') as HTMLInputElement | null;
    this.menuShadows = document.getElementById('menu-shadows') as HTMLInputElement | null;
    this.menuBloom = document.getElementById('menu-bloom') as HTMLInputElement | null;

    this.btnTestSfx = document.getElementById('btn-test-sfx') as HTMLButtonElement | null;
    this.btnSettingsNextTrack = document.getElementById('btn-settings-next-track') as HTMLButtonElement | null;
    this.btnSettingsReset = document.getElementById('btn-settings-reset') as HTMLButtonElement | null;

    this.endgameDialog = document.getElementById('endgame-dialog') as HTMLDialogElement | null;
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
    this.btnEndgameExportReplay = document.getElementById('btn-endgame-export-replay') as HTMLButtonElement | null;
    this.btnEndgamePublishReplay = document.getElementById('btn-endgame-publish-replay') as HTMLButtonElement | null;
    this.endgamePublishPanel = document.getElementById('endgame-publish-panel');
    this.endgamePublishTitle = document.getElementById('endgame-publish-title') as HTMLInputElement | null;
    this.btnEndgamePublishConfirm = document.getElementById('btn-endgame-publish-confirm') as HTMLButtonElement | null;
    this.endgamePublishStatus = document.getElementById('endgame-publish-status');
    this.endgamePublishResult = document.getElementById('endgame-publish-result');
    this.endgamePublishUrl = document.getElementById('endgame-publish-url') as HTMLInputElement | null;
    this.btnEndgameCopyUrl = document.getElementById('btn-endgame-copy-url') as HTMLButtonElement | null;
    this.endgamePublishOpen = document.getElementById('endgame-publish-open') as HTMLAnchorElement | null;

    this.savesDialog = document.getElementById('saves-dialog') as HTMLDialogElement | null;
    this.savesBackendKicker = document.getElementById('saves-backend-kicker');
    this.saveSlotNameInput = document.getElementById('save-slot-name-input') as HTMLInputElement | null;
    this.saveSlotsList = document.getElementById('save-slots-list');
    this.btnReplayExport = document.getElementById('btn-replay-export') as HTMLButtonElement | null;
    this.btnReplayPublishCurrent = document.getElementById('btn-replay-publish-current') as HTMLButtonElement | null;
    this.savesPublishPanel = document.getElementById('saves-publish-panel');
    this.savesPublishTitle = document.getElementById('saves-publish-title') as HTMLInputElement | null;
    this.btnSavesPublishConfirm = document.getElementById('btn-saves-publish-confirm') as HTMLButtonElement | null;
    this.savesPublishStatus = document.getElementById('saves-publish-status');
    this.savesPublishResult = document.getElementById('saves-publish-result');
    this.savesPublishUrl = document.getElementById('saves-publish-url') as HTMLInputElement | null;
    this.btnSavesCopyUrl = document.getElementById('btn-saves-copy-url') as HTMLButtonElement | null;
    this.savesPublishOpen = document.getElementById('saves-publish-open') as HTMLAnchorElement | null;
    this.btnReplayImport = document.getElementById('btn-replay-import') as HTMLButtonElement | null;
    this.replayFileInput = document.getElementById('replay-file-input') as HTMLInputElement | null;
    this.savesReplayDropHint = document.getElementById('saves-replay-drop-hint');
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

  _getActivePlayerCount(): number {
    if (this.lobbyState.procedural.enabled || this.lobbyState.mapId === 'procedural') {
      return this.lobbyState.procedural.players || 2;
    }
    const meta = MAPS[this.lobbyState.mapId];
    return meta?.players > 0 ? meta.players : 2;
  }

  _getAllianceModeLabel(slots: LobbySlotConfig[]): string {
    const teamCounts = new Map<number, number>();
    for (const s of slots) {
      teamCounts.set(s.allianceTeam, (teamCounts.get(s.allianceTeam) || 0) + 1);
    }
    const counts = [...teamCounts.values()].sort((a, b) => b - a);
    if (counts.length <= 1) return 'CO-OP';
    if (counts.length === slots.length) return slots.length === 2 ? '1v1' : `${slots.length}P FFA`;
    return counts.join('v');
  }

  _bindEvents(): void {
    const skirmishDialog = this.skirmishDialog;
    if (skirmishDialog) {
      skirmishDialog.addEventListener('close', () => {
        this._stopOpenLobbiesPolling();
        const rv = skirmishDialog.returnValue;
        skirmishDialog.returnValue = '';
        if (rv === 'deploy') {
          this.hasActiveMatch = true;
          this.onUiClick();
          const cfg = this.getSkirmishOptions();
          this.onDeploy(cfg);
        } else {
          this.onPauseChange(this._wasPausedBeforeModal);
        }
        if (!this.isAnyModalOpen()) {
          this.onModalClose();
        }
      });
    }

    const helpDialog = this.helpDialog;
    if (helpDialog) {
      helpDialog.addEventListener('close', () => {
        helpDialog.returnValue = '';
        this.onUiClick();
        if (!this.isAnyModalOpen()) {
          this.onPauseChange(this._wasPausedBeforeModal);
          this.onModalClose();
        }
      });
    }

    const techDialog = this.techDialog;
    if (techDialog) {
      techDialog.addEventListener('close', () => {
        techDialog.returnValue = '';
        this.onUiClick();
        if (!this.isAnyModalOpen()) {
          this.onPauseChange(this._wasPausedBeforeModal);
          this.onModalClose();
        }
      });
    }

    const settingsDialog = this.settingsDialog;
    if (settingsDialog) {
      settingsDialog.addEventListener('close', () => {
        settingsDialog.returnValue = '';
        this.onUiClick();
        if (!this.isAnyModalOpen()) {
          this.onPauseChange(this._wasPausedBeforeModal);
          this.onModalClose();
        }
      });
    }

    const bindSlider = (el: HTMLInputElement | null, outEl: HTMLElement | null, key: string): void => {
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

    const bindSwitch = (el: HTMLInputElement | null, key: string): void => {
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
    bindSwitch(this.setCursorLight, 'cursorLight');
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

    const bindQualityGroup = (group: HTMLElement | null): void => {
      if (!group) return;
      for (const btn of group.querySelectorAll<HTMLElement>('.quality-btn')) {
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
    this.btnInstallVoicePack?.addEventListener('click', () => {
      this.onUiClick();
      this.onInstallVoicePack();
    });
    this.btnFullscreenRts?.addEventListener('click', () => {
      this.onUiClick();
      this.onToggleFullscreen();
    });
    this.btnEndgameExportReplay?.addEventListener('click', () => {
      this.onUiClick();
      this.onExportReplay();
    });
    this.btnEndgamePublishReplay?.addEventListener('click', () => {
      this.onUiClick();
      if (this.endgamePublishPanel) {
        this.endgamePublishPanel.hidden = false;
        this.endgamePublishTitle?.focus();
      }
      if (this.endgamePublishResult) this.endgamePublishResult.hidden = true;
      if (this.endgamePublishStatus) {
        this.endgamePublishStatus.textContent = 'Edit match title and click Upload & Copy Link.';
      }
    });
    this.btnEndgamePublishConfirm?.addEventListener('click', () => {
      this.onUiClick();
      const title = (this.endgamePublishTitle?.value || '').trim();
      void this.onPublishReplay('current', title, 'endgame');
    });
    this.btnEndgameCopyUrl?.addEventListener('click', () => {
      this.onUiClick();
      const url = this.endgamePublishUrl?.value || '';
      if (url) void this._copyTextToClipboard(url, this.endgamePublishStatus, 'Link copied to clipboard!');
    });

    const savesDialog = this.savesDialog;
    if (savesDialog) {
      savesDialog.addEventListener('close', () => {
        savesDialog.returnValue = '';
        if (this.savesReplayDropHint) {
          this.savesReplayDropHint.textContent = 'Drag & drop a .malfreplay file onto this window to import & play.';
          this.savesReplayDropHint.style.color = '#8fa3bc';
        }
        this.onUiClick();
        if (!this.isAnyModalOpen()) {
          this.onPauseChange(this._wasPausedBeforeModal);
          this.onModalClose();
        }
      });

      let dragDepth = 0;
      const resetDropVisual = (): void => {
        dragDepth = 0;
        if (this.savesReplayDropHint) {
          this.savesReplayDropHint.textContent = 'Drag & drop a .malfreplay file onto this window to import & play.';
          this.savesReplayDropHint.style.color = '#8fa3bc';
        }
      };
      savesDialog.addEventListener('dragenter', (e: DragEvent) => {
        if (!e.dataTransfer?.types?.includes('Files')) return;
        e.preventDefault();
        dragDepth++;
        if (this.savesReplayDropHint) {
          this.savesReplayDropHint.textContent = 'Release .malfreplay file to import & start playback!';
          this.savesReplayDropHint.style.color = '#2cf6ff';
        }
      });
      savesDialog.addEventListener('dragover', (e: DragEvent) => {
        if (!e.dataTransfer?.types?.includes('Files')) return;
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
      });
      savesDialog.addEventListener('dragleave', () => {
        dragDepth = Math.max(0, dragDepth - 1);
        if (dragDepth === 0) resetDropVisual();
      });
      savesDialog.addEventListener('drop', (e: DragEvent) => {
        const file = e.dataTransfer?.files?.[0] || null;
        if (!file) {
          resetDropVisual();
          return;
        }
        e.preventDefault();
        resetDropVisual();
        this.onUiClick();
        this.onImportReplay(file);
      });
    }
    this.btnReplayExport?.addEventListener('click', () => {
      this.onUiClick();
      this.onExportReplay();
    });
    this.btnReplayPublishCurrent?.addEventListener('click', () => {
      this.onUiClick();
      this._savesPublishTargetSource = 'current';
      if (this.savesPublishPanel) this.savesPublishPanel.hidden = false;
      if (this.savesPublishResult) this.savesPublishResult.hidden = true;
      if (this.savesPublishStatus) this.savesPublishStatus.textContent = 'Edit title and click Upload & Copy.';
      this.savesPublishTitle?.focus();
    });
    this.btnSavesPublishConfirm?.addEventListener('click', () => {
      this.onUiClick();
      const title = (this.savesPublishTitle?.value || '').trim();
      void this.onPublishReplay(this._savesPublishTargetSource || 'current', title, 'saves');
    });
    this.btnSavesCopyUrl?.addEventListener('click', () => {
      this.onUiClick();
      const url = this.savesPublishUrl?.value || '';
      if (url) void this._copyTextToClipboard(url, this.savesPublishStatus, 'Link copied to clipboard!');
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
      this.savesReplaySpeedGroup.addEventListener('click', (e: MouseEvent) => {
        const btn = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-replay-speed]');
        if (!btn) return;
        const speed = Number(btn.dataset.replaySpeed) || 1;
        this.onUiClick();
        this.onReplaySpeedChange(speed);
      });
    }

    const endgameDialog = this.endgameDialog;
    if (endgameDialog) {
      endgameDialog.addEventListener('close', () => {
        const rv = endgameDialog.returnValue;
        endgameDialog.returnValue = '';
        this.onEndgameClose();
        this.onUiClick();
        if (rv === 'replay') {
          this.onReplay(this.getSkirmishOptions());
        } else if (rv === 'setup') {
          this.openSkirmish({ isPauseMenu: false });
        } else if (!this.isAnyModalOpen()) {
          this.onModalClose();
        }
      });
    }
  }

  _bindLobbyEvents(): void {
    // Left column tabs: Commanders & Rules vs Tactical Mutators
    const lobbyLeftTabs = this.lobbyLeftTabs;
    if (lobbyLeftTabs) {
      const getLeftTabs = (): HTMLElement[] => [...lobbyLeftTabs.querySelectorAll<HTMLElement>('[role="tab"]')];
      lobbyLeftTabs.addEventListener('click', (e: MouseEvent) => {
        const tab = (e.target as HTMLElement | null)?.closest<HTMLElement>('[role="tab"]');
        if (!tab) return;
        this._selectLeftTab(tab.dataset.leftTab || 'setup');
        this.onUiClick();
      });
      lobbyLeftTabs.addEventListener('keydown', (e: KeyboardEvent) => {
        const tabs = getLeftTabs();
        const idx = tabs.indexOf(document.activeElement as HTMLElement);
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
    const lobbyMapTabs = this.lobbyMapTabs;
    if (lobbyMapTabs) {
      const getTabs = (): HTMLElement[] => [...lobbyMapTabs.querySelectorAll<HTMLElement>('[role="tab"]')];
      lobbyMapTabs.addEventListener('click', (e: MouseEvent) => {
        const tab = (e.target as HTMLElement | null)?.closest<HTMLElement>('[role="tab"]');
        if (!tab) return;
        this._selectMapCategory(tab.dataset.category || '2');
        this.onUiClick();
      });
      lobbyMapTabs.addEventListener('keydown', (e: KeyboardEvent) => {
        const tabs = getTabs();
        const idx = tabs.indexOf(document.activeElement as HTMLElement);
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
      this.procPlayersGroup.addEventListener('click', (e: MouseEvent) => {
        const btn = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-players]');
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
    const onProcSelect = (
      el: HTMLSelectElement | null,
      key: 'theme' | 'resources' | 'urbanDensity' | 'waterLevel'
    ): void => {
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

    const procSeed = this.procSeed;
    if (procSeed) {
      procSeed.addEventListener('input', () => {
        this.lobbyState.procedural.seedText = procSeed.value;
        this.lobbyState.procedural.seed = parseSeedValue(procSeed.value);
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
      this.lobbyCreditsGroup.addEventListener('click', (e: MouseEvent) => {
        const btn = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-credits]');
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
      this.lobbyTeamPresets.addEventListener('click', (e: MouseEvent) => {
        const btn = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-preset]');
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
        if (this._surrenderResetTimer !== null) clearTimeout(this._surrenderResetTimer);
        this.btnLobbySurrender.classList.remove('confirming');
        this.btnLobbySurrender.textContent = 'SURRENDER';
        if (this.skirmishDialog?.open) this.skirmishDialog.close('cancel');
        this.onSurrender();
      } else {
        this.btnLobbySurrender.classList.add('confirming');
        this.btnLobbySurrender.textContent = 'CONFIRM SURRENDER?';
        if (this._surrenderResetTimer !== null) clearTimeout(this._surrenderResetTimer);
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
      this.lobbyModeToggle.addEventListener('click', (e: MouseEvent) => {
        const btn = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-mode]');
        if (!btn) return;
        this.setLobbyMode(btn.dataset.mode === 'multiplayer' ? 'multiplayer' : 'solo');
        this.onUiClick();
      });
    }

    // Multiplayer Host / Join / Leave / Copy / SDP / Chat / Launch / Ready / Live Callsign
    const saveCallsign = (name: string): void => {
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

    const getCallsign = (): string =>
      (this.mpCallsignInput?.value || this.mpCallsignLiveInput?.value || 'Commander').trim() || 'Commander';
    let liveCallsignTimer: ReturnType<typeof setTimeout> | null = null;
    const commitCallsign = (
      raw: string,
      { normalizeInput = false, sendLive = false }: { normalizeInput?: boolean; sendLive?: boolean } = {}
    ): string => {
      const clean = (raw || '').trim().slice(0, 18) || 'Commander';
      saveCallsign(clean);
      if (this.mpCallsignInput && this.mpCallsignInput !== document.activeElement) {
        this.mpCallsignInput.value = clean;
      }
      if (this.mpCallsignLiveInput && (normalizeInput || this.mpCallsignLiveInput !== document.activeElement)) {
        this.mpCallsignLiveInput.value = clean;
      }
      if (sendLive && (this.mpState.role === 'host' || this.mpState.role === 'guest')) {
        const mySlot = this.mpState.localTeam >= 0 ? this.mpState.slots[this.mpState.localTeam] : null;
        const currentName = mySlot ? mySlot.name : this.mpState.hostName || '';
        if (!mySlot && this.mpState.role === 'host' && this.mpState.isSpectatorHost) {
          if (currentName !== clean) this.onMultiplayerMySlotChange({ name: clean });
        } else if (!mySlot || mySlot.name !== clean) {
          this.onMultiplayerMySlotChange({ name: clean });
        }
      }
      return clean;
    };

    const mpCallsignInput = this.mpCallsignInput;
    mpCallsignInput?.addEventListener('input', () => {
      const val = mpCallsignInput.value;
      const trimmed = val.trim().slice(0, 18);
      if (this.mpCallsignLiveInput && this.mpCallsignLiveInput !== document.activeElement) {
        this.mpCallsignLiveInput.value = val;
      }
      if (trimmed) saveCallsign(trimmed);
    });
    mpCallsignInput?.addEventListener('change', () => {
      const clean = commitCallsign(mpCallsignInput.value, { normalizeInput: true });
      mpCallsignInput.value = clean;
    });

    const mpCallsignLiveInput = this.mpCallsignLiveInput;
    mpCallsignLiveInput?.addEventListener('input', () => {
      const val = mpCallsignLiveInput.value;
      if (liveCallsignTimer !== null) clearTimeout(liveCallsignTimer);
      liveCallsignTimer = setTimeout(() => {
        if (val.trim()) commitCallsign(val, { normalizeInput: false, sendLive: true });
      }, 220);
    });
    mpCallsignLiveInput?.addEventListener('change', () => {
      if (liveCallsignTimer !== null) clearTimeout(liveCallsignTimer);
      commitCallsign(mpCallsignLiveInput.value, { normalizeInput: true, sendLive: true });
    });
    mpCallsignLiveInput?.addEventListener('keydown', (e: KeyboardEvent) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        if (liveCallsignTimer !== null) clearTimeout(liveCallsignTimer);
        commitCallsign(mpCallsignLiveInput.value, { normalizeInput: true, sendLive: true });
        mpCallsignLiveInput.blur();
      }
    });
    const copyTimers = new WeakMap<HTMLButtonElement, ReturnType<typeof setTimeout>>();
    const flashCopied = (btn: HTMLButtonElement | null, origText?: string | null): void => {
      if (!btn) return;
      const prev = origText || btn.textContent || '';
      btn.textContent = 'COPIED ✓';
      const existing = copyTimers.get(btn);
      if (existing !== undefined) clearTimeout(existing);
      copyTimers.set(
        btn,
        setTimeout(() => {
          btn.textContent = prev;
        }, 1200)
      );
    };
    const copyText = (text: string, btn: HTMLButtonElement | null, origText?: string | null): void => {
      if (!text) return;
      if (navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(text).catch(() => {});
      }
      flashCopied(btn, origText);
    };

    const btnMpQuickMatch = this.btnMpQuickMatch;
    btnMpQuickMatch?.addEventListener('click', async () => {
      if (btnMpQuickMatch.disabled) return;
      this.onUiClick();
      const desiredPlayers = Number(this.mpQmSize?.value) || 0;
      const lobbyCfg = this._buildQuickMatchLobbyConfig(desiredPlayers);
      const prevLabel = btnMpQuickMatch.textContent;
      btnMpQuickMatch.disabled = true;
      btnMpQuickMatch.textContent = 'Searching…';
      try {
        await this.onQuickMatch(getCallsign(), desiredPlayers, lobbyCfg);
      } finally {
        btnMpQuickMatch.disabled = false;
        btnMpQuickMatch.textContent = prevLabel;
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

    this.btnMpSpectatorHost?.addEventListener('click', () => {
      this.onUiClick();
      this.onToggleSpectatorHost();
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

    this.mpRoomInput?.addEventListener('keydown', (e: KeyboardEvent) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        this.btnMpJoin?.click();
      }
    });

    this.btnMpLeave?.addEventListener('click', () => {
      this.onUiClick();
      this.onLeaveMultiplayer();
    });

    const toggleSdp = (): void => {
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
      const url = buildRoomInviteUrl(this.mpState.roomCode, getAssetRoot(), window.location.href);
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

    const sendChat = (): void => {
      const text = (this.mpChatInput?.value || '').trim();
      if (!text || !this.mpChatInput) return;
      this.mpChatInput.value = '';
      this.onMultiplayerChat(text, 'all');
    };
    this.btnMpChatSend?.addEventListener('click', sendChat);
    const btnMpChatTranslate = this.btnMpChatTranslate;
    btnMpChatTranslate?.addEventListener('click', () => {
      this._chatShowTranslated = !this._chatShowTranslated;
      btnMpChatTranslate.textContent = this._chatShowTranslated ? 'Translated' : 'Original';
      btnMpChatTranslate.setAttribute('aria-pressed', String(this._chatShowTranslated));
      this._refreshChatLines();
      this.onToggleChatTranslation(this._chatShowTranslated);
      this.onUiClick();
    });
    this.mpChatInput?.addEventListener('keydown', (e: KeyboardEvent) => {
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

  _syncOpenLobbiesPolling(): void {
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

  _stopOpenLobbiesPolling(): void {
    if (this._openLobbiesTimer) {
      clearInterval(this._openLobbiesTimer);
      this._openLobbiesTimer = null;
    }
  }

  renderOpenLobbies(
    rooms: OpenLobbyEntry[] = [],
    {
      loading = false,
      error = null,
      unavailable = false,
    }: { loading?: boolean; error?: unknown; unavailable?: boolean } = {}
  ): void {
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

    const getCallsign = (): string =>
      (this.mpCallsignInput?.value || this.mpCallsignLiveInput?.value || 'Commander').trim() || 'Commander';
    for (const room of list) {
      const chip = document.createElement('div');
      chip.className = 'mp-lobby-chip';

      const hostEl = document.createElement('span');
      hostEl.className = 'mp-lobby-chip-host';
      hostEl.textContent = room.hostName || 'Commander';

      const mapEl = document.createElement('span');
      mapEl.className = 'mp-lobby-chip-map';
      mapEl.textContent = (room.mapId && MAPS[room.mapId]?.name) || room.mapName || 'Skirmish';

      const slotsEl = document.createElement('span');
      slotsEl.className = 'mp-lobby-chip-slots';
      slotsEl.textContent = `${room.players || 1}/${room.maxPlayers || 2}`;

      const joinBtn = document.createElement('button');
      joinBtn.type = 'button';
      joinBtn.className = 'comic-btn mp-lobby-chip-join';
      joinBtn.textContent = 'Join';
      joinBtn.addEventListener('click', () => {
        this.onUiClick();
        this.onJoinMultiplayer(String(room.code || room.roomCode || ''), getCallsign());
      });

      chip.append(hostEl, mapEl, slotsEl, joinBtn);
      this.mpOpenLobbiesList.appendChild(chip);
    }
  }

  _notifyMpHostConfig(): void {
    if (this._lobbyMode === 'multiplayer' && this.mpState.role === 'host') {
      this.onMultiplayerLobbyConfigChange(this._buildMpLobbyConfig());
    }
  }

  setLobbyMode(mode = 'solo'): void {
    this._lobbyMode = mode === 'multiplayer' ? 'multiplayer' : 'solo';
    this._renderMultiplayerChrome();
    this._renderRoster();
    this._renderSummaryPill();
    this._syncOpenLobbiesPolling();
  }

  openMultiplayerJoin(code = ''): void {
    this.setLobbyMode('multiplayer');
    const normalized = code ? normalizeRoomCode(code) || String(code).trim().toUpperCase() : '';
    if (this.mpRoomInput && normalized) {
      this.mpRoomInput.value = normalized;
    }
    this.openSkirmish({ isPauseMenu: false, currentlyPaused: true, settings: this._lastSettings });
    if (normalized) {
      this.btnMpJoin?.focus();
    } else {
      this.mpRoomInput?.focus();
    }
  }

  openSdpFallbackDrawer(_reason?: string): void {
    if (this.mpSdpDrawer) {
      this.mpSdpDrawer.hidden = false;
    }
    this.btnMpSdpToggle?.setAttribute('aria-expanded', 'true');
    this.btnMpSdpToggleLive?.setAttribute('aria-expanded', 'true');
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

  _renderChatLineContent(line: HTMLElement | null): void {
    if (!line || line.classList.contains('is-system')) return;
    const senderName = line.dataset.senderName || 'Commander';
    const orig = line.dataset.originalText || '';
    const trans = line.dataset.translatedText || '';
    const lang = line.dataset.sourceLang || '';
    const hasTrans = Boolean(trans && trans !== orig);
    const override = line.dataset.perMsgOverride || '';
    const showTrans = hasTrans && (override === 'translated' || (override !== 'original' && this._chatShowTranslated));
    line.replaceChildren();
    const sender = document.createElement('span');
    sender.className = 'mp-chat-sender';
    sender.textContent = `${senderName}:`;
    const body = document.createElement('span');
    body.textContent = showTrans ? trans : orig;
    line.append(sender, body);
    if (hasTrans) {
      const langLabel = lang ? lang.toUpperCase() : 'AUTO';
      const pill = document.createElement('button');
      pill.type = 'button';
      pill.className = 'comic-btn mp-mini-btn mp-chat-trans-pill';
      pill.style.cssText = 'margin-left:6px;height:18px;padding:0 6px;font-size:9.5px;vertical-align:baseline;';
      pill.textContent = showTrans
        ? `Translated from ${langLabel} · Show original`
        : `Original (${langLabel}) · Show translation`;
      pill.setAttribute('aria-pressed', String(showTrans));
      pill.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        line.dataset.perMsgOverride = showTrans ? 'original' : 'translated';
        this._renderChatLineContent(line);
      });
      line.appendChild(pill);
    }
  }

  _refreshChatLines(): void {
    if (!this.mpChatLog) return;
    for (const line of this.mpChatLog.children) {
      const el = line as HTMLElement;
      if (el.dataset) delete el.dataset.perMsgOverride;
      this._renderChatLineContent(el);
    }
  }

  appendMultiplayerChat(msg: MultiplayerChatEntry | null | undefined): HTMLDivElement | undefined {
    if (!this.mpChatLog || !msg) return undefined;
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

  updateMultiplayerChatTranslation(
    line: HTMLElement | null | undefined,
    { translated, sourceLang }: { translated?: string; sourceLang?: string } = {}
  ): void {
    if (!line || !translated) return;
    line.dataset.translatedText = String(translated);
    if (sourceLang) line.dataset.sourceLang = String(sourceLang);
    this._renderChatLineContent(line);
  }

  syncMultiplayerState(state: Partial<MultiplayerLobbyState> & Record<string, any> = {}): void {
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

  _renderMultiplayerChrome(): void {
    const isMp = this._lobbyMode === 'multiplayer';
    const role = this.mpState.role || 'offline';
    const isOnline = isMp && (role === 'host' || role === 'guest');
    const isHost = isMp && role === 'host';
    const isGuest = isMp && role === 'guest';

    // Mode tab toggle states
    if (this.lobbyModeToggle) {
      for (const btn of this.lobbyModeToggle.querySelectorAll<HTMLElement>('[data-mode]')) {
        const selected = btn.dataset.mode === this._lobbyMode;
        btn.setAttribute('aria-selected', String(selected));
        btn.tabIndex = selected ? 0 : -1;
      }
    }

    // Autosave banner only in solo mode so 1280x720 height stays crisp
    if (this.autosaveBanner) {
      this.autosaveBanner.hidden = isMp || (!this._autosaveSummary && !this._autosaveNotice);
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
    if (this.btnMpSpectatorHost) {
      this.btnMpSpectatorHost.hidden = !isHost;
      if (isHost) {
        const isSpecHost = Boolean(this.mpState.isSpectatorHost);
        this.btnMpSpectatorHost.classList.toggle('is-public', isSpecHost);
        this.btnMpSpectatorHost.setAttribute('aria-pressed', String(isSpecHost));
        this.btnMpSpectatorHost.textContent = isSpecHost ? 'HOST AS OBSERVER: ON' : 'HOST AS OBSERVER: OFF';
      }
    }

    if (isOnline) {
      const code = this.mpState.roomCode || 'MALF-XXXX';
      if (this.mpRoomCodeBadge) this.mpRoomCodeBadge.textContent = code;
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
      const peerCount = this.mpState.peerCount || 0;
      const phase = this.mpState.connectionPhase || '';
      const trackerTotal = this.mpState.trackerTotalCount ?? 0;
      const trackerConnected = this.mpState.trackerConnectedCount ?? 0;
      const trackerPart = trackerTotal > 0 ? ` · Trackers ${trackerConnected}/${trackerTotal}` : '';
      const pingPart = this.mpState.rttMs > 0 ? ` · ${this.mpState.rttMs}ms` : '';
      if (this.mpStatusPill) {
        if (isHost) {
          if (peerCount > 0 || phase === 'connected') {
            this.mpStatusPill.textContent = `Connected · ${humanCount}/${maxSlots}${pingPart}${trackerPart}`;
          } else if (phase === 'negotiating') {
            this.mpStatusPill.textContent = `Negotiating P2P · ${humanCount}/${maxSlots}${trackerPart}`;
          } else if (trackerTotal > 0 && trackerConnected === 0) {
            this.mpStatusPill.textContent = `Contacting Trackers · ${humanCount}/${maxSlots}${trackerPart}`;
          } else {
            this.mpStatusPill.textContent = `Hosting · ${humanCount}/${maxSlots}${trackerPart}`;
          }
        } else if (peerCount > 0 || phase === 'connected') {
          this.mpStatusPill.textContent = `Connected · ${humanCount}/${maxSlots}${pingPart}${trackerPart}`;
        } else if (phase === 'reconnecting') {
          this.mpStatusPill.textContent = `Reconnecting P2P…${trackerPart}`;
        } else if (phase === 'negotiating') {
          this.mpStatusPill.textContent = `Negotiating P2P…${trackerPart}`;
        } else if (trackerTotal > 0 && trackerConnected === 0) {
          this.mpStatusPill.textContent = `Contacting Trackers…${trackerPart}`;
        } else {
          this.mpStatusPill.textContent = `Contacting Trackers -> Negotiating P2P${trackerPart}`;
        }
      }
      if (this.mpSnapBadge) {
        const snapLabel = this.mpState.snapNegotiated ? 'SNAP: ON' : 'SNAP: OFF';
        const dcPart = this.mpState.dataChannelOpenMs != null ? ` · DC ${this.mpState.dataChannelOpenMs}ms` : '';
        this.mpSnapBadge.textContent = `${snapLabel}${dcPart}`;
        this.mpSnapBadge.hidden = false;
      }
      if (this.mpCallsignLiveInput && document.activeElement !== this.mpCallsignLiveInput) {
        const mySlot = this.mpState.localTeam >= 0 ? this.mpState.slots[this.mpState.localTeam] : null;
        const fallback = (this.mpCallsignInput?.value || 'Commander').trim() || 'Commander';
        const nextVal = mySlot?.name || (this.mpState.isSpectatorHost ? this.mpState.hostName || fallback : fallback);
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

  _selectMapCategory(cat: string): void {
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
    } else if (preset === '3v3' && count === 6) {
      for (let i = 0; i < 6; i++) slots[i].allianceTeam = i < 3 ? 1 : 2;
    } else if (preset === '2v2v2' && count === 6) {
      for (let i = 0; i < 6; i++) slots[i].allianceTeam = Math.floor(i / 2) + 1;
    }
  }

  _selectLeftTab(tabName = 'setup'): void {
    const active = tabName === 'mutators' ? 'mutators' : 'setup';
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

  _renderLobbyAll(): void {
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

  _renderMapTabs(): void {
    if (!this.lobbyMapTabs) return;
    const cat = this.lobbyState.category;
    let activeTabId = 'tab-map-2p';
    for (const tab of this.lobbyMapTabs.querySelectorAll<HTMLElement>('[role="tab"]')) {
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

  _renderMapCards(): void {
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

  _renderProceduralControls(): void {
    const proc = this.lobbyState.procedural;
    if (this.procPlayersGroup) {
      for (const btn of this.procPlayersGroup.querySelectorAll<HTMLElement>('[data-players]')) {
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

  _renderCreditsGroup(): void {
    if (!this.lobbyCreditsGroup) return;
    for (const btn of this.lobbyCreditsGroup.querySelectorAll<HTMLElement>('[data-credits]')) {
      const active = Number(btn.dataset.credits) === this.lobbyState.startingCredits;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    }
  }

  _renderTeamPresets(count: number, activeSlots: LobbySlotConfig[]): void {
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
      fillLobbySlotIdentity(
        idCell,
        i,
        tc,
        slot.isHuman ? 'You (Commander)' : `AI Commander ${i + 1}`,
        slot.isHuman ? 'Local Player' : tc.name
      );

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
      let diffCell: HTMLDivElement | HTMLSelectElement;
      if (slot.isHuman) {
        diffCell = document.createElement('div');
        diffCell.className = 'lobby-human-pill';
        diffCell.textContent = 'HUMAN';
      } else {
        const diffSel = document.createElement('select');
        diffSel.className = 'lobby-select lobby-slot-diff';
        diffSel.name = `slotDifficulty_${i}`;
        diffSel.setAttribute('aria-label', `AI ${i + 1} Difficulty`);
        for (const dId of AI_DIFFICULTY_ORDER) {
          const d = AI_DIFFICULTIES[dId as keyof typeof AI_DIFFICULTIES];
          const opt = document.createElement('option');
          opt.value = d.id;
          opt.textContent = d.label;
          if (slot.difficulty === d.id) opt.selected = true;
          diffSel.appendChild(opt);
        }
        diffSel.addEventListener('change', () => {
          slot.difficulty = diffSel.value;
          this.onUiClick();
        });
        diffCell = diffSel;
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

  _renderMultiplayerRoster(): void {
    if (!this.lobbyRosterList) return;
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
    const factionLabel = (v: string): string => factionOpts.find((o) => o.value === v)?.label || 'Random';

    for (let i = 0; i < count; i++) {
      const slot = slots[i];
      const slotType = slot.type || 'ai';
      const tc = getTeamColor(slot.colorIndex ?? i);
      const isMe = i === localTeam;
      const isHostSlot = i === 0 && !this.mpState.isSpectatorHost;
      const isHumanPeer = slotType === 'human';
      const isAI = slotType === 'ai';
      const row = document.createElement('div');
      row.className = `lobby-slot-row${isMe ? ' is-human' : ''}`;
      row.dataset.slotIndex = String(i);

      // Column 1: Slot identity + Peer name / Ready state
      const idCell = document.createElement('div');
      idCell.className = 'lobby-slot-identity';
      const titleText = isHumanPeer
        ? `${slot.name || `Player ${i + 1}`}${isMe ? ' (YOU)' : ''}`
        : slotType === 'open'
          ? 'OPEN SLOT'
          : slotType === 'closed'
            ? 'CLOSED'
            : `AI COMMANDER ${i + 1}`;
      const subText = isHumanPeer
        ? isHostSlot
          ? 'ROOM HOST'
          : slot.ready
            ? '✓ READY'
            : 'CONNECTED'
        : slotType === 'open'
          ? 'AWAITING PEER'
          : slotType === 'closed'
            ? 'DISABLED'
            : tc.name.toUpperCase();
      // Peer callsigns are untrusted: the identity cell is built from text nodes, never markup.
      fillLobbySlotIdentity(idCell, i, tc, titleText, subText);

      // Column 2: Faction selector (editable for own slot, or Host editing AI slots)
      let factionCell: HTMLSelectElement | HTMLDivElement;
      const canEditFaction = isMe || (isHost && isAI);
      if (canEditFaction) {
        const factionSel = document.createElement('select');
        factionSel.className = 'lobby-select lobby-slot-faction';
        factionSel.name = `mpFaction_${i}`;
        for (const fo of factionOpts) {
          const opt = document.createElement('option');
          opt.value = fo.value;
          opt.textContent = fo.label;
          if (slot.faction === fo.value) opt.selected = true;
          factionSel.appendChild(opt);
        }
        factionSel.addEventListener('change', () => {
          const nextFaction = factionSel.value;
          if (isMe && !isHost) {
            this.onMultiplayerMySlotChange({ faction: nextFaction });
          } else if (isHost) {
            this.onMultiplayerHostSlotChange(i, { faction: nextFaction });
          }
          if (isMe && nextFaction !== 'random') this.onFactionPreview(nextFaction);
          this.onUiClick();
        });
        factionCell = factionSel;
      } else {
        factionCell = document.createElement('div');
        factionCell.className = `mp-slot-badge${slotType === 'open' ? ' is-open' : ''}`;
        factionCell.textContent =
          slotType === 'open' ? 'OPEN FOR JOIN' : slotType === 'closed' ? '—' : factionLabel(slot.faction);
      }

      // Column 3: Slot Type / AI Difficulty / Ready Toggle
      let midCell: HTMLSelectElement | HTMLButtonElement | HTMLDivElement;
      if (isHost && !isHumanPeer) {
        const midSel = document.createElement('select');
        midSel.className = 'lobby-select lobby-slot-diff';
        midSel.name = `mpSlotType_${i}`;
        const opts = [
          { value: 'open', label: 'Open Slot' },
          { value: 'ai:easy', label: 'AI · Easy' },
          { value: 'ai:normal', label: 'AI · Normal' },
          { value: 'ai:hard', label: 'AI · Hard' },
          { value: 'ai:brutal', label: 'AI · Brutal' },
          { value: 'ai:unfair', label: 'AI · Insane (Unfair 1.4×)' },
          { value: 'closed', label: 'Closed' },
        ];
        const curVal = isAI ? `ai:${slot.aiDifficulty || 'normal'}` : slotType;
        for (const o of opts) {
          const opt = document.createElement('option');
          opt.value = o.value;
          opt.textContent = o.label;
          if (curVal === o.value) opt.selected = true;
          midSel.appendChild(opt);
        }
        midSel.addEventListener('change', () => {
          const val = midSel.value;
          if (val.startsWith('ai:')) {
            this.onMultiplayerHostSlotChange(i, { type: 'ai', aiDifficulty: val.slice(3) });
          } else {
            this.onMultiplayerHostSlotChange(i, { type: val });
          }
          this.onUiClick();
        });
        midCell = midSel;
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
        const cls = isHostSlot
          ? ' is-host'
          : isHumanPeer && slot.ready
            ? ' is-ready'
            : slotType === 'open'
              ? ' is-open'
              : '';
        midCell.className = `mp-slot-badge${cls}`;
        const diffKey = (slot.aiDifficulty || 'normal') as keyof typeof AI_DIFFICULTIES;
        midCell.textContent = isHostSlot
          ? 'HOST'
          : isHumanPeer
            ? slot.ready
              ? '✓ READY'
              : 'NOT READY'
            : isAI
              ? `AI · ${(AI_DIFFICULTIES[diffKey]?.label || 'Normal').toUpperCase()}`
              : slotType.toUpperCase();
      }

      // Column 4: Alliance Team selector (editable for own slot or Host)
      let teamCell: HTMLSelectElement | HTMLDivElement;
      const canEditTeam = isMe || (isHost && slotType !== 'closed');
      if (canEditTeam && slotType !== 'closed') {
        const teamSel = document.createElement('select');
        teamSel.className = 'lobby-select lobby-slot-team';
        teamSel.name = `mpTeam_${i}`;
        for (let t = 1; t <= 6; t++) {
          const opt = document.createElement('option');
          opt.value = String(t);
          opt.textContent = `Team ${t}`;
          if (slot.allianceTeam === t) opt.selected = true;
          teamSel.appendChild(opt);
        }
        teamSel.addEventListener('change', () => {
          const teamNum = Number(teamSel.value) || i + 1;
          if (isMe && !isHost) {
            this.onMultiplayerMySlotChange({ allianceTeam: teamNum });
          } else if (isHost) {
            this.onMultiplayerHostSlotChange(i, { allianceTeam: teamNum });
          }
          this.onUiClick();
        });
        teamCell = teamSel;
      } else {
        teamCell = document.createElement('div');
        teamCell.className = 'mp-slot-badge';
        teamCell.textContent = slotType === 'closed' ? '—' : `Team ${slot.allianceTeam || i + 1}`;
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
      : 'Assigns Ironbloom, Glassbone, Chitin, Aurelia, or Rustborn doctrine at orbital drop.';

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

  _bakePreviewTerrain(map: GeneratedMapPreview | null, theme: string): void {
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
      const titleCase = (str: string): string =>
        String(str || '')
          .replace(/_/g, ' ')
          .replace(/\b\w/g, (ch) => ch.toUpperCase());
      const specs = [
        ['Biome', THEME_LABELS[theme] || theme],
        ['Vitrix', RESOURCE_LABELS[resources] || 'Standard'],
        ['Urban', URBAN_LABELS[urbanDensity] || 'Standard'],
        ['Layout', isProc ? WATER_LABELS[waterLevel] || waterLevel : titleCase(layout)],
      ];
      // Map settings can arrive from a peer host: build the spec list from text nodes.
      this.lobbyPreviewSpecs.replaceChildren(
        ...specs.map(([k, v]) => {
          const row = document.createElement('div');
          const dt = document.createElement('dt');
          dt.textContent = String(k ?? '');
          const dd = document.createElement('dd');
          dd.textContent = String(v ?? '');
          row.append(dt, dd);
          return row;
        })
      );
    }

    const activeSlots = this.lobbyState.slots.slice(0, playerCount);
    if (this.lobbySpawnLegend) {
      this.lobbySpawnLegend.replaceChildren(
        ...activeSlots.map((s, idx) => {
          const tc = getTeamColor(s.colorIndex);
          const fShort = s.faction === 'random' ? 'RND' : FACTIONS[s.faction]?.shortName?.slice(0, 3) || 'CMD';
          const alliance = Number.isInteger(s.allianceTeam) ? s.allianceTeam : idx + 1;
          const pill = document.createElement('span');
          pill.className = 'spawn-leg-pill';
          pill.title = `Slot ${idx + 1} · Team ${alliance}`;
          const dot = document.createElement('i');
          dot.style.background = tc.primaryHex;
          pill.append(dot, `${idx + 1}:${fShort}·T${alliance}`);
          return pill;
        })
      );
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

  _syncSlider(el: HTMLInputElement | null, outEl: HTMLElement | null, suffix = '%'): void {
    if (!el) return;
    el.style.setProperty('--attr-min', el.min || '0');
    el.style.setProperty('--attr-max', el.max || '100');
    el.style.setProperty('--control-value', el.value);
    if (outEl) outEl.textContent = `${Math.round(Number(el.value))}${suffix}`;
  }

  _installSwitchFallback(): void {
    if ('switch' in HTMLInputElement.prototype) return;
    for (const el of document.querySelectorAll<HTMLInputElement>('.pf-switch')) {
      el.classList.add('pf-switch-fallback');
      el.setAttribute('role', 'switch');
      el.setAttribute('aria-checked', String(Boolean(el.checked)));
    }
  }

  applySettingsToUI(settings: DialogsSettingsState = {}): void {
    this._lastSettings = { ...this._lastSettings, ...settings };
    const syncRange = (el: HTMLInputElement | null, outEl: HTMLElement | null, ratio: number | undefined): void => {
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

    const syncChk = (el: HTMLInputElement | null, val: unknown): void => {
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
    syncChk(this.setCursorLight, settings.cursorLight);
    syncChk(this.setHdr, settings.hdrEnabled);
    if (this.setLiveSignage) {
      const lowQ = settings.quality === 'low';
      this.setLiveSignage.disabled = lowQ;
      this.setLiveSignage.title = lowQ ? 'Disabled automatically on Low graphics quality' : '';
      syncChk(this.setLiveSignage, lowQ ? false : settings.liveSignageEnabled);
    }
    syncChk(this.setPerfGovernor, settings.perfGovernorEnabled);
    if (this.setWakeLock) {
      syncChk(this.setWakeLock, this.setWakeLock.disabled ? false : settings.wakeLockEnabled);
    }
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
        for (const btn of group.querySelectorAll<HTMLElement>('.quality-btn')) {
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

  openSettings(settings: DialogsSettingsState = {}, { currentlyPaused = false } = {}): void {
    if (!this.settingsDialog || this.settingsDialog.open) return;
    if (!this.skirmishDialog?.open) {
      this._wasPausedBeforeModal = currentlyPaused;
    }
    this.applySettingsToUI(settings);
    this.settingsDialog.showModal();
    this.onPauseChange(true);
  }

  setHdrStatus(hdrStatus?: HdrStatus | null): void {
    if (!this.setHdrStatusEl) return;
    if (!hdrStatus) {
      this.setHdrStatusEl.textContent = 'SDR Display';
      return;
    }
    if (hdrStatus.hdrActive && (hdrStatus.colorSpace === 'display-p3-linear' || hdrStatus.displayColorCaps?.p3Gamut)) {
      this.setHdrStatusEl.textContent = 'HDR P3 Active';
    } else if (hdrStatus.hdrActive) {
      this.setHdrStatusEl.textContent = 'HDR Active';
    } else if (hdrStatus.displayColorCaps?.p3Gamut) {
      this.setHdrStatusEl.textContent = 'Wide-Gamut P3';
    } else {
      this.setHdrStatusEl.textContent = 'SDR Display';
    }
  }

  setWakeLockSupported(supported: boolean): void {
    const ok = Boolean(supported);
    if (this.setWakeLock) {
      this.setWakeLock.disabled = !ok;
      if (!ok) {
        this.setWakeLock.checked = false;
        if (this.setWakeLock.getAttribute('role') === 'switch') {
          this.setWakeLock.setAttribute('aria-checked', 'false');
        }
      }
    }
    if (this.setWakeLockNote) {
      this.setWakeLockNote.hidden = ok;
    }
  }

  setVoiceStatus({
    status = 'unavailable',
    supported = false,
    localAvailable = false,
    downloading = false,
    error = null,
  }: {
    status?: string;
    supported?: boolean;
    localAvailable?: boolean;
    downloading?: boolean;
    error?: string | null;
  } = {}): void {
    if (this.voicePackStatus) {
      if (downloading || status === 'downloading') {
        this.voicePackStatus.textContent = 'INSTALLING PACK…';
      } else if (localAvailable || status === 'available') {
        this.voicePackStatus.textContent = 'ON-DEVICE READY';
      } else if (status === 'downloadable') {
        this.voicePackStatus.textContent = 'PACK DOWNLOADABLE';
      } else if (status === 'legacy' && supported) {
        this.voicePackStatus.textContent = 'BROWSER SPEECH';
      } else if (error) {
        this.voicePackStatus.textContent = 'UNAVAILABLE';
      } else {
        this.voicePackStatus.textContent = supported ? String(status).toUpperCase() : 'UNSUPPORTED';
      }
    }
    if (this.btnInstallVoicePack) {
      const canInstall = Boolean(supported && status === 'downloadable' && !downloading);
      this.btnInstallVoicePack.disabled = !canInstall;
      this.btnInstallVoicePack.textContent =
        downloading || status === 'downloading'
          ? 'Installing…'
          : localAvailable || status === 'available'
            ? 'Voice Pack Ready'
            : status === 'legacy' && supported
              ? 'Browser Speech Active'
              : 'INSTALL VOICE PACK';
    }
  }

  _installClosedByFallback(): void {
    if ('closedBy' in HTMLDialogElement.prototype) return;

    const isOutside = (e: PointerEvent, dialog: HTMLDialogElement): boolean => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };

    for (const dialog of document.querySelectorAll<HTMLDialogElement>('dialog[closedby="any"]')) {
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

  isAnyModalOpen(): boolean {
    return Boolean(
      (this.skirmishDialog && this.skirmishDialog.open) ||
      (this.helpDialog && this.helpDialog.open) ||
      (this.techDialog && this.techDialog.open) ||
      (this.settingsDialog && this.settingsDialog.open) ||
      (this.savesDialog && this.savesDialog.open) ||
      (this.endgameDialog && this.endgameDialog.open)
    );
  }

  setLocalAiStatus({
    statusLabel,
    downloading = false,
    availability = 'unavailable',
    supported = false,
    stalled = false,
  }: {
    statusLabel?: string;
    downloading?: boolean;
    availability?: string;
    supported?: boolean;
    stalled?: boolean;
  } = {}): void {
    if (this.localAiStatus && statusLabel) {
      this.localAiStatus.textContent = statusLabel;
    }
    if (this.btnDownloadLocalAi) {
      const canDownload = supported && (availability === 'downloadable' || availability === 'available' || stalled);
      this.btnDownloadLocalAi.disabled = (downloading && !stalled) || !canDownload;
      this.btnDownloadLocalAi.textContent =
        downloading && !stalled
          ? 'Downloading AI…'
          : stalled
            ? 'Retry Download'
            : availability === 'available'
              ? 'On-Device AI Ready'
              : 'Download On-Device AI';
    }
  }

  setNativeRtsStatus({
    enabled = true,
    fullscreen = false,
    keyboardLocked = false,
    pointerLocked = false,
  }: {
    enabled?: boolean;
    fullscreen?: boolean;
    keyboardLocked?: boolean;
    pointerLocked?: boolean;
  } = {}): void {
    if (this.btnFullscreenRts) {
      this.btnFullscreenRts.textContent = fullscreen ? 'EXIT FULLSCREEN' : 'FULLSCREEN RTS MODE';
    }
    if (!this.nativeRtsStatus) return;
    if (!enabled) {
      this.nativeRtsStatus.textContent = 'OFF';
    } else if (fullscreen && (keyboardLocked || pointerLocked)) {
      this.nativeRtsStatus.textContent = pointerLocked
        ? 'ACTIVE — KEY + CONFINED CURSOR LOCKED'
        : 'ACTIVE — FULLSCREEN KEY LOCK ENGAGED';
    } else if (fullscreen) {
      this.nativeRtsStatus.textContent = 'FULLSCREEN — CLICK MAP TO ENGAGE LOCKS';
    } else {
      this.nativeRtsStatus.textContent = 'ENABLED — PRESS FULLSCREEN TO LOCK ESC / TAB / CMD+W';
    }
  }

  isOpen(): boolean {
    return this.isAnyModalOpen();
  }

  /**
   * Show a one-off plain message in the autosave banner slot (for example an autosave refused
   * because it came from another game version). The resume button is hidden and Discard dismisses it.
   */
  setAutosaveNotice(message: string | null | undefined): void {
    if (!this.autosaveBanner) return;
    if (!message) {
      this.setAutosaveInfo(this._autosaveSummary);
      return;
    }
    this._autosaveSummary = null;
    this._autosaveNotice = message;
    if (this.autosaveBannerText) this.autosaveBannerText.textContent = message;
    if (this.btnResumeAutosave) this.btnResumeAutosave.hidden = true;
    if (this.btnDiscardAutosave) this.btnDiscardAutosave.textContent = 'Dismiss';
    this.autosaveBanner.hidden = this._lobbyMode === 'multiplayer';
  }

  setAutosaveInfo(summary: AutosaveSummary | null | undefined): void {
    this._autosaveSummary = summary && typeof summary === 'object' ? summary : null;
    this._autosaveNotice = null;
    if (!this.autosaveBanner) return;
    if (this.btnResumeAutosave) this.btnResumeAutosave.hidden = false;
    if (this.btnDiscardAutosave) this.btnDiscardAutosave.textContent = 'Discard';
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
      difficulty:
        idx === 0
          ? 'normal'
          : s.difficulty && AI_DIFFICULTIES[s.difficulty as keyof typeof AI_DIFFICULTIES]
            ? s.difficulty
            : 'normal',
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
      // The seed field belongs to the procedural card: a preset plays its curated seed (#79), so the
      // top-level seed, which startSkirmish and launchMatch read as an explicit override, is sent only
      // for a procedural map.
      ...(isProc ? { seed } : {}),
    };
  }

  setSkirmishOptions(opts: Record<string, any> = {}): void {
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

    this._renderLobbyAll();
  }

  openSkirmish({
    isPauseMenu = false,
    currentlyPaused = false,
    settings = null,
  }: { isPauseMenu?: boolean; currentlyPaused?: boolean; settings?: DialogsSettingsState | null } = {}): void {
    if (!this.skirmishDialog || this.skirmishDialog.open) return;
    this.onLobbyOpen({ isPauseMenu });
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
    this.skirmishDialog.showModal();
    this.onPauseChange(true);
    this._syncOpenLobbiesPolling();
  }

  openHelp({
    currentlyPaused = false,
    factionId = null,
  }: { currentlyPaused?: boolean; factionId?: string | null } = {}): void {
    if (!this.helpDialog || this.helpDialog.open) return;
    if (!this.skirmishDialog?.open) {
      this._wasPausedBeforeModal = currentlyPaused;
    }
    const rawFac =
      factionId ||
      this.lobbyState?.slots?.[0]?.faction ||
      (this.skirmishConfig?.playerFaction as string | undefined) ||
      'ironbloom';
    const fac = rawFac === 'random' ? 'ironbloom' : rawFac;
    this._syncHelpManualFactionCopy(fac);
    this.helpDialog.showModal();
    this.onPauseChange(true);
  }

  private _syncHelpManualFactionCopy(fac: string): void {
    if (!this.helpDialog) return;
    const notesLists = this.helpDialog.querySelectorAll<HTMLUListElement>('.manual-notes');
    const makeLi = (lead: string, rest: string, leadClass = ''): HTMLLIElement => {
      const li = document.createElement('li');
      const strong = document.createElement('strong');
      if (leadClass) strong.className = leadClass;
      strong.textContent = lead;
      li.append(strong, document.createTextNode(` ${rest}`));
      return li;
    };
    const yard = getDefName(BUILDINGS.yard, fac);
    const yardShort = getDefShort(BUILDINGS.yard, fac);
    const mcvShort = getDefShort(UNITS.mcv, fac);
    const alloySilo = getDefName(BUILDINGS.alloysilo, fac);
    const refinery = getDefName(BUILDINGS.refinery, fac);
    const factory = getDefName(BUILDINGS.factory, fac);
    const droidbay = getDefName(BUILDINGS.droidbay, fac);
    const helipad = getDefName(BUILDINGS.helipad, fac);
    const hive = getDefName(BUILDINGS.hive, fac);
    const swarmer = getDefName(UNITS.swarmer, fac);
    const empTower = getDefName(BUILDINGS.emptower, fac);
    const empWalker = getDefName(UNITS.empwalker, fac);
    const empPower = getDefName(POWERS.emp_shockwave, fac);
    const railgun = getDefName(UNITS.railgun, fac);
    const tech = getDefName(BUILDINGS.tech, fac);
    const launchpad = getDefName(BUILDINGS.launchpad, fac);
    const satOptics = getDefName(RESEARCH.upg_sat_optics, fac);
    const aiTelemetry = getDefName(RESEARCH.upg_ai_telemetry, fac);

    const powerKeysEl = this.helpDialog.querySelector<HTMLElement>('#manual-keys-powers');
    if (powerKeysEl) {
      const pShort = (id: 'emp_shockwave' | 'recon_sweep' | 'catalyst_strike') => getDefShort(POWERS[id], fac);
      powerKeysEl.textContent = `Attack-Move / Stop / Pack or Deploy ${mcvShort} / ${pShort('emp_shockwave')} / ${pShort('recon_sweep')} / ${pShort('catalyst_strike')}`;
    }
    const jumpKeysEl = this.helpDialog.querySelector<HTMLElement>('#manual-keys-jump');
    if (jumpKeysEl) {
      jumpKeysEl.textContent = `${getDefName(UNITS.harvester, fac)} / Tech Tree / ${yardShort} / Cancel (Hold Esc to exit fullscreen)`;
    }

    if (notesLists[0]) {
      notesLists[0].replaceChildren(
        makeLi(
          'Viridian Reefs ($7/unit):',
          `Grounded bio-mineral crusts. Spread 2.2× faster near acid seeps; harvest via ${refinery} structures.`,
          'viridian'
        ),
        makeLi(
          'Voltaic Slag-Vents ($13/unit):',
          'Conductive fumaroles with heavy radiation that chain-detonate under explosive fire.',
          'voltaic'
        ),
        makeLi(
          `Salvage Alloy & ${alloySilo}:`,
          `Advanced units require Alloy capped by storage; build more ${alloySilo} structures to expand capacity.`
        ),
        makeLi(
          `${mcvShort} Relocation & Scaling:`,
          `Pack your ${yard} [U] or build another ${mcvShort} at a ${factory} to expand. Multiple ${factory}, ${droidbay}, or ${helipad} structures speed training linearly.`
        ),
        makeLi(
          'Starlink Orbital Pass:',
          `Launch your 5-satellite Starlink array from the ${launchpad} to sweep the sector and clear Fog of War along its ground track.`
        )
      );
    }
    if (notesLists[1]) {
      notesLists[1].replaceChildren(
        makeLi(
          `${hive} / ${swarmer}:`,
          `Launches rocket-armed micro-drone sorties; countered cleanly by ${empTower} & ${empWalker} interception.`
        ),
        makeLi(`${empWalker} & ${empPower} [X]:`, 'Vaporizes airborne micro-drones and EMP-stuns enemy forces.'),
        makeLi(`${railgun}:`, 'High-velocity kinetic bolt pierces heavy armor across long sightlines.'),
        makeLi(
          `${satOptics} & ${aiTelemetry}:`,
          `${tech} (${yardShort} Tier 3) research expanding weapon range, sight & targeting brackets.`
        )
      );
    }
  }

  _bindTechGraphControls(): void {
    const techFilterBar = this.techFilterBar;
    if (techFilterBar) {
      techFilterBar.addEventListener('click', (e: MouseEvent) => {
        const btn = (e.target as HTMLElement | null)?.closest<HTMLElement>('.tech-filter-btn');
        if (!btn) return;
        this._techFilter = btn.dataset.filter || 'all';
        for (const b of techFilterBar.querySelectorAll('.tech-filter-btn')) {
          const active = b === btn;
          b.classList.toggle('active', active);
          b.setAttribute('aria-pressed', String(active));
        }
        this._applyTechFilter();
        this.onUiClick();
      });
    }

    const viewport = this.techTreeViewport;
    if (viewport) {
      let dragging = false;
      let startX = 0;
      let startY = 0;
      let scrollL = 0;
      let scrollT = 0;
      viewport.addEventListener('pointerdown', (e: PointerEvent) => {
        if (e.button !== 0 || (e.target as HTMLElement | null)?.closest('.tech-graph-node')) return;
        dragging = true;
        startX = e.clientX;
        startY = e.clientY;
        scrollL = viewport.scrollLeft;
        scrollT = viewport.scrollTop;
        viewport.classList.add('is-panning');
        viewport.setPointerCapture?.(e.pointerId);
      });
      viewport.addEventListener('pointermove', (e: PointerEvent) => {
        if (!dragging) return;
        viewport.scrollLeft = scrollL - (e.clientX - startX);
        viewport.scrollTop = scrollT - (e.clientY - startY);
      });
      const stopPan = (): void => {
        dragging = false;
        viewport.classList.remove('is-panning');
      };
      viewport.addEventListener('pointerup', stopPan);
      viewport.addEventListener('pointercancel', stopPan);
    }
  }

  _applyTechFilter(): void {
    if (!this.techTreeContainer) return;
    const f = this._techFilter || 'all';
    for (const node of this.techTreeContainer.querySelectorAll<HTMLElement>('.tech-graph-node')) {
      const match = f === 'all' || node.dataset.kind === f;
      node.classList.toggle('is-filtered-out', !match);
    }
  }

  setFactionIcons(iconMap: Record<string, string> | null | undefined): void {
    this._factionIcons = iconMap && typeof iconMap === 'object' ? iconMap : null;
  }

  openTechTree(sim: (SimulationLike & Record<string, any>) | null | undefined, { currentlyPaused = false } = {}): void {
    if (!this.techDialog || this.techDialog.open) return;
    this._wasPausedBeforeModal = currentlyPaused;
    this._renderTechTree(sim);
    this.techDialog.showModal();
    this.onPauseChange(true);
    if (this.techTreeViewport) {
      this.techTreeViewport.scrollLeft = 0;
      this.techTreeViewport.scrollTop = 0;
    }
  }

  _renderTechTree(sim: (SimulationLike & Record<string, any>) | null | undefined): void {
    const container = this.techTreeContainer;
    if (!container) return;
    for (const cleanup of this._techTooltipCleanups) {
      try {
        cleanup();
      } catch {}
    }
    this._techTooltipCleanups = [];
    container.replaceChildren();

    const playerTeam = sim?.localTeam ?? sim?.playerTeam ?? 0;
    const team = sim?.teams?.[playerTeam] || sim?.players?.[playerTeam] || {};
    const ownedBuildings = new Set<string>();
    for (const b of sim?.buildings || []) {
      if (b && !b.dead && b.hp > 0 && b.team === playerTeam) {
        ownedBuildings.add(b.type);
      }
    }

    const queuedBuildings = new Set<string>((team.queues?.building || []).map((q: { type: string }) => q.type));
    if (team.readyBuilding) queuedBuildings.add(team.readyBuilding);
    const queuedResearch = new Set<string>(
      (team.queues?.research || []).map((q: { id?: string; type: string }) => q.id || q.type)
    );

    const isResearchDone = (id: string): boolean => {
      if (sim && typeof sim.hasResearch === 'function') return Boolean(sim.hasResearch(playerTeam, id));
      const r = team.research || team.upgrades || team.completedResearch;
      if (!r) return false;
      if (r instanceof Set) return r.has(id);
      if (Array.isArray(r)) return r.includes(id);
      return Boolean(r[id]);
    };

    const activeFaction =
      sim?.teams?.[playerTeam]?.faction ||
      ((this.skirmishConfig?.playerFaction as string | undefined) === 'random'
        ? 'ironbloom'
        : (this.skirmishConfig?.playerFaction as string | undefined)) ||
      'ironbloom';
    const techTitleEl = document.getElementById('tech-title');
    if (techTitleEl) {
      const fShort = FACTIONS[activeFaction]?.shortName || 'VITRIX';
      techTitleEl.textContent = `${fShort} TECH TREE`;
    }
    const eras = getTechTreeEraHeaders(activeFaction);
    const layoutRows = TECH_TREE_LAYOUT;

    const unlockMap = getTechTreeUnlocks(new Set(layoutRows.map((r) => r.id)));
    const layoutWithUnlocks = layoutRows.map((r) => {
      const ids = unlockMap.get(r.id);
      if (!ids || ids.length === 0) return r;
      const unlocks = ids.map((u) => {
        const def = u.kind === 'unit' ? UNITS[u.id] : BUILDINGS[u.id];
        const short = def ? getDefShort(def, activeFaction) : u.id.toUpperCase();
        return u.needsMore ? `+${short}` : short;
      });
      return { ...r, unlocks };
    });

    const colW = 204;
    const colGap = 44;
    const nodeW = 204;
    const nodeH = 74;
    const rowStep = 84;
    const padX = 18;
    const headerH = 44;
    const maxRow = 11.0;

    const totalW = padX * 2 + eras.length * colW + (eras.length - 1) * colGap;
    const totalH = headerH + (maxRow + 1) * rowStep + 22;

    container.style.width = `${totalW}px`;
    container.style.height = `${totalH}px`;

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
      container.appendChild(lane);
    }

    // Build lookup for nodes & SVG edges
    const nodeMap = new Map<string, TechGraphNode>();
    const childrenMap = new Map<string, string[]>();
    const getDef = (kind: string, id: string): TechEntityDef | undefined =>
      kind === 'building'
        ? (BUILDINGS as Record<string, TechEntityDef>)[id]
        : kind === 'research'
          ? (RESEARCH as Record<string, TechEntityDef>)[id]
          : (POWERS as Record<string, TechEntityDef>)[id];

    for (const spec of layoutWithUnlocks) {
      const def = getDef(spec.kind, spec.id);
      if (!def) continue;
      const x = padX + spec.col * (colW + colGap);
      const y = headerH + spec.row * rowStep;
      const prereq: string[] = def.prereq || [];
      const prereqsMet = prereq.every((p: string) => ownedBuildings.has(p) || isResearchDone(p));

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

      const info: TechGraphNode = {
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
        let arr = childrenMap.get(p);
        if (!arr) {
          arr = [];
          childrenMap.set(p, arr);
        }
        arr.push(spec.id);
      }
    }

    const collectRelatives = (startId: string, adjGetter: (id: string) => string[]): Set<string> => {
      const res = new Set<string>();
      const stack = [startId];
      while (stack.length > 0) {
        const cur = stack.pop();
        if (!cur) continue;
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

    const edgeEls: Array<{
      from: string;
      to: string;
      path: SVGPathElement;
      port0: SVGCircleElement;
      port1: SVGCircleElement;
    }> = [];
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
    container.appendChild(svg);

    const nodeEls = new Map<string, HTMLButtonElement>();
    const renderInspector = (id: string): void => {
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
              const pDef =
                (BUILDINGS as Record<string, TechEntityDef>)[p] ||
                (RESEARCH as Record<string, TechEntityDef>)[p] ||
                (UNITS as Record<string, TechEntityDef>)[p];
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
          typeof sim?.canQueueProduction === 'function' &&
          (sim.canQueueProduction(playerTeam, 'building', n.id) || team.readyBuilding === n.id)) ||
          (kind === 'research' &&
            typeof sim?.canQueueResearch === 'function' &&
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

    const setFocusNode = (focusId: string | null): void => {
      if (!focusId) {
        container.classList.remove('has-focus');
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
      container.classList.add('has-focus');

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
        icon.innerHTML = (EMBLEM_SVGS as Record<string, string>)[n.id] || '';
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

      if (this.techNodeTooltip) {
        const tooltipPop = this.techNodeTooltip;
        const cleanup = attachFallbackTooltip(
          btn,
          tooltipPop,
          (_trigger, pop) => {
            const nodeName = getDefName(n.def, activeFaction);
            const nodeDesc = getDefDesc(n.def, activeFaction);
            const costStr =
              n.kind === 'power'
                ? 'ABILITY'
                : `$${n.def.cost} VTX${n.def.alloyCost ? ` · ${n.def.alloyCost} ALLOY` : ''}`;
            const pwrStr =
              n.kind === 'building' && n.def.power ? ` · ${n.def.power >= 0 ? `+${n.def.power}` : n.def.power}⚡` : '';
            const reqNames = n.prereq.length
              ? n.prereq
                  .map((p) => {
                    const pDef =
                      (BUILDINGS as Record<string, TechEntityDef>)[p] ||
                      (RESEARCH as Record<string, TechEntityDef>)[p] ||
                      (UNITS as Record<string, TechEntityDef>)[p];
                    return pDef ? getDefShort(pDef, activeFaction) : p.toUpperCase();
                  })
                  .join(', ')
              : 'Orbital Drop';
            pop.replaceChildren();
            const head = document.createElement('div');
            head.className = 'tech-insp-head';
            head.style.cssText =
              'display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:4px;';
            const titleEl = document.createElement('strong');
            titleEl.style.color = '#fff';
            titleEl.textContent = nodeName;
            const stEl = document.createElement('span');
            stEl.className = `tech-node-badge ${n.status}`;
            stEl.textContent = n.statusLabel;
            head.append(titleEl, stEl);

            const metaEl = document.createElement('div');
            metaEl.style.cssText = 'font-size:10px;color:#2cf6ff;margin-bottom:4px;';
            metaEl.textContent = `${costStr}${pwrStr} · Req: ${reqNames}`;

            const descNode = document.createElement('div');
            descNode.style.cssText = 'font-size:11px;color:#cfe2f7;line-height:1.35;';
            descNode.textContent = nodeDesc;

            pop.append(head, metaEl, descNode);
          },
          { placement: 'top', gap: 8 }
        );
        this._techTooltipCleanups.push(cleanup);
      }

      container.appendChild(btn);
      nodeEls.set(n.id, btn);
    }

    this._applyTechFilter();
    const initialFocus = nodeMap.has(this._techSelectedId) ? this._techSelectedId : 'yard';
    this._techSelectedId = initialFocus;
    setFocusNode(initialFocus);
  }

  openEndgame({
    victory,
    observerMode = false,
    reason,
    stats = {},
    canExportReplay = false,
    defaultReplayTitle = '',
  }: {
    victory: boolean;
    observerMode?: boolean;
    reason?: string;
    stats?: {
      duration?: number;
      creditsHarvested?: number;
      unitsTrained?: number;
      enemiesDestroyed?: number;
      buildingsBuilt?: number;
      unitsLost?: number;
    };
    canExportReplay?: boolean;
    defaultReplayTitle?: string;
  }): void {
    if (!this.endgameDialog || this.endgameDialog.open) return;

    if (this.endgameDebrief) {
      this.endgameDebrief.hidden = true;
    }
    if (this.btnEndgameExportReplay) {
      this.btnEndgameExportReplay.hidden = !canExportReplay;
    }
    if (this.btnEndgamePublishReplay) {
      this.btnEndgamePublishReplay.hidden = !canExportReplay;
    }
    if (this.endgamePublishPanel) {
      this.endgamePublishPanel.hidden = true;
    }
    if (this.endgamePublishTitle && defaultReplayTitle) {
      this.endgamePublishTitle.value = defaultReplayTitle;
    }

    if (this.endgameKicker) {
      this.endgameKicker.textContent = observerMode ? 'MATCH CONCLUDED' : victory ? 'SECTOR SECURED' : 'COMMAND LOST';
    }
    if (this.endgameTitle) {
      this.endgameTitle.textContent = observerMode ? 'MATCH COMPLETE' : victory ? 'VICTORY' : 'DEFEAT';
      this.endgameTitle.style.color = observerMode ? '#2cf6ff' : victory ? '#a8ff4a' : '#ff463d';
    }
    if (this.endgameSubtitle) {
      this.endgameSubtitle.textContent =
        reason ||
        (observerMode
          ? 'OBSERVER FEED ENDED — TELEMETRY READY FOR REPLAY'
          : victory
            ? 'HOSTILE FORCES & STRUCTURES NEUTRALIZED'
            : 'ALL FRIENDLY STRUCTURES DESTROYED');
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
    this.onPauseChange(true);
  }

  enableEndgameReplay(defaultReplayTitle = ''): void {
    if (this.btnEndgameExportReplay) this.btnEndgameExportReplay.hidden = false;
    if (this.btnEndgamePublishReplay) this.btnEndgamePublishReplay.hidden = false;
    if (this.endgamePublishTitle && defaultReplayTitle && !this.endgamePublishTitle.value.trim()) {
      this.endgamePublishTitle.value = defaultReplayTitle;
    }
  }

  setEndgameDebrief(debrief: EndgameDebriefData | null | undefined): void {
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
      const buildCol = (heading: string, items: unknown): HTMLDivElement => {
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
      const srcTag = debrief.source === 'ai' ? 'ON-DEVICE AI' : 'TACTICAL ARCHIVE';
      this.endgameDebriefSignoff.textContent = `${debrief.commanderSignoff || ''} · [${srcTag}]`;
    }
    this.endgameDebrief.hidden = false;
  }

  openSavesDialog(
    data: {
      backendInfo?: { backend?: string; gzipSupported?: boolean } | null;
      slots?: SaveSlotSummary[];
      replays?: StoredReplaySummary[];
      hasActiveMatch?: boolean;
      canExportReplay?: boolean;
      playbackState?: {
        speed?: number;
        totalTicks?: number;
        elapsedSec?: number;
        totalSec?: number;
      } | null;
    } = {},
    { currentlyPaused = false } = {}
  ): void {
    if (!this.savesDialog) return;
    if (!this.skirmishDialog?.open) {
      this._wasPausedBeforeModal = currentlyPaused;
    }
    this.renderSavesAndReplays(data);
    if (!this.savesDialog.open) {
      this.savesDialog.showModal();
    }
    this.onPauseChange(true);
  }

  renderSavesAndReplays({
    backendInfo = null,
    slots = [],
    replays = [],
    hasActiveMatch = false,
    canExportReplay,
    playbackState = null,
  }: {
    backendInfo?: { backend?: string; gzipSupported?: boolean } | null;
    slots?: SaveSlotSummary[];
    replays?: StoredReplaySummary[];
    hasActiveMatch?: boolean;
    canExportReplay?: boolean;
    playbackState?: {
      speed?: number;
      totalTicks?: number;
      elapsedSec?: number;
      totalSec?: number;
    } | null;
  } = {}): void {
    if (this.savesBackendKicker && backendInfo) {
      const backendName = String(backendInfo.backend || 'storage').toUpperCase();
      const gz = backendInfo.gzipSupported ? 'GZIP' : 'RAW';
      this.savesBackendKicker.textContent = `${backendName} · ${gz} STORAGE`;
    }
    if (this.saveSlotNameInput) {
      this.saveSlotNameInput.disabled = !hasActiveMatch;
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
        const slotUpper = String(slot.slotId || '').toUpperCase();
        title.textContent = slot.name ? `${slotUpper} · ${slot.name}` : slotUpper;
        const sub = document.createElement('div');
        sub.style.fontSize = '10px';
        sub.style.color = slot.occupied ? '#9fd4ff' : '#6f829a';
        if (slot.occupied && slot.summary) {
          const m = String(slot.summary.mapName || slot.summary.mapId || 'Skirmish');
          const fac = String(slot.summary.factionName || slot.faction || '');
          const bld = Number.isFinite(Number(slot.summary.buildings)) ? `${Number(slot.summary.buildings)} bldg` : '';
          const uni = Number.isFinite(Number(slot.summary.units)) ? `${Number(slot.summary.units)} units` : '';
          const c = formatClock(slot.summary.elapsedSec || 0);
          const kb = slot.byteLength ? ` · ${(slot.byteLength / 1024).toFixed(1)} KB` : '';
          const parts = [m, fac, bld, uni, c].filter(Boolean);
          sub.textContent = `${parts.join(' · ')}${kb}`;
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
          const customName = (this.saveSlotNameInput?.value || '').trim();
          if (this.saveSlotNameInput) this.saveSlotNameInput.value = '';
          this.onSaveSlot(slot.slotId, customName || undefined);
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
      for (const btn of this.savesReplaySpeedGroup.querySelectorAll<HTMLElement>('[data-replay-speed]')) {
        const active = Number(btn.dataset.replaySpeed) === spd;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-pressed', String(active));
      }
    }

    const exportReady = canExportReplay !== undefined ? Boolean(canExportReplay) : Boolean(hasActiveMatch);

    if (this.savesReplayStatus) {
      if (playbackState && (playbackState.totalTicks ?? 0) > 0) {
        const cur = formatClock(playbackState.elapsedSec || 0);
        const tot = formatClock(playbackState.totalSec || 0);
        this.savesReplayStatus.textContent = `Loaded: ${cur} / ${tot} (${playbackState.speed || 1}×)`;
      } else if (hasActiveMatch) {
        this.savesReplayStatus.textContent = 'Recording 20 Hz command stream — ready to export.';
      } else if (exportReady) {
        this.savesReplayStatus.textContent = 'Match replay ready to export (.malfreplay).';
      } else {
        this.savesReplayStatus.textContent = 'No active replay loaded.';
      }
    }

    if (this.btnReplayExport) {
      this.btnReplayExport.disabled = !exportReady;
    }
    if (this.btnReplayPublishCurrent) {
      this.btnReplayPublishCurrent.disabled = !exportReady;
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

          const pubBtn = document.createElement('button');
          pubBtn.type = 'button';
          pubBtn.className = 'comic-btn strip-btn';
          pubBtn.textContent = 'Publish';
          pubBtn.addEventListener('click', () => {
            this.onUiClick();
            this._savesPublishTargetSource = rep.replayId;
            if (this.savesPublishPanel) this.savesPublishPanel.hidden = false;
            if (this.savesPublishResult) this.savesPublishResult.hidden = true;
            if (this.savesPublishTitle) {
              this.savesPublishTitle.value = String(rep.mapName || rep.replayId || 'MALFUTURE Replay');
            }
            if (this.savesPublishStatus) this.savesPublishStatus.textContent = 'Edit title and click Upload & Copy.';
            this.savesPublishTitle?.focus();
          });

          const delBtn = document.createElement('button');
          delBtn.type = 'button';
          delBtn.className = 'comic-btn strip-btn danger-btn';
          delBtn.textContent = '✕';
          delBtn.addEventListener('click', () => {
            this.onUiClick();
            this.onDeleteStoredReplay(rep.replayId);
          });

          actions.append(playBtn, pubBtn, delBtn);
          row.append(info, actions);
          this.replayArchiveList.appendChild(row);
        }
      }
    }
  }

  async _copyTextToClipboard(text: string, statusEl: HTMLElement | null, successMsg: string): Promise<boolean> {
    let copied = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        copied = true;
      }
    } catch {
      // Fallback below handles restricted contexts
    }
    if (!copied && typeof document !== 'undefined') {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        copied = document.execCommand('copy');
        document.body.removeChild(ta);
      } catch {
        copied = false;
      }
    }
    if (statusEl) {
      statusEl.textContent = copied ? successMsg : 'Ready — copy URL from field below.';
    }
    return copied;
  }

  setPublishReplayState(
    scope: 'endgame' | 'saves',
    state: { busy?: boolean; status?: string; url?: string; error?: string; defaultTitle?: string }
  ): void {
    const isEndgame = scope === 'endgame';
    const panel = isEndgame ? this.endgamePublishPanel : this.savesPublishPanel;
    const titleEl = isEndgame ? this.endgamePublishTitle : this.savesPublishTitle;
    const confirmBtn = isEndgame ? this.btnEndgamePublishConfirm : this.btnSavesPublishConfirm;
    const statusEl = isEndgame ? this.endgamePublishStatus : this.savesPublishStatus;
    const resultEl = isEndgame ? this.endgamePublishResult : this.savesPublishResult;
    const urlEl = isEndgame ? this.endgamePublishUrl : this.savesPublishUrl;
    const openEl = isEndgame ? this.endgamePublishOpen : this.savesPublishOpen;

    if (panel) panel.hidden = false;
    if (titleEl && state.defaultTitle && !titleEl.value.trim()) {
      titleEl.value = state.defaultTitle;
    }
    if (confirmBtn) confirmBtn.disabled = Boolean(state.busy);
    if (statusEl) {
      statusEl.style.color = state.error ? '#ff7d87' : '#9fd4ff';
      statusEl.textContent = state.error || state.status || '';
    }
    if (state.url && resultEl && urlEl && openEl) {
      resultEl.hidden = false;
      urlEl.value = state.url;
      openEl.href = state.url;
      void this._copyTextToClipboard(state.url, statusEl, 'Published & share link copied to clipboard!');
    } else if (resultEl && !state.url) {
      resultEl.hidden = true;
    }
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
    ]) {
      if (d && d.open) d.close('');
    }
    if (endgameWasOpen) {
      this.onEndgameClose();
    }
    if (!this.isAnyModalOpen()) {
      this.onModalClose();
    }
  }
}

function formatClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}
