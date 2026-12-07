/**
 * Solarpunk Curated & Wild Botany + Geological Forms (`src/assets/solarpunk/botanyAndTerrain.ts`)
 * plus shared Solarpunk material palette (`SP_MAT`) and organic MeshBuilder helpers.
 *
 * Models (10):
 *   - spBanyanGrove
 *   - spBlossomTree
 *   - spCypressPair
 *   - spBambooClump
 *   - spTerracedPlanter (passable, non-shadow)
 *   - spLotusReedBed (passable, non-shadow, subtle aquamarine lotus bioluminescence)
 *   - spWildflowerTuft (passable, non-shadow)
 *   - spMossyLimestoneCrag
 *   - spSandstoneOutcrop
 *   - spGardenIslet
 */

import { SeededRNG } from '../../engine/math.js';
import type { MeshBuilder as MeshBuilderType, MeshVec3 } from '../../engine/meshBuilder.js';
import type { CityLightEmitter } from '../cityPropsWave5.js';
import type { Wave7CityPropStat } from '../cityPropsWave7.js';
import type { CpuMesh, MaterialDef, ModelFactoryHelpers, ModelMap } from '../models.js';
import { hexToRgb } from '../palette.js';

// ============================================================================
// Shared Solarpunk Material Palette (baked organic colors + selective ward tint)
// ============================================================================

const mat = (hex: string, specHatch = 0.0, emissive = 0.0, factionMask = 0.0): MaterialDef => ({
  color: hexToRgb(hex),
  specHatch,
  emissive,
  factionMask,
});

export const SP_MAT = {
  // Architectural stone, earth & clay
  travertine: mat('#dcd3be', 0.08),
  travertineWarm: mat('#cbbda0', 0.06),
  sandstone: mat('#d4b284', 0.05),
  sandstoneDark: mat('#a8875d', 0.04),
  rammedEarth: mat('#c48a62', 0.04),
  rammedEarthDark: mat('#9e6844', 0.04),
  terracotta: mat('#c26b46', 0.12),
  terracottaDark: mat('#964e32', 0.1),

  // Timber & bamboo
  cedar: mat('#966942', 0.08),
  cedarDark: mat('#6e4b2f', 0.06),
  timberLight: mat('#bd9464', 0.1),
  bark: mat('#694c36', 0.02),

  // Metals & fabrics
  brass: mat('#c49a4c', 0.62),
  brassDark: mat('#8f6d34', 0.52),
  copper: mat('#b56b48', 0.55),
  verdigris: mat('#4e8a78', 0.38),
  verdigrisDark: mat('#366357', 0.34),
  canvas: mat('#efe5cb', 0.04),
  ivory: mat('#ebe4d2', 0.22),
  recess: mat('#202b2e', 0.18),

  // Integrated photovoltaic glass & clear freshwater
  solarGlass: mat('#3c9ea6', 0.72, 0.14),
  solarGlassDeep: mat('#2b7d8a', 0.75, 0.1),
  solarGlassLight: mat('#5ec2be', 0.68, 0.22),
  waterTurquoise: mat('#3eb5bc', 0.48, 0.16),
  waterDeep: mat('#1d7d8a', 0.45, 0.1),
  waterFoam: mat('#9ee8e4', 0.25, 0.24),

  // Botany & blossoms
  leafSun: mat('#7cb34b', 0.0),
  leafMid: mat('#528a42', 0.0),
  leafDeep: mat('#356338', 0.0),
  bambooGreen: mat('#639e4b', 0.08),
  bambooNode: mat('#85b863', 0.06),
  moss: mat('#6c9150', 0.0),
  soil: mat('#594230', 0.0),
  blossomGold: mat('#ebad4d', 0.0),
  blossomCoral: mat('#e68364', 0.0),
  blossomCream: mat('#f5dfb8', 0.0),
  blossomLavender: mat('#b9a0d4', 0.0),

  // Safe non-hazard emissives (strictly outside Acid/Cryo/Heat/EMP bands)
  amberGlow: mat('#f0cb68', 0.42, 1.28),
  amberGlowSoft: mat('#efc56a', 0.34, 0.92),
  aquaGlow: mat('#48bfb4', 0.44, 1.08),
  aquaGlowSoft: mat('#5cc9b8', 0.32, 0.68),
  coralGlow: mat('#e68364', 0.35, 0.95),

  // Ward-tintable architectural surfaces (factionMask 1 = hull, 2 = trim)
  wardHull: mat('#d6cebc', 0.08, 0.0, 1.0),
  wardTrim: mat('#8c6d46', 0.22, 0.0, 2.0),
} as const;

