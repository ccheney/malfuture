/**
 * Procedural 3D model library for MALFUTURE (Moebius / Ligne-Claire Cyberpunk RTS).
 * Contains 14 buildings (yard + 13 buildable), 10 units, 3 crystals, and 6 lush props.
 * Every mesh uses the 14-float flat-shaded comic vertex layout from MeshBuilder.
 */

import { buildSwarmDrone } from './swarmDrone.js';
import { TILE_SIZE, SeededRNG } from '../engine/math.js';
import { MeshBuilder, SPIN_PART } from '../engine/meshBuilder.js';
import { PALETTE, hexToRgb } from './palette.js';
import type { RGB } from './palette.js';
import { buildFactionBuildings } from './factionBuildings.js';
import { buildFactionUnits } from './factionUnits.js';
import { buildExpansionModels } from './expansionModels.js';
import { buildWave2Models } from './wave2Models.js';
import { buildWave4CityProps } from './cityPropsWave4.js';
import { buildWave5CityProps } from './cityPropsWave5.js';
import { buildWave6CityProps } from './cityPropsWave6.js';
import { buildWave7CityProps } from './cityPropsWave7.js';
import { buildSolarpunkProps } from './solarpunk/index.js';
import { enhanceBuildingsForWave4Scale } from './buildingScaleWave4.js';
import { buildNativeFactionBuildings } from './buildings/index.js';
import { buildFactionPropModels } from './factionPropModels.js';

export type Vec3Tuple = [number, number, number];

export type MaterialDef = {
  color: RGB;
  specHatch: number;
  emissive: number;
  factionMask: number;
  blinkMode?: number;
};

export interface MaterialMap extends Record<string, MaterialDef> {
  pad: MaterialDef;
  concrete: MaterialDef;
  asphalt: MaterialDef;
  cliff: MaterialDef;
  sandstone: MaterialDef;
  terracotta: MaterialDef;
  megacity: MaterialDef;
  gunmetal: MaterialDef;
  steel: MaterialDef;
  chalk: MaterialDef;
  rust: MaterialDef;
  recess: MaterialDef;
  faction1: MaterialDef;
  faction2: MaterialDef;
  faction1Matte: MaterialDef;
  faction2Matte: MaterialDef;
  cyanGlow: MaterialDef;
  cyanSoft: MaterialDef;
  greenGlow: MaterialDef;
  greenMid: MaterialDef;
  amberGlow: MaterialDef;
  neonRed: MaterialDef;
  redNeon: MaterialDef;
  yellowScreen: MaterialDef;
  bark: MaterialDef;
  foliageSun: MaterialDef;
  foliageOlive: MaterialDef;
  foliageMid: MaterialDef;
  foliageDeep: MaterialDef;
  mossDark: MaterialDef;
  mossMid: MaterialDef;
  basalt: MaterialDef;
  copper: MaterialDef;
  sporeCap: MaterialDef;
  slagGlow: MaterialDef;
  cityHull: MaterialDef;
  cityHullMatte: MaterialDef;
  cityTrim: MaterialDef;
  cityNeonA: MaterialDef;
  cityNeonB: MaterialDef;
}

export interface MeshBounds {
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
}

export interface CpuMesh {
  vertices: Float32Array;
  indices: Uint32Array;
  vertexCount: number;
  triangleCount: number;
  bounds?: MeshBounds;
}

export interface ModelPart<TMesh = CpuMesh> {
  mesh: TMesh;
  pivot: Vec3Tuple;
  parent: string | null;
  material?: MaterialDef;
}

export type SmokeAnchorTuple = Vec3Tuple | [number, number, number, number];

export interface ModelDef<TMesh = CpuMesh> {
  id: string;
  parts: Record<string, ModelPart<TMesh>>;
  mesh: TMesh | null;
  bounds?: MeshBounds;
  radius?: number;
  faction?: string;
  w?: number;
  h?: number;
  smokeAnchors?: SmokeAnchorTuple[];
  nativeScale?: boolean;
  [key: string]: unknown;
}

export type ModelMap<TMesh = CpuMesh> = Record<string, ModelDef<TMesh>>;
export type FactionModelMap<TMesh = CpuMesh> = Record<string, ModelMap<TMesh>>;

export interface ModelLibrary<TMesh = CpuMesh> {
  buildings: ModelMap<TMesh>;
  units: ModelMap<TMesh>;
  buildingsByFaction: FactionModelMap<TMesh>;
  unitsByFaction: FactionModelMap<TMesh>;
  crystals: ModelMap<TMesh>;
  props: ModelMap<TMesh>;
  ambient: ModelMap<TMesh>;
  debris: ModelMap<TMesh>;
  expansion: ModelMap<TMesh>;
  features: ModelMap<TMesh>;
  wave2: ModelMap<TMesh>;
}

export interface ModelFactoryHelpers {
  MeshBuilder: typeof MeshBuilder;
  M: MaterialMap;
  makePart: (
    builder: MeshBuilder,
    pivot?: Vec3Tuple,
    parent?: string | null,
    material?: MaterialDef
  ) => ModelPart<CpuMesh>;
  makeModel: (
    id: string,
    parts: Record<string, ModelPart<CpuMesh>>,
    extra?: Record<string, unknown>
  ) => ModelDef<CpuMesh>;
}

export type LatticeLegOptions = MaterialDef & {
  postSize?: number;
  braceRadius?: number;
};

export interface FactionBuildingHelpers extends ModelFactoryHelpers {
  addConcretePad: (mb: MeshBuilder, wTiles: number, hTiles: number) => number;
  addRoofRailing: (
    mb: MeshBuilder,
    x0: number,
    z0: number,
    x1: number,
    z1: number,
    y: number,
    height?: number,
    mat?: MaterialDef
  ) => void;
  addSlitWindow: (
    mb: MeshBuilder,
    cx: number,
    cy: number,
    cz: number,
    w: number,
    h: number,
    d: number,
    glowMat?: MaterialDef,
    rotY?: number
  ) => void;
  addPipeBundle: (
    mb: MeshBuilder,
    x: number,
    yStart: number,
    yEnd: number,
    z: number,
    count?: number,
    radius?: number,
    spacing?: number,
    axis?: 'x' | 'z',
    mat?: MaterialDef
  ) => void;
  addLatticeLeg: (
    mb: MeshBuilder,
    x: number,
    z: number,
    baseY: number,
    topY: number,
    span: number,
    opts: LatticeLegOptions
  ) => void;
  addCantileverCabin: (
    mb: MeshBuilder,
    cx: number,
    cy: number,
    cz: number,
    w: number,
    h: number,
    d: number,
    cabinMat?: MaterialDef,
    windowMat?: MaterialDef,
    facing?: '+z' | '-z' | '+x' | '-x'
  ) => void;
  addPadMossCorners: (
    mb: MeshBuilder,
    wTiles: number,
    hTiles: number,
    y0: number,
    seed?: number,
    corners?: Array<[number, number, number]> | null
  ) => void;
}

export interface ScaleEnhanceHelpers {
  MeshBuilder?: typeof MeshBuilder;
  M?: Partial<MaterialMap>;
  addConcretePad?: ((mb: MeshBuilder, wTiles: number, hTiles: number) => number) | null;
  makePart?: ModelFactoryHelpers['makePart'];
  makeModel?: ModelFactoryHelpers['makeModel'];
}

export interface FoliageClusterOptions {
  seed?: number;
  puffCount?: number;
  squash?: number;
}

const M: MaterialMap = {
  pad: { color: PALETTE.terrain.concreteLight, specHatch: 0.0, emissive: 0.0, factionMask: 0.0 },
  concrete: { color: PALETTE.terrain.concrete, specHatch: 0.0, emissive: 0.0, factionMask: 0.0 },
  asphalt: { color: PALETTE.terrain.asphalt, specHatch: 0.05, emissive: 0.0, factionMask: 0.0 },
  cliff: { color: PALETTE.terrain.cliff, specHatch: 0.0, emissive: 0.0, factionMask: 0.0 },
  sandstone: { color: PALETTE.terrain.sandstone, specHatch: 0.0, emissive: 0.0, factionMask: 0.0 },
  terracotta: { color: PALETTE.terrain.dirt, specHatch: 0.0, emissive: 0.0, factionMask: 0.0 },
  megacity: { color: PALETTE.terrain.megacity, specHatch: 0.45, emissive: 0.0, factionMask: 0.0 },
  gunmetal: { color: PALETTE.metal.gunmetal, specHatch: 0.65, emissive: 0.0, factionMask: 0.0 },
  steel: { color: PALETTE.metal.deepSteel, specHatch: 0.78, emissive: 0.0, factionMask: 0.0 },
  chalk: { color: PALETTE.metal.chalk, specHatch: 0.25, emissive: 0.0, factionMask: 0.0 },
  rust: { color: PALETTE.metal.rust, specHatch: 0.45, emissive: 0.0, factionMask: 0.0 },
  recess: { color: PALETTE.ink, specHatch: 0.15, emissive: 0.0, factionMask: 0.0 },
  faction1: { color: PALETTE.factions.ironbloom.primary, specHatch: 0.65, emissive: 0.0, factionMask: 1.0 },
  faction2: { color: PALETTE.factions.ironbloom.secondary, specHatch: 0.6, emissive: 0.0, factionMask: 2.0 },
  faction1Matte: { color: PALETTE.factions.ironbloom.primary, specHatch: 0.08, emissive: 0.0, factionMask: 1.0 },
  faction2Matte: { color: PALETTE.factions.ironbloom.secondary, specHatch: 0.08, emissive: 0.0, factionMask: 2.0 },
  cyanGlow: { color: PALETTE.vitrix.voltaicMid, specHatch: 0.8, emissive: 1.4, factionMask: 0.0 },
  cyanSoft: { color: PALETTE.vitrix.voltaicDeep, specHatch: 0.7, emissive: 0.95, factionMask: 0.0 },
  greenGlow: { color: PALETTE.vitrix.viridianMid, specHatch: 0.75, emissive: 0.78, factionMask: 0.0 },
  greenMid: { color: PALETTE.vitrix.viridianDeep, specHatch: 0.75, emissive: 0.45, factionMask: 0.0 },
  amberGlow: { color: PALETTE.fx.explosionCore, specHatch: 0.6, emissive: 1.35, factionMask: 0.0 },
  neonRed: { color: PALETTE.fx.attackRed, specHatch: 0.5, emissive: 1.45, factionMask: 0.0 },
  redNeon: { color: hexToRgb('#ff4838'), specHatch: 0.4, emissive: 1.1, factionMask: 0.0 },
  yellowScreen: { color: hexToRgb('#ffe866'), specHatch: 0.35, emissive: 0.95, factionMask: 0.0 },
  bark: { color: PALETTE.terrain.cliff, specHatch: 0.0, emissive: 0.0, factionMask: 0.0 },
  foliageSun: { color: PALETTE.foliage.sunlit, specHatch: 0.0, emissive: 0.0, factionMask: 0.0 },
  foliageOlive: { color: PALETTE.foliage.olive, specHatch: 0.0, emissive: 0.0, factionMask: 0.0 },
  foliageMid: { color: PALETTE.foliage.mid, specHatch: 0.0, emissive: 0.0, factionMask: 0.0 },
  foliageDeep: { color: PALETTE.foliage.deep, specHatch: 0.0, emissive: 0.0, factionMask: 0.0 },
  mossDark: { color: hexToRgb('#2a452b'), specHatch: 0.0, emissive: 0.0, factionMask: 0.0 },
  mossMid: { color: hexToRgb('#466e38'), specHatch: 0.0, emissive: 0.0, factionMask: 0.0 },
  basalt: { color: hexToRgb('#262d36'), specHatch: 0.18, emissive: 0.0, factionMask: 0.0 },
  copper: { color: hexToRgb('#c86d42'), specHatch: 0.7, emissive: 0.0, factionMask: 0.0 },
  sporeCap: { color: PALETTE.vitrix.viridianMid, specHatch: 0.4, emissive: 0.68, factionMask: 0.0 },
  slagGlow: { color: PALETTE.vitrix.voltaicMid, specHatch: 0.55, emissive: 0.88, factionMask: 0.0 },
  // Per-instance recolored cyberpunk city building materials (resolved via PROP_INSTANCED_FS)
  cityHull: { color: PALETTE.terrain.megacity, specHatch: 0.48, emissive: 0.0, factionMask: 1.0 },
  cityHullMatte: { color: PALETTE.terrain.concrete, specHatch: 0.12, emissive: 0.0, factionMask: 1.0 },
  cityTrim: { color: PALETTE.metal.deepSteel, specHatch: 0.68, emissive: 0.0, factionMask: 2.0 },
  cityNeonA: { color: PALETTE.vitrix.voltaicMid, specHatch: 0.55, emissive: 1.15, factionMask: 3.0 },
  cityNeonB: { color: hexToRgb('#ffe866'), specHatch: 0.45, emissive: 0.95, factionMask: 4.0 },
};

const PAD_H = 0.18;

function scaleBuilder(mb: MeshBuilder, sx: number, sy = sx, sz = sx): MeshBuilder {
  const scaled = new MeshBuilder();
  scaled.merge(mb, 0, 0, 0, 0, 0, 0, sx, sy, sz);
  return scaled;
}

function makePart(
  builder: MeshBuilder,
  pivot: Vec3Tuple = [0, 0, 0],
  parent: string | null = null,
  material?: MaterialDef
): ModelPart<CpuMesh> {
  return material ? { mesh: builder.build(), pivot, parent, material } : { mesh: builder.build(), pivot, parent };
}

function makeModel(
  id: string,
  parts: Record<string, ModelPart<CpuMesh>>,
  extra: Record<string, unknown> = {}
): ModelDef<CpuMesh> {
  return {
    id,
    parts,
    mesh: parts.body ? parts.body.mesh : null,
    ...extra,
  };
}

function addConcretePad(mb: MeshBuilder, wTiles: number, hTiles: number): number {
  const w = wTiles * TILE_SIZE - 0.14;
  const d = hTiles * TILE_SIZE - 0.14;
  mb.addBeveledBox(0, PAD_H * 0.5, 0, w, PAD_H, d, 0.06, M.pad);
  mb.addBeveledBox(0, PAD_H + 0.025, 0, w - 0.24, 0.05, d - 0.24, 0.02, M.concrete);
  return PAD_H + 0.05;
}

/**
 * Chunky Moebius / Ligne-Claire faceted foliage dome cluster with deep underside,
 * mid/olive body lobes, and sunlit top crown domes.
 */
function addFoliageCluster(
  mb: MeshBuilder,
  cx: number,
  cy: number,
  cz: number,
  radius = 0.72,
  opts: FoliageClusterOptions = {}
): MeshBuilder {
  const rng = new SeededRNG(opts.seed !== undefined ? opts.seed : 9001);
  const puffs = opts.puffCount !== undefined ? opts.puffCount : 6;
  const squash = opts.squash !== undefined ? opts.squash : 0.88;

  const addDome = (px: number, py: number, pz: number, pr: number, mat: MaterialDef, rotY: number): void => {
    const sub = new MeshBuilder();
    const h = pr * 1.12 * squash;
    sub.addPrism(0, -h * 0.2, 0, 7, pr, pr * 0.68, h * 0.44, {
      ...mat,
      capTop: false,
    });
    sub.addPrism(0, h * 0.2, 0, 7, pr * 0.5, pr, h * 0.44, {
      ...mat,
      capBottom: false,
    });
    mb.merge(sub, px, py, pz, rng.range(-0.14, 0.14), rotY, rng.range(-0.14, 0.14));
  };

  // Deep shadow underside anchor
  addDome(cx, cy - radius * 0.06, cz, radius * 0.74, M.foliageDeep, rng.range(0, 6.28));
  // Mid/Olive central mass
  addDome(cx, cy + radius * 0.16, cz, radius * 0.72, M.foliageOlive, rng.range(0, 6.28));
  // Sunlit crown cap
  addDome(cx + radius * 0.06, cy + radius * 0.42, cz + radius * 0.05, radius * 0.54, M.foliageSun, rng.range(0, 6.28));

  for (let i = 0; i < puffs; i++) {
    const a = (i / puffs) * Math.PI * 2 + rng.range(-0.28, 0.28);
    const dist = radius * rng.range(0.36, 0.66);
    const pr = radius * rng.range(0.38, 0.56);
    const py = cy + rng.range(-radius * 0.08, radius * 0.34);
    const mat =
      py > cy + radius * 0.2 ? M.foliageSun : i % 3 === 0 ? M.foliageDeep : i % 2 === 0 ? M.foliageMid : M.foliageOlive;
    addDome(cx + Math.cos(a) * dist, py, cz + Math.sin(a) * dist, pr, mat, rng.range(0, 6.28));
  }
  return mb;
}

/**
 * Adds small organic olive moss/bush tufts along concrete pad corners.
 */
function addPadMossCorners(
  mb: MeshBuilder,
  wTiles: number,
  hTiles: number,
  y0: number,
  seed = 313,
  corners: Array<[number, number, number]> | null = null
): void {
  const hw = (wTiles * TILE_SIZE - 0.14) * 0.5 - 0.16;
  const hd = (hTiles * TILE_SIZE - 0.14) * 0.5 - 0.16;
  const list = corners || [
    [-hw, -hd, 0.26],
    [hw, hd, 0.22],
    [-hw + 0.22, hd - 0.04, 0.18],
  ];
  list.forEach(([mx, mz, r], idx) => {
    addFoliageCluster(mb, mx, y0 + r * 0.24, mz, r, {
      seed: seed + idx * 41,
      puffCount: 3,
      squash: 0.72,
    });
  });
}

/**
 * Adds a vertical exterior industrial pipe bundle with steel mounting collars.
 */
function addPipeBundle(
  mb: MeshBuilder,
  x: number,
  yStart: number,
  yEnd: number,
  z: number,
  count = 3,
  radius = 0.042,
  spacing = 0.11,
  axis: 'x' | 'z' = 'x',
  mat: MaterialDef = M.steel
): void {
  const h = Math.abs(yEnd - yStart);
  const midY = (yStart + yEnd) * 0.5;
  const halfSpan = (count - 1) * spacing * 0.5;
  for (let i = 0; i < count; i++) {
    const off = -halfSpan + i * spacing;
    const px = axis === 'x' ? x + off : x;
    const pz = axis === 'z' ? z + off : z;
    mb.addCylinder(px, midY, pz, radius, radius, h, 7, mat);
  }
  const collarCount = Math.max(2, Math.round(h / 0.65));
  const collarW = axis === 'x' ? count * spacing + 0.06 : radius * 2.8;
  const collarD = axis === 'z' ? count * spacing + 0.06 : radius * 2.8;
  for (let c = 0; c < collarCount; c++) {
    const cy = yStart + ((c + 0.5) / collarCount) * h;
    mb.addBox(x, cy, z, collarW, 0.06, collarD, M.gunmetal);
  }
}

/**
 * Adds a recessed dark industrial slit window with glowing inner pane.
 */
