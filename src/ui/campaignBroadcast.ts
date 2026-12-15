/**
 * Direct-DOM Campaign Broadcast & Opening Film Stage Overlay (#343).
 *
 * Renders intact-Vesper horizon framing, verbatim timed subtitles and plain sound
 * descriptions, a toggleable readable transcript drawer, pause/resume/skip/replay
 * controls, interactive `.cbcast-pip` beat indicators, reduced-motion static cards,
 * live beat audio + 2-note departure chimes, and identical mandatory briefing handoff
 * cards after both full playback and skip.
 *
 * Zero framework overhead, strict `.textContent` escaping, `#06121a` text on cyan
 * fills, and zero instructional HUD copy.
 */

import { FACTION_BRIEF_META } from './frontCommanders.js';
import { HORIZON_SPECS } from '../assets/campaign/horizons.js';
import { resolveAssetUrl } from '../engine/assetUrl.js';
import type { CampaignBroadcastBeatAudioInput, CampaignLiveAudioPlayer } from '../engine/campaign/liveAudioBridge.js';
import {
  CampaignBroadcastPlayer,
  buildBroadcastTranscript,
  formatBroadcastTimestamp,
  type BroadcastBriefingRecord,
  type BroadcastPlayOptions,
  type BroadcastPlaybackMode,
  type BroadcastPlaybackState,
  type BroadcastVisualOverlay,
} from '../game/campaign/broadcasts/index.js';
import type { CampaignBroadcastId, CampaignCommandId } from '../game/campaign/types.js';
import { prefersReducedMotion } from './introSettings.js';

const OVERLAY_BADGE_LABELS: Readonly<Record<BroadcastVisualOverlay, string>> = Object.freeze({
  none: '',
  aurelia_level_meter: 'LEVEL METER · 2-NOTE TELEMETRY',
  rustborn_fan_shutoff: 'CAB FAN BELT · OFF',
  dispatch_map_sideways: 'ELEVATION · +9 FLOORS',
  viaduct_stop_thumb: 'DISPATCH BOARD · CLOSED STOP',
  signal_carrier_loss: 'CARRIER LOST · SPIRE STAGE 3',
  kitchen_porcelain_switch: 'PORCELAIN SWITCH · HELIOS + TRIAD',
});

const BROADCAST_BEAT_ART: Readonly<Record<string, string>> = Object.freeze({
  'of-01-red-bathing-cap': './assets/campaign/broadcasts/of-01-red-bathing-cap.jpg',
  'of-02-municipal-pool': './assets/campaign/broadcasts/of-02-municipal-pool.jpg',
  'of-03-second-circuit': './assets/campaign/broadcasts/of-03-second-circuit.jpg',
  'of-04-anyone-for-the-baths': './assets/campaign/broadcasts/of-04-anyone-for-the-baths.jpg',
  'of-05-five-waiting-vehicles': './assets/campaign/broadcasts/of-05-five-waiting-vehicles.jpg',
  'of-06-intact-vesper-two-notes': './assets/campaign/broadcasts/of-06-intact-vesper-two-notes.jpg',
  'b1-04-dawn-ticket-disk': './assets/campaign/broadcasts/of-06-intact-vesper-two-notes.jpg',
  'b2-03-circuit-active-command': './assets/campaign/broadcasts/of-05-five-waiting-vehicles.jpg',
});

const OPENING_FILM_SCORE_CUE_ID = 'comm:score:vesper-opening-nine' as const;

function isScoreAudioCueId(cueId: string): boolean {
  return (
    cueId === 'audition:vesper-street-score' ||
    cueId.startsWith('comm:score:') ||
    cueId.startsWith('score:') ||
    cueId.startsWith('music:')
  );
}

function resolveBroadcastBeatArtUrl(broadcastId: CampaignBroadcastId, beatId: string): string {
  const exact = BROADCAST_BEAT_ART[beatId];
  if (exact) return resolveAssetUrl(exact);
  if (broadcastId === 'broadcast-1-missing-note') {
    return resolveAssetUrl('./assets/campaign/broadcasts/b1-missing-note.jpg');
  }
  if (broadcastId === 'broadcast-2-after-four') {
    return resolveAssetUrl('./assets/campaign/broadcasts/b2-night-service.jpg');
  }
  if (broadcastId === 'broadcast-3-public-hearing') {
    return resolveAssetUrl('./assets/campaign/broadcasts/b3-public-hearing.jpg');
  }
  return resolveAssetUrl('./assets/campaign/broadcasts/of-06-intact-vesper-two-notes.jpg');
}

export interface BroadcastStageOpenOptions extends Omit<BroadcastPlayOptions, 'mode'> {
  readonly mode?: BroadcastPlaybackMode | 'archive_replay';
}

