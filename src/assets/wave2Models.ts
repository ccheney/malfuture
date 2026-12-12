/**
 * Wave 2 Procedural Moebius / Ligne-Claire 3D Models for MALFUTURE.
 * Provides:
 *   - `buildingsByFaction`:
 *       * Full 26-building sets for `aurelia` & `rustborn` (21 core + 5 Wave 2)
 *       * 5 Wave 2 buildings (`geotap`, `sleeper`, `relay_pylon`, `aegis_dome`, `wonder`) for `ironbloom`, `glassbone`, `chitin`
 *   - `unitsByFaction`:
 *       * Full 17-unit sets for `aurelia` & `rustborn` (14 core + 3 Wave 2)
 *       * 3 Wave 2 units (`towrig`, `skimmer`, `leviathan`) for `ironbloom`, `glassbone`, `chitin`
 *   - `features`:
 *       * `wonder_stage1`, `wonder_stage2`, `wonder_stage3`, `stealth_biopark_tree`,
 *         `geovent_plume`, `cryo_leak_tank`, `street_transformer`, `logistics_drone`
 */

import { TILE_SIZE, SeededRNG } from '../engine/math.js';
import { MeshBuilder, VERTEX_STRIDE } from '../engine/meshBuilder.js';
import { PALETTE, hexToRgb } from './palette.js';
import { LAUNCHPAD_STACK } from '../game/launchpadStack.js';
import type {
  CpuMesh,
  FactionModelMap,
  MaterialDef,
  MeshBounds,
  ModelDef,
  ModelMap,
  ModelPart,
  Vec3Tuple,
} from './models.js';

export const WAVE2_BUILDING_IDS: string[] = ['geotap', 'sleeper', 'relay_pylon', 'aegis_dome', 'wonder'];

export const WAVE2_UNIT_IDS: string[] = ['towrig', 'skimmer', 'leviathan'];

export const WAVE2_FEATURE_MODEL_IDS: string[] = [
  'wonder_stage1',
  'wonder_stage2',
  'wonder_stage3',
  'stealth_biopark_tree',
  'geovent_plume',
  'cryo_leak_tank',
  'street_transformer',
  'logistics_drone',
];

const ALL_BUILDING_IDS = [
  'yard',
  'power',
  'refinery',
  'silo',
  'extractor',
  'alloysilo',
  'droidbay',
  'factory',
  'radar',
  'launchpad',
  'repairbay',
  'tech',
  'helipad',
  'turret',
  'hive',
  'emptower',
  'sam',
  'obelisk',
  'artillery',
  'superweapon',
  'wall',
  'wallturret',
  'wallgate',
  ...WAVE2_BUILDING_IDS,
];

const ALL_UNIT_IDS = [
  'droid',
  'rocket',
  'engineer',
  'purge',
  'harvester',
  'mcv',
  'scout',
  'flamer',
  'tank',
  'siege',
  'gunship',
  'swarmer',
  'empwalker',
  'railgun',
  ...WAVE2_UNIT_IDS,
];

const PAD_H = 0.18;

const M = {
  pad: { color: PALETTE.terrain.concreteLight, specHatch: 0.1, emissive: 0.0, factionMask: 0.0 },
  concrete: { color: PALETTE.terrain.concrete, specHatch: 0.12, emissive: 0.0, factionMask: 0.0 },
  asphalt: { color: PALETTE.terrain.asphalt, specHatch: 0.06, emissive: 0.0, factionMask: 0.0 },
  basalt: { color: hexToRgb('#282d36'), specHatch: 0.16, emissive: 0.0, factionMask: 0.0 },
  gunmetal: { color: PALETTE.metal.gunmetal, specHatch: 0.65, emissive: 0.0, factionMask: 0.0 },
  steel: { color: PALETTE.metal.deepSteel, specHatch: 0.78, emissive: 0.0, factionMask: 0.0 },
  chalk: { color: PALETTE.metal.chalk, specHatch: 0.28, emissive: 0.0, factionMask: 0.0 },
  rust: { color: PALETTE.metal.rust, specHatch: 0.45, emissive: 0.0, factionMask: 0.0 },
  recess: { color: PALETTE.ink, specHatch: 0.15, emissive: 0.0, factionMask: 0.0 },
  faction1: { color: PALETTE.factions.ironbloom.primary, specHatch: 0.62, emissive: 0.0, factionMask: 1.0 },
  faction2: { color: PALETTE.factions.ironbloom.secondary, specHatch: 0.58, emissive: 0.0, factionMask: 2.0 },
  factionAccent: { color: PALETTE.factions.ironbloom.accent, specHatch: 0.4, emissive: 0.0, factionMask: 3.0 },
  cyanGlow: { color: PALETTE.vitrix.voltaicMid, specHatch: 0.8, emissive: 1.45, factionMask: 0.0 },
  cyanSoft: { color: PALETTE.vitrix.voltaicDeep, specHatch: 0.65, emissive: 0.95, factionMask: 0.0 },
  greenGlow: { color: PALETTE.vitrix.viridianMid, specHatch: 0.75, emissive: 1.15, factionMask: 0.0 },
  amberGlow: { color: PALETTE.fx.explosionCore, specHatch: 0.6, emissive: 1.4, factionMask: 0.0 },
  orangeGlow: { color: PALETTE.fx.explosionOrange, specHatch: 0.55, emissive: 1.45, factionMask: 0.0 },
  goldMetal: { color: PALETTE.fx.gold, specHatch: 0.84, emissive: 0.12, factionMask: 0.0 },
  neonRed: { color: PALETTE.fx.attackRed, specHatch: 0.5, emissive: 1.4, factionMask: 0.0 },
  foliageSun: { color: PALETTE.foliage.sunlit, specHatch: 0.0, emissive: 0.0, factionMask: 0.0 },
  foliageOlive: { color: PALETTE.foliage.olive, specHatch: 0.0, emissive: 0.0, factionMask: 0.0 },
  foliageMid: { color: PALETTE.foliage.mid, specHatch: 0.0, emissive: 0.0, factionMask: 0.0 },
  foliageDeep: { color: PALETTE.foliage.deep, specHatch: 0.0, emissive: 0.0, factionMask: 0.0 },
  bark: { color: PALETTE.terrain.cliff, specHatch: 0.0, emissive: 0.0, factionMask: 0.0 },
};

const FM: Record<string, MaterialDef> = {
  // Aurelia corporate pearl-white / gold / orbital navy / cyan
  aureliaWhite: { color: hexToRgb('#e8eff7'), specHatch: 0.58, emissive: 0.0, factionMask: 0.0 },
  aureliaPearl: { color: hexToRgb('#cfdbe8'), specHatch: 0.64, emissive: 0.0, factionMask: 0.0 },
  aureliaNavy: { color: hexToRgb('#1a2c47'), specHatch: 0.76, emissive: 0.0, factionMask: 0.0 },
  aureliaGold: { color: hexToRgb('#f2c144'), specHatch: 0.86, emissive: 0.1, factionMask: 0.0 },
  aureliaGlow: { color: hexToRgb('#38e8ff'), specHatch: 0.85, emissive: 1.48, factionMask: 0.0 },
  // Rustborn scrapyard rust-orange / burnt iron / diesel soot / amber
  rustPlate: { color: hexToRgb('#b8522a'), specHatch: 0.42, emissive: 0.0, factionMask: 0.0 },
  rustDark: { color: hexToRgb('#382721'), specHatch: 0.48, emissive: 0.0, factionMask: 0.0 },
  scrapIron: { color: hexToRgb('#59504a'), specHatch: 0.62, emissive: 0.0, factionMask: 0.0 },
  rustAmber: { color: hexToRgb('#f2a92c'), specHatch: 0.52, emissive: 0.0, factionMask: 0.0 },
  dieselGlow: { color: hexToRgb('#ff8533'), specHatch: 0.6, emissive: 1.42, factionMask: 0.0 },
  // Core 3 faction accents for Wave 2 shared buildings/units
  ironDark: { color: [0.2, 0.22, 0.26], specHatch: 0.72, emissive: 0.0, factionMask: 0.0 },
  furnaceGlow: { color: [1.0, 0.5, 0.12], specHatch: 0.55, emissive: 1.45, factionMask: 0.0 },
  obsidian: { color: [0.11, 0.13, 0.18], specHatch: 0.82, emissive: 0.0, factionMask: 0.0 },
  chromeWhite: { color: [0.84, 0.88, 0.93], specHatch: 0.65, emissive: 0.0, factionMask: 0.0 },
  holoCyan: { color: [0.18, 0.94, 1.0], specHatch: 0.85, emissive: 1.48, factionMask: 0.0 },
  carapace: { color: [0.17, 0.11, 0.23], specHatch: 0.65, emissive: 0.0, factionMask: 0.0 },
  chitinPlate: { color: [0.29, 0.19, 0.39], specHatch: 0.58, emissive: 0.0, factionMask: 0.0 },
  bioBone: { color: [0.56, 0.5, 0.6], specHatch: 0.32, emissive: 0.0, factionMask: 0.0 },
  orchidGlow: { color: [0.78, 0.26, 1.0], specHatch: 0.72, emissive: 1.38, factionMask: 0.0 },
  acidGlow: { color: [0.62, 1.0, 0.22], specHatch: 0.68, emissive: 1.32, factionMask: 0.0 },
};

interface FactionTheme {
  base: MaterialDef;
  trim: MaterialDef;
  accent: MaterialDef;
  secondary: MaterialDef;
  glow: MaterialDef;
  padBorder: MaterialDef;
  padInner: MaterialDef;
}

const FACTION_THEMES: Record<string, FactionTheme> = {
  ironbloom: {
    base: FM.ironDark,
    trim: M.steel,
    accent: M.faction1,
    secondary: M.faction2,
    glow: FM.furnaceGlow,
    padBorder: FM.ironDark,
    padInner: M.concrete,
  },
  glassbone: {
    base: FM.obsidian,
    trim: FM.chromeWhite,
    accent: M.faction1,
    secondary: M.faction2,
    glow: FM.holoCyan,
    padBorder: FM.obsidian,
    padInner: M.gunmetal,
  },
  chitin: {
    base: FM.carapace,
    trim: FM.bioBone,
    accent: FM.chitinPlate,
    secondary: M.faction2,
    glow: FM.acidGlow,
    padBorder: FM.carapace,
    padInner: FM.chitinPlate,
  },
  aurelia: {
    base: FM.aureliaWhite,
    trim: FM.aureliaNavy,
    accent: M.faction1,
    secondary: FM.aureliaGold,
    glow: FM.aureliaGlow,
    padBorder: FM.aureliaNavy,
    padInner: FM.aureliaPearl,
  },
  rustborn: {
    base: FM.scrapIron,
    trim: FM.rustDark,
    accent: M.faction1,
    secondary: FM.rustAmber,
    glow: FM.dieselGlow,
    padBorder: FM.rustDark,
    padInner: M.asphalt,
  },
};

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
    if (!part || !part.mesh || !part.mesh.bounds) continue;
    const pv = part.pivot || [0, 0, 0];
    const ppv = part.parent && parts[part.parent] ? parts[part.parent].pivot || [0, 0, 0] : [0, 0, 0];
    const ox = pv[0] + ppv[0];
    const oy = pv[1] + ppv[1];
    const oz = pv[2] + ppv[2];
    const b = part.mesh.bounds;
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

function makePart(
  builder: MeshBuilder,
  pivot: Vec3Tuple = [0, 0, 0],
  parent: string | null = null,
  material: MaterialDef = M.faction1
): ModelPart<CpuMesh> {
  const mesh: CpuMesh = builder.build();
  mesh.bounds = computeMeshBounds(mesh);
  return { mesh, pivot, parent, material };
}

function makeModel(
  id: string,
  parts: Record<string, ModelPart<CpuMesh>>,
  extra: Record<string, unknown> & { scale?: number } = {}
): ModelDef<CpuMesh> {
  return {
    id,
    parts,
    mesh: parts.body ? parts.body.mesh : null,
    scale: extra.scale ?? 1,
    bounds: computeModelBounds(parts),
    ...extra,
  };
}

function addHoloRing(
  mb: MeshBuilder,
  radius: number,
  segs: number,
  thickness: number,
  height: number,
  mat: MaterialDef,
  yOff = 0
): void {
  const segLen = ((2 * Math.PI * radius) / segs) * 0.8;
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    mb.addBox(Math.cos(a) * radius, yOff, Math.sin(a) * radius, segLen, height, thickness, {
      ...mat,
      rot: [0, -a + Math.PI * 0.5, 0],
    });
  }
}

function addHazardStrip(
  mb: MeshBuilder,
  cx: number,
  cy: number,
  cz: number,
  len: number,
  h: number,
  thick: number,
  segs = 4,
  axis: 'x' | 'z' = 'x'
): void {
  const segLen = len / segs;
  const start = -len * 0.5 + segLen * 0.5;
  for (let i = 0; i < segs; i++) {
    const mat = i % 2 === 0 ? M.faction2 : M.recess;
    const off = start + i * segLen;
    if (axis === 'x') mb.addBox(cx + off, cy, cz, segLen, h, thick, mat);
    else mb.addBox(cx, cy, cz + off, thick, h, segLen, mat);
  }
}

function addWheel(
  mb: MeshBuilder,
  cx: number,
  cy: number,
  cz: number,
  r: number,
  w: number,
  rimMat: MaterialDef = M.steel
): void {
  mb.addCylinder(cx, cy, cz, r, r, w, 6, { ...M.recess, axis: 'x' });
  mb.addCylinder(cx, cy, cz, r * 0.55, r * 0.55, w * 1.08, 4, { ...rimMat, axis: 'x' });
}

function addTrackPod(
  mb: MeshBuilder,
  cx: number,
  cy: number,
  cz: number,
  len: number,
  h: number,
  w: number,
  fenderMat: MaterialDef | null = M.faction1,
  trimMat: MaterialDef = M.steel
): void {
  const r = h * 0.44;
  const inner = Math.max(0.18, len - r * 1.9);
  mb.addBox(cx, cy, cz, w * 0.92, h * 0.82, inner + r * 0.9, M.recess);
  mb.addCylinder(cx, cy + h * 0.02, cz + inner * 0.5, r, r, w * 0.96, 6, { ...trimMat, axis: 'x' });
  mb.addCylinder(cx, cy + h * 0.02, cz - inner * 0.5, r, r, w * 0.96, 6, { ...trimMat, axis: 'x' });
  mb.addBox(cx, cy - h * 0.14, cz, w * 1.02, h * 0.28, inner * 0.78, M.gunmetal);
  if (fenderMat) {
    mb.addBox(cx, cy + h * 0.44, cz, w * 1.08, h * 0.18, len * 0.94, fenderMat);
  }
}

function addHoverSkirt(
  mb: MeshBuilder,
  cx: number,
  cy: number,
  cz: number,
  w: number,
  h: number,
  d: number,
  hullMat: MaterialDef,
  glowMat: MaterialDef
): void {
  mb.addBeveledBox(cx, cy + h * 0.1, cz, w, h * 0.72, d, 0.06, hullMat);
  mb.addBox(cx, cy - h * 0.32, cz, w * 0.82, h * 0.24, d * 0.86, glowMat);
}

function addPad(mb: MeshBuilder, wTiles: number, hTiles: number, factionId: string): number {
  const w = wTiles * TILE_SIZE - 0.16;
  const d = hTiles * TILE_SIZE - 0.16;
  if (factionId === 'aurelia') {
    mb.addBeveledBox(0, PAD_H * 0.5, 0, w, PAD_H, d, 0.08, FM.aureliaNavy);
    mb.addBeveledBox(0, PAD_H + 0.02, 0, w - 0.24, 0.04, d - 0.24, 0.03, FM.aureliaWhite);
    const hx = w * 0.5 - 0.15;
    const hz = d * 0.5 - 0.15;
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        mb.addBox(sx * hx, PAD_H + 0.03, sz * hz, 0.2, 0.05, 0.2, FM.aureliaGold);
      }
    }
    return PAD_H + 0.04;
  }
  if (factionId === 'rustborn') {
    mb.addBeveledBox(0, PAD_H * 0.5, 0, w, PAD_H, d, 0.05, FM.rustDark);
    mb.addBox(0, PAD_H + 0.02, 0, w - 0.22, 0.04, d - 0.22, M.asphalt);
    const hx = w * 0.5 - 0.16;
    const hz = d * 0.5 - 0.16;
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        mb.addBox(sx * hx, PAD_H + 0.07, sz * hz, 0.24, 0.12, 0.24, FM.rustPlate);
      }
    }
    addHazardStrip(mb, 0, PAD_H + 0.025, d * 0.5 - 0.12, Math.min(1.4, w * 0.48), 0.04, 0.1, 4, 'x');
    return PAD_H + 0.04;
  }
  const t = FACTION_THEMES[factionId] || FACTION_THEMES.ironbloom;
  mb.addBeveledBox(0, PAD_H * 0.5, 0, w, PAD_H, d, 0.06, t.padBorder);
  mb.addBox(0, PAD_H + 0.02, 0, w - 0.24, 0.04, d - 0.24, t.padInner);
  return PAD_H + 0.04;
}