function addSlitWindow(
  mb: MeshBuilder,
  cx: number,
  cy: number,
  cz: number,
  w: number,
  h: number,
  d: number,
  glowMat: MaterialDef = M.cyanGlow,
  rotY = 0
): void {
  mb.addBox(cx, cy, cz, w, h, d, { ...M.recess, rot: [0, rotY, 0] });
  const fx = Math.sin(rotY) * (d * 0.35);
  const fz = Math.cos(rotY) * (d * 0.35);
  mb.addBox(cx + fx, cy, cz + fz, w * 0.84, h * 0.56, d * 0.65, { ...glowMat, rot: [0, rotY, 0] });
}

/**
 * Adds a cantilevered Moebius yellow/vermilion control cabin with recessed window & support struts.
 */
function addCantileverCabin(
  mb: MeshBuilder,
  cx: number,
  cy: number,
  cz: number,
  w: number,
  h: number,
  d: number,
  cabinMat: MaterialDef = M.faction2,
  windowMat: MaterialDef = M.cyanGlow,
  facing: '+z' | '-z' | '+x' | '-x' = '+z'
): void {
  mb.addBeveledBox(cx, cy, cz, w, h, d, 0.05, cabinMat);
  // Roof cap & trim rail
  mb.addBeveledBox(cx, cy + h * 0.5 + 0.04, cz, w + 0.06, 0.08, d + 0.06, 0.02, M.gunmetal);
  // Support struts underneath
  const off = Math.min(w, d) * 0.32;
  if (facing === '+z' || facing === '-z') {
    const sz = facing === '+z' ? -1 : 1;
    for (const sx of [-1, 1]) {
      mb.addPipe(
        [
          [cx + sx * off, cy - h * 0.45, cz + sz * d * 0.2],
          [cx + sx * off, cy - h * 0.88, cz + sz * d * 0.55],
        ],
        0.04,
        6,
        M.steel
      );
    }
    const wz = cz + (facing === '+z' ? d * 0.49 : -d * 0.49);
    addSlitWindow(mb, cx, cy + h * 0.06, wz, w * 0.72, h * 0.34, 0.08, windowMat, 0);
  } else {
    const sx = facing === '+x' ? -1 : 1;
    for (const sz of [-1, 1]) {
      mb.addPipe(
        [
          [cx + sx * w * 0.2, cy - h * 0.45, cz + sz * off],
          [cx + sx * w * 0.55, cy - h * 0.88, cz + sz * off],
        ],
        0.04,
        6,
        M.steel
      );
    }
    const wx = cx + (facing === '+x' ? w * 0.49 : -w * 0.49);
    addSlitWindow(mb, wx, cy + h * 0.06, cz, d * 0.72, h * 0.34, 0.08, windowMat, Math.PI * 0.5);
  }
}

/**
 * Adds a thin roof safety railing along a line segment from (x0,z0) to (x1,z1).
 */
function addRoofRailing(
  mb: MeshBuilder,
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  y: number,
  height = 0.18,
  mat: MaterialDef = M.steel
): void {
  const len = Math.hypot(x1 - x0, z1 - z0);
  const posts = Math.max(2, Math.round(len / 0.55) + 1);
  for (let i = 0; i < posts; i++) {
    const t = i / (posts - 1);
    mb.addCylinder(x0 + (x1 - x0) * t, y + height * 0.5, z0 + (z1 - z0) * t, 0.02, 0.02, height, 5, mat);
  }
  mb.addPipe(
    [
      [x0, y + height, z0],
      [x1, y + height, z1],
    ],
    0.022,
    5,
    mat
  );
}

function addHazardStrip(
  mb: MeshBuilder,
  cx: number,
  cy: number,
  cz: number,
  totalLen: number,
  h: number,
  thick: number,
  segments = 6,
  axis: 'x' | 'z' = 'x'
): void {
  const segLen = totalLen / segments;
  const start = -totalLen * 0.5 + segLen * 0.5;
  for (let i = 0; i < segments; i++) {
    const mat = i % 2 === 0 ? M.faction2 : M.recess;
    const off = start + i * segLen;
    if (axis === 'x') {
      mb.addBox(cx + off, cy, cz, segLen, h, thick, mat);
    } else {
      mb.addBox(cx, cy, cz + off, thick, h, segLen, mat);
    }
  }
}

function addLatticeLeg(
  mb: MeshBuilder,
  x: number,
  z: number,
  baseY: number,
  topY: number,
  span: number,
  opts: LatticeLegOptions
): void {
  const h = topY - baseY;
  const midY = baseY + h * 0.5;
  const s = span * 0.5;
  const postSize = opts.postSize !== undefined ? opts.postSize : 0.11;
  const braceRadius = opts.braceRadius !== undefined ? opts.braceRadius : 0.04;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      mb.addBox(x + sx * s, midY, z + sz * s, postSize, h, postSize, opts);
    }
  }
  const levels = Math.max(2, Math.round(h / 0.75));
  for (let i = 0; i < levels; i++) {
    const y0 = baseY + (i / levels) * h;
    const y1 = baseY + ((i + 1) / levels) * h;
    mb.addPipe(
      [
        [x - s, y0, z - s],
        [x + s, y1, z - s],
      ],
      braceRadius,
      6,
      opts
    );
    mb.addPipe(
      [
        [x + s, y0, z + s],
        [x - s, y1, z + s],
      ],
      braceRadius,
      6,
      opts
    );
    mb.addPipe(
      [
        [x - s, y0, z - s],
        [x - s, y1, z + s],
      ],
      braceRadius,
      6,
      opts
    );
    mb.addPipe(
      [
        [x + s, y0, z + s],
        [x + s, y1, z - s],
      ],
      braceRadius,
      6,
      opts
    );
    mb.addBox(x, y1, z, span + postSize * 0.75, Math.max(0.07, braceRadius * 1.45), span + postSize * 0.75, opts);
  }
}
/* Legacy base-faction building builders moved to src/assets/factionBuildings.js */

function buildSalvageNode(): ModelDef<CpuMesh> {
  const body = new MeshBuilder();
  body.addPrism(0, 0.12, 0, 8, 1.24, 1.45, 0.24, M.asphalt);
  body.addPrism(0, 0.34, 0, 6, 0.78, 0.96, 0.22, M.gunmetal);
  body.addCylinder(0, 0.95, 0, 0.18, 0.3, 1.05, 8, M.steel);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    body.addBox(Math.cos(a) * 0.64, 0.52, Math.sin(a) * 0.64, 0.16, 0.62, 0.28, {
      ...M.faction1,
      rot: [0.3, -a + Math.PI * 0.5, 0],
    });
  }

  const ringPivot: Vec3Tuple = [0, 1.56, 0];
  const ring = new MeshBuilder();
  ring.addCylinder(0, 0, 0, 0.26, 0.26, 0.16, 10, M.faction2);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    ring.addBeveledBox(Math.cos(a) * 0.56, 0.08, Math.sin(a) * 0.56, 0.22, 0.1, 0.09, 0.02, {
      ...M.amberGlow,
      rot: [0, -a + Math.PI * 0.5, 0],
    });
  }

  return makeModel(
    'salvageNode',
    {
      body: makePart(body),
      ring: makePart(ring, ringPivot),
    },
    { w: 1, h: 1 }
  );
}

/* ============================================================================
 * 10 UNITS (Facing +Z forward, base resting at Y = 0 except hovering gunship)
 * ==========================================================================*/

function scalePivot(pivot: Vec3Tuple, s: number): Vec3Tuple {
  return [pivot[0] * s, pivot[1] * s, pivot[2] * s];
}

/* ============================================================================
 * TERRAIN-BLENDED VITRIX BIO-MINERAL REEFS & 13 CYBERPUNK / FAUNA PROPS
 * ==========================================================================*/

type RockSlabSpec = [number, number, number, number, number, number, Vec3Tuple, MaterialDef];

function buildCrystals(): ModelMap<CpuMesh> {
  // 1. Standard Vitrix Viridian Cluster: low host-rock footing + unmistakable faceted green crystal spires
  const viridian = new MeshBuilder();
  const rockSlabs: RockSlabSpec[] = [
    [-0.18, 0.01, 0.14, 0.86, 0.24, 0.64, [0.12, 0.35, -0.1], M.sandstone],
    [0.24, 0.0, -0.16, 0.76, 0.22, 0.58, [-0.14, 1.12, 0.14], M.cliff],
    [-0.1, 0.02, -0.28, 0.64, 0.2, 0.5, [0.16, -0.65, 0.1], M.mossDark],
  ];
  for (const [x, y, z, sx, sy, sz, rot, mat] of rockSlabs) {
    viridian.addBeveledBox(x, y, z, sx, sy, sz, 0.06, { ...mat, rot, emissive: 0 });
  }
  viridian.addCrystalCluster(0.0, 0.06, 0.0, 7, 0.62, 1.15, {
    seed: 311,
    coreColor: PALETTE.vitrix.viridianCore,
    midColor: PALETTE.vitrix.viridianMid,
    deepColor: PALETTE.vitrix.viridianDeep,
    emissive: 1.25,
    specHatch: 0.78,
    tiltSpread: 0.48,
  });

  // 2. Volatile Voltaic Cluster: dark basalt crust + electric cyan-white faceted spires
  const voltaic = new MeshBuilder();
  const volRocks: RockSlabSpec[] = [
    [-0.16, 0.01, 0.16, 0.84, 0.26, 0.62, [0.14, 0.52, -0.12], M.cliff],
    [0.24, 0.0, -0.14, 0.76, 0.24, 0.58, [-0.16, 1.48, 0.14], M.basalt],
    [-0.08, 0.02, -0.26, 0.62, 0.22, 0.48, [0.14, -0.92, 0.16], M.asphalt],
  ];
  for (const [x, y, z, sx, sy, sz, rot, mat] of volRocks) {
    voltaic.addBeveledBox(x, y, z, sx, sy, sz, 0.06, { ...mat, rot, emissive: 0 });
  }
  voltaic.addCrystalCluster(0.0, 0.06, 0.0, 8, 0.66, 1.3, {
    seed: 619,
    coreColor: PALETTE.vitrix.voltaicCore,
    midColor: PALETTE.vitrix.voltaicMid,
    deepColor: PALETTE.vitrix.voltaicDeep,
    emissive: 1.45,
    specHatch: 0.85,
    tiltSpread: 0.52,
  });

  // 3. Subsided Geothermal Mineral Sinkhole (Seep Node)
  const seep = new MeshBuilder();
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + (i % 2) * 0.24;
    const rad = 0.72 + (i % 3) * 0.09;
    seep.addBeveledBox(Math.cos(a) * rad, 0.04, Math.sin(a) * rad, 0.56, 0.24, 0.42, 0.05, {
      ...(i % 2 === 0 ? M.cliff : M.basalt),
      rot: [0.22, -a + 0.15, i % 2 === 0 ? 0.12 : -0.14],
    });
  }
  seep.addBeveledBox(0.04, 0.04, -0.04, 0.88, 0.08, 0.74, 0.03, { ...M.slagGlow, rot: [0.02, 0.4, -0.02] });
  seep.addBeveledBox(-0.18, 0.1, 0.22, 0.36, 0.18, 0.28, 0.04, { ...M.mossDark, rot: [0.14, 0.7, -0.1] });

  return {
    viridian: makeModel('viridian', { body: makePart(viridian) }),
    voltaic: makeModel('voltaic', { body: makePart(voltaic) }),
    seep: makeModel('seep', { body: makePart(seep) }),
  };
}

