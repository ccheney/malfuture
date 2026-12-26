import { isSolarpunkMap } from '../../assets/palette.js';
import { drawHomeworld, prepareHomeworld } from './homeworld.js';
import { pentadLiftPose } from './pentadLift.js';
import { plateReach } from './fractureOutline.js';
import { addOrbitalIslands, type OrbitSpan } from './orbitalIslands.js';
import { BIOME, hash2D, valueNoise2D } from '../../game/map/constants.js';
import { destroyMesh, uploadMesh, VERTEX_STRIDE_FLOATS } from '../gl.js';
import { TILE_SIZE } from '../math.js';
import { MeshBuilder, type MeshBuildOpts } from '../meshBuilder.js';
import { ClipPlanes } from './propCulling.js';
import type { RenderMapLike, RendererContext } from './programsAndBuffers.js';

type Point = [number, number, number];
type Place = (along: number, out: number, depth: number) => Point;
const CHUNK = 8;
const SEAM_FLOATS = 3 * 6 * VERTEX_STRIDE_FLOATS;
// Negative flags are confined to the cut edge. They bypass terrain decals,
// lights, placement, influence and any entity-dependent shading.
const stone = (color: Point, shade = 1): MeshBuildOpts => ({
  color: [color[0] * shade, color[1] * shade, color[2] * shade],
  emissive: -1,
});
const solid = (color: Point, lamp = false): MeshBuildOpts => ({ color, emissive: -2, specHatch: lamp ? 1 : 0 });
const slate: Point = [0.238, 0.219, 0.27];
const basalt: Point = [0.155, 0.158, 0.225];
const metal = solid([0.177, 0.22, 0.267]);
const rail = solid([0.38, 0.414, 0.45]);
const dark = solid([0.06, 0.073, 0.107]);

// Clockwise around the rim, from the NW corner. A station belongs to the
// first corner of the corresponding outer tile, in terrain mesh order.
function station(size: number, k: number) {
  const side = Math.floor(k / size),
    i = k % size;
  const dx = side === 0 ? 1 : side === 2 ? -1 : 0;
  const dz = side === 1 ? 1 : side === 3 ? -1 : 0;
  const x = (side === 1 || side === 2 ? size : 0) + i * dx;
  const z = (side === 2 || side === 3 ? size : 0) + i * dz;
  const tile = x - Number(side === 1 || side === 2) + size * (z - Number(side === 2 || side === 3));
  return { x, z, dx, dz, i, tile, offset: (4 * tile + side) * VERTEX_STRIDE_FLOATS };
}

function crag(
  m: MeshBuilder,
  place: Place,
  along: number,
  out: number,
  depth: number,
  w: number,
  h: number,
  r: number,
  loose = false
) {
  const anchor = place(along, out, depth);
  const peak = place(along + w * 0.17, out - w * 0.12, depth - h * 0.24);
  const shear = (r - 0.5) * w * 1.23;
  const tip = place(along + shear, out + w * (0.27 - r * 0.64), depth + h);
  const ring: Point[] = [],
    cut: Point[] = [];
  for (let j = 0; j < 5; j++) {
    const a = j * 1.256637 + r * 6.28;
    const fracture = (r * 4 + j * 0.27) % 1;
    const dx = Math.sin(a) * w,
      dz = Math.cos(a) * w * 0.73;
    ring.push(place(along + dx, out + dz, depth + h * fracture * 0.31));
    const width = 0.51 + 0.33 * r;
    cut.push(
      place(along + dx * width + shear * 0.73, out + dz * width, depth + h * (0.46 + 0.29 * r + 0.16 * fracture))
    );
  }
  const upper = stone(slate, 1.04 + r * 0.57),
    lower = stone(basalt, 1.01 + r * 0.43),
    body = stone(slate, 0.84 + r * 0.35);
  if (loose) {
    // A common pivot for every face of the same drifting chip.
    for (const opts of [upper, lower]) {
      opts.emissive = -3;
      opts.specHatch = anchor[0];
      opts.factionMask = anchor[2];
    }
  }
  for (let j = 0; j < 5; j++) {
    const a = ring[j],
      b = ring[(j + 1) % 5];
    const normal: Point = [a[0] + b[0] - 2 * anchor[0], 0, a[2] + b[2] - 2 * anchor[2]];
    m.addTriangle(a, b, peak, null, null, null, upper, normal);
    if (!loose && r > 0.23) {
      const foot = cut[j],
        next = cut[(j + 1) % 5];
      m.addQuad(a, b, next, foot, body, normal);
      m.addTriangle(foot, tip, next, null, null, null, lower, normal);
    } else m.addTriangle(a, tip, b, null, null, null, lower, normal);
  }
}

