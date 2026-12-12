import { smoothstep } from '../math.js';
import type { BuildingPartTransform } from './buildingAnim.js';

// Ease onto the stop, hold, then ease home. Only tool vibration and lamps
// use elapsed time while the order is in progress.
function stroke(tp: number, start: number, seat: number, release: number, home: number): number {
  return smoothstep(start, seat, tp) - smoothstep(release, home, tp);
}

// The jig fills lengthwise first. Leave a small positive scale as the part
// becomes visible at 1% so its normal matrix stays invertible.
function formChassis(tp: number, out: BuildingPartTransform): void {
  const base = smoothstep(0.01, 0.27, tp);
  const finish = smoothstep(0.28, 0.71, tp);
  out.sz = 0.02 + 0.82 * base + 0.16 * finish;
  out.sx = 0.02 + 0.68 * base + 0.3 * finish;
  out.sy = 0.02 + 0.45 * base + 0.53 * finish;
}

export function assemblyGateOpen(tp: number): number {
  return smoothstep(0.72, 0.835, tp);
}

/** The renderer continues the return stroke after the unit has left the queue. */
export function setAssemblyGate(role: string, open: number, out: BuildingPartTransform): void {
  if (role === 'musterGate') {
    out.sy = 1 - 0.92 * open;
    out.ty = 0.77 * open;
  } else if (role === 'bayDoorL' || role === 'bayDoorR') {
    out.tx = open === 0 ? 0 : (role === 'bayDoorL' ? -1.15 : 1.15) * open;
  }
}

function factory(role: string, tp: number, time: number, seed: number, out: BuildingPartTransform): boolean {
  switch (role) {
    case 'gantryBridge':
      // Index to the rear seam, traverse twice, then center the empty bridge.
      out.tz = 1.62 * stroke(tp, 0.2, 0.46, 0.48, 0.71) - 0.86 * stroke(tp, 0, 0.19, 0.72, 0.85);
      return true;
    case 'weldArmL':
    case 'weldArmR': {
      // The torches weave in opposition as the bridge carries them along +Z.
      const side = role === 'weldArmL' ? 1 : -1;
      const reach = stroke(tp, 0.07, 0.23, 0.68, 0.8);
      if (reach === 0) return true;
      const seam = stroke(tp, 0.21, 0.29, 0.65, 0.73);
      const weave = side * Math.sin(time * 7 + seed) * seam;
      const shoulder = stroke(tp, 0.26, 0.44, 0.51, 0.69);
      out.rx = 1.13 * reach - 0.15 * shoulder + 0.055 * weave;
      out.ry = side * (1.32 * reach + 0.14 * weave);
      out.rz = -side * (0.2 * reach + 0.12 * shoulder);
      return true;
    }
    case 'workUnit':
      formChassis(tp, out);
      out.ty = 0.56 * (1 - smoothstep(0.04, 0.29, tp));
      // Settle onto the rollers and unload the front suspension on departure.
      out.rx = 0.045 * stroke(tp, 0.19, 0.26, 0.27, 0.34) - 0.054 * stroke(tp, 0.8, 0.85, 0.86, 0.93);
      // Hand off at the lip of the apron. An adjacent tile may be occupied.
      out.tz = 1.22 * smoothstep(0.8, 1, tp);
      return true;
    case 'bayDoorL':
    case 'bayDoorR':
      setAssemblyGate(role, assemblyGateOpen(tp), out);
      return true;
    case 'rolloutStrobe': {
      const warning = stroke(tp, 0.66, 0.72, 0.95, 1);
      if (warning === 0) return true;
      const lamp = warning * (0.6 + 0.4 * Math.sin(time * 15 + seed));
      // Paired lamps share a mesh, so keep their horizontal spacing stable.
      out.sx = 1 + 0.04 * lamp;
      out.sy = 1 + 0.55 * lamp;
      out.sz = 1 + 0.32 * lamp;
      return true;
    }
    default:
      return false;
  }
}

