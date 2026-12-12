/** Render-only flywheel inertia. Never use the simulation clock multiplied by a changing
 * speed: switching a machine on late in a match would jump it to an unrelated angle. */
import { clamp } from '../math.js';
import type { BuildingPartTransform } from './buildingAnim.js';
import { assemblyGateOpen } from './buildingAssembly.js';

export interface DriveClock {
  time: number;
  phase: number;
  load: number;
  speed: number;
  progress: number;
  gate: number;
}

const clocks = new WeakMap<object, WeakMap<object, DriveClock>>();

export function advanceDrive(
  renderer: object,
  building: object,
  time: number,
  target: number,
  power: number,
  reduced: boolean,
  progress = 0
): DriveClock {
  let machines = clocks.get(renderer);
  if (!machines) {
    machines = new WeakMap();
    clocks.set(renderer, machines);
  }
  let clock = machines.get(building);
  if (!clock) {
    clock = { time, phase: 0, load: target, speed: power, progress, gate: assemblyGateOpen(progress) };
    machines.set(building, clock);
  }
  const dt = time - clock.time;
  clock.time = time;
  clock.progress = progress;
  const opening = assemblyGateOpen(progress);
  if (dt < 0 || dt > 0.5) {
    // A replay seek, or the building returned to view. Don't play back invisible work.
    clock.load = target;
    clock.speed = power;
    clock.gate = opening;
  } else if (dt > 0) {
    const blend = 1 - Math.exp(-dt * 8);
    clock.load += (target - clock.load) * blend;
    clock.speed += (power - clock.speed) * blend;
    // The production queue rolls straight from completed to zero. Let the doors
    // finish their return stroke after the unit has left, including on repeat orders.
    clock.gate = reduced ? opening : Math.max(opening, clock.gate - dt * 4.5);
    if (!reduced) clock.phase += dt * clock.speed * (0.8 + 4.4 * clock.load);
  }
  return clock;
}

/** Local axes and clearances are shared by the five sets of authored mechanisms. */
export function animateDrive(
  role: string,
  phase: number,
  load: number,
  seed: number,
  out: BuildingPartTransform
): void {
  const angle = seed + phase;
  if (role.startsWith('driveRotor')) {
    out.ry = angle;
  } else if (role.startsWith('driveWheel')) {
    out.rx = role.startsWith('driveWheelReverse') ? -angle : angle;
  } else if (role.startsWith('driveDrum')) {
    out.rz = angle;
  } else if (role.startsWith('drivePiston')) {
    // Slight dwell at the end of a stroke.
    const stroke = Math.sin(angle);
    out.ty = (0.026 + 0.104 * load) * stroke * (1.35 - 0.35 * stroke * stroke);
  } else if (role.startsWith('driveRoof')) {
    // Peel the two shells apart before lowering the shoulders beside the gantry.
    const open = load * load * (3 - 2 * load);
    out.tx = (role.startsWith('driveRoofL') ? -1.25 : 1.25) * open;
    out.ty = -0.12 * open * open;
  } else if (role.startsWith('driveShutter')) {
    const x = clamp(load * 1.25, 0, 1);
    out.tx = (role.startsWith('driveShutterL') ? -0.24 : 0.24) * x * x * (3 - 2 * x);
  } else if (role.startsWith('driveFloat')) {
    out.ty = Math.sin(angle) * (0.07 + 0.05 * load);
    out.ry = angle * 0.34;
  } else if (role.startsWith('drivePulse')) {
    const beat = 0.76 * Math.sin(angle) + 0.24 * Math.sin(angle * 2 - 0.7);
    out.sx = out.sy = out.sz = 1 + (0.038 + 0.062 * load) * beat;
  }
}
