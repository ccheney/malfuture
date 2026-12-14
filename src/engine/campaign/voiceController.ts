/**
 * Campaign Cast & Radio Voice Controller (#348).
 *
 * Manages strict single-channel campaign speech playback (`voice_queue`),
 * spatial/medium filter routing (2.7 kHz intelligibility pocket & 2.35 kHz
 * music ducking), clean optional-bark interruption on urgent orders,
 * missed-visit alternate line selection, Gate 47 acoustic continuity,
 * the Aurelia M8 change in the Director's voice, and full sound-disabled
 * readable transcript parity.
 *
 * Simulation-read-only and hardware-independent: never mutates simulation state,
 * never leaks Fog-of-War coordinates, and never loads remote URLs.
 */
import { DEFAULT_LOCALE, type SupportedLocale } from '../../i18n/types.js';
import {
  CAMPAIGN_VOICE_LINES,
  VOICE_CAST_BY_SPEAKER_ID,
  VOICE_IDENTITY_ACOUSTIC_CHECKS,
  VOICE_LINE_BY_ID,
  VOICE_MEDIUM_FILTER_PRESETS,
  resolveCampaignVoiceLocaleAsset,
  type CampaignVoiceEntry,
  type DirectorVoiceState,
  type ResolvedVoiceLocaleAsset,
  type TimedTranscriptCue,
  type VoiceMedium,
  type VoiceMediumFilterPreset,
} from './voiceCatalog.js';

export interface CampaignVoiceNarrativeState {
  readonly completedHomeVisits: ReadonlySet<string>;
  readonly directorVoiceChanged: boolean;
  readonly aureliaSpireStage3Complete: boolean;
  readonly vennInsideCab: boolean;
  readonly gateArchivalPlayback: boolean;
  readonly chitinPerspectiveOnHandover: boolean;
}

export interface SpatialVoiceHint {
  /** Signed stereo pan in [-1, 1] for positioned witness/gate speech; forced 0 on public/orbital feeds. */
  readonly panHint?: number;
  /** Listener distance in world units for positioned street/gate speech (0 = close). */
  readonly distanceWu?: number;
  readonly maxRangeWu?: number;
}

export interface SpatialFilterChainSpec extends VoiceMediumFilterPreset {
  readonly preset: VoiceMediumFilterPreset;
  readonly pan: number;
  readonly distanceGain: number;
  readonly effectiveLowpassHz: number;
}

export interface ActiveVoicePlayback {
  readonly handleId: string | null;
  readonly audioSuppressed: boolean;
  readonly entry: CampaignVoiceEntry;
  readonly localeAsset: ResolvedVoiceLocaleAsset;
  readonly filterChain: SpatialFilterChainSpec;
  readonly startedAtMs: number;
  readonly endsAtMs: number;
}

export interface InterruptedVoiceRecord {
  readonly handleId: string | null;
  readonly entryId: string;
  readonly lineId: string;
  readonly speakerId: string;
  readonly startedAtMs: number;
  readonly interruptedAtMs: number;
  readonly elapsedMs: number;
  readonly supersededByEntryId: string | null;
  readonly spokenCues: readonly TimedTranscriptCue[];
  readonly droppedCues: readonly TimedTranscriptCue[];
}

export type VoiceDispatchReason =
  | 'started'
  | 'started_silent_mode'
  | 'queued'
  | 'preempted_bark'
  | 'unknown_entry'
  | 'skipped_visit_completed'
  | 'dropped_during_priority_speech';

export interface VoiceDispatchResult {
  readonly admitted: boolean;
  readonly reason: VoiceDispatchReason;
  readonly active: ActiveVoicePlayback | null;
  readonly interrupted: InterruptedVoiceRecord | null;
  readonly queuedDepth: number;
  readonly readableItem: SilentVoiceFeedItem | null;
}

