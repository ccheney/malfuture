/**
 * Deterministic Campaign Broadcast & Opening Film Player (#343).
 *
 * Manages play, pause, resume, seekBeat, skip, archive replay, verbatim timed subtitles,
 * plain audio descriptions, full transcript export, reduced-motion mode, idempotent
 * order dispatch, mandatory briefing-book parity on skip, and CampaignScenarioEngine
 * briefing-clock pause/resume hooks.
 *
 * Pure deterministic module: zero DOM, storage, fs, net, engine, ui, or i18n imports.
 */

import type { CampaignBroadcastId, CampaignCommandId } from '../types.js';
import { resolveBroadcastScript, validateStagedBroadcasts } from './scripts.js';
import {
  CAMPAIGN_BROADCAST_PLAYER_SCHEMA_VERSION,
  type BroadcastBeatDef,
  type BroadcastBriefingRecord,
  type BroadcastOrderDispatchRecord,
  type BroadcastOrderSpec,
  type BroadcastPlaybackMode,
  type BroadcastPlaybackReceipt,
  type BroadcastPlaybackState,
  type BroadcastPlaybackStatus,
  type BroadcastPlayOptions,
  type BroadcastPlayerEvent,
  type BroadcastPlayerOptions,
  type BroadcastPlayerSnapshot,
  type BroadcastResolutionKind,
  type BroadcastScenarioClockHost,
  type BroadcastStageResolutionOptions,
  type BroadcastSubtitleCue,
  type BroadcastTranscript,
  type BroadcastTranscriptEntry,
  type ResolvedBroadcastScript,
} from './types.js';

function clampIntMs(ms: number): number {
  if (!Number.isFinite(ms) || ms <= 0) return 0;
  return Math.round(ms);
}

function makeBriefingKey(broadcastId: CampaignBroadcastId, commandId: CampaignCommandId): string {
  return `${broadcastId}:${commandId}`;
}

export function makeBroadcastOrderKey(
  broadcastId: CampaignBroadcastId,
  commandId: CampaignCommandId,
  orderId: string
): string {
  return `${broadcastId}:${commandId}:${orderId}`;
}

export function formatBroadcastTimestamp(ms: number): string {
  const clamped = Math.max(0, Math.round(ms));
  const totalTenths = Math.floor(clamped / 100);
  const tenths = totalTenths % 10;
  const totalSec = Math.floor(totalTenths / 10);
  const sec = totalSec % 60;
  const min = Math.floor(totalSec / 60);
  return `${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}.${tenths}`;
}

export function computeBeatTimeBounds(
  beats: readonly BroadcastBeatDef[]
): readonly { readonly startMs: number; readonly endMs: number }[] {
  const bounds: { readonly startMs: number; readonly endMs: number }[] = [];
  let cursor = 0;
  for (let i = 0; i < beats.length; i++) {
    const startMs = cursor;
    const endMs = startMs + beats[i].durationMs;
    bounds.push(Object.freeze({ startMs, endMs }));
    cursor = endMs;
  }
  return Object.freeze(bounds);
}

export function buildSubtitleCueForBeat(
  script: ResolvedBroadcastScript,
  beatIndex: number,
  reducedMotion: boolean
): BroadcastSubtitleCue | null {
  if (beatIndex < 0 || beatIndex >= script.beats.length) return null;
  const beat = script.beats[beatIndex];
  const bounds = computeBeatTimeBounds(script.beats);
  const { startMs, endMs } = bounds[beatIndex];
  const effectiveMotion = reducedMotion ? 'static_crossfade' : beat.cameraMotion;
  return Object.freeze({
    beatId: beat.id,
    beatIndex,
    totalBeats: script.beats.length,
    title: beat.title,
    location: beat.location,
    startMs,
    endMs,
    turns: beat.turns,
    narration: beat.narration,
    audioDescription: beat.audioDescription,
    chimeNoteCount: beat.chimeNoteCount,
    visualOverlay: beat.visualOverlay,
    cameraMotion: beat.cameraMotion,
    effectiveMotion,
    cameraSweepEnabled: !reducedMotion && beat.cameraMotion !== 'static_crossfade',
    cameraShakeEnabled: !reducedMotion && beat.cameraMotion === 'signal_static_dropout',
    silentPlayParity: true,
  });
}

