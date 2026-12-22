/**
 * Repair Depot drone visuals (render only, never read by the sim).
 *
 * Each depot drone gets a quad-rotor silhouette (ink arms, spinning rotor discs, faction core,
 * blinking nav lights and a ground shadow), a smoothed flight path that weaves and banks while it
 * travels, a short light trail, and while repairing a multicolor "nanite weave" beam: a shimmering
 * cone, a white core filament, two twisting helix strands, nanite motes flowing down the beam, and a
 * weld spot with sparks, pulse rings and a ground halo. The weave offset is visual only; it eases to
 * zero while the drone hovers or repairs, so the beam always starts at the drawn drone.
 */

import { clamp, lerp } from '../math.js';
import { PALETTE } from '../../assets/palette.js';
import type { CameraLike, RendererContext, RgbTuple } from './programsAndBuffers.js';

/** Fixed multicolor repair palette: the strands blend cyan to emerald and magenta to gold. */
export const REPAIR_BEAM_COLORS = Object.freeze({
  core: [0.94, 1.0, 0.98] as RgbTuple,
  cone: [0.3, 1.0, 0.66] as RgbTuple,
  strandAStart: [0.28, 0.9, 1.0] as RgbTuple,
  strandAEnd: [0.36, 1.0, 0.56] as RgbTuple,
  strandBStart: [1.0, 0.36, 0.9] as RgbTuple,
  strandBEnd: [1.0, 0.8, 0.28] as RgbTuple,
  sparkHot: [1.0, 0.95, 0.78] as RgbTuple,
  spark: [1.0, 0.66, 0.24] as RgbTuple,
  navPort: [1.0, 0.22, 0.26] as RgbTuple,
  navStarboard: [0.3, 1.0, 0.5] as RgbTuple,
  strobe: [0.95, 0.98, 1.0] as RgbTuple,
  rotor: [0.78, 0.9, 0.96] as RgbTuple,
});

/** Transit speed (u/s) where the weave reaches full width; depot drones fly at 18 u/s. */
const WEAVE_FULL_SPEED = 14;
/** Below this speed (hover, repair orbit) the weave fades out. */
const WEAVE_MIN_SPEED = 5;
/** Peak sideways swing of the weave in world units. */
export const WEAVE_MAX_AMPLITUDE = 0.75;
/** World distance travelled per full S-curve. */
const WEAVE_WAVELENGTH = 9.0;
const TRAIL_POINTS = 12;
const TRAIL_SAMPLE_SEC = 0.03;
/** Trail points older than this many render seconds drop off. */
const TRAIL_MAX_AGE = 0.3;
export const SPARK_PERIOD = 0.55;
export const SPARK_GRAVITY = 9.0;

/** Per-drone visual flight state kept between frames (render memory only). */
export interface RepairDroneFlightState {
  /** Sim time of the last update; the weave only advances while sim time does. */
  simTime: number;
  /** Render time the drone was last drawn, used to prune states of drones that are gone. */
  seenAt: number;
  amp: number;
  travel: number;
  headX: number;
  headZ: number;
  bank: number;
  lateral: number;
  lift: number;
  /** Trail points as x, y, z, render time. */
  trail: number[];
  trailAt: number;
}

export interface RepairDroneFlightInput {
  x: number;
  z: number;
  prevX: number;
  prevZ: number;
  /** Sim tick length, for speed from the last tick's displacement. */
  simDt: number;
  simTime: number;
  seed: number;
}

export function createRepairDroneFlightState(simTime: number, headX = 0, headZ = 1): RepairDroneFlightState {
  return {
    simTime,
    seenAt: 0,
    amp: 0,
    travel: 0,
    headX,
    headZ,
    bank: 0,
    lateral: 0,
    lift: 0,
    trail: [],
    trailAt: -1,
  };
}

/**
 * Advance one drone's visual weave. Speed comes from the last sim tick, so a paused or seeking sim
 * (no sim time passing) freezes the weave instead of letting it wiggle in place. Returns the state.
 */
