import { existsSync, readdirSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import {
  createCampaignLiveAudioPlayer,
  FRACTURE_STAGE5_CHIME_PROOF_ID,
  resolveCampaignCueMediaUrl,
} from '../src/engine/campaign/liveAudioBridge.js';
import { storySoundTrack } from '../src/engine/campaign/storyBells.js';
import { sceneTrack } from '../src/game/campaign/broadcasts/recordings.js';
import { CAMPAIGN_COMMAND_ORDER } from '../src/game/campaign/types.js';

function soundLog() {
  const played: string[] = [];
  return {
    played,
    playCue: (id: string) => played.push(id),
    playFractureThreeNoteChime: (proof: string) => {
      expect(proof).toBe(FRACTURE_STAGE5_CHIME_PROOF_ID);
      played.push('fracture');
      return true;
    },
  };
}

it.each(CAMPAIGN_COMMAND_ORDER)(
  'places the complete chime on the %s recording and never on the preceding cut',
  (command) => {
    const audio = soundLog();
    const previous = storySoundTrack(audio, sceneTrack('yard-4', command));
    for (let ms = 0; ms < 60000; ms += 100) previous(ms);
    const track = sceneTrack('yard-5', command);
    const play = storySoundTrack(audio, track);
    const time = track.chimeAtMs;
    expect(time).toBe(track.cues.at(-1)?.startMs);
    play(time - 1);
    expect(audio.played).toEqual([]);
    play(time);
    play(time);
    play(time + 3249);
    expect(audio.played).toEqual(['fracture', 'comm:score:fracture-containment-coda']);
    play(time + 3250);
    play(track.durationMs);
    expect(audio.played.slice(2)).toEqual(['bell:third']);
    expect(time + 3250 + 1600).toBeLessThan(track.durationMs + 900);
  }
);

it('resumes after the tram without repeating it and never plays a backlog of stale cues', () => {
  const audio = soundLog();
  const track = sceneTrack('of-06-intact-vesper-two-notes');
  const play = storySoundTrack(audio, track, track.cues[3].startMs);
  play(11900);
  expect(audio.played).toEqual(['bell:answer']);
  storySoundTrack(audio, track)(track.durationMs);
  expect(audio.played).toHaveLength(1);
  const replay = storySoundTrack(audio, track);
  replay(track.chimeAtMs);
  replay(11920);
  expect(audio.played.slice(1)).toEqual(['bell:nine', 'bell:answer']);
});

it('keeps the silence after the second tower tone until the salvager tries to sing', () => {
  const audio = soundLog();
  const play = storySoundTrack(audio, sceneTrack('b1-03-second-note-hum'));
  for (let t = 0; t <= 23200; t += 100) play(t);
  expect(audio.played).toEqual(['bell:tower-second']);
  play(23280);
  play(34056);
  expect(audio.played).toEqual(['bell:tower-second', 'bell:queue']);
});

it('counts surviving tractors only on the kitchen branch before Coil takes over on the pan', () => {
  for (const count of [0, 1, 2, 5, 9]) {
    const audio = soundLog();
    for (const id of ['lift-rustborn-0', 'lift-rustborn-1']) {
      const play = storySoundTrack(audio, sceneTrack(id), 0, count);
      for (let ms = 0; ms <= 15000; ms += 100) play(ms);
      if (id.endsWith('-0')) expect(audio.played).toHaveLength(0);
    }
    expect(audio.played).toEqual([...Array<string>(count).fill('bell:school'), 'bell:pan', 'bell:pan', 'bell:pan']);
  }
});

it.each(['after-glassbone', 'after-glassbone-silent'])('times the lesson to the right line in %s', (id) => {
  const track = sceneTrack(id);
  const audio = soundLog();
  const play = storySoundTrack(audio, track);
  const line = track.cues.find((c) => c.text.startsWith('Pell misses'))!;
  play(16100);
  play(line.startMs - 544);
  expect(audio.played).toEqual(['bell:keys']);
  play(line.startMs - 543);
  expect(audio.played.at(-1)).toBe('bell:lesson');
});

it('resolves each original effect to its packaged file and disallows raw paths to the third note', () => {
  const files = readdirSync('assets/sfx/campaign/bells').filter((name) => name.endsWith('.mp3'));
  expect(files).toHaveLength(11);
  for (const file of files) {
    const media = resolveCampaignCueMediaUrl('bell:' + file.slice(0, -4));
    expect(media?.kind).toBe('sfx');
    expect(existsSync(media!.url)).toBe(true);
  }
  expect(resolveCampaignCueMediaUrl('bell:missing')).toBeNull();
  expect(resolveCampaignCueMediaUrl('sfx:campaign/bells/third')).toBeNull();
});

it('preloads before the booth and keeps the brass strike on the effects channel during speech, pause and skip', () => {
  const elements: SoundElement[] = [];
  class SoundElement {
    paused = true;
    volume = 1;
    currentTime = 0;
    readonly src: string;
    constructor(src: string) {
      this.src = src;
      elements.push(this);
    }
    play() {
      this.paused = false;
    }
    pause() {
      this.paused = true;
    }
  }
  vi.stubGlobal('Audio', SoundElement);
  const audio = createCampaignLiveAudioPlayer({ master: 1, sfx: 1, voice: 0, musicMuted: true });
  try {
    audio.playCue('bell:third');
    expect(elements).toHaveLength(0);
    storySoundTrack(audio, sceneTrack('landing-ironbloom'));
    const bell = elements[0];
    expect(bell.src).toMatch(/bells\/actuator.mp3$/);
    expect(bell.paused).toBe(true);
    audio.stopBroadcast();
    audio.playCue('bell:actuator');
    expect(elements).toHaveLength(1);
    expect(bell.paused).toBe(false);
    audio.playBroadcastBeat({
      id: 'lift-ironbloom-0',
      audioCueIds: [],
      speechPath: sceneTrack('lift-ironbloom-0').path,
    });
    expect(bell.volume).toBeCloseTo(0.65);
    audio.setVolumes({ master: 0.4, sfx: 0.5 });
    expect(bell.volume).toBeCloseTo(0.13);
    audio.setMuted(true);
    expect(bell.volume).toBe(0);
    audio.setPaused(true);
    expect(bell.paused).toBe(true);
    audio.setMuted(false);
    audio.setPaused(false);
    expect(bell.paused).toBe(false);
    audio.stopBroadcast();
    expect(bell.paused).toBe(true);
    audio.playBroadcastBeat({ id: 'yard-5', audioCueIds: ['bell:third'] });
    audio.playCue('bell:third');
    expect(elements).toHaveLength(2);
    audio.playFractureThreeNoteChime(FRACTURE_STAGE5_CHIME_PROOF_ID);
    audio.playCue('bell:third');
    expect(elements.at(-1)?.src).toMatch(/bells\/third.mp3$/);
    expect(elements.at(-1)?.paused).toBe(false);
  } finally {
    audio.stopAll();
    vi.unstubAllGlobals();
  }
});