function addFactionConnParts(y0: number, wallHeight: number, factionId: string): Record<string, ModelPart<CpuMesh>> {
  const t = FACTION_THEMES[factionId];
  const dirs: Array<[string, number, number, boolean]> = [
    ['connN', 0, -0.72, false],
    ['connE', 0.72, 0, true],
    ['connS', 0, 0.72, false],
    ['connW', -0.72, 0, true],
  ];
  const out: Record<string, ModelPart<CpuMesh>> = {};
  for (const [key, cx, cz, alongX] of dirs) {
    const mb = new MeshBuilder();
    const wMain = alongX ? 0.66 : 0.7;
    const dMain = alongX ? 0.7 : 0.66;
    mb.addBeveledBox(cx, y0 + 0.14, cz, alongX ? 0.68 : 0.88, 0.26, alongX ? 0.88 : 0.68, 0.04, t.trim);
    mb.addBox(cx, y0 + wallHeight * 0.5 + 0.1, cz, wMain, wallHeight, dMain, t.base);
    mb.addBox(cx, y0 + wallHeight + 0.16, cz, alongX ? 0.68 : 0.78, 0.12, alongX ? 0.78 : 0.68, t.secondary);
    mb.addBox(cx, y0 + 0.36, cz, alongX ? 0.64 : 0.76, 0.08, alongX ? 0.76 : 0.64, t.accent);
    out[key] = makePart(mb, [0, 0, 0], null, t.base);
  }
  return out;
}

/* ============================================================================
 * 1. WAVE 2 SHARED BUILDINGS (5 NEW BUILDINGS x 5 FACTIONS)
 * ==========================================================================*/

function buildWave2BuildingForFaction(id: string, factionId: string): ModelDef<CpuMesh> {
  const t = FACTION_THEMES[factionId];
  const isAurelia = factionId === 'aurelia';
  const isRustborn = factionId === 'rustborn';
  const isChitin = factionId === 'chitin';
  const isGlass = factionId === 'glassbone';

  if (id === 'geotap') {
    const body = new MeshBuilder();
    const y0 = addPad(body, 2, 2, factionId);
    // Geothermal borehole well collar & heat-exchanger piers
    body.addPrism(0, y0 + 0.24, 0, isChitin ? 7 : 8, 1.25, 1.48, 0.48, t.trim);
    body.addCylinder(0, y0 + 0.54, 0, 0.62, 0.72, 0.44, 10, t.glow);
    if (isAurelia) {
      // Sleek 4-arch white orbital siphon cradle
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
        const ca = Math.cos(a),
          sa = Math.sin(a);
        body.addBox(ca * 1.15, y0 + 1.18, sa * 1.15, 0.34, 1.85, 0.34, FM.aureliaWhite);
        body.addBox(ca * 0.85, y0 + 1.98, sa * 0.85, 0.52, 0.18, 0.24, { ...FM.aureliaGold, rot: [0, -a, 0] });
      }
      body.addCylinder(0, y0 + 1.56, 0, 0.44, 0.58, 1.15, 10, M.faction1);
    } else if (isRustborn) {
      // Heavy derrick truss & diesel boiler drum
      for (const sx of [-1.05, 1.05]) {
        for (const sz of [-1.05, 1.05]) {
          body.addPipe(
            [
              [sx, y0 + 0.1, sz],
              [sx * 0.45, y0 + 2.35, sz * 0.45],
            ],
            0.08,
            6,
            FM.rustPlate
          );
        }
      }
      body.addBeveledBox(-0.92, y0 + 0.82, 0.65, 0.74, 0.88, 1.15, 0.06, M.faction1);
      body.addCylinder(-1.12, y0 + 1.68, 0.88, 0.11, 0.16, 1.1, 7, FM.rustDark);
      body.addBox(0, y0 + 2.35, 0, 1.18, 0.26, 1.18, FM.rustAmber);
    } else if (isChitin) {
      // Bio-thermal carapace chimney & pulsating acid sacs
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        body.addPrism(Math.cos(a) * 1.05, y0 + 1.05, Math.sin(a) * 1.05, 5, 0.16, 0.34, 1.75, {
          ...FM.carapace,
          rot: [Math.sin(a) * 0.22, -a, -Math.cos(a) * 0.22],
        });
      }
      body.addCrystalCluster(0, y0 + 1.1, 0, 5, 0.42, 0.95, { seed: 411, emissive: 1.4 });
    } else if (isGlass) {
      // Stealth triangular heatsink vanes
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2;
        body.addBox(Math.cos(a) * 1.05, y0 + 1.24, Math.sin(a) * 1.05, 0.24, 1.92, 0.82, {
          ...FM.obsidian,
          rot: [0, -a, 0.24],
        });
        body.addBox(Math.cos(a) * 1.15, y0 + 1.12, Math.sin(a) * 1.15, 0.08, 1.35, 0.22, {
          ...M.faction1,
          rot: [0, -a, 0.24],
        });
      }
    } else {
      // Ironbloom heavy blast-furnace pressure dome
      body.addCylinder(0, y0 + 1.05, 0, 0.86, 1.08, 1.25, 8, M.gunmetal);
      body.addCylinder(-1.12, y0 + 1.56, -0.82, 0.18, 0.24, 1.85, 8, M.steel);
      body.addCylinder(1.12, y0 + 1.56, -0.82, 0.18, 0.24, 1.85, 8, M.steel);
      body.addBeveledBox(0, y0 + 1.82, 0, 1.45, 0.28, 1.45, 0.06, M.faction1);
    }

    const turbine = new MeshBuilder();
    turbine.addCylinder(0, 0, 0, 0.26, 0.26, 0.22, 8, t.secondary);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      turbine.addBox(Math.cos(a) * 0.56, 0, Math.sin(a) * 0.56, 0.52, 0.08, 0.18, {
        ...t.accent,
        rot: [0.38, -a, 0],
      });
    }
    const ring = new MeshBuilder();
    addHoloRing(ring, 0.88, 10, 0.1, 0.1, t.glow, 0);

    return makeModel(
      'geotap',
      {
        body: makePart(body, [0, 0, 0], null, t.base),
        turbine: makePart(turbine, [0, y0 + 1.32, 0], null, t.secondary),
        ring: makePart(ring, [0, y0 + 2.08, 0], null, t.glow),
      },
      { w: 2, h: 2, faction: factionId }
    );
  }

  if (id === 'sleeper') {
    const body = new MeshBuilder();
    const y0 = addPad(body, 1, 1, factionId);
    // Low-profile camouflaged subterranean hatch collar
    body.addPrism(0, y0 + 0.16, 0, 8, 0.68, 0.86, 0.32, t.trim);
    for (const sx of [-0.52, 0.52]) {
      body.addBox(sx, y0 + 0.3, 0, 0.3, 0.1, 1.18, { ...t.base, rot: [0, 0, -sx * 0.45] });
    }
    if (isRustborn) {
      // Scrap-plate camouflage hood slats
      body.addBox(0, y0 + 0.26, -0.58, 1.05, 0.16, 0.22, FM.rustPlate);
    } else if (isChitin) {
      body.addPrism(0, y0 + 0.22, 0, 6, 0.54, 0.72, 0.2, FM.carapace);
    }

    const turret = new MeshBuilder();
    turret.addPrism(0, 0.18, -0.04, 6, 0.36, 0.48, 0.36, t.accent);
    turret.addBox(0, 0.32, -0.18, 0.28, 0.12, 0.22, t.glow);

    const barrel = new MeshBuilder();
    barrel.addBox(-0.12, 0, 0.38, 0.09, 0.11, 0.76, t.trim);
    barrel.addBox(0.12, 0, 0.38, 0.09, 0.11, 0.76, t.trim);
    barrel.addBox(0, 0, 0.44, 0.07, 0.06, 0.64, t.glow);

    return makeModel(
      'sleeper',
      {
        body: makePart(body, [0, 0, 0], null, t.base),
        turret: makePart(turret, [0, y0 + 0.34, 0], null, t.accent),
        barrel: makePart(barrel, [0, 0.16, 0.24], 'turret', t.trim),
      },
      { w: 1, h: 1, faction: factionId }
    );
  }

  if (id === 'relay_pylon') {
    const body = new MeshBuilder();
    const y0 = addPad(body, 1, 1, factionId);
    body.addPrism(0, y0 + 0.22, 0, isChitin ? 7 : 6, 0.44, 0.64, 0.44, t.trim);
    if (isAurelia) {
      body.addCylinder(0, y0 + 1.28, 0, 0.14, 0.28, 1.85, 8, FM.aureliaWhite);
      body.addCylinder(0, y0 + 2.28, 0, 0.06, 0.1, 0.65, 6, FM.aureliaGold);
    } else if (isRustborn) {
      body.addPipe(
        [
          [-0.35, y0 + 0.3, -0.35],
          [0, y0 + 2.15, 0],
        ],
        0.07,
        5,
        FM.rustPlate
      );
      body.addPipe(
        [
          [0.35, y0 + 0.3, 0.35],
          [0, y0 + 2.15, 0],
        ],
        0.07,
        5,
        FM.scrapIron
      );
      body.addBox(0, y0 + 1.65, 0, 0.78, 0.12, 0.24, FM.rustAmber);
    } else {
      body.addPrism(0, y0 + 1.24, 0, isChitin ? 5 : 4, 0.16, 0.34, 1.75, t.base);
      body.addBox(0, y0 + 1.48, 0, 0.56, 0.14, 0.56, t.accent);
    }
    const ring = new MeshBuilder();
    addHoloRing(ring, 0.48, 8, 0.07, 0.09, t.glow, 0);
    const beacon = new MeshBuilder();
    beacon.addPrism(0, 0.12, 0, 6, 0.08, 0.18, 0.28, t.glow);

    return makeModel(
      'relay_pylon',
      {
        body: makePart(body, [0, 0, 0], null, t.base),
        ring: makePart(ring, [0, y0 + 1.82, 0], null, t.glow),
        beacon: makePart(beacon, [0, y0 + 2.48, 0], null, t.glow),
      },
      { w: 1, h: 1, faction: factionId }
    );
  }

  if (id === 'aegis_dome') {
    const body = new MeshBuilder();
    const y0 = addPad(body, 2, 2, factionId);
    // Hexagonal projector pedestal + 6 tilted emitter fins
    body.addPrism(0, y0 + 0.32, 0, 6, 1.18, 1.42, 0.64, t.trim);
    body.addPrism(0, y0 + 0.72, 0, 6, 0.86, 1.08, 0.32, t.base);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const ca = Math.cos(a),
        sa = Math.sin(a);
      body.addBox(ca * 1.12, y0 + 0.92, sa * 1.12, 0.24, 1.05, 0.36, {
        ...t.accent,
        rot: [0.32, -a + Math.PI * 0.5, 0],
      });
      body.addBox(ca * 0.96, y0 + 1.18, sa * 0.96, 0.1, 0.62, 0.12, {
        ...t.glow,
        rot: [0.32, -a + Math.PI * 0.5, 0],
      });
    }
    const ring = new MeshBuilder();
    addHoloRing(ring, 1.04, 12, 0.11, 0.14, t.glow, 0);
    addHoloRing(ring, 0.68, 8, 0.08, 0.1, t.secondary, 0.36);

    const crystal = new MeshBuilder();
    crystal.addPrism(0, 0.24, 0, 6, 0.32, 0.12, 0.48, t.glow);
    crystal.addPrism(0, 0.64, 0, 6, 0.04, 0.32, 0.36, t.glow);

    return makeModel(
      'aegis_dome',
      {
        body: makePart(body, [0, 0, 0], null, t.base),
        ring: makePart(ring, [0, y0 + 1.56, 0], null, t.glow),
        crystal: makePart(crystal, [0, y0 + 1.24, 0], null, t.glow),
      },
      { w: 2, h: 2, faction: factionId }
    );
  }

  // wonder (3x3)
  const body = new MeshBuilder();
  const y0 = addPad(body, 3, 3, factionId);
  // Stepped monumental plaza
  body.addPrism(0, y0 + 0.32, 0, 8, 2.15, 2.55, 0.64, t.trim);
  body.addPrism(0, y0 + 0.82, 0, 8, 1.55, 1.95, 0.56, t.base);
  // 4 soaring buttress wings
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
    const ca = Math.cos(a),
      sa = Math.sin(a);
    body.addBox(ca * 1.48, y0 + 2.15, sa * 1.48, 0.46, 3.2, 0.64, {
      ...t.accent,
      rot: [0.2, -a + Math.PI * 0.5, 0],
    });
    body.addBox(ca * 1.32, y0 + 2.4, sa * 1.32, 0.18, 2.6, 0.14, {
      ...t.secondary,
      rot: [0.2, -a + Math.PI * 0.5, 0],
    });
  }
  // Central monument obelisk shaft
  body.addPrism(0, y0 + 2.55, 0, isChitin ? 6 : 4, 0.48, 0.96, 3.1, t.base);
  body.addPrism(0, y0 + 4.35, 0, isChitin ? 6 : 4, 0.08, 0.48, 0.9, t.secondary);

  const ring = new MeshBuilder();
  addHoloRing(ring, 1.28, 12, 0.12, 0.14, t.glow, 0);
  addHoloRing(ring, 0.92, 10, 0.1, 0.12, t.secondary, 0.55);

  const crystal = new MeshBuilder();
  crystal.addCrystalCluster(0, 0, 0, 5, 0.38, 1.05, {
    seed: 919 + factionId.length * 17,
    emissive: 1.55,
  });

  return makeModel(
    'wonder',
    {
      body: makePart(body, [0, 0, 0], null, t.base),
      ring: makePart(ring, [0, y0 + 3.45, 0], null, t.glow),
      crystal: makePart(crystal, [0, y0 + 4.75, 0], null, t.glow),
    },
    { w: 3, h: 3, faction: factionId }
  );
}

/* ============================================================================
 * 2. FULL BUILDING SETS FOR AURELIA & RUSTBORN (21 CORE + 5 WAVE 2)
 * ==========================================================================*/

