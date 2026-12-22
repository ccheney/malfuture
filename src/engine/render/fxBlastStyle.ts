/**
 * One silhouette and palette per faction, shared by death blasts, impacts and muzzle flashes.
 * Everything here reads the simulation. A shape is only looked up for an effect the viewer can see.
 */
import { FACTION_ORDER } from '../../game/config.js';
import type { RenderSimulationLike, RgbTuple } from './programsAndBuffers.js';

type Scene = RenderSimulationLike | null | undefined;

export interface BlastStyle {
  /** Silhouette in blast.glsl: round, faceted, dripping, clean or ragged. */
  shape: number;
  flame: RgbTuple;
  accent: RgbTuple;
}

export const BLAST_STYLES: readonly BlastStyle[] = [
  // Ironbloom: round furnace fire with copper sparks.
  { shape: 0, flame: [1, 0.235, 0.018], accent: [1, 0.55, 0.09] },
  // Glassbone: splintering cyan glass with magenta light in the cracks.
  { shape: 1, flame: [0.035, 0.5, 1], accent: [1, 0.24, 0.78] },
  // Chitin: dripping acid over violet smoke.
  { shape: 2, flame: [0.2, 0.74, 0.03], accent: [0.72, 0.24, 1] },
  // Aurelia: clean gold fire with cyan sparks.
  { shape: 3, flame: [1, 0.5, 0.05], accent: [0.1, 0.88, 1] },
  // Rustborn: torn crimson fire in heavy soot.
  { shape: 4, flame: [1, 0.085, 0.035], accent: [1, 0.4, 0.04] },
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
