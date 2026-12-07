/**
 * Team tags for combat audio cues. The client uses them to decide whether a fight involves the viewer's
 * team (see `shouldCombatCueHeatMusic` in `../visibilityHelpers.ts`); the simulation never reads them back.
 */

/** The team of a shooter, target or attacker named by a combat cue, or undefined when it has none. */
export function combatCueTeam(entity: { readonly team?: unknown } | null | undefined): number | undefined {
  const team = entity?.team;
  return typeof team === 'number' && Number.isInteger(team) && team >= 0 ? team : undefined;
}