function buildAureliaCoreBuilding(id: string): ModelDef<CpuMesh> {
  if (id === 'yard') {
    const body = new MeshBuilder();
    const y0 = addPad(body, 3, 3, 'aurelia');
    // Sleek asymmetrical white/gold corporate atrium citadel
    body.addPrism(-0.85, y0 + 0.72, 0, 6, 1.42, 1.75, 1.44, FM.aureliaWhite);
    body.addBox(-0.85, y0 + 1.5, 0, 2.25, 0.18, 2.25, FM.aureliaGold);
    body.addBox(-0.85, y0 + 0.92, 1.48, 1.35, 0.22, 0.14, FM.aureliaGlow);
    body.addBox(-0.85, y0 + 0.4, 1.52, 0.95, 0.68, 0.16, FM.aureliaNavy);
    // Right orbital fabrication bay with sleek cantilevered gold crane arch
    body.addBox(1.25, y0 + 0.22, 0, 1.75, 0.42, 2.95, FM.aureliaPearl);
    body.addBox(1.55, y0 + 1.45, -1.35, 0.42, 2.65, 0.42, FM.aureliaNavy);
    body.addBox(1.55, y0 + 1.45, 1.35, 0.42, 2.65, 0.42, FM.aureliaNavy);
    body.addBox(1.45, y0 + 2.82, 0, 0.56, 0.26, 3.25, FM.aureliaWhite);
    body.addBox(1.45, y0 + 2.96, 0, 0.32, 0.1, 3.05, FM.aureliaGold);

    const radar = new MeshBuilder();
    radar.addCylinder(0, 0.18, 0, 0.14, 0.22, 0.36, 8, FM.aureliaNavy);
    radar.addPrism(0, 0.54, 0.08, 8, 0.56, 0.16, 0.18, { ...FM.aureliaWhite, rot: [0.88, 0, 0] });
    radar.addBox(0, 0.66, 0.24, 0.12, 0.12, 0.16, FM.aureliaGlow);

    const crane = new MeshBuilder();
    crane.addBox(0, 0.22, 0, 0.64, 0.22, 0.56, FM.aureliaGold);
    crane.addCylinder(0, -0.34, 0, 0.04, 0.04, 1.05, 6, FM.aureliaGlow);
    crane.addBox(0, -0.9, 0, 0.3, 0.18, 0.3, M.faction1);

    return makeModel(
      'yard',
      {
        body: makePart(body, [0, 0, 0], null, FM.aureliaWhite),
        radar: makePart(radar, [-0.85, y0 + 1.6, -0.1], null, FM.aureliaWhite),
        crane: makePart(crane, [1.45, y0 + 2.68, 0], null, FM.aureliaGold),
      },
      { w: 3, h: 3, faction: 'aurelia' }
    );
  }

  if (id === 'power') {
    const body = new MeshBuilder();
    const y0 = addPad(body, 2, 2, 'aurelia');
    body.addPrism(0, y0 + 0.32, 0, 8, 1.15, 1.45, 0.64, FM.aureliaNavy);
    body.addCylinder(0, y0 + 1.18, 0, 0.32, 0.42, 1.56, 10, FM.aureliaGlow);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
      body.addBox(Math.cos(a) * 1.05, y0 + 1.08, Math.sin(a) * 1.05, 0.4, 1.62, 0.18, {
        ...FM.aureliaWhite,
        rot: [0.24, -a + Math.PI * 0.5, 0],
      });
      body.addBox(Math.cos(a) * 1.14, y0 + 1.12, Math.sin(a) * 1.14, 0.18, 1.25, 0.08, {
        ...FM.aureliaGold,
        rot: [0.24, -a + Math.PI * 0.5, 0],
      });
    }
    const ring = new MeshBuilder();
    addHoloRing(ring, 0.86, 12, 0.1, 0.12, FM.aureliaGlow, 0);
    addHoloRing(ring, 0.62, 8, 0.08, 0.08, FM.aureliaGold, 0.24);
    return makeModel(
      'power',
      {
        body: makePart(body, [0, 0, 0], null, FM.aureliaWhite),
        ring: makePart(ring, [0, y0 + 1.72, 0], null, FM.aureliaGlow),
      },
      { w: 2, h: 2, faction: 'aurelia' }
    );
  }

  if (id === 'refinery') {
    const body = new MeshBuilder();
    const y0 = addPad(body, 3, 2, 'aurelia');
    body.addBeveledBox(-0.92, y0 + 0.68, -0.05, 2.75, 1.32, 2.55, 0.12, FM.aureliaWhite);
    body.addBox(-0.92, y0 + 1.4, -0.05, 2.35, 0.18, 2.15, FM.aureliaGold);
    body.addBox(-0.92, y0 + 0.78, 1.24, 1.85, 0.24, 0.12, FM.aureliaGlow);
    // Right harvester docking bay + anchored cantilevered assay deck
    body.addBox(1.42, y0 + 0.06, 0.56, 1.62, 0.1, 2.25, FM.aureliaNavy);
    body.addBox(1.42, y0 + 0.12, 0.56, 0.28, 0.04, 1.95, FM.aureliaGlow);
    // Support pylons anchoring the assay bridge to the pad & joining the main hall
    for (const pz of [-0.82, -0.22]) {
      body.addBox(1.94, y0 + 0.66, pz, 0.24, 1.32, 0.22, FM.aureliaNavy);
      body.addBox(1.94, y0 + 0.1, pz, 0.32, 0.16, 0.3, FM.aureliaGold);
    }
    body.addBox(1.28, y0 + 1.42, -0.52, 2.08, 0.24, 0.94, FM.aureliaWhite);
    body.addPrism(1.42, y0 + 2.02, -0.52, 6, 0.28, 0.38, 0.96, M.greenGlow);
    // Sleek rear-left condenser exhaust flue with gold rim collar
    body.addCylinder(-1.76, y0 + 1.92, -0.78, 0.13, 0.18, 1.06, 8, FM.aureliaNavy);
    body.addCylinder(-1.76, y0 + 2.38, -0.78, 0.16, 0.16, 0.1, 8, FM.aureliaGold);

    const beacon = new MeshBuilder();
    beacon.addPrism(0, 0.2, 0, 6, 0.06, 0.2, 0.42, FM.aureliaGlow);
    return makeModel(
      'refinery',
      {
        body: makePart(body, [0, 0, 0], null, FM.aureliaWhite),
        beacon: makePart(beacon, [-1.52, y0 + 1.56, -0.52], null, FM.aureliaGlow),
      },
      { w: 3, h: 2, faction: 'aurelia', smokeAnchors: [[-1.76, y0 + 2.44, -0.78]] }
    );
  }

  if (id === 'silo' || id === 'alloysilo') {
    const isAlloy = id === 'alloysilo';
    const body = new MeshBuilder();
    const y0 = addPad(body, 2, 2, 'aurelia');
    const cargo = isAlloy ? null : new MeshBuilder();
    for (const [tx, tz] of [
      [-0.76, -0.76],
      [0.76, -0.76],
      [-0.76, 0.76],
      [0.76, 0.76],
    ]) {
      body.addCylinder(tx, y0 + 0.22, tz, 0.54, 0.58, 0.42, 8, FM.aureliaNavy);
      body.addCylinder(tx, y0 + 1.58, tz, 0.42, 0.54, 0.28, 8, isAlloy ? FM.aureliaGold : FM.aureliaWhite);
      if (isAlloy) {
        body.addCylinder(tx, y0 + 0.92, tz, 0.38, 0.38, 1.05, 8, FM.aureliaPearl);
      } else if (cargo) {
        cargo.addCylinder(tx, 0.55, tz, 0.36, 0.36, 1.1, 8, FM.aureliaGlow);
      }
    }
    body.addBox(0, y0 + 0.92, 0, 1.65, 0.16, 0.24, FM.aureliaGold);
    body.addBox(0, y0 + 0.92, 0, 0.24, 0.16, 1.65, FM.aureliaGold);
    const parts: Record<string, ModelPart<CpuMesh>> = { body: makePart(body, [0, 0, 0], null, FM.aureliaWhite) };
    if (cargo) parts.cargo = makePart(cargo, [0, y0 + 0.24, 0], null, FM.aureliaGlow);
    return makeModel(id, parts, { w: 2, h: 2, faction: 'aurelia' });
  }

  if (id === 'extractor') {
    const body = new MeshBuilder();
    const y0 = addPad(body, 2, 2, 'aurelia');
    body.addPrism(0, y0 + 0.42, 0, 6, 1.18, 1.48, 0.84, FM.aureliaWhite);
    body.addCylinder(0, y0 + 1.24, 0, 0.34, 0.34, 0.86, 8, FM.aureliaGlow);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      body.addBox(Math.cos(a) * 1.05, y0 + 1.15, Math.sin(a) * 1.05, 0.24, 1.45, 0.42, {
        ...FM.aureliaNavy,
        rot: [0.28, -a + Math.PI * 0.5, 0],
      });
    }
    const ring = new MeshBuilder();
    addHoloRing(ring, 0.78, 10, 0.09, 0.1, FM.aureliaGold, 0);
    return makeModel(
      'extractor',
      {
        body: makePart(body, [0, 0, 0], null, FM.aureliaWhite),
        ring: makePart(ring, [0, y0 + 1.68, 0], null, FM.aureliaGold),
      },
      { w: 2, h: 2, faction: 'aurelia' }
    );
  }

  if (id === 'droidbay') {
    const body = new MeshBuilder();
    const y0 = addPad(body, 2, 2, 'aurelia');
    body.addBeveledBox(0, y0 + 0.56, -0.18, 2.55, 1.12, 2.25, 0.12, FM.aureliaWhite);
    body.addBox(0, y0 + 1.16, -0.18, 2.15, 0.14, 1.85, FM.aureliaGold);
    body.addBox(0, y0 + 0.44, 0.98, 1.25, 0.72, 0.18, FM.aureliaNavy);
    body.addBox(0, y0 + 0.84, 0.98, 1.38, 0.12, 0.22, FM.aureliaGlow);
    const beacon = new MeshBuilder();
    beacon.addPrism(0, 0.18, 0, 4, 0.06, 0.18, 0.36, FM.aureliaGlow);
    return makeModel(
      'droidbay',
      {
        body: makePart(body, [0, 0, 0], null, FM.aureliaWhite),
        beacon: makePart(beacon, [0.78, y0 + 1.26, -0.58], null, FM.aureliaGlow),
      },
      { w: 2, h: 2, faction: 'aurelia' }
    );
  }

  if (id === 'factory' || id === 'repairbay') {
    const isRepair = id === 'repairbay';
    const wT = isRepair ? 2 : 3;
    const body = new MeshBuilder();
    const y0 = addPad(body, wT, 2, 'aurelia');
    const spanW = isRepair ? 2.85 : 4.45;
    body.addBeveledBox(-0.45, y0 + 0.62, -0.18, spanW * 0.68, 1.22, 2.35, 0.12, FM.aureliaWhite);
    body.addBox(-0.45, y0 + 1.28, -0.18, spanW * 0.62, 0.16, 2.05, FM.aureliaGold);
    body.addBox(spanW * 0.25, y0 + 0.1, 0.45, 1.45, 0.16, 1.85, FM.aureliaNavy);
    body.addBox(spanW * 0.25, y0 + 0.18, 0.45, 1.1, 0.04, 1.45, FM.aureliaGlow);
    const crane = new MeshBuilder();
    crane.addBox(0, 0.12, 0, 1.35, 0.16, 0.36, FM.aureliaGold);
    crane.addCylinder(0.45, -0.22, 0, 0.05, 0.05, 0.56, 6, FM.aureliaGlow);
    return makeModel(
      id,
      {
        body: makePart(body, [0, 0, 0], null, FM.aureliaWhite),
        crane: makePart(crane, [spanW * 0.18, y0 + 1.56, 0.22], null, FM.aureliaGold),
      },
      { w: wT, h: 2, faction: 'aurelia' }
    );
  }

  if (id === 'radar' || id === 'tech' || id === 'helipad') {
    const body = new MeshBuilder();
    const y0 = addPad(body, 2, 2, 'aurelia');
    if (id === 'radar') {
      body.addPrism(0, y0 + 0.72, 0, 6, 0.92, 1.28, 1.44, FM.aureliaWhite);
      body.addCylinder(0, y0 + 1.88, 0, 0.22, 0.34, 0.96, 8, FM.aureliaNavy);
      const radar = new MeshBuilder();
      radar.addPrism(0, 0.38, 0.14, 8, 0.72, 0.14, 0.24, { ...FM.aureliaWhite, rot: [0.9, 0, 0] });
      radar.addCylinder(0, 0.56, 0.36, 0.06, 0.06, 0.32, 6, FM.aureliaGlow);
      return makeModel(
        'radar',
        {
          body: makePart(body, [0, 0, 0], null, FM.aureliaWhite),
          radar: makePart(radar, [0, y0 + 2.38, 0], null, FM.aureliaWhite),
        },
        { w: 2, h: 2, faction: 'aurelia' }
      );
    }
    if (id === 'tech') {
      body.addPrism(0, y0 + 0.64, 0, 8, 1.18, 1.48, 1.28, FM.aureliaWhite);
      body.addCylinder(0, y0 + 1.72, 0, 0.38, 0.52, 1.12, 8, FM.aureliaNavy);
      body.addCylinder(0, y0 + 2.38, 0, 0.22, 0.22, 0.78, 8, FM.aureliaGlow);
      const ring = new MeshBuilder();
      addHoloRing(ring, 0.94, 12, 0.1, 0.12, FM.aureliaGold, 0);
      addHoloRing(ring, 0.68, 10, 0.08, 0.1, FM.aureliaGlow, 0.34);
      return makeModel(
        'tech',
        {
          body: makePart(body, [0, 0, 0], null, FM.aureliaWhite),
          ring: makePart(ring, [0, y0 + 2.55, 0], null, FM.aureliaGlow),
        },
        { w: 2, h: 2, faction: 'aurelia' }
      );
    }
    // helipad
    body.addPrism(0, y0 + 0.18, 0, 8, 1.56, 1.72, 0.36, FM.aureliaNavy);
    body.addPrism(0, y0 + 0.4, 0, 8, 1.32, 1.4, 0.12, FM.aureliaWhite);
    addHoloRing(body, 0.96, 8, 0.08, 0.05, FM.aureliaGold, y0 + 0.48);
    body.addBox(-1.18, y0 + 0.88, -1.18, 0.56, 1.25, 0.56, FM.aureliaWhite);
    const beacon = new MeshBuilder();
    beacon.addPrism(0, 0.18, 0, 4, 0.06, 0.16, 0.32, FM.aureliaGlow);
    return makeModel(
      'helipad',
      {
        body: makePart(body, [0, 0, 0], null, FM.aureliaWhite),
        beacon: makePart(beacon, [-1.18, y0 + 1.55, -1.18], null, FM.aureliaGlow),
      },
      { w: 2, h: 2, faction: 'aurelia' }
    );
  }

  if (id === 'launchpad') {
    const body = new MeshBuilder();
    const y0 = addPad(body, 4, 4, 'aurelia');
    body.addPrism(0, y0 + 0.24, 0, 8, 2.35, 2.7, 0.48, FM.aureliaNavy);
    body.addCylinder(0, y0 + 0.5, 0, 1.52, 1.52, 0.09, 12, M.recess);
    body.addPrism(0, y0 + 0.56, 0, 8, 1.66, 1.72, 0.07, FM.aureliaGlow);
    // Pearl-white & gold aero Mechazilla catch pylon (x: 0, z: -2.35)
    body.addBeveledBox(0, y0 + 3.55, -2.35, 1.05, 6.8, 0.96, 0.08, FM.aureliaWhite);
    body.addBox(0, y0 + 3.6, -1.85, 0.28, 6.2, 0.16, FM.aureliaGlow);
    body.addBeveledBox(0, y0 + 7.05, -2.35, 1.18, 0.36, 1.08, 0.06, FM.aureliaGold);
    for (const cz of [1.2, 2.25]) {
      body.addCylinder(2.35, y0 + 0.88, cz, 0.52, 0.52, 1.25, 10, FM.aureliaPearl);
    }

    const catchCarriage = new MeshBuilder();
    catchCarriage.addBeveledBox(0, 0, -0.08, 1.38, 0.48, 0.64, 0.05, FM.aureliaNavy);
    catchCarriage.addBox(0, 0, 0.22, 1.26, 0.18, 0.16, FM.aureliaGold);

    const chopstickL = new MeshBuilder();
    chopstickL.addBeveledBox(0, 0, 1.1, 0.22, 0.3, 2.25, 0.04, FM.aureliaWhite);
    chopstickL.addBox(0.08, 0, 1.15, 0.1, 0.16, 2.0, FM.aureliaGold);

    const chopstickR = new MeshBuilder();
    chopstickR.addBeveledBox(0, 0, 1.1, 0.22, 0.3, 2.25, 0.04, FM.aureliaWhite);
    chopstickR.addBox(-0.08, 0, 1.15, 0.1, 0.16, 2.0, FM.aureliaGold);

    return makeModel(
      'launchpad',
      {
        body: makePart(body, [0, 0, 0], null, FM.aureliaWhite),
        catchCarriage: makePart(catchCarriage, [0, LAUNCHPAD_STACK.carriagePivotY, -2.05], null, FM.aureliaNavy),
        chopstickL: makePart(chopstickL, [-0.58, 0, 0.25], 'catchCarriage', FM.aureliaWhite),
        chopstickR: makePart(chopstickR, [0.58, 0, 0.25], 'catchCarriage', FM.aureliaWhite),
      },
      { w: 4, h: 4, faction: 'aurelia' }
    );
  }

  if (id === 'turret' || id === 'sam') {
    const isSam = id === 'sam';
    const body = new MeshBuilder();
    const y0 = addPad(body, 1, 1, 'aurelia');
    body.addPrism(0, y0 + 0.36, 0, 6, 0.52, 0.68, 0.72, FM.aureliaNavy);
    body.addCylinder(0, y0 + 0.78, 0, 0.44, 0.48, 0.16, 8, FM.aureliaGold);

    const turret = new MeshBuilder();
    turret.addBeveledBox(0, 0.22, -0.04, 0.78, 0.38, 0.88, 0.06, FM.aureliaWhite);
    turret.addBox(0, 0.38, -0.18, 0.44, 0.14, 0.34, FM.aureliaGlow);
    if (isSam) {
      for (const sx of [-0.24, 0.24]) {
        turret.addBox(sx, 0.36, 0.12, 0.24, 0.28, 0.62, { ...FM.aureliaNavy, rot: [-0.28, 0, 0] });
        turret.addBox(sx, 0.44, 0.42, 0.18, 0.18, 0.08, { ...FM.aureliaGold, rot: [-0.28, 0, 0] });
      }
      return makeModel(
        'sam',
        {
          body: makePart(body, [0, 0, 0], null, FM.aureliaWhite),
          turret: makePart(turret, [0, y0 + 0.84, 0], null, FM.aureliaWhite),
        },
        { w: 1, h: 1, faction: 'aurelia' }
      );
    }
    const barrel = new MeshBuilder();
    barrel.addBox(-0.14, 0, 0.4, 0.09, 0.1, 0.82, FM.aureliaNavy);
    barrel.addBox(0.14, 0, 0.4, 0.09, 0.1, 0.82, FM.aureliaNavy);
    barrel.addBox(0, 0, 0.44, 0.07, 0.05, 0.68, FM.aureliaGlow);
    return makeModel(
      'turret',
      {
        body: makePart(body, [0, 0, 0], null, FM.aureliaWhite),
        turret: makePart(turret, [0, y0 + 0.84, 0], null, FM.aureliaWhite),
        barrel: makePart(barrel, [0, 0.22, 0.28], 'turret', FM.aureliaNavy),
      },
      { w: 1, h: 1, faction: 'aurelia' }
    );
  }

  if (id === 'hive' || id === 'emptower') {
    const body = new MeshBuilder();
    const y0 = addPad(body, 2, 2, 'aurelia');
    if (id === 'hive') {
      body.addPrism(0, y0 + 0.44, 0, 6, 1.12, 1.38, 0.88, FM.aureliaWhite);
      body.addPrism(0, y0 + 0.94, 0, 6, 0.88, 1.04, 0.18, FM.aureliaGold);
      const turret = new MeshBuilder();
      turret.addPrism(0, 0.34, 0, 6, 0.64, 0.78, 0.64, FM.aureliaNavy);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        turret.addCylinder(Math.cos(a) * 0.44, 0.68, Math.sin(a) * 0.44, 0.11, 0.11, 0.18, 6, FM.aureliaGlow);
      }
      return makeModel(
        'hive',
        {
          body: makePart(body, [0, 0, 0], null, FM.aureliaWhite),
          turret: makePart(turret, [0, y0 + 1.02, 0], null, FM.aureliaNavy),
        },
        { w: 2, h: 2, faction: 'aurelia' }
      );
    }
    body.addPrism(0, y0 + 0.36, 0, 8, 1.05, 1.34, 0.72, FM.aureliaNavy);
    body.addCylinder(0, y0 + 1.56, 0, 0.22, 0.42, 1.88, 8, FM.aureliaWhite);
    for (const ry of [1.28, 1.82, 2.36]) {
      addHoloRing(body, 0.62 - (ry - 1.2) * 0.12, 10, 0.09, 0.1, FM.aureliaGold, y0 + ry);
    }
    const ring = new MeshBuilder();
    addHoloRing(ring, 0.74, 12, 0.11, 0.12, FM.aureliaGlow, 0);
    return makeModel(
      'emptower',
      {
        body: makePart(body, [0, 0, 0], null, FM.aureliaWhite),
        ring: makePart(ring, [0, y0 + 2.68, 0], null, FM.aureliaGlow),
      },
      { w: 2, h: 2, faction: 'aurelia' }
    );
  }

  if (id === 'obelisk') {
    const body = new MeshBuilder();
    const y0 = addPad(body, 1, 1, 'aurelia');
    body.addPrism(0, y0 + 0.36, 0, 4, 0.56, 0.74, 0.72, FM.aureliaNavy);
    body.addPrism(0, y0 + 1.34, 0, 4, 0.28, 0.52, 1.48, FM.aureliaWhite);
    body.addBox(0, y0 + 1.72, 0, 0.62, 0.16, 0.62, FM.aureliaGold);
    const crystal = new MeshBuilder();
    crystal.addPrism(0, 0.28, 0, 6, 0.18, 0.28, 0.56, FM.aureliaGlow);
    crystal.addPrism(0, 0.68, 0, 6, 0.02, 0.18, 0.34, FM.aureliaGlow);
    return makeModel(
      'obelisk',
      {
        body: makePart(body, [0, 0, 0], null, FM.aureliaWhite),
        crystal: makePart(crystal, [0, y0 + 2.15, 0], null, FM.aureliaGlow),
      },
      { w: 1, h: 1, faction: 'aurelia' }
    );
  }

  if (id === 'artillery') {
    const body = new MeshBuilder();
    const y0 = addPad(body, 2, 2, 'aurelia');
    body.addPrism(0, y0 + 0.38, 0, 6, 1.24, 1.54, 0.76, FM.aureliaWhite);
    body.addPrism(0, y0 + 0.82, 0, 6, 1.26, 1.24, 0.14, FM.aureliaGold);
    const turret = new MeshBuilder();
    turret.addCylinder(0, 0.22, 0, 0.84, 0.92, 0.44, 10, FM.aureliaNavy);
    turret.addBeveledBox(0, 0.64, -0.14, 1.06, 0.68, 1.02, 0.06, FM.aureliaWhite);
    const bRaw = new MeshBuilder();
    bRaw.addBeveledBox(0, 0, 1.24, 0.46, 0.34, 2.42, 0.04, FM.aureliaWhite);
    bRaw.addBox(0, 0.04, 1.28, 0.16, 0.12, 2.38, FM.aureliaGlow);
    const barrel = new MeshBuilder();
    barrel.merge(bRaw, 0, 0, 0, -0.43, 0, 0);
    return makeModel(
      'artillery',
      {
        body: makePart(body, [0, 0, 0], null, FM.aureliaWhite),
        turret: makePart(turret, [0, y0 + 0.88, 0], null, FM.aureliaWhite),
        barrel: makePart(barrel, [0, 0.82, 0.14], 'turret', FM.aureliaNavy),
      },
      { w: 2, h: 2, faction: 'aurelia' }
    );
  }

  if (id === 'superweapon') {
    const body = new MeshBuilder();
    const y0 = addPad(body, 3, 3, 'aurelia');
    body.addPrism(0, y0 + 0.44, 0, 8, 1.95, 2.45, 0.88, FM.aureliaNavy);
    body.addPrism(0, y0 + 1.24, 0, 8, 1.35, 1.85, 0.88, FM.aureliaWhite);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
      body.addBox(Math.cos(a) * 1.35, y0 + 1.98, Math.sin(a) * 1.35, 0.42, 2.25, 0.42, {
        ...FM.aureliaGold,
        rot: [0.22, -a + Math.PI * 0.5, 0],
      });
    }
    const ring = new MeshBuilder();
    addHoloRing(ring, 1.15, 12, 0.12, 0.14, FM.aureliaGlow, 0);
    const crystal = new MeshBuilder();
    crystal.addCylinder(0, 0.32, 0, 0.38, 0.48, 0.64, 8, FM.aureliaGlow);
    crystal.addPrism(0, 0.82, 0, 6, 0.04, 0.38, 0.52, FM.aureliaGold);
    return makeModel(
      'superweapon',
      {
        body: makePart(body, [0, 0, 0], null, FM.aureliaWhite),
        ring: makePart(ring, [0, y0 + 2.75, 0], null, FM.aureliaGlow),
        crystal: makePart(crystal, [0, y0 + 3.15, 0], null, FM.aureliaGlow),
      },
      { w: 3, h: 3, faction: 'aurelia' }
    );
  }

  // wall, wallturret, wallgate
  if (id === 'wall') {
    const body = new MeshBuilder();
    const y0 = addPad(body, 1, 1, 'aurelia');
    body.addBeveledBox(0, y0 + 0.68, 0, 1.02, 1.36, 1.02, 0.08, FM.aureliaWhite);
    body.addBox(0, y0 + 1.42, 0, 1.08, 0.14, 1.08, FM.aureliaGold);
    body.addBox(0, y0 + 0.84, 0, 1.08, 0.12, 1.08, FM.aureliaNavy);
    const tier2 = new MeshBuilder();
    tier2.addBeveledBox(0, y0 + 1.56, 0, 1.18, 0.24, 1.18, 0.06, FM.aureliaNavy);
    const tier3 = new MeshBuilder();
    tier3.addBox(0, y0 + 1.76, 0, 0.88, 0.16, 0.88, FM.aureliaGlow);
    return makeModel(
      'wall',
      {
        body: makePart(body, [0, 0, 0], null, FM.aureliaWhite),
        tier2: makePart(tier2, [0, 0, 0], null, FM.aureliaNavy),
        tier3: makePart(tier3, [0, 0, 0], null, FM.aureliaGlow),
        ...addFactionConnParts(y0, 1.16, 'aurelia'),
      },
      { w: 1, h: 1, faction: 'aurelia' }
    );
  }

  if (id === 'wallturret') {
    const body = new MeshBuilder();
    const y0 = addPad(body, 1, 1, 'aurelia');
    body.addBeveledBox(0, y0 + 0.72, 0, 1.06, 1.44, 1.06, 0.08, FM.aureliaWhite);
    body.addCylinder(0, y0 + 1.52, 0, 0.54, 0.58, 0.16, 10, FM.aureliaGold);
    const tier2 = new MeshBuilder();
    tier2.addCylinder(0, y0 + 1.62, 0, 0.64, 0.68, 0.12, 10, FM.aureliaNavy);
    const tier3 = new MeshBuilder();
    tier3.addCylinder(0, y0 + 1.72, 0, 0.68, 0.7, 0.08, 10, FM.aureliaGlow);
    const wt = new MeshBuilder();
    wt.addBeveledBox(0, 0.22, -0.02, 0.68, 0.36, 0.78, 0.06, FM.aureliaWhite);
    const barrel = new MeshBuilder();
    barrel.addBox(-0.12, 0, 0.38, 0.08, 0.09, 0.74, FM.aureliaNavy);
    barrel.addBox(0.12, 0, 0.38, 0.08, 0.09, 0.74, FM.aureliaNavy);
    return makeModel(
      'wallturret',
      {
        body: makePart(body, [0, 0, 0], null, FM.aureliaWhite),
        tier2: makePart(tier2, [0, 0, 0], null, FM.aureliaNavy),
        tier3: makePart(tier3, [0, 0, 0], null, FM.aureliaGlow),
        turret: makePart(wt, [0, y0 + 1.66, 0], null, FM.aureliaWhite),
        barrel: makePart(barrel, [0, 0.2, 0.26], 'turret', FM.aureliaNavy),
        ...addFactionConnParts(y0, 1.16, 'aurelia'),
      },
      { w: 1, h: 1, faction: 'aurelia' }
    );
  }

  // wallgate
  const body = new MeshBuilder();
  const y0 = addPad(body, 1, 1, 'aurelia');
  for (const sx of [-1, 1]) {
    body.addBeveledBox(sx * 0.72, y0 + 0.72, 0, 0.44, 1.44, 0.96, 0.06, FM.aureliaWhite);
  }
  body.addBox(0, y0 + 1.54, 0, 1.78, 0.28, 0.86, FM.aureliaNavy);
  body.addBox(0, y0 + 1.72, 0, 1.42, 0.1, 0.42, FM.aureliaGold);
  const gateDoor = new MeshBuilder();
  gateDoor.addBox(0, 0, 0, 0.96, 1.18, 0.22, FM.aureliaGlow);
  const tier2 = new MeshBuilder();
  tier2.addBox(0, y0 + 1.66, 0, 1.64, 0.14, 0.92, FM.aureliaNavy);
  const tier3 = new MeshBuilder();
  tier3.addBox(0, y0 + 1.82, 0, 1.24, 0.1, 0.34, FM.aureliaGlow);
  return makeModel(
    'wallgate',
    {
      body: makePart(body, [0, 0, 0], null, FM.aureliaWhite),
      gateDoor: makePart(gateDoor, [0, y0 + 0.68, 0], null, FM.aureliaGlow),
      tier2: makePart(tier2, [0, 0, 0], null, FM.aureliaNavy),
      tier3: makePart(tier3, [0, 0, 0], null, FM.aureliaGlow),
      ...addFactionConnParts(y0, 1.16, 'aurelia'),
    },
    { w: 1, h: 1, faction: 'aurelia' }
  );
}

