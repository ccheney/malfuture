/**
 * Profile lookups only need stable IDs and unlock rules. Keep full catalog
 * overrides available to callers without loading the authored campaign.
 */
import {
  CAMPAIGN_BROADCAST_ORDER,
  CAMPAIGN_COMMAND_ORDER,
  CAMPAIGN_ENDING_ID,
  CAMPAIGN_HOME_VISIT_UNLOCK_MISSIONS,
  makeMissionId,
  type CampaignBroadcastId,
  type CampaignCatalog,
  type CampaignCommandId,
  type CampaignHomeVisitDef,
  type CampaignHomeVisitId,
  type CampaignHomeVisitIndex,
  type CampaignMissionDef,
  type CampaignMissionId,
  type CampaignMissionIndex,
} from './types.js';

type ProfileMission = Pick<CampaignMissionDef, 'id' | 'commandId' | 'index' | 'unlocksHomeVisitId' | 'unlocksEndingId'>;
type ProfileVisit = Pick<CampaignHomeVisitDef, 'id' | 'commandId' | 'visitIndex' | 'unlockedAfterMissionId'>;

const chapters = [1, 2, 3, 4, 5, 6, 7, 8, 9] as const satisfies readonly CampaignMissionIndex[];

export function listCommandMissionIds(commandId: CampaignCommandId): readonly CampaignMissionId[] {
  return chapters.map((index) => makeMissionId(commandId, index));
}

export function listCommandHomeVisitIds(commandId: CampaignCommandId): readonly CampaignHomeVisitId[] {
  return CAMPAIGN_HOME_VISIT_UNLOCK_MISSIONS.map<CampaignHomeVisitId>(
    (_, i) => `${commandId}-visit-${(i + 1) as CampaignHomeVisitIndex}`
  );
}

const missions = new Map<string, ProfileMission>();
const visits = new Map<string, ProfileVisit>();
for (const commandId of CAMPAIGN_COMMAND_ORDER) {
  const homeVisits = listCommandHomeVisitIds(commandId).map((id, slot) => {
    const visitIndex = (slot + 1) as CampaignHomeVisitIndex;
    const unlockedAfterMissionId = makeMissionId(commandId, CAMPAIGN_HOME_VISIT_UNLOCK_MISSIONS[slot]);
    return { id, commandId, visitIndex, unlockedAfterMissionId };
  });
  for (const visit of homeVisits) visits.set(visit.id, visit);
  for (const index of chapters) {
    const id = makeMissionId(commandId, index);
    const unlocksHomeVisitId = homeVisits.find((visit) => visit.unlockedAfterMissionId === id)?.id;
    missions.set(id, {
      id,
      commandId,
      index,
      ...(unlocksHomeVisitId && { unlocksHomeVisitId }),
      ...(index === 9 && { unlocksEndingId: CAMPAIGN_ENDING_ID }),
    });
  }
}

export function profileMission(id: string, catalog?: CampaignCatalog): ProfileMission | undefined {
  if (!catalog) return missions.get(id);
  for (const command of catalog.commandOrder) {
    const mission = catalog.commands[command].missions.find((entry) => entry.id === id);
    if (mission) return mission;
  }
  return undefined;
}

export function profileHomeVisit(id: string, catalog?: CampaignCatalog): ProfileVisit | undefined {
  if (!catalog) return visits.get(id);
  for (const command of catalog.commandOrder) {
    const visit = catalog.commands[command].home.visits.find((entry) => entry.id === id);
    if (visit) return visit;
  }
  return undefined;
}

export function isProfileBroadcast(id: string, catalog?: CampaignCatalog): id is CampaignBroadcastId {
  return catalog
    ? catalog.broadcasts.some((item) => item.id === id)
    : CAMPAIGN_BROADCAST_ORDER.some((key) => key === id);
}
