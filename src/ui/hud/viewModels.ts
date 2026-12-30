import {
  FACTIONS,
  BUILDINGS,
  MAPS,
  SIEGE_PROTOCOL_CONFIG,
  UNITS,
  RESEARCH,
  POWERS,
  getDefName,
  getDefShort,
  getYardTierName,
  getNomadicReserveScale,
  getGauntletLoadoutSpec,
  normalizeNomadicConfig,
  normalizeGauntletConfig,
} from '../../game/config.js';
import { evaluateGauntletMedal, isGauntletCombatOrSpecialistUnit } from '../../game/tacticalGauntletSystem.js';
import { PALETTE, getActiveColorblindMode, getTeamColor } from '../../assets/palette.js';
import { DEFAULT_KEYBINDS, formatKeyCodeLabel, type KeybindMap } from '../../game/input.js';
import { MAP_SIZE, TILE_SIZE, clamp } from '../../engine/math.js';
import { renderX, renderZ } from '../../engine/render/motion.js';
import { isEnemyUnitConcealedToViewer } from '../../game/visibilityHelpers.js';
import { commandCoreOffer } from '../../game/sim/commandCore.js';
import {
  formatCampaignSafeDescription,
  getCampaignChapterRosterForTeam,
  type CampaignRosterSimLike,
} from '../../game/campaign/chapterRoster.js';
import { getLocalizedFactionShort } from '../../i18n/catalogFormat.js';
import { formatInteger, formatList, t } from '../../i18n/format.js';
import { formatGauntletCheckpointLabel, formatGauntletObjectiveLabel, formatSimAlert } from '../../i18n/simFormat.js';
import { formatThreatClassLabel, formatWaveCompositionPreview, hasSiegeWaveIntel } from '../hudV2.js';
import { type AlertToastOptions } from '../alertStack.js';
import {
  computeNomadicReserveMetrics,
  resolveGauntletPointCoords,
  resolveTacticalGauntletContext,
  tallyGauntletObjectives,
} from '../../net/modeTelemetry.js';
import { formatCeilClockMmSs } from '../domUtils.js';
import { refreshActiveTooltip } from '../popoverHelpers.js';
import {
  type BuildingDef,
  type CitadelBreachPhase,
  type DoomsdayAnnouncement,
  type DoomsdayTelemetryState,
  type DoomsdayTelemetryStrike,
  type FactionId,
  type GauntletCheckpoint,
  type GauntletMedal,
  type GauntletObjective,
  type GauntletSectorSummary,
  type HudCallbacks,
  type MonolithSiegeState,
  type NomadicConfig,
  type NomadicOasisEntry,
  type PowerDef,
  type ResearchDef,
  type SiegeRole,
  type SimulationLike,
  type UnitDef,
  type WavePhase,
  type WaveSurvivalSnapshot,
} from '../../game/types.js';

export type WavePhaseChipLabel = 'GRACE' | 'LULL' | 'INCOMING' | 'SIEGE' | 'BOSS' | (string & {});

export interface WaveTrackerViewState {
  visible: boolean;
  waveNumber: number;
  targetWaves: number | null;
  waveText: string;
  phaseKey: WavePhase;
  phaseText: WavePhaseChipLabel;
  isBoss: boolean;
  timerText: string;
  fillPct: number;
  hostilesText: string;
  eventText: string;
  eventTone: 'warn' | 'danger' | 'ok';
  scoreText: string;
  telegraphBanner: {
    visible: boolean;
    threatText: string;
    portalsText: string;
    compText: string;
    intelUnlocked: boolean;
  };
}

const SIEGE_EVENT_BADGES: Readonly<Record<string, { key: string; label: string; tone: 'warn' | 'danger' | 'ok' }>> =
  Object.freeze({
    meteor_shower: { key: 'sim.disaster.meteor_shower.label', label: 'METEOR SHOWER', tone: 'danger' },
    gravity_vortex: { key: 'sim.disaster.gravity_vortex.label', label: 'GRAVITY VORTEX', tone: 'danger' },
    ion_storm: { key: 'uiHud.siege.event.ionStorm', label: 'ION STORM', tone: 'danger' },
    acid_surge: { key: 'uiHud.siege.event.acidSurge', label: 'ACID SURGE', tone: 'danger' },
    orbital_crash: { key: 'uiHud.siege.event.orbitalCrash', label: 'ORBITAL CRASH', tone: 'danger' },
    orbital_supply_drop: { key: 'uiHud.siege.event.supplyDrop', label: 'SUPPLY DROP', tone: 'ok' },
    guarded_vault: { key: 'uiHud.siege.event.vaultRaid', label: 'VAULT RAID', tone: 'warn' },
  });

function formatWaveTimerMmSs(sec: number): string {
  return formatCeilClockMmSs(sec);
}

/**
 * Computes the complete presentation state for the Siege Protocol Topbar Wave Tracker Pill
 * and Telegraph Intel Banner (#188). Returns `visible: false` in Skirmish and other modes.
 */
export function getWaveTrackerViewState(
  sim: HudSimLike | null | undefined,
  playerTeam = 0,
  ignoreFog = false
): WaveTrackerViewState {
  const empty: WaveTrackerViewState = {
    visible: false,
    waveNumber: 0,
    targetWaves: null,
    waveText: t('uiHud.wave.number', { wave: 0 }, 'WAVE 0'),
    phaseKey: 'grace',
    phaseText: t('uiHud.wave.phase.grace', undefined, 'GRACE'),
    isBoss: false,
    timerText: '00:00',
    fillPct: 0,
    hostilesText: t('uiHud.wave.hostilesCount', { count: 0 }, 'HOSTILES 0'),
    eventText: '',
    eventTone: 'warn',
    scoreText: t('uiHud.wave.score', { score: '0' }, 'SCORE 0'),
    telegraphBanner: {
      visible: false,
      threatText: '',
      portalsText: '',
      compText: '',
      intelUnlocked: false,
    },
  };
  if (!sim || sim.gameMode !== 'siege_protocol') return empty;
  const ws = sim.waveSurvival as { getSnapshot?: () => WaveSurvivalSnapshot } | null | undefined;
  const snap = typeof ws?.getSnapshot === 'function' ? ws.getSnapshot() : null;
  if (!snap) return empty;

  const waveNumber = Math.max(0, Math.floor(snap.wave || 0));
  const targetWaves = snap.targetWaves ?? null;
  const waveText =
    targetWaves != null
      ? t('uiHud.wave.numberOf', { wave: waveNumber, total: targetWaves }, `WAVE ${waveNumber} / ${targetWaves}`)
      : t('uiHud.wave.number', { wave: waveNumber }, `WAVE ${waveNumber}`);
  const isBoss = Boolean(snap.isBossWave);
  const phaseKey = snap.phase || 'grace';
  let phaseText: WavePhaseChipLabel = t('uiHud.wave.phase.grace', undefined, 'GRACE');
  if (phaseKey === 'grace') phaseText = t('uiHud.wave.phase.grace', undefined, 'GRACE');
  else if (phaseKey === 'lull') phaseText = t('uiHud.wave.phase.lull', undefined, 'LULL');
  else if (phaseKey === 'telegraph') phaseText = t('uiHud.wave.phase.incoming', undefined, 'INCOMING');
  else
    phaseText = isBoss
      ? t('uiHud.wave.phase.boss', undefined, 'BOSS')
      : t('uiHud.wave.phase.siege', undefined, 'SIEGE');

  const timeLeft = Math.max(0, Number(snap.phaseTimeLeft || 0));
  const duration = Math.max(1, Number(snap.phaseDuration || 1));
  const fillPct = clamp((timeLeft / duration) * 100, 0, 100);
  const timerText = formatWaveTimerMmSs(timeLeft);

  const rem = Math.max(0, Math.floor(snap.remainingHostiles || 0));
  const tot = Math.max(0, Math.floor(snap.totalWaveHostiles || 0));
  const hostilesText =
    phaseKey === 'telegraph'
      ? t('uiHud.wave.estHostiles', { count: tot || rem }, `EST ${tot || rem} HOSTILES`)
      : tot > 0 && (phaseKey === 'spawning' || phaseKey === 'active')
        ? t('uiHud.wave.hostilesOf', { rem, total: tot }, `HOSTILES ${rem}/${tot}`)
        : t('uiHud.wave.hostilesCount', { count: rem }, `HOSTILES ${rem}`);

  let eventText = '';
  let eventTone: 'warn' | 'danger' | 'ok' = 'warn';
  if (snap.activeEvent && SIEGE_EVENT_BADGES[snap.activeEvent]) {
    const meta = SIEGE_EVENT_BADGES[snap.activeEvent];
    eventText = t(meta.key, undefined, meta.label);
    eventTone = meta.tone;
  } else if (snap.lastEvent && snap.lastEvent.wave === waveNumber && waveNumber > 0) {
    const meta = SIEGE_EVENT_BADGES[snap.lastEvent.type];
    if (meta) {
      eventText = t(meta.key, undefined, meta.label);
      eventTone = meta.tone;
    }
  } else if (typeof snap.nextEventWave === 'number' && snap.nextEventWave > 0) {
    eventText = t('uiHud.wave.nextEvent', { wave: snap.nextEventWave }, `EVT W${snap.nextEventWave}`);
    eventTone = 'warn';
  }

  const scoreStr = formatInteger(Math.max(0, Math.round(snap.score || 0)));
  const scoreText = t('uiHud.wave.score', { score: scoreStr }, `SCORE ${scoreStr}`);

  const showTelegraph = phaseKey === 'telegraph';
  const fShort = resolveSiegeWaveFactionShort(snap.waveFaction);
  const threatText = showTelegraph ? `${fShort} · ${formatThreatClassLabel(snap.threatClass, isBoss)}` : '';
  const portalsText = showTelegraph
    ? (snap.activePortals || [])
        .map((p) => p.sector || p.name)
        .filter(Boolean)
        .join(' · ') || t('uiHud.wave.perimeter', undefined, 'PERIMETER')
    : '';
  const intelUnlocked = showTelegraph && hasSiegeWaveIntel(sim, playerTeam, ignoreFog);
  const compText = showTelegraph
    ? intelUnlocked && Array.isArray(snap.compositionPreview) && snap.compositionPreview.length > 0
      ? formatWaveCompositionPreview(snap.compositionPreview, snap.waveFaction)
      : t('uiHud.wave.intelLocked', undefined, 'INTEL LOCKED · RADAR / OVERWATCH / STARSHIELD REQ')
    : '';

  return {
    visible: true,
    waveNumber,
    targetWaves,
    waveText,
    phaseKey,
    phaseText,
    isBoss,
    timerText,
    fillPct,
    hostilesText,
    eventText,
    eventTone,
    scoreText,
    telegraphBanner: {
      visible: showTelegraph,
      threatText,
      portalsText,
      compText,
      intelUnlocked,
    },
  };
}

export interface BaseModeCueHooks {
  onToast?: (title: string, detail: string, tone: string, durationMs: number, opts: AlertToastOptions) => void;
  onHoloComms?: (opts: {
    cue: string;
    faction: string;
    title: string;
    subtitle: string;
    severity: 'normal' | 'alert' | 'critical';
    durationMs: number;
    captions: boolean;
  }) => void;
  onRadarPing?: (kind: string, faction: string) => void;
  onAlert?: (faction: string) => void;
  onExpansionSfx?: (kind: string, opts: { wx?: number; wz?: number; faction: string }) => void;
  onCombatMusic?: (heat: number, urgent: boolean) => void;
}

export interface SiegeCueHooks extends BaseModeCueHooks {
  onPromote?: (faction: string) => void;
}

function resolveSiegeWaveFactionShort(waveFaction: string | null | undefined): string {
  if (waveFaction) return getLocalizedFactionShort(waveFaction);
  const key = String(waveFaction || '');
  return (
    (SIEGE_PROTOCOL_CONFIG.factions as Record<string, { shortName?: string }>)[key]?.shortName || key.toUpperCase()
  );
}

/**
 * Tracks Siege Protocol wave/event transitions and triggers Alert Stack `[B] JUMP` chips,
 * Holo-Comms transmissions (honoring decoupled captions), and Web Audio stingers (#188).
 */
export class SiegeCueTracker {
  private _lastWave = 0;
  private _lastPhase: WavePhase | null = null;
  private _lastWavesCleared = 0;
  private _lastEventKey = '';

  reset(): void {
    this._lastWave = 0;
    this._lastPhase = null;
    this._lastWavesCleared = 0;
    this._lastEventKey = '';
  }

  seedFromSim(sim: HudSimLike | null | undefined): void {
    this.reset();
    if (!sim || sim.gameMode !== 'siege_protocol') return;
    const snap = (sim.waveSurvival as { getSnapshot?: () => WaveSurvivalSnapshot } | undefined)?.getSnapshot?.();
    if (!snap) return;
    this._lastWave = snap.wave || 0;
    this._lastPhase = snap.phase || 'grace';
    this._lastWavesCleared = snap.ledger?.wavesCleared ?? 0;
    const ev = snap.lastEvent;
    this._lastEventKey = ev ? `${ev.wave}:${ev.type}:${ev.time}` : '';
  }

  update(
    sim: HudSimLike | null | undefined,
    { localFaction = 'ironbloom', captionsEnabled = true }: { localFaction?: string; captionsEnabled?: boolean },
    hooks: SiegeCueHooks
  ): void {
    if (!sim || sim.gameMode !== 'siege_protocol' || sim.gameOver) return;
    const snap = (sim.waveSurvival as { getSnapshot?: () => WaveSurvivalSnapshot } | undefined)?.getSnapshot?.();
    if (!snap) return;

    const fShort = resolveSiegeWaveFactionShort(snap.waveFaction);
    const p0 = snap.activePortals?.[0];
    const portalsLabel =
      (snap.activePortals || [])
        .map((p) => p.sector || p.name)
        .filter(Boolean)
        .join('/') || t('uiHud.wave.perimeter', undefined, 'PERIMETER');
    const threatLabel = formatThreatClassLabel(snap.threatClass, snap.isBossWave);

    // 1. Telegraph phase entered
    if (snap.phase === 'telegraph' && (this._lastPhase !== 'telegraph' || snap.wave !== this._lastWave)) {
      const family = snap.isBossWave ? 'wave_boss' : 'wave_telegraph';
      const title = snap.isBossWave
        ? t(
            'uiHud.siegeCue.bossWaveToast',
            { wave: snap.wave, faction: fShort },
            `⚠ BOSS WAVE ${snap.wave} (${fShort}) — [B] JUMP`
          )
        : t(
            'uiHud.siegeCue.waveInboundToast',
            { wave: snap.wave, faction: fShort },
            `⚠ WAVE ${snap.wave} (${fShort}) INBOUND — [B] JUMP`
          );
      const detail = t(
        'uiHud.siegeCue.threatSectorDetail',
        { threat: threatLabel, sector: portalsLabel },
        `${threatLabel} · SECTOR ${portalsLabel}`
      );
      hooks.onToast?.(title, detail, snap.isBossWave ? 'alert' : 'warning', 8000, {
        family,
        x: p0?.x,
        z: p0?.z,
        severity: snap.isBossWave ? 5 : 3,
        jump: true,
      });
      hooks.onRadarPing?.(snap.isBossWave ? 'superweapon' : 'enemy', localFaction);
    }

    // 2. Wave Start / Boss Spawn (`spawning` entered)
    if (snap.phase === 'spawning' && (this._lastPhase !== 'spawning' || snap.wave !== this._lastWave)) {
      if (snap.isBossWave) {
        hooks.onToast?.(
          t('uiHud.siegeCue.leviathanWaveToast', { wave: snap.wave }, `⚠ LEVIATHAN BOSS WAVE ${snap.wave} — [B] JUMP`),
          t(
            'uiHud.siegeCue.apexAssaultDetail',
            { faction: fShort, sector: portalsLabel },
            `${fShort} APEX ASSAULT · SECTOR ${portalsLabel}`
          ),
          'alert',
          8500,
          { family: 'wave_boss', x: p0?.x, z: p0?.z, severity: 5, jump: true }
        );
        hooks.onHoloComms?.({
          cue: 'wave_boss',
          faction: localFaction,
          title: t('uiHud.siegeCue.leviathanHoloTitle', { wave: snap.wave }, `LEVIATHAN BREACH // WAVE ${snap.wave}`),
          subtitle: t(
            'uiHud.siegeCue.leviathanHoloSub',
            { faction: fShort, sector: portalsLabel },
            `${fShort} apex Leviathan column entering sector ${portalsLabel}!`
          ),
          severity: 'critical',
          durationMs: 3600,
          captions: captionsEnabled,
        });
        hooks.onRadarPing?.('superweapon', localFaction);
        hooks.onExpansionSfx?.('relic_alert', { wx: p0?.x, wz: p0?.z, faction: localFaction });
        hooks.onCombatMusic?.(5.0, true);
      } else {
        hooks.onHoloComms?.({
          cue: 'wave_start',
          faction: localFaction,
          title: t('uiHud.siegeCue.waveEngagedTitle', { wave: snap.wave }, `WAVE ${snap.wave} ENGAGED`),
          subtitle: t(
            'uiHud.siegeCue.waveEngagedSub',
            { faction: fShort, threat: threatLabel.toLowerCase(), sector: portalsLabel },
            `${fShort} ${threatLabel.toLowerCase()} breaching sector ${portalsLabel}.`
          ),
          severity: 'alert',
          durationMs: 2800,
          captions: captionsEnabled,
        });
        hooks.onAlert?.(localFaction);
        hooks.onRadarPing?.('attack', localFaction);
        hooks.onCombatMusic?.(3.5, true);
      }
    }

    // 3. Dynamic Event Triggered
    const ev = snap.lastEvent;
    const evKey = ev ? `${ev.wave}:${ev.type}:${ev.time}` : '';
    if (ev && evKey && evKey !== this._lastEventKey) {
      const eventMeta: Record<
        string,
        { title: string; subtitle: string; tone: string; sfx: string; sev: 'normal' | 'alert' | 'critical' }
      > = {
        meteor_shower: {
          title: t('sim.disaster.meteor_shower.label'),
          subtitle: t('sim.disaster.meteor_shower.subtitle'),
          tone: 'alert',
          sfx: 'ion_thunder',
          sev: 'critical',
        },
        gravity_vortex: {
          title: t('sim.disaster.gravity_vortex.label'),
          subtitle: t('sim.disaster.gravity_vortex.subtitle'),
          tone: 'alert',
          sfx: 'ion_thunder',
          sev: 'critical',
        },
        ion_storm: {
          title: t('uiHud.siegeCue.event.ionStormTitle', undefined, '⚡ ION STORM SURGE — [B] JUMP'),
          subtitle: t('uiHud.siegeCue.event.ionStormSub', undefined, 'Electromagnetic storm sweeping ingress sector.'),
          tone: 'alert',
          sfx: 'ion_thunder',
          sev: 'critical',
        },
        acid_surge: {
          title: t('uiHud.siegeCue.event.acidSurgeTitle', undefined, '⚠ ACID SEEP SURGE — [B] JUMP'),
          subtitle: t(
            'uiHud.siegeCue.event.acidSurgeSub',
            undefined,
            'Corrosive fissure erupting across perimeter lanes.'
          ),
          tone: 'alert',
          sfx: 'acid_surge',
          sev: 'critical',
        },
        orbital_crash: {
          title: t('uiHud.siegeCue.event.orbitalCrashTitle', undefined, '☄ ORBITAL DERELICT CRASH — [B] JUMP'),
          subtitle: t(
            'uiHud.siegeCue.event.orbitalCrashSub',
            undefined,
            'Debris impact vector tracked in outer sector.'
          ),
          tone: 'alert',
          sfx: 'orbital_reentry',
          sev: 'critical',
        },
        orbital_supply_drop: {
          title: t('uiHud.siegeCue.event.supplyDropTitle', undefined, '◈ ORBITAL SUPPLY POD — [B] JUMP'),
          subtitle: t('uiHud.siegeCue.event.supplyDropSub', undefined, 'Lull resupply pod dropped in contested ring.'),
          tone: 'amber',
          sfx: 'cache_pickup',
          sev: 'normal',
        },
        guarded_vault: {
          title: t('uiHud.siegeCue.event.guardedVaultTitle', undefined, '◆ GUARDED VAULT OBJECTIVE — [B] JUMP'),
          subtitle: t('uiHud.siegeCue.event.guardedVaultSub', undefined, 'Corporate vault security locks disengaged.'),
          tone: 'amber',
          sfx: 'relic_alert',
          sev: 'alert',
        },
      };
      const meta = eventMeta[ev.type] || {
        title: t('uiHud.siegeCue.event.defaultTitle', undefined, '⚡ SECTOR EVENT — [B] JUMP'),
        subtitle: t('uiHud.siegeCue.event.defaultSub', undefined, 'Battlefield anomaly detected.'),
        tone: 'warning',
        sfx: 'relic_alert',
        sev: 'alert' as const,
      };
      hooks.onToast?.(meta.title, meta.subtitle, meta.tone, 7000, {
        family: 'wave_event',
        x: ev.x,
        z: ev.z,
        severity: 4,
        jump: true,
      });
      hooks.onHoloComms?.({
        cue: 'wave_event',
        faction: localFaction,
        title: meta.title.replace(/\s*[—-]+\s*\[B\]\s*[^\s—-]+\s*$/iu, ''),
        subtitle: meta.subtitle,
        severity: meta.sev,
        durationMs: 2800,
        captions: captionsEnabled,
      });
      hooks.onExpansionSfx?.(meta.sfx, { wx: ev.x, wz: ev.z, faction: localFaction });
      hooks.onRadarPing?.(meta.sev === 'critical' ? 'superweapon' : 'enemy', localFaction);
    }

    // 4. Wave Cleared
    const cleared = snap.ledger?.wavesCleared ?? 0;
    if (cleared > this._lastWavesCleared) {
      const clearedScore = formatInteger(Math.max(0, Math.round(snap.score || 0)));
      hooks.onToast?.(
        t('uiHud.siegeCue.waveClearedToast', { wave: cleared }, `✓ WAVE ${cleared} CLEARED`),
        t('uiHud.wave.score', { score: clearedScore }, `SCORE ${clearedScore}`),
        'success',
        3800,
        { family: 'wave_cleared' }
      );
      hooks.onHoloComms?.({
        cue: 'wave_cleared',
        faction: localFaction,
        title: t('uiHud.siegeCue.waveNeutralizedTitle', { wave: cleared }, `WAVE ${cleared} NEUTRALIZED`),
        subtitle: t(
          'uiHud.siegeCue.waveNeutralizedSub',
          { score: clearedScore },
          `Hostile wave eliminated. Score: ${clearedScore}.`
        ),
        severity: 'normal',
        durationMs: 2600,
        captions: captionsEnabled,
      });
      hooks.onPromote?.(localFaction);
      hooks.onRadarPing?.('lock', localFaction);
    }

    this._lastWave = snap.wave || 0;
    this._lastPhase = snap.phase || 'grace';
    this._lastWavesCleared = cleared;
    this._lastEventKey = evKey;
  }
}

