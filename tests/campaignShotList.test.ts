import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { buildCpuModels } from '../src/assets/models.js';
import type { ModelLibraryLike } from '../src/engine/render/programsAndBuffers.js';
import { StoryCamera } from '../src/engine/render/story/camera.js';
import { Composition } from '../src/engine/render/story/compose.js';
import { direct } from '../src/engine/render/story/direction.js';
import { storyModels } from '../src/engine/render/story/library.js';
import { existingModel } from '../src/engine/render/story/roles.js';
import { OPERATIONS } from '../src/game/campaign/deadWeight/book.js';
import { compileShotList, draftTemplate } from '../tools/campaign/shotList.js';

test('the authoring tool compiles local shot lists without reading mission text or a profile', () => {
  const draft = compileShotList(draftTemplate);
  assert.equal(draft.track.cues[0].text, '');
  const source = {
    set: 'chitin-03',
    shots: [
      { art: 'open', durationMs: 2500 },
      { art: 'radio', speaker: 'Scout', text: 'Contact.', durationMs: 1250 },
      { art: 'close', durationMs: 300 },
    ],
  };
  const { shots, track } = compileShotList(JSON.stringify(source));
  assert.deepEqual(
    shots.map((s) => s.art),
    ['open-C3', 'radio-C3', 'close-C3']
  );
  assert.deepEqual(
    shots.map((s) => s.startMs),
    [0, 2500, 3750]
  );
  assert.deepEqual(track.cues[1], { speaker: 'Scout', text: 'Contact.', startMs: 2500, endMs: 3750 });
  assert.equal(track.durationMs, 4050);
  for (const invalid of [null, {}, { ...source, set: 'chitin-10' }, { ...source, shots: [] }]) {
    assert.throws(() => compileShotList(JSON.stringify(invalid)));
  }
  for (const shot of [
    { durationMs: -1 },
    { durationMs: null },
    { speaker: 2 },
    { text: {} },
    { art: '../file' },
    { art: 'opne' },
  ]) {
    assert.throws(() => compileShotList(JSON.stringify({ ...source, shots: [{ ...source.shots[0], ...shot }] })));
  }
});

test('every authoring preset has geometry, resolves models and freezes the blocking for reduced motion', () => {
  const library = buildCpuModels() as unknown as ModelLibraryLike;
  const extras = storyModels();
  const stage = new Composition(),
    camera = new StoryCamera();
  const seen = new Set<string>();
  for (const { id } of OPERATIONS) {
    const { shots, track } = compileShotList(
      JSON.stringify({
        set: id,
        shots: ['open', 'commit', 'radio', 'signal', 'close'].map((art) => ({ art, durationMs: 2500 })),
      })
    );
    for (const [index, { art, startMs }] of shots.entries()) {
      if (seen.has(art)) continue;
      seen.add(art);
      const sample = (at: number, still: boolean) => {
        stage.sample(track, shots, startMs + at * 2500, still, direct);
        assert.ok(stage.framed && stage.index === index && stage.objects.length, art);
        camera.lookAt(stage.lens, 120, 4, 120);
        camera.setAspect(still ? 390 : 1920, still ? 844 : 1080);
        assert.ok(camera.invViewProj.every(Number.isFinite), art);
        for (const prop of stage.objects) {
          const key = prop.model;
          assert.ok(extras[key] || existingModel(library, key), art + ' missing ' + key);
          assert.ok(
            [prop.sx, prop.sy, prop.sz, prop.x, prop.y, prop.z, prop.glow, prop.pitch, prop.roll, prop.yaw].every(
              Number.isFinite
            ),
            key
          );
        }
        return JSON.stringify([stage.lens, stage.objects, stage.effects, stage.surfaces]);
      };
      sample(0.05, false);
      sample(0.85, false);
      assert.equal(sample(0.08, true), sample(0.81, true), art);
    }
  }
  assert.equal(seen.size, 45 * 5);
});