export interface SilentVoiceFeedItem {
  readonly entryId: string;
  readonly lineId: string;
  readonly speakerId: string;
  readonly speakerLabel: string;
  readonly medium: VoiceMedium;
  readonly mediumBadge: string;
  readonly directorVoiceState: DirectorVoiceState | null;
  readonly status: 'active' | 'completed' | 'interrupted';
  readonly startedAtMs: number;
  readonly endsAtMs: number;
  readonly interruptedAtMs: number | null;
  readonly activeCue: TimedTranscriptCue | null;
  readonly spokenCues: readonly TimedTranscriptCue[];
  readonly fullText: string;
  readonly audioDescription: string;
}

export interface DirectorVoiceProfile {
  readonly speakerId: 'orbital-director';
  readonly changed: boolean;
  readonly state: 'borrowed_gale' | 'native_unfiltered';
  readonly activeVoiceId: string;
  readonly medium: VoiceMedium;
  readonly entryId: string;
}

export interface DirectorVoiceChangeEvent {
  readonly speakerId: 'orbital-director';
  readonly previousVoiceId: string;
  readonly nextVoiceId: string;
  readonly previousMedium: VoiceMedium;
  readonly nextMedium: VoiceMedium;
  readonly centroidDeltaHz: number;
  readonly presenceBandDeltaPct: number;
  readonly midBreathDispatch: VoiceDispatchResult;
}

export interface CampaignVoiceTelemetry {
  readonly soundDisabled: boolean;
  readonly locale: SupportedLocale;
  readonly activeAudioHandleCount: number;
  readonly hasActivePlayback: boolean;
  readonly queuedCount: number;
  readonly completedCount: number;
  readonly interruptedCount: number;
  readonly directorVoiceChanged: boolean;
  readonly activeDuckSfxDb: number;
  readonly activeDuckMusicDb: number;
}

