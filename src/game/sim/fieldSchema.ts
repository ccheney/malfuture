import type { SimBuildingState, SimTeamState, SimUnitState } from '../simulation.js';

// A row describes the simulation/save name, compact wire key and inactive value.
// Omitted entries in a complete row clear expired effects. A missing delta row
// leaves the entire entity alone. Never round a timer through its last active tick.
type Field<T extends string = string> = readonly [name: T, wire: string, inactive: number];
const mirror = [
  ['orbitalMirrorTimer', 'om', 0],
  ['orbitalMirrorDmgMult', 'od', 1],
  ['orbitalMirrorRangeMult', 'or', 1],
] as const;
export const unitFields = [
  ...mirror,
  ['corrosionStacks', 'cs', 0],
  ['corrosionTimer', 'ct', 0],
  ['leapCooldown', 'lc', 0],
  ['harpoonCooldown', 'hc', 0],
  ['harpoonedTimer', 'ht', 0],
  ['bountyTimer', 'bt', 0],
  ['thermalMarkTimer', 'tm', 0],
  ['preyMarkTimer', 'pm', 0],
  ['burnTimer', 'br', 0],
  ['burnDps', 'bd', 0],
  ['harpoonSlowMult', 'hs', 1],
  ['morphArmorMult', 'ma', 1],
  ['decoyDamageMult', 'dd', 1],
  ['thermalMarkMult', 'mm', 1],
  ['preyHuntTimer', 'ph', 0],
  ['preySpeedMult', 'ps', 1],
  ['slagSlowTimer', 'sg', 0],
  ['slagSlowMult', 'sm', 1],
  ['magneticSlowTimer', 'mg', 0],
  ['magneticSlowMult', 'ms', 1],
  ['sightJamTimer', 'jt', 0],
  ['sightJamMult', 'jm', 1],
] as const satisfies readonly Field<keyof SimUnitState & string>[];
export const buildingFields = [
  ...mirror,
  ['corrosionStacks', 'cs', 0],
  ['corrosionTimer', 'ct', 0],
  ['thermalMarkTimer', 'tm', 0],
  ['preyMarkTimer', 'pm', 0],
  ['freezeTimer', 'ft', 0],
  ['armorFractureTimer', 'af', 0],
] as const satisfies readonly Field<keyof SimBuildingState & string>[];
export const teamCooldowns = [
  ['recon_sweep', 'recon_sweep', 0],
  ['emp_shockwave', 'emp_shockwave', 0],
  ['catalyst_strike', 'catalyst_strike', 0],
] as const satisfies readonly Field<keyof SimTeamState['powerCooldowns'] & string>[];
export type EffectState<F extends readonly Field[]> = Partial<Record<F[number][0], number>>;

function read(source: object | null | undefined, name: string, fallback: number): number {
  const n = (source as Record<string, unknown> | undefined)?.[name];
  return typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n : fallback;
}

export function copyFields<F extends readonly Field[]>(schema: F, source: object | null | undefined, wire = false) {
  const data: Record<string, number> = {};
  applyFields(schema, data, source, wire);
  return data as Required<EffectState<F>>;
}
export function applyFields(schema: readonly Field[], target: object, source: object | null | undefined, wire = false) {
  const data = target as Record<string, number>;
  for (const [name, key, inactive] of schema) data[name] = read(source, wire ? key : name, inactive);
}
export function packFields(schema: readonly Field[], source: object) {
  let bag: Record<string, unknown> | undefined;
  for (const [name, key, inactive] of schema) {
    const value = read(source, name, inactive);
    if (value !== inactive) (bag ??= {})[key] = value;
  }
  return bag;
}
export function hashFields(schema: readonly Field[], source: object | undefined, feed: (n: number) => void) {
  for (const [name, , inactive] of schema) feed(read(source, name, inactive) * 1e6);
}
