import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { UNITS } from '../src/game/config.js';
import { pursuitTiles } from '../src/game/sim/pursuit.js';

const campaign = { isCampaignMap: true };

test('campaign units keep the chase distance their missions were laid out for', () => {
  const sight = UNITS.scout.sight;
  assert.equal(pursuitTiles(campaign, { type: 'scout', sight }), 12);
  assert.ok(sight > 12, 'they still see further than they chase');
  assert.equal(pursuitTiles(campaign, { type: 'scout', sight: sight + 3 }), 15, 'sight research extends the chase');
});

test('skirmish units chase whatever they can see', () => {
  for (const [type, def] of Object.entries(UNITS)) {
    assert.equal(pursuitTiles({}, { type, sight: def.sight }), def.sight);
  }
});

test('every armed unit has a campaign chase distance', () => {
  for (const [type, def] of Object.entries(UNITS)) {
    if (!def.weapon) continue;
    assert.ok(pursuitTiles(campaign, { type, sight: def.sight }) < def.sight, type);
  }
});