interface QueuedVoiceRequest {
  readonly entry: CampaignVoiceEntry;
  readonly locale: SupportedLocale;
  readonly spatial?: SpatialVoiceHint;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

/**
 * Pure Web Audio spatial/medium filter chain specification for any campaign
 * voice entry. Public broadcasts & orbital telemetry stay centered (`pan: 0`)
 * so no hidden Fog-of-War source bearings can leak.
 */
export function buildSpatialFilterChainSpec(
  entry: CampaignVoiceEntry,
  hint?: SpatialVoiceHint
): SpatialFilterChainSpec {
  const preset = VOICE_MEDIUM_FILTER_PRESETS[entry.medium];
  const positioned = entry.medium === 'street_witness' || entry.medium === 'gate_megaphone';
  const pan = positioned ? Number(clamp(hint?.panHint ?? 0, -1, 1).toFixed(2)) : 0;
  const maxRange = Math.max(1, hint?.maxRangeWu ?? 60);
  const dist = positioned ? Math.max(0, hint?.distanceWu ?? 0) : 0;
  const norm = clamp(dist / maxRange, 0, 1);
  const distanceGain = positioned ? Number((1 / (1 + norm * 1.4)).toFixed(3)) : 1;
  const airRoll = positioned ? Math.round(norm * 2400) : 0;
  const effectiveLowpassHz = Math.max(preset.highpassHz + 600, preset.lowpassHz - airRoll);

  return Object.freeze({
    ...preset,
    preset,
    pan,
    distanceGain,
    effectiveLowpassHz,
  });
}

export function createDefaultVoiceNarrativeState(
  overrides: Partial<CampaignVoiceNarrativeState> = {}
): CampaignVoiceNarrativeState {
  return {
    completedHomeVisits: overrides.completedHomeVisits ?? new Set<string>(),
    directorVoiceChanged: overrides.directorVoiceChanged ?? false,
    aureliaSpireStage3Complete: overrides.aureliaSpireStage3Complete ?? true,
    vennInsideCab: overrides.vennInsideCab ?? false,
    gateArchivalPlayback: overrides.gateArchivalPlayback ?? false,
    chitinPerspectiveOnHandover: overrides.chitinPerspectiveOnHandover ?? false,
  };
}

/**
 * Resolve the exact campaign voice entry for a stable line ID given current
 * campaign narrative state (missed vs completed home visits, Director's voice
 * change, Spire radio breakup, Venn cab mic, Gate 47 archival tape, and
 * Day-12 relay perspective).
 */
export function selectContextualVoiceEntry(
  lineId: string,
  state: CampaignVoiceNarrativeState,
  speakerIdHint?: string
): CampaignVoiceEntry | null {
  if (lineId === 'shared-b3-very-big-car') {
    const id = state.completedHomeVisits.has('aurelia-visit-2')
      ? 'voice:sweeper:b3-visited-by-june'
      : 'voice:sweeper:b3-missed-visit';
    return VOICE_LINE_BY_ID.get(id) ?? null;
  }
  if (lineId === 'au-bark-june-missed-visit') {
    if (state.completedHomeVisits.has('aurelia-visit-2')) return null;
    return VOICE_LINE_BY_ID.get('voice:june:optional-missed-visit-audit') ?? null;
  }
  if (lineId === 'ib-bark-tack-weld') {
    if (state.completedHomeVisits.has('ironbloom-visit-3')) return null;
    return VOICE_LINE_BY_ID.get('voice:tack:optional-weld-bark') ?? null;
  }
  if (lineId === 'gb-bark-pell-route') {
    if (state.completedHomeVisits.has('glassbone-visit-1')) return null;
    return VOICE_LINE_BY_ID.get('voice:pell:optional-route-bark') ?? null;
  }
  if (lineId === 'rb-bark-coil-missed-visit') {
    if (state.completedHomeVisits.has('rustborn-visit-2')) return null;
    return VOICE_LINE_BY_ID.get('voice:coil:optional-missed-visit-bark') ?? null;
  }
  if (lineId === 'shared-b3-how-many-in-sunday') {
    const id = state.aureliaSpireStage3Complete
      ? 'voice:orris:b3-hearing-clear'
      : 'voice:orris:b3-hearing-spire-breakup';
    return VOICE_LINE_BY_ID.get(id) ?? null;
  }
  if (lineId === 'ib-08-you-had-the-floor') {
    const id = state.vennInsideCab ? 'voice:venn:ib08-cab-thin' : 'voice:venn:ib08-open-speaker';
    return VOICE_LINE_BY_ID.get(id) ?? null;
  }
  if (lineId === 'ib-09-brief-let-me-in') {
    const id = state.gateArchivalPlayback ? 'voice:gate47:ib09-archival-decade' : 'voice:gate47:ib09-present-greeting';
    return VOICE_LINE_BY_ID.get(id) ?? null;
  }
  if (lineId === 'gb-09-witness-handover-chitin') {
    const id = state.chitinPerspectiveOnHandover ? 'voice:pell:gb09-radio-relay' : 'voice:pell:gb09-handover-witness';
    return VOICE_LINE_BY_ID.get(id) ?? null;
  }
  if (lineId === 'au-08-act-of-nature' && speakerIdHint === 'orbital-director') {
    const id = state.directorVoiceChanged
      ? 'voice:director:au08-post-change-native'
      : 'voice:director:au08-pre-change-gale';
    return VOICE_LINE_BY_ID.get(id) ?? null;
  }
  if (lineId === 'au-08-director-voice-change') {
    const id = state.directorVoiceChanged
      ? 'voice:director:au08-post-change-native'
      : 'voice:director:au08-midbreath-shift';
    return VOICE_LINE_BY_ID.get(id) ?? null;
  }

  return (
    CAMPAIGN_VOICE_LINES.find(
      (entry) => entry.lineId === lineId && (!speakerIdHint || entry.speakerId === speakerIdHint)
    ) ?? null
  );
}

function findCueAtElapsedMs(entry: CampaignVoiceEntry, elapsedMs: number): TimedTranscriptCue | null {
  if (elapsedMs < 0 || elapsedMs > entry.durationMs) return null;
  for (const cue of entry.timedTranscript) {
    if (elapsedMs >= cue.startMs && elapsedMs <= cue.endMs) return cue;
  }
  // Between sentence pauses inside active playback: retain the most recent spoken cue up to elapsedMs
  let latest: TimedTranscriptCue | null = null;
  for (const cue of entry.timedTranscript) {
    if (cue.startMs <= elapsedMs) latest = cue;
  }
  return latest;
}

function splitCuesAtElapsedMs(
  entry: CampaignVoiceEntry,
  elapsedMs: number
): { spoken: readonly TimedTranscriptCue[]; dropped: readonly TimedTranscriptCue[] } {
  const spoken: TimedTranscriptCue[] = [];
  const dropped: TimedTranscriptCue[] = [];
  for (const cue of entry.timedTranscript) {
    if (cue.startMs <= elapsedMs) spoken.push(cue);
    else dropped.push(cue);
  }
  return { spoken: Object.freeze(spoken), dropped: Object.freeze(dropped) };
}

function buildFeedItem(
  playback: ActiveVoicePlayback,
  status: 'active' | 'completed' | 'interrupted',
  nowMs: number,
  interruptedAtMs: number | null
): SilentVoiceFeedItem {
  const entry = playback.entry;
  const elapsed =
    status === 'interrupted' && interruptedAtMs !== null
      ? Math.max(0, interruptedAtMs - playback.startedAtMs)
      : status === 'completed'
        ? entry.durationMs
        : Math.max(0, nowMs - playback.startedAtMs);
  const { spoken } = splitCuesAtElapsedMs(entry, elapsed);
  const activeCue = status === 'active' ? findCueAtElapsedMs(entry, elapsed) : null;
  const cueMedium = activeCue ? activeCue.medium : entry.medium;
  const mediumBadge = VOICE_MEDIUM_FILTER_PRESETS[cueMedium].silentMediumBadge;

  return Object.freeze({
    entryId: entry.id,
    lineId: entry.lineId,
    speakerId: entry.speakerId,
    speakerLabel: entry.silentEquivalent.speakerLabel,
    medium: cueMedium,
    mediumBadge,
    directorVoiceState: entry.directorVoiceState ?? null,
    status,
    startedAtMs: playback.startedAtMs,
    endsAtMs: playback.endsAtMs,
    interruptedAtMs,
    activeCue,
    spokenCues: spoken,
    fullText:
      status === 'interrupted'
        ? spoken
            .map((c) => c.text)
            .join(' ')
            .trim()
        : entry.silentEquivalent.fullText,
    audioDescription: entry.silentEquivalent.audioDescription,
  });
}

export class CampaignVoiceController {
  private locale: SupportedLocale;
  private soundDisabled = false;
  private state: CampaignVoiceNarrativeState;
  private active: ActiveVoicePlayback | null = null;
  private readonly queue: QueuedVoiceRequest[] = [];
  private readonly feedHistory: SilentVoiceFeedItem[] = [];
  private readonly interruptedHistory: InterruptedVoiceRecord[] = [];
  private readonly activeAudioHandles = new Set<string>();
  private seq = 0;
  private completedCount = 0;

