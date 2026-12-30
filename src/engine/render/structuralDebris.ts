import { Mat4, clamp, lerp, smoothstep } from '../math.js';
import { holeOf, infall, infallScale, type HoleView } from './blackHole.js';
import { DISTRICT_STYLE_NEONS, DISTRICT_STYLE_PAINT, PALETTE, isSolarpunkMap } from '../../assets/palette.js';
import { campaignFieldIdentity } from '../../game/campaign/runtime/fieldIdentity.js';
import { FINISH, type Finish } from '../../game/destructionStyle.js';
import { isCityBuildingProp } from '../../assets/propClassification.js';
import { getUnitVisualScale } from './programsAndBuffers.js';
import { SIM_DT } from '../../game/config.js';
import { breakupSeconds, debrisLanding, GRAVITY_SECONDS } from '../../game/sim/structuralDebris.js';
import type { StructuralBreakup } from '../../game/types.js';
import { pushAlignedGroundQuad } from './fxPrimitives.js';
import { meshSections, type MeshSection } from './fractureMesh.js';
import { blastStyle, teamBlastStyle } from './fxBlastStyle.js';
import { BLAST_MODE } from './destruction.js';
import { COMBAT_FX } from './combatFx.js';
import { crashFrame, drawCrashTrail } from './airCrash.js';
import type {
  CameraLike,
  CullBounds,
  FactionColorSet,
  RenderEntityData,
  ModelEntryLike,
  RenderableItem,
  RenderSimulationLike,
  RendererContext,
  RgbTuple,
} from './programsAndBuffers.js';

interface Piece {
  attached?: Float32Array;
  section: MeshSection;
  finish: Finish;
  heat: number;
  unit: boolean;
  rest: Float32Array;
  matrix: Float32Array;
  x: number;
  y: number;
  z: number;
  cx: number;
  cy: number;
  cz: number;
  ex: number;
  ey: number;
  ez: number;
  delay: number;
  landing: number;
  progress: number;
  arc: number;
  spin: number;
  burn: number;
  /** Faction palette of the fire on this piece. */
  style: number;
  seed: number;
  visible: boolean;
}
interface Collapse {
  startedAt: number;
  entity: StructuralBreakup & RenderEntityData;
  colors: FactionColorSet;
  parts: Piece[];
  age: number;
  frame: number;
}
interface State {
  active: Map<number, Collapse>;
  live: Piece[];
  time: number;
  frame: number;
}

const states = new WeakMap<RendererContext, State>();
const twist = Mat4.create();
const flight = Mat4.create();
const smoke: RgbTuple = [0.24, 0.23, 0.29];
const ember: RgbTuple = [1, 0.24, 0.035];
const TURN = 2.399963;

export function resetStructureDebris(ctx: RendererContext): void {
  states.delete(ctx);
}

function makePiece(section: MeshSection, world: Float32Array, b: StructuralBreakup, n: number): Piece {
  const [x, y, z] = Mat4.transformPoint(world, section.x, section.y, section.z);
  const rest = world.slice();
  rest[12] -= x;
  rest[13] -= y;
  rest[14] -= z;
  const seed = (b.id * 0.735 + n * TURN) % (Math.PI * 2);
  const dir = Math.hypot(x - b.x, z - b.z) > 0.32 ? Math.atan2(z - b.z, x - b.x) + 0.53 * Math.sin(seed) : seed;
  const soft = b.finish === FINISH.prism || b.finish === FINISH.corrosive;
  const anchored = section.anchored && !b.unit;
  const travel = anchored ? 0.15 : (1.1 + 0.72 * b.span) * (0.82 + 0.27 * Math.sin(seed * 2));
  const delay = (b.unit ? 0.016 : 0.04) + (anchored ? 0.1 : (0.13 * ((n * 7) % 13)) / 12) + (soft ? 0.12 : 0);
  const distance = travel * (soft ? 0.14 : b.finish === FINISH.rail ? 1.32 : b.finish === FINISH.emp ? 0.48 : 1);
  const height = anchored ? 0 : 1.3 + 0.63 * Math.cos(seed * 4) + 0.34 * b.span;
  const landing = delay + (b.unit ? 0.57 + 0.16 * Math.cos(seed) : 0.64 + 0.27 * (1 + Math.cos(seed)));
  return {
    section,
    finish: b.finish,
    heat: 0,
    unit: Boolean(b.unit),
    rest,
    matrix: Mat4.create(),
    x,
    y,
    z,
    cx: x,
    cy: y,
    cz: z,
    ex: x + Math.cos(dir) * distance,
    ey: b.y,
    ez: z + Math.sin(dir) * distance,
    progress: 0,
    delay,
    landing,
    arc: height * (soft ? 0.05 : b.finish === FINISH.emp ? 0.32 : b.finish === FINISH.explosive ? 1.26 : 1),
    spin: soft ? 0.27 : anchored ? 0.17 : 2.7 + 2.05 * Math.sin(seed * 3),
    burn: 0,
    style: 0,
    seed,
    visible: false,
  };
}