export interface CampaignBroadcastAudioPlayerLike {
  setPaused(paused: boolean): void;
  playBroadcastBeat(beat: CampaignBroadcastBeatAudioInput): void;
  stopBroadcast(): void;
  playCommandChime?(commandId: CampaignCommandId): void;
  playCue?(cueId: string): void;
}

export interface CampaignBroadcastStageOptions {
  readonly player?: CampaignBroadcastPlayer;
  readonly audioPlayer?: CampaignLiveAudioPlayer | CampaignBroadcastAudioPlayerLike | null;
  readonly parentEl?: HTMLElement | null;
  readonly reducedMotion?: boolean;
  readonly autoTick?: boolean;
  readonly onClose?: (briefing: BroadcastBriefingRecord | null) => void;
}

export interface CampaignBroadcastStage {
  readonly root: HTMLElement;
  readonly liveRegion: HTMLElement;
  readonly player: CampaignBroadcastPlayer;
  readonly subtitleRegion: HTMLElement;
  readonly transcriptDrawer: HTMLElement;
  readonly briefingCard: HTMLElement;
  readonly btnPause: HTMLButtonElement;
  readonly btnSkip: HTMLButtonElement;
  readonly btnReplay: HTMLButtonElement;
  readonly btnTranscript: HTMLButtonElement;
  readonly btnSubtitles: HTMLButtonElement;
  readonly btnReducedMotion: HTMLButtonElement;
  readonly btnContinue: HTMLButtonElement;
  open(broadcastId: CampaignBroadcastId, options?: BroadcastStageOpenOptions): void;
  replay(broadcastId?: CampaignBroadcastId, options?: Omit<BroadcastStageOpenOptions, 'mode'>): void;
  pause(): void;
  resume(): void;
  skip(): void;
  close(): void;
  toggleTranscript(force?: boolean): boolean;
  toggleSubtitles(force?: boolean): boolean;
  toggleReducedMotion(force?: boolean): boolean;
  advance(dtMs: number): BroadcastPlaybackState;
  sync(): void;
  dispose(): void;
}

