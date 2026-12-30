/**
 * Multi-tier & active-work building animation engine for MALFUTURE.
 *
 * Pure, zero-allocation visibility gating (`shouldSkipBuildingPart`) and articulated
 * part kinematics (`computeBuildingPartTransform`) with strict Fog-of-War & observer
 * telemetry purity (`liveTelemetryAllowed`).
 */

import { clamp } from '../math.js';
import { animateAssembly, setAssemblyGate } from './buildingAssembly.js';
import { BUILDINGS, POWERS, UNITS } from '../../game/config.js';
import { armHeightForCarriage, LAUNCHPAD_STACK } from '../../game/launchpadStack.js';
import { numVal, optNum, strVal } from './subRendererCommon.js';
import { advanceDrive, animateDrive, type DriveClock } from './buildingDrives.js';
import type { ModelPartLike, RenderEntityData, RenderSimulationLike } from './programsAndBuffers.js';

export interface BuildingPartTransform {
  rx: number;
  ry: number;
  rz: number;
  tx: number;
  ty: number;
  tz: number;
  sx: number;
  sy: number;
  sz: number;
}

export interface BuildingAnimContext {
  entity: RenderEntityData;
  sim: RenderSimulationLike | null | undefined;
  time: number;
  liveTelemetryAllowed: boolean;
}

interface QueueEntryLike {
  type?: string;
  progress?: number;
  buildTime?: number;
}

interface TeamStateAnimLike {
  credits?: number;
  storageCap?: number;
  alloy?: number;
  alloyStorageCap?: number;
  rawVtx?: number;
  rawVtxCap?: number;
  rawScrap?: number;
  rawScrapCap?: number;
  powerProduced?: number;
  powerConsumed?: number;
  lowPower?: boolean;
  powerFactor?: number;
  powerCooldowns?: {
    catalyst_strike?: number;
    [key: string]: number | undefined;
  };
  queues?: {
    building?: QueueEntryLike[];
    droid?: QueueEntryLike[];
    vehicle?: QueueEntryLike[];
    research?: QueueEntryLike[];
    [key: string]: QueueEntryLike[] | undefined;
  };
}

interface DoomsdaySimLike {
  active?: boolean;
  globalTelemetry?: boolean;
  config?: {
    globalTelemetry?: boolean;
    catalystCooldownSec?: number;
  };
  getCatalystBaseCooldownSec?: () => number;
  launchers?: Map<number, { cooldownRemaining?: number; fullCooldown?: number }>;
}

const SW_CHARGE_SCRATCH = { charge: 0, sinceFire: 999, cooling: false };

function getTeamState(
  entity: RenderEntityData | null | undefined,
  sim: RenderSimulationLike | null | undefined
): TeamStateAnimLike | undefined {
  if (!sim?.teams || !entity) return undefined;
  const idx = numVal(entity.team, 0);
  return sim.teams[idx] as TeamStateAnimLike | undefined;
}

function getDoomsday(sim: RenderSimulationLike | null | undefined): DoomsdaySimLike | null | undefined {
  return (sim as (RenderSimulationLike & { doomsday?: DoomsdaySimLike | null }) | null | undefined)?.doomsday;
}

export function isSuperweaponGlobalTelemetry(sim: RenderSimulationLike | null | undefined): boolean {
  const dd = getDoomsday(sim);
  return Boolean(dd?.globalTelemetry || dd?.config?.globalTelemetry);
}

/**
 * Effective architectural tier for multi-tier building part visibility.
 *  - wall / wallgate / wallturret: wallTier 1..3
 *  - wonder: wonderStage / stage 1..3
 *  - yard: yardTier 1..4
 *  - refinery / extractor: yardTier 1..3
 *  - silo / alloysilo: yardTier 1..2
 */
export function getEffectiveBuildingTier(entity: RenderEntityData | null | undefined): number {
  if (!entity) return 1;
  const bType = strVal(entity.type);
  if (bType === 'wall' || bType === 'wallgate' || bType === 'wallturret') {
    return clamp(Math.floor(numVal(entity.wallTier, 1)), 1, 3);
  }
  if (bType === 'wonder') {
    return clamp(Math.floor(numVal(entity.wonderStage ?? entity.stage, 1)), 1, 3);
  }
  if (bType === 'yard') {
    return clamp(Math.floor(numVal(entity.yardTier, 1)), 1, 4);
  }
  if (bType === 'refinery' || bType === 'extractor') {
    return clamp(Math.floor(numVal(entity.yardTier, 1)), 1, 3);
  }
  if (bType === 'silo' || bType === 'alloysilo') {
    return clamp(Math.floor(numVal(entity.yardTier, 1)), 1, 2);
  }
  return clamp(Math.floor(numVal(entity.yardTier ?? entity.wallTier, 1)), 1, 4);
}

/**
 * Resolve active training progress (0..1) for production buildings (`factory`, `droidbay`, `helipad`).
 * Checks `entity.trainProgress` first (guest network snapshots), then falls back to `teamState.queues` (host sim).
 */
