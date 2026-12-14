/**
 * Public facade for deterministic campaign convoys, rail services, loading queues,
 * articulated tractor pulls, turning aprons, and shared-space passenger groups (#341).
 */

export * from './types.js';
export {
  CampaignConvoyDirector,
  computeTractorPullProfile,
  createUniformSurveyAreas,
  evaluateConvoyAirliftRequest,
  sampleOpenPolyline,
  validateSharedSpaceConfig,
  type PolylineSample,
  type TractorPullProfile,
} from './convoyDirector.js';
export {
  buildPentadRailConfig,
  buildSchoolConvoyConfig,
  runPentadRailDiversionRehearsal,
  runSchoolConvoyLastTractorRehearsal,
  runSharedHarborLoadingQueueRehearsal,
  type PentadRailDiversionRehearsalReport,
  type SchoolConvoyRehearsalOptions,
  type SchoolConvoyRehearsalReport,
  type SharedHarborLoadingQueueRehearsalReport,
} from './rehearsals.js';