function createEl<K extends keyof HTMLElementTagNameMap>(
  doc: Document,
  tag: K,
  className: string,
  text?: string
): HTMLElementTagNameMap[K] {
  const node = doc.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function createActionButton(doc: Document, className: string, label: string, ariaLabel?: string): HTMLButtonElement {
  const btn = createEl(doc, 'button', className, label);
  btn.type = 'button';
  if (ariaLabel) btn.setAttribute('aria-label', ariaLabel);
  return btn;
}

function normalizePlayOptions(playOpts?: BroadcastStageOpenOptions): BroadcastPlayOptions | undefined {
  if (!playOpts) return undefined;
  const normalizedMode: BroadcastPlaybackMode | undefined =
    playOpts.mode === 'archive_replay' ? 'replay' : playOpts.mode;
  return {
    ...(playOpts.commandId !== undefined ? { commandId: playOpts.commandId } : {}),
    ...(normalizedMode !== undefined ? { mode: normalizedMode } : {}),
    ...(playOpts.pauseScenarioClock !== undefined ? { pauseScenarioClock: playOpts.pauseScenarioClock } : {}),
    ...(playOpts.reason !== undefined ? { reason: playOpts.reason } : {}),
    ...(playOpts.aureliaSpireStage !== undefined ? { aureliaSpireStage: playOpts.aureliaSpireStage } : {}),
    ...(playOpts.aureliaVisit2LimoDriven !== undefined
      ? { aureliaVisit2LimoDriven: playOpts.aureliaVisit2LimoDriven }
      : {}),
  };
}

export function createCampaignBroadcastStage(options: CampaignBroadcastStageOptions = {}): CampaignBroadcastStage {
  const doc = options.parentEl?.ownerDocument || (typeof document !== 'undefined' ? document : null);
  if (!doc) {
    throw new Error('createCampaignBroadcastStage requires a DOM document');
  }
  const mountTarget = options.parentEl || doc.getElementById('app') || doc.body;
  const initialReduced = options.reducedMotion !== undefined ? Boolean(options.reducedMotion) : prefersReducedMotion();

  const player = options.player ?? new CampaignBroadcastPlayer({ reducedMotion: initialReduced });
  if (options.reducedMotion !== undefined) {
    player.setReducedMotion(initialReduced);
  }

  const existing = doc.getElementById('campaign-broadcast-stage');
  if (existing) existing.remove();
  const existingLive = doc.getElementById('campaign-broadcast-live');
  if (existingLive) existingLive.remove();

  const intact = HORIZON_SPECS.intact;

  const liveRegion = createEl(doc, 'div', 'cb-live-region');
  liveRegion.id = 'campaign-broadcast-live';
  liveRegion.setAttribute('role', 'status');
  liveRegion.setAttribute('aria-live', 'polite');
  liveRegion.setAttribute('aria-atomic', 'true');

  const root = createEl(doc, 'section', 'campaign-broadcast-stage');
  root.id = 'campaign-broadcast-stage';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', 'Public Broadcast');
  root.setAttribute('data-horizon', intact.id);
  root.hidden = true;

  // Bind intact Vesper horizon palette directly from HORIZON_SPECS.intact (zero shattered sky).
  root.style.setProperty('--cb-sky-zenith', intact.skyPalette.zenithHex);
  root.style.setProperty('--cb-sky-horizon', intact.skyPalette.horizonHex);
  root.style.setProperty('--cb-sky-haze', intact.skyPalette.hazeHex);
  root.style.setProperty('--cb-ocean', intact.planetAndOcean.oceanHex ?? '#4b635b');
  root.style.setProperty('--cb-polar-cap', intact.planetAndOcean.polarCapHex ?? '#ebf1ef');
  root.style.setProperty('--cb-accent', FACTION_BRIEF_META.ironbloom.color);

  // Visual intact-horizon backdrop + full-bleed cinematic artwork plate
  const backdrop = createEl(doc, 'div', 'cb-horizon-backdrop');
  backdrop.setAttribute('aria-hidden', 'true');
  const skyBand = createEl(doc, 'div', 'cb-horizon-sky');
  const polarBand = createEl(doc, 'div', 'cb-horizon-polar');
  const skylineBand = createEl(doc, 'div', 'cb-horizon-skyline');
  const oceanBand = createEl(doc, 'div', 'cb-horizon-ocean');
  const artPlate = doc.createElement('img');
  artPlate.className = 'cb-art-plate';
  artPlate.alt = '';
  artPlate.decoding = 'async';
  const artVignette = createEl(doc, 'div', 'cb-art-vignette');
  backdrop.appendChild(skyBand);
  backdrop.appendChild(polarBand);
  backdrop.appendChild(skylineBand);
  backdrop.appendChild(oceanBand);
  backdrop.appendChild(artPlate);
  backdrop.appendChild(artVignette);

  // Header bar
  const header = createEl(doc, 'header', 'cb-header');
  const headerMeta = createEl(doc, 'div', 'cb-header-meta');
  const titleEl = createEl(doc, 'h2', 'cb-title');
  const subtitleEl = createEl(doc, 'p', 'cb-subtitle');
  headerMeta.appendChild(titleEl);
  headerMeta.appendChild(subtitleEl);

  const headerBadges = createEl(doc, 'div', 'cb-header-badges');
  const horizonChip = createEl(doc, 'span', 'ch ch-info cb-horizon-chip', 'INTACT VESPER');
  const overlayChip = createEl(doc, 'span', 'ch ch-warn cb-overlay-chip');
  overlayChip.hidden = true;
  headerBadges.appendChild(horizonChip);
  headerBadges.appendChild(overlayChip);
  header.appendChild(headerMeta);
  header.appendChild(headerBadges);

  // Main viewport stage body
  const stageBody = createEl(doc, 'div', 'cb-stage-body');
  const beatCard = createEl(doc, 'div', 'cb-beat-card pl');
  const beatHeader = createEl(doc, 'div', 'cb-beat-header');
  const beatLocationEl = createEl(doc, 'span', 'cb-beat-location lb');
  const beatCounterEl = createEl(doc, 'span', 'cb-beat-counter nm');
  beatHeader.appendChild(beatLocationEl);
  beatHeader.appendChild(beatCounterEl);
  const beatTitleEl = createEl(doc, 'h3', 'cb-beat-title');
  const beatNarrationEl = createEl(doc, 'p', 'cb-beat-narration');
  beatCard.appendChild(beatHeader);
  beatCard.appendChild(beatTitleEl);
  beatCard.appendChild(beatNarrationEl);

  // Briefing handoff card (shown after completion, skip, or signal breakup)
  const briefingCard = createEl(doc, 'div', 'cb-briefing-card pl');
  briefingCard.setAttribute('role', 'region');
  briefingCard.setAttribute('aria-label', 'Briefing Record');
  briefingCard.hidden = true;
  const briefingTitleEl = createEl(doc, 'h3', 'cb-briefing-title');
  const briefingStatusChip = createEl(doc, 'span', 'ch cb-briefing-status');
  const briefingHead = createEl(doc, 'div', 'cb-briefing-head');
  briefingHead.appendChild(briefingTitleEl);
  briefingHead.appendChild(briefingStatusChip);
  const briefingOrderEl = createEl(doc, 'p', 'cb-briefing-order');
  const briefingStakesEl = createEl(doc, 'p', 'cb-briefing-stakes');
  const briefingAddressesList = createEl(doc, 'ul', 'cb-briefing-addresses');
  const briefingCluesList = createEl(doc, 'ul', 'cb-briefing-clues');
  const briefingBoardNoteEl = createEl(doc, 'p', 'cb-briefing-board-note');
  briefingBoardNoteEl.hidden = true;
  const briefingActions = createEl(doc, 'div', 'cb-briefing-actions');
  const btnContinue = createActionButton(doc, 'bt pr cb-btn-continue', 'CONTINUE');
  briefingActions.appendChild(btnContinue);

  briefingCard.appendChild(briefingHead);
  briefingCard.appendChild(briefingOrderEl);
  briefingCard.appendChild(briefingStakesEl);
  const locations = createEl(doc, 'details', 'cb-locations');
  locations.appendChild(createEl(doc, 'summary', 'lb cb-section-lb', 'LOCATIONS'));
  locations.appendChild(briefingAddressesList);
  briefingCard.appendChild(locations);
  briefingCard.appendChild(createEl(doc, 'div', 'lb cb-section-lb', 'ON RECORD'));
  briefingCard.appendChild(briefingCluesList);
  briefingCard.appendChild(briefingBoardNoteEl);
  briefingCard.appendChild(briefingActions);

  stageBody.appendChild(beatCard);
  stageBody.appendChild(briefingCard);

  // Verbatim timed subtitle & plain audio description bar
  const subtitleRegion = createEl(doc, 'div', 'cb-subtitles');
  subtitleRegion.setAttribute('role', 'region');
  subtitleRegion.setAttribute('aria-label', 'Subtitles');
  const turnsContainer = createEl(doc, 'div', 'cb-subtitle-turns');
  const audioDescEl = createEl(doc, 'p', 'cb-audio-desc');
  subtitleRegion.appendChild(turnsContainer);
  subtitleRegion.appendChild(audioDescEl);

  // Transcript drawer
  const transcriptDrawer = createEl(doc, 'aside', 'cb-transcript-drawer pl');
  transcriptDrawer.setAttribute('role', 'region');
  transcriptDrawer.setAttribute('aria-label', 'Transcript');
  transcriptDrawer.hidden = true;
  const transcriptHead = createEl(doc, 'div', 'cb-transcript-head');
  const transcriptHeading = createEl(doc, 'h3', 'cb-transcript-title', 'TRANSCRIPT');
  const btnTranscriptClose = createActionButton(doc, 'bt cb-transcript-close', 'CLOSE');
  transcriptHead.appendChild(transcriptHeading);
  transcriptHead.appendChild(btnTranscriptClose);
  const transcriptList = createEl(doc, 'div', 'cb-transcript-list');
  transcriptDrawer.appendChild(transcriptHead);
  transcriptDrawer.appendChild(transcriptList);

  // Timeline progress & control footer
  const footer = createEl(doc, 'footer', 'cb-controls');
  const timelineWrap = createEl(doc, 'div', 'cb-timeline-wrap');
  const progressBar = createEl(doc, 'div', 'bar cb-progress-bar');
  const progressFill = createEl(doc, 'i', 'bar-i cb-progress-fill');
  progressBar.appendChild(progressFill);
  const beatStepsRow = createEl(doc, 'div', 'cb-beat-steps');
  const timeReadout = createEl(doc, 'span', 'cb-time-readout nm');
  timelineWrap.appendChild(progressBar);
  timelineWrap.appendChild(beatStepsRow);
  timelineWrap.appendChild(timeReadout);

  const controlsRow = createEl(doc, 'div', 'cb-control-buttons');
  const btnPause = createActionButton(doc, 'bt cb-btn-pause', 'PAUSE');
  const btnSkip = createActionButton(doc, 'bt pr cb-btn-skip', 'SKIP');
  const btnReplay = createActionButton(doc, 'bt cb-btn-replay', 'REPLAY');
  const btnTranscript = createActionButton(doc, 'bt cb-btn-transcript', 'TRANSCRIPT');
  const btnSubtitles = createActionButton(doc, 'bt cb-btn-subtitles', 'SUBTITLES');
  const btnReducedMotion = createActionButton(doc, 'bt cb-btn-reduced-motion', 'REDUCED MOTION');
  btnTranscript.setAttribute('aria-expanded', 'false');

  controlsRow.appendChild(btnPause);
  controlsRow.appendChild(btnSkip);
  controlsRow.appendChild(btnReplay);
  controlsRow.appendChild(btnTranscript);
  controlsRow.appendChild(btnSubtitles);
  controlsRow.appendChild(btnReducedMotion);

  footer.appendChild(timelineWrap);
  footer.appendChild(controlsRow);

  root.appendChild(backdrop);
  root.appendChild(header);
  root.appendChild(stageBody);
  root.appendChild(subtitleRegion);
  root.appendChild(transcriptDrawer);
  root.appendChild(footer);

  if (mountTarget) {
    mountTarget.appendChild(root);
    mountTarget.appendChild(liveRegion);
  }

  let transcriptOpen = false;
  let lastBroadcastId: CampaignBroadcastId | null = null;
  let lastPlayOptions: BroadcastPlayOptions | undefined;
  let renderedTranscriptKey = '';
  let renderedBeatStepKey = '';
  let lastRenderedArtUrl = '';
  let lastPlayedAudioBeatKey = '';
  let openingFilmScoreEnsured = false;
  let rafId: number | null = null;
  let lastRafMs = 0;
  const audioPlayer = options.audioPlayer ?? null;

  const autoTickEnabled =
    options.autoTick !== undefined ? Boolean(options.autoTick) : typeof requestAnimationFrame === 'function';

  const stopRaf = () => {
    if (rafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(rafId);
    }
    rafId = null;
    lastRafMs = 0;
  };

  const renderTranscript = (state: BroadcastPlaybackState) => {
    const script = state.script;
    if (!script) {
      transcriptList.replaceChildren();
      renderedTranscriptKey = '';
      return;
    }
    const key = `${script.id}:${script.commandId}:${script.voteDelivered ? 'v' : 'i'}:${script.beats.length}`;
    if (key === renderedTranscriptKey) return;
    renderedTranscriptKey = key;

    const transcript = buildBroadcastTranscript(script);
    const items: HTMLElement[] = [];
    for (const entry of transcript.entries) {
      const row = createEl(doc, 'article', 'cb-transcript-entry');
      row.setAttribute('data-beat-id', entry.beatId);
      const stamp = createEl(
        doc,
        'div',
        'cb-transcript-stamp nm',
        `${formatBroadcastTimestamp(entry.startMs)} · ${entry.title}`
      );
      const nar = createEl(doc, 'p', 'cb-transcript-narration', entry.narration);
      row.appendChild(stamp);
      row.appendChild(nar);
      for (const turn of entry.turns) {
        const line = createEl(doc, 'p', 'cb-transcript-turn', `${turn.speakerName}: "${turn.line}"`);
        row.appendChild(line);
      }
      row.appendChild(createEl(doc, 'p', 'cb-transcript-sound', `[${entry.audioDescription}]`));
      items.push(row);
    }
    transcriptList.replaceChildren(...items);
  };

  const renderBriefing = (briefing: BroadcastBriefingRecord, status: BroadcastPlaybackState['status']) => {
    briefingTitleEl.textContent = briefing.title;
    briefingStatusChip.textContent =
      status === 'interrupted'
        ? 'SIGNAL INTERRUPTED · SPIRE STAGE 3'
        : status === 'skipped'
          ? 'BRIEFING RECORD'
          : 'TRANSMISSION COMPLETE';
    briefingOrderEl.textContent = `Order: ${briefing.order}`;
    briefingStakesEl.textContent = briefing.stakes;

    briefingAddressesList.replaceChildren(
      ...briefing.knownAddresses.map((addr) =>
        createEl(
          doc,
          'li',
          'cb-briefing-item',
          `${addr.label} — ${addr.district}${addr.coord ? ` (${addr.coord})` : ''}`
        )
      )
    );
    briefingCluesList.replaceChildren(
      ...briefing.mandatoryClues.map((c) => createEl(doc, 'li', 'cb-briefing-item', c.text))
    );
    if (briefing.dispatchBoardNote) {
      briefingBoardNoteEl.textContent = briefing.dispatchBoardNote;
      briefingBoardNoteEl.hidden = false;
    } else {
      briefingBoardNoteEl.textContent = '';
      briefingBoardNoteEl.hidden = true;
    }
  };

  const sync = () => {
    const state = player.getState();
    const script = state.script;

    root.classList.toggle('is-reduced-motion', state.reducedMotion);
    root.setAttribute('data-reduced-motion', state.reducedMotion ? 'true' : 'false');
    root.setAttribute('data-status', state.status);
    root.setAttribute('data-mode', state.mode);

    btnSubtitles.setAttribute('aria-pressed', state.subtitlesEnabled ? 'true' : 'false');
    btnReducedMotion.setAttribute('aria-pressed', state.reducedMotion ? 'true' : 'false');
    btnTranscript.setAttribute('aria-expanded', transcriptOpen ? 'true' : 'false');
    transcriptDrawer.hidden = !transcriptOpen;

    if (!script || state.status === 'idle') {
      root.hidden = true;
      stopRaf();
      return;
    }

    root.hidden = false;
    root.setAttribute('data-horizon', script.horizonState);
    root.setAttribute('data-command', script.commandId);
    root.setAttribute('data-broadcast', script.id);
    root.style.setProperty('--cb-accent', FACTION_BRIEF_META[script.commandId].color);

    titleEl.textContent = script.title;
    subtitleEl.textContent = script.subtitle;

    const cue = state.activeSubtitle;
    const finished = state.status === 'completed' || state.status === 'skipped' || state.status === 'interrupted';

    if (cue) {
      root.setAttribute('data-motion', cue.effectiveMotion);
      root.setAttribute('data-overlay', cue.visualOverlay);
      beatLocationEl.textContent = cue.location;
      beatCounterEl.textContent = `${cue.beatIndex + 1} / ${cue.totalBeats}`;
      beatTitleEl.textContent = cue.title;
      beatNarrationEl.textContent = cue.narration;

      const artUrl = resolveBroadcastBeatArtUrl(script.id, cue.beatId);
      if (artUrl !== lastRenderedArtUrl) {
        lastRenderedArtUrl = artUrl;
        artPlate.src = artUrl;
      }

      const activeBeat = script.beats[cue.beatIndex];
      const audioBeatKey = `${script.id}:${cue.beatIndex}:${cue.beatId}`;
      if (audioPlayer && activeBeat && !finished && audioBeatKey !== lastPlayedAudioBeatKey) {
        lastPlayedAudioBeatKey = audioBeatKey;
        if (state.status === 'playing') {
          audioPlayer.setPaused(false);
        }
        // Guarantee opening-film starts ./assets/music/campaign/vesper-opening-nine.mp3 even if beat cues omit score.
        if (script.id === 'opening-film') {
          if (activeBeat.audioCueIds.some(isScoreAudioCueId)) {
            openingFilmScoreEnsured = true;
          } else if (!openingFilmScoreEnsured) {
            openingFilmScoreEnsured = true;
            audioPlayer.playCue?.(OPENING_FILM_SCORE_CUE_ID);
          }
        }
        audioPlayer.playBroadcastBeat({
          id: activeBeat.id,
          audioCueIds: activeBeat.audioCueIds,
          chimeNoteCount: activeBeat.chimeNoteCount,
          commandId: script.commandId,
          aureliaVisit2LimoDriven: Boolean(lastPlayOptions?.aureliaVisit2LimoDriven),
        });
        if (activeBeat.chimeNoteCount === 2) {
          if (typeof audioPlayer.playCommandChime === 'function') {
            audioPlayer.playCommandChime(script.commandId);
          } else {
            audioPlayer.playCue?.(script.perspective.chimeCueId);
          }
        }
      }

      const badgeText = OVERLAY_BADGE_LABELS[cue.visualOverlay];
      overlayChip.textContent = badgeText;
      overlayChip.hidden = !badgeText;

      const showSubtitles = state.subtitlesEnabled && !finished;
      // Silent beats use the narration as their subtitle. Never print it in both panels.
      beatNarrationEl.hidden = showSubtitles && cue.turns.length === 0;
      subtitleRegion.hidden = !showSubtitles;
      if (showSubtitles) {
        const turnNodes = cue.turns.map((turn) => {
          const line = createEl(doc, 'p', 'cb-subtitle-turn');
          const speaker = createEl(doc, 'strong', 'cb-subtitle-speaker', `${turn.speakerName}: `);
          const speech = createEl(doc, 'span', 'cb-subtitle-line', turn.line);
          line.appendChild(speaker);
          line.appendChild(speech);
          return line;
        });
        if (turnNodes.length === 0) {
          turnNodes.push(createEl(doc, 'p', 'cb-subtitle-turn cb-subtitle-narration-only', cue.narration));
        }
        turnsContainer.replaceChildren(...turnNodes);
        audioDescEl.textContent = state.audioDescriptionsEnabled ? `[${cue.audioDescription}]` : '';
        audioDescEl.hidden = !state.audioDescriptionsEnabled;
      }

      const spokenSummary =
        cue.turns.length > 0 ? cue.turns.map((t) => `${t.speakerName}: ${t.line}`).join(' ') : cue.narration;
      liveRegion.textContent = `${cue.title}. ${spokenSummary}`;
    }

    beatCard.hidden = finished;
    briefingCard.hidden = !finished;
    if (finished) {
      audioPlayer?.stopBroadcast();
      lastPlayedAudioBeatKey = '';
      openingFilmScoreEnsured = false;
      const stored = player.getBriefingRecord(script.id, script.commandId) ?? script.briefing;
      renderBriefing(stored, state.status);
    }

    // Interactive beat pip buttons (.cb-beat-step.cbcast-pip) with click + keyboard seeking
    const stepKey = `${script.id}:${script.commandId}:${script.beats.length}:${script.voteDelivered ? 1 : 0}`;
    if (stepKey !== renderedBeatStepKey) {
      renderedBeatStepKey = stepKey;
      const totalBeats = script.beats.length;
      beatStepsRow.replaceChildren(
        ...script.beats.map((b, idx) => {
          const pip = createActionButton(doc, 'cb-beat-step cbcast-pip', String(idx + 1), b.title);
          pip.setAttribute('data-beat-index', String(idx));
          pip.setAttribute('data-beat-id', b.id);
          pip.addEventListener('click', () => {
            seekAndSync(idx, false);
          });
          pip.addEventListener('keydown', (rawEv: Event) => {
            const ev = rawEv as KeyboardEvent;
            if (totalBeats <= 1) return;
            if (ev.key === 'ArrowRight' || ev.key === 'ArrowDown') {
              ev.preventDefault();
              seekAndSync((idx + 1) % totalBeats, true);
            } else if (ev.key === 'ArrowLeft' || ev.key === 'ArrowUp') {
              ev.preventDefault();
              seekAndSync((idx - 1 + totalBeats) % totalBeats, true);
            } else if (ev.key === 'Home') {
              ev.preventDefault();
              seekAndSync(0, true);
            } else if (ev.key === 'End') {
              ev.preventDefault();
              seekAndSync(totalBeats - 1, true);
            }
          });
          return pip;
        })
      );
    }
    for (let i = 0; i < beatStepsRow.children.length; i++) {
      const child = beatStepsRow.children[i] as HTMLButtonElement;
      const isActive = i === state.currentBeatIndex;
      child.classList.toggle('is-active', isActive);
      child.classList.toggle('is-passed', i < state.currentBeatIndex);
      if (isActive) {
        child.setAttribute('aria-current', 'step');
      } else {
        child.removeAttribute('aria-current');
      }
    }

    progressFill.style.width = `${Math.round(state.progressRatio * 100)}%`;
    timeReadout.textContent = `${formatBroadcastTimestamp(state.elapsedMs)} / ${formatBroadcastTimestamp(state.totalDurationMs)}`;

    btnPause.textContent = state.status === 'paused' ? 'RESUME' : 'PAUSE';
    btnPause.disabled = finished;
    btnSkip.disabled = finished;
    btnReplay.disabled = false;

    renderTranscript(state);

    if (state.status !== 'playing') {
      stopRaf();
    }
  };

  function seekAndSync(targetIdx: number, focusPip = false): void {
    if (!player.seekBeat(targetIdx)) return;
    sync();
    if (focusPip) {
      const targetBtn = beatStepsRow.children[targetIdx] as HTMLElement | undefined;
      targetBtn?.focus?.();
    }
  }

  const startRaf = () => {
    if (!autoTickEnabled || rafId !== null || typeof requestAnimationFrame !== 'function') return;
    const tick = (nowMs: number) => {
      rafId = null;
      const state = player.getState();
      if (state.status !== 'playing') return;
      const dt = lastRafMs > 0 ? Math.min(250, Math.max(0, nowMs - lastRafMs)) : 16;
      lastRafMs = nowMs;
      player.advance(dt);
      sync();
      if (player.getState().status === 'playing') {
        rafId = requestAnimationFrame(tick);
      }
    };
    rafId = requestAnimationFrame(tick);
  };

  const open = (broadcastId: CampaignBroadcastId, playOpts?: BroadcastStageOpenOptions) => {
    const forwarded = normalizePlayOptions(playOpts);
    lastBroadcastId = broadcastId;
    lastPlayOptions = forwarded;
    lastPlayedAudioBeatKey = '';
    openingFilmScoreEnsured = false;
    player.play(broadcastId, forwarded);
    sync();
    startRaf();
  };

  const replay = (broadcastId?: CampaignBroadcastId, playOpts?: Omit<BroadcastStageOpenOptions, 'mode'>) => {
    const id = broadcastId ?? lastBroadcastId;
    if (!id) return;
    const merged = normalizePlayOptions({ ...lastPlayOptions, ...playOpts, mode: 'replay' });
    const replayOpts: Omit<BroadcastPlayOptions, 'mode'> = {
      ...(merged?.commandId !== undefined ? { commandId: merged.commandId } : {}),
      ...(merged?.pauseScenarioClock !== undefined ? { pauseScenarioClock: merged.pauseScenarioClock } : {}),
      ...(merged?.reason !== undefined ? { reason: merged.reason } : {}),
      ...(merged?.aureliaSpireStage !== undefined ? { aureliaSpireStage: merged.aureliaSpireStage } : {}),
      ...(merged?.aureliaVisit2LimoDriven !== undefined
        ? { aureliaVisit2LimoDriven: merged.aureliaVisit2LimoDriven }
        : {}),
    };
    lastBroadcastId = id;
    lastPlayOptions = { ...replayOpts, mode: 'replay' };
    lastPlayedAudioBeatKey = '';
    openingFilmScoreEnsured = false;
    audioPlayer?.stopBroadcast();
    player.replay(id, replayOpts);
    sync();
    startRaf();
  };

  const pause = () => {
    player.pause();
    audioPlayer?.setPaused(true);
    sync();
  };

  const resume = () => {
    player.resume();
    audioPlayer?.setPaused(false);
    sync();
    startRaf();
  };

  const skip = () => {
    audioPlayer?.stopBroadcast();
    lastPlayedAudioBeatKey = '';
    openingFilmScoreEnsured = false;
    player.skip();
    sync();
  };

  const close = () => {
    const prevScript = player.getState().script;
    const briefing = prevScript
      ? (player.getBriefingRecord(prevScript.id, prevScript.commandId) ?? prevScript.briefing)
      : null;
    audioPlayer?.stopBroadcast();
    lastPlayedAudioBeatKey = '';
    openingFilmScoreEnsured = false;
    player.close();
    transcriptOpen = false;
    sync();
    options.onClose?.(briefing);
  };

  const toggleTranscript = (force?: boolean): boolean => {
    transcriptOpen = force !== undefined ? Boolean(force) : !transcriptOpen;
    sync();
    return transcriptOpen;
  };

  const toggleSubtitles = (force?: boolean): boolean => {
    const next = force !== undefined ? Boolean(force) : !player.getState().subtitlesEnabled;
    player.setSubtitlesEnabled(next);
    sync();
    return next;
  };

  const toggleReducedMotion = (force?: boolean): boolean => {
    const next = force !== undefined ? Boolean(force) : !player.getState().reducedMotion;
    player.setReducedMotion(next);
    sync();
    return next;
  };

  btnPause.addEventListener('click', () => {
    if (player.getState().status === 'paused') resume();
    else pause();
  });
  btnSkip.addEventListener('click', skip);
  btnReplay.addEventListener('click', () => replay());
  btnTranscript.addEventListener('click', () => toggleTranscript());
  btnTranscriptClose.addEventListener('click', () => toggleTranscript(false));
  btnSubtitles.addEventListener('click', () => toggleSubtitles());
  btnReducedMotion.addEventListener('click', () => toggleReducedMotion());
  btnContinue.addEventListener('click', close);

  const onKeyDown = (raw: Event) => {
    const state = player.getState();
    if (root.hidden || state.status === 'idle') return;
    const e = raw as KeyboardEvent;
    if (e.key === 'Escape') {
      e.preventDefault();
      if (transcriptOpen) toggleTranscript(false);
      else if (state.status === 'playing' || state.status === 'paused') skip();
      else close();
    } else if (e.key === ' ' && (e.target as HTMLElement | null)?.tagName !== 'BUTTON') {
      if (state.status === 'playing') {
        e.preventDefault();
        pause();
      } else if (state.status === 'paused') {
        e.preventDefault();
        resume();
      }
    }
  };

  const keyTarget = typeof window !== 'undefined' ? window : doc;
  keyTarget.addEventListener?.('keydown', onKeyDown);

  return {
    root,
    liveRegion,
    player,
    subtitleRegion,
    transcriptDrawer,
    briefingCard,
    btnPause,
    btnSkip,
    btnReplay,
    btnTranscript,
    btnSubtitles,
    btnReducedMotion,
    btnContinue,
    open,
    replay,
    pause,
    resume,
    skip,
    close,
    toggleTranscript,
    toggleSubtitles,
    toggleReducedMotion,
    advance: (dtMs: number) => {
      const next = player.advance(dtMs);
      sync();
      return next;
    },
    sync,
    dispose: () => {
      stopRaf();
      audioPlayer?.stopBroadcast();
      keyTarget.removeEventListener?.('keydown', onKeyDown);
      player.close();
      root.remove();
      liveRegion.remove();
    },
  };
}
