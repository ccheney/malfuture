/** The ion storm as one body of cloud: a turning ring of thunderheads over the middle of the storm, and a
 * thunderhead over every strike the viewer has just seen. The shader marches it, lightning shines out of it, and
 * the drawn bolts leave it. */
import type { ActiveDisasterState, LightningBolt } from '../../game/disasterSystem.js';
import { SIM_DT } from '../../game/config.js';
import { bindSampler } from '../gl.js';
import { clamp, lerp, projectToScreen, smoothstep } from '../math.js';
import type { Point } from './cataclysmMeshes.js';
import { createSmokeNoise3DTexture } from './fogSmoke3D.js';
import type { CameraLike, RendererContext, RenderHoverWorld, RenderSimulationLike } from './programsAndBuffers.js';

export interface StormHead extends Point {
  id: number;
  /** Seconds since its bolt. */
  age: number;
}

export interface StormView {
  id: number | null;
  /** 0 is clear sky, 1 the full storm. */
  strength: number;
  clock: number;
  turn: number;
  x: number;
  z: number;
  /** Height of the cloud base. */
  base: number;
  heads: StormHead[];
  /** Lightning inside the clouds: place and light of each. */
  cells: Float32Array;
  /** The clouds part here, around the pointer. */
  gap: Point & { open: number };
  still: boolean;
}

export const STORM_REACH = 46;
/** Clouds hang above the streets and below the crowns of the tallest towers. */
const CLOUD_BASE = 12;
const GATHER = 2.6;
const CLEAR_UP = 3.6;
/** Seconds a thunderhead outlives its bolt. */
export const HEAD_LIFE = 2.6;
export const HEADS = 4;
/** From the struck roof up to the base of its cloud. */
export const HEAD_HEIGHT = 14;
export const FLICKERS = 5;
export const CELLS = 8;
/** Radius of the gap around the pointer. */
const GAP = 13;
/** Radians per second. */
const TURN_RATE = 0.045;
/** As in the shader: how far the arms wind around the eye. */
const WIND = 5.2;
const headData = new Float32Array(HEADS * 4);
const gapData = new Float32Array(4);
const NO_CELLS = new Float32Array(CELLS * 4);
const views = new WeakMap<object, StormView>();

const part = (v: number) => v - Math.floor(v);
const hash = (i: number) => part(Math.sin(i * 91.7 + 4.1) * 27183.6133);

export function stormOf(ctx: object | null | undefined): StormView | null {
  return (ctx && views.get(ctx)) || null;
}

/** How much of a strike's own thunderhead is there. It swells with the flash and drifts apart. */
export function headStrength(age: number): number {
  return (0.35 + 0.65 * smoothstep(0, 0.16, age)) * (1 - smoothstep(0.7, HEAD_LIFE, age)) * 0.86;
}

/** Two strokes in quick succession, then the afterglow. */
function stroke(age: number): number {
  return age < 0 ? 0 : Math.exp(-age * 9) + (age > 0.17 ? 0.75 * Math.exp((0.17 - age) * 6) : 0);
}

interface StormSim {
  disasters?: { activeDisaster?: ActiveDisasterState | null; lightningBolts?: LightningBolt[] } | null;
  fog?: { isWorldVisible?(x: number, z: number): boolean } | null;
}

