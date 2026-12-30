import type { CampaignScenarioRuntimeDef } from '../runtime/types.js';
import type { CampaignHomeVisitId } from '../types.js';
import { visitForId } from './preparations.js';

/** Optional walk. No delivery, victory gate, favor quest or second award. Leaving
 * settles the same district choice as the desk, without an objective checkpoint. */
export function buildWarHomeScenario(id: CampaignHomeVisitId): CampaignScenarioRuntimeDef {
  const visit = visitForId(id);
  if (!visit) throw new Error('Unknown district.');
  return {
    id,
    commandId: visit.commandId,
    title: visit.district + ' · ' + visit.title,
    objectives: [
      {
        id: id + ':choice',
        priority: 'primary',
        kind: 'choice',
        title: visit.title,
        completeWhen: { kind: 'flag_equals', flag: 'dw:departed', value: true },
      },
    ],
    endingRules: { replaceSkirmishEndings: true },
    initialState: { phaseId: 'dw-home', flags: { 'dw:homeVisit': true }, counters: {} },
  };
}
