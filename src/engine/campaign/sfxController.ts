/**
 * Campaign Interactive SFX & Ambience Router (#347).
 * Enforces Fog-of-War & spatial range discipline (`docs/battlefield-audio.md` &
 * `docs/campaign/operations/field-guide.md`), paired visual equivalents for
 * silent play, urgent-order interruption & ducking, narrative reveal silence
 * (preserving Fracture-gated cues only when unlocked), and busy-map concurrency
 * ceilings across `normal`, `reduced_1`, and `reduced_2` load tiers.
 *
 * Pure and simulation-read-only: never mutates simulation state and never leaks
 * hidden units, doors, or unexplored Fog-of-War coordinates.
 */
import { CONCURRENCY_GROUP_CEILINGS, type ConcurrencyGroup } from './audioTypes.js';
import {
  CAMPAIGN_SFX_CATALOG_MAP,
  resolveCampaignSfxVariantUrl,
  type CampaignSfxEntry,
  type VisibleEquivalentSpec,
} from './sfxCatalog.js';

export type FogVisibilityState = 'visible' | 'explored' | 'shroud';
export type AudioLoadTier = 'normal' | 'reduced_1' | 'reduced_2';

export interface LoadTierBudget {
  readonly maxPrimaryVoices: number;
  readonly groupCeilings: Readonly<Record<ConcurrencyGroup, number>>;
}

/** Voice & group ceilings aligned with `docs/battlefield-audio.md` load checks (12 / 8 / 6). */
export const AUDIO_LOAD_TIER_BUDGETS: Readonly<Record<AudioLoadTier, LoadTierBudget>> = {
  normal: {
    maxPrimaryVoices: 12,
    groupCeilings: { ...CONCURRENCY_GROUP_CEILINGS },
  },
  reduced_1: {
    maxPrimaryVoices: 8,
    groupCeilings: {
      score_deck: 2,
      ambience_bed: 3,
      ambience_oneshot: 1,
      chime_solo: 1,
      voice_queue: 1,
      sfx_world: 3,
      sfx_ui: 2,
      transfer_relay: 1,
    },
  },
  reduced_2: {
    maxPrimaryVoices: 6,
    groupCeilings: {
      score_deck: 1,
      ambience_bed: 2,
      ambience_oneshot: 1,
      chime_solo: 1,
      voice_queue: 1,
      sfx_world: 2,
      sfx_ui: 1,
      transfer_relay: 1,
    },
  },
};

export const EXPLORED_MUFFLED_MAX_RANGE_WU = 92;
export const SHROUD_DIFFUSE_MAX_RANGE_WU = 56;
export const FULL_BAND_LPF_HZ = 18000;
export const EXPLORED_MUFFLED_LPF_HZ = 1450;
export const SHROUD_DIFFUSE_LPF_HZ = 720;
export const OBSTRUCTION_LPF_HZ = 880;
export const AMBIENCE_HIGHPASS_HZ = 70;

export interface SfxTriggerRequest {
  readonly cueId: string;
  readonly nowSec: number;
  readonly fogState: FogVisibilityState;
  readonly distanceWu?: number;
  /** Signed horizontal stereo hint in [-1, 1]; ignored/quantized on occluded tiers to prevent FoW leaks. */
  readonly panHint?: number;
  readonly variantId?: string;
  readonly fullSpectatorVision?: boolean;
  readonly occludedByStructure?: boolean;
  readonly fractureUnlocked?: boolean;
  readonly gainScale?: number;
}

export type SfxRejectReason =
  | 'unknown_cue'
  | 'fracture_gate_locked'
  | 'reveal_silence'
  | 'interrupted_by_urgent_order'
  | 'fog_occluded'
  | 'out_of_range'
  | 'spatial_policy_violation'
  | 'min_interval_throttled'
  | 'voice_limit_shed';

export interface ActiveCampaignVoice {
  readonly voiceId: string;
  readonly cueId: string;
  readonly url: string;
  readonly variantId: string | null;
  readonly entry: CampaignSfxEntry;
  readonly startedAtSec: number;
  readonly endsAtSec: number;
  readonly looping: boolean;
  readonly gain: number;
  readonly duckedGainDb: number;
  readonly pan: number;
  readonly lowpassHz: number;
  readonly highpassHz: number;
  readonly leaksEntityIdentity: boolean;
}