/** The hole strips a structure from the top and the near side, then reels the pieces in over a few seconds. */
function planInfall(parts: Piece[], b: StructuralBreakup): void {
  let top = b.y + 0.5;
  for (const p of parts) top = Math.max(top, p.y);
  for (const p of parts) {
    const luck = 0.5 + 0.5 * Math.sin(p.seed * 7.3);
    const low = 1 - (p.y - b.y) / (top - b.y);
    p.delay = b.unit ? 0.03 + 0.2 * luck : 0.05 + 0.85 * clamp(low, 0, 1) + 0.45 * luck;
    p.landing = Math.min(GRAVITY_SECONDS - 0.05, p.delay + 2.9 + 1.3 * (0.5 + 0.5 * Math.cos(p.seed * 5.1)));
  }
}

const loose = { x: 0, y: 0, z: 0 };
const ahead = { x: 0, y: 0, z: 0 };

/** False once the piece has crossed the horizon, or when there is no hole left to hold it. */
function poseInfall(p: Piece, age: number, hole: HoleView | null, reduced: boolean): boolean {
  if (!hole) return false;
  const span = p.landing - p.delay;
  // The collapse frees whatever has not fallen in yet and throws it out again.
  const thrown = Math.max(0, hole.nova);
  const t = clamp((age - thrown - p.delay) / span, 0, 1);
  if (t >= 1 || thrown > 1.05) return false;
  p.progress = t;
  // Thrown out, what was already deep inside flashes white. The rest only lights up along its seams.
  const hot = clamp(0.12 + t * 1.05, 0, 1);
  const flash = lerp(0.6, 1, smoothstep(0.2, 0.6, t));
  p.heat = p.section.pad ? 0 : thrown > 0 ? lerp(flash, 0.56, smoothstep(0.02, 0.3, thrown)) : hot;
  const seed = 0.5 + 0.5 * Math.sin(p.seed * 3.7);
  infall(hole, p, t, seed, loose);
  let scale = infallScale(t);
  let stretch = reduced ? 1 : 1 + 2.6 * smoothstep(0.5, 0.96, t);
  let dx = 0,
    dy = 1,
    dz = 0;
  if (thrown > 0) {
    dx = loose.x - hole.x;
    dy = loose.y - hole.y;
    dz = loose.z - hole.z;
    const away = Math.hypot(dx, dy, dz) || 1;
    const speed = (17 + 15 * seed) * thrown;
    loose.x += (dx / away) * speed;
    loose.y += ((dy / away) * 0.7 + 0.45) * speed - 16 * thrown * thrown;
    loose.z += (dz / away) * speed;
    scale *= 1 - smoothstep(0.55, 1.05, thrown);
    stretch = 1;
  } else if (t <= 0) {
    // It rattles in place until it gives.
    const strain = reduced ? 0 : 0.07 * smoothstep(-0.7, 0, age - p.delay);
    loose.x += Math.sin(age * 61 + p.seed) * strain;
    loose.z += Math.cos(age * 53 + p.seed * 2) * strain;
  } else if (stretch > 1.01) {
    infall(hole, p, Math.min(1, t + 0.012), seed, ahead);
    dx = ahead.x - loose.x;
    dy = ahead.y - loose.y;
    dz = ahead.z - loose.z;
  }
  p.cx = loose.x;
  p.cy = loose.y;
  p.cz = loose.z;
  const angle = (t * (3.2 + 2.1 * Math.abs(p.spin)) + thrown * 7) * (reduced ? 0.2 : 1);
  Mat4.fromTRS(twist, 0, 0, 0, angle * Math.sin(p.seed), angle * 0.8, angle * Math.cos(p.seed), scale, scale, scale);
  if (stretch > 1.01) {
    // Draw it out along its flight and thin it across.
    const length = Math.hypot(dx, dy, dz) || 1;
    dx /= length;
    dy /= length;
    dz /= length;
    const thin = 1 / Math.sqrt(stretch);
    for (let c = 0; c < 12; c += 4) {
      const along = (stretch - thin) * (twist[c] * dx + twist[c + 1] * dy + twist[c + 2] * dz);
      twist[c] = twist[c] * thin + dx * along;
      twist[c + 1] = twist[c + 1] * thin + dy * along;
      twist[c + 2] = twist[c + 2] * thin + dz * along;
    }
  }
  twist[12] = p.cx;
  twist[13] = p.cy;
  twist[14] = p.cz;
  Mat4.multiply(p.matrix, twist, p.rest);
  return true;
}