export interface DoomsdayCannonRowView {
  buildingId: number;
  index: number;
  status: 'ready' | 'charging' | 'offline' | 'constructing';
  timerText: string;
  cooldownRemaining: number;
  chargeProgress: number;
  revealed: boolean;
  canJump: boolean;
  x: number | null;
  z: number | null;
}

export interface DoomsdayWonderRowView {
  buildingId: number;
  stage: number;
  constructing: boolean;
  ascendanceActive: boolean;
  timerText: string;
  countdownRemaining: number;
  revealed: boolean;
  canJump: boolean;
  x: number | null;
  z: number | null;
}

export interface DoomsdayTeamRowView {
  team: number;
  faction: string;
  name: string;
  relation: 'self' | 'ally' | 'enemy' | 'observer';
  colorHex: string;
  defeated: boolean;
  lowPower: boolean;
  cannons: DoomsdayCannonRowView[];
  wonders: DoomsdayWonderRowView[];
  wonderStage: number;
  wonderCountdownRemaining: number | null;
  canJump: boolean;
  jumpX: number | null;
  jumpZ: number | null;
}

export interface DoomsdayStackViewState {
  visible: boolean;
  globalTelemetry: boolean;
  teams: DoomsdayTeamRowView[];
  pendingStrikeCount: number;
  wonderVictoryActive: boolean;
  wonderVictoryTeam: number;
  wonderVictoryTimeLeft: number;
  wonderVictoryText: string;
}

export function formatDoomsdayTimerMmSs(sec: number): string {
  return formatWaveTimerMmSs(sec);
}

function resolveDoomsdayTeamFog(sim: HudSimLike | null | undefined, playerTeam: number): Record<string, any> | null {
  if (!sim || playerTeam < 0) return null;
  if (typeof sim.getTeamFog === 'function') {
    return sim.getTeamFog(playerTeam) || null;
  }
  const lt = sim.localTeam ?? sim.playerTeam ?? 0;
  if (playerTeam === lt && sim.fog && typeof sim.fog === 'object') {
    return sim.fog as Record<string, any>;
  }
  return null;
}

function isDoomsdayAlly(sim: HudSimLike | null | undefined, viewerTeam: number, ownerTeam: number): boolean {
  if (viewerTeam < 0) return true;
  if (viewerTeam === ownerTeam) return true;
  if (typeof sim?.isAllyTeam === 'function') return Boolean(sim.isAllyTeam(viewerTeam, ownerTeam));
  const a = sim?.teams?.[viewerTeam]?.allianceTeam;
  const b = sim?.teams?.[ownerTeam]?.allianceTeam;
  return a !== undefined && b !== undefined && a === b;
}

export function resolveHudTeamColorHex(sim: HudSimLike | null | undefined, teamId: number): string {
  const teams = Array.isArray(sim?.teams) ? sim.teams : [];
  const teamObj = teams[teamId] || null;
  const defaultFaction = teamId === 1 ? 'glassbone' : teamId === 2 ? 'chitin' : 'ironbloom';
  const faction = (teamObj?.faction || defaultFaction) as FactionId;
  const isTwoPlayerDistinct =
    teams.length <= 2 &&
    (teams.length < 2 || (teams[0]?.faction || 'ironbloom') !== (teams[1]?.faction || 'glassbone'));
  if (getActiveColorblindMode() === 'normal' && isTwoPlayerDistinct && teamId <= 1) {
    return PALETTE.factions[faction]?.primaryHex || (teamId === 0 ? '#e25236' : '#2b9bf0');
  }
  return getTeamColor(teamObj?.colorIndex ?? teamId).primaryHex;
}

function resolveDoomsdayTeamColor(sim: HudSimLike | null | undefined, teamId: number): string {
  return resolveHudTeamColorHex(sim, teamId);
}

export function isDoomsdayBuildingRevealed(
  sim: HudSimLike | null | undefined,
  playerTeam: number,
  ownerTeam: number,
  revealedFlag: boolean | undefined,
  x: unknown,
  z: unknown,
  ignoreFog = false
): boolean {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return false;
  if (ignoreFog || playerTeam < 0) return true;
  if (isDoomsdayAlly(sim, playerTeam, ownerTeam)) return true;
  if (!revealedFlag) return false;
  const fog = resolveDoomsdayTeamFog(sim, playerTeam);
  if (fog && typeof fog.isWorldExplored === 'function') {
    return Boolean(fog.isWorldExplored(x, z));
  }
  return true;
}

export function getVisibleDoomsdayStrikes(
  sim: HudSimLike | null | undefined,
  playerTeam = 0,
  ignoreFog = false
): DoomsdayTelemetryStrike[] {
  if (!sim || sim.gameMode !== 'superweapon_race') return [];
  const viewerTeam = ignoreFog ? -1 : playerTeam;
  const doomsday = sim.doomsday as
    | {
        active?: boolean;
        getState?: (team: number) => DoomsdayTelemetryState | null | undefined;
        pendingStrikes?: DoomsdayTelemetryStrike[];
      }
    | null
    | undefined;
  if (!doomsday || doomsday.active === false) return [];
  const tel = typeof doomsday.getState === 'function' ? doomsday.getState(viewerTeam) : null;
  if (tel && tel.active === false) return [];
  const raw = Array.isArray(tel?.pendingStrikes)
    ? tel.pendingStrikes
    : Array.isArray(doomsday.pendingStrikes)
      ? doomsday.pendingStrikes
      : [];
  const out: DoomsdayTelemetryStrike[] = [];
  const fog = resolveDoomsdayTeamFog(sim, viewerTeam);
  const warnRadius = (POWERS.catalyst_strike?.radiusTiles ?? 3.75) * TILE_SIZE + 8.0;
  const warnSq = warnRadius * warnRadius;

  for (let i = 0; i < raw.length; i++) {
    const s = raw[i];
    if (!s || !(s.delayRemaining > 0)) continue;
    const sx = s.x;
    const sz = s.z;
    if (typeof sx !== 'number' || typeof sz !== 'number' || !Number.isFinite(sx) || !Number.isFinite(sz)) {
      continue;
    }
    let revealed = true;
    if (!ignoreFog && viewerTeam >= 0 && !isDoomsdayAlly(sim, viewerTeam, s.team)) {
      if (s.revealed === false) {
        revealed = false;
      } else if (s.revealed === undefined) {
        revealed = Boolean(fog?.isWorldExplored?.(sx, sz));
        if (!revealed) {
          for (const b of sim.buildings || []) {
            if (!b || b.hp <= 0 || !isDoomsdayAlly(sim, viewerTeam, b.team)) continue;
            const dx = (b.x ?? 0) - sx;
            const dz = (b.z ?? 0) - sz;
            if (dx * dx + dz * dz <= warnSq) {
              revealed = true;
              break;
            }
          }
        }
        if (!revealed) {
          for (const u of sim.units || []) {
            if (!u || u.hp <= 0 || !isDoomsdayAlly(sim, viewerTeam, u.team)) continue;
            const dx = (u.x ?? 0) - sx;
            const dz = (u.z ?? 0) - sz;
            if (dx * dx + dz * dz <= warnSq) {
              revealed = true;
              break;
            }
          }
        }
      }
    }
    if (!revealed) continue;
    out.push({
      ...s,
      revealed: true,
      x: sx,
      z: sz,
    });
  }
  return out;
}

/**
 * Computes the presentation state for the Doomsday Protocol Top-Right Global Countdown Stack (#206).
 * Strictly enforces Zero-Cheat Fog of War: unrevealed enemy buildings carry `revealed: false` and `null` coordinates.
 */
export function getDoomsdayStackViewState(
  sim: HudSimLike | null | undefined,
  playerTeam = 0,
  ignoreFog = false,
  isObserver = false
): DoomsdayStackViewState {
  const empty: DoomsdayStackViewState = {
    visible: false,
    globalTelemetry: false,
    teams: [],
    pendingStrikeCount: 0,
    wonderVictoryActive: false,
    wonderVictoryTeam: -1,
    wonderVictoryTimeLeft: 0,
    wonderVictoryText: '',
  };
  if (!sim || sim.gameMode !== 'superweapon_race') return empty;
  const viewerTeam = ignoreFog ? -1 : playerTeam;
  const doomsday = sim.doomsday as
    | { active?: boolean; getState?: (team: number) => DoomsdayTelemetryState | null | undefined }
    | null
    | undefined;
  const tel = typeof doomsday?.getState === 'function' ? doomsday.getState(viewerTeam) : null;
  if (!tel || tel.active === false) return empty;

  const teamsOut: DoomsdayTeamRowView[] = [];
  const rawTeams = Array.isArray(tel.teams) ? tel.teams : [];

  for (let i = 0; i < rawTeams.length; i++) {
    const tm = rawTeams[i];
    if (!tm) continue;
    const relation: DoomsdayTeamRowView['relation'] =
      isObserver || viewerTeam < 0
        ? 'observer'
        : tm.team === viewerTeam
          ? 'self'
          : isDoomsdayAlly(sim, viewerTeam, tm.team)
            ? 'ally'
            : 'enemy';
    const fShort = tm.faction
      ? getLocalizedFactionShort(tm.faction)
      : FACTIONS[(tm.faction || 'ironbloom') as FactionId]?.shortName || String(tm.faction || 'AI').toUpperCase();
    const baseName =
      relation === 'self'
        ? t('uiHud.doomsday.teamSelf', { faction: fShort }, `YOU · ${fShort}`)
        : relation === 'ally'
          ? t('uiHud.doomsday.teamAlly', { faction: fShort }, `ALLY · ${fShort}`)
          : `${(tm.name || `P${tm.team + 1}`).toUpperCase()} · ${fShort}`;

    const cannons: DoomsdayCannonRowView[] = [];
    const rawCannons = Array.isArray(tm.cannons) ? tm.cannons : [];
    for (let cIdx = 0; cIdx < rawCannons.length; cIdx++) {
      const c = rawCannons[cIdx];
      if (!c) continue;
      const revealed = isDoomsdayBuildingRevealed(sim, viewerTeam, tm.team, c.revealed, c.x, c.z, ignoreFog);
      const timerText =
        c.status === 'constructing'
          ? `${Math.round(clamp(c.buildProgress || 0, 0, 1) * 100)}%`
          : c.status === 'offline'
            ? t('uiHud.doomsday.statusOffline', undefined, 'OFFLINE')
            : c.status === 'ready'
              ? t('uiHud.doomsday.statusReady', undefined, 'READY')
              : formatDoomsdayTimerMmSs(c.cooldownRemaining);
      cannons.push({
        buildingId: c.buildingId,
        index: cIdx + 1,
        status: c.status,
        timerText,
        cooldownRemaining: c.cooldownRemaining,
        chargeProgress: c.chargeProgress,
        revealed,
        canJump: revealed,
        x: revealed ? (c.x as number) : null,
        z: revealed ? (c.z as number) : null,
      });
    }

    const wonders: DoomsdayWonderRowView[] = [];
    const rawWonders = Array.isArray(tm.wonders) ? tm.wonders : [];
    for (let wIdx = 0; wIdx < rawWonders.length; wIdx++) {
      const w = rawWonders[wIdx];
      if (!w) continue;
      const revealed = isDoomsdayBuildingRevealed(sim, viewerTeam, tm.team, w.revealed, w.x, w.z, ignoreFog);
      const timerText = w.constructing
        ? t(
            'uiHud.doomsday.wonderBuildPct',
            { pct: Math.round(clamp(w.buildProgress || 0, 0, 1) * 100) },
            `BUILD ${Math.round(clamp(w.buildProgress || 0, 0, 1) * 100)}%`
          )
        : w.ascendanceActive
          ? `3/3 · ${formatDoomsdayTimerMmSs(w.countdownRemaining)}`
          : t('uiHud.doomsday.wonderStageShort', { stage: w.stage }, `STG ${w.stage}/3`);
      wonders.push({
        buildingId: w.buildingId,
        stage: w.stage,
        constructing: Boolean(w.constructing),
        ascendanceActive: Boolean(w.ascendanceActive),
        timerText,
        countdownRemaining: w.countdownRemaining,
        revealed,
        canJump: revealed,
        x: revealed ? (w.x as number) : null,
        z: revealed ? (w.z as number) : null,
      });
    }

    const jumpTarget =
      wonders.find((w) => w.ascendanceActive && w.canJump) ||
      cannons.find((c) => c.status === 'ready' && c.canJump) ||
      cannons.find((c) => c.canJump) ||
      wonders.find((w) => w.canJump) ||
      null;

    teamsOut.push({
      team: tm.team,
      faction: tm.faction,
      name: baseName,
      relation,
      colorHex: resolveDoomsdayTeamColor(sim, tm.team),
      defeated: Boolean(tm.defeated),
      lowPower: Boolean(tm.lowPower),
      cannons,
      wonders,
      wonderStage: tm.wonderStage || 0,
      wonderCountdownRemaining: tm.wonderCountdownRemaining ?? null,
      canJump: Boolean(jumpTarget),
      jumpX: jumpTarget ? jumpTarget.x : null,
      jumpZ: jumpTarget ? jumpTarget.z : null,
    });
  }

  const visibleStrikes = getVisibleDoomsdayStrikes(sim, playerTeam, ignoreFog);
  const wv = tel.wonderVictory;
  const wonderVictoryActive = Boolean(wv?.active);
  const wonderVictoryTimeLeft = wonderVictoryActive ? Math.max(0, Number(wv?.timeLeft || 0)) : 0;

  return {
    visible: true,
    globalTelemetry: tel.globalTelemetry !== false,
    teams: teamsOut,
    pendingStrikeCount: visibleStrikes.length,
    wonderVictoryActive,
    wonderVictoryTeam: wv?.team ?? -1,
    wonderVictoryTimeLeft,
    wonderVictoryText: wonderVictoryActive ? formatDoomsdayTimerMmSs(wonderVictoryTimeLeft) : '',
  };
}

export type NomadicCaravanStatusKey = 'settled' | 'packing' | 'deploying' | 'transit' | 'eliminated';

export type NomadicTone = 'ok' | 'warn' | 'danger';

export interface NomadicCaravanViewState {
  visible: boolean;
  team: number;
  statusKey: NomadicCaravanStatusKey;
  statusText: string;
  footprintText: string;
  nonWallBuildings: number;
  buildingCap: number;
  integrityPct: number;
  integrityText: string;
  integrityTone: NomadicTone;
  reservePct: number;
  reserveText: string;
  reserveTone: NomadicTone;
  isLowReserve: boolean;
  actionKind: 'pack' | 'jump' | 'none';
  actionLabel: 'PACK' | 'JUMP' | 'LOST' | (string & {});
  targetId: number | null;
  targetKind: 'yard' | 'mcv' | null;
  targetX: number | null;
  targetZ: number | null;
  anchorKey: string;
  reserveRemaining: number;
  reserveBaseline: number;
}

/**
 * Computes the presentation state for the Nomadic Protocol Topbar Caravan Integrity
 * & Local Reserve Meter (#203). Returns `visible: false` outside Nomadic Protocol.
 */