  constructor(
    options: {
      readonly locale?: SupportedLocale;
      readonly soundDisabled?: boolean;
      readonly narrativeState?: Partial<CampaignVoiceNarrativeState>;
    } = {}
  ) {
    this.locale = options.locale ?? DEFAULT_LOCALE;
    this.soundDisabled = Boolean(options.soundDisabled);
    this.state = createDefaultVoiceNarrativeState(options.narrativeState);
  }

  setLocale(locale: SupportedLocale): void {
    this.locale = locale;
  }

  setSoundDisabled(disabled: boolean): void {
    this.soundDisabled = disabled;
    if (disabled) {
      this.activeAudioHandles.clear();
      if (this.active && this.active.handleId !== null) {
        this.active = Object.freeze({
          ...this.active,
          handleId: null,
          audioSuppressed: true,
        });
      }
    }
  }

  setNarrativeState(partial: Partial<CampaignVoiceNarrativeState>): void {
    this.state = {
      ...this.state,
      ...partial,
    };
  }

  getNarrativeState(): CampaignVoiceNarrativeState {
    return this.state;
  }

  getDirectorVoiceProfile(): DirectorVoiceProfile {
    const cast = VOICE_CAST_BY_SPEAKER_ID.get('orbital-director')!;
    if (this.state.directorVoiceChanged) {
      return Object.freeze({
        speakerId: 'orbital-director',
        changed: true,
        state: 'native_unfiltered',
        activeVoiceId: cast.alternateVoiceId!,
        medium: 'private_close',
        entryId: 'voice:director:au08-post-change-native',
      });
    }
    return Object.freeze({
      speakerId: 'orbital-director',
      changed: false,
      state: 'borrowed_gale',
      activeVoiceId: cast.voiceId,
      medium: 'orbital_telemetry',
      entryId: 'voice:director:au08-pre-change-gale',
    });
  }

