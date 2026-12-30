import { LAUNCHPAD_CONFIG } from '../../game/config.js';
import { restoreLaunchingRocket, updateStarshipMissionKinematics } from '../../game/sim/buildingsAndPowers.js';
import { lerp } from '../math.js';
import type { OrbitalBurnupSatLike, OrbitalLaunchingRocketLike, OrbitalSatLike } from './programsAndBuffers.js';

/** Re-evaluate the flight on a private copy, including both stage poses.
 * Staged previews already supply the scaled flight at the requested time. */
export function launchPose(rocket: OrbitalLaunchingRocketLike, delay: number): OrbitalLaunchingRocketLike {
  if (!delay || rocket.storyScale != null || !rocket.age || rocket.padX == null || rocket.padZ == null) return rocket;
  const copy = restoreLaunchingRocket({ ...rocket, age: rocket.age - delay }, null);
  updateStarshipMissionKinematics(copy, !copy.padDestroyed);
  return copy;
}

/** The ground footprint, orbital nodes and contact sweep share one point on the pass. */
export function satellitePose(sat: OrbitalSatLike, delay: number) {
  if (
    !delay ||
    sat.progress == null ||
    sat.startX == null ||
    sat.endX == null ||
    sat.startZ == null ||
    sat.endZ == null
  )
    return sat;
  // Snapshots round progress to hundredths, enough to jump several world units.
  // Project the higher precision footprint onto the pass before shifting its clock.
  const dx = sat.endX - sat.startX;
  const dz = sat.endZ - sat.startZ;
  const lengthSq = dx * dx + dz * dz;
  const t = lengthSq > 0.01 ? ((sat.x - sat.startX) * dx + (sat.z - sat.startZ) * dz) / lengthSq : sat.progress;
  const progress = Math.max(0, t - delay / Math.max(4, sat.passDuration || LAUNCHPAD_CONFIG.passDuration));
  return {
    ...sat,
    progress,
    x: lerp(sat.startX, sat.endX, progress),
    z: lerp(sat.startZ, sat.endZ, progress),
  };
}

export function burnupPose(body: OrbitalBurnupSatLike, delay: number) {
  if (!delay || body.age == null || body.age <= 0) return body;
  const dt = Math.min(delay, body.age);
  return {
    ...body,
    age: body.age - dt,
    x: body.x - (body.vx ?? 0) * dt,
    y: body.y - (body.vy ?? 0) * dt,
    z: body.z - (body.vz ?? 0) * dt,
  };
}
