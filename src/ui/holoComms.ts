/**
 * Cortana-Style Faction Holo-Comms Portrait & Signal-Loss Defeat Controller (Issue #14).
 * - Renders 5 faction-matched cyberpunk commander holograms inside `#holo-comms-panel`
 *   with Web Audio `AnalyserNode` waveform reactivity (and animated fallback).
 * - Supports `showTransmission(...)`, escalating Construction Yard damage interference
 *   via `notifyYardDamage(hpRatio)`, and the ~2.2s CRT signal-loss + fade-to-black
 *   defeat sequence via `playSignalLossDefeat(...)` with instant click/Space/Esc skip.
 */

import { reserveButtonLabels } from './domUtils.js';
import { t as tr } from '../i18n/format.js';
import type { FactionId } from '../game/types.js';
import { getFactionCallsign, getHoloCueMeta, lookupFactionDefEntry } from '../game/factionLore.js';
import { HoloPortraitDeck, PORTRAIT_FLAVORS, hash01, syntheticVoiceEnvelope, type PortraitFx } from './holoPortrait.js';

const CAPTION_HISTORY_LIMIT = 40;

export type TransmissionSeverity = 'normal' | 'alert' | 'critical';

export interface HoloFactionProfile {
  id: FactionId;
  callsign: string;
  factionLabel: string;
  primary: string;
  secondary: string;
  glow: string;
  bgTint: string;
}

export interface TransmissionMeta {
  title: string;
  subtitle: string;
  severity: TransmissionSeverity;
  durationMs: number;
}

export interface HoloCommsAudioLike {
  getVoiceAnalyser?: () => AnalyserNode | null;
  getVoiceLevel?: () => number;
  playStaticBurst?: (duration?: number, gain?: number) => boolean;
  fadeOutForDefeat?: (durationSec?: number) => void;
  resetMixAfterDefeat?: () => void;
}

export interface HoloCommsState {
  active: boolean;
  faction: FactionId;
  title: string;
  subtitle: string;
  severity: TransmissionSeverity;
  yardHpRatio: number;
  glitchLevel: number;
  /**
   * Transmission glitch 0..1: follows the voice while a line transmits and settles after.
   * Separate from `glitchLevel` (Yard damage), which stacks on top of it.
   */
  transmitGlitch: number;
  /** What the avatar draws: the faction portrait, or the procedural face until it loads. */
  avatar: 'portrait' | 'procedural';
  defeatActive: boolean;
  captionsEnabled: boolean;
  logOpen: boolean;
  captionCount: number;
  /** Entries logged since the log was last open: the COMMS chip badge. */
  captionUnread: number;
}

export interface CaptionHistoryEntry {
  id: number;
  timeLabel: string;
  faction: FactionId;
  title: string;
  subtitle: string;
  severity: TransmissionSeverity;
}

export interface HoloCommsOptions {
  rootEl?: HTMLElement | null;
  overlayEl?: HTMLElement | null;
  audio?: HoloCommsAudioLike | null;
  defaultFaction?: string;
  externalRenderLoop?: boolean;
  onStateChange?: ((state: HoloCommsState) => void) | null;
}

export const FACTION_HOLO_PROFILES: Readonly<Record<FactionId, HoloFactionProfile>> = Object.freeze({
  ironbloom: {
    id: 'ironbloom',
    callsign: getFactionCallsign('ironbloom'),
    factionLabel: 'IRONBLOOM SYNDICATE',
    primary: '#ff8a38',
    secondary: '#ff3d2e',
    glow: 'rgba(255, 138, 56, 0.42)',
    bgTint: 'rgba(42, 16, 10, 0.84)',
  },
  glassbone: {
    id: 'glassbone',
    callsign: getFactionCallsign('glassbone'),
    factionLabel: 'GLASSBONE COLLECTIVE',
    primary: '#35d8ff',
    secondary: '#f5c438',
    glow: 'rgba(53, 216, 255, 0.45)',
    bgTint: 'rgba(8, 28, 44, 0.84)',
  },
  chitin: {
    id: 'chitin',
    callsign: getFactionCallsign('chitin'),
    factionLabel: 'CHITIN COVENANT',
    primary: '#c842ff',
    secondary: '#9eff38',
    glow: 'rgba(200, 66, 255, 0.44)',
    bgTint: 'rgba(28, 10, 40, 0.84)',
  },
  aurelia: {
    id: 'aurelia',
    callsign: getFactionCallsign('aurelia'),
    factionLabel: 'AURELIA DIRECTORATE',
    primary: '#7ef9ff',
    secondary: '#f6d465',
    glow: 'rgba(126, 249, 255, 0.46)',
    bgTint: 'rgba(14, 26, 46, 0.84)',
  },
  rustborn: {
    id: 'rustborn',
    callsign: getFactionCallsign('rustborn'),
    factionLabel: 'RUSTBORN NOMADS',
    primary: '#f59b2e',
    secondary: '#ff5938',
    glow: 'rgba(245, 155, 46, 0.42)',
    bgTint: 'rgba(34, 20, 10, 0.84)',
  },
});

export const CUE_TRANSMISSION_META: Readonly<Record<string, TransmissionMeta>> = Object.freeze({
  voice_online: {
    title: 'VOICE UPLINK ONLINE',
    subtitle: 'Voice commands are available.',
    severity: 'normal',
    durationMs: 2400,
  },
  voice_cmd_ack: {
    title: 'ORDER CONFIRMED',
    subtitle: 'Carrying out your orders.',
    severity: 'normal',
    durationMs: 1800,
  },
  voice_cmd_denied: {
    title: 'UNABLE TO COMPLY',
    subtitle: 'Insufficient resources or invalid target.',
    severity: 'alert',
    durationMs: 2200,
  },
  yard_under_attack: {
    title: 'CONSTRUCTION YARD HIT',
    subtitle: 'The enemy is firing on our command center!',
    severity: 'alert',
    durationMs: 3200,
  },
  yard_critical: {
    title: 'HQ INTEGRITY CRITICAL',
    subtitle: 'SIGNAL DEGRADING // DEFEND HQ!',
    severity: 'critical',
    durationMs: 3800,
  },
  yard_lost: {
    title: 'COMMAND UPLINK LOST',
    subtitle: '{yard} destroyed.',
    severity: 'critical',
    durationMs: 2600,
  },
  victory_signoff: {
    title: 'SECTOR SECURED',
    subtitle: 'Command confirms we’ve taken the sector.',
    severity: 'normal',
    durationMs: 3600,
  },
  defeat_signoff: {
    title: 'COMMAND SIGNAL LOST',
    subtitle: 'We’ve lost contact with command. Pull back!',
    severity: 'critical',
    durationMs: 2800,
  },
  under_attack: {
    title: 'BASE UNDER ATTACK',
    subtitle: 'Enemy forces are inside the perimeter.',
    severity: 'alert',
    durationMs: 2800,
  },
  unit_under_attack: {
    title: 'FORCES ENGAGED',
    subtitle: 'Friendly units taking fire.',
    severity: 'alert',
    durationMs: 2400,
  },
  harvester_under_attack: {
    title: 'HARVESTER UNDER FIRE',
    subtitle: 'Our harvesters need cover!',
    severity: 'alert',
    durationMs: 2600,
  },
  superweapon_ready: {
    title: 'CATALYST READY',
    subtitle: 'Orbital strike weapon charged.',
    severity: 'normal',
    durationMs: 2800,
  },
  doomsday_built: {
    title: 'DOOMSDAY SILO ONLINE',
    subtitle: 'We’ve detected a new Catalyst silo.',
    severity: 'alert',
    durationMs: 3000,
  },
  doomsday_ready: {
    title: 'CATALYST ARMED',
    subtitle: 'The launcher is ready to fire.',
    severity: 'alert',
    durationMs: 2800,
  },
  doomsday_launch: {
    title: 'CATALYST LAUNCH DETECTED',
    subtitle: 'Impact in 2.5s! Trigger Lockdown or scatter!',
    severity: 'critical',
    durationMs: 3600,
  },
  wonder_stage: {
    title: 'SOVEREIGNTY SPIRE',
    subtitle: 'The Spire is one stage closer to ascendance.',
    severity: 'alert',
    durationMs: 3200,
  },
  orbital_warning: {
    title: 'ORBITAL ALERT',
    subtitle: 'Orbital strike incoming!',
    severity: 'critical',
    durationMs: 3000,
  },
  ion_storm: {
    title: 'ION STORM SURGE',
    subtitle: 'Atmospheric interference rising.',
    severity: 'alert',
    durationMs: 2800,
  },
  low_power: {
    title: 'LOW GRID POWER',
    subtitle: 'Construct additional Turbine Plants.',
    severity: 'alert',
    durationMs: 2600,
  },
  silos_full: {
    title: 'SILOS AT CAPACITY',
    subtitle: 'Build Crystal Silos to store Vitrix.',
    severity: 'normal',
    durationMs: 2400,
  },
  insufficient_funds: {
    title: 'INSUFFICIENT CREDITS',
    subtitle: 'We need more Vitrix.',
    severity: 'alert',
    durationMs: 2000,
  },
  construction_complete: {
    title: 'CONSTRUCTION COMPLETE',
    subtitle: 'The new structure is online.',
    severity: 'normal',
    durationMs: 2200,
  },
  unit_ready: {
    title: 'UNIT DEPLOYED',
    subtitle: 'Reinforcements reporting for duty.',
    severity: 'normal',
    durationMs: 2000,
  },
  research_complete: {
    title: 'RESEARCH COMPLETE',
    subtitle: 'The upgrade is in effect.',
    severity: 'normal',
    durationMs: 2400,
  },
  enemy_detected: {
    title: 'HOSTILE CONTACT',
    subtitle: 'Our sensors picked up enemy forces.',
    severity: 'alert',
    durationMs: 2400,
  },
  relic_detected: {
    title: 'RELIC SIGNATURE',
    subtitle: 'We’ve located an unclaimed Singularity Core.',
    severity: 'normal',
    durationMs: 2600,
  },
  relic_picked_up: {
    title: 'RELIC SECURED',
    subtitle: 'Escort carrier to {yard}.',
    severity: 'normal',
    durationMs: 2400,
  },
  relic_secured: {
    title: 'RELIC SOCKETED',
    subtitle: 'We’re closer to convergence with that Core in place.',
    severity: 'normal',
    durationMs: 2600,
  },
  relic_stolen: {
    title: 'RELIC STOLEN',
    subtitle: 'Intercept hostile carrier!',
    severity: 'critical',
    durationMs: 3000,
  },
  enemy_relic: {
    title: 'HOSTILE RELIC',
    subtitle: 'The enemy is moving a Singularity Core!',
    severity: 'alert',
    durationMs: 2600,
  },
  enemy_relic_socketed: {
    title: 'ENEMY CONVERGENCE',
    subtitle: 'A rival faction has secured a Core at its base!',
    severity: 'critical',
    durationMs: 3000,
  },
  relic_dropped: {
    title: 'RELIC DROPPED',
    subtitle: 'The Core is out in the open.',
    severity: 'alert',
    durationMs: 2400,
  },
  cache_recovered: {
    title: 'CACHE RECOVERED',
    subtitle: 'We’ve collected the supplies from the cache.',
    severity: 'normal',
    durationMs: 2200,
  },
  tech_captured: {
    title: 'TECH CAPTURED',
    subtitle: 'Neutral facility secured.',
    severity: 'normal',
    durationMs: 2400,
  },
  relay_captured: {
    title: 'RELAY CAPTURED',
    subtitle: 'Tactical uplink expanded.',
    severity: 'normal',
    durationMs: 2200,
  },
  bridge_destroyed: {
    title: 'BRIDGE COLLAPSED',
    subtitle: 'The bridge is down. We can’t cross here.',
    severity: 'alert',
    durationMs: 2600,
  },
  wave_telegraph: {
    title: 'BREACH DETECTED',
    subtitle: 'Enemy forces are gathering outside our perimeter.',
    severity: 'alert',
    durationMs: 3000,
  },
  wave_start: {
    title: 'WAVE INBOUND',
    subtitle: 'The enemy column is breaking through!',
    severity: 'alert',
    durationMs: 2800,
  },
  wave_boss: {
    title: 'LEVIATHAN DETECTED',
    subtitle: 'Leviathan command vehicle entering the sector!',
    severity: 'critical',
    durationMs: 3600,
  },
  wave_event: {
    title: 'SECTOR ANOMALY',
    subtitle: 'Conditions are changing along the perimeter.',
    severity: 'alert',
    durationMs: 2800,
  },
  wave_cleared: {
    title: 'WAVE NEUTRALIZED',
    subtitle: 'We’ve got time to reinforce the line before the next wave.',
    severity: 'normal',
    durationMs: 2600,
  },
});

