import type { CampaignScenarioEngine } from '../runtime/scenarioEngine.js';
import { FIELD_REVISION } from './scenario.js';

export type WorkshopRuntime = Pick<CampaignScenarioEngine, 'scenarioId' | 'getFlag' | 'setFlag'>;

export function hasRollingGarage(rt: WorkshopRuntime | null | undefined): rt is WorkshopRuntime {
  return (
    (rt?.scenarioId === 'rustborn-04' || rt?.scenarioId === 'rustborn-05' || rt?.scenarioId === 'rustborn-08') &&
    rt.getFlag('dw:revision') === FIELD_REVISION
  );
}

/** A successful conversion removes the source from the entity index. Keep its
 * exact successor in the field snapshot. Player selections stay local. */
export function workshopChanged(
  rt: WorkshopRuntime | null | undefined,
  team: number,
  facility: string,
  source: number,
  target: number
): void {
  if (team === 0 && facility === 'factory' && hasRollingGarage(rt)) rt.setFlag('dw:workshop:' + source, target);
}

export function workshopSuccessor(rt: WorkshopRuntime, id: number): number {
  // A single rendered frame may cover both conversions. IDs only advance.
  let next = rt.getFlag('dw:workshop:' + id);
  while (typeof next === 'number' && next > id) {
    id = next;
    next = rt.getFlag('dw:workshop:' + id);
  }
  return id;
}
