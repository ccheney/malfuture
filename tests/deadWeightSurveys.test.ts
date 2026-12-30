import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { homeMapForVisit } from '../src/game/campaign/content/homeMaps.js';
import { resolveAuthoredCampaignMapSpec } from '../src/game/campaign/content/index.js';
import { OPERATIONS } from '../src/game/campaign/deadWeight/book.js';
import { WAR_VISITS } from '../src/game/campaign/deadWeight/preparations.js';
import type { CampaignMapSpec } from '../src/game/map/campaign/types.js';
import { warHomeMapSpec, warMapSpec } from '../src/game/map/campaign/warMap.js';

function sameSurvey(actual: CampaignMapSpec, expected: CampaignMapSpec) {
  // Check optional keys (including explicit undefined) and serialized field order.
  assert.deepEqual(actual, expected, actual.id);
  assert.equal(JSON.stringify(actual), JSON.stringify(expected), actual.id);
}

test('all 45 operation maps match their original terrain, roads, crossings and deployment sites', () => {
  assert.equal(OPERATIONS.length, 45);
  for (const op of OPERATIONS) {
    const authored = resolveAuthoredCampaignMapSpec(op.id);
    assert.ok(authored, op.id);
    sameSurvey(warMapSpec(op), warMapSpec(op, authored));
  }
}, 60000);

test('all 15 preparation maps retain the exact district for the selected visit', () => {
  assert.equal(WAR_VISITS.length, 15);
  for (const { id } of WAR_VISITS) {
    sameSurvey(warHomeMapSpec(id), warHomeMapSpec(id, homeMapForVisit(id)));
  }
});