function buildRustbornCoreBuilding(id: string): ModelDef<CpuMesh> {
  if (id === 'yard') {
    const body = new MeshBuilder();
    const y0 = addPad(body, 3, 3, 'rustborn');
    // Converted scrapyard rig-crawler command hull + twin diesel exhaust pipes + heavy crane jib
    body.addBeveledBox(-0.92, y0 + 0.68, 0.05, 2.25, 1.28, 2.95, 0.08, FM.scrapIron);
    body.addBox(-0.92, y0 + 1.4, 0.05, 1.85, 0.26, 2.45, FM.rustPlate);
    body.addBox(-0.92, y0 + 0.98, 1.54, 1.35, 0.22, 0.14, FM.dieselGlow);
    for (const sx of [-1.72, -1.36]) {
      body.addCylinder(sx, y0 + 1.62, -0.98, 0.11, 0.16, 1.45, 7, FM.rustDark);
    }
    // Right salvage crane bay
    body.addBox(1.32, y0 + 0.22, 0, 1.72, 0.38, 2.85, FM.rustDark);
    body.addPipe(
      [
        [1.65, y0 + 0.2, -1.45],
        [1.45, y0 + 2.75, 0],
      ],
      0.12,
      6,
      FM.rustPlate
    );
    body.addPipe(
      [
        [1.65, y0 + 0.2, 1.45],
        [1.45, y0 + 2.75, 0],
      ],
      0.12,
      6,
      FM.rustPlate
    );
    body.addBox(1.45, y0 + 2.82, 0, 0.62, 0.26, 3.65, FM.rustAmber);

    const radar = new MeshBuilder();
    radar.addCylinder(0, 0.16, 0, 0.14, 0.2, 0.32, 6, FM.rustDark);
    radar.addBox(0, 0.46, 0.08, 0.92, 0.34, 0.12, { ...FM.rustPlate, rot: [0.45, 0, 0] });

    const crane = new MeshBuilder();
    crane.addBox(0, 0.2, 0, 0.68, 0.24, 0.62, FM.rustAmber);
    crane.addCylinder(0, -0.36, 0, 0.04, 0.04, 1.05, 6, M.steel);
    crane.addBox(0, -0.92, 0, 0.34, 0.22, 0.34, FM.rustPlate);

    return makeModel(
      'yard',
      {
        body: makePart(body, [0, 0, 0], null, FM.rustPlate),
        radar: makePart(radar, [-0.92, y0 + 1.56, -0.15], null, FM.rustPlate),
        crane: makePart(crane, [1.45, y0 + 2.68, 0], null, FM.rustAmber),
      },
      { w: 3, h: 3, faction: 'rustborn' }
    );
  }

  if (id === 'power') {
    const body = new MeshBuilder();
    const y0 = addPad(body, 2, 2, 'rustborn');
    body.addBeveledBox(0, y0 + 0.56, 0.45, 2.45, 1.08, 1.75, 0.08, FM.scrapIron);
    for (const [sx, sz, h] of [
      [-0.78, -0.74, 2.15],
      [0.78, -0.74, 2.15],
    ]) {
      body.addCylinder(sx, y0 + h * 0.5, sz, 0.42, 0.56, h, 8, FM.rustPlate);
      body.addCylinder(sx, y0 + h + 0.08, sz, 0.48, 0.44, 0.16, 8, FM.rustDark);
    }
    body.addBox(0, y0 + 0.56, 1.36, 1.55, 0.42, 0.1, FM.dieselGlow);
    const ring = new MeshBuilder();
    ring.addCylinder(0, 0, 0, 0.54, 0.54, 0.12, 8, FM.dieselGlow);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      ring.addBox(Math.cos(a) * 0.36, 0.04, Math.sin(a) * 0.36, 0.3, 0.07, 0.1, {
        ...FM.rustAmber,
        rot: [0.35, -a, 0],
      });
    }
    return makeModel(
      'power',
      {
        body: makePart(body, [0, 0, 0], null, FM.rustPlate),
        ring: makePart(ring, [0, y0 + 1.16, 0.45], null, FM.rustAmber),
      },
      { w: 2, h: 2, faction: 'rustborn' }
    );
  }

  if (id === 'refinery') {
    const body = new MeshBuilder();
    const y0 = addPad(body, 3, 2, 'rustborn');
    body.addBeveledBox(-0.88, y0 + 0.64, -0.05, 2.75, 1.24, 2.65, 0.08, FM.scrapIron);
    body.addBox(-0.88, y0 + 1.34, -0.05, 2.35, 0.24, 2.25, FM.rustPlate);
    body.addBox(-0.88, y0 + 0.54, 1.3, 1.45, 0.56, 0.14, FM.dieselGlow);
    body.addCylinder(-1.82, y0 + 1.82, -0.78, 0.12, 0.18, 1.15, 7, FM.rustDark);
    // Crusher hopper tower, grounded support legs, feed chute & ramp on right
    body.addBox(1.42, y0 + 0.08, 0.62, 1.62, 0.14, 2.15, FM.rustDark);
    body.addCylinder(1.48, y0 + 0.64, -0.68, 0.3, 0.42, 1.28, 6, FM.scrapIron);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        body.addPipe(
          [
            [1.48 + sx * 0.44, y0 + 0.02, -0.68 + sz * 0.44],
            [1.48 + sx * 0.28, y0 + 1.32, -0.68 + sz * 0.28],
          ],
          0.08,
          6,
          FM.rustDark
        );
      }
    }
    body.addPrism(1.48, y0 + 1.28, -0.68, 6, 0.48, 0.44, 0.16, FM.rustDark);
    body.addPrism(1.48, y0 + 1.66, -0.68, 6, 0.66, 0.42, 0.72, FM.rustPlate);
    body.addCrystalCluster(1.48, y0 + 2.0, -0.68, 4, 0.45, 0.88, { seed: 515, emissive: 1.4 });
    body.addPipe(
      [
        [1.12, y0 + 1.44, -0.62],
        [0.36, y0 + 0.96, -0.28],
      ],
      0.16,
      6,
      FM.rustDark
    );
    const beacon = new MeshBuilder();
    beacon.addCylinder(0, 0.18, 0, 0.12, 0.16, 0.32, 6, FM.dieselGlow);
    return makeModel(
      'refinery',
      {
        body: makePart(body, [0, 0, 0], null, FM.rustPlate),
        beacon: makePart(beacon, [-1.75, y0 + 1.54, 0.65], null, FM.dieselGlow),
      },
      { w: 3, h: 2, faction: 'rustborn', smokeAnchors: [[-1.82, y0 + 2.39, -0.78]] }
    );
  }

  if (id === 'silo' || id === 'alloysilo') {
    const isAlloy = id === 'alloysilo';
    const body = new MeshBuilder();
    const y0 = addPad(body, 2, 2, 'rustborn');
    const cargo = isAlloy ? null : new MeshBuilder();
    for (const [tx, tz] of [
      [-0.76, -0.76],
      [0.76, -0.76],
      [-0.76, 0.76],
      [0.76, 0.76],
    ]) {
      body.addCylinder(tx, y0 + 0.24, tz, 0.56, 0.62, 0.44, 8, FM.rustDark);
      body.addCylinder(tx, y0 + 1.56, tz, 0.46, 0.58, 0.3, 8, isAlloy ? FM.rustAmber : FM.rustPlate);
      if (isAlloy) {
        body.addBox(tx, y0 + 0.9, tz, 0.72, 1.02, 0.72, FM.scrapIron);
      } else if (cargo) {
        cargo.addCylinder(tx, 0.56, tz, 0.4, 0.4, 1.12, 8, FM.dieselGlow);
      }
    }
    const parts: Record<string, ModelPart<CpuMesh>> = { body: makePart(body, [0, 0, 0], null, FM.rustPlate) };
    if (cargo) parts.cargo = makePart(cargo, [0, y0 + 0.22, 0], null, FM.dieselGlow);
    return makeModel(id, parts, { w: 2, h: 2, faction: 'rustborn' });
  }

  if (id === 'extractor') {
    const body = new MeshBuilder();
    const y0 = addPad(body, 2, 2, 'rustborn');
    body.addBeveledBox(0, y0 + 0.62, 0, 2.45, 1.18, 2.25, 0.08, FM.scrapIron);
    body.addCylinder(0, y0 + 1.38, 0, 0.58, 0.72, 0.78, 8, FM.rustPlate);
    body.addCylinder(-0.92, y0 + 1.72, -0.68, 0.14, 0.2, 1.25, 7, FM.rustDark);
    const ring = new MeshBuilder();
    addHoloRing(ring, 0.68, 8, 0.1, 0.12, FM.rustAmber, 0);
    return makeModel(
      'extractor',
      {
        body: makePart(body, [0, 0, 0], null, FM.rustPlate),
        ring: makePart(ring, [0, y0 + 1.86, 0], null, FM.rustAmber),
      },
      { w: 2, h: 2, faction: 'rustborn' }
    );
  }

  if (id === 'droidbay') {
    const body = new MeshBuilder();
    const y0 = addPad(body, 2, 2, 'rustborn');
    body.addBeveledBox(0, y0 + 0.58, -0.15, 2.55, 1.16, 2.25, 0.08, FM.scrapIron);
    body.addBox(0, y0 + 1.24, -0.15, 2.25, 0.18, 1.95, FM.rustPlate);
    body.addBox(0, y0 + 0.44, 1.02, 1.28, 0.72, 0.18, FM.rustDark);
    addHazardStrip(body, 0, y0 + 0.9, 1.04, 1.35, 0.14, 0.08, 4, 'x');
    const beacon = new MeshBuilder();
    beacon.addCylinder(0, 0.16, 0, 0.12, 0.16, 0.3, 6, FM.dieselGlow);
    return makeModel(
      'droidbay',
      {
        body: makePart(body, [0, 0, 0], null, FM.rustPlate),
        beacon: makePart(beacon, [0.85, y0 + 1.38, -0.62], null, FM.dieselGlow),
      },
      { w: 2, h: 2, faction: 'rustborn' }
    );
  }

  if (id === 'factory' || id === 'repairbay') {
    const isRepair = id === 'repairbay';
    const wT = isRepair ? 2 : 3;
    const body = new MeshBuilder();
    const y0 = addPad(body, wT, 2, 'rustborn');
    const spanW = isRepair ? 2.85 : 4.45;
    body.addBeveledBox(-0.42, y0 + 0.66, -0.18, spanW * 0.68, 1.28, 2.35, 0.08, FM.scrapIron);
    body.addBox(-0.42, y0 + 1.36, -0.18, spanW * 0.64, 0.22, 2.05, FM.rustPlate);
    body.addBox(spanW * 0.24, y0 + 0.1, 0.46, 1.45, 0.16, 1.85, FM.rustDark);
    addHazardStrip(body, spanW * 0.24, y0 + 0.2, 1.36, 1.38, 0.12, 0.08, 4, 'x');
    const crane = new MeshBuilder();
    crane.addBox(0, 0.14, 0, 1.38, 0.18, 0.38, FM.rustAmber);
    crane.addCylinder(0.45, -0.24, 0, 0.05, 0.05, 0.56, 6, M.steel);
    return makeModel(
      id,
      {
        body: makePart(body, [0, 0, 0], null, FM.rustPlate),
        crane: makePart(crane, [spanW * 0.18, y0 + 1.62, 0.2], null, FM.rustAmber),
      },
      { w: wT, h: 2, faction: 'rustborn' }
    );
  }

  if (id === 'radar' || id === 'tech' || id === 'helipad') {
    const body = new MeshBuilder();
    const y0 = addPad(body, 2, 2, 'rustborn');
    if (id === 'radar') {
      body.addBeveledBox(0, y0 + 0.68, 0, 2.15, 1.32, 2.15, 0.08, FM.scrapIron);
      body.addCylinder(0, y0 + 1.82, 0, 0.2, 0.34, 1.05, 6, FM.rustPlate);
      const radar = new MeshBuilder();
      radar.addPrism(0, 0.36, 0.12, 8, 0.68, 0.16, 0.22, { ...FM.rustAmber, rot: [0.88, 0, 0] });
      return makeModel(
        'radar',
        {
          body: makePart(body, [0, 0, 0], null, FM.rustPlate),
          radar: makePart(radar, [0, y0 + 2.38, 0], null, FM.rustAmber),
        },
        { w: 2, h: 2, faction: 'rustborn' }
      );
    }
    if (id === 'tech') {
      body.addBeveledBox(0, y0 + 0.68, 0, 2.45, 1.34, 2.45, 0.08, FM.scrapIron);
      body.addCylinder(0, y0 + 1.72, 0, 0.44, 0.58, 0.92, 8, FM.rustPlate);
      body.addCylinder(-0.88, y0 + 1.98, -0.88, 0.14, 0.18, 1.45, 7, FM.rustDark);
      const ring = new MeshBuilder();
      addHoloRing(ring, 0.9, 10, 0.11, 0.12, FM.dieselGlow, 0);
      return makeModel(
        'tech',
        {
          body: makePart(body, [0, 0, 0], null, FM.rustPlate),
          ring: makePart(ring, [0, y0 + 2.32, 0], null, FM.dieselGlow),
        },
        { w: 2, h: 2, faction: 'rustborn' }
      );
    }
    body.addBox(0, y0 + 0.2, 0, 3.35, 0.36, 3.35, FM.rustDark);
    body.addBox(0, y0 + 0.4, 0, 2.85, 0.08, 2.85, FM.scrapIron);
    addHazardStrip(body, 0, y0 + 0.45, 1.28, 2.25, 0.06, 0.18, 6, 'x');
    body.addBox(-1.18, y0 + 0.88, -1.18, 0.56, 1.25, 0.56, FM.rustPlate);
    const beacon = new MeshBuilder();
    beacon.addCylinder(0, 0.16, 0, 0.12, 0.14, 0.28, 6, FM.dieselGlow);
    return makeModel(
      'helipad',
      {
        body: makePart(body, [0, 0, 0], null, FM.rustPlate),
        beacon: makePart(beacon, [-1.18, y0 + 1.56, -1.18], null, FM.dieselGlow),
      },
      { w: 2, h: 2, faction: 'rustborn' }
    );
  }

  if (id === 'launchpad') {
    const body = new MeshBuilder();
    const y0 = addPad(body, 4, 4, 'rustborn');
    body.addBeveledBox(0, y0 + 0.24, 0, 4.9, 0.46, 4.9, 0.1, FM.rustDark);
    body.addCylinder(0, y0 + 0.48, 0, 1.48, 1.48, 0.09, 10, M.recess);
    body.addPrism(0, y0 + 0.54, 0, 8, 1.62, 1.68, 0.06, FM.dieselGlow);
    addHazardStrip(body, 0, y0 + 0.5, 2.25, 3.8, 0.07, 0.22, 8, 'x');
    // Riveted scrapyard Mechazilla crane mast (x: 0, z: -2.35)
    body.addBeveledBox(0, y0 + 3.5, -2.35, 1.06, 6.8, 1.02, 0.06, FM.rustPlate);
    body.addBox(0, y0 + 3.5, -1.82, 0.28, 6.2, 0.14, FM.scrapIron);
    body.addCylinder(0, y0 + 7.15, -2.35, 0.18, 0.22, 0.65, 6, FM.dieselGlow);
    // Scarred fuel drums
    for (const dx of [2.15, 2.65]) {
      body.addCylinder(dx, y0 + 0.9, -1.8, 0.42, 0.42, 1.38, 8, FM.rustAmber);
    }

    const catchCarriage = new MeshBuilder();
    catchCarriage.addBeveledBox(0, 0, -0.08, 1.36, 0.52, 0.66, 0.05, FM.rustDark);
    catchCarriage.addBox(0, 0, 0.22, 1.24, 0.2, 0.18, FM.rustAmber);

    const chopstickL = new MeshBuilder();
    chopstickL.addBeveledBox(0, 0, 1.1, 0.26, 0.34, 2.25, 0.04, FM.scrapIron);
    chopstickL.addBox(0.1, 0.04, 1.15, 0.1, 0.18, 2.0, FM.rustAmber);

    const chopstickR = new MeshBuilder();
    chopstickR.addBeveledBox(0, 0, 1.1, 0.26, 0.34, 2.25, 0.04, FM.scrapIron);
    chopstickR.addBox(-0.1, 0.04, 1.15, 0.1, 0.18, 2.0, FM.rustAmber);

    return makeModel(
      'launchpad',
      {
        body: makePart(body, [0, 0, 0], null, FM.rustPlate),
        catchCarriage: makePart(catchCarriage, [0, LAUNCHPAD_STACK.carriagePivotY, -2.05], null, FM.rustDark),
        chopstickL: makePart(chopstickL, [-0.58, 0, 0.25], 'catchCarriage', FM.scrapIron),
        chopstickR: makePart(chopstickR, [0.58, 0, 0.25], 'catchCarriage', FM.scrapIron),
      },
      { w: 4, h: 4, faction: 'rustborn' }
    );
  }

  if (id === 'turret' || id === 'sam') {
    const isSam = id === 'sam';
    const body = new MeshBuilder();
    const y0 = addPad(body, 1, 1, 'rustborn');
    body.addPrism(0, y0 + 0.38, 0, 8, 0.56, 0.74, 0.76, FM.rustDark);
    body.addCylinder(0, y0 + 0.82, 0, 0.46, 0.52, 0.16, 8, FM.rustPlate);
    const turret = new MeshBuilder();
    turret.addBeveledBox(0, 0.22, -0.04, 0.84, 0.42, 0.92, 0.06, FM.rustPlate);
    if (isSam) {
      for (const sx of [-0.26, 0.26]) {
        turret.addBox(sx, 0.38, 0.12, 0.26, 0.3, 0.64, { ...FM.rustAmber, rot: [-0.28, 0, 0] });
      }
      return makeModel(
        'sam',
        {
          body: makePart(body, [0, 0, 0], null, FM.rustPlate),
          turret: makePart(turret, [0, y0 + 0.88, 0], null, FM.rustPlate),
        },
        { w: 1, h: 1, faction: 'rustborn' }
      );
    }
    const barrel = new MeshBuilder();
    barrel.addCylinder(-0.14, 0, 0.42, 0.06, 0.08, 0.82, 6, { ...M.steel, axis: 'z' });
    barrel.addCylinder(0.14, 0, 0.42, 0.06, 0.08, 0.82, 6, { ...M.steel, axis: 'z' });
    return makeModel(
      'turret',
      {
        body: makePart(body, [0, 0, 0], null, FM.rustPlate),
        turret: makePart(turret, [0, y0 + 0.88, 0], null, FM.rustPlate),
        barrel: makePart(barrel, [0, 0.22, 0.28], 'turret', M.steel),
      },
      { w: 1, h: 1, faction: 'rustborn' }
    );
  }

  if (id === 'hive' || id === 'emptower') {
    const body = new MeshBuilder();
    const y0 = addPad(body, 2, 2, 'rustborn');
    if (id === 'hive') {
      body.addBeveledBox(0, y0 + 0.48, 0, 2.35, 0.96, 2.35, 0.08, FM.scrapIron);
      const turret = new MeshBuilder();
      turret.addPrism(0, 0.36, 0, 6, 0.68, 0.84, 0.68, FM.rustPlate);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        turret.addCylinder(Math.cos(a) * 0.44, 0.72, Math.sin(a) * 0.44, 0.12, 0.12, 0.22, 6, FM.dieselGlow);
      }
      return makeModel(
        'hive',
        {
          body: makePart(body, [0, 0, 0], null, FM.rustPlate),
          turret: makePart(turret, [0, y0 + 1.02, 0], null, FM.rustPlate),
        },
        { w: 2, h: 2, faction: 'rustborn' }
      );
    }
    body.addPrism(0, y0 + 0.42, 0, 6, 0.96, 1.32, 0.84, FM.rustDark);
    body.addCylinder(0, y0 + 1.62, 0, 0.24, 0.42, 1.85, 8, FM.rustPlate);
    for (const ry of [1.34, 1.88, 2.4]) {
      addHoloRing(body, 0.64 - (ry - 1.2) * 0.12, 8, 0.1, 0.1, FM.rustAmber, y0 + ry);
    }
    const ring = new MeshBuilder();
    addHoloRing(ring, 0.74, 10, 0.12, 0.14, FM.dieselGlow, 0);
    return makeModel(
      'emptower',
      {
        body: makePart(body, [0, 0, 0], null, FM.rustPlate),
        ring: makePart(ring, [0, y0 + 2.72, 0], null, FM.dieselGlow),
      },
      { w: 2, h: 2, faction: 'rustborn' }
    );
  }

  if (id === 'obelisk') {
    const body = new MeshBuilder();
    const y0 = addPad(body, 1, 1, 'rustborn');
    body.addPrism(0, y0 + 0.38, 0, 6, 0.56, 0.74, 0.76, FM.rustDark);
    body.addCylinder(0, y0 + 1.38, 0, 0.28, 0.48, 1.48, 7, FM.rustPlate);
    const crystal = new MeshBuilder();
    crystal.addPrism(0, 0.34, 0, 6, 0.14, 0.26, 0.68, FM.dieselGlow);
    return makeModel(
      'obelisk',
      {
        body: makePart(body, [0, 0, 0], null, FM.rustPlate),
        crystal: makePart(crystal, [0, y0 + 2.15, 0], null, FM.dieselGlow),
      },
      { w: 1, h: 1, faction: 'rustborn' }
    );
  }

  if (id === 'artillery') {
    const body = new MeshBuilder();
    const y0 = addPad(body, 2, 2, 'rustborn');
    body.addPrism(0, y0 + 0.36, 0, 8, 1.32, 1.56, 0.72, FM.scrapIron);
    body.addCylinder(0, y0 + 0.76, 0, 0.92, 0.98, 0.16, 10, FM.rustDark);
    const turret = new MeshBuilder();
    turret.addCylinder(0, 0.18, 0, 0.84, 0.92, 0.36, 10, FM.rustDark);
    turret.addBeveledBox(0, 0.62, -0.1, 1.18, 0.74, 1.12, 0.06, FM.rustPlate);
    const bRaw = new MeshBuilder();
    bRaw.addCylinder(0, 0, 1.18, 0.2, 0.28, 2.36, 10, { ...M.steel, axis: 'z' });
    bRaw.addCylinder(0, 0, 2.38, 0.28, 0.24, 0.32, 8, { ...FM.rustAmber, axis: 'z' });
    const barrel = new MeshBuilder();
    barrel.merge(bRaw, 0, 0, 0, -0.44, 0, 0);
    return makeModel(
      'artillery',
      {
        body: makePart(body, [0, 0, 0], null, FM.rustPlate),
        turret: makePart(turret, [0, y0 + 0.84, 0], null, FM.rustPlate),
        barrel: makePart(barrel, [0, 0.82, 0.16], 'turret', M.steel),
      },
      { w: 2, h: 2, faction: 'rustborn' }
    );
  }

  if (id === 'superweapon') {
    const body = new MeshBuilder();
    const y0 = addPad(body, 3, 3, 'rustborn');
    body.addBeveledBox(0, y0 + 0.52, 0, 3.85, 1.04, 3.85, 0.12, FM.rustDark);
    body.addCylinder(0, y0 + 1.68, 0, 0.88, 1.28, 1.65, 8, FM.rustPlate);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
      body.addBox(Math.cos(a) * 1.42, y0 + 1.92, Math.sin(a) * 1.42, 0.46, 2.25, 0.46, {
        ...FM.scrapIron,
        rot: [0.22, -a + Math.PI * 0.5, 0],
      });
    }
    const ring = new MeshBuilder();
    addHoloRing(ring, 1.18, 10, 0.14, 0.16, FM.rustAmber, 0);
    const crystal = new MeshBuilder();
    crystal.addCylinder(0, 0.36, 0, 0.42, 0.52, 0.72, 8, FM.dieselGlow);
    return makeModel(
      'superweapon',
      {
        body: makePart(body, [0, 0, 0], null, FM.rustPlate),
        ring: makePart(ring, [0, y0 + 2.72, 0], null, FM.rustAmber),
        crystal: makePart(crystal, [0, y0 + 3.12, 0], null, FM.dieselGlow),
      },
      { w: 3, h: 3, faction: 'rustborn' }
    );
  }

  // wall, wallturret, wallgate
  if (id === 'wall') {
    const body = new MeshBuilder();
    const y0 = addPad(body, 1, 1, 'rustborn');
    body.addBeveledBox(0, y0 + 0.7, 0, 1.04, 1.4, 1.04, 0.06, FM.scrapIron);
    body.addBox(0, y0 + 1.44, 0, 1.1, 0.16, 1.1, FM.rustPlate);
    addHazardStrip(body, 0, y0 + 0.24, 0.54, 0.78, 0.14, 0.06, 4, 'x');
    const tier2 = new MeshBuilder();
    tier2.addBeveledBox(0, y0 + 1.6, 0, 1.18, 0.24, 1.18, 0.05, FM.rustDark);
    const tier3 = new MeshBuilder();
    tier3.addBox(0, y0 + 1.8, 0, 0.9, 0.16, 0.9, FM.dieselGlow);
    return makeModel(
      'wall',
      {
        body: makePart(body, [0, 0, 0], null, FM.rustPlate),
        tier2: makePart(tier2, [0, 0, 0], null, FM.rustDark),
        tier3: makePart(tier3, [0, 0, 0], null, FM.dieselGlow),
        ...addFactionConnParts(y0, 1.18, 'rustborn'),
      },
      { w: 1, h: 1, faction: 'rustborn' }
    );
  }

  if (id === 'wallturret') {
    const body = new MeshBuilder();
    const y0 = addPad(body, 1, 1, 'rustborn');
    body.addBeveledBox(0, y0 + 0.72, 0, 1.08, 1.44, 1.08, 0.06, FM.scrapIron);
    body.addCylinder(0, y0 + 1.52, 0, 0.54, 0.6, 0.16, 8, FM.rustPlate);
    const tier2 = new MeshBuilder();
    tier2.addCylinder(0, y0 + 1.62, 0, 0.64, 0.68, 0.12, 8, FM.rustDark);
    const tier3 = new MeshBuilder();
    tier3.addCylinder(0, y0 + 1.72, 0, 0.68, 0.7, 0.08, 8, FM.dieselGlow);
    const wt = new MeshBuilder();
    wt.addBeveledBox(0, 0.22, -0.02, 0.72, 0.38, 0.8, 0.06, FM.rustPlate);
    const barrel = new MeshBuilder();
    barrel.addCylinder(-0.12, 0, 0.38, 0.05, 0.07, 0.74, 6, { ...M.steel, axis: 'z' });
    barrel.addCylinder(0.12, 0, 0.38, 0.05, 0.07, 0.74, 6, { ...M.steel, axis: 'z' });
    return makeModel(
      'wallturret',
      {
        body: makePart(body, [0, 0, 0], null, FM.rustPlate),
        tier2: makePart(tier2, [0, 0, 0], null, FM.rustDark),
        tier3: makePart(tier3, [0, 0, 0], null, FM.dieselGlow),
        turret: makePart(wt, [0, y0 + 1.66, 0], null, FM.rustPlate),
        barrel: makePart(barrel, [0, 0.2, 0.26], 'turret', M.steel),
        ...addFactionConnParts(y0, 1.18, 'rustborn'),
      },
      { w: 1, h: 1, faction: 'rustborn' }
    );
  }

  // wallgate
  const body = new MeshBuilder();
  const y0 = addPad(body, 1, 1, 'rustborn');
  for (const sx of [-1, 1]) {
    body.addBeveledBox(sx * 0.72, y0 + 0.72, 0, 0.46, 1.44, 0.96, 0.05, FM.scrapIron);
  }
  body.addBox(0, y0 + 1.54, 0, 1.78, 0.3, 0.86, FM.rustPlate);
  const gateDoor = new MeshBuilder();
  gateDoor.addBox(0, 0, 0, 0.96, 1.18, 0.24, FM.rustAmber);
  const tier2 = new MeshBuilder();
  tier2.addBox(0, y0 + 1.66, 0, 1.64, 0.14, 0.92, FM.rustDark);
  const tier3 = new MeshBuilder();
  tier3.addBox(0, y0 + 1.82, 0, 1.24, 0.1, 0.34, FM.dieselGlow);
  return makeModel(
    'wallgate',
    {
      body: makePart(body, [0, 0, 0], null, FM.rustPlate),
      gateDoor: makePart(gateDoor, [0, y0 + 0.68, 0], null, FM.rustAmber),
      tier2: makePart(tier2, [0, 0, 0], null, FM.rustDark),
      tier3: makePart(tier3, [0, 0, 0], null, FM.dieselGlow),
      ...addFactionConnParts(y0, 1.18, 'rustborn'),
    },
    { w: 1, h: 1, faction: 'rustborn' }
  );
}

