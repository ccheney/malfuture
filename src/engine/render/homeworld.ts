// The parent world is a separate mesh, rendered only at the rim. Its
// interior, cities and rubble never sample player activity on the slab.
import { OrbitMesh } from './orbitMesh.js';
import { MeshBuilder } from '../meshBuilder.js';
import { Mat4, SeededRNG } from '../math.js';
import { valueNoise2D } from '../../game/map/constants.js';
import { resolveThemeGroundColors } from '../../game/map/terrainMesh.js';
import { destroyMesh, uploadMesh } from '../gl.js';
import { liftedHomeworldOrigin, type PentadLift } from './pentadLift.js';
import type { RenderMapLike, RendererContext } from './programsAndBuffers.js';

type Point = [number, number, number];
const radius = 833;

const slate: Point = [0.183, 0.178, 0.205],
  dust: Point = [0.374, 0.339, 0.299],
  ash: Point = [0.101, 0.103, 0.132],
  amber: Point = [1, 0.572, 0.21],
  ice: Point = [0.41, 0.846, 0.94];

// Radial samples of a fault around the exposed pole. Three long tears
// fork out of a shorter, uneven cavity. The direction changes with distance,
// so the same curve can drive the mesh and its inverse (building clearance).
const spokes = 512;
const turn = Math.PI * 2;
const fault: [number, number][] = [
  [0, 126],
  [26, 155],
  [39, 131],
  [44, 216],
  [51, 146],
  [63, 139],
  [85, 118],
  [97, 169],
  [118, 149],
  [133, 213],
  [140, 164],
  [151, 238],
  [157, 234],
  [166, 325],
  [172, 484],
  [175, 706],
  [180, 511],
  [183, 489],
  [189, 375],
  [201, 260],
  [207, 243],
  [214, 275],
  [219, 211],
  [237, 176],
  [250, 142],
  [261, 187],
  [278, 152],
  [290, 190],
  [301, 169],
  [314, 265],
  [317, 368],
  [319, 551],
  [323, 409],
  [331, 270],
  [343, 268],
  [352, 212],
  [364, 243],
  [376, 270],
  [385, 329],
  [391, 463],
  [394, 593],
  [397, 769],
  [400, 670],
  [403, 462],
  [409, 372],
  [416, 317],
  [437, 198],
  [451, 215],
  [459, 122],
  [479, 135],
  [486, 107],
  [492, 129],
  [512, 126],
];
const twist = (d: number) => 0.117 * Math.sin(d * 0.014) + 0.035 * Math.sin(d * 0.033) - 0.00027 * d;
function faultProfile(width: number) {
  const profile = new Float32Array(spokes);
  const rng = new SeededRNG(7498);
  let j = 0;
  for (let i = 0; i < spokes; i++) {
    if (i > fault[j + 1][0]) j++;
    const [a, x] = fault[j],
      [b, z] = fault[j + 1];
    const span = x + ((i - a) / (b - a)) * (z - x);
    profile[i] = Math.min(
      radius * 0.937,
      (span + rng.range(-7, 7) + 12 * Math.sin(i * 0.34) + 7 * Math.cos(i * 0.12)) * (width / 384)
    );
  }
  return profile;
}
function clearOfFault(x: number, z: number, profile: Float32Array, margin: number) {
  const d = Math.hypot(x, z),
    angle = Math.atan2(x, -z) - twist(d);
  const f = ((angle / turn + 2) % 1) * spokes;
  const i = Math.floor(f);
  return d > Math.max(profile[i], profile[(i + 1) % spokes]) + margin;
}

