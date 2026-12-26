import { disposeDom, listenerOptions, ownCleanup } from './lifetime.js';
/**
 * Native <dialog> controller for the Custom Skirmish & Procedural Map Lobby,
 * Field Manual, Interactive Node-Graph Tech Tree, System Settings, and Endgame Debrief.
 * Follows modern-web-guidance <dialog>, tabs, and customizable <select> best practices.
 */
import {
  getLocalizedFactionName,
  getLocalizedFactionShort,
  getLocalizedMapDesc,
  getLocalizedMapName,
  getLocalizedModeName,
  getLocalizedThemeDesc,
  getLocalizedThemeName,
} from '../i18n/catalogFormat.js';
import { formatCredits, formatDurationClock, formatNumber, t, tPlural } from '../i18n/format.js';
import { formatEntityDisplayName } from '../i18n/simFormat.js';
import {
  FACTIONS,
  FACTION_ORDER,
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
  UNITS,
  RESEARCH,
  POWERS,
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
  getDefShort,
  getDefDesc,
  getTechTreeEraHeaders,
  isAllowedForFaction,
  resolveBuildingDef,
  resolveResearchDef,
} from '../game/config.js';
import { getTeamColor, normalizeColorblindMode, type ColorblindMode } from '../assets/palette.js';
import { PUBLIC_WEB_ORIGIN, isLocalDesktopOrigin, isTauriRuntime, quitTauriApp } from '../net/tauriRuntime.js';
import {
  DEFAULT_KEYBINDS,
  KEYBIND_ACTION_META,
  formatKeyCodeLabel,
  getKeybindRefusal,
  normalizeKeybindMap,
  resolveKeybindCollision,
  type KeybindActionId,
  type KeybindMap,
} from '../game/input.js';
import { BIOME } from '../game/mapGen.js';
import { keepMap, keptMap, lobbyMap, mapKey, type MapData, type MapRequest } from '../game/matchMap.js';
import { MAP_SIZE } from '../engine/math.js';
import { cardGraphKey, cardGraphOf, makeCardGraph, type MapCardGraph } from './mapCardGraph.js';
import { drawWorldGraphDiagram } from './worldGraphDiagram.js';
import { EMBLEM_SVGS } from './hud.js';
import { ExpansionHud, EXPANSION_MUTATOR_DEFAULTS, type ExpansionMutators } from './expansionHud.js';
import { attachFallbackTooltip } from './popoverHelpers.js';
import { graphicsChipLabel } from './graphicsChipLabel.js';
import { normalizeMatchIntroMode, type MatchIntroMode } from './introSettings.js';
import { isFirstTimeFtuePlayer, loadFtueState } from './ftueCoach.js';
import {
  GAUNTLET_MEDALS_STORAGE_KEY,
  SIEGE_BEST_STORAGE_KEY,
  clearGauntletMedalsMemoryFallback,
  clearSiegeBestMemoryFallback,
  formatMatchHistoryBadge,
  getGauntletBestMedal,
  getSiegePersonalBest,
  loadGauntletMedals,
  loadMatchHistory,
  loadSiegePersonalBests,
  recordGauntletMedal,
  recordSiegePersonalBest,
  type GauntletMedalComparison,
  type GauntletMedalEntry,
  type GauntletMedalsStore,
  type MatchHistoryState,
  type SiegeBestComparison,
  type SiegeBestStorageLike,
  type SiegePersonalBestEntry,
  type SiegePersonalBestStore,
} from './matchHistory.js';
export {
  GAUNTLET_MEDALS_STORAGE_KEY,
  SIEGE_BEST_STORAGE_KEY,
  clearGauntletMedalsMemoryFallback,
  clearSiegeBestMemoryFallback,
  getGauntletBestMedal,
  loadGauntletMedals,
  loadSiegePersonalBests,
  recordGauntletMedal,
  recordSiegePersonalBest,
  type GauntletMedalComparison,
  type GauntletMedalEntry,
  type GauntletMedalsStore,
  type SiegeBestComparison,
  type SiegeBestStorageLike,
  type SiegePersonalBestEntry,
  type SiegePersonalBestStore,
};
import { normalizeRoomCode } from '../net/p2p.js';
import { isTeamResearchDone } from '../net/modeTelemetry.js';
import {
  reserveButtonLabels,
  setToggleLabel,
  copyTextToClipboard,
  handleRovingTabKeydown,
  setButtonPressedState,
  syncSelectedTabButton,
} from './domUtils.js';
import {
  deriveMonolithSiegeSplit,
  normalizeMonolithSlotRoles,
  setMonolithSlotRole,
  swapMonolithSlotRoles,
} from '../net/netSync.js';
import { keepTrying } from '../engine/pageLoader.js';
import { getAssetRoot } from '../engine/assetUrl.js';
import type { HdrStatus } from '../engine/renderer.js';
import { endLobbyEntrance, LobbyStage, playLobbyEntrance } from './lobbyStage.js';
import { MapMaker } from './mapMaker.js';
import { bindRovingGroup, focusFirstInteractive, syncRovingTabindex } from './frontKeyboard.js';
import { bindSettingsTabs } from './settingsTabs.js';
import { FrontViewHost, type FrontViewId } from './frontViewHost.js';
import { FrontMenuController } from './frontMenu.js';
import { legendBadge } from './legendHud.js';
import { CAMPAIGN_ENABLED } from './campaignAvailability.js';
import type { CampaignLaunchRequest, CampaignProfileStorageLike } from './frontCampaign.js';
import { FrontMultiplayerController } from './frontMultiplayer.js';
import { FrontRoomController } from './frontRoom.js';
import { FrontSetupController } from './frontSetup.js';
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
} from './frontCommanders.js';
import {
  FrontMapBrowserController,
  THEME_LABELS,
  appendMapModeRecordBadge,
  buildBattlefieldSpecs,
  type ProceduralDraftState,
} from './frontMapBrowser.js';
import { loadSkirmishSetup, parseSeedValue, skirmishSetupToOptions } from './skirmishSetupStore.js';
import {
  MODE_SETTING_FIELDS,
  describeModeSetting,
  getBriefOrLabel,
  getModeBrief,
  getModeSettingValue,
  readModeSettingButton,
  type BriefRoute,
  type LobbyBriefContext,
  type LobbyGameMode,
  type ModeSettingField,
} from './lobbyModeBriefs.js';
import type {
  BuildingDef,
  CitadelBreachPhase,
  CitadelTier,
  FactionId,
  GameModeId,
  GauntletConfig,
  GauntletLoadoutId,
  GauntletMedal,
  GauntletMedalBreakdown,
  MapMeta,
  MonolithSiegeConfig,
  MonolithSiegeDurationSec,
  MonolithSiegeSplit,
  NomadicConfig,
  NomadicDepletionRate,
  PowerDef,
  ResearchDef,
  SiegeConfig,
  SiegeDefeatRule,
  SiegeDifficulty,
  SiegePortalDef,
  SiegeRole,
  SiegeVariant,
  SimulationLike,
  SuperweaponCatalystCap,
  SuperweaponEconomyPace,
  SuperweaponRaceConfig,
  UnitDef,
  WavePlayerScoreEntry,
  WaveScoreLedger,
} from '../game/types.js';

export const normalizeSuperweaponConfig = normalizeSuperweaponRaceConfig;

export interface SavesDialogData {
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
}

export interface TwoStepSurrenderState {
  armed: boolean;
  confirmed: boolean;
  remainingMs: number;
}

export interface TwoStepSurrenderController {
  trigger: () => boolean;
  cancel: () => void;
  getState: () => TwoStepSurrenderState;
}

export function createTwoStepSurrenderController({
  durationMs = 3000,
  tickMs = 250,
  onConfirm,
  onStateChange,
}: {
  durationMs?: number;
  tickMs?: number;
  onConfirm?: () => void;
  onStateChange?: (state: TwoStepSurrenderState) => void;
} = {}): TwoStepSurrenderController {
  let armed = false;
  let confirmed = false;
  let remainingMs = 0;
  let expiryTimer: ReturnType<typeof setTimeout> | null = null;
  let countdownInterval: ReturnType<typeof setInterval> | null = null;
  let deadlineMs = 0;

  const clearTimers = (): void => {
    if (expiryTimer !== null) {
      clearTimeout(expiryTimer);
      expiryTimer = null;
    }
    if (countdownInterval !== null) {
      clearInterval(countdownInterval);
      countdownInterval = null;
    }
  };

  const emit = (): void => {
    onStateChange?.({ armed, confirmed, remainingMs });
  };

  const cancel = (): void => {
    clearTimers();
    const changed = armed || confirmed || remainingMs !== 0;
    armed = false;
    confirmed = false;
    remainingMs = 0;
    deadlineMs = 0;
    if (changed) emit();
  };

  const trigger = (): boolean => {
    if (confirmed) return false;
    if (!armed) {
      clearTimers();
      armed = true;
      remainingMs = Math.max(100, durationMs);
      deadlineMs = Date.now() + remainingMs;
      emit();
      const step = Math.max(50, Math.min(tickMs, remainingMs));
      countdownInterval = setInterval(() => {
        if (!armed) return;
        const left = Math.max(0, deadlineMs - Date.now());
        remainingMs = left;
        emit();
      }, step);
      expiryTimer = setTimeout(() => {
        clearTimers();
        armed = false;
        remainingMs = 0;
        deadlineMs = 0;
        emit();
      }, remainingMs);
      return false;
    }
    clearTimers();
    armed = false;
    confirmed = true;
    remainingMs = 0;
    deadlineMs = 0;
    emit();
    onConfirm?.();
    return true;
  };

  return {
    trigger,
    cancel,
    getState: () => ({ armed, confirmed, remainingMs }),
  };
}

export interface DebriefRawStats {
  duration?: number;
  creditsHarvested?: number;
  unitsTrained?: number;
  enemiesDestroyed?: number;
  buildingsBuilt?: number;
  unitsLost?: number;
}

export interface DebriefStatCell {
  label: string;
  value: string;
  sub: string;
  tone: 'default' | 'amber' | 'lime' | 'vermilion';
  badge?: string;
}

export interface SiegeEndgameStats {
  mapId?: string;
  wavesCleared: number;
  targetWaves?: number | null;
  survivalTimeSec: number;
  score: number;
  bossesDestroyed: number;
  unitsKilled: number;
  wreckageReclaimed: number;
  earlyClearBonus?: number;
  peakIncomePerMin?: number;
  variant?: string;
  difficulty?: string;
  ledger?: WaveScoreLedger | null;
}

export function computeSiegeDebriefStats(
  siegeStats: SiegeEndgameStats,
  bestInfo?: SiegeBestComparison | null
): DebriefStatCell[] {
  const waves = Math.max(0, Math.floor(Number(siegeStats.wavesCleared) || 0));
  const target = siegeStats.targetWaves ?? null;
  const survivalSec = Math.max(0, Number(siegeStats.survivalTimeSec) || 0);
  const score = Math.max(0, Math.round(Number(siegeStats.score) || 0));
  const bosses = Math.max(0, Math.floor(Number(siegeStats.bossesDestroyed) || 0));
  const kills = Math.max(0, Math.floor(Number(siegeStats.unitsKilled) || 0));
  const wreckage = Math.max(0, Math.round(Number(siegeStats.wreckageReclaimed) || 0));
  const earlyBonus = Math.max(0, Math.round(Number(siegeStats.earlyClearBonus) || 0));
  const isNewBest = Boolean(bestInfo?.isNewBest);
  const bestScore = Math.max(score, bestInfo?.bestScore ?? score);
  const scoreStr = formatNumber(score);
  const bestScoreStr = formatNumber(bestScore);
  const killsStr = formatNumber(kills);
  const earlyBonusStr = formatNumber(earlyBonus);
  const wreckageStr = formatNumber(wreckage);

  return [
    {
      label: t('uiFront.debrief.siege.wavesCleared', undefined, 'WAVES CLEARED'),
      value: target != null ? `${waves} / ${target}` : String(waves),
      sub:
        target != null
          ? t('uiFront.debrief.siege.holdoutTarget', { target }, `HOLDOUT TARGET ${target}`)
          : t('uiFront.debrief.siege.endlessEscalation', undefined, 'ENDLESS ESCALATION'),
      tone: 'lime',
    },
    {
      label: t('uiFront.debrief.siege.survivalTime', undefined, 'SURVIVAL TIME'),
      value: formatClock(survivalSec),
      sub: siegeStats.peakIncomePerMin
        ? t(
            'uiFront.debrief.siege.peakPerMin',
            { rate: formatNumber(Math.round(siegeStats.peakIncomePerMin)) },
            `PEAK ${formatNumber(Math.round(siegeStats.peakIncomePerMin))} / MIN`
          )
        : t(
            'uiFront.debrief.ticksCount',
            { ticks: formatNumber(Math.round(survivalSec * 20)) },
            `${formatNumber(Math.round(survivalSec * 20))} TICKS`
          ),
      tone: 'default',
    },
    {
      label: t('uiFront.debrief.siege.finalScore', undefined, 'FINAL SCORE'),
      value: scoreStr,
      sub: isNewBest
        ? t('uiFront.debrief.siege.personalRecord', undefined, 'PERSONAL RECORD')
        : t('uiFront.debrief.siege.bestScore', { score: bestScoreStr }, `BEST ${bestScoreStr}`),
      tone: 'amber',
      ...(isNewBest ? { badge: t('uiFront.debrief.siege.newBest', undefined, 'NEW BEST') } : {}),
    },
    {
      label: t('uiFront.debrief.siege.bossesDestroyed', undefined, 'BOSSES DESTROYED'),
      value: String(bosses),
      sub: tPlural(
        'uiFront.debrief.siege.leviathansFelled',
        bosses,
        { count: bosses },
        bosses === 1 ? 'LEVIATHAN FELLED' : 'LEVIATHANS FELLED'
      ),
      tone: bosses > 0 ? 'amber' : 'default',
    },
    {
      label: t('uiFront.debrief.siege.unitsKilled', undefined, 'UNITS KILLED'),
      value: killsStr,
      sub:
        earlyBonus > 0
          ? t('uiFront.debrief.siege.earlyClearBonus', { bonus: earlyBonusStr }, `+${earlyBonusStr} EARLY CLEAR`)
          : t('uiFront.debrief.siege.hostilesEliminated', undefined, 'HOSTILES ELIMINATED'),
      tone: 'lime',
    },
    {
      label: t('uiFront.debrief.siege.wreckageReclaimed', undefined, 'WRECKAGE RECLAIMED'),
      value: wreckageStr,
      sub: t('uiFront.debrief.siege.alloySalvaged', undefined, 'ALLOY SALVAGED'),
      tone: 'default',
    },
  ];
}

export interface MonolithSiegeEndgameStats {
  role: SiegeRole | 'observer';
  victory: boolean;
  victoryReason: string | null;
  elapsedSec: number;
  siegeDurationSec: number;
  clockRemainingSec: number;
  reliefArrived: boolean;
  citadelTier: CitadelTier;
  citadelHpRemaining: number;
  citadelMaxHp: number;
  citadelHpPct: number;
  outerBaileyStanding: number;
  outerBaileyTotal: number;
  innerKeepStanding: number;
  innerKeepTotal: number;
  phase: CitadelBreachPhase;
  firstOuterBreachAtSec: number | null;
  firstInnerBreachAtSec: number | null;
}

const MONOLITH_PHASE_LABELS: Record<CitadelBreachPhase, string> = {
  intact: 'INTACT',
  outer_bailey: 'OUTER BREACH',
  inner_keep: 'INNER KEEP',
  collapsed: 'COLLAPSED',
};

export function computeMonolithSiegeDebriefStats(
  msStats: MonolithSiegeEndgameStats,
  rawStats?: DebriefRawStats
): DebriefStatCell[] {
  const elapsedSec = Math.max(0, Number(msStats.elapsedSec) || 0);
  const durationSec = Math.max(60, Number(msStats.siegeDurationSec) || 1200);
  const hpRem = Math.max(0, Math.round(Number(msStats.citadelHpRemaining) || 0));
  const hpMax = Math.max(1, Math.round(Number(msStats.citadelMaxHp) || 1));
  const hpPct = Math.max(0, Math.min(100, Math.round((Number(msStats.citadelHpPct) || 0) * 100)));
  const isDefender = msStats.role === 'defender';
  const roleLabel =
    msStats.role === 'observer'
      ? t('uiFront.debrief.monolith.roleObserver', undefined, 'OBSERVER')
      : isDefender
        ? t('uiFront.debrief.monolith.roleDefender', undefined, 'DEFENDER')
        : t('uiFront.debrief.monolith.roleAttacker', undefined, 'ATTACKER');
  const tierLabel =
    msStats.citadelTier === 'fortified'
      ? t('uiFront.setup.val.monolith-tier.fortified', undefined, 'FORTIFIED')
      : t('uiFront.setup.val.monolith-tier.standard', undefined, 'STANDARD');
  const durationMins = Math.round(durationSec / 60);

  const timeLabel = isDefender
    ? t('uiFront.debrief.monolith.timeHeld', undefined, 'TIME HELD')
    : msStats.phase === 'collapsed' || msStats.victoryReason === 'citadel_fallen'
      ? t('uiFront.debrief.monolith.timeToBreach', undefined, 'TIME TO BREACH')
      : t('uiFront.debrief.monolith.siegeTime', undefined, 'SIEGE TIME');
  const timeSub = msStats.reliefArrived
    ? t('uiFront.debrief.monolith.reliefArrived', undefined, 'ORBITAL RELIEF ARRIVED')
    : msStats.firstOuterBreachAtSec !== null
      ? t(
          'uiFront.debrief.monolith.outerBreachAt',
          { clock: formatClock(msStats.firstOuterBreachAtSec) },
          `OUTER BREACH ${formatClock(msStats.firstOuterBreachAtSec)}`
        )
      : t(
          'uiFront.debrief.monolith.clockLeft',
          { clock: formatClock(msStats.clockRemainingSec) },
          `CLOCK ${formatClock(msStats.clockRemainingSec)} LEFT`
        );

  const kills = Math.max(0, Math.round(Number(rawStats?.enemiesDestroyed) || 0));
  const lost = Math.max(0, Math.round(Number(rawStats?.unitsLost) || 0));
  const credits = Math.max(0, Math.round(Number(rawStats?.creditsHarvested) || 0));
  const trained = Math.max(0, Math.round(Number(rawStats?.unitsTrained) || 0));
  const hpRemStr = formatNumber(hpRem);
  const hpMaxStr = formatNumber(hpMax);
  const killsStr = formatNumber(kills);
  const lostStr = formatNumber(lost);
  const creditsStr = formatNumber(credits);
  const trainedStr = formatNumber(trained);

  return [
    {
      label: t('uiFront.debrief.monolith.roleLabel', undefined, 'ROLE'),
      value: roleLabel,
      sub: t(
        'uiFront.debrief.monolith.citadelMeta',
        { tier: tierLabel, mins: durationMins },
        `${tierLabel} CITADEL · ${durationMins}M`
      ),
      tone: isDefender ? 'lime' : 'amber',
    },
    {
      label: timeLabel,
      value: formatClock(elapsedSec),
      sub: timeSub,
      tone: msStats.victory ? 'lime' : 'vermilion',
    },
    {
      label: t('uiFront.debrief.monolith.citadelHp', undefined, 'CITADEL HP REMAINING'),
      value: `${hpPct}%`,
      sub: t('uiFront.debrief.monolith.hpRatio', { rem: hpRemStr, max: hpMaxStr }, `${hpRemStr} / ${hpMaxStr} HP`),
      tone: hpPct >= 60 ? 'lime' : hpPct > 0 ? 'amber' : 'vermilion',
    },
    {
      label: t('uiFront.debrief.monolith.breachPhase', undefined, 'BREACH PHASE'),
      value: t(
        `uiFront.debrief.monolith.phase.${msStats.phase}`,
        undefined,
        MONOLITH_PHASE_LABELS[msStats.phase] || 'INTACT'
      ),
      sub: t(
        'uiFront.debrief.monolith.baileyKeep',
        {
          outerStanding: msStats.outerBaileyStanding,
          outerTotal: msStats.outerBaileyTotal,
          keepStanding: msStats.innerKeepStanding,
          keepTotal: msStats.innerKeepTotal,
        },
        `OUTER ${msStats.outerBaileyStanding}/${msStats.outerBaileyTotal} · KEEP ${msStats.innerKeepStanding}/${msStats.innerKeepTotal}`
      ),
      tone: msStats.phase === 'collapsed' ? 'vermilion' : msStats.phase === 'intact' ? 'lime' : 'amber',
    },
    {
      label: t('uiFront.debrief.enemiesDestroyed', undefined, 'ENEMIES DESTROYED'),
      value: killsStr,
      sub: t('uiFront.debrief.monolith.unitsLost', { count: lostStr }, `UNITS LOST ${lostStr}`),
      tone: 'default',
    },
    {
      label: t('uiFront.debrief.monolith.vitrixHarvested', undefined, 'VITRIX HARVESTED'),
      value: creditsStr,
      sub: t('uiFront.debrief.monolith.unitsTrained', { count: trainedStr }, `${trainedStr} UNITS TRAINED`),
      tone: 'default',
    },
  ];
}

export type GauntletDifficulty = 'standard' | 'hard' | 'brutal';
export type GauntletOperationId = 'gauntlet_blackout' | 'gauntlet_cryo_pass' | 'gauntlet_causeway';

const GAUNTLET_DIFFICULTY_LABELS: Record<string, string> = {
  standard: 'Standard',
  hard: 'Hard',
  brutal: 'Brutal',
};

export const GAUNTLET_OPERATION_ORDER: readonly GauntletOperationId[] = [
  'gauntlet_blackout',
  'gauntlet_cryo_pass',
  'gauntlet_causeway',
];

export interface GauntletEndgameStats {
  operationId: GauntletOperationId | string;
  operationName?: string;
  loadout: GauntletLoadoutId;
  difficulty: GauntletDifficulty;
  victory: boolean;
  medal: GauntletMedal | null;
  medalBreakdown?: GauntletMedalBreakdown | null;
  elapsedSec: number;
  squadAlive: number;
  squadInitial: number;
  preservationPct: number;
  parGoldSec?: number;
  primaryCompleted: number;
  primaryTotal: number;
  secondaryCompleted: number;
  secondaryTotal: number;
  checkpointsClaimed: number;
  checkpointsTotal: number;
  score: number;
  nextOperationId?: GauntletOperationId | null;
  nextOperationName?: string | null;
}

export function getNextGauntletOperationId(opId: string): GauntletOperationId | null {
  const idx = GAUNTLET_OPERATION_ORDER.indexOf(opId as GauntletOperationId);
  if (idx < 0 || idx + 1 >= GAUNTLET_OPERATION_ORDER.length) return null;
  return GAUNTLET_OPERATION_ORDER[idx + 1];
}

export function buildNextGauntletOperationOptions<T extends Record<string, any>>(
  currentOpts: T,
  nextOperationId: GauntletOperationId
): T {
  const nextCfg = normalizeGauntletConfig({
    ...(currentOpts?.gauntletConfig || {}),
    operationId: nextOperationId,
  });
  return {
    ...currentOpts,
    gameMode: 'tactical_gauntlet',
    mapId: nextOperationId,
    map: nextOperationId,
    gauntletConfig: nextCfg,
  };
}

