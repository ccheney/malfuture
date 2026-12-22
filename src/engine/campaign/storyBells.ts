import type { BroadcastRecording } from '../../game/campaign/broadcasts/recordings.js';

export const FRACTURE_STAGE5_CHIME_PROOF_ID = 'day12:fracture:stage5' as const;

// Original effects mastered to -18 LUFS. These faders are relative to dialogue,
// before the player's master and effects settings, independent of the score.
const gains = {
  'bell:nine': 0.46,
  'bell:answer': 0.6,
  'bell:tower-first': 0.4,
  'bell:tower-second': 0.4,
  'bell:queue': 0.45,
  'bell:third': 0.52,
  'bell:actuator': 0.65,
  'bell:school': 0.42,
  'bell:pan': 0.42,
  'bell:keys': 0.57,
  'bell:lesson': 0.37,
} as const;

type Bell = keyof typeof gains;
export function storyBellGain(id: string): number | undefined {
  return Object.hasOwn(gains, id) ? gains[id as Bell] : undefined;
}

export const HARBOR_LIFTOFF = 'sfx:campaign/nine_harbor_liftoff';
type Sound =
  | Bell
  | 'chime:3note:fracture'
  | 'sfx:campaign/rustborn_closing_knock'
  | 'sfx:campaign/sunday_last_knock'
  | typeof HARBOR_LIFTOFF;
type Strike = readonly [atMs: number, sound: Sound];

interface StoryAudio {
  prepareStorySound?(cueId: string): void;
  playCue?(cueId: string): void;
  playFractureThreeNoteChime?(proofStageId: string): boolean;
}

// Media times in milliseconds. The clapper and the pliers sample precisely
// the same attacks as the audio, including when a replay starts mid-phrase.
export const panTimes = [9980, 11660, 13490] as const;
const tractorScores = Array.from({ length: 10 }, (_, count) =>
  Array.from({ length: count }, (_, i) => (count === 1 ? 4750 : 780 + Math.round((i * 7020) / (count - 1))))
);
export function schoolBellTimes(tractors: number): readonly number[] {
  return tractorScores[Math.max(0, Math.min(9, Math.floor(tractors)))] ?? tractorScores[0];
}

function score(track: BroadcastRecording, tractors: number): Strike[] {
  switch (track.id) {
    case 'of-02-municipal-pool':
      return [[10694, HARBOR_LIFTOFF]];
    case 'of-06-intact-vesper-two-notes':
      return [
        [track.chimeAtMs, 'bell:nine'],
        [11900, 'bell:answer'],
      ];
    case 'b1-02-first-resonator':
      return [[3240, 'bell:tower-first']];
    case 'b1-03-second-note-hum':
      // The first mention of the third note is a memory. Leave the gap
      // after the second empty until the salvager starts the imitation.
      return [
        [12590, 'bell:tower-second'],
        [23280, 'bell:queue'],
      ];
    case 'yard-5':
      // The third attack in the original recording is 3.25s into the phrase.
      return [
        [track.chimeAtMs, 'chime:3note:fracture'],
        [track.chimeAtMs + 3250, 'bell:third'],
      ];
    case 'lift-rustborn-1': {
      // The school stays behind. Let the last stroke decay into Coil's pan.
      const strokes: Strike[] = schoolBellTimes(tractors).map((at) => [at, 'bell:school']);
      for (const at of panTimes) strokes.push([at, 'bell:pan']);
      return strokes;
    }
    case 'after-glassbone':
    case 'after-glassbone-silent':
      return [
        [16100, 'bell:keys'],
        [track.id === 'after-glassbone' ? 43130 : 44209, 'bell:lesson'],
      ];
    default:
      // The existing recording contains five impacts. Complete the second
      // group of three as Sunday's animated door flexes for the last time.
      return track.knockAtMs
        ? [
            [track.knockAtMs, 'sfx:campaign/rustborn_closing_knock'],
            [track.knockAtMs + 4670, 'sfx:campaign/sunday_last_knock'],
          ]
        : [];
  }
}

// Driven by the very same media clock as the pictures. A replay gets a fresh
// cursor. Resuming a bookmark or returning from a suspended tab must never
// discharge all the missed strikes at once.
export function storySoundTrack(audio: StoryAudio, track: BroadcastRecording, startMs = 0, tractors = 0) {
  const events = score(track, tractors).filter(([at]) => at >= startMs);
  if (track.id.startsWith('landing-')) audio.prepareStorySound?.('bell:actuator');
  for (const id of new Set(events.map(([, id]) => id))) audio.prepareStorySound?.(id);
  let next = 0;
  return (positionMs: number) => {
    while (next < events.length && positionMs >= events[next][0]) {
      const [at, id] = events[next++];
      if (positionMs - at > 500) continue;
      if (id === 'chime:3note:fracture') {
        if (audio.playFractureThreeNoteChime?.(FRACTURE_STAGE5_CHIME_PROOF_ID)) {
          audio.playCue?.('comm:score:fracture-containment-coda');
        }
      } else {
        audio.playCue?.(id);
      }
    }
  };
}