function facet(m: MeshBuilder, a: Point, b: Point, c: Point, shade: Point, glow = 0) {
  m.addTriangle(a, c, b, null, null, null, { color: shade, emissive: -8, specHatch: glow });
}
function strata(m: MeshBuilder, rng: SeededRNG, lip: Point[], width: number) {
  // Successive layers recede at different rates, like shattered, undercut
  // rock. Down in the scar, the remains of the substrate are mostly dark.
  const n = lip.length,
    steps = [0.991, 0.962, 0.94, 0.912, 0.85, 0.814, 0.68, 0.403];
  const depth = [8, 19, 31, 49, 82, 132, 169, 212];
  const hues = [dust, slate, ash, slate, dust, ash, slate, ash];
  let prev = lip;
  for (let row = 0; row < steps.length; row++) {
    const ring: Point[] = [];
    for (let i = 0; i < n; i++) {
      const [x, y0, z] = lip[i];
      const fold = valueNoise2D(x * 0.045, z * 0.045, 332 + row);
      const f = steps[row] + (0.019 * row + 0.021) * (fold - 0.5) + rng.range(-0.006, 0.006);
      const y = y0 - depth[row] + (fold - 0.5) * (row + 5) + rng.range(-2.5, 2.5);
      ring.push([x * f, y, z * f]);
    }
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const a = prev[i],
        b = prev[j],
        c = ring[j],
        d = ring[i];
      facet(m, a, b, c, hues[row]);
      facet(m, a, c, d, hues[row]);
      if (row === 3 || row === 6) {
        const hot = valueNoise2D(a[0] * 0.038, a[2] * 0.038, 53 + row);
        if (hot > 0.664 && Math.hypot(a[0] - b[0], a[2] - b[2]) < 19) {
          const e: Point = [a[0] * 0.985, a[1] - 2, a[2] * 0.985],
            f: Point = [b[0] * 0.985, b[1] - 2, b[2] * 0.985];
          const lava: Point = [1, 0.251, 0.046];
          facet(m, a, b, f, lava, hot);
          facet(m, a, f, e, lava, hot);
        }
      }
      if (row === 1 && i % 7 === 3) {
        const side: Point = [c[0] * 0.965, c[1] - rng.range(10, 39), c[2] * 0.965];
        facet(m, a, b, side, ash);
      }
    }
    prev = ring;
  }
  const well: Point = [width * 0.06, radius - 336, -width * 0.04];
  for (let i = 0; i < n; i++) facet(m, prev[i], prev[(i + 1) % n], well, ash);
}

function surface(m: OrbitMesh, rng: SeededRNG, profile: Float32Array, intact = false) {
  const n = spokes,
    lip: Point[] = [];
  // Indexed rings move from the precise outline into the main curvature.
  // The first rings retain every notch, then relax into circular latitudes.
  const rows = intact ? 128 : 65;
  const angles = Float64Array.from(profile, (d) => Math.asin(d / radius));
  for (let j = 0; j <= rows; j++) {
    const t = j / rows;
    for (let i = 0; i < n; i++) {
      const u = i / n;
      const theta0 = angles[i];
      const theta = theta0 + ((intact ? Math.PI : 2.09) - theta0) * t;
      const st = Math.sin(theta);
      const phi = u * turn + twist(radius * st);
      const sx = Math.sin(phi) * st,
        sz = -Math.cos(phi) * st,
        sy = Math.cos(theta);
      const fault = valueNoise2D(sx * 11, sz * 11, 103),
        rough = valueNoise2D(sx * 50, sz * 50, 73);
      const r =
        radius +
        Math.min(1, j * 0.46, intact ? (rows - j) * 0.46 : 1) * (fault * 12 + rough * 7 + rng.range(-1.48, 1.48) - 7.6);
      const p: Point = [sx * r, sy * r, sz * r];
      if (!j) lip.push(p);
      m.vertex(p, [sx, sy, sz], t, u, slate, -7);
      if (j) {
        const k = j * n + i,
          l = j * n + ((i + 1) % n);
        m.triangle(k - n, l - n, k);
        m.triangle(k, l - n, l);
      }
    }
  }
  return lip;
}
// The roof and four walls share eight vertices. Their true flat normals
// come from the interpolated surface in the fragment shader. Development
// follows branching streets along the tangent, not lines of latitude.
function districts(m: OrbitMesh, profile: Float32Array) {
  const rng = new SeededRNG(208822);
  const palette: Point[] = [amber, ice, [1, 0.788, 0.494], [0.7, 0.886, 1], [0.809, 0.23, 0.087], [0.21, 0.726, 0.629]];
  const blocks = 1136;
  for (let i = 0; i < blocks; i++) {
    const a = rng.range(-Math.PI, Math.PI);
    const v = rng.range(0.17, 1.72);
    const c = Math.cos(a),
      s = Math.sin(a),
      sv = Math.sin(v),
      cv = Math.cos(v);
    const nx = s * sv,
      ny = cv,
      nz = c * sv;
    const energy = valueNoise2D(nx * 6.8, nz * 6.8, 180);
    const lamps = palette[rng.int(0, palette.length - 1)];
    const power = energy < 0.297 ? 0.02 : rng.range(0.47, 1.23);
    const theta = rng.range(0, Math.PI),
      spacing = rng.range(6.1, 12.4),
      h = rng.range(5.9, 26.8);
    const buildings = rng.int(6, 15);
    for (let j = 0; j < buildings; j++) {
      const angle = theta + j * 0.029;
      const sin = Math.sin(angle),
        cos = Math.cos(angle);
      const xAxis: Point = [c * cos + s * cv * sin, -sv * sin, -s * cos + c * cv * sin];
      const zAxis: Point = [-c * sin + s * cv * cos, -sv * cos, s * sin + c * cv * cos];
      const at = (Math.floor(j * 0.5) - buildings * 0.25) * spacing;
      const across = (j % 2 ? 1 : -1) * (spacing * 0.73 + rng.range(0.21, 3.2));
      const px = nx * radius + xAxis[0] * at + zAxis[0] * across;
      const py = ny * radius + xAxis[1] * at + zAxis[1] * across;
      const pz = nz * radius + xAxis[2] * at + zAxis[2] * across;
      if (py > 0 && !clearOfFault(px, pz, profile, 8)) continue;
      const pad =
        valueNoise2D((px / radius) * 11, (pz / radius) * 11, 103) * 12 +
        valueNoise2D((px / radius) * 50, (pz / radius) * 50, 73) * 7 -
        9;
      const w = rng.range(0.28, 0.455) * spacing,
        d = rng.range(0.28, 0.62) * spacing;
      const top = h * rng.range(0.3, 1.06) + 4,
        taper = rng.next() > 0.72 ? 0.57 : 0.96;
      const first = m.vertexCount;
      const light = power * (rng.next() > 0.22 ? 1 : 0.11),
        style = rng.next();
      const normal: Point = [nx, ny, nz];
      for (let k = 0; k < 8; k++) {
        const row = k >= 4;
        const rx = (k % 4 < 2 ? -w : w) * (row ? taper : 1),
          rz = (k % 4 === 0 || k % 4 === 3 ? -d : d) * (row ? taper : 1);
        const lift = pad + (row ? top : -4);
        const pos: Point = [
          px + xAxis[0] * rx + zAxis[0] * rz + nx * lift,
          py + xAxis[1] * rx + zAxis[1] * rz + ny * lift,
          pz + xAxis[2] * rx + zAxis[2] * rz + nz * lift,
        ];
        m.vertex(pos, normal, row ? top + 4 : 0, top + 4, lamps, -11, light, style);
      }
      const roof = first + 4;
      m.triangle(roof, roof + 1, roof + 2);
      m.triangle(roof, roof + 2, roof + 3);
      for (let k = 0; k < 4; k++) {
        const p = first + k,
          q = first + ((k + 1) % 4);
        m.triangle(p, q, q + 4);
        m.triangle(p, q + 4, p + 4);
      }
    }
  }
}

