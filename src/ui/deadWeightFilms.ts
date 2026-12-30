import { localLine, localSlate } from '../i18n/deadWeight.js';
import { t } from '../i18n/format.js';
import { resolveAssetUrl } from '../engine/assetUrl.js';
import type { StoryShot } from '../engine/render/story/compose.js';
import type { BroadcastRecording } from '../game/campaign/broadcasts/recordings.js';
import {
  filmOperation,
  warFilmScript,
  type WarFilmBeat,
  type WarFilmRequest,
} from '../game/campaign/deadWeight/filmReels.js';
import { campaignFilm } from './campaignFilm.js';
import { CampaignSpeechClock } from './campaignSpeechClock.js';
import { createCampaignStoryStage } from './campaignStoryStage.js';
import { prefersReducedMotion } from './introSettings.js';

export { warFilmScript, type WarFilmBeat, type WarFilmRequest };

export interface WarFilmOptions extends WarFilmRequest {
  readonly reducedMotion?: boolean;
  readonly onFinish: () => void;
  readonly onBack?: () => void;
  readonly onCue?: (cue: WarFilmBeat) => void;
  readonly onPause?: (paused: boolean) => void;
  readonly onStop?: () => void;
}

// This timeline is independent of a running simulation, even during a
// checkpoint restore. The film host borrows the match canvas only while shown.
export function warFilmTimeline(request: WarFilmRequest) {
  const op = filmOperation(request.id);
  if (!op) return null;
  const beats = warFilmScript({ ...request, translate: request.translate ?? localLine }).map((beat) =>
    localSlate(op, beat)
  );
  if (!beats.length) return null;
  let total = 0;
  const shots: StoryShot[] = [];
  const cues = beats.map(({ shot, speaker, text, durationMs }) => {
    const startMs = total;
    shots.push({ art: shot, startMs });
    total += durationMs;
    return { speaker, text, startMs, endMs: total };
  });
  const track: BroadcastRecording = {
    id: 'dw/' + op.id + '/' + request.phase,
    // Feature films have separate voice takes. The production uses this
    // virtual path only to resolve the command's palette and costume.
    path: 'dw/' + op.commandId + '/' + op.code,
    cues,
    durationMs: total,
    knockAtMs: 0,
    chimeAtMs: 0,
  };
  return { beats, shots, track, op };
}

const ACCENT = {
  ironbloom: '#ff8b5b',
  glassbone: '#72dbff',
  chitin: '#b3ec76',
  aurelia: '#f8ce74',
  rustborn: '#ffa64e',
};

// Static artwork keeps the reel legible while the GPU library streams or
// when this copy of the game is missing optional graphics resources.
function plate(shot: string, id: string): string {
  switch (shot) {
    case 'weight':
    case 'wash':
    case 'scale':
    case 'buckle':
    case 'get-off':
      return 'ironbloom-menu';
    case 'coordinates':
    case 'berth':
    case 'through':
    case 'foot':
      return 'aurelia-menu';
    case 'crossing-wreck':
    case 'splice-wreck':
    case 'crossing':
    case 'splice':
    case 'seam':
    case 'clocks':
      return 'ironbloom-04';
    case 'factories':
    case 'grid':
      return 'aurelia-menu';
    case 'marshaller':
    case 'arms':
      return 'chitin-menu';
    default:
      return shot.startsWith('end-') ? id.split('-')[0] + '-menu' : id;
  }
}

/**
 * A single release path handles Skip, back, archive clicks, restart during a
 * pending upload, and ordinary completion. Merely cancelling never awards a win.
 */
