import { compileShotList, draftTemplate } from './shotList.js';
import { createModelLibrary } from '../../src/assets/models.js';
import { ComicRenderer } from '../../src/engine/renderer.js';
import { createGL, uploadMesh } from '../../src/engine/gl.js';
import type { ModelLibraryLike } from '../../src/engine/render/programsAndBuffers.js';
import { Production } from '../../src/engine/render/story/production.js';
import { createCampaignLiveAudioPlayer } from '../../src/engine/campaign/liveAudioBridge.js';
import { storySoundTrack } from '../../src/engine/campaign/storyBells.js';
import { getCampaignMission, getCampaignHomeVisit } from '../../src/game/campaign/catalog.js';
import { sceneTrack } from '../../src/game/campaign/broadcasts/recordings.js';
import type { CampaignCommandId } from '../../src/game/campaign/types.js';
import recordings from '../../src/game/campaign/broadcasts/sceneCuts.json';
import { timedPictures } from '../../src/ui/campaignPictures.js';
import { CampaignSpeechClock } from '../../src/ui/campaignSpeechClock.js';

const select = (id: string) => document.querySelector<HTMLSelectElement>('#' + id)!;
const button = (id: string) => document.querySelector<HTMLButtonElement>('#' + id)!;
const scene = select('scene'),
  voice = select('voice'),
  toggle = button('play');
const line = document.querySelector<HTMLElement>('#line')!;
const stamp = document.querySelector<HTMLElement>('#time')!;
const take = document.querySelector<HTMLElement>('#take')!;
const seek = document.querySelector<HTMLInputElement>('#seek')!;
const ids = Object.keys(recordings) as (keyof typeof recordings)[];
const pretty = (id: string) =>
  id
    .split('-')
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join(' ');
const initial = new URLSearchParams(location.search);
const editor = document.querySelector<HTMLDialogElement>('#editor')!;
const source = document.querySelector<HTMLTextAreaElement>('#draft')!;
const problem = document.querySelector<HTMLOutputElement>('#problem')!;
const file = document.querySelector<HTMLInputElement>('#import')!;
source.value = draftTemplate;
let draft = compileShotList(source.value);
scene.add(new Option('Local draft', 'draft'));
const opening = ids.filter((id) => id.startsWith('of-') || id.startsWith('b1-')).concat(['twelve-days']);
const groups = new Map<string, HTMLOptGroupElement>();
for (const id of [...opening, ...ids.filter((key) => !opening.includes(key))]) {
  const mission = getCampaignMission(id),
    visit = getCampaignHomeVisit(id);
  const section = opening.includes(id)
    ? 'World prologue'
    : mission || visit || id.endsWith('-prologue')
      ? pretty(id.split('-')[0])
      : /^b[23]-|^clinic$/.test(id)
        ? 'Public broadcasts'
        : 'The Last Lift and aftermath';
  let group = groups.get(section);
  if (!group) {
    group = document.createElement('optgroup');
    group.label = section;
    groups.set(section, group);
    scene.add(group);
  }
  const title = mission
    ? section + ' ' + mission.index + ' · ' + mission.title
    : visit
      ? section + ' · ' + visit.title
      : pretty(
          id
            .replace(/^of-/, 'The-Number-Nine-')
            .replace(/^b1-/, 'The-Missing-Note-')
            .replace(/^b2-/, 'Night-Service-')
            .replace(/^b3-/, 'Public-Hearing-')
        );
  group.appendChild(new Option(title, id));
}
scene.value = ids.find((id) => id === initial.get('scene')) ?? 'draft';
const audio = createCampaignLiveAudioPlayer({ master: 0.78, music: 0.32, voice: 0.9, sfx: 0.9 });
let timeline = new CampaignSpeechClock();
let { track, shots } = draft;
let playSounds: ((ms: number) => void) | undefined;
let position = 0,
  last = 0,
  running = false;
const canvas = document.querySelector('canvas')!;
const gl = createGL(canvas);
const library = createModelLibrary(gl, uploadMesh);
const renderer = await ComicRenderer.createAsync(canvas, library as unknown as ModelLibraryLike);
renderer.resize(canvas.width, canvas.height);
const production = new Production(renderer);