function spires(m: OrbitMesh, rng: SeededRNG, profile: Float32Array) {
  const tower = (p: Point, h: number, r: number, glow: Point) => {
    const [x, y, z] = p;
    const l = Math.hypot(x, y, z);
    // Share the five corners of each tier across the roof and all sides.
    const normal: Point = [x / l, y / l, z / l];
    const length = Math.hypot(x, z);
    const u: Point = [z / length, 0, -x / length];
    const v: Point = [(-x * y) / (length * l), length / l, (-z * y) / (length * l)];
    const corners: Point[] = [];
    for (let i = 0; i < 5; i++) {
      const a = i * Math.PI * 0.4,
        c = Math.cos(a),
        s = Math.sin(a);
      corners.push([u[0] * c + v[0] * s, v[1] * s, u[2] * c + v[2] * s]);
    }
    const course = (at: number, top: number, base: number, height: number, tint: Point, power: number) => {
      const start = m.vertexCount;
      for (let k = 0; k < 2; k++) {
        const f = (l + at + (k - 0.5) * height) / l,
          r = k ? top : base;
        for (const q of corners) {
          m.vertex([x * f + q[0] * r, y * f + q[1] * r, z * f + q[2] * r], normal, 0, 0, tint, -9, power);
        }
      }
      for (let i = 0; i < 5; i++) {
        const a = start + i,
          b = start + ((i + 1) % 5);
        m.triangle(a, b, b + 5);
        m.triangle(a, b + 5, a + 5);
      }
      const k = start + 5;
      m.triangle(k, k + 1, k + 2);
      m.triangle(k, k + 2, k + 3);
      m.triangle(k, k + 3, k + 4);
    };
    course(h * 0.41, r * 0.6, r, h * 1.18, slate, 0);
    course(h * 0.89, r * 0.75, r * 0.86, h * 0.098, ash, 0);
    if (glow !== ash) course(h * 0.818, r * 0.752, r * 0.779, 0.93, glow, 0.83);
    if (h > 31) course(h * 1.17, 0.11, r * 0.35, h * 0.44, ash, 0);
  };
  for (let i = 0; i < 184; i++) {
    // Clusters of city needles. Towers stand normal to the sphere rather
    // than parallel to each other or painted in screen coordinates.
    const theta = rng.range(0.51, 1.87),
      a = rng.range(0, Math.PI * 2);
    const bright = rng.next() < 0.41 ? ash : rng.next() < 0.57 ? amber : ice;
    const count = rng.int(3, 10);
    const h = rng.range(13, 76);
    for (let j = 0; j < count; j++) {
      const u = a + rng.range(-0.072, 0.072),
        v = theta + rng.range(-0.049, 0.049);
      const at = radius + 1;
      const p: Point = [Math.sin(v) * Math.sin(u) * at, Math.cos(v) * at, Math.cos(u) * Math.sin(v) * at];
      if (p[1] > 0 && !clearOfFault(p[0], p[2], profile, 9)) continue;
      tower(p, j ? h * rng.range(0.21, 0.79) : h, rng.range(2.4, 8.3), bright);
    }
  }
}

