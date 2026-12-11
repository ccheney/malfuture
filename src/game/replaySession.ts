/**
 * Replay decisions the main loop makes while a match is recorded or played back.
 *
 * `main.ts` calls these instead of holding the logic inline, so each one can be tested against a
 * real simulation and recorder. They run on the main thread between simulation steps, never inside
 * one, and only read the simulation or call its public command entry points.
 */

import { t } from '../i18n/format.js';
import { formatGauntletCheckpointLabel, formatGauntletObjectiveLabel } from '../i18n/simFormat.js';
import { SIEGE_PROTOCOL_CONFIG, UNITS } from './config.js';
import {
  collectRelicEvents,
  environmentTogglesLocked,
  resolveMatchWinner,
  type RelicWatchEntry,
  type ReplaySummary,
  type ReplayTimelineEvent,
} from './replayManager.js';

export interface ReplayRecorderState {
  /** A live match is being recorded. */
  recording: boolean;
  /** A replay is loaded (playing, paused, seeking or ended). */
  playback: boolean;
}

export interface EnvironmentSimLike {
  gameOver?: boolean;
  dayNight?: { enabled?: boolean } | null;
  weather?: { enabled?: boolean } | null;
  setDayNightEnabled?: (enabled: boolean) => unknown;
  setWeatherEnabled?: (enabled: boolean) => unknown;
}

/**
 * - `applied`: the settings reached the simulation.
 * - `locked`: the match is recorded or played back, and the settings ask for no change.
 * - `refused`: the match is recorded and the settings ask for a change; tell the player why.
 */
export type EnvironmentApplyResult = 'applied' | 'locked' | 'refused';

/**
 * Apply the day/night and weather settings to the simulation, unless the match is recorded or
 * played back. The replay header stores the match's starting values and weather draws from the
 * sim RNG, so both stay as they started while a match is recorded.
 */
export function applyEnvironmentSettings(
  sim: EnvironmentSimLike,
  settings: { dayNightEnabled?: unknown; weatherEnabled?: unknown },
  state: ReplayRecorderState
): EnvironmentApplyResult {
  const wantDayNight = Boolean(settings.dayNightEnabled);
  const wantWeather = Boolean(settings.weatherEnabled);
  if (state.playback) return 'locked';
  if (environmentTogglesLocked({ recording: state.recording, gameOver: Boolean(sim.gameOver), playback: false })) {
    const changed = Boolean(sim.dayNight?.enabled) !== wantDayNight || Boolean(sim.weather?.enabled) !== wantWeather;
    return changed ? 'refused' : 'locked';
  }
  sim.setDayNightEnabled?.(wantDayNight);
  sim.setWeatherEnabled?.(wantWeather);
  return 'applied';
}

/**
 * Run a direct environment change (weather type, time of day) only when the same lock allows it.
 * Returns `false` without calling `change` while the match is recorded or played back.
 */
export function runEnvironmentOverride<T>(
  sim: EnvironmentSimLike | null | undefined,
  state: ReplayRecorderState,
  change: () => T
): T | false {
  if (!sim) return false;
  if (
    environmentTogglesLocked({ recording: state.recording, gameOver: Boolean(sim.gameOver), playback: state.playback })
  ) {
    return false;
  }
  return change();
}

export interface CommandSimLike {
  tick: number;
  executeNetCommand?: (team: number, cmd: string, payload: Record<string, unknown>) => unknown;
}

export interface CommandRecorderLike {
  isRecording(): boolean;
  recordCommand(tick: number, team: number, cmd: string, payload: Record<string, unknown>): unknown;
}

/**
 * Hand a disconnected guest's team to the AI on the host. The hand-off is recorded as a command
 * so playback gives the same team to the AI on the same tick.
 */
export function handOffSlotToAi(sim: CommandSimLike, recorder: CommandRecorderLike, slotIdx: number): boolean {
  const tick = sim.tick;
  const ok = Boolean(sim.executeNetCommand?.(slotIdx, 'aiTakeover', { difficulty: 'normal' }));
  if (ok && recorder.isRecording()) {
    recorder.recordCommand(tick, slotIdx, 'aiTakeover', { difficulty: 'normal' });
  }
  return ok;
}