function planLandings(parts: Piece[], b: StructuralBreakup): void {
  // Pick substantial assemblies on the outward side of each trajectory.
  // Reserve the heavy base for the collapse instead of flinging it like a tile.
  for (let n = 0; n < b.impacts; n++) {
    const hit = debrisLanding(b, n);
    let best: Piece | undefined;
    let score = -Infinity;
    for (const p of parts) {
      if (p.burn) continue;
      const dx = p.x - b.x,
        dz = p.z - b.z;
      const alignment = (dx * (hit.x - b.x) + dz * (hit.z - b.z)) / (1 + Math.hypot(dx, dz));
      const fit =
        alignment * 0.44 + Math.min(2, p.y - b.y) + Math.log1p(p.section.mass) - (p.section.anchored ? 100 : 0);
      if (fit > score) {
        best = p;
        score = fit;
      }
    }
    if (!best) break;
    best.ex = hit.x;
    best.ez = hit.z;
    best.landing = hit.at;
    best.delay = 0.075 + 0.075 * n + (b.finish === FINISH.prism || b.finish === FINISH.corrosive ? 0.21 : 0);

    best.arc =
      (2.1 + 0.58 * b.span + 0.48 * n) * (b.finish === FINISH.prism ? 0.65 : b.finish === FINISH.explosive ? 1.14 : 1);
    best.spin = (n % 2 === 0 ? 1 : -1) * (3.5 + n * 0.84);
    best.burn = 0.52 + Math.min(0.59, Math.sqrt(best.section.mass) * 0.16);
  }
}

function worldModel(ctx: RendererContext, sim: RenderSimulationLike, type: string): ModelEntryLike | undefined {
  const source = type === 'street_transformer' ? ctx.wave2Renderer : ctx.expansionRenderer;
  const models = (source as { models?: Record<string, ModelEntryLike> } | null)?.models;
  if (type === 'bridge_span_solid' && isSolarpunkMap(sim.map)) return models?.sp_bridge_span_solid ?? models?.[type];
  return models?.[type];
}

/** Paint for world objects and salvage that belong to no team. */
export const UNOWNED_COLORS: FactionColorSet = {
  primary: PALETTE.metal.gunmetal,
  secondary: PALETTE.fx.gold,
  accent: PALETTE.vitrix.voltaicMid,
};

/** A negative primary tells the mesh shader to keep the vertex paint instead of applying team colours. */
const OWN_PAINT: FactionColorSet = { primary: [-1, -1, -1], secondary: [-1, -1, -1], accent: [-1, -1, -1] };

/** City props carry a district style, not a team, so their pieces fall in the colours they stood in. */
export function propPaint(sim: RenderSimulationLike, b: StructuralBreakup): FactionColorSet {
  const style = sim.map?.props?.find((p) => p.id === b.id && p.type === b.type)?.colorStyle ?? -1;
  const paint = DISTRICT_STYLE_PAINT[style];
  if (!paint) return OWN_PAINT;
  const neon = DISTRICT_STYLE_NEONS[style];
  return { primary: paint.hull, secondary: paint.trim, accent: [neon[0], neon[1], neon[2]] };
}

function planCrashPiece(
  b: StructuralBreakup,
  section: MeshSection,
  local: Float32Array,
  n: number,
  reduced: boolean
): Piece {
  const hit = b.crash!;
  // One outboard assembly tears free early, the main hull shatters on
  // contact. Start the tumbling pose at its exact last attached transform.
  const shear = !reduced && n === 2;
  const release = hit.at * (shear ? 0.28 : 1);
  crashFrame(flight, b, release, reduced);
  Mat4.multiply(twist, flight, local);
  const origin = { ...b, x: flight[12], y: flight[13], z: flight[14] };
  const p = makePiece(section, twist, origin, n);
  p.attached = local;
  p.landing += release - p.delay + (shear ? 0.36 : 0);
  p.delay = release;
  p.ex += (hit.x - b.x) * (shear ? 0.37 : 0.22);
  p.ez += (hit.z - b.z) * (shear ? 0.37 : 0.22);
  p.arc *= shear ? 0.41 : 0.79;
  p.burn = shear ? 0.52 : n < 2 ? 0.72 : 0;
  return p;
}

