/**
 * Building updates, power toggling, tactical commander powers, and orbital satellite lanes.
 */

import { popupText, type PopupText } from '../simTextKeys.js';
import { TILE_SIZE, MAP_SIZE, WORLD_SIZE, clamp, lerp, angleDiff, lerpAngle } from '../../engine/math.js';
import {
  REPAIR_CONFIG,
  BUILDINGS,
  FACILITY_TIERS,
  POWERS,
  SILO_TIER2_UPGRADE,
  YARD_TIERS,
  LAUNCHPAD_CONFIG,
  getDefName,
  getDefShort,
  getYardTierName,
  resolveBuildingDef,
} from '../config.js';
import {
  applyFactionCatalystEffect,
  applyFactionEmpEffect,
  applyFactionReconEffect,
  type FactionMechanicsSimLike,
} from './factionMechanics.js';
import { detonateCrystal, CRYSTAL_VOLTAIC, type CrystalSimLike } from '../crystalSim.js';
import type {
  SimBuildingState,
  SimLaunchingRocket,
  SimOrbitalSat,
  SimRepairDrone,
  SimRocketStagePose,
  SimStarshipMissionPhase,
  SimUnitState,
  Simulation,
} from '../simulation.js';
import { forEachSpatialUnitInBox } from './simHelpers.js';
import { recordDefenseLock } from './logisticsTriage.js';
import {
  LAUNCHPAD_STACK,
  CARRIAGE,
  STACKED_SHIP_Y,
  carriageForBooster,
  carriageForShip,
  launchDownrange,
  parkedStackPose,
} from '../launchpadStack.js';

const PAD_MOUNT_Y = LAUNCHPAD_STACK.mountY;
const BOOSTER_STACK_Y = LAUNCHPAD_STACK.boosterHeight;
const PAD_YAW = LAUNCHPAD_STACK.padYaw;
/** Arm clamp while the stack waits armed for launch, and after a restack (rocket_ready). */
const ARM_CLOSE_ARMED = 0.15;
const ARM_CLOSE_READY = 0.35;

/** Transient per-simulation rate-limit timestamps for spatial active-work building cues (never persisted). */
const _activeWorkCueTimers = new WeakMap<Simulation, Map<string, number>>();

function canEmitActiveWorkCue(
  sim: Simulation,
  buildingKey: string,
  teamKey: string,
  buildingCooldownSec: number,
  teamCooldownSec: number,
  initialDelaySec: number
): boolean {
  let map = _activeWorkCueTimers.get(sim);
  if (!map) {
    map = new Map<string, number>();
    _activeWorkCueTimers.set(sim, map);
  }
  const now = sim.time;
  const lastTeam = map.get(teamKey);
  if (lastTeam !== undefined && lastTeam <= now && now - lastTeam < teamCooldownSec) {
    return false;
  }
  const lastBld = map.get(buildingKey);
  if (lastBld === undefined || lastBld > now) {
    map.set(buildingKey, now - buildingCooldownSec + initialDelaySec);
    return false;
  }
  if (now - lastBld < buildingCooldownSec) {
    return false;
  }
  map.set(buildingKey, now);
  map.set(teamKey, now);
  return true;
}

function smoothstep01(a: number, b: number, x: number): number {
  const t = clamp((x - a) / Math.max(1e-5, b - a), 0, 1);
  return t * t * (3 - 2 * t);
}

function applyPowerAreaHit(
  sim: Simulation,
  team: number,
  gx: number,
  gz: number,
  radius: number,
  onUnit: (u: SimUnitState, falloff: number) => void,
  onBuilding: (b: SimBuildingState, falloff: number) => void
): void {
  const matchedUnits = sim._acquireAoeUnitsBuf();
  try {
    sim._querySpatialUnits(gx, gz, radius + 2.5, true, matchedUnits);
    for (let i = 0; i < matchedUnits.length; i++) {
      const u = matchedUnits[i];
      if (!u || u.hp <= 0 || !sim.isEnemyTeam(team, u.team)) continue;
      const lim = radius + (u.radius || 0.5);
      const dx = u.x - gx;
      const dz = u.z - gz;
      if (dx * dx + dz * dz <= lim * lim) {
        const d = Math.hypot(dx, dz);
        const falloff = 1.0 - 0.35 * clamp(d / radius, 0, 1);
        onUnit(u, falloff);
      }
    }
  } finally {
    sim._releaseAoeUnitsBuf(matchedUnits);
  }

  const matchedBuildings = sim._acquireAoeBuildingsBuf();
  try {
    sim._querySpatialBuildings(gx, gz, radius + 5.0, matchedBuildings);
    for (let i = 0; i < matchedBuildings.length; i++) {
      const b = matchedBuildings[i];
      if (!b || b.hp <= 0 || !sim.isEnemyTeam(team, b.team)) continue;
      const bRadius = Math.max(b.w, b.h) * 0.8;
      const lim = radius + bRadius;
      const dx = b.x - gx;
      const dz = b.z - gz;
      if (dx * dx + dz * dz <= lim * lim) {
        const d = Math.hypot(dx, dz);
        const falloff = 1.0 - 0.35 * clamp(d / lim, 0, 1);
        onBuilding(b, falloff);
      }
    }
  } finally {
    sim._releaseAoeBuildingsBuf(matchedBuildings);
  }
}

function startNextOrbitPass(
  sat: SimOrbitalSat,
  lanes: ReadonlyArray<readonly [number, number, number, number]>,
  resetGap: boolean
): void {
  sat.passIndex = (sat.passIndex + 1) % lanes.length;
  const lane = lanes[sat.passIndex];
  sat.startX = lane[0];
  sat.startZ = lane[1];
  sat.endX = lane[2];
  sat.endZ = lane[3];
  sat.x = sat.startX;
  sat.z = sat.startZ;
  sat.progress = 0;
  if (resetGap) sat.gapTimer = 0;
  sat.active = true;
}

function emitMechazillaCatchFx(
  sim: Simulation,
  r: SimLaunchingRocket,
  facId: string,
  team: number,
  isLocal: boolean,
  pinYOffset: number,
  popupYOffset: number,
  message: PopupText,
  color: string
): void {
  sim.pushEffect({
    type: 'build_slam',
    x: r.padX,
    y: r.padY + pinYOffset,
    z: r.padZ,
    radius: 3.0,
    life: 0.5,
    maxLife: 0.5,
  });
  sim._emitAudioEvent({ kind: 'mechazilla_catch', faction: facId, wx: r.padX, wz: r.padZ });
  if (isLocal) {
    sim.popups.push({
      ...message,
      x: r.padX,
      y: r.padY + popupYOffset,
      z: r.padZ,
      team,
      color,
      life: 1.8,
      maxLife: 1.8,
    });
  }
}

function makeDefaultStagePose(x: number, y: number, z: number, yaw: number): SimRocketStagePose {
  return {
    x,
    y,
    z,
    yaw,
    pitch: 0,
    roll: 0,
    throttle: 0,
    flameKind: 'none',
    caught: false,
    crashed: false,
    visible: true,
  };
}

/** A new mission on a pad at (padX, padY, padZ): both stages start in the parked pose. */
export function buildLaunchingRocket(
  id: number,
  buildingId: number,
  team: number,
  padX: number,
  padY: number,
  padZ: number
): SimLaunchingRocket {
  const { dirX, dirZ } = launchDownrange(padX, padZ, WORLD_SIZE);
  const parked = parkedStackPose(padX, padY, padZ);
  return {
    id,
    buildingId,
    team,
    x: parked.booster.x,
    baseY: padY,
    y: parked.booster.y,
    z: parked.booster.z,
    padX,
    padY,
    padZ,
    dirX,
    dirZ,
    age: 0,
    duration: LAUNCHPAD_CONFIG.missionDuration,
    phase: 'liftoff',
    satsDeployed: false,
    padDestroyed: false,
    stageSepFired: false,
    boosterCatchFired: false,
    shipFlipFired: false,
    shipCatchFired: false,
    booster: makeDefaultStagePose(parked.booster.x, parked.booster.y, parked.booster.z, parked.booster.yaw),
    ship: makeDefaultStagePose(parked.ship.x, parked.ship.y, parked.ship.z, parked.ship.yaw),
  };
}

function finiteOr(v: unknown, fallback: number): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function restorePose(raw: unknown, fallback: SimRocketStagePose): SimRocketStagePose {
  if (!raw || typeof raw !== 'object') return fallback;
  const p = raw as Record<string, unknown>;
  return {
    x: finiteOr(p.x, fallback.x),
    y: finiteOr(p.y, fallback.y),
    z: finiteOr(p.z, fallback.z),
    yaw: finiteOr(p.yaw, fallback.yaw),
    pitch: finiteOr(p.pitch, fallback.pitch),
    roll: finiteOr(p.roll, fallback.roll),
    throttle: finiteOr(p.throttle, fallback.throttle),
    flameKind: typeof p.flameKind === 'string' ? (p.flameKind as SimRocketStagePose['flameKind']) : fallback.flameKind,
    caught: Boolean(p.caught),
    crashed: Boolean(p.crashed),
    visible: p.visible === undefined ? fallback.visible : Boolean(p.visible),
  };
}

/**
 * Rebuild a mission read from a save or a snapshot. Saves from before the two-stage rework carry only
 * { id, buildingId, team, x, baseY, y, z, age, duration: 3.6 }: the pad frame, direction and both stage
 * poses are rebuilt from the pad, and the duration is raised to the full mission so the paid-for
 * satellites still deploy at T+10 s.
 */
export function restoreLaunchingRocket(
  raw: Record<string, unknown>,
  pad: { x: number; y: number; z: number } | null | undefined
): SimLaunchingRocket {
  const rx = finiteOr(raw.x, 0);
  const rz = finiteOr(raw.z, 0);
  const padX = finiteOr(raw.padX, pad ? pad.x : rx);
  const padY = finiteOr(raw.padY, pad ? pad.y : finiteOr(raw.baseY, 0));
  const padZ = finiteOr(raw.padZ, pad ? pad.z : rz);
  const base = buildLaunchingRocket(
    finiteOr(raw.id, 0),
    finiteOr(raw.buildingId, 0),
    finiteOr(raw.team, 0),
    padX,
    padY,
    padZ
  );
  const dirX = finiteOr(raw.dirX, NaN);
  const dirZ = finiteOr(raw.dirZ, NaN);
  if (Number.isFinite(dirX) && Number.isFinite(dirZ) && Math.hypot(dirX, dirZ) > 0.01) {
    base.dirX = dirX;
    base.dirZ = dirZ;
  }
  base.x = finiteOr(raw.x, base.x);
  base.baseY = finiteOr(raw.baseY, base.baseY);
  base.y = finiteOr(raw.y, base.y);
  base.z = finiteOr(raw.z, base.z);
  base.age = Math.max(0, finiteOr(raw.age, 0));
  base.duration = Math.max(LAUNCHPAD_CONFIG.missionDuration, finiteOr(raw.duration, 0));
  if (typeof raw.phase === 'string') base.phase = raw.phase as SimStarshipMissionPhase;
  base.satsDeployed = Boolean(raw.satsDeployed);
  base.padDestroyed = Boolean(raw.padDestroyed);
  base.stageSepFired = Boolean(raw.stageSepFired);
  base.boosterCatchFired = Boolean(raw.boosterCatchFired);
  base.shipFlipFired = Boolean(raw.shipFlipFired);
  base.shipCatchFired = Boolean(raw.shipCatchFired);
  base.booster = restorePose(raw.booster, base.booster);
  base.ship = restorePose(raw.ship, base.ship);
  return base;
}