export function buildBroadcastTranscript(script: ResolvedBroadcastScript): BroadcastTranscript {
  const bounds = computeBeatTimeBounds(script.beats);
  const entries: BroadcastTranscriptEntry[] = script.beats.map((beat, i) =>
    Object.freeze({
      beatId: beat.id,
      index: beat.index,
      startMs: bounds[i].startMs,
      endMs: bounds[i].endMs,
      title: beat.title,
      location: beat.location,
      narration: beat.narration,
      turns: beat.turns,
      audioDescription: beat.audioDescription,
      audioCueIds: beat.audioCueIds,
      chimeNoteCount: beat.chimeNoteCount,
      segment: beat.segment,
    })
  );

  return Object.freeze({
    broadcastId: script.id,
    commandId: script.commandId,
    title: script.title,
    subtitle: script.subtitle,
    horizonState: script.horizonState,
    perspectiveLabel: `${script.perspective.commandName} (${script.perspective.roleTitle})`,
    totalDurationMs: script.totalDurationMs,
    signalInterrupted: script.signalInterrupted,
    voteDelivered: script.voteDelivered,
    entries: Object.freeze(entries),
    briefing: script.briefing,
  });
}

export function formatBroadcastTranscriptText(transcript: BroadcastTranscript): string {
  const lines: string[] = [
    transcript.title,
    `${transcript.perspectiveLabel} · Horizon: Intact Vesper`,
    ...(transcript.signalInterrupted ? ['Status: Signal interrupted until Sovereign Spire Stage 3 completes.'] : []),
    '',
  ];

  for (const entry of transcript.entries) {
    lines.push(
      `[${formatBroadcastTimestamp(entry.startMs)} - ${formatBroadcastTimestamp(entry.endMs)}] ${entry.title} — ${entry.location}`
    );
    lines.push(`  ${entry.narration}`);
    for (const turn of entry.turns) {
      const tag = turn.channelTag === 'recording' ? ' (recording)' : turn.channelTag === 'live' ? ' (live)' : '';
      lines.push(`  ${turn.speakerName}${tag}: "${turn.line}"`);
    }
    lines.push(`  [Sound: ${entry.audioDescription}]`);
    lines.push('');
  }

  lines.push('BRIEFING RECORD');
  lines.push(`  Order: ${transcript.briefing.order}`);
  lines.push(`  Stakes: ${transcript.briefing.stakes}`);
  lines.push(
    `  Known Addresses: ${transcript.briefing.knownAddresses
      .map((a) => `${a.label} (${a.district}${a.coord ? ` ${a.coord}` : ''})`)
      .join('; ')}`
  );
  for (const c of transcript.briefing.mandatoryClues) {
    lines.push(`  Clue: ${c.text}`);
  }
  if (transcript.briefing.dispatchBoardNote) {
    lines.push(`  Dispatch Board: ${transcript.briefing.dispatchBoardNote}`);
  }
  if (transcript.briefing.sealedSecretNote) {
    lines.push(`  Testimony Scope: ${transcript.briefing.sealedSecretNote}`);
  }
  return lines.join('\n');
}

export class CampaignBroadcastPlayer {
  private _defaultCommandId: CampaignCommandId;
  private _reducedMotion: boolean;
  private _subtitlesEnabled: boolean;
  private _audioDescriptionsEnabled: boolean;
  private _scenarioHost: BroadcastScenarioClockHost | null;
  private _onDispatchOrder: ((record: BroadcastOrderDispatchRecord) => void) | null;
  private _onAudioCue: ((cueIds: readonly string[], beat: BroadcastBeatDef) => void) | null;

  private _status: BroadcastPlaybackStatus;
  private _mode: BroadcastPlaybackMode;
  private _activeScript: ResolvedBroadcastScript | null;
  private _activeBounds: readonly { readonly startMs: number; readonly endMs: number }[];
  private _currentBeatIndex: number;
  private _elapsedMs: number;
  private _holdingScenarioPause: boolean;

