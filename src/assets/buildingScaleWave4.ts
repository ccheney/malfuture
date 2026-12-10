/**
 * Wave 4 AoE4-Scale Building Enhancer for MALFUTURE.
 * Uniformly scales hero superstructures (zero squashing!), preserves animated part pivots
 * and parent chains, shifts non-square buildings asymmetrically, and appends rich
 * faction-styled base aprons, plazas, loading bays, condenser tanks, and bastion curtilage
 * across all 5 factions x 26 buildings = 130 buildings.
 */

import { TILE_SIZE } from '../engine/math.js';
import { MeshBuilder as DefaultMeshBuilder, VERTEX_STRIDE } from '../engine/meshBuilder.js';
import type { MeshBuilder as MeshBuilderType } from '../engine/meshBuilder.js';
import { BUILDINGS } from '../game/config.js';
import { PALETTE, hexToRgb } from './palette.js';
import type {
  CpuMesh,
  FactionModelMap,
  MaterialDef,
  MaterialMap,
  MeshBounds,
  ModelPart,
  ScaleEnhanceHelpers,
} from './models.js';

export interface FactionScaleStyle {
  id: string;
  padOuter: MaterialDef;
  padInner: MaterialDef;
  bollard: MaterialDef;
  hull: MaterialDef;
  hullAlt: MaterialDef;
  trim: MaterialDef;
  accent: MaterialDef;
  glow: MaterialDef;
  glowAlt: MaterialDef;
  organic: boolean;
}

interface TransformMeshOptions {
  scale?: number;
  scaleXZ?: number;
  scaleY?: number;
  dx?: number;
  dy?: number;
  dz?: number;
  stripPad?: boolean;
  oldW?: number;
  oldH?: number;
}

