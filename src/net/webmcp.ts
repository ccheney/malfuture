/**
 * WebMCP (`navigator.modelContext` / `document.modelContext`) Bridge (`src/net/webmcp.js`).
 *
 * Exposes MALFUTURE's Fog-of-War-safe tactical intel, strategic rules reference, and validated
 * command pipeline via W3C WebMCP (`navigator.modelContext.registerTool`, with `document.modelContext`
 * and `provideContext` fallbacks and per-tool `AbortController` lifecycle cleanup), plus a direct
 * `invokeTool()` / `listTools()` facade for `window.__MALFUTURE__.agent`.
 *
 * Zero runtime dependencies; completely safe no-op for native registration when `modelContext`
 * is unavailable.
 */

import type {
  BuildingState,
  CitadelBreachPhase,
  CitadelIntegrityTelemetry,
  CitadelTier,
  CommandFailure,
  Crossing,
  DoomsdayTelemetryState,
  GameModeId,
  GauntletCheckpoint,
  GauntletLoadoutId,
  GauntletMedal,
  GauntletMedalBreakdown,
  GauntletObjective,
  GauntletObjectiveKind,
  GauntletSectorSummary,
  GauntletState,
  Link,
  MonolithDefenderResources,
  MonolithSiegeConfig,
  MonolithSiegeState,
  NomadicDepletionRate,
  NomadicMaxYardCount,
  NomadicOasisEntry,
  NomadicState,
  Place,
  SceneSite,
  SiegePortalDef,
  SiegeRole,
  SimulationLike,
  UnitState,
  WaveCompositionPreviewItem,
  WavePhase,
  WaveSurvivalSnapshot,
  WaveThreatClass,
  WorldGraph,
} from '../game/types.js';
import type { MapDataFields } from '../game/map/constants.js';
import { yardCapacity } from '../game/sim/population.js';
import { commandCoreOffer } from '../game/sim/commandCore.js';
import { isSupportVehicle } from '../game/sim/supportOrders.js';
import { getSceneKitLore } from '../game/mapObjects.js';
import { getSceneKitById } from '../game/map/sceneKits/index.js';
import { ROAD_LINK_CLASSES } from '../game/map/worldGraph.js';
import { bridgeDisplayName, crossingDisplayName } from '../game/map/wayfindingSigns.js';
import {
  getRememberedBridge,
  getRememberedChoke,
  getRememberedCryoLeak,
  getRememberedGeoVent,
  getRememberedSalvageNode,
  getRememberedTransformer,
} from '../game/fogMemory.js';
import {
  isEnemySleeperHiddenToViewer,
  isEnemyUnitConcealedToViewer,
  type VisibilityBuildingLike,
  type VisibilitySimLike,
  type VisibilityUnitLike,
} from '../game/visibilityHelpers.js';
import {
  createCampaignKnowledgeViewer,
  getCampaignEntityInspectorView,
  projectCampaignWebMcpObservation,
  type CampaignEntityInspectorView,
  type CampaignInspectableEntity,
  type CampaignKnowledgeSimLike,
  type CampaignKnowledgeViewer,
  type CampaignKnowledgeWorld,
  type CampaignWebMcpObservation,
} from '../game/campaign/knowledgeGate.js';
import { auditMap } from '../game/map/mapAudit.js';
import { TILE_SIZE, MAP_SIZE, clamp, compassDirectionFromDelta } from '../engine/math.js';
import { CAMERA_DEFAULTS } from '../engine/camera.js';
import { buildPlaceTourPath, type CameraPath, type CameraPose } from '../engine/cameraPath.js';
import {
  BUILDINGS,
  FACTIONS,
  UNITS,
  RESEARCH,
  POWERS,
  MAPS,
  YARD_TIERS,
  getFactionBuildingOrder,
  getFactionResearchOrder,
  getFactionUnitOrder,
  getGauntletLoadoutSpec,
  getNomadicReserveScale,
  isAllowedForFaction,
  normalizeGauntletConfig,
  normalizeMonolithSiegeConfig,
  normalizeNomadicConfig,
  resolveBuildingDef,
  resolveResearchDef,
  resolveUnitDef,
} from '../game/config.js';
import { evaluateGauntletMedal, isGauntletCombatOrSpecialistUnit } from '../game/tacticalGauntletSystem.js';
import { CRYSTAL_NONE, CRYSTAL_VIRIDIAN, CRYSTAL_VOLTAIC, CRYSTAL_STARFIRE } from '../game/crystalSim.js';
import { RELIC_REVEAL_TIME } from '../game/relicSystem.js';
import { DIRECTIVES, DOCTRINES } from '../game/strategySystem.js';
import { CAMPAIGN_NET_COMMANDS, SUPPORTED_COMMANDS } from './netSync.js';
import {
  computeNomadicReserveMetrics,
  hasSiegeWaveIntelCore,
  resolveGauntletPointCoords,
  tallyGauntletObjectives,
} from './modeTelemetry.js';
import { isOptimisticQueueEntry } from '../game/sim/netSnapshotApply.js';
import {
  buildTacticalTools,
  groupSocketedVaults,
  readMarketPrice,
  resolveSpecialGameModeSummaries,
} from './webmcp/tacticalTools.js';
import { buildGameRulesBrief } from './webmcp/gameRules.js';
import { buildUnitTelemetry, resolveUnitRole, type UnitTelemetryExtras } from './webmcp/unitTelemetry.js';
import {
  PENDING_PLACEMENT_TTL_MS,
  PLACEMENT_ZONES,
  buildPlacementSearchOptions,
  findValidBuildingPlacement,
  findValidBuildingPlacements,
  resolveBuildingExitApron,
  type PendingPlacementFootprint,
  type PlacementZone,
} from './webmcp/placementHelpers.js';
import { WEBMCP_EXPANSION_ACTION_TOOL_NAMES, buildExpansionActionTools } from './webmcp/expansionTools.js';
import { buildDecisionSurfaceTool } from './webmcp/decisionSurface.js';
import type { DecisionHistoryEntry, StrategicPlanState } from './webmcp/strategicContext.js';
import { WebMcpDeltaTracker, type DeltaEventListener } from './webmcp/deltaTracker.js';
import { buildTacticalAdvice } from './webmcp/advisor.js';
import {
  ChatLog,
  buildChatTools,
  buildClientSetupTools,
  buildLobbyTools,
  type ChatLobbyToolContext,
  type ChatMessageLike,
  type WebMcpClientSettingsPatch,
  type WebMcpLobbyStatus,
} from './webmcp/chatLobbyTools.js';
import { resolveMatchWinner } from '../game/replayManager.js';
import { buildHomeTools, type HomeToolActions } from './webmcp/homeTools.js';
import {
  WEBMCP_ENDED_TOOL_NAMES,
  resolveSessionStatus,
  resolveUnifiedSessionPhase,
  type WebMcpPhase,
  type WebMcpSessionInfo,
  type WebMcpUnifiedPhase,
} from './webmcp/session.js';

export { TACTICAL_SNAPSHOT_CAPS, buildTacticalSnapshot, readMarketPrice } from './webmcp/tacticalTools.js';
export {
  CHAT_LOG_LIMIT,
  CHAT_MAX_LENGTH,
  CHAT_RATE_LIMIT,
  CHAT_RATE_WINDOW_MS,
  ChatLog,
  buildLobbyStatus,
  type ChatLogEntry,
  type LobbyNetLike,
  type ChatMessageLike,
  type WebMcpClientSettingsPatch,
  type WebMcpLobbySlot,
  type WebMcpLobbyStatus,
} from './webmcp/chatLobbyTools.js';
export { buildGameRulesBrief } from './webmcp/gameRules.js';
export {
  WEBMCP_HOME_TOOL_NAMES,
  type HomeOpenLobbyEntry,
  type HomeSetupState,
  type HomeSkirmishPatch,
  type HomeToolActions,
} from './webmcp/homeTools.js';
export {
  NET_STATUS_REFRESH_MS,
  SESSION_STALL_MS,
  WEBMCP_ENDED_TOOL_NAMES,
  resolveSessionStatus,
  resolveUnifiedSessionPhase,
  resolveWebMcpPhase,
  shouldRefreshNetStatus,
  type WebMcpPhase,
  type WebMcpPhaseInputs,
  type WebMcpSessionInfo,
  type WebMcpSessionState,
  type WebMcpSessionStatus,
  type WebMcpUnifiedPhase,
} from './webmcp/session.js';

export const WEBMCP_READONLY_TOOL_NAMES = Object.freeze([
  'get_session_status',
  'get_game_rules',
  'get_match_status',
  'get_post_match_summary',
  'get_economy_status',
  'get_visible_units',
  'get_visible_buildings',
  'get_visible_enemies',
  'get_map_objectives',
  'get_tech_and_build_options',
  'get_sector_geography',
  'find_route',
  'describe_place',
  'find_placement',
  'get_command_status',
  'get_tactical_snapshot',
  'get_tactical_delta',
  'get_advice',
  'get_decision_options',
  'get_chat_history',
] as const);

/** Sections `get_sector_geography` can return. */
export const GEOGRAPHY_SECTIONS = Object.freeze([
  'urbanDistricts',
  'bridges',
  'tunnels',
  'edgePortals',
  'places',
  'links',
  'crossings',
  'sceneSites',
  'vignettes',
  'hazards',
] as const);

export const WEBMCP_DEV_TOOL_NAMES: readonly string[] = Object.freeze(import.meta.env?.DEV ? ['audit_map'] : []);

export const WEBMCP_ACTION_TOOL_NAMES = Object.freeze([
  'train_unit',
  'place_building',
  'issue_unit_order',
  'manage_unit_group',
  'research_tech',
  'sell_building',
  'repair_building',
  'set_rally_point',
  'upgrade_yard',
  'choose_doctrine',
  'set_directive',
  'trigger_superweapon',
  'set_camera_focus',
  'tour_map',
  'toggle_pause',
  'surrender',
  'trade_alloy',
  'send_chat',
  'reconnect_session',
  ...WEBMCP_EXPANSION_ACTION_TOOL_NAMES,
] as const);

/** `underAttack` lists own entities hit within this many ms (bridge memory, wall clock). */
export const UNDER_ATTACK_MEMORY_MS = 5_000;

/** Most places one `tour_map` call may visit (the default tour uses the same number). */
export const TOUR_MAP_MAX_PLACES = 6;

export const WEBMCP_TOOL_NAMES = Object.freeze([
  ...WEBMCP_READONLY_TOOL_NAMES,
  ...WEBMCP_DEV_TOOL_NAMES,
  ...WEBMCP_ACTION_TOOL_NAMES,
]);

/** Registered in a multiplayer lobby (before the match starts), in this order (#167, #298-#301). */
export const WEBMCP_LOBBY_TOOL_NAMES = Object.freeze([
  'get_session_status',
  'get_game_rules',
  'get_lobby_status',
  'set_ready',
  'wait_for_match_start',
  'set_callsign',
  'set_client_settings',
  'reconnect_session',
  'get_chat_history',
  'send_chat',
] as const);

export interface FogViewLike {
  isVisible?: (tx: number, tz: number) => boolean;
  isWorldVisible?: (wx: number, wz: number) => boolean;
  isExplored?: (tx: number, tz: number) => boolean;
  isWorldExplored?: (wx: number, wz: number) => boolean;
}

export interface WebMcpSimLike extends Omit<
  SimulationLike,
  'fog' | 'getTeamFog' | 'map' | 'disasters' | 'worldMechanics' | 'doomsday'
> {
  fog?: FogViewLike | null;
  teamFogs?: Array<FogViewLike | null>;
  getTeamFog?: (team: number) => FogViewLike | null;
  isEnemyTeam?: (teamA: number, teamB: number) => boolean;
  map?: {
    id?: string;
    name?: string;
    width?: number;
    size?: number;
    craterDepth?: Float32Array;
    worldToTile?: (wx: number, wz: number) => { tx: number; tz: number };
    getHeightAtWorld?: (wx: number, wz: number) => number;
    geoVents?: Array<Record<string, unknown>>;
    urbanDistricts?: Array<Record<string, unknown>>;
    bridges?: Array<Record<string, unknown>>;
    tunnels?: Array<Record<string, unknown>>;
    edgePortals?: Array<Record<string, unknown>>;
    vignettes?: Array<Record<string, unknown>>;
    stealthParks?: Array<Record<string, unknown>>;
    cryoLeaks?: Array<Record<string, unknown>>;
    streetTransformers?: Array<Record<string, unknown>>;
    collapsibleChokes?: Array<Record<string, unknown>>;
    worldGraph?: WorldGraph;
    sceneSites?: SceneSite[];
    landUseZones?: { size: number; grid: Uint8Array; zoneByIndex: readonly string[] };
    aiSiteLore?: Record<string, string>;
    initialCrystals?: Array<{ tx: number; tz: number; amount: number }>;
    seepNodes?: Array<{ tx: number; tz: number; reserve?: number; maxReserve?: number }>;
    oasisBasins?: Array<{ id?: string; tx: number; tz: number; x?: number; z?: number; radius?: number }>;
  };
  crystalSim?: {
    amount?: ArrayLike<number>;
    variant?: ArrayLike<number>;
  } | null;
  alerts?: Array<{
    team?: number | null;
    type?: string;
    /** `SimAlert` keeps its text here. */
    message?: string;
    text?: string;
    label?: string;
    x: number;
    z: number;
    time?: number;
  }>;
  /** The local player's radar pings, exactly as the HUD shows them (also kept on guests). */
  alertPings?: Array<{ id?: number; kind?: string; label?: string; x: number; z: number; age?: number }>;
  mutators?: Record<string, unknown>;
  gameMode?: GameModeId;
  victoryReason?: string | null;
  isNetClient?: boolean;
  orbitalSats?: Array<{ active?: boolean }>;
  orbitalSat?: { active?: boolean; team?: number } | null;
  waveSurvival?: {
    getSnapshot?: () => WaveSurvivalSnapshot;
    plannedComposition?: WaveCompositionPreviewItem[];
    [key: string]: unknown;
  } | null;
  doomsday?: {
    active?: boolean;
    getState?: (viewerTeam?: number) => DoomsdayTelemetryState | null | undefined;
    [key: string]: unknown;
  } | null;
  campaignKnowledge?: CampaignKnowledgeWorld | null;
  disasters?: {
    activeDisaster?: { type?: string } | null;
    getSortieRangeMult?: (entity: UnitState | BuildingState) => number;
    getUnitSpeedMult?: (unit: UnitState) => number;
    crashedHulks?: Array<Record<string, unknown>>;
    [key: string]: unknown;
  } | null;
  worldMechanics?: {
    sacredSites?: Array<Record<string, unknown>>;
    techLandmarks?: Array<{ id: number | string; type?: string; x: number; z: number; owner?: number }>;
    garrisons?: Array<{
      id: number;
      type?: string;
      x: number;
      z: number;
      owner?: number;
      destroyed?: boolean;
      occupants?: unknown[];
    }>;
    bridges?: Array<{ id: number; state?: string; x: number; z: number }>;
    sacredResonators?: Array<{ id: number; x: number; z: number; owner?: number }>;
    resonators?: Array<{ id: number; x: number; z: number; owner?: number }>;
    [key: string]: unknown;
  } | null;
  getPopUsage?: (team: number) => { used: number; queued: number; cap: number };
  isMcvPopCapExempt?: (team: number, type: string) => boolean;
  getEffectiveCost?: (team: number, base: number, kind?: 'unit' | 'building' | 'other') => number;
  hasPrereqs?: (team: number, reqs: string[]) => boolean;
  canQueueProduction?: (team: number, category: string, id: string) => boolean;
  canQueueResearch?: (team: number, id: string) => boolean;
  getNetCommandFailureReason?: (team: number, cmd: string, payload?: Record<string, unknown>) => CommandFailure | null;
}

export interface VisibleUnitSummary extends UnitTelemetryExtras {
  airlift?: {
    passengers: Array<{ id: number; type: string }>;
    cooldown: number;
    origin?: { x: number; z: number };
    destination?: { x: number; z: number };
  };
  id: number;
  type: string;
  team: number;
  isOwn: boolean;
  category: string;
  x: number;
  z: number;
  hp: number;
  maxHp: number;
  state: string;
  stance: string;
  isIdle: boolean;
  popCost?: number;
  cargo: number;
  cargoCapacity: number;
  hasRelicId: number | null;
}

export interface VisibleEnemyUnitSummary {
  id: number;
  type: string;
  team: number;
  category: string;
  x: number;
  z: number;
  hp: number;
  maxHp: number;
  state: string;
}

export interface VisibleBuildingSummary {
  id: number;
  type: string;
  team: number;
  isOwn: boolean;
  tx: number;
  tz: number;
  w: number;
  h: number;
  x: number;
  z: number;
  hp: number;
  maxHp: number;
  constructing: boolean;
  buildProgress: number;
  poweredOff: boolean;
  repairing: boolean;
  yardTier: number;
  upgradingTier: number;
  rocketStage?: string;
  rocketProgress?: number;
  wonderStage?: number;
  lockedDown?: boolean;
  queueLength: number;
  trainProgress: number;
  rallyPoint: { x: number; z: number } | null;
}

export interface VisibleEnemyBuildingSummary {
  id: number;
  type: string;
  team: number;
  tx: number;
  tz: number;
  w: number;
  h: number;
  x: number;
  z: number;
  hp: number;
  maxHp: number;
  constructing: boolean;
}

export interface VisibleSnapshot {
  localTeam: number;
  time: number;
  tick: number;
  mapId: string;
  gameOver: boolean;
  winner: number | null;
  victoryReason: string | null;
  ownUnits: VisibleUnitSummary[];
  ownBuildings: VisibleBuildingSummary[];
  visibleEnemies: {
    units: VisibleEnemyUnitSummary[];
    buildings: VisibleEnemyBuildingSummary[];
  };
  visibleCrystals: Array<{ tx: number; tz: number; x: number; z: number; amount: number; variant: string }>;
  visibleRelics: Array<{
    id: number;
    x: number;
    z: number;
    state: 'ground' | 'carried' | 'socketed';
    carrierId: number | null;
    carrierTeam: number | null;
    socketBuildingId: number | null;
    socketTeam: number | null;
    ownerTeam: number | null;
    exposed: boolean;
    actionHint: string;
  }>;
  visibleCaches: Array<{ id: unknown; kind: unknown; x: number; z: number; isDropPod: boolean }>;
  visibleVaults: Array<{ id: unknown; x: number; z: number; hp: number }>;
  visibleObjectives: {
    salvageNodes: Array<{
      id: number;
      tx: number | undefined;
      tz: number | undefined;
      x: number;
      z: number;
      owner: number;
      visibleNow?: boolean;
      captureProgress?: number;
    }>;
    scrapFields: Array<{ id: number; x: number; z: number; amount: number }>;
    /** Generated maps use string ids (`substation_0`); hand-made fixtures may use numbers. Keep the type. */
    techLandmarks: Array<{ id: number | string; type: string | undefined; x: number; z: number; owner: number }>;
    bridges: Array<{ id: number; state: string | undefined; x: number; z: number }>;
    garrisons: Array<{ id: number; type: string | undefined; x: number; z: number; owner: number; occupants: number }>;
    sacredResonators: Array<{ id: number; x: number; z: number; owner: number }>;
    ruleSites: Array<{
      id: string;
      kitId: string;
      name: string;
      zone: string;
      ruleHost: string;
      tx: number;
      tz: number;
      x: number;
      z: number;
    }>;
  };
}

interface JsonSchemaPropertyLike {
  /** One JSON type, or several (any may match), e.g. `['string', 'integer']` for map object ids. */
  type?: string | string[];
  enum?: string[];
  minimum?: number;
  maximum?: number;
  items?: { type?: string };
  description?: string;
}

interface JsonSchemaLike {
  type?: string;
  properties?: Record<string, JsonSchemaPropertyLike>;
  required?: string[];
  additionalProperties?: boolean;
  [key: string]: unknown;
}

export interface WebMcpToolDefinitionLike {
  name: string;
  description: string;
  inputSchema: JsonSchemaLike;
  annotations?: {
    readOnlyHint?: boolean;
    destructiveHint?: boolean;
    consequentialHint?: boolean;
    idempotentHint?: boolean;
    openWorldHint?: boolean;
  };
  execute: (args: Record<string, unknown>, client?: unknown) => Promise<string> | string;
}

export interface ModelContextBridgeLike {
  registerTool?: (def: WebMcpToolDefinitionLike, opts?: { signal?: AbortSignal }) => unknown;
  unregisterTool?: (name: string) => void;
  provideContext?: (ctx: { tools: WebMcpToolDefinitionLike[] }) => void;
  clearContext?: () => void;
}

export type WebMcpCommandStatus = 'applied' | 'rejected' | 'held' | 'sent' | 'unsent';

export interface WebMcpDispatchResult {
  ok: boolean;
  remote?: boolean;
  error?: string;
  /** applied (ran), held (queued for the intro start), sent (no answer), rejected, unsent. */
  status?: WebMcpCommandStatus;
  /** Guest command sequence number the host answered (the `cmd_ack` seq). */
  commandId?: number;
  /** Optional client-supplied idempotency key. */
  requestId?: string;
  /** True when the host replayed a cached outcome for a retried `requestId`. */
  deduplicated?: boolean;
  /** Refusal code (`INSUFFICIENT_CREDITS`, ...) and the team's own have/need. */
  reason?: string;
  have?: number;
  need?: number;
  missing?: string[];
}

/** A NetSession `cmd_ack` as a dispatch result for the bridge. */
export function ackToDispatchResult(ack: {
  seq: number;
  status: WebMcpCommandStatus;
  requestId?: string;
  deduplicated?: boolean;
  reason?: string;
  have?: number;
  need?: number;
  missing?: string[];
}): WebMcpDispatchResult {
  return {
    ok: ack.status !== 'rejected' && ack.status !== 'unsent',
    remote: true,
    status: ack.status,
    ...(ack.seq ? { commandId: ack.seq } : {}),
    ...(ack.requestId ? { requestId: ack.requestId } : {}),
    ...(ack.deduplicated ? { deduplicated: true } : {}),
    ...(ack.reason ? { reason: ack.reason } : {}),
    ...(ack.have !== undefined ? { have: ack.have } : {}),
    ...(ack.need !== undefined ? { need: ack.need } : {}),
    ...(ack.missing?.length ? { missing: [...ack.missing] } : {}),
  };
}

export interface WaveSurvivalWebMcpPortalSummary {
  id: string;
  name: string;
  sector?: string;
  tx: number;
  tz: number;
  x: number;
  z: number;
}

export interface WaveSurvivalWebMcpSummary {
  wave: number;
  targetWaves: number | null;
  phase: WavePhase;
  phaseTimeLeft: number;
  timeToNextWave: number;
  remainingHostiles: number;
  totalWaveHostiles: number;
  threatClass: WaveThreatClass;
  waveFaction: string;
  isBossWave: boolean;
  activePortals: WaveSurvivalWebMcpPortalSummary[];
  score: number;
  activeEvent: string | null;
  intelUnlocked: boolean;
  compositionPreview: WaveCompositionPreviewItem[] | null;
}

export type DoomsdayWebMcpSummary = DoomsdayTelemetryState;

export type NomadicWebMcpMcvStatus = 'settled' | 'packing' | 'deploying' | 'transit' | 'eliminated' | 'observer';

export interface NomadicWebMcpOasisSummary {
  id: number;
  tx: number;
  tz: number;
  x: number;
  z: number;
  radiusTiles: number;
  spawnedAtSec: number;
  crystalTiles: number;
  scrapFieldId: number | null;
  explored: boolean;
}

export interface NomadicWebMcpEnemyMcvSummary {
  id: number;
  team: number;
  x: number;
  z: number;
  yardTier: number;
  state: string;
}

export interface NomadicWebMcpSummary {
  active: boolean;
  depletionRate: NomadicDepletionRate;
  suddenDeathMcv: boolean;
  maxYardCount: NomadicMaxYardCount;
  buildingCap: number;
  packDurationSec: number;
  salvageRefundMult: number;
  reserveScale: number;
  elapsedSec: number;
  mcvStatus: NomadicWebMcpMcvStatus;
  yardTier: number | null;
  packProgress: number | null;
  localReservePct: number | null;
  nonWallBuildings: number;
  yards: number;
  mcvs: number;
  relocationsCompleted: number;
  suddenDeathEliminated: boolean;
  activeOases: NomadicWebMcpOasisSummary[];
  visibleEnemyMcvs: NomadicWebMcpEnemyMcvSummary[];
  director: {
    nextOasisBloomIn: number;
    oasisBloomsTriggered: number;
    dropPodsTriggered: number;
    cataclysmsTriggered: number;
    creepingCataclysmEnabled: boolean;
  };
}

export interface MonolithSiegeWebMcpSummary {
  active: boolean;
  role: SiegeRole | 'observer';
  timeRemainingSec: number;
  siegeDurationSec: number;
  elapsedSec: number;
  clockFillPct: number;
  reliefArrived: boolean;
  breachPhase: CitadelBreachPhase;
  citadelTier: CitadelTier;
  defenderResources: MonolithDefenderResources;
  citadelIntegrityPct: number;
  outerBaileyPct: number;
  innerKeepPct: number;
  outerBaileyStanding: number;
  outerBaileyTotal: number;
  innerKeepStanding: number;
  innerKeepTotal: number;
  defenderTeams: number[];
  attackerTeams: number[];
  firstOuterBreachAtSec: number | null;
  firstInnerBreachAtSec: number | null;
  citadelRevealed: boolean;
  citadelCenter: { tx: number; tz: number; x: number; z: number } | null;
}

export interface GauntletWebMcpObjectiveSummary {
  id: string;
  label: string;
  priority: 'primary' | 'secondary';
  kind: GauntletObjectiveKind;
  completed: boolean;
  current: number;
  target: number;
  x: number | null;
  z: number | null;
}

export interface GauntletWebMcpCheckpointSummary {
  id: string;
  label: string;
  reached: boolean;
  reachedAtSec: number | null;
  revealed: boolean;
  x: number | null;
  z: number | null;
}

export interface GauntletWebMcpAlertedSectorSummary {
  id: string;
  label: string;
  alarmState: 'alerting' | 'alarmed';
  alarmTimer: number;
  x: number;
  z: number;
}

export interface GauntletWebMcpSummary {
  active: boolean;
  operationId: string;
  loadoutId: GauntletLoadoutId;
  difficulty: string;
  outcome: 'ongoing' | 'victory' | 'defeat';
  elapsedSec: number;
  squadAlive: number;
  squadStart: number;
  preservationPct: number;
  pendingSkydropCount: number;
  primaryCompleted: number;
  primaryTotal: number;
  secondaryCompleted: number;
  secondaryTotal: number;
  checkpointsClaimed: number;
  checkpointsTotal: number;
  projectedMedal: GauntletMedal;
  medalBreakdown: GauntletMedalBreakdown | null;
  alertedSectors: number;
  visibleAlertedSectors: GauntletWebMcpAlertedSectorSummary[];
  objectives: GauntletWebMcpObjectiveSummary[];
  checkpoints: GauntletWebMcpCheckpointSummary[];
}

export type WebMcpCommandStatusLookup = (commandIdOrRequestId: number | string) => {
  seq: number;
  status: WebMcpCommandStatus;
  requestId?: string;
  deduplicated?: boolean;
  reason?: string;
  have?: number;
  need?: number;
  missing?: string[];
} | null;

export interface WebMcpBridgeOptions {
  modelContext?: ModelContextBridgeLike | null;
  getSim?: () => WebMcpSimLike | null;
  sim?: WebMcpSimLike | null;
  getLocalTeam?: () => number;
  dispatchCommand?: (
    cmd: string,
    payload: Record<string, unknown>,
    opts?: { requestId?: string }
  ) => boolean | WebMcpDispatchResult | Promise<WebMcpDispatchResult>;
  getCommandStatus?: WebMcpCommandStatusLookup;
  reconnectSession?: () => boolean;
  setCallsign?: (callsign: string) => { ok: boolean; callsign?: string; error?: string } | boolean;
  setClientSettings?: (
    patch: WebMcpClientSettingsPatch
  ) => { ok: boolean; settings?: Record<string, unknown>; error?: string } | boolean;
  setCameraFocus?: (x: number, z: number, opts?: { entityId?: number }) => boolean | void;
  getCameraPose?: () => CameraPose | null;
  playCameraPath?: (path: CameraPath) => boolean | void;
  setPaused?: (paused: boolean) => boolean | void;
  togglePause?: () => boolean | void;
  isPaused?: () => boolean;
  paused?: boolean;
  isOnline?: () => boolean;
  isReplay?: () => boolean;
  /** True while the local user observes (replay playback or spectator host): every command is refused. */
  isObserving?: () => boolean;
  /** Optional FoW/intel bypass for observer/replay WebMCP callers (also active when `localTeam < 0`). */
  ignoreFog?: boolean | (() => boolean);
  /** Optional campaign knowledge world provider for FoW-safe campaign readouts (#332). */
  getCampaignKnowledge?: () => CampaignKnowledgeWorld | null;
  onAction?: (info: { cmd: string; payload: Record<string, unknown>; summary: string; remote: boolean }) => void;
  /** Multiplayer link state for `get_match_status.session` (#167). */
  getSessionInfo?: () => WebMcpSessionInfo | null;
  /** Wall clock in ms (tests inject one). Never handed to the simulation. */
  now?: () => number;
  /** Sends a chat line as the local player (`NetSession.sendChat`); received lines arrive by `noteChat`. */
  sendChat?: (text: string, scope: 'all' | 'ally') => boolean;
  /** The multiplayer lobby, or null outside one (`get_lobby_status`). */
  getLobbyStatus?: () => WebMcpLobbyStatus | null;
  /** Sets the local player's own ready flag (`set_ready`). */
  setReady?: (ready: boolean) => boolean;
  /** Awaits a unified phase transition (used by `wait_for_match_start`). */
  waitForPhase?: (
    targets: WebMcpUnifiedPhase[],
    timeoutMs: number
  ) => Promise<{ ok: boolean; phase: WebMcpUnifiedPhase; timedOut?: boolean }>;
  /** Homepage setup & launch actions for `home` phase discovery tools. */
  homeActions?: HomeToolActions | null;
  enabled?: boolean;
  allowDevTools?: boolean;
}

interface RunCommandResult {
  ok: boolean;
  error?: string;
  remote?: boolean;
  status?: WebMcpCommandStatus;
  commandId?: number;
  requestId?: string;
  deduplicated?: boolean;
  cmd?: string;
  payload?: Record<string, unknown>;
  /** Code from the local pre-check or the host's reply (`INSUFFICIENT_CREDITS`, `POP_CAP`, ...). */
  reason?: string;
  have?: number;
  need?: number;
  missing?: string[];
}

const FAILURE_TEXT: Record<string, string> = {
  UNKNOWN_TYPE: 'unknown or unavailable type',
  TEAM_DEFEATED: 'your team is defeated',
  MISSING_PREREQ: 'missing prerequisites',
  QUEUE_FULL: 'queue is full',
  BUILD_PENDING: 'a structure is already queued or waiting to be placed',
  POP_CAP: 'population cap reached (upgrade the Construction Yard)',
  INSUFFICIENT_CREDITS: 'not enough Vitrix credits',
  INSUFFICIENT_ALLOY: 'not enough Alloy',
  ALREADY_RESEARCHED: 'already researched',
  ALREADY_QUEUED: 'already queued',
  INVALID_AMOUNT: 'amount must be a positive number',
  CREDIT_STORAGE_FULL: 'credit storage is full',
  ALLOY_STORAGE_FULL: 'Alloy storage is full',
  OUT_OF_INFLUENCE: 'outside build range',
  BLOCKED_BY_PROP: 'blocked by a prop',
  BLOCKED_EXIT_ZONE: 'blocks a production exit',
  BLOCKED_TERRAIN: 'blocked terrain',
  BLOCKED_ENTITY: 'blocked by a unit or structure',
  BUILDING_CAP: 'structure cap reached for Nomadic Protocol',
  YARD_CAP: 'maximum Construction Yards reached for Nomadic Protocol',
  ZERO_BASE_MODE: 'base building and unit training are disabled in Tactical Gauntlet',
  NOT_YOUR_UNIT: 'no alive local-team units matched',
  INVALID_COORDS: 'coordinates must be finite numbers',
  BUILDING_NOT_FOUND: 'owned building not found',
  NO_TARGET: 'target is missing or invalid',
  NOT_IN_MATCH: 'not currently in an active match',
  NO_SEAT: 'this client does not hold a commanding seat in the match',
  UNSUPPORTED_COMMAND: 'unsupported command',
  ALREADY_MAX_TIER: 'Construction Yard is already at maximum tier',
  REJECTED: 'rejected by the simulation',
};

/** A queue without the guest's pending (unconfirmed) entries: what the host holds. */
function authoritative<T>(queue: readonly T[] | null | undefined): T[] {
  return Array.isArray(queue) ? queue.filter((e) => !isOptimisticQueueEntry(e)) : [];
}

/** Plain text for a command failure code (the host's `cmd_ack` reason or a local pre-check). */
export function commandFailureText(code: string | null | undefined): string {
  return (code && FAILURE_TEXT[code]) || FAILURE_TEXT.REJECTED;
}

/** The delivery fields of a successful command result: remote, status and (guests) commandId. */
function commandOutcome(res: RunCommandResult): {
  remote: boolean;
  status: WebMcpCommandStatus;
  commandId?: number;
  requestId?: string;
  deduplicated?: boolean;
} {
  return {
    remote: Boolean(res.remote),
    status: res.status || (res.remote ? 'sent' : 'applied'),
    ...(res.commandId !== undefined ? { commandId: res.commandId } : {}),
    ...(res.requestId ? { requestId: res.requestId } : {}),
    ...(res.deduplicated ? { deduplicated: true } : {}),
  };
}

/** `{ ok: false }` result for a failure code, with the team's own have/need and missing prerequisites. */
export function failureResult(cmd: string, failure: CommandFailure | { code: string }): RunCommandResult {
  const f = failure as CommandFailure;
  const detail =
    f.code === 'MISSING_PREREQ' && f.missing?.length
      ? `: ${f.missing.join(', ')}`
      : f.have !== undefined && f.need !== undefined
        ? ` (have ${f.have}, need ${f.need})`
        : '';
  return {
    ok: false,
    reason: f.code,
    ...(f.have !== undefined ? { have: f.have } : {}),
    ...(f.need !== undefined ? { need: f.need } : {}),
    ...(f.missing?.length ? { missing: [...f.missing] } : {}),
    error: `Command "${cmd}" refused: ${FAILURE_TEXT[f.code] || f.code.toLowerCase()}${detail}`,
  };
}