  /**
   * Execute the canonical Aurelia M8 Director voice transition: preserves
   * `speakerId: 'orbital-director'`, switches from Grandmother Gale's orbital
   * throat-mic voice to the native unfiltered voice mid-breath, and updates
   * subsequent Director line selection automatically.
   */
  triggerDirectorVoiceChange(nowMs: number, spatial?: SpatialVoiceHint): DirectorVoiceChangeEvent {
    const before = this.getDirectorVoiceProfile();
    this.state = { ...this.state, directorVoiceChanged: true };
    const after = this.getDirectorVoiceProfile();
    const midBreathDispatch = this.playEntry('voice:director:au08-midbreath-shift', nowMs, { spatial });
    const checks = VOICE_IDENTITY_ACOUSTIC_CHECKS.directorVoiceChange;
    return Object.freeze({
      speakerId: 'orbital-director',
      previousVoiceId: before.activeVoiceId,
      nextVoiceId: after.activeVoiceId,
      previousMedium: before.medium,
      nextMedium: after.medium,
      centroidDeltaHz: checks.preChange.spectralCentroidHz - checks.postChange.spectralCentroidHz,
      presenceBandDeltaPct: Number(
        (checks.preChange.presenceBandRatioPct - checks.postChange.presenceBandRatioPct).toFixed(1)
      ),
      midBreathDispatch,
    });
  }

  /** Convenience helper for Gate 47 threshold scale, present greeting, or decades-apart archival tape. */
  playGateVoice(
    kind: 'scale' | 'present' | 'archival',
    nowMs: number,
    spatial?: SpatialVoiceHint
  ): VoiceDispatchResult {
    const entryId =
      kind === 'scale'
        ? 'voice:gate47:ib01-scale'
        : kind === 'archival'
          ? 'voice:gate47:ib09-archival-decade'
          : 'voice:gate47:ib09-present-greeting';
    return this.playEntry(entryId, nowMs, { spatial });
  }

  playContextualLine(
    lineId: string,
    nowMs: number,
    options: {
      readonly speakerId?: string;
      readonly locale?: SupportedLocale;
      readonly spatial?: SpatialVoiceHint;
    } = {}
  ): VoiceDispatchResult {
    this.update(nowMs);
    const entry = selectContextualVoiceEntry(lineId, this.state, options.speakerId);
    if (!entry) {
      const isVisitSkip =
        lineId === 'au-bark-june-missed-visit' ||
        lineId === 'ib-bark-tack-weld' ||
        lineId === 'gb-bark-pell-route' ||
        lineId === 'rb-bark-coil-missed-visit';
      return Object.freeze({
        admitted: false,
        reason: isVisitSkip ? 'skipped_visit_completed' : 'unknown_entry',
        active: this.active,
        interrupted: null,
        queuedDepth: this.queue.length,
        readableItem: null,
      });
    }
    return this.playEntry(entry.id, nowMs, { locale: options.locale, spatial: options.spatial });
  }

