import type { BuildingDef, FactionDef, UnitDef } from '../types.js';

type FrozenRules<T> = { readonly [K in keyof T]: FrozenRules<T[K]> };

/** Shared mechanics used to be frozen nested literals. Preserve the same write protection for imported tables. */
export function freezeRules<T extends object>(table: T): FrozenRules<T> {
  for (const child of Object.values(table)) {
    if (child && typeof child === 'object') freezeRules(child);
  }
  return Object.freeze(table) as FrozenRules<T>;
}

type RosterRow<T> = Omit<T, 'allowedFactions'> & { allowedFactions?: readonly string[] };

/** JSON widens faction IDs to strings. Keep the rest of the row statically checked against the game types. */
export function readRoster<T extends UnitDef | BuildingDef>(
  table: Record<string, RosterRow<T>>,
  factions: Record<string, FactionDef>
): Record<string, T> {
  for (const [id, row] of Object.entries(table)) {
    if (row.id !== id) throw new Error('Mismatched roster id ' + id);
    for (const key of [...(row.allowedFactions ?? []), ...Object.keys(row.factionOverrides ?? {})]) {
      if (!Object.hasOwn(factions, key)) throw new Error('Unknown faction ' + key + ' in ' + id);
    }
  }
  return table as Record<string, T>;
}