/* ============================================================================
 * 3. WAVE 2 UNITS (TOWRIG, SKIMMER, LEVIATHAN x 5 FACTIONS)
 *    + FULL 14 CORE UNITS FOR AURELIA & RUSTBORN
 * ==========================================================================*/

function buildWave2UnitForFaction(id: string, factionId: string): ModelDef<CpuMesh> {
  const t = FACTION_THEMES[factionId];
  const isAurelia = factionId === 'aurelia';
  const isRustborn = factionId === 'rustborn';
  const isChitin = factionId === 'chitin';

  if (id === 'towrig') {
    const body = new MeshBuilder();
    if (isAurelia) {
      addHoverSkirt(body, 0, 0.24, 0, 1.12, 0.26, 1.58, FM.aureliaNavy, FM.aureliaGlow);
      body.addBeveledBox(0, 0.44, 0.08, 1.04, 0.32, 1.38, 0.08, FM.aureliaWhite);
      body.addBox(0, 0.5, 0.62, 0.72, 0.16, 0.14, FM.aureliaGold);
    } else if (isChitin) {
      body.addPrism(0, 0.36, 0, 6, 0.54, 0.66, 0.42, FM.carapace);
      for (const sx of [-1, 1]) {
        for (const lz of [-0.46, 0.04, 0.48]) {
          body.addPipe(
            [
              [sx * 0.48, 0.32, lz],
              [sx * 0.78, 0.18, lz],
              [sx * 0.74, 0.02, lz],
            ],
            0.06,
            5,
            FM.chitinPlate
          );
        }
      }
    } else {
      addTrackPod(body, -0.48, 0.2, 0, 1.44, 0.38, 0.28, t.accent, t.trim);
      addTrackPod(body, 0.48, 0.2, 0, 1.44, 0.38, 0.28, t.accent, t.trim);
      body.addBeveledBox(0, 0.44, 0.06, 0.86, 0.36, 1.34, 0.07, t.base);
      body.addBox(0, 0.56, 0.54, 0.68, 0.2, 0.24, t.glow);
      if (isRustborn) {
        body.addCylinder(-0.34, 0.78, -0.44, 0.06, 0.08, 0.54, 6, FM.rustDark);
        body.addCylinder(0.34, 0.78, -0.44, 0.06, 0.08, 0.54, 6, FM.rustDark);
      }
    }

    // Rear recovery crane boom & magnetic grapple head
    const crane = new MeshBuilder();
    crane.addBox(0, 0.18, -0.06, 0.36, 0.22, 0.38, t.secondary);
    crane.addPipe(
      [
        [0, 0.24, -0.06],
        [0, 0.66, -0.68],
      ],
      0.065,
      6,
      t.trim
    );
    crane.addBox(0, 0.64, -0.74, 0.26, 0.18, 0.22, t.glow);

    const turret = new MeshBuilder();
    turret.addBeveledBox(0, 0.1, 0, 0.34, 0.18, 0.36, 0.04, t.accent);
    const barrel = new MeshBuilder();
    barrel.addCylinder(0, 0, 0.24, 0.035, 0.045, 0.46, 6, { ...M.steel, axis: 'z' });

    const beacon = new MeshBuilder();
    beacon.addCylinder(0, 0.08, 0, 0.08, 0.1, 0.16, 6, t.glow);

    return makeModel(
      'towrig',
      {
        body: makePart(body, [0, 0, 0], null, t.base),
        crane: makePart(crane, [0, 0.56, -0.24], null, t.secondary),
        turret: makePart(turret, [0, 0.64, 0.24], null, t.accent),
        barrel: makePart(barrel, [0, 0.1, 0.16], 'turret', M.steel),
        beacon: makePart(beacon, [0, 0.72, -0.1], null, t.glow),
      },
      { radius: 0.84, faction: factionId }
    );
  }

  if (id === 'skimmer') {
    const body = new MeshBuilder();
    // Hovering sleek wedge chassis at Y ~ 0.26..0.52
    addHoverSkirt(body, 0, 0.26, -0.04, 1.04, 0.22, 1.48, t.trim, t.glow);
    body.addPrism(0, 0.42, 0.08, 4, 0.48, 0.68, 0.28, {
      ...t.base,
      aspectX: 0.92,
      aspectZ: 1.45,
    });
    for (const sx of [-1, 1]) {
      body.addBox(sx * 0.56, 0.34, -0.12, 0.36, 0.12, 0.92, {
        ...t.accent,
        rot: [0, -sx * 0.18, -sx * 0.16],
      });
      body.addBox(sx * 0.58, 0.32, -0.58, 0.22, 0.14, 0.18, t.glow);
    }

    const turret = new MeshBuilder();
    turret.addPrism(0, 0.1, -0.04, 6, 0.26, 0.34, 0.2, t.secondary);
    const barrel = new MeshBuilder();
    barrel.addBox(-0.1, 0, 0.42, 0.07, 0.08, 0.86, t.trim);
    barrel.addBox(0.1, 0, 0.42, 0.07, 0.08, 0.86, t.trim);
    barrel.addBox(0, 0, 0.44, 0.06, 0.05, 0.78, t.glow);

    return makeModel(
      'skimmer',
      {
        body: makePart(body, [0, 0, 0], null, t.base),
        turret: makePart(turret, [0, 0.56, 0.02], null, t.secondary),
        barrel: makePart(barrel, [0, 0.1, 0.2], 'turret', t.trim),
      },
      { radius: 0.76, faction: factionId }
    );
  }

  // leviathan (Tier 4 juggernaut)
  const body = new MeshBuilder();
  if (isAurelia) {
    addHoverSkirt(body, 0, 0.28, 0, 1.88, 0.34, 2.38, FM.aureliaNavy, FM.aureliaGlow);
    body.addBeveledBox(0, 0.58, 0, 1.76, 0.48, 2.18, 0.12, FM.aureliaWhite);
    body.addBox(0, 0.72, 0.88, 1.32, 0.18, 0.22, FM.aureliaGold);
  } else if (isChitin) {
    body.addPrism(0, 0.54, 0, 6, 0.96, 1.12, 0.62, { ...FM.carapace, aspectX: 0.98, aspectZ: 1.38 });
    for (const sx of [-1, 1]) {
      for (const lz of [-0.74, 0, 0.74]) {
        body.addPipe(
          [
            [sx * 0.78, 0.44, lz],
            [sx * 1.16, 0.24, lz],
            [sx * 1.1, 0.03, lz],
          ],
          0.095,
          6,
          FM.chitinPlate
        );
      }
    }
  } else {
    // Quad-track heavy diesel siege fortress
    for (const sx of [-0.82, 0.82]) {
      addTrackPod(body, sx, 0.24, 0.58, 1.08, 0.46, 0.38, t.accent, t.trim);
      addTrackPod(body, sx, 0.24, -0.58, 1.08, 0.46, 0.38, t.accent, t.trim);
    }
    body.addBeveledBox(0, 0.58, 0, 1.56, 0.54, 2.18, 0.12, t.base);
    body.addBox(0, 0.64, 1.06, 1.24, 0.24, 0.16, t.glow);
    if (isRustborn) {
      for (const sx of [-0.62, 0.62]) {
        body.addCylinder(sx, 1.02, -0.78, 0.09, 0.12, 0.72, 7, FM.rustDark);
      }
    }
  }

  const turret = new MeshBuilder();
  turret.addBeveledBox(0, 0.24, -0.06, 1.18, 0.44, 1.32, 0.1, t.accent);
  turret.addBox(0, 0.48, -0.22, 0.72, 0.16, 0.56, t.secondary);

  const barrel = new MeshBuilder();
  barrel.addCylinder(-0.24, 0, 0.68, 0.09, 0.11, 1.34, 8, { ...t.trim, axis: 'z' });
  barrel.addCylinder(0.24, 0, 0.68, 0.09, 0.11, 1.34, 8, { ...t.trim, axis: 'z' });
  barrel.addBox(0, 0, 0.62, 0.12, 0.08, 1.12, t.glow);

  const ring = new MeshBuilder();
  addHoloRing(ring, 0.78, 10, 0.08, 0.08, t.glow, 0);

  return makeModel(
    'leviathan',
    {
      body: makePart(body, [0, 0, 0], null, t.base),
      turret: makePart(turret, [0, 0.86, 0.04], null, t.accent),
      barrel: makePart(barrel, [0, 0.22, 0.46], 'turret', t.trim),
      ring: makePart(ring, [0, 1.46, -0.14], null, t.glow),
    },
    { radius: 1.28, faction: factionId }
  );
}