function capture(
  ctx: RendererContext,
  sim: RenderSimulationLike,
  b: StructuralBreakup,
  time: number,
  previous: RenderableItem[],
  reduced: boolean
): Collapse {
  const entity = { ...b };
  const faction = String(sim.teams?.[b.team]?.faction ?? 'ironbloom');
  const prior = b.prop
    ? undefined
    : previous.find((item) => item.isBuilding === !b.unit && item.entity.id === b.id && item.entity.type === b.type);
  const actor = !b.world && !b.prop ? campaignFieldIdentity(sim.campaignRuntime, b) : undefined;
  const feature = actor?.model
    ? (ctx.modelLibrary?.features?.[actor.model] ?? ctx.modelLibrary?.props?.[actor.model])
    : null;
  const source = b.world
    ? worldModel(ctx, sim, b.type)
    : b.prop
      ? (ctx.modelLibrary?.props?.[b.type] ?? worldModel(ctx, sim, b.type))
      : (feature ??
        (b.unit ? ctx._getUnitModel(b.type, actor?.faction ?? faction) : ctx._getBuildingModel(b.type, faction)));
  const colors =
    prior?.factionColors ??
    (b.prop ? propPaint(sim, b) : b.world ? UNOWNED_COLORS : ctx._getEntityTeamColors(sim, entity));
  const parts: Piece[] = [];
  const record = { startedAt: b.startedAt, entity, colors, parts, age: 0, frame: 0 };
  if (!source || !Array.isArray(source.parts)) return record;
  if (b.type === 'sleeper' && !prior && !ctx.ignoreFog && !ctx._isFriendlyTeam(sim, b.team)) return record;
  if (b.deckLength) {
    // Match the linked 2.2-unit spans used by ExpansionRenderer. Each section
    // leaves the deck independently while the surviving abutments stay put.
    const count = Math.max(1, Math.round(b.deckLength / 2.2));
    const length = b.deckLength / count;
    for (let i = 0; i < count; i++) {
      const offset = (i + 0.5) * length - b.deckLength * 0.5;
      const matrix = Mat4.fromTRS(
        Mat4.create(),
        b.x + Math.sin(b.yaw) * offset,
        b.y,
        b.z + Math.cos(b.yaw) * offset,
        0,
        b.yaw,
        0,
        1,
        1,
        length / 2.2
      );
      for (const part of source.parts) {
        if (!part.vao) continue;
        const section: MeshSection = {
          model: { parts: [part] },
          x: 0,
          y: 0,
          z: 0,
          mass: 3,
          pad: false,
          anchored: false,
        };
        parts.push(makePiece(section, matrix, b, parts.length));
      }
    }
    if (b.finish === FINISH.gravity) planInfall(parts, b);
    else planLandings(parts, b);
    for (const p of parts) p.ey = ctx.sampleTerrainHeight(p.ex, p.ez);
    return record;
  }
  const wall = b.type.startsWith('wall');
  const city = b.prop && isCityBuildingProp(b.type);
  const scale = b.world
    ? 1
    : b.prop
      ? (city ? 1.2 : 1) * b.scale
      : b.unit
        ? getUnitVisualScale(b.type)
        : source.nativeScale || wall
          ? 1
          : 1.2;
  const height =
    b.prop || b.unit || b.world
      ? scale * (city ? 1.18 : 1)
      : (0.14 + 0.86 * b.buildProgress) * (source.nativeScale ? 1 : wall ? 1.25 : 1.32);
  const base = Mat4.fromTRS(Mat4.create(), b.x, b.y, b.z, 0, b.yaw, 0, scale, height, scale);
  // Draw-list matrices live in a pool. Preserve the last actual pose in
  // aircraft space, without retaining the mutable draw item or dead unit.
  const inverse = b.crash
    ? Mat4.fromTRS(
        Mat4.create(),
        prior?.wx ?? b.x,
        prior?.wy ?? b.y,
        prior?.wz ?? b.z,
        0,
        prior?.yaw ?? b.yaw,
        0,
        1,
        1,
        1
      )
    : null;
  if (inverse) Mat4.invert(inverse, inverse);
  const building = !b.prop && !b.unit && !b.world;
  for (let i = 0; i < source.parts.length; i++) {
    const part = source.parts[i];
    let pose = prior?._partMats?.[i];
    if (!pose) {
      if (prior?._matsReady || ctx._shouldSkipPart(part, entity, building, sim, true)) continue;
      pose = Mat4.create();
      ctx._computePartMatrix(pose, base, part, entity, building, time, sim, source.parts);
    }
    const local = inverse ? Mat4.multiply(Mat4.create(), inverse, pose) : null;
    for (const section of meshSections(ctx, part)) {
      parts.push(
        local ? planCrashPiece(b, section, local, parts.length, reduced) : makePiece(section, pose, b, parts.length)
      );
    }
  }
  if (b.finish === FINISH.gravity) planInfall(parts, b);
  else if (!b.crash) planLandings(parts, b);
  for (const p of parts) p.ey = ctx.sampleTerrainHeight(p.ex, p.ez);
  return record;
}