/** Safe Solarpunk light RGB constants (all strictly verified outside the 4 hazard hue bands). */
export const SP_LIGHT_AMBER: readonly [number, number, number] = [0.94, 0.8, 0.41]; // #f0cb68 (hue ~44 deg)
export const SP_LIGHT_AQUA: readonly [number, number, number] = [0.28, 0.75, 0.71]; // #48bfb4 (hue ~175 deg)
export const SP_LIGHT_CORAL: readonly [number, number, number] = [0.9, 0.51, 0.39]; // #e68364 (hue ~14 deg)

// ============================================================================
// Shared Organic Geometry Helpers
// ============================================================================

/** Builds a smooth multi-tier hemisphere / dome using stacked tapered prisms. */
export function addSpDome(
  mb: MeshBuilderType,
  cx: number,
  baseY: number,
  cz: number,
  radius: number,
  height: number,
  rings: number,
  segments: number,
  material: MaterialDef,
  aspectX = 1.0,
  aspectZ = 1.0
): void {
  const stepCount = Math.max(2, rings);
  for (let i = 0; i < stepCount; i++) {
    const t0 = i / stepCount;
    const t1 = (i + 1) / stepCount;
    const a0 = t0 * Math.PI * 0.5;
    const a1 = t1 * Math.PI * 0.5;
    const r0 = Math.cos(a0) * radius;
    const r1 = i === stepCount - 1 ? 0 : Math.cos(a1) * radius;
    const y0 = baseY + Math.sin(a0) * height;
    const y1 = baseY + Math.sin(a1) * height;
    const segH = y1 - y0;
    if (segH <= 1e-4) continue;
    mb.addPrism(cx, (y0 + y1) * 0.5, cz, segments, r1, r0, segH, {
      ...material,
      aspectX,
      aspectZ,
      angleOffset: 0,
      capTop: i === stepCount - 1,
      capBottom: i === 0,
    });
  }
}

/** Builds a faceted organic sphere/ellipsoid puff (ideal for Ghibli canopies, lanterns, amphorae). */
export function addSpPuff(
  mb: MeshBuilderType,
  cx: number,
  cy: number,
  cz: number,
  rx: number,
  ry: number,
  rz: number,
  segments: number,
  material: MaterialDef,
  rotY = 0
): void {
  const aspectZ = rx > 1e-4 ? rz / rx : 1.0;
  // Lower cap -> lower bevel -> mid -> upper bevel -> crown
  const bands: ReadonlyArray<[number, number, number, number]> = [
    [-1.0, -0.58, 0.42, 0.84],
    [-0.58, 0.0, 0.84, 1.0],
    [0.0, 0.58, 1.0, 0.82],
    [0.58, 1.0, 0.82, 0.36],
  ];
  for (let i = 0; i < bands.length; i++) {
    const [f0, f1, s0, s1] = bands[i];
    const y0 = cy + f0 * ry;
    const y1 = cy + f1 * ry;
    mb.addPrism(cx, (y0 + y1) * 0.5, cz, segments, rx * s1, rx * s0, y1 - y0, {
      ...material,
      aspectX: 1.0,
      aspectZ,
      angleOffset: rotY,
      capBottom: i === 0,
      capTop: i === bands.length - 1,
    });
  }
}

/** Builds a rich layered Ghibli/Moebius canopy cloud with deep base, mid body, and sunlit crown lobes. */
export function addSpCanopy(
  mb: MeshBuilderType,
  cx: number,
  cy: number,
  cz: number,
  radius: number,
  seed: number,
  opts: {
    sunMat?: MaterialDef;
    midMat?: MaterialDef;
    deepMat?: MaterialDef;
    squash?: number;
    lobeCount?: number;
  } = {}
): void {
  const rng = new SeededRNG(seed);
  const sun = opts.sunMat ?? SP_MAT.leafSun;
  const mid = opts.midMat ?? SP_MAT.leafMid;
  const deep = opts.deepMat ?? SP_MAT.leafDeep;
  const squash = opts.squash ?? 0.62;
  const lobes = opts.lobeCount ?? 6;

  // Deep underside skirt
  addSpPuff(
    mb,
    cx,
    cy - radius * squash * 0.14,
    cz,
    radius * 0.86,
    radius * squash * 0.52,
    radius * 0.84,
    7,
    deep,
    0.2
  );
  // Central sunlit crown
  addSpPuff(mb, cx, cy + radius * squash * 0.36, cz, radius * 0.68, radius * squash * 0.54, radius * 0.66, 7, sun, 0.6);

  // Outer stepped lobes
  for (let i = 0; i < lobes; i++) {
    const a = (i / lobes) * Math.PI * 2 + rng.range(-0.22, 0.22);
    const dist = radius * rng.range(0.42, 0.68);
    const lr = radius * rng.range(0.38, 0.54);
    const ly = cy + rng.range(-radius * squash * 0.1, radius * squash * 0.26);
    const matPick = i % 3 === 0 ? sun : i % 3 === 1 ? mid : deep;
    addSpPuff(
      mb,
      cx + Math.cos(a) * dist,
      ly,
      cz + Math.sin(a) * dist,
      lr,
      lr * squash * rng.range(0.76, 0.98),
      lr * rng.range(0.86, 1.08),
      6,
      matPick,
      rng.range(0, Math.PI)
    );
  }
}