function buildProps(): ModelMap<CpuMesh> {
  const addNeonSignBlade = (
    mb: MeshBuilder,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    matFrame: MaterialDef,
    matGlow: MaterialDef
  ): void => {
    mb.addBeveledBox(x, y, z, w, h, d, 0.025, matFrame);
    const sx = w >= d ? w * 0.84 : w + 0.04;
    const sz = d > w ? d * 0.84 : d + 0.04;
    mb.addBox(x, y, z, Math.max(0.05, sx), Math.max(0.08, h * 0.86), Math.max(0.05, sz), matGlow);
  };

  const addRoofBillboard = (
    mb: MeshBuilder,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    rotY: number,
    matFrame: MaterialDef,
    matGlowA: MaterialDef,
    matGlowB: MaterialDef
  ): void => {
    const c = Math.cos(rotY);
    const s = Math.sin(rotY);
    const legOff = w * 0.32;
    mb.addBox(x - c * legOff, y + 0.16, z + s * legOff, 0.08, 0.34, 0.08, M.steel);
    mb.addBox(x + c * legOff, y + 0.16, z - s * legOff, 0.08, 0.34, 0.08, M.steel);
    mb.addBeveledBox(x, y + 0.32 + h * 0.5, z, w, h, 0.14, 0.03, { ...matFrame, rot: [0, rotY, 0] });
    mb.addBox(x + s * 0.08, y + 0.32 + h * 0.5, z + c * 0.08, w * 0.84, h * 0.74, 0.04, {
      ...matGlowA,
      rot: [0, rotY, 0],
    });
    mb.addBox(x - s * 0.08, y + 0.32 + h * 0.5, z - c * 0.08, w * 0.8, h * 0.68, 0.04, {
      ...matGlowB,
      rot: [0, rotY, 0],
    });
  };

  // 1. treeCluster: Gnarled dark bark trunk + 5-7 overlapping Moebius foliage domes
  const treeCluster = new MeshBuilder();
  treeCluster.addCylinder(0, 0.42, 0, 0.15, 0.28, 0.86, 7, M.bark);
  treeCluster.addCylinder(-0.18, 0.72, 0.1, 0.07, 0.12, 0.46, 6, { ...M.bark, rot: [0.22, 0, 0.58] });
  treeCluster.addCylinder(0.18, 0.7, -0.08, 0.07, 0.12, 0.46, 6, { ...M.bark, rot: [-0.22, 0, -0.52] });
  treeCluster.addCylinder(0.04, 0.68, -0.18, 0.06, 0.1, 0.38, 6, { ...M.bark, rot: [-0.52, 0, 0.18] });
  // Splayed root buttresses
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.3;
    treeCluster.addBox(Math.cos(a) * 0.24, 0.1, Math.sin(a) * 0.24, 0.12, 0.22, 0.24, {
      ...M.bark,
      rot: [0.35, -a + Math.PI * 0.5, 0],
    });
  }
  addFoliageCluster(treeCluster, 0, 1.15, 0, 0.96, { seed: 404, puffCount: 7 });

  // 2. bushMoss: Low clustered olive-green riverbank/cliffside shrubs + small weathered sandstone rock
  const bushMoss = new MeshBuilder();
  bushMoss.addPrism(0.28, 0.14, 0.18, 6, 0.22, 0.36, 0.28, M.sandstone);
  bushMoss.addPrism(0.38, 0.1, -0.12, 5, 0.14, 0.24, 0.2, M.cliff);
  addFoliageCluster(bushMoss, -0.14, 0.22, -0.04, 0.52, { seed: 505, puffCount: 5, squash: 0.72 });
  addFoliageCluster(bushMoss, 0.16, 0.18, 0.22, 0.36, { seed: 506, puffCount: 4, squash: 0.68 });

  // 3. megaTower: Tall asymmetric cyberpunk tower with cantilevered monitor, pipes & rooftop greenery
  const megaTower = new MeshBuilder();
  megaTower.addBeveledBox(0, 0.14, 0, 2.15, 0.28, 1.95, 0.06, M.concrete);
  megaTower.addBeveledBox(-0.12, 1.15, 0.05, 1.65, 1.75, 1.5, 0.08, M.cityHull);
  megaTower.addBeveledBox(0.22, 2.35, -0.1, 1.32, 1.45, 1.24, 0.07, M.cityTrim);
  megaTower.addBeveledBox(0.18, 3.25, -0.05, 1.1, 0.68, 1.16, 0.06, M.cityHull);
  megaTower.addBeveledBox(0.18, 3.3, 0.68, 1.02, 0.72, 0.24, 0.04, M.cityTrim);
  megaTower.addBox(0.18, 3.3, 0.8, 0.82, 0.54, 0.06, M.cityNeonB);
  addPipeBundle(megaTower, -0.96, 0.26, 2.95, 0.15, 4, 0.045, 0.12, 'z', M.steel);
  addPipeBundle(megaTower, 0.9, 0.26, 2.45, -0.25, 3, 0.042, 0.11, 'z', M.gunmetal);
  addSlitWindow(megaTower, -0.45, 1.45, 0.8, 0.18, 0.92, 0.06, M.cityNeonA, 0);
  addSlitWindow(megaTower, 0.32, 2.15, 0.54, 0.18, 0.72, 0.06, M.cityNeonB, 0);
  addSlitWindow(megaTower, -0.96, 1.42, -0.35, 0.2, 0.84, 0.06, M.cityNeonA, Math.PI * 0.5);
  megaTower.addCylinder(-0.12, 3.88, -0.22, 0.025, 0.04, 0.72, 6, M.steel);
  megaTower.addCylinder(0.42, 3.78, -0.28, 0.02, 0.035, 0.55, 6, M.steel);
  megaTower.addBox(-0.12, 4.26, -0.22, 0.12, 0.12, 0.12, M.cityNeonA);
  addNeonSignBlade(megaTower, -1.04, 1.38, 0.42, 0.22, 1.28, 0.12, M.cityTrim, M.cityNeonA);
  addRoofBillboard(megaTower, 0.12, 3.56, 0.28, 0.96, 0.52, 0.18, M.cityTrim, M.cityNeonA, M.cityNeonB);
  megaTower.addBox(0, 0.48, 0.82, 1.36, 0.08, 0.16, M.cityNeonB);
  addFoliageCluster(megaTower, -0.58, 2.12, 0.48, 0.42, { seed: 606, puffCount: 4, squash: 0.75 });
  addFoliageCluster(megaTower, 0.52, 3.68, -0.25, 0.34, { seed: 607, puffCount: 4, squash: 0.75 });

  // 4. neonSign: Cyberpunk steel street pylon with glowing vertical neon signboard
  const neonSign = new MeshBuilder();
  neonSign.addBeveledBox(0, 0.12, 0, 0.74, 0.24, 0.74, 0.04, M.concrete);
  neonSign.addCylinder(0, 1.15, -0.08, 0.085, 0.11, 2.05, 8, M.steel);
  neonSign.addBeveledBox(0, 0.56, 0.08, 0.28, 0.36, 0.22, 0.03, M.cityTrim);
  neonSign.addBeveledBox(0, 1.65, 0.08, 0.76, 1.32, 0.16, 0.04, M.cityTrim);
  neonSign.addBox(0, 1.65, 0.16, 0.58, 1.12, 0.04, M.cityNeonA);
  neonSign.addBox(0, 1.96, 0.19, 0.42, 0.1, 0.03, M.cityNeonB);
  neonSign.addBox(-0.08, 1.68, 0.19, 0.32, 0.09, 0.03, M.recess);
  neonSign.addBox(0.06, 1.36, 0.19, 0.36, 0.09, 0.03, M.cityNeonB);

  // 5. pipeBridge: Industrial overhead pipe conduit arch/rack with hazard supports
  const pipeBridge = new MeshBuilder();
  for (const sx of [-1.25, 1.25]) {
    pipeBridge.addBeveledBox(sx, 0.12, 0, 0.56, 0.24, 0.88, 0.04, M.concrete);
    pipeBridge.addBox(sx, 0.82, -0.22, 0.16, 1.38, 0.16, { ...M.gunmetal, rot: [0.14, 0, 0] });
    pipeBridge.addBox(sx, 0.82, 0.22, 0.16, 1.38, 0.16, { ...M.gunmetal, rot: [-0.14, 0, 0] });
    addHazardStrip(pipeBridge, sx, 0.32, 0.3, 0.44, 0.14, 0.06, 4, 'x');
  }
  pipeBridge.addBeveledBox(0, 1.48, 0, 2.86, 0.18, 0.74, 0.03, M.steel);
  // Overhead industrial conduit pipes
  pipeBridge.addCylinder(0, 1.72, -0.16, 0.13, 0.13, 3.05, 10, { ...M.steel, axis: 'x' });
  pipeBridge.addCylinder(0, 1.72, 0.16, 0.13, 0.13, 3.05, 10, { ...M.rust, axis: 'x' });
  pipeBridge.addCylinder(0, 1.92, 0, 0.075, 0.075, 3.05, 8, { ...M.faction2, axis: 'x' });
  for (const fx of [-1.0, 0, 1.0]) {
    pipeBridge.addBox(fx, 1.74, 0, 0.1, 0.34, 0.64, M.gunmetal);
  }
  addFoliageCluster(pipeBridge, -1.25, 0.26, 0.36, 0.24, { seed: 707, puffCount: 3, squash: 0.7 });

  // 6. rockCrag: Terraced burnt-sienna terracotta/sandstone rock outcrop
  const rockCrag = new MeshBuilder();
  rockCrag.addPrism(0, 0.22, 0, 7, 0.78, 1.02, 0.44, M.cliff);
  rockCrag.addPrism(-0.14, 0.56, 0.06, 6, 0.54, 0.74, 0.34, M.terracotta);
  rockCrag.addPrism(-0.18, 0.86, 0.08, 6, 0.28, 0.48, 0.32, M.sandstone);
  rockCrag.addPrism(0.44, 0.32, -0.22, 5, 0.24, 0.42, 0.42, M.terracotta);
  addFoliageCluster(rockCrag, 0.32, 0.52, 0.22, 0.26, { seed: 808, puffCount: 4, squash: 0.72 });

  // 7. industrialComplex: Multi-tier cyberpunk factory block with side boiler stack
  const industrialComplex = new MeshBuilder();
  industrialComplex.addBeveledBox(0, 0.14, 0, 2.35, 0.28, 2.15, 0.06, M.concrete);
  industrialComplex.addBeveledBox(-0.22, 1.02, -0.1, 1.65, 1.5, 1.55, 0.07, M.cityHull);
  industrialComplex.addBeveledBox(0.54, 1.38, 0.18, 0.96, 2.2, 1.15, 0.07, M.cityTrim);
  industrialComplex.addBeveledBox(-0.32, 1.82, 0.42, 0.86, 0.74, 0.92, 0.06, M.cityTrim);
  addSlitWindow(industrialComplex, -0.32, 1.86, 0.9, 0.58, 0.22, 0.06, M.cityNeonA, 0);
  addSlitWindow(industrialComplex, 0.54, 1.48, 0.78, 0.2, 0.84, 0.06, M.cityNeonB, 0);
  addPipeBundle(industrialComplex, -1.06, 0.24, 2.45, -0.15, 4, 0.048, 0.13, 'z', M.steel);
  industrialComplex.addCylinder(0.62, 2.78, -0.26, 0.14, 0.18, 0.68, 8, M.gunmetal);
  industrialComplex.addBox(0.62, 3.12, -0.26, 0.18, 0.1, 0.18, M.cityNeonA);
  addNeonSignBlade(industrialComplex, 1.08, 1.48, 0.18, 0.2, 1.15, 0.12, M.cityTrim, M.cityNeonB);
  addFoliageCluster(industrialComplex, -0.64, 1.92, -0.44, 0.44, { seed: 901, puffCount: 5, squash: 0.75 });
  addFoliageCluster(industrialComplex, 0.68, 0.44, 0.76, 0.34, { seed: 902, puffCount: 4, squash: 0.72 });

  // 8. ruinedOverpass: Cracked concrete viaduct pier & broken steel highway girder stub
  const ruinedOverpass = new MeshBuilder();
  ruinedOverpass.addBeveledBox(0, 0.14, 0, 1.65, 0.28, 1.1, 0.05, M.concrete);
  ruinedOverpass.addBeveledBox(-0.42, 0.96, 0, 0.44, 1.48, 0.64, 0.04, M.pad);
  ruinedOverpass.addBeveledBox(0.42, 0.96, 0, 0.44, 1.48, 0.64, 0.04, M.pad);
  ruinedOverpass.addBeveledBox(0, 1.76, 0.06, 2.25, 0.24, 0.98, 0.04, { ...M.asphalt, rot: [0, 0, -0.06] });
  addHazardStrip(ruinedOverpass, 0, 1.66, 0.56, 1.85, 0.14, 0.06, 7, 'x');
  addFoliageCluster(ruinedOverpass, -0.58, 1.92, 0.12, 0.34, { seed: 903, puffCount: 4, squash: 0.72 });

  // 9. holoBillboard: Tall industrial gantry holding glowing multi-palette screen
  const holoBillboard = new MeshBuilder();
  holoBillboard.addBeveledBox(0, 0.14, 0, 1.35, 0.28, 0.92, 0.04, M.concrete);
  holoBillboard.addBox(-0.42, 1.35, 0, 0.16, 2.25, 0.18, M.steel);
  holoBillboard.addBox(0.42, 1.35, 0, 0.16, 2.25, 0.18, M.steel);
  holoBillboard.addBeveledBox(0, 2.15, 0.08, 1.78, 1.12, 0.22, 0.05, M.cityTrim);
  const neonSignA: MaterialDef = { ...M.cityNeonA, blinkMode: 3 };
  const neonSignB: MaterialDef = { ...M.cityNeonB, blinkMode: 3 };
  holoBillboard.addBox(0, 2.15, 0.2, 1.48, 0.86, 0.04, neonSignB);
  holoBillboard.addBox(-0.24, 2.24, 0.23, 0.68, 0.14, 0.03, neonSignA);
  holoBillboard.addBox(0.18, 1.94, 0.23, 0.82, 0.12, 0.03, M.recess);
  holoBillboard.addCylinder(0.58, 2.95, 0, 0.025, 0.038, 0.55, 6, M.steel);

  // 10. cyberCrateCluster: Roadside cargo containers, hazard drums & beacon relay
  const cyberCrateCluster = new MeshBuilder();
  cyberCrateCluster.addBeveledBox(-0.24, 0.3, 0, 1.05, 0.56, 0.62, 0.04, M.megacity);
  cyberCrateCluster.addBeveledBox(0.32, 0.24, 0.22, 0.52, 0.44, 0.48, 0.04, M.chalk);
  cyberCrateCluster.addBox(-0.24, 0.3, 0.32, 0.88, 0.12, 0.04, M.faction2Matte);
  cyberCrateCluster.addCylinder(0.48, 0.22, -0.24, 0.14, 0.14, 0.42, 8, M.rust);
  cyberCrateCluster.addCylinder(0.22, 0.22, -0.3, 0.14, 0.14, 0.42, 8, M.gunmetal);
  cyberCrateCluster.addCylinder(-0.62, 0.62, 0.22, 0.035, 0.04, 1.15, 6, M.steel);
  cyberCrateCluster.addBox(-0.62, 1.22, 0.22, 0.1, 0.1, 0.1, M.amberGlow);

  // 11. acidIslet: Mossy sandstone islet emerging inside the luminous acid river (ref_user_rts_valley.jpg)
  const acidIslet = new MeshBuilder();
  acidIslet.addPrism(0, 0.18, 0, 7, 0.74, 0.96, 0.46, M.mossDark);
  acidIslet.addPrism(-0.1, 0.42, 0.08, 6, 0.48, 0.66, 0.26, M.sandstone);
  addFoliageCluster(acidIslet, 0.08, 0.52, -0.06, 0.42, { seed: 904, puffCount: 5, squash: 0.65 });

  // 12. sporeFern: Overgrown alien-jungle tiered flora & marsh reeds
  const sporeFern = new MeshBuilder();
  sporeFern.addPrism(0, 0.12, 0, 6, 0.34, 0.46, 0.24, M.mossDark);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    sporeFern.addBox(Math.cos(a) * 0.32, 0.28, Math.sin(a) * 0.32, 0.18, 0.06, 0.52, {
      ...(i % 2 === 0 ? M.foliageSun : M.foliageOlive),
      rot: [0.42, -a, 0],
    });
  }
  sporeFern.addCylinder(0, 0.42, 0, 0.07, 0.11, 0.38, 6, M.mossMid);
  sporeFern.addCylinder(0, 0.62, 0, 0.12, 0.08, 0.12, 7, M.sporeCap);

  // 13. skyDrone: Floating high-altitude derelict megacity hover-pod (y = 5.6..7.2)
  const skyDrone = new MeshBuilder();
  const skyY = 6.2;
  skyDrone.addBeveledBox(0, skyY, 0, 0.98, 0.54, 1.38, 0.1, M.megacity);
  skyDrone.addBeveledBox(0, skyY + 0.18, -0.08, 0.68, 0.28, 0.94, 0.06, M.chalk);
  skyDrone.addBox(0, skyY, 0.7, 0.62, 0.16, 0.08, M.cyanGlow);
  for (const sx of [-0.62, 0.62]) {
    skyDrone.addCylinder(sx, skyY - 0.08, 0, 0.24, 0.28, 0.36, 8, M.gunmetal);
    skyDrone.addCylinder(sx, skyY - 0.28, 0, 0.18, 0.14, 0.1, 8, M.cyanGlow);
  }

  // 14. cyberSpire: Chamfered stepped corporate spire with vertical glowing corner spines & rooftop beacon crown (zero horizontal wrap rings!)
  const cyberSpire = new MeshBuilder();
  cyberSpire.addBeveledBox(0, 0.3, 0, 2.35, 0.6, 2.35, 0.08, M.concrete);
  cyberSpire.addBeveledBox(0, 2.95, 0, 1.84, 5.1, 1.84, 0.16, M.cityHull);
  cyberSpire.addBeveledBox(0, 6.35, 0, 1.36, 2.45, 1.36, 0.12, M.cityTrim);
  cyberSpire.addBeveledBox(0, 7.85, 0, 0.88, 1.15, 0.88, 0.08, M.cityHull);
  // Four vertical glowing corner spines climbing the spire
  for (const [cx, cz] of [
    [-0.86, 0.86],
    [0.86, 0.86],
    [-0.86, -0.86],
    [0.86, -0.86],
  ]) {
    cyberSpire.addBox(cx, 3.05, cz, 0.12, 4.7, 0.12, M.cityNeonA);
  }
  // Recessed vertical window slits on all 4 facades
  addSlitWindow(cyberSpire, -0.26, 3.2, 0.92, 0.2, 3.6, 0.07, M.cityNeonB, 0);
  addSlitWindow(cyberSpire, 0.28, 3.65, -0.92, 0.18, 3.1, 0.07, M.cityNeonB, 0);
  addSlitWindow(cyberSpire, -0.92, 3.1, 0.22, 0.2, 3.4, 0.07, M.cityNeonB, Math.PI * 0.5);
  addSlitWindow(cyberSpire, 0.92, 3.55, -0.2, 0.18, 2.95, 0.07, M.cityNeonB, Math.PI * 0.5);
  // Rooftop beacon crown & needle antenna
  cyberSpire.addBeveledBox(0, 8.58, 0, 1.04, 0.18, 1.04, 0.04, M.cityTrim);
  cyberSpire.addBox(0, 8.7, 0, 0.72, 0.1, 0.72, M.cityNeonB);
  cyberSpire.addCylinder(0, 9.45, 0, 0.045, 0.11, 1.65, 6, M.steel);
  cyberSpire.addBox(0, 10.3, 0, 0.16, 0.16, 0.16, M.cityNeonA);
  addNeonSignBlade(cyberSpire, 1.04, 3.85, 0.35, 0.24, 2.15, 0.12, M.cityTrim, M.cityNeonA);
  addNeonSignBlade(cyberSpire, -1.04, 4.45, -0.35, 0.24, 1.95, 0.12, M.cityTrim, M.cityNeonB);
  cyberSpire.addBox(0, 0.82, 0.96, 1.42, 0.1, 0.14, M.cityNeonB);
  addFoliageCluster(cyberSpire, -0.78, 0.55, 0.78, 0.34, { seed: 905, puffCount: 4, squash: 0.7 });

  // 15. habBlock: Dense brutalist cyberpunk residential block with scattered lived-in lit windows, street awning & roof greenery
  const habBlock = new MeshBuilder();
  habBlock.addBeveledBox(0, 0.2, 0, 2.55, 0.4, 2.1, 0.06, M.concrete);
  habBlock.addBeveledBox(0, 1.95, 0, 2.25, 3.25, 1.82, 0.08, M.cityHullMatte);
  habBlock.addBeveledBox(0.24, 3.95, -0.1, 1.55, 1.2, 1.38, 0.06, M.cityTrim);
  // Scattered asymmetrical lit apartment windows (no repetitive stripes!)
  const habWins: Array<[number, number, number, number, number, MaterialDef]> = [
    [-0.64, 1.28, 0.93, 0.32, 0.18, M.cityNeonB],
    [0.14, 1.36, 0.93, 0.44, 0.16, M.recess],
    [-0.22, 1.96, 0.93, 0.52, 0.18, M.cityNeonA],
    [0.64, 1.9, 0.93, 0.3, 0.18, M.cityNeonB],
    [-0.7, 2.66, 0.93, 0.36, 0.18, M.recess],
    [0.12, 2.58, 0.93, 0.48, 0.2, M.cityNeonB],
    [0.68, 3.16, 0.93, 0.32, 0.18, M.cityNeonA],
    [-0.48, 3.24, 0.93, 0.4, 0.18, M.cityNeonB],
  ];
  for (const [wx, wy, wz, ww, wh, wmat] of habWins) {
    habBlock.addBox(wx, wy, wz, ww, wh, 0.06, wmat);
  }
  habBlock.addBox(0, 0.85, 1.04, 1.95, 0.18, 0.28, M.cityTrim);
  habBlock.addBox(0, 0.82, 1.19, 1.8, 0.08, 0.05, M.cityNeonA);
  habBlock.addBeveledBox(-0.62, 3.72, 0.42, 0.52, 0.44, 0.48, 0.04, M.steel);
  habBlock.addCylinder(0.45, 4.78, 0.22, 0.06, 0.08, 0.75, 6, M.rust);
  addPipeBundle(habBlock, -1.14, 0.38, 3.45, -0.25, 3, 0.045, 0.12, 'z', M.steel);
  addPipeBundle(habBlock, 1.14, 0.38, 2.95, 0.15, 3, 0.042, 0.11, 'z', M.gunmetal);
  addNeonSignBlade(habBlock, 1.24, 2.18, 0.45, 0.24, 1.48, 0.12, M.cityTrim, M.cityNeonA);
  addRoofBillboard(habBlock, 0.24, 4.55, 0.1, 1.12, 0.56, 0.0, M.cityTrim, M.cityNeonB, M.cityNeonA);
  addFoliageCluster(habBlock, -0.68, 3.92, -0.45, 0.44, { seed: 910, puffCount: 5, squash: 0.72 });
  addFoliageCluster(habBlock, 0.82, 0.54, 0.78, 0.38, { seed: 911, puffCount: 4, squash: 0.7 });

  // 16. arcologyBlock: Wide cantilevered corporate complex with vertical glazing bay, twin roof pylons & draped foliage
  const arcologyBlock = new MeshBuilder();
  arcologyBlock.addBeveledBox(0, 0.24, 0, 2.95, 0.48, 2.35, 0.08, M.concrete);
  arcologyBlock.addBeveledBox(-0.22, 1.65, 0, 2.2, 2.45, 1.92, 0.08, M.cityTrim);
  arcologyBlock.addBeveledBox(0.58, 2.25, 0, 1.48, 3.3, 1.68, 0.08, M.cityHull);
  addSlitWindow(arcologyBlock, 0.58, 2.35, 0.85, 0.56, 2.45, 0.07, M.cityNeonA, 0);
  addSlitWindow(arcologyBlock, -0.48, 1.68, 0.97, 0.84, 1.15, 0.07, M.cityNeonB, 0);
  arcologyBlock.addBox(-0.78, 3.05, -0.4, 0.28, 0.9, 0.28, M.gunmetal);
  arcologyBlock.addBox(0.88, 4.1, -0.35, 0.26, 1.05, 0.26, M.gunmetal);
  arcologyBlock.addBox(0.88, 4.68, -0.35, 0.18, 0.14, 0.18, M.cityNeonA);
  addPipeBundle(arcologyBlock, -1.32, 0.46, 2.75, 0.2, 4, 0.048, 0.12, 'z', M.gunmetal);
  addNeonSignBlade(arcologyBlock, 1.4, 2.35, 0.38, 0.24, 1.65, 0.12, M.cityTrim, M.cityNeonB);
  addRoofBillboard(arcologyBlock, 0.48, 3.9, 0.18, 1.18, 0.58, -0.24, M.cityTrim, M.cityNeonA, M.cityNeonB);
  addFoliageCluster(arcologyBlock, -0.48, 3.02, 0.36, 0.52, { seed: 912, puffCount: 5, squash: 0.74 });
  addFoliageCluster(arcologyBlock, 1.15, 0.58, 0.84, 0.42, { seed: 913, puffCount: 4, squash: 0.72 });

  // 17. megaplexBlock: Wide 3-tower interlocking cyberpunk compound block with skybridge & giant monitor
  const megaplexBlock = new MeshBuilder();
  megaplexBlock.addBeveledBox(0, 0.28, 0, 5.45, 0.56, 4.25, 0.1, M.concrete);
  megaplexBlock.addBeveledBox(-1.45, 2.35, 0.18, 2.05, 3.85, 2.65, 0.09, M.cityHull);
  megaplexBlock.addBeveledBox(-1.55, 4.65, -0.1, 1.48, 1.1, 1.85, 0.07, M.cityTrim);
  megaplexBlock.addBeveledBox(0.15, 3.25, -0.35, 2.15, 5.65, 2.4, 0.1, M.cityTrim);
  megaplexBlock.addBeveledBox(0.15, 6.2, -0.35, 1.55, 0.95, 1.7, 0.07, M.cityHull);
  megaplexBlock.addBeveledBox(0.15, 5.2, 1.02, 1.52, 1.02, 0.3, 0.05, M.cityTrim);
  megaplexBlock.addBox(0.15, 5.2, 1.18, 1.24, 0.76, 0.06, M.cityNeonB);
  megaplexBlock.addBeveledBox(1.75, 1.95, 0.48, 1.68, 3.05, 2.3, 0.08, M.cityHullMatte);
  megaplexBlock.addBeveledBox(-0.1, 2.45, 1.25, 3.45, 0.48, 0.82, 0.05, M.cityHull);
  addSlitWindow(megaplexBlock, -0.1, 2.48, 1.68, 2.85, 0.16, 0.06, M.cityNeonA, 0);
  addSlitWindow(megaplexBlock, -1.65, 2.75, 1.52, 0.26, 2.4, 0.06, M.cityNeonB, 0);
  addSlitWindow(megaplexBlock, 1.75, 2.05, 1.65, 0.34, 1.85, 0.06, M.cityNeonA, 0);
  addPipeBundle(megaplexBlock, -2.52, 0.52, 4.1, 0.18, 4, 0.055, 0.14, 'z', M.steel);
  addPipeBundle(megaplexBlock, 2.62, 0.52, 3.3, 0.35, 3, 0.052, 0.13, 'z', M.rust);
  megaplexBlock.addCylinder(-0.18, 7.15, -0.45, 0.04, 0.07, 1.15, 6, M.steel);
  megaplexBlock.addCylinder(0.45, 7.02, -0.25, 0.035, 0.055, 0.9, 6, M.steel);
  megaplexBlock.addBox(-0.18, 7.75, -0.45, 0.18, 0.18, 0.18, M.cityNeonA);
  addRoofBillboard(megaplexBlock, -1.55, 5.2, -0.05, 1.24, 0.62, 0.12, M.cityTrim, M.cityNeonA, M.cityNeonB);
  addNeonSignBlade(megaplexBlock, 2.66, 2.15, 0.55, 0.28, 1.85, 0.14, M.cityTrim, M.cityNeonB);
  addFoliageCluster(megaplexBlock, -1.75, 4.42, 0.88, 0.58, { seed: 914, puffCount: 6, squash: 0.74 });
  addFoliageCluster(megaplexBlock, 1.75, 3.62, 0.55, 0.52, { seed: 915, puffCount: 5, squash: 0.74 });
  addFoliageCluster(megaplexBlock, -2.25, 0.68, 1.55, 0.48, { seed: 916, puffCount: 5, squash: 0.7 });

  // 18. skylineCitadel: Towering twin-spire corporate megastructure with vertical atrium glazing & elevated sky-gantry (zero horizontal wrap rings!)
  const skylineCitadel = new MeshBuilder();
  skylineCitadel.addBeveledBox(0, 0.32, 0, 4.75, 0.64, 3.95, 0.1, M.concrete);
  skylineCitadel.addBeveledBox(-0.35, 1.55, 0, 3.75, 1.95, 3.1, 0.09, M.cityHull);
  skylineCitadel.addBeveledBox(1.35, 1.45, 0.92, 1.58, 1.75, 1.48, 0.07, M.cityTrim);
  skylineCitadel.addBeveledBox(1.35, 2.55, 1.12, 1.18, 0.82, 1.12, 0.06, M.cityHullMatte);
  // West main spire & East secondary spire
  skylineCitadel.addBeveledBox(-1.05, 5.25, -0.15, 1.85, 5.8, 1.95, 0.1, M.cityTrim);
  skylineCitadel.addBeveledBox(-1.05, 8.65, -0.15, 1.25, 1.45, 1.35, 0.07, M.cityHull);
  skylineCitadel.addBeveledBox(1.1, 4.55, -0.35, 1.65, 4.45, 1.75, 0.09, M.cityHull);
  skylineCitadel.addBeveledBox(1.1, 7.15, -0.35, 1.12, 1.05, 1.18, 0.06, M.cityTrim);
  // Illuminated elevated sky-gantry linking both spires
  skylineCitadel.addBeveledBox(0.02, 5.35, -0.25, 2.25, 0.56, 0.92, 0.05, M.cityTrim);
  skylineCitadel.addBox(0.02, 5.35, 0.23, 1.75, 0.2, 0.06, M.cityNeonA);
  // Tall recessed vertical atrium glazing columns on both spires
  addSlitWindow(skylineCitadel, -1.05, 5.3, 0.84, 0.42, 4.8, 0.07, M.cityNeonA, 0);
  addSlitWindow(skylineCitadel, -1.05, 5.3, -1.12, 0.42, 4.8, 0.07, M.cityNeonB, 0);
  addSlitWindow(skylineCitadel, 1.1, 4.55, 0.54, 0.36, 3.6, 0.07, M.cityNeonB, 0);
  addSlitWindow(skylineCitadel, 1.94, 4.55, -0.35, 0.3, 3.4, 0.07, M.cityNeonA, Math.PI * 0.5);
  // Parapet trims & asymmetrical spires
  skylineCitadel.addCylinder(-1.05, 9.95, -0.15, 0.05, 0.11, 1.35, 6, M.steel);
  skylineCitadel.addBox(-1.05, 10.65, -0.15, 0.18, 0.18, 0.18, M.cityNeonA);
  skylineCitadel.addCylinder(1.25, 8.15, -0.25, 0.035, 0.065, 1.1, 6, M.steel);
  skylineCitadel.addBox(1.25, 8.72, -0.25, 0.16, 0.16, 0.16, M.cityNeonB);
  addRoofBillboard(skylineCitadel, 1.35, 2.96, 1.12, 1.05, 0.56, 0.0, M.cityTrim, M.cityNeonB, M.cityNeonA);
  addNeonSignBlade(skylineCitadel, -2.06, 5.1, 0.25, 0.28, 2.85, 0.14, M.cityTrim, M.cityNeonB);
  addPipeBundle(skylineCitadel, -2.04, 0.62, 7.2, 0.1, 4, 0.055, 0.14, 'z', M.steel);
  addFoliageCluster(skylineCitadel, -1.65, 2.68, 1.15, 0.56, { seed: 917, puffCount: 5, squash: 0.75 });
  addFoliageCluster(skylineCitadel, 1.25, 7.75, -0.2, 0.44, { seed: 918, puffCount: 4, squash: 0.72 });

  // 19. urbanCanopyBlock: Terraced industrial-hab block with cantilevered control deck & overgrown valley greenery
  const urbanCanopyBlock = new MeshBuilder();
  urbanCanopyBlock.addBeveledBox(0, 0.24, 0, 5.1, 0.48, 4.1, 0.09, M.concrete);
  urbanCanopyBlock.addBeveledBox(-0.68, 1.65, -0.15, 3.15, 2.45, 3.1, 0.09, M.cityHull);
  urbanCanopyBlock.addBeveledBox(1.35, 2.15, 0.1, 1.75, 3.45, 2.55, 0.09, M.cityTrim);
  addCantileverCabin(urbanCanopyBlock, 1.2, 2.75, 1.62, 1.65, 1.15, 1.1, M.cityTrim, M.cityNeonA, '+z');
  urbanCanopyBlock.addBeveledBox(-0.75, 3.48, -0.35, 2.05, 1.45, 1.85, 0.07, M.cityHullMatte);
  urbanCanopyBlock.addBeveledBox(1.35, 4.35, -0.15, 1.22, 1.15, 1.38, 0.06, M.cityHull);
  addSlitWindow(urbanCanopyBlock, -0.75, 3.52, 0.6, 1.12, 0.24, 0.06, M.cityNeonB, 0);
  addSlitWindow(urbanCanopyBlock, -0.72, 1.75, 1.42, 1.65, 0.24, 0.06, M.cityNeonA, 0);
  addPipeBundle(urbanCanopyBlock, -2.28, 0.48, 3.1, -0.35, 4, 0.052, 0.13, 'z', M.steel);
  addPipeBundle(urbanCanopyBlock, 2.26, 0.48, 3.8, 0.05, 3, 0.05, 0.12, 'z', M.gunmetal);
  addRoofBillboard(urbanCanopyBlock, 1.35, 4.92, -0.15, 1.1, 0.58, 0.25, M.cityTrim, M.cityNeonB, M.cityNeonA);
  addNeonSignBlade(urbanCanopyBlock, -2.35, 1.85, 0.55, 0.28, 1.55, 0.14, M.cityTrim, M.cityNeonA);
  addFoliageCluster(urbanCanopyBlock, -1.65, 2.98, 0.72, 0.68, { seed: 919, puffCount: 6, squash: 0.76 });
  addFoliageCluster(urbanCanopyBlock, -0.18, 4.32, -0.25, 0.56, { seed: 920, puffCount: 5, squash: 0.74 });
  addFoliageCluster(urbanCanopyBlock, 0.45, 0.72, 1.55, 0.62, { seed: 921, puffCount: 6, squash: 0.7 });
  addFoliageCluster(urbanCanopyBlock, -1.95, 0.7, 1.42, 0.54, { seed: 922, puffCount: 5, squash: 0.7 });

  // ============================================================================
  // 10 NEW DISTINCT CYBERPUNK ARCHITECTURAL ARCHETYPES
  // ============================================================================

  // 20. pyramidZiggurat: 4-tier brutalist corporate pyramid ziggurat with diagonal corner buttresses & glowing apex beacon
  const pyramidZiggurat = new MeshBuilder();
  pyramidZiggurat.addBeveledBox(0, 0.24, 0, 4.6, 0.48, 4.6, 0.08, M.concrete);
  pyramidZiggurat.addBeveledBox(0, 1.08, 0, 3.95, 1.25, 3.95, 0.14, M.cityHull);
  pyramidZiggurat.addBeveledBox(0, 2.28, 0, 3.05, 1.2, 3.05, 0.12, M.cityTrim);
  pyramidZiggurat.addBeveledBox(0, 3.42, 0, 2.2, 1.15, 2.2, 0.1, M.cityHull);
  pyramidZiggurat.addBeveledBox(0, 4.46, 0, 1.38, 1.0, 1.38, 0.08, M.cityTrim);
  pyramidZiggurat.addBeveledBox(0, 5.2, 0, 0.78, 0.52, 0.78, 0.05, M.cityNeonA);
  pyramidZiggurat.addCylinder(0, 5.88, 0, 0.04, 0.09, 0.9, 6, M.steel);
  // 4 diagonal sloped buttress fins at corners
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
    pyramidZiggurat.addBox(Math.cos(a) * 1.95, 1.75, Math.sin(a) * 1.95, 0.34, 3.2, 0.76, {
      ...M.cityTrim,
      rot: [0, -a + Math.PI * 0.5, 0.34],
    });
  }
  addSlitWindow(pyramidZiggurat, 0, 1.65, 1.72, 0.32, 1.55, 0.08, M.cityNeonB, 0);
  addSlitWindow(pyramidZiggurat, 0, 3.42, 1.12, 0.26, 0.85, 0.07, M.cityNeonA, 0);
  addNeonSignBlade(pyramidZiggurat, 2.04, 1.38, 0.25, 0.26, 1.48, 0.14, M.cityTrim, M.cityNeonA);
  pyramidZiggurat.addBox(0, 6.32, 0, 0.16, 0.16, 0.16, M.cityNeonB);
  addFoliageCluster(pyramidZiggurat, -1.65, 0.58, 1.65, 0.45, { seed: 930, puffCount: 4, squash: 0.72 });

  // 21. hexArcology: 6-sided hexagonal prism tower with staggered sky-balconies, vertical neon corner ribs & dish
  const hexArcology = new MeshBuilder();
  hexArcology.addBeveledBox(0, 0.22, 0, 2.85, 0.44, 2.85, 0.08, M.concrete);
  hexArcology.addPrism(0, 2.65, 0, 6, 1.12, 1.24, 4.45, M.cityHull);
  hexArcology.addPrism(0, 5.45, 0, 6, 0.78, 0.96, 1.35, M.cityTrim);
  // Staggered cantilevered hexagonal balcony decks
  hexArcology.addPrism(0.32, 2.05, 0.28, 6, 0.74, 0.78, 0.32, M.cityTrim);
  hexArcology.addPrism(-0.32, 3.65, -0.24, 6, 0.68, 0.72, 0.3, M.cityTrim);
  addFoliageCluster(hexArcology, 0.42, 2.38, 0.34, 0.38, { seed: 931, puffCount: 4, squash: 0.72 });
  // Vertical glowing ribs along 3 alternating hex corners
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.52;
    hexArcology.addBox(
      Math.cos(a) * 1.14,
      2.75,
      Math.sin(a) * 1.14,
      0.14,
      4.1,
      0.14,
      i === 0 ? M.cityNeonB : M.cityNeonA
    );
  }
  hexArcology.addCylinder(-0.22, 6.45, 0.12, 0.04, 0.06, 0.7, 6, M.steel);
  hexArcology.addPrism(-0.22, 6.72, 0.24, 8, 0.36, 0.1, 0.22, { ...M.cityTrim, rot: [0.65, 0, 0] });
  hexArcology.addBox(-0.22, 6.8, 0.26, 0.1, 0.1, 0.1, M.cityNeonA);
  addRoofBillboard(hexArcology, 0.18, 6.12, -0.1, 0.92, 0.46, 0.32, M.cityTrim, M.cityNeonB, M.cityNeonA);
  addNeonSignBlade(hexArcology, 1.24, 2.35, 0.12, 0.24, 1.65, 0.12, M.cityTrim, M.cityNeonB);

  // 22. neonShantyStack: Asymmetrical Kowloon-style stacked hab containers, exterior ducts & dual vertical neon sign blades
  const neonShantyStack = new MeshBuilder();
  neonShantyStack.addBeveledBox(0, 0.16, 0, 2.8, 0.32, 2.3, 0.05, M.concrete);
  neonShantyStack.addBeveledBox(-0.35, 0.78, 0.1, 1.55, 0.96, 1.35, 0.05, M.cityHullMatte);
  neonShantyStack.addBeveledBox(0.55, 0.86, -0.15, 1.18, 1.1, 1.25, 0.05, M.cityTrim);
  neonShantyStack.addBeveledBox(0.12, 1.72, 0.16, 1.65, 0.92, 1.15, 0.05, { ...M.cityHull, rot: [0, 0.08, 0] });
  neonShantyStack.addBeveledBox(-0.48, 2.48, -0.12, 1.25, 0.88, 1.12, 0.05, { ...M.cityTrim, rot: [0, -0.1, 0] });
  neonShantyStack.addBeveledBox(0.38, 2.75, 0.14, 0.92, 1.1, 0.92, 0.04, M.cityHullMatte);
  // AC boxes & exterior tangled ducts
  neonShantyStack.addBox(-0.98, 1.55, 0.52, 0.32, 0.24, 0.28, M.steel);
  neonShantyStack.addBox(0.95, 1.82, 0.42, 0.28, 0.24, 0.26, M.steel);
  addPipeBundle(neonShantyStack, -1.16, 0.32, 2.65, -0.18, 3, 0.042, 0.1, 'z', M.rust);
  // Scattered apartment windows + 2 projecting vertical neon sign blades
  neonShantyStack.addBox(-0.52, 0.84, 0.8, 0.36, 0.22, 0.05, M.cityNeonB);
  neonShantyStack.addBox(0.45, 1.78, 0.76, 0.42, 0.22, 0.05, M.cityNeonB);
  neonShantyStack.addBeveledBox(1.12, 2.15, 0.62, 0.14, 1.55, 0.56, 0.03, M.cityTrim);
  neonShantyStack.addBox(1.12, 2.15, 0.62, 0.18, 1.32, 0.42, M.cityNeonA);
  neonShantyStack.addBeveledBox(-1.12, 1.85, 0.72, 0.14, 1.2, 0.48, 0.03, M.cityTrim);
  neonShantyStack.addBox(-1.12, 1.85, 0.72, 0.18, 0.98, 0.34, M.cityNeonB);
  neonShantyStack.addBox(0, 0.56, 0.92, 1.38, 0.1, 0.24, M.cityNeonA);
  addRoofBillboard(neonShantyStack, 0.32, 3.3, 0.12, 0.88, 0.44, -0.18, M.cityTrim, M.cityNeonA, M.cityNeonB);

  // 23. dataMonolith: Twin-blade narrow server obelisk joined by upper bridge with vertical LED server-rack columns
  const dataMonolith = new MeshBuilder();
  dataMonolith.addBeveledBox(0, 0.22, 0, 2.55, 0.44, 2.05, 0.06, M.concrete);
  dataMonolith.addBeveledBox(-0.56, 2.95, 0, 0.78, 5.1, 1.48, 0.06, M.cityHull);
  dataMonolith.addBeveledBox(0.56, 3.25, 0, 0.78, 5.7, 1.48, 0.06, M.cityTrim);
  // Upper joining server bridge & twin louver cooling spines
  dataMonolith.addBeveledBox(0, 4.65, 0, 1.78, 0.86, 1.12, 0.05, M.cityTrim);
  dataMonolith.addBeveledBox(0, 1.45, 0, 1.38, 0.52, 0.92, 0.04, M.gunmetal);
  // Vertical LED server-rack columns
  dataMonolith.addBox(-0.56, 2.95, 0.76, 0.16, 4.3, 0.06, M.cityNeonA);
  dataMonolith.addBox(-0.34, 2.95, 0.76, 0.08, 4.1, 0.06, M.cityNeonB);
  dataMonolith.addBox(0.56, 3.25, 0.76, 0.16, 4.8, 0.06, M.cityNeonB);
  dataMonolith.addBox(0.36, 3.25, 0.76, 0.08, 4.6, 0.06, M.cityNeonA);
  dataMonolith.addBox(-0.56, 2.95, -0.76, 0.16, 4.2, 0.06, M.cityNeonA);
  dataMonolith.addBox(0.56, 3.25, -0.76, 0.16, 4.7, 0.06, M.cityNeonB);
  for (let ly = 1.2; ly <= 4.8; ly += 0.9) {
    dataMonolith.addBox(-0.98, ly, 0, 0.1, 0.34, 1.18, M.steel);
    dataMonolith.addBox(0.98, ly, 0, 0.1, 0.34, 1.18, M.steel);
  }
  dataMonolith.addBox(0.56, 6.24, 0, 0.24, 0.24, 0.24, M.cityNeonA);
  dataMonolith.addBox(-0.56, 5.64, 0, 0.22, 0.22, 0.22, M.cityNeonB);
  addNeonSignBlade(dataMonolith, 1.06, 3.45, 0.18, 0.24, 2.25, 0.12, M.cityTrim, M.cityNeonA);

  // 24. domeConservatory: Wide concrete bio-lab podium topped with faceted glowing geodesic dome & twin silos
  const domeConservatory = new MeshBuilder();
  domeConservatory.addBeveledBox(0, 0.22, 0, 3.65, 0.44, 3.25, 0.08, M.concrete);
  domeConservatory.addBeveledBox(0, 0.92, 0, 3.15, 0.96, 2.75, 0.07, M.cityHullMatte);
  // Twin cylindrical containment silos on left wing
  domeConservatory.addCylinder(-1.18, 1.65, -0.58, 0.4, 0.42, 1.55, 10, M.cityTrim);
  domeConservatory.addCylinder(-1.18, 1.65, 0.58, 0.4, 0.42, 1.55, 10, M.cityTrim);
  domeConservatory.addBox(-1.18, 2.48, -0.58, 0.22, 0.14, 0.22, M.cityNeonB);
  // Geodesic dome tiers + exterior ribs
  domeConservatory.addPrism(0.28, 1.68, 0, 8, 1.05, 1.24, 0.62, M.cityNeonA);
  domeConservatory.addPrism(0.28, 2.22, 0, 8, 0.62, 1.05, 0.52, M.cityNeonA);
  domeConservatory.addPrism(0.28, 2.58, 0, 8, 0.22, 0.62, 0.24, M.cityTrim);
  domeConservatory.addBox(0.28, 2.76, 0, 0.22, 0.18, 0.22, M.cityNeonB);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    domeConservatory.addBox(0.28 + Math.cos(a) * 0.96, 1.92, Math.sin(a) * 0.96, 0.14, 1.1, 0.14, M.cityTrim);
  }
  addFoliageCluster(domeConservatory, -0.82, 1.62, 0.02, 0.56, { seed: 932, puffCount: 6, squash: 0.76 });
  addFoliageCluster(domeConservatory, 1.18, 1.54, 0.98, 0.44, { seed: 933, puffCount: 4, squash: 0.72 });
  domeConservatory.addBox(0, 0.78, 1.44, 1.52, 0.12, 0.18, M.cityNeonB);
  addNeonSignBlade(domeConservatory, 1.64, 1.15, 0.22, 0.22, 0.96, 0.12, M.cityTrim, M.cityNeonA);

  // 25. vertSignTower: Tall Neo-Tokyo commercial shaft dominated by 3 oversized vertical projecting neon sign blades
  const vertSignTower = new MeshBuilder();
  vertSignTower.addBeveledBox(0, 0.2, 0, 2.05, 0.4, 2.05, 0.06, M.concrete);
  vertSignTower.addBeveledBox(0, 2.75, 0, 1.48, 4.7, 1.48, 0.08, M.cityHull);
  vertSignTower.addBeveledBox(0, 5.45, -0.1, 1.08, 0.85, 1.08, 0.06, M.cityTrim);
  // 3 huge vertical projecting neon blade billboards on steel brackets
  vertSignTower.addBox(0.95, 3.2, 0.12, 0.52, 2.95, 0.18, M.cityTrim);
  vertSignTower.addBox(1.02, 3.2, 0.23, 0.44, 2.65, 0.06, neonSignA);
  vertSignTower.addBox(1.02, 3.2, -0.01, 0.44, 2.65, 0.06, neonSignA);
  vertSignTower.addBox(-0.92, 2.45, 0.18, 0.44, 2.15, 0.16, M.cityTrim);
  vertSignTower.addBox(-0.98, 2.45, 0.28, 0.36, 1.88, 0.06, neonSignB);
  vertSignTower.addBox(0.12, 3.85, 0.94, 0.18, 2.25, 0.46, M.cityTrim);
  vertSignTower.addBox(0.23, 3.85, 1.0, 0.06, 1.98, 0.38, neonSignB);
  // Rooftop water tank + HVAC cube
  vertSignTower.addCylinder(-0.24, 6.24, 0.18, 0.24, 0.24, 0.62, 8, M.steel);
  vertSignTower.addBeveledBox(0.28, 6.06, -0.22, 0.38, 0.36, 0.38, 0.03, M.gunmetal);
  addRoofBillboard(vertSignTower, 0, 5.88, 0.12, 1.02, 0.52, 0.22, M.cityTrim, neonSignA, neonSignB);
  vertSignTower.addBox(0, 0.88, 0.8, 1.16, 0.1, 0.2, neonSignA);

  // 26. refinerySiloBlock: Heavy cracking plant with twin giant cylindrical storage silos, catwalk, pipes & flare stack
  const refinerySiloBlock = new MeshBuilder();
  refinerySiloBlock.addBeveledBox(0, 0.2, 0, 3.95, 0.4, 2.85, 0.07, M.concrete);
  // Twin oversized industrial storage tanks
  refinerySiloBlock.addCylinder(-0.95, 1.68, 0.12, 0.72, 0.76, 2.6, 12, M.cityHull);
  refinerySiloBlock.addCylinder(-0.95, 3.04, 0.12, 0.56, 0.72, 0.26, 12, M.cityTrim);
  refinerySiloBlock.addCylinder(0.88, 1.48, -0.18, 0.64, 0.68, 2.2, 12, M.cityHullMatte);
  refinerySiloBlock.addCylinder(0.88, 2.64, -0.18, 0.5, 0.64, 0.24, 12, M.cityTrim);
  // Upper catwalk bridge between silos & diagonal truss braces
  refinerySiloBlock.addBeveledBox(-0.04, 2.48, -0.02, 1.55, 0.22, 0.48, 0.03, M.cityTrim);
  refinerySiloBlock.addPipe(
    [
      [0.05, 0.42, 0.75],
      [0.85, 2.15, -0.05],
    ],
    0.07,
    7,
    M.rust
  );
  refinerySiloBlock.addPipe(
    [
      [-0.15, 0.42, -0.65],
      [-0.88, 2.45, 0.05],
    ],
    0.07,
    7,
    M.steel
  );
  // Vertical illuminated gauge strip on front silo + flare stack
  refinerySiloBlock.addBox(-0.95, 1.72, 0.88, 0.14, 1.85, 0.06, M.cityNeonB);
  refinerySiloBlock.addCylinder(1.42, 2.35, 0.68, 0.16, 0.22, 3.95, 8, M.steel);
  refinerySiloBlock.addBox(1.42, 4.38, 0.68, 0.26, 0.22, 0.26, M.cityNeonA);
  addPipeBundle(refinerySiloBlock, -0.05, 0.4, 2.35, 0.82, 3, 0.052, 0.13, 'z', M.steel);
  addNeonSignBlade(refinerySiloBlock, -1.78, 1.68, 0.18, 0.22, 1.35, 0.12, M.cityTrim, M.cityNeonA);

  // 27. cantileverPlaza: Dramatic inverted-L cantilevered brutalist block on thick piers with glowing soffit plaza
  const cantileverPlaza = new MeshBuilder();
  cantileverPlaza.addBeveledBox(0, 0.18, 0, 3.9, 0.36, 3.1, 0.07, M.concrete);
  // Left structural elevator core
  cantileverPlaza.addBeveledBox(-1.12, 1.98, 0, 1.32, 3.25, 2.15, 0.08, M.cityTrim);
  // Thick support piers on right plaza
  cantileverPlaza.addBeveledBox(1.22, 1.05, -0.68, 0.44, 1.45, 0.44, 0.04, M.pad);
  cantileverPlaza.addBeveledBox(1.22, 1.05, 0.68, 0.44, 1.45, 0.44, 0.04, M.pad);
  // Heavy cantilevered upper mass extending right over open plaza
  cantileverPlaza.addBeveledBox(0.28, 2.82, 0, 3.15, 1.85, 2.25, 0.09, M.cityHull);
  cantileverPlaza.addBox(0.72, 1.88, 0, 2.05, 0.08, 1.65, M.cityNeonA); // glowing plaza ceiling soffit
  addSlitWindow(cantileverPlaza, 0.35, 2.86, 1.14, 2.15, 0.42, 0.07, M.cityNeonB, 0);
  // Rooftop machinery penthouse & small crane boom
  cantileverPlaza.addBeveledBox(-0.85, 4.05, -0.25, 1.15, 0.68, 1.05, 0.05, M.cityTrim);
  cantileverPlaza.addBox(0.45, 4.05, 0.1, 0.16, 0.65, 0.16, M.steel);
  cantileverPlaza.addBox(0.95, 4.42, 0.1, 1.35, 0.14, 0.14, { ...M.faction2, rot: [0, 0, 0.18] });
  addRoofBillboard(cantileverPlaza, -0.85, 4.38, -0.25, 1.08, 0.54, 0.15, M.cityTrim, M.cityNeonB, M.cityNeonA);
  addNeonSignBlade(cantileverPlaza, -1.86, 2.15, 0.24, 0.24, 1.65, 0.12, M.cityTrim, M.cityNeonA);
  addFoliageCluster(cantileverPlaza, 0.25, 0.56, 0.45, 0.44, { seed: 934, puffCount: 5, squash: 0.72 });

  // 28. commsRelayTower: Bunker base + tall lattice-style broadcast tower with 3 radar dishes & vertical conduit
  const commsRelayTower = new MeshBuilder();
  commsRelayTower.addBeveledBox(0, 0.2, 0, 2.35, 0.4, 2.35, 0.06, M.concrete);
  commsRelayTower.addBeveledBox(0, 0.88, 0, 1.82, 0.96, 1.82, 0.07, M.cityTrim);
  // 4 tapered lattice legs + mid platform
  for (const [lx, lz] of [
    [-0.68, -0.68],
    [0.68, -0.68],
    [-0.68, 0.68],
    [0.68, 0.68],
  ]) {
    commsRelayTower.addPipe(
      [
        [lx, 1.32, lz],
        [lx * 0.36, 5.85, lz * 0.36],
      ],
      0.075,
      6,
      M.steel
    );
  }
  commsRelayTower.addBeveledBox(0, 3.45, 0, 1.15, 0.22, 1.15, 0.04, M.cityHull);
  commsRelayTower.addBeveledBox(0, 5.25, 0, 0.84, 0.22, 0.84, 0.04, M.cityTrim);
  // Glowing vertical central conduit & high aviation beacon
  commsRelayTower.addCylinder(0, 3.65, 0, 0.1, 0.12, 4.65, 8, M.cityNeonA);
  commsRelayTower.addCylinder(0, 6.55, 0, 0.035, 0.06, 1.45, 6, M.steel);
  commsRelayTower.addBox(0, 7.32, 0, 0.22, 0.22, 0.22, M.cityNeonB);
  // 3 angled parabolic radar dishes on platform edges (shader-rotated around local mounts)
  let dishStart = commsRelayTower.vertexCount;
  commsRelayTower.addPrism(0.68, 3.68, 0.35, 8, 0.48, 0.12, 0.26, { ...M.cityHullMatte, rot: [0.55, -0.65, 0] });
  commsRelayTower.markSpinRange(dishStart, SPIN_PART.RADAR_Y, 0.68, 0.35);
  dishStart = commsRelayTower.vertexCount;
  commsRelayTower.addPrism(-0.68, 3.72, -0.25, 8, 0.44, 0.12, 0.24, { ...M.cityHullMatte, rot: [-0.55, 0.75, 0] });
  commsRelayTower.markSpinRange(dishStart, SPIN_PART.RADAR_Y, -0.68, -0.25);
  dishStart = commsRelayTower.vertexCount;
  commsRelayTower.addPrism(0.15, 5.45, 0.56, 8, 0.4, 0.1, 0.22, { ...M.cityHullMatte, rot: [0.62, 0, 0] });
  commsRelayTower.markSpinRange(dishStart, SPIN_PART.RADAR_Y, 0.15, 0.56);
  commsRelayTower.addBox(0, 0.88, 0.94, 1.24, 0.18, 0.06, M.cityNeonA);
  addNeonSignBlade(commsRelayTower, 1.02, 1.28, 0, 0.2, 0.92, 0.1, M.cityTrim, M.cityNeonB);

  // 29. transitArcade: Wide industrial market & transit hall with 3 sawtooth skylight roof bays, glowing portals & side stalls
  const transitArcade = new MeshBuilder();
  transitArcade.addBeveledBox(0, 0.18, 0, 4.45, 0.36, 2.75, 0.07, M.concrete);
  transitArcade.addBeveledBox(0, 1.02, 0, 3.85, 1.38, 2.15, 0.08, M.cityHull);
  // 3 distinct sawtooth industrial skylight roof ridges
  for (const bx of [-1.18, 0.0, 1.18]) {
    transitArcade.addBeveledBox(bx, 1.98, 0, 0.98, 0.54, 2.02, 0.05, { ...M.cityTrim, rot: [0, 0, 0.26] });
    transitArcade.addBox(bx + 0.42, 2.02, 0, 0.08, 0.38, 1.82, M.cityNeonB);
  }
  // Illuminated arched entrance portals on both ends + side canopy stalls
  transitArcade.addBeveledBox(-1.98, 0.88, 0, 0.22, 1.02, 1.18, 0.04, M.cityTrim);
  transitArcade.addBox(-2.09, 0.88, 0, 0.06, 0.78, 0.88, M.cityNeonA);
  transitArcade.addBeveledBox(1.98, 0.88, 0, 0.22, 1.02, 1.18, 0.04, M.cityTrim);
  transitArcade.addBox(2.09, 0.88, 0, 0.06, 0.78, 0.88, M.cityNeonA);
  transitArcade.addBox(-0.65, 0.88, 1.18, 1.45, 0.16, 0.34, M.cityTrim);
  transitArcade.addBox(0.85, 0.88, 1.18, 1.15, 0.16, 0.34, M.cityNeonB);
  addPipeBundle(transitArcade, 0, 0.36, 1.72, -1.16, 3, 0.045, 0.12, 'x', M.steel);
  addRoofBillboard(transitArcade, 0, 2.26, 0.12, 1.48, 0.64, 0.0, M.cityTrim, M.cityNeonA, M.cityNeonB);
  addNeonSignBlade(transitArcade, 2.08, 1.32, 0.72, 0.24, 1.15, 0.12, M.cityTrim, M.cityNeonB);
  addFoliageCluster(transitArcade, -1.65, 0.56, 1.15, 0.38, { seed: 935, puffCount: 4, squash: 0.72 });

  // 30. cyberFence: Concrete Jersey barrier base + steel security fence posts + crossbars + glowing warning LED tips
  const cyberFence = new MeshBuilder();
  // Flared concrete Jersey barrier base
  cyberFence.addBeveledBox(0, 0.14, 0, 1.96, 0.28, 0.48, 0.04, M.concrete);
  cyberFence.addBeveledBox(0, 0.36, 0, 1.88, 0.24, 0.28, 0.04, M.concrete);
  // Reinforced trim end-caps & center collar
  cyberFence.addBeveledBox(-0.88, 0.26, 0, 0.18, 0.44, 0.36, 0.03, M.cityTrim);
  cyberFence.addBeveledBox(0.88, 0.26, 0, 0.18, 0.44, 0.36, 0.03, M.cityTrim);
  cyberFence.addBeveledBox(0, 0.46, 0, 0.24, 0.1, 0.32, 0.02, M.cityTrim);
  // Illuminated warning strips on front & back barrier faces
  cyberFence.addBox(0, 0.34, 0.145, 1.12, 0.065, 0.02, M.cityNeonA);
  cyberFence.addBox(0, 0.34, -0.145, 1.12, 0.065, 0.02, M.cityNeonA);
  // Steel security fence posts + angled top security brackets + glowing LED tips
  for (const px of [-0.82, 0, 0.82]) {
    cyberFence.addBox(px, 0.8, 0, 0.08, 0.68, 0.09, M.steel);
    cyberFence.addBox(px, 1.15, 0.04, 0.08, 0.14, 0.16, { ...M.cityTrim, rot: [0.35, 0, 0] });
    cyberFence.addBox(px, 1.24, 0.06, 0.09, 0.08, 0.09, M.cityNeonA);
  }
  // Horizontal steel crossbars, top security rail & vertical security slats
  cyberFence.addBox(0, 0.64, 0, 1.72, 0.055, 0.055, M.steel);
  cyberFence.addBox(0, 0.96, 0, 1.72, 0.06, 0.06, M.steel);
  cyberFence.addBox(0, 1.1, 0.02, 1.74, 0.04, 0.04, M.cityTrim);
  for (const vx of [-0.54, -0.27, 0.27, 0.54]) {
    cyberFence.addBox(vx, 0.8, 0, 0.035, 0.56, 0.035, M.steel);
  }

  // 31. streetLamp: Sleek angled cyberpunk streetlamp post with overhead luminaire hood + bright downward emitter + bollard collar
  const streetLamp = new MeshBuilder();
  streetLamp.addBeveledBox(0, 0.1, 0, 0.54, 0.2, 0.54, 0.04, M.concrete);
  streetLamp.addPrism(0, 0.42, 0, 6, 0.15, 0.21, 0.48, M.cityTrim);
  streetLamp.addPrism(0, 0.6, 0, 6, 0.17, 0.17, 0.08, M.cityNeonB);
  streetLamp.addCylinder(0, 1.48, 0, 0.068, 0.095, 1.72, 8, M.cityTrim);
  streetLamp.addBeveledBox(0, 1.25, -0.1, 0.16, 0.32, 0.14, 0.02, M.steel);
  // Swept cantilevered overhead arm + diagonal brace
  streetLamp.addPipe(
    [
      [0, 2.3, 0],
      [0, 2.95, 0.26],
      [0, 3.12, 0.88],
    ],
    0.055,
    7,
    M.cityTrim
  );
  streetLamp.addPipe(
    [
      [0, 2.52, 0.04],
      [0, 3.04, 0.54],
    ],
    0.028,
    6,
    M.steel
  );
  // Overhead luminaire hood + bright downward emitter
  streetLamp.addBeveledBox(0, 3.16, 1.02, 0.36, 0.14, 0.64, 0.03, { ...M.cityTrim, rot: [0.06, 0, 0] });
  streetLamp.addBox(0, 3.25, 0.96, 0.14, 0.08, 0.46, M.steel);
  streetLamp.addBox(0, 3.07, 1.04, 0.26, 0.06, 0.48, { ...M.cityNeonB, rot: [0.06, 0, 0] });
  streetLamp.addBox(0, 3.16, 1.34, 0.24, 0.05, 0.04, M.cityNeonB);

  // 32. parkedCar: Miniature city-scale cyberpunk wedge coupe / utility van (~0.20x0.13x0.44)
  // Simplified sub-0.5u geometry (box bevels + 6-seg wheels) cuts ~70% triangles with identical silhouette.
  const parkedCar = new MeshBuilder();
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      parkedCar.addCylinder(sx * 0.62, 0.2, sz * 0.74, 0.2, 0.2, 0.18, 6, { ...M.recess, axis: 'x' });
    }
  }
  parkedCar.addBox(0, 0.17, 0, 1.18, 0.14, 2.16, M.recess);
  parkedCar.addBox(0, 0.36, -0.02, 1.34, 0.3, 2.28, M.cityHull);
  parkedCar.addBox(0, 0.42, 0.72, 1.24, 0.18, 0.84, { ...M.cityHull, rot: [0.16, 0, 0] });
  parkedCar.addBox(0, 0.23, 1.16, 1.32, 0.14, 0.18, M.cityTrim);
  parkedCar.addBox(0, 0.24, -1.16, 1.32, 0.16, 0.18, M.cityTrim);
  // Tinted cabin recess, sloped windshield, fastback louvered deck & roof
  parkedCar.addBox(0, 0.58, -0.14, 1.06, 0.24, 1.16, M.recess);
  parkedCar.addBox(0, 0.57, 0.44, 0.98, 0.22, 0.36, { ...M.recess, rot: [0.58, 0, 0] });
  parkedCar.addBox(0, 0.57, -0.78, 1.08, 0.2, 0.52, { ...M.cityTrim, rot: [-0.34, 0, 0] });
  parkedCar.addBox(0, 0.69, -0.18, 1.02, 0.08, 0.92, M.cityHull);
  // Crisp emissive headlights, grille & crimson taillight bar (sized to read cleanly at building scale)
  parkedCar.addBox(-0.42, 0.36, 1.17, 0.42, 0.11, 0.08, M.cityNeonB);
  parkedCar.addBox(0.42, 0.36, 1.17, 0.42, 0.11, 0.08, M.cityNeonB);
  parkedCar.addBox(0, 0.31, 1.18, 0.38, 0.1, 0.06, M.recess);
  parkedCar.addBox(0, 0.4, -1.17, 1.24, 0.12, 0.08, M.redNeon);

  // ============================================================================
  // 8 NEW CYBERPUNK BUILDING ARCHETYPES (TOTAL 40 CITY PROPS)
  // ============================================================================

  // 33. neoPagoda: 4-tier Neo-Tokyo cyberpunk pagoda tower with flared neon eaves, lantern core & tall spire
  const neoPagoda = new MeshBuilder();
  neoPagoda.addBeveledBox(0, 0.22, 0, 2.65, 0.44, 2.65, 0.07, M.concrete);
  neoPagoda.addBeveledBox(0, 0.92, 0, 1.85, 0.98, 1.85, 0.06, M.cityHull);
  neoPagoda.addBeveledBox(0, 1.52, 0, 2.45, 0.22, 2.45, 0.05, M.cityTrim);
  neoPagoda.addBox(0, 1.44, 0, 2.36, 0.08, 2.36, M.cityNeonA);
  neoPagoda.addBeveledBox(0, 2.18, 0, 1.52, 1.08, 1.52, 0.06, M.cityHullMatte);
  neoPagoda.addBeveledBox(0, 2.84, 0, 2.08, 0.2, 2.08, 0.05, M.cityTrim);
  neoPagoda.addBox(0, 2.76, 0, 2.0, 0.08, 2.0, M.cityNeonB);
  neoPagoda.addBeveledBox(0, 3.44, 0, 1.22, 0.98, 1.22, 0.05, M.cityHull);
  neoPagoda.addBeveledBox(0, 4.02, 0, 1.68, 0.18, 1.68, 0.04, M.cityTrim);
  neoPagoda.addBox(0, 3.95, 0, 1.6, 0.08, 1.6, M.cityNeonA);
  neoPagoda.addBeveledBox(0, 4.52, 0, 0.88, 0.82, 0.88, 0.04, M.cityTrim);
  neoPagoda.addBeveledBox(0, 5.02, 0, 1.24, 0.16, 1.24, 0.04, M.cityHull);
  neoPagoda.addCylinder(0, 5.85, 0, 0.04, 0.1, 1.52, 6, M.steel);
  neoPagoda.addBox(0, 6.64, 0, 0.18, 0.18, 0.18, M.cityNeonB);
  addNeonSignBlade(neoPagoda, 1.04, 2.18, 0, 0.24, 1.75, 0.12, M.cityTrim, M.cityNeonA);
  addNeonSignBlade(neoPagoda, -1.04, 2.18, 0, 0.24, 1.75, 0.12, M.cityTrim, M.cityNeonB);
  neoPagoda.addBox(0, 0.72, 0.96, 1.1, 0.28, 0.06, M.cityNeonB);

  // 34. holoMall: Wide 2x2 multi-tier cyberpunk plaza/mall with wrap-around neon marquees & glowing skylight atrium
  const holoMall = new MeshBuilder();
  holoMall.addBeveledBox(0, 0.26, 0, 5.15, 0.52, 4.15, 0.09, M.concrete);
  holoMall.addBeveledBox(0, 1.38, 0, 4.55, 1.72, 3.45, 0.09, M.cityHull);
  holoMall.addBeveledBox(-0.62, 2.95, -0.25, 2.85, 1.48, 2.35, 0.08, M.cityTrim);
  holoMall.addBeveledBox(1.25, 2.65, 0.35, 1.65, 1.08, 1.95, 0.07, M.cityHullMatte);
  // Central glowing skylight dome/atrium bar
  holoMall.addBox(-0.62, 3.74, -0.25, 1.95, 0.18, 1.35, M.cityNeonB);
  // Wrap-around triple neon marquee billboards + street entrance canopy
  holoMall.addBeveledBox(0, 1.92, 1.8, 4.25, 0.62, 0.2, 0.04, M.cityTrim);
  holoMall.addBox(0, 1.92, 1.92, 3.92, 0.44, 0.06, M.cityNeonA);
  holoMall.addBox(-1.1, 0.88, 1.78, 1.65, 0.14, 0.32, M.cityNeonB);
  holoMall.addBox(1.1, 0.88, 1.78, 1.65, 0.14, 0.32, M.cityNeonA);
  addRoofBillboard(holoMall, -0.58, 3.84, 0.45, 2.05, 0.86, 0.0, M.cityTrim, M.cityNeonA, M.cityNeonB);
  addNeonSignBlade(holoMall, 2.4, 2.15, 0.18, 0.28, 1.95, 0.14, M.cityTrim, M.cityNeonB);
  addPipeBundle(holoMall, -2.36, 0.5, 2.45, 0.22, 3, 0.05, 0.13, 'z', M.steel);

  // 35. skybridgeTwin: Dramatic 2x2 twin corporate high-rises joined by two stacked illuminated skybridges
  const skybridgeTwin = new MeshBuilder();
  skybridgeTwin.addBeveledBox(0, 0.28, 0, 5.2, 0.56, 3.85, 0.1, M.concrete);
  skybridgeTwin.addBeveledBox(-1.38, 3.55, 0, 1.78, 6.05, 2.25, 0.09, M.cityHull);
  skybridgeTwin.addBeveledBox(-1.38, 6.95, -0.1, 1.28, 0.92, 1.62, 0.07, M.cityTrim);
  skybridgeTwin.addBeveledBox(1.38, 3.95, 0, 1.78, 6.85, 2.25, 0.09, M.cityTrim);
  skybridgeTwin.addBeveledBox(1.38, 7.75, 0.1, 1.28, 0.95, 1.62, 0.07, M.cityHull);
  // Two illuminated glazed skybridges spanning the central canyon
  for (const by of [2.85, 5.25]) {
    skybridgeTwin.addBeveledBox(0, by, 0, 2.25, 0.62, 1.08, 0.05, M.cityTrim);
    skybridgeTwin.addBox(0, by, 0.56, 1.75, 0.26, 0.06, M.cityNeonB);
    skybridgeTwin.addBox(0, by, -0.56, 1.75, 0.26, 0.06, M.cityNeonA);
  }
  addSlitWindow(skybridgeTwin, -1.38, 3.65, 1.14, 0.34, 4.95, 0.07, M.cityNeonA, 0);
  addSlitWindow(skybridgeTwin, 1.38, 4.05, 1.14, 0.34, 5.65, 0.07, M.cityNeonB, 0);
  skybridgeTwin.addCylinder(-1.38, 7.82, -0.1, 0.04, 0.08, 0.92, 6, M.steel);
  skybridgeTwin.addBox(-1.38, 8.32, -0.1, 0.16, 0.16, 0.16, M.cityNeonA);
  skybridgeTwin.addCylinder(1.38, 8.65, 0.1, 0.04, 0.08, 0.96, 6, M.steel);
  skybridgeTwin.addBox(1.38, 9.18, 0.1, 0.16, 0.16, 0.16, M.cityNeonB);
  addNeonSignBlade(skybridgeTwin, 2.42, 4.2, 0.35, 0.28, 2.55, 0.14, M.cityTrim, M.cityNeonA);
  addNeonSignBlade(skybridgeTwin, -2.42, 3.85, -0.35, 0.28, 2.45, 0.14, M.cityTrim, M.cityNeonB);

  // 36. ramenArcade: Dense cyberpunk street-level izakaya / arcade with glowing storefront, lanterns & stacked flats
  const ramenArcade = new MeshBuilder();
  ramenArcade.addBeveledBox(0, 0.18, 0, 2.65, 0.36, 2.25, 0.06, M.concrete);
  ramenArcade.addBeveledBox(0, 1.05, -0.08, 2.25, 1.38, 1.82, 0.07, M.cityHullMatte);
  ramenArcade.addBeveledBox(-0.22, 2.38, -0.14, 1.68, 1.32, 1.48, 0.06, M.cityTrim);
  ramenArcade.addBeveledBox(0.32, 3.35, -0.18, 1.12, 0.78, 1.18, 0.05, M.cityHull);
  // Warm street-level glowing noodle counter storefront & marquee awning
  ramenArcade.addBox(0, 0.78, 0.85, 1.82, 0.56, 0.08, M.cityNeonA);
  ramenArcade.addBeveledBox(0, 1.24, 1.04, 2.15, 0.18, 0.44, 0.04, M.cityTrim);
  ramenArcade.addBox(0, 1.24, 1.28, 1.92, 0.12, 0.06, M.cityNeonB);
  // Hanging street lanterns along front overhang
  for (const lx of [-0.72, 0, 0.72]) {
    ramenArcade.addBox(lx, 1.02, 1.18, 0.14, 0.22, 0.14, M.cityNeonA);
  }
  addNeonSignBlade(ramenArcade, 1.24, 2.05, 0.25, 0.24, 1.55, 0.12, M.cityTrim, M.cityNeonA);
  addNeonSignBlade(ramenArcade, -1.24, 1.95, 0.35, 0.24, 1.35, 0.12, M.cityTrim, M.cityNeonB);
  addRoofBillboard(ramenArcade, 0.24, 3.74, -0.1, 1.06, 0.52, 0.12, M.cityTrim, M.cityNeonB, M.cityNeonA);
  addPipeBundle(ramenArcade, -1.14, 0.34, 2.65, -0.22, 3, 0.045, 0.12, 'z', M.rust);

  // 37. corpPyramid: Monumental 2x2 stepped Tyrell/Arasaka corporate pyramid monolith with corner energy spines
  const corpPyramid = new MeshBuilder();
  corpPyramid.addBeveledBox(0, 0.3, 0, 5.2, 0.6, 5.2, 0.1, M.concrete);
  corpPyramid.addPrism(0, 1.45, 0, 4, 2.25, 3.15, 1.85, { ...M.cityHull, rot: [0, Math.PI * 0.25, 0] });
  corpPyramid.addPrism(0, 3.15, 0, 4, 1.55, 2.25, 1.75, { ...M.cityTrim, rot: [0, Math.PI * 0.25, 0] });
  corpPyramid.addPrism(0, 4.75, 0, 4, 0.95, 1.55, 1.55, { ...M.cityHull, rot: [0, Math.PI * 0.25, 0] });
  corpPyramid.addBeveledBox(0, 5.95, 0, 1.48, 0.92, 1.48, 0.07, M.cityTrim);
  corpPyramid.addBox(0, 6.46, 0, 1.12, 0.18, 1.12, M.cityNeonB);
  corpPyramid.addCylinder(0, 7.22, 0, 0.05, 0.1, 1.35, 6, M.steel);
  corpPyramid.addBox(0, 7.92, 0, 0.2, 0.2, 0.2, M.cityNeonA);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
    corpPyramid.addBox(Math.cos(a) * 1.98, 2.55, Math.sin(a) * 1.98, 0.14, 3.95, 0.14, {
      ...M.cityNeonA,
      rot: [0, -a + Math.PI * 0.5, 0.32],
    });
  }
  addRoofBillboard(corpPyramid, 0, 6.52, 0.52, 1.24, 0.58, 0.0, M.cityTrim, M.cityNeonA, M.cityNeonB);

  // 38. neonBillboardStack: Shibuya-style steel gantry tower carrying 3 stacked multi-color holographic ad panels
  const neonBillboardStack = new MeshBuilder();
  neonBillboardStack.addBeveledBox(0, 0.2, 0, 2.35, 0.4, 1.85, 0.06, M.concrete);
  neonBillboardStack.addBeveledBox(0, 0.85, 0, 1.78, 0.96, 1.35, 0.06, M.cityHullMatte);
  neonBillboardStack.addBox(-0.62, 2.65, 0, 0.18, 3.65, 0.18, M.steel);
  neonBillboardStack.addBox(0.62, 2.65, 0, 0.18, 3.65, 0.18, M.steel);
  // 3 stacked offset glowing holographic display billboards
  neonBillboardStack.addBeveledBox(-0.08, 1.92, 0.34, 2.05, 0.86, 0.2, 0.04, M.cityTrim);
  neonBillboardStack.addBox(-0.08, 1.92, 0.46, 1.76, 0.64, 0.06, neonSignA);
  neonBillboardStack.addBeveledBox(0.14, 2.98, 0.24, 1.88, 0.82, 0.2, 0.04, M.cityTrim);
  neonBillboardStack.addBox(0.14, 2.98, 0.36, 1.62, 0.6, 0.06, neonSignB);
  neonBillboardStack.addBeveledBox(-0.04, 3.98, -0.22, 1.72, 0.78, 0.2, 0.04, M.cityTrim);
  neonBillboardStack.addBox(-0.04, 3.98, -0.1, 1.46, 0.56, 0.06, neonSignA);
  neonBillboardStack.addCylinder(0.62, 4.78, 0, 0.03, 0.05, 0.72, 6, M.steel);
  neonBillboardStack.addBox(0.62, 5.18, 0, 0.14, 0.14, 0.14, { ...M.redNeon, blinkMode: 1 });

  // 39. monorailGantry: Elevated cyberpunk maglev transit pylon & illuminated track deck with station sign pods
  const monorailGantry = new MeshBuilder();
  monorailGantry.addBeveledBox(0, 0.18, 0, 2.45, 0.36, 1.85, 0.06, M.concrete);
  monorailGantry.addBeveledBox(0, 1.25, 0, 0.86, 1.85, 0.86, 0.06, M.cityTrim);
  monorailGantry.addBeveledBox(0, 2.38, 0, 3.1, 0.44, 1.38, 0.06, M.cityHull);
  monorailGantry.addBox(0, 2.42, 0.71, 2.95, 0.12, 0.06, M.cityNeonB);
  monorailGantry.addBox(0, 2.42, -0.71, 2.95, 0.12, 0.06, M.cityNeonB);
  monorailGantry.addBox(0, 2.66, -0.34, 2.9, 0.12, 0.12, M.steel);
  monorailGantry.addBox(0, 2.66, 0.34, 2.9, 0.12, 0.12, M.steel);
  // Overhead illuminated transit canopy + station billboard pod
  monorailGantry.addBeveledBox(0, 3.35, 0, 1.65, 0.16, 1.42, 0.04, M.cityTrim);
  monorailGantry.addBox(0, 3.16, 0.52, 1.35, 0.1, 0.08, M.cityNeonA);
  addNeonSignBlade(monorailGantry, 1.28, 2.95, 0.62, 0.22, 0.92, 0.12, M.cityTrim, M.cityNeonA);

  // 40. serverVault: Armored cylindrical quantum data-center core with radiator fins & 6 cascading LED rack columns
  const serverVault = new MeshBuilder();
  serverVault.addBeveledBox(0, 0.22, 0, 2.55, 0.44, 2.55, 0.07, M.concrete);
  serverVault.addCylinder(0, 2.15, 0, 0.96, 1.08, 3.45, 10, M.cityHull);
  serverVault.addCylinder(0, 4.18, 0, 0.68, 0.88, 0.65, 10, M.cityTrim);
  serverVault.addCylinder(0, 4.56, 0, 0.54, 0.58, 0.16, 10, M.cityNeonB);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const fx = Math.cos(a) * 1.06;
    const fz = Math.sin(a) * 1.06;
    serverVault.addBox(fx, 2.15, fz, 0.18, 3.1, 0.22, { ...M.cityTrim, rot: [0, -a, 0] });
    serverVault.addBox(Math.cos(a) * 1.15, 2.15, Math.sin(a) * 1.15, 0.08, 2.75, 0.12, {
      ...(i % 2 === 0 ? M.cityNeonA : M.cityNeonB),
      rot: [0, -a, 0],
    });
  }
  serverVault.addCylinder(0, 5.1, 0, 0.04, 0.07, 0.92, 6, M.steel);
  serverVault.addBox(0, 5.6, 0, 0.18, 0.18, 0.18, M.cityNeonA);

  return {
    treeCluster: makeModel('treeCluster', { body: makePart(treeCluster) }),
    bushMoss: makeModel('bushMoss', { body: makePart(bushMoss) }),
    megaTower: makeModel('megaTower', { body: makePart(megaTower) }),
    neonSign: makeModel('neonSign', { body: makePart(neonSign) }),
    pipeBridge: makeModel('pipeBridge', { body: makePart(pipeBridge) }),
    rockCrag: makeModel('rockCrag', { body: makePart(rockCrag) }),
    industrialComplex: makeModel('industrialComplex', { body: makePart(industrialComplex) }),
    ruinedOverpass: makeModel('ruinedOverpass', { body: makePart(ruinedOverpass) }),
    holoBillboard: makeModel('holoBillboard', { body: makePart(holoBillboard) }),
    cyberCrateCluster: makeModel('cyberCrateCluster', { body: makePart(cyberCrateCluster) }),
    acidIslet: makeModel('acidIslet', { body: makePart(acidIslet) }),
    sporeFern: makeModel('sporeFern', { body: makePart(sporeFern) }),
    skyDrone: makeModel('skyDrone', { body: makePart(skyDrone) }),
    cyberSpire: makeModel('cyberSpire', { body: makePart(cyberSpire) }),
    habBlock: makeModel('habBlock', { body: makePart(habBlock) }),
    arcologyBlock: makeModel('arcologyBlock', { body: makePart(arcologyBlock) }),
    megaplexBlock: makeModel('megaplexBlock', { body: makePart(megaplexBlock) }),
    skylineCitadel: makeModel('skylineCitadel', { body: makePart(skylineCitadel) }),
    urbanCanopyBlock: makeModel('urbanCanopyBlock', { body: makePart(urbanCanopyBlock) }),
    pyramidZiggurat: makeModel('pyramidZiggurat', { body: makePart(pyramidZiggurat) }),
    hexArcology: makeModel('hexArcology', { body: makePart(hexArcology) }),
    neonShantyStack: makeModel('neonShantyStack', { body: makePart(neonShantyStack) }),
    dataMonolith: makeModel('dataMonolith', { body: makePart(dataMonolith) }),
    domeConservatory: makeModel('domeConservatory', { body: makePart(domeConservatory) }),
    vertSignTower: makeModel('vertSignTower', { body: makePart(vertSignTower) }),
    refinerySiloBlock: makeModel('refinerySiloBlock', { body: makePart(refinerySiloBlock) }),
    cantileverPlaza: makeModel('cantileverPlaza', { body: makePart(cantileverPlaza) }),
    commsRelayTower: makeModel('commsRelayTower', { body: makePart(commsRelayTower) }),
    transitArcade: makeModel('transitArcade', { body: makePart(transitArcade) }),
    cyberFence: makeModel('cyberFence', { body: makePart(scaleBuilder(cyberFence, 0.65)) }),
    streetLamp: makeModel('streetLamp', { body: makePart(scaleBuilder(streetLamp, 0.55)) }),
    parkedCar: makeModel('parkedCar', { body: makePart(scaleBuilder(parkedCar, 0.138, 0.172, 0.176)) }),
    neoPagoda: makeModel('neoPagoda', { body: makePart(neoPagoda) }),
    holoMall: makeModel('holoMall', { body: makePart(holoMall) }),
    skybridgeTwin: makeModel('skybridgeTwin', { body: makePart(skybridgeTwin) }),
    ramenArcade: makeModel('ramenArcade', { body: makePart(ramenArcade) }),
    corpPyramid: makeModel('corpPyramid', { body: makePart(corpPyramid) }),
    neonBillboardStack: makeModel('neonBillboardStack', { body: makePart(neonBillboardStack) }),
    monorailGantry: makeModel('monorailGantry', { body: makePart(monorailGantry) }),
    serverVault: makeModel('serverVault', { body: makePart(serverVault) }),
    ...buildWave4CityProps({ MeshBuilder, M, makePart, makeModel }),
    ...buildWave5CityProps({ MeshBuilder, M, makePart, makeModel }),
    ...buildWave6CityProps({ MeshBuilder, M, makePart, makeModel }),
    ...buildWave7CityProps({ MeshBuilder, M, makePart, makeModel }),
    ...buildSolarpunkProps({ MeshBuilder, M, makePart, makeModel }),
  };
}

