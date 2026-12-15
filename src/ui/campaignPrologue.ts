import { resolveBroadcastScript } from '../game/campaign/broadcasts/index.js';
import { sceneTrack, type BroadcastRecording } from '../game/campaign/broadcasts/recordings.js';
import type { WorldPrologueProgress } from '../game/campaign/profiles.js';
import type { CampaignCommandId } from '../game/campaign/types.js';

export const twelveDays = {
  id: 'twelve-days',
  title: 'The Twelve Days',
  art: 'of-06-intact-vesper-two-notes',
};

export type ProloguePart = 'opening-film' | 'broadcast-1-missing-note' | 'twelve-days';

export interface ProloguePlayback {
  readonly fromPart?: ProloguePart;
  readonly commandId: CampaignCommandId;
  readonly progress: WorldPrologueProgress | null;
  readonly save: (progress: WorldPrologueProgress) => void;
}

interface PrologueScene {
  readonly part: ProloguePart;
  readonly id: string;
  readonly title: string;
  readonly art: string;
  readonly recording: BroadcastRecording;
  readonly audioCueIds: readonly string[];
  readonly chime: boolean;
  readonly offsetMs: number;
}

// The desk also offers each part separately. Use the original cuts and audio
// cues here, without opening a briefing or dispatching orders between parts.
export function preparePrologue({ commandId, progress, fromPart }: ProloguePlayback) {
  const scenes: PrologueScene[] = [];
  let durationMs = 0;
  for (const id of ['opening-film', 'broadcast-1-missing-note'] as const) {
    const script = resolveBroadcastScript(id, commandId);
    for (const beat of script.beats) {
      scenes.push({
        part: id,
        id: beat.recording.id,
        title: script.title,
        art: id === 'opening-film' ? 'of-01-red-bathing-cap' : 'b1-missing-note',
        recording: beat.recording,
        audioCueIds: beat.audioCueIds.filter((cue) => cue !== script.perspective.chimeCueId),
        chime: beat.chimeNoteCount === 2,
        offsetMs: durationMs,
      });
      durationMs += beat.recording.durationMs + 900;
    }
  }
  const recording = sceneTrack(twelveDays.id);
  scenes.push({ ...twelveDays, part: 'twelve-days', recording, audioCueIds: [], chime: false, offsetMs: durationMs });
  durationMs += recording.durationMs;

  const bookmark = !fromPart && progress && progress !== 'complete' ? progress : null;
  const index = Math.max(
    0,
    scenes.findIndex((scene) => (fromPart ? scene.part === fromPart : scene.id === bookmark?.sceneId))
  );
  const startMs = scenes[index].recording.cues[bookmark?.cueIndex ?? 0]?.startMs ?? 0;
  return { scenes, index, startMs, durationMs };
}
