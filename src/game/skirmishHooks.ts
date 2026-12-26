import { unrestrictedRoster } from './skirmishRoster.js';
import type { CampaignRosterSimLike } from './campaign/chapterRoster.js';
export function getCampaignHudRosterView(
  sim: CampaignRosterSimLike | null | undefined,
  team: number,
  factionId?: string | null
) {
  return unrestrictedRoster(factionId || sim?.teams?.[team]?.faction || 'ironbloom', sim?.mutators?.wonders === false);
}
/**
 * Production bindings for a build without authored missions. Keep the normal
 * skirmish command checks, visibility gates and budgets in their own systems.
 * Unsupported campaign input fails closed before it can replace a match or save.
 */
const absent = () => null;
const allowed = () => true;
const disabled = () => false;
function unavailable(): never {
  throw new Error('This game mode is unavailable.');
}
export const CAMPAIGN_NET_COMMAND_LIST: readonly string[] = [];
export const CAMPAIGN_NET_COMMANDS = new Set<string>();
export const CAMPAIGN_CATALOG = { commands: [], missions: [] };
export const CAMPAIGN_ENDING_ID = '';
export const CAMPAIGN_LAST_LIFT_DOCKED_EVENT_ID = '';
export const SURVEY_GRID_COORDS = {};
export const PENTAD_SKIRMISH_MAP_ID = 'pentad_concourse';
export const CAMPAIGN_LAYOUT_CHAR_BUDGETS = {};
export const CAMPAIGN_TIMED_ACTION_KINDS = [];
export const canonicalizeCampaignDoctrineId = (id: string) => id;
export const formatCampaignSafeDescription = (_policy: unknown, _kind: string, _id: string, description: string) =>
  description;
export const campaignRival = (_id: string, fallback?: string) => fallback;
export const createCampaignKnowledgeViewer = (viewer: object) => viewer;
export const getCampaignEntityInspectorView = () => ({ visible: false, tier: 'unseen' });
export const collectCampaignWorldMarkers = () => [];
export const sanitizeCampaignCommandPayload = () => ({ ok: false, reason: 'UNSUPPORTED_COMMAND' });
export {
  allowed as isChitinMorphEarned,
  allowed as canExecuteChitinMorph,
  allowed as canPackRustbornFacility,
  disabled as isCampaignMap,
  disabled as isCampaignMapId,
  disabled as isCampaignSim,
  disabled as isCampaignCommandId,
  disabled as isCampaignDetachmentSelectionMode,
  disabled as initCampaignStartingForces,
  disabled as isValidCommittedCampaignEnvelope,
  disabled as isCampaignSensoryCueVisible,
  disabled as submergedLens,
  absent as stepCampaignMissionRuntime,
  absent as captureSimCampaignState,
  absent as computeSimCampaignHash,
  absent as findCampaignLiftOption,
  absent as getCampaignChapterRosterForTeam,
  absent as getCampaignNetCommandFailureReason,
  absent as getCampaignBuildingFailureReason,
  absent as getCampaignPlacementFailureReason,
  absent as getCampaignProductionFailureReason,
  absent as getCampaignResearchFailureReason,
  absent as getCampaignMapSpec,
  absent as getCampaignCommand,
  absent as getCampaignHomeVisit,
  absent as getCampaignMission,
  absent as homeView,
  absent as campaignFieldIdentity,
  absent as orbitalFrontFor,
  absent as legendAppearance,
  absent as projectCampaignAudioObservation,
  absent as projectCampaignCaptionObservation,
  absent as projectCampaignHudObservation,
  absent as projectCampaignWebMcpObservation,
  absent as activeStoryWater,
  absent as drawStoryWater,
  absent as releaseStoryWater,
  absent as getStoryEffects,
  absent as drawStoryWeather,
  absent as sampleStoryParticles,
  absent as storyCast,
  unavailable as CampaignScenarioEngine,
  unavailable as loadCampaignMap,
  unavailable as assertValidCampaignMapLayout,
  unavailable as validateCampaignMapLayout,
  unavailable as applySimCampaignState,
  unavailable as parseAndMigrateCampaignProfiles,
  unavailable as serializeCampaignProfileEnvelope,
  unavailable as nextOrbitalMap,
  unavailable as buildPentadSkirmish,
  unavailable as crossingReport,
  unavailable as auditCampaignLocaleLayoutBudgets,
  unavailable as auditOfflineCampaignReadability,
  unavailable as buildLocalizedBroadcastTranscript,
  unavailable as buildLocalizedVoiceFeed,
  unavailable as buildOfflineArchiveReaderBundle,
  unavailable as classifyCampaignLayoutSlot,
  unavailable as formatTimedActionIndicator,
  unavailable as getLocalizedArchiveCollectionCopy,
  unavailable as getLocalizedCampaignSpeaker,
  unavailable as getLocalizedInvestigationCopy,
  unavailable as getLocalizedLastLiftOptionCopy,
  unavailable as getLocalizedMissionCopy,
  unavailable as getLocalizedVoiceMediumBadge,
  unavailable as hasRemoteUrl,
  unavailable as projectLocalizedGatedCaptions,
  unavailable as resolveCampaignMessage,
  unavailable as resolveLocalizedCampaignVoicePlayback,
  unavailable as scanCampaignCatalogForLeaks,
  unavailable as verifyVoiceFeedTranscriptIntegrity,
};