function getFogForTeam(sim: WebMcpSimLike | null | undefined, localTeam: number): FogViewLike | null {
  if (!sim) return null;
  if (localTeam === (sim.localTeam ?? 0)) {
    return sim.fog || null;
  }
  if (typeof sim.getTeamFog === 'function') {
    return sim.getTeamFog(localTeam) || null;
  }
  return sim.teamFogs?.[localTeam] || sim.fog || null;
}

export function isTileVisible(
  sim: WebMcpSimLike | null | undefined,
  tx: number,
  tz: number,
  localTeam: number = sim?.localTeam ?? 0
): boolean {
  const fog = getFogForTeam(sim, localTeam);
  if (!fog || !Number.isFinite(tx) || !Number.isFinite(tz)) return false;
  if (typeof fog.isVisible === 'function') {
    return Boolean(fog.isVisible(Math.floor(tx), Math.floor(tz)));
  }
  return false;
}

export function isTileExplored(
  sim: WebMcpSimLike | null | undefined,
  tx: number,
  tz: number,
  localTeam: number = sim?.localTeam ?? 0
): boolean {
  const fog = getFogForTeam(sim, localTeam);
  if (!fog) return true;
  if (!Number.isFinite(tx) || !Number.isFinite(tz)) return false;
  const gx = Math.floor(tx);
  const gz = Math.floor(tz);
  if (typeof fog.isVisible === 'function' && fog.isVisible(gx, gz)) return true;
  if (typeof fog.isExplored === 'function' && fog.isExplored(gx, gz)) return true;
  return false;
}

export function isWorldPositionExplored(
  sim: WebMcpSimLike | null | undefined,
  wx: number,
  wz: number,
  localTeam: number = sim?.localTeam ?? 0
): boolean {
  const fog = getFogForTeam(sim, localTeam);
  if (!fog) return true;
  if (!Number.isFinite(wx) || !Number.isFinite(wz)) return false;
  const tile = sim?.map?.worldToTile?.(wx, wz) || {
    tx: Math.floor(wx / TILE_SIZE),
    tz: Math.floor(wz / TILE_SIZE),
  };
  return isTileExplored(sim, tile.tx, tile.tz, localTeam);
}

interface CrossingHostLike {
  id?: string | number;
  kind?: string;
  state?: string;
  tx?: number;
  tz?: number;
  x?: number;
  z?: number;
  ax?: number;
  az?: number;
  bx?: number;
  bz?: number;
}

type FindLinksForCrossing = (
  id: string | number,
  tx: number,
  tz: number,
  kind: string,
  ax?: number,
  az?: number,
  bx?: number,
  bz?: number
) => Link[];

/**
 * Road link states as `team` last saw them (#101). A link is severed when it was broken at map
 * start (part of the map's geography), or when a bridge or choke on it was destroyed or collapsed
 * while the team could see it (the same fog memory the minimap reads). A crossing destroyed out of
 * sight leaves the link as it was last seen.
 */
export function getLastSeenLinkStates(
  sim: WebMcpSimLike | null | undefined,
  team: number = sim?.localTeam ?? 0
): Map<number, Link['state']> {
  const out = new Map<number, Link['state']>();
  const links = sim?.map?.worldGraph?.links;
  if (!sim || !Array.isArray(links)) return out;
  const wm = (sim.worldMechanics || {}) as {
    bridges?: CrossingHostLike[];
    collapsibleChokes?: CrossingHostLike[];
    _findLinksForCrossing?: FindLinksForCrossing;
  };
  const fog = getFogForTeam(sim, team);
  const find: FindLinksForCrossing =
    typeof wm._findLinksForCrossing === 'function'
      ? wm._findLinksForCrossing.bind(wm)
      : (id) =>
          links.filter((l) =>
            (l.crossings || []).some((c) => c.bridgeId !== undefined && String(c.bridgeId) === String(id))
          );
  const liveCause = new Set<number>();
  const seenCause = new Set<number>();
  const hostWorld = (h: CrossingHostLike) => ({
    x: typeof h.x === 'number' ? h.x : ((h.tx ?? 0) + 0.5) * TILE_SIZE,
    z: typeof h.z === 'number' ? h.z : ((h.tz ?? 0) + 0.5) * TILE_SIZE,
  });
  for (const br of Array.isArray(wm.bridges) ? wm.bridges : []) {
    if (!br) continue;
    const matched = find(br.id ?? '', br.tx ?? 0, br.tz ?? 0, br.kind ?? 'bridge', br.ax, br.az, br.bx, br.bz);
    if (matched.length === 0) continue;
    if (br.state === 'destroyed') for (const l of matched) liveCause.add(l.id);
    const mem = getRememberedBridge(sim, { ...br, ...hostWorld(br) }, team, !fog, fog ?? undefined);
    if (mem.state === 'destroyed') for (const l of matched) seenCause.add(l.id);
  }
  for (const ch of Array.isArray(wm.collapsibleChokes) ? wm.collapsibleChokes : []) {
    if (!ch) continue;
    const matched = find(ch.id ?? '', ch.tx ?? 0, ch.tz ?? 0, ch.kind ?? 'tunnel');
    if (matched.length === 0) continue;
    if (ch.state === 'collapsed') for (const l of matched) liveCause.add(l.id);
    const mem = getRememberedChoke(sim, { ...ch, ...hostWorld(ch) }, team, !fog, fog ?? undefined);
    if (mem.state === 'collapsed') for (const l of matched) seenCause.add(l.id);
  }
  for (const l of links) {
    if (!l) continue;
    if (l.state === 'severed' && !liveCause.has(l.id)) {
      out.set(l.id, 'severed');
    } else {
      out.set(l.id, seenCause.has(l.id) ? 'severed' : 'intact');
    }
  }
  return out;
}

export function isWorldPositionVisible(
  sim: WebMcpSimLike | null | undefined,
  wx: number,
  wz: number,
  localTeam: number = sim?.localTeam ?? 0
): boolean {
  const fog = getFogForTeam(sim, localTeam);
  if (!fog || !Number.isFinite(wx) || !Number.isFinite(wz)) return false;
  if (typeof fog.isWorldVisible === 'function') {
    return Boolean(fog.isWorldVisible(wx, wz));
  }
  if (typeof fog.isVisible === 'function') {
    const tx = Math.floor(wx / TILE_SIZE);
    const tz = Math.floor(wz / TILE_SIZE);
    return Boolean(fog.isVisible(tx, tz));
  }
  return false;
}

export function isBuildingFootprintVisible(
  sim: WebMcpSimLike | null | undefined,
  building: BuildingState | null | undefined,
  localTeam: number = sim?.localTeam ?? 0
): boolean {
  const fog = getFogForTeam(sim, localTeam);
  if (!fog || !building) return false;
  if (Number.isFinite(building.tx) && Number.isFinite(building.tz)) {
    const w = Math.max(1, Math.floor(building.w || 1));
    const h = Math.max(1, Math.floor(building.h || 1));
    for (let dz = 0; dz < h; dz++) {
      for (let dx = 0; dx < w; dx++) {
        if (fog.isVisible?.(building.tx + dx, building.tz + dz)) {
          return true;
        }
      }
    }
    return false;
  }
  return isWorldPositionVisible(sim, building.x, building.z, localTeam);
}

function isAllyOrOwn(
  sim: WebMcpSimLike | null | undefined,
  localTeam: number,
  team: number | null | undefined
): boolean {
  if (team === localTeam) return true;
  if (team == null || team < 0) return false;
  if (typeof sim?.isAllyTeam === 'function') {
    return Boolean(sim.isAllyTeam(localTeam, team));
  }
  const a = sim?.teams?.[localTeam]?.allianceTeam;
  const b = sim?.teams?.[team]?.allianceTeam;
  return a != null && b != null && a === b;
}

function isEnemy(sim: WebMcpSimLike | null | undefined, localTeam: number, team: number | null | undefined): boolean {
  if (team == null || team < 0 || team === localTeam) return false;
  if (typeof sim?.isEnemyTeam === 'function') {
    return Boolean(sim.isEnemyTeam(localTeam, team));
  }
  return !isAllyOrOwn(sim, localTeam, team);
}

/** Same rules as `buildVisibleSnapshot`: cloaked, stealthed and armed sleepers never count as seen. */
function isEntityVisibleTo(sim: WebMcpSimLike, entity: UnitState | BuildingState, localTeam: number): boolean {
  const visSim = sim as unknown as VisibilitySimLike;
  if (entity.kind === 'building') {
    return (
      !isEnemySleeperHiddenToViewer(entity as unknown as VisibilityBuildingLike, visSim, localTeam, false) &&
      isBuildingFootprintVisible(sim, entity as BuildingState, localTeam)
    );
  }
  return (
    !isEnemyUnitConcealedToViewer(entity as unknown as VisibilityUnitLike, visSim, localTeam, false) &&
    isWorldPositionVisible(sim, entity.x, entity.z, localTeam)
  );
}

/** One answer for unknown, destroyed and fogged ids, so a client cannot tell which ids exist. */
function notVisibleError(what: string, id: unknown): string {
  return `${what} ${String(id)} is not visible: unknown, destroyed, or hidden in Fog of War`;
}

/**
 * Strict FoW / Radar Recon gate for Siege Protocol wave composition previews (#189).
 * Composition preview is revealed only when `ignoreFog` / `localTeam < 0` applies, or when
 * `localTeam` (or an allied, non-defeated defender) has an operational Radar, owns an
 * Overwatch Spire, or has an active Starshield pass.
 */
export function hasSiegeWaveIntelForWebMcp(
  sim: WebMcpSimLike | null | undefined,
  localTeam: number = sim?.localTeam ?? 0,
  ignoreFog = false
): boolean {
  return hasSiegeWaveIntelCore(sim, localTeam, ignoreFog, (s, lt, tid) => isAllyOrOwn(s as WebMcpSimLike, lt, tid));
}

/** Builds the read-only Siege Protocol WebMCP summary (null outside `siege_protocol`). */
export function buildWaveSurvivalWebMcpSummary(
  sim: WebMcpSimLike | null | undefined,
  localTeam: number = sim?.localTeam ?? 0,
  ignoreFog = false
): WaveSurvivalWebMcpSummary | null {
  if (!sim || sim.gameMode !== 'siege_protocol' || !sim.waveSurvival) return null;
  const wsSnap = typeof sim.waveSurvival.getSnapshot === 'function' ? sim.waveSurvival.getSnapshot() : null;
  if (!wsSnap) return null;

  const inWavePhase = wsSnap.phase === 'telegraph' || wsSnap.phase === 'spawning' || wsSnap.phase === 'active';
  const intelUnlocked = hasSiegeWaveIntelForWebMcp(sim, localTeam, ignoreFog);
  const rawComp = wsSnap.compositionPreview ?? sim.waveSurvival.plannedComposition ?? null;
  const compositionPreview: WaveCompositionPreviewItem[] | null =
    inWavePhase && intelUnlocked && Array.isArray(rawComp)
      ? rawComp.map((c) => ({
          unitType: c.unitType,
          count: c.count,
          ...(c.veterancy ? { veterancy: c.veterancy } : {}),
        }))
      : null;

  const round2 = (v: number): number => Math.round((Number(v) || 0) * 100) / 100;
  return {
    wave: wsSnap.wave,
    targetWaves: wsSnap.targetWaves ?? null,
    phase: wsSnap.phase,
    phaseTimeLeft: round2(wsSnap.phaseTimeLeft),
    timeToNextWave: round2(wsSnap.timeToNextWave),
    remainingHostiles: wsSnap.remainingHostiles,
    totalWaveHostiles: wsSnap.totalWaveHostiles,
    threatClass: wsSnap.threatClass,
    waveFaction: wsSnap.waveFaction,
    isBossWave: Boolean(wsSnap.isBossWave),
    activePortals: (wsSnap.activePortals || []).map((p: SiegePortalDef) => ({
      id: p.id,
      name: p.name,
      ...(p.sector ? { sector: p.sector } : {}),
      tx: p.tx,
      tz: p.tz,
      x: round1(p.x ?? (p.tx + 0.5) * TILE_SIZE),
      z: round1(p.z ?? (p.tz + 0.5) * TILE_SIZE),
    })),
    score: wsSnap.score,
    activeEvent: wsSnap.activeEvent ?? null,
    intelUnlocked,
    compositionPreview,
  };
}

/** Builds the read-only Doomsday Protocol WebMCP summary (null outside `superweapon_race`). */
export function buildDoomsdayWebMcpSummary(
  sim: WebMcpSimLike | null | undefined,
  localTeam: number = sim?.localTeam ?? 0,
  ignoreFog = false
): DoomsdayWebMcpSummary | null {
  if (!sim || sim.gameMode !== 'superweapon_race' || !sim.doomsday) return null;
  const viewerTeam = ignoreFog || localTeam < 0 ? -1 : localTeam;
  const state = typeof sim.doomsday.getState === 'function' ? sim.doomsday.getState(viewerTeam) : null;
  if (!state || state.active === false) return null;

  const round2 = (v: number): number => Math.round((Number(v) || 0) * 100) / 100;
  const maskPos = (revealed: boolean, x: number | null, z: number | null): { x: number | null; z: number | null } =>
    revealed && x !== null && z !== null && Number.isFinite(x) && Number.isFinite(z)
      ? { x: round1(x), z: round1(z) }
      : { x: null, z: null };

  return {
    active: Boolean(state.active),
    config: { ...state.config },
    economyMult: round2(state.economyMult),
    techTimeMult: round2(state.techTimeMult),
    catalystCapLimit: state.catalystCapLimit ?? null,
    strikeWindupSec: round2(state.strikeWindupSec),
    elapsedSec: round2(state.elapsedSec),
    globalTelemetry: Boolean(state.globalTelemetry),
    teams: (state.teams || []).map((t) => ({
      ...t,
      nextReadySec: t.nextReadySec !== null ? round2(t.nextReadySec) : null,
      wonderCountdownRemaining: t.wonderCountdownRemaining !== null ? round2(t.wonderCountdownRemaining) : null,
      cannons: (t.cannons || []).map((c) => {
        const revealed = Boolean(c.revealed);
        const pos = maskPos(revealed, c.x, c.z);
        return {
          ...c,
          cooldownRemaining: round2(c.cooldownRemaining),
          fullCooldown: round2(c.fullCooldown),
          revealed,
          x: pos.x,
          z: pos.z,
        };
      }),
      wonders: (t.wonders || []).map((w) => {
        const revealed = Boolean(w.revealed);
        const pos = maskPos(revealed, w.x, w.z);
        return {
          ...w,
          countdownRemaining: round2(w.countdownRemaining),
          revealed,
          x: pos.x,
          z: pos.z,
        };
      }),
    })),
    pendingStrikes: (state.pendingStrikes || []).map((s) => {
      const revealed = Boolean(s.revealed);
      const pos = maskPos(revealed, s.x, s.z);
      return {
        ...s,
        delayRemaining: round2(s.delayRemaining),
        launchedAtSec: round2(s.launchedAtSec),
        revealed,
        x: pos.x,
        z: pos.z,
      };
    }),
    wonderVictory: {
      ...state.wonderVictory,
      timeLeft: round2(state.wonderVictory.timeLeft),
    },
    announcements: (state.announcements || []).map((a) => {
      const revealed = Boolean(a.revealed);
      const pos = maskPos(revealed, a.x, a.z);
      return {
        ...a,
        time: round2(a.time),
        revealed,
        x: pos.x,
        z: pos.z,
      };
    }),
  };
}

/** Computes local reserve % (0..100) around `anchor` (Vitrix + Seep + Scrap), matching Caravan HUD. */
function computeNomadicLocalReservePct(
  sim: WebMcpSimLike,
  anchorX: number,
  anchorZ: number,
  reserveScale: number,
  activeOases: readonly NomadicOasisEntry[]
): number {
  const vitrixRadius = 64;
  const scrapRadius = 46;

  const { vitrixRemaining, vitrixBaseline, seepRemaining, seepBaseline, scrapRemaining, scrapBaseline } =
    computeNomadicReserveMetrics(sim, anchorX, anchorZ, vitrixRadius, scrapRadius, reserveScale, activeOases);

  const reserveRemaining = vitrixRemaining + seepRemaining + scrapRemaining * 0.5;
  const reserveBaseline = Math.max(vitrixBaseline + seepBaseline + scrapBaseline * 0.5, reserveRemaining);
  if (reserveBaseline <= 0 || !Number.isFinite(reserveRemaining) || !Number.isFinite(reserveBaseline)) {
    return 0;
  }
  return clamp(Math.round((reserveRemaining / reserveBaseline) * 100), 0, 100);
}

/** Builds the read-only Nomadic Protocol WebMCP summary (null outside `nomadic_mcv`). */
export function buildNomadicWebMcpSummary(
  sim: WebMcpSimLike | null | undefined,
  localTeam: number = sim?.localTeam ?? 0,
  ignoreFog = false
): NomadicWebMcpSummary | null {
  if (!sim || sim.gameMode !== 'nomadic_mcv') return null;
  const nomadicObj = sim.nomadic as
    | {
        active?: boolean;
        getState?: () => NomadicState;
        activeOases?: NomadicOasisEntry[];
        config?: Record<string, unknown>;
        reserveScale?: number;
      }
    | null
    | undefined;
  if (!nomadicObj || nomadicObj.active === false) return null;
  const state = typeof nomadicObj.getState === 'function' ? nomadicObj.getState() : null;
  const cfg = normalizeNomadicConfig(state?.config || sim.nomadicConfig || undefined);
  const reserveScale =
    typeof state?.reserveScale === 'number' && Number.isFinite(state.reserveScale)
      ? state.reserveScale
      : getNomadicReserveScale(cfg.depletionRate);
  const round2 = (v: number): number => Math.round((Number(v) || 0) * 100) / 100;

  const isObserver = localTeam < 0;
  const unmasked = ignoreFog || isObserver;

  let mcvStatus: NomadicWebMcpMcvStatus = isObserver ? 'observer' : 'eliminated';
  let yardTier: number | null = null;
  let packProgress: number | null = null;
  let localReservePct: number | null = isObserver ? null : 0;
  let nonWallBuildings = 0;
  let yards = 0;
  let mcvs = 0;
  let relocationsCompleted = isObserver ? Math.max(0, Math.round(Number(state?.totalRelocations) || 0)) : 0;
  let suddenDeathEliminated = false;

  const rawOases = Array.isArray(state?.activeOases)
    ? state.activeOases
    : Array.isArray(nomadicObj.activeOases)
      ? nomadicObj.activeOases
      : [];

  if (!isObserver) {
    const teamDefeated = Boolean(sim.teams?.[localTeam]?.defeated);
    const teamStat = state?.teamStats?.[localTeam];
    relocationsCompleted = Math.max(0, Math.round(Number(teamStat?.relocations) || 0));
    suddenDeathEliminated = Boolean(teamStat?.suddenDeathEliminated);

    let primaryYard: BuildingState | null = null;
    for (const b of sim.buildings || []) {
      if (!b || b.hp <= 0 || b.team !== localTeam) continue;
      if (!BUILDINGS[b.type]?.isWall) nonWallBuildings++;
      if (b.type === 'yard') {
        yards++;
        if (!primaryYard || (primaryYard.packing && !b.packing)) {
          primaryYard = b;
        }
      }
    }

    let primaryMcv: UnitState | null = null;
    for (const u of sim.units || []) {
      if (!u || u.hp <= 0 || u.team !== localTeam) continue;
      if (u.type === 'mcv' || UNITS[u.type]?.isMcv) {
        mcvs++;
        if (!primaryMcv) primaryMcv = u;
      }
    }

    if (primaryYard && !teamDefeated) {
      yardTier = clamp(Math.round(Number(primaryYard.yardTier) || 1), 1, 4);
      if (primaryYard.packing) {
        mcvStatus = 'packing';
        packProgress = round2(clamp(Number(primaryYard.packProgress) || 0, 0, 1));
      } else if ((primaryYard.buildProgress ?? 1) < 1) {
        mcvStatus = 'deploying';
      } else {
        mcvStatus = 'settled';
      }
    } else if (primaryMcv && !teamDefeated) {
      mcvStatus = 'transit';
      yardTier = clamp(Math.round(Number(primaryMcv.yardTier) || 1), 1, 4);
    } else {
      mcvStatus = 'eliminated';
    }

    const anchor = primaryYard || primaryMcv;
    if (anchor && Number.isFinite(anchor.x) && Number.isFinite(anchor.z) && !teamDefeated) {
      localReservePct = computeNomadicLocalReservePct(sim, anchor.x, anchor.z, reserveScale, rawOases);
    }
  }

  const activeOases: NomadicWebMcpOasisSummary[] = [];
  for (let i = 0; i < rawOases.length; i++) {
    const o = rawOases[i];
    if (!o || !Number.isFinite(o.x) || !Number.isFinite(o.z)) continue;
    const tx = Number.isFinite(o.tx) ? Math.floor(o.tx) : Math.floor(o.x / TILE_SIZE);
    const tz = Number.isFinite(o.tz) ? Math.floor(o.tz) : Math.floor(o.z / TILE_SIZE);
    const explored = unmasked || isTileExplored(sim, tx, tz, localTeam);
    const globallyExposed = o.exposed !== false && o.pinged !== false;
    if (!unmasked && !globallyExposed && !explored) continue;
    activeOases.push({
      id: Number(o.id) || i + 1,
      tx,
      tz,
      x: round1(o.x),
      z: round1(o.z),
      radiusTiles: round2(o.radiusTiles ?? 4.6),
      spawnedAtSec: round2(o.spawnedAtSec ?? 0),
      crystalTiles: Math.max(0, Math.round(Number(o.crystalTiles) || 0)),
      scrapFieldId: o.scrapFieldId ?? null,
      explored,
    });
  }

  const visibleEnemyMcvs: NomadicWebMcpEnemyMcvSummary[] = [];
  for (const u of sim.units || []) {
    if (!u || u.hp <= 0) continue;
    if (u.type !== 'mcv' && !UNITS[u.type]?.isMcv) continue;
    if (!isObserver && !isEnemy(sim, localTeam, u.team)) continue;
    if (!unmasked) {
      if (
        isEnemyUnitConcealedToViewer(
          u as unknown as VisibilityUnitLike,
          sim as unknown as VisibilitySimLike,
          localTeam,
          false
        )
      ) {
        continue;
      }
      if (!isWorldPositionVisible(sim, u.x, u.z, localTeam)) continue;
    }
    visibleEnemyMcvs.push({
      id: u.id,
      team: u.team,
      x: round1(u.x),
      z: round1(u.z),
      yardTier: clamp(Math.round(Number(u.yardTier) || 1), 1, 4),
      state: u.state || 'IDLE',
    });
  }

  const dir = state?.director;
  return {
    active: true,
    depletionRate: cfg.depletionRate,
    suddenDeathMcv: Boolean(cfg.suddenDeathMcv),
    maxYardCount: cfg.maxYardCount,
    buildingCap: cfg.buildingCap,
    packDurationSec: round2(cfg.packDurationSec),
    salvageRefundMult: round2(cfg.salvageRefundMult),
    reserveScale: round2(reserveScale),
    elapsedSec: round2(state?.elapsedSec ?? 0),
    mcvStatus,
    yardTier,
    packProgress,
    localReservePct,
    nonWallBuildings,
    yards,
    mcvs,
    relocationsCompleted,
    suddenDeathEliminated,
    activeOases,
    visibleEnemyMcvs,
    director: {
      nextOasisBloomIn: round2(dir?.nextOasisBloomIn ?? 0),
      oasisBloomsTriggered: Math.max(0, Math.round(Number(dir?.oasisBloomsTriggered) || 0)),
      dropPodsTriggered: Math.max(0, Math.round(Number(dir?.dropPodsTriggered) || 0)),
      cataclysmsTriggered: Math.max(0, Math.round(Number(dir?.cataclysmsTriggered) || 0)),
      creepingCataclysmEnabled: Boolean(dir?.creepingCataclysmEnabled),
    },
  };
}

/**
 * Builds the read-only Monolith Siege WebMCP summary (null outside `monolith_siege`).
 * Integrity %, breach phase, and Siege Clock match the Topbar HUD; Citadel coordinates
 * are strictly gated under Fog of War for Attackers (`ignoreFog || localTeam < 0 || role === 'defender'`).
 */
export function buildMonolithSiegeWebMcpSummary(
  sim: WebMcpSimLike | null | undefined,
  localTeam: number = sim?.localTeam ?? 0,
  ignoreFog = false
): MonolithSiegeWebMcpSummary | null {
  if (!sim || sim.gameMode !== 'monolith_siege') return null;
  const msObj = sim.monolithSiege as
    | {
        active?: boolean;
        getState?: () => MonolithSiegeState;
        computeIntegrity?: () => CitadelIntegrityTelemetry;
        clockRemainingSec?: number;
        siegeDurationSec?: number;
        elapsedSec?: number;
        reliefArrived?: boolean;
        citadelTier?: CitadelTier;
        defenderResources?: MonolithDefenderResources;
        defenderTeams?: number[];
        attackerTeams?: number[];
        citadelCenter?: { tx: number; tz: number; x: number; z: number } | null;
        firstOuterBreachAtSec?: number | null;
        firstInnerBreachAtSec?: number | null;
        config?: Partial<MonolithSiegeConfig>;
        integrity?: CitadelIntegrityTelemetry;
      }
    | null
    | undefined;
  if (!msObj || msObj.active === false) return null;

  const msState: Partial<MonolithSiegeState> =
    typeof msObj.getState === 'function' ? msObj.getState() : (msObj as Partial<MonolithSiegeState>);
  const integrity =
    msState.integrity || (typeof msObj.computeIntegrity === 'function' ? msObj.computeIntegrity() : null);
  const cfg = normalizeMonolithSiegeConfig(sim.monolithSiegeConfig || msObj.config || undefined);

  const resolveSiegeRoleTeams = (explicit: unknown, role: SiegeRole): number[] =>
    Array.isArray(explicit)
      ? explicit.map(Number).filter((t) => Number.isFinite(t))
      : (sim.teams || [])
          .filter(
            (t) =>
              t &&
              !(t as { isWaveDirector?: boolean }).isWaveDirector &&
              (t as { siegeRole?: string }).siegeRole === role
          )
          .map((t) => t.id);
  const defenderTeams = resolveSiegeRoleTeams(msState.defenderTeams, 'defender');
  const attackerTeams = resolveSiegeRoleTeams(msState.attackerTeams, 'attacker');

  const isObserver = localTeam < 0;
  const teamRoleRaw = !isObserver
    ? (sim.teams?.[localTeam] as { siegeRole?: SiegeRole } | undefined)?.siegeRole
    : undefined;
  const role: SiegeRole | 'observer' = isObserver
    ? 'observer'
    : teamRoleRaw === 'attacker'
      ? 'attacker'
      : teamRoleRaw === 'defender'
        ? 'defender'
        : attackerTeams.includes(localTeam)
          ? 'attacker'
          : 'defender';

  const round2 = (v: number): number => Math.round((Number(v) || 0) * 100) / 100;
  const siegeDurationSec = Math.max(
    60,
    Math.round(Number(msState.siegeDurationSec ?? msObj.siegeDurationSec ?? cfg.siegeDurationSec) || 1200)
  );
  const timeRemainingSec = round2(
    Math.max(0, Number(msState.clockRemainingSec ?? msObj.clockRemainingSec ?? siegeDurationSec))
  );
  const elapsedSec = round2(Math.max(0, Number(msState.elapsedSec ?? msObj.elapsedSec ?? 0)));
  const reliefArrived = Boolean(msState.reliefArrived ?? msObj.reliefArrived) || timeRemainingSec <= 0;
  const clockFillPct = clamp(Math.round((timeRemainingSec / siegeDurationSec) * 100), 0, 100);

  const breachPhase: CitadelBreachPhase = integrity?.phase ?? 'intact';
  const citadelIntegrityPct = clamp(Math.round((integrity?.totalPct ?? 1) * 100), 0, 100);
  const outerBaileyPct = clamp(Math.round((integrity?.outerBaileyPct ?? 1) * 100), 0, 100);
  const innerKeepPct = clamp(Math.round((integrity?.innerKeepPct ?? 1) * 100), 0, 100);

  const cc = msState.citadelCenter ?? msObj.citadelCenter ?? null;
  let citadelRevealed = Boolean(ignoreFog || isObserver || role === 'defender');
  if (!citadelRevealed && cc && Number.isFinite(cc.tx) && Number.isFinite(cc.tz)) {
    const fog = getFogForTeam(sim, localTeam);
    if (fog) {
      citadelRevealed = isTileExplored(sim, cc.tx, cc.tz, localTeam);
    }
  }
  const citadelCenter =
    citadelRevealed && cc && Number.isFinite(cc.tx) && Number.isFinite(cc.tz)
      ? {
          tx: Math.floor(cc.tx),
          tz: Math.floor(cc.tz),
          x: round1(Number.isFinite(cc.x) ? cc.x : (cc.tx + 0.5) * TILE_SIZE),
          z: round1(Number.isFinite(cc.z) ? cc.z : (cc.tz + 0.5) * TILE_SIZE),
        }
      : null;

  return {
    active: true,
    role,
    timeRemainingSec,
    siegeDurationSec,
    elapsedSec,
    clockFillPct,
    reliefArrived,
    breachPhase,
    citadelTier: msState.citadelTier ?? cfg.citadelTier,
    defenderResources: msState.defenderResources ?? cfg.defenderResources,
    citadelIntegrityPct,
    outerBaileyPct,
    innerKeepPct,
    outerBaileyStanding: Math.max(0, Math.round(Number(integrity?.outerBaileyStanding) || 0)),
    outerBaileyTotal: Math.max(0, Math.round(Number(integrity?.outerBaileyTotal) || 0)),
    innerKeepStanding: Math.max(0, Math.round(Number(integrity?.innerKeepStanding) || 0)),
    innerKeepTotal: Math.max(0, Math.round(Number(integrity?.innerKeepTotal) || 0)),
    defenderTeams,
    attackerTeams,
    firstOuterBreachAtSec:
      typeof msState.firstOuterBreachAtSec === 'number' && Number.isFinite(msState.firstOuterBreachAtSec)
        ? round2(msState.firstOuterBreachAtSec)
        : null,
    firstInnerBreachAtSec:
      typeof msState.firstInnerBreachAtSec === 'number' && Number.isFinite(msState.firstInnerBreachAtSec)
        ? round2(msState.firstInnerBreachAtSec)
        : null,
    citadelRevealed,
    citadelCenter,
  };
}

/**
 * Builds the read-only Tactical Gauntlet WebMCP summary (null outside `tactical_gauntlet`).
 * Squad counts, objectives, and projected medal match the Gauntlet RTT HUD; sector alarms
 * and unreached checkpoint coordinates are strictly gated under Fog of War.
 */
export function buildGauntletWebMcpSummary(
  sim: WebMcpSimLike | null | undefined,
  localTeam: number = sim?.localTeam ?? 0,
  ignoreFog = false
): GauntletWebMcpSummary | null {
  if (!sim || sim.gameMode !== 'tactical_gauntlet') return null;
  const tgObj = sim.tacticalGauntlet as
    | {
        active?: boolean;
        getState?: () => GauntletState;
        getAllSectors?: () => GauntletSectorSummary[];
      }
    | null
    | undefined;
  if (!tgObj || tgObj.active === false) return null;

  const tgState: Partial<GauntletState> =
    typeof tgObj.getState === 'function' ? tgObj.getState() : (tgObj as Partial<GauntletState>);
  const cfg = normalizeGauntletConfig(tgState.config || sim.gauntletConfig || undefined);
  const round2 = (v: number): number => Math.round((Number(v) || 0) * 100) / 100;

  const isObserver = localTeam < 0;
  const unmasked = Boolean(ignoreFog || isObserver);
  const elapsedSec = round2(Math.max(0, Number(tgState.elapsedSec ?? sim.time) || 0));

  const rawObjectives: GauntletObjective[] = Array.isArray(tgState.objectives) ? tgState.objectives : [];
  const objectives: GauntletWebMcpObjectiveSummary[] = rawObjectives.map((o) => {
    const { x: ox, z: oz, hasCoords } = resolveGauntletPointCoords(o);
    const req = Math.max(1, Number(o.target ?? o.targetCount) || 1);
    const completed = Boolean(o.completed);
    const cur = completed ? req : Math.max(0, Math.min(req, Number(o.current ?? o.progress) || 0));
    return {
      id: o.id,
      label: o.label,
      priority: o.priority === 'secondary' ? 'secondary' : 'primary',
      kind: o.kind,
      completed,
      current: cur,
      target: req,
      x: hasCoords ? round1(ox) : null,
      z: hasCoords ? round1(oz) : null,
    };
  });

  const { primaryList, secondaryList, primaryCompleted, secondaryCompleted } = tallyGauntletObjectives(objectives);

  const rawCheckpoints: GauntletCheckpoint[] = Array.isArray(tgState.checkpoints) ? tgState.checkpoints : [];
  const checkpoints: GauntletWebMcpCheckpointSummary[] = rawCheckpoints.map((c) => {
    const { x: cx, z: cz, hasCoords } = resolveGauntletPointCoords(c);
    const reached = Boolean(c.reached);
    const explored = hasCoords && isWorldPositionExplored(sim, cx, cz, localTeam);
    const revealed = Boolean(unmasked || reached || explored);
    return {
      id: c.id,
      label: c.label || c.id.toUpperCase(),
      reached,
      reachedAtSec:
        typeof c.reachedAtSec === 'number' && Number.isFinite(c.reachedAtSec) ? round2(c.reachedAtSec) : null,
      revealed,
      x: revealed && hasCoords ? round1(cx) : null,
      z: revealed && hasCoords ? round1(cz) : null,
    };
  });
  const checkpointsClaimed = checkpoints.filter((c) => c.reached).length;

  let fallbackAlive = 0;
  for (const u of sim.units || []) {
    if (!u || u.hp <= 0 || !isGauntletCombatOrSpecialistUnit(u)) continue;
    const friendly = isObserver
      ? Array.isArray(tgState.playerTeams)
        ? tgState.playerTeams.includes(u.team)
        : Boolean(sim.teams?.[u.team]?.isHuman)
      : isAllyOrOwn(sim, localTeam, u.team);
    if (friendly) fallbackAlive++;
  }
  const squadStart = Math.max(
    1,
    Number(tgState.initialSquadCount) || getGauntletLoadoutSpec(cfg.loadout).totalUnits || fallbackAlive || 1
  );
  const squadAlive = Math.max(0, Number(tgState.aliveSquadCount ?? fallbackAlive));
  const preservationPct = clamp(Math.round((squadAlive / squadStart) * 100), 0, 100);

  const medalEval =
    tgState.medalBreakdown ??
    evaluateGauntletMedal({
      completionTimeSec: elapsedSec,
      squadAlive,
      squadInitial: squadStart,
      secondaryCompleted,
      secondaryTotal: secondaryList.length,
      thresholds: cfg.medalThresholds,
    });
  const projectedMedal: GauntletMedal = tgState.medal ?? medalEval.medal;
  const medalBreakdown = tgState.medalBreakdown ? { ...tgState.medalBreakdown } : null;

  const sectors: GauntletSectorSummary[] = typeof tgObj.getAllSectors === 'function' ? tgObj.getAllSectors() : [];
  const visibleAlertedSectors: GauntletWebMcpAlertedSectorSummary[] = [];
  for (const sec of sectors) {
    if (!sec || (sec.alarmState !== 'alerting' && sec.alarmState !== 'alarmed')) continue;
    if (!Number.isFinite(sec.anchorX) || !Number.isFinite(sec.anchorZ)) continue;
    if (!unmasked && !isWorldPositionVisible(sim, sec.anchorX, sec.anchorZ, localTeam)) continue;
    visibleAlertedSectors.push({
      id: sec.id,
      label: sec.label,
      alarmState: sec.alarmState,
      alarmTimer: round2(Math.max(0, Number(sec.alarmTimer) || 0)),
      x: round1(sec.anchorX),
      z: round1(sec.anchorZ),
    });
  }

  return {
    active: true,
    operationId: cfg.operationId,
    loadoutId: (tgState.loadout ?? cfg.loadout) as GauntletLoadoutId,
    difficulty: cfg.difficulty,
    outcome: tgState.outcome === 'victory' || tgState.outcome === 'defeat' ? tgState.outcome : 'ongoing',
    elapsedSec,
    squadAlive,
    squadStart,
    preservationPct,
    pendingSkydropCount: Math.max(0, Number(tgState.pendingSkydropCount) || 0),
    primaryCompleted,
    primaryTotal: primaryList.length,
    secondaryCompleted,
    secondaryTotal: secondaryList.length,
    checkpointsClaimed,
    checkpointsTotal: checkpoints.length,
    projectedMedal,
    medalBreakdown,
    alertedSectors: visibleAlertedSectors.length,
    visibleAlertedSectors,
    objectives,
    checkpoints,
  };
}

