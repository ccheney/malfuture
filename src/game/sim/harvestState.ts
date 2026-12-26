import type { HarvesterComponent } from './unitComponents.js';

// The host's unreachable resource memo affects its next choice after a reload.
// Save entries by value so live changes cannot mutate an earlier snapshot.
export function packHarvest(worker: HarvesterComponent | null) {
  if (!worker) return undefined;
  return {
    ...(worker.badCrystalCooldown.size ? { crystals: [...worker.badCrystalCooldown] } : {}),
    ...(worker.badScrapCooldown.size ? { scrap: [...worker.badScrapCooldown] } : {}),
    capacity: worker.cargoCapacity,
    rate: worker.harvestRate,
    unload: worker.unloadTimer,
    scoop: worker.scoopPhase,
  };
}
export type HarvestState = NonNullable<ReturnType<typeof packHarvest>>;

function applyCooldown(target: Map<number, number>, entries: Array<[number, number]> | undefined) {
  target.clear();
  if (!Array.isArray(entries)) return;
  for (const row of entries) {
    if (Array.isArray(row) && Number.isSafeInteger(row[0]) && Number.isFinite(row[1])) target.set(row[0], row[1]);
  }
}

export function applyHarvest(worker: HarvesterComponent | null, data?: HarvestState) {
  if (!worker) return;
  applyCooldown(worker.badCrystalCooldown, data?.crystals);
  applyCooldown(worker.badScrapCooldown, data?.scrap);
  if (!data) return;
  if (Number.isFinite(data.capacity)) worker.cargoCapacity = data.capacity;
  if (Number.isFinite(data.rate)) worker.harvestRate = data.rate;
  if (Number.isFinite(data.unload)) worker.unloadTimer = data.unload;
  if (Number.isFinite(data.scoop)) worker.scoopPhase = data.scoop;
}
