import { getLocalizedFactionName, getLocalizedFactionShort, getLocalizedMapName } from '../../i18n/catalogFormat.js';
import { formatCredits, formatDurationClock, formatNumber, t, tPlural } from '../../i18n/format.js';
import { formatEntityDisplayName } from '../../i18n/simFormat.js';
import {
  FACTIONS,
  FACTION_ORDER,
  MAPS,
  SURVIVAL_MAP_BY_ID,
  NOMAD_MAP_BY_ID,
  SIEGE_MAP_BY_ID,
  GAUNTLET_MAP_BY_ID,
  TACTICAL_GAUNTLET_CONFIG,
  BUILDINGS,
  UNITS,
  getSelectableMapPlayerCounts,
  getGauntletLoadoutSpec,
  normalizeSuperweaponRaceConfig,
  normalizeGauntletConfig,
  isAllowedForFaction,
} from '../../game/config.js';
import { type ColorblindMode } from '../../assets/palette.js';
import { PUBLIC_WEB_ORIGIN, isLocalDesktopOrigin } from '../../net/tauriRuntime.js';
import {
  DEFAULT_KEYBINDS,
  formatKeyCodeLabel,
  normalizeKeybindMap,
  type KeybindActionId,
  type KeybindMap,
} from '../../game/input.js';
import { type MapRequest } from '../../game/matchMap.js';
import { cardGraphKey } from '../mapCardGraph.js';
import { type ExpansionMutators } from '../expansionHud.js';
import { type MatchIntroMode } from '../introSettings.js';
import {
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
} from '../matchHistory.js';
import { deriveMonolithSiegeSplit, swapMonolithSlotRoles } from '../../net/netSync.js';
import { type CampaignLaunchRequest, type CampaignProfileStorageLike } from '../frontCampaign.js';
import { buildStepper, formatShortFaction, getFactionBriefData } from '../frontCommanders.js';
import { parseSeedValue } from '../skirmishSetupStore.js';
import { type LobbyGameMode } from '../lobbyModeBriefs.js';
import {
  type BuildingDef,
  type CitadelBreachPhase,
  type CitadelTier,
  type FactionId,
  type GauntletConfig,
  type GauntletLoadoutId,
  type GauntletMedal,
  type GauntletMedalBreakdown,
  type MonolithSiegeConfig,
  type MonolithSiegeSplit,
  type NomadicConfig,
  type PowerDef,
  type ResearchDef,
  type SiegeConfig,
  type SiegePortalDef,
  type SiegeRole,
  type SuperweaponRaceConfig,
  type UnitDef,
  type WavePlayerScoreEntry,
  type WaveScoreLedger,
} from '../../game/types.js';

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

export const GAUNTLET_DIFFICULTY_LABELS: Record<string, string> = {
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

export interface LobbyCardJob {
  mapId: string;
  theme: string;
  players?: number;
  breachPortals?: ReadonlyArray<Partial<SiegePortalDef>> | null;
  canvas: HTMLCanvasElement;
  thumb: HTMLElement;
  baseColors: string[];
}

/** How long after the lobby is up, or a card first asked, the page starts making graphs the build made too. */
export const PRESET_CARDS_WAIT_MS = 400;

/** Longest the download of those graphs makes way for the lobby's background picture. */
export const LOBBY_SCENE_FIRST_MS = 4000;

interface PreviewProcOpts {
  players: number;
  theme: string;
  resources: string;
  urbanDensity: string;
  waterLevel: string;
  seed: number;
}

export const scheduleLobbyIdle = (cb: () => void): number => {
  const w = typeof window !== 'undefined' ? (window as Window & typeof globalThis) : null;
  if (w && typeof w.requestIdleCallback === 'function') return w.requestIdleCallback(() => cb(), { timeout: 400 });
  return setTimeout(cb, 16) as unknown as number;
};

export const cancelLobbyIdle = (handle: number): void => {
  const w = typeof window !== 'undefined' ? (window as Window & typeof globalThis) : null;
  if (w && typeof w.cancelIdleCallback === 'function') w.cancelIdleCallback(handle);
  clearTimeout(handle as unknown as ReturnType<typeof setTimeout>);
};

export type TechEntityDef = (BuildingDef | UnitDef | ResearchDef | PowerDef) & Record<string, any>;

export type TechGraphNode = {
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

export const DEFAULT_SLOT_FACTIONS: string[] = ['ironbloom', 'glassbone', 'chitin', 'aurelia', 'rustborn', 'ironbloom'];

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

export function resolveFaction(rawFaction: unknown): string {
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

export function setRematchPriority(button: HTMLButtonElement, primary: boolean): void {
  button.autofocus = primary;
  button.classList.toggle('pr', primary);
  button.classList.toggle('primary', primary);
  button.classList.toggle('secondary', !primary);
}

export function buildOrbitalDispatch(dispatch: string): HTMLFormElement {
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

export function resolveLobbyGauntletConfig(lobbyState: {
  gauntletConfig?: Partial<GauntletConfig>;
  mapId: string;
}): GauntletConfig {
  return normalizeGauntletConfig({
    ...(lobbyState.gauntletConfig || TACTICAL_GAUNTLET_CONFIG.defaults),
    ...(GAUNTLET_MAP_BY_ID[lobbyState.mapId] ? { operationId: lobbyState.mapId as GauntletOperationId } : {}),
  });
}

export function buildLobbyProceduralPayload(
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

export function applyLobbyProceduralPatch(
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
export function previewRequest(
  self: Parameters<typeof resolveMultiCountMapMeta>[0],
  mapId: string,
  procOpts?: PreviewProcOpts,
  playersOverride?: number
): MapRequest {
  if (mapId === 'procedural' && procOpts) return [mapId, procOpts.seed, procOpts];
  const { players, siegeSplit } = resolveMultiCountMapMeta(self, mapId, playersOverride);
  return [mapId, undefined, players ? { players, siegeSplit } : null];
}

export function resolveMultiCountMapMeta(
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

export function createRosterRowShell(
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

export function createFactionStepper(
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

export function createMonolithRoleStepper(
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

export function createAllianceTeamStepper(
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

export function formatClock(sec: number): string {
  return formatDurationClock(sec);
}