export interface SfxDispatchResult {
  readonly admitted: boolean;
  readonly reason: SfxRejectReason | 'admitted' | 'silent_play_visual_only';
  readonly voice: ActiveCampaignVoice | null;
  readonly stolenVoiceIds: readonly string[];
  readonly visualTell: VisibleEquivalentSpec | null;
  readonly caption: string | null;
}

export interface UrgentOrderInterruptionResult {
  readonly stoppedVoiceIds: readonly string[];
  readonly duckedVoiceIds: readonly string[];
  readonly duckUntilSec: number;
  readonly duckDb: number;
}

export interface CampaignSfxTelemetry {
  readonly loadTier: AudioLoadTier;
  readonly activeVoices: number;
  readonly maxPrimaryVoices: number;
  readonly revealSilenceActive: boolean;
  readonly urgentDuckActive: boolean;
  readonly silentPlayMode: boolean;
  readonly admittedCount: number;
  readonly rejectedCount: number;
  readonly shedCount: number;
  readonly interruptedCount: number;
  readonly groupCounts: Readonly<Record<ConcurrencyGroup, number>>;
}

interface SpatialEvaluation {
  readonly audible: boolean;
  readonly reason?: SfxRejectReason;
  readonly gain: number;
  readonly pan: number;
  readonly lowpassHz: number;
  readonly highpassHz: number;
  readonly leaksEntityIdentity: boolean;
  readonly allowVisualTell: boolean;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function dbToLinear(db: number): number {
  return Math.pow(10, db / 20);
}

function quantizeBroadPan(panHint: number): number {
  if (panHint < -0.25) return -0.5;
  if (panHint > 0.25) return 0.5;
  return 0;
}

function distanceAttenuation(distanceWu: number, maxRangeWu: number): number {
  if (maxRangeWu <= 0) return 1;
  const norm = clamp(distanceWu / maxRangeWu, 0, 1);
  // Inverse-distance rolloff past 5-unit near zone (aligned with propagation.ts)
  return Number((1 / (1 + norm * 2.4)).toFixed(3));
}

function evaluateSpatialRouting(entry: CampaignSfxEntry, req: SfxTriggerRequest): SpatialEvaluation {
  const distanceWu = Math.max(0, req.distanceWu ?? 0);
  const panHint = clamp(req.panHint ?? 0, -1, 1);
  const spectator = Boolean(req.fullSpectatorVision);
  const effectiveFog: FogVisibilityState = spectator ? 'visible' : req.fogState;
  const highpassHz = entry.category === 'ambience' ? AMBIENCE_HIGHPASS_HZ : 20;

  if (entry.spatialVisibility === 'public_broadcast' || entry.spatialVisibility === 'ui_global') {
    return {
      audible: true,
      gain: 1,
      pan: 0,
      lowpassHz: FULL_BAND_LPF_HZ,
      highpassHz,
      leaksEntityIdentity: false,
      allowVisualTell: true,
    };
  }

  if (entry.spatialVisibility === 'shroud_diffuse' && entry.category === 'chime') {
    return {
      audible: false,
      reason: 'spatial_policy_violation',
      gain: 0,
      pan: 0,
      lowpassHz: SHROUD_DIFFUSE_LPF_HZ,
      highpassHz,
      leaksEntityIdentity: false,
      allowVisualTell: false,
    };
  }

  if (entry.spatialVisibility === 'sight_required') {
    if (effectiveFog !== 'visible') {
      return {
        audible: false,
        reason: 'fog_occluded',
        gain: 0,
        pan: 0,
        lowpassHz: SHROUD_DIFFUSE_LPF_HZ,
        highpassHz,
        leaksEntityIdentity: false,
        allowVisualTell: false,
      };
    }
    if (entry.maxRangeWu > 0 && distanceWu > entry.maxRangeWu) {
      return {
        audible: false,
        reason: 'out_of_range',
        gain: 0,
        pan: 0,
        lowpassHz: FULL_BAND_LPF_HZ,
        highpassHz,
        leaksEntityIdentity: false,
        allowVisualTell: false,
      };
    }
    const baseGain = distanceAttenuation(distanceWu, entry.maxRangeWu);
    const airCutoff = Math.round(FULL_BAND_LPF_HZ - clamp(distanceWu / Math.max(1, entry.maxRangeWu), 0, 1) * 9000);
    const occluded = Boolean(req.occludedByStructure);
    return {
      audible: true,
      gain: Number((baseGain * (occluded ? 0.62 : 1)).toFixed(3)),
      pan: Number(panHint.toFixed(2)),
      lowpassHz: occluded ? Math.min(airCutoff, OBSTRUCTION_LPF_HZ) : airCutoff,
      highpassHz,
      leaksEntityIdentity: true,
      allowVisualTell: true,
    };
  }

  if (entry.spatialVisibility === 'explored_muffled') {
    if (effectiveFog === 'shroud') {
      return {
        audible: false,
        reason: 'fog_occluded',
        gain: 0,
        pan: 0,
        lowpassHz: SHROUD_DIFFUSE_LPF_HZ,
        highpassHz,
        leaksEntityIdentity: false,
        allowVisualTell: false,
      };
    }
    const maxRange =
      effectiveFog === 'explored'
        ? Math.min(EXPLORED_MUFFLED_MAX_RANGE_WU, Math.max(entry.maxRangeWu, EXPLORED_MUFFLED_MAX_RANGE_WU))
        : entry.maxRangeWu > 0
          ? entry.maxRangeWu
          : EXPLORED_MUFFLED_MAX_RANGE_WU;
    if (distanceWu >= maxRange) {
      return {
        audible: false,
        reason: 'out_of_range',
        gain: 0,
        pan: 0,
        lowpassHz: EXPLORED_MUFFLED_LPF_HZ,
        highpassHz,
        leaksEntityIdentity: false,
        allowVisualTell: false,
      };
    }
    const baseGain = distanceAttenuation(distanceWu, maxRange);
    if (effectiveFog === 'explored') {
      return {
        audible: true,
        gain: Number((baseGain * 0.55).toFixed(3)),
        pan: quantizeBroadPan(panHint),
        lowpassHz: req.occludedByStructure
          ? Math.min(EXPLORED_MUFFLED_LPF_HZ, OBSTRUCTION_LPF_HZ)
          : EXPLORED_MUFFLED_LPF_HZ,
        highpassHz,
        leaksEntityIdentity: false,
        allowVisualTell: false,
      };
    }
    return {
      audible: true,
      gain: Number((baseGain * (req.occludedByStructure ? 0.65 : 1)).toFixed(3)),
      pan: Number(panHint.toFixed(2)),
      lowpassHz: req.occludedByStructure ? OBSTRUCTION_LPF_HZ : FULL_BAND_LPF_HZ,
      highpassHz,
      leaksEntityIdentity: true,
      allowVisualTell: true,
    };
  }

  // shroud_diffuse: centered low-pass diffuse bed under 56 wu on unexplored terrain, <92 wu explored
  const limit = effectiveFog === 'shroud' ? SHROUD_DIFFUSE_MAX_RANGE_WU : EXPLORED_MUFFLED_MAX_RANGE_WU;
  if (distanceWu >= limit) {
    return {
      audible: false,
      reason: 'out_of_range',
      gain: 0,
      pan: 0,
      lowpassHz: SHROUD_DIFFUSE_LPF_HZ,
      highpassHz,
      leaksEntityIdentity: false,
      allowVisualTell: false,
    };
  }
  const diffuseGain = distanceAttenuation(distanceWu, limit);
  if (effectiveFog === 'shroud') {
    return {
      audible: true,
      gain: Number((diffuseGain * 0.42).toFixed(3)),
      pan: 0,
      lowpassHz: SHROUD_DIFFUSE_LPF_HZ,
      highpassHz,
      leaksEntityIdentity: false,
      allowVisualTell: false,
    };
  }
  return {
    audible: true,
    gain: Number((diffuseGain * (effectiveFog === 'explored' ? 0.65 : 1)).toFixed(3)),
    pan: effectiveFog === 'explored' ? quantizeBroadPan(panHint) : Number(panHint.toFixed(2)),
    lowpassHz: effectiveFog === 'explored' ? EXPLORED_MUFFLED_LPF_HZ : FULL_BAND_LPF_HZ,
    highpassHz,
    leaksEntityIdentity: false,
    allowVisualTell: effectiveFog === 'visible',
  };
}

function compareShedOrder(a: ActiveCampaignVoice, b: ActiveCampaignVoice): number {
  if (a.entry.critical !== b.entry.critical) return a.entry.critical ? 1 : -1;
  if (a.entry.duckingPriority !== b.entry.duckingPriority) {
    return a.entry.duckingPriority - b.entry.duckingPriority;
  }
  return a.startedAtSec - b.startedAtSec;
}

export class CampaignSfxController {
  private readonly voices = new Map<string, ActiveCampaignVoice>();
  private readonly lastTriggerByCue = new Map<string, number>();
  private readonly catalog: ReadonlyMap<string, CampaignSfxEntry>;
  private loadTier: AudioLoadTier = 'normal';
  private revealSilenceActive = false;
  private silentPlayMode = false;
  private urgentDuckUntilSec = -Infinity;
  private urgentDuckDb = -8;
  private seq = 0;
  private admittedCount = 0;
  private rejectedCount = 0;
  private shedCount = 0;
  private interruptedCount = 0;

