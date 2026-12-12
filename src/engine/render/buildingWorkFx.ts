/** Depth-tested work effects, anchored to the same articulated matrices as the cel pass.
 * All geometry goes into the existing FX batch. No persistent particles or simulation events. */
import { clamp } from '../math.js';
import { getBuildingTrainProgress, getEffectiveBuildingTier } from './buildingAnim.js';
import { cargoTint, isCollecting } from './unitAnim.js';
import { COMBAT_FX } from './combatFx.js';
import type {
  CameraLike,
  RenderableItem,
  RendererContext,
  RenderSimulationLike,
  RgbTuple,
} from './programsAndBuffers.js';

const STEEL: RgbTuple = [1, 0.45, 0.07];
const COPPER: RgbTuple = [1, 0.28, 0.035];
const PLASMA: RgbTuple = [0.12, 0.86, 1];
const ICE: RgbTuple = [0.35, 0.97, 1];
const LIME: RgbTuple = [0.62, 1, 0.12];
const ORCHID: RgbTuple = [0.88, 0.23, 1];

export function buildingLightColor(faction: string): RgbTuple {
  switch (faction) {
    case 'glassbone':
      return PLASMA;
    case 'aurelia':
      return ICE;
    case 'chitin':
      return ORCHID;
    case 'rustborn':
      return COPPER;
    default:
      return STEEL;
  }
}

function indexOfPart(item: RenderableItem, role: string): number {
  const parts = item.model.parts;
  for (let p = 0; p < parts.length; p++) {
    if (parts[p].role === role && item._partMats?.[p]) return p;
  }
  return -1;
}

// A short arc of tapered incandescent swarf, or floating spores for a living forge.
// Evaluate both endpoints on the same trajectory so the flecks turn as they fall.
function shower(
  ctx: RendererContext,
  camera: CameraLike,
  color: RgbTuple,
  x: number,
  y: number,
  z: number,
  time: number,
  strength: number,
  count: number
): void {
  const living = color === ORCHID || color === LIME;
  const crystal = color === PLASMA || color === ICE;
  const cycle = time * (living ? 1.18 : crystal ? 1.9 : 2.95);
  for (let i = 0; i < count; i++) {
    const t = cycle + i * 0.618;
    const wave = Math.floor(t);
    const age = t - wave;
    const a = 2.4 * i + wave * 1.62;
    const horizontal = (crystal ? 0.18 : living ? 0.32 : 0.64) * (0.84 + 0.27 * Math.cos(a * 3.2));
    const vx = Math.cos(a) * horizontal;
    const vz = Math.sin(a) * horizontal;
    const vy = (living ? 0.83 : crystal ? 1.19 : 1.62) + 0.31 * Math.sin(a * 2.1);
    const fall = living ? 0 : crystal ? 0.3 : 2.1;
    const px = x + age * vx;
    const py = y + age * (vy - fall * age);
    const pz = z + age * vz;
    const alpha = strength * (1 - age * age);
    if (living || crystal) {
      const r = (living ? 0.11 : 0.092) * (1 - 0.54 * age);
      ctx._pushBillboardQuad(
        px,
        py,
        pz,
        r,
        r * (living ? 1.12 : 1.92),
        camera,
        color,
        1.2,
        alpha,
        living ? 1 : COMBAT_FX.flash,
        0
      );
    } else {
      const prev = Math.max(0, age - 0.17);
      ctx._pushTaperedBeam(
        x + prev * vx,
        y + prev * (vy - fall * prev),
        z + prev * vz,
        px,
        py,
        pz,
        0.018,
        0.047,
        camera,
        color,
        1.4,
        alpha,
        COMBAT_FX.tracer,
        0
      );
    }
  }
}

