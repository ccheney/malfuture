import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { CAMPAIGN_CATALOG } from '../src/game/campaign/catalog.js';
import { missionClosingScenes } from '../src/ui/campaignStory.js';
import { sceneTrack } from '../src/game/campaign/broadcasts/recordings.js';
import { CampaignPictures, storyArt, timedPictures } from '../src/ui/campaignPictures.js';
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

test('all 45 missions warm exactly the first pair of their closing cut, including the restored Spire hearing', async () => {
  const missions = Object.values(CAMPAIGN_CATALOG.commands).flatMap((command) => command.missions);
  assert.equal(missions.length, 45);
  for (const mission of missions) {
    for (const replay of [false, true]) {
      const scenes = missionClosingScenes(mission, replay, true);
      assert.ok(
        scenes.every((scene) => scene.commandId === mission.commandId),
        mission.id
      );
      const restored = mission.id === 'aurelia-07' && !replay;
      assert.equal(scenes[0].id, restored ? 'b3-02-aurelia-spire-restored' : mission.id);
      if (restored) assert.ok(scenes.some((s) => s.id === 'b3-06-very-big-car-june'));
      if (mission.index === 8) assert.equal(scenes.at(-1)?.id, 'clinic');
      const { pictures, images, names, layer } = player();
      pictures.preload(scenes);
      const expected = [
        ...new Set(scenes.flatMap((s) => timedPictures(sceneTrack(s.id, s.commandId)).map((f) => f.art))),
      ].slice(0, 2);
      assert.deepEqual(
        names(),
        expected.map((art) => storyArt(art).split('/').at(-1)),
        mission.id
      );
      assert.equal(images.length, 2);
      images[1].decode.resolve();
      images[0].decode.resolve();
      await Promise.resolve();
      assert.equal(layer.children.length, 0);
      pictures.show(sceneTrack(scenes[0].id, scenes[0].commandId), 0, scenes[0].art, scenes[1]?.id, scenes[2]?.id);
      assert.equal(layer.firstElementChild, images[0].element);
      assert.equal(names().filter((name) => name === storyArt(expected[1]).split('/').at(-1)).length, 1);
      pictures.clear();
    }
  }
});

test('a quick victory waits for the correct opening still and leaving the mission cancels the handoff', async () => {
  const shots = [{ id: opening.id, art: 'cover' }];
  for (const cancel of [true, false]) {
    const { pictures, images } = player();
    let starts = 0;
    pictures.preload(shots);
    pictures.show(opening, 0, 'cover');
    pictures.whenFirstReady(() => {
      starts++;
    });
    images[1].decode.resolve();
    await Promise.resolve();
    assert.equal(starts, 0);
    if (cancel) pictures.clear();
    images[0].decode.resolve();
    await Promise.resolve();
    assert.equal(starts, cancel ? 0 : 1);
  }
});

test('recheck a warmed plate after a long mission without loading another image', async () => {
  const { pictures, images } = player();
  pictures.preload([{ id: opening.id, art: 'cover' }]);
  images[0].decode.resolve();
  await Promise.resolve();
  const recheck = Promise.withResolvers<void>();
  images[0].element.decode = () => recheck.promise;
  pictures.show(opening, 0, 'cover');
  let starts = 0;
  pictures.whenFirstReady(() => {
    starts++;
  });
  assert.equal(starts, 0);
  recheck.resolve();
  await Promise.resolve();
  assert.equal(starts, 1);
  assert.equal(pictures.layer.firstElementChild, images[0].element);
  assert.equal(images.length, 3, 'only the next cut was added');
});
