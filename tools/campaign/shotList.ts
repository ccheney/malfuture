import type { BroadcastRecording } from '../../src/game/campaign/broadcasts/recordings.js';
import { CAMPAIGN_COMMAND_ORDER } from '../../src/game/campaign/types.js';
import { Composition, type StoryShot } from '../../src/engine/render/story/compose.js';
import { direct } from '../../src/engine/render/story/direction.js';

// A scene lives in a local document. The camera, blocking, effects and model
// library can be rehearsed without a game session, profile or recorded track.
export const draftTemplate = JSON.stringify(
  { set: 'ironbloom-01', shots: [{ art: 'open', durationMs: 3000, speaker: '', text: '' }] },
  null,
  2
);

export function compileShotList(source: string) {
  const draft: unknown = JSON.parse(source);
  if (!draft || typeof draft !== 'object' || !('set' in draft) || typeof draft.set !== 'string')
    throw new Error('Choose a faction set such as ironbloom-01.');
  const [command, number] = draft.set.split('-');
  if (!CAMPAIGN_COMMAND_ORDER.some((id) => id === command) || !/^[a-z]+-0[1-9]$/.test(draft.set))
    throw new Error('Use a faction name and a set number from 01 to 09.');
  if (!('shots' in draft) || !Array.isArray(draft.shots) || !draft.shots.length)
    throw new Error('Add at least one shot.');
  const code = command[0].toUpperCase() + number[1];
  const shots: StoryShot[] = [];
  let durationMs = 0;
  const cues = draft.shots.map((item, i) => {
    if (!item || typeof item.art !== 'string' || !/^[a-zA-Z0-9]+(?:-[a-zA-Z0-9]+)*$/.test(item.art))
      throw new Error('Missing or invalid art name on shot ' + (i + 1) + '.');
    const { art, speaker = '', text = '', durationMs: length } = item;
    if (typeof speaker !== 'string' || typeof text !== 'string')
      throw new Error('Use plain text for the caption on shot ' + (i + 1) + '.');
    if (!Number.isSafeInteger(length) || length <= 0 || !Number.isSafeInteger(durationMs + length))
      throw new Error('Use a positive whole number of milliseconds for shot ' + (i + 1) + '.');
    const startMs = durationMs;
    const preset = /^(open|commit|radio|close|signal)$/.test(art) ? art + '-' + code : art;
    shots.push({ art: preset, startMs });
    durationMs += length;
    return { speaker, text, startMs, endMs: durationMs };
  });
  const track: BroadcastRecording = {
    id: 'dw/' + draft.set + '/draft',
    // A virtual path selects the costume palette without fetching audio.
    path: 'dw/' + command + '/' + code,
    cues,
    durationMs,
    chimeAtMs: 0,
    knockAtMs: 0,
  };
  // Rehearse custom art as well as presets before replacing a working draft.
  const stage = new Composition();
  for (const [index, shot] of shots.entries()) {
    stage.sample(track, shots, shot.startMs, true, direct);
    if (!stage.framed) throw new Error('Unknown art on shot ' + (index + 1) + ' (' + shot.art + ').');
  }
  return { track, shots };
}