/** Call once per frame, ahead of everything that asks for the view. */
export function updateStorm(
  ctx: RendererContext,
  sim: RenderSimulationLike | null | undefined,
  dt: number,
  alpha: number,
  still: boolean,
  pointer?: RenderHoverWorld | null
): void {
  const { disasters, fog } = (sim ?? {}) as StormSim;
  const event = disasters?.activeDisaster?.type === 'ion_storm' ? disasters.activeDisaster : null;
  const last = views.get(ctx);
  const same = Boolean(event && last?.id === event.id);
  const heads = last?.heads ?? [];
  for (const head of heads) head.age += dt;
  while (heads.length && heads[0].age >= HEAD_LIFE) heads.shift();
  for (const bolt of disasters?.lightningBolts ?? []) {
    if (heads.some((head) => head.id === bolt.id)) continue;
    if (!ctx.ignoreFog && fog?.isWorldVisible && !fog.isWorldVisible(bolt.x, bolt.z)) continue;
    heads.push({ id: bolt.id, x: bolt.x, y: bolt.y + HEAD_HEIGHT, z: bolt.z, age: bolt.maxLife - bolt.life });
    if (heads.length > HEADS) heads.shift();
  }
  if (!event && !heads.length) {
    views.delete(ctx);
    return;
  }

  let strength = 0;
  let clock = (last?.clock ?? 0) + dt;
  let { x, z, base } = last ?? { x: 0, z: 0, base: 0 };
  if (event) {
    const left = event.timeLeft - alpha * SIM_DT;
    const target = event.duration - left;
    // A guest hears of the event a few times each second. Run on, and lean toward each report.
    if (!same || Math.abs(target - clock) > 1.5) clock = target;
    else clock += (target - clock) * (1 - Math.exp(-4 * dt));
    strength = smoothstep(0, GATHER, clock) * smoothstep(0, CLEAR_UP, event.duration - clock);
    x = event.wx;
    z = event.wz;
    if (!same) base = CLOUD_BASE + ctx.sampleTerrainHeight(x, z);
  }
  const view: StormView = {
    id: event?.id ?? null,
    strength,
    clock,
    turn: still ? 0 : clock * TURN_RATE,
    x,
    z,
    base,
    heads,
    cells: last?.cells ?? new Float32Array(CELLS * 4),
    gap: partClouds(ctx, last?.gap, pointer, dt),
    still,
  };
  lightCells(view);
  views.set(ctx, view);
}

/** Wherever the player points, the clouds draw back and show the ground. */
function partClouds(
  ctx: RendererContext,
  last: StormView['gap'] | undefined,
  pointer: RenderHoverWorld | null | undefined,
  dt: number
): StormView['gap'] {
  const gap = last ?? { x: 0, y: 0, z: 0, open: 0 };
  const x = pointer?.wx ?? pointer?.x,
    z = pointer?.wz ?? pointer?.z;
  const on = x !== undefined && z !== undefined && pointer?.active !== false;
  if (on) {
    const follow = gap.open < 0.02 ? 1 : 1 - Math.exp(-12 * dt);
    gap.x = lerp(gap.x, x, follow);
    gap.z = lerp(gap.z, z, follow);
    gap.y = ctx.sampleTerrainHeight(gap.x, gap.z);
  }
  gap.open = lerp(gap.open, on ? 1 : 0, 1 - Math.exp(-5 * dt));
  return gap;
}

/** Middle of the gap on the picture, its radius in picture heights, and how open it is. */
export function gapOnScreen(gap: StormView['gap'], camera: CameraLike, out: Float32Array): Float32Array {
  const at = projectToScreen(gap.x, gap.y, gap.z, camera.viewProj, 1, 1);
  const eye = camera.eye;
  if (!at || !eye || !camera.proj || gap.open < 0.01) return out.fill(0);
  out[0] = at.x;
  out[1] = 1 - at.y;
  out[2] = (0.5 * GAP * camera.proj[5]) / Math.hypot(gap.x - eye[0], gap.y - eye[1], gap.z - eye[2]);
  out[3] = gap.open;
  return out;
}

/** Flickers wander along the arms, and every strike lights its own cloud. */
function lightCells(view: StormView): void {
  const { cells, clock, heads, still } = view;
  cells.fill(0);
  for (let i = 0; i < FLICKERS; i++) {
    const period = 1.5 + 0.37 * i;
    const beat = clock / period + i * 0.31;
    const turnNo = still ? 0 : Math.floor(beat);
    const share = lerp(0.36, 0.8, hash(turnNo * 5 + i));
    const angle = view.turn - WIND * share + (i % 2) * Math.PI;
    cells[i * 4] = view.x + Math.cos(angle) * share * STORM_REACH;
    cells[i * 4 + 1] = view.base + 3 + 4 * hash(turnNo * 3 + i * 7);
    cells[i * 4 + 2] = view.z + Math.sin(angle) * share * STORM_REACH;
    cells[i * 4 + 3] = view.strength * (still ? 0.4 : 0.2 + 1.2 * stroke(part(beat) * period));
  }
  const first = Math.max(0, heads.length - (CELLS - FLICKERS));
  for (let i = first; i < heads.length; i++) {
    const at = (FLICKERS + i - first) * 4;
    const head = heads[i];
    cells[at] = head.x;
    cells[at + 1] = head.y + 3.5;
    cells[at + 2] = head.z;
    cells[at + 3] = still ? 0.5 * headStrength(head.age) : 1.7 * stroke(head.age);
  }
}