export function updateStarshipMissionKinematics(
  r: SimLaunchingRocket,
  padAlive: boolean
): { catchCarriageY: number; catchArmClose: number; events: string[]; completed: boolean; aborted: boolean } {
  const t = r.age;
  const dur = Math.max(1.0, r.duration || LAUNCHPAD_CONFIG.missionDuration);
  const ux = r.dirX;
  const uz = r.dirZ;
  // Flight yaw points the gravity turn downrange. On the pad and in the arms both stages sit at the
  // pad's yaw so their catch pins line up with the chopsticks; a roll program turns them in between.
  const flightYaw = Math.atan2(ux, uz);
  const bx0 = r.padX;
  const by0 = r.padY;
  const bz0 = r.padZ;
  const events: string[] = [];

  if (!padAlive) {
    r.padDestroyed = true;
  }

  const parked = parkedStackPose(bx0, by0, bz0);
  const booster =
    r.booster || (r.booster = makeDefaultStagePose(parked.booster.x, parked.booster.y, parked.booster.z, PAD_YAW));
  const ship = r.ship || (r.ship = makeDefaultStagePose(parked.ship.x, parked.ship.y, parked.ship.z, PAD_YAW));
  booster.roll = 0;
  ship.roll = 0;

  const crashStage = (stage: SimRocketStagePose, ev: string): void => {
    stage.crashed = true;
    stage.visible = false;
    stage.throttle = 0;
    stage.flameKind = 'none';
    events.push(ev);
  };

  // Determine mission phase & Mechazilla tower targets
  let phase: SimStarshipMissionPhase = 'liftoff';
  let catchCarriageY: number = CARRIAGE.parked;
  let catchArmClose = 0.0;
  const boosterLowerU = smoothstep01(13.05, 14.0, t);
  const restackU = smoothstep01(21.2, dur, t);

  // --- Super Heavy (Stage 1) Trajectory ---
  if (!booster.crashed) {
    booster.visible = true;
    if (t < 4.0) {
      const s = smoothstep01(0.0, 4.0, t);
      const turn = smoothstep01(0.8, 4.0, t);
      const alt = PAD_MOUNT_Y + 19.0 * Math.pow(s, 1.45);
      const dr = 4.2 * Math.pow(turn, 1.3);
      const pitch = 0.24 * turn;
      booster.x = bx0 + ux * dr;
      booster.y = by0 + alt;
      booster.z = bz0 + uz * dr;
      booster.yaw = lerpAngle(PAD_YAW, flightYaw, smoothstep01(0.2, 1.0, t));
      booster.pitch = pitch;
      booster.throttle = 1.0;
      booster.flameKind = 'raptor_amber';
    } else if (t < 4.8) {
      const u = smoothstep01(4.0, 4.8, t);
      const alt = 19.56 + 1.04 * u;
      const dr = 4.2 + 1.2 * u;
      const pitch = lerp(0.24, -0.35, u);
      booster.x = bx0 + ux * dr;
      booster.y = by0 + alt;
      booster.z = bz0 + uz * dr;
      booster.yaw = flightYaw;
      booster.pitch = pitch;
      booster.throttle = 0.25 * (1.0 - u);
      booster.flameKind = u < 0.6 ? 'raptor_amber' : 'none';
    } else if (t < 7.0) {
      // Flip & boostback burn toward pad
      const u = smoothstep01(4.8, 7.0, t);
      const dr = lerp(5.4, 3.2, u);
      const alt = 20.6 - 3.6 * u * u;
      const pitch = -0.35 - 0.34 * Math.sin(u * Math.PI);
      booster.x = bx0 + ux * dr;
      booster.y = by0 + alt;
      booster.z = bz0 + uz * dr;
      booster.yaw = flightYaw;
      booster.pitch = pitch;
      booster.throttle = t < 6.4 ? 0.85 : 0.0;
      booster.flameKind = t < 6.4 ? 'raptor_amber' : 'none';
    } else if (t < 9.8) {
      // Grid-fin aerodynamic glide back toward launch corridor
      const u = smoothstep01(7.0, 9.8, t);
      const dr = lerp(3.2, 1.1, u);
      const alt = lerp(17.0, 10.0, u);
      const pitch = lerp(-0.22, -0.1, u);
      booster.x = bx0 + ux * dr;
      booster.y = by0 + alt;
      booster.z = bz0 + uz * dr;
      booster.yaw = flightYaw;
      booster.pitch = pitch;
      booster.throttle = 0.0;
      booster.flameKind = 'none';
    } else if (t < 12.8) {
      // Final Raptor landing burn into Mechazilla chopsticks; once vertical, roll the pins onto the arms
      const u = smoothstep01(9.8, 12.8, t);
      const dr = lerp(1.1, 0.0, u);
      const alt = lerp(10.0, LAUNCHPAD_STACK.boosterHoverY, Math.pow(u, 0.85));
      const pitch = lerp(-0.1, 0.0, smoothstep01(9.8, 11.4, t));
      booster.x = bx0 + ux * dr;
      booster.y = by0 + alt;
      booster.z = bz0 + uz * dr;
      booster.yaw = lerpAngle(flightYaw, PAD_YAW, smoothstep01(11.4, 12.6, t));
      booster.pitch = pitch;
      booster.throttle = 0.92 - 0.25 * u;
      booster.flameKind = 'landing_gold';
    } else if (r.padDestroyed) {
      // No tower to catch it, or the tower holding it is gone: the booster crashes where it is
      crashStage(booster, 'booster_crash');
    } else if (t < 14.0) {
      if (!r.boosterCatchFired && t >= 12.9) {
        r.boosterCatchFired = true;
        booster.caught = true;
        events.push('booster_catch');
      }
      const alt = lerp(LAUNCHPAD_STACK.boosterHoverY, PAD_MOUNT_Y, boosterLowerU);
      booster.x = bx0;
      booster.y = by0 + alt;
      booster.z = bz0;
      booster.yaw = PAD_YAW;
      booster.pitch = 0;
      booster.throttle = t < 13.05 ? 0.35 : 0.0;
      booster.flameKind = t < 13.05 ? 'landing_gold' : 'none';
    } else {
      booster.caught = true;
      booster.x = parked.booster.x;
      booster.y = parked.booster.y;
      booster.z = parked.booster.z;
      booster.yaw = PAD_YAW;
      booster.pitch = 0;
      booster.throttle = 0.0;
      booster.flameKind = 'none';
    }
  }

  // --- Starship (Stage 2) Trajectory ---
  if (!ship.crashed) {
    ship.visible = true;
    const placeShipAlongApproach = (dr: number, alt: number, pitch: number): void => {
      ship.x = bx0 + ux * dr;
      ship.y = by0 + alt;
      ship.z = bz0 + uz * dr;
      ship.yaw = lerpAngle(flightYaw, PAD_YAW, smoothstep01(17.6, 19.6, t));
      ship.pitch = pitch;
    };
    if (t < 4.0) {
      // Stacked atop Super Heavy along the booster's body axis
      const sp = Math.sin(booster.pitch);
      const cp = Math.cos(booster.pitch);
      ship.x = booster.x + Math.sin(booster.yaw) * sp * BOOSTER_STACK_Y;
      ship.y = booster.y + cp * BOOSTER_STACK_Y;
      ship.z = booster.z + Math.cos(booster.yaw) * sp * BOOSTER_STACK_Y;
      ship.yaw = booster.yaw;
      ship.pitch = booster.pitch;
      ship.throttle = 0.0;
      ship.flameKind = 'none';
    } else if (t < 4.8) {
      // Hot-staging separation: Vacuum Raptors ignite!
      if (!r.stageSepFired) {
        r.stageSepFired = true;
        events.push('stage_sep');
      }
      const u = smoothstep01(4.0, 4.8, t);
      const dr = lerp(4.2 + Math.sin(0.24) * BOOSTER_STACK_Y, 7.4, u);
      const alt = lerp(19.56 + Math.cos(0.24) * BOOSTER_STACK_Y, 26.2, u);
      ship.x = bx0 + ux * dr;
      ship.y = by0 + alt;
      ship.z = bz0 + uz * dr;
      ship.yaw = flightYaw;
      ship.pitch = lerp(0.24, 0.38, u);
      ship.throttle = 1.0;
      ship.flameKind = 'vacuum_cyan';
    } else if (t < 9.5) {
      // Upper-stage boost to apogee downrange
      const u = smoothstep01(4.8, 9.5, t);
      const dr = lerp(7.4, 16.5, u);
      const alt = lerp(26.2, 38.0, Math.pow(u, 0.8));
      ship.x = bx0 + ux * dr;
      ship.y = by0 + alt;
      ship.z = bz0 + uz * dr;
      ship.yaw = flightYaw;
      ship.pitch = lerp(0.38, 1.16, u);
      ship.throttle = t < 9.2 ? 0.95 : 0.25;
      ship.flameKind = 'vacuum_cyan';
    } else if (t < 11.5) {
      // Level off near apogee & visibly eject 5 Starshield satellites
      const u = smoothstep01(9.5, 11.5, t);
      const dr = lerp(16.5, 17.5, u);
      const alt = 38.0 - 1.2 * u * u;
      ship.x = bx0 + ux * dr;
      ship.y = by0 + alt;
      ship.z = bz0 + uz * dr;
      ship.yaw = flightYaw;
      ship.pitch = lerp(1.16, 1.38, u);
      ship.throttle = 0.0;
      ship.flameKind = 'none';
      if (!r.satsDeployed && t >= LAUNCHPAD_CONFIG.satDeployTime) {
        r.satsDeployed = true;
        events.push('sat_deploy');
      }
    } else if (t < 16.5) {
      // Belly-flop atmospheric re-entry glide (~80 deg pitch, thermal-tile belly facing down)
      const u = smoothstep01(11.5, 16.5, t);
      const dr = lerp(17.5, 4.8, u);
      const alt = lerp(36.8, 14.0, Math.pow(u, 1.08));
      ship.x = bx0 + ux * dr;
      ship.y = by0 + alt;
      ship.z = bz0 + uz * dr;
      ship.yaw = flightYaw;
      ship.pitch = 1.38;
      ship.throttle = t >= 12.2 ? 0.85 : 0.3;
      ship.flameKind = 'reentry_plasma';
    } else if (t < 18.2) {
      // Flip-and-burn maneuver; once vertical, roll the pins onto the arms
      if (!r.shipFlipFired) {
        r.shipFlipFired = true;
        events.push('sonic_boom');
      }
      const u = smoothstep01(16.5, 18.2, t);
      placeShipAlongApproach(lerp(4.8, 1.8, u), lerp(14.0, 8.2, u), lerp(1.38, 0.0, smoothstep01(16.5, 17.6, t)));
      ship.throttle = 1.0;
      ship.flameKind = 'landing_gold';
    } else if (r.padDestroyed && t >= 19.5) {
      // No tower to catch it, or the tower holding it is gone: Starship crashes where it is
      crashStage(ship, 'ship_crash');
    } else if (t < 21.2) {
      // Hover slide laterally into upper Mechazilla chopsticks + clamp at T+20.0s
      const approachU = smoothstep01(18.2, 19.9, t);
      placeShipAlongApproach(lerp(1.8, 0.0, approachU), lerp(8.2, LAUNCHPAD_STACK.shipHoverY, approachU), 0.0);
      ship.throttle = t < 20.1 ? 0.55 : 0.0;
      ship.flameKind = t < 20.1 ? 'landing_gold' : 'none';
      if (!r.padDestroyed && !r.shipCatchFired && t >= 20.0) {
        r.shipCatchFired = true;
        ship.caught = true;
        events.push('ship_catch');
      }
    } else {
      // Restacking Starship down onto Super Heavy interstage ring
      const alt = lerp(LAUNCHPAD_STACK.shipHoverY, STACKED_SHIP_Y, restackU);
      ship.x = bx0;
      ship.y = by0 + alt;
      ship.z = bz0;
      ship.yaw = PAD_YAW;
      ship.pitch = 0.0;
      ship.throttle = 0.0;
      ship.flameKind = 'none';
    }
  }

  // Determine UI mission phase & Mechazilla carriage/arm articulation. While an arm holds a stage, the
  // carriage height comes from that stage's height so the arms stay on its catch pins.
  if (t < 4.0) {
    phase = 'liftoff';
    catchCarriageY = CARRIAGE.parked;
    catchArmClose = ARM_CLOSE_ARMED * (1.0 - smoothstep01(0.0, 0.5, t));
  } else if (t < 4.8) {
    phase = 'stage_sep';
    catchCarriageY = CARRIAGE.parked;
    catchArmClose = 0.0;
  } else if (t < 9.5) {
    phase = 'booster_return';
    catchCarriageY = lerp(CARRIAGE.parked, CARRIAGE.boosterCatch, smoothstep01(5.5, 9.5, t));
    catchArmClose = 0.0;
  } else if (t < 11.5) {
    phase = 'sat_deploy';
    catchCarriageY = CARRIAGE.boosterCatch;
    catchArmClose = 0.0;
  } else if (t < 14.0) {
    phase = 'booster_catch';
    if (t < 12.8) {
      catchCarriageY = CARRIAGE.boosterCatch;
      catchArmClose = smoothstep01(12.2, 12.8, t) * 0.25;
    } else if (t < 13.05) {
      catchCarriageY = CARRIAGE.boosterCatch;
      catchArmClose = lerp(0.25, 1.0, smoothstep01(12.8, 13.05, t));
    } else {
      catchCarriageY = carriageForBooster(lerp(LAUNCHPAD_STACK.boosterHoverY, PAD_MOUNT_Y, boosterLowerU));
      catchArmClose = 1.0;
    }
  } else if (t < 16.5) {
    phase = 'ship_reentry';
    if (t < 14.4) {
      catchCarriageY = CARRIAGE.boosterOnMount;
      catchArmClose = lerp(1.0, 0.0, smoothstep01(14.0, 14.4, t));
    } else {
      catchCarriageY = lerp(CARRIAGE.boosterOnMount, CARRIAGE.shipCatch, smoothstep01(14.4, 16.5, t));
      catchArmClose = 0.0;
    }
  } else if (t < 18.2) {
    phase = 'ship_flip';
    catchCarriageY = CARRIAGE.shipCatch;
    catchArmClose = 0.0;
  } else if (t < 21.2) {
    phase = 'ship_catch';
    catchCarriageY = CARRIAGE.shipCatch;
    if (t < 19.9) {
      catchArmClose = 0.0;
    } else if (t < 20.2) {
      catchArmClose = smoothstep01(19.9, 20.2, t);
    } else {
      catchArmClose = 1.0;
    }
  } else {
    phase = 'restacking';
    catchCarriageY = carriageForShip(lerp(LAUNCHPAD_STACK.shipHoverY, STACKED_SHIP_Y, restackU));
    catchArmClose = lerp(1.0, ARM_CLOSE_READY, smoothstep01(dur - 0.7, dur, t));
  }

  r.phase = phase;
  // Keep representative (x, y, z) synced to whichever stage is actively airborne for legacy/minimap queries
  const focusStage = t >= 14.0 || (booster.caught && !ship.caught) ? ship : booster;
  r.x = focusStage.x;
  r.y = focusStage.y;
  r.z = focusStage.z;

  // A lost pad ends the mission once both stages have crashed (the events above fire first)
  const aborted = r.padDestroyed && ((booster.crashed && ship.crashed) || t >= dur);
  const completed = !r.padDestroyed && t >= dur;
  return { catchCarriageY, catchArmClose, events, completed, aborted };
}

