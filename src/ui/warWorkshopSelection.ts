import { hasRollingGarage, workshopSuccessor } from '../game/campaign/deadWeight/workshop.js';
import type { Simulation } from '../game/simulation.js';

/** Follow the same workshop through a fold, move and redeployment. Never
 * select an unrelated replacement, even if it occupies the original pad. */
export function workshopSelection(
  sim: Pick<Simulation, 'campaignRuntime' | 'localTeam' | 'buildingById' | 'unitById'>,
  selectedIds: number[]
): number[] {
  const rt = sim.campaignRuntime;
  if (sim.localTeam !== 0 || !selectedIds.length || !hasRollingGarage(rt)) return selectedIds;
  let updated: number[] | undefined;
  for (let i = 0; i < selectedIds.length; i++) {
    const id = workshopSuccessor(rt, selectedIds[i]);
    if (id === selectedIds[i]) continue;
    const unit = sim.unitById.get(id);
    const building = sim.buildingById.get(id);
    const owned =
      (unit?.team === 0 && unit.hp > 0 && !unit.dead && unit.type === 'mcv' && unit.packedBuildingType === 'factory') ||
      (building?.team === 0 && building.hp > 0 && building.type === 'factory');
    updated ??= [...selectedIds];
    updated[i] = owned ? id : -1;
  }
  return updated ? [...new Set(updated.filter((id) => id !== -1))] : selectedIds;
}