export function getNomadicCaravanViewState(
  sim: HudSimLike | null | undefined,
  playerTeam = 0,
  _ignoreFog = false,
  prevPeakBaseline = 0
): NomadicCaravanViewState {
  const empty: NomadicCaravanViewState = {
    visible: false,
    team: playerTeam,
    statusKey: 'settled',
    statusText: t('uiHud.nomadic.yardTier', { tier: 1 }, 'YARD T1'),
    footprintText: t('uiHud.nomadic.footprint', { cur: 0, cap: 14 }, 'BLD 0/14'),
    nonWallBuildings: 0,
    buildingCap: 14,
    integrityPct: 100,
    integrityText: '100%',
    integrityTone: 'ok',
    reservePct: 100,
    reserveText: '100%',
    reserveTone: 'ok',
    isLowReserve: false,
    actionKind: 'none',
    actionLabel: t('uiHud.nomadic.actionJump', undefined, 'JUMP'),
    targetId: null,
    targetKind: null,
    targetX: null,
    targetZ: null,
    anchorKey: '',
    reserveRemaining: 0,
    reserveBaseline: 0,
  };
  const simAny = sim as Record<string, any> | null | undefined;
  const nomadic = simAny?.nomadic as
    | {
        active?: boolean;
        config?: Partial<NomadicConfig>;
        reserveScale?: number;
        activeOases?: NomadicOasisEntry[];
      }
    | null
    | undefined;
  if (!sim || (sim.gameMode !== 'nomadic_mcv' && !nomadic?.active)) {
    return empty;
  }

  const teamIdx = playerTeam >= 0 ? playerTeam : 0;
  const cfg = normalizeNomadicConfig(nomadic?.config || (simAny?.nomadicConfig as Partial<NomadicConfig> | undefined));
  const reserveScale =
    typeof nomadic?.reserveScale === 'number' && Number.isFinite(nomadic.reserveScale)
      ? nomadic.reserveScale
      : getNomadicReserveScale(cfg.depletionRate);

  let nonWallBuildings = 0;
  let primaryYard: Record<string, any> | null = null;
  let totalAssetHp = 0;
  let totalAssetMaxHp = 0;

  for (const b of (sim.buildings || []) as Array<Record<string, any>>) {
    if (!b || b.dead || !(b.hp > 0) || b.team !== teamIdx) continue;
    if (!BUILDINGS[b.type]?.isWall) nonWallBuildings++;
    if (b.type === 'yard') {
      totalAssetHp += Math.max(0, b.hp || 0);
      totalAssetMaxHp += Math.max(1, b.maxHp || BUILDINGS.yard?.hp || 1800);
      if (!primaryYard || (primaryYard.packing && !b.packing)) {
        primaryYard = b;
      }
    }
  }

  let primaryMcv: Record<string, any> | null = null;
  for (const u of (sim.units || []) as Array<Record<string, any>>) {
    if (!u || u.dead || !(u.hp > 0) || u.team !== teamIdx) continue;
    if (u.type === 'mcv' || UNITS[u.type]?.isMcv) {
      totalAssetHp += Math.max(0, u.hp || 0);
      totalAssetMaxHp += Math.max(1, u.maxHp || UNITS.mcv?.hp || 1000);
      if (!primaryMcv) primaryMcv = u;
    }
  }

  const teamDefeated = Boolean(sim.teams?.[teamIdx]?.defeated);
  let statusKey: NomadicCaravanStatusKey = 'eliminated';
  let statusText = t('uiHud.nomadic.mcvLost', undefined, 'MCV LOST');
  let targetId: number | null = null;
  let targetKind: 'yard' | 'mcv' | null = null;
  let targetX: number | null = null;
  let targetZ: number | null = null;
  let actionKind: 'pack' | 'jump' | 'none' = 'none';
  let actionLabel: NomadicCaravanViewState['actionLabel'] = t('uiHud.nomadic.actionLost', undefined, 'LOST');

  if (primaryYard && !teamDefeated) {
    targetId = primaryYard.id ?? null;
    targetKind = 'yard';
    targetX = Number.isFinite(primaryYard.x) ? primaryYard.x : null;
    targetZ = Number.isFinite(primaryYard.z) ? primaryYard.z : null;
    const tier = Math.max(1, Math.min(4, Number(primaryYard.yardTier) || 1));
    if (primaryYard.packing) {
      statusKey = 'packing';
      const pPct = Math.round(clamp(primaryYard.packProgress || 0, 0, 1) * 100);
      statusText = t('uiHud.nomadic.packing', { pct: pPct }, `PACKING ${pPct}%`);
      actionKind = 'jump';
      actionLabel = t('uiHud.nomadic.actionJump', undefined, 'JUMP');
    } else if ((primaryYard.buildProgress ?? 1) < 1) {
      statusKey = 'deploying';
      const dPct = Math.round(clamp(primaryYard.buildProgress || 0, 0, 1) * 100);
      statusText = t('uiHud.nomadic.deploying', { pct: dPct }, `DEPLOYING ${dPct}%`);
      actionKind = 'jump';
      actionLabel = t('uiHud.nomadic.actionJump', undefined, 'JUMP');
    } else {
      statusKey = 'settled';
      statusText = t('uiHud.nomadic.yardTier', { tier }, `YARD T${tier}`);
      actionKind = playerTeam >= 0 ? 'pack' : 'jump';
      actionLabel =
        playerTeam >= 0
          ? t('uiHud.nomadic.actionPack', undefined, 'PACK')
          : t('uiHud.nomadic.actionJump', undefined, 'JUMP');
    }
  } else if (primaryMcv && !teamDefeated) {
    statusKey = 'transit';
    const tier = Math.max(1, Math.min(4, Number(primaryMcv.yardTier) || 1));
    statusText =
      tier > 1
        ? t('uiHud.nomadic.mcvTierTransit', { tier }, `MCV T${tier} TRANSIT`)
        : t('uiHud.nomadic.mcvTransit', undefined, 'MCV TRANSIT');
    targetId = primaryMcv.id ?? null;
    targetKind = 'mcv';
    targetX = Number.isFinite(primaryMcv.x) ? primaryMcv.x : null;
    targetZ = Number.isFinite(primaryMcv.z) ? primaryMcv.z : null;
    actionKind = 'jump';
    actionLabel = t('uiHud.nomadic.actionJump', undefined, 'JUMP');
  }

  const integrityPct =
    totalAssetMaxHp > 0 && !teamDefeated ? clamp(Math.round((totalAssetHp / totalAssetMaxHp) * 100), 0, 100) : 0;
  const integrityTone: NomadicTone =
    statusKey === 'eliminated' || integrityPct <= 30
      ? 'danger'
      : integrityPct < 65 || statusKey === 'transit'
        ? 'warn'
        : 'ok';

  // Compute Local Reserve % around the primary Yard/MCV (Vitrix crystals + Seep reserves + Scrap fields)
  const anchor = primaryYard || primaryMcv;
  const anchorKey =
    anchor && Number.isFinite(anchor.x) && Number.isFinite(anchor.z)
      ? `${Math.round(anchor.x)}:${Math.round(anchor.z)}`
      : '';
  let reserveRemaining = 0;
  let reserveBaseline = 0;

  if (anchor && Number.isFinite(anchor.x) && Number.isFinite(anchor.z)) {
    const hx = anchor.x as number;
    const hz = anchor.z as number;
    const vitrixRadius = 38;
    const scrapRadius = 46;
    const activeOases = nomadic?.activeOases || [];
    const { vitrixRemaining, vitrixBaseline, seepRemaining, seepBaseline, scrapRemaining, scrapBaseline } =
      computeNomadicReserveMetrics(simAny || {}, hx, hz, vitrixRadius, scrapRadius, reserveScale, activeOases);

    reserveRemaining = vitrixRemaining + seepRemaining + scrapRemaining * 0.5;
    reserveBaseline = Math.max(
      vitrixBaseline + seepBaseline + scrapBaseline * 0.5,
      reserveRemaining,
      prevPeakBaseline || 0
    );
  }

  const reservePct = reserveBaseline > 0 ? clamp(Math.round((reserveRemaining / reserveBaseline) * 100), 0, 100) : 0;
  const reserveTone: NomadicTone = reservePct <= 10 ? 'danger' : reservePct < 20 ? 'warn' : 'ok';
  const isLowReserve = reservePct < 20;

  return {
    visible: true,
    team: teamIdx,
    statusKey,
    statusText,
    footprintText: t(
      'uiHud.nomadic.footprint',
      { cur: nonWallBuildings, cap: cfg.buildingCap },
      `BLD ${nonWallBuildings}/${cfg.buildingCap}`
    ),
    nonWallBuildings,
    buildingCap: cfg.buildingCap,
    integrityPct,
    integrityText: `${integrityPct}%`,
    integrityTone,
    reservePct,
    reserveText: `${reservePct}%`,
    reserveTone,
    isLowReserve,
    actionKind,
    actionLabel,
    targetId,
    targetKind,
    targetX,
    targetZ,
    anchorKey,
    reserveRemaining,
    reserveBaseline,
  };
}

export type MonolithPhaseBadgeLabel = 'HOLDOUT' | 'OUTER BAILEY' | 'INNER KEEP' | 'BREACHED' | 'RELIEF' | (string & {});

export interface MonolithSiegeViewState {
  visible: boolean;
  role: SiegeRole | 'observer';
  roleText: 'DEFENDER' | 'ATTACKER' | 'OBSERVER' | (string & {});
  phase: CitadelBreachPhase;
  phaseKey: CitadelBreachPhase | 'relief';
  phaseText: MonolithPhaseBadgeLabel;
  clockRemainingSec: number;
  siegeDurationSec: number;
  timerText: string;
  clockFillPct: number;
  outerPct: number;
  outerText: string;
  keepPct: number;
  keepText: string;
  totalPct: number;
  citadelRevealed: boolean;
  targetX: number | null;
  targetZ: number | null;
}

/**
 * Computes presentation state for the Monolith Siege Topbar Siege Clock & Citadel Integrity Pill (#198).
 * Strictly enforces Fog of War on camera-jump coordinates (`targetX` / `targetZ`) for Attackers.
 */
export function getMonolithSiegeViewState(
  sim: HudSimLike | null | undefined,
  playerTeam = 0,
  ignoreFog = false
): MonolithSiegeViewState {
  const empty: MonolithSiegeViewState = {
    visible: false,
    role: 'defender',
    roleText: t('uiHud.monolith.role.defender', undefined, 'DEFENDER'),
    phase: 'intact',
    phaseKey: 'intact',
    phaseText: t('uiHud.monolith.phase.holdout', undefined, 'HOLDOUT'),
    clockRemainingSec: 0,
    siegeDurationSec: 1200,
    timerText: '20:00',
    clockFillPct: 100,
    outerPct: 100,
    outerText: '100%',
    keepPct: 100,
    keepText: '100%',
    totalPct: 100,
    citadelRevealed: false,
    targetX: null,
    targetZ: null,
  };
  const simAny = sim as Record<string, any> | null | undefined;
  const ms = simAny?.monolithSiege as
    | {
        active?: boolean;
        getState?: () => MonolithSiegeState;
        clockRemainingSec?: number;
        siegeDurationSec?: number;
        reliefArrived?: boolean;
        citadelCenter?: { tx: number; tz: number; x: number; z: number } | null;
        computeIntegrity?: () => MonolithSiegeState['integrity'];
      }
    | null
    | undefined;
  if (!sim || (sim.gameMode !== 'monolith_siege' && !ms?.active)) {
    return empty;
  }

  const msState: Partial<MonolithSiegeState> | null =
    typeof ms?.getState === 'function' ? ms.getState() : (ms as Partial<MonolithSiegeState> | null);
  const integrity = msState?.integrity || (typeof ms?.computeIntegrity === 'function' ? ms.computeIntegrity() : null);

  const isObserver = playerTeam < 0;
  const teamRoleRaw = !isObserver
    ? (sim.teams?.[playerTeam] as { siegeRole?: SiegeRole } | undefined)?.siegeRole
    : undefined;
  const role: SiegeRole | 'observer' = isObserver ? 'observer' : teamRoleRaw === 'attacker' ? 'attacker' : 'defender';
  const roleText: MonolithSiegeViewState['roleText'] =
    role === 'observer'
      ? t('uiHud.monolith.role.observer', undefined, 'OBSERVER')
      : role === 'attacker'
        ? t('uiHud.monolith.role.attacker', undefined, 'ATTACKER')
        : t('uiHud.monolith.role.defender', undefined, 'DEFENDER');

  const siegeDurationSec = Math.max(60, Number(msState?.siegeDurationSec ?? ms?.siegeDurationSec) || 1200);
  const clockRemainingSec = Math.max(
    0,
    Number(msState?.clockRemainingSec ?? ms?.clockRemainingSec ?? siegeDurationSec)
  );
  const reliefArrived = Boolean(msState?.reliefArrived ?? ms?.reliefArrived) || clockRemainingSec <= 0;
  const phase: CitadelBreachPhase = integrity?.phase || 'intact';
  const phaseKey: CitadelBreachPhase | 'relief' = reliefArrived ? 'relief' : phase;
  const phaseText: MonolithPhaseBadgeLabel = reliefArrived
    ? t('uiHud.monolith.phase.relief', undefined, 'RELIEF')
    : phase === 'collapsed'
      ? t('uiHud.monolith.phase.breached', undefined, 'BREACHED')
      : phase === 'inner_keep'
        ? t('uiHud.monolith.phase.innerKeep', undefined, 'INNER KEEP')
        : phase === 'outer_bailey'
          ? t('uiHud.monolith.phase.outerBailey', undefined, 'OUTER BAILEY')
          : t('uiHud.monolith.phase.holdout', undefined, 'HOLDOUT');

  const clockFillPct = clamp(Math.round((clockRemainingSec / siegeDurationSec) * 100), 0, 100);
  const outerPct = clamp(Math.round((integrity?.outerBaileyPct ?? 1) * 100), 0, 100);
  const keepPct = clamp(Math.round((integrity?.innerKeepPct ?? 1) * 100), 0, 100);
  const totalPct = clamp(Math.round((integrity?.totalPct ?? 1) * 100), 0, 100);

  const cc = msState?.citadelCenter ?? ms?.citadelCenter ?? null;
  let citadelRevealed = Boolean(ignoreFog || isObserver || role === 'defender');
  if (!citadelRevealed && cc) {
    const teamFog = (simAny?.teamFogs?.[playerTeam]?.grid ||
      (simAny?.fog as { grid?: Uint8Array } | undefined)?.grid) as Uint8Array | undefined;
    if (teamFog && teamFog.length >= MAP_SIZE * MAP_SIZE) {
      const tx = clamp(Math.floor(cc.tx), 0, MAP_SIZE - 1);
      const tz = clamp(Math.floor(cc.tz), 0, MAP_SIZE - 1);
      citadelRevealed = (teamFog[tz * MAP_SIZE + tx] ?? 0) >= 1;
    }
  }

  return {
    visible: true,
    role,
    roleText,
    phase,
    phaseKey,
    phaseText,
    clockRemainingSec,
    siegeDurationSec,
    timerText: formatWaveTimerMmSs(clockRemainingSec),
    clockFillPct,
    outerPct,
    outerText: `${outerPct}%`,
    keepPct,
    keepText: `${keepPct}%`,
    totalPct,
    citadelRevealed,
    targetX: citadelRevealed && cc && Number.isFinite(cc.x) ? cc.x : null,
    targetZ: citadelRevealed && cc && Number.isFinite(cc.z) ? cc.z : null,
  };
}

export interface GauntletObjectiveViewItem {
  id: string;
  label: string;
  priority: 'primary' | 'secondary';
  kind: string;
  completed: boolean;
  progressText: string;
  x: number | null;
  z: number | null;
  canJump: boolean;
}

export interface GauntletCheckpointViewItem {
  id: string;
  label: string;
  reached: boolean;
  x: number | null;
  z: number | null;
  canJump: boolean;
}

export interface GauntletSquadMemberView {
  id: number;
  type: string;
  name: string;
  roleTag: string;
  hp: number;
  maxHp: number;
  hpPct: number;
  hpTone: 'ok' | 'warn' | 'crit';
  selected: boolean;
  statusTags: string[];
  x: number;
  z: number;
  team: number;
}

export interface GauntletHudViewState {
  visible: boolean;
  operationId: string;
  operationName: string;
  loadoutLabel: string;
  difficultyLabel: string;
  clockText: string;
  medalPace: GauntletMedal;
  medalLabel: string;
  skydropReady: number;
  skydropText: string;
  squadAlive: number;
  squadInitial: number;
  preservationPct: number;
  primaryCompleted: number;
  primaryTotal: number;
  secondaryCompleted: number;
  secondaryTotal: number;
  alertedSectors: number;
  objectives: GauntletObjectiveViewItem[];
  checkpoints: GauntletCheckpointViewItem[];
  squad: GauntletSquadMemberView[];
}

const GAUNTLET_DIFFICULTY_LABELS: Record<string, string> = {
  standard: 'Standard',
  hard: 'Hard',
  brutal: 'Brutal',
};

function getGauntletUnitRoleRank(type: string): { rank: number; tag: string } {
  if (type === 'engineer') return { rank: 0, tag: t('uiHud.gauntlet.role.sapper', undefined, 'SAPPER') };
  if (type === 'towrig') return { rank: 0, tag: t('uiHud.gauntlet.role.towrig', undefined, 'TOW-RIG') };
  if (type === 'emp_truck') return { rank: 0, tag: t('uiHud.gauntlet.role.emp', undefined, 'EMP') };
  if (type === 'scout') return { rank: 1, tag: t('uiHud.gauntlet.role.recon', undefined, 'RECON') };
  if (type === 'skimmer') return { rank: 1, tag: t('uiHud.gauntlet.role.skim', undefined, 'SKIM') };
  if (type === 'apc') return { rank: 2, tag: t('uiHud.gauntlet.role.apc', undefined, 'APC') };
  if (UNITS[type]?.category === 'vehicle') return { rank: 2, tag: t('uiHud.gauntlet.role.armor', undefined, 'ARMOR') };
  return { rank: 2, tag: t('uiHud.gauntlet.role.squad', undefined, 'SQUAD') };
}

/**
 * Pure presentation model for the Tactical Gauntlet RTT HUD (#213):
 * Objectives & live Medal pace + Checkpoints + Squad Health Roster (Sappers & Tow-Rigs first).
 */
export function getGauntletHudViewState(
  sim: HudSimLike | null | undefined,
  playerTeam = 0,
  selectedIds: ReadonlyArray<number> = [],
  ignoreFog = false
): GauntletHudViewState {
  const empty: GauntletHudViewState = {
    visible: false,
    operationId: 'gauntlet_blackout',
    operationName: t('uiHud.gauntlet.defaultOp', undefined, 'BLACKOUT'),
    loadoutLabel: t('uiHud.gauntlet.defaultLoadout', undefined, 'Combined-Arms'),
    difficultyLabel: t('modes.siege.difficulty.standard.label', undefined, 'Standard'),
    clockText: '00:00',
    medalPace: 'gold',
    medalLabel: t('uiHud.gauntlet.medalPace.gold', undefined, 'GOLD PACE'),
    skydropReady: 0,
    skydropText: '',
    squadAlive: 0,
    squadInitial: 0,
    preservationPct: 100,
    primaryCompleted: 0,
    primaryTotal: 0,
    secondaryCompleted: 0,
    secondaryTotal: 0,
    alertedSectors: 0,
    objectives: [],
    checkpoints: [],
    squad: [],
  };
  const simAny = sim as Record<string, any> | null | undefined;
  const resolvedTg = resolveTacticalGauntletContext(simAny);
  if (!sim || !resolvedTg) {
    return empty;
  }
  const { tg, tgState } = resolvedTg;
  const cfg = normalizeGauntletConfig(tgState.config ?? simAny?.gauntletConfig);
  const opMeta = MAPS[cfg.operationId];
  const fallbackOpName = String(opMeta?.shortName || opMeta?.name || cfg.operationId).toUpperCase();
  const operationName = t(`maps.${cfg.operationId}.shortName`, undefined, fallbackOpName).toUpperCase();
  const loadoutSpec = getGauntletLoadoutSpec(cfg.loadout);
  const loadoutLabel = t(`modes.gauntlet.loadout.${cfg.loadout}.name`, undefined, loadoutSpec.name);
  const difficultyFallback = GAUNTLET_DIFFICULTY_LABELS[cfg.difficulty] || 'Standard';
  const difficultyLabel = t(`modes.siege.difficulty.${cfg.difficulty}.label`, undefined, difficultyFallback);
  const elapsedSec = Math.max(0, Number(tgState.elapsedSec ?? sim.time) || 0);

  const isObserver = playerTeam < 0;
  const teamFog = (
    !ignoreFog && !isObserver
      ? simAny?.teamFogs?.[playerTeam]?.grid || (simAny?.fog as { grid?: Uint8Array } | undefined)?.grid
      : null
  ) as Uint8Array | null | undefined;
  const isExplored = (wx: number, wz: number): boolean => {
    if (ignoreFog || isObserver || !teamFog || teamFog.length < MAP_SIZE * MAP_SIZE) return true;
    const tx = clamp(Math.floor(wx / TILE_SIZE), 0, MAP_SIZE - 1);
    const tz = clamp(Math.floor(wz / TILE_SIZE), 0, MAP_SIZE - 1);
    return (teamFog[tz * MAP_SIZE + tx] ?? 0) >= 1;
  };
  const isVisible = (wx: number, wz: number): boolean => {
    if (ignoreFog || isObserver || !teamFog || teamFog.length < MAP_SIZE * MAP_SIZE) return true;
    const tx = clamp(Math.floor(wx / TILE_SIZE), 0, MAP_SIZE - 1);
    const tz = clamp(Math.floor(wz / TILE_SIZE), 0, MAP_SIZE - 1);
    return (teamFog[tz * MAP_SIZE + tx] ?? 0) >= 2;
  };

  const rawObjectives: GauntletObjective[] = Array.isArray(tgState.objectives) ? tgState.objectives : [];
  const objectives: GauntletObjectiveViewItem[] = rawObjectives.map((o) => {
    const { x: ox, z: oz, hasCoords } = resolveGauntletPointCoords(o);
    const req = Math.max(1, Number(o.target ?? o.targetCount) || 1);
    const cur = Math.max(0, Math.min(req, Number(o.current ?? o.progress) || 0));
    const progressText = o.completed
      ? t('uiHud.gauntlet.objDone', undefined, 'DONE')
      : req > 1
        ? `${cur}/${req}`
        : t('uiHud.gauntlet.objActive', undefined, 'ACTIVE');
    return {
      id: o.id,
      label: formatGauntletObjectiveLabel(o),
      priority: o.priority === 'secondary' ? 'secondary' : 'primary',
      kind: o.kind,
      completed: Boolean(o.completed),
      progressText,
      x: hasCoords ? ox : null,
      z: hasCoords ? oz : null,
      canJump: hasCoords,
    };
  });

  const rawCheckpoints: GauntletCheckpoint[] = Array.isArray(tgState.checkpoints) ? tgState.checkpoints : [];
  const checkpoints: GauntletCheckpointViewItem[] = rawCheckpoints.map((c) => {
    const { x: cx, z: cz, hasCoords } = resolveGauntletPointCoords(c);
    return {
      id: c.id,
      label: formatGauntletCheckpointLabel({ id: c.id, label: c.label || c.id.toUpperCase() }),
      reached: Boolean(c.reached),
      x: hasCoords ? cx : null,
      z: hasCoords ? cz : null,
      canJump: hasCoords && (Boolean(c.reached) || isExplored(cx, cz)),
    };
  });

  const sectors: GauntletSectorSummary[] = typeof tg?.getAllSectors === 'function' ? tg.getAllSectors() : [];
  let alertedSectors = 0;
  for (const sec of sectors) {
    if (sec && (sec.alarmState === 'alarmed' || sec.alarmState === 'alerting') && isVisible(sec.anchorX, sec.anchorZ)) {
      alertedSectors++;
    }
  }

  const { primaryList, secondaryList, primaryCompleted, secondaryCompleted } = tallyGauntletObjectives(objectives);

  const selectedSet = new Set(selectedIds);
  const playerTeamSet = new Set<number>();
  if (isObserver) {
    for (const t of sim.teams || []) {
      if (t && t.isHuman !== false && !t.isHostileTeam) playerTeamSet.add(Number(t.id ?? t.team ?? 0));
    }
  } else {
    playerTeamSet.add(playerTeam);
  }

  let squadAliveAll = 0;
  const squad: GauntletSquadMemberView[] = [];
  for (const u of sim.units || []) {
    if (!u || u.dead || u.hp <= 0 || !isGauntletCombatOrSpecialistUnit(u)) continue;
    const isAnyFriendly =
      (sim.teams?.[u.team] as { isHostileTeam?: boolean } | undefined)?.isHostileTeam === false ||
      (sim.teams?.[u.team] as { isHuman?: boolean } | undefined)?.isHuman === true ||
      u.team === playerTeam;
    if (isAnyFriendly) squadAliveAll++;
    if (!playerTeamSet.has(u.team)) continue;

    const maxHp = Math.max(1, Number(u.maxHp) || Number(UNITS[u.type]?.hp) || 100);
    const hp = Math.max(0, Math.round(Number(u.hp) || 0));
    const hpPct = clamp(Math.round((hp / maxHp) * 100), 0, 100);
    const hpTone: GauntletSquadMemberView['hpTone'] = hpPct >= 65 ? 'ok' : hpPct >= 30 ? 'warn' : 'crit';
    const facId = (sim.teams?.[u.team]?.faction as string | undefined) || 'ironbloom';
    const name = getDefShort(UNITS[u.type], facId) || String(u.type || 'UNIT').toUpperCase();
    const { tag: roleTag } = getGauntletUnitRoleRank(String(u.type || ''));
    const statusTags: string[] = [];
    if ((u.chillFactor || 0) > 0.08) statusTags.push(t('uiHud.gauntlet.status.chill', undefined, 'CHILL'));
    if ((u.empTimer || 0) > 0) statusTags.push(t('uiHud.gauntlet.status.emp', undefined, 'EMP'));
    if (u.stealthed || u.stealthActive) statusTags.push(t('uiHud.gauntlet.status.cloak', undefined, 'CLOAK'));
    if (u.towingId != null) statusTags.push(t('uiHud.gauntlet.status.tow', undefined, 'TOW'));
    if (u.inCoverField) statusTags.push(t('uiHud.gauntlet.status.cover', undefined, 'CVR'));

    squad.push({
      id: Number(u.id),
      type: String(u.type || ''),
      name,
      roleTag,
      hp,
      maxHp,
      hpPct,
      hpTone,
      selected: selectedSet.has(Number(u.id)),
      statusTags,
      x: Number(u.x) || 0,
      z: Number(u.z) || 0,
      team: Number(u.team) || 0,
    });
  }

  squad.sort((a, b) => {
    const ra = getGauntletUnitRoleRank(a.type).rank;
    const rb = getGauntletUnitRoleRank(b.type).rank;
    if (ra !== rb) return ra - rb;
    return a.id - b.id;
  });

  const squadInitial = Math.max(1, Number(tgState.initialSquadCount) || squadAliveAll || squad.length || 1);
  const squadAlive = Math.max(0, Number(tgState.aliveSquadCount ?? squadAliveAll));
  const preservationPct = clamp(Math.round((squadAlive / squadInitial) * 100), 0, 100);

  const medalEval = evaluateGauntletMedal({
    completionTimeSec: elapsedSec,
    squadInitial,
    squadAlive,
    secondaryCompleted,
    secondaryTotal: secondaryList.length,
    thresholds: cfg.medalThresholds,
  });

  const skydropReady = Math.max(0, Number(tgState.pendingSkydropCount) || 0);
  const skydropText =
    skydropReady > 0 ? t('uiHud.gauntlet.skydropCount', { count: skydropReady }, `DROP x${skydropReady}`) : '';

  return {
    visible: true,
    operationId: cfg.operationId,
    operationName,
    loadoutLabel,
    difficultyLabel,
    clockText: formatWaveTimerMmSs(elapsedSec),
    medalPace: medalEval.medal,
    medalLabel: t(`uiHud.gauntlet.medalPace.${medalEval.medal}`, undefined, `${medalEval.medal.toUpperCase()} PACE`),
    skydropReady,
    skydropText,
    squadAlive,
    squadInitial,
    preservationPct,
    primaryCompleted,
    primaryTotal: primaryList.length,
    secondaryCompleted,
    secondaryTotal: secondaryList.length,
    alertedSectors,
    objectives,
    checkpoints,
    squad,
  };
}