export interface StarshieldNode {
  index: number;
  x: number;
  z: number;
  t: number;
}

export function getStarshieldPositions(
  sat:
    | Pick<Partial<SimOrbitalSat>, 'x' | 'z' | 'progress' | 'startX' | 'startZ' | 'endX' | 'endZ' | 'satCount'>
    | null
    | undefined
): StarshieldNode[] {
  if (!sat) return [];
  const sx = sat.startX ?? sat.x ?? 0;
  const sz = sat.startZ ?? sat.z ?? 0;
  const ex = sat.endX ?? sat.x ?? 0;
  const ez = sat.endZ ?? sat.z ?? 0;
  const vx = ex - sx;
  const vz = ez - sz;
  const len = Math.hypot(vx, vz) || 1;
  const ux = vx / len;
  const uz = vz / len;
  const px = -uz;
  const pz = ux;
  const count = Math.max(1, sat.satCount || LAUNCHPAD_CONFIG.satCount || 5);
  let baseProg = sat.progress;
  if (typeof baseProg !== 'number' || !Number.isFinite(baseProg)) {
    const lenSq = vx * vx + vz * vz;
    if (lenSq > 0.01 && typeof sat.x === 'number' && typeof sat.z === 'number') {
      baseProg = clamp(((sat.x - sx) * vx + (sat.z - sz) * vz) / lenSq, 0, 1);
    } else {
      baseProg = 0;
    }
  }
  const out: StarshieldNode[] = [];
  for (let i = 0; i < count; i++) {
    // Sleek LEO orbital string-of-pearls train with narrow alternating echelon separation
    const t = clamp(baseProg - i * 0.024, 0, 1);
    const sideSign = i === 0 ? 0 : i % 2 === 1 ? 1 : -1;
    const lat = sideSign * (i === 0 ? 0 : 1.15);
    out.push({
      index: i,
      x: clamp(lerp(sx, ex, t) + px * lat, 4, WORLD_SIZE - 4),
      z: clamp(lerp(sz, ez, t) + pz * lat, 4, WORLD_SIZE - 4),
      t,
    });
  }
  return out;
}

