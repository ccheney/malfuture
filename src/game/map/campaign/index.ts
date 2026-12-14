/**
 * Public barrel for authored 5x5 (A1..E5) campaign map loading, layout validation, and fixtures.
 */

export * from './types.js';
export { computePlayBounds, isCampaignMap, loadCampaignMap, partitionSurveyGrid } from './loader.js';
export {
  assertValidCampaignMapLayout,
  computeMovementClassReachability,
  isTilePassableForClass,
  validateCampaignMapLayout,
} from './validator.js';
export {
  CAMPAIGN_MAP_SPECS,
  FLOODED_HARBOR_CAMPAIGN_SPEC,
  INACCESSIBLE_PICKUP_FIXTURE_SPEC,
  NARROW_STREET_CAMPAIGN_SPEC,
  NIGHT_PHARMACY_BASE_CAMPAIGN_SPEC,
  getCampaignMapSpec,
  isCampaignMapId,
} from './fixtures.js';