  private _dispatchedOrderKeys: Set<string>;
  private _dispatchedBroadcastKeys: Set<string>;
  private _dispatchHistory: BroadcastOrderDispatchRecord[];
  private _dispatchSeq: number;
  private _blockedDuplicateDispatchCount: number;
  private _briefingBook: Map<string, BroadcastBriefingRecord>;
  private _receipts: Map<string, BroadcastPlaybackReceipt>;
  private _listeners: Set<(event: BroadcastPlayerEvent) => void>;
  private _events: BroadcastPlayerEvent[];

  constructor(options?: BroadcastPlayerOptions) {
    this._defaultCommandId = options?.defaultCommandId ?? 'ironbloom';
    this._reducedMotion = Boolean(options?.reducedMotion);
    this._subtitlesEnabled = options?.subtitlesEnabled !== false;
    this._audioDescriptionsEnabled = options?.audioDescriptionsEnabled !== false;
    this._scenarioHost = options?.scenarioHost ?? null;
    this._onDispatchOrder = options?.onDispatchOrder ?? null;
    this._onAudioCue = options?.onAudioCue ?? null;

    this._status = 'idle';
    this._mode = 'live';
    this._activeScript = null;
    this._activeBounds = [];
    this._currentBeatIndex = 0;
    this._elapsedMs = 0;
    this._holdingScenarioPause = false;

    this._dispatchedOrderKeys = new Set();
    this._dispatchedBroadcastKeys = new Set();
    this._dispatchHistory = [];
    this._dispatchSeq = 0;
    this._blockedDuplicateDispatchCount = 0;
    this._briefingBook = new Map();
    this._receipts = new Map();
    this._listeners = new Set();
    this._events = [];
  }

  subscribe(listener: (event: BroadcastPlayerEvent) => void): () => void {
    this._listeners.add(listener);
    return () => {
      this._listeners.delete(listener);
    };
  }

  getEvents(): readonly BroadcastPlayerEvent[] {
    return [...this._events];
  }

  attachScenarioHost(host: BroadcastScenarioClockHost | null): void {
    if (this._scenarioHost === host) return;
    this._releaseScenarioPause('broadcast:host_changed');
    this._scenarioHost = host;
  }

  setReducedMotion(enabled: boolean): void {
    this._reducedMotion = Boolean(enabled);
  }

  setSubtitlesEnabled(enabled: boolean): void {
    this._subtitlesEnabled = Boolean(enabled);
  }

  setAudioDescriptionsEnabled(enabled: boolean): void {
    this._audioDescriptionsEnabled = Boolean(enabled);
  }

  getState(): BroadcastPlaybackState {
    const script = this._activeScript;
    const currentBeat = script ? (script.beats[this._currentBeatIndex] ?? null) : null;
    const totalDurationMs = script?.totalDurationMs ?? 0;
    const progressRatio = totalDurationMs > 0 ? Math.min(1, Math.max(0, this._elapsedMs / totalDurationMs)) : 0;
    return Object.freeze({
      status: this._status,
      mode: this._mode,
      script,
      currentBeatIndex: this._currentBeatIndex,
      currentBeat,
      activeSubtitle: script ? buildSubtitleCueForBeat(script, this._currentBeatIndex, this._reducedMotion) : null,
      elapsedMs: this._elapsedMs,
      totalDurationMs,
      progressRatio,
      reducedMotion: this._reducedMotion,
      subtitlesEnabled: this._subtitlesEnabled,
      audioDescriptionsEnabled: this._audioDescriptionsEnabled,
      holdingScenarioPause: this._holdingScenarioPause,
      dispatchedOrderCount: this._dispatchHistory.length,
      blockedDuplicateDispatchCount: this._blockedDuplicateDispatchCount,
    });
  }

  getActiveSubtitle(): BroadcastSubtitleCue | null {
    if (!this._activeScript) return null;
    return buildSubtitleCueForBeat(this._activeScript, this._currentBeatIndex, this._reducedMotion);
  }

