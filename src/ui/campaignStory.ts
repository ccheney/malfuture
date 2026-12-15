import type { CampaignCommandId, CampaignMissionDef } from '../game/campaign/types.js';
import { reserveButtonLabels } from './domUtils.js';
import { CampaignPictures } from './campaignPictures.js';
import type { CampaignLiveAudioPlayer } from '../engine/campaign/liveAudioBridge.js';
import { sceneTrack } from '../game/campaign/broadcasts/recordings.js';
import { formatBroadcastTimestamp } from '../game/campaign/broadcasts/index.js';
import { CampaignSpeechClock } from './campaignSpeechClock.js';

export interface StoryScene {
  readonly id: string;
  readonly title: string;
  readonly art: string;
  readonly commandId?: CampaignCommandId;
}

export const twelveDays: StoryScene = {
  id: 'twelve-days',
  title: 'The Twelve Days',
  art: 'of-06-intact-vesper-two-notes',
};

export function factionOpening(command: CampaignCommandId, title: string): StoryScene {
  return { id: command + '-prologue', title, art: command, commandId: command };
}

export interface StoryNavigation {
  readonly label: string;
  readonly back: () => void;
}

// Resolve once so mission-time preloading follows the exact playback branch.
export function missionClosingScenes(mission: CampaignMissionDef, replay: boolean, droveLimo: boolean): StoryScene[] {
  const scenes: StoryScene[] = [];
  if (mission.id === 'aurelia-07' && !replay) {
    // The original transmission broke off before the vote.
    for (const [id, art] of [
      ['b3-02-aurelia-spire-restored', 'b3-public-hearing'],
      ['b3-03-baths-testimony', 'of-02-municipal-pool'],
      ['b3-04-porcelain-switch', 'b3-public-hearing'],
      ['b3-05-ticket-601-vote', 'b3-public-hearing'],
      ['b3-06-very-big-car' + (droveLimo ? '-june' : ''), 'b2-night-service'],
    ])
      scenes.push({ id, title: 'Public Hearing', art });
  }
  scenes.push({ id: mission.id, title: mission.title, art: mission.commandId });
  if (mission.index === 8) scenes.push({ id: 'clinic', title: 'The Lamp at the Clinic', art: 'b2-night-service' });
  return scenes.map((scene) => ({ ...scene, commandId: mission.commandId }));
}

export function playCampaignStory(
  parent: HTMLElement,
  audio: CampaignLiveAudioPlayer,
  scenes: readonly StoryScene[],
  reducedMotion: boolean,
  onFinish: () => void,
  prepared?: CampaignPictures,
  navigation?: StoryNavigation
): () => void {
  if (!scenes.length) throw new Error('A campaign reading needs at least one scene');
  const doc = parent.ownerDocument;
  const previousFocus = doc.activeElement as HTMLElement | null;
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
  const pictures = prepared ?? new CampaignPictures(doc);
  background.appendChild(pictures.layer);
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
  const words = el('span', 'cb-subtitle-line', caption);
  const footer = el('footer', 'cb-controls');
  const bar = el('div', 'cb-timeline-wrap', footer);
  const fill = el('i', 'bar-i cb-progress-fill', el('div', 'bar cb-progress-bar', bar));
  const time = el('span', 'cb-time-readout nm', bar);
  const buttons = el('div', 'cb-control-buttons', footer);
  const button = (label: string, cls: string, fn: () => void) => {
    const b = el('button', 'bt ' + cls, buttons);
    b.type = 'button';
    b.textContent = label;
    b.addEventListener('click', fn);
    return b;
  };
  let index = 0;
  let track = sceneTrack(scenes[0].id, scenes[0].commandId);
  let clock = new CampaignSpeechClock();
  let position = 0;
  let lastTime = 0;
  let paused = false;
  let captions = true;
  let disposed = false;
  let frame = 0;
  function draw() {
    pictures.show(track, position, scenes[index].art, scenes[index + 1]?.id, scenes[index + 2]?.id);
    const cue = track.cues.find((c) => position >= c.startMs && position < c.endMs);
    subtitles.hidden = !captions || !cue;
    if (words.textContent !== (cue?.text ?? '') || who.textContent !== (cue?.speaker ?? '')) {
      who.textContent = cue?.speaker ?? '';
      words.textContent = cue?.text ?? '';
    }
    fill.style.transform = `scaleX(${clock.progressRatio(position, track.durationMs)})`;
    const stamp =
      formatBroadcastTimestamp(Math.min(position, track.durationMs)) +
      ' / ' +
      formatBroadcastTimestamp(track.durationMs);
    if (time.textContent !== stamp) time.textContent = stamp;
  }
  const pause = button('PAUSE', 'cb-btn-pause', () => {
    paused = !paused;
    pause.textContent = paused ? 'RESUME' : 'PAUSE';
    audio.setPaused(paused);
  });
  reserveButtonLabels(pause, 'PAUSE', 'RESUME');
  function start() {
    const scene = scenes[index];
    heading.textContent = scene.title;
    root.setAttribute('aria-label', scene.title);

    position = lastTime = 0;
    clock = new CampaignSpeechClock();
    track = sceneTrack(scene.id, scene.commandId);
    audio.stopBroadcast();
    audio.setPaused(false);
    paused = false;
    pause.textContent = 'PAUSE';
    audio.playBroadcastBeat({ id: scene.id, speechPath: track.path, audioCueIds: [] });
    draw();
  }
  function stop() {
    if (disposed) return;
    disposed = true;
    cancelAnimationFrame(frame);
    doc.removeEventListener('keydown', key, true);
    audio.stopBroadcast();
    audio.setPaused(false);
    pictures.clear();
    root.remove();
    previousFocus?.focus?.();
  }
  function next() {
    if (disposed) return;
    if (++index < scenes.length) start();
    else {
      stop();
      onFinish();
    }
  }
  function tick(now: number) {
    if (disposed) return;
    const dt = lastTime ? Math.max(0, Math.min(now - lastTime, 250)) : 0;
    lastTime = now;
    if (!paused) {
      const duration = track.durationMs + 900;
      position += clock.advance(audio, position, duration, dt);
      draw();
      if (position >= duration) next();
    }
    if (!disposed) frame = requestAnimationFrame(tick);
  }
  const skip = button('SKIP', 'pr cb-btn-skip', next);
  button('REPLAY', 'cb-btn-replay', start);
  const toggle = button('SUBTITLES', 'cb-btn-subtitles', () => {
    captions = !captions;
    toggle.setAttribute('aria-pressed', String(captions));
    draw();
  });
  toggle.setAttribute('aria-pressed', String(captions));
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
  // Populate the detached stage first. Neither the empty backdrop nor the
  // first words of the narration should get ahead of a late opening shot.
  pictures.show(track, 0, scenes[0].art, scenes[1]?.id, scenes[2]?.id);
  pictures.whenFirstReady(() => {
    if (disposed) return;
    parent.appendChild(root);
    doc.addEventListener('keydown', key, true);
    start();
    pause.focus?.();
    frame = requestAnimationFrame(tick);
  });
  return stop;
}