function buildCoreUnitForFaction(id: string, factionId: string): ModelDef<CpuMesh> {
  const t = FACTION_THEMES[factionId];
  const isAurelia = factionId === 'aurelia';

  if (id === 'droid' || id === 'rocket' || id === 'engineer' || id === 'purge') {
    const body = new MeshBuilder();
    const hipY = 0.28;
    const isHeavy = id === 'purge' || id === 'rocket';
    body.addBeveledBox(0, hipY + 0.18, 0, isHeavy ? 0.44 : 0.34, 0.34, 0.3, 0.05, t.base);
    body.addBox(0, hipY + 0.2, 0.15, 0.24, 0.12, 0.06, t.glow);

    if (id === 'engineer') {
      const legL = new MeshBuilder();
      legL.addBox(-0.1, -0.14, 0, 0.09, 0.28, 0.11, t.trim);
      const legR = new MeshBuilder();
      legR.addBox(0.1, -0.14, 0, 0.09, 0.28, 0.11, t.trim);
      const beacon = new MeshBuilder();
      beacon.addPrism(0, 0.12, 0, 4, 0.04, 0.1, 0.2, t.glow);
      return makeModel(
        'engineer',
        {
          body: makePart(body, [0, 0, 0], null, t.base),
          legL: makePart(legL, [0, hipY, 0], null, t.trim),
          legR: makePart(legR, [0, hipY, 0], null, t.trim),
          beacon: makePart(beacon, [0, hipY + 0.42, -0.06], null, t.glow),
        },
        { radius: 0.38, faction: factionId }
      );
    }

    const turret = new MeshBuilder();
    turret.addBeveledBox(0, 0.08, 0, 0.28, 0.2, 0.28, 0.04, t.accent);
    const barrel = new MeshBuilder();
    if (id === 'rocket') {
      barrel.addBox(-0.18, 0.06, 0.14, 0.12, 0.14, 0.38, t.secondary);
      barrel.addBox(0.18, 0.06, 0.14, 0.12, 0.14, 0.38, t.secondary);
    } else {
      barrel.addCylinder(0.14, 0, 0.2, 0.035, 0.045, 0.4, 6, { ...t.trim, axis: 'z' });
    }

    if (id === 'droid') {
      const legL = new MeshBuilder();
      legL.addBox(-0.1, -0.14, 0, 0.09, 0.28, 0.11, t.trim);
      const legR = new MeshBuilder();
      legR.addBox(0.1, -0.14, 0, 0.09, 0.28, 0.11, t.trim);
      return makeModel(
        'droid',
        {
          body: makePart(body, [0, 0, 0], null, t.base),
          legL: makePart(legL, [0, hipY, 0], null, t.trim),
          legR: makePart(legR, [0, hipY, 0], null, t.trim),
          turret: makePart(turret, [0, hipY + 0.4, 0], null, t.accent),
          barrel: makePart(barrel, [0, 0.04, 0.12], 'turret', t.trim),
        },
        { radius: 0.36, faction: factionId }
      );
    }

    // rocket / purge tracked or treaded base
    body.addBox(-0.18, 0.12, 0, 0.1, 0.24, 0.34, t.trim);
    body.addBox(0.18, 0.12, 0, 0.1, 0.24, 0.34, t.trim);
    return makeModel(
      id,
      {
        body: makePart(body, [0, 0, 0], null, t.base),
        turret: makePart(turret, [0, hipY + 0.4, 0], null, t.accent),
        barrel: makePart(barrel, [0, 0.04, 0.12], 'turret', t.trim),
      },
      { radius: isHeavy ? 0.42 : 0.38, faction: factionId }
    );
  }

  if (id === 'harvester') {
    const body = new MeshBuilder();
    if (isAurelia) {
      addHoverSkirt(body, 0, 0.24, 0, 1.18, 0.26, 1.56, FM.aureliaNavy, FM.aureliaGlow);
    } else {
      addTrackPod(body, -0.5, 0.2, 0, 1.48, 0.38, 0.3, t.accent, t.trim);
      addTrackPod(body, 0.5, 0.2, 0, 1.48, 0.38, 0.3, t.accent, t.trim);
    }
    body.addBeveledBox(0, 0.48, 0.26, 0.96, 0.42, 0.84, 0.08, t.base);
    body.addBox(0, 0.56, 0.66, 0.72, 0.16, 0.1, t.glow);

    const scoop = new MeshBuilder();
    scoop.addBox(0, 0, 0.24, 0.94, 0.22, 0.42, t.secondary);
    scoop.addBox(-0.34, -0.06, 0.44, 0.12, 0.12, 0.28, M.steel);
    scoop.addBox(0.34, -0.06, 0.44, 0.12, 0.12, 0.28, M.steel);

    const cargo = new MeshBuilder();
    cargo.addPrism(0, 0.22, 0, 6, 0.36, 0.42, 0.44, M.greenGlow);

    return makeModel(
      'harvester',
      {
        body: makePart(body, [0, 0, 0], null, t.base),
        scoop: makePart(scoop, [0, 0.24, 0.66], null, t.secondary),
        cargo: makePart(cargo, [0, 0.44, -0.34], null, M.greenGlow),
      },
      { radius: 0.92, faction: factionId }
    );
  }

  if (id === 'mcv') {
    const body = new MeshBuilder();
    if (isAurelia) {
      addHoverSkirt(body, 0, 0.26, 0, 1.44, 0.3, 2.02, FM.aureliaNavy, FM.aureliaGlow);
    } else {
      for (const sx of [-0.66, 0.66]) {
        for (const wz of [-0.68, 0, 0.68]) {
          addWheel(body, sx, 0.22, wz, 0.22, 0.22, t.secondary);
        }
      }
    }
    body.addBeveledBox(0, 0.58, 0, 1.24, 0.56, 1.88, 0.12, t.base);
    body.addBox(0, 0.92, -0.18, 0.98, 0.24, 1.18, t.accent);
    body.addBox(0, 0.68, 0.92, 0.88, 0.2, 0.14, t.glow);
    return makeModel(
      'mcv',
      {
        body: makePart(body, [0, 0, 0], null, t.base),
      },
      { radius: 1.05, faction: factionId }
    );
  }

  if (id === 'scout') {
    const body = new MeshBuilder();
    if (isAurelia) {
      addHoverSkirt(body, 0, 0.22, 0, 0.78, 0.18, 1.24, FM.aureliaNavy, FM.aureliaGlow);
    } else {
      for (const sx of [-0.4, 0.4]) {
        for (const wz of [-0.42, 0.42]) {
          addWheel(body, sx, 0.16, wz, 0.16, 0.14, t.secondary);
        }
      }
    }
    body.addPrism(0, 0.36, 0.04, 4, 0.34, 0.48, 0.24, { ...t.base, aspectX: 0.86, aspectZ: 1.42 });
    const turret = new MeshBuilder();
    turret.addBox(0, 0.08, 0, 0.32, 0.16, 0.36, t.accent);
    const barrel = new MeshBuilder();
    barrel.addCylinder(0, 0, 0.26, 0.03, 0.04, 0.5, 6, { ...M.steel, axis: 'z' });
    return makeModel(
      'scout',
      {
        body: makePart(body, [0, 0, 0], null, t.base),
        turret: makePart(turret, [0, 0.48, -0.06], null, t.accent),
        barrel: makePart(barrel, [0, 0.08, 0.14], 'turret', M.steel),
      },
      { radius: 0.65, faction: factionId }
    );
  }

  if (id === 'flamer' || id === 'tank' || id === 'railgun') {
    const isRail = id === 'railgun';
    const isFlamer = id === 'flamer';
    const body = new MeshBuilder();
    if (isAurelia) {
      addHoverSkirt(body, 0, 0.24, 0, 1.14, 0.24, 1.56, FM.aureliaNavy, FM.aureliaGlow);
    } else {
      addTrackPod(body, -0.48, 0.2, 0, 1.44, 0.36, 0.28, t.accent, t.trim);
      addTrackPod(body, 0.48, 0.2, 0, 1.44, 0.36, 0.28, t.accent, t.trim);
    }
    body.addBeveledBox(0, 0.42, 0, 0.94, 0.34, 1.38, 0.08, t.base);
    if (isFlamer) {
      body.addCylinder(-0.3, 0.56, -0.34, 0.16, 0.16, 0.52, 8, { ...t.secondary, axis: 'z' });
      body.addCylinder(0.3, 0.56, -0.34, 0.16, 0.16, 0.52, 8, { ...t.secondary, axis: 'z' });
    }
    const turret = new MeshBuilder();
    turret.addBeveledBox(0, 0.16, -0.04, 0.68, 0.26, 0.8, 0.06, t.accent);
    const barrel = new MeshBuilder();
    if (isRail) {
      barrel.addBox(-0.11, 0, 0.48, 0.07, 0.1, 0.98, t.trim);
      barrel.addBox(0.11, 0, 0.48, 0.07, 0.1, 0.98, t.trim);
      barrel.addBox(0, 0, 0.52, 0.06, 0.05, 0.88, t.glow);
    } else if (isFlamer) {
      barrel.addCylinder(0, 0, 0.36, 0.07, 0.09, 0.68, 7, { ...t.trim, axis: 'z' });
      barrel.addBox(0, 0, 0.68, 0.16, 0.14, 0.12, t.glow);
    } else {
      barrel.addCylinder(0, 0, 0.44, 0.065, 0.085, 0.86, 7, { ...t.trim, axis: 'z' });
    }
    const parts: Record<string, ModelPart<CpuMesh>> = {
      body: makePart(body, [0, 0, 0], null, t.base),
      turret: makePart(turret, [0, 0.58, 0.04], null, t.accent),
      barrel: makePart(barrel, [0, 0.16, 0.34], 'turret', t.trim),
    };
    if (isRail) {
      const crystal = new MeshBuilder();
      crystal.addPrism(0, 0.16, 0, 6, 0.08, 0.16, 0.32, t.glow);
      parts.crystal = makePart(crystal, [0, 0.84, -0.34], null, t.glow);
    }
    return makeModel(id, parts, { radius: isRail ? 0.88 : isFlamer ? 0.76 : 0.82, faction: factionId });
  }

  if (id === 'siege') {
    const body = new MeshBuilder();
    if (isAurelia) {
      addHoverSkirt(body, 0, 0.26, 0, 1.32, 0.26, 1.68, FM.aureliaNavy, FM.aureliaGlow);
    } else {
      addTrackPod(body, -0.56, 0.22, 0, 1.56, 0.4, 0.32, t.accent, t.trim);
      addTrackPod(body, 0.56, 0.22, 0, 1.56, 0.4, 0.32, t.accent, t.trim);
    }
    body.addBeveledBox(0, 0.48, 0, 1.08, 0.38, 1.48, 0.08, t.base);
    const turret = new MeshBuilder();
    turret.addBeveledBox(0, 0.2, -0.06, 0.82, 0.34, 0.92, 0.08, t.accent);
    const barrel = new MeshBuilder();
    barrel.addCylinder(0, 0.08, 0.46, 0.13, 0.16, 0.96, 8, { ...t.trim, axis: 'z', rot: [-0.28, 0, 0] });
    return makeModel(
      'siege',
      {
        body: makePart(body, [0, 0, 0], null, t.base),
        turret: makePart(turret, [0, 0.66, -0.04], null, t.accent),
        barrel: makePart(barrel, [0, 0.22, 0.34], 'turret', t.trim),
      },
      { radius: 0.94, faction: factionId }
    );
  }

  if (id === 'gunship') {
    const body = new MeshBuilder();
    body.addPrism(0, 0.44, 0.06, 4, 0.38, 0.56, 0.36, { ...t.base, aspectX: 0.82, aspectZ: 1.55 });
    body.addBox(0, 0.48, 0.66, 0.34, 0.14, 0.18, t.glow);
    for (const sx of [-1, 1]) {
      body.addBox(sx * 0.58, 0.46, -0.04, 0.56, 0.09, 0.48, { ...t.accent, rot: [0, 0, -sx * 0.12] });
      body.addCylinder(sx * 0.82, 0.46, -0.04, 0.2, 0.24, 0.26, 8, t.trim);
    }
    const rotorL = new MeshBuilder();
    rotorL.addBox(0, 0, 0, 0.44, 0.04, 0.1, t.secondary);
    rotorL.addBox(0, 0, 0, 0.1, 0.04, 0.44, t.trim);
    const rotorR = new MeshBuilder();
    rotorR.addBox(0, 0, 0, 0.44, 0.04, 0.1, t.secondary);
    rotorR.addBox(0, 0, 0, 0.1, 0.04, 0.44, t.trim);
    const turret = new MeshBuilder();
    turret.addBox(0, 0.04, 0, 0.28, 0.12, 0.28, t.trim);
    const barrel = new MeshBuilder();
    barrel.addCylinder(0, 0, 0.24, 0.04, 0.05, 0.48, 6, { ...M.steel, axis: 'z' });
    return makeModel(
      'gunship',
      {
        body: makePart(body, [0, 0, 0], null, t.base),
        rotorL: makePart(rotorL, [-0.82, 0.64, -0.04], null, t.secondary),
        rotorR: makePart(rotorR, [0.82, 0.64, -0.04], null, t.secondary),
        turret: makePart(turret, [0, 0.28, 0.26], null, t.trim),
        barrel: makePart(barrel, [0, 0, 0.14], 'turret', M.steel),
      },
      { radius: 0.78, faction: factionId }
    );
  }

  if (id === 'swarmer') {
    const body = new MeshBuilder();
    if (isAurelia) {
      addHoverSkirt(body, 0, 0.24, 0, 1.14, 0.24, 1.54, FM.aureliaNavy, FM.aureliaGlow);
    } else {
      addTrackPod(body, -0.48, 0.2, 0, 1.44, 0.36, 0.28, t.accent, t.trim);
      addTrackPod(body, 0.48, 0.2, 0, 1.44, 0.36, 0.28, t.accent, t.trim);
    }
    body.addBeveledBox(0, 0.44, 0, 0.98, 0.38, 1.42, 0.08, t.base);
    const turret = new MeshBuilder();
    turret.addPrism(0, 0.18, 0, 6, 0.46, 0.56, 0.36, t.accent);
    const radar = new MeshBuilder();
    radar.addCylinder(0, 0.12, 0, 0.06, 0.08, 0.24, 6, t.trim);
    radar.addBox(0, 0.28, 0, 0.44, 0.14, 0.08, t.glow);
    return makeModel(
      'swarmer',
      {
        body: makePart(body, [0, 0, 0], null, t.base),
        turret: makePart(turret, [0, 0.64, 0], null, t.accent),
        radar: makePart(radar, [0, 1.02, -0.18], null, t.glow),
      },
      { radius: 0.85, faction: factionId }
    );
  }

  // empwalker
  const body = new MeshBuilder();
  const hipY = 0.52;
  body.addBeveledBox(0, hipY + 0.18, 0, 0.72, 0.34, 0.82, 0.08, t.base);
  const legL = new MeshBuilder();
  legL.addBox(-0.42, -0.24, 0, 0.18, 0.48, 0.24, t.trim);
  legL.addBox(-0.42, -0.48, 0.04, 0.24, 0.08, 0.38, t.secondary);
  const legR = new MeshBuilder();
  legR.addBox(0.42, -0.24, 0, 0.18, 0.48, 0.24, t.trim);
  legR.addBox(0.42, -0.48, 0.04, 0.24, 0.08, 0.38, t.secondary);
  const turret = new MeshBuilder();
  turret.addPrism(0, 0.18, 0, 6, 0.36, 0.44, 0.36, t.accent);
  const ring = new MeshBuilder();
  addHoloRing(ring, 0.52, 10, 0.08, 0.08, t.glow, 0);
  return makeModel(
    'empwalker',
    {
      body: makePart(body, [0, 0, 0], null, t.base),
      legL: makePart(legL, [0, hipY, 0], null, t.trim),
      legR: makePart(legR, [0, hipY, 0], null, t.trim),
      turret: makePart(turret, [0, hipY + 0.38, 0], null, t.accent),
      ring: makePart(ring, [0, hipY + 0.78, 0], null, t.glow),
    },
    { radius: 0.8, faction: factionId }
  );
}