/** Builds a curved semicircular or parabolic arch pipe spanning X (or Z when alongZ=true). */
export function addSpArch(
  mb: MeshBuilderType,
  cx: number,
  baseY: number,
  cz: number,
  span: number,
  rise: number,
  tubeRadius: number,
  material: MaterialDef,
  opts: {
    steps?: number;
    alongZ?: boolean;
    segments?: number;
    legHeight?: number;
  } = {}
): void {
  const steps = Math.max(6, opts.steps ?? 10);
  const alongZ = opts.alongZ ?? false;
  const segs = opts.segments ?? 6;
  const legH = opts.legHeight ?? 0;
  const halfSpan = span * 0.5;
  const pts: MeshVec3[] = [];
  if (legH > 0.01) {
    pts.push(alongZ ? [cx, baseY, cz - halfSpan] : [cx - halfSpan, baseY, cz]);
  }
  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    const ang = Math.PI * (1 - u); // PI -> 0
    const horiz = Math.cos(ang) * halfSpan;
    const vert = baseY + legH + Math.sin(ang) * rise;
    pts.push(alongZ ? [cx, vert, cz + horiz] : [cx + horiz, vert, cz]);
  }
  if (legH > 0.01) {
    pts.push(alongZ ? [cx, baseY, cz + halfSpan] : [cx + halfSpan, baseY, cz]);
  }
  mb.addPipe(pts, tubeRadius, segs, material);
}

/** Builds a warm honey-amber Art Nouveau tulip lantern globe with a patinated cap. */
export function addSpLantern(
  mb: MeshBuilderType,
  cx: number,
  cy: number,
  cz: number,
  radius = 0.11,
  hanging = true
): void {
  const dir = hanging ? -1 : 1;
  // Brass/verdigris collar cap
  mb.addCone(cx, cy + dir * -radius * 0.85, cz, radius * 1.1, radius * 0.65, 6, {
    ...SP_MAT.brass,
    rot: [hanging ? 0 : Math.PI, 0, 0],
  });
  // Glowing honey-amber tulip glass bulb
  addSpPuff(mb, cx, cy, cz, radius, radius * 1.18, radius, 7, SP_MAT.amberGlow);
  // Small brass finial tip
  mb.addCone(cx, cy + dir * radius * 1.25, cz, radius * 0.38, radius * 0.45, 5, {
    ...SP_MAT.brassDark,
    rot: [hanging ? Math.PI : 0, 0, 0],
  });
}

/** Adds trailing cascading green vine curtains hanging downward from (x, topY, z). */
export function addSpVine(
  mb: MeshBuilderType,
  x: number,
  topY: number,
  z: number,
  length: number,
  seed: number,
  withBlossom = false
): void {
  const rng = new SeededRNG(seed);
  const steps = Math.max(3, Math.round(length / 0.22));
  for (let i = 0; i < steps; i++) {
    const t = i / steps;
    const vy = topY - t * length;
    const swayX = Math.sin(t * 4.5 + seed) * 0.04;
    const swayZ = Math.cos(t * 3.8 + seed) * 0.04;
    const sz = (0.095 - t * 0.03) * rng.range(0.85, 1.15);
    const matLeaf = i % 2 === 0 ? SP_MAT.leafSun : SP_MAT.leafMid;
    mb.addBox(x + swayX, vy, z + swayZ, sz, sz * 1.25, sz * 0.85, {
      ...matLeaf,
      rot: [rng.range(-0.3, 0.3), rng.range(0, Math.PI), rng.range(-0.3, 0.3)],
    });
    if (withBlossom && i % 3 === 1) {
      mb.addBox(x + swayX + 0.04, vy, z + swayZ + 0.04, 0.055, 0.055, 0.055, SP_MAT.blossomCoral);
    }
  }
}

