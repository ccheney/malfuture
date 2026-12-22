import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { campaignScreens } from '../src/assets/campaign/liveSigns.js';
import { installDistrictLibrary } from '../src/assets/campaign/districtLibrary.js';
import { createHomeWorks } from '../src/assets/campaign/homeWorks.js';
import { extractSignageStateFromSim, HtmlSignageAtlas } from '../src/engine/htmlSignageAtlas.js';
import { collectVisibleSignageQuads } from '../src/engine/render/signagePass.js';
import { homeMapForVisit } from '../src/game/campaign/content/homeMaps.js';
import { CAMPAIGN_COMMAND_ORDER } from '../src/game/campaign/types.js';

test('campaign signs share the live atlas and follow the mesh transform even when rotating ads are enabled', () => {
  const models = createHomeWorks();
  installDistrictLibrary(models);
  for (const command of CAMPAIGN_COMMAND_ORDER) {
    const hall = 'campaign_home_' + command;
    const screens = Object.keys(campaignScreens).filter(
      (id) => id === hall || id.startsWith('campaign_tower_' + command + '_')
    );
    assert.ok(screens.includes(hall) && screens.length >= 9, command);
    for (const type of screens) {
      const mount = campaignScreens[type][0];
      assert.ok(models[type].mesh, type);
      const prop = { type, x: 94, y: 1, z: 108, yaw: Math.PI / 2, scale: 1.5 };
      const options = { staticProps: [prop], camTargetX: 94, camTargetZ: 108, ignoreFog: true, corpAtlasEnabled: true };
      const quads = collectVisibleSignageQuads(options);
      assert.equal(quads.length, 1, type);
      const [q] = quads;
      assert.equal(q.atlas, 'live', type);
      if (type === hall) assert.equal(q.slotIndex, 2);
      assert.ok(Math.abs(q.cx - (94 + 1.8 * mount.z)) < 1e-5, type);
      assert.ok(Math.abs(q.cz - (108 - 1.8 * mount.x)) < 1e-5, type);
      assert.ok(Math.abs(q.cy - (1 + 1.8 * 1.18 * mount.y)) < 1e-5, type);
      assert.equal(collectVisibleSignageQuads({ ...options, hiddenProps: new Set([prop]) }).length, 0);
    }
  }
});

test('the civic display names the home and its faction in both city styles', () => {
  const atlas = Object.create(HtmlSignageAtlas.prototype) as HtmlSignageAtlas;
  atlas.getActiveHeroSlots = () => [];
  Object.assign(atlas, { _economyHistory: [], _persistedCallsigns: {} });
  for (const faction of CAMPAIGN_COMMAND_ORDER) {
    const spec = homeMapForVisit(`${faction}-visit-1`);
    const state = extractSignageStateFromSim({ map: { campaign: { spec } }, teams: [{ faction }], localTeam: 0 });
    for (const solarpunk of [false, true]) {
      const civic = atlas._buildTileDescriptors({ ...state, solarpunk })[2];
      assert.equal(civic.kicker, spec.title.toUpperCase());
      assert.ok(civic.title.toLowerCase().includes(faction));
    }
  }
  assert.equal(extractSignageStateFromSim(null).homeTitle, undefined);
});
