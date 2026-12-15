import type { CampaignCommandId } from '../types.js';
import cuts from './sceneCuts.json';

// Cue offsets follow the final English masters. A scene can have a different
// cast order or ending according to the listener's command and history.
export interface BroadcastRecording {
  readonly id: string;
  readonly path: string;
  readonly durationMs: number;
  readonly chimeAtMs: number;
  readonly knockAtMs: number;
  readonly cues: readonly {
    readonly startMs: number;
    readonly endMs: number;
    readonly speaker: string;
    readonly text: string;
  }[];
}

// The timecodes come from the mastered speech. Offsets are local to each
// recording, including the alternate passenger, hearing and radio edits.
interface SceneCut {
  readonly commandId?: CampaignCommandId;
  readonly durationMs: number;
  readonly cues: readonly (readonly [number, string, string])[];
  readonly chime?: number;
  readonly knock?: number;
}

const edits = cuts as unknown as Readonly<Record<string, SceneCut>>;

export function sceneTrack(id: string): BroadcastRecording {
  const { commandId, durationMs, cues, chime, knock } = edits[id];
  const folder = commandId ? commandId + '/' : '';
  return Object.freeze({
    id,
    path: `./assets/sfx/voices/en/campaign/broadcasts/${folder}${id}.mp3`,
    durationMs,
    chimeAtMs: chime ?? 0,
    knockAtMs: knock ?? 0,
    cues: Object.freeze(
      cues.map(([startMs, speaker, text], i) =>
        Object.freeze({ startMs, speaker, text, endMs: cues[i + 1]?.[0] ?? durationMs })
      )
    ),
  });
}