interface WingBoxXZ {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export const OLD_BUILDING_FOOTPRINTS: Record<string, [number, number]> = {
  yard: [3, 3],
  power: [2, 2],
  refinery: [3, 2],
  silo: [2, 2],
  extractor: [2, 2],
  alloysilo: [2, 2],
  droidbay: [2, 2],
  wall: [1, 1],
  wallgate: [1, 1],
  wallturret: [1, 1],
  turret: [1, 1],
  factory: [3, 2],
  radar: [2, 2],
  hive: [2, 2],
  emptower: [2, 2],
  repairbay: [2, 2],
  sam: [1, 1],
  tech: [2, 2],
  helipad: [2, 2],
  obelisk: [1, 1],
  artillery: [2, 2],
  superweapon: [3, 3],
  geotap: [2, 2],
  sleeper: [1, 1],
  relay_pylon: [1, 1],
  aegis_dome: [2, 2],
  wonder: [3, 3],
};

const PAD_H = 0.18;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function buildFactionStyles(M: Partial<MaterialMap>): Record<string, FactionScaleStyle> {
  const FM: Record<string, MaterialDef> = {
    ironDark: { color: [0.2, 0.22, 0.26], specHatch: 0.72, emissive: 0.0, factionMask: 0.0 },
    furnaceGlow: { color: [1.0, 0.5, 0.12], specHatch: 0.55, emissive: 1.45, factionMask: 0.0 },
    obsidian: { color: [0.11, 0.13, 0.18], specHatch: 0.8, emissive: 0.0, factionMask: 0.0 },
    stealthSlate: { color: [0.22, 0.26, 0.34], specHatch: 0.75, emissive: 0.0, factionMask: 0.0 },
    chromeWhite: { color: [0.84, 0.88, 0.93], specHatch: 0.62, emissive: 0.0, factionMask: 0.0 },
    holoCyan: { color: [0.18, 0.94, 1.0], specHatch: 0.85, emissive: 1.48, factionMask: 0.0 },
    carapace: { color: [0.17, 0.11, 0.23], specHatch: 0.65, emissive: 0.0, factionMask: 0.0 },
    chitinPlate: { color: [0.29, 0.19, 0.39], specHatch: 0.58, emissive: 0.0, factionMask: 0.0 },
    bioBone: { color: [0.56, 0.5, 0.6], specHatch: 0.32, emissive: 0.0, factionMask: 0.0 },
    orchidGlow: { color: [0.78, 0.26, 1.0], specHatch: 0.72, emissive: 1.38, factionMask: 0.0 },
    acidGlow: { color: [0.62, 1.0, 0.22], specHatch: 0.68, emissive: 1.32, factionMask: 0.0 },
    aureliaWhite: { color: hexToRgb('#e8eff7'), specHatch: 0.58, emissive: 0.0, factionMask: 0.0 },
    aureliaPearl: { color: hexToRgb('#cfdbe8'), specHatch: 0.64, emissive: 0.0, factionMask: 0.0 },
    aureliaNavy: { color: hexToRgb('#1a2c47'), specHatch: 0.76, emissive: 0.0, factionMask: 0.0 },
    aureliaGold: { color: hexToRgb('#f2c144'), specHatch: 0.86, emissive: 0.1, factionMask: 0.0 },
    aureliaGlow: { color: hexToRgb('#38e8ff'), specHatch: 0.85, emissive: 1.48, factionMask: 0.0 },
    rustPlate: { color: hexToRgb('#b8522a'), specHatch: 0.42, emissive: 0.0, factionMask: 0.0 },
    rustDark: { color: hexToRgb('#382721'), specHatch: 0.48, emissive: 0.0, factionMask: 0.0 },
    scrapIron: { color: hexToRgb('#59504a'), specHatch: 0.62, emissive: 0.0, factionMask: 0.0 },
    rustAmber: { color: hexToRgb('#f2a92c'), specHatch: 0.52, emissive: 0.0, factionMask: 0.0 },
    dieselGlow: { color: hexToRgb('#ff8533'), specHatch: 0.6, emissive: 1.42, factionMask: 0.0 },
  };

  const styles: Record<string, FactionScaleStyle> = {
    ironbloom: {
      id: 'ironbloom',
      padOuter: M.pad || { color: PALETTE.terrain.concreteLight, specHatch: 0.0, emissive: 0.0, factionMask: 0.0 },
      padInner: M.concrete || { color: PALETTE.terrain.concrete, specHatch: 0.0, emissive: 0.0, factionMask: 0.0 },
      bollard: FM.ironDark,
      hull: M.gunmetal || FM.ironDark,
      hullAlt: M.steel || FM.ironDark,
      trim: M.faction1 || FM.furnaceGlow,
      accent: M.faction2 || FM.rustAmber,
      glow: FM.furnaceGlow,
      glowAlt: M.cyanGlow || FM.holoCyan,
      organic: false,
    },
    glassbone: {
      id: 'glassbone',
      padOuter: FM.obsidian,
      padInner: FM.stealthSlate,
      bollard: FM.holoCyan,
      hull: FM.obsidian,
      hullAlt: FM.chromeWhite,
      trim: M.faction1 || FM.holoCyan,
      accent: M.faction2 || FM.aureliaGold,
      glow: FM.holoCyan,
      glowAlt: M.cyanGlow || FM.holoCyan,
      organic: false,
    },
    chitin: {
      id: 'chitin',
      padOuter: FM.carapace,
      padInner: FM.chitinPlate,
      bollard: FM.orchidGlow,
      hull: FM.carapace,
      hullAlt: FM.bioBone,
      trim: FM.chitinPlate,
      accent: M.faction2 || FM.acidGlow,
      glow: FM.acidGlow,
      glowAlt: FM.orchidGlow,
      organic: true,
    },
    aurelia: {
      id: 'aurelia',
      padOuter: FM.aureliaNavy,
      padInner: FM.aureliaWhite,
      bollard: FM.aureliaGold,
      hull: FM.aureliaWhite,
      hullAlt: FM.aureliaPearl,
      trim: FM.aureliaNavy,
      accent: FM.aureliaGold,
      glow: FM.aureliaGlow,
      glowAlt: FM.aureliaGold,
      organic: false,
    },
    rustborn: {
      id: 'rustborn',
      padOuter: FM.rustDark,
      padInner: M.asphalt || FM.scrapIron,
      bollard: FM.rustPlate,
      hull: FM.scrapIron,
      hullAlt: FM.rustPlate,
      trim: FM.rustDark,
      accent: FM.rustAmber,
      glow: FM.dieselGlow,
      glowAlt: FM.rustAmber,
      organic: false,
    },
  };
  styles.solar = styles.aurelia;
  styles.syndicate = styles.rustborn;
  return styles;
}

function computeMeshBounds(mesh: CpuMesh): MeshBounds {
  const v = mesh.vertices;
  let minX = Infinity,
    minY = Infinity,
    minZ = Infinity;
  let maxX = -Infinity,
    maxY = -Infinity,
    maxZ = -Infinity;
  for (let i = 0; i < v.length; i += VERTEX_STRIDE) {
    const x = v[i],
      y = v[i + 1],
      z = v[i + 2];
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

function computeModelBounds(parts: Record<string, ModelPart<CpuMesh>>): MeshBounds {
  let minX = Infinity,
    minY = Infinity,
    minZ = Infinity;
  let maxX = -Infinity,
    maxY = -Infinity,
    maxZ = -Infinity;
  for (const part of Object.values(parts)) {
    if (!part || !part.mesh) continue;
    const b = part.mesh.bounds || computeMeshBounds(part.mesh);
    const pv = part.pivot || [0, 0, 0];
    const ppv = part.parent && parts[part.parent] ? parts[part.parent].pivot || [0, 0, 0] : [0, 0, 0];
    const ox = pv[0] + ppv[0];
    const oy = pv[1] + ppv[1];
    const oz = pv[2] + ppv[2];
    if (b.minX + ox < minX) minX = b.minX + ox;
    if (b.maxX + ox > maxX) maxX = b.maxX + ox;
    if (b.minY + oy < minY) minY = b.minY + oy;
    if (b.maxY + oy > maxY) maxY = b.maxY + oy;
    if (b.minZ + oz < minZ) minZ = b.minZ + oz;
    if (b.maxZ + oz > maxZ) maxZ = b.maxZ + oz;
  }
  if (!Number.isFinite(minX)) {
    return { minX: 0, minY: 0, minZ: 0, maxX: 0, maxY: 0, maxZ: 0 };
  }
  return { minX, minY, minZ, maxX, maxY, maxZ };
}

function filterAndTransformMesh(mesh: CpuMesh, opts: TransformMeshOptions = {}): CpuMesh & { bounds: MeshBounds } {
  const {
    scale = 1,
    scaleXZ = scale,
    scaleY = scale,
    dx = 0,
    dy = 0,
    dz = 0,
    stripPad = false,
    oldW = 2,
    oldH = 2,
  } = opts;

  const srcV = mesh.vertices;
  const srcI = mesh.indices;
  const padHalfX = oldW * TILE_SIZE * 0.5 - 0.45;
  const padHalfZ = oldH * TILE_SIZE * 0.5 - 0.45;
  const nonUniformY = Math.abs(scaleXZ - scaleY) > 1e-4;
  const invXZ = scaleXZ > 1e-5 ? 1 / scaleXZ : 1;
  const invY = scaleY > 1e-5 ? 1 / scaleY : 1;

  const keptVertMap = new Int32Array((srcV.length / VERTEX_STRIDE) | 0);
  keptVertMap.fill(-1);
  const outVerts: number[] = [];
  const outIdx: number[] = [];
  let nextVert = 0;

  let minX = Infinity,
    minY = Infinity,
    minZ = Infinity;
  let maxX = -Infinity,
    maxY = -Infinity,
    maxZ = -Infinity;

  for (let t = 0; t < srcI.length; t += 3) {
    const i0 = srcI[t];
    const i1 = srcI[t + 1];
    const i2 = srcI[t + 2];
    const o0 = i0 * VERTEX_STRIDE;
    const o1 = i1 * VERTEX_STRIDE;
    const o2 = i2 * VERTEX_STRIDE;

    if (stripPad) {
      const maxY = Math.max(srcV[o0 + 1], srcV[o1 + 1], srcV[o2 + 1]);
      const isCornerBollard =
        maxY <= 0.37 &&
        ((Math.abs(srcV[o0]) > padHalfX && Math.abs(srcV[o0 + 2]) > padHalfZ) ||
          (Math.abs(srcV[o1]) > padHalfX && Math.abs(srcV[o1 + 2]) > padHalfZ) ||
          (Math.abs(srcV[o2]) > padHalfX && Math.abs(srcV[o2 + 2]) > padHalfZ));
      if (maxY <= 0.245 || isCornerBollard) continue;
    }

    const tri = [i0, i1, i2];
    for (let k = 0; k < 3; k++) {
      const vi = tri[k];
      let mapped = keptVertMap[vi];
      if (mapped === -1) {
        const o = vi * VERTEX_STRIDE;
        const px = srcV[o] * scaleXZ + dx;
        const py = srcV[o + 1] * scaleY + dy;
        const pz = srcV[o + 2] * scaleXZ + dz;
        let nx = srcV[o + 3];
        let ny = srcV[o + 4];
        let nz = srcV[o + 5];
        if (nonUniformY) {
          nx *= invXZ;
          ny *= invY;
          nz *= invXZ;
          const nLen = Math.hypot(nx, ny, nz);
          if (nLen > 1e-6) {
            nx /= nLen;
            ny /= nLen;
            nz /= nLen;
          }
        }
        mapped = nextVert++;
        keptVertMap[vi] = mapped;
        outVerts.push(
          px,
          py,
          pz,
          nx,
          ny,
          nz,
          srcV[o + 6],
          srcV[o + 7],
          srcV[o + 8],
          srcV[o + 9],
          srcV[o + 10],
          srcV[o + 11],
          srcV[o + 12],
          srcV[o + 13]
        );
        if (px < minX) minX = px;
        if (px > maxX) maxX = px;
        if (py < minY) minY = py;
        if (py > maxY) maxY = py;
        if (pz < minZ) minZ = pz;
        if (pz > maxZ) maxZ = pz;
      }
      outIdx.push(mapped);
    }
  }

  if (!Number.isFinite(minX)) {
    minX = minY = minZ = maxX = maxY = maxZ = 0;
  }

  return {
    vertices: new Float32Array(outVerts),
    indices: new Uint32Array(outIdx),
    vertexCount: nextVert,
    triangleCount: (outIdx.length / 3) | 0,
    bounds: { minX, minY, minZ, maxX, maxY, maxZ },
  };
}

function addFactionBaseApron(
  mb: MeshBuilderType,
  wTiles: number,
  hTiles: number,
  style: FactionScaleStyle,
  addConcretePad: ((mb: MeshBuilderType, wTiles: number, hTiles: number) => number) | null,
  M: Partial<MaterialMap>
): number {
  const w = Math.min(wTiles * TILE_SIZE - 0.16, wTiles * TILE_SIZE * 0.972);
  const d = Math.min(hTiles * TILE_SIZE - 0.16, hTiles * TILE_SIZE * 0.972);
  const hx = w * 0.5;
  const hz = d * 0.5;

  if (style.id === 'chitin') {
    const rad = Math.min(w, d) * 0.49;
    const ax = hx / rad;
    const az = hz / rad;
    mb.addPrism(0, PAD_H * 0.5, 0, 8, rad * 0.93, rad * 0.98, PAD_H, {
      ...style.padOuter,
      aspectX: ax,
      aspectZ: az,
    });
    mb.addPrism(0, PAD_H + 0.025, 0, 8, rad * 0.8, rad * 0.86, 0.05, {
      ...style.padInner,
      aspectX: ax,
      aspectZ: az,
    });
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
      mb.addBox(Math.cos(a) * rad * 0.72 * ax, PAD_H + 0.03, Math.sin(a) * rad * 0.72 * az, 0.16, 0.05, 0.42, {
        ...style.bollard,
        rot: [0, -a + Math.PI * 0.5, 0],
      });
    }
    return PAD_H + 0.05;
  }

  if (style.id === 'ironbloom' && addConcretePad) {
    const y0 = addConcretePad(mb, wTiles * 0.988, hTiles * 0.988);
    const padHx = Math.min(hx, (wTiles * 0.988 * TILE_SIZE - 0.14) * 0.5);
    const padHz = Math.min(hz, (hTiles * 0.988 * TILE_SIZE - 0.14) * 0.5);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        mb.addBox(sx * (padHx - 0.16), y0 + 0.06, sz * (padHz - 0.16), 0.26, 0.12, 0.26, style.bollard);
      }
    }
    return y0;
  }

