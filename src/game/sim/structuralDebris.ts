import { combatCueTeam } from './combatCues.js';
import { planAirCrash, landAirCrash } from './airCrash.js';
import { FINISH, type Finish } from '../destructionStyle.js';
import { clamp, TILE_SIZE, WORLD_SIZE } from '../../engine/math.js';
import type { SimBuildingState, SimUnitState, SimProp, Simulation } from '../simulation.js';
import type { StructuralBreakup } from '../types.js';

// A collapse has a bounded number of damaging landings. The host and renderer
// derive the same trajectory endpoints without touching the match RNG.
export const BREAKUP_SECONDS = 2.55;
/** Time for the hole to strip a structure, wind up the pieces and swallow them. */
export const GRAVITY_SECONDS = 5.6;

export function breakupSeconds(b: Pick<StructuralBreakup, 'finish' | 'unit'>): number {
  if (b.finish === FINISH.gravity) return GRAVITY_SECONDS;
  return b.unit ? 1.48 : BREAKUP_SECONDS;
}

function isScenery(source: SimBuildingState | SimProp): source is SimProp {
  return 'propId' in source;
}

export function beginUnitBreakup(sim: Simulation, u: SimUnitState, finish: Finish, attackerTeam?: number): void {
  if (sim.isNetClient || (finish === FINISH.neutral && !u.flying)) return;
  const falls = u.flying && finish !== FINISH.gravity;
  sim.structuralBreakups.push({
    unit: true,
    prop: false,
    finish,
    id: u.id,
    type: u.type,
    team: u.team,
    x: u.x,
    y: u.y,
    z: u.z,
    yaw: u.yaw,
    turretYaw: u.turretYaw,
    vetRank: u.vetRank,
    flying: u.flying,
    concealed: Boolean(
      (u.stealthed || u.concealed || u.inSteamCloud || u.inStealthPark) && !(u.exposedTimer || u.firingRevealTimer)
    ),
    scale: 1,
    span: u.radius,
    buildProgress: 1,
    startedAt: sim.time,
    ...(falls ? { crash: planAirCrash(sim, u), attackerTeam } : {}),
    impacts: falls ? 1 : 0,
    nextImpact: 0,
  });
}

export function beginBreakup(
  sim: Simulation,
  source: SimBuildingState | SimProp,
  attackerTeam: number | undefined,
  finish: Finish,
  structural = true
): void {
  if (sim.isNetClient) return;
  const prop = isScenery(source);
  const span = prop ? clamp(source.radius, 1, 4) : Math.max(source.w, source.h) * TILE_SIZE * 0.5;
  const progress = prop ? 1 : clamp(source.buildProgress ?? 1, 0, 1);
  const collapse: StructuralBreakup = {
    finish,
    id: prop ? source.propId : source.id,
    prop,
    type: source.type,
    team: prop ? -1 : source.team,
    x: source.x,
    y: source.y,
    z: source.z,
    yaw: prop ? (source.baseYaw ?? source.yaw) : Number(source.yaw ?? 0),
    scale: prop ? (source.baseScale ?? source.scale) : 1,
    span,
    buildProgress: progress,
    startedAt: sim.time,
    attackerTeam,
    nextImpact: 0,
    impacts: !structural || finish === FINISH.gravity || progress < 0.25 ? 0 : span >= 3 ? 3 : span >= 1.6 ? 2 : 1,
  };
  if (!prop) {
    collapse.yardTier = source.yardTier;
    collapse.wallTier = source.wallTier;
    collapse.wallMask = source.wallMask;
    collapse.gateOpen = source.gateOpen;
    collapse.wonderStage = source.wonderStage;
    collapse.turretYaw = source.turretYaw;
    collapse.animPhase = source.animPhase;
    collapse.poweredOff = source.poweredOff;
  }
  sim.structuralBreakups.push(collapse);
}

