import { SPIN_PART } from '../../engine/meshBuilder.js';
import type { CpuMesh, ModelMap } from '../models.js';
import { blade, bone, bud, fern, olive, petals, pigment, ramp, type Point, type Ramp } from './landscape/shapes.js';
import { amber, blue, brass, install, iron, mint, solar, steel, type Workshop } from './workshop.js';
import { farmsteads } from './farmland/farmsteads.js';

const barley = ramp('#725330', '#be822b', '#e0b73e', '#ffe38a');
const rye = ramp('#66422f', '#977234', '#cfa742', '#f4ce63');
const ash = ramp('#372939', '#754745', '#ba7151', '#d28f64');
const mauve = ramp('#372f52', '#9054a5', '#c784df', '#fed8fd');
const frost = ramp('#326367', '#67948e', '#bddad0', '#fff2cf');
const algae = ramp('#1e4346', '#267673', '#68aaa1', '#cdebbd');
const cinder = pigment('#432e36'),
  rot = pigment('#a9467b');

// Each tile spans exactly two world units. Share width, height and placement
// at both ends of each row. Only the interior is disturbed by the wind.
const rows = [-2 / 3, 0, 2 / 3];
function wave(row: number, j: number, form: number) {
  return Math.sin(2.76 * j + row * 4.15 + form * 1.869);
}

function ridge(m: Workshop, x: number, row: number, form: number, palette: Ramp, steps: number, w: number, h: number) {
  function slice(i: number): [Point, Point, Point] {
    const end = i === 0 || i === steps;
    const ripple = end ? 0 : wave(row, i, form);
    const z = -1 + (2 * i) / steps,
      dx = x + 0.048 * ripple;
    return [
      [x - w + 0.031 * ripple, -0.067, z],
      [dx, h * (1 + 0.243 * ripple), z],
      [x + w + 0.03 * ripple, -0.067, z],
    ];
  }
  let a = slice(0);
  m.addTriangle(a[0], a[1], a[2], null, null, null, palette[0]);
  for (let i = 1; i <= steps; i++) {
    const b = slice(i);
    m.addQuad(a[0], b[0], b[1], a[1], palette[1]);
    m.addQuad(a[1], b[1], b[2], a[2], palette[2]);
    a = b;
  }
  m.addTriangle(a[0], a[2], a[1], null, null, null, palette[0]);
}

function grain(m: Workshop, form: number) {
  rows.forEach((x, row) => {
    const colors = (row + form) % 3 === 0 ? rye : barley;
    ridge(m, x, row, form, colors, 4, 0.3, 0.197);
    for (let j = 0; j < 9; j++) {
      const bend = wave(row, j, form),
        z = (j - 4) * 0.211 + 0.066 * bend;
      const dx = x + 0.092 * (j % 2 ? 1 : -1) + 0.025 * bend;
      const a: Point = [dx - 0.156, 0.025, z - 0.084 * bend],
        b: Point = [dx + 0.124, 0.036, z + 0.084 * bend];
      const top: Point = [dx + 0.067 + 0.072 * bend, 0.417 + 0.111 * bend, z - 0.087];
      const start = m.vertexCount;
      m.addTriangle(a, b, top, null, null, null, colors[j % 3 === 1 ? 2 : 3]);
      m.addTriangle(b, a, top, null, null, null, colors[2]);
      m.markSpinRange(start, SPIN_PART.PENDULUM, dx, 0.029);
    }
  });
}

function tea(m: Workshop, form: number) {
  rows.forEach((x, row) => {
    const colors = (row + form) % 3 === 1 ? fern : olive;
    // Broad shoulders, a broken lime-green crest and a dark band beneath.
    function slice(i: number): Point[] {
      const n = i === 0 || i === 3 ? 0 : wave(row, i, form);
      const z = -1 + (i * 2) / 3,
        mid = x + 0.042 * n;
      return [
        [x - 0.258, -0.062, z],
        [mid - 0.207, 0.227 + n * 0.062, z],
        [mid, 0.342 + n * 0.079, z],
        [mid + 0.191, 0.251 - n * 0.041, z],
        [x + 0.258, -0.062, z],
      ];
    }
    let a = slice(0);
    for (let j = 1; j < 4; j++) m.addTriangle(a[0], a[j], a[j + 1], null, null, null, colors[0]);
    for (let i = 1; i <= 3; i++) {
      const b = slice(i);
      for (let j = 0; j < 4; j++) {
        const light = j === 1 ? 2 : j === 2 ? 3 : 1;
        m.addQuad(a[j], b[j], b[j + 1], a[j + 1], colors[light]);
      }
      a = b;
    }
    for (let j = 1; j < 4; j++) m.addTriangle(a[0], a[j + 1], a[j], null, null, null, colors[0]);
    const z = wave(row, 0, form) * 0.696;
    blade(m, [x, 0.28, z], row + form, 0.227, 0.211, 0.095, 0.047, colors, true);
  });
}

function flowers(m: Workshop, form: number) {
  rows.forEach((x, row) => {
    ridge(m, x, row, form, fern, 3, 0.299, 0.279);
    const tint = [mauve, petals, barley, mauve][(row + form) % 4];
    for (let j = 0; j < 4; j++) {
      if (row === form % 3 && j === form) continue;
      const bend = wave(row, j, form),
        z = -0.751 + j * 0.494 + 0.076 * bend;
      const dx = x + bend * 0.075,
        height = 0.366 + 0.081 * bend;
      const center: Point = [dx, 0.169, z];
      const rim: Point[] = [];
      for (let k = 0; k < 4; k++) {
        const a = bend + (k * Math.PI) / 2;
        rim.push([dx + Math.cos(a) * 0.166, height + 0.025 * (k % 2), z + Math.sin(a) * 0.163]);
      }
      for (let k = 0; k < 4; k++) {
        m.addTriangle(center, rim[k], rim[(k + 1) % 4], null, null, null, tint[1]);
      }
      // A tilted flower head only needs two facets at the strategy zoom.
      m.addQuad(rim[3], rim[2], rim[1], rim[0], j === 2 ? bone : tint[2]);
    }
  });
}

