import { clamp, WORLD_SIZE } from '../../engine/math.js';
import { SIM_DT } from '../config.js';
import type { Simulation, SimUnitState } from '../simulation.js';
import type { StructuralBreakup } from '../types.js';
import { triggerRustbornNitroCoreBlast, type FactionMechanicsSimLike } from './factionMechanics.js';
import { recoverVehicleScrap, dropUnitSalvage, isVolatileWreck } from './wreckage.js';

type Crash = NonNullable<StructuralBreakup['crash']>;
export const CRASH_LIFT = 0.58;

// Preserve momentum, including sideways drift, with a small asymmetric kick
// from the failing engine. Use the first terrain crossing, even on a ridge.
export function planAirCrash(sim: Simulation, u: SimUnitState): Crash {
  const heavy = u.type === 'dropship';
  const fighter = u.type === 'interceptor';
  const kick = (u.id & 1 ? 1 : -1) * (heavy ? 0.58 : 0.89);
  const drift = fighter ? 3.1 : heavy ? 1.1 : 1.65;
  const yaw = u.yaw;
  const vx = u.vx * 0.52 + Math.sin(yaw) * drift + Math.cos(yaw) * kick;
  const vz = u.vz * 0.52 + Math.cos(yaw) * drift - Math.sin(yaw) * kick;
  const drag = Math.min(1, (fighter ? 6.8 : 4.8) / Math.hypot(vx, vz));
  const g = heavy ? 5.25 : fighter ? 8.8 : 6.4;
  let tick = 0;
  let at: number;
  let x = u.x,
    y = u.y,
    z = u.z;
  do {
    at = ++tick * SIM_DT;
    x = clamp(u.x + vx * drag * at, 2, WORLD_SIZE - 2);
    z = clamp(u.z + vz * drag * at, 2, WORLD_SIZE - 2);
    y = sim.map.getHeightAtWorld(x, z) + u.radius * 0.55;
  } while (at < 1.7 && u.y + CRASH_LIFT * at - 0.5 * g * at * at > y);
  return {
    x,
    y,
    z,
    at,
    nitro: Boolean(u.volatileNitroCore || (u.scrapTier ?? 0) >= 2),
    volatile: isVolatileWreck(sim, u.team),
  };
}

/** Shared by the live collision and the last, presentation-only moments of a mission. */
export function airImpact(type: string, { x, z }: Crash, y: number) {
  const heavy = type === 'dropship';
  const radius = heavy ? 3.85 : type === 'interceptor' ? 2.55 : 3.1;
  return {
    effect: {
      type: 'explosion',
      blastProfile: 'air_crash',
      x,
      y: y + 0.34,
      z,
      radius,
      big: true,
      shake: heavy ? 0.73 : 0.49,
      life: 0.87,
      maxLife: 0.87,
    },
    light: {
      x,
      y: y + 1.3,
      z,
      r: 1,
      g: 0.39,
      b: 0.09,
      intensity: heavy ? 4.2 : 3.4,
      radius: radius * 3,
      life: 0.23,
      maxLife: 0.23,
    },
  };
}

export function landAirCrash(sim: Simulation, b: StructuralBreakup, hit: Crash): void {
  const { x, z } = hit;
  const y = sim.map.getHeightAtWorld(x, z);
  const team = b.attackerTeam;
  const victimTeam = b.team;
  const heavy = b.type === 'dropship';
  const { effect, light } = airImpact(b.type, hit, y);
  const { radius } = effect;
  const damage = heavy ? 76 : b.type === 'interceptor' ? 46 : 60;
  const attacker = team == null ? null : { team, kind: 'debris', weapon: { projectile: 'debris' } };
  // A physical collision, like other falling debris, hurts either side on
  // the ground. It cannot hit other aircraft or create a second unit loss.
  sim.pushEffect(effect);
  sim.pushAudioEvent('explosion', { x, z, radius, big: true, team, victimTeam });
  sim._emitAudioEvent({
    kind: 'explosion',
    blastKind: 'air_impact',
    size: 'large',
    faction: sim._getTeamFactionId(victimTeam),
    team,
    victimTeam,
    wx: x,
    wz: z,
  });
  sim.lights.push(light);
  sim.createCrater(x, z, radius * 0.71, heavy ? 0.94 : 0.69);
  sim._pushWreckage(
    x,
    z,
    heavy ? 1.25 : 0.96,
    sim.teams[victimTeam]?.colorIndex ?? victimTeam,
    Math.atan2(x - b.x, z - b.z)
  );
  sim._alertCivilians(x, z, 18);
  sim._applyCollateralAoE(x, z, radius, damage, attacker, b.id);
  sim._damageNearbyProps(x, z, radius, damage, attacker, 'debris');
  const wreck = { id: b.id, type: b.type, x, y, z, team: victimTeam, hp: 0, maxHp: 0, volatileNitroCore: hit.nitro };
  recoverVehicleScrap(sim, wreck, team);
  dropUnitSalvage(sim, wreck, true, team);
  if (hit.nitro) triggerRustbornNitroCoreBlast(sim as unknown as FactionMechanicsSimLike, wreck, attacker);
  if (hit.volatile) sim._applyCollateralAoE(x, z, 3.2, 65, wreck, b.id, 0, true);
}