export function getBuildingTrainProgress(
  entity: RenderEntityData | null | undefined,
  sim: RenderSimulationLike | null | undefined
): number {
  if (!entity) return 0;
  const direct = optNum(entity.trainProgress);
  if (direct !== undefined && direct > 0) {
    return clamp(direct, 0, 1);
  }
  const bType = strVal(entity.type);
  const def = BUILDINGS[bType];
  if (!def?.trains) return 0;
  const ts = getTeamState(entity, sim);
  const q = ts?.queues?.[def.trains];
  if (!q || q.length === 0) return 0;
  if (def.trains === 'vehicle') {
    for (let i = 0; i < q.length; i++) {
      const item = q[i];
      if (!item) continue;
      const trainer = (item.type ? UNITS[item.type]?.trainedAt : undefined) || 'factory';
      if (trainer === bType) {
        const bt = numVal(item.buildTime, 0);
        return bt > 0 ? clamp(numVal(item.progress, 0) / bt, 0, 1) : 0;
      }
    }
    return 0;
  }
  const first = q[0];
  if (!first) return 0;
  const bt = numVal(first.buildTime, 0);
  return bt > 0 ? clamp(numVal(first.progress, 0) / bt, 0, 1) : 0;
}

function getRawHopperFill(
  entity: RenderEntityData | null | undefined,
  sim: RenderSimulationLike | null | undefined
): number {
  if (!entity) return 0;
  const ts = getTeamState(entity, sim);
  if (!ts) return 0;
  const bType = strVal(entity.type);
  if (bType === 'refinery') {
    const cap = Math.max(1, numVal(ts.rawVtxCap, 500));
    return clamp(numVal(ts.rawVtx, 0) / cap, 0, 1);
  }
  if (bType === 'extractor') {
    const cap = Math.max(1, numVal(ts.rawScrapCap, 300));
    return clamp(numVal(ts.rawScrap, 0) / cap, 0, 1);
  }
  return 0;
}

function getAlloyFill(
  entity: RenderEntityData | null | undefined,
  sim: RenderSimulationLike | null | undefined
): number {
  const ts = getTeamState(entity, sim);
  if (!ts) return 0;
  const cap = Math.max(1, numVal(ts.alloyStorageCap, 600));
  return clamp(numVal(ts.alloy, 0) / cap, 0, 1);
}

function isSleeperConcealed(entity: RenderEntityData | null | undefined): boolean {
  if (!entity) return false;
  if (entity.sleeperState === 'sprung' || entity.state === 'sprung') return false;
  return Boolean(
    entity.stealthed ||
    entity.sleeperState === 'armed' ||
    entity.sleeperState === 'concealed' ||
    entity.state === 'armed'
  );
}

function isResearchActive(ts: TeamStateAnimLike | undefined): boolean {
  return Boolean(ts?.queues?.research && ts.queues.research.length > 0);
}

/** Caller has already established live vision. One load sample drives all linked mechanisms. */
function machineLoad(
  b: RenderEntityData,
  sim: RenderSimulationLike | null | undefined,
  team: TeamStateAnimLike | undefined,
  progress?: number
): number {
  if (b.upgradingTier || b.unloading || b.processingActive || b.active) return 1;
  switch (b.type) {
    case 'factory':
    case 'helipad':
    case 'droidbay': {
      const t = progress ?? getBuildingTrainProgress(b, sim);
      return clamp(Math.min(t * 10, (1 - t) * 9), 0, 1);
    }
    case 'repairbay':
      return (b.droneReserve ?? 0) + (b.droneDeployed ?? 0) < (b.droneMax ?? 6) ? 1 : 0;
    case 'power':
    case 'geotap':
    case 'relay_pylon':
      return clamp(
        (team?.powerConsumed ?? 0) / Math.max(1, team?.powerProduced ?? 100) +
          (b.furnaceStacks ?? 0) * 0.14 +
          (b.harmonicTier ?? 0) * 0.12,
        0.28,
        1
      );
    case 'silo':
      return clamp((team?.credits ?? 0) / Math.max(1, team?.storageCap ?? 1500), 0, 1);
    case 'alloysilo':
      return getAlloyFill(b, sim);
    case 'yard':
      return team?.queues?.building?.length ? 1 : 0;
    case 'tech':
      return isResearchActive(team) ? 1 : 0;
    case 'launchpad':
      return b.rocketStage === 'building_sat' || b.rocketStage === 'building_rocket' || b.rocketStage === 'launching'
        ? 1
        : 0;
    case 'wonder':
      return getEffectiveBuildingTier(b) / 3;
    default:
      return clamp((b.charge ?? 0) + (b.recoil ?? 0), 0, 1);
  }
}

export function sampleBuildingDrive(
  renderer: object,
  entity: RenderEntityData,
  sim: RenderSimulationLike | null | undefined,
  time: number,
  reduced: boolean
): DriveClock {
  const team = getTeamState(entity, sim);
  const off = entity.poweredOff || (entity.buildProgress ?? 1) < 1 || (entity.empTimer ?? 0) > 0;
  const speed = off ? 0 : team?.lowPower || entity.lowPower ? 0.35 : clamp(team?.powerFactor ?? 1, 0.25, 1.25);
  const progress = off ? 0 : getBuildingTrainProgress(entity, sim);
  return advanceDrive(
    renderer,
    entity,
    time,
    off ? 0 : machineLoad(entity, sim, team, progress),
    speed,
    reduced,
    progress
  );
}

