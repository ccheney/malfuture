import assert from 'node:assert/strict';
import { COVER_FIELD_FAIRNESS_TOLERANCE } from '../src/game/map/coverFields.js';
import type { GeneratedMap, MapAuditReport } from './mapAuditShared.js';
export { PRESETS, PROCEDURAL_SWEEP } from './mapAuditShared.js';

// Shared cover field audit rows (#112) for the mapAuditCoverFields suites

export const COVER_HOST_KITS = new Set([
  'megastructure_remnant',
  'shanty_settlement',
  'quarry_crusher_pit',
  'sign_boneyard_lot',
  'sp_artisan_market',
  'sp_bamboo_coop',
]);

export function assertCoverRows(label: string, map: GeneratedMap, report: MapAuditReport, requireField: boolean): void {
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