export function stepRepairDroneFlight(
  state: RepairDroneFlightState,
  input: RepairDroneFlightInput
): RepairDroneFlightState {
  const dSim = clamp(input.simTime - state.simTime, 0, 0.25);
  state.simTime = input.simTime;
  const vx = (input.x - input.prevX) / Math.max(1e-4, input.simDt);
  const vz = (input.z - input.prevZ) / Math.max(1e-4, input.simDt);
  const speed = Math.hypot(vx, vz);
  if (dSim <= 0) return state;

  if (speed > 0.5) {
    const k = clamp(1 - Math.exp(-dSim * 7.0), 0, 1);
    const nx = lerp(state.headX, vx / speed, k);
    const nz = lerp(state.headZ, vz / speed, k);
    const nl = Math.hypot(nx, nz) || 1;
    // Yaw rate (signed cross of old and new heading) feeds the bank on top of the weave.
    const turn = state.headX * (nz / nl) - state.headZ * (nx / nl);
    state.headX = nx / nl;
    state.headZ = nz / nl;
    state.bank = lerp(state.bank, clamp(turn * 9.0, -0.6, 0.6), clamp(dSim * 6.0, 0, 1));
  } else {
    state.bank = lerp(state.bank, 0, clamp(dSim * 4.0, 0, 1));
  }

  const ampGoal = WEAVE_MAX_AMPLITUDE * clamp((speed - WEAVE_MIN_SPEED) / (WEAVE_FULL_SPEED - WEAVE_MIN_SPEED), 0, 1);
  state.amp = lerp(state.amp, ampGoal, clamp(1 - Math.exp(-dSim * 3.2), 0, 1));
  state.travel += speed * dSim;

  const phase = (state.travel / WEAVE_WAVELENGTH) * Math.PI * 2 + input.seed * 6.283;
  state.lateral = state.amp * Math.sin(phase);
  state.lift = state.amp * 0.32 * Math.sin(phase * 2.0 + 1.1);
  // The swing's own sideways velocity leans the drone into each curve.
  const swing = state.amp * Math.cos(phase) * clamp(speed / WEAVE_FULL_SPEED, 0, 1);
  state.bank = clamp(state.bank + swing * 0.45 * clamp(dSim * 20, 0, 1), -0.75, 0.75);
  return state;
}

/** Render hash in [0, 1). */
function hash01(n: number): number {
  const s = Math.sin(n * 12.9898 + 78.233) * 43758.5453;
  return s - Math.floor(s);
}

export interface RepairSpark {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** 0 at the weld spot, 1 when the spark dies. */
  age: number;
}

/**
 * Spark `i` of a weld spot at render time `time`: each spark loops every SPARK_PERIOD seconds with its
 * own offset, leaves the weld spot with a hashed velocity and falls under gravity.
 */
export function repairWeldSpark(i: number, time: number, seed: number, out: RepairSpark): RepairSpark {
  const offset = hash01(seed * 7.1 + i * 3.7);
  const cyc = time / SPARK_PERIOD + offset;
  const cycle = Math.floor(cyc);
  const age = cyc - cycle;
  const h1 = hash01(seed * 13.3 + i * 5.1 + cycle * 1.37);
  const h2 = hash01(seed * 3.9 + i * 9.7 + cycle * 2.11);
  const ang = h1 * Math.PI * 2;
  const horiz = 1.1 + h2 * 1.5;
  out.vx = Math.cos(ang) * horiz;
  out.vz = Math.sin(ang) * horiz;
  out.vy = 1.6 + h1 * 1.4;
  const t = age * SPARK_PERIOD;
  out.x = out.vx * t;
  out.y = out.vy * t - 0.5 * SPARK_GRAVITY * t * t;
  out.z = out.vz * t;
  out.age = age;
  return out;
}

export interface RepairDroneFxOptions {
  /** 0.1..1 from perf relief; low values thin the helix and drop the trail. */
  particleScale: number;
  reducedMotion: boolean;
  /** Faction accent for the drone core. */
  coreColor: RgbTuple;
}

