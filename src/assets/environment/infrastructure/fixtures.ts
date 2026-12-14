import type { SignageMount } from '../../../engine/render/signagePass.js';
import type { MeshVec3 } from '../../../engine/meshBuilder.js';
import { Workshop, type Paint, ink, glass, brass, amber, primary, paint } from '../workshop.js';

export const vermilion = paint([0.8, 0.17, 0.08]),
  red = paint([1, 0.135, 0.072], 0.98);
export const sides = [-1, 1] as const;
export type Designs = Record<string, (m: Workshop) => void>;

// Keep the lit face just forward of the fallback enamel. These mounts used to
// sit well outside the sign housings, most visibly above the old toll canopy.
export const infrastructureScreens: Record<string, SignageMount[]> = {
  highwayGantrySpan: [
    ...[0, Math.PI].map((yaw) => ({
      x: 0,
      y: 2.55,
      z: yaw ? -0.316 : 0.316,
      w: 3.21,
      h: 0.61,
      yaw,
      slotType: 'highway',
    })),
    ...[0, Math.PI].map((yaw) => ({
      x: 0,
      y: 3.74,
      z: yaw ? -0.22 : 0.22,
      w: 2.76,
      h: 1.38,
      yaw,
      slotType: 'billboard',
    })),
  ],
  cantileverSignMast: [
    { x: 0.12, y: 2.59, z: 0.224, w: 1.56, h: 0.49, yaw: 0, slotType: 'highway' },
    { x: 0.12, y: 3.48, z: 0.18, w: 1.96, h: 0.98, yaw: 0, slotType: 'billboard' },
    { x: 0.12, y: 3.48, z: -0.18, w: 1.96, h: 0.98, yaw: Math.PI, slotType: 'billboard' },
  ],
  highwaySoundWall: [
    { x: 0, y: 2.58, z: 0.18, w: 2.44, h: 1.22, yaw: 0, slotType: 'billboard' },
    { x: 0, y: 2.58, z: -0.18, w: 2.44, h: 1.22, yaw: Math.PI, slotType: 'billboard' },
  ],
  bridgeSuspensionPylon: [
    { x: 0, y: 4.16, z: 0.28, w: 1.24, h: 0.22, yaw: 0, slotType: 'highway' },
    { x: 0, y: 3.16, z: 0.22, w: 1.68, h: 0.84, yaw: 0, slotType: 'billboard' },
    { x: 0, y: 3.16, z: -0.22, w: 1.68, h: 0.84, yaw: Math.PI, slotType: 'billboard' },
  ],
  highwayTollBooth: [{ x: 0.035, y: 1.385, z: 0.858, w: 2.15, h: 0.33, yaw: 0, slotType: 'toll' }],
  fuelCanopyBay: [{ x: 0, y: 1.966, z: 1.034, w: 2.56, h: 0.36, yaw: 0, slotType: 'fuel' }],
  tunnelPortalArch: [
    { x: 0, y: 2.55, z: 0.804, w: 2.64, h: 0.455, yaw: 0, slotType: 'tunnel' },
    { x: 0, y: 3.52, z: 0.56, w: 2.16, h: 1.08, yaw: 0, slotType: 'billboard' },
  ],
};

// The inlaid route arrow and bars stay visible when the live sign atlas is off.
export function display(m: Workshop, { x, y, z, w, h, yaw }: SignageMount, glow = primary, frame = ink, base = glass) {
  const side = yaw ? -1 : 1,
    r = h * 0.295,
    sx = x - side * w * 0.33;
  m.box(x, y, z - side * 0.088, w + 0.09, h + 0.085, 0.12, frame);
  const face = (cx: number, cy: number, cz: number, width: number, height: number, color: Paint) => {
    const p = cz * side;
    m.addQuad(
      [cx - width * 0.5, cy - height * 0.5, z - p],
      [cx + width * 0.5, cy - height * 0.5, z - p],
      [cx + width * 0.5, cy + height * 0.5, z - p],
      [cx - width * 0.5, cy + height * 0.5, z - p],
      color,
      [0, 0, side]
    );
  };
  face(x, y, 0.024, w, h, base);
  const tip = z - 0.011 * side;
  m.addTriangle(
    [sx - r * side, y - r, tip],
    [sx + r * side, y, tip],
    [sx - r * side, y + r, tip],
    null,
    null,
    null,
    glow,
    [0, 0, side]
  );
  face(x + side * w * 0.105, y + h * 0.113, 0.012, w * 0.52, h * 0.126, glow);
  face(x + side * w * 0.036, y - h * 0.136, 0.012, w * 0.38, h * 0.077, frame === ink ? amber : brass);
}

// Elliptical ribs in the XY plane. Each wedge shares both end planes with
// its neighbors, giving clean silhouettes without overlapping box corners.
export function arch(
  m: Workshop,
  x: number,
  y: number,
  z: number,
  rx: number,
  ry: number,
  band: number,
  depth: number,
  colors: Paint[],
  n = 10,
  sweep = Math.PI
) {
  const point = (i: number, inset: number, d: number): MeshVec3 => [
    x + Math.cos((i * sweep) / n) * (rx - inset),
    y + Math.sin((i * sweep) / n) * (ry - inset),
    z + d * depth * 0.5,
  ];
  for (let i = 0; i < n; i++) {
    const c = colors[i % colors.length],
      a = point(i, 0, 1),
      b = point(i + 1, 0, 1),
      u = point(i, band, 1),
      v = point(i + 1, band, 1);
    const e = point(i, 0, -1),
      f = point(i + 1, 0, -1),
      g = point(i, band, -1),
      h = point(i + 1, band, -1);
    m.addQuad(a, b, v, u, c);
    m.addQuad(e, g, h, f, c);
    m.addQuad(a, e, f, b, c);
    m.addQuad(u, v, h, g, c);
    if (sweep < Math.PI * 2) {
      if (!i) m.addQuad(a, u, g, e, c);
      if (i === n - 1) m.addQuad(b, f, h, v, c);
    }
  }
}

export function ring(
  m: Workshop,
  x: number,
  y: number,
  z: number,
  r: number,
  width: number,
  h: number,
  colors: Paint[],
  steps = 12
) {
  const rim = new Workshop();
  arch(rim, 0, 0, 0, r, r, width, h, colors, steps, 2 * Math.PI);
  m.merge(rim, x, y, z, -Math.PI * 0.5);
}

export function ladder(m: Workshop, x: number, base: number, z: number, height: number, metal: Paint, width = 0.255) {
  for (const s of sides) m.box(x + s * width * 0.5, base + height * 0.5, z, 0.033, height, 0.046, metal);
  const steps = Math.max(3, Math.round(height / 0.21));
  for (let i = 0; i < steps; i++) m.box(x, base + ((i + 0.5) * height) / steps, z, width, 0.027, 0.03, metal);
}