function fabrication(
  ctx: RendererContext,
  camera: CameraLike,
  item: RenderableItem,
  color: RgbTuple,
  progress: number,
  time: number
): void {
  const type = item.entity.type;
  const aircraft = type === 'helipad';
  const droid = type === 'droidbay';
  const start = aircraft ? 0.12 : 0.21;
  const end = aircraft ? 0.81 : droid ? 0.71 : 0.73;
  if (progress <= start || progress >= end) return;
  const work = indexOfPart(item, aircraft ? 'workAir' : droid ? 'workDroid' : 'workUnit');
  const base = item._partMats?.[work];
  if (!base) return;
  const fade = clamp(Math.min(progress - start, end - progress) * 18, 0, 1);
  const living = color === ORCHID;
  const photonic = color === PLASMA || color === ICE;
  const arc = living ? LIME : photonic ? color : ICE;
  const sweep = Math.sin(((progress - start) / (end - start)) * Math.PI);
  const depth = droid ? 0 : aircraft ? 0.43 * sweep - 0.3 : 1.25 * sweep - 0.62;
  for (let side = -1; side <= 1; side += 2) {
    const left = side < 0;
    const idx = indexOfPart(
      item,
      aircraft
        ? left
          ? 'umbilicalL'
          : 'umbilicalR'
        : droid
          ? left
            ? 'fabArmL'
            : 'fabArmR'
          : left
            ? 'weldArmL'
            : 'weldArmR'
    );
    const arm = item._partMats?.[idx];
    if (!arm) continue;
    const length = item.model.parts[idx].bounds?.maxZ ?? (droid ? 1.2 : 1.6);
    const ax = arm[12] + arm[8] * length + arm[4] * 0.06;
    const ay = arm[13] + arm[9] * length + arm[5] * 0.06;
    const az = arm[14] + arm[10] * length + arm[6] * 0.06;
    const phase = time + side * 0.38;
    const dx = side * (aircraft ? 0.82 : droid ? 0.23 : 0.54);
    const dy = droid ? 0.68 + 0.26 * Math.sin(phase * 5) : aircraft ? 0.46 : 0.75;
    const x = base[12] + dx * base[0] + dy * base[4] + depth * base[8];
    const y = base[13] + dx * base[1] + dy * base[5] + depth * base[9];
    const z = base[14] + dx * base[2] + dy * base[6] + depth * base[10];
    const spark = fade * (0.58 + 0.42 * Math.sin(phase * 16.8 + Math.sin(phase * 23)));
    const beam = living ? COMBAT_FX.acid : photonic ? COMBAT_FX.prism : COMBAT_FX.current;
    ctx._pushTaperedBeam(
      ax,
      ay,
      az,
      x,
      y,
      z,
      0.076,
      photonic ? 0.22 : 0.13,
      camera,
      arc,
      1.35,
      fade * 0.45 + spark * 0.55,
      beam,
      0,
      phase,
      0.38
    );
    const r = (0.126 + 0.31 * spark) * (droid ? 0.75 : 1);
    ctx._pushBillboardQuad(x, y, z, r, r * 0.78, camera, arc, 1.52, fade, COMBAT_FX.flash, 0);
    shower(ctx, camera, color, x, y, z, phase, fade * 0.58 + spark * 0.42, 6);
  }
}

// The unbroken rock and first chips overlap only at the actual crusher throat.
// Derive the fracture glint from their rendered transforms, so it follows tilt and yaw.
function crushing(ctx: RendererContext, camera: CameraLike, item: RenderableItem, time: number): void {
  if (!isCollecting(item.entity)) return;
  const mats = item._partMats;
  const raw = mats?.[indexOfPart(item, 'feedStone')];
  if (!raw || !mats?.[indexOfPart(item, 'feedChipL')]) return;
  const load = clamp(Math.hypot(raw[0], raw[1], raw[2]) / item.sx, 0, 1);
  const strength = 4 * load * (1 - load);
  const size = item.sx * (0.17 + strength * 0.26);
  const scrap = item.entity.type === 'salvager';
  const color = scrap ? STEEL : cargoTint(item.entity);
  const x = raw[12],
    y = raw[13] + 0.085 * item.sy,
    z = raw[14];
  ctx._pushBillboardQuad(x, y, z, size, size * 0.84, camera, color, 1.3, strength, COMBAT_FX.flash, 0);
  if (scrap) shower(ctx, camera, STEEL, x, y, z, time, strength * 0.66, 3);
}

