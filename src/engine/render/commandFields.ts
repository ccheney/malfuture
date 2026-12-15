/** Command coverage is drawn as short surface strokes, never a filled decal.
 * Clip the boundary and every ornament to the viewer's live terrain. */
import { LEVIATHAN_AURA_RADIUS as RADIUS } from '../../game/wave2Factions.js';
import { SIM_DT } from '../../game/config.js';
import { isEnemyUnitConcealedToViewer, type VisibilitySimLike } from '../../game/visibilityHelpers.js';
import { lerp } from '../math.js';
import { visibleBridgeSurface } from './bridgeSurface.js';
import { isRenderReducedMotion } from './postProcess.js';
import { pushAlignedGroundQuad } from './fxPrimitives.js';
import type {
  RenderEntityData,
  RenderSimulationLike,
  RenderUiStateLike,
  RendererContext,
  RgbTuple,
  CullBounds,
} from './programsAndBuffers.js';

const TAU = Math.PI * 2;
const commandTones: Record<string, RgbTuple> = {
  ironbloom: [1, 0.24, 0.047],
  glassbone: [0.13, 0.76, 1],
  chitin: [0.72, 0.19, 1],
  aurelia: [1, 0.731, 0.23],
  rustborn: [1, 0.47, 0.055],
};
const heat: RgbTuple = [1, 0.81, 0.46],
  acid: RgbTuple = [0.66, 1, 0.16],
  cyan: RgbTuple = [0.34, 0.93, 1],
  dark: RgbTuple = [0.3, 0.39, 0.48];
type Ring = {
  x: number;
  z: number;
  faction: string;
  team: number;
  id: number;
  disabled: boolean;
  selected: boolean;
  seen: number;
  died?: number;
};
interface FieldMemory {
  scene: RenderSimulationLike;
  viewer: number;
  ignoreFog: boolean;
  time: number;
  frame: number;
  rings: Map<number, Ring>;
  contacts: Map<number, { entered: number; seen: number }>;
}
const views = new WeakMap<object, FieldMemory>();