// Sporadic exposed sections of a buried maintenance tunnel. Short broken
// cable runs hang clear of the rock instead of being painted on the face.
function gallery(m: MeshBuilder, place: Place, alongX: boolean, r: number) {
  const lamp = solid(r < 0.5 ? [1, 0.46, 0.085] : [0.14, 0.82, 0.97], true);
  const plate = (u: number, out: number, y: number, w: number, d: number, h: number, material: MeshBuildOpts) => {
    const [x, py, z] = place(u, out, y);
    m.addBox(x, py, z, alongX ? w : d, h, alongX ? d : w, material);
  };
  const length = 4.3 + r * 4.4;
  plate(0, 0.58, 3.68, length, 2.72, 2.06, metal);
  plate(0, 1.93, 3.7, length - 0.45, 0.15, 1.46, dark);
  for (const depth of [2.69, 4.69]) plate(0, 1.77, depth, length + 0.32, 0.8, 0.255, rail);
  for (let j = 0; j <= 4; j++) {
    const u = length * (j / 4 - 0.5);
    plate(u, 2.01, 3.63, 0.22, 0.61, 2.26, metal);
    if (j === 4) break;
    plate(u + length * 0.125, 2.04, 3.25, length * 0.17, 0.11, 0.24, j === 1 ? rail : lamp);
  }
  plate(-1, 1.74, 5.07, 1.74, 0.9, 0.74, metal);
  if (r < 0.54) {
    plate(1.41, 2.1, 4.04, 0.87, 0.18, 0.52, metal);
    plate(1.41, 2.23, 4.04, 0.67, 0.1, 0.17, lamp);
  } else {
    plate(1.67, 1.54, 4.9, 2.41, 1.19, 1.52, metal);
    for (let i = 0; i < 3; i++) plate(1.67, 2.16, 4.99 + i * 0.24, 1.98, 0.22, 0.14, rail);
  }
  m.addPipe(
    [
      place(-1.47, 2.03, 5.22),
      place(-1.37, 2.42, 7.3),
      place(-0.48, 2.81, 8.2 + r),
      place(1.73, 2.64, 7.9),
      place(2.41, 1.45, 4.7),
    ],
    0.127,
    5,
    dark
  );
  m.addPipe([place(-0.71, 2.1, 5.2), place(-0.81, 2.43, 7.35), place(-0.3, 2.45, 9.25 + r)], 0.086, 4, rail);
  const warning = solid([1, 0.27, 0.04], true);
  plate(-0.3, 2.45, 9.12 + r, 0.39, 0.39, 0.46, metal);
  plate(-0.3, 2.45, 9.43 + r, 0.32, 0.32, 0.29, warning);
  if (r > 0.55) {
    plate(1.66, 1.26, 6.52, 0.67, 1.87, 1.85, dark);
    for (let j = 0; j < 3; j++) plate(1.66, 2.25, 6.02 + j * 0.44, 0.51, 0.18, 0.21, warning);
  }
}

function roots(m: MeshBuilder, place: Place, r: number) {
  const bark = solid([0.345, 0.208, 0.126]);
  const knot = place(0.36, 1.87, 2.3);
  m.addPipe(
    [
      place(-0.35, 0.23, 0.78),
      place(-0.23, 1.31, 1.14),
      knot,
      place(0.18, 2.28, 3.14 + r),
      place(-0.7, 2.36, 4.13 + r),
    ],
    0.106,
    4,
    bark
  );
  m.addPipe([knot, place(1.02, 2.09, 2.73), place(1.35, 2.13, 4 + r), place(1.16, 2.37, 4.98 + r)], 0.063, 3, bark);
  m.addPipe(
    [place(-0.7, 2.36, 4.13 + r), place(-0.97, 2.47, 5.51 + r), place(-0.69, 2.32, 6.2 + r * 2)],
    0.05,
    3,
    bark
  );
}

