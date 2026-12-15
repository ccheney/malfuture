import { popupText } from '../simTextKeys.js';
import { UNITS, WRECK_SALVAGE_FRACTION, resolveUnitDef } from '../config.js';
import { spawnScrapCrate, type FactionMechanicsSimLike } from './factionMechanics.js';
import type { Simulation, SimUnitState } from '../simulation.js';

export function isVolatileWreck(sim: Simulation, team: number): boolean {
  return Boolean(
    sim.strategy?.getDirectiveBonuses?.(team)?.volatileWrecks ||
    sim.strategy?.getDoctrineBonuses?.(team)?.permanentVolatileWrecks
  );
}

export function depositKillRecoveryScrap(
  sim: Simulation,
  team: number,
  amount: number,
  x: number,
  y: number,
  z: number,
  life: number
): void {
  if (amount <= 0) return;
  const added =
    typeof sim.depositRawScrap === 'function'
      ? sim.depositRawScrap(team, amount, { silent: true, worldX: x, worldZ: z })
      : sim.depositAlloy(team, amount, { silent: true });
  const overflow = Math.round(amount - added);
  if (overflow >= 5 && typeof sim._dropWreckageScrap === 'function') {
    sim._dropWreckageScrap(x, z, overflow);
  }
  const addedRounded = Math.round(added);
  if (addedRounded > 0) {
    sim.popups.push({
      ...popupText('economy.rawScrapPopup', { amount: addedRounded }),
      x,
      y,
      z,
      team,
      color: '#f5c438',
      life,
      maxLife: life,
    });
  }
}

export function recoverVehicleScrap(
  sim: Simulation,
  wreck: Pick<SimUnitState, 'type' | 'team' | 'x' | 'y' | 'z'>,
  team?: number
): void {
  if (team === undefined || !sim.teams[team] || !sim.isEnemyTeam(team, wreck.team)) return;
  const base = wreck.type === 'siege' || wreck.type === 'railgun' || wreck.type === 'mcv' ? 35 : 18;
  const recovered = Math.round(base * (sim.getFaction(team).wreckRecoveryMult ?? 1));
  depositKillRecoveryScrap(sim, team, recovered, wreck.x, wreck.y + 2, wreck.z, 1.1);
}

export function dropUnitSalvage(
  sim: Simulation,
  unit: Pick<SimUnitState, 'x' | 'z' | 'type' | 'team'>,
  isVehicle: boolean,
  attackerTeam?: number
) {
  let pile = null;
  // Every unit leaves WRECK_SALVAGE_FRACTION of its Alloy cost behind as a salvage pile.
  const uDef = resolveUnitDef(unit.type, sim.teams[unit.team]?.faction);
  const uAlloyCost = uDef?.alloyCost || UNITS[unit.type]?.alloyCost || 0;
  if (uAlloyCost > 0) {
    pile = sim._dropWreckageScrap(unit.x, unit.z, Math.round(uAlloyCost * WRECK_SALVAGE_FRACTION));
  }
  const mechSim = sim as unknown as FactionMechanicsSimLike;
  if (isVehicle) {
    spawnScrapCrate(mechSim, unit.x, unit.z, 1);

    if (attackerTeam !== undefined) {
      const rawBonusCrates = sim.relics?.getTeamBonuses?.(attackerTeam)?.bonusScrapCrates;
      const bonusCrates = typeof rawBonusCrates === 'number' ? rawBonusCrates : rawBonusCrates ? 1 : 0;
      const extraFromDoc = sim.strategy?.getDoctrineBonuses?.(attackerTeam)?.permanentVolatileWrecks ? 1 : 0;
      const extraCount = bonusCrates + extraFromDoc;
      for (let ci = 0; ci < extraCount; ci++) {
        const ang = sim.rng.range(0, Math.PI * 2);
        spawnScrapCrate(mechSim, unit.x + Math.cos(ang) * 1.1, unit.z + Math.sin(ang) * 1.1, 1);
      }
    }
  }
  return pile;
}