const clamp = (v: number, min: number, max: number): number => Math.max(min, Math.min(max, v));

function escapeHtml(raw: string): string {
  return raw.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}

function normalizeFaction(faction: unknown, fallback: FactionId = 'ironbloom'): FactionId {
  if (typeof faction === 'string') {
    const key = faction.toLowerCase() as FactionId;
    if (key in FACTION_HOLO_PROFILES) return key;
  }
  return fallback in FACTION_HOLO_PROFILES ? fallback : 'ironbloom';
}

export function getHoloFactionLabel(faction: string | null | undefined): string {
  const fac = normalizeFaction(faction);
  const prof = FACTION_HOLO_PROFILES[fac];
  return tr(`comms.faction.${fac}.label`, undefined, prof.factionLabel);
}

export function getTransmissionMetaForCue(cue: unknown, factionId: string | null = null): TransmissionMeta {
  if (!cue || typeof cue !== 'string') {
    return {
      title: tr('comms.fallback.title', undefined, 'COMMAND TRANSMISSION'),
      subtitle: '',
      severity: 'normal',
      durationMs: 2400,
    };
  }
  const key = cue.toLowerCase();
  const rawBase = CUE_TRANSMISSION_META[key];
  // `{yard}` in a base subtitle names the faction's yard ("Escort carrier to Brood Nexus.").
  const yardName =
    lookupFactionDefEntry('yard', factionId)?.name || tr('comms.fallback.yardName', undefined, 'Construction Yard');
  const base = rawBase
    ? {
        ...rawBase,
        title: tr(`comms.cue.${key}.title`, undefined, rawBase.title),
        subtitle: tr(`comms.cue.${key}.subtitle`, { yard: yardName }, rawBase.subtitle),
      }
    : undefined;
  if (factionId) {
    const themed = getHoloCueMeta(key, factionId, base || null);
    if (base) {
      return {
        ...base,
        title: themed.title,
        subtitle: themed.subtitle,
      };
    }
    return {
      title: themed.title,
      subtitle: themed.subtitle,
      severity: 'normal',
      durationMs: 2300,
    };
  }
  if (base) {
    return base;
  }
  return {
    title: key.replaceAll('_', ' ').toUpperCase(),
    subtitle: tr('comms.fallback.subtitle', undefined, 'Tactical command channel.'),
    severity: 'normal',
    durationMs: 2300,
  };
}

export class HoloCommsController {
  doc: Document | null;
  rootEl: HTMLElement | null;
  overlayEl: HTMLElement | null;
  audio: HoloCommsAudioLike | null;
  onStateChange: ((state: HoloCommsState) => void) | null;
  faction: FactionId;
  title: string;
  subtitle: string;
  severity: TransmissionSeverity;
  active: boolean;
  yardHpRatio: number;
  private _lastHpRatio: number;
  private _glitchLevel: number;
  private _explosionFlash: number;
  private _crtSquash: number;
  private _phase: number;
  private _hideTimer: ReturnType<typeof setTimeout> | null;
  private _rafId: number | null;
  private _lastFrameMs: number;
  private _externalLoop: boolean;
  private _lastExternalRenderMs: number;
  private _freqBuf: Uint8Array<ArrayBuffer> | null;
  private _binsBuf: Float32Array;
  private _scanlinesCanvas: HTMLCanvasElement | null;
  private _scanlinesKey: string;
  private _bgGradCache: CanvasGradient | null;
  private _bgGradKey: string;
  private _snowCanvas: HTMLCanvasElement | null;
  private _snowCtx: CanvasRenderingContext2D | null;
  private _snowImg: ImageData | null;
  private _defeatActive: boolean;
  private _defeatRafId: number | null;
  private _defeatTimers: Array<ReturnType<typeof setTimeout>>;
  private _defeatCleanup: (() => void) | null;
  private _defeatCompleteCb: (() => void) | null;
  private _portraits: HoloPortraitDeck;
  /** Seconds left in the current transmit window, and seconds since it opened. */
  private _txRemaining: number;
  private _txClock: number;
  private _transmitGlitch: number;
  private _driveSlow: number;
  private _analyserLive: number;
  private _onsetCount: number;
  private _onsetCooldown: number;
  private _tearT: number;
  private _burstT: number;
  private _slipT: number;
  private _slipDir: number;
  private _avatar: 'portrait' | 'procedural';
  /** Last glitch inputs handed to the portrait (inspected by tests). */
  _lastFx: PortraitFx;
  canvas: HTMLCanvasElement | null;
  /** prefers-reduced-motion: the ring and meter hold still (#137). */
  _reducedMotion: boolean;
  _reducedMotionOverride: boolean | null;
  _meterBars: HTMLElement[];
  captionsEnabled: boolean;
  logOpen: boolean;
  captionHistory: CaptionHistoryEntry[];
  private _captionSeq: number;
  /** Entries logged while the log was closed; opening the log reads them. */
  private _captionUnread: number;
  /** Match clock in seconds for log timestamps; null falls back to the wall clock. */
  private _clockSource: (() => number | null | undefined) | null;
  ctx: CanvasRenderingContext2D | null;
  titleEl: HTMLElement | null;
  subtitleEl: HTMLElement | null;
  factionEl: HTMLElement | null;
  signalEl: HTMLElement | null;
  logBtnEl: HTMLButtonElement | null;
  logDrawerEl: HTMLElement | null;
  logListEl: HTMLElement | null;
  chipLogBtnEl: HTMLButtonElement | null;