function droidBay(role: string, tp: number, time: number, seed: number, out: BuildingPartTransform): boolean {
  switch (role) {
    case 'podLift':
      out.ty = 0.16 * stroke(tp, 0.17, 0.33, 0.63, 0.78) - 0.32 * stroke(tp, 0, 0.1, 0.12, 0.32);
      return true;
    case 'fabArmL':
    case 'fabArmR': {
      const side = role === 'fabArmL' ? 1 : -1;
      const reach = stroke(tp, 0.12, 0.28, 0.66, 0.78);
      if (reach === 0) return true;
      const contact = toolContact(tp, side);
      const press = contact * (0.84 + 0.16 * Math.cos(time * 13 + seed));
      out.rx = 0.38 * reach + 0.25 * press;
      out.ry = side * (0.65 * reach + 0.56 * press);
      out.rz = -side * (0.27 * reach - 0.36 * press);
      return true;
    }
    case 'workDroid':
      formChassis(tp, out);
      // Index each shoulder toward its tool. Face forward before the lift seats.
      out.ry = 0.48 * (toolContact(tp, -1) - toolContact(tp, 1));
      out.tz = 2.08 * smoothstep(0.8, 1, tp);
      out.ty = -0.12 * smoothstep(0.9, 1, tp);
      out.rx = -0.065 * stroke(tp, 0.8, 0.85, 0.86, 0.93);
      return true;
    case 'musterGate':
      setAssemblyGate(role, assemblyGateOpen(tp), out);
      return true;
    default:
      return false;
  }
}

function toolContact(tp: number, side: number): number {
  return side > 0 ? stroke(tp, 0.22, 0.31, 0.4, 0.49) : stroke(tp, 0.44, 0.53, 0.62, 0.71);
}

function deckHeight(tp: number): number {
  return 0.4 * stroke(tp, 0.36, 0.74, 0.91, 1) - 0.29 * stroke(tp, 0, 0.12, 0.15, 0.42);
}

function helipad(role: string, tp: number, out: BuildingPartTransform): boolean {
  switch (role) {
    case 'liftDeck':
      out.ty = deckHeight(tp);
      return true;
    case 'umbilicalL':
    case 'umbilicalR': {
      const side = role === 'umbilicalL' ? 1 : -1;
      // Fixed shoulder mounts track the moving deck until the lines disconnect.
      const dock = stroke(tp, 0.12, 0.31, 0.7, 0.81);
      const clear = stroke(tp, 0.72, 0.84, 0.91, 1);
      if (dock === 0 && clear === 0) return true;
      out.rx = -(0.16 + 0.54 * deckHeight(tp)) * dock + 0.18 * clear;
      out.ry = side * (0.69 * dock - 0.56 * clear);
      out.rz = side * (0.25 * clear - 0.13 * dock);
      return true;
    }
    case 'workAir': {
      formChassis(tp, out);
      // Extend the wings after the fuselage has risen through the deck.
      out.sx = 0.02 + 0.42 * smoothstep(0.01, 0.28, tp) + 0.56 * smoothstep(0.35, 0.7, tp);
      const hover = smoothstep(0.81, 0.91, tp);
      const climb = smoothstep(0.9, 1, tp);
      // This part inherits the platform transform. Compensate as it drops away.
      out.ty = 0.56 * hover + 1.48 * climb + 0.4 * smoothstep(0.91, 1, tp);
      out.rx = -0.115 * stroke(tp, 0.82, 0.89, 0.9, 0.98);
      out.rz = 0.065 * stroke(tp, 0.86, 0.93, 0.94, 1);
      return true;
    }
    default:
      return false;
  }
}

/** The caller gates live telemetry and resets the local transform before dispatch. */
export function animateAssembly(
  role: string,
  bType: string,
  tp: number,
  time: number,
  seed: number,
  out: BuildingPartTransform
): boolean {
  if (bType === 'factory') return factory(role, tp, time, seed, out);
  if (bType === 'droidbay') return droidBay(role, tp, time, seed, out);
  if (bType === 'helipad') return helipad(role, tp, out);
  return false;
}