  mb.addBeveledBox(0, PAD_H * 0.5, 0, w, PAD_H, d, 0.07, style.padOuter);
  mb.addBeveledBox(0, PAD_H + 0.025, 0, w - 0.24, 0.05, d - 0.24, 0.02, style.padInner);

  if (style.id === 'glassbone') {
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        mb.addBox(sx * (hx - 0.15), PAD_H + 0.04, sz * (hz - 0.15), 0.26, 0.05, 0.08, style.bollard);
      }
    }
  } else if (style.id === 'aurelia') {
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        mb.addBox(sx * (hx - 0.16), PAD_H + 0.04, sz * (hz - 0.16), 0.22, 0.06, 0.22, style.bollard);
      }
    }
  } else if (style.id === 'rustborn') {
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        mb.addBox(sx * (hx - 0.17), PAD_H + 0.065, sz * (hz - 0.17), 0.26, 0.12, 0.26, style.bollard);
      }
    }
    const stripMatA = style.accent;
    const stripMatB = M.recess || style.trim;
    const stripLen = Math.min(1.6, w * 0.42);
    const segs = 4;
    const segW = stripLen / segs;
    for (let i = 0; i < segs; i++) {
      mb.addBox(
        -stripLen * 0.5 + segW * (i + 0.5),
        PAD_H + 0.04,
        hz - 0.13,
        segW,
        0.04,
        0.11,
        i % 2 === 0 ? stripMatA : stripMatB
      );
    }
  }

  return PAD_H + 0.05;
}

function addHazardChevrons(
  mb: MeshBuilderType,
  cx: number,
  y: number,
  cz: number,
  len: number,
  thick: number,
  segs: number,
  axis: 'x' | 'z',
  matA: MaterialDef,
  matB: MaterialDef
): void {
  const segLen = len / segs;
  const start = -len * 0.5 + segLen * 0.5;
  for (let i = 0; i < segs; i++) {
    const mat = i % 2 === 0 ? matA : matB;
    const off = start + i * segLen;
    if (axis === 'x') mb.addBox(cx + off, y, cz, segLen * 0.92, 0.035, thick, mat);
    else mb.addBox(cx, y, cz + off, thick, 0.035, segLen * 0.92, mat);
  }
}

function addCrateCluster(
  mb: MeshBuilderType,
  cx: number,
  y0: number,
  cz: number,
  scale: number,
  style: FactionScaleStyle
): void {
  const s = scale;
  mb.addBeveledBox(cx - 0.18 * s, y0 + 0.16 * s, cz, 0.32 * s, 0.32 * s, 0.34 * s, 0.03, style.hullAlt);
  mb.addBeveledBox(cx + 0.18 * s, y0 + 0.14 * s, cz + 0.06 * s, 0.28 * s, 0.28 * s, 0.28 * s, 0.03, style.trim);
  mb.addBox(cx - 0.18 * s, y0 + 0.34 * s, cz, 0.24 * s, 0.05 * s, 0.24 * s, style.accent);
}

function addPylon(
  mb: MeshBuilderType,
  cx: number,
  y0: number,
  cz: number,
  radius: number,
  height: number,
  style: FactionScaleStyle
): void {
  if (style.organic) {
    mb.addPrism(cx, y0 + height * 0.45, cz, 6, radius * 1.15, radius * 0.72, height * 0.9, style.hull);
    mb.addPrism(cx, y0 + height * 0.95, cz, 6, radius * 0.52, 0.04, height * 0.32, style.glow);
  } else {
    mb.addBeveledBox(cx, y0 + 0.12, cz, radius * 2.2, 0.24, radius * 2.2, 0.04, style.trim);
    mb.addBeveledBox(
      cx,
      y0 + 0.24 + height * 0.42,
      cz,
      radius * 1.45,
      height * 0.84,
      radius * 1.45,
      0.04,
      style.hullAlt
    );
    mb.addBox(cx, y0 + height * 0.96, cz, radius * 1.1, 0.16, radius * 1.1, style.glow);
  }
}

