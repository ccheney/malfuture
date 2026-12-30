import type { CampaignScenarioEngine } from '../runtime/scenarioEngine.js';
import { FIELD_REVISION } from './scenario.js';

type ConvoyField = {
  campaignRuntime?: Pick<CampaignScenarioEngine, 'scenarioId' | 'getFlag'> | null;
};

// A ship on its approach, a train on its rails or a load on its cable
// should not turn with a drag-selected escort. A direct click still lets
// the player inspect and deliberately reposition one of these units.
export function isCampaignConvoyUnit(sim: unknown, id: number): boolean {
  const rt = (sim as ConvoyField | null)?.campaignRuntime;
  if (!rt || rt.getFlag?.('dw:revision') !== FIELD_REVISION) return false;
  switch (rt.scenarioId) {
    case 'glassbone-04':
      return (
        rt.getFlag('dw:site:car') === id ||
        rt.getFlag('dw:site:twin') === id ||
        rt.getFlag('dw:site:engine') === id ||
        rt.getFlag('dw:site:second') === id ||
        rt.getFlag('dw:site:spare') === id
      );
    case 'aurelia-04':
      return rt.getFlag('dw:site:lathe') === id;
    case 'aurelia-05':
      return rt.getFlag('dw:site:cannon') === id;
    case 'aurelia-09':
      return (
        rt.getFlag('dw:site:flagship') === id ||
        rt.getFlag('dw:site:flight1') === id ||
        rt.getFlag('dw:site:flight2') === id
      );
    case 'rustborn-09':
      return rt.getFlag('dw:site:cradle') === id;
    default:
      return false;
  }
}