function parseIndexedRole(role: string, prefix: string, maxIdx: number): number {
  if (role.length !== prefix.length + 1 || !role.startsWith(prefix)) return -1;
  const idx = role.charCodeAt(prefix.length) - 48;
  return idx >= 0 && idx <= maxIdx ? idx : -1;
}

function readSuperweaponCharge(
  entity: RenderEntityData,
  sim: RenderSimulationLike | null | undefined,
  ts: TeamStateAnimLike | undefined,
  out: { charge: number; sinceFire: number; cooling: boolean }
): void {
  const dd = getDoomsday(sim);
  let fullCd = dd?.active
    ? (dd.getCatalystBaseCooldownSec?.() ?? dd.config?.catalystCooldownSec ?? 45)
    : (POWERS.catalyst_strike?.cooldown ?? 90);
  let cdRem = numVal(ts?.powerCooldowns?.catalyst_strike, 0);

  if (dd?.launchers && entity.id !== undefined) {
    const rec = dd.launchers.get(entity.id);
    if (rec) {
      cdRem = Math.max(0, numVal(rec.cooldownRemaining, cdRem));
      fullCd = Math.max(1, numVal(rec.fullCooldown, fullCd));
    }
  }
  const directRem = optNum(entity.cooldownRemaining);
  if (directRem !== undefined) {
    cdRem = Math.max(0, directRem);
    const directFull = optNum(entity.fullCooldown);
    if (directFull !== undefined && directFull > 0) fullCd = directFull;
  }

  const safeFull = Math.max(1, fullCd);
  out.charge = clamp(1.0 - cdRem / safeFull, 0, 1);
  out.cooling = cdRem > 0;
  out.sinceFire = cdRem > 0 ? Math.max(0, safeFull - cdRem) : 999;
}

/**
 * Pure visibility gating for multi-tier, upgrade-rig, work-stage, cargo, and tactical parts.
 * Does NOT require WebGL VAO presence so it works identically in unit tests, iconBaker, and GPU passes.
 */
export function shouldSkipBuildingPart(
  part: ModelPartLike | null | undefined,
  entity: RenderEntityData | null | undefined,
  sim: RenderSimulationLike | null | undefined,
  liveTelemetryAllowed: boolean
): boolean {
  if (!part) return true;
  const role = part.role || 'body';
  const tier = getEffectiveBuildingTier(entity);
  if ((part.minTier !== undefined && tier < part.minTier) || (part.maxTier !== undefined && tier > part.maxTier)) {
    return true;
  }
  // A numbered mechanism replaces its predecessor as the roofline changes.
  if (role.startsWith('drive')) {
    const stage = role.charCodeAt(role.length - 1) - 48;
    return stage >= 1 && stage <= 4 && stage !== tier;
  }

  // Directional wall connectors
  if (role === 'connN') return !(numVal(entity?.wallMask, 0) & 1);
  if (role === 'connE') return !(numVal(entity?.wallMask, 0) & 2);
  if (role === 'connS') return !(numVal(entity?.wallMask, 0) & 4);
  if (role === 'connW') return !(numVal(entity?.wallMask, 0) & 8);

  // Multi-tier architectural progression
  if (role === 'onlyTier1') return tier >= 2;
  if (role === 'onlyTier2') return tier !== 2;
  if (role === 'onlyTier3') return tier !== 3;
  if (role === 'onlyTier4') return tier !== 4;
  if (role === 'tier2') return tier < 2;
  if (role === 'tier3') return tier < 3;
  if (role === 'tier4') return tier < 4;
  // Tall crowning holo halo on Command Yards only appears once the T3/T4 spire rises to meet it
  if (role === 'holo' && entity?.type === 'yard' && tier < 3) return true;

  // Active upgrade scaffolding rig
  if (role === 'upgradeRig') {
    return !(liveTelemetryAllowed && numVal(entity?.upgradingTier, 0) > 0 && numVal(entity?.upgradeProgress, 0) > 0);
  }

  // Live workpieces and the shuttle welding collar only exist during an active job.
  if (role === 'workUnit' || role === 'workDroid' || role === 'workAir' || role === 'weldRing') {
    if (
      !liveTelemetryAllowed ||
      entity?.poweredOff ||
      (entity?.empTimer ?? 0) > 0 ||
      (entity?.buildProgress ?? 1) < 1
    ) {
      return true;
    }
    if (role === 'weldRing') return entity?.rocketStage !== 'building_rocket';
    const progress = getBuildingTrainProgress(entity, sim);
    return progress <= 0.01 || progress >= 1;
  }

  // Launchpad payload crane always visible
  if (role === 'payloadCrane') return false;

  // Raw ore/scrap hopper cargo (refinery / extractor)
  if (role === 'hopperCargo') {
    if (!liveTelemetryAllowed) return true;
    return getRawHopperFill(entity, sim) <= 0.01;
  }

  // Alloy ingot stack cargo (alloysilo)
  if (role === 'ingotCargo') {
    if (!liveTelemetryAllowed) return true;
    return getAlloyFill(entity, sim) <= 0.01;
  }

  // Repair bay docked drone slots (droneSlot0..5)
  const droneSlot = parseIndexedRole(role, 'droneSlot', 5);
  if (droneSlot >= 0) {
    if (!liveTelemetryAllowed) return droneSlot >= 3;
    return Math.floor(numVal(entity?.droneReserve, 0)) <= droneSlot;
  }

  // SAM missile cells (missile0..3) — hide spent missiles while reloading
  const missileSlot = parseIndexedRole(role, 'missile', 3);
  if (missileSlot >= 0) {
    if (!liveTelemetryAllowed) return false;
    return numVal(entity?.charge, 1) < (missileSlot + 1) * 0.24;
  }

  // Superweapon capacitor banks always visible
  if (parseIndexedRole(role, 'capBank', 3) >= 0) return false;

  // Sleeper ambush turret/barrels hidden while concealed
  if (
    entity?.type === 'sleeper' &&
    (role === 'popTurret' || role === 'barrel' || role === 'barrelL' || role === 'barrelR') &&
    isSleeperConcealed(entity)
  ) {
    return true;
  }

  return false;
}

