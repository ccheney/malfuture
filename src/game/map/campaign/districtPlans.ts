import type { CampaignCommandId, CampaignMissionId } from '../../campaign/types.js';
import type { HomePlan, HomeSize } from './homes/types.js';
import type { ChapterSet } from './chapters/types.js';
import { ironbloomPlan } from './homes/ironbloom.js';
import { glassbonePlan } from './homes/glassbone.js';
import { chitinPlan } from './homes/chitin.js';
import { aureliaPlan } from './homes/aurelia.js';
import { rustbornPlan } from './homes/rustborn.js';
import { ironbloomChapters } from './chapters/ironbloom.js';
import { glassboneChapters } from './chapters/glassbone.js';
import { chitinChapters } from './chapters/chitin.js';
import { aureliaChapters } from './chapters/aurelia.js';
import { rustbornChapters } from './chapters/rustborn.js';

export const homePlans: Readonly<Record<CampaignCommandId, HomePlan>> = {
  ironbloom: ironbloomPlan,
  glassbone: glassbonePlan,
  chitin: chitinPlan,
  aurelia: aureliaPlan,
  rustborn: rustbornPlan,
};
export const chapterPlans: Readonly<Record<CampaignMissionId, ChapterSet>> = {
  ...ironbloomChapters.chapters,
  ...glassboneChapters.chapters,
  ...chitinChapters.chapters,
  ...aureliaChapters.chapters,
  ...rustbornChapters.chapters,
};
export const chapterSizes: Readonly<Record<CampaignCommandId, Readonly<Record<string, HomeSize>>>> = {
  ironbloom: ironbloomChapters.sizes,
  glassbone: glassboneChapters.sizes,
  chitin: chitinChapters.sizes,
  aurelia: aureliaChapters.sizes,
  rustborn: rustbornChapters.sizes,
};

export function localModelId(command: CampaignCommandId, home: boolean, key: string) {
  if (key.startsWith('@')) return key.slice(1);
  const size = (home ? homePlans[command].sizes : chapterSizes[command])?.[key];
  if (!size) throw new Error('Missing size for ' + command + ' model ' + key);
  return 'campaign_' + size + '_' + (home ? 'base_' : 'chapter_') + command + '_' + key;
}
