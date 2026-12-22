/**
 * Public entrypoint for the isolated MALFUTURE campaign rehearsal runner (#335).
 */

export * from './types.js';
export {
  buildCompactRehearsalJsonSummary,
  formatRehearsalReportText,
  runCampaignRehearsal,
  synthesizeSurveyMapSpec,
  verifyRehearsalSampleExpectations,
  type RunCampaignRehearsalOptions,
} from './runner.js';
export {
  CAMPAIGN_REHEARSAL_SAMPLES,
  CAMPAIGN_REHEARSAL_SAMPLE_ORDER,
  SAMPLE_BLOCKED_PATH,
  SAMPLE_CLEAN_WIN,
  SAMPLE_DELIBERATE_FAILURE,
  SAMPLE_RETRY,
  getCampaignRehearsalSample,
  isCampaignRehearsalSampleId,
  runAllCampaignRehearsalSamples,
  runCampaignRehearsalSample,
} from './samples.js';