export function computeGauntletDebriefStats(
  gStats: GauntletEndgameStats,
  medalComp?: GauntletMedalComparison
): DebriefStatCell[] {
  const noneLabel = t('uiFront.debrief.gauntlet.medalNone', undefined, 'NONE');
  const medalUpper = gStats.medal
    ? t(`uiFront.medal.${gStats.medal}`, undefined, gStats.medal.toUpperCase())
    : noneLabel;
  const bestMedalUpper = medalComp?.bestMedal
    ? t(`uiFront.medal.${medalComp.bestMedal}`, undefined, medalComp.bestMedal.toUpperCase())
    : noneLabel;
  const medalTone: DebriefStatCell['tone'] =
    gStats.medal === 'gold'
      ? 'lime'
      : gStats.medal === 'silver'
        ? 'default'
        : gStats.medal === 'bronze'
          ? 'amber'
          : 'vermilion';
  const badge =
    medalComp?.isNewBest && gStats.victory ? t('uiFront.debrief.gauntlet.newMedal', undefined, 'NEW MEDAL') : undefined;
  const parGoldSec = Math.round(
    Number(gStats.parGoldSec || TACTICAL_GAUNTLET_CONFIG.defaults.medalThresholds.goldMaxTimeSec || 420)
  );
  const loadoutFallback = getGauntletLoadoutSpec(gStats.loadout).name;
  const loadoutLabel = t(`modes.gauntlet.loadout.${gStats.loadout}.name`, undefined, loadoutFallback).toUpperCase();
  const diffKey = String(gStats.difficulty || 'standard');
  const diffLabel = t(`modes.siege.difficulty.${diffKey}.label`, undefined, diffKey).toUpperCase();
  const presPct = Math.max(0, Math.min(100, Math.round(Number(gStats.preservationPct) || 0)));
  const scoreStr = formatNumber(Math.max(0, Math.round(gStats.score)));
  const opFallback = String(gStats.operationName || MAPS[gStats.operationId]?.shortName || gStats.operationId);
  const opTitle = (
    gStats.operationName ? gStats.operationName : getLocalizedMapName(String(gStats.operationId), opFallback)
  ).toUpperCase();
  const nextOpTitle = gStats.nextOperationName ? gStats.nextOperationName.toUpperCase() : null;

  return [
    {
      label: t('uiFront.debrief.gauntlet.operationMedal', undefined, 'OPERATION MEDAL'),
      value: gStats.victory ? medalUpper : t('uiFront.debrief.gauntlet.failed', undefined, 'FAILED'),
      sub: gStats.victory
        ? `${loadoutLabel} · ${diffLabel}`
        : t('uiFront.debrief.gauntlet.bestMedal', { medal: bestMedalUpper }, `BEST: ${bestMedalUpper}`),
      tone: gStats.victory ? medalTone : 'vermilion',
      badge,
    },
    {
      label: t('uiFront.debrief.gauntlet.completionTime', undefined, 'COMPLETION TIME'),
      value: formatClock(gStats.elapsedSec),
      sub: t(
        'uiFront.debrief.gauntlet.goldPar',
        { clock: formatClock(parGoldSec) },
        `GOLD PAR ${formatClock(parGoldSec)}`
      ),
      tone: gStats.victory && gStats.elapsedSec <= parGoldSec ? 'lime' : gStats.victory ? 'default' : 'vermilion',
    },
    {
      label: t('uiFront.debrief.gauntlet.squadPreserved', undefined, 'SQUAD PRESERVED'),
      value: `${presPct}%`,
      sub: t(
        'uiFront.debrief.gauntlet.operativesRatio',
        { alive: gStats.squadAlive, total: Math.max(1, gStats.squadInitial) },
        `${gStats.squadAlive} / ${Math.max(1, gStats.squadInitial)} OPERATIVES`
      ),
      tone: presPct >= 85 ? 'lime' : presPct >= 50 ? 'amber' : 'vermilion',
    },
    {
      label: t('uiFront.debrief.gauntlet.secondaryPuzzles', undefined, 'SECONDARY PUZZLES'),
      value: `${gStats.secondaryCompleted} / ${gStats.secondaryTotal}`,
      sub: t(
        'uiFront.debrief.gauntlet.primaryRatio',
        { completed: gStats.primaryCompleted, total: gStats.primaryTotal },
        `PRIMARY ${gStats.primaryCompleted} / ${gStats.primaryTotal}`
      ),
      tone: gStats.secondaryTotal > 0 && gStats.secondaryCompleted >= gStats.secondaryTotal ? 'lime' : 'default',
    },
    {
      label: t('uiFront.debrief.gauntlet.checkpoints', undefined, 'CHECKPOINTS'),
      value: `${gStats.checkpointsClaimed} / ${Math.max(0, gStats.checkpointsTotal)}`,
      sub: t('uiFront.debrief.gauntlet.score', { score: scoreStr }, `SCORE ${scoreStr}`),
      tone: 'default',
    },
    {
      label: t('uiFront.debrief.gauntlet.operation', undefined, 'OPERATION'),
      value: opTitle,
      sub: nextOpTitle
        ? t('uiFront.debrief.gauntlet.nextOp', { name: nextOpTitle }, `NEXT: ${nextOpTitle}`)
        : t('uiFront.debrief.gauntlet.finalOp', undefined, 'FINAL OPERATION'),
      tone: 'default',
    },
  ];
}

export function buildSwapSidesRematchOptions<T extends Record<string, any>>(currentOpts: T): T {
  const srcSlots: Array<{ slotIndex: number; siegeRole?: SiegeRole; allianceTeam?: number; [key: string]: unknown }> =
    Array.isArray(currentOpts?.slots)
      ? currentOpts.slots.map((s: Record<string, any>, idx: number) => ({
          ...s,
          slotIndex: Number(s?.slotIndex ?? idx),
        }))
      : [
          { slotIndex: 0, isHuman: true, siegeRole: 'defender' as SiegeRole, allianceTeam: 1 },
          { slotIndex: 1, isHuman: false, siegeRole: 'attacker' as SiegeRole, allianceTeam: 2 },
        ];
  swapMonolithSlotRoles(srcSlots);
  return {
    ...currentOpts,
    gameMode: 'monolith_siege',
    slots: srcSlots,
  };
}

export interface SiegeCoopBreakdownRow {
  teamId: number;
  label: string;
  tone: 'is-player' | 'is-human' | 'is-ally';
  kills: number;
  bossesKilled: number;
  damageDealt: number;
  wreckageReclaimed: number;
  score: number;
}

export function getSiegeCoopBreakdownRows(
  ledger: WaveScoreLedger | null | undefined,
  teams: readonly DebriefTeam[],
  localTeam: number
): SiegeCoopBreakdownRow[] {
  const perTeam = ledger?.perTeam || {};
  const defenders = teams.filter((t) => !t.isWaveDirector);
  const seen = new Set<number>();
  const rows: SiegeCoopBreakdownRow[] = [];

  const pushEntry = (teamObj: DebriefTeam | null, teamId: number, entry?: WavePlayerScoreEntry) => {
    if (seen.has(teamId)) return;
    seen.add(teamId);
    const facLabel = teamObj?.faction
      ? getLocalizedFactionShort(
          teamObj.faction,
          FACTIONS[teamObj.faction as FactionId]?.shortName || teamObj.faction
        ).toUpperCase()
      : t('uiFront.debrief.monolith.roleDefender', undefined, 'DEFENDER');
    const callsign = String(teamObj?.callsign || '').trim();
    const who =
      teamId === localTeam
        ? t('uiFront.commanders.role.you', undefined, 'YOU')
        : teamObj?.isHuman
          ? (callsign || t('uiFront.debrief.commanderNum', { n: teamId + 1 }, `COMMANDER ${teamId + 1}`)).toUpperCase()
          : t('uiFront.debrief.allyAiNum', { n: teamId + 1 }, `ALLY AI ${teamId + 1}`);
    const tone: SiegeCoopBreakdownRow['tone'] =
      teamId === localTeam ? 'is-player' : teamObj?.isHuman ? 'is-human' : 'is-ally';
    rows.push({
      teamId,
      label: `${who} · ${facLabel}`,
      tone,
      kills: Math.max(0, Math.floor(entry?.kills ?? 0)),
      bossesKilled: Math.max(0, Math.floor(entry?.bossesKilled ?? 0)),
      damageDealt: Math.max(0, Math.round(entry?.damageDealt ?? 0)),
      wreckageReclaimed: Math.max(0, Math.round(entry?.wreckageReclaimed ?? 0)),
      score: Math.max(0, Math.round(entry?.score ?? 0)),
    });
  };

  for (const t of defenders) {
    pushEntry(t, t.id, perTeam[t.id]);
  }
  for (const [k, v] of Object.entries(perTeam)) {
    const tid = Number(k);
    if (!Number.isFinite(tid)) continue;
    const tObj = teams.find((t) => t.id === tid) || null;
    if (tObj?.isWaveDirector) continue;
    pushEntry(tObj, tid, v);
  }
  return rows;
}

export function computeDebriefStats(raw: DebriefRawStats = {}): DebriefStatCell[] {
  const duration = Number.isFinite(Number(raw.duration)) && Number(raw.duration) > 0 ? Number(raw.duration) : 0;
  const credits =
    Number.isFinite(Number(raw.creditsHarvested)) && Number(raw.creditsHarvested) > 0
      ? Number(raw.creditsHarvested)
      : 0;
  const trained =
    Number.isFinite(Number(raw.unitsTrained)) && Number(raw.unitsTrained) > 0 ? Number(raw.unitsTrained) : 0;
  const destroyed =
    Number.isFinite(Number(raw.enemiesDestroyed)) && Number(raw.enemiesDestroyed) > 0
      ? Number(raw.enemiesDestroyed)
      : 0;
  const built =
    Number.isFinite(Number(raw.buildingsBuilt)) && Number(raw.buildingsBuilt) > 0 ? Number(raw.buildingsBuilt) : 0;
  const lost = Number.isFinite(Number(raw.unitsLost)) && Number(raw.unitsLost) > 0 ? Number(raw.unitsLost) : 0;

  const ticks = Math.round(duration * 20);
  const minutes = duration > 0 ? duration / 60 : 0;

  const ticksStr = formatNumber(ticks);
  const creditsStr = formatCredits(Math.round(credits));
  const creditsPerMinStr = minutes > 0 ? formatCredits(Math.round(credits / minutes)) : '';

  return [
    {
      label: t('uiFront.debrief.duration', undefined, 'DURATION'),
      value: formatClock(duration),
      sub: duration > 0 ? t('uiFront.debrief.ticksCount', { ticks: ticksStr }, `${ticksStr} TICKS`) : '—',
      tone: 'default',
    },
    {
      label: t('uiFront.debrief.creditsHarvested', undefined, 'CREDITS HARVESTED'),
      value: creditsStr,
      sub: minutes > 0 ? t('uiFront.debrief.perMin', { value: creditsPerMinStr }, `${creditsPerMinStr} / MIN`) : '—',
      tone: 'amber',
    },
    {
      label: t('uiFront.debrief.unitsTrained', undefined, 'UNITS TRAINED'),
      value: String(Math.round(trained)),
      sub:
        minutes > 0
          ? t(
              'uiFront.debrief.perMin',
              { value: (trained / minutes).toFixed(1) },
              `${(trained / minutes).toFixed(1)} / MIN`
            )
          : '—',
      tone: 'default',
    },
    {
      label: t('uiFront.debrief.enemiesDestroyed', undefined, 'ENEMIES DESTROYED'),
      value: String(Math.round(destroyed)),
      sub:
        lost > 0
          ? t(
              'uiFront.debrief.tradeRatio',
              { ratio: (destroyed / lost).toFixed(1) },
              `${(destroyed / lost).toFixed(1)} : 1 TRADE`
            )
          : '—',
      tone: 'lime',
    },
    {
      label: t('uiFront.debrief.structuresBuilt', undefined, 'STRUCTURES BUILT'),
      value: String(Math.round(built)),
      sub:
        minutes > 0
          ? t(
              'uiFront.debrief.perMin',
              { value: (built / minutes).toFixed(1) },
              `${(built / minutes).toFixed(1)} / MIN`
            )
          : '—',
      tone: 'default',
    },
    {
      label: t('uiFront.debrief.lossesSustained', undefined, 'LOSSES SUSTAINED'),
      value: String(Math.round(lost)),
      sub:
        trained > 0
          ? t(
              'uiFront.debrief.pctOfTrained',
              { pct: Math.round((lost / trained) * 100) },
              `${Math.round((lost / trained) * 100)}% OF TRAINED`
            )
          : '—',
      tone: 'vermilion',
    },
  ];
}

export interface DebriefTeam {
  id: number;
  faction?: string;
  allianceTeam?: number;
  isHuman?: boolean;
  isWaveDirector?: boolean;
  siegeRole?: SiegeRole;
  defeated?: boolean;
  callsign?: string | null;
}

/**
 * One debrief chip per team (#142): the local team is `YOU`, other humans by callsign,
 * AI teams by number. Labels are plain text; the caller writes them with textContent.
 */
export function getDebriefTeamRows(
  teams: readonly DebriefTeam[],
  localTeam: number
): Array<{ id: number; label: string; tone: 'is-player' | 'is-human' | 'is-hostile' }> {
  return teams.map((team) => {
    if (team.isWaveDirector) {
      return {
        id: team.id,
        label: t('uiFront.debrief.waveDirector', undefined, 'WAVE DIRECTOR · HOSTILE ASSAULT'),
        tone: 'is-hostile',
      };
    }
    const roleTag =
      team.siegeRole === 'defender'
        ? t('uiFront.debrief.roleDefTag', undefined, ' [DEF]')
        : team.siegeRole === 'attacker'
          ? t('uiFront.debrief.roleAtkTag', undefined, ' [ATK]')
          : '';
    const facLabel = team.faction
      ? getLocalizedFactionName(team.faction, FACTIONS[team.faction as FactionId]?.name || team.faction).toUpperCase()
      : t('uiFront.debrief.commandDefault', undefined, 'COMMAND');
    if (team.id === localTeam) {
      return {
        id: team.id,
        label: `${t('uiFront.commanders.role.you', undefined, 'YOU')}${roleTag} · ${facLabel}`,
        tone: 'is-player',
      };
    }
    if (team.isHuman) {
      const name =
        String(team.callsign || '').trim() ||
        t('uiFront.debrief.commanderNum', { n: team.id + 1 }, `COMMANDER ${team.id + 1}`);
      return { id: team.id, label: `${name.toUpperCase()}${roleTag} · ${facLabel}`, tone: 'is-human' };
    }
    const aiLabel = t('uiFront.debrief.aiCommanderNum', { n: team.id + 1 }, `AI COMMANDER ${team.id + 1}`);
    return { id: team.id, label: `${aiLabel}${roleTag} · ${facLabel}`, tone: 'is-hostile' };
  });
}

/** The menu's surrender item shows in a live match with a team to surrender (not replay playback). */
export function isCommandMenuSurrenderShown(hasActiveMatch: boolean, canSurrender: boolean): boolean {
  return Boolean(hasActiveMatch && canSurrender);
}

/** Every state a tech tree node can show, in legend order (#139). */
export const TECH_NODE_STATUSES = ['owned', 'done', 'placing', 'active-q', 'available', 'locked'] as const;
export type TechNodeStatus = (typeof TECH_NODE_STATUSES)[number];

/** A tech node's state and tag: owned structures, done research, placing, building, available, locked. */
export function getTechNodeStatus(input: {
  kind: string;
  prereqsMet: boolean;
  owned: boolean;
  placing: boolean;
  queued: boolean;
  researchDone: boolean;
}): { status: TechNodeStatus; label: string } {
  if (input.kind === 'building') {
    if (input.owned) return { status: 'owned', label: t('uiFront.tech.status.online', undefined, 'ONLINE') };
    if (input.placing) return { status: 'placing', label: t('uiFront.tech.status.placing', undefined, 'PLACING') };
    if (input.queued) return { status: 'active-q', label: t('uiFront.tech.status.building', undefined, 'BUILDING') };
    if (input.prereqsMet) return { status: 'available', label: t('uiFront.tech.status.build', undefined, 'BUILD') };
    return { status: 'locked', label: t('uiFront.tech.status.locked', undefined, 'LOCKED') };
  }
  if (input.kind === 'research') {
    if (input.researchDone) return { status: 'done', label: t('uiFront.tech.status.done', undefined, 'DONE ✓') };
    if (input.queued)
      return { status: 'active-q', label: t('uiFront.tech.status.researching', undefined, 'RESEARCHING') };
    if (input.prereqsMet)
      return { status: 'available', label: t('uiFront.tech.status.research', undefined, 'RESEARCH') };
    return { status: 'locked', label: t('uiFront.tech.status.locked', undefined, 'LOCKED') };
  }
  return input.prereqsMet
    ? { status: 'owned', label: t('uiFront.tech.status.unlocked', undefined, 'UNLOCKED') }
    : { status: 'locked', label: t('uiFront.tech.status.locked', undefined, 'LOCKED') };
}

export interface ManualHotkeyEntry {
  category: 'SELECT' | 'ORDERS' | 'CAMERA' | 'GROUPS' | 'SYSTEM';
  keys: readonly string[];
  desc: string;
}

export const MANUAL_HOTKEYS: readonly ManualHotkeyEntry[] = [
  { category: 'SELECT', keys: ['Left-Click', 'Drag'], desc: 'Select unit, building, or marquee box' },
  { category: 'SELECT', keys: ['Double-Click'], desc: 'Select all visible units of same type' },
  { category: 'SELECT', keys: ['Shift + Click'], desc: 'Add or remove from selection' },
  { category: 'ORDERS', keys: ['Right-Click'], desc: 'Smart Order: Move / Attack / Capture / Harvest / Rally' },
  { category: 'ORDERS', keys: ['Shift + Right-Click'], desc: 'Queue waypoints (Move / Attack-Move / Patrol / Gather)' },
  { category: 'ORDERS', keys: ['Shift + Build Click'], desc: 'Queue 5× Droids or Vehicles' },
  { category: 'CAMERA', keys: ['W A S D', 'Arrows'], desc: 'Pan tactical camera (or Middle-Mouse drag)' },
  { category: 'CAMERA', keys: ['Wheel', 'Q E', 'R'], desc: 'Zoom height / Nudge yaw ±20° / Reset yaw' },
  {
    category: 'GROUPS',
    keys: ['1–9', 'Ctrl', 'Shift', 'Alt'],
    desc: 'Recall (2× center) / Assign / Add / Steal control group',
  },
  {
    category: 'GROUPS',
    keys: ['F', 'F2'],
    desc: 'Select all combat units (Army)',
  },
  {
    category: 'CAMERA',
    keys: ['?', 'F1–F4', 'Ctrl+F1–F4'],
    desc: 'Open Field Manual (? / F1) or jump/save camera bookmarks',
  },
  { category: 'GROUPS', keys: ['.', ','], desc: 'Cycle idle workers / Cycle idle combat units' },
  {
    category: 'ORDERS',
    keys: ['G', 'Z', 'U', 'X', 'V', 'C'],
    desc: 'Attack-Move / Stop / Pack or Deploy MCV / EMP / Sat-Scan / Catalyst',
  },
  {
    category: 'ORDERS',
    keys: ['J', 'L', 'Y', 'K'],
    desc: 'Spring Sleeper / Compound Lockdown / Advance Wonder / Sabotage Facility',
  },
  {
    category: 'SYSTEM',
    keys: ['I', '⇧I', 'T', 'H', 'Esc'],
    desc: 'Harvester / Salvage Crawler / Tech Tree / Home Yard / Cancel',
  },
  { category: 'SYSTEM', keys: ['` (Voice ON)', 'MIC'], desc: 'Push-to-talk local Voice Commander' },
  { category: 'SYSTEM', keys: ['Enter'], desc: 'Open chat / Send message' },
  {
    category: 'SYSTEM',
    keys: ['Space', 'P', 'B', 'M', 'N', 'O', ';'],
    desc: 'Pause (Mutes Music) / Pause / Jump Alert / Mute SFX / Mute Music / Settings / Debug',
  },
  { category: 'SELECT', keys: ['Double-Click', 'Esc'], desc: 'On open ground: Clear selection' },
];

/** MANUAL_HOTKEYS with the power, unit and building names of one faction (#125, #140). */
export function getManualHotkeys(factionId: string, keybinds?: Partial<KeybindMap> | null): ManualHotkeyEntry[] {
  const fac = factionId || 'ironbloom';
  const kbMap = keybinds ? normalizeKeybindMap(keybinds) : null;
  const kb = (action: KeybindActionId): string => formatKeyCodeLabel((kbMap || DEFAULT_KEYBINDS)[action]);
  const pShort = (id: 'emp_shockwave' | 'recon_sweep' | 'catalyst_strike'): string =>
    formatEntityDisplayName('power', id, fac, { short: true });
  return MANUAL_HOTKEYS.map((entry, idx) => {
    const keys = entry.keys.join(' ');
    const baseDesc = t(`uiFront.manual.hotkey.${idx}`, undefined, entry.desc);
    if (keys === 'Wheel Q E R' && kbMap) {
      return {
        ...entry,
        keys: ['Wheel', `${kb('yawLeft')} ${kb('yawRight')}`, kb('yawReset')],
        desc: baseDesc,
      };
    }
    if (keys === '. ,' && kbMap) {
      return {
        ...entry,
        keys: [kb('idleWorker'), kb('idleCombat')],
        desc: baseDesc,
      };
    }
    if (keys === 'G Z U X V C') {
      const mcv = formatEntityDisplayName('unit', 'mcv', fac, { short: true });
      const emp = pShort('emp_shockwave');
      const recon = pShort('recon_sweep');
      const cat = pShort('catalyst_strike');
      return {
        ...entry,
        keys: kbMap
          ? [kb('attackMove'), kb('stop'), kb('packDeploy'), kb('powerEmp'), kb('powerRecon'), kb('powerCatalyst')]
          : entry.keys,
        desc: t(
          'uiFront.manual.hotkey.ordersPowers',
          { mcv, emp, recon, catalyst: cat },
          `Attack-Move / Stop / Pack or Deploy ${mcv} / ${emp} / ${recon} / ${cat}`
        ),
      };
    }
    if (keys === 'J L Y K' && kbMap) {
      return {
        ...entry,
        keys: [kb('springSleeper'), kb('compoundLockdown'), kb('advanceWonder'), kb('sabotageFactory')],
        desc: baseDesc,
      };
    }
    if (keys === 'F F2' && kbMap) {
      return { ...entry, keys: [kb('selectAllArmy'), 'F2'], desc: baseDesc };
    }
    if (keys === 'Enter' && kbMap) {
      return { ...entry, keys: [kb('chat')], desc: baseDesc };
    }
    if (keys === 'I ⇧I T H Esc') {
      const harv = formatEntityDisplayName('unit', 'harvester', fac);
      const salv = formatEntityDisplayName('unit', 'salvager', fac);
      const yard = formatEntityDisplayName('building', 'yard', fac, { short: true });
      return {
        ...entry,
        keys: kbMap ? [kb('harvester'), `⇧${kb('harvester')}`, kb('techTree'), kb('homeYard'), 'Esc'] : entry.keys,
        desc: t(
          'uiFront.manual.hotkey.systemNav',
          { harvester: harv, salvager: salv, yard },
          `${harv} / ${salv} / Tech Tree / ${yard} / Cancel`
        ),
      };
    }
    if (keys === '` (Voice ON) MIC' && kbMap) {
      return {
        ...entry,
        keys: [t('uiFront.manual.hotkey.voiceOnKey', { key: kb('voicePtt') }, `${kb('voicePtt')} (Voice ON)`), 'MIC'],
        desc: baseDesc,
      };
    }
    if (keys === 'Space P B M N O ;' && kbMap) {
      return {
        ...entry,
        keys: [
          kb('pauseAlt'),
          kb('pause'),
          kb('jumpAlert'),
          kb('muteSfx'),
          kb('muteMusic'),
          kb('settings'),
          kb('toggleDebug'),
        ],
        desc: baseDesc,
      };
    }
    return { ...entry, desc: baseDesc };
  });
}

export function filterManualHotkeys(
  entries: readonly ManualHotkeyEntry[],
  query = '',
  category = 'ALL'
): ManualHotkeyEntry[] {
  const cat = (category || 'ALL').trim().toUpperCase();
  const q = (query || '').trim().toLowerCase();
  return entries.filter((entry) => {
    if (cat !== 'ALL' && entry.category !== cat) return false;
    if (!q) return true;
    const haystack = `${entry.category} ${entry.keys.join(' ')} ${entry.desc}`.toLowerCase();
    if (haystack.includes(q)) return true;
    // Keys are stored spaced ('W A S D'): match a query typed without spaces too.
    const squash = (t: string): string => t.replace(/\s+/g, '');
    return squash(entry.keys.join(' ').toLowerCase()).includes(squash(q)) || squash(haystack).includes(squash(q));
  });
}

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
  siegeRole?: SiegeRole;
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
  gameMode?:
    | 'skirmish'
    | 'siege_protocol'
    | 'monolith_siege'
    | 'superweapon_race'
    | 'nomadic_mcv'
    | 'tactical_gauntlet';
  siegeConfig?: SiegeConfig;
  monolithSiegeConfig?: MonolithSiegeConfig;
  superweaponConfig?: SuperweaponRaceConfig;
  nomadicConfig?: NomadicConfig;
  gauntletConfig?: GauntletConfig;
  siegePlayers?: number;
  gauntletPlayers?: number;
  includeSkirmishMaps?: boolean;
  skirmishCategory?: string;
  skirmishMapId?: string;
  skirmishAlliances?: number[];
  modeMaps?: Partial<
    Record<
      LobbyGameMode,
      {
        mapId: string;
        category: string;
        proceduralEnabled: boolean;
      }
    >
  >;
  category: string;
  mapId: string;
  procedural: LobbyProceduralConfig;
  startingCredits: number;
  mutators: ExpansionMutators;
  slots: LobbySlotConfig[];
}

