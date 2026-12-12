import {
  axle,
  bar,
  cab,
  caution,
  fold,
  hand,
  hull,
  rig,
  sides,
  stack,
  tooth,
  type Point,
  type Rig,
  type Shop,
} from './garage.js';
import { tracks } from './chassis.js';

// Open, double-skinned skip. The bottom of the load lies exactly on the floor.
function skip(g: Rig, z: number, y: number, scrap: boolean) {
  const { body: m, part, p } = g;
  const w = scrap ? 1.076 : 0.898,
    d = scrap ? 0.812 : 0.672;
  const h = scrap ? 0.383 : 0.301;
  m.addBox(0, y - 0.047, z, w, 0.094, d, p.sootIron);
  for (const s of sides) {
    const x = s * w * 0.5;
    m.addBox(x, y + h * 0.47, z, 0.072, h * 1.102, d + 0.037, { ...p.primer, rot: [0, 0, -s * 0.251] });
    m.addBox(x + s * 0.128 * h, y + h, z, 0.09, 0.054, d + 0.089, scrap ? p.ochre : p.rustOrange);
    m.addBox(0, y + h * 0.437, z + s * d * 0.5, w + 0.054, h * 0.94, 0.056, p.rustPlate);
    m.addBox(0, y + h * 0.958, z + s * d * 0.5, w + 0.052, 0.091, 0.067, p.oiledSteel);
    m.addBox(x * 0.741, y + h * 0.304, z - 0.5 * d - 0.031, 0.12, 0.054, 0.026, p.warningRed);
    for (const t of sides) {
      bar(m, [x + s * 0.003, y - 0.03, z + t * d * 0.297], [x + s * h * 0.23, y + h, z + t * d * 0.297], 0.057, p.zinc);
    }
  }
  const load = part('cargo', [0, y, z]);
  let i = 0;
  for (const a of [-1, 0, 1])
    for (const b of [-1, 0, 1]) {
      const x = a * w * 0.291,
        v = b * d * 0.275;
      const peak = h * (a === 0 && b === 0 ? 1.72 : 1.17 + 0.292 * Math.sin(i * 4.3));
      if (scrap) {
        const alloy = [p.zinc, p.oiledSteel, p.rustPlate, p.corrugatedTin][i % 4];
        if (i % 2 === 1) {
          load.addCylinder(x, peak / 2, v, 0.122, 0.094, peak, 6, { ...alloy, topOffsetZ: 0.071, capBottom: false });
        } else {
          fold(
            load,
            x,
            0.286,
            [
              [v - 0.145, 0],
              [v + 0.131, 0],
              [v + 0.115, peak * 0.745],
              [v + 0.033, peak],
              [v - 0.137, peak * 0.85],
            ],
            alloy
          );
        }
      } else {
        const pale = {
          ...p.chalkStencil,
          color: [0.955, 0.983, 1] as Point,
          emissive: i % 2 ? 0.43 : 0.27,
          specHatch: 0.61,
        };
        load.addPrism(x, peak / 2, v, 5, 0, 0.19, peak, {
          ...pale,
          capBottom: false,
          angleOffset: i,
          topOffsetX: 0.054 * Math.cos(i * 4),
          topOffsetZ: 0.051 * Math.sin(i * 3.4),
        });
      }
      i++;
    }
}

function dozer(shop: Shop) {
  const g = rig(shop),
    { body: m, part, p } = g;
  tracks(g, 0.522, -0.067, 0.24, 1.366, 0.369);
  hull(m, 0, 0.308, -0.014, 0.864, 0.239, 1.366, 0.107, p.scrapIron, 0.983);
  skip(g, -0.368, 0.452, false);
  cab(m, p, -0.324, 0.406, 0.252, 0.387, 0.462, 0.459, p.rustOrange);
  stack(m, p, 0.426, 0.412, 0.088, 0.522, 0.069);
  stack(m, p, 0.295, 0.418, 0.073, 0.416, 0.054);
  // Toothed roller between end bearings, with the upper throat open to the bin.
  for (const s of sides) {
    const x = s * 0.393;
    fold(
      m,
      x,
      0.112,
      [
        [0.42, 0.352],
        [0.795, 0.313],
        [0.882, 0.535],
        [0.753, 0.7],
        [0.376, 0.574],
      ],
      p.rustOrange,
      p.rustPlate
    );
    m.addCylinder(x, 0.519, 0.723, 0.117, 0.117, 0.143, 8, { ...p.oiledSteel, axis: 'x' });
    bar(m, [s * 0.261, 0.477, 0.717], [s * 0.261, 0.653, -0.042], 0.061, p.zinc);
  }
  fold(
    m,
    0,
    0.504,
    [
      [0.015, 0.468],
      [0.616, 0.382],
      [0.694, 0.481],
      [0.015, 0.654],
    ],
    p.sootIron
  );
  for (let j = 0; j < 4; j++) m.addBox(0, 0.629 - 0.033 * j, 0.145 + j * 0.12, 0.478, 0.026, 0.035, p.scrapIron);
  const drum = part('cutter', [0, 0.519, 0.723]);
  drum.addCylinder(0, 0, 0, 0.148, 0.148, 0.709, 8, { ...p.scrapIron, axis: 'x' });
  for (let k = 0; k < 6; k++) {
    const angle = (Math.PI * k) / 3,
      y = 0.15 * Math.cos(angle),
      z = 0.15 * Math.sin(angle);
    for (const s of sides) {
      drum.addBox(s * 0.164, y, z, 0.27, 0.088, 0.061, { ...(k % 2 ? p.zinc : p.ochre), rot: [angle, s * 0.21, 0] });
    }
  }
  const scoop = part('scoop', [0, 0.327, 0.39]);
  for (const s of sides) {
    const x = 0.609 * s;
    bar(scoop, [x, 0, 0], [x, -0.182, 0.574], 0.09, p.oiledSteel, 0.115);
    fold(
      scoop,
      x,
      0.1,
      [
        [0.357, -0.196],
        [0.831, -0.252],
        [0.657, 0.042],
        [0.412, 0.096],
      ],
      p.rustOrange,
      p.hazardAmber
    );
    scoop.addCylinder(x, -0.002, 0, 0.083, 0.083, 0.126, 6, { ...p.weldedBrass, axis: 'x' });
  }
  fold(
    scoop,
    0,
    1.18,
    [
      [0.553, -0.219],
      [0.817, -0.25],
      [0.805, -0.18],
      [0.55, -0.145],
    ],
    p.scrapIron,
    p.zinc
  );
  scoop.addBox(0, -0.189, 0.786, 1.248, 0.093, 0.082, p.oiledSteel);
  caution(scoop, p, 0, -0.188, 0.83, 1.191, 0.063, 10);
  for (let i = -3; i <= 3; i++)
    tooth(scoop, [i * 0.185, -0.198, 0.807], [i * 0.192, -0.261, 0.933], 0.143, 0.077, p.zinc);
  return g.finish('harvester', 0.92, [
    [0, 0.151, 1.225],
    [0, 0.622, 0.853],
    [0.059, 0.918, -0.358],
  ]);
}

