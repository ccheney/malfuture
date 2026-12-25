import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import {
  buildCampaignScenery,
  buildCpuModels,
  createCampaignScenery,
  createModelLibrary,
  type CpuMesh,
} from '../src/assets/models.js';
import { isCampaignSurfaceMap } from '../src/engine/render/livingSurface.js';
import { composeNeighborhoods } from '../src/engine/render/neighborhoods.js';
import type { RenderMapLike } from '../src/engine/render/programsAndBuffers.js';
import { ComicRenderer } from '../src/engine/renderer.js';
import { Production } from '../src/engine/render/story/production.js';
import { MAPS } from '../src/game/config.js';
import { homeMapForVisit } from '../src/game/campaign/content/homeMaps.js';
import { generateCampaignMap, generateMap } from '../src/game/mapGen.js';

const scenery = buildCampaignScenery();
const library = buildCpuModels({ campaign: false });
const skirmish: Record<string, unknown> = { ...library.props, ...library.scenery, ...library.expansion };

test('campaign scenery: the library and the scenery left out of it add up to the whole, in the same order', () => {
  const upload = (_gl: null, mesh: CpuMesh) => mesh;
  const whole = createModelLibrary(null, upload);
  const split = createModelLibrary(null, upload, { campaign: false });
  const later = createCampaignScenery(null, upload);
  assert.ok(Object.keys(later).length > 500);
  assert.deepEqual([...Object.keys(split.props), ...Object.keys(later)], Object.keys(whole.props));
  for (const [id, model] of Object.entries(later)) {
    assert.deepEqual(model.mesh?.vertices, whole.props[id].mesh?.vertices, id);
    assert.equal(model.lotRadius, whole.props[id].lotRadius, id);
  }
  assert.deepEqual(Object.keys(split.features), Object.keys(whole.features));
});

test('campaign scenery: no skirmish map needs any of it', () => {
  for (const id of Object.keys(MAPS)) {
    const map = generateMap(id) as unknown as RenderMapLike;
    assert.equal(isCampaignSurfaceMap(map), false, id);
    for (const prop of [...map.props!, ...composeNeighborhoods(map, library.props)]) {
      assert.ok(prop.type in skirmish && !(prop.type in scenery), `${id} places ${prop.type}`);
    }
  }
});

test('campaign scenery: a campaign map loads it once, before anything else reads the library', () => {
  const street = generateCampaignMap('campaign_narrow_street');
  const home = generateCampaignMap(homeMapForVisit('ironbloom-visit-1'));
  assert.ok([street, home].some((map) => map.props.some((prop) => prop.type in scenery)));
  const { initMap, loadCampaignScenery } = ComicRenderer.prototype;
  for (const map of [street, home]) {
    const ctx = { loadCampaignScenery: () => assert.fail('asked for the scenery') };
    assert.throws(
      () => initMap.call(ctx as unknown as ComicRenderer, map as unknown as RenderMapLike),
      /asked for the scenery/
    );
  }

  let builds = 0;
  const props: Record<string, unknown> = { rockCrag: {} };
  const ctx = {
    modelLibrary: { props },
    _contextLost: true,
    _campaignScenery: () => {
      builds++;
      return { tower: { parts: { body: { mesh: { vao: {} } } } } };
    },
  };
  loadCampaignScenery.call(ctx as unknown as ComicRenderer);
  assert.equal(builds, 0, 'a lost context cannot take uploads');
  ctx._contextLost = false;
  loadCampaignScenery.call(ctx as unknown as ComicRenderer);
  loadCampaignScenery.call(ctx as unknown as ComicRenderer);
  assert.equal(builds, 1);
  assert.deepEqual(Object.keys(props), ['rockCrag', 'tower']);
  assert.ok(Array.isArray((props.tower as { parts: unknown }).parts), 'its parts are ready to draw');
});

test('campaign scenery: a film asks for it before choosing its cast', () => {
  let asked = 0;
  new Production({ gl: null, modelLibrary: {}, loadCampaignScenery: () => asked++ } as unknown as ComicRenderer);
  assert.equal(asked, 1);
});
