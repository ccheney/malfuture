/**
 * AoE4-Style Broadcast Observer / Caster HUD & Auto-Director Controller.
 * Direct DOM implementation with zero runtime dependencies.
 */

import { getActiveColorblindMode, getTeamColor, PALETTE } from '../assets/palette.js';
import { BUILDINGS, RESEARCH, UNITS } from '../game/config.js';
import type { ReplayData, ReplayTimelineEvent } from '../game/replayManager.js';
import { isArmyUnit } from '../game/tacticalGauntletSystem.js';
import type { SimulationLike } from '../game/types.js';
import { getLocalizedFactionShort, getLocalizedMapName, getLocalizedModeName } from '../i18n/catalogFormat.js';
import { formatNumber, t } from '../i18n/format.js';
import { formatEntityDisplayName } from '../i18n/simFormat.js';
import { reserveButtonLabels, setToggleLabel, formatClockMmSs } from './domUtils.js';

export type ObserverModeKind = 'replay' | 'live';
export type CasterTabId = 'economy' | 'production' | 'army' | 'graphs';
export type GraphMetricId = 'armyValue' | 'economy' | 'score';

export interface ObserverQueueItemView {
  category: string;
  id: string;
  label: string;
  pct: number;
}

export interface ObserverTeamSnapshot {
  id: number;
  name: string;
  faction: string;
  factionShort: string;
  colorHex: string;
  allianceTeam: number;
  defeated: boolean;
  credits: number;
  alloy: number;
  vtxPerMin: number;
  alloyPerMin: number;
  popUsed: number;
  /** Population held by unit queues, counted against the cap before the units exist. */
  popQueued: number;
  popCap: number;
  powerProduced: number;
  powerConsumed: number;
  lowPower: boolean;
  yardTier: number;
  harvesters: number;
  salvagers: number;
  salvageRelays: number;
  unitCount: number;
  combatUnitCount: number;
  buildingCount: number;
  armyValue: number;
  kills: number;
  losses: number;
  score: number;
  unitCounts: Record<string, number>;
  queues: ObserverQueueItemView[];
  hqX: number | null;
  hqZ: number | null;
  diploTag: string;
}

export interface ObserverRateState {
  prevTime: number;
  prevEarned: Map<number, number>;
  prevAlloyEarned: Map<number, number>;
  vtxRate: Map<number, number>;
  alloyRate: Map<number, number>;
}

export interface ObserverHistoryPoint {
  timeSec: number;
  teams: Array<{
    id: number;
    colorHex: string;
    name: string;
    armyValue: number;
    economy: number;
    score: number;
  }>;
}

export interface AutoDirectorState {
  targetX: number;
  targetZ: number;
  lastSwitchAt: number;
  lastScore: number;
}

