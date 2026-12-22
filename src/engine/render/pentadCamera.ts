import { CAMERA_DEFAULTS, type Camera } from '../camera.js';
import { clamp, lerp, MAP_SIZE, WORLD_SIZE } from '../math.js';
import type { RenderMapLike, RenderSimulationLike } from './programsAndBuffers.js';

const rad = Math.PI / 180;
const mid = WORLD_SIZE / 2;
const ease = (t: number, start: number, end: number) => {
  const u = clamp((t - start) / (end - start), 0, 1);
  return u * u * (3 - 2 * u);
};

export interface LandingPose {
  x: number;
  z: number;
  height: number;
  yaw: number;
}

// Times are relative to the Core seating in the socket. The camera rides the
// city, keeping every building in its gameplay coordinate system. The planet
// and fault ejecta move below this frame of reference in the terrain pass.
export function pentadShot(seconds: number, aspect: number, base: LandingPose, reducedMotion: boolean) {
  const t = reducedMotion ? (seconds < 3 ? 0 : seconds < 17 ? 14 : 20) : seconds;
  const approach = clamp((t + 48) / 48, 0, 1);
  const retreat = ease(t, -2.5, 10.7);
  const lift = ease(t, 3, 12);
  const settle = ease(t, 14.5, 20);
  const orbit = ease(t, 2.5, 12);
  const framing = Math.max(1, 16 / 9 / Math.max(0.6, aspect));
  // A short impulse at each impact, then dead calm above the atmosphere.
  let heave = 0;
  for (const impact of [3, 5.2, 8.3]) {
    const age = t - impact;
    if (age > 0 && age < 1.5) heave += Math.sin(age * 18) * Math.exp(-age * 3.8) * (impact === 3 ? 1.7 : 0.92);
  }
  const travel = approach * Math.PI * 1.3;
  const street = 1 - ease(t, -8, 1.5);
  const x = mid + Math.sin(travel) * 40 * street;
  const z = mid + Math.cos(travel) * 38 * street;
  const groundPitch = 36 + 6 * Math.cos(travel);
  const zoom = 42 + 16 * Math.sin(approach * Math.PI);
  const bank = (30 + approach * 42) * rad;
  const fov = 2 * Math.atan(Math.tan((47 * rad) / 2) * framing);
  return {
    x: lerp(lerp(x, 382, orbit), base.x, settle),
    z: lerp(lerp(z, 287, orbit), base.z, settle),
    height: lerp(lerp(zoom, 577, retreat) + heave, base.height, settle),
    pitch: lerp(lerp(groundPitch, 53.5, retreat), CAMERA_DEFAULTS.pitchDeg, settle) * rad,
    yaw: lerp(lerp(bank, 12 * rad, ease(t, -4, 11.8)), base.yaw, settle),
    fov: lerp(CAMERA_DEFAULTS.fovDeg * rad, fov, retreat * (1 - settle)),
    elevation: lerp(lerp(1.5, -45, orbit), 0, settle),
    lift,
  };
}

export function framePentad(camera: Camera, shot: ReturnType<typeof pentadShot>) {
  camera.minHeight = 4;
  camera.maxHeight = 640;
  camera.far = 2500;
  camera.fovRad = shot.fov;
  camera.pitch = shot.pitch;
  camera.targetX = camera.goalTargetX = shot.x;
  camera.targetZ = camera.goalTargetZ = shot.z;
  camera.height = camera.goalHeight = shot.height;
  camera.yaw = camera.goalYaw = shot.yaw;
  camera.focusElevation = shot.elevation;
  camera.updateMatrices();
}

// A public scenery view of the generated city, like the lobby terrain
// preview. Never expose live rival units, structures, resources or team fog.
export function pentadCity(map: RenderMapLike): RenderSimulationLike {
  const grid = new Uint8Array((map.size ?? MAP_SIZE) ** 2).fill(2);
  return {
    map,
    units: [],
    buildings: [],
    teams: [],
    time: 0,
    fog: { grid, version: 0, isWorldVisible: () => true, isWorldExplored: () => true },
  };
}

// Follow the actual rail spline up to the platform and then pull out over
// the ring road. The speaker marks stay fixed, including on manual replay.
export function platformShot(
  shot: ReturnType<typeof pentadShot>,
  train: { x: number; z: number },
  seconds: number,
  reduced: boolean,
  aspect: number
) {
  const t = reduced ? (seconds < 36.46 ? 14 : 47.26) : seconds;
  const atStation = ease(t, 5.7, 9.4);
  const pan = ease(t, 9, 35);
  const climb = ease(t, 35.8, 45.8);
  const look = ease(t, 37.5, 46.2);
  const room = Math.min(1.4, Math.max(1, 1.78 / aspect));
  return {
    ...shot,
    x: lerp(lerp(train.x, 93.9 - 1.48 * pan, atStation), shot.x, look),
    z: lerp(lerp(train.z, 125.45 + 1.95 * pan, atStation), shot.z, look),
    height: lerp(lerp(12, 6.1, atStation), shot.height, climb),
    pitch: lerp(lerp(30, 28, atStation) * rad, shot.pitch, climb),
    yaw: lerp((78 + 43 * ease(t, 0, 9.4) + 12 * pan) * rad, shot.yaw, climb),
    fov: lerp(2 * Math.atan(Math.tan(19 * rad) * room), shot.fov, climb),
    elevation: lerp(lerp(1.45, 1.05, atStation), shot.elevation, climb),
  };
}