export interface DoomsdayCueHooks extends BaseModeCueHooks {
  onAnnouncement?: (cue: string, faction: string) => void;
}

/**
 * Tracks Doomsday Protocol announcements & launches (`doomsday_built`, `doomsday_ready`,
 * `doomsday_launch`, `wonder_stage`) and fires merged Alert Stack chips, Holo-Comms warnings,
 * and Web Audio sirens while enforcing strict Zero-Cheat Fog of War (#206).
 */
export class DoomsdayCueTracker {
  private _lastAnnSeq = 0;
  private _seenStrikeIds = new Set<number>();

  reset(): void {
    this._lastAnnSeq = 0;
    this._seenStrikeIds.clear();
  }

  seedFromSim(sim: HudSimLike | null | undefined): void {
    this.reset();
    if (!sim || sim.gameMode !== 'superweapon_race') return;
    const playerTeam = sim.localTeam ?? sim.playerTeam ?? 0;
    const tel = (
      sim.doomsday as { getState?: (team: number) => DoomsdayTelemetryState | null | undefined } | undefined
    )?.getState?.(playerTeam);
    if (!tel) return;
    for (const a of tel.announcements || []) {
      if (a && a.seq > this._lastAnnSeq) this._lastAnnSeq = a.seq;
    }
    for (const s of tel.pendingStrikes || []) {
      if (s && s.id) this._seenStrikeIds.add(s.id);
    }
  }

  update(
    sim: HudSimLike | null | undefined,
    {
      localFaction = 'ironbloom',
      captionsEnabled = true,
      ignoreFog = false,
      keybinds,
    }: { localFaction?: string; captionsEnabled?: boolean; ignoreFog?: boolean; keybinds?: Partial<KeybindMap> },
    hooks: DoomsdayCueHooks
  ): void {
    if (!sim || sim.gameMode !== 'superweapon_race' || sim.gameOver) return;
    const playerTeam = sim.localTeam ?? sim.playerTeam ?? 0;
    const viewerTeam = ignoreFog ? -1 : playerTeam;
    const tel = (
      sim.doomsday as { getState?: (team: number) => DoomsdayTelemetryState | null | undefined } | undefined
    )?.getState?.(viewerTeam);
    if (!tel || tel.active === false) return;

    const jumpKey = formatKeyCodeLabel(keybinds?.jumpAlert || DEFAULT_KEYBINDS.jumpAlert);
    const catKey = formatKeyCodeLabel(keybinds?.powerCatalyst || DEFAULT_KEYBINDS.powerCatalyst);
    const lockKey = formatKeyCodeLabel(keybinds?.compoundLockdown || DEFAULT_KEYBINDS.compoundLockdown);

    const anns: DoomsdayAnnouncement[] = Array.isArray(tel.announcements) ? tel.announcements : [];
    const strikes = getVisibleDoomsdayStrikes(sim, playerTeam, ignoreFog);

    for (let i = 0; i < anns.length; i++) {
      const ann = anns[i];
      if (!ann || ann.seq <= this._lastAnnSeq) continue;
      this._lastAnnSeq = ann.seq;

      const fac = ann.faction || localFaction;
      const teamLabel = (
        sim.teams?.[ann.team]?.name || t('uiHud.doomsday.teamFallback', { n: ann.team + 1 }, `TEAM ${ann.team + 1}`)
      ).toUpperCase();
      const swName = getDefName(BUILDINGS.superweapon, fac).toUpperCase();
      const catName = getDefName(POWERS.catalyst_strike, fac).toUpperCase();
      const wonderName = getDefShort(BUILDINGS.wonder, fac).toUpperCase();
      const isOwnOrAlly = isDoomsdayAlly(sim, viewerTeam, ann.team);

      if (ann.kind === 'doomsday_built') {
        const revealed = isDoomsdayBuildingRevealed(sim, viewerTeam, ann.team, ann.revealed, ann.x, ann.z, ignoreFog);
        const title = revealed
          ? t(
              'uiHud.doomsdayCue.builtJump',
              { team: teamLabel, weapon: swName, key: jumpKey },
              `${teamLabel}: ${swName} ONLINE — [${jumpKey}] JUMP`
            )
          : t('uiHud.doomsdayCue.built', { team: teamLabel, weapon: swName }, `${teamLabel}: ${swName} ONLINE`);
        const detail = revealed
          ? t('uiHud.doomsdayCue.telemetryLocked', undefined, 'Sector telemetry locked')
          : t('uiHud.doomsdayCue.unrevealedSector', undefined, 'Unrevealed sector (FoW)');
        hooks.onToast?.(title, detail, isOwnOrAlly ? 'info' : 'warning', 6500, {
          family: 'doomsday_built',
          ...(revealed ? { x: ann.x as number, z: ann.z as number, jump: true } : { jump: false }),
          severity: 3,
        });
        hooks.onHoloComms?.({
          cue: 'doomsday_built',
          faction: localFaction,
          title: t(
            'uiHud.doomsdayCue.builtHoloTitle',
            { team: teamLabel, weapon: swName },
            `${teamLabel} // ${swName} ONLINE`
          ),
          subtitle: isOwnOrAlly
            ? t(
                'uiHud.doomsdayCue.builtHoloOwn',
                { weapon: swName },
                `${swName} operational. Charging strategic capacitor.`
              )
            : t(
                'uiHud.doomsdayCue.builtHoloEnemy',
                { weapon: swName },
                `Hostile ${swName} detected on global telemetry.`
              ),
          severity: isOwnOrAlly ? 'normal' : 'alert',
          durationMs: 3000,
          captions: captionsEnabled,
        });
        hooks.onRadarPing?.('superweapon', localFaction);
      } else if (ann.kind === 'doomsday_ready') {
        const revealed = isDoomsdayBuildingRevealed(sim, viewerTeam, ann.team, ann.revealed, ann.x, ann.z, ignoreFog);
        const title = revealed
          ? t(
              'uiHud.doomsdayCue.readyJump',
              { team: teamLabel, weapon: catName, key: jumpKey },
              `✦ ${teamLabel}: ${catName} READY — [${jumpKey}] JUMP`
            )
          : t('uiHud.doomsdayCue.readyArmed', { team: teamLabel, weapon: catName }, `⚠ ${teamLabel}: ${catName} ARMED`);
        const detail = isOwnOrAlly
          ? t('uiHud.doomsdayCue.readyDetailOwn', undefined, 'Ready for tactical strike')
          : t('uiHud.doomsdayCue.readyDetailEnemy', undefined, 'Hostile Catalyst Cannon charged!');
        hooks.onToast?.(title, detail, isOwnOrAlly ? 'doctrine' : 'alert', 7000, {
          family: 'doomsday_ready',
          ...(revealed ? { x: ann.x as number, z: ann.z as number, jump: true } : { jump: false }),
          severity: 4,
        });
        hooks.onHoloComms?.({
          cue: 'doomsday_ready',
          faction: localFaction,
          title: t(
            'uiHud.doomsdayCue.readyHoloTitle',
            { team: teamLabel, weapon: catName },
            `${teamLabel} // ${catName} ARMED`
          ),
          subtitle: isOwnOrAlly
            ? t(
                'uiHud.doomsdayCue.readyHoloOwn',
                { weapon: catName, key: catKey },
                `${catName} ready to deploy [${catKey}].`
              )
            : t(
                'uiHud.doomsdayCue.readyHoloEnemy',
                { weapon: catName },
                `Enemy ${catName} armed! Raise Aegis Domes or prepare Lockdown.`
              ),
          severity: 'alert',
          durationMs: 2800,
          captions: captionsEnabled,
        });
        hooks.onAnnouncement?.('superweapon_ready', fac);
        hooks.onRadarPing?.('superweapon', localFaction);
      } else if (ann.kind === 'doomsday_launch') {
        const matchingStrike =
          strikes.find((s) => s.launcherId === ann.buildingId) || strikes.find((s) => s.team === ann.team) || null;
        const targetRevealed = Boolean(
          matchingStrike && typeof matchingStrike.x === 'number' && typeof matchingStrike.z === 'number'
        );
        if (matchingStrike) this._seenStrikeIds.add(matchingStrike.id);
        const title = targetRevealed
          ? t(
              'uiHud.doomsdayCue.launchJump',
              { team: teamLabel, weapon: catName, key: jumpKey },
              `☢ ${teamLabel}: ${catName} INBOUND — [${jumpKey}] JUMP`
            )
          : t(
              'uiHud.doomsdayCue.launched',
              { team: teamLabel, weapon: catName },
              `☢ ${teamLabel}: ${catName} LAUNCHED`
            );
        const detail = targetRevealed
          ? t(
              'uiHud.doomsdayCue.launchDetailRevealed',
              { key: lockKey },
              `2.5s windup — Lockdown [${lockKey}] or scatter units!`
            )
          : t('uiHud.doomsdayCue.launchDetailHidden', undefined, '2.5s windup — impact outside sensor range');
        hooks.onToast?.(title, detail, 'alert', 7500, {
          family: 'doomsday_launch',
          ...(targetRevealed
            ? { x: matchingStrike!.x as number, z: matchingStrike!.z as number, jump: true }
            : { jump: false }),
          severity: 5,
        });
        const windupSec = (tel.strikeWindupSec || 2.5).toFixed(1);
        hooks.onHoloComms?.({
          cue: 'doomsday_launch',
          faction: localFaction,
          title: t(
            'uiHud.doomsdayCue.launchHoloTitle',
            { team: teamLabel, weapon: catName },
            `${teamLabel} // ${catName} LAUNCH`
          ),
          subtitle: targetRevealed
            ? t(
                'uiHud.doomsdayCue.launchHoloRevealed',
                undefined,
                'Incoming Catalyst Strike! 2.5s until impact — trigger Lockdown or split units!'
              )
            : t(
                'uiHud.doomsdayCue.launchHoloHidden',
                { sec: windupSec },
                `Strategic launch detected (${windupSec}s impact).`
              ),
          severity: 'critical',
          durationMs: 3600,
          captions: captionsEnabled,
        });
        hooks.onAnnouncement?.('orbital_warning', localFaction);
        hooks.onExpansionSfx?.('orbital_reentry', {
          wx: targetRevealed ? (matchingStrike!.x as number) : undefined,
          wz: targetRevealed ? (matchingStrike!.z as number) : undefined,
          faction: localFaction,
        });
        hooks.onRadarPing?.('superweapon', localFaction);
        hooks.onAlert?.(localFaction);
        hooks.onCombatMusic?.(5.0, true);
      } else if (ann.kind === 'wonder_stage') {
        const revealed = isDoomsdayBuildingRevealed(sim, viewerTeam, ann.team, ann.revealed, ann.x, ann.z, ignoreFog);
        const stage = ann.stage ?? 1;
        const title = revealed
          ? t(
              'uiHud.doomsdayCue.wonderStageJump',
              { team: teamLabel, wonder: wonderName, stage, key: jumpKey },
              `◈ ${teamLabel}: ${wonderName} STAGE ${stage}/3 — [${jumpKey}] JUMP`
            )
          : t(
              'uiHud.doomsdayCue.wonderStage',
              { team: teamLabel, wonder: wonderName, stage },
              `◈ ${teamLabel}: ${wonderName} STAGE ${stage}/3`
            );
        const detail =
          stage >= 3
            ? t('uiHud.doomsdayCue.wonderDetailFinal', undefined, 'Ascendance Victory countdown active!')
            : t('uiHud.doomsdayCue.wonderDetailProgress', { stage }, `Sovereignty Spire advancing (${stage}/3)`);
        hooks.onToast?.(title, detail, stage >= 3 ? 'alert' : 'warning', 7000, {
          family: 'wonder_stage',
          ...(revealed ? { x: ann.x as number, z: ann.z as number, jump: true } : { jump: false }),
          severity: stage >= 3 ? 5 : 4,
        });
        hooks.onHoloComms?.({
          cue: 'wonder_stage',
          faction: localFaction,
          title: t(
            'uiHud.doomsdayCue.wonderHoloTitle',
            { team: teamLabel, wonder: wonderName, stage },
            `${teamLabel} // ${wonderName} STAGE ${stage}/3`
          ),
          subtitle:
            stage >= 3
              ? t(
                  'uiHud.doomsdayCue.wonderHoloFinal',
                  undefined,
                  'Sovereignty Spire complete! Neutralize spire before countdown expires!'
                )
              : t(
                  'uiHud.doomsdayCue.wonderHoloProgress',
                  { wonder: wonderName, stage },
                  `${wonderName} upgraded to Stage ${stage}/3.`
                ),
          severity: stage >= 3 ? 'critical' : 'alert',
          durationMs: 3200,
          captions: captionsEnabled,
        });
        hooks.onExpansionSfx?.('wonder_stage', {
          wx: revealed ? (ann.x as number) : undefined,
          wz: revealed ? (ann.z as number) : undefined,
          faction: localFaction,
        });
        hooks.onRadarPing?.('superweapon', localFaction);
        if (stage >= 3) {
          hooks.onAlert?.(localFaction);
          hooks.onCombatMusic?.(4.5, true);
        }
      }
    }

    // Fallback: if a visible strike appeared without a matching announcement (e.g. direct NetSync/mock),
    // still surface the reticle alert chip & siren once.
    for (let i = 0; i < strikes.length; i++) {
      const s = strikes[i];
      if (!s || this._seenStrikeIds.has(s.id)) continue;
      this._seenStrikeIds.add(s.id);
      const teamLabel = (
        sim.teams?.[s.team]?.name || t('uiHud.doomsday.teamFallback', { n: s.team + 1 }, `TEAM ${s.team + 1}`)
      ).toUpperCase();
      hooks.onToast?.(
        t(
          'uiHud.doomsdayCue.fallbackStrikeToast',
          { team: teamLabel, key: jumpKey },
          `☢ ${teamLabel}: CATALYST STRIKE INBOUND — [${jumpKey}] JUMP`
        ),
        t(
          'uiHud.doomsdayCue.launchDetailRevealed',
          { key: lockKey },
          `2.5s windup — Lockdown [${lockKey}] or scatter units!`
        ),
        'alert',
        7500,
        { family: 'doomsday_launch', x: s.x as number, z: s.z as number, jump: true, severity: 5 }
      );
      hooks.onHoloComms?.({
        cue: 'doomsday_launch',
        faction: localFaction,
        title: t('uiHud.doomsdayCue.fallbackStrikeHoloTitle', { team: teamLabel }, `${teamLabel} // CATALYST INBOUND`),
        subtitle: t(
          'uiHud.doomsdayCue.launchHoloRevealed',
          undefined,
          'Incoming Catalyst Strike! 2.5s until impact — trigger Lockdown or split units!'
        ),
        severity: 'critical',
        durationMs: 3600,
        captions: captionsEnabled,
      });
      hooks.onRadarPing?.('superweapon', localFaction);
      hooks.onAlert?.(localFaction);
    }
    if (this._seenStrikeIds.size > 64) {
      const liveIds = new Set(strikes.map((s) => s.id));
      for (const id of this._seenStrikeIds) {
        if (!liveIds.has(id)) this._seenStrikeIds.delete(id);
      }
    }
  }
}

export interface HudControllerCallbacks extends HudCallbacks {
  onOpenTechTree?: (focusNodeId?: string) => void;
  onSelectUnit?: (unitId: number, focus?: boolean) => void;
  onReconnect?: () => void;
  onDispatchCommand?: (cmd: string, payload: Record<string, unknown>) => boolean;
}

export interface PerfGovernorState {
  level?: number;
  enabled?: boolean;
  pressureState?: string;
  source?: string;
  dprScale?: number;
  particleScale?: number;
  maxPointLights?: number;
  allowRtGi?: boolean;
}

export interface HudMusicTrack {
  id: string;
  title?: string;
  mood?: string;
  beatless?: boolean;
  bpm?: number;
  tag?: string;
  [key: string]: unknown;
}

export interface HudMultiplayerStatus {
  online?: boolean;
  role?: string;
  roomCode?: string;
  maxSlots?: number;
  peerCount?: number;
  rttMs?: number;
  /** Link state (#167): a lost host or stalled snapshots replace the role tag. */
  connection?: 'offline' | 'live' | 'stalled' | 'disconnected' | 'ended';
  /** Guest: true while P2PRoom is actively attempting to reconnect to the host. */
  reconnecting?: boolean;
}

export interface HudChatMessage {
  id?: string | number;
  msgId?: string | number;
  scope?: string;
  senderTeam?: number;
  senderName?: string;
  text?: string;
  originalText?: string;
  translatedText?: string;
  sourceLang?: string;
  targetLang?: string;
  time?: number;
}

export interface HudChatTranslationPatch {
  translated?: string | null;
  sourceLang?: string | null;
  targetLang?: string | null;
  original?: string | null;
}

export interface HudMusicPlaybackState {
  enabled?: boolean;
  playing?: boolean;
  muted?: boolean;
  pauseMuted?: boolean;
  effectivelyMuted?: boolean;
  manualMode?: boolean;
  mode?: string;
  bpm?: number;
  trackId?: string;
  trackTitle?: string;
  title?: string;
  tag?: string;
  mood?: string;
}