/**
 * Hand an AI-taken-over team back to a reconnected human player on the host. Recorded as a command
 * so replay playback restores human control on the same tick.
 */
export function handBackSlotToHuman(sim: CommandSimLike, recorder: CommandRecorderLike, slotIdx: number): boolean {
  const tick = sim.tick;
  const ok = Boolean(sim.executeNetCommand?.(slotIdx, 'humanReclaim', {}));
  if (ok && recorder.isRecording()) {
    recorder.recordCommand(tick, slotIdx, 'humanReclaim', {});
  }
  return ok;
}

type RelicList = Parameters<typeof collectRelicEvents>[0];

interface ReplayGauntletStateSlice {
  active?: boolean;
  objectives?: Array<{
    id?: string;
    label?: string;
    priority?: string;
    completed?: boolean;
    x?: number;
    z?: number;
  }>;
  checkpoints?: Array<{
    id?: string;
    label?: string;
    reached?: boolean;
    reachedByTeam?: number | null;
    x?: number;
    z?: number;
  }>;
}

function optionalWorldCoords(pt: { x?: number; z?: number }): { x?: number; z?: number } {
  return {
    ...(typeof pt.x === 'number' && Number.isFinite(pt.x) ? { x: pt.x } : {}),
    ...(typeof pt.z === 'number' && Number.isFinite(pt.z) ? { z: pt.z } : {}),
  };
}

export interface TimelineSimLike {
  tick: number;
  gameMode?: string;
  teams?: ArrayLike<
    { id: number; name?: string; defeated?: boolean; isWaveDirector?: boolean } | null | undefined
  > | null;
  units?: ArrayLike<
    | {
        id?: number;
        type?: string;
        team?: number;
        hp?: number;
        x?: number;
        z?: number;
      }
    | null
    | undefined
  > | null;
  waveSurvival?: {
    wave?: number;
    wavesCleared?: number;
    phase?: string;
    waveFaction?: string;
    isBossWave?: boolean;
    activePortals?: Array<{ x?: number; z?: number; sector?: string; name?: string }>;
    ledger?: { wavesCleared?: number };
    isWaveUnit?: (unitId: number) => boolean;
  } | null;
  relics?: { relics?: RelicList } | null;
  doomsday?: {
    active?: boolean;
    getState?: (viewerTeam?: number) => {
      active?: boolean;
      pendingStrikes?: Array<{
        id?: number;
        team?: number;
        launcherId?: number;
        x?: number | null;
        z?: number | null;
      }>;
      announcements?: Array<{
        seq?: number;
        kind?: string;
        team?: number;
        buildingId?: number | null;
        stage?: number;
        label?: string;
        x?: number | null;
        z?: number | null;
      }>;
    };
    announcements?: Array<{
      seq?: number;
      kind?: string;
      team?: number;
      buildingId?: number | null;
      stage?: number;
      label?: string;
      rawX?: number | null;
      rawZ?: number | null;
    }>;
    pendingStrikes?: Array<{
      id?: number;
      team?: number;
      launcherId?: number;
      x?: number;
      z?: number;
    }>;
  } | null;
  nomadic?: {
    active?: boolean;
    teamRelocations?: number[];
    totalRelocations?: number;
    activeOases?: Array<{
      id?: number;
      tx?: number;
      tz?: number;
      x?: number;
      z?: number;
      spawnedAtSec?: number;
    }>;
    getState?: () => {
      active?: boolean;
      totalRelocations?: number;
      teamStats?: Record<number, { relocations?: number }>;
      activeOases?: Array<{ id?: number; x?: number; z?: number }>;
    };
  } | null;
  monolithSiege?: {
    active?: boolean;
    reliefArrived?: boolean;
    citadelCenter?: { x?: number; z?: number } | null;
    computeIntegrity?: () => { phase?: string };
    getState?: () => {
      active?: boolean;
      reliefArrived?: boolean;
      citadelCenter?: { x?: number; z?: number } | null;
      integrity?: { phase?: string };
    };
  } | null;
  tacticalGauntlet?:
    | (ReplayGauntletStateSlice & {
        getState?: () => ReplayGauntletStateSlice;
      })
    | null;
  alertPings?: ArrayLike<
    | {
        kind?: string;
        x?: number;
        z?: number;
        life?: number;
        duration?: number | null;
      }
    | null
    | undefined
  > | null;
}