/** Only examine matrices actually drawn this frame. Exclude shadows, rubble and remembered foes. */
export function drawBuildingWork(
  ctx: RendererContext,
  camera: CameraLike,
  sim: RenderSimulationLike | null | undefined,
  time: number
): void {
  const list = ctx._drawListBuf;
  if (!list) return;
  for (let i = 0; i < list.length; i++) {
    const item = list[i];
    if (
      !item.inCamera ||
      !item.liveTelemetryAllowed ||
      !item._matsReady ||
      item.finish ||
      item.fractureAge ||
      item.buildProgress < 1
    )
      continue;
    const b = item.entity;
    if (!item.isBuilding) {
      if (b.type === 'harvester' || b.type === 'salvager') crushing(ctx, camera, item, time);
      continue;
    }
    if (b.poweredOff || (b.empTimer ?? 0) > 0 || (b.hp ?? 1) <= 0 || b.packing) continue;
    const type = b.type;
    const team = sim?.teams?.[b.team ?? 0];
    const color = buildingLightColor(b.faction || team?.faction || 'ironbloom');
    const t = time + Number(b.id ?? 0) * 0.37;
    if (type === 'factory' || type === 'droidbay' || type === 'helipad') {
      fabrication(ctx, camera, item, color, getBuildingTrainProgress(b, sim), t);
      continue;
    }

    // Anchor work at the part pivot rather than at a generic height above the plot.
    let role: string;
    if (type === 'repairbay') {
      if ((b.droneReserve ?? 0) + (b.droneDeployed ?? 0) >= (b.droneMax ?? 6)) continue;
      role = 'fabPrinter';
    } else if (type === 'launchpad' && b.rocketStage === 'building_rocket') {
      role = 'weldRing';
    } else if ((type === 'extractor' || type === 'refinery') && (b.processingActive || b.unloading)) {
      role = type === 'extractor' ? 'kilnDrum' : 'crusher';
    } else if (type === 'tech') {
      role = 'researchCore';
    } else if (type === 'wonder' && getEffectiveBuildingTier(b) === 3) {
      role = 'apexCore';
    } else if (type === 'power') {
      role = color === ORCHID ? 'drivePulse' : color === PLASMA || color === ICE ? 'turbine2' : 'heatVent';
    } else continue;

    const idx = indexOfPart(item, role);
    const m = item._partMats?.[idx];
    if (!m) continue;
    const h = item.model.parts[idx].bounds?.maxY ?? 0.25;
    let x = m[12],
      y = m[13] + h,
      z = m[14];
    if (role === 'weldRing') {
      x += m[0] * 0.78;
      z += m[2] * 0.78;
      y = m[13];
    } else if (role === 'fabPrinter') {
      y = m[13] + (item.model.parts[idx].bounds?.minY ?? -0.18);
    } else if (type === 'power') {
      // One brief, offset release per revolution. Avoid a field of pulsing badges.
      const beat = Math.sin(t * 2.1);
      if (beat < 0.5) continue;
      shower(ctx, camera, color, x, y, z, t, (beat - 0.5) * 1.42, 4);
      continue;
    } else if (type === 'tech' || type === 'wonder') {
      const studying = type === 'tech' && Boolean(team?.queues?.research?.length);
      const phase = 0.5 + 0.5 * Math.sin(t * (studying ? 4.5 : 1.8));
      const width = type === 'wonder' ? 0.88 : 0.4;
      if (type === 'wonder' && (color === STEEL || color === COPPER)) {
        ctx._pushTaperedBeam(
          x,
          y - 0.44,
          z,
          x + 0.18,
          y + 1.12 + phase * 0.35,
          z,
          width,
          width * 0.4,
          camera,
          color,
          1.1,
          0.76,
          COMBAT_FX.fire,
          0,
          t,
          0
        );
      } else {
        const r = width * (0.25 + 0.69 * phase);
        ctx._pushBillboardQuad(x, y, z, r, r * 1.35, camera, color, 1.3, 0.73 * phase, COMBAT_FX.flash, 0);
      }
      if (type === 'tech' && !studying) continue;
    }
    shower(ctx, camera, type === 'refinery' ? LIME : color, x, y, z, t, 0.83, 7);
  }
}