function addCondenserWing(
  mb: MeshBuilderType,
  cx: number,
  y0: number,
  cz: number,
  wAvail: number,
  dAvail: number,
  style: FactionScaleStyle,
  M: Partial<MaterialMap>
): void {
  const r = clamp(Math.min(wAvail, dAvail * 0.42) * 0.4, 0.2, 0.46);
  const h = clamp(0.85 + r * 1.5, 1.0, 1.85);
  const dz = Math.min(dAvail * 0.26, r * 1.25 + 0.12);
  mb.addBeveledBox(cx, y0 + 0.08, cz, Math.min(wAvail * 0.86, r * 2.4), 0.16, dz * 2 + r * 2.1, 0.04, style.trim);
  for (const sz of [-1, 1]) {
    const tz = cz + sz * dz;
    if (style.organic) {
      mb.addPrism(cx, y0 + 0.16 + h * 0.45, tz, 7, r * 0.92, r * 0.75, h * 0.9, style.hullAlt);
      mb.addCylinder(cx, y0 + 0.16 + h * 0.92, tz, r * 0.42, r * 0.55, 0.18, 7, style.glow);
    } else {
      mb.addCylinder(cx, y0 + 0.16 + h * 0.5, tz, r * 0.85, r * 0.95, h, 8, style.hullAlt);
      mb.addCylinder(cx, y0 + 0.16 + h * 0.76, tz, r * 0.96, r * 0.96, 0.12, 8, style.glow);
    }
  }
  mb.addPipe(
    [
      [cx, y0 + 0.16 + h * 0.65, cz - dz],
      [cx, y0 + 0.16 + h * 0.65, cz + dz],
    ],
    0.065,
    6,
    M.steel || style.trim
  );
}

