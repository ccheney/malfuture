/**
 * AoE4-Style Broadcast Observer / Caster HUD & Auto-Director Controller.
 * Direct DOM implementation with zero runtime dependencies.
 */

import { getTeamColor, PALETTE } from '../assets/palette.js';
import { BUILDINGS, FACTIONS, RESEARCH, UNITS } from '../game/config.js';
import type { ReplayData, ReplayTimelineEvent } from '../game/replayManager.js';
import type { FactionId, SimulationLike } from '../game/types.js';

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
  onSelectPov?: (pov: string) => void;
  onFocusTeam?: (teamId: number, wx: number, wz: number) => void;
  onToggleDirector?: (enabled: boolean) => void;
  onExit?: () => void;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyRecord = Record<string, any>;

const OBSERVER_SPEEDS = [0.5, 1, 2, 4, 8] as const;

export function formatMatchTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec || 0));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

export function resolveObserverTeamColor(sim: AnyRecord | null | undefined, teamId: number): string {
  const teams = Array.isArray(sim?.teams) ? sim.teams : [];
  const t = teams[teamId] || null;
  const faction = t?.faction || (teamId === 1 ? 'glassbone' : 'ironbloom');
  const isTwoDistinct =
    teams.length <= 2 &&
    (teams.length < 2 || (teams[0]?.faction || 'ironbloom') !== (teams[1]?.faction || 'glassbone'));
  if (isTwoDistinct && teamId <= 1) {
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

  let sampleRates = false;
  let dtMin = 0;
  if (rateState) {
    if (rateState.prevTime < 0) {
      rateState.prevTime = simTime;
      for (let t = 0; t < teams.length; t++) {
        const st = statsArr[t] || {};
        rateState.prevEarned.set(t, Number(st.earned ?? 0));
        rateState.prevAlloyEarned.set(t, Number(st.alloyEarned ?? 0));
      }
    } else if (simTime < rateState.prevTime - 0.5) {
      // Rewound via seek: reset rate baseline cleanly
      rateState.prevTime = simTime;
      rateState.vtxRate.clear();
      rateState.alloyRate.clear();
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

  const perTeam: ObserverTeamSnapshot[] = teams.map((t, idx) => {
    const faction = String(t?.faction || 'ironbloom');
    const facDef = FACTIONS[faction as FactionId];
    const factionShort = facDef?.shortName || faction.slice(0, 4).toUpperCase();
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
    const qObj = (t?.queues || {}) as Record<string, AnyRecord[] | undefined>;
    for (const cat of ['building', 'droid', 'vehicle', 'research']) {
      const arr = Array.isArray(qObj[cat]) ? qObj[cat]! : [];
      for (let qi = 0; qi < arr.length && qi < 3; qi++) {
        const q = arr[qi];
        if (!q || !q.type) continue;
        const def =
          cat === 'building'
            ? (BUILDINGS as Record<string, { short?: string; name?: string } | undefined>)[q.type]
            : cat === 'research'
              ? (RESEARCH as Record<string, { short?: string; name?: string } | undefined>)[q.type]
              : (UNITS as Record<string, { short?: string; name?: string } | undefined>)[q.type];
        const label = String(def?.short || def?.name || q.type).toUpperCase();
        const pct = Math.min(100, Math.max(0, Math.round(((q.progress || 0) / Math.max(0.1, q.buildTime || 1)) * 100)));
        queues.push({ category: cat, id: String(q.type), label, pct });
      }
    }

    const popCap = typeof sim.getPopCap === 'function' ? sim.getPopCap(idx) : 32;
    const popUsed = typeof sim.getPopUsed === 'function' ? sim.getPopUsed(idx) : 0;

    return {
      id: t?.id ?? idx,
      name: String(t?.name || (t?.isHuman ? `Commander ${idx + 1}` : `AI Commander ${idx + 1}`)).slice(0, 28),
      faction,
      factionShort,
      colorHex: resolveObserverTeamColor(sim, idx),
      allianceTeam: t?.allianceTeam ?? idx + 1,
      defeated: Boolean(t?.defeated),
      credits: Math.round(Number(t?.credits ?? 0)),
      alloy: Math.round(Number(t?.alloy ?? 0)),
      vtxPerMin: rateState?.vtxRate.get(idx) ?? 0,
      alloyPerMin: rateState?.alloyRate.get(idx) ?? Math.round(Number(t?.alloyIncome ?? 0) * 60),
      popUsed: Math.round(popUsed),
      popCap: Math.round(popCap),
      powerProduced: Math.round(Number(t?.powerProduced ?? 0)),
      powerConsumed: Math.round(Number(t?.powerConsumed ?? 0)),
      lowPower: Boolean(t?.lowPower),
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
    };
  });

  if (sampleRates && rateState) {
    rateState.prevTime = simTime;
  }

  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b || b.dead || (b.hp ?? 0) <= 0) continue;
    const snap = perTeam[b.team];
    if (!snap) continue;
    snap.buildingCount++;
    if (b.type === 'yard') {
      snap.yardTier = Math.max(snap.yardTier, Number(b.yardTier ?? 1));
      snap.hqX = b.x ?? (b.tx + (b.w || 4) * 0.5) * 4;
      snap.hqZ = b.z ?? (b.tz + (b.h || 4) * 0.5) * 4;
    } else if (snap.hqX == null) {
      snap.hqX = b.x ?? null;
      snap.hqZ = b.z ?? null;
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
    const unitVal = Math.round((uDef?.cost || 100) + (uDef?.alloyCost || 0) * 2.5);
    snap.armyValue += unitVal;
    if (u.type === 'harvester') {
      snap.harvesters++;
    } else if (u.type === 'salvager') {
      snap.salvagers++;
    } else if (uDef?.weapon) {
      snap.combatUnitCount++;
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
  autoDirector = false;
  povMode = 'observer';

  rateState: ObserverRateState = createObserverRateState();
  history: ObserverHistoryPoint[] = [];
  lastHistorySampleSec = -10;
  directorState: AutoDirectorState = { targetX: 0, targetZ: 0, lastSwitchAt: -10, lastScore: 0 };

  private _scoreboardEl: HTMLElement | null = null;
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
  private _speedBtns: HTMLButtonElement[] = [];
  private _povSelect: HTMLSelectElement | null = null;
  private _directorBtn: HTMLButtonElement | null = null;
  private _exitBtn: HTMLButtonElement | null = null;

  private _builtEventsRef: ReplayTimelineEvent[] | null = null;
  private _builtTotalTicks = -1;
  private _lastScoreboardKey = '';
  private _lastCasterKey = '';
  private _lastPovKey = '';
  private _graphCanvas: HTMLCanvasElement | null = null;
  private _scrubbing = false;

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
    scoreboard.setAttribute('aria-label', 'Observer Player Scoreboard');
    this._scoreboardEl = scoreboard;

    const dock = document.createElement('aside');
    dock.className = 'obs-caster-dock';
    dock.setAttribute('aria-label', 'Observer Caster Telemetry');

    const tabsRow = document.createElement('div');
    tabsRow.className = 'obs-caster-tabs';
    tabsRow.setAttribute('role', 'tablist');

    const tabDefs: Array<{ id: CasterTabId; label: string }> = [
      { id: 'economy', label: '1 ECO' },
      { id: 'production', label: '2 PROD' },
      { id: 'army', label: '3 ARMY' },
      { id: 'graphs', label: '4 GRAPH' },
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
    collapseBtn.title = 'Toggle Caster Panel (H)';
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
    bottom.setAttribute('aria-label', 'Observer Playback Controls');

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
    slider.setAttribute('aria-label', 'Replay Timeline Scrubber');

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
      this.cb.onSeekTick?.(targetTick);
    });
    slider.addEventListener('change', () => {
      this._scrubbing = false;
      tooltip.hidden = true;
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

    trackWrap.append(markers, slider, tooltip);
    timelineRow.appendChild(trackWrap);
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
    liveText.textContent = 'LIVE SPECTATOR';
    livePill.append(liveDot, liveText);
    this._livePillEl = livePill;

    const clock = document.createElement('span');
    clock.className = 'obs-clock';
    clock.textContent = '00:00 / 00:00';
    this._clockEl = clock;

    const playBtn = document.createElement('button');
    playBtn.type = 'button';
    playBtn.className = 'obs-btn';
    playBtn.textContent = 'PAUSE';
    playBtn.title = 'Play / Pause (Space)';
    playBtn.addEventListener('click', () => this.cb.onTogglePause?.());
    this._playBtn = playBtn;

    const speedGroup = document.createElement('div');
    speedGroup.className = 'obs-speed-group';
    speedGroup.setAttribute('role', 'group');
    speedGroup.setAttribute('aria-label', 'Replay Playback Speed');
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

    left.append(livePill, clock, playBtn, speedGroup);

    const right = document.createElement('div');
    right.className = 'obs-controls-right';

    const povSelect = document.createElement('select');
    povSelect.className = 'obs-pov-select';
    povSelect.setAttribute('aria-label', 'Fog of War Perspective');
    povSelect.addEventListener('change', () => {
      this.povMode = povSelect.value;
      this.cb.onSelectPov?.(povSelect.value);
    });
    this._povSelect = povSelect;

    const directorBtn = document.createElement('button');
    directorBtn.type = 'button';
    directorBtn.className = 'obs-btn';
    directorBtn.textContent = 'AUTO-DIRECTOR';
    directorBtn.setAttribute('aria-pressed', 'false');
    directorBtn.title = 'Automatically glide camera to active battles (yields on manual pan)';
    directorBtn.addEventListener('click', () => {
      this.setAutoDirector(!this.autoDirector);
    });
    this._directorBtn = directorBtn;

    const exitBtn = document.createElement('button');
    exitBtn.type = 'button';
    exitBtn.className = 'obs-btn is-danger';
    exitBtn.textContent = 'EXIT';
    exitBtn.addEventListener('click', () => this.cb.onExit?.());
    this._exitBtn = exitBtn;

    right.append(povSelect, directorBtn, exitBtn);
    controlsRow.append(left, right);
    bottom.append(divBanner, timelineRow, controlsRow);
    this._bottomBarEl = bottom;

    this.root.append(scoreboard, dock, bottom);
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
    this._lastScoreboardKey = '';
    this._lastCasterKey = '';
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
    if (this._livePillEl) this._livePillEl.hidden = !isLive;
    for (const sb of this._speedBtns) {
      sb.hidden = isLive;
    }
    if (this._exitBtn) {
      this._exitBtn.textContent = isLive ? 'MENU' : 'EXIT';
    }
  }

  exit(): void {
    this.active = false;
    this.autoDirector = false;
    if (typeof document !== 'undefined') {
      document.body?.classList?.remove('observer-mode');
    }
    if (this.root) this.root.hidden = true;
    this.hideBriefingCard();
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
    this._lastCasterKey = '';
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
    this._lastScoreboardKey = '';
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
    const at = typeof tick === 'number' && Number.isFinite(tick) ? ` at ${formatMatchTime(tick / 20)}` : '';
    // Only name the engine versions when they differ; equal versions are not the cause.
    this._divergenceEl.textContent =
      replaySimVersion && replaySimVersion !== currentSimVersion
        ? `CHECKPOINT MISMATCH${at} (replay engine v${replaySimVersion}, this build v${currentSimVersion}) — playback may differ from the recorded match.`
        : `CHECKPOINT MISMATCH${at} — playback no longer matches the recorded match.`;
    this._divergenceEl.hidden = false;
  }

  /** Shown from the start of playback when the replay was recorded under other simulation rules. */
  showVersionMismatch(replaySimVersion: string, currentSimVersion: string): void {
    if (!this._divergenceEl) return;
    this._divergenceEl.textContent = `VERSION MISMATCH — recorded on engine v${replaySimVersion}, this build runs v${currentSimVersion}. Playback may differ from the recorded match.`;
    this._divergenceEl.hidden = false;
  }

  hideDivergenceWarning(): void {
    if (this._divergenceEl) this._divergenceEl.hidden = true;
  }

  showBriefingCard(replay: ReplayData, opts: { onWatch: () => void; onLobby: () => void }): void {
    if (!this.briefingEl) return;
    this.briefingEl.replaceChildren();
    const card = document.createElement('div');
    card.className = 'replay-briefing-card';

    const kicker = document.createElement('div');
    kicker.className = 'replay-briefing-kicker';
    kicker.textContent = 'OBSERVER BROADCAST // .MALFREPLAY V2';

    const title = document.createElement('h1');
    title.className = 'replay-briefing-title';
    title.textContent = replay.header?.title || 'MALFUTURE REPLAY';

    const durSec = Math.round(replay.summary?.durationSec ?? (replay.totalTicks || 0) / (replay.tickRate || 20));
    const meta = document.createElement('div');
    meta.className = 'replay-briefing-meta';
    meta.textContent = `MAP: ${String(replay.header?.mapId || '').toUpperCase()} · DURATION: ${formatMatchTime(durSec)} · ${replay.header?.teams?.length || 2} PLAYERS`;

    const grid = document.createElement('div');
    grid.className = 'replay-briefing-teams';
    for (let i = 0; i < (replay.header?.teams || []).length; i++) {
      const t = replay.header.teams[i];
      const row = document.createElement('div');
      row.className = 'replay-briefing-team';
      row.style.setProperty('--team-col', getTeamColor(t.colorIndex ?? i).primaryHex);
      const nameSpan = document.createElement('strong');
      nameSpan.textContent = t.name || `Commander ${i + 1}`;
      const facSpan = document.createElement('span');
      const facShort = FACTIONS[t.faction as FactionId]?.shortName || String(t.faction).toUpperCase();
      facSpan.textContent = `T${t.allianceTeam ?? i + 1} · ${facShort}`;
      row.append(nameSpan, facSpan);
      grid.appendChild(row);
    }

    const actions = document.createElement('div');
    actions.className = 'replay-briefing-actions';
    const lobbyBtn = document.createElement('button');
    lobbyBtn.type = 'button';
    lobbyBtn.className = 'comic-btn dialog-btn secondary';
    lobbyBtn.textContent = 'SKIRMISH LOBBY';
    lobbyBtn.addEventListener('click', () => {
      this.hideBriefingCard();
      opts.onLobby();
    });
    const watchBtn = document.createElement('button');
    watchBtn.type = 'button';
    watchBtn.id = 'btn-briefing-watch-replay';
    watchBtn.className = 'comic-btn dialog-btn primary';
    watchBtn.textContent = 'WATCH REPLAY';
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
    if (!this.briefingEl) return;
    this.briefingEl.replaceChildren();
    const card = document.createElement('div');
    card.className = 'replay-briefing-card';

    const kicker = document.createElement('div');
    kicker.className = 'replay-briefing-kicker';
    kicker.textContent = 'REPLAY LOAD ERROR';

    const title = document.createElement('h1');
    title.className = 'replay-briefing-title';
    title.textContent = 'Unable to Load Replay';

    const body = document.createElement('div');
    body.className = 'replay-briefing-meta';
    body.textContent = message;

    const actions = document.createElement('div');
    actions.className = 'replay-briefing-actions';
    const lobbyBtn = document.createElement('button');
    lobbyBtn.type = 'button';
    lobbyBtn.className = 'comic-btn dialog-btn primary';
    lobbyBtn.textContent = 'RETURN TO LOBBY';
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
    obsOpt.textContent = 'ALL MAP (OBSERVER)';
    this._povSelect.appendChild(obsOpt);

    for (const s of snapshots) {
      const opt = document.createElement('option');
      opt.value = String(s.id);
      opt.textContent = `${s.name} · ${s.factionShort} (FoW)`;
      this._povSelect.appendChild(opt);
    }
    this._povSelect.value = this.povMode;
  }

  private _renderScoreboard(snapshots: ObserverTeamSnapshot[]): void {
    if (!this._scoreboardEl) return;
    const key =
      this.povMode +
      '|' +
      snapshots
        .map(
          (s) =>
            `${s.id}:${s.defeated ? 1 : 0}:${s.credits}:${s.alloy}:${s.vtxPerMin}:${s.alloyPerMin}:${s.popUsed}/${s.popCap}:${s.powerProduced}/${s.powerConsumed}:${s.yardTier}:${s.harvesters}:${s.armyValue}:${s.kills}`
        )
        .join('|');
    if (key === this._lastScoreboardKey) return;
    this._lastScoreboardKey = key;

    this._scoreboardEl.replaceChildren();
    for (const s of snapshots) {
      const card = document.createElement('div');
      card.className = 'obs-team-card';
      if (s.defeated) card.classList.add('is-defeated');
      if (this.povMode === String(s.id)) card.classList.add('is-pov');
      card.style.setProperty('--team-col', s.colorHex);
      card.title = `Jump camera to ${s.name}'s HQ`;
      card.addEventListener('click', () => {
        if (s.hqX != null && s.hqZ != null) {
          this.cb.onFocusTeam?.(s.id, s.hqX, s.hqZ);
        }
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
      ident.append(dot, nameEl);

      const tags = document.createElement('div');
      tags.className = 'obs-team-tags';
      const facBadge = document.createElement('span');
      facBadge.className = 'obs-badge';
      facBadge.textContent = `T${s.allianceTeam} ${s.factionShort}`;
      tags.appendChild(facBadge);

      if (s.defeated) {
        const deadBadge = document.createElement('span');
        deadBadge.className = 'obs-badge is-dead';
        deadBadge.textContent = 'KO';
        tags.appendChild(deadBadge);
      }

      const eyeBtn = document.createElement('button');
      eyeBtn.type = 'button';
      eyeBtn.className = 'obs-pov-eye';
      const isPov = this.povMode === String(s.id);
      eyeBtn.setAttribute('aria-pressed', String(isPov));
      eyeBtn.textContent = isPov ? 'FoW' : 'EYE';
      eyeBtn.title = isPov ? 'Return to ALL MAP view' : `Switch Fog of War POV to ${s.name}`;
      eyeBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const nextPov = isPov ? 'observer' : String(s.id);
        this.setPovMode(nextPov);
        this.cb.onSelectPov?.(nextPov);
      });
      tags.appendChild(eyeBtn);

      head.append(ident, tags);

      const metrics = document.createElement('div');
      metrics.className = 'obs-team-metrics';

      const addMetric = (lbl: string, val: string, rate = '', low = false) => {
        const m = document.createElement('div');
        m.className = 'obs-metric';
        const l = document.createElement('span');
        l.className = 'obs-metric-lbl';
        l.textContent = lbl;
        const v = document.createElement('span');
        v.className = low ? 'obs-metric-val is-low-power' : 'obs-metric-val';
        v.textContent = val;
        m.append(l, v);
        if (rate) {
          const r = document.createElement('span');
          r.className = 'obs-metric-rate';
          r.textContent = rate;
          m.appendChild(r);
        }
        metrics.appendChild(m);
      };

      addMetric('VTX', `$${s.credits}`, s.vtxPerMin > 0 ? `+${s.vtxPerMin}/m` : '');
      addMetric('ALY', `${s.alloy}`, s.alloyPerMin > 0 ? `+${s.alloyPerMin}/m` : '');
      addMetric('POP', `${s.popUsed}/${s.popCap}`);
      addMetric(
        'PWR',
        `${s.powerProduced - s.powerConsumed >= 0 ? '+' : ''}${s.powerProduced - s.powerConsumed}`,
        '',
        s.lowPower
      );
      addMetric('YRD', `T${s.yardTier}·H${s.harvesters}`);
      addMetric('ARM', `${s.armyValue}·K${s.kills}`);

      card.append(head, metrics);
      this._scoreboardEl.appendChild(card);
    }
  }

  private _renderCasterPanel(snapshots: ObserverTeamSnapshot[]): void {
    if (!this._casterBodyEl || !this.casterVisible) return;

    const key =
      `${this.activeTab}:${this.graphMetric}:${this.history.length}:` +
      snapshots
        .map(
          (s) =>
            `${s.id}:${s.credits}:${s.alloy}:${s.vtxPerMin}:${s.alloyPerMin}:${s.harvesters}:${s.salvageRelays}:${s.armyValue}:${s.kills}:${s.losses}:${s.queues.map((q) => `${q.id}${q.pct}`).join(',')}`
        )
        .join('|');
    if (key === this._lastCasterKey) return;
    this._lastCasterKey = key;

    this._casterBodyEl.replaceChildren();

    if (this.activeTab === 'economy') {
      const table = document.createElement('table');
      table.className = 'obs-table';
      const thead = document.createElement('thead');
      thead.innerHTML = '<tr><th>PLAYER</th><th>VITRIX</th><th>ALLOY</th><th>HARV</th><th>REL</th></tr>';
      const tbody = document.createElement('tbody');
      for (const s of snapshots) {
        const tr = document.createElement('tr');
        const tdName = document.createElement('td');
        const teamDiv = document.createElement('div');
        teamDiv.className = 'obs-table-team';
        const dot = document.createElement('span');
        dot.className = 'obs-team-dot';
        dot.style.background = s.colorHex;
        const lbl = document.createElement('span');
        lbl.textContent = s.name;
        teamDiv.append(dot, lbl);
        tdName.appendChild(teamDiv);

        const tdVtx = document.createElement('td');
        tdVtx.textContent = `$${s.credits}${s.vtxPerMin > 0 ? ` (+${s.vtxPerMin})` : ''}`;
        const tdAly = document.createElement('td');
        tdAly.textContent = `${s.alloy}${s.alloyPerMin > 0 ? ` (+${s.alloyPerMin})` : ''}`;
        const tdHarv = document.createElement('td');
        tdHarv.textContent = String(s.harvesters + s.salvagers);
        const tdRel = document.createElement('td');
        tdRel.textContent = String(s.salvageRelays);

        tr.append(tdName, tdVtx, tdAly, tdHarv, tdRel);
        tbody.appendChild(tr);
      }
      table.append(thead, tbody);
      this._casterBodyEl.appendChild(table);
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
        nameEl.textContent = `${s.name} · T${s.yardTier}`;
        const popEl = document.createElement('span');
        popEl.textContent = `${s.popUsed}/${s.popCap} POP`;
        head.append(nameEl, popEl);

        const chips = document.createElement('div');
        chips.className = 'obs-prod-chips';
        if (s.queues.length === 0) {
          const idle = document.createElement('span');
          idle.className = 'obs-prod-chip';
          idle.style.opacity = '0.55';
          idle.textContent = 'QUEUES IDLE';
          chips.appendChild(idle);
        } else {
          for (const q of s.queues) {
            const chip = document.createElement('span');
            chip.className = 'obs-prod-chip';
            chip.textContent = `${q.label} ${q.pct}%`;
            chips.appendChild(chip);
          }
        }
        row.append(head, chips);
        this._casterBodyEl.appendChild(row);
      }
      return;
    }

    if (this.activeTab === 'army') {
      const table = document.createElement('table');
      table.className = 'obs-table';
      const thead = document.createElement('thead');
      thead.innerHTML = '<tr><th>PLAYER</th><th>ARMY</th><th>VAL</th><th>KILLS</th><th>LOST</th></tr>';
      const tbody = document.createElement('tbody');
      for (const s of snapshots) {
        const tr = document.createElement('tr');
        const tdName = document.createElement('td');
        const teamDiv = document.createElement('div');
        teamDiv.className = 'obs-table-team';
        const dot = document.createElement('span');
        dot.className = 'obs-team-dot';
        dot.style.background = s.colorHex;
        const lbl = document.createElement('span');
        lbl.textContent = s.name;
        teamDiv.append(dot, lbl);
        tdName.appendChild(teamDiv);

        const tdCount = document.createElement('td');
        tdCount.textContent = String(s.combatUnitCount);
        const tdVal = document.createElement('td');
        tdVal.textContent = String(s.armyValue);
        const tdKills = document.createElement('td');
        tdKills.textContent = String(s.kills);
        const tdLost = document.createElement('td');
        tdLost.textContent = String(s.losses);

        tr.append(tdName, tdCount, tdVal, tdKills, tdLost);
        tbody.appendChild(tr);
      }
      table.append(thead, tbody);
      this._casterBodyEl.appendChild(table);
      return;
    }

    // Tab 4: Graphs (<canvas> sparklines)
    const wrap = document.createElement('div');
    wrap.className = 'obs-graph-wrap';

    const metricBar = document.createElement('div');
    metricBar.className = 'obs-graph-tabs';
    for (const m of [
      { id: 'armyValue' as GraphMetricId, label: 'ARMY VAL' },
      { id: 'economy' as GraphMetricId, label: 'INCOME' },
      { id: 'score' as GraphMetricId, label: 'SCORE' },
    ]) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `obs-graph-btn${this.graphMetric === m.id ? ' is-active' : ''}`;
      btn.textContent = m.label;
      btn.addEventListener('click', () => {
        this.graphMetric = m.id;
        this._lastCasterKey = '';
      });
      metricBar.appendChild(btn);
    }

    if (!this._graphCanvas) {
      this._graphCanvas = document.createElement('canvas');
      this._graphCanvas.className = 'obs-graph-canvas';
      this._graphCanvas.width = 320;
      this._graphCanvas.height = 150;
    }

    wrap.append(metricBar, this._graphCanvas);
    this._casterBodyEl.appendChild(wrap);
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
      ctx.fillText('SAMPLING MATCH TIMELINE...', 14, Math.round(H * 0.5));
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
    if (this._clockEl) {
      this._clockEl.textContent = `${formatMatchTime(pb.elapsedSec)} / ${formatMatchTime(pb.totalSec)}`;
    }
    if (this._playBtn) {
      this._playBtn.textContent = pb.ended ? 'RESTART' : pb.playing && !pb.paused ? 'PAUSE' : 'PLAY';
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
        this._sliderEl.value = String(Math.min(maxTick, Math.max(0, pb.currentTick || 0)));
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
        dot.addEventListener('click', (e) => {
          e.stopPropagation();
          this.cb.onSeekTick?.(ev.tick);
        });
        this._markersEl.appendChild(dot);
      }
    }
  }
}
