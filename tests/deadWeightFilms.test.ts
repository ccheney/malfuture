import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { buildCpuModels } from '../src/assets/models.js';
import type { ModelLibraryLike } from '../src/engine/render/programsAndBuffers.js';
import { StoryCamera } from '../src/engine/render/story/camera.js';
import { Composition } from '../src/engine/render/story/compose.js';
import { direct } from '../src/engine/render/story/direction.js';
import { storyModels } from '../src/engine/render/story/library.js';
import { existingModel } from '../src/engine/render/story/roles.js';
import { OPERATIONS, type Plan } from '../src/game/campaign/deadWeight/book.js';
import { warFilmScript, warFilmTimeline } from '../src/ui/deadWeightFilms.js';

function flags(plan: Plan, rescued: boolean) {
  const flags: Record<string, string | boolean> = {
    'dw:plan:I4': plan,
    'dw:plan:G7': plan,
    'dw:result:I2:call': rescued,
  };
  for (const key of [
    'I1:press',
    'I5:shelter',
    'I8:venn',
    'G4:gun',
    'C6:titan',
    'R5:garage',
    'A8:engines',
    'A6:catch',
    'A1:pier',
  ]) {
    flags['dw:result:' + key] = rescued;
  }
  return flags;
}
function* films() {
  for (const { id } of OPERATIONS) {
    for (const phase of ['opening', 'aftermath'] as const) {
      for (const plan of ['A', 'B'] as const) {
        for (const saved of [true, false]) {
          const reel = warFilmTimeline({ id, phase, plan, flags: flags(plan, saved) });
          assert.ok(reel, id + ' ' + phase);
          yield reel;
        }
      }
    }
  }
}

test('five factions witness one attack and own distinct decisions, broadcasts and endings', () => {
  const witnesses = new Set<string>(),
    endings = new Set<string>();
  const actors = new Map<string, string>(),
    takes = new Map<string, string>();
  for (const { op, beats, shots, track } of films()) {
    assert.equal(shots.length, beats.length);
    assert.equal(track.cues.length, beats.length);
    let elapsed = 0;
    for (const [i, beat] of beats.entries()) {
      const cue = track.cues[i];
      assert.ok(beat.text && beat.place && beat.title && beat.durationMs >= 1900);
      assert.equal(shots[i].startMs, elapsed);
      assert.equal(cue.startMs, elapsed);
      elapsed += beat.durationMs;
      assert.equal(cue.endMs, elapsed);
      const line = cue.speaker + '\n' + cue.text;
      assert.equal(actors.get(beat.id) ?? line, line, beat.id + ' has two readings');
      assert.equal(takes.get(line) ?? beat.id, beat.id, beat.id + ' repeats a performance');
      actors.set(beat.id, line);
      takes.set(line, beat.id);
      assert.doesNotMatch(line, /\bbells?\b/i);
      if (beat.shot.startsWith('witness-')) witnesses.add(beat.id);
      if (beat.shot.startsWith('end-')) endings.add(beat.title);
    }
    assert.equal(track.durationMs, elapsed);
    if (track.id.endsWith('opening')) {
      assert.ok(shots.some((shot) => shot.art === 'commit-' + op.code));
      if (op.index === 1) assert.equal(shots[9]?.art, 'witness-' + op.code[0]);
      if (op.index === 5) assert.equal(shots[4]?.art, 'record-' + op.code[0]);
      if (op.index === 7) assert.equal(shots[4]?.art, 'runway-' + op.code[0]);
    }
  }
  assert.equal(witnesses.size, 5);
  assert.equal(endings.size, 10);
  assert.equal([...actors.values()].filter((v) => !v.startsWith('\n')).length, 253);
  assert.equal(actors.size, 256);
});

test('edits respect recordings, translations, replays, outcomes and completed transmissions', () => {
  const input = { id: 'I8', phase: 'aftermath', flags: flags('B', true) } as const;
  const saved = warFilmScript(input);
  assert.equal(saved[0].shot, 'radio-I8-saved');
  assert.deepEqual(warFilmScript({ ...input, heard: saved[0].id }), saved.slice(1));
  const killed = warFilmScript({ ...input, flags: flags('B', false) });
  assert.ok(killed.some((b) => b.shot === 'cab-burn') && saved.some((b) => b.shot === 'cab'));
  const damaged = warFilmScript({ id: 'I5', phase: 'broadcast', flags: input.flags });
  assert.equal(damaged[0].shot, 'crossing-wreck');
  assert.match(damaged[3].text, /Vitrix/);
  assert.match(warFilmScript({ id: 'G7', phase: 'broadcast' })[0].text, /Singularity Core/);
  const radio = { id: 'I2', phase: 'aftermath', flags: flags('A', true) } as const;
  assert.ok(warFilmScript(radio).some((cue) => cue.id === 'dw-dead-line'));
  assert.ok(!warFilmScript({ ...radio, heard: 'dw-dead-line' }).some((cue) => cue.id === 'dw-dead-line'));
  assert.ok(!warFilmScript({ ...radio, flags: {} }).some((cue) => cue.id === 'dw-dead-line'));
  const open = { id: 'C1', phase: 'opening', shared: false } as const;
  const normal = warFilmScript(open);
  assert.equal(normal[0].shot, 'witness-C');
  const localized = warFilmScript({
    ...open,
    translate: () => ({ speaker: '声', text: '脈。' }),
    durationMs: () => 8270,
  });
  assert.equal(localized[0].durationMs, 8610);
  assert.equal(localized[0].text, '脈。');
  assert.deepEqual(
    normal.map((b) => b.id),
    localized.map((b) => b.id)
  );
  assert.deepEqual(warFilmScript({ ...open, durationMs: () => NaN }), normal);
  assert.equal(warFilmTimeline({ ...open, id: 'absent' }), null);
});

test('every camera cut has geometry, resolves models and freezes the blocking for reduced motion', () => {
  const library = buildCpuModels() as unknown as ModelLibraryLike;
  const extras = storyModels();
  const stage = new Composition(),
    camera = new StoryCamera();
  const seen = new Set<string>();
  for (const { shots, beats, track } of films()) {
    for (const [index, { art, startMs }] of shots.entries()) {
      if (seen.has(art)) continue;
      seen.add(art);
      const sample = (at: number, still: boolean) => {
        stage.sample(track, shots, startMs + at * beats[index].durationMs, still, direct);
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
  assert.ok(seen.size >= 252);
});
