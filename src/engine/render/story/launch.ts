import { buildLaunchingRocket, updateStarshipMissionKinematics } from '../../../game/sim/buildingsAndPowers.js';
import { CARRIAGE } from '../../../game/launchpadStack.js';
import type { CampaignCommandId } from '../../../game/campaign/types.js';
import { clamp } from '../../math.js';
import type { OrbitalLaunchingRocketLike, RenderEntityData, RenderSimulationLike } from '../programsAndBuffers.js';
import type { StoryEffect } from './effects.js';

export interface StoryLaunch {
  x: number;
  y: number;
  z: number;
  scale: number;
  age: number;
  mode: 'empty' | 'parked' | 'flight';
}

// Rebuild a transient flight at the narration time. The simulation's pose
// sampler only touches this local record, never the player's launch state.
export function launchPose(site: StoryLaunch, origin: readonly number[] = [0, 0, 0], index = 0) {
  const { scale, age } = site;
  const x = site.x + origin[0],
    y = site.y + origin[1],
    z = site.z + origin[2];
  const rocket = buildLaunchingRocket(index + 1, index + 1, 0, x, y, z);
  // Hold the corridor fixed relative to the quay. Moving the set away
  // from the map centre must not move the ship out of the camera frame.
  rocket.dirX = 0.8;
  rocket.dirZ = -0.6;
  rocket.age = clamp(age, 0, rocket.duration);
  const controls = updateStarshipMissionKinematics(rocket, true);
  // The full model, rig, and its trajectory move together in the shot.
  for (const stage of [rocket.booster, rocket.ship, rocket]) {
    stage.x = x + (stage.x - x) * scale;
    stage.y = y + (stage.y - y) * scale;
    stage.z = z + (stage.z - z) * scale;
  }
  return { rocket, controls };
}

function exhaust(site: StoryLaunch, fx: StoryEffect[]) {
  const { x, y, z, age, scale: k, mode } = site;
  if (mode === 'empty') return;
  if (mode === 'parked') {
    fx.push({
      kind: 'steam',
      x: x - 0.41 * k,
      y: y + 3.6 * k,
      z,
      size: 0.61 * k,
      strength: 0.45,
      dx: -0.8 * k,
      dy: 0.25 * k,
      dz: 0,
      seed: 8,
    });
    return;
  }
  // Native nozzle plumes and the pressure ring use the regular orbital FX
  // pass. Sample the lingering particle clouds separately for rewind.
  const power = clamp((5.2 - age) / 2.9, 0, 1);
  if (power <= 0) return;
  const spread = Math.min(1, age * 1.08);
  for (let i = 0; i < 7; i++) {
    const a = (i * 2 * Math.PI) / 7;
    const sx = Math.sin(a) * k,
      sz = Math.cos(a) * k;
    fx.push({
      kind: i % 2 ? 'steam' : 'smoke',
      x: x + sx * spread,
      y: y + 0.5 * k,
      z: z + sz * spread,
      size: (0.65 + 1.75 * spread) * k,
      strength: power * 0.94,
      dx: sx * (2 + spread * 2.5),
      dy: 0.44 * k,
      dz: sz * (2 + spread * 2.5),
      seed: i + 2,
    });
  }
  if (age < 1.7)
    fx.push({
      kind: 'sparks',
      x,
      y: y + 0.58 * k,
      z,
      size: k * 1.6,
      strength: power,
      dx: 0,
      dy: 0.28 * k,
      dz: 0,
      seed: 10,
    });
}

/** Project scenery into the exact launchpad and rocket draw paths used by
 * a match. Only Production's private, empty city ever receives these items. */
export function stageLaunches(
  city: RenderSimulationLike,
  sites: readonly StoryLaunch[],
  origin: readonly number[],
  effects: StoryEffect[],
  command: CampaignCommandId
) {
  if (city.tick !== undefined) return;
  const pads: RenderEntityData[] = [];
  const flights: OrbitalLaunchingRocketLike[] = [];
  sites.forEach((site, i) => {
    const flying = site.mode === 'flight';
    const empty = site.mode === 'empty';
    const pad: RenderEntityData = {
      id: i + 1,
      team: 0,
      faction: command,
      type: 'launchpad',
      hp: 1,
      maxHp: 1,
      buildProgress: 1,
      x: origin[0] + site.x,
      y: origin[1] + site.y,
      z: origin[2] + site.z,
      scale: site.scale,
      rocketStage: empty ? 'empty' : flying ? 'launching' : 'ready_to_launch',
      catchCarriageY: empty ? CARRIAGE.empty : CARRIAGE.parked,
      catchArmClose: empty ? 0 : 0.15,
    };
    if (flying) {
      const { rocket, controls } = launchPose(site, origin, i);
      pad.catchArmClose = controls.catchArmClose;
      pad.catchCarriageY = controls.catchCarriageY;
      flights.push({ ...rocket, storyScale: site.scale });
    }
    pads.push(pad);
    exhaust(site, effects);
  });
  city.buildings = pads;
  city.orbitalSats = sites.length ? [{ x: 0, z: 0, team: 0, active: false, launchingRockets: flights }] : [];
}
