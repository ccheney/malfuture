import { TILE_SIZE } from '../../../engine/math.js';
import type { CampaignGameMap } from '../../map/campaign/types.js';
import type { SurveyGridCoord } from '../types.js';

/** Derived strictly from the survey, including each map's irregular edge cells. */
export function surveySector(map: CampaignGameMap, x: number, z: number): SurveyGridCoord | undefined {
  const tx = x / TILE_SIZE,
    tz = z / TILE_SIZE;
  const cells = map.campaign.cells;
  for (const key of Object.keys(cells) as SurveyGridCoord[]) {
    const r = cells[key].rect;
    if (tx >= r.minTx && tx < r.maxTx + 1 && tz >= r.minTz && tz < r.maxTz + 1) return key;
  }
}

// A cluster of identical "enemy detected" alerts should tell a commander
// which contact is the one across the river. Keep the severity glyph and
// the localized jump suffix where the main HUD expects them.
export function contactNotice(
  map: CampaignGameMap,
  text: string,
  x: number | undefined,
  z: number | undefined,
  visible: (x: number, z: number) => boolean
): string {
  if (x === undefined || z === undefined || !Number.isFinite(x) || !Number.isFinite(z) || !visible(x, z)) return text;
  const cell = surveySector(map, x, z);
  return cell ? text.replace(/^(⚠️?\s*)?/u, (_, glyph) => (glyph ?? '') + cell + ' · ') : text;
}