function blight(m: Workshop, form: number) {
  rows.forEach((x, row) => {
    ridge(m, x, row, form, ash, 3, 0.261, 0.094);
    for (let j = 0; j < 3; j++) {
      const curl = wave(row, j, form),
        z = (j - 1) * 0.631 + 0.108 * curl;
      const start: Point = [x + 0.035 * curl, 0.019, z];
      const end: Point = [x + 0.207 * curl, 0.275 + 0.198 * curl, z + 0.102];
      const a: Point = [start[0] - 0.083, start[1], start[2] - 0.062];
      const b: Point = [start[0] + 0.068, start[1], start[2] - 0.047];
      const c: Point = [start[0] + 0.036, start[1], start[2] + 0.119];
      m.addTriangle(a, end, b, null, null, null, cinder);
      m.addTriangle(b, end, c, null, null, null, ash[1]);
      m.addTriangle(c, end, a, null, null, null, ash[3]);
      if (j === (row + form) % 3) bud(m, end, 0.074, 0.071, mauve, 3);
      else {
        const tip: Point = [end[0] - 0.121, end[1] - 0.087, end[2] - 0.085];
        m.addTriangle(a, end, tip, null, null, null, rot);
        m.addTriangle(end, a, tip, null, null, null, cinder);
      }
    }
  });
}

function salt(m: Workshop, form: number) {
  // Brine and mineral crust, open at both ends like the adjoining pans.
  for (let row = 0; row < 2; row++) {
    const x = row - 0.5;
    m.plate(x, 0.037, 0, 0.896, 2, (form + row) % 2 ? algae[1] : frost[1], true);
    for (let j = 0; j < 5; j++) {
      const dx = wave(row, j, form);
      m.plate(
        x + 0.192 * dx,
        0.044,
        -0.75 + 0.37 * j,
        0.16 + 0.113 * Math.abs(dx),
        0.063,
        j % 2 ? algae[2] : frost[2],
        true
      );
    }
    ridge(m, x - 0.33, row, form, frost, 4, 0.137, 0.168);
    const dz = wave(row, 0, form) * 0.509;
    m.addPrism(x + 0.189, 0.134, dz, 5, 0.158, 0.26, 0.241, {
      ...frost[2],
      aspectZ: 1.251,
      capTop: false,
      capBottom: false,
    });
    m.drum(x + 0.189, 0.332, dz, 0.042, 0.161, bone, 5, 0.158, 1.251);
  }
}

// Inexpensive solar trackers. Each tilted row carries its own rails and
// reflection stripe. Two triangular supports sit beneath each long panel.
function trackers(m: Workshop, form: number) {
  for (const x of [-0.5, 0.5]) {
    const pitch = 0.293 + 0.045 * form,
      cells = 4 + (form % 2);
    const at = (u: number, z: number, lift = 0): Point => [x + u, 0.321 + pitch * u + lift, z];
    m.addQuad(at(-0.419, 1), at(0.419, 1), at(0.419, -1), at(-0.419, -1), steel);
    for (let i = 0; i < cells; i++) {
      const z = -1 + (i * 2) / cells + 0.021,
        end = z + 2 / cells - 0.042;
      m.addQuad(
        at(-0.39, end, 0.009),
        at(0.39, end, 0.009),
        at(0.39, z, 0.009),
        at(-0.39, z, 0.009),
        i === form ? blue : solar
      );
    }
    for (const u of [-0.142, 0.137]) {
      m.addQuad(at(u, 1, 0.016), at(u + 0.018, 1, 0.016), at(u + 0.018, -1, 0.016), at(u, -1, 0.016), steel);
    }
    for (const z of [-0.67, 0.67]) {
      const a: Point = [x - 0.351, -0.081, z],
        b: Point = [x + 0.354, -0.081, z];
      m.addTriangle(a, b, at(0, z), null, null, null, iron);
      m.addTriangle(b, a, at(0, z), null, null, null, iron);
    }
    m.addQuad(at(-0.418, 1), at(-0.418, -1), at(-0.418, -1, -0.051), at(-0.418, 1, -0.051), iron);
    m.addQuad(at(0.418, -1), at(0.418, 1), at(0.418, 1, -0.051), at(0.418, -1, -0.051), iron);
    const color = form === 1 ? amber : form === 3 ? brass : mint;
    m.addQuad(
      at(0.372, 0.312, 0.016),
      at(0.411, 0.312, 0.016),
      at(0.411, -0.312, 0.016),
      at(0.372, -0.312, 0.016),
      color
    );
  }
}

const crops = { grain, tea, solar: trackers, salt, blight, flowers };
export const cropTypes: Record<string, string[]> = Object.fromEntries(
  Object.keys(crops).map((name) => [name, Array.from({ length: 4 }, (_, n) => `field_${name}_${n}`)])
);
export const ruralTypes: string[] = Object.keys(farmsteads);

export function buildFarmland(models: ModelMap<CpuMesh>): void {
  for (const [name, build] of Object.entries(crops)) {
    cropTypes[name].forEach((id, n) => install(models, id, (m) => build(m, n)));
  }
  for (const [name, build] of Object.entries(farmsteads)) install(models, name, build);
}