// Splinters of the city break away in slabs. Each rock, its street deck,
// and every building on it share a single drift phase.
function fragments(m: MeshBuilder, lip: Point[]) {
  const rng = new SeededRNG(74152);
  const sites = [19, 61, 109, 139, 168, 179, 185, 205, 255, 293, 316, 343, 377, 386, 398, 405, 416, 426, 455, 488];
  for (const i of sites) {
    const chip = new MeshBuilder();
    const size = rng.range(14, 31);
    const phase = rng.next();
    const mat = (color: Point, light = 0) => ({ color, emissive: -12, specHatch: light, factionMask: phase });
    const surface: Point[] = [],
      root: Point[] = [];
    const tip: Point = [0.24 * size, -rng.range(1.25, 2.16) * size, 0.19 * size];
    for (let j = 0; j < 7; j++) {
      const a = (turn * (j + rng.range(-0.2, 0.2))) / 7;
      const x = size * Math.cos(a) * rng.range(0.81, 1.3),
        z = size * Math.sin(a) * rng.range(0.65, 1.12);
      surface.push([x, 0, z]);
      root.push([x * 0.78, -size * rng.range(0.29, 0.84), z * 0.83]);
    }
    for (let j = 0; j < 7; j++) {
      const k = (j + 1) % 7;
      chip.addTriangle([0, 0, 0], surface[k], surface[j], null, null, null, mat(slate));
      chip.addQuad(surface[j], surface[k], root[k], root[j], mat(j % 2 ? slate : dust));
      chip.addTriangle(root[j], root[k], tip, null, null, null, mat(ash));
    }
    const lamp = rng.next() > 0.44 ? amber : ice;
    chip.addBox(0, 0.019 * size, 0, size * 1.78, size * 0.046, size * 0.1, mat(lamp, 0.56));
    for (let j = 0; j < 5; j++) {
      const x = size * (j * 0.221 - 0.43),
        z = (j % 2 ? -0.27 : 0.27) * size;
      const h = size * rng.range(0.18, 1.26),
        w = size * rng.range(0.135, 0.264);
      chip.addBox(x, h * 0.5, z, w, h, w, mat(j % 2 ? dust : slate));
      if (j % 3) chip.addBox(x, h * 0.81, z, w * 1.04, h * 0.1, w * 1.04, mat(lamp, 0.89));
    }
    const [x, y, z] = lip[i];
    const f = rng.range(0.69, 0.94);
    m.merge(chip, {
      pos: [x * f, y + rng.range(23, 113), z * f],
      rot: [rng.range(-0.87, 0.64), rng.range(0, turn), rng.range(-0.53, 0.77)],
    });
  }
}