export const buildingsAndPowersMethods = {
  /** Seconds a power waits after a cast, with its research and relic reductions (castPower sets this). */
  getPowerFullCooldown(this: Simulation, team: number, powerId: string): number {
    const ts = this.teams[team];
    const def = POWERS[powerId];
    if (!def) return 0;
    if (powerId === 'recon_sweep') {
      return ts?.research?.has('upg_sensors') ? (def.reducedCooldown ?? def.cooldown) : def.cooldown;
    }
    if (powerId === 'emp_shockwave') {
      return ts?.research?.has('upg_swarm_ai') ? (def.reducedCooldown ?? def.cooldown) : def.cooldown;
    }
    if (powerId === 'catalyst_strike') {
      const baseCd = this.doomsday?.active ? this.doomsday.getCatalystBaseCooldownSec() : def.cooldown;
      return baseCd * (this.relics?.getTeamBonuses?.(team)?.catalystCooldownMult ?? 1.0);
    }
    return def.cooldown;
  },

  toggleBuildingPower(this: Simulation, team: number, buildingId: number): boolean {
    const cand = this.buildingById.get(buildingId);
    const b = cand && cand.team === team && cand.hp > 0 ? cand : undefined;
    if (!b) return false;
    b.poweredOff = !b.poweredOff;
    this._influenceVersion = (this._influenceVersion || 0) + 1;
    this.recalculateEconomy();
    return b.poweredOff;
  },

  castPower(this: Simulation, team: number, powerId: string, wx: number, wz: number): boolean {
    const ts = this.teams[team];
    const def = POWERS[powerId];
    if (!ts || !def) return false;
    if (!(powerId === 'catalyst_strike' && this.doomsday?.active) && (ts.powerCooldowns[powerId] || 0) > 0) {
      return false;
    }

    const gx = clamp(Number.isFinite(wx) ? wx : WORLD_SIZE * 0.5, 1.0, WORLD_SIZE - 1.0);
    const gz = clamp(Number.isFinite(wz) ? wz : WORLD_SIZE * 0.5, 1.0, WORLD_SIZE - 1.0);

    if (powerId === 'recon_sweep') {
      const hasRadar = this.buildings.some(
        (b) => b.team === team && b.hp > 0 && (b.buildProgress ?? 1.0) >= 1.0 && b.type === 'radar' && !b.poweredOff
      );
      if (!hasRadar) return false;

      const cd = this.getPowerFullCooldown(team, 'recon_sweep');
      const radiusTiles = def.radiusTiles ?? 13;
      const duration = def.duration ?? 12;
      ts.powerCooldowns.recon_sweep = cd;
      const tile = this.map.worldToTile(gx, gz);
      this.reconZones.push({
        team,
        x: gx,
        z: gz,
        tx: tile.tx,
        tz: tile.tz,
        radiusTiles,
        life: duration,
        maxLife: duration,
      });

      this.pushEffect({
        type: 'recon_ring',
        x: gx,
        y: this.map.getHeightAtWorld(gx, gz) + 0.5,
        z: gz,
        radius: radiusTiles * TILE_SIZE,
        life: 1.6,
        maxLife: 1.6,
      });
      this.pushAudioEvent('recon_sweep', { x: gx, z: gz, team });
      this.sleepers?.exposeInRadius?.(gx, gz, radiusTiles * TILE_SIZE, duration, team);
      applyFactionReconEffect(
        this as unknown as FactionMechanicsSimLike,
        team,
        gx,
        gz,
        radiusTiles * TILE_SIZE,
        duration
      );
      const lt = this.localTeam ?? 0;
      if (lt < 0 || this.isAllyTeam(lt, team)) this._updateFog();
      return true;
    }

    if (powerId === 'emp_shockwave') {
      const hasEmpTower = this.buildings.some(
        (b) =>
          b.team === team &&
          b.hp > 0 &&
          (b.buildProgress ?? 1.0) >= 1.0 &&
          b.type === 'emptower' &&
          !b.poweredOff &&
          !b.lowPower
      );
      let aureliaGlobalVisible = false;
      if (!hasEmpTower && ts.faction === 'aurelia') {
        const hasOnlineRadar = this.buildings.some(
          (b) =>
            b.team === team &&
            b.hp > 0 &&
            (b.buildProgress ?? 1.0) >= 1.0 &&
            b.type === 'radar' &&
            !b.poweredOff &&
            !b.lowPower
        );
        if (hasOnlineRadar) {
          const fog = this.getTeamFog?.(team);
          const tile = this.map.worldToTile(gx, gz);
          aureliaGlobalVisible = Boolean(
            fog?.isWorldVisible ? fog.isWorldVisible(gx, gz) : fog?.isVisible ? fog.isVisible(tile.tx, tile.tz) : false
          );
        }
      }
      if (!hasEmpTower && !aureliaGlobalVisible) return false;

      const cd = this.getPowerFullCooldown(team, 'emp_shockwave');
      ts.powerCooldowns.emp_shockwave = cd;
      const radius = def.radius || 10.5;
      const baseDmg = def.damage || 85;
      const empDur = def.empDuration || 5.0;
      const gy = this.map.getHeightAtWorld(gx, gz);

      const launcher =
        this.buildings.find(
          (b) =>
            b.team === team &&
            b.hp > 0 &&
            (b.buildProgress ?? 1.0) >= 1.0 &&
            (b.type === 'emptower' || (aureliaGlobalVisible && b.type === 'radar')) &&
            !b.poweredOff &&
            !b.lowPower
        ) ?? null;

      const killedSwarms = this._interceptProjectilesInRadius(gx, gz, radius + 2.0, team, empDur);

      applyPowerAreaHit(
        this,
        team,
        gx,
        gz,
        radius,
        (u, falloff) => {
          u.empTimer = Math.max(u.empTimer || 0, empDur);
          const mult = u.flying ? 2.2 : u.category === 'droid' ? 1.5 : 1.0;
          this.damageUnit(u, baseDmg * mult * falloff, launcher, { projectile: 'emp_pulse' });
        },
        (b, falloff) => {
          b.empTimer = Math.max(b.empTimer || 0, empDur * 0.8);
          this.damageBuilding(b, baseDmg * 0.55 * falloff, launcher, { projectile: 'emp_pulse' });
        }
      );

      applyFactionEmpEffect(this as unknown as FactionMechanicsSimLike, team, gx, gz, radius, empDur);
      if (ts.faction === 'aurelia') {
        const lt = this.localTeam ?? 0;
        if (lt < 0 || this.isAllyTeam(lt, team)) this._updateFog();
      }

      this.pushEffect({
        type: 'emp_dome',
        blastProfile: 'emp_plasma',
        x: gx,
        y: gy + 0.35,
        z: gz,
        radius,
        shake: 0.45,
        life: 0.9,
        maxLife: 0.9,
      });
      this.lights.push({
        x: gx,
        y: gy + 3.0,
        z: gz,
        r: 0.32,
        g: 0.85,
        b: 1.0,
        intensity: 4.2,
        radius: radius * 1.4,
        life: 0.32,
        maxLife: 0.32,
      });
      if (killedSwarms > 0) {
        this.popups.push({
          ...popupText('popup.intercept', { count: killedSwarms }),
          x: gx,
          y: gy + 2.6,
          z: gz,
          team,
          color: '#2cf6ff',
          life: 1.3,
          maxLife: 1.3,
        });
      }
      this.pushAudioEvent('emp_shockwave', { x: gx, z: gz, team, big: true });
      const empName = getDefName(POWERS.emp_shockwave, this._getTeamFactionId(team)).toUpperCase();
      this.pushAlert('power', `${empName} DEPLOYED!`, gx, gz, team, {
        key: 'alert.powerDeployed',
        params: { power: empName, powerId: 'emp_shockwave', faction: this._getTeamFactionId(team) },
      });
      return true;
    }

    if (powerId === 'catalyst_strike') {
      if (ts.lowPower) return false;
      if (this.doomsday?.active) {
        return this.doomsday.launchCatalystStrike(team, gx, gz);
      }
      const launcher = this.buildings.find(
        (b) =>
          b.team === team && b.hp > 0 && (b.buildProgress ?? 1.0) >= 1.0 && b.type === 'superweapon' && !b.poweredOff
      );
      if (!launcher) return false;

      ts.powerCooldowns.catalyst_strike = this.getPowerFullCooldown(team, 'catalyst_strike');
      return this._resolveCatalystStrikeImpact(team, gx, gz, launcher);
    }

    return false;
  },

  _resolveCatalystStrikeImpact(
    this: Simulation,
    team: number,
    gx: number,
    gz: number,
    launcher: SimBuildingState | null = null
  ): boolean {
    const def = POWERS.catalyst_strike;
    const radius = def?.radius ?? 7.5;
    const baseDmg = def?.damage ?? 800;
    const gy = this.map.getHeightAtWorld(gx, gz);
    const attacker = launcher ?? { team, kind: 'building', type: 'superweapon', kills: 0 };

    // Orbital Catalyst beam & light FX
    this.pushEffect({
      type: 'catalyst_beam',
      x: gx,
      y: gy,
      z: gz,
      radius,
      shake: 0.95,
      life: 1.4,
      maxLife: 1.4,
    });
    this.pushEffect({
      type: 'voltaic_burst',
      blastProfile: 'crystal_vitrix',
      x: gx,
      y: gy + 0.5,
      z: gz,
      radius,
      big: true,
      shake: 0.95,
      life: 0.9,
      maxLife: 0.9,
    });
    this.lights.push({
      x: gx,
      y: gy + 4.0,
      z: gz,
      r: 0.3,
      g: 0.98,
      b: 1.0,
      intensity: 5.0,
      radius: 18.0,
      life: 0.35,
      maxLife: 0.35,
    });
    this.pushAudioEvent('catalyst_strike', { x: gx, z: gz, team });
    const catName = getDefName(POWERS.catalyst_strike, this._getTeamFactionId(team)).toUpperCase();
    this.pushAlert('power', `${catName} INBOUND!`, gx, gz, team, {
      key: 'doomsday.inboundShort',
      params: { weapon: catName, powerId: 'catalyst_strike', faction: this._getTeamFactionId(team) },
    });
    this.createCrater(gx, gz, 6.0, 1.55);
    this._damageNearbyProps(gx, gz, radius + 1.5, baseDmg * 1.15, attacker);
    this._damageGroundTrafficInRadius(gx, gz, radius + 2.0, baseDmg);
    this._alertCivilians(gx, gz, 26);

    // Detonate existing Voltaic crystals inside strike radius
    const center = this.map.worldToTile(gx, gz);
    const rTiles = Math.ceil(radius / TILE_SIZE);
    for (let dz = -rTiles; dz <= rTiles; dz++) {
      for (let dx = -rTiles; dx <= rTiles; dx++) {
        const cx = center.tx + dx;
        const cz = center.tz + dz;
        if (!this.map.inBounds(cx, cz)) continue;
        const w = this.map.tileToWorld(cx, cz);
        if (Math.hypot(w.x - gx, w.z - gz) > radius) continue;
        const idx = cz * MAP_SIZE + cx;
        if (this.crystalSim.variant[idx] === CRYSTAL_VOLTAIC && this.crystalSim.amount[idx] > 0) {
          const detCount = detonateCrystal(cx, cz, 1.25, this as unknown as CrystalSimLike);
          if (detCount > 0) {
            this.createCrater(w.x, w.z, 3.6, 0.52);
            this._damageNearbyProps(w.x, w.z, 5.2, 65, attacker);
          }
        }
      }
    }

    // Apply asymmetric faction Catalyst Strike damage, wall fracture, beam sweep, terraforming, lances, or cluster barrage
    this._ensureCrystalObstructGrid();
    applyFactionCatalystEffect(this as unknown as FactionMechanicsSimLike, team, gx, gz, def);
    this.crystalSim.rebuildRenderData();
    return true;
  },

  _buildTeamOrbitalLanes(this: Simulation, teamIndex: number): Array<[number, number, number, number]> {
    const spawn = this.map?.spawns?.[teamIndex];
    const cx = WORLD_SIZE * 0.5;
    const cz = WORLD_SIZE * 0.5;
    const sx = spawn ? (spawn.tx + 0.5) * TILE_SIZE : 16;
    const sz = spawn ? (spawn.tz + 0.5) * TILE_SIZE : WORLD_SIZE - 16;
    const vx = cx - sx;
    const vz = cz - sz;
    const len = Math.hypot(vx, vz);
    const dirX = len > 1 ? vx / len : Math.SQRT1_2;
    const dirZ = len > 1 ? vz / len : -Math.SQRT1_2;
    const perpX = -dirZ;
    const perpZ = dirX;
    // Keep endpoints just inside world bounds so FoW visibility & edge sweeps stay exact
    const minB = 4;
    const maxB = WORLD_SIZE - 4;

    const clipLane = (ox: number, oz: number, dx: number, dz: number): [number, number, number, number] => {
      let tMin = -1e6;
      let tMax = 1e6;
      if (Math.abs(dx) > 1e-6) {
        const tx0 = (minB - ox) / dx;
        const tx1 = (maxB - ox) / dx;
        tMin = Math.max(tMin, Math.min(tx0, tx1));
        tMax = Math.min(tMax, Math.max(tx0, tx1));
      } else if (ox < minB || ox > maxB) {
        return [minB, minB, maxB, maxB];
      }
      if (Math.abs(dz) > 1e-6) {
        const tz0 = (minB - oz) / dz;
        const tz1 = (maxB - oz) / dz;
        tMin = Math.max(tMin, Math.min(tz0, tz1));
        tMax = Math.min(tMax, Math.max(tz0, tz1));
      } else if (oz < minB || oz > maxB) {
        return [minB, minB, maxB, maxB];
      }
      if (tMax <= tMin) {
        return [sx, sz, cx + dirX * (WORLD_SIZE * 0.45), cz + dirZ * (WORLD_SIZE * 0.45)];
      }
      return [ox + tMin * dx, oz + tMin * dz, ox + tMax * dx, oz + tMax * dz];
    };

    const rotDir = (deg: number): [number, number] => {
      const rad = (deg * Math.PI) / 180;
      const c = Math.cos(rad);
      const s = Math.sin(rad);
      return [dirX * c - dirZ * s, dirX * s + dirZ * c];
    };

    const [d1x, d1z] = rotDir(8);
    const [d2x, d2z] = rotDir(-8);
    const [d3x, d3z] = rotDir(-12);
    const [d4x, d4z] = rotDir(12);

    return [
      // Lane 0: passes through team spawn frontier & sweeps edge-to-edge across the entire theater
      clipLane(sx + dirX * 12, sz + dirZ * 12, dirX, dirZ),
      // Lane 1: left-flank full-map sweep with +8 deg orbital precession
      clipLane(cx - perpX * (WORLD_SIZE * 0.24), cz - perpZ * (WORLD_SIZE * 0.24), d1x, d1z),
      // Lane 2: right-flank full-map sweep with -8 deg orbital precession
      clipLane(cx + perpX * (WORLD_SIZE * 0.24), cz + perpZ * (WORLD_SIZE * 0.24), d2x, d2z),
      // Lane 3: far-left outer sector pass with -12 deg precession
      clipLane(cx - perpX * (WORLD_SIZE * 0.4), cz - perpZ * (WORLD_SIZE * 0.4), d3x, d3z),
      // Lane 4: far-right outer sector pass with +12 deg precession
      clipLane(cx + perpX * (WORLD_SIZE * 0.4), cz + perpZ * (WORLD_SIZE * 0.4), d4x, d4z),
    ];
  },

  _createTeamOrbitalSat(this: Simulation, teamIndex: number): SimOrbitalSat {
    const lanes = this._buildTeamOrbitalLanes(teamIndex);
    const lane = lanes[0];
    return {
      team: teamIndex,
      active: false,
      passesRemaining: 0,
      maxPasses: LAUNCHPAD_CONFIG.maxPasses,
      satCount: LAUNCHPAD_CONFIG.satCount,
      passIndex: 0,
      progress: 0,
      passDuration: LAUNCHPAD_CONFIG.passDuration,
      gapDuration: LAUNCHPAD_CONFIG.gapDuration,
      gapTimer: 0,
      radiusTiles: 22,
      lanes,
      startX: lane[0],
      startZ: lane[1],
      endX: lane[2],
      endZ: lane[3],
      x: lane[0],
      z: lane[1],
      launchingRockets: [],
      burnupSats: [],
    };
  },

  launchpadAction(
    this: Simulation,
    team: number,
    buildingId: number | null | undefined,
    action: 'build_rocket' | 'build_sat' | 'launch'
  ): boolean {
    const ts = this.teams[team];
    if (!ts || ts.defeated) return false;
    const b =
      (buildingId != null
        ? this.buildings.find(
            (item) => item && item.id === buildingId && item.team === team && item.type === 'launchpad' && item.hp > 0
          )
        : null) ||
      this.buildings.find(
        (item) =>
          item && item.team === team && item.type === 'launchpad' && item.hp > 0 && (item.buildProgress ?? 1.0) >= 1.0
      );
    if (!b || (b.buildProgress ?? 1.0) < 1.0 || b.poweredOff || (b.empTimer || 0) > 0) return false;

    const stage = b.rocketStage || 'empty';
    const costMult = this.getFaction(team).costMult ?? 1.0;

    if (action === 'build_rocket') {
      if (stage !== 'empty') return false;
      const vtxCost = Math.round(LAUNCHPAD_CONFIG.rocketCost * costMult);
      const alyCost = LAUNCHPAD_CONFIG.rocketAlloy;
      if (ts.credits < vtxCost || ts.alloy < alyCost) return false;
      ts.credits -= vtxCost;
      ts.alloy -= alyCost;
      b.rocketStage = 'building_rocket';
      b.rocketTimer = 0;
      b.rocketDuration = LAUNCHPAD_CONFIG.rocketTime;
      b.rocketProgress = 0;
      return true;
    }

    if (action === 'build_sat') {
      if (stage !== 'rocket_ready') return false;
      const vtxCost = Math.round(LAUNCHPAD_CONFIG.satCost * costMult);
      const alyCost = LAUNCHPAD_CONFIG.satAlloy;
      if (ts.credits < vtxCost || ts.alloy < alyCost) return false;
      ts.credits -= vtxCost;
      ts.alloy -= alyCost;
      b.rocketStage = 'building_sat';
      b.rocketTimer = 0;
      b.rocketDuration = LAUNCHPAD_CONFIG.satTime;
      b.rocketProgress = 0;
      return true;
    }

    if (action === 'launch') {
      if (stage !== 'ready_to_launch') return false;
      // Refuse a payload the orbit cannot hold: passes in orbit plus those still riding up must leave room
      const teamSat = this.orbitalSats?.[team];
      const riding = (teamSat?.launchingRockets || []).filter((r) => !r.satsDeployed).length;
      const committed = (teamSat?.passesRemaining || 0) + riding * LAUNCHPAD_CONFIG.maxPasses;
      if (committed + LAUNCHPAD_CONFIG.maxPasses > LAUNCHPAD_CONFIG.maxOrbitPasses) {
        if (team === (this.localTeam ?? 0)) {
          this.popups.push({
            ...popupText('popup.orbitFull'),
            x: b.x,
            y: b.y + 5.2,
            z: b.z,
            team,
            color: '#ff5244',
            life: 1.8,
            maxLife: 1.8,
          });
        }
        return false;
      }
      const vtxCost = Math.round(LAUNCHPAD_CONFIG.launchCost * costMult);
      const alyCost = LAUNCHPAD_CONFIG.launchAlloy;
      if (ts.credits < vtxCost || ts.alloy < alyCost) return false;
      ts.credits -= vtxCost;
      ts.alloy -= alyCost;
      b.rocketStage = 'launching';
      b.rocketTimer = 0;
      b.rocketDuration = LAUNCHPAD_CONFIG.missionDuration;
      b.rocketProgress = 0;
      b.missionPhase = 'liftoff';
      b.catchCarriageY = CARRIAGE.parked;
      b.catchArmClose = ARM_CLOSE_ARMED;

      const sat = this.orbitalSats?.[team];
      if (sat) {
        if (!Array.isArray(sat.launchingRockets)) sat.launchingRockets = [];
        const mission = buildLaunchingRocket(this.nextEntityId++, b.id, team, b.x, b.y, b.z);
        mission.booster.throttle = 1.0;
        mission.booster.flameKind = 'raptor_amber';
        sat.launchingRockets.push(mission);
      }

      this.pushEffect({
        type: 'build_slam',
        x: b.x,
        y: b.y + 0.3,
        z: b.z,
        radius: 5.2,
        life: 0.75,
        maxLife: 0.75,
      });
      this.pushAudioEvent('rocket_launch', { team, x: b.x, z: b.z });
      this._emitAudioEvent({ kind: 'rocket_launch', faction: this._getTeamFactionId(team), wx: b.x, wz: b.z });
      if (team === (this.localTeam ?? 0)) {
        this.pushAlertPing('recon', b.x, b.z, 'STARSHIP LAUNCHED — STARSHIELD DEPLOYING', 'rocket_launch');
        this.popups.push({
          ...popupText('popup.liftoff'),
          x: b.x,
          y: b.y + 5.2,
          z: b.z,
          team,
          color: '#ffbe2e',
          life: 2.2,
          maxLife: 2.2,
        });
      }
      return true;
    }

    return false;
  },

  _updateOrbitalSatellite(this: Simulation, dt: number): void {
    const sats = this.orbitalSats;
    if (!sats || sats.length === 0) return;

    for (let t = 0; t < sats.length; t++) {
      const sat = sats[t];
      if (!sat) continue;
      const hasSatLink = this.teams[t]?.research?.has('upg_sat_optics');
      const lanes = sat.lanes && sat.lanes.length > 0 ? sat.lanes : this._buildTeamOrbitalLanes(t);

      // 1. Advance two-stage Starship liftoff, hot-stage separation, Starshield deploy & Mechazilla catches
      if (Array.isArray(sat.launchingRockets) && sat.launchingRockets.length > 0) {
        for (let rIdx = sat.launchingRockets.length - 1; rIdx >= 0; rIdx--) {
          const r = sat.launchingRockets[rIdx];
          r.age += dt;
          const candPad = r.buildingId != null ? this.buildingById.get(r.buildingId) : undefined;
          const pad =
            candPad && candPad.type === 'launchpad' && candPad.team === t && candPad.hp > 0 ? candPad : undefined;
          const padAlive = Boolean(pad);
          const { catchCarriageY, catchArmClose, events, completed, aborted } = updateStarshipMissionKinematics(
            r,
            padAlive
          );
          const facId = this._getTeamFactionId(t);
          const isLocal = t === (this.localTeam ?? 0);

          if (pad) {
            pad.rocketStage = 'launching';
            pad.rocketTimer = r.age;
            pad.rocketDuration = r.duration;
            pad.rocketProgress = clamp(r.age / Math.max(1.0, r.duration), 0, 1);
            pad.missionPhase = r.phase;
            pad.catchCarriageY = catchCarriageY;
            pad.catchArmClose = catchArmClose;
          }

          for (let ei = 0; ei < events.length; ei++) {
            const ev = events[ei];
            if (ev === 'stage_sep') {
              this.pushEffect({
                type: 'ring',
                x: r.ship.x,
                y: r.ship.y,
                z: r.ship.z,
                radius: 3.4,
                color: '#7ef2ff',
                life: 0.55,
                maxLife: 0.55,
              });
              this._emitAudioEvent({ kind: 'stage_sep', faction: facId, wx: r.ship.x, wz: r.ship.z });
              if (isLocal) {
                this.popups.push({
                  ...popupText('popup.stageSeparation'),
                  x: r.ship.x,
                  y: r.ship.y + 2.6,
                  z: r.ship.z,
                  team: t,
                  color: '#3ef7ff',
                  life: 1.7,
                  maxLife: 1.7,
                });
              }
            } else if (ev === 'sat_deploy') {
              sat.passesRemaining = Math.min(
                LAUNCHPAD_CONFIG.maxOrbitPasses,
                (sat.passesRemaining || 0) + LAUNCHPAD_CONFIG.maxPasses
              );
              if (!sat.active) {
                startNextOrbitPass(sat, lanes, true);
              }
              this.pushEffect({
                type: 'ring',
                x: r.ship.x,
                y: r.ship.y,
                z: r.ship.z,
                radius: 4.8,
                color: '#3ef7ff',
                life: 0.7,
                maxLife: 0.7,
              });
              this._emitAudioEvent({ kind: 'sat_deploy', faction: facId, wx: r.ship.x, wz: r.ship.z });
              if (isLocal) {
                this.pushAlertPing(
                  'recon',
                  r.ship.x,
                  r.ship.z,
                  'STARSHIELD DEPLOYED — ORBITAL SWEEP ONLINE',
                  'sat_deploy'
                );
                this.popups.push({
                  ...popupText('popup.arrayDeployed'),
                  x: r.ship.x,
                  y: r.ship.y + 2.8,
                  z: r.ship.z,
                  team: t,
                  color: '#3ef7ff',
                  life: 2.0,
                  maxLife: 2.0,
                });
              }
            } else if (ev === 'booster_catch') {
              emitMechazillaCatchFx(
                this,
                r,
                facId,
                t,
                isLocal,
                LAUNCHPAD_STACK.boosterHoverY + LAUNCHPAD_STACK.boosterPinY,
                5.8,
                popupText('popup.boosterCaught'),
                '#ffbe2e'
              );
            } else if (ev === 'sonic_boom') {
              this.pushEffect({
                type: 'ring',
                x: r.ship.x,
                y: r.ship.y,
                z: r.ship.z,
                radius: 4.2,
                color: '#ffd87a',
                life: 0.45,
                maxLife: 0.45,
              });
              this._emitAudioEvent({ kind: 'sonic_boom', faction: facId, wx: r.ship.x, wz: r.ship.z });
            } else if (ev === 'ship_catch') {
              emitMechazillaCatchFx(
                this,
                r,
                facId,
                t,
                isLocal,
                LAUNCHPAD_STACK.shipHoverY + LAUNCHPAD_STACK.shipPinY,
                7.2,
                popupText('popup.shipCaught'),
                '#a8ff4a'
              );
            } else if (ev === 'booster_crash') {
              this._emitAudioEvent({ kind: 'explosion', wx: r.booster.x, wz: r.booster.z, blastKind: 'emp_plasma' });
              this.pushEffect({
                type: 'explosion',
                blastProfile: 'emp_plasma',
                x: r.booster.x,
                y: r.booster.y,
                z: r.booster.z,
                radius: 5.5,
                life: 0.85,
                maxLife: 0.85,
              });
            } else if (ev === 'ship_crash') {
              this._emitAudioEvent({ kind: 'explosion', wx: r.ship.x, wz: r.ship.z, blastKind: 'emp_plasma' });
              this.pushEffect({
                type: 'explosion',
                blastProfile: 'emp_plasma',
                x: r.ship.x,
                y: r.ship.y,
                z: r.ship.z,
                radius: 6.0,
                life: 0.9,
                maxLife: 0.9,
              });
              if (isLocal) {
                this.popups.push({
                  ...popupText('popup.padLost', {
                    name: getDefShort(BUILDINGS.launchpad, facId).toUpperCase(),
                    buildingId: 'launchpad',
                    faction: facId,
                  }),
                  x: r.ship.x,
                  y: r.ship.y + 3.0,
                  z: r.ship.z,
                  team: t,
                  color: '#ff5244',
                  life: 2.2,
                  maxLife: 2.2,
                });
              }
            }
          }

          if (completed || aborted) {
            sat.launchingRockets.splice(rIdx, 1);
            if (completed && pad) {
              pad.flightCount = (pad.flightCount || 0) + 1;
              pad.rocketStage = 'rocket_ready';
              pad.rocketTimer = 0;
              pad.rocketProgress = 0;
              pad.rocketDuration = 0;
              pad.missionPhase = '';
              pad.catchCarriageY = CARRIAGE.parked;
              pad.catchArmClose = ARM_CLOSE_READY;
              if (isLocal) {
                this.popups.push({
                  ...popupText('popup.restacked'),
                  x: pad.x,
                  y: pad.y + 4.4,
                  z: pad.z,
                  team: t,
                  color: '#a8ff4a',
                  life: 2.1,
                  maxLife: 2.1,
                });
              }
            }
          }
        }
      }

      // 2. Advance active Starshield pass or inter-pass gap (only while passesRemaining > 0)
      if (sat.active) {
        const isFinalPass = (sat.passesRemaining || 1) <= 1;
        const passEnd = isFinalPass ? LAUNCHPAD_CONFIG.finalPassBurnupProgress : 1.0;
        sat.progress += dt / Math.max(4, sat.passDuration || LAUNCHPAD_CONFIG.passDuration);
        if (sat.progress >= passEnd) {
          if (!isFinalPass) {
            sat.active = false;
            sat.progress = 0;
            sat.passesRemaining = Math.max(0, (sat.passesRemaining || 1) - 1);
            sat.gapTimer = hasSatLink ? 2.2 : sat.gapDuration || LAUNCHPAD_CONFIG.gapDuration;
          } else {
            // Final pass terminates at 75% across the map -> seamless burn-up from live satellite positions
            const vx = sat.endX - sat.startX;
            const vz = sat.endZ - sat.startZ;
            const vLen = Math.hypot(vx, vz) || 1;
            const ux = vx / vLen;
            const uz = vz / vLen;
            const px = -uz;
            const pz = ux;
            const liveNodes = getStarshieldPositions({ ...sat, progress: passEnd });

            sat.active = false;
            sat.progress = 0;
            sat.passesRemaining = 0;

            if (!Array.isArray(sat.burnupSats)) sat.burnupSats = [];
            const margin = 12;
            const leadNode = liveNodes[0];
            const dropCx = clamp(leadNode ? leadNode.x : sat.x, margin, WORLD_SIZE - margin);
            const dropCz = clamp(leadNode ? leadNode.z : sat.z, margin, WORLD_SIZE - margin);

            for (let k = 0; k < liveNodes.length; k++) {
              const node = liveNodes[k];
              const sx = clamp(node.x, margin, WORLD_SIZE - margin);
              const sz = clamp(node.z, margin, WORLD_SIZE - margin);
              const groundY = this.map?.getHeightAtWorld?.(sx, sz) ?? 0;
              const sy = Math.min(50, groundY + 26.0 + (k % 2 === 0 ? 0.9 : 0.0));
              const dur = Math.max(2.6, LAUNCHPAD_CONFIG.burnupDuration - k * 0.14);

              const tx =
                ux > 1e-4
                  ? Math.max(0, (WORLD_SIZE - margin - sx) / ux)
                  : ux < -1e-4
                    ? Math.max(0, (margin - sx) / ux)
                    : Infinity;
              const tz =
                uz > 1e-4
                  ? Math.max(0, (WORLD_SIZE - margin - sz) / uz)
                  : uz < -1e-4
                    ? Math.max(0, (margin - sz) / uz)
                    : Infinity;
              const safeDist = Math.min(tx, tz);
              const rawSpeed = 12.2 + (k % 3) * 1.2;
              const speed = Number.isFinite(safeDist) ? Math.min(rawSpeed, (safeDist * 0.88) / dur) : rawSpeed;
              const sideSign = k === 0 ? 0 : k % 2 === 1 ? 1 : -1;

              sat.burnupSats.push({
                id: this.nextEntityId++,
                x: sx,
                y: sy,
                z: sz,
                vx: ux * speed + px * sideSign * 0.35,
                vy: -(5.2 + (k % 3) * 0.38),
                vz: uz * speed + pz * sideSign * 0.35,
                age: 0,
                duration: dur,
                seed: (sat.passIndex + 1) * 31 + k * 17,
              });
            }
            if (Array.isArray(this.lights)) {
              this.lights.push({
                x: dropCx,
                y: 26,
                z: dropCz,
                r: 1.0,
                g: 0.56,
                b: 0.16,
                intensity: 3.4,
                radius: 24.0,
                life: 1.8,
                maxLife: 1.8,
              });
            }
            this.pushAudioEvent('sat_burnup', { team: t, x: dropCx, z: dropCz });
            this._emitAudioEvent({ kind: 'sat_burnup', faction: this._getTeamFactionId(t), wx: dropCx, wz: dropCz });
            if (t === (this.localTeam ?? 0)) {
              this.pushAlertPing(
                'recon',
                dropCx,
                dropCz,
                'STARSHIELD DEORBITING — ATMOSPHERIC BURN-UP',
                'sat_burnup',
                6.0
              );
              this.popups.push({
                ...popupText('popup.deorbit'),
                x: dropCx,
                y: 12,
                z: dropCz,
                team: t,
                color: '#ff7b39',
                life: 2.6,
                maxLife: 2.6,
              });
            }
          }
        } else {
          sat.x = lerp(sat.startX, sat.endX, sat.progress);
          sat.z = lerp(sat.startZ, sat.endZ, sat.progress);
        }
      } else if ((sat.passesRemaining || 0) > 0) {
        sat.gapTimer = Math.max(0, sat.gapTimer - dt);
        if (sat.gapTimer <= 0) {
          startNextOrbitPass(sat, lanes, false);
        }
      }

      // 3. Integrate deorbiting burn-up satellites plunging & disintegrating in upper atmosphere
      if (Array.isArray(sat.burnupSats) && sat.burnupSats.length > 0) {
        for (let bi = sat.burnupSats.length - 1; bi >= 0; bi--) {
          const b = sat.burnupSats[bi];
          b.age += dt;
          if (b.age >= 0) {
            b.x += b.vx * dt;
            b.y += b.vy * dt;
            b.z += b.vz * dt;
          }
          if (
            b.age >= b.duration ||
            b.y <= 7.5 ||
            b.x <= 4 ||
            b.x >= WORLD_SIZE - 4 ||
            b.z <= 4 ||
            b.z >= WORLD_SIZE - 4
          ) {
            this._emitAudioEvent({ kind: 'explosion', wx: b.x, wz: b.z, blastKind: 'emp_plasma' });
            this.pushEffect({
              type: 'explosion',
              blastProfile: 'emp_plasma',
              x: b.x,
              y: b.y,
              z: b.z,
              radius: 4.5,
              life: 0.7,
              maxLife: 0.7,
            });
            sat.burnupSats.splice(bi, 1);
          }
        }
      }
    }

    const lt = this.localTeam ?? 0;
    this.orbitalSat = sats[lt] || sats[0] || null;
  },

  _updateBuildings(this: Simulation, dt: number): void {
    if (!this._yardCounts || this._yardCounts.length < this.teams.length) {
      this._yardCounts = new Int32Array(this.teams.length);
    }
    const yardCounts = this._yardCounts;
    yardCounts.fill(0, 0, this.teams.length);
    for (let yi = 0; yi < this.buildings.length; yi++) {
      const yb = this.buildings[yi];
      if (yb && yb.type === 'yard' && yb.hp > 0 && (yb.buildProgress ?? 1.0) >= 1.0 && !yb.poweredOff && !yb.packing) {
        if (yb.team >= 0 && yb.team < yardCounts.length) yardCounts[yb.team]++;
      }
    }

    for (let i = 0; i < this.buildings.length; i++) {
      const b = this.buildings[i];
      if (b.hp <= 0) continue;

      const ts = this.teams[b.team];
      b.animPhase += dt;
      b.recoil *= Math.exp(-dt * 12);
      b.unloading = false;
      if ((b.blindFlashTimer ?? 0) > 0) {
        b.blindFlashTimer = Math.max(0, b.blindFlashTimer! - dt);
      }

      // Packing Construction Yard -> MCV
      if (b.packing && b.type === 'yard') {
        const pDur = Math.max(0.5, b.packDuration || 3.0);
        b.packProgress = Math.min(1.0, (b.packProgress || 0) + dt / pDur);
        b.buildAnim = clamp(1.0 - b.packProgress * 0.72, 0.28, 1.0);
        if (b.packProgress >= 1.0) {
          const hpRatio = clamp(b.hp / Math.max(1, b.maxHp), 0.1, 1.0);
          const teamId = b.team;
          const oldId = b.id;
          const bx = b.x;
          const by = b.y;
          const bz = b.z;
          this.buildings.splice(i, 1);
          this.buildingById.delete(oldId);
          i--;
          this.pathfinder.updateBuildingObstacles(this.buildings, this.teams);
          this._bldSpatialVer = (this._bldSpatialVer || 0) + 1;
          this._influenceVersion = (this._influenceVersion || 0) + 1;
          this.recalculateEconomy();
          if (teamId === (this.localTeam ?? 0)) this._rebuildInfluenceField();

          const mcv = this.spawnUnit(teamId, 'mcv', bx, bz, 0);
          if (mcv) {
            mcv.yardTier = clamp(b.yardTier || 1, 1, 4);
            mcv.hp = Math.max(1, Math.round(mcv.maxHp * hpRatio));
            mcv._prevHp = mcv.hp;
            this._selectionSwaps.push({ team: teamId, oldId, newId: mcv.id });
            this._recordNetEvent({ k: 'selSwap', team: teamId, oldId, newId: mcv.id });
            this.nomadic?.recordRelocation?.(teamId);
            this._emitAudioEvent({ kind: 'siege_anchor', team: teamId, wx: bx, wz: bz });
          }
          this.pushEffect({
            type: 'build_slam',
            x: bx,
            y: by + 0.3,
            z: bz,
            radius: 3.2,
            life: 0.45,
            maxLife: 0.45,
          });
          if (teamId === (this.localTeam ?? 0)) {
            this.popups.push({
              ...popupText('popup.packed'),
              x: bx,
              y: by + 2.8,
              z: bz,
              team: teamId,
              color: '#3ef7ff',
              life: 1.5,
              maxLife: 1.5,
            });
          }
        }
        continue;
      }

      // On-ground foundation-first construction progress (multiple Yards boost construction up to 2x)
      const curProg = b.buildProgress ?? b.buildAnim ?? 1.0;
      if (curProg < 1.0) {
        const dur = Math.max(0.2, b.buildDuration || 6.0);
        const deployRatio = b._deployHpRatio;
        const hasDeployRatio = deployRatio !== undefined && Number.isFinite(deployRatio);
        const powerMult = b.type === 'yard' && hasDeployRatio ? 1.0 : ts?.lowPower ? 0.55 : 1.0;
        const yardCount = Math.max(1, yardCounts[b.team] || 0);
        const yardSpeedMult = Math.min(2.0, 1.0 + Math.max(0, yardCount - 1) * 0.25);
        let nextProg = Math.min(1.0, curProg + (dt / dur) * powerMult * yardSpeedMult);
        if (nextProg >= 0.9999) nextProg = 1.0;
        const deltaProg = nextProg - curProg;
        b.buildProgress = nextProg;
        b.buildAnim = nextProg;
        const hpCapRatio = hasDeployRatio ? clamp(deployRatio, 0.1, 1.0) : 1.0;
        const targetFinalHp = Math.max(25, Math.round(b.maxHp * hpCapRatio));
        if (deltaProg > 0) {
          b.hp = Math.min(targetFinalHp, b.hp + deltaProg * targetFinalHp * 0.85);
        }

        if (nextProg >= 1.0) {
          b.buildProgress = 1.0;
          b.buildAnim = 1.0;
          b.constructing = false;
          if (hasDeployRatio) {
            b.hp = Math.max(25, Math.round(b.maxHp * clamp(deployRatio, 0.1, 1.0)));
            delete b._deployHpRatio;
          }
          const def = BUILDINGS[b.type];
          if (b.type === 'sleeper') {
            this.sleepers?.registerSleeper?.(b);
          }
          if (this.doomsday?.active) {
            this.doomsday.onBuildingCompleted(b);
          }
          this.pushEffect({
            type: 'build_slam',
            x: b.x,
            y: b.y + 0.2,
            z: b.z,
            radius: Math.max(b.w, b.h) * TILE_SIZE * 0.55,
            life: 0.45,
            maxLife: 0.45,
          });
          this._bldSpatialVer = (this._bldSpatialVer || 0) + 1;
          this._influenceVersion = (this._influenceVersion || 0) + 1;
          this.recalculateEconomy();
          if (b.team === this.localTeam) this._rebuildInfluenceField();
          this.pushAudioEvent('build_complete', { type: b.type, team: b.team, x: b.x, z: b.z });
          const bFaction = this._getTeamFactionId(b.team);
          this._emitAudioEvent({
            kind: 'build_complete',
            team: b.team,
            faction: bFaction,
            wx: b.x,
            wz: b.z,
          });
          if (b.team === (this.localTeam ?? 0)) {
            if (b.type === 'superweapon' && !ts?.lowPower && (ts?.powerCooldowns?.catalyst_strike || 0) <= 0) {
              this._prevLocalSuperweaponReady = true;
              if (!this.doomsday?.active) {
                const catName = getDefName(POWERS.catalyst_strike, bFaction).toUpperCase();
                this.pushAlertPing('superweapon', b.x, b.z, `${catName} READY`, 'superweapon_ready');
              }
            } else {
              this._emitAudioEvent({
                kind: 'announce',
                cue: 'construction_complete',
                faction: bFaction,
                wx: b.x,
                wz: b.z,
                label: 'CONSTRUCTION COMPLETE',
              });
            }
          }
          if (def?.spawnsHarvester) {
            const dockTile = this.findExitTileNearBuilding(b) || { tx: b.tx, tz: b.tz + b.h };
            const dockWorld = this.map.tileToWorld(dockTile.tx, dockTile.tz);
            this.spawnUnit(b.team, 'harvester', dockWorld.x, dockWorld.z, b.turretYaw);
          }
          if (def?.spawnsSalvager) {
            const dockTile = this.findExitTileNearBuilding(b) || { tx: b.tx, tz: b.tz + b.h };
            const dockWorld = this.map.tileToWorld(dockTile.tx, dockTile.tz);
            this.spawnUnit(b.team, 'salvager', dockWorld.x, dockWorld.z, b.turretYaw);
          }
        } else {
          b.constructing = true;
          continue;
        }
      } else if (b.constructing) {
        b.constructing = false;
      }

      // 4-Tier Construction Yard, Tier-2 Silo / Alloy Vault, & 3-Tier Refinery / Scrap Facility Upgrade progress
      const isYardUpgrade = b.type === 'yard' && (b.upgradingTier || 0) >= 2 && (b.upgradingTier || 0) <= 4;
      const isSiloUpgrade = (b.type === 'silo' || b.type === 'alloysilo') && b.upgradingTier === 2;
      const isFacilityUpgrade =
        (b.type === 'refinery' || b.type === 'extractor') && (b.upgradingTier === 2 || b.upgradingTier === 3);
      if (isYardUpgrade || isSiloUpgrade || isFacilityUpgrade) {
        const nextTier = b.upgradingTier;
        const yardTierDef = isYardUpgrade ? YARD_TIERS[nextTier] : null;
        const siloSpec = isSiloUpgrade ? SILO_TIER2_UPGRADE[b.type as 'silo' | 'alloysilo'] : null;
        const facilitySpec = isFacilityUpgrade ? FACILITY_TIERS[b.type as 'refinery' | 'extractor'][nextTier] : null;
        const dur = Math.max(1.0, yardTierDef?.time || siloSpec?.time || facilitySpec?.time || 10);
        const powerMult = ts?.lowPower ? 0.55 : 1.0;
        const buildSpeedMult =
          (this.getFaction(b.team).buildSpeedMult ?? 1.0) *
          (this.relics?.getTeamBonuses?.(b.team)?.buildSpeedMult ?? 1.0) *
          (this.strategy?.getWonderBonuses?.(b.team)?.prodSpeedMult ?? 1.0) *
          this._getUnfairAiMult(b.team, 'buildRateMult');
        b.upgradeProgress = Math.min(1.0, (b.upgradeProgress || 0) + (dt / dur) * powerMult * buildSpeedMult);
        if (b.upgradeProgress >= 1.0) {
          b.yardTier = nextTier;
          b.upgradingTier = 0;
          b.upgradeProgress = 0;
          b._upgradePaidCredits = 0;
          b._upgradePaidAlloy = 0;
          if (isYardUpgrade) {
            this._applyYardTierStats(b, nextTier, { healDelta: true });
          } else if (siloSpec || facilitySpec) {
            const hpBonus = siloSpec?.hpBonus ?? facilitySpec?.hpBonus ?? 0;
            const prevMax = b.maxHp;
            const def = resolveBuildingDef(b.type, this.teams[b.team]?.faction) || BUILDINGS[b.type];
            const fac = this.getFaction(b.team);
            const facHpMult = fac.buildingHpMult ?? fac.hpMult ?? 1.0;
            const baseMax = b._baseMaxHp || Math.round((def?.hp || prevMax) * facHpMult);
            b._baseMaxHp = baseMax;
            const nextMax = Math.round(baseMax * (1 + hpBonus));
            b.maxHp = Math.max(prevMax, nextMax);
            if (b.maxHp > prevMax) b.hp = Math.min(b.maxHp, b.hp + (b.maxHp - prevMax));
          }
          this.recalculateEconomy();
          this.pushEffect({
            type: 'build_slam',
            x: b.x,
            y: b.y + 0.3,
            z: b.z,
            radius: Math.max(b.w, b.h) * TILE_SIZE * 0.65,
            life: 0.55,
            maxLife: 0.55,
          });
          const bFaction = this._getTeamFactionId(b.team);
          this.pushAudioEvent('facility_upgrade_complete', {
            type: b.type,
            team: b.team,
            x: b.x,
            z: b.z,
            yardTier: nextTier,
          });
          this._emitAudioEvent({
            kind: 'facility_upgrade_complete',
            team: b.team,
            faction: bFaction,
            wx: b.x,
            wz: b.z,
            buildingType: b.type,
            yardTier: nextTier,
          });
          if (b.team === (this.localTeam ?? 0)) {
            const notice = isYardUpgrade
              ? popupText('popup.yardOnline', {
                  name: getYardTierName(nextTier, bFaction).toUpperCase(),
                  tier: nextTier,
                  faction: bFaction,
                  cap: yardTierDef?.popCap || 75,
                })
              : isFacilityUpgrade && facilitySpec
                ? popupText('popup.facilityOnline', {
                    name: facilitySpec.name.toUpperCase(),
                    buildingId: b.type,
                    faction: bFaction,
                    tier: nextTier,
                    rate: facilitySpec.processRate,
                    resource: b.type === 'refinery' ? 'VTX' : 'ALY',
                  })
                : popupText('popup.storageOnline', {
                    name: getDefName(BUILDINGS[b.type], bFaction).toUpperCase(),
                    buildingId: b.type,
                    faction: bFaction,
                    resource: b.type === 'silo' ? 'VTX' : 'ALY',
                  });
            const alertText = isYardUpgrade
              ? `${getYardTierName(nextTier, bFaction)} complete — Pop Cap ${yardTierDef?.popCap}`
              : isFacilityUpgrade && facilitySpec
                ? `${getDefName(BUILDINGS[b.type], bFaction)} Tier ${nextTier} complete — ${facilitySpec.processRate} ${b.type === 'refinery' ? 'VTX' : 'Alloy'}/s cap`
                : b.type === 'silo'
                  ? `${getDefName(BUILDINGS.silo, bFaction)} Tier 2 complete — +10,000 VTX cap`
                  : `${getDefName(BUILDINGS.alloysilo, bFaction)} Tier 2 complete — +10,000 Alloy cap`;
            this.popups.push({
              ...notice,
              x: b.x,
              y: b.y + 3.6,
              z: b.z,
              team: b.team,
              color: '#f5c438',
              life: 2.0,
              maxLife: 2.0,
            });
            this.pushAlert('ready', alertText, b.x, b.z, b.team, { key: notice.textKey, params: notice.textParams });
            this._emitAudioEvent({
              kind: 'announce',
              cue: 'construction_complete',
              faction: bFaction,
              wx: b.x,
              wz: b.z,
              label: 'CONSTRUCTION COMPLETE',
            });
          }
        }
      }

      // Orbital Launchpad reusable Starship stack -> Starshield payload -> two-stage flight & Mechazilla recovery
      if (b.type === 'launchpad') {
        const st = b.rocketStage || 'empty';
        if (st === 'building_rocket' || st === 'building_sat') {
          const powerMult = ts?.lowPower ? 0.55 : 1.0;
          const dur = Math.max(
            0.5,
            b.rocketDuration || (st === 'building_rocket' ? LAUNCHPAD_CONFIG.rocketTime : LAUNCHPAD_CONFIG.satTime)
          );
          b.rocketTimer = (b.rocketTimer || 0) + dt * powerMult;
          b.rocketProgress = clamp(b.rocketTimer / dur, 0, 1);
          b.catchCarriageY =
            st === 'building_rocket'
              ? lerp(CARRIAGE.boosterOnMount, CARRIAGE.parked, b.rocketProgress)
              : CARRIAGE.parked;
          b.catchArmClose = st === 'building_rocket' ? 0.55 : 0.45;
          if (b.rocketProgress >= 1.0) {
            if (st === 'building_rocket') {
              b.rocketStage = 'rocket_ready';
              b.rocketTimer = 0;
              b.rocketProgress = 0;
              b.catchCarriageY = CARRIAGE.parked;
              b.catchArmClose = ARM_CLOSE_READY;
              if (b.team === (this.localTeam ?? 0)) {
                this.popups.push({
                  ...popupText('popup.stackReady'),
                  x: b.x,
                  y: b.y + 4.4,
                  z: b.z,
                  team: b.team,
                  color: '#3ef7ff',
                  life: 1.8,
                  maxLife: 1.8,
                });
              }
            } else if (st === 'building_sat') {
              b.rocketStage = 'ready_to_launch';
              b.rocketTimer = 0;
              b.rocketProgress = 0;
              b.catchCarriageY = CARRIAGE.parked;
              b.catchArmClose = ARM_CLOSE_ARMED;
              const bFaction = this._getTeamFactionId(b.team);
              this.pushAudioEvent('launchpad_payload_lock', { team: b.team, x: b.x, z: b.z, buildingId: b.id });
              this._emitAudioEvent({
                kind: 'launchpad_payload_lock',
                team: b.team,
                faction: bFaction,
                wx: b.x,
                wz: b.z,
              });
              if (b.team === (this.localTeam ?? 0)) {
                this.popups.push({
                  ...popupText('popup.payloadReady'),
                  x: b.x,
                  y: b.y + 4.6,
                  z: b.z,
                  team: b.team,
                  color: '#a8ff4a',
                  life: 2.0,
                  maxLife: 2.0,
                });
              }
            }
          }
        } else if (st === 'launching') {
          const teamSat = this.orbitalSats?.[b.team];
          const activeMission = teamSat?.launchingRockets?.some((r) => r.buildingId === b.id);
          if (!activeMission) {
            b.rocketStage = 'rocket_ready';
            b.rocketTimer = 0;
            b.rocketProgress = 0;
            b.rocketDuration = 0;
            b.missionPhase = '';
            b.catchCarriageY = CARRIAGE.parked;
            b.catchArmClose = ARM_CLOSE_READY;
          }
        } else {
          b.catchCarriageY = st === 'empty' ? CARRIAGE.empty : CARRIAGE.parked;
          b.catchArmClose = st === 'ready_to_launch' ? ARM_CLOSE_ARMED : st === 'rocket_ready' ? ARM_CLOSE_READY : 0.25;
        }
      }

      // Rate-limited spatial work cues for active upgraded Vitrix Refineries & Scrap Smelters / Arc Kilns
      if (!b.poweredOff && !b.packing && b.processingActive) {
        const tier = b.yardTier || 1;
        if (b.type === 'refinery' && tier >= 2) {
          const intervalSec = tier >= 3 ? 7.5 : 9.0;
          const initialDelaySec = 1.5 + ((b.id * 1.73) % 2.5);
          if (
            canEmitActiveWorkCue(
              this,
              `refinery_cracker_pulse:b:${b.id}`,
              `refinery_cracker_pulse:t:${b.team}`,
              intervalSec,
              4.5,
              initialDelaySec
            )
          ) {
            this._emitAudioEvent({
              kind: 'refinery_cracker_pulse',
              team: b.team,
              faction: this._getTeamFactionId(b.team),
              wx: b.x,
              wz: b.z,
              yardTier: tier,
            });
          }
        } else if (b.type === 'extractor') {
          const intervalSec = tier >= 3 ? 8.0 : tier >= 2 ? 9.0 : 10.5;
          const initialDelaySec = 2.0 + ((b.id * 2.17) % 2.5);
          if (
            canEmitActiveWorkCue(
              this,
              `smelter_arc_pour:b:${b.id}`,
              `smelter_arc_pour:t:${b.team}`,
              intervalSec,
              4.5,
              initialDelaySec
            )
          ) {
            this._emitAudioEvent({
              kind: 'smelter_arc_pour',
              team: b.team,
              faction: this._getTeamFactionId(b.team),
              wx: b.x,
              wz: b.z,
              yardTier: tier,
            });
          }
        }
      }

      // Passive self-repair on Chitin Ramparts/Maw-Gates (+6 HP/s) & Citadel Tier 3 Walls (+14 HP/s)
      const wallDef = BUILDINGS[b.type];
      if (wallDef?.isWall && b.hp < b.maxHp) {
        const wallFactionId = this._getTeamFactionId(b.team);
        const wallRegenMult =
          (this.relics?.getTeamBonuses?.(b.team)?.vitrixRegenMult ?? 1.0) *
          (this.strategy?.getDoctrineBonuses?.(b.team)?.regenMult ?? 1.0);
        const wallRegenRate = Math.min(
          28.0,
          ((wallFactionId === 'chitin' ? 6.0 : 0) + ((b.wallTier || 1) >= 3 ? 14.0 : 0)) * wallRegenMult
        );
        if (wallRegenRate > 0) {
          b.hp += this._consumeRepairAlloy(
            b.team,
            Math.min(b.maxHp - b.hp, wallRegenRate * dt),
            REPAIR_CONFIG.selfAlloyPerHp,
            dt
          );
        }
      }

      // Fortress Gate automatic ally pass-through door animation
      if (wallDef?.isGate) {
        let allyNear = false;
        let enemyNear = false;
        if (this._unitGridBuiltTick === this.tick && this._unitGridCells) {
          forEachSpatialUnitInBox(this, b.x - 5.0, b.x + 5.0, b.z - 5.0, b.z + 5.0, this._unitGridCells, (u) => {
            if (!u || u.hp <= 0 || u.flying) return;
            const ddx = u.x - b.x;
            const ddz = u.z - b.z;
            const d2 = ddx * ddx + ddz * ddz;
            if (this.isAllyTeam(b.team, u.team)) {
              if (d2 <= 4.8 * 4.8) allyNear = true;
            } else if (this.isEnemyTeam(b.team, u.team)) {
              if (d2 <= 4.2 * 4.2) enemyNear = true;
            }
          });
        } else {
          for (let ui = 0; ui < this.units.length; ui++) {
            const u = this.units[ui];
            if (!u || u.hp <= 0 || u.flying) continue;
            const d = Math.hypot(u.x - b.x, u.z - b.z);
            if (this.isAllyTeam(b.team, u.team)) {
              if (d <= 4.8) allyNear = true;
            } else if (this.isEnemyTeam(b.team, u.team)) {
              if (d <= 4.2) enemyNear = true;
            }
          }
        }
        const shouldOpen = allyNear && !enemyNear;
        b.gateOpen = clamp((b.gateOpen || 0) + (shouldOpen ? 1 : -1) * dt * 4.5, 0, 1);
      }

      // Regenerate ONLY destroyed drones in Hive Pod / Repair Depot magazines
      if (b.droneMax > 0 && !b.poweredOff && (b.droneRegenRate ?? 0) > 0) {
        const deployed = b.droneDeployed || 0;
        const reserve = b.droneReserve || 0;
        const missing = Math.max(0, b.droneMax - reserve - deployed);
        if (missing > 0) {
          const pwrMult = b.requiresPower && ts.lowPower ? 0.5 : 1.0;
          const maxCap = Math.max(0, b.droneMax - deployed);
          b.droneReserve = Math.min(maxCap, reserve + Math.min(missing, (b.droneRegenRate ?? 0) * pwrMult * dt));
        }
      }

      // Built-in self-repair micro-drones on structures & walls (after 4s out-of-combat delay, costs Alloy)
      if (b.hp < (b._prevHp ?? b.hp)) {
        b.selfRepairCooldown = REPAIR_CONFIG.combatDelay;
        b.selfRepairActive = false;
      }
      b.selfRepairCooldown = Math.max(0, (b.selfRepairCooldown || 0) - dt);

      // The wrench dispatches a Sapper for Wonders. Only physical crews
      // and depot drones can restore their HP.
      if (b.type === 'wonder' || b.hp >= b.maxHp) b.repairing = false;
      if (b.repairing) {
        const hp = Math.min(b.maxHp - b.hp, REPAIR_CONFIG.manualRate * dt);
        b.hp += this._consumeRepairAlloy(b.team, hp, REPAIR_CONFIG.manualAlloyPerHp, dt);
        if (b.hp >= b.maxHp) b.repairing = false;
      }

      if (b.type !== 'wonder' && b.hp < b.maxHp && b.selfRepairCooldown <= 0) {
        const selfRate = wallDef?.isWall ? REPAIR_CONFIG.wallSelfRate : REPAIR_CONFIG.structureSelfRate;
        const wantHeal = Math.min(b.maxHp - b.hp, selfRate * dt);
        const actualHeal = this._consumeRepairAlloy(b.team, wantHeal, REPAIR_CONFIG.selfAlloyPerHp, dt);
        if (actualHeal > 0) {
          b.hp = Math.min(b.maxHp, b.hp + actualHeal);
          b.selfRepairActive = true;
        } else {
          b.selfRepairActive = false;
        }
      } else {
        b.selfRepairActive = false;
      }
      b._prevHp = b.hp;

      // Repair Depot dispatches autonomous destroyable repair drones across connected base area of influence
      if (b.type === 'repairbay') {
        b.dispatchCooldown = Math.max(0, (b.dispatchCooldown || 0) - dt);
        const online = !b.poweredOff && !ts.lowPower && (b.empTimer || 0) <= 1.5;
        const canFund = (ts.alloy ?? 0) > 0.25;
        if (online && canFund && Math.floor(b.droneReserve || 0) >= 1 && b.dispatchCooldown <= 0) {
          const target = this._findRepairDroneTarget(b, null);
          if (target) {
            const def = BUILDINGS.repairbay;
            const droneHp = def.droneHp || 65;
            const hoverH = def.droneHoverHeight || 2.4;
            b.droneReserve = Math.max(0, (b.droneReserve || 0) - 1);
            b.droneDeployed = (b.droneDeployed || 0) + 1;
            b.dispatchCooldown = 0.18;
            const drone: SimRepairDrone = {
              id: this.nextEntityId++,
              kind: 'repair_drone',
              team: b.team,
              depotId: b.id,
              targetId: target.id,
              targetKind: target.kind,
              x: b.x,
              y: b.y + hoverH,
              z: b.z,
              prevX: b.x,
              prevY: b.y + hoverH,
              prevZ: b.z,
              yaw: 0,
              hp: droneHp,
              maxHp: droneHp,
              speed: def.droneSpeed || 18,
              healRate: def.healRate || 26,
              hoverHeight: hoverH,
              radius: 0.45,
              flying: true,
              hitFlash: 0,
              empTimer: 0,
              phase: 'outbound',
              sparkTimer: 0,
              orbitPhase: this.rng.range(0, Math.PI * 2),
              beamActive: false,
              beamX: target.x,
              beamY: target.y + 0.8,
              beamZ: target.z,
            };
            this.repairDrones.push(drone);
            this.repairDroneById.set(drone.id, drone);
          }
        }
      }

      // Defensive structures (Turret, SAM, Hive Pod, EMP Pylon, Sleeper Pod & Prism Obelisk)
      if (b.weapon) {
        if (b.type === 'sleeper') {
          const sleeperInfo = this.sleepers?.getSleeperState?.(b.id);
          const sleeperSt = sleeperInfo?.state ?? b.sleeperState;
          if (sleeperSt !== 'sprung') {
            b.cooldown = Math.max(0, b.cooldown - dt);
            continue;
          }
        }
        if (b.poweredOff || b.lowPower || (b.requiresPower && ts.lowPower)) {
          b.charge = Math.max(0, b.charge - dt * 1.5);
          continue;
        }

        const empRate = (b.empTimer || 0) > 0 ? 0.35 : 1.0;
        const obeliskMult = b.type === 'obelisk' && ts.research.has('upg_power_grid') ? 1.2 : 1.0;
        const aiRateMult = ts.research.has('upg_ai_telemetry') ? 1.2 : 1.0;
        const relicDefRate = this.relics?.getTeamBonuses?.(b.team)?.defenseFireRateMult ?? 1.0;
        const stratDir = this.strategy?.getDirectiveBonuses?.(b.team);
        const stratAdj = this.strategy?.getAdjacencyBonus?.(b);
        const stratRateMult = (stratDir?.rofMult ?? 1.0) * (stratAdj?.bastionFireRateMult ?? 1.0);
        const effectiveCd = b.weapon.cooldown / (obeliskMult * aiRateMult * relicDefRate * stratRateMult);
        b.cooldown = Math.max(0, b.cooldown - dt * ts.powerFactor * empRate);
        if (b.requiresPower) {
          b.charge = clamp(1.0 - b.cooldown / effectiveCd, 0, 1);
        }

        if ((b.empTimer || 0) > 1.5) continue;

        const effRange = this._getEffectiveRange(b.team, b.weapon, b);
        const target = this._findBestTarget(b.x, b.z, b.team, effRange, b.weapon, b);
        if (target) recordDefenseLock(b, target.id, this.tick);

        // Active EMP Pylon also auto-pulses if hostile swarm/missile projectiles or active drone swarms enter range
        let incomingSwarm: (typeof this.activeSwarms)[number] | (typeof this.projectiles)[number] | undefined;
        if (!target && b.weapon.interceptsSwarms && b.cooldown <= 0) {
          incomingSwarm =
            this.activeSwarms.find(
              (s) => s && this.isEnemyTeam(b.team, s.team) && Math.hypot(s.x - b.x, s.z - b.z) <= effRange
            ) ||
            this.projectiles.find(
              (p) =>
                p && this.isEnemyTeam(b.team, p.team) && p.interceptable && Math.hypot(p.x - b.x, p.z - b.z) <= effRange
            );
        }

        if (target) {
          if (this.tacticalGauntlet?.active && target.kind === 'unit') {
            this.tacticalGauntlet.onDefenseContact(b, target);
          }
          const bMinRange = b.weapon.minRange ?? 0;
          const targetDist = Math.hypot(target.x - b.x, target.z - b.z);
          const targetYaw = Math.atan2(target.x - b.x, target.z - b.z);
          b.turretYaw = lerpAngle(b.turretYaw, targetYaw, clamp(6.0 * dt, 0, 1));
          const isOmni = b.weapon.projectile === 'emp_pulse' || b.weapon.projectile === 'swarm';
          if (
            targetDist >= bMinRange &&
            b.cooldown <= 0 &&
            (isOmni || Math.abs(angleDiff(b.turretYaw, targetYaw)) < 0.45)
          ) {
            this._fireWeapon(b, b.weapon, target);
          }
        } else if (incomingSwarm) {
          const fallbackTarget = {
            id: null as unknown as number,
            kind: 'neutral' as const,
            x: incomingSwarm.x,
            y: incomingSwarm.y,
            z: incomingSwarm.z,
            hp: 1,
          };
          this._fireWeapon(b, b.weapon, fallbackTarget);
        }
      }
    }
  },
};
