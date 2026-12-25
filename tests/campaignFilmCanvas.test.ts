import { expect, it, vi } from 'vitest';
import type { ComicRenderer } from '../src/engine/renderer.js';
import { installCampaignFilm } from '../src/ui/campaignFilm.js';
import { CampaignPictures } from '../src/ui/campaignPictures.js';
import { sceneTrack } from '../src/game/campaign/broadcasts/recordings.js';
import { installFrontHarness } from './uiBatchHelpers.js';

const log = vi.hoisted(() => ({ cast: vi.fn(), release: vi.fn(), prime: vi.fn(), render: vi.fn() }));
vi.mock('../src/engine/render/story/production.js', () => ({
  Production: class {
    constructor() {
      log.cast();
    }
    prime = log.prime;
    release = log.release;
    render = log.render;
  },
}));

it('warms the cast during gameplay, borrows the canvas for the film and restores the field on exit', async () => {
  const dom = installFrontHarness({ bodyQuery: true });
  try {
    const field = document.createElement('div'),
      canvas = document.createElement('canvas');
    field.appendChild(canvas);
    const renderer = { gl: { isContextLost: () => false } } as unknown as ComicRenderer;
    const host = installCampaignFilm(renderer, canvas, async () => {});
    const player = new CampaignPictures(document);
    // The lightweight DOM fixture has no connected tree or sibling traversal.
    Object.defineProperty(player.layer, 'isConnected', { value: true });
    Object.defineProperty(player.layer, 'closest', { value: () => null });
    field.insertBefore = (node) => field.appendChild(node);
    player.preload([{ id: 'ironbloom-01', art: 'ironbloom', commandId: 'ironbloom' }]);
    await host.warm();
    expect(log.prime).toHaveBeenCalledOnce();
    expect(host.render()).toBe(false);
    expect(canvas.parentNode).toBe(field);
    const track = sceneTrack('ironbloom-01');
    expect(host.showing).toBe(false);
    player.show(track, 0, 'ironbloom');
    expect(host.showing).toBe(true);
    expect(host.render()).toBe(true);
    expect(canvas.parentNode).toBe(player.layer);
    expect(player.layer.querySelector('img')).toBeNull();
    const start = vi.fn();
    player.whenFirstReady(start);
    player.clear();
    await host.warm();
    expect(start).not.toHaveBeenCalled();
    expect(host.showing).toBe(false);
    expect(host.render()).toBe(false);
    expect(log.release).toHaveBeenCalledOnce();
    expect(canvas.parentNode).toBe(field);
  } finally {
    dom.restore();
  }
});

it('casts nobody until the campaign models are there, and gives up on the film if they cannot be fetched', async () => {
  const canvas = Object.assign(new EventTarget(), { parentElement: {} }) as unknown as HTMLCanvasElement;
  const warned = vi.spyOn(console, 'warn').mockImplementation(() => {});
  log.cast.mockClear();
  let arrive = () => {};
  const host = installCampaignFilm({} as ComicRenderer, canvas, () => new Promise((resolve) => (arrive = resolve)));
  const warm = host.warm();
  await vi.dynamicImportSettled();
  expect(log.cast).not.toHaveBeenCalled();
  arrive();
  await warm;
  expect(log.cast).toHaveBeenCalledOnce();
  expect(host.available).toBe(true);

  const offline = installCampaignFilm({} as ComicRenderer, canvas, () => Promise.reject(new Error('offline')));
  await offline.warm();
  expect(offline.available).toBe(false);
  expect(log.cast).toHaveBeenCalledOnce();
  expect(warned).toHaveBeenCalledOnce();
  warned.mockRestore();
});