  constructor(catalog: ReadonlyMap<string, CampaignSfxEntry> = CAMPAIGN_SFX_CATALOG_MAP) {
    this.catalog = catalog;
  }

  setLoadTier(tier: AudioLoadTier, nowSec = 0): readonly string[] {
    this.loadTier = tier;
    this.update(nowSec);
    return this.enforceBudgetsOnDowngrade();
  }

  setSilentPlayMode(enabled: boolean): void {
    this.silentPlayMode = enabled;
    if (enabled) this.voices.clear();
  }

  /**
   * Silence non-essential machinery, ambient beds, transport, and routine cues
   * during narrative reveals or the Fracture opening. Only explicitly tagged
   * `allowDuringReveal: true` cues remain permitted.
   */
  setRevealSilence(active: boolean, nowSec = 0): readonly string[] {
    this.update(nowSec);
    this.revealSilenceActive = active;
    if (!active) return [];
    const stopped: string[] = [];
    for (const [id, voice] of this.voices) {
      if (!voice.entry.allowDuringReveal) {
        this.voices.delete(id);
        stopped.push(id);
      }
    }
    this.interruptedCount += stopped.length;
    return stopped;
  }

  /**
   * Interrupt optional/ambient/witness sounds when an urgent player order or
   * priority alert fires, ducking surviving non-critical cues cleanly.
   */
  triggerUrgentOrder(
    nowSec: number,
    options: { readonly duckDurationSec?: number; readonly duckDb?: number } = {}
  ): UrgentOrderInterruptionResult {
    this.update(nowSec);
    const duckDurationSec = Math.max(0.25, options.duckDurationSec ?? 2.2);
    const duckDb = Math.min(-2, options.duckDb ?? -8);
    this.urgentDuckUntilSec = Math.max(this.urgentDuckUntilSec, nowSec + duckDurationSec);
    this.urgentDuckDb = duckDb;

    const stoppedVoiceIds: string[] = [];
    const duckedVoiceIds: string[] = [];
    const duckLin = dbToLinear(duckDb);

    for (const [id, voice] of this.voices) {
      if (voice.entry.interruptibleByUrgentOrder) {
        this.voices.delete(id);
        stoppedVoiceIds.push(id);
        continue;
      }
      if (!voice.entry.critical && voice.entry.category !== 'chime') {
        this.voices.set(id, {
          ...voice,
          gain: Number((voice.gain * duckLin).toFixed(3)),
          duckedGainDb: duckDb,
        });
        duckedVoiceIds.push(id);
      }
    }

    this.interruptedCount += stoppedVoiceIds.length;
    return {
      stoppedVoiceIds,
      duckedVoiceIds,
      duckUntilSec: this.urgentDuckUntilSec,
      duckDb,
    };
  }