  constructor(options: HoloCommsOptions = {}) {
    this.doc = typeof document !== 'undefined' ? document : null;
    this.rootEl = options.rootEl ?? (this.doc ? this.doc.getElementById('holo-comms-panel') : null);
    this.overlayEl = options.overlayEl ?? (this.doc ? this.doc.getElementById('defeat-signal-loss-overlay') : null);
    this.audio = options.audio || null;
    this.onStateChange = typeof options.onStateChange === 'function' ? options.onStateChange : null;

    this.faction = normalizeFaction(options.defaultFaction || 'ironbloom');
    this.title = '';
    this.subtitle = '';
    this.severity = 'normal';
    this.active = false;
    this.yardHpRatio = 1.0;
    this._lastHpRatio = 1.0;
    this._glitchLevel = 0; // 0 = clean, 1 = light, 2 = heavy, 3 = critical
    this._explosionFlash = 0;
    this._crtSquash = 0;
    this._phase = 0;

    this._hideTimer = null;
    this._rafId = null;
    this._lastFrameMs = 0;
    this._externalLoop = Boolean(options.externalRenderLoop ?? false);
    this._lastExternalRenderMs = -Infinity;
    this._freqBuf = null;
    this._binsBuf = new Float32Array(36);
    this._scanlinesCanvas = null;
    this._scanlinesKey = '';
    this._bgGradCache = null;
    this._bgGradKey = '';
    this._snowCanvas = null;
    this._snowCtx = null;
    this._snowImg = null;

    this._defeatActive = false;
    this._defeatRafId = null;
    this._defeatTimers = [];
    this._defeatCleanup = null;
    this._defeatCompleteCb = null;

    this._portraits = new HoloPortraitDeck(this.doc);
    this._txRemaining = 0;
    this._txClock = 0;
    this._transmitGlitch = 0;
    this._driveSlow = 0;
    this._analyserLive = 0;
    this._onsetCount = 0;
    this._onsetCooldown = 0;
    this._tearT = 0;
    this._burstT = 0;
    this._slipT = 0;
    this._slipDir = 1;
    this._avatar = 'procedural';
    this._lastFx = { level: 0, phase: 0, tear: 0, tearSeed: 0, burst: 0, slip: 0, hiccup: 0, still: true };

    this.canvas = null;
    this.ctx = null;
    this.titleEl = null;
    this.subtitleEl = null;
    this.factionEl = null;
    this.signalEl = null;
    this.logBtnEl = null;
    this.logDrawerEl = null;
    this.logListEl = null;
    this.chipLogBtnEl = this.doc ? (this.doc.getElementById('btn-comms-log') as HTMLButtonElement | null) : null;
    reserveButtonLabels(
      this.chipLogBtnEl,
      tr('comms.log.chipOpen', undefined, 'COMMS ▾'),
      tr('comms.log.chipClosed', undefined, 'COMMS'),
      tr('comms.log.chipUnread', { unread: CAPTION_HISTORY_LIMIT }, `COMMS (${CAPTION_HISTORY_LIMIT})`)
    );

    this.captionsEnabled = true;
    this.logOpen = false;
    this.captionHistory = [];
    this._captionSeq = 0;
    this._captionUnread = 0;
    this._clockSource = null;

    this._reducedMotion = false;
    this._reducedMotionOverride = null;
    this._meterBars = [];
    const mq =
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null;
    if (mq) {
      this._reducedMotion = mq.matches;
      mq.addEventListener?.('change', (e) => {
        if (this._reducedMotionOverride === null) {
          this._reducedMotion = e.matches;
        }
      });
    }

    this._bindDom();
    this._applyFactionVars();
  }

  setReducedMotion(enabled: boolean | null): void {
    if (enabled === null) {
      this._reducedMotionOverride = null;
      const mq =
        typeof window !== 'undefined' && typeof window.matchMedia === 'function'
          ? window.matchMedia('(prefers-reduced-motion: reduce)')
          : null;
      this._reducedMotion = Boolean(mq?.matches);
      return;
    }
    this._reducedMotionOverride = Boolean(enabled);
    this._reducedMotion = Boolean(enabled);
  }

  setCaptionsEnabled(enabled: boolean): void {
    this.captionsEnabled = Boolean(enabled);
    if (!this.captionsEnabled && this.logOpen) {
      this.toggleCaptionLog(false);
    }
    this._syncCaptionLogUi();
    this._emitState();
  }

  getCaptionHistory(): readonly CaptionHistoryEntry[] {
    return this.captionHistory;
  }

  toggleCaptionLog(open?: boolean): boolean {
    const next = open === undefined ? !this.logOpen : Boolean(open);
    this.logOpen = next;
    // Opening the log reads every entry; the history itself stays until the match resets.
    if (next) this._captionUnread = 0;
    this._syncCaptionLogUi();
    this._emitState();
    return this.logOpen;
  }

  clearCaptionHistory(): void {
    this.captionHistory = [];
    this._captionUnread = 0;
    this._syncCaptionLogUi();
    this._emitState();
  }

  /** Timestamps log entries with the match clock (seconds) instead of the wall clock. */
  setClockSource(source: (() => number | null | undefined) | null): void {
    this._clockSource = typeof source === 'function' ? source : null;
  }

  setAudioEngine(audio: HoloCommsAudioLike | null): void {
    this.audio = audio || null;
  }

  /** Start loading a faction's portrait (match start, or first open). Never blocks. */
  preloadPortrait(faction: string): void {
    this._portraits.request(normalizeFaction(faction, this.faction));
  }

  setExternalLoop(enabled: boolean): void {
    this._externalLoop = Boolean(enabled);
    if (this._externalLoop) {
      this._stopLoop();
    }
  }

  _bindDom(): void {
    if (!this.rootEl || !this.doc) return;
    if (!this.rootEl.querySelector('canvas')) {
      const linkOk = escapeHtml(tr('comms.signal.ok', undefined, 'LINK OK'));
      const logBtnLabel = escapeHtml(tr('comms.log.btnLabel', undefined, 'LOG'));
      const logBtnAria = escapeHtml(tr('comms.log.btnAria', undefined, 'Toggle caption history log'));
      const drawerAria = escapeHtml(tr('comms.log.drawerAria', undefined, 'Comms Caption History'));
      const logHeading = escapeHtml(tr('comms.log.heading', undefined, 'COMMS LOG'));
      const closeAria = escapeHtml(tr('comms.log.closeAria', undefined, 'Close caption log'));
      this.rootEl.innerHTML = `
        <div class="holo-comms-frame">
          <div class="holo-comms-viewport">
            <canvas class="holo-comms-canvas" width="156" height="156" aria-hidden="true"></canvas>
            <div class="holo-comms-scanlines" aria-hidden="true"></div>
          </div>
          <div class="holo-comms-meta">
            <div class="holo-comms-header">
              <span class="holo-comms-faction"></span>
              <span class="holo-comms-meter" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i><i></i></span>
              <span class="holo-comms-signal">${linkOk}</span>
              <button type="button" class="bt holo-comms-log-btn" aria-expanded="false" aria-label="${logBtnAria}">${logBtnLabel}</button>
            </div>
            <div class="holo-comms-title"></div>
            <div class="holo-comms-subtitle"></div>
          </div>
        </div>
        <div class="holo-comms-log-drawer" role="log" aria-live="off" aria-label="${drawerAria}" hidden>
          <div class="holo-comms-log-head">
            <span class="lb">${logHeading}</span>
            <button type="button" class="bt holo-comms-log-close" aria-label="${closeAria}">✕</button>
          </div>
          <div class="holo-comms-log-list"></div>
        </div>
      `;
    }
    this.canvas = (this.rootEl.querySelector('.holo-comms-canvas') ||
      this.rootEl.querySelector('canvas')) as HTMLCanvasElement | null;
    try {
      this.ctx = this.canvas?.getContext?.('2d') || null;
    } catch {
      this.ctx = null;
    }
    this.titleEl = this.rootEl.querySelector('.holo-comms-title');
    this.subtitleEl = this.rootEl.querySelector('.holo-comms-subtitle');
    this.factionEl = this.rootEl.querySelector('.holo-comms-faction');
    this.signalEl = this.rootEl.querySelector('.holo-comms-signal');
    this.logBtnEl = this.rootEl.querySelector('.holo-comms-log-btn') as HTMLButtonElement | null;
    this.logDrawerEl = this.rootEl.querySelector('.holo-comms-log-drawer');
    this.logListEl = this.rootEl.querySelector('.holo-comms-log-list');
    const closeBtn = this.rootEl.querySelector('.holo-comms-log-close') as HTMLButtonElement | null;
    this.logBtnEl?.addEventListener?.('click', () => {
      this.toggleCaptionLog();
    });
    closeBtn?.addEventListener?.('click', () => {
      this.toggleCaptionLog(false);
    });
    this.chipLogBtnEl?.addEventListener?.('click', () => {
      this.toggleCaptionLog();
    });
    // Guarded: headless hosts may hand in a root with querySelector only.
    this._meterBars =
      typeof this.rootEl.querySelectorAll === 'function'
        ? Array.from(this.rootEl.querySelectorAll<HTMLElement>('.holo-comms-meter > i'))
        : [];
    this._syncCaptionLogUi();
  }