export type CampaignKnowledgeWebMcpSummary = CampaignWebMcpObservation;

function resolveWebMcpCampaignViewer(
  localTeam: number,
  ignoreFog: boolean,
  isObserving: boolean
): CampaignKnowledgeViewer {
  if (ignoreFog || localTeam < 0) {
    return createCampaignKnowledgeViewer({ viewerTeam: -1, ignoreFog: true, mode: 'observer_all' });
  }
  return createCampaignKnowledgeViewer({
    viewerTeam: localTeam,
    ignoreFog: false,
    mode: isObserving ? 'observer_pov' : 'player',
  });
}

/**
 * Builds the pure, zero-mutation FoW-safe Campaign Knowledge WebMCP readout (null when no campaign
 * knowledge world is attached). Strictly separates current allied sight, remembered scenes,
 * known addresses/stale rumors, and district-wide public dispatches without leaking unseen truth.
 */
export function buildCampaignKnowledgeWebMcpSummary(
  sim: WebMcpSimLike | null | undefined,
  knowledgeWorld?: CampaignKnowledgeWorld | null,
  localTeam: number = sim?.localTeam ?? 0,
  ignoreFog = false,
  isObserving = false
): CampaignKnowledgeWebMcpSummary | null {
  const world = knowledgeWorld ?? sim?.campaignKnowledge ?? null;
  if (!sim || !world) return null;
  const viewer = resolveWebMcpCampaignViewer(localTeam, Boolean(ignoreFog), Boolean(isObserving));
  return projectCampaignWebMcpObservation(sim as unknown as CampaignKnowledgeSimLike, world, viewer);
}

function isUnitIdle(u: UnitState | null | undefined): boolean {
  const st = String(u?.state || '').toUpperCase();
  return !st || st === 'IDLE';
}

function crystalVariantName(variant: number): string {
  if (variant === CRYSTAL_VIRIDIAN) return 'viridian';
  if (variant === CRYSTAL_VOLTAIC) return 'voltaic';
  if (variant === CRYSTAL_STARFIRE) return 'starfire';
  return 'unknown';
}

function round1(n: unknown): number {
  return Math.round((Number(n) || 0) * 10) / 10;
}

function summarizeVisibleUnitBase(u: UnitState): VisibleEnemyUnitSummary {
  return {
    id: u.id,
    type: u.type,
    team: u.team,
    category: u.category || UNITS[u.type]?.category || 'vehicle',
    x: round1(u.x),
    z: round1(u.z),
    hp: Math.round(u.hp),
    maxHp: Math.round(u.maxHp || u.hp),
    state: u.state || 'IDLE',
  };
}

function summarizeVisibleBuildingBase(b: BuildingState): VisibleEnemyBuildingSummary {
  return {
    id: b.id,
    type: b.type,
    team: b.team,
    tx: b.tx,
    tz: b.tz,
    w: b.w,
    h: b.h,
    x: round1(b.x),
    z: round1(b.z),
    hp: Math.round(b.hp),
    maxHp: Math.round(b.maxHp || b.hp),
    constructing: Boolean(b.constructing || (b.buildProgress ?? 1) < 1),
  };
}

function summarizeWorldGraphPlace(p: Place): {
  name: string;
  kind: Place['kind'];
  tx: number;
  tz: number;
  x: number;
  z: number;
} {
  return {
    name: p.name,
    kind: p.kind,
    tx: p.tx,
    tz: p.tz,
    x: round1((p.tx + 0.5) * TILE_SIZE),
    z: round1((p.tz + 0.5) * TILE_SIZE),
  };
}

function resolveBuildableStructure(
  type: string,
  factionId?: string | null
): { ok: true; def: (typeof BUILDINGS)[string] } | { ok: false; error: { ok: false; error: string } } {
  const def = resolveBuildingDef(type, factionId) ?? BUILDINGS[type];
  if (!def || !def.buildable) {
    return { ok: false, error: { ok: false, error: `Unknown or unbuildable structure type "${type}"` } };
  }
  if (factionId && !isAllowedForFaction(def, factionId)) {
    return {
      ok: false,
      error: { ok: false, error: `Structure "${type}" is not available to faction "${factionId}"` },
    };
  }
  return { ok: true, def };
}

/**
 * Pure zero-cheat Fog-of-War snapshot builder for `localTeam`.
 * Never exposes fogged enemy units, buildings, crystals, caches, vaults, or relics.
 */
export function buildVisibleSnapshot(
  sim: WebMcpSimLike | null | undefined,
  localTeam: number = sim?.localTeam ?? 0,
  opts: { maxCrystals?: number; includeCrystals?: boolean } = {}
): VisibleSnapshot | null {
  if (!sim) return null;
  const maxCrystals = Math.max(1, Math.min(500, Number(opts.maxCrystals) || 120));
  const ownUnits: VisibleUnitSummary[] = [];
  const ownBuildings: VisibleBuildingSummary[] = [];
  const visibleEnemyUnits: VisibleEnemyUnitSummary[] = [];
  const visibleEnemyBuildings: VisibleEnemyBuildingSummary[] = [];
  const visibleUnitIds = new Set<number>();

  const ownUnitsRaw: UnitState[] = [];
  for (const u of sim.units || []) {
    if (!u || u.hp <= 0) continue;
    if (isAllyOrOwn(sim, localTeam, u.team)) {
      visibleUnitIds.add(u.id);
      ownUnitsRaw.push(u);
    } else if (isEnemy(sim, localTeam, u.team)) {
      if (
        isEnemyUnitConcealedToViewer(
          u as unknown as VisibilityUnitLike,
          sim as unknown as VisibilitySimLike,
          localTeam,
          false
        )
      ) {
        continue;
      }
      if (!isWorldPositionVisible(sim, u.x, u.z, localTeam)) continue;
      visibleUnitIds.add(u.id);
      visibleEnemyUnits.push(summarizeVisibleUnitBase(u));
    }
  }

  for (const b of sim.buildings || []) {
    if (!b || b.hp <= 0) continue;
    if (isAllyOrOwn(sim, localTeam, b.team)) {
      const def = BUILDINGS[b.type];
      let queueLength = typeof b.queueLength === 'number' ? b.queueLength : 0;
      let trainProgress = typeof b.trainProgress === 'number' ? round1(b.trainProgress) : 0;
      if (!sim.isNetClient && (def?.trains === 'droid' || def?.trains === 'vehicle')) {
        const q = authoritative(sim.teams?.[b.team]?.queues?.[def.trains]);
        if (q.length > 0) {
          if (def.trains === 'vehicle') {
            const matching = q.filter((item) => (UNITS[item.type]?.trainer || 'factory') === b.type);
            queueLength = matching.length;
            if (matching[0] && matching[0].buildTime > 0) {
              trainProgress = round1(clamp(matching[0].progress / matching[0].buildTime, 0, 1));
            }
          } else {
            queueLength = q.length;
            if (q[0] && q[0].buildTime > 0) {
              trainProgress = round1(clamp(q[0].progress / q[0].buildTime, 0, 1));
            }
          }
        }
      }
      ownBuildings.push({
        ...summarizeVisibleBuildingBase(b),
        isOwn: b.team === localTeam,
        buildProgress: round1(b.buildProgress ?? 1),
        poweredOff: Boolean(b.poweredOff),
        repairing: Boolean(b.repairing),
        yardTier: b.yardTier || 1,
        upgradingTier: b.upgradingTier || 0,
        ...(b.type === 'launchpad'
          ? {
              rocketStage: (b as { rocketStage?: string }).rocketStage || 'empty',
              rocketProgress: round1(Number((b as { rocketProgress?: number }).rocketProgress) || 0),
            }
          : {}),
        ...(b.type === 'wonder'
          ? {
              wonderStage:
                (sim.strategy as { wonderStages?: Record<number, number> } | undefined)?.wonderStages?.[b.id] ??
                (b as { wonderStage?: number }).wonderStage ??
                1,
            }
          : {}),
        ...((b as { lockedDown?: boolean }).lockedDown ? { lockedDown: true } : {}),
        queueLength,
        trainProgress,
        rallyPoint: b.rallyPoint ? { x: round1(b.rallyPoint.x), z: round1(b.rallyPoint.z) } : null,
      });
    } else if (isEnemy(sim, localTeam, b.team)) {
      if (
        isEnemySleeperHiddenToViewer(
          b as unknown as VisibilityBuildingLike,
          sim as unknown as VisibilitySimLike,
          localTeam,
          false
        )
      ) {
        continue;
      }
      if (!isBuildingFootprintVisible(sim, b, localTeam)) continue;
      visibleEnemyBuildings.push(summarizeVisibleBuildingBase(b));
    }
  }

  for (let i = 0; i < ownUnitsRaw.length; i++) {
    const u = ownUnitsRaw[i];
    const telemetry = buildUnitTelemetry(sim, u, visibleEnemyUnits, visibleEnemyBuildings);
    ownUnits.push({
      ...summarizeVisibleUnitBase(u),
      isOwn: u.team === localTeam,
      stance: u.stance || 'aggressive',
      isIdle: isUnitIdle(u),
      popCost: u.popCost ?? UNITS[u.type]?.popCost ?? 1,
      ...telemetry,
      cargo: u.cargo ? Math.round(u.cargo) : 0,
      cargoCapacity: u.cargoCapacity || u.cargoCap || 0,
      ...(u.type === 'dropship' && u.team === localTeam
        ? {
            airlift: {
              passengers: u.passengers?.map(({ id, type }) => ({ id, type })) ?? [],
              cooldown: round1(u.liftCooldown ?? 0),
              ...(u.liftOrigin ? { origin: { ...u.liftOrigin } } : {}),
              ...(u.dropTarget ? { destination: { ...u.dropTarget } } : {}),
            },
          }
        : {}),
      hasRelicId: u.hasRelicId ?? null,
    });
  }

  const visibleCrystals: VisibleSnapshot['visibleCrystals'] = [];
  const cs = opts.includeCrystals === false ? null : sim.crystalSim;
  if (cs && cs.amount && cs.variant) {
    const size = sim.map?.size || MAP_SIZE;
    for (let tz = 0; tz < size; tz++) {
      for (let tx = 0; tx < size; tx++) {
        const idx = tz * size + tx;
        const amt = cs.amount[idx];
        const variant = cs.variant[idx];
        if (!amt || amt <= 0 || !variant || variant === CRYSTAL_NONE) continue;
        if (!isTileVisible(sim, tx, tz, localTeam)) continue;
        visibleCrystals.push({
          tx,
          tz,
          x: round1((tx + 0.5) * TILE_SIZE),
          z: round1((tz + 0.5) * TILE_SIZE),
          amount: amt,
          variant: crystalVariantName(variant),
        });
      }
    }
    if (visibleCrystals.length > maxCrystals) {
      visibleCrystals.sort((a, b) => b.amount - a.amount);
      visibleCrystals.length = maxCrystals;
    }
  }

  const visibleRelics: VisibleSnapshot['visibleRelics'] = [];
  const seenRelicIds = new Set<number>();
  const simTimeSec = Number(sim.time) || 0;
  for (const r of sim.relics?.relics || []) {
    if (!r) continue;
    const rawR = r as {
      id: number;
      x: number;
      z: number;
      carrierId?: number | null;
      carrierTeam?: number;
      socketBuildingId?: number | null;
      socketTeam?: number;
      ownerTeam?: number | null;
      exposed?: boolean;
      revealAt?: number;
    };
    if (seenRelicIds.has(rawR.id) || (rawR.carrierId != null && sim.legends?.bound(rawR.carrierId))) continue;
    seenRelicIds.add(rawR.id);
    const isCarried = rawR.carrierId != null;
    const isSocketed = rawR.socketBuildingId != null;
    const carrierTeam = typeof rawR.carrierTeam === 'number' && rawR.carrierTeam >= 0 ? rawR.carrierTeam : null;
    const socketTeam = typeof rawR.socketTeam === 'number' && rawR.socketTeam >= 0 ? rawR.socketTeam : null;
    const ownerTeam =
      isSocketed && socketTeam !== null
        ? socketTeam
        : isCarried && carrierTeam !== null
          ? carrierTeam
          : typeof rawR.ownerTeam === 'number' && rawR.ownerTeam >= 0
            ? rawR.ownerTeam
            : null;
    // Matches `src/ui/minimap.ts`: exposed/global-revealed cores, carried cores, and friendly socketed cores are visible.
    const globallyExposed =
      isCarried ||
      Boolean(rawR.exposed) ||
      (typeof rawR.revealAt === 'number' && simTimeSec >= rawR.revealAt) ||
      (rawR.revealAt === undefined && rawR.exposed === undefined && simTimeSec >= RELIC_REVEAL_TIME);
    const carriedByVisible = isCarried && visibleUnitIds.has(rawR.carrierId!);
    const friendlySocket = isSocketed && socketTeam !== null && isAllyOrOwn(sim, localTeam, socketTeam);
    if (
      !globallyExposed &&
      !carriedByVisible &&
      !friendlySocket &&
      !isWorldPositionVisible(sim, rawR.x, rawR.z, localTeam)
    ) {
      continue;
    }
    const state: 'ground' | 'carried' | 'socketed' = isSocketed ? 'socketed' : isCarried ? 'carried' : 'ground';
    const isOwnTeam = ownerTeam === localTeam;
    const isFriendly = ownerTeam !== null && isAllyOrOwn(sim, localTeam, ownerTeam);
    const installed =
      isCarried &&
      (ownUnits.some((u) => u.id === rawR.carrierId && u.type === 'leviathan') ||
        visibleEnemyUnits.some((u) => u.id === rawR.carrierId && u.type === 'leviathan'));
    const actionHint = installed
      ? isOwnTeam
        ? 'Installed in fleet command. Decommission beside your Yard or Tech Lab to restore vault bonuses.'
        : isFriendly
          ? 'Installed in allied fleet command.'
          : 'Installed in hostile fleet command. Destruction releases the Core.'
      : state === 'ground'
        ? 'HIGH PRIORITY: Send unit with pickupRelic (or move within 3u), then escort carrier back to your Yard or Tech Lab to socket.'
        : state === 'carried'
          ? isOwnTeam
            ? 'URGENT: Your unit is carrying a Singularity Core! Escort it immediately to your Construction Yard (yard) or Tech Lab (tech) to socket — do NOT send it into enemy fire!'
            : isFriendly
              ? 'Allied unit carrying a Singularity Core — escort to their base.'
              : 'ENEMY CARRIER: Intercept and destroy carrier to force a drop and seize the Singularity Core!'
          : isOwnTeam
            ? 'Socketed in your base — defend this structure to keep your Singularity Core bonuses.'
            : isFriendly
              ? 'Socketed in an allied base.'
              : 'ENEMY SOCKETED CORE: Destroy the enemy Yard/Tech Lab to dislodge this core and stop Ascendance bonuses!';
    visibleRelics.push({
      id: rawR.id,
      x: round1(rawR.x),
      z: round1(rawR.z),
      state,
      carrierId: rawR.carrierId ?? null,
      carrierTeam,
      socketBuildingId: rawR.socketBuildingId ?? null,
      socketTeam,
      ownerTeam,
      exposed: Boolean(rawR.exposed || globallyExposed),
      actionHint,
    });
  }
  // Clarify multi-core vaults so distinct cores in the same Yard never read like duplicate rows
  const coresPerSocket = new Map<number, number>();
  for (let i = 0; i < visibleRelics.length; i++) {
    const vr = visibleRelics[i];
    if (vr.state === 'socketed' && vr.socketBuildingId !== null) {
      coresPerSocket.set(vr.socketBuildingId, (coresPerSocket.get(vr.socketBuildingId) || 0) + 1);
    }
  }
  for (let i = 0; i < visibleRelics.length; i++) {
    const vr = visibleRelics[i];
    if (vr.state === 'socketed' && vr.socketBuildingId !== null) {
      const totalInVault = coresPerSocket.get(vr.socketBuildingId) || 1;
      if (totalInVault > 1) {
        vr.actionHint = `Core #${vr.id} (building #${vr.socketBuildingId} holds ${totalInVault} cores): ${vr.actionHint}`;
      }
    }
  }

  const visibleCaches: VisibleSnapshot['visibleCaches'] = [];
  for (const c of sim.caches?.caches || []) {
    if (!c || c.collected || c.isDecoy) continue;
    const cx = Number(c.x);
    const cz = Number(c.z);
    if (!isWorldPositionVisible(sim, cx, cz, localTeam)) continue;
    visibleCaches.push({
      id: c.id,
      kind: c.kind || 'cache',
      x: round1(cx),
      z: round1(cz),
      isDropPod: Boolean(c.isDropPod),
    });
  }

  const visibleVaults: VisibleSnapshot['visibleVaults'] = [];
  for (const v of sim.caches?.vaults || []) {
    if (!v || v.opened) continue;
    const vx = Number(v.x);
    const vz = Number(v.z);
    if (!isWorldPositionVisible(sim, vx, vz, localTeam)) continue;
    visibleVaults.push({
      id: v.id,
      x: round1(vx),
      z: round1(vz),
      hp: Math.round(Number(v.hp ?? 0)),
    });
  }

  const visibleSalvageNodes: VisibleSnapshot['visibleObjectives']['salvageNodes'] = [];
  const salvageFog = getFogForTeam(sim, localTeam);
  for (const sn of sim.salvageNodes || []) {
    if (!sn) continue;
    const snRec = sn as {
      id: number;
      tx?: number;
      tz?: number;
      x: number;
      z: number;
      owner?: number;
      captureTeam?: number;
      captureProgress?: number;
    };
    const snTx = snRec.tx;
    const snTz = snRec.tz;
    const ownOrAlly = isAllyOrOwn(sim, localTeam, snRec.owner);
    const liveVis =
      ownOrAlly ||
      (snTx != null && snTz != null && isTileVisible(sim, snTx, snTz, localTeam)) ||
      isWorldPositionVisible(sim, snRec.x, snRec.z, localTeam);
    const explored =
      liveVis ||
      (snTx != null && snTz != null && isTileExplored(sim, snTx, snTz, localTeam)) ||
      isWorldPositionExplored(sim, snRec.x, snRec.z, localTeam);
    if (!explored) continue;
    // Matches `src/ui/minimap.ts`: explored relays keep their last-seen owner via fogMemory (zero-cheat).
    const remembered = getRememberedSalvageNode(sim, snRec, localTeam, !salvageFog, salvageFog ?? undefined);
    const resolvedOwner = liveVis ? (snRec.owner ?? -1) : remembered.owner;
    visibleSalvageNodes.push({
      id: snRec.id,
      tx: snTx,
      tz: snTz,
      x: round1(snRec.x),
      z: round1(snRec.z),
      owner: resolvedOwner,
      visibleNow: liveVis,
      ...(liveVis && typeof snRec.captureProgress === 'number' && snRec.captureProgress > 0
        ? { captureProgress: round1(snRec.captureProgress) }
        : {}),
    });
  }

  const visibleScrapFields: VisibleSnapshot['visibleObjectives']['scrapFields'] = [];
  for (const sf of sim.scrapFields || []) {
    if (!sf || (sf.amount ?? 0) <= 0) continue;
    if (!isWorldPositionVisible(sim, sf.x, sf.z, localTeam)) continue;
    visibleScrapFields.push({
      id: sf.id,
      x: round1(sf.x),
      z: round1(sf.z),
      amount: Math.round(sf.amount ?? 0),
    });
  }

  const visibleLandmarks: VisibleSnapshot['visibleObjectives']['techLandmarks'] = [];
  for (const lm of sim.worldMechanics?.techLandmarks || []) {
    if (!lm) continue;
    if (!isAllyOrOwn(sim, localTeam, lm.owner) && !isWorldPositionVisible(sim, lm.x, lm.z, localTeam)) continue;
    visibleLandmarks.push({
      id: lm.id,
      type: lm.type,
      x: round1(lm.x),
      z: round1(lm.z),
      owner: lm.owner ?? -1,
    });
  }

  const visibleBridges: VisibleSnapshot['visibleObjectives']['bridges'] = [];
  for (const br of sim.worldMechanics?.bridges || []) {
    if (!br) continue;
    if (!isWorldPositionVisible(sim, br.x, br.z, localTeam)) continue;
    visibleBridges.push({
      id: br.id,
      state: br.state,
      x: round1(br.x),
      z: round1(br.z),
    });
  }

  const visibleGarrisons: VisibleSnapshot['visibleObjectives']['garrisons'] = [];
  for (const g of sim.worldMechanics?.garrisons || []) {
    if (!g || g.destroyed) continue;
    if (!isAllyOrOwn(sim, localTeam, g.owner) && !isWorldPositionVisible(sim, g.x, g.z, localTeam)) continue;
    visibleGarrisons.push({
      id: g.id,
      type: g.type,
      x: round1(g.x),
      z: round1(g.z),
      owner: g.owner ?? -1,
      occupants: Array.isArray(g.occupants) ? g.occupants.length : 0,
    });
  }

  const visibleSacredResonators: VisibleSnapshot['visibleObjectives']['sacredResonators'] = [];
  const sacredList =
    sim.worldMechanics?.sacredSites || sim.worldMechanics?.sacredResonators || sim.worldMechanics?.resonators || [];
  for (const rawSr of sacredList) {
    const sr = rawSr as { id?: number | string; x: number; z: number; owner?: number };
    if (!sr) continue;
    const srOwner = sr.owner ?? -1;
    if (!isAllyOrOwn(sim, localTeam, srOwner) && !isWorldPositionVisible(sim, sr.x, sr.z, localTeam)) continue;
    visibleSacredResonators.push({
      id: Number(sr.id ?? 0),
      x: round1(sr.x),
      z: round1(sr.z),
      owner: srOwner,
    });
  }

  const visibleRuleSites: VisibleSnapshot['visibleObjectives']['ruleSites'] = [];
  for (const site of sim.map?.sceneSites || []) {
    if (!site || !site.rule) continue;
    if (!isTileVisible(sim, site.tx, site.tz, localTeam) && !isWorldPositionVisible(sim, site.x, site.z, localTeam)) {
      continue;
    }
    visibleRuleSites.push({
      id: site.id,
      kitId: site.kitId,
      name: site.name,
      zone: site.zone,
      ruleHost: site.rule.host,
      tx: site.tx,
      tz: site.tz,
      x: round1(site.x),
      z: round1(site.z),
    });
  }

  return {
    localTeam,
    time: round1(sim.time),
    tick: sim.tick ?? 0,
    mapId: sim.map?.id || 'unknown',
    gameOver: Boolean(sim.gameOver),
    winner: sim.winner ?? null,
    victoryReason: sim.victoryReason ?? null,
    ownUnits,
    ownBuildings,
    visibleEnemies: {
      units: visibleEnemyUnits,
      buildings: visibleEnemyBuildings,
    },
    visibleCrystals,
    visibleRelics,
    visibleCaches,
    visibleVaults,
    visibleObjectives: {
      salvageNodes: visibleSalvageNodes,
      scrapFields: visibleScrapFields,
      techLandmarks: visibleLandmarks,
      bridges: visibleBridges,
      garrisons: visibleGarrisons,
      sacredResonators: visibleSacredResonators,
      ruleSites: visibleRuleSites,
    },
  };
}

function validateSchemaInput(
  schema: JsonSchemaLike | undefined,
  rawInput: unknown
): { valid: boolean; error: string | null; data: Record<string, unknown> } {
  const input = rawInput === undefined || rawInput === null ? {} : rawInput;
  if (typeof input !== 'object' || Array.isArray(input)) {
    return { valid: false, error: 'Tool input must be a JSON object', data: {} };
  }
  const inputObj = input as Record<string, unknown>;
  const props = schema?.properties || {};
  const required = Array.isArray(schema?.required) ? schema.required : [];

  for (const reqKey of required) {
    if (inputObj[reqKey] === undefined || inputObj[reqKey] === null) {
      return { valid: false, error: `Missing required parameter: ${reqKey}`, data: inputObj };
    }
  }

  if (schema?.additionalProperties === false) {
    for (const key of Object.keys(inputObj)) {
      if (!(key in props)) {
        return { valid: false, error: `Unexpected parameter: ${key}`, data: inputObj };
      }
    }
  }

  for (const [key, propSchema] of Object.entries(props)) {
    const val = inputObj[key];
    if (val === undefined) continue;
    if (Array.isArray(propSchema.type)) {
      const types = propSchema.type;
      const matches = types.some(
        (t) =>
          validateSchemaInput({ type: 'object', properties: { [key]: { ...propSchema, type: t } } }, { [key]: val })
            .valid
      );
      if (!matches) {
        return { valid: false, error: `Parameter "${key}" must be one of types: ${types.join(', ')}`, data: inputObj };
      }
      continue;
    }
    const expectedType = propSchema.type;

    if (expectedType === 'string') {
      if (typeof val !== 'string') {
        return { valid: false, error: `Parameter "${key}" must be a string`, data: inputObj };
      }
      if (Array.isArray(propSchema.enum) && !propSchema.enum.includes(val)) {
        return {
          valid: false,
          error: `Parameter "${key}" must be one of: ${propSchema.enum.join(', ')}`,
          data: inputObj,
        };
      }
    } else if (expectedType === 'integer') {
      if (typeof val !== 'number' || !Number.isInteger(val)) {
        return { valid: false, error: `Parameter "${key}" must be an integer`, data: inputObj };
      }
      if (propSchema.minimum !== undefined && val < propSchema.minimum) {
        return { valid: false, error: `Parameter "${key}" must be >= ${propSchema.minimum}`, data: inputObj };
      }
      if (propSchema.maximum !== undefined && val > propSchema.maximum) {
        return { valid: false, error: `Parameter "${key}" must be <= ${propSchema.maximum}`, data: inputObj };
      }
    } else if (expectedType === 'number') {
      if (typeof val !== 'number' || !Number.isFinite(val)) {
        return { valid: false, error: `Parameter "${key}" must be a finite number`, data: inputObj };
      }
    } else if (expectedType === 'boolean') {
      if (typeof val !== 'boolean') {
        return { valid: false, error: `Parameter "${key}" must be a boolean`, data: inputObj };
      }
    } else if (expectedType === 'object') {
      if (typeof val !== 'object' || val === null || Array.isArray(val)) {
        return { valid: false, error: `Parameter "${key}" must be an object`, data: inputObj };
      }
    } else if (expectedType === 'array') {
      if (!Array.isArray(val)) {
        return { valid: false, error: `Parameter "${key}" must be an array`, data: inputObj };
      }
      if (propSchema.items?.type === 'integer') {
        for (const item of val) {
          if (typeof item !== 'number' || !Number.isInteger(item)) {
            return { valid: false, error: `All items in "${key}" must be integers`, data: inputObj };
          }
        }
      } else if (propSchema.items?.type === 'string') {
        for (const item of val) {
          if (typeof item !== 'string') {
            return { valid: false, error: `All items in "${key}" must be strings`, data: inputObj };
          }
        }
      }
    }
  }

  return { valid: true, error: null, data: inputObj };
}

const compassDirectionFromVector = compassDirectionFromDelta;

/**
 * FoW-safe scout frontier waypoints derived strictly from map bounds and the local team's own
 * exploration grid (never inspects enemies, hidden objectives, or unexplored terrain).
 */
function computeScoutFrontiers(
  sim: WebMcpSimLike,
  localTeam: number
): Array<{ sector: string; tx: number; tz: number; x: number; z: number; distFromBase: number }> {
  const mapSize = sim.map?.size || sim.map?.width || MAP_SIZE;
  const anchor =
    (sim.buildings || []).find((b) => b && b.team === localTeam && b.hp > 0 && b.type === 'yard') ||
    (sim.buildings || []).find((b) => b && b.team === localTeam && b.hp > 0) ||
    (sim.units || []).find((u) => u && u.team === localTeam && u.hp > 0);
  const ax = anchor ? anchor.x : mapSize * TILE_SIZE * 0.5;
  const az = anchor ? anchor.z : mapSize * TILE_SIZE * 0.5;

  const gridLabels = [
    ['NW', 0.2, 0.2],
    ['N', 0.5, 0.18],
    ['NE', 0.8, 0.2],
    ['W', 0.18, 0.5],
    ['CENTER', 0.5, 0.5],
    ['E', 0.82, 0.5],
    ['SW', 0.2, 0.8],
    ['S', 0.5, 0.82],
    ['SE', 0.8, 0.8],
  ] as const;

  const out: Array<{ sector: string; tx: number; tz: number; x: number; z: number; distFromBase: number }> = [];
  for (const [sector, fx, fz] of gridLabels) {
    const tx = clamp(Math.floor(mapSize * fx), 2, mapSize - 3);
    const tz = clamp(Math.floor(mapSize * fz), 2, mapSize - 3);
    if (isTileExplored(sim, tx, tz, localTeam)) continue;
    const x = round1((tx + 0.5) * TILE_SIZE);
    const z = round1((tz + 0.5) * TILE_SIZE);
    out.push({
      sector,
      tx,
      tz,
      x,
      z,
      distFromBase: round1(Math.hypot(x - ax, z - az)),
    });
  }
  out.sort((a, b) => a.distFromBase - b.distFromBase);
  return out.slice(0, 6);
}

function computeMissingPrereqs(sim: WebMcpSimLike, team: number, prereqs: string[] | undefined): string[] {
  if (!prereqs || prereqs.length === 0) return [];
  const ts = sim.teams?.[team];
  const missing: string[] = [];
  for (const req of prereqs) {
    if (RESEARCH[req]) {
      if (!ts?.research?.has?.(req)) {
        missing.push(req);
      }
      continue;
    }
    const hasBuilding = (sim.buildings || []).some(
      (b) => b && b.team === team && b.hp > 0 && (b.buildProgress ?? 1.0) >= 1.0 && b.type === req
    );
    if (!hasBuilding) {
      missing.push(req);
    }
  }
  return missing;
}

export class WebMcpBridge {
  private _modelContext: ModelContextBridgeLike | null;
  private _getSim: () => WebMcpSimLike | null;
  private _getLocalTeam: () => number;
  private _dispatchCommand:
    | ((
        cmd: string,
        payload: Record<string, unknown>,
        opts?: { requestId?: string }
      ) => boolean | WebMcpDispatchResult | Promise<WebMcpDispatchResult>)
    | null;
  private _getCommandStatus: WebMcpCommandStatusLookup | null;
  private _reconnectSession: (() => boolean) | null;
  private _setCallsign: ((callsign: string) => { ok: boolean; callsign?: string; error?: string } | boolean) | null;
  private _setClientSettings:
    | ((
        patch: WebMcpClientSettingsPatch
      ) => { ok: boolean; settings?: Record<string, unknown>; error?: string } | boolean)
    | null;
  private _setCameraFocus: ((x: number, z: number, opts?: { entityId?: number }) => boolean | void) | null;
  private _getCameraPose: (() => CameraPose | null) | null;
  private _playCameraPath: ((path: CameraPath) => boolean | void) | null;
  private _setPaused: ((paused: boolean) => boolean | void) | null;
  private _togglePause: (() => boolean | void) | null;
  private _isPaused: () => boolean;
  private _isOnline: () => boolean;
  private _isReplay: () => boolean;
  private _isObserving: () => boolean;
  private _ignoreFog: () => boolean;
  private _getCampaignKnowledge: (() => CampaignKnowledgeWorld | null) | null;
  private _onAction: (info: {
    cmd: string;
    payload: Record<string, unknown>;
    summary: string;
    remote: boolean;
  }) => void;
  private _getSessionInfo: () => WebMcpSessionInfo | null;
  private _now: () => number;
  private _sendChat: ((text: string, scope: 'all' | 'ally') => boolean) | null;
  private _getLobbyStatus: (() => WebMcpLobbyStatus | null) | null;
  private _setReady: ((ready: boolean) => boolean) | null;
  private _waitForPhase:
    | ((
        targets: WebMcpUnifiedPhase[],
        timeoutMs: number
      ) => Promise<{ ok: boolean; phase: WebMcpUnifiedPhase; timedOut?: boolean }>)
    | null;
  private _homeActions: HomeToolActions | null;
  /** Chat received by this player, paged by a bridge-local counter (not the host's message id). */
  private _chatLog: ChatLog;
  private _phase: WebMcpPhase;
  /** Bridge-only damage memory for `underAttack` (never sim state): entity key -> last hp, hit time, and damage window. */
  private _hpMemory: Map<string, { hp: number; hitAt: number; recentDamage: number; windowStartAt: number }>;
  private _hpMemorySim: unknown;
  /** Bridge-only FoW-safe delta tracker, event ring buffer, and enemy ghost cache. */
  private _deltaTracker: WebMcpDeltaTracker;
  /** Bridge-only named squad groups (never sim state). */
  private _unitGroups: Map<string, Set<number>>;
  private _unitGroupsSim: unknown;
  /** Short-lived client-side footprint reservations so chained `place_building` calls never collide on the same tile. */
  private _pendingPlacements: PendingPlacementFootprint[];
  private _pendingPlacementsSim: unknown;
  /** Bridge-only self-chosen strategic plan & recent action history for stateless decision clients (never sim state). */
  private _strategicPlan: StrategicPlanState | null;
  private _recentDecisions: DecisionHistoryEntry[];
  private _strategicStateSim: unknown;
  private _enabled: boolean;
  private _allowDevTools: boolean;
  private _toolControllers: AbortController[];
  private _toolDisposables: Array<() => void>;
  private _usedProvideContext: boolean;
  private _registered: boolean;
  private _active: boolean;
  private _registeredNames: string[];

