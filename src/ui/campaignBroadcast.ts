/** The Number Nine and the three public broadcasts. Recorded speech owns
 * the playhead in live and archive playback. The deterministic player also
 * supports silent play and scene seeks without an audio device.
 */
import { FACTION_BRIEF_META } from './frontCommanders.js';
import { HORIZON_SPECS } from '../assets/campaign/horizons.js';
import { resolveAssetUrl } from '../engine/assetUrl.js';
import {
  createCampaignLiveAudioPlayer,
  type CampaignBroadcastBeatAudioInput,
  type CampaignLiveAudioPlayer,
} from '../engine/campaign/liveAudioBridge.js';
import {
  CampaignBroadcastPlayer,
  formatBroadcastTimestamp,
  type BroadcastBriefingRecord,
  type BroadcastPlayOptions,
  type BroadcastPlaybackMode,
  type BroadcastPlaybackState,
} from '../game/campaign/broadcasts/index.js';
import type { CampaignBroadcastId, CampaignCommandId } from '../game/campaign/types.js';
import { prefersReducedMotion } from './introSettings.js';
import { loadStoredSettings } from './settingsStore.js';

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
  getBroadcastTimeMs?(): number | null;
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
  readonly briefingCard: HTMLElement;
  readonly btnPause: HTMLButtonElement;
  readonly btnSkip: HTMLButtonElement;
  readonly btnReplay: HTMLButtonElement;
  readonly btnSubtitles: HTMLButtonElement;
  readonly btnContinue: HTMLButtonElement;
  open(broadcastId: CampaignBroadcastId, options?: BroadcastStageOpenOptions): void;
  replay(broadcastId?: CampaignBroadcastId, options?: Omit<BroadcastStageOpenOptions, 'mode'>): void;
  pause(): void;
  resume(): void;
  skip(): void;
  close(): void;
  toggleSubtitles(force?: boolean): boolean;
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

  const header = createEl(doc, 'header', 'cb-header');
  const titleEl = createEl(doc, 'h2', 'cb-title');
  header.appendChild(titleEl);
  const stageBody = createEl(doc, 'div', 'cb-stage-body');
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
  const notes = createEl(doc, 'details', 'cb-locations');
  notes.appendChild(createEl(doc, 'summary', 'lb cb-section-lb', 'FIELD NOTES'));
  notes.appendChild(briefingCluesList);
  briefingCard.appendChild(notes);
  briefingCard.appendChild(briefingBoardNoteEl);
  briefingCard.appendChild(briefingActions);

  stageBody.appendChild(briefingCard);
  // The permanent grid row holds a single spoken phrase. Only its contents change.
  const subtitleRegion = createEl(doc, 'div', 'cb-subtitles');
  subtitleRegion.setAttribute('role', 'region');
  subtitleRegion.setAttribute('aria-label', 'Subtitles');
  const caption = createEl(doc, 'p', 'cb-caption');
  const speaker = createEl(doc, 'strong', 'cb-subtitle-speaker');
  const speech = createEl(doc, 'span', 'cb-subtitle-line');
  caption.appendChild(speaker);
  caption.appendChild(speech);
  subtitleRegion.appendChild(caption);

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
  const btnSubtitles = createActionButton(doc, 'bt cb-btn-subtitles', 'SUBTITLES');

  controlsRow.appendChild(btnPause);
  controlsRow.appendChild(btnSkip);
  controlsRow.appendChild(btnReplay);
  controlsRow.appendChild(btnSubtitles);

  footer.appendChild(timelineWrap);
  footer.appendChild(controlsRow);

  root.appendChild(backdrop);
  root.appendChild(header);
  root.appendChild(stageBody);
  root.appendChild(subtitleRegion);
  root.appendChild(footer);

  if (mountTarget) {
    mountTarget.appendChild(root);
    mountTarget.appendChild(liveRegion);
  }

  let lastBroadcastId: CampaignBroadcastId | null = null;
  let lastPlayOptions: BroadcastPlayOptions | undefined;
  let renderedBeatStepKey = '';
  let lastRenderedArtUrl = '';
  let lastPlayedAudioBeatKey = '';
  let openingFilmScoreEnsured = false;
  let rafId: number | null = null;
  let lastRafMs = 0;
  // Archive replays do not own a running match or its audio bridge.
  const ownedAudio = options.audioPlayer === undefined ? createCampaignLiveAudioPlayer() : null;
  const audioPlayer = options.audioPlayer ?? ownedAudio;
  let lastCaption = '';
  let lastClockMs = 0;
  let stalledMs = 0;
  let chimePlayed = false;
  const stopScene = () => {
    if (ownedAudio) ownedAudio.stopAll();
    else audioPlayer?.stopBroadcast();
    lastPlayedAudioBeatKey = '';
    lastClockMs = 0;
    stalledMs = 0;
  };

  const autoTickEnabled =
    options.autoTick !== undefined ? Boolean(options.autoTick) : typeof requestAnimationFrame === 'function';

  const stopRaf = () => {
    if (rafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(rafId);
    }
    rafId = null;
    lastRafMs = 0;
  };

  const renderBriefing = (briefing: BroadcastBriefingRecord, status: BroadcastPlaybackState['status']) => {
    briefingTitleEl.textContent = briefing.title;
    if (briefingCard.dataset.broadcastId !== briefing.broadcastId) {
      locations.open = false;
      notes.open = false;
      briefingCard.dataset.broadcastId = briefing.broadcastId;
    }
    briefingStatusChip.hidden = status !== 'interrupted';
    briefingStatusChip.textContent = status === 'interrupted' ? 'SIGNAL LOST' : '';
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

    const cue = state.activeSubtitle;
    const finished = state.status === 'completed' || state.status === 'skipped' || state.status === 'interrupted';

    if (cue) {
      root.setAttribute('data-motion', cue.effectiveMotion);
      root.setAttribute('data-overlay', cue.visualOverlay);
      const track = script.beats[cue.beatIndex].recording;
      const artUrl = resolveBroadcastBeatArtUrl(script.id, cue.beatId);
      if (artUrl !== lastRenderedArtUrl) {
        lastRenderedArtUrl = artUrl;
        artPlate.src = artUrl;
      }

      const activeBeat = script.beats[cue.beatIndex];
      const audioBeatKey = `${script.id}:${cue.beatIndex}:${cue.beatId}`;
      if (audioPlayer && activeBeat && !finished && audioBeatKey !== lastPlayedAudioBeatKey) {
        lastPlayedAudioBeatKey = audioBeatKey;
        chimePlayed = false;
        lastClockMs = 0;
        stalledMs = 0;
        audioPlayer.setPaused(state.status === 'paused');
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
          speechPath: track.path,
          audioCueIds: activeBeat.audioCueIds.filter((id) => id !== script.perspective.chimeCueId),
          chimeNoteCount: activeBeat.chimeNoteCount,
          commandId: script.commandId,
          aureliaVisit2LimoDriven: Boolean(lastPlayOptions?.aureliaVisit2LimoDriven),
        });
      }

      const offset = state.elapsedMs - cue.startMs;
      if (
        audioPlayer &&
        state.status === 'playing' &&
        activeBeat.chimeNoteCount === 2 &&
        !chimePlayed &&
        offset >= track.chimeAtMs
      ) {
        chimePlayed = true;
        if (audioPlayer.playCommandChime) audioPlayer.playCommandChime(script.commandId);
        else audioPlayer.playCue?.(script.perspective.chimeCueId);
      }
      const line = track.cues.find((item) => offset >= item.startMs && offset < item.endMs);
      subtitleRegion.hidden = !state.subtitlesEnabled || finished || !line;
      const key = !finished && line ? cue.beatId + '-' + line.startMs : '';
      if (key !== lastCaption) {
        lastCaption = key;
        const who = line?.speaker ? line.speaker + ' ' : '';
        const words = finished ? '' : (line?.text ?? '');
        speaker.textContent = who;
        speech.textContent = words;
        liveRegion.textContent = words ? who + words : '';
      }
    }

    header.hidden = finished;
    briefingCard.hidden = !finished;
    if (finished) {
      stopScene();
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

    if (state.status !== 'playing') {
      stopRaf();
    }
  };

  function seekAndSync(targetIdx: number, focusPip = false): void {
    if (!player.seekBeat(targetIdx)) return;
    stopScene();
    sync();
    if (focusPip) {
      const targetBtn = beatStepsRow.children[targetIdx] as HTMLElement | undefined;
      targetBtn?.focus?.();
    }
  }

  function advance(dtMs: number): BroadcastPlaybackState {
    const before = player.getState();
    if (before.status !== 'playing' || !before.activeSubtitle) return before;
    const cue = before.activeSubtitle;
    let delta = dtMs;
    const clock = audioPlayer?.getBroadcastTimeMs?.();
    if (clock != null) {
      // A slow decode or a buffering pause must hold the picture. The final
      // millisecond belongs to the media until ended, even on the last slide.
      stalledMs = clock > lastClockMs ? 0 : stalledMs + Math.min(250, dtMs);
      lastClockMs = clock;
      if (stalledMs < 15000) delta = Math.max(0, Math.min(cue.endMs - 1, cue.startMs + clock) - before.elapsedMs);
      else audioPlayer?.stopBroadcast();
    }
    const next = player.advance(delta);
    sync();
    return next;
  }

  const startRaf = () => {
    if (!autoTickEnabled || rafId !== null || typeof requestAnimationFrame !== 'function') return;
    const tick = (nowMs: number) => {
      rafId = null;
      const state = player.getState();
      if (state.status !== 'playing') return;
      const dt = lastRafMs > 0 ? Math.min(250, Math.max(0, nowMs - lastRafMs)) : 16;
      lastRafMs = nowMs;
      advance(dt);
      if (player.getState().status === 'playing') {
        rafId = requestAnimationFrame(tick);
      }
    };
    rafId = requestAnimationFrame(tick);
  };

  const open = (broadcastId: CampaignBroadcastId, playOpts?: BroadcastStageOpenOptions) => {
    if (ownedAudio) {
      const settings = loadStoredSettings();
      ownedAudio.setVolumes({
        master: settings.masterVol,
        music: settings.musicVol,
        sfx: settings.sfxVol,
        voice: settings.voicesDisabled ? 0 : settings.sfxVol,
        muted: settings.sfxMuted,
        musicMuted: settings.musicMuted,
      });
    }
    stopScene();
    const forwarded = normalizePlayOptions(playOpts);
    lastBroadcastId = broadcastId;
    lastPlayOptions = forwarded;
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
    openingFilmScoreEnsured = false;
    stopScene();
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
    stopScene();
    openingFilmScoreEnsured = false;
    player.skip();
    sync();
  };

  const close = () => {
    const prevScript = player.getState().script;
    const briefing = prevScript
      ? (player.getBriefingRecord(prevScript.id, prevScript.commandId) ?? prevScript.briefing)
      : null;
    stopScene();
    openingFilmScoreEnsured = false;
    player.close();

    sync();
    options.onClose?.(briefing);
  };

  const toggleSubtitles = (force?: boolean): boolean => {
    const next = force !== undefined ? Boolean(force) : !player.getState().subtitlesEnabled;
    player.setSubtitlesEnabled(next);
    sync();
    return next;
  };

  btnPause.addEventListener('click', () => {
    if (player.getState().status === 'paused') resume();
    else pause();
  });
  btnSkip.addEventListener('click', skip);
  btnReplay.addEventListener('click', () => replay());
  btnSubtitles.addEventListener('click', () => toggleSubtitles());
  btnContinue.addEventListener('click', close);

  const onKeyDown = (raw: Event) => {
    const state = player.getState();
    if (root.hidden || state.status === 'idle') return;
    const e = raw as KeyboardEvent;
    if (e.key === 'Escape') {
      e.preventDefault();
      if (state.status === 'playing' || state.status === 'paused') skip();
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
    briefingCard,
    btnPause,
    btnSkip,
    btnReplay,
    btnSubtitles,
    btnContinue,
    open,
    replay,
    pause,
    resume,
    skip,
    close,
    toggleSubtitles,
    advance,
    sync,
    dispose: () => {
      stopRaf();
      stopScene();
      keyTarget.removeEventListener?.('keydown', onKeyDown);
      player.close();
      root.remove();
      liveRegion.remove();
    },
  };
}