export function debrisLanding(b: StructuralBreakup, index: number) {
  const seed = Math.imul(b.id, 0x9e3779b1) >>> 0;
  const angle = b.yaw + (seed / 4294967296 + index / Math.max(1, b.impacts)) * 2 * Math.PI;
  const reach = (1.65 + 1.27 * b.span) * (1 + 0.15 * (index % 2));
  return {
    x: clamp(b.x + Math.cos(angle) * reach, 0.1, WORLD_SIZE - 0.1),
    z: clamp(b.z + Math.sin(angle) * reach, 0.1, WORLD_SIZE - 0.1),
    at: 0.95 + index * 0.3,
    radius: clamp(1.25 + b.span * 0.3, 1.45, 2.65),
    damage: Math.round((9 + 4 * b.span) * b.buildProgress),
  };
}

export function debrisPuff({ x, z, radius }: ReturnType<typeof debrisLanding>, y: number) {
  return {
    type: 'explosion',
    blastProfile: 'debris_puff',
    x,
    y: y + 0.33,
    z,
    radius,
    shake: 0.13,
    life: 0.59,
    maxLife: 0.59,
  };
}

export function stepStructuralDebris(sim: Simulation): void {
  const list = sim.structuralBreakups;
  if (sim.isNetClient || !list.length) return;
  // A landing may append more collapses. Only process the original prefix this tick.
  const count = list.length;
  let write = 0;
  for (let i = 0; i < count; i++) {
    const b = list[i];
    const age = sim.time - b.startedAt;
    if (b.crash) {
      if (b.nextImpact === 0 && age + 1e-8 >= b.crash.at) {
        b.nextImpact = 1;
        landAirCrash(sim, b, b.crash);
      }
      if (age < b.crash.at + 1.48) list[write++] = b;
      continue;
    }
    while (b.nextImpact < b.impacts) {
      const hit = debrisLanding(b, b.nextImpact);
      if (age + 1e-8 < hit.at) break;
      b.nextImpact++;
      const { x, z, radius, damage } = hit;
      const y = sim.map.getHeightAtWorld(x, z);
      const attacker =
        b.attackerTeam == null ? null : { team: b.attackerTeam, kind: 'debris', weapon: { projectile: 'debris' } };
      sim.pushEffect(debrisPuff(hit, y));
      const team = combatCueTeam(attacker);
      const victimTeam = combatCueTeam(b);
      sim.pushAudioEvent('explosion', { x, z, radius, big: false, team, victimTeam });
      sim._emitAudioEvent({
        kind: 'explosion',
        blastKind: 'debris_puff',
        size: 'small',
        wx: x,
        wz: z,
        team,
        victimTeam,
      });
      sim._applyCollateralAoE(x, z, radius, damage, attacker);
      sim._damageNearbyProps(x, z, radius, damage, attacker);
    }
    if (age < breakupSeconds(b)) list[write++] = b;
  }
  for (let j = count; j < list.length; j++) list[write++] = list[j];
  list.length = write;
}

// World objects have their own ID namespaces and sometimes string IDs.
// Keep one event per structure even for a bridge built from many deck spans.
export function breakWorldStructure(
  sim: { structuralBreakups?: StructuralBreakup[]; time?: number } | null | undefined,
  entity: { id: string | number; x: number; y: number; z: number; yaw?: number },
  type: string,
  span: number,
  finish: Finish,
  attackerTeam?: number,
  deckLength?: number
): void {
  if (!sim?.structuralBreakups) return;
  const key = type + ':' + entity.id;
  let hash = 0;
  for (let i = 0; i < key.length; i++) hash = (Math.imul(hash, 31) + key.charCodeAt(i)) | 0;
  sim.structuralBreakups.push({
    world: true,
    prop: false,
    id: -1 - (hash >>> 0),
    type,
    span,
    finish,
    team: -1,
    x: entity.x,
    y: entity.y,
    z: entity.z,
    yaw: entity.yaw ?? 0,
    scale: 1,
    buildProgress: 1,
    startedAt: sim.time ?? 0,
    impacts: span < 1 || finish === FINISH.gravity ? 0 : span >= 3 ? 3 : 2,
    nextImpact: 0,
    attackerTeam,
    deckLength,
  });
}
