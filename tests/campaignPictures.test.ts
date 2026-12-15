import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { sceneTrack } from '../src/game/campaign/broadcasts/recordings.js';
import { CampaignPictures, timedPictures } from '../src/ui/campaignPictures.js';
import { createFakeElement } from './testDom.js';

function player() {
  const images: { element: HTMLImageElement; decode: PromiseWithResolvers<void> }[] = [];
  const pictures = new CampaignPictures({
    createElement(tag: string) {
      const element = createFakeElement(tag);
      if (tag === 'img') {
        const decode = Promise.withResolvers<void>();
        element.decode = () => decode.promise;
        images.push({ element: element as unknown as HTMLImageElement, decode });
      }
      return element;
    },
  } as unknown as Document);
  const names = () => images.map(({ element }) => element.src.split('/').at(-1));
  return { pictures, images, names, layer: pictures.layer };
}

const opening = sceneTrack('of-01-red-bathing-cap');
const frames = timedPictures(opening);

test('prepare the next two shots and dissolve only when the requested image is decoded', async () => {
  const { pictures, images, names, layer } = player();
  pictures.show(opening, 0, 'cover');
  assert.deepEqual(names(), ['nine-platform.jpg', 'nine-running.jpg', 'nine-hood.jpg']);
  images[2].decode.resolve();
  images[0].decode.resolve();
  await Promise.resolve();
  assert.equal(layer.lastElementChild, images[0].element);
  pictures.show(opening, frames[1].startMs, 'cover');
  assert.equal(layer.lastElementChild, images[0].element);
  images[1].decode.resolve();
  await Promise.resolve();
  assert.equal(layer.firstElementChild, images[0].element);
  assert.equal(layer.lastElementChild, images[1].element);
  assert.ok(images[1].element.classList.contains('cb-art-enter'));
  pictures.show(opening, frames[2].startMs, 'cover');
  assert.equal(layer.lastElementChild, images[2].element);
  assert.equal(layer.children.length, 2);
  assert.equal(images.length, 5);
});

test('failed, skipped and disposed decodes cannot replace the last good shot', async () => {
  const { pictures, images, layer } = player();
  pictures.show(opening, 0, 'cover');
  images[0].decode.resolve();
  await Promise.resolve();
  pictures.show(opening, frames[1].startMs, 'cover');
  images[1].decode.reject(new Error('offline'));
  await Promise.resolve();
  assert.equal(layer.lastElementChild, images[0].element);
  pictures.show(opening, frames[2].startMs, 'cover');
  pictures.show(opening, frames[3].startMs, 'cover');
  images[2].decode.resolve();
  await Promise.resolve();
  assert.equal(layer.lastElementChild, images[0].element);
  pictures.clear();
  images[3].decode.resolve();
  await Promise.resolve();
  assert.equal(layer.children.length, 0);
});

test('look ahead across a one-shot scene and use the very same decoded element at the boundary', async () => {
  const { pictures, images, names, layer } = player();
  const next = sceneTrack('of-06-intact-vesper-two-notes');
  const following = 'b1-01-ticket-booth';
  pictures.show(opening, opening.durationMs - 1, 'cover', next.id, following);
  assert.deepEqual(names(), ['nine-long-way.jpg', 'of-06-intact-vesper-two-notes.jpg', 'pentad-night.jpg']);
  images[1].decode.resolve();
  await Promise.resolve();
  pictures.show(next, 0, 'cover', following);
  assert.equal(layer.lastElementChild, images[1].element);
  assert.equal(images.length, 4);
});