function wreckage(m: MeshBuilder, rng: SeededRNG) {
  // Ejecta escapes from specific tears in the crust. Several depth bands
  // let a pan separate individual fragments from the debris behind them.
  for (let i = 0; i < 1460; i++) {
    const a = (i % 3) * 2.13 + rng.range(-0.51, 0.48) + 0.118;
    const extent = rng.range(81, 862);
    const c: Point = [Math.sin(a) * extent, radius + rng.range(14, 716), Math.cos(a) * extent];
    const w = rng.range(0.73, 3.27) + Math.pow(rng.next(), 10) * 15.5;
    const top: Point = [c[0], c[1] + w * 0.74, c[2]],
      bottom: Point = [c[0] + w * 0.32, c[1] - w * 1.36, c[2]];
    const rim: Point[] = [];
    for (let j = 0; j < 5; j++) {
      const arc = j * 1.256637 + 1.34 * a;
      rim.push([c[0] + w * Math.cos(arc), c[1] + rng.range(-0.316, 0.25) * w, c[2] + w * Math.sin(arc) * 0.686]);
    }
    for (let j = 0; j < 5; j++) {
      const l = (j + 1) % 5;
      const phase = (i * 0.61803398875) % 1;
      const tint = i % 11 === 0 && j < 2 ? amber : j < 3 ? slate : ash;
      m.addTriangle(top, rim[l], rim[j], null, null, null, {
        color: tint,
        emissive: -10,
        factionMask: phase,
        specHatch: tint === amber ? 0.41 : 0,
      });
      m.addTriangle(bottom, rim[j], rim[l], null, null, null, { color: ash, emissive: -10, factionMask: phase });
    }
  }
}

// Bound everything except the high ejecta, including drift and spire tips.
export const CITY_SPHERE = 1056;
interface Body {
  origin: Point;
  firstParticle: number;
  width: number;
  tint: Point;
  mesh: ReturnType<typeof uploadMesh>;
}
const worlds = new WeakMap<RendererContext, Body>();

// Close the same radial rings at the pole before the Fracture. Use the
// field's districts, spires and terrain materials without strata or ejecta.
export function buildIntactVesper() {
  const m = new OrbitMesh();
  const rng = new SeededRNG(594143);
  const unbroken = new Float32Array(spokes);
  surface(m, rng, unbroken, true);
  districts(m, unbroken);
  spires(m, rng, unbroken);
  return m.build();
}

export interface PlanetPose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  scale: number;
  pitch: number;
  roll: number;
}
const framedPlanets = new WeakMap<object, { matrix: Float32Array; fractured: boolean }>();
const intactWorlds = new WeakMap<RendererContext, ReturnType<typeof uploadMesh>>();
const noPlanet = new Float32Array(16);

export function frameVesper(camera: object, pose: PlanetPose | null, origin: readonly number[], fractured: boolean) {
  if (!pose) {
    framedPlanets.delete(camera);
    return;
  }
  const a = Math.PI / 180,
    k = pose.scale / radius;
  // Point the inhabited pole at the lens. Model space stays in gameplay
  // units so road noise, city lights and the sun survive a change of scale.
  const view = framedPlanets.get(camera) ?? { matrix: Mat4.create(), fractured };
  view.fractured = fractured;
  Mat4.fromTRS(
    view.matrix,
    origin[0] + pose.x,
    origin[1] + pose.y,
    origin[2] + pose.z,
    (84 + pose.pitch) * a,
    pose.yaw * a,
    pose.roll * a,
    k,
    k,
    k
  );
  framedPlanets.set(camera, view);
}

export function drawFramedVesper(ctx: RendererContext) {
  const view = ctx._uboSyncedCam && framedPlanets.get(ctx._uboSyncedCam);
  const uniforms = ctx.programs?.worldRim?._uniforms;
  if (!view || !uniforms?.uVesperPose) return;
  // After the Lift, frame the real map shell. Its distant, drifting
  // debris must not cross in front of characters at the window.
  const world = worlds.get(ctx);
  const broken = view.fractured ? world : undefined;
  let mesh = broken?.mesh ?? intactWorlds.get(ctx);
  const gl = ctx.gl;
  if (!mesh) {
    mesh = uploadMesh(gl, buildIntactVesper());
    delete mesh.vertices;
    delete mesh.indices;
    intactWorlds.set(ctx, mesh);
  }
  const count = broken?.firstParticle ?? mesh.indexCount;
  gl.uniformMatrix4fv(uniforms.uVesperPose, false, view.matrix);
  gl.uniform3fv(uniforms.uHomeworldStone, world?.tint ?? slate);
  gl.bindVertexArray(mesh.vao);
  gl.drawElements(gl.TRIANGLES, count, mesh.indexType || gl.UNSIGNED_INT, 0);
  gl.uniformMatrix4fv(uniforms.uVesperPose, false, noPlanet);
  ctx._stats.drawCalls++;
  ctx._stats.triangles += count / 3;
}