/* ============================================================================
 * 4. STANDALONE WAVE 2 FEATURE MODELS (8 MODELS)
 * ==========================================================================*/

export function buildWave2Features(): ModelMap<CpuMesh> {
  // 1-3: wonder_stage1, wonder_stage2, wonder_stage3 — aerial stage crowns hovering above the Wonder spire (no ground pads)
  const wonder_stage1 = (() => {
    const ring = new MeshBuilder();
    addHoloRing(ring, 1.72, 10, 0.12, 0.14, M.goldMetal, 0);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      ring.addBox(Math.cos(a) * 1.72, 0.16, Math.sin(a) * 1.72, 0.24, 0.42, 0.18, {
        ...M.cyanGlow,
        rot: [0, -a + Math.PI * 0.5, 0],
      });
    }
    const beacon = new MeshBuilder();
    beacon.addPrism(0, 0, 0, 6, 0.08, 0.28, 0.54, M.cyanGlow);
    return makeModel(
      'wonder_stage1',
      {
        ring: makePart(ring, [0, 2.4, 0], null, M.goldMetal),
        beacon: makePart(beacon, [0, 3.25, 0], null, M.cyanGlow),
      },
      { w: 3, h: 3 }
    );
  })();

  const wonder_stage2 = (() => {
    const ring = new MeshBuilder();
    addHoloRing(ring, 1.88, 12, 0.13, 0.15, M.cyanGlow, 0);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
      ring.addBox(Math.cos(a) * 1.88, 0.24, Math.sin(a) * 1.88, 0.26, 0.68, 0.22, {
        ...M.goldMetal,
        rot: [0.16, -a + Math.PI * 0.5, 0],
      });
    }
    const ringInner = new MeshBuilder();
    addHoloRing(ringInner, 1.24, 10, 0.1, 0.12, M.goldMetal, 0);
    const crystal = new MeshBuilder();
    crystal.addPrism(0, 0.32, 0, 6, 0.06, 0.28, 0.64, M.cyanGlow);
    crystal.addPrism(0, -0.22, 0, 6, 0.28, 0.04, 0.44, M.cyanSoft);
    return makeModel(
      'wonder_stage2',
      {
        ring: makePart(ring, [0, 2.65, 0], null, M.cyanGlow),
        ringInner: makePart(ringInner, [0, 3.15, 0], null, M.goldMetal),
        crystal: makePart(crystal, [0, 3.85, 0], null, M.cyanGlow),
      },
      { w: 3, h: 3 }
    );
  })();

  const wonder_stage3 = (() => {
    const ring = new MeshBuilder();
    addHoloRing(ring, 2.05, 14, 0.14, 0.16, M.cyanGlow, 0);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
      ring.addBox(Math.cos(a) * 2.05, 0.34, Math.sin(a) * 2.05, 0.28, 0.96, 0.22, {
        ...M.faction1,
        rot: [0.18, -a + Math.PI * 0.5, 0],
      });
      ring.addBox(Math.cos(a) * 1.92, 0.44, Math.sin(a) * 1.92, 0.14, 0.82, 0.12, {
        ...M.goldMetal,
        rot: [0.18, -a + Math.PI * 0.5, 0],
      });
    }
    const ringInner = new MeshBuilder();
    addHoloRing(ringInner, 1.42, 12, 0.11, 0.13, M.goldMetal, 0);
    const crystal = new MeshBuilder();
    crystal.addCrystalCluster(0, 0, 0, 6, 0.44, 1.25, { seed: 2026, emissive: 1.6 });
    const beacon = new MeshBuilder();
    beacon.addPrism(0, 0.16, 0, 6, 0.04, 0.24, 0.56, M.goldMetal);
    return makeModel(
      'wonder_stage3',
      {
        ring: makePart(ring, [0, 3.25, 0], null, M.cyanGlow),
        ringInner: makePart(ringInner, [0, 3.7, 0], null, M.goldMetal),
        crystal: makePart(crystal, [0, 4.45, 0], null, M.cyanGlow),
        beacon: makePart(beacon, [0, 5.5, 0], null, M.goldMetal),
      },
      { w: 3, h: 3 }
    );
  })();

  // 4. stealth_biopark_tree
  const stealth_biopark_tree = (() => {
    const body = new MeshBuilder();
    // Cyberpunk terrace planter + luminous mist-emitter ring + gnarled Moebius canopy
    body.addPrism(0, 0.16, 0, 8, 1.05, 1.22, 0.32, M.concrete);
    addHoloRing(body, 0.92, 8, 0.08, 0.06, M.greenGlow, 0.34);
    body.addCylinder(0, 1.02, 0, 0.22, 0.38, 1.56, 7, M.bark);
    body.addPipe(
      [
        [0, 1.15, 0],
        [0.58, 1.72, 0.28],
      ],
      0.11,
      6,
      M.bark
    );
    body.addPipe(
      [
        [0, 1.25, 0],
        [-0.52, 1.78, -0.32],
      ],
      0.11,
      6,
      M.bark
    );
    const rng = new SeededRNG(4207);
    const lobes: Array<[number, number, number, number, MaterialDef]> = [
      [0, 2.08, 0, 0.92, M.foliageOlive],
      [0.54, 1.92, 0.26, 0.68, M.foliageMid],
      [-0.52, 1.96, -0.28, 0.72, M.foliageDeep],
      [0.08, 2.46, 0.06, 0.66, M.foliageSun],
    ];
    for (const [lx, ly, lz, r, mat] of lobes) {
      const sub = new MeshBuilder();
      sub.addPrism(0, 0, 0, 7, r * 0.78, r, r * 0.92, mat);
      body.merge(sub, lx, ly, lz, rng.range(-0.1, 0.1), rng.range(0, 6.28), rng.range(-0.1, 0.1));
    }
    return makeModel('stealth_biopark_tree', { body: makePart(body, [0, 0, 0], null, M.foliageOlive) });
  })();

  // 5. geovent_plume
  const geovent_plume = (() => {
    const body = new MeshBuilder();
    body.addPrism(0, 0.22, 0, 8, 1.15, 1.56, 0.44, M.basalt);
    body.addPrism(0, 0.48, 0, 8, 0.82, 1.15, 0.28, M.rust);
    body.addCylinder(0, 0.38, 0, 0.64, 0.46, 0.44, 8, M.orangeGlow);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      body.addPrism(Math.cos(a) * 0.96, 0.56, Math.sin(a) * 0.96, 5, 0.14, 0.32, 0.68, {
        ...M.basalt,
        rot: [Math.sin(a) * 0.25, -a, -Math.cos(a) * 0.25],
      });
    }
    return makeModel('geovent_plume', { body: makePart(body, [0, 0, 0], null, M.basalt) });
  })();

  // 6. cryo_leak_tank — armored sub-zero pressurized tank + frosted containment sight-glass & ruptured valve
  const cryo_leak_tank = (() => {
    const body = new MeshBuilder();
    // Heavy steel skid base runners + end cradles
    body.addBeveledBox(0, 0.1, 0, 1.52, 0.2, 1.66, 0.04, M.steel);
    body.addBeveledBox(0, 0.28, -0.58, 1.24, 0.24, 0.22, 0.03, M.gunmetal);
    body.addBeveledBox(0, 0.28, 0.58, 1.24, 0.24, 0.22, 0.03, M.gunmetal);
    // Horizontal pressurized insulated cryogenic cylinder + ribbed bands + amber pressure end-cap
    body.addCylinder(0, 0.7, 0, 0.56, 0.56, 1.84, 10, { ...M.chalk, axis: 'z' });
    body.addCylinder(0, 0.7, -0.84, 0.28, 0.56, 0.22, 10, { ...M.gunmetal, axis: 'z' });
    body.addCylinder(0, 0.7, 0.84, 0.28, 0.56, 0.22, 10, { ...M.amberGlow, axis: 'z' });
    body.addCylinder(0, 0.7, -0.28, 0.6, 0.6, 0.14, 10, { ...M.gunmetal, axis: 'z' });
    body.addCylinder(0, 0.7, 0.28, 0.6, 0.6, 0.14, 10, { ...M.gunmetal, axis: 'z' });
    // Glowing sub-zero coolant sight-glass manifold & ruptured side valve pipe
    body.addBox(0, 1.18, 0, 0.42, 0.22, 0.88, M.gunmetal);
    body.addBox(0, 1.24, 0, 0.24, 0.16, 0.74, M.cyanGlow);
    body.addBox(0.54, 0.58, 0.22, 0.18, 0.22, 0.92, M.cyanGlow);
    body.addCylinder(0.68, 0.36, 0.44, 0.14, 0.2, 0.58, 8, { ...M.steel, rot: [0.65, 0.35, -0.85] });
    return makeModel('cryo_leak_tank', { body: makePart(body, [0, 0, 0], null, M.chalk) });
  })();

  // 7. street_transformer
  const street_transformer = (() => {
    const body = new MeshBuilder();
    body.addBeveledBox(0, 0.12, 0, 1.48, 0.24, 1.18, 0.05, M.concrete);
    body.addBeveledBox(0, 0.66, 0, 1.16, 0.88, 0.88, 0.06, M.gunmetal);
    addHazardStrip(body, 0, 0.34, 0.46, 1.04, 0.12, 0.05, 4, 'x');
    for (const sx of [-0.32, 0, 0.32]) {
      body.addCylinder(sx, 1.24, 0, 0.09, 0.12, 0.34, 6, M.chalk);
      body.addCylinder(sx, 1.42, 0, 0.06, 0.06, 0.14, 6, M.amberGlow);
    }
    return makeModel('street_transformer', { body: makePart(body, [0, 0, 0], null, M.gunmetal) });
  })();

  // 8. logistics_drone
  const logistics_drone = (() => {
    const body = new MeshBuilder();
    body.addBeveledBox(0, 0.26, 0, 0.46, 0.16, 0.54, 0.04, FM.aureliaWhite);
    body.addBox(0, 0.12, 0, 0.32, 0.14, 0.36, M.goldMetal);
    for (const [dx, dz] of [
      [-0.32, -0.26],
      [0.32, -0.26],
      [-0.32, 0.26],
      [0.32, 0.26],
    ]) {
      body.addCylinder(dx, 0.28, dz, 0.14, 0.16, 0.08, 8, M.steel);
    }
    const rotorOffsets: ReadonlyArray<Vec3Tuple> = [
      [-0.32, 0.34, -0.26],
      [0.32, 0.34, -0.26],
      [-0.32, 0.34, 0.26],
      [0.32, 0.34, 0.26],
    ];
    const rotorParts: Record<string, ModelPart<CpuMesh>> = {};
    for (let i = 0; i < rotorOffsets.length; i++) {
      const rMb = new MeshBuilder();
      rMb.addBox(0, 0, 0, 0.24, 0.02, 0.05, M.cyanGlow);
      rMb.addBox(0, 0, 0, 0.05, 0.02, 0.24, M.cyanGlow);
      rotorParts[`rotor${i}`] = makePart(rMb, rotorOffsets[i], null, M.cyanGlow);
    }
    const beacon = new MeshBuilder();
    beacon.addBox(0, 0, 0, 0.12, 0.08, 0.12, M.cyanGlow);
    return makeModel('logistics_drone', {
      body: makePart(body, [0, 0, 0], null, FM.aureliaWhite),
      ...rotorParts,
      beacon: makePart(beacon, [0, 0.38, 0.22], null, M.cyanGlow),
    });
  })();

  return {
    wonder_stage1,
    wonder_stage2,
    wonder_stage3,
    stealth_biopark_tree,
    geovent_plume,
    cryo_leak_tank,
    street_transformer,
    logistics_drone,
  };
}

