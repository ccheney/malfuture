import { clamp } from '../math.js';
import { PALETTE } from '../../assets/palette.js';
import type { WeaponDef } from '../../game/types.js';
import { visibleBridgeSurface } from './bridgeSurface.js';
import { selectionColor } from './selectionMark.js';
import type { CullBounds, RenderEntityData, RenderSimulationLike, RendererContext } from './programsAndBuffers.js';

const TAU = Math.PI * 2;

/** A selected unit or building, where it is drawn this frame. */
export interface RangeSource {
  entity: RenderEntityData;
  x: number;
  z: number;
}

interface Reach {
  x: number;
  z: number;
  min: number;
  max: number;
}

interface RangeRules {
  getNewBuildingWeapon?: (team: number, type: string) => WeaponDef | null;
  _getEffectiveRange?: (team: number, weapon: WeaponDef, attacker: object) => number;
}

/** The range the weapon fires at right now: upgrades, doctrine, anchoring and walls included. */
function reachOf(sim: RenderSimulationLike, { entity, x, z }: RangeSource): Reach | null {
  const weapon = entity.weapon as WeaponDef | null | undefined;
  if (!weapon) return null;
  // The rule notes the nearest wall on the attacker. A derived object keeps that note off the real unit.
  const max = (sim as RangeRules)._getEffectiveRange?.(entity.team ?? 0, weapon, Object.create(entity)) ?? weapon.range;
  return max > 0 ? { x, z, min: weapon.minRange ?? 0, max } : null;
}

function covers(reach: Reach, x: number, z: number): boolean {
  const d = Math.hypot(x - reach.x, z - reach.z);
  return d < reach.max - 0.05 && d > reach.min + 0.05;
}

/**
 * How far the selection can shoot, with a dashed inner ring around a blind spot. A battery of one kind shares
 * one outline. A mixed army draws none, because its ranges differ and the rings would bury the units.
 * Without `bounds`, the whole outline is drawn.
 */
export function drawWeaponRanges(
  ctx: RendererContext,
  sim: RenderSimulationLike,
  sources: RangeSource[],
  bounds?: CullBounds
): void {
  const { type, team } = sources[0].entity;
  if (sources.some(({ entity }) => entity.type !== type || entity.team !== team)) return;
  const yours = team === (sim.localTeam ?? sim.playerTeam ?? 0);
  const col = yours ? PALETTE.fx.explosionCore : selectionColor(ctx, sim, team ?? 0);
  const reaches = sources.map((source) => reachOf(sim, source)).filter((reach) => reach !== null);
  const bridge = visibleBridgeSurface(sim, ctx.ignoreFog);
  const height = (x: number, z: number) => {
    const y = ctx.sampleTerrainHeight(x, z);
    return (bridge?.(x, z, y, true) ?? y) + 0.12;
  };
  const fog = sim.fog as { isWorldExplored?: (x: number, z: number) => boolean } | null | undefined;
  const known = (x: number, z: number) => ctx.ignoreFog || (fog?.isWorldExplored?.(x, z) ?? true);

  for (const reach of reaches) {
    for (const r of [reach.max, reach.min]) {
      if (r <= 0) continue;
      const inner = r === reach.min;
      const count = clamp(Math.round((TAU * r) / 1.2), 32, 160);
      for (let j = 0; j < count; j++) {
        if (inner && j % 2) continue;
        const a = (j / count) * TAU;
        const b = ((j + 1) / count) * TAU;
        const mx = reach.x + Math.cos((a + b) / 2) * r;
        const mz = reach.z + Math.sin((a + b) / 2) * r;
        if (bounds && (mx < bounds.minX - 2 || mx > bounds.maxX + 2 || mz < bounds.minZ - 2 || mz > bounds.maxZ + 2)) {
          continue;
        }
        if (!known(mx, mz) || reaches.some((other) => other !== reach && covers(other, mx, mz))) continue;
        const ax = reach.x + Math.cos(a) * r;
        const az = reach.z + Math.sin(a) * r;
        const bx = reach.x + Math.cos(b) * r;
        const bz = reach.z + Math.sin(b) * r;
        const ay = height(ax, az);
        const by = height(bx, bz);
        ctx._pushGroundLine(ax, ay, az, bx, by, bz, 0.2, PALETTE.ink, 0, inner ? 0.35 : 0.5);
        ctx._pushGroundLine(ax, ay, az, bx, by, bz, 0.1, col, 0.35, inner ? 0.7 : 0.95);
      }
    }
  }
}

/** How far a building could shoot from the spot where you are about to place it. */
export function drawPlacementRange(
  ctx: RendererContext,
  sim: RenderSimulationLike,
  type: string,
  x: number,
  z: number
): void {
  const team = sim.localTeam ?? sim.playerTeam ?? 0;
  const weapon = (sim as RangeRules).getNewBuildingWeapon?.(team, type);
  if (weapon) drawWeaponRanges(ctx, sim, [{ entity: { kind: 'building', type, team, x, z, weapon }, x, z }]);
}