// ============================================================================
// Botany & Terrain Metadata
// ============================================================================

export const BOTANY_TERRAIN_PROP_STATS: Record<string, Wave7CityPropStat> = {
  spBanyanGrove: { hp: 145, radius: 1.2, footprint: 1, explosive: false, kind: 'nature', nonBuilding: true },
  spBlossomTree: { hp: 130, radius: 1.1, footprint: 1, explosive: false, kind: 'nature', nonBuilding: true },
  spCypressPair: { hp: 115, radius: 0.9, footprint: 1, explosive: false, kind: 'nature', nonBuilding: true },
  spBambooClump: { hp: 95, radius: 0.95, footprint: 1, explosive: false, kind: 'nature', nonBuilding: true },
  spTerracedPlanter: {
    hp: 85,
    radius: 0.95,
    footprint: 1,
    explosive: false,
    kind: 'nature',
    passable: true,
    nonBuilding: true,
  },
  spLotusReedBed: {
    hp: 55,
    radius: 0.9,
    footprint: 1,
    explosive: false,
    kind: 'nature',
    passable: true,
    nonBuilding: true,
  },
  spWildflowerTuft: {
    hp: 40,
    radius: 0.72,
    footprint: 1,
    explosive: false,
    kind: 'nature',
    passable: true,
    nonBuilding: true,
  },
  spMossyLimestoneCrag: { hp: 290, radius: 1.25, footprint: 1, explosive: false, kind: 'nature', nonBuilding: true },
  spSandstoneOutcrop: { hp: 310, radius: 1.3, footprint: 1, explosive: false, kind: 'nature', nonBuilding: true },
  spGardenIslet: { hp: 185, radius: 1.15, footprint: 1, explosive: false, kind: 'nature', nonBuilding: true },
};

export const BOTANY_TERRAIN_NON_BUILDING_PROP_TYPES: readonly string[] = Object.keys(BOTANY_TERRAIN_PROP_STATS);

export const BOTANY_TERRAIN_NON_SHADOW_PROP_TYPES: readonly string[] = [
  'spTerracedPlanter',
  'spLotusReedBed',
  'spWildflowerTuft',
];

export const BOTANY_TERRAIN_LIGHT_EMITTERS: Record<string, CityLightEmitter> = {
  // Subtle serene aquamarine lotus bioluminescence in twilight (Ref 02)
  spLotusReedBed: {
    r: SP_LIGHT_AQUA[0],
    g: SP_LIGHT_AQUA[1],
    b: SP_LIGHT_AQUA[2],
    rad: 6.5,
    y: 0.35,
    intensity: 0.36,
  },
};

// ============================================================================
// Botany & Terrain 3D Procedural Models (10)
// ============================================================================