export interface RepairDroneDrawInput {
  id: number;
  x: number;
  y: number;
  z: number;
  groundY: number;
  phase: string;
  hitFlash: number;
  beamActive: boolean;
  beamX: number;
  beamY: number;
  beamZ: number;
  weldGroundY: number;
  flight: RepairDroneFlightState;
}

const _spark: RepairSpark = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, age: 0 };
const _mixCol: [number, number, number] = [0, 0, 0];

function mixCol(a: RgbTuple, b: RgbTuple, t: number): RgbTuple {
  _mixCol[0] = a[0] + (b[0] - a[0]) * t;
  _mixCol[1] = a[1] + (b[1] - a[1]) * t;
  _mixCol[2] = a[2] + (b[2] - a[2]) * t;
  return _mixCol;
}

/** A square quad lying flat in the XZ plane (rotor discs, ground shadow, repair halo). */
function pushFlatQuad(
  ctx: RendererContext,
  cx: number,
  cy: number,
  cz: number,
  half: number,
  col: RgbTuple,
  emissive: number,
  alpha: number,
  mode: number
): void {
  ctx._pushFxQuadRaw(
    cx - half,
    cy,
    cz - half,
    cx + half,
    cy,
    cz - half,
    cx + half,
    cy,
    cz + half,
    cx - half,
    cy,
    cz + half,
    col[0],
    col[1],
    col[2],
    emissive,
    alpha,
    mode,
    0,
    1,
    0
  );
}

const _depotPosScratch = { x: 0, y: 0, z: 0 };

/** Visual drone position: the sim position plus the weave (sideways, along the smoothed heading). */
export function repairDroneVisualPos(
  simX: number,
  simY: number,
  simZ: number,
  flight: RepairDroneFlightState,
  bob: number,
  out: { x: number; y: number; z: number } = { x: 0, y: 0, z: 0 }
): { x: number; y: number; z: number } {
  const rightX = flight.headZ;
  const rightZ = -flight.headX;
  out.x = simX + rightX * flight.lateral;
  out.y = simY + flight.lift + bob;
  out.z = simZ + rightZ * flight.lateral;
  return out;
}

