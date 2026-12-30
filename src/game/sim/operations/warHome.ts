import { makeMissionId, type CampaignHomeVisitId } from '../../campaign/types.js';
import { operationFor } from '../../campaign/deadWeight/book.js';
import { applyWarRoster } from '../../campaign/deadWeight/roster.js';
import { visitForId } from '../../campaign/deadWeight/preparations.js';
import type { Simulation } from '../../simulation.js';
import { spawnCrew } from './encounter.js';
import type { Field } from './types.js';

export function initWarHome(sim: Simulation): boolean {
  const engine = sim.campaignRuntime;
  if (!engine?.getFlag('dw:homeVisit')) return false;
  const visit = visitForId(engine.scenarioId as CampaignHomeVisitId);
  if (!visit) return false;
  // Use the command's initial detachment rules so a visit cannot
  // accidentally inherit a previous match's production or research.
  const detachment = operationFor(makeMissionId(visit.commandId, 1));
  if (detachment) applyWarRoster(sim, detachment);
  if (!engine.getFlag('dw:welcomed')) {
    const party = spawnCrew(sim as Field, 0, visit.arrival, ['scout', 'droid', 'droid']);
    for (const unit of party) sim.setUnitStance(unit.id, 'hold');
    engine.setFlag('dw:welcomed', true);
  }
  return true;
}

export function stepWarHome(sim: Simulation): boolean {
  const engine = sim.campaignRuntime;
  if (!engine?.getFlag('dw:homeVisit')) return false;
  const visit = visitForId(engine.scenarioId as CampaignHomeVisitId);
  if (!visit) return false;
  for (const spot of visit.evidence) {
    const flag = 'dw:visited:' + spot.cell;
    if (engine.getFlag(flag)) continue;
    const p = (sim as Field).map.campaign.cells[spot.cell].worldCenter;
    if (
      sim.units.some(
        (u) => u.team === 0 && !u.dead && u.hp > 0 && !u.garrisonedIn && Math.hypot(u.x - p.x, u.z - p.z) < 12
      )
    ) {
      engine.setFlag(flag, true);
      engine.setFlag('dw:lastEvidence', spot.cell);
    }
  }
  return true;
}
