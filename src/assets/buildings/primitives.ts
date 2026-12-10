/**
 * Shared native-scale 3D architectural primitives for MALFUTURE's redesigned faction buildings.
 *
 * All helpers accept faction-provided MaterialDefs so each faction produces radically distinct
 * silhouettes and palettes with zero duplicated geometry code.
 *
 * Native coordinate contract (`nativeScale: true`):
 *  - World tile size = `NATIVE_TILE_SIZE` (2.0 world units per tile)
 *  - Non-wall footprint stays strictly inside `±(wTiles - 0.07)` by `±(hTiles - 0.07)`
 *  - Base apron top sits at `y0 = NATIVE_PAD_H` (0.20)
 */

import { MeshBuilder, VERTEX_STRIDE } from '../../engine/meshBuilder.js';
import type {
  CpuMesh,
  MaterialDef,
  MaterialMap,
  MeshBounds,
  ModelDef,
  ModelFactoryHelpers,
  ModelPart,
  SmokeAnchorTuple,
  Vec3Tuple,
} from '../models.js';

export const NATIVE_TILE_SIZE = 2.0;
export const NATIVE_PAD_H = 0.2;

export type ApronStyle = 'industrial' | 'stealth' | 'organic' | 'orbital' | 'scrap';
export type CardinalFacing = '+z' | '-z' | '+x' | '-x';

export interface NativeModelExtra {
  w?: number;
  h?: number;
  faction?: string;
  smokeAnchors?: SmokeAnchorTuple[];
  radius?: number;
  [key: string]: unknown;
}

export interface BuildingBuilderContext {
  MeshBuilder: typeof MeshBuilder;
  M: MaterialMap;
  makePart: (
    builder: MeshBuilder,
    pivot?: Vec3Tuple,
    parent?: string | null,
    material?: MaterialDef
  ) => ModelPart<CpuMesh>;
  makeNativeModel: (
    id: string,
    parts: Record<string, ModelPart<CpuMesh>>,
    extra?: NativeModelExtra
  ) => ModelDef<CpuMesh>;
}

export function computeCpuMeshBounds(mesh: CpuMesh): MeshBounds {
  const v = mesh.vertices;
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i < v.length; i += VERTEX_STRIDE) {
    const x = v[i];
    const y = v[i + 1];
    const z = v[i + 2];
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  if (!Number.isFinite(minX)) {
    return { minX: 0, minY: 0, minZ: 0, maxX: 0, maxY: 0, maxZ: 0 };
  }
  return { minX, minY, minZ, maxX, maxY, maxZ };
}

export function computeCpuModelBounds(parts: Record<string, ModelPart<CpuMesh>>): MeshBounds {
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;

  const resolveOrigin = (part: ModelPart<CpuMesh>): Vec3Tuple => {
    let ox = part.pivot?.[0] ?? 0;
    let oy = part.pivot?.[1] ?? 0;
    let oz = part.pivot?.[2] ?? 0;
    let cur = part.parent;
    let guard = 0;
    while (cur && parts[cur] && guard < 6) {
      const parentPart = parts[cur];
      ox += parentPart.pivot?.[0] ?? 0;
      oy += parentPart.pivot?.[1] ?? 0;
      oz += parentPart.pivot?.[2] ?? 0;
      cur = parentPart.parent;
      guard++;
    }
    return [ox, oy, oz];
  };

  for (const part of Object.values(parts)) {
    if (!part?.mesh) continue;
    const pb = part.mesh.bounds ?? (part.mesh.bounds = computeCpuMeshBounds(part.mesh));
    const [ox, oy, oz] = resolveOrigin(part);
    if (pb.minX + ox < minX) minX = pb.minX + ox;
    if (pb.maxX + ox > maxX) maxX = pb.maxX + ox;
    if (pb.minY + oy < minY) minY = pb.minY + oy;
    if (pb.maxY + oy > maxY) maxY = pb.maxY + oy;
    if (pb.minZ + oz < minZ) minZ = pb.minZ + oz;
    if (pb.maxZ + oz > maxZ) maxZ = pb.maxZ + oz;
  }

  if (!Number.isFinite(minX)) {
    return { minX: -1, minY: 0, minZ: -1, maxX: 1, maxY: 2, maxZ: 1 };
  }
  return { minX, minY, minZ, maxX, maxY, maxZ };
}

export function makeNativeModel(
  id: string,
  parts: Record<string, ModelPart<CpuMesh>>,
  extra: NativeModelExtra = {}
): ModelDef<CpuMesh> {
  const bounds = computeCpuModelBounds(parts);
  return {
    id,
    parts,
    mesh: parts.body ? parts.body.mesh : null,
    bounds,
    nativeScale: true,
    ...extra,
  };
}

export function createBuildingBuilderContext(
  helpers: Pick<ModelFactoryHelpers, 'MeshBuilder' | 'M' | 'makePart'>
): BuildingBuilderContext {
  return {
    MeshBuilder: helpers.MeshBuilder,
    M: helpers.M,
    makePart: helpers.makePart,
    makeNativeModel,
  };
}

