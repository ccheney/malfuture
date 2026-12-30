import type { AuthoredCampaignMission } from '../content/missionKit.js';
import type { CampaignMissionId, SurveyGridCoord } from '../types.js';

export interface LiveAuthoredDiscoveryItem {
  readonly id: string;
  readonly coord: SurveyGridCoord;
  readonly label: string;
  readonly summary: string;
}

type AuthoredMissionDiscoveryLookup = (
  missionId: CampaignMissionId
) => readonly LiveAuthoredDiscoveryItem[] | null | undefined;

// Rehearsal modules also depend on the scenario builder. Supply the completed
// catalogue here instead of evaluating the entire registry during their imports.
type MissionLookup = (id: CampaignMissionId) => AuthoredCampaignMission | null;
let lookupMission: MissionLookup | undefined;
let authoredMissionDiscoveryLookup: AuthoredMissionDiscoveryLookup | null = null;

export function registerAuthoredMissionLookup(lookup: MissionLookup) {
  lookupMission = lookup;
}

export function authoredMissionFor(id: CampaignMissionId) {
  return lookupMission?.(id);
}

export function registerAuthoredMissionDiscoveryLookup(lookup: AuthoredMissionDiscoveryLookup): void {
  authoredMissionDiscoveryLookup = lookup;
}

export function authoredDiscoveriesFor(mission: CampaignMissionId) {
  return authoredMissionDiscoveryLookup
    ? authoredMissionDiscoveryLookup(mission)
    : authoredMissionFor(mission)?.discoveries;
}