/** Steps of the march, by picture quality and by how hard the frame rate is struggling. */
export function stormSteps(ctx: Pick<RendererContext, 'graphics' | 'perfRelief'>): number {
  const relief = clamp(ctx.perfRelief?.level ?? 0, 0, 4);
  return Math.max(12, (ctx.graphics?.quality === 'low' ? 18 : 28) - relief * 4);
}

/** Paint the clouds over the finished picture and the marks on the ground, below outlines, bars and bolts. */
export function drawStorm(ctx: RendererContext, camera: CameraLike | null | undefined, time: number): void {
  const view = stormOf(ctx);
  if (view) paint(ctx, camera, time, view);
}

/** Run the pass once on a clear sky, so the first storm of a match meets a compiled shader. */
export function warmStorm(ctx: RendererContext, camera: CameraLike): void {
  paint(ctx, camera, 0, null);
}

function paint(ctx: RendererContext, camera: CameraLike | null | undefined, time: number, view: StormView | null) {
  const { gl, gbuffer } = ctx;
  const program = ctx.programs.ionStorm;
  const proj = camera?.proj;
  if (!program || !gbuffer?.rt1 || !proj || !ctx.quad) return;
  ctx.smokeNoise3D ??= createSmokeNoise3DTexture(gl);
  if (!ctx.smokeNoise3D) return;
  gl.useProgram(program);
  if (!program._hasCommonLightingUbo || !ctx._syncCommonLightingUbo?.(camera, time)) return;

  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.viewport(0, 0, ctx.width, ctx.height);
  gl.disable(gl.DEPTH_TEST);
  gl.depthMask(false);
  gl.disable(gl.CULL_FACE);
  gl.enable(gl.BLEND);
  gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);

  const u = program._uniforms;
  bindSampler(gl, program, 0, 'uColorTex', gbuffer.rt0);
  bindSampler(gl, program, 1, 'uNormalDepthIdTex', gbuffer.rt1);
  bindSampler(gl, program, 5, 'uFogTex', ctx.fogTex ?? gbuffer.rt2);
  bindSampler(gl, program, 7, 'uSmokeNoise3D', ctx.smokeNoise3D, gl.TEXTURE_3D);
  headData.fill(0);
  view?.heads.forEach((head, i) => headData.set([head.x, head.y, head.z, headStrength(head.age)], i * 4));
  gl.uniform2f(u.uViewRay, 1 / proj[0], 1 / proj[5]);
  gl.uniform4f(u.uStorm, view?.x ?? 0, view?.z ?? 0, view?.base ?? 0, STORM_REACH);
  gl.uniform4f(
    u.uStormState,
    view?.strength ?? 0,
    view && !view.still ? view.clock : 0,
    view?.turn ?? 0,
    stormSteps(ctx)
  );
  gl.uniform4fv(u.uStormHeads, headData);
  gl.uniform4fv(u.uStormCells, view?.cells ?? NO_CELLS);
  gl.uniform4fv(u.uStormGap, view ? gapOnScreen(view.gap, camera, gapData) : gapData.fill(0));
  gl.bindVertexArray(ctx.quad.vao);
  gl.drawArrays(gl.TRIANGLES, 0, 6);
  ctx._stats.drawCalls++;
  ctx._stats.triangles += 2;
  gl.bindVertexArray(null);
  gl.disable(gl.BLEND);
  gl.depthMask(true);
  gl.enable(gl.CULL_FACE);
}