function draw() {
  production.render(track, shots, position, false);
  seek.value = String(Math.round(position));
  const subtitle = track.cues.find((c) => position >= c.startMs && position < c.endMs);
  const words = subtitle?.text ?? '';
  const speaker = subtitle?.speaker ?? '';
  if (line.dataset.words !== words || line.dataset.speaker !== speaker) {
    line.dataset.words = words;
    line.dataset.speaker = speaker;
    line.textContent = words;
    if (speaker) {
      const name = document.createElement('strong');
      name.textContent = speaker;
      line.prepend(name);
    }
  }
  const { index, count, art } = production.frame;
  const title = 'Shot ' + (index + 1) + ' of ' + count + ' · ' + pretty(art.replace(/^[a-z]-/, ''));
  if (take.textContent !== title) {
    take.textContent = title;
    button('prev').disabled = index === 0;
    button('next').disabled = index === count - 1;
    const query = new URLSearchParams({ scene: scene.value, voice: voice.value, shot: String(index + 1) });
    history.replaceState(null, '', location.pathname + '?' + query);
  }
  stamp.textContent = (position / 1000).toFixed(1) + ' / ' + (track.durationMs / 1000).toFixed(1) + ' s';
}
function pause() {
  running = false;
  toggle.textContent = 'Play';
  audio.stopAll();
  last = 0;
}
function play() {
  if (position >= track.durationMs) position = 0;
  timeline = new CampaignSpeechClock();
  playSounds = undefined;
  if (scene.value !== 'draft') {
    playSounds = storySoundTrack(audio, track, position, 9);
    audio.playBroadcastBeat({ id: track.id, speechPath: track.path, startMs: position, audioCueIds: [] });
  }
  running = true;
  toggle.textContent = 'Pause';
}
function move(ms: number) {
  const resume = running && ms < track.durationMs;
  pause();
  position = Math.min(track.durationMs, Math.max(0, ms));
  draw();
  if (resume) play();
}
function jump(n: number) {
  const shot = shots[n];
  if (shot) move(shot.startMs);
}
let repaintUntil = 0;
function load(shot = 0) {
  pause();
  if (scene.value === 'draft') {
    ({ track, shots } = draft);
    production.prime(track, shots, 0);
  } else {
    track = sceneTrack(scene.value, voice.value === 'world' ? undefined : (voice.value as CampaignCommandId));
    shots = timedPictures(track);
  }
  take.textContent = '';
  seek.max = String(track.durationMs);
  jump(shots[shot] ? shot : 0);
  // Let the HTML signs finish painting after a district switch, even
  // when the viewer wants to hold on the very first frame.
  repaintUntil = performance.now() + 480;
}
function choose(shot = 0) {
  const prev = voice.value || initial.get('voice');
  const keys =
    scene.value === 'draft' ? ['silent'] : Object.keys(recordings[scene.value as keyof typeof recordings].recordings);
  voice.replaceChildren(...keys.map((id) => new Option(pretty(id), id)));
  if (prev && keys.includes(prev)) voice.value = prev;
  voice.disabled = keys.length === 1;
  load(shot);
}
function advance(now: number) {
  if (!running && now < repaintUntil) draw();
  if (running) {
    const silent = scene.value === 'draft';
    const end = track.durationMs + (silent ? 0 : 900);
    const elapsed = last ? Math.min(250, now - last) : 0;
    position = Math.min(end, position + timeline.advance(silent ? null : audio, position, end, elapsed));
    last = now;
    playSounds?.(position);
    draw();
    if (position >= end) {
      const part = opening.indexOf(scene.value as keyof typeof recordings);
      if (part >= 0 && part + 1 < opening.length) {
        scene.value = opening[part + 1];
        choose();
        play();
      } else pause();
    }
  }
  requestAnimationFrame(advance);
}
choose(Number(initial.get('shot') ?? 1) - 1);
button('edit').disabled = false;
button('edit').onclick = () => {
  pause();
  editor.showModal();
};
file.onchange = async () => {
  const selected = file.files?.[0];
  if (!selected) return;
  try {
    source.value = await selected.text();
    problem.value = '';
  } catch {
    problem.value = 'Could not read that file.';
  }
  file.value = '';
};
function readDraft() {
  problem.value = '';
  try {
    return compileShotList(source.value);
  } catch (error) {
    problem.value = error instanceof Error ? error.message : 'Invalid shot list.';
  }
}
button('preview').onclick = () => {
  const list = readDraft();
  if (!list) return;
  draft = list;
  scene.value = 'draft';
  choose();
  editor.close();
  play();
};
button('export').onclick = () => {
  if (!readDraft()) return;
  const anchor = document.createElement('a');
  anchor.href = URL.createObjectURL(new Blob([source.value], { type: 'application/json' }));
  anchor.download = 'shot-list.json';
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(anchor.href), 1000);
};
toggle.disabled = false;
toggle.onclick = () => (running ? pause() : play());
scene.onchange = () => choose();
voice.onchange = () => load(production.frame.index);
seek.oninput = () => move(seek.valueAsNumber);
button('prev').onclick = () => jump(production.frame.index - 1);
button('next').onclick = () => jump(production.frame.index + 1);
button('captions').onclick = () => {
  line.hidden = !line.hidden;
  button('captions').setAttribute('aria-pressed', String(!line.hidden));
};
window.addEventListener('pagehide', pause);
requestAnimationFrame(advance);
