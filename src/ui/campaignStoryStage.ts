import { formatBroadcastTimestamp } from '../game/campaign/broadcasts/index.js';
import { t } from '../i18n/format.js';
import type { BroadcastRecording } from '../game/campaign/broadcasts/recordings.js';
import type { CampaignPictures } from './campaignPictures.js';
import type { CampaignSpeechClock } from './campaignSpeechClock.js';
import type { StoryNavigation } from './campaignStory.js';
import { reserveButtonLabels } from './domUtils.js';

// One stage for menu replays, chapter readings and the live finale. Each
// caller drives it from its own playback clock and chooses where Skip leads.
export function createCampaignStoryStage(
  doc: Document,
  pictures: Pick<CampaignPictures, 'layer'> | null,
  reducedMotion: boolean,
  navigation?: StoryNavigation
) {
  const root = doc.createElement('section');
  root.className = 'campaign-broadcast-stage cb-story';
  root.classList.toggle('is-reduced-motion', reducedMotion);
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, container: HTMLElement = root) => {
    const element = doc.createElement(tag);
    element.className = cls;
    container.appendChild(element);
    return element;
  };
  const background = el('div', 'cb-horizon-backdrop');
  if (pictures) background.appendChild(pictures.layer);
  else root.classList.add('cb-engine');
  el('div', 'cb-art-vignette', background);
  const header = el('header', 'cb-header');
  const heading = el('h2', 'cb-title', header);
  if (navigation) {
    const back = el('button', 'bt cb-back', header);
    back.type = 'button';
    back.textContent = navigation.label;
    back.addEventListener('click', navigation.back);
  }
  const subtitles = el('div', 'cb-subtitles');
  const caption = el('p', 'cb-caption', subtitles);
  const who = el('strong', 'cb-subtitle-speaker', caption);
  el('span', 'cb-subtitle-gap', caption).textContent = ' ';
  const words = el('span', 'cb-subtitle-line', caption);
  const footer = el('footer', 'cb-controls');
  const bar = el('div', 'cb-timeline-wrap', footer);
  const fill = el('i', 'bar-i cb-progress-fill', el('div', 'bar cb-progress-bar', bar));
  const time = el('span', 'cb-time-readout nm', bar);
  const buttons = el('div', 'cb-control-buttons', footer);
  const button = (label: string, cls: string) => {
    const b = el('button', 'bt ' + cls, buttons);
    b.type = 'button';
    b.textContent = label;
    return b;
  };
  const pauseText = t('uiFront.main.replayPause', undefined, 'PAUSE');
  const resumeText = t('uiFront.filmControls.resume', undefined, 'RESUME');
  const skipText = t('uiFront.filmControls.skip', undefined, 'SKIP');
  const prologueText = t('uiFront.filmControls.skipPrologue', undefined, 'SKIP PROLOGUE');
  const pause = button(pauseText, 'cb-btn-pause');
  reserveButtonLabels(pause, pauseText, resumeText);
  const skip = button(skipText, 'pr cb-btn-skip');
  const replay = button(t('uiFront.filmControls.replay', undefined, 'REPLAY'), 'cb-btn-replay');
  const toggle = button(t('uiFront.filmControls.subtitles', undefined, 'SUBTITLES'), 'cb-btn-subtitles');
  function setPaused(paused: boolean) {
    pause.textContent = paused ? resumeText : pauseText;
  }
  function setPrologue(active: boolean) {
    if (active) reserveButtonLabels(skip, prologueText, skipText);
    skip.textContent = active ? prologueText : skipText;
  }
  let captions = true;
  toggle.setAttribute('aria-pressed', 'true');
  toggle.addEventListener('click', () => {
    captions = !captions;
    toggle.setAttribute('aria-pressed', String(captions));
    subtitles.hidden = !captions || !words.textContent;
  });

  function setTitle(title: string) {
    heading.textContent = title;
    root.setAttribute('aria-label', title);
  }

  function draw(
    track: BroadcastRecording,
    position: number,
    clock: CampaignSpeechClock,
    offset = 0,
    total = track.durationMs
  ) {
    const cue = track.cues.find((c) => position >= c.startMs && position < c.endMs);
    subtitles.hidden = !captions || !cue;
    if (words.textContent !== (cue?.text ?? '') || who.textContent !== (cue?.speaker ?? '')) {
      who.textContent = cue?.speaker ?? '';
      words.textContent = cue?.text ?? '';
    }
    const elapsed = position + offset;
    fill.style.transform = `scaleX(${clock.progressRatio(elapsed, total)})`;
    const stamp = formatBroadcastTimestamp(Math.min(elapsed, total)) + ' / ' + formatBroadcastTimestamp(total);
    if (time.textContent !== stamp) time.textContent = stamp;
  }

  function key(e: KeyboardEvent) {
    if (e.key === 'Tab') {
      const list = [...root.querySelectorAll('button')];
      const current = list.findIndex((b) => b === doc.activeElement);
      list[(current + (e.shiftKey ? -1 : 1) + list.length) % list.length].focus();
    } else if (e.key === 'Escape') {
      if (!e.repeat) {
        if (navigation) navigation.back();
        else skip.click();
      }
    } else if (e.key === ' ' || e.key === 'Enter') {
      if (!e.repeat) {
        const focus = doc.activeElement;
        if (focus instanceof HTMLButtonElement && root.contains(focus)) focus.click();
        else pause.click();
      }
    } else return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }

  function mount(parent: HTMLElement) {
    if (root.parentNode === parent) return;
    parent.appendChild(root);
    doc.addEventListener('keydown', key, true);
    pause.focus?.();
  }

  function unmount() {
    doc.removeEventListener('keydown', key, true);
    root.remove();
  }

  return { root, header, pause, skip, replay, setTitle, setPaused, setPrologue, draw, mount, unmount };
}
