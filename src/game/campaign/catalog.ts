/**
 * Master catalog for MALFUTURE · The Last District.
 * Aggregates all five separately-reviewable faction command catalogs, shared broadcasts,
 * the common ending, and immutable query helpers.
 */

import { AURELIA_COMMAND } from './commands/aurelia.js';
import { CHITIN_COMMAND } from './commands/chitin.js';
import { GLASSBONE_COMMAND } from './commands/glassbone.js';
import { IRONBLOOM_COMMAND } from './commands/ironbloom.js';
import { RUSTBORN_COMMAND } from './commands/rustborn.js';
import { CAMPAIGN_ENDING } from './ending.js';
import {
  CAMPAIGN_CATALOG_SCHEMA_VERSION,
  CAMPAIGN_COMMAND_ORDER,
  DEFAULT_KNOWLEDGE_BOUNDARY,
  DEFAULT_PROGRESSION_POLICY,
  type CampaignBroadcastDef,
  type CampaignBroadcastId,
  type CampaignCatalog,
  type CampaignCommandDef,
  type CampaignCommandId,
  type CampaignHomeDef,
  type CampaignHomeId,
  type CampaignHomeVisitDef,
  type CampaignHomeVisitId,
  type CampaignMissionDef,
  type CampaignMissionId,
} from './types.js';

export const CAMPAIGN_ROOT_SOURCE_DOCS = [
  'docs/campaign/README.md',
  'docs/campaign/vesper.md',
  'docs/campaign/progression.md',
  'docs/campaign/interludes.md',
  'docs/campaign/fracture.md',
  'docs/campaign/notes.md',
  'docs/campaign/operations/README.md',
  'docs/campaign/operations/field-guide.md',
  'docs/campaign/operations/last-lift.md',
] as const;

export const CAMPAIGN_BROADCASTS: readonly CampaignBroadcastDef[] = [
  {
    id: 'opening-film',
    title: 'Opening film · The Number Nine',
    sourceSheet: 'docs/campaign/README.md',
    timing: 'campaign_intro',
    skippableWithBriefingFallback: true,
    summary:
      'Number Nine surfaces out of the flooded baths eighty-three years after evacuation with a single punched ticket; five advance parties gather at the curb as something under the sea rings back.',
  },
  {
    id: 'broadcast-1-missing-note',
    title: 'The missing note · Before the first field order',
    sourceSheet: 'docs/campaign/interludes.md',
    timing: 'before_mission_1',
    beforeMissionIndex: 1,
    skippableWithBriefingFallback: true,
    summary:
      'At Pentad Concourse the evening before the Nine surfaces, the crowd hears two Resonator notes and hums different guesses for the missing third note of the Bell.',
  },
  {
    id: 'broadcast-2-after-four',
    title: 'Night Service · Between missions four and five',
    sourceSheet: 'docs/campaign/interludes.md',
    timing: 'between_4_and_5',
    afterMissionIndex: 4,
    beforeMissionIndex: 5,
    skippableWithBriefingFallback: true,
    summary:
      'A stranded street sweeper calls Dispatch from an unlit viaduct stop on the closed section; all five commands answer on the circuit before June asks for the stop number.',
  },
  {
    id: 'broadcast-3-public-hearing',
    title: 'Public hearing · The vote in mission seven',
    sourceSheet: 'docs/campaign/interludes.md',
    timing: 'mission_7_vote',
    afterMissionIndex: 6,
    beforeMissionIndex: 7,
    skippableWithBriefingFallback: true,
    summary:
      'Sunday demonstrates the porcelain switch and forty clean districts against Orriss six-hundred-seat lottery at Pentad, while testimony reveals why Nim hid the Bell under the baths.',
  },
];

export const CAMPAIGN_CATALOG: CampaignCatalog = {
  schemaVersion: CAMPAIGN_CATALOG_SCHEMA_VERSION,
  id: 'the-last-district',
  title: 'MALFUTURE · The Last District',
  sourceDocs: CAMPAIGN_ROOT_SOURCE_DOCS,
  commandOrder: CAMPAIGN_COMMAND_ORDER,
  commands: {
    ironbloom: IRONBLOOM_COMMAND,
    glassbone: GLASSBONE_COMMAND,
    chitin: CHITIN_COMMAND,
    aurelia: AURELIA_COMMAND,
    rustborn: RUSTBORN_COMMAND,
  },
  broadcasts: CAMPAIGN_BROADCASTS,
  ending: CAMPAIGN_ENDING,
  knowledgeBoundary: DEFAULT_KNOWLEDGE_BOUNDARY,
  progressionPolicy: DEFAULT_PROGRESSION_POLICY,
};

export function getCampaignCommand(
  commandId: CampaignCommandId,
  catalog: CampaignCatalog = CAMPAIGN_CATALOG
): CampaignCommandDef {
  return catalog.commands[commandId];
}

export function getAllCampaignMissions(catalog: CampaignCatalog = CAMPAIGN_CATALOG): readonly CampaignMissionDef[] {
  return catalog.commandOrder.flatMap((id) => catalog.commands[id].missions);
}

export function getCampaignMission(
  missionId: CampaignMissionId | string,
  catalog: CampaignCatalog = CAMPAIGN_CATALOG
): CampaignMissionDef | undefined {
  for (const commandId of catalog.commandOrder) {
    const hit = catalog.commands[commandId].missions.find((m) => m.id === missionId);
    if (hit) return hit;
  }
  return undefined;
}

export function getCampaignHome(
  homeOrCommandId: CampaignHomeId | CampaignCommandId,
  catalog: CampaignCatalog = CAMPAIGN_CATALOG
): CampaignHomeDef | undefined {
  for (const commandId of catalog.commandOrder) {
    const home = catalog.commands[commandId].home;
    if (home.id === homeOrCommandId || home.commandId === homeOrCommandId) return home;
  }
  return undefined;
}

export function getAllCampaignHomeVisits(catalog: CampaignCatalog = CAMPAIGN_CATALOG): readonly CampaignHomeVisitDef[] {
  return catalog.commandOrder.flatMap((id) => catalog.commands[id].home.visits);
}

export function getCampaignHomeVisit(
  visitId: CampaignHomeVisitId | string,
  catalog: CampaignCatalog = CAMPAIGN_CATALOG
): CampaignHomeVisitDef | undefined {
  for (const commandId of catalog.commandOrder) {
    const hit = catalog.commands[commandId].home.visits.find((v) => v.id === visitId);
    if (hit) return hit;
  }
  return undefined;
}

export function getCampaignBroadcast(
  broadcastId: CampaignBroadcastId | string,
  catalog: CampaignCatalog = CAMPAIGN_CATALOG
): CampaignBroadcastDef | undefined {
  return catalog.broadcasts.find((b) => b.id === broadcastId);
}

export function collectCatalogSourceSheets(catalog: CampaignCatalog = CAMPAIGN_CATALOG): readonly string[] {
  const sheets = new Set<string>();
  for (const doc of catalog.sourceDocs) sheets.add(doc);
  for (const broadcast of catalog.broadcasts) sheets.add(broadcast.sourceSheet);
  for (const sheet of catalog.ending.sourceSheets) sheets.add(sheet);
  for (const commandId of catalog.commandOrder) {
    const cmd = catalog.commands[commandId];
    if (!cmd) continue;
    sheets.add(cmd.sourceBook);
    sheets.add(cmd.home.sourceSheet);
    for (const visit of cmd.home.visits) sheets.add(visit.sourceSheet);
    for (const mission of cmd.missions) sheets.add(mission.sourceSheet);
  }
  return [...sheets];
}
