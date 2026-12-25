import { siteContext } from './siteContext.js';
import { makeSiteGround } from './siteGround.js';
import { drawFramedVesper, releaseHomeworld } from './homeworld.js';
import { maglevClearance } from '../../game/map/maglevClearance.js';
import { BIOME, fbm2D, hash2D } from '../../game/map/constants.js';
import { bindVertexLayout, destroyMesh, VERTEX_STRIDE_FLOATS } from '../gl.js';
import { TILE_SIZE, clamp, lerp } from '../math.js';
import { getLandscapePlan } from './landscapePlan.js';
import { waterWind } from './shoreline.js';
import { drawWorldRim, initWorldRim, releaseWorldRim } from './worldRim.js';
import { resolveHorizonPassPlan } from './livingSurface.js';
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
const BLADES = 6;
const MAX_TUFTS = 8200;

// New shoots, old straw and shaded undergrowth. A whole drift shares its
// species, with small differences between tips and their neighbouring clumps.
const grasses: Record<string, [Point, Point, Point]> = {
  arid: [
    [0.54, 0.56, 0.25],
    [0.84, 0.58, 0.24],
    [0.35, 0.45, 0.21],
  ],
  volcanic: [
    [0.53, 0.38, 0.26],
    [0.81, 0.42, 0.19],
    [0.34, 0.34, 0.23],
  ],
  coastal: [
    [0.38, 0.62, 0.34],
    [0.8, 0.73, 0.37],
    [0.19, 0.48, 0.31],
  ],
  highland: [
    [0.42, 0.64, 0.28],
    [0.76, 0.63, 0.34],
    [0.21, 0.44, 0.3],
  ],
  marsh: [
    [0.38, 0.57, 0.23],
    [0.67, 0.58, 0.22],
    [0.21, 0.43, 0.26],
  ],
  urban_scrub: [
    [0.47, 0.55, 0.3],
    [0.72, 0.56, 0.29],
    [0.28, 0.43, 0.25],
  ],
  solarpunk_garden: [
    [0.47, 0.72, 0.22],
    [0.83, 0.77, 0.33],
    [0.2, 0.52, 0.28],
  ],
};

// Flat normals are intentional. Each cut and ledge has its own inked face.
// Stream directly into the terrain vertex format without retaining CPU copies.
const OPEN_ROCK: Point = [-1, -1, -1];