export type HudSimLike = Omit<SimulationLike, 'teams' | 'units' | 'buildings' | 'fog' | 'map' | 'doomsday'> & {
  teams?: Array<Record<string, any>>;
  units?: Array<Record<string, any>>;
  buildings?: Array<Record<string, any>>;
  fog?: Record<string, any>;
  map?: Record<string, any>;
  doomsday?: {
    active?: boolean;
    getBuildTimeMult?: (kind: string, type: string) => number;
    getCatalystCapFailure?: (
      team: number,
      type: string,
      opts?: { free?: boolean; includeReadyAndQueue?: boolean }
    ) => { code?: string; have?: number; need?: number } | null;
    getState?: (team: number) => DoomsdayTelemetryState | null | undefined;
    [key: string]: unknown;
  } | null;
  [key: string]: any;
};

export type HudEntityDef = (BuildingDef | UnitDef | ResearchDef | PowerDef) & Record<string, any>;

export interface BuildShortfallResult {
  shortVtx: number;
  shortAlloy: number;
  isShort: boolean;
  label: string;
  toastDetail: string;
}

interface OrderPathPoint {
  x: number;
  z: number;
}

interface OrderPathPointLike {
  x?: number | null;
  z?: number | null;
  wx?: number | null;
  wz?: number | null;
}

function toOrderPathPoint(p: OrderPathPointLike | null | undefined): OrderPathPoint | null {
  const x = p?.x ?? p?.wx;
  const z = p?.z ?? p?.wz;
  return typeof x === 'number' && typeof z === 'number' ? { x, z } : null;
}

function findById(list: unknown, id: unknown): OrderPathPointLike | null {
  if (id == null || !Array.isArray(list)) return null;
  return (list.find((e) => e && e.id === id) as OrderPathPointLike | undefined) ?? null;
}

/**
 * Where a unit is heading now, in each state that lets the player queue more orders behind it (see
 * `BUSY_QUEUE_STATES` in `src/game/sim/commands.ts`): the move goal, the attack target, the crystal, the scrap field,
 * or the drop-off building. `moveGoal` is read only in states whose every order sets it; elsewhere it can be left
 * over from an earlier order. Returns null when the target is unknown or gone.
 */
export function getCurrentOrderTarget(
  u: Record<string, any>,
  sim?: Record<string, any> | null,
  alpha = 1
): OrderPathPoint | null {
  switch (String(u.state || '')) {
    case 'MOVING':
    case 'ATTACK_MOVE':
    case 'ENGINEER_ACTION':
      return toOrderPathPoint(u.moveGoal);
    case 'ATTACKING': {
      const id = u.attackTargetId;
      if (id == null) return null;
      const target =
        typeof sim?.findEntityById === 'function'
          ? sim.findEntityById(id)
          : (findById(sim?.units, id) ?? findById(sim?.buildings, id));
      const point = toOrderPathPoint(target);
      if (!point || target.kind === 'building') return point;
      const x = renderX(target, alpha);
      const z = renderZ(target, alpha);
      // Suppress either end of a fog crossing, including the part of a tick
      // where a newly visible target is still drawn outside vision.
      if (target.team !== u.team) {
        if (isEnemyUnitConcealedToViewer(target, sim, u.team)) return null;
        if (
          typeof sim?.fog?.isWorldVisible === 'function' &&
          (!sim.fog.isWorldVisible(point.x, point.z) ||
            ((x !== point.x || z !== point.z) && !sim.fog.isWorldVisible(x, z)))
        )
          return null;
      }
      return { x, z };
    }
    case 'ATTACK_PROP': {
      // `attackPropId` holds the prop's `propId`; destructible props live in `destructibleProps`.
      const id = u.attackPropId;
      if (id == null) return null;
      const list = Array.isArray(sim?.destructibleProps) ? sim.destructibleProps : sim?.props;
      const prop = Array.isArray(list) ? list.find((p) => p && p.propId === id && p.state !== 'destroyed') : null;
      return toOrderPathPoint(prop);
    }
    case 'MOVE_TO_CRYSTAL':
    case 'HARVESTING': {
      const c = u.targetCrystal;
      if (!c || typeof c.tx !== 'number' || typeof c.tz !== 'number') return null;
      return toOrderPathPoint(
        sim?.map?.tileToWorld?.(c.tx, c.tz) ?? { x: (c.tx + 0.5) * TILE_SIZE, z: (c.tz + 0.5) * TILE_SIZE }
      );
    }
    case 'RETURN_REFINERY':
    case 'UNLOADING':
      return toOrderPathPoint(findById(sim?.buildings, u.targetRefineryId));
    case 'MOVE_TO_SCRAP':
    case 'GATHER_SCRAP':
      return toOrderPathPoint(findById(sim?.scrapFields, u.targetScrapId));
    case 'RETURN_SMELTER':
    case 'UNLOAD_SCRAP':
      return toOrderPathPoint(findById(sim?.buildings, u.targetSmelterId));
    default:
      return null;
  }
}

/**
 * World points of a selected unit's order path, in travel order, so each dashed leg starts where the previous one
 * ends: the unit, where it is heading now (`getCurrentOrderTarget`), then each queued point. A patrol runs from the
 * unit to the patrol point it is heading to, then round the loop back to that point. Returns no points when nothing
 * is queued.
 */
export function getOrderPathPoints(
  u: Record<string, any>,
  sim?: Record<string, any> | null,
  alpha = 1
): OrderPathPoint[] {
  const here = { x: renderX(u, alpha), z: renderZ(u, alpha) };
  const pts: OrderPathPoint[] = [];
  const patrolPts =
    Array.isArray(u.patrolPoints) && u.patrolPoints.length >= 2
      ? u.patrolPoints
      : Array.isArray(u.patrolPath) && u.patrolPath.length >= 2
        ? u.patrolPath
        : null;

  if (patrolPts) {
    const curIdx = u.patrolIndex ?? 0;
    const curGoal = toOrderPathPoint(patrolPts[curIdx] || patrolPts[0]);
    if (curGoal) pts.push(here, curGoal);
    for (let i = 0; i < patrolPts.length; i++) {
      const p = toOrderPathPoint(patrolPts[(curIdx + 1 + i) % patrolPts.length]);
      if (p) pts.push(p);
    }
    return pts;
  }

  const rawQueue = u.waypoints || u.moveQueue || u.queuedOrders || u.queuedMoves || [];
  const hasQueue = Array.isArray(rawQueue) && rawQueue.length > 0;
  const state = String(u.state || '').toUpperCase();
  const isPatrol = state === 'PATROL';
  const landing = u.type === 'dropship' ? toOrderPathPoint(u.dropTarget) : null;
  if (!hasQueue && !isPatrol && !landing) return pts;

  pts.push(here);
  const goal = landing ?? getCurrentOrderTarget(u, sim, alpha);
  if (goal) pts.push(goal);
  const origin = isPatrol ? toOrderPathPoint(u.patrolOrigin) : null;
  if (origin) pts.push(origin);
  if (hasQueue) {
    for (const wp of rawQueue) {
      const p = toOrderPathPoint(wp);
      if (p) pts.push(p);
    }
  }
  return pts;
}

/**
 * The build tab that lists what a building type produces: the Construction Yard builds structures, and each unit
 * trainer (Droid Bay, War Foundry, Helipad) trains the units whose `trainer` it is. The default trainer per unit
 * category matches the production lanes in `src/game/sim/production.ts`. Returns null for any other building.
 */
export function getProducerTab(buildingType: string): 'structures' | 'droids' | 'vehicles' | null {
  if (buildingType === 'yard') return 'structures';
  for (const def of Object.values(UNITS)) {
    if (!def || (def.category !== 'droid' && def.category !== 'vehicle')) continue;
    const trainer = def.trainedAt || (def.category === 'droid' ? 'droidbay' : 'factory');
    if (trainer === buildingType) return def.category === 'droid' ? 'droids' : 'vehicles';
  }
  return null;
}

/**
 * The build tab to open for a new selection: when the selection is only the local team's buildings and they all
 * produce into the same tab, that tab. Otherwise null, and the open tab stays.
 */
export function getProducerTabForSelection(
  selectedIds: ReadonlyArray<number>,
  units: ReadonlyArray<Record<string, any> | null | undefined>,
  buildings: ReadonlyArray<Record<string, any> | null | undefined>,
  localTeam: number
): 'structures' | 'droids' | 'vehicles' | null {
  if (selectedIds.length === 0) return null;
  const ids = new Set(selectedIds);
  for (const u of units) {
    if (u && ids.has(u.id)) return null;
  }
  let tab: 'structures' | 'droids' | 'vehicles' | null = null;
  let found = 0;
  for (const b of buildings) {
    if (!b || !ids.has(b.id)) continue;
    if (b.team !== localTeam) return null;
    const bTab = getProducerTab(String(b.type || ''));
    if (!bTab || (tab && tab !== bTab)) return null;
    tab = bTab;
    found++;
  }
  return found > 0 ? tab : null;
}

/**
 * Computes exact Vitrix & Alloy shortfalls for an unaffordable build card or toast.
 */
export function computeBuildShortfall(
  vtxCost: number,
  alloyCost: number,
  vtxAvail: number,
  alloyAvail: number
): BuildShortfallResult {
  const shortVtx = Math.max(0, Math.ceil((vtxCost || 0) - (vtxAvail || 0)));
  const shortAlloy = Math.max(0, Math.ceil((alloyCost || 0) - (alloyAvail || 0)));
  const parts: string[] = [];
  const toastParts: string[] = [];
  if (shortVtx > 0) {
    parts.push(`-$${shortVtx}`);
    toastParts.push(`$${shortVtx}`);
  }
  if (shortAlloy > 0) {
    parts.push(`-${shortAlloy}A`);
    toastParts.push(t('uiHud.build.alloyUnit', { amount: shortAlloy }, `${shortAlloy} Alloy`));
  }
  return {
    shortVtx,
    shortAlloy,
    isShort: shortVtx > 0 || shortAlloy > 0,
    label: parts.join(' '),
    toastDetail:
      toastParts.length > 0
        ? t(
            'uiHud.build.shortDetail',
            { items: formatList(toastParts, 'conjunction') },
            `short ${formatList(toastParts, 'conjunction')}`
          )
        : '',
  };
}

/**
 * The VTX and Alloy a click is charged, as the sim charges it (#133): buildings and units pay
 * `sim.getEffectiveCost` on both resources; research pays the directive research multiplier on
 * VTX and the base Alloy cost (`queueResearch`).
 */
export function getEffectiveItemCost(
  sim: HudSimLike | null | undefined,
  team: number,
  kind: string,
  def: { cost?: number; alloyCost?: number } | Record<string, any> | null | undefined
): { vtx: number; alloy: number } {
  const price =
    kind === 'unit' && sim && def && 'id' in def && def.id === 'leviathan' ? commandCoreOffer(sim, team) : def;
  const cost = Number(price?.cost) || 0;
  const alloyCost = Number(price?.alloyCost) || 0;
  if (kind === 'research') {
    const mult = sim?.strategy?.getDirectiveBonuses?.(team)?.researchCostMult ?? 1.0;
    return { vtx: Math.round(cost * mult), alloy: alloyCost };
  }
  if (typeof sim?.getEffectiveCost === 'function') {
    const costKind = kind === 'building' ? 'building' : 'unit';
    return { vtx: sim.getEffectiveCost(team, cost, costKind), alloy: sim.getEffectiveCost(team, alloyCost, costKind) };
  }
  const facId = sim?.teams?.[team]?.faction as FactionId | undefined;
  const facDef = facId ? FACTIONS[facId] : undefined;
  const mult = (kind !== 'building' ? facDef?.unitCostMult : undefined) ?? facDef?.costMult ?? 1.0;
  return { vtx: Math.round(cost * mult), alloy: Math.round(alloyCost * mult) };
}

/** Toast detail for a click the player cannot pay for: the item and both shortfalls (#136). */
export function formatFundsToastDetail(itemName: string, shortfall: BuildShortfallResult): string {
  return shortfall.isShort
    ? t(
        'uiHud.build.itemShortfall',
        { item: itemName, detail: shortfall.toastDetail },
        `${itemName} is ${shortfall.toastDetail}.`
      )
    : t('uiHud.build.insufficientResources', { item: itemName }, `Insufficient resources for ${itemName}.`);
}

/** Toast tone from the glyph a notice starts with (`⚠ BASE UNDER ATTACK — [B] JUMP` is an alert). */
export function toastToneForMessage(message: string): string {
  const head = String(message || '')
    .trim()
    .charAt(0);
  if (head === '⚠' || head === '✕' || head === '☄') return 'alert';
  if (head === '✓') return 'success';
  if (head === '$') return 'warning';
  if (head === '◆' || head === '◈') return 'amber';
  if (head === '✦') return 'doctrine';
  return 'info';
}

/** What the alert button shows: sim alert pings and fresh sim alerts, never toasts (#136). */
export function getAlertButtonState(
  latestPing:
    | { kind?: string; label?: string; textKey?: string; textParams?: Record<string, string | number> }
    | null
    | undefined,
  freshAlert:
    | {
        type?: string;
        kind?: string;
        message?: string;
        text?: string;
        textKey?: string;
        textParams?: Record<string, string | number>;
      }
    | null
    | undefined
): { hasAlert: boolean; urgent: boolean; text: string } {
  const pingAttack =
    Boolean(latestPing) &&
    (latestPing?.kind === 'attack' || latestPing?.kind === 'enemy' || latestPing?.kind === 'unit_attack');
  const alertAttack = Boolean(freshAlert) && (freshAlert?.type === 'attack' || freshAlert?.kind === 'attack');
  const urgent = pingAttack || alertAttack;
  const hasAlert = Boolean(latestPing || freshAlert);
  const tacticalFallback = t('uiHud.alert.tacticalAlert', undefined, 'TACTICAL ALERT');
  const text = urgent
    ? t('uiHud.alert.underAttack', undefined, 'UNDER ATTACK')
    : latestPing
      ? formatSimAlert(latestPing) || tacticalFallback
      : freshAlert
        ? formatSimAlert({
            type: freshAlert.type,
            message: freshAlert.message ?? freshAlert.text,
            textKey: freshAlert.textKey,
            textParams: freshAlert.textParams,
          }) || tacticalFallback
        : '';
  return { hasAlert, urgent, text };
}

export type PowerButtonState = 'locked' | 'cooldown' | 'ready' | 'active';

/**
 * The four power button states (#135). The cooldown fill is the share of the power's full
 * cooldown left, so it starts full after a cast with reduced cooldown too.
 */
export function getPowerButtonState(
  unlocked: boolean,
  cooldownLeft: number,
  fullCooldown: number,
  targeting: boolean
): { state: PowerButtonState; fillPct: number } {
  if (!unlocked) return { state: 'locked', fillPct: 0 };
  if (targeting) return { state: 'active', fillPct: 0 };
  if (cooldownLeft > 0.05) {
    return { state: 'cooldown', fillPct: clamp((cooldownLeft / Math.max(1, fullCooldown)) * 100, 0, 100) };
  }
  return { state: 'ready', fillPct: 0 };
}

export type BuildCardState =
  | 'available'
  | 'placing'
  | 'constructing'
  | 'training'
  | 'short'
  | 'locked'
  | 'done'
  | 'popcapped';

/**
 * The state a build card shows (#133). With the hover and focus look in CSS these are the
 * board's nine states. One state wins, in this order: done, locked, placing, in progress,
 * population capped, short on funds, available.
 */
export function getBuildCardState(input: {
  kind: string;
  prereqsMet: boolean;
  isDone: boolean;
  isPlacing: boolean;
  inProgress: boolean;
  isShort: boolean;
  isPopCapped: boolean;
}): BuildCardState {
  if (input.isDone) return 'done';
  if (!input.prereqsMet) return 'locked';
  if (input.isPlacing) return 'placing';
  if (input.inProgress) return input.kind === 'building' ? 'constructing' : 'training';
  if (input.isPopCapped) return 'popcapped';
  if (input.isShort) return 'short';
  return 'available';
}

/** A hover-card requirement says met or not in words, not by colour alone (#133). */
export function formatRequirement(name: string, met: boolean, isResearch: boolean): string {
  if (met) return t('uiHud.req.met', { name }, `${name} ✓ MET`);
  return isResearch
    ? t('uiHud.req.notResearched', { name }, `${name} — NOT RESEARCHED`)
    : t('uiHud.req.notBuilt', { name }, `${name} — NOT BUILT`);
}

export interface ProductionCardEntry {
  kind: 'building' | 'unit' | 'research';
  def: HudEntityDef;
  btn: HTMLButtonElement;
  art: HTMLElement | null;
  nameEl: HTMLElement | null;
  costEl: HTMLElement;
  alloyEl: HTMLElement;
  powerEl: HTMLElement;
  pctOverlayEl: HTMLElement;
  pctLabelEl: HTMLElement;
  pctBarEl: HTMLElement;
  shortfallEl: HTMLElement;
  shortfallTextEl: HTMLElement;
  lockOverlayEl: HTMLElement;
  readyTag: HTMLElement;
  doneTag: HTMLElement | null;
  popBadge: HTMLElement | null;
  popCapTag: HTMLElement | null;
  queueBadge: HTMLElement;
  _lastStateKey?: string;
}

