import assert from 'node:assert/strict';
import { RTSCamera } from '../src/engine/camera.js';
import { homeView } from '../src/game/campaign/runtime/homeView.js';
import { towerNames } from '../src/assets/environment/skyline.js';
import { PROP_SIGNAGE_MOUNTS } from '../src/engine/render/signagePass.js';
import { test } from 'vite-plus/test';
import { DISTRICT_KIT, districtModelId } from '../src/assets/campaign/districtKit.js';
import { createDistrictModels } from '../src/assets/campaign/districtModels.js';
import { installDistrictLibrary } from '../src/assets/campaign/districtLibrary.js';
import type { ModelMap } from '../src/assets/models.js';
import { chapterPlans, homePlans, localModelId } from '../src/game/map/campaign/districtPlans.js';
import { createHomeWorks } from '../src/assets/campaign/homeWorks.js';
import { homeMapForVisit } from '../src/game/campaign/content/homeMaps.js';
import {
  ALL_AUTHORED_CAMPAIGN_MISSION_IDS,
  loadAuthoredCampaignMissionMap,
} from '../src/game/campaign/content/index.js';
import { CAMPAIGN_COMMAND_ORDER, type CampaignCommandId, type CampaignMissionId } from '../src/game/campaign/types.js';
import { loadCampaignMap } from '../src/game/map/campaign/index.js';
import { MISSION_LANDMARKS } from '../src/game/map/campaign/landmarks.js';
import { isWalkBlockingProp } from '../src/game/map/propPlacement.js';

test('every story landmark is a real mesh with valid indices and independent materials', () => {
  const sites = createDistrictModels(),
    works = createHomeWorks();
  for (const key of Object.keys(DISTRICT_KIT)) {
    assert.ok(sites[districtModelId(key)], key);
    assert.equal(isWalkBlockingProp(districtModelId(key)), false);
  }
  for (const [name, model] of Object.entries({ ...sites, ...works })) {
    const mesh = model.mesh!;
    assert.ok(mesh.triangleCount > 0 && mesh.triangleCount < 4000, name);
    assert.ok(mesh.vertices.every(Number.isFinite), name);
    assert.ok(
      mesh.indices.every((i) => i < mesh.vertexCount),
      name
    );
    assert.ok(
      mesh.vertices.some((v, i) => i % 14 === 11 && v > 0),
      name
    );
  }
});
// Playable prop counts in the pre-expansion atlas at 425fea84. Horizon scenery
// never contributes to the counts or to the minimum architectural density.
const atlas: Record<CampaignCommandId, number[]> = {
  ironbloom: [159, 213, 294, 421, 379, 402, 435, 445, 440],
  glassbone: [155, 269, 437, 350, 425, 268, 482, 285, 379],
  chitin: [160, 245, 391, 391, 378, 355, 398, 438, 346],
  aurelia: [200, 245, 377, 366, 446, 453, 423, 444, 383],
  rustborn: [148, 290, 338, 362, 410, 497, 461, 470, 426],
};
const originalArea: Record<CampaignCommandId, number> = {
  ironbloom: 48 * 44,
  glassbone: 40 * 65,
  chitin: 55 * 55,
  aurelia: 60 * 45,
  rustborn: 65 * 45,
};

test('local scenery keys resolve and each faction has a stepped skyline', () => {
  const library: ModelMap = {};
  installDistrictLibrary(library);
  for (const [key, model] of Object.entries(library)) {
    const mesh = model.mesh!;
    assert.ok(mesh.triangleCount > 0 && mesh.triangleCount < 4000, key);
    assert.ok(mesh.vertices.every(Number.isFinite) && mesh.indices.every((i) => i < mesh.vertexCount), key);
  }
  for (const faction of CAMPAIGN_COMMAND_ORDER) {
    const plan = homePlans[faction];
    for (const key of [...plan.skyline, ...plan.street, ...plan.arrival.map((a) => a[0]), ...Object.keys(plan.sizes)])
      if (!key.startsWith('@')) assert.ok(library[localModelId(faction, true, key)], key);
    for (const [suffix, min] of [
      ['crown', 26],
      ['tower', 17],
      ['block', 10],
      ['gallery', 10],
    ] as const) {
      const name = 'campaign_tower_' + faction + '_' + suffix;
      const verts = library[name].mesh!.vertices;
      let height = 0;
      for (let i = 1; i < verts.length; i += 14) height = Math.max(height, verts[i]);
      assert.ok(height >= min, name);
    }
  }
});

function checkChapter(map: ReturnType<typeof loadAuthoredCampaignMissionMap>, id: CampaignMissionId) {
  const faction = id.split('-')[0] as CampaignCommandId;
  assert.equal(homeView(map), undefined);
  const props = map.props.filter((p) => p.stage === 'campaign_cell');
  assert.ok(
    props.some((p) => towerNames.has(p.type)),
    id
  );
  assert.ok(new Set(props.filter((p) => PROP_SIGNAGE_MOUNTS[p.type]).map((p) => p.type)).size >= 8, id);
  const towers = props.filter((p) => p.type.startsWith('campaign_tower_' + faction + '_'));
  assert.ok(towers.length >= 20, id);
  assert.ok(new Set(towers.map((p) => p.type)).size >= 9, id);
  assert.ok(
    towers.some((p) => p.type.endsWith('_crown') || p.type.endsWith('_tower')),
    id
  );
  assert.ok(
    towers.every((p) => !map.walkGrid[p.tz! * map.size + p.tx!]),
    id
  );
  assert.ok(props.length >= atlas[faction][Number(id.slice(-2)) - 1] * 10, id);
  assert.equal(new Set(map.props.map((p) => p.id)).size, map.props.length, id);
  const plan = chapterPlans[id];
  assert.equal(Object.keys(plan.sites).length, 25, id);
  const present = new Set(props.map((p) => p.type));
  for (const key of Object.values(plan.sites).flat()) {
    if (!key.startsWith('@')) assert.ok(present.has(localModelId(faction, false, key)), id + ' ' + key);
  }
}