function buildAmbientModels(): ModelMap<CpuMesh> {
  // 1. hoverCar: Miniature Blade-Runner / cyberpunk spinner flying car (~0.21x0.12x0.48), facing +Z
  const hoverCar = new MeshBuilder();
  hoverCar.addBox(0, 0.02, -0.04, 1.04, 0.28, 2.38, M.cityHull);
  hoverCar.addBox(0, 0.0, 1.06, 0.86, 0.2, 0.56, { ...M.cityHull, rot: [0.12, 0, 0] });
  hoverCar.addBox(0, -0.14, -0.05, 0.82, 0.1, 2.05, M.cityTrim);
  // Tinted spinner canopy & dorsal spine
  hoverCar.addBox(0, 0.2, 0.04, 0.78, 0.22, 1.18, M.recess);
  hoverCar.addBox(0, 0.18, 0.64, 0.7, 0.16, 0.36, { ...M.recess, rot: [0.46, 0, 0] });
  hoverCar.addBox(0, 0.29, -0.12, 0.62, 0.08, 0.92, M.cityTrim);
  // Twin side hover-nacelles, outrigger bridges, swept tail fins & antigrav underside vents
  for (const sx of [-1, 1]) {
    hoverCar.addBox(sx * 0.46, 0.18, -1.02, 0.06, 0.24, 0.44, { ...M.cityTrim, rot: [-0.25, 0, -sx * 0.26] });
    hoverCar.addBox(sx * 0.52, -0.02, 0.02, 0.24, 0.1, 1.56, M.cityTrim);
    hoverCar.addBox(sx * 0.66, -0.04, 0.68, 0.26, 0.24, 0.76, M.cityTrim);
    hoverCar.addBox(sx * 0.66, -0.02, -0.68, 0.28, 0.26, 0.86, M.cityTrim);
    hoverCar.addBox(sx * 0.66, -0.16, 0.68, 0.18, 0.05, 0.52, M.cityNeonA);
    hoverCar.addBox(sx * 0.66, -0.15, -0.68, 0.2, 0.05, 0.58, M.cityNeonA);
    hoverCar.addBox(sx * 0.66, -0.02, -1.13, 0.22, 0.14, 0.09, M.redNeon);
  }
  // Crisp glowing front headlight strip & rear thruster vents (high-readability against skyscrapers)
  hoverCar.addBox(0, 0.01, 1.32, 0.96, 0.11, 0.09, M.cityNeonB);
  hoverCar.addBox(0, -0.05, 1.34, 0.58, 0.06, 0.07, M.cityNeonB);
  hoverCar.addBox(0, 0.02, -1.24, 1.02, 0.16, 0.11, M.redNeon);

  // 2. groundCar: Miniature cyberpunk street coupe/courier (~0.19x0.13x0.42), grounded at y = 0, facing +Z
  const groundCar = new MeshBuilder();
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      groundCar.addCylinder(sx * 0.58, 0.19, sz * 0.72, 0.19, 0.19, 0.17, 6, { ...M.recess, axis: 'x' });
    }
    groundCar.addBox(sx * 0.65, 0.22, 0, 0.08, 0.12, 1.14, M.cityTrim);
  }
  groundCar.addBox(0, 0.16, 0, 1.12, 0.13, 2.12, M.recess);
  groundCar.addBox(0, 0.35, -0.02, 1.3, 0.28, 2.24, M.cityHull);
  groundCar.addBox(0, 0.41, 0.72, 1.18, 0.16, 0.8, { ...M.cityHull, rot: [0.18, 0, 0] });
  groundCar.addBox(0, 0.21, 1.14, 1.28, 0.12, 0.18, M.cityTrim);
  groundCar.addBox(0, 0.23, -1.14, 1.28, 0.14, 0.16, M.cityTrim);
  // Windshield recess, coupe greenhouse, fastback louver & rear wing
  groundCar.addBox(0, 0.56, -0.1, 1.0, 0.22, 1.04, M.recess);
  groundCar.addBox(0, 0.55, 0.44, 0.94, 0.2, 0.34, { ...M.recess, rot: [0.62, 0, 0] });
  groundCar.addBox(0, 0.67, -0.16, 0.96, 0.08, 0.82, M.cityHull);
  groundCar.addBox(0, 0.54, -0.74, 1.02, 0.16, 0.5, { ...M.cityTrim, rot: [-0.36, 0, 0] });
  groundCar.addBox(-0.46, 0.55, -1.04, 0.06, 0.14, 0.12, M.cityTrim);
  groundCar.addBox(0.46, 0.55, -1.04, 0.06, 0.14, 0.12, M.cityTrim);
  groundCar.addBox(0, 0.61, -1.06, 1.18, 0.05, 0.16, M.cityTrim);
  // Crisp emissive headlights & crimson rear lightbar
  groundCar.addBox(-0.4, 0.35, 1.15, 0.38, 0.11, 0.08, M.cityNeonB);
  groundCar.addBox(0.4, 0.35, 1.15, 0.38, 0.11, 0.08, M.cityNeonB);
  groundCar.addBox(0, 0.39, -1.15, 1.18, 0.12, 0.08, M.redNeon);

  // 3. civilian: Miniature Moebius/cyberpunk pedestrian figure (~0.11x0.23x0.09), grounded at y = 0, facing +Z
  const civilian = new MeshBuilder();
  // Dark legs & boots
  civilian.addBox(-0.075, 0.05, 0.02, 0.095, 0.1, 0.16, M.recess);
  civilian.addBox(0.075, 0.05, -0.02, 0.095, 0.1, 0.16, M.recess);
  civilian.addBox(-0.075, 0.22, 0.01, 0.09, 0.28, 0.1, M.recess);
  civilian.addBox(0.075, 0.22, -0.01, 0.09, 0.28, 0.1, M.recess);
  // Colorful cyberpunk trenchcoat / jacket & arms
  civilian.addPrism(0, 0.44, 0, 4, 0.17, 0.22, 0.26, { ...M.cityHull, aspectX: 1.05, aspectZ: 0.78 });
  civilian.addBeveledBox(0, 0.62, 0, 0.34, 0.26, 0.2, 0.04, M.cityHull);
  civilian.addBox(-0.19, 0.56, 0.02, 0.08, 0.24, 0.09, { ...M.cityHull, rot: [-0.14, 0, 0.08] });
  civilian.addBox(0.19, 0.56, -0.02, 0.08, 0.24, 0.09, { ...M.cityHull, rot: [0.14, 0, -0.08] });
  // High collar, courier pack & subtle glowing trim highlight
  civilian.addBeveledBox(0, 0.76, -0.02, 0.24, 0.1, 0.18, 0.02, M.cityTrim);
  civilian.addBeveledBox(0, 0.6, -0.14, 0.22, 0.24, 0.12, 0.02, M.cityTrim);
  civilian.addBox(0, 0.64, -0.205, 0.16, 0.07, 0.03, M.cityNeonA);
  // Head & crisp glowing cyberpunk visor
  civilian.addBeveledBox(0, 0.86, 0.01, 0.18, 0.18, 0.18, 0.04, M.cityTrim);
  civilian.addBox(0, 0.87, 0.095, 0.2, 0.085, 0.05, M.cityNeonA);

  // 4. orbital_booster & orbital_starship: reusable two-stage Super Heavy + Starship stack (+Y)
  const orbitalBooster = new MeshBuilder();
  // Engine bell ring & nozzle cluster
  orbitalBooster.addCylinder(0, 0.17, 0, 0.46, 0.34, 0.34, 10, M.gunmetal);
  orbitalBooster.addCylinder(0, 0.12, 0, 0.34, 0.34, 0.16, 8, M.amberGlow);
  // Stainless Super Heavy fuselage (y = 0.34..2.80)
  orbitalBooster.addCylinder(0, 1.57, 0, 0.43, 0.44, 2.46, 12, M.chalk);
  // Twin dark propellant transfer chines & engine base aerodynamic covers
  for (const sx of [-0.43, 0.43]) {
    orbitalBooster.addBox(sx, 1.48, 0, 0.08, 2.05, 0.14, M.steel);
  }
  // 4 upper waffle grid fins
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
    orbitalBooster.addBeveledBox(Math.cos(a) * 0.56, 2.58, Math.sin(a) * 0.56, 0.32, 0.22, 0.08, 0.02, {
      ...M.gunmetal,
      rot: [0, -a, 0],
    });
  }
  // Twin lateral Mechazilla catch pins
  for (const sx of [-0.52, 0.52]) {
    orbitalBooster.addBox(sx, 2.74, 0, 0.18, 0.12, 0.14, M.steel);
  }
  // Vented hot-staging interstage ring (y = 2.80..3.10)
  orbitalBooster.addCylinder(0, 2.95, 0, 0.44, 0.44, 0.3, 12, M.gunmetal);
  orbitalBooster.addCylinder(0, 2.95, 0, 0.455, 0.455, 0.08, 12, M.steel);

  const orbitalStarship = new MeshBuilder();
  // Vacuum Raptor skirt & cyan bell liner (y = 0..0.34)
  orbitalStarship.addCylinder(0, 0.17, 0, 0.42, 0.32, 0.34, 10, M.gunmetal);
  orbitalStarship.addCylinder(0, 0.11, 0, 0.32, 0.32, 0.14, 8, M.cyanGlow);
  // Stainless dorsal body + tapered ogive nosecone (y = 0.34..2.65)
  orbitalStarship.addCylinder(0, 1.095, 0, 0.42, 0.42, 1.51, 12, M.chalk);
  orbitalStarship.addPrism(0, 2.22, 0, 8, 0.04, 0.42, 0.74, M.chalk);
  orbitalStarship.addPrism(0, 2.6, 0, 6, 0.01, 0.1, 0.22, M.cyanGlow);
  // Dark thermal-tile heat-shield belly (+Z face -> faces straight down during +80 deg belly-flop)
  orbitalStarship.addBeveledBox(0, 1.12, 0.38, 0.56, 1.48, 0.14, 0.02, M.recess);
  orbitalStarship.addBeveledBox(0, 2.08, 0.25, 0.38, 0.62, 0.12, 0.02, { ...M.recess, rot: [-0.32, 0, 0] });
  // Twin lateral Mechazilla catch pins under the forward flaps (upper third, LAUNCHPAD_STACK.shipPinY)
  for (const sx of [-0.47, 0.47]) {
    orbitalStarship.addBox(sx, 2.0, 0, 0.24, 0.12, 0.14, M.steel);
  }
  // Dorsal Starshield payload-bay dispenser slot (-Z face)
  orbitalStarship.addBox(0, 1.52, -0.39, 0.38, 0.4, 0.1, M.cyanGlow);
  // Aft & forward delta aero flaps
  for (const sx of [-1, 1]) {
    orbitalStarship.addBeveledBox(sx * 0.54, 0.62, 0.05, 0.32, 0.64, 0.09, 0.02, {
      ...M.gunmetal,
      rot: [0, 0, sx * 0.08],
    });
    orbitalStarship.addBeveledBox(sx * 0.44, 1.98, 0.06, 0.22, 0.42, 0.07, 0.015, {
      ...M.recess,
      rot: [0, 0, sx * 0.28],
    });
  }

  return {
    swarmDart: makeModel('swarmDart', { body: makePart(buildSwarmDrone(M, 0)) }),
    swarmKite: makeModel('swarmKite', { body: makePart(buildSwarmDrone(M, 1)) }),
    swarmManta: makeModel('swarmManta', { body: makePart(buildSwarmDrone(M, 2)) }),
    hoverCar: makeModel('hoverCar', { body: makePart(scaleBuilder(hoverCar, 0.132, 0.222, 0.182)) }),
    groundCar: makeModel('groundCar', { body: makePart(scaleBuilder(groundCar, 0.138, 0.178, 0.172)) }),
    civilian: makeModel('civilian', { body: makePart(scaleBuilder(civilian, 0.24, 0.242, 0.25)) }),
    orbital_booster: makeModel('orbital_booster', { body: makePart(orbitalBooster) }),
    orbital_starship: makeModel('orbital_starship', { body: makePart(orbitalStarship) }),
  };
}