  playEntry(
    entryId: string,
    nowMs: number,
    options: { readonly locale?: SupportedLocale; readonly spatial?: SpatialVoiceHint } = {}
  ): VoiceDispatchResult {
    this.update(nowMs);
    const entry = VOICE_LINE_BY_ID.get(entryId);
    if (!entry) {
      return Object.freeze({
        admitted: false,
        reason: 'unknown_entry',
        active: this.active,
        interrupted: null,
        queuedDepth: this.queue.length,
        readableItem: null,
      });
    }

    const reqLocale = options.locale ?? this.locale;

    if (this.active) {
      if (entry.interruptible) {
        return Object.freeze({
          admitted: false,
          reason: 'dropped_during_priority_speech',
          active: this.active,
          interrupted: null,
          queuedDepth: this.queue.length,
          readableItem: null,
        });
      }
      if (this.active.entry.interruptible || entry.priority === 'urgent_order') {
        const interrupted = this.preemptActive(nowMs, entry.id);
        const started = this.startNow(entry, reqLocale, nowMs, options.spatial);
        return Object.freeze({
          admitted: true,
          reason: 'preempted_bark',
          active: started,
          interrupted,
          queuedDepth: this.queue.length,
          readableItem: buildFeedItem(started, 'active', nowMs, null),
        });
      }
      this.queue.push({ entry, locale: reqLocale, spatial: options.spatial });
      return Object.freeze({
        admitted: true,
        reason: 'queued',
        active: this.active,
        interrupted: null,
        queuedDepth: this.queue.length,
        readableItem: null,
      });
    }

    const started = this.startNow(entry, reqLocale, nowMs, options.spatial);
    return Object.freeze({
      admitted: true,
      reason: this.soundDisabled ? 'started_silent_mode' : 'started',
      active: started,
      interrupted: null,
      queuedDepth: this.queue.length,
      readableItem: buildFeedItem(started, 'active', nowMs, null),
    });
  }

  /**
   * Interrupt any active optional bark or ambient radio stream on an urgent
   * player order, optionally starting a priority order callout immediately.
   */
  interruptWithUrgentOrder(
    nowMs: number,
    replacementEntryId?: string,
    spatial?: SpatialVoiceHint
  ): VoiceDispatchResult {
    this.update(nowMs);
    if (replacementEntryId) {
      return this.playEntry(replacementEntryId, nowMs, { spatial });
    }
    if (this.active && this.active.entry.interruptible) {
      const interrupted = this.preemptActive(nowMs, null);
      return Object.freeze({
        admitted: true,
        reason: 'preempted_bark',
        active: null,
        interrupted,
        queuedDepth: this.queue.length,
        readableItem: null,
      });
    }
    return Object.freeze({
      admitted: false,
      reason: 'dropped_during_priority_speech',
      active: this.active,
      interrupted: null,
      queuedDepth: this.queue.length,
      readableItem: null,
    });
  }

  /** Advance playback clock, finalizing completed lines and dequeuing pending mandatory lines. */
  update(nowMs: number): void {
    while (this.active && this.active.endsAtMs <= nowMs) {
      const finished = this.active;
      if (finished.handleId) this.activeAudioHandles.delete(finished.handleId);
      this.feedHistory.push(buildFeedItem(finished, 'completed', finished.endsAtMs, null));
      this.completedCount += 1;
      this.active = null;

      const next = this.queue.shift();
      if (next) {
        this.active = this.startNow(next.entry, next.locale, finished.endsAtMs, next.spatial);
      }
    }
  }

