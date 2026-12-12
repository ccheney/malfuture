import { maglevClearance } from '../../game/map/maglevClearance.js';
import { BIOME, fbm2D, hash2D } from '../../game/map/constants.js';
import { bindVertexLayout, destroyMesh, VERTEX_STRIDE_FLOATS } from '../gl.js';
import { TILE_SIZE, clamp, lerp } from '../math.js';
import type { RenderMapLike, RendererContext } from './programsAndBuffers.js';

type Point = [number, number, number];
type Column = Point[];
const stone: Record<string, Point> = {
  arid: [0.67, 0.39, 0.24],
  volcanic: [0.36, 0.32, 0.37],
  coastal: [0.66, 0.61, 0.5],
  highland: [0.49, 0.51, 0.48],
  marsh: [0.36, 0.425, 0.355],
  urban_scrub: [0.405, 0.425, 0.47],
  solarpunk_garden: [0.69, 0.645, 0.5],
};
const CHUNK = 16;

// Flat normals are intentional. Each cut and ledge has its own inked face.
// Stream directly into the terrain vertex format without retaining CPU copies.
class Facets {
  data = new Float32Array(8192 * VERTEX_STRIDE_FLOATS);
  count = 0;
  readonly color: Point;
  constructor(color: Point) {
    this.color = color;
  }
  triangle(a: Point, b: Point, c: Point, shade: number, blade?: Point) {
    const ux = b[0] - a[0],
      uy = b[1] - a[1],
      uz = b[2] - a[2];
    const vx = c[0] - a[0],
      vy = c[1] - a[1],
      vz = c[2] - a[2];
    const nx = uy * vz - uz * vy,
      ny = uz * vx - ux * vz,
      nz = ux * vy - uy * vx;
    const len = Math.sqrt(nx * nx + ny * ny + nz * nz);
    if (len < 0.00001) return;
    let offset = this.count * VERTEX_STRIDE_FLOATS;
    if (offset + 3 * VERTEX_STRIDE_FLOATS > this.data.length) {
      const buf = new Float32Array(this.data.length * 2);
      buf.set(this.data);
      this.data = buf;
    }
    const data = this.data;
    for (let i = 0; i < 3; i++) {
      const pt = i === 0 ? a : i === 1 ? b : c;
      data[offset++] = pt[0];
      data[offset++] = pt[1];
      data[offset++] = pt[2];
      data[offset++] = blade ? (nx / len) * 0.39 : nx / len;
      data[offset++] = blade ? 0.83 : ny / len;
      data[offset++] = blade ? (nz / len) * 0.39 : nz / len;
      const tip = blade && i === 2;
      data[offset++] = 0;
      data[offset++] = tip ? 1 : 0;
      const pigment = blade ?? this.color;
      const intensity = shade * (blade ? (tip ? 1.42 : 0.44) : 1);
      data[offset++] = pigment[0] * intensity;
      data[offset++] = pigment[1] * intensity;
      data[offset++] = pigment[2] * intensity;
      data[offset++] = blade ? 3 : 2;
      data[offset++] = 0.04;
      data[offset++] = blade ? (a[2] + b[2]) * 0.5 : 0;
    }
    this.count += 3;
  }
  // Radial blades lean away from their clump. The tips share one wind
  // field in the vertex shader, leaving the darker stems rooted in place.
  tuft(x: number, y: number, z: number, h: number, phase: number, leaf: Point) {
    for (let i = 0; i < 9; i++) {
      const angle = phase * 6.28 + i * 2.4,
        dx = Math.sin(angle),
        dz = Math.cos(angle);
      const fraction = (phase * 8 + i * 0.72) % 1;
      const spread = h * (0.12 + fraction * 0.46);
      const width = h * (0.11 + fraction * 0.16);
      const ax = x + dx * spread,
        az = z + dz * spread;
      this.triangle(
        [ax + dz * width, y - 0.082, az - dx * width],
        [ax - dz * width, y - 0.082, az + dx * width],
        [ax + dx * spread + h * 0.19, y + h * (1.08 - 0.51 * fraction), az + dz * spread],
        0.75 + fraction * 0.38,
        leaf
      );
    }
  }
  // Cracked blocks, with an off-centre crest and a buried foot.
  shard(x: number, y: number, z: number, size: number, height: number, random: number) {
    const tip: Point = [x + size * (random - 0.5) * 0.69, y + height, z - size * 0.15];
    const tilt = random * 6.28;
    let first: Point | undefined, prev: Point | undefined, base: Point | undefined, firstBase: Point | undefined;
    for (let j = 0; j <= 5; j++) {
      const angle = tilt + j * 1.256637;
      const dx = size * Math.cos(angle),
        dz = size * 0.82 * Math.sin(angle);
      const f = 0.42 + 0.39 * ((random * 17 + j * 0.62) % 1);
      const top: Point = (j === 5 && first) || [
        x + dx * f,
        y + height * (0.54 + dx * 0.16 + 0.2 * ((random * 7 + j * 0.35) % 1)),
        z + dz * f,
      ];
      const bot: Point = (j === 5 && firstBase) || [x + dx, y - size * 0.61, z + dz];
      if (prev && base) {
        this.triangle(tip, top, prev, 1.1);
        this.triangle(prev, top, base, 0.84);
        this.triangle(base, top, bot, 0.73);
      } else {
        first = top;
        firstBase = bot;
      }
      prev = top;
      base = bot;
    }
  }
}

