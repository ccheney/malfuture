import { lerp } from '../math.js';
import { airStyle, COMBAT_FX } from './combatFx.js';
import { pushAlignedGroundQuad } from './fxPrimitives.js';
import { isRenderReducedMotion } from './postProcess.js';
import type { BlastEffectLike, CameraLike, RendererContext, RenderSimulationLike } from './programsAndBuffers.js';

/** A winch line, traveling latch and a ring of rotor wash for each boarding or rappelling soldier. */
export function drawAirlift(
  ctx: RendererContext,
  scene: RenderSimulationLike | null | undefined,
  camera: CameraLike,
  fx: BlastEffectLike,
  t: number
): void {
  const { x = 0, y = 0, z = 0, tx, ty, tz } = fx;
  if (tx == null || ty == null || tz == null || !ctx._isWorldVisible(scene, tx, tz)) return;
  if (!ctx._isWorldVisible(scene, (tx + x) * 0.5, (tz + z) * 0.5)) return;
  const { color, accent } = airStyle(scene, fx.team);
  const reduced = isRenderReducedMotion(ctx);
  const board = fx.variant === 1;
  const f = 1 - t;
  const r = reduced ? 0.85 : 0.52 + (1 - f * f) * 1.08;
  pushAlignedGroundQuad(ctx, x, y + 0.06, z, r, r, color, 0, 0.75 * f, COMBAT_FX.pulse, 0, t, x + z);
  if (reduced) return;
  const lift = t * t * (3 - 2 * t);
  const point = board ? lift : 1 - lift;
  const weight = 0.8 * Math.min(1, 4 * f);
  ctx._pushTaperedBeam(
    x,
    y + 0.22,
    z,
    tx,
    ty + 0.14,
    tz,
    0.058,
    0.04,
    camera,
    color,
    0.24,
    weight,
    COMBAT_FX.rail,
    0,
    t,
    x + z
  );
  const latchX = lerp(x, tx, point),
    latchZ = lerp(z, tz, point);
  if (!ctx._isWorldVisible(scene, latchX, latchZ)) return;
  const size = 0.16 + 0.2 * Math.sin(Math.PI * t);
  ctx._pushBillboardQuad(
    latchX,
    lerp(y + 0.36, ty + 0.14, point),
    latchZ,
    size,
    size,
    camera,
    accent,
    0.45,
    weight,
    COMBAT_FX.flash
  );
}