  stopAll(): void {
    this.activeAudioHandles.clear();
    this.active = null;
    this.queue.length = 0;
  }

  getActivePlayback(): ActiveVoicePlayback | null {
    return this.active;
  }

  getInterruptedHistory(): readonly InterruptedVoiceRecord[] {
    return this.interruptedHistory;
  }

  /**
   * Returns the exact active caption cue at `nowMs` (identical in audio-enabled
   * and sound-disabled modes; never leaks stale captions from interrupted barks).
   */
  getReadableCaptionSnapshot(nowMs: number): SilentVoiceFeedItem | null {
    this.update(nowMs);
    if (!this.active) return null;
    return buildFeedItem(this.active, 'active', nowMs, null);
  }

  /**
   * Full readable transcript feed for sound-disabled / silent-play mode (and
   * caption history log): includes completed, interrupted (truncated cleanly at
   * interruption timestamp), and currently active voice entries.
   */
  renderSilentVoiceFeed(nowMs: number): readonly SilentVoiceFeedItem[] {
    this.update(nowMs);
    const out: SilentVoiceFeedItem[] = [...this.feedHistory];
    if (this.active) {
      out.push(buildFeedItem(this.active, 'active', nowMs, null));
    }
    return Object.freeze(out);
  }

  getTelemetry(nowMs: number): CampaignVoiceTelemetry {
    this.update(nowMs);
    const preset = this.active ? this.active.filterChain : null;
    return Object.freeze({
      soundDisabled: this.soundDisabled,
      locale: this.locale,
      activeAudioHandleCount: this.activeAudioHandles.size,
      hasActivePlayback: this.active !== null,
      queuedCount: this.queue.length,
      completedCount: this.completedCount,
      interruptedCount: this.interruptedHistory.length,
      directorVoiceChanged: this.state.directorVoiceChanged,
      activeDuckSfxDb: preset && !this.soundDisabled ? preset.duckSfxDb : 0,
      activeDuckMusicDb: preset && !this.soundDisabled ? preset.duckMusicDb : 0,
    });
  }

  private startNow(
    entry: CampaignVoiceEntry,
    locale: SupportedLocale,
    nowMs: number,
    spatial?: SpatialVoiceHint
  ): ActiveVoicePlayback {
    const localeAsset = resolveCampaignVoiceLocaleAsset(entry.id, locale)!;
    const filterChain = buildSpatialFilterChainSpec(entry, spatial);
    const handleId = this.soundDisabled ? null : `cvoice-${++this.seq}`;
    if (handleId) this.activeAudioHandles.add(handleId);
    const playback: ActiveVoicePlayback = Object.freeze({
      handleId,
      audioSuppressed: this.soundDisabled,
      entry,
      localeAsset,
      filterChain,
      startedAtMs: nowMs,
      endsAtMs: nowMs + entry.durationMs,
    });
    this.active = playback;
    return playback;
  }

  private preemptActive(nowMs: number, supersededByEntryId: string | null): InterruptedVoiceRecord {
    const prev = this.active!;
    if (prev.handleId) this.activeAudioHandles.delete(prev.handleId);
    const elapsedMs = Math.max(0, Math.min(prev.entry.durationMs, nowMs - prev.startedAtMs));
    const { spoken, dropped } = splitCuesAtElapsedMs(prev.entry, elapsedMs);
    const rec: InterruptedVoiceRecord = Object.freeze({
      handleId: prev.handleId,
      entryId: prev.entry.id,
      lineId: prev.entry.lineId,
      speakerId: prev.entry.speakerId,
      startedAtMs: prev.startedAtMs,
      interruptedAtMs: nowMs,
      elapsedMs,
      supersededByEntryId,
      spokenCues: spoken,
      droppedCues: dropped,
    });
    this.interruptedHistory.push(rec);
    this.feedHistory.push(buildFeedItem(prev, 'interrupted', nowMs, nowMs));
    this.active = null;
    return rec;
  }
}