/**
 * Builds a faction-styled full-footprint base apron strictly inside `±(wTiles - 0.07)` x `±(hTiles - 0.07)`.
 * Returns the top deck height `y0` (`NATIVE_PAD_H = 0.2`).
 */
export function addBaseApron(
  mb: MeshBuilder,
  wTiles: number,
  hTiles: number,
  outerMat: MaterialDef,
  innerMat: MaterialDef,
  trimMat: MaterialDef,
  style: ApronStyle = 'industrial'
): number {
  const fullW = Math.max(0.8, wTiles * NATIVE_TILE_SIZE - 0.14);
  const fullD = Math.max(0.8, hTiles * NATIVE_TILE_SIZE - 0.14);
  const hw = fullW * 0.5;
  const hd = fullD * 0.5;
  const y0 = NATIVE_PAD_H;

  if (style === 'organic') {
    const r = Math.min(hw, hd);
    const ax = hw / Math.max(0.1, r);
    const az = hd / Math.max(0.1, r);
    mb.addPrism(0, y0 * 0.48, 0, 8, r * 0.94, r, y0 * 0.96, { ...outerMat, aspectX: ax, aspectZ: az });
    mb.addPrism(0, y0 * 0.85, 0, 8, r * 0.78, r * 0.86, y0 * 0.3, { ...innerMat, aspectX: ax, aspectZ: az });
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      const rx = Math.cos(a) * (hw - 0.16);
      const rz = Math.sin(a) * (hd - 0.16);
      mb.addPrism(rx, y0 * 0.65, rz, 5, 0.06, 0.16, y0 * 1.15, { ...trimMat, rot: [0, -a, 0] });
    }
    return y0;
  }

  if (style === 'stealth') {
    const bevel = Math.min(0.12, fullW * 0.08, fullD * 0.08);
    mb.addBeveledBox(0, y0 * 0.48, 0, fullW, y0 * 0.96, fullD, bevel, outerMat);
    mb.addBeveledBox(0, y0 * 0.88, 0, fullW - 0.24, y0 * 0.24, fullD - 0.24, 0.04, innerMat);
    // Razor corner chevron bollards + geometric inlay strips
    const cx = hw - 0.16;
    const cz = hd - 0.16;
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        mb.addPrism(sx * cx, y0 + 0.09, sz * cz, 4, 0.06, 0.14, 0.18, trimMat);
      }
    }
    mb.addBox(0, y0 + 0.015, hd - 0.09, fullW - 0.44, 0.03, 0.05, trimMat);
    mb.addBox(0, y0 + 0.015, -hd + 0.09, fullW - 0.44, 0.03, 0.05, trimMat);
    mb.addBox(hw - 0.09, y0 + 0.015, 0, 0.05, 0.03, fullD - 0.44, trimMat);
    mb.addBox(-hw + 0.09, y0 + 0.015, 0, 0.05, 0.03, fullD - 0.44, trimMat);
    return y0;
  }

  if (style === 'orbital') {
    mb.addBeveledBox(0, y0 * 0.36, 0, fullW, y0 * 0.72, fullD, 0.06, outerMat);
    mb.addBeveledBox(0, y0 * 0.82, 0, fullW - 0.22, y0 * 0.36, fullD - 0.22, 0.05, innerMat);
    // Pristine stepped perimeter trim collar + recessed corner plinths
    mb.addBox(0, y0 + 0.02, hd - 0.14, fullW - 0.36, 0.04, 0.06, trimMat);
    mb.addBox(0, y0 + 0.02, -hd + 0.14, fullW - 0.36, 0.04, 0.06, trimMat);
    mb.addBox(hw - 0.14, y0 + 0.02, 0, 0.06, 0.04, fullD - 0.36, trimMat);
    mb.addBox(-hw + 0.14, y0 + 0.02, 0, 0.06, 0.04, fullD - 0.36, trimMat);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        mb.addCylinder(sx * (hw - 0.16), y0 + 0.08, sz * (hd - 0.16), 0.09, 0.12, 0.16, 8, trimMat);
      }
    }
    return y0;
  }

  if (style === 'scrap') {
    mb.addBox(0, y0 * 0.42, 0, fullW, y0 * 0.84, fullD, outerMat);
    // Asymmetric patched scrap steel deck slabs
    mb.addBox(-hw * 0.22, y0 * 0.9, -hd * 0.15, fullW * 0.5, 0.05, fullD * 0.62, innerMat);
    mb.addBox(hw * 0.24, y0 * 0.9, hd * 0.18, fullW * 0.44, 0.05, fullD * 0.56, innerMat);
    // Welded corner scrap rail guards
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        mb.addBox(sx * (hw - 0.18), y0 + 0.08, sz * (hd - 0.1), 0.3, 0.16, 0.09, trimMat);
        mb.addBox(sx * (hw - 0.1), y0 + 0.08, sz * (hd - 0.18), 0.09, 0.16, 0.3, trimMat);
      }
    }
    return y0;
  }

  // 'industrial' default: heavy beveled concrete plinth + recessed deck + bolted steel bumpers
  mb.addBeveledBox(0, y0 * 0.46, 0, fullW, y0 * 0.92, fullD, 0.05, outerMat);
  mb.addBox(0, y0 * 0.92, 0, fullW - 0.24, 0.04, fullD - 0.24, innerMat);
  const bx = hw - 0.14;
  const bz = hd - 0.14;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      mb.addBeveledBox(sx * bx, y0 + 0.09, sz * bz, 0.2, 0.18, 0.2, 0.03, trimMat);
    }
  }
  mb.addBox(0, y0 + 0.02, hd - 0.08, fullW - 0.48, 0.04, 0.06, trimMat);
  mb.addBox(0, y0 + 0.02, -hd + 0.08, fullW - 0.48, 0.04, 0.06, trimMat);
  mb.addBox(hw - 0.08, y0 + 0.02, 0, 0.06, 0.04, fullD - 0.48, trimMat);
  mb.addBox(-hw + 0.08, y0 + 0.02, 0, 0.06, 0.04, fullD - 0.48, trimMat);
  return y0;
}