function drawRing(
  ctx: RendererContext,
  sim: RenderSimulationLike,
  ring: Ring,
  time: number,
  reduced: boolean,
  bounds: CullBounds
) {
  const { x, z, faction, disabled, selected } = ring;
  const age = ring.died != null ? (time - ring.died) / 0.36 : 0;
  const r = RADIUS * (1 - age * age);
  const base = disabled ? dark : commandTones[faction];
  const angle = reduced ? 0 : time * 0.78;
  const alpha = (disabled ? 0.46 : selected ? 0.92 : 0.4) * (1 - age);
  const coarse = (ctx.perfRelief?.particleScale ?? 1) < 0.62;
  const count = coarse ? 144 : 216;
  const step = TAU / count;
  const bridge = visibleBridgeSurface(sim, ctx.ignoreFog);
  const height = (u: number, v: number) => {
    const y = ctx.sampleTerrainHeight(u, v);
    return (bridge?.(u, v, y, true) ?? y) + 0.09;
  };
  const stroke = (a: number, b: number, u: number, v: number, width: number, col: RgbTuple, opacity: number) => {
    const ax = x + Math.cos(a) * u,
      az = z + Math.sin(a) * u,
      bx = x + Math.cos(b) * v,
      bz = z + Math.sin(b) * v;
    if (
      !ctx._isWorldVisible(sim, ax, az) ||
      !ctx._isWorldVisible(sim, bx, bz) ||
      !ctx._isWorldVisible(sim, (ax + bx) * 0.5, (az + bz) * 0.5)
    )
      return;
    ctx._pushGroundLine(
      ax,
      height(ax, az),
      az,
      bx,
      height(bx, bz),
      bz,
      width,
      col,
      disabled ? 0 : 1.16,
      opacity * alpha
    );
  };
  for (let j = 0; j < count; j++) {
    const a = j * step,
      b = a + step;
    const wx = x + r * Math.cos(a),
      wz = z + r * Math.sin(a);
    if (wx < bounds.minX - 2 || wx > bounds.maxX + 2 || wz < bounds.minZ - 2 || wz > bounds.maxZ + 2) continue;
    if (disabled && j % 6 > 1) continue;
    const phase = a * 3 - angle * 2;
    const pulse = reduced || disabled ? 0 : Math.pow(Math.max(0, Math.cos(phase)), 8);
    stroke(a, b, r, r, (selected ? 0.098 : 0.055) + pulse * 0.032, base, 0.85);
    if (disabled || age > 0 || reduced) continue;
    if (pulse > 0.1 || selected) stroke(a, b, r, r, 0.31, base, 0.14 + 0.29 * pulse);
    if (!selected && pulse < 0.09) continue;
    switch (faction) {
      case 'ironbloom': {
        if (j % 3 === 0) {
          const tip = r - 0.55 - pulse * 0.8;
          stroke(a, a, r - 0.08, tip, 0.27, base, 0.91);
          stroke(a - step * 0.4, a + step * 0.4, tip, tip, 0.105, heat, 0.46 + pulse * 0.52);
        }
        break;
      }
      case 'glassbone':
        if (j % 3 === 0 && pulse > 0.13) {
          stroke(a, b, r, r - 0.37 - pulse * 1.52, 0.052, cyan, 0.92);
          stroke(b, b + step, r - 0.37 - pulse * 1.52, r, 0.036, base, 0.91);
          stroke(a + step * 0.3, b, r, r - 0.37 - pulse * 1.5, 0.245, cyan, 0.37);
        }
        break;
      case 'chitin':
        if (j % 3 === 0) {
          const knot = r - 0.58 - 0.83 * pulse;
          const root = b + step * 0.4 * Math.sin(a * 21 + angle);
          stroke(a, root, r, knot, 0.102, base, 0.77);
          if (pulse > 0.2) {
            stroke(root, b + step, knot, knot - 0.57 * pulse, 0.087, acid, 0.83);
            stroke(root, a, knot, knot - 0.86 * pulse, 0.065, acid, 0.72);
          }
        }
        break;
      case 'aurelia':
        if (j % 2 === 0)
          stroke(a, a, r - 0.16, r - (j % 6 === 0 ? 1.23 : 0.56), j % 6 === 0 ? 0.089 : 0.051, base, 0.87);
        if (Math.cos(2 * a + angle) > 0.24) stroke(a, b, r - 1.43, r - 1.43, 0.07, cyan, 0.84);
        break;
      case 'rustborn':
        if (j % 3 === 0) {
          const inner = r - 0.69;
          const start = a + step * 0.32,
            end = b + step * 0.68;
          stroke(a, start, r - 0.08, inner, 0.098, base, 0.84);
          stroke(start, end, inner, inner, 0.097, base, 0.94);
          stroke(end, b + step, inner, r - 0.08, 0.098, base, 0.84);
          if (pulse > 0.08) stroke(a + step * 0.74, b + step * 0.26, r - 0.36, r - 0.36, 0.23, heat, pulse);
        }
        break;
    }
  }
}

function visible(ctx: RendererContext, sim: RenderSimulationLike, u: RenderEntityData) {
  return (
    u.x != null &&
    u.z != null &&
    !u.garrisonedIn &&
    (u.hp ?? 0) > 0 &&
    ctx._isWorldVisible(sim, u.x, u.z) &&
    !isEnemyUnitConcealedToViewer(u, sim as VisibilitySimLike, sim.localTeam ?? sim.playerTeam ?? 0, ctx.ignoreFog)
  );
}