  constructor(opts: WebMcpBridgeOptions = {}) {
    this._modelContext = opts.modelContext ?? null;
    this._getSim = typeof opts.getSim === 'function' ? opts.getSim : () => opts.sim ?? null;
    this._getLocalTeam =
      typeof opts.getLocalTeam === 'function' ? opts.getLocalTeam : () => this._getSim()?.localTeam ?? 0;
    this._dispatchCommand = typeof opts.dispatchCommand === 'function' ? opts.dispatchCommand : null;
    this._getCommandStatus = typeof opts.getCommandStatus === 'function' ? opts.getCommandStatus : null;
    this._reconnectSession = typeof opts.reconnectSession === 'function' ? opts.reconnectSession : null;
    this._setCallsign = typeof opts.setCallsign === 'function' ? opts.setCallsign : null;
    this._setClientSettings = typeof opts.setClientSettings === 'function' ? opts.setClientSettings : null;
    this._setCameraFocus = typeof opts.setCameraFocus === 'function' ? opts.setCameraFocus : null;
    this._getCameraPose = typeof opts.getCameraPose === 'function' ? opts.getCameraPose : null;
    this._playCameraPath = typeof opts.playCameraPath === 'function' ? opts.playCameraPath : null;
    this._setPaused = typeof opts.setPaused === 'function' ? opts.setPaused : null;
    this._togglePause = typeof opts.togglePause === 'function' ? opts.togglePause : null;
    this._isPaused = typeof opts.isPaused === 'function' ? opts.isPaused : () => Boolean(opts.paused);
    this._isOnline = typeof opts.isOnline === 'function' ? opts.isOnline : () => false;
    this._isReplay = typeof opts.isReplay === 'function' ? opts.isReplay : () => false;
    this._isObserving = typeof opts.isObserving === 'function' ? opts.isObserving : () => false;
    this._ignoreFog = typeof opts.ignoreFog === 'function' ? opts.ignoreFog : () => Boolean(opts.ignoreFog);
    this._getCampaignKnowledge = typeof opts.getCampaignKnowledge === 'function' ? opts.getCampaignKnowledge : null;
    this._onAction = typeof opts.onAction === 'function' ? opts.onAction : () => {};
    this._getSessionInfo = typeof opts.getSessionInfo === 'function' ? opts.getSessionInfo : () => null;
    this._now = typeof opts.now === 'function' ? opts.now : () => Date.now();
    this._sendChat = typeof opts.sendChat === 'function' ? opts.sendChat : null;
    this._getLobbyStatus = typeof opts.getLobbyStatus === 'function' ? opts.getLobbyStatus : null;
    this._setReady = typeof opts.setReady === 'function' ? opts.setReady : null;
    this._waitForPhase = typeof opts.waitForPhase === 'function' ? opts.waitForPhase : null;
    this._homeActions = opts.homeActions ?? null;
    this._chatLog = new ChatLog();
    this._phase = 'none';
    this._hpMemory = new Map();
    this._hpMemorySim = null;
    this._deltaTracker = new WebMcpDeltaTracker();
    this._unitGroups = new Map();
    this._unitGroupsSim = null;
    this._pendingPlacements = [];
    this._pendingPlacementsSim = null;
    this._strategicPlan = null;
    this._recentDecisions = [];
    this._strategicStateSim = null;
    this._enabled = opts.enabled !== false;
    this._allowDevTools = opts.allowDevTools !== false;

    this._toolControllers = [];
    this._toolDisposables = [];
    this._usedProvideContext = false;
    this._registered = false;
    this._active = false;
    this._registeredNames = [];
  }

  _getModelContext(): ModelContextBridgeLike | null {
    if (this._modelContext) return this._modelContext;
    if (typeof globalThis.navigator !== 'undefined' && globalThis.navigator?.modelContext) {
      return globalThis.navigator.modelContext as ModelContextBridgeLike;
    }
    if (typeof globalThis.document !== 'undefined' && globalThis.document?.modelContext) {
      return globalThis.document.modelContext as ModelContextBridgeLike;
    }
    return null;
  }

  getModelContextSource(): 'injected' | 'navigator' | 'document' | 'none' {
    if (this._modelContext) return 'injected';
    if (typeof globalThis.navigator !== 'undefined' && globalThis.navigator?.modelContext) return 'navigator';
    if (typeof globalThis.document !== 'undefined' && globalThis.document?.modelContext) return 'document';
    return 'none';
  }

  /**
   * Lists the currently active tool definitions (name, description, inputSchema, annotations)
   * for fallback callers such as `window.__MALFUTURE__.agent` and same-origin `postMessage`.
   */
  listTools(): Array<{
    name: string;
    description: string;
    inputSchema: JsonSchemaLike;
    annotations?: WebMcpToolDefinitionLike['annotations'];
  }> {
    const phase = this._phase === 'none' ? (this._getSim() ? 'match' : 'home') : this._phase;
    return this.buildToolsForPhase(phase).map((t) => ({
      name: t.name,
      description: t.description,
      inputSchema: t.inputSchema,
      ...(t.annotations ? { annotations: t.annotations } : {}),
    }));
  }

  /**
   * Invokes any tool available in the current phase through the exact same schema validation and
   * zero-cheat guards as native WebMCP (`navigator.modelContext`).
   */
  async invokeTool(name: string, args: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
    const phase = this._phase === 'none' ? (this._getSim() ? 'match' : 'home') : this._phase;
    const tools = this.buildToolsForPhase(phase);
    const tool = tools.find((t) => t.name === name);
    if (!tool) {
      return {
        ok: false,
        error: `Tool "${name}" is not available in phase "${phase}". Available tools: ${tools.map((t) => t.name).join(', ')}`,
      };
    }
    const raw = await tool.execute(args && typeof args === 'object' ? args : {});
    try {
      return JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return { ok: true, raw };
    }
  }

  getCampaignKnowledgeReadout(overrideWorld?: CampaignKnowledgeWorld | null): CampaignKnowledgeWebMcpSummary | null {
    const sim = this._getSim();
    const world = overrideWorld ?? this._resolveCampaignKnowledge(sim);
    if (!sim || !world) return null;
    return buildCampaignKnowledgeWebMcpSummary(
      sim,
      world,
      this._getLocalTeam(),
      this._ignoreFog(),
      this._isObserving()
    );
  }

  private _resolveCampaignKnowledge(sim: WebMcpSimLike | null | undefined): CampaignKnowledgeWorld | null {
    return this._getCampaignKnowledge?.() ?? sim?.campaignKnowledge ?? null;
  }

  private _inspectCampaignEntityForWebMcp(
    sim: WebMcpSimLike,
    world: CampaignKnowledgeWorld,
    entityId: number | string,
    entityKind: 'unit' | 'building' | 'bridge' | 'clue' | undefined,
    localTeam: number
  ): CampaignEntityInspectorView {
    const viewer = resolveWebMcpCampaignViewer(localTeam, this._ignoreFog(), this._isObserving());
    const matchedUnit = (sim.units || []).find((u) => u && (u.id === entityId || String(u.id) === String(entityId)));
    const matchedBuilding = (sim.buildings || []).find(
      (b) => b && (b.id === entityId || String(b.id) === String(entityId))
    );
    const entity: CampaignInspectableEntity =
      entityKind === 'bridge' || entityKind === 'clue'
        ? { id: entityId, kind: entityKind }
        : matchedUnit && entityKind !== 'building'
          ? { ...(matchedUnit as unknown as CampaignInspectableEntity), kind: 'unit' }
          : matchedBuilding && entityKind !== 'unit'
            ? { ...(matchedBuilding as unknown as CampaignInspectableEntity), kind: 'building' }
            : { id: entityId, ...(entityKind ? { kind: entityKind } : {}) };
    return getCampaignEntityInspectorView(sim as unknown as CampaignKnowledgeSimLike, entity, world, viewer);
  }

  getUnifiedPhase(): WebMcpUnifiedPhase {
    const sim = this._getSim();
    return resolveUnifiedSessionPhase(this._phase, this._getSessionInfo(), {
      gameOver: Boolean(sim?.gameOver),
      now: this._now(),
    });
  }

  subscribeEvents(listener: DeltaEventListener): () => void {
    return this._deltaTracker.subscribe(listener);
  }

  _getUnitGroupsMap(sim: WebMcpSimLike): Map<string, Set<number>> {
    if (this._unitGroupsSim !== sim) {
      this._unitGroups.clear();
      this._unitGroupsSim = sim;
    }
    return this._unitGroups;
  }

  _pruneGroupIds(sim: WebMcpSimLike, localTeam: number, ids: Set<number>): number[] {
    const alive = new Set<number>();
    for (const u of sim.units || []) {
      if (u && u.hp > 0 && u.team === localTeam) alive.add(u.id);
    }
    const kept: number[] = [];
    for (const id of ids) {
      if (alive.has(id)) kept.push(id);
      else ids.delete(id);
    }
    return kept;
  }

  _resolveWinnerDetails(sim: WebMcpSimLike): {
    allianceTeam: number | null;
    teams: Array<{ id: number; name: string; faction: string; isHuman: boolean }>;
    label: string | null;
  } | null {
    if (!sim.gameOver) return null;
    const result = resolveMatchWinner(sim as unknown as Parameters<typeof resolveMatchWinner>[0]);
    const teams = result.winningTeams
      .map((tid) => (sim.teams || []).find((t) => t && t.id === tid))
      .filter((t): t is NonNullable<typeof t> => Boolean(t))
      .map((t) => ({
        id: t.id,
        name: String(t.name || `Team ${t.id + 1}`),
        faction: String(t.faction || 'ironbloom'),
        isHuman: Boolean(t.isHuman),
      }));
    const label = teams.length > 0 ? teams.map((t) => `${t.name} (${t.faction})`).join(', ') : null;
    return {
      allianceTeam: result.winner,
      teams,
      label,
    };
  }

  _getActiveToolNames(): string[] {
    if (this._registeredNames.length > 0) return [...this._registeredNames];
    const phase = this._phase === 'none' ? (this._getSim() ? 'match' : 'home') : this._phase;
    return this.buildToolsForPhase(phase).map((t) => t.name);
  }

  getSessionSnapshot(): Record<string, unknown> {
    const sim = this._getSim();
    const info = this._getSessionInfo();
    const now = this._now();
    const gameOver = Boolean(sim?.gameOver);
    const session = resolveSessionStatus(info, {
      gameOver,
      now,
    });
    const phase = resolveUnifiedSessionPhase(this._phase, info, {
      gameOver,
      now,
    });
    const localTeam = sim ? this._getLocalTeam() : (info?.localTeam ?? 0);
    const isEnded = gameOver || phase === 'ended';
    const canCommand =
      !isEnded &&
      !this._isObserving() &&
      !this._isReplay() &&
      !this._isPaused() &&
      Boolean(sim && !sim.gameOver) &&
      localTeam >= 0 &&
      (info?.canCommand ?? (session.state !== 'disconnected' && !info?.reconnecting));
    const availableTools = this._getActiveToolNames();

    return {
      ok: true,
      phase,
      toolPhase: this._phase,
      state: session.state,
      role: session.role,
      roomCode: info?.roomCode || '',
      inMatch: isEnded ? false : Boolean(info?.inMatch ?? (sim && !sim.gameOver)),
      localTeam,
      peerCount: info?.peerCount ?? (session.role === 'offline' ? 0 : 1),
      firstSnapshotReceived:
        info?.firstSnapshotReceived ?? (session.role !== 'guest' || (info?.lastSnapshotAt ?? 0) > 0),
      rttMs: session.rttMs,
      lastAuthoritativeUpdateAgeMs: session.lastAuthoritativeUpdateAgeMs,
      stalled: isEnded ? false : Boolean(info?.stalled ?? session.state === 'stalled'),
      stallReason: isEnded
        ? null
        : (info?.stallReason ?? (session.state === 'stalled' ? 'Authoritative host snapshots stalled' : null)),
      stalledPeer: isEnded ? null : (info?.stalledPeer ?? null),
      reconnecting: isEnded ? false : Boolean(info?.reconnecting),
      reconnectState: isEnded ? 'idle' : (info?.reconnectState ?? (info?.reconnecting ? 'reconnecting' : 'idle')),
      reconnectAttempts: isEnded ? 0 : (info?.reconnectAttempts ?? 0),
      canCommand,
      canReclaimSlot: isEnded ? false : Boolean(info?.canReclaimSlot),
      recoveryHint: isEnded ? null : (info?.recoveryHint ?? null),
      tick: sim?.tick ?? null,
      timeSec: sim ? round1(sim.time) : null,
      webmcpAvailable: this.isSupported(),
      modelContextSource: this.getModelContextSource(),
      toolCount: availableTools.length,
      availableTools,
    };
  }

  _prunePendingPlacements(sim: WebMcpSimLike, team: number): PendingPlacementFootprint[] {
    const now = this._now();
    if (this._pendingPlacementsSim !== sim) {
      this._pendingPlacements = [];
      this._pendingPlacementsSim = sim;
    }
    this._pendingPlacements = this._pendingPlacements.filter((p) => {
      if (now >= p.expiresAt) return false;
      // Drop reservation as soon as the host snapshot confirms a building at that tile.
      const exists = (sim.buildings || []).some(
        (b) => b && b.hp > 0 && b.team === team && b.tx === p.tx && b.tz === p.tz
      );
      return !exists;
    });
    return this._pendingPlacements;
  }

  _reservePendingPlacement(sim: WebMcpSimLike, type: string, tx: number, tz: number): PendingPlacementFootprint {
    const def = BUILDINGS[type];
    const hasExitApron = resolveBuildingExitApron(sim, type);
    const entry: PendingPlacementFootprint = {
      type,
      tx,
      tz,
      w: def?.w ?? 2,
      h: def?.h ?? 2,
      hasExitApron,
      expiresAt: this._now() + PENDING_PLACEMENT_TTL_MS,
    };
    if (this._pendingPlacementsSim !== sim) {
      this._pendingPlacements = [];
      this._pendingPlacementsSim = sim;
    }
    this._pendingPlacements.push(entry);
    return entry;
  }

  _releasePendingPlacement(entry: PendingPlacementFootprint): void {
    const idx = this._pendingPlacements.indexOf(entry);
    if (idx >= 0) this._pendingPlacements.splice(idx, 1);
  }

  isSupported(): boolean {
    const mc = this._getModelContext();
    return Boolean(mc && (typeof mc.registerTool === 'function' || typeof mc.provideContext === 'function'));
  }

  isEnabled(): boolean {
    return this._enabled;
  }

  isRegistered(): boolean {
    return this._registered;
  }

  getRegisteredToolNames(): string[] {
    return [...this._registeredNames];
  }

  setEnabled(enabled: boolean): boolean {
    this._enabled = Boolean(enabled);
    if (!this._enabled) {
      this.unregisterAll();
    } else if (this._active) {
      this.registerAll();
    }
    return this._enabled;
  }

  getPhase(): WebMcpPhase {
    return this._phase;
  }

  /**
   * Synchronize WebMCP tool registration across match start, restart, lobby, end screen and modal states.
   * `phase` picks the tool set; without it, `inMatch` means `match`. A modal hides the match set only:
   * the end screen and the lobby are modals themselves. Calling again with the same phase keeps the
   * registered tools as they are.
   */
  syncMatchState({
    inMatch = false,
    modalOpen = false,
    phase,
  }: { inMatch?: boolean; modalOpen?: boolean; phase?: WebMcpPhase } = {}): boolean {
    let next: WebMcpPhase = phase ?? (inMatch ? 'match' : 'none');
    if (next === 'match' && modalOpen) next = 'none';
    const changed = next !== this._phase;
    this._phase = next;
    this._active = next !== 'none';
    if (this._active && this._enabled) {
      if (!changed && this._registered) return true;
      return this.registerAll();
    }
    this.unregisterAll();
    return false;
  }

  /**
   * Register the tool set of the current phase with per-tool `AbortController` cleanup.
   */
  registerAll(): boolean {
    this.unregisterAll();
    if (!this._enabled) return false;

    const mc = this._getModelContext();
    if (!mc) return false;

    const tools = this.buildToolsForPhase(this._phase === 'none' ? 'match' : this._phase);
    try {
      if (typeof mc.registerTool === 'function') {
        for (const tool of tools) {
          const controller = new AbortController();
          this._toolControllers.push(controller);
          const disposable = mc.registerTool(tool, { signal: controller.signal });
          if (
            disposable &&
            (typeof disposable === 'object' || typeof disposable === 'function') &&
            'catch' in disposable &&
            typeof (disposable as { catch?: unknown }).catch === 'function'
          ) {
            // Native Chrome `document.modelContext.registerTool` returns a Promise that rejects
            // with AbortError when `controller.abort()` unregisters the tool.
            (disposable as Promise<unknown>).catch(() => {});
          }
          if (
            disposable &&
            typeof disposable === 'object' &&
            'unregister' in disposable &&
            typeof (disposable as { unregister?: unknown }).unregister === 'function'
          ) {
            const unreg = (disposable as { unregister: () => void }).unregister.bind(disposable);
            this._toolDisposables.push(unreg);
          } else if (typeof disposable === 'function') {
            this._toolDisposables.push(disposable as () => void);
          }
        }
        this._usedProvideContext = false;
        this._registered = true;
        this._registeredNames = tools.map((t) => t.name);
        this._publishToolIndex();
        return true;
      }

      if (typeof mc.provideContext === 'function') {
        mc.provideContext({ tools });
        this._usedProvideContext = true;
        this._registered = true;
        this._registeredNames = tools.map((t) => t.name);
        this._publishToolIndex();
        return true;
      }
    } catch {
      this.unregisterAll();
    }

    return false;
  }

  unregisterAll(): void {
    const mc = this._getModelContext();

    for (const controller of this._toolControllers) {
      try {
        controller.abort();
      } catch {}
    }
    this._toolControllers = [];

    for (const dispose of this._toolDisposables) {
      try {
        dispose();
      } catch {}
    }
    this._toolDisposables = [];

    if (this._usedProvideContext && mc && typeof mc.clearContext === 'function') {
      try {
        mc.clearContext();
      } catch {}
    }
    if (this._registered && mc && typeof mc.unregisterTool === 'function') {
      for (const name of this._registeredNames) {
        try {
          mc.unregisterTool(name);
        } catch {}
      }
    }

    this._usedProvideContext = false;
    this._registered = false;
    this._registeredNames = [];
    this._publishToolIndex();
  }

  _publishToolIndex(): void {
    try {
      if (typeof document !== 'undefined' && document.documentElement?.dataset) {
        if (this._registeredNames.length > 0) {
          document.documentElement.dataset.webmcpTools = this._registeredNames.join(',');
          document.documentElement.dataset.webmcpToolCount = String(this._registeredNames.length);
        } else {
          delete document.documentElement.dataset.webmcpTools;
          delete document.documentElement.dataset.webmcpToolCount;
        }
      }
    } catch {}
  }

  destroy(): void {
    this._active = false;
    this.unregisterAll();
  }

  private _syncStrategicSim(sim: WebMcpSimLike | null): void {
    if (sim !== this._strategicStateSim) {
      this._strategicStateSim = sim;
      this._strategicPlan = null;
      this._recentDecisions = [];
    }
  }

  private _recordDecision(tool: string, summary: string, ok: boolean): void {
    const sim = this._getSim();
    this._syncStrategicSim(sim);
    const timeSec = Math.round(Number(sim?.time || 0));
    this._recentDecisions.push({ timeSec, tool, summary: summary.slice(0, 80), ok });
    if (this._recentDecisions.length > 10) {
      this._recentDecisions.splice(0, this._recentDecisions.length - 10);
    }
  }

  /** Send one command and wait for its outcome (the host's ack on a guest). */
  async _runCommand(
    cmd: string,
    payload: Record<string, unknown>,
    actionSummary: string,
    opts?: { requestId?: string }
  ): Promise<RunCommandResult> {
    const res = await this._beginCommand(cmd, payload, actionSummary, opts);
    this._recordDecision(cmd, actionSummary || cmd, Boolean(res?.ok));
    return res;
  }

  /**
   * Checks, pre-checks and dispatches a command synchronously; only waiting for the outcome is async.
   * A refusal found before sending comes back as a plain object, so batches can stop at once.
   */
  _beginCommand(
    cmd: string,
    payload: Record<string, unknown>,
    actionSummary: string,
    opts?: { requestId?: string }
  ): RunCommandResult | Promise<RunCommandResult> {
    if (!SUPPORTED_COMMANDS.has(cmd)) {
      return { ok: false, error: `Unsupported command "${cmd}"` };
    }
    if (this._isReplay()) {
      return { ok: false, error: 'Cannot execute command during replay playback' };
    }
    if (this._isObserving()) {
      return { ok: false, error: 'Observer mode: commands are disabled' };
    }
    if (this._isPaused()) {
      return { ok: false, error: 'Cannot execute command while match is paused' };
    }
    const sim = this._getSim();
    if (!sim) {
      return { ok: false, error: 'No active match simulation' };
    }
    if (CAMPAIGN_NET_COMMANDS.has(cmd) && (!sim.campaignRuntime || (sim.gameMode && sim.gameMode !== 'skirmish'))) {
      return {
        ok: false,
        reason: 'UNSUPPORTED_COMMAND',
        error: `Campaign command "${cmd}" is not supported outside an active campaign scenario`,
      };
    }
    if (sim.gameOver) {
      return { ok: false, error: 'Match is already over' };
    }

    const localTeam = this._getLocalTeam();
    // Local pre-check on the team's own funds, prerequisites, queues and placement. On a guest this
    // reads the last snapshot, so a borderline order may still be refused (or accepted) by the host.
    const failure = sim.getNetCommandFailureReason?.(localTeam, cmd, payload);
    if (failure) return failureResult(cmd, failure);

    if (typeof this._dispatchCommand === 'function') {
      const dispatchResult = this._dispatchCommand(cmd, payload, opts);
      if (dispatchResult && typeof (dispatchResult as Promise<unknown>).then === 'function') {
        return (dispatchResult as Promise<WebMcpDispatchResult>).then(
          (res) => this._finishDispatch(cmd, payload, actionSummary, res, Boolean(sim.isNetClient)),
          (err: unknown) => ({ ok: false, error: err instanceof Error ? err.message : String(err) })
        );
      }
      return this._finishDispatch(
        cmd,
        payload,
        actionSummary,
        dispatchResult as boolean | WebMcpDispatchResult,
        Boolean(sim.isNetClient)
      );
    }

    if (typeof sim.executeNetCommand !== 'function') {
      return { ok: false, error: 'Simulation executeNetCommand is unavailable' };
    }
    const executed = Boolean(sim.executeNetCommand(localTeam, cmd, payload));
    if (!executed) {
      return failureResult(cmd, sim.getNetCommandFailureReason?.(localTeam, cmd, payload) || { code: 'REJECTED' });
    }

    try {
      this._onAction({ cmd, payload, summary: actionSummary, remote: false });
    } catch {}
    return {
      ok: true,
      remote: false,
      status: 'applied',
      ...(opts?.requestId ? { requestId: opts.requestId } : {}),
      cmd,
      payload,
    };
  }

  /**
   * Alerts the local player can see: sim alerts for the team (or in view), then the HUD's radar pings,
   * which are the only alerts a guest has (sim alerts are not in snapshots).
   */
  _collectAlerts(
    sim: WebMcpSimLike,
    localTeam: number
  ): Array<{ type: string; text: string; x: number; z: number; source: 'alert' | 'ping' }> {
    const alerts = (sim.alerts || [])
      .filter((a) => a && (a.team == null || a.team === localTeam || isWorldPositionVisible(sim, a.x, a.z, localTeam)))
      .slice(-8)
      .map((a) => ({
        type: a.type || 'alert',
        text: a.message || a.text || a.label || '',
        x: round1(a.x),
        z: round1(a.z),
        source: 'alert' as const,
      }));
    // Pings are pushed for sim.localTeam only; a bridge reading another team gets none.
    const pings =
      localTeam === (sim.localTeam ?? 0)
        ? (sim.alertPings || [])
            .filter((p) => p && Number.isFinite(p.x) && Number.isFinite(p.z))
            .slice(-8)
            .map((p) => ({
              type: p.kind || 'ping',
              text: p.label || '',
              x: round1(p.x),
              z: round1(p.z),
              source: 'ping' as const,
            }))
        : [];
    return [...alerts, ...pings];
  }

  /**
   * Own units and buildings hit in the last UNDER_ATTACK_MEMORY_MS. A hit is a hit flash, a self-repair
   * cooldown, or less HP than at the previous read: tools run only when called, and a guest's hit
   * flash fades in under 0.2 s, so HP compared with the last call catches hits between calls.
   */
  _computeUnderAttack(sim: WebMcpSimLike, localTeam: number) {
    const now = this._now();
    if (this._hpMemorySim !== sim) {
      this._hpMemory.clear();
      this._hpMemorySim = sim;
    }
    const seen = new Set<string>();
    const recentInfo = new Map<string, { recentDamage: number; attackType: string | null; direction: string | null }>();
    const recent = <T extends UnitState | BuildingState>(e: T, key: string): boolean => {
      seen.add(key);
      const prev = this._hpMemory.get(key);
      const hpDrop = prev !== undefined && e.hp < prev.hp - 0.01 ? prev.hp - e.hp : 0;
      const hitNow = (Number(e.selfRepairCooldown) || 0) > 0 || (Number(e.hitFlash) || 0) > 0 || hpDrop > 0;
      const hitAt = hitNow ? now : (prev?.hitAt ?? -Infinity);
      const windowExpired = !prev || now - prev.windowStartAt > UNDER_ATTACK_MEMORY_MS;
      const recentDamage = windowExpired ? hpDrop : prev.recentDamage + hpDrop;
      const windowStartAt = windowExpired && hpDrop > 0 ? now : (prev?.windowStartAt ?? now);
      this._hpMemory.set(key, { hp: e.hp, hitAt, recentDamage, windowStartAt });
      const active = now - hitAt <= UNDER_ATTACK_MEMORY_MS;
      if (active) {
        const rec = e as unknown as Record<string, unknown>;
        const lastHitTick = typeof rec._lastHitTick === 'number' ? rec._lastHitTick : -9999;
        const freshHitMeta = sim.tick != null ? sim.tick - lastHitTick <= 120 : true;
        const attackType =
          freshHitMeta && typeof rec._lastHitType === 'string' && rec._lastHitType ? rec._lastHitType : null;
        let direction: string | null = null;
        if (
          freshHitMeta &&
          typeof rec._lastHitDirX === 'number' &&
          Number.isFinite(rec._lastHitDirX) &&
          typeof rec._lastHitDirZ === 'number' &&
          Number.isFinite(rec._lastHitDirZ)
        ) {
          direction = compassDirectionFromVector(rec._lastHitDirX, rec._lastHitDirZ);
        }
        recentInfo.set(key, {
          recentDamage: Math.round(recentDamage),
          attackType,
          direction,
        });
      }
      return active;
    };
    const damagedUnits = (sim.units || []).filter(
      (u) => u && u.hp > 0 && u.team === localTeam && recent(u, `u${u.id}`)
    );
    const damagedBuildings = (sim.buildings || []).filter(
      (b) => b && b.hp > 0 && b.team === localTeam && recent(b, `b${b.id}`)
    );
    for (const key of this._hpMemory.keys()) if (!seen.has(key)) this._hpMemory.delete(key);
    const visibleEnemyUnits: Array<{ id: number; x: number; z: number }> = [];
    for (const eu of sim.units || []) {
      if (!eu || eu.hp <= 0 || !isEnemy(sim, localTeam, eu.team)) continue;
      if (
        isEnemyUnitConcealedToViewer(
          eu as unknown as VisibilityUnitLike,
          sim as unknown as VisibilitySimLike,
          localTeam,
          false
        )
      ) {
        continue;
      }
      if (!isWorldPositionVisible(sim, eu.x, eu.z, localTeam)) continue;
      visibleEnemyUnits.push({ id: eu.id, x: eu.x, z: eu.z });
    }
    const nearbyEnemyIds = (x: number, z: number): number[] => {
      const hits: Array<{ id: number; d: number }> = [];
      for (let i = 0; i < visibleEnemyUnits.length; i++) {
        const eu = visibleEnemyUnits[i];
        const d = Math.hypot(eu.x - x, eu.z - z);
        if (d <= 20) hits.push({ id: eu.id, d });
      }
      hits.sort((a, b) => a.d - b.d);
      return hits.slice(0, 8).map((h) => h.id);
    };

    const formatDamagedEntity = (
      entity: { id: number; type: string; x: number; z: number; hp: number; maxHp?: number },
      prefix: 'u' | 'b'
    ) => {
      const meta = recentInfo.get(`${prefix}${entity.id}`);
      const attackerIds = nearbyEnemyIds(entity.x, entity.z);
      return {
        id: entity.id,
        type: entity.type,
        x: round1(entity.x),
        z: round1(entity.z),
        hp: Math.round(entity.hp),
        maxHp: Math.round(entity.maxHp || entity.hp),
        recentDamage: meta?.recentDamage ?? 0,
        ...(meta?.attackType ? { attackType: meta.attackType } : {}),
        ...(meta?.direction ? { direction: meta.direction } : {}),
        ...(attackerIds.length > 0 ? { attackerIds } : {}),
      };
    };

    return {
      active: damagedUnits.length > 0 || damagedBuildings.length > 0,
      windowSec: UNDER_ATTACK_MEMORY_MS / 1000,
      unitCount: damagedUnits.length,
      buildingCount: damagedBuildings.length,
      units: damagedUnits.slice(0, 8).map((u) => formatDamagedEntity(u, 'u')),
      buildings: damagedBuildings.slice(0, 8).map((b) => formatDamagedEntity(b, 'b')),
    };
  }

  /** Turn a dispatch answer into a tool result: `status` is applied, held, sent or (on failure) rejected. */
  _finishDispatch(
    cmd: string,
    payload: Record<string, unknown>,
    actionSummary: string,
    dispatchResult: boolean | WebMcpDispatchResult | null | undefined,
    isNetClient: boolean
  ): RunCommandResult {
    const ids = (r: WebMcpDispatchResult) => ({
      ...(r.commandId !== undefined ? { commandId: r.commandId } : {}),
      ...(r.requestId ? { requestId: r.requestId } : {}),
      ...(r.deduplicated ? { deduplicated: true } : {}),
    });
    if (dispatchResult && typeof dispatchResult === 'object') {
      const remote = Boolean(dispatchResult.remote ?? true);
      if (!dispatchResult.ok || dispatchResult.status === 'rejected' || dispatchResult.status === 'unsent') {
        const base: RunCommandResult = dispatchResult.reason
          ? failureResult(cmd, {
              code: dispatchResult.reason as CommandFailure['code'],
              have: dispatchResult.have,
              need: dispatchResult.need,
              missing: dispatchResult.missing,
            })
          : { ok: false, error: dispatchResult.error || `Command "${cmd}" was rejected` };
        return {
          ...base,
          ok: false,
          remote,
          status: dispatchResult.status === 'unsent' ? 'unsent' : 'rejected',
          ...ids(dispatchResult),
          ...(dispatchResult.error && !dispatchResult.reason ? { error: dispatchResult.error } : {}),
        };
      }
      // Without a status, a local (host/offline) dispatch ran the command; a remote one only sent it.
      const status = dispatchResult.status || (remote ? 'sent' : 'applied');
      try {
        this._onAction({ cmd, payload, summary: actionSummary, remote });
      } catch {}
      return { ok: true, remote, status, ...ids(dispatchResult), cmd, payload };
    }
    if (dispatchResult === true) {
      try {
        this._onAction({ cmd, payload, summary: actionSummary, remote: true });
      } catch {}
      return { ok: true, remote: true, status: 'sent', cmd, payload };
    }
    if (isNetClient) {
      return {
        ok: false,
        remote: true,
        status: 'unsent',
        error: `Remote command "${cmd}" was rejected or failed to send`,
      };
    }
    return { ok: false, error: `Command "${cmd}" was not dispatched` };
  }

  _wrapTool<TInput extends Record<string, unknown> = Record<string, unknown>>(
    def: Omit<WebMcpToolDefinitionLike, 'execute'>,
    handler: (input: TInput) => unknown | Promise<unknown>
  ): WebMcpToolDefinitionLike {
    return {
      ...def,
      execute: async (rawInput: Record<string, unknown>) => {
        const validation = validateSchemaInput(def.inputSchema, rawInput);
        if (!validation.valid) {
          return JSON.stringify({ ok: false, error: validation.error });
        }
        try {
          const result = await handler(validation.data as TInput);
          return JSON.stringify(result);
        } catch (err) {
          return JSON.stringify({
            ok: false,
            error: err instanceof Error ? err.message : String(err),
          });
        }
      },
    };
  }

  /** Record a chat line this player received (main.ts calls it from `NetSession.onChat`). */
  noteChat(msg: ChatMessageLike | null | undefined): void {
    this._chatLog.note(msg);
  }

  /** Forget the chat log (leaving a multiplayer session). */
  clearChat(): void {
    this._chatLog.clear();
  }

  _chatLobbyContext(): ChatLobbyToolContext {
    return {
      wrapTool: (def, handler) => this._wrapTool(def, handler),
      chatLog: this._chatLog,
      isOnline: () => Boolean(this._isOnline()),
      isObserving: () => Boolean(this._isObserving()),
      now: () => this._now(),
      sendChat: this._sendChat,
      getLobbyStatus: this._getLobbyStatus,
      getUnifiedPhase: () => this.getUnifiedPhase(),
      waitForPhase: this._waitForPhase ?? undefined,
      setReady: this._setReady,
      setCallsign: this._setCallsign ?? undefined,
      setClientSettings: this._setClientSettings ?? undefined,
      onAction: (info) => this._onAction(info),
    };
  }