/**
 * Four-post tapered lattice truss tower with horizontal girts and X cross-bracing.
 */
export function addTrussTower(
  mb: MeshBuilder,
  cx: number,
  baseY: number,
  cz: number,
  w: number,
  d: number,
  h: number,
  mat: MaterialDef,
  braceMat: MaterialDef
): MeshBuilder {
  const hw = w * 0.5;
  const hd = d * 0.5;
  const postThick = Math.max(0.06, Math.min(w, d) * 0.13);
  const braceR = Math.max(0.028, postThick * 0.42);
  const topScale = 0.84;

  // 4 slightly tapered corner legs
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      mb.addPipe(
        [
          [cx + sx * hw, baseY, cz + sz * hd],
          [cx + sx * hw * topScale, baseY + h, cz + sz * hd * topScale],
        ],
        postThick * 0.55,
        6,
        mat
      );
    }
  }

  const bays = Math.max(2, Math.round(h / Math.max(0.55, (w + d) * 0.45)));
  for (let b = 0; b < bays; b++) {
    const t0 = b / bays;
    const t1 = (b + 1) / bays;
    const yA = baseY + t0 * h;
    const yB = baseY + t1 * h;
    const sA = 1 - t0 * (1 - topScale);
    const sB = 1 - t1 * (1 - topScale);

    // Top horizontal tie ring of each bay
    mb.addBox(cx, yB, cz + hd * sB, w * sB, postThick * 0.72, postThick * 0.72, mat);
    mb.addBox(cx, yB, cz - hd * sB, w * sB, postThick * 0.72, postThick * 0.72, mat);
    mb.addBox(cx + hw * sB, yB, cz, postThick * 0.72, postThick * 0.72, d * sB, mat);
    mb.addBox(cx - hw * sB, yB, cz, postThick * 0.72, postThick * 0.72, d * sB, mat);

    // X-braces on front/back and left/right bays
    const diagDir = b % 2 === 0 ? 1 : -1;
    mb.addPipe(
      [
        [cx - diagDir * hw * sA, yA, cz + hd * sA],
        [cx + diagDir * hw * sB, yB, cz + hd * sB],
      ],
      braceR,
      5,
      braceMat
    );
    mb.addPipe(
      [
        [cx + diagDir * hw * sA, yA, cz - hd * sA],
        [cx - diagDir * hw * sB, yB, cz - hd * sB],
      ],
      braceR,
      5,
      braceMat
    );
    mb.addPipe(
      [
        [cx + hw * sA, yA, cz - diagDir * hd * sA],
        [cx + hw * sB, yB, cz + diagDir * hd * sB],
      ],
      braceR,
      5,
      braceMat
    );
    mb.addPipe(
      [
        [cx - hw * sA, yA, cz + diagDir * hd * sA],
        [cx - hw * sB, yB, cz - diagDir * hd * sB],
      ],
      braceR,
      5,
      braceMat
    );
  }
  return mb;
}

/**
 * Tapered industrial smokestack / exhaust column with base flange, expansion collars, and optional glowing rim.
 */
export function addFlangedStack(
  mb: MeshBuilder,
  cx: number,
  baseY: number,
  cz: number,
  rTop: number,
  rBot: number,
  h: number,
  bodyMat: MaterialDef,
  ringMat: MaterialDef,
  tipGlowMat?: MaterialDef
): MeshBuilder {
  // Base flange pedestal
  mb.addCylinder(cx, baseY + 0.12, cz, rBot * 1.18, rBot * 1.28, 0.24, 10, ringMat);
  // Main tapered stack barrel
  mb.addCylinder(cx, baseY + h * 0.5, cz, rTop, rBot, h, 10, bodyMat);
  // Intermediate expansion collar rings
  const ringCount = h >= 2.2 ? 3 : 2;
  for (let i = 1; i <= ringCount; i++) {
    const t = i / (ringCount + 0.65);
    const ry = baseY + h * t;
    const rAt = rBot + (rTop - rBot) * t;
    mb.addCylinder(cx, ry, cz, rAt * 1.14, rAt * 1.14, 0.1, 10, ringMat);
  }
  // Flared exhaust crown collar
  mb.addCylinder(cx, baseY + h - 0.08, cz, rTop * 1.18, rTop * 1.06, 0.16, 10, ringMat);
  if (tipGlowMat) {
    mb.addCylinder(cx, baseY + h + 0.02, cz, rTop * 0.78, rTop * 0.88, 0.06, 10, tipGlowMat);
  }
  return mb;
}

