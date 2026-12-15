import { resolveAssetUrl } from '../engine/assetUrl.js';
import availableStills from '../game/campaign/broadcasts/availableStills.json';
import pictureCuts from '../game/campaign/broadcasts/pictureCuts.json';
import type { BroadcastRecording } from '../game/campaign/broadcasts/recordings.js';

const installed = new Set(availableStills);
const plans = pictureCuts as unknown as Readonly<Record<string, readonly (readonly [number, string])[]>>;

export function storyArt(name: string): string {
  return resolveAssetUrl('./assets/campaign/broadcasts/' + name + '.jpg');
}

// Anchor pictures to spoken phrases, never to an independent wall timer.
// Different performances can keep the same shot order at different tempos.
export function timedPictures(track: BroadcastRecording, available: ReadonlySet<string> = installed) {
  const frames: { startMs: number; art: string }[] = [];
  for (const [cue, art] of plans[track.id] ?? []) {
    if (!available.has(art) || frames.at(-1)?.art === art) continue;
    frames.push({ startMs: track.cues[cue].startMs, art });
  }
  return frames;
}

// One loading slot per surface. Keep the current picture visible while the
// browser fetches the next shot, and never let an old request change the view.
export class CampaignPictures {
  private recording: BroadcastRecording | null = null;
  private frames: ReturnType<typeof timedPictures> = [];
  private shown = '';
  private preload: HTMLImageElement | null = null;
  private ahead = '';

  show(track: BroadcastRecording, offsetMs: number, fallback: string, target: HTMLElement) {
    if (this.recording !== track) {
      this.recording = track;
      this.frames = timedPictures(track);
    }
    const next = this.frames.findIndex((f) => f.startMs > offsetMs);
    const current = (next < 0 ? this.frames.length : next) - 1;
    const art = this.frames[current]?.art ?? fallback;
    if (this.shown !== art) {
      this.shown = art;
      const url = storyArt(art);
      if (target.tagName === 'IMG') (target as HTMLImageElement).src = url;
      else target.style.setProperty('--story-art', 'url("' + url + '")');
    }
    const upcoming = this.frames[next]?.art ?? '';
    if (upcoming !== this.ahead) {
      this.ahead = upcoming;
      this.preload = null;
      if (upcoming && typeof Image !== 'undefined') {
        this.preload = new Image();
        this.preload.decoding = 'async';
        this.preload.src = storyArt(upcoming);
      }
    }
  }
}