class Facets {
  data = new Float32Array(8192 * VERTEX_STRIDE_FLOATS);
  count = 0;
  readonly color: Point;
  constructor(color: Point) {
    this.color = color;
  }
  // `lips` says how far each rock corner is from a broken edge: -1 on top of the block, 0 on the edge
  // itself, 1 at the foot of the wall. The shader paints its highlights and undercuts from it. `level`
  // marks the caps of a plateau, which are lit as one sheet while boulders keep their facets.
  triangle(a: Point, b: Point, c: Point, shade: number, blade?: Point, trim?: Point, lips = OPEN_ROCK, level = 0) {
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
      data[offset++] = blade ? (a[0] + b[0]) * 0.5 : trim ? (a[0] + b[0] + c[0]) / 3 : level;
      data[offset++] = blade || trim ? (tip ? 1 : 0) : lips[i];
      const pigment = blade ?? trim ?? this.color;
      const intensity = shade * (blade ? (tip ? 1.51 : 0.58) : 1);
      data[offset++] = pigment[0] * intensity;
      data[offset++] = pigment[1] * intensity;
      data[offset++] = pigment[2] * intensity;
      data[offset++] = blade ? 3 : trim ? 4 : 2;
      // Blades carry height here for wind and placement. Rocks carry specular weight.
      data[offset++] = blade ? c[1] - (a[1] + b[1]) * 0.5 : 0.04;
      data[offset++] = blade ? (a[2] + b[2]) * 0.5 : trim ? (a[2] + b[2] + c[2]) / 3 : 0;
    }
    this.count += 3;
  }
  // A few broad, low leaves frame a taller core. On reed beds the tall
  // spikes stay upright. The two ends of each foot follow the terrain plane.
  tuft(x: number, y: number, z: number, h: number, phase: number, leaf: Point, sx = 0, sz = 0, reed = false) {
    for (let i = 0; i < BLADES; i++) {
      const angle = phase * 6.28 + i * 2.4,
        dx = Math.sin(angle),
        dz = Math.cos(angle);
      const fraction = (phase * 6.13 + i * 0.72) % 1;
      const spread = h * (0.09 + fraction * (reed ? 0.27 : 0.45));
      const width = h * (reed ? 0.108 : 0.167) * (1 + fraction * 0.6);
      const ax = x + dx * spread,
        az = z + dz * spread;
      const foot = y - 0.045 + (dx * sx + dz * sz) * spread;
      const tilt = width * (dz * sx - dx * sz);
      const lean = spread * (reed ? 0.49 : 1.07);
      this.triangle(
        [ax + dz * width, foot + tilt, az - dx * width],
        [ax - dz * width, foot - tilt, az + dx * width],
        [ax + dx * lean, foot + h * (1.12 - 0.55 * fraction), az + dz * lean],
        0.76 + fraction * 0.31,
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
        this.triangle(tip, top, prev, 1.1, undefined, undefined, [-1, 0, 0]);
        this.triangle(prev, top, base, 0.84, undefined, undefined, [0, 0, 1]);
        this.triangle(base, top, bot, 0.73, undefined, undefined, [1, 0, 1]);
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
  const plan = map.moisture && getLandscapePlan(map);
  const sites = siteContext(map);
  const apron = sites?.sites.size
    ? makeSiteGround(map, sites, (a, b, c, color) => mesh.triangle(a, b, c, 1, undefined, color))
    : null;
  const [leaf, straw, shadeLeaf] = grasses[theme] ?? grasses.urban_scrub;
  const rush: Point = [0.48, 0.61, 0.215];
  const sedge: Point = [0.68, 0.54, 0.23];
  const bleached: Point = [0.72, 0.63, 0.4];
  const drift = new Uint8Array(count);
  let requested = 0;
  // Reserve clumps before emitting chunks. Thin proportionally across the
  // whole map so a marsh at one end cannot leave the opposite bank bare.
  if (map.moisture) {
    for (let i = 0; i < count; i++) {
      const x = i % size,
        z = Math.floor(i / size);
      const wet = biomes[i] === BIOME.MARSH;
      if (!wet && biomes[i] !== BIOME.DIRT) {
        if (biomes[i] === BIOME.CLIFF && !dry && !walkGrid[i] && hash2D(x, z, seed + 318) > 0.71) {
          drift[i] = 1;
          requested++;
        }
        continue;
      }
      if (sites?.lanes[i]) continue;
      const cover = plan?.cover[i] ?? 0;
      if (cover < -0.7) continue;
      const patch = fbm2D(x * 0.09 + z * 0.06, z * 0.23 - x * 0.16, seed + 99, 2);
      const bank = (plan?.wet[i] ?? 255) <= 2;
      const vigor = patch + map.moisture[i] * 0.16 + cover * 0.18 + (wet || bank ? 0.14 : 0);
      const chance = clamp((vigor - (dry && !wet ? 0.48 : 0.425)) * 1.38, 0, 0.84);
      if (hash2D(x, z, seed + 287) > chance) continue;
      const n = vigor > 0.8 ? 3 : vigor > 0.67 ? 2 : 1;
      drift[i] = n;
      requested += n;
    }
  }
  let remainder = 0;
  function keepTuft() {
    if (requested <= MAX_TUFTS) return true;
    remainder += MAX_TUFTS;
    if (remainder < requested) return false;
    remainder -= requested;
    return true;
  }
  function scatterGrass(x: number, z: number) {
    if (x < 0 || z < 0) return;
    const i = x + z * size;
    const n = drift[i];
    if (!n || biomes![i] === BIOME.CLIFF) return;
    const wet = biomes![i] === BIOME.MARSH;
    const cover = plan?.cover[i] ?? 0;
    const poison = plan?.toxicity[i] ?? 0;
    const tint = hash2D(x, z, seed + 372);
    const dead = poison > 0.24 + tint * 0.61;
    const reed = (wet || (plan?.wet[i] ?? 255) <= 2) && !dead;
    const green = cover > 0.42 + tint * 0.38 ? shadeLeaf : leaf;
    let pigment = tint < (dry ? 0.58 : 0.22) ? straw : green;
    if (dead) pigment = tint < 0.34 ? bleached : sedge;
    else if (reed) pigment = tint > 0.67 ? sedge : rush;
    const base = z * (size + 1) + x;
    const a = cornerHeights![base],
      b = cornerHeights![base + 1];
    const c = cornerHeights![base + size + 1],
      d = cornerHeights![base + size + 2];
    const cx = hash2D(x, z, seed + 45),
      cz = hash2D(x, z, seed + 49);
    const length = (reed ? 0.91 : dead ? 0.7 : dry ? 0.6 : 0.74) * (0.77 + 0.47 * tint);
    for (let j = 0; j < n; j++) {
      if (!keepTuft()) continue;
      const u = clamp(0.17 + cx * 0.66 + (j === 1 ? 0.27 : j === 2 ? -0.26 : 0), 0.13, 0.87);
      const v = clamp(0.17 + cz * 0.66 + (j === 1 ? -0.18 : j === 2 ? 0.17 : 0), 0.13, 0.87);
      // Match the two actual triangles on either side of the tile diagonal.
      const upper = u + v <= 1;
      const du = upper ? b - a : d - c;
      const dv = upper ? c - a : d - b;
      const y = upper ? a + du * u + dv * v : d + du * (u - 1) + dv * (v - 1);
      mesh.tuft(
        (x + u) * TILE_SIZE,
        y,
        (z + v) * TILE_SIZE,
        length * (j ? 0.74 : 1),
        cz + j * 0.39,
        pigment,
        du / TILE_SIZE,
        dv / TILE_SIZE,
        reed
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
    // Leave the physical scarp intact. Taper only the extra rock cap and
    // pull loose talus out of sightlines to adjacent points of interest.
    const clearance = sites?.clearance[idx] ?? 0;
    if (clearance > 93) {
      caps.set(idx, null);
      return null;
    }
    const lift = (0.79 + Math.floor(n * 5) * 0.68 + hash2D(x, z, seed) * 0.68) * Math.max(0.24, 1 - clearance / 215);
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
    if ((sites?.clearance[x + z * size] ?? 0) > 76) return col;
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
      const high = i / shade.length,
        low = (i + 1) / shade.length;
      mesh.triangle(a[i], b[i], a[i + 1], tone, undefined, undefined, [high, high, low]);
      mesh.triangle(b[i], b[i + 1], a[i + 1], tone * 0.94, undefined, undefined, [high, low, low]);
    }
  }
  const stepX = [1, 0, -1, 0],
    stepZ = [0, 1, 0, -1];
  const poly: Point[] = [];
  const polyLips: number[] = [];
  function square(x: number, z: number) {
    const a = cap(x, z),
      b = cap(x + 1, z),
      c = cap(x + 1, z + 1),
      d = cap(x, z + 1);
    if (!a && !b && !c && !d) return;
    if (a && drift[x + z * size] && keepTuft()) mesh.tuft(a[0], a[1], a[2], 0.49, hash2D(x, z, seed + 47), leaf);
    const inside = [a, b, c, d];
    const light = 0.83 + 0.25 * hash2D(x, z, seed + 3);
    const split = (a && c && !b && !d) || (b && d && !a && !c);
    let exit: Column | undefined, enter: Column | undefined;
    poly.length = polyLips.length = 0;
    const corner = (point: Point, lip: number) => {
      poly.push(point);
      polyLips.push(lip);
    };
    for (let i = 0; i < 4; i++) {
      const p = inside[i],
        q = inside[(i + 1) % 4];
      if (p) corner(p, -1);
      if (p && !q) {
        exit = edge(p, stepX[i], stepZ[i]);
        if (split) {
          const prev = (i + 3) % 4;
          const other = edge(p, -stepX[prev], -stepZ[prev]);
          wall(exit, other, light);
          mesh.triangle(p, other[0], exit[0], 1.08, undefined, undefined, [-1, 0, 0], 1);
        }
        corner(exit[0], 0);
      } else if (q && !p && !split) {
        enter = edge(q, -stepX[i], -stepZ[i]);
        corner(enter[0], 0);
      }
    }
    if (split) return;
    if (exit && enter) wall(exit, enter, light);
    for (let i = 2; i < poly.length; i++) {
      const lips: Point = [polyLips[0], polyLips[i], polyLips[i - 1]];
      mesh.triangle(poly[0], poly[i], poly[i - 1], 1.1, undefined, undefined, lips, 1);
    }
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
          if (apron && sites && x >= 0 && z >= 0) {
            const site = sites.sites.get(x + z * size);
            if (site) apron(site);
          }
        }
    }
  offsets[span * span] = mesh.count;
  return mesh.count ? { vertices: mesh.data.subarray(0, mesh.count * VERTEX_STRIDE_FLOATS), offsets, span } : null;
}

interface Relief extends ChunkTable {
  wind: ReturnType<typeof waterWind>;
  vao: WebGLVertexArrayObject | null;
  vbo: WebGLBuffer | null;
}
const uploaded = new WeakMap<object, Relief>();
export function releaseTerrainRelief(ctx: RendererContext, dispose = true) {
  releaseHomeworld(ctx, dispose);
  releaseMapGeometry(ctx, dispose);
}
function releaseMapGeometry(ctx: RendererContext, dispose: boolean) {
  releaseWorldRim(ctx, dispose);
  const old = uploaded.get(ctx);
  if (old && dispose) destroyMesh(ctx.gl, old);
  uploaded.delete(ctx);
}
export function initTerrainRelief(ctx: RendererContext, map: RenderMapLike | null) {
  releaseMapGeometry(ctx, true);
  if (map) initWorldRim(ctx, map, stone[map.mapTheme?.naturalSet ?? ''] ?? stone.urban_scrub);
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
  uploaded.set(ctx, { span, offsets, vao, vbo, wind: waterWind(map?.seed ?? 0) });
}
const identity = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
/** Draw what lies below the board. The world rim program must be bound. */
export function drawUnderworld(ctx: RendererContext) {
  drawFramedVesper(ctx);
  if (resolveHorizonPassPlan(ctx.map).passes.drawWorldRim) drawWorldRim(ctx);
}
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
      if (!shadow) {
        const wind = ctx.programs?.terrainCel?._uniforms.uGrassWind;
        if (wind) gl.uniform2f(wind, data.wind.x, data.wind.z);
      }
      gl.bindVertexArray(vao);
      bound = true;
    }
    gl.drawArrays(gl.TRIANGLES, first, count);
    ctx._stats.drawCalls++;
    ctx._stats.triangles += count / 3;
  }
}
