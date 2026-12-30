/** Shared, read-only production and retirement checks for fleet command vehicles. */
import { UNITS } from '../config.js';
import type { SimBuildingState, SimUnitState, Simulation } from '../simulation.js';
import { getBuildingEdgeDist } from '../worldSystemHelpers.js';

export const CORE_SOCKET_DISTANCE = 4.5;

export interface CommandCoreOffer {
  /** Positive vault ID, zero for a sealed reactor, null when none can be reserved. */
  coreId: number | null;
  /** Base prices, before the player's unit cost modifiers. */
  cost: number;
  alloyCost: number;
  popCost: number;
  banked: number;
  ascendance: boolean;
}

export function isCommandCoreReserved(world: unknown, team: number, coreId: number): boolean {
  const sim = world as Simulation;
  return !!sim.teams?.[team]?.queues?.vehicle?.some(
    (item) => item.type === 'leviathan' && item.commandCoreId === coreId
  );
}

function liveVault(sim: Simulation, team: number, id: number): boolean {
  const b = sim.buildingById?.get(id) ?? sim.buildings?.find((b) => b.id === id);
  return !!b && b.team === team && (b.type === 'yard' || b.type === 'tech') && b.hp > 0 && (b.buildProgress ?? 1) >= 1;
}

export function commandCoreOffer(world: unknown, team: number): CommandCoreOffer {
  const sim = world as Simulation;
  // Only the match rule decides access. A heist or a temporarily empty map never unlocks a reactor.
  if (sim.mutators?.relics === false || sim.campaignRuntime?.getFlag?.('dw:storyCore') === true) {
    return {
      coreId: 0,
      cost: 16000,
      alloyCost: 4500,
      popCost: UNITS.leviathan.popCost ?? 12,
      banked: 0,
      ascendance: false,
    };
  }
  let coreId: number | null = null;
  let banked = 0;
  for (const core of sim.relics?.relics ?? []) {
    if (core.socketTeam !== team || core.socketBuildingId == null || core.carrierId != null) continue;
    if (!liveVault(sim, team, core.socketBuildingId)) continue;
    banked++;
    if ((coreId === null || core.id < coreId) && !isCommandCoreReserved(world, team, core.id)) coreId = core.id;
  }
  const clock = sim.relics?.ascendance;
  return {
    coreId,
    cost: UNITS.leviathan.cost,
    alloyCost: UNITS.leviathan.alloyCost ?? 0,
    popCost: 0,
    banked,
    ascendance:
      !!clock?.active && (clock.team === team || clock.alliance === (sim.teams?.[team]?.allianceTeam ?? team)),
  };
}

/** The reservation, not current vault inventory, determines the population of a paid job. */
export function queuedPopulation(item: { type?: string; commandCoreId?: number }, standardCost: number): number {
  return item.type === 'leviathan' && (item.commandCoreId ?? 0) > 0 ? 0 : standardCost;
}

/** Recheck the original reservation before production advances, even if a different Core is available. */
export function validCommandCore(sim: Simulation, team: number, coreId: number | undefined): boolean {
  if (sim.mutators.relics === false || sim.campaignRuntime?.getFlag?.('dw:storyCore') === true) return coreId === 0;
  if (!coreId) return false;
  const core = sim.relics.relics.find((entry) => entry.id === coreId);
  return (
    !!core &&
    core.socketTeam === team &&
    core.carrierId == null &&
    core.socketBuildingId != null &&
    liveVault(sim, team, core.socketBuildingId)
  );
}

export function decommissionTarget(sim: Simulation, team: number, unitId: number) {
  const unit = sim.unitById?.get(unitId) ?? sim.units?.find((u) => u.id === unitId);
  if (
    !unit ||
    unit.type !== 'leviathan' ||
    unit.team !== team ||
    unit.hp <= 0 ||
    !unit.hasRelicId ||
    unit.garrisonedIn != null ||
    sim.gameOver ||
    sim.teams[team]?.defeated ||
    sim.teams[team]?.surrendered
  )
    return null;
  const core = sim.relics.relics.find((entry) => entry.id === unit.hasRelicId);
  if (!core || core.carrierId !== unit.id || core.carrierTeam !== team || core.socketBuildingId != null) return null;
  if (sim.relics.getTeamCoreCount(team) >= sim.relics.getMaxTeamCores()) return null;
  let closest: SimBuildingState | undefined;
  let distance = CORE_SOCKET_DISTANCE;
  for (const b of sim.buildings) {
    if (
      b.team !== team ||
      b.hp <= 0 ||
      b.packing ||
      (b.buildProgress ?? 1) < 1 ||
      (b.type !== 'yard' && b.type !== 'tech')
    )
      continue;
    const d = getBuildingEdgeDist(unit.x, unit.z, b);
    if (d < distance || (d === distance && (!closest || b.id < closest.id))) {
      closest = b;
      distance = d;
    }
  }
  return closest ? { unit, socket: closest } : null;
}

export function canDecommissionLeviathan(world: unknown, team: number, unitId: number): boolean {
  return decommissionTarget(world as Simulation, team, unitId) !== null;
}

/** Retire quietly, without producing a kill, a wreck, or further repair from a micro-drone. */
export function retireCommandVehicle(sim: Simulation, unit: SimUnitState): void {
  sim._clearUnitRepairDronesForOwner(unit.id, false);
  unit._deadHandled = true;
  unit.hp = 0;
  const index = sim.units.indexOf(unit);
  if (index >= 0) sim.units.splice(index, 1);
  sim.unitById.delete(unit.id);
  sim._unitGridBuiltTick = -1;
}
