import { clamp } from '../math.js';
import type { FactionFxRendererLike, FactionFxUnitLike } from './factionFxPass.js';
import type { CameraLike, RgbTuple } from './programsAndBuffers.js';

// Modes in unitStatus.glsl. Buffs sit low along the flanks, heat rises above
// the chassis and tracking glints orbit outside it. Share opacity when stacked.
export const STATUS = {
  scrap: 50,
  bounty: 51,
  thermal: 52,
  prey: 53,
  emp: 54,
  radiation: 55,
  morph: 56,
  corrosion: 57,
  anchor: 58,
  lift: 59,
} as const;
const GOLD: RgbTuple = [1, 0.61, 0.14];
const MOLTEN: RgbTuple = [1, 0.33, 0.045];
const BOUNTY: RgbTuple = [1, 0.78, 0.19];
const HEAT: RgbTuple = [1, 0.14, 0.055];
const SCENT: RgbTuple = [0.92, 0.34, 1];
const DISRUPTION: RgbTuple = [0.12, 0.59, 1];
const EXPOSURE: RgbTuple = [0.66, 1, 0.23];
const BILE: RgbTuple = [0.23, 0.93, 0.18];
const CHRYSALIS: RgbTuple = [0.6, 0.27, 1];

export function emitStatusVeils(
  renderer: FactionFxRendererLike,
  camera: CameraLike,
  entity: FactionFxUnitLike,
  x: number,
  y: number,
  z: number,
  radius: number,
  phase: number
): void {
  const tier = Math.floor(entity.scrapTier ?? 0);
  const bounty = (entity.bountyTimer ?? 0) > 0;
  const heat = (entity.thermalMarkTimer ?? 0) > 0 || (entity.burnTimer ?? 0) > 0;
  const prey = (entity.preyMarkTimer ?? 0) > 0;
  const emp = (entity.empTimer ?? 0) > 0;
  const rad = Boolean(entity.takingRad || entity.irradiated);
  const morph = entity.morphProgress ?? 0;
  const acid = entity.corrosionStacks ?? 0;
  const count =
    Number(tier > 0) +
    Number(bounty) +
    Number(heat) +
    Number(prey) +
    Number(emp) +
    Number(rad) +
    Number(morph > 0) +
    Number(acid > 0);
  if (!count) return;
  const strength = 0.85 / Math.sqrt(0.56 + count * 0.44);
  const w = Math.max(0.44, radius) * 1.46;
  if (tier > 0)
    renderer._pushBillboardQuad(
      x,
      y,
      z,
      w,
      w * 0.87,
      camera,
      tier > 1 ? MOLTEN : GOLD,
      0,
      strength,
      STATUS.scrap,
      0,
      phase,
      tier
    );
  if (bounty)
    renderer._pushBillboardQuad(x, y, z, w * 1.27, w * 1.27, camera, BOUNTY, 0, strength, STATUS.bounty, 0, phase);
  if (heat) renderer._pushBillboardQuad(x, y + w * 0.26, z, w, w, camera, HEAT, 0, strength, STATUS.thermal, 0, phase);
  if (prey) renderer._pushBillboardQuad(x, y, z, w * 1.18, w * 0.86, camera, SCENT, 0, strength, STATUS.prey, 0, phase);
  if (emp)
    renderer._pushBillboardQuad(x, y, z, w * 1.06, w * 0.79, camera, DISRUPTION, 0, strength, STATUS.emp, 0, phase);
  if (morph > 0)
    renderer._pushBillboardQuad(
      x,
      y + w * 0.09,
      z,
      w,
      w * 1.1,
      camera,
      CHRYSALIS,
      0,
      strength,
      STATUS.morph,
      0,
      phase,
      clamp(morph, 0, 1)
    );
  if (acid > 0)
    renderer._pushBillboardQuad(
      x,
      y,
      z,
      w,
      w * 0.84,
      camera,
      BILE,
      0,
      strength,
      STATUS.corrosion,
      0,
      phase,
      clamp(acid, 1, 3)
    );
  if (rad)
    renderer._pushBillboardQuad(
      x,
      y,
      z,
      w * 0.92,
      w * 1.06,
      camera,
      EXPOSURE,
      0,
      strength,
      STATUS.radiation,
      0,
      phase,
      3
    );
}
