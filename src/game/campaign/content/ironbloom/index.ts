/**
 * Ironbloom Syndicate — Full 9-Mission & 3-Visit Campaign Content Barrel (#404).
 *
 * Unites the First Shift modules (`firstShiftIndex.ts`: Time Office home + Missions 01–02)
 * with Missions 03–09 (`missions03to09.ts`) into a single deterministic public entrypoint
 * for campaign progression, rehearsal, and verification.
 *
 * Pure deterministic domain module:
 * zero DOM, storage, fs, net, engine/render, ui, factionLore, or i18n imports.
 */

export * from './firstShiftIndex.js';
export * from './missions03to09.js';

import type { CampaignMapSpec } from '../../../map/campaign/types.js';
import type { CampaignBroadcastId, CampaignHomeVisitId, CampaignMissionId, CampaignMissionIndex } from '../../types.js';
import { buildAuthoredMissionMap } from '../missionKit.js';
import { IRONBLOOM_01_MAP_SPEC } from './mission01.js';
import { IRONBLOOM_02_MAP_SPEC } from './mission02.js';
import { getIronbloomMission03To09 } from './missions03to09.js';

export const IRONBLOOM_CAMPAIGN_MISSION_IDS: readonly CampaignMissionId[] = Object.freeze([
  'ironbloom-01',
  'ironbloom-02',
  'ironbloom-03',
  'ironbloom-04',
  'ironbloom-05',
  'ironbloom-06',
  'ironbloom-07',
  'ironbloom-08',
  'ironbloom-09',
]);

export const IRONBLOOM_CAMPAIGN_VISIT_IDS: readonly CampaignHomeVisitId[] = Object.freeze([
  'ironbloom-visit-1',
  'ironbloom-visit-2',
  'ironbloom-visit-3',
]);

export interface IronbloomCampaignBeatSpec {
  readonly kind: 'mission' | 'home_visit';
  readonly id: CampaignMissionId | CampaignHomeVisitId;
  readonly chapterIndex: CampaignMissionIndex;
  readonly day: number;
  readonly broadcastsBefore?: readonly CampaignBroadcastId[];
  readonly broadcastsAfter?: readonly CampaignBroadcastId[];
}

export const IRONBLOOM_CAMPAIGN_BEAT_ORDER: readonly IronbloomCampaignBeatSpec[] = Object.freeze([
  {
    kind: 'mission',
    id: 'ironbloom-01',
    chapterIndex: 1,
    day: 1,
    broadcastsBefore: ['opening-film', 'broadcast-1-missing-note'],
  },
  { kind: 'home_visit', id: 'ironbloom-visit-1', chapterIndex: 1, day: 1 },
  { kind: 'mission', id: 'ironbloom-02', chapterIndex: 2, day: 2 },
  { kind: 'mission', id: 'ironbloom-03', chapterIndex: 3, day: 3 },
  {
    kind: 'mission',
    id: 'ironbloom-04',
    chapterIndex: 4,
    day: 5,
    broadcastsAfter: ['broadcast-2-after-four'],
  },
  { kind: 'home_visit', id: 'ironbloom-visit-2', chapterIndex: 4, day: 5 },
  { kind: 'mission', id: 'ironbloom-05', chapterIndex: 5, day: 6 },
  {
    kind: 'mission',
    id: 'ironbloom-06',
    chapterIndex: 6,
    day: 8,
    broadcastsAfter: ['broadcast-3-public-hearing'],
  },
  { kind: 'mission', id: 'ironbloom-07', chapterIndex: 7, day: 10 },
  { kind: 'home_visit', id: 'ironbloom-visit-3', chapterIndex: 7, day: 10 },
  { kind: 'mission', id: 'ironbloom-08', chapterIndex: 8, day: 11 },
  { kind: 'mission', id: 'ironbloom-09', chapterIndex: 9, day: 12 },
]);

/**
 * Resolves the authored 25-cell `CampaignMapSpec` for any Ironbloom chapter (`ironbloom-01`..`ironbloom-09`).
 */
export function getIronbloomChapterMapSpec(missionId: CampaignMissionId): CampaignMapSpec {
  if (missionId === 'ironbloom-01') return IRONBLOOM_01_MAP_SPEC;
  if (missionId === 'ironbloom-02') return IRONBLOOM_02_MAP_SPEC;
  const authored = getIronbloomMission03To09(missionId);
  if (!authored) {
    throw new Error(`Unknown Ironbloom campaign mission "${missionId}".`);
  }
  return buildAuthoredMissionMap(authored).mapSpec;
}