export function playWarFilm(parent: HTMLElement, options: WarFilmOptions): () => void {
  const reel = warFilmTimeline(options);
  const doc = parent.ownerDocument;
  const win = doc.defaultView;
  if (!reel || !win?.requestAnimationFrame) {
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      cancelled = true;
      options.onStop?.();
      options.onFinish();
    });
    return () => {
      if (!cancelled) options.onStop?.();
      cancelled = true;
    };
  }
  const { track, shots, beats, op } = reel;
  const previous = doc.activeElement as HTMLElement | null;
  const layer = doc.createElement('div');
  layer.className = 'cb-art-stack cb-live-stage';
  layer.setAttribute('aria-hidden', 'true');
  const stage = createCampaignStoryStage(
    doc,
    { layer },
    options.reducedMotion ?? prefersReducedMotion(),
    options.onBack
      ? { label: t('uiFront.deadWeight.desk', undefined, 'Command desk'), back: () => finish(options.onBack) }
      : undefined
  );
  const { root, pause, skip, replay, header } = stage;
  root.classList.add('dw-film');
  root.style.setProperty('--cb-accent', ACCENT[op.commandId]);
  const descriptor = doc.createElement('div');
  descriptor.className = 'dw-film-slug';
  header.appendChild(descriptor);
  const subtitles = root.querySelector('.cb-subtitles');
  subtitles?.setAttribute('aria-live', 'polite');
  subtitles?.setAttribute('aria-atomic', 'true');
  const clock = new CampaignSpeechClock();
  const film = campaignFilm();
  let stopped = false;
  let running = false;
  let paused = false;
  let frame = 0;
  let cut = -1;
  let last = -1;
  let position = 0;
  let deadline = 0;

  function finish(next?: () => void) {
    if (stopped) return;
    stopped = true;
    win!.clearTimeout(deadline);
    win!.cancelAnimationFrame(frame);
    doc.removeEventListener('visibilitychange', visibility);
    film?.clear(layer);
    stage.unmount();
    options.onStop?.();
    previous?.focus?.({ preventScroll: true });
    next?.();
  }
  function markPause(state: boolean) {
    if (state === paused || stopped) return;
    paused = state;
    stage.setPaused(paused);
    last = -1;
    options.onPause?.(paused);
  }
  function visibility() {
    if (doc.hidden) markPause(true);
  }
  function cutTo(index: number) {
    const beat = beats[index];
    stage.setTitle(beat.title);
    descriptor.textContent = beat.place;
    root.setAttribute('data-take', beat.id);
    const image = plate(beat.shot, op.id);
    layer.style.backgroundImage = 'url("' + resolveAssetUrl('./assets/campaign/gallery/' + image + '.webp') + '")';
    stage.draw(track, position, clock);
  }
  function show() {
    if (stopped) return;
    const i = shots.findLastIndex((s) => s.startMs <= position);
    if (i !== cut) {
      cut = i;
      cutTo(i);
      if (film?.available) film.prepare(track, shots, i + 1);
      options.onCue?.(beats[i]);
      if (paused) options.onPause?.(true);
    }
    if (film?.available) film.show({ layer, track, shots, ms: position, tractors: 0 });
    stage.draw(track, position, clock);
  }
  function tick(now: number) {
    if (stopped) return;
    if (!paused) {
      if (last >= 0) position += Math.max(0, Math.min(now - last, 250));
      if (position >= track.durationMs) {
        finish(options.onFinish);
        return;
      }
      show();
    }
    last = now;
    if (!stopped) frame = win!.requestAnimationFrame(tick);
  }
  function start() {
    if (stopped || running) return;
    running = true;
    win!.clearTimeout(deadline);
    if (!paused) show();
    frame = win!.requestAnimationFrame(tick);
  }
  pause.addEventListener('click', () => markPause(!paused));
  skip.addEventListener('click', () => finish(options.onFinish));
  replay.addEventListener('click', () => {
    if (stopped) return;
    markPause(false);
    cut = last = -1;
    position = 0;
    if (running) show();
    else start();
  });
  doc.addEventListener('visibilitychange', visibility);
  cutTo(0);
  stage.mount(parent);
  visibility();
  if (film) {
    film.prepare(track, shots, 0);
    deadline = win.setTimeout(start, 2500);
    void film.warm().then(start, start);
  } else start();
  return () => finish();
}
