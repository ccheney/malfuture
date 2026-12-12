import { commons } from './infrastructure/commons.js';
import { crossings } from './infrastructure/crossings.js';
import { waterworks } from './infrastructure/waterworks.js';
import type { CpuMesh, ModelMap } from '../models.js';
import { install } from './workshop.js';
import { roads } from './infrastructure/roads.js';
import { utility } from './infrastructure/utility.js';
import { harbor } from './infrastructure/harbor.js';

export { infrastructureScreens } from './infrastructure/fixtures.js';

export const infrastructureVariants: Record<string, string[]> = {
  highwayGantrySpan: ['expressLaneGantry'],
  crosswalkSignalArch: ['tramPrioritySignal'],
  bridgeSuspensionPylon: ['bridgeDeltaPylon'],
  vendingKioskRow: ['freshJuiceRow'],
  neonLanternArch: ['festivalDiamondArch'],
  spCivicMosaicArch: ['spPorcelainArch'],
  spTimberFootbridge: ['spMosaicFootbridge'],
  spToolShareKiosk: ['spOrchardStand'],
};

export function buildInfrastructure(models: ModelMap<CpuMesh>): void {
  for (const group of [roads, utility, harbor, waterworks, crossings, commons]) {
    for (const [id, build] of Object.entries(group)) install(models, id, build);
  }
}