export interface ObserverHudCallbacks {
  onTogglePause?: () => void;
  onSetSpeed?: (speed: number) => void;
  onSeekTick?: (tick: number) => void;
  onCancelSeek?: () => void;
  onSelectPov?: (pov: string) => void;
  onFocusTeam?: (teamId: number, wx: number, wz: number) => void;
  onToggleDirector?: (enabled: boolean) => void;
  onExit?: () => void;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyRecord = Record<string, any>;

const OBSERVER_SPEEDS = [0.5, 1, 2, 4, 8] as const;

interface ObserverCardView {
  card: HTMLElement;
  koBadge: HTMLElement;
  facBadge: HTMLElement;
  eyeBtn: HTMLButtonElement;
  vtxVal: HTMLElement;
  vtxRate: HTMLElement;
  alyVal: HTMLElement;
  alyRate: HTMLElement;
  popVal: HTMLElement;
  popQueued: HTMLElement;
  pwrVal: HTMLElement;
  yrdVal: HTMLElement;
  armVal: HTMLElement;
}

interface ObserverProdView {
  nameEl: HTMLElement;
  popEl: HTMLElement;
  chips: HTMLElement;
  /** Null until the first fill, so an idle queue still gets its IDLE chip. */
  chipKey: string | null;
}

/**
 * A mouse click (detail > 0) focuses a tabindex control; drop that focus so the next Space reaches the
 * global pause hotkey instead of the control's own key handler. Keyboard activation and forwarded
 * pointer-lock clicks (detail 0) keep focus where it is.
 */
function releasePointerFocus(el: HTMLElement, ev: { detail?: number }): void {
  if ((ev.detail ?? 0) > 0) el.blur?.();
}

/** Writes text only when it changed, so steady values cost no DOM work. */
function setText(el: { textContent: string | null }, text: string): void {
  if (el.textContent !== text) el.textContent = text;
}

/** Whole numbers up to 99,999; above that one decimal of thousands, so a chip cell keeps its width. */
export function formatStat(n: number): string {
  const v = Math.round(Number(n) || 0);
  if (Math.abs(v) < 100000) return String(v);
  return `${(v / 1000).toFixed(Math.abs(v) < 1000000 ? 1 : 0)}k`;
}

export function formatMatchTime(sec: number): string {
  return formatClockMmSs(sec);
}

export function resolveObserverTeamColor(sim: AnyRecord | null | undefined, teamId: number): string {
  const teams = Array.isArray(sim?.teams) ? sim.teams : [];
  const t = teams[teamId] || null;
  const faction = t?.faction || (teamId === 1 ? 'glassbone' : 'ironbloom');
  const isTwoDistinct =
    teams.length <= 2 &&
    (teams.length < 2 || (teams[0]?.faction || 'ironbloom') !== (teams[1]?.faction || 'glassbone'));
  if (getActiveColorblindMode() === 'normal' && isTwoDistinct && teamId <= 1) {
    const facPal = (PALETTE.factions as Record<string, { primaryHex?: string } | undefined>)[faction];
    if (facPal?.primaryHex) return facPal.primaryHex;
  }
  return getTeamColor(t?.colorIndex ?? teamId).primaryHex;
}

export function createObserverRateState(): ObserverRateState {
  return {
    prevTime: -1,
    prevEarned: new Map(),
    prevAlloyEarned: new Map(),
    vtxRate: new Map(),
    alloyRate: new Map(),
  };
}

function progressPct(progress: unknown, total: unknown): number {
  const p = Number(progress) || 0;
  const t = Math.max(0.1, Number(total) || 1);
  return Math.min(100, Math.max(0, Math.round((p / t) * 100)));
}

const _graphemeSegmenter =
  typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function'
    ? new Intl.Segmenter(undefined, { granularity: 'grapheme' })
    : null;

function truncateGraphemes(text: string, maxGraphemes: number): string {
  if (text.length <= maxGraphemes) return text;
  if (_graphemeSegmenter) {
    let out = '';
    let count = 0;
    for (const seg of _graphemeSegmenter.segment(text)) {
      if (count >= maxGraphemes) break;
      out += seg.segment;
      count++;
    }
    return out;
  }
  return Array.from(text).slice(0, maxGraphemes).join('');
}

function buildingLabel(type: string, faction = 'ironbloom'): string {
  const def = (BUILDINGS as Record<string, { short?: string; name?: string } | undefined>)[type];
  if (def) {
    return formatEntityDisplayName('building', type, faction, { short: true }).toUpperCase();
  }
  return String(type).toUpperCase();
}

export function computeObserverSnapshot(
  sim: SimulationLike & AnyRecord,
  rateState?: ObserverRateState
): ObserverTeamSnapshot[] {
  const teams = Array.isArray(sim?.teams) ? sim.teams : [];
  const units = Array.isArray(sim?.units) ? sim.units : [];
  const buildings = Array.isArray(sim?.buildings) ? sim.buildings : [];
  const salvageNodes = Array.isArray(sim?.salvageNodes) ? sim.salvageNodes : [];
  const statsArr = Array.isArray(sim?.stats) ? sim.stats : [];
  const simTime = Number(sim?.time ?? 0);
  const gameMode = typeof sim?.gameMode === 'string' ? sim.gameMode : null;

  let sampleRates = false;
  let dtMin = 0;
  if (rateState) {
    const isInit = rateState.prevTime < 0;
    const isRewind = !isInit && simTime < rateState.prevTime - 0.5;
    if (isInit || isRewind) {
      rateState.prevTime = simTime;
      if (isRewind) {
        // Rewound via seek: reset rate baseline cleanly
        rateState.vtxRate.clear();
        rateState.alloyRate.clear();
      }
      for (let t = 0; t < teams.length; t++) {
        const st = statsArr[t] || {};
        rateState.prevEarned.set(t, Number(st.earned ?? 0));
        rateState.prevAlloyEarned.set(t, Number(st.alloyEarned ?? 0));
      }
    } else if (simTime - rateState.prevTime >= 2.0) {
      dtMin = (simTime - rateState.prevTime) / 60;
      sampleRates = true;
    }
  }

  const perTeam: ObserverTeamSnapshot[] = teams.map((team, idx) => {
    const faction = String(team?.faction || 'ironbloom');
    const factionShort = getLocalizedFactionShort(faction);
    const st = statsArr[idx] || {};
    const earned = Number(st.earned ?? 0);
    const alloyEarned = Number(st.alloyEarned ?? 0);

    if (sampleRates && rateState && dtMin > 0) {
      const prevE = rateState.prevEarned.get(idx) ?? earned;
      const prevA = rateState.prevAlloyEarned.get(idx) ?? alloyEarned;
      const instVtx = Math.max(0, (earned - prevE) / dtMin);
      const instAly = Math.max(0, (alloyEarned - prevA) / dtMin);
      const oldVtx = rateState.vtxRate.get(idx);
      const oldAly = rateState.alloyRate.get(idx);
      rateState.vtxRate.set(idx, Math.round(oldVtx != null ? oldVtx * 0.55 + instVtx * 0.45 : instVtx));
      rateState.alloyRate.set(idx, Math.round(oldAly != null ? oldAly * 0.55 + instAly * 0.45 : instAly));
      rateState.prevEarned.set(idx, earned);
      rateState.prevAlloyEarned.set(idx, alloyEarned);
    }

    const queues: ObserverQueueItemView[] = [];
    const qObj = (team?.queues || {}) as Record<string, AnyRecord[] | undefined>;
    for (const cat of ['building', 'droid', 'vehicle', 'research']) {
      const arr = Array.isArray(qObj[cat]) ? qObj[cat]! : [];
      for (let qi = 0; qi < arr.length && qi < 3; qi++) {
        const q = arr[qi];
        const qType = q?.type ?? q?.id;
        if (!qType) continue;
        const def =
          cat === 'building'
            ? (BUILDINGS as Record<string, { short?: string; name?: string } | undefined>)[qType]
            : cat === 'research'
              ? (RESEARCH as Record<string, { short?: string; name?: string } | undefined>)[qType]
              : (UNITS as Record<string, { short?: string; name?: string } | undefined>)[qType];
        const entityCat = cat === 'building' ? 'building' : cat === 'research' ? 'research' : 'unit';
        const label = def
          ? formatEntityDisplayName(entityCat, String(qType), faction, { short: true }).toUpperCase()
          : String(qType).toUpperCase();
        queues.push({ category: cat, id: String(qType), label, pct: progressPct(q.progress, q.buildTime) });
      }
    }
    // AI commanders skip the building queue: a paid building waits in readyBuilding until it is placed.
    if (team?.readyBuilding) {
      const bLbl = buildingLabel(team.readyBuilding, faction);
      queues.push({
        category: 'placing',
        id: String(team.readyBuilding),
        label: t('uiHud.observer.queueReady', { label: bLbl }, `${bLbl} READY`),
        pct: 100,
      });
    }

    const usage = typeof sim.getPopUsage === 'function' ? sim.getPopUsage(idx) : null;
    const popCap = usage ? Number(usage.cap ?? 0) : typeof sim.getPopCap === 'function' ? sim.getPopCap(idx) : 0;
    const popUsed = usage ? Number(usage.used ?? 0) : 0;

    const strat = sim.strategy as {
      getDiplomacy?: (a: number, b: number) => string;
      bounties?: Record<string, { total?: number } | number>;
    } | null;
    const myId = team?.id ?? idx;
    const myAll = team?.allianceTeam ?? idx + 1;
    const trucePeers: string[] = [];
    const allyPeers: string[] = [];
    if (strat && typeof strat.getDiplomacy === 'function') {
      for (let oi = 0; oi < teams.length; oi++) {
        const ot = teams[oi];
        if (!ot || ot.defeated) continue;
        const oid = ot.id ?? oi;
        if (oid === myId) continue;
        const stance = strat.getDiplomacy(myId, oid);
        if (stance === 'ceasefire' || stance === 'truce') {
          trucePeers.push(`P${oid + 1}`);
        } else if (stance === 'ally' && (ot.allianceTeam ?? oi + 1) !== myAll) {
          allyPeers.push(`P${oid + 1}`);
        }
      }
    }
    const rawBounty = strat?.bounties?.[myId];
    const bountyAmt = Math.round(typeof rawBounty === 'number' ? rawBounty : Number(rawBounty?.total ?? 0));
    const diploParts: string[] = [];
    if (allyPeers.length > 0) {
      diploParts.push(t('uiHud.observer.diploAlly', { peers: allyPeers.join(',') }, `ALLY ${allyPeers.join(',')}`));
    }
    if (trucePeers.length > 0) {
      diploParts.push(t('uiHud.observer.diploTruce', { peers: trucePeers.join(',') }, `TRUCE ${trucePeers.join(',')}`));
    }
    if (bountyAmt > 0) diploParts.push(`$${formatStat(bountyAmt)}`);

    const defaultName = team?.isHuman
      ? t('uiHud.observer.commanderDefault', { n: idx + 1 }, `Commander ${idx + 1}`)
      : t('uiHud.observer.aiCommanderDefault', { n: idx + 1 }, `AI Commander ${idx + 1}`);
    return {
      id: myId,
      name: truncateGraphemes(String(team?.name || defaultName), 28),
      faction,
      factionShort,
      colorHex: resolveObserverTeamColor(sim, idx),
      allianceTeam: myAll,
      defeated: Boolean(team?.defeated),
      credits: Math.round(Number(team?.credits ?? 0)),
      alloy: Math.round(Number(team?.alloy ?? 0)),
      vtxPerMin: rateState?.vtxRate.get(idx) ?? 0,
      alloyPerMin: rateState?.alloyRate.get(idx) ?? Math.round(Number(team?.alloyIncome ?? 0) * 60),
      popUsed,
      popQueued: Number(usage?.queued ?? 0),
      popCap,
      powerProduced: Math.round(Number(team?.powerProduced ?? 0)),
      powerConsumed: Math.round(Number(team?.powerConsumed ?? 0)),
      lowPower: Boolean(team?.lowPower),
      yardTier: 1,
      harvesters: 0,
      salvagers: 0,
      salvageRelays: 0,
      unitCount: 0,
      combatUnitCount: 0,
      buildingCount: 0,
      armyValue: 0,
      kills: Math.round(Number(st.kills ?? 0)),
      losses: Math.round(Number(st.unitsLost ?? 0)),
      score: Math.round(earned * 0.5 + alloyEarned * 1.2 + Number(st.kills ?? 0) * 80),
      unitCounts: {},
      queues,
      hqX: null,
      hqZ: null,
      diploTag: diploParts.join(' · '),
    };
  });

  if (sampleRates && rateState) {
    rateState.prevTime = simTime;
  }

  // Foundations and yard upgrades are the bulk of what AI commanders produce: list them after the queues.
  const constructing = perTeam.map(() => new Map<string, { count: number; pctSum: number }>());
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b || b.dead || (b.hp ?? 0) <= 0) continue;
    const snap = perTeam[b.team];
    if (!snap) continue;
    snap.buildingCount++;
    const progress = Number(b.buildProgress ?? 1);
    if (progress < 1) {
      const group = constructing[b.team].get(b.type) || { count: 0, pctSum: 0 };
      group.count++;
      group.pctSum += Math.max(0, progress) * 100;
      constructing[b.team].set(b.type, group);
    } else if (b.type === 'yard' && Number(b.upgradingTier ?? 0) > 0) {
      snap.queues.push({
        category: 'upgrade',
        id: `yard_t${b.upgradingTier}`,
        label: `${buildingLabel('yard', snap.faction)} T${b.upgradingTier}`,
        pct: progressPct(b.upgradeProgress, 1),
      });
    }
    if (b.type === 'yard') {
      if (progress >= 1) snap.yardTier = Math.max(snap.yardTier, Number(b.yardTier ?? 1));
      snap.hqX = b.x ?? (b.tx + (b.w || 4) * 0.5) * 4;
      snap.hqZ = b.z ?? (b.tz + (b.h || 4) * 0.5) * 4;
    } else if (snap.hqX == null) {
      snap.hqX = b.x ?? null;
      snap.hqZ = b.z ?? null;
    }
  }
  for (let ti = 0; ti < perTeam.length; ti++) {
    const fac = perTeam[ti].faction;
    for (const [type, group] of constructing[ti]) {
      const bLbl = buildingLabel(type, fac);
      perTeam[ti].queues.push({
        category: 'construction',
        id: type,
        label: group.count > 1 ? `${bLbl} ×${group.count}` : bLbl,
        pct: Math.min(100, Math.max(0, Math.round(group.pctSum / group.count))),
      });
    }
  }

  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (!u || u.dead || (u.hp ?? 0) <= 0) continue;
    const snap = perTeam[u.team];
    if (!snap) continue;
    snap.unitCount++;
    snap.unitCounts[u.type] = (snap.unitCounts[u.type] || 0) + 1;
    const uDef = (UNITS as Record<string, { cost?: number; alloyCost?: number; weapon?: unknown } | undefined>)[u.type];
    if (u.type === 'harvester') {
      snap.harvesters++;
    } else if (u.type === 'salvager' || u.isSalvager) {
      snap.salvagers++;
    } else if (isArmyUnit(u, gameMode)) {
      // The player HUD's ARMY rule: armed units, plus Gauntlet specialists. Army value covers the same set.
      snap.combatUnitCount++;
      snap.armyValue += Math.round((uDef?.cost || 100) + (uDef?.alloyCost || 0) * 2.5);
    }
    if (snap.hqX == null && u.x != null && u.z != null) {
      snap.hqX = u.x;
      snap.hqZ = u.z;
    }
  }

  for (let i = 0; i < salvageNodes.length; i++) {
    const sn = salvageNodes[i];
    if (!sn || sn.owner < 0) continue;
    const snap = perTeam[sn.owner];
    if (snap) snap.salvageRelays++;
  }

  for (let i = 0; i < perTeam.length; i++) {
    perTeam[i].score += perTeam[i].armyValue + perTeam[i].buildingCount * 120;
  }

  return perTeam;
}