test('all 45 operations put the right landmarks within sight of the objective without covering the point', () => {
  for (const id of ALL_AUTHORED_CAMPAIGN_MISSION_IDS) {
    const map = loadAuthoredCampaignMissionMap(id);
    checkChapter(map, id);
    const sites = map.props.filter((p) => p.type.startsWith('campaign_site_'));
    for (const [coord, key] of MISSION_LANDMARKS[id]) {
      const { tx, tz } = map.campaign.cells[coord].center;
      const matches = sites.some(
        (p) =>
          p.type === districtModelId(key) &&
          Math.hypot(tx - p.tx!, tz - p.tz!) <= 10 &&
          Math.hypot(tx - p.tx!, tz - p.tz!) >= 3.6
      );
      assert.ok(matches, id + ' ' + coord + ' ' + key);
    }
    const faction = id.split('-')[0] as CampaignCommandId;
    assert.ok(!map.props.some((p) => p.type === 'campaign_home_' + faction), id);
    const yard = map.campaign.starterBase;
    if (yard) {
      const chapter = chapterPlans[id];
      const landmark = localModelId(faction, false, chapter.yardLandmark ?? chapter.lots[0]);
      assert.ok(
        map.props.some(
          (p) => p.type === landmark && Math.max(Math.abs(p.tx! - yard.anchorTx), Math.abs(p.tz! - yard.anchorTz)) <= 19
        ),
        id + ' ' + landmark
      );
    }
  }
}, 30000);
test('the entrance and roof of each headquarters fit the opening view, well above the skyline', () => {
  const works = createHomeWorks();
  for (const command of CAMPAIGN_COMMAND_ORDER) {
    const map = loadCampaignMap(homeMapForVisit(`${command}-visit-1`));
    const pose = homeView(map)!;
    const cam = new RTSCamera({
      targetX: pose.x,
      targetZ: pose.z,
      height: pose.height,
      maxHeight: 185,
      yawDeg: (pose.yaw * 180) / Math.PI,
    });
    const key = 'campaign_home_' + command;
    const main = map.props.find((p) => p.type === key)!;
    const v = works[key].mesh!.vertices;
    const mult = main.scale * 1.2,
      cos = Math.cos(main.yaw),
      sin = Math.sin(main.yaw);
    let peak = 0;
    for (let i = 0; i < v.length; i += 14) {
      const x = main.x + mult * (v[i] * cos + v[i + 2] * sin);
      const y = main.y + mult * v[i + 1] * 1.18;
      const z = main.z + mult * (v[i + 2] * cos - v[i] * sin);
      const point = cam.worldToScreen(x, y, z, 1600, 900);
      assert.ok(point?.visible && point.y > 30 && point.y < 800, key);
      peak = Math.max(peak, y - main.y);
    }
    assert.ok(peak > 65, key);
    assert.ok(main.scale >= 2.32, key);
  }
});

test('all fifteen outings open onto their own court with a different street plan each visit', () => {
  for (const faction of CAMPAIGN_COMMAND_ORDER) {
    const plans = new Set<string>();
    for (const n of [1, 2, 3] as const) {
      const spec = homeMapForVisit(`${faction}-visit-${n}`);
      const map = loadCampaignMap(spec, { seed: 431, strict: true });
      const types = map.props.filter((p) => p.stage === 'campaign_cell').map((p) => p.type);
      assert.ok(spec.footprint.widthTiles * spec.footprint.heightTiles >= 10 * originalArea[faction], spec.id);
      const towers = types.filter((t) => t.startsWith('campaign_tower_' + faction + '_'));
      assert.ok(towers.length >= 100, spec.id);
      assert.ok(new Set(towers).size >= 15, spec.id);
      assert.ok(types.filter((t) => towerNames.has(t)).length >= 10, spec.id);
      for (const key of Object.values(homePlans[faction].visits[n]).flat())
        assert.ok(types.includes(localModelId(faction, true, key)), spec.id + ' ' + key);
      for (const piece of ['home', 'wing', 'court'])
        assert.ok(types.includes('campaign_' + piece + '_' + faction), spec.id);
      for (const sp of map.campaign.factionSpawns) assert.equal(map.walkGrid[sp.tz * map.size + sp.tx], 1);
      plans.add(types.filter((t) => t.startsWith('campaign_site_')).join(' '));
      if (faction === 'rustborn') assert.equal(types.includes('campaign_home_alligator'), n === 1);
    }
    assert.equal(plans.size, 3, faction);
  }
}, 20000);