  _buildSharedSessionTools(): {
    getSessionStatus: WebMcpToolDefinitionLike;
    getGameRules: WebMcpToolDefinitionLike;
    reconnectSession: WebMcpToolDefinitionLike;
  } {
    const getSessionStatus = this._wrapTool(
      {
        name: 'get_session_status',
        description:
          'Always-available session & connection status across home, lobby, loading, live play, stalls, reconnects, and match end. Reports unified phase, role, roomCode, peerCount, firstSnapshotReceived, rttMs, snapshot age, stallReason/stalledPeer, reconnecting, canCommand, canReclaimSlot, and recoveryHint.',
        inputSchema: { type: 'object', properties: {}, additionalProperties: false },
        annotations: { readOnlyHint: true },
      },
      () => this.getSessionSnapshot()
    );

    const getGameRules = this._wrapTool(
      {
        name: 'get_game_rules',
        description:
          'Read the complete MALFUTURE strategic mechanics, faction cheat sheet, unit counter matrix, and rules guide: Vitrix/Alloy economy (Alloy Salvage Relays, Scrap Fields, Black Market), Singularity Cores (pickup, escort-to-Yard/Tech-Lab socketing, Tier 1-3 bonuses, Ascendance Victory), Construction Yard pop-cap upgrades, Caches/Vaults, Landmarks, Garrisons, Doctrines/Directives, and coordinate rules.',
        inputSchema: {
          type: 'object',
          properties: {
            faction: {
              type: 'string',
              description:
                'Optional faction id (e.g. ironbloom, glassbone, chitin, aurelia, rustborn) to filter factionCheatSheet',
            },
          },
          additionalProperties: false,
        },
        annotations: { readOnlyHint: true },
      },
      (input: { faction?: string }) =>
        buildGameRulesBrief(this._getSim(), this._getLocalTeam(), {
          ...(typeof input?.faction === 'string' && input.faction.trim() ? { faction: input.faction.trim() } : {}),
        })
    );

    const reconnectSession = this._wrapTool(
      {
        name: 'reconnect_session',
        description:
          'Guest multiplayer recovery: trigger a reconnect attempt to the current room code to reclaim your seat and resync snapshots after a disconnect or stall.',
        inputSchema: { type: 'object', properties: {}, additionalProperties: false },
        annotations: { readOnlyHint: false },
      },
      () => {
        const info = this._getSessionInfo();
        if (info?.role !== 'guest') {
          return { ok: false, error: 'reconnect_session is only available for multiplayer guests' };
        }
        if (!this._reconnectSession) {
          return { ok: false, error: 'Reconnect handler is unavailable' };
        }
        const started = Boolean(this._reconnectSession());
        if (!started) {
          return { ok: false, error: 'Unable to start reconnect (missing roomCode or session not guest)' };
        }
        this._onAction({
          cmd: 'reconnectSession',
          payload: { roomCode: info.roomCode || '' },
          summary: `Reconnecting to ${info.roomCode || 'host'}`,
          remote: false,
        });
        return {
          ok: true,
          roomCode: info.roomCode || '',
          session: this.getSessionSnapshot(),
        };
      }
    );

    return { getSessionStatus, getGameRules, reconnectSession };
  }

  /** The tools registered in `phase` (`match` is the full in-match set from `buildTools`). */
  buildToolsForPhase(phase: WebMcpPhase): WebMcpToolDefinitionLike[] {
    if (phase === 'ended') {
      return this.buildTools().filter((t) => WEBMCP_ENDED_TOOL_NAMES.includes(t.name));
    }
    if (phase === 'lobby') {
      const ctx = this._chatLobbyContext();
      const { getSessionStatus, getGameRules, reconnectSession } = this._buildSharedSessionTools();
      const { getLobbyStatus, setReady, waitForMatchStart } = buildLobbyTools(ctx);
      const { setCallsign, setClientSettings } = buildClientSetupTools(ctx);
      const { getChatHistory, sendChat } = buildChatTools(ctx);
      return [
        getSessionStatus,
        getGameRules,
        getLobbyStatus,
        setReady,
        waitForMatchStart,
        setCallsign,
        setClientSettings,
        reconnectSession,
        getChatHistory,
        sendChat,
      ];
    }
    if (phase === 'home') {
      const { getSessionStatus, getGameRules } = this._buildSharedSessionTools();
      const { setCallsign, setClientSettings } = buildClientSetupTools(this._chatLobbyContext());
      const homeTools = buildHomeTools({
        wrapTool: (def, handler) => this._wrapTool(def, handler),
        actions: this._homeActions,
        isOnline: this._isOnline,
        onAction: (info) => this._onAction(info),
      });
      return [getSessionStatus, getGameRules, ...homeTools, setCallsign, setClientSettings];
    }
    return this.buildTools();
  }

