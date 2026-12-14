/**
 * Unified Campaign Content Registry for MALFUTURE: The Last District (#412).
 *
 * Resolves any of the 45 authored missions across all five commands
 * (`ironbloom`, `glassbone`, `chitin`, `aurelia`, `rustborn`) into its validated
 * 25-cell `CampaignMapSpec` and `CampaignGameMap` with zero circular imports.
 *
 * Pure deterministic domain module:
 * zero DOM, storage, fs, net, engine/render, ui, factionLore, or i18n imports.
 */

import { loadCampaignMap } from '../../map/campaign/loader.js';
import type { CampaignGameMap, CampaignMapLoadOptions, CampaignMapSpec } from '../../map/campaign/types.js';
import { CAMPAIGN_CATALOG } from '../catalog.js';
import type { CampaignCommandId, CampaignMissionId } from '../types.js';
import { getAureliaMission } from './aurelia/missions.js';
import { getChitinAuthoredMission } from './chitin/missions.js';
import { getAuthoredGlassboneMission } from './glassbone/missions.js';
import { getIronbloomChapterMapSpec } from './ironbloom/index.js';
import { buildAuthoredMissionMap } from './missionKit.js';
import { RUSTBORN_MISSION_BY_ID } from './rustborn/missions.js';

export const ALL_AUTHORED_CAMPAIGN_MISSION_IDS: readonly CampaignMissionId[] = Object.freeze(
  CAMPAIGN_CATALOG.commandOrder.flatMap((cmdId) => CAMPAIGN_CATALOG.commands[cmdId].missions.map((m) => m.id))
);

export function resolveAuthoredCampaignMapSpec(missionId: CampaignMissionId): CampaignMapSpec | null {
  if (missionId.startsWith('ironbloom-')) {
    return getIronbloomChapterMapSpec(missionId);
  }
  if (missionId.startsWith('glassbone-')) {
    const authored = getAuthoredGlassboneMission(missionId);
    return authored ? buildAuthoredMissionMap(authored).mapSpec : null;
  }
  if (missionId.startsWith('chitin-')) {
    const authored = getChitinAuthoredMission(missionId);
    return authored ? buildAuthoredMissionMap(authored).mapSpec : null;
  }
  if (missionId.startsWith('aurelia-')) {
    const authored = getAureliaMission(missionId);
    return authored ? buildAuthoredMissionMap(authored).mapSpec : null;
  }
  if (missionId.startsWith('rustborn-')) {
    const authored = RUSTBORN_MISSION_BY_ID[missionId];
    return authored ? buildAuthoredMissionMap(authored).mapSpec : null;
  }
  return null;
}

export function loadAuthoredCampaignMissionMap(
  missionId: CampaignMissionId,
  options?: CampaignMapLoadOptions
): CampaignGameMap {
  const spec = resolveAuthoredCampaignMapSpec(missionId);
  if (!spec) {
    throw new Error(`No authored campaign map spec found for mission "${missionId}".`);
  }
  return loadCampaignMap(spec, options);
}

export function listAuthoredCampaignMissionsByCommand(commandId: CampaignCommandId): readonly CampaignMissionId[] {
  return Object.freeze(CAMPAIGN_CATALOG.commands[commandId].missions.map((m) => m.id));
}
