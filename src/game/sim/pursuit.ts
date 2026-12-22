import { UNITS } from '../config.js';

/**
 * How far idle units leave their post on campaign maps, in tiles. Missions place escorts, clerks and
 * parked patrols against these distances, so they stay fixed while sight is tuned for skirmish.
 */
const CAMPAIGN_PURSUIT_TILES: Readonly<Record<string, number>> = {
  droid: 8,
  rocket: 9,
  purge: 8.5,
  scout: 12,
  flamer: 9,
  tank: 10,
  siege: 11,
  gunship: 13,
  interceptor: 14,
  swarmer: 11,
  empwalker: 11,
  railgun: 12,
  towrig: 10,
  skimmer: 12,
};

/** Tiles an aggressive unit searches for a target to chase. Sight research extends it on every map. */
export function pursuitTiles(map: object | null | undefined, u: { type: string; sight?: number }): number {
  const sight = u.sight || 8;
  if (!(map as { isCampaignMap?: boolean } | null | undefined)?.isCampaignMap) return sight;
  const authored = CAMPAIGN_PURSUIT_TILES[u.type];
  const base = UNITS[u.type]?.sight;
  return authored === undefined || base === undefined ? sight : authored + sight - base;
}