type Range = OrbitSpan;

// The upper ring follows the live terrain exactly. The lower rings taper
// about the map centre, so adjacent sides always meet at a shared corner.
export function buildWorldRim(map: RenderMapLike, size: number, terrain: Float32Array | null, pigment: Point) {
  const seed = map.seed ?? 0,
    n = 4 * size,
    centre = size * TILE_SIZE * 0.5;
  const m = new MeshBuilder(),
    ranges: Range[] = [];
  const stations = Array.from({ length: n }, (_, k) => station(size, k));
  const heights = new Float32Array(n);
  const source = new Uint32Array(n);
  const starts = new Uint32Array(n);
  const bottom: Point = [centre, -27, centre];
  const rows = stations.map(({ x, z, dx, dz, i, offset }, k) => {
    const wx = x * TILE_SIZE,
      wz = z * TILE_SIZE;
    const y = terrain?.[offset + 1] ?? map.cornerHeights?.[x + z * (size + 1)] ?? 0;
    heights[k] = y;
    source[k] = offset + 1;
    const a = hash2D(k, 2, seed),
      b = hash2D(k, 11, seed),
      c = hash2D(k, 19, seed);
    const mass = valueNoise2D(wx * 0.083, wz * 0.083, seed + 390);
    const broken = valueNoise2D(wx * 0.19, wz * 0.19, seed + 337);
    const lip = plateReach(Math.floor(k / size), i / size, 2 * centre);
    const inset = (reach: number, drop: number, slide: number): Point => {
      const u = i ? slide : 0;
      const offset = lip * Math.min(1, drop / 0.78);
      return [
        wx + reach * (wx / centre - 1) + u * dx + offset * dz,
        y - drop - 0.126 * offset,
        wz + reach * (wz / centre - 1) + u * dz - offset * dx,
      ];
    };
    const shelf = mass * 1.14 + a * 0.6;
    return [
      [wx, y, wz] as Point,
      inset(0.15 + 0.51 * b, 0.22 + c * 0.37, 0),
      inset(0.23 + 0.49 * a, 0.92 + 0.58 * b, 0.27 - c * 0.47),
      inset(0.46 + shelf, 1.62 + mass * 0.68 + c * 0.93, 0.64 - a * 1.14),
      inset(0.04 + shelf, 3.1 + mass * 1.26 + b * 0.94, 0.49 - c * 0.85),
      inset(0.63 * broken + 0.27 * b, 4.7 + mass * 2.38 + c * 1.27, 0.68 - a * 1.27),
      inset(-0.3 - 1.44 * b, 5.98 + mass * 3.58 + broken * 2.52, 0.64 - b * 1.21),
      inset(-2.84 - 2.05 * a, 7.23 + mass * 4.72 + broken * 3.78, 0),
    ];
  });
  for (let k = 0; k < n; k++) {
    const { x, z, dx, dz, i, tile } = stations[k];
    const a = rows[k],
      b = rows[(k + 1) % n];
    if (i % CHUNK === 0) {
      const half = Math.min(size - i, CHUNK) * 0.5;
      ranges.push({
        x: (x + half * dx) * TILE_SIZE,
        z: (z + half * dz) * TILE_SIZE,
        radius: 51,
        first: m.triangleCount * 3,
        end: 0,
      });
    }
    const random = (j: number) => hash2D(k, j, seed);
    const r = random(17),
      s = random(67);
    const crust = stone(pigment, 0.76 + r * 0.37),
      soil = stone(pigment, 0.51 + s * 0.31);
    const layers = [
      crust,
      soil,
      stone(pigment, 0.67 + s * 0.34),
      stone(slate, 1.04 + r * 0.45),
      stone(slate, 0.9 + s * 0.39),
      stone(basalt, 1.31 - r * 0.29),
      stone(basalt, 0.76 + r * 0.23),
    ];
    starts[k] = m.vertexCount * VERTEX_STRIDE_FLOATS;
    for (let j = 0; j < layers.length; j++) {
      if (j >= 3) m.addQuad(a[j], b[j], b[j + 1], a[j + 1], layers[j]);
      else {
        // The deformable seam below is patched as six independent corners per row.
        m.addTriangle(a[j], b[j], b[j + 1], null, null, null, layers[j]);
        m.addTriangle(a[j], b[j + 1], a[j + 1], null, null, null, layers[j]);
      }
    }
    m.addTriangle(a[7], b[7], bottom, null, null, null, layers[6]);

    const shelf = plateReach(Math.floor(k / size), (i + 0.5) / size, 2 * centre);
    const place: Place = (along, out, depth) => [
      x * TILE_SIZE + dx * along + dz * (out + shelf),
      heights[k] - depth - shelf * 0.126,
      z * TILE_SIZE + dz * along - dx * (out + shelf),
    ];
    if (r > 0.62) {
      const big = s > 0.61;
      crag(
        m,
        place,
        0,
        0.46,
        big ? 5.45 : 4.65,
        big ? 2.13 + s : 1.17 + s,
        big ? 5 + s * 4.7 : 3 + s * 3.6,
        random(81)
      );
      if (big) crag(m, place, -1.3, 1.39, 4.92, 1.03, 3 + s * 4, random(93));
    }
    if (s < 0.117) {
      crag(m, place, 0, 1 + random(82) * 4.7, 13 + r * 6, 0.46 + 0.79 * r, 0.87 + r * 1.42, random(84), true);
      if (s < 0.05) crag(m, place, -1, 2.16, 17 + r * 3, 0.27, 0.77, random(86), true);
    }
    if (i > 2 && i < size - 3 && i % 21 === 3 + Math.floor(hash2D(k - (i % 21), 331, seed) * 11)) {
      gallery(m, place, dx !== 0, r);
    } else if (random(41) < 0.17) roots(m, place, s);
    const biome = map.biomes?.[tile];
    if (biome === BIOME.WATER || biome === BIOME.FORD) {
      const lip = (p: Point): Point => [p[0], Math.max(p[1] + 0.12, map.waterLevel ?? -0.04), p[2]];
      m.addQuad(lip(a[0]), lip(b[0]), b[1], a[1], { emissive: -4, color: [0.08, 0.51, 0.56] });
    }
    ranges[ranges.length - 1].end = m.triangleCount * 3;
  }
  addOrbitalIslands(m, ranges, size * TILE_SIZE, seed, isSolarpunkMap(map));
  const mesh = m.build();
  const skin = new Float32Array(n * SEAM_FLOATS);
  for (let k = 0; k < n; k++) skin.set(mesh.vertices.subarray(starts[k], starts[k] + SEAM_FLOATS), k * SEAM_FLOATS);
  return { mesh, ranges, heights, source, starts, skin };
}