export interface MultiplayerLobbyState {
  allowAgents?: boolean;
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

export type ReducedMotionMode = 'auto' | 'on' | 'off';

export function normalizeReducedMotionMode(v: unknown): ReducedMotionMode {
  return v === 'on' || v === 'off' || v === 'auto' ? v : 'auto';
}

/**
 * The `data-reduced-motion` value on the root element. 'true' and 'false' are the in-game On and Off and
 * win over the OS `prefers-reduced-motion` rules in the stylesheets; Auto gives 'true' when the OS asks for
 * reduced motion and otherwise 'auto', which leaves the OS media query in charge.
 */
export function reducedMotionDataset(mode: ReducedMotionMode, effective: boolean): 'true' | 'false' | 'auto' {
  if (mode === 'on') return 'true';
  if (mode === 'off') return 'false';
  return effective ? 'true' : 'auto';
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
  voicesDisabled?: boolean;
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
  matchIntroMode?: MatchIntroMode;
  resetCameraAtStart?: boolean;
  colorblindMode?: ColorblindMode;
  captionsEnabled?: boolean;
  soundCaptionsEnabled?: boolean;
  reducedMotionMode?: ReducedMotionMode;
  hudScale?: number;
  keybinds?: Partial<KeybindMap>;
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
  gameMode?: string;
  playerCount?: number;
  players?: number;
  maxPlayers?: number;
  ageSec?: number;
  createdAt?: number;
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
  onGuidedSkirmish?: (config: unknown) => void;
  onLaunchCampaign?: (request: CampaignLaunchRequest) => void | Promise<void>;
  campaignStorage?: CampaignProfileStorageLike | null;
  campaignEnabled?: boolean;
  onPauseChange?: (paused: boolean) => void;
  onReplay?: (config?: unknown) => void;
  onNewSeedRematch?: (config?: unknown) => void;
  onSwapSidesRematch?: (config?: unknown) => void;
  onContinueEndless?: () => void;
  onNextOperation?: (config?: unknown) => void;
  onReplayCoach?: () => void;
  onUiClick?: () => void;
  onFactionPreview?: (factionId: string) => void;
  onTutorialFaction?: (factionId: string) => void;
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
  onModalOpen?: () => void;
  onModalClose?: () => void;
  /** The end screen closed on `choice`, the value of the button pressed. */
  onEndgameClose?: (choice?: string) => void;
  onCommandMenuAction?: (
    action: 'settings' | 'saves' | 'tech' | 'manual' | 'skirmish' | 'restart_chapter' | 'campaign_desk'
  ) => void;
}

interface LobbyCardJob {
  mapId: string;
  theme: string;
  players?: number;
  breachPortals?: ReadonlyArray<Partial<SiegePortalDef>> | null;
  canvas: HTMLCanvasElement;
  thumb: HTMLElement;
  baseColors: string[];
}

/** How long after the lobby is up, or a card first asked, the page starts making graphs the build made too. */
const PRESET_CARDS_WAIT_MS = 400;
/** Longest the download of those graphs makes way for the lobby's background picture. */
const LOBBY_SCENE_FIRST_MS = 4000;

interface PreviewProcOpts {
  players: number;
  theme: string;
  resources: string;
  urbanDensity: string;
  waterLevel: string;
  seed: number;
}

const scheduleLobbyIdle = (cb: () => void): number => {
  const w = typeof window !== 'undefined' ? (window as Window & typeof globalThis) : null;
  if (w && typeof w.requestIdleCallback === 'function') return w.requestIdleCallback(() => cb(), { timeout: 400 });
  return setTimeout(cb, 16) as unknown as number;
};

const cancelLobbyIdle = (handle: number): void => {
  const w = typeof window !== 'undefined' ? (window as Window & typeof globalThis) : null;
  if (w && typeof w.cancelIdleCallback === 'function') w.cancelIdleCallback(handle);
  clearTimeout(handle as unknown as ReturnType<typeof setTimeout>);
};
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
  progressPct?: number;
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
  { id: 'upg_crystal_cracking', col: 3, row: 3.9, kind: 'research' },
  { id: 'upg_scrap_smelting', col: 3, row: 5.1, kind: 'research' },
  { id: 'repairbay', col: 3, row: 6.4, kind: 'building' },
  { id: 'wallturret', col: 3, row: 7.6, kind: 'building' },
  { id: 'upg_wall_t2', col: 3, row: 8.7, kind: 'research' },

  { id: 'emptower', col: 4, row: 0.0, kind: 'building' },
  { id: 'upg_sensors', col: 4, row: 1.0, kind: 'research' },
  { id: 'upg_sat_optics', col: 4, row: 2.0, kind: 'research' },
  { id: 'recon_sweep', col: 4, row: 3.0, kind: 'power' },
  { id: 'sam', col: 4, row: 4.0, kind: 'building' },
  { id: 'artillery', col: 4, row: 5.0, kind: 'building' },
  { id: 'hive', col: 4, row: 6.0, kind: 'building' },
  { id: 'helipad', col: 4, row: 7.0, kind: 'building' },
  { id: 'tech', col: 4, row: 8.0, kind: 'building' },
  { id: 'launchpad', col: 4, row: 9.0, kind: 'building' },
  { id: 'upg_harv_boost', col: 4, row: 10.0, kind: 'research' },
  { id: 'upg_armor_hp', col: 4, row: 11.0, kind: 'research' },
  { id: 'upg_edict_overdrive', col: 4, row: 12.0, kind: 'research' },
  { id: 'upg_edict_silent_grid', col: 4, row: 13.0, kind: 'research' },