  update(nowSec: number): readonly string[] {
    const expired: string[] = [];
    for (const [id, voice] of this.voices) {
      if (!voice.looping && voice.endsAtSec <= nowSec) {
        this.voices.delete(id);
        expired.push(id);
      }
    }
    return expired;
  }

  stopVoice(voiceId: string): boolean {
    return this.voices.delete(voiceId);
  }

  /** Clear all active voices on viewer switch, seek, pause, or camera jump. */
  stopAll(): void {
    this.voices.clear();
  }

  getActiveVoices(): readonly ActiveCampaignVoice[] {
    return Array.from(this.voices.values());
  }

  getTelemetry(nowSec = 0): CampaignSfxTelemetry {
    this.update(nowSec);
    const groupCounts: Record<ConcurrencyGroup, number> = {
      score_deck: 0,
      ambience_bed: 0,
      ambience_oneshot: 0,
      chime_solo: 0,
      voice_queue: 0,
      sfx_world: 0,
      sfx_ui: 0,
      transfer_relay: 0,
    };
    for (const v of this.voices.values()) {
      groupCounts[v.entry.concurrencyGroup]++;
    }
    return {
      loadTier: this.loadTier,
      activeVoices: this.voices.size,
      maxPrimaryVoices: AUDIO_LOAD_TIER_BUDGETS[this.loadTier].maxPrimaryVoices,
      revealSilenceActive: this.revealSilenceActive,
      urgentDuckActive: nowSec < this.urgentDuckUntilSec,
      silentPlayMode: this.silentPlayMode,
      admittedCount: this.admittedCount,
      rejectedCount: this.rejectedCount,
      shedCount: this.shedCount,
      interruptedCount: this.interruptedCount,
      groupCounts,
    };
  }

