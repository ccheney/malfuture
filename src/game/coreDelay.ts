import type { Simulation } from './simulation.js';
import { isCommandCoreReserved } from './sim/commandCore.js';
import { WORLD_SIZE } from '../engine/math.js';
import { formatSimTextFallback, simText } from './simTextKeys.js';

export const CORE_DELAY_SECONDS = 60;
export const MAX_CORE_SACRIFICES = 3;
export type DelayKind = 'wonder' | 'sacred' | 'siege_clock';
export type CoreDelayPayload = { kind: DelayKind; coreId: number; targetTeam: number; buildingId: number };
type Offer = { remaining: number; banked: number; payload: CoreDelayPayload | null };
type Clock = { active?: boolean; team?: number; timeLeft?: number; buildingId?: number | null };
type Seat = {
  defeated?: boolean;
  surrendered?: boolean;
  isWaveDirector?: boolean;
  allianceTeam?: number;
  siegeRole?: string;
};
type Socket = { id: number; socketTeam?: number; socketBuildingId?: number | null; carrierId?: number | null };
interface DelayWorld {
  gameMode?: string;
  gameOver?: boolean;
  teams?: readonly Seat[];
  isEnemyTeam?: (a: number, b: number) => boolean;
  mutators?: { wonders?: boolean; relics?: boolean; sacredVictory?: boolean };
  strategy?: { wonderVictory?: Clock };
  worldMechanics?: { sacredVictory?: Clock };
  relics?: { relics?: readonly Socket[]; sacrifices?: number[] };
  monolithSiege?: {
    active?: boolean;
    defenderTeams?: readonly number[];
    clockRemainingSec?: number;
    reliefArrived?: boolean;
  };
}

function activeClock(sim: DelayWorld, kind: DelayKind): Clock | null | undefined {
  switch (kind) {
    case 'wonder':
      return sim.mutators?.wonders === false ? null : sim.strategy?.wonderVictory;
    case 'sacred':
      return sim.mutators?.sacredVictory === false ? null : sim.worldMechanics?.sacredVictory;
    case 'siege_clock': {
      const siege = sim.monolithSiege;
      if (!siege?.active || siege.reliefArrived || sim.gameMode !== 'monolith_siege') return null;
      const team = siege.defenderTeams?.find((id) => sim.teams?.[id] && !sim.teams[id].defeated);
      return { active: true, team, timeLeft: siege.clockRemainingSec };
    }
  }
}

/** Shared by the HUD, AI and host. Only public clocks and the acting
 * player's own vaults are needed to decide which action to offer. */
export function coreDelayOffer(world: unknown, team: number, kind: DelayKind): Offer | null {
  const sim = world as DelayWorld | null;
  if (!sim || sim.gameOver || !Number.isSafeInteger(team) || team < 0 || sim.mutators?.relics === false) return null;
  const actor = sim.teams?.[team];
  if (!actor || actor.defeated || actor.surrendered || actor.isWaveDirector) return null;
  if (kind === 'siege_clock' && actor.siegeRole !== 'attacker') return null;
  const clock = activeClock(sim, kind);
  if (!clock?.active || clock.timeLeft == null || !Number.isFinite(clock.timeLeft) || clock.timeLeft <= 0) return null;
  const targetTeam = clock.team;
  if (targetTeam == null || targetTeam < 0 || !Number.isSafeInteger(targetTeam) || targetTeam === team) return null;
  const target = sim.teams?.[targetTeam];
  if (!target || target.defeated || target.surrendered) return null;
  const hostile =
    sim.isEnemyTeam?.(team, targetTeam) ?? (actor.allianceTeam ?? team) !== (target.allianceTeam ?? targetTeam);
  if (!hostile) return null;
  const buildingId = kind === 'wonder' ? clock.buildingId : 0;
  if (buildingId == null || !Number.isSafeInteger(buildingId) || (kind === 'wonder' && buildingId <= 0)) return null;
  const remaining = Math.max(0, MAX_CORE_SACRIFICES - (sim.relics?.sacrifices?.[team] ?? 0));
  let banked = 0,
    coreId = 0;
  for (const r of sim.relics?.relics ?? []) {
    if (r.socketTeam !== team || r.socketBuildingId == null || r.carrierId != null) continue;
    if (isCommandCoreReserved(sim, team, r.id)) continue;
    banked++;
    if (!coreId || r.id < coreId) coreId = r.id;
  }
  return { remaining, banked, payload: remaining > 0 && coreId > 0 ? { kind, targetTeam, buildingId, coreId } : null };
}

export function validDelayPayload(value: unknown): value is CoreDelayPayload {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const p = value as CoreDelayPayload;
  return (
    Object.keys(value).length === 4 &&
    ['kind', 'targetTeam', 'buildingId', 'coreId'].every((k) => Object.hasOwn(value, k)) &&
    (p.kind === 'wonder' || p.kind === 'sacred' || p.kind === 'siege_clock') &&
    Number.isSafeInteger(p.coreId) &&
    p.coreId > 0 &&
    Number.isSafeInteger(p.targetTeam) &&
    p.targetTeam >= 0 &&
    Number.isSafeInteger(p.buildingId) &&
    (p.kind === 'wonder' ? p.buildingId > 0 : p.buildingId === 0)
  );
}

export function coreDelayAllowed(sim: Simulation, team: number, payload: unknown): payload is CoreDelayPayload {
  if (!validDelayPayload(payload)) return false;
  const action = coreDelayOffer(sim, team, payload.kind)?.payload;
  if (
    !action ||
    action.targetTeam !== payload.targetTeam ||
    action.buildingId !== payload.buildingId ||
    action.coreId !== payload.coreId
  )
    return false;
  if (payload.kind === 'wonder') {
    const b = sim.buildingById.get(action.buildingId);
    if (!b || b.type !== 'wonder' || b.team !== action.targetTeam || b.hp <= 0) return false;
  }
  const id = sim.relics.relics.find((r) => r.id === payload.coreId)?.socketBuildingId;
  const vault = id != null ? sim.buildingById.get(id) : null;
  return !!vault && vault.team === team && vault.hp > 0 && (vault.type === 'yard' || vault.type === 'tech');
}

/** The host consumes the exact Core offered on this card. A duplicate
 * command cannot silently consume the next Core in the vault. */
export function executeCoreDelay(sim: Simulation, team: number, payload: unknown): boolean {
  if (sim.isNetClient || !coreDelayAllowed(sim, team, payload)) return false;
  if (payload.kind === 'siege_clock') {
    const siege = sim.monolithSiege;
    if (!siege || !sim.relics.sacrificeCore(team, payload.coreId)) return false;
    siege.clockRemainingSec += CORE_DELAY_SECONDS;
    siege.markNetDirty();
  } else {
    const clock = payload.kind === 'wonder' ? sim.strategy.wonderVictory : sim.worldMechanics.sacredVictory;
    if (!clock || typeof clock.timeLeft !== 'number' || !sim.relics.sacrificeCore(team, payload.coreId)) return false;
    clock.timeLeft += CORE_DELAY_SECONDS;
    (payload.kind === 'wonder' ? sim.strategy : sim.worldMechanics).markNetDirty();
  }
  const message = simText('alert.coreSacrificed');
  sim.pushAlert('core_delay', formatSimTextFallback(message), WORLD_SIZE / 2, WORLD_SIZE / 2, team, message);
  return true;
}
