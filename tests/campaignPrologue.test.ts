import { expect, it, vi } from 'vitest';
import { createCampaignLiveAudioPlayer } from '../src/engine/campaign/liveAudioBridge.js';
import {
  parseAndMigrateCampaignProfiles,
  serializeCampaignProfileEnvelope,
} from '../src/game/campaign/profileMigrations.js';
import {
  createFreshCampaignProfileStore,
  recordWorldPrologue,
  resetCommandProfile,
  type WorldPrologueProgress,
} from '../src/game/campaign/profiles.js';
import { sceneTrack } from '../src/game/campaign/broadcasts/recordings.js';
import { CAMPAIGN_COMMAND_ORDER } from '../src/game/campaign/types.js';
import { CampaignPictures } from '../src/ui/campaignPictures.js';
import { preparePrologue } from '../src/ui/campaignPrologue.js';
import { factionOpening, playCampaignStory } from '../src/ui/campaignStory.js';
import { installFrontHarness } from './uiBatchHelpers.js';

const first = 'of-01-red-bathing-cap';
const stamp = '2026-12-15T05:00:00.000Z';

it('stores one bookmark for the player, surviving a command reset and profile reload', () => {
  const fresh = createFreshCampaignProfileStore();
  const progress = { sceneId: first, cueIndex: 6 };
  const marked = recordWorldPrologue(fresh, progress, stamp);
  expect(marked.commands).toBe(fresh.commands);
  expect(marked.lastPlayedCommandId).toBeNull();
  expect(recordWorldPrologue(marked, { ...progress }, stamp)).toBe(marked);
  const reload = parseAndMigrateCampaignProfiles(
    serializeCampaignProfileEnvelope(resetCommandProfile(marked, 'ironbloom'))
  ).store;
  expect(reload.worldPrologue).toEqual(progress);
  for (const commandId of CAMPAIGN_COMMAND_ORDER) {
    const intro = preparePrologue({ commandId, progress: reload.worldPrologue, save: vi.fn() });
    expect(intro.startMs).toBe(sceneTrack(first).cues[6].startMs);
    expect(intro.scenes.map((s) => s.part)).toEqual([
      ...Array(6).fill('opening-film'),
      ...Array(4).fill('broadcast-1-missing-note'),
      'twelve-days',
    ]);
  }
  const completed = recordWorldPrologue(reload, 'complete', stamp);
  expect(parseAndMigrateCampaignProfiles(serializeCampaignProfileEnvelope(completed)).store.worldPrologue).toBe(
    'complete'
  );
  expect(fresh.worldPrologue).toBeNull();
});

it('recognizes a shared opening viewed on any legacy command and rejects malformed bookmarks', () => {
  const old = createFreshCampaignProfileStore();
  const legacy = { ...old, worldPrologue: undefined };
  const read = (store: unknown) => parseAndMigrateCampaignProfiles(JSON.stringify(store)).store.worldPrologue;
  expect(read(legacy)).toBeNull();
  expect(
    read({
      ...legacy,
      commands: { ...old.commands, chitin: { ...old.commands.chitin, viewedBroadcastIds: ['opening-film'] } },
    })
  ).toBe('complete');
  expect(read({ ...legacy, worldPrologue: { sceneId: 'yard-1', cueIndex: 4 } })).toBeNull();
});

function playbackHarness() {
  const harness = installFrontHarness({ bodyQuery: true });
  let frame: FrameRequestCallback;
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    frame = cb;
    return 1;
  });
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
  vi.spyOn(CampaignPictures.prototype, 'whenFirstReady').mockImplementation((start) => start());
  const parent = document.createElement('div');
  Object.defineProperty(parent, 'ownerDocument', { value: document });
  const audio = createCampaignLiveAudioPlayer();
  return {
    parent,
    audio,
    step: (time: number) => frame(time),
    restore() {
      audio.stopAll();
      vi.restoreAllMocks();
      vi.unstubAllGlobals();
      harness.restore();
    },
  };
}

