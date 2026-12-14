interface RepairBudget {
  teams?: readonly { alloy?: number; alloyDrain?: number }[];
}

/** Buy only the HP that can be funded now. All repair providers use the
 * same Alloy meter, including field assistance to an allied building. */
export function spendRepairAlloy(
  sim: RepairBudget | null | undefined,
  team: number,
  hpToHeal: number,
  alloyPerHp: number,
  dt: number
): number {
  const ts = sim?.teams?.[team];
  const available = ts?.alloy ?? 0;
  if (!ts || !(available > 0) || !(hpToHeal > 0) || !Number.isFinite(hpToHeal) || !(alloyPerHp > 0) || !(dt > 0))
    return 0;
  const fullCost = hpToHeal * alloyPerHp;
  const paid = Math.min(available, fullCost);
  ts.alloy = available - paid;
  ts.alloyDrain = (ts.alloyDrain ?? 0) + paid / dt;
  return paid === fullCost ? hpToHeal : paid / alloyPerHp;
}