  getTranscript(
    broadcastId?: CampaignBroadcastId,
    commandId?: CampaignCommandId,
    options?: BroadcastStageResolutionOptions
  ): BroadcastTranscript | null {
    if (!broadcastId) {
      return this._activeScript ? buildBroadcastTranscript(this._activeScript) : null;
    }
    const resolved = resolveBroadcastScript(broadcastId, commandId ?? this._defaultCommandId, options);
    return buildBroadcastTranscript(resolved);
  }

  getTranscriptText(
    broadcastId?: CampaignBroadcastId,
    commandId?: CampaignCommandId,
    options?: BroadcastStageResolutionOptions
  ): string {
    const transcript = this.getTranscript(broadcastId, commandId, options);
    return transcript ? formatBroadcastTranscriptText(transcript) : '';
  }

  getBriefingRecord(
    broadcastId: CampaignBroadcastId,
    commandId: CampaignCommandId = this._defaultCommandId
  ): BroadcastBriefingRecord | null {
    return this._briefingBook.get(makeBriefingKey(broadcastId, commandId)) ?? null;
  }

  getBriefingBook(): readonly BroadcastBriefingRecord[] {
    return Object.freeze([...this._briefingBook.values()]);
  }

  getReceipt(
    broadcastId: CampaignBroadcastId,
    commandId: CampaignCommandId = this._defaultCommandId
  ): BroadcastPlaybackReceipt | null {
    return this._receipts.get(makeBriefingKey(broadcastId, commandId)) ?? null;
  }

  getDispatchHistory(): readonly BroadcastOrderDispatchRecord[] {
    return Object.freeze([...this._dispatchHistory]);
  }

  hasDispatchedOrder(broadcastId: CampaignBroadcastId, commandId: CampaignCommandId, orderId: string): boolean {
    return this._dispatchedOrderKeys.has(makeBroadcastOrderKey(broadcastId, commandId, orderId));
  }

  play(broadcastId: CampaignBroadcastId, options?: BroadcastPlayOptions): ResolvedBroadcastScript {
    if (this._status === 'playing' || this._status === 'paused') {
      this._releaseScenarioPause('broadcast:replaced');
    }

    const commandId = options?.commandId ?? this._defaultCommandId;
    const mode: BroadcastPlaybackMode = options?.mode ?? 'live';
    const script = resolveBroadcastScript(broadcastId, commandId, options);

    const validation = validateStagedBroadcasts([script]);
    if (!validation.ok) {
      throw new Error(`Invalid staged broadcast ${broadcastId}: ${validation.issues[0]?.message ?? 'audit failed'}`);
    }

    this._activeScript = script;
    this._activeBounds = computeBeatTimeBounds(script.beats);
    this._mode = mode;
    this._status = 'playing';
    this._currentBeatIndex = 0;
    this._elapsedMs = 0;

    if (options?.pauseScenarioClock !== false) {
      this._acquireScenarioPause(options?.reason ?? `broadcast:${broadcastId}`);
    }

    this._emit({
      kind: 'playback.started',
      broadcastId,
      commandId,
      mode,
      reducedMotion: this._reducedMotion,
    });

    this._enterBeat(0, 'playback');
    return script;
  }

  replay(broadcastId: CampaignBroadcastId, options?: Omit<BroadcastPlayOptions, 'mode'>): ResolvedBroadcastScript {
    return this.play(broadcastId, {
      ...options,
      mode: 'replay',
      pauseScenarioClock: options?.pauseScenarioClock ?? true,
    });
  }

  pause(): boolean {
    if (this._status !== 'playing' || !this._activeScript) return false;
    this._status = 'paused';
    this._emit({
      kind: 'playback.paused',
      broadcastId: this._activeScript.id,
      elapsedMs: this._elapsedMs,
      beatIndex: this._currentBeatIndex,
    });
    return true;
  }

  resume(): boolean {
    if (this._status !== 'paused' || !this._activeScript) return false;
    this._status = 'playing';
    this._emit({
      kind: 'playback.resumed',
      broadcastId: this._activeScript.id,
      elapsedMs: this._elapsedMs,
      beatIndex: this._currentBeatIndex,
    });
    return true;
  }