/**
 * Sloped armored trapezoidal bunker with chamfered overhang roof and perimeter trim molding.
 */
export function addSlopedBunker(
  mb: MeshBuilder,
  cx: number,
  baseY: number,
  cz: number,
  w: number,
  d: number,
  h: number,
  topRatio: number,
  bodyMat: MaterialDef,
  roofMat: MaterialDef,
  trimMat: MaterialDef
): MeshBuilder {
  const tr = Math.max(0.35, Math.min(1.0, topRatio));
  const bw = w * 0.5;
  const bd = d * 0.5;
  const tw = bw * tr;
  const td = bd * tr;
  const y0 = baseY;
  const y1 = baseY + h;

  const b0: Vec3Tuple = [cx - bw, y0, cz + bd];
  const b1: Vec3Tuple = [cx + bw, y0, cz + bd];
  const b2: Vec3Tuple = [cx + bw, y0, cz - bd];
  const b3: Vec3Tuple = [cx - bw, y0, cz - bd];
  const t0: Vec3Tuple = [cx - tw, y1, cz + td];
  const t1: Vec3Tuple = [cx + tw, y1, cz + td];
  const t2: Vec3Tuple = [cx + tw, y1, cz - td];
  const t3: Vec3Tuple = [cx - tw, y1, cz - td];

  mb.addQuad(b0, b1, t1, t0, bodyMat, [0, 0.3, 1]);
  mb.addQuad(b2, b3, t3, t2, bodyMat, [0, 0.3, -1]);
  mb.addQuad(b1, b2, t2, t1, bodyMat, [1, 0.3, 0]);
  mb.addQuad(b3, b0, t0, t3, bodyMat, [-1, 0.3, 0]);
  mb.addQuad(t0, t1, t2, t3, roofMat, [0, 1, 0]);
  mb.addQuad(b3, b2, b1, b0, bodyMat, [0, -1, 0]);

  // Roof armor cap + perimeter trim skirt
  mb.addBeveledBox(cx, y1 + 0.08, cz, tw * 2.08, 0.16, td * 2.08, 0.04, roofMat);
  mb.addBox(cx, y0 + 0.09, cz, w + 0.06, 0.18, d + 0.06, trimMat);
  return mb;
}

/**
 * Articulated robotic welding / fabrication arm with shoulder drum, upper boom, elbow joint, forearm, and emitter tip.
 */
export function addArticulatedArm(
  mb: MeshBuilder,
  baseX: number,
  baseY: number,
  baseZ: number,
  len1: number,
  len2: number,
  thick: number,
  mat: MaterialDef,
  jointMat: MaterialDef,
  tipGlowMat: MaterialDef
): MeshBuilder {
  // Shoulder mount & rotary drum
  mb.addCylinder(baseX, baseY, baseZ, thick * 1.15, thick * 1.25, thick * 1.1, 8, jointMat);

  // Upper boom angled upward/forward (+Y, +Z)
  const elbowX = baseX;
  const elbowY = baseY + len1 * 0.65;
  const elbowZ = baseZ + len1 * 0.76;
  mb.addPipe(
    [
      [baseX, baseY, baseZ],
      [elbowX, elbowY, elbowZ],
    ],
    thick * 0.56,
    6,
    mat
  );

  // Elbow rotary servo drum
  mb.addCylinder(elbowX, elbowY, elbowZ, thick * 0.92, thick * 0.92, thick * 1.4, 8, { ...jointMat, axis: 'x' });

  // Forearm angled downward toward work jig (+Z, -Y)
  const tipX = elbowX;
  const tipY = elbowY - len2 * 0.55;
  const tipZ = elbowZ + len2 * 0.84;
  mb.addPipe(
    [
      [elbowX, elbowY, elbowZ],
      [tipX, tipY, tipZ],
    ],
    thick * 0.44,
    6,
    mat
  );

  // Hydraulic actuator rod along inner elbow
  mb.addPipe(
    [
      [baseX, baseY + thick * 0.5, baseZ + len1 * 0.22],
      [elbowX, elbowY - thick * 0.4, elbowZ + len2 * 0.25],
    ],
    thick * 0.22,
    5,
    jointMat
  );

  // Glowing weld / laser emitter nozzle tip
  mb.addCone(tipX, tipY - thick * 0.35, tipZ + thick * 0.35, thick * 0.48, thick * 1.1, 6, {
    ...tipGlowMat,
    rot: [2.2, 0, 0],
  });
  return mb;
}

/**
 * Overhead 4-leg gantry crane frame with longitudinal rails and upper cross-girder.
 */
