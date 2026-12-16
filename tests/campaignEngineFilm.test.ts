import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { buildCpuModels } from '../src/assets/models.js';
import type { ModelLibraryLike } from '../src/engine/render/programsAndBuffers.js';
import { existingModel } from '../src/engine/render/story/roles.js';
import { storyModels } from '../src/engine/render/story/library.js';
import { Composition } from '../src/engine/render/story/compose.js';
import { StoryCamera } from '../src/engine/render/story/camera.js';
import { direct } from '../src/engine/render/story/direction.js';
import { locationKey, loadLocation } from '../src/engine/render/story/locations.js';
import { sceneTrack } from '../src/game/campaign/broadcasts/recordings.js';
import storyboards from '../src/game/campaign/broadcasts/pictureCuts.json';
import plates from '../src/game/campaign/broadcasts/availableStills.json';
import cuts from '../src/game/campaign/broadcasts/sceneCuts.json';
import { CAMPAIGN_COMMAND_ORDER, type CampaignCommandId } from '../src/game/campaign/types.js';
import { timedPictures } from '../src/ui/campaignPictures.js';

test('the in-engine cast and camera cover every recording, including alternate takes and outcomes', () => {
  const shared = buildCpuModels() as unknown as ModelLibraryLike;
  const cast = storyModels();
  for (const [key, model] of Object.entries(cast)) {
    for (const part of Object.values(model.parts)) {
      const { vertices, indices } = part.mesh;
      assert.ok(vertices.length && indices.length && vertices.every(Number.isFinite), key);
      assert.ok(
        indices.every((index) => index < vertices.length / 14),
        key
      );
    }
  }
  const stage = new Composition();
  const camera = new StoryCamera();
  const visited = new Set<string>();
  const resolved = new Set<string>();
  const missing = new Set<string>();
  let performances = 0,
    shotCount = 0;
  for (const [id, scene] of Object.entries(cuts)) {
    for (const voice of Object.keys(scene.recordings)) {
      performances++;
      const track = sceneTrack(id, voice === 'world' ? undefined : (voice as CampaignCommandId));
      const shots = timedPictures(track);
      assert.ok(shots.length, id);
      for (const [i, shot] of shots.entries()) {
        visited.add(shot.art);
        shotCount++;
        const duration = (shots[i + 1]?.startMs ?? track.durationMs) - shot.startMs;
        let firstPose: string | undefined;
        let animated = false;
        for (const u of [0, 0.13, 0.5, 0.86, 0.9999]) {
          stage.sample(track, shots, shot.startMs + duration * u, false, direct);
          assert.ok(stage.framed && stage.index === i, id + ' framing ' + shot.art);
          assert.ok(stage.objects.length || stage.rise !== null || stage.landmark, id + ' empty ' + shot.art);
          if (!animated) {
            const pose = JSON.stringify([stage.lens, stage.rise, stage.objects]);
            firstPose ??= pose;
            animated = pose !== firstPose;
          }
          if (stage.rise === null) {
            camera.lookAt(stage.lens, 192, 4.5, 192);
            camera.setAspect(1600, 900);
            assert.ok(camera.invViewProj.every(Number.isFinite), shot.art);
          }
          for (const obj of stage.objects) {
            if (!resolved.has(obj.model)) {
              if (!cast[obj.model] && !existingModel(shared, obj.model)) missing.add(shot.art + ' ' + obj.model);
              resolved.add(obj.model);
            }
            assert.ok(
              Number.isFinite(
                obj.x + obj.y + obj.z + obj.sx + obj.sy + obj.sz + obj.yaw + obj.pitch + obj.roll + obj.glow
              ),
              shot.art + ' ' + obj.model
            );
            if (obj.color) assert.ok(obj.color.length === 3 && obj.color.every(Number.isFinite), shot.art);
          }
        }
        assert.ok(animated, 'No camera or physical movement in ' + shot.art + ' / ' + voice);
      }
    }
  }
  assert.deepEqual([...missing], []);
  assert.equal(performances, 210);
  const authored = Object.entries(cuts).reduce(
    (total, [id, script]) =>
      total + Object.keys(script.recordings).length * storyboards[id as keyof typeof storyboards].length,
    0
  );
  assert.equal(shotCount, authored);
  assert.deepEqual(visited, new Set(plates));
});

test('every command has three real home sets, and the ship leaves the harbor in world space', () => {
  for (const cmd of CAMPAIGN_COMMAND_ORDER) {
    for (const visit of [1, 2, 3]) {
      const key = locationKey(cmd + '-visit-' + visit, cmd);
      const loc = loadLocation(key, cmd);
      assert.equal(loc.home, true, key);
      assert.ok(
        loc.map.props?.some((p) => p.type === 'campaign_home_' + cmd),
        key
      );
      assert.deepEqual(loc.city.teams, [{ id: 0, faction: cmd }], key + ' civic signage');
      assert.deepEqual(loc.city.units, []);
      assert.deepEqual(loc.city.buildings, []);
    }
  }
  const track = sceneTrack('of-02-municipal-pool');
  const shots = timedPictures(track);
  const launch = shots.findIndex((s) => s.art === 'w-launch');
  const at = shots[launch].startMs;
  const duration = shots[launch + 1].startMs - at;
  const stage = new Composition();
  const y = (u: number, reduced = false) => {
    stage.sample(track, shots, at + u * duration, reduced, direct);
    return stage.objects.find((p) => p.model === 'orbital_starship')!.y;
  };
  assert.ok(y(0.88) > y(0.11) + 5);
  assert.equal(y(0.1, true), y(0.9, true));
});
