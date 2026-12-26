import { getPalette } from '../../assets/palette.js';
import type { RenderEntityData, RenderSimulationLike, RendererContext, RgbTuple } from './programsAndBuffers.js';

/** Mode in fxOverlay.frag: a bright ring between two dark edges, with a faint fill. */
export const SELECTION_RING = 37;
/** Radius of the ring inside its quad. Must match the shader. */
const RING_RADIUS = 0.8;

export function isEntitySelected(e: RenderEntityData, selectedIds: Set<number> | null | undefined): boolean {
  return Boolean(e.selected || (e.id !== undefined && selectedIds?.has(e.id)));
}

/** Yours, an ally's or an enemy's. Colour-vision modes swap in their own friend and foe colours. */
export function selectionColor(
  ctx: RendererContext,
  sim: RenderSimulationLike | null | undefined,
  team: number
): RgbTuple {
  const fx = getPalette().fx;
  if (team === (sim?.localTeam ?? sim?.playerTeam ?? 0)) return fx.selectGreen;
  return ctx._isFriendlyTeam(sim, team) ? fx.harvestCyan : fx.attackRed;
}

/** Selection ring under a unit. It follows the slope, unless `flatY` gives the bridge deck to lie on. */
export function pushSelectionRing(
  ctx: RendererContext,
  x: number,
  z: number,
  radius: number,
  col: RgbTuple,
  flatY?: number
): void {
  const r = (radius + 0.16) / RING_RADIUS;
  const lift = 0.09;
  const y = (px: number, pz: number) => (flatY ?? ctx.sampleTerrainHeight(px, pz)) + lift;
  ctx._pushFxQuadRaw(
    x - r,
    y(x - r, z - r),
    z - r,
    x + r,
    y(x + r, z - r),
    z - r,
    x + r,
    y(x + r, z + r),
    z + r,
    x - r,
    y(x - r, z + r),
    z + r,
    col[0],
    col[1],
    col[2],
    0.35,
    1,
    SELECTION_RING,
    0
  );
}