function buildDebrisModels(): ModelMap<CpuMesh> {
  // 1. rubbleMound: ~2.4 x 0.56 x 2.4 (y = 0..0.56) low-profile collapsed cyberpunk skyscraper foundation & debris mound (~280 tris)
  const rubbleMound = new MeshBuilder();
  // Low fractured octagonal rubble base & secondary masonry heap
  rubbleMound.addPrism(0, 0.11, 0, 8, 0.78, 1.18, 0.22, M.concrete);
  rubbleMound.addPrism(-0.18, 0.22, 0.1, 6, 0.36, 0.72, 0.24, { ...M.cityHullMatte, rot: [0.06, 0.42, -0.05] });
  // Scorched recessed core depression
  rubbleMound.addBox(0.14, 0.18, -0.14, 0.62, 0.14, 0.56, { ...M.recess, rot: [0.04, 0.28, -0.06] });

  // Tilted fractured concrete floor slabs & crumbled masonry blocks
  rubbleMound.addBox(-0.46, 0.22, 0.32, 0.78, 0.14, 0.64, { ...M.concrete, rot: [0.22, 0.32, -0.18] });
  rubbleMound.addBox(0.42, 0.21, 0.26, 0.74, 0.12, 0.58, { ...M.cityHullMatte, rot: [-0.18, -0.45, 0.24] });
  rubbleMound.addBox(0.24, 0.24, -0.42, 0.82, 0.14, 0.54, { ...M.concrete, rot: [-0.24, 0.22, -0.16] });
  rubbleMound.addBox(-0.38, 0.2, -0.36, 0.68, 0.15, 0.52, { ...M.gunmetal, rot: [0.16, -0.62, 0.2] });
  rubbleMound.addBox(0.02, 0.32, 0.04, 0.66, 0.13, 0.5, { ...M.concrete, rot: [0.2, 0.74, -0.22] });
  rubbleMound.addBox(-0.14, 0.28, -0.18, 0.48, 0.16, 0.42, { ...M.cityHullMatte, rot: [-0.15, 0.18, 0.26] });

  // Outer splintered curb/foundation chunks spanning ~2.4 x 2.4 footprint
  rubbleMound.addBox(-0.92, 0.11, 0.62, 0.48, 0.15, 0.38, { ...M.concrete, rot: [0.06, 0.26, -0.08] });
  rubbleMound.addBox(0.94, 0.11, -0.58, 0.46, 0.14, 0.36, { ...M.concrete, rot: [-0.08, -0.34, 0.06] });
  rubbleMound.addBox(0.66, 0.1, 0.9, 0.42, 0.14, 0.44, { ...M.gunmetal, rot: [0.08, 0.48, 0.05] });
  rubbleMound.addBox(-0.64, 0.1, -0.88, 0.44, 0.14, 0.42, { ...M.concrete, rot: [-0.06, -0.22, -0.08] });

  // Snapped dark-steel rebar girders & charred I-beams jutting diagonally (peaking ~0.56)
  rubbleMound.addBox(-0.24, 0.33, 0.16, 0.09, 0.09, 0.9, { ...M.steel, rot: [0.4, 0.55, 0.12] });
  rubbleMound.addBox(0.28, 0.32, -0.08, 0.08, 0.08, 0.84, { ...M.gunmetal, rot: [-0.44, -0.42, -0.14] });
  rubbleMound.addBox(0.06, 0.34, 0.32, 0.06, 0.06, 0.7, { ...M.steel, rot: [0.46, -0.88, 0.08] });
  rubbleMound.addBox(-0.48, 0.28, -0.12, 0.07, 0.07, 0.68, { ...M.steel, rot: [-0.38, 0.96, 0.16] });
  rubbleMound.addBox(0.56, 0.24, 0.46, 0.08, 0.07, 0.56, { ...M.gunmetal, rot: [0.3, 0.2, -0.18] });

  // Cracked broken neon sign fragment & glowing glass shards tucked in debris
  rubbleMound.addBox(0.46, 0.24, 0.52, 0.36, 0.06, 0.18, { ...M.cityTrim, rot: [0.24, -0.4, 0.16] });
  rubbleMound.addBox(0.46, 0.27, 0.53, 0.26, 0.04, 0.11, { ...M.cityNeonA, rot: [0.24, -0.4, 0.16] });
  rubbleMound.addBox(-0.34, 0.3, -0.26, 0.22, 0.04, 0.09, { ...M.cityNeonA, rot: [-0.2, 0.65, -0.18] });

  // 2. unitWreck: ~0.95 x 0.36 x 1.25 (y = 0..0.36) scorched destroyed vehicle/mech hull wreckage (~180 tris)
  const unitWreck = new MeshBuilder();
  // Scorched under-hull & bent chassis frame
  unitWreck.addBox(0, 0.07, -0.04, 0.68, 0.1, 0.98, { ...M.recess, rot: [0.02, 0.06, -0.03] });
  unitWreck.addBox(-0.04, 0.145, -0.05, 0.64, 0.14, 0.82, { ...M.gunmetal, rot: [0.05, 0.08, -0.09] });
  // Jagged blown-open tilted armor plate & torn side skirt
  unitWreck.addBox(0.14, 0.21, 0.08, 0.46, 0.06, 0.54, { ...M.cityHull, rot: [0.18, -0.22, 0.32] });
  unitWreck.addBox(-0.34, 0.14, 0.1, 0.16, 0.11, 0.64, { ...M.cityTrim, rot: [-0.08, 0.12, -0.24] });
  // Broken tread segment & cracked drive wheels on left/right flanks
  unitWreck.addBox(0.36, 0.095, -0.06, 0.16, 0.14, 0.84, { ...M.recess, rot: [0.04, -0.08, 0.06] });
  unitWreck.addCylinder(-0.35, 0.09, -0.36, 0.09, 0.09, 0.14, 6, { ...M.recess, axis: 'x' });
  unitWreck.addCylinder(0.35, 0.09, 0.34, 0.085, 0.085, 0.14, 6, { ...M.steel, axis: 'x' });
  // Twisted rusted structural beam & cracked turret collar
  unitWreck.addBox(-0.18, 0.18, -0.34, 0.1, 0.08, 0.48, { ...M.rust, rot: [0.22, -0.45, 0.18] });
  unitWreck.addPrism(-0.06, 0.235, -0.06, 6, 0.19, 0.23, 0.12, { ...M.gunmetal, rot: [0.1, 0.3, -0.14] });
  // Snapped cannon barrel stub jutting diagonally forward (extending length to ~1.25, peak ~0.36)
  unitWreck.addCylinder(0.05, 0.265, 0.36, 0.036, 0.046, 0.64, 6, { ...M.steel, axis: 'z', rot: [-0.2, 0.16, 0] });
  // Faint hot ember/slag core inside ruptured engine bay
  unitWreck.addBox(-0.04, 0.19, -0.18, 0.24, 0.05, 0.18, { ...M.redNeon, rot: [0.06, 0.18, -0.08] });

  return {
    rubbleMound: makeModel('rubbleMound', { body: makePart(rubbleMound) }),
    unitWreck: makeModel('unitWreck', { body: makePart(unitWreck) }),
  };
}

