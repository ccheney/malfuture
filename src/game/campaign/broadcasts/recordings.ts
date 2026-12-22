import type { CampaignCommandId } from '../types.js';
import cuts from './sceneCuts.json';

// Picture plans use the story ID. The audio path and times depend on which
// command is telling the story, even when the words and shots are identical.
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

type Narration = CampaignCommandId | 'world';

interface PerformanceTiming {
  readonly durationMs: number;
  readonly starts: readonly number[];
  readonly chime?: number;
  readonly knock?: number;
}

interface SceneCut {
  readonly lines: readonly (readonly [string, string])[];
  readonly recordings: Readonly<Partial<Record<Narration, PerformanceTiming>>>;
}

const edits = cuts as unknown as Readonly<Record<string, SceneCut>>;

export function sceneTrack(id: string, commandId?: CampaignCommandId): BroadcastRecording {
  const scene = edits[id];
  if (!scene) throw new Error(`Unknown campaign scene ${id}`);
  const { lines, recordings } = scene;
  // The world prologue is shared. A single-command scene is unambiguous.
  // Never silently substitute another command's reading for a missing one.
  const keys = Object.keys(recordings) as Narration[];
  const narrator = recordings.world ? 'world' : (commandId ?? (keys.length === 1 ? keys[0] : undefined));
  const timing = narrator && recordings[narrator];
  if (!timing) throw new Error(`Missing narration for ${id} (${commandId ?? 'no command'})`);
  const { durationMs, starts, chime, knock } = timing;
  const folder = narrator === 'world' ? '' : narrator + '/';
  return Object.freeze({
    id,
    path: `./assets/sfx/voices/en/campaign/broadcasts/${folder}${id}.mp3`,
    durationMs,
    chimeAtMs: chime ?? 0,
    knockAtMs: knock ?? 0,
    cues: Object.freeze(
      lines.map(([speaker, text], i) =>
        Object.freeze({ startMs: starts[i], speaker, text, endMs: starts[i + 1] ?? durationMs })
      )
    ),
  });
}