  trigger(req: SfxTriggerRequest): SfxDispatchResult {
    this.update(req.nowSec);
    const entry = this.catalog.get(req.cueId);
    if (!entry) return this.reject('unknown_cue');

    if (entry.cueId === 'chime:3note:fracture' && !req.fractureUnlocked) {
      return this.reject('fracture_gate_locked');
    }

    if (this.revealSilenceActive && !entry.allowDuringReveal) {
      return this.reject('reveal_silence');
    }

    const urgentActive = req.nowSec < this.urgentDuckUntilSec;
    if (urgentActive && entry.interruptibleByUrgentOrder) {
      this.interruptedCount++;
      return this.reject('interrupted_by_urgent_order');
    }

    const spatial = evaluateSpatialRouting(entry, req);
    if (!spatial.audible) {
      return this.reject(spatial.reason ?? 'fog_occluded');
    }

    const lastAt = this.lastTriggerByCue.get(entry.cueId);
    if (lastAt !== undefined && entry.minIntervalSec > 0 && req.nowSec - lastAt < entry.minIntervalSec) {
      return this.reject('min_interval_throttled');
    }

    const visualTell = spatial.allowVisualTell ? entry.visibleEquivalent : null;
    const caption = entry.captionFallback;

    if (this.silentPlayMode) {
      this.lastTriggerByCue.set(entry.cueId, req.nowSec);
      this.admittedCount++;
      return {
        admitted: true,
        reason: 'silent_play_visual_only',
        voice: null,
        stolenVoiceIds: [],
        visualTell,
        caption,
      };
    }

    const stolenVoiceIds = this.makeRoomFor(entry);
    if (stolenVoiceIds === null) {
      this.shedCount++;
      return this.reject('voice_limit_shed');
    }

    const url = resolveCampaignSfxVariantUrl(entry.cueId, req.variantId) ?? `./${entry.packagedPath}`;
    const variant = req.variantId ? entry.variants.find((v) => v.variantId === req.variantId) : undefined;
    const dur = variant ? variant.durationSec : entry.durationSec;
    const duckedGainDb = urgentActive && !entry.critical && entry.category !== 'chime' ? this.urgentDuckDb : 0;
    const gainScale = clamp(req.gainScale ?? 1, 0, 2);
    const finalGain = Number((spatial.gain * gainScale * dbToLinear(duckedGainDb)).toFixed(3));

    const voiceId = `csfx-${++this.seq}`;
    const voice: ActiveCampaignVoice = {
      voiceId,
      cueId: entry.cueId,
      url,
      variantId: variant ? variant.variantId : null,
      entry,
      startedAtSec: req.nowSec,
      endsAtSec: entry.loop.seamlessLoop ? Infinity : req.nowSec + dur,
      looping: entry.loop.seamlessLoop,
      gain: finalGain,
      duckedGainDb,
      pan: spatial.pan,
      lowpassHz: spatial.lowpassHz,
      highpassHz: spatial.highpassHz,
      leaksEntityIdentity: spatial.leaksEntityIdentity,
    };

    this.voices.set(voiceId, voice);
    this.lastTriggerByCue.set(entry.cueId, req.nowSec);
    this.admittedCount++;
    return {
      admitted: true,
      reason: 'admitted',
      voice,
      stolenVoiceIds,
      visualTell,
      caption,
    };
  }