function pose(p: Piece, age: number, reduced: boolean): void {
  if (p.attached && age < p.delay) {
    Mat4.multiply(p.matrix, flight, p.attached);
    const s = p.section;
    const m = p.matrix;
    p.cx = m[12] + m[0] * s.x + m[4] * s.y + m[8] * s.z;
    p.cy = m[13] + m[1] * s.x + m[5] * s.y + m[9] * s.z;
    p.cz = m[14] + m[2] * s.x + m[6] * s.y + m[10] * s.z;
    p.progress = 0;
    p.heat = (0.34 * age) / p.delay;
    return;
  }
  const t = clamp((age - p.delay) / (p.landing - p.delay), 0, 1);
  p.progress = t;
  const grounded = Math.max(0, age - p.landing);
  const anchored = p.section.anchored && !p.burn && !p.unit;
  const melt = p.finish === FINISH.prism;
  p.heat = p.attached ? 0.34 + 0.66 * t : p.section.pad ? 0 : clamp(age / (p.unit ? 1.04 : 1.73), 0, 1);
  const lift = 4 * t * (1 - t) * p.arc * (reduced ? 0.45 : 1);
  const bounce = anchored || reduced || melt ? 0 : Math.sin(Math.min(1, grounded * 4.6) * Math.PI) * 0.27;
  const fall = anchored ? t * t : t;
  const sink = clamp(grounded / (p.unit ? 0.41 : 0.68), 0, 1);
  p.cx = lerp(p.x, p.ex, fall);
  p.cz = lerp(p.z, p.ez, fall);
  p.cy = lerp(p.y, p.ey, fall) + lift + bounce - sink * sink * 1.35;
  const angle = p.section.pad && !p.attached ? 0 : (t + bounce * 0.17) * p.spin * (reduced ? 0.24 : 1);
  const scale = Math.max(0.001, (1 - sink * sink) * (anchored ? 1 : 1 - 0.18 * t));
  Mat4.fromTRS(
    twist,
    p.cx,
    p.cy,
    p.cz,
    angle * Math.sin(p.seed),
    angle * 0.47,
    angle * Math.cos(p.seed),
    scale,
    scale,
    scale
  );
  // Collapse along world up. Reuse the deformed matrix in the shadow pass.
  if (melt) {
    const flatten = 1 - (p.burn ? 0.53 : 0.94) * t * t * (3 - 2 * t);
    twist[1] *= flatten;
    twist[5] *= flatten;
    twist[9] *= flatten;
  }
  Mat4.multiply(p.matrix, twist, p.rest);
}

