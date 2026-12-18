import { destroyMesh } from '../../gl.js';
import { clamp } from '../../math.js';
import type { RenderSimulationLike } from '../programsAndBuffers.js';
import { waterWind } from '../shoreline.js';
import { storyCast } from './roles.js';

/** Stage coordinates, yaw in degrees. A wave crosses from local -Z to +Z
 * as progress advances from 0 to 1. Both endpoints are ordinary water. */
export type StoryWater = {
  x: number;
  y: number;
  z: number;
  width: number;
  depth: number;
  yaw: number;
  wave: number;
  drop?: number;
};

function crestAmplitude(progress: number, width: number, depth: number) {
  const envelope = clamp(Math.min(progress, 1 - progress) * 16, 0, 1);
  return Math.min(1.7, width * 0.15, depth * 0.046) * envelope * envelope * (3 - 2 * envelope);
}

function crestRadius(depth: number) {
  return Math.min(1.9, depth * 0.048);
}

/** Sample the same travelling crest as the water vertices for floating props. */
export function storyCrestHeight(progress: number, localZ: number, width: number, depth: number) {
  if (depth <= 0 || width <= 0) return 0;
  const d = (localZ - (progress - 0.5) * depth) / crestRadius(depth);
  return crestAmplitude(progress, width, depth) * Math.exp(-d * d);
}

// One reusable row for all basins. Instance it along local Z, leaving
// animated heights, dimensions and moving shorelines entirely on the GPU.
const MAX_CELLS = 192;

function createRow(gl: WebGL2RenderingContext) {
  const coords = new Uint16Array((MAX_CELLS + 1) * 4);
  for (let x = 0; x <= MAX_CELLS; x++) {
    coords[x * 4] = coords[x * 4 + 2] = x;
    coords[x * 4 + 3] = 1;
  }
  const vao = gl.createVertexArray();
  const vbo = gl.createBuffer();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.bufferData(gl.ARRAY_BUFFER, coords, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.UNSIGNED_SHORT, false, 0, 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, null);
  gl.bindVertexArray(null);
  return { gl, vao, vbo };
}

type WaterStage = {
  areas: readonly StoryWater[];
  origin: readonly number[];
  row?: ReturnType<typeof createRow>;
};
const stages = new WeakMap<object, WaterStage>();

export function releaseStoryWater(renderer: object, freeGpu = true) {
  const row = stages.get(renderer)?.row;
  if (row && freeGpu) destroyMesh(row.gl, row);
  stages.delete(renderer);
}

export function setStoryWater(renderer: object, areas: readonly StoryWater[], origin: readonly number[]): void {
  if (!areas.length) return releaseStoryWater(renderer);
  const stage = stages.get(renderer);
  if (!stage) stages.set(renderer, { areas, origin });
  else {
    stage.areas = areas;
    stage.origin = origin;
  }
}

// Even an interrupted cut cannot submit water to the underlying match.
export function activeStoryWater(renderer: object | null, sim: RenderSimulationLike) {
  const stage = renderer && stages.get(renderer);
  return stage && storyCast(sim) ? stage : undefined;
}

// Only tint a lens inside a flooded volume. A low angle outside a
// raised pool or on the shore must retain the usual story lighting.
export function submergedLens(renderer: object, sim: RenderSimulationLike, eye: ArrayLike<number>) {
  const stage = activeStoryWater(renderer, sim);
  if (!stage) return false;
  for (const water of stage.areas) {
    if (eye[1] >= stage.origin[1] + water.y) continue;
    const dx = eye[0] - stage.origin[0] - water.x,
      dz = eye[2] - stage.origin[2] - water.z;
    const a = (water.yaw * Math.PI) / 180,
      c = Math.cos(a),
      s = Math.sin(a);
    if (Math.abs(dx * c - dz * s) < water.width * 0.5 && Math.abs(dx * s + dz * c) < water.depth * 0.5) return true;
  }
  return false;
}

/** Called inside the ordinary BIOME.WATER pass with its lighting and depth state. */
export function drawStoryWater(
  stage: WaterStage,
  gl: WebGL2RenderingContext,
  uniforms: Record<string, WebGLUniformLocation | null>,
  seed: number,
  stats?: { drawCalls: number; triangles: number }
) {
  const { origin } = stage;
  const row = (stage.row ??= createRow(gl));
  const wind = waterWind(seed);
  gl.bindVertexArray(row.vao);
  for (const { x, y, z, width, depth, yaw, wave, drop = 0 } of stage.areas) {
    if (width <= 0 || depth <= 0) continue;
    const angle = (yaw * Math.PI) / 180;
    const activeWave = wave > 0 || drop > 0;
    const nx = clamp(Math.ceil(width * (activeWave ? 6 : 2)), activeWave ? 48 : 8, MAX_CELLS);
    const nz = clamp(Math.ceil(depth * (activeWave ? 4 : 2)), activeWave ? 96 : 8, MAX_CELLS);
    gl.uniform4f(uniforms.uStoryGrid, width, depth, nx, nz);
    gl.uniform4f(uniforms.uStoryCenter, origin[0] + x, origin[1] + y, origin[2] + z, y);
    gl.uniform4f(uniforms.uStoryFlow, Math.sin(angle), Math.cos(angle), wind.x, wind.z);
    gl.uniform4f(
      uniforms.uStoryPulse,
      (wave - 0.5) * depth,
      crestAmplitude(wave, width, depth),
      1 / crestRadius(depth),
      drop
    );
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, (nx + 1) * 2, nz);
    if (stats) {
      stats.drawCalls++;
      stats.triangles += nx * nz * 2;
    }
  }
  // The program is shared with the field and can survive many map changes.
  gl.uniform4f(uniforms.uStoryGrid, 0, 0, 0, 0);
}