  private reject(reason: SfxRejectReason): SfxDispatchResult {
    this.rejectedCount++;
    return {
      admitted: false,
      reason,
      voice: null,
      stolenVoiceIds: [],
      visualTell: null,
      caption: null,
    };
  }

  private findStealableVictim(
    incoming: CampaignSfxEntry,
    predicate: (v: ActiveCampaignVoice) => boolean
  ): ActiveCampaignVoice | null {
    const candidates = Array.from(this.voices.values()).filter(predicate);
    if (!candidates.length) return null;
    candidates.sort(compareShedOrder);
    const best = candidates[0];
    const incomingRank = (incoming.critical ? 10 : 0) + incoming.duckingPriority;
    const victimRank = (best.entry.critical ? 10 : 0) + best.entry.duckingPriority;
    // Always shed strictly lower-ranked voices; allow same-cue replacement on solo/max-1 slots
    if (incomingRank > victimRank) return best;
    if (incoming.cueId === best.cueId && incoming.maxConcurrent === 1) return best;
    return null;
  }

  private makeRoomFor(incoming: CampaignSfxEntry): string[] | null {
    const budget = AUDIO_LOAD_TIER_BUDGETS[this.loadTier];
    const groupCap = budget.groupCeilings[incoming.concurrencyGroup];
    const toSteal: ActiveCampaignVoice[] = [];
    const excluded = new Set<string>();

    const sameCueVoices = Array.from(this.voices.values()).filter((v) => v.cueId === incoming.cueId);
    if (sameCueVoices.length >= incoming.maxConcurrent) {
      const victim = this.findStealableVictim(incoming, (v) => v.cueId === incoming.cueId && !excluded.has(v.voiceId));
      if (!victim) return null;
      toSteal.push(victim);
      excluded.add(victim.voiceId);
    }

    const groupActive = Array.from(this.voices.values()).filter(
      (v) => v.entry.concurrencyGroup === incoming.concurrencyGroup && !excluded.has(v.voiceId)
    ).length;
    if (groupActive >= groupCap) {
      const victim = this.findStealableVictim(
        incoming,
        (v) => v.entry.concurrencyGroup === incoming.concurrencyGroup && !excluded.has(v.voiceId)
      );
      if (!victim) return null;
      toSteal.push(victim);
      excluded.add(victim.voiceId);
    }

    const remainingTotal = this.voices.size - excluded.size;
    if (remainingTotal >= budget.maxPrimaryVoices) {
      const victim = this.findStealableVictim(incoming, (v) => !excluded.has(v.voiceId));
      if (!victim) return null;
      toSteal.push(victim);
      excluded.add(victim.voiceId);
    }

    const stolenIds: string[] = [];
    for (const v of toSteal) {
      this.voices.delete(v.voiceId);
      stolenIds.push(v.voiceId);
      this.shedCount++;
    }
    return stolenIds;
  }

  private enforceBudgetsOnDowngrade(): string[] {
    const budget = AUDIO_LOAD_TIER_BUDGETS[this.loadTier];
    const dropped: string[] = [];

    for (const group of Object.keys(budget.groupCeilings) as ConcurrencyGroup[]) {
      const cap = budget.groupCeilings[group];
      const inGroup = Array.from(this.voices.values())
        .filter((v) => v.entry.concurrencyGroup === group)
        .sort(compareShedOrder);
      while (inGroup.length > cap) {
        const victim = inGroup.shift()!;
        this.voices.delete(victim.voiceId);
        dropped.push(victim.voiceId);
      }
    }

    if (this.voices.size > budget.maxPrimaryVoices) {
      const all = Array.from(this.voices.values()).sort(compareShedOrder);
      while (this.voices.size > budget.maxPrimaryVoices && all.length > 0) {
        const victim = all.shift()!;
        this.voices.delete(victim.voiceId);
        dropped.push(victim.voiceId);
      }
    }

    this.shedCount += dropped.length;
    return dropped;
  }
}