export const MAP_OBJECT_EMBLEMS: Record<string, string> = {
  salvage_relay: `<svg viewBox="0 0 64 64"><circle cx="32" cy="42" r="18" fill="none" stroke="#f5c438" stroke-width="3" stroke-dasharray="6 4"/><polygon points="24,44 32,14 40,44" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><circle cx="32" cy="14" r="5" fill="#f5c438" stroke="#111318" stroke-width="2"/><path d="M20 22 A16 16 0 0 1 44 22" fill="none" stroke="#f5c438" stroke-width="2.2" stroke-linecap="round"/></svg>`,
  sacred_site: `<svg viewBox="0 0 64 64"><circle cx="32" cy="40" r="18" fill="none" stroke="#ffd447" stroke-width="3"/><polygon points="32,8 44,32 32,52 20,32" fill="#2cf6ff" stroke="#111318" stroke-width="2.5"/><polygon points="32,16 38,32 32,44 26,32" fill="#ffd447"/></svg>`,
  tech_landmark: `<svg viewBox="0 0 64 64"><circle cx="32" cy="44" r="17" fill="none" stroke="#2cf6ff" stroke-width="2.6" stroke-dasharray="5 3"/><rect x="20" y="22" width="24" height="24" rx="3" fill="#465362" stroke="#111318" stroke-width="2.5"/><polygon points="16,24 32,10 48,24" fill="#2cf6ff" stroke="#111318" stroke-width="2.2"/><circle cx="32" cy="34" r="5" fill="#f5c438" stroke="#111318" stroke-width="1.8"/></svg>`,
  vault: `<svg viewBox="0 0 64 64"><circle cx="32" cy="40" r="19" fill="none" stroke="#ff4757" stroke-width="3"/><polygon points="14,36 32,20 50,36 32,50" fill="#5b6878" stroke="#111318" stroke-width="2.5"/><rect x="25" y="29" width="14" height="12" rx="2" fill="#f5c438" stroke="#111318" stroke-width="2"/><circle cx="32" cy="35" r="2.5" fill="#111318"/></svg>`,
  neutral_guard: `<svg viewBox="0 0 64 64"><circle cx="32" cy="40" r="18" fill="none" stroke="#ff4757" stroke-width="3"/><polygon points="18,42 26,22 38,22 46,42" fill="#465362" stroke="#111318" stroke-width="2.5"/><line x1="36" y1="28" x2="54" y2="24" stroke="#ff4757" stroke-width="4" stroke-linecap="round"/><circle cx="32" cy="32" r="4" fill="#ff4757" stroke="#111318" stroke-width="2"/></svg>`,
  relic: `<svg viewBox="0 0 64 64"><circle cx="32" cy="32" r="21" fill="none" stroke="#2cf6ff" stroke-width="2.5" stroke-dasharray="4 4"/><polygon points="32,8 48,32 32,56 16,32" fill="#2cf6ff" stroke="#111318" stroke-width="2.5"/><circle cx="32" cy="32" r="7" fill="#ffffff" stroke="#111318" stroke-width="2"/></svg>`,
  cache: `<svg viewBox="0 0 64 64"><circle cx="32" cy="40" r="18" fill="none" stroke="#a8ff4a" stroke-width="2.8"/><rect x="18" y="22" width="28" height="22" rx="3" fill="#5b6878" stroke="#111318" stroke-width="2.5"/><line x1="18" y1="33" x2="46" y2="33" stroke="#a8ff4a" stroke-width="3"/><circle cx="32" cy="33" r="4" fill="#a8ff4a" stroke="#111318" stroke-width="1.8"/></svg>`,
  garrison: `<svg viewBox="0 0 64 64"><circle cx="32" cy="42" r="18" fill="none" stroke="#f5b93b" stroke-width="2.8"/><polygon points="12,44 18,22 46,22 52,44" fill="#465362" stroke="#111318" stroke-width="2.5"/><rect x="20" y="28" width="24" height="6" fill="#111318"/><rect x="23" y="30" width="5" height="2.5" fill="#f5b93b"/><rect x="36" y="30" width="5" height="2.5" fill="#f5b93b"/></svg>`,
  bridge: `<svg viewBox="0 0 64 64"><rect x="8" y="28" width="48" height="12" fill="#5b6878" stroke="#111318" stroke-width="2.5"/><line x1="16" y1="28" x2="16" y2="48" stroke="#f5c438" stroke-width="3"/><line x1="48" y1="28" x2="48" y2="48" stroke="#f5c438" stroke-width="3"/><path d="M8 28 L32 16 L56 28" fill="none" stroke="#2cf6ff" stroke-width="2.2"/></svg>`,
  geovent: `<svg viewBox="0 0 64 64"><circle cx="32" cy="40" r="19" fill="none" stroke="#ff8b3d" stroke-width="3"/><ellipse cx="32" cy="42" rx="14" ry="7" fill="#2c1910" stroke="#ff8b3d" stroke-width="2"/><path d="M24 38 Q28 18 32 12 Q36 18 40 38" fill="#ff8b3d" stroke="#111318" stroke-width="2"/></svg>`,
  stealth_park: `<svg viewBox="0 0 64 64"><circle cx="32" cy="36" r="20" fill="rgba(69,229,133,0.18)" stroke="#45e585" stroke-width="2.5" stroke-dasharray="5 3"/><circle cx="24" cy="36" r="10" fill="#2f8f54" stroke="#111318" stroke-width="2"/><circle cx="38" cy="32" r="12" fill="#45e585" stroke="#111318" stroke-width="2"/></svg>`,
  cryo_leak: `<svg viewBox="0 0 64 64"><ellipse cx="32" cy="40" rx="20" ry="11" fill="rgba(84,217,255,0.28)" stroke="#54d9ff" stroke-width="2.5"/><path d="M32 16 L32 42 M21 23 L43 35 M43 23 L21 35" stroke="#a6eeff" stroke-width="2.6" stroke-linecap="round"/></svg>`,
  transformer: `<svg viewBox="0 0 64 64"><circle cx="32" cy="40" r="18" fill="none" stroke="#3ef7ff" stroke-width="2.5" stroke-dasharray="4 3"/><rect x="20" y="20" width="24" height="26" fill="#465362" stroke="#111318" stroke-width="2.5"/><polygon points="35,21 25,35 32,35 29,46 40,31 33,31" fill="#3ef7ff" stroke="#111318" stroke-width="1.6"/></svg>`,
  crashed_hulk: `<svg viewBox="0 0 64 64"><circle cx="32" cy="40" r="19" fill="none" stroke="#ffb74a" stroke-width="2.6"/><polygon points="10,40 24,20 52,28 42,46" fill="#5b6878" stroke="#111318" stroke-width="2.5"/><polygon points="28,36 33,26 38,34 33,42" fill="#ffb74a" stroke="#111318" stroke-width="1.8"/></svg>`,
  vitrix_viridian: `<svg viewBox="0 0 64 64"><polygon points="22,48 16,28 24,18 30,48" fill="#22a855" stroke="#111318" stroke-width="2.4" stroke-linejoin="round"/><polygon points="26,50 32,10 40,50" fill="#58ff7a" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="36,48 44,22 50,30 44,48" fill="#2be060" stroke="#111318" stroke-width="2.4" stroke-linejoin="round"/><polygon points="14,50 50,50 44,56 20,56" fill="#465362" stroke="#111318" stroke-width="2.2" stroke-linejoin="round"/></svg>`,
  vitrix_voltaic: `<svg viewBox="0 0 64 64"><polygon points="22,48 16,28 24,18 30,48" fill="#1898c8" stroke="#111318" stroke-width="2.4" stroke-linejoin="round"/><polygon points="26,50 32,10 40,50" fill="#3ef7ff" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="36,48 44,22 50,30 44,48" fill="#70fbff" stroke="#111318" stroke-width="2.4" stroke-linejoin="round"/><polygon points="14,50 50,50 44,56 20,56" fill="#465362" stroke="#111318" stroke-width="2.2" stroke-linejoin="round"/></svg>`,
  vitrix_starfire: `<svg viewBox="0 0 64 64"><polygon points="22,48 16,28 24,18 30,48" fill="#f030ad" stroke="#111318" stroke-width="2.4" stroke-linejoin="round"/><polygon points="26,50 32,10 40,50" fill="#ffe066" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="36,48 44,22 50,30 44,48" fill="#ff74c6" stroke="#111318" stroke-width="2.4" stroke-linejoin="round"/><polygon points="14,50 50,50 44,56 20,56" fill="#465362" stroke="#111318" stroke-width="2.2" stroke-linejoin="round"/></svg>`,
  vitrix_crystal: `<svg viewBox="0 0 64 64"><polygon points="26,50 32,10 40,50" fill="#58ff7a" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="14,50 50,50 44,56 20,56" fill="#465362" stroke="#111318" stroke-width="2.2" stroke-linejoin="round"/></svg>`,
};

export const TAB_SVGS: Record<string, string> = {
  structures: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 14V7l4-2v3l4-3v3l4-3v9z"/></svg>`,
  droids: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="4" width="8" height="7"/><path d="M8 2v2M6.5 7.5h.01M9.5 7.5h.01M5 11v3M11 11v3"/></svg>`,
  vehicles: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1.5 11l1.5-4h5l1.5-2h3l2 6z"/><circle cx="5" cy="12.5" r="1.4"/><circle cx="11.5" cy="12.5" r="1.4"/></svg>`,
  research: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 2h4M6.5 2v4L3 13.5h10L9.5 6V2"/></svg>`,
};