interface ChunkTable {
  offsets: Uint32Array;
  span: number;
}
export function buildTerrainRelief(map: RenderMapLike) {
  const { biomes, walkGrid, heights, cornerHeights } = map;
  if (!biomes || !walkGrid || !heights || !cornerHeights) return null;
  const size = map.size ?? map.width ?? Math.round(Math.sqrt(biomes.length));
  const count = size * size;
  if (walkGrid.length < count || heights.length < count || cornerHeights.length < (size + 1) ** 2) return null;
  const seed = map.seed ?? 0;
  const theme = map.mapTheme?.naturalSet ?? '';
  const mesh = new Facets(stone[theme] ?? stone.urban_scrub);
  const span = Math.ceil((size + 1) / CHUNK);
  const offsets = new Uint32Array(span * span + 1);
  const dry = theme === 'arid' || theme === 'volcanic' || theme === 'urban_scrub';
  const reed: Point = [0.45, 0.59, 0.22];
  const leaf: Point = dry ? [0.69, 0.49, 0.21] : theme === 'solarpunk_garden' ? [0.51, 0.69, 0.19] : [0.54, 0.62, 0.3];
  function scatterGrass(x: number, z: number) {
    if (!map.moisture || x < 0 || z < 0) return;
    const i = x + z * size;
    const wet = biomes![i] === BIOME.MARSH;
    if (!wet && biomes![i] !== BIOME.DIRT) return;
    const p = hash2D(x, z, seed + 287);
    if (p > (wet ? 0.39 : dry ? 0.099 : 0.226)) return;
    const patch = fbm2D(x * 0.24, z * 0.24, seed + 99);
    if (patch < 0.575 - 0.15 * map.moisture[i]) return;
    const base = z * (size + 1) + x;
    const cx = hash2D(x, z, seed + 45),
      cz = hash2D(x, z, seed + 49);
    const length = (wet ? 0.56 : dry ? 0.29 : 0.4) * (0.63 + cx * 0.57);
    const n = patch > 0.61 ? 3 : 1;
    for (let j = 0; j < n; j++) {
      const u = clamp(0.14 + cx * 0.72 + (j === 1 ? 0.21 : j === 2 ? -0.26 : 0), 0.07, 0.93);
      const v = clamp(0.14 + cz * 0.72 + (j === 1 ? -0.17 : j === 2 ? 0.13 : 0), 0.07, 0.93);
      const top = lerp(cornerHeights![base], cornerHeights![base + 1], u);
      const bottom = lerp(cornerHeights![base + size + 1], cornerHeights![base + size + 2], u);
      mesh.tuft(
        (x + u) * TILE_SIZE,
        lerp(top, bottom, v),
        (z + v) * TILE_SIZE,
        length * (j ? 0.71 : 1),
        cz + j * 0.39,
        wet ? reed : leaf
      );
    }
  }
  // March on tile centres, splitting diagonally touching corners. The visible
  // lip retreats into the non-walkable cell. The bed, ramps and routes stay put.
  const caps = new Map<number, Point | null>();
  const edges = new Map<number, Column>();
  function cap(x: number, z: number): Point | null {
    if (x < 0 || z < 0 || x >= size || z >= size) return null;
    const idx = z * size + x;
    if (biomes![idx] !== BIOME.CLIFF || walkGrid![idx]) return null;
    const cached = caps.get(idx);
    if (cached !== undefined) return cached;
    // Cut through the visual rock, retaining the impassable bed below the
    // track. Include the full sweep at bends plus room for the talus.
    if (maglevClearance(map.maglevRoute, (x + 0.5) * TILE_SIZE, (z + 0.5) * TILE_SIZE) < 1.83) {
      caps.set(idx, null);
      return null;
    }
    const n = fbm2D(x * 0.14, z * 0.14, seed + 371);
    const lift = 0.79 + Math.floor(n * 5) * 0.68 + hash2D(x, z, seed) * 0.68;
    const pt: Point = [(x + 0.5) * TILE_SIZE, heights![idx] + lift, (z + 0.5) * TILE_SIZE];
    caps.set(idx, pt);
    return pt;
  }
  function edge(a: Point, dx: number, dz: number): Column {
    const x = (a[0] / TILE_SIZE) | 0,
      z = (a[2] / TILE_SIZE) | 0;
    const key = (x + z * size) * 4 + (dx !== 0 ? (dx > 0 ? 0 : 1) : dz > 0 ? 2 : 3);
    const cached = edges.get(key);
    if (cached) return cached;
    const r = hash2D(key, 31, seed),
      j = hash2D(key, 53, seed),
      k = hash2D(key, 71, seed);
    const c = (z + (dz > 0 ? 1 : 0)) * (size + 1) + x + (dx > 0 ? 1 : 0);
    const bed = (cornerHeights![c] + cornerHeights![c + (dz ? 1 : size + 1)]) * 0.5;
    const height = Math.max(bed + 1.15, a[1] - 0.12 - j * 0.41);
    const point = (out: number, y: number, skew: number): Point => [
      a[0] + out * dx - skew * dz,
      y,
      a[2] + out * dz + skew * dx,
    ];
    const skew = (r - 0.5) * 0.58,
      lip = 0.48 + 0.32 * j;
    const fault = lerp(bed, height, 0.21 + 0.39 * k);
    const col = [
      point(lip, height, skew),
      point(lip + 0.19, height - 0.14 - r * 0.15, skew * 0.96),
      point(0.5 + k * 0.47, fault + 0.08, skew * 0.5),
      point(0.84 + j * 0.41, fault - 0.07, skew * 0.44),
      point(0.84 + r * 0.29, bed + 0.17, skew * 0.73),
      point(1.16 + j * 0.16, bed - 1.35, skew),
    ];
    edges.set(key, col);
    if (r > 0.14) {
      const spur = r > 0.65;
      mesh.shard(
        a[0] + dx * 0.99,
        bed - 0.13,
        a[2] + dz * 0.99,
        0.46 + j * 0.47,
        spur ? (height - bed) * (0.48 + 0.5 * j) : 0.48 + k * 0.68,
        j
      );
      if (spur)
        mesh.shard(
          a[0] + dx * 1.38 - dz * 0.56,
          bed - 0.18,
          a[2] + dz * 1.38 + dx * 0.56,
          0.41 + j * 0.21,
          0.5 + k * 0.35,
          k
        );
    }
    if (k > 0.72) mesh.shard(a[0], a[1] - 0.19, a[2], 0.54 + r * 0.62, 0.48 + j * 1.32, r);
    return col;
  }
  const shade = [1.24, 0.88, 1.1, 0.67, 0.54];
  function wall(a: Column, b: Column, light: number) {
    for (let i = 0; i < shade.length; i++) {
      const tone = light * shade[i];
      mesh.triangle(a[i], b[i], a[i + 1], tone);
      mesh.triangle(b[i], b[i + 1], a[i + 1], tone * 0.94);
    }
  }
  const stepX = [1, 0, -1, 0],
    stepZ = [0, 1, 0, -1];
  const poly: Point[] = [];
  function square(x: number, z: number) {
    const a = cap(x, z),
      b = cap(x + 1, z),
      c = cap(x + 1, z + 1),
      d = cap(x, z + 1);
    if (!a && !b && !c && !d) return;
    if (a && !dry && hash2D(x, z, seed + 318) > 0.71) mesh.tuft(a[0], a[1], a[2], 0.49, hash2D(x, z, seed + 47), leaf);
    const inside = [a, b, c, d];
    const light = 0.83 + 0.25 * hash2D(x, z, seed + 3);
    const split = (a && c && !b && !d) || (b && d && !a && !c);
    let exit: Column | undefined, enter: Column | undefined;
    poly.length = 0;
    for (let i = 0; i < 4; i++) {
      const p = inside[i],
        q = inside[(i + 1) % 4];
      if (p) poly.push(p);
      if (p && !q) {
        exit = edge(p, stepX[i], stepZ[i]);
        if (split) {
          const prev = (i + 3) % 4;
          const other = edge(p, -stepX[prev], -stepZ[prev]);
          wall(exit, other, light);
          mesh.triangle(p, other[0], exit[0], 1.08);
        }
        poly.push(exit[0]);
      } else if (q && !p && !split) {
        enter = edge(q, -stepX[i], -stepZ[i]);
        poly.push(enter[0]);
      }
    }
    if (split) return;
    if (exit && enter) wall(exit, enter, light);
    for (let i = 2; i < poly.length; i++) mesh.triangle(poly[0], poly[i], poly[i - 1], 1.1);
    if (a && b && c && d && hash2D(x, z, seed + 73) > 0.51 && fbm2D(x * 0.25, z * 0.25, seed + 33) > 0.47) {
      mesh.shard(a[0], a[1] - 0.22, a[2], 1.18 + light * 0.8, 0.66 + hash2D(x, z, seed + 41) * 1.85, light * 0.8);
    }
  }
  for (let cz = 0; cz < span; cz++)
    for (let cx = 0; cx < span; cx++) {
      offsets[cz * span + cx] = mesh.count;
      const endX = Math.min(size, (cx + 1) * CHUNK - 1),
        endZ = Math.min(size, (cz + 1) * CHUNK - 1);
      for (let z = cz * CHUNK - 1; z < endZ; z++)
        for (let x = cx * CHUNK - 1; x < endX; x++) {
          square(x, z);
          scatterGrass(x, z);
        }
    }
  offsets[span * span] = mesh.count;
  return mesh.count ? { vertices: mesh.data.subarray(0, mesh.count * VERTEX_STRIDE_FLOATS), offsets, span } : null;
}