function picker(shop: Shop) {
  const g = rig(shop),
    { p, body: m, part } = g;
  for (const [i, z] of [-0.656, -0.074, 0.566].entries()) axle(g, i, 0.586, z, 0.286, 0.266, p.hazardAmber);
  hull(m, 0, 0.406, -0.022, 0.98, 0.312, 1.748, 0.134, p.scrapIron, 1.041, 0, p.primer);
  skip(g, -0.475, 0.575, true);
  for (const s of sides) {
    m.addBox(0.558 * s, 0.578, -0.013, 0.351, 0.068, 1.556, p.rustPlate);
    m.addBox(0.55 * s, 0.62, 0.387, 0.311, 0.054, 0.523, p.rustOrange);
    m.addBox(0.53 * s, 0.504, 0.793, 0.143, 0.069, 0.073, p.weldArc);
    bar(m, [0.509 * s, 0.598, 0.082], [0.596 * s, 0.298, 0.86], 0.08, p.ochre);
  }
  cab(m, p, 0.438, 0.633, 0.36, 0.387, 0.411, 0.449);
  stack(m, p, -0.466, 0.6, 0.152, 0.501, 0.076);
  stack(m, p, -0.566, 0.599, 0.305, 0.391, 0.058);
  m.addCylinder(0, 0.648, 0.207, 0.225, 0.244, 0.166, 8, p.oiledSteel);
  const crane = part('crane', [0, 0.716, 0.207]);
  crane.addCylinder(0, 0.055, 0, 0.191, 0.211, 0.121, 7, p.rustOrange);
  const knee: Point = [0, 0.689, 0.293],
    tip: Point = [0, 0.424, 0.912];
  bar(crane, [0, 0.068, 0], knee, 0.201, p.hazardAmber, 0.167);
  bar(crane, knee, tip, 0.136, p.rustOrange, 0.149);
  bar(crane, [0, 0.134, 0.164], [0, 0.463, 0.479], 0.063, p.zinc);
  for (const s of sides) {
    const x = s * 0.094;
    bar(crane, [x, 0.215, 0.008], [x, 0.716, 0.264], 0.04, p.scrapIron);
    bar(crane, [x, 0.692, 0.27], [x, 0.477, 0.843], 0.037, p.zinc);
  }
  crane.addCylinder(...knee, 0.111, 0.111, 0.268, 7, { ...p.scrapIron, axis: 'x' });
  crane.addCylinder(...tip, 0.096, 0.096, 0.242, 7, { ...p.oiledSteel, axis: 'x' });
  for (const s of sides) bar(crane, [s * 0.081, 0.424, 0.912], [s * 0.115, -0.251, 0.818], 0.029, p.sootIron);
  crane.addBox(0, -0.252, 0.837, 0.424, 0.131, 0.157, p.hazardAmber);
  caution(crane, p, 0, -0.252, 0.917, 0.363, 0.078, 4);
  // Two tines suspended from the rotating yoke. The fork sweeps through the feed path.
  for (const s of sides) {
    const jaw = part('jaw' + hand(s), [s * 0.117, -0.25, 0.843], 'crane');
    bar(jaw, [0, 0, 0], [s * 0.163, -0.126, 0.171], 0.083, p.oiledSteel, 0.096);
    bar(jaw, [s * 0.163, -0.126, 0.171], [s * 0.129, -0.225, 0.269], 0.082, p.rustOrange);
    tooth(jaw, [s * 0.128, -0.22, 0.248], [-s * 0.058, -0.253, 0.319], 0.099, 0.083, p.zinc);
  }
  return g.finish('salvager', 0.92, [
    [0.151, 0.141, 1.225],
    [0.044, 0.768, 1.375],
    [-0.191, 1.206, -0.469],
  ]);
}

export function buildCollectors(shop: Shop) {
  return { harvester: dozer(shop), salvager: picker(shop) };
}