export function addGantryFrame(
  mb: MeshBuilder,
  cx: number,
  baseY: number,
  cz: number,
  spanX: number,
  spanZ: number,
  height: number,
  legThick: number,
  beamMat: MaterialDef,
  accentMat: MaterialDef
): MeshBuilder {
  const hx = spanX * 0.5;
  const hz = spanZ * 0.5;
  const topY = baseY + height;

  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      // Footpad + vertical column + diagonal knee brace
      mb.addBeveledBox(cx + sx * hx, baseY + 0.1, cz + sz * hz, legThick * 1.7, 0.2, legThick * 1.7, 0.03, accentMat);
      mb.addBox(cx + sx * hx, baseY + height * 0.5, cz + sz * hz, legThick, height, legThick, beamMat);
      mb.addPipe(
        [
          [cx + sx * hx, topY - legThick * 2.2, cz + sz * hz],
          [cx + sx * (hx - legThick * 2.0), topY, cz + sz * hz],
        ],
        legThick * 0.3,
        5,
        accentMat
      );
    }
    // Longitudinal side rail along Z
    mb.addBeveledBox(cx + sx * hx, topY, cz, legThick * 1.15, legThick * 1.25, spanZ + legThick, 0.03, beamMat);
    mb.addBox(cx + sx * (hx + legThick * 0.55), topY, cz, 0.05, legThick * 0.42, spanZ * 0.88, accentMat);
  }

  // Front & rear transverse end-tie beams
  for (const sz of [-1, 1]) {
    mb.addBeveledBox(
      cx,
      topY + legThick * 0.2,
      cz + sz * hz,
      spanX + legThick,
      legThick * 0.9,
      legThick * 1.1,
      0.03,
      beamMat
    );
  }
  return mb;
}

/**
 * Segmented faceted polygonal ring around Y at `yOff` for holo-rings, weld rings, charge coils, and wonder crowns.
 */
export function addHoloRingAssembly(
  mb: MeshBuilder,
  radius: number,
  segs: number,
  thick: number,
  height: number,
  mat: MaterialDef,
  yOff: number
): MeshBuilder {
  const n = Math.max(6, Math.floor(segs));
  const chordLen = 2 * radius * Math.sin(Math.PI / n) * 1.04;
  for (let i = 0; i < n; i++) {
    const a = ((i + 0.5) / n) * Math.PI * 2;
    const x = Math.cos(a) * radius;
    const z = Math.sin(a) * radius;
    mb.addBeveledBox(x, yOff, z, thick, height, chordLen, Math.min(0.03, thick * 0.22), {
      ...mat,
      rot: [0, -a, 0],
    });
  }
  return mb;
}

/**
 * Segmented structural vaulted arch spanning X in `[-spanX/2, +spanX/2]` up to `baseY + height`.
 */
export function addRibbedArch(
  mb: MeshBuilder,
  cx: number,
  baseY: number,
  cz: number,
  spanX: number,
  height: number,
  thick: number,
  mat: MaterialDef,
  innerGlowMat?: MaterialDef
): MeshBuilder {
  const rx = spanX * 0.5;
  const segs = 8;
  for (let i = 0; i < segs; i++) {
    const a0 = (i / segs) * Math.PI;
    const a1 = ((i + 1) / segs) * Math.PI;
    const aMid = (a0 + a1) * 0.5;
    const x0 = cx - Math.cos(a0) * rx;
    const y0 = baseY + Math.sin(a0) * height;
    const x1 = cx - Math.cos(a1) * rx;
    const y1 = baseY + Math.sin(a1) * height;
    const mx = (x0 + x1) * 0.5;
    const my = (y0 + y1) * 0.5;
    const segLen = Math.hypot(x1 - x0, y1 - y0) * 1.08;
    const rotZ = Math.atan2(y1 - y0, x1 - x0);
    mb.addBeveledBox(mx, my, cz, segLen, thick, thick * 1.15, Math.min(0.03, thick * 0.2), {
      ...mat,
      rot: [0, 0, rotZ],
    });
    if (innerGlowMat) {
      const ix = cx - Math.cos(aMid) * Math.max(0.1, rx - thick * 0.52);
      const iy = baseY + Math.sin(aMid) * Math.max(0.1, height - thick * 0.52);
      mb.addBox(ix, iy, cz, segLen * 0.85, thick * 0.34, thick * 0.62, {
        ...innerGlowMat,
        rot: [0, 0, rotZ],
      });
    }
  }
  return mb;
}

/**
 * Organic faceted bio-vesicle / gestation sac clasped by curved chitin rib arches.
 */
export function addBioSac(
  mb: MeshBuilder,
  cx: number,
  cy: number,
  cz: number,
  rx: number,
  ry: number,
  rz: number,
  sacMat: MaterialDef,
  ribMat: MaterialDef
): MeshBuilder {
  const rBase = Math.max(0.08, Math.min(rx, rz));
  const ax = rx / rBase;
  const az = rz / rBase;
  // Lower and upper faceted organic domes
  mb.addPrism(cx, cy - ry * 0.34, cz, 8, rBase, rBase * 0.62, ry * 0.68, {
    ...sacMat,
    aspectX: ax,
    aspectZ: az,
    capTop: false,
  });
  mb.addPrism(cx, cy + ry * 0.34, cz, 8, rBase * 0.52, rBase, ry * 0.68, {
    ...sacMat,
    aspectX: ax,
    aspectZ: az,
    capBottom: false,
  });
  // Equatorial bio-crest + 4 vertical carapace ribs
  mb.addPrism(cx, cy, cz, 8, rBase * 1.04, rBase * 1.04, ry * 0.16, { ...ribMat, aspectX: ax, aspectZ: az });
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
    const dx = Math.cos(a);
    const dz = Math.sin(a);
    mb.addPipe(
      [
        [cx + dx * rx * 0.68, cy - ry * 0.68, cz + dz * rz * 0.68],
        [cx + dx * rx * 1.06, cy, cz + dz * rz * 1.06],
        [cx + dx * rx * 0.62, cy + ry * 0.68, cz + dz * rz * 0.62],
      ],
      Math.max(0.035, rBase * 0.11),
      5,
      ribMat
    );
  }
  return mb;
}

