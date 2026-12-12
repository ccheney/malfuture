import { plateReach } from './fractureOutline.js';
import { type MeshBuilder, type MeshVec3, VERTEX_STRIDE } from '../meshBuilder.js';
import { SeededRNG } from '../math.js';
import {
  Workshop,
  paint,
  ink,
  steel,
  iron,
  copper,
  glass,
  brass,
  porcelain,
  lime,
  mint,
  leaf,
  moss,
  light,
} from '../../assets/environment/workshop.js';

type Point = [number, number, number];
const crust = paint([0.155, 0.138, 0.166]),
  basalt = paint([0.095, 0.1, 0.16]),
  deck = paint([0.242, 0.273, 0.315]);
const fissure = paint([1, 0.207, 0.036], 1.32);
const signal = paint([0.088, 0.656, 1], 1.1),
  gold = paint([1, 0.554, 0.124], 1.05),
  ice = paint([0.64, 0.91, 1], 0.94);

// Detached pieces are fictional city scenery. They contain no references to
// real map lots or owners and remain entirely outside the navigable world.
function flake(m: Workshop, rng: SeededRNG, x: number, y: number, z: number, r: number, garden = false) {
  const n = 8;
  const rings: Point[][] = [[], [], [], []];
  for (let i = 0; i < n; i++) {
    const a = (i + rng.range(-0.23, 0.23)) * ((2 * Math.PI) / n);
    const dx = Math.cos(a) * r * rng.range(0.76, 1.08),
      dz = Math.sin(a) * r * rng.range(0.64, 0.98);
    rings[0].push([x + dx, y, z + dz]);
    rings[1].push([x + dx * 1.06, y - r * rng.range(0.14, 0.35), z + dz * 1.06]);
    rings[2].push([x + dx * 0.84, y - r * rng.range(0.41, 0.74), z + dz * 0.82]);
    rings[3].push([x + dx * 0.36 + r * 0.086, y - r * rng.range(0.78, 1.18), z + dz * 0.39]);
  }
  for (let j = 0; j < n; j++) {
    const k = (j + 1) % n;
    m.addTriangle([x, y, z], rings[0][k], rings[0][j], null, null, null, garden ? leaf : deck);
    m.addTriangle([x + 0.11 * r, y - 1.24 * r, z], rings[3][j], rings[3][k], null, null, null, basalt);
    for (let row = 0; row < 3; row++) {
      const a = rings[row],
        b = rings[row + 1];
      m.addQuad(
        a[k],
        a[j],
        b[j],
        b[k],
        garden ? (row === 0 ? porcelain : row === 1 ? moss : steel) : row === 1 ? crust : row === 2 ? basalt : iron
      );
      if (row === 1 && r > 1.5 && rng.next() > 0.42)
        m.beam(a[j], a[k], 0.031 * rng.range(1, 2.2), garden ? light : fissure);
    }
  }
}

function shell(m: Workshop, rng: SeededRNG, x: number, z: number, w: number, h: number) {
  const levels = rng.int(3, 6),
    lamp = rng.next() < 0.5 ? signal : gold;
  m.course(x, 0, z, w, h, 0.88 * w, w * 0.085, ink);
  for (let i = 0; i < levels; i++) {
    const y = ((i + 0.7) * h) / levels;
    m.box(x, y, z, w * 1.068, (h / levels) * 0.192, w * 0.943, iron);
    if (rng.next() < 0.64) m.box(x, y - 0.045, z, w * 1.08, 0.039, w * 0.96, lamp);
  }
  const s = rng.next() < 0.5 ? 1 : -1;
  m.box(x + s * w * 0.408, h * 0.46, z, w * 0.123, h * 0.92, w * 0.976, steel);
  m.box(x - s * w * 0.26, h * 0.61, z + w * 0.444, w * 0.081, h * 0.53, 0.036, lamp);
  m.box(x, h + 0.049, z, w * 0.78, 0.113, w * 0.68, glass);
  if (rng.next() < 0.67) {
    m.box(x, h + 0.281, z, 0.047, 0.479, 0.045, iron);
    m.box(x, h + 0.546, z, 0.066, 0.093, 0.066, ice);
  } else m.vent(x, h + 0.103, z, w * 0.56, w * 0.56);
}