export function computeAutoDirectorTarget(
  sim: SimulationLike & AnyRecord,
  state: AutoDirectorState,
  nowSec: number
): { wx: number; wz: number } | null {
  if (!sim) return null;
  const candidates: Array<{ x: number; z: number; weight: number }> = [];

  // Highest priority: active superweapons or exposed relic carriers
  const pings = Array.isArray(sim.alertPings) ? sim.alertPings : [];
  for (let i = 0; i < pings.length; i++) {
    const p = pings[i];
    if (!p || (p.life != null && p.life <= 0)) continue;
    const x = p.x ?? p.wx;
    const z = p.z ?? p.wz;
    if (x == null || z == null) continue;
    const w = p.kind === 'superweapon' ? 120 : p.kind === 'attack' ? 55 : 28;
    candidates.push({ x, z, weight: w });
  }

  // Active projectiles indicate live skirmishes
  const projectiles = Array.isArray(sim.projectiles) ? sim.projectiles : [];
  for (let i = 0; i < projectiles.length; i += 2) {
    const pr = projectiles[i];
    if (!pr || pr.x == null || pr.z == null) continue;
    candidates.push({ x: pr.x, z: pr.z, weight: 45 });
  }

  // Units currently in combat or taking hit flashes
  const units = Array.isArray(sim.units) ? sim.units : [];
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (!u || u.dead || (u.hp ?? 0) <= 0 || u.x == null || u.z == null) continue;
    const hitFlash = Number(u.hitFlash ?? 0);
    if (hitFlash > 0.05 || u.attackTargetId != null) {
      candidates.push({ x: u.x, z: u.z, weight: hitFlash > 0.05 ? 36 : 18 });
    }
  }

  if (candidates.length === 0) {
    return null;
  }

  // Cluster candidates in 36-unit cells to pick the hottest zone
  let bestCellWeight = -1;
  let bestX = state.targetX;
  let bestZ = state.targetZ;
  const buckets = new Map<string, { sumX: number; sumZ: number; weight: number }>();
  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i];
    const key = `${Math.floor(c.x / 36)},${Math.floor(c.z / 36)}`;
    let b = buckets.get(key);
    if (!b) {
      b = { sumX: 0, sumZ: 0, weight: 0 };
      buckets.set(key, b);
    }
    b.sumX += c.x * c.weight;
    b.sumZ += c.z * c.weight;
    b.weight += c.weight;
  }
  for (const b of buckets.values()) {
    if (b.weight > bestCellWeight) {
      bestCellWeight = b.weight;
      bestX = b.sumX / b.weight;
      bestZ = b.sumZ / b.weight;
    }
  }

  const dist = Math.hypot(bestX - state.targetX, bestZ - state.targetZ);
  const elapsed = nowSec - state.lastSwitchAt;
  if (elapsed < 4.5 && bestCellWeight < state.lastScore * 1.65 && state.lastSwitchAt > 0) {
    return { wx: state.targetX, wz: state.targetZ };
  }
  if (dist > 14 || state.lastSwitchAt <= 0) {
    state.targetX = bestX;
    state.targetZ = bestZ;
    state.lastSwitchAt = nowSec;
    state.lastScore = bestCellWeight;
  }
  return { wx: state.targetX, wz: state.targetZ };
}

export class ObserverHud {
  root: HTMLElement | null;
  briefingEl: HTMLElement | null;
  cb: ObserverHudCallbacks;

  active = false;
  mode: ObserverModeKind = 'replay';
  activeTab: CasterTabId = 'economy';
  graphMetric: GraphMetricId = 'armyValue';
  casterVisible = true;
  scoreboardCompact = false;
  autoDirector = false;
  povMode = 'observer';

  rateState: ObserverRateState = createObserverRateState();
  history: ObserverHistoryPoint[] = [];
  lastHistorySampleSec = -10;
  directorState: AutoDirectorState = { targetX: 0, targetZ: 0, lastSwitchAt: -10, lastScore: 0 };

  private _scoreboardEl: HTMLElement | null = null;
  private _scoreboardToolbarEl: HTMLElement | null = null;
  private _scoreboardCountEl: HTMLElement | null = null;
  private _scoreboardToggleBtn: HTMLButtonElement | null = null;
  private _lastAvailScoreboardWidth = 0;
  private _casterDockEl: HTMLElement | null = null;
  private _casterBodyEl: HTMLElement | null = null;
  private _casterTabs: Map<CasterTabId, HTMLButtonElement> = new Map();
  private _casterToggleBtn: HTMLButtonElement | null = null;
  private _bottomBarEl: HTMLElement | null = null;
  private _divergenceEl: HTMLElement | null = null;
  private _timelineRowEl: HTMLElement | null = null;
  private _sliderEl: HTMLInputElement | null = null;
  private _markersEl: HTMLElement | null = null;
  private _tooltipEl: HTMLElement | null = null;
  private _clockEl: HTMLElement | null = null;
  private _livePillEl: HTMLElement | null = null;
  private _playBtn: HTMLButtonElement | null = null;
  private _skipGroupEl: HTMLElement | null = null;
  private _seekStatusEl: HTMLElement | null = null;
  private _seekStatusLabelEl: HTMLElement | null = null;
  private _seekCancelBtn: HTMLButtonElement | null = null;
  private _lastCurrentTick = 0;
  private _lastTotalTicks = 0;
  private _lastSeekTargetTick = -1;
  private _speedBtns: HTMLButtonElement[] = [];
  private _povSelect: HTMLSelectElement | null = null;
  private _directorBtn: HTMLButtonElement | null = null;
  private _exitBtn: HTMLButtonElement | null = null;

  private _builtEventsRef: ReplayTimelineEvent[] | null = null;
  private _builtTotalTicks = -1;
  private _scoreboardStructKey = '';
  private _casterStructKey = '';
  private _cardViews: Map<number, ObserverCardView> = new Map();
  private _latestSnaps: Map<number, ObserverTeamSnapshot> = new Map();
  private _casterCells: Map<number, HTMLElement[]> = new Map();
  private _prodViews: Map<number, ObserverProdView> = new Map();
  private _graphBtns: Map<GraphMetricId, HTMLButtonElement> = new Map();
  private _graphDrawKey = '';
  private _lastPovKey = '';
  private _graphCanvas: HTMLCanvasElement | null = null;
  private _scrubbing = false;
  private _stripResizeObserver: ResizeObserver | null = null;
  private _onWindowResize: (() => void) | null = null;

  constructor(
    root: HTMLElement | null = typeof document !== 'undefined' ? document.getElementById('observer-hud-root') : null,
    briefingEl: HTMLElement | null = typeof document !== 'undefined'
      ? document.getElementById('replay-briefing-overlay')
      : null,
    callbacks: ObserverHudCallbacks = {}
  ) {
    this.root = root;
    this.briefingEl = briefingEl;
    this.cb = callbacks;
    if (this.root) {
      this._buildDom();
    }
  }

  private _buildDom(): void {
    if (!this.root) return;
    this.root.replaceChildren();

    const scoreboard = document.createElement('section');
    scoreboard.className = 'obs-scoreboard-bar';
    scoreboard.setAttribute('aria-label', t('uiHud.observer.ariaScoreboard', undefined, 'Observer Player Scoreboard'));
    this._scoreboardEl = scoreboard;

    const dock = document.createElement('aside');
    dock.className = 'obs-caster-dock';
    dock.setAttribute('aria-label', t('uiHud.observer.ariaCaster', undefined, 'Observer Caster Telemetry'));

    const tabsRow = document.createElement('div');
    tabsRow.className = 'obs-caster-tabs';
    tabsRow.setAttribute('role', 'tablist');

    const tabDefs: Array<{ id: CasterTabId; label: string }> = [
      { id: 'economy', label: t('uiHud.observer.tab.economy', undefined, '1 ECO') },
      { id: 'production', label: t('uiHud.observer.tab.production', undefined, '2 PROD') },
      { id: 'army', label: t('uiHud.observer.tab.army', undefined, '3 ARMY') },
      { id: 'graphs', label: t('uiHud.observer.tab.graphs', undefined, '4 GRAPH') },
    ];
    for (const td of tabDefs) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'obs-caster-tab';
      btn.textContent = td.label;
      btn.setAttribute('role', 'tab');
      btn.setAttribute('aria-selected', String(td.id === this.activeTab));
      btn.addEventListener('click', () => this.setCasterTab(td.id));
      tabsRow.appendChild(btn);
      this._casterTabs.set(td.id, btn);
    }

    const collapseBtn = document.createElement('button');
    collapseBtn.type = 'button';
    collapseBtn.className = 'obs-caster-toggle';
    collapseBtn.title = t('uiHud.observer.toggleCasterTitle', undefined, 'Toggle Caster Panel (H)');
    collapseBtn.textContent = 'H';
    collapseBtn.addEventListener('click', () => this.toggleCasterVisible());
    tabsRow.appendChild(collapseBtn);
    this._casterToggleBtn = collapseBtn;

    const casterBody = document.createElement('div');
    casterBody.className = 'obs-caster-body';
    dock.append(tabsRow, casterBody);
    this._casterDockEl = dock;
    this._casterBodyEl = casterBody;

    const bottom = document.createElement('section');
    bottom.className = 'obs-bottom-bar';
    bottom.setAttribute('aria-label', t('uiHud.observer.ariaPlayback', undefined, 'Observer Playback Controls'));

    const divBanner = document.createElement('div');
    divBanner.className = 'obs-divergence-banner';
    divBanner.hidden = true;
    this._divergenceEl = divBanner;

    const timelineRow = document.createElement('div');
    timelineRow.className = 'obs-timeline-row';

    const trackWrap = document.createElement('div');
    trackWrap.className = 'obs-timeline-track-wrap';

    const slider = document.createElement('input');
    slider.type = 'range';
    slider.min = '0';
    slider.max = '100';
    slider.value = '0';
    slider.className = 'obs-timeline-slider';
    slider.setAttribute('aria-label', t('uiHud.observer.ariaTimeline', undefined, 'Replay Timeline Scrubber'));

    const markers = document.createElement('div');
    markers.className = 'obs-timeline-markers';

    const tooltip = document.createElement('div');
    tooltip.className = 'obs-timeline-tooltip';
    tooltip.hidden = true;