  { id: 'emp_shockwave', col: 5, row: 0.0, kind: 'power' },
  { id: 'upg_ai_telemetry', col: 5, row: 1.5, kind: 'research' },
  { id: 'obelisk', col: 5, row: 3.0, kind: 'building' },
  { id: 'upg_voltaic_ammo', col: 5, row: 4.5, kind: 'research' },
  { id: 'upg_swarm_ai', col: 5, row: 5.8, kind: 'research' },
  { id: 'upg_power_grid', col: 5, row: 7.0, kind: 'research' },
  { id: 'superweapon', col: 5, row: 8.1, kind: 'building' },
  { id: 'upg_wall_t3', col: 5, row: 9.2, kind: 'research' },
  { id: 'aegis_dome', col: 5, row: 9.2, kind: 'building' },
  { id: 'upg_edict_scorched', col: 5, row: 10.3, kind: 'research' },
  { id: 'upg_logistics_net', col: 5, row: 11.4, kind: 'research' },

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
export function getTechTreeUnlocks(
  nodeIds: ReadonlySet<string>,
  factionId?: string | null
): Map<string, TechTreeUnlock[]> {
  const out = new Map<string, TechTreeUnlock[]>();
  const defs: Array<[string, 'unit' | 'building', readonly string[]]> = [
    ...Object.entries(UNITS)
      .filter(([, def]) => !factionId || isAllowedForFaction(def, factionId))
      .map(([id, def]): [string, 'unit', readonly string[]] => [id, 'unit', def.prereq || []]),
    ...Object.entries(BUILDINGS)
      .filter(([, def]) => !factionId || isAllowedForFaction(def, factionId))
      .map(([id, def]): [string, 'building', readonly string[]] => [id, 'building', def.prereq || []]),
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

// Map settings are sourced from frontMapBrowser.ts; commander brief metadata from frontCommanders.ts.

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
  const candidate = bootRoot || new URL('/', currentHref).href;
  const root = isLocalDesktopOrigin(candidate) ? `${PUBLIC_WEB_ORIGIN}/` : candidate;
  const url = new URL(root);
  url.search = '';
  url.hash = '';
  url.searchParams.set('room', roomCode);
  return url.href;
}

/**
 * Replay point-of-view option text: player and faction, `YOU · IRONBLOOM SYNDICATE` for the
 * recording player and `P2 · …` for the rest (#141). The observer option is `OBSERVER · ALL MAP`.
 */
export function getReplayPovLabel(index: number | 'observer', faction: string | undefined, youTeam: number): string {
  if (index === 'observer') return t('uiFront.replay.povObserver', undefined, 'OBSERVER · ALL MAP');
  const facName = faction
    ? getLocalizedFactionName(faction, FACTIONS[faction as FactionId]?.name || faction).toUpperCase()
    : t('uiFront.common.commanderUpper', undefined, 'COMMANDER');
  const who = index === youTeam ? t('uiFront.commanders.role.you', undefined, 'YOU') : `P${index + 1}`;
  return `${who} · ${facName}`;
}

/** Replay transport bar readout: elapsed and total as mm:ss and the played share in percent (#141). */
export function getReplayProgress(
  elapsedSec: number,
  totalSec: number
): { elapsed: string; total: string; pct: number } {
  const total = Math.max(0, Number(totalSec) || 0);
  const raw = Math.max(0, Number(elapsedSec) || 0);
  const elapsed = total > 0 ? Math.min(raw, total) : raw;
  const pct = total > 0 ? Math.round((elapsed / total) * 1000) / 10 : 0;
  return { elapsed: formatDurationClock(elapsed), total: formatDurationClock(total), pct };
}

/** Settings status chip for native RTS key lock: a state, never an instruction (#138). */
export function getNativeRtsStatusText({
  enabled = false,
  fullscreen = false,
  keyboardLocked = false,
  pointerLocked = false,
}: {
  enabled?: boolean;
  fullscreen?: boolean;
  keyboardLocked?: boolean;
  pointerLocked?: boolean;
}): string {
  if (!enabled) return t('uiFront.settings.nativeRts.off', undefined, 'OFF');
  if (fullscreen && pointerLocked) {
    return t('uiFront.settings.nativeRts.lockedKeysCursor', undefined, 'LOCKED · KEYS + CURSOR');
  }
  if (fullscreen && keyboardLocked) return t('uiFront.settings.nativeRts.lockedKeys', undefined, 'LOCKED · KEYS');
  if (fullscreen) return t('uiFront.settings.nativeRts.fullscreenUnlocked', undefined, 'FULLSCREEN · UNLOCKED');
  return t('uiFront.settings.nativeRts.onWindowed', undefined, 'ON · WINDOWED');
}

/**
 * Guided Skirmish (#179): the lobby's current setup, exactly as Deploy Skirmish sends it, with the
 * First-Match Coach forced on. It never rewrites the lobby; the coach does not depend on the map,
 * roster or difficulty.
 */
export function withFirstMatchCoach<T extends Record<string, unknown>>(deployOpts: T): T & { forceFtue: true } {
  return { ...deployOpts, forceFtue: true };
}

/** Endgame PLAY AGAIN and NEW SEED REMATCH restart a solo skirmish, so they show only after one. */
export function canOfferSoloRematch({
  online = false,
  multiplayer = false,
  replayPlayback = false,
  observer = false,
}: {
  online?: boolean;
  multiplayer?: boolean;
  replayPlayback?: boolean;
  observer?: boolean;
} = {}): boolean {
  return !online && !multiplayer && !replayPlayback && !observer;
}

function setRematchPriority(button: HTMLButtonElement, primary: boolean): void {
  button.autofocus = primary;
  button.classList.toggle('pr', primary);
  button.classList.toggle('primary', primary);
  button.classList.toggle('secondary', !primary);
}

function buildOrbitalDispatch(dispatch: string): HTMLFormElement {
  const row = document.createElement('form');
  row.method = 'dialog';
  row.className = 'endgame-orbital-dispatch';
  const message = document.createElement('p');
  message.id = 'endgame-orbital-dispatch';
  message.textContent = dispatch;
  const desk = document.createElement('button');
  desk.type = 'submit';
  desk.value = 'command-desk';
  desk.className = 'bt dialog-btn secondary';
  desk.textContent = t('uiFront.campaign.openDeskBtn', undefined, 'COMMAND DESK');
  row.append(message, desk);
  return row;
}

/** Rolls a fresh procedural map seed while preserving the current roster, faction, and AI difficulty (#179). */
export function buildNewSeedRematchOptions(currentOpts: Record<string, any> = {}, randFn: () => number = Math.random) {
  const prevSeed = Number(currentOpts.seed ?? currentOpts.procedural?.seed);
  let nextSeed = 10000 + Math.floor(randFn() * 899999);
  if (Number.isFinite(prevSeed) && nextSeed === prevSeed) {
    nextSeed = ((nextSeed + 7919) % 899999) + 10000;
  }
  const mapId = String(currentOpts.mapId || currentOpts.map || 'rustbasin');
  const rawPlayers = Number(
    currentOpts.procedural?.players ||
      currentOpts.siegePlayers ||
      (Array.isArray(currentOpts.slots) ? currentOpts.slots.length : 0) ||
      MAPS[mapId]?.players ||
      2
  );
  const players = [2, 3, 4, 5, 6].includes(rawPlayers) ? rawPlayers : 2;
  const theme = String(currentOpts.procedural?.theme || MAPS[mapId]?.theme || 'megacity');
  return {
    ...currentOpts,
    mapId: 'procedural',
    map: 'procedural',
    seed: nextSeed,
    ...(currentOpts.gameMode === 'siege_protocol' ? { siegePlayers: players, includeSkirmishMaps: true } : {}),
    procedural: {
      resources: 'standard',
      urbanDensity: 'standard',
      waterLevel: 'rivers',
      ...(currentOpts.procedural || {}),
      enabled: true,
      players,
      theme,
      seed: nextSeed,
    },
  };
}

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

  skirmishDialog: HTMLDialogElement | null;
  lobbyStage: LobbyStage;
  frontViewHost: FrontViewHost;
  frontMenu: FrontMenuController;
  frontMultiplayer: FrontMultiplayerController;
  frontSetup: FrontSetupController;
  frontMapBrowser: FrontMapBrowserController;
  matchSetup: HTMLElement | null;
  skirmishForm: HTMLFormElement | null;
  btnSetupBack: HTMLButtonElement | null;
  btnMapsBack: HTMLButtonElement | null;
  _isPauseMenu = false;
  btnResumeSkirmish: HTMLButtonElement | null;
  btnDeploySkirmish: HTMLButtonElement | null;
  btnGuidedSkirmish: HTMLButtonElement | null;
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
  private _endgameCommandDesk?: () => void;
  lobbyHistoryBadge: HTMLElement | null;
  btnLobbySettings: HTMLButtonElement | null;
  btnLobbySaves: HTMLButtonElement | null;
  btnLobbyHelp: HTMLButtonElement | null;

  lobbySubtitle: HTMLElement | null;
  lobbyGamemodeToggle: HTMLElement | null;
  lobbyTheaterPanel: HTMLElement | null;
  lobbyOptionsPanel: HTMLElement | null;
  lobbySiegePanel: HTMLElement | null;
  siegeVariantGroup: HTMLElement | null;
  siegeDifficultyGroup: HTMLElement | null;
  siegeDefeatGroup: HTMLElement | null;
  lobbySiegeIncludeWrap: HTMLElement | null;
  lobbySiegeIncludeSkirmish: HTMLInputElement | null;
  lobbyDoomsdayPanel: HTMLElement | null;
  lobbyDoomsdayHint: HTMLElement | null;
  doomsdayCapGroup: HTMLElement | null;
  doomsdayPaceGroup: HTMLElement | null;
  doomsdayWonderGroup: HTMLElement | null;
  lobbyNomadicPanel: HTMLElement | null;
  lobbyNomadicHint: HTMLElement | null;
  nomadicDepletionGroup: HTMLElement | null;
  nomadicSuddenDeathGroup: HTMLElement | null;
  nomadicCapGroup: HTMLElement | null;
  lobbyMonolithPanel: HTMLElement | null;
  lobbyMonolithHint: HTMLElement | null;
  monolithRoleGroup: HTMLElement | null;
  btnMonolithSwapSides: HTMLButtonElement | null;
  monolithDurationGroup: HTMLElement | null;
  monolithTierGroup: HTMLElement | null;
  lobbyGauntletPanel: HTMLElement | null;
  lobbyGauntletHint: HTMLElement | null;
  gauntletOperationGroup: HTMLElement | null;
  gauntletLoadoutGroup: HTMLElement | null;
  gauntletDifficultyGroup: HTMLElement | null;
  gauntletCoopGroup: HTMLElement | null;
  lobbyModeBrief: HTMLElement | null;
  /** One line beside the mode name in the lobby header: what the mode is and what to expect. */
  lobbyModeTagline: HTMLElement | null;
  lobbyModeBriefWin: HTMLElement | null;
  lobbyModeBriefLose: HTMLElement | null;
  /** The mode setting option under the pointer or focus; its line previews that option. */
  _modeSettingPreview: { field: ModeSettingField; value: string } | null;
  tabMapSurvival: HTMLElement | null;
  tabMapGauntlet: HTMLElement | null;

  autosaveBanner: HTMLElement | null;
  autosaveBannerText: HTMLElement | null;
  btnResumeAutosave: HTMLButtonElement | null;
  btnDiscardAutosave: HTMLButtonElement | null;

  mpBar: HTMLElement | null;
  mpLiveBar: HTMLElement | null;
  mpCallsignInput: HTMLInputElement | null;
  mpCallsignLiveInput: HTMLInputElement | null;
  mpRoomInput: HTMLInputElement | null;
  btnMpJoin: HTMLButtonElement | null;
  btnMpPublicToggle: HTMLButtonElement | null;
  btnMpSpectatorHost: HTMLButtonElement | null;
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
  mpGuestWaitLabel: HTMLElement | null;
  btnMpReady: HTMLButtonElement | null;
  btnMpLaunch: HTMLButtonElement | null;
  frontRoom: FrontRoomController | null;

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
  private _briefSlot = 0;
  lobbyCreditsGroup: HTMLElement | null;
  frontCommanders: FrontCommandersController | null;

  helpDialog: HTMLDialogElement | null;
  helpHotkeyFilter: HTMLInputElement | null;
  helpHotkeyCount: HTMLElement | null;
  helpHotkeyCats: HTMLElement | null;
  helpHotkeyRows: HTMLElement | null;
  helpHotkeyEmpty: HTMLElement | null;
  _helpCategory: string;
  _helpQuery: string;
  _helpFaction: string;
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
  commandMenuDialog: HTMLDialogElement | null;
  commandMenuKicker: HTMLElement | null;
  commandMenuFooter: HTMLElement | null;
  btnCmdResume: HTMLButtonElement | null;
  btnCmdSettings: HTMLButtonElement | null;
  btnCmdSaves: HTMLButtonElement | null;
  btnCmdTech: HTMLButtonElement | null;
  btnCmdManual: HTMLButtonElement | null;
  btnCmdRestartChapter: HTMLButtonElement | null;
  btnCmdSkirmish: HTMLButtonElement | null;
  btnMenuSurrender: HTMLButtonElement | null;
  btnMenuSurrenderLabel: HTMLElement | null;
  btnMenuSurrenderHint: HTMLElement | null;
  btnCmdQuit: HTMLButtonElement | null;
  _surrenderCtrl: TwoStepSurrenderController;
  _commandMenuReturnFocus: HTMLElement | null;
  _wasOnlineCommandMenu: boolean;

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
  setVoicesDisabled: HTMLInputElement | null;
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
  /** What the browser calls the graphics chip, asked for when the settings open. */
  rendererName?: () => string;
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
  setMatchIntro: HTMLSelectElement | null;
  setResetCamera: HTMLInputElement | null;
  setFtueStatus: HTMLElement | null;
  btnReplayCoach: HTMLButtonElement | null;
  setColorblindMode: HTMLSelectElement | null;
  setCaptions: HTMLInputElement | null;
  setSoundCaptions: HTMLInputElement | null;
  setReducedMotion: HTMLSelectElement | null;
  setHudScale: HTMLInputElement | null;
  valHudScale: HTMLElement | null;
  btnResetKeybinds: HTMLButtonElement | null;
  settingsKeybindsList: HTMLElement | null;
  settingsKeybindStatus: HTMLElement | null;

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
  endgameSiegeCoop: HTMLElement | null;
  endgameSiegeCoopRows: HTMLElement | null;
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
  savesReplaySpeedGroup: HTMLElement | null;
  savesReplayStatus: HTMLElement | null;
  replayArchiveList: HTMLElement | null;

  hasActiveMatch: boolean;
  _wasPausedBeforeModal: boolean;
  _lastSettings: DialogsSettingsState;
  _keybinds: KeybindMap;
  _capturingKeybindAction: KeybindActionId | null;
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
  _previewDebounceTimer: ReturnType<typeof setTimeout> | null;
  _mapBrowserSnapshot: {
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
  private _dialogOpenSeq = new WeakMap<HTMLDialogElement, number>();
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

    // Skirmish & Custom Match Lobby refs
    this.skirmishDialog = document.getElementById('skirmish-dialog') as HTMLDialogElement | null;
    this.lobbyStage = new LobbyStage(document.getElementById('lobby-stage'));
    this.matchSetup = document.getElementById('match-setup');
    this.skirmishForm = document.getElementById('skirmish-form') as HTMLFormElement | null;
    this.btnSetupBack = document.getElementById('btn-setup-back') as HTMLButtonElement | null;
    this.btnMapsBack = document.getElementById('btn-maps-back') as HTMLButtonElement | null;
    this.btnResumeSkirmish = document.getElementById('btn-resume-skirmish') as HTMLButtonElement | null;
    this.btnDeploySkirmish = document.getElementById('btn-deploy-skirmish') as HTMLButtonElement | null;
    this.btnGuidedSkirmish = document.getElementById('btn-guided-skirmish') as HTMLButtonElement | null;
    this.btnEndgameNewSeed = document.getElementById('btn-endgame-new-seed') as HTMLButtonElement | null;
    this.btnEndgameSwapSides = document.getElementById('btn-endgame-swap-sides') as HTMLButtonElement | null;
    this.btnEndgameContinueEndless = document.getElementById(
      'btn-endgame-continue-endless'
    ) as HTMLButtonElement | null;
    this.btnEndgamePlayAgain = document.getElementById('btn-endgame-play-again') as HTMLButtonElement | null;
    this.btnEndgameNextOperation = document.getElementById('btn-endgame-next-operation') as HTMLButtonElement | null;
    this.lobbyHistoryBadge = document.getElementById('lobby-history-badge');
    this.btnLobbySettings = document.getElementById('btn-lobby-settings') as HTMLButtonElement | null;
    this.btnLobbySaves = document.getElementById('btn-lobby-saves') as HTMLButtonElement | null;
    this.btnLobbyHelp = document.getElementById('btn-lobby-help') as HTMLButtonElement | null;

    this.lobbySubtitle = document.getElementById('lobby-subtitle');
    this.lobbyGamemodeToggle = document.getElementById('lobby-gamemode-toggle');
    this.lobbyTheaterPanel = document.querySelector<HTMLElement>('.lobby-theater-panel');
    this.lobbyOptionsPanel = document.querySelector<HTMLElement>('.lobby-options-panel');
    this.lobbySiegePanel = document.getElementById('lobby-siege-panel');
    this.siegeVariantGroup = document.getElementById('siege-variant-group');
    this.siegeDifficultyGroup = document.getElementById('siege-difficulty-group');
    this.siegeDefeatGroup = document.getElementById('siege-defeat-group');
    this.lobbySiegeIncludeWrap = document.getElementById('lobby-siege-include-wrap');
    this.lobbySiegeIncludeSkirmish = document.getElementById('lobby-siege-include-skirmish') as HTMLInputElement | null;
    this.lobbyDoomsdayPanel = document.getElementById('lobby-doomsday-panel');
    this.lobbyDoomsdayHint = document.getElementById('lobby-doomsday-hint');
    this.doomsdayCapGroup = document.getElementById('doomsday-cap-group');
    this.doomsdayPaceGroup = document.getElementById('doomsday-pace-group');
    this.doomsdayWonderGroup = document.getElementById('doomsday-wonder-group');
    this.lobbyNomadicPanel = document.getElementById('lobby-nomadic-panel');
    this.lobbyNomadicHint = document.getElementById('lobby-nomadic-hint');
    this.nomadicDepletionGroup = document.getElementById('nomadic-depletion-group');
    this.nomadicSuddenDeathGroup = document.getElementById('nomadic-sudden-death-group');
    this.nomadicCapGroup = document.getElementById('nomadic-cap-group');
    this.lobbyMonolithPanel = document.getElementById('lobby-monolith-panel');
    this.lobbyMonolithHint = document.getElementById('lobby-monolith-hint');
    this.monolithRoleGroup = document.getElementById('monolith-role-group');
    this.btnMonolithSwapSides = document.getElementById('btn-monolith-swap-sides') as HTMLButtonElement | null;
    this.monolithDurationGroup = document.getElementById('monolith-duration-group');
    this.monolithTierGroup = document.getElementById('monolith-tier-group');
    this.lobbyGauntletPanel = document.getElementById('lobby-gauntlet-panel');
    this.lobbyGauntletHint = document.getElementById('lobby-gauntlet-hint');
    this.gauntletOperationGroup = document.getElementById('gauntlet-operation-group');
    this.gauntletLoadoutGroup = document.getElementById('gauntlet-loadout-group');
    this.gauntletDifficultyGroup = document.getElementById('gauntlet-difficulty-group');
    this.gauntletCoopGroup = document.getElementById('gauntlet-coop-group');
    this.lobbyModeBrief = document.getElementById('lobby-mode-brief');
    this.lobbyModeTagline = document.getElementById('lobby-mode-tagline');
    this.lobbyModeBriefWin = document.getElementById('lobby-mode-brief-win');
    this.lobbyModeBriefLose = document.getElementById('lobby-mode-brief-lose');
    this._modeSettingPreview = null;
    this.tabMapSurvival = document.getElementById('tab-map-survival');
    this.tabMapGauntlet = document.getElementById('tab-map-gauntlet');

    this.autosaveBanner = document.getElementById('autosave-banner');
    this.autosaveBannerText = document.getElementById('autosave-banner-text');
    this.btnResumeAutosave = document.getElementById('btn-resume-autosave') as HTMLButtonElement | null;
    this.btnDiscardAutosave = document.getElementById('btn-discard-autosave') as HTMLButtonElement | null;

    // Multiplayer (P2P) refs
    this.mpBar = document.getElementById('mp-bar');
    this.mpLiveBar = document.getElementById('mp-live-bar');
    this.mpCallsignInput = document.getElementById('mp-callsign') as HTMLInputElement | null;
    this.mpCallsignLiveInput = document.getElementById('mp-callsign-live') as HTMLInputElement | null;
    this.mpRoomInput = document.getElementById('mp-room-input') as HTMLInputElement | null;
    this.btnMpJoin = document.getElementById('btn-mp-join') as HTMLButtonElement | null;
    this.btnMpPublicToggle = document.getElementById('btn-mp-public-toggle') as HTMLButtonElement | null;
    this.btnMpSpectatorHost = document.getElementById('btn-mp-spectator-host') as HTMLButtonElement | null;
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
    this.mpGuestWaitLabel = document.getElementById('mp-guest-wait-label');
    this.btnMpReady = document.getElementById('btn-mp-ready') as HTMLButtonElement | null;
    this.btnMpLaunch = document.getElementById('btn-mp-launch') as HTMLButtonElement | null;
    this.frontRoom = null;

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
    this.helpHotkeyFilter = document.getElementById('help-hotkey-filter') as HTMLInputElement | null;
    this.helpHotkeyCount = document.getElementById('help-hotkey-count');
    this.helpHotkeyCats = document.getElementById('help-hotkey-cats');
    this.helpHotkeyRows = document.getElementById('help-hotkey-rows');
    this.helpHotkeyEmpty = document.getElementById('help-hotkey-empty');
    this._helpCategory = 'ALL';
    this._helpQuery = '';
    this._helpFaction = 'ironbloom';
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
    this.commandMenuDialog = document.getElementById('command-menu-dialog') as HTMLDialogElement | null;
    this.commandMenuKicker = document.getElementById('command-menu-kicker');
    this.commandMenuFooter = document.getElementById('command-menu-footer');
    this.btnCmdResume = document.getElementById('btn-cmd-resume') as HTMLButtonElement | null;
    this.btnCmdSettings = document.getElementById('btn-cmd-settings') as HTMLButtonElement | null;
    this.btnCmdSaves = document.getElementById('btn-cmd-saves') as HTMLButtonElement | null;
    this.btnCmdTech = document.getElementById('btn-cmd-tech') as HTMLButtonElement | null;
    this.btnCmdManual = document.getElementById('btn-cmd-manual') as HTMLButtonElement | null;
    this.btnCmdRestartChapter = document.getElementById('btn-cmd-restart-chapter') as HTMLButtonElement | null;
    this.btnCmdSkirmish = document.getElementById('btn-cmd-skirmish') as HTMLButtonElement | null;
    this.btnMenuSurrender = document.getElementById('btn-surrender') as HTMLButtonElement | null;
    this.btnMenuSurrenderLabel = document.getElementById('btn-surrender-label');
    this.btnMenuSurrenderHint = document.getElementById('btn-surrender-hint');
    this.btnCmdQuit = document.getElementById('btn-quit-desktop') as HTMLButtonElement | null;
    this._commandMenuReturnFocus = null;
    this._wasOnlineCommandMenu = false;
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
    this.setVoicesDisabled = document.getElementById('set-voices-disabled') as HTMLInputElement | null;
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
    if (this.btnFullscreenRts && isTauriRuntime()) {
      this.btnFullscreenRts.hidden = true;
    }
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
    this.setMatchIntro = document.getElementById('set-match-intro') as HTMLSelectElement | null;
    this.setResetCamera = document.getElementById('set-reset-camera') as HTMLInputElement | null;
    this.setFtueStatus = document.getElementById('set-ftue-status');
    this.btnReplayCoach = document.getElementById('btn-replay-coach') as HTMLButtonElement | null;
    this.setColorblindMode = document.getElementById('set-colorblind-mode') as HTMLSelectElement | null;
    this.setCaptions = document.getElementById('set-captions') as HTMLInputElement | null;
    this.setSoundCaptions = document.getElementById('set-sound-captions') as HTMLInputElement | null;
    this.setReducedMotion = document.getElementById('set-reduced-motion') as HTMLSelectElement | null;
    this.setHudScale = document.getElementById('set-hud-scale') as HTMLInputElement | null;
    this.valHudScale = document.getElementById('val-hud-scale');
    this.btnResetKeybinds = document.getElementById('btn-reset-keybinds') as HTMLButtonElement | null;
    this.settingsKeybindsList = document.getElementById('settings-keybinds-list');
    this.settingsKeybindStatus = document.getElementById('settings-keybind-status');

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
    this.endgameSiegeCoop = document.getElementById('endgame-siege-coop');
    this.endgameSiegeCoopRows = document.getElementById('endgame-siege-coop-rows');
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
    this.savesReplaySpeedGroup = document.getElementById('saves-replay-speed-group');
    this.savesReplayStatus = document.getElementById('saves-replay-status');
    this.replayArchiveList = document.getElementById('replay-archive-list');

    this.hasActiveMatch = false;
    this._wasPausedBeforeModal = false;
    this._lastSettings = {};
    this._keybinds = normalizeKeybindMap(undefined);
    this._capturingKeybindAction = null;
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

    this.lobbyMutatorsHost = typeof document !== 'undefined' ? document.getElementById('lobby-mutators-host') : null;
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
    const skirmishDialog = this.skirmishDialog;
    if (skirmishDialog) {
      const handleFrontViewEscape = (e: Event): boolean => {
        if (
          this.helpDialog?.open ||
          this.techDialog?.open ||
          this.settingsDialog?.open ||
          this.savesDialog?.open ||
          this.endgameDialog?.open ||
          this.commandMenuDialog?.open
        ) {
          return false;
        }
        const view = this.frontViewHost?.currentView;
        if (
          this.mpSdpDrawer &&
          !this.mpSdpDrawer.hidden &&
          ((view === 'setup' &&
            (this._lobbyMode === 'multiplayer' || this._isSdpEscapeTarget(e.target as HTMLElement | null))) ||
            (view === 'multiplayer' && this._isSdpEscapeTarget(e.target as HTMLElement | null)))
        ) {
          e.preventDefault();
          this.onUiClick();
          this._closeSdpDrawer();
          if (view === 'multiplayer') {
            this.frontMultiplayer?.btnSdpToggle?.focus?.();
          } else {
            this.frontRoom?.btnMpSdpToggleLive?.focus?.();
          }
          return true;
        }
        if (view === 'maps') {
          e.preventDefault();
          this.onUiClick();
          this.frontMapBrowser?.cancel();
          return true;
        }
        e.preventDefault();
        this.onUiClick();
        this.openCommandMenu({ menuOnly: true });
        return true;
      };
      // Native Escape can dismiss every modal opened during one activation.
      // Consume it once, at the top of our stack, even if focus is on body.
      document.addEventListener(
        'keydown',
        (event: KeyboardEvent) => {
          if (event.key !== 'Escape' || event.defaultPrevented || this._capturingKeybindAction) return;
          const panels = [
            this.commandMenuDialog,
            this.settingsDialog,
            this.savesDialog,
            this.helpDialog,
            this.techDialog,
          ];
          let top: HTMLDialogElement | null = null;
          for (const panel of panels) {
            if (panel?.open && (!top || (this._dialogOpenSeq.get(panel) ?? 0) > (this._dialogOpenSeq.get(top) ?? 0)))
              top = panel;
          }
          if (top) {
            event.preventDefault();
            event.stopPropagation();
            if (!event.repeat) top.close(top === this.commandMenuDialog ? 'resume' : '');
          } else if (skirmishDialog.open && !skirmishDialog.contains?.(event.target as Node)) {
            if (event.repeat) event.preventDefault();
            else if (handleFrontViewEscape(event)) event.stopPropagation();
          }
        },
        listenerOptions(this, true)
      );
      skirmishDialog.addEventListener(
        'cancel',
        (e: Event) => {
          handleFrontViewEscape(e);
        },
        listenerOptions(this)
      );
      skirmishDialog.addEventListener(
        'keydown',
        (e: KeyboardEvent) => {
          if (e.key !== 'Escape' || e.defaultPrevented || !skirmishDialog.open) return;
          if (e.repeat) {
            e.preventDefault();
            return;
          }
          if (
            this.helpDialog?.open ||
            this.techDialog?.open ||
            this.settingsDialog?.open ||
            this.savesDialog?.open ||
            this.endgameDialog?.open ||
            this.commandMenuDialog?.open
          ) {
            return;
          }
          if (handleFrontViewEscape(e)) {
            e.stopPropagation();
          }
        },
        listenerOptions(this)
      );
      document.addEventListener('visibilitychange', () => this._syncOpenLobbiesPolling(), listenerOptions(this));
      skirmishDialog.addEventListener(
        'close',
        () => {
          if (this._shouldIgnoreSuppressedClose(skirmishDialog)) return;
          this._stopOpenLobbiesPolling();
          this._isPauseMenu = false;
          // The close event is a queued task: a path that reopened the lobby since keeps its stage and entrance.
          if (!skirmishDialog.open) {
            endLobbyEntrance(skirmishDialog);
            this.lobbyStage.lower();
          }
          const rv = skirmishDialog.returnValue;
          skirmishDialog.returnValue = '';
          if (rv === 'deploy') {
            this.hasActiveMatch = true;
            this.onUiClick();
            const cfg = this.getSkirmishOptions();
            this.onDeploy(cfg);
          } else if (rv === 'guided') {
            this.hasActiveMatch = true;
            this.onUiClick();
            // Same options object the deploy branch sends; the lobby keeps the player's setup.
            const cfg = withFirstMatchCoach(this.getSkirmishOptions());
            this.onGuidedSkirmish(cfg);
          } else {
            this.onPauseChange(this._wasPausedBeforeModal);
          }
          if (!this.isAnyModalOpen()) {
            this.onModalClose();
          }
        },
        listenerOptions(this)
      );
    }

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

    const bindSlider = (el: HTMLInputElement | null, outEl: HTMLElement | null, key: string): void => {
      if (!el) return;
      this._syncSlider(el, outEl);
      el.addEventListener(
        'input',
        () => {
          this._syncSlider(el, outEl);
          this.onSettingsChange({ [key]: Number(el.value) / 100 });
        },
        listenerOptions(this)
      );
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
      el.addEventListener(
        'change',
        () => {
          if (el.getAttribute('role') === 'switch') {
            el.setAttribute('aria-checked', String(Boolean(el.checked)));
          }
          this.onSettingsChange({ [key]: Boolean(el.checked) });
        },
        listenerOptions(this)
      );
    };
    bindSwitch(this.setSfxMute, 'sfxMuted');
    bindSwitch(this.setMusicMute, 'musicMuted');
    bindSwitch(this.setVoicesDisabled, 'voicesDisabled');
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
    if (this.setMatchIntro) {
      this.setMatchIntro.addEventListener(
        'change',
        () => {
          this.onSettingsChange({ matchIntroMode: normalizeMatchIntroMode(this.setMatchIntro?.value) });
        },
        listenerOptions(this)
      );
    }
    bindSwitch(this.setResetCamera, 'resetCameraAtStart');
    if (this.setColorblindMode) {
      this.setColorblindMode.addEventListener(
        'change',
        () => {
          this.onUiClick();
          this.onSettingsChange({ colorblindMode: normalizeColorblindMode(this.setColorblindMode?.value) });
        },
        listenerOptions(this)
      );
    }
    bindSwitch(this.setCaptions, 'captionsEnabled');
    bindSwitch(this.setSoundCaptions, 'soundCaptionsEnabled');
    if (this.setReducedMotion) {
      this.setReducedMotion.addEventListener(
        'change',
        () => {
          this.onUiClick();
          this.onSettingsChange({ reducedMotionMode: normalizeReducedMotionMode(this.setReducedMotion?.value) });
        },
        listenerOptions(this)
      );
    }
    bindSlider(this.setHudScale, this.valHudScale, 'hudScale');
    document.getElementById('btn-classic-keybinds')?.addEventListener(
      'click',
      () => {
        this._cancelKeybindCapture();
        this.onUiClick();
        const { map } = resolveKeybindCollision({ ...DEFAULT_KEYBINDS }, 'attackMove', 'KeyA');
        this.setKeybinds(map);
        if (this.settingsKeybindStatus)
          this.settingsKeybindStatus.textContent = t('uiHud.keybind.classic', undefined, 'RTS CLASSIC');
        this.onSettingsChange({ keybinds: map });
      },
      listenerOptions(this)
    );
    this.btnResetKeybinds?.addEventListener(
      'click',
      () => {
        this._cancelKeybindCapture();
        this.onUiClick();
        const reset = { ...DEFAULT_KEYBINDS };
        this.setKeybinds(reset);
        if (this.settingsKeybindStatus) {
          this.settingsKeybindStatus.textContent = t(
            'uiFront.settings.keybindsRestored',
            undefined,
            'Default keybinds restored.'
          );
        }
        this.onSettingsChange({ keybinds: reset });
      },
      listenerOptions(this)
    );
    this._renderKeybindRows();
    bindSwitch(this.menuOutlines, 'outlines');
    bindSwitch(this.menuShadows, 'shadows');
    bindSwitch(this.menuBloom, 'bloom');

    const bindQualityGroup = (group: HTMLElement | null): void => {
      if (!group) return;
      for (const btn of group.querySelectorAll<HTMLElement>('.quality-btn')) {
        btn.addEventListener(
          'click',
          () => {
            const q = btn.dataset.quality;
            if (!q) return;
            this.onUiClick();
            this.onSettingsChange({ quality: q });
          },
          listenerOptions(this)
        );
      }
    };
    bindQualityGroup(this.setQualityGroup);
    bindQualityGroup(this.menuQualityGroup);

    const simSpeedGroup = typeof document !== 'undefined' ? document.getElementById('set-sim-speed-group') : null;
    if (simSpeedGroup) {
      for (const btn of simSpeedGroup.querySelectorAll<HTMLButtonElement>('.seg-speed-btn')) {
        btn.addEventListener(
          'click',
          () => {
            const targetSpd = Number(btn.dataset.simSpeed || 1);
            this.onUiClick();
            if (typeof this.onSettingsChange === 'function') {
              this.onSettingsChange({ simSpeed: targetSpd });
            }
          },
          listenerOptions(this)
        );
      }
    }
    this.setSimSpeed?.addEventListener(
      'click',
      () => {
        this.onCycleSpeed();
      },
      listenerOptions(this)
    );
    this.btnGuidedSkirmish?.addEventListener(
      'click',
      () => {
        this.onUiClick();
        this.skirmishDialog?.close('guided');
      },
      listenerOptions(this)
    );
    this.btnReplayCoach?.addEventListener(
      'click',
      () => {
        this.onUiClick();
        this.onReplayCoach();
        this.syncFtueUi();
      },
      listenerOptions(this)
    );
    this.btnTestSfx?.addEventListener(
      'click',
      () => {
        this.onTestSfx();
      },
      listenerOptions(this)
    );
    this.btnSettingsNextTrack?.addEventListener(
      'click',
      () => {
        this.onNextTrack();
      },
      listenerOptions(this)
    );
    this.btnSettingsReset?.addEventListener(
      'click',
      () => {
        this.onUiClick();
        this.onResetSettings();
      },
      listenerOptions(this)
    );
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
    this.btnEndgamePublishConfirm?.addEventListener(
      'click',
      () => {
        this.onUiClick();
        const title = (this.endgamePublishTitle?.value || '').trim();
        void this.onPublishReplay('current', title, 'endgame');
      },
      listenerOptions(this)
    );
    this.btnEndgameCopyUrl?.addEventListener(
      'click',
      () => {
        this.onUiClick();
        const url = this.endgamePublishUrl?.value || '';
        if (url) {
          void this._copyTextToClipboard(
            url,
            this.endgamePublishStatus,
            t('uiFront.publish.linkCopied', undefined, 'Link copied to clipboard!')
          );
        }
      },
      listenerOptions(this)
    );

    const savesDialog = this.savesDialog;
    if (savesDialog) {
      const dropZoneEl = document.getElementById('saves-drop-zone');
      const setDropHintState = (active: boolean): void => {
        dropZoneEl?.classList.toggle('is-drag-over', active);
      };
      savesDialog.addEventListener(
        'close',
        () => {
          if (this._shouldIgnoreSuppressedClose(savesDialog)) return;
          savesDialog.returnValue = '';
          setDropHintState(false);
          this.onUiClick();
          if (!this.isAnyModalOpen()) {
            this.onPauseChange(this._wasPausedBeforeModal);
            this.onModalClose();
          }
        },
        listenerOptions(this)
      );

      let dragDepth = 0;
      const resetDropVisual = (): void => {
        dragDepth = 0;
        setDropHintState(false);
      };
      savesDialog.addEventListener(
        'dragenter',
        (e: DragEvent) => {
          if (!e.dataTransfer?.types?.includes('Files')) return;
          e.preventDefault();
          dragDepth++;
          setDropHintState(true);
        },
        listenerOptions(this)
      );
      savesDialog.addEventListener(
        'dragover',
        (e: DragEvent) => {
          if (!e.dataTransfer?.types?.includes('Files')) return;
          e.preventDefault();
          if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
        },
        listenerOptions(this)
      );
      savesDialog.addEventListener(
        'dragleave',
        () => {
          dragDepth = Math.max(0, dragDepth - 1);
          if (dragDepth === 0) resetDropVisual();
        },
        listenerOptions(this)
      );
      savesDialog.addEventListener(
        'drop',
        (e: DragEvent) => {
          const file = e.dataTransfer?.files?.[0] || null;
          if (!file) {
            resetDropVisual();
            return;
          }
          e.preventDefault();
          resetDropVisual();
          this.onUiClick();
          this.onImportReplay(file);
        },
        listenerOptions(this)
      );
    }
    this.btnReplayExport?.addEventListener(
      'click',
      () => {
        this.onUiClick();
        this.onExportReplay();
      },
      listenerOptions(this)
    );
    this.btnReplayPublishCurrent?.addEventListener(
      'click',
      () => {
        this.onUiClick();
        this._savesPublishTargetSource = 'current';
        if (this.savesPublishPanel) this.savesPublishPanel.hidden = false;
        if (this.savesPublishResult) this.savesPublishResult.hidden = true;
        if (this.savesPublishStatus) {
          this.savesPublishStatus.textContent = t(
            'uiFront.publish.editAndUploadSaves',
            undefined,
            'Edit title and click Upload & Copy.'
          );
        }
        this.savesPublishTitle?.focus();
      },
      listenerOptions(this)
    );
    this.btnSavesPublishConfirm?.addEventListener(
      'click',
      () => {
        this.onUiClick();
        const title = (this.savesPublishTitle?.value || '').trim();
        void this.onPublishReplay(this._savesPublishTargetSource || 'current', title, 'saves');
      },
      listenerOptions(this)
    );
    this.btnSavesCopyUrl?.addEventListener(
      'click',
      () => {
        this.onUiClick();
        const url = this.savesPublishUrl?.value || '';
        if (url) {
          void this._copyTextToClipboard(
            url,
            this.savesPublishStatus,
            t('uiFront.publish.linkCopied', undefined, 'Link copied to clipboard!')
          );
        }
      },
      listenerOptions(this)
    );
    this.btnReplayImport?.addEventListener(
      'click',
      () => {
        this.onUiClick();
        this.replayFileInput?.click();
      },
      listenerOptions(this)
    );
    this.replayFileInput?.addEventListener(
      'change',
      () => {
        const file = this.replayFileInput?.files?.[0] || null;
        if (this.replayFileInput) this.replayFileInput.value = '';
        if (file) {
          this.onImportReplay(file);
        }
      },
      listenerOptions(this)
    );
    if (this.savesReplaySpeedGroup) {
      this.savesReplaySpeedGroup.addEventListener(
        'click',
        (e: MouseEvent) => {
          const btn = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-replay-speed]');
          if (!btn) return;
          const speed = Number(btn.dataset.replaySpeed) || 1;
          this.onUiClick();
          this.onReplaySpeedChange(speed);
        },
        listenerOptions(this)
      );
    }

    const endgameDialog = this.endgameDialog;
    if (endgameDialog) {
      // CHANGE SETUP: cover the battlefield on the submit itself. The close event that opens the
      // lobby is a queued task, so a frame could paint between the debrief closing and the lobby.
      endgameDialog.addEventListener(
        'submit',
        (e) => {
          const submitter = (e as SubmitEvent).submitter as HTMLButtonElement | null;
          if (submitter?.value === 'setup') this.lobbyStage.raise();
        },
        listenerOptions(this)
      );
      endgameDialog.addEventListener(
        'close',
        () => {
          if (this._shouldIgnoreSuppressedClose(endgameDialog)) return;
          const rv = endgameDialog.returnValue;
          endgameDialog.returnValue = '';
          const commandDesk = this._endgameCommandDesk;
          this._endgameCommandDesk = undefined;
          this.onEndgameClose(rv);
          this.onUiClick();
          if (rv === 'replay' && this._endgameCanRematch) {
            this.onReplay(this.getSkirmishOptions());
          } else if (rv === 'new-seed' && this._endgameCanRematch) {
            this.onNewSeedRematch(this.getSkirmishOptions());
          } else if (rv === 'command-desk' && commandDesk) {
            commandDesk();
          } else if (rv === 'swap-sides' && this._endgameCanSwapSides) {
            const swapped = buildSwapSidesRematchOptions(this.getSkirmishOptions());
            this.setSkirmishOptions(swapped);
            this.onSwapSidesRematch(swapped);
          } else if (rv === 'continue-endless' && this._endgameCanContinueEndless) {
            this.onContinueEndless();
          } else if (rv === 'next-operation' && this._endgameCanNextOperation && this._endgameNextOperationId) {
            const nextOpts = buildNextGauntletOperationOptions(this.getSkirmishOptions(), this._endgameNextOperationId);
            this.setSkirmishOptions(nextOpts);
            this.onNextOperation(nextOpts);
          } else if (rv === 'setup') {
            this.openSkirmish({ isPauseMenu: false, view: 'setup' });
          } else if (!this.isAnyModalOpen()) {
            this.onModalClose();
          }
        },
        listenerOptions(this)
      );
    }
  }

  _bindLobbyEvents(): void {
    // Mode rule lines: pointing at or focusing an option previews what it does.
    const setModeSettingPreview = (next: { field: ModeSettingField; value: string } | null): void => {
      const cur = this._modeSettingPreview;
      if (cur?.field === next?.field && cur?.value === next?.value) return;
      this._modeSettingPreview = next;
      this._renderModeSettingDescs(this._getLobbyGameMode());
    };
    const optionUnder = (e: Event): { field: ModeSettingField; value: string } | null =>
      readModeSettingButton((e.target as HTMLElement | null)?.closest?.<HTMLElement>('.lobby-seg-btn'));
    for (const panel of [
      this.lobbySiegePanel,
      this.lobbyMonolithPanel,
      this.lobbyGauntletPanel,
      this.lobbyDoomsdayPanel,
      this.lobbyNomadicPanel,
    ]) {
      if (!panel || typeof panel.addEventListener !== 'function') continue;
      panel.addEventListener('pointerover', (e: Event) => setModeSettingPreview(optionUnder(e)), listenerOptions(this));
      panel.addEventListener('pointerleave', () => setModeSettingPreview(null), listenerOptions(this));
      panel.addEventListener('focusin', (e: Event) => setModeSettingPreview(optionUnder(e)), listenerOptions(this));
      panel.addEventListener('focusout', () => setModeSettingPreview(null), listenerOptions(this));
    }

    // Left column tabs: Commanders & Rules vs Tactical Mutators
    const lobbyLeftTabs = this.lobbyLeftTabs;
    if (lobbyLeftTabs) {
      const getLeftTabs = (): HTMLElement[] => [...lobbyLeftTabs.querySelectorAll<HTMLElement>('[role="tab"]')];
      lobbyLeftTabs.addEventListener(
        'click',
        (e: MouseEvent) => {
          const tab = (e.target as HTMLElement | null)?.closest<HTMLElement>('[role="tab"]');
          if (!tab) return;
          this._selectLeftTab(tab.dataset.leftTab || 'setup');
          this.onUiClick();
        },
        listenerOptions(this)
      );
      lobbyLeftTabs.addEventListener(
        'keydown',
        (e: KeyboardEvent) => {
          handleRovingTabKeydown(e, getLeftTabs(), (tab) => {
            this._selectLeftTab(tab.dataset.leftTab || 'setup');
            this.onUiClick();
          });
        },
        listenerOptions(this)
      );
    }

    // Category tablist (click + arrow-key roving focus per WAI-ARIA / modern-web-guidance tabs)
    const lobbyMapTabs = this.lobbyMapTabs;
    if (lobbyMapTabs) {
      const getTabs = (): HTMLElement[] => [...lobbyMapTabs.querySelectorAll<HTMLElement>('[role="tab"]')];
      lobbyMapTabs.addEventListener(
        'click',
        (e: MouseEvent) => {
          const tab = (e.target as HTMLElement | null)?.closest<HTMLElement>('[role="tab"]');
          if (!tab) return;
          this._selectMapCategory(tab.dataset.category || '2');
          this.onUiClick();
        },
        listenerOptions(this)
      );
      lobbyMapTabs.addEventListener(
        'keydown',
        (e: KeyboardEvent) => {
          handleRovingTabKeydown(e, getTabs(), (tab) => {
            this._selectMapCategory(tab.dataset.category || '2');
            this.onUiClick();
          });
        },
        listenerOptions(this)
      );
    }

    const commitProceduralChange = ({
      syncBrowser = true,
      playClick = true,
      afterSync,
    }: { syncBrowser?: boolean; playClick?: boolean; afterSync?: () => void } = {}): void => {
      if (syncBrowser) this.frontMapBrowser?.syncProceduralControls(this.lobbyState.procedural);
      afterSync?.();
      this._renderSummaryPill();
      if (this.lobbyState.procedural.enabled || this.lobbyState.mapId === 'procedural') {
        this._schedulePreviewRender(40);
      }
      this._notifyMpHostConfig();
      if (playClick) this.onUiClick();
    };

    // Procedural player count segmented buttons (debounced preview redraw)
    if (this.procPlayersGroup) {
      this.procPlayersGroup.addEventListener(
        'click',
        (e: MouseEvent) => {
          const btn = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-players]');
          if (!btn) return;
          const rawP = Number(btn.dataset.players);
          if (![2, 3, 4, 5, 6].includes(rawP)) return;
          const p = this._isSiegeMode() ? Math.min(4, rawP) : rawP;
          this.lobbyState.procedural.players = p;
          if (this._isSiegeMode()) {
            const minP = this._lobbyMode === 'multiplayer' ? 2 : 1;
            this.lobbyState.siegePlayers = Math.max(minP, Math.min(4, p));
          }
          this._resetTeamsToFFA(p);
          commitProceduralChange({
            syncBrowser: false,
            afterSync: () => {
              this._renderProceduralControls();
              this._renderRoster();
            },
          });
        },
        listenerOptions(this)
      );
    }

