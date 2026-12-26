import { uiById, mountView } from './deferredDom.js';
import { hudInfoCard, presenting, presentInfoCard } from './hud/infoCard.js';
import { disposeDom, listenerOptions, ownCleanup, ownObserver } from './lifetime.js';
import { getActiveUiScale } from './uiScale.js';
/**
 * HUD Controller + 2D Comic Overlay Renderer (#ui-overlay).
 * Manages the 260px Command Sidebar, Vertical Power Meter, Production Cards with custom SVGs,
 * Selected Inspector Card, Top-Left Tactical Strip, and 2D screen-space popups/marquee/markers.
 */
import { LEGENDS } from '../game/legendRoster.js';
import { drawLegendSignals } from './legendSignals.js';
import { portrait } from './legendHud.js';
import {
  FACTIONS,
  BUILDINGS,
  MAPS,
  SIEGE_PROTOCOL_CONFIG,
  UNITS,
  RESEARCH,
  POWERS,
  UI_CATEGORIES,
  BASE_ALLOY_STORAGE,
  MAX_TOTAL_POP_CAP,
  VETERANCY,
  YARD_TIERS,
  FACILITY_TIERS,
  SILO_TIER2_UPGRADE,
  LAUNCHPAD_CONFIG,
  SALVAGE_SMELTER_RATE,
  SMELTER_ALLOY_PER_SEC,
  SMELTER_VTX_PER_ALLOY,
  SMELTER_VTX_RESERVE_FRAC,
  SALVAGE_RELAY_RATE,
  SALVAGE_RELAY_RAW_SCRAP_RATE,
  SALVAGE_RELAY_VTX_RATE,
  SALVAGE_RELAY_RAW_VTX_RATE,
  getDefName,
  getDefShort,
  getDefDesc,
  getFactionBuildingOrder,
  getFactionResearchOrder,
  getFactionUnitOrder,
  getYardTierName,
  getVetRankName,
  getUiTabLabel,
  getUiCategoryLabel,
  getNomadicReserveScale,
  getGauntletLoadoutSpec,
  normalizeNomadicConfig,
  normalizeGauntletConfig,
  resolveBuildingDef,
  resolveResearchDef,
  resolveUnitDef,
} from '../game/config.js';
import {
  evaluateGauntletMedal,
  isArmyUnit,
  isGauntletCombatOrSpecialistUnit,
  isHarvesterDockUnit,
  isSalvagerDockUnit,
} from '../game/tacticalGauntletSystem.js';
import { PALETTE, getActiveColorblindMode, getSemanticPalette, getTeamColor } from '../assets/palette.js';
import {
  DEFAULT_KEYBINDS,
  formatKeyCodeLabel,
  keyCodeToAriaShortcut,
  normalizeKeybindMap,
  type KeybindMap,
} from '../game/input.js';
import { MAP_SIZE, TILE_SIZE, clamp, projectToScreen, type ScreenProjection } from '../engine/math.js';
import { listAmbientSoundtrackTracks } from '../engine/music.js';
import { PICK_HEIGHT } from '../game/mapObjects.js';
import { paintSiteReadout, siteReadout } from './siteReadout.js';
import { airliftActions, drawAirliftRange, passengerManifest } from './airliftHud.js';
import { acceptsStance, LogisticsBayStrip } from './supportHud.js';
import { yardCapacity } from '../game/sim/population.js';
import { canDecommissionLeviathan, commandCoreOffer } from '../game/sim/commandCore.js';
import { LOGISTICS } from '../game/sim/logisticsConfig.js';
import {
  formatCampaignSafeDescription,
  getCampaignChapterRosterForTeam,
  getCampaignHudRosterView,
  isChitinMorphEarned,
  type CampaignHudRosterView,
  type CampaignPowerId,
  type CampaignProductionTabId,
  type CampaignRosterSimLike,
  type RustbornPackableFacilityType,
} from '../game/campaign/chapterRoster.js';
import {
  collectCampaignWorldMarkers,
  isCampaignDetachmentSelectionMode,
  type CampaignScenarioEngine,
} from '../game/campaign/runtime/index.js';
import { campaignFieldIdentity } from '../game/campaign/runtime/fieldIdentity.js';
import type { CampaignGameMap } from '../game/map/campaign/types.js';
import { repairControl, repairModeLabel } from './repairControl.js';
import { DROPSHIP_CAPACITY } from '../game/sim/airliftRules.js';
import { UPKEEP_GRACE_SEC, upkeepFactor } from '../game/sim/upkeep.js';
import {
  getEntityBadgeIcon,
  getEntityInspectorData,
  getMultiSelectionSummary,
  sapperRepairDetails,
  STARSHIP_PHASE_LABELS,
  wonderRepairDetails,
} from '../game/entityStats.js';
import {
  getLocalizedFactionDesc,
  getLocalizedFactionName,
  getLocalizedFactionShort,
  getLocalizedTrackMood,
  getLocalizedTrackTag,
  getLocalizedTrackTitle,
} from '../i18n/catalogFormat.js';
import { formatInteger, formatList, formatNumber, t } from '../i18n/format.js';
import {
  formatGauntletCheckpointLabel,
  formatGauntletObjectiveLabel,
  formatSimAlert,
  formatSimPopup,
} from '../i18n/simFormat.js';
import { ExpansionHud } from './expansionHud.js';
import {
  HudV2,
  formatRatePerMin,
  formatThreatClassLabel,
  formatWaveCompositionPreview,
  hasSiegeWaveIntel,
} from './hudV2.js';
import { drawRankGlints, drawConditionGlints, drawScanGlint, traceOrderTicks } from './unitGlints.js';
import {
  isAlertForViewer,
  isEnemySleeperHiddenToViewer,
  isEnemyUnitConcealedToViewer,
  type VisibilityBuildingLike,
  type VisibilitySimLike,
  type VisibilityUnitLike,
} from '../game/visibilityHelpers.js';
import { buildingFootprintVisible, getRememberedEnemyBuildingById } from '../game/fogMemory.js';
import { shouldShowAlertTicker, type AlertToastOptions } from './alertStack.js';
import {
  collectSelectedAliveEntities,
  computeNomadicReserveMetrics,
  isTeamResearchDone,
  resolveGauntletPointCoords,
  resolveTacticalGauntletContext,
  tallyGauntletObjectives,
} from '../net/modeTelemetry.js';
import { reserveButtonLabels, setToggleLabel, formatCeilClockMmSs, formatPopupText, writeText } from './domUtils.js';
import { getBonusIconSvg } from './bonusIcons.js';
import {
  attachFallbackTooltip,
  closePopover,
  installSafariHintGuard,
  isPopoverOpen,
  openPopover,
  positionAnchoredFallback,
  refreshActiveTooltip,
  supportsAnchorPositioning,
  supportsNativePopover,
  wirePopoverAria,
} from './popoverHelpers.js';
import type {
  BuildingDef,
  CitadelBreachPhase,
  DoomsdayAnnouncement,
  DoomsdayTelemetryState,
  DoomsdayTelemetryStrike,
  FactionId,
  GauntletCheckpoint,
  GauntletMedal,
  GauntletObjective,
  GauntletSectorSummary,
  HudCallbacks,
  MonolithSiegeState,
  NomadicConfig,
  NomadicOasisEntry,
  PowerDef,
  ResearchDef,
  SiegeRole,
  SimulationLike,
  UnitDef,
  UnitState,
  WavePhase,
  WaveSurvivalSnapshot,
} from '../game/types.js';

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

function resolveHudTeamColorHex(sim: HudSimLike | null | undefined, teamId: number): string {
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
export function getCurrentOrderTarget(u: Record<string, any>, sim?: Record<string, any> | null): OrderPathPoint | null {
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
      // The sim keeps chasing a target that slips into fog; the line must not follow it there.
      if (
        point &&
        target?.kind !== 'building' &&
        target?.team !== u.team &&
        typeof sim?.fog?.isWorldVisible === 'function' &&
        !sim.fog.isWorldVisible(point.x, point.z)
      ) {
        return null;
      }
      return point;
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
export function getOrderPathPoints(u: Record<string, any>, sim?: Record<string, any> | null): OrderPathPoint[] {
  const here = { x: u.wx ?? u.x ?? 0, z: u.wz ?? u.z ?? 0 };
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
  const goal = landing ?? getCurrentOrderTarget(u, sim);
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

const MAP_OBJECT_EMBLEMS: Record<string, string> = {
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

const TAB_SVGS: Record<string, string> = {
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
function autoTuneLabel(level: number): string {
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

function formatHudCampaignDesc(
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

export class HUDController {
  overlayCanvas: HTMLCanvasElement;
  overlayCtx: CanvasRenderingContext2D | null;
  cb: HudControllerCallbacks;

  activeTab: string;
  readOnlyMode: boolean = false;
  _builtTab: string | null;
  _builtFaction: string | null = null;
  _cards: Map<string, ProductionCardEntry>;

  appEl: HTMLElement | null;
  clockEl: HTMLElement | null;
  alertBtn: HTMLButtonElement | null;
  alertTextEl: HTMLElement | null;
  btnHarv: HTMLButtonElement | null;
  btnSalv: HTMLButtonElement | null;
  btnArmy: HTMLButtonElement | null;
  btnHome: HTMLButtonElement | null;
  harvCountEl: HTMLElement | null;
  salvCountEl: HTMLElement | null;
  armyCountEl: HTMLElement | null;
  orbitalPillEl: HTMLElement | null;
  orbitalTextEl: HTMLElement | null;
  envPillEl: HTMLElement | null;
  envIconEl: HTMLElement | null;
  envTextEl: HTMLElement | null = document.getElementById('env-status-text');
  waveTrackerPillEl: HTMLElement | null = uiById('wave-tracker-pill');
  waveNumEl: HTMLElement | null = uiById('wave-tracker-num');
  wavePhaseEl: HTMLElement | null = uiById('wave-tracker-phase');
  waveTimerEl: HTMLElement | null = uiById('wave-tracker-timer');
  waveProgressEl: HTMLElement | null = uiById('wave-tracker-progress');
  waveFillEl: HTMLElement | null = uiById('wave-tracker-fill');
  waveHostilesEl: HTMLElement | null = uiById('wave-tracker-hostiles');
  waveEventEl: HTMLElement | null = uiById('wave-tracker-event');
  waveScoreEl: HTMLElement | null = uiById('wave-tracker-score');
  waveTelegraphBannerEl: HTMLElement | null = uiById('wave-telegraph-banner');
  waveTelegraphThreatEl: HTMLElement | null = uiById('wave-telegraph-threat');
  waveTelegraphPortalsEl: HTMLElement | null = uiById('wave-telegraph-portals');
  waveTelegraphCompEl: HTMLElement | null = uiById('wave-telegraph-comp');
  doomsdayStackEl: HTMLElement | null = uiById('doomsday-stack');
  doomsdayAlertEl: HTMLElement | null = uiById('doomsday-stack-alert');
  doomsdayRowsEl: HTMLElement | null = uiById('doomsday-stack-rows');
  _doomsdayRowPool: Array<{
    row: HTMLDivElement;
    label: HTMLButtonElement;
    chipsWrap: HTMLElement;
    chips: HTMLButtonElement[];
    idleChip: HTMLSpanElement;
    structKey: string;
  }> = [];
  nomadicPillEl: HTMLElement | null = uiById('nomadic-caravan-pill');
  nomadicStatusEl: HTMLElement | null = uiById('nomadic-caravan-status');
  nomadicFootprintEl: HTMLElement | null = uiById('nomadic-caravan-footprint');
  nomadicActionBtn: HTMLButtonElement | null = uiById('nomadic-action-btn') as HTMLButtonElement | null;
  nomadicActionKeyEl: HTMLElement | null = uiById('nomadic-action-key');
  nomadicActionLabelEl: HTMLElement | null = uiById('nomadic-action-label');
  nomadicIntegrityBarEl: HTMLElement | null = uiById('nomadic-integrity-bar');
  nomadicIntegrityFillEl: HTMLElement | null = uiById('nomadic-integrity-fill');
  nomadicIntegrityTextEl: HTMLElement | null = uiById('nomadic-integrity-text');
  nomadicReserveBarEl: HTMLElement | null = uiById('nomadic-reserve-bar');
  nomadicReserveFillEl: HTMLElement | null = uiById('nomadic-reserve-fill');
  nomadicReserveTextEl: HTMLElement | null = uiById('nomadic-reserve-text');
  _nomadicLocalPeakByAnchor: Map<string, number> = new Map();
  _nomadicLastView: NomadicCaravanViewState | null = null;
  monolithPillEl: HTMLElement | null = uiById('monolith-siege-pill');
  monolithRoleBadgeEl: HTMLElement | null = uiById('monolith-role-badge');
  monolithPhaseBadgeEl: HTMLElement | null = uiById('monolith-phase-badge');
  monolithClockTimerEl: HTMLElement | null = uiById('monolith-clock-timer');
  monolithClockProgressEl: HTMLElement | null = uiById('monolith-clock-progress');
  monolithClockFillEl: HTMLElement | null = uiById('monolith-clock-fill');
  monolithOuterBarEl: HTMLElement | null = uiById('monolith-outer-bar');
  monolithOuterFillEl: HTMLElement | null = uiById('monolith-outer-fill');
  monolithOuterTextEl: HTMLElement | null = uiById('monolith-outer-text');
  monolithKeepBarEl: HTMLElement | null = uiById('monolith-keep-bar');
  monolithKeepFillEl: HTMLElement | null = uiById('monolith-keep-fill');
  monolithKeepTextEl: HTMLElement | null = uiById('monolith-keep-text');
  _monolithLastView: MonolithSiegeViewState | null = null;
  gauntletObjPillEl: HTMLElement | null = uiById('gauntlet-objectives-pill');
  gauntletOpBadgeEl: HTMLElement | null = uiById('gauntlet-op-badge');
  gauntletMedalBadgeEl: HTMLElement | null = uiById('gauntlet-medal-badge');
  gauntletSkydropBadgeEl: HTMLElement | null = uiById('gauntlet-skydrop-badge');
  gauntletClockTimerEl: HTMLElement | null = uiById('gauntlet-clock-timer');
  gauntletObjListEl: HTMLElement | null = uiById('gauntlet-objectives-list');
  gauntletCheckpointsEl: HTMLElement | null = uiById('gauntlet-checkpoints-row');
  gauntletSquadPanelEl: HTMLElement | null = uiById('gauntlet-squad-panel');
  gauntletSquadCountEl: HTMLElement | null = uiById('gauntlet-squad-count');
  btnGauntletSelectAll: HTMLButtonElement | null = uiById('btn-gauntlet-select-all') as HTMLButtonElement | null;
  gauntletSquadListEl: HTMLElement | null = uiById('gauntlet-squad-list');
  buildTabsEl!: HTMLElement | null;
  sidebarFooterEl!: HTMLElement | null;
  powersBarEl: HTMLElement | null = uiById('powers-bar');
  ribbonResourcesEl: HTMLElement | null;
  _gauntletObjPool: Array<{
    btn: HTMLButtonElement;
    pri: HTMLSpanElement;
    lbl: HTMLSpanElement;
    prog: HTMLSpanElement;
    sig: string;
  }> = [];
  _gauntletCheckpointPool: Array<{
    btn: HTMLButtonElement;
    dot: HTMLSpanElement;
    lbl: HTMLSpanElement;
    sig: string;
  }> = [];
  _gauntletSquadPool: Array<{
    btn: HTMLButtonElement;
    topRow: HTMLDivElement;
    role: HTMLSpanElement;
    name: HTMLSpanElement;
    status: HTMLSpanElement;
    hpText: HTMLSpanElement;
    barTrack: HTMLDivElement;
    barFill: HTMLDivElement;
    sig: string;
  }> = [];
  _gauntletLastView: GauntletHudViewState | null = null;
  btnTech: HTMLButtonElement | null;
  btnSpeed: HTMLButtonElement | null;
  btnPause: HTMLButtonElement | null;
  btnMute: HTMLButtonElement | null;
  btnMusic: HTMLButtonElement | null;
  btnMusicNext: HTMLButtonElement | null;
  btnMusicPicker: HTMLButtonElement | null;
  musicModeBadge: HTMLElement | null;
  musicTrackTitle: HTMLElement | null;
  musicJukeboxPopover: HTMLElement | null;
  musicJukeboxCount: HTMLElement | null;
  musicJukeboxModeBtn: HTMLButtonElement | null;
  musicJukeboxEq: HTMLElement | null;
  musicJukeboxNowTitle: HTMLElement | null;
  musicJukeboxNowTag: HTMLElement | null;
  btnJukeboxPrev: HTMLButtonElement | null;
  btnJukeboxPlay: HTMLButtonElement | null;
  btnJukeboxNext: HTMLButtonElement | null;
  musicJukeboxVol: HTMLInputElement | null;
  musicJukeboxVolPct: HTMLElement | null;
  musicJukeboxTabs: HTMLElement | null;
  musicJukeboxList: HTMLElement | null;
  _musicCatalog: HudMusicTrack[];
  _jukeboxOpen: boolean;
  _jukeboxFilter: string;
  _lastActiveTrackId: string | null;
  btnSettings: HTMLButtonElement | null;
  btnHelp: HTMLButtonElement | null;
  btnMenu: HTMLButtonElement | null;

  btnPowerEmp: HTMLButtonElement | null;
  powerEmpStatus: HTMLElement | null;
  btnPowerRecon: HTMLButtonElement | null;
  powerReconStatus: HTMLElement | null;
  btnPowerCatalyst: HTMLButtonElement | null;
  powerCatalystStatus: HTMLElement | null;

  modeBanner: HTMLElement | null;
  modeBannerIconEl: HTMLElement | null;
  modeBannerText: HTMLElement | null;
  pauseBanner: HTMLElement | null;
  placementTagEl: HTMLElement | null;
  alertJumpEl: HTMLElement | null;
  alertKeyEl: HTMLElement | null;
  _pointerX: number;
  _pointerY: number;

  debugPanel: HTMLElement | null;
  debugText: HTMLElement | null;

  creditsEl: HTMLElement | null;
  vtxRateEl: HTMLElement | null;
  vtxRawBadgeEl: HTMLElement | null;
  resVtxModEl: HTMLElement | null;
  resAlloyModEl: HTMLElement | null;
  alloyEl: HTMLElement | null;
  alloyRateEl: HTMLElement | null;
  alloyRawBadgeEl: HTMLElement | null;
  popRowEl: HTMLElement | null;
  popValEl: HTMLElement | null;
  popQueuedEl: HTMLElement | null;
  popStorageFillEl: HTMLElement | null;
  resPowerRowEl: HTMLElement | null;
  powerDeltaEl: HTMLElement | null;
  powerBarFillEl: HTMLElement | null;
  storageFillEl: HTMLElement | null;
  storageTextEl: HTMLElement | null;
  alloyStorageFillEl: HTMLElement | null;
  alloyStorageTextEl: HTMLElement | null;
  lowPowerBanner: HTMLElement | null;
  buildInfoCard: HTMLElement | null;
  perfPillEl: HTMLElement | null;
  _activeInfoTrigger: HTMLElement | null;
  _activeInfoMeta: { kind: string; def: HudEntityDef; key?: string } | null;
  _lastSim: HudSimLike | null;
  _cardTooltipCleanups: Array<() => void>;
  _dockTooltipCleanups: Array<() => void>;
  _buffTooltipCleanups: Array<() => void>;

  powerReadoutEl: HTMLElement | null;

  productionGrid: HTMLElement | null;
  btnRepair: HTMLButtonElement | null;
  btnSell: HTMLButtonElement | null;
  btnCancelBuild: HTMLButtonElement | null;

  inspectorCard: HTMLElement | null;
  inspectorEmblem: HTMLElement | null;
  inspectorEmblemCount: HTMLElement | null;
  inspectorName: HTMLElement | null;
  inspectorSub: HTMLElement | null;
  inspectorVet: HTMLElement | null;
  inspectorKills: HTMLElement | null;
  inspectorRad: HTMLElement | null;
  inspectorEmp: HTMLElement | null;
  inspectorPower: HTMLElement | null;
  inspectorHpFill: HTMLElement | null;
  inspectorHpText: HTMLElement | null;
  inspectorHpRow: HTMLElement | null;
  inspectorHpLabel: HTMLElement | null;
  inspectorCargoRow: HTMLElement | null;
  inspectorCargoLabel: HTMLElement | null;
  inspectorCargoFill: HTMLElement | null;
  inspectorCargoText: HTMLElement | null;
  private logisticsBays: LogisticsBayStrip | null = null;
  inspectorDroneRow: HTMLElement | null = null;
  inspectorDroneFill: HTMLElement | null = null;
  inspectorDroneText: HTMLElement | null = null;
  _yardProgFillEl: HTMLElement | null;
  _yardProgLabelEl: HTMLElement | null;
  _launchpadProgFillEl: HTMLElement | null;
  _launchpadProgLabelEl: HTMLElement | null;
  inspectorDesc: HTMLElement | null;
  /** Description from the stats block; per-entity notes are appended to it. */
  _inspectorBaseDesc = '';
  inspectorStats: HTMLElement | null;
  inspectorBuffs: HTMLElement | null;
  inspectorHint: HTMLElement | null;
  inspectorSquadStrip: HTMLElement | null;
  inspectorActionsEl: HTMLElement | null;
  _lastStatsKey: string;

  cmdAttackMove: HTMLButtonElement | null;
  cmdPatrol: HTMLButtonElement | null;
  cmdStop: HTMLButtonElement | null;
  cmdPackYard: HTMLButtonElement | null;
  cmdDeployMcv: HTMLButtonElement | null;
  stanceGroup: HTMLElement | null;
  stanceBtns: HTMLButtonElement[];
  cmdReturn: HTMLButtonElement | null;
  cmdRally: HTMLButtonElement | null;
  cmdRepair: HTMLButtonElement | null;
  cmdSell: HTMLButtonElement | null;
  cmdPowerToggle: HTMLButtonElement | null;
  cmdCancelConstruction: HTMLButtonElement | null = null;

  _lastInspectorKey: string;
  _lastSquadKey: string;
  _activeFaction: string = 'ironbloom';
  _factionIcons: Record<string, string> | null;
  _selectedUnfinishedIds: number[];
  _catHeaders: Map<string, HTMLElement>;
  _collapsedCats: Set<string>;
  _expandedLockedCats: Set<string>;
  _compactLockedCats: boolean;
  _compactToggleBtn: HTMLButtonElement | null = null;
  _prereqHighlightTimer: ReturnType<typeof setTimeout> | null = null;
  _keybinds: KeybindMap;
  _domCache: Record<string, unknown>;
  _tabRail: { tabBtn: HTMLElement; name: string; barEl: HTMLElement | null }[] | null = null;

  _mpStatusEl: HTMLElement | null;
  _mpReconnectBtn: HTMLButtonElement | null;
  _chatRoot: HTMLElement | null;
  _chatFeed: HTMLElement | null;
  _chatForm: HTMLFormElement | null;
  _chatInput: HTMLInputElement | null;
  _chatScopeBtn: HTMLButtonElement | null;
  _chatScope: string;
  _chatOpen: boolean;
  _chatFadeTimer: ReturnType<typeof setTimeout> | null;
  _chatMsgSeq: number;
  _expBadgesHost: HTMLElement | null = null;
  _expBadgesEl: HTMLElement | null = null;
  _expActionsEl: HTMLElement | null = null;
  _expActionHandlers: Map<string, () => void> = new Map();
  _lastExpKey: string = '';
  _lastHudSimTick: number = -1;
  _lastCatLockSig: string = '';
  _lastHudUpdateMs: number = 0;
  _lastHudSelKey: string = '';
  _lastProducerTabSelKey: string = '';
  _builtRosterKey: string = '';
  _wasCampaignRosterRestricted: boolean = false;
  _lastBuildInfoKey: string = '';
  _buildInfoVtxChip: HTMLElement | null = null;
  _buildInfoAlloyChip: HTMLElement | null = null;
  _powerFillEls: Map<string, HTMLElement | null> = new Map();
  _lastMapObjKey: string = '';
  _overlaySelectedSet: Set<number> = new Set();
  _inspectorSelectedSet: Set<number> = new Set();
  /** Sim time of the newest hit alert already used to refresh a combat chip. */
  _lastAlertTouchTime = -1;
  _cmdPackKeySpan: HTMLSpanElement | null = null;
  _lastPackTarget = '';
  _cmdPackTextNode: HTMLSpanElement | null = null;
  _cmdPowerLedSpan: HTMLSpanElement | null = null;
  _cmdPowerTextSpan: HTMLSpanElement | null = null;
  _lastPackYardState: boolean | null = null;
  _cmdDeployText: string | null = null;
  _lastPowerToggleOff: boolean | null = null;
  _cachedDialogs: HTMLDialogElement[] | null = null;
  _projScratch: ScreenProjection = { x: 0, y: 0, ndcZ: 0, visible: false };
  _projScratch2: ScreenProjection = { x: 0, y: 0, ndcZ: 0, visible: false };

  expansionHud: ExpansionHud;
  hudV2: HudV2;

  constructor(overlayCanvas: HTMLCanvasElement, callbacks: HudControllerCallbacks = {}) {
    this.overlayCanvas = overlayCanvas;
    this.overlayCtx = overlayCanvas.getContext('2d');
    this.cb = callbacks;

    this.activeTab = 'structures';
    this._builtTab = null;
    this._cards = new Map();

    // Cached DOM refs
    this.appEl = document.getElementById('app');
    this.clockEl = document.getElementById('match-clock');
    this.alertBtn = document.getElementById('alert-ticker') as HTMLButtonElement | null;
    this.alertTextEl = document.getElementById('alert-text');
    this.btnHarv = document.getElementById('btn-harv') as HTMLButtonElement | null;
    this.btnSalv = document.getElementById('btn-salv') as HTMLButtonElement | null;
    this.btnArmy = document.getElementById('btn-army') as HTMLButtonElement | null;
    this.btnHome = document.getElementById('btn-home') as HTMLButtonElement | null;
    this.harvCountEl = document.getElementById('harv-count');
    this.salvCountEl = document.getElementById('salv-count');
    this.armyCountEl = document.getElementById('army-count');
    this.orbitalPillEl = document.getElementById('orbital-status-pill');
    this.orbitalTextEl = document.getElementById('orbital-status-text');
    this.envPillEl = document.getElementById('env-status-pill');
    this.envIconEl = document.getElementById('env-status-icon');
    this._cacheModePills();
    this.ribbonResourcesEl =
      typeof document !== 'undefined' ? document.querySelector<HTMLElement>('.ribbon-resources') : null;
    this._gauntletObjPool = [];
    this._gauntletCheckpointPool = [];
    this._gauntletSquadPool = [];
    this._gauntletLastView = null;
    this.btnTech = uiById('btn-tech') as HTMLButtonElement | null;
    this.btnSpeed = uiById('btn-speed') as HTMLButtonElement | null;
    this.btnPause = uiById('btn-pause') as HTMLButtonElement | null;
    this.btnMute = uiById('btn-mute') as HTMLButtonElement | null;
    this.btnMusic = uiById('btn-music') as HTMLButtonElement | null;
    this.btnMusicNext = uiById('btn-music-next') as HTMLButtonElement | null;
    this.btnMusicPicker = uiById('btn-music-picker') as HTMLButtonElement | null;
    this.musicModeBadge = uiById('music-mode-badge');
    this.musicTrackTitle = uiById('music-title');
    this.musicJukeboxPopover = uiById('music-jukebox-popover');
    this.musicJukeboxCount = uiById('music-jukebox-count');
    this.musicJukeboxModeBtn = uiById('btn-music-mode-toggle') as HTMLButtonElement | null;
    this.musicJukeboxEq = uiById('music-jukebox-eq');
    this.musicJukeboxNowTitle = uiById('music-jukebox-now-title');
    this.musicJukeboxNowTag = uiById('music-jukebox-now-tag');
    this.btnJukeboxPrev = uiById('btn-jukebox-prev') as HTMLButtonElement | null;
    this.btnJukeboxPlay = uiById('btn-jukebox-play') as HTMLButtonElement | null;
    this.btnJukeboxNext = uiById('btn-jukebox-next') as HTMLButtonElement | null;
    this.musicJukeboxVol = uiById('music-jukebox-vol') as HTMLInputElement | null;
    this.musicJukeboxVolPct = uiById('music-jukebox-vol-pct');
    this.musicJukeboxTabs = uiById('music-jukebox-tabs');
    this.musicJukeboxList = uiById('music-jukebox-list');
    this._musicCatalog =
      Array.isArray(callbacks?.musicCatalog) && callbacks.musicCatalog.length > 0
        ? callbacks.musicCatalog.filter((t) => t && t.mood === 'ambient')
        : listAmbientSoundtrackTracks(false);
    this._jukeboxOpen = false;
    this._jukeboxFilter = 'all';
    this._lastActiveTrackId = null;
    this.btnSettings = uiById('btn-settings') as HTMLButtonElement | null;
    this.btnHelp = uiById('btn-help') as HTMLButtonElement | null;
    this.btnMenu = uiById('btn-menu') as HTMLButtonElement | null;

    this.btnPowerEmp = uiById('btn-power-emp') as HTMLButtonElement | null;
    this.powerEmpStatus = uiById('power-emp-status');
    this.btnPowerRecon = uiById('btn-power-recon') as HTMLButtonElement | null;
    this.powerReconStatus = uiById('power-recon-status');
    this.btnPowerCatalyst = uiById('btn-power-catalyst') as HTMLButtonElement | null;
    this.powerCatalystStatus = uiById('power-catalyst-status');

    this.modeBanner = uiById('mode-banner');
    this.modeBannerIconEl = uiById('mode-banner-icon');
    this.modeBannerText = uiById('mode-banner-text');
    this.pauseBanner = uiById('pause-banner');
    this.placementTagEl = uiById('placement-validity-tag');
    this.alertJumpEl = document.getElementById('alert-jump-lbl');
    this.alertKeyEl = document.getElementById('alert-keycap');
    this._pointerX = 480;
    this._pointerY = 360;
    if (typeof document !== 'undefined') {
      document.addEventListener(
        'pointermove',
        (e: PointerEvent) => {
          this._pointerX = e.clientX;
          this._pointerY = e.clientY;
        },
        listenerOptions(this, { passive: true })
      );
    }

    this.debugPanel = document.getElementById('debug-panel');
    this.debugText = document.getElementById('debug-text');

    this.creditsEl = document.getElementById('credits-value');
    this.vtxRateEl = document.getElementById('ribbon-vtx-rate');
    this.vtxRawBadgeEl = document.getElementById('vtx-raw-badge');
    this.resVtxModEl = document.getElementById('res-vtx-mod');
    this.resAlloyModEl = document.getElementById('btn-alloy-market');
    this.alloyEl = document.getElementById('alloy-value');
    this.alloyRateEl = document.getElementById('alloy-rate');
    this.alloyRawBadgeEl = document.getElementById('alloy-raw-badge');
    this.popRowEl = document.getElementById('res-pop-row');
    this.popValEl = document.getElementById('res-pop-val');
    this.popQueuedEl = document.getElementById('pop-queued');
    this.popStorageFillEl = document.getElementById('pop-storage-fill');
    this.resPowerRowEl = document.getElementById('res-power-row');
    this.powerDeltaEl = document.getElementById('power-delta');
    this.powerBarFillEl = document.getElementById('power-bar-fill');
    this.storageFillEl = document.getElementById('storage-fill');
    this.storageTextEl = document.getElementById('storage-text');
    this.alloyStorageFillEl = document.getElementById('alloy-storage-fill');
    this.alloyStorageTextEl = document.getElementById('alloy-storage-text');
    this.lowPowerBanner = document.getElementById('low-power-banner');
    this.buildInfoCard = hudInfoCard(this.appEl);
    this.perfPillEl = this._ensurePerfGovernorPill();
    this._activeInfoTrigger = null;
    this._activeInfoMeta = null;
    this._lastSim = null;
    this._cardTooltipCleanups = [];
    this._dockTooltipCleanups = [];
    this._buffTooltipCleanups = [];

    this.powerReadoutEl = document.getElementById('power-readout');

    this.productionGrid = document.getElementById('production-grid');
    this.btnRepair = document.getElementById('btn-repair') as HTMLButtonElement | null;
    this.btnSell = document.getElementById('btn-sell') as HTMLButtonElement | null;
    this.btnCancelBuild = document.getElementById('btn-cancel-build') as HTMLButtonElement | null;

    // Inspector card
    this.inspectorCard = document.getElementById('inspector-card');
    this.inspectorEmblem = document.getElementById('inspector-emblem');
    this.inspectorEmblemCount = document.getElementById('inspector-emblem-count');
    this.inspectorName = document.getElementById('inspector-name');
    this.inspectorSub = document.getElementById('inspector-sub');
    this.inspectorVet = document.getElementById('inspector-vet');
    this.inspectorKills = document.getElementById('inspector-kills');
    this.inspectorRad = document.getElementById('inspector-rad');
    this.inspectorEmp = document.getElementById('inspector-emp');
    this.inspectorPower = document.getElementById('inspector-power');
    this.inspectorHpFill = document.getElementById('inspector-hp-fill');
    this.inspectorHpText = document.getElementById('inspector-hp-text');
    this.inspectorHpRow = this.inspectorHpFill?.closest<HTMLElement>('.bar-row') || null;
    this.inspectorHpLabel = this.inspectorHpRow?.querySelector<HTMLElement>('.bar-label') || null;
    this.inspectorCargoRow = document.getElementById('inspector-cargo-row');
    this.inspectorCargoLabel = this.inspectorCargoRow?.querySelector<HTMLElement>('.bar-label') || null;
    this.inspectorCargoFill = document.getElementById('inspector-cargo-fill');
    this.inspectorCargoText = document.getElementById('inspector-cargo-text');
    this._yardProgFillEl = null;
    this._yardProgLabelEl = null;
    this._launchpadProgFillEl = null;
    this._launchpadProgLabelEl = null;
    this.inspectorDesc = document.getElementById('inspector-desc');
    this.inspectorStats = document.getElementById('inspector-stats');
    this.inspectorBuffs = document.getElementById('inspector-buffs');
    this.inspectorHint = document.getElementById('inspector-hint');
    this.inspectorSquadStrip = document.getElementById('inspector-squad-strip');
    this.inspectorActionsEl = document.getElementById('inspector-actions');
    this._lastStatsKey = '';

    this.cmdAttackMove = document.getElementById('cmd-attack-move') as HTMLButtonElement | null;
    this.cmdPatrol = document.getElementById('cmd-patrol') as HTMLButtonElement | null;
    this.cmdStop = document.getElementById('cmd-stop') as HTMLButtonElement | null;
    this.cmdPackYard = document.getElementById('cmd-pack-yard') as HTMLButtonElement | null;
    this.cmdDeployMcv = document.getElementById('cmd-deploy-mcv') as HTMLButtonElement | null;
    this.stanceGroup = document.getElementById('stance-group');
    this.stanceBtns = Array.from(document.querySelectorAll<HTMLButtonElement>('.stance-btn'));
    this.cmdReturn = document.getElementById('cmd-return') as HTMLButtonElement | null;
    this.cmdRally = document.getElementById('cmd-rally') as HTMLButtonElement | null;
    this.cmdRepair = document.getElementById('cmd-repair') as HTMLButtonElement | null;
    this.cmdSell = document.getElementById('cmd-sell') as HTMLButtonElement | null;
    this.cmdPowerToggle = document.getElementById('cmd-power-toggle') as HTMLButtonElement | null;

    this._lastInspectorKey = '';
    this._lastSquadKey = '';
    this._factionIcons = null;
    this._selectedUnfinishedIds = [];
    this._catHeaders = new Map();
    this._collapsedCats = new Set<string>();
    this._expandedLockedCats = new Set<string>();
    this._compactLockedCats = false;
    this._keybinds = { ...DEFAULT_KEYBINDS };
    try {
      const savedCats =
        typeof window !== 'undefined' ? window.localStorage?.getItem('malfuture_collapsed_cats_v1') : null;
      if (savedCats) {
        const parsed = JSON.parse(savedCats) as unknown;
        if (Array.isArray(parsed)) {
          for (const k of parsed) {
            if (typeof k === 'string') this._collapsedCats.add(k);
          }
        }
      }
      const savedCompact =
        typeof window !== 'undefined' ? window.localStorage?.getItem('malfuture_compact_locked_v1') : null;
      if (savedCompact === '1' || savedCompact === 'true') {
        this._compactLockedCats = true;
      }
    } catch {
      // Ignore storage failures
    }
    this._domCache = Object.create(null);

    this._mpStatusEl = null;
    this._mpReconnectBtn = null;
    this._chatRoot = null;
    this._chatFeed = null;
    this._chatForm = null;
    this._chatInput = null;
    this._chatScopeBtn = null;
    this._chatScope = 'all';
    this._chatOpen = false;
    this._chatFadeTimer = null;
    this._chatMsgSeq = 0;

    this.expansionHud = new ExpansionHud({
      callbacks: {
        onUiClick: () => this.cb.onUiClick?.(),
        onDispatchCommand: (cmd, payload) => !this.readOnlyMode && Boolean(this.cb.onDispatchCommand?.(cmd, payload)),
        onCallDropBunker: () => this.cb.onCallDropBunker?.(),
        onCallSkyDrop: () => this.cb.onCallSkyDrop?.(),
        onJumpToTarget: (pos) => this.cb.onJumpToTarget?.(pos),
        onDropCore: (ids) => this.cb.onDropCore?.(ids),
        onEjectGarrison: (gId) => this.cb.onEjectGarrison?.(gId),
        onHackBridge: (sid, bid) => this.cb.onHackBridge?.(sid, bid),
        onInfiltrateLab: (sid, bid) => this.cb.onInfiltrateLab?.(sid, bid),
      },
    });
    this.hudV2 = new HudV2({
      callbacks: {
        onUiClick: () => this.cb.onUiClick?.(),
        onJumpToAlertAt: (x, z) => this.cb.onJumpToAlertAt?.(x, z),
        onLensChange: (lens) => this.cb.onLensChange?.(lens),
        onTradeMarket: (action, amt) => this.cb.onTradeMarket?.(action, amt),
        onActivateDirective: (id) => this.cb.onActivateDirective?.(id),
        onChooseDoctrine: (id) => this.cb.onChooseDoctrine?.(id),
        onSelectGroup: (num) => this.cb.onSelectGroup?.(num),
        onSetDiplomacy: (targetTeam, stance) => this.cb.onSetDiplomacy?.(targetTeam, stance),
        onPostBounty: (targetTeam, amt) => this.cb.onPostBounty?.(targetTeam, amt),
        onSpringSleeper: (ids) => this.cb.onSpringSleeper?.(ids),
        onTriggerLockdown: (id) => this.cb.onTriggerLockdown?.(id),
        onAdvanceWonder: (id) => this.cb.onAdvanceWonder?.(id),
        onSabotageFactory: (sapperId, buildingId) => this.cb.onSabotageFactory?.(sapperId, buildingId),
      },
    });
    if (typeof document !== 'undefined') {
      ownCleanup(this, installSafariHintGuard(document));
      this.expansionHud.mount({});
      this.hudV2.mount({});
    }
    this._initStaticChrome();
    this._initDynamicInspectorControls();
    this._initMultiplayerChrome();
    this._initStatusChipsClearance();
    this._bindEvents();
    this._bindNativePopovers();
    this._rebuildTabGrid('structures');
  }

  private _cacheModePills(): void {
    this._doomsdayRowPool = [];
    reserveButtonLabels(
      this.nomadicActionLabelEl,
      t('uiHud.nomadic.actionPack', undefined, 'PACK'),
      t('uiHud.nomadic.actionJump', undefined, 'JUMP'),
      t('uiHud.nomadic.actionLost', undefined, 'LOST')
    );
    this._nomadicLocalPeakByAnchor = new Map();
    this._nomadicLastView = null;
    this._monolithLastView = null;
    this.buildTabsEl = typeof document !== 'undefined' ? document.querySelector<HTMLElement>('.build-tabs') : null;
    this.sidebarFooterEl =
      typeof document !== 'undefined' ? document.querySelector<HTMLElement>('.sidebar-footer') : null;
  }

  _ensurePerfGovernorPill(): HTMLButtonElement | null {
    if (typeof document === 'undefined') return null;
    let pill = document.getElementById('hud-perf-pill') as HTMLButtonElement | null;
    if (!pill) {
      const strip = document.getElementById('hud-status-chips') || document.getElementById('tactical-strip');
      if (!strip) return null;
      pill = document.createElement('button');
      pill.type = 'button';
      pill.id = 'hud-perf-pill';
      pill.className = 'ch perf-governor-pill';
      pill.dataset.level = '0';
      pill.hidden = true;
      pill.setAttribute('aria-hidden', 'true');
      const dot = document.createElement('span');
      dot.className = 'perf-pill-dot';
      dot.setAttribute('aria-hidden', 'true');
      const lbl = document.createElement('span');
      lbl.className = 'perf-pill-label';
      lbl.textContent = autoTuneLabel(1);
      pill.append(dot, lbl);
      strip.appendChild(pill);
    }
    return pill;
  }

  /**
   * Updates `#hud-perf-pill` from PerfGovernor relief state.
   */
  updatePerfGovernorPill(state: PerfGovernorState | null | undefined): HTMLElement | null {
    return updatePerfGovernorPill(state, this.perfPillEl);
  }

  _initDynamicInspectorControls(): void {
    // Dynamic DRONES reserve bar row (for Drone Carriers & Drone Hives) right after cargo row
    if (this.inspectorCargoRow && this.inspectorCargoRow.parentElement) {
      const row = document.createElement('div');
      row.id = 'inspector-drone-row';
      row.className = 'bar-row drone-row';
      row.hidden = true;
      row.innerHTML =
        `<span class="bar-label bar-label-drone">${t('uiHud.inspector.drones', undefined, 'DRONES')}</span>` +
        `<div class="bar-track"><div id="inspector-drone-fill" class="bar-fill drone-fill" style="width:100%;"></div></div>` +
        `<span id="inspector-drone-text" class="bar-value">120 / 120</span>`;
      this.inspectorCargoRow.insertAdjacentElement('afterend', row);
      this.logisticsBays = new LogisticsBayStrip();
      row.insertAdjacentElement('afterend', this.logisticsBays.row);
      this.inspectorDroneRow = row;
      this.inspectorDroneFill = row.querySelector('#inspector-drone-fill');
      this.inspectorDroneText = row.querySelector('#inspector-drone-text');
    } else {
      this.inspectorDroneRow = null;
      this.inspectorDroneFill = null;
      this.inspectorDroneText = null;
    }

    // Dynamic CANCEL CONSTRUCTION (75% REFUND) button in inspector command bar
    const cmdBar =
      this.inspectorActionsEl || this.cmdPowerToggle?.parentElement || this.cmdRally?.parentElement || null;
    if (cmdBar) {
      const btn = document.createElement('button');
      btn.id = 'cmd-cancel-construction';
      btn.type = 'button';
      btn.className = 'comic-btn cmd-btn cmd-danger';
      btn.hidden = true;
      btn.textContent = t('uiHud.inspector.cancelConstruction', undefined, 'CANCEL CONSTRUCTION (75% REFUND)');
      btn.addEventListener(
        'click',
        () => {
          if (this._selectedUnfinishedIds.length > 0) {
            this.cb.onCancelConstruction?.([...this._selectedUnfinishedIds]);
          }
        },
        listenerOptions(this)
      );
      cmdBar.appendChild(btn);
      this.cmdCancelConstruction = btn;
    } else {
      this.cmdCancelConstruction = null;
    }
    this._expBadgesHost = this.inspectorPower?.parentElement || null;
    this._expBadgesEl = null;
    if (this._expBadgesHost) {
      const wrap = document.createElement('span');
      wrap.id = 'inspector-exp-badges';
      wrap.className = 'inspector-exp-badges';
      this._expBadgesHost.appendChild(wrap);
      this._expBadgesEl = wrap;
    }
    this._expActionsEl = null;
    if (cmdBar) {
      const aw = document.createElement('span');
      aw.id = 'inspector-exp-actions';
      aw.className = 'inspector-exp-actions';
      cmdBar.appendChild(aw);
      this._expActionsEl = aw;
    }
    this._lastExpKey = '';
  }

  _setText(key: string, el: HTMLElement | null | undefined, val: string): void {
    if (!el || this._domCache[key] === val) return;
    this._domCache[key] = val;
    writeText(el, val);
  }

  _setStyleWidth(key: string, el: HTMLElement | null | undefined, val: string): void {
    if (!el || this._domCache[key] === val) return;
    this._domCache[key] = val;
    el.style.width = val;
  }

  _setStyleHeight(key: string, el: HTMLElement | null | undefined, val: string): void {
    if (!el || this._domCache[key] === val) return;
    this._domCache[key] = val;
    el.style.height = val;
  }

  _setClass(key: string, el: HTMLElement | null | undefined, val: string): void {
    if (!el || this._domCache[key] === val) return;
    this._domCache[key] = val;
    el.className = val;
  }

  _setHidden(key: string, el: HTMLElement | null | undefined, val: unknown): void {
    const b = Boolean(val);
    if (!el || this._domCache[key] === b) return;
    this._domCache[key] = b;
    el.hidden = b;
  }

  /**
   * Notices go to the toast stack, never to the alert button: the alert button shows sim alerts
   * and pings only (#136).
   */
  showToast(message: string, durationMs = 3000, opts: AlertToastOptions = {}): void {
    const text = String(message || '').trim();
    if (!text) return;
    // The LOW POWER banner pinned at the base of the stack already says it: no reminder chip.
    if (opts.family === 'power' && this._domCache.lowPower === false) return;
    this.hudV2?.pushToast?.(text, '', toastToneForMessage(text), durationMs, opts);
  }

  _initMultiplayerChrome(): void {
    if (typeof document === 'undefined') return;

    // 1. Compact P2P status pill inside #hud-status-chips (hidden when offline)
    const strip = document.getElementById('hud-status-chips') || document.getElementById('tactical-strip');
    if (strip && !document.getElementById('hud-mp-status-pill')) {
      const pill = document.createElement('div');
      pill.id = 'hud-mp-status-pill';
      pill.className = 'ch hud-mp-status-pill';
      pill.hidden = true;
      pill.style.display = 'none';
      strip.appendChild(pill);
      this._mpStatusEl = pill;

      const reconnectBtn = document.createElement('button');
      reconnectBtn.id = 'hud-mp-reconnect-btn';
      reconnectBtn.type = 'button';
      reconnectBtn.className = 'ch hud-mp-reconnect-btn';
      reconnectBtn.textContent = t('uiHud.mp.reconnect', undefined, 'RECONNECT');
      reconnectBtn.hidden = true;
      // `.ch` sets display:inline-flex, which beats the [hidden] attribute: start with display:none
      // so offline and AI matches never show it.
      reconnectBtn.style.cssText =
        'display:none;cursor:pointer;margin-left:4px;padding:2px 8px;border:1px solid rgba(126,249,255,0.65);background:rgba(12,30,44,0.92);color:#7ef9ff;font-weight:700;letter-spacing:0.06em;';
      reconnectBtn.addEventListener(
        'click',
        () => {
          this.cb.onUiClick?.();
          this.cb.onReconnect?.();
        },
        listenerOptions(this)
      );
      strip.appendChild(reconnectBtn);
      this._mpReconnectBtn = reconnectBtn;
    }

    // 2. Floating bottom-left P2P chat feed + Enter-to-send input (zero CSS file conflict)
    if (this.appEl && !document.getElementById('hud-mp-chat')) {
      const root = document.createElement('div');
      root.id = 'hud-mp-chat';
      root.style.cssText = [
        'position:fixed',
        'left:14px',
        'bottom:268px',
        'width:310px',
        'z-index:28',
        'display:flex',
        'flex-direction:column',
        'gap:6px',
        'pointer-events:none',
        'transition:opacity 240ms ease',
        'opacity:0',
      ].join(';');

      const feed = document.createElement('div');
      feed.id = 'hud-mp-chat-feed';
      // Newest line sits at the bottom; when lines overflow, the oldest clip at the top and
      // _fitChatFeed drops them, so the latest message is always readable in full.
      feed.style.cssText = [
        'display:flex',
        'flex-direction:column',
        'justify-content:flex-end',
        'gap:3px',
        'max-height:142px',
        'overflow:hidden',
        'padding:0',
      ].join(';');

      const form = document.createElement('form');
      form.id = 'hud-mp-chat-form';
      form.hidden = true;
      form.style.cssText = [
        'display:none',
        'align-items:center',
        'gap:5px',
        'padding:5px 6px',
        'background:rgba(13,17,24,0.92)',
        'border:1px solid rgba(44,246,255,0.65)',
        'border-radius:0',
        'box-shadow:0 6px 20px rgba(0,0,0,0.55)',
        'pointer-events:auto',
      ].join(';');

      const scopeBtn = document.createElement('button');
      scopeBtn.type = 'button';
      scopeBtn.textContent = t('uiHud.chat.scopeAll', undefined, 'ALL');
      reserveButtonLabels(scopeBtn, scopeBtn.textContent, t('uiHud.chat.scopeAlly', undefined, 'ALLY'));
      scopeBtn.title = t('uiHud.chat.scopeToggleTip', undefined, 'Toggle All / Ally chat');
      scopeBtn.style.cssText = [
        'padding:3px 6px',
        'border:1px solid rgba(44,246,255,0.5)',
        'border-radius:0',
        'background:rgba(24,42,56,0.9)',
        'color:#7ef9ff',
        'font:700 10px/1 ui-monospace,monospace',
        'cursor:pointer',
        'flex:0 0 auto',
      ].join(';');
      scopeBtn.addEventListener(
        'click',
        () => {
          this._chatScope = this._chatScope === 'all' ? 'ally' : 'all';
          scopeBtn.textContent =
            this._chatScope === 'ally'
              ? t('uiHud.chat.scopeAlly', undefined, 'ALLY')
              : t('uiHud.chat.scopeAll', undefined, 'ALL');
          scopeBtn.style.color = this._chatScope === 'ally' ? '#8bff54' : '#7ef9ff';
          scopeBtn.style.borderColor = this._chatScope === 'ally' ? 'rgba(139,255,84,0.6)' : 'rgba(44,246,255,0.5)';
          this._chatInput?.focus();
        },
        listenerOptions(this)
      );

      const input = document.createElement('input');
      input.type = 'text';
      input.id = 'hud-mp-chat-input';
      input.maxLength = 160;
      input.autocomplete = 'off';
      input.placeholder = t('uiHud.chat.placeholder', undefined, 'Transmit comms... (Enter to send, Esc to close)');
      input.style.cssText = [
        'flex:1 1 auto',
        'min-width:0',
        'background:transparent',
        'border:none',
        'outline:none',
        'color:#f1f5f9',
        'font:600 12px/1.3 system-ui,-apple-system,sans-serif',
      ].join(';');

      input.addEventListener(
        'keydown',
        (e) => {
          e.stopPropagation();
          if (e.key === 'Escape') {
            e.preventDefault();
            this.closeChatInput();
          }
        },
        listenerOptions(this)
      );

      form.addEventListener(
        'submit',
        (e) => {
          e.preventDefault();
          const text = input.value.trim();
          input.value = '';
          if (text) {
            this.cb.onSendChat?.(text, this._chatScope);
          }
          this.closeChatInput();
        },
        listenerOptions(this)
      );

      form.append(scopeBtn, input);
      root.append(feed, form);
      this.appEl.appendChild(root);

      this._chatRoot = root;
      this._chatFeed = feed;
      this._chatForm = form;
      this._chatInput = input;
      this._chatScopeBtn = scopeBtn;
    }
  }

  setMultiplayerStatus(info: HudMultiplayerStatus | null = null): void {
    if (!this._mpStatusEl) return;
    if (!info || !info.online) {
      if (this._domCache.mpOnline !== false) {
        this._domCache.mpOnline = false;
        this._mpStatusEl.hidden = true;
        this._mpStatusEl.style.display = 'none';
      }
      if (this._mpReconnectBtn) {
        this._mpReconnectBtn.hidden = true;
        this._mpReconnectBtn.style.display = 'none';
        this._domCache.mpShowReconnect = false;
      }
      return;
    }
    const isReconnecting = Boolean(info.reconnecting);
    const roleTag = isReconnecting
      ? t('uiHud.mp.reconnecting', undefined, 'RECONNECTING')
      : info.connection === 'disconnected'
        ? t('uiHud.mp.disconnected', undefined, 'DISCONNECTED')
        : info.connection === 'stalled'
          ? t('uiHud.mp.stalled', undefined, 'STALLED')
          : info.role === 'host'
            ? t('uiHud.mp.host', undefined, 'HOST')
            : t('uiHud.mp.online', undefined, 'ONLINE');
    const parts = [roleTag];
    if (info.roomCode) parts.push(info.roomCode);
    if (info.role === 'host' && info.maxSlots) {
      parts.push(`${Math.max(1, (info.peerCount || 0) + 1)}/${info.maxSlots}`);
    }
    if (
      !isReconnecting &&
      info.connection !== 'disconnected' &&
      typeof info.rttMs === 'number' &&
      Number.isFinite(info.rttMs) &&
      info.rttMs >= 0
    ) {
      parts.push(`${Math.round(info.rttMs)}ms`);
    }
    const label = parts.join(' · ');
    if (this._domCache.mpOnline !== true) {
      this._domCache.mpOnline = true;
      this._mpStatusEl.hidden = false;
      this._mpStatusEl.style.display = 'inline-flex';
    }
    this._setText('mpStatusLabel', this._mpStatusEl, label);
    if (this._mpReconnectBtn) {
      const showReconnect = info.role === 'guest' && info.connection === 'disconnected' && !isReconnecting;
      if (this._domCache.mpShowReconnect !== showReconnect) {
        this._domCache.mpShowReconnect = showReconnect;
        this._mpReconnectBtn.hidden = !showReconnect;
        this._mpReconnectBtn.style.display = showReconnect ? 'inline-flex' : 'none';
      }
    }
  }

  _renderHudChatLine(line: HTMLElement): void {
    line.replaceChildren();
    const senderColor = line.dataset.senderColor || '#7ef9ff';
    const who = document.createElement('span');
    who.style.color = senderColor;
    who.style.fontWeight = '800';
    who.textContent = line.dataset.senderPrefix || '';

    const orig = line.dataset.originalText || '';
    const trans = line.dataset.translatedText || '';
    const hasTrans = Boolean(trans && trans !== orig);
    const showTrans = Boolean(hasTrans && line.dataset.showTranslated !== '0');

    const body = document.createElement('span');
    body.textContent = showTrans ? trans : orig;
    line.append(who, body);

    if (hasTrans) {
      const src = (line.dataset.sourceLang || 'AI').toUpperCase();
      const tgt = (line.dataset.targetLang || 'EN').toUpperCase();
      const pill = document.createElement('button');
      pill.type = 'button';
      pill.className = `hud-mp-chat-trans-pill ${showTrans ? 'is-translated' : 'is-original'}`;
      pill.dataset.mode = showTrans ? 'translated' : 'original';
      pill.setAttribute('aria-pressed', String(showTrans));
      pill.setAttribute(
        'aria-label',
        showTrans
          ? t('uiHud.chat.transAriaTranslated', { src, tgt }, `Translated (${src} to ${tgt}) — click to view Original`)
          : t('uiHud.chat.transAriaOriginal', { src }, `Original (${src}) — click to view Translated`)
      );
      pill.title = showTrans
        ? t('uiHud.chat.transTipTranslated', { src, tgt }, `Translated (${src}→${tgt}) · Click for Original`)
        : t('uiHud.chat.transTipOriginal', { src, tgt }, `Original (${src}) · Click for Translated (${src}→${tgt})`);
      pill.textContent = showTrans ? `[${src}→${tgt}]` : t('uiHud.chat.transOrigPill', { src }, `[ORIG ${src}]`);
      pill.addEventListener(
        'click',
        (e: MouseEvent) => {
          e.stopPropagation();
          line.dataset.showTranslated = line.dataset.showTranslated === '0' ? '1' : '0';
          this._renderHudChatLine(line);
          this._fitChatFeed();
          this._scheduleChatFade();
        },
        listenerOptions(this)
      );
      line.appendChild(pill);
    }
  }

  pushMpChatMessage(msg: HudChatMessage | null | undefined): string | null {
    return this.appendChatMessage(msg);
  }

  appendChatMessage(msg: HudChatMessage | null | undefined): string | null {
    if (!msg || !this._chatFeed || !this._chatRoot) return null;
    const rawId = msg.msgId ?? msg.id;
    const msgId = rawId != null && String(rawId).trim() !== '' ? String(rawId) : `hud-msg-${++this._chatMsgSeq}`;

    const line = document.createElement('div');
    line.className = 'hud-mp-chat-line';
    const isSystem = msg.scope === 'system';
    const isAlly = msg.scope === 'ally';
    const senderColor = isSystem
      ? '#f5c438'
      : isAlly
        ? '#8bff54'
        : typeof msg.senderTeam === 'number' && Number.isFinite(msg.senderTeam) && msg.senderTeam >= 0
          ? getTeamColor(msg.senderTeam).primaryHex
          : '#7ef9ff';

    line.style.cssText = [
      'padding:4px 8px',
      'border-radius:4px',
      'background:rgba(12,16,23,0.78)',
      `border-left:2px solid ${senderColor}`,
      'color:#e2e8f0',
      'font:600 11.5px/1.35 system-ui,-apple-system,sans-serif',
      'word-break:break-word',
      'text-shadow:0 1px 2px rgba(0,0,0,0.8)',
    ].join(';');

    const tag = isSystem
      ? t('uiHud.chat.tagSys', undefined, '[SYS]')
      : isAlly
        ? t('uiHud.chat.tagAlly', undefined, '[ALLY]')
        : '';
    line.dataset.msgId = msgId;
    line.dataset.senderColor = senderColor;
    const defaultSender = t('uiHud.chat.defaultCommander', undefined, 'Commander');
    line.dataset.senderPrefix = isSystem ? `${tag} ` : `${tag ? `${tag} ` : ''}${msg.senderName || defaultSender}: `;
    line.dataset.originalText = String(msg.originalText ?? msg.text ?? '');
    line.dataset.translatedText = String(msg.translatedText ?? '');
    line.dataset.sourceLang = String(msg.sourceLang ?? '');
    line.dataset.targetLang = String(msg.targetLang ?? 'en');
    line.dataset.showTranslated = msg.translatedText ? '1' : '0';

    this._renderHudChatLine(line);
    this._chatFeed.appendChild(line);
    while (this._chatFeed.children.length > 6) {
      (this._chatFeed.firstChild as ChildNode | null)?.remove?.();
    }
    this._fitChatFeed();

    this._chatRoot.style.opacity = '1';
    this._scheduleChatFade();
    return msgId;
  }

  updateMpChatTranslation(msgId: string | number | null | undefined, patch: HudChatTranslationPatch = {}): boolean {
    if (msgId == null || !this._chatFeed) return false;
    const key = String(msgId);
    let targetLine: HTMLElement | null = null;
    for (const child of this._chatFeed.children) {
      const el = child as HTMLElement;
      if (el.dataset?.msgId === key) {
        targetLine = el;
        break;
      }
    }
    if (!targetLine || !patch.translated) return false;
    const orig = patch.original != null ? String(patch.original) : targetLine.dataset.originalText || '';
    const translated = String(patch.translated);
    if (!translated || translated === orig) return false;

    targetLine.dataset.originalText = orig;
    targetLine.dataset.translatedText = translated;
    targetLine.dataset.sourceLang = String(patch.sourceLang || targetLine.dataset.sourceLang || 'AI');
    targetLine.dataset.targetLang = String(patch.targetLang || targetLine.dataset.targetLang || 'EN');
    targetLine.dataset.showTranslated = '1';
    this._renderHudChatLine(targetLine);
    this._fitChatFeed();
    if (this._chatRoot) {
      this._chatRoot.style.opacity = '1';
    }
    this._scheduleChatFade();
    return true;
  }

  /** Drops the oldest chat lines until the rest fit the feed, so no line shows cut off. */
  _fitChatFeed(): void {
    const feed = this._chatFeed;
    if (!feed || typeof feed.clientHeight !== 'number') return;
    const limit = feed.clientHeight;
    if (!(limit > 0)) return;
    while (feed.children.length > 1) {
      const first = feed.firstElementChild as HTMLElement | null;
      const last = feed.lastElementChild as HTMLElement | null;
      if (!first || !last) break;
      const contentHeight = last.offsetTop + last.offsetHeight - first.offsetTop;
      if (!(contentHeight > limit + 1)) break;
      first.remove();
    }
  }

  _scheduleChatFade(): void {
    if (this._chatFadeTimer) clearTimeout(this._chatFadeTimer);
    if (this._chatOpen) return;
    this._chatFadeTimer = setTimeout(() => {
      if (!this._chatOpen && this._chatRoot) {
        this._chatRoot.style.opacity = '0';
      }
    }, 8000);
  }

  toggleChatInput(): void {
    if (this._chatOpen) {
      this.closeChatInput();
    } else {
      this.openChatInput();
    }
  }

  openChatInput(): void {
    if (!this._chatRoot || !this._chatForm || !this._chatInput) return;
    this._chatOpen = true;
    if (this._chatFadeTimer) {
      clearTimeout(this._chatFadeTimer);
      this._chatFadeTimer = null;
    }
    this._chatRoot.style.opacity = '1';
    this._chatForm.hidden = false;
    this._chatForm.style.display = 'flex';
    this._chatInput.focus();
  }

  closeChatInput(): void {
    if (!this._chatForm || !this._chatInput) return;
    this._chatOpen = false;
    this._chatInput.blur();
    this._chatForm.hidden = true;
    this._chatForm.style.display = 'none';
    if (this._chatFeed && this._chatFeed.children.length > 0) {
      this._scheduleChatFade();
    } else if (this._chatRoot) {
      this._chatRoot.style.opacity = '0';
    }
  }

  clearChatHistory(): void {
    this.closeChatInput();
    this._chatFeed?.replaceChildren?.();
    this._chatMsgSeq = 0;
    if (this._chatFadeTimer) {
      clearTimeout(this._chatFadeTimer);
      this._chatFadeTimer = null;
    }
    if (this._chatRoot) {
      this._chatRoot.style.opacity = '0';
    }
  }

  resetForMatch(): void {
    this.clearChatHistory();
    this.hudV2?.resetForMatch?.();
    this._lastAlertTouchTime = -1;
    this._lastHudSimTick = -1;
    this._lastHudSelKey = '';
  }

  _initStaticChrome(): void {
    // Tab icons
    for (const tab of ['structures', 'droids', 'vehicles', 'research']) {
      const el = document.getElementById(`tab-icon-${tab}`);
      if (el) el.innerHTML = TAB_SVGS[tab];
    }
    // The inspector card has no fixed height: publish it so the left intel column ends above it.
    const card = this.inspectorCard;
    if (card && typeof ResizeObserver !== 'undefined') {
      const root = document.documentElement;
      ownObserver(
        this,
        new ResizeObserver(() => {
          const cardZoom = getActiveUiScale();
          const h = card.hidden ? 0 : Math.ceil(card.getBoundingClientRect().height / cardZoom);
          root.style.setProperty('--inspector-card-h', `${h}px`);
        })
      ).observe(card);
    }
  }

  /**
   * The status chips (left 12px) and the mode pill column `#top-left-hud` share the row under the
   * top bar. Online play adds the link pill (and Reconnect), perf relief adds AUTO-TUNE and long
   * weather labels widen the row, so when the chips reach into a column that shows a pill, the
   * column drops below the chips instead of covering them.
   */
  _initStatusChipsClearance(): void {
    if (typeof document === 'undefined' || typeof window === 'undefined' || typeof ResizeObserver === 'undefined') {
      return;
    }
    const chips = document.getElementById('hud-status-chips');
    const column = document.getElementById('top-left-hud');
    const intel = document.getElementById('hud-intel-column');
    if (!chips || !column) return;
    const fit = (): void => {
      column.style.removeProperty('top');
      intel?.style.removeProperty('top');
      const c = chips.getBoundingClientRect();
      if (c.width <= 0 || c.height <= 0) return;
      const t = column.getBoundingClientRect();
      if (t.height > 0 && c.right + 8 > t.left && c.left < t.right && c.top < t.bottom && c.bottom > t.top) {
        // `top` is scaled by the column's own zoom (--hud-scale), so convert back from viewport px.
        const zoom = getActiveUiScale();
        column.style.top = `${Math.ceil((c.bottom + 8) / zoom)}px`;
      }
      if (intel) {
        const ir = intel.getBoundingClientRect();
        if (ir.height > 0 && c.bottom + 6 > ir.top && c.left < ir.right && c.right > ir.left) {
          const izoom = getActiveUiScale();
          intel.style.top = `${Math.ceil((c.bottom + 8) / izoom)}px`;
        }
      }
      const chudRail = document.querySelector<HTMLElement>('.chud-rail');
      if (chudRail && !chudRail.hidden) {
        chudRail.style.removeProperty('top');
        const rr = chudRail.getBoundingClientRect();
        if (rr.height > 0 && c.bottom + 6 > rr.top && c.left < rr.right && c.right > rr.left) {
          const rzoom = getActiveUiScale();
          chudRail.style.top = `${Math.ceil((c.bottom + 8) / rzoom)}px`;
        }
      }
    };
    const ro = ownObserver(this, new ResizeObserver(fit));
    ro.observe(chips);
    ro.observe(column);
    if (intel) ro.observe(intel);
    window.addEventListener('resize', fit, listenerOptions(this));
    // A new --hud-scale (Settings, mid-match) zooms the column without resizing what the
    // ResizeObserver watches, so fit again once the new scale has laid out.
    if (typeof MutationObserver !== 'undefined' && document.documentElement) {
      let scheduled = 0;
      ownCleanup(this, () => {
        if (scheduled) cancelAnimationFrame(scheduled);
      });
      let lastScale = document.documentElement.style.getPropertyValue('--hud-scale');
      ownObserver(
        this,
        new MutationObserver(() => {
          const scale = document.documentElement.style.getPropertyValue('--hud-scale');
          if (scale === lastScale) return;
          lastScale = scale;
          if (!scheduled)
            scheduled = requestAnimationFrame(() => {
              scheduled = 0;
              fit();
            });
        })
      ).observe(document.documentElement, { attributes: true, attributeFilter: ['style'] });
    }
  }

  _bindEvents(): void {
    // Build tabs
    for (const btn of document.querySelectorAll<HTMLElement>('.build-tab')) {
      btn.addEventListener(
        'click',
        () => {
          const tab = btn.dataset.tab;
          if (!tab) return;
          this.setTab(tab);
          this.cb.onUiClick?.();
        },
        listenerOptions(this)
      );
    }

    this.alertBtn?.addEventListener(
      'click',
      () => {
        this.cb.onJumpToAlert?.();
      },
      listenerOptions(this)
    );
    this.btnHome?.addEventListener('click', () => this.cb.onJumpHome?.(), listenerOptions(this));
    this.btnHarv?.addEventListener('click', () => this.cb.onJumpToHarvester?.(), listenerOptions(this));
    this.btnSalv?.addEventListener('click', () => this.cb.onJumpToSalvager?.(), listenerOptions(this));
    this.btnArmy?.addEventListener('click', () => this.cb.onSelectAllArmy?.(), listenerOptions(this));
    this.btnTech?.addEventListener('click', () => this.cb.onOpenTechTree?.(), listenerOptions(this));
    this.btnSettings?.addEventListener('click', () => this.cb.onOpenSettings?.(), listenerOptions(this));
    this.btnSpeed?.addEventListener('click', () => this.cb.onCycleSpeed?.(), listenerOptions(this));
    this.btnPause?.addEventListener('click', () => this.cb.onTogglePause?.(), listenerOptions(this));
    this.btnMute?.addEventListener('click', () => this.cb.onToggleMute?.(), listenerOptions(this));
    this.btnMusic?.addEventListener('click', () => this.cb.onToggleMusic?.(), listenerOptions(this));
    this.btnMusicNext?.addEventListener('click', () => this.cb.onNextTrack?.(), listenerOptions(this));
    this.btnMusicPicker?.addEventListener(
      'click',
      (e: MouseEvent) => {
        if (this.btnMusicPicker?.hasAttribute('popovertarget') && supportsNativePopover(this.musicJukeboxPopover)) {
          return;
        }
        e.stopPropagation();
        this._setJukeboxOpen(!this._jukeboxOpen);
      },
      listenerOptions(this)
    );
    this.musicJukeboxModeBtn?.addEventListener(
      'click',
      (e: MouseEvent) => {
        e.stopPropagation();
        const nextManual = !this._domCache.musicManualMode;
        this.cb.onSetMusicManualMode?.(nextManual);
      },
      listenerOptions(this)
    );
    this.btnJukeboxPrev?.addEventListener(
      'click',
      (e: MouseEvent) => {
        e.stopPropagation();
        this.cb.onPrevTrack?.();
      },
      listenerOptions(this)
    );
    this.btnJukeboxPlay?.addEventListener(
      'click',
      (e: MouseEvent) => {
        e.stopPropagation();
        this.cb.onToggleMusic?.();
      },
      listenerOptions(this)
    );
    this.btnJukeboxNext?.addEventListener(
      'click',
      (e: MouseEvent) => {
        e.stopPropagation();
        this.cb.onNextTrack?.();
      },
      listenerOptions(this)
    );
    this.musicJukeboxVol?.addEventListener(
      'input',
      () => {
        const val = Math.max(0, Math.min(100, Number(this.musicJukeboxVol?.value || 0)));
        this.musicJukeboxVol?.style.setProperty('--v', `${val}%`);
        if (this.musicJukeboxVolPct) {
          this.musicJukeboxVolPct.textContent = `${Math.round(val)}%`;
        }
        this.cb.onMusicVolumeChange?.(val / 100);
      },
      listenerOptions(this)
    );
    const musicJukeboxTabs = this.musicJukeboxTabs;
    musicJukeboxTabs?.addEventListener(
      'click',
      (e: MouseEvent) => {
        const btn = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-mood]');
        if (!btn) return;
        this._jukeboxFilter = btn.dataset.mood || 'all';
        for (const tab of musicJukeboxTabs.querySelectorAll<HTMLElement>('[data-mood]')) {
          const active = tab.dataset.mood === this._jukeboxFilter;
          tab.classList.toggle('is-active', active);
          tab.classList.toggle('on', active);
          tab.setAttribute('aria-selected', String(active));
        }
        this._renderJukeboxList();
      },
      listenerOptions(this)
    );
    this.btnHelp?.addEventListener('click', () => this.cb.onOpenHelp?.(), listenerOptions(this));
    this.btnMenu?.addEventListener('click', () => this.cb.onOpenMenu?.(), listenerOptions(this));
    this.doomsdayRowsEl?.addEventListener(
      'click',
      (e: MouseEvent) => {
        const target = (e.target as HTMLElement | null)?.closest<HTMLElement>(
          '.doomsday-chip[data-revealed="true"], .doomsday-row-team[data-revealed="true"], .doomsday-row[data-revealed="true"]'
        );
        if (target) {
          this.handleDoomsdayTargetClick(target);
        }
      },
      listenerOptions(this)
    );
    this.nomadicActionBtn?.addEventListener(
      'click',
      (e: MouseEvent) => {
        e.stopPropagation();
        this.handleNomadicActionClick();
      },
      listenerOptions(this)
    );
    this.nomadicPillEl?.addEventListener(
      'click',
      () => {
        this.handleNomadicPillJump();
      },
      listenerOptions(this)
    );
    this.monolithPillEl?.addEventListener(
      'click',
      () => {
        this.handleMonolithPillJump();
      },
      listenerOptions(this)
    );
    const onJumpCoordClick = (e: MouseEvent) => {
      const btn = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-jump-x]');
      if (!btn) return;
      const x = Number(btn.dataset.jumpX);
      const z = Number(btn.dataset.jumpZ);
      if (Number.isFinite(x) && Number.isFinite(z)) {
        this.cb.onUiClick?.();
        this.cb.onJumpToTarget?.({ x, z });
      }
    };
    this.gauntletObjListEl?.addEventListener('click', onJumpCoordClick, listenerOptions(this));
    this.gauntletCheckpointsEl?.addEventListener('click', onJumpCoordClick, listenerOptions(this));
    this.gauntletSquadListEl?.addEventListener(
      'click',
      (e: MouseEvent) => {
        const btn = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-unit-id]');
        if (!btn) return;
        const uid = Number(btn.dataset.unitId);
        if (Number.isFinite(uid)) {
          this.handleGauntletSquadUnitClick(uid);
        }
      },
      listenerOptions(this)
    );
    this.btnGauntletSelectAll?.addEventListener(
      'click',
      () => {
        this.cb.onUiClick?.();
        this.cb.onSelectAllArmy?.();
      },
      listenerOptions(this)
    );

    this.btnPowerEmp?.addEventListener(
      'click',
      () => this._handlePowerClick('emp_shockwave', this.btnPowerEmp),
      listenerOptions(this)
    );
    this.btnPowerRecon?.addEventListener(
      'click',
      () => this._handlePowerClick('recon_sweep', this.btnPowerRecon),
      listenerOptions(this)
    );
    this.btnPowerCatalyst?.addEventListener(
      'click',
      () => this._handlePowerClick('catalyst_strike', this.btnPowerCatalyst),
      listenerOptions(this)
    );

    this.btnRepair?.addEventListener('click', () => this.cb.onToggleRepairMode?.(), listenerOptions(this));
    this.btnSell?.addEventListener('click', () => this.cb.onToggleSellMode?.(), listenerOptions(this));
    this.btnCancelBuild?.addEventListener('click', () => this.cb.onCancelActiveQueue?.(), listenerOptions(this));

    this.cmdAttackMove?.addEventListener('click', () => this.cb.onCommandAttackMove?.(), listenerOptions(this));
    this.cmdPatrol?.addEventListener('click', () => this.cb.onCommandPatrol?.(), listenerOptions(this));
    this.cmdStop?.addEventListener('click', () => this.cb.onCommandStop?.(), listenerOptions(this));
    this.cmdPackYard?.addEventListener('click', () => this.cb.onPackYard?.(), listenerOptions(this));
    this.cmdDeployMcv?.addEventListener('click', () => this.cb.onDeployMcv?.(), listenerOptions(this));
    for (const btn of this.stanceBtns) {
      btn.addEventListener(
        'click',
        () => {
          const stance = btn.dataset.stance;
          if (stance) this.cb.onCommandStance?.(stance);
        },
        listenerOptions(this)
      );
    }
    this.cmdReturn?.addEventListener('click', () => this.cb.onCommandReturnCargo?.(), listenerOptions(this));
    this.cmdRally?.addEventListener('click', () => this.cb.onCommandRallyMode?.(), listenerOptions(this));
    this.cmdRepair?.addEventListener('click', () => this.cb.onCommandRepair?.(), listenerOptions(this));
    this.cmdSell?.addEventListener('click', () => this.cb.onCommandSell?.(), listenerOptions(this));
    this.cmdPowerToggle?.addEventListener('click', () => this.cb.onCommandPowerToggle?.(), listenerOptions(this));
  }

  _bindNativePopovers(): void {
    if (typeof document === 'undefined') return;

    // 1. Soundtrack Jukebox native `popover="auto"` + `popovertarget`
    const jukeboxPopover = this.musicJukeboxPopover;
    if (jukeboxPopover) {
      jukeboxPopover.setAttribute('popover', 'auto');
      jukeboxPopover.removeAttribute('hidden');
      if (this.btnMusicPicker) {
        this.btnMusicPicker.setAttribute('popovertarget', 'music-jukebox-popover');
        ownCleanup(this, wirePopoverAria(this.btnMusicPicker, jukeboxPopover, { kind: 'dialog' }));
      }
      jukeboxPopover.addEventListener(
        'beforetoggle',
        (e: Event) => {
          const toggleEvt = e as ToggleEvent;
          if (toggleEvt.newState === 'open') {
            this._renderJukeboxList();
            if (!supportsAnchorPositioning() && this.btnMusicPicker) {
              positionAnchoredFallback(this.btnMusicPicker, jukeboxPopover, {
                placement: 'bottom-end',
                gap: 6,
              });
            }
          }
        },
        listenerOptions(this, { capture: true })
      );
      jukeboxPopover.addEventListener(
        'toggle',
        (e: Event) => {
          const toggleEvt = e as ToggleEvent;
          const open = toggleEvt.newState ? toggleEvt.newState === 'open' : isPopoverOpen(jukeboxPopover);
          this._jukeboxOpen = open;
          if (open) {
            this._renderJukeboxList();
          }
        },
        listenerOptions(this, { capture: true })
      );

      if (!supportsNativePopover(jukeboxPopover)) {
        document.addEventListener(
          'click',
          (e: MouseEvent) => {
            if (!this._jukeboxOpen) return;
            const target = e.target as Node | null;
            if ((target && jukeboxPopover.contains(target)) || (target && this.btnMusicPicker?.contains(target))) {
              return;
            }
            this._setJukeboxOpen(false);
          },
          listenerOptions(this)
        );
        document.addEventListener(
          'keydown',
          (e: KeyboardEvent) => {
            if (e.key === 'Escape' && this._jukeboxOpen) {
              this._setJukeboxOpen(false);
            }
          },
          listenerOptions(this)
        );
      }
    }

    // 2. Build Info Card (`popover="hint"`) shared across Production Cards & Tactical Dock buttons
    const buildInfoCard = this.buildInfoCard;
    if (buildInfoCard) {
      buildInfoCard.setAttribute('popover', 'hint');
      if (!buildInfoCard.hasAttribute('role')) {
        buildInfoCard.setAttribute('role', 'tooltip');
      }
      buildInfoCard.addEventListener(
        'toggle',
        (e: Event) => {
          const toggleEvt = e as ToggleEvent;
          if (toggleEvt.newState === 'closed') {
            this._activeInfoTrigger = null;
            this._activeInfoMeta = null;
          }
        },
        listenerOptions(this, { capture: true })
      );

      const dockEntries: Array<{ btn: HTMLElement | null; kind: string; def: HudEntityDef; key?: string }> = [
        { btn: this.btnPowerEmp, kind: 'power', def: POWERS.emp_shockwave as unknown as HudEntityDef, key: 'X' },
        { btn: this.btnPowerRecon, kind: 'power', def: POWERS.recon_sweep as unknown as HudEntityDef, key: 'V' },
        {
          btn: this.btnPowerCatalyst,
          kind: 'power',
          def: POWERS.catalyst_strike as unknown as HudEntityDef,
          key: 'C',
        },
        {
          btn: this.btnHome,
          kind: 'dock',
          def: {
            id: 'dock_home',
            name: t('uiHud.dock.home.name', undefined, 'Jump to Headquarters'),
            key: 'H',
            tierText: 'HOTKEY [H]',
            desc: t(
              'uiHud.dock.home.desc',
              undefined,
              'Centers the tactical camera on your primary Construction Yard (or MCV).'
            ),
          } as unknown as HudEntityDef,
        },
        {
          btn: this.btnHarv,
          kind: 'dock',
          def: {
            id: 'dock_harv',
            name: t('uiHud.dock.harv.name', undefined, 'Cycle Harvesters'),
            key: 'I',
            tierText: 'HOTKEY [I]',
            desc: t(
              'uiHud.dock.harv.desc',
              undefined,
              'Selects and jumps sequentially through your active Vitrix Harvesters.'
            ),
          } as unknown as HudEntityDef,
        },
        {
          btn: this.btnSalv,
          kind: 'dock',
          def: {
            id: 'dock_salv',
            name: t('uiHud.dock.cycleHarvTitle', { harv: UNITS.salvager.name }, `Cycle ${UNITS.salvager.name}s`),
            key: '⇧I',
            tierText: 'HOTKEY [⇧I]',
          } as unknown as HudEntityDef,
        },
        {
          btn: this.btnArmy,
          kind: 'dock',
          def: {
            id: 'dock_army',
            name: t('uiHud.dock.army.name', undefined, 'Select Combat Army'),
            key: 'F',
            tierText: 'HOTKEY [F]',
            desc: t(
              'uiHud.dock.army.desc',
              undefined,
              'Selects all combat-capable droids, vehicles, and aircraft under your command.'
            ),
          } as unknown as HudEntityDef,
        },
      ];

      for (const entry of dockEntries) {
        if (!entry.btn || !entry.def) continue;
        const entryKey = entry.key || (entry.def.key as string) || '';
        const cleanup = attachFallbackTooltip(
          entry.btn,
          buildInfoCard,
          () => {
            this._activeInfoTrigger = entry.btn;
            const liveKey = this._getHotkeyForDefId(entry.def.id) || entryKey;
            this._activeInfoMeta = { kind: entry.kind, def: entry.def, key: liveKey };
            this._renderBuildInfoCard(entry.kind, entry.def, this._lastSim, liveKey);
          },
          { placement: 'top', gap: 10 }
        );
        this._dockTooltipCleanups.push(cleanup);
      }
    }

    // 3. Performance Governor pill (`#hud-perf-pill`) tooltip via `#build-info-card`
    if (this.perfPillEl && this.buildInfoCard) {
      ownCleanup(
        this,
        attachFallbackTooltip(
          this.perfPillEl,
          this.buildInfoCard,
          (trigger, popover) => {
            const tip =
              trigger.dataset.tooltip ||
              t('uiHud.perf.nominalTooltip', undefined, 'System load nominal — full graphics settings active.');
            const lvl = Number(trigger.dataset.level || 0);
            const title =
              lvl > 0
                ? autoTuneLabel(Number(document.body.dataset.perfLevel || lvl))
                : t('uiHud.perf.governorTitle', undefined, 'PERFORMANCE GOVERNOR');
            this._renderSimpleTooltip(popover, title, tip, lvl >= 2 ? 'crit' : lvl === 1 ? 'warn' : 'info');
          },
          { placement: 'bottom', gap: 8 }
        )
      );
    }

    // 4. Ribbon controls and resource modules: the tooltip plate replaces native `title`.
    //    Each trigger carries `data-tip`, an optional `data-tip-detail` (live values) and
    //    `data-tip-keys` (rendered as keycaps, never as a sentence).
    if (this.buildInfoCard) {
      for (const el of document.querySelectorAll<HTMLElement>('#tactical-strip [data-tip]')) {
        ownCleanup(
          this,
          attachFallbackTooltip(
            el,
            this.buildInfoCard,
            (trigger, popover) => {
              const tip = getRibbonTip(trigger.dataset);
              this._renderSimpleTooltip(popover, tip.title, tip.detail, 'info', tip.keys);
            },
            { placement: 'bottom', gap: 8 }
          )
        );
      }
    }
  }

  _renderSimpleTooltip(
    popoverEl: HTMLElement | null,
    title: string,
    body: string,
    tone = 'info',
    keys: readonly string[] = []
  ): void {
    if (!popoverEl) return;
    presentInfoCard(popoverEl, 'simple');
    popoverEl.dataset.tone = tone;
    popoverEl.replaceChildren();
    const hdr = document.createElement('div');
    hdr.className = 'hud-tip-title';
    hdr.textContent = String(title || t('uiHud.tooltip.infoFallback', undefined, 'INFO'));
    for (const key of keys) {
      const cap = document.createElement('span');
      cap.className = 'k hud-tip-key';
      cap.textContent = key;
      hdr.append(cap);
    }
    popoverEl.append(hdr);
    if (body) {
      const desc = document.createElement('div');
      desc.className = 'hud-tip-body';
      desc.textContent = String(body);
      popoverEl.append(desc);
    }
  }

  setKeybinds(keybinds: Partial<KeybindMap> | null | undefined): void {
    this._keybinds = normalizeKeybindMap(keybinds);
    this.hudV2?.setKeybinds?.(this._keybinds);
    const kb = this._keybinds;
    if (typeof document !== 'undefined') {
      const setBadge = (sel: string, code: string) => {
        const el = document.querySelector<HTMLElement>(sel);
        if (el) el.textContent = formatKeyCodeLabel(code);
      };
      setBadge('#alert-keycap', kb.jumpAlert);
      setBadge('.pause-keycap', kb.pauseAlt);
      setBadge('#cmd-attack-move .cmd-key', kb.attackMove);
      setBadge('#cmd-stop .cmd-key', kb.stop);
      setBadge('#cmd-pack-yard .cmd-key', kb.packDeploy);
      setBadge('#cmd-deploy-mcv .cmd-key', kb.packDeploy);
      setBadge('#nomadic-action-key', kb.packDeploy);
      setBadge('#btn-home .k', kb.homeYard);
      setBadge('#btn-harv .k', kb.harvester);
      const salvKey = document.querySelector<HTMLElement>('#btn-salv .k');
      if (salvKey) salvKey.textContent = this._getHotkeyForDefId('dock_salv');
      setBadge('#btn-army .k', kb.selectAllArmy);
      setBadge('#btn-gauntlet-select-all .k', kb.selectAllArmy);
      setBadge('#btn-power-emp .power-key', kb.powerEmp);
      setBadge('#btn-power-recon .power-key', kb.powerRecon);
      setBadge('#btn-power-catalyst .power-key', kb.powerCatalyst);
      setBadge('#btn-tech .cmd-key', kb.techTree);

      // Titles and shortcut attributes that name a key follow the bindings too.
      const setTitle = (sel: string, text: string) => {
        const el = document.querySelector<HTMLElement>(sel);
        if (el) el.title = text;
      };
      setTitle(
        '#cmd-attack-move',
        t(
          'uiHud.cmd.attackMoveTitle',
          { key: formatKeyCodeLabel(kb.attackMove) },
          `Attack-Move (${formatKeyCodeLabel(kb.attackMove)})`
        )
      );
      setTitle(
        '#cmd-stop',
        t('uiHud.cmd.stopTitle', { key: formatKeyCodeLabel(kb.stop) }, `Stop (${formatKeyCodeLabel(kb.stop)})`)
      );
      setTitle(
        '#cmd-pack-yard',
        t(
          'uiHud.cmd.packYardTitle',
          { key: formatKeyCodeLabel(kb.packDeploy) },
          `Pack into Mobile MCV (${formatKeyCodeLabel(kb.packDeploy)})`
        )
      );
      setTitle(
        '#cmd-deploy-mcv',
        t(
          'uiHud.cmd.deployMcvTitle',
          { key: formatKeyCodeLabel(kb.packDeploy) },
          `Deploy MCV (${formatKeyCodeLabel(kb.packDeploy)})`
        )
      );
      setTitle(
        '#btn-tech',
        t(
          'uiHud.cmd.techTreeTitle',
          { key: formatKeyCodeLabel(kb.techTree) },
          `Open Command Progression Tech Tree (${formatKeyCodeLabel(kb.techTree)})`
        )
      );
      setTitle(
        '#btn-gauntlet-select-all',
        t(
          'uiHud.cmd.selectAllSquadTitle',
          { key: formatKeyCodeLabel(kb.selectAllArmy) },
          `Select All Squad Units (${formatKeyCodeLabel(kb.selectAllArmy)})`
        )
      );
      document.getElementById('nomadic-action-btn')?.setAttribute('data-tip-keys', formatKeyCodeLabel(kb.packDeploy));
      document.getElementById('alert-ticker')?.setAttribute('aria-keyshortcuts', keyCodeToAriaShortcut(kb.jumpAlert));
      document.getElementById('btn-voice-ptt')?.setAttribute('data-tip-keys', formatKeyCodeLabel(kb.voicePtt));
      document
        .getElementById('btn-pause')
        ?.setAttribute('data-tip-keys', `${formatKeyCodeLabel(kb.pauseAlt)} ${formatKeyCodeLabel(kb.pause)}`);
      document.getElementById('btn-music')?.setAttribute('data-tip-keys', formatKeyCodeLabel(kb.muteMusic));
      document.getElementById('btn-mute')?.setAttribute('data-tip-keys', formatKeyCodeLabel(kb.muteSfx));
      document.getElementById('btn-settings')?.setAttribute('data-tip-keys', formatKeyCodeLabel(kb.settings));
    }
    if (this._cmdPackKeySpan) {
      this._cmdPackKeySpan.textContent = formatKeyCodeLabel(kb.packDeploy);
    }
    this._lastExpKey = '';
    this._lastBuildInfoKey = '';
    this.setFactionTheme(this._activeFaction);
  }

  private _getHotkeyForDefId(defId: string): string {
    const kb = this._keybinds || DEFAULT_KEYBINDS;
    switch (defId) {
      case 'dock_home':
        return formatKeyCodeLabel(kb.homeYard);
      case 'dock_harv':
        return formatKeyCodeLabel(kb.harvester);
      case 'dock_salv':
        return `⇧${formatKeyCodeLabel(kb.harvester)}`;
      case 'dock_army':
        return formatKeyCodeLabel(kb.selectAllArmy);
      case 'emp_shockwave':
        return formatKeyCodeLabel(kb.powerEmp);
      case 'recon_sweep':
        return formatKeyCodeLabel(kb.powerRecon);
      case 'catalyst_strike':
        return formatKeyCodeLabel(kb.powerCatalyst);
      default:
        return '';
    }
  }

  private _handlePowerClick(powerId: string, btn: HTMLButtonElement | null): void {
    if (this._lastSim) {
      const playerTeam = this._lastSim.localTeam ?? this._lastSim.playerTeam ?? 0;
      const rosterView = getCampaignHudRosterView(
        this._lastSim as unknown as CampaignRosterSimLike,
        playerTeam,
        this._lastSim.teams?.[playerTeam]?.faction || this._activeFaction
      );
      if (rosterView.restricted && !rosterView.visiblePowers.includes(powerId as CampaignPowerId)) {
        return;
      }
    }
    if (btn?.classList.contains('lk') && this._lastSim) {
      const def = (POWERS as Record<string, PowerDef | undefined>)[powerId];
      const playerTeam = this._lastSim.localTeam ?? this._lastSim.playerTeam ?? 0;
      const team = this._lastSim.teams?.[playerTeam] || {};
      const lowPowerBlocked =
        powerId === 'catalyst_strike' &&
        Boolean(team.lowPower) &&
        Boolean((def?.prereq || []).every((p) => this._lastSim?.hasPrereqs?.(playerTeam, [p])));
      this._guideMissingPrerequisite(this._lastSim, 'power', powerId, def?.prereq || [], lowPowerBlocked);
      return;
    }
    this.cb.onActivatePower?.(powerId);
  }

  private _guideMissingPrerequisite(
    sim: HudSimLike,
    targetKind: 'building' | 'unit' | 'research' | 'power',
    targetId: string,
    prereqs: readonly string[],
    lowPowerBlocked = false
  ): void {
    const playerTeam = sim.localTeam ?? sim.playerTeam ?? 0;
    const team = sim.teams?.[playerTeam] || {};
    const factionId = team.faction || this._activeFaction || 'ironbloom';

    if (lowPowerBlocked) {
      // A terse status naming this faction's power plant; the highlighted card shows what to build.
      const plantName = (getDefName(BUILDINGS.power, factionId) || 'Power Plant').toUpperCase();
      this._highlightDockCard(
        'building',
        'power',
        t('uiHud.prereq.lowPowerPlant', { plant: plantName }, `LOW POWER · ${plantName}`)
      );
      return;
    }

    const ownedTypes = new Set<string>();
    for (const b of sim.buildings || []) {
      if (b && !b.dead && b.hp > 0 && b.team === playerTeam) {
        ownedTypes.add(b.type);
      }
    }
    const isResDone = (id: string): boolean => isTeamResearchDone(sim, playerTeam, team, id);

    const missingId = prereqs.find((p) => !ownedTypes.has(p) && !isResDone(p)) || null;
    if (!missingId) {
      if (targetKind === 'unit' && targetId === 'leviathan' && commandCoreOffer(sim, playerTeam).coreId === null) {
        this.showToast(t('uiHud.ascendance.needCore', undefined, 'Need 1 Core'), 2400);
      } else if (targetKind === 'power') {
        this.cb.onOpenTechTree?.(targetId);
      }
      return;
    }

    const bDef = (BUILDINGS as Record<string, HudEntityDef | undefined>)[missingId];
    const rDef = (RESEARCH as Record<string, HudEntityDef | undefined>)[missingId];
    const reqDef = bDef || rDef;
    const reqKind: 'building' | 'research' | null = bDef ? 'building' : rDef ? 'research' : null;
    const reqName = reqDef ? getDefName(reqDef, factionId) : missingId.toUpperCase();
    const reqPrereqs: string[] = reqDef?.prereq || [];
    const reqUnlocked = reqPrereqs.every((p) => ownedTypes.has(p) || isResDone(p));

    if (reqKind && reqUnlocked && (reqKind === 'research' || reqDef?.buildable !== false)) {
      this._highlightDockCard(reqKind, missingId, t('uiHud.prereq.requires', { name: reqName }, `Requires ${reqName}`));
      return;
    }

    const guideRoster = getCampaignHudRosterView(sim as unknown as CampaignRosterSimLike, playerTeam, factionId);
    if (guideRoster.restricted && !guideRoster.showTechTreeButton) {
      if (reqKind) {
        this._highlightDockCard(
          reqKind,
          missingId,
          t('uiHud.prereq.requires', { name: reqName }, `Requires ${reqName}`)
        );
      }
      return;
    }

    this.cb.onOpenTechTree?.(missingId);
  }

  private _highlightDockCard(kind: 'building' | 'research', id: string, toastMsg: string): void {
    this.revealProductionCard(kind, id, kind === 'research' ? 'research' : 'structures', true);
    this.showToast(toastMsg, 2400);
  }

  revealProductionCard(kind: 'building' | 'unit' | 'research', id: string, targetTab: string, focus = false): void {
    if (this.activeTab !== targetTab) {
      this.setTab(targetTab);
    }
    const entry = this._cards.get(`${kind}:${id}`);
    if (entry?.btn) {
      const catKey = entry.btn.dataset.catKey;
      if (catKey && entry.btn.classList.contains('is-cat-collapsed')) {
        this._collapsedCats.delete(catKey);
        this._expandedLockedCats.add(catKey);
        const hdr = this.productionGrid?.querySelector<HTMLElement>(`.prod-cat-header[data-cat-key="${catKey}"]`);
        hdr?.classList.remove('is-collapsed');
        hdr?.setAttribute('aria-expanded', 'true');
        for (const card of this.productionGrid?.querySelectorAll<HTMLElement>('.prod-card') || []) {
          if (card.dataset.catKey === catKey) card.classList.remove('is-cat-collapsed');
        }
      }
      for (const c of this._cards.values()) {
        c.btn.classList.remove('is-prereq-highlight');
      }
      entry.btn.classList.add('is-prereq-highlight');
      entry.btn.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
      // Pointer focus opens the card tooltip over the coach. Keep keyboard navigation intact.
      if (focus || document.activeElement?.matches?.(':focus-visible')) entry.btn.focus?.({ preventScroll: true });
      if (this._prereqHighlightTimer) clearTimeout(this._prereqHighlightTimer);
      this._prereqHighlightTimer = setTimeout(() => {
        entry.btn.classList.remove('is-prereq-highlight');
        this._prereqHighlightTimer = null;
      }, 2400);
    }
  }

  /** Updates the tooltip of each built inspector action button in place, so a hovered button keeps its node. */
  _syncExpActionTitles(
    actions: readonly { id: string; title?: string; accentCyan?: boolean; disabled?: boolean }[]
  ): void {
    const host = this._expActionsEl;
    if (!host) return;
    for (const a of actions) {
      const btn = host.querySelector<HTMLButtonElement>(`button[data-action-id="${a.id}"]`);
      if (!btn) continue;
      const title = a.title || '';
      if (btn.title !== title) btn.title = title;
      if (btn.style && a.accentCyan !== undefined) {
        const cyanOn = Boolean(a.accentCyan && !a.disabled);
        btn.style.background = cyanOn ? '#2be8ff' : '';
        btn.style.color = cyanOn ? '#06121a' : '';
        btn.style.borderColor = cyanOn ? '#2be8ff' : '';
      }
    }
  }

  triggerInspectorAction(actionId: string): boolean {
    if (!this._expActionsEl || this.readOnlyMode) return false;
    const btn = this._expActionsEl.querySelector<HTMLButtonElement>(`button[data-action-id="${actionId}"]`);
    if (!btn || btn.disabled || btn.hidden) return false;
    btn.click();
    return true;
  }

  setFactionTheme(factionId: string): void {
    const resolved = factionId || 'ironbloom';
    this._activeFaction = resolved;
    const pal = PALETTE.factions[resolved as FactionId] || PALETTE.factions.ironbloom;
    document.documentElement.style.setProperty('--faction-primary', pal.primaryHex);
    document.documentElement.style.setProperty('--faction-secondary', pal.secondaryHex);

    for (const btn of document.querySelectorAll<HTMLElement>('.build-tab')) {
      const tabId = btn.dataset.tab || '';
      const lbl = btn.querySelector<HTMLElement>('.tab-label');
      if (lbl && tabId) {
        lbl.textContent = getUiTabLabel(tabId, resolved);
      }
    }

    const yardName = getDefName(BUILDINGS.yard, resolved) || 'Construction Yard';
    const harvName = getDefName(UNITS.harvester, resolved) || 'Harvester';
    const kb = this._keybinds || DEFAULT_KEYBINDS;
    if (this.btnHome) {
      this.btnHome.removeAttribute('title');
      this.btnHome.setAttribute(
        'aria-label',
        t(
          'uiHud.dock.jumpToYardAria',
          { yard: yardName, key: formatKeyCodeLabel(kb.homeYard) },
          `Jump to ${yardName} (${formatKeyCodeLabel(kb.homeYard)})`
        )
      );
    }
    const salvName = getDefName(UNITS.salvager, resolved) || 'Salvage Crawler';
    const harvKey = formatKeyCodeLabel(kb.harvester);
    for (const [btn, harv, key] of [
      [this.btnHarv, harvName, harvKey],
      [this.btnSalv, salvName, `Shift+${harvKey}`],
    ] as const) {
      btn?.removeAttribute('title');
      btn?.setAttribute('aria-label', t('uiHud.dock.cycleHarvAria', { harv, key }, `Cycle ${harv}s (${key})`));
    }
    const mcvName = getDefName(UNITS.mcv, resolved) || 'MCV';
    const refineryName = getDefName(BUILDINGS.refinery, resolved) || 'Refinery';
    const packKey = formatKeyCodeLabel(kb.packDeploy);
    if (this.cmdPackYard) {
      this.cmdPackYard.title = t(
        'uiHud.cmd.packFactionYardTitle',
        { yard: yardName, mcv: mcvName, key: packKey },
        `Pack ${yardName} into ${mcvName} (${packKey})`
      );
    }
    if (this.cmdDeployMcv) {
      this.cmdDeployMcv.title = t(
        'uiHud.cmd.deployFactionMcvTitle',
        { mcv: mcvName, yard: yardName, key: packKey },
        `Deploy ${mcvName} into ${yardName} on clear 4×4 ground (${packKey})`
      );
    }
    if (this.cmdReturn) {
      this.cmdReturn.title = t(
        'uiHud.cmd.returnCargoTitle',
        { refinery: refineryName },
        `Return cargo to ${refineryName}`
      );
    }

    const syncPowerButtonMeta = (btn: HTMLButtonElement | null, powerId: string, hotkey: string): void => {
      if (!btn) return;
      const def = (POWERS as Record<string, PowerDef>)[powerId];
      if (!def) return;
      const nameEl = btn.querySelector<HTMLElement>('.power-name');
      if (nameEl) nameEl.textContent = getDefShort(def, resolved).toUpperCase();
      btn.removeAttribute('title');
      // The visible content (name, key, LOCKED / cooldown status) stays the accessible name, so state changes
      // are read; the full name and description go in a description instead.
      btn.removeAttribute('aria-label');
      const descId = `${btn.id || powerId}-desc`;
      let descEl = btn.querySelector<HTMLElement>(`#${descId}`);
      if (!descEl) {
        descEl = document.createElement('span');
        descEl.id = descId;
        descEl.hidden = true;
        btn.appendChild(descEl);
      }
      descEl.textContent = `${getDefName(def, resolved)} (${hotkey}): ${getDefDesc(def, resolved)}`;
      btn.setAttribute('aria-describedby', descId);
    };
    syncPowerButtonMeta(this.btnPowerEmp, 'emp_shockwave', formatKeyCodeLabel(kb.powerEmp));
    syncPowerButtonMeta(this.btnPowerRecon, 'recon_sweep', formatKeyCodeLabel(kb.powerRecon));
    syncPowerButtonMeta(this.btnPowerCatalyst, 'catalyst_strike', formatKeyCodeLabel(kb.powerCatalyst));

    this._lastBuildInfoKey = '';
    this._builtTab = null;
    if (this.productionGrid) {
      this._rebuildTabGrid(this.activeTab);
    }
  }

  setFactionIcons(iconMap: Record<string, string> | null | undefined): void {
    this._factionIcons = iconMap && typeof iconMap === 'object' ? iconMap : null;
    for (const entry of this._cards.values()) {
      if (entry?.art && entry?.def?.id) {
        entry.art.innerHTML = getEntityIconHtml(entry.def.id, this._factionIcons);
      }
    }
    this._lastInspectorKey = '';
  }

  private _syncCampaignRosterChrome(sim: HudSimLike, playerTeam: number, isGauntlet: boolean): CampaignHudRosterView {
    const activeFaction =
      (playerTeam >= 0 ? sim.teams?.[playerTeam]?.faction : null) || this._activeFaction || 'ironbloom';
    const view = getCampaignHudRosterView(sim as unknown as CampaignRosterSimLike, playerTeam, activeFaction);
    if (isGauntlet) return view;

    const tabBtns = () =>
      typeof document !== 'undefined' ? Array.from(document.querySelectorAll<HTMLElement>('.build-tab')) : [];

    if (view.restricted) {
      this._wasCampaignRosterRestricted = true;
      if (this.buildTabsEl) this.buildTabsEl.hidden = !view.hasAnyProduction;
      if (this.productionGrid) this.productionGrid.hidden = !view.hasAnyProduction;
      if (this.sidebarFooterEl) this.sidebarFooterEl.hidden = !view.showSidebarFooter;
      if (this.btnTech) this.btnTech.hidden = !view.showTechTreeButton;
      if (this.btnHome) this.btnHome.hidden = !view.showHomeButton;
      if (this.btnHarv) this.btnHarv.hidden = !view.showHarvButton;
      if (this.btnSalv) this.btnSalv.hidden = !view.showSalvButton;
      if (this.powersBarEl) this.powersBarEl.hidden = view.visiblePowers.length === 0;

      for (const btn of tabBtns()) {
        const tabId = btn.dataset.tab as CampaignProductionTabId;
        const visible = view.visibleTabs.includes(tabId);
        btn.hidden = !visible;
        btn.setAttribute('aria-hidden', String(!visible));
        btn.tabIndex = visible ? 0 : -1;
      }

      if (view.visibleTabs.length > 0 && !view.visibleTabs.includes(this.activeTab as CampaignProductionTabId)) {
        this.setTab(view.visibleTabs[0]);
      } else if (this.productionGrid && this._builtRosterKey !== view.key) {
        this._builtTab = null;
        this._rebuildTabGrid(this.activeTab);
      }
    } else if (this._wasCampaignRosterRestricted) {
      this._wasCampaignRosterRestricted = false;
      if (this.buildTabsEl) this.buildTabsEl.hidden = false;
      if (this.productionGrid) this.productionGrid.hidden = false;
      if (this.sidebarFooterEl) this.sidebarFooterEl.hidden = false;
      if (this.btnTech) this.btnTech.hidden = false;
      if (this.btnHome) this.btnHome.hidden = false;
      if (this.btnHarv) this.btnHarv.hidden = false;
      if (this.btnSalv) this.btnSalv.hidden = false;
      if (this.powersBarEl) this.powersBarEl.hidden = false;
      for (const btn of tabBtns()) {
        btn.hidden = false;
        btn.removeAttribute('aria-hidden');
        btn.tabIndex = 0;
      }
      if (this.productionGrid && this._builtRosterKey !== view.key) {
        this._builtTab = null;
        this._rebuildTabGrid(this.activeTab);
      }
    }
    return view;
  }

  /**
   * Opens the build tab of a producer when the player selects it, such as Vehicles for a War Foundry. It acts once per
   * new selection, so a tab the player picks while the building stays selected is kept.
   */
  _followSelectedProducerTab(sim: HudSimLike, uiState: Record<string, any>, localTeam: number): void {
    const ids: number[] = Array.isArray(uiState.selectedIds) ? uiState.selectedIds : [];
    const key = ids.join(',');
    if (key === this._lastProducerTabSelKey) return;
    this._lastProducerTabSelKey = key;
    if (this.readOnlyMode || uiState.placement?.active) return;
    const tab = getProducerTabForSelection(ids, sim.units || [], sim.buildings || [], localTeam);
    if (!tab || tab === this.activeTab) return;
    const view = getCampaignHudRosterView(sim as unknown as CampaignRosterSimLike, localTeam);
    if (view.restricted && !view.visibleTabs.includes(tab as CampaignProductionTabId)) return;
    this.setTab(tab);
  }

  setTab(tab: string): void {
    if (this._lastSim) {
      const playerTeam = this._lastSim.localTeam ?? this._lastSim.playerTeam ?? 0;
      const view = getCampaignHudRosterView(this._lastSim as unknown as CampaignRosterSimLike, playerTeam);
      if (view.restricted) {
        if (view.visibleTabs.length === 0) return;
        if (!view.visibleTabs.includes(tab as CampaignProductionTabId)) {
          if (view.visibleTabs.includes(this.activeTab as CampaignProductionTabId)) return;
          tab = view.visibleTabs[0];
        }
      }
    }
    this.activeTab = tab;
    for (const btn of document.querySelectorAll<HTMLElement>('.build-tab')) {
      const isMatch = btn.dataset.tab === tab;
      btn.classList.toggle('active', isMatch);
      btn.setAttribute('aria-pressed', String(isMatch));
    }
    this._rebuildTabGrid(tab);
  }

  private _pendingGridBuild: string | null = null;

  _rebuildTabGrid(tab: string): void {
    // The paused background match behind the menu needs no production cards or tooltip triggers.
    const body = typeof document === 'undefined' ? null : document.body?.classList;
    if (body?.contains?.('is-booting') || body?.contains?.('in-lobby')) {
      this._pendingGridBuild = tab;
      return;
    }
    this._pendingGridBuild = null;
    const simTeamIdx = this._lastSim ? (this._lastSim.localTeam ?? this._lastSim.playerTeam ?? 0) : 0;
    const activeFactionId =
      (simTeamIdx >= 0 ? this._lastSim?.teams?.[simTeamIdx]?.faction : null) || this._activeFaction || 'ironbloom';
    const rosterView = getCampaignHudRosterView(
      this._lastSim as unknown as CampaignRosterSimLike,
      simTeamIdx,
      activeFactionId
    );
    if (
      !this.productionGrid ||
      (this._builtTab === tab && this._builtFaction === activeFactionId && this._builtRosterKey === rosterView.key)
    ) {
      return;
    }
    this._builtTab = tab;
    this._builtFaction = activeFactionId;
    this._builtRosterKey = rosterView.key;
    for (const cleanup of this._cardTooltipCleanups) {
      cleanup();
    }
    this._cardTooltipCleanups = [];
    this.productionGrid.replaceChildren();
    this._cards.clear();
    this._catHeaders.clear();

    const items: Array<{ kind: 'building' | 'unit' | 'research'; def: HudEntityDef }> = [];
    if (tab === 'structures') {
      const wondersDisabled =
        this._lastSim?.mutators?.wonders === false &&
        !(rosterView.restricted && rosterView.itemsByTab.structures.includes('wonder'));
      const ids = rosterView.restricted ? rosterView.itemsByTab.structures : getFactionBuildingOrder(activeFactionId);
      for (const id of ids) {
        if (id === 'wonder' && wondersDisabled) continue;
        const def = (resolveBuildingDef(id, activeFactionId) || BUILDINGS[id]) as unknown as HudEntityDef | undefined;
        if (def && def.buildable !== false) items.push({ kind: 'building', def });
      }
    } else if (tab === 'research') {
      const ids = rosterView.restricted ? rosterView.itemsByTab.research : getFactionResearchOrder(activeFactionId);
      for (const id of ids) {
        const def = (resolveResearchDef(id, activeFactionId) || RESEARCH[id]) as unknown as HudEntityDef | undefined;
        if (def) items.push({ kind: 'research', def });
      }
    } else {
      const wantCat = tab === 'droids' ? 'droid' : 'vehicle';
      const ids = rosterView.restricted
        ? tab === 'droids'
          ? rosterView.itemsByTab.droids
          : rosterView.itemsByTab.vehicles
        : getFactionUnitOrder(activeFactionId);
      for (const id of ids) {
        const def = (resolveUnitDef(id, activeFactionId) || UNITS[id]) as unknown as HudEntityDef | undefined;
        if (def && def.category === wantCat) items.push({ kind: 'unit', def });
      }
    }
    if (rosterView.restricted && items.length === 0) return;

    const cats = (UI_CATEGORIES as Record<string, Array<{ id: string; label: string; accent?: string }>>)[tab] || [];
    const grouped = new Map<string, Array<{ kind: 'building' | 'unit' | 'research'; def: HudEntityDef }>>();
    for (const cat of cats) grouped.set(cat.id, []);
    const uncategorized: Array<{ kind: 'building' | 'unit' | 'research'; def: HudEntityDef }> = [];
    for (const entry of items) {
      const bucket = entry.def.uiCategory && grouped.get(entry.def.uiCategory);
      if (bucket) bucket.push(entry);
      else uncategorized.push(entry);
    }

    const sections: Array<{
      cat: { id: string; label: string; accent?: string };
      list: Array<{ kind: 'building' | 'unit' | 'research'; def: HudEntityDef }>;
    }> = [];
    for (const cat of cats) {
      const list = grouped.get(cat.id);
      if (list && list.length > 0) sections.push({ cat, list });
    }
    if (uncategorized.length > 0) {
      sections.push({
        cat: { id: 'other', label: t('uiHud.prod.categoryOther', undefined, 'OTHER'), accent: 'cyan' },
        list: uncategorized,
      });
    }

    // Compact / available-first toggle toolbar (#177)
    const toolbar = document.createElement('div');
    toolbar.className = 'prod-grid-toolbar';
    const compactBtn = document.createElement('button');
    compactBtn.type = 'button';
    compactBtn.className = this._compactLockedCats ? 'bt prod-compact-btn is-active' : 'bt prod-compact-btn';
    compactBtn.setAttribute('aria-pressed', String(this._compactLockedCats));
    setToggleLabel(
      compactBtn,
      this._compactLockedCats,
      t('uiHud.prod.availableFirstOn', undefined, 'AVAILABLE FIRST: ON'),
      t('uiHud.prod.compactLocked', undefined, 'COMPACT LOCKED')
    );
    compactBtn.addEventListener(
      'click',
      () => {
        this._compactLockedCats = !this._compactLockedCats;
        try {
          if (typeof window !== 'undefined') {
            window.localStorage?.setItem('malfuture_compact_locked_v1', this._compactLockedCats ? '1' : '0');
          }
        } catch {
          // Ignore storage failures
        }
        this._expandedLockedCats.clear();
        this._builtTab = null;
        this._rebuildTabGrid(this.activeTab);
        if (this._lastSim) {
          const pTeam = this._lastSim.localTeam ?? this._lastSim.playerTeam ?? 0;
          const tObj = this._lastSim.teams?.[pTeam] || {};
          this._updateProductionCards(this._lastSim, tObj, {});
        }
        this.cb.onUiClick?.();
      },
      listenerOptions(this)
    );
    this._compactToggleBtn = compactBtn;
    toolbar.appendChild(compactBtn);
    this.productionGrid.appendChild(toolbar);

    const simForLockCheck = this._lastSim;
    const lockTeamIdx = simForLockCheck ? (simForLockCheck.localTeam ?? simForLockCheck.playerTeam ?? 0) : 0;
    const isCatAllLocked = (list: Array<{ kind: 'building' | 'unit' | 'research'; def: HudEntityDef }>): boolean => {
      if (!simForLockCheck) return false;
      for (const { def } of list) {
        const prereq = def.prereq || [];
        if (prereq.length === 0 || simForLockCheck.hasPrereqs?.(lockTeamIdx, prereq)) {
          return false;
        }
      }
      return true;
    };

    const orderedSections = this._compactLockedCats
      ? [...sections].sort((a, b) => Number(isCatAllLocked(a.list)) - Number(isCatAllLocked(b.list)))
      : sections;
    this._renderProductionCategories(
      orderedSections,
      tab,
      isCatAllLocked,
      activeFactionId,
      simForLockCheck,
      lockTeamIdx,
      rosterView
    );
  }

  private _renderProductionCategories(
    orderedSections: {
      cat: { id: string; label: string; accent?: string };
      list: Array<{ kind: 'building' | 'unit' | 'research'; def: HudEntityDef }>;
    }[],
    tab: string,
    isCatAllLocked: (list: Array<{ kind: 'building' | 'unit' | 'research'; def: HudEntityDef }>) => boolean,
    activeFactionId: any,
    simForLockCheck: HudSimLike | null,
    lockTeamIdx: number,
    rosterView: CampaignHudRosterView
  ): void {
    if (!this.productionGrid) return;

    for (const { cat, list } of orderedSections) {
      const catKey = `${tab}:${cat.id}`;
      const allLocked = this._compactLockedCats && isCatAllLocked(list);
      const isCollapsed = this._collapsedCats.has(catKey) || (allLocked && !this._expandedLockedCats.has(catKey));
      const hdr = document.createElement('button');
      hdr.type = 'button';
      hdr.className = isCollapsed ? 'prod-cat-header is-collapsed' : 'prod-cat-header';
      if (allLocked) hdr.classList.add('is-all-locked');
      hdr.dataset.cat = cat.id;
      hdr.dataset.catKey = catKey;
      hdr.dataset.accent = cat.accent || 'cyan';
      hdr.setAttribute('aria-expanded', String(!isCollapsed));
      const chevSpan = document.createElement('span');
      chevSpan.className = 'prod-cat-chevron';
      chevSpan.setAttribute('aria-hidden', 'true');
      chevSpan.textContent = '▾';
      const titleSpan = document.createElement('span');
      titleSpan.className = 'prod-cat-label';
      titleSpan.textContent = cat.id === 'other' ? cat.label : getUiCategoryLabel(tab, cat.id, activeFactionId);
      const countSpan = document.createElement('span');
      countSpan.className = 'prod-cat-count';
      countSpan.textContent = `${list.length}`;
      const badge = document.createElement('span');
      badge.className = 'prod-cat-badge';
      badge.hidden = !allLocked;
      if (allLocked) badge.textContent = t('uiHud.prod.locked', undefined, 'LOCKED');
      hdr.append(chevSpan, titleSpan, badge, countSpan);
      hdr.addEventListener(
        'click',
        () => {
          const currentlyCollapsed = hdr.classList.contains('is-collapsed');
          const nextCollapsed = !currentlyCollapsed;
          if (hdr.classList.contains('is-all-locked') && this._compactLockedCats) {
            if (nextCollapsed) this._expandedLockedCats.delete(catKey);
            else this._expandedLockedCats.add(catKey);
          }
          if (nextCollapsed) this._collapsedCats.add(catKey);
          else this._collapsedCats.delete(catKey);
          hdr.classList.toggle('is-collapsed', nextCollapsed);
          hdr.setAttribute('aria-expanded', String(!nextCollapsed));
          if (this.productionGrid) {
            for (const card of this.productionGrid.querySelectorAll<HTMLElement>('.prod-card')) {
              if (card.dataset.catKey === catKey) {
                card.classList.toggle('is-cat-collapsed', nextCollapsed);
              }
            }
          }
          try {
            if (typeof window !== 'undefined') {
              window.localStorage?.setItem('malfuture_collapsed_cats_v1', JSON.stringify([...this._collapsedCats]));
            }
          } catch {
            // Ignore storage failures
          }
          this.cb.onUiClick?.();
        },
        listenerOptions(this)
      );
      this._catHeaders.set(catKey, badge);
      this.productionGrid.appendChild(hdr);

      for (const { kind, def } of list) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = isCollapsed ? 'prod-card cd is-cat-collapsed' : 'prod-card cd';
        btn.dataset.kind = kind;
        btn.dataset.type = def.id;
        btn.dataset.catKey = catKey;

        const thumb = document.createElement('div');
        thumb.className = 'prod-thumb';

        const pctOverlayEl = document.createElement('span');
        pctOverlayEl.className = 'prod-pct-overlay';
        pctOverlayEl.hidden = true;
        const pctLabelEl = document.createElement('span');
        pctLabelEl.className = 'nm prod-pct-val';
        pctLabelEl.textContent = '0%';
        const pctBarTrack = document.createElement('span');
        pctBarTrack.className = 'bar prod-pct-bar';
        const pctBarEl = document.createElement('i');
        pctBarEl.className = 'flow';
        pctBarTrack.appendChild(pctBarEl);
        pctOverlayEl.append(pctLabelEl, pctBarTrack);

        const readyTag = document.createElement('span');
        readyTag.className = 'prod-ready-tag';
        const placingPill = document.createElement('span');
        placingPill.className = 'nm pulse prod-placing-pill';
        const placingLabel = t('uiHud.prod.placing', undefined, 'PLACING');
        if (placingLabel === 'PLACING') {
          placingPill.textContent = 'PLACING';
        } else {
          placingPill.textContent = placingLabel;
        }
        readyTag.appendChild(placingPill);
        readyTag.hidden = true;

        const shortfallEl = document.createElement('span');
        shortfallEl.className = 'prod-shortfall-bar';
        shortfallEl.hidden = true;
        const shortfallTextEl = document.createElement('span');
        shortfallTextEl.className = 'nm prod-shortfall-text';
        shortfallEl.appendChild(shortfallTextEl);

        const lockOverlayEl = document.createElement('span');
        lockOverlayEl.className = 'prod-lock-overlay';
        lockOverlayEl.hidden = true;
        lockOverlayEl.innerHTML = `<svg viewBox="0 0 16 16" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7.5h8v6H4zM5.5 7.5V5a2.5 2.5 0 015 0v2.5"/></svg>`;

        const doneTag = document.createElement('span');
        doneTag.className = 'prod-done-tag';
        doneTag.innerHTML = `<span class="nm prod-online-pill">${t('uiHud.prod.online', undefined, 'ONLINE')}</span>`;
        doneTag.hidden = true;

        let popBadge = null;
        let popCapTag = null;
        if (kind === 'unit') {
          popBadge = document.createElement('span');
          popBadge.className = 'prod-pop-badge nm';
          const population =
            def.id === 'leviathan' && simForLockCheck
              ? commandCoreOffer(simForLockCheck, lockTeamIdx).popCost
              : (def.popCost ?? 1);
          popBadge.textContent = `${formatNumber(population)}P`;

          popCapTag = document.createElement('span');
          popCapTag.className = 'prod-pop-cap-tag';
          const popCapPill = document.createElement('span');
          popCapPill.className = 'nm prod-popcap-pill';
          popCapPill.textContent =
            rosterView.restricted && rosterView.maxYardTier <= 1
              ? 'POP CAP'
              : t(
                  'uiHud.prod.popCapUpgradeYard',
                  { yard: getDefShort(BUILDINGS.yard, activeFactionId).toUpperCase() },
                  `POP CAP — UPGRADE ${getDefShort(BUILDINGS.yard, activeFactionId).toUpperCase()}`
                );
          popCapTag.appendChild(popCapPill);
          popCapTag.hidden = true;
        }

        const queueBadge = document.createElement('span');
        queueBadge.className = 'prod-queue-badge nm';
        queueBadge.hidden = true;

        const art = document.createElement('div');
        art.className = 'prod-art';
        art.innerHTML = getEntityIconHtml(def.id, this._factionIcons);

        const powerEl = document.createElement('span');
        powerEl.className = 'prod-power nm';
        if (kind === 'building') {
          const pw = def.power || 0;
          powerEl.innerHTML = `<svg viewBox="0 0 16 16" width="9" height="9" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M9 1L3 9h4l-1 6 6-8H8z"/></svg>${pw >= 0 ? `+${pw}` : `${pw}`}`;
          powerEl.classList.add(pw >= 0 ? 'pos' : 'neg');
        } else {
          powerEl.textContent = `${def.buildTime}s`;
        }

        thumb.append(art, powerEl, pctOverlayEl, readyTag, doneTag, shortfallEl, lockOverlayEl, queueBadge);
        if (popBadge) thumb.appendChild(popBadge);
        if (popCapTag) thumb.appendChild(popCapTag);

        const nameEl = document.createElement('div');
        nameEl.className = 'prod-name cdn';
        nameEl.textContent = getDefShort(def, activeFactionId);

        const meta = document.createElement('div');
        meta.className = 'prod-meta cdm';

        const costEl = document.createElement('span');
        costEl.className = 'prod-cost';
        costEl.textContent = `$${def.cost}`;

        const alloyEl = document.createElement('span');
        alloyEl.className = 'prod-alloy';
        alloyEl.textContent = (def.alloyCost || 0) > 0 ? `${def.alloyCost}A` : '';

        meta.append(costEl, alloyEl);
        btn.append(thumb, nameEl, meta);

        btn.addEventListener(
          'click',
          (e) => {
            if (btn.classList.contains('lk') && this._lastSim) {
              this._guideMissingPrerequisite(this._lastSim, kind, def.id, def.prereq || []);
              return;
            }
            this.cb.onProductionClick?.(kind, def.id, e);
          },
          listenerOptions(this)
        );
        btn.addEventListener(
          'contextmenu',
          (e) => {
            e.preventDefault();
            this.cb.onProductionRightClick?.(kind, def.id);
          },
          listenerOptions(this)
        );
        if (this.buildInfoCard) {
          const cleanup = attachFallbackTooltip(
            btn,
            this.buildInfoCard,
            () => {
              this._activeInfoTrigger = btn;
              this._activeInfoMeta = { kind, def };
              this._renderBuildInfoCard(kind, def, this._lastSim);
            },
            { placement: 'left', gap: 10, rightReserve: 354 }
          );
          this._cardTooltipCleanups.push(cleanup);
        }

        this.productionGrid.appendChild(btn);
        this._cards.set(`${kind}:${def.id}`, {
          btn,
          art,
          nameEl,
          pctOverlayEl,
          pctLabelEl,
          pctBarEl,
          shortfallEl,
          shortfallTextEl,
          lockOverlayEl,
          readyTag,
          doneTag,
          popBadge,
          popCapTag,
          queueBadge,
          powerEl,
          costEl,
          alloyEl,
          def,
          kind,
        });
      }
    }
  }

  setReadOnly(readOnly: boolean): void {
    const next = Boolean(readOnly);
    if (this.readOnlyMode === next) return;
    this.readOnlyMode = next;
    this._lastHudSelKey = '';
    this._lastInspectorKey = '';
    this._lastStatsKey = '';
    if (this.inspectorActionsEl && next) {
      this.inspectorActionsEl.hidden = true;
    }
  }

  update(
    sim: HudSimLike | null | undefined,
    uiState: Record<string, any> = {},
    metrics: Record<string, any> = {},
    musicState: HudMusicPlaybackState | null = null
  ): void {
    if (!sim) return;
    this._lastSim = sim;
    if (this._pendingGridBuild) this._rebuildTabGrid(this._pendingGridBuild);
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const selIds = uiState.selectedIds as number[] | undefined;
    const rosterKey =
      getCampaignChapterRosterForTeam(sim as unknown as CampaignRosterSimLike, sim.localTeam ?? sim.playerTeam ?? 0)
        ?.key ?? '';
    const selKey = `${selIds?.length || 0}:${selIds?.[0] ?? ''}:${uiState.selectedMapObject?.id ?? ''}:${uiState.mode || ''}:${uiState.placement?.active ? uiState.placement.type : ''}:${uiState.paused ? 1 : 0}:${uiState.simSpeed || 1}:${uiState.muted ? 1 : 0}:${uiState.musicMuted ? 1 : 0}:${rosterKey}`;
    const tick = sim.tick;
    const infoOpen = Boolean(
      this._activeInfoTrigger &&
      this._activeInfoMeta &&
      presenting(this.buildInfoCard, 'build') &&
      isPopoverOpen(this.buildInfoCard)
    );
    if (!infoOpen) {
      this._lastBuildInfoKey = '';
      this._buildInfoVtxChip = null;
      this._buildInfoAlloyChip = null;
    }

    const heavyDue =
      tick === undefined ||
      tick !== this._lastHudSimTick ||
      selKey !== this._lastHudSelKey ||
      nowMs - this._lastHudUpdateMs >= 80;

    if (!heavyDue) {
      this._updateCursorAndModeBanner(uiState, sim);
      if (uiState.showDebug && this.debugPanel && !this.debugPanel.hidden) {
        this._updateDebugPanel(sim, uiState, metrics);
      }
      if (infoOpen && this._activeInfoMeta) {
        this._renderBuildInfoCard(
          this._activeInfoMeta.kind,
          this._activeInfoMeta.def,
          sim,
          this._activeInfoMeta.key || ''
        );
      }
      return;
    }

    this._lastHudSimTick = tick ?? -1;
    this._lastHudUpdateMs = nowMs;
    this._lastHudSelKey = selKey;

    const playerTeam = sim.localTeam ?? sim.playerTeam ?? 0;
    const team = sim.teams?.[playerTeam] || sim.players?.[playerTeam] || {};
    const observedTeamIdx =
      playerTeam >= 0 ? playerTeam : typeof uiState.observerPovTeam === 'number' ? uiState.observerPovTeam : 0;
    const liveFaction = sim.teams?.[observedTeamIdx]?.faction || team.faction || this._activeFaction || 'ironbloom';
    if (liveFaction && liveFaction !== this._builtFaction) {
      this._activeFaction = liveFaction;
      this._builtTab = null;
      this._builtFaction = null;
      if (this.productionGrid) {
        this._rebuildTabGrid(this.activeTab);
      }
    }
    const isGauntlet =
      sim.gameMode === 'tactical_gauntlet' || Boolean((sim as Record<string, any>).tacticalGauntlet?.active);
    this._updateGauntletModeChrome(isGauntlet);
    const campaignRosterView = this._syncCampaignRosterChrome(sim, playerTeam, isGauntlet);
    if (!isGauntlet) {
      this._followSelectedProducerTab(sim, uiState, playerTeam);
    }

    this._updateTacticalStrip(sim, uiState, musicState);
    if (!isGauntlet) {
      this._updateCommanderPowers(sim, team, uiState);
      this._updateEconomyAndPower(sim, team);
      if (campaignRosterView.hasAnyProduction) {
        this._updateProductionCards(sim, team, uiState);
      }
    }
    this._updateCursorAndModeBanner(uiState, sim);
    const hudUiState = this.readOnlyMode || playerTeam < 0 ? { ...uiState, readOnly: true, isObserver: true } : uiState;
    this._updateInspector(sim, hudUiState);
    this.expansionHud?.update?.(sim as unknown as SimulationLike & Record<string, any>, hudUiState);
    this.hudV2?.update?.(sim as unknown as SimulationLike & Record<string, any>, hudUiState);
    this._updateDebugPanel(sim, uiState, metrics);
    if (metrics && metrics.perfGovernor) {
      this.updatePerfGovernorPill(metrics.perfGovernor as PerfGovernorState);
    }
    if (infoOpen && this._activeInfoMeta) {
      this._renderBuildInfoCard(
        this._activeInfoMeta.kind,
        this._activeInfoMeta.def,
        sim,
        this._activeInfoMeta.key || ''
      );
    }
  }

  _renderBuildInfoCard(
    kind: string,
    def: HudEntityDef | null | undefined,
    sim: HudSimLike | null | undefined,
    hotkey = ''
  ): void {
    const card = this.buildInfoCard;
    if (!card || !def) return;
    if (presentInfoCard(card, 'build')) this._lastBuildInfoKey = '';
    if (kind === 'dock' || kind === 'power') return this._renderDockOrPowerInfo(kind, sim, def, hotkey, card);
    const playerTeam = sim?.localTeam ?? sim?.playerTeam ?? 0;
    const team = sim?.teams?.[playerTeam] || {};
    const credits = team.credits ?? 0;
    const alloy = team.alloy ?? 0;
    const factionDef = FACTIONS[(team.faction || team.factionId || 'ironbloom') as FactionId];

    const ownedTypes = new Set<string>();
    for (const b of sim?.buildings || []) {
      if (b && !b.dead && b.hp > 0 && b.team === playerTeam) ownedTypes.add(b.type);
    }
    const factionId = factionDef?.id || team.faction || this._activeFaction || 'ironbloom';
    const infoRosterView = getCampaignHudRosterView(sim as unknown as CampaignRosterSimLike, playerTeam, factionId);
    const isResearchDone = (id: string): boolean => {
      if (sim && typeof sim.hasResearch === 'function') return Boolean(sim.hasResearch(playerTeam, id));
      const r = team.research;
      if (!r) return false;
      return r instanceof Set ? r.has(id) : Array.isArray(r) ? r.includes(id) : Boolean(r[id]);
    };
    const prereqList: string[] = def.prereq || [];
    let prereqMask = '';
    let prereqsMet = true;
    for (let i = 0; i < prereqList.length; i++) {
      const p = prereqList[i];
      const met = ownedTypes.has(p) || isResearchDone(p);
      prereqMask += met ? '1' : '0';
      if (!met) prereqsMet = false;
    }

    const core = kind === 'unit' && def.id === 'leviathan' && sim ? commandCoreOffer(sim, playerTeam) : null;
    if (core) {
      prereqMask += `:${core.coreId}:${core.banked}:${core.ascendance}`;
      if (core.coreId === null) prereqsMet = false;
    }
    const { vtx: effCost, alloy: effAlloy } = getEffectiveItemCost(sim, playerTeam, kind, core ?? def);
    const popUsage = kind === 'unit' && typeof sim?.getPopUsage === 'function' ? sim.getPopUsage(playerTeam) : null;
    const popCost = kind === 'unit' ? (core?.popCost ?? def.popCost ?? 1) : 0;
    const popBlocked = Boolean(
      popCost > 0 &&
      popUsage &&
      (popUsage.used || 0) + (popUsage.queued || 0) + popCost > (popUsage.cap ?? YARD_TIERS?.[4]?.popCap ?? 280) &&
      !sim?.isMcvPopCapExempt?.(playerTeam, def.id)
    );
    const doneItem = kind === 'research' && isResearchDone(def.id);
    const isReady = team.readyBuilding === def.id;
    const yardTier = team.yardTier ?? 1;
    const btMult =
      typeof sim?.doomsday?.getBuildTimeMult === 'function' ? sim.doomsday.getBuildTimeMult(kind, def.id) : 1;
    const effBuildTime = Math.round(def.buildTime * btMult * 10) / 10;
    const capFailure =
      kind === 'building' && def.id === 'superweapon'
        ? (sim?.doomsday?.getCatalystCapFailure?.(playerTeam, 'superweapon', { includeReadyAndQueue: true }) ?? null)
        : null;
    const lackVtx = credits < effCost;
    const lackAlloy = alloy < effAlloy;
    const canToggleInPlace = typeof card.querySelector === 'function';
    const cardKey = `${kind}:${def.id}:${hotkey}:${factionId}:${infoRosterView.key}:${effCost}:${effAlloy}:${effBuildTime}:${capFailure ? `${capFailure.have}/${capFailure.need}` : ''}:${prereqMask}:${doneItem ? 1 : 0}:${isReady ? 1 : 0}:${popBlocked ? 1 : 0}:${yardTier}${canToggleInPlace ? '' : `:${lackVtx ? 1 : 0}:${lackAlloy ? 1 : 0}`}`;
    if (this._lastBuildInfoKey === cardKey) {
      if (canToggleInPlace) {
        this._buildInfoVtxChip?.classList?.toggle('lack', lackVtx);
        this._buildInfoAlloyChip?.classList?.toggle('lack', lackAlloy);
      }
      return;
    }
    this._lastBuildInfoKey = cardKey;

    const stats: Array<[string, string]> = [];
    if (def.hp) stats.push([t('uiHud.info.stat.hp', undefined, 'HP'), String(def.hp)]);
    if (def.storage) stats.push([t('uiHud.info.stat.cap', undefined, 'CAP'), `+${def.storage}`]);
    if (def.alloyStorage) stats.push([t('uiHud.stats.label.alloyCap', undefined, 'ALLOY CAP'), `+${def.alloyStorage}`]);
    if (def.healRate) stats.push([t('uiHud.info.stat.repair', undefined, 'REPAIR'), `${def.healRate} HP/s`]);
    if (def.speed) stats.push([t('uiHud.stats.label.speed', undefined, 'SPEED'), `${def.speed}`]);
    if (!def.isSalvager && def.cargoCapacity)
      stats.push([t('uiHud.info.stat.cargo', undefined, 'CARGO'), `${def.cargoCapacity} VTX`]);
    if (def.isSalvager && def.harvestRate)
      stats.push([t('uiHud.stats.label.salvage', undefined, 'SALVAGE'), `${def.harvestRate.toFixed(1)}/s`]);
    if (def.isSalvager && def.cargoCapacity) {
      stats.push([
        t('uiHud.stats.label.cargoCap', undefined, 'CARGO CAP'),
        t('uiHud.info.unit.scrap', { value: def.cargoCapacity }, `${def.cargoCapacity} SCRAP`),
      ]);
    }
    if (def.sight) {
      stats.push([
        t('uiHud.stats.label.sight', undefined, 'SIGHT'),
        t('uiHud.info.unit.tiles', { value: def.sight }, `${def.sight} TILES`),
      ]);
    }
    if (def.weapon) {
      const w = def.weapon;
      const dps = w.cooldown ? Math.round((w.damage / w.cooldown) * 10) / 10 : w.damage;
      stats.push([t('uiHud.info.stat.damage', undefined, 'DAMAGE'), `${w.damage} (${dps}/s)`]);
      stats.push([
        t('uiHud.stats.label.range', undefined, 'RANGE'),
        // World units, as in the inspector. Sight is in tiles, which are two units wide.
        `${w.minRange ? `${w.minRange}–${w.range}` : w.range}u`,
      ]);
      if (w.splash) stats.push([t('uiHud.info.stat.splash', undefined, 'SPLASH'), `${w.splash} T`]);
      if (w.empDuration) stats.push([t('uiHud.info.stat.empStun', undefined, 'EMP STUN'), `${w.empDuration}s`]);
    }
    if (def.radResist != null) {
      stats.push([t('uiHud.stats.label.radShld', undefined, 'RAD SHLD'), `${Math.round(def.radResist * 100)}%`]);
    }

    const bonuses: string[] = [];
    this._appendProductionStats(kind, def, factionId, bonuses, infoRosterView, stats, core, factionDef);

    const prereqNames = prereqList.map((p: string) => {
      const pDef =
        (BUILDINGS as Record<string, HudEntityDef>)[p] ||
        (RESEARCH as Record<string, HudEntityDef>)[p] ||
        (UNITS as Record<string, HudEntityDef>)[p];
      const pName = pDef ? getDefName(pDef, factionId) : p.toUpperCase();
      const met = ownedTypes.has(p) || isResearchDone(p);
      return formatRequirement(pName, met, Boolean((RESEARCH as Record<string, unknown>)[p]));
    });

    if (core && core.coreId !== 0) {
      prereqNames.push(
        core.coreId === null
          ? t('uiHud.ascendance.needCore', undefined, 'Need 1 Core')
          : formatRequirement(t('uiHud.support.coreCost', undefined, '1 Singularity Core'), true, false)
      );
    }
    const pwrChip =
      kind === 'building' && def.power
        ? `<span class="ch info-cost-chip ${def.power >= 0 ? 'pwr-gen' : 'pwr-use'}">${def.power >= 0 ? `+${def.power}` : def.power} ${t('uiHud.resource.pwr', undefined, 'PWR')}</span>`
        : '';
    const alloyChip =
      effAlloy > 0
        ? `<span class="ch info-cost-chip alloy ${lackAlloy ? 'lack' : ''}">${effAlloy} ${t('uiHud.resource.alloy', undefined, 'ALLOY')}</span>`
        : '';
    const popChip =
      kind === 'unit'
        ? `<span class="ch info-cost-chip pop ${popBlocked ? 'lack' : ''}">${formatNumber(popCost)} ${t('uiHud.resource.pop', undefined, 'POP')}</span>`
        : '';
    if (capFailure) {
      const capHave = capFailure.have ?? 0;
      const capNeed = capFailure.need ?? 0;
      bonuses.unshift(
        t(
          'uiHud.info.catalystCapReached',
          { have: capHave, need: capNeed },
          `CATALYST CAP REACHED (${capHave}/${capNeed})`
        )
      );
    } else if (popBlocked) {
      bonuses.unshift(
        infoRosterView.restricted && yardTier >= infoRosterView.maxYardTier
          ? 'POP CAP'
          : t(
              'uiHud.prod.popCapUpgradeYard',
              { yard: getDefShort(BUILDINGS.yard, factionId).toUpperCase() },
              `POP CAP — UPGRADE ${getDefShort(BUILDINGS.yard, factionId).toUpperCase()}`
            )
      );
    }

    const stateLabel = doneItem
      ? t('uiHud.prod.online', undefined, 'ONLINE')
      : !prereqsMet
        ? t('uiHud.prod.locked', undefined, 'LOCKED')
        : isReady
          ? t('uiHud.prod.placing', undefined, 'PLACING')
          : capFailure
            ? t('uiHud.info.maxCap', undefined, 'MAX CAP')
            : kind === 'research'
              ? t('uiHud.info.researchBadge', undefined, 'RESEARCH')
              : t('uiHud.info.tierBadge', { tier: def.tier || 1 }, `TIER ${def.tier || 1}`);
    card.dataset.tone = kind === 'research' ? 'orchid' : !prereqsMet ? 'muted' : 'cyan';

    const reqLabel = t('uiHud.info.reqLabel', undefined, 'REQ:');
    const reqNone = t('uiHud.info.reqNone', undefined, 'NONE');
    const safeInfoDesc = formatHudCampaignDesc(
      sim,
      kind,
      def.id,
      getDefDesc(def, factionDef?.id || team.faction || 'ironbloom'),
      factionId
    );
    card.innerHTML = `
      <div class="info-card-head">
        <h3 class="info-card-title">${getDefName(def, factionDef?.id || team.faction || 'ironbloom')}</h3>
        <span class="ch info-card-tier ${!prereqsMet ? 'is-locked' : kind === 'research' ? 'is-orchid' : ''}">${stateLabel}</span>
      </div>
      <div class="info-card-costs">
        <span class="ch info-cost-chip vtx ${lackVtx ? 'lack' : ''}">$${effCost} ${t('uiHud.resource.vtx', undefined, 'VTX')}</span>
        ${alloyChip}
        ${popChip}
        ${pwrChip}
        <span class="ch info-cost-chip time">${effBuildTime}s</span>
      </div>
      <p class="info-card-desc">${safeInfoDesc}</p>
      ${stats.length ? `<div class="info-card-stats">${stats.map(([k, v]) => `<div class="info-stat"><span>${k}</span><span>${v}</span></div>`).join('')}</div>` : ''}
      ${bonuses.length ? `<div class="info-card-bonus">${bonuses.join(' · ')}</div>` : ''}
      <div class="info-card-req nm ${prereqsMet ? 'met' : 'locked'}">${reqLabel} ${prereqNames.length ? prereqNames.join(' + ') : reqNone}</div>
    `;
    this._buildInfoVtxChip = canToggleInPlace ? card.querySelector<HTMLElement>('.info-cost-chip.vtx') : null;
    this._buildInfoAlloyChip = canToggleInPlace ? card.querySelector<HTMLElement>('.info-cost-chip.alloy') : null;
  }

  private _appendProductionStats(
    kind: string,
    def: HudEntityDef,
    factionId: any,
    bonuses: string[],
    infoRosterView: CampaignHudRosterView,
    stats: [string, string][],
    core: import('../game/sim/commandCore.js').CommandCoreOffer | null,
    factionDef: import('../game/types.js').FactionDef
  ): void {
    if (kind === 'building') {
      if (def.spawnsHarvester) {
        const harv = getDefName(UNITS.harvester, factionId);
        bonuses.push(t('uiHud.info.bonus.freeHarvester', { name: harv }, `Includes 1 free ${harv} on completion.`));
      }
      if (def.id === 'refinery') {
        bonuses.push(
          infoRosterView.restricted && infoRosterView.maxFacilityTier < 3
            ? `Refines Raw Vitrix into Credits (${FACILITY_TIERS.refinery[1].processRate}/s base).`
            : t(
                'uiHud.info.bonus.refinery',
                { rate: FACILITY_TIERS.refinery[1].processRate },
                `Refines Raw Vitrix into Credits (${FACILITY_TIERS.refinery[1].processRate}/s base, upgradable T1–T3).`
              )
        );
      }
      if (def.id === 'extractor') {
        bonuses.push(
          SALVAGE_SMELTER_RATE > 0
            ? t(
                'uiHud.info.bonus.extractorTrickle',
                { rate: SALVAGE_SMELTER_RATE },
                `+${SALVAGE_SMELTER_RATE} Alloy/s continuous trickle to fund high-tier tech.`
              )
            : infoRosterView.restricted && infoRosterView.maxFacilityTier < 3
              ? `Includes 1 free ${getDefName(UNITS.salvager, factionId)} & smelts Raw Scrap into Alloy (${FACILITY_TIERS.extractor[1].processRate.toFixed(1)}/s base).`
              : t(
                  'uiHud.info.bonus.extractorSalvager',
                  {
                    name: getDefName(UNITS.salvager, factionId),
                    rate: FACILITY_TIERS.extractor[1].processRate.toFixed(1),
                  },
                  `Includes 1 free ${getDefName(UNITS.salvager, factionId)} & smelts Raw Scrap into Alloy (${FACILITY_TIERS.extractor[1].processRate.toFixed(1)}/s base, upgradable T1–T3).`
                )
        );
        bonuses.push(
          t(
            'uiHud.info.bonus.extractorValve',
            {
              vtxPerAlloy: SMELTER_VTX_PER_ALLOY,
              rate: SMELTER_ALLOY_PER_SEC,
              pct: Math.round(SMELTER_VTX_RESERVE_FRAC * 100),
            },
            `Spare-capacity valve: smelts overflow VTX into Alloy (${SMELTER_VTX_PER_ALLOY} VTX : 1 Alloy, up to ${SMELTER_ALLOY_PER_SEC}/s) when Raw Scrap is empty and VTX storage is ${Math.round(SMELTER_VTX_RESERVE_FRAC * 100)}% full or more.`
          )
        );
      }
      if (def.id === 'repairbay') {
        const droneMax = def.droneMax || 6;
        bonuses.push(
          t(
            'uiHud.info.bonus.repairbay',
            { count: droneMax, rate: def.healRate },
            'Maintains {count} repair drones ({rate} HP/s each). Repairs cost Alloy. Lost drones regenerate.'
          )
        );
      }
      if (def.id === 'wonder') bonuses.push(wonderRepairDetails(factionId));
      if (def.id === 'hive') {
        bonuses.push(
          t(
            'uiHud.info.bonus.hive',
            undefined,
            'Maintains 80-drone reserve; launches returning 18-drone sorties (range 16.5).'
          )
        );
      }
      if (def.id === 'artillery') {
        const minR = def.weapon?.minRange ?? 6;
        const pct = Math.round(((def.weapon?.bonusVsSiege ?? 1.5) - 1) * 100);
        bonuses.push(
          t(
            'uiHud.info.bonus.artillery',
            { minRange: minR, pct },
            `Ground-only counter-battery artillery (${minR}T min blind spot · +${pct}% vs Siege).`
          )
        );
      }
      if (def.id === 'emptower') {
        const key = formatKeyCodeLabel(this._keybinds.powerEmp);
        const name = getDefName(POWERS.emp_shockwave, factionId);
        bonuses.push(
          t('uiHud.info.bonus.emptower', { key, name }, `Intercepts enemy drone swarms & unlocks [${key}] ${name}.`)
        );
      }
      if (def.id === 'radar') {
        const key = formatKeyCodeLabel(this._keybinds.powerRecon);
        const name = getDefName(POWERS.recon_sweep, factionId);
        bonuses.push(
          t('uiHud.info.bonus.radar', { key, name }, `Reveals tactical Minimap & unlocks [${key}] ${name}.`)
        );
      }
      if (def.id === 'superweapon') {
        const key = formatKeyCodeLabel(this._keybinds.powerCatalyst);
        const name = getDefName(POWERS.catalyst_strike, factionId);
        bonuses.push(
          t('uiHud.info.bonus.superweapon', { key, name }, `Unlocks [${key}] ${name} (requires online grid power).`)
        );
      }
    } else if (kind === 'unit') {
      const w = def.weapon;
      if ((w?.bonusVsAir ?? 0) > 1) {
        const pct = Math.round((w.bonusVsAir - 1) * 100);
        bonuses.push(t('uiHud.info.bonus.vsAirSwarms', { pct }, `+${pct}% vs Air & Swarms`));
      }
      if ((w?.bonusVsVehicle ?? 0) > 1) {
        const pct = Math.round((w.bonusVsVehicle - 1) * 100);
        bonuses.push(t('uiHud.stats.trait.vsArmor', { pct }, `+${pct}% vs Armor`));
      }
      if ((w?.bonusVsSiege ?? 0) > 1) {
        const pct = Math.round((w.bonusVsSiege - 1) * 100);
        bonuses.push(t('uiHud.info.bonus.vsSiege', { pct }, `+${pct}% vs Siege`));
      }
      if ((w?.bonusVsBuilding ?? 0) > 1) {
        const pct = Math.round((w.bonusVsBuilding - 1) * 100);
        bonuses.push(t('uiHud.info.bonus.vsStructures', { pct }, `+${pct}% vs Structures`));
      }
      if ((w?.bonusVsDroid ?? 0) > 1) {
        const pct = Math.round((w.bonusVsDroid - 1) * 100);
        const droidsLbl = getUiTabLabel('droids', factionId);
        bonuses.push(t('uiHud.info.bonus.vsDroidsTab', { pct, label: droidsLbl }, `+${pct}% vs ${droidsLbl}`));
      }
      if (w?.interceptsSwarms) {
        bonuses.push(t('uiHud.info.bonus.interceptsSwarms', undefined, 'Active Drone-Swarm & Missile Interception'));
      }
      if (def.id === 'logistics') {
        const drone = t(
          `lore.${factionId}.unit.logistics.drone`,
          undefined,
          t('uiHud.inspector.drones', undefined, 'DRONES')
        );
        stats.push([drone, `${LOGISTICS.droneCount} × ${LOGISTICS.droneHp} HP`]);
        stats.push([
          t('uiHud.info.stat.repair', undefined, 'REPAIR'),
          `${LOGISTICS.droneCount} × ${LOGISTICS.healRate} HP/s`,
        ]);
        stats.push([
          t('uiHud.stats.label.range', undefined, 'RANGE'),
          t('uiHud.info.unit.tiles', { value: LOGISTICS.radius / TILE_SIZE }, '{value} TILES'),
        ]);
      }
      if (core) {
        stats.push([
          t('uiHud.stats.label.range', undefined, 'RANGE'),
          t('uiHud.info.unit.tiles', { value: def.commandAuraRadius / TILE_SIZE }, '{value} TILES'),
        ]);
        if (core.coreId === 0) bonuses.push(t('uiHud.support.sealed', undefined, 'Sealed reactor'));
        if (core.coreId && core.banked <= 3) {
          bonuses.push(
            t(
              'uiHud.support.coreTier',
              { from: core.banked, to: core.banked - 1 },
              'Vault T{from} → T{to} on deployment'
            )
          );
        }
        if (core.coreId && core.ascendance)
          bonuses.push(t('uiHud.support.coreVictory', undefined, 'Deployment ends Ascendance'));
      }
      if (def.maglev && w) {
        bonuses.push(t('uiHud.info.bonus.maglev', undefined, 'Maglev Hover Chassis + Hypersonic Railgun'));
      }
      if (def.isEngineer) {
        bonuses.push(t('uiHud.info.bonus.engineer', undefined, 'Captures Salvage Relays & enemy structures instantly'));
        bonuses.push(sapperRepairDetails());
      }
      if (factionDef && !core && def.id !== 'logistics') {
        const facName = getLocalizedFactionName(factionDef.id);
        const facTagline = getLocalizedFactionDesc(factionDef.id, factionDef.tagline);
        bonuses.push(`${facName}: ${facTagline}`);
      }
    } else if (kind === 'research') {
      if (def.uiCategory === 'edicts') {
        bonuses.push(
          t(
            'uiHud.info.bonus.edictResearch',
            undefined,
            'Unlocks repeatable Commander Edict in the Edicts bar (45s active · 90s cooldown).'
          )
        );
      } else {
        bonuses.push(
          t(
            'uiHud.info.bonus.permResearch',
            undefined,
            'Permanent faction-wide upgrade applied to existing & new forces.'
          )
        );
      }
    }
  }

  private _renderDockOrPowerInfo(
    kind: string,
    sim: HudSimLike | null | undefined,
    def: HudEntityDef,
    hotkey: string,
    card: HTMLElement
  ): void {
    if (kind === 'dock') {
      const playerTeam = sim?.localTeam ?? sim?.playerTeam ?? 0;
      const factionId = sim?.teams?.[playerTeam]?.faction || this._activeFaction || 'ironbloom';
      const dockRoster = getCampaignHudRosterView(sim as unknown as CampaignRosterSimLike, playerTeam, factionId);
      let title = def.name;
      let desc = def.desc || '';
      if (def.id === 'dock_home') {
        const yardName = getDefName(BUILDINGS.yard, factionId);
        const mcvShort = getDefShort(UNITS.mcv, factionId);
        title = t('uiHud.dock.jumpToYardTitle', { yard: yardName }, `Jump to ${yardName}`);
        desc =
          dockRoster.restricted && !dockRoster.canPackYard && !dockRoster.itemsByTab.vehicles.includes('mcv')
            ? `Centers the tactical camera on your primary ${yardName}.`
            : t(
                'uiHud.dock.jumpToYardDesc',
                { yard: yardName, mcv: mcvShort },
                `Centers the tactical camera on your primary ${yardName} (or ${mcvShort}).`
              );
      } else if (def.id === 'dock_harv' || def.id === 'dock_salv') {
        const harvName = getDefName(def.id === 'dock_harv' ? UNITS.harvester : UNITS.salvager, factionId);
        title = t('uiHud.dock.cycleHarvTitle', { harv: harvName }, `Cycle ${harvName}s`);
        desc = t(
          'uiHud.dock.cycleHarvDesc',
          { harv: harvName },
          `Selects and jumps sequentially through your active ${harvName} collectors.`
        );
      } else if (def.id === 'dock_army') {
        const droidsTab = getUiTabLabel('droids', factionId).toLowerCase();
        const vehTab = getUiTabLabel('vehicles', factionId).toLowerCase();
        desc =
          dockRoster.restricted && dockRoster.hasHiddenFuturePlans
            ? 'Selects all combat units under your command.'
            : t(
                'uiHud.dock.armyDynamicDesc',
                { droids: droidsTab, vehicles: vehTab },
                `Selects all combat-capable ${droidsTab}, ${vehTab}, and air units under your command.`
              );
      }
      const liveKey = this._getHotkeyForDefId(def.id) || hotkey;
      const dockKey = `dock:${def.id}:${factionId}:${dockRoster.key}:${title}:${liveKey || def.tierText || ''}`;
      if (this._lastBuildInfoKey === dockKey) return;
      this._lastBuildInfoKey = dockKey;
      this._buildInfoVtxChip = null;
      this._buildInfoAlloyChip = null;
      const tierBadge = liveKey
        ? t('uiHud.info.hotkeyBadge', { key: liveKey }, `HOTKEY [${liveKey}]`)
        : def.tierText || t('uiHud.info.tacticalFallback', undefined, 'TACTICAL');
      card.innerHTML = `
        <div class="info-card-head">
          <h3 class="info-card-title">${title}</h3>
          <span class="info-card-tier">${tierBadge}</span>
        </div>
        <p class="info-card-desc">${desc}</p>
      `;
      return;
    }
    if (kind === 'power') {
      const playerTeam = sim?.localTeam ?? sim?.playerTeam ?? 0;
      const team = sim?.teams?.[playerTeam] || {};
      const factionId = team.faction || this._activeFaction || 'ironbloom';
      const powerRoster = getCampaignHudRosterView(sim as unknown as CampaignRosterSimLike, playerTeam, factionId);
      if (powerRoster.restricted && !powerRoster.visiblePowers.includes(def.id as CampaignPowerId)) {
        return;
      }
      const { ownedTypes, onlineTypes } = this._collectCompletedBuildingSets(sim, playerTeam);
      const prereqs: string[] = def.prereq || [];
      const prereqsMet = prereqs.every((p) => ownedTypes.has(p));
      const onlineMet = prereqs.every((p) => onlineTypes.has(p));
      const cd =
        typeof sim?.getPowerCooldown === 'function' ? Math.max(0, sim.getPowerCooldown(playerTeam, def.id)) : 0;
      const fullCd =
        typeof sim?.getPowerFullCooldown === 'function'
          ? sim.getPowerFullCooldown(playerTeam, def.id)
          : Number(def.cooldown || 45);
      const cdBucket = cd > 0.05 ? Math.ceil(cd) : 0;
      const pwrKey = `power:${def.id}:${factionId}:${hotkey}:${prereqsMet ? 1 : 0}:${onlineMet ? 1 : 0}:${team.lowPower ? 1 : 0}:${cdBucket}:${fullCd}:${ownedTypes.size}`;
      if (this._lastBuildInfoKey === pwrKey) return;
      this._lastBuildInfoKey = pwrKey;
      this._buildInfoVtxChip = null;
      this._buildInfoAlloyChip = null;
      const stats: Array<[string, string]> = [];
      stats.push([t('uiHud.info.stat.cooldown', undefined, 'COOLDOWN'), `${Math.round(fullCd)}s`]);
      if (def.radiusTiles) {
        stats.push([
          t('uiHud.info.stat.radius', undefined, 'RADIUS'),
          t('uiHud.info.unit.tiles', { value: def.radiusTiles }, `${def.radiusTiles} TILES`),
        ]);
      }
      if (def.damage) stats.push([t('uiHud.info.stat.damage', undefined, 'DAMAGE'), `${def.damage}`]);
      if (def.duration) stats.push([t('uiHud.info.stat.duration', undefined, 'DURATION'), `${def.duration}s`]);
      if (def.empDuration) stats.push([t('uiHud.info.stat.empStun', undefined, 'EMP STUN'), `${def.empDuration}s`]);
      const prereqNames = prereqs.map((p: string) => {
        const pDef = (BUILDINGS as Record<string, HudEntityDef>)[p];
        const pName = pDef ? getDefName(pDef, factionId) : p.toUpperCase();
        return formatRequirement(pName, ownedTypes.has(p), false);
      });
      const statusText = !prereqsMet
        ? t('uiHud.prod.locked', undefined, 'LOCKED')
        : !onlineMet
          ? t('uiHud.power.offline', undefined, 'OFFLINE')
          : def.id === 'catalyst_strike' && team.lowPower
            ? t('uiHud.power.lowPower', undefined, 'LOW POWER')
            : cd > 0.05
              ? t('uiHud.power.cdShort', { sec: Math.ceil(cd) }, `CD ${Math.ceil(cd)}s`)
              : t('uiHud.power.ready', undefined, 'READY');
      const keyPrefix = hotkey ? t('uiHud.info.keyPrefix', { key: hotkey }, `KEY [${hotkey}] · `) : '';
      const reqLabel = t('uiHud.info.reqLabel', undefined, 'REQ:');
      const reqNone = t('uiHud.info.reqNone', undefined, 'NONE');
      card.innerHTML = `
        <div class="info-card-head">
          <h3 class="info-card-title">${getDefName(def, factionId)}</h3>
          <span class="info-card-tier">${keyPrefix}${statusText}</span>
        </div>
        <p class="info-card-desc">${getDefDesc(def, factionId)}</p>
        ${stats.length ? `<div class="info-card-stats">${stats.map(([k, v]) => `<div class="info-stat"><span>${k}</span><span>${v}</span></div>`).join('')}</div>` : ''}
        <div class="info-card-req ${prereqsMet ? '' : 'locked'}">${reqLabel} ${prereqNames.length ? prereqNames.join(' + ') : reqNone}</div>
      `;
      return;
    }
  }

  _collectCompletedBuildingSets(
    sim: HudSimLike | null | undefined,
    playerTeam: number
  ): { ownedTypes: Set<string>; onlineTypes: Set<string> } {
    const ownedTypes = new Set<string>();
    const onlineTypes = new Set<string>();
    for (const b of sim?.buildings || []) {
      if (b && !b.dead && b.hp > 0 && b.team === playerTeam && (b.buildProgress ?? 1) >= 1) {
        ownedTypes.add(b.type);
        if (!b.poweredOff && (b.empTimer || 0) <= 1.5) onlineTypes.add(b.type);
      }
    }
    return { ownedTypes, onlineTypes };
  }

  _updateCommanderPowers(sim: HudSimLike, team: Record<string, any>, uiState: Record<string, any>): void {
    const playerTeam = sim.localTeam ?? sim.playerTeam ?? 0;
    const { ownedTypes, onlineTypes } = this._collectCompletedBuildingSets(sim, playerTeam);
    const factionId = team.faction || this._activeFaction || 'ironbloom';
    const rosterView = getCampaignHudRosterView(sim as unknown as CampaignRosterSimLike, playerTeam, factionId);
    if (this.powersBarEl) {
      this._setHidden(
        'powersBarRosterHide',
        this.powersBarEl,
        rosterView.restricted && rosterView.visiblePowers.length === 0
      );
    }

    const getCooldown = (powerId: string): number => {
      if (typeof sim.getPowerCooldown === 'function') return Math.max(0, sim.getPowerCooldown(playerTeam, powerId));
      if (team.powerCooldowns && team.powerCooldowns[powerId] != null) return Math.max(0, team.powerCooldowns[powerId]);
      if (team.powers && team.powers[powerId]?.cooldown != null) return Math.max(0, team.powers[powerId].cooldown);
      return 0;
    };

    const syncPowerBtn = (
      btn: HTMLButtonElement | null,
      statusEl: HTMLElement | null,
      powerId: string,
      modeKey: string,
      lockedLabel: string
    ): void => {
      if (!btn || !statusEl) return;
      const hiddenByRoster = rosterView.restricted && !rosterView.visiblePowers.includes(powerId as CampaignPowerId);
      this._setHidden(`pwrHide:${powerId}`, btn, hiddenByRoster);
      if (hiddenByRoster) {
        btn.setAttribute('aria-hidden', 'true');
        btn.tabIndex = -1;
        return;
      }
      if (btn.getAttribute('aria-hidden') === 'true') {
        btn.removeAttribute('aria-hidden');
        btn.tabIndex = 0;
      }
      const def = (POWERS as Record<string, PowerDef>)[powerId];
      const prereqs = def?.prereq || [];
      const owned = prereqs.every((p) => ownedTypes.has(p));
      const online = prereqs.every((p) => onlineTypes.has(p));
      const lowPowerBlocked = powerId === 'catalyst_strike' && Boolean(team.lowPower);
      const unlocked = owned && online && !lowPowerBlocked;
      const cd = getCooldown(powerId);
      const isActive = uiState.mode === modeKey;
      const fullCd =
        typeof sim.getPowerFullCooldown === 'function'
          ? sim.getPowerFullCooldown(playerTeam, powerId)
          : Number(def?.cooldown || 45);
      const { state, fillPct } = getPowerButtonState(unlocked, cd, fullCd, isActive);

      if (this._domCache[`pwrState:${powerId}`] !== state) {
        this._domCache[`pwrState:${powerId}`] = state;
        btn.disabled = state === 'cooldown';
        btn.setAttribute('aria-disabled', String(state === 'locked' || state === 'cooldown'));
        btn.classList.toggle('locked', state === 'locked');
        btn.classList.toggle('lk', state === 'locked');
        btn.classList.toggle('cooldown', state === 'cooldown');
        btn.classList.toggle('ready', state === 'ready');
        btn.classList.toggle('active', state === 'active');
        btn.classList.toggle('on', state === 'active');
        btn.setAttribute('aria-pressed', String(state === 'active'));
      }

      let fillEl = this._powerFillEls.get(powerId);
      if (fillEl === undefined) {
        fillEl = btn.querySelector<HTMLElement>('.power-cd-fill');
        this._powerFillEls.set(powerId, fillEl);
      }
      if (fillEl) {
        this._setStyleWidth(`pwrFill:${powerId}`, fillEl, `${fillPct.toFixed(1)}%`);
      }

      const statusText = !owned
        ? t('uiHud.power.lockedReq', { req: lockedLabel }, `LOCKED · ${lockedLabel}`)
        : lowPowerBlocked
          ? t('uiHud.power.lockedLowPwr', undefined, 'LOCKED · LOW PWR')
          : !online
            ? t('uiHud.power.lockedOffline', undefined, 'LOCKED · OFFLINE')
            : isActive
              ? t('uiHud.power.targeting', undefined, 'TARGETING')
              : cd > 0.05
                ? t('uiHud.power.cooldownSec', { sec: Math.ceil(cd) }, `COOLDOWN · ${Math.ceil(cd)}s`)
                : t('uiHud.power.ready', undefined, 'READY');
      this._setText(`pwrText:${powerId}`, statusEl, statusText);
    };

    const reqTag = (shortName: string): string => t('uiHud.power.reqShort', { name: shortName }, `${shortName} REQ`);
    syncPowerBtn(
      this.btnPowerEmp,
      this.powerEmpStatus,
      'emp_shockwave',
      'emp_shockwave',
      reqTag(getDefShort(BUILDINGS.emptower, factionId).toUpperCase())
    );
    syncPowerBtn(
      this.btnPowerRecon,
      this.powerReconStatus,
      'recon_sweep',
      'recon',
      reqTag(getDefShort(BUILDINGS.radar, factionId).toUpperCase())
    );
    syncPowerBtn(
      this.btnPowerCatalyst,
      this.powerCatalystStatus,
      'catalyst_strike',
      'catalyst',
      reqTag(getDefShort(BUILDINGS.superweapon, factionId).toUpperCase())
    );
  }

  _updateTacticalStrip(
    sim: HudSimLike,
    uiState: Record<string, any>,
    musicState: HudMusicPlaybackState | null = null
  ): void {
    const elapsedSec = Math.max(0, Math.floor(sim.time || 0));
    const mm = String(Math.floor(elapsedSec / 60)).padStart(2, '0');
    const ss = String(elapsedSec % 60).padStart(2, '0');
    this._setText('clock', this.clockEl, `${mm}:${ss}`);

    const sat = sim.orbitalSat;
    if (this.orbitalPillEl && this.orbitalTextEl && sat) {
      const hasRockets = (sat.launchingRockets?.length || 0) > 0;
      const hasBurnup = (sat.burnupSats?.length || 0) > 0;
      const passesLeft = sat.passesRemaining || 0;
      const maxPasses = sat.maxPasses || LAUNCHPAD_CONFIG.maxPasses;
      const satAct = Boolean(sat.active || hasRockets);
      if (this._domCache.satActive !== satAct) {
        this._domCache.satActive = satAct;
        this.orbitalPillEl.classList.toggle('active', satAct);
      }
      let satTxt = t('uiHud.orbital.noSat', undefined, 'NO SAT · LAUNCHPAD');
      if (hasRockets && !sat.active) {
        const activeRocket = sat.launchingRockets?.[0];
        const phaseKey = String(activeRocket?.phase || 'liftoff');
        const phaseTxt = STARSHIP_PHASE_LABELS[phaseKey] || STARSHIP_PHASE_LABELS.liftoff;
        satTxt = t('uiHud.orbital.starshipPhase', { phase: phaseTxt }, `STARSHIP · ${phaseTxt}`);
      } else if (sat.active) {
        const curPass = Math.max(1, maxPasses - passesLeft + 1);
        const passDenom = passesLeft <= 1 ? LAUNCHPAD_CONFIG.finalPassBurnupProgress : 1.0;
        const pct = Math.min(100, Math.round(((sat.progress || 0) / Math.max(0.05, passDenom)) * 100));
        satTxt = t(
          'uiHud.orbital.starshieldPass',
          { pass: curPass, max: maxPasses, pct },
          `STARSHIELD ${curPass}/${maxPasses} · ${pct}%`
        );
      } else if (hasBurnup) {
        satTxt = t('uiHud.orbital.deorbiting', undefined, 'SAT DEORBITING');
      } else if (passesLeft > 0) {
        satTxt = t(
          'uiHud.orbital.orbitGap',
          { sec: Math.max(1, Math.ceil(sat.gapTimer || 0)) },
          `SAT ORBIT ${Math.max(1, Math.ceil(sat.gapTimer || 0))}s`
        );
      }
      this._setText('satText', this.orbitalTextEl, satTxt);
    }
    if (this.envPillEl && this.envTextEl) {
      const dn = sim.dayNight;
      const w = sim.weather;
      const todVal = dn && dn.enabled !== false ? (dn.timeOfDay ?? 0.28) : 0.28;
      const elev = Math.cos((todVal - 0.35) * Math.PI * 2);
      const todKey =
        dn && dn.enabled === false
          ? 'dayLock'
          : elev < -0.18
            ? 'night'
            : elev < 0.25
              ? todVal < 0.35
                ? 'dawn'
                : 'dusk'
              : 'day';
      const todFallback: Record<string, string> = {
        dayLock: 'DAY(LOCK)',
        night: 'NIGHT',
        dawn: 'DAWN',
        dusk: 'DUSK',
        day: 'DAY',
      };
      const todLabel = t(`uiHud.env.tod.${todKey}`, undefined, todFallback[todKey]);
      const rawWeather = w && w.enabled === false ? 'off' : String(w?.type || 'clear').toLowerCase();
      const wType = rawWeather.toUpperCase();
      const weatherLabel = t(`uiHud.env.weather.${rawWeather}`, undefined, wType);
      const icon =
        wType === 'SNOW' || wType === 'BLIZZARD'
          ? '❄'
          : wType === 'RAIN' || wType === 'DOWNPOUR'
            ? '⛈'
            : wType === 'WINDSTORM'
              ? '〰'
              : todKey === 'night'
                ? '☾'
                : '☀';
      this._setText('envIcon', this.envIconEl, icon);
      this._setText('envText', this.envTextEl, `${todLabel} · ${weatherLabel}`);
      const isNight = todKey === 'night';
      const isSnow = wType === 'SNOW' || wType === 'BLIZZARD';
      const isStorm = wType === 'RAIN' || wType === 'DOWNPOUR' || wType === 'WINDSTORM';
      if (this._domCache.envCls !== `${isNight}|${isSnow}|${isStorm}`) {
        this._domCache.envCls = `${isNight}|${isSnow}|${isStorm}`;
        this.envPillEl.classList.toggle('is-night', isNight);
        this.envPillEl.classList.toggle('is-snow', isSnow);
        this.envPillEl.classList.toggle('is-storm', isStorm);
      }
    }

    const playerTeam = sim.localTeam ?? sim.playerTeam ?? 0;
    let harvCount = 0;
    let salvCount = 0;
    let armyCount = 0;
    const gameMode = (sim as { gameMode?: string }).gameMode;
    const isCampaignActive = Boolean(
      (sim as { campaignRuntime?: unknown }).campaignRuntime &&
      (sim.map as { isCampaignMap?: boolean } | null)?.isCampaignMap
    );
    const isCampaignDetachment = isCampaignDetachmentSelectionMode(sim);
    const chapterRoster = isCampaignActive
      ? getCampaignChapterRosterForTeam(sim as unknown as CampaignRosterSimLike, playerTeam)
      : null;
    const campaignNoSat = isCampaignActive && (!chapterRoster || !chapterRoster.allowedBuildings.has('launchpad'));
    const appEl = typeof document !== 'undefined' ? document.getElementById('app') : null;
    if (appEl) {
      if (isCampaignActive) {
        if (appEl.dataset.campaignActive !== 'true') appEl.dataset.campaignActive = 'true';
      } else if (appEl.dataset.campaignActive) {
        delete appEl.dataset.campaignActive;
      }
      if (isCampaignDetachment) {
        if (appEl.dataset.campaignDetachment !== 'true') appEl.dataset.campaignDetachment = 'true';
      } else if (appEl.dataset.campaignDetachment) {
        delete appEl.dataset.campaignDetachment;
      }
      if (campaignNoSat) {
        if (appEl.dataset.campaignNoSat !== 'true') appEl.dataset.campaignNoSat = 'true';
      } else if (appEl.dataset.campaignNoSat) {
        delete appEl.dataset.campaignNoSat;
      }
    }
    for (const u of sim.units || []) {
      if (!u || u.dead || u.hp <= 0 || u.team !== playerTeam) continue;
      if (isCampaignDetachment) {
        armyCount++;
      } else if (isHarvesterDockUnit(u)) harvCount++;
      else if (isSalvagerDockUnit(u)) salvCount++;
      // Same rule as the F2 select: salvage crawlers, tow rigs, engineers and MCVs are not army.
      else if (isArmyUnit(u, gameMode)) armyCount++;
    }
    this._setText('harvCount', this.harvCountEl, String(harvCount));
    this._setText('salvCount', this.salvCountEl, String(salvCount));
    this._setText('armyCount', this.armyCountEl, String(armyCount));

    const alerts = sim.alerts || [];
    const newestLegacy = alerts.length > 0 ? alerts[alerts.length - 1] : null;
    // The ticker shows this viewer's own alerts: another team's relic pickup or capture never reaches it.
    const alertView = {
      localTeam: playerTeam,
      // Same fog-off flag the minimap and the alert jump read.
      ignoreFog: Boolean(uiState.ignoreFog || playerTeam < 0),
      isAllyTeam: (a: number, b: number) =>
        Boolean((sim as { isAllyTeam?: (x: number, y: number) => boolean }).isAllyTeam?.(a, b)),
    };
    let latestLegacy: (typeof alerts)[number] | null = null;
    for (let i = alerts.length - 1; i >= 0; i--) {
      if (isAlertForViewer(alerts[i], alertView)) {
        latestLegacy = alerts[i];
        break;
      }
    }
    const activePings = sim.alertPings || [];
    const latestPing = activePings.length > 0 ? activePings[activePings.length - 1] : null;
    const isFreshLegacy = latestLegacy && (sim.time ?? 0) - (latestLegacy.time ?? 0) < 10.0;
    // A fight that goes on after its ping keeps its chip: each new hit alert refreshes the chip there.
    const simNow = sim.time ?? 0;
    if (simNow < this._lastAlertTouchTime) this._lastAlertTouchTime = -1;
    for (let i = alerts.length - 1; i >= 0; i--) {
      const a = alerts[i];
      if (!a || (a.time ?? 0) <= this._lastAlertTouchTime) break;
      if (!isAlertForViewer(a, alertView)) continue;
      if (a.type === 'attack' && Number.isFinite(a.x) && Number.isFinite(a.z)) {
        this.hudV2?.touchAlert?.('combat', a.x, a.z);
      }
    }
    if (newestLegacy) this._lastAlertTouchTime = Math.max(this._lastAlertTouchTime, newestLegacy.time ?? 0);
    if (this.alertTextEl && this.alertBtn) {
      const { hasAlert, urgent, text: alertTxt } = getAlertButtonState(latestPing, isFreshLegacy ? latestLegacy : null);
      const activity = this.hudV2?.getAlertStackActivity?.() ?? { live: 0, msSinceLastNotice: Infinity };
      const showTicker = shouldShowAlertTicker({ hasAlert, urgent }, activity.live, activity.msSinceLastNotice);
      this._setHidden('alertTicker', this.alertBtn, !showTicker);
      if (hasAlert) {
        this._setText('alertText', this.alertTextEl, alertTxt);
      }
      if (this.alertJumpEl) this.alertJumpEl.hidden = !urgent && !latestPing;
      if (this.alertKeyEl) this.alertKeyEl.hidden = !urgent && !latestPing;
      if (this._domCache.alertUrgent !== urgent) {
        this._domCache.alertUrgent = urgent;
        this.alertBtn.classList.toggle('urgent', urgent);
      }
    }
    this._updatePlaybackControls(uiState, sim, musicState);
    this._updateWaveTracker(sim, uiState);
    this._updateDoomsdayStack(sim, uiState);
    this._updateNomadicCaravanHud(sim, uiState);
    this._updateMonolithSiegeHud(sim, uiState);
    this._updateGauntletHud(sim, uiState);
  }

  private _updatePlaybackControls(
    uiState: Record<string, any>,
    sim: HudSimLike,
    musicState: HudMusicPlaybackState | null
  ): void {
    if (this.btnSpeed) {
      const spd = uiState.simSpeed || sim.speed || 1;
      if (this._domCache.simSpd !== spd) {
        this._domCache.simSpd = spd;
        this.btnSpeed.textContent = `${spd}×`;
        this.btnSpeed.classList.toggle('active', spd > 1);
        this.btnSpeed.setAttribute('aria-pressed', String(spd > 1));
      }
    }
    if (this.btnPause) {
      const paused = Boolean(uiState.paused || sim.paused);
      if (this._domCache.pausedBtn !== paused) {
        this._domCache.pausedBtn = paused;
        this.btnPause.classList.toggle('is-paused', paused);
        this.btnPause.setAttribute('aria-pressed', String(paused));
        this.btnPause.setAttribute(
          'aria-label',
          paused
            ? t('uiHud.strip.resumeSimAria', undefined, 'Resume Simulation')
            : t('uiHud.strip.pauseSimAria', undefined, 'Pause Simulation')
        );
      }
    }
    if (this.pauseBanner) {
      const paused = Boolean(uiState.paused || sim.paused);
      let modalOpen = Boolean(uiState.modalOpen);
      if (!modalOpen && typeof document !== 'undefined') {
        if (!this._cachedDialogs || this._cachedDialogs.length === 0) {
          this._cachedDialogs = Array.from(document.querySelectorAll('dialog'));
        }
        for (let i = 0; i < this._cachedDialogs.length; i++) {
          if (this._cachedDialogs[i].open) {
            modalOpen = true;
            break;
          }
        }
      }
      this._setHidden('pauseBanner', this.pauseBanner, !paused || modalOpen);
    }
    if (this.btnMute) {
      const muted = Boolean(uiState.muted);
      if (this._domCache.sfxMuted !== muted) {
        this._domCache.sfxMuted = muted;
        this.btnMute.classList.toggle('is-muted', muted);
        this.btnMute.setAttribute('aria-pressed', String(muted));
        this.btnMute.setAttribute(
          'aria-label',
          muted
            ? t('uiHud.strip.unmuteSfxAria', undefined, 'Unmute SFX Audio')
            : t('uiHud.strip.muteSfxAria', undefined, 'Mute SFX Audio')
        );
      }
    }
    if (this.btnMusic) {
      const musicMuted = Boolean(uiState.musicMuted ?? musicState?.muted);
      if (this._domCache.musicMuted !== musicMuted) {
        this._domCache.musicMuted = musicMuted;
        this.btnMusic.classList.toggle('is-muted', musicMuted);
        this.btnMusic.setAttribute('aria-pressed', String(musicMuted));
        this.btnMusic.setAttribute(
          'aria-label',
          musicMuted
            ? t('uiHud.strip.unmuteMusicAria', undefined, 'Unmute Soundtrack Music')
            : t('uiHud.strip.muteMusicAria', undefined, 'Mute Soundtrack Music')
        );
      }
    }
    if (musicState && this.musicModeBadge && this.musicTrackTitle) {
      const userMuted = Boolean(uiState.musicMuted ?? musicState.muted);
      const pauseMuted = Boolean(musicState.pauseMuted && musicState.mode !== 'menu' && !userMuted);
      const effectivelyMuted = Boolean(userMuted || musicState.effectivelyMuted || pauseMuted);
      const manualMode = Boolean(musicState.manualMode);
      const modeLabel = userMuted
        ? t('uiHud.music.mode.muted', undefined, 'MUTED')
        : pauseMuted
          ? t('uiHud.music.mode.paused', undefined, 'PAUSED')
          : manualMode
            ? t('uiHud.music.mode.free', undefined, 'FREE')
            : musicState.mode === 'cataclysm'
              ? t('uiHud.music.mode.cataclysm', undefined, 'CATACLYSM')
              : musicState.mode === 'battle'
                ? t('uiHud.music.mode.battle', undefined, 'BATTLE')
                : musicState.mode === 'menu'
                  ? t('uiHud.music.mode.menu', undefined, 'MENU')
                  : t('uiHud.music.mode.calm', undefined, 'CALM');
      this._setText('musicBadgeText', this.musicModeBadge, modeLabel);
      const badgeTone = effectivelyMuted ? 'muted' : manualMode ? 'manual' : musicState.mode || 'ambient';
      this._setClass('musicBadgeCls', this.musicModeBadge, `music-mode-badge ${badgeTone}`);
      const locTitle = musicState.trackId
        ? getLocalizedTrackTitle(musicState.trackId, musicState.title || t('uiHud.power.offline', undefined, 'OFFLINE'))
        : musicState.title || t('uiHud.power.offline', undefined, 'OFFLINE');
      const locTag = musicState.trackId
        ? getLocalizedTrackTag(musicState.trackId, musicState.tag || 'Malfuture OST')
        : musicState.tag || t('uiHud.music.defaultOst', undefined, 'Malfuture OST');
      this._setText('musicTitle', this.musicTrackTitle, locTitle.toUpperCase());
      const titleTip = musicState.bpm
        ? `${locTitle} (${musicState.bpm} BPM — ${locTag})`
        : locTitle || t('uiHud.music.soundtrackFallback', undefined, 'Soundtrack');
      if (this._domCache.musicTip !== titleTip) {
        this._domCache.musicTip = titleTip;
        this.musicTrackTitle.dataset.tipDetail = titleTip;
      }

      if (this._domCache.musicManualMode !== manualMode) {
        this._domCache.musicManualMode = manualMode;
        if (this.musicJukeboxModeBtn) {
          const isAuto = !manualMode;
          this.musicJukeboxModeBtn.classList.toggle('on', isAuto);
          this.musicJukeboxModeBtn.classList.toggle('is-manual', manualMode);
          this.musicJukeboxModeBtn.setAttribute('aria-checked', String(isAuto));
          this.musicJukeboxModeBtn.setAttribute('aria-pressed', String(manualMode));
        }
      }
      this._setText('jukeboxNowTitle', this.musicJukeboxNowTitle, locTitle);
      const curTrack = this._musicCatalog.find((tr) => tr.id === musicState.trackId);
      const nowMood = curTrack?.beatless
        ? t('uiHud.music.mood.chill', undefined, 'CHILL')
        : getLocalizedTrackMood(
            musicState.mode || 'ambient',
            (musicState.mode || 'AMBIENT').toUpperCase()
          ).toUpperCase();
      this._setText(
        'jukeboxNowTag',
        this.musicJukeboxNowTag,
        `${nowMood} · ${musicState.bpm || 0}${musicState.tag ? ` · ${locTag.toUpperCase()}` : ''}`
      );
      if (this.musicJukeboxEq) {
        this.musicJukeboxEq.classList.toggle('is-paused', effectivelyMuted);
      }
      if (this.btnJukeboxPlay && this._domCache.jukeboxPlaying !== !effectivelyMuted) {
        this._domCache.jukeboxPlaying = !effectivelyMuted;
        this.btnJukeboxPlay.classList.toggle('on', !effectivelyMuted);
        this.btnJukeboxPlay.innerHTML = effectivelyMuted
          ? '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5 3.5l7 4.5-7 4.5z"/></svg>'
          : '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5.5 3.5v9M10.5 3.5v9"/></svg>';
      }
      if (this.musicJukeboxVol) {
        const setVolEl = document.getElementById('set-music-vol') as HTMLInputElement | null;
        const rawVol =
          typeof (uiState as Record<string, unknown>).musicVol === 'number'
            ? Math.round(((uiState as Record<string, unknown>).musicVol as number) * 100)
            : setVolEl
              ? Math.round(Number(setVolEl.value || 50))
              : null;
        if (rawVol !== null && this._domCache.jukeboxVol !== rawVol) {
          this._domCache.jukeboxVol = rawVol;
          this.musicJukeboxVol.value = String(rawVol);
          this.musicJukeboxVol.style.setProperty('--v', `${rawVol}%`);
          if (this.musicJukeboxVolPct) {
            this.musicJukeboxVolPct.textContent = `${rawVol}%`;
          }
        }
      }
      if (musicState.trackId !== this._lastActiveTrackId) {
        this._lastActiveTrackId = musicState.trackId ?? null;
        if (this._jukeboxOpen) this._syncJukeboxActiveRow();
      }
    }
  }

  _updateGauntletModeChrome(isGauntlet: boolean): void {
    if (this._domCache.gauntletChrome === isGauntlet) return;
    this._domCache.gauntletChrome = isGauntlet;
    if (this.appEl?.dataset) {
      this.appEl.dataset.gameMode = isGauntlet ? 'tactical_gauntlet' : 'standard';
    }
    if (this.buildTabsEl) this.buildTabsEl.hidden = isGauntlet;
    if (this.btnTech) this.btnTech.hidden = isGauntlet;
    if (this.productionGrid) this.productionGrid.hidden = isGauntlet;
    if (this.sidebarFooterEl) this.sidebarFooterEl.hidden = isGauntlet;
    if (this.powersBarEl) this.powersBarEl.hidden = isGauntlet;
    if (this.btnHome) this.btnHome.hidden = isGauntlet;
    if (this.btnHarv) this.btnHarv.hidden = isGauntlet;
    if (this.btnSalv) this.btnSalv.hidden = isGauntlet;
    if (this.ribbonResourcesEl) this.ribbonResourcesEl.hidden = isGauntlet;
    if (this.gauntletSquadPanelEl) this.gauntletSquadPanelEl.hidden = !isGauntlet;
    if (this.gauntletObjPillEl) this.gauntletObjPillEl.hidden = !isGauntlet;
  }

  handleGauntletSquadUnitClick(unitId: number): boolean {
    if (!Number.isFinite(unitId)) return false;
    this.cb.onUiClick?.();
    if (typeof this.cb.onSelectUnit === 'function') {
      this.cb.onSelectUnit(unitId, true);
      return true;
    }
    const member = this._gauntletLastView?.squad.find((u) => u.id === unitId);
    if (member) {
      this.cb.onJumpToTarget?.({ x: member.x, z: member.z });
      return true;
    }
    return false;
  }

  _updateGauntletHud(sim: HudSimLike, uiState: Record<string, any> = {}): void {
    const playerTeam = sim.localTeam ?? sim.playerTeam ?? 0;
    const ignoreFog = Boolean(uiState.ignoreFog || playerTeam < 0);
    const selectedIds = Array.isArray(uiState.selectedIds) ? (uiState.selectedIds as number[]) : [];
    const view = getGauntletHudViewState(sim, playerTeam, selectedIds, ignoreFog);
    this._gauntletLastView = view;

    if (view.visible) mountView('gauntlet-objectives');
    this._setHidden('gauntletObjHidden', this.gauntletObjPillEl, !view.visible);
    this._setHidden('gauntletSquadHidden', this.gauntletSquadPanelEl, !view.visible);
    if (!view.visible) return;

    if (this.gauntletObjPillEl) {
      if (this._domCache.gauntletMedal !== view.medalPace) {
        this._domCache.gauntletMedal = view.medalPace;
        if (this.gauntletObjPillEl.dataset) this.gauntletObjPillEl.dataset.medal = view.medalPace;
        if (this.gauntletMedalBadgeEl?.dataset) this.gauntletMedalBadgeEl.dataset.medal = view.medalPace;
      }
      this._setText('gauntletOpBadge', this.gauntletOpBadgeEl, view.operationName);
      this._setText('gauntletMedalBadge', this.gauntletMedalBadgeEl, view.medalLabel);
      this._setText('gauntletClockTimer', this.gauntletClockTimerEl, view.clockText);
      const hasDrop = view.skydropReady > 0;
      this._setHidden('gauntletDropHidden', this.gauntletSkydropBadgeEl, !hasDrop);
      if (hasDrop) this._setText('gauntletDropText', this.gauntletSkydropBadgeEl, view.skydropText);

      const objKey =
        view.objectives
          .map(
            (o) =>
              `${o.id}:${o.priority}:${o.completed ? 1 : 0}:${o.progressText}:${o.canJump ? 1 : 0}:${o.x ?? ''}:${o.z ?? ''}`
          )
          .join('|') +
        ';cp=' +
        view.checkpoints
          .map((c) => `${c.id}:${c.reached ? 1 : 0}:${c.canJump ? 1 : 0}:${c.x ?? ''}:${c.z ?? ''}`)
          .join('|');

      if (this._domCache.gauntletObjKey !== objKey) {
        this._domCache.gauntletObjKey = objKey;
        const listEl = this.gauntletObjListEl;
        if (listEl && typeof document !== 'undefined' && typeof document.createElement === 'function') {
          while (this._gauntletObjPool.length < view.objectives.length) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'gauntlet-obj-row';
            btn.setAttribute('role', 'listitem');
            const pri = document.createElement('span');
            pri.className = 'gauntlet-obj-pri';
            const lbl = document.createElement('span');
            lbl.className = 'gauntlet-obj-lbl';
            const prog = document.createElement('span');
            prog.className = 'gauntlet-obj-prog nm';
            btn.append(pri, lbl, prog);
            listEl.appendChild(btn);
            this._gauntletObjPool.push({ btn, pri, lbl, prog, sig: '' });
          }
          for (let i = 0; i < this._gauntletObjPool.length; i++) {
            const slot = this._gauntletObjPool[i];
            if (i >= view.objectives.length) {
              if (!slot.btn.hidden) slot.btn.hidden = true;
              continue;
            }
            const o = view.objectives[i];
            if (slot.btn.hidden) slot.btn.hidden = false;
            const sig = `${o.id}|${o.priority}|${o.completed ? 1 : 0}|${o.label}|${o.progressText}|${o.canJump ? 1 : 0}|${o.x ?? ''}|${o.z ?? ''}`;
            if (slot.sig !== sig) {
              slot.sig = sig;
              slot.btn.classList.toggle('is-done', o.completed);
              slot.btn.classList.toggle('is-secondary', o.priority === 'secondary');
              slot.btn.disabled = !o.canJump;
              if (slot.btn.dataset) {
                slot.btn.dataset.objectiveId = o.id;
                if (o.canJump && o.x !== null && o.z !== null) {
                  slot.btn.dataset.jumpX = String(o.x);
                  slot.btn.dataset.jumpZ = String(o.z);
                } else {
                  delete slot.btn.dataset.jumpX;
                  delete slot.btn.dataset.jumpZ;
                }
              }
              slot.pri.textContent =
                o.priority === 'secondary'
                  ? t('uiHud.gauntlet.priorityBonus', undefined, 'BONUS')
                  : t('uiHud.gauntlet.priorityPrimary', undefined, 'PRI');
              slot.lbl.textContent = o.label;
              slot.prog.textContent = o.progressText;
            }
          }
        }

        const cpRow = this.gauntletCheckpointsEl;
        if (cpRow) {
          this._setHidden('gauntletCpRowHidden', cpRow, view.checkpoints.length === 0);
          if (
            view.checkpoints.length > 0 &&
            typeof document !== 'undefined' &&
            typeof document.createElement === 'function'
          ) {
            while (this._gauntletCheckpointPool.length < view.checkpoints.length) {
              const btn = document.createElement('button');
              btn.type = 'button';
              btn.className = 'gauntlet-cp-chip';
              const dot = document.createElement('span');
              dot.className = 'gauntlet-cp-dot';
              dot.setAttribute('aria-hidden', 'true');
              const lbl = document.createElement('span');
              lbl.className = 'gauntlet-cp-lbl';
              btn.append(dot, lbl);
              cpRow.appendChild(btn);
              this._gauntletCheckpointPool.push({ btn, dot, lbl, sig: '' });
            }
            for (let i = 0; i < this._gauntletCheckpointPool.length; i++) {
              const slot = this._gauntletCheckpointPool[i];
              if (i >= view.checkpoints.length) {
                if (!slot.btn.hidden) slot.btn.hidden = true;
                continue;
              }
              const cp = view.checkpoints[i];
              if (slot.btn.hidden) slot.btn.hidden = false;
              const sig = `${cp.id}|${cp.reached ? 1 : 0}|${cp.canJump ? 1 : 0}|${cp.label}|${cp.x ?? ''}|${cp.z ?? ''}`;
              if (slot.sig !== sig) {
                slot.sig = sig;
                slot.btn.classList.toggle('is-reached', cp.reached);
                slot.btn.disabled = !cp.canJump;
                if (slot.btn.dataset) {
                  slot.btn.dataset.checkpointId = cp.id;
                  if (cp.canJump && cp.x !== null && cp.z !== null) {
                    slot.btn.dataset.jumpX = String(cp.x);
                    slot.btn.dataset.jumpZ = String(cp.z);
                  } else {
                    delete slot.btn.dataset.jumpX;
                    delete slot.btn.dataset.jumpZ;
                  }
                }
                slot.lbl.textContent = cp.label;
              }
            }
          }
        }
      }
    }

    if (this.gauntletSquadPanelEl) {
      this._setText(
        'gauntletSquadCount',
        this.gauntletSquadCountEl,
        `${view.squadAlive} / ${view.squadInitial} · ${view.preservationPct}%`
      );
      const squadKey = view.squad
        .map((u) => `${u.id}:${u.hp}:${u.maxHp}:${u.hpPct}:${u.selected ? 1 : 0}:${u.statusTags.join(',')}`)
        .join('|');
      if (this._domCache.gauntletSquadKey !== squadKey) {
        this._domCache.gauntletSquadKey = squadKey;
        const listEl = this.gauntletSquadListEl;
        if (listEl && typeof document !== 'undefined' && typeof document.createElement === 'function') {
          while (this._gauntletSquadPool.length < view.squad.length) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'gauntlet-squad-row';
            btn.setAttribute('role', 'listitem');
            const topRow = document.createElement('div');
            topRow.className = 'gauntlet-squad-top';
            const role = document.createElement('span');
            role.className = 'gauntlet-squad-role';
            const name = document.createElement('span');
            name.className = 'gauntlet-squad-name';
            const status = document.createElement('span');
            status.className = 'gauntlet-squad-status';
            const hpText = document.createElement('span');
            hpText.className = 'gauntlet-squad-hp nm';
            topRow.append(role, name, status, hpText);
            const barTrack = document.createElement('div');
            barTrack.className = 'gauntlet-squad-bar';
            const barFill = document.createElement('div');
            barFill.className = 'gauntlet-squad-fill';
            barTrack.appendChild(barFill);
            btn.append(topRow, barTrack);
            listEl.appendChild(btn);
            this._gauntletSquadPool.push({ btn, topRow, role, name, status, hpText, barTrack, barFill, sig: '' });
          }
          for (let i = 0; i < this._gauntletSquadPool.length; i++) {
            const slot = this._gauntletSquadPool[i];
            if (i >= view.squad.length) {
              if (!slot.btn.hidden) slot.btn.hidden = true;
              continue;
            }
            const u = view.squad[i];
            if (slot.btn.hidden) slot.btn.hidden = false;
            const statusStr = u.statusTags.join(' ');
            const sig = `${u.id}|${u.roleTag}|${u.name}|${u.hp}|${u.maxHp}|${u.hpPct}|${u.hpTone}|${u.selected ? 1 : 0}|${statusStr}`;
            if (slot.sig !== sig) {
              slot.sig = sig;
              slot.btn.classList.toggle('is-selected', u.selected);
              slot.btn.setAttribute('aria-pressed', String(u.selected));
              if (slot.btn.dataset) {
                slot.btn.dataset.unitId = String(u.id);
                slot.btn.dataset.unitType = u.type;
                slot.btn.dataset.hpTone = u.hpTone;
              }
              slot.role.textContent = u.roleTag;
              slot.name.textContent = u.name;
              slot.status.textContent = statusStr;
              slot.status.hidden = statusStr.length === 0;
              slot.hpText.textContent = `${u.hpPct}%`;
              slot.barFill.style.width = `${u.hpPct}%`;
              if (slot.barFill.dataset) slot.barFill.dataset.tone = u.hpTone;
            }
          }
        }
      }
    }
  }

  handleMonolithPillJump(): boolean {
    const view = this._monolithLastView;
    if (!view || !view.visible || !view.citadelRevealed || view.targetX === null || view.targetZ === null) {
      return false;
    }
    this.cb.onUiClick?.();
    this.cb.onJumpToTarget?.({ x: view.targetX, z: view.targetZ });
    return true;
  }

  _updateMonolithSiegeHud(sim: HudSimLike, uiState: Record<string, any> = {}): void {
    const pill = this.monolithPillEl;
    if (!pill) return;
    const playerTeam = sim.localTeam ?? sim.playerTeam ?? 0;
    const ignoreFog = Boolean(uiState.ignoreFog || playerTeam < 0);
    const view = getMonolithSiegeViewState(sim, playerTeam, ignoreFog);
    this._monolithLastView = view;
    if (view.visible) mountView('monolith-siege');
    this._setHidden('monolithPillHidden', pill, !view.visible);
    if (!view.visible) return;

    const stateSig = `${view.phaseKey}|${view.role}|${view.citadelRevealed ? 1 : 0}`;
    if (this._domCache.monolithStateKey !== stateSig) {
      this._domCache.monolithStateKey = stateSig;
      if (pill.dataset) {
        pill.dataset.phase = view.phaseKey;
        pill.dataset.role = view.role;
        pill.dataset.revealed = view.citadelRevealed ? 'true' : 'false';
      }
      if (this.monolithPhaseBadgeEl?.dataset) {
        this.monolithPhaseBadgeEl.dataset.phase = view.phaseKey;
      }
    }

    this._setText('monolithRole', this.monolithRoleBadgeEl, view.roleText);
    this._setText('monolithPhase', this.monolithPhaseBadgeEl, view.phaseText);
    this._setText('monolithClock', this.monolithClockTimerEl, view.timerText);
    this._setText('monolithOuterText', this.monolithOuterTextEl, view.outerText);
    this._setText('monolithKeepText', this.monolithKeepTextEl, view.keepText);

    if (this._domCache.monolithClockPct !== view.clockFillPct) {
      this._domCache.monolithClockPct = view.clockFillPct;
      if (this.monolithClockFillEl?.style) this.monolithClockFillEl.style.width = `${view.clockFillPct}%`;
      this.monolithClockProgressEl?.setAttribute?.('aria-valuenow', String(view.clockFillPct));
    }
    if (this._domCache.monolithOuterPct !== view.outerPct) {
      this._domCache.monolithOuterPct = view.outerPct;
      if (this.monolithOuterFillEl?.style) this.monolithOuterFillEl.style.width = `${view.outerPct}%`;
      this.monolithOuterBarEl?.setAttribute?.('aria-valuenow', String(view.outerPct));
    }
    if (this._domCache.monolithKeepPct !== view.keepPct) {
      this._domCache.monolithKeepPct = view.keepPct;
      if (this.monolithKeepFillEl?.style) this.monolithKeepFillEl.style.width = `${view.keepPct}%`;
      this.monolithKeepBarEl?.setAttribute?.('aria-valuenow', String(view.keepPct));
    }
  }

  handleNomadicPillJump(): boolean {
    const view = this._nomadicLastView;
    if (!view || !view.visible || view.targetX === null || view.targetZ === null) return false;
    this.cb.onUiClick?.();
    this.cb.onJumpToTarget?.({ x: view.targetX, z: view.targetZ });
    return true;
  }

  handleNomadicActionClick(): boolean {
    const view = this._nomadicLastView;
    if (!view || !view.visible || view.actionKind === 'none') return false;
    this.cb.onUiClick?.();
    if (typeof this.cb.onNomadicPackOrJump === 'function') {
      this.cb.onNomadicPackOrJump();
      return true;
    }
    if (view.actionKind === 'pack' && typeof this.cb.onPackYard === 'function') {
      this.cb.onPackYard();
    }
    if (view.targetX !== null && view.targetZ !== null) {
      this.cb.onJumpToTarget?.({ x: view.targetX, z: view.targetZ });
    }
    return true;
  }

  _updateNomadicCaravanHud(sim: HudSimLike, uiState: Record<string, any> = {}): void {
    const pill = this.nomadicPillEl;
    if (!pill) return;
    const playerTeam = sim.localTeam ?? sim.playerTeam ?? 0;
    const ignoreFog = Boolean(uiState.ignoreFog || playerTeam < 0);
    const provisional = getNomadicCaravanViewState(sim, playerTeam, ignoreFog);
    let peak = 0;
    if (provisional.visible && provisional.anchorKey) {
      const prev = this._nomadicLocalPeakByAnchor.get(provisional.anchorKey) || 0;
      peak = Math.max(prev, provisional.reserveBaseline);
      if (peak > prev) {
        if (this._nomadicLocalPeakByAnchor.size > 24) this._nomadicLocalPeakByAnchor.clear();
        this._nomadicLocalPeakByAnchor.set(provisional.anchorKey, peak);
      }
    }
    const view =
      peak > provisional.reserveBaseline ? getNomadicCaravanViewState(sim, playerTeam, ignoreFog, peak) : provisional;
    this._nomadicLastView = view;
    if (view.visible) mountView('nomadic-caravan');
    this._setHidden('nomadicPillHidden', pill, !view.visible);
    if (!view.visible) return;

    const stateSig = `${view.statusKey}|${view.integrityTone}|${view.reserveTone}|${view.isLowReserve ? 1 : 0}`;
    if (this._domCache.nomadicStateKey !== stateSig) {
      this._domCache.nomadicStateKey = stateSig;
      if (pill.dataset) {
        pill.dataset.status = view.statusKey;
        pill.dataset.integrityTone = view.integrityTone;
        pill.dataset.reserveTone = view.reserveTone;
      }
      pill.classList?.toggle?.('is-low-reserve', view.isLowReserve);
    }

    this._setText('nomadicStatus', this.nomadicStatusEl, view.statusText);
    this._setText('nomadicFootprint', this.nomadicFootprintEl, view.footprintText);
    this._setText('nomadicIntegrityText', this.nomadicIntegrityTextEl, view.integrityText);
    this._setText('nomadicReserveText', this.nomadicReserveTextEl, view.reserveText);
    this._setText('nomadicActionLabel', this.nomadicActionLabelEl, view.actionLabel);

    if (this._domCache.nomadicIntPct !== view.integrityPct) {
      this._domCache.nomadicIntPct = view.integrityPct;
      if (this.nomadicIntegrityFillEl?.style) this.nomadicIntegrityFillEl.style.width = `${view.integrityPct}%`;
      this.nomadicIntegrityBarEl?.setAttribute?.('aria-valuenow', String(view.integrityPct));
    }
    if (this._domCache.nomadicResPct !== view.reservePct) {
      this._domCache.nomadicResPct = view.reservePct;
      if (this.nomadicReserveFillEl?.style) this.nomadicReserveFillEl.style.width = `${view.reservePct}%`;
      this.nomadicReserveBarEl?.setAttribute?.('aria-valuenow', String(view.reservePct));
    }
    if (this.nomadicActionBtn) {
      const dis = view.actionKind === 'none';
      if (this._domCache.nomadicActionDis !== dis) {
        this._domCache.nomadicActionDis = dis;
        this.nomadicActionBtn.disabled = dis;
      }
      const keyLabel = formatKeyCodeLabel(this._keybinds?.packDeploy || DEFAULT_KEYBINDS.packDeploy);
      this._setText('nomadicActionKey', this.nomadicActionKeyEl, keyLabel);
    }
  }

  /** Handles click-to-jump on a Doomsday Countdown Stack row or chip; strictly blocked when unrevealed. */
  handleDoomsdayTargetClick(el: HTMLElement | null | undefined): boolean {
    if (!el || el.dataset?.revealed !== 'true') return false;
    const x = Number(el.dataset.x);
    const z = Number(el.dataset.z);
    if (!Number.isFinite(x) || !Number.isFinite(z)) return false;
    this.cb.onUiClick?.();
    this.cb.onJumpToTarget?.({ x, z });
    return true;
  }

  _ensureDoomsdayStackDom(): void {
    if (this.doomsdayStackEl || typeof document === 'undefined' || typeof document.createElement !== 'function') return;
    const app = this.appEl || document.getElementById('app');
    if (!app) return;
    const existing = document.getElementById('doomsday-stack');
    if (existing) {
      this.doomsdayStackEl = existing;
      this.doomsdayAlertEl = existing.querySelector('#doomsday-stack-alert');
      this.doomsdayRowsEl = existing.querySelector('#doomsday-stack-rows');
      return;
    }
    const aside = document.createElement('aside');
    aside.id = 'doomsday-stack';
    aside.className = 'pl doomsday-stack';
    aside.hidden = true;
    aside.setAttribute('aria-label', t('uiHud.doomsday.ariaStack', undefined, 'Doomsday Protocol Countdown Stack'));
    const head = document.createElement('div');
    head.className = 'doomsday-stack-head';
    const kicker = document.createElement('span');
    kicker.className = 'doomsday-stack-kicker';
    kicker.textContent = t('uiHud.doomsday.kicker', undefined, 'DOOMSDAY PROTOCOL');
    const alert = document.createElement('span');
    alert.id = 'doomsday-stack-alert';
    alert.className = 'ch doomsday-stack-alert';
    alert.hidden = true;
    alert.textContent = t('uiHud.doomsday.strikeInbound', undefined, 'STRIKE INBOUND');
    head.append(kicker, alert);
    const rows = document.createElement('div');
    rows.id = 'doomsday-stack-rows';
    rows.className = 'doomsday-stack-rows';
    aside.append(head, rows);
    app.appendChild(aside);
    this.doomsdayStackEl = aside;
    this.doomsdayAlertEl = alert;
    this.doomsdayRowsEl = rows;
    rows.addEventListener(
      'click',
      (e: MouseEvent) => {
        const target = (e.target as HTMLElement | null)?.closest<HTMLElement>(
          '.doomsday-chip[data-revealed="true"], .doomsday-row[data-revealed="true"]'
        );
        if (target) this.handleDoomsdayTargetClick(target);
      },
      listenerOptions(this)
    );
  }

  _updateDoomsdayStack(sim: HudSimLike, uiState: Record<string, any> = {}): void {
    if (!this.doomsdayStackEl && sim?.gameMode === 'superweapon_race') {
      this._ensureDoomsdayStackDom();
    }
    const stackEl = this.doomsdayStackEl;
    if (!stackEl) return;

    const playerTeam = sim.localTeam ?? sim.playerTeam ?? 0;
    const ignoreFog = Boolean(uiState.ignoreFog || playerTeam < 0);
    const view = getDoomsdayStackViewState(sim, playerTeam, ignoreFog, this.readOnlyMode || playerTeam < 0);
    this._setHidden('doomsdayStackHidden', stackEl, !view.visible);
    this.doomsdayStackEl?.parentElement?.classList?.toggle('doomsday-visible', view.visible);
    if (!view.visible) return;

    if (this.doomsdayAlertEl) {
      const hasStrike = view.pendingStrikeCount > 0;
      this._setHidden('doomsdayStrikeAlertHidden', this.doomsdayAlertEl, !hasStrike);
      if (hasStrike) {
        this._setText(
          'doomsdayStrikeAlertText',
          this.doomsdayAlertEl,
          view.pendingStrikeCount > 1
            ? t('uiHud.doomsday.salvoCount', { count: view.pendingStrikeCount }, `SALVO ×${view.pendingStrikeCount}`)
            : t('uiHud.doomsday.strikeInbound', undefined, 'STRIKE INBOUND')
        );
      }
    }

    const rowsHost = this.doomsdayRowsEl;
    if (!rowsHost || typeof document === 'undefined' || typeof document.createElement !== 'function') return;
    if (!this._doomsdayRowPool) this._doomsdayRowPool = [];

    const stackKey =
      `${view.pendingStrikeCount}|` +
      view.teams
        .map(
          (t) =>
            `${t.team}:${t.defeated ? 1 : 0}:${t.lowPower ? 1 : 0}:${t.canJump ? 1 : 0}:${t.jumpX ?? ''}:${t.jumpZ ?? ''}:${t.colorHex}|` +
            t.cannons
              .map((c) => `c${c.buildingId}:${c.status}:${c.timerText}:${c.revealed ? 1 : 0}:${c.x ?? ''}:${c.z ?? ''}`)
              .join(',') +
            `|` +
            t.wonders
              .map(
                (w) =>
                  `w${w.buildingId}:${w.ascendanceActive ? 1 : 0}:${w.timerText}:${w.revealed ? 1 : 0}:${w.x ?? ''}:${w.z ?? ''}`
              )
              .join(',')
        )
        .join(';');

    if (this._domCache.doomsdayStackKey === stackKey) return;
    this._domCache.doomsdayStackKey = stackKey;

    const teams = view.teams;
    while (this._doomsdayRowPool.length < teams.length) {
      const row = document.createElement('div');
      row.className = 'doomsday-row';
      const label = document.createElement('button');
      label.type = 'button';
      label.className = 'doomsday-row-team';
      const chipsWrap = document.createElement('span');
      chipsWrap.className = 'doomsday-chips';
      const idleChip = document.createElement('span');
      idleChip.className = 'doomsday-chip is-idle';
      idleChip.textContent = t('uiHud.doomsday.standby', undefined, 'STANDBY');
      chipsWrap.appendChild(idleChip);
      row.append(label, chipsWrap);
      rowsHost.appendChild(row);
      this._doomsdayRowPool.push({ row, label, chipsWrap, chips: [], idleChip, structKey: '' });
    }

    for (let i = 0; i < this._doomsdayRowPool.length; i++) {
      const slot = this._doomsdayRowPool[i];
      if (i >= teams.length) {
        if (!slot.row.hidden) slot.row.hidden = true;
        continue;
      }
      const tm = teams[i];
      if (slot.row.hidden) slot.row.hidden = false;

      if (slot.label.textContent !== tm.name) slot.label.textContent = tm.name;
      slot.row.classList?.toggle?.('is-defeated', tm.defeated);
      slot.row.style?.setProperty?.('--doomsday-team-col', tm.colorHex);

      if (slot.row.dataset) {
        slot.row.dataset.team = String(tm.team);
        slot.row.dataset.revealed = tm.canJump ? 'true' : 'false';
        if (tm.canJump && tm.jumpX !== null && tm.jumpZ !== null) {
          slot.row.dataset.x = String(tm.jumpX);
          slot.row.dataset.z = String(tm.jumpZ);
        } else {
          delete slot.row.dataset.x;
          delete slot.row.dataset.z;
        }
      }
      if (slot.label.dataset) {
        slot.label.dataset.team = String(tm.team);
        slot.label.dataset.revealed = tm.canJump ? 'true' : 'false';
        if (tm.canJump && tm.jumpX !== null && tm.jumpZ !== null) {
          slot.label.dataset.x = String(tm.jumpX);
          slot.label.dataset.z = String(tm.jumpZ);
        } else {
          delete slot.label.dataset.x;
          delete slot.label.dataset.z;
        }
      }
      slot.label.setAttribute?.('aria-disabled', String(!tm.canJump));
      slot.label.title = tm.canJump
        ? t('uiHud.doomsday.jumpToTeamTip', { name: tm.name }, `Click to jump camera to ${tm.name}`)
        : t('uiHud.doomsday.hiddenTeamTip', { name: tm.name }, `${tm.name} — location hidden under Fog of War`);

      const chipItems: Array<{
        kind: 'cannon' | 'wonder';
        text: string;
        status: string;
        ascendance: boolean;
        revealed: boolean;
        x: number | null;
        z: number | null;
        tip: string;
      }> = [];

      for (let c = 0; c < tm.cannons.length; c++) {
        const cn = tm.cannons[c];
        const prefix = tm.cannons.length > 1 ? `C${cn.index} ` : '';
        chipItems.push({
          kind: 'cannon',
          text: `${prefix}${cn.timerText}`,
          status: cn.status,
          ascendance: false,
          revealed: cn.revealed,
          x: cn.x,
          z: cn.z,
          tip: cn.revealed
            ? t(
                'uiHud.doomsday.jumpCannonTip',
                { timer: cn.timerText },
                `Click to jump to Catalyst Cannon (${cn.timerText})`
              )
            : t(
                'uiHud.doomsday.hiddenCannonTip',
                { timer: cn.timerText },
                `Catalyst Cannon (${cn.timerText}) — hidden under Fog of War`
              ),
        });
      }
      for (let w = 0; w < tm.wonders.length; w++) {
        const wn = tm.wonders[w];
        chipItems.push({
          kind: 'wonder',
          text: wn.timerText,
          status: wn.constructing ? 'constructing' : wn.ascendanceActive ? 'ready' : 'charging',
          ascendance: wn.ascendanceActive,
          revealed: wn.revealed,
          x: wn.x,
          z: wn.z,
          tip: wn.revealed
            ? t(
                'uiHud.doomsday.jumpWonderTip',
                { timer: wn.timerText },
                `Click to jump to Sovereignty Spire (${wn.timerText})`
              )
            : t(
                'uiHud.doomsday.hiddenWonderTip',
                { timer: wn.timerText },
                `Sovereignty Spire (${wn.timerText}) — hidden under Fog of War`
              ),
        });
      }

      const idleHidden = chipItems.length > 0 || tm.defeated;
      if (slot.idleChip.hidden !== idleHidden) slot.idleChip.hidden = idleHidden;
      if (!idleHidden) {
        const idleTxt = tm.lowPower
          ? t('uiHud.doomsday.lowPwr', undefined, 'LOW PWR')
          : t('uiHud.doomsday.noSilo', undefined, 'NO SILO');
        if (slot.idleChip.textContent !== idleTxt) slot.idleChip.textContent = idleTxt;
      }

      while (slot.chips.length < chipItems.length) {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'doomsday-chip';
        slot.chipsWrap.appendChild(chip);
        slot.chips.push(chip);
      }

      for (let k = 0; k < slot.chips.length; k++) {
        const chipEl = slot.chips[k];
        if (k >= chipItems.length) {
          if (!chipEl.hidden) chipEl.hidden = true;
          continue;
        }
        const item = chipItems[k];
        if (chipEl.hidden) chipEl.hidden = false;
        if (chipEl.textContent !== item.text) chipEl.textContent = item.text;
        chipEl.classList?.toggle?.('is-wonder', item.kind === 'wonder');
        if (chipEl.dataset) {
          chipEl.dataset.kind = item.kind;
          chipEl.dataset.status = item.status;
          chipEl.dataset.ascendance = item.ascendance ? 'true' : 'false';
          chipEl.dataset.revealed = item.revealed ? 'true' : 'false';
          if (item.revealed && item.x !== null && item.z !== null) {
            chipEl.dataset.x = String(item.x);
            chipEl.dataset.z = String(item.z);
          } else {
            delete chipEl.dataset.x;
            delete chipEl.dataset.z;
          }
        }
        chipEl.title = item.tip;
      }
    }
  }

  _updateWaveTracker(sim: HudSimLike, uiState: Record<string, any> = {}): void {
    const pill = this.waveTrackerPillEl;
    if (!pill) return;
    const playerTeam = sim.localTeam ?? sim.playerTeam ?? 0;
    const ignoreFog = Boolean(uiState.ignoreFog || playerTeam < 0);
    const view = getWaveTrackerViewState(sim, playerTeam, ignoreFog);
    if (view.visible) mountView('wave-tracker');
    this._setHidden('waveTrackerPill', pill, !view.visible);
    if (!view.visible) return;

    const sem = getSemanticPalette();
    const cbMode = getActiveColorblindMode();
    if (this._domCache.wavePalette !== cbMode) {
      this._domCache.wavePalette = cbMode;
      pill.style?.setProperty?.('--wave-accent', sem.allyHex);
      pill.style?.setProperty?.('--wave-ok', sem.friendlyHex);
      pill.style?.setProperty?.('--wave-warn', sem.warningHex);
      pill.style?.setProperty?.('--wave-danger', sem.enemyHex);
    }

    const waveStateSig = `${view.phaseKey}:${view.isBoss ? 1 : 0}`;
    if (this._domCache.waveStateSig !== waveStateSig) {
      this._domCache.waveStateSig = waveStateSig;
      if (pill.dataset) {
        pill.dataset.phase = view.phaseKey;
        pill.dataset.boss = view.isBoss ? 'true' : 'false';
      }
      if (this.wavePhaseEl?.dataset) {
        this.wavePhaseEl.dataset.phase = view.phaseKey;
        this.wavePhaseEl.dataset.boss = view.isBoss ? 'true' : 'false';
      }
    }
    this._setText('waveNum', this.waveNumEl, view.waveText);
    if (this.wavePhaseEl) {
      this._setText('wavePhase', this.wavePhaseEl, view.phaseText);
    }
    this._setText('waveTimer', this.waveTimerEl, view.timerText);
    const pctRounded = Math.round(view.fillPct);
    if (this._domCache.wavePct !== pctRounded) {
      this._domCache.wavePct = pctRounded;
      if (this.waveFillEl?.style) this.waveFillEl.style.width = `${pctRounded}%`;
      this.waveProgressEl?.setAttribute?.('aria-valuenow', String(pctRounded));
    }
    this._setText('waveHostiles', this.waveHostilesEl, view.hostilesText);
    if (this.waveEventEl) {
      this._setHidden('waveEventHidden', this.waveEventEl, !view.eventText);
      if (view.eventText) {
        this._setText('waveEvent', this.waveEventEl, view.eventText);
        if (this._domCache.waveEventTone !== view.eventTone) {
          this._domCache.waveEventTone = view.eventTone;
          if (this.waveEventEl.dataset) this.waveEventEl.dataset.tone = view.eventTone;
        }
      }
    }
    this._setText('waveScore', this.waveScoreEl, view.scoreText);
    if (this.waveTelegraphBannerEl) {
      this._setHidden('waveTelegraphHidden', this.waveTelegraphBannerEl, !view.telegraphBanner.visible);
      if (view.telegraphBanner.visible) {
        this._setText('waveTelegraphThreat', this.waveTelegraphThreatEl, view.telegraphBanner.threatText);
        this._setText('waveTelegraphPortals', this.waveTelegraphPortalsEl, view.telegraphBanner.portalsText);
        this._setText('waveTelegraphComp', this.waveTelegraphCompEl, view.telegraphBanner.compText);
      }
    }
  }

  _setJukeboxOpen(open: boolean): void {
    this._jukeboxOpen = Boolean(open);
    if (this.musicJukeboxPopover) {
      if (this._jukeboxOpen) {
        this._renderJukeboxList();
        openPopover(this.musicJukeboxPopover, this.btnMusicPicker);
        if (!supportsAnchorPositioning() && this.btnMusicPicker) {
          positionAnchoredFallback(this.btnMusicPicker, this.musicJukeboxPopover, {
            placement: 'bottom-end',
            gap: 6,
          });
        }
      } else {
        closePopover(this.musicJukeboxPopover);
      }
    }
    if (this.btnMusicPicker) {
      this.btnMusicPicker.setAttribute('aria-expanded', String(this._jukeboxOpen));
    }
  }

  _renderJukeboxList(): void {
    if (!this.musicJukeboxList) return;
    const filter = this._jukeboxFilter || 'all';
    const items = this._musicCatalog.filter((t) => {
      if (filter === 'all') return true;
      if (filter === 'beatless') return Boolean(t.beatless);
      if (filter === 'rhythmic') return !t.beatless;
      return t.mood === filter;
    });
    if (this.musicJukeboxCount) {
      this.musicJukeboxCount.textContent = `(${items.length}/${this._musicCatalog.length})`;
    }
    this.musicJukeboxList.replaceChildren();
    for (let i = 0; i < items.length; i++) {
      const tr = items[i];
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'tr music-jukebox-row';
      row.dataset.trackId = tr.id;
      row.setAttribute('role', 'option');
      const isCur = tr.id === this._lastActiveTrackId;
      if (isCur) row.classList.add('is-active', 'on');
      row.setAttribute('aria-selected', String(isCur));

      const num = document.createElement('span');
      num.className = 'music-jukebox-row-no';
      num.textContent = String(i + 1).padStart(2, '0');

      const left = document.createElement('span');
      left.className = 'music-jukebox-row-main';
      const locTitle = getLocalizedTrackTitle(tr.id, tr.title || tr.id);
      const locTag = getLocalizedTrackTag(tr.id, tr.tag || t('uiHud.music.defaultOst', undefined, 'Malfuture OST'));
      left.textContent = locTitle;

      const meta = document.createElement('span');
      meta.className = `music-jukebox-row-mood mood-${tr.mood}`;
      const moodTxt = tr.beatless
        ? t('uiHud.music.mood.chill', undefined, 'CHILL')
        : t('uiHud.music.mood.ambient', undefined, 'AMBIENT');
      meta.textContent = `${moodTxt} · ${tr.bpm || 0}`;

      row.title = `${locTitle} — ${locTag} (${tr.bpm || 0} BPM)`;
      row.append(num, left, meta);
      row.addEventListener(
        'click',
        (e) => {
          e.stopPropagation();
          this.cb.onSelectTrack?.(tr.id);
        },
        listenerOptions(this)
      );
      this.musicJukeboxList.appendChild(row);
    }
  }

  _syncJukeboxActiveRow(): void {
    if (!this.musicJukeboxList) return;
    for (const row of this.musicJukeboxList.querySelectorAll<HTMLElement>('.music-jukebox-row')) {
      const isCur = row.dataset.trackId === this._lastActiveTrackId;
      row.classList.toggle('is-active', isCur);
      row.classList.toggle('on', isCur);
      row.setAttribute('aria-selected', String(isCur));
    }
  }

  _updateRawBadge(
    key: string,
    el: HTMLElement | null,
    label: string,
    raw: number,
    cap: number,
    rate: number,
    decimals: number
  ): void {
    if (!el) return;
    const roundedRaw = Math.max(0, Math.round(raw));
    const isEmpty = roundedRaw <= 0;
    const isWarn = !isEmpty && cap > 0 && raw / cap >= 0.85;
    const rateText = decimals > 0 ? rate.toFixed(decimals) : String(Math.round(rate));
    this._setText(key, el, isEmpty ? `${label} 0` : `${label} ${roundedRaw} · ${rateText}/s`);
    const clsKey = `${key}Cls`;
    const cls = `nm res-raw${isEmpty ? ' is-empty' : ''}${isWarn ? ' is-warn' : ''}`;
    if (this._domCache[clsKey] !== cls) {
      this._domCache[clsKey] = cls;
      el.className = cls;
    }
  }

  _updateEconomyAndPower(sim: HudSimLike, team: Record<string, any>): void {
    const credits = Math.floor(team.credits ?? 0);
    const storage = Math.max(1, Math.floor(team.storageCap ?? team.storage ?? 1500));
    const alloy = Math.floor(team.alloy ?? 0);
    const alloyCap = Math.max(1, Math.floor(team.alloyStorageCap ?? BASE_ALLOY_STORAGE));
    const rawVtx = Number(team.rawVtx ?? 0);
    const rawVtxCap = Number(team.rawVtxCap ?? 0);
    const vtxProcessRate = Number(team.vtxProcessRate ?? 0);
    const rawScrap = Number(team.rawScrap ?? 0);
    const rawScrapCap = Number(team.rawScrapCap ?? 0);
    const scrapProcessRate = Number(team.scrapProcessRate ?? 0);
    const alloyRate = team.alloyIncome ?? 0;
    const alloyDrain = team.alloyDrain ?? 0;
    const alloyNet = alloyRate - alloyDrain;
    const isVtxFull = credits >= storage;
    const isAlloyFull = alloy >= alloyCap;
    const playerTeam = sim.localTeam ?? sim.playerTeam ?? 0;
    // HudV2 samples gross earnings after this pass. Never reuse the
    // previous viewpoint's estimate on the first frame after switching.
    const previous = this._domCache.vtxTeam;
    this._domCache.vtxTeam = playerTeam;
    const gross =
      playerTeam < 0 || (previous !== undefined && previous !== playerTeam) ? null : (this.hudV2?.lastVtxPerMin ?? 0);
    const upkeep = Number(team.upkeepPerMinute ?? 0);
    const shortfall = playerTeam < 0 ? 0 : Number(team.upkeepShortfallSec ?? 0);
    let upkeepStatus = '';
    let upkeepDetail = '';
    if (shortfall > 0) {
      const penalty = 1 - upkeepFactor(shortfall);
      if (penalty > 0) {
        const loss = formatNumber(Math.max(0.1, penalty * 100), { maximumFractionDigits: 1 });
        upkeepStatus = t('uiHud.econ.upkeepPenalty', { loss }, `MOVE / FIRE −${loss}%`);
        upkeepDetail = t(
          'uiHud.econ.upkeepPenaltyTip',
          { loss },
          `Unit speed and fire rate −${loss}%. Both recover as upkeep is paid.`
        );
      } else {
        const grace = UPKEEP_GRACE_SEC;
        const used = Math.ceil(shortfall);
        upkeepStatus = t('uiHud.econ.upkeepGrace', { used, grace }, `UPKEEP ${used}/${grace}s`);
        upkeepDetail = t(
          'uiHud.econ.upkeepGraceTip',
          { grace },
          `Unit speed and fire rate drop after ${grace}s of missed upkeep.`
        );
      }
    }

    if (this.creditsEl) {
      this._setText('credits', this.creditsEl, formatInteger(credits));
    }
    if (this.resVtxModEl) {
      this.resVtxModEl.classList.toggle('is-full', isVtxFull);
      this.resVtxModEl.classList.toggle('is-deficit', shortfall > 0);
      let vtxTip =
        rawVtxCap > 0
          ? t(
              'uiHud.econ.storageRawTip',
              { credits, storage, raw: Math.round(rawVtx), rawCap: Math.round(rawVtxCap) },
              `Storage ${credits} / ${storage} · Raw ${Math.round(rawVtx)} / ${Math.round(rawVtxCap)}`
            )
          : t('uiHud.econ.storageTip', { credits, storage }, `Storage ${credits} / ${storage}`);
      if (gross != null && team.upkeepPerMinute != null) {
        const income = formatInteger(gross);
        const cost = formatNumber(upkeep, { maximumFractionDigits: 1 });
        vtxTip +=
          ' · ' + t('uiHud.econ.upkeepTip', { income, cost }, `Income +${income} VTX/min · Upkeep −${cost} VTX/min`);
      }
      if (upkeepDetail) vtxTip += ' · ' + upkeepDetail;
      if (this._domCache.vtxTip !== vtxTip) {
        this._domCache.vtxTip = vtxTip;
        this.resVtxModEl.dataset.tipDetail = vtxTip;
        if (this.resVtxModEl.classList.contains('interest-source')) refreshActiveTooltip(this.buildInfoCard);
      }
    }
    const fullLabel = t('uiHud.econ.full', undefined, 'FULL');
    if (this.vtxRateEl) {
      this._setText(
        'ribbonVtxRate',
        this.vtxRateEl,
        isVtxFull ? fullLabel : gross == null ? '—' : formatRatePerMin(gross - upkeep)
      );
    }
    if (upkeepStatus) {
      // Keep the shortage legible even when an empty raw buffer would dim the badge.
      this._setText('vtxRaw', this.vtxRawBadgeEl, upkeepStatus);
      this._setClass('vtxRawCls', this.vtxRawBadgeEl, 'nm res-raw');
    } else {
      this._updateRawBadge(
        'vtxRaw',
        this.vtxRawBadgeEl,
        t('uiHud.econ.rawBadge', undefined, 'RAW'),
        rawVtx,
        rawVtxCap,
        vtxProcessRate,
        0
      );
    }
    if (this.alloyEl) {
      this._setText('alloy', this.alloyEl, formatInteger(alloy));
    }
    if (this.resAlloyModEl) {
      this.resAlloyModEl.classList.toggle('is-full', isAlloyFull);
    }
    if (this.alloyRateEl) {
      if (isAlloyFull) {
        this._setText('alloyRate', this.alloyRateEl, fullLabel);
      } else {
        const alloyPerMin = Math.round(alloyNet * 60);
        const sign = alloyPerMin >= 0 ? '+' : '';
        this._setText('alloyRate', this.alloyRateEl, `${sign}${alloyPerMin}/m`);
      }
      const title =
        alloyDrain > 0.05
          ? t(
              'uiHud.econ.alloyDrainTip',
              { income: alloyRate.toFixed(1), drain: alloyDrain.toFixed(1) },
              `Income +${alloyRate.toFixed(1)}/s | Repair Drain -${alloyDrain.toFixed(1)}/s`
            )
          : t(
              'uiHud.econ.alloyIncomeTip',
              {
                income: alloyRate.toFixed(1),
                relayAlloy: SALVAGE_RELAY_RATE,
                relayScrap: SALVAGE_RELAY_RAW_SCRAP_RATE,
                relayVtx: SALVAGE_RELAY_VTX_RATE,
                relayRawVtx: SALVAGE_RELAY_RAW_VTX_RATE,
              },
              `Alloy Income +${alloyRate.toFixed(1)}/s (+${SALVAGE_RELAY_RATE} Alloy/s + ${SALVAGE_RELAY_RAW_SCRAP_RATE} Scrap/s & +${SALVAGE_RELAY_VTX_RATE} VTX/s + ${SALVAGE_RELAY_RAW_VTX_RATE} Raw VTX/s per Salvage Relay)`
            );
      if (this.alloyRateEl.title !== title) this.alloyRateEl.title = title;
    }
    this._updateRawBadge(
      'alloyRaw',
      this.alloyRawBadgeEl,
      t('uiHud.econ.scrapBadge', undefined, 'SCRAP'),
      rawScrap,
      rawScrapCap,
      scrapProcessRate,
      1
    );
    if (this.storageFillEl) {
      const pct = clamp((credits / storage) * 100, 0, 100);
      this._setStyleWidth('storageW', this.storageFillEl, `${pct.toFixed(1)}%`);
      if (this._domCache.storageFull !== isVtxFull) {
        this._domCache.storageFull = isVtxFull;
        this.storageFillEl.classList.toggle('full', isVtxFull);
      }
    }
    this._setText('storageText', this.storageTextEl, `${credits}/${storage}`);
    if (this.alloyStorageFillEl) {
      const aPct = clamp((alloy / alloyCap) * 100, 0, 100);
      this._setStyleWidth('alloyStorageW', this.alloyStorageFillEl, `${aPct.toFixed(1)}%`);
      if (this._domCache.alloyStorageFull !== isAlloyFull) {
        this._domCache.alloyStorageFull = isAlloyFull;
        this.alloyStorageFillEl.classList.toggle('full', isAlloyFull);
      }
    }
    this._setText('alloyStorageText', this.alloyStorageTextEl, `${alloy}/${alloyCap}`);

    const popUsage = typeof sim.getPopUsage === 'function' ? sim.getPopUsage(playerTeam) : null;
    if (popUsage && (this.popValEl || this.popRowEl)) {
      const used = Math.max(0, popUsage.used ?? 0);
      const queued = Math.max(0, popUsage.queued ?? 0);
      const cap = Math.max(0, popUsage.cap ?? YARD_TIERS[1].popCap);
      const maxCap = Math.max(cap, popUsage.maxCap ?? MAX_TOTAL_POP_CAP);
      // Reservations affect the available capacity, but are not deployed population yet.
      const committed = used + queued;
      const ratio = cap > 0 ? committed / cap : Number(committed > 0);
      const isFull = committed >= cap;
      const isWarn = !isFull && ratio >= 0.85;
      const deployedText = formatNumber(used);
      const queuedText = formatNumber(queued);
      this._setText('popVal', this.popValEl, `${deployedText}/${cap}`);
      this._setHidden('popQueuedHidden', this.popQueuedEl, queued === 0);
      this._setText('popQueued', this.popQueuedEl, queued > 0 ? `◷ +${queuedText}` : '');
      if (this.popStorageFillEl) {
        const popPct = clamp(ratio * 100, 0, 100);
        this._setStyleWidth('popStorageW', this.popStorageFillEl, `${popPct.toFixed(1)}%`);
      }
      const popYardName = getDefName(BUILDINGS.yard, team.faction || this._activeFaction || 'ironbloom');
      const popTip =
        queued > 0
          ? t(
              'uiHud.econ.popQueuedTip',
              { used: deployedText, cap, queued: queuedText, maxCap, yard: popYardName },
              'Population: {used}/{cap} (+{queued} queued) · Max {maxCap} via {yard} tiers'
            )
          : t(
              'uiHud.econ.popTip',
              { used: deployedText, cap, maxCap, yard: popYardName },
              'Population: {used}/{cap} · Max {maxCap} via {yard} tiers'
            );
      if (this.popRowEl) {
        if (this._domCache.popRowCls !== `${isWarn}|${isFull}`) {
          this._domCache.popRowCls = `${isWarn}|${isFull}`;
          this.popRowEl.classList.toggle('is-warn', isWarn);
          this.popRowEl.classList.toggle('is-full', isFull);
        }
        if (this._domCache.popTip !== popTip) {
          this._domCache.popTip = popTip;
          this.popRowEl.dataset.tipDetail = popTip;
          this.popRowEl.setAttribute('aria-label', popTip);
          if (this.popRowEl.classList.contains('interest-source')) refreshActiveTooltip(this.buildInfoCard);
        }
      }
    }

    const produced = Math.max(0, Math.round(team.powerProduced ?? 20));
    const consumed = Math.max(0, Math.round(team.powerConsumed ?? 0));
    const netPower = produced - consumed;
    const lowPower = produced < consumed;

    this._setHidden('lowPower', this.lowPowerBanner, !lowPower);
    if (lowPower) this.hudV2?.dismissAlertFamily?.('power');
    this._setText('powerReadout', this.powerReadoutEl, `${produced}/${consumed}`);
    if (this.powerDeltaEl) {
      this._setText('powerDelta', this.powerDeltaEl, netPower >= 0 ? `+${netPower}` : `${netPower}`);
    }
    if (this.resPowerRowEl) {
      this.resPowerRowEl.classList.toggle('is-deficit', lowPower);
      const powerTip = t('uiHud.econ.powerTip', { produced, consumed }, `Supply ${produced}, draw ${consumed}`);
      if (this._domCache.powerTip !== powerTip) {
        this._domCache.powerTip = powerTip;
        this.resPowerRowEl.dataset.tipDetail = powerTip;
      }
    }
    if (this.powerBarFillEl) {
      const barPct = lowPower ? 100 : produced <= 0 ? 0 : clamp((consumed / produced) * 100, 0, 100);
      this._setStyleWidth('powerBarW', this.powerBarFillEl, `${barPct.toFixed(1)}%`);
    }
  }

  _updateProductionCards(sim: HudSimLike, team: Record<string, any>, uiState: Record<string, any>): void {
    const playerTeam = sim.localTeam ?? sim.playerTeam ?? 0;
    const credits = team.credits ?? 0;
    const ownedTypes = new Set<string>();
    const onlineCountByType: Record<string, number> = Object.create(null);
    const constructingByType = new Map<string, { count: number; maxProg: number }>();
    for (const b of sim.buildings || []) {
      if (!b || b.dead || b.hp <= 0 || b.team !== playerTeam) continue;
      if (b.buildProgress !== undefined && b.buildProgress < 1.0) {
        const cur = constructingByType.get(b.type);
        if (!cur) {
          constructingByType.set(b.type, { count: 1, maxProg: b.buildProgress });
        } else {
          cur.count += 1;
          if (b.buildProgress > cur.maxProg) cur.maxProg = b.buildProgress;
        }
      } else {
        ownedTypes.add(b.type);
        if (!b.poweredOff) {
          onlineCountByType[b.type] = (onlineCountByType[b.type] || 0) + 1;
        }
      }
    }

    const updateCatBadge = (key: string, trainerType: string): void => {
      const badge = this._catHeaders.get(key);
      if (!badge) return;
      const cnt = onlineCountByType[trainerType] || 0;
      badge.hidden = cnt <= 1;
      if (cnt > 1) badge.textContent = t('uiHud.prod.speedMultiplier', { count: cnt }, `${cnt}× SPEED`);
    };
    updateCatBadge('droids:combat', 'droidbay');
    updateCatBadge('droids:specialist', 'droidbay');
    updateCatBadge('vehicles:economy', 'factory');
    updateCatBadge('vehicles:combat', 'factory');
    updateCatBadge('vehicles:drone_air', 'helipad');

    const bQueue = team.buildQueue || team.queues?.building || null;
    const readyBuilding = team.readyBuilding || bQueue?.ready || null;
    const placingType = uiState?.placement?.active ? uiState.placement.type : null;
    const dQueue = team.droidQueue || team.queues?.droid || null;
    const vQueue = team.vehicleQueue || team.queues?.vehicle || null;
    const rQueue = team.researchQueue || team.queues?.research || null;

    // Update vertical tab rail queue activity meters (#132)
    if (typeof document !== 'undefined') {
      const headPct = (q: any, fallbackBuildingMax = 0): number => {
        if (fallbackBuildingMax > 0) return clamp(fallbackBuildingMax * 100, 0, 100);
        if (Array.isArray(q) && q.length > 0) {
          const item = q[0];
          const tot = item.total ?? item.buildTime ?? 10;
          const prog = item.progress ?? (item.remaining != null ? Math.max(0, tot - item.remaining) : 0);
          return Math.max(8, clamp((prog / Math.max(0.01, tot)) * 100, 0, 100));
        }
        if (q && (q.active || (Array.isArray(q.items) && q.items.length > 0))) {
          const tot = q.active?.total ?? q.total ?? 10;
          const prog = q.active?.progress ?? q.progress ?? 0;
          return Math.max(8, clamp((prog / Math.max(0.01, tot)) * 100, 0, 100));
        }
        return 0;
      };
      let maxBuildProg = 0;
      for (const cur of constructingByType.values()) {
        if (cur.maxProg > maxBuildProg) maxBuildProg = cur.maxProg;
      }
      const tabPcts: Record<string, number> = {
        structures: readyBuilding ? 100 : headPct(bQueue, maxBuildProg),
        droids: headPct(dQueue),
        vehicles: headPct(vQueue),
        research: headPct(rQueue),
      };
      // The rail's buttons are static: look them up once and write only on change.
      this._tabRail ??= Array.from(document.querySelectorAll<HTMLElement>('.build-tab'), (tabBtn) => ({
        tabBtn,
        name: tabBtn.dataset.tab || '',
        barEl: tabBtn.querySelector<HTMLElement>('.tab-progress'),
      }));
      for (const { tabBtn, name, barEl } of this._tabRail) {
        const p = tabPcts[name] ?? 0;
        const h = `${p.toFixed(1)}%`;
        const key = `tabRail:${name}`;
        if (this._domCache[key] === h) continue;
        this._domCache[key] = h;
        tabBtn.classList.toggle('has-activity', p > 0);
        if (barEl) barEl.style.height = h;
      }
    }

    const isResearchDone = (id: string): boolean => isTeamResearchDone(sim, playerTeam, team, id);

    const readQueueInfo = (
      q: any,
      defId: string,
      defaultTime: number,
      matchTrainer: string | null = null
    ): { pct: number; count: number } => {
      if (!q) return { pct: 0, count: 0 };
      if (Array.isArray(q)) {
        let count = 0;
        let firstLaneItem: any = null;
        for (const item of q) {
          const id = item.type || item.id || item;
          if (id === defId) count++;
          if (matchTrainer) {
            const tr = UNITS[id]?.trainedAt || 'factory';
            if (tr === matchTrainer && !firstLaneItem) firstLaneItem = item;
          }
        }
        let pct = 0;
        const head = matchTrainer ? firstLaneItem : q[0];
        if (head && (head.type || head.id || head) === defId) {
          const rem = head.remaining ?? head.timeLeft;
          const tot = head.total ?? head.buildTime ?? defaultTime;
          const prog = head.progress != null ? head.progress : rem != null ? Math.max(0, tot - rem) : 0;
          pct = clamp(prog / Math.max(0.01, tot), 0, 1) * 100;
        }
        return { pct, count };
      }
      const activeType = q.active?.type ?? q.type;
      let pct = 0;
      if (activeType === defId) {
        const prog = q.active?.progress ?? q.progress ?? 0;
        const tot = q.active?.total ?? q.total ?? defaultTime;
        pct = clamp(prog / Math.max(0.01, tot), 0, 1) * 100;
      }
      let count = 0;
      if (Array.isArray(q.items)) {
        count = q.items.filter((item: any) => (item.type || item) === defId).length;
      } else if (typeof q.countOf === 'function') {
        count = q.countOf(defId);
      } else if (activeType === defId) {
        count = q.count || 1;
      }
      return { pct, count };
    };

    const localFactionId = (team.faction || team.factionId || 'ironbloom') as FactionId;
    const cardRosterView = getCampaignHudRosterView(
      sim as unknown as CampaignRosterSimLike,
      playerTeam,
      localFactionId
    );
    const popUsage = typeof sim.getPopUsage === 'function' ? sim.getPopUsage(playerTeam) : null;
    const popUsedQueued = popUsage ? (popUsage.used || 0) + (popUsage.queued || 0) : 0;
    const popCap = popUsage ? (popUsage.cap ?? YARD_TIERS?.[4]?.popCap ?? 280) : (YARD_TIERS?.[4]?.popCap ?? 280);
    // With no yard the cap is 0, but the one MCV that rebuilds it stays trainable (sim rule).
    const mcvPopExempt = Boolean(sim.isMcvPopCapExempt?.(playerTeam, 'mcv'));

    const expectedWonder =
      sim.mutators?.wonders !== false &&
      (!cardRosterView.restricted || cardRosterView.itemsByTab.structures.includes('wonder'));
    if (
      this.activeTab === 'structures' &&
      this.productionGrid &&
      this._cards.has('building:wonder') !== expectedWonder
    ) {
      this._builtTab = null;
      this._rebuildTabGrid(this.activeTab);
    }

    if (this._compactLockedCats && this.productionGrid) {
      let lockSig = `${this.activeTab}:`;
      for (const entry of this._cards.values()) {
        const prereqsMet = (entry.def.prereq || []).every((p: string) => ownedTypes.has(p) || isResearchDone(p));
        lockSig += prereqsMet ? '1' : '0';
      }
      if (this._lastCatLockSig && this._lastCatLockSig !== lockSig) {
        this._lastCatLockSig = lockSig;
        this._builtTab = null;
        this._rebuildTabGrid(this.activeTab);
        this._updateProductionCards(sim, team, uiState);
        return;
      }
      this._lastCatLockSig = lockSig;
    }
    this._updateQueueState(
      localFactionId,
      ownedTypes,
      isResearchDone,
      team,
      sim,
      playerTeam,
      credits,
      popUsage,
      popUsedQueued,
      popCap,
      mcvPopExempt,
      constructingByType,
      placingType,
      readyBuilding,
      readQueueInfo,
      bQueue,
      rQueue,
      dQueue,
      vQueue
    );
  }

  private _updateQueueState(
    localFactionId: FactionId,
    ownedTypes: Set<string>,
    isResearchDone: (id: string) => boolean,
    team: Record<string, any>,
    sim: HudSimLike,
    playerTeam: number,
    credits: any,
    popUsage: any,
    popUsedQueued: any,
    popCap: any,
    mcvPopExempt: boolean,
    constructingByType: Map<string, { count: number; maxProg: number }>,
    placingType: any,
    readyBuilding: any,
    readQueueInfo: (
      q: any,
      defId: string,
      defaultTime: number,
      matchTrainer?: string | null
    ) => { pct: number; count: number },
    bQueue: any,
    rQueue: any,
    dQueue: any,
    vQueue: any
  ): void {
    for (const entry of this._cards.values()) {
      const {
        btn,
        nameEl,
        pctOverlayEl,
        pctLabelEl,
        pctBarEl,
        shortfallEl,
        shortfallTextEl,
        lockOverlayEl,
        readyTag,
        doneTag,
        popBadge,
        popCapTag,
        queueBadge,
        costEl,
        alloyEl,
        def,
        kind,
      } = entry;
      const cardShort = getDefShort(def, localFactionId);
      const prereqsMet = (def.prereq || []).every((p: string) => ownedTypes.has(p) || isResearchDone(p));
      const alloy = team.alloy ?? 0;
      const core = kind === 'unit' && def.id === 'leviathan' ? commandCoreOffer(sim, playerTeam) : null;
      const { vtx: effCost, alloy: effAlloyCost } = getEffectiveItemCost(sim, playerTeam, kind, core ?? def);
      const shortfall = computeBuildShortfall(effCost, effAlloyCost, credits, alloy);
      const affordable = !shortfall.isShort;
      const costText = `$${effCost}`;
      const alloyText = effAlloyCost > 0 ? `${effAlloyCost}A` : '';
      const popCost = kind === 'unit' ? (core?.popCost ?? def.popCost ?? 1) : 0;
      const isPopCapped = Boolean(
        popCost > 0 &&
        kind === 'unit' &&
        popUsage &&
        popUsedQueued + popCost > popCap &&
        !(mcvPopExempt && (def.id === 'mcv' || def.isMcv))
      );
      const btMult =
        typeof sim.doomsday?.getBuildTimeMult === 'function' ? sim.doomsday.getBuildTimeMult(kind, def.id) : 1;
      const effBuildTime = Math.max(0.01, def.buildTime * btMult);
      const capFailure =
        kind === 'building' && def.id === 'superweapon'
          ? (sim.doomsday?.getCatalystCapFailure?.(playerTeam, 'superweapon', { includeReadyAndQueue: true }) ?? null)
          : null;
      const isCapBlocked = Boolean(capFailure);

      let pct = 0;
      let count = 0;
      let isPlacingState = false;
      let isDone = false;

      if (kind === 'building') {
        const activeBuild = constructingByType.get(def.id);
        if (placingType === def.id || readyBuilding === def.id) {
          isPlacingState = true;
          pct = activeBuild ? clamp(activeBuild.maxProg * 100, 0, 100) : 100;
          count = activeBuild ? activeBuild.count : 0;
        } else if (activeBuild) {
          pct = clamp(activeBuild.maxProg * 100, 0, 100);
          count = activeBuild.count;
        } else {
          const info = readQueueInfo(bQueue, def.id, effBuildTime);
          pct = info.pct;
          count = info.count;
        }
      } else if (kind === 'research') {
        isDone = isResearchDone(def.id);
        if (isDone) {
          pct = 100;
        } else {
          const info = readQueueInfo(rQueue, def.id, effBuildTime);
          pct = info.pct;
          count = info.count;
        }
      } else {
        const q = def.category === 'droid' ? dQueue : vQueue;
        const trainer = def.category === 'vehicle' ? def.trainedAt || 'factory' : null;
        const info = readQueueInfo(q, def.id, effBuildTime, trainer);
        pct = info.pct;
        count = info.count;
      }

      const pctRounded = Math.round(clamp(pct, 0, 100));
      const cardState = getBuildCardState({
        kind,
        // A queued flagship keeps its progress overlay when the last Core is reserved.
        prereqsMet: prereqsMet && (core?.coreId !== null || count > 0),
        isDone,
        isPlacing: isPlacingState,
        inProgress: pct > 0 || count > 0,
        isShort: !affordable,
        isPopCapped,
      });
      const isLockedCard = cardState === 'locked';
      const isActiveCard = cardState === 'constructing' || cardState === 'training';
      const unaff = cardState === 'short';
      const stateKey = `${isLockedCard ? 1 : 0}|${isDone ? 1 : 0}|${isPlacingState ? 1 : 0}|${isActiveCard ? 1 : 0}|${isPopCapped ? 1 : 0}|${isCapBlocked ? 1 : 0}|${popCost}|${unaff ? shortfall.label : ''}|${count}|${costText}|${alloyText}|${pctRounded}|${cardShort}|${core?.coreId === null}`;
      if (entry._lastStateKey === stateKey) continue;
      entry._lastStateKey = stateKey;

      if (nameEl) writeText(nameEl, cardShort);
      if (core && entry.powerEl) {
        writeText(entry.powerEl, core.coreId === 0 ? `${def.buildTime}s` : `${def.buildTime}s · ◆1`);
      }
      writeText(costEl, costText);
      writeText(alloyEl, alloyText);

      if (btn.dataset.cardState !== cardState) btn.dataset.cardState = cardState;
      const cardReason = isDone
        ? 'done'
        : isLockedCard
          ? 'locked'
          : isPopCapped
            ? 'pop_cap'
            : isCapBlocked
              ? 'cap_blocked'
              : unaff
                ? shortfall.shortVtx > 0 && shortfall.shortAlloy > 0
                  ? 'short_credits_and_alloy'
                  : shortfall.shortAlloy > 0
                    ? 'short_alloy'
                    : 'short_credits'
                : isPlacingState
                  ? 'placing'
                  : isActiveCard
                    ? 'active'
                    : 'ready';
      if (btn.dataset.cardReason !== cardReason) btn.dataset.cardReason = cardReason;
      if (core?.coreId === null && prereqsMet) {
        btn.setAttribute('aria-description', t('uiHud.ascendance.needCore', undefined, 'Need 1 Core'));
      } else if (core?.coreId) {
        const requirement = t('uiHud.support.coreCost', undefined, '1 Singularity Core');
        btn.setAttribute('aria-description', unaff ? `${requirement} · ${shortfall.label}` : requirement);
      } else if (unaff && shortfall.label) {
        btn.setAttribute('aria-description', shortfall.label);
      } else {
        btn.removeAttribute('aria-description');
      }
      btn.disabled = isDone || isPopCapped || isCapBlocked;
      btn.setAttribute('aria-disabled', String(isLockedCard || isDone || isPopCapped || isCapBlocked));
      btn.classList.toggle('locked', isLockedCard);
      btn.classList.toggle('lk', isLockedCard);
      btn.classList.toggle('is-pop-capped', prereqsMet && !isDone && isPopCapped);
      btn.classList.toggle('is-cap-blocked', prereqsMet && !isDone && isCapBlocked);
      btn.classList.toggle('research-done', isDone);
      btn.classList.toggle('active-build', isActiveCard);
      btn.classList.toggle('ab', isActiveCard);
      btn.classList.toggle('ready-place', isPlacingState);
      btn.classList.toggle('pc', isPlacingState);
      btn.classList.toggle('na', unaff);

      costEl.classList.toggle('unaffordable', unaff && shortfall.shortVtx > 0);
      costEl.classList.toggle('is-short', unaff && shortfall.shortVtx > 0);
      alloyEl.classList.toggle('is-short', unaff && shortfall.shortAlloy > 0);

      if (kind === 'unit') {
        const localFaction =
          this._lastSim?.teams?.[this._lastSim?.localTeam ?? this._lastSim?.playerTeam ?? 0]?.faction ||
          this._activeFaction ||
          'ironbloom';
        btn.removeAttribute('title');
        if (prereqsMet && !isDone && isPopCapped) {
          btn.setAttribute(
            'aria-label',
            t(
              'uiHud.prod.unitPopCapAria',
              { name: cardShort, yard: getDefShort(BUILDINGS.yard, localFaction).toUpperCase() },
              `${cardShort} — POP CAP — UPGRADE ${getDefShort(BUILDINGS.yard, localFaction).toUpperCase()}`
            )
          );
        } else {
          btn.removeAttribute('aria-label');
        }
      }

      if (popBadge) {
        writeText(popBadge, `${formatNumber(popCost)}P`);
        popBadge.classList.toggle('is-capped', isPopCapped);
      }
      if (popCapTag) {
        popCapTag.hidden = !(prereqsMet && !isDone && isPopCapped);
      }

      pctOverlayEl.hidden = !isActiveCard;
      if (isActiveCard) {
        writeText(pctLabelEl, `${pctRounded}%`);
        pctBarEl.style.width = `${pctRounded}%`;
      }

      readyTag.hidden = !isPlacingState;
      lockOverlayEl.hidden = !isLockedCard;
      shortfallEl.hidden = !unaff;
      if (unaff) {
        writeText(shortfallTextEl, shortfall.label);
      }

      if (doneTag) doneTag.hidden = !isDone;
      // Training shows its queue (×1 and up); construction shows a count only for several sites.
      if (count > (kind === 'building' ? 1 : 0) && !isDone) {
        queueBadge.hidden = false;
        writeText(queueBadge, `×${count}`);
      } else {
        queueBadge.hidden = true;
      }
    }
  }

  _updateCursorAndModeBanner(uiState: Record<string, any>, sim: HudSimLike | null = null): void {
    const mode = uiState.mode || 'normal';
    const placing = Boolean(uiState.placement?.active);
    const cursorMode = uiState.virtualCursor?.mode ?? (placing ? 'place' : mode);
    if (this.appEl && this._domCache.cursorMode !== cursorMode) {
      this._domCache.cursorMode = cursorMode;
      this.appEl.dataset.cursor = cursorMode;
    }

    const repPressed = String(mode === 'repair');
    if (this.btnRepair && this._domCache.repPressed !== repPressed) {
      this._domCache.repPressed = repPressed;
      this.btnRepair.setAttribute('aria-pressed', repPressed);
      this.btnRepair.title = repairModeLabel();
    }
    const sellPressed = String(mode === 'sell');
    if (this.btnSell && this._domCache.sellPressed !== sellPressed) {
      this._domCache.sellPressed = sellPressed;
      this.btnSell.setAttribute('aria-pressed', sellPressed);
    }

    const MODE_ICONS: Record<string, string> = {
      placing: `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M2.5 2.5h11v11h-11zM2.5 8h11M8 2.5v11"/></svg>`,
      attackMove: `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M12.5 8a4.5 4.5 0 11-9 0 4.5 4.5 0 019 0zM8 1.5v3M8 11.5v3M1.5 8h3M11.5 8h3"/></svg>`,
      patrol: `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M3 6.5a5 5 0 019-1.5M13 3v2.5h-2.5M13 9.5a5 5 0 01-9 1.5M3 13v-2.5h2.5"/></svg>`,
      rally: `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M3.5 14V2.5M3.5 3h8l-2 2.75 2 2.75h-8"/></svg>`,
      repair: `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M10.5 2a3.5 3.5 0 00-3.2 4.9L2 12.2 3.8 14l5.3-5.3A3.5 3.5 0 0014 5.5l-2.2 2.2-2-.5-.5-2L11.5 3"/></svg>`,
      sell: `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M8 2v12M11 4.5H6.5a2 2 0 000 4h3a2 2 0 010 4H5"/></svg>`,
      recon: `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M8 8l4-4M8 13.5A5.5 5.5 0 112.5 8M8 10.5A2.5 2.5 0 115.5 8"/></svg>`,
      emp_shockwave: `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M9 1L3 9h4l-1 6 6-8H8z"/></svg>`,
      catalyst: `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M8 1.5v3M8 11.5v3M1.5 8h3M11.5 8h3M3.4 3.4l2.1 2.1M10.5 10.5l2.1 2.1M12.6 3.4l-2.1 2.1M5.5 10.5l-2.1 2.1"/></svg>`,
    };

    let blockedShortLabel = '';
    if (this.modeBanner && this.modeBannerText) {
      let bannerText: string | null = null;
      let modeTone = 'cyan';
      let modeIconKey = 'placing';
      if (placing) {
        modeTone = uiState.placement.valid === false ? 'vermilion' : 'lime';
        modeIconKey = 'placing';
        const localTeam = sim?.localTeam ?? sim?.playerTeam ?? 0;
        const localFaction = sim?.teams?.[localTeam]?.faction || 'ironbloom';
        const bDef = (BUILDINGS as Record<string, HudEntityDef>)[uiState.placement.type];
        const bName = getDefName(bDef, localFaction) || uiState.placement.type;
        const bShort = getDefShort(bDef, localFaction) || bName;
        if (!uiState.placement.valid && typeof sim?.getPlacementFailureReason === 'function') {
          const reason = String(
            sim.getPlacementFailureReason(
              localTeam,
              uiState.placement.type,
              uiState.placement.tx,
              uiState.placement.tz
            ) ?? ''
          );
          const SHORT_TAG: Record<string, string> = {
            OUT_OF_INFLUENCE: t('uiHud.place.blockedOutOfRange', undefined, 'BLOCKED · OUT OF RANGE'),
            BLOCKED_BY_PROP: t('uiHud.place.blockedProp', undefined, 'BLOCKED · CLEAR PROP'),
            BLOCKED_EXIT_ZONE: t('uiHud.place.blockedExit', undefined, 'BLOCKED · EXIT CLEARANCE'),
            BLOCKED_TERRAIN: t('uiHud.place.blockedTerrain', undefined, 'BLOCKED · TERRAIN'),
            BLOCKED_ENTITY: t('uiHud.place.blockedEntity', undefined, 'BLOCKED · OBSTRUCTED'),
            BUILDING_CAP: t('uiHud.place.blockedCap', undefined, 'BLOCKED · STRUCTURE CAP'),
            YARD_CAP: t('uiHud.place.blockedYardCap', undefined, 'BLOCKED · MAX YARDS'),
            ZERO_BASE_MODE: t('uiHud.place.blockedNoBase', undefined, 'BLOCKED · NO BASE'),
          };
          blockedShortLabel = SHORT_TAG[reason] || t('uiHud.place.blockedInvalid', undefined, 'BLOCKED · INVALID');
        }
        bannerText = bDef?.continuousPlace
          ? t('uiHud.mode.paintStructure', { name: bShort }, `PAINT · ${bShort}`)
          : t('uiHud.mode.placingStructure', { name: bShort }, `PLACING · ${bShort}`);
      } else if (mode === 'attackMove') {
        bannerText = t('uiHud.mode.attackMove', undefined, 'ATTACK-MOVE TARGET');
        modeTone = 'vermilion';
        modeIconKey = 'attackMove';
      } else if (mode === 'patrol') {
        bannerText = t('uiHud.mode.patrol', undefined, 'PATROL WAYPOINT TARGET');
        modeTone = 'cyan';
        modeIconKey = 'patrol';
      } else if (mode === 'emp_shockwave') {
        const lf = sim?.teams?.[sim?.localTeam ?? sim?.playerTeam ?? 0]?.faction || this._activeFaction || 'ironbloom';
        const pName = getDefName(POWERS.emp_shockwave, lf).toUpperCase();
        bannerText = t('uiHud.mode.powerTarget', { name: pName }, `${pName} TARGET`);
        modeTone = 'orchid';
        modeIconKey = 'emp_shockwave';
      } else if (mode === 'recon') {
        const lf = sim?.teams?.[sim?.localTeam ?? sim?.playerTeam ?? 0]?.faction || this._activeFaction || 'ironbloom';
        const pName = getDefName(POWERS.recon_sweep, lf).toUpperCase();
        bannerText = t('uiHud.mode.reconTarget', { name: pName }, `${pName} TARGET SECTOR`);
        modeTone = 'cyan';
        modeIconKey = 'recon';
      } else if (mode === 'catalyst') {
        const lf = sim?.teams?.[sim?.localTeam ?? sim?.playerTeam ?? 0]?.faction || this._activeFaction || 'ironbloom';
        const pName = getDefName(POWERS.catalyst_strike, lf).toUpperCase();
        bannerText = t('uiHud.mode.powerTarget', { name: pName }, `${pName} TARGET`);
        modeTone = 'vermilion';
        modeIconKey = 'catalyst';
      } else if (mode === 'dropBunker') {
        bannerText = t('uiHud.mode.dropBunker', undefined, 'ORBITAL DROP-BUNKER TARGET');
        modeTone = 'cyan';
        modeIconKey = 'placing';
      } else if (mode === 'skyDrop') {
        bannerText = t('uiHud.mode.skyDrop', undefined, 'SKYDROP REINFORCEMENT TARGET');
        modeTone = 'cyan';
        modeIconKey = 'recon';
      } else if (mode === 'airlift') {
        bannerText = t('uiHud.airlift.dropZone', undefined, 'DROP ZONE');
        modeTone = 'amber';
        modeIconKey = 'rally';
      } else if (mode === 'rally') {
        bannerText = t('uiHud.mode.rally', undefined, 'RALLY POINT');
        modeTone = 'cyan';
        modeIconKey = 'rally';
      } else if (mode === 'repair') {
        bannerText = repairModeLabel();
        modeTone = 'lime';
        modeIconKey = 'repair';
      } else if (mode === 'sell') {
        bannerText = t('uiHud.mode.sell', undefined, 'SELL STRUCTURE');
        modeTone = 'amber';
        modeIconKey = 'sell';
      }

      if (bannerText) {
        this._setHidden('modeBanner', this.modeBanner, false);
        this._setText('modeBannerText', this.modeBannerText, bannerText);
        if (this.modeBanner.dataset.modeTone !== modeTone) {
          this.modeBanner.dataset.modeTone = modeTone;
        }
        if (this.modeBannerIconEl && this._domCache.modeIcon !== modeIconKey) {
          this._domCache.modeIcon = modeIconKey;
          this.modeBanner.dataset.modeIcon = modeIconKey;
          this.modeBannerIconEl.innerHTML = MODE_ICONS[modeIconKey] || '';
        }
      } else {
        this._setHidden('modeBanner', this.modeBanner, true);
      }
    }

    if (this.placementTagEl) {
      this._setHidden('placementTag', this.placementTagEl, !placing);
      if (placing) {
        const isValid = Boolean(uiState.placement?.valid);
        // The check and cross glyphs back up the green and red in the colour-vision modes only.
        const glyphs = getActiveColorblindMode() !== 'normal';
        const blockedText = blockedShortLabel || t('uiHud.place.blockedInvalid', undefined, 'BLOCKED · INVALID');
        const validGround = t('uiHud.place.validGround', undefined, 'VALID GROUND');
        const tagText = isValid
          ? validGround === 'VALID GROUND'
            ? `${glyphs ? '✓ ' : ''}VALID GROUND`
            : `${glyphs ? '✓ ' : ''}${validGround}`
          : glyphs
            ? `✕ ${blockedText}`
            : blockedText;
        if (this.placementTagEl.dataset.valid !== String(isValid)) this.placementTagEl.dataset.valid = String(isValid);
        this._setText('placeTagText', this.placementTagEl, tagText);
        const px = uiState.virtualCursor?.active ? Number(uiState.virtualCursor.x || 0) : this._pointerX;
        const py = uiState.virtualCursor?.active ? Number(uiState.virtualCursor.y || 0) : this._pointerY;
        const vw = typeof window !== 'undefined' ? window.innerWidth : 1440;
        const vh = typeof window !== 'undefined' ? window.innerHeight : 900;
        const tagZoom = getActiveUiScale();
        const tx = clamp(Math.round(px + 18), 16, Math.max(16, vw - Math.round(190 * tagZoom)));
        const ty = clamp(Math.round(py + 18), Math.round(68 * tagZoom), Math.max(68, vh - Math.round(40 * tagZoom)));
        this.placementTagEl.style.transform = `translate3d(${Math.round(tx / tagZoom)}px, ${Math.round(ty / tagZoom)}px, 0)`;
      }
    }
  }

  _hideOrFallbackInspector(sim: HudSimLike, uiState: Record<string, any>, clearMapObjKey: boolean): void {
    if (uiState.selectedMapObject) {
      this._renderMapObjectInspector(sim, uiState);
      return;
    }
    this._setHidden('inspCardHidden', this.inspectorCard, true);
    this._lastInspectorKey = '';
    this._lastSquadKey = '';
    this._lastStatsKey = '';
    this._lastExpKey = '';
    this._expActionHandlers.clear();
    if (clearMapObjKey) this._lastMapObjKey = '';
  }

  _updateInspector(sim: HudSimLike, uiState: Record<string, any>): void {
    const ids: number[] = uiState.selectedIds || [];
    if (!ids.length) {
      this._hideOrFallbackInspector(sim, uiState, true);
      return;
    }

    const playerTeam = sim.localTeam ?? sim.playerTeam ?? 0;
    const isObserver = this.readOnlyMode || playerTeam < 0;
    const ignoreFog = Boolean(uiState.ignoreFog) || isObserver;
    const fogObj = !ignoreFog && playerTeam >= 0 ? (sim.getTeamFog?.(playerTeam) ?? sim.fog) : null;

    const { selectedUnits, selectedBuildings: rawSelectedBuildings } = collectSelectedAliveEntities(
      sim,
      ids,
      this._inspectorSelectedSet
    );
    let selectedBuildings = rawSelectedBuildings;
    if (!ignoreFog && fogObj && playerTeam >= 0) {
      const visSim = sim as unknown as VisibilitySimLike;
      const filtered: Array<Record<string, any>> = [];
      const seenBldgIds = new Set<number>();
      const pushGhostById = (id: number): void => {
        const ghost = getRememberedEnemyBuildingById(sim, id, playerTeam, fogObj);
        if (!ghost) return;
        filtered.push({
          id: ghost.id,
          kind: 'building',
          team: ghost.team,
          type: ghost.type,
          faction: ghost.faction,
          tx: ghost.tx,
          tz: ghost.tz,
          w: ghost.w,
          h: ghost.h,
          x: ghost.x,
          y: ghost.y,
          z: ghost.z,
          buildProgress: ghost.buildProgress,
          yardTier: ghost.yardTier,
          wallTier: ghost.wallTier,
          wallMask: ghost.wallMask,
          gateOpen: ghost.gateOpen,
          wonderStage: ghost.wonderStage,
          _isFogGhost: true,
        });
        seenBldgIds.add(ghost.id);
      };
      for (let i = 0; i < rawSelectedBuildings.length; i++) {
        const b = rawSelectedBuildings[i];
        if (!this._isEnemyTeam(sim, playerTeam, b.team)) {
          filtered.push(b);
          seenBldgIds.add(b.id);
          continue;
        }
        const liveVis =
          !isEnemySleeperHiddenToViewer(b as unknown as VisibilityBuildingLike, visSim, playerTeam, false) &&
          buildingFootprintVisible(fogObj, b);
        if (liveVis) {
          filtered.push(b);
          seenBldgIds.add(b.id);
          continue;
        }
        pushGhostById(b.id);
      }
      if (selectedUnits.length === 0) {
        for (let i = 0; i < ids.length; i++) {
          const id = ids[i];
          if (seenBldgIds.has(id)) continue;
          pushGhostById(id);
        }
      }
      selectedBuildings = filtered;
    }

    const entities = selectedUnits.length > 0 ? selectedUnits : selectedBuildings;
    if (!entities.length) {
      this._hideOrFallbackInspector(sim, uiState, false);
      return;
    }

    if (this.inspectorCard) {
      this._setHidden('inspCardHidden', this.inspectorCard, false);
      if (this._domCache.inspMapObjCls !== false) {
        this._domCache.inspMapObjCls = false;
        this.inspectorCard.classList.remove('is-map-object');
      }
    }
    this._lastMapObjKey = '';
    this._setHidden('inspHpRowHidden', this.inspectorHpRow, false);
    this._setText('inspHpLabel', this.inspectorHpLabel, t('uiHud.info.stat.hp', undefined, 'HP'));
    if (this.inspectorEmblem && this._domCache.inspEmblemBorder !== '') {
      this._domCache.inspEmblemBorder = '';
      this.inspectorEmblem.style.borderColor = '';
      this.inspectorEmblem.style.color = '';
    }
    if (this.inspectorHint && this._domCache.inspHintBrief !== false) {
      this._domCache.inspHintBrief = false;
      this.inspectorHint.classList.remove('is-map-brief');
    }
    const primary = entities[0];
    const isBuilding = selectedUnits.length === 0;
    const def = (
      isBuilding
        ? (BUILDINGS as Record<string, HudEntityDef>)[primary.type]
        : (UNITS as Record<string, HudEntityDef>)[primary.type]
    ) as HudEntityDef | undefined;
    const multi = entities.length > 1;

    const legend = !multi && !isBuilding ? sim.legends?.owner(Number(primary.id)) : undefined;
    const actor = !multi ? campaignFieldIdentity(sim.campaignRuntime, primary) : undefined;
    const emblemKey = legend ? 'legend_' + legend.faction : multi && selectedUnits.length > 1 ? 'squad' : primary.type;
    if (this._lastInspectorKey !== emblemKey && this.inspectorEmblem) {
      this._lastInspectorKey = emblemKey;
      this.inspectorEmblem.innerHTML = legend
        ? portrait(legend.faction)
        : emblemKey === 'squad'
          ? EMBLEM_SVGS.squad || ''
          : getEntityIconHtml(emblemKey, this._factionIcons) || EMBLEM_SVGS.squad;
    }

    const isOwn = !isObserver && primary.team === playerTeam;
    const isEnemy = !isObserver && this._isEnemyTeam(sim, playerTeam, primary.team);
    const isGhostBuilding = Boolean(isBuilding && primary._isFogGhost);
    const ownerTeam = sim.teams?.[primary.team];
    const ownerCallsign = (ownerTeam?.name || `P${primary.team + 1}`).trim();
    const ownerFactionIdRaw = (ownerTeam?.faction || 'ai') as FactionId;
    const ownerFactionFallback = FACTIONS[ownerFactionIdRaw]?.shortName || (ownerTeam?.faction || 'AI').toUpperCase();
    const ownerFaction = FACTIONS[ownerFactionIdRaw]
      ? getLocalizedFactionShort(ownerFactionIdRaw, ownerFactionFallback)
      : ownerFactionFallback;
    const ownerColorHex = this._getTeamColorHex(sim, primary.team);

    const baseNonOwnSub = isEnemy
      ? t(
          'uiHud.inspector.hostileOwner',
          { player: primary.team + 1, faction: ownerFaction },
          `HOSTILE · P${primary.team + 1} ${ownerFaction}`
        )
      : t(
          'uiHud.inspector.allyOwner',
          { player: primary.team + 1, faction: ownerFaction },
          `ALLY · P${primary.team + 1} ${ownerFaction}`
        );
    const nonOwnSub = isGhostBuilding
      ? `${baseNonOwnSub} · ${t('uiHud.inspector.lastSeen', undefined, 'LAST SEEN')}`
      : baseNonOwnSub;

    if (multi) {
      const groupKind = isBuilding
        ? t('uiHud.inspector.structures', undefined, 'STRUCTURES')
        : t('uiHud.inspector.combatSquad', undefined, 'COMBAT SQUAD');
      this._setText(
        'inspName',
        this.inspectorName,
        t(
          'uiHud.inspector.multiTitle',
          { count: entities.length, kind: groupKind },
          `${entities.length} × ${groupKind}`
        )
      );
      this._setText(
        'inspSub',
        this.inspectorSub,
        isObserver
          ? `${ownerCallsign} · ${ownerFaction}`
          : isOwn
            ? t('uiHud.inspector.groupSelection', undefined, 'GROUP SELECTION')
            : nonOwnSub
      );
    } else {
      const name = legend
        ? LEGENDS[legend.faction].name
        : actor?.name || getDefName(def, actor?.faction ?? ownerTeam?.faction) || primary.type;
      this._setText('inspName', this.inspectorName, name.toUpperCase());
      this._setText(
        'inspSub',
        this.inspectorSub,
        isObserver
          ? `${ownerCallsign} · ${this._formatEntityState(primary, isBuilding)}`
          : isOwn
            ? this._formatEntityState(primary, isBuilding)
            : nonOwnSub
      );
    }
    const { ownerFactionId, hasEngineer } = this._updateInspectorVitals(
      isObserver,
      ownerColorHex,
      isOwn,
      isEnemy,
      isGhostBuilding,
      entities,
      def,
      isBuilding,
      multi,
      primary,
      playerTeam,
      uiState,
      sim,
      ownerTeam,
      selectedUnits
    );
    const { teamFaction, finishedOwnBuildings, selectedYard, inspectorRosterView } = this._updateInspectorOrders(
      multi,
      sim,
      entities,
      isBuilding,
      primary,
      isOwn,
      playerTeam,
      ownerFactionId,
      legend,
      actor,
      hasEngineer,
      selectedUnits,
      selectedBuildings,
      uiState
    );
    this._updateExpansionActions(
      isGhostBuilding,
      sim,
      uiState,
      playerTeam,
      teamFaction,
      isOwn,
      selectedUnits,
      finishedOwnBuildings,
      multi,
      primary,
      selectedYard,
      inspectorRosterView
    );

    if (this.inspectorActionsEl) {
      if (this.readOnlyMode) {
        this.inspectorActionsEl.hidden = true;
      } else {
        const hasStaticAction = Boolean(
          (this.cmdAttackMove && !this.cmdAttackMove.hidden) ||
          (this.cmdPatrol && !this.cmdPatrol.hidden) ||
          (this.cmdStop && !this.cmdStop.hidden) ||
          (this.cmdPackYard && !this.cmdPackYard.hidden) ||
          (this.cmdDeployMcv && !this.cmdDeployMcv.hidden) ||
          (this.stanceGroup && !this.stanceGroup.hidden) ||
          (this.cmdReturn && !this.cmdReturn.hidden) ||
          (this.cmdRally && !this.cmdRally.hidden) ||
          (this.cmdPowerToggle && !this.cmdPowerToggle.hidden) ||
          (this.cmdRepair && !this.cmdRepair.hidden) ||
          (this.cmdSell && !this.cmdSell.hidden) ||
          (this.cmdCancelConstruction && !this.cmdCancelConstruction.hidden)
        );
        const hasDynamicAction = Boolean(this._expActionsEl && this._expActionsEl.childElementCount > 0);
        this.inspectorActionsEl.hidden = !(hasStaticAction || hasDynamicAction);
      }
    }
  }

  private _renderLaunchActions(
    activeLaunchpadCtrl: ReturnType<HUDController['_resolveStructureActions']>['launchpadCtrl'],
    formatRequiresResources: (vtx: number, alloy: number) => string,
    formatLaunchpadProgress: (ctrl: { stage: string; missionPhase: string; pct: number }) => string
  ): void {
    if (!this._expActionsEl) return;

    if (activeLaunchpadCtrl) {
      if (activeLaunchpadCtrl.flightCount > 0) {
        const reuseBadge = document.createElement('span');
        reuseBadge.className = 'badge yard-max-badge';
        reuseBadge.textContent = t(
          'uiHud.launchpad.flightProven',
          { count: activeLaunchpadCtrl.flightCount },
          `FLIGHT-PROVEN ×${activeLaunchpadCtrl.flightCount}`
        );
        this._expActionsEl.appendChild(reuseBadge);
      }
      if (activeLaunchpadCtrl.stage === 'empty') {
        const bt = document.createElement('button');
        bt.type = 'button';
        bt.className = 'comic-btn cmd-btn yard-upgrade-btn';
        const titleSp = document.createElement('span');
        titleSp.className = 'yard-upg-title';
        titleSp.textContent = t(
          'uiHud.launchpad.buildStack',
          { sec: LAUNCHPAD_CONFIG.rocketTime },
          `BUILD STARSHIP STACK (${LAUNCHPAD_CONFIG.rocketTime}s)`
        );
        const costSp = document.createElement('span');
        costSp.className = 'yard-upg-cost';
        costSp.textContent = t(
          'uiHud.launchpad.buildStackCost',
          { vtx: activeLaunchpadCtrl.cost, alloy: activeLaunchpadCtrl.alloy },
          `$${activeLaunchpadCtrl.cost} · ${activeLaunchpadCtrl.alloy} ALY · REUSABLE`
        );
        bt.append(titleSp, costSp);
        bt.disabled = !activeLaunchpadCtrl.canAfford;
        bt.title = activeLaunchpadCtrl.canAfford
          ? t(
              'uiHud.launchpad.buildStackTooltip',
              undefined,
              'Construct permanent Super Heavy + Starship stack with Mechazilla recovery'
            )
          : formatRequiresResources(activeLaunchpadCtrl.cost, activeLaunchpadCtrl.alloy);
        bt.addEventListener(
          'click',
          () => this.cb.onLaunchpadAction?.(activeLaunchpadCtrl.buildingId, 'build_rocket'),
          listenerOptions(this)
        );
        this._expActionsEl.appendChild(bt);
      } else if (
        activeLaunchpadCtrl.stage === 'building_rocket' ||
        activeLaunchpadCtrl.stage === 'building_sat' ||
        activeLaunchpadCtrl.stage === 'launching'
      ) {
        const { wrap, statusBox, lbl, fill } = this._createUpgradeProgressBox(
          formatLaunchpadProgress(activeLaunchpadCtrl),
          activeLaunchpadCtrl.pct
        );
        wrap.appendChild(statusBox);
        this._expActionsEl.appendChild(wrap);
        this._launchpadProgLabelEl = lbl;
        this._launchpadProgFillEl = fill;
      } else if (activeLaunchpadCtrl.stage === 'rocket_ready') {
        const bt = document.createElement('button');
        bt.type = 'button';
        bt.className = 'comic-btn cmd-btn yard-upgrade-btn';
        const titleSp = document.createElement('span');
        titleSp.className = 'yard-upg-title';
        titleSp.textContent = t(
          'uiHud.launchpad.buildSats',
          { count: LAUNCHPAD_CONFIG.satCount, sec: LAUNCHPAD_CONFIG.satTime },
          `BUILD ${LAUNCHPAD_CONFIG.satCount} STARSHIELD SATS (${LAUNCHPAD_CONFIG.satTime}s)`
        );
        const costSp = document.createElement('span');
        costSp.className = 'yard-upg-cost';
        costSp.textContent = t(
          'uiHud.launchpad.costVtxAlloy',
          { vtx: activeLaunchpadCtrl.cost, alloy: activeLaunchpadCtrl.alloy },
          `$${activeLaunchpadCtrl.cost} · ${activeLaunchpadCtrl.alloy} ALY`
        );
        bt.append(titleSp, costSp);
        bt.disabled = !activeLaunchpadCtrl.canAfford;
        bt.title = activeLaunchpadCtrl.canAfford
          ? t(
              'uiHud.launchpad.buildSatsTooltip',
              { count: LAUNCHPAD_CONFIG.satCount },
              `Load ${LAUNCHPAD_CONFIG.satCount} Starshield recon satellites into Starship payload bay`
            )
          : formatRequiresResources(activeLaunchpadCtrl.cost, activeLaunchpadCtrl.alloy);
        bt.addEventListener(
          'click',
          () => this.cb.onLaunchpadAction?.(activeLaunchpadCtrl.buildingId, 'build_sat'),
          listenerOptions(this)
        );
        this._expActionsEl.appendChild(bt);
      } else if (activeLaunchpadCtrl.stage === 'ready_to_launch') {
        const bt = document.createElement('button');
        bt.type = 'button';
        bt.className = 'comic-btn cmd-btn yard-upgrade-btn';
        const titleSp = document.createElement('span');
        titleSp.className = 'yard-upg-title';
        titleSp.textContent = t('uiHud.launchpad.launchTitle', undefined, 'LAUNCH STARSHIP');
        const costSp = document.createElement('span');
        costSp.className = 'yard-upg-cost';
        costSp.textContent =
          activeLaunchpadCtrl.cost === 0 && activeLaunchpadCtrl.alloy === 0
            ? t(
                'uiHud.launchpad.freeLaunchPasses',
                { passes: LAUNCHPAD_CONFIG.maxPasses },
                `FREE LAUNCH · ${LAUNCHPAD_CONFIG.maxPasses} PASSES`
              )
            : t(
                'uiHud.launchpad.launchCostPasses',
                {
                  vtx: activeLaunchpadCtrl.cost,
                  alloy: activeLaunchpadCtrl.alloy,
                  passes: LAUNCHPAD_CONFIG.maxPasses,
                },
                `$${activeLaunchpadCtrl.cost} · ${activeLaunchpadCtrl.alloy} ALY · ${LAUNCHPAD_CONFIG.maxPasses} PASSES`
              );
        bt.append(titleSp, costSp);
        bt.disabled = !activeLaunchpadCtrl.canAfford;
        bt.title = activeLaunchpadCtrl.canAfford
          ? t(
              'uiHud.launchpad.launchTooltip',
              undefined,
              'Launch Starship into LEO to deploy Starshield and catch both stages via Mechazilla'
            )
          : formatRequiresResources(activeLaunchpadCtrl.cost, activeLaunchpadCtrl.alloy);
        bt.addEventListener(
          'click',
          () => this.cb.onLaunchpadAction?.(activeLaunchpadCtrl.buildingId, 'launch'),
          listenerOptions(this)
        );
        this._expActionsEl.appendChild(bt);
      }
    }
  }

  private _renderSiloAndFacilityActions(
    activeSiloCtrl: ReturnType<HUDController['_resolveStructureActions']>['siloCtrl'],
    formatRequiresResources: (vtx: number, alloy: number) => string,
    activeFacilityCtrl: ReturnType<HUDController['_resolveStructureActions']>['facilityCtrl']
  ): void {
    if (!this._expActionsEl) return;

    if (activeSiloCtrl) {
      const capLabel = activeSiloCtrl.isAlloy
        ? t('uiHud.upgrade.siloCapAlloy', undefined, '+10K ALY')
        : t('uiHud.upgrade.siloCapVtx', undefined, '+10K VTX');
      if (activeSiloCtrl.mode === 'idle') {
        const capDesc = activeSiloCtrl.isAlloy
          ? t('uiHud.upgrade.siloCapDescAlloy', { amount: formatInteger(10000) }, '+10,000 Alloy')
          : t('uiHud.upgrade.siloCapDescVtx', { amount: formatInteger(10000) }, '+10,000 VTX');
        this._appendTierUpgradeControl(this._expActionsEl, {
          mode: 'idle',
          titleText: t('uiHud.upgrade.siloTitle', undefined, 'UPGRADE: TIER 2 STORAGE'),
          costText: t(
            'uiHud.upgrade.siloCost',
            { vtx: activeSiloCtrl.effCost, alloy: activeSiloCtrl.effAlloy, cap: capLabel },
            `$${activeSiloCtrl.effCost} · ${activeSiloCtrl.effAlloy} ALY → ${capLabel}`
          ),
          disabled: !activeSiloCtrl.canAfford,
          tooltip: activeSiloCtrl.canAfford
            ? t('uiHud.upgrade.siloTooltip', { capDesc }, `Upgrade to Tier 2 (${capDesc} capacity, +30% HP)`)
            : formatRequiresResources(activeSiloCtrl.effCost, activeSiloCtrl.effAlloy),
          onClick: () => this.cb.onUpgradeSilo?.(activeSiloCtrl.buildingId),
        });
      } else if (activeSiloCtrl.mode === 'upgrading') {
        this._appendTierUpgradeControl(this._expActionsEl, {
          mode: 'upgrading',
          labelText: t(
            'uiHud.upgrade.upgradingTier',
            { tier: 2, pct: activeSiloCtrl.pct },
            `UPGRADING T2 · ${activeSiloCtrl.pct}%`
          ),
          pct: activeSiloCtrl.pct,
          cancelTooltip: t(
            'uiHud.upgrade.cancelSiloTooltip',
            undefined,
            'Cancel Tier 2 storage upgrade and refund resources'
          ),
          onCancel: () => this.cb.onCancelSiloUpgrade?.(activeSiloCtrl.buildingId),
        });
      } else if (activeSiloCtrl.mode === 'max') {
        this._appendTierUpgradeControl(this._expActionsEl, {
          mode: 'max',
          badgeText: t('uiHud.upgrade.siloMaxBadge', { cap: capLabel }, `MAX TIER · T2 (${capLabel})`),
        });
      }
    }
    if (activeFacilityCtrl) {
      if (activeFacilityCtrl.mode === 'idle') {
        const unitLbl = activeFacilityCtrl.isRefinery
          ? t('uiHud.upgrade.unitVtxPerSec', undefined, 'VTX/s')
          : t('uiHud.upgrade.unitAlyPerSec', undefined, 'ALY/s');
        const reqNames = activeFacilityCtrl.missingReqs.join(', ');
        this._appendTierUpgradeControl(this._expActionsEl, {
          mode: 'idle',
          titleText: t(
            'uiHud.upgrade.facilityTitle',
            { tier: activeFacilityCtrl.nextTier, name: activeFacilityCtrl.tierName.toUpperCase() },
            `UPGRADE T${activeFacilityCtrl.nextTier}: ${activeFacilityCtrl.tierName.toUpperCase()}`
          ),
          costText: activeFacilityCtrl.hasPrereq
            ? t(
                'uiHud.upgrade.facilityCost',
                {
                  vtx: activeFacilityCtrl.effCost,
                  alloy: activeFacilityCtrl.effAlloy,
                  rate: activeFacilityCtrl.processRate,
                  unit: unitLbl,
                },
                `$${activeFacilityCtrl.effCost} · ${activeFacilityCtrl.effAlloy} ALY → ${activeFacilityCtrl.processRate} ${unitLbl}`
              )
            : t('uiHud.upgrade.requiresPrereq', { reqs: reqNames.toUpperCase() }, `REQUIRES ${reqNames.toUpperCase()}`),
          disabled: !activeFacilityCtrl.canAfford,
          tooltip: !activeFacilityCtrl.hasPrereq
            ? t(
                'uiHud.upgrade.facilityPrereqTooltip',
                { reqs: reqNames, tier: activeFacilityCtrl.nextTier, name: activeFacilityCtrl.tierName },
                `Requires ${reqNames} to unlock Tier ${activeFacilityCtrl.nextTier} (${activeFacilityCtrl.tierName})`
              )
            : activeFacilityCtrl.canAfford
              ? t(
                  'uiHud.upgrade.facilityTooltip',
                  {
                    tier: activeFacilityCtrl.nextTier,
                    name: activeFacilityCtrl.tierName,
                    rate: activeFacilityCtrl.processRate,
                    unit: unitLbl,
                    hopper: activeFacilityCtrl.rawCap,
                    power: activeFacilityCtrl.powerDelta,
                    hpPct: Math.round(activeFacilityCtrl.hpBonus * 100),
                  },
                  `Upgrade to T${activeFacilityCtrl.nextTier} ${activeFacilityCtrl.tierName} (${activeFacilityCtrl.processRate} ${unitLbl}, ${activeFacilityCtrl.rawCap} hopper, ${activeFacilityCtrl.powerDelta} Power, +${Math.round(activeFacilityCtrl.hpBonus * 100)}% HP)`
                )
              : formatRequiresResources(activeFacilityCtrl.effCost, activeFacilityCtrl.effAlloy),
          onClick: () => this.cb.onUpgradeFacility?.(activeFacilityCtrl.buildingId),
        });
      } else if (activeFacilityCtrl.mode === 'upgrading') {
        this._appendTierUpgradeControl(this._expActionsEl, {
          mode: 'upgrading',
          labelText: t(
            'uiHud.upgrade.upgradingTier',
            { tier: activeFacilityCtrl.upgradingTier, pct: activeFacilityCtrl.pct },
            `UPGRADING T${activeFacilityCtrl.upgradingTier} · ${activeFacilityCtrl.pct}%`
          ),
          pct: activeFacilityCtrl.pct,
          cancelTooltip: t(
            'uiHud.upgrade.cancelFacilityTooltip',
            { tier: activeFacilityCtrl.upgradingTier },
            `Cancel Tier ${activeFacilityCtrl.upgradingTier} facility upgrade and refund resources`
          ),
          onCancel: () => this.cb.onCancelFacilityUpgrade?.(activeFacilityCtrl.buildingId),
        });
      } else if (activeFacilityCtrl.mode === 'max') {
        const unitLbl = activeFacilityCtrl.isRefinery
          ? t('uiHud.upgrade.unitVtxPerSec', undefined, 'VTX/s')
          : t('uiHud.upgrade.unitAlyPerSec', undefined, 'ALY/s');
        this._appendTierUpgradeControl(this._expActionsEl, {
          mode: 'max',
          badgeText: t(
            'uiHud.upgrade.facilityMaxBadge',
            { rate: activeFacilityCtrl.processRate, unit: unitLbl },
            `MAX TIER · T3 (${activeFacilityCtrl.processRate} ${unitLbl})`
          ),
        });
      }
    }
  }

  private _renderYardActions(
    activeYardCtrl: ReturnType<HUDController['_resolveStructureActions']>['yardCtrl'],
    teamFaction: any,
    formatRequiresResources: (vtx: number, alloy: number) => string,
    sim: HudSimLike,
    playerTeam: number
  ): void {
    if (!this._expActionsEl) return;

    if (activeYardCtrl) {
      if (activeYardCtrl.mode === 'idle') {
        const mcvName = getDefName(UNITS.mcv, teamFaction);
        this._appendTierUpgradeControl(this._expActionsEl, {
          mode: 'idle',
          titleText: t(
            'uiHud.upgrade.yardTitle',
            { name: activeYardCtrl.tierDef.name.toUpperCase() },
            `UPGRADE: ${activeYardCtrl.tierDef.name.toUpperCase()}`
          ),
          costText: t(
            'uiHud.upgrade.yardCost',
            { vtx: activeYardCtrl.effCost, alloy: activeYardCtrl.effAlloy, pop: activeYardCtrl.tierDef.popCap },
            `$${activeYardCtrl.effCost} · ${activeYardCtrl.effAlloy} ALY → ${activeYardCtrl.tierDef.popCap} POP`
          ),
          disabled: !activeYardCtrl.canAfford,
          tooltip: activeYardCtrl.packing
            ? t('uiHud.upgrade.yardPackingBlocked', { mcv: mcvName }, `Cannot upgrade while packing into ${mcvName}`)
            : activeYardCtrl.canAfford
              ? t(
                  'uiHud.upgrade.yardTooltip',
                  { name: activeYardCtrl.tierDef.name, pop: activeYardCtrl.tierDef.popCap },
                  `Upgrade to ${activeYardCtrl.tierDef.name} (${activeYardCtrl.tierDef.popCap} POP Cap)`
                )
              : formatRequiresResources(activeYardCtrl.effCost, activeYardCtrl.effAlloy),
          onClick: () => this.cb.onUpgradeYard?.(activeYardCtrl.yardId),
        });
      } else if (activeYardCtrl.mode === 'upgrading') {
        const yardName = getDefName(BUILDINGS.yard, teamFaction);
        this._appendTierUpgradeControl(this._expActionsEl, {
          mode: 'upgrading',
          labelText: t(
            'uiHud.upgrade.upgradingTier',
            { tier: activeYardCtrl.upgradingTier, pct: activeYardCtrl.pct },
            `UPGRADING T${activeYardCtrl.upgradingTier} · ${activeYardCtrl.pct}%`
          ),
          pct: activeYardCtrl.pct,
          cancelTooltip: t(
            'uiHud.upgrade.cancelYardTooltip',
            { yard: yardName },
            `Cancel ${yardName} upgrade and refund resources`
          ),
          onCancel: () => this.cb.onCancelYardUpgrade?.(activeYardCtrl.yardId),
        });
      } else if (activeYardCtrl.mode === 'max') {
        const maxTierPop = yardCapacity(sim.buildings ?? [], playerTeam) || YARD_TIERS[4].popCap;
        const maxTierName = getYardTierName(4, teamFaction).toUpperCase();
        this._appendTierUpgradeControl(this._expActionsEl, {
          mode: 'max',
          badgeText: t(
            'uiHud.upgrade.yardMaxBadge',
            { name: maxTierName, pop: maxTierPop },
            `MAX TIER · ${maxTierName} (${maxTierPop} POP)`
          ),
        });
      }
    }
  }

  private _resolveStructureActions(
    selectedYard: { [x: string]: any } | null,
    inspectorRosterView: CampaignHudRosterView,
    teamFaction: any,
    sim: HudSimLike,
    playerTeam: number,
    finishedOwnBuildings: { [x: string]: any }[]
  ) {
    // Construction Yard Tier Upgrade Controls
    let yardCtrl:
      | { mode: 'upgrading'; yardId: number; upgradingTier: number; pct: number }
      | {
          mode: 'idle';
          yardId: number;
          nextTier: number;
          tierDef: { tier: number; name: string; popCap: number; cost: number; alloyCost: number };
          effCost: number;
          effAlloy: number;
          canAfford: boolean;
          packing: boolean;
        }
      | { mode: 'max'; yardId: number }
      | null = null;
    let yardKey = '';
    if (selectedYard) {
      const yardTier = clamp(Math.round(selectedYard.yardTier || 1), 1, 4);
      const upgradingTier = Math.round(selectedYard.upgradingTier || 0);
      const maxYardTier = inspectorRosterView.maxYardTier;
      if (upgradingTier > 0) {
        const pct = Math.round(clamp(selectedYard.upgradeProgress || 0, 0, 1) * 100);
        yardCtrl = { mode: 'upgrading', yardId: selectedYard.id, upgradingTier, pct };
        yardKey = `yard:${selectedYard.id}:${teamFaction}:upg:${upgradingTier}`;
      } else if (yardTier < maxYardTier) {
        const nextTier = yardTier + 1;
        const baseTierDef = YARD_TIERS?.[nextTier] || {
          tier: nextTier,
          name: getYardTierName(nextTier, teamFaction),
          popCap: nextTier === 2 ? 130 : nextTier === 3 ? 200 : 280,
          cost: nextTier === 2 ? 800 : nextTier === 3 ? 1800 : 3200,
          alloyCost: nextTier === 2 ? 250 : nextTier === 3 ? 650 : 1200,
        };
        const tierDef = {
          ...baseTierDef,
          popCap: yardCapacity(sim.buildings ?? [], playerTeam, selectedYard.id) || baseTierDef.popCap,
          name: getYardTierName(nextTier, teamFaction),
        };
        const teamObj = sim.teams?.[playerTeam] || {};
        const effCost = tierDef.cost || 0;
        const effAlloy = tierDef.alloyCost || 0;
        const canAfford =
          (teamObj.credits ?? 0) >= effCost && (teamObj.alloy ?? 0) >= effAlloy && !selectedYard.packing;
        yardCtrl = {
          mode: 'idle',
          yardId: selectedYard.id,
          nextTier,
          tierDef,
          effCost,
          effAlloy,
          canAfford,
          packing: Boolean(selectedYard.packing),
        };
        yardKey = `yard:${selectedYard.id}:${teamFaction}:idle:${yardTier}:${maxYardTier}:${tierDef.popCap}:${canAfford ? 1 : 0}:${effCost}:${effAlloy}`;
      } else if (maxYardTier >= 4) {
        yardCtrl = { mode: 'max', yardId: selectedYard.id };
        yardKey = `yard:${selectedYard.id}:${teamFaction}:max:4:${yardCapacity(sim.buildings ?? [], playerTeam)}`;
      } else {
        yardKey = `yard:${selectedYard.id}:${teamFaction}:cap:${maxYardTier}`;
      }
    }

    // Orbital Launchpad reusable Starship + Mechazilla Assembly & Launch Controls
    const selectedLaunchpad =
      finishedOwnBuildings.length === 1 && finishedOwnBuildings[0].type === 'launchpad'
        ? finishedOwnBuildings[0]
        : null;
    let launchpadCtrl: {
      buildingId: number;
      stage: string;
      missionPhase: string;
      flightCount: number;
      pct: number;
      canAfford: boolean;
      cost: number;
      alloy: number;
    } | null = null;
    let launchpadKey = '';
    if (selectedLaunchpad) {
      const stage = String(selectedLaunchpad.rocketStage || 'empty');
      const missionPhase = String(selectedLaunchpad.missionPhase || '');
      const flightCount = Number(selectedLaunchpad.flightCount || 0);
      const pct = Math.round(clamp(selectedLaunchpad.rocketProgress || 0, 0, 1) * 100);
      const teamObj = sim.teams?.[playerTeam] || {};
      const creds = teamObj.credits ?? 0;
      const aly = teamObj.alloy ?? 0;
      const cost =
        stage === 'empty'
          ? LAUNCHPAD_CONFIG.rocketCost
          : stage === 'rocket_ready'
            ? LAUNCHPAD_CONFIG.satCost
            : stage === 'ready_to_launch'
              ? LAUNCHPAD_CONFIG.launchCost
              : 0;
      const alloy =
        stage === 'empty'
          ? LAUNCHPAD_CONFIG.rocketAlloy
          : stage === 'rocket_ready'
            ? LAUNCHPAD_CONFIG.satAlloy
            : stage === 'ready_to_launch'
              ? LAUNCHPAD_CONFIG.launchAlloy
              : 0;
      const canAfford = creds >= cost && aly >= alloy;
      launchpadCtrl = {
        buildingId: selectedLaunchpad.id,
        stage,
        missionPhase,
        flightCount,
        pct,
        canAfford,
        cost,
        alloy,
      };
      launchpadKey = `lpad:${selectedLaunchpad.id}:${stage}:${missionPhase}:${flightCount}:${canAfford ? 1 : 0}`;
    }

    // Storage Silo / Ingot Bunker Tier 2 Upgrade Controls
    const selectedSilo =
      finishedOwnBuildings.length === 1 &&
      (finishedOwnBuildings[0].type === 'silo' || finishedOwnBuildings[0].type === 'alloysilo')
        ? finishedOwnBuildings[0]
        : null;
    let siloCtrl:
      | { mode: 'upgrading'; buildingId: number; pct: number; isAlloy: boolean }
      | {
          mode: 'idle';
          buildingId: number;
          isAlloy: boolean;
          cap: number;
          effCost: number;
          effAlloy: number;
          canAfford: boolean;
        }
      | { mode: 'max'; buildingId: number; isAlloy: boolean; cap: number }
      | null = null;
    let siloKey = '';
    if (selectedSilo) {
      const isAlloy = selectedSilo.type === 'alloysilo';
      const spec = isAlloy ? SILO_TIER2_UPGRADE.alloysilo : SILO_TIER2_UPGRADE.silo;
      const cap = isAlloy ? SILO_TIER2_UPGRADE.alloysilo.alloyStorage : SILO_TIER2_UPGRADE.silo.storage;
      const siloTier = clamp(Math.round(selectedSilo.yardTier || 1), 1, 2);
      const upgradingTier = Math.round(selectedSilo.upgradingTier || 0);
      const maxSiloTier = inspectorRosterView.maxSiloTier;
      if (upgradingTier > 0) {
        const pct = Math.round(clamp(selectedSilo.upgradeProgress || 0, 0, 1) * 100);
        siloCtrl = { mode: 'upgrading', buildingId: selectedSilo.id, pct, isAlloy };
        siloKey = `silo:${selectedSilo.id}:upg:2`;
      } else if (siloTier < maxSiloTier) {
        const teamObj = sim.teams?.[playerTeam] || {};
        const canAfford = (teamObj.credits ?? 0) >= spec.cost && (teamObj.alloy ?? 0) >= spec.alloyCost;
        siloCtrl = {
          mode: 'idle',
          buildingId: selectedSilo.id,
          isAlloy,
          cap,
          effCost: spec.cost,
          effAlloy: spec.alloyCost,
          canAfford,
        };
        siloKey = `silo:${selectedSilo.id}:idle:1:${canAfford ? 1 : 0}`;
      } else if (maxSiloTier >= 2) {
        siloCtrl = { mode: 'max', buildingId: selectedSilo.id, isAlloy, cap };
        siloKey = `silo:${selectedSilo.id}:max:2`;
      } else {
        siloKey = `silo:${selectedSilo.id}:cap:${maxSiloTier}`;
      }
    }

    // Refinery / Scrap Smelter Tier 2–3 Upgrade Controls
    const selectedFacility =
      finishedOwnBuildings.length === 1 &&
      (finishedOwnBuildings[0].type === 'refinery' || finishedOwnBuildings[0].type === 'extractor')
        ? finishedOwnBuildings[0]
        : null;
    let facilityCtrl:
      | { mode: 'upgrading'; buildingId: number; upgradingTier: number; pct: number }
      | {
          mode: 'idle';
          buildingId: number;
          isRefinery: boolean;
          nextTier: number;
          tierName: string;
          processRate: number;
          rawCap: number;
          powerDelta: number;
          hpBonus: number;
          effCost: number;
          effAlloy: number;
          hasPrereq: boolean;
          missingReqs: string[];
          canAfford: boolean;
        }
      | { mode: 'max'; buildingId: number; isRefinery: boolean; processRate: number }
      | null = null;
    let facilityKey = '';
    if (selectedFacility) {
      const facType = selectedFacility.type as 'refinery' | 'extractor';
      const isRefinery = facType === 'refinery';
      const tierTable = FACILITY_TIERS[facType];
      const facTier = clamp(Math.round(selectedFacility.yardTier || 1), 1, 3);
      const upgradingTier = Math.round(selectedFacility.upgradingTier || 0);
      const maxFacilityTier = inspectorRosterView.maxFacilityTier;
      if (upgradingTier > 0) {
        const pct = Math.round(clamp(selectedFacility.upgradeProgress || 0, 0, 1) * 100);
        facilityCtrl = { mode: 'upgrading', buildingId: selectedFacility.id, upgradingTier, pct };
        facilityKey = `fac:${selectedFacility.id}:upg:${upgradingTier}`;
      } else if (facTier < maxFacilityTier) {
        const nextTier = facTier + 1;
        const nextSpec = tierTable[nextTier];
        const hasPrereq =
          nextSpec.prereq.length === 0 ||
          (typeof sim.hasPrereqs === 'function' ? sim.hasPrereqs(playerTeam, nextSpec.prereq) : true);
        const missingReqs = hasPrereq
          ? []
          : nextSpec.prereq
              .filter((p) => typeof sim.hasPrereqs === 'function' && !sim.hasPrereqs(playerTeam, [p]))
              .map((p) =>
                getDefName((BUILDINGS as Record<string, HudEntityDef>)[p] || { id: p, name: p }, teamFaction)
              );
        const teamObj = sim.teams?.[playerTeam] || {};
        const canAfford =
          hasPrereq && (teamObj.credits ?? 0) >= nextSpec.cost && (teamObj.alloy ?? 0) >= nextSpec.alloyCost;
        facilityCtrl = {
          mode: 'idle',
          buildingId: selectedFacility.id,
          isRefinery,
          nextTier,
          tierName: t(`lore.facilityTier.${facType}.${nextTier}`, undefined, nextSpec.name),
          processRate: nextSpec.processRate,
          rawCap: nextSpec.rawCap,
          powerDelta: nextSpec.powerDelta,
          hpBonus: nextSpec.hpBonus,
          effCost: nextSpec.cost,
          effAlloy: nextSpec.alloyCost,
          hasPrereq,
          missingReqs,
          canAfford,
        };
        facilityKey = `fac:${selectedFacility.id}:idle:${facTier}:${maxFacilityTier}:${hasPrereq ? 1 : 0}:${canAfford ? 1 : 0}`;
      } else if (maxFacilityTier >= 3) {
        facilityCtrl = {
          mode: 'max',
          buildingId: selectedFacility.id,
          isRefinery,
          processRate: tierTable[3].processRate,
        };
        facilityKey = `fac:${selectedFacility.id}:max:3`;
      } else {
        facilityKey = `fac:${selectedFacility.id}:cap:${maxFacilityTier}`;
      }
    }
    return { yardCtrl, siloCtrl, facilityCtrl, launchpadCtrl, yardKey, siloKey, facilityKey, launchpadKey };
  }

  private _updateExpansionActions(
    isGhostBuilding: boolean,
    sim: HudSimLike,
    uiState: Record<string, any>,
    playerTeam: number,
    teamFaction: any,
    isOwn: boolean,
    selectedUnits: { [x: string]: any }[],
    finishedOwnBuildings: { [x: string]: any }[],
    multi: boolean,
    primary: { [x: string]: any },
    selectedYard: { [x: string]: any } | null,
    inspectorRosterView: CampaignHudRosterView
  ): void {
    if (this.expansionHud || this.hudV2) {
      const expExtras =
        !isGhostBuilding && this.expansionHud?.getInspectorExtras
          ? this.expansionHud.getInspectorExtras(sim as unknown as SimulationLike & Record<string, any>, uiState)
          : {
              badges: [],
              actions: [],
              hint: null,
            };
      const stratExtras =
        !isGhostBuilding && this.hudV2?.getStrategyInspectorExtras
          ? this.hudV2.getStrategyInspectorExtras(sim as unknown as SimulationLike & Record<string, any>, uiState)
          : {
              badges: [],
              actions: [],
              hint: null,
            };
      const factionActions = this._buildFactionInspectorActions(
        sim,
        uiState,
        playerTeam,
        teamFaction,
        isOwn ? selectedUnits : [],
        finishedOwnBuildings
      );
      const manifest =
        isOwn && !multi && primary.type === 'dropship' ? passengerManifest(primary as UnitState, teamFaction) : '';
      const extras = {
        badges: [...(expExtras.badges || []), ...(stratExtras.badges || [])],
        actions: [...(expExtras.actions || []), ...(stratExtras.actions || []), ...factionActions],
        hint: manifest || stratExtras.hint || expExtras.hint || null,
      };
      // Per-entity notes are descriptions: they extend #inspector-desc; #inspector-hint is the map brief (#134).
      if (this.inspectorDesc) {
        const descText = [this._inspectorBaseDesc, extras.hint].filter(Boolean).join(' ');
        if (this.inspectorDesc.textContent !== descText) this.inspectorDesc.textContent = descText;
        if (this.inspectorDesc.hidden !== !descText) this.inspectorDesc.hidden = !descText;
      }
      const { yardCtrl, siloCtrl, facilityCtrl, launchpadCtrl, yardKey, siloKey, facilityKey, launchpadKey } =
        this._resolveStructureActions(
          selectedYard,
          inspectorRosterView,
          teamFaction,
          sim,
          playerTeam,
          finishedOwnBuildings
        );

      const activeYardCtrl = yardCtrl;
      const activeSiloCtrl = siloCtrl;
      const activeFacilityCtrl = facilityCtrl;
      const activeLaunchpadCtrl = launchpadCtrl;
      this._expActionHandlers.clear();
      for (const a of extras.actions) {
        if (typeof a.onClick === 'function') {
          this._expActionHandlers.set(a.id, a.onClick);
        }
      }
      const key =
        extras.badges.map((b) => b.id + ':' + b.label).join('|') +
        '#' +
        extras.actions.map((a) => a.id + ':' + a.label + ':' + String(Boolean(a.disabled))).join('|') +
        (uiState.mode === 'airlift' ? '#airlift#' : '#') +
        yardKey +
        '#' +
        siloKey +
        '#' +
        facilityKey +
        '#' +
        launchpadKey;
      const formatRequiresResources = (vtx: number, alloy: number): string =>
        t('uiHud.upgrade.requiresResources', { vtx, alloy }, `Requires $${vtx} VTX and ${alloy} Alloy`);
      const formatLaunchpadProgress = (ctrl: { stage: string; missionPhase: string; pct: number }): string => {
        if (ctrl.stage === 'building_rocket') {
          return t('uiHud.launchpad.buildingStack', { pct: ctrl.pct }, `BUILDING STARSHIP STACK · ${ctrl.pct}%`);
        }
        if (ctrl.stage === 'building_sat') {
          return t(
            'uiHud.launchpad.loadingSats',
            { count: LAUNCHPAD_CONFIG.satCount, pct: ctrl.pct },
            `LOADING ${LAUNCHPAD_CONFIG.satCount} STARSHIELD SATS · ${ctrl.pct}%`
          );
        }
        const phaseLabel =
          STARSHIP_PHASE_LABELS[ctrl.missionPhase] || t('uiHud.launchpad.starshipFlight', undefined, 'STARSHIP FLIGHT');
        return `${phaseLabel} · ${ctrl.pct}%`;
      };
      if (key !== this._lastExpKey) {
        this._lastExpKey = key;
        this._yardProgFillEl = null;
        this._yardProgLabelEl = null;
        this._launchpadProgFillEl = null;
        this._launchpadProgLabelEl = null;
        if (this._expBadgesEl) {
          this._expBadgesEl.replaceChildren();
          for (const b of extras.badges) {
            const sp = document.createElement('span');
            sp.className = `ch ${b.className || 'badge'}`;
            sp.textContent = b.label;
            if (b.title) sp.title = b.title;
            this._expBadgesEl.appendChild(sp);
          }
        }
        if (this._expActionsEl) {
          this._expActionsEl.replaceChildren();
          for (const a of extras.actions) {
            const bt = document.createElement('button');
            bt.type = 'button';
            bt.className = a.className || 'comic-btn cmd-btn';
            bt.dataset.actionId = a.id;
            if (a.keyHint) {
              const keySpan = document.createElement('span');
              keySpan.className = 'k cmd-key';
              keySpan.textContent = a.keyHint;
              const lblSpan = document.createElement('span');
              lblSpan.textContent = a.label;
              bt.append(keySpan, lblSpan);
            } else {
              bt.textContent = a.label;
            }
            bt.disabled = Boolean(a.disabled);
            bt.style.borderRadius = '0';
            if ((a as { accentCyan?: boolean }).accentCyan && !bt.disabled) {
              bt.style.background = '#2be8ff';
              bt.style.color = '#06121a';
              bt.style.borderColor = '#2be8ff';
            }
            if (a.title) bt.title = a.title;
            bt.addEventListener('click', () => this._expActionHandlers.get(a.id)?.(), listenerOptions(this));
            this._expActionsEl.appendChild(bt);
          }
          this._renderYardActions(activeYardCtrl, teamFaction, formatRequiresResources, sim, playerTeam);
          this._renderSiloAndFacilityActions(activeSiloCtrl, formatRequiresResources, activeFacilityCtrl);
          this._renderLaunchActions(activeLaunchpadCtrl, formatRequiresResources, formatLaunchpadProgress);
        }
      } else if (activeYardCtrl?.mode === 'upgrading' && this._yardProgFillEl && this._yardProgLabelEl) {
        this._yardProgLabelEl.textContent = t(
          'uiHud.upgrade.upgradingTier',
          { tier: activeYardCtrl.upgradingTier, pct: activeYardCtrl.pct },
          `UPGRADING T${activeYardCtrl.upgradingTier} · ${activeYardCtrl.pct}%`
        );
        this._yardProgFillEl.style.width = `${activeYardCtrl.pct}%`;
      } else if (activeSiloCtrl?.mode === 'upgrading' && this._yardProgFillEl && this._yardProgLabelEl) {
        this._yardProgLabelEl.textContent = t(
          'uiHud.upgrade.upgradingTier',
          { tier: 2, pct: activeSiloCtrl.pct },
          `UPGRADING T2 · ${activeSiloCtrl.pct}%`
        );
        this._yardProgFillEl.style.width = `${activeSiloCtrl.pct}%`;
      } else if (activeFacilityCtrl?.mode === 'upgrading' && this._yardProgFillEl && this._yardProgLabelEl) {
        this._yardProgLabelEl.textContent = t(
          'uiHud.upgrade.upgradingTier',
          { tier: activeFacilityCtrl.upgradingTier, pct: activeFacilityCtrl.pct },
          `UPGRADING T${activeFacilityCtrl.upgradingTier} · ${activeFacilityCtrl.pct}%`
        );
        this._yardProgFillEl.style.width = `${activeFacilityCtrl.pct}%`;
      } else if (
        activeLaunchpadCtrl &&
        (activeLaunchpadCtrl.stage === 'building_rocket' ||
          activeLaunchpadCtrl.stage === 'building_sat' ||
          activeLaunchpadCtrl.stage === 'launching') &&
        this._launchpadProgFillEl &&
        this._launchpadProgLabelEl
      ) {
        this._launchpadProgLabelEl.textContent = formatLaunchpadProgress(activeLaunchpadCtrl);
        this._launchpadProgFillEl.style.width = `${activeLaunchpadCtrl.pct}%`;
      }
      // Titles carry live amounts (the Advance Monolith shortfall) that the rebuild key leaves out.
      this._syncExpActionTitles(extras.actions);
    }
  }

  private _updateInspectorOrders(
    multi: boolean,
    sim: HudSimLike,
    entities: { [x: string]: any }[],
    isBuilding: boolean,
    primary: { [x: string]: any },
    isOwn: boolean,
    playerTeam: number,
    ownerFactionId: any,
    legend: import('../game/sim/legends.js').Legend | undefined,
    actor: ReturnType<typeof campaignFieldIdentity>,
    hasEngineer: boolean,
    selectedUnits: { [x: string]: any }[],
    selectedBuildings: { [x: string]: any }[],
    uiState: Record<string, any>
  ) {
    if (this.inspectorSquadStrip && this.inspectorDesc && this.inspectorStats && this.inspectorBuffs) {
      const statsData = (
        multi
          ? getMultiSelectionSummary(sim as unknown as SimulationLike, entities as any, isBuilding)
          : getEntityInspectorData(sim as unknown as SimulationLike, primary as any)
      ) as ReturnType<typeof getEntityInspectorData> & { role?: string };
      if (!multi && statsData.role && isOwn && this.inspectorSub) {
        this._setText(
          'inspSub',
          this.inspectorSub,
          `${statsData.role.toUpperCase()} · ${this._formatEntityState(primary, isBuilding, true)}`
        );
      }
      const inspRosterView = getCampaignHudRosterView(
        sim as unknown as CampaignRosterSimLike,
        playerTeam,
        ownerFactionId
      );
      const safePrimaryDesc = !multi
        ? formatHudCampaignDesc(
            sim,
            isBuilding ? 'building' : 'unit',
            primary.type,
            statsData.description || '',
            ownerFactionId
          )
        : statsData.description;
      const fullDesc = legend
        ? LEGENDS[legend.faction].trait
        : (actor?.description ?? (multi && hasEngineer ? sapperRepairDetails() : safePrimaryDesc));
      const statsKey =
        `${inspRosterView.key}|${fullDesc}|` +
        statsData.stats.map((s) => `${s.id}:${s.value}:${s.delta}:${s.state}`).join(',') +
        '|' +
        statsData.buffs.map((b) => `${b.kind}:${b.tone || ''}:${b.label}`).join(',');
      if (statsKey !== this._lastStatsKey) {
        this._lastStatsKey = statsKey;
        this._inspectorBaseDesc = fullDesc || '';
        if (fullDesc) {
          this.inspectorDesc.textContent = fullDesc;
          this.inspectorDesc.hidden = false;
        } else {
          this.inspectorDesc.textContent = '';
          this.inspectorDesc.hidden = true;
        }
        if (statsData.stats.length > 0) {
          this.inspectorStats.replaceChildren();
          for (const s of statsData.stats) {
            const cell = document.createElement('div');
            cell.className = `insp-stat${s.state === 'buff' ? ' is-buff' : s.state === 'debuff' ? ' is-debuff' : ''}`;
            if (s.title) cell.title = s.title;
            const lbl = document.createElement('span');
            lbl.className = 'insp-stat-lbl';
            lbl.textContent = s.label;
            const valRow = document.createElement('div');
            valRow.className = 'insp-stat-val-row';
            const val = document.createElement('span');
            val.className = 'insp-stat-val';
            val.textContent = s.value;
            valRow.appendChild(val);
            if (s.delta) {
              const dEl = document.createElement('span');
              dEl.className = `insp-stat-delta${s.state === 'debuff' ? ' is-debuff' : ' is-buff'}`;
              dEl.textContent = s.delta;
              valRow.appendChild(dEl);
            }
            cell.append(lbl, valRow);
            this.inspectorStats.appendChild(cell);
          }
          this.inspectorStats.hidden = false;
        } else {
          this.inspectorStats.replaceChildren();
          this.inspectorStats.hidden = true;
        }
        for (const cleanup of this._buffTooltipCleanups) {
          cleanup();
        }
        this._buffTooltipCleanups = [];
        if (statsData.buffs.length > 0) {
          this.inspectorBuffs.replaceChildren();
          for (const b of statsData.buffs) {
            const chip = document.createElement('button');
            chip.type = 'button';
            chip.className = `insp-buff-chip is-${b.kind || 'trait'}`;
            if (b.tone) chip.dataset.tone = b.tone;
            chip.dataset.label = b.label;
            chip.setAttribute('aria-label', b.title ? `${b.label} — ${b.title}` : b.label);
            const explicitIcon = getEntityBadgeIcon(b);
            if (explicitIcon) {
              chip.innerHTML = getBonusIconSvg(b.label, b.tone, b.kind, explicitIcon);
            } else {
              chip.innerHTML = getBonusIconSvg(b.label, b.tone, b.kind);
            }
            chip.dataset.tooltip = b.title || b.label;
            if (this.buildInfoCard) {
              const cleanup = attachFallbackTooltip(
                chip,
                this.buildInfoCard,
                (_trigger, popover) => {
                  const tone = b.kind === 'debuff' ? 'crit' : b.kind === 'buff' ? 'buff' : 'info';
                  this._renderSimpleTooltip(popover, b.label, b.title || '', tone);
                },
                { placement: 'top', gap: 8 }
              );
              this._buffTooltipCleanups.push(cleanup);
            }
            this.inspectorBuffs.appendChild(chip);
          }
          this.inspectorBuffs.hidden = false;
        } else {
          this.inspectorBuffs.replaceChildren();
          this.inspectorBuffs.hidden = true;
        }
      }
    }

    const hasUnits = isOwn && selectedUnits.length > 0;
    const hasStanceUnits = isOwn && selectedUnits.some((u) => acceptsStance(u.type));
    const hasMobileCombatUnits =
      isOwn && selectedUnits.some((u) => Boolean(UNITS[u.type]?.weapon) && !u.anchored && u.anchorTarget !== true);
    const hasHarv = isOwn && selectedUnits.some((u) => u.type === 'harvester');
    const hasMcv =
      isOwn && selectedUnits.some((u) => (u.type === 'mcv' || UNITS[u.type]?.isMcv) && !u.packedBuildingType);
    const unfinishedOwnBuildings =
      isOwn && isBuilding
        ? selectedBuildings.filter((b) => b.buildProgress !== undefined && b.buildProgress < 1.0)
        : [];
    const finishedOwnBuildings =
      isOwn && isBuilding
        ? selectedBuildings.filter((b) => b.buildProgress === undefined || b.buildProgress >= 1.0)
        : [];
    this._selectedUnfinishedIds = unfinishedOwnBuildings.map((b) => b.id);
    const hasProdBuilding = finishedOwnBuildings.some((b) => Boolean(BUILDINGS[b.type]?.trains));
    const hasOwnBuilding = finishedOwnBuildings.length > 0;
    const selectedYard = finishedOwnBuildings.find((b) => b.type === 'yard') || null;

    const firstCombatStance = selectedUnits.find((u) => acceptsStance(u.type))?.stance;

    this._setHidden('cmdAttackHidden', this.cmdAttackMove, !hasMobileCombatUnits);
    if (this.cmdPatrol) {
      this._setHidden('cmdPatrolHidden', this.cmdPatrol, !hasMobileCombatUnits);
      const patrolPressed = uiState.mode === 'patrol';
      if (this._domCache.cmdPatrolPressed !== patrolPressed) {
        this._domCache.cmdPatrolPressed = patrolPressed;
        this.cmdPatrol.setAttribute('aria-pressed', String(patrolPressed));
      }
    }
    this._setHidden('cmdStopHidden', this.cmdStop, !hasUnits);
    const teamFaction = ownerFactionId;
    const inspectorRosterView = getCampaignHudRosterView(
      sim as unknown as CampaignRosterSimLike,
      playerTeam,
      teamFaction
    );
    if (this.cmdPackYard) {
      const canShowPackYard = Boolean(selectedYard && (inspectorRosterView.canPackYard || selectedYard.packing));
      this._setHidden('cmdPackHidden', this.cmdPackYard, !canShowPackYard);
      if (canShowPackYard && selectedYard) {
        const isPacking = Boolean(selectedYard.packing);
        const mcvShort = getDefShort(UNITS.mcv, teamFaction).toUpperCase();
        if (this._lastPackYardState !== isPacking || !this._cmdPackTextNode || this._lastPackTarget !== mcvShort) {
          this._lastPackYardState = isPacking;
          this._lastPackTarget = mcvShort;
          if (!this._cmdPackKeySpan || !this._cmdPackTextNode) {
            this.cmdPackYard.replaceChildren();
            const k = document.createElement('span');
            k.className = 'k cmd-key';
            k.textContent = formatKeyCodeLabel(this._keybinds.packDeploy);
            const textNode = document.createElement('span');
            this.cmdPackYard.append(k, textNode);
            this._cmdPackKeySpan = k;
            this._cmdPackTextNode = textNode;
          } else {
            this._cmdPackKeySpan.textContent = formatKeyCodeLabel(this._keybinds.packDeploy);
          }
          setToggleLabel(
            this._cmdPackTextNode,
            isPacking,
            t('uiHud.cmd.cancelPack', undefined, 'CANCEL PACK'),
            t('uiHud.cmd.packTo', { target: mcvShort }, `PACK TO ${mcvShort}`)
          );
        }
      }
    }
    if (this.cmdDeployMcv) {
      this._setHidden('cmdDeployHidden', this.cmdDeployMcv, !hasMcv);
      if (hasMcv) {
        const yardShort = getDefShort(BUILDINGS.yard, teamFaction).toUpperCase();
        const deployText = ` ${t('uiHud.cmd.deployTarget', { target: yardShort }, `DEPLOY ${yardShort}`)}`;
        if (this._cmdDeployText !== deployText) {
          this._cmdDeployText = deployText;
          const k = document.createElement('span');
          k.className = 'k cmd-key';
          k.textContent = formatKeyCodeLabel(this._keybinds.packDeploy);
          this.cmdDeployMcv.replaceChildren(k, document.createTextNode(deployText));
        }
      }
    }
    if (this.stanceGroup) {
      this._setHidden('stanceGroupHidden', this.stanceGroup, !hasStanceUnits);
      if (hasStanceUnits) {
        const activeStance = this._normalizeStance(firstCombatStance ?? primary.stance);
        if (this._domCache.activeStance !== activeStance) {
          this._domCache.activeStance = activeStance;
          for (const btn of this.stanceBtns) {
            btn.setAttribute('aria-pressed', String(btn.dataset.stance === activeStance));
          }
        }
      }
    }
    this._setHidden('cmdReturnHidden', this.cmdReturn, !hasHarv);
    this._setHidden('cmdRallyHidden', this.cmdRally, !hasProdBuilding);
    if (this.cmdRepair) {
      const action = hasOwnBuilding
        ? repairControl(
            sim as unknown as Parameters<typeof repairControl>[0],
            playerTeam,
            finishedOwnBuildings as unknown as Parameters<typeof repairControl>[2],
            ownerFactionId
          )
        : null;
      this._setHidden('cmdRepairHidden', this.cmdRepair, !action);
      if (action) {
        if (this._domCache.cmdRepairText !== action.label) reserveButtonLabels(this.cmdRepair, ...action.labels);
        this._setText('cmdRepairText', this.cmdRepair, action.label);
        if (this.cmdRepair.disabled !== action.disabled) this.cmdRepair.disabled = action.disabled;
        if (this.cmdRepair.title !== action.title) this.cmdRepair.title = action.title;
        if (this._domCache.cmdRepairPressed !== action.pressed) {
          this._domCache.cmdRepairPressed = action.pressed;
          if (action.pressed === null) this.cmdRepair.removeAttribute('aria-pressed');
          else this.cmdRepair.setAttribute('aria-pressed', String(action.pressed));
        }
      }
    }
    if (this.cmdSell) {
      const sellable = finishedOwnBuildings.some((b) => b.type !== 'yard');
      this._setHidden('cmdSellHidden', this.cmdSell, !sellable);
    }
    if (this.cmdPowerToggle) {
      this._setHidden('cmdPowerHidden', this.cmdPowerToggle, !hasOwnBuilding);
      if (hasOwnBuilding) {
        const isOff = Boolean(primary.powerDisabled || primary.poweredOff);
        if (this._lastPowerToggleOff !== isOff || !this._cmdPowerTextSpan) {
          this._lastPowerToggleOff = isOff;
          if (!this._cmdPowerLedSpan || !this._cmdPowerTextSpan) {
            this.cmdPowerToggle.replaceChildren();
            const led = document.createElement('span');
            led.className = 'power-led';
            led.setAttribute('aria-hidden', 'true');
            const lbl = document.createElement('span');
            this.cmdPowerToggle.append(led, lbl);
            this._cmdPowerLedSpan = led;
            this._cmdPowerTextSpan = lbl;
          }
          setToggleLabel(
            this._cmdPowerTextSpan,
            isOff,
            t('uiHud.cmd.powerOff', undefined, 'POWER: OFF'),
            t('uiHud.cmd.powerOn', undefined, 'POWER: ON')
          );
          this.cmdPowerToggle.classList.toggle('power-off', isOff);
          this.cmdPowerToggle.setAttribute('aria-pressed', String(isOff));
        }
      }
    }
    this._setHidden('cmdCancelHidden', this.cmdCancelConstruction, unfinishedOwnBuildings.length === 0);
    return { teamFaction, finishedOwnBuildings, selectedYard, inspectorRosterView };
  }

  private _updateInspectorVitals(
    isObserver: boolean,
    ownerColorHex: string,
    isOwn: boolean,
    isEnemy: boolean,
    isGhostBuilding: boolean,
    entities: { [x: string]: any }[],
    def: HudEntityDef | undefined,
    isBuilding: boolean,
    multi: boolean,
    primary: { [x: string]: any },
    playerTeam: number,
    uiState: Record<string, any>,
    sim: HudSimLike,
    ownerTeam: Record<string, any> | undefined,
    selectedUnits: { [x: string]: any }[]
  ) {
    const subBorderColor = isObserver ? ownerColorHex : isOwn ? '' : isEnemy ? ownerColorHex : '#3ef7ff';
    if (this.inspectorSub && this._domCache.inspSubColor !== subBorderColor) {
      this._domCache.inspSubColor = subBorderColor;
      this.inspectorSub.style.color = subBorderColor;
    }
    if (this.inspectorCard && this._domCache.inspCardBorder !== subBorderColor) {
      this._domCache.inspCardBorder = subBorderColor;
      this.inspectorCard.style.borderColor = subBorderColor;
    }

    let totalHp = 0;
    let totalMaxHp = 0;
    let totalKills = 0;
    let maxVetRank = 0;
    let anyRad = false;
    let anyCorrosion = false;
    let anyEmp = false;
    let anyLowPower = false;

    if (!isGhostBuilding) {
      for (const e of entities) {
        totalHp += Math.max(0, e.hp || 0);
        totalMaxHp += Math.max(1, e.maxHp || def?.hp || 100);
        totalKills += e.kills || 0;
        const rank = this._getUnitVetRank(e, isBuilding);
        if (rank > maxVetRank) maxVetRank = rank;
        if (e.takingRad || e.takingRadDamage || e.radExposure > 0 || e.irradiated) anyRad = true;
        if (e.corroding || (e.corrosion ?? 0) > 0) anyCorrosion = true;
        if ((e.empTimer ?? 0) > 0.05) anyEmp = true;
        if (e.lowPower || e.powered === false || e.powerDisabled || e.poweredOff) anyLowPower = true;
      }
    }

    if (this.inspectorEmblemCount) {
      this._setHidden('inspCountHidden', this.inspectorEmblemCount, !multi);
      if (multi) this._setText('inspCountText', this.inspectorEmblemCount, `×${entities.length}`);
    }

    if (isGhostBuilding) {
      this._setHidden('inspHpRowHidden', this.inspectorHpRow, true);
    } else {
      const hpRatio = clamp(totalHp / Math.max(1, totalMaxHp), 0, 1);
      if (this.inspectorHpFill) {
        this._setStyleWidth('inspHpW', this.inspectorHpFill, `${(hpRatio * 100).toFixed(1)}%`);
        this._setClass(
          'inspHpCls',
          this.inspectorHpFill,
          'bar-fill hp-fill' + (hpRatio < 0.3 ? ' crit pulse' : hpRatio < 0.6 ? ' warn' : '')
        );
      }
      this._setText('inspHpText', this.inspectorHpText, `${Math.ceil(totalHp)} / ${Math.ceil(totalMaxHp)}`);
    }

    // Harvester & Salvager Cargo Bar
    const harv = !multi && !isBuilding && primary.type === 'harvester' ? primary : null;
    const salv =
      !multi && !isBuilding && (primary.type === 'salvager' || UNITS[primary.type]?.isSalvager) ? primary : null;
    if (isOwn && !multi && primary.type === 'dropship') {
      const seats = primary.passengerCount ?? 0;
      this._setHidden('inspCargoHidden', this.inspectorCargoRow, false);
      this._setText('inspCargoLabel', this.inspectorCargoLabel, t('uiHud.airlift.seats', undefined, 'SEATS'));
      this._setStyleWidth('inspCargoW', this.inspectorCargoFill, `${(100 * seats) / DROPSHIP_CAPACITY}%`);
      this._setClass('inspCargoCls', this.inspectorCargoFill, 'bar-fill cargo-fill voltaic');
      this._setText('inspCargoText', this.inspectorCargoText, `${seats} / ${DROPSHIP_CAPACITY}`);
    } else if (harv) {
      const cap = Math.max(1, harv.cargoCapacity || def?.cargoCapacity || 35);
      const cargo = Math.max(0, harv.cargo || 0);
      const voltaic =
        harv.cargoVariant === 2 ||
        (harv.cargoVoltaic || 0) > (harv.cargoViridian || 0) ||
        harv.dominantVariant === 'voltaic';
      this._setHidden('inspCargoHidden', this.inspectorCargoRow, false);
      this._setText('inspCargoLabel', this.inspectorCargoLabel, t('uiHud.resource.vitrix', undefined, 'VITRIX'));
      this._setStyleWidth('inspCargoW', this.inspectorCargoFill, `${clamp((cargo / cap) * 100, 0, 100).toFixed(1)}%`);
      this._setClass(
        'inspCargoCls',
        this.inspectorCargoFill,
        voltaic ? 'bar-fill cargo-fill voltaic' : 'bar-fill cargo-fill'
      );
      this._setText('inspCargoText', this.inspectorCargoText, `${Math.floor(cargo)} / ${cap}`);
    } else if (salv) {
      const cap = Math.max(1, salv.cargoCapacity || def?.cargoCapacity || 32);
      const cargo = Math.max(0, salv.cargo || 0);
      this._setHidden('inspCargoHidden', this.inspectorCargoRow, false);
      this._setText('inspCargoLabel', this.inspectorCargoLabel, t('uiHud.resource.alloy', undefined, 'ALLOY'));
      this._setStyleWidth('inspCargoW', this.inspectorCargoFill, `${clamp((cargo / cap) * 100, 0, 100).toFixed(1)}%`);
      this._setClass('inspCargoCls', this.inspectorCargoFill, 'bar-fill cargo-fill alloy');
      this._setText('inspCargoText', this.inspectorCargoText, `${Math.floor(cargo)} / ${cap}`);
    } else {
      this._setHidden('inspCargoHidden', this.inspectorCargoRow, true);
    }

    // Individual heavy drone states are private to the owner and full-vision observers.
    this.logisticsBays?.sync(
      !multi && primary.type === 'logistics' && (primary.team === playerTeam || playerTeam < 0 || uiState.ignoreFog)
        ? (primary as UnitState)
        : null,
      sim.repairDrones ?? [],
      ownerTeam?.faction || this._activeFaction
    );

    // Drone Reserve Bar (Drone Carrier `swarmer`, Drone Hive `hive`, & Repair Depot `repairbay`)
    if (this.inspectorDroneRow) {
      const droneEnt =
        !isGhostBuilding &&
        !multi &&
        (primary.type === 'swarmer' || primary.type === 'hive' || primary.type === 'repairbay')
          ? primary
          : null;
      if (droneEnt && (droneEnt.droneMax || def?.droneMax)) {
        const dMax = Math.max(
          1,
          Math.round(
            droneEnt.droneMax ??
              def?.droneMax ??
              (primary.type === 'swarmer' ? 120 : primary.type === 'repairbay' ? 6 : 80)
          )
        );
        const dRes = clamp(Math.floor(droneEnt.droneReserve ?? dMax), 0, dMax);
        const dDep = Math.max(0, Math.round(droneEnt.droneDeployed ?? 0));
        const regen =
          droneEnt.droneRegenRate ??
          def?.droneRegenRate ??
          (primary.type === 'swarmer' ? 4.5 : primary.type === 'repairbay' ? 0.14 : 3.5);
        const ratio = clamp(dRes / dMax, 0, 1);
        this._setHidden('inspDroneHidden', this.inspectorDroneRow, false);
        if (this.inspectorDroneFill) {
          this._setStyleWidth('inspDroneW', this.inspectorDroneFill, `${(ratio * 100).toFixed(1)}%`);
          const droneBg =
            ratio < 0.2
              ? 'linear-gradient(90deg,#e25236,#ff8b4a)'
              : primary.type === 'repairbay'
                ? 'linear-gradient(90deg,#39d872,#8bff54)'
                : 'linear-gradient(90deg,#1eb8e6,#54f7ff)';
          if (this._domCache.inspDroneBg !== droneBg) {
            this._domCache.inspDroneBg = droneBg;
            this.inspectorDroneFill.style.background = droneBg;
          }
        }
        const extra =
          dDep > 0
            ? t('uiHud.inspector.dronesOut', { count: dDep }, ` · ${dDep} OUT`)
            : dRes < dMax
              ? ` +${regen.toFixed(2)}/s`
              : '';
        this._setText('inspDroneText', this.inspectorDroneText, `${dRes}/${dMax}${extra}`);
      } else {
        this._setHidden('inspDroneHidden', this.inspectorDroneRow, true);
      }
    }

    const ownerFactionId = ownerTeam?.faction || this._activeFaction || 'ironbloom';
    if (this.inspectorVet) {
      this._setHidden('inspVetHidden', this.inspectorVet, maxVetRank <= 0);
      if (maxVetRank > 0) {
        const rankTitle = getVetRankName(maxVetRank, ownerFactionId).toUpperCase();
        this._setText('inspVetText', this.inspectorVet, maxVetRank >= 2 ? `★★ ${rankTitle}` : `★ ${rankTitle}`);
        const isElite = maxVetRank >= 2;
        if (this._domCache.inspVetElite !== isElite) {
          this._domCache.inspVetElite = isElite;
          this.inspectorVet.classList.toggle('elite', isElite);
        }
      }
    }

    if (this.inspectorKills) {
      this._setHidden('inspKillsHidden', this.inspectorKills, totalKills <= 0);
      if (totalKills > 0) {
        this._setText(
          'inspKillsText',
          this.inspectorKills,
          t('uiHud.inspector.kills', { count: totalKills }, `KILLS ${totalKills}`)
        );
      }
    }
    if (this.inspectorRad) {
      this._setHidden('inspRadHidden', this.inspectorRad, !(anyRad || anyCorrosion));
      if (anyRad && anyCorrosion) {
        this._setText(
          'inspRadText',
          this.inspectorRad,
          t('uiHud.inspector.radCorrosion', undefined, 'RAD / CORROSION')
        );
      } else if (anyCorrosion) {
        this._setText('inspRadText', this.inspectorRad, t('uiHud.inspector.corrosion', undefined, 'CORROSION'));
      } else if (anyRad) {
        this._setText('inspRadText', this.inspectorRad, t('uiHud.inspector.radHazard', undefined, 'RAD HAZARD'));
      }
    }
    this._setHidden('inspEmpHidden', this.inspectorEmp, !anyEmp);
    this._setHidden('inspPowerHidden', this.inspectorPower, !anyLowPower);

    const hasEngineer = !isBuilding && selectedUnits.some((u) => u.type === 'engineer' || UNITS[u.type]?.isEngineer);
    if (this.inspectorHint) {
      if (this._domCache.inspHintBrief !== false) {
        this._domCache.inspHintBrief = false;
        this.inspectorHint.classList.remove('is-map-brief');
      }
      if (this.readOnlyMode && isBuilding && !multi) {
        const trainsCat =
          def?.trains || (primary.type === 'yard' ? 'building' : primary.type === 'techlab' ? 'research' : '');
        const qItem = trainsCat ? ownerTeam?.queues?.[trainsCat]?.[0] : null;
        if (qItem) {
          const pct = Math.min(100, Math.round(((qItem.progress || 0) / Math.max(0.1, qItem.buildTime || 1)) * 100));
          const qType = String(qItem.type || '');
          const qDef =
            (Object.hasOwn(UNITS, qType) && UNITS[qType]) ||
            (Object.hasOwn(BUILDINGS, qType) && BUILDINGS[qType]) ||
            (Object.hasOwn(RESEARCH, qType) && RESEARCH[qType]) ||
            null;
          const qName = qDef ? getDefName(qDef, ownerFactionId) : qType;
          this._setText(
            'inspHintText',
            this.inspectorHint,
            t(
              'uiHud.inspector.activeQueue',
              { name: qName.toUpperCase(), pct },
              `ACTIVE QUEUE: ${qName.toUpperCase()} (${pct}%)`
            )
          );
          this._setHidden('inspHintHidden', this.inspectorHint, false);
        } else {
          this._setText('inspHintText', this.inspectorHint, '');
          this._setHidden('inspHintHidden', this.inspectorHint, true);
        }
      } else {
        this._setText('inspHintText', this.inspectorHint, '');
        this._setHidden('inspHintHidden', this.inspectorHint, true);
      }
    }

    // Multi-select squad chip summary (cached by summary key so DOM isn't rebuilt at 60 FPS)
    if (multi && this.inspectorSquadStrip) {
      const counts = new Map<string, number>();
      for (const e of entities) {
        counts.set(e.type, (counts.get(e.type) || 0) + 1);
      }
      let squadKey = '';
      for (const [type, cnt] of counts) {
        squadKey += `${type}:${cnt}|`;
      }
      this._setHidden('inspSquadHidden', this.inspectorSquadStrip, false);
      if (squadKey !== this._lastSquadKey) {
        this._lastSquadKey = squadKey;
        this.inspectorSquadStrip.replaceChildren();
        for (const [type, cnt] of counts) {
          const chip = document.createElement('span');
          chip.className = 'squad-chip';
          const short = (getDefShort(UNITS[type] || BUILDINGS[type], ownerTeam?.faction) || type).toUpperCase();
          chip.textContent = `${cnt}× ${short}`;
          this.inspectorSquadStrip.appendChild(chip);
        }
      }
    } else {
      this._setHidden('inspSquadHidden', this.inspectorSquadStrip, true);
      this._lastSquadKey = '';
    }
    return { ownerFactionId, hasEngineer };
  }

  _dispatchFactionAction(
    sim: HudSimLike,
    playerTeam: number,
    cmd:
      | 'toggleAnchor'
      | 'morphUnit'
      | 'packFacility'
      | 'deployTrailer'
      | 'harpoonTarget'
      | 'loadDropship'
      | 'unloadDropship',
    payload: Record<string, unknown>
  ): void {
    const cbRec = this.cb as Record<string, ((...args: any[]) => any) | undefined>;
    const dispatched =
      typeof cbRec.onDispatchCommand === 'function'
        ? Boolean(cbRec.onDispatchCommand(cmd, payload))
        : typeof cbRec.dispatchCommand === 'function'
          ? Boolean(cbRec.dispatchCommand(cmd, payload))
          : false;
    if (!dispatched) {
      if (typeof sim.executeNetCommand === 'function') {
        sim.executeNetCommand(playerTeam, cmd, payload);
      } else {
        const s = sim as Record<string, any>;
        if (cmd === 'toggleAnchor') s.toggleSiegeAnchor?.(playerTeam, payload.unitIds);
        else if (cmd === 'morphUnit') s.startChitinMorph?.(playerTeam, payload.unitIds, payload.morphType);
        else if (cmd === 'packFacility') s.packRustbornFacility?.(playerTeam, payload.buildingId);
        else if (cmd === 'deployTrailer') s.deployRustbornTrailer?.(playerTeam, payload.unitId);
        else if (cmd === 'harpoonTarget') {
          const ids = Array.isArray(payload.unitIds) ? payload.unitIds : [];
          for (const id of ids) {
            const rig = (sim.units || []).find((u: any) => u && u.id === id);
            if (rig) s.strategy?.harpoonTarget?.(rig, payload.targetId);
          }
        }
      }
    }
    this.cb.onUiClick?.();
  }

  _buildFactionInspectorActions(
    sim: HudSimLike,
    uiState: Record<string, any>,
    playerTeam: number,
    factionId: string,
    ownUnits: any[],
    finishedOwnBuildings: any[]
  ): Array<{
    id: string;
    label: string;
    keyHint: string | null;
    className: string;
    tone: string;
    title: string;
    disabled: boolean;
    accentCyan?: boolean;
    onClick: () => void;
  }> {
    const actions: Array<{
      id: string;
      label: string;
      keyHint: string | null;
      className: string;
      tone: string;
      title: string;
      disabled: boolean;
      accentCyan?: boolean;
      onClick: () => void;
    }> = [];
    if (this.readOnlyMode || playerTeam < 0) return actions;

    const flagship = ownUnits.length === 1 ? ownUnits[0] : null;
    if (flagship?.type === 'leviathan' && flagship.team === playerTeam && flagship.hp > 0 && flagship.hasRelicId) {
      const unitId = flagship.id;
      const enabled = canDecommissionLeviathan(sim, playerTeam, unitId);
      actions.push({
        id: 'decommission',
        label: t('uiHud.support.decommission', undefined, 'DECOMMISSION'),
        keyHint: null,
        className: 'comic-btn cmd-btn cmd-danger',
        tone: 'amber',
        title: enabled
          ? t(
              'uiHud.support.decommissionTip',
              undefined,
              'Retires this vehicle and returns its Core to a nearby vault. No refund.'
            )
          : t('uiHud.support.vaultRequired', undefined, 'Requires a nearby vault with a free socket.'),
        disabled: !enabled,
        onClick: () => {
          if (this.readOnlyMode || !enabled || !canDecommissionLeviathan(sim, playerTeam, unitId)) return;
          if (this.cb.onDispatchCommand?.('decommissionLeviathan', { unitId })) this.cb.onUiClick?.();
        },
      });
    }

    const ships = ownUnits.filter((u) => u.type === 'dropship' && u.team === playerTeam && u.hp > 0);
    if (ships.length) {
      actions.push(
        ...airliftActions(
          ships,
          ownUnits,
          (sim.units ?? []) as UnitState[],
          uiState.mode === 'airlift',
          (active) => {
            uiState.mode = active ? 'airlift' : 'normal';
          },
          (cmd, payload) => this._dispatchFactionAction(sim, playerTeam, cmd, payload)
        )
      );
    }

    // 1. Ironbloom [G] ANCHOR / UNANCHOR for selected siege units
    if (factionId === 'ironbloom' && ownUnits.length > 0) {
      const siegeUnits = ownUnits.filter((u) => u && u.type === 'siege' && u.hp > 0);
      if (siegeUnits.length > 0) {
        const anyAnchored = siegeUnits.some((u) => Boolean(u.anchored || u.anchorTarget === true));
        const unitIds = siegeUnits.map((u) => u.id);
        const anchorKey = formatKeyCodeLabel(this._keybinds?.siegeAnchor || DEFAULT_KEYBINDS.siegeAnchor);
        actions.push({
          id: 'faction-toggle-anchor',
          label: anyAnchored
            ? t('uiHud.factionAction.unanchor', undefined, 'UNANCHOR')
            : t('uiHud.factionAction.anchor', undefined, 'ANCHOR'),
          keyHint: anchorKey,
          className: 'comic-btn cmd-btn faction-action-btn',
          tone: 'cyan',
          title: anyAnchored
            ? t('uiHud.factionAction.unanchorTooltip', undefined, 'Unanchor siege battery')
            : t('uiHud.factionAction.anchorTooltip', undefined, 'Anchor siege battery (+35% range, slag shells)'),
          disabled: false,
          accentCyan: anyAnchored,
          onClick: () => this._dispatchFactionAction(sim, playerTeam, 'toggleAnchor', { unitIds }),
        });
      }
    }

    // 2. Chitin [M] MORPH buttons for selected droid (-> purge) and tank (-> siege / railgun)
    const rosterPolicy = getCampaignChapterRosterForTeam(sim as unknown as CampaignRosterSimLike, playerTeam);
    if (factionId === 'chitin' && ownUnits.length > 0) {
      const teamObj = sim.teams?.[playerTeam] || {};
      const credits = Number(teamObj.credits ?? 0);
      const alloy = Number(teamObj.alloy ?? 0);
      const effCost = (base: number): number =>
        typeof (sim as Record<string, any>).getEffectiveCost === 'function'
          ? (sim as Record<string, any>).getEffectiveCost(playerTeam, base, 'unit')
          : base;
      const canAffordMorph = (fromType: string, toType: string): { ok: boolean; dVtx: number; dAly: number } => {
        const fromDef = resolveUnitDef(fromType, 'chitin') || UNITS[fromType];
        const toDef = resolveUnitDef(toType, 'chitin') || UNITS[toType];
        const dVtx = Math.max(0, effCost(toDef?.cost ?? 0) - effCost(fromDef?.cost ?? 0));
        const dAly = Math.max(0, effCost(toDef?.alloyCost ?? 0) - effCost(fromDef?.alloyCost ?? 0));
        return { ok: credits >= dVtx && alloy >= dAly, dVtx, dAly };
      };
      const hasTech = Boolean(
        (sim.buildings || []).some(
          (b: any) =>
            b &&
            b.team === playerTeam &&
            b.type === 'tech' &&
            b.hp > 0 &&
            (b.buildProgress === undefined || b.buildProgress >= 1)
        )
      );
      const techName = getDefName(BUILDINGS.tech, 'chitin');

      const morphDroids = ownUnits.filter((u) => u && u.type === 'droid' && u.hp > 0 && !(u.morphProgress > 0));
      if (morphDroids.length > 0 && isChitinMorphEarned(rosterPolicy, 'droid', 'purge')) {
        const { ok, dVtx, dAly } = canAffordMorph('droid', 'purge');
        const ready = rosterPolicy ? ok && hasTech : ok;
        const unitIds = morphDroids.map((u) => u.id);
        const purgeShort = getDefShort(UNITS.purge, 'chitin').toUpperCase();
        const purgeName = getDefName(UNITS.purge, 'chitin');
        const purgeCostStr = dAly > 0 ? `$${dVtx} · ${dAly} ALY` : `$${dVtx}`;
        actions.push({
          id: 'faction-morph-purge',
          label: t('uiHud.factionAction.morphLabel', { target: purgeShort }, `MORPH ${purgeShort}`),
          keyHint: formatKeyCodeLabel(this._keybinds?.morph || DEFAULT_KEYBINDS.morph),
          className: 'comic-btn cmd-btn faction-action-btn',
          tone: 'cyan',
          title:
            rosterPolicy && !hasTech
              ? t('uiHud.prereq.requires', { name: techName }, `Requires ${techName}`)
              : t(
                  'uiHud.factionAction.morphTooltip',
                  { name: purgeName, cost: purgeCostStr },
                  `Morph into ${purgeName} (${purgeCostStr})`
                ),
          disabled: !ready,
          accentCyan: ready,
          onClick: () => this._dispatchFactionAction(sim, playerTeam, 'morphUnit', { unitIds, morphType: 'purge' }),
        });
      }

      const morphTanks = ownUnits.filter((u) => u && u.type === 'tank' && u.hp > 0 && !(u.morphProgress > 0));
      if (morphTanks.length > 0) {
        const unitIds = morphTanks.map((u) => u.id);
        const siegeEarned = isChitinMorphEarned(rosterPolicy, 'tank', 'siege');
        const railEarned = isChitinMorphEarned(rosterPolicy, 'tank', 'railgun') && (Boolean(rosterPolicy) || hasTech);
        if (siegeEarned) {
          const siegeCost = canAffordMorph('tank', 'siege');
          const siegeReady = rosterPolicy ? siegeCost.ok && hasTech : siegeCost.ok;
          const siegeShort = getDefShort(UNITS.siege, 'chitin').toUpperCase();
          const siegeName = getDefName(UNITS.siege, 'chitin');
          const siegeCostStr = siegeCost.dAly > 0 ? `$${siegeCost.dVtx} · ${siegeCost.dAly} ALY` : `$${siegeCost.dVtx}`;
          actions.push({
            id: 'faction-morph-siege',
            label: t('uiHud.factionAction.morphLabel', { target: siegeShort }, `MORPH ${siegeShort}`),
            keyHint: railEarned ? null : formatKeyCodeLabel(this._keybinds?.morph || DEFAULT_KEYBINDS.morph),
            className: 'comic-btn cmd-btn faction-action-btn',
            tone: 'cyan',
            title:
              rosterPolicy && !hasTech
                ? t('uiHud.prereq.requires', { name: techName }, `Requires ${techName}`)
                : t(
                    'uiHud.factionAction.morphTooltip',
                    { name: siegeName, cost: siegeCostStr },
                    `Morph into ${siegeName} (${siegeCostStr})`
                  ),
            disabled: !siegeReady,
            accentCyan: siegeReady && !railEarned,
            onClick: () => this._dispatchFactionAction(sim, playerTeam, 'morphUnit', { unitIds, morphType: 'siege' }),
          });
        }
        if (railEarned) {
          const railCost = canAffordMorph('tank', 'railgun');
          const railReady = rosterPolicy ? railCost.ok && hasTech : railCost.ok;
          const railShort = getDefShort(UNITS.railgun, 'chitin').toUpperCase();
          const railName = getDefName(UNITS.railgun, 'chitin');
          const railCostStr = railCost.dAly > 0 ? `$${railCost.dVtx} · ${railCost.dAly} ALY` : `$${railCost.dVtx}`;
          actions.push({
            id: 'faction-morph-railgun',
            label: t('uiHud.factionAction.morphLabel', { target: railShort }, `MORPH ${railShort}`),
            keyHint: formatKeyCodeLabel(this._keybinds?.morph || DEFAULT_KEYBINDS.morph),
            className: 'comic-btn cmd-btn faction-action-btn',
            tone: 'cyan',
            title:
              rosterPolicy && !hasTech
                ? t('uiHud.prereq.requires', { name: techName }, `Requires ${techName}`)
                : t(
                    'uiHud.factionAction.morphTooltip',
                    { name: railName, cost: railCostStr },
                    `Morph into ${railName} (${railCostStr})`
                  ),
            disabled: !railReady,
            accentCyan: railReady,
            onClick: () => this._dispatchFactionAction(sim, playerTeam, 'morphUnit', { unitIds, morphType: 'railgun' }),
          });
        }
      }
    }
    this._appendRustbornActions(
      factionId,
      finishedOwnBuildings,
      rosterPolicy,
      actions,
      sim,
      playerTeam,
      ownUnits,
      uiState
    );

    return actions;
  }

  private _appendRustbornActions(
    factionId: string,
    finishedOwnBuildings: any[],
    rosterPolicy: import('../game/campaign/chapterRoster.js').CampaignChapterRosterPolicy | null,
    actions: {
      id: string;
      label: string;
      keyHint: string | null;
      className: string;
      tone: string;
      title: string;
      disabled: boolean;
      accentCyan?: boolean;
      onClick: () => void;
    }[],
    sim: HudSimLike,
    playerTeam: number,
    ownUnits: any[],
    uiState: Record<string, any>
  ): void {
    // 3. Rustborn [U] PACK RIG (factory/droidbay), [U] DEPLOY (packed trailer), and HARPOON (towrig)
    if (factionId === 'rustborn') {
      const packable = finishedOwnBuildings.find(
        (b) =>
          b &&
          (b.type === 'factory' || b.type === 'droidbay') &&
          !b.packing &&
          (!rosterPolicy || rosterPolicy.packableFacilities.has(b.type as RustbornPackableFacilityType))
      );
      if (packable) {
        const bId = packable.id;
        const packName = getDefName(BUILDINGS[packable.type], 'rustborn');
        actions.push({
          id: 'faction-pack-facility',
          label: t('uiHud.factionAction.packRig', undefined, 'PACK RIG'),
          keyHint: formatKeyCodeLabel(this._keybinds?.packFacility || DEFAULT_KEYBINDS.packFacility),
          className: 'comic-btn cmd-btn faction-action-btn',
          tone: 'cyan',
          title: t(
            'uiHud.factionAction.packRigTooltip',
            { name: packName },
            `Pack ${packName} into mobile convoy trailer`
          ),
          disabled: false,
          accentCyan: true,
          onClick: () => this._dispatchFactionAction(sim, playerTeam, 'packFacility', { buildingId: bId }),
        });
      }

      const packedTrailer = ownUnits.find(
        (u) => u && u.hp > 0 && (u.packedBuildingType === 'factory' || u.packedBuildingType === 'droidbay')
      );
      if (packedTrailer) {
        const uId = packedTrailer.id;
        const bDef = BUILDINGS[packedTrailer.packedBuildingType];
        const deployName = bDef ? getDefName(bDef, 'rustborn') : packedTrailer.packedBuildingType;
        actions.push({
          id: 'faction-deploy-trailer',
          label: t('uiHud.factionAction.deploy', undefined, 'DEPLOY'),
          keyHint: formatKeyCodeLabel(this._keybinds?.packFacility || DEFAULT_KEYBINDS.packFacility),
          className: 'comic-btn cmd-btn faction-action-btn',
          tone: 'cyan',
          title: t('uiHud.factionAction.deployTooltip', { name: deployName }, `Deploy ${deployName}`),
          disabled: false,
          accentCyan: true,
          onClick: () => this._dispatchFactionAction(sim, playerTeam, 'deployTrailer', { unitId: uId, unitIds: [uId] }),
        });
      }

      const towRigs = ownUnits.filter((u) => u && u.type === 'towrig' && u.hp > 0);
      if (towRigs.length > 0) {
        let minCd = Infinity;
        let readyRig: any = null;
        for (const r of towRigs) {
          const cd = Math.max(0, Number(r.harpoonCooldown ?? 0));
          if (cd < minCd) minCd = cd;
          if (cd <= 0.05 && !readyRig) readyRig = r;
        }
        const ready = Boolean(readyRig);
        const unitIds = towRigs.map((r) => r.id);
        const isHarpoonMode = uiState.mode === 'harpoon';
        actions.push({
          id: 'faction-harpoon-target',
          label: isHarpoonMode
            ? t('uiHud.factionAction.harpoonTarget', undefined, 'HARPOON TARGET')
            : ready
              ? t('uiHud.factionAction.harpoon', undefined, 'HARPOON')
              : t('uiHud.factionAction.harpoonCooldown', { sec: Math.ceil(minCd) }, `HARPOON ${Math.ceil(minCd)}s`),
          keyHint: null,
          className: 'comic-btn cmd-btn faction-action-btn',
          tone: 'cyan',
          title: t(
            'uiHud.factionAction.harpoonTooltip',
            undefined,
            'Magnetic Harpoon enemy vehicle (-60% speed, 7.5u range)'
          ),
          disabled: !ready,
          accentCyan: ready && isHarpoonMode,
          onClick: () => {
            if (!readyRig) return;
            const isEnemy = (t: number): boolean =>
              typeof sim.isEnemyTeam === 'function' ? sim.isEnemyTeam(playerTeam, t) : t !== playerTeam;
            let bestTarget: any = null;
            let bestDist = 7.5;
            for (const cand of sim.units || []) {
              if (!cand || cand.hp <= 0 || cand.flying || !isEnemy(cand.team)) continue;
              const uDef = UNITS[cand.type];
              if (cand.category !== 'vehicle' && uDef?.category !== 'vehicle') continue;
              const d = Math.hypot((cand.x ?? 0) - (readyRig.x ?? 0), (cand.z ?? 0) - (readyRig.z ?? 0));
              if (d <= bestDist) {
                bestDist = d;
                bestTarget = cand;
              }
            }
            if (bestTarget) {
              uiState.mode = 'normal';
              this._dispatchFactionAction(sim, playerTeam, 'harpoonTarget', { unitIds, targetId: bestTarget.id });
            } else {
              uiState.mode = isHarpoonMode ? 'normal' : 'harpoon';
              this.cb.onUiClick?.();
            }
          },
        });
      }
    }
  }

  _renderMapObjectInspector(sim: HudSimLike, uiState: Record<string, any>): void {
    const playerTeam = sim.localTeam ?? sim.playerTeam ?? 0;
    const isObserver = this.readOnlyMode || playerTeam < 0;
    const info = siteReadout(sim as unknown as SimulationLike, uiState.selectedMapObject, playerTeam, isObserver);
    if (!info) {
      uiState.selectedMapObject = null;
      this._lastMapObjKey = '';
      this._setHidden('inspCardHidden', this.inspectorCard, true);
      this._lastInspectorKey = '';
      this._lastSquadKey = '';
      this._lastExpKey = '';
      return;
    }

    const accent = info.accentColor || '#f5c438';
    const emblemKey = `mapobj:${info.emblemKey || info.kind}`;
    const pct = clamp(Number(info.barRatio ?? 1) * 100, 0, 100);
    const mapObjKey = `${info.id}|${info.canEject}|${emblemKey}|${info.title || ''}|${info.subtitle || ''}|${accent}|${info.barLabel || ''}|${info.barText || ''}|${info.barClass || ''}|${pct.toFixed(1)}|${(info.badges || []).join(',')}|${info.ringBadge || ''}|${info.benefit || ''}|${info.howToUse || ''}`;
    if (this._lastMapObjKey === mapObjKey) return;
    this._lastMapObjKey = mapObjKey;

    if (this.inspectorCard) {
      this._setHidden('inspCardHidden', this.inspectorCard, false);
      if (this._domCache.inspMapObjCls !== true) {
        this._domCache.inspMapObjCls = true;
        this.inspectorCard.classList.add('is-map-object');
      }
    }
    this._lastSquadKey = '';
    this._lastExpKey = '';

    if (this._lastInspectorKey !== emblemKey && this.inspectorEmblem) {
      this._lastInspectorKey = emblemKey;
      this.inspectorEmblem.innerHTML =
        (info.emblemKey && MAP_OBJECT_EMBLEMS[info.emblemKey]) ||
        MAP_OBJECT_EMBLEMS[info.kind] ||
        EMBLEM_SVGS.squad ||
        '';
    }
    if (this.inspectorEmblem) {
      this._domCache.inspEmblemBorder = accent;
      this.inspectorEmblem.style.borderColor = accent;
      this.inspectorEmblem.style.color = accent;
    }

    this._setText(
      'inspName',
      this.inspectorName,
      info.title || t('uiHud.inspector.mapObject', undefined, 'MAP OBJECT')
    );
    this._setText(
      'inspSub',
      this.inspectorSub,
      info.subtitle || t('uiHud.inspector.interactable', undefined, 'INTERACTABLE')
    );
    if (this.inspectorSub) {
      this._domCache.inspSubColor = accent;
      this.inspectorSub.style.color = accent;
    }
    if (this.inspectorCard) {
      this._domCache.inspCardBorder = accent;
      this.inspectorCard.style.borderColor = accent;
    }

    if (this.inspectorHpRow) {
      if (info.barText || info.barLabel) {
        this._setHidden('inspHpRowHidden', this.inspectorHpRow, false);
        this._setText(
          'inspHpLabel',
          this.inspectorHpLabel,
          info.barLabel || t('uiHud.inspector.infoLabel', undefined, 'INFO')
        );
        if (this.inspectorHpFill) {
          this._setStyleWidth('inspHpW', this.inspectorHpFill, `${pct.toFixed(1)}%`);
          this._setClass('inspHpCls', this.inspectorHpFill, `bar-fill ${info.barClass || 'hp-fill'}`);
        }
        this._setText('inspHpText', this.inspectorHpText, info.barText || '');
      } else {
        this._setHidden('inspHpRowHidden', this.inspectorHpRow, true);
      }
    }

    this._setHidden('inspCargoHidden', this.inspectorCargoRow, true);
    this._setHidden('inspDroneHidden', this.inspectorDroneRow, true);
    if (this.logisticsBays) this.logisticsBays.row.hidden = true;
    if (this.inspectorDesc) this.inspectorDesc.hidden = true;
    if (this.inspectorStats) this.inspectorStats.hidden = true;
    if (this.inspectorBuffs) this.inspectorBuffs.hidden = true;
    this._lastStatsKey = '';
    this._setHidden('inspVetHidden', this.inspectorVet, true);
    this._setHidden('inspKillsHidden', this.inspectorKills, true);
    this._setHidden('inspRadHidden', this.inspectorRad, true);
    this._setHidden('inspEmpHidden', this.inspectorEmp, true);
    this._setHidden('inspPowerHidden', this.inspectorPower, true);
    this._setHidden('inspSquadHidden', this.inspectorSquadStrip, true);

    if (this._expBadgesEl) {
      this._expBadgesEl.replaceChildren();
      if (info.ringBadge) {
        const ringEl = document.createElement('span');
        ringEl.className = 'ch badge map-ring-badge';
        ringEl.textContent = info.ringBadge;
        ringEl.style.borderColor = accent;
        ringEl.style.color = accent;
        this._expBadgesEl.appendChild(ringEl);
      }
      for (const bLabel of info.badges || []) {
        if (!bLabel || bLabel === info.ringBadge) continue;
        const sp = document.createElement('span');
        sp.className = 'ch badge';
        sp.textContent = bLabel;
        this._expBadgesEl.appendChild(sp);
      }
    }
    const eject = this._expActionsEl && info.canEject && !isObserver ? this.cb.onEjectGarrison : undefined;
    if (this._expActionsEl) {
      this._expActionHandlers.clear();
      this._expActionsEl.replaceChildren();
      if (eject) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'comic-btn cmd-btn exp-action exp-eject';
        button.textContent = t('uiHud.expInspector.ejectGarrison', undefined, 'EJECT GARRISON');
        button.addEventListener(
          'click',
          () => {
            if (
              !this.readOnlyMode &&
              uiState.selectedMapObject?.kind === 'garrison' &&
              uiState.selectedMapObject.id === info.id
            )
              eject?.(info.id);
          },
          listenerOptions(this)
        );
        this._expActionsEl.appendChild(button);
      }
    }

    if (this.inspectorHint) {
      this._domCache.inspHintBrief = true;
      this._domCache.inspHintHidden = false;
      this._domCache.inspHintText = undefined;
      this.inspectorHint.classList.add('is-map-brief');
      this.inspectorHint.hidden = false;
      this.inspectorHint.replaceChildren();

      const appendParagraph = (text: string | null | undefined): void => {
        if (!text || !this.inspectorHint) return;
        const row = document.createElement('div');
        row.className = 'inspector-map-row';
        row.textContent = text;
        this.inspectorHint.appendChild(row);
      };

      appendParagraph(info.benefit);
      if (info.howToUse && info.howToUse !== info.benefit) {
        appendParagraph(info.howToUse);
      }
    }

    this._selectedUnfinishedIds = [];
    if (this.cmdAttackMove) this.cmdAttackMove.hidden = true;
    if (this.cmdPatrol) this.cmdPatrol.hidden = true;
    if (this.cmdStop) this.cmdStop.hidden = true;
    if (this.cmdPackYard) this.cmdPackYard.hidden = true;
    if (this.cmdDeployMcv) this.cmdDeployMcv.hidden = true;
    if (this.stanceGroup) this.stanceGroup.hidden = true;
    if (this.cmdReturn) this.cmdReturn.hidden = true;
    if (this.cmdRally) this.cmdRally.hidden = true;
    if (this.cmdPowerToggle) this.cmdPowerToggle.hidden = true;
    if (this.cmdCancelConstruction) this.cmdCancelConstruction.hidden = true;
    if (this.inspectorActionsEl) this.inspectorActionsEl.hidden = !eject;
  }

  _normalizeStance(raw: unknown): string {
    const s = String(raw || 'aggressive').toLowerCase();
    if (s === 'grd' || s === 'guard') return 'guard';
    if (s === 'hld' || s === 'hold') return 'hold';
    return 'aggressive';
  }

  _getUnitVetRank(entity: Record<string, any> | null | undefined, isBuilding = false): number {
    if (isBuilding || !entity) return 0;
    if (typeof entity.veterancy === 'number') return entity.veterancy;
    if (typeof entity.vetRank === 'number') return entity.vetRank;
    if (typeof entity.rank === 'number') return entity.rank;
    const kills = entity.kills || 0;
    let rank = 0;
    for (const v of VETERANCY) {
      if (kills >= v.kills) rank = v.rank;
    }
    return rank;
  }

  _isEnemyTeam(sim: HudSimLike | null | undefined, teamA: number, teamB: number): boolean {
    if (teamA < 0 || teamB < 0 || teamA === teamB) return false;
    if (typeof sim?.isEnemyTeam === 'function') return Boolean(sim.isEnemyTeam(teamA, teamB));
    const a = sim?.teams?.[teamA]?.allianceTeam;
    const b = sim?.teams?.[teamB]?.allianceTeam;
    if (a !== undefined && b !== undefined) return a !== b;
    return true;
  }

  _appendTierUpgradeControl(
    host: HTMLElement,
    spec:
      | {
          mode: 'idle';
          titleText: string;
          costText: string;
          disabled: boolean;
          tooltip: string;
          onClick: () => void;
        }
      | {
          mode: 'upgrading';
          labelText: string;
          pct: number;
          cancelTooltip: string;
          onCancel: () => void;
        }
      | {
          mode: 'max';
          badgeText: string;
        }
  ): void {
    if (spec.mode === 'idle') {
      const bt = document.createElement('button');
      bt.type = 'button';
      bt.className = 'comic-btn cmd-btn yard-upgrade-btn';
      const titleSp = document.createElement('span');
      titleSp.className = 'yard-upg-title';
      titleSp.textContent = spec.titleText;
      const costSp = document.createElement('span');
      costSp.className = 'yard-upg-cost';
      costSp.textContent = spec.costText;
      bt.append(titleSp, costSp);
      bt.disabled = spec.disabled;
      bt.title = spec.tooltip;
      bt.addEventListener('click', spec.onClick, listenerOptions(this));
      host.appendChild(bt);
    } else if (spec.mode === 'upgrading') {
      const { wrap, statusBox, lbl, fill } = this._createUpgradeProgressBox(spec.labelText, spec.pct);
      const cancelBtn = document.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.className = 'comic-btn cmd-btn danger yard-cancel-btn';
      cancelBtn.textContent = t('uiHud.upgrade.cancelBtn', undefined, 'CANCEL UPGRADE');
      cancelBtn.title = spec.cancelTooltip;
      cancelBtn.addEventListener('click', spec.onCancel, listenerOptions(this));
      wrap.append(statusBox, cancelBtn);
      host.appendChild(wrap);
      this._yardProgLabelEl = lbl;
      this._yardProgFillEl = fill;
    } else {
      const maxBadge = document.createElement('span');
      maxBadge.className = 'badge yard-max-badge';
      maxBadge.textContent = spec.badgeText;
      host.appendChild(maxBadge);
    }
  }

  _createUpgradeProgressBox(
    labelText: string,
    pct: number
  ): { wrap: HTMLDivElement; statusBox: HTMLDivElement; lbl: HTMLSpanElement; fill: HTMLDivElement } {
    const wrap = document.createElement('div');
    wrap.className = 'yard-upgrade-wrap';
    const statusBox = document.createElement('div');
    statusBox.className = 'yard-upgrade-status';
    const lbl = document.createElement('span');
    lbl.className = 'yard-upgrade-label';
    lbl.textContent = labelText;
    const track = document.createElement('div');
    track.className = 'yard-upgrade-track';
    const fill = document.createElement('div');
    fill.className = 'yard-upgrade-fill';
    fill.style.width = `${pct}%`;
    track.appendChild(fill);
    statusBox.append(lbl, track);
    return { wrap, statusBox, lbl, fill };
  }

  _getTeamColorHex(sim: HudSimLike | null | undefined, teamId: number): string {
    return resolveHudTeamColorHex(sim, teamId);
  }

  _formatEntityState(entity: Record<string, any>, isBuilding: boolean, omitTier = false): string {
    if (isBuilding) {
      const def = (BUILDINGS as Record<string, HudEntityDef>)[entity.type];
      const isStorageSilo = entity.type === 'silo' || entity.type === 'alloysilo';
      const isFacility = entity.type === 'refinery' || entity.type === 'extractor';
      const tierPrefix = omitTier
        ? ''
        : entity.type === 'yard'
          ? `T${clamp(Math.round(entity.yardTier || 1), 1, 4)} · `
          : isFacility
            ? `T${clamp(Math.round(entity.yardTier || 1), 1, 3)} · `
            : isStorageSilo
              ? `T${clamp(Math.round(entity.yardTier || 1), 1, 2)} · `
              : def?.isWall
                ? t(
                    'uiHud.entityState.wallTierPrefix',
                    { tier: entity.wallTier || 1 },
                    `TIER ${entity.wallTier || 1} · `
                  )
                : '';
      if (entity.buildProgress !== undefined && entity.buildProgress < 1.0) {
        const pct = Math.round(clamp(entity.buildProgress, 0, 1) * 100);
        return `${tierPrefix}${t('uiHud.entityState.constructing', { pct }, `CONSTRUCTING ${pct}%`)}`;
      }
      if ((entity.type === 'yard' || isStorageSilo || isFacility) && (entity.upgradingTier || 0) > 0) {
        const pct = Math.round(clamp(entity.upgradeProgress || 0, 0, 1) * 100);
        return `${tierPrefix}${t('uiHud.entityState.upgrading', { tier: entity.upgradingTier, pct }, `UPGRADING T${entity.upgradingTier} ${pct}%`)}`;
      }
      if (entity.powerDisabled || entity.poweredOff) {
        return `${tierPrefix}${t('uiHud.entityState.poweredDown', undefined, 'POWERED DOWN')}`;
      }
      if (entity.type !== 'wonder' && entity.repairing) {
        return `${tierPrefix}${t('uiHud.entityState.repairing', undefined, 'REPAIRING')}`;
      }
      if (entity.lowPower) {
        return `${tierPrefix}${t('uiHud.entityState.offlineLowPower', undefined, 'OFFLINE — LOW POWER')}`;
      }
      return `${tierPrefix}${t('uiHud.entityState.operational', undefined, 'OPERATIONAL')}`;
    }
    if (entity.type === 'dropship' && entity.pathBlocked) {
      return t('uiHud.place.blockedEntity', undefined, 'BLOCKED · OBSTRUCTED');
    }
    if (entity.anchored) return t('uiHud.entityState.anchored', undefined, 'ANCHORED');
    if (entity.anchorTarget === true) return t('uiHud.entityState.anchoring', undefined, 'ANCHORING');
    const rawState = String(entity.state || 'idle').toLowerCase();
    const fallbackState = rawState.replace(/_/g, ' ').toUpperCase();
    return t(`uiHud.entityState.${rawState}`, undefined, fallbackState);
  }

  _updateDebugPanel(sim: HudSimLike, uiState: Record<string, any>, metrics: Record<string, any>): void {
    if (!this.debugPanel || !this.debugText) return;
    this._setHidden('debugPanel', this.debugPanel, !uiState.showDebug);
    if (!uiState.showDebug) return;

    const units = sim.units?.length || 0;
    const buildings = sim.buildings?.length || 0;
    const totalTeams = sim.teams?.length || 2;
    const aliveTeams = (sim.teams || []).filter((t: Record<string, any>) => t && !t.defeated).length || totalTeams;
    const fps = metrics.fps ? metrics.fps.toFixed(1) : '60.0';
    const simMs = metrics.simMs ? metrics.simMs.toFixed(2) : '0.00';
    const renderMs = metrics.renderMs ? metrics.renderMs.toFixed(2) : '0.00';
    const tick = sim.tick || 0;

    const fpsEl = document.getElementById('dbg-fps');
    const simEl = document.getElementById('dbg-sim');
    const renderEl = document.getElementById('dbg-render');
    const tickEl = document.getElementById('dbg-tick');
    if (fpsEl) fpsEl.textContent = fps;
    // Write only the leading number; the static " ms" unit span stays in place.
    const setLead = (el: HTMLElement | null, v: string): void => {
      const node = el?.firstChild;
      if (node && node.nodeType === 3) {
        if (node.nodeValue !== v) node.nodeValue = v;
      } else if (el) el.textContent = v;
    };
    setLead(simEl, simMs);
    setLead(renderEl, renderMs);
    if (tickEl) tickEl.textContent = String(tick);

    const at = metrics.audioTelemetry as
      | {
          state?: string;
          activeVoices?: number;
          maxGlobalVoices?: number;
          shedLevel?: number;
          underrunCount?: number;
          averageLatencyMs?: number | null;
        }
      | null
      | undefined;
    const baseText =
      `UNITS ${units} · BLDG ${buildings} · TEAMS ${aliveTeams}/${totalTeams} · MAP ${sim.map?.id || sim.mapId || 'rustbasin'}\n` +
      `CAM (${(metrics.camX || 0).toFixed(1)}, ${(metrics.camZ || 0).toFixed(1)}) H=${(metrics.camH || 0).toFixed(1)}`;
    if (at) {
      const lat = at.averageLatencyMs != null ? `${at.averageLatencyMs.toFixed(1)}ms` : 'n/a';
      this.debugText.textContent = `${baseText}\nAUDIO: ${at.state || 'closed'} | VOICES: ${at.activeVoices}/${at.maxGlobalVoices} | SHED: L${at.shedLevel} | UNDERRUNS: ${at.underrunCount} | LAT: ${lat}`;
    } else {
      this.debugText.textContent = baseText;
    }
  }

  renderOverlay(
    sim: HudSimLike | null | undefined,
    camera: { viewProj?: Float32Array | number[] } | null | undefined,
    uiState: Record<string, any>,
    timeSec = 0,
    cachedCssW = 0,
    cachedCssH = 0,
    // Order markers are stamped with the real clock and play in a paused match too.
    markerTimeSec = timeSec
  ): void {
    const canvas = this.overlayCanvas;
    const ctx = this.overlayCtx;
    if (!canvas || !ctx || !camera) return;

    const dpr = window.devicePixelRatio || 1;
    const w = cachedCssW > 1 ? cachedCssW : canvas.clientWidth;
    const h = cachedCssH > 1 ? cachedCssH : canvas.clientHeight;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const viewProj = camera.viewProj;
    if (viewProj && sim) {
      this._drawMapObjectOverlay(ctx, sim, uiState, viewProj, w, h, timeSec);
      this._drawHarvesterTethers(ctx, sim, uiState, viewProj, w, h);
      this._drawWaypointAndPatrolPaths(ctx, sim, uiState, viewProj, w, h);
      if (sim.legends?.active) drawLegendSignals(ctx, sim.legends, sim.localTeam ?? -1, viewProj, w, h);
      this._drawEntityOverlays(ctx, sim, uiState, viewProj, w, h);
      this._drawOrderMarkers(ctx, uiState, viewProj, w, h, markerTimeSec);
      this._drawDoomsdayStrikeReticles(ctx, sim, uiState, viewProj, w, h, timeSec);
      this._drawFtueObjectiveCue(ctx, sim, uiState, viewProj, w, h, timeSec);
      this._drawCampaignObjectivePins(ctx, sim, uiState, viewProj, w, h, timeSec);
      this._drawFloatingPopups(ctx, sim, viewProj, w, h);
    }

    const sem = getSemanticPalette();
    const stdColors = getActiveColorblindMode() === 'normal';

    // Marquee selection box
    const box = uiState.marquee;
    if (box && box.active) {
      const x = Math.min(box.x0, box.x1);
      const y = Math.min(box.y0, box.y1);
      const bw = Math.abs(box.x1 - box.x0);
      const bh = Math.abs(box.y1 - box.y0);

      ctx.fillStyle = 'rgba(139, 255, 84, 0.14)';
      ctx.fillRect(x, y, bw, bh);

      ctx.strokeStyle = '#111318';
      ctx.lineWidth = 4;
      ctx.strokeRect(x, y, bw, bh);

      ctx.strokeStyle = stdColors ? '#a8ff4a' : sem.friendlyHex;
      ctx.lineWidth = 2;
      ctx.strokeRect(x, y, bw, bh);
    }

    // Wall-line drag placement cost & segment readout
    const pl = uiState?.placement;
    if (pl?.active && Array.isArray(pl.lineTiles) && pl.lineTiles.length >= 1) {
      const segs = pl.lineCount || 0;
      const costText =
        pl.lineAlloy > 0
          ? t(
              'uiHud.overlay.wallLineCostAlloy',
              { vtx: pl.lineCost || 0, alloy: pl.lineAlloy },
              `$${pl.lineCost || 0} + ${pl.lineAlloy} ALLOY`
            )
          : `$${pl.lineCost || 0}`;
      const prefix = stdColors ? '' : segs > 0 ? '✓ ' : '✕ ';
      const body =
        segs === 1
          ? t(
              'uiHud.overlay.wallLineSingle',
              { count: segs, cost: costText },
              `WALL LINE: ${segs} SEGMENT · ${costText}`
            )
          : t(
              'uiHud.overlay.wallLinePlural',
              { count: segs, cost: costText },
              `WALL LINE: ${segs} SEGMENTS · ${costText}`
            );
      const label = `${prefix}${body}`;
      ctx.font = '700 12px "Chakra Petch", "JetBrains Mono", monospace';
      const tw = ctx.measureText(label).width;
      const pw = tw + 24;
      const px = Math.round((w - pw) * 0.5);
      const py = Math.max(54, h - 94);
      ctx.fillStyle = 'rgba(10, 15, 24, 0.88)';
      ctx.fillRect(px, py, pw, 28);
      ctx.strokeStyle = segs > 0 ? sem.validHex : sem.invalidHex;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(px, py, pw, 28);
      ctx.fillStyle = stdColors ? (segs > 0 ? '#b8fff0' : '#ffb8b2') : segs > 0 ? sem.validHex : sem.invalidHex;
      ctx.textBaseline = 'middle';
      ctx.fillText(label, px + 12, py + 14);
    }

    ctx.restore();
  }

  _drawHarvesterTethers(
    ctx: CanvasRenderingContext2D,
    sim: HudSimLike,
    uiState: Record<string, any>,
    viewProj: Float32Array | number[],
    w: number,
    h: number
  ): void {
    const selIds: number[] = uiState.selectedIds || [];
    if (selIds.length === 0) return;
    const selectedSet = this._overlaySelectedSet;
    selectedSet.clear();
    for (let i = 0; i < selIds.length; i++) selectedSet.add(selIds[i]);
    const playerTeam = sim.localTeam ?? sim.playerTeam ?? 0;
    const buildings = sim.buildings || [];
    const sem = getSemanticPalette();

    for (const u of sim.units || []) {
      if (!u || u.dead || u.hp <= 0 || u.type !== 'harvester' || u.team !== playerTeam || !selectedSet.has(u.id)) {
        continue;
      }
      const ux = u.wx ?? u.x ?? 0;
      const uz = u.wz ?? u.z ?? 0;
      const uy = (u.wy ?? u.y ?? 0) + 0.65;

      let ref: Record<string, any> | null = null;
      if (u.targetRefineryId != null) {
        for (const b of buildings) {
          if (b && !b.dead && b.hp > 0 && b.type === 'refinery' && b.id === u.targetRefineryId) {
            ref = b;
            break;
          }
        }
      }
      if (!ref) {
        let bestDist = Infinity;
        for (const b of buildings) {
          if (!b || b.dead || b.hp <= 0 || b.team !== u.team || b.type !== 'refinery') continue;
          if (b.buildProgress !== undefined && b.buildProgress < 1.0) continue;
          const bx = b.wx ?? b.x ?? 0;
          const bz = b.wz ?? b.z ?? 0;
          const d = Math.hypot(bx - ux, bz - uz);
          if (d < bestDist) {
            bestDist = d;
            ref = b;
          }
        }
      }
      if (!ref) continue;

      const rx = ref.wx ?? ref.x ?? 0;
      const rz = ref.wz ?? ref.z ?? 0;
      const ry = (ref.wy ?? ref.y ?? 0) + 0.9;
      const uScr = projectToScreen(ux, uy, uz, viewProj, w, h, this._projScratch);
      const rScr = projectToScreen(rx, ry, rz, viewProj, w, h, this._projScratch2);
      if (!uScr || !rScr) continue;
      if (!uScr.visible && !rScr.visible) continue;

      const returning = u.state === 'RETURN_REFINERY' || u.state === 'UNLOADING';
      const lineColor = returning ? sem.neutralHex : sem.allyHex;

      ctx.save();
      ctx.globalAlpha = 0.68;
      ctx.setLineDash([4, 6]);
      ctx.lineCap = 'round';
      ctx.strokeStyle = 'rgba(7, 11, 17, 0.72)';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(uScr.x, uScr.y);
      ctx.lineTo(rScr.x, rScr.y);
      ctx.stroke();

      ctx.strokeStyle = lineColor;
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.setLineDash([]);

      // Small diamond anchor at assigned Refinery
      if (rScr.visible) {
        const d = 4.5;
        ctx.fillStyle = lineColor;
        ctx.strokeStyle = '#111318';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(rScr.x, rScr.y - d);
        ctx.lineTo(rScr.x + d, rScr.y);
        ctx.lineTo(rScr.x, rScr.y + d);
        ctx.lineTo(rScr.x - d, rScr.y);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  _populateOverlaySelectedSet(uiState: Record<string, any>): Set<number> {
    const selectedSet = this._overlaySelectedSet;
    selectedSet.clear();
    const selIds = uiState.selectedIds || [];
    for (let i = 0; i < selIds.length; i++) selectedSet.add(selIds[i]);
    return selectedSet;
  }

  _resolveHpBarFillColor(
    sim: HudSimLike,
    teamId: number,
    playerTeam: number,
    isEnemy: boolean,
    ratio: number,
    sem: ReturnType<typeof getSemanticPalette>
  ): string {
    if (teamId === playerTeam) {
      return ratio > 0.55 ? sem.hpHighHex : ratio > 0.25 ? sem.hpMidHex : sem.hpLowHex;
    }
    if (!isEnemy) return sem.allyHex;
    return (sim.teams?.length || 2) > 2 || getActiveColorblindMode() !== 'normal'
      ? this._getTeamColorHex(sim, teamId)
      : '#e25236';
  }

  _drawOverlayShieldBar(ctx: CanvasRenderingContext2D, bx: number, by: number, bw: number, ratio: number): void {
    const sBy = by - 4;
    ctx.fillStyle = '#111318';
    ctx.fillRect(bx - 1, sBy - 1, bw + 2, 4);
    ctx.fillStyle = '#182836';
    ctx.fillRect(bx, sBy, bw, 2);
    if (ratio > 0) {
      ctx.fillStyle = '#44e8ff';
      ctx.fillRect(bx, sBy, Math.max(1, Math.round(bw * ratio)), 2);
    }
  }

  _drawOverlayDroneReserveBar(
    ctx: CanvasRenderingContext2D,
    bx: number,
    dy: number,
    bw: number,
    scrX: number,
    dRatio: number,
    barFill: string,
    textFill: string,
    label: string,
    showLabel: boolean
  ): void {
    ctx.fillStyle = '#111318';
    ctx.fillRect(bx - 1, dy - 1, bw + 2, 5);
    ctx.fillStyle = barFill;
    ctx.fillRect(bx, dy, Math.round(bw * dRatio), 3);
    if (showLabel) {
      ctx.save();
      ctx.font = 'bold 9px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.lineWidth = 2.6;
      ctx.strokeStyle = '#111318';
      ctx.strokeText(label, scrX, dy + 5);
      ctx.fillStyle = textFill;
      ctx.fillText(label, scrX, dy + 5);
      ctx.restore();
    }
  }

  _traceOverlayDiamond(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
    ctx.moveTo(x, y - r);
    ctx.lineTo(x + r, y);
    ctx.lineTo(x, y + r);
    ctx.lineTo(x - r, y);
    ctx.closePath();
  }

  _getPlayfieldOverlayBounds(w: number, h: number): { minX: number; maxX: number; minY: number; maxY: number } {
    const minX = Math.min(w * 0.35, 326);
    const maxX = Math.max(minX + 40, w - 370);
    const minY = 74;
    const maxY = Math.max(minY + 40, h - 118);
    return { minX, maxX, minY, maxY };
  }

  _computeOffscreenEdgeAnchor(
    scr: { x: number; y: number } | null | undefined,
    wx: number,
    wy: number,
    wz: number,
    viewProj: Float32Array | number[],
    bounds: { minX: number; maxX: number; minY: number; maxY: number }
  ): { ax: number; ay: number; angle: number } {
    const { minX, maxX, minY, maxY } = bounds;
    const fcx = (minX + maxX) * 0.5;
    const fcy = (minY + maxY) * 0.5;
    let dx = 0;
    let dy = -1;
    if (scr) {
      dx = scr.x - fcx;
      dy = scr.y - fcy;
    } else {
      const clipX = viewProj[0] * wx + viewProj[4] * wy + viewProj[8] * wz + viewProj[12];
      const clipY = viewProj[1] * wx + viewProj[5] * wy + viewProj[9] * wz + viewProj[13];
      const clipW = viewProj[3] * wx + viewProj[7] * wy + viewProj[11] * wz + viewProj[15];
      const sign = clipW < 0 ? -1 : 1;
      dx = clipX * sign;
      dy = -clipY * sign;
    }
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len;
    const uy = dy / len;
    const halfW = (maxX - minX) * 0.5;
    const halfH = (maxY - minY) * 0.5;
    const scaleX = Math.abs(ux) > 1e-4 ? halfW / Math.abs(ux) : Infinity;
    const scaleY = Math.abs(uy) > 1e-4 ? halfH / Math.abs(uy) : Infinity;
    const tEdge = Math.min(scaleX, scaleY);
    return {
      ax: clamp(fcx + ux * tEdge, minX, maxX),
      ay: clamp(fcy + uy * tEdge, minY, maxY),
      angle: Math.atan2(uy, ux),
    };
  }

  _drawWaypointAndPatrolPaths(
    ctx: CanvasRenderingContext2D,
    sim: HudSimLike,
    uiState: Record<string, any>,
    viewProj: Float32Array | number[],
    w: number,
    h: number
  ): void {
    const selectedSet = this._populateOverlaySelectedSet(uiState);
    if (selectedSet.size === 0) return;
    const playerTeam = sim.localTeam ?? sim.playerTeam ?? 0;

    for (const u of sim.units || []) {
      if (!u || u.dead || u.hp <= 0 || u.team !== playerTeam || !selectedSet.has(u.id)) continue;

      // Hidden terrain changes must not bend the flight boundary or landing marker.
      const flightHeight =
        u.type === 'dropship'
          ? (x: number, z: number) =>
              sim.fog && !sim.fog.isWorldVisible?.(x, z)
                ? (u.y ?? 0) - (u.hoverHeight ?? 0)
                : (sim.map?.getHeightAtWorld?.(x, z) ?? 0)
          : null;
      if (flightHeight && !this.readOnlyMode) {
        drawAirliftRange(ctx, u as UnitState, viewProj, w, h, flightHeight, this._projScratch);
      }

      const uy = (u.wy ?? u.y ?? 0) + 0.35;
      const pts = getOrderPathPoints(u, sim as unknown as Record<string, any>);
      if (pts.length < 2) continue;
      const projected = [];
      for (const p of pts) {
        const py = flightHeight ? flightHeight(p.x, p.z) : (sim.map?.getHeightAtWorld?.(p.x, p.z) ?? uy);
        const scr = projectToScreen(p.x, py + 0.35, p.z, viewProj, w, h);
        if (scr) projected.push(scr);
      }
      if (projected.length < 2) continue;

      ctx.save();
      ctx.setLineDash([7, 5]);
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.strokeStyle = '#111318';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(projected[0].x, projected[0].y);
      for (let i = 1; i < projected.length; i++) {
        ctx.lineTo(projected[i].x, projected[i].y);
      }
      ctx.stroke();

      ctx.strokeStyle = '#2cf6ff';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.setLineDash([]);

      for (let i = 1; i < projected.length; i++) {
        const pt = projected[i];
        if (!pt.visible) continue;
        ctx.fillStyle = '#2cf6ff';
        ctx.strokeStyle = '#111318';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        this._traceOverlayDiamond(ctx, pt.x, pt.y, 3.3);
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  _drawEntityOverlays(
    ctx: CanvasRenderingContext2D,
    sim: HudSimLike,
    uiState: Record<string, any>,
    viewProj: Float32Array | number[],
    w: number,
    h: number
  ): void {
    const selectedSet = this._populateOverlaySelectedSet(uiState);
    const groupLookup = uiState.unitToGroup || new Map();
    const playerTeam = sim.localTeam ?? sim.playerTeam ?? 0;
    const isVisibleWorld = (wx: number, wz: number): boolean =>
      !sim.fog || typeof sim.fog.isWorldVisible !== 'function' ? true : Boolean(sim.fog.isWorldVisible(wx, wz));
    const hasAiMesh = Boolean(
      sim.hasResearch?.(playerTeam, 'upg_ai_telemetry') ?? sim.teams?.[playerTeam]?.research?.has?.('upg_ai_telemetry')
    );
    this._drawUnitOverlays(
      sim,
      playerTeam,
      isVisibleWorld,
      uiState,
      selectedSet,
      groupLookup,
      hasAiMesh,
      viewProj,
      w,
      h,
      ctx
    );

    // Selected / damaged building health bar + rally line
    // Enemy building bars only appear when the building's footprint is in live vision (FOG_VISIBLE) or ignoreFog.
    const ignoreFog = Boolean(uiState.ignoreFog) || playerTeam < 0;
    const visSim = sim as unknown as VisibilitySimLike;
    for (const b of sim.buildings || []) {
      if (!b || b.dead || b.hp <= 0) continue;
      const isEnemy = this._isEnemyTeam(sim, playerTeam, b.team);
      if (isEnemy && !ignoreFog) {
        if (isEnemySleeperHiddenToViewer(b as unknown as VisibilityBuildingLike, visSim, playerTeam, false)) {
          continue;
        }
        if (sim.fog && !buildingFootprintVisible(sim.fog, b)) {
          continue;
        }
      }

      const isSelected = selectedSet.has(b.id);
      const maxHp = b.maxHp || BUILDINGS[b.type]?.hp || 500;
      const damaged = b.hp < maxHp * 0.99;
      const isConstructing = b.buildProgress !== undefined && b.buildProgress < 1.0;
      const bMaxShield = !isConstructing && b.type !== 'aegis_dome' ? Number(b.maxShieldHp ?? 0) : 0;
      const bCurShield = bMaxShield > 0 ? clamp(Number(b.shieldHp ?? 0), 0, bMaxShield) : 0;
      const bShieldDamaged = bMaxShield > 0 && bCurShield < bMaxShield * 0.99;
      const isHive =
        !isConstructing && (b.type === 'hive' || b.type === 'repairbay') && (b.droneMax || BUILDINGS[b.type]?.droneMax);
      const hiveMax = isHive ? (b.droneMax ?? BUILDINGS[b.type]?.droneMax ?? (b.type === 'repairbay' ? 6 : 80)) : 0;
      const hiveRes = isHive ? Math.floor(b.droneReserve ?? hiveMax) : 0;
      const showHiveDrones = isHive && (isSelected || hiveRes < hiveMax);
      if (!isSelected && !damaged && !bShieldDamaged && !isConstructing && !showHiveDrones) continue;

      const wx = b.wx ?? b.x ?? 0;
      const wy = (b.wy ?? b.y ?? 0) + 3.0;
      const wz = b.wz ?? b.z ?? 0;
      const scr = projectToScreen(wx, wy, wz, viewProj, w, h, this._projScratch);
      if (scr && scr.visible) {
        const bw = isConstructing ? 56 : 42;
        const bx = Math.round(scr.x - bw / 2);
        const by = Math.round(scr.y - 10);

        if (isConstructing) {
          const prog = clamp(b.buildProgress, 0, 1);
          const pct = Math.round(prog * 100);
          const fac = b.faction || sim.teams?.[b.team]?.faction || 'ironbloom';
          const barCol = fac === 'glassbone' ? '#3ef7ff' : fac === 'chitin' ? '#c842ff' : '#f5c438';

          ctx.fillStyle = '#111318';
          ctx.fillRect(bx - 1, by - 1, bw + 2, 8);
          ctx.fillStyle = '#242c38';
          ctx.fillRect(bx, by, bw, 6);
          ctx.fillStyle = barCol;
          ctx.fillRect(bx, by, Math.round(bw * prog), 6);

          ctx.save();
          ctx.font = 'bold 10px ui-monospace, monospace';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'bottom';
          ctx.lineWidth = 3;
          ctx.strokeStyle = '#111318';
          const label = t('uiHud.overlay.buildingPct', { pct }, `BUILDING ${pct}%`);
          ctx.strokeText(label, scr.x, by - 3);
          ctx.fillStyle = barCol;
          ctx.fillText(label, scr.x, by - 3);
          ctx.restore();
        } else {
          const sem = getSemanticPalette();
          if (bMaxShield > 0 && (isSelected || bShieldDamaged || damaged)) {
            this._drawOverlayShieldBar(ctx, bx, by, bw, clamp(bCurShield / bMaxShield, 0, 1));
          }
          const ratio = clamp(b.hp / maxHp, 0, 1);
          ctx.fillStyle = '#111318';
          ctx.fillRect(bx - 1, by - 1, bw + 2, 7);
          ctx.fillStyle = this._resolveHpBarFillColor(sim, b.team, playerTeam, isEnemy, ratio, sem);
          const fillW = Math.round(bw * ratio);
          ctx.fillRect(bx, by, fillW, 5);
          if (ratio <= 0.25 && fillW > 3) {
            ctx.fillStyle = 'rgba(17, 19, 24, 0.55)';
            for (let sx = bx + 2; sx < bx + fillW; sx += 6) {
              ctx.fillRect(sx, by, 2, 5);
            }
          }
          if (isEnemy) {
            ctx.fillStyle = sem.enemyHex;
            ctx.strokeStyle = '#111318';
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(bx - 5, by + 2.5);
            ctx.lineTo(bx - 1, by - 0.5);
            ctx.lineTo(bx - 1, by + 5.5);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
          }

          if (showHiveDrones && hiveMax > 0) {
            const dRatio = clamp(hiveRes / hiveMax, 0, 1);
            const isRepDepot = b.type === 'repairbay';
            this._drawOverlayDroneReserveBar(
              ctx,
              bx,
              by + 7,
              bw,
              scr.x,
              dRatio,
              dRatio < 0.2 ? '#ff6b3d' : isRepDepot ? '#8bff54' : '#3ef7ff',
              dRatio < 0.2 ? '#ff8b5c' : isRepDepot ? '#a8ff7a' : '#9cf8ff',
              isRepDepot
                ? t('uiHud.overlay.repairDrones', { cur: hiveRes, max: hiveMax }, `REPAIR ${hiveRes}/${hiveMax}`)
                : t('uiHud.overlay.drones', { cur: hiveRes, max: hiveMax }, `DRONES ${hiveRes}/${hiveMax}`),
              isSelected || dRatio < 0.99
            );
          }
        }
      }

      const rally = b.rallyPoint || b.rally;
      if (isSelected && b.team === playerTeam && rally) {
        const startScr = projectToScreen(wx, b.y ?? b.wy ?? 0.4, wz, viewProj, w, h, this._projScratch);
        const endScr = projectToScreen(
          rally.x ?? rally.wx,
          0.3,
          rally.z ?? rally.wz,
          viewProj,
          w,
          h,
          this._projScratch2
        );
        if (startScr && endScr) {
          ctx.save();
          ctx.setLineDash([6, 4]);
          ctx.strokeStyle = '#111318';
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.moveTo(startScr.x, startScr.y);
          ctx.lineTo(endScr.x, endScr.y);
          ctx.stroke();

          ctx.strokeStyle = '#f5c438';
          ctx.lineWidth = 2;
          ctx.stroke();
          ctx.setLineDash([]);

          ctx.fillStyle = '#f5c438';
          ctx.strokeStyle = '#111318';
          ctx.lineWidth = 2;
          ctx.beginPath();
          this._traceOverlayDiamond(ctx, endScr.x, endScr.y, 4.3);
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        }
      }
    }

    // Floating HP bars above damaged destroyable Repair Depot Drones
    const semDr = getSemanticPalette();
    const repDrones = sim.repairDrones || [];
    for (let i = 0; i < repDrones.length; i++) {
      const dr = repDrones[i];
      if (!dr || dr.hp <= 0 || dr.hp >= (dr.maxHp || 65)) continue;
      if (dr.team !== playerTeam && !isVisibleWorld(dr.x, dr.z)) continue;
      const scr = projectToScreen(dr.x, (dr.y || 2.4) + 0.55, dr.z, viewProj, w, h, this._projScratch);
      if (!scr || !scr.visible) continue;
      const bw = 18;
      const bx = Math.round(scr.x - bw / 2);
      const by = Math.round(scr.y - 6);
      const ratio = clamp(dr.hp / Math.max(1, dr.maxHp || 65), 0, 1);
      ctx.fillStyle = '#111318';
      ctx.fillRect(bx - 1, by - 1, bw + 2, 4);
      ctx.fillStyle =
        dr.team === playerTeam ? semDr.hpHighHex : getActiveColorblindMode() === 'normal' ? '#e25236' : semDr.enemyHex;
      ctx.fillRect(bx, by, Math.round(bw * ratio), 2);
    }
  }

  private _drawUnitOverlays(
    sim: HudSimLike,
    playerTeam: number,
    isVisibleWorld: (wx: number, wz: number) => boolean,
    uiState: Record<string, any>,
    selectedSet: Set<number>,
    groupLookup: any,
    hasAiMesh: boolean,
    viewProj: number[] | Float32Array<ArrayBufferLike>,
    w: number,
    h: number,
    ctx: CanvasRenderingContext2D
  ): void {
    // Draw control group badges, veterancy stars, AI Telemetry locks & micro HP bars
    for (const u of sim.units || []) {
      if (!u || u.dead || u.hp <= 0) continue;
      const wx = u.wx ?? u.x ?? 0;
      const wz = u.wz ?? u.z ?? 0;
      const isEnemy = this._isEnemyTeam(sim, playerTeam, u.team);
      if (
        isEnemy &&
        (!isVisibleWorld(wx, wz) ||
          isEnemyUnitConcealedToViewer(
            u as VisibilityUnitLike,
            sim as unknown as VisibilitySimLike,
            playerTeam,
            Boolean(uiState.ignoreFog)
          ))
      )
        continue;

      const isSelected = selectedSet.has(u.id);
      const groupNum = groupLookup.get(u.id);
      const vetRank = this._getUnitVetRank(u, false);
      const maxHp = u.maxHp || UNITS[u.type]?.hp || 100;
      const damaged = u.hp < maxHp * 0.99;
      const maxShield = Number(u.maxShieldHp ?? 0);
      const curShield = maxShield > 0 ? clamp(Number(u.shieldHp ?? 0), 0, maxShield) : 0;
      const shieldDamaged = maxShield > 0 && curShield < maxShield * 0.99;
      const hasRad = Boolean(u.takingRad || u.takingRadDamage || u.irradiated || u.corroding || (u.corrosion ?? 0) > 0);
      const isEmp = (u.empTimer ?? 0) > 0.05;
      const isSwarmer = u.type === 'swarmer' && (u.droneMax || UNITS.swarmer?.droneMax);
      const swMax = isSwarmer ? (u.droneMax ?? UNITS.swarmer?.droneMax ?? 120) : 0;
      const swRes = isSwarmer ? Math.floor(u.droneReserve ?? swMax) : 0;
      const showDroneBar = isSwarmer && (isSelected || swRes < swMax);
      const showAiLock = hasAiMesh && isEnemy;
      if (
        !isSelected &&
        !groupNum &&
        !damaged &&
        !shieldDamaged &&
        !hasRad &&
        !isEmp &&
        !showAiLock &&
        !showDroneBar &&
        vetRank <= 0
      )
        continue;

      const wy = (u.wy ?? u.y ?? 0) + (UNITS[u.type]?.flying ? 1.25 : 1.8);
      const scr = projectToScreen(wx, wy, wz, viewProj, w, h, this._projScratch);
      if (!scr || !scr.visible) continue;

      if (showAiLock) {
        ctx.save();
        ctx.strokeStyle = 'rgba(136,239,255,0.64)';
        ctx.lineWidth = 1.1;
        const bsz = 12;
        ctx.beginPath();
        ctx.moveTo(scr.x - bsz, scr.y - 5);
        ctx.lineTo(scr.x - bsz, scr.y - bsz);
        ctx.lineTo(scr.x - 5, scr.y - bsz);
        ctx.moveTo(scr.x + 5, scr.y - bsz);
        ctx.lineTo(scr.x + bsz, scr.y - bsz);
        ctx.lineTo(scr.x + bsz, scr.y - 5);
        ctx.moveTo(scr.x - bsz, scr.y + 5);
        ctx.lineTo(scr.x - bsz, scr.y + bsz);
        ctx.lineTo(scr.x - 5, scr.y + bsz);
        ctx.moveTo(scr.x + 5, scr.y + bsz);
        ctx.lineTo(scr.x + bsz, scr.y + bsz);
        ctx.lineTo(scr.x + bsz, scr.y + 5);
        ctx.stroke();
        ctx.restore();
      }

      if (isSelected || damaged || shieldDamaged || hasRad || showDroneBar) {
        const sem = getSemanticPalette();
        // Only selected units get the full, framed bar. A damaged unit of yours that is not selected gets a slim one.
        const slim = !isSelected && !isEnemy && !showDroneBar;
        const wide = u.type === 'harvester' || u.type === 'siege' || isSwarmer;
        const bw = (wide ? 36 : 26) - (slim ? 10 : 0);
        const bh = slim ? 2 : 4;
        const bx = Math.round(scr.x - bw / 2);
        const by = Math.round(scr.y - 12);
        if (isSelected) {
          const top = by - (maxShield > 0 ? 4 : 0);
          ctx.fillStyle = u.team === playerTeam ? sem.friendlyHex : isEnemy ? sem.enemyHex : sem.allyHex;
          ctx.fillRect(bx - 3, top - 3, bw + 6, by + bh - top + 6);
        }
        if (maxShield > 0 && (isSelected || shieldDamaged || damaged)) {
          this._drawOverlayShieldBar(ctx, bx, by, bw, clamp(curShield / maxShield, 0, 1));
        }
        const ratio = clamp(u.hp / maxHp, 0, 1);
        ctx.fillStyle = '#111318';
        ctx.fillRect(bx - 1, by - 1, bw + 2, bh + 2);
        ctx.fillStyle = this._resolveHpBarFillColor(sim, u.team, playerTeam, isEnemy, ratio, sem);
        const fillW = Math.round(bw * ratio);
        ctx.fillRect(bx, by, fillW, bh);

        // Shape/pattern fallbacks so red/green is never the sole carrier
        if (ratio <= 0.25 && fillW > 2) {
          ctx.fillStyle = 'rgba(17, 19, 24, 0.55)';
          for (let sx = bx + 2; sx < bx + fillW; sx += 5) {
            ctx.fillRect(sx, by, 2, bh);
          }
        }
        if (isEnemy) {
          ctx.fillStyle = sem.enemyHex;
          ctx.strokeStyle = '#111318';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(bx - 4, by + 2);
          ctx.lineTo(bx - 1, by - 1);
          ctx.lineTo(bx - 1, by + 5);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        } else if (u.team !== playerTeam) {
          ctx.fillStyle = sem.allyHex;
          ctx.fillRect(bx - 4, by + 1, 3, 2);
        }

        if (showDroneBar && swMax > 0) {
          const dRatio = clamp(swRes / swMax, 0, 1);
          this._drawOverlayDroneReserveBar(
            ctx,
            bx,
            by + 6,
            bw,
            scr.x,
            dRatio,
            dRatio < 0.2 ? '#ff6b3d' : '#3ef7ff',
            dRatio < 0.2 ? '#ff8b5c' : '#9cf8ff',
            t('uiHud.overlay.drones', { cur: swRes, max: swMax }, `DRONES ${swRes}/${swMax}`),
            isSelected || dRatio < 0.99
          );
        }

        if (hasRad || isEmp) drawConditionGlints(ctx, bx + bw + 5, by + 2, hasRad, isEmp);
      }

      if (vetRank > 0) drawRankGlints(ctx, scr.x, scr.y - (maxShield > 0 ? 22.5 : 17.5), vetRank);

      if (groupNum) {
        ctx.font = 'bold 10px ui-monospace, monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const gx = Math.round(scr.x - 18);
        const gy = Math.round(scr.y - 12);
        ctx.fillStyle = '#111318';
        ctx.fillRect(gx - 6, gy - 6, 12, 12);
        ctx.strokeStyle = '#f5c438';
        ctx.lineWidth = 1.2;
        ctx.strokeRect(gx - 6, gy - 6, 12, 12);
        ctx.fillStyle = '#f5c438';
        ctx.fillText(String(groupNum), gx, gy + 0.5);
      }
    }
  }

  _drawOrderMarkers(
    ctx: CanvasRenderingContext2D,
    uiState: Record<string, any>,
    viewProj: Float32Array | number[],
    w: number,
    h: number,
    timeSec: number
  ): void {
    const markers = uiState.orderMarkers || [];
    const sem = getSemanticPalette();
    // The diamond is an additional attack cue in colour-vision modes.
    const stdColors = getActiveColorblindMode() === 'normal';
    for (let i = markers.length - 1; i >= 0; i--) {
      const m = markers[i];
      const age = timeSec - m.bornAt;
      if (age > 0.85) {
        markers.splice(i, 1);
        continue;
      }
      const t = clamp(age / 0.85, 0, 1);
      const scr = projectToScreen(m.wx, m.wy ?? 0.2, m.wz, viewProj, w, h, this._projScratch);
      if (!scr || !scr.visible) continue;

      if (m.kind === 'sat_scan') {
        drawScanGlint(ctx, scr.x, scr.y, age);
        continue;
      }

      const isAttack = m.kind === 'attack' || m.kind === 'catalyst';
      const isScan = m.kind === 'harvest' || m.kind === 'patrol' || m.kind === 'recon';
      const diamond = isAttack && !stdColors;
      const color = isAttack
        ? sem.enemyHex
        : isScan
          ? stdColors
            ? '#2cf6ff'
            : sem.allyHex
          : m.kind === 'rally'
            ? sem.neutralHex
            : sem.friendlyHex;
      const r = uiState.reducedMotion ? 7 : 5 + 8 * (1 - t) * (1 - t);
      ctx.save();
      ctx.globalAlpha = 0.78 * (1 - t * t);
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.beginPath();
      if (diamond) this._traceOverlayDiamond(ctx, scr.x, scr.y, r);
      else traceOrderTicks(ctx, scr.x, scr.y, r, isAttack);
      ctx.strokeStyle = '#111318';
      ctx.lineWidth = 2.65;
      ctx.stroke();
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.4;
      ctx.stroke();
      ctx.restore();
    }
  }

  _drawFloatingPopups(
    ctx: CanvasRenderingContext2D,
    sim: HudSimLike,
    viewProj: Float32Array | number[],
    w: number,
    h: number
  ): void {
    const popups = sim.popups || sim.floatingTexts;
    if (!popups?.length) return;
    let drawing = false;
    const playerTeam = sim.localTeam ?? sim.playerTeam ?? 0;
    for (const p of popups) {
      const wx = p.wx ?? p.x ?? 0;
      const wz = p.wz ?? p.z ?? 0;
      if (
        p.team !== undefined &&
        this._isEnemyTeam(sim, playerTeam, p.team) &&
        sim.fog?.isWorldVisible &&
        !sim.fog.isWorldVisible(wx, wz)
      ) {
        continue;
      }
      const life = p.life ?? 1.2;
      const age = p.age ?? (p.maxLife ? p.maxLife - life : 0);
      const frac = p.maxLife ? clamp(age / p.maxLife, 0, 1) : clamp(1 - life / 1.4, 0, 1);
      const wy = (p.wy ?? p.y ?? 1.5) + frac * 2.2;
      const scr = projectToScreen(wx, wy, wz, viewProj, w, h, this._projScratch);
      if (!scr || !scr.visible) continue;

      // Resolving a canvas font can flush pending HUD styles. Defer it
      // until a popup has passed both fog and depth checks.
      if (!drawing) {
        drawing = true;
        ctx.save();
        ctx.font = '900 15px "Arial Black", "Trebuchet MS", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineJoin = 'round';
        ctx.lineWidth = 4;
        ctx.strokeStyle = '#111318';
      }
      ctx.globalAlpha = clamp(1 - Math.pow(frac, 2), 0, 1);
      const text = formatPopupText(formatSimPopup(p));
      ctx.strokeText(text, scr.x, scr.y);
      ctx.fillStyle = p.color || '#f5c438';
      ctx.fillText(text, scr.x, scr.y);
    }
    if (drawing) ctx.restore();
  }

  _drawCoverFieldPerimeter(
    ctx: CanvasRenderingContext2D,
    sim: HudSimLike,
    cf: { x: number; z: number; radius: number; damageMult: number },
    viewProj: Float32Array | number[],
    w: number,
    h: number,
    selected: boolean
  ): void {
    const radius = cf.radius || 6.5;
    ctx.save();
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      for (let j = -2; j <= 2; j++) {
        const angle = ((i + j * 0.09) * Math.PI) / 4;
        const x = cf.x + Math.cos(angle) * radius,
          z = cf.z + Math.sin(angle) * radius;
        const y = (sim.map?.getHeightAtWorld?.(x, z) ?? 0) + 0.1;
        const scr = projectToScreen(x, y, z, viewProj, w, h, this._projScratch);
        if (!scr?.visible) break;
        if (j === -2) ctx.moveTo(scr.x, scr.y);
        else ctx.lineTo(scr.x, scr.y);
      }
    }
    ctx.strokeStyle = 'rgba(7,16,22,.61)';
    ctx.lineWidth = selected ? 3 : 2.5;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(131,222,236,.83)';
    ctx.lineWidth = selected ? 1.5 : 1;
    ctx.stroke();
    ctx.restore();
  }

  /** Coach Step 4 cue: a pulsing diamond on the target, or an edge chevron toward it. No text board. */
  _drawFtueObjectiveCue(
    ctx: CanvasRenderingContext2D,
    sim: HudSimLike,
    uiState: Record<string, any>,
    viewProj: Float32Array | number[],
    w: number,
    h: number,
    timeSec: number
  ): void {
    const target = uiState?.ftueTarget as
      | { kind?: string; x: number; z: number; label: string; distanceTiles?: number; attackMoveKey?: string }
      | null
      | undefined;
    if (!target || !Number.isFinite(target.x) || !Number.isFinite(target.z) || w <= 0 || h <= 0) return;

    const wy = (sim.map?.getHeightAtWorld?.(target.x, target.z) ?? 0) + 0.65;
    const scr = projectToScreen(target.x, wy, target.z, viewProj, w, h, this._projScratch);
    const reducedMotion = Boolean(uiState?.reducedMotion);
    const color = target.kind === 'salvage_relay' ? '#f5b93b' : '#2cf6ff';

    const bounds = this._getPlayfieldOverlayBounds(w, h);
    const { minX, maxX, minY, maxY } = bounds;

    if (scr && scr.visible && scr.x >= minX && scr.x <= maxX && scr.y >= minY && scr.y <= maxY) {
      const r = reducedMotion ? 16 : 15 + Math.sin(timeSec * 4.2) * 3;
      ctx.save();
      ctx.strokeStyle = 'rgba(7, 11, 17, 0.85)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      this._traceOverlayDiamond(ctx, scr.x, scr.y, r);
      ctx.stroke();

      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.restore();
      return;
    }

    // Off-screen directional chevron clamped inside unobstructed playfield frame
    const { ax, ay, angle } = this._computeOffscreenEdgeAnchor(scr, target.x, wy, target.z, viewProj, bounds);
    this._drawOffscreenChevron(ctx, ax, ay, angle, color, '#070b11', 10);
  }

  _drawOffscreenChevron(
    ctx: CanvasRenderingContext2D,
    ax: number,
    ay: number,
    angle: number,
    fillHex: string,
    strokeHex: string,
    tipX: number
  ): void {
    ctx.save();
    ctx.translate(ax, ay);
    ctx.rotate(angle);
    ctx.fillStyle = fillHex;
    ctx.strokeStyle = strokeHex;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(tipX, 0);
    ctx.lineTo(-6, -7);
    ctx.lineTo(-3, 0);
    ctx.lineTo(-6, 7);
    ctx.closePath();
    ctx.stroke();
    ctx.fill();
    ctx.restore();
  }

  /** Renders world-space tactical objective beacons, offscreen chevrons, and named actor pills for campaign missions. */
  _drawCampaignObjectivePins(
    ctx: CanvasRenderingContext2D,
    sim: HudSimLike,
    uiState: Record<string, any>,
    viewProj: Float32Array | number[],
    w: number,
    h: number,
    timeSec: number
  ): void {
    const rawSim = sim as unknown as {
      campaignRuntime?: CampaignScenarioEngine | null;
      map?: (CampaignGameMap & { isCampaignMap?: boolean }) | null;
      units?: Array<{ id: number; x: number; y?: number; z: number; hp: number; dead?: boolean; team: number }>;
    };
    const engine = rawSim.campaignRuntime;
    const cmap = rawSim.map;
    if (!engine || !cmap?.isCampaignMap || w <= 0 || h <= 0) return;

    const reducedMotion = Boolean(uiState?.reducedMotion);
    const bounds = this._getPlayfieldOverlayBounds(w, h);
    const { minX, maxX, minY, maxY } = bounds;
    const markers = collectCampaignWorldMarkers(
      engine,
      cmap,
      (sim as { fog?: { isWorldVisible?: (x: number, z: number) => boolean } }).fog
    );

    for (let i = 0; i < markers.length; i++) {
      const m = markers[i];
      const wy = (cmap.getHeightAtWorld?.(m.x, m.z) ?? 0) + (m.height ?? 0.75);
      const scr = projectToScreen(m.x, wy, m.z, viewProj, w, h, this._projScratch);
      const isPrimary = m.tone === 'primary' || m.tone === 'extract';
      const fillHex =
        m.tone === 'extract'
          ? '#9eff38'
          : m.tone === 'primary'
            ? '#2cf6ff'
            : m.tone === 'discovery'
              ? '#ffd878'
              : '#f5b93b';

      if (scr && scr.visible && scr.x >= minX && scr.x <= maxX && scr.y >= minY && scr.y <= maxY) {
        const pulse = reducedMotion ? 0 : Math.sin(timeSec * 3.8 + i * 1.1) * 3.0;
        const r = (isPrimary ? 15 : 11) + pulse;

        ctx.save();
        ctx.strokeStyle = 'rgba(6, 12, 20, 0.9)';
        ctx.lineWidth = 4.5;
        ctx.beginPath();
        this._traceOverlayDiamond(ctx, scr.x, scr.y, r);
        ctx.stroke();

        ctx.strokeStyle = fillHex;
        ctx.lineWidth = 2.2;
        ctx.stroke();

        const text = m.sublabel ? `${m.label} · ${m.sublabel}` : m.label;
        ctx.font = '700 11px "Chakra Petch", "JetBrains Mono", monospace';
        const tw = ctx.measureText(text).width;
        const pw = tw + 16;
        const ph = 22;
        const px = clamp(scr.x - pw * 0.5, minX + 4, maxX - pw - 4);
        const py = clamp(scr.y - r - ph - 8, minY + 4, maxY - ph - 4);

        ctx.fillStyle = isPrimary ? fillHex : 'rgba(8, 15, 24, 0.92)';
        ctx.fillRect(px, py, pw, ph);
        ctx.strokeStyle = isPrimary ? '#06121a' : fillHex;
        ctx.lineWidth = 1.5;
        ctx.strokeRect(px, py, pw, ph);

        ctx.fillStyle = isPrimary ? '#06121a' : fillHex;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(text, px + pw * 0.5, py + ph * 0.5 + 0.5);
        ctx.restore();
      } else if (isPrimary) {
        const { ax, ay, angle } = this._computeOffscreenEdgeAnchor(scr, m.x, wy, m.z, viewProj, bounds);
        this._drawOffscreenChevron(ctx, ax, ay, angle, fillHex, '#06121a', 11);

        ctx.save();
        ctx.font = '700 10px "JetBrains Mono", monospace';
        const tag = `${m.coord}`;
        const tw = ctx.measureText(tag).width + 10;
        const tx = clamp(ax - Math.cos(angle) * 20 - tw * 0.5, minX + 4, maxX - tw - 4);
        const ty = clamp(ay - Math.sin(angle) * 20 - 9, minY + 4, maxY - 20);
        ctx.fillStyle = fillHex;
        ctx.fillRect(tx, ty, tw, 18);
        ctx.strokeStyle = '#06121a';
        ctx.lineWidth = 1.2;
        ctx.strokeRect(tx, ty, tw, 18);
        ctx.fillStyle = '#06121a';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(tag, tx + tw * 0.5, ty + 9.5);
        ctx.restore();
      }
    }

    const flags = engine.getState().flags;
    const namedUnits: Array<{ id: number; label: string }> = [
      { id: Number(flags['ib01:may_bus_unit_id'] ?? 0), label: 'MAY · SHIFT BUS' },
      { id: Number(flags['ib01:brother_bus_unit_id'] ?? 0), label: 'BROTHER · SHIFT BUS' },
      { id: Number(flags['ib01:tack_unit_id'] ?? 0), label: 'TACK' },
    ];
    for (const [k, v] of Object.entries(flags)) {
      if (k.startsWith('campaign:named_unit:') && typeof v === 'string' && v.length > 0) {
        const uid = Number(k.slice('campaign:named_unit:'.length));
        if (uid > 0 && !namedUnits.some((n) => n.id === uid)) {
          namedUnits.push({ id: uid, label: v });
        }
      }
    }
    const labelRects: { x: number; y: number; w: number }[] = [];
    for (const nu of namedUnits) {
      // Ordinary numbered squad members already have selection rings. Reserve
      // overhead labels for the named people, couriers and vehicles in the story.
      if (!nu.id || / (?:#?\d+|ALPHA|BETA)$/.test(nu.label) || nu.label === 'CYBERTRUCK SCOUT') continue;
      const unit = rawSim.units?.find((u) => u && !u.dead && u.hp > 0 && u.id === nu.id);
      if (!unit || unit.team !== engine.playerTeam) continue;
      const uy = (cmap.getHeightAtWorld?.(unit.x, unit.z) ?? 0) + 2.8;
      const scr = projectToScreen(unit.x, uy, unit.z, viewProj, w, h, this._projScratch);
      if (!scr || !scr.visible || scr.x < minX || scr.x > maxX || scr.y < minY || scr.y > maxY) continue;
      ctx.save();
      ctx.font = '700 10px "Chakra Petch", "JetBrains Mono", monospace';
      const tw = ctx.measureText(nu.label).width + 12;
      const px = clamp(scr.x - tw * 0.5, minX, maxX - tw);
      let py = scr.y - 24;
      while (py >= minY && labelRects.some((r) => Math.abs(py - r.y) < 21 && px < r.x + r.w + 4 && px + tw + 4 > r.x))
        py -= 21;
      if (py < minY) {
        ctx.restore();
        continue;
      }
      labelRects.push({ x: px, y: py, w: tw });
      ctx.fillStyle = 'rgba(6, 18, 26, 0.9)';
      ctx.fillRect(px, py, tw, 18);
      ctx.strokeStyle = '#9eff38';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(px, py, tw, 18);
      ctx.fillStyle = '#9eff38';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(nu.label, px + tw * 0.5, py + 9.5);
      ctx.restore();
    }
  }

  /**
   * Renders pulsing red/amber 2D screen-space warning reticles & off-screen chevrons
   * during the 2.5s pre-impact Catalyst Strike windup (#206). Strictly FoW-gated.
   */
  _drawDoomsdayStrikeReticles(
    ctx: CanvasRenderingContext2D,
    sim: HudSimLike,
    uiState: Record<string, any>,
    viewProj: Float32Array | number[],
    w: number,
    h: number,
    timeSec: number
  ): void {
    const playerTeam = sim.localTeam ?? sim.playerTeam ?? 0;
    const ignoreFog = Boolean(uiState?.ignoreFog || playerTeam < 0);
    const strikes = getVisibleDoomsdayStrikes(sim, playerTeam, ignoreFog);
    if (strikes.length === 0 || w <= 0 || h <= 0) return;

    const sem = getSemanticPalette();
    const stdColors = getActiveColorblindMode() === 'normal';
    const redHex = stdColors ? '#ff4757' : sem.enemyHex;
    const amberHex = stdColors ? '#f5b93b' : sem.warningHex;
    const reducedMotion = Boolean(uiState?.reducedMotion);
    const blastRadius = (POWERS.catalyst_strike?.radiusTiles ?? 3.75) * TILE_SIZE;
    const bounds = this._getPlayfieldOverlayBounds(w, h);
    const { minX, maxX, minY, maxY } = bounds;

    for (let sIdx = 0; sIdx < strikes.length; sIdx++) {
      const s = strikes[sIdx];
      const sx = s.x as number;
      const sz = s.z as number;
      const wy = (sim.map?.getHeightAtWorld?.(sx, sz) ?? 0) + 0.35;
      const totalDelay = Math.max(0.1, s.totalDelay || 2.5);
      const rem = Math.max(0, s.delayRemaining);
      const frac = clamp(1 - rem / totalDelay, 0, 1);
      const pulse = reducedMotion ? 0.75 : 0.5 + 0.5 * Math.sin(timeSec * 14 + sIdx * 1.1);
      const col = pulse > 0.5 ? redHex : amberHex;

      const centerScr = projectToScreen(sx, wy, sz, viewProj, w, h, this._projScratch);
      const ringPts: Array<{ x: number; y: number }> = [];
      const steps = 28;
      for (let i = 0; i < steps; i++) {
        const ang = (i / steps) * Math.PI * 2;
        const px = sx + Math.cos(ang) * blastRadius;
        const pz = sz + Math.sin(ang) * blastRadius;
        const py = (sim.map?.getHeightAtWorld?.(px, pz) ?? wy - 0.35) + 0.35;
        const scr = projectToScreen(px, py, pz, viewProj, w, h, this._projScratch2);
        if (scr && scr.visible) ringPts.push({ x: scr.x, y: scr.y });
      }

      if (ringPts.length >= 3 || (centerScr && centerScr.visible)) {
        ctx.save();
        if (ringPts.length >= 3) {
          ctx.beginPath();
          ctx.moveTo(ringPts[0].x, ringPts[0].y);
          for (let i = 1; i < ringPts.length; i++) ctx.lineTo(ringPts[i].x, ringPts[i].y);
          ctx.closePath();
          ctx.fillStyle = `rgba(255, 71, 87, ${(0.08 + 0.1 * pulse).toFixed(2)})`;
          ctx.fill();
          ctx.strokeStyle = 'rgba(7, 11, 17, 0.88)';
          ctx.lineWidth = 4.2;
          ctx.stroke();
          ctx.setLineDash([7, 5]);
          ctx.strokeStyle = col;
          ctx.lineWidth = 2.2;
          ctx.stroke();
          ctx.setLineDash([]);
        }

        // Contracting convergence ring from 1.8x -> 1.0x blastRadius
        const convScale = 1.85 - frac * 0.85;
        const convPts: Array<{ x: number; y: number }> = [];
        for (let i = 0; i < steps; i++) {
          const ang = (i / steps) * Math.PI * 2;
          const px = sx + Math.cos(ang) * blastRadius * convScale;
          const pz = sz + Math.sin(ang) * blastRadius * convScale;
          const py = (sim.map?.getHeightAtWorld?.(px, pz) ?? wy - 0.35) + 0.35;
          const scr = projectToScreen(px, py, pz, viewProj, w, h, this._projScratch2);
          if (scr && scr.visible) convPts.push({ x: scr.x, y: scr.y });
        }
        if (convPts.length >= 3) {
          ctx.beginPath();
          ctx.moveTo(convPts[0].x, convPts[0].y);
          for (let i = 1; i < convPts.length; i++) ctx.lineTo(convPts[i].x, convPts[i].y);
          ctx.closePath();
          ctx.strokeStyle = amberHex;
          ctx.globalAlpha = 0.72;
          ctx.lineWidth = 1.6;
          ctx.stroke();
          ctx.globalAlpha = 1;
        }

        if (centerScr && centerScr.visible) {
          const cx = centerScr.x;
          const cy = centerScr.y;
          const r = 14 + pulse * 4;
          ctx.strokeStyle = '#070b11';
          ctx.lineWidth = 3.5;
          ctx.beginPath();
          ctx.moveTo(cx - r - 5, cy);
          ctx.lineTo(cx - 5, cy);
          ctx.moveTo(cx + 5, cy);
          ctx.lineTo(cx + r + 5, cy);
          ctx.moveTo(cx, cy - r - 5);
          ctx.lineTo(cx, cy - 5);
          ctx.moveTo(cx, cy + 5);
          ctx.lineTo(cx, cy + r + 5);
          ctx.stroke();

          ctx.strokeStyle = col;
          ctx.lineWidth = 1.8;
          ctx.stroke();

          const tag = t('uiHud.overlay.strikeCountdown', { sec: rem.toFixed(1) }, `STRIKE T-${rem.toFixed(1)}s`);
          ctx.font = '800 11px "Chakra Petch", "JetBrains Mono", monospace';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          const tw = ctx.measureText(tag).width;
          const pw = tw + 14;
          const bx = cx - pw * 0.5;
          const by = cy - r - 22;
          ctx.fillStyle = 'rgba(10, 14, 22, 0.9)';
          ctx.fillRect(bx, by, pw, 18);
          ctx.strokeStyle = col;
          ctx.lineWidth = 1.4;
          ctx.strokeRect(bx, by, pw, 18);
          ctx.fillStyle = '#ffffff';
          ctx.fillText(tag, cx, by + 9);
        }
        ctx.restore();
      }

      // Off-screen directional warning chevron so defenders can jump or react immediately
      const inFrame =
        centerScr &&
        centerScr.visible &&
        centerScr.x >= minX &&
        centerScr.x <= maxX &&
        centerScr.y >= minY &&
        centerScr.y <= maxY;
      if (!inFrame) {
        const { ax, ay, angle } = this._computeOffscreenEdgeAnchor(centerScr, sx, wy, sz, viewProj, bounds);

        ctx.save();
        ctx.translate(ax, ay);
        ctx.rotate(angle);
        ctx.fillStyle = col;
        ctx.strokeStyle = '#070b11';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(11, 0);
        ctx.lineTo(-7, -8);
        ctx.lineTo(-3, 0);
        ctx.lineTo(-7, 8);
        ctx.closePath();
        ctx.stroke();
        ctx.fill();
        ctx.restore();
      }
    }
  }

  _drawMapObjectOverlay(
    ctx: CanvasRenderingContext2D,
    sim: HudSimLike,
    uiState: Record<string, any>,
    viewProj: Float32Array | number[],
    w: number,
    h: number,
    timeSec = 0
  ): void {
    const playerTeam = sim.localTeam ?? sim.playerTeam ?? 0;
    const isObserver = this.readOnlyMode || playerTeam < 0;
    const sel = uiState?.selectedMapObject || null;
    const hov = uiState?.hoveredMapObject || null;

    const focus = (ref: typeof sel, selected: boolean) => {
      const info = siteReadout(sim as unknown as SimulationLike, ref, playerTeam, isObserver);
      if (!info) return;
      if (info.cover) this._drawCoverFieldPerimeter(ctx, sim, info.cover, viewProj, w, h, selected);
      const scr = projectToScreen(info.x, info.y, info.z, viewProj, w, h, this._projScratch);
      if (!scr?.visible) return;
      const baseX = scr.x,
        baseY = scr.y;
      const crown = projectToScreen(
        info.x,
        info.y + (PICK_HEIGHT[info.kind] ?? 2),
        info.z,
        viewProj,
        w,
        h,
        this._projScratch
      );
      const crownY = Math.min(baseY - 18, crown?.y ?? baseY);
      if (!selected) {
        paintSiteReadout(ctx, info, baseX, baseY, w, h, crownY);
        return;
      }
      // The selected structure gets a restrained locator. The lower HUD
      // carries the full description, leaving the playfield clear.
      const pulse = uiState.reducedMotion ? 0 : Math.sin(timeSec * 3) * 1.5;
      const x = Math.round(baseX),
        y = Math.round(crownY - 10 + pulse);
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(x - 7, y - 4);
      ctx.lineTo(x, y);
      ctx.lineTo(x + 7, y - 4);
      ctx.strokeStyle = '#08131c';
      ctx.lineWidth = 4;
      ctx.stroke();
      ctx.strokeStyle = info.accentColor;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
    };
    if (sel) focus(sel, true);
    if (hov && (!sel || hov.kind !== sel.kind || hov.id !== sel.id)) focus(hov, false);
  }

  dispose(): void {
    disposeDom(this);
    this.expansionHud?.dispose();
    this.hudV2?.dispose();
    for (const hooks of [this._cardTooltipCleanups, this._dockTooltipCleanups, this._buffTooltipCleanups]) {
      for (const detach of hooks.splice(0)) detach();
    }
    if (this._chatFadeTimer) clearTimeout(this._chatFadeTimer);
    if (this._prereqHighlightTimer) clearTimeout(this._prereqHighlightTimer);
  }
}