export const EMBLEM_SVGS: Record<string, string> = {
  yard: `<svg viewBox="0 0 64 64"><polygon points="8,38 32,26 56,38 32,50" fill="#465362" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="8,38 32,50 32,56 8,44" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="32,50 56,38 56,44 32,56" fill="#394452" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="16,32 32,20 48,32 32,40" fill="#6f7c8c" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><path d="M18 31 L32 21 L46 31" fill="none" stroke="#dfd7c3" stroke-width="1.6"/><polygon points="24,25 32,16 40,25 32,30" fill="#e8b339" stroke="#111318" stroke-width="2.2" stroke-linejoin="round"/><path d="M36 18 L52 8 L56 14" fill="none" stroke="#dfd7c3" stroke-width="2.5" stroke-linecap="round"/><circle cx="32" cy="23" r="3" fill="#3ce86e" stroke="#111318" stroke-width="1.8"/><polygon points="24,46 32,50 32,55 24,51" fill="#181d25" stroke="#111318" stroke-width="1.8"/></svg>`,
  power: `<svg viewBox="0 0 64 64"><polygon points="8,40 32,28 56,40 32,54" fill="#465362" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="8,40 32,54 32,58 8,44" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="32,54 56,40 56,44 32,58" fill="#394452" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><path d="M15 36 L17 16 L29 16 L31 34 Z" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><ellipse cx="23" cy="16" rx="6" ry="3" fill="#222933" stroke="#dfd7c3" stroke-width="2"/><path d="M33 34 L35 14 L47 14 L49 36 Z" fill="#465362" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><ellipse cx="41" cy="14" rx="6" ry="3" fill="#222933" stroke="#dfd7c3" stroke-width="2"/><line x1="16" y1="26" x2="30" y2="26" stroke="#e8b339" stroke-width="2.5"/><line x1="34" y1="24" x2="48" y2="24" stroke="#e8b339" stroke-width="2.5"/><polygon points="33,31 25,42 31,42 29,51 39,39 33,39" fill="#a8ff4a" stroke="#111318" stroke-width="2" stroke-linejoin="round"/></svg>`,
  refinery: `<svg viewBox="0 0 64 64"><polygon points="6,41 30,27 58,41 34,55" fill="#465362" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="6,41 34,55 34,59 6,45" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="34,55 58,41 58,45 34,59" fill="#394452" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="10,36 26,26 42,34 26,44" fill="#6f7c8c" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="10,36 26,44 26,50 10,42" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><path d="M12 35 L26 27 L40 34" fill="none" stroke="#dfd7c3" stroke-width="1.6"/><path d="M15 28 L15 11 L25 11 L25 26 Z" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><ellipse cx="20" cy="11" rx="5" ry="2.4" fill="#e25236" stroke="#111318" stroke-width="2"/><polygon points="36,38 52,30 52,44 36,52" fill="#181d25" stroke="#111318" stroke-width="2.2" stroke-linejoin="round"/><polygon points="40,42 44,34 48,40 44,46" fill="#a8ff4a" stroke="#111318" stroke-width="1.8" stroke-linejoin="round"/><path d="M25 20 L38 20 L38 30" fill="none" stroke="#e8b339" stroke-width="2.5" stroke-linejoin="round"/></svg>`,
  silo: `<svg viewBox="0 0 64 64"><polygon points="8,42 32,30 56,42 32,56" fill="#465362" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="8,42 32,56 32,59 8,45" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="32,56 56,42 56,45 32,59" fill="#394452" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><path d="M13 21 L13 42 A9 4.5 0 0 0 31 42 L31 21 Z" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><ellipse cx="22" cy="21" rx="9" ry="4.5" fill="#6f7c8c" stroke="#111318" stroke-width="2.5"/><path d="M15 20 A8 3.6 0 0 1 29 20" fill="none" stroke="#dfd7c3" stroke-width="1.6"/><rect x="19" y="27" width="6" height="12" rx="2" fill="#a8ff4a" stroke="#111318" stroke-width="1.8"/><path d="M34 24 L34 45 A9 4.5 0 0 0 52 45 L52 24 Z" fill="#465362" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><ellipse cx="43" cy="24" rx="9" ry="4.5" fill="#6f7c8c" stroke="#111318" stroke-width="2.5"/><path d="M36 23 A8 3.6 0 0 1 50 23" fill="none" stroke="#dfd7c3" stroke-width="1.6"/><rect x="40" y="30" width="6" height="12" rx="2" fill="#2cf6ff" stroke="#111318" stroke-width="1.8"/><path d="M27 30 L38 33" stroke="#e8b339" stroke-width="3" stroke-linecap="round"/></svg>`,
  droidbay: `<svg viewBox="0 0 64 64"><polygon points="8,42 32,28 56,42 32,56" fill="#465362" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="10,41 16,22 32,14 48,22 54,41 32,52" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="32,14 48,22 54,41 32,52" fill="#465362" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="16,22 32,14 48,22 32,30" fill="#6f7c8c" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><path d="M18 22 L32 15 L46 22" fill="none" stroke="#dfd7c3" stroke-width="1.6"/><polygon points="22,33 32,38 32,50 22,45" fill="#181d25" stroke="#111318" stroke-width="2.2" stroke-linejoin="round"/><polygon points="32,38 42,33 42,45 32,50" fill="#111318" stroke="#111318" stroke-width="2.2" stroke-linejoin="round"/><path d="M13 24 L13 11 L51 11 L51 24" fill="none" stroke="#e25236" stroke-width="3" stroke-linejoin="round"/><rect x="26" y="21" width="12" height="4" fill="#2cf6ff" stroke="#111318" stroke-width="1.8"/><line x1="23" y1="47" x2="31" y2="51" stroke="#e8b339" stroke-width="2.2"/></svg>`,
  factory: `<svg viewBox="0 0 64 64"><polygon points="6,41 30,27 58,41 34,55" fill="#465362" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="6,41 34,55 34,58 6,44" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="34,55 58,41 58,44 34,58" fill="#394452" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="10,38 10,23 22,16 32,22 32,16 44,10 54,18 54,39 34,51" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="34,51 54,39 54,18 34,29" fill="#465362" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="10,23 22,16 32,22 20,29" fill="#6f7c8c" stroke="#111318" stroke-width="2.2" stroke-linejoin="round"/><polygon points="22,29 32,22 44,10 54,18 34,29" fill="#6f7c8c" stroke="#111318" stroke-width="2.2" stroke-linejoin="round"/><path d="M12 23 L22 17 M34 28 L52 18" fill="none" stroke="#dfd7c3" stroke-width="1.6"/><polygon points="14,32 30,41 30,50 14,41" fill="#181d25" stroke="#111318" stroke-width="2.2" stroke-linejoin="round"/><line x1="15" y1="30" x2="29" y2="38" stroke="#e8b339" stroke-width="2.5"/><path d="M38 35 L48 29 M38 40 L48 34" stroke="#e25236" stroke-width="2.2" stroke-linecap="round"/></svg>`,
  tech: `<svg viewBox="0 0 64 64"><polygon points="10,44 32,32 54,44 32,57" fill="#465362" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="10,44 32,57 32,60 10,47" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="32,57 54,44 54,47 32,60" fill="#394452" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="20,45 27,22 32,19 32,50" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="32,50 32,19 37,22 44,45" fill="#465362" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="29,21 32,5 35,21" fill="#dfd7c3" stroke="#111318" stroke-width="2.2" stroke-linejoin="round"/><ellipse cx="32" cy="18" rx="18" ry="5.5" fill="none" stroke="#111318" stroke-width="4.5"/><ellipse cx="32" cy="18" rx="18" ry="5.5" fill="none" stroke="#2cf6ff" stroke-width="2.2"/><circle cx="32" cy="18" r="3.5" fill="#c6ffff" stroke="#111318" stroke-width="1.8"/><path d="M18 46 L23 36 M46 46 L41 36" stroke="#e25236" stroke-width="2.5" stroke-linecap="round"/></svg>`,
  turret: `<svg viewBox="0 0 64 64"><polygon points="12,44 32,33 52,44 32,56" fill="#465362" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="12,44 32,56 32,59 12,47" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="32,56 52,44 52,47 32,59" fill="#394452" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="17,42 22,30 42,30 47,42 32,50" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="20,25 32,18 44,25 42,34 32,38 22,34" fill="#6f7c8c" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><path d="M22 25 L32 19 L42 25" fill="none" stroke="#dfd7c3" stroke-width="1.6"/><path d="M23 31 L32 35 L41 31" fill="none" stroke="#e8b339" stroke-width="2.4"/><line x1="39" y1="22" x2="57" y2="14" stroke="#111318" stroke-width="6" stroke-linecap="round"/><line x1="39" y1="22" x2="57" y2="14" stroke="#dfd7c3" stroke-width="3" stroke-linecap="round"/><line x1="42" y1="28" x2="59" y2="20" stroke="#111318" stroke-width="6" stroke-linecap="round"/><line x1="42" y1="28" x2="59" y2="20" stroke="#dfd7c3" stroke-width="3" stroke-linecap="round"/><circle cx="31" cy="27" r="2.2" fill="#e25236" stroke="#111318" stroke-width="1.4"/></svg>`,
  artillery: `<svg viewBox="0 0 64 64"><polygon points="8,44 32,31 56,44 32,57" fill="#465362" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="8,44 32,57 32,60 8,47" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="32,57 56,44 56,47 32,60" fill="#394452" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="15,43 20,31 44,31 49,43 32,51" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><path d="M21 39 L32 45 L43 39" fill="none" stroke="#e8b339" stroke-width="2.6" stroke-linecap="round"/><polygon points="18,32 28,22 41,25 39,36 25,38" fill="#6f7c8c" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="19,29 27,24 27,35 19,35" fill="#e25236" stroke="#111318" stroke-width="2" stroke-linejoin="round"/><line x1="34" y1="27" x2="57" y2="8" stroke="#111318" stroke-width="8.2" stroke-linecap="round"/><line x1="34" y1="27" x2="57" y2="8" stroke="#dfd7c3" stroke-width="4" stroke-linecap="round"/><line x1="39" y1="29" x2="52" y2="18" stroke="#111318" stroke-width="4.2" stroke-linecap="round"/><line x1="39" y1="29" x2="52" y2="18" stroke="#e8b339" stroke-width="1.8" stroke-linecap="round"/><rect x="52" y="5" width="7" height="6" rx="1" transform="rotate(-39 55 8)" fill="#5b6878" stroke="#111318" stroke-width="2"/><circle cx="31" cy="29" r="2.6" fill="#2cf6ff" stroke="#111318" stroke-width="1.5"/></svg>`,
  obelisk: `<svg viewBox="0 0 64 64"><polygon points="12,46 32,35 52,46 32,58" fill="#394452" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="12,46 32,58 32,60 12,48" fill="#465362" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="32,58 52,46 52,48 32,60" fill="#222933" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="20,46 27,18 32,15 32,52" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="32,52 32,15 37,18 44,46" fill="#394452" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><line x1="32" y1="16" x2="32" y2="51" stroke="#dfd7c3" stroke-width="1.5"/><polygon points="27,18 32,5 37,18 32,22" fill="#2cf6ff" stroke="#111318" stroke-width="2.2" stroke-linejoin="round"/><polygon points="29,16 32,8 35,16" fill="#c6ffff"/><path d="M32 6 L48 14 L41 21 L52 26" fill="none" stroke="#2cf6ff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  radar: `<svg viewBox="0 0 64 64"><polygon points="10,44 32,32 54,44 32,57" fill="#465362" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="10,44 32,57 32,60 10,47" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="32,57 54,44 54,47 32,60" fill="#394452" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="21,44 26,28 38,28 43,44 32,50" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><path d="M16 20 A16 14 0 0 0 46 24 L32 30 Z" fill="#6f7c8c" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><ellipse cx="31" cy="21" rx="15" ry="7" transform="rotate(-14 31 21)" fill="#dfd7c3" stroke="#111318" stroke-width="2.5"/><ellipse cx="31" cy="21" rx="9" ry="4" transform="rotate(-14 31 21)" fill="#465362" stroke="#111318" stroke-width="1.6"/><line x1="31" y1="21" x2="38" y2="9" stroke="#111318" stroke-width="3" stroke-linecap="round"/><circle cx="39" cy="8" r="3" fill="#2cf6ff" stroke="#111318" stroke-width="1.8"/><path d="M44 10 A12 12 0 0 1 52 19 M48 6 A17 17 0 0 1 57 18" fill="none" stroke="#2cf6ff" stroke-width="2" stroke-linecap="round"/></svg>`,
  launchpad: `<svg viewBox="0 0 64 64"><polygon points="8,44 32,31 56,44 32,57" fill="#465362" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="8,44 32,57 32,60 8,47" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="32,57 56,44 56,47 32,60" fill="#394452" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="20,44 32,37 44,44 32,51" fill="#222933" stroke="#111318" stroke-width="2"/><path d="M15 44 L17 14 L23 14 L25 41" fill="none" stroke="#e25236" stroke-width="3.2" stroke-linejoin="round"/><path d="M17 20 L27 20 M16 30 L26 30" stroke="#dfd7c3" stroke-width="2"/><polygon points="28,42 29,14 32,7 35,14 36,42" fill="#dfd7c3" stroke="#111318" stroke-width="2.3" stroke-linejoin="round"/><polygon points="29,14 32,7 35,14" fill="#2cf6ff" stroke="#111318" stroke-width="1.8"/><polygon points="25,42 28,34 28,42" fill="#e25236" stroke="#111318" stroke-width="1.6"/><polygon points="39,42 36,34 36,42" fill="#e25236" stroke="#111318" stroke-width="1.6"/><rect x="44" y="25" width="7" height="17" rx="1.5" fill="#5b6878" stroke="#111318" stroke-width="2.2"/><circle cx="32" cy="45" r="3" fill="#ff9f2d"/></svg>`,
  alloysilo: `<svg viewBox="0 0 64 64"><polygon points="8,42 32,30 56,42 32,56" fill="#465362" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><rect x="13" y="20" width="16" height="24" rx="2" fill="#5b6878" stroke="#111318" stroke-width="2.5"/><rect x="35" y="20" width="16" height="24" rx="2" fill="#465362" stroke="#111318" stroke-width="2.5"/><rect x="17" y="25" width="8" height="14" fill="#3ef7ff" stroke="#111318" stroke-width="1.6"/><rect x="39" y="25" width="8" height="14" fill="#4f98ff" stroke="#111318" stroke-width="1.6"/><path d="M29 30h6M20 17h24" stroke="#e8b339" stroke-width="3" stroke-linecap="round"/></svg>`,
  mcv: `<svg viewBox="0 0 64 64"><polygon points="6,41 24,29 56,34 40,48" fill="#222933" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="10,33 24,22 48,25 52,35 20,40" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="22,15 36,15 44,24 20,24" fill="#e8b339" stroke="#111318" stroke-width="2.2" stroke-linejoin="round"/><rect x="38" y="26" width="10" height="5" fill="#2cf6ff" stroke="#111318" stroke-width="1.6"/><circle cx="16" cy="43" r="6" fill="#181d25" stroke="#111318" stroke-width="2.3"/><circle cx="30" cy="45" r="6" fill="#181d25" stroke="#111318" stroke-width="2.3"/><circle cx="44" cy="42" r="6" fill="#181d25" stroke="#111318" stroke-width="2.3"/></svg>`,
  repairbay: `<svg viewBox="0 0 64 64"><polygon points="7,42 32,29 57,42 32,56" fill="#465362" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="7,42 32,56 32,59 7,45" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="32,56 57,42 57,45 32,59" fill="#394452" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="17,42 32,34 47,42 32,50" fill="#222933" stroke="#111318" stroke-width="2"/><path d="M26 42h12M32 38v8" stroke="#e8b339" stroke-width="3" stroke-linecap="round"/><path d="M14 40 L14 14 L34 14 L39 22" fill="none" stroke="#111318" stroke-width="6" stroke-linejoin="round" stroke-linecap="round"/><path d="M14 40 L14 14 L34 14 L39 22" fill="none" stroke="#dfd7c3" stroke-width="2.8" stroke-linejoin="round" stroke-linecap="round"/><rect x="10" y="25" width="8" height="14" fill="#e8b339" stroke="#111318" stroke-width="2"/><polygon points="36,22 43,22 40,29" fill="#e25236" stroke="#111318" stroke-width="1.8"/><path d="M40 30 L45 34 M40 30 L35 35" stroke="#2cf6ff" stroke-width="2" stroke-linecap="round"/></svg>`,
  sam: `<svg viewBox="0 0 64 64"><polygon points="12,44 32,33 52,44 32,56" fill="#465362" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="12,44 32,56 32,59 12,47" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="32,56 52,44 52,47 32,59" fill="#394452" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="20,42 24,30 40,30 44,42 32,48" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><g transform="rotate(-24 32 26)"><rect x="16" y="16" width="14" height="16" rx="2" fill="#6f7c8c" stroke="#111318" stroke-width="2.4"/><rect x="34" y="16" width="14" height="16" rx="2" fill="#465362" stroke="#111318" stroke-width="2.4"/><circle cx="20" cy="21" r="2.2" fill="#e25236" stroke="#111318" stroke-width="1.2"/><circle cx="26" cy="21" r="2.2" fill="#e25236" stroke="#111318" stroke-width="1.2"/><circle cx="20" cy="27" r="2.2" fill="#f5c438" stroke="#111318" stroke-width="1.2"/><circle cx="26" cy="27" r="2.2" fill="#f5c438" stroke="#111318" stroke-width="1.2"/><circle cx="38" cy="21" r="2.2" fill="#e25236" stroke="#111318" stroke-width="1.2"/><circle cx="44" cy="21" r="2.2" fill="#e25236" stroke="#111318" stroke-width="1.2"/></g></svg>`,
  helipad: `<svg viewBox="0 0 64 64"><polygon points="8,40 32,27 56,40 32,54" fill="#465362" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="8,40 32,54 32,58 8,44" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="32,54 56,40 56,44 32,58" fill="#394452" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="15,40 32,31 49,40 32,49" fill="#2f3947" stroke="#111318" stroke-width="2"/><path d="M25 38 L29 41 M35 38 L39 41 M27 40 L37 40" stroke="#f5c438" stroke-width="2.8" stroke-linecap="round"/><rect x="13" y="21" width="9" height="16" fill="#5b6878" stroke="#111318" stroke-width="2.2"/><rect x="15" y="24" width="5" height="4" fill="#2cf6ff" stroke="#111318" stroke-width="1.4"/><line x1="17" y1="21" x2="17" y2="12" stroke="#111318" stroke-width="2.5"/><circle cx="17" cy="11" r="2.4" fill="#a8ff4a" stroke="#111318" stroke-width="1.4"/><circle cx="51" cy="40" r="2.5" fill="#2cf6ff" stroke="#111318" stroke-width="1.5"/></svg>`,
  extractor: `<svg viewBox="0 0 64 64"><polygon points="8,42 32,29 56,42 32,55" fill="#465362" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><rect x="18" y="16" width="12" height="24" fill="#5b6878" stroke="#111318" stroke-width="2.4"/><rect x="34" y="22" width="12" height="18" fill="#465362" stroke="#111318" stroke-width="2.4"/><path d="M24 16 L24 8 M40 22 L40 13" stroke="#dfd7c3" stroke-width="3" stroke-linecap="round"/><circle cx="24" cy="27" r="4" fill="#2cf6ff" stroke="#111318" stroke-width="2"/><rect x="37" y="28" width="6" height="8" fill="#f5c438" stroke="#111318" stroke-width="1.6"/></svg>`,
  hive: `<svg viewBox="0 0 64 64"><polygon points="10,44 32,33 54,44 32,56" fill="#394452" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="16,42 21,24 43,24 48,42 32,49" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><rect x="20" y="17" width="24" height="11" rx="2" fill="#e25236" stroke="#111318" stroke-width="2.4"/><circle cx="26" cy="22" r="2.2" fill="#2cf6ff"/><circle cx="32" cy="22" r="2.2" fill="#2cf6ff"/><circle cx="38" cy="22" r="2.2" fill="#2cf6ff"/><path d="M18 12 L25 18 M32 9 L32 16 M46 12 L39 18" stroke="#f5c438" stroke-width="2.8" stroke-linecap="round"/></svg>`,
  emptower: `<svg viewBox="0 0 64 64"><polygon points="12,46 32,35 52,46 32,57" fill="#394452" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="22,46 27,20 37,20 42,46 32,51" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><circle cx="32" cy="14" r="6" fill="#2cf6ff" stroke="#111318" stroke-width="2.4"/><circle cx="32" cy="14" r="14" fill="none" stroke="#2cf6ff" stroke-width="2.2" stroke-dasharray="5 3"/><circle cx="32" cy="14" r="20" fill="none" stroke="#c6ffff" stroke-width="1.6" stroke-dasharray="3 4"/></svg>`,
  superweapon: `<svg viewBox="0 0 64 64"><polygon points="8,44 32,31 56,44 32,58" fill="#394452" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="8,44 32,58 32,60 8,46" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="32,58 56,44 56,46 32,60" fill="#222933" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="18,45 25,12 29,12 29,49" fill="#5b6878" stroke="#111318" stroke-width="2.4" stroke-linejoin="round"/><polygon points="35,49 35,12 39,12 46,45" fill="#465362" stroke="#111318" stroke-width="2.4" stroke-linejoin="round"/><rect x="29" y="6" width="6" height="42" fill="#2cf6ff" stroke="#111318" stroke-width="2"/><ellipse cx="32" cy="24" rx="14" ry="4.5" fill="none" stroke="#111318" stroke-width="4"/><ellipse cx="32" cy="24" rx="14" ry="4.5" fill="none" stroke="#e8b339" stroke-width="2"/><ellipse cx="32" cy="34" rx="16" ry="5" fill="none" stroke="#111318" stroke-width="4"/><ellipse cx="32" cy="34" rx="16" ry="5" fill="none" stroke="#2cf6ff" stroke-width="2"/><circle cx="32" cy="6" r="4.5" fill="#c6ffff" stroke="#111318" stroke-width="2"/></svg>`,

  harvester: `<svg viewBox="0 0 64 64"><polygon points="11,34 27,24 44,32 28,42" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="11,34 28,42 28,48 11,40" fill="#465362" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="28,42 44,32 44,40 28,48" fill="#394452" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="16,28 24,22 33,26 25,32" fill="#a8ff4a" stroke="#111318" stroke-width="2" stroke-linejoin="round"/><polygon points="34,26 44,21 53,27 53,38 43,43 34,37" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><path d="M36 26 L44 22 L51 27" fill="none" stroke="#dfd7c3" stroke-width="1.6"/><polygon points="40,28 50,28 50,33 40,33" fill="#2cf6ff" stroke="#111318" stroke-width="1.8"/><polygon points="48,40 58,36 58,45 48,47" fill="#e25236" stroke="#111318" stroke-width="2" stroke-linejoin="round"/><line x1="44" y1="36" x2="52" y2="34" stroke="#e8b339" stroke-width="2.5" stroke-linecap="round"/><circle cx="19" cy="44" r="5.5" fill="#222933" stroke="#111318" stroke-width="2.5"/><circle cx="19" cy="44" r="2" fill="#6f7c8c"/><circle cx="33" cy="48" r="5.5" fill="#222933" stroke="#111318" stroke-width="2.5"/><circle cx="33" cy="48" r="2" fill="#6f7c8c"/><circle cx="46" cy="45" r="5" fill="#222933" stroke="#111318" stroke-width="2.5"/><circle cx="46" cy="45" r="1.8" fill="#6f7c8c"/></svg>`,
  salvager: `<svg viewBox="0 0 64 64"><polygon points="10,36 28,25 46,33 28,44" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="10,36 28,44 28,50 10,42" fill="#465362" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="28,44 46,33 46,41 28,50" fill="#394452" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="16,29 25,23 35,27 26,34" fill="#d9823b" stroke="#111318" stroke-width="2" stroke-linejoin="round"/><path d="M24 25 L34 11 L48 16 L48 25" fill="none" stroke="#111318" stroke-width="5.2" stroke-linecap="round" stroke-linejoin="round"/><path d="M24 25 L34 11 L48 16 L48 25" fill="none" stroke="#e8b339" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/><rect x="43" y="24" width="10" height="5" rx="1.5" fill="#f5b93b" stroke="#111318" stroke-width="1.8"/><polygon points="36,30 47,26 54,32 54,41 44,45 36,39" fill="#5b6878" stroke="#111318" stroke-width="2.4" stroke-linejoin="round"/><circle cx="19" cy="46" r="5.5" fill="#222933" stroke="#111318" stroke-width="2.5"/><circle cx="19" cy="46" r="2" fill="#d9823b"/><circle cx="34" cy="49" r="5.5" fill="#222933" stroke="#111318" stroke-width="2.5"/><circle cx="34" cy="49" r="2" fill="#d9823b"/><circle cx="47" cy="46" r="5" fill="#222933" stroke="#111318" stroke-width="2.5"/><circle cx="47" cy="46" r="1.8" fill="#d9823b"/></svg>`,
  droid: `<svg viewBox="0 0 64 64"><polygon points="14,30 26,22 44,23 52,31 44,38 20,38" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="40,25 51,29 48,34 39,32" fill="#e8b339" stroke="#111318" stroke-width="2" stroke-linejoin="round"/><rect x="44" y="29" width="6" height="3" fill="#2cf6ff" stroke="#111318" stroke-width="1.2"/><rect x="24" y="15" width="14" height="8" rx="1.5" fill="#e25236" stroke="#111318" stroke-width="2.2"/><line x1="36" y1="18" x2="58" y2="12" stroke="#111318" stroke-width="6" stroke-linecap="round"/><line x1="36" y1="18" x2="58" y2="12" stroke="#dfd7c3" stroke-width="2.8" stroke-linecap="round"/><path d="M21 38 L13 48 L16 56 M28 38 L24 49 L27 56 M39 38 L42 49 L39 56 M46 37 L54 47 L51 56" fill="none" stroke="#111318" stroke-width="5.5" stroke-linecap="round" stroke-linejoin="round"/><path d="M21 38 L13 48 L16 56 M28 38 L24 49 L27 56 M39 38 L42 49 L39 56 M46 37 L54 47 L51 56" fill="none" stroke="#6f7c8c" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  rocket: `<svg viewBox="0 0 64 64"><polygon points="10,43 22,36 48,38 54,46 40,54 14,51" fill="#222933" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="16,36 28,28 46,30 48,40 22,42" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><rect x="22" y="13" width="24" height="17" rx="2.5" fill="#e25236" stroke="#111318" stroke-width="2.5"/><circle cx="29" cy="19" r="2.6" fill="#f5c438" stroke="#111318" stroke-width="1.3"/><circle cx="39" cy="19" r="2.6" fill="#f5c438" stroke="#111318" stroke-width="1.3"/><circle cx="29" cy="25" r="2.6" fill="#2cf6ff" stroke="#111318" stroke-width="1.3"/><circle cx="39" cy="25" r="2.6" fill="#2cf6ff" stroke="#111318" stroke-width="1.3"/><rect x="44" y="31" width="7" height="4" fill="#ff463d" stroke="#111318" stroke-width="1.4"/></svg>`,
  engineer: `<svg viewBox="0 0 64 64"><ellipse cx="32" cy="31" rx="21" ry="7" fill="none" stroke="#111318" stroke-width="4.5"/><ellipse cx="32" cy="31" rx="21" ry="7" fill="none" stroke="#2cf6ff" stroke-width="2.2"/><polygon points="19,27 32,19 45,27 42,39 22,39" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><circle cx="32" cy="28" r="5" fill="#f5c438" stroke="#111318" stroke-width="2"/><path d="M22 38 L14 52 M42 38 L50 52 M28 39 L26 54 M36 39 L38 54" stroke="#111318" stroke-width="4.8" stroke-linecap="round"/><path d="M22 38 L14 52 M42 38 L50 52" stroke="#dfd7c3" stroke-width="2.2" stroke-linecap="round"/><path d="M43 32 L56 26" stroke="#111318" stroke-width="5" stroke-linecap="round"/><circle cx="57" cy="25" r="3.4" fill="#2cf6ff" stroke="#111318" stroke-width="1.5"/></svg>`,
  purge: `<svg viewBox="0 0 64 64"><polygon points="9,42 22,34 50,36 55,46 38,54 12,50" fill="#222933" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="14,35 28,24 46,27 49,39 20,41" fill="#465362" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><rect x="14" y="21" width="10" height="14" rx="3" fill="#a8ff4a" stroke="#111318" stroke-width="2.2"/><rect x="26" y="18" width="14" height="11" rx="2" fill="#5b6878" stroke="#111318" stroke-width="2.3"/><line x1="38" y1="23" x2="58" y2="18" stroke="#111318" stroke-width="6.5" stroke-linecap="round"/><line x1="38" y1="23" x2="58" y2="18" stroke="#a8ff4a" stroke-width="3" stroke-linecap="round"/><line x1="39" y1="29" x2="58" y2="25" stroke="#111318" stroke-width="6.5" stroke-linecap="round"/><line x1="39" y1="29" x2="58" y2="25" stroke="#ff6b2b" stroke-width="3" stroke-linecap="round"/></svg>`,
  scout: `<svg viewBox="0 0 64 64"><polygon points="7,39 16,29 33,18 55,29 57,39 39,46 12,44" fill="#cfdbe6" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="21,28 33,20 44,27 25,31" fill="#1c2432" stroke="#111318" stroke-width="1.8" stroke-linejoin="round"/><line x1="46" y1="31" x2="56" y2="33" stroke="#2cf6ff" stroke-width="2.6" stroke-linecap="round"/><line x1="8" y1="35" x2="15" y2="33" stroke="#ff384c" stroke-width="2.4" stroke-linecap="round"/><rect x="20" y="16" width="10" height="5" fill="#465362" stroke="#111318" stroke-width="1.8"/><line x1="29" y1="18" x2="45" y2="14" stroke="#111318" stroke-width="4.5" stroke-linecap="round"/><line x1="29" y1="18" x2="45" y2="14" stroke="#e25236" stroke-width="2.2" stroke-linecap="round"/><circle cx="18" cy="43" r="6.5" fill="#181d25" stroke="#111318" stroke-width="2.5"/><circle cx="18" cy="43" r="2.5" fill="#e8b339"/><circle cx="43" cy="44" r="6.5" fill="#181d25" stroke="#111318" stroke-width="2.5"/><circle cx="43" cy="44" r="2.5" fill="#e8b339"/></svg>`,
  flamer: `<svg viewBox="0 0 64 64"><polygon points="9,40 27,30 51,35 35,48" fill="#222933" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="9,40 35,48 35,53 9,45" fill="#394452" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="14,35 28,26 47,30 34,40" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><rect x="15" y="21" width="10" height="13" rx="4" fill="#e25236" stroke="#111318" stroke-width="2.2"/><rect x="25" y="22" width="10" height="13" rx="4" fill="#f5c438" stroke="#111318" stroke-width="2.2"/><line x1="36" y1="28" x2="53" y2="23" stroke="#111318" stroke-width="6.5" stroke-linecap="round"/><line x1="36" y1="28" x2="53" y2="23" stroke="#dfd7c3" stroke-width="3" stroke-linecap="round"/><path d="M53 23 C57 18, 62 21, 59 26 C57 29, 54 27, 53 23 Z" fill="#ff6b2b" stroke="#111318" stroke-width="1.6"/></svg>`,
  tank: `<svg viewBox="0 0 64 64"><polygon points="8,41 26,31 54,35 36,48" fill="#222933" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="8,41 36,48 36,53 8,46" fill="#394452" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="36,48 54,35 54,41 36,53" fill="#222933" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="12,35 28,25 50,29 36,40" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="12,35 36,40 36,44 12,39" fill="#465362" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><line x1="15" y1="35" x2="35" y2="39" stroke="#e25236" stroke-width="2.2"/><polygon points="20,25 31,18 43,21 38,29 24,29" fill="#6f7c8c" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><path d="M22 25 L31 19 L41 21" fill="none" stroke="#dfd7c3" stroke-width="1.6"/><circle cx="30" cy="23" r="2.6" fill="#e8b339" stroke="#111318" stroke-width="1.5"/><line x1="39" y1="23" x2="59" y2="15" stroke="#111318" stroke-width="6.5" stroke-linecap="round"/><line x1="39" y1="23" x2="59" y2="15" stroke="#dfd7c3" stroke-width="3.2" stroke-linecap="round"/></svg>`,
  siege: `<svg viewBox="0 0 64 64"><polygon points="15,29 28,18 45,21 44,34 26,38 15,34" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="28,18 45,21 44,29 26,28" fill="#6f7c8c" stroke="#111318" stroke-width="2.2" stroke-linejoin="round"/><path d="M18 28 L28 19 L43 22" fill="none" stroke="#dfd7c3" stroke-width="1.6"/><polygon points="17,29 26,31 25,36 16,34" fill="#e25236" stroke="#111318" stroke-width="1.8"/><rect x="33" y="14" width="7" height="5" fill="#e8b339" stroke="#111318" stroke-width="1.8"/><line x1="38" y1="20" x2="58" y2="7" stroke="#111318" stroke-width="7.5" stroke-linecap="round"/><line x1="38" y1="20" x2="58" y2="7" stroke="#dfd7c3" stroke-width="3.8" stroke-linecap="round"/><path d="M23 36 L16 46 L21 55 M38 35 L46 45 L42 55" fill="none" stroke="#111318" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/><path d="M23 36 L16 46 L21 55 M38 35 L46 45 L42 55" fill="none" stroke="#465362" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/><path d="M14 55h12M37 55h12" stroke="#111318" stroke-width="4" stroke-linecap="round"/></svg>`,
  gunship: `<svg viewBox="0 0 64 64"><ellipse cx="16" cy="24" rx="10" ry="3.5" fill="#2cf6ff" fill-opacity="0.35" stroke="#111318" stroke-width="2"/><ellipse cx="48" cy="24" rx="10" ry="3.5" fill="#2cf6ff" fill-opacity="0.35" stroke="#111318" stroke-width="2"/><line x1="16" y1="28" x2="48" y2="28" stroke="#111318" stroke-width="5" stroke-linecap="round"/><line x1="16" y1="28" x2="48" y2="28" stroke="#6f7c8c" stroke-width="2.5" stroke-linecap="round"/><polygon points="24,22 32,16 40,22 38,44 32,50 26,44" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="28,28 36,28 35,38 29,38" fill="#2cf6ff" stroke="#111318" stroke-width="1.8"/><polygon points="27,44 37,44 34,54 30,54" fill="#e25236" stroke="#111318" stroke-width="2"/><line x1="32" y1="48" x2="32" y2="59" stroke="#111318" stroke-width="4" stroke-linecap="round"/><line x1="32" y1="48" x2="32" y2="59" stroke="#dfd7c3" stroke-width="1.8" stroke-linecap="round"/></svg>`,
  interceptor: `<svg viewBox="0 0 64 64" stroke="#111318" stroke-width="2.4" stroke-linejoin="round"><path d="M32 4 39 27 58 42 58 47 38 43 43 56 21 56 26 43 6 47 6 42 25 27Z" fill="#8894a2"/><path d="M32 5 39 32 38 51H26L25 32Z" fill="#465362"/><path d="M32 14 36 31 32 35 28 31Z" fill="#2cf6ff"/><path d="M24 33 10 44 23 40ZM40 33 54 44 41 40Z" fill="#f5c438" stroke="none"/><path d="M27 51H37L35 60H29Z" fill="#e25236"/></svg>`,
  dropship: `<svg viewBox="0 0 64 64" stroke="#111318" stroke-width="2.4" stroke-linejoin="round"><path d="M9 16H55V24H9ZM9 40H55V48H9Z" fill="#8894a2"/><g fill="#465362"><circle cx="12" cy="18" r="9"/><circle cx="52" cy="18" r="9"/><circle cx="12" cy="46" r="9"/><circle cx="52" cy="46" r="9"/></g><path d="M20 16 26 7H38L44 16V50L38 57H26L20 50Z" fill="#667588"/><path d="M23 22 28 12H36L41 22Z" fill="#2cf6ff"/><path d="M25 29H39V47H25Z" fill="#f5c438"/><path d="M25 35H39M25 41H39M8 18H16M48 18H56M8 46H16M48 46H56"/></svg>`,
  logistics: `<svg viewBox="0 0 64 64" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"><path fill="#364251" d="M5 38 30 21 59 28 59 42 33 56 5 50z"/><path fill="#e25236" d="M5 38 30 21 59 28 33 45z"/><path stroke="#ffe69b" stroke-width="4" d="m14 35 16 4m-8-9 16 4m-8-9 16 4"/><path fill="#9eff38" d="M28 4h8v6h6v8h-6v6h-8v-6h-6v-8h6z"/></svg>`,
  leviathan: `<svg viewBox="0 0 64 64" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"><ellipse cx="32" cy="42" rx="29" ry="13" stroke="#2cf6ff" fill="none" stroke-dasharray="8 3"/><path fill="#536578" d="m8 34 24-9 24 9v7l-24 8-24-8z"/><path fill="#f5c438" d="m15 15 11 12 6-20 6 20 11-12-4 20-13 5-13-5z"/><path fill="#c6ffff" d="m32 23 5 7-5 6-5-6z"/></svg>`,
  swarmer: `<svg viewBox="0 0 64 64"><polygon points="8,42 24,31 54,35 38,49" fill="#222933" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="14,35 27,25 48,29 36,39" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><rect x="19" y="22" width="24" height="10" rx="2" fill="#e25236" stroke="#111318" stroke-width="2.3"/><polygon points="15,12 24,17 19,21" fill="#2cf6ff" stroke="#111318" stroke-width="1.7"/><polygon points="29,8 37,14 31,18" fill="#f5c438" stroke="#111318" stroke-width="1.7"/><polygon points="43,12 52,18 45,21" fill="#2cf6ff" stroke="#111318" stroke-width="1.7"/><path d="M19 19 L25 24 M32 16 L32 23 M45 19 L39 24" stroke="#2cf6ff" stroke-width="1.8" stroke-dasharray="2 2"/></svg>`,
  empwalker: `<svg viewBox="0 0 64 64"><polygon points="18,22 32,14 46,22 43,35 21,35" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><circle cx="32" cy="18" r="6" fill="#2cf6ff" stroke="#111318" stroke-width="2.2"/><circle cx="32" cy="18" r="14" fill="none" stroke="#2cf6ff" stroke-width="2" stroke-dasharray="4 3"/><path d="M23 35 L17 55 M41 35 L47 55" stroke="#111318" stroke-width="6.5" stroke-linecap="round"/><path d="M23 35 L17 55 M41 35 L47 55" stroke="#465362" stroke-width="3.2" stroke-linecap="round"/></svg>`,
  railgun: `<svg viewBox="0 0 64 64"><polygon points="8,41 26,31 54,35 36,48" fill="#222933" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><ellipse cx="30" cy="49" rx="18" ry="4" fill="none" stroke="#2cf6ff" stroke-width="2.4"/><polygon points="15,34 30,24 48,28 35,38" fill="#6f7c8c" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><line x1="34" y1="25" x2="60" y2="15" stroke="#111318" stroke-width="7" stroke-linecap="round"/><line x1="34" y1="25" x2="60" y2="15" stroke="#2cf6ff" stroke-width="2.6" stroke-linecap="round"/><line x1="35" y1="29" x2="60" y2="19" stroke="#dfd7c3" stroke-width="2.2" stroke-linecap="round"/></svg>`,

  upg_rad_shield: `<svg viewBox="0 0 64 64"><polygon points="32,8 52,16 50,37 32,56 14,37 12,16" fill="#5b6878" stroke="#111318" stroke-width="3" stroke-linejoin="round"/><polygon points="32,14 46,20 44,35 32,48 20,35 18,20" fill="#dfd7c3" stroke="#111318" stroke-width="2.2" stroke-linejoin="round"/><circle cx="32" cy="30" r="6" fill="#a8ff4a" stroke="#111318" stroke-width="2"/><path d="M32 18v6M22 36l5-3M42 36l-5-3" stroke="#111318" stroke-width="2.5" stroke-linecap="round"/></svg>`,
  upg_harv_boost: `<svg viewBox="0 0 64 64"><polygon points="10,42 24,26 42,26 54,42 42,50 22,50" fill="#465362" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="16,42 26,30 38,30 48,42" fill="#e8b339" stroke="#111318" stroke-width="2" stroke-linejoin="round"/><polygon points="26,26 32,12 38,26" fill="#a8ff4a" stroke="#111318" stroke-width="2.2" stroke-linejoin="round"/><path d="M12 18h12M8 24h10M44 18h12" stroke="#2cf6ff" stroke-width="2.6" stroke-linecap="round"/></svg>`,
  upg_crystal_cracking: `<svg viewBox="0 0 64 64"><polygon points="14,50 18,22 46,22 50,50" fill="#2d3a46" stroke="#111318" stroke-width="2.6" stroke-linejoin="round"/><polygon points="32,8 44,24 38,44 26,44 20,24" fill="#a8ff4a" stroke="#111318" stroke-width="2.4" stroke-linejoin="round"/><polygon points="32,14 38,24 34,38 30,38 26,24" fill="#2cf6ff" stroke="#111318" stroke-width="1.6"/><path d="M10 30 L20 26 M54 30 L44 26 M24 50 L40 50" stroke="#f5c438" stroke-width="2.8" stroke-linecap="round"/></svg>`,
  upg_scrap_smelting: `<svg viewBox="0 0 64 64"><path d="M12 24 H52 L46 50 H18 Z" fill="#465362" stroke="#111318" stroke-width="2.8" stroke-linejoin="round"/><path d="M18 28 H46 L42 44 H22 Z" fill="#e25236" stroke="#111318" stroke-width="2"/><path d="M24 32 C28 24 36 24 40 32 C38 39 26 39 24 32 Z" fill="#f5c438" stroke="#111318" stroke-width="1.8"/><path d="M22 10 L26 20 M32 8 L32 19 M42 10 L38 20" stroke="#f5b93b" stroke-width="2.8" stroke-linecap="round"/></svg>`,
  upg_logistics_net: `<svg viewBox="0 0 64 64"><polygon points="32,10 52,21 52,43 32,54 12,43 12,21" fill="#182a34" stroke="#111318" stroke-width="2.8" stroke-linejoin="round"/><path d="M32 18 L46 26 L46 38 L32 46 L18 38 L18 26 Z" fill="none" stroke="#2cf6ff" stroke-width="2.4"/><path d="M32 18 V46 M18 26 L46 38 M46 26 L18 38" stroke="#f5c438" stroke-width="2" stroke-linecap="round"/><circle cx="32" cy="18" r="3.5" fill="#a8ff4a" stroke="#111318" stroke-width="1.6"/><circle cx="46" cy="38" r="3.5" fill="#2cf6ff" stroke="#111318" stroke-width="1.6"/><circle cx="18" cy="38" r="3.5" fill="#2cf6ff" stroke="#111318" stroke-width="1.6"/><circle cx="32" cy="32" r="4.5" fill="#f5c438" stroke="#111318" stroke-width="1.8"/></svg>`,
  upg_armor_hp: `<svg viewBox="0 0 64 64"><polygon points="12,18 32,10 52,18 52,44 32,54 12,44" fill="#465362" stroke="#111318" stroke-width="3" stroke-linejoin="round"/><polygon points="18,23 32,17 46,23 46,41 32,47 18,41" fill="#6f7c8c" stroke="#111318" stroke-width="2.2" stroke-linejoin="round"/><path d="M24 31 L32 25 L40 31 M24 38 L32 32 L40 38" fill="none" stroke="#f5c438" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  upg_voltaic_ammo: `<svg viewBox="0 0 64 64"><polygon points="18,48 36,16 48,14 46,26 28,52" fill="#5b6878" stroke="#111318" stroke-width="2.6" stroke-linejoin="round"/><polygon points="36,16 48,14 46,26" fill="#2cf6ff" stroke="#111318" stroke-width="2.2" stroke-linejoin="round"/><path d="M14 26 L26 22 L22 34 L34 30" fill="none" stroke="#2cf6ff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/><path d="M40 38 L52 34 L46 46 L56 44" fill="none" stroke="#c6ffff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  upg_sensors: `<svg viewBox="0 0 64 64"><circle cx="32" cy="32" r="19" fill="#222933" stroke="#111318" stroke-width="3"/><circle cx="32" cy="32" r="12" fill="none" stroke="#2cf6ff" stroke-width="2.4"/><circle cx="32" cy="32" r="5" fill="#a8ff4a" stroke="#111318" stroke-width="2"/><path d="M32 8v10M32 46v10M8 32h10M46 32h10" stroke="#dfd7c3" stroke-width="2.8" stroke-linecap="round"/></svg>`,
  upg_sat_optics: `<svg viewBox="0 0 64 64"><rect x="24" y="24" width="16" height="16" rx="2" fill="#5b6878" stroke="#111318" stroke-width="2.5"/><rect x="6" y="26" width="15" height="12" fill="#2cf6ff" stroke="#111318" stroke-width="2.2"/><rect x="43" y="26" width="15" height="12" fill="#2cf6ff" stroke="#111318" stroke-width="2.2"/><path d="M32 40 L20 56 L44 56 Z" fill="#a8ff4a" fill-opacity="0.4" stroke="#111318" stroke-width="2"/></svg>`,
  upg_ai_telemetry: `<svg viewBox="0 0 64 64"><polygon points="32,10 52,22 52,42 32,54 12,42 12,22" fill="#182a34" stroke="#111318" stroke-width="2.8"/><circle cx="32" cy="32" r="9" fill="none" stroke="#2cf6ff" stroke-width="2.6"/><path d="M16 18 L24 24 M48 18 L40 24 M16 46 L24 40 M48 46 L40 40" stroke="#f5c438" stroke-width="2.4" stroke-linecap="round"/><circle cx="32" cy="32" r="3.5" fill="#c6ffff"/></svg>`,
  upg_swarm_ai: `<svg viewBox="0 0 64 64"><circle cx="32" cy="34" r="10" fill="#e25236" stroke="#111318" stroke-width="2.4"/><polygon points="14,18 23,14 21,24" fill="#2cf6ff" stroke="#111318" stroke-width="2"/><polygon points="41,14 50,18 43,24" fill="#2cf6ff" stroke="#111318" stroke-width="2"/><polygon points="27,48 37,48 32,58" fill="#f5c438" stroke="#111318" stroke-width="2"/></svg>`,
  upg_power_grid: `<svg viewBox="0 0 64 64"><rect x="10" y="18" width="14" height="30" rx="3" fill="#465362" stroke="#111318" stroke-width="2.5"/><rect x="40" y="18" width="14" height="30" rx="3" fill="#465362" stroke="#111318" stroke-width="2.5"/><rect x="14" y="24" width="6" height="18" fill="#a8ff4a" stroke="#111318" stroke-width="1.5"/><rect x="44" y="24" width="6" height="18" fill="#2cf6ff" stroke="#111318" stroke-width="1.5"/><polygon points="34,12 24,33 32,33 29,52 41,29 33,29" fill="#f5c438" stroke="#111318" stroke-width="2.4" stroke-linejoin="round"/></svg>`,
  upg_edict_overdrive: `<svg viewBox="0 0 64 64"><polygon points="32,8 54,20 54,44 32,56 10,44 10,20" fill="#231630" stroke="#111318" stroke-width="2.8" stroke-linejoin="round"/><polygon points="35,14 21,35 31,35 27,51 44,29 34,29" fill="#f5b93b" stroke="#111318" stroke-width="2.3" stroke-linejoin="round"/><path d="M16 23 L22 26 M48 23 L42 26 M16 41 L22 38 M48 41 L42 38" stroke="#c842ff" stroke-width="2.5" stroke-linecap="round"/></svg>`,
  upg_edict_silent_grid: `<svg viewBox="0 0 64 64"><polygon points="32,8 54,20 54,44 32,56 10,44 10,20" fill="#12212b" stroke="#111318" stroke-width="2.8" stroke-linejoin="round"/><circle cx="32" cy="32" r="13" fill="none" stroke="#2cf6ff" stroke-width="2.4" stroke-dasharray="5 3"/><circle cx="32" cy="32" r="6" fill="#c842ff" stroke="#111318" stroke-width="2"/><line x1="17" y1="47" x2="47" y2="17" stroke="#2cf6ff" stroke-width="2.8" stroke-linecap="round"/></svg>`,
  upg_edict_scorched: `<svg viewBox="0 0 64 64"><polygon points="32,8 54,20 54,44 32,56 10,44 10,20" fill="#2b1218" stroke="#111318" stroke-width="2.8" stroke-linejoin="round"/><path d="M32 13 C39 22 46 27 44 38 C43 45 38 49 32 49 C26 49 21 45 20 38 C18 27 25 22 32 13 Z" fill="#ff4757" stroke="#111318" stroke-width="2.2" stroke-linejoin="round"/><path d="M32 24 C36 29 38 34 36 40 C35 43 29 43 28 40 C26 34 28 29 32 24 Z" fill="#f5b93b" stroke="#111318" stroke-width="1.6"/></svg>`,
  emp_shockwave: `<svg viewBox="0 0 64 64"><circle cx="32" cy="32" r="22" fill="#122b36" stroke="#111318" stroke-width="3"/><circle cx="32" cy="32" r="14" fill="none" stroke="#2cf6ff" stroke-width="2.5" stroke-dasharray="4 3"/><polygon points="34,14 23,34 31,34 28,50 41,29 33,29" fill="#2cf6ff" stroke="#111318" stroke-width="2"/></svg>`,
  recon_sweep: `<svg viewBox="0 0 64 64"><circle cx="32" cy="32" r="21" fill="#182a34" stroke="#111318" stroke-width="3"/><circle cx="32" cy="32" r="13" fill="none" stroke="#2cf6ff" stroke-width="2.2" stroke-dasharray="4 3"/><path d="M32 32 L50 20 A21 21 0 0 1 52 38 Z" fill="#2cf6ff" fill-opacity="0.45"/><circle cx="32" cy="32" r="4" fill="#c6ffff" stroke="#111318" stroke-width="2"/></svg>`,
  catalyst_strike: `<svg viewBox="0 0 64 64"><polygon points="24,8 40,8 37,42 27,42" fill="#2cf6ff" stroke="#111318" stroke-width="2.5"/><polygon points="29,8 35,8 34,42 30,42" fill="#c6ffff"/><ellipse cx="32" cy="48" rx="22" ry="8" fill="#a8ff4a" fill-opacity="0.45" stroke="#111318" stroke-width="2.4"/><path d="M14 48 L22 36 M50 48 L42 36 M32 56 L32 44" stroke="#2cf6ff" stroke-width="2.6" stroke-linecap="round"/></svg>`,
  squad: `<svg viewBox="0 0 64 64"><circle cx="22" cy="20" r="6" fill="#5b6878" stroke="#111318" stroke-width="2.5"/><circle cx="42" cy="20" r="6" fill="#465362" stroke="#111318" stroke-width="2.5"/><circle cx="32" cy="25" r="7" fill="#6f7c8c" stroke="#111318" stroke-width="2.5"/><path d="M28 22 L36 22" stroke="#2cf6ff" stroke-width="2.5"/><path d="M14 48 L18 32 L46 32 L50 48 Z" fill="#e25236" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><path d="M19 33 L45 33" stroke="#dfd7c3" stroke-width="1.5"/></svg>`,
};