interface Rim {
  indexType: number;
  vao: WebGLVertexArrayObject | null;
  vbo: WebGLBuffer | null;
  ebo: WebGLBuffer | null;
  planes: ClipPlanes;
  ranges: Range[];
  heights: Float32Array;
  source: Uint32Array;
  version: number;
  starts: Uint32Array;
  skin: Float32Array;
}
const rims = new WeakMap<RendererContext, Rim>();
// Programs that have drawn. A driver builds the pipeline at the first draw, so that draw belongs to the
// first frame of the match and not to the first look over the edge.
const drawn = new WeakSet<object>();

export function releaseWorldRim(ctx: RendererContext, dispose: boolean) {
  const old = rims.get(ctx);
  if (old && dispose) destroyMesh(ctx.gl, old);
  rims.delete(ctx);
}

export function initWorldRim(ctx: RendererContext, map: RenderMapLike, pigment: Point) {
  const size = ctx.mapSize;
  if (!ctx.terrainMesh || !size || !map.cornerHeights || map.cornerHeights.length < (size + 1) ** 2) return;
  prepareHomeworld(ctx, size * TILE_SIZE, map, pigment);
  const { mesh, ranges, heights, source, starts, skin } = buildWorldRim(map, size, ctx._terrainVerts, pigment);
  const { vao, vbo, ebo, indexType } = uploadMesh(ctx.gl, mesh);
  rims.set(ctx, {
    indexType,
    vao,
    vbo,
    ebo,
    planes: new ClipPlanes(),
    ranges,
    heights,
    source,
    version: ctx._lastTerrainVersion,
    starts,
    skin,
  });
}

