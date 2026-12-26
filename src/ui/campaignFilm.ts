import { uncoverGameCanvas } from '../engine/render/screenOutput.js';
import { keepTrying } from '../engine/pageLoader.js';
import type { ComicRenderer } from '../engine/renderer.js';
import type { Production } from '../engine/render/story/production.js';
import type { StoryShot } from '../engine/render/story/compose.js';
import type { BroadcastRecording } from '../game/campaign/broadcasts/recordings.js';

interface Request {
  layer: HTMLDivElement;
  track: BroadcastRecording;
  shots: readonly StoryShot[];
  ms: number;
  tractors: number;
}

let screenHost:
  | {
      readonly available: boolean;
      warm(): Promise<void>;
      prepare(track: BroadcastRecording, shots: readonly StoryShot[], first: number): void;
      show(request: Request): void;
      clear(layer: HTMLElement): void;
    }
  | undefined;

// A single GL context owns both the field and the film. Moving the canvas
// inside the active player also works in a top-layer native menu dialog.
export function installCampaignFilm(
  renderer: ComicRenderer,
  canvas: HTMLCanvasElement,
  loadCampaignModels: () => Promise<void>
) {
  const field = canvas.parentElement!;
  const anchor = canvas.nextSibling;
  let production: Production | undefined;
  let loading: Promise<void> | undefined;
  let current: Request | undefined;
  let failed = false;
  const lifetime = new AbortController();
  function warm() {
    return (loading ??= Promise.all([
      keepTrying(() => import('../engine/render/story/production.js')),
      loadCampaignModels(),
    ])
      .then(([{ Production }]) => {
        if (!lifetime.signal.aborted) production = new Production(renderer);
      })
      .catch((error: unknown) => {
        failed = true;
        console.warn('Campaign stage unavailable', error);
      }));
  }
  function leave() {
    if (canvas.parentElement !== field) {
      uncoverGameCanvas(renderer.screenOutput);
      field.insertBefore(canvas, anchor?.parentNode === field ? anchor : null);
    }
    production?.release();
  }
  canvas.addEventListener(
    'webglcontextrestored',
    () => {
      production?.dispose();
      production = undefined;
      loading = undefined;
      failed = false;
      if (current) void warm();
    },
    { signal: lifetime.signal }
  );
  const host = {
    dispose() {
      if (lifetime.signal.aborted) return;
      lifetime.abort();
      current = undefined;
      leave();
      production?.dispose();
      production = undefined;
      if (screenHost === host) screenHost = undefined;
    },
    get available() {
      return !failed;
    },
    /** A film is asked for, so the frame loop must keep offering it frames. */
    get showing() {
      return Boolean(current);
    },
    warm,
    prepare(track: BroadcastRecording, shots: readonly StoryShot[], first: number) {
      if (first < 0 || first >= shots.length) return;
      void warm()
        .then(() => {
          if (!failed && !renderer.gl.isContextLost()) production?.prime(track, shots, first);
        })
        .catch((error: unknown) => console.warn('Could not prime campaign shot', track.id, error));
    },
    show(request: Request) {
      current = request;
      if (!production) void warm();
    },
    clear(layer: HTMLElement) {
      if (current?.layer !== layer) return;
      current = undefined;
      leave();
    },
    render() {
      if (!current || !production) return false;
      const { layer, track, shots, ms } = current;
      if (!layer.isConnected || layer.closest('[hidden]')) {
        if (canvas.parentElement !== field) leave();
        return false;
      }
      if (canvas.parentElement !== layer) layer.appendChild(canvas);
      try {
        production.render(track, shots, ms, Boolean(layer.closest('.is-reduced-motion')), current.tractors);
        return true;
      } catch (error) {
        console.warn('Could not render campaign scene', track.id, error);
        failed = true;
        current = undefined;
        leave();
        return false;
      }
    },
  };
  screenHost = host;
  return host;
}

export function campaignFilm() {
  return screenHost?.available ? screenHost : undefined;
}
