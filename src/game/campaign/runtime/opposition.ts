import type { CampaignCommandId, CampaignMissionId } from '../types.js';

// Team 1 represents the force in this chapter, including factions divided against themselves.
const RIVALS: Readonly<Record<CampaignMissionId, CampaignCommandId>> = {
  'ironbloom-01': 'rustborn',
  'ironbloom-02': 'rustborn',
  'ironbloom-03': 'rustborn',
  'ironbloom-04': 'glassbone',
  'ironbloom-05': 'ironbloom',
  'ironbloom-06': 'chitin',
  'ironbloom-07': 'ironbloom',
  'ironbloom-08': 'ironbloom',
  'ironbloom-09': 'aurelia',

  'glassbone-01': 'glassbone',
  'glassbone-02': 'glassbone',
  'glassbone-03': 'glassbone',
  'glassbone-04': 'glassbone',
  'glassbone-05': 'glassbone',
  'glassbone-06': 'glassbone',
  'glassbone-07': 'glassbone',
  'glassbone-08': 'glassbone',
  'glassbone-09': 'glassbone',

  'chitin-01': 'ironbloom',
  'chitin-02': 'rustborn',
  'chitin-03': 'aurelia',
  'chitin-04': 'rustborn',
  'chitin-05': 'aurelia',
  'chitin-06': 'ironbloom',
  'chitin-07': 'chitin',
  'chitin-08': 'chitin',
  'chitin-09': 'aurelia',

  'aurelia-01': 'rustborn',
  'aurelia-02': 'aurelia',
  'aurelia-03': 'chitin',
  'aurelia-04': 'rustborn',
  'aurelia-05': 'aurelia',
  'aurelia-06': 'aurelia',
  'aurelia-07': 'aurelia',
  'aurelia-08': 'aurelia',
  'aurelia-09': 'aurelia',

  'rustborn-01': 'rustborn',
  'rustborn-02': 'rustborn',
  'rustborn-03': 'ironbloom',
  'rustborn-04': 'aurelia',
  'rustborn-05': 'rustborn',
  'rustborn-06': 'rustborn',
  'rustborn-07': 'rustborn',
  'rustborn-08': 'rustborn',
  'rustborn-09': 'rustborn',
};

export function campaignRival(id: string, fallback: CampaignCommandId): CampaignCommandId;
export function campaignRival(id: string): CampaignCommandId | undefined;
export function campaignRival(id: string, fallback?: CampaignCommandId): CampaignCommandId | undefined {
  return Object.hasOwn(RIVALS, id) ? RIVALS[id as CampaignMissionId] : fallback;
}