function resetTransform(out: BuildingPartTransform): void {
  out.rx = 0;
  out.ry = 0;
  out.rz = 0;
  out.tx = 0;
  out.ty = 0;
  out.tz = 0;
  out.sx = 1;
  out.sy = 1;
  out.sz = 1;
}

/**
 * Zero-allocation articulated transform computation for building parts.
 * Always resets all fields of `out` and never mutates `sim` or `entity`.
 * When `liveTelemetryAllowed` is false, freezes enemy building work animations in a calm
 * resting posture without reading live production, hopper, research, power, or charge telemetry
 * (except superweapon telemetry when `sim.doomsday.globalTelemetry` is enabled).
 */
export function computeBuildingPartTransform(
  part: ModelPartLike,
  entity: RenderEntityData,
  sim: RenderSimulationLike | null | undefined,
  time: number,
  liveTelemetryAllowed: boolean,
  out: BuildingPartTransform,
  drive?: DriveClock,
  joints?: import('./poseSamples.js').JointPose
): void {
  resetTransform(out);

  const role = part.role || 'body';
  if (role === 'body' || role.startsWith('tier') || role.startsWith('onlyTier') || role.startsWith('conn')) return;
  const bType = strVal(entity.type);
  const pose = joints ?? entity;
  const buildProg = optNum(pose.buildProgress);
  const constructing = buildProg !== undefined && buildProg < 1.0;

  // The loading bed stays anchored as the remembered stockpile empties.
  if (bType === 'scrapPile' && role === 'cargo') {
    const fill = clamp(numVal(entity.cargo, 1), 0, 1);
    out.sy = 0.08 + 0.92 * fill;
    out.sx = out.sz = 0.75 + 0.25 * fill;
    return;
  }
  if (bType === 'salvageNode' && role === 'ring') {
    // Slew, brake at the unloading chute, and swing back to the stockpile.
    const sweep = Math.sin(time * 0.41 + numVal(entity.animPhase, 0));
    out.ry = entity.moving ? 1.12 * sweep * (1.35 - 0.35 * sweep * sweep) : 0;
    return;
  }

  // Sleeper camouflage lid / popTurret rest vs sprung posture
  if (bType === 'sleeper') {
    const concealed = isSleeperConcealed(entity);
    if (role === 'camouflageLid') {
      if (!concealed && !constructing) {
        out.rx = -1.18;
        out.ty = 0.08;
      }
      return;
    }
    if (role === 'popTurret') {
      if (concealed || constructing) {
        out.ty = -0.55;
        out.sy = 0.2;
      } else if (liveTelemetryAllowed) {
        out.ry = numVal(pose.turretYaw ?? entity.yaw, 0) - numVal(entity.yaw, 0);
      }
      return;
    }
  }

  // Superweapon parts may animate under globalTelemetry even without active Fog-of-War vision
  const isSuperweaponRole =
    role === 'elevationCradle' ||
    role === 'recoilSled' ||
    role === 'heatVents' ||
    parseIndexedRole(role, 'capBank', 3) >= 0;
  if (isSuperweaponRole) {
    const swAllowed = liveTelemetryAllowed || isSuperweaponGlobalTelemetry(sim);
    if (!swAllowed || constructing || Boolean(entity.poweredOff)) return;
    const ts = getTeamState(entity, sim);
    readSuperweaponCharge(entity, sim, ts, SW_CHARGE_SCRATCH);
    const { charge, sinceFire, cooling } = SW_CHARGE_SCRATCH;
    if (role === 'elevationCradle') {
      if (charge >= 0.99) {
        out.rx = -0.72 + Math.sin(time * 16.0) * 0.008;
      } else if (charge > 0.5) {
        const elevT = clamp((charge - 0.5) / 0.49, 0, 1);
        out.rx = -elevT * 0.72;
      }
      return;
    }
    if (role === 'recoilSled') {
      if (cooling && sinceFire < 3.0) {
        out.tz = -Math.exp(-sinceFire * 2.2) * 0.95;
      } else {
        const directRecoil = numVal(pose.recoil, 0);
        if (directRecoil > 0) out.tz = -Math.abs(directRecoil) * 0.85;
      }
      return;
    }
    if (role === 'heatVents') {
      if (cooling && sinceFire < 3.0) {
        const vent = Math.sin(clamp(sinceFire / 3.0, 0, 1) * Math.PI);
        out.rx = -0.58 * vent;
        out.ty = 0.14 * vent;
      } else if (charge >= 0.85) {
        out.rx = -0.18 * clamp((charge - 0.85) / 0.15, 0, 1);
      }
      return;
    }
    const capIdx = parseIndexedRole(role, 'capBank', 3);
    if (capIdx >= 0) {
      const bankFrac = clamp((charge - capIdx * 0.25) / 0.25, 0, 1);
      out.sy = 0.88 + 0.18 * bankFrac + (charge >= 0.99 ? 0.04 * Math.sin(time * 8.0 + capIdx) : 0);
      out.ty = 0.06 * bankFrac;
      return;
    }
  }

  // Strict Fog-of-War purity: calm resting posture when live telemetry is disallowed
  if (!liveTelemetryAllowed) {
    if (role === 'cargo' && bType === 'silo') {
      out.sy = 0.5;
    } else if (role === 'catchCarriage') {
      out.ty = constructing ? 0 : 2.2;
    } else if (role === 'chopstickL') {
      out.ry = constructing ? 0 : -0.42 * 0.75;
    } else if (role === 'chopstickR') {
      out.ry = constructing ? 0 : 0.42 * 0.75;
    }
    return;
  }

  const ts = getTeamState(entity, sim);
  const poweredOff = Boolean(entity.poweredOff) || constructing || (entity.empTimer ?? 0) > 0;
  const eFaction = strVal(entity.faction);
  const lowPower = Boolean(entity.lowPower || ts?.lowPower || (eFaction && sim?.lowPower?.[eFaction]));
  const powerFactor = poweredOff ? 0.0 : lowPower ? 0.35 : clamp(numVal(ts?.powerFactor, 1.0), 0.25, 1.25);
  const seed = numVal(entity.id, 0) * 1.37;
  const tier = getEffectiveBuildingTier(entity);
  const aimYaw = constructing ? 0 : numVal(pose.turretYaw ?? entity.yaw, 0) - numVal(entity.yaw, 0);

  if (role.startsWith('drive')) {
    if (constructing || (poweredOff && !drive)) return;
    const load = drive?.load ?? machineLoad(entity, sim, ts);
    animateDrive(role, drive?.phase ?? time * powerFactor * (0.8 + 4.4 * load), load, seed, out);
    return;
  }

  // --- Multi-tier upgrade scaffolding ---
  if (role === 'upgradeRig') {
    const upProg = clamp(numVal(entity.upgradeProgress, 0), 0, 1);
    out.sy = clamp(0.15 + 0.85 * upProg, 0.15, 1.0);
    return;
  }

  // --- Resource hoppers, silos, kiln drums, crushers ---
  if (role === 'hopperCargo') {
    const rawFill = getRawHopperFill(entity, sim);
    out.sy = clamp(0.12 + 0.88 * rawFill, 0.12, 1.0);
    if (!poweredOff && (entity.unloading || entity.processingActive)) {
      out.ty = Math.sin(time * 22.0 + seed) * 0.025;
    }
    return;
  }
  if (role === 'ingotCargo') {
    const alloyFill = getAlloyFill(entity, sim);
    out.sy = clamp(0.08 + 0.92 * alloyFill, 0.08, 1.0);
    return;
  }
  if (role === 'cargo') {
    if (bType === 'silo') {
      const cap = Math.max(1, numVal(ts?.storageCap, 1500));
      out.sy = clamp(numVal(ts?.credits, 500) / cap, 0.15, 1.0);
    } else if (bType === 'alloysilo') {
      out.sy = clamp(0.08 + 0.92 * getAlloyFill(entity, sim), 0.08, 1.0);
    }
    return;
  }
  if (role === 'crusher' || role === 'kilnDrum') {
    if (!poweredOff) {
      const active = Boolean(entity.unloading || entity.processingActive);
      out.ry = drive?.phase ?? time * (active ? 5.2 : 0.8) * powerFactor;
      if (role === 'kilnDrum' && active) {
        out.ty = Math.sin(time * 24.0 + seed) * 0.015;
      }
    }
    return;
  }
  if (role === 'stackerCrane') {
    if (!poweredOff && tier >= 2) {
      out.tx = Math.sin(time * 1.1 * powerFactor + seed) * 0.65;
      out.ty = Math.abs(Math.cos(time * 2.2 * powerFactor + seed)) * 0.08;
    }
    return;
  }
  if (role === 'pressureValve') {
    if (!poweredOff) {
      const cap = Math.max(1, numVal(ts?.storageCap, 1500));
      if (numVal(ts?.credits, 0) / cap >= 0.85) {
        const s = Math.sin(time * 9.0 + seed);
        const p = 1.0 + 0.18 * s;
        out.sx = p;
        out.sy = p;
        out.sz = p;
        out.ty = 0.06 * Math.abs(s);
      }
    }
    return;
  }

  // --- Power, yard, relay, geothermal ---
  if (role === 'turbine' || role === 'turbine2') {
    const boost = 1.0 + clamp(numVal(entity.furnaceStacks, 0) * 0.25 + numVal(entity.harmonicTier, 0) * 0.2, 0, 1.5);
    out.ry = drive
      ? (role === 'turbine' ? 1 : -0.76) * drive.phase
      : (role === 'turbine' ? 3.8 : -2.9) * time * powerFactor * boost;
    return;
  }
  if (role === 'heatVent') {
    if (!poweredOff) {
      const gridLoad = numVal(ts?.powerConsumed, 0) / Math.max(1, numVal(ts?.powerProduced, 100));
      const load = clamp(
        gridLoad * 0.6 + numVal(entity.furnaceStacks, 0) * 0.2 + (entity.processingActive ? 0.4 : 0),
        0.15,
        1.2
      );
      const wave = Math.sin(time * 4.2 + seed);
      out.rx = -0.18 * load - 0.08 * load * wave;
      out.ty = 0.04 * load * (0.5 + 0.5 * wave);
    }
    return;
  }
  if (role === 'tetherCore' || role === 'emitterTip') {
    if (!poweredOff) {
      const hBoost = 1.0 + clamp(numVal(entity.harmonicTier, 0) * 0.35 + numVal(entity.furnaceStacks, 0) * 0.2, 0, 1.6);
      out.ry = time * 1.8 * powerFactor * hBoost;
      out.ty = Math.sin(time * 2.8 * hBoost + seed) * 0.09;
      const p = 1.0 + 0.08 * hBoost * Math.sin(time * 5.2 + seed);
      out.sx = p;
      out.sy = p;
      out.sz = p;
    }
    return;
  }
  if (role === 'boreHead') {
    if (!poweredOff) {
      out.ry = time * 6.5 * powerFactor;
      out.ty = Math.sin(time * 3.6 * powerFactor + seed) * 0.14;
    }
    return;
  }
  if (role === 'pumpArm') {
    if (!poweredOff) {
      out.rx = Math.sin(time * 2.4 * powerFactor + seed) * 0.28;
    }
    return;
  }
  if (role === 'ventValve') {
    if (!poweredOff) {
      const pulse = Math.max(0, Math.sin(time * 3.2 * powerFactor + seed));
      out.ty = pulse * 0.12;
      const p = 1.0 + pulse * 0.1;
      out.sx = p;
      out.sy = p;
      out.sz = p;
    }
    return;
  }

  if (bType === 'factory' || bType === 'droidbay' || bType === 'helipad') {
    const tp = drive?.progress ?? (poweredOff ? 0 : getBuildingTrainProgress(entity, sim));
    if (drive && (role === 'bayDoorL' || role === 'bayDoorR' || role === 'musterGate')) {
      setAssemblyGate(role, drive.gate, out);
      return;
    }
    if (animateAssembly(role, bType, tp, time, seed, out)) return;
  }

  // --- Repair bay fab printer & drone slots ---
  if (role === 'fabPrinter') {
    const reserve = numVal(entity.droneReserve, 0);
    const deployed = numVal(entity.droneDeployed, 0);
    const maxCap = Math.max(1, numVal(entity.droneMax, 6));
    if (!poweredOff && reserve + deployed < maxCap) {
      out.tx = Math.sin(time * 4.5 + seed) * 0.28;
      out.tz = Math.cos(time * 3.2 + seed) * 0.22;
      out.ry = Math.sin(time * 2.4 + seed) * 0.35;
    }
    return;
  }
  const droneSlot = parseIndexedRole(role, 'droneSlot', 5);
  if (droneSlot >= 0) {
    if (!poweredOff) {
      out.ty = Math.sin(time * 3.2 + droneSlot * 1.1 + seed) * 0.03;
    }
    return;
  }

  // --- Radar, Launchpad, Tech, Wonder ---
  if (role === 'azimuthBase') {
    out.ry = poweredOff ? 0 : time * 0.72 * powerFactor + seed;
    return;
  }
  if (role === 'radar' || role === 'dish') {
    if (part.parent === 'azimuthBase') {
      out.rx = poweredOff ? 0 : Math.sin(time * 0.9 * powerFactor + seed) * 0.14;
    } else {
      out.ry = poweredOff ? 0 : time * 0.8 * powerFactor;
    }
    return;
  }
  if (role === 'uplinkCore') {
    if (!poweredOff) {
      out.ry = -time * 2.2 * powerFactor;
      const p = 1.0 + 0.1 * Math.sin(time * 4.5 + seed);
      out.sx = p;
      out.sy = p;
      out.sz = p;
    }
    return;
  }
  if (role === 'crane') {
    const active =
      !poweredOff &&
      (Boolean(entity.active) ||
        (ts?.queues?.building?.length ?? 0) > 0 ||
        (ts?.queues?.vehicle?.length ?? 0) > 0 ||
        getBuildingTrainProgress(entity, sim) > 0.01);
    out.ry = active ? Math.sin(time * 1.4) * 0.35 : 0;
    return;
  }
  if (role === 'catchCarriage') {
    // The flight simulation stores offsets in the old scaled pad's coordinates.
    // The new pads are authored at 1:1, including the two moving catch pivots.
    const offset = clamp(numVal(pose.catchCarriageY, 2.2), 0, LAUNCHPAD_STACK.carriageMaxY);
    out.ty = constructing ? 0 : armHeightForCarriage(offset) - LAUNCHPAD_STACK.carriagePivotY;
    return;
  }
  if (role === 'chopstickL' || role === 'chopstickR') {
    const close = constructing ? 0 : clamp(numVal(pose.catchArmClose, 0.25), 0, 1);
    out.ry = (role === 'chopstickL' ? -0.42 : 0.42) * (1 - close);
    return;
  }
  if (role === 'weldRing') {
    const stage = strVal(entity.rocketStage);
    if (!poweredOff && stage === 'building_rocket') {
      const rp = clamp(numVal(pose.rocketProgress, 0), 0, 1);
      const booster = LAUNCHPAD_STACK.boosterHeight * (0.25 + 0.75 * Math.min(rp / 0.55, 1));
      const ship = rp > 0.55 ? LAUNCHPAD_STACK.shipHeight * (0.25 + 0.75 * ((rp - 0.55) / 0.45)) : 0;
      out.ty = booster + ship + LAUNCHPAD_STACK.mountY - (part.pivot?.[1] ?? LAUNCHPAD_STACK.mountY);
      out.ry = time * 2.4 * powerFactor;
    }
    return;
  }
  if (role === 'payloadCrane') {
    const stage = strVal(entity.rocketStage);
    if (!poweredOff) {
      if (stage === 'building_sat') {
        const rp = clamp(numVal(pose.rocketProgress, 0), 0, 1);
        out.ry = Math.sin(rp * Math.PI) * 0.85 + Math.sin(time * 2.2) * 0.08;
        out.ty = -Math.sin(rp * Math.PI) * 0.35;
      } else if (stage === 'ready_to_launch' || stage === 'launching') {
        out.ry = -0.55;
      }
    }
    return;
  }
  if (role === 'umbilicalArm') {
    const stage = strVal(entity.rocketStage);
    if (!poweredOff && (stage === 'ready_to_launch' || stage === 'launching')) {
      const ret = stage === 'launching' ? 1.0 : 0.45;
      out.ry = -0.52 * ret;
      out.rx = -0.18 * ret;
    }
    return;
  }
  if (role === 'ring' || role === 'holo') {
    const rBoost = bType === 'tech' && isResearchActive(ts) ? 2.1 : 1.0;
    out.ry = poweredOff ? 0 : -time * 1.6 * rBoost * powerFactor;
    out.ty = poweredOff ? 0 : Math.sin(time * 2.0) * 0.15;
    return;
  }
  if (role === 'innerRing') {
    if (!poweredOff) {
      const rActive = isResearchActive(ts);
      const rMult = rActive ? 3.2 : 1.0;
      out.ry = time * 2.2 * rMult * powerFactor;
      out.rx = Math.sin(time * 1.6 * rMult + seed) * (rActive ? 0.22 : 0.08);
    }
    return;
  }
  if (role === 'researchCore') {
    if (!poweredOff) {
      const rActive = isResearchActive(ts);
      out.ry = -time * (rActive ? 4.4 : 1.1) * powerFactor;
      out.ty = (rActive ? 0.22 : 0.06) + Math.sin(time * (rActive ? 4.8 : 2.0) + seed) * (rActive ? 0.14 : 0.05);
      const p = rActive ? 1.12 + 0.12 * Math.sin(time * 7.0 + seed) : 1.0;
      out.sx = p;
      out.sy = p;
      out.sz = p;
    }
    return;
  }
  if (role === 'crownRing') {
    if (!poweredOff) {
      const stageMult = tier >= 3 ? 2.4 : tier === 2 ? 1.45 : 0.85;
      out.ry = time * 0.85 * stageMult * powerFactor;
      out.rx = Math.sin(time * 1.1 * stageMult + seed) * (tier >= 3 ? 0.16 : 0.05);
      out.ty = Math.sin(time * 2.2 + seed) * (0.08 + tier * 0.06);
    }
    return;
  }
  if (role === 'apexCore') {
    if (!poweredOff) {
      const stageMult = tier >= 3 ? 2.4 : tier === 2 ? 1.45 : 0.85;
      out.ry = -time * 1.6 * stageMult * powerFactor;
      out.ty = (tier >= 3 ? 0.28 : 0.08) + Math.sin(time * 2.8 + seed) * (0.06 + tier * 0.05);
      const p = 1.0 + (tier >= 3 ? 0.14 : 0.05) * Math.sin(time * 4.5 + seed);
      out.sx = p;
      out.sy = p;
      out.sz = p;
    }
    return;
  }

  // --- Gates, beacons, turrets, defenses ---
  if (applyGateDoorTransform(role, numVal(pose.gateOpen, 0), out)) {
    return;
  }
  if (role === 'beacon') {
    const pulse =
      bType === 'scrapPile'
        ? 1.0 + 0.14 * Math.sin(time * 3.4 + numVal(entity.id, 0))
        : !poweredOff && Boolean(entity.unloading || entity.processingActive)
          ? 1.0 + 0.15 * Math.sin(time * 8.0)
          : 1.0;
    out.sx = pulse;
    out.sy = pulse;
    out.sz = pulse;
    return;
  }
  if (role === 'turret' || role === 'head') {
    out.ry = aimYaw;
    return;
  }
  if (role === 'barrel') {
    if (!part.parent) out.ry = aimYaw;
    const recoil = numVal(pose.recoil, 0);
    if (bType === 'artillery') {
      const r = Math.abs(recoil);
      out.tz = r ? -r * 0.82 : 0;
      out.ty = r ? -r * 0.38 : 0;
    } else {
      out.tz = recoil ? -Math.abs(recoil) * 0.7 : 0;
    }
    return;
  }
  if (role === 'barrelL' || role === 'barrelR') {
    if (!part.parent) out.ry = aimYaw;
    const recoil = numVal(pose.recoil, 0);
    const phaseSign = role === 'barrelL' ? 1 : -1;
    out.tz = recoil ? -Math.abs(recoil) * (0.62 + 0.12 * Math.sin(time * 28.0 * phaseSign)) : 0;
    return;
  }
  if (role === 'ammoDrum') {
    const recoil = numVal(pose.recoil, 0);
    if (recoil > 0.01) out.rz = time * 12.0;
    return;
  }
  if (role === 'launcherPod') {
    if (!part.parent) out.ry = aimYaw;
    const recoil = numVal(pose.recoil, 0);
    out.rx = -0.28 + recoil * 0.18;
    return;
  }
  if (parseIndexedRole(role, 'missile', 3) >= 0) {
    const recoil = numVal(pose.recoil, 0);
    if (recoil > 0.01) out.tz = -recoil * 0.15;
    return;
  }
  if (role === 'cellHatches') {
    const open = clamp(numVal(pose.recoil, 0) * 1.4 + (entity.active ? 0.8 : 0), 0, 1);
    out.rx = -open * 1.05;
    return;
  }
  if (role === 'reserveCore') {
    if (!poweredOff) {
      const charge = numVal(entity.charge, 0.5);
      out.ry = time * (1.2 + charge * 2.5) * powerFactor;
      const sc = 0.92 + 0.16 * charge + 0.05 * Math.sin(time * 5.0 + seed);
      out.sx = sc;
      out.sy = sc;
      out.sz = sc;
    }
    return;
  }
  if (role === 'spire' || role === 'crystal') {
    const charge = poweredOff ? 0 : numVal(entity.charge, 0);
    out.ry = poweredOff ? 0 : time * (0.9 + charge * 4.5);
    out.ty = poweredOff ? 0 : charge * 0.25;
    return;
  }
  if (role === 'chargeRing1' || role === 'chargeRing2') {
    if (!poweredOff) {
      const charge = numVal(entity.charge, 0);
      const dir = role === 'chargeRing1' ? 1 : -1;
      out.ry = dir * time * (1.4 + charge * 5.2) * powerFactor;
      out.ty = Math.sin(time * (2.6 + charge * 3.0) + (dir > 0 ? 0 : Math.PI)) * (0.06 + charge * 0.12);
    }
    return;
  }
  const petalIdx = parseIndexedRole(role, 'focusPetal', 3);
  if (petalIdx >= 0) {
    if (!poweredOff) {
      const charge = numVal(entity.charge, 0);
      const angle = petalIdx * (Math.PI * 0.5);
      const flare = 0.08 + charge * 0.28;
      out.rx = Math.cos(angle) * flare;
      out.rz = Math.sin(angle) * flare;
      out.ty = charge * 0.14;
    }
    return;
  }
  const pylonIdx = parseIndexedRole(role, 'projectorPylon', 3);
  if (pylonIdx >= 0) {
    if (poweredOff) {
      out.ty = -0.18;
    } else {
      const maxSh = Math.max(1, numVal(entity.maxShieldHp, 100));
      const shFrac = entity.shieldHp !== undefined ? clamp(numVal(entity.shieldHp, 0) / maxSh, 0, 1) : 1.0;
      out.ty = shFrac * 0.12 + Math.sin(time * 2.6 + pylonIdx * 1.57 + seed) * 0.05;
    }
    return;
  }
  if (role === 'shieldCore') {
    if (poweredOff) {
      out.ty = -0.2;
      out.sx = 0.75;
      out.sy = 0.75;
      out.sz = 0.75;
    } else {
      const maxSh = Math.max(1, numVal(entity.maxShieldHp, 100));
      const shFrac = entity.shieldHp !== undefined ? clamp(numVal(entity.shieldHp, 0) / maxSh, 0, 1) : 1.0;
      out.ry = time * (1.0 + shFrac * 2.0) * powerFactor;
      out.ty = Math.sin(time * 2.4 + seed) * 0.12 + shFrac * 0.12;
      const sc = 0.85 + shFrac * 0.2;
      out.sx = sc;
      out.sy = sc;
      out.sz = sc;
    }
  }
}

/** Applies static gate door slide/retract transforms from `gateOpen` (shared by live & fog-ghost poses). */
export function applyGateDoorTransform(role: string, gateOpen: number, out: BuildingPartTransform): boolean {
  if (role === 'gateDoor') {
    const open = clamp(gateOpen, 0, 1);
    out.sy = Math.max(0.06, 1.0 - open * 0.94);
    out.ty = -open * 0.56;
    return true;
  }
  if (role === 'gateDoorL' || role === 'gateDoorR') {
    const open = clamp(gateOpen, 0, 1);
    out.tx = (role === 'gateDoorL' ? -1 : 1) * open * 0.68;
    return true;
  }
  return false;
}