function brokenWard(rng: SeededRNG, kind: number) {
  const m = new Workshop();
  flake(m, rng, 0, 0, 0, 3.6);
  // Severed elevated road, cut guard rail and a sheared length of power conduit.
  m.box(0, 0.093, 0, 6.56, 0.145, 0.823, ink);
  for (const s of [-1, 1]) {
    m.box(0, 0.175, s * 0.43, 6.84, 0.133, 0.074, steel);
    m.box(0.12, 0.243, s * 0.431, 6.46, 0.021, 0.086, s === 1 ? signal : copper);
    if (kind === 0) shell(m, rng, s * 0.83, -1.28, 1.19, s === 1 ? 5.65 : 3.39);
    if (kind === 1) {
      m.drum(s * 0.83, -0.101, -1.25, 0.69, 1.66, iron, 10, 0.551);
      m.drum(s * 0.83, 0.76, -1.25, 0.712, 0.087, gold, 10);
      m.drum(s * 0.83, 0.877, -1.25, 0.528, 0.163, glass, 10);
      m.box(s * 0.83, 1.57, -1.25, 0.205, 1.34, 0.182, steel);
      m.box(s * 0.83, 2.27, -1.25, 0.18, 0.15, 0.18, fissure);
    }
    if (kind === 2) {
      m.box(-0.833, 1.642, s * 1.25, 0.37, 3.56, 0.361, iron);
      m.box(-0.833, 1.658, s * 1.416, 0.106, 3.211, 0.056, signal);
      m.beam([-0.83, 3.48, s * 1.25], [1.88, 0.31, s * 0.422], 0.061, steel);
    }
    for (let j = 0; j < 3; j++) {
      const end: MeshVec3 = [s * (3.49 + j * 0.095), rng.range(-1.9, -0.5), j * 0.2 - 0.19];
      m.beam([s * 2.59, 0, j * 0.2 - 0.19], end, 0.046, j ? copper : brass);
      m.box(end[0], end[1], end[2], 0.056, 0.106, 0.053, fissure);
    }
  }
  for (let i = -4; i <= 4; i++) m.plate(i * 0.671, 0.172, 0, 0.29, 0.057, brass, true);
  if (kind === 2) m.box(-0.83, 3.448, 0, 0.57, 0.26, 3.46, steel);
  else shell(m, rng, 0.56, 1.318, 1.211, 1.977);
  m.box(-1.072, 0.394, 1.222, 1.427, 0.772, 1.18, iron);
  m.cells(-1.055, 0.787, 1.221, 1.275, 1.05);
  if (kind === 1) m.mast(-1.45, 0.789, 1.65, 2.033);
  return m;
}