export function buildBotanyAndTerrainProps({
  MeshBuilder,
  makePart,
  makeModel,
}: ModelFactoryHelpers): ModelMap<CpuMesh> {
  const wrap = (id: string, mb: MeshBuilderType) => makeModel(id, { body: makePart(mb) });

  // 1. spBanyanGrove: Broad Ghibli shade tree with braided trunks, hanging aerial roots & multi-tier canopy
  const spBanyanGrove = new MeshBuilder();
  // Braided central trunk + 3 twisted secondary trunks
  spBanyanGrove.addCylinder(0, 0.56, 0, 0.22, 0.38, 1.12, 8, SP_MAT.bark);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.35;
    spBanyanGrove.addPipe(
      [
        [Math.cos(a) * 0.44, 0.0, Math.sin(a) * 0.44],
        [Math.cos(a) * 0.22, 0.45, Math.sin(a) * 0.22],
        [Math.cos(a + 0.2) * 0.52, 1.12, Math.sin(a + 0.2) * 0.52],
      ],
      0.095,
      6,
      i % 2 === 0 ? SP_MAT.bark : SP_MAT.cedarDark
    );
    // Hanging aerial root strands descending from wide canopy limbs
    const ra = a + 0.55;
    const rx = Math.cos(ra) * 0.78;
    const rz = Math.sin(ra) * 0.78;
    spBanyanGrove.addCylinder(rx, 0.58, rz, 0.022, 0.032, 1.16, 5, SP_MAT.cedarDark);
    spBanyanGrove.addCylinder(rx * 1.18, 0.78, rz * 1.18, 0.018, 0.015, 0.72, 5, SP_MAT.bark);
  }
  // Broad sculpted 3-tier Ghibli canopy
  addSpCanopy(spBanyanGrove, 0, 1.56, 0, 1.52, 1101, { squash: 0.52, lobeCount: 8 });
  addSpCanopy(spBanyanGrove, 0.34, 1.92, -0.22, 0.94, 1102, { squash: 0.56, lobeCount: 6 });
  addSpPuff(spBanyanGrove, -0.58, 1.44, 0.38, 0.62, 0.34, 0.58, 7, SP_MAT.leafSun, 0.7);

  // 2. spBlossomTree: Golden-amber & soft coral seasonal blossom accent tree (Ref 05)
  const spBlossomTree = new MeshBuilder();
  spBlossomTree.addCylinder(0, 0.52, 0, 0.16, 0.28, 1.04, 7, SP_MAT.bark);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.4;
    spBlossomTree.addPipe(
      [
        [Math.cos(a) * 0.26, 0.0, Math.sin(a) * 0.26],
        [Math.cos(a) * 0.1, 0.54, Math.sin(a) * 0.1],
        [Math.cos(a) * 0.52, 1.24, Math.sin(a) * 0.52],
      ],
      0.078,
      6,
      SP_MAT.bark
    );
  }
  addSpPuff(spBlossomTree, 0, 1.32, 0, 0.88, 0.36, 0.86, 7, SP_MAT.leafMid, 0.4);
  addSpCanopy(spBlossomTree, 0, 1.62, 0, 1.26, 1201, {
    sunMat: SP_MAT.blossomGold,
    midMat: SP_MAT.blossomCoral,
    deepMat: SP_MAT.terracotta,
    squash: 0.64,
    lobeCount: 7,
  });
  // Cream-gold top flower tufts for sunlit highlights
  addSpPuff(spBlossomTree, -0.34, 2.02, 0.28, 0.42, 0.26, 0.38, 6, SP_MAT.blossomCream, 0.3);
  addSpPuff(spBlossomTree, 0.4, 1.92, -0.24, 0.38, 0.25, 0.34, 6, SP_MAT.blossomGold, 1.1);

  // 3. spCypressPair: Tall Mediterranean columnar cypresses framing avenues & plazas (Ref 05)
  const spCypressPair = new MeshBuilder();
  const addCypress = (x: number, z: number, h: number, r: number): void => {
    spCypressPair.addCylinder(x, 0.18, z, r * 0.28, r * 0.38, 0.36, 6, SP_MAT.bark);
    // Layered tapered evergreen foliage column
    spCypressPair.addPrism(x, 0.36 + h * 0.16, z, 7, r, r * 0.62, h * 0.32, SP_MAT.leafDeep);
    spCypressPair.addPrism(x, 0.36 + h * 0.46, z, 7, r * 0.74, r * 1.02, h * 0.34, SP_MAT.leafMid);
    spCypressPair.addPrism(x, 0.36 + h * 0.74, z, 7, r * 0.32, r * 0.74, h * 0.28, SP_MAT.leafSun);
    spCypressPair.addCone(x, 0.36 + h * 0.96, z, r * 0.34, h * 0.22, 6, SP_MAT.leafSun);
  };
  addCypress(-0.34, -0.06, 2.38, 0.32);
  addCypress(0.32, 0.14, 1.94, 0.28);

  // 4. spBambooClump: Lush emerald bamboo grove with sturdy culms & bright feathery leaf crowns (Ref 05)
  const spBambooClump = new MeshBuilder();
  const rngBam = new SeededRNG(1404);
  const stalkSpecs: ReadonlyArray<[number, number, number, number, number]> = [
    [0.0, 0.0, 2.48, 0.085, 0.09],
    [-0.32, 0.18, 2.26, 0.078, 0.2],
    [0.32, -0.16, 2.12, 0.075, -0.18],
    [-0.18, -0.32, 1.98, 0.072, 0.17],
    [0.24, 0.28, 1.84, 0.07, -0.16],
    [-0.44, -0.1, 1.68, 0.066, 0.24],
    [0.42, 0.12, 1.62, 0.066, -0.24],
  ];
  for (let i = 0; i < stalkSpecs.length; i++) {
    const [bx, bz, bh, br, lean] = stalkSpecs[i];
    const dirA = Math.atan2(bz, bx) + rngBam.range(-0.3, 0.3);
    const tipX = bx + Math.cos(dirA) * Math.abs(lean) * 1.25;
    const tipZ = bz + Math.sin(dirA) * Math.abs(lean) * 1.25;
    const midX = (bx + tipX) * 0.45;
    const midZ = (bz + tipZ) * 0.45;
    spBambooClump.addPipe(
      [
        [bx, 0, bz],
        [midX, bh * 0.55, midZ],
        [tipX, bh, tipZ],
      ],
      br,
      5,
      i % 2 === 0 ? SP_MAT.bambooGreen : SP_MAT.leafSun
    );
    // Segmented bamboo nodes
    for (const frac of [0.32, 0.64]) {
      const nx = bx + (tipX - bx) * frac;
      const nz = bz + (tipZ - bz) * frac;
      spBambooClump.addCylinder(nx, bh * frac, nz, br * 1.25, br * 1.25, 0.04, 5, SP_MAT.bambooNode);
    }
    // Bold Ligne-Claire feathery emerald crown puffs so bamboo reads vivid green at RTS zoom
    addSpPuff(
      spBambooClump,
      tipX,
      bh * 0.94,
      tipZ,
      0.38,
      0.24,
      0.36,
      6,
      i % 2 === 0 ? SP_MAT.leafSun : SP_MAT.bambooGreen,
      i * 0.7
    );
  }
  addSpPuff(spBambooClump, 0, 2.38, 0, 0.62, 0.34, 0.58, 7, SP_MAT.leafSun, 0.3);
  addSpPuff(spBambooClump, 0, 1.72, 0, 0.68, 0.32, 0.64, 7, SP_MAT.leafMid, 1.1);

  // 5. spTerracedPlanter (passable): Low stepped travertine & cedar raised herb beds with marigolds
  const spTerracedPlanter = new MeshBuilder();
  // Lower wide stone bed
  spTerracedPlanter.addBeveledBox(0, 0.12, 0, 1.64, 0.24, 1.32, 0.03, SP_MAT.travertine);
  spTerracedPlanter.addBox(0, 0.24, 0, 1.46, 0.04, 1.14, SP_MAT.soil);
  // Upper offset cedar timber terrace
  spTerracedPlanter.addBeveledBox(0, 0.34, -0.18, 1.18, 0.2, 0.68, 0.025, SP_MAT.cedar);
  spTerracedPlanter.addBox(0, 0.44, -0.18, 1.02, 0.04, 0.54, SP_MAT.soil);
  // Neat cultivated herb rows & marigold blooms
  for (let ix = -2; ix <= 2; ix++) {
    const gx = ix * 0.28;
    addSpPuff(spTerracedPlanter, gx, 0.32, 0.34, 0.12, 0.09, 0.12, 5, ix % 2 === 0 ? SP_MAT.leafSun : SP_MAT.leafMid);
    if (ix % 2 === 0) {
      spTerracedPlanter.addBox(gx, 0.41, 0.34, 0.06, 0.06, 0.06, SP_MAT.blossomGold);
    }
  }
  for (let ix = -2; ix <= 2; ix++) {
    const gx = ix * 0.22;
    addSpPuff(spTerracedPlanter, gx, 0.52, -0.18, 0.11, 0.1, 0.11, 5, ix % 2 === 0 ? SP_MAT.leafMid : SP_MAT.leafSun);
    if (Math.abs(ix) === 1) {
      spTerracedPlanter.addBox(gx, 0.62, -0.18, 0.055, 0.055, 0.055, SP_MAT.blossomCoral);
    }
  }

  // 6. spLotusReedBed (passable): Lily pads, cattails, and cream-pink / soft-glowing lotus blossoms (Ref 02 & 05)
  const spLotusReedBed = new MeshBuilder();
  // Shallow turquoise pond sheen ring
  spLotusReedBed.addCylinder(0, 0.02, 0, 0.88, 0.94, 0.04, 10, SP_MAT.waterTurquoise);
  // Broad floating lily pads
  const pads: ReadonlyArray<[number, number, number]> = [
    [-0.36, 0.22, 0.24],
    [0.24, 0.32, 0.22],
    [0.36, -0.2, 0.26],
    [-0.22, -0.32, 0.2],
    [0.02, 0.02, 0.28],
    [-0.48, -0.06, 0.16],
  ];
  for (let i = 0; i < pads.length; i++) {
    const [px, pz, pr] = pads[i];
    spLotusReedBed.addCylinder(px, 0.055, pz, pr, pr, 0.025, 7, i % 2 === 0 ? SP_MAT.leafMid : SP_MAT.leafSun);
  }
  // 3 lotus blossoms with glowing aquamarine hearts for twilight bioluminescence (Ref 02)
  const lotuses: ReadonlyArray<[number, number, number]> = [
    [0.02, 0.02, 0.16],
    [-0.34, 0.2, 0.13],
    [0.34, -0.18, 0.14],
  ];
  for (const [lx, lz, lr] of lotuses) {
    for (let p = 0; p < 6; p++) {
      const a = (p / 6) * Math.PI * 2;
      spLotusReedBed.addBox(
        lx + Math.cos(a) * lr * 0.55,
        0.11,
        lz + Math.sin(a) * lr * 0.55,
        lr * 0.65,
        0.045,
        lr * 0.38,
        {
          ...SP_MAT.blossomCream,
          rot: [0.32, -a, 0.38],
        }
      );
    }
    spLotusReedBed.addPrism(lx, 0.13, lz, 6, lr * 0.22, lr * 0.42, 0.09, SP_MAT.aquaGlowSoft);
  }
  // Cattail reeds around the rim
  const reeds: ReadonlyArray<[number, number, number]> = [
    [-0.58, -0.26, 0.78],
    [-0.48, -0.38, 0.66],
    [0.52, 0.26, 0.84],
    [0.62, 0.12, 0.68],
    [0.44, 0.38, 0.58],
  ];
  for (let i = 0; i < reeds.length; i++) {
    const [rx, rz, rh] = reeds[i];
    spLotusReedBed.addCylinder(rx, rh * 0.5, rz, 0.018, 0.024, rh, 5, SP_MAT.leafDeep);
    if (i % 2 === 0) {
      spLotusReedBed.addCylinder(rx, rh * 0.82, rz, 0.036, 0.036, 0.16, 6, SP_MAT.cedarDark);
    }
  }

  // 7. spWildflowerTuft (passable): Lush Moebius flowering shrub & meadow bush cluster readable at RTS zoom
  const spWildflowerTuft = new MeshBuilder();
  // Broad sculpted emerald & sunlit-sage foliage cushions
  addSpPuff(spWildflowerTuft, 0, 0.24, 0, 0.62, 0.28, 0.58, 7, SP_MAT.leafDeep, 0.2);
  addSpPuff(spWildflowerTuft, -0.34, 0.3, 0.2, 0.44, 0.26, 0.42, 6, SP_MAT.leafMid, 0.9);
  addSpPuff(spWildflowerTuft, 0.36, 0.28, -0.18, 0.42, 0.24, 0.4, 6, SP_MAT.leafSun, 1.7);
  addSpPuff(spWildflowerTuft, 0.06, 0.42, 0.08, 0.42, 0.24, 0.38, 6, SP_MAT.leafSun, 2.4);
  // Bold golden-marigold, coral & cream wildflower blossom clusters
  const bloomSpots: ReadonlyArray<[number, number, number, MaterialDef]> = [
    [-0.28, 0.46, 0.22, SP_MAT.blossomGold],
    [0.32, 0.44, -0.14, SP_MAT.blossomCoral],
    [0.08, 0.58, 0.1, SP_MAT.blossomCream],
    [-0.08, 0.42, -0.28, SP_MAT.blossomGold],
    [0.22, 0.38, 0.3, SP_MAT.blossomLavender],
  ];
  for (let i = 0; i < bloomSpots.length; i++) {
    const [fx, fy, fz, fMat] = bloomSpots[i];
    addSpPuff(spWildflowerTuft, fx, fy, fz, 0.14, 0.1, 0.14, 5, fMat, i * 0.8);
  }

  // 8. spMossyLimestoneCrag: Golden-buff stratified limestone boulders topped with lush sage moss (Ref 05)
  const spMossyLimestoneCrag = new MeshBuilder();
  spMossyLimestoneCrag.addPrism(0, 0.24, 0, 7, 0.88, 1.06, 0.48, SP_MAT.sandstoneDark);
  spMossyLimestoneCrag.addPrism(-0.1, 0.64, -0.04, 7, 0.66, 0.86, 0.42, {
    ...SP_MAT.sandstone,
    topOffsetX: -0.08,
    topOffsetZ: 0.04,
  });
  spMossyLimestoneCrag.addPrism(-0.14, 1.04, -0.02, 6, 0.34, 0.62, 0.42, {
    ...SP_MAT.travertineWarm,
    topOffsetX: 0.06,
  });
  // Secondary flanking ledge
  spMossyLimestoneCrag.addPrism(0.54, 0.32, 0.24, 6, 0.34, 0.52, 0.64, SP_MAT.sandstone);
  spMossyLimestoneCrag.addPrism(-0.56, 0.18, 0.42, 5, 0.2, 0.32, 0.36, SP_MAT.sandstoneDark);
  // Soft sage moss cushions draping upper limestone shelves
  addSpPuff(spMossyLimestoneCrag, -0.12, 1.24, -0.02, 0.38, 0.12, 0.32, 6, SP_MAT.moss, 0.2);
  addSpPuff(spMossyLimestoneCrag, 0.52, 0.65, 0.24, 0.34, 0.1, 0.3, 6, SP_MAT.leafSun, 0.8);
  addSpPuff(spMossyLimestoneCrag, -0.52, 0.38, 0.42, 0.22, 0.09, 0.2, 5, SP_MAT.moss, 1.4);

  // 9. spSandstoneOutcrop: Sculpted terraced Moebius mesa formation
  const spSandstoneOutcrop = new MeshBuilder();
  spSandstoneOutcrop.addPrism(0, 0.22, 0, 6, 0.96, 1.12, 0.44, { ...SP_MAT.rammedEarth, aspectZ: 0.82 });
  spSandstoneOutcrop.addPrism(-0.12, 0.62, -0.06, 6, 0.72, 0.88, 0.42, { ...SP_MAT.sandstone, aspectZ: 0.78 });
  spSandstoneOutcrop.addPrism(-0.2, 1.06, -0.08, 6, 0.48, 0.64, 0.48, {
    ...SP_MAT.travertineWarm,
    aspectZ: 0.76,
    topOffsetX: -0.06,
  });
  spSandstoneOutcrop.addPrism(-0.22, 1.34, -0.08, 6, 0.36, 0.46, 0.14, { ...SP_MAT.travertine, aspectZ: 0.74 });
  // Companion sandstone spire
  spSandstoneOutcrop.addPrism(0.56, 0.44, 0.22, 5, 0.22, 0.42, 0.88, SP_MAT.sandstoneDark);
  addSpPuff(spSandstoneOutcrop, 0.32, 0.48, -0.36, 0.24, 0.16, 0.22, 5, SP_MAT.moss, 0.6);

  // 10. spGardenIslet: Stone-rimmed canal islet with dwarf weeping willow & reeds
  const spGardenIslet = new MeshBuilder();
  // Carved pale limestone circular rim & mossy earth mound
  spGardenIslet.addCylinder(0, 0.14, 0, 0.96, 1.04, 0.28, 10, SP_MAT.travertine);
  spGardenIslet.addCylinder(0, 0.28, 0, 0.82, 0.92, 0.14, 10, SP_MAT.moss);
  // Dwarf weeping willow trunk (graceful slight S-curve)
  spGardenIslet.addPipe(
    [
      [-0.08, 0.3, 0.04],
      [0.06, 0.72, -0.04],
      [0.0, 1.12, 0.02],
    ],
    0.1,
    6,
    SP_MAT.bark
  );
  addSpCanopy(spGardenIslet, 0, 1.24, 0, 0.74, 1901, { squash: 0.56, lobeCount: 6 });
  // Cascading weeping willow fronds
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.25;
    addSpVine(spGardenIslet, Math.cos(a) * 0.52, 1.08, Math.sin(a) * 0.52, 0.62, 1910 + i, false);
  }
  // Waterfront reed tufts around stone rim
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    spGardenIslet.addCylinder(Math.cos(a) * 0.78, 0.44, Math.sin(a) * 0.78, 0.018, 0.025, 0.36, 5, SP_MAT.leafDeep);
  }

  return {
    spBanyanGrove: wrap('spBanyanGrove', spBanyanGrove),
    spBlossomTree: wrap('spBlossomTree', spBlossomTree),
    spCypressPair: wrap('spCypressPair', spCypressPair),
    spBambooClump: wrap('spBambooClump', spBambooClump),
    spTerracedPlanter: wrap('spTerracedPlanter', spTerracedPlanter),
    spLotusReedBed: wrap('spLotusReedBed', spLotusReedBed),
    spWildflowerTuft: wrap('spWildflowerTuft', spWildflowerTuft),
    spMossyLimestoneCrag: wrap('spMossyLimestoneCrag', spMossyLimestoneCrag),
    spSandstoneOutcrop: wrap('spSandstoneOutcrop', spSandstoneOutcrop),
    spGardenIslet: wrap('spGardenIslet', spGardenIslet),
  };
}
