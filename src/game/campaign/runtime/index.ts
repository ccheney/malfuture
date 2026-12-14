/**
 * Public entrypoint for the deterministic campaign scenario runtime engine (#329).
 */

export * from './types.js';
export {
  CampaignScenarioEngine,
  canonicalJsonStringify,
  computeCanonicalHash,
  createRuntimeScenarioFromContract,
  createRuntimeScenarioFromMission,
  sortCampaignCommands,
} from './scenarioEngine.js';
export {
  CampaignCommandLogRecorder,
  createCampaignCommandLog,
  isValidCampaignCommandLog,
  parseCampaignCommandLog,
  replayCampaignCommandLog,
  serializeCampaignCommandLog,
  verifyDeterministicReplay,
  type AnyCampaignCommandDraft,
  type CampaignCommandDraft,
  type CampaignReplayVerification,
} from './commandLog.js';
export {
  buildLiveCampaignScenarioDef,
  buildLiveEndingScenarioDef,
  buildLiveHomeVisitScenarioDef,
  collectCampaignWorldMarkers,
  isCampaignDetachmentSelectionMode,
  isCampaignHomeVisitId,
  objectiveCoordVisitedFlag,
  objectiveDoneFlag,
  registerAuthoredMissionDiscoveryLookup,
  resolveCampaignCellWorldCenter,
  resolveEndingWhiteAndLatheCoords,
  type BuildLiveCampaignScenarioOptions,
  type CampaignWorldMarker,
  type CampaignWorldMarkerTone,
  type LiveAuthoredDiscoveryItem,
} from './liveMissionBuilder.js';