  seekBeat(beatIndexOrId: number | string): boolean {
    const script = this._activeScript;
    if (!script || script.beats.length === 0) return false;
    const targetIndex =
      typeof beatIndexOrId === 'number'
        ? Math.max(0, Math.min(script.beats.length - 1, Math.floor(beatIndexOrId)))
        : script.beats.findIndex((b) => b.id === beatIndexOrId);
    if (targetIndex < 0 || targetIndex >= script.beats.length) return false;

    this._currentBeatIndex = targetIndex;
    this._elapsedMs = this._activeBounds[targetIndex]?.startMs ?? 0;
    if (this._status === 'completed' || this._status === 'skipped' || this._status === 'interrupted') {
      this._status = 'paused';
    }
    this._enterBeat(targetIndex, 'seek');
    return true;
  }

  advance(dtMs: number): BroadcastPlaybackState {
    if (this._status !== 'playing' || !this._activeScript) {
      return this.getState();
    }
    const delta = clampIntMs(dtMs);
    if (delta === 0) return this.getState();

    const script = this._activeScript;
    const nextElapsed = Math.min(script.totalDurationMs, this._elapsedMs + delta);
    this._elapsedMs = nextElapsed;

    while (this._currentBeatIndex + 1 < script.beats.length) {
      const nextBeatStart = this._activeBounds[this._currentBeatIndex + 1].startMs;
      if (nextElapsed < nextBeatStart) break;
      this._currentBeatIndex += 1;
      this._enterBeat(this._currentBeatIndex, 'playback');
    }

    if (nextElapsed >= script.totalDurationMs) {
      this._finishPlayback(script.signalInterrupted ? 'interrupted' : 'completed', 'playback');
    }
    return this.getState();
  }

  skip(): BroadcastBriefingRecord | null {
    const script = this._activeScript;
    if (!script) return null;
    if (this._status !== 'playing' && this._status !== 'paused') {
      return this.getBriefingRecord(script.id, script.commandId) ?? script.briefing;
    }

    this._elapsedMs = script.totalDurationMs;
    this._currentBeatIndex = Math.max(0, script.beats.length - 1);
    return this._finishPlayback('skipped', 'skip');
  }

  close(): void {
    if (this._status === 'playing' || this._status === 'paused') {
      this.skip();
    } else {
      this._releaseScenarioPause('broadcast:closed');
    }
    this._status = 'idle';
    this._activeScript = null;
    this._activeBounds = [];
    this._currentBeatIndex = 0;
    this._elapsedMs = 0;
  }

  serializeState(): BroadcastPlayerSnapshot {
    return Object.freeze({
      schemaVersion: CAMPAIGN_BROADCAST_PLAYER_SCHEMA_VERSION,
      defaultCommandId: this._defaultCommandId,
      reducedMotion: this._reducedMotion,
      subtitlesEnabled: this._subtitlesEnabled,
      audioDescriptionsEnabled: this._audioDescriptionsEnabled,
      dispatchedOrderKeys: Object.freeze([...this._dispatchedOrderKeys].sort()),
      dispatchedBroadcastKeys: Object.freeze([...this._dispatchedBroadcastKeys].sort()),
      dispatchHistory: Object.freeze([...this._dispatchHistory]),
      blockedDuplicateDispatchCount: this._blockedDuplicateDispatchCount,
      briefingBook: Object.freeze([...this._briefingBook.values()]),
      receipts: Object.freeze([...this._receipts.values()]),
    });
  }

