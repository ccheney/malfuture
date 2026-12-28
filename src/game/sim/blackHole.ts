/** The gravity vortex. A hole opens, crosses the map along the shared field path and collapses.
 * It drags units inward, strips structures and swallows whatever dies near it, growing as it feeds. */
import { WORLD_SIZE, clamp } from '../../engine/math.js';
import { detonateCrystalsInRadius, type CrystalSimLike } from '../crystalSim.js';
import { FINISH, destructionStyle, type Finish } from '../destructionStyle.js';
import type { ActiveDisasterState, DisasterSimLike } from '../disasterSystem.js';
import type { StructuralBreakup, UnitState } from '../types.js';
import { applyRadialBlastDamage } from '../worldSystemHelpers.js';
import { fieldProgress, vortex, VORTEX_RADIUS, type FieldEvent } from './fieldDisasters.js';
import { displaceGroundUnit } from './groundMotion.js';

/** Shares of the event's duration: the tear opens, the hole stops, then the collapse detonates. */
export const HOLE_OPEN = 0.12;
export const HOLE_CLOSE = 0.92;
export const HOLE_NOVA = 0.945;
const HOLE_END = 0.985;
/** Reach when it has swallowed a district. */
export const VORTEX_MAX_RADIUS = 13.5;

const STEP_SECONDS = 0.05;
/** Share of the pull that takes a ground unit off its tracks. */
const LIFT = 0.3;
const TEARS = 64;
const TEAR = (HOLE_CLOSE - HOLE_OPEN) / TEARS;
const TEARS_PER_PULSE = 4;
const PULLED = { projectile: 'singularity', isDisaster: true, bypassArmor: true };
const BLASTED = { projectile: 'shell', isDisaster: true };
/** Scenery fails from the middle out. Share of the reach, and damage each second. */
const SHEAR = [
  [0.4, 420],
  [0.92, 300],
  [1.2, 90],
] as const;

type Sound = (kind: string, x: number, z: number) => void;
type Hole = FieldEvent & { radius: number };
type Drone = { x: number; z: number; hp: number };
export type BlackHoleWorld = DisasterSimLike & {
  structuralBreakups?: StructuralBreakup[];
  repairDrones?: Drone[];
  unitRepairDrones?: Drone[];
  _splashScenery?: (x: number, z: number, radius: number, dmg: number, attacker: null, hit: object) => void;
  _applyWeaponDamage?: (target: Drone, dmg: number, hit: object, attacker: null) => void;
};

const settle = (v: number) => Math.round(v * 1e8) / 1e8;

/** 1 at the horizon, 0 at the edge of its reach. */
export function gravityAt(distance: number, reach: number): number {
  return clamp(1 - distance / reach, 0, 1);
}

/** Whatever breaks inside the reach of an open hole falls into it, even when a burning neighbour broke it. */
export function finishAt(sim: object, x: number, z: number, projectile?: string): Finish {
  const d = (sim as { disasters?: { activeDisaster?: ActiveDisasterState | null } }).disasters?.activeDisaster;
  if (d?.type === 'gravity_vortex') {
    const at = fieldProgress(d);
    const hole = vortex(d, at);
    const near = (hole.x - x) ** 2 + (hole.z - z) ** 2 < (d.radius * 1.3) ** 2;
    if (near && at >= HOLE_OPEN && at < HOLE_NOVA) return FINISH.gravity;
  }
  return destructionStyle(projectile);
}

function hold(u: UnitState): number {
  return clamp(0.95 / (u.radius || 0.8), 0.55, 1.3);
}

function carry(sim: BlackHoleWorld, u: UnitState, dx: number, dz: number, lifted = false): boolean {
  const x = settle(clamp(u.x + dx, 1, WORLD_SIZE - 1));
  const z = settle(clamp(u.z + dz, 1, WORLD_SIZE - 1));
  if (!u.flying) return displaceGroundUnit(sim as never, u as never, x, z, lifted);
  u.x = x;
  u.z = z;
  return true;
}