export function prepareBreakups(
  ctx: RendererContext,
  sim: RenderSimulationLike | null | undefined,
  previous: RenderableItem[],
  time: number,
  alpha: number,
  bounds: CullBounds | null,
  reduced: boolean
): Map<number, Collapse> | undefined {
  let state = states.get(ctx);
  if (!sim?.structuralBreakups?.length) {
    if (state) {
      state.active.clear();
      state.live.length = 0;
    }
    return;
  }
  if (!state) {
    state = { active: new Map(), live: [], time, frame: 0 };
    states.set(ctx, state);
  }
  state.live.length = 0;
  const hole = holeOf(ctx);
  const dt = clamp(time - state.time, 0, 0.05);
  state.time = time;
  state.frame++;
  for (const b of sim.structuralBreakups) {
    const pad = b.span * 2 + (b.finish === FINISH.gravity ? 30 : b.crash ? 16 : 9);
    if (
      bounds &&
      (b.x < bounds.minX - pad || b.x > bounds.maxX + pad || b.z < bounds.minZ - pad || b.z > bounds.maxZ + pad)
    )
      continue;
    if (!ctx._isWorldVisible(sim, b.x, b.z)) continue;
    if (b.concealed && !ctx.ignoreFog && !ctx._isFriendlyTeam(sim, b.team)) continue;
    const key = b.prop ? -1 - b.id : b.id;
    let entry = state.active.get(key);
    if (!entry || entry.startedAt !== b.startedAt || entry.entity.type !== b.type) {
      entry = capture(ctx, sim, b, time, previous, reduced);
      state.active.set(key, entry);
    }
    entry.frame = state.frame;
    const age = (sim.time ?? b.startedAt) - b.startedAt + alpha * SIM_DT;
    entry.age = sim.gameOver ? Math.max(age, entry.age + dt) : Math.max(0, age);
    if (b.crash) {
      // Guest interpolation can lead or lag the host. The impact event
      // owns the transition from attached hull to scattered fragments.
      if (!sim.gameOver) {
        entry.age = b.nextImpact ? Math.max(entry.age, b.crash.at) : Math.min(entry.age, b.crash.at);
      }
      crashFrame(flight, b, entry.age, reduced);
    }
    for (const p of entry.parts) {
      p.visible = false;
      if (entry.age >= p.landing + (p.unit ? 0.41 : 0.68) || (!b.crash && entry.age >= breakupSeconds(b))) continue;
      if (b.finish !== FINISH.gravity) pose(p, entry.age, reduced);
      else if (!poseInfall(p, entry.age, hole, reduced)) continue;
      if (!ctx._isWorldVisible(sim, p.cx, p.cz)) continue;
      p.visible = true;
      if (p.burn && entry.age >= p.delay && entry.age < p.landing) {
        p.style = b.prop || b.world ? 0 : teamBlastStyle(sim, b.team);
        state.live.push(p);
      }
    }
  }
  for (const [id, entry] of state.active) if (entry.frame !== state.frame) state.active.delete(id);
  return state.active;
}

export function drawBurningSections(
  ctx: RendererContext,
  camera: CameraLike,
  sim: RenderSimulationLike | null | undefined,
  reduced: boolean
): void {
  const state = states.get(ctx);
  if (!state?.active.size) return;
  for (const c of state.active.values()) {
    const b = c.entity;
    const age = c.age;
    if (b.crash) {
      drawCrashTrail(ctx, camera, sim, b, age, reduced);
      continue;
    }
    if (b.finish !== FINISH.prism || age <= 0.04 || age >= 1.78) continue;
    const r = b.span * (0.48 + Math.min(1, age * 1.55) * 0.94);
    const opacity = Math.min(1, age * 3, (1.78 - age) * 2.5);
    const y = ctx.sampleTerrainHeight(b.x, b.z) + 0.16;
    pushAlignedGroundQuad(ctx, b.x, y, b.z, r, r, ember, 0, opacity, 76, 0, age, b.id * 0.42);
  }
  for (const p of state.live) {
    const t = p.progress;
    const dur = p.landing - p.delay;
    const back = Math.max(0, t - 0.16 / dur);
    const x = lerp(p.x, p.ex, back),
      z = lerp(p.z, p.ez, back);
    const y = lerp(p.y, p.ey, back) + 4 * back * (1 - back) * p.arc;
    const r = p.burn;
    const { shape, flame } = blastStyle(p.style);
    if (!reduced && ctx._isWorldVisible(sim, x, z)) {
      ctx._pushTaperedBeam(
        x,
        y,
        z,
        p.cx,
        p.cy,
        p.cz,
        r * 0.38,
        r * 0.72,
        camera,
        flame,
        0,
        1,
        COMBAT_FX.fire,
        0,
        p.seed + t * 1.65
      );
      ctx._pushBillboardQuad(
        x,
        y + 0.24,
        z,
        r,
        r,
        camera,
        smoke,
        r * 0.8,
        1,
        BLAST_MODE.puff,
        0,
        0.25 + 0.6 * t,
        p.seed
      );
    }
    ctx._pushBillboardQuad(
      p.cx,
      p.cy + 0.34 * r,
      p.cz,
      r * 0.86,
      r * 1.15,
      camera,
      flame,
      shape * 64 + r * 0.8,
      1,
      BLAST_MODE.billow,
      0,
      0.3 + 0.13 * t,
      p.seed
    );
  }
}
