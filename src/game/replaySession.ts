/**
 * Replay decisions the main loop makes while a match is recorded or played back.
 *
 * `main.ts` calls these instead of holding the logic inline, so each one can be tested against a
 * real simulation and recorder. They run on the main thread between simulation steps, never inside
 * one, and only read the simulation or call its public command entry points.
 */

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

type RelicList = Parameters<typeof collectRelicEvents>[0];

export interface TimelineSimLike {
  tick: number;
  teams?: ArrayLike<{ id: number; name?: string; defeated?: boolean } | null | undefined> | null;
  relics?: { relics?: RelicList } | null;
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
 * strikes and major engagements. Call `collect` after every recorded tick and `reset` when a new
 * match starts.
 */
export class ReplayEventTracker {
  defeated = new Set<number>();
  relicHolders = new Map<number, RelicWatchEntry>();
  lastBattleTick = -BATTLE_EVENT_GAP_TICKS;

  reset(): void {
    this.defeated.clear();
    this.relicHolders.clear();
    this.lastBattleTick = -BATTLE_EVENT_GAP_TICKS;
  }

  collect(sim: TimelineSimLike): ReplayTimelineEvent[] {
    const out: ReplayTimelineEvent[] = [];
    const teams = sim.teams || [];
    const teamName = (team: number): string => teams[team]?.name || `P${team + 1}`;
    for (let i = 0; i < teams.length; i++) {
      const t = teams[i];
      if (!t?.defeated || this.defeated.has(t.id)) continue;
      this.defeated.add(t.id);
      out.push({ tick: sim.tick, type: 'elimination', team: t.id, label: `${t.name || `P${t.id + 1}`} ELIMINATED` });
    }
    for (const ev of collectRelicEvents(sim.relics?.relics, this.relicHolders, sim.tick, teamName)) out.push(ev);
    const pings = sim.alertPings || [];
    for (let i = 0; i < pings.length; i++) {
      const p = pings[i];
      if (!p || (p.kind !== 'superweapon' && p.kind !== 'attack')) continue;
      // Only a ping on its first tick counts, so one strike gives one event.
      if (p.duration != null && (p.life ?? 0) < p.duration - 0.1) continue;
      const superweapon = p.kind === 'superweapon';
      if (sim.tick - this.lastBattleTick < (superweapon ? SUPERWEAPON_EVENT_GAP_TICKS : BATTLE_EVENT_GAP_TICKS)) break;
      this.lastBattleTick = sim.tick;
      out.push({
        tick: sim.tick,
        type: superweapon ? 'superweapon' : 'battle',
        label: superweapon ? 'SUPERWEAPON STRIKE' : 'MAJOR ENGAGEMENT',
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
