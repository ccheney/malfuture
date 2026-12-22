/** The Directorate builds its fleet around faceted pearl fairings over dark, exposed keels. */
import { MeshBuilder } from '../../../engine/meshBuilder.js';
import type { MaterialDef as Mat, ModelFactoryHelpers, ModelPart, Vec3Tuple as V } from '../../models.js';
import { createAureliaPalette, type AureliaPalette } from '../../buildings/aurelia/palette.js';
import { lathe, sides } from '../../buildings/aurelia/architecture.js';
import { skin, soften } from '../../buildings/aurelia/sculpt.js';

export { MeshBuilder, sides };
export { hoop, lathe, radial, shell } from '../../buildings/aurelia/architecture.js';
export { bone, glasshouse, plate, skin } from '../../buildings/aurelia/sculpt.js';
export type { Mat, V };

export function workshop(ctx: ModelFactoryHelpers) {
  const P = createAureliaPalette(ctx.M);
  // Infantry stand a little over drawing size, so their armour stays legible beside the vehicles.
  function unit(id: string, radius: number, size = 1) {
    const groups: Record<string, { mesh: MeshBuilder; pivot: V; parent: string | null }> = {};
    function part(role: string, pivot: V, parent: string | null = null) {
      const mesh = new ctx.MeshBuilder();
      groups[role] = { mesh, pivot, parent };
      return mesh;
    }
    function finish(feedPath?: [V, V, V]) {
      const parts: Record<string, ModelPart> = {};
      for (const [role, { mesh, pivot, parent }] of Object.entries(groups)) {
        const [x, y, z] = pivot;
        const sized = size === 1 ? mesh : new ctx.MeshBuilder();
        if (sized !== mesh) sized.merge(mesh, { pos: [0, 0, 0], rot: [0, 0, 0], scale: [size, size, size] });
        parts[role] = ctx.makePart(soften(sized), [x * size, y * size, z * size], parent);
      }
      return ctx.makeModel(id, parts, { faction: 'aurelia', radius, ...(feedPath && { feedPath }) });
    }
    return { P, body: part('body', [0, 0, 0]), part, finish };
  }
  return unit;
}

export type Forge = ReturnType<typeof workshop>;
export type Craft = ReturnType<Forge>;
export type Paint = AureliaPalette;
export function side(s: number) {
  return s < 0 ? 'L' : 'R';
}

// Sweep hexagonal sections from stern to bow. Top panels, chines, and keel meet
// along continuous edges. An optional paint change starts on a section's aft side.
type Station = [z: number, halfWidth: number, bottom: number, top: number, dx?: number, paint?: Mat];
export function fairing(m: MeshBuilder, x: number, rows: Station[], top: Mat, flank: Mat, keel: Mat, stripe?: Mat) {
  function profile([z, w, b, t, dx = 0]: Station): V[] {
    const c = x + dx,
      mid = b + (t - b) * 0.44;
    return [
      [c - w * 0.72, b, z],
      [c + w * 0.72, b, z],
      [c + w, mid, z],
      [c + w * 0.64, t, z],
      [c - w * 0.64, t, z],
      [c - w, mid, z],
    ];
  }
  function cap(p: V[], dir: number) {
    for (let i = 1; i < 5; i++) m.addTriangle(p[0], p[i], p[i + 1], null, null, null, keel, [0, 0, dir]);
  }
  function line(p: V[], s: number): V {
    const [a, y, z] = p[4];
    return [a + (p[3][0] - a) * (0.5 + s * 0.145), y + 0.003, z];
  }
  let a = profile(rows[0]);
  cap(a, -1);
  for (let i = 1; i < rows.length; i++) {
    const b = profile(rows[i]),
      deck = rows[i][5] ?? top;
    for (let j = 0; j < 6; j++) {
      const k = (j + 1) % 6;
      m.addQuad(a[j], a[k], b[k], b[j], j === 3 ? deck : j === 2 || j === 4 ? flank : keel);
    }
    if (stripe) m.addQuad(line(a, -1), line(b, -1), line(b, 1), line(a, 1), stripe);
    a = b;
  }
  cap(a, 1);
}

// A yacht hull. Each frame has a flat keel, a widest beam, a gunwale and a narrower crowned deck, so the
// topsides, shoulders and deck can each carry their own colour from bow to stern.
type Frame = [z: number, beam: number, keel: number, water: number, gunwale: number, deck: number, dx?: number];
export interface Livery {
  deck: Mat;
  shoulder: Mat;
  side: Mat;
  keel: Mat;
}
export function hull(m: MeshBuilder, x: number, rows: Frame[], { deck, shoulder, side, keel }: Livery, crown = 0.46) {
  const panels = [keel, keel, side, shoulder, deck, shoulder, side, keel];
  const loops = rows.map(([z, w, y0, y1, y2, y3, dx = 0]): V[] => {
    const c = x + dx;
    return [
      [c - w * 0.5, y0, z],
      [c + w * 0.5, y0, z],
      [c + w, y1, z],
      [c + w * 0.86, y2, z],
      [c + w * crown, y3, z],
      [c - w * crown, y3, z],
      [c - w * 0.86, y2, z],
      [c - w, y1, z],
    ];
  });
  skin(m, loops, (_, i) => (i < 0 ? keel : panels[i]));
}