function drag(sim: BlackHoleWorld, d: Hole, from: number, at: number, dt: number): void {
  if (at < HOLE_OPEN || at > HOLE_END) return;
  const blown = at >= HOLE_NOVA;
  const reach = d.radius + (blown ? 3 : 0);
  const strength = clamp((at - HOLE_OPEN) / 0.04, 0, 1) * (at > HOLE_CLOSE ? 1.7 : 1);
  const hole = vortex(d, at),
    was = vortex(d, Math.max(from, HOLE_OPEN));
  for (const u of sim.units ?? []) {
    if (!u || u.hp <= 0 || u.garrisonedIn) continue;
    const dx = hole.x - u.x,
      dz = hole.z - u.z;
    const distance = Math.sqrt(dx * dx + dz * dz);
    if (distance >= reach) continue;
    const g = gravityAt(distance, reach);
    // Units right in the middle leave it in a direction of their own.
    const centred = distance < 0.05;
    const nx = centred ? Math.round(Math.cos(u.id * 2.4) * 1e6) / 1e6 : dx / distance,
      nz = centred ? Math.round(Math.sin(u.id * 2.4) * 1e6) / 1e6 : dz / distance;
    const grip = hold(u) * dt;
    if (blown) {
      const out = -13 * g * grip;
      carry(sim, u, nx * out, nz * out);
      continue;
    }
    const pull = Math.min(distance, (1.2 + 9 * g * g) * strength * grip);
    const swirl = distance < 0.4 ? 0 : (0.8 + 5 * g) * strength * grip;
    // It moves on faster than it pulls, so whatever it has caught travels with it.
    const haul = clamp(g * 1.9 * strength, 0, 1);
    const ix = nx * pull + (hole.x - was.x) * haul,
      iz = nz * pull + (hole.z - was.z) * haul;
    // Close in, tracks leave the ground, and a wall no longer holds a unit back. It still needs a legal place to be.
    const lifted = g > LIFT;
    if (carry(sim, u, ix - nz * swirl, iz + nx * swirl, lifted)) continue;
    if (carry(sim, u, ix, iz, lifted) || carry(sim, u, -nz * swirl, nx * swirl, lifted) || !lifted) continue;
    for (let hop = 1; hop <= 4 && hop < distance; hop++) if (carry(sim, u, nx * hop, nz * hop, true)) break;
  }
}

function shear(sim: BlackHoleWorld, d: Hole, at: number, dt: number): void {
  const { x, z } = vortex(d, at);
  const reach = d.radius;
  const known = sim.structuralBreakups?.length ?? 0;
  const strain = (g: number, maxHp: number, base: number, share: number) =>
    (base * g + share * maxHp * g * Math.sqrt(g)) * dt;

  const units = sim.units ?? [];
  for (let i = units.length - 1; i >= 0; i--) {
    const u = units[i];
    if (!u || u.hp <= 0 || u.garrisonedIn) continue;
    const g = gravityAt(Math.sqrt((x - u.x) ** 2 + (z - u.z) ** 2), reach + (u.radius || 0.5));
    if (g > 0) sim.damageUnit?.(u, strain(g, u.maxHp || u.hp, 140, 0.8), null, PULLED);
  }
  const buildings = sim.buildings ?? [];
  for (let i = buildings.length - 1; i >= 0; i--) {
    const b = buildings[i];
    if (!b || b.hp <= 0) continue;
    const pad = Math.max(b.w || 1, b.h || 1) * 0.8;
    const g = gravityAt(Math.sqrt((x - b.x) ** 2 + (z - b.z) ** 2), reach + pad);
    if (g > 0) sim.damageBuilding?.(b, strain(g, b.maxHp || b.hp, 90, 0.6), null, PULLED);
  }
  for (const list of [sim.repairDrones, sim.unitRepairDrones]) {
    for (let i = (list?.length ?? 0) - 1; i >= 0; i--) {
      const drone = list![i];
      if (!drone || drone.hp <= 0) continue;
      const g = gravityAt(Math.sqrt((x - drone.x) ** 2 + (z - drone.z) ** 2), reach);
      if (g > 0) sim._applyWeaponDamage?.(drone, strain(g, drone.hp, 120, 0.6), PULLED, null);
    }
  }
  for (const [share, dps] of SHEAR) {
    sim._splashScenery?.(x, z, reach * share, dps * dt, null, PULLED);
  }

  // What has just broken adds to its mass. Radius already goes over the wire.
  const broken = sim.structuralBreakups ?? [];
  let mass = 0;
  for (let i = known; i < broken.length; i++) mass += broken[i].span;
  if (mass > 0) {
    const grown = VORTEX_MAX_RADIUS - (VORTEX_MAX_RADIUS - d.radius) * Math.exp(-mass / 60);
    d.radius = Math.round(grown * 1e3) / 1e3;
  }
}