/**
 * Alternating cel-shaded warning stripe segments along X or Z.
 */
export function addHazardStripes(
  mb: MeshBuilder,
  cx: number,
  cy: number,
  cz: number,
  len: number,
  h: number,
  thick: number,
  segs: number,
  axis: 'x' | 'z',
  matA: MaterialDef,
  matB: MaterialDef
): MeshBuilder {
  const count = Math.max(2, Math.floor(segs));
  const step = len / count;
  const start = -len * 0.5 + step * 0.5;
  for (let i = 0; i < count; i++) {
    const off = start + i * step;
    const mat = i % 2 === 0 ? matA : matB;
    if (axis === 'x') {
      mb.addBox(cx + off, cy, cz, step * 0.98, h, thick, mat);
    } else {
      mb.addBox(cx, cy, cz + off, thick, h, step * 0.98, mat);
    }
  }
  return mb;
}

/**
 * Sloped harvester/unit loading ramp descending from `y0` to ground level with curb rails and approach strobes.
 */
export function addDockRamp(
  mb: MeshBuilder,
  cx: number,
  y0: number,
  cz: number,
  w: number,
  d: number,
  rampMat: MaterialDef,
  railMat: MaterialDef,
  strobeMat: MaterialDef,
  facing: CardinalFacing = '+z'
): MeshBuilder {
  const alongZ = facing === '+z' || facing === '-z';
  const dir = facing === '+z' || facing === '+x' ? 1 : -1;
  const hw = w * 0.5;
  const hd = d * 0.5;
  const lowY = 0.02;

  if (alongZ) {
    const zHigh = cz - dir * hd;
    const zLow = cz + dir * hd;
    const p0: Vec3Tuple = [cx - hw, y0, zHigh];
    const p1: Vec3Tuple = [cx + hw, y0, zHigh];
    const p2: Vec3Tuple = [cx + hw, lowY, zLow];
    const p3: Vec3Tuple = [cx - hw, lowY, zLow];
    mb.addQuad(p0, p1, p2, p3, rampMat, [0, 1, dir * 0.25]);
    // Side curbs + approach strobes
    for (const sx of [-1, 1]) {
      mb.addBox(cx + sx * (hw + 0.06), y0 * 0.55, cz, 0.12, y0 * 0.9, d, railMat);
      mb.addBox(cx + sx * (hw + 0.06), y0 * 0.95, zLow - dir * 0.1, 0.14, 0.1, 0.14, strobeMat);
    }
  } else {
    const xHigh = cx - dir * hw;
    const xLow = cx + dir * hw;
    const p0: Vec3Tuple = [xHigh, y0, cz - hd];
    const p1: Vec3Tuple = [xHigh, y0, cz + hd];
    const p2: Vec3Tuple = [xLow, lowY, cz + hd];
    const p3: Vec3Tuple = [xLow, lowY, cz - hd];
    mb.addQuad(p0, p1, p2, p3, rampMat, [dir * 0.25, 1, 0]);
    for (const sz of [-1, 1]) {
      mb.addBox(cx, y0 * 0.55, cz + sz * (hd + 0.06), w, y0 * 0.9, 0.12, railMat);
      mb.addBox(xLow - dir * 0.1, y0 * 0.95, cz + sz * (hd + 0.06), 0.14, 0.1, 0.14, strobeMat);
    }
  }
  return mb;
}

/**
 * Perimeter construction/upgrade scaffold rig (`upgradeRig` part).
 * Built anchored at `y = 0` so `sy` scaling (`0.15..1.0`) smoothly raises it around the structure.
 */