// Uprights with a changing rake, for fins, limbs and gilded arches.
type Level = [y: number, x: number, z: number, width: number, depth: number, material?: Mat];
export function spar(m: MeshBuilder, levels: Level[], mat: Mat, face?: Mat) {
  function section([y, x, z, w, d]: Level): V[] {
    return [
      [x - w / 2, y, z - d / 2],
      [x + w / 2, y, z - d / 2],
      [x + w / 2, y, z + d / 2],
      [x - w / 2, y, z + d / 2],
    ];
  }
  let a = section(levels[0]);
  m.addQuad(a[0], a[1], a[2], a[3], mat);
  for (let i = 1; i < levels.length; i++) {
    const b = section(levels[i]),
      paint = levels[i][5] ?? mat;
    for (let j = 0; j < 4; j++) {
      const k = (j + 1) % 4;
      m.addQuad(a[j], b[j], b[k], a[k], j === 2 && face ? face : paint);
    }
    a = b;
  }
  m.addQuad(a[0], a[3], a[2], a[1], levels[levels.length - 1][5] ?? mat);
}

// A swept airfoil with a knife-edge gold leading strip and a dark trailing edge.
// Sections run from root to tip on either side.
type Span = [x: number, y: number, back: number, front: number, thickness: number, material?: Mat];
export function foil(m: MeshBuilder, s: number, rows: Span[], top: Mat, edge: Mat, under: Mat) {
  function section([x, y, b, f, h]: Span): V[] {
    const t = Math.min(h * 0.65, (f - b) * 0.36);
    return [
      [s * x, y - h / 2, b],
      [s * x, y + h / 2, b],
      [s * x, y + h / 2, f - t],
      [s * x, y - h * 0.12, f],
      [s * x, y - h / 2, f - t],
    ];
  }
  function cap(a: V[], dir: number) {
    for (let j = 1; j < 4; j++) m.addTriangle(a[0], a[j], a[j + 1], null, null, null, edge, [s * dir, 0, 0]);
  }
  let a = section(rows[0]);
  cap(a, -1);
  for (let i = 1; i < rows.length; i++) {
    const b = section(rows[i]);
    for (let j = 0; j < 5; j++) {
      const k = (j + 1) % 5,
        mat = j === 1 ? (rows[i][5] ?? top) : j === 2 || j === 3 ? edge : under;
      if (s > 0) m.addQuad(a[j], a[k], b[k], b[j], mat);
      else m.addQuad(a[j], b[j], b[k], a[k], mat);
    }
    a = b;
  }
  cap(a, 1);
}

// Rotate a stepped radial profile to face the nose (+Z).
export function lens(m: MeshBuilder, x: number, y: number, n: number, rows: Parameters<typeof lathe>[4]) {
  const component = new MeshBuilder();
  lathe(component, 0, 0, n, rows);
  m.merge(component, x, y, 0, Math.PI / 2);
}

/** Cylindrical equatorial band on a turntable, dark bearing under a gold rim. */
export function bearing(m: MeshBuilder, P: Paint, y: number, r: number, z = 0) {
  lathe(m, 0, z, 10, [
    [y - 0.115, r * 0.83],
    [y - 0.046, r, P.navyDeep],
    [y - 0.017, r, P.gold],
    [y + 0.028, r * 0.8, P.navySlate],
  ]);
}

export function crown(m: MeshBuilder, P: Paint, y: number, z: number, r: number, x = 0) {
  lathe(m, x, z, 8, [
    [y - 0.04, r],
    [y + 0.01, r, P.goldDeep],
    [y + 0.026, r * 0.9, P.gold],
    [y + 0.026, r * 0.68, P.navy],
    [y + r * 0.49, r * 0.3, P.solarisGlow],
  ]);
}

/** Yacht glazing: a dark fairing behind, a gilded hoop, tinted side glass and one bright raked windshield. */
export function canopy(
  m: MeshBuilder,
  P: Paint,
  x: number,
  y: number,
  back: number,
  front: number,
  w: number,
  h: number
) {
  const z = front - back;
  const rows: [t: number, width: number, top: number, sill: number][] = [
    [0, 0.5, 0.34, 0],
    [0.27, 0.95, 0.95, 0],
    [0.36, 1, 1, 0],
    [0.6, 0.98, 0.88, 0],
    [1, 0.46, 0.1, -0.24],
  ];
  const loops = rows.map(([t, k, top, sill]): V[] => {
    const at = back + z * t,
      roof = y + h * top,
      low = y + h * sill,
      mid = low + (roof - low) * 0.45;
    return [
      [x - w * k * 0.92, low, at],
      [x + w * k * 0.92, low, at],
      [x + w * k, mid, at],
      [x + w * k * 0.58, roof, at],
      [x - w * k * 0.58, roof, at],
      [x - w * k, mid, at],
    ];
  });
  skin(m, loops, (band, i) => {
    if (i < 1) return P.goldDeep;
    if (band < 2) return band ? P.gold : P.navy;
    if (i === 1 || i === 5) return P.navy;
    return band === 3 ? P.solarisGlow : P.solarisSoft;
  });
}

