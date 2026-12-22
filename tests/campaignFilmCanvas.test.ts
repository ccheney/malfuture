import { expect, it, vi } from 'vitest';
import type { ComicRenderer } from '../src/engine/renderer.js';
import { installCampaignFilm } from '../src/ui/campaignFilm.js';
import { CampaignPictures } from '../src/ui/campaignPictures.js';
import { sceneTrack } from '../src/game/campaign/broadcasts/recordings.js';
import { installFrontHarness } from './uiBatchHelpers.js';

const log = vi.hoisted(() => ({ release: vi.fn(), prime: vi.fn(), render: vi.fn() }));
vi.mock('../src/engine/render/story/production.js', () => ({
  Production: class {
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
    const host = installCampaignFilm({ gl: { isContextLost: () => false } } as unknown as ComicRenderer, canvas);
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
    player.show(track, 0, 'ironbloom');
    expect(host.render()).toBe(true);
    expect(canvas.parentNode).toBe(player.layer);
    expect(player.layer.querySelector('img')).toBeNull();
    const start = vi.fn();
    player.whenFirstReady(start);
    player.clear();
    await host.warm();
    expect(start).not.toHaveBeenCalled();
    expect(host.render()).toBe(false);
    expect(log.release).toHaveBeenCalledOnce();
    expect(canvas.parentNode).toBe(field);
  } finally {
    dom.restore();
  }
});