export function getBuildingModel<TMesh = CpuMesh>(
  lib: (Partial<ModelLibrary<TMesh>> & { models?: ModelMap<TMesh> }) | null | undefined,
  type: string | null | undefined,
  faction = 'ironbloom'
): ModelDef<TMesh> | null {
  if (!lib || !type) return null;
  const fac = faction || 'ironbloom';
  return (
    lib.buildingsByFaction?.[fac]?.[type] ||
    lib.buildingsByFaction?.ironbloom?.[type] ||
    lib.buildings?.[type] ||
    lib.models?.[type] ||
    null
  );
}

export function getUnitModel<TMesh = CpuMesh>(
  lib: (Partial<ModelLibrary<TMesh>> & { models?: ModelMap<TMesh> }) | null | undefined,
  type: string | null | undefined,
  faction = 'ironbloom'
): ModelDef<TMesh> | null {
  if (!lib || !type) return null;
  const fac = faction || 'ironbloom';
  return (
    lib.unitsByFaction?.[fac]?.[type] ||
    lib.unitsByFaction?.ironbloom?.[type] ||
    lib.units?.[type] ||
    lib.models?.[type] ||
    null
  );
}

function buildSalvagerForFaction(faction = 'ironbloom'): ModelDef<CpuMesh> {
  const S = 1.14;
  const body = new MeshBuilder();
  const f1Color = PALETTE.factions[faction]?.primary || PALETTE.factions.ironbloom.primary;

  // Heavy twin caterpillar tracks with faction-tinted fenders
  body.addTrackAssembly(-0.54, 0.22, -0.04, 1.72, 0.44, 0.3, {
    fenderFactionMask: 1.0,
    fenderColor: f1Color,
  });
  body.addTrackAssembly(0.54, 0.22, -0.04, 1.72, 0.44, 0.3, {
    fenderFactionMask: 1.0,
    fenderColor: f1Color,
  });

  // Heavy industrial crawler chassis & reinforced underframe
  body.addBeveledBox(0, 0.34, -0.04, 0.88, 0.28, 1.54, 0.05, M.gunmetal);
  body.addBox(0, 0.22, 0.8, 0.94, 0.14, 0.24, M.steel);
  // Front magnetic plow bumper & twin salvage floodlights
  body.addBeveledBox(0, 0.24, 0.92, 0.98, 0.16, 0.12, 0.03, M.faction2);
  body.addBox(-0.34, 0.38, 0.85, 0.16, 0.09, 0.06, M.amberGlow);
  body.addBox(0.34, 0.38, 0.85, 0.16, 0.09, 0.06, M.amberGlow);

  // Forward armored operator cab
  body.addBeveledBox(0, 0.62, 0.46, 0.72, 0.38, 0.56, 0.05, M.faction1);
  body.addBeveledBox(0, 0.82, 0.44, 0.56, 0.1, 0.44, 0.03, M.chalk);
  body.addBox(0, 0.66, 0.74, 0.54, 0.14, 0.06, M.recess);
  body.addBox(0, 0.66, 0.76, 0.44, 0.08, 0.04, M.amberGlow);

  // Rear open scrap cargo hopper walls
  body.addBeveledBox(0, 0.44, -0.44, 0.86, 0.14, 0.86, 0.03, M.steel);
  body.addBeveledBox(-0.4, 0.62, -0.44, 0.1, 0.34, 0.84, 0.02, M.faction1);
  body.addBeveledBox(0.4, 0.62, -0.44, 0.1, 0.34, 0.84, 0.02, M.faction1);
  body.addBeveledBox(0, 0.6, -0.84, 0.86, 0.3, 0.1, 0.02, M.faction2);
  body.addBox(-0.45, 0.62, -0.44, 0.04, 0.09, 0.74, M.faction2);
  body.addBox(0.45, 0.62, -0.44, 0.04, 0.09, 0.74, M.faction2);

  // Faction-specific silhouette accents for clean 5-faction differentiation
  if (faction === 'glassbone') {
    body.addBeveledBox(0, 0.74, 0.04, 0.64, 0.22, 0.32, 0.04, M.chalk);
    body.addBox(0, 0.9, 0.42, 0.1, 0.22, 0.38, M.cyanGlow);
    body.addPrism(-0.46, 0.54, 0.24, 6, 0.12, 0.14, 0.28, M.chalk);
    body.addPrism(0.46, 0.54, 0.24, 6, 0.12, 0.14, 0.28, M.chalk);
  } else if (faction === 'chitin') {
    for (const sx of [-1, 1]) {
      body.addPipe(
        [
          [sx * 0.38, 0.34, 0.78],
          [sx * 0.52, 0.3, 1.06],
          [sx * 0.28, 0.36, 1.18],
        ],
        0.055,
        5,
        M.steel
      );
      body.addBeveledBox(sx * 0.46, 0.54, -0.1, 0.14, 0.22, 0.52, 0.03, M.greenGlow);
    }
  } else if (faction === 'aurelia') {
    for (const sx of [-1, 1]) {
      body.addBeveledBox(sx * 0.36, 0.82, -0.02, 0.12, 0.28, 0.42, 0.02, M.faction2);
    }
    body.addPrism(0, 0.92, 0.44, 6, 0.22, 0.32, 0.12, M.chalk);
  } else if (faction === 'rustborn') {
    body.addCylinder(-0.34, 0.88, 0.14, 0.075, 0.09, 0.62, 7, M.rust);
    body.addCylinder(0.34, 0.82, 0.14, 0.065, 0.08, 0.52, 7, M.rust);
    body.addBox(0, 0.38, 0.96, 0.96, 0.08, 0.1, M.rust);
  } else {
    // ironbloom: riveted roll-cage bars + twin diesel exhaust pipes
    body.addCylinder(-0.32, 0.84, 0.16, 0.055, 0.065, 0.52, 6, M.steel);
    body.addCylinder(0.32, 0.84, 0.16, 0.055, 0.065, 0.52, 6, M.steel);
    body.addPipe(
      [
        [-0.3, 0.88, 0.22],
        [-0.3, 0.92, 0.66],
        [0.3, 0.92, 0.66],
        [0.3, 0.88, 0.22],
      ],
      0.035,
      5,
      M.steel
    );
  }

  // Articulated glowing amber electromagnet crane mounted behind cab
  const cranePivot = scalePivot([0, 0.66, 0.12], S);
  const crane = new MeshBuilder();
  crane.addCylinder(0, 0.06, 0, 0.18, 0.22, 0.14, 8, M.steel);
  crane.addBeveledBox(0, 0.18, 0, 0.26, 0.18, 0.28, 0.03, M.faction2);
  // Angled hydraulic boom arm extending forward/up, then dropping magnetic lifter head
  crane.addPipe(
    [
      [0, 0.22, 0.04],
      [0, 0.66, 0.48],
    ],
    0.068,
    6,
    M.steel
  );
  crane.addPipe(
    [
      [0, 0.66, 0.48],
      [0, 0.58, 0.84],
    ],
    0.052,
    6,
    M.faction2
  );
  crane.addCylinder(0, 0.44, 0.84, 0.025, 0.025, 0.28, 6, M.steel);
  // Circular electromagnet drum + copper coil + glowing amber core
  crane.addCylinder(0, 0.26, 0.84, 0.26, 0.28, 0.12, 10, M.gunmetal);
  crane.addCylinder(0, 0.22, 0.84, 0.29, 0.29, 0.06, 10, M.copper);
  crane.addCylinder(0, 0.18, 0.84, 0.22, 0.22, 0.06, 10, M.amberGlow);

  // Rear salvaged scrap cargo heap (scales vertically with entity.cargo)
  const cargoPivot = scalePivot([0, 0.48, -0.44], S);
  const cargo = new MeshBuilder();
  cargo.addBeveledBox(-0.1, 0.14, -0.04, 0.46, 0.22, 0.56, 0.03, M.rust);
  cargo.addBeveledBox(0.12, 0.24, 0.08, 0.38, 0.18, 0.44, 0.03, M.copper);
  cargo.addBox(-0.08, 0.3, 0.02, 0.52, 0.08, 0.12, { ...M.steel, rot: [0.18, 0.42, -0.22] });
  cargo.addBox(0.1, 0.32, -0.1, 0.32, 0.1, 0.2, { ...M.amberGlow, rot: [-0.15, -0.35, 0.18] });

  // Roof amber hazard beacon
  const beaconPivot = scalePivot([0, 0.9, 0.44], S);
  const beacon = new MeshBuilder();
  beacon.addCylinder(0, 0.04, 0, 0.08, 0.1, 0.08, 8, M.steel);
  beacon.addCylinder(0, 0.11, 0, 0.07, 0.07, 0.09, 8, M.amberGlow);

  return makeModel(
    'salvager',
    {
      body: makePart(scaleBuilder(body, S)),
      crane: makePart(scaleBuilder(crane, S), cranePivot),
      cargo: makePart(scaleBuilder(cargo, S), cargoPivot),
      beacon: makePart(scaleBuilder(beacon, S), beaconPivot),
    },
    { radius: 0.92, faction }
  );
}