/** Draw one depot drone (body, trail and, while welding, the nanite weave beam). */
export function pushDepotRepairDroneFx(
  ctx: RendererContext,
  camera: CameraLike,
  time: number,
  d: RepairDroneDrawInput,
  opts: RepairDroneFxOptions
): void {
  const C = REPAIR_BEAM_COLORS;
  const seed = (d.id % 997) * 0.618;
  const pScale = clamp(opts.particleScale, 0.1, 1.0);
  const rm = opts.reducedMotion;
  const anim = rm ? 0 : time;
  const flight = d.flight;
  const bob = rm ? 0 : Math.sin(time * 3.1 + seed * 5.0) * 0.07;
  // Reduced motion flies the plain sim path: no weave, lift or bob
  let pos: { x: number; y: number; z: number };
  if (rm) {
    _depotPosScratch.x = d.x;
    _depotPosScratch.y = d.y;
    _depotPosScratch.z = d.z;
    pos = _depotPosScratch;
  } else {
    pos = repairDroneVisualPos(d.x, d.y, d.z, flight, bob, _depotPosScratch);
  }
  const dx = pos.x;
  const dy = pos.y;
  const dz = pos.z;
  const fwdX = flight.headX;
  const fwdZ = flight.headZ;
  const rightX = fwdZ;
  const rightZ = -fwdX;
  const bank = rm ? 0 : flight.bank;
  const flash = d.hitFlash > 0.1;

  // Ground shadow: shows height and the curve of the flight path from above
  pushFlatQuad(ctx, dx, d.groundY + 0.06, dz, 0.36, PALETTE.ink, 0.0, 0.32, 5.0);

  // Light trail while travelling: drawn positions from the last TRAIL_MAX_AGE seconds (so the trail
  // keeps the same length at any frame rate), magenta at the tail to cyan at the drone
  if (pScale >= 0.45 && !rm) {
    const trail = flight.trail;
    if (flight.trailAt < 0 || time - flight.trailAt >= TRAIL_SAMPLE_SEC || time < flight.trailAt) {
      flight.trailAt = time;
      trail.push(dx, dy, dz, time);
    }
    let drop = 0;
    while (drop < trail.length && (time - trail[drop + 3] > TRAIL_MAX_AGE || trail[drop + 3] > time)) drop += 4;
    if (drop > 0) trail.splice(0, drop);
    if (trail.length > TRAIL_POINTS * 4) trail.splice(0, trail.length - TRAIL_POINTS * 4);
    const trailFade = clamp(flight.amp / (WEAVE_MAX_AMPLITUDE * 0.6), 0, 1);
    if (trailFade > 0.05) {
      const n = trail.length / 4;
      for (let k = 0; k < n; k++) {
        const a0 = k * 4;
        const last = k === n - 1;
        const bx = last ? dx : trail[a0 + 4];
        const by = last ? dy : trail[a0 + 5];
        const bz = last ? dz : trail[a0 + 6];
        // 0 at the oldest end, 1 at the drone
        const t0 = clamp(1 - (time - trail[a0 + 3]) / TRAIL_MAX_AGE, 0, 1);
        const t1 = last ? 1 : clamp(1 - (time - trail[a0 + 7]) / TRAIL_MAX_AGE, 0, 1);
        const col = mixCol(C.strandBStart, C.strandAStart, t1);
        ctx._pushTaperedBeam(
          trail[a0],
          trail[a0 + 1],
          trail[a0 + 2],
          bx,
          by,
          bz,
          0.04 * t0,
          0.2 * t1,
          camera,
          col,
          1.0,
          0.8 * trailFade * t1 * t1,
          1.0
        );
        // Thin solid core joining the glow beads into one ribbon
        ctx._pushTaperedBeam(
          trail[a0],
          trail[a0 + 1],
          trail[a0 + 2],
          bx,
          by,
          bz,
          0.01 * t0,
          0.035 * t1,
          camera,
          col,
          0.8,
          0.5 * trailFade * t1 * t1,
          0.0
        );
      }
    }
  } else {
    flight.trail.length = 0;
    flight.trailAt = -1;
  }

  // Quad-rotor body: four ink arms to spinning rotor discs, banked into turns
  const armLen = 0.34;
  for (let k = 0; k < 4; k++) {
    const ang = Math.PI * 0.25 + k * Math.PI * 0.5;
    const ax = Math.cos(ang);
    const az = Math.sin(ang);
    // Arm direction in world space from the drone's local (right, forward) frame
    const wx = rightX * ax + fwdX * az;
    const wz = rightZ * ax + fwdZ * az;
    const tilt = ax * bank * 0.28;
    const rx = dx + wx * armLen;
    const rz = dz + wz * armLen;
    const ry = dy + 0.05 + tilt;
    ctx._pushTaperedBeam(dx, dy + 0.03, dz, rx, ry, rz, 0.045, 0.03, camera, PALETTE.ink, 0.0, 0.95, 0.0);
    const blur = rm ? 0.5 : 0.42 + 0.18 * Math.sin(time * 41.0 + k * 1.9 + seed);
    pushFlatQuad(ctx, rx, ry + 0.02, rz, 0.17, C.rotor, 1.2, blur, 3.0);
    pushFlatQuad(ctx, rx, ry + 0.03, rz, 0.05, PALETTE.ink, 0.0, 0.9, 5.0);
  }

  // Chassis, faction core and the repair emitter lens (hot while welding)
  ctx._pushBillboardQuad(dx, dy, dz, 0.21, 0.21, camera, PALETTE.ink, 0.0, 0.96, 5.0);
  const coreCol = flash ? C.sparkHot : opts.coreColor;
  const corePulse = 0.13 + (rm ? 0 : 0.025 * Math.sin(time * 9.0 + seed));
  ctx._pushBillboardQuad(dx, dy + 0.035, dz, corePulse, corePulse, camera, coreCol, 2.0, 0.95, 1.0);

  // Nav lights: red port, green starboard, white tail strobe double-blink
  const navY = dy + 0.06;
  const navOff = 0.24;
  const blink = rm ? 1 : 0.55 + 0.45 * Math.sin(time * 5.0 + seed * 3.0);
  ctx._pushBillboardQuad(
    dx - rightX * navOff,
    navY - bank * 0.07,
    dz - rightZ * navOff,
    0.055,
    0.055,
    camera,
    C.navPort,
    2.2,
    0.9 * blink,
    1.0
  );
  ctx._pushBillboardQuad(
    dx + rightX * navOff,
    navY + bank * 0.07,
    dz + rightZ * navOff,
    0.055,
    0.055,
    camera,
    C.navStarboard,
    2.2,
    0.9 * blink,
    1.0
  );
  if (!rm) {
    const sp = (time + seed) % 1.4;
    if (sp < 0.06 || (sp > 0.16 && sp < 0.22)) {
      ctx._pushBillboardQuad(dx - fwdX * 0.2, navY, dz - fwdZ * 0.2, 0.1, 0.1, camera, C.strobe, 2.8, 0.95, 1.0);
    }
  }

  if (!d.beamActive) return;

  // Weld spot sweeps slowly across the hull instead of sitting on one pixel
  const sweepR = 0.22;
  const sweepA = anim * 1.3 + seed * 4.0;
  const wx = d.beamX + Math.cos(sweepA) * sweepR;
  const wy = d.beamY + (rm ? 0 : Math.sin(anim * 2.1 + seed) * 0.08);
  const wz = d.beamZ + Math.sin(sweepA * 0.8) * sweepR;
  const ex = dx;
  const ey = dy - 0.09;
  const ez = dz;

  const bdx = wx - ex;
  const bdy = wy - ey;
  const bdz = wz - ez;
  const blen = Math.hypot(bdx, bdy, bdz);
  if (blen < 0.05) return;
  const dirX = bdx / blen;
  const dirY = bdy / blen;
  const dirZ = bdz / blen;
  // Basis perpendicular to the beam for the helix strands
  let ux = dirZ;
  let uy = 0;
  let uz = -dirX;
  let ul = Math.hypot(ux, uy, uz);
  if (ul < 1e-3) {
    ux = 1;
    uz = 0;
    ul = 1;
  }
  ux /= ul;
  uy /= ul;
  uz /= ul;
  const vx = dirY * uz - dirZ * uy;
  const vy = dirZ * ux - dirX * uz;
  const vz = dirX * uy - dirY * ux;

  // Emitter flare under the drone
  ctx._pushBillboardQuad(ex, ey, ez, 0.2, 0.2, camera, C.cone, 2.2, 0.75, 1.0);
  ctx._pushBillboardQuad(ex, ey, ez, 0.08, 0.08, camera, C.core, 3.0, 0.95, 1.0);

  // Shimmering nanite cone and a white-hot core filament (mode 17 scrolls nanite waves down the beam)
  ctx._pushTaperedBeam(ex, ey, ez, wx, wy, wz, 0.05, 0.24, camera, C.cone, 2.0, 0.62, 17.0, 0, seed % 1);
  ctx._pushTaperedBeam(ex, ey, ez, wx, wy, wz, 0.022, 0.03, camera, C.core, 2.7, 0.95, 17.0, 0, (seed * 1.7) % 1);

  // Twin helix strands twisting around the core: cyan->emerald and magenta->gold
  const segs = Math.max(5, Math.round(14 * pScale));
  const turns = clamp(blen * 0.55, 1.2, 4.0);
  const helixR = 0.17;
  const spin = anim * 7.5 + seed * 3.0;
  for (let s = 0; s < 2; s++) {
    const off = s * Math.PI;
    const cA = s === 0 ? C.strandAStart : C.strandBStart;
    const cB = s === 0 ? C.strandAEnd : C.strandBEnd;
    let px = ex;
    let py = ey;
    let pz = ez;
    for (let k = 1; k <= segs; k++) {
      const t = k / segs;
      const env = Math.sin(Math.PI * t) * helixR * (0.55 + 0.45 * t);
      const th = t * turns * Math.PI * 2 - spin + off;
      const c = Math.cos(th) * env;
      const sn = Math.sin(th) * env;
      const nx = ex + bdx * t + ux * c + vx * sn;
      const ny = ey + bdy * t + uy * c + vy * sn;
      const nz = ez + bdz * t + uz * c + vz * sn;
      ctx._pushTaperedBeam(px, py, pz, nx, ny, nz, 0.03, 0.03, camera, mixCol(cA, cB, t), 1.05, 0.95, 0.0);
      px = nx;
      py = ny;
      pz = nz;
    }
  }

  // Nanite motes riding the strands from the drone down to the hull
  const motes = Math.max(2, Math.round(6 * pScale));
  for (let m = 0; m < motes; m++) {
    const t = rm ? (m + 0.5) / motes : (time * 1.4 + m / motes + seed) % 1;
    const s = m % 2;
    const env = Math.sin(Math.PI * t) * helixR * (0.55 + 0.45 * t);
    const th = t * turns * Math.PI * 2 - spin + s * Math.PI;
    const c = Math.cos(th) * env;
    const sn = Math.sin(th) * env;
    const col = s === 0 ? mixCol(C.strandAStart, C.strandAEnd, t) : mixCol(C.strandBStart, C.strandBEnd, t);
    const size = 0.075 * (1.0 - 0.45 * t);
    ctx._pushBillboardQuad(
      ex + bdx * t + ux * c + vx * sn,
      ey + bdy * t + uy * c + vy * sn,
      ez + bdz * t + uz * c + vz * sn,
      size,
      size,
      camera,
      col,
      1.3,
      0.95,
      1.0
    );
  }

  // Weld spot: white-hot core, emerald halo, staggered cyan and magenta pulse rings
  const flicker = rm ? 1 : 0.85 + 0.15 * Math.sin(time * 31.0 + seed * 9.0);
  ctx._pushBillboardQuad(wx, wy, wz, 0.42 * flicker, 0.42 * flicker, camera, C.cone, 2.0, 0.55, 1.0);
  ctx._pushBillboardQuad(wx, wy, wz, 0.16 * flicker, 0.16 * flicker, camera, C.core, 3.2, 0.98, 1.0);
  if (!rm) {
    for (let r = 0; r < 2; r++) {
      const rt = (time * 1.6 + r * 0.5 + seed) % 1;
      const rs = 0.15 + rt * 0.6;
      const rc = r === 0 ? C.strandAStart : C.strandBStart;
      ctx._pushBillboardQuad(wx, wy, wz, rs, rs, camera, rc, 1.2, 0.85 * (1 - rt), 3.0);
    }
  }

  // Ground halo under the hull being mended
  const haloPulse = rm ? 1.0 : 0.92 + 0.08 * Math.sin(time * 4.0 + seed);
  pushFlatQuad(ctx, d.beamX, d.weldGroundY + 0.08, d.beamZ, 0.95 * haloPulse, C.cone, 1.0, 0.26, 3.0);

  // Weld sparks: short streaks thrown off the hull, falling under gravity
  if (!rm) {
    const sparks = Math.max(2, Math.round(8 * pScale));
    for (let i = 0; i < sparks; i++) {
      const sp = repairWeldSpark(i, time, seed + d.id * 0.13, _spark);
      const fade = 1.0 - sp.age;
      const sx = wx + sp.x;
      const sy = wy + sp.y;
      const sz = wz + sp.z;
      const t = sp.age * SPARK_PERIOD;
      const vyNow = sp.vy - SPARK_GRAVITY * t;
      const tail = 0.05;
      ctx._pushTaperedBeam(
        sx - sp.vx * tail,
        sy - vyNow * tail,
        sz - sp.vz * tail,
        sx,
        sy,
        sz,
        0.006,
        0.022,
        camera,
        mixCol(C.sparkHot, C.spark, sp.age),
        2.8,
        0.95 * fade,
        0.0
      );
    }
  }
}
