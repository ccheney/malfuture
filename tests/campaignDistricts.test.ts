import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { DISTRICT_KIT, districtModelId } from '../src/assets/campaign/districtKit.js';
import { createDistrictModels } from '../src/assets/campaign/districtModels.js';
import { createHomeWorks } from '../src/assets/campaign/homeWorks.js';
import { homeMapForVisit } from '../src/game/campaign/content/homeMaps.js';
import {
  ALL_AUTHORED_CAMPAIGN_MISSION_IDS,
  loadAuthoredCampaignMissionMap,
} from '../src/game/campaign/content/index.js';
import { CAMPAIGN_COMMAND_ORDER } from '../src/game/campaign/types.js';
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
test('all 45 operations put the right landmarks within sight of the objective without covering the point', () => {
  for (const id of ALL_AUTHORED_CAMPAIGN_MISSION_IDS) {
    const map = loadAuthoredCampaignMissionMap(id);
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
    if (map.campaign.starterBase)
      assert.ok(
        map.props.some((p) => p.type === 'campaign_home_' + id.split('-')[0]),
        id
      );
  }
}, 30000);
test('all fifteen outings open onto their own court with a different street plan each visit', () => {
  for (const faction of CAMPAIGN_COMMAND_ORDER) {
    const plans = new Set<string>();
    for (const n of [1, 2, 3] as const) {
      const spec = homeMapForVisit(`${faction}-visit-${n}`);
      const map = loadCampaignMap(spec, { seed: 431, strict: true });
      const types = map.props.filter((p) => p.stage === 'campaign_cell').map((p) => p.type);
      for (const piece of ['home', 'wing', 'court'])
        assert.ok(types.includes('campaign_' + piece + '_' + faction), spec.id);
      for (const sp of map.campaign.factionSpawns) assert.equal(map.walkGrid[sp.tz * map.size + sp.tx], 1);
      plans.add(types.filter((t) => t.startsWith('campaign_site_')).join(' '));
      if (faction === 'rustborn') assert.equal(types.includes('campaign_home_alligator'), n === 1);
    }
    assert.equal(plans.size, 3, faction);
  }
}, 20000);