export function buildHomeworld(width: number) {
  const mesh = new OrbitMesh(),
    rng = new SeededRNG(594143);
  const profile = faultProfile(width);
  const lip = surface(mesh, rng, profile);
  const rock = new MeshBuilder();
  strata(rock, rng, lip, width);
  mesh.append(rock);
  districts(mesh, profile);
  spires(mesh, rng, profile);
  const debris = new MeshBuilder();
  fragments(debris, lip);
  mesh.append(debris);
  const firstParticle = mesh.indexLength;
  const particles = new MeshBuilder();
  wreckage(particles, rng);
  mesh.append(particles);
  return { ...mesh.build(), firstParticle };
}

export function releaseHomeworld(ctx: RendererContext, dispose: boolean) {
  const intact = intactWorlds.get(ctx);
  if (intact && dispose) destroyMesh(ctx.gl, intact);
  intactWorlds.delete(ctx);
  const w = worlds.get(ctx);
  if (w && dispose) destroyMesh(ctx.gl, w.mesh);
  worlds.delete(ctx);
}
// Upload once during map loading, away from the first camera pan. Only
// the plate dimensions affect the mesh, so it survives same-size restarts.
export function prepareHomeworld(ctx: RendererContext, width: number, map: RenderMapLike, stone: Point) {
  const old = worlds.get(ctx);
  const ground = resolveThemeGroundColors(map);
  const tint: Point = ground.hasThemeGround
    ? [(stone[0] + ground.primary[0]) * 0.5, (stone[1] + ground.primary[1]) * 0.5, (stone[2] + ground.primary[2]) * 0.5]
    : stone;
  if (old?.width === width) {
    old.tint = tint;
    return;
  }
  if (old) releaseHomeworld(ctx, true);
  const data = buildHomeworld(width);
  const mesh = uploadMesh(ctx.gl, data);
  delete mesh.vertices;
  delete mesh.indices;
  worlds.set(ctx, {
    width,
    mesh,
    tint,
    origin: [width * 0.5 + 733, -2116, width * 0.5 - 159],
    firstParticle: data.firstParticle,
  });
}
// The plane through the eye and a map edge divides the exposed sky from
// the cone hidden behind terrain. Place the test edge below the deepest
// rim (-27) and keep the full mesh whenever the eye is outside that edge.
function clearsEdge(eye: number, center: number, height: number, depth: number) {
  return eye <= 0 || height * center + eye * depth <= CITY_SPHERE * Math.hypot(eye, height);
}
export function drawHomeworld(ctx: RendererContext, lift: PentadLift | null = null) {
  const w = worlds.get(ctx);
  if (!w || !ctx._uboSyncedCam) return;
  const bounds = ctx._ambientCullBounds;
  if (bounds && bounds.minX > 0 && bounds.minZ > 0 && bounds.maxX < w.width && bounds.maxZ < w.width) return;
  const [x, y, z] = ctx._uboSyncedCam.eye;
  const position = lift ? liftedHomeworldOrigin(w.origin, w.width, radius, lift) : w.origin;
  const [cx, cy, cz] = position;
  const width = w.width,
    height = y + 32,
    depth = -cy - 32;
  const exposed =
    lift !== null ||
    !bounds ||
    (bounds.minX <= 0 && clearsEdge(x, cx, height, depth)) ||
    (bounds.maxX >= width && clearsEdge(width - x, width - cx, height, depth)) ||
    (bounds.minZ <= 0 && clearsEdge(z, cz, height, depth)) ||
    (bounds.maxZ >= width && clearsEdge(width - z, width - cz, height, depth));
  // Ejecta lives at the tail of the same index buffer. It can still be
  // silhouetted against the stars when the parent planet is fully hidden.
  const first = exposed ? 0 : w.firstParticle;
  const count = w.mesh.indexCount - first;
  const gl = ctx.gl;
  const origin = ctx.programs?.worldRim?._uniforms.uHomeworldOrigin;
  if (origin) gl.uniform3fv(origin, position);
  const tint = ctx.programs?.worldRim?._uniforms.uHomeworldStone;
  if (tint) gl.uniform3fv(tint, w.tint);
  gl.bindVertexArray(w.mesh.vao);
  gl.drawElements(gl.TRIANGLES, count, w.mesh.indexType, first * (w.mesh.indexType === gl.UNSIGNED_SHORT ? 2 : 4));
  ctx._stats.drawCalls++;
  ctx._stats.triangles += count / 3;
}
