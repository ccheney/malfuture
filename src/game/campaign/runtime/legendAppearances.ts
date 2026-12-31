import { operationFor } from '../deadWeight/book.js';
import { FIELD_REVISION } from '../deadWeight/scenario.js';
import type { CampaignCommandId, CampaignMissionId } from '../types.js';
import type { CampaignScenarioEngine } from './scenarioEngine.js';

// Each command fields its Legend from the fourth battle through Pentad.
// The campaign roster is independent of the permanent Skirmish reward.
export const LEGEND_DEBUT = 4;

export function legendAppearance(faction: CampaignCommandId, mission: string) {
  const op = operationFor(mission);
  if (op?.commandId === faction && op.index >= LEGEND_DEBUT) return op;
}

// The original authored scenarios share IDs with Dead Weight but have
// scripted casts (including Pell's existing inspection vehicle).
export const LEGACY_LEGEND_MISSIONS = {
  ironbloom: 'ironbloom-09',
  glassbone: 'glassbone-08',
  chitin: 'chitin-07',
  aurelia: 'aurelia-09',
  rustborn: 'rustborn-08',
} as const satisfies Record<CampaignCommandId, CampaignMissionId>;

export function campaignLegendMission(rt: CampaignScenarioEngine) {
  if (rt.getFlag('dw:homeVisit')) return;
  const { commandId, id } = rt.definition;
  if (rt.getFlag('dw:revision') === FIELD_REVISION) return legendAppearance(commandId, id)?.id;
  if (LEGACY_LEGEND_MISSIONS[commandId] === id) return id;
}
