import { fitCampaignScreen } from './liveSigns.js';
import { rowHouses } from './rowHouses.js';
import { ironbloomSkyline } from './homes/ironbloomSkyline.js';
import { ironbloomTowers } from './homes/ironbloomTowers.js';
import { glassboneSkyline } from './homes/glassboneSkyline.js';
import { glassboneTowers } from './homes/glassboneTowers.js';
import { chitinSkyline } from './homes/chitinSkyline.js';
import { chitinTowers } from './homes/chitinTowers.js';
import { aureliaSkyline } from './homes/aureliaSkyline.js';
import { aureliaTowers } from './homes/aureliaTowers.js';
import { rustbornSkyline } from './homes/rustbornSkyline.js';
import { rustbornTowers } from './homes/rustbornTowers.js';
import { install, type Workshop } from '../environment/workshop.js';
import type { ModelMap } from '../models.js';
import type { CampaignCommandId } from '../../game/campaign/types.js';
import { localModelId } from '../../game/map/campaign/districtPlans.js';
import { installWardDetails } from './wardDetails.js';
import { ironbloomWorks } from './homes/ironbloom.js';
import { glassboneWorks } from './homes/glassbone.js';
import { chitinWorks } from './homes/chitin.js';
import { aureliaWorks } from './homes/aurelia.js';
import { rustbornWorks } from './homes/rustborn.js';
import { ironbloomChapterWorks } from './chapters/ironbloom.js';
import { glassboneChapterWorks } from './chapters/glassbone.js';
import { chitinChapterWorks } from './chapters/chitin.js';
import { aureliaChapterWorks } from './chapters/aurelia.js';
import { rustbornChapterWorks } from './chapters/rustborn.js';

type Works = Record<string, (w: Workshop) => void>;
const homes: Record<CampaignCommandId, Works> = {
  ironbloom: ironbloomWorks,
  glassbone: glassboneWorks,
  chitin: chitinWorks,
  aurelia: aureliaWorks,
  rustborn: rustbornWorks,
};
const towers: Record<CampaignCommandId, Works> = {
  ironbloom: { ...ironbloomTowers, ...ironbloomSkyline },
  glassbone: { ...glassboneTowers, ...glassboneSkyline },
  chitin: { ...chitinTowers, ...chitinSkyline },
  aurelia: { ...aureliaTowers, ...aureliaSkyline },
  rustborn: { ...rustbornTowers, ...rustbornSkyline },
};
const chapters: Record<CampaignCommandId, Works> = {
  ironbloom: ironbloomChapterWorks,
  glassbone: glassboneChapterWorks,
  chitin: chitinChapterWorks,
  aurelia: aureliaChapterWorks,
  rustborn: rustbornChapterWorks,
};

export function installDistrictLibrary(models: ModelMap) {
  installWardDetails(models);
  for (const id of Object.keys(homes) as CampaignCommandId[]) {
    for (const [name, make] of Object.entries({ ...towers[id], ...rowHouses(id) })) {
      const model = 'campaign_tower_' + id + '_' + name;
      install(models, model, (w) => {
        make(w);
        fitCampaignScreen(w, model);
      });
    }
    for (const [name, make] of Object.entries(homes[id])) install(models, localModelId(id, true, name), make);
    for (const [name, make] of Object.entries(chapters[id])) install(models, localModelId(id, false, name), make);
  }
}