    // Procedural selects & seed input (40ms debounce for buttery 60 FPS scrubbing)
    const onProcSelect = (
      el: HTMLSelectElement | null,
      key: 'theme' | 'resources' | 'urbanDensity' | 'waterLevel'
    ): void => {
      if (!el) return;
      el.addEventListener(
        'change',
        () => {
          this.lobbyState.procedural[key] = el.value;
          commitProceduralChange();
        },
        listenerOptions(this)
      );
    };
    onProcSelect(this.procTheme, 'theme');
    onProcSelect(this.procResources, 'resources');
    onProcSelect(this.procUrban, 'urbanDensity');
    onProcSelect(this.procWater, 'waterLevel');

    const procSeed = this.procSeed;
    if (procSeed) {
      procSeed.addEventListener(
        'input',
        () => {
          this.lobbyState.procedural.seedText = procSeed.value;
          this.lobbyState.procedural.seed = parseSeedValue(procSeed.value);
          commitProceduralChange({ playClick: false });
        },
        listenerOptions(this)
      );
    }

    if (this.btnProcRandomize) {
      this.btnProcRandomize.addEventListener(
        'click',
        () => {
          const nextSeed = 10000 + Math.floor(Math.random() * 899999);
          this.lobbyState.procedural.seed = nextSeed;
          this.lobbyState.procedural.seedText = String(nextSeed);
          if (this.procSeed) this.procSeed.value = String(nextSeed);
          commitProceduralChange();
        },
        listenerOptions(this)
      );
    }