it('backs out on a spoken line, resumes in sync, then runs directly into the selected opening', () => {
  const { parent, audio, step, restore } = playbackHarness();
  let cursor: number | null = 0;
  const beats = vi.spyOn(audio, 'playBroadcastBeat').mockImplementation(() => {});
  const chimes = vi.spyOn(audio, 'playCue').mockImplementation(() => {});
  vi.spyOn(audio, 'getBroadcastTimeMs').mockImplementation(() => cursor);
  const finish = vi.fn();
  let saved: WorldPrologueProgress | null = null;
  const launch = () =>
    playCampaignStory(
      parent,
      audio,
      [factionOpening('glassbone', 'Proof of Delivery')],
      false,
      finish,
      undefined,
      undefined,
      {
        commandId: 'glassbone',
        progress: saved,
        save: (progress) => {
          saved = progress;
        },
      }
    );
  try {
    const stop = launch();
    const at = sceneTrack(first).cues[6].startMs;
    cursor = at + 200;
    step(100);
    stop();
    expect(saved).toEqual({ sceneId: first, cueIndex: 6 });
    expect(finish).not.toHaveBeenCalled();
    launch();
    expect(beats).toHaveBeenLastCalledWith(expect.objectContaining({ id: first, startMs: at }));
    expect(parent.querySelector('.cb-subtitle-line')?.textContent).toBe(sceneTrack(first).cues[6].text);
    let now = 200;
    for (const part of preparePrologue({ commandId: 'glassbone', progress: null, save: vi.fn() }).scenes) {
      expect(beats).toHaveBeenLastCalledWith(expect.objectContaining({ id: part.id }));
      for (cursor = 0; cursor < part.recording.durationMs; cursor += 250) step((now += 250));
      cursor = part.recording.durationMs - 1;
      step((now += 250));
      cursor = null;
      for (let i = 0; i < 4; i++) step((now += 250));
    }
    expect(chimes.mock.calls.map(([cue]) => cue).filter((id) => id.startsWith('bell:'))).toEqual([
      'bell:nine',
      'bell:answer',
      'bell:tower-first',
      'bell:tower-second',
      'bell:queue',
    ]);
    expect(saved).toBe('complete');
    expect(beats).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'glassbone-prologue' }));
    expect(finish).not.toHaveBeenCalled();
    parent.querySelector<HTMLButtonElement>('.cb-btn-skip')!.click();
    expect(finish).toHaveBeenCalledOnce();
    launch();
    parent.querySelector<HTMLButtonElement>('.cb-btn-skip')!.click();
    expect(saved).toBe('complete');
    expect(beats).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'glassbone-prologue' }));
    parent.querySelector<HTMLButtonElement>('.cb-btn-skip')!.click();
    expect(finish).toHaveBeenCalledTimes(2);
  } finally {
    restore();
  }
});

it('the last radio exchange finishes before the closing story and cannot start after leaving', () => {
  const { parent, audio, step, restore } = playbackHarness();
  const play = vi.spyOn(audio, 'playBroadcastBeat').mockImplementation(() => {});
  let waiting = true;
  audio.hasFieldSpeech = () => waiting;
  const launch = () =>
    playCampaignStory(
      parent,
      audio,
      [{ id: 'ironbloom-01', title: 'Six minutes past', art: 'ironbloom', commandId: 'ironbloom' }],
      false,
      vi.fn(),
      new CampaignPictures(document)
    );
  try {
    const cancel = launch();
    expect(play).not.toHaveBeenCalled();
    cancel();
    step(performance.now());
    expect(play).not.toHaveBeenCalled();
    const stop = launch();
    step(performance.now());
    expect(play).not.toHaveBeenCalled();
    waiting = false;
    step(performance.now());
    expect(play).toHaveBeenCalledTimes(1);
    stop();
  } finally {
    restore();
  }
});