export function addUpgradeScaffold(
  mb: MeshBuilder,
  wTiles: number,
  hTiles: number,
  y0: number,
  height: number,
  mat: MaterialDef,
  glowMat: MaterialDef,
  style: ApronStyle = 'industrial'
): MeshBuilder {
  const hx = Math.max(0.42, wTiles * NATIVE_TILE_SIZE * 0.5 - 0.14);
  const hz = Math.max(0.42, hTiles * NATIVE_TILE_SIZE * 0.5 - 0.14);
  const h = Math.max(0.8, height);
  const postThick = style === 'stealth' || style === 'orbital' ? 0.09 : 0.13;

  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const px = sx * hx;
      const pz = sz * hz;
      if (style === 'organic') {
        mb.addPrism(px, y0 + h * 0.5, pz, 5, postThick * 0.55, postThick * 1.1, h, mat);
        mb.addPrism(px, y0 + h + 0.12, pz, 6, 0.03, postThick * 0.85, 0.24, glowMat);
      } else {
        mb.addBox(px, y0 + h * 0.5, pz, postThick, h, postThick, mat);
        mb.addBox(px, y0 + h + 0.1, pz, postThick * 1.4, 0.16, postThick * 1.4, glowMat);
      }
    }
  }

  // Upper & mid perimeter gantry rails + energy laser beams
  const midY = y0 + h * 0.55;
  const topY = y0 + h - 0.08;
  const beamH = style === 'stealth' || style === 'orbital' ? 0.06 : 0.1;
  const railMat = style === 'stealth' || style === 'orbital' ? glowMat : mat;

  mb.addBox(0, topY, hz, hx * 2, beamH, beamH, railMat);
  mb.addBox(0, topY, -hz, hx * 2, beamH, beamH, railMat);
  mb.addBox(hx, topY, 0, beamH, beamH, hz * 2, railMat);
  mb.addBox(-hx, topY, 0, beamH, beamH, hz * 2, railMat);

  mb.addBox(0, midY, hz, hx * 2, beamH * 0.65, beamH * 0.65, glowMat);
  mb.addBox(0, midY, -hz, hx * 2, beamH * 0.65, beamH * 0.65, glowMat);
  mb.addBox(hx, midY, 0, beamH * 0.65, beamH * 0.65, hz * 2, glowMat);
  mb.addBox(-hx, midY, 0, beamH * 0.65, beamH * 0.65, hz * 2, glowMat);
  return mb;
}

/**
 * Multi-segment pipe run with bolted collar joints at every elbow and endpoint.
 */
export function addPipeRun(
  mb: MeshBuilder,
  points: ReadonlyArray<Vec3Tuple>,
  radius: number,
  mat: MaterialDef,
  collarMat: MaterialDef
): MeshBuilder {
  if (!points || points.length < 2) return mb;
  mb.addPipe(points, radius, 8, mat);
  const collarR = radius * 1.38;
  const collarH = Math.max(0.06, radius * 1.15);
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    mb.addCylinder(p[0], p[1], p[2], collarR, collarR, collarH, 8, collarMat);
  }
  return mb;
}

/**
 * Recessed architectural window bank with vertical mullions and luminous panes along X or Z.
 */
export function addWindowBank(
  mb: MeshBuilder,
  cx: number,
  cy: number,
  cz: number,
  w: number,
  h: number,
  d: number,
  count: number,
  frameMat: MaterialDef,
  glowMat: MaterialDef,
  axis: 'x' | 'z' = 'x'
): MeshBuilder {
  const panes = Math.max(1, Math.floor(count));
  // Outer housing frame
  mb.addBox(cx, cy, cz, w, h, d, frameMat);
  const span = axis === 'x' ? w : d;
  const pad = Math.min(0.08, span * 0.08);
  const usable = Math.max(0.1, span - pad * 2);
  const gap = Math.min(0.06, usable / (panes * 4));
  const paneSpan = Math.max(0.06, (usable - gap * (panes - 1)) / panes);
  const start = -usable * 0.5 + paneSpan * 0.5;
  for (let i = 0; i < panes; i++) {
    const off = start + i * (paneSpan + gap);
    if (axis === 'x') {
      mb.addBox(cx + off, cy, cz, paneSpan, h * 0.72, d + 0.04, glowMat);
    } else {
      mb.addBox(cx, cy, cz + off, w + 0.04, h * 0.72, paneSpan, glowMat);
    }
  }
  return mb;
}

/**
 * Compact docked micro-drone geometry for `droneSlot0..5` on Repair Bays.
 */
export function addMicroDroneMesh(
  mb: MeshBuilder,
  cx: number,
  cy: number,
  cz: number,
  scale: number,
  bodyMat: MaterialDef,
  wingMat: MaterialDef,
  glowMat: MaterialDef
): MeshBuilder {
  const s = Math.max(0.2, scale);
  mb.addBeveledBox(cx, cy + 0.1 * s, cz, 0.36 * s, 0.16 * s, 0.48 * s, 0.04 * s, bodyMat);
  mb.addBox(cx, cy + 0.14 * s, cz - 0.04 * s, 0.62 * s, 0.06 * s, 0.18 * s, wingMat);
  mb.addCylinder(cx - 0.28 * s, cy + 0.17 * s, cz - 0.04 * s, 0.12 * s, 0.12 * s, 0.04 * s, 6, wingMat);
  mb.addCylinder(cx + 0.28 * s, cy + 0.17 * s, cz - 0.04 * s, 0.12 * s, 0.12 * s, 0.04 * s, 6, wingMat);
  mb.addBox(cx, cy + 0.11 * s, cz + 0.25 * s, 0.16 * s, 0.07 * s, 0.06 * s, glowMat);
  return mb;
}

/**
 * Generates seamless 4-way directional wall connector parts (`connN`, `connE`, `connS`, `connW`)
 * reaching `±1.04` along their axis so adjacent `1x1` wall tiles weld cleanly with zero seam gaps.
 */