function buildScrapPile(): ModelDef<CpuMesh> {
  const body = new MeshBuilder();
  // Crushed alloy slag base pad grounded at Y = 0
  body.addPrism(0, 0.1, 0, 8, 1.32, 1.56, 0.2, M.asphalt);
  body.addPrism(0.12, 0.24, -0.08, 7, 0.96, 1.24, 0.22, M.rust);

  // Salvaged industrial hull plates & armored bulkhead slabs
  body.addBeveledBox(-0.34, 0.42, 0.22, 0.92, 0.22, 0.68, 0.03, { ...M.gunmetal, rot: [0.16, 0.45, -0.22] });
  body.addBeveledBox(0.42, 0.38, -0.24, 0.78, 0.18, 0.74, 0.03, { ...M.chalk, rot: [-0.2, -0.58, 0.25] });
  body.addBeveledBox(-0.18, 0.56, -0.36, 0.64, 0.16, 0.52, 0.02, { ...M.copper, rot: [0.28, 0.22, 0.18] });

  // Crossed metallic I-beam girders jutting out of the pile
  body.addBox(0.18, 0.68, 0.16, 0.16, 0.16, 1.88, { ...M.steel, rot: [0.42, 0.62, -0.18] });
  body.addBox(-0.28, 0.62, -0.06, 0.14, 0.14, 1.64, { ...M.rust, rot: [-0.34, -0.48, 0.26] });
  body.addBox(0.04, 0.52, 0.34, 1.42, 0.12, 0.14, { ...M.gunmetal, rot: [0.12, 0.24, -0.32] });

  // Coiled copper power drum & heat-sink canisters
  body.addCylinder(-0.56, 0.38, -0.28, 0.22, 0.22, 0.48, 8, { ...M.copper, rot: [0.25, 0.1, 0.45] });
  body.addCylinder(0.56, 0.34, 0.38, 0.18, 0.2, 0.42, 8, { ...M.steel, rot: [-0.2, 0.4, -0.35] });

  // Central salvage locator mast + glowing amber beacon core
  body.addCylinder(0, 0.72, 0, 0.065, 0.11, 1.18, 8, M.steel);
  body.addBox(0, 0.96, 0, 0.28, 0.08, 0.28, M.gunmetal);
  body.addBox(0, 1.32, 0, 0.22, 0.26, 0.22, M.amberGlow);

  const beaconPivot: Vec3Tuple = [0, 1.48, 0];
  const beacon = new MeshBuilder();
  beacon.addPrism(0, 0.08, 0, 6, 0.18, 0.22, 0.16, M.amberGlow);

  return makeModel(
    'scrapPile',
    {
      body: makePart(body),
      beacon: makePart(beacon, beaconPivot),
    },
    { radius: 1.45 }
  );
}