  restoreState(snapshot: BroadcastPlayerSnapshot): void {
    if (snapshot.schemaVersion !== CAMPAIGN_BROADCAST_PLAYER_SCHEMA_VERSION) {
      throw new Error(`Unsupported broadcast player snapshot schemaVersion: ${String(snapshot.schemaVersion)}`);
    }
    this._releaseScenarioPause('broadcast:restored');
    this._status = 'idle';
    this._activeScript = null;
    this._activeBounds = [];
    this._currentBeatIndex = 0;
    this._elapsedMs = 0;

    this._defaultCommandId = snapshot.defaultCommandId;
    this._reducedMotion = Boolean(snapshot.reducedMotion);
    this._subtitlesEnabled = Boolean(snapshot.subtitlesEnabled);
    this._audioDescriptionsEnabled = Boolean(snapshot.audioDescriptionsEnabled);
    this._dispatchedOrderKeys = new Set(snapshot.dispatchedOrderKeys);
    this._dispatchedBroadcastKeys = new Set(snapshot.dispatchedBroadcastKeys);
    this._dispatchHistory = [...snapshot.dispatchHistory];
    this._dispatchSeq = this._dispatchHistory.reduce((max, r) => Math.max(max, r.dispatchSeq), 0);
    this._blockedDuplicateDispatchCount = Math.max(0, Math.floor(snapshot.blockedDuplicateDispatchCount));

    this._briefingBook.clear();
    for (const record of snapshot.briefingBook) {
      this._briefingBook.set(makeBriefingKey(record.broadcastId, record.commandId), record);
    }
    this._receipts.clear();
    for (const receipt of snapshot.receipts) {
      this._receipts.set(makeBriefingKey(receipt.broadcastId, receipt.commandId), receipt);
    }
  }

  private _emit(event: BroadcastPlayerEvent): void {
    this._events.push(event);
    for (const listener of this._listeners) {
      listener(event);
    }
  }

  private _acquireScenarioPause(reason: string): void {
    if (!this._scenarioHost || this._holdingScenarioPause) return;
    if (!this._scenarioHost.briefingPaused) {
      this._scenarioHost.setBriefingPaused(true, reason);
      this._holdingScenarioPause = true;
    }
  }

  private _releaseScenarioPause(reason: string): void {
    if (!this._scenarioHost || !this._holdingScenarioPause) return;
    this._holdingScenarioPause = false;
    this._scenarioHost.setBriefingPaused(false, reason);
  }

  private _enterBeat(beatIndex: number, via: 'playback' | 'seek'): void {
    const script = this._activeScript;
    if (!script) return;
    const beat = script.beats[beatIndex];
    if (!beat) return;

    this._emit({
      kind: 'playback.beat_changed',
      broadcastId: script.id,
      beatId: beat.id,
      beatIndex,
      audioCueIds: beat.audioCueIds,
    });
    this._onAudioCue?.(beat.audioCueIds, beat);

    for (const orderId of beat.dispatchOrderIds) {
      const spec = script.orders.find((o) => o.id === orderId);
      if (spec) {
        this._dispatchOrderOnce(script, spec, via);
      }
    }
  }

  private _dispatchOrderOnce(
    script: ResolvedBroadcastScript,
    spec: BroadcastOrderSpec,
    via: 'playback' | 'skip' | 'seek'
  ): boolean {
    const orderKey = makeBroadcastOrderKey(script.id, script.commandId, spec.id);
    if (this._mode === 'replay') {
      this._blockedDuplicateDispatchCount += 1;
      this._emit({
        kind: 'order.duplicate_blocked',
        orderKey,
        broadcastId: script.id,
        commandId: script.commandId,
        orderId: spec.id,
        reason: 'replay_mode',
      });
      return false;
    }
    if (this._dispatchedOrderKeys.has(orderKey)) {
      this._blockedDuplicateDispatchCount += 1;
      this._emit({
        kind: 'order.duplicate_blocked',
        orderKey,
        broadcastId: script.id,
        commandId: script.commandId,
        orderId: spec.id,
        reason: 'already_dispatched',
      });
      return false;
    }

    this._dispatchedOrderKeys.add(orderKey);
    this._dispatchSeq += 1;
    const orderPayload = {
      orderId: spec.id,
      ...(spec.objectiveId ? { objectiveId: spec.objectiveId } : {}),
      issuer: spec.issuer,
      summary: spec.summary,
      ...(spec.coord ? { coord: spec.coord } : {}),
    };
    const record: BroadcastOrderDispatchRecord = Object.freeze({
      orderKey,
      broadcastId: script.id,
      commandId: script.commandId,
      ...orderPayload,
      dispatchedVia: via,
      dispatchSeq: this._dispatchSeq,
    });
    this._dispatchHistory.push(record);
    this._emit({ kind: 'order.dispatched', record });
    this._onDispatchOrder?.(record);

    if (this._scenarioHost?.bus) {
      this._scenarioHost.bus.publish('order.issued', orderPayload, {
        simTick: this._scenarioHost.simTick,
        simSec: this._scenarioHost.simSec,
      });
    }
    if (spec.triggerId && this._scenarioHost?.fireTrigger) {
      this._scenarioHost.fireTrigger(spec.triggerId);
    }
    if (spec.rewardId && this._scenarioHost?.grantOneTimeReward) {
      this._scenarioHost.grantOneTimeReward(spec.rewardId, `broadcast:${script.id}`);
    }
    return true;
  }