function pulse(sim: BlackHoleWorld, d: Hole, at: number, index: number, sound: Sound): void {
  const { x, z } = vortex(d, at);
  for (const u of sim.units ?? []) {
    if (!u || u.hp <= 0 || u.garrisonedIn) continue;
    if ((x - u.x) ** 2 + (z - u.z) ** 2 <= d.radius ** 2) {
      u.empTimer = Math.max(u.empTimer ?? 0, u.flying ? 2.4 : 1.85);
    }
  }
  detonateCrystalsInRadius(x, z, d.radius * 0.45, sim as unknown as CrystalSimLike);
  // Overlapping shallow bowls leave one furrow behind it. Below 0.45 they make no impact sound.
  sim.createCrater?.(x, z, 4.4, 0.42);
  sim.pushEffect?.({
    type: 'impact',
    blastProfile: 'debris_puff',
    x,
    y: (sim.map?.getHeightAtWorld?.(x, z) ?? 0) + 0.4,
    z,
    radius: 3.4,
    shake: index === 0 ? 0.9 : 0.42,
    life: 0.5,
    maxLife: 0.5,
  });
  if (index % 4 === 0) sound('ion_thunder', x, z);
}

/** What it swallowed comes back out at once. */
function nova(sim: BlackHoleWorld, d: Hole, sound: Sound): void {
  const { x, z } = vortex(d, HOLE_NOVA);
  const y = sim.map?.getHeightAtWorld?.(x, z) ?? 0;
  const radius = d.radius + 3;
  applyRadialBlastDamage(sim, x, z, radius, 340, {
    unitFalloffSlope: 0.8,
    useEffRadiusForUnitFalloff: true,
    buildingRadiusPad: (b) => Math.max(b.w || 1, b.h || 1) * 0.8,
    buildingDamageMult: 0.8,
    buildingFalloffSlope: 0.8,
    unitMeta: BLASTED,
    buildingMeta: BLASTED,
  });
  sim._splashScenery?.(x, z, radius, 280, null, BLASTED);
  detonateCrystalsInRadius(x, z, radius, sim as unknown as CrystalSimLike);
  sim.createCrater?.(x, z, 7.5, 1.9);
  sim.pushEffect?.({
    type: 'explosion',
    blastProfile: 'emp_plasma',
    x,
    y: y + 1.6,
    z,
    radius: 8.5,
    big: true,
    shake: 1.5,
    life: 1.1,
    maxLife: 1.1,
  });
  sim.lights?.push({
    x,
    y: y + 5,
    z,
    r: 0.72,
    g: 0.62,
    b: 1,
    intensity: 9,
    radius: 38,
    life: 0.7,
    maxLife: 0.7,
  });
  sound('orbital_aftershock', x, z);
  sound('explosion', x, z);
}

/** Long ticks and a restored save cover the same ground as a match at full rate. */
export function advanceHole(sim: BlackHoleWorld, d: Hole, previous: number, sound: Sound): void {
  const now = fieldProgress(d);
  const steps = Math.max(1, Math.ceil(((now - previous) * d.duration) / STEP_SECONDS - 1e-6));
  const span = (now - previous) / steps;
  for (let k = 0; k < steps; k++) {
    const from = previous + span * k,
      to = k === steps - 1 ? now : from + span;
    const reached = (at: number) => from < at && to >= at;
    drag(sim, d, from, to, span * d.duration);
    for (let i = 0; i <= TEARS; i++) {
      const at = HOLE_OPEN + TEAR * i;
      if (!reached(at)) continue;
      if (i % TEARS_PER_PULSE === 0) pulse(sim, d, at, i / TEARS_PER_PULSE, sound);
      shear(sim, d, at, TEAR * d.duration);
    }
    if (reached(HOLE_NOVA)) nova(sim, d, sound);
  }
}

/** Ranks a possible site. City blocks attract it, bases do not, and no yard lies under its path. */
export function scoreHoleSite(sim: BlackHoleWorld, id: number, wx: number, wz: number): number {
  const near = (e: { x: number; z: number }, path: Array<{ x: number; z: number }>, limit: number) =>
    path.some((p) => (p.x - e.x) ** 2 + (p.z - e.z) ** 2 < limit * limit);
  const event = { id, wx, wz, duration: 1, timeLeft: 1 };
  const path = Array.from({ length: 17 }, (_, i) => vortex(event, HOLE_OPEN + i * 0.05));
  let score = 0;
  for (const p of sim.destructibleProps ?? []) {
    if (p?.state === 'intact' && (p.radius ?? 0) >= 1.2 && near(p, path, VORTEX_RADIUS * 0.6)) score += 1;
  }
  for (const b of sim.buildings ?? []) {
    if (!b || b.hp <= 0) continue;
    if (b.type === 'yard' ? near(b, path, VORTEX_MAX_RADIUS + 7) : false) score -= 1000;
    else if (near(b, path, VORTEX_RADIUS)) score -= 4;
  }
  return score;
}