/** Aft-facing drive. A flared gold bell wraps a lit throat, and the cowl carries the team colour forward. */
export function thruster(m: MeshBuilder, P: Paint, [x, y, z]: V, r: number, length: number, cowl: Mat, n = 10) {
  const jet = new MeshBuilder();
  lathe(jet, 0, 0, n, [
    [-length * 1.12, r * 0.1],
    [-length * 0.96, r * 0.52, P.gold],
    [-length * 0.54, r * 0.94, cowl],
    [-r * 0.36, r, cowl],
    [-r * 0.28, r * 1.13, P.gold],
    [r * 0.24, r * 1.06, P.gold],
    [r * 0.24, r * 0.82, P.goldDeep],
    [-r * 0.1, r * 0.7, P.navyDeep],
    [-r * 0.09, r * 0.66, P.solarisGlow],
  ]);
  m.merge(jet, x, y, z, -Math.PI / 2);
}

/** The house livery: white topsides over a navy keel, with a gilded sheer line from bow to stern. */
export function yacht(P: Paint, deck: Mat = P.pearlBright, side: Mat = P.pearl): Livery {
  return { deck, shoulder: P.gold, side, keel: P.navy };
}

/** Side-mounted gravity drives. The undercut along each pontoon exposes a continuous band of light. */
export function runners(
  { body: m, P }: Craft,
  x: number,
  w: number,
  back: number,
  front: number,
  height: number,
  sweep = 0
) {
  const z = front - back;
  for (const s of sides) {
    const q = s * x,
      dx = s * sweep;
    fairing(
      m,
      q,
      [
        [back + 0.1 * z, 0.61 * w, 0.17, 0.32],
        [back + 0.24 * z, 0.96 * w, 0.13, 0.34, dx * 0.11],
        [back + 0.73 * z, 0.88 * w, 0.13, 0.33, dx * 0.69],
        [front - 0.07 * z, 0.4 * w, 0.24, 0.33, dx],
      ],
      P.navy,
      P.solarisSoft,
      P.navyDeep
    );
    hull(
      m,
      q,
      [
        [back + 0.06 * z, 0.7 * w, 0.24, 0.31, height - 0.13, height - 0.08],
        [back + 0.22 * z, w, 0.21, 0.29, height - 0.07, height - 0.02, dx * 0.05],
        [back + 0.55 * z, 0.96 * w, 0.22, 0.3, height - 0.1, height - 0.055, dx * 0.42],
        [back + 0.87 * z, 0.72 * w, 0.25, 0.31, height - 0.18, height - 0.145, dx * 0.9],
        [front, 0.14 * w, 0.3, 0.32, 0.34, 0.35, dx],
      ],
      yacht(P),
      0.64
    );
    thruster(m, P, [q, height - 0.13, back + 0.02], w * 0.92, z * 0.3, P.factionPanel);
    m.addBox(q + dx, 0.326, front - 0.012, w * 0.24, 0.034, 0.05, P.solarisGlow);
  }
}

/** Moving ribbon of blue light in the wake of each drive. */
export function wake({ P, part }: Craft, x: number, y: number, z: number, w: number, reach: number) {
  const m = part('exhaust', [0, y, z]);
  for (const s of sides) {
    fairing(
      m,
      s * x,
      [
        [-reach, w * 0.12, -0.009, 0.009],
        [-reach * 0.28, w * 0.88, -0.018, 0.018],
        [0, w, -0.023, 0.023, 0, P.solarisGlow],
      ],
      P.solarisSoft,
      P.solarisSoft,
      P.solarisGlow
    );
  }
}

/** Swept rudders with separately driven roots. */
export function rudders({ P, part }: Craft, x: number, y: number, z: number, h: number, rake: number, span: number) {
  for (const s of sides) {
    const fin = part('fin' + side(s), [s * x, y, z]);
    spar(
      fin,
      [
        [-0.05, 0, 0, 0.089, rake * 1.58],
        [h * 0.32, s * span * 0.45, -rake * 0.25, 0.08, rake * 1.27],
        [h * 0.86, s * span * 0.94, -rake * 0.84, 0.047, rake * 0.72, P.factionPanel],
        [h, s * span, -rake, 0.039, rake * 0.58, P.gold],
      ],
      P.navy,
      P.pearlBright
    );
  }
}
