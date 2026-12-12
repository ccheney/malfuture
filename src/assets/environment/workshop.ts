import { MeshBuilder, BLINK_MODE, type MeshBuildOpts, type MeshVec3 } from '../../engine/meshBuilder.js';
import type { CpuMesh, ModelDef, ModelMap } from '../models.js';

export type Paint = MeshBuildOpts;
export const paint = (color: MeshVec3, emissive = 0, factionMask = 0, specHatch = 0.08): Paint => ({
  color,
  emissive,
  factionMask,
  specHatch,
});
export const ink = paint([0.064, 0.086, 0.117]),
  iron = paint([0.175, 0.219, 0.248], 0, 0, 0.32),
  steel = paint([0.396, 0.478, 0.509], 0, 0, 0.29);
export const porcelain = paint([0.83, 0.795, 0.66]),
  concrete = paint([0.465, 0.453, 0.418]);
export const copper = paint([0.682, 0.304, 0.127]),
  brass = paint([0.89, 0.634, 0.271]),
  cedar = paint([0.438, 0.236, 0.154]);
export const glass = paint([0.083, 0.249, 0.282], 0.064),
  blue = paint([0.198, 0.427, 0.554]),
  solar = paint([0.122, 0.258, 0.412], 0.09);
export const hull = paint([0.24, 0.32, 0.39], 0, 1, 0.26),
  trim = paint([0.67, 0.68, 0.59], 0, 2, 0.17);
export const primary = paint([0.14, 0.94, 1], 0.94, 3),
  secondary = paint([1, 0.42, 0.176], 0.83, 4);
export const amber = paint([1, 0.641, 0.24], 0.53),
  mint = paint([0.29, 0.958, 0.807], 0.62),
  light = paint([1, 0.889, 0.639], 0.75);
export const beacon: Paint = { ...paint([1, 0.13, 0.068], 1.27), blinkMode: BLINK_MODE.BEACON_40CPM };
export const moss = paint([0.215, 0.383, 0.147]),
  lime = paint([0.602, 0.708, 0.19]),
  leaf = paint([0.108, 0.291, 0.184]);
export const soil = paint([0.255, 0.197, 0.145]);

// Everything in a lot is fused in local space. Adding a shopfront or a weather
// station costs geometry, never a per-instance draw call or animation object.
export class Workshop extends MeshBuilder {
  box(x: number, y: number, z: number, w: number, h: number, d: number, m: Paint, yaw = 0, lean = 0, pitch = 0) {
    this.addBox(x, y, z, w, h, d, yaw || lean || pitch ? { ...m, rot: [pitch, yaw, lean] } : m);
  }
  drum(x: number, y: number, z: number, r: number, h: number, m: Paint, n = 8, base = r, aspect = 1) {
    this.addPrism(x, y, z, n, r, base, h, { ...m, capBottom: false, aspectZ: aspect });
  }
  beam(a: MeshVec3, b: MeshVec3, width: number, m: Paint) {
    const dx = b[0] - a[0],
      dy = b[1] - a[1],
      dz = b[2] - a[2];
    this.box(
      (a[0] + b[0]) * 0.5,
      (a[1] + b[1]) * 0.5,
      (a[2] + b[2]) * 0.5,
      width,
      width,
      Math.hypot(dx, dy, dz),
      m,
      Math.atan2(dx, dz),
      0,
      -Math.atan2(dy, Math.hypot(dx, dz))
    );
  }
  // Clipped cornices and chamfered shafts. Omit coincident undersides.
  course(x: number, y: number, z: number, w: number, h: number, d: number, cut: number, m: Paint) {
    const a = w * 0.5,
      b = d * 0.5,
      c = Math.min(cut, a * 0.92, b * 0.92);
    const xs = [-a + c, a - c, a, a, a - c, -a + c, -a, -a],
      zs = [b, b, b - c, -b + c, -b, -b, -b + c, b - c];
    for (let i = 0; i < 8; i++) {
      const j = (i + 1) & 7;
      const p: MeshVec3 = [x + xs[i], y + h, z + zs[i]],
        q: MeshVec3 = [x + xs[j], y + h, z + zs[j]];
      this.addQuad([p[0], y, p[2]], [q[0], y, q[2]], q, p, m);
      this.addTriangle([x, y + h, z], p, q, null, null, null, m);
    }
  }
  // Flat inset tiles on a roof or front wall, with no hidden back faces.
  plate(x: number, y: number, z: number, w: number, h: number, m: Paint, roof = false) {
    const a = w * 0.5,
      b = h * 0.5;
    if (roof) this.addQuad([x - a, y, z + b], [x + a, y, z + b], [x + a, y, z - b], [x - a, y, z - b], m);
    else this.addQuad([x - a, y - b, z], [x + a, y - b, z], [x + a, y + b, z], [x - a, y + b, z], m);
  }
  vent(x: number, y: number, z: number, w: number, d: number, m = steel) {
    this.box(x, y + 0.055, z, w, 0.11, d, m);
    this.plate(x, y + 0.112, z, w * 0.87, d * 0.84, ink, true);
    for (let i = -2; i <= 2; i++) this.plate(x, y + 0.115, z + i * d * 0.161, w * 0.81, d * 0.065, steel, true);
  }
  cells(x: number, y: number, z: number, w: number, d: number, n = 4) {
    this.box(x, y + 0.04, z, w, 0.08, d, iron);
    for (let i = 0; i < n; i++) {
      const cx = x + w * ((i + 0.5) / n - 0.5);
      this.plate(cx, y + 0.084, z, (w * 0.91) / n, d * 0.92, i === 0 ? blue : solar, true);
    }
    for (const sign of [-1, 1]) this.plate(x, y + 0.088, z + sign * d * 0.16, w * 0.96, 0.018, steel, true);
  }
  mast(x: number, y: number, z: number, h: number, signal = beacon) {
    this.drum(x, y + h * 0.15, z, 0.076, h * 0.3, iron, 5, 0.132);
    this.box(x, y + h * 0.61, z, 0.047, h * 0.78, 0.047, steel);
    this.box(x, y + h * 0.62, z, 0.34, 0.038, 0.052, iron);
    this.box(x - 0.14, y + h * 0.68, z, 0.035, h * 0.23, 0.044, porcelain);
    this.box(x, y + h, z, 0.065, 0.082, 0.065, signal);
  }
  planter(x: number, y: number, z: number, w: number, d: number) {
    this.box(x, y + 0.07, z, w, 0.14, d, concrete);
    this.box(x, y + 0.19, z, w * 0.94, 0.145, d * 0.86, leaf);
    for (let i = 0; i < 3; i++)
      this.drum(x + (i - 1) * w * 0.28, y + 0.25, z, d * 0.21, 0.12 + i * 0.023, i === 1 ? lime : moss, 5, d * 0.45);
  }
  foot(w: number, d: number) {
    this.course(0, -0.155, 0, w, 0.25, d, 0.13, iron);
    this.course(0, 0.095, 0, w * 0.97, 0.075, d * 0.97, 0.135, concrete);
  }
  model(id: string): ModelDef<CpuMesh> {
    const mesh = this.build();
    return { id, mesh, parts: { body: { mesh, pivot: [0, 0, 0], parent: null } } };
  }
}

export function install(models: ModelMap<CpuMesh>, id: string, build: (m: Workshop) => void) {
  const m = new Workshop();
  build(m);
  models[id] = m.model(id);
}
