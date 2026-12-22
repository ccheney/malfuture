// Every active effect contributes on its own target chapters. The field
// simulation calls this only for missions with a construction yard.
export function favorSupplies(effectCount: number) {
  return { vitrix: 350 * effectCount, alloy: 150 * effectCount };
}