const BATTLE_EVENT_GAP_TICKS = 400;
const SUPERWEAPON_EVENT_GAP_TICKS = 40;

/**
 * Timeline events for a recorded match: eliminations, relic captures and sockets, superweapon
 * strikes, major engagements, and Siege Protocol wave milestones (`wave_start`, `boss_spawn`,
 * `wave_cleared`). Call `collect` after every recorded tick and `reset` when a new match starts.
 */
export class ReplayEventTracker {
  defeated = new Set<number>();
  relicHolders = new Map<number, RelicWatchEntry>();
  lastBattleTick = -BATTLE_EVENT_GAP_TICKS;
  lastWaveStarted = 0;
  lastBossWave = 0;
  lastWavesCleared = 0;
  lastDoomsdayAnnouncementSeq = 0;
  lastNomadicRelocations = new Map<number, number>();
  seenOasisIds = new Set<number>();
  lastMonolithPhase: string | null = null;
  lastMonolithRelief = false;
  completedObjectiveIds = new Set<string>();
  claimedCheckpointIds = new Set<string>();

  reset(): void {
    this.defeated.clear();
    this.relicHolders.clear();
    this.lastBattleTick = -BATTLE_EVENT_GAP_TICKS;
    this.lastWaveStarted = 0;
    this.lastBossWave = 0;
    this.lastWavesCleared = 0;
    this.lastDoomsdayAnnouncementSeq = 0;
    this.lastNomadicRelocations.clear();
    this.seenOasisIds.clear();
    this.lastMonolithPhase = null;
    this.lastMonolithRelief = false;
    this.completedObjectiveIds.clear();
    this.claimedCheckpointIds.clear();
  }