export function getEntityIconHtml(
  id: string | null | undefined,
  iconMap: Record<string, string> | null = null
): string {
  const url = iconMap && id ? iconMap[id] : null;
  if (url) {
    return `<img class="card-icon-img" src="${url}" alt="" draggable="false" style="width:100%;height:100%;object-fit:contain;display:block;border-radius:3px;">`;
  }
  return (id && EMBLEM_SVGS[id]) || '';
}

/** Names the level only. Frame times do not tell why the game was slow, so no cause such as heat. */
export function autoTuneLabel(level: number): string {
  return t('uiHud.perf.autoTune', { level }, `AUTO-TUNE · L${level}`);
}

/**
 * Updates the compact `#hud-perf-pill` performance governor indicator.
 * Hidden when `level === 0` or governor is disabled; displays amber (`data-level="1"`)
 * or crimson (`data-level="2"`) pill with an accessible tooltip otherwise.
 */
export function updatePerfGovernorPill(
  state: PerfGovernorState | null | undefined,
  pillEl: HTMLElement | null = null
): HTMLElement | null {
  const el = pillEl || (typeof document !== 'undefined' ? document.getElementById('hud-perf-pill') : null);
  if (!el) return null;

  const enabled = state?.enabled !== false;
  const rawLevel = enabled ? Number(state?.level) || 0 : 0;
  // The governor reports levels 0 to 4; the body carries the real level, the pill shows two tones.
  const reliefLevel = Math.max(0, Math.min(4, Math.round(rawLevel)));
  const level = Math.min(2, reliefLevel);
  const pressure = String(state?.pressureState || 'nominal');
  const source = String(state?.source || 'frame-time');

  el.dataset.level = String(level);
  el.dataset.pressure = pressure;
  el.dataset.source = source;
  if (typeof document !== 'undefined' && document.body) {
    document.body.dataset.perfLevel = String(reliefLevel);
  }

  if (!enabled || level === 0) {
    if (!el.hidden) el.hidden = true;
    el.setAttribute('aria-hidden', 'true');
    el.dataset.tooltip = t(
      'uiHud.perf.nominalTooltip',
      undefined,
      'System load nominal — full graphics settings active.'
    );
    return el;
  }

  const label = autoTuneLabel(reliefLevel);
  const adjustments: string[] = [];
  if (typeof state?.dprScale === 'number' && state.dprScale < 1) {
    adjustments.push(`DPR ×${state.dprScale.toFixed(2)}`);
  }
  if (typeof state?.particleScale === 'number' && state.particleScale < 1) {
    adjustments.push(`FX ${Math.round(state.particleScale * 100)}%`);
  }
  if (typeof state?.maxPointLights === 'number') {
    adjustments.push(t('uiHud.perf.lightsCount', { count: state.maxPointLights }, `${state.maxPointLights} lights`));
  }
  if (state?.allowRtGi === false) {
    adjustments.push(t('uiHud.perf.neonGiPaused', undefined, 'Neon GI paused'));
  }
  const scaledItems = adjustments.length
    ? adjustments.join(', ')
    : t('uiHud.perf.effectsFallback', undefined, 'effects');
  const tooltip = t(
    'uiHud.perf.highLoadTooltip',
    { items: scaledItems },
    `Low frame rate — temporarily reduced: ${scaledItems}. Full quality returns when the frame rate recovers.`
  );

  if (el.hidden) el.hidden = false;
  el.removeAttribute('aria-hidden');
  el.dataset.tooltip = tooltip;
  el.setAttribute('aria-label', `${label}: ${tooltip}`);

  let dot = el.querySelector('.perf-pill-dot');
  let lbl = el.querySelector('.perf-pill-label');
  if (!dot || !lbl) {
    el.replaceChildren();
    dot = document.createElement('span');
    dot.className = 'perf-pill-dot';
    dot.setAttribute('aria-hidden', 'true');
    lbl = document.createElement('span');
    lbl.className = 'perf-pill-label';
    el.append(dot, lbl);
  }
  if (lbl.textContent !== label) {
    lbl.textContent = label;
  }

  if (typeof document !== 'undefined') {
    refreshActiveTooltip(document.getElementById('build-info-card'));
  }
  return el;
}

/** Ribbon tooltip plate content from a trigger's `data-tip*` attributes (#130). */
export function getRibbonTip(data: { tip?: string; tipDetail?: string; tipKeys?: string }): {
  title: string;
  detail: string;
  keys: string[];
} {
  return {
    title: data.tip || '',
    detail: data.tipDetail || '',
    keys: (data.tipKeys || '').split(/\s+/).filter(Boolean),
  };
}

export function formatHudCampaignDesc(
  sim: HudSimLike | null | undefined,
  kind: string,
  defId: string,
  rawDesc: string,
  factionId: string
): string {
  const playerTeam = sim?.localTeam ?? sim?.playerTeam ?? 0;
  const policy = getCampaignChapterRosterForTeam(sim as unknown as CampaignRosterSimLike, playerTeam);
  if (!policy || !policy.hasHiddenFuturePlans) return rawDesc;
  return formatCampaignSafeDescription(policy, kind, defId, rawDesc, {
    getBuildingName: (id) => getDefName(BUILDINGS[id], factionId) || id,
    getUnitName: (id) => getDefName(UNITS[id], factionId) || id,
    getResearchName: (id) => getDefName(RESEARCH[id], factionId) || id,
    getPowerName: (id) => getDefName(POWERS[id], factionId) || id,
    getYardTierName: (tier) => getYardTierName(tier, factionId),
  });
}