  buildTools(): WebMcpToolDefinitionLike[] {
    const requireActiveSim = () => {
      const sim = this._getSim();
      if (!sim) throw new Error('No active match simulation');
      return { sim, localTeam: this._getLocalTeam() };
    };
    const resolveActiveBuildable = (type: string) => {
      const activeSim = this._getSim();
      return resolveBuildableStructure(type, activeSim?.teams?.[this._getLocalTeam()]?.faction);
    };

    const wrapEmptyReadOnlyTool = (name: string, description: string, handler: () => unknown) =>
      this._wrapTool(
        {
          name,
          description,
          inputSchema: { type: 'object', properties: {}, additionalProperties: false },
          annotations: { readOnlyHint: true },
        },
        handler
      );

    // 1. get_match_status
    const getMatchStatus = wrapEmptyReadOnlyTool(
      'get_match_status',
      'Get current match status, map metadata, local team/faction, pause/victory state, and local alerts.',
      () => {
        const { sim, localTeam } = requireActiveSim();
        const ts = sim.teams?.[localTeam];
        const mapId = sim.map?.id || 'unknown';
        const mapMeta = MAPS[mapId];
        const ownAlerts = this._collectAlerts(sim, localTeam);
        const underAttack = this._computeUnderAttack(sim, localTeam);

        const session = resolveSessionStatus(this._getSessionInfo(), {
          gameOver: Boolean(sim.gameOver),
          now: this._now(),
        });
        const result = resolveMatchWinner(sim as unknown as Parameters<typeof resolveMatchWinner>[0]);
        const ignoreFog = this._ignoreFog();
        const specialMode = resolveSpecialGameModeSummaries(sim, localTeam, {
          getWaveSurvival: (s, t) => buildWaveSurvivalWebMcpSummary(s, t, ignoreFog),
          getDoomsday: (s, t) => buildDoomsdayWebMcpSummary(s, t, ignoreFog),
          getNomadic: (s, t) => buildNomadicWebMcpSummary(s, t, ignoreFog),
          getMonolithSiege: (s, t) => buildMonolithSiegeWebMcpSummary(s, t, ignoreFog),
          getGauntlet: (s, t) => buildGauntletWebMcpSummary(s, t, ignoreFog),
        });
        const winnerDetails = this._resolveWinnerDetails(sim);
        const startingCredits = (sim as { startingCredits?: number }).startingCredits;
        const campaignKnowledge = buildCampaignKnowledgeWebMcpSummary(
          sim,
          this._resolveCampaignKnowledge(sim),
          localTeam,
          ignoreFog,
          this._isObserving()
        );
        return {
          ok: true,
          mapId,
          mapName: mapMeta?.name || sim.map?.name || mapId,
          mode: this._isOnline() ? 'multiplayer' : 'skirmish',
          ...(specialMode.isSpecialMode ? { gameMode: sim.gameMode } : {}),
          ...(startingCredits !== undefined ? { startingCredits } : {}),
          session,
          paused: Boolean(this._isPaused()),
          gameOver: Boolean(sim.gameOver),
          winner: sim.winner ?? null,
          ...(winnerDetails ? { winnerDetails } : {}),
          // The teams that won (sim.winner may hold an alliance id); empty while the match runs.
          winningTeams: result.winningTeams,
          localResult: sim.gameOver
            ? localTeam < 0
              ? 'observer'
              : result.winningTeams.includes(localTeam)
                ? 'victory'
                : 'defeat'
            : null,
          victoryReason: sim.victoryReason ?? null,
          timeSec: round1(sim.time),
          tick: sim.tick ?? 0,
          localTeam,
          faction: ts?.faction || 'ironbloom',
          allianceTeam: ts?.allianceTeam ?? localTeam + 1,
          mutators: sim.mutators || {},
          activeDisaster: sim.disasters?.activeDisaster?.type || null,
          underAttack,
          alerts: ownAlerts,
          ...specialMode.fields,
          ...(campaignKnowledge ? { campaignKnowledge } : {}),
          teams: (sim.teams || []).map((t) => ({
            id: t.id,
            name: t.name || `Team ${t.id + 1}`,
            faction: t.faction,
            allianceTeam: t.allianceTeam,
            defeated: Boolean(t.defeated),
            isHuman: Boolean(t.isHuman),
            ...((t as { isWaveDirector?: boolean }).isWaveDirector ? { isWaveDirector: true } : {}),
          })),
        };
      }
    );

    // 1b. get_post_match_summary
    const getPostMatchSummary = this._wrapTool(
      {
        name: 'get_post_match_summary',
        description:
          'Read the structured post-match summary (duration, victoryReason, winnerDetails with callsign and faction, per-team economy/combat stats, and own recent losses). Available once gameOver is true (including on the ended screen).',
        inputSchema: { type: 'object', properties: {}, additionalProperties: false },
        annotations: { readOnlyHint: true },
      },
      () => {
        const { sim, localTeam } = requireActiveSim();
        if (!sim.gameOver) {
          return {
            ok: false,
            error: 'Match is still in progress; post-match summary is available once gameOver is true',
          };
        }
        const result = resolveMatchWinner(sim as unknown as Parameters<typeof resolveMatchWinner>[0]);
        const winnerDetails = this._resolveWinnerDetails(sim);
        const allStats = (sim as { stats?: Array<Record<string, unknown>> }).stats || [];
        const n = (v: unknown) => Math.round(Number(v) || 0);
        const teams = (sim.teams || []).map((t, idx) => {
          const st = allStats[idx] || {};
          return {
            id: t.id,
            name: t.name || `Team ${t.id + 1}`,
            faction: t.faction,
            allianceTeam: t.allianceTeam,
            isHuman: Boolean(t.isHuman),
            defeated: Boolean(t.defeated),
            won: result.winningTeams.includes(t.id),
            creditsRemaining: Math.floor(t.credits ?? 0),
            alloyRemaining: Math.floor(t.alloy ?? 0),
            harvested: n(st.harvested),
            earned: n(st.earned),
            alloyEarned: n(st.alloyEarned),
            unitsBuilt: n(st.unitsBuilt),
            unitsLost: n(st.unitsLost),
            buildingsBuilt: n(st.buildingsBuilt),
            buildingsLost: n(st.buildingsLost),
            kills: n(st.kills),
          };
        });
        const ownLosses = this._deltaTracker
          .collectRecentLosses(sim, localTeam, (wx, wz) => isWorldPositionVisible(sim, wx, wz, localTeam))
          .filter((l) => l.team === localTeam)
          .slice(-20);
        return {
          ok: true,
          mapId: sim.map?.id || 'unknown',
          gameMode: sim.gameMode || 'skirmish',
          durationSec: round1(sim.time),
          tick: sim.tick ?? 0,
          ...((sim as { startingCredits?: number }).startingCredits !== undefined
            ? { startingCredits: (sim as { startingCredits?: number }).startingCredits }
            : {}),
          winner: sim.winner ?? null,
          winningTeams: result.winningTeams,
          winnerDetails,
          localTeam,
          localResult: localTeam < 0 ? 'observer' : result.winningTeams.includes(localTeam) ? 'victory' : 'defeat',
          victoryReason: sim.victoryReason ?? null,
          teams,
          recentOwnLosses: ownLosses,
        };
      }
    );

    // 2. get_economy_status
    const getEconomyStatus = wrapEmptyReadOnlyTool(
      'get_economy_status',
      'Get local team Vitrix credits, Alloy, power balance, population cap, Yard tier, and queues.',
      () => {
        const { sim, localTeam } = requireActiveSim();
        const ts = sim.teams?.[localTeam];
        if (!ts) throw new Error(`Invalid local team ${localTeam}`);
        const pop = typeof sim.getPopUsage === 'function' ? sim.getPopUsage(localTeam) : { used: 0, queued: 0, cap: 0 };
        const yard = (sim.buildings || []).find((b) => b && b.team === localTeam && b.hp > 0 && b.type === 'yard');
        const harvesters = (sim.units || []).filter(
          (u) => u && u.hp > 0 && u.team === localTeam && u.type === 'harvester'
        );
        const activeHarvesters = harvesters.filter(
          (u) => !u.pathBlocked && String(u.state || '').toUpperCase() !== 'IDLE'
        );
        const factionDef = FACTIONS[ts.faction as keyof typeof FACTIONS];
        const harvestMult = factionDef?.harvestMult ?? factionDef?.harvestRateMult ?? 1.0;
        const yieldMult = sim.relics?.getTeamBonuses?.(localTeam)?.yieldMult ?? 1.0;
        const relayIncome = Number(ts.vtxRelayIncome ?? 0);
        const harvesterIncomeRate = round1(activeHarvesters.length * 6.0 * harvestMult * yieldMult);
        const vtxNetIncome = round1(relayIncome + harvesterIncomeRate);

        const constructingBuildings = (sim.buildings || [])
          .filter((b) => b && b.team === localTeam && b.hp > 0 && (b.buildProgress ?? 1.0) < 1.0)
          .map((b) => {
            const def = resolveBuildingDef(b.type, ts.faction) ?? BUILDINGS[b.type];
            const progress = clamp(Number(b.buildProgress ?? 0), 0, 1);
            const buildTimeSec = def?.buildTime ?? 0;
            const remainingSec = buildTimeSec > 0 ? round1(buildTimeSec * (1 - progress)) : 0;
            return {
              id: b.id,
              type: b.type,
              tx: b.tx,
              tz: b.tz,
              buildProgress: round1(progress),
              buildTimeSec,
              remainingSec,
            };
          });
        const yardQueue = authoritative(ts.queues?.building);
        const yardBusy = yardQueue.length > 0 || Boolean(ts.readyBuilding) || constructingBuildings.length > 0;

        return {
          ok: true,
          localTeam,
          ...((sim as { startingCredits?: number }).startingCredits !== undefined
            ? { startingCredits: (sim as { startingCredits?: number }).startingCredits }
            : {}),
          credits: Math.floor(ts.credits ?? 0),
          alloy: Math.floor(ts.alloy ?? 0),
          storageCap: ts.storageCap ?? 0,
          alloyStorageCap: ts.alloyStorageCap ?? 0,
          alloyIncome: round1(ts.alloyIncome),
          alloyDrain: round1(ts.alloyDrain),
          alloyNetIncome: round1((ts.alloyIncome ?? 0) - (ts.alloyDrain ?? 0)),
          rawVtx: round1(ts.rawVtx ?? 0),
          rawVtxCap: Math.round(ts.rawVtxCap ?? 0),
          vtxProcessCap: round1(ts.vtxProcessCap ?? 0),
          vtxProcessRate: round1(ts.vtxProcessRate ?? 0),
          rawScrap: round1(ts.rawScrap ?? 0),
          rawScrapCap: Math.round(ts.rawScrapCap ?? 0),
          scrapProcessCap: round1(ts.scrapProcessCap ?? 0),
          scrapProcessRate: round1(ts.scrapProcessRate ?? 0),
          vtxRelayIncome: round1(relayIncome),
          harvesterCount: harvesters.length,
          activeHarvesterCount: activeHarvesters.length,
          harvesterIncomeRate,
          vtxNetIncome,
          vtxIncomePerMin: Math.round((relayIncome + harvesterIncomeRate) * 60),
          powerProduced: ts.powerProduced ?? 0,
          powerConsumed: ts.powerConsumed ?? 0,
          lowPower: Boolean(ts.lowPower),
          powerFactor: ts.powerFactor ?? 1.0,
          popUsed: pop.used ?? 0,
          popQueued: pop.queued ?? 0,
          popCap: pop.cap ?? 0,
          yardTier: yard?.yardTier ?? 1,
          yardBusy,
          constructingBuildings,
          // Black-market price, credits per 100 Alloy (trade_alloy); a guest's copy can lag one snapshot
          marketPrice: readMarketPrice(sim),
          readyBuilding: ts.readyBuilding ?? null,
          queues: {
            building: yardQueue.map((q) => ({
              type: q.type,
              progress: round1(q.progress),
              buildTime: q.buildTime,
            })),
            droid: authoritative(ts.queues?.droid).map((q) => ({
              type: q.type,
              progress: round1(q.progress),
              buildTime: q.buildTime,
            })),
            vehicle: authoritative(ts.queues?.vehicle).map((q) => ({
              type: q.type,
              progress: round1(q.progress),
              buildTime: q.buildTime,
            })),
            research: authoritative(ts.queues?.research).map((q) => ({
              id: q.id || q.type,
              progress: round1(q.progress),
              buildTime: q.buildTime,
            })),
          },
        };
      }
    );

    // 3. get_visible_units
    const getVisibleUnits = this._wrapTool(
      {
        name: 'get_visible_units',
        description: 'List friendly and allied units with health, position, state, stance, and idle flags.',
        inputSchema: {
          type: 'object',
          properties: {
            category: { type: 'string', enum: ['all', 'combat', 'worker', 'droid', 'vehicle'] },
            idleOnly: { type: 'boolean' },
          },
          additionalProperties: false,
        },
        annotations: { readOnlyHint: true },
      },
      (input: { category?: string; idleOnly?: boolean }) => {
        const { sim, localTeam } = requireActiveSim();
        const snap = buildVisibleSnapshot(sim, localTeam);
        if (!snap) throw new Error('No active match simulation');
        const cat = input.category || 'all';
        const idleOnly = Boolean(input.idleOnly);

        const units = snap.ownUnits.filter((u) => {
          if (idleOnly && !u.isIdle) return false;
          if (cat === 'worker') return u.type === 'harvester' || u.type === 'salvager';
          if (cat === 'combat')
            return u.type !== 'harvester' && u.type !== 'salvager' && u.type !== 'mcv' && !isSupportVehicle(u.type);
          if (cat === 'droid' || cat === 'vehicle') return u.category === cat;
          return true;
        });

        return {
          ok: true,
          localTeam,
          count: units.length,
          idleCount: units.filter((u) => u.isIdle).length,
          units,
        };
      }
    );

    // 4. get_visible_buildings
    const getVisibleBuildings = this._wrapTool(
      {
        name: 'get_visible_buildings',
        description:
          'List friendly (and optionally allied) structures with HP, footprint, build progress, and rally points.',
        inputSchema: {
          type: 'object',
          properties: {
            includeAllies: { type: 'boolean' },
          },
          additionalProperties: false,
        },
        annotations: { readOnlyHint: true },
      },
      (input: { includeAllies?: boolean }) => {
        const { sim, localTeam } = requireActiveSim();
        const snap = buildVisibleSnapshot(sim, localTeam);
        if (!snap) throw new Error('No active match simulation');
        const includeAllies = input.includeAllies !== false;
        const buildings = includeAllies ? snap.ownBuildings : snap.ownBuildings.filter((b) => b.isOwn);
        return {
          ok: true,
          localTeam,
          count: buildings.length,
          buildings,
        };
      }
    );

    // 5. get_visible_enemies
    const getVisibleEnemies = wrapEmptyReadOnlyTool(
      'get_visible_enemies',
      'List ONLY enemy units and structures currently revealed inside local Fog of War (zero-cheat).',
      () => {
        const { sim, localTeam } = requireActiveSim();
        const snap = buildVisibleSnapshot(sim, localTeam);
        if (!snap) throw new Error('No active match simulation');
        return {
          ok: true,
          localTeam,
          unitCount: snap.visibleEnemies.units.length,
          buildingCount: snap.visibleEnemies.buildings.length,
          units: snap.visibleEnemies.units,
          buildings: snap.visibleEnemies.buildings,
        };
      }
    );

    // 6. get_map_objectives
    const getMapObjectives = this._wrapTool(
      {
        name: 'get_map_objectives',
        description:
          'List Fog-of-War-safe Vitrix crystals, Singularity Cores (exposed/visible, with pickup/socket actionHint), explored Alloy Salvage Relays (capture early for passive Alloy/sec), scrap fields, caches, vaults, tech landmarks, explored places, and unexplored scoutFrontiers.',
        inputSchema: {
          type: 'object',
          properties: {
            maxCrystals: { type: 'integer', minimum: 1, maximum: 500 },
          },
          additionalProperties: false,
        },
        annotations: { readOnlyHint: true },
      },
      (input: { maxCrystals?: number }) => {
        const { sim, localTeam } = requireActiveSim();
        const snap = buildVisibleSnapshot(sim, localTeam, { maxCrystals: input.maxCrystals });
        if (!snap) throw new Error('No active match simulation');
        const graphPlaces = Array.isArray(sim.map?.worldGraph?.places) ? sim.map.worldGraph.places : [];
        const exploredPlaces = graphPlaces
          .filter((p) => p && isTileExplored(sim, p.tx, p.tz, localTeam))
          .slice(0, 24)
          .map(summarizeWorldGraphPlace);
        const scoutFrontiers = computeScoutFrontiers(sim, localTeam);
        const socketedVaults = groupSocketedVaults(snap.visibleRelics);
        return {
          ok: true,
          localTeam,
          crystals: snap.visibleCrystals,
          relics: snap.visibleRelics,
          ...(socketedVaults.length > 0 ? { socketedVaults } : {}),
          caches: snap.visibleCaches,
          vaults: snap.visibleVaults,
          ...snap.visibleObjectives,
          exploredPlaces,
          scoutFrontiers,
        };
      }
    );

    // 7. get_tech_and_build_options
    const getTechAndBuildOptions = this._wrapTool(
      {
        name: 'get_tech_and_build_options',
        description:
          'List buildable structures, trainable units, research upgrades, commander powers, and faction doctrines/directives. Pass kind, affordableOnly, availableOnly, id, or compact: true to keep results small.',
        inputSchema: {
          type: 'object',
          properties: {
            kind: {
              type: 'string',
              enum: ['all', 'buildings', 'units', 'research', 'powers'],
              description: 'Optional category filter (default: "all")',
            },
            affordableOnly: { type: 'boolean', description: 'Return only items currently affordable' },
            availableOnly: {
              type: 'boolean',
              description: 'Return only items with prerequisites met (canQueue/ready)',
            },
            id: { type: 'string', description: 'Optional specific item id to inspect' },
            compact: {
              type: 'boolean',
              description: 'Return compact one-line summaries (id, cost, alloyCost, prereqsMet, canQueue)',
            },
          },
          additionalProperties: false,
        },
        annotations: { readOnlyHint: true },
      },
      (input: {
        kind?: 'all' | 'buildings' | 'units' | 'research' | 'powers';
        affordableOnly?: boolean;
        availableOnly?: boolean;
        id?: string;
        compact?: boolean;
      }) => {
        const { sim, localTeam } = requireActiveSim();
        const ts = sim.teams?.[localTeam];
        if (!ts) throw new Error(`Invalid local team ${localTeam}`);
        const kind = input?.kind || 'all';
        const affordableOnly = Boolean(input?.affordableOnly);
        const availableOnly = Boolean(input?.availableOnly);
        const filterId = typeof input?.id === 'string' && input.id.trim() ? input.id.trim() : null;
        const compact = Boolean(input?.compact);
        const getCost = (base: number, itemKind: 'unit' | 'building' = 'building'): number =>
          typeof sim.getEffectiveCost === 'function' ? sim.getEffectiveCost(localTeam, base, itemKind) : base;
        const hasPrereqs = (reqs: string[]): boolean =>
          typeof sim.hasPrereqs === 'function' ? Boolean(sim.hasPrereqs(localTeam, reqs)) : true;

        const wantBuildings = kind === 'all' || kind === 'buildings';
        const wantUnits = kind === 'all' || kind === 'units';
        const wantResearch = kind === 'all' || kind === 'research';
        const wantPowers = kind === 'all' || kind === 'powers';

        const resolveShortfall = (cost: number, alloyCost: number) => {
          const shortCredits = Math.max(0, Math.ceil(cost - (ts.credits ?? 0)));
          const shortAlloy = Math.max(0, Math.ceil(alloyCost - (ts.alloy ?? 0)));
          return { shortCredits, shortAlloy };
        };
        const resolveUnavailableReason = (
          prereqsMet: boolean,
          shortCredits: number,
          shortAlloy: number,
          extra?: { completed?: boolean; popBlocked?: boolean }
        ): string | null => {
          if (extra?.completed) return 'completed';
          if (!prereqsMet) return 'missing_prereq';
          if (extra?.popBlocked) return 'pop_cap';
          if (shortCredits > 0 && shortAlloy > 0) return 'short_credits_and_alloy';
          if (shortAlloy > 0) return 'short_alloy';
          if (shortCredits > 0) return 'short_credits';
          return null;
        };
        const popUsage = typeof sim.getPopUsage === 'function' ? sim.getPopUsage(localTeam) : null;

        const evaluateBuildCosts = (
          def: { cost: number; alloyCost?: number; prereq: string[] },
          itemKind: 'unit' | 'building'
        ) => {
          const cost = getCost(def.cost, itemKind);
          const alloyCost = getCost(def.alloyCost || 0, itemKind);
          const prereqsMet = hasPrereqs(def.prereq);
          const missingPrereqs = prereqsMet ? [] : computeMissingPrereqs(sim, localTeam, def.prereq);
          const { shortCredits, shortAlloy } = resolveShortfall(cost, alloyCost);
          const affordable = shortCredits === 0 && shortAlloy === 0;
          return { cost, alloyCost, prereqsMet, missingPrereqs, shortCredits, shortAlloy, affordable };
        };
        const buildPrereqStatusFields = (
          prereq: string[] | undefined,
          evalInfo: ReturnType<typeof evaluateBuildCosts>,
          canQueue: boolean,
          unavailableReason: string | null
        ) => ({
          prereq: prereq || [],
          prereqsMet: evalInfo.prereqsMet,
          missingPrereqs: evalInfo.missingPrereqs,
          affordable: evalInfo.affordable,
          canQueue,
          unavailableReason,
          ...(evalInfo.shortCredits > 0 || evalInfo.shortAlloy > 0
            ? { shortfall: { credits: evalInfo.shortCredits, alloy: evalInfo.shortAlloy } }
            : {}),
        });
        const buildCompactEvalFields = (
          evalInfo: ReturnType<typeof evaluateBuildCosts>,
          canQueue: boolean,
          unavailableReason: string | null
        ) => ({
          cost: evalInfo.cost,
          alloyCost: evalInfo.alloyCost,
          prereqsMet: evalInfo.prereqsMet,
          affordable: evalInfo.affordable,
          canQueue,
          ...(unavailableReason ? { unavailableReason } : {}),
        });
        const matchesOptionFilters = (entry: { affordable: boolean; canQueue: boolean }) =>
          (!affordableOnly || entry.affordable) && (!availableOnly || entry.canQueue);

        const teamFaction = ts.faction;
        const wondersEnabled = (sim.mutators as { wonders?: boolean } | undefined)?.wonders !== false;
        const buildings = wantBuildings
          ? getFactionBuildingOrder(teamFaction)
              .map((id) => resolveBuildingDef(id, teamFaction))
              .filter(
                (def): def is NonNullable<typeof def> =>
                  Boolean(def) &&
                  Boolean(def!.buildable) &&
                  isAllowedForFaction(def, teamFaction) &&
                  (def!.id !== 'wonder' || wondersEnabled) &&
                  (!filterId || def!.id === filterId)
              )
              .map((def) => {
                const evalInfo = evaluateBuildCosts(def, 'building');
                const canQueue = evalInfo.prereqsMet && evalInfo.affordable;
                const unavailableReason = resolveUnavailableReason(
                  evalInfo.prereqsMet,
                  evalInfo.shortCredits,
                  evalInfo.shortAlloy
                );
                const desc = typeof def.desc === 'string' ? def.desc : '';
                return compact
                  ? {
                      id: def.id,
                      name: def.name,
                      uiCategory: (def as { uiCategory?: string }).uiCategory || null,
                      desc,
                      buildTime: def.buildTime,
                      ...buildCompactEvalFields(evalInfo, canQueue, unavailableReason),
                    }
                  : {
                      id: def.id,
                      name: def.name,
                      desc,
                      w: def.w,
                      h: def.h,
                      cost: evalInfo.cost,
                      alloyCost: evalInfo.alloyCost,
                      buildTime: def.buildTime,
                      power: def.power,
                      ...buildPrereqStatusFields(def.prereq, evalInfo, canQueue, unavailableReason),
                    };
              })
              .filter(matchesOptionFilters)
          : [];

        const resolveFactionDefs = <T extends NonNullable<Parameters<typeof isAllowedForFaction>[0]> & { id: string }>(
          order: readonly string[],
          resolver: (id: string, fac?: string) => T | undefined
        ): T[] =>
          order
            .map((id) => resolver(id, teamFaction))
            .filter(
              (def): def is T =>
                Boolean(def) && isAllowedForFaction(def, teamFaction) && (!filterId || def!.id === filterId)
            );

        const units = wantUnits
          ? resolveFactionDefs(getFactionUnitOrder(teamFaction), resolveUnitDef)
              .map((def) => {
                const offer = def.id === 'leviathan' ? commandCoreOffer(sim, localTeam) : null;
                const evalInfo = evaluateBuildCosts(
                  offer ? { ...def, cost: offer.cost, alloyCost: offer.alloyCost } : def,
                  'unit'
                );
                if (offer?.coreId === null) {
                  evalInfo.prereqsMet = false;
                  evalInfo.missingPrereqs.push('singularity_core');
                }
                const popCost = offer?.popCost ?? def.popCost ?? 1;
                const popBlocked = Boolean(
                  popCost > 0 &&
                  popUsage &&
                  popUsage.used + popUsage.queued + popCost > popUsage.cap &&
                  !sim.isMcvPopCapExempt?.(localTeam, def.id)
                );
                const canQueue =
                  typeof sim.canQueueProduction === 'function'
                    ? Boolean(sim.canQueueProduction(localTeam, def.category, def.id))
                    : evalInfo.prereqsMet && evalInfo.affordable && !popBlocked;
                const unavailableReason = resolveUnavailableReason(
                  evalInfo.prereqsMet,
                  evalInfo.shortCredits,
                  evalInfo.shortAlloy,
                  { popBlocked }
                );
                const role = resolveUnitRole(def.id, def);
                const desc = typeof def.desc === 'string' ? def.desc : '';
                return compact
                  ? {
                      id: def.id,
                      name: def.name,
                      role,
                      category: def.category,
                      popCost,
                      desc,
                      ...buildCompactEvalFields(evalInfo, canQueue, unavailableReason),
                    }
                  : {
                      id: def.id,
                      name: def.name,
                      desc,
                      role,
                      category: def.category,
                      cost: evalInfo.cost,
                      alloyCost: evalInfo.alloyCost,
                      buildTime: def.buildTime,
                      popCost,
                      ...buildPrereqStatusFields(
                        offer && offer.coreId !== 0 ? [...def.prereq, 'singularity_core'] : def.prereq,
                        evalInfo,
                        canQueue,
                        unavailableReason
                      ),
                    };
              })
              .filter(matchesOptionFilters)
          : [];

        const research = wantResearch
          ? resolveFactionDefs(getFactionResearchOrder(teamFaction), resolveResearchDef)
              .map((def) => {
                const prereqsMet = hasPrereqs(def.prereq);
                const missingPrereqs = prereqsMet ? [] : computeMissingPrereqs(sim, localTeam, def.prereq);
                const { shortCredits, shortAlloy } = resolveShortfall(def.cost, def.alloyCost || 0);
                const affordable = shortCredits === 0 && shortAlloy === 0;
                const completed = Boolean(ts.research?.has?.(def.id));
                const canQueue =
                  typeof sim.canQueueResearch === 'function' ? Boolean(sim.canQueueResearch(localTeam, def.id)) : false;
                const unavailableReason = resolveUnavailableReason(prereqsMet, shortCredits, shortAlloy, { completed });
                return compact
                  ? {
                      id: def.id,
                      name: def.name,
                      desc: typeof def.desc === 'string' ? def.desc : '',
                      cost: def.cost,
                      alloyCost: def.alloyCost || 0,
                      prereqsMet,
                      completed,
                      canQueue,
                      ...(unavailableReason ? { unavailableReason } : {}),
                    }
                  : {
                      id: def.id,
                      name: def.name,
                      desc: typeof def.desc === 'string' ? def.desc : '',
                      cost: def.cost,
                      alloyCost: def.alloyCost || 0,
                      prereq: def.prereq || [],
                      prereqsMet,
                      missingPrereqs,
                      affordable,
                      completed,
                      canQueue,
                      unavailableReason,
                      ...(!completed && (shortCredits > 0 || shortAlloy > 0)
                        ? { shortfall: { credits: shortCredits, alloy: shortAlloy } }
                        : {}),
                    };
              })
              .filter(
                (r) =>
                  (!affordableOnly || ((r as { affordable?: boolean }).affordable ?? true)) &&
                  (!availableOnly || r.canQueue)
              )
          : [];

        const powers = wantPowers
          ? Object.values(POWERS)
              .filter((p) => !filterId || p.id === filterId)
              .map((p) => {
                const prereqsMet = hasPrereqs(p.prereq);
                const missingPrereqs = prereqsMet ? [] : computeMissingPrereqs(sim, localTeam, p.prereq);
                const cooldownRemaining = round1(ts.powerCooldowns?.[p.id] || 0);
                const reqTypes = Array.isArray(p.prereq) ? p.prereq : [];
                const poweredPrereqOnline =
                  reqTypes.length === 0 ||
                  reqTypes.every((reqType) =>
                    (sim.buildings || []).some(
                      (b) =>
                        b &&
                        b.team === localTeam &&
                        b.hp > 0 &&
                        (b.buildProgress ?? 1) >= 1 &&
                        b.type === reqType &&
                        !b.poweredOff
                    )
                  );
                const ready =
                  prereqsMet &&
                  poweredPrereqOnline &&
                  cooldownRemaining <= 0 &&
                  (p.id !== 'catalyst_strike' || !ts.lowPower);
                return compact
                  ? {
                      id: p.id,
                      name: p.name,
                      desc: typeof p.desc === 'string' ? p.desc : '',
                      prereqsMet,
                      cooldownRemaining,
                      ready,
                    }
                  : {
                      id: p.id,
                      name: p.name,
                      desc: typeof p.desc === 'string' ? p.desc : '',
                      prereq: p.prereq || [],
                      prereqsMet,
                      missingPrereqs,
                      cooldownRemaining,
                      ready,
                    };
              })
              .filter((p) => !availableOnly || p.ready)
          : [];

        const docBonuses = sim.strategy?.getDoctrineBonuses?.(localTeam) ?? null;
        const dirBonuses = sim.strategy?.getDirectiveBonuses?.(localTeam) ?? null;
        const stratMap = sim.strategy as { doctrines?: Record<string, string> } | null | undefined;
        const activeDoctrineId =
          (docBonuses?.doctrineId as string | null | undefined) ??
          docBonuses?.id ??
          stratMap?.doctrines?.[localTeam] ??
          null;
        const activeDirectiveId = (dirBonuses?.activeId as string | null | undefined) ?? dirBonuses?.id ?? null;
        const availableDoctrines = Object.values(DOCTRINES)
          .filter((d) => d.faction === ts.faction)
          .map((d) => ({ id: d.id, branch: d.branch, name: d.name, desc: d.desc }));
        const availableDirectives = Object.values(DIRECTIVES).map((d) => ({
          id: d.id,
          name: d.name,
          desc: d.desc,
          requiredResearch: d.requiredResearch,
          unlocked: Boolean(ts.research?.has?.(d.requiredResearch)),
        }));

        const ownYard = (sim.buildings || [])
          .filter(
            (b) =>
              b && b.team === localTeam && b.hp > 0 && b.type === 'yard' && !b.packing && (b.buildProgress ?? 1) >= 1
          )
          .sort((a, b) => (b.yardTier || 1) - (a.yardTier || 1))[0];
        const curTier = Math.max(1, Math.min(4, Math.round(ownYard?.yardTier || 1)));
        const nextTierSpec = curTier < 4 ? YARD_TIERS[curTier + 1] : null;
        const yardUpgrading = Boolean(ownYard && (ownYard.upgradingTier || 0) > 0);
        // `sim.upgradeYard` charges raw `YARD_TIERS` credit/alloy costs (not discounted by faction costMult).
        const nextYardCost = nextTierSpec ? nextTierSpec.cost || 0 : 0;
        const nextYardAlloyCost = nextTierSpec ? nextTierSpec.alloyCost || 0 : 0;
        const yardUpgrade = ownYard
          ? {
              buildingId: ownYard.id,
              currentTier: curTier,
              nextTier: nextTierSpec ? curTier + 1 : null,
              nextTierName: nextTierSpec ? nextTierSpec.name : null,
              desc: nextTierSpec ? nextTierSpec.desc : YARD_TIERS[curTier]?.desc || '',
              cost: nextYardCost,
              alloyCost: nextYardAlloyCost,
              popCapAfter: yardCapacity(sim.buildings ?? [], localTeam, ownYard.id),
              hpBonusAfter: nextTierSpec ? nextTierSpec.hpBonus : (YARD_TIERS[curTier]?.hpBonus ?? 0),
              powerBonusAfter: nextTierSpec ? nextTierSpec.powerBonus : (YARD_TIERS[curTier]?.powerBonus ?? 0),
              upgrading: yardUpgrading,
              canUpgrade: Boolean(
                nextTierSpec &&
                !yardUpgrading &&
                (ts.credits ?? 0) >= nextYardCost &&
                (ts.alloy ?? 0) >= nextYardAlloyCost
              ),
            }
          : null;

        return {
          ok: true,
          localTeam,
          faction: ts.faction,
          ...(yardUpgrade ? { yardUpgrade } : {}),
          completedResearch: Array.from(ts.research || []),
          doctrines: {
            activeId: activeDoctrineId,
            branch: (docBonuses?.branch as string | null | undefined) ?? null,
            name: (docBonuses?.name as string | null | undefined) ?? null,
            options: availableDoctrines,
          },
          directives: {
            activeId: activeDirectiveId,
            activeTimer: round1(dirBonuses?.activeTimer ?? 0),
            cooldownTimer: round1(dirBonuses?.cooldownTimer ?? 0),
            unlocked: sim.strategy?.getUnlockedDirectives?.(localTeam) ?? [],
            options: availableDirectives,
          },
          ...(wantBuildings ? { buildings } : {}),
          ...(wantUnits ? { units } : {}),
          ...(wantResearch ? { research } : {}),
          ...(wantPowers ? { powers } : {}),
        };
      }
    );

    // 7b. get_sector_geography
    const getSectorGeography = this._wrapTool(
      {
        name: 'get_sector_geography',
        description:
          'Return explored map geography: districts, bridges, tunnels, edge portals, world-graph places, links and crossings, scene sites and hazards. Places of every kind (bases, districts, junctions, portals, scenes) appear only once explored, as on the minimap; link state is as last seen. Use include and maxItemsPerList to bound the output.',
        inputSchema: {
          type: 'object',
          properties: {
            include: {
              type: 'array',
              items: { type: 'string' },
              description: `Sections to return (default: all): ${GEOGRAPHY_SECTIONS.join(', ')}.`,
            },
            maxItemsPerList: {
              type: 'number',
              description: 'Cap per list (default 48, max 200); cut counts are reported in truncated.',
            },
          },
          additionalProperties: false,
        },
        annotations: { readOnlyHint: true },
      },
      (input?: { include?: string[]; maxItemsPerList?: number }) => {
        const { sim, localTeam } = requireActiveSim();
        const map = sim.map || {};
        const isWorldExplored = (wx: number, wz: number): boolean => isWorldPositionExplored(sim, wx, wz, localTeam);

        const toWorldCoord = (txOrX: unknown, rawX: unknown): number => {
          if (typeof rawX === 'number' && Number.isFinite(rawX)) return round1(rawX);
          if (typeof txOrX === 'number' && Number.isFinite(txOrX)) return round1((txOrX + 0.5) * TILE_SIZE);
          return 0;
        };

        const urbanDistricts = (Array.isArray(map.urbanDistricts) ? map.urbanDistricts : []).map((d, idx) => {
          const rec = d as unknown as Record<string, unknown>;
          const tx = Number(rec.cx ?? rec.tx ?? 0);
          const tz = Number(rec.cz ?? rec.tz ?? 0);
          const tw = Number(rec.w ?? rec.width ?? 0);
          const th = Number(rec.h ?? rec.height ?? 0);
          const x = toWorldCoord(tw > 0 ? tx + tw * 0.5 - 0.5 : tx, rec.x ?? rec.wx);
          const z = toWorldCoord(th > 0 ? tz + th * 0.5 - 0.5 : tz, rec.z ?? rec.wz);
          const rawRadius = Number(rec.radius ?? 0);
          const radius = rawRadius > 0 ? round1(rawRadius * TILE_SIZE) : round1(Math.max(tw, th) * TILE_SIZE * 0.5);
          return {
            id: (rec.id as string) ?? `district_${idx}`,
            name: (rec.name as string) ?? (rec.label as string) ?? `District ${idx + 1}`,
            archetype: (rec.archetype as string) ?? (rec.kind as string) ?? (rec.type as string) ?? 'commercial',
            x,
            z,
            radius,
            explored: isWorldExplored(x, z),
          };
        });

        const fog = getFogForTeam(sim, localTeam);
        const liveBridges = Array.isArray(sim.worldMechanics?.bridges) ? sim.worldMechanics.bridges : [];
        const mapBridges = Array.isArray(map.bridges) ? map.bridges : [];
        const bridgeList = liveBridges.length > 0 ? liveBridges : mapBridges;
        const bridges = bridgeList.map((br, idx) => {
          const b = br as Record<string, unknown>;
          const x = toWorldCoord(b.tx, b.x ?? b.wx);
          const z = toWorldCoord(b.tz, b.z ?? b.wz);
          const explored = isWorldExplored(x, z);
          const memBr = explored
            ? getRememberedBridge(
                sim,
                b as Parameters<typeof getRememberedBridge>[1],
                localTeam,
                !fog,
                fog ?? undefined
              )
            : null;
          return {
            id: b.id ?? `bridge_${idx}`,
            name:
              bridgeDisplayName(map.worldGraph, String(b.id ?? `bridge_${idx}`)) ?? b.name ?? b.label ?? 'Highway Span',
            state: memBr ? memBr.state : 'unknown',
            x,
            z,
            x1:
              typeof b.x1 === 'number'
                ? round1(b.x1)
                : typeof b.ax === 'number'
                  ? round1((b.ax + 0.5) * TILE_SIZE)
                  : undefined,
            z1:
              typeof b.z1 === 'number'
                ? round1(b.z1)
                : typeof b.az === 'number'
                  ? round1((b.az + 0.5) * TILE_SIZE)
                  : undefined,
            x2:
              typeof b.x2 === 'number'
                ? round1(b.x2)
                : typeof b.bx === 'number'
                  ? round1((b.bx + 0.5) * TILE_SIZE)
                  : undefined,
            z2:
              typeof b.z2 === 'number'
                ? round1(b.z2)
                : typeof b.bz === 'number'
                  ? round1((b.bz + 0.5) * TILE_SIZE)
                  : undefined,
            yaw: typeof b.yaw === 'number' && Number.isFinite(b.yaw) ? round1(b.yaw) : undefined,
            explored,
          };
        });

        const tunnels = (Array.isArray(map.tunnels) ? map.tunnels : []).map((tn, idx) => {
          const tRec = tn as unknown as Record<string, unknown>;
          const x = toWorldCoord(tRec.tx ?? tRec.cx, tRec.x ?? tRec.wx ?? tRec.x1);
          const z = toWorldCoord(tRec.tz ?? tRec.cz, tRec.z ?? tRec.wz ?? tRec.z1);
          return {
            id: tRec.id ?? `tunnel_${idx}`,
            name: tRec.name ?? tRec.label ?? 'Sub-Arterial Tunnel',
            kind: tRec.kind ?? tRec.type ?? 'tunnel',
            x,
            z,
            x1:
              typeof tRec.x1 === 'number'
                ? round1(tRec.x1)
                : typeof tRec.ax === 'number'
                  ? round1((tRec.ax + 0.5) * TILE_SIZE)
                  : undefined,
            z1:
              typeof tRec.z1 === 'number'
                ? round1(tRec.z1)
                : typeof tRec.az === 'number'
                  ? round1((tRec.az + 0.5) * TILE_SIZE)
                  : undefined,
            x2:
              typeof tRec.x2 === 'number'
                ? round1(tRec.x2)
                : typeof tRec.bx === 'number'
                  ? round1((tRec.bx + 0.5) * TILE_SIZE)
                  : undefined,
            z2:
              typeof tRec.z2 === 'number'
                ? round1(tRec.z2)
                : typeof tRec.bz === 'number'
                  ? round1((tRec.bz + 0.5) * TILE_SIZE)
                  : undefined,
            yaw: typeof tRec.yaw === 'number' && Number.isFinite(tRec.yaw) ? round1(tRec.yaw) : undefined,
            explored: isWorldExplored(x, z),
          };
        });

        const edgePortals = (Array.isArray(map.edgePortals) ? map.edgePortals : []).map((ep, idx) => {
          const x = toWorldCoord(ep.tx, ep.x ?? ep.wx);
          const z = toWorldCoord(ep.tz, ep.z ?? ep.wz);
          return {
            id: ep.id ?? `edge_portal_${idx}`,
            name: ep.name ?? ep.label ?? 'Sector Edge Blast Portal',
            edge: ep.edge ?? ep.side ?? null,
            x,
            z,
            explored: isWorldExplored(x, z),
          };
        });

        // Explored-only scenic sceneSites (unexplored sites are omitted completely to prevent FoW leaks)
        const allSites = Array.isArray(map.sceneSites) ? map.sceneSites : [];
        const sceneSites = allSites
          .filter((site) => site && !site.rule && !site.hazardKind && isTileExplored(sim, site.tx, site.tz, localTeam))
          .map((site) => ({
            id: site.id,
            kitId: site.kitId,
            name: site.name,
            zone: site.zone,
            state: site.state,
            tier: site.tier,
            access: site.access,
            tx: site.tx,
            tz: site.tz,
            x: round1(site.x),
            z: round1(site.z),
            explored: true,
          }));

        // Vignettes that mirror a scene site (scenic, rule or hazard kit) are not repeated here.
        const siteVignetteKeys = new Set(allSites.map((site) => `${site.kitId}|${site.name}`));
        const vignettes = (Array.isArray(map.vignettes) ? map.vignettes : [])
          .map((vg, idx) => {
            const vRec = vg as unknown as Record<string, unknown>;
            if (siteVignetteKeys.has(`${String(vRec.kind ?? '')}|${String(vRec.name ?? '')}`)) return null;
            const x = toWorldCoord(vRec.tx, vRec.x ?? vRec.cx ?? vRec.wx);
            const z = toWorldCoord(vRec.tz, vRec.z ?? vRec.cz ?? vRec.wz);
            const explored = isWorldExplored(x, z);
            if (!explored) return null;
            return {
              id: vRec.id ?? `vignette_${idx}`,
              name: vRec.name ?? vRec.label ?? vRec.kind ?? 'Sector Landmark',
              kind: vRec.kind ?? vRec.type ?? 'vignette',
              x,
              z,
              yaw: typeof vRec.yaw === 'number' && Number.isFinite(vRec.yaw) ? round1(vRec.yaw) : undefined,
              explored: true,
            };
          })
          .filter((item): item is NonNullable<typeof item> => item !== null);

        // WorldGraph places, links and crossings. A place of any kind is listed once explored, as on
        // the minimap; a link once both its places are; link state is the last-seen state.
        const graph = map.worldGraph;
        const graphPlaces = Array.isArray(graph?.places) ? graph.places : [];
        const graphLinks = Array.isArray(graph?.links) ? graph.links : [];
        const lastSeenStates = getLastSeenLinkStates(sim, localTeam);
        const listedPlaceById = new Map<number, Place>();
        const places: Array<{ name: string; kind: Place['kind']; tx: number; tz: number; x: number; z: number }> = [];
        for (const p of graphPlaces) {
          if (!isTileExplored(sim, p.tx, p.tz, localTeam)) continue;
          listedPlaceById.set(p.id, p);
          places.push(summarizeWorldGraphPlace(p));
        }

        const crossings: Array<{
          name: string;
          cls: Link['cls'];
          kind: Crossing['kind'];
          bridgeId: string | null;
          fromName: string;
          toName: string;
          a: [number, number];
          b: [number, number];
          tx: number;
          tz: number;
          x: number;
          z: number;
        }> = [];
        const links: Array<{
          cls: Link['cls'];
          fromName: string;
          toName: string;
          state: Link['state'];
          lengthTiles: number;
          crossingCount: number;
        }> = [];

        for (const link of graphLinks) {
          const fromPlace = listedPlaceById.get(link.from);
          const toPlace = listedPlaceById.get(link.to);
          if (!fromPlace || !toPlace) continue;
          let lenTiles = 0;
          for (let i = 1; i < link.path.length; i++) {
            lenTiles += Math.hypot(link.path[i][0] - link.path[i - 1][0], link.path[i][1] - link.path[i - 1][1]);
          }
          if (lenTiles <= 0) {
            lenTiles = Math.hypot(fromPlace.tx - toPlace.tx, fromPlace.tz - toPlace.tz);
          }
          const linkCrossings = Array.isArray(link.crossings) ? link.crossings : [];
          for (let ci = 0; ci < linkCrossings.length; ci++) {
            const c = linkCrossings[ci];
            const midTx = (c.a[0] + c.b[0]) * 0.5;
            const midTz = (c.a[1] + c.b[1]) * 0.5;
            if (!isTileExplored(sim, midTx, midTz, localTeam)) continue;
            crossings.push({
              name: graph ? crossingDisplayName(graph, link, ci) : c.kind,
              cls: link.cls,
              kind: c.kind,
              bridgeId: c.bridgeId ?? null,
              fromName: fromPlace.name,
              toName: toPlace.name,
              a: c.a,
              b: c.b,
              tx: round1(midTx),
              tz: round1(midTz),
              x: round1((midTx + 0.5) * TILE_SIZE),
              z: round1((midTz + 0.5) * TILE_SIZE),
            });
          }
          links.push({
            cls: link.cls,
            fromName: fromPlace.name,
            toName: toPlace.name,
            state: lastSeenStates.get(link.id) ?? 'intact',
            lengthTiles: round1(lenTiles),
            crossingCount: linkCrossings.length,
          });
        }

        const hz = (sim.hazards || {}) as Record<string, unknown>;
        const normalizeHazards = (
          arr: unknown,
          kind: string
        ): Array<{ id: unknown; kind: string; x: number; z: number; active: boolean; explored: boolean }> =>
          (Array.isArray(arr) ? arr : [])
            .map((item, idx) => {
              const rec = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
              const x = toWorldCoord(rec.tx, rec.x ?? rec.wx);
              const z = toWorldCoord(rec.tz, rec.z ?? rec.wz);
              const explored = isWorldExplored(x, z);
              if (!explored) return null;
              let isActive = rec.active !== false;
              if (kind === 'geo_vent') {
                isActive = !getRememberedGeoVent(
                  sim,
                  rec as Parameters<typeof getRememberedGeoVent>[1],
                  localTeam,
                  !fog,
                  fog ?? undefined
                ).suppressed;
              } else if (kind === 'cryo_leak') {
                isActive = !getRememberedCryoLeak(
                  sim,
                  rec as Parameters<typeof getRememberedCryoLeak>[1],
                  localTeam,
                  !fog,
                  fog ?? undefined
                ).sealed;
              } else if (kind === 'transformer') {
                isActive = !getRememberedTransformer(
                  sim,
                  rec as Parameters<typeof getRememberedTransformer>[1],
                  localTeam,
                  !fog,
                  fog ?? undefined
                ).destroyed;
              } else if (kind === 'choke') {
                const chState = getRememberedChoke(
                  sim,
                  rec as Parameters<typeof getRememberedChoke>[1],
                  localTeam,
                  !fog,
                  fog ?? undefined
                ).state;
                isActive = rec.active !== false && chState !== 'collapsed' && chState !== 'cleared';
              }
              return {
                id: rec.id ?? `${kind}_${idx}`,
                kind,
                x,
                z,
                active: isActive,
                explored: true,
              };
            })
            .filter((item): item is NonNullable<typeof item> => item !== null);

        const hazards = {
          activeDisaster: sim.disasters?.activeDisaster?.type ?? null,
          geoVents: normalizeHazards(hz.geoVents ?? map.geoVents, 'geo_vent'),
          stealthParks: normalizeHazards(hz.stealthParks ?? map.stealthParks, 'stealth_park'),
          cryoLeaks: normalizeHazards(hz.cryoLeaks ?? map.cryoLeaks, 'cryo_leak'),
          streetTransformers: normalizeHazards(
            hz.transformers ?? hz.streetTransformers ?? map.streetTransformers,
            'transformer'
          ),
          collapsibleChokes: normalizeHazards(
            sim.worldMechanics?.collapsibleChokes ?? hz.collapsibleChokes ?? map.collapsibleChokes,
            'choke'
          ),
        };

        // Bounded output: an optional section filter and a cap per list, with what was cut.
        const sectionNames = GEOGRAPHY_SECTIONS as readonly string[];
        const wanted = new Set<string>(
          Array.isArray(input?.include) && input.include.length > 0
            ? input.include.filter((name) => sectionNames.includes(name))
            : sectionNames
        );
        const cap = Math.max(1, Math.min(200, Math.floor(Number(input?.maxItemsPerList ?? 48)) || 48));
        const truncated: Record<string, number> = {};
        const limit = <T>(name: string, list: T[]): T[] | undefined => {
          if (!wanted.has(name)) return undefined;
          if (list.length > cap) truncated[name] = (truncated[name] ?? 0) + list.length - cap;
          return list.slice(0, cap);
        };
        const limitedHazards = wanted.has('hazards')
          ? {
              activeDisaster: hazards.activeDisaster,
              geoVents: limit('hazards', hazards.geoVents),
              stealthParks: limit('hazards', hazards.stealthParks),
              cryoLeaks: limit('hazards', hazards.cryoLeaks),
              streetTransformers: limit('hazards', hazards.streetTransformers),
              collapsibleChokes: limit('hazards', hazards.collapsibleChokes),
            }
          : undefined;

        return {
          ok: true,
          mapId: map.id || 'unknown',
          mapName: map.name || map.id || 'Unknown Sector',
          urbanDistricts: limit('urbanDistricts', urbanDistricts),
          bridges: limit('bridges', bridges),
          tunnels: limit('tunnels', tunnels),
          edgePortals: limit('edgePortals', edgePortals),
          places: limit('places', places),
          links: limit('links', links),
          crossings: limit('crossings', crossings),
          sceneSites: limit('sceneSites', sceneSites),
          vignettes: limit('vignettes', vignettes),
          hazards: limitedHazards,
          truncated,
        };
      }
    );

    interface ResolvedPlace {
      name: string;
      kind: Place['kind'];
      tx: number;
      tz: number;
      place: Place | null;
      site: SceneSite | null;
    }

    /**
     * Resolve a canonical name to an explored graph place or an explored scene site. Unknown and
     * unexplored names give the same error, so a call cannot probe for hidden places.
     */
    const resolvePlaceByName = (sim: WebMcpSimLike, localTeam: number, rawName: unknown): ResolvedPlace => {
      if (typeof rawName !== 'string' || !rawName.trim()) {
        throw new Error('Provide a non-empty canonical place name.');
      }
      const trimmed = rawName.trim();
      if (/^\d+$/.test(trimmed)) {
        throw new Error('Pass a canonical place name, not an internal numeric place ID.');
      }
      const graph = sim.map?.worldGraph;
      const lower = trimmed.toLowerCase();
      const sameName = (n: string): boolean => n === trimmed || n.trim().toLowerCase() === lower;
      const place = (Array.isArray(graph?.places) ? graph.places : []).find((p) => sameName(p.name));
      if (place && isTileExplored(sim, place.tx, place.tz, localTeam)) {
        const site =
          (Array.isArray(sim.map?.sceneSites) ? sim.map.sceneSites : []).find((s) => s.placeId === place.id) || null;
        return { name: place.name, kind: place.kind, tx: place.tx, tz: place.tz, place, site };
      }
      const site = (Array.isArray(sim.map?.sceneSites) ? sim.map.sceneSites : []).find((s) => s && sameName(s.name));
      if (site && isTileExplored(sim, site.tx, site.tz, localTeam)) {
        const linked = site.placeId != null && graph ? graph.places.find((p) => p.id === site.placeId) || null : null;
        return { name: site.name, kind: linked?.kind ?? 'scene', tx: site.tx, tz: site.tz, place: linked, site };
      }
      throw new Error(`Unknown or unexplored place "${trimmed}".`);
    };

    const computeLinkLengthTiles = (link: Link, graph: WorldGraph): number => {
      if (Array.isArray(link.path) && link.path.length >= 2) {
        let len = 0;
        for (let i = 1; i < link.path.length; i++) {
          len += Math.hypot(link.path[i][0] - link.path[i - 1][0], link.path[i][1] - link.path[i - 1][1]);
        }
        return len;
      }
      const a = graph.places.find((p) => p.id === link.from);
      const b = graph.places.find((p) => p.id === link.to);
      return a && b ? Math.hypot(a.tx - b.tx, a.tz - b.tz) : 0;
    };

    // 7c. find_route
    const findRoute = this._wrapTool(
      {
        name: 'find_route',
        description:
          'Find the shortest road route between two explored places, by canonical name: the links with their crossings and types, and the total length. Routes use explored places only, and each link state is as last seen (a bridge destroyed out of sight still counts as intact).',
        inputSchema: {
          type: 'object',
          properties: {
            from: { type: 'string', description: 'Canonical origin place name (not an internal ID).' },
            to: { type: 'string', description: 'Canonical destination place name (not an internal ID).' },
            allowSevered: {
              type: 'boolean',
              description: 'Allow routing over links last seen severed, such as destroyed bridges.',
            },
          },
          required: ['from', 'to'],
          additionalProperties: false,
        },
        annotations: { readOnlyHint: true },
      },
      (input: { from: string; to: string; allowSevered?: boolean }) => {
        const { sim, localTeam } = requireActiveSim();
        const from = resolvePlaceByName(sim, localTeam, input.from);
        const to = resolvePlaceByName(sim, localTeam, input.to);
        const graph = sim.map?.worldGraph;
        if (!graph || !from.place || !to.place) {
          return { ok: false, error: `No road route found between "${from.name}" and "${to.name}".` };
        }
        const fromPlace = from.place;
        const toPlace = to.place;
        const allowSevered = Boolean(input.allowSevered);

        if (fromPlace.id === toPlace.id) {
          return {
            ok: true,
            from: fromPlace.name,
            to: toPlace.name,
            linkChain: [],
            crossings: [],
            totalPathLengthTiles: 0,
            totalPathLengthWorld: 0,
          };
        }

        const lastSeenStates = getLastSeenLinkStates(sim, localTeam);
        const placeById = new Map<number, Place>(graph.places.map((p) => [p.id, p]));
        const adj = new Map<number, Array<{ nextId: number; link: Link; dist: number }>>();
        for (const link of graph.links || []) {
          if (!ROAD_LINK_CLASSES.has(link.cls)) continue;
          if (!allowSevered && lastSeenStates.get(link.id) !== 'intact') continue;
          const a = placeById.get(link.from);
          const b = placeById.get(link.to);
          if (!a || !b) continue;
          if (!isTileExplored(sim, a.tx, a.tz, localTeam) || !isTileExplored(sim, b.tx, b.tz, localTeam)) continue;
          const dist = Math.max(1, computeLinkLengthTiles(link, graph));
          if (!adj.has(link.from)) adj.set(link.from, []);
          if (!adj.has(link.to)) adj.set(link.to, []);
          adj.get(link.from)!.push({ nextId: link.to, link, dist });
          adj.get(link.to)!.push({ nextId: link.from, link, dist });
        }

        const distMap = new Map<number, number>([[fromPlace.id, 0]]);
        const prevMap = new Map<number, { prevId: number; link: Link; segLen: number }>();
        const visited = new Set<number>();
        const queue: Array<{ id: number; d: number }> = [{ id: fromPlace.id, d: 0 }];

        while (queue.length > 0) {
          queue.sort((a, b) => a.d - b.d);
          const cur = queue.shift()!;
          if (visited.has(cur.id)) continue;
          visited.add(cur.id);
          if (cur.id === toPlace.id) break;
          for (const edge of adj.get(cur.id) || []) {
            if (visited.has(edge.nextId)) continue;
            const alt = cur.d + edge.dist;
            if (alt < (distMap.get(edge.nextId) ?? Infinity)) {
              distMap.set(edge.nextId, alt);
              prevMap.set(edge.nextId, { prevId: cur.id, link: edge.link, segLen: edge.dist });
              queue.push({ id: edge.nextId, d: alt });
            }
          }
        }

        if (!prevMap.has(toPlace.id)) {
          return {
            ok: false,
            error: `No road route found between "${fromPlace.name}" and "${toPlace.name}".`,
          };
        }

        const steps: Array<{ fromPlace: Place; toPlace: Place; link: Link; segLen: number }> = [];
        let cursor = toPlace.id;
        while (cursor !== fromPlace.id) {
          const step = prevMap.get(cursor)!;
          steps.push({
            fromPlace: placeById.get(step.prevId)!,
            toPlace: placeById.get(cursor)!,
            link: step.link,
            segLen: step.segLen,
          });
          cursor = step.prevId;
        }
        steps.reverse();

        const crossings: Array<{
          name: string;
          kind: Crossing['kind'];
          bridgeId: string | null;
          from: string;
          to: string;
          tx: number;
          tz: number;
          x: number;
          z: number;
        }> = [];
        let totalTiles = 0;
        const linkChain = steps.map((s) => {
          totalTiles += s.segLen;
          // Same rule as get_sector_geography: a crossing is listed once its midpoint is explored.
          const seenCrossings = (s.link.crossings || []).filter((c) =>
            isTileExplored(sim, (c.a[0] + c.b[0]) * 0.5, (c.a[1] + c.b[1]) * 0.5, localTeam)
          );
          const stepCrossings = seenCrossings.map((c) => {
            const midTx = (c.a[0] + c.b[0]) * 0.5;
            const midTz = (c.a[1] + c.b[1]) * 0.5;
            const item = {
              name: crossingDisplayName(graph, s.link, s.link.crossings.indexOf(c)),
              kind: c.kind,
              bridgeId: c.bridgeId ?? null,
              from: s.fromPlace.name,
              to: s.toPlace.name,
              tx: round1(midTx),
              tz: round1(midTz),
              x: round1((midTx + 0.5) * TILE_SIZE),
              z: round1((midTz + 0.5) * TILE_SIZE),
            };
            crossings.push(item);
            return item;
          });
          return {
            cls: s.link.cls,
            state: lastSeenStates.get(s.link.id) ?? 'intact',
            from: s.fromPlace.name,
            to: s.toPlace.name,
            lengthTiles: round1(s.segLen),
            lengthWorld: round1(s.segLen * TILE_SIZE),
            crossings: stepCrossings,
          };
        });

        return {
          ok: true,
          from: fromPlace.name,
          to: toPlace.name,
          linkChain,
          crossings,
          totalPathLengthTiles: round1(totalTiles),
          totalPathLengthWorld: round1(totalTiles * TILE_SIZE),
        };
      }
    );

    // 7d. describe_place
    const describePlace = this._wrapTool(
      {
        name: 'describe_place',
        description:
          'Describe an explored place or scene site by canonical name: zone, scene kit, lore line, connected places, and nearby resources and secrets. Live values (amounts, owners, vault hit points) come only from what is visible now.',
        inputSchema: {
          type: 'object',
          properties: {
            name: { type: 'string', description: 'Canonical place or scene site name (not an internal ID).' },
          },
          required: ['name'],
          additionalProperties: false,
        },
        annotations: { readOnlyHint: true },
      },
      (input: { name: string }) => {
        const { sim, localTeam } = requireActiveSim();
        const resolved = resolvePlaceByName(sim, localTeam, input.name);
        const map = sim.map || {};
        const graph = map.worldGraph;
        const px = (resolved.tx + 0.5) * TILE_SIZE;
        const pz = (resolved.tz + 0.5) * TILE_SIZE;
        const radiusTiles = 18;
        const radiusWorld = radiusTiles * TILE_SIZE;
        const distWorld = (wx: number, wz: number): number => Math.hypot(wx - px, wz - pz);
        const visibleAt = (wx: number, wz: number): boolean => isWorldPositionVisible(sim, wx, wz, localTeam);
        const site = resolved.site;

        let zone: string = site?.zone || 'open_flats';
        if (!site && map.landUseZones && map.landUseZones.grid && map.landUseZones.size > 0) {
          const gx = Math.max(0, Math.min(map.landUseZones.size - 1, Math.round(resolved.tx)));
          const gz = Math.max(0, Math.min(map.landUseZones.size - 1, Math.round(resolved.tz)));
          const zIdx = map.landUseZones.grid[gz * map.landUseZones.size + gx];
          if (zIdx !== undefined && zIdx < map.landUseZones.zoneByIndex.length) {
            zone = map.landUseZones.zoneByIndex[zIdx];
          }
        }

        const kit = site ? getSceneKitById(site.kitId) : undefined;
        const authoredInfo = site ? getSceneKitLore(site.kitId, site.state, zone) : null;
        const aiOverride = site
          ? (map.aiSiteLore?.[site.id] ?? map.aiSiteLore?.[site.name] ?? map.aiSiteLore?.[resolved.name])
          : map.aiSiteLore?.[resolved.name];
        const lore =
          (typeof aiOverride === 'string' && aiOverride.trim() ? aiOverride.trim() : null) ||
          authoredInfo?.lore ||
          `${resolved.kind.toUpperCase()} sector ${resolved.name} in ${zone.replace(/_/g, ' ')}.`;

        // Nearby resources: amounts are live, so only tiles and fields in view now are counted.
        let crystalTiles = 0;
        let crystalTotal = 0;
        const cSim = sim.crystalSim;
        const mapSize = map.size || map.width || MAP_SIZE;
        if (cSim?.amount && mapSize > 0) {
          const minTx = Math.max(0, Math.floor(resolved.tx - radiusTiles));
          const maxTx = Math.min(mapSize - 1, Math.ceil(resolved.tx + radiusTiles));
          const minTz = Math.max(0, Math.floor(resolved.tz - radiusTiles));
          const maxTz = Math.min(mapSize - 1, Math.ceil(resolved.tz + radiusTiles));
          for (let tz = minTz; tz <= maxTz; tz++) {
            for (let tx = minTx; tx <= maxTx; tx++) {
              if (Math.hypot(tx - resolved.tx, tz - resolved.tz) > radiusTiles) continue;
              const idx = tz * mapSize + tx;
              const amt = Number(cSim.amount[idx] ?? 0);
              if (amt <= 0) continue;
              if (!isTileVisible(sim, tx, tz, localTeam)) continue;
              crystalTiles++;
              crystalTotal += amt;
            }
          }
        }

        const scrapFields = (sim.scrapFields || [])
          .filter((sf) => sf && (sf.amount ?? 0) > 0 && distWorld(sf.x, sf.z) <= radiusWorld && visibleAt(sf.x, sf.z))
          .map((sf) => ({
            id: sf.id,
            x: round1(sf.x),
            z: round1(sf.z),
            amount: Math.round(sf.amount ?? 0),
          }));

        const salvageNodes = (sim.salvageNodes || [])
          .filter(
            (sn) =>
              sn &&
              distWorld(sn.x, sn.z) <= radiusWorld &&
              (isAllyOrOwn(sim, localTeam, sn.owner) || visibleAt(sn.x, sn.z))
          )
          .map((sn) => ({
            id: sn.id,
            x: round1(sn.x),
            z: round1(sn.z),
            owner: sn.owner ?? -1,
          }));

        // Nearby secrets: caches, vaults and relics change hands or open, so only visible ones are listed.
        const cacheList = sim.caches?.caches || [];
        const nearbyCaches = cacheList
          .filter((c) => {
            if (!c || c.collected || c.isDecoy) return false;
            const cx = Number(c.x ?? 0);
            const cz = Number(c.z ?? 0);
            return distWorld(cx, cz) <= radiusWorld && visibleAt(cx, cz);
          })
          .map((c) => {
            const cx = Number(c.x ?? 0);
            const cz = Number(c.z ?? 0);
            return { id: c.id, kind: c.kind ?? 'cache', x: round1(cx), z: round1(cz) };
          });

        const vaultList = sim.caches?.vaults || [];
        const nearbyVaults = vaultList
          .filter((v) => {
            if (!v || v.opened) return false;
            const vx = Number(v.x ?? 0);
            const vz = Number(v.z ?? 0);
            return distWorld(vx, vz) <= radiusWorld && visibleAt(vx, vz);
          })
          .map((v) => {
            const vx = Number(v.x ?? 0);
            const vz = Number(v.z ?? 0);
            return { id: v.id, x: round1(vx), z: round1(vz), hp: Math.round(Number(v.hp ?? 0)) };
          });

        const relicList = sim.relics?.relics || [];
        const nearbyRelics = relicList
          .filter(
            (r) =>
              r &&
              distWorld(r.x, r.z) <= radiusWorld &&
              (isAllyOrOwn(sim, localTeam, typeof r.ownerTeam === 'number' ? r.ownerTeam : null) || visibleAt(r.x, r.z))
          )
          .map((r) => ({
            id: r.id,
            x: round1(r.x),
            z: round1(r.z),
            ownerTeam: typeof r.ownerTeam === 'number' ? r.ownerTeam : null,
          }));

        const nearbySites = (Array.isArray(map.sceneSites) ? map.sceneSites : [])
          .filter(
            (s) =>
              s && s.id !== site?.id && distWorld(s.x, s.z) <= radiusWorld && isTileExplored(sim, s.tx, s.tz, localTeam)
          )
          .map((s) => ({
            name: s.name,
            kitId: s.kitId,
            hazardKind: s.hazardKind ?? null,
            ruleHost: s.rule?.host ?? null,
            x: round1(s.x),
            z: round1(s.z),
          }));

        const connectedPlaces: string[] = [];
        if (graph && resolved.place) {
          const placeById = new Map<number, Place>(graph.places.map((p) => [p.id, p]));
          for (const link of graph.links || []) {
            const otherId =
              link.from === resolved.place.id ? link.to : link.to === resolved.place.id ? link.from : null;
            if (otherId == null) continue;
            const other = placeById.get(otherId);
            if (!other || !isTileExplored(sim, other.tx, other.tz, localTeam)) continue;
            if (!connectedPlaces.includes(other.name)) connectedPlaces.push(other.name);
          }
        }

        return {
          ok: true,
          name: resolved.name,
          kind: resolved.kind,
          zone,
          tx: resolved.tx,
          tz: resolved.tz,
          x: round1(px),
          z: round1(pz),
          explored: true,
          sceneKit: site
            ? {
                id: site.kitId,
                name: kit?.name ?? site.kitId,
                state: site.state,
                tier: site.tier,
                blocking: site.blocking,
                access: site.access,
                hazardKind: site.hazardKind ?? null,
                ruleHost: site.rule?.host ?? null,
              }
            : null,
          lore,
          howToUse: authoredInfo?.howToUse ?? null,
          connectedPlaces,
          nearbyResources: {
            crystalTiles,
            crystalTotal: Math.round(crystalTotal),
            scrapFields,
            salvageNodes,
          },
          nearbySecrets: {
            caches: nearbyCaches,
            vaults: nearbyVaults,
            relics: nearbyRelics,
            sites: nearbySites,
          },
        };
      }
    );

    // 8. train_unit
    const trainUnit = this._wrapTool(
      {
        name: 'train_unit',
        description:
          'Queue unit production on local production structures via dispatchCommand("trainUnit"). Returns both aggregate counts and a per-unit results list.',
        inputSchema: {
          type: 'object',
          properties: {
            type: {
              type: 'string',
              description: 'Unit type id (e.g. droid, rocket, harvester, salvager, tank, gunship)',
            },
            count: { type: 'integer', minimum: 1, maximum: 10 },
            requestId: {
              type: 'string',
              description: 'Optional idempotency key prefix that survives retries/reconnects',
            },
          },
          required: ['type'],
          additionalProperties: false,
        },
        annotations: { readOnlyHint: false },
      },
      async (input: { type: string; count?: number; requestId?: string }) => {
        const activeSim = this._getSim();
        const activeTeam = this._getLocalTeam();
        const teamFaction = activeSim?.teams?.[activeTeam]?.faction;
        const def = resolveUnitDef(input.type, teamFaction) ?? UNITS[input.type];
        if (!def) {
          return { ok: false, error: `Unknown unit type "${input.type}"` };
        }
        if (teamFaction && !isAllowedForFaction(def, teamFaction)) {
          return { ok: false, error: `Unit "${input.type}" is not available to faction "${teamFaction}"` };
        }
        // One command per unit. Pre-checks and sends run back to back; the answers are awaited together,
        // so a host that never answers costs one ack timeout, not one per unit.
        const count = input.count ?? 1;
        const pending: Array<RunCommandResult | Promise<RunCommandResult>> = [];
        let stopped: RunCommandResult | null = null;
        for (let i = 0; i < count; i++) {
          const reqId = input.requestId ? (count === 1 ? input.requestId : `${input.requestId}:${i}`) : undefined;
          const res = this._beginCommand(
            'trainUnit',
            { type: def.id, category: def.category },
            `Train ${def.name}`,
            reqId ? { requestId: reqId } : undefined
          );
          if (!(res instanceof Promise) && !res.ok) {
            stopped = res;
            break;
          }
          pending.push(res);
        }
        const results = await Promise.all(pending);
        const tally = { applied: 0, held: 0, sent: 0, rejected: 0 };
        let firstRejected: RunCommandResult | null = null;
        let remote = false;
        const commandIds: number[] = [];
        const perUnit: Array<{ index: number; status: string; commandId?: number; reason?: string }> = [];
        for (let i = 0; i < results.length; i++) {
          const r = results[i];
          if (r.ok) {
            const status = commandOutcome(r).status;
            if (status === 'applied' || status === 'held' || status === 'sent') tally[status]++;
            remote = remote || Boolean(r.remote);
            perUnit.push({ index: i, status, ...(r.commandId !== undefined ? { commandId: r.commandId } : {}) });
          } else {
            tally.rejected++;
            firstRejected = firstRejected || r;
            perUnit.push({
              index: i,
              status: r.status || 'rejected',
              ...(r.commandId !== undefined ? { commandId: r.commandId } : {}),
              ...(r.reason ? { reason: r.reason } : {}),
            });
          }
          if (r.commandId !== undefined) commandIds.push(r.commandId);
        }
        if (stopped) {
          perUnit.push({
            index: results.length,
            status: 'rejected',
            ...(stopped.reason ? { reason: stopped.reason } : {}),
          });
        }
        const queued = tally.applied + tally.held + tally.sent;
        if (queued === 0) {
          return firstRejected || stopped || { ok: false, error: `Unable to train "${def.id}"` };
        }
        return {
          ok: true,
          remote,
          // applied: in the queue; held: queued for the intro start; sent: no answer from the host yet
          // partial: some were refused (see stoppedReason); mixed: accepted ones differ in status
          status:
            tally.rejected > 0 || stopped
              ? 'partial'
              : tally.applied === queued
                ? 'applied'
                : tally.held === queued
                  ? 'held'
                  : tally.sent === queued
                    ? 'sent'
                    : 'mixed',
          type: def.id,
          requested: count,
          queued,
          ...tally,
          results: perUnit,
          ...(commandIds.length ? { commandIds } : {}),
          ...(stopped || firstRejected
            ? {
                stoppedReason: (stopped || firstRejected)?.reason ?? null,
                stoppedError: (stopped || firstRejected)?.error,
              }
            : {}),
        };
      }
    );

    // 9. place_building
    const placeBuilding = this._wrapTool(
      {
        name: 'place_building',
        description:
          'Place a structure at integer tile (tx, tz) or auto-place near base (autoPlaceNearBase: true, with optional near anchor and maxRadius). Client-side footprint reservation prevents chained auto-place calls from colliding on the same tile before host snapshots return. When an explicit (tx, tz) is blocked, nearby valid suggestedTiles are returned.',
        inputSchema: {
          type: 'object',
          properties: {
            type: {
              type: 'string',
              description: 'Building type id (e.g. power, refinery, droidbay, factory, turret, radar, tech)',
            },
            tx: { type: 'integer' },
            tz: { type: 'integer' },
            autoPlaceNearBase: { type: 'boolean' },
            near: {
              type: 'object',
              description: 'Optional anchor { x, z } or { tx, tz } for auto-placement',
            },
            maxRadius: {
              type: 'integer',
              minimum: 1,
              maximum: 32,
              description: 'Optional max search radius in tiles around near/base (1-32, default 24)',
            },
            zone: {
              type: 'string',
              enum: [...PLACEMENT_ZONES],
              description:
                'Optional base layout zone hint ("auto" uses role-aware spacing; "frontline", "backline", "perimeter", "resource", "expansion")',
            },
            requestId: { type: 'string', description: 'Optional idempotency key that survives retries/reconnects' },
          },
          required: ['type'],
          additionalProperties: false,
        },
        annotations: { readOnlyHint: false },
      },
      async (input: {
        type: string;
        tx?: number;
        tz?: number;
        autoPlaceNearBase?: boolean;
        near?: { x?: number; z?: number; tx?: number; tz?: number };
        maxRadius?: number;
        zone?: PlacementZone;
        requestId?: string;
      }) => {
        const checked = resolveActiveBuildable(input.type);
        if (!checked.ok) return checked.error;
        const def = checked.def;
        const { sim, localTeam } = requireActiveSim();

        // Check if missing prereqs are currently under construction so agents know to wait rather than rebuild.
        const constructingPrereqs = (def.prereq || [])
          .map((req) =>
            (sim.buildings || []).find(
              (b) => b && b.team === localTeam && b.hp > 0 && b.type === req && (b.buildProgress ?? 1.0) < 1.0
            )
          )
          .filter((b): b is BuildingState => Boolean(b))
          .map((b) => {
            const pDef = resolveBuildingDef(b.type, sim.teams?.[localTeam]?.faction) ?? BUILDINGS[b.type];
            const prog = clamp(Number(b.buildProgress ?? 0), 0, 1);
            return {
              type: b.type,
              id: b.id,
              buildProgress: round1(prog),
              remainingSec: pDef?.buildTime ? round1(pDef.buildTime * (1 - prog)) : 0,
            };
          });

        const reserved = this._prunePendingPlacements(sim, localTeam);
        let tx = input.tx;
        let tz = input.tz;
        if (typeof tx !== 'number' || !Number.isInteger(tx) || typeof tz !== 'number' || !Number.isInteger(tz)) {
          if (input.autoPlaceNearBase === false) {
            return { ok: false, error: 'Missing tile coordinates (tx, tz) or autoPlaceNearBase: true' };
          }
          const spot = findValidBuildingPlacement(sim, localTeam, def.id, buildPlacementSearchOptions(input, reserved));
          if (!spot) {
            return { ok: false, error: `No valid placement tile found near base for "${def.id}"` };
          }
          tx = spot.tx;
          tz = spot.tz;
        } else if (typeof sim.getPlacementFailureReason === 'function') {
          const reason = sim.getPlacementFailureReason(localTeam, def.id, tx, tz);
          if (reason) {
            const suggestedTiles = findValidBuildingPlacements(sim, localTeam, def.id, {
              near: { tx, tz },
              reserved,
              maxRadius: 8,
              maxResults: 3,
            });
            return {
              ok: false,
              reason,
              error: `Cannot place "${def.id}" at (${tx}, ${tz}): ${reason}`,
              ...(suggestedTiles.length > 0 ? { suggestedTiles } : {}),
            };
          }
        }

        const reservation = this._reservePendingPlacement(sim, def.id, tx, tz);
        const res = await this._runCommand(
          'placeBuilding',
          { type: def.id, tx, tz },
          `Place ${def.name} (${tx},${tz})`,
          input.requestId ? { requestId: input.requestId } : undefined
        );
        if (!res.ok) {
          this._releasePendingPlacement(reservation);
          if (res.reason === 'MISSING_PREREQ' && constructingPrereqs.length > 0) {
            return {
              ...res,
              constructingPrereqs,
              waitHint: `Prerequisite under construction (${constructingPrereqs.map((p) => `${p.type} ${Math.round(p.buildProgress * 100)}%, ~${p.remainingSec}s left`).join('; ')}); wait for completion instead of rebuilding.`,
            };
          }
          return res;
        }
        return {
          ok: true,
          ...commandOutcome(res),
          type: def.id,
          tx,
          tz,
          x: round1((tx + def.w * 0.5) * TILE_SIZE),
          z: round1((tz + def.h * 0.5) * TILE_SIZE),
          buildTimeSec: def.buildTime,
        };
      }
    );

    // 10. issue_unit_order
    const issueUnitOrder = this._wrapTool(
      {
        name: 'issue_unit_order',
        description:
          'Issue tactical orders (move, attackMove, patrol, stop, attackTarget, harvest, salvage, capture, pickupRelic, dropRelic, decommissionLeviathan, garrison, ungarrison, setStance) to owned units. move/attackMove/patrol accept EITHER world (x, z) OR tile (tx, tz). harvest auto-targets the nearest visible crystal field if coords are omitted. unitIds accepts an integer array or "army" | "combat" | "idle" | "scouts" | "group:<name>".',
        inputSchema: {
          type: 'object',
          properties: {
            unitIds: {
              type: ['array', 'string'],
              items: { type: 'integer' },
              description:
                'Owned unit IDs array, or "army" (includes repair rigs and fleet command), "combat" (excludes both), "idle", "scouts", or "group:<name>"',
            },
            order: {
              type: 'string',
              enum: [
                'move',
                'attackMove',
                'patrol',
                'stop',
                'attackTarget',
                'harvest',
                'salvage',
                'capture',
                'pickupRelic',
                'dropRelic',
                'decommissionLeviathan',
                'garrison',
                'ungarrison',
                'setStance',
              ],
            },
            x: {
              type: 'number',
              description: 'World X coordinate (move, attackMove, patrol, harvest, salvage, capture)',
            },
            z: {
              type: 'number',
              description: 'World Z coordinate (move, attackMove, patrol, harvest, salvage, capture)',
            },
            tx: { type: 'integer', description: 'Tile X coordinate (move, attackMove, patrol, harvest, salvage)' },
            tz: { type: 'integer', description: 'Tile Z coordinate (move, attackMove, patrol, harvest, salvage)' },
            targetId: {
              type: ['integer', 'string'],
              description:
                'Entity id (attackTarget: unit/building id, "bridge:<id>", "choke:<id>", "garrison:<id>", "neutral:<id>" for Data Vaults, or "maglev:train"; salvage returnCargo building), landmark id (capture), relic id (pickupRelic), or garrison id (garrison/ungarrison)',
            },
            landmarkId: {
              type: ['string', 'integer'],
              description: 'Tech Landmark id exactly as get_map_objectives returns it (e.g. "substation_0")',
            },
            relicId: {
              type: 'integer',
              description: 'Singularity Core id (for pickupRelic)',
            },
            strongpointId: {
              type: ['integer', 'string'],
              description: 'Garrison strongpoint id (for garrison / ungarrison)',
            },
            scrapFieldId: { type: 'integer' },
            returnCargo: { type: 'boolean' },
            stance: { type: 'string', enum: ['aggressive', 'guard', 'hold'] },
            queue: { type: 'boolean' },
            requestId: { type: 'string', description: 'Optional idempotency key that survives retries/reconnects' },
          },
          required: ['unitIds', 'order'],
          additionalProperties: false,
        },
        annotations: { readOnlyHint: false },
      },
      async (input: {
        unitIds: number[] | string;
        order: string;
        x?: number;
        z?: number;
        tx?: number;
        tz?: number;
        targetId?: number | string;
        landmarkId?: number | string;
        relicId?: number;
        strongpointId?: number | string;
        scrapFieldId?: number;
        returnCargo?: boolean;
        stance?: string;
        queue?: boolean;
        requestId?: string;
      }) => {
        const { sim, localTeam } = requireActiveSim();
        let matchedOwnUnits: UnitState[];
        if (typeof input.unitIds === 'string') {
          const sel = input.unitIds.trim().toLowerCase();
          const allOwn = (sim.units || []).filter((u) => u && u.hp > 0 && u.team === localTeam);
          if (sel === 'army' || sel === 'combat') {
            matchedOwnUnits = allOwn.filter(
              (u) =>
                u.type !== 'harvester' &&
                u.type !== 'salvager' &&
                u.type !== 'mcv' &&
                (sel === 'army' || !isSupportVehicle(u.type))
            );
          } else if (sel === 'idle') {
            matchedOwnUnits = allOwn.filter(
              (u) =>
                u.type !== 'harvester' &&
                u.type !== 'salvager' &&
                u.type !== 'mcv' &&
                String(u.state || 'IDLE').toUpperCase() === 'IDLE'
            );
          } else if (sel === 'scouts') {
            matchedOwnUnits = allOwn.filter((u) => u.type === 'scout' || u.type === 'skimmer' || u.type === 'droid');
          } else if (sel.startsWith('group:')) {
            const groupName = sel.slice('group:'.length).trim();
            const groups = this._getUnitGroupsMap(sim);
            const set = groupName ? groups.get(groupName) : undefined;
            if (!set || set.size === 0) {
              return {
                ok: false,
                reason: 'GROUP_EMPTY',
                error: `Unit group "${groupName}" does not exist or has no living units`,
              };
            }
            const kept = this._pruneGroupIds(sim, localTeam, set);
            const keptSet = new Set(kept);
            matchedOwnUnits = allOwn.filter((u) => keptSet.has(u.id));
          } else {
            return {
              ok: false,
              error: `Unknown unitIds selector "${input.unitIds}". Pass an array of integer unit IDs or "army" | "combat" | "idle" | "scouts" | "group:<name>".`,
            };
          }
        } else {
          const idList = input.unitIds;
          if (!idList.length) {
            return { ok: false, error: 'unitIds must contain at least one unit ID' };
          }
          matchedOwnUnits = (sim.units || []).filter(
            (u) => u && u.hp > 0 && u.team === localTeam && idList.includes(u.id)
          );
        }
        const ownIds = matchedOwnUnits.map((u) => u.id);
        if (ownIds.length === 0 && input.order !== 'ungarrison') {
          return { ok: false, reason: 'NOT_YOUR_UNIT', error: 'No alive local-team units matched unitIds' };
        }

        // Resolve world (x, z) from either explicit (x, z) or tile (tx, tz)
        const resolveWorldCoords = (): { x: number; z: number } | null => {
          if (
            typeof input.x === 'number' &&
            Number.isFinite(input.x) &&
            typeof input.z === 'number' &&
            Number.isFinite(input.z)
          ) {
            return { x: input.x, z: input.z };
          }
          if (
            typeof input.tx === 'number' &&
            Number.isInteger(input.tx) &&
            typeof input.tz === 'number' &&
            Number.isInteger(input.tz)
          ) {
            return { x: (input.tx + 0.5) * TILE_SIZE, z: (input.tz + 0.5) * TILE_SIZE };
          }
          return null;
        };

        let cmd: string;
        let payload: Record<string, unknown>;
        let moveTarget: { x: number; z: number } | null = null;
        switch (input.order) {
          case 'move':
          case 'attackMove': {
            const coords = resolveWorldCoords();
            if (!coords) {
              return {
                ok: false,
                reason: 'INVALID_COORDS',
                error: `Order "${input.order}" requires finite world (x, z) or integer tile (tx, tz) coordinates`,
              };
            }
            moveTarget = coords;
            cmd = 'move';
            payload = {
              unitIds: ownIds,
              x: coords.x,
              z: coords.z,
              attackMove: input.order === 'attackMove',
              queue: Boolean(input.queue),
            };
            break;
          }
          case 'patrol': {
            const coords = resolveWorldCoords();
            if (!coords) {
              return {
                ok: false,
                reason: 'INVALID_COORDS',
                error: 'Order "patrol" requires finite world (x, z) or integer tile (tx, tz) coordinates',
              };
            }
            moveTarget = coords;
            cmd = 'move';
            payload = { unitIds: ownIds, x: coords.x, z: coords.z, patrol: true };
            break;
          }
          case 'stop': {
            cmd = 'stop';
            payload = { unitIds: ownIds };
            break;
          }
          case 'attackTarget': {
            const rawTid = input.targetId;
            const isStringTarget =
              typeof rawTid === 'string' && /^(neutral:|bridge:|choke:|garrison:|maglev:train$)/.test(rawTid);
            if (!Number.isInteger(rawTid) && !isStringTarget) {
              return {
                ok: false,
                error:
                  'Order "attackTarget" requires integer targetId or prefixed id ("neutral:<id>", "bridge:<id>", "choke:<id>", "garrison:<id>", "maglev:train")',
              };
            }
            const fallbackCoords = resolveWorldCoords();
            let targetVisible = false;
            if (isStringTarget) {
              const strTarget =
                typeof (sim as { findEntityById?: (id: string) => Record<string, unknown> | null }).findEntityById ===
                'function'
                  ? (sim as { findEntityById: (id: string) => Record<string, unknown> | null }).findEntityById(
                      rawTid as string
                    )
                  : null;
              targetVisible = Boolean(
                strTarget &&
                Number(strTarget.hp ?? 1) > 0 &&
                (typeof strTarget.x !== 'number' ||
                  typeof strTarget.z !== 'number' ||
                  isEntityVisibleTo(
                    sim,
                    { x: Number(strTarget.x), z: Number(strTarget.z), team: -1 } as unknown as Parameters<
                      typeof isEntityVisibleTo
                    >[1],
                    localTeam
                  ))
              );
            } else {
              const target =
                (sim.units || []).find((u) => u && u.id === rawTid && u.hp > 0) ||
                (sim.buildings || []).find((b) => b && b.id === rawTid && b.hp > 0);
              targetVisible = Boolean(
                target && (!isEnemy(sim, localTeam, target.team) || isEntityVisibleTo(sim, target, localTeam))
              );
            }
            // Unknown and fogged ids get the same answer, so ids reveal nothing through the fog.
            if (!targetVisible) {
              if (fallbackCoords) {
                moveTarget = fallbackCoords;
                cmd = 'move';
                payload = { unitIds: ownIds, x: fallbackCoords.x, z: fallbackCoords.z, attackMove: true };
                break;
              }
              return { ok: false, error: notVisibleError('Target entity', rawTid) };
            }
            cmd = 'attackTarget';
            payload = { unitIds: ownIds, targetId: rawTid };
            break;
          }
          case 'harvest': {
            let hTx = input.tx;
            let hTz = input.tz;
            let hX = input.x;
            let hZ = input.z;
            if ((!Number.isInteger(hTx) || !Number.isInteger(hTz)) && (!Number.isFinite(hX) || !Number.isFinite(hZ))) {
              // Auto-pick nearest visible crystal tile (strictly FoW-safe)
              const snap = buildVisibleSnapshot(sim, localTeam, { maxCrystals: 200 });
              const crystals = snap?.visibleCrystals || [];
              if (crystals.length === 0) {
                return {
                  ok: false,
                  reason: 'NO_VISIBLE_CRYSTALS',
                  error: 'Order "harvest" requires (tx, tz) or (x, z), and no visible Vitrix crystals were found',
                };
              }
              const cx = matchedOwnUnits.reduce((s, u) => s + u.x, 0) / Math.max(1, matchedOwnUnits.length);
              const cz = matchedOwnUnits.reduce((s, u) => s + u.z, 0) / Math.max(1, matchedOwnUnits.length);
              let best = crystals[0];
              let bestD = Math.hypot(best.x - cx, best.z - cz);
              for (let i = 1; i < crystals.length; i++) {
                const d = Math.hypot(crystals[i].x - cx, crystals[i].z - cz);
                if (d < bestD) {
                  bestD = d;
                  best = crystals[i];
                }
              }
              hTx = best.tx;
              hTz = best.tz;
              hX = best.x;
              hZ = best.z;
            }
            cmd = 'harvest';
            payload = { unitIds: ownIds, tx: hTx, tz: hTz, x: hX, z: hZ };
            break;
          }
          case 'salvage': {
            if (input.returnCargo === true) {
              cmd = 'salvage';
              payload = {
                unitIds: ownIds,
                returnCargo: true,
                ...(Number.isInteger(input.targetId) ? { buildingId: input.targetId } : {}),
              };
              break;
            }
            if (input.scrapFieldId !== undefined) {
              const sf = (sim.scrapFields || []).find((f) => f && f.id === input.scrapFieldId && (f.amount ?? 0) > 0);
              if (!sf || !isWorldPositionVisible(sim, sf.x, sf.z, localTeam)) {
                return { ok: false, error: notVisibleError('Scrap field', input.scrapFieldId) };
              }
              cmd = 'salvage';
              payload = { unitIds: ownIds, scrapFieldId: sf.id };
              break;
            }
            if (
              (!Number.isInteger(input.tx) || !Number.isInteger(input.tz)) &&
              (!Number.isFinite(input.x) || !Number.isFinite(input.z))
            ) {
              return {
                ok: false,
                error: 'Order "salvage" requires returnCargo: true, scrapFieldId, (tx, tz), or (x, z)',
              };
            }
            cmd = 'salvage';
            payload = { unitIds: ownIds, tx: input.tx, tz: input.tz, x: input.x, z: input.z };
            break;
          }
          case 'capture': {
            const engineerIds = matchedOwnUnits
              .filter((u) => Boolean(u.isEngineer || u.type === 'engineer'))
              .map((u) => u.id);
            if (engineerIds.length === 0) {
              return { ok: false, error: 'Order "capture" requires at least one engineer unit' };
            }
            const landmarks = sim.worldMechanics?.techLandmarks || [];
            const rawLandmarkId = input.landmarkId ?? input.targetId;
            let lm: { id: number | string; type?: string; x: number; z: number; owner?: number } | undefined;
            if (rawLandmarkId !== undefined) {
              // Exact match first; then the same id written as the other JSON type ("3" for 3). The payload
              // always carries `lm.id` itself, because the sim compares landmark ids with ===.
              lm =
                landmarks.find((l) => l && l.id === rawLandmarkId) ||
                landmarks.find((l) => l && String(l.id) === String(rawLandmarkId));
              if (
                !lm ||
                (!isAllyOrOwn(sim, localTeam, lm.owner) && !isWorldPositionVisible(sim, lm.x, lm.z, localTeam))
              ) {
                return { ok: false, error: notVisibleError('Tech Landmark', rawLandmarkId) };
              }
            } else if (Number.isFinite(input.x) && Number.isFinite(input.z)) {
              const tx = Number(input.x);
              const tz = Number(input.z);
              let bestDist = 14;
              for (const cand of landmarks) {
                if (!cand) continue;
                if (
                  !isAllyOrOwn(sim, localTeam, cand.owner) &&
                  !isWorldPositionVisible(sim, cand.x, cand.z, localTeam)
                ) {
                  continue;
                }
                const d = Math.hypot(cand.x - tx, cand.z - tz);
                if (d <= bestDist) {
                  bestDist = d;
                  lm = cand;
                }
              }
              if (!lm) {
                return { ok: false, error: 'No visible Tech Landmark found near target coordinates' };
              }
            } else {
              return { ok: false, error: 'Order "capture" requires landmarkId (or targetId) or (x, z)' };
            }
            cmd = 'captureLandmark';
            payload = { unitIds: engineerIds, landmarkId: lm.id };
            break;
          }
          case 'pickupRelic': {
            const snap = buildVisibleSnapshot(sim, localTeam, { includeCrystals: false });
            const groundRelics = (snap?.visibleRelics || []).filter((r) => r.state === 'ground');
            const reqRelicId =
              typeof input.relicId === 'number'
                ? input.relicId
                : typeof input.targetId === 'number'
                  ? input.targetId
                  : undefined;
            const chosen = reqRelicId !== undefined ? groundRelics.find((r) => r.id === reqRelicId) : groundRelics[0];
            if (!chosen) {
              return {
                ok: false,
                error:
                  reqRelicId !== undefined
                    ? notVisibleError('Ground Singularity Core', reqRelicId)
                    : 'No visible ground Singularity Core available to pick up',
              };
            }
            moveTarget = { x: chosen.x, z: chosen.z };
            cmd = 'pickupRelic';
            payload = { unitIds: ownIds, relicId: chosen.id };
            break;
          }
          case 'decommissionLeviathan': {
            if (!Array.isArray(input.unitIds) || input.unitIds.length !== 1 || matchedOwnUnits[0]?.type !== 'leviathan')
              return { ok: false, error: 'Select exactly one owned fleet command vehicle.' };
            cmd = 'decommissionLeviathan';
            payload = { unitId: ownIds[0] };
            break;
          }
          case 'dropRelic': {
            cmd = 'dropRelic';
            payload = { unitIds: ownIds };
            break;
          }
          case 'garrison': {
            const garrisons = sim.worldMechanics?.garrisons || [];
            const rawSpId = input.strongpointId ?? input.targetId;
            const sp =
              rawSpId !== undefined
                ? garrisons.find((g) => g && !g.destroyed && (g.id === rawSpId || String(g.id) === String(rawSpId)))
                : undefined;
            if (
              !sp ||
              (!isAllyOrOwn(sim, localTeam, sp.owner) && !isWorldPositionVisible(sim, sp.x, sp.z, localTeam))
            ) {
              return {
                ok: false,
                error:
                  rawSpId !== undefined
                    ? notVisibleError('Garrison strongpoint', rawSpId)
                    : 'Order "garrison" requires strongpointId (or targetId)',
              };
            }
            cmd = 'garrison';
            payload = { unitIds: ownIds, strongpointId: sp.id };
            break;
          }
          case 'ungarrison': {
            const rawSpId = input.strongpointId ?? input.targetId;
            if (rawSpId === undefined) {
              return { ok: false, error: 'Order "ungarrison" requires strongpointId (or targetId)' };
            }
            cmd = 'ungarrison';
            payload = { strongpointId: rawSpId };
            break;
          }
          case 'setStance': {
            if (!input.stance) {
              return { ok: false, error: 'Order "setStance" requires stance (aggressive | guard | hold)' };
            }
            cmd = 'setStance';
            payload = { unitIds: ownIds, stance: input.stance };
            break;
          }
          default:
            return { ok: false, error: `Unsupported order "${input.order}"` };
        }

        // Pre-check pathfinding for ground move orders so agents get immediate blocked/unreachable feedback (#299).
        let pathWarning: string | undefined;
        const unreachableUnitIds: number[] = [];
        const pf = (
          sim as unknown as {
            pathfinder?: {
              findPathWorld?: (
                sx: number,
                sz: number,
                gx: number,
                gz: number,
                opts?: { teamId?: number; movementClass?: string }
              ) => unknown[];
              isWorldWalkable?: (wx: number, wz: number) => boolean;
            };
          }
        ).pathfinder;
        if (moveTarget && pf && typeof pf.findPathWorld === 'function') {
          const destBlocked =
            typeof pf.isWorldWalkable === 'function' && !pf.isWorldWalkable(moveTarget.x, moveTarget.z);
          for (const u of matchedOwnUnits) {
            if ((u as { flying?: boolean }).flying) continue;
            const movementClass =
              (u as { movementClass?: string; maglev?: boolean }).movementClass ||
              ((u as { maglev?: boolean }).maglev ? 'hover' : 'ground');
            const path = pf.findPathWorld(u.x, u.z, moveTarget.x, moveTarget.z, {
              teamId: localTeam,
              movementClass,
            });
            if (!Array.isArray(path) || path.length === 0) {
              unreachableUnitIds.push(u.id);
            }
          }
          if (unreachableUnitIds.length > 0) {
            pathWarning = destBlocked ? 'TARGET_UNREACHABLE' : 'EXIT_BLOCKED';
          }
        }

        const res = await this._runCommand(
          cmd,
          payload,
          `${input.order} (${ownIds.length} units)`,
          input.requestId ? { requestId: input.requestId } : undefined
        );
        if (!res.ok) return res;
        return {
          ok: true,
          ...commandOutcome(res),
          order: input.order,
          unitCount: ownIds.length,
          ...(moveTarget ? { x: round1(moveTarget.x), z: round1(moveTarget.z) } : {}),
          ...(pathWarning ? { pathWarning, unreachableUnitIds } : {}),
        };
      }
    );

    // 11. research_tech
    const researchTech = this._wrapTool(
      {
        name: 'research_tech',
        description: 'Queue a research upgrade via dispatchCommand("research").',
        inputSchema: {
          type: 'object',
          properties: {
            id: { type: 'string', description: 'Research upgrade id (e.g. upg_harv_boost, upg_armor_hp)' },
          },
          required: ['id'],
          additionalProperties: false,
        },
        annotations: { readOnlyHint: false },
      },
      async (input: { id: string }) => {
        const activeSim = this._getSim();
        const activeTeam = this._getLocalTeam();
        const teamFaction = activeSim?.teams?.[activeTeam]?.faction;
        const def = resolveResearchDef(input.id, teamFaction) ?? RESEARCH[input.id];
        if (!def) {
          return { ok: false, error: `Unknown research id "${input.id}"` };
        }
        if (teamFaction && !isAllowedForFaction(def, teamFaction)) {
          return { ok: false, error: `Research "${input.id}" is not available to faction "${teamFaction}"` };
        }
        const res = await this._runCommand('research', { researchId: def.id, id: def.id }, `Research ${def.name}`);
        if (!res.ok) return res;
        return { ok: true, ...commandOutcome(res), id: def.id };
      }
    );

    // 12. sell_building (consequentialHint: true)
    const sellBuilding = this._wrapTool(
      {
        name: 'sell_building',
        description: 'Sell an owned structure for a partial refund (irreversible).',
        inputSchema: {
          type: 'object',
          properties: {
            buildingId: { type: 'integer', description: 'Owned building entity ID to sell' },
          },
          required: ['buildingId'],
          additionalProperties: false,
        },
        annotations: { readOnlyHint: false, consequentialHint: true },
      },
      async (input: { buildingId: number }) => {
        const res = await this._runCommand(
          'sellBuilding',
          { buildingId: input.buildingId },
          `Sell building #${input.buildingId}`
        );
        if (!res.ok) return res;
        return { ok: true, ...commandOutcome(res), buildingId: input.buildingId };
      }
    );

    // 13. trigger_superweapon (consequentialHint: true; also handles surrender)
    const triggerSuperweapon = this._wrapTool(
      {
        name: 'trigger_superweapon',
        description:
          'Trigger a high-impact commander power (catalyst_strike, emp_shockwave, recon_sweep) at (x, z), or surrender the match.',
        inputSchema: {
          type: 'object',
          properties: {
            powerId: {
              type: 'string',
              enum: ['catalyst_strike', 'emp_shockwave', 'recon_sweep', 'surrender'],
            },
            x: { type: 'number' },
            z: { type: 'number' },
            surrender: { type: 'boolean' },
          },
          additionalProperties: false,
        },
        annotations: { readOnlyHint: false, consequentialHint: true },
      },
      async (input: { powerId?: string; x?: number; z?: number; surrender?: boolean }) => {
        if (input.surrender === true || input.powerId === 'surrender') {
          const res = await this._runCommand('surrender', {}, 'Surrender match');
          if (!res.ok) return res;
          return { ok: true, ...commandOutcome(res), action: 'surrender' };
        }

        const powerId = input.powerId || 'catalyst_strike';
        const def = POWERS[powerId];
        if (!def) {
          return { ok: false, error: `Unknown commander power "${powerId}"` };
        }
        if (!Number.isFinite(input.x) || !Number.isFinite(input.z)) {
          return { ok: false, error: `Power "${powerId}" requires finite x and z target coordinates` };
        }
        const res = await this._runCommand(
          'usePower',
          { powerId, x: input.x, z: input.z },
          `Trigger ${def.name} (${round1(input.x)}, ${round1(input.z)})`
        );
        if (!res.ok) return res;
        return { ok: true, ...commandOutcome(res), powerId, x: input.x, z: input.z };
      }
    );

    // 14. set_camera_focus
    const setCameraFocus = this._wrapTool(
      {
        name: 'set_camera_focus',
        description:
          'Move the tactical camera to world coordinates (x, z) or focus on a visible unit/building entityId (Fog-of-War safe).',
        inputSchema: {
          type: 'object',
          properties: {
            x: { type: 'number' },
            z: { type: 'number' },
            entityId: { type: 'integer' },
          },
          additionalProperties: false,
        },
        annotations: { readOnlyHint: false },
      },
      (input: { x?: number; z?: number; entityId?: number }) => {
        let targetX = input.x;
        let targetZ = input.z;

        if (input.entityId !== undefined) {
          const { sim, localTeam } = requireActiveSim();
          const entity =
            (sim.units || []).find((u) => u && u.id === input.entityId && u.hp > 0) ||
            (sim.buildings || []).find((b) => b && b.id === input.entityId && b.hp > 0);
          if (!entity || (isEnemy(sim, localTeam, entity.team) && !isEntityVisibleTo(sim, entity, localTeam))) {
            return { ok: false, error: notVisibleError('Entity', input.entityId) };
          }
          targetX = entity.x;
          targetZ = entity.z;
        }

        if (!Number.isFinite(targetX) || !Number.isFinite(targetZ)) {
          return { ok: false, error: 'set_camera_focus requires finite (x, z) or a valid entityId' };
        }
        if (typeof this._setCameraFocus !== 'function') {
          return { ok: false, error: 'Camera focus callback is unavailable' };
        }
        const ok = this._setCameraFocus(Number(targetX), Number(targetZ), { entityId: input.entityId });
        if (ok === false) {
          return { ok: false, error: 'Failed to update camera focus' };
        }
        const x = round1(targetX);
        const z = round1(targetZ);
        try {
          this._onAction({
            cmd: 'setCameraFocus',
            payload: { x, z, ...(input.entityId !== undefined ? { entityId: input.entityId } : {}) },
            summary: `Focus camera (${x}, ${z})`,
            remote: false,
          });
        } catch {}
        return {
          ok: true,
          x,
          z,
          ...(input.entityId !== undefined ? { entityId: input.entityId } : {}),
        };
      }
    );

    // 14b. tour_map
    const tourMap = this._wrapTool(
      {
        name: 'tour_map',
        description: `Fly the camera along a smooth path between up to ${TOUR_MAP_MAX_PLACES} explored canonical place names (never IDs) and return to the previous camera pose, without revealing fog or changing simulation state. Returns at once; the path then plays for the returned durationSec (about 1 to 3 s per place). Any pointer, key or wheel input cancels it and the camera goes straight back to the previous pose.`,
        inputSchema: {
          type: 'object',
          properties: {
            places: {
              type: 'array',
              items: { type: 'string' },
              description: `Ordered canonical place names to visit (only explored places, never numeric IDs), at most ${TOUR_MAP_MAX_PLACES}. Defaults to up to ${TOUR_MAP_MAX_PLACES} currently explored places.`,
            },
            hopDurationSec: {
              type: 'number',
              description: 'Optional seconds per hop between places (0.5..3.0).',
            },
          },
          additionalProperties: false,
        },
        annotations: { readOnlyHint: false },
      },
      (input: { places?: string[]; hopDurationSec?: number }) => {
        const { sim, localTeam } = requireActiveSim();
        const graph = sim.map?.worldGraph;
        if (!graph || !Array.isArray(graph.places) || graph.places.length === 0) {
          return { ok: false, error: 'Active map has no worldGraph places.' };
        }

        const targetPlaces: Place[] = [];
        if (input.places !== undefined) {
          if (input.places.length === 0) {
            return { ok: false, error: 'Provide at least one explored canonical place name.' };
          }
          if (input.places.length > TOUR_MAP_MAX_PLACES) {
            return { ok: false, error: `Provide at most ${TOUR_MAP_MAX_PLACES} place names per tour.` };
          }
          for (const rawName of input.places) {
            const trimmed = rawName.trim();
            if (!trimmed) {
              return { ok: false, error: 'Provide non-empty canonical place names.' };
            }
            if (/^\d+$/.test(trimmed)) {
              return { ok: false, error: 'Pass canonical place names, not internal numeric place IDs.' };
            }
            const lower = trimmed.toLowerCase();
            const matched =
              graph.places.find((p) => p.name === trimmed) ||
              graph.places.find((p) => p.name.trim().toLowerCase() === lower);
            if (!matched || !isTileExplored(sim, matched.tx, matched.tz, localTeam)) {
              return { ok: false, error: `Unknown or unexplored place "${trimmed}".` };
            }
            targetPlaces.push(matched);
          }
        } else {
          for (let i = 0; i < graph.places.length && targetPlaces.length < TOUR_MAP_MAX_PLACES; i++) {
            const p = graph.places[i];
            if (p && isTileExplored(sim, p.tx, p.tz, localTeam)) {
              targetPlaces.push(p);
            }
          }
          if (targetPlaces.length === 0) {
            return { ok: false, error: 'No explored places are currently available to tour.' };
          }
        }

        const mapWorldSize = (sim.map?.size || sim.map?.width || MAP_SIZE) * TILE_SIZE;
        const rawPose = this._getCameraPose?.();
        const returnPose: CameraPose =
          rawPose && Number.isFinite(rawPose.x) && Number.isFinite(rawPose.z) && Number.isFinite(rawPose.height)
            ? {
                x: rawPose.x,
                z: rawPose.z,
                height: rawPose.height,
                pitchDeg: CAMERA_DEFAULTS.pitchDeg,
              }
            : {
                x: mapWorldSize * 0.5,
                z: mapWorldSize * 0.5,
                height: CAMERA_DEFAULTS.defaultHeight,
                pitchDeg: CAMERA_DEFAULTS.pitchDeg,
              };

        const hopDur =
          typeof input.hopDurationSec === 'number' && Number.isFinite(input.hopDurationSec)
            ? Math.max(0.5, Math.min(3.0, input.hopDurationSec))
            : undefined;
        const path = buildPlaceTourPath(graph, targetPlaces, returnPose, {
          hopDurationSec: hopDur,
        });

        if (typeof this._playCameraPath === 'function') {
          const ok = this._playCameraPath(path);
          if (ok === false) {
            return { ok: false, error: 'Failed to start camera tour path' };
          }
        } else if (typeof this._setCameraFocus === 'function') {
          for (const p of targetPlaces) {
            this._setCameraFocus((p.tx + 0.5) * TILE_SIZE, (p.tz + 0.5) * TILE_SIZE);
          }
          this._setCameraFocus(returnPose.x, returnPose.z);
        } else {
          return { ok: false, error: 'Camera tour callback is unavailable' };
        }

        const visitedPlaces = targetPlaces.map((p) => p.name);
        try {
          this._onAction({
            cmd: 'tourMap',
            payload: { places: visitedPlaces },
            summary: `Tour map (${visitedPlaces.join(' → ')})`,
            remote: false,
          });
        } catch {}

        return {
          ok: true,
          visitedPlaces,
          durationSec: round1(path.durationSec),
          keyframeCount: path.keyframes.length,
          fixedPitchDeg: path.fixedPitchDeg,
          returnPose: {
            x: round1(returnPose.x),
            z: round1(returnPose.z),
            height: round1(returnPose.height),
          },
        };
      }
    );

    // 15. toggle_pause
    const togglePause = this._wrapTool(
      {
        name: 'toggle_pause',
        description: 'Pause, unpause, or toggle pause state in single-player skirmish matches.',
        inputSchema: {
          type: 'object',
          properties: {
            paused: { type: 'boolean' },
          },
          additionalProperties: false,
        },
        annotations: { readOnlyHint: false },
      },
      (input: { paused?: boolean }) => {
        if (this._isOnline()) {
          return { ok: false, error: 'Cannot pause during online multiplayer' };
        }
        const currentPaused = Boolean(this._isPaused());
        const nextPaused = typeof input.paused === 'boolean' ? input.paused : !currentPaused;

        if (this._setPaused) {
          const res = this._setPaused(nextPaused);
          if (res === false) {
            return { ok: false, error: 'Pause state could not be changed' };
          }
        } else if (this._togglePause) {
          if (typeof input.paused !== 'boolean' || nextPaused !== currentPaused) {
            const res = this._togglePause();
            if (res === false) {
              return { ok: false, error: 'Pause state could not be toggled' };
            }
          }
        } else {
          return { ok: false, error: 'Pause callback is unavailable' };
        }

        const resolvedPaused =
          typeof this._setPaused === 'function' || typeof this._togglePause === 'function' ? nextPaused : currentPaused;
        try {
          this._onAction({
            cmd: 'togglePause',
            payload: { paused: resolvedPaused },
            summary: resolvedPaused ? 'Pause match' : 'Resume match',
            remote: false,
          });
        } catch {}
        return { ok: true, paused: Boolean(this._isPaused?.() ?? resolvedPaused) };
      }
    );

    // 16. surrender (consequentialHint: true)
    const surrender = this._wrapTool(
      {
        name: 'surrender',
        description: 'Surrender and forfeit the current match immediately (irreversible).',
        inputSchema: { type: 'object', properties: {}, additionalProperties: false },
        annotations: { readOnlyHint: false, consequentialHint: true },
      },
      async () => {
        const res = await this._runCommand('surrender', {}, 'Surrender match');
        if (!res.ok) return res;
        return { ok: true, ...commandOutcome(res), action: 'surrender' };
      }
    );

    // 16b. find_placement (read-only)
    const findPlacement = this._wrapTool(
      {
        name: 'find_placement',
        description:
          'Find one or more valid build tiles (tx, tz) for a building type near your base or near an optional anchor { x, z } / { tx, tz } within maxRadius tiles, using the exact same checks and pending-footprint reservations as place_building.',
        inputSchema: {
          type: 'object',
          properties: {
            type: { type: 'string', description: 'Building type id (e.g. power, refinery, droidbay, factory, turret)' },
            near: { type: 'object', description: 'Optional anchor { x, z } or { tx, tz }' },
            maxRadius: {
              type: 'integer',
              minimum: 1,
              maximum: 32,
              description: 'Optional max search radius in tiles (1-32, default 24)',
            },
            maxResults: {
              type: 'integer',
              minimum: 1,
              maximum: 8,
              description: 'Maximum ranked candidate tiles to return (1-8, default 1)',
            },
            zone: {
              type: 'string',
              enum: [...PLACEMENT_ZONES],
              description:
                'Optional base layout zone hint ("auto", "frontline", "backline", "perimeter", "resource", "expansion")',
            },
          },
          required: ['type'],
          additionalProperties: false,
        },
        annotations: { readOnlyHint: true },
      },
      (input: {
        type: string;
        near?: { x?: number; z?: number; tx?: number; tz?: number };
        maxRadius?: number;
        maxResults?: number;
        zone?: PlacementZone;
      }) => {
        const checked = resolveActiveBuildable(input.type);
        if (!checked.ok) return checked.error;
        const def = checked.def;
        const { sim, localTeam } = requireActiveSim();
        const reserved = this._prunePendingPlacements(sim, localTeam);
        const candidates = findValidBuildingPlacements(sim, localTeam, def.id, {
          ...buildPlacementSearchOptions(input, reserved),
          maxResults: typeof input.maxResults === 'number' ? input.maxResults : 1,
        });
        if (candidates.length === 0) {
          return { ok: false, error: `No valid placement tile found for "${def.id}"` };
        }
        const best = candidates[0];
        return {
          ok: true,
          type: def.id,
          tx: best.tx,
          tz: best.tz,
          x: best.x,
          z: best.z,
          w: def.w,
          h: def.h,
          candidates,
        };
      }
    );

    const listPrunedGroups = (sim: WebMcpSimLike, localTeam: number): Record<string, number[]> => {
      const groups = this._getUnitGroupsMap(sim);
      const out: Record<string, number[]> = {};
      for (const [k, set] of groups) {
        const kept = this._pruneGroupIds(sim, localTeam, set);
        if (kept.length > 0) out[k] = kept;
        else groups.delete(k);
      }
      return out;
    };

    // 16b-2. manage_unit_group
    const manageUnitGroup = this._wrapTool(
      {
        name: 'manage_unit_group',
        description:
          'Create, update, clear, or list named squad groups (e.g. "defense", "strike") so issue_unit_order can target them via unitIds: "group:<name>". Automatically prunes dead units.',
        inputSchema: {
          type: 'object',
          properties: {
            action: { type: 'string', enum: ['set', 'add', 'remove', 'clear', 'list'] },
            name: { type: 'string', description: 'Group name (1-24 characters, case-insensitive)' },
            unitIds: { type: 'array', items: { type: 'integer' }, description: 'Owned unit IDs for set/add/remove' },
          },
          required: ['action'],
          additionalProperties: false,
        },
        annotations: { readOnlyHint: false },
      },
      (input: { action: 'set' | 'add' | 'remove' | 'clear' | 'list'; name?: string; unitIds?: number[] }) => {
        const { sim, localTeam } = requireActiveSim();
        const groups = this._getUnitGroupsMap(sim);
        if (input.action === 'list') {
          const out = listPrunedGroups(sim, localTeam);
          return { ok: true, groups: out, count: Object.keys(out).length };
        }
        const cleanName = String(input.name ?? '')
          .trim()
          .toLowerCase()
          .slice(0, 24);
        if (!cleanName) return { ok: false, error: 'Group name is required' };
        if (input.action === 'clear') {
          groups.delete(cleanName);
          return { ok: true, action: 'clear', name: cleanName, unitIds: [] };
        }
        const rawIds = Array.isArray(input.unitIds) ? input.unitIds : [];
        const aliveOwn = new Set<number>();
        for (const u of sim.units || []) {
          if (u && u.hp > 0 && u.team === localTeam) aliveOwn.add(u.id);
        }
        const validIds = rawIds.filter((id) => aliveOwn.has(id));
        if (input.action === 'set') {
          if (groups.size >= 16 && !groups.has(cleanName)) {
            return { ok: false, error: 'Maximum of 16 named unit groups reached; clear an unused group first' };
          }
          groups.set(cleanName, new Set(validIds));
        } else if (input.action === 'add') {
          if (groups.size >= 16 && !groups.has(cleanName)) {
            return { ok: false, error: 'Maximum of 16 named unit groups reached; clear an unused group first' };
          }
          const cur = groups.get(cleanName) || new Set<number>();
          for (const id of validIds) cur.add(id);
          groups.set(cleanName, cur);
        } else if (input.action === 'remove') {
          const cur = groups.get(cleanName);
          if (cur) {
            for (const id of rawIds) cur.delete(id);
            if (cur.size === 0) groups.delete(cleanName);
          }
        }
        const set = groups.get(cleanName);
        const kept = set ? this._pruneGroupIds(sim, localTeam, set) : [];
        if (set && kept.length === 0) groups.delete(cleanName);
        return {
          ok: true,
          action: input.action,
          name: cleanName,
          selector: `group:${cleanName}`,
          unitIds: kept,
          count: kept.length,
        };
      }
    );

    // 16b-3. get_advice (read-only, zero-cheat)
    const getAdvice = wrapEmptyReadOnlyTool(
      'get_advice',
      'Zero-cheat tactical advisor: inspects only your own economy, units, buildings, underAttack, and visible objectives to suggest 1-3 highest-priority next actions with suggested tool calls.',
      () => {
        const { sim, localTeam } = requireActiveSim();
        const snap = buildVisibleSnapshot(sim, localTeam, { includeCrystals: false });
        if (!snap) throw new Error('No active match simulation');
        const underAttack = this._computeUnderAttack(sim, localTeam);
        return buildTacticalAdvice({ sim, localTeam, snap, underAttack });
      }
    );

    // 16c. get_command_status (read-only)
    const getCommandStatus = this._wrapTool(
      {
        name: 'get_command_status',
        description:
          'Look up the latest known host outcome of a previous command by numeric commandId or string requestId (captures late host cmd_ack replies after timeout).',
        inputSchema: {
          type: 'object',
          properties: {
            commandId: {
              type: 'integer',
              minimum: 1,
              description: 'Numeric commandId returned by an earlier action tool',
            },
            requestId: { type: 'string', description: 'Client requestId passed to an earlier action tool' },
          },
          additionalProperties: false,
        },
        annotations: { readOnlyHint: true },
      },
      (input: { commandId?: number; requestId?: string }) => {
        const key = input.commandId ?? input.requestId;
        if (key === undefined || key === '') {
          return { ok: false, error: 'Provide either commandId or requestId' };
        }
        if (!this._getCommandStatus) {
          return { ok: false, error: 'Command outcome lookup is unavailable in this session' };
        }
        const found = this._getCommandStatus(key);
        if (!found) {
          return { ok: true, found: false, query: key };
        }
        return {
          ok: true,
          found: true,
          commandId: found.seq,
          status: found.status,
          ...(found.requestId ? { requestId: found.requestId } : {}),
          ...(found.deduplicated ? { deduplicated: true } : {}),
          ...(found.reason ? { reason: found.reason, detail: commandFailureText(found.reason) } : {}),
          ...(found.have !== undefined ? { have: found.have } : {}),
          ...(found.need !== undefined ? { need: found.need } : {}),
          ...(found.missing?.length ? { missing: found.missing } : {}),
        };
      }
    );

    // 16d. repair_building
    const repairBuilding = this._wrapTool(
      {
        name: 'repair_building',
        description: 'Toggle field repair (or toggle power when togglePower: true) on an owned building.',
        inputSchema: {
          type: 'object',
          properties: {
            buildingId: { type: 'integer', description: 'Owned building entity ID' },
            togglePower: {
              type: 'boolean',
              description: 'When true, toggles building power online/offline instead of repair',
            },
            requestId: { type: 'string' },
          },
          required: ['buildingId'],
          additionalProperties: false,
        },
        annotations: { readOnlyHint: false },
      },
      async (input: { buildingId: number; togglePower?: boolean; requestId?: string }) => {
        const res = await this._runCommand(
          'repairBuilding',
          { buildingId: input.buildingId, ...(input.togglePower ? { togglePower: true } : {}) },
          input.togglePower ? `Toggle power #${input.buildingId}` : `Repair building #${input.buildingId}`,
          input.requestId ? { requestId: input.requestId } : undefined
        );
        if (!res.ok) return res;
        return {
          ok: true,
          ...commandOutcome(res),
          buildingId: input.buildingId,
          action: input.togglePower ? 'togglePower' : 'repair',
        };
      }
    );

    // 16e. set_rally_point
    const setRallyPoint = this._wrapTool(
      {
        name: 'set_rally_point',
        description:
          'Set the unit rally point for owned production buildings (by buildingId, buildingIds, or buildingType such as "droidbay", "factory", "helipad", or "all"). Accepts world (x, z) or tile (tx, tz).',
        inputSchema: {
          type: 'object',
          properties: {
            buildingId: { type: 'integer' },
            buildingIds: { type: 'array', items: { type: 'integer' } },
            buildingType: { type: 'string', enum: ['droidbay', 'factory', 'helipad', 'all'] },
            x: { type: 'number' },
            z: { type: 'number' },
            tx: { type: 'integer' },
            tz: { type: 'integer' },
            requestId: { type: 'string' },
          },
          additionalProperties: false,
        },
        annotations: { readOnlyHint: false },
      },
      async (input: {
        buildingId?: number;
        buildingIds?: number[];
        buildingType?: string;
        x?: number;
        z?: number;
        tx?: number;
        tz?: number;
        requestId?: string;
      }) => {
        const { sim, localTeam } = requireActiveSim();
        const wx =
          typeof input.x === 'number' && Number.isFinite(input.x)
            ? input.x
            : typeof input.tx === 'number' && Number.isInteger(input.tx)
              ? (input.tx + 0.5) * TILE_SIZE
              : NaN;
        const wz =
          typeof input.z === 'number' && Number.isFinite(input.z)
            ? input.z
            : typeof input.tz === 'number' && Number.isInteger(input.tz)
              ? (input.tz + 0.5) * TILE_SIZE
              : NaN;
        if (!Number.isFinite(wx) || !Number.isFinite(wz)) {
          return {
            ok: false,
            reason: 'INVALID_COORDS',
            error: 'set_rally_point requires world (x, z) or tile (tx, tz)',
          };
        }
        let targetIds: number[] = [];
        if (Array.isArray(input.buildingIds) && input.buildingIds.length > 0) {
          targetIds = input.buildingIds;
        } else if (typeof input.buildingId === 'number') {
          targetIds = [input.buildingId];
        } else {
          const typeFilter = input.buildingType || 'all';
          targetIds = (sim.buildings || [])
            .filter(
              (b) =>
                b &&
                b.hp > 0 &&
                b.team === localTeam &&
                (typeFilter === 'all'
                  ? b.type === 'droidbay' || b.type === 'factory' || b.type === 'helipad'
                  : b.type === typeFilter)
            )
            .map((b) => b.id);
        }
        if (targetIds.length === 0) {
          return { ok: false, reason: 'BUILDING_NOT_FOUND', error: 'No matching owned production buildings found' };
        }
        const res = await this._runCommand(
          'setRally',
          { buildingIds: targetIds, x: wx, z: wz },
          `Set rally (${round1(wx)}, ${round1(wz)})`,
          input.requestId ? { requestId: input.requestId } : undefined
        );
        if (!res.ok) return res;
        return { ok: true, ...commandOutcome(res), buildingIds: targetIds, x: round1(wx), z: round1(wz) };
      }
    );

    // 16f. upgrade_yard
    const upgradeYard = this._wrapTool(
      {
        name: 'upgrade_yard',
        description:
          'Upgrade your Construction Yard to the next tier to raise population cap (75 -> 130 -> 200 -> 280), or cancel an active upgrade with cancel: true.',
        inputSchema: {
          type: 'object',
          properties: {
            buildingId: {
              type: 'integer',
              description: 'Optional Construction Yard ID (defaults to your primary Yard)',
            },
            cancel: { type: 'boolean', description: 'When true, cancels an in-progress Yard upgrade' },
            requestId: { type: 'string' },
          },
          additionalProperties: false,
        },
        annotations: { readOnlyHint: false },
      },
      async (input: { buildingId?: number; cancel?: boolean; requestId?: string }) => {
        const cmd = input.cancel ? 'cancelYardUpgrade' : 'upgradeYard';
        const res = await this._runCommand(
          cmd,
          input.buildingId !== undefined ? { buildingId: input.buildingId } : {},
          input.cancel ? 'Cancel Yard upgrade' : 'Upgrade Construction Yard',
          input.requestId ? { requestId: input.requestId } : undefined
        );
        if (!res.ok) return res;
        return { ok: true, ...commandOutcome(res), action: input.cancel ? 'cancel' : 'upgrade' };
      }
    );

    // 16g. choose_doctrine
    const chooseDoctrine = this._wrapTool(
      {
        name: 'choose_doctrine',
        description:
          'Lock in a permanent faction doctrine specialization (inspect your faction doctrine IDs in get_tech_and_build_options -> doctrines.options).',
        inputSchema: {
          type: 'object',
          properties: {
            doctrineId: { type: 'string', description: 'Doctrine ID for your faction' },
            requestId: { type: 'string' },
          },
          required: ['doctrineId'],
          additionalProperties: false,
        },
        annotations: { readOnlyHint: false },
      },
      async (input: { doctrineId: string; requestId?: string }) => {
        if (!Object.prototype.hasOwnProperty.call(DOCTRINES, input.doctrineId)) {
          return { ok: false, error: `Unknown doctrineId "${input.doctrineId}"` };
        }
        const res = await this._runCommand(
          'chooseDoctrine',
          { doctrineId: input.doctrineId },
          `Choose doctrine ${input.doctrineId}`,
          input.requestId ? { requestId: input.requestId } : undefined
        );
        if (!res.ok) return res;
        return { ok: true, ...commandOutcome(res), doctrineId: input.doctrineId };
      }
    );

    // 16h. set_directive
    const setDirective = this._wrapTool(
      {
        name: 'set_directive',
        description:
          'Activate a researched corporate directive/edict (martial_overdrive, silent_grid, scorched_earth) for a timed team-wide buff.',
        inputSchema: {
          type: 'object',
          properties: {
            directiveId: {
              type: 'string',
              enum: Object.keys(DIRECTIVES),
              description: 'Researched directive ID to activate',
            },
            requestId: { type: 'string' },
          },
          required: ['directiveId'],
          additionalProperties: false,
        },
        annotations: { readOnlyHint: false },
      },
      async (input: { directiveId: string; requestId?: string }) => {
        const res = await this._runCommand(
          'setDirective',
          { directiveId: input.directiveId },
          `Activate directive ${input.directiveId}`,
          input.requestId ? { requestId: input.requestId } : undefined
        );
        if (!res.ok) return res;
        return { ok: true, ...commandOutcome(res), directiveId: input.directiveId };
      }
    );

    const { getSessionStatus, getGameRules, reconnectSession } = this._buildSharedSessionTools();

    const tools: WebMcpToolDefinitionLike[] = [
      getSessionStatus,
      getGameRules,
      getMatchStatus,
      getPostMatchSummary,
      getEconomyStatus,
      getVisibleUnits,
      getVisibleBuildings,
      getVisibleEnemies,
      getMapObjectives,
      getTechAndBuildOptions,
      getSectorGeography,
      findRoute,
      describePlace,
      findPlacement,
      getCommandStatus,
    ];

    const queueLenAuth = (q: unknown) => (Array.isArray(q) ? q.filter((e) => !isOptimisticQueueEntry(e)).length : 0);
    const buildDeltaObservation = (sim: WebMcpSimLike, team: number, snap: VisibleSnapshot) => {
      const ts = sim.teams?.[team];
      const sessionSnap = this.getSessionSnapshot();
      const underAttack = this._computeUnderAttack(sim, team);
      const alerts = this._collectAlerts(sim, team);
      return {
        sim,
        localTeam: team,
        snap,
        economy: {
          credits: Math.floor(ts?.credits ?? 0),
          alloy: Math.floor(ts?.alloy ?? 0),
          powerProduced: ts?.powerProduced ?? 0,
          powerConsumed: ts?.powerConsumed ?? 0,
          lowPower: Boolean(ts?.lowPower),
          queueBuilding: queueLenAuth(ts?.queues?.building),
          queueDroid: queueLenAuth(ts?.queues?.droid),
          queueVehicle: queueLenAuth(ts?.queues?.vehicle),
          queueResearch: queueLenAuth(ts?.queues?.research),
          phase: String(sessionSnap.phase || 'live'),
          canCommand: Boolean(sessionSnap.canCommand),
        },
        underAttack,
        alerts,
        isPosVisible: (wx: number, wz: number) => isWorldPositionVisible(sim, wx, wz, team),
      };
    };

    const computeDelta = (opts: { sinceTick?: number; sinceEventSeq?: number; limit?: number } = {}) => {
      const { sim, localTeam } = requireActiveSim();
      const snap = buildVisibleSnapshot(sim, localTeam, { includeCrystals: false });
      if (!snap) throw new Error('No active match simulation');
      return this._deltaTracker.buildDelta({
        ...buildDeltaObservation(sim, localTeam, snap),
        ...opts,
      });
    };

    const { getTacticalSnapshot, getTacticalDelta, tradeAlloy } = buildTacticalTools({
      wrapTool: (def, handler) => this._wrapTool(def, handler),
      requireActiveSim,
      buildSnapshot: (sim, team) => {
        const snap = buildVisibleSnapshot(sim, team, { includeCrystals: false });
        if (snap) {
          this._deltaTracker.observe(buildDeltaObservation(sim, team, snap));
        }
        return snap;
      },
      collectAlerts: (sim, team) => this._collectAlerts(sim, team),
      computeUnderAttack: (sim, team) => this._computeUnderAttack(sim, team),
      sessionStatus: (sim) =>
        resolveSessionStatus(this._getSessionInfo(), { gameOver: Boolean(sim.gameOver), now: this._now() }),
      getUnifiedPhase: () => this.getUnifiedPhase(),
      getWinnerDetails: (sim) => this._resolveWinnerDetails(sim),
      getDelta: (opts) => computeDelta(opts),
      getRecentLosses: (sim, team, sinceTick) =>
        this._deltaTracker.collectRecentLosses(
          sim,
          team,
          (wx, wz) => isWorldPositionVisible(sim, wx, wz, team),
          sinceTick
        ),
      getEnemyGhosts: (sim) => this._deltaTracker.getEnemyGhosts(sim.time ?? 0),
      isPaused: () => Boolean(this._isPaused()),
      getWaveSurvival: (sim, team) => buildWaveSurvivalWebMcpSummary(sim, team, this._ignoreFog()),
      getDoomsday: (sim, team) => buildDoomsdayWebMcpSummary(sim, team, this._ignoreFog()),
      getNomadic: (sim, team) => buildNomadicWebMcpSummary(sim, team, this._ignoreFog()),
      getMonolithSiege: (sim, team) => buildMonolithSiegeWebMcpSummary(sim, team, this._ignoreFog()),
      getGauntlet: (sim, team) => buildGauntletWebMcpSummary(sim, team, this._ignoreFog()),
      runCommand: (cmd, payload, summary, opts) => this._runCommand(cmd, payload, summary, opts),
    });
    const getDecisionOptions = buildDecisionSurfaceTool({
      wrapTool: this._wrapTool.bind(this),
      requireActiveSim,
      getTacticalSnapshot: () =>
        this.invokeTool('get_tactical_snapshot', { compact: true }) as Promise<Record<string, unknown>>,
      getTechOptions: () =>
        this.invokeTool('get_tech_and_build_options', { compact: true }) as Promise<Record<string, unknown>>,
      listUnitGroups: () => {
        const { sim, localTeam } = requireActiveSim();
        return listPrunedGroups(sim, localTeam);
      },
      getStrategicPlan: () => {
        const { sim } = requireActiveSim();
        this._syncStrategicSim(sim);
        return this._strategicPlan;
      },
      getRecentDecisions: () => {
        const { sim } = requireActiveSim();
        this._syncStrategicSim(sim);
        return this._recentDecisions;
      },
    });

    const chatTools = buildChatTools(this._chatLobbyContext());
    tools.push(getTacticalSnapshot, getTacticalDelta, getAdvice, getDecisionOptions, chatTools.getChatHistory);

    if (this._getCampaignKnowledge !== null || Boolean(this._getSim()?.campaignKnowledge)) {
      const getCampaignKnowledgeTool = this._wrapTool(
        {
          name: 'get_campaign_knowledge',
          description:
            'Read Fog-of-War-safe campaign knowledge split into current allied sight, remembered scenes, known addresses/rumors, public dispatches, gated audio/captions, and optional entity inspection.',
          inputSchema: {
            type: 'object',
            properties: {
              entityId: {
                type: ['string', 'integer'],
                description: 'Optional entity, structure, bridge, or clue id to inspect safely under FoW.',
              },
              entityKind: {
                type: 'string',
                enum: ['unit', 'building', 'bridge', 'clue'],
                description: 'Optional entity kind hint when inspecting an entityId.',
              },
            },
            additionalProperties: false,
          },
          annotations: { readOnlyHint: true },
        },
        (input: { entityId?: string | number; entityKind?: 'unit' | 'building' | 'bridge' | 'clue' }) => {
          const { sim, localTeam } = requireActiveSim();
          const world = this._resolveCampaignKnowledge(sim);
          if (!world) {
            return { ok: false, error: 'No active campaign knowledge world is attached' };
          }
          const summary = buildCampaignKnowledgeWebMcpSummary(
            sim,
            world,
            localTeam,
            this._ignoreFog(),
            this._isObserving()
          );
          if (!summary) {
            return { ok: false, error: 'Unable to project campaign knowledge readout' };
          }
          const inspectedEntity =
            input?.entityId !== undefined
              ? this._inspectCampaignEntityForWebMcp(sim, world, input.entityId, input.entityKind, localTeam)
              : undefined;
          return {
            ok: true,
            ...summary,
            ...(inspectedEntity ? { inspectedEntity } : {}),
          };
        }
      );
      tools.push(getCampaignKnowledgeTool);
    }

    if (import.meta.env?.DEV && this._allowDevTools !== false) {
      const auditMapTool = this._wrapTool(
        {
          name: 'audit_map',
          description: 'Dev-only map invariant & worldGraph sign-truth audit report for the active map.',
          inputSchema: { type: 'object', properties: {}, additionalProperties: false },
          annotations: { readOnlyHint: true },
        },
        () => {
          const { sim } = requireActiveSim();
          if (!sim.map) throw new Error('Active simulation has no map data');
          const report = auditMap(sim.map as unknown as MapDataFields);
          return { ok: true, ...report };
        }
      );
      tools.push(auditMapTool);
    }

    const expansionActionTools = buildExpansionActionTools({
      wrapTool: this._wrapTool.bind(this),
      requireActiveSim,
      runCommand: (cmd, payload, summary, opts) => this._runCommand(cmd, payload, summary, opts),
      setStrategicPlan: (focus) => {
        const { sim } = requireActiveSim();
        this._syncStrategicSim(sim);
        const plan: StrategicPlanState = {
          focus,
          setAtSec: Math.round(Number(sim.time || 0)),
          setAtTick: Number(sim.tick || 0),
        };
        this._strategicPlan = plan;
        this._recordDecision('set_strategic_plan', `Plan -> ${focus}`, true);
        return plan;
      },
    });

    tools.push(
      trainUnit,
      placeBuilding,
      issueUnitOrder,
      manageUnitGroup,
      researchTech,
      sellBuilding,
      repairBuilding,
      setRallyPoint,
      upgradeYard,
      chooseDoctrine,
      setDirective,
      triggerSuperweapon,
      setCameraFocus,
      tourMap,
      togglePause,
      surrender,
      tradeAlloy,
      chatTools.sendChat,
      reconnectSession,
      ...expansionActionTools
    );

    return tools;
  }
}