  private _recordBriefing(
    script: ResolvedBroadcastScript,
    resolution: BroadcastResolutionKind
  ): BroadcastBriefingRecord {
    const key = makeBriefingKey(script.id, script.commandId);
    const existing = this._briefingBook.get(key);
    // Preserve an already-delivered vote if an archive replay inspects the earlier interrupted segment.
    const nextRecord =
      existing && existing.voteDelivered && !script.briefing.voteDelivered ? existing : script.briefing;
    this._briefingBook.set(key, nextRecord);

    const prev = this._receipts.get(key);
    const nextReceipt: BroadcastPlaybackReceipt = Object.freeze({
      broadcastId: script.id,
      commandId: script.commandId,
      completedCount: (prev?.completedCount ?? 0) + (resolution === 'completed' ? 1 : 0),
      skippedCount: (prev?.skippedCount ?? 0) + (resolution === 'skipped' ? 1 : 0),
      interruptedCount: (prev?.interruptedCount ?? 0) + (resolution === 'interrupted' ? 1 : 0),
      replayCount: (prev?.replayCount ?? 0) + (this._mode === 'replay' ? 1 : 0),
      lastResolution: resolution,
      voteDelivered: nextRecord.voteDelivered,
    });
    this._receipts.set(key, nextReceipt);

    this._emit({
      kind: 'briefing.recorded',
      broadcastId: script.id,
      commandId: script.commandId,
      resolution,
      briefing: nextRecord,
    });
    return nextRecord;
  }

  private _finishPlayback(resolution: BroadcastResolutionKind, via: 'playback' | 'skip'): BroadcastBriefingRecord {
    const script = this._activeScript!;
    this._status = resolution;

    for (const order of script.orders) {
      this._dispatchOrderOnce(script, order, via);
    }

    const briefing = this._recordBriefing(script, resolution);

    if (this._mode === 'live' && this._scenarioHost?.bus) {
      const broadcastEventKey = `${script.id}:${script.commandId}:${script.voteDelivered ? 'full' : 'segment'}`;
      if (!this._dispatchedBroadcastKeys.has(broadcastEventKey)) {
        this._dispatchedBroadcastKeys.add(broadcastEventKey);
        this._scenarioHost.bus.publish(
          'order.broadcast_played',
          {
            broadcastId: script.id,
            skipped: resolution === 'skipped',
            briefingSummaryRetained: true,
          },
          { simTick: this._scenarioHost.simTick, simSec: this._scenarioHost.simSec }
        );
      }
    }

    if (resolution === 'skipped') {
      this._emit({
        kind: 'playback.skipped',
        broadcastId: script.id,
        commandId: script.commandId,
        mode: this._mode,
      });
    } else if (resolution === 'interrupted') {
      this._emit({
        kind: 'playback.interrupted',
        broadcastId: script.id,
        commandId: script.commandId,
        requiredSpireStage: 3,
      });
    } else {
      this._emit({
        kind: 'playback.completed',
        broadcastId: script.id,
        commandId: script.commandId,
        mode: this._mode,
      });
    }

    this._releaseScenarioPause(`broadcast:${script.id}:${resolution}`);
    return briefing;
  }
}