  private _formatCaptionTime(): string {
    let matchSec: number | null = null;
    try {
      const raw = this._clockSource?.();
      if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 0) matchSec = raw;
    } catch {
      matchSec = null;
    }
    if (matchSec !== null) {
      const t = Math.floor(matchSec);
      return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
    }
    const d = new Date();
    const mm = String(d.getMinutes()).padStart(2, '0');
    const ss = String(d.getSeconds()).padStart(2, '0');
    return `${mm}:${ss}`;
  }

  private _recordCaptionEntry(
    faction: FactionId,
    title: string,
    subtitle: string,
    severity: TransmissionSeverity
  ): void {
    const cleanTitle = String(title || '').trim();
    const cleanSub = String(subtitle || '').trim();
    if (!cleanTitle && !cleanSub) return;
    const entry: CaptionHistoryEntry = {
      id: ++this._captionSeq,
      timeLabel: this._formatCaptionTime(),
      faction,
      title: cleanTitle,
      subtitle: cleanSub,
      severity,
    };
    this.captionHistory.push(entry);
    if (this.captionHistory.length > CAPTION_HISTORY_LIMIT) {
      this.captionHistory.shift();
    }
    if (!(this.logOpen && this.captionsEnabled)) {
      this._captionUnread = Math.min(this.captionHistory.length, (this._captionUnread || 0) + 1);
    }
    this._syncCaptionLogUi();
  }

  private _syncCaptionLogUi(): void {
    const showControls = this.captionsEnabled && this.captionHistory.length > 0;
    if (this.chipLogBtnEl) {
      const unread = this.logOpen ? 0 : this._captionUnread || 0;
      this.chipLogBtnEl.hidden = !showControls;
      this.chipLogBtnEl.setAttribute?.('aria-pressed', String(this.logOpen));
      this.chipLogBtnEl.setAttribute?.(
        'aria-label',
        unread > 0
          ? tr('comms.log.chipAriaUnread', { unread }, `Toggle comms caption history, ${unread} unread`)
          : tr('comms.log.chipAria', undefined, 'Toggle comms caption history')
      );
      this.chipLogBtnEl.classList?.toggle?.('has-unread', unread > 0);
      this.chipLogBtnEl.textContent = this.logOpen
        ? tr('comms.log.chipOpen', undefined, 'COMMS ▾')
        : unread > 0
          ? tr('comms.log.chipUnread', { unread }, `COMMS (${unread})`)
          : tr('comms.log.chipClosed', undefined, 'COMMS');
    }
    if (this.logBtnEl) {
      this.logBtnEl.hidden = !this.captionsEnabled;
      this.logBtnEl.setAttribute?.('aria-expanded', String(this.logOpen));
      this.logBtnEl.setAttribute?.('aria-label', tr('comms.log.btnAria', undefined, 'Toggle caption history log'));
      this.logBtnEl.textContent = tr('comms.log.btnLabel', undefined, 'LOG');
      this.logBtnEl.classList?.toggle?.('on', this.logOpen);
    }
    if (this.rootEl) {
      this.rootEl.classList?.toggle?.('is-log-open', this.logOpen && this.captionsEnabled);
      this.rootEl.classList?.toggle?.('has-captions-off', !this.captionsEnabled);
      if (this.logOpen && this.captionsEnabled) {
        this.rootEl.hidden = false;
        this.rootEl.setAttribute?.('aria-hidden', 'false');
      }
    }
    if (this.logDrawerEl) {
      this.logDrawerEl.hidden = !(this.logOpen && this.captionsEnabled);
    }
    if (this.logListEl && this.doc && typeof this.doc.createElement === 'function') {
      this.logListEl.replaceChildren?.();
      if (this.captionHistory.length === 0) {
        const empty = this.doc.createElement('div');
        empty.className = 'holo-comms-log-empty';
        empty.textContent = tr('comms.log.empty', undefined, 'No transmissions logged.');
        this.logListEl.appendChild?.(empty);
      } else {
        for (const item of this.captionHistory) {
          const row = this.doc.createElement('div');
          row.className = `holo-comms-log-item is-${item.severity}`;
          const meta = this.doc.createElement('div');
          meta.className = 'holo-comms-log-meta';
          const ts = this.doc.createElement('span');
          ts.className = 'nm holo-comms-log-time';
          ts.textContent = item.timeLabel;
          const ttl = this.doc.createElement('span');
          ttl.className = 'holo-comms-log-title';
          ttl.textContent = item.title;
          meta.append?.(ts, ttl);
          const body = this.doc.createElement('div');
          body.className = 'holo-comms-log-text';
          body.textContent = item.subtitle;
          row.append?.(meta, body);
          this.logListEl.appendChild?.(row);
        }
        this.logListEl.scrollTop = this.logListEl.scrollHeight || 0;
      }
    }
  }

  /** Seven voice-meter bars from the spectrum bins (#137); still under reduced motion. */
  private _updateMeter(bins: Float32Array, level: number): void {
    const bars = this._meterBars;
    if (bars.length === 0) return;
    const per = Math.max(1, Math.floor(bins.length / bars.length));
    for (let i = 0; i < bars.length; i++) {
      let acc = 0;
      for (let j = 0; j < per; j++) acc += bins[i * per + j] || 0;
      const v = this._reducedMotion ? 0.35 : clamp((acc / per) * 0.7 + level * 0.3, 0.08, 1);
      const pct = `${Math.round(v * 100)}%`;
      if (bars[i].style.height !== pct) bars[i].style.height = pct;
    }
  }

  _applyFactionVars(): void {
    if (!this.rootEl) return;
    const prof = FACTION_HOLO_PROFILES[this.faction] || FACTION_HOLO_PROFILES.ironbloom;
    this.rootEl.dataset.faction = prof.id;
    this.rootEl.style?.setProperty?.('--holo-primary', prof.primary);
    this.rootEl.style?.setProperty?.('--holo-secondary', prof.secondary);
    this.rootEl.style?.setProperty?.('--holo-glow', prof.glow);
    this.rootEl.style?.setProperty?.('--holo-bg', prof.bgTint);
    if (this.factionEl) {
      this.factionEl.textContent = getFactionCallsign(prof.id);
    }
  }

  _clearHideTimer(): void {
    if (this._hideTimer !== null) {
      clearTimeout(this._hideTimer);
      this._hideTimer = null;
    }
  }

  /**
   * Open or update the holographic commander transmission card.
   */
  showTransmission({
    faction,
    title,
    subtitle,
    durationMs,
    severity,
    cue = null,
    transmitMs,
    captions,
  }: {
    faction?: string;
    title?: string;
    subtitle?: string;
    durationMs?: number;
    severity?: TransmissionSeverity;
    cue?: string | null;
    /** How long the line itself transmits (the voice clip); the rest of the card is calm. */
    transmitMs?: number;
    /**
     * False for a voiced line while the player has captions off: the card, portrait and glitch
     * still show, but the caption text stays empty and the line is not logged.
     */
    captions?: boolean;
  } = {}): void {
    if (this._defeatActive && severity !== 'critical') return;

    this.faction = normalizeFaction(faction || this.faction, this.faction);
    const cueMeta = cue ? getTransmissionMetaForCue(cue, this.faction) : null;
    this.title = title ?? cueMeta?.title ?? tr('comms.fallback.uplinkTitle', undefined, 'COMMAND UPLINK');
    this.subtitle = subtitle ?? cueMeta?.subtitle ?? '';
    this.severity = severity || cueMeta?.severity || 'normal';
    const showMs = Math.max(400, Number(durationMs ?? cueMeta?.durationMs ?? 2500));

    this._applyFactionVars();
    this._portraits.request(this.faction);
    // The transmit window drives the glitch. A voice line passes its own length; otherwise the
    // card transmits for most of its time on screen and goes calm for the tail.
    const txMs =
      Number.isFinite(transmitMs) && Number(transmitMs) > 0 ? Number(transmitMs) : clamp(showMs * 0.62, 700, 2600);
    if (this._txRemaining <= 0) this._txClock = 0;
    this._txRemaining = Math.max(this._txRemaining, Math.min(txMs, showMs) / 1000);
    this.active = true;

    if (this.rootEl) {
      this.rootEl.hidden = false;
      this.rootEl.setAttribute?.('aria-hidden', 'false');
      this.rootEl.dataset.severity = this.severity;
      if (!this._defeatActive) {
        this.rootEl.classList?.remove('is-signal-cut');
      }
      this.rootEl.classList?.add('is-active');
      this.rootEl.classList?.toggle('is-severity-alert', this.severity === 'alert');
      this.rootEl.classList?.toggle('is-severity-critical', this.severity === 'critical');
    }
    const showCaption = captions === undefined ? this.captionsEnabled : captions !== false;
    if (this.titleEl) this.titleEl.textContent = this.title;
    if (this.subtitleEl) this.subtitleEl.textContent = showCaption ? this.subtitle : '';
    this.rootEl?.classList?.toggle?.('is-caption-hidden', !showCaption);
    this._syncSignalBadge();
    if (showCaption) {
      this._recordCaptionEntry(this.faction, this.title, this.subtitle, this.severity);
    }

    this._clearHideTimer();
    if (!this._defeatActive) {
      this._hideTimer = setTimeout(() => {
        this._hideTimer = null;
        if (!this._defeatActive) {
          this.hideTransmission();
        }
      }, showMs);
    }

    this._startLoop();
    this._drawFrame(0.016);
    this._emitState();
  }

  hideTransmission(): void {
    this._clearHideTimer();
    this.active = false;
    this._txRemaining = 0;
    this._txClock = 0;
    this._transmitGlitch = 0;
    this._driveSlow = 0;
    this._analyserLive = 0;
    this._tearT = 0;
    this._burstT = 0;
    this._slipT = 0;
    if (this.rootEl) {
      this.rootEl.classList?.remove('is-active', 'is-severity-alert', 'is-severity-critical');
      if (!this.logOpen || !this.captionsEnabled) {
        this.rootEl.setAttribute?.('aria-hidden', 'true');
      }
    }
    this._stopLoop();
    this._emitState();
  }

  _syncSignalBadge(): void {
    if (!this.signalEl) return;
    if (this._glitchLevel >= 3) {
      this.signalEl.textContent = tr('comms.signal.critical', undefined, 'SIGNAL CRITICAL');
    } else if (this._glitchLevel === 2) {
      this.signalEl.textContent = tr('comms.signal.degrading', undefined, 'SIGNAL DEGRADING');
    } else if (this._glitchLevel === 1) {
      this.signalEl.textContent = tr('comms.signal.interference', undefined, 'INTERFERENCE');
    } else {
      this.signalEl.textContent = tr('comms.signal.ok', undefined, 'LINK OK');
    }
  }

  /**
   * Escalate holographic glitch, shake, and explosion interference based on Yard HP ratio.
   */
  notifyYardDamage(hpRatio: number, opts: { faction?: string; forceOpen?: boolean; durationMs?: number } = {}): void {
    const ratio = clamp(Number.isFinite(hpRatio) ? hpRatio : 1.0, 0, 1);
    const prev = this._lastHpRatio;
    this.yardHpRatio = ratio;
    if (ratio < prev - 0.01) {
      this._explosionFlash = 1.0;
    }
    this._lastHpRatio = ratio;

    let nextLevel = 0;
    let signalState = 'nominal';
    if (ratio <= 0.25) {
      nextLevel = 3;
      signalState = 'critical';
    } else if (ratio <= 0.5) {
      nextLevel = 2;
      signalState = 'degraded';
    } else if (ratio < 0.995) {
      nextLevel = 1;
      signalState = 'interference';
    }
    this._glitchLevel = nextLevel;

    if (this.rootEl) {
      this.rootEl.dataset.signal = signalState;
      this.rootEl.classList?.toggle('is-glitch-light', nextLevel === 1);
      this.rootEl.classList?.toggle('is-glitch-heavy', nextLevel >= 2);
      this.rootEl.classList?.toggle('is-critical', nextLevel >= 3);
    }
    this._syncSignalBadge();

    if (nextLevel > 0 && opts.forceOpen !== false && !this._defeatActive) {
      const fac = opts.faction || this.faction;
      const yard = lookupFactionDefEntry('yard', fac);
      const critical = getTransmissionMetaForCue('yard_critical', fac);
      const yardShort = yard?.short || tr('comms.fallback.hqShort', undefined, 'HQ');
      const yardFull = yard?.name || tr('comms.fallback.yardName', undefined, 'Construction Yard');
      const title =
        nextLevel >= 3
          ? critical.title
          : nextLevel === 2
            ? tr('comms.yardDamage.heavyTitle', { yard: yardShort }, `${yardShort} TAKING HEAVY FIRE`)
            : tr('comms.yardDamage.lightTitle', undefined, 'PERIMETER IMPACT');
      const subtitle =
        nextLevel >= 3
          ? critical.subtitle
          : nextLevel === 2
            ? tr('comms.yardDamage.heavySubtitle', undefined, 'Structural armor below 50%!')
            : tr('comms.yardDamage.lightSubtitle', { yard: yardFull }, `${yardFull} under attack.`);
      this.showTransmission({
        faction: fac,
        title,
        subtitle,
        durationMs: opts.durationMs ?? (nextLevel >= 3 ? 3600 : 2800),
        severity: nextLevel >= 3 ? 'critical' : 'alert',
      });
    } else {
      this._emitState();
    }
  }

  clearYardDamage(): void {
    this.yardHpRatio = 1.0;
    this._lastHpRatio = 1.0;
    this._glitchLevel = 0;
    this._explosionFlash = 0;
    if (this.rootEl) {
      this.rootEl.dataset.signal = 'nominal';
      this.rootEl.classList?.remove('is-glitch-light', 'is-glitch-heavy', 'is-critical');
    }
    this._syncSignalBadge();
    this._emitState();
  }

  /**
   * Run the ~2.2s Yard-destruction signal cut + static snow + fade-to-black sequence
   * before opening `#endgame-dialog`. Supports instant skip via click, Space, or Escape.
   */
  playSignalLossDefeat({
    faction,
    overlayEl = null,
    onComplete = null,
    durationMs = 2200,
  }: {
    faction?: string;
    overlayEl?: HTMLElement | null;
    onComplete?: (() => void) | null;
    durationMs?: number;
  } = {}): void {
    if (this._defeatActive) return;
    this._defeatActive = true;
    this._clearHideTimer();

    const targetOverlay =
      overlayEl ||
      this.overlayEl ||
      this.doc?.getElementById('defeat-signal-loss-overlay') ||
      this.doc?.getElementById('cinematic-fade-overlay') ||
      null;
    this.overlayEl = targetOverlay;
    this._defeatCompleteCb = typeof onComplete === 'function' ? onComplete : null;

    if (faction) {
      this.faction = normalizeFaction(faction, this.faction);
    }
    this._glitchLevel = 3;
    this._explosionFlash = 1.0;
    this._crtSquash = 0;

    if (this.rootEl) {
      this.rootEl.dataset.signal = 'critical';
      this.rootEl.classList?.remove('is-signal-cut');
      this.rootEl.classList?.add('is-active', 'is-glitch-heavy', 'is-critical');
    }
    const defeatTitle = tr('comms.defeat.title', undefined, 'CRITICAL FAILURE');
    const defeatSubtitle = tr('comms.defeat.subtitle', undefined, 'COMMAND UPLINK LOST');
    const defeatBanner = tr('comms.defeat.banner', undefined, 'CRITICAL FAILURE // COMMAND UPLINK LOST');
    const defeatSkipHint = tr('comms.defeat.skipHint', undefined, 'Click or press [Space] / [Esc] to continue');
    this.showTransmission({
      faction: this.faction,
      title: defeatTitle,
      subtitle: defeatSubtitle,
      durationMs: durationMs + 500,
      severity: 'critical',
    });

    this.audio?.playStaticBurst?.(0.85, 0.52);
    this.audio?.fadeOutForDefeat?.(durationMs / 1000);

    let staticCanvas: HTMLCanvasElement | null = null;
    let staticCtx: CanvasRenderingContext2D | null = null;
    let statusLabel: HTMLElement | null = null;
    if (targetOverlay) {
      if (!targetOverlay.querySelector('canvas') && !targetOverlay.querySelector('.defeat-signal-label')) {
        targetOverlay.innerHTML = `
          <canvas class="defeat-static-canvas" width="320" height="180" aria-hidden="true"></canvas>
          <div class="defeat-signal-hud">
            <div class="defeat-signal-label">${escapeHtml(defeatBanner)}</div>
            <div class="defeat-skip-hint">${escapeHtml(defeatSkipHint)}</div>
          </div>
        `;
      }
      staticCanvas = (targetOverlay.querySelector('.defeat-static-canvas') ||
        targetOverlay.querySelector('canvas')) as HTMLCanvasElement | null;
      try {
        staticCtx = staticCanvas?.getContext?.('2d') || null;
      } catch {
        staticCtx = null;
      }
      statusLabel = targetOverlay.querySelector('.defeat-signal-label');
      if (statusLabel) {
        statusLabel.textContent = defeatBanner;
      }
      const skipHintEl = targetOverlay.querySelector('.defeat-skip-hint');
      if (skipHintEl) {
        skipHintEl.textContent = defeatSkipHint;
      }
      targetOverlay.hidden = false;
      targetOverlay.setAttribute?.('aria-hidden', 'false');
      targetOverlay.classList?.add('is-active', 'is-signal-loss');
      targetOverlay.classList?.remove('is-fading-black');
    }

    const totalMs = Math.max(400, Number(durationMs) || 2200);
    const tCut = Math.round(totalMs * 0.38);
    const tFade = Math.round(totalMs * 0.68);

    const finishDefeat = () => {
      if (!this._defeatActive) return;
      this._cleanupDefeatRuntime();
      this._defeatActive = false;
      this.hideTransmission();
      if (targetOverlay) {
        targetOverlay.classList?.add('is-fading-black');
      }
      const cb = this._defeatCompleteCb;
      this._defeatCompleteCb = null;
      cb?.();
      this._emitState();
    };

    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.code === 'Space' || ev.code === 'Escape' || ev.key === ' ') {
        ev.preventDefault?.();
        finishDefeat();
      }
    };
    const onPointerSkip = () => {
      finishDefeat();
    };

    if (this.doc) {
      this.doc.addEventListener('keydown', onKeyDown, true);
      targetOverlay?.addEventListener?.('click', onPointerSkip);
    }

    // Drive CRT static snow and squash transition
    const startMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const tickStatic = () => {
      if (!this._defeatActive) return;
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const elapsed = now - startMs;
      const p = clamp(elapsed / totalMs, 0, 1);
      if (p > 0.35) {
        this._crtSquash = clamp((p - 0.35) / 0.32, 0, 1);
      }
      if (staticCtx && staticCanvas) {
        this._drawStaticSnow(staticCtx, staticCanvas.width || 320, staticCanvas.height || 180, p);
      }
      if (typeof requestAnimationFrame === 'function') {
        this._defeatRafId = requestAnimationFrame(tickStatic);
      }
    };
    if (typeof requestAnimationFrame === 'function') {
      this._defeatRafId = requestAnimationFrame(tickStatic);
    }

    this._defeatTimers.push(
      setTimeout(() => {
        if (!this._defeatActive) return;
        this._crtSquash = 1;
        this.audio?.playStaticBurst?.(0.55, 0.38);
        if (this.rootEl) {
          this.rootEl.dataset.signal = 'lost';
          this.rootEl.classList?.add('is-signal-cut');
        }
        if (this.signalEl) {
          this.signalEl.textContent = tr('comms.signal.lost', undefined, 'SIGNAL LOST');
        }
        if (targetOverlay) {
          targetOverlay.classList?.add('is-static-burst');
        }
        if (statusLabel) {
          statusLabel.textContent = tr('comms.defeat.noSignal', undefined, 'NO SIGNAL');
        }
      }, tCut),
      setTimeout(() => {
        if (!this._defeatActive) return;
        if (targetOverlay) {
          targetOverlay.classList?.add('is-fading-black');
        }
      }, tFade),
      setTimeout(finishDefeat, totalMs)
    );

    this._defeatCleanup = () => {
      if (this.doc) {
        this.doc.removeEventListener('keydown', onKeyDown, true);
      }
      targetOverlay?.removeEventListener?.('click', onPointerSkip);
      for (const id of this._defeatTimers) {
        clearTimeout(id);
      }
      this._defeatTimers = [];
      if (this._defeatRafId !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(this._defeatRafId);
        this._defeatRafId = null;
      }
    };

    this._emitState();
  }

  skipSignalLossDefeat(): void {
    if (!this._defeatActive) return;
    const overlay = this.overlayEl;
    const cb = this._defeatCompleteCb;
    this._cleanupDefeatRuntime();
    this._defeatActive = false;
    this._defeatCompleteCb = null;
    this.hideTransmission();
    if (overlay) {
      overlay.classList?.add('is-fading-black');
    }
    cb?.();
    this._emitState();
  }

  resetDefeatOverlay(): void {
    this._cleanupDefeatRuntime();
    this._defeatActive = false;
    this._defeatCompleteCb = null;
    this._crtSquash = 0;
    this.clearYardDamage();
    this.rootEl?.classList?.remove('is-signal-cut');
    if (this.overlayEl) {
      this.overlayEl.classList?.remove('is-active', 'is-signal-loss', 'is-static-burst', 'is-fading-black');
      this.overlayEl.setAttribute?.('aria-hidden', 'true');
      this.overlayEl.hidden = true;
    }
    this.audio?.resetMixAfterDefeat?.();
    this._emitState();
  }

  resetForMatch(): void {
    this.hideTransmission();
    this.toggleCaptionLog(false);
    this.clearCaptionHistory();
    this.resetDefeatOverlay();
  }

  _cleanupDefeatRuntime(): void {
    if (this._defeatCleanup) {
      this._defeatCleanup();
      this._defeatCleanup = null;
    }
  }

  _startLoop(): void {
    if (this._externalLoop) return;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (now - this._lastExternalRenderMs < 250) return;
    if (this._rafId !== null || typeof requestAnimationFrame !== 'function') return;
    this._lastFrameMs = now;
    const step = (frameNow: number) => {
      this._rafId = null;
      if (this._externalLoop || frameNow - this._lastExternalRenderMs < 250) return;
      if (!this.active && !this._defeatActive) return;
      const dt = clamp((frameNow - this._lastFrameMs) * 0.001, 0.001, 0.1);
      this._lastFrameMs = frameNow;
      if (!this.rootEl?.hidden) {
        this._drawFrame(dt);
      }
      if (this.active || this._defeatActive) {
        this._rafId = requestAnimationFrame(step);
      }
    };
    this._rafId = requestAnimationFrame(step);
  }

  _stopLoop(): void {
    if (this._rafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this._rafId);
      this._rafId = null;
    }
  }

  _sampleAudioSpectrum(t: number): { bins: Float32Array; level: number; raw: number } {
    const analyser = this.audio?.getVoiceAnalyser?.() || null;
    const bins = 36;
    const out = this._binsBuf;
    out.fill(0);
    let level = 0;

    if (analyser && !this._reducedMotion && typeof analyser.getByteFrequencyData === 'function') {
      const len = analyser.frequencyBinCount || 128;
      if (!this._freqBuf || this._freqBuf.length !== len) {
        this._freqBuf = new Uint8Array(len);
      }
      try {
        analyser.getByteFrequencyData(this._freqBuf);
        const step = Math.max(1, Math.floor((len * 0.65) / bins));
        let acc = 0;
        for (let i = 0; i < bins; i++) {
          const val = (this._freqBuf[Math.min(len - 1, i * step)] || 0) / 255;
          out[i] = val;
          acc += val;
        }
        level = clamp((acc / bins) * 1.8, 0, 1);
      } catch {
        level = 0;
      }
    }

    const raw = level;
    // Smooth animated fallback when AudioContext / Analyser is silent or unavailable (muted
    // sessions never play the line). It talks while the card transmits and idles low after.
    if (level < 0.03 && this.active) {
      const talking = this._txRemaining > 0 ? 1 : 0.25;
      const speechPulse =
        (0.22 + 0.2 * Math.max(0, Math.sin(t * 7.2)) + 0.14 * Math.max(0, Math.sin(t * 13.7 + 1.1))) * talking;
      for (let i = 0; i < bins; i++) {
        const wave = 0.5 + 0.5 * Math.sin(t * 9.5 + i * 0.55) * Math.cos(t * 4.3 - i * 0.28);
        out[i] = clamp(speechPulse * (0.45 + 0.55 * wave), 0.04, 0.92);
      }
      level = clamp(speechPulse, 0.05, 0.75);
    }

    return { bins: out, level, raw };
  }

  renderFrame(dt = 0.016): void {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    this._lastExternalRenderMs = now;
    if (this._rafId !== null) {
      this._stopLoop();
    }
    if ((!this.active && !this._defeatActive) || this.rootEl?.hidden) return;
    this._drawFrame(dt);
  }

  private _drawFrame(dt = 0.016): void {
    // Under reduced motion the phase stays put, so the ring and scanline draw one still picture.
    if (!this._reducedMotion) this._phase += dt;
    if (this._explosionFlash > 0) {
      this._explosionFlash = Math.max(0, this._explosionFlash - dt * 2.4);
    }

    const t = this._phase;
    const { bins, level, raw } = this._sampleAudioSpectrum(t);
    this._updateMeter(bins, level);
    const fx = this._updateTransmission(dt, raw);

    const ctx = this.ctx;
    const canvas = this.canvas;
    if (!ctx || !canvas) return;

    const w = canvas.width || 156;
    const h = canvas.height || 156;
    const cx = w * 0.5;
    const cy = h * 0.5;
    const prof = FACTION_HOLO_PROFILES[this.faction] || FACTION_HOLO_PROFILES.ironbloom;

    ctx.clearRect(0, 0, w, h);

    // Subtle radial backdrop glow (cached per size/faction)
    const gradKey = `${w}x${h}:${prof.glow}`;
    if (!this._bgGradCache || this._bgGradKey !== gradKey) {
      this._bgGradKey = gradKey;
      const g = ctx.createRadialGradient(cx, cy, 8, cx, cy, w * 0.52);
      g.addColorStop(0, prof.glow);
      g.addColorStop(1, 'rgba(0, 0, 0, 0)');
      this._bgGradCache = g;
    }
    ctx.fillStyle = this._bgGradCache;
    ctx.fillRect(0, 0, w, h);

    // CRT squash transform during final signal-loss collapse
    const squashY = this._crtSquash > 0 ? Math.max(0.03, 1 - this._crtSquash * 0.97) : 1;
    const shakeAmp = this._glitchLevel >= 3 ? 3.8 : this._glitchLevel === 2 ? 2.1 : this._glitchLevel === 1 ? 0.9 : 0;
    const jitterX = shakeAmp > 0 ? (Math.sin(t * 53) + Math.cos(t * 37)) * 0.5 * shakeAmp : 0;
    const shakeY = shakeAmp > 0 ? Math.sin(t * 61) * 0.45 * shakeAmp : 0;

    ctx.save();
    // Painted portrait as a transmitted feed; Yard shake and the defeat squash still apply.
    ctx.translate(cx + jitterX, cy + shakeY);
    ctx.scale(1 + this._crtSquash * 0.22, squashY);
    const drewPortrait = this._portraits.draw(ctx, this.faction, w, h, fx);
    ctx.restore();
    this._avatar = drewPortrait ? 'portrait' : 'procedural';

    if (!drewPortrait) this._drawProceduralAvatar(ctx, prof, w, h, t, bins, level, jitterX, shakeY, squashY);

    this._drawOverlays(ctx, w, h, t);
  }

  /**
   * Advance the transmit window and turn the drive signal into glitch inputs. The drive is the
   * voice analyser when it carries signal, else a deterministic pseudo-syllable envelope while
   * the card transmits (muted sessions never play the line, so the analyser stays silent).
   */
  private _updateTransmission(dt: number, analyserLevel: number): PortraitFx {
    const flavor = PORTRAIT_FLAVORS[this.faction] || PORTRAIT_FLAVORS.ironbloom;
    const transmitting = this.active && this._txRemaining > 0;
    if (transmitting) {
      this._txClock += dt;
      this._txRemaining = Math.max(0, this._txRemaining - dt);
    }
    if (analyserLevel > 0.04) this._analyserLive = 0.6;
    else this._analyserLive = Math.max(0, this._analyserLive - dt);

    let drive = 0;
    if (this._analyserLive > 0) {
      drive = clamp(analyserLevel * 1.35, 0, 1);
    } else if (transmitting) {
      const seed = flavor.syllableHz * 10;
      const fadeIn = clamp(this._txClock / 0.08, 0, 1);
      const fadeOut = clamp(this._txRemaining / 0.15, 0, 1);
      drive = syntheticVoiceEnvelope(this._txClock, flavor.syllableHz, seed) * fadeIn * fadeOut;
    }

    // Fast attack, slower release, so the level settles after the line.
    const k = drive > this._transmitGlitch ? 1 - Math.exp(-dt / 0.03) : 1 - Math.exp(-dt / 0.22);
    this._transmitGlitch += (drive - this._transmitGlitch) * k;
    if (this._transmitGlitch < 0.002) this._transmitGlitch = 0;

    // Syllable onsets (rising edges in the drive) fire tears, bursts and the rare hold slip.
    this._onsetCooldown = Math.max(0, this._onsetCooldown - dt);
    const rising = drive - this._driveSlow;
    this._driveSlow += (drive - this._driveSlow) * (1 - Math.exp(-dt / 0.12));
    if (rising > 0.16 && drive > 0.28 && this._onsetCooldown <= 0) {
      this._onsetCount++;
      this._onsetCooldown = 0.09;
      const n = this._onsetCount;
      this._tearT = flavor.tearHold * (0.7 + 0.6 * hash01(n * 1.37));
      if (hash01(n * 2.71 + 0.5) < flavor.burstChance) this._burstT = 0.12 + 0.1 * hash01(n * 4.3);
      if (hash01(n * 5.19 + 0.25) < flavor.slipChance) {
        this._slipT = 0.14;
        this._slipDir = hash01(n * 8.11) < 0.5 ? -1 : 1;
      }
    }
    this._tearT = Math.max(0, this._tearT - dt);
    this._burstT = Math.max(0, this._burstT - dt);
    this._slipT = Math.max(0, this._slipT - dt);

    const still = this._reducedMotion;
    const tearHold = Math.max(0.01, flavor.tearHold);
    const fx = this._lastFx;
    fx.still = still;
    fx.phase = this._phase;
    fx.level = still ? 0 : this._transmitGlitch;
    // A tear holds its shift for its whole life, then snaps clean.
    fx.tear =
      still || this._tearT <= 0
        ? 0
        : (0.6 + 0.4 * clamp(this._tearT / tearHold, 0, 1)) * (0.6 + this._transmitGlitch * 0.4);
    fx.tearSeed = this._onsetCount;
    fx.burst = still ? 0 : clamp(this._burstT / 0.12, 0, 1);
    // The slip runs as a quick roll of up to a third of the frame, then snaps back.
    fx.slip = still || this._slipT <= 0 ? 0 : Math.round(this._slipDir * Math.sin((this._slipT / 0.14) * Math.PI) * 50);
    // Calm feed: a small hiccup roughly every few seconds, never while a line transmits.
    fx.hiccup = 0;
    if (!still && this._transmitGlitch < 0.05) {
      const bucket = Math.floor(this._phase / 2.9);
      const at = 0.2 + 2.4 * hash01(bucket * 3.3 + 0.7);
      const into = this._phase - bucket * 2.9 - at;
      if (hash01(bucket * 1.9) < 0.7 && into >= 0 && into < 0.08) {
        fx.hiccup = 1 - into / 0.08;
        fx.tearSeed = 1000 + bucket;
      }
    }
    return fx;
  }

  private _drawProceduralAvatar(
    ctx: CanvasRenderingContext2D,
    prof: HoloFactionProfile,
    w: number,
    h: number,
    t: number,
    bins: Float32Array,
    level: number,
    jitterX: number,
    shakeY: number,
    squashY: number
  ): void {
    const jitterY = Math.sin(t * 2.2) * 2.2 + shakeY;
    ctx.save();
    ctx.translate(w * 0.5 + jitterX, h * 0.5 + jitterY);
    ctx.scale(1 + this._crtSquash * 0.22, squashY);

    // Audio-reactive waveform ring
    const baseRadius = Math.min(w, h) * 0.36;
    ctx.beginPath();
    for (let i = 0; i <= bins.length; i++) {
      const idx = i % bins.length;
      const angle = (idx / bins.length) * Math.PI * 2 - Math.PI * 0.5;
      const amp = bins[idx] * (8 + level * 9);
      const r = baseRadius + amp;
      const px = Math.cos(angle) * r;
      const py = Math.sin(angle) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.strokeStyle = prof.primary;
    ctx.lineWidth = 1.6 + level * 1.4;
    ctx.stroke();

    // Inner counter-rotating dashed orbital reticle
    ctx.save();
    ctx.rotate(t * 0.45);
    ctx.strokeStyle = prof.secondary;
    ctx.globalAlpha = 0.55 + level * 0.3;
    ctx.lineWidth = 1.1;
    ctx.setLineDash([7, 6]);
    ctx.beginPath();
    ctx.arc(0, 0, baseRadius - 5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // Draw faction-matched cyberpunk commander silhouette
    this._drawFactionCommander(ctx, prof, baseRadius * 0.78, t, level);

    ctx.restore();
  }

  /** Scanlines, Yard-damage glitch slices and the explosion flash, over either avatar. */
  private _drawOverlays(ctx: CanvasRenderingContext2D, w: number, h: number, t: number): void {
    const cx = w * 0.5;
    const cy = h * 0.5;
    // Horizontal scanlines (cached offscreen canvas per dimension)
    if (typeof this.doc?.createElement === 'function') {
      const scanKey = `${w}x${h}`;
      if (!this._scanlinesCanvas || this._scanlinesKey !== scanKey) {
        this._scanlinesKey = scanKey;
        if (!this._scanlinesCanvas) {
          this._scanlinesCanvas = this.doc.createElement('canvas');
        }
        this._scanlinesCanvas.width = w;
        this._scanlinesCanvas.height = h;
        const sctx = this._scanlinesCanvas.getContext('2d');
        if (sctx) {
          sctx.clearRect(0, 0, w, h);
          sctx.fillStyle = 'rgba(0, 0, 0, 0.22)';
          for (let y = 0; y < h; y += 3) {
            sctx.fillRect(0, y, w, 1);
          }
        }
      }
      if (this._scanlinesCanvas) {
        ctx.drawImage(this._scanlinesCanvas, 0, 0, w, h);
      }
    } else {
      ctx.save();
      ctx.fillStyle = 'rgba(0, 0, 0, 0.22)';
      for (let y = 0; y < h; y += 3) {
        ctx.fillRect(0, y, w, 1);
      }
      ctx.restore();
    }

    // Chromatic glitch slices & explosion flash when Yard is damaged
    if (this._glitchLevel > 0) {
      const sliceCount = this._glitchLevel * 3;
      for (let i = 0; i < sliceCount; i++) {
        const sy = Math.floor(((Math.sin(t * 23 + i * 7.3) * 0.5 + 0.5) * h) % h);
        const sh = 2 + (i % 4);
        const sx = Math.sin(t * 47 + i * 11.1) * (6 + this._glitchLevel * 6);
        ctx.fillStyle = i % 2 === 0 ? 'rgba(255, 50, 70, 0.28)' : 'rgba(60, 245, 255, 0.26)';
        ctx.fillRect(Math.max(0, sx), sy, w - Math.abs(sx), sh);
      }
    }

    if (this._explosionFlash > 0.01) {
      const flashGrad = ctx.createRadialGradient(cx, cy, 4, cx, cy, w * 0.55);
      flashGrad.addColorStop(0, `rgba(255, 235, 180, ${this._explosionFlash * 0.68})`);
      flashGrad.addColorStop(0.5, `rgba(255, 90, 35, ${this._explosionFlash * 0.35})`);
      flashGrad.addColorStop(1, 'rgba(255, 40, 20, 0)');
      ctx.fillStyle = flashGrad;
      ctx.fillRect(0, 0, w, h);
    }
  }

  _drawFactionCommander(
    ctx: CanvasRenderingContext2D,
    prof: HoloFactionProfile,
    r: number,
    t: number,
    level: number
  ): void {
    ctx.save();
    ctx.strokeStyle = prof.primary;
    ctx.fillStyle = prof.bgTint;
    ctx.lineWidth = 1.8;

    const pulse = 0.72 + level * 0.28;
    const fac = prof.id;

    // Shoulders / armored bust silhouette
    ctx.beginPath();
    if (fac === 'ironbloom') {
      ctx.moveTo(-r * 0.92, r * 0.92);
      ctx.lineTo(-r * 0.78, r * 0.34);
      ctx.lineTo(-r * 0.42, r * 0.22);
      ctx.lineTo(0, r * 0.34);
      ctx.lineTo(r * 0.42, r * 0.22);
      ctx.lineTo(r * 0.78, r * 0.34);
      ctx.lineTo(r * 0.92, r * 0.92);
    } else if (fac === 'chitin') {
      ctx.moveTo(-r * 0.85, r * 0.92);
      ctx.quadraticCurveTo(-r * 0.74, r * 0.36, -r * 0.3, r * 0.24);
      ctx.lineTo(0, r * 0.38);
      ctx.lineTo(r * 0.3, r * 0.24);
      ctx.quadraticCurveTo(r * 0.74, r * 0.36, r * 0.85, r * 0.92);
    } else if (fac === 'rustborn') {
      ctx.moveTo(-r * 0.9, r * 0.92);
      ctx.lineTo(-r * 0.75, r * 0.28);
      ctx.lineTo(-r * 0.36, r * 0.28);
      ctx.lineTo(0, r * 0.36);
      ctx.lineTo(r * 0.46, r * 0.18);
      ctx.lineTo(r * 0.86, r * 0.42);
      ctx.lineTo(r * 0.88, r * 0.92);
    } else {
      ctx.moveTo(-r * 0.78, r * 0.92);
      ctx.lineTo(-r * 0.56, r * 0.34);
      ctx.lineTo(-r * 0.28, r * 0.22);
      ctx.lineTo(0, r * 0.35);
      ctx.lineTo(r * 0.28, r * 0.22);
      ctx.lineTo(r * 0.56, r * 0.34);
      ctx.lineTo(r * 0.78, r * 0.92);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Head / helm geometry
    ctx.beginPath();
    if (fac === 'ironbloom') {
      // Heavy angular forge-helm
      ctx.moveTo(-r * 0.34, -r * 0.48);
      ctx.lineTo(r * 0.34, -r * 0.48);
      ctx.lineTo(r * 0.42, -r * 0.06);
      ctx.lineTo(r * 0.24, r * 0.24);
      ctx.lineTo(-r * 0.24, r * 0.24);
      ctx.lineTo(-r * 0.42, -r * 0.06);
    } else if (fac === 'glassbone') {
      // Faceted prism AI diamond head
      ctx.moveTo(0, -r * 0.64);
      ctx.lineTo(r * 0.36, -r * 0.14);
      ctx.lineTo(r * 0.22, r * 0.26);
      ctx.lineTo(-r * 0.22, r * 0.26);
      ctx.lineTo(-r * 0.36, -r * 0.14);
    } else if (fac === 'chitin') {
      // Bio-neural oracle carapace & crest
      ctx.moveTo(0, -r * 0.66);
      ctx.quadraticCurveTo(r * 0.44, -r * 0.32, r * 0.28, r * 0.22);
      ctx.lineTo(0, r * 0.32);
      ctx.lineTo(-r * 0.28, r * 0.22);
      ctx.quadraticCurveTo(-r * 0.44, -r * 0.32, 0, -r * 0.66);
    } else if (fac === 'aurelia') {
      // Executive orbital crown + visor
      ctx.moveTo(-r * 0.28, -r * 0.54);
      ctx.lineTo(0, -r * 0.66);
      ctx.lineTo(r * 0.28, -r * 0.54);
      ctx.lineTo(r * 0.34, -r * 0.08);
      ctx.lineTo(r * 0.18, r * 0.25);
      ctx.lineTo(-r * 0.18, r * 0.25);
      ctx.lineTo(-r * 0.34, -r * 0.08);
    } else {
      // Rustborn wasteland cowl + antenna
      ctx.moveTo(-r * 0.32, -r * 0.5);
      ctx.lineTo(r * 0.28, -r * 0.54);
      ctx.lineTo(r * 0.36, -r * 0.04);
      ctx.lineTo(r * 0.2, r * 0.24);
      ctx.lineTo(-r * 0.22, r * 0.24);
      ctx.lineTo(-r * 0.36, -r * 0.06);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Glowing visor / eyes / faction crest details
    ctx.save();
    ctx.fillStyle = prof.secondary;
    ctx.strokeStyle = prof.secondary;
    ctx.globalAlpha = pulse;

    if (fac === 'ironbloom') {
      ctx.fillRect(-r * 0.28, -r * 0.18, r * 0.56, r * 0.11);
      // Voice modulator grille
      for (let i = -2; i <= 2; i++) {
        ctx.fillRect(i * r * 0.08 - 1.5, r * 0.04, 3, r * 0.1 + level * 4);
      }
    } else if (fac === 'glassbone') {
      ctx.beginPath();
      ctx.moveTo(-r * 0.28, -r * 0.14);
      ctx.lineTo(0, -r * 0.22);
      ctx.lineTo(r * 0.28, -r * 0.14);
      ctx.lineTo(0, -r * 0.04);
      ctx.closePath();
      ctx.fill();
    } else if (fac === 'chitin') {
      // Tri-optic swarm cluster + neural tendrils
      for (const [ex, ey, er] of [
        [-r * 0.15, -r * 0.14, 3.2],
        [r * 0.15, -r * 0.14, 3.2],
        [0, -r * 0.28, 2.4],
      ]) {
        ctx.beginPath();
        ctx.arc(ex, ey, er, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.beginPath();
      ctx.moveTo(-r * 0.24, -r * 0.44);
      ctx.quadraticCurveTo(-r * 0.45, -r * 0.72, -r * 0.32, -r * 0.85 + Math.sin(t * 4) * 3);
      ctx.moveTo(r * 0.24, -r * 0.44);
      ctx.quadraticCurveTo(r * 0.45, -r * 0.72, r * 0.32, -r * 0.85 + Math.cos(t * 4) * 3);
      ctx.stroke();
    } else if (fac === 'aurelia') {
      // Sleek gold/cyan executive visor + orbital halo arc
      ctx.fillRect(-r * 0.26, -r * 0.18, r * 0.52, r * 0.08);
      ctx.beginPath();
      ctx.ellipse(0, -r * 0.48, r * 0.42, r * 0.12, 0, 0, Math.PI * 2);
      ctx.stroke();
    } else {
      // Asymmetric wasteland optics + bent shoulder antenna
      ctx.beginPath();
      ctx.arc(-r * 0.14, -r * 0.14, r * 0.11, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillRect(r * 0.04, -r * 0.19, r * 0.22, r * 0.09);
      ctx.beginPath();
      ctx.moveTo(r * 0.38, r * 0.2);
      ctx.lineTo(r * 0.52, -r * 0.68);
      ctx.stroke();
    }
    ctx.restore();
    ctx.restore();
  }

  _drawStaticSnow(ctx: CanvasRenderingContext2D, w: number, h: number, progress: number): void {
    ctx.clearRect(0, 0, w, h);
    const fadeAlpha = progress > 0.68 ? clamp(1 - (progress - 0.68) / 0.32, 0, 1) : 1;
    ctx.fillStyle = `rgba(4, 6, 10, ${0.75 + (1 - fadeAlpha) * 0.25})`;
    ctx.fillRect(0, 0, w, h);

    if (fadeAlpha <= 0.02) return;
    const cols = 48;
    const rows = 28;
    if (typeof this.doc?.createElement === 'function' && !this._snowCanvas) {
      this._snowCanvas = this.doc.createElement('canvas');
      this._snowCanvas.width = cols;
      this._snowCanvas.height = rows;
      this._snowCtx = this._snowCanvas.getContext('2d');
      this._snowImg = this._snowCtx ? this._snowCtx.createImageData(cols, rows) : null;
    }
    if (this._snowCanvas && this._snowCtx && this._snowImg) {
      const data = this._snowImg.data;
      const alphaByte = Math.round(0.38 * fadeAlpha * 255);
      for (let i = 0; i < cols * rows; i++) {
        const p = i * 4;
        if (Math.random() > 0.48) {
          const lum = (80 + Math.random() * 175) | 0;
          data[p] = lum;
          data[p + 1] = lum;
          data[p + 2] = lum + 15 > 255 ? 255 : lum + 15;
          data[p + 3] = alphaByte;
        } else {
          data[p + 3] = 0;
        }
      }
      this._snowCtx.putImageData(this._snowImg, 0, 0);
      ctx.save();
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(this._snowCanvas, 0, 0, w, h);
      ctx.restore();
    } else {
      const cw = w / cols;
      const ch = h / rows;
      for (let y = 0; y < rows; y++) {
        for (let x = 0; x < cols; x++) {
          if (Math.random() > 0.48) {
            const lum = Math.floor(80 + Math.random() * 175);
            ctx.fillStyle = `rgba(${lum}, ${lum}, ${Math.min(255, lum + 15)}, ${0.38 * fadeAlpha})`;
            ctx.fillRect(x * cw, y * ch, cw, ch);
          }
        }
      }
    }
    // Horizontal CRT collapse line during static burst
    if (progress > 0.35 && progress < 0.72) {
      ctx.fillStyle = `rgba(180, 245, 255, ${0.8 * fadeAlpha})`;
      ctx.fillRect(0, h * 0.5 - 1.5, w, 3);
    }
  }

  _emitState(): void {
    this.onStateChange?.(this.getState());
  }

  getState(): HoloCommsState {
    return {
      active: this.active,
      faction: this.faction,
      title: this.title,
      subtitle: this.subtitle,
      severity: this.severity,
      yardHpRatio: this.yardHpRatio,
      glitchLevel: this._glitchLevel,
      transmitGlitch: this._transmitGlitch,
      avatar: this._avatar,
      defeatActive: this._defeatActive,
      captionsEnabled: this.captionsEnabled,
      logOpen: this.logOpen,
      captionCount: this.captionHistory.length,
      captionUnread: this.logOpen ? 0 : this._captionUnread || 0,
    };
  }

  destroy(): void {
    this._clearHideTimer();
    this._stopLoop();
    this._cleanupDefeatRuntime();
    this._defeatActive = false;
    this._defeatCompleteCb = null;
  }
}
