import type { CampaignCommandId, CampaignMissionId } from '../types.js';

// A guest joins the first active objective of this chapter. Only a victory
// at Pentad grants the subsequent Skirmish reward and its memento.
interface Appearance {
  mission: CampaignMissionId;
}
export const LEGEND_APPEARANCES = {
  ironbloom: {
    mission: 'ironbloom-09',
  },
  glassbone: {
    mission: 'glassbone-08',
  },
  chitin: {
    mission: 'chitin-07',
  },
  aurelia: {
    mission: 'aurelia-09',
  },
  rustborn: {
    mission: 'rustborn-08',
  },
} as const satisfies Record<CampaignCommandId, Appearance>;

export function legendAppearance(faction: CampaignCommandId, mission?: string) {
  const appearance = LEGEND_APPEARANCES[faction];
  return appearance?.mission === mission ? appearance : undefined;
}
