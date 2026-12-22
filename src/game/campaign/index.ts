/**
 * Public facade for MALFUTURE · The Last District campaign catalog, contracts, events, and validator.
 */

export * from './types.js';
export * from './events.js';
export { IRONBLOOM_COMMAND } from './commands/ironbloom.js';
export { GLASSBONE_COMMAND } from './commands/glassbone.js';
export { CHITIN_COMMAND } from './commands/chitin.js';
export { AURELIA_COMMAND } from './commands/aurelia.js';
export { RUSTBORN_COMMAND } from './commands/rustborn.js';
export { CAMPAIGN_ENDING } from './ending.js';
export {
  CAMPAIGN_ROOT_SOURCE_DOCS,
  CAMPAIGN_BROADCASTS,
  CAMPAIGN_CATALOG,
  getCampaignCommand,
  getAllCampaignMissions,
  getCampaignMission,
  getCampaignHome,
  getAllCampaignHomeVisits,
  getCampaignHomeVisit,
  getCampaignBroadcast,
  collectCatalogSourceSheets,
} from './catalog.js';
export {
  detectDependencyCycles,
  validateCampaignCatalog,
  validateCampaignScenario,
  formatCampaignValidationIssues,
  assertValidCampaignCatalog,
  assertValidCampaignScenario,
  type CampaignValidationCode,
  type CampaignValidationIssue,
  type CampaignValidationOptions,
  type CampaignValidationResult,
} from './validate.js';
export {
  MINIMAL_EXAMPLE_SCENARIO_ID,
  MINIMAL_SIDE_JOB_ID,
  MINIMAL_SIDE_JOB_REWARD_ID,
  MINIMAL_CHECKPOINT_ID,
  MINIMAL_IRREVERSIBLE_EVENT_ID,
  MINIMAL_EXAMPLE_SCENARIO,
  createMinimalScenarioSession,
  type MinimalSideJobStatus,
  type MinimalScenarioStatus,
  type MinimalScenarioRuntimeState,
  type MinimalScenarioSession,
} from './examples/minimalScenario.js';
