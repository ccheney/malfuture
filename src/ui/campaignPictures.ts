import { campaignFilm } from './campaignFilm.js';
import { boardBlink } from './campaignSignals.js';
import { resolveAssetUrl } from '../engine/assetUrl.js';
import availableStills from '../game/campaign/broadcasts/availableStills.json';
import pictureCuts from '../game/campaign/broadcasts/pictureCuts.json';
import type { CampaignCommandId } from '../game/campaign/types.js';
import { sceneTrack, type BroadcastRecording } from '../game/campaign/broadcasts/recordings.js';

const installed = new Set(availableStills);
const plans = pictureCuts as unknown as Readonly<Record<string, readonly (readonly [number, string])[]>>;

export function storyArt(name: string): string {
  return resolveAssetUrl('./assets/campaign/broadcasts/' + name + '.webp');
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

interface PendingPicture {
  image: HTMLImageElement;
  ready: boolean;
}

// Use the very same image element for the speculative decode and for display.
// There is no second URL load at the cut, even with the HTTP cache disabled.
export class CampaignPictures {
  readonly layer: HTMLDivElement;
  tractors = 9;
  private playingCut = -1;
  private generation = 0;
  private recording: BroadcastRecording | null = null;
  private frames: ReturnType<typeof timedPictures> = [];
  private mask = '';
  private requested = '';
  private following?: string;
  private after?: string;
  private shown = '';
  private firstReady?: () => void;
  private deadline?: ReturnType<typeof setTimeout>;
  private current: HTMLImageElement | null = null;
  private beneath: HTMLImageElement | null = null;
  private readonly pending = new Map<string, PendingPicture>();
  private readonly doc: Document;

  constructor(doc: Document) {
    this.doc = doc;
    this.layer = doc.createElement('div');
    this.layer.className = 'cb-art-stack';
    this.layer.setAttribute('aria-hidden', 'true');
    this.layer.addEventListener('animationend', (event) => {
      if (event.target !== this.current) return;
      this.beneath?.remove();
      this.beneath = null;
    });
  }

  private reveal(art: string, entry: PendingPicture) {
    if (this.requested !== art || this.pending.get(art) !== entry || !entry.ready) return;
    this.pending.delete(art);
    this.beneath?.remove();
    const old = this.current;
    if (old) old.className = 'cb-art-under';
    this.beneath = old;
    this.current = entry.image;
    this.shown = art;
    if (art === 'nine-may' || art === 'shift-answer') entry.image.style.objectPosition = 'center top';
    this.syncDisplay();
    entry.image.className = old ? 'cb-art-plate cb-art-enter' : 'cb-art-plate';
    // The outgoing layer stays opaque until the incoming one entirely covers it.
    this.layer.appendChild(entry.image);
    this.firstReady?.();
  }

  private prepare(art: string) {
    if (!art || art === this.shown) return;
    const known = this.pending.get(art);
    if (known) {
      if (art === this.requested) {
        known.image.fetchPriority = 'high';
        this.reveal(art, known);
      }
      return;
    }
    const image = this.doc.createElement('img');
    const entry = { image, ready: false };
    this.pending.set(art, entry);
    image.alt = '';
    image.decoding = 'async';
    image.fetchPriority = art === this.requested ? 'high' : 'low';
    const loaded = () => {
      if (this.pending.get(art) !== entry) return;
      entry.ready = true;
      this.reveal(art, entry);
    };
    const failed = () => {
      if (this.pending.get(art) !== entry) return;
      this.pending.delete(art);
      if (art === this.requested) this.firstReady?.();
    };
    if (typeof image.decode !== 'function') {
      image.addEventListener('load', loaded, { once: true });
      image.addEventListener('error', failed, { once: true });
    }
    image.src = storyArt(art);
    if (typeof image.decode === 'function') void image.decode().then(loaded, failed);
  }

  // Warm the opening cast on the mission map without taking the field canvas.
  preload(scenes: readonly { readonly id: string; readonly art: string; readonly commandId?: CampaignCommandId }[]) {
    const film = campaignFilm();
    if (film) {
      const first = scenes[0];
      if (first?.commandId) {
        const track = sceneTrack(first.id, first.commandId);
        film.prepare(track, timedPictures(track), 0);
      } else void film.warm();
      return;
    }
    const shots = new Set<string>();
    for (const scene of scenes) {
      const plan = plans[scene.id];
      if (!plan?.length) shots.add(scene.art);
      for (const [, name] of plan ?? []) {
        if (installed.has(name)) shots.add(name);
        if (shots.size === 2) break;
      }
      if (shots.size === 2) break;
    }
    this.keep(shots);
  }

  // An early victory can beat the network. Stay on the previous surface until
  // the opening plate is usable. Missing media must never lock the player in.
  whenFirstReady(start: () => void) {
    const film = campaignFilm();
    if (film) {
      const generation = this.generation;
      void film.warm().then(() => {
        if (generation === this.generation) start();
      });
      return;
    }
    const opening = this.current;
    const recheck = opening && typeof opening.decode === 'function';
    if (!recheck && !this.pending.has(this.requested)) {
      start();
      return;
    }
    const ready = () => {
      if (this.firstReady !== ready) return;
      this.firstReady = undefined;
      clearTimeout(this.deadline);
      start();
    };
    this.firstReady = ready;
    this.deadline = setTimeout(ready, 2500);
    // After a long battle the browser may have evicted the decoded pixels.
    // Recheck the same element without assigning its URL again.
    if (recheck) void opening.decode().then(ready, ready);
  }

  private syncDisplay() {
    if (this.mask && this.shown === this.requested) {
      this.layer.style.setProperty('--board-mask', this.mask);
      this.layer.setAttribute('data-board-blink', 'true');
    } else this.layer.removeAttribute('data-board-blink');
  }

  show(track: BroadcastRecording, offsetMs: number, fallback: string, following?: string, after?: string) {
    const changed = this.recording !== track || this.following !== following || this.after !== after;
    if (changed) {
      this.recording = track;
      this.following = following;
      this.after = after;
      this.frames = timedPictures(track);
    }
    const film = campaignFilm();
    const current = this.frames.findLastIndex((frame) => frame.startMs <= offsetMs);
    if (film && this.frames.length) {
      if (changed || current !== this.playingCut) {
        this.playingCut = current;
        film.prepare(track, this.frames, changed ? current : current + 1);
      }
      this.layer.classList.add('cb-live-stage');
      film.show({ layer: this.layer, track, shots: this.frames, ms: offsetMs, tractors: this.tractors });
      return;
    }
    const art = this.frames[current]?.art ?? fallback;
    const mask = boardBlink(art, offsetMs - (this.frames[current]?.startMs ?? 0));
    if (this.mask !== mask) {
      this.mask = mask;
      this.syncDisplay();
    }
    if (!changed && this.requested === art) return;
    this.requested = art;

    // Keep two distinct shots ahead, including across single-shot recordings.
    // Only rebuild this window at a cut, never on every animation frame.
    const shots = new Set([art]);
    for (let i = current + 1; i < this.frames.length && shots.size < 3; i++) shots.add(this.frames[i].art);
    for (const id of [following, after]) {
      if (!id || shots.size >= 3) break;
      for (const [, name] of plans[id] ?? []) {
        if (installed.has(name)) shots.add(name);
        if (shots.size >= 3) break;
      }
    }
    this.keep(shots);
  }

  private keep(shots: ReadonlySet<string>) {
    for (const [name, entry] of this.pending) {
      if (!shots.has(name)) {
        this.pending.delete(name);
        entry.image.removeAttribute('src');
      }
    }
    for (const name of shots) this.prepare(name);
  }

  clear() {
    this.generation++;
    campaignFilm()?.clear(this.layer);
    clearTimeout(this.deadline);
    this.firstReady = undefined;
    this.requested = this.shown = this.mask = '';
    this.syncDisplay();
    this.following = this.after = undefined;
    for (const entry of this.pending.values()) entry.image.removeAttribute('src');
    this.pending.clear();
    this.current = this.beneath = null;
    this.layer.replaceChildren();
    this.recording = null;
    this.frames = [];
  }
}