    // Starting credits segmented buttons
    if (this.lobbyCreditsGroup) {
      this.lobbyCreditsGroup.addEventListener(
        'click',
        (e: MouseEvent) => {
          if (this._lobbyMode === 'multiplayer' && this.mpState.role === 'guest') return;
          const btn = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-credits]');
          if (!btn) return;
          const credits = Number(btn.dataset.credits);
          if (!Number.isFinite(credits) || credits <= 0) return;
          this.lobbyState.startingCredits = credits;
          this._renderCreditsGroup();
          this._renderSummaryPill();
          this._notifyMpHostConfig();
          this.onUiClick();
        },
        listenerOptions(this)
      );
    }

    const handleGauntletPlayersBtn = (btn: HTMLElement): void => {
      if ((btn as HTMLButtonElement).disabled) return;
      if (this._lobbyMode === 'multiplayer' && this.mpState.role === 'guest') return;
      const nextCount = this._lobbyMode === 'multiplayer' ? 2 : 1;
      this._setGauntletPlayerCount(nextCount);
      this.onUiClick();
    };

    // Team quick presets & Siege defender / Gauntlet commander count selector
    if (this.lobbyTeamPresets) {
      this.lobbyTeamPresets.addEventListener(
        'click',
        (e: MouseEvent) => {
          const gauntletBtn = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-gauntlet-players]');
          if (gauntletBtn) {
            handleGauntletPlayersBtn(gauntletBtn);
            return;
          }
          const siegeBtn = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-siege-players]');
          if (siegeBtn) {
            if (this._lobbyMode === 'multiplayer' && this.mpState.role === 'guest') return;
            const minP = this._lobbyMode === 'multiplayer' ? 2 : 1;
            const mapMax =
              !this.lobbyState.procedural.enabled &&
              this.lobbyState.mapId !== 'procedural' &&
              !SURVIVAL_MAP_BY_ID[this.lobbyState.mapId]
                ? MAPS[this.lobbyState.mapId]?.players || 4
                : 4;
            const nextCount = Math.max(minP, Math.min(4, mapMax, Number(siegeBtn.dataset.siegePlayers) || minP));
            this._setSiegeDefenderCount(nextCount);
            this.onUiClick();
            return;
          }
          const monolithPresetBtn = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-monolith-preset]');
          if (monolithPresetBtn) {
            if (this._lobbyMode === 'multiplayer' && this.mpState.role === 'guest') return;
            const count = this._getActivePlayerCount();
            const preset = monolithPresetBtn.dataset.monolithPreset || '';
            if (preset === 'swap') {
              swapMonolithSlotRoles(this.lobbyState.slots, count);
            } else if (preset === '2v2' && count >= 4) {
              for (let i = 0; i < count; i++) {
                this.lobbyState.slots[i].siegeRole = i < 2 ? 'defender' : 'attacker';
              }
              normalizeMonolithSlotRoles(this.lobbyState.slots, count);
            } else if (preset === '1v3' || preset === '1v2' || preset === '1v1') {
              for (let i = 0; i < count; i++) {
                this.lobbyState.slots[i].siegeRole = i === 0 ? 'defender' : 'attacker';
              }
              normalizeMonolithSlotRoles(this.lobbyState.slots, count);
            } else if (preset === '2v1' && count >= 3) {
              for (let i = 0; i < count; i++) {
                this.lobbyState.slots[i].siegeRole = i < 2 ? 'defender' : 'attacker';
              }
              normalizeMonolithSlotRoles(this.lobbyState.slots, count);
            }
            if (this._lobbyMode === 'multiplayer' && this.mpState.role === 'host') {
              if (preset === 'swap') {
                this.onMultiplayerLobbyConfigChange({ swapMonolithSides: true });
              } else {
                this.onMultiplayerLobbyConfigChange({
                  monolithSlotRoles: this.lobbyState.slots
                    .slice(0, count)
                    .map((s) => (s.siegeRole === 'defender' ? 'defender' : 'attacker')),
                });
              }
            }
            this._renderMonolithPanel();
            this._renderRoster();
            this._renderMapPreview();
            this._renderSummaryPill();
            this.onUiClick();
            return;
          }
          const btn = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-preset]');
          if (!btn) return;
          if (this._lobbyMode === 'multiplayer' && this.mpState.role === 'guest') return;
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
        },
        listenerOptions(this)
      );
    }

    // Top-level Game Mode selector (Skirmish | Siege Protocol | Monolith Siege | Doomsday Protocol | Nomadic Protocol | Tactical Gauntlet)
    if (this.lobbyGamemodeToggle) {
      this.lobbyGamemodeToggle.addEventListener(
        'click',
        (e: MouseEvent) => {
          if (this._lobbyMode === 'multiplayer' && this.mpState.role === 'guest') return;
          const btn = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-game-mode]');
          if (!btn) return;
          const rawMode = btn.dataset.gameMode;
          const nextMode =
            rawMode === 'siege_protocol'
              ? 'siege_protocol'
              : rawMode === 'monolith_siege'
                ? 'monolith_siege'
                : rawMode === 'superweapon_race'
                  ? 'superweapon_race'
                  : rawMode === 'nomadic_mcv'
                    ? 'nomadic_mcv'
                    : rawMode === 'tactical_gauntlet'
                      ? 'tactical_gauntlet'
                      : 'skirmish';
          this._selectGameMode(nextMode);
          this.onUiClick();
        },
        listenerOptions(this)
      );
    }

    // Monolith Siege Settings Panel (Role Assignment + Swap Sides, Siege Duration, Citadel Tier)
    const updateMonolithCfg = (patch: Partial<MonolithSiegeConfig>): void => {
      if (this._lobbyMode === 'multiplayer' && this.mpState.role === 'guest') return;
      this.lobbyState.monolithSiegeConfig = normalizeMonolithSiegeConfig({
        ...(this.lobbyState.monolithSiegeConfig || MONOLITH_SIEGE_CONFIG.defaults),
        ...patch,
      });
      this._renderMonolithPanel();
      this._renderSummaryPill();
      this._notifyMpHostConfig();
      this.onUiClick();
    };
    this.btnMonolithSwapSides?.addEventListener(
      'click',
      () => {
        if (this._lobbyMode === 'multiplayer' && this.mpState.role === 'guest') return;
        const count = this._getActivePlayerCount();
        swapMonolithSlotRoles(this.lobbyState.slots, count);
        if (this._lobbyMode === 'multiplayer' && this.mpState.role === 'host') {
          this.onMultiplayerLobbyConfigChange({ swapMonolithSides: true });
        }
        this._renderMonolithPanel();
        this._renderRoster();
        this._renderMapPreview();
        this._renderSummaryPill();
        this.onUiClick();
      },
      listenerOptions(this)
    );
    this.monolithRoleGroup?.addEventListener(
      'click',
      (e: MouseEvent) => {
        const target = e.target as HTMLElement | null;
        const count = this._getActivePlayerCount();
        const roleBtn = target?.closest<HTMLElement>('[data-monolith-role]');
        if (!roleBtn?.dataset.monolithRole) return;
        const wantRole: SiegeRole = roleBtn.dataset.monolithRole === 'attacker' ? 'attacker' : 'defender';
        const isMp =
          this._lobbyMode === 'multiplayer' && (this.mpState.role === 'host' || this.mpState.role === 'guest');
        const localIdx = isMp && this.mpState.localTeam >= 0 ? this.mpState.localTeam : 0;
        if (isMp && this.mpState.role === 'guest') {
          this.onMultiplayerMySlotChange({ siegeRole: wantRole });
          this.onUiClick();
          return;
        }
        setMonolithSlotRole(this.lobbyState.slots, localIdx, wantRole, count);
        if (isMp && this.mpState.role === 'host') {
          this.onMultiplayerHostSlotChange(localIdx, { siegeRole: wantRole });
        }
        this._renderMonolithPanel();
        this._renderRoster();
        this._renderMapPreview();
        this._renderSummaryPill();
        this.onUiClick();
      },
      listenerOptions(this)
    );
    this.monolithDurationGroup?.addEventListener(
      'click',
      (e: MouseEvent) => {
        const btn = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-monolith-duration]');
        if (!btn?.dataset.monolithDuration) return;
        const siegeDurationSec = Number(btn.dataset.monolithDuration) as MonolithSiegeDurationSec;
        if (![900, 1200, 1500].includes(siegeDurationSec)) return;
        updateMonolithCfg({ siegeDurationSec });
      },
      listenerOptions(this)
    );
    this.monolithTierGroup?.addEventListener(
      'click',
      (e: MouseEvent) => {
        const btn = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-monolith-tier]');
        if (!btn?.dataset.monolithTier) return;
        const citadelTier: CitadelTier = btn.dataset.monolithTier === 'fortified' ? 'fortified' : 'standard';
        updateMonolithCfg({ citadelTier });
      },
      listenerOptions(this)
    );

    // Nomadic Protocol Settings Panel (Depletion Rate, Sudden Death MCV, Footprint Cap)
    const updateNomadicCfg = (patch: Partial<NomadicConfig>): void => {
      if (this._lobbyMode === 'multiplayer' && this.mpState.role === 'guest') return;
      this.lobbyState.nomadicConfig = normalizeNomadicConfig({
        ...(this.lobbyState.nomadicConfig || NOMADIC_PROTOCOL_CONFIG.defaults),
        ...patch,
      });
      this._renderNomadicPanel();
      this._renderSummaryPill();
      this._notifyMpHostConfig();
      this.onUiClick();
    };
    this.nomadicDepletionGroup?.addEventListener(
      'click',
      (e: MouseEvent) => {
        const btn = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-nomadic-depletion]');
        if (!btn?.dataset.nomadicDepletion) return;
        const depletionRate: NomadicDepletionRate = btn.dataset.nomadicDepletion === 'extreme' ? 'extreme' : 'fast';
        updateNomadicCfg({ depletionRate });
      },
      listenerOptions(this)
    );
    this.nomadicSuddenDeathGroup?.addEventListener(
      'click',
      (e: MouseEvent) => {
        const btn = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-nomadic-sudden-death]');
        if (!btn?.dataset.nomadicSuddenDeath) return;
        const suddenDeathMcv = btn.dataset.nomadicSuddenDeath !== 'off';
        updateNomadicCfg({ suddenDeathMcv });
      },
      listenerOptions(this)
    );
    this.nomadicCapGroup?.addEventListener(
      'click',
      (e: MouseEvent) => {
        const btn = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-nomadic-cap]');
        if (!btn?.dataset.nomadicCap) return;
        const buildingCap = Number(btn.dataset.nomadicCap);
        if (!Number.isFinite(buildingCap)) return;
        updateNomadicCfg({ buildingCap });
      },
      listenerOptions(this)
    );

    // Doomsday Protocol Settings Panel (Catalyst Cap, Economy Pace, Wonder Countdown)
    const updateDoomsdayCfg = (patch: Partial<SuperweaponRaceConfig>): void => {
      if (this._lobbyMode === 'multiplayer' && this.mpState.role === 'guest') return;
      this.lobbyState.superweaponConfig = normalizeSuperweaponRaceConfig({
        ...(this.lobbyState.superweaponConfig || SUPERWEAPON_RACE_CONFIG.defaults),
        ...patch,
      });
      this._renderDoomsdayPanel();
      this._renderSummaryPill();
      this._notifyMpHostConfig();
      this.onUiClick();
    };
    this.doomsdayCapGroup?.addEventListener(
      'click',
      (e: MouseEvent) => {
        const btn = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-doomsday-cap]');
        if (!btn?.dataset.doomsdayCap) return;
        const rawCap = btn.dataset.doomsdayCap;
        const catalystCap: SuperweaponCatalystCap = rawCap === 'unlimited' ? 'unlimited' : rawCap === '1' ? 1 : 2;
        updateDoomsdayCfg({ catalystCap });
      },
      listenerOptions(this)
    );
    this.doomsdayPaceGroup?.addEventListener(
      'click',
      (e: MouseEvent) => {
        const btn = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-doomsday-pace]');
        if (!btn?.dataset.doomsdayPace) return;
        const economyPace: SuperweaponEconomyPace = btn.dataset.doomsdayPace === 'overdrive' ? 'overdrive' : 'fast';
        updateDoomsdayCfg({ economyPace });
      },
      listenerOptions(this)
    );
    this.doomsdayWonderGroup?.addEventListener(
      'click',
      (e: MouseEvent) => {
        const btn = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-doomsday-wonder]');
        if (!btn?.dataset.doomsdayWonder) return;
        const wonderCountdownSec = Number(btn.dataset.doomsdayWonder);
        if (!Number.isFinite(wonderCountdownSec)) return;
        updateDoomsdayCfg({ wonderCountdownSec });
      },
      listenerOptions(this)
    );

    // Tactical Gauntlet Settings Panel (Operation, Strike Loadout, Difficulty, 1P/2P Co-op)
    const updateGauntletCfg = (patch: Partial<GauntletConfig>, refreshCards = false): void => {
      if (this._lobbyMode === 'multiplayer' && this.mpState.role === 'guest') return;
      const nextCfg = normalizeGauntletConfig({
        ...(this.lobbyState.gauntletConfig || TACTICAL_GAUNTLET_CONFIG.defaults),
        ...patch,
      });
      this.lobbyState.gauntletConfig = nextCfg;
      if (patch.operationId && GAUNTLET_MAP_BY_ID[nextCfg.operationId]) {
        this.lobbyState.mapId = nextCfg.operationId;
        this.lobbyState.procedural.enabled = false;
      }
      this._renderGauntletPanel();
      if (refreshCards) {
        this._renderMapCards();
        this._renderMapPreview();
      }
      this._renderSummaryPill();
      this._notifyMpHostConfig();
      this.onUiClick();
    };
    this.gauntletOperationGroup?.addEventListener(
      'click',
      (e: MouseEvent) => {
        const btn = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-gauntlet-operation]');
        if (!btn?.dataset.gauntletOperation) return;
        updateGauntletCfg({ operationId: btn.dataset.gauntletOperation as GauntletOperationId }, true);
      },
      listenerOptions(this)
    );
    this.gauntletLoadoutGroup?.addEventListener(
      'click',
      (e: MouseEvent) => {
        const btn = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-gauntlet-loadout]');
        if (!btn?.dataset.gauntletLoadout) return;
        updateGauntletCfg({ loadout: btn.dataset.gauntletLoadout as GauntletLoadoutId }, false);
      },
      listenerOptions(this)
    );
    this.gauntletDifficultyGroup?.addEventListener(
      'click',
      (e: MouseEvent) => {
        const btn = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-gauntlet-difficulty]');
        if (!btn?.dataset.gauntletDifficulty) return;
        updateGauntletCfg({ difficulty: btn.dataset.gauntletDifficulty as GauntletDifficulty }, false);
      },
      listenerOptions(this)
    );
    this.gauntletCoopGroup?.addEventListener(
      'click',
      (e: MouseEvent) => {
        const btn = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-gauntlet-players]');
        if (!btn?.dataset.gauntletPlayers) return;
        handleGauntletPlayersBtn(btn);
      },
      listenerOptions(this)
    );

    // Siege Protocol Settings Panel (Variant, Difficulty, Defeat Rule)
    const updateSiegeCfg = (patch: Partial<SiegeConfig>, refreshCards = false): void => {
      if (this._lobbyMode === 'multiplayer' && this.mpState.role === 'guest') return;
      this.lobbyState.siegeConfig = normalizeSiegeConfig({
        ...(this.lobbyState.siegeConfig || SIEGE_PROTOCOL_CONFIG.defaults),
        ...patch,
      });
      this._renderSiegePanel();
      this._syncMutatorVisibility();
      if (refreshCards) this._renderMapCards();
      this._renderSummaryPill();
      this._notifyMpHostConfig();
      this.onUiClick();
    };
    this.siegeVariantGroup?.addEventListener(
      'click',
      (e: MouseEvent) => {
        const btn = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-siege-variant]');
        if (!btn?.dataset.siegeVariant) return;
        updateSiegeCfg({ variant: btn.dataset.siegeVariant as SiegeVariant }, true);
      },
      listenerOptions(this)
    );
    this.siegeDifficultyGroup?.addEventListener(
      'click',
      (e: MouseEvent) => {
        const btn = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-siege-difficulty]');
        if (!btn?.dataset.siegeDifficulty) return;
        updateSiegeCfg({ difficulty: btn.dataset.siegeDifficulty as SiegeDifficulty }, true);
      },
      listenerOptions(this)
    );
    this.siegeDefeatGroup?.addEventListener(
      'click',
      (e: MouseEvent) => {
        const btn = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-siege-defeat]');
        if (!btn?.dataset.siegeDefeat) return;
        updateSiegeCfg({ defeatRule: btn.dataset.siegeDefeat as SiegeDefeatRule }, false);
      },
      listenerOptions(this)
    );

    // Siege Protocol "Include Skirmish Maps" toggle
    this.lobbySiegeIncludeSkirmish?.addEventListener(
      'change',
      () => {
        if (this._lobbyMode === 'multiplayer' && this.mpState.role === 'guest') return;
        this._setIncludeSkirmishMaps(Boolean(this.lobbySiegeIncludeSkirmish?.checked));
        this.onUiClick();
      },
      listenerOptions(this)
    );

    // Roving tabindex + ArrowLeft/ArrowRight/Home/End across all Match Setup & Map Browser segmented groups
    for (const group of [
      this.procPlayersGroup,
      this.lobbyCreditsGroup,
      this.lobbyTeamPresets,
      this.monolithRoleGroup,
      this.monolithDurationGroup,
      this.monolithTierGroup,
      this.nomadicDepletionGroup,
      this.nomadicSuddenDeathGroup,
      this.nomadicCapGroup,
      this.doomsdayCapGroup,
      this.doomsdayPaceGroup,
      this.doomsdayWonderGroup,
      this.gauntletOperationGroup,
      this.gauntletLoadoutGroup,
      this.gauntletDifficultyGroup,
      this.gauntletCoopGroup,
      this.siegeVariantGroup,
      this.siegeDifficultyGroup,
      this.siegeDefeatGroup,
    ]) {
      bindRovingGroup(group, { itemSelector: 'button' }, listenerOptions(this));
    }

    // Lobby Settings, Saves & Field Manual buttons (stacked native <dialog> modals)
    this.btnLobbySettings?.addEventListener(
      'click',
      () => {
        this.onUiClick();
        this.openCommandMenu({ menuOnly: true });
      },
      listenerOptions(this)
    );

    this.btnLobbySaves?.addEventListener(
      'click',
      () => {
        this.onUiClick();
        this.onOpenSaves();
      },
      listenerOptions(this)
    );

    this.btnLobbyHelp?.addEventListener(
      'click',
      () => {
        this.onUiClick();
        this.openHelp({ currentlyPaused: true });
      },
      listenerOptions(this)
    );

    this.btnResumeAutosave?.addEventListener(
      'click',
      () => {
        if (this._isPauseMenu && this.hasActiveMatch) {
          this.onUiClick();
          this.skirmishDialog?.close('cancel');
          return;
        }
        this.hasActiveMatch = true;
        this.onUiClick();
        this.onResumeAutosave();
      },
      listenerOptions(this)
    );

    this.btnDiscardAutosave?.addEventListener(
      'click',
      () => {
        this.onUiClick();
        this.setAutosaveInfo(null);
        this.onDiscardAutosave();
      },
      listenerOptions(this)
    );

    this.btnSetupBack?.addEventListener(
      'click',
      () => {
        this.onUiClick();
        if (this.mpState.role === 'offline') this.setLobbyMode('solo');
        this.setFrontView('menu');
      },
      listenerOptions(this)
    );

    this.btnMapsBack?.addEventListener(
      'click',
      () => {
        this.onUiClick();
        if (this.frontMapBrowser) {
          this.frontMapBrowser.cancel();
        } else {
          this.setFrontView('setup');
        }
      },
      listenerOptions(this)
    );

    // Multiplayer Host / Join / Leave / Copy / SDP / Chat / Launch / Ready / Live Callsign
    const saveCallsign = (name: string): void => {
      try {
        localStorage.setItem('malfuture_callsign', name);
      } catch {
        // Ignore storage failures
      }
    };
    try {
      const savedName = (localStorage.getItem('malfuture_callsign') || '').trim();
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
    ownCleanup(this, () => {
      if (liveCallsignTimer) clearTimeout(liveCallsignTimer);
    });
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
    mpCallsignInput?.addEventListener(
      'input',
      () => {
        const val = mpCallsignInput.value;
        const trimmed = val.trim().slice(0, 18);
        if (this.mpCallsignLiveInput && this.mpCallsignLiveInput !== document.activeElement) {
          this.mpCallsignLiveInput.value = val;
        }
        if (trimmed) saveCallsign(trimmed);
      },
      listenerOptions(this)
    );
    mpCallsignInput?.addEventListener(
      'change',
      () => {
        const clean = commitCallsign(mpCallsignInput.value, { normalizeInput: true });
        mpCallsignInput.value = clean;
      },
      listenerOptions(this)
    );
    mpCallsignInput?.addEventListener(
      'blur',
      () => {
        const clean = commitCallsign(mpCallsignInput.value, { normalizeInput: true });
        mpCallsignInput.value = clean;
      },
      listenerOptions(this)
    );

    const mpCallsignLiveInput = this.mpCallsignLiveInput;
    mpCallsignLiveInput?.addEventListener(
      'input',
      () => {
        const val = mpCallsignLiveInput.value;
        const trimmed = val.trim().slice(0, 18);
        if (trimmed) {
          saveCallsign(trimmed);
          if (this.mpCallsignInput && this.mpCallsignInput !== document.activeElement) {
            this.mpCallsignInput.value = trimmed;
          }
        }
        if (liveCallsignTimer !== null) clearTimeout(liveCallsignTimer);
        liveCallsignTimer = setTimeout(() => {
          if (val.trim()) commitCallsign(val, { normalizeInput: false, sendLive: true });
        }, 220);
      },
      listenerOptions(this)
    );
    mpCallsignLiveInput?.addEventListener(
      'change',
      () => {
        if (liveCallsignTimer !== null) clearTimeout(liveCallsignTimer);
        commitCallsign(mpCallsignLiveInput.value, { normalizeInput: true, sendLive: true });
      },
      listenerOptions(this)
    );
    mpCallsignLiveInput?.addEventListener(
      'blur',
      () => {
        if (liveCallsignTimer !== null) clearTimeout(liveCallsignTimer);
        commitCallsign(mpCallsignLiveInput.value, { normalizeInput: true, sendLive: true });
      },
      listenerOptions(this)
    );
    mpCallsignLiveInput?.addEventListener(
      'keydown',
      (e: KeyboardEvent) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          if (liveCallsignTimer !== null) clearTimeout(liveCallsignTimer);
          commitCallsign(mpCallsignLiveInput.value, { normalizeInput: true, sendLive: true });
          mpCallsignLiveInput.blur();
        }
      },
      listenerOptions(this)
    );
    this.btnMpManualOffer?.addEventListener(
      'click',
      () => {
        this.onUiClick();
        this.onManualCreateOffer(getCallsign());
      },
      listenerOptions(this)
    );
    this.btnMpManualAccept?.addEventListener(
      'click',
      () => {
        const tok = (this.mpManualOfferIn?.value || '').trim();
        if (!tok) return;
        this.onUiClick();
        this.onManualAcceptOffer(tok, getCallsign());
      },
      listenerOptions(this)
    );
    this.btnMpManualComplete?.addEventListener(
      'click',
      () => {
        const tok = (this.mpManualAnswerIn?.value || '').trim();
        if (!tok) return;
        this.onUiClick();
        this.onManualCompleteAnswer(tok);
      },
      listenerOptions(this)
    );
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
    const next = this.frontViewHost ? this.frontViewHost.showView(view) : view;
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
      const el = document.getElementById(`${field}-desc`);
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
      const descEl = typeof document !== 'undefined' ? document.getElementById('gauntlet-players-desc') : null;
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
    const load = keepTrying(() => import('./presetCardGraphs.js'))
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
    if (index === 0 && this._getLobbyGameMode() === 'skirmish')
      legendBadge(this.lobbyFactionBrief, this.lobbyState.slots[index]?.faction, this.campaignStorage?.legends);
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
    if (!el) return;
    const min = Number(el.min || 0);
    const max = Number(el.max || 100);
    const val = Number(el.value);
    const pct = max > min ? Math.max(0, Math.min(100, ((val - min) / (max - min)) * 100)) : 0;
    el.style.setProperty('--attr-min', String(min));
    el.style.setProperty('--attr-max', String(max));
    el.style.setProperty('--control-value', String(val));
    el.style.setProperty('--v', `${pct.toFixed(1)}%`);
    if (outEl) outEl.textContent = `${Math.round(val)}${suffix}`;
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
    syncChk(this.setVoicesDisabled, settings.voicesDisabled);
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
    if (this.setMatchIntro && settings.matchIntroMode != null) {
      this.setMatchIntro.value = normalizeMatchIntroMode(settings.matchIntroMode);
    }
    syncChk(this.setResetCamera, settings.resetCameraAtStart);
    if (this.setColorblindMode && settings.colorblindMode != null) {
      this.setColorblindMode.value = normalizeColorblindMode(settings.colorblindMode);
    }
    syncChk(this.setCaptions, settings.captionsEnabled);
    syncChk(this.setSoundCaptions, settings.soundCaptionsEnabled);
    if (this.setReducedMotion && settings.reducedMotionMode != null) {
      this.setReducedMotion.value = normalizeReducedMotionMode(settings.reducedMotionMode);
    }
    syncRange(this.setHudScale, this.valHudScale, settings.hudScale);
    if (settings.keybinds) {
      this.setKeybinds(settings.keybinds);
    }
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
    if (typeof document !== 'undefined' && settings.simSpeed != null) {
      const simSpeedGroup = document.getElementById('set-sim-speed-group');
      if (simSpeedGroup) {
        for (const btn of simSpeedGroup.querySelectorAll<HTMLButtonElement>('.seg-speed-btn')) {
          const active = Number(btn.dataset.simSpeed || 1) === Number(settings.simSpeed);
          btn.classList.toggle('active', active);
          btn.setAttribute('aria-pressed', String(active));
        }
      }
    }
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

  openSettings(settings: DialogsSettingsState = {}, { currentlyPaused = false } = {}): void {
    if (!this.settingsDialog || this.settingsDialog.open) return;
    if (!this.skirmishDialog?.open) {
      this._wasPausedBeforeModal = currentlyPaused;
    }
    this.applySettingsToUI(settings);
    this.syncFtueUi();
    this._syncGraphicsChip();
    this._markDialogOpened?.(this.settingsDialog);
    this.settingsDialog.showModal();
    this.onPauseChange(true);
  }

  _syncGraphicsChip(): void {
    const text = graphicsChipLabel(this.rendererName?.() ?? '');
    const row = document.getElementById('set-graphics-chip-row');
    const value = document.getElementById('set-graphics-chip');
    if (value) value.textContent = text;
    if (row) row.hidden = !text;
  }

  setHdrStatus(hdrStatus?: HdrStatus | null): void {
    if (!this.setHdrStatusEl) return;
    if (!hdrStatus) {
      this.setHdrStatusEl.textContent = t('uiFront.settings.hdr.sdr', undefined, 'SDR Display');
      return;
    }
    if (hdrStatus.fullRange && (hdrStatus.colorSpace === 'display-p3-linear' || hdrStatus.displayColorCaps?.p3Gamut)) {
      this.setHdrStatusEl.textContent = t('uiFront.settings.hdr.hdrP3', undefined, 'HDR P3 Active');
    } else if (hdrStatus.fullRange) {
      this.setHdrStatusEl.textContent = t('uiFront.settings.hdr.hdrActive', undefined, 'HDR Active');
    } else if (hdrStatus.displayColorCaps?.p3Gamut) {
      this.setHdrStatusEl.textContent = t('uiFront.settings.hdr.wideP3', undefined, 'Wide-Gamut P3');
    } else {
      this.setHdrStatusEl.textContent = t('uiFront.settings.hdr.sdr', undefined, 'SDR Display');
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
        this.voicePackStatus.textContent = t('uiFront.settings.voice.installing', undefined, 'INSTALLING PACK…');
      } else if (localAvailable || status === 'available') {
        this.voicePackStatus.textContent = t('uiFront.settings.voice.ready', undefined, 'ON-DEVICE READY');
      } else if (status === 'downloadable') {
        this.voicePackStatus.textContent = t('uiFront.settings.voice.downloadable', undefined, 'PACK DOWNLOADABLE');
      } else if (status === 'legacy' && supported) {
        this.voicePackStatus.textContent = t('uiFront.settings.voice.browserSpeech', undefined, 'BROWSER SPEECH');
      } else if (error) {
        this.voicePackStatus.textContent = t('uiFront.settings.voice.unavailable', undefined, 'UNAVAILABLE');
      } else {
        this.voicePackStatus.textContent = supported
          ? String(status).toUpperCase()
          : t('uiFront.settings.voice.unsupported', undefined, 'UNSUPPORTED');
      }
    }
    if (this.btnInstallVoicePack) {
      const canInstall = Boolean(supported && status === 'downloadable' && !downloading);
      this.btnInstallVoicePack.disabled = !canInstall;
      const labels = {
        installing: t('uiFront.settings.voice.btnInstalling', undefined, 'Installing…'),
        ready: t('uiFront.settings.voice.btnReady', undefined, 'Voice Pack Ready'),
        browser: t('uiFront.settings.voice.btnBrowserSpeech', undefined, 'Browser Speech Active'),
        install: t('uiFront.settings.voice.btnInstall', undefined, 'INSTALL VOICE PACK'),
      };
      reserveButtonLabels(this.btnInstallVoicePack, ...Object.values(labels));
      this.btnInstallVoicePack.textContent =
        downloading || status === 'downloading'
          ? labels.installing
          : localAvailable || status === 'available'
            ? labels.ready
            : status === 'legacy' && supported
              ? labels.browser
              : labels.install;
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
      const labels = {
        downloading: t('uiFront.settings.localAi.btnDownloading', undefined, 'Downloading AI…'),
        retry: t('uiFront.settings.localAi.btnRetry', undefined, 'Retry Download'),
        ready: t('uiFront.settings.localAi.btnReady', undefined, 'On-Device AI Ready'),
        download: t('uiFront.settings.localAi.btnDownload', undefined, 'Download On-Device AI'),
      };
      reserveButtonLabels(this.btnDownloadLocalAi, ...Object.values(labels));
      this.btnDownloadLocalAi.textContent =
        downloading && !stalled
          ? labels.downloading
          : stalled
            ? labels.retry
            : availability === 'available'
              ? labels.ready
              : labels.download;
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
      if (isTauriRuntime()) {
        this.btnFullscreenRts.hidden = true;
      } else {
        this.btnFullscreenRts.hidden = false;
        setToggleLabel(
          this.btnFullscreenRts,
          fullscreen,
          t('uiFront.settings.fullscreen.exit', undefined, 'EXIT FULLSCREEN'),
          t('uiFront.settings.fullscreen.enter', undefined, 'FULLSCREEN RTS MODE')
        );
      }
    }
    if (!this.nativeRtsStatus) return;
    this.nativeRtsStatus.textContent = getNativeRtsStatusText({ enabled, fullscreen, keyboardLocked, pointerLocked });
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
    if (!this.commandMenuDialog || this.commandMenuDialog.open) return;
    const opener = document.activeElement;
    this._commandMenuReturnFocus =
      opener instanceof HTMLElement && opener !== document.body ? opener : document.getElementById('btn-menu');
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
    if (this.helpHotkeyFilter) {
      this.helpHotkeyFilter.addEventListener(
        'input',
        () => {
          this._helpQuery = this.helpHotkeyFilter?.value || '';
          this._renderHelpHotkeys();
        },
        listenerOptions(this)
      );
    }
    if (this.helpHotkeyCats) {
      this.helpHotkeyCats.addEventListener(
        'click',
        (e: MouseEvent) => {
          const btn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>('[data-cat]');
          if (!btn) return;
          this._helpCategory = btn.dataset.cat || 'ALL';
          for (const el of this.helpHotkeyCats?.querySelectorAll<HTMLButtonElement>('[data-cat]') || []) {
            const active = el === btn;
            el.classList.toggle('on', active);
            el.classList.toggle('active', active);
            el.setAttribute('aria-pressed', String(active));
          }
          this._renderHelpHotkeys();
          this.onUiClick();
        },
        listenerOptions(this)
      );
    }
    this._renderHelpHotkeys();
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
        const badge = document.querySelector<HTMLElement>(`#${id} .k`);
        if (badge) badge.textContent = formatKeyCodeLabel(this._keybinds[action]);
      }
      const resumeKey = document.querySelector<HTMLElement>('#btn-cmd-resume .k');
      if (resumeKey) resumeKey.textContent = formatKeyCodeLabel(this._keybinds.pauseAlt);
      const techCloseKey = document.querySelector<HTMLElement>('#tech-dialog .dh-esc');
      if (techCloseKey) techCloseKey.textContent = formatKeyCodeLabel(this._keybinds.techTree);
      const btnSettings = document.getElementById('btn-settings');
      if (btnSettings) btnSettings.setAttribute('data-tip-keys', formatKeyCodeLabel(this._keybinds.settings));
      const btnMute = document.getElementById('btn-mute');
      if (btnMute) btnMute.setAttribute('data-tip-keys', formatKeyCodeLabel(this._keybinds.muteSfx));
      const btnMusic = document.getElementById('btn-music');
      if (btnMusic) btnMusic.setAttribute('data-tip-keys', formatKeyCodeLabel(this._keybinds.muteMusic));
      const btnPause = document.getElementById('btn-pause');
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

  private _cancelKeybindCapture(): void {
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
  private _renderKeybindRows(): void {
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
    const all = getManualHotkeys(this._helpFaction, this._keybinds);
    const filtered = filterManualHotkeys(all, this._helpQuery, this._helpCategory);
    if (this.helpHotkeyCount) {
      this.helpHotkeyCount.textContent = t(
        'uiFront.manual.bindingsCount',
        { shown: filtered.length, total: all.length },
        `${filtered.length} / ${all.length} BINDINGS`
      );
    }
    if (this.helpHotkeyRows) {
      this.helpHotkeyRows.replaceChildren();
      for (const entry of filtered) {
        const row = document.createElement('div');
        row.className = 'row hk';
        const keysWrap = document.createElement('span');
        keysWrap.className = 'hk-keys';
        for (const keyText of entry.keys) {
          const kSpan = document.createElement('span');
          kSpan.className = 'k';
          kSpan.textContent = keyText;
          keysWrap.appendChild(kSpan);
        }
        const descEl = document.createElement('span');
        descEl.className = 'hk-desc';
        descEl.textContent = entry.desc;
        row.append(keysWrap, descEl);
        this.helpHotkeyRows.appendChild(row);
      }
    }
    if (this.helpHotkeyEmpty) {
      this.helpHotkeyEmpty.hidden = filtered.length > 0;
    }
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
    this._helpCategory = 'ALL';
    this._helpQuery = '';
    if (this.helpHotkeyFilter) {
      this.helpHotkeyFilter.value = '';
    }
    if (this.helpHotkeyCats) {
      for (const el of this.helpHotkeyCats.querySelectorAll<HTMLButtonElement>('[data-cat]')) {
        const active = (el.dataset.cat || 'ALL') === 'ALL';
        el.classList.toggle('on', active);
        el.classList.toggle('active', active);
        el.setAttribute('aria-pressed', String(active));
      }
    }
    this._renderHelpHotkeys();
    this._markDialogOpened?.(this.helpDialog);
    this.helpDialog.showModal();
    this.onPauseChange(true);
  }

  private _syncHelpManualFactionCopy(fac: string): void {
    this._helpFaction = fac;
    if (!this.helpDialog) return;
    type NotePart = string | { k: string };
    const fill = (el: Element, parts: readonly NotePart[]): void => {
      el.replaceChildren(
        ...parts.map((p) => {
          if (typeof p === 'string') return document.createTextNode(p);
          const k = document.createElement('span');
          k.className = 'k';
          k.textContent = p.k;
          return k;
        })
      );
    };
    const setNote = (key: string, title: readonly NotePart[], body: readonly NotePart[]): void => {
      const host = this.helpDialog?.querySelector(`[data-manual-note="${key}"]`);
      if (!host) return;
      const b = document.createElement('b');
      fill(b, title);
      const span = document.createElement('span');
      fill(span, body);
      host.replaceChildren(b, span);
    };
    const yard = formatEntityDisplayName('building', 'yard', fac);
    const yardShort = formatEntityDisplayName('building', 'yard', fac, { short: true });
    const mcvShort = formatEntityDisplayName('unit', 'mcv', fac, { short: true });
    const alloySilo = formatEntityDisplayName('building', 'alloysilo', fac);
    const refinery = formatEntityDisplayName('building', 'refinery', fac);
    const factory = formatEntityDisplayName('building', 'factory', fac);
    const droidbay = formatEntityDisplayName('building', 'droidbay', fac);
    const helipad = formatEntityDisplayName('building', 'helipad', fac);
    const hive = formatEntityDisplayName('building', 'hive', fac);
    const swarmer = formatEntityDisplayName('unit', 'swarmer', fac);
    const empTower = formatEntityDisplayName('building', 'emptower', fac);
    const empWalker = formatEntityDisplayName('unit', 'empwalker', fac);
    const empPower = formatEntityDisplayName('power', 'emp_shockwave', fac);
    const railgun = formatEntityDisplayName('unit', 'railgun', fac);
    const tech = formatEntityDisplayName('building', 'tech', fac);
    const launchpad = formatEntityDisplayName('building', 'launchpad', fac);
    const satOptics = formatEntityDisplayName('research', 'upg_sat_optics', fac);
    const aiTelemetry = formatEntityDisplayName('research', 'upg_ai_telemetry', fac);

    const refineryCopy = this.helpDialog.querySelector('[data-manual-note="refinery"]');
    if (refineryCopy) {
      refineryCopy.textContent = t(
        'uiFront.manual.note.refinery',
        { refinery },
        `Grounded bio-mineral crusts. Spread 2.2× faster near acid seeps; harvest via ${refinery} structures.`
      );
    }
    setNote(
      'alloy',
      [t('uiFront.manual.note.alloyTitle', { alloySilo }, `Salvage Alloy & ${alloySilo}`)],
      [
        t(
          'uiFront.manual.note.alloyBody',
          { alloySilo },
          `Advanced units require Alloy capped by storage; build more ${alloySilo} structures to expand capacity.`
        ),
      ]
    );
    setNote(
      'mcv',
      [t('uiFront.manual.note.mcvTitle', { mcvShort }, `${mcvShort} Relocation & Scaling`)],
      [
        t('uiFront.manual.note.mcvBodyPre', { yard }, `Pack your ${yard} `),
        { k: formatKeyCodeLabel(this._keybinds.packDeploy) },
        t(
          'uiFront.manual.note.mcvBodyPost',
          { mcvShort, factory, droidbay, helipad },
          ` or build another ${mcvShort} at a ${factory} to expand. Multiple ${factory}, ${droidbay}, or ${helipad} structures speed training linearly.`
        ),
      ]
    );
    setNote(
      'orbital',
      [t('uiFront.manual.note.orbitalTitle', undefined, 'Starshield Orbital Pass')],
      [
        t(
          'uiFront.manual.note.orbitalBody',
          { launchpad },
          `Launch your 5-satellite Starshield array from the ${launchpad} to sweep the sector and clear Fog of War along its ground track.`
        ),
      ]
    );
    setNote(
      'hive',
      [`${hive} / ${swarmer}`],
      [
        t(
          'uiFront.manual.note.hiveBody',
          { empTower, empWalker },
          `Launches rocket-armed micro-drone sorties; countered cleanly by ${empTower} & ${empWalker} interception.`
        ),
      ]
    );
    setNote(
      'emp',
      [`${empWalker} & ${empPower} `, { k: formatKeyCodeLabel(this._keybinds.powerEmp) }],
      [t('uiFront.manual.note.empBody', undefined, 'Vaporizes airborne micro-drones and EMP-stuns enemy forces.')]
    );
    setNote(
      'railgun',
      [railgun],
      [
        t(
          'uiFront.manual.note.railgunBody',
          undefined,
          'High-velocity kinetic bolt pierces heavy armor across long sightlines.'
        ),
      ]
    );
    setNote(
      'research',
      [`${satOptics} & ${aiTelemetry}`],
      [
        t(
          'uiFront.manual.note.researchBody',
          { tech, yardShort },
          `${tech} (${yardShort} Tier 3) research expanding weapon range, sight & targeting brackets.`
        ),
      ]
    );
  }

  _bindTechGraphControls(): void {
    const techFilterBar = this.techFilterBar;
    if (techFilterBar) {
      techFilterBar.addEventListener(
        'click',
        (e: MouseEvent) => {
          const btn = (e.target as HTMLElement | null)?.closest<HTMLElement>('.tech-filter-btn');
          if (!btn) return;
          this._techFilter = btn.dataset.filter || 'all';
          for (const b of techFilterBar.querySelectorAll('.tech-filter-btn')) {
            const active = b === btn;
            b.classList.toggle('active', active);
            b.classList.toggle('on', active);
            b.setAttribute('aria-pressed', String(active));
          }
          this._applyTechFilter();
          this.onUiClick();
        },
        listenerOptions(this)
      );
    }

    const viewport = this.techTreeViewport;
    if (viewport) {
      let dragging = false;
      let startX = 0;
      let startY = 0;
      let scrollL = 0;
      let scrollT = 0;
      viewport.addEventListener(
        'pointerdown',
        (e: PointerEvent) => {
          if (e.button !== 0 || (e.target as HTMLElement | null)?.closest('.tech-graph-node')) return;
          dragging = true;
          startX = e.clientX;
          startY = e.clientY;
          scrollL = viewport.scrollLeft;
          scrollT = viewport.scrollTop;
          viewport.classList.add('is-panning');
          viewport.setPointerCapture?.(e.pointerId);
        },
        listenerOptions(this)
      );
      viewport.addEventListener(
        'pointermove',
        (e: PointerEvent) => {
          if (!dragging) return;
          viewport.scrollLeft = scrollL - (e.clientX - startX);
          viewport.scrollTop = scrollT - (e.clientY - startY);
        },
        listenerOptions(this)
      );
      const stopPan = (): void => {
        dragging = false;
        viewport.classList.remove('is-panning');
      };
      viewport.addEventListener('pointerup', stopPan, listenerOptions(this));
      viewport.addEventListener('pointercancel', stopPan, listenerOptions(this));
    }
  }

  _applyTechFilter(): void {
    if (!this.techTreeContainer) return;
    const f = this._techFilter || 'all';
    for (const node of this.techTreeContainer.querySelectorAll<HTMLElement>('.tech-graph-node')) {
      const match = f === 'all' || node.dataset.kind === f;
      node.classList.toggle('is-dimmed', !match);
      node.classList.toggle('is-filtered-out', !match);
    }
  }

  setFactionIcons(iconMap: Record<string, string> | null | undefined): void {
    this._factionIcons = iconMap && typeof iconMap === 'object' ? iconMap : null;
  }

  openTechTree(
    sim: (SimulationLike & Record<string, any>) | null | undefined,
    { currentlyPaused = false, focusNodeId = null }: { currentlyPaused?: boolean; focusNodeId?: string | null } = {}
  ): void {
    if (!this.techDialog || this.techDialog.open) return;
    this._wasPausedBeforeModal = currentlyPaused;
    if (focusNodeId) {
      this._techSelectedId = focusNodeId;
    }
    this._renderTechTree(sim);
    this._markDialogOpened?.(this.techDialog);
    this.techDialog.showModal();
    this.onPauseChange(true);
    if (this.techTreeViewport) {
      if (focusNodeId && this.techTreeContainer) {
        const targetNode = Array.from(this.techTreeContainer.querySelectorAll<HTMLElement>('.tech-graph-node')).find(
          (el) => el.dataset.nodeId === focusNodeId
        );
        if (targetNode) {
          const vp = this.techTreeViewport;
          const left = parseFloat(targetNode.style.left || '0');
          const top = parseFloat(targetNode.style.top || '0');
          const w = parseFloat(targetNode.style.width || '180');
          const h = parseFloat(targetNode.style.height || '90');
          vp.scrollLeft = Math.max(0, left + w * 0.5 - (vp.clientWidth || 640) * 0.5);
          vp.scrollTop = Math.max(0, top + h * 0.5 - (vp.clientHeight || 420) * 0.5);
          return;
        }
      }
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
    const buildingProgMap = new Map<string, number>();
    for (const q of team.queues?.building || []) {
      if (!q || buildingProgMap.has(q.type)) continue;
      const bt = Math.max(0.001, Number(q.buildTime ?? BUILDINGS[q.type]?.buildTime ?? 1));
      buildingProgMap.set(q.type, Math.max(0, Math.min(100, (Number(q.progress ?? 0) / bt) * 100)));
    }
    if (team.readyBuilding) {
      buildingProgMap.set(team.readyBuilding, 100);
    }
    const researchProgMap = new Map<string, number>();
    for (const q of team.queues?.research || []) {
      const id = q?.id || q?.type;
      if (!id || researchProgMap.has(id)) continue;
      const bt = Math.max(0.001, Number(q.buildTime ?? RESEARCH[id]?.buildTime ?? 1));
      researchProgMap.set(id, Math.max(0, Math.min(100, (Number(q.progress ?? 0) / bt) * 100)));
    }

    const isResearchDone = (id: string): boolean => isTeamResearchDone(sim, playerTeam, team, id);

    const activeFaction =
      sim?.teams?.[playerTeam]?.faction ||
      ((this.skirmishConfig?.playerFaction as string | undefined) === 'random'
        ? 'ironbloom'
        : (this.skirmishConfig?.playerFaction as string | undefined)) ||
      'ironbloom';
    const techTitleEl = document.getElementById('tech-title');
    if (techTitleEl) {
      const fShort = FACTIONS[activeFaction]
        ? getLocalizedFactionShort(activeFaction, FACTIONS[activeFaction].shortName)
        : t('uiFront.tech.defaultFaction', undefined, 'VITRIX');
      techTitleEl.textContent = t('uiFront.tech.title', { faction: fShort }, `${fShort} TECH TREE`);
    }
    const eras = getTechTreeEraHeaders(activeFaction);
    const getDef = (kind: string, id: string): TechEntityDef | undefined =>
      kind === 'building'
        ? ((resolveBuildingDef(id, activeFaction) || (BUILDINGS as Record<string, TechEntityDef>)[id]) as
            | TechEntityDef
            | undefined)
        : kind === 'research'
          ? ((resolveResearchDef(id, activeFaction) || (RESEARCH as Record<string, TechEntityDef>)[id]) as
              | TechEntityDef
              | undefined)
          : (POWERS as Record<string, TechEntityDef>)[id];

    const layoutRows = TECH_TREE_LAYOUT.filter((r) => {
      if (r.kind === 'building') return isAllowedForFaction(BUILDINGS[r.id], activeFaction);
      if (r.kind === 'research') return isAllowedForFaction(RESEARCH[r.id], activeFaction);
      return true;
    });

    const unlockMap = getTechTreeUnlocks(new Set(layoutRows.map((r) => r.id)), activeFaction);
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

    const colW = 200;
    const colGap = 48;
    const nodeW = 200;
    const nodeH = 64;
    const rowStep = 72;
    const padX = 16;
    const headerH = 48;
    const maxRow = Math.max(11.0, ...layoutRows.map((r) => r.row));

    const totalW = padX * 2 + eras.length * colW + (eras.length - 1) * colGap;
    const totalH = headerH + (maxRow + 1) * rowStep + 18;

    container.style.width = `${totalW}px`;
    container.style.height = `${totalH}px`;

    // Era column headers + vertical lane bands
    for (const era of eras) {
      const x = padX + era.col * (colW + colGap);
      const lane = document.createElement('div');
      lane.className = era.col % 2 === 1 ? 'tech-era-lane is-odd' : 'tech-era-lane';
      lane.style.left = `${x - 16}px`;
      lane.style.width = `${colW + 32}px`;
      lane.style.height = `${totalH}px`;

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

    for (const spec of layoutWithUnlocks) {
      const def = getDef(spec.kind, spec.id);
      if (!def) continue;
      const x = padX + spec.col * (colW + colGap);
      const y = headerH + spec.row * rowStep;
      const prereq: string[] = def.prereq || [];
      const prereqsMet = prereq.every((p: string) => ownedBuildings.has(p) || isResearchDone(p));

      const { status, label: statusLabel } = getTechNodeStatus({
        kind: spec.kind,
        prereqsMet,
        owned: ownedBuildings.has(spec.id),
        placing: team.readyBuilding === spec.id,
        queued: spec.kind === 'research' ? queuedResearch.has(spec.id) : queuedBuildings.has(spec.id),
        researchDone: spec.kind === 'research' && isResearchDone(spec.id),
      });

      const progressPct =
        status === 'active-q'
          ? spec.kind === 'research'
            ? (researchProgMap.get(spec.id) ?? 0)
            : (buildingProgMap.get(spec.id) ?? 0)
          : undefined;

      const info: TechGraphNode = {
        ...spec,
        def,
        x,
        y,
        prereq,
        prereqsMet,
        status,
        statusLabel,
        progressPct,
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
        const parentDone = parent.status === 'owned' || parent.status === 'done';
        const childDone = node.status === 'owned' || node.status === 'done';
        const cls =
          childDone && parentDone
            ? 'edge-owned'
            : parentDone && (node.status === 'available' || node.status === 'active-q' || node.status === 'placing')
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
      const childIds = childrenMap.get(n.id) || [];
      const childUnlocks = childIds
        .map((cid) => nodeMap.get(cid))
        .filter((cn): cn is TechGraphNode => Boolean(cn))
        .map((cn) => `<span>${getDefName(cn.def, activeFaction)}</span>`);
      const allUnlockChips = [...(unlocks || []).map((u) => `<span>${u}</span>`), ...childUnlocks];
      const unlocksHtml = allUnlockChips.length ? allUnlockChips.join('') : '<span>Nothing further</span>';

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
      const kindChip = kind === 'building' ? 'STRUCTURE' : kind === 'research' ? 'RESEARCH' : 'POWER';
      const actLabel =
        kind === 'building'
          ? team.readyBuilding === n.id
            ? 'PLACE STRUCTURE'
            : `BUILD ${dShort}`
          : kind === 'research'
            ? `RESEARCH ${dShort}`
            : `ARM ${dShort}`;

      this.techInspector.innerHTML = `
        <div class="tech-insp-meta">
          <span class="tech-insp-title">${dName}</span>
          <div class="tech-insp-chips">
            <span class="ch tech-node-badge ${status}">${statusLabel}</span>
            <span class="ch">${kindChip}</span>
          </div>
          <span class="nm tech-insp-cost">${costText}${pwrText}${timeText}</span>
        </div>
        <p class="tech-insp-desc">${dDesc}</p>
        <div class="tech-insp-right">
          <div class="tech-insp-block">
            <span class="lb">REQUIRES</span>
            <div class="tech-insp-reqs">${prereqBadges}</div>
          </div>
          <div class="tech-insp-block">
            <span class="lb">UNLOCKS</span>
            <div class="tech-insp-unlocks">${unlocksHtml}</div>
          </div>
          ${canAct ? `<button type="button" id="btn-tech-act" class="bt pr dialog-btn primary tech-act-btn">${actLabel}</button>` : ''}
        </div>
      `;
      const actBtn = document.getElementById('btn-tech-act');
      if (actBtn) {
        actBtn.addEventListener('click', () => this.onTechAction(kind, n.id), listenerOptions(this));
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
      if (n.status === 'active-q') {
        btn.style.setProperty('--prog', `${(n.progressPct ?? 0).toFixed(1)}%`);
      }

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
      kindEl.textContent =
        n.kind === 'building'
          ? t('uiFront.tech.kind.bldg', undefined, 'BLDG')
          : n.kind === 'research'
            ? t('uiFront.tech.kind.tech', undefined, 'TECH')
            : t('uiFront.tech.kind.pwr', undefined, 'PWR');
      const costEl = document.createElement('span');
      costEl.className = 'tech-node-cost';
      costEl.textContent =
        n.kind === 'power'
          ? t('uiFront.tech.ability', undefined, 'ABILITY')
          : `$${n.def.cost}${n.def.alloyCost ? ` · ${n.def.alloyCost}A` : ''}`;
      subRow.append(kindEl, costEl);

      info.append(top, subRow);

      if (n.unlocks && n.unlocks.length > 0) {
        const unlockRow = document.createElement('div');
        unlockRow.className = 'tech-node-unlocks';
        const maxInline = n.unlocks.length > 3 ? 2 : 3;
        for (const uTag of n.unlocks.slice(0, maxInline)) {
          const chip = document.createElement('span');
          chip.className = 'tech-unlock-chip';
          chip.textContent = uTag;
          unlockRow.appendChild(chip);
        }
        if (n.unlocks.length > maxInline) {
          const more = document.createElement('span');
          more.className = 'tech-unlock-chip is-more';
          more.textContent = `+${n.unlocks.length - maxInline}`;
          more.title = n.unlocks.join(', ');
          unlockRow.appendChild(more);
        }
        info.appendChild(unlockRow);
      } else {
        const descEl = document.createElement('div');
        descEl.className = 'tech-node-subdesc';
        descEl.textContent = getDefName(n.def, activeFaction);
        info.appendChild(descEl);
      }

      btn.append(icon, info);

      btn.addEventListener('mouseenter', () => setFocusNode(n.id), listenerOptions(this));
      btn.addEventListener('focus', () => setFocusNode(n.id), listenerOptions(this));
      btn.addEventListener(
        'mouseleave',
        () => {
          if (this._techSelectedId) setFocusNode(this._techSelectedId);
          else setFocusNode(null);
        },
        listenerOptions(this)
      );
      btn.addEventListener(
        'click',
        () => {
          this._techSelectedId = n.id;
          setFocusNode(n.id);
          this.onUiClick();
        },
        listenerOptions(this)
      );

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
                ? t('uiFront.tech.ability', undefined, 'ABILITY')
                : n.def.alloyCost
                  ? t(
                      'uiFront.tech.costVtxAlloy',
                      { cost: n.def.cost, alloy: n.def.alloyCost },
                      `$${n.def.cost} VTX · ${n.def.alloyCost} ALLOY`
                    )
                  : t('uiFront.tech.costVtx', { cost: n.def.cost }, `$${n.def.cost} VTX`);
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
              : t('uiFront.tech.orbitalDrop', undefined, 'Orbital Drop');
            pop.replaceChildren();
            const head = document.createElement('div');
            head.className = 'tech-tooltip-head';
            const titleEl = document.createElement('strong');
            titleEl.className = 'tech-tooltip-title';
            titleEl.textContent = nodeName;
            const stEl = document.createElement('span');
            stEl.className = `tech-node-badge ${n.status}`;
            stEl.textContent = n.statusLabel;
            head.append(titleEl, stEl);

            const metaEl = document.createElement('div');
            metaEl.className = 'tech-tooltip-meta';
            metaEl.textContent = t(
              'uiFront.tech.tooltipMeta',
              { cost: costStr, power: pwrStr, reqs: reqNames },
              `${costStr}${pwrStr} · Req: ${reqNames}`
            );

            const descNode = document.createElement('div');
            descNode.className = 'tech-tooltip-desc';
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

    const allFilterBtn = document.querySelector<HTMLButtonElement>('#tech-filter-bar [data-filter="all"]');
    if (allFilterBtn) {
      allFilterBtn.textContent = t('uiFront.tech.filterAllCount', { count: nodeMap.size }, `ALL (${nodeMap.size})`);
    }
    const footerCountsEl = document.getElementById('tech-footer-counts');
    if (footerCountsEl) {
      let ownedCount = 0;
      let activeCount = 0;
      let availCount = 0;
      let lockedCount = 0;
      for (const n of nodeMap.values()) {
        if (n.status === 'owned' || n.status === 'done') ownedCount++;
        else if (n.status === 'active-q' || n.status === 'placing') activeCount++;
        else if (n.status === 'available') availCount++;
        else lockedCount++;
      }
      footerCountsEl.textContent = t(
        'uiFront.tech.footerCounts',
        { owned: ownedCount, building: activeCount, available: availCount, locked: lockedCount },
        `${ownedCount} ONLINE · ${activeCount} BUILDING · ${availCount} AVAILABLE · ${lockedCount} LOCKED`
      );
    }

    this._applyTechFilter();
    const initialFocus = nodeMap.has(this._techSelectedId) ? this._techSelectedId : 'yard';
    this._techSelectedId = initialFocus;
    setFocusNode(initialFocus);
  }

  openEndgame({
    victory,
    observerMode = false,
    canRematch = true,
    canContinueEndless = false,
    isReplayPlayback = false,
    gameMode = 'skirmish',
    siegeStats = null,
    monolithStats = null,
    gauntletStats = null,
    reason,
    mapName,
    teams,
    localTeam = 0,
    stats = {},
    canExportReplay = false,
    defaultReplayTitle = '',
    orbitalFront,
  }: {
    victory: boolean;
    observerMode?: boolean;
    /** False after an online, replay or observer match: PLAY AGAIN and NEW SEED REMATCH hide. */
    canRematch?: boolean;
    /** True after a Holdout Victory in Siege Protocol to continue seamlessly into Endless. */
    canContinueEndless?: boolean;
    isReplayPlayback?: boolean;
    gameMode?: GameModeId | string;
    siegeStats?: SiegeEndgameStats | null;
    monolithStats?: MonolithSiegeEndgameStats | null;
    gauntletStats?: GauntletEndgameStats | null;
    reason?: string;
    mapName?: string;
    localTeam?: number;
    teams?: DebriefTeam[];
    stats?: DebriefRawStats;
    canExportReplay?: boolean;
    defaultReplayTitle?: string;
    orbitalFront?: { nextMapName: string; dispatch: string; onCommandDesk: () => void };
  }): void {
    if (!this.endgameDialog || this.endgameDialog.open) return;

    const isSiege = gameMode === 'siege_protocol' || Boolean(siegeStats);
    const isMonolith = gameMode === 'monolith_siege' || Boolean(monolithStats);
    const isDoomsday = gameMode === 'superweapon_race';
    const isNomadic = gameMode === 'nomadic_mcv';
    const isGauntlet = gameMode === 'tactical_gauntlet' || Boolean(gauntletStats);
    const isSkirmish = gameMode === 'skirmish' && !isSiege && !isMonolith && !isGauntlet;
    const front = isSkirmish && canRematch && !observerMode && !isReplayPlayback ? orbitalFront : undefined;
    this._endgameCommandDesk = front?.onCommandDesk;
    const preferNextDistrict = Boolean(front && victory);
    // An observer's match neither won nor lost: it takes the neutral (non-defeat) styling.
    this.endgameDialog.dataset.outcome = observerMode ? 'observer' : victory ? 'victory' : 'defeat';

    if (this.endgameDebrief) {
      this.endgameDebrief.hidden = true;
    }
    const gradeColEl = document.getElementById('endgame-grade-col');
    if (gradeColEl) {
      gradeColEl.dataset.grade = '';
    }
    const gradeLetterEl = document.getElementById('endgame-grade-letter');
    if (gradeLetterEl) {
      gradeLetterEl.textContent = '—';
    }
    const gradeScaleEl = document.getElementById('endgame-grade-scale');
    if (gradeScaleEl) {
      for (const el of gradeScaleEl.querySelectorAll('.gs')) {
        el.classList.remove('on');
      }
    }
    const grWrap = gradeColEl?.querySelector('.gr');
    grWrap?.setAttribute('aria-label', t('uiFront.endgame.gradePendingAria', undefined, 'Tactical grade pending'));

    const nextOpId = isGauntlet
      ? (gauntletStats?.nextOperationId ??
        getNextGauntletOperationId(String(gauntletStats?.operationId || 'gauntlet_blackout')))
      : null;
    const nextOpName = nextOpId
      ? gauntletStats?.nextOperationName ||
        getLocalizedMapName(nextOpId, MAPS[nextOpId]?.shortName || MAPS[nextOpId]?.name || nextOpId)
      : null;

    this._endgameCanRematch = Boolean(canRematch);
    this._endgameCanSwapSides = Boolean(isMonolith && canRematch && !observerMode);
    this._endgameCanContinueEndless = Boolean(isSiege && victory && !observerMode && canContinueEndless);
    this._endgameNextOperationId = nextOpId;
    this._endgameCanNextOperation = Boolean(isGauntlet && nextOpId && canRematch && !observerMode);
    if (this.btnEndgameNewSeed) {
      this.btnEndgameNewSeed.hidden = !canRematch || isGauntlet;
      this.btnEndgameNewSeed.textContent = front
        ? `Next district · ${front.nextMapName}`
        : t('html.dialogs.endgame.newSeedBtn', undefined, 'NEW SEED REMATCH');
      setRematchPriority(this.btnEndgameNewSeed, preferNextDistrict);
    }
    if (this.btnEndgameSwapSides) this.btnEndgameSwapSides.hidden = !this._endgameCanSwapSides;
    if (this.btnEndgamePlayAgain) {
      this.btnEndgamePlayAgain.hidden = !canRematch;
      setRematchPriority(this.btnEndgamePlayAgain, !preferNextDistrict);
      this.btnEndgamePlayAgain.textContent = front
        ? 'Fight again'
        : isGauntlet
          ? t('uiFront.endgame.retryOperation', undefined, 'RETRY OPERATION')
          : isSiege || isMonolith
            ? t('uiFront.endgame.sameSeedRematch', undefined, 'SAME SEED REMATCH')
            : t('uiFront.endgame.playAgain', undefined, 'PLAY AGAIN');
    }
    if (this.btnEndgameContinueEndless) {
      this.btnEndgameContinueEndless.hidden = !this._endgameCanContinueEndless;
    }
    if (this.btnEndgameNextOperation) {
      this.btnEndgameNextOperation.hidden = !this._endgameCanNextOperation;
      if (this._endgameCanNextOperation && nextOpName) {
        this.btnEndgameNextOperation.textContent = t(
          'uiFront.debrief.gauntlet.nextOp',
          { name: String(nextOpName).toUpperCase() },
          `NEXT: ${String(nextOpName).toUpperCase()}`
        );
      }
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
      const msRole = monolithStats?.role;
      const medalWord = gauntletStats?.medal
        ? t(`uiFront.medal.${gauntletStats.medal}`, undefined, gauntletStats.medal.toUpperCase())
        : t('uiFront.endgame.operationalMedal', undefined, 'OPERATIONAL');
      this.endgameKicker.textContent = observerMode
        ? t('uiFront.endgame.kicker.observer', undefined, 'MATCH CONCLUDED')
        : isGauntlet
          ? victory
            ? t('uiFront.endgame.kicker.gauntletWin', { medal: medalWord }, `TACTICAL GAUNTLET // ${medalWord} MEDAL`)
            : t('uiFront.endgame.kicker.gauntletLose', undefined, 'TACTICAL GAUNTLET // OPERATION FAILED')
          : isSiege
            ? victory
              ? t('uiFront.endgame.kicker.siegeWin', undefined, 'SIEGE PROTOCOL // CITADEL HELD')
              : t('uiFront.endgame.kicker.siegeLose', undefined, 'SIEGE PROTOCOL // CITADEL FALLEN')
            : isMonolith
              ? msRole === 'attacker'
                ? victory
                  ? t('uiFront.endgame.kicker.monolithAtkWin', undefined, 'MONOLITH SIEGE // CITADEL BREACHED')
                  : t('uiFront.endgame.kicker.monolithAtkLose', undefined, 'MONOLITH SIEGE // SIEGE REPELLED')
                : victory
                  ? t('uiFront.endgame.kicker.monolithDefWin', undefined, 'MONOLITH SIEGE // CITADEL HELD')
                  : t('uiFront.endgame.kicker.monolithDefLose', undefined, 'MONOLITH SIEGE // CITADEL FALLEN')
              : victory
                ? t('uiFront.endgame.kicker.victory', undefined, 'SECTOR SECURED')
                : t('uiFront.endgame.kicker.defeat', undefined, 'COMMAND LOST');
    }
    if (this.endgameTitle) {
      this.endgameTitle.textContent = observerMode
        ? t('uiFront.endgame.title.observer', undefined, 'MATCH COMPLETE')
        : victory
          ? t('uiFront.endgame.title.victory', undefined, 'VICTORY')
          : t('uiFront.endgame.title.defeat', undefined, 'DEFEAT');
    }
    if (this.endgameSubtitle) {
      this.endgameSubtitle.textContent =
        reason ||
        (observerMode
          ? t('uiFront.endgame.sub.observer', undefined, 'OBSERVER FEED ENDED — TELEMETRY READY FOR REPLAY')
          : isGauntlet
            ? victory
              ? t('uiFront.endgame.sub.gauntletWin', undefined, 'OPERATION OBJECTIVES COMPLETED')
              : t('uiFront.endgame.sub.gauntletLose', undefined, 'STRIKE SQUAD NEUTRALIZED')
            : victory
              ? t('uiFront.endgame.sub.victory', undefined, 'HOSTILE FORCES & STRUCTURES NEUTRALIZED')
              : t('uiFront.endgame.sub.defeat', undefined, 'ALL FRIENDLY STRUCTURES DESTROYED'));
    }

    const heroTeamsEl = document.getElementById('endgame-hero-teams');
    if (heroTeamsEl) {
      heroTeamsEl.replaceChildren();
      const teamList = Array.isArray(teams) ? teams : [];
      const defenderCount = teamList.filter((tm) => !tm.isWaveDirector).length;
      const gauntletPlayerCount = teamList.filter(
        (tm) => tm.isHuman !== false && !(tm as { isHostileTeam?: boolean }).isHostileTeam
      ).length;
      if (mapName || teamList.length > 0) {
        const mapChip = document.createElement('span');
        mapChip.className = 'ch';
        const modeUpper = (modeId: string, fallback: string) => getLocalizedModeName(modeId, fallback).toUpperCase();
        const countLabel = isGauntlet
          ? ` · ${Math.max(1, gauntletPlayerCount)}P ${modeUpper('tactical_gauntlet', 'TACTICAL GAUNTLET')}`
          : isSiege
            ? ` · ${Math.max(1, defenderCount)}P ${modeUpper('siege_protocol', 'SIEGE PROTOCOL')}`
            : isMonolith
              ? ` · ${teamList.length}P ${modeUpper('monolith_siege', 'MONOLITH SIEGE')}`
              : isDoomsday
                ? ` · ${teamList.length}P ${modeUpper('superweapon_race', 'DOOMSDAY PROTOCOL')}`
                : isNomadic
                  ? ` · ${teamList.length}P ${modeUpper('nomadic_mcv', 'NOMADIC PROTOCOL')}`
                  : teamList.length > 0
                    ? ` · ${teamList.length}P ${modeUpper('skirmish', 'SKIRMISH')}`
                    : '';
        mapChip.textContent = `${String(mapName || t('uiFront.endgame.defaultSector', undefined, 'SECTOR')).toUpperCase()}${countLabel}`;
        heroTeamsEl.appendChild(mapChip);
      }
      for (const row of getDebriefTeamRows(Array.isArray(teams) ? teams : [], localTeam)) {
        const chip = document.createElement('span');
        chip.className = `ch endgame-team-chip ${row.tone}`;
        chip.textContent = row.label;
        heroTeamsEl.appendChild(chip);
      }
    }

    if (this.endgameStats) {
      this.endgameStats.replaceChildren();
      if (front) {
        this.endgameStats.appendChild(buildOrbitalDispatch(front.dispatch));
        this.endgameDialog.setAttribute('aria-describedby', 'endgame-orbital-dispatch');
      } else {
        this.endgameDialog.removeAttribute('aria-describedby');
      }
      let entries: DebriefStatCell[];
      if (isGauntlet && gauntletStats) {
        let medalComp: GauntletMedalComparison;
        if (victory && gauntletStats.medal && !observerMode && !isReplayPlayback) {
          medalComp = recordGauntletMedal({
            operationId: String(gauntletStats.operationId),
            medal: gauntletStats.medal,
            difficulty: gauntletStats.difficulty,
            score: gauntletStats.score,
            timeSec: gauntletStats.elapsedSec,
            preservationPct: gauntletStats.preservationPct,
            secondaryCompleted: gauntletStats.secondaryCompleted,
            secondaryTotal: gauntletStats.secondaryTotal,
          });
        } else {
          const stored = loadGauntletMedals();
          const prev = getGauntletBestMedal(stored, {
            operationId: String(gauntletStats.operationId),
            difficulty: gauntletStats.difficulty,
          });
          medalComp = {
            isNewBest: false,
            previousBestMedal: prev.bestMedal,
            bestMedal: prev.bestMedal,
            bestScore: prev.bestScore,
            bestTimeSec: prev.bestTimeSec,
          };
        }
        entries = computeGauntletDebriefStats(gauntletStats, medalComp);
      } else if (isSiege && siegeStats) {
        let bestInfo: SiegeBestComparison;
        if (!observerMode && !isReplayPlayback) {
          bestInfo = recordSiegePersonalBest({
            mapId: siegeStats.mapId,
            score: siegeStats.score,
            wavesCleared: siegeStats.wavesCleared,
            survivalTimeSec: siegeStats.survivalTimeSec,
            variant: siegeStats.variant,
            difficulty: siegeStats.difficulty,
          });
        } else {
          const stored = loadSiegePersonalBests();
          const prev = getSiegePersonalBest(stored, {
            mapId: siegeStats.mapId,
            difficulty: siegeStats.difficulty,
            variant: siegeStats.variant,
          });
          bestInfo = {
            isNewBest: false,
            previousBestScore: prev.bestScore,
            bestScore: prev.bestScore,
            bestWavesCleared: prev.bestWavesCleared,
            bestSurvivalTimeSec: prev.bestSurvivalTimeSec,
          };
        }
        entries = computeSiegeDebriefStats(siegeStats, bestInfo);
      } else if (isMonolith && monolithStats) {
        entries = computeMonolithSiegeDebriefStats(monolithStats, stats);
      } else {
        entries = computeDebriefStats(stats);
      }
      for (const item of entries) {
        const tile = document.createElement('div');
        tile.className = 'st stat-tile';
        if (item.tone !== 'default') {
          tile.dataset.tone = item.tone;
        }
        const lEl = document.createElement('span');
        lEl.className = 'lb stat-label';
        lEl.textContent = item.label;
        if (item.badge) {
          const badge = document.createElement('span');
          badge.className = 'ch siege-new-best-badge';
          badge.textContent = item.badge;
          lEl.appendChild(badge);
        }
        const vEl = document.createElement('b');
        vEl.className = 'stat-value';
        vEl.textContent = item.value;
        const sEl = document.createElement('span');
        sEl.className = 'nm stat-sub';
        sEl.textContent = item.sub;
        tile.append(lEl, vEl, sEl);
        this.endgameStats.appendChild(tile);
      }
    }

    if (this.endgameSiegeCoop && this.endgameSiegeCoopRows) {
      const coopRows =
        isSiege && siegeStats
          ? getSiegeCoopBreakdownRows(siegeStats.ledger, Array.isArray(teams) ? teams : [], localTeam)
          : [];
      this.endgameSiegeCoop.hidden = coopRows.length === 0;
      this.endgameSiegeCoopRows.replaceChildren();
      for (const row of coopRows) {
        const rowEl = document.createElement('div');
        rowEl.className = `endgame-siege-coop-row ${row.tone}`;
        const nameEl = document.createElement('div');
        nameEl.className = 'endgame-siege-coop-name';
        nameEl.textContent = row.label;
        const metricsEl = document.createElement('div');
        metricsEl.className = 'endgame-siege-coop-metrics';
        const bossPart =
          row.bossesKilled > 0
            ? t('uiFront.endgame.coopBossPart', { count: row.bossesKilled }, ` · ${row.bossesKilled} BOSS`)
            : '';
        const scoreStr = formatNumber(row.score);
        const dmgStr = formatNumber(row.damageDealt);
        metricsEl.textContent = t(
          'uiFront.endgame.coopMetrics',
          { score: scoreStr, kills: row.kills, bossPart, wreck: row.wreckageReclaimed, dmg: dmgStr },
          `SCORE ${scoreStr} · ${row.kills} KILLS${bossPart} · ${row.wreckageReclaimed} WRECK · ${dmgStr} DMG`
        );
        rowEl.append(nameEl, metricsEl);
        this.endgameSiegeCoopRows.appendChild(rowEl);
      }
    }

    this._markDialogOpened?.(this.endgameDialog);
    this.endgameDialog.showModal();
    // A previous debrief may still be scrolled down to its replay tools.
    if (front && this.endgameStats?.parentElement) this.endgameStats.parentElement.scrollTop = 0;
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
    const rawGrade = String(debrief.tacticalGrade || 'B')
      .trim()
      .toUpperCase()
      .charAt(0);
    const grade = ['S', 'A', 'B', 'C', 'D'].includes(rawGrade) ? rawGrade : 'B';
    const srcTag =
      debrief.source === 'ai'
        ? t('uiFront.endgame.debriefSrcAi', undefined, 'ON-DEVICE AI')
        : t('uiFront.endgame.debriefSrcArchive', undefined, 'TACTICAL ARCHIVE');
    if (this.endgameDebriefGrade) {
      this.endgameDebriefGrade.textContent = t(
        'uiFront.endgame.debriefGradeLine',
        { grade, source: srcTag },
        `GRADE ${grade} · ${srcTag}`
      );
    }
    const gradeColEl = document.getElementById('endgame-grade-col');
    if (gradeColEl) {
      gradeColEl.dataset.grade = grade;
      gradeColEl
        .querySelector('.gr')
        ?.setAttribute('aria-label', t('uiFront.endgame.gradeAria', { grade }, `Tactical grade ${grade}`));
    }
    const gradeLetterEl = document.getElementById('endgame-grade-letter');
    if (gradeLetterEl) {
      gradeLetterEl.textContent = grade;
    }
    const gradeScaleEl = document.getElementById('endgame-grade-scale');
    if (gradeScaleEl) {
      for (const el of gradeScaleEl.querySelectorAll<HTMLElement>('.gs')) {
        el.classList.toggle('on', el.dataset.grade === grade);
      }
    }
    if (this.endgameDebriefHeadline) {
      this.endgameDebriefHeadline.textContent = String(debrief.headline || '');
    }
    if (this.endgameDebriefTurning) {
      this.endgameDebriefTurning.textContent = String(debrief.turningPoint || '');
    }
    if (this.endgameDebriefLists) {
      this.endgameDebriefLists.replaceChildren();
      const buildCol = (heading: string, isStrength: boolean, items: unknown): HTMLDivElement => {
        const wrap = document.createElement('div');
        const h = document.createElement('span');
        h.className = isStrength ? 'lb endgame-list-heading-strength' : 'lb endgame-list-heading-improve';
        h.textContent = heading;
        wrap.appendChild(h);
        const ul = document.createElement('ul');
        ul.className = 'endgame-list-ul';
        const svgPath = isStrength ? 'M3 8.5l3.2 3.2L13 4.8' : 'M8 13V3.5M4 7.2l4-3.7 4 3.7';
        for (const item of Array.isArray(items) ? items : []) {
          const li = document.createElement('li');
          li.className = `endgame-li ${isStrength ? 'is-strength' : 'is-improve'}`;
          li.innerHTML = `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${svgPath}"/></svg>`;
          const txt = document.createElement('span');
          txt.textContent = String(item);
          li.appendChild(txt);
          ul.appendChild(li);
        }
        wrap.appendChild(ul);
        return wrap;
      };
      this.endgameDebriefLists.append(
        buildCol(t('uiFront.endgame.strengths', undefined, 'STRENGTHS'), true, debrief.strengths),
        buildCol(t('uiFront.endgame.improvements', undefined, 'IMPROVEMENTS'), false, debrief.improvements)
      );
    }
    if (this.endgameDebriefSignoff) {
      this.endgameDebriefSignoff.textContent = String(debrief.commanderSignoff || '');
    }
    this.endgameDebrief.hidden = false;
  }

  openSavesDialog(data: SavesDialogData = {}, { currentlyPaused = false } = {}): void {
    if (!this.savesDialog) return;
    if (!this.skirmishDialog?.open) {
      this._wasPausedBeforeModal = currentlyPaused;
    }
    this.renderSavesAndReplays(data);
    if (!this.savesDialog.open) {
      this._markDialogOpened?.(this.savesDialog);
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
  }: SavesDialogData = {}): void {
    if (this.savesBackendKicker && backendInfo) {
      // Players see where saves live, not which browser storage API holds them.
      this.savesBackendKicker.textContent = t('uiFront.saves.localArchive', undefined, 'LOCAL ARCHIVE');
    }
    if (this.saveSlotNameInput) {
      this.saveSlotNameInput.disabled = !hasActiveMatch;
    }

    const visibleSlots = (Array.isArray(slots) ? slots : []).filter((s) => s && s.slotId !== 'autosave');
    const usedSlots = visibleSlots.filter((s) => s.occupied).length;
    const totalSlots = Math.max(visibleSlots.length, 5);
    const usedEl = document.getElementById('saves-used-count');
    if (usedEl) {
      usedEl.textContent = t(
        'uiFront.saves.usedCount',
        { used: usedSlots, total: totalSlots },
        `${usedSlots} / ${totalSlots} USED`
      );
    }
    const footerSummaryEl = document.getElementById('saves-footer-summary');
    if (footerSummaryEl) {
      const replayCount = Array.isArray(replays) ? replays.length : 0;
      footerSummaryEl.textContent = t(
        'uiFront.saves.footerSummary',
        { used: usedSlots, total: totalSlots, replays: replayCount },
        `${usedSlots} OF ${totalSlots} SLOTS USED · ${replayCount} REPLAYS ARCHIVED`
      );
    }

    if (this.saveSlotsList) {
      this.saveSlotsList.replaceChildren();
      visibleSlots.forEach((slot, idx) => {
        const row = document.createElement('div');
        row.className = `sl ${slot.occupied ? '' : 'em'}`.trim();

        const num = document.createElement('span');
        num.className = 'nm sl-num';
        num.textContent = `0${idx + 1}`;

        const thumb = document.createElement('span');
        thumb.className = 'sl-thumb';
        thumb.setAttribute('aria-hidden', 'true');
        thumb.innerHTML = slot.occupied
          ? '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M2.5 2.5h9l2 2v9h-11zM5 2.5v4h6v-4M5 10.5h6"/></svg>'
          : '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M8 3.5v9M3.5 8h9"/></svg>';

        const info = document.createElement('div');
        info.className = 'sl-meta';
        const title = document.createElement('div');
        title.className = 'sl-title';
        const slotUpper = String(slot.slotId || '').toUpperCase();
        title.textContent = slot.name ? `${slotUpper} · ${slot.name}` : slotUpper;
        const sub = document.createElement('div');
        sub.className = 'sl-sub';
        if (slot.occupied && slot.summary) {
          const m = String(
            slot.summary.mapId
              ? getLocalizedMapName(slot.summary.mapId, slot.summary.mapName)
              : slot.summary.mapName || getLocalizedModeName('skirmish', 'Skirmish')
          );
          const fac = String(slot.summary.factionName || slot.faction || '');
          const bld = Number.isFinite(Number(slot.summary.buildings))
            ? t(
                'uiFront.saves.bldgShort',
                { count: Number(slot.summary.buildings) },
                `${Number(slot.summary.buildings)} bldg`
              )
            : '';
          const uni = Number.isFinite(Number(slot.summary.units))
            ? t(
                'uiFront.saves.unitsShort',
                { count: Number(slot.summary.units) },
                `${Number(slot.summary.units)} units`
              )
            : '';
          const c = formatClock(slot.summary.elapsedSec || 0);
          const kb = slot.byteLength ? ` · ${(slot.byteLength / 1024).toFixed(1)} KB` : '';
          const parts = [m, fac, bld, uni, c].filter(Boolean);
          sub.textContent = `${parts.join(' · ')}${kb}`;
        } else {
          sub.textContent = t('uiFront.saves.emptySlot', undefined, 'Empty Slot');
        }
        info.append(title, sub);

        const actions = document.createElement('div');
        actions.className = 'sl-actions';

        const saveBtn = document.createElement('button');
        saveBtn.type = 'button';
        saveBtn.className = 'bt';
        saveBtn.textContent = t('uiFront.saves.saveBtn', undefined, 'SAVE');
        saveBtn.disabled = !hasActiveMatch;
        saveBtn.addEventListener(
          'click',
          () => {
            this.onUiClick();
            const customName = (this.saveSlotNameInput?.value || '').trim();
            if (this.saveSlotNameInput) this.saveSlotNameInput.value = '';
            this.onSaveSlot(slot.slotId, customName || undefined);
          },
          listenerOptions(this)
        );

        const loadBtn = document.createElement('button');
        loadBtn.type = 'button';
        loadBtn.className = `bt ${slot.occupied ? '' : 'lk'}`.trim();
        loadBtn.textContent = t('uiFront.saves.loadBtn', undefined, 'LOAD');
        loadBtn.disabled = !slot.occupied;
        loadBtn.addEventListener(
          'click',
          () => {
            this.onUiClick();
            this.onLoadSlot(slot.slotId);
          },
          listenerOptions(this)
        );

        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = `bt ib sl-del-btn ${slot.occupied ? '' : 'lk'}`.trim();
        delBtn.innerHTML =
          '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 4.5h10M6.5 4.5v-2h3v2M4.5 4.5l.5 9h6l.5-9M7 7v4M9 7v4"/></svg>';
        delBtn.title = t('uiFront.saves.deleteSlotTitle', undefined, 'Delete Save Slot');
        delBtn.setAttribute('aria-label', t('uiFront.saves.deleteSlotAria', undefined, 'Delete save slot'));
        delBtn.disabled = !slot.occupied;
        delBtn.addEventListener(
          'click',
          () => {
            this.onUiClick();
            this.onDeleteSlot(slot.slotId);
          },
          listenerOptions(this)
        );

        actions.append(saveBtn, loadBtn, delBtn);
        row.append(num, thumb, info);
        if (slot.occupied) {
          const chip = document.createElement('span');
          chip.className = 'ch ch-ok sl-chip';
          chip.textContent = 'SAVED';
          chip.textContent = t('uiFront.saves.savedChip', undefined, 'SAVED');
          row.append(chip);
        }
        row.append(actions);
        this.saveSlotsList?.appendChild(row);
      });
    }

    if (this.savesReplaySpeedGroup && playbackState) {
      const spd = Number(playbackState.speed) || 1;
      for (const btn of this.savesReplaySpeedGroup.querySelectorAll<HTMLElement>('[data-replay-speed]')) {
        const active = Number(btn.dataset.replaySpeed) === spd;
        btn.classList.toggle('active', active);
        btn.classList.toggle('on', active);
        btn.setAttribute('aria-pressed', String(active));
      }
    }

    const exportReady = canExportReplay !== undefined ? Boolean(canExportReplay) : Boolean(hasActiveMatch);

    const statusRowEl = this.savesReplayStatus?.closest('.saves-status-row');
    const replayLoaded = Boolean(playbackState && (playbackState.totalTicks ?? 0) > 0);
    statusRowEl?.classList.toggle('is-active', replayLoaded);

    if (this.savesReplayStatus) {
      if (replayLoaded && playbackState) {
        const cur = formatClock(playbackState.elapsedSec || 0);
        const tot = formatClock(playbackState.totalSec || 0);
        const speed = playbackState.speed || 1;
        this.savesReplayStatus.textContent = t(
          'uiFront.saves.replayLoaded',
          { cur, tot, speed },
          `REPLAY LOADED · ${cur} / ${tot} (${speed}×)`
        );
      } else if (hasActiveMatch) {
        this.savesReplayStatus.textContent = t(
          'uiFront.saves.replayRecording',
          undefined,
          'Recording this match — ready to export.'
        );
      } else if (exportReady) {
        this.savesReplayStatus.textContent = t(
          'uiFront.saves.replayReadyExport',
          undefined,
          'Match replay ready to export (.malfreplay).'
        );
      } else {
        this.savesReplayStatus.textContent = t('uiFront.saves.noReplayLoaded', undefined, 'No active replay loaded.');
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
        empty.className = 'saves-empty';
        empty.textContent = t('uiFront.saves.noReplayArchives', undefined, 'No saved .malfreplay archives yet.');
        this.replayArchiveList.appendChild(empty);
      } else {
        for (const rep of list) {
          const row = document.createElement('div');
          row.className = 'sl sl-replay';

          const icon = document.createElement('span');
          icon.className = 'sl-replay-icon';
          icon.setAttribute('aria-hidden', 'true');
          icon.innerHTML =
            '<svg viewBox="0 0 16 16" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 3.5h11v9h-11zM2.5 6.5h11M5.5 3.5v3M10.5 3.5v3M7 8.5l2.5 1.5L7 11.5z"/></svg>';

          const info = document.createElement('div');
          info.className = 'sl-meta';
          const lbl = document.createElement('div');
          lbl.className = 'sl-title';
          lbl.textContent = String(
            rep.mapName || rep.replayId || t('uiFront.saves.replayDefault', undefined, 'Replay')
          );
          const sub = document.createElement('div');
          sub.className = 'sl-sub';
          const dur = formatClock((rep.totalTicks || 0) / 20);
          sub.textContent = t(
            'uiFront.saves.replayMeta',
            { dur, cmds: rep.commandCount || 0 },
            `${dur} · ${rep.commandCount || 0} cmds`
          );
          info.append(lbl, sub);

          const actions = document.createElement('div');
          actions.className = 'sl-actions';

          const playBtn = document.createElement('button');
          playBtn.type = 'button';
          playBtn.className = 'bt';
          playBtn.innerHTML =
            '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M5 3.5l7 4.5-7 4.5z"/></svg>';
          const playSpan = document.createElement('span');
          playSpan.textContent = t('uiFront.saves.playBtn', undefined, 'PLAY');
          playBtn.appendChild(playSpan);
          playBtn.addEventListener(
            'click',
            () => {
              this.onUiClick();
              this.onPlayStoredReplay(rep.replayId);
            },
            listenerOptions(this)
          );

          const pubBtn = document.createElement('button');
          pubBtn.type = 'button';
          pubBtn.className = 'bt';
          pubBtn.textContent = t('uiFront.saves.publishBtn', undefined, 'PUBLISH');
          pubBtn.addEventListener(
            'click',
            () => {
              this.onUiClick();
              this._savesPublishTargetSource = rep.replayId;
              if (this.savesPublishPanel) this.savesPublishPanel.hidden = false;
              if (this.savesPublishResult) this.savesPublishResult.hidden = true;
              if (this.savesPublishTitle) {
                this.savesPublishTitle.value = String(
                  rep.mapName || rep.replayId || t('uiFront.saves.defaultPublishTitle', undefined, 'MALFUTURE Replay')
                );
              }
              if (this.savesPublishStatus) {
                this.savesPublishStatus.textContent = t(
                  'uiFront.publish.editAndUploadSaves',
                  undefined,
                  'Edit title and click Upload & Copy.'
                );
              }
              this.savesPublishTitle?.focus();
            },
            listenerOptions(this)
          );

          const delBtn = document.createElement('button');
          delBtn.type = 'button';
          delBtn.className = 'bt ib sl-del-btn';
          delBtn.innerHTML =
            '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 4.5h10M6.5 4.5v-2h3v2M4.5 4.5l.5 9h6l.5-9M7 7v4M9 7v4"/></svg>';
          delBtn.setAttribute('aria-label', t('uiFront.saves.deleteReplayAria', undefined, 'Delete replay archive'));
          delBtn.addEventListener(
            'click',
            () => {
              this.onUiClick();
              this.onDeleteStoredReplay(rep.replayId);
            },
            listenerOptions(this)
          );

          actions.append(playBtn, pubBtn, delBtn);
          row.append(icon, info, actions);
          this.replayArchiveList.appendChild(row);
        }
      }
    }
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
      void this._copyTextToClipboard(
        state.url,
        statusEl,
        t('uiFront.publish.publishedCopied', undefined, 'Published & share link copied to clipboard!')
      );
    } else if (resultEl && !state.url) {
      resultEl.hidden = true;
    }
  }

  private _markDialogOpened(dialog: HTMLDialogElement | null): void {
    if (!dialog) return;
    this._dialogOpenSeq.set(dialog, ++this._dialogSeq);
    this.onModalOpen?.();
  }

  private _shouldIgnoreSuppressedClose(dialog: HTMLDialogElement | null): boolean {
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
    this._savesPublishTargetSource = 'current';
    for (const [panel, titleEl, statusEl, resultEl, urlEl, btn] of [
      [
        this.savesPublishPanel,
        this.savesPublishTitle,
        this.savesPublishStatus,
        this.savesPublishResult,
        this.savesPublishUrl,
        this.btnSavesPublishConfirm,
      ],
      [
        this.endgamePublishPanel,
        this.endgamePublishTitle,
        this.endgamePublishStatus,
        this.endgamePublishResult,
        this.endgamePublishUrl,
        this.btnEndgamePublishConfirm,
      ],
    ] as const) {
      if (panel) panel.hidden = true;
      if (titleEl) titleEl.value = '';
      if (statusEl) statusEl.textContent = '';
      if (resultEl) resultEl.hidden = true;
      if (urlEl) urlEl.value = '';
      if (btn) btn.disabled = false;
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

function resolveLobbyGauntletConfig(lobbyState: {
  gauntletConfig?: Partial<GauntletConfig>;
  mapId: string;
}): GauntletConfig {
  return normalizeGauntletConfig({
    ...(lobbyState.gauntletConfig || TACTICAL_GAUNTLET_CONFIG.defaults),
    ...(GAUNTLET_MAP_BY_ID[lobbyState.mapId] ? { operationId: lobbyState.mapId as GauntletOperationId } : {}),
  });
}

function buildLobbyProceduralPayload(
  procedural: {
    theme?: string;
    resources?: string;
    urbanDensity?: string;
    waterLevel?: string;
  },
  enabled: boolean,
  playerCount: number,
  seed: number
) {
  return {
    enabled,
    players: playerCount,
    theme: procedural.theme || 'megacity',
    resources: procedural.resources || 'standard',
    urbanDensity: procedural.urbanDensity || 'standard',
    waterLevel: procedural.waterLevel || 'rivers',
    seed,
  };
}

function applyLobbyProceduralPatch(
  procedural: {
    players: number;
    theme: string;
    resources: string;
    urbanDensity: string;
    waterLevel: string;
    seed: number;
    seedText: string;
  },
  p: Record<string, any> | null | undefined
): void {
  if (!p || typeof p !== 'object') return;
  if (p.players && [2, 3, 4, 5, 6].includes(Number(p.players))) {
    procedural.players = Number(p.players);
  }
  if (p.theme) procedural.theme = p.theme;
  if (p.resources) procedural.resources = p.resources;
  if (p.urbanDensity) procedural.urbanDensity = p.urbanDensity;
  if (p.waterLevel) procedural.waterLevel = p.waterLevel;
  if (p.seed != null) {
    procedural.seed = parseSeedValue(p.seed);
    procedural.seedText = String(p.seed);
  }
}

/** The map to draw for a choice in the lobby. It is the one a match started with that choice asks for. */
function previewRequest(
  self: Parameters<typeof resolveMultiCountMapMeta>[0],
  mapId: string,
  procOpts?: PreviewProcOpts,
  playersOverride?: number
): MapRequest {
  if (mapId === 'procedural' && procOpts) return [mapId, procOpts.seed, procOpts];
  const { players, siegeSplit } = resolveMultiCountMapMeta(self, mapId, playersOverride);
  return [mapId, undefined, players ? { players, siegeSplit } : null];
}

function resolveMultiCountMapMeta(
  self: {
    _getActivePlayerCount?: () => number;
    _isMonolithSiegeMode?: () => boolean;
    lobbyState?: { slots?: Parameters<typeof deriveMonolithSiegeSplit>[0] };
  },
  mapId: string,
  playersOverride?: number
): {
  isMulti: boolean;
  players: number | undefined;
  siegeSplit: MonolithSiegeSplit | undefined;
  graphKey: string;
} {
  const isSurvival = Boolean(SURVIVAL_MAP_BY_ID[mapId]);
  const isNomad = Boolean(NOMAD_MAP_BY_ID[mapId]);
  const isSiegeMap = Boolean(SIEGE_MAP_BY_ID[mapId]);
  const isGauntletMap = Boolean(GAUNTLET_MAP_BY_ID[mapId]);
  const isGenericMulti =
    !isSurvival && !isNomad && !isSiegeMap && !isGauntletMap && Boolean(getSelectableMapPlayerCounts(mapId));
  const players = isSurvival
    ? (playersOverride ?? Math.max(1, Math.min(4, Number(self._getActivePlayerCount?.()) || 4)))
    : isNomad
      ? (playersOverride ?? Math.max(2, Math.min(6, Number(self._getActivePlayerCount?.()) || 4)))
      : isSiegeMap
        ? (playersOverride ?? Math.max(2, Math.min(4, Number(self._getActivePlayerCount?.()) || 4)))
        : isGauntletMap
          ? (playersOverride ?? Math.max(1, Math.min(2, Number(self._getActivePlayerCount?.()) || 1)))
          : isGenericMulti
            ? (playersOverride ??
              Math.max(2, Math.min(6, Number(self._getActivePlayerCount?.()) || MAPS[mapId]?.players || 4)))
            : undefined;
  const isMonolith = typeof self._isMonolithSiegeMode === 'function' ? self._isMonolithSiegeMode() : false;
  const siegeSplit =
    isSiegeMap && isMonolith && players && self.lobbyState?.slots
      ? deriveMonolithSiegeSplit(self.lobbyState.slots, players)
      : undefined;
  const isMulti = isSurvival || isNomad || isSiegeMap || isGauntletMap || isGenericMulti;
  return { isMulti, players, siegeSplit, graphKey: cardGraphKey(mapId, players, siegeSplit) };
}

function createRosterRowShell(
  doc: Document,
  slotIndex: number,
  primaryHex: string,
  isHumanOrMe: boolean
): { row: HTMLDivElement; bar: HTMLElement; num: HTMLSpanElement } {
  const row = doc.createElement('div');
  row.className = `lobby-slot-row fc-rr${isHumanOrMe ? ' is-human' : ''}`;
  row.style?.setProperty('--pc', primaryHex);
  if (row.dataset) row.dataset.slotIndex = String(slotIndex);

  const bar = doc.createElement('i');
  bar.className = 'fc-sp';
  bar.setAttribute('aria-hidden', 'true');

  const num = doc.createElement('span');
  num.className = 'fc-no nm';
  num.textContent = String(slotIndex + 1);
  return { row, bar, num };
}

function createFactionStepper(
  doc: Document,
  slotIndex: number,
  faction: string,
  onStep: (dir: -1 | 1) => void
): HTMLElement {
  const factionBrief = getFactionBriefData(faction);
  return buildStepper(doc, {
    control: 'faction',
    valueText: formatShortFaction(faction),
    prevLabel: t(
      'uiFront.lobby.slot.prevFactionAria',
      { n: slotIndex + 1 },
      `Previous faction for slot ${slotIndex + 1}`
    ),
    nextLabel: t('uiFront.lobby.slot.nextFactionAria', { n: slotIndex + 1 }, `Next faction for slot ${slotIndex + 1}`),
    title: factionBrief.tooltip,
    extraClass: 'lobby-slot-faction',
    onStep,
  });
}

function createMonolithRoleStepper(
  doc: Document,
  slotIndex: number,
  curRole: SiegeRole,
  onStep: () => void
): HTMLElement {
  return buildStepper(doc, {
    control: 'team',
    valueText:
      curRole === 'defender'
        ? t('uiFront.debrief.monolith.roleDefender', undefined, 'DEFENDER')
        : t('uiFront.debrief.monolith.roleAttacker', undefined, 'ATTACKER'),
    prevLabel: t('uiFront.lobby.slot.prevSideAria', { n: slotIndex + 1 }, `Previous side for slot ${slotIndex + 1}`),
    nextLabel: t('uiFront.lobby.slot.nextSideAria', { n: slotIndex + 1 }, `Next side for slot ${slotIndex + 1}`),
    extraClass: `lobby-slot-team lobby-slot-role is-${curRole}`,
    onStep,
  });
}

function createAllianceTeamStepper(
  doc: Document,
  slotIndex: number,
  curTeam: number,
  onStep: (dir: -1 | 1) => void
): HTMLElement {
  return buildStepper(doc, {
    control: 'team',
    valueText: t('uiFront.lobby.slot.teamNum', { n: curTeam }, `TEAM ${curTeam}`),
    prevLabel: t('uiFront.lobby.slot.prevTeamAria', { n: slotIndex + 1 }, `Previous team for slot ${slotIndex + 1}`),
    nextLabel: t('uiFront.lobby.slot.nextTeamAria', { n: slotIndex + 1 }, `Next team for slot ${slotIndex + 1}`),
    extraClass: 'lobby-slot-team',
    onStep,
  });
}

function formatClock(sec: number): string {
  return formatDurationClock(sec);
}