  collect(sim: TimelineSimLike): ReplayTimelineEvent[] {
    const out: ReplayTimelineEvent[] = [];
    const teams = sim.teams || [];
    const teamName = (team: number): string => teams[team]?.name || `P${team + 1}`;
    for (let i = 0; i < teams.length; i++) {
      const team = teams[i];
      if (!team?.defeated || this.defeated.has(team.id)) continue;
      this.defeated.add(team.id);
      const name = team.name || `P${team.id + 1}`;
      out.push({
        tick: sim.tick,
        type: 'elimination',
        team: team.id,
        label: t('uiFront.replay.event.eliminated', { name }, `${name} ELIMINATED`),
      });
    }
    for (const ev of collectRelicEvents(sim.relics?.relics, this.relicHolders, sim.tick, teamName)) out.push(ev);

    const ws = sim.waveSurvival;
    if (ws) {
      const wave = Number(ws.wave) || 0;
      const phase = ws.phase || '';
      const portal0 = ws.activePortals?.[0];
      const portalPos =
        portal0 &&
        typeof portal0.x === 'number' &&
        Number.isFinite(portal0.x) &&
        typeof portal0.z === 'number' &&
        Number.isFinite(portal0.z)
          ? { x: portal0.x, z: portal0.z }
          : {};

      if (wave > this.lastWaveStarted && (phase === 'spawning' || phase === 'active')) {
        this.lastWaveStarted = wave;
        const facShort =
          (SIEGE_PROTOCOL_CONFIG.factions as Record<string, { shortName?: string } | undefined>)[
            String(ws.waveFaction || '')
          ]?.shortName || String(ws.waveFaction || 'WAVE').toUpperCase();
        out.push({
          tick: sim.tick,
          type: 'wave_start',
          label: t('uiFront.replay.event.waveStart', { wave, faction: facShort }, `WAVE ${wave} (${facShort})`),
          ...portalPos,
        });
      }

      if (wave > this.lastBossWave) {
        if (sim.units != null) {
          for (let i = 0; i < sim.units.length; i++) {
            const u = sim.units[i];
            if (!u || (u.hp !== undefined && u.hp <= 0)) continue;
            const uType = String(u.type || '');
            const isBossUnit = uType === 'leviathan' || Boolean(UNITS[uType]?.isLeviathan);
            if (!isBossUnit) continue;
            const isWaveTeam =
              (typeof u.team === 'number' && Boolean(teams[u.team]?.isWaveDirector)) ||
              (typeof u.id === 'number' && Boolean(ws.isWaveUnit?.(u.id)));
            if (!isWaveTeam) continue;
            this.lastBossWave = wave;
            out.push({
              tick: sim.tick,
              type: 'boss_spawn',
              label: t('uiFront.replay.event.bossWave', { wave }, `BOSS WAVE ${wave}: LEVIATHAN`),
              ...(typeof u.x === 'number' && Number.isFinite(u.x) ? { x: u.x } : {}),
              ...(typeof u.z === 'number' && Number.isFinite(u.z) ? { z: u.z } : {}),
            });
            break;
          }
        } else if (ws.isBossWave && (phase === 'spawning' || phase === 'active')) {
          this.lastBossWave = wave;
          out.push({
            tick: sim.tick,
            type: 'boss_spawn',
            label: t('uiFront.replay.event.bossWave', { wave }, `BOSS WAVE ${wave}: LEVIATHAN`),
            ...portalPos,
          });
        }
      }

      const cleared = Number(ws.ledger?.wavesCleared ?? ws.wavesCleared ?? 0) || 0;
      if (cleared > this.lastWavesCleared) {
        for (let w = this.lastWavesCleared + 1; w <= cleared; w++) {
          out.push({
            tick: sim.tick,
            type: 'wave_cleared',
            label: t('uiFront.replay.event.waveCleared', { wave: w }, `WAVE ${w} CLEARED`),
          });
        }
        this.lastWavesCleared = cleared;
      }
    }

    const dd = sim.doomsday;
    const ddActive = Boolean(dd && dd.active !== false && (sim.gameMode === 'superweapon_race' || dd.active));
    if (dd && ddActive) {
      const ddState = typeof dd.getState === 'function' ? dd.getState(-1) : null;
      const anns = Array.isArray(ddState?.announcements)
        ? ddState.announcements
        : Array.isArray(dd.announcements)
          ? dd.announcements
          : [];
      const strikes = Array.isArray(ddState?.pendingStrikes)
        ? ddState.pendingStrikes
        : Array.isArray(dd.pendingStrikes)
          ? dd.pendingStrikes
          : [];
      for (let i = 0; i < anns.length; i++) {
        const ann = anns[i];
        const seq = Number(ann?.seq) || 0;
        if (!ann || seq <= this.lastDoomsdayAnnouncementSeq) continue;
        this.lastDoomsdayAnnouncementSeq = seq;
        const kind = ann.kind;
        const team = Number.isInteger(ann.team) ? (ann.team as number) : 0;
        const rawX = (ann as { x?: number | null; rawX?: number | null }).x ?? (ann as { rawX?: number | null }).rawX;
        const rawZ = (ann as { z?: number | null; rawZ?: number | null }).z ?? (ann as { rawZ?: number | null }).rawZ;
        if (kind === 'doomsday_built') {
          const teamLabel = teamName(team);
          out.push({
            tick: sim.tick,
            type: 'superweapon_built',
            team,
            label:
              ann.label ||
              t('uiFront.replay.event.catalystOnline', { team: teamLabel }, `${teamLabel} CATALYST ONLINE`),
            ...(typeof rawX === 'number' && Number.isFinite(rawX) ? { x: rawX } : {}),
            ...(typeof rawZ === 'number' && Number.isFinite(rawZ) ? { z: rawZ } : {}),
          });
        } else if (kind === 'doomsday_launch') {
          const strike =
            strikes.find((s) => s && ann.buildingId != null && s.launcherId === ann.buildingId) ||
            strikes.find((s) => s && s.team === team);
          const sx = typeof strike?.x === 'number' && Number.isFinite(strike.x) ? strike.x : rawX;
          const sz = typeof strike?.z === 'number' && Number.isFinite(strike.z) ? strike.z : rawZ;
          const teamLabel = teamName(team);
          out.push({
            tick: sim.tick,
            type: 'catalyst_launch',
            team,
            label:
              ann.label ||
              t('uiFront.replay.event.catalystLaunch', { team: teamLabel }, `${teamLabel} CATALYST LAUNCH`),
            ...(typeof sx === 'number' && Number.isFinite(sx) ? { x: sx } : {}),
            ...(typeof sz === 'number' && Number.isFinite(sz) ? { z: sz } : {}),
          });
        } else if (kind === 'wonder_stage') {
          const teamLabel = teamName(team);
          const stage = ann.stage ?? 1;
          out.push({
            tick: sim.tick,
            type: 'wonder_stage',
            team,
            label:
              ann.label ||
              t('uiFront.replay.event.wonderStage', { team: teamLabel, stage }, `${teamLabel} WONDER STAGE ${stage}/3`),
            ...(typeof rawX === 'number' && Number.isFinite(rawX) ? { x: rawX } : {}),
            ...(typeof rawZ === 'number' && Number.isFinite(rawZ) ? { z: rawZ } : {}),
          });
        }
      }
    }

    const nom = sim.nomadic;
    const nomActive = Boolean(nom && nom.active !== false && (sim.gameMode === 'nomadic_mcv' || nom.active));
    if (nom && nomActive) {
      const nomState = typeof nom.getState === 'function' ? nom.getState() : null;
      const teamRelocs: Array<[number, number]> = [];
      if (Array.isArray(nom.teamRelocations)) {
        for (let t = 0; t < nom.teamRelocations.length; t++) {
          teamRelocs.push([t, Number(nom.teamRelocations[t]) || 0]);
        }
      } else if (nomState?.teamStats) {
        for (const [k, st] of Object.entries(nomState.teamStats)) {
          teamRelocs.push([Number(k), Number(st?.relocations) || 0]);
        }
      }
      for (let i = 0; i < teamRelocs.length; i++) {
        const [team, count] = teamRelocs[i];
        const prev = this.lastNomadicRelocations.get(team) ?? 0;
        if (count > prev) {
          this.lastNomadicRelocations.set(team, count);
          let posX: number | undefined;
          let posZ: number | undefined;
          if (sim.units) {
            for (let ui = 0; ui < sim.units.length; ui++) {
              const u = sim.units[ui];
              if (
                u &&
                (u.hp === undefined || u.hp > 0) &&
                u.team === team &&
                (u.type === 'mcv' || UNITS[u.type || '']?.isMcv)
              ) {
                posX = u.x;
                posZ = u.z;
                break;
              }
            }
          }
          const teamLabel = teamName(team);
          out.push({
            tick: sim.tick,
            type: 'mcv_relocate',
            team,
            label: t('uiFront.replay.event.mcvRelocating', { team: teamLabel }, `${teamLabel} MCV RELOCATING`),
            ...(typeof posX === 'number' && Number.isFinite(posX) ? { x: posX } : {}),
            ...(typeof posZ === 'number' && Number.isFinite(posZ) ? { z: posZ } : {}),
          });
        }
      }

      const oases = Array.isArray(nom.activeOases)
        ? nom.activeOases
        : Array.isArray(nomState?.activeOases)
          ? nomState.activeOases
          : [];
      for (let i = 0; i < oases.length; i++) {
        const o = oases[i];
        const oid = Number(o?.id);
        if (!o || !Number.isFinite(oid) || this.seenOasisIds.has(oid)) continue;
        this.seenOasisIds.add(oid);
        out.push({
          tick: sim.tick,
          type: 'oasis_bloom',
          label: t('uiFront.replay.event.oasisBloom', undefined, 'STARFIRE OASIS BLOOM'),
          ...optionalWorldCoords(o),
        });
      }
    }

    const ms = sim.monolithSiege;
    const msActive = Boolean(ms && ms.active !== false && (sim.gameMode === 'monolith_siege' || ms.active));
    if (ms && msActive) {
      const msState = typeof ms.getState === 'function' ? ms.getState() : null;
      const phase = msState?.integrity?.phase ?? ms.computeIntegrity?.()?.phase ?? 'intact';
      const relief = Boolean(msState?.reliefArrived ?? ms.reliefArrived);
      const cc = msState?.citadelCenter ?? ms.citadelCenter ?? null;
      const pos =
        cc && typeof cc.x === 'number' && Number.isFinite(cc.x) && typeof cc.z === 'number' && Number.isFinite(cc.z)
          ? { x: cc.x, z: cc.z }
          : {};
      const prevPhase = this.lastMonolithPhase;
      if (prevPhase === null) {
        this.lastMonolithPhase = phase;
      }
      if (phase === 'outer_bailey' && (prevPhase === null || prevPhase === 'intact')) {
        this.lastMonolithPhase = 'outer_bailey';
        out.push({
          tick: sim.tick,
          type: 'citadel_breach',
          label: t('uiFront.replay.event.outerBaileyBreached', undefined, 'OUTER BAILEY BREACHED'),
          ...pos,
        });
      } else if (phase === 'inner_keep' && prevPhase !== 'inner_keep' && prevPhase !== 'collapsed') {
        this.lastMonolithPhase = 'inner_keep';
        out.push({
          tick: sim.tick,
          type: 'citadel_breach',
          label: t('uiFront.replay.event.innerKeepBreached', undefined, 'INNER KEEP BREACHED'),
          ...pos,
        });
      } else if (phase === 'collapsed' && prevPhase !== 'collapsed') {
        this.lastMonolithPhase = 'collapsed';
        out.push({
          tick: sim.tick,
          type: 'citadel_breach',
          label: t('uiFront.replay.event.citadelCollapsed', undefined, 'CITADEL COLLAPSED'),
          ...pos,
        });
      }
      if (relief && !this.lastMonolithRelief) {
        this.lastMonolithRelief = true;
        out.push({
          tick: sim.tick,
          type: 'citadel_breach',
          label: t('uiFront.replay.event.orbitalRelief', undefined, 'ORBITAL RELIEF ARRIVED'),
          ...pos,
        });
      }
    }

    const tg = sim.tacticalGauntlet;
    const tgActive = Boolean(tg && tg.active !== false && (sim.gameMode === 'tactical_gauntlet' || tg.active));
    if (tg && tgActive) {
      const tgState = typeof tg.getState === 'function' ? tg.getState() : null;
      const objs = Array.isArray(tgState?.objectives)
        ? tgState.objectives
        : Array.isArray(tg.objectives)
          ? tg.objectives
          : [];
      for (let i = 0; i < objs.length; i++) {
        const o = objs[i];
        const oid = String(o?.id || '').trim();
        if (!o || !oid || !o.completed || this.completedObjectiveIds.has(oid)) continue;
        this.completedObjectiveIds.add(oid);
        const objText = formatGauntletObjectiveLabel({ id: oid, label: o.label }).toUpperCase();
        out.push({
          tick: sim.tick,
          type: 'objective_complete',
          label:
            o.priority === 'secondary'
              ? t('uiFront.replay.event.bonusObjective', { label: objText }, `BONUS: ${objText}`)
              : t('uiFront.replay.event.objective', { label: objText }, `OBJECTIVE: ${objText}`),
          ...optionalWorldCoords(o),
        });
      }
      const cps = Array.isArray(tgState?.checkpoints)
        ? tgState.checkpoints
        : Array.isArray(tg.checkpoints)
          ? tg.checkpoints
          : [];
      for (let i = 0; i < cps.length; i++) {
        const cp = cps[i];
        const cid = String(cp?.id || '').trim();
        if (!cp || !cid || !cp.reached || this.claimedCheckpointIds.has(cid)) continue;
        this.claimedCheckpointIds.add(cid);
        const cpText = formatGauntletCheckpointLabel({ id: cid, label: cp.label }).toUpperCase();
        out.push({
          tick: sim.tick,
          type: 'checkpoint_claimed',
          ...(Number.isInteger(cp.reachedByTeam) ? { team: cp.reachedByTeam as number } : {}),
          label: t('uiFront.replay.event.checkpoint', { label: cpText }, `CHECKPOINT: ${cpText}`),
          ...optionalWorldCoords(cp),
        });
      }
    }

    const pings = sim.alertPings || [];
    for (let i = 0; i < pings.length; i++) {
      const p = pings[i];
      if (!p || (p.kind !== 'superweapon' && p.kind !== 'attack')) continue;
      if (p.kind === 'superweapon' && ddActive) continue;
      // Only a ping on its first tick counts, so one strike gives one event.
      if (p.duration != null && (p.life ?? 0) < p.duration - 0.1) continue;
      const superweapon = p.kind === 'superweapon';
      if (sim.tick - this.lastBattleTick < (superweapon ? SUPERWEAPON_EVENT_GAP_TICKS : BATTLE_EVENT_GAP_TICKS)) break;
      this.lastBattleTick = sim.tick;
      out.push({
        tick: sim.tick,
        type: superweapon ? 'superweapon' : 'battle',
        label: superweapon
          ? t('uiFront.replay.event.superweaponStrike', undefined, 'SUPERWEAPON STRIKE')
          : t('uiFront.replay.event.majorEngagement', undefined, 'MAJOR ENGAGEMENT'),
        x: p.x,
        z: p.z,
      });
      break;
    }
    return out;
  }
}