function addWingGeometry(
  mb: MeshBuilderType,
  id: string,
  style: FactionScaleStyle,
  y0: number,
  limX: number,
  limZ: number,
  box: WingBoxXZ,
  newW: number,
  newH: number,
  M: Partial<MaterialMap>
): void {
  const margin = 0.04;
  const maxX = limX - margin;
  const maxZ = limZ - margin;
  const rightSpace = maxX - (box.maxX + 0.06);
  const frontSpace = maxZ - (box.maxZ + 0.06);

  // Corner coordinates safely outside scaled superstructure if space allows
  const corners: Array<[number, number]> = [
    [-maxX + 0.34, -maxZ + 0.34],
    [maxX - 0.34, -maxZ + 0.34],
    [-maxX + 0.34, maxZ - 0.34],
    [maxX - 0.34, maxZ - 0.34],
  ];

  const isPointClearOfBox = (px: number, pz: number, padR: number): boolean =>
    px + padR < box.minX - 0.04 ||
    px - padR > box.maxX + 0.04 ||
    pz + padR < box.minZ - 0.04 ||
    pz - padR > box.maxZ + 0.04;

  if (id === 'wonder') {
    // Monumental 5x5 stepped plaza + 4 corner obelisk pylons + cardinal causeways + energy conduits
    mb.addBeveledBox(0, y0 + 0.05, 0, maxX * 1.72, 0.1, maxZ * 1.72, 0.06, style.trim);
    for (const [cx, cz] of corners) {
      const px = cx * 0.92;
      const pz = cz * 0.92;
      if (isPointClearOfBox(px, pz, 0.42)) {
        addPylon(mb, px, y0 + 0.08, pz, 0.34, 2.75, style);
        mb.addBox(px * 0.68, y0 + 0.11, pz * 0.68, 0.16, 0.05, 1.15, {
          ...style.glow,
          rot: [0, -Math.atan2(pz, px) + Math.PI * 0.5, 0],
        });
      }
    }
    for (const sx of [-1, 1]) {
      const cx = sx * (maxX - 0.35);
      if (isPointClearOfBox(cx, 0, 0.28)) {
        mb.addBeveledBox(cx, y0 + 0.1, 0, 0.52, 0.16, 1.45, 0.04, style.accent);
      }
    }
    for (const sz of [-1, 1]) {
      const cz = sz * (maxZ - 0.35);
      if (isPointClearOfBox(0, cz, 0.28)) {
        mb.addBeveledBox(0, y0 + 0.1, cz, 1.45, 0.16, 0.52, 0.04, style.accent);
      }
    }
    return;
  }

  if (id === 'yard') {
    // 4x4 Command plaza: corner sensor/guard pylons + perimeter supply crate stacks
    for (const [cx, cz] of corners) {
      if (isPointClearOfBox(cx, cz, 0.3)) {
        addPylon(mb, cx, y0, cz, 0.24, 1.25, style);
      }
    }
    if (rightSpace >= 0.42) {
      const wx = box.maxX + 0.06 + rightSpace * 0.5;
      addCrateCluster(mb, wx, y0, -0.55, clamp(rightSpace * 0.85, 0.6, 1.1), style);
      addHazardChevrons(
        mb,
        wx,
        y0 + 0.02,
        0.65,
        Math.min(rightSpace * 0.82, 0.9),
        0.22,
        4,
        'x',
        style.accent,
        M.recess || style.trim
      );
    } else if (frontSpace >= 0.42) {
      const wz = box.maxZ + 0.06 + frontSpace * 0.5;
      addCrateCluster(mb, -0.75, y0, wz, 0.85, style);
      addHazardChevrons(
        mb,
        0.45,
        y0 + 0.02,
        wz,
        1.4,
        Math.min(frontSpace * 0.65, 0.26),
        4,
        'x',
        style.accent,
        M.recess || style.trim
      );
    }
    return;
  }

  if (id === 'superweapon') {
    // 5x4 stepped reactor plaza + capacitor bank wing on +X
    if (rightSpace >= 0.5) {
      const wx = box.maxX + 0.08 + (rightSpace - 0.04) * 0.5;
      const wCap = Math.min(rightSpace - 0.1, 1.85);
      const dCap = Math.min(maxZ * 1.45, 4.6);
      mb.addBeveledBox(wx, y0 + 0.14, 0, wCap, 0.28, dCap, 0.05, style.trim);
      const count = 3;
      for (let i = 0; i < count; i++) {
        const cz = (i - 1) * (dCap * 0.32);
        addPylon(mb, wx, y0 + 0.28, cz, Math.min(0.28, wCap * 0.28), 1.85, style);
      }
      mb.addPipe(
        [
          [box.maxX - 0.25, y0 + 1.05, 0],
          [wx, y0 + 1.05, 0],
        ],
        0.09,
        6,
        style.glow
      );
    }
    for (const [cx, cz] of corners) {
      if (isPointClearOfBox(cx, cz, 0.28)) {
        addPylon(mb, cx, y0, cz, 0.22, 1.05, style);
      }
    }
    return;
  }

  if (id === 'factory') {
    // 5x3 Heavy vehicle gantry & roll-out loading bay wing on +X
    if (rightSpace >= 0.55) {
      const wx = box.maxX + 0.08 + (rightSpace - 0.04) * 0.5;
      const wBay = Math.min(rightSpace - 0.08, 1.95);
      const dBay = Math.min(maxZ * 1.55, 4.0);
      mb.addBeveledBox(wx, y0 + 0.08, 0, wBay, 0.16, dBay, 0.04, style.trim);
      // Gantry pillars + overhead roll-out beam
      for (const sz of [-1, 1]) {
        mb.addBeveledBox(
          wx,
          y0 + 0.92,
          sz * (dBay * 0.38),
          Math.min(0.36, wBay * 0.42),
          1.68,
          0.36,
          0.04,
          style.hullAlt
        );
      }
      mb.addBeveledBox(wx, y0 + 1.82, 0, Math.min(0.46, wBay * 0.52), 0.26, dBay * 0.88, 0.04, style.trim);
      mb.addBox(wx, y0 + 1.97, 0, Math.min(0.28, wBay * 0.32), 0.08, dBay * 0.62, style.glow);
      addHazardChevrons(mb, wx, y0 + 0.18, 0, wBay * 0.72, 0.28, 4, 'x', style.accent, M.recess || style.trim);
      addCrateCluster(mb, wx, y0 + 0.16, -dBay * 0.22, 0.78, style);
    } else if (frontSpace >= 0.42) {
      const wz = box.maxZ + 0.06 + frontSpace * 0.5;
      addHazardChevrons(
        mb,
        0,
        y0 + 0.02,
        wz,
        2.4,
        Math.min(frontSpace * 0.6, 0.28),
        6,
        'x',
        style.accent,
        M.recess || style.trim
      );
    }
    return;
  }

  if (id === 'refinery') {
    // 4x3 Vitrix unloading apron + condenser tank wing
    if (rightSpace >= 0.48) {
      const wx = box.maxX + 0.06 + (rightSpace - 0.04) * 0.5;
      addCondenserWing(mb, wx, y0, 0, rightSpace - 0.08, maxZ * 1.35, style, M);
    } else {
      // Shift/place condenser tanks & unloading chevrons along front/back free strips
      if (frontSpace >= 0.36) {
        const wz = box.maxZ + 0.05 + (frontSpace - 0.03) * 0.5;
        addHazardChevrons(
          mb,
          0,
          y0 + 0.02,
          wz,
          Math.min(maxX * 1.4, 4.0),
          Math.min(frontSpace * 0.65, 0.26),
          6,
          'x',
          style.accent,
          M.recess || style.trim
        );
      }
      for (const [cx, cz] of corners) {
        if (isPointClearOfBox(cx, cz, 0.25)) {
          mb.addCylinder(cx, y0 + 0.42, cz, 0.2, 0.22, 0.84, 7, style.hullAlt);
          mb.addCylinder(cx, y0 + 0.78, cz, 0.23, 0.23, 0.09, 7, style.glow);
        }
      }
    }
    return;
  }

  if (id === 'droidbay') {
    // 3x4 Muster courtyard + armored gatehouse wing on +Z
    if (frontSpace >= 0.55) {
      const wz = box.maxZ + 0.08 + (frontSpace - 0.04) * 0.5;
      const dGate = Math.min(frontSpace - 0.08, 1.95);
      const wGate = Math.min(maxX * 1.45, 3.8);
      mb.addBeveledBox(0, y0 + 0.06, wz, wGate, 0.12, dGate, 0.04, style.trim);
      // Twin guardhouse towers flanking muster lane
      const gx = wGate * 0.34;
      for (const sx of [-1, 1]) {
        mb.addBeveledBox(sx * gx, y0 + 0.68, wz, 0.58, 1.24, Math.min(0.74, dGate * 0.78), 0.05, style.hullAlt);
        mb.addBox(sx * gx, y0 + 1.32, wz, 0.42, 0.1, Math.min(0.46, dGate * 0.5), style.glow);
      }
      // Overhead muster gate arch
      mb.addBeveledBox(0, y0 + 1.18, wz, wGate * 0.78, 0.22, Math.min(0.42, dGate * 0.45), 0.04, style.trim);
      addHazardChevrons(
        mb,
        0,
        y0 + 0.13,
        wz,
        wGate * 0.42,
        Math.min(dGate * 0.7, 0.9),
        4,
        'x',
        style.accent,
        M.recess || style.trim
      );
    }
    return;
  }

  if (id === 'helipad') {
    // 4x3 Extended dual-pad VTOL flight deck + aviation fuel wing on +X
    if (rightSpace >= 0.55) {
      const wx = box.maxX + 0.08 + (rightSpace - 0.04) * 0.5;
      const wPad = Math.min(rightSpace - 0.08, 2.25);
      const dPad = Math.min(maxZ * 1.5, 3.9);
      mb.addBeveledBox(wx, y0 + 0.09, 0.25, wPad, 0.18, dPad * 0.66, 0.04, style.hullAlt);
      // Illuminated cross landing pad markings
      mb.addBox(wx, y0 + 0.19, 0.25, wPad * 0.68, 0.03, 0.14, style.accent);
      mb.addBox(wx, y0 + 0.19, 0.25, 0.14, 0.03, dPad * 0.42, style.accent);
      // Corner landing beacon lights
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          mb.addBox(wx + sx * (wPad * 0.4), y0 + 0.22, 0.25 + sz * (dPad * 0.26), 0.1, 0.08, 0.1, style.glow);
        }
      }
      // Auxiliary aviation fuel tank on rear corner of wing
      const fz = -dPad * 0.42;
      if (fz - 0.28 > -maxZ) {
        mb.addCylinder(wx, y0 + 0.42, fz, Math.min(0.32, wPad * 0.28), Math.min(0.34, wPad * 0.3), 0.72, 8, style.trim);
        mb.addCylinder(
          wx,
          y0 + 0.76,
          fz,
          Math.min(0.24, wPad * 0.22),
          Math.min(0.24, wPad * 0.22),
          0.08,
          8,
          style.glowAlt
        );
      }
    }
    return;
  }

  if (id === 'repairbay') {
    // 4x3 Diagnostic dockyard + repair gantry annex on +X
    if (rightSpace >= 0.55) {
      const wx = box.maxX + 0.08 + (rightSpace - 0.04) * 0.5;
      const wBay = Math.min(rightSpace - 0.08, 2.1);
      const dBay = Math.min(maxZ * 1.45, 3.8);
      mb.addBeveledBox(wx, y0 + 0.08, 0, wBay, 0.16, dBay, 0.04, style.trim);
      // Diagnostic gantry frame
      for (const sz of [-1, 1]) {
        mb.addBox(wx, y0 + 0.78, sz * dBay * 0.36, 0.26, 1.36, 0.26, style.hullAlt);
      }
      mb.addBeveledBox(wx, y0 + 1.52, 0, Math.min(0.42, wBay * 0.46), 0.22, dBay * 0.84, 0.04, style.accent);
      mb.addBox(wx, y0 + 1.36, 0, 0.18, 0.08, dBay * 0.58, style.glow);
      addCrateCluster(mb, wx, y0 + 0.16, 0, 0.82, style);
    }
    return;
  }

  if (id === 'tech') {
    // 4x3 Research campus + cryo-server / sensor annex wing on +X
    if (rightSpace >= 0.55) {
      const wx = box.maxX + 0.08 + (rightSpace - 0.04) * 0.5;
      const wAnn = Math.min(rightSpace - 0.08, 2.15);
      const dAnn = Math.min(maxZ * 1.42, 3.6);
      mb.addBeveledBox(wx, y0 + 0.56, 0, wAnn * 0.84, 1.12, dAnn * 0.78, 0.06, style.hullAlt);
      mb.addBeveledBox(wx, y0 + 1.18, 0, wAnn * 0.68, 0.22, dAnn * 0.62, 0.04, style.trim);
      // Glowing data core strips & cooling fins
      for (let i = -1; i <= 1; i++) {
        mb.addBox(wx + wAnn * 0.43, y0 + 0.58, i * (dAnn * 0.2), 0.08, 0.72, 0.18, style.glow);
      }
      // Roof sensor mast
      mb.addCylinder(wx, y0 + 1.62, 0, 0.08, 0.12, 0.74, 6, style.trim);
      mb.addBox(wx, y0 + 2.02, 0, 0.24, 0.14, 0.24, style.glowAlt);
    }
    return;
  }

  if (id === 'power' || id === 'extractor' || id === 'radar' || id === 'alloysilo') {
    // 3x2 Auxiliary hall / condenser / relay annex / ingot manifold on +X
    if (rightSpace >= 0.45) {
      const wx = box.maxX + 0.06 + (rightSpace - 0.04) * 0.5;
      const wW = Math.min(rightSpace - 0.06, 1.85);
      const dW = Math.min(maxZ * 1.45, 2.75);
      if (id === 'power') {
        mb.addBeveledBox(wx, y0 + 0.46, 0, wW * 0.85, 0.92, dW * 0.82, 0.05, style.hullAlt);
        mb.addCylinder(
          wx,
          y0 + 1.12,
          -dW * 0.18,
          Math.min(0.24, wW * 0.25),
          Math.min(0.28, wW * 0.28),
          0.52,
          8,
          style.trim
        );
        mb.addCylinder(
          wx,
          y0 + 1.12,
          dW * 0.18,
          Math.min(0.24, wW * 0.25),
          Math.min(0.28, wW * 0.28),
          0.52,
          8,
          style.trim
        );
        mb.addBox(wx, y0 + 0.96, 0, wW * 0.65, 0.08, dW * 0.68, style.glow);
        mb.addPipe(
          [
            [box.maxX - 0.15, y0 + 0.65, 0],
            [wx, y0 + 0.65, 0],
          ],
          0.07,
          6,
          M.steel || style.trim
        );
      } else if (id === 'extractor') {
        addCondenserWing(mb, wx, y0, 0, wW, dW, style, M);
        mb.addPipe(
          [
            [box.maxX - 0.15, y0 + 0.72, 0],
            [wx, y0 + 0.72, 0],
          ],
          0.075,
          6,
          M.steel || style.trim
        );
      } else if (id === 'radar') {
        mb.addBeveledBox(wx, y0 + 0.48, 0, wW * 0.82, 0.96, dW * 0.78, 0.05, style.hullAlt);
        mb.addBox(wx + wW * 0.4, y0 + 0.52, 0, 0.07, 0.56, dW * 0.52, style.glow);
        mb.addCylinder(wx, y0 + 1.24, 0, 0.08, 0.12, 0.62, 6, style.trim);
        mb.addPrism(wx, y0 + 1.62, 0, 6, Math.min(0.32, wW * 0.35), 0.08, 0.24, { ...style.accent, rot: [0.45, 0, 0] });
      } else {
        // alloysilo: ingot hopper manifold + stacked alloy pallets
        mb.addBeveledBox(wx, y0 + 0.18, 0, wW * 0.88, 0.36, dW * 0.84, 0.04, style.trim);
        addCrateCluster(mb, wx, y0 + 0.36, -dW * 0.18, clamp(wW * 0.55, 0.6, 0.95), style);
        addCrateCluster(mb, wx, y0 + 0.36, dW * 0.2, clamp(wW * 0.55, 0.6, 0.95), style);
        mb.addPipe(
          [
            [box.maxX - 0.15, y0 + 0.65, 0],
            [wx, y0 + 0.65, 0],
          ],
          0.07,
          6,
          style.accent
        );
      }
    }
    return;
  }

  if (id === 'silo') {
    // 2x3 Auxiliary Vitrix pressurization manifold on +Z
    if (frontSpace >= 0.45) {
      const wz = box.maxZ + 0.06 + (frontSpace - 0.04) * 0.5;
      const dW = Math.min(frontSpace - 0.06, 1.85);
      const wW = Math.min(maxX * 1.45, 2.75);
      mb.addBeveledBox(0, y0 + 0.14, wz, wW * 0.82, 0.28, dW * 0.82, 0.04, style.trim);
      for (const sx of [-1, 1]) {
        mb.addCylinder(
          sx * wW * 0.22,
          y0 + 0.58,
          wz,
          Math.min(0.24, dW * 0.26),
          Math.min(0.26, dW * 0.28),
          0.68,
          8,
          style.hullAlt
        );
        mb.addCylinder(
          sx * wW * 0.22,
          y0 + 0.86,
          wz,
          Math.min(0.27, dW * 0.29),
          Math.min(0.27, dW * 0.29),
          0.09,
          8,
          style.glow
        );
      }
      mb.addPipe(
        [
          [0, y0 + 0.55, box.maxZ - 0.15],
          [0, y0 + 0.55, wz],
        ],
        0.07,
        6,
        style.glow
      );
    }
    return;
  }

  if (id === 'geotap' || id === 'aegis_dome') {
    // 3x3 Stepped plinth + 4 corner emitter/cooling pylons + radial pipes/conduits
    for (const [cx, cz] of corners) {
      if (isPointClearOfBox(cx, cz, 0.28)) {
        if (id === 'geotap') {
          mb.addCylinder(cx, y0 + 0.54, cz, 0.24, 0.3, 1.08, 8, style.hullAlt);
          mb.addCylinder(cx, y0 + 1.08, cz, 0.28, 0.22, 0.14, 8, style.glow);
        } else {
          addPylon(mb, cx, y0, cz, 0.24, 1.28, style);
        }
        mb.addBox(cx * 0.62, y0 + 0.06, cz * 0.62, 0.12, 0.05, 0.88, {
          ...style.glow,
          rot: [0, -Math.atan2(cz, cx) + Math.PI * 0.5, 0],
        });
      }
    }
    return;
  }

  if (id === 'turret' || id === 'sam' || id === 'obelisk' || id === 'artillery' || id === 'hive' || id === 'emptower') {
    // 2x2 Armored bastion glacis curbs + corner bollards + ammo/capacitor crates
    const curbDistX = maxX - 0.14;
    const curbDistZ = maxZ - 0.14;
    const curbLenX = Math.max(0.8, maxX * 1.15);
    const curbLenZ = Math.max(0.8, maxZ * 1.15);
    for (const sz of [-1, 1]) {
      if (sz * curbDistZ > box.maxZ + 0.04 || sz * curbDistZ < box.minZ - 0.04) {
        mb.addBeveledBox(0, y0 + 0.1, sz * curbDistZ, curbLenX, 0.2, 0.22, 0.04, style.trim);
      }
    }
    for (const sx of [-1, 1]) {
      if (sx * curbDistX > box.maxX + 0.04 || sx * curbDistX < box.minX - 0.04) {
        mb.addBeveledBox(sx * curbDistX, y0 + 0.1, 0, 0.22, 0.2, curbLenZ, 0.04, style.trim);
      }
    }
    let placedCrate = false;
    for (const [cx, cz] of corners) {
      if (isPointClearOfBox(cx, cz, 0.22)) {
        if (!placedCrate) {
          addCrateCluster(mb, cx, y0, cz, 0.68, style);
          placedCrate = true;
        } else {
          mb.addBeveledBox(cx, y0 + 0.18, cz, 0.28, 0.36, 0.28, 0.03, style.hullAlt);
          mb.addBox(cx, y0 + 0.38, cz, 0.18, 0.06, 0.18, style.glow);
        }
      }
    }
  }
}