interface Relief extends ChunkTable {
  vao: WebGLVertexArrayObject | null;
  vbo: WebGLBuffer | null;
}
const uploaded = new WeakMap<object, Relief>();
export function releaseTerrainRelief(ctx: RendererContext, dispose = true) {
  const old = uploaded.get(ctx);
  if (old && dispose) destroyMesh(ctx.gl, old);
  uploaded.delete(ctx);
}
export function initTerrainRelief(ctx: RendererContext, map: RenderMapLike | null) {
  releaseTerrainRelief(ctx);
  const data = map && buildTerrainRelief(map);
  if (!data) return;
  const { vertices, span, offsets } = data,
    gl = ctx.gl;
  const vao = gl.createVertexArray(),
    vbo = gl.createBuffer();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
  bindVertexLayout(gl);
  gl.bindVertexArray(null);
  gl.bindBuffer(gl.ARRAY_BUFFER, null);
  uploaded.set(ctx, { span, offsets, vao, vbo });
}
const identity = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
export function drawTerrainRelief(ctx: RendererContext, shadow = false) {
  const data = uploaded.get(ctx);
  if (!data) return;
  const { span, offsets, vao } = data;
  const { gl } = ctx;
  const bounds = shadow ? ctx._shadowCullBounds : ctx._ambientCullBounds;
  const chunk = (n: number) => clamp(Math.floor(n / (TILE_SIZE * CHUNK)), 0, span - 1);
  const x0 = bounds ? chunk(bounds.minX - 6) : 0,
    x1 = bounds ? chunk(bounds.maxX + 6) : span - 1;
  const z0 = bounds ? chunk(bounds.minZ - 6) : 0,
    z1 = bounds ? chunk(bounds.maxZ + 6) : span - 1;
  let bound = false;
  for (let z = z0; z <= z1; z++) {
    const first = offsets[z * span + x0],
      count = offsets[z * span + x1 + 1] - first;
    if (!count) continue;
    if (!bound) {
      if (shadow) {
        const prog = ctx.programs.shadowDepth;
        if (!prog) return;
        gl.useProgram(prog);
        gl.uniformMatrix4fv(prog._uniforms.uLightViewProj, false, ctx._lightViewProj);
        gl.uniformMatrix4fv(prog._uniforms.uModel, false, identity);
      }
      gl.bindVertexArray(vao);
      bound = true;
    }
    gl.drawArrays(gl.TRIANGLES, first, count);
    ctx._stats.drawCalls++;
    ctx._stats.triangles += count / 3;
  }
}