// A planted observatory drifting clear of Helios. The three wings are
// terraced sun decks, with a glazed cupola over the courtyard.
function gardenWard(rng: SeededRNG, kind: number) {
  const m = new Workshop();
  flake(m, rng, 0, 0, 0, 3.6, true);
  m.drum(0, 0.075, 0, 2.36, 0.19, porcelain, 10);
  m.drum(0, 0.19, 0, 2.21, 0.06, moss, 10);
  for (let i = 0; i < 3; i++) {
    const a = 2.0944 * i + 0.23,
      x = 1.51 * Math.cos(a),
      z = 1.51 * Math.sin(a);
    const n = 1 + ((i + kind) % 3);
    for (let j = 0; j < n; j++) {
      const y = 0.22 + j * 0.746,
        r = 0.729 - 0.057 * j;
      m.drum(x, y + 0.32, z, r * 0.78, 0.73, glass, 8, r * 0.89);
      m.drum(x, y + 0.595, z, r, 0.163, porcelain, 8, r * 0.96);
      m.drum(x, y + 0.72, z, r * 0.9, 0.107, j === n - 1 ? lime : leaf, 8);
      m.drum(x, y + 0.446, z, r * 0.852, 0.054, light, 8);
    }
    const y = 0.22 + n * 0.746;
    m.drum(x, y + 0.238, z, 0.071, 0.53, brass, 5);
    m.drum(x, y + 0.634, z, 0.262, 0.71, kind === i ? paint([0.97, 0.42, 0.52]) : moss, 7, 0.407);
    m.drum(x, y + 1.055, z, 0.041, 0.274, lime, 6, 0.269);
  }
  m.drum(0, 0.63, 0, 0.77, 0.91, porcelain, 10);
  m.drum(0, 1.11, 0, 0.885, 0.15, brass, 10);
  m.drum(0, 1.382, 0, 0.693, 0.48, glass, 10, 0.813);
  m.drum(0, 1.862, 0, 0.156, 0.49, mint, 10, 0.695);
  for (let i = 0; i < 8; i++) {
    const a = 0.7854 * i,
      x = Math.cos(a),
      z = Math.sin(a);
    m.beam([0.816 * x, 1.138, 0.816 * z], [0.705 * x, 1.63, 0.705 * z], 0.057, brass);
    m.beam([0.705 * x, 1.63, 0.705 * z], [0.12 * x, 2.12, 0.12 * z], 0.06, porcelain);
  }
  m.drum(0, 2.56, 0, 0.024, 1.08, brass, 6, 0.104);
  return m;
}

export interface OrbitSpan {
  x: number;
  z: number;
  first: number;
  end: number;
  altitude?: number;
  radius?: number;
}
export function addOrbitalIslands(mesh: MeshBuilder, spans: OrbitSpan[], world: number, seed: number, garden = false) {
  if (world < 96) return;
  const rng = new SeededRNG((seed ^ 0x61a357) >>> 0);
  const append = (m: Workshop, at: Point, scale: number) => {
    const start = mesh.vertexCount;
    mesh.merge(m, { pos: at, scale, rot: [rng.range(-0.46, 0.46), rng.range(-3.14, 3.14), rng.range(-0.49, 0.49)] });
    for (let i = start * VERTEX_STRIDE; i < mesh._verts.length; i += VERTEX_STRIDE) {
      const v = mesh._verts;
      v[i + 6] = v[i + 11];
      v[i + 7] = at[1];
      v[i + 11] = -5;
      v[i + 12] = at[0];
      v[i + 13] = at[2];
    }
  };
  const count = Math.max(2, Math.round(world / 62));
  for (let face = 0; face < 4; face++)
    for (let j = 0; j < count; j++) {
      // A surviving interchange opposite the distant planet at the south
      // corner gives the foreground a scale reference in the normal view.
      const interchange = face === 3 && j === 0;
      const drift = rng.range(0.13, 0.9),
        along = interchange ? 11 : (world * (j + drift)) / count;
      const near = j % 3 === 1,
        dist = interchange
          ? 14
          : plateReach(face, along / world, world) + (near ? rng.range(13, 19) : rng.range(22, 44)),
        altitude = interchange ? -13 : near ? -rng.range(7, 14) : -rng.range(13, 29);
      const x = [along, world + dist, world - along, -dist][face],
        z = [-dist, along, world + dist, world - along][face];
      const first = mesh.triangleCount * 3;
      const scale = interchange ? 1.06 : near ? rng.range(0.48, 0.79) : rng.range(0.65, 1.14);
      const ward = garden ? gardenWard : brokenWard;
      append(ward(rng, (j + face * 2) % 3), [x, altitude, z], scale);
      for (let k = 0; k < 7; k++) {
        const m = new Workshop();
        flake(m, rng, 0, 0, 0, 1, garden);
        const a = rng.range(0, 6.283),
          r = rng.range(4.6, 8.35);
        append(m, [x + Math.cos(a) * r, altitude + rng.range(-5, 1), z + Math.sin(a) * r], rng.range(0.151, 0.861));
      }
      spans.push({ first, end: mesh.triangleCount * 3, x, z, altitude, radius: 13 });
    }
}