    slider.addEventListener('pointerdown', () => {
      this._scrubbing = true;
    });
    slider.addEventListener('pointerup', () => {
      this._scrubbing = false;
    });
    slider.addEventListener('input', () => {
      const targetTick = Math.max(0, Math.floor(Number(slider.value) || 0));
      const maxTick = Math.max(1, Number(slider.max) || 1);
      const pct = (targetTick / maxTick) * 100;
      tooltip.style.left = `${pct}%`;
      tooltip.textContent = formatMatchTime(targetTick / 20);
      tooltip.hidden = false;
    });
    slider.addEventListener('change', (ev: Event) => {
      this._scrubbing = false;
      tooltip.hidden = true;
      const targetTick = Math.max(0, Math.floor(Number(slider.value) || 0));
      releasePointerFocus(slider, ev as MouseEvent);
      this.cb.onSeekTick?.(targetTick);
    });
    slider.addEventListener('mousemove', (ev) => {
      const rect = slider.getBoundingClientRect();
      if (rect.width <= 0) return;
      const u = Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width));
      const maxTick = Math.max(0, Number(slider.max) || 0);
      const hoverTick = Math.round(u * maxTick);
      tooltip.style.left = `${u * 100}%`;
      tooltip.textContent = formatMatchTime(hoverTick / 20);
      tooltip.hidden = false;
    });
    slider.addEventListener('mouseleave', () => {
      if (!this._scrubbing) tooltip.hidden = true;
    });

    const seekStatus = document.createElement('div');
    seekStatus.className = 'obs-seek-status';
    seekStatus.hidden = true;
    const seekLabel = document.createElement('span');
    seekLabel.className = 'obs-seek-label';
    const seekCancel = document.createElement('button');
    seekCancel.type = 'button';
    seekCancel.className = 'obs-btn obs-seek-cancel';
    seekCancel.textContent = t('uiHud.observer.stop', undefined, 'STOP');
    seekCancel.title = t('uiHud.observer.stopTitle', undefined, 'Stop fast-forwarding at the current timestamp');
    seekCancel.addEventListener('click', (ev: MouseEvent) => {
      releasePointerFocus(seekCancel, ev);
      this.cb.onCancelSeek?.();
    });
    seekStatus.append(seekLabel, seekCancel);
    this._seekStatusEl = seekStatus;
    this._seekStatusLabelEl = seekLabel;
    this._seekCancelBtn = seekCancel;

    trackWrap.append(markers, slider, tooltip);
    timelineRow.append(trackWrap, seekStatus);
    this._timelineRowEl = timelineRow;
    this._sliderEl = slider;
    this._markersEl = markers;
    this._tooltipEl = tooltip;

    const controlsRow = document.createElement('div');
    controlsRow.className = 'obs-controls-row';

    const left = document.createElement('div');
    left.className = 'obs-controls-left';

    const livePill = document.createElement('span');
    livePill.className = 'obs-live-pill';
    livePill.hidden = true;
    const liveDot = document.createElement('span');
    liveDot.className = 'obs-live-dot';
    const liveText = document.createElement('span');
    liveText.textContent = t('uiHud.observer.liveSpectator', undefined, 'LIVE SPECTATOR');
    livePill.append(liveDot, liveText);
    this._livePillEl = livePill;

    const clock = document.createElement('span');
    clock.className = 'obs-clock';
    clock.textContent = '00:00 / 00:00';
    this._clockEl = clock;

    const playBtn = document.createElement('button');
    playBtn.type = 'button';
    playBtn.className = 'obs-btn';
    playBtn.textContent = t('uiHud.observer.pause', undefined, 'PAUSE');
    reserveButtonLabels(
      playBtn,
      playBtn.textContent,
      t('uiHud.observer.play', undefined, 'PLAY'),
      t('uiHud.observer.restart', undefined, 'RESTART')
    );
    playBtn.title = t('uiHud.observer.playPauseTitle', undefined, 'Play / Pause (Space)');
    playBtn.addEventListener('click', () => this.cb.onTogglePause?.());
    this._playBtn = playBtn;

    const speedGroup = document.createElement('div');
    speedGroup.className = 'obs-speed-group';
    speedGroup.setAttribute('role', 'group');
    speedGroup.setAttribute('aria-label', t('uiHud.observer.ariaSpeed', undefined, 'Replay Playback Speed'));
    this._speedBtns = [];
    for (const sp of OBSERVER_SPEEDS) {
      const sb = document.createElement('button');
      sb.type = 'button';
      sb.className = 'obs-btn';
      sb.dataset.speed = String(sp);
      sb.textContent = `${sp}×`;
      sb.setAttribute('aria-pressed', String(sp === 1));
      sb.addEventListener('click', () => this.cb.onSetSpeed?.(sp));
      speedGroup.appendChild(sb);
      this._speedBtns.push(sb);
    }
    const { povSelect, right } = this._buildReplayButtons(left, livePill, clock, playBtn, speedGroup);
    povSelect.className = 'obs-pov-select';
    povSelect.setAttribute('aria-label', t('uiHud.observer.ariaFowPov', undefined, 'Fog of War Perspective'));
    povSelect.addEventListener('change', () => {
      this.povMode = povSelect.value;
      this.cb.onSelectPov?.(povSelect.value);
    });
    this._povSelect = povSelect;

    const directorBtn = document.createElement('button');
    directorBtn.type = 'button';
    directorBtn.className = 'obs-btn';
    directorBtn.textContent = t('uiHud.observer.autoDirector', undefined, 'AUTO-DIRECTOR');
    directorBtn.setAttribute('aria-pressed', 'false');
    directorBtn.title = t(
      'uiHud.observer.autoDirectorTitle',
      undefined,
      'Automatically glide camera to active battles (yields on manual pan)'
    );
    directorBtn.addEventListener('click', () => {
      this.setAutoDirector(!this.autoDirector);
    });
    this._directorBtn = directorBtn;

    const exitBtn = document.createElement('button');
    exitBtn.type = 'button';
    exitBtn.className = 'obs-btn is-danger';
    exitBtn.textContent = t('uiHud.observer.exit', undefined, 'EXIT');
    exitBtn.addEventListener('click', () => this.cb.onExit?.());
    this._exitBtn = exitBtn;

    right.append(povSelect, directorBtn, exitBtn);
    controlsRow.append(left, right);
    bottom.append(divBanner, timelineRow, controlsRow);
    this._bottomBarEl = bottom;

    const scoreboardToolbar = document.createElement('div');
    scoreboardToolbar.className = 'obs-scoreboard-toolbar';
    scoreboardToolbar.setAttribute(
      'aria-label',
      t('uiHud.observer.ariaScoreboardControls', undefined, 'Scoreboard Display Controls')
    );
    const scoreboardCount = document.createElement('span');
    scoreboardCount.className = 'obs-scoreboard-count';
    scoreboardCount.textContent = t('uiHud.observer.players', undefined, 'PLAYERS');
    const scoreboardToggle = document.createElement('button');
    scoreboardToggle.type = 'button';
    scoreboardToggle.className = 'obs-scoreboard-toggle';
    scoreboardToggle.textContent = t('uiHud.observer.hideStats', undefined, 'HIDE STATS');
    reserveButtonLabels(
      scoreboardToggle,
      scoreboardToggle.textContent,
      t('uiHud.observer.showStats', undefined, 'SHOW STATS')
    );
    scoreboardToggle.setAttribute('aria-pressed', 'false');
    scoreboardToggle.setAttribute(
      'aria-label',
      t('uiHud.observer.ariaScoreboardToggle', undefined, 'Collapse or expand player scoreboard stats')
    );
    scoreboardToggle.addEventListener('click', (ev: MouseEvent) => {
      releasePointerFocus(scoreboardToggle, ev);
      this.toggleScoreboardCompact();
    });
    scoreboardToolbar.append(scoreboardCount, scoreboardToggle);
    this._scoreboardToolbarEl = scoreboardToolbar;
    this._scoreboardCountEl = scoreboardCount;
    this._scoreboardToggleBtn = scoreboardToggle;

    this.root.append(scoreboard, dock, bottom, scoreboardToolbar);
  }

  private _buildReplayButtons(
    left: HTMLDivElement,
    livePill: HTMLSpanElement,
    clock: HTMLSpanElement,
    playBtn: HTMLButtonElement,
    speedGroup: HTMLDivElement
  ) {
    const skipGroup = document.createElement('div');
    skipGroup.className = 'obs-skip-group';
    skipGroup.setAttribute('role', 'group');
    skipGroup.setAttribute('aria-label', t('uiHud.observer.ariaJump', undefined, 'Replay Jump Controls'));
    const makeSkipBtn = (label: string, title: string, getTarget: () => number): HTMLButtonElement => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'obs-btn obs-skip-btn';
      b.textContent = label;
      b.title = title;
      b.addEventListener('click', (ev: MouseEvent) => {
        releasePointerFocus(b, ev);
        const total = Math.max(0, this._lastTotalTicks);
        const target = Math.max(0, Math.min(total, getTarget()));
        this.cb.onSeekTick?.(target);
      });
      return b;
    };
    const activeBaseTick = (): number =>
      this._lastSeekTargetTick >= 0 ? this._lastSeekTargetTick : this._lastCurrentTick;
    skipGroup.append(
      makeSkipBtn(
        t('uiHud.observer.skipBack1m', undefined, '-1M'),
        t('uiHud.observer.skipBack1mTitle', undefined, 'Skip back 1 minute (Shift+[)'),
        () => activeBaseTick() - 1200
      ),
      makeSkipBtn(
        t('uiHud.observer.skipFwd1m', undefined, '+1M'),
        t('uiHud.observer.skipFwd1mTitle', undefined, 'Skip forward 1 minute (Shift+])'),
        () => activeBaseTick() + 1200
      ),
      makeSkipBtn(
        t('uiHud.observer.last3m', undefined, 'LAST 3M'),
        t('uiHud.observer.last3mTitle', undefined, 'Jump to the last 3 minutes of the match'),
        () => Math.max(0, this._lastTotalTicks - 3600)
      )
    );
    this._skipGroupEl = skipGroup;

    left.append(livePill, clock, playBtn, skipGroup, speedGroup);

    const right = document.createElement('div');
    right.className = 'obs-controls-right';

    const povSelect = document.createElement('select');
    return { povSelect, right };
  }

  enter(mode: ObserverModeKind = 'replay', povMode = 'observer'): void {
    this.active = true;
    this.mode = mode;
    this.povMode = povMode;
    this.rateState = createObserverRateState();
    this.history = [];
    this.lastHistorySampleSec = -10;
    this._builtEventsRef = null;
    this._builtTotalTicks = -1;
    this._scoreboardStructKey = '';
    this._casterStructKey = '';
    this._lastPovKey = '';

    if (typeof document !== 'undefined') {
      document.body?.classList?.add('observer-mode');
    }
    if (this.root) this.root.hidden = false;
    if (this._divergenceEl) {
      this._divergenceEl.hidden = true;
      this._divergenceEl.textContent = '';
    }

    const isLive = mode === 'live';
    if (this._timelineRowEl) this._timelineRowEl.hidden = isLive;
    if (this._playBtn) this._playBtn.hidden = isLive;
    if (this._skipGroupEl) this._skipGroupEl.hidden = isLive;
    if (this._seekStatusEl) this._seekStatusEl.hidden = true;
    if (this._livePillEl) this._livePillEl.hidden = !isLive;
    for (const sb of this._speedBtns) {
      sb.hidden = isLive;
    }
    if (this._exitBtn) {
      setToggleLabel(
        this._exitBtn,
        isLive,
        t('uiHud.observer.menu', undefined, 'MENU'),
        t('uiHud.observer.exit', undefined, 'EXIT')
      );
    }
    this._startTopRightReserveWatch();
  }

  exit(): void {
    this.active = false;
    this.autoDirector = false;
    this._stopTopRightReserveWatch();
    if (typeof document !== 'undefined') {
      document.body?.classList?.remove('observer-mode');
    }
    if (this.root) this.root.hidden = true;
    this.hideBriefingCard();
  }

  /** Keeps `.obs-scoreboard-bar` clear of top-right chrome and caster dock across viewport sizes. */
  syncTopRightReserve(): void {
    if (!this._scoreboardEl || typeof document === 'undefined' || typeof window === 'undefined') return;
    if (window.innerWidth <= 960) {
      this._scoreboardEl.style.removeProperty('--obs-top-right-reserve');
      this._lastAvailScoreboardWidth = Math.max(0, window.innerWidth - 24);
      this._syncScoreboardColumns();
      return;
    }
    const strip = document.getElementById('tactical-strip');
    const rect = strip && typeof strip.getBoundingClientRect === 'function' ? strip.getBoundingClientRect() : null;
    if (rect && rect.width > 0 && rect.left > 0) {
      // Reserve right-side HUD (strip + caster dock column) so left-side columns never collide.
      const reserve = Math.max(380, Math.ceil(window.innerWidth - rect.left + 24));
      this._scoreboardEl.style.setProperty('--obs-top-right-reserve', `${reserve}px`);
      this._lastAvailScoreboardWidth = Math.max(240, window.innerWidth - reserve);
    } else if (window.innerWidth > 0) {
      this._lastAvailScoreboardWidth = Math.max(240, window.innerWidth - 392);
    }
    this._syncScoreboardColumns();
  }

  /** Picks 1 or 2 vertical columns on the left so 5P–6P cards stay compact and never overlap HUD chrome. */
  private _syncScoreboardColumns(): void {
    if (!this._scoreboardEl) return;
    const teamCount = Number(this._scoreboardEl.dataset.teamCount || 0);
    if (this.scoreboardCompact || teamCount < 5) {
      this._scoreboardEl.dataset.cols = '1';
      return;
    }
    const avail = this._lastAvailScoreboardWidth;
    const cols = avail <= 0 || avail >= 560 ? '2' : '1';
    if (this._scoreboardEl.dataset.cols !== cols) {
      this._scoreboardEl.dataset.cols = cols;
    }
  }

  toggleScoreboardCompact(force?: boolean): boolean {
    this.scoreboardCompact = force !== undefined ? Boolean(force) : !this.scoreboardCompact;
    this._scoreboardEl?.classList.toggle('is-compact', this.scoreboardCompact);
    if (this._scoreboardToggleBtn) {
      this._scoreboardToggleBtn.setAttribute('aria-pressed', String(this.scoreboardCompact));
      setText(
        this._scoreboardToggleBtn,
        this.scoreboardCompact
          ? t('uiHud.observer.showStats', undefined, 'SHOW STATS')
          : t('uiHud.observer.hideStats', undefined, 'HIDE STATS')
      );
    }
    this._syncScoreboardColumns();
    return this.scoreboardCompact;
  }

  private _startTopRightReserveWatch(): void {
    this._stopTopRightReserveWatch();
    if (typeof document === 'undefined' || typeof window === 'undefined') return;
    const sync = () => this.syncTopRightReserve();
    this._onWindowResize = sync;
    window.addEventListener('resize', sync);
    const strip = document.getElementById('tactical-strip');
    if (strip && typeof ResizeObserver !== 'undefined') {
      this._stripResizeObserver = new ResizeObserver(sync);
      this._stripResizeObserver.observe(strip);
    }
    sync();
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(sync);
    }
  }

  private _stopTopRightReserveWatch(): void {
    if (this._stripResizeObserver) {
      this._stripResizeObserver.disconnect();
      this._stripResizeObserver = null;
    }
    if (this._onWindowResize && typeof window !== 'undefined') {
      window.removeEventListener('resize', this._onWindowResize);
      this._onWindowResize = null;
    }
  }

  setCasterTab(tab: CasterTabId): void {
    this.activeTab = tab;
    if (!this.casterVisible) {
      this.casterVisible = true;
      this._casterDockEl?.classList.remove('is-collapsed');
    }
    for (const [id, btn] of this._casterTabs.entries()) {
      btn.setAttribute('aria-selected', String(id === tab));
    }
  }

  toggleCasterVisible(force?: boolean): boolean {
    this.casterVisible = force !== undefined ? Boolean(force) : !this.casterVisible;
    this._casterDockEl?.classList.toggle('is-collapsed', !this.casterVisible);
    if (this._casterToggleBtn) {
      this._casterToggleBtn.setAttribute('aria-pressed', String(!this.casterVisible));
    }
    return this.casterVisible;
  }

  setPovMode(pov: string): void {
    this.povMode = pov || 'observer';
    if (this._povSelect && this._povSelect.value !== this.povMode) {
      this._povSelect.value = this.povMode;
    }
    this._syncPovCards();
  }

  setAutoDirector(enabled: boolean): void {
    const next = Boolean(enabled);
    if (this.autoDirector === next) return;
    this.autoDirector = next;
    if (this._directorBtn) {
      this._directorBtn.classList.toggle('is-active', next);
      this._directorBtn.setAttribute('aria-pressed', String(next));
    }
    this.cb.onToggleDirector?.(next);
  }

  showDivergenceWarning(replaySimVersion: string, currentSimVersion: string, tick?: number): void {
    if (!this._divergenceEl) return;
    const hasTick = typeof tick === 'number' && Number.isFinite(tick);
    const time = hasTick ? formatMatchTime(tick / 20) : '';
    const versionDiff = Boolean(replaySimVersion && replaySimVersion !== currentSimVersion);
    // Only name the engine versions when they differ; equal versions are not the cause.
    if (versionDiff && hasTick) {
      this._divergenceEl.textContent = t(
        'uiHud.observer.divergenceVersionAt',
        { time, replayVersion: replaySimVersion, currentVersion: currentSimVersion },
        `CHECKPOINT MISMATCH at ${time} (replay engine v${replaySimVersion}, this build v${currentSimVersion}) — playback may differ from the recorded match.`
      );
    } else if (versionDiff) {
      this._divergenceEl.textContent = t(
        'uiHud.observer.divergenceVersion',
        { replayVersion: replaySimVersion, currentVersion: currentSimVersion },
        `CHECKPOINT MISMATCH (replay engine v${replaySimVersion}, this build v${currentSimVersion}) — playback may differ from the recorded match.`
      );
    } else if (hasTick) {
      this._divergenceEl.textContent = t(
        'uiHud.observer.divergenceAt',
        { time },
        `CHECKPOINT MISMATCH at ${time} — playback no longer matches the recorded match.`
      );
    } else {
      this._divergenceEl.textContent = t(
        'uiHud.observer.divergence',
        undefined,
        'CHECKPOINT MISMATCH — playback no longer matches the recorded match.'
      );
    }
    this._divergenceEl.hidden = false;
  }

  /** Shown from the start of playback when the replay was recorded under other simulation rules. */
  showVersionMismatch(replaySimVersion: string, currentSimVersion: string): void {
    if (!this._divergenceEl) return;
    this._divergenceEl.textContent = t(
      'uiHud.observer.versionMismatch',
      { replayVersion: replaySimVersion, currentVersion: currentSimVersion },
      `VERSION MISMATCH — recorded on engine v${replaySimVersion}, this build runs v${currentSimVersion}. Playback may differ from the recorded match.`
    );
    this._divergenceEl.hidden = false;
  }

  hideDivergenceWarning(): void {
    if (this._divergenceEl) this._divergenceEl.hidden = true;
  }

  private _initBriefingCard(
    kickerText: string,
    titleText: string
  ): { card: HTMLDivElement; kicker: HTMLDivElement; title: HTMLHeadingElement } | null {
    if (!this.briefingEl) return null;
    this.briefingEl.replaceChildren();
    const card = document.createElement('div');
    card.className = 'replay-briefing-card';
    const kicker = document.createElement('div');
    kicker.className = 'replay-briefing-kicker';
    kicker.textContent = kickerText;
    const title = document.createElement('h1');
    title.className = 'replay-briefing-title';
    title.textContent = titleText;
    return { card, kicker, title };
  }

  showBriefingCard(replay: ReplayData, opts: { onWatch: () => void; onLobby: () => void }): void {
    const header = this._initBriefingCard(
      t('uiHud.observer.briefingKicker', undefined, 'OBSERVER BROADCAST // .MALFREPLAY V2'),
      replay.header?.title || t('uiHud.observer.briefingDefaultTitle', undefined, 'MALFUTURE REPLAY')
    );
    if (!header || !this.briefingEl) return;
    const { card, kicker, title } = header;

    const durSec = Math.round(replay.summary?.durationSec ?? (replay.totalTicks || 0) / (replay.tickRate || 20));
    const meta = document.createElement('div');
    meta.className = 'replay-briefing-meta';
    const gm = replay.header?.matchConfig?.gameMode;
    const modeTag =
      gm &&
      (gm === 'siege_protocol' ||
        gm === 'monolith_siege' ||
        gm === 'superweapon_race' ||
        gm === 'nomadic_mcv' ||
        gm === 'tactical_gauntlet')
        ? `${getLocalizedModeName(gm).toUpperCase()} · `
        : '';
    const mapLabel = replay.header?.mapId ? getLocalizedMapName(String(replay.header.mapId)).toUpperCase() : '';
    meta.textContent = t(
      'uiHud.observer.briefingMeta',
      {
        modeTag,
        map: mapLabel,
        duration: formatMatchTime(durSec),
        players: replay.header?.teams?.length || 2,
      },
      `${modeTag}MAP: ${mapLabel} · DURATION: ${formatMatchTime(durSec)} · ${replay.header?.teams?.length || 2} PLAYERS`
    );

    const grid = document.createElement('div');
    grid.className = 'replay-briefing-teams';
    for (let i = 0; i < (replay.header?.teams || []).length; i++) {
      const tm = replay.header.teams[i];
      const row = document.createElement('div');
      row.className = 'replay-briefing-team';
      row.style.setProperty('--team-col', getTeamColor(tm.colorIndex ?? i).primaryHex);
      const nameSpan = document.createElement('strong');
      nameSpan.textContent = tm.name || t('uiHud.observer.commanderDefault', { n: i + 1 }, `Commander ${i + 1}`);
      const facSpan = document.createElement('span');
      const facShort = getLocalizedFactionShort(String(tm.faction));
      facSpan.textContent = `T${tm.allianceTeam ?? i + 1} · ${facShort}`;
      row.append(nameSpan, facSpan);
      grid.appendChild(row);
    }

    const actions = document.createElement('div');
    actions.className = 'replay-briefing-actions';
    const lobbyBtn = document.createElement('button');
    lobbyBtn.type = 'button';
    lobbyBtn.className = 'comic-btn dialog-btn secondary';
    lobbyBtn.textContent = t('uiHud.observer.skirmishLobby', undefined, 'SKIRMISH LOBBY');
    lobbyBtn.addEventListener('click', () => {
      this.hideBriefingCard();
      opts.onLobby();
    });
    const watchBtn = document.createElement('button');
    watchBtn.type = 'button';
    watchBtn.id = 'btn-briefing-watch-replay';
    watchBtn.className = 'comic-btn dialog-btn primary';
    watchBtn.textContent = t('uiHud.observer.watchReplay', undefined, 'WATCH REPLAY');
    watchBtn.addEventListener('click', () => {
      this.hideBriefingCard();
      opts.onWatch();
    });
    actions.append(lobbyBtn, watchBtn);

    card.append(kicker, title, meta, grid, actions);
    this.briefingEl.appendChild(card);
    this.briefingEl.hidden = false;
  }

  showBriefingError(message: string, onLobby: () => void): void {
    const header = this._initBriefingCard(
      t('uiHud.observer.briefingErrorKicker', undefined, 'REPLAY LOAD ERROR'),
      t('uiHud.observer.briefingErrorTitle', undefined, 'Unable to Load Replay')
    );
    if (!header || !this.briefingEl) return;
    const { card, kicker, title } = header;

    const body = document.createElement('div');
    body.className = 'replay-briefing-meta';
    body.textContent = message;

    const actions = document.createElement('div');
    actions.className = 'replay-briefing-actions';
    const lobbyBtn = document.createElement('button');
    lobbyBtn.type = 'button';
    lobbyBtn.className = 'comic-btn dialog-btn primary';
    lobbyBtn.textContent = t('uiHud.observer.returnToLobby', undefined, 'RETURN TO LOBBY');
    lobbyBtn.addEventListener('click', () => {
      this.hideBriefingCard();
      onLobby();
    });
    actions.appendChild(lobbyBtn);

    card.append(kicker, title, body, actions);
    this.briefingEl.appendChild(card);
    this.briefingEl.hidden = false;
  }

  hideBriefingCard(): void {
    if (this.briefingEl) {
      this.briefingEl.hidden = true;
      this.briefingEl.replaceChildren();
    }
  }

  update(
    sim: (SimulationLike & AnyRecord) | null | undefined,
    playbackState?: {
      playing: boolean;
      paused: boolean;
      ended: boolean;
      seeking?: boolean;
      seekTargetTick?: number;
      speed: number;
      currentTick: number;
      totalTicks: number;
      elapsedSec: number;
      totalSec: number;
      diverged?: boolean;
    } | null,
    replayEvents: ReplayTimelineEvent[] = []
  ): void {
    if (!this.active || !sim || !this.root) return;

    const snapshots = computeObserverSnapshot(sim, this.rateState);
    this._latestSnaps.clear();
    for (const snap of snapshots) this._latestSnaps.set(snap.id, snap);
    this._recordHistoryPoint(Number(sim.time ?? 0), snapshots);
    this._syncPovOptions(snapshots);
    this._renderScoreboard(snapshots);
    this._renderCasterPanel(snapshots);
    this._renderPlaybackControls(sim, playbackState || null, replayEvents);
  }

  private _recordHistoryPoint(timeSec: number, snapshots: ObserverTeamSnapshot[]): void {
    if (timeSec < this.lastHistorySampleSec - 0.5) {
      // Seeking backwards truncates future points
      this.history = this.history.filter((p) => p.timeSec <= timeSec + 0.1);
      this.lastHistorySampleSec = timeSec;
    }
    if (this.history.length > 0 && timeSec - this.lastHistorySampleSec < 2.0) return;
    this.lastHistorySampleSec = timeSec;
    this.history.push({
      timeSec,
      teams: snapshots.map((s) => ({
        id: s.id,
        colorHex: s.colorHex,
        name: s.name,
        armyValue: s.armyValue,
        economy: s.vtxPerMin + s.alloyPerMin * 2,
        score: s.score,
      })),
    });
    if (this.history.length > 240) {
      this.history.shift();
    }
  }

  private _syncPovOptions(snapshots: ObserverTeamSnapshot[]): void {
    if (!this._povSelect) return;
    const key = snapshots.map((s) => `${s.id}:${s.name}:${s.factionShort}`).join('|');
    if (key === this._lastPovKey) return;
    this._lastPovKey = key;

    this._povSelect.replaceChildren();
    const obsOpt = document.createElement('option');
    obsOpt.value = 'observer';
    obsOpt.textContent = t('uiHud.observer.allMapPov', undefined, 'ALL MAP (OBSERVER)');
    this._povSelect.appendChild(obsOpt);

    for (const s of snapshots) {
      const opt = document.createElement('option');
      opt.value = String(s.id);
      opt.textContent = t(
        'uiHud.observer.teamFowPov',
        { name: s.name, faction: s.factionShort },
        `${s.name} · ${s.factionShort} (FoW)`
      );
      this._povSelect.appendChild(opt);
    }
    this._povSelect.value = this.povMode;
  }

  /** Team identity the scoreboard and caster tables are built from; values alone never rebuild them. */
  private _teamStructureKey(snapshots: ObserverTeamSnapshot[]): string {
    return snapshots.map((s) => `${s.id}:${s.name}:${s.factionShort}:${s.allianceTeam}:${s.colorHex}`).join('|');
  }

  private _focusTeam(teamId: number): void {
    const s = this._latestSnaps.get(teamId);
    if (s && s.hqX != null && s.hqZ != null) {
      this.cb.onFocusTeam?.(s.id, s.hqX, s.hqZ);
    }
  }

  private _togglePovFor(teamId: number): void {
    const id = String(teamId);
    const nextPov = this.povMode === id ? 'observer' : id;
    this.setPovMode(nextPov);
    this.cb.onSelectPov?.(nextPov);
  }

  private _buildTeamCard(s: ObserverTeamSnapshot): ObserverCardView {
    const teamId = s.id;
    const card = document.createElement('div');
    card.className = 'obs-team-card';
    // A real control: keyboard reachable, and matched by the fullscreen locked-click forwarding.
    card.setAttribute('role', 'button');
    card.setAttribute('tabindex', '0');
    card.setAttribute(
      'aria-label',
      t('uiHud.observer.jumpToBaseAria', { name: s.name }, `Jump camera to ${s.name}'s base`)
    );
    card.title = t('uiHud.observer.jumpToHqTitle', { name: s.name }, `Jump camera to ${s.name}'s HQ`);
    card.style.setProperty('--team-col', s.colorHex);
    card.addEventListener('click', (ev: MouseEvent) => {
      releasePointerFocus(card, ev);
      this._focusTeam(teamId);
    });
    card.addEventListener('keydown', (ev: KeyboardEvent) => {
      if (ev.target !== card) return;
      if (ev.key !== 'Enter' && ev.key !== ' ' && ev.code !== 'Space') return;
      ev.preventDefault();
      // Space must not reach the global pause hotkey.
      ev.stopPropagation();
      this._focusTeam(teamId);
    });

    const head = document.createElement('div');
    head.className = 'obs-team-head';

    const ident = document.createElement('div');
    ident.className = 'obs-team-ident';
    const dot = document.createElement('span');
    dot.className = 'obs-team-dot';
    const nameEl = document.createElement('span');
    nameEl.className = 'obs-team-name';
    nameEl.textContent = s.name;
    nameEl.title = s.name;
    ident.append(dot, nameEl);

    const tags = document.createElement('div');
    tags.className = 'obs-team-tags';
    const koBadge = document.createElement('span');
    koBadge.className = 'obs-badge is-dead';
    koBadge.textContent = t('uiHud.observer.ko', undefined, 'KO');
    koBadge.hidden = true;

    const eyeBtn = document.createElement('button');
    eyeBtn.type = 'button';
    eyeBtn.className = 'obs-pov-eye';
    reserveButtonLabels(eyeBtn, t('uiHud.observer.fow', undefined, 'FoW'), t('uiHud.observer.eye', undefined, 'EYE'));
    eyeBtn.addEventListener('click', (ev: MouseEvent) => {
      ev.stopPropagation();
      releasePointerFocus(eyeBtn, ev);
      this._togglePovFor(teamId);
    });
    tags.append(koBadge, eyeBtn);
    head.append(ident, tags);

    const meta = document.createElement('div');
    meta.className = 'obs-team-meta';
    const facBadge = document.createElement('span');
    facBadge.className = 'obs-badge';
    facBadge.textContent = s.diploTag
      ? `T${s.allianceTeam} · ${s.factionShort} · ${s.diploTag}`
      : `T${s.allianceTeam} · ${s.factionShort}`;
    meta.appendChild(facBadge);

    const metrics = document.createElement('div');
    metrics.className = 'obs-team-metrics';
    const addMetric = (lbl: string, withRate = false): { val: HTMLElement; rate: HTMLElement | null } => {
      const m = document.createElement('div');
      m.className = withRate ? 'obs-metric has-rate' : 'obs-metric';
      const l = document.createElement('span');
      l.className = 'obs-metric-lbl';
      l.textContent = lbl;
      const v = document.createElement('span');
      v.className = 'obs-metric-val';
      m.append(l, v);
      let r: HTMLElement | null = null;
      if (withRate) {
        r = document.createElement('span');
        r.className = 'obs-metric-rate';
        m.appendChild(r);
      }
      metrics.appendChild(m);
      return { val: v, rate: r };
    };
    const vtx = addMetric(t('uiHud.observer.metric.vtx', undefined, 'VTX'), true);
    const aly = addMetric(t('uiHud.observer.metric.aly', undefined, 'ALY'), true);
    const pop = addMetric(t('uiHud.observer.metric.pop', undefined, 'POP'), true);
    pop.val.classList.add('obs-pop-value');
    const pwr = addMetric(t('uiHud.observer.metric.pwr', undefined, 'PWR'));
    const yrd = addMetric(t('uiHud.observer.metric.yrd', undefined, 'YRD'));
    const arm = addMetric(t('uiHud.observer.metric.arm', undefined, 'ARM'));

    card.append(head, meta, metrics);
    return {
      card,
      koBadge,
      facBadge,
      eyeBtn,
      vtxVal: vtx.val,
      vtxRate: vtx.rate!,
      alyVal: aly.val,
      alyRate: aly.rate!,
      popVal: pop.val,
      popQueued: pop.rate!,
      pwrVal: pwr.val,
      yrdVal: yrd.val,
      armVal: arm.val,
    };
  }

  private _updateTeamCard(view: ObserverCardView, s: ObserverTeamSnapshot): void {
    const isPov = this.povMode === String(s.id);
    view.card.classList.toggle('is-defeated', s.defeated);
    view.card.classList.toggle('is-pov', isPov);
    view.koBadge.hidden = !s.defeated;
    setText(
      view.facBadge,
      s.diploTag ? `T${s.allianceTeam} · ${s.factionShort} · ${s.diploTag}` : `T${s.allianceTeam} · ${s.factionShort}`
    );
    setText(view.eyeBtn, isPov ? t('uiHud.observer.fow', undefined, 'FoW') : t('uiHud.observer.eye', undefined, 'EYE'));
    view.eyeBtn.setAttribute('aria-pressed', String(isPov));
    const eyeTitle = isPov
      ? t('uiHud.observer.returnAllMapTitle', undefined, 'Return to ALL MAP view')
      : t('uiHud.observer.switchFowPovTitle', { name: s.name }, `Switch Fog of War POV to ${s.name}`);
    if (view.eyeBtn.title !== eyeTitle) view.eyeBtn.title = eyeTitle;

    setText(view.vtxVal, `$${formatStat(s.credits)}`);
    setText(view.vtxRate, s.vtxPerMin > 0 ? `+${formatStat(s.vtxPerMin)}/m` : '');
    setText(view.alyVal, formatStat(s.alloy));
    setText(view.alyRate, s.alloyPerMin > 0 ? `+${formatStat(s.alloyPerMin)}/m` : '');
    setText(view.popVal, `${formatNumber(s.popUsed)}/${s.popCap}`);
    setText(view.popQueued, s.popQueued > 0 ? `◷ +${formatNumber(s.popQueued)}` : '');
    const net = s.powerProduced - s.powerConsumed;
    setText(view.pwrVal, `${net >= 0 ? '+' : ''}${net}`);
    view.pwrVal.classList.toggle('is-low-power', s.lowPower);
    setText(view.yrdVal, `T${s.yardTier}·H${s.harvesters}`);
    setText(view.armVal, `${formatStat(s.armyValue)}·K${s.kills}`);
  }

  private _renderScoreboard(snapshots: ObserverTeamSnapshot[]): void {
    if (!this._scoreboardEl) return;
    const teamCountStr = String(snapshots.length);
    if (this._scoreboardCountEl) {
      setText(
        this._scoreboardCountEl,
        t('uiHud.observer.playersCount', { count: snapshots.length }, `PLAYERS · ${snapshots.length}`)
      );
    }
    if (this._scoreboardToolbarEl) {
      this._scoreboardToolbarEl.hidden = snapshots.length === 0;
    }
    if (this._scoreboardEl.dataset.teamCount !== teamCountStr) {
      this._scoreboardEl.dataset.teamCount = teamCountStr;
      this._syncScoreboardColumns();
    }
    const structKey = this._teamStructureKey(snapshots);
    if (structKey !== this._scoreboardStructKey) {
      this._scoreboardStructKey = structKey;
      this._cardViews.clear();
      this._scoreboardEl.replaceChildren();
      for (const s of snapshots) {
        const view = this._buildTeamCard(s);
        this._cardViews.set(s.id, view);
        this._scoreboardEl.appendChild(view.card);
      }
    }
    for (const s of snapshots) {
      const view = this._cardViews.get(s.id);
      if (view) this._updateTeamCard(view, s);
    }
  }

  private _syncPovCards(): void {
    for (const [id, view] of this._cardViews) {
      const s = this._latestSnaps.get(id);
      if (s) this._updateTeamCard(view, s);
    }
  }

  private _buildTeamCell(s: ObserverTeamSnapshot): HTMLTableCellElement {
    const td = document.createElement('td');
    const teamDiv = document.createElement('div');
    teamDiv.className = 'obs-table-team';
    const dot = document.createElement('span');
    dot.className = 'obs-team-dot';
    dot.style.background = s.colorHex;
    const lbl = document.createElement('span');
    lbl.textContent = s.name;
    teamDiv.append(dot, lbl);
    td.appendChild(teamDiv);
    return td;
  }

  private _buildTable(snapshots: ObserverTeamSnapshot[], headers: string[]): Map<number, HTMLElement[]> {
    const table = document.createElement('table');
    table.className = 'obs-table';
    const thead = document.createElement('thead');
    const headRow = document.createElement('tr');
    for (const h of headers) {
      const th = document.createElement('th');
      th.textContent = h;
      headRow.appendChild(th);
    }
    thead.appendChild(headRow);
    const tbody = document.createElement('tbody');
    const cells = new Map<number, HTMLElement[]>();
    for (const s of snapshots) {
      const tr = document.createElement('tr');
      const row: HTMLElement[] = [];
      tr.appendChild(this._buildTeamCell(s));
      for (let i = 1; i < headers.length; i++) {
        const td = document.createElement('td');
        row.push(td);
        tr.appendChild(td);
      }
      cells.set(s.id, row);
      tbody.appendChild(tr);
    }
    table.append(thead, tbody);
    this._casterBodyEl!.appendChild(table);
    return cells;
  }

  /** Builds the active tab's body once per tab and team list; later updates only change text. */
  private _buildCasterBody(snapshots: ObserverTeamSnapshot[]): void {
    const body = this._casterBodyEl!;
    body.replaceChildren();
    this._casterCells.clear();
    this._prodViews.clear();
    this._graphBtns.clear();
    this._graphDrawKey = '';

    if (this.activeTab === 'economy') {
      this._casterCells = this._buildTable(snapshots, [
        t('uiHud.observer.col.player', undefined, 'PLAYER'),
        t('uiHud.observer.col.vitrix', undefined, 'VITRIX'),
        t('uiHud.observer.col.alloy', undefined, 'ALLOY'),
        t('uiHud.observer.col.harv', undefined, 'HARV'),
        t('uiHud.observer.col.rel', undefined, 'REL'),
      ]);
      return;
    }
    if (this.activeTab === 'army') {
      this._casterCells = this._buildTable(snapshots, [
        t('uiHud.observer.col.player', undefined, 'PLAYER'),
        t('uiHud.observer.col.army', undefined, 'ARMY'),
        t('uiHud.observer.col.val', undefined, 'VAL'),
        t('uiHud.observer.col.kills', undefined, 'KILLS'),
        t('uiHud.observer.col.lost', undefined, 'LOST'),
      ]);
      return;
    }
    if (this.activeTab === 'production') {
      for (const s of snapshots) {
        const row = document.createElement('div');
        row.className = 'obs-prod-row';
        row.style.setProperty('--team-col', s.colorHex);
        const head = document.createElement('div');
        head.className = 'obs-prod-team-head';
        const nameEl = document.createElement('span');
        const popEl = document.createElement('span');
        head.append(nameEl, popEl);
        const chips = document.createElement('div');
        chips.className = 'obs-prod-chips';
        row.append(head, chips);
        body.appendChild(row);
        this._prodViews.set(s.id, { nameEl, popEl, chips, chipKey: null });
      }
      return;
    }

    // Tab 4: Graphs (<canvas> sparklines)
    const wrap = document.createElement('div');
    wrap.className = 'obs-graph-wrap';
    const metricBar = document.createElement('div');
    metricBar.className = 'obs-graph-tabs';
    for (const m of [
      { id: 'armyValue' as GraphMetricId, label: t('uiHud.observer.graph.armyVal', undefined, 'ARMY VAL') },
      { id: 'economy' as GraphMetricId, label: t('uiHud.observer.graph.income', undefined, 'INCOME') },
      { id: 'score' as GraphMetricId, label: t('uiHud.observer.graph.score', undefined, 'SCORE') },
    ]) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'obs-graph-btn';
      btn.textContent = m.label;
      btn.addEventListener('click', () => this.setGraphMetric(m.id));
      metricBar.appendChild(btn);
      this._graphBtns.set(m.id, btn);
    }
    if (!this._graphCanvas) {
      this._graphCanvas = document.createElement('canvas');
      this._graphCanvas.className = 'obs-graph-canvas';
      this._graphCanvas.width = 320;
      this._graphCanvas.height = 150;
    }
    wrap.append(metricBar, this._graphCanvas);
    body.appendChild(wrap);
  }

  setGraphMetric(metric: GraphMetricId): void {
    this.graphMetric = metric;
    for (const [id, btn] of this._graphBtns) {
      btn.classList.toggle('is-active', id === metric);
      btn.setAttribute('aria-pressed', String(id === metric));
    }
    this._graphDrawKey = '';
  }

  private _renderCasterPanel(snapshots: ObserverTeamSnapshot[]): void {
    if (!this._casterBodyEl || !this.casterVisible) return;

    const structKey = `${this.activeTab}|${this._teamStructureKey(snapshots)}`;
    if (structKey !== this._casterStructKey) {
      this._casterStructKey = structKey;
      this._buildCasterBody(snapshots);
      if (this.activeTab === 'graphs') this.setGraphMetric(this.graphMetric);
    }

    if (this.activeTab === 'economy') {
      for (const s of snapshots) {
        const c = this._casterCells.get(s.id);
        if (!c) continue;
        setText(c[0], `$${formatStat(s.credits)}${s.vtxPerMin > 0 ? ` (+${formatStat(s.vtxPerMin)})` : ''}`);
        setText(c[1], `${formatStat(s.alloy)}${s.alloyPerMin > 0 ? ` (+${formatStat(s.alloyPerMin)})` : ''}`);
        setText(c[2], String(s.harvesters + s.salvagers));
        setText(c[3], String(s.salvageRelays));
      }
      return;
    }
    if (this.activeTab === 'army') {
      for (const s of snapshots) {
        const c = this._casterCells.get(s.id);
        if (!c) continue;
        setText(c[0], String(s.combatUnitCount));
        setText(c[1], formatStat(s.armyValue));
        setText(c[2], String(s.kills));
        setText(c[3], String(s.losses));
      }
      return;
    }
    if (this.activeTab === 'production') {
      for (const s of snapshots) {
        const v = this._prodViews.get(s.id);
        if (!v) continue;
        setText(v.nameEl, `${s.name} · T${s.yardTier}`);
        const popLbl = t('uiHud.observer.metric.pop', undefined, 'POP');
        setText(
          v.popEl,
          `${formatNumber(s.popUsed)}/${s.popCap} ${popLbl}${s.popQueued > 0 ? ` (+${formatNumber(s.popQueued)})` : ''}`
        );
        // Chips are display only, so replacing them when the queue changes cannot swallow a click.
        const chipKey = s.queues.map((q) => `${q.category}:${q.label}:${q.pct}`).join(',');
        if (chipKey === v.chipKey) continue;
        v.chipKey = chipKey;
        v.chips.replaceChildren();
        if (s.queues.length === 0) {
          const idle = document.createElement('span');
          idle.className = 'obs-prod-chip is-idle';
          idle.textContent = t('uiHud.observer.queuesIdle', undefined, 'QUEUES IDLE');
          v.chips.appendChild(idle);
        } else {
          for (const q of s.queues) {
            const chip = document.createElement('span');
            chip.className = `obs-prod-chip is-${q.category}`;
            chip.textContent = q.category === 'placing' ? q.label : `${q.label} ${q.pct}%`;
            v.chips.appendChild(chip);
          }
        }
      }
      return;
    }

    const last = this.history[this.history.length - 1];
    const drawKey = `${this.graphMetric}:${this.history.length}:${last?.timeSec ?? -1}`;
    if (drawKey === this._graphDrawKey) return;
    this._graphDrawKey = drawKey;
    this._drawSparklineGraph(snapshots);
  }

  private _drawSparklineGraph(snapshots: ObserverTeamSnapshot[]): void {
    const canvas = this._graphCanvas;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const W = canvas.width;
    const H = canvas.height;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#070b12';
    ctx.fillRect(0, 0, W, H);

    // Subtle horizontal grid
    ctx.strokeStyle = 'rgba(124, 178, 218, 0.14)';
    ctx.lineWidth = 1;
    for (let g = 1; g < 4; g++) {
      const y = Math.round((g / 4) * (H - 18)) + 8;
      ctx.beginPath();
      ctx.moveTo(8, y);
      ctx.lineTo(W - 8, y);
      ctx.stroke();
    }

    const pts = this.history;
    if (pts.length < 2) {
      ctx.fillStyle = '#899bb0';
      ctx.font = '10px monospace';
      ctx.fillText(
        t('uiHud.observer.samplingTimeline', undefined, 'SAMPLING MATCH TIMELINE...'),
        14,
        Math.round(H * 0.5)
      );
      return;
    }

    let maxVal = 100;
    for (const pt of pts) {
      for (const tm of pt.teams) {
        const v = tm[this.graphMetric] || 0;
        if (v > maxVal) maxVal = v;
      }
    }

    const tMin = pts[0].timeSec;
    const tSpan = Math.max(1, pts[pts.length - 1].timeSec - tMin);
    const padX = 8;
    const padY = 10;
    const plotW = W - padX * 2;
    const plotH = H - padY * 2;

    for (let ti = 0; ti < snapshots.length; ti++) {
      const col = snapshots[ti].colorHex;
      ctx.strokeStyle = col;
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let pi = 0; pi < pts.length; pi++) {
        const pt = pts[pi];
        const entry = pt.teams[ti];
        const val = entry ? entry[this.graphMetric] : 0;
        const x = padX + ((pt.timeSec - tMin) / tSpan) * plotW;
        const y = padY + plotH - (val / maxVal) * plotH;
        if (pi === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  }

  private _renderPlaybackControls(
    sim: AnyRecord,
    pb: {
      playing: boolean;
      paused: boolean;
      ended: boolean;
      seeking?: boolean;
      seekTargetTick?: number;
      speed: number;
      currentTick: number;
      totalTicks: number;
      elapsedSec: number;
      totalSec: number;
    } | null,
    events: ReplayTimelineEvent[]
  ): void {
    if (!this._bottomBarEl) return;

    if (this.mode === 'live') {
      if (this._clockEl) {
        this._clockEl.textContent = formatMatchTime(Number(sim.time ?? 0));
      }
      return;
    }

    if (!pb) return;
    this._lastCurrentTick = Math.max(0, pb.currentTick || 0);
    this._lastTotalTicks = Math.max(0, pb.totalTicks || 0);
    const isSeeking = Boolean(pb.seeking && typeof pb.seekTargetTick === 'number' && pb.seekTargetTick >= 0);
    this._lastSeekTargetTick = isSeeking ? pb.seekTargetTick! : -1;
    if (this._clockEl) {
      this._clockEl.textContent = `${formatMatchTime(pb.elapsedSec)} / ${formatMatchTime(pb.totalSec)}`;
    }
    if (this._seekStatusEl && this._seekStatusLabelEl) {
      this._seekStatusEl.hidden = !isSeeking;
      if (isSeeking) {
        const target = pb.seekTargetTick!;
        const pct = target > 0 ? Math.min(100, Math.round((this._lastCurrentTick / target) * 100)) : 100;
        setText(
          this._seekStatusLabelEl,
          t(
            'uiHud.observer.seeking',
            { current: formatMatchTime(pb.elapsedSec), target: formatMatchTime(target / 20), pct },
            `SEEKING ${formatMatchTime(pb.elapsedSec)} → ${formatMatchTime(target / 20)} · ${pct}%`
          )
        );
      }
    }
    if (this._playBtn) {
      this._playBtn.textContent = pb.ended
        ? t('uiHud.observer.restart', undefined, 'RESTART')
        : pb.playing && !pb.paused
          ? t('uiHud.observer.pause', undefined, 'PAUSE')
          : t('uiHud.observer.play', undefined, 'PLAY');
    }
    for (const sb of this._speedBtns) {
      const activeSpd = Number(sb.dataset.speed) === pb.speed;
      sb.classList.toggle('is-active', activeSpd);
      sb.setAttribute('aria-pressed', String(activeSpd));
    }
    if (this._sliderEl) {
      const maxTick = Math.max(1, pb.totalTicks || 1);
      if (Number(this._sliderEl.max) !== maxTick) {
        this._sliderEl.max = String(maxTick);
      }
      if (!this._scrubbing) {
        const displayTick = isSeeking ? pb.seekTargetTick! : pb.currentTick || 0;
        this._sliderEl.value = String(Math.min(maxTick, Math.max(0, displayTick)));
      }
    }

    if (this._markersEl && (this._builtEventsRef !== events || this._builtTotalTicks !== (pb.totalTicks || 0))) {
      this._builtEventsRef = events;
      this._builtTotalTicks = pb.totalTicks || 0;
      this._markersEl.replaceChildren();
      const total = Math.max(1, pb.totalTicks || 1);
      for (const ev of events || []) {
        const pct = Math.max(0, Math.min(100, (ev.tick / total) * 100));
        const dot = document.createElement('span');
        dot.className = `obs-event-marker is-${ev.type || 'battle'}`;
        dot.style.left = `${pct.toFixed(2)}%`;
        dot.title = `${formatMatchTime(ev.tick / 20)} · ${ev.label}`;
        // A control, so fullscreen locked clicks are forwarded to it and the keyboard can reach it.
        dot.setAttribute('role', 'button');
        dot.setAttribute('tabindex', '0');
        dot.setAttribute(
          'aria-label',
          t(
            'uiHud.observer.seekMarkerAria',
            { time: formatMatchTime(ev.tick / 20), label: ev.label },
            `Seek to ${formatMatchTime(ev.tick / 20)}: ${ev.label}`
          )
        );
        dot.addEventListener('click', (e: MouseEvent) => {
          e.stopPropagation();
          releasePointerFocus(dot, e);
          this.cb.onSeekTick?.(ev.tick);
        });
        dot.addEventListener('keydown', (e: KeyboardEvent) => {
          if (e.key !== 'Enter' && e.key !== ' ' && e.code !== 'Space') return;
          e.preventDefault();
          e.stopPropagation();
          this.cb.onSeekTick?.(ev.tick);
        });
        this._markersEl.appendChild(dot);
      }
    }
  }
}