export interface SummarySimLike {
  gameOver?: boolean;
  winner?: number | null;
  victoryReason?: string | null;
  time?: number;
  teams?: ArrayLike<
    | {
        id: number;
        name?: string;
        faction?: string;
        allianceTeam?: number;
        colorIndex?: number;
        isHuman?: boolean;
        defeated?: boolean;
      }
    | null
    | undefined
  > | null;
  stats?: Record<
    number,
    | {
        harvested?: number;
        earned?: number;
        alloyEarned?: number;
        unitsBuilt?: number;
        unitsLost?: number;
        buildingsBuilt?: number;
        kills?: number;
      }
    | undefined
  > | null;
}

/** The summary written into a recorded replay at game over, the winner included. */
export function buildReplaySummary(sim: SummarySimLike): Omit<ReplaySummary, 'events'> {
  const teams = Array.from(sim.teams || []).filter((t): t is NonNullable<typeof t> => Boolean(t));
  return {
    ...resolveMatchWinner(sim as Parameters<typeof resolveMatchWinner>[0]),
    victoryReason: sim.victoryReason ?? null,
    durationSec: sim.time || 0,
    teams: teams.map((t) => {
      const s = sim.stats?.[t.id] || {};
      return {
        id: t.id,
        name: t.name || `P${t.id + 1}`,
        faction: t.faction || '',
        allianceTeam: Number.isInteger(t.allianceTeam) ? (t.allianceTeam as number) : t.id + 1,
        colorIndex: Number.isInteger(t.colorIndex) ? (t.colorIndex as number) : t.id,
        isHuman: Boolean(t.isHuman),
        defeated: Boolean(t.defeated),
        harvested: s.harvested || 0,
        earned: s.earned || 0,
        alloyEarned: s.alloyEarned || 0,
        unitsBuilt: s.unitsBuilt || 0,
        unitsLost: s.unitsLost || 0,
        buildingsBuilt: s.buildingsBuilt || 0,
        kills: s.kills || 0,
      };
    }),
  };
}

export interface AudioEventSimLike {
  drainAudioEvents?: () => unknown;
  audioEvents?: ArrayLike<{ seq?: number } | null | undefined> | null;
}

/**
 * Throw away the announcements and sound cues queued while a seek fast-forwarded: they belong to
 * skipped time. Returns the newest audio sequence number, which becomes the main loop's last seen
 * sequence so none of the skipped cues play later.
 */
export function discardPendingSimEvents(sim: AudioEventSimLike | null | undefined): number {
  if (!sim) return 0;
  if (typeof sim.drainAudioEvents === 'function') sim.drainAudioEvents();
  const evs = sim.audioEvents || [];
  let maxSeq = 0;
  for (let i = 0; i < evs.length; i++) maxSeq = Math.max(maxSeq, evs[i]?.seq ?? i + 1);
  return maxSeq;
}

/**
 * The announcer line that closes a match, or null. A replay plays none: the recorded match
 * already ended, and the endgame dialog is only a summary.
 */
export function endgameSignoffCue(state: {
  playback: boolean;
  observer: boolean;
  victory: boolean;
}): 'victory_signoff' | 'defeat_signoff' | null {
  if (state.playback) return null;
  return state.observer || state.victory ? 'victory_signoff' : 'defeat_signoff';
}