export function enhanceBuildingsForWave4Scale(
  buildingsByFaction: FactionModelMap<CpuMesh>,
  helpers: ScaleEnhanceHelpers = {}
): FactionModelMap<CpuMesh> {
  if (!buildingsByFaction || typeof buildingsByFaction !== 'object') return buildingsByFaction;

  const MeshBuilder = helpers.MeshBuilder || DefaultMeshBuilder;
  const M: Partial<MaterialMap> = helpers.M || {};
  const addConcretePad = helpers.addConcretePad || null;
  const styles = buildFactionStyles(M);

  for (const [factionId, bMap] of Object.entries(buildingsByFaction)) {
    if (!bMap || typeof bMap !== 'object') continue;
    const style = styles[factionId] || styles.ironbloom;

    for (const [id, model] of Object.entries(bMap)) {
      if (!model || !model.parts || !model.parts.body || !model.parts.body.mesh) continue;
      if (model.nativeScale) {
        if (!model.bounds) model.bounds = computeModelBounds(model.parts);
        continue;
      }
      const oldDims = OLD_BUILDING_FOOTPRINTS[id];
      const def = (BUILDINGS as Record<string, { w?: number; h?: number } | undefined>)[id];
      if (!oldDims || !def) {
        if (!model.bounds) model.bounds = computeModelBounds(model.parts);
        continue;
      }

      const [oldW, oldH] = oldDims;
      const newW = def.w || oldW;
      const newH = def.h || oldH;
      const isFortWall = id === 'wall' || id === 'wallgate' || id === 'wallturret';
      const isBastion2x2 = id === 'hive' || id === 'emptower';
      const needsScale = newW > oldW || newH > oldH;

      // Imposing AoE4-style fortified walls: keep seamless 1x1 XZ snapping, elevate rampart height 1.65x
      if (isFortWall) {
        const wallScaleY = 1.65;
        const newParts: Record<string, ModelPart<CpuMesh>> = {};
        for (const [partName, part] of Object.entries(model.parts)) {
          if (!part || !part.mesh) continue;
          const pv = part.pivot || [0, 0, 0];
          const transformed = filterAndTransformMesh(part.mesh, {
            scaleXZ: 1.0,
            scaleY: wallScaleY,
            stripPad: false,
          });
          newParts[partName] = {
            ...part,
            mesh: transformed,
            pivot: [pv[0], pv[1] * wallScaleY, pv[2]],
          };
        }
        model.parts = newParts;
        model.mesh = newParts.body?.mesh || model.mesh;
        model.bounds = computeModelBounds(newParts);
        continue;
      }

      if (!needsScale && !isBastion2x2) {
        if (!model.bounds) model.bounds = computeModelBounds(model.parts);
        continue;
      }

      const limX = newW * TILE_SIZE * 0.49 - 0.02;
      const limZ = newH * TILE_SIZE * 0.49 - 0.02;

      if (!needsScale && isBastion2x2) {
        // Scale 2x2 hive/emptower superstructure imposingly tall and add armored bastion corner crates
        const bodyMesh = model.parts.body.mesh;
        const b = bodyMesh.bounds || computeMeshBounds(bodyMesh);
        let bMinX = b.minX,
          bMaxX = b.maxX,
          bMinZ = b.minZ,
          bMaxZ = b.maxZ;
        for (const [partName, part] of Object.entries(model.parts)) {
          if (partName === 'body' || !part || !part.mesh) continue;
          const pb = part.mesh.bounds || computeMeshBounds(part.mesh);
          const pv = part.pivot || [0, 0, 0];
          bMinX = Math.min(bMinX, pb.minX + pv[0]);
          bMaxX = Math.max(bMaxX, pb.maxX + pv[0]);
          bMinZ = Math.min(bMinZ, pb.minZ + pv[2]);
          bMaxZ = Math.max(bMaxZ, pb.maxZ + pv[2]);
        }
        const mExtX = Math.max(Math.abs(bMinX), Math.abs(bMaxX), 0.01);
        const mExtZ = Math.max(Math.abs(bMinZ), Math.abs(bMaxZ), 0.01);
        const bastionXZ = clamp(1.12, 1.0, Math.min((limX - 0.04) / mExtX, (limZ - 0.04) / mExtZ));
        const bastionY = bastionXZ * 1.32;

        const newParts: Record<string, ModelPart<CpuMesh>> = {};
        const scaledBody = filterAndTransformMesh(bodyMesh, { scaleXZ: bastionXZ, scaleY: bastionY, stripPad: false });
        for (const [partName, part] of Object.entries(model.parts)) {
          if (partName === 'body' || !part || !part.mesh) continue;
          const pv = part.pivot || [0, 0, 0];
          newParts[partName] = {
            ...part,
            mesh: filterAndTransformMesh(part.mesh, { scaleXZ: bastionXZ, scaleY: bastionY, stripPad: false }),
            pivot: [pv[0] * bastionXZ, pv[1] * bastionY, pv[2] * bastionXZ],
          };
        }

        const sb = scaledBody.bounds || computeMeshBounds(scaledBody);
        const wingMb = new MeshBuilder();
        addWingGeometry(wingMb, id, style, PAD_H + 0.04, limX, limZ, sb, newW, newH, M);
        const mergedMb = new MeshBuilder();
        mergedMb.merge(scaledBody);
        if (wingMb.triangleCount > 0) mergedMb.merge(wingMb);
        const built: CpuMesh = mergedMb.build();
        built.bounds = computeMeshBounds(built);
        newParts.body = { ...model.parts.body, mesh: built };

        const ordered: Record<string, ModelPart<CpuMesh>> = { body: newParts.body };
        for (const k of Object.keys(model.parts)) {
          if (k !== 'body' && newParts[k]) ordered[k] = newParts[k];
        }
        model.parts = ordered;
        model.mesh = built;
        model.bounds = computeModelBounds(ordered);
        continue;
      }

      // 1. Strip the old base pad from body so we can scale the superstructure imposingly
      const strippedBody = filterAndTransformMesh(model.parts.body.mesh, {
        scale: 1,
        stripPad: true,
        oldW,
        oldH,
      });

      // 2. Measure superstructure XZ & Y bounds across body + all subparts
      let subMinX = strippedBody.bounds.minX;
      let subMaxX = strippedBody.bounds.maxX;
      let subMinZ = strippedBody.bounds.minZ;
      let subMaxZ = strippedBody.bounds.maxZ;
      const subMinY = strippedBody.bounds.minY;

      for (const [partName, part] of Object.entries(model.parts)) {
        if (partName === 'body' || !part || !part.mesh) continue;
        const pb = part.mesh.bounds || computeMeshBounds(part.mesh);
        const pv = part.pivot || [0, 0, 0];
        const ppv = part.parent && model.parts[part.parent] ? model.parts[part.parent].pivot || [0, 0, 0] : [0, 0, 0];
        const ox = pv[0] + ppv[0];
        const oz = pv[2] + ppv[2];
        subMinX = Math.min(subMinX, pb.minX + ox);
        subMaxX = Math.max(subMaxX, pb.maxX + ox);
        subMinZ = Math.min(subMinZ, pb.minZ + oz);
        subMaxZ = Math.max(subMaxZ, pb.maxZ + oz);
      }

      // 3. AoE4 monumental scale factor clamped strictly inside new footprint bounds
      const rawUScale = clamp(Math.min(newW / oldW, newH / oldH) * 1.32, 1.28, 1.68);
      const maxExtX = Math.max(Math.abs(subMinX), Math.abs(subMaxX), 0.01);
      const maxExtZ = Math.max(Math.abs(subMinZ), Math.abs(subMaxZ), 0.01);
      const uScale = Math.min(rawUScale, (limX - 0.02) / maxExtX, (limZ - 0.02) / maxExtZ);
      const scaleY = uScale * 1.24;

      // 4. Seat scaled superstructure flush on new base apron (y0 ~ 0.23)
      const newPadY = PAD_H + 0.05;
      const oldPadRefY = 0.225;
      let dy = newPadY - oldPadRefY * scaleY;
      if (subMinY * scaleY + dy < 0.06) {
        dy = 0.06 - subMinY * scaleY;
      }

      // 5. Asymmetric shift when footprint is non-square (leaves room for architectural wing)
      let dx = 0;
      let dz = 0;
      const freeLeftX = subMinX * uScale - (-limX + 0.04);
      const freeRightX = limX - 0.04 - subMaxX * uScale;
      const freeBackZ = subMinZ * uScale - (-limZ + 0.04);

      if (newW > newH) {
        if (freeLeftX > 0.22 && freeRightX > 0.05) {
          dx = -Math.min(freeLeftX * 0.85, (newW - newH) * TILE_SIZE * 0.28);
        } else if (freeBackZ > 0.18) {
          dz = -Math.min(freeBackZ * 0.65, 0.34);
        }
      } else if (newH > newW) {
        if (freeBackZ > 0.22) {
          dz = -Math.min(freeBackZ * 0.85, (newH - newW) * TILE_SIZE * 0.28);
        }
      }

      // 6. Scale & shift every part, keeping parent-child pivot chains exact
      const newParts: Record<string, ModelPart<CpuMesh>> = {};
      const scaledBody = filterAndTransformMesh(strippedBody, {
        scaleXZ: uScale,
        scaleY,
        dx,
        dy,
        dz,
        stripPad: false,
      });

      for (const [partName, part] of Object.entries(model.parts)) {
        if (!part || !part.mesh) continue;
        if (partName === 'body') continue;
        const origPivot = part.pivot || [0, 0, 0];
        const isChild = Boolean(part.parent);
        const newPivot: [number, number, number] = [
          origPivot[0] * uScale + (isChild ? 0 : dx),
          origPivot[1] * scaleY + (isChild ? 0 : dy),
          origPivot[2] * uScale + (isChild ? 0 : dz),
        ];
        const scaledPartMesh = filterAndTransformMesh(part.mesh, {
          scaleXZ: uScale,
          scaleY,
          dx: 0,
          dy: 0,
          dz: 0,
          stripPad: false,
        });
        newParts[partName] = {
          ...part,
          mesh: scaledPartMesh,
          pivot: newPivot,
        };
      }

      // 7. Build full-footprint faction apron + role wing & merge into body
      const apronMb = new MeshBuilder();
      const y0 = addFactionBaseApron(apronMb, newW, newH, style, addConcretePad, M);
      const box = {
        minX: subMinX * uScale + dx,
        maxX: subMaxX * uScale + dx,
        minZ: subMinZ * uScale + dz,
        maxZ: subMaxZ * uScale + dz,
      };
      addWingGeometry(apronMb, id, style, y0, limX, limZ, box, newW, newH, M);

      const finalBodyMb = new MeshBuilder();
      finalBodyMb.merge(apronMb);
      finalBodyMb.merge(scaledBody);
      const finalBodyMesh: CpuMesh = finalBodyMb.build();
      finalBodyMesh.bounds = computeMeshBounds(finalBodyMesh);

      newParts.body = {
        ...model.parts.body,
        mesh: finalBodyMesh,
        pivot: [0, 0, 0],
      };

      // Preserve original part ordering (body first)
      const orderedParts: Record<string, ModelPart<CpuMesh>> = { body: newParts.body };
      for (const partName of Object.keys(model.parts)) {
        if (partName !== 'body' && newParts[partName]) {
          orderedParts[partName] = newParts[partName];
        }
      }

      model.parts = orderedParts;
      model.mesh = finalBodyMesh;
      model.bounds = computeModelBounds(orderedParts);
      if (Array.isArray(model.smokeAnchors) && model.smokeAnchors.length > 0) {
        model.smokeAnchors = model.smokeAnchors.map(([ax, ay, az]): [number, number, number] => [
          ax * uScale + dx,
          ay * scaleY + dy,
          az * uScale + dz,
        ]);
      }
    }
  }

  return buildingsByFaction;
}