export function addWallConnectors(
  y0: number,
  wallH: number,
  baseMat: MaterialDef,
  trimMat: MaterialDef,
  topMat: MaterialDef,
  accentMat: MaterialDef,
  style: ApronStyle = 'industrial'
): {
  connN: ModelPart<CpuMesh>;
  connE: ModelPart<CpuMesh>;
  connS: ModelPart<CpuMesh>;
  connW: ModelPart<CpuMesh>;
} {
  const dirs: Array<['connN' | 'connE' | 'connS' | 'connW', number, number, boolean]> = [
    ['connN', 0, -0.7, false],
    ['connE', 0.7, 0, true],
    ['connS', 0, 0.7, false],
    ['connW', -0.7, 0, true],
  ];

  const buildOne = (cx: number, cz: number, alongX: boolean): ModelPart<CpuMesh> => {
    const mb = new MeshBuilder();
    const len = 0.68; // 0.70 + 0.34 = 1.04 seamless overlap across 1x1 tile edge
    const mainW = alongX ? len : 0.62;
    const mainD = alongX ? 0.62 : len;
    const baseW = alongX ? len : 0.82;
    const baseD = alongX ? 0.82 : len;

    if (style === 'organic') {
      mb.addBeveledBox(cx, y0 + 0.14, cz, baseW, 0.28, baseD, 0.06, baseMat);
      mb.addBeveledBox(cx, y0 + wallH * 0.5 + 0.08, cz, mainW * 0.92, wallH, mainD * 0.92, 0.08, trimMat);
      mb.addPrism(cx, y0 + wallH + 0.14, cz, 5, 0.12, 0.26, 0.28, topMat);
      mb.addBox(cx, y0 + wallH * 0.55, cz, alongX ? len * 0.9 : 0.68, 0.12, alongX ? 0.68 : len * 0.9, accentMat);
    } else if (style === 'stealth') {
      mb.addBeveledBox(cx, y0 + 0.12, cz, baseW * 0.92, 0.24, baseD * 0.92, 0.05, baseMat);
      mb.addBeveledBox(cx, y0 + wallH * 0.5 + 0.08, cz, mainW * 0.82, wallH, mainD * 0.82, 0.06, trimMat);
      mb.addBeveledBox(cx, y0 + wallH + 0.1, cz, alongX ? len : 0.52, 0.14, alongX ? 0.52 : len, 0.04, topMat);
      mb.addBox(cx, y0 + wallH * 0.66, cz, alongX ? len * 0.96 : 0.58, 0.08, alongX ? 0.58 : len * 0.96, accentMat);
    } else if (style === 'orbital') {
      mb.addBeveledBox(cx, y0 + 0.14, cz, baseW, 0.28, baseD, 0.05, baseMat);
      mb.addBeveledBox(cx, y0 + wallH * 0.5 + 0.08, cz, mainW * 0.88, wallH, mainD * 0.88, 0.05, topMat);
      mb.addBox(cx, y0 + wallH + 0.08, cz, alongX ? len : 0.66, 0.12, alongX ? 0.66 : len, trimMat);
      mb.addBox(cx, y0 + wallH * 0.58, cz, alongX ? len * 0.96 : 0.62, 0.09, alongX ? 0.62 : len * 0.96, accentMat);
    } else if (style === 'scrap') {
      mb.addBox(cx, y0 + 0.14, cz, baseW, 0.28, baseD, baseMat);
      mb.addBox(cx, y0 + wallH * 0.5 + 0.08, cz, mainW, wallH, mainD, trimMat);
      // Welded scrap plating battlement teeth
      mb.addBox(cx, y0 + wallH + 0.12, cz, alongX ? len * 0.86 : 0.66, 0.16, alongX ? 0.66 : len * 0.86, topMat);
      mb.addBox(cx, y0 + wallH * 0.45, cz, alongX ? len : 0.68, 0.14, alongX ? 0.68 : len, accentMat);
    } else {
      // 'industrial': riveted blast-plate bastion span + parapet walkway
      mb.addBeveledBox(cx, y0 + 0.14, cz, baseW, 0.28, baseD, 0.04, baseMat);
      mb.addBox(cx, y0 + wallH * 0.5 + 0.08, cz, mainW, wallH, mainD, trimMat);
      mb.addBeveledBox(cx, y0 + wallH + 0.1, cz, alongX ? len : 0.72, 0.16, alongX ? 0.72 : len, 0.03, topMat);
      mb.addBox(cx, y0 + wallH * 0.62, cz, alongX ? len * 0.96 : 0.66, 0.1, alongX ? 0.66 : len * 0.96, accentMat);
    }

    const built: CpuMesh = mb.build();
    built.bounds = computeCpuMeshBounds(built);
    return {
      mesh: built,
      pivot: [0, 0, 0],
      parent: null,
    };
  };

  return {
    connN: buildOne(dirs[0][1], dirs[0][2], dirs[0][3]),
    connE: buildOne(dirs[1][1], dirs[1][2], dirs[1][3]),
    connS: buildOne(dirs[2][1], dirs[2][2], dirs[2][3]),
    connW: buildOne(dirs[3][1], dirs[3][2], dirs[3][3]),
  };
}