// The first three quads of each span form the soil cap. When a crater
// reaches an edge, follow both live corner heights and feather the drop
// into the bedrock. The untouched map and the static underside stay put.
function syncCaps(ctx: RendererContext, rim: Rim, terrain: Float32Array) {
  const { gl } = ctx;
  const { source, heights, skin, starts } = rim;
  let dirty = false;
  for (let k = 0; k < heights.length; k++) {
    const next = (k + 1) % heights.length;
    const dyA = terrain[source[k]] - heights[k],
      dyB = terrain[source[next]] - heights[next];
    if (!dyA && !dyB) continue;
    const start = k * SEAM_FLOATS;
    for (let j = 0; j < 3; j++) {
      // MeshBuilder emits (a,b,bBelow), (a,bBelow,aBelow).
      const t = 1 - j / 3,
        b = 1 - (j + 1) / 3;
      const o = start + j * 6 * VERTEX_STRIDE_FLOATS + 1;
      skin[o] += dyA * t;
      skin[o + VERTEX_STRIDE_FLOATS] += dyB * t;
      skin[o + 2 * VERTEX_STRIDE_FLOATS] += dyB * b;
      skin[o + 3 * VERTEX_STRIDE_FLOATS] += dyA * t;
      skin[o + 4 * VERTEX_STRIDE_FLOATS] += dyB * b;
      skin[o + 5 * VERTEX_STRIDE_FLOATS] += dyA * b;
    }
    if (!dirty) gl.bindBuffer(gl.ARRAY_BUFFER, rim.vbo);
    dirty = true;
    gl.bufferSubData(gl.ARRAY_BUFFER, starts[k] * 4, skin, start, SEAM_FLOATS);
  }
  if (dirty) {
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    for (let k = 0; k < heights.length; k++) heights[k] = terrain[source[k]];
  }
  rim.version = ctx._lastTerrainVersion;
}

export function drawWorldRim(ctx: RendererContext) {
  const rim = rims.get(ctx);
  if (!rim) return;
  const matrix = ctx._uboSyncedCam?.viewProj;
  if (matrix) rim.planes.update(matrix);
  const gl = ctx.gl;
  const lift = pentadLiftPose(ctx, ctx._uboSyncedCam?.eye[1] ?? 0);
  const uniform = lift && ctx.programs?.worldRim?._uniforms.uPentadLift;
  if (uniform) gl.uniform2f(uniform, lift.progress, lift.weight);
  const program = ctx.programs?.worldRim;
  const firstDraw = Boolean(program && !drawn.has(program));
  if (program) drawn.add(program);
  let first = -1,
    last = 0;
  // Merge adjacent visible chunks into one submission per continuous span.
  for (let i = 0; i <= rim.ranges.length; i++) {
    const group = rim.ranges[i];
    // The islands can trail the rising shelf well outside their static bounds.
    if (
      group &&
      (firstDraw ||
        lift?.progress ||
        !matrix ||
        rim.planes.intersects(group.x, group.altitude ?? -8, group.z, group.radius ?? 23))
    ) {
      if (first < 0) {
        if (ctx._terrainVerts && rim.version !== ctx._lastTerrainVersion) syncCaps(ctx, rim, ctx._terrainVerts);
        first = group.first;
        gl.bindVertexArray(rim.vao);
      }
      last = group.end;
    } else if (first >= 0) {
      gl.drawElements(gl.TRIANGLES, last - first, rim.indexType, first * (rim.indexType === gl.UNSIGNED_SHORT ? 2 : 4));
      ctx._stats.drawCalls++;
      ctx._stats.triangles += (last - first) / 3;
      first = -1;
    }
  }
  if (last > 0 || lift) drawHomeworld(ctx, lift);
  if (uniform) gl.uniform2f(uniform, 0, 0);
}
