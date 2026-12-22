/**
 * One silhouette and palette per faction, shared by death blasts, impacts and muzzle flashes.
 * Everything here reads the simulation. A shape is only looked up for an effect the viewer can see.
 */
import { FACTION_ORDER } from '../../game/config.js';
import type { BlastEffectLike, RenderSimulationLike, RgbTuple } from './programsAndBuffers.js';

type Scene = RenderSimulationLike | null | undefined;

export interface BlastStyle {
  /** Silhouette in blast.glsl: round, faceted, dripping, clean or ragged. */
  shape: number;
  flame: RgbTuple;
  accent: RgbTuple;
  /** Shots, muzzle flashes and beams. Brighter than the flame, because the shapes are thin. */
  bolt: RgbTuple;
}

export const BLAST_STYLES: readonly BlastStyle[] = [
  // Ironbloom: round furnace fire with copper sparks.
  { shape: 0, flame: [1, 0.235, 0.018], accent: [1, 0.55, 0.09], bolt: [1, 0.49, 0.055] },
  // Glassbone: splintering cyan glass with magenta light in the cracks.
  { shape: 1, flame: [0.035, 0.5, 1], accent: [1, 0.24, 0.78], bolt: [0.04, 0.72, 1] },
  // Chitin: dripping acid over violet smoke.
  { shape: 2, flame: [0.2, 0.74, 0.03], accent: [0.72, 0.24, 1], bolt: [0.34, 1, 0.05] },
  // Aurelia: clean gold fire with cyan sparks.
  { shape: 3, flame: [1, 0.5, 0.05], accent: [0.1, 0.88, 1], bolt: [1, 0.76, 0.16] },
  // Rustborn: torn crimson fire in heavy soot.
  { shape: 4, flame: [1, 0.085, 0.035], accent: [1, 0.4, 0.04], bolt: [1, 0.14, 0.06] },
];

export function blastStyle(id: number): BlastStyle {
  return BLAST_STYLES[id] ?? BLAST_STYLES[0];
}

/** Style index for a team, or 0 when the team is unknown. */
export function teamBlastStyle(scene: Scene, team: number | undefined): number {
  const faction = team === undefined || team < 0 ? undefined : scene?.teams?.[team]?.faction;
  return faction ? Math.max(0, (FACTION_ORDER as readonly string[]).indexOf(faction)) : 0;
}

let stagedScene: Scene = null;

/** Name the scene that the next blasts belong to, so an event can be matched with its victim. */
export function setBlastScene(scene: Scene): void {
  stagedScene = scene;
}

/** Destruction events carry no team. The breakup record of the same death stands at the same spot. */
export function victimBlastStyle(x: number, z: number): number {
  const list = stagedScene?.structuralBreakups;
  if (!list) return 0;
  for (let i = list.length - 1; i >= 0; i--) {
    const b = list[i];
    if (b.prop || b.world || b.concealed || b.team < 0) continue;
    const at = b.crash ?? b;
    if (Math.abs(at.x - x) + Math.abs(at.z - z) < 0.8) return teamBlastStyle(stagedScene, b.team);
  }
  return 0;
}

const SHOT_FLOATS = 3;
const MAX_SHOTS = 192;
const shotsByCtx = new WeakMap<object, { count: number; data: Float32Array }>();

/** Start a frame's list of drawn shots. */
export function beginShots(ctx: object): void {
  const shots = shotsByCtx.get(ctx);
  if (shots) shots.count = 0;
}

/** Remember where a visible shot is heading. The hit event names neither the weapon nor its owner. */
export function recordShot(ctx: object, x: number, z: number, style: number): void {
  let shots = shotsByCtx.get(ctx);
  if (!shots) shotsByCtx.set(ctx, (shots = { count: 0, data: new Float32Array(MAX_SHOTS * SHOT_FLOATS) }));
  if (shots.count >= MAX_SHOTS) return;
  const i = shots.count++ * SHOT_FLOATS;
  shots.data[i] = x;
  shots.data[i + 1] = z;
  shots.data[i + 2] = style;
}

/** Style of the shot that was last seen heading for this spot, or 0 when nobody saw it coming. */
export function shotBlastStyle(ctx: object, x: number, z: number): number {
  const shots = shotsByCtx.get(ctx);
  let best = 1.2;
  let style = 0;
  if (shots) {
    for (let i = 0; i < shots.count * SHOT_FLOATS; i += SHOT_FLOATS) {
      const d = Math.abs(shots.data[i] - x) + Math.abs(shots.data[i + 1] - z);
      if (d < best) {
        best = d;
        style = shots.data[i + 2];
      }
    }
  }
  return style;
}

const hitStyles = new WeakMap<object, number>();

/** Shots are gone by the time their hit is drawn, so match each new hit with its shot once. */
export function rememberHit(ctx: object, fx: BlastEffectLike): void {
  hitStyles.set(fx, shotBlastStyle(ctx, fx.x ?? 0, fx.z ?? 0));
}

export function hitBlastStyle(fx: BlastEffectLike): number {
  return hitStyles.get(fx) ?? 0;
}