export function buildCpuModels(): ModelLibrary<CpuMesh> {
  const buildingsByFaction: FactionModelMap<CpuMesh> = {
    ...buildFactionBuildings({
      MeshBuilder,
      M,
      addConcretePad,
      addRoofRailing,
      addSlitWindow,
      addPipeBundle,
      addLatticeLeg,
      addCantileverCabin,
      addPadMossCorners,
      makePart,
      makeModel,
    }),
  };
  const unitsByFaction: FactionModelMap<CpuMesh> = {
    ...buildFactionUnits({
      MeshBuilder,
      M,
      makePart,
      makeModel,
    }),
  };
  const salvageNode = buildSalvageNode();
  const wave2 = buildWave2Models();

  for (const [fac, bMap] of Object.entries(wave2.buildingsByFaction || {})) {
    buildingsByFaction[fac] = {
      ...(buildingsByFaction[fac] || {}),
      ...bMap,
    };
  }
  const nativeBuildingsByFaction = buildNativeFactionBuildings({
    MeshBuilder,
    M,
    makePart,
  });
  for (const [fac, bMap] of Object.entries(nativeBuildingsByFaction || {})) {
    if (!bMap || Object.keys(bMap).length === 0) continue;
    buildingsByFaction[fac] = {
      ...(buildingsByFaction[fac] || {}),
      ...bMap,
    };
  }
  const scaledBuildingsByFaction =
    enhanceBuildingsForWave4Scale(buildingsByFaction, {
      MeshBuilder,
      M,
      addConcretePad,
      makePart,
      makeModel,
    }) || buildingsByFaction;
  for (const [fac, uMap] of Object.entries(wave2.unitsByFaction || {})) {
    unitsByFaction[fac] = {
      ...(unitsByFaction[fac] || {}),
      ...uMap,
    };
  }
  for (const fac of ['ironbloom', 'glassbone', 'chitin', 'aurelia', 'rustborn']) {
    if (!unitsByFaction[fac]) unitsByFaction[fac] = {};
    unitsByFaction[fac].salvager = buildSalvagerForFaction(fac);
  }
  const scrapPile = buildScrapPile();
  const factionProps = buildFactionPropModels({
    MeshBuilder,
    M,
    makePart,
    makeModel,
  });

  return {
    buildings: {
      ...scaledBuildingsByFaction.ironbloom,
      salvageNode,
    },
    units: unitsByFaction.ironbloom,
    buildingsByFaction: scaledBuildingsByFaction,
    unitsByFaction,
    crystals: buildCrystals(),
    props: buildProps(),
    ambient: buildAmbientModels(),
    debris: buildDebrisModels(),
    expansion: buildExpansionModels(),
    features: { scrapPile, ...factionProps },
    wave2: wave2.features,
  };
}

export function createModelLibrary<TGpuMesh = unknown, TGl = WebGL2RenderingContext>(
  gl: TGl,
  uploadMeshFn: ((mesh: CpuMesh) => TGpuMesh) | ((gl: TGl, mesh: CpuMesh) => TGpuMesh)
): ModelLibrary<TGpuMesh> {
  const cpu = buildCpuModels();

  const uploadPart = (part: ModelPart<CpuMesh>): ModelPart<TGpuMesh> => {
    const uploaded =
      uploadMeshFn.length === 1
        ? (uploadMeshFn as (mesh: CpuMesh) => TGpuMesh)(part.mesh)
        : (uploadMeshFn as (gl: TGl, mesh: CpuMesh) => TGpuMesh)(gl, part.mesh);
    return { ...part, mesh: uploaded };
  };

  const uploadModel = (model: ModelDef<CpuMesh>): ModelDef<TGpuMesh> => {
    const parts: Record<string, ModelPart<TGpuMesh>> = {};
    for (const [partName, part] of Object.entries(model.parts)) {
      parts[partName] = uploadPart(part);
    }
    return {
      ...model,
      parts,
      mesh: parts.body ? parts.body.mesh : null,
    };
  };

  const uploadCategory = (group: ModelMap<CpuMesh>): ModelMap<TGpuMesh> => {
    const out: ModelMap<TGpuMesh> = {};
    for (const [id, model] of Object.entries(group)) {
      out[id] = uploadModel(model);
    }
    return out;
  };

  const uploadByFaction = (byFaction: FactionModelMap<CpuMesh>): FactionModelMap<TGpuMesh> => {
    const out: FactionModelMap<TGpuMesh> = {};
    for (const [fac, group] of Object.entries(byFaction)) {
      out[fac] = uploadCategory(group);
    }
    return out;
  };

  const buildingsByFaction = uploadByFaction(cpu.buildingsByFaction);
  const unitsByFaction = uploadByFaction(cpu.unitsByFaction);
  const salvageNode = uploadModel(cpu.buildings.salvageNode);

  return {
    buildings: {
      ...buildingsByFaction.ironbloom,
      salvageNode,
    },
    units: unitsByFaction.ironbloom,
    buildingsByFaction,
    unitsByFaction,
    crystals: uploadCategory(cpu.crystals),
    props: uploadCategory(cpu.props),
    ambient: uploadCategory(cpu.ambient),
    debris: uploadCategory(cpu.debris),
    expansion: uploadCategory(cpu.expansion),
    features: uploadCategory(cpu.features || {}),
    wave2: uploadCategory(cpu.wave2 || {}),
  };
}