export interface Wave2ModelBundle {
  buildingsByFaction: FactionModelMap<CpuMesh>;
  unitsByFaction: FactionModelMap<CpuMesh>;
  features: ModelMap<CpuMesh>;
}

export function buildWave2Models(): Wave2ModelBundle {
  const buildingsByFaction: FactionModelMap<CpuMesh> = {
    ironbloom: {},
    glassbone: {},
    chitin: {},
    aurelia: {},
    rustborn: {},
  };

  for (const fac of ['ironbloom', 'glassbone', 'chitin']) {
    for (const id of WAVE2_BUILDING_IDS) {
      buildingsByFaction[fac][id] = buildWave2BuildingForFaction(id, fac);
    }
  }

  for (const id of ALL_BUILDING_IDS) {
    buildingsByFaction.aurelia[id] = WAVE2_BUILDING_IDS.includes(id)
      ? buildWave2BuildingForFaction(id, 'aurelia')
      : buildAureliaCoreBuilding(id);
    buildingsByFaction.rustborn[id] = WAVE2_BUILDING_IDS.includes(id)
      ? buildWave2BuildingForFaction(id, 'rustborn')
      : buildRustbornCoreBuilding(id);
  }

  return { buildingsByFaction, ...buildWave2UnitsAndFeatures() };
}

export function buildWave2UnitsAndFeatures(): Pick<Wave2ModelBundle, 'unitsByFaction' | 'features'> {
  const unitsByFaction: FactionModelMap<CpuMesh> = {
    ironbloom: {},
    glassbone: {},
    chitin: {},
    aurelia: {},
    rustborn: {},
  };

  for (const fac of ['ironbloom', 'glassbone', 'chitin']) {
    for (const id of WAVE2_UNIT_IDS) {
      unitsByFaction[fac][id] = buildWave2UnitForFaction(id, fac);
    }
  }

  for (const id of ALL_UNIT_IDS) {
    unitsByFaction.aurelia[id] = WAVE2_UNIT_IDS.includes(id)
      ? buildWave2UnitForFaction(id, 'aurelia')
      : buildCoreUnitForFaction(id, 'aurelia');
    unitsByFaction.rustborn[id] = WAVE2_UNIT_IDS.includes(id)
      ? buildWave2UnitForFaction(id, 'rustborn')
      : buildCoreUnitForFaction(id, 'rustborn');
  }

  const features = buildWave2Features();

  return { unitsByFaction, features };
}