function showRecipients(
  ctx: RendererContext,
  sim: RenderSimulationLike,
  state: FieldMemory,
  reduced: boolean,
  alpha: number,
  bounds: CullBounds
) {
  const allies = (sim as VisibilitySimLike).isAllyTeam;
  const bridge = visibleBridgeSurface(sim, ctx.ignoreFog);
  // Resolve visible sources independently of the simulation's cached aura lookup.
  // Never select a concealed source or expose a unit hidden by the viewer's fog.
  function mark(u: RenderEntityData) {
    if (
      u.id == null ||
      u.team == null ||
      u.x == null ||
      u.z == null ||
      u.type === 'leviathan' ||
      u.isLeviathan ||
      u.x < bounds.minX - 1 ||
      u.x > bounds.maxX + 1 ||
      u.z < bounds.minZ - 1 ||
      u.z > bounds.maxZ + 1
    )
      return;
    let nearest: Ring | undefined,
      dist = RADIUS ** 2;
    for (const source of state.rings.values()) {
      if (source.disabled || source.died != null || (source.team !== u.team && !allies?.call(sim, source.team, u.team)))
        continue;
      const d = (u.x - source.x) ** 2 + (u.z - source.z) ** 2;
      if (d < dist || (d === dist && (!nearest || source.id < nearest.id))) {
        nearest = source;
        dist = d;
      }
    }
    if (!nearest || !visible(ctx, sim, u)) return;
    let entry = state.contacts.get(u.id);
    if (!entry) {
      entry = { seen: state.time, entered: state.time };
      state.contacts.set(u.id, entry);
    }
    entry.seen = state.frame;
    const fade = reduced ? 0 : Math.max(0, 1 - (state.time - entry.entered) / 0.42);
    if (!nearest.selected && !fade) return;
    const x = lerp(u.prevX ?? u.x, u.x, alpha),
      z = lerp(u.prevZ ?? u.z, u.z, alpha);
    if (!ctx._isWorldVisible(sim, x, z)) return;
    const y = ctx.sampleTerrainHeight(x, z);
    const s = (u.radius ?? 0.46) + 0.32 + fade * 0.31;
    pushAlignedGroundQuad(
      ctx,
      x,
      (bridge?.(x, z, y, true) ?? y) + 0.105,
      z,
      s,
      s,
      commandTones[nearest.faction],
      1.28,
      nearest.selected ? 0.92 : fade * 0.84,
      3
    );
  }
  for (const u of sim.units ?? []) mark(u);
  for (const d of sim.repairDrones ?? []) mark(d);
  for (const d of sim.unitRepairDrones ?? []) mark(d);
  for (const [id, e] of state.contacts) if (e.seen !== state.frame) state.contacts.delete(id);
}

export function drawCommandFields(
  ctx: RendererContext,
  sim: RenderSimulationLike | null | undefined,
  ui: RenderUiStateLike | null | undefined,
  alpha: number,
  bounds: CullBounds
) {
  if (!sim?.units) return;
  const time = (sim.time ?? 0) + SIM_DT * alpha;
  const viewer = sim.localTeam ?? sim.playerTeam ?? 0;
  let state = views.get(ctx);
  if (
    !state ||
    state.scene !== sim ||
    state.viewer !== viewer ||
    state.ignoreFog !== ctx.ignoreFog ||
    time < state.time ||
    time - state.time > 0.4
  ) {
    state = { scene: sim, viewer, ignoreFog: ctx.ignoreFog, time, frame: 0, rings: new Map(), contacts: new Map() };
    views.set(ctx, state);
  }
  state.time = time;
  state.frame++;
  const reduced = isRenderReducedMotion(ctx);
  for (const u of sim.units) {
    if (u.type !== 'leviathan' || u.id == null || u.team == null || (u.hp ?? 0) <= 0) continue;
    if (!visible(ctx, sim, u)) {
      state.rings.delete(u.id);
      continue;
    }
    const x = lerp(typeof u.prevX === 'number' ? u.prevX : u.x!, u.x!, alpha),
      z = lerp(typeof u.prevZ === 'number' ? u.prevZ : u.z!, u.z!, alpha);
    if (!ctx._isWorldVisible(sim, x, z)) {
      state.rings.delete(u.id);
      continue;
    }
    let ring = state.rings.get(u.id);
    if (!ring) {
      const faction = sim.teams?.[u.team]?.faction ?? u.faction;
      ring = {
        id: u.id,
        x,
        z,
        faction: Object.hasOwn(commandTones, faction) ? faction : 'ironbloom',
        team: u.team,
        disabled: false,
        selected: false,
        seen: time,
      };
      state.rings.set(u.id, ring);
    }
    ring.x = x;
    ring.z = z;
    ring.seen = state.frame;
    ring.died = undefined;
    ring.disabled = (u.empTimer ?? 0) > 0;
    ring.selected = !!(ui?.selectedIds?.has(u.id) || u.selected);
  }
  if (!state.rings.size) {
    state.contacts.clear();
    return;
  }
  for (const [id, r] of state.rings) {
    if (r.seen !== state.frame) {
      r.died ??= time;
      if (reduced || time - r.died >= 0.36 || !ctx._isWorldVisible(sim, r.x, r.z)) {
        state.rings.delete(id);
        continue;
      }
    }
    if (
      r.x < bounds.minX - RADIUS ||
      r.x > bounds.maxX + RADIUS ||
      r.z < bounds.minZ - RADIUS ||
      r.z > bounds.maxZ + RADIUS
    )
      continue;
    drawRing(ctx, sim, r, time, reduced, bounds);
  }
  showRecipients(ctx, sim, state, reduced, alpha, bounds);
}
