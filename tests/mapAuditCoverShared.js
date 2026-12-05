import assert from 'node:assert/strict';
import { MAP_CATALOG } from '../src/game/config.js';
import { COVER_FIELD_FAIRNESS_TOLERANCE } from '../src/game/map/coverFields.js';

// Shared cover field audit rows (#112) for the mapAuditCoverFields suites

export const PRESETS = MAP_CATALOG.filter((m) => m.id !== 'procedural');
export const COVER_HOST_KITS = new Set([
  'megastructure_remnant',
  'shanty_settlement',
  'quarry_crusher_pit',
  'sign_boneyard_lot',
]);

// The 24 curated procedural configs of the map audit sweep
export const PROCEDURAL_SWEEP = [
  { players: 2, theme: 'megacity', resources: 'standard', urbanDensity: 'standard', waterLevel: 'rivers', seed: 1001 },
  { players: 2, theme: 'wasteland', resources: 'standard', urbanDensity: 'standard', waterLevel: 'dry', seed: 1002 },
  { players: 2, theme: 'acid_marsh', resources: 'rich', urbanDensity: 'standard', waterLevel: 'islands', seed: 1003 },
  { players: 2, theme: 'voltaic_caldera', resources: 'scarce', urbanDensity: 'sparse', waterLevel: 'dry', seed: 1004 },
  { players: 2, theme: 'megacity', resources: 'abundant', urbanDensity: 'dense', waterLevel: 'rivers', seed: 1005 },
  { players: 2, theme: 'wasteland', resources: 'standard', urbanDensity: 'standard', waterLevel: 'rivers', seed: 1006 },
  { players: 3, theme: 'megacity', resources: 'standard', urbanDensity: 'standard', waterLevel: 'rivers', seed: 2001 },
  { players: 3, theme: 'wasteland', resources: 'scarce', urbanDensity: 'sparse', waterLevel: 'dry', seed: 2002 },
  { players: 3, theme: 'acid_marsh', resources: 'rich', urbanDensity: 'standard', waterLevel: 'islands', seed: 2003 },
  {
    players: 3,
    theme: 'voltaic_caldera',
    resources: 'standard',
    urbanDensity: 'dense',
    waterLevel: 'rivers',
    seed: 2004,
  },
  { players: 3, theme: 'megacity', resources: 'abundant', urbanDensity: 'dense', waterLevel: 'islands', seed: 2005 },
  { players: 3, theme: 'acid_marsh', resources: 'standard', urbanDensity: 'standard', waterLevel: 'dry', seed: 2006 },
  { players: 4, theme: 'megacity', resources: 'standard', urbanDensity: 'standard', waterLevel: 'rivers', seed: 3001 },
  { players: 4, theme: 'wasteland', resources: 'rich', urbanDensity: 'dense', waterLevel: 'dry', seed: 3002 },
  {
    players: 4,
    theme: 'acid_marsh',
    resources: 'standard',
    urbanDensity: 'standard',
    waterLevel: 'islands',
    seed: 3003,
  },
  {
    players: 4,
    theme: 'voltaic_caldera',
    resources: 'abundant',
    urbanDensity: 'standard',
    waterLevel: 'rivers',
    seed: 3004,
  },
  { players: 4, theme: 'megacity', resources: 'scarce', urbanDensity: 'sparse', waterLevel: 'dry', seed: 3005 },
  { players: 4, theme: 'wasteland', resources: 'standard', urbanDensity: 'standard', waterLevel: 'rivers', seed: 3006 },
  { players: 6, theme: 'megacity', resources: 'standard', urbanDensity: 'dense', waterLevel: 'rivers', seed: 4001 },
  { players: 6, theme: 'wasteland', resources: 'abundant', urbanDensity: 'standard', waterLevel: 'dry', seed: 4002 },
  { players: 6, theme: 'acid_marsh', resources: 'rich', urbanDensity: 'standard', waterLevel: 'islands', seed: 4003 },
  {
    players: 6,
    theme: 'voltaic_caldera',
    resources: 'standard',
    urbanDensity: 'dense',
    waterLevel: 'rivers',
    seed: 4004,
  },
  { players: 6, theme: 'megacity', resources: 'standard', urbanDensity: 'sparse', waterLevel: 'rivers', seed: 4005 },
  { players: 6, theme: 'acid_marsh', resources: 'abundant', urbanDensity: 'standard', waterLevel: 'dry', seed: 4006 },
];

export function assertCoverRows(label, map, report, requireField) {
  if (requireField) {
    assert.ok(report.coverFieldsCount >= 1, `${label}: expected at least one cover field`);
  }
  assert.equal(report.coverFieldsWithin18TilesCount, 0, `${label}: cover field within 18 tiles of a spawn`);
  assert.equal(report.coverFieldsRuleOverlapCount, 0, `${label}: cover field on a rule or hazard site`);
  if (report.coverFieldsCount > 0) {
    assert.ok(
      report.coverFieldsWalkSpread <= COVER_FIELD_FAIRNESS_TOLERANCE + 1e-9,
      `${label}: nearest-field walk spread ${report.coverFieldsWalkSpread} (${report.coverFieldsNearestWalkPerSpawn.join(', ')})`
    );
  }
  for (const cf of map.coverFields || []) {
    assert.ok(COVER_HOST_KITS.has(cf.kitId), `${label}: unexpected cover host kit ${cf.kitId}`);
    const site = (map.sceneSites || []).find((s) => s.id === cf.siteId);
    assert.ok(site && !site.rule && !site.hazardKind, `${label}: cover host site must carry no rule or hazard`);
    assert.equal(site.coverRadius, 6.5);
    assert.equal(cf.radius, 6.5);
    assert.equal(cf.damageMult, 0.78);
  }
}
