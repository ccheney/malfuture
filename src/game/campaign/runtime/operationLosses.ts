import type { CampaignMissionId } from '../types.js';
import type { CampaignOutcomeRuleDef } from './types.js';

// Advertise only loss conditions enforced in the live scenario. More specific
// losses take priority over a simultaneous loss of the whole detachment.
const losses: Partial<Record<CampaignMissionId, readonly (readonly [string, string])[]>> = {
  'ironbloom-04': [['rail:lost', 'Freight train derailed']],
  'ironbloom-06': [['ib06:cutters_lost', 'Both cutter wagons destroyed before the scales separated.']],
  'ironbloom-08': [['ib08:cutters_lost', 'All three cutter carts destroyed']],
  'glassbone-04': [['gb04:derailed', 'The archive car derailed.']],
  'glassbone-06': [['gb06:seized', 'The Index recovered Pell’s lens.']],
  'glassbone-07': [
    ['gb07:derailed', 'The recovery train derailed.'],
    ['gb07:departed', 'The train left before the turntable was secured.'],
  ],
  'glassbone-09': [['gb09:seized', 'The receivers took the Bell.']],
  'chitin-06': [['ch06:flooded', 'The water reached the nursery before all three wards were safe.']],
  'chitin-07': [['ch07:nest_lost', 'A nest was lost after the root was severed.']],
  'aurelia-02': [['nursery:frozen', 'A nursery glasshouse froze in the blackout.']],
  'aurelia-04': [['deed:lost', 'The collectors took the original deed.']],
  'aurelia-05': [['rail:lost', 'A train was lost before its passengers could get out.']],
  'aurelia-07': [['vote:lost', 'The creditors took all three battery trays.']],
  'aurelia-08': [['cradle:lost', 'The last nursery cradle was towed away.']],
  'rustborn-02': [['rb02:truck_lost', 'Loss of a paying truck']],
  'rustborn-04': [['rb04:house_lost', 'A house was lost on the crossing.']],
  'rustborn-05': [['rb05:yard_lost', 'Loss of the original Land-Train']],
  'rustborn-08': [['rb08:school_lost', 'All nine school tractors lost']],
  'rustborn-09': [
    ['rb09:school_lost', 'The school was lost before it could bring the miners home.'],
    ['rb09:missed_pass', 'The emergency brake gave out before the loaded Technical reached the passing bay.'],
  ],
};
export function operationLosses(id: CampaignMissionId): CampaignOutcomeRuleDef[] {
  return (losses[id] ?? []).map(([flag, reason], index) => ({
    id: id + ':defeat:' + flag,
    priority: 22 + index,
    reason,
    when: { kind: 'flag_equals', flag, value: true },
  }));
}
