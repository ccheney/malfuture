/**
 * Procedural Moebius / Ligne-Claire 3D Models for MALFUTURE Expansion.
 * Uses MeshBuilder 14-float flat-shaded comic vertex layout and PALETTE materials.
 */

import { MeshBuilder } from '../engine/meshBuilder.js';
import { PALETTE, hexToRgb } from './palette.js';
import type { CpuMesh, MaterialDef, ModelDef, ModelMap, ModelPart, Vec3Tuple } from './models.js';

const M: Record<string, MaterialDef> = {
  pad: { color: PALETTE.terrain.concreteLight, specHatch: 0.12, emissive: 0.0, factionMask: 0.0 },
  concrete: { color: PALETTE.terrain.concrete, specHatch: 0.14, emissive: 0.0, factionMask: 0.0 },
  asphalt: { color: PALETTE.terrain.asphalt, specHatch: 0.08, emissive: 0.0, factionMask: 0.0 },
  gunmetal: { color: PALETTE.metal.gunmetal, specHatch: 0.65, emissive: 0.0, factionMask: 0.0 },
  steel: { color: PALETTE.metal.deepSteel, specHatch: 0.78, emissive: 0.0, factionMask: 0.0 },
  chalk: { color: PALETTE.metal.chalk, specHatch: 0.25, emissive: 0.0, factionMask: 0.0 },
  rust: { color: PALETTE.metal.rust, specHatch: 0.45, emissive: 0.0, factionMask: 0.0 },
  recess: { color: PALETTE.ink, specHatch: 0.15, emissive: 0.0, factionMask: 0.0 },
  obsidian: { color: hexToRgb('#161924'), specHatch: 0.85, emissive: 0.0, factionMask: 0.0 },
  faction1: { color: PALETTE.factions.ironbloom.primary, specHatch: 0.62, emissive: 0.0, factionMask: 1.0 },
  faction2: { color: PALETTE.factions.ironbloom.secondary, specHatch: 0.58, emissive: 0.0, factionMask: 2.0 },
  factionAccent: { color: PALETTE.factions.ironbloom.accent, specHatch: 0.35, emissive: 0.0, factionMask: 3.0 },
  cyanGlow: { color: PALETTE.vitrix.voltaicMid, specHatch: 0.8, emissive: 1.45, factionMask: 0.0 },
  cyanSoft: { color: PALETTE.vitrix.voltaicDeep, specHatch: 0.65, emissive: 0.95, factionMask: 0.0 },
  greenGlow: { color: PALETTE.vitrix.viridianMid, specHatch: 0.75, emissive: 1.2, factionMask: 0.0 },
  amberGlow: { color: PALETTE.fx.explosionCore, specHatch: 0.6, emissive: 1.4, factionMask: 0.0 },
  orangeGlow: { color: PALETTE.fx.explosionOrange, specHatch: 0.55, emissive: 1.55, factionMask: 0.0 },
  goldMetal: { color: PALETTE.fx.gold, specHatch: 0.82, emissive: 0.2, factionMask: 0.0 },
  goldGlow: { color: hexToRgb('#ffdf66'), specHatch: 0.8, emissive: 1.5, factionMask: 0.0 },
  magentaGlow: { color: hexToRgb('#ff38a8'), specHatch: 0.75, emissive: 1.45, factionMask: 0.0 },
  neonRed: { color: PALETTE.fx.attackRed, specHatch: 0.5, emissive: 1.45, factionMask: 0.0 },
  hazardYellow: { color: hexToRgb('#f5c438'), specHatch: 0.35, emissive: 0.0, factionMask: 0.0 },
  holoTeam: { color: PALETTE.vitrix.voltaicMid, specHatch: 0.6, emissive: 1.35, factionMask: 1.0 },
};

export const EXPANSION_MODEL_IDS: string[] = [
  'orbital_freighter',
  'crashed_hulk_bow',
  'crashed_hulk_mid',
  'crashed_hulk_stern',
  'singularity_core',
  'core_socket_ring',
  'supply_drop_pod',
  'alloy_pallet',
  'vitrix_canister',
  'nano_kit',
  'combat_chip',
  'corporate_vault',
  'rogue_turret',
  'sentry_mech',
  'overwatch_spire',
  'nano_gantry',
  'skydrop_pad',
  'geo_reactor',
  'maglev_train',
  'maglev_car',
  'rail_waystation',
  'bridge_span_solid',
  'bridge_span_holo',
  'bridge_kiosk',
  'sacred_resonator',
  'garrison_strongpoint',
  'collapsible_gantry',
];

function makePart(
  builder: MeshBuilder,
  pivot: Vec3Tuple = [0, 0, 0],
  parent: string | null = null
): ModelPart<CpuMesh> {
  return { mesh: builder.build(), pivot, parent };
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

function addHazardChevronStrip(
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
    const mat = i % 2 === 0 ? M.hazardYellow : M.recess;
    const off = start + i * segLen;
    if (axis === 'x') {
      mb.addBox(cx + off, cy, cz, segLen, h, thick, mat);
    } else {
      mb.addBox(cx, cy, cz + off, thick, h, segLen, mat);
    }
  }
}

type MeshPartOpts = Partial<MaterialDef> & {
  rot?: Vec3Tuple;
  cap?: boolean;
  capTop?: boolean;
  capBottom?: boolean;
  axis?: 'x' | 'y' | 'z';
  aspectX?: number;
  aspectZ?: number;
};

function addOctahedron(
  mb: MeshBuilder,
  cx: number,
  cy: number,
  cz: number,
  radius: number,
  halfH: number,
  opts: MeshPartOpts = {}
): void {
  const top: Vec3Tuple = [cx, cy + halfH, cz];
  const bot: Vec3Tuple = [cx, cy - halfH, cz];
  const ring: Vec3Tuple[] = [
    [cx + radius, cy, cz],
    [cx, cy, cz + radius],
    [cx - radius, cy, cz],
    [cx, cy, cz - radius],
  ];
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    const midX = (ring[i][0] + ring[j][0]) * 0.5 - cx;
    const midZ = (ring[i][2] + ring[j][2]) * 0.5 - cz;
    mb.addTriangle(ring[i], ring[j], top, [0, 0], [1, 0], [0.5, 1], opts, [midX, halfH * 0.5, midZ]);
    mb.addTriangle(ring[j], ring[i], bot, [0, 0], [1, 0], [0.5, 1], opts, [midX, -halfH * 0.5, midZ]);
  }
}

function addGyroRing(
  mb: MeshBuilder,
  cx: number,
  cy: number,
  cz: number,
  radius: number,
  tubeR: number,
  segments = 16,
  opts: MeshPartOpts = {},
  rot: Vec3Tuple = [0, 0, 0]
): void {
  const sub = new MeshBuilder();
  const pts: Vec3Tuple[] = [];
  for (let i = 0; i <= segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    pts.push([Math.cos(a) * radius, 0, Math.sin(a) * radius]);
  }
  sub.addPipe(pts, tubeR, 6, { ...opts, cap: false });
  mb.merge(sub, cx, cy, cz, rot[0] || 0, rot[1] || 0, rot[2] || 0);
}

/* ============================================================================
 * 1. ORBITAL FREIGHTER + 3-PIECE CRASHED HULK
 * ==========================================================================*/

function buildOrbitalFreighter() {
  const body = new MeshBuilder();
  // Massive armored dreadnought hull spine aligned along +Z (length ~14u)
  body.addBeveledBox(0, 0.2, 0, 3.2, 1.8, 10.6, 0.28, M.steel);
  body.addBeveledBox(0, 0.4, 0.4, 2.4, 1.4, 9.2, 0.22, M.gunmetal);
  // Sloped armored prow + burning atmospheric entry heat shield
  body.addPrism(0, 0.0, 6.4, 4, 0.9, 2.2, 3.2, { ...M.gunmetal, axis: 'z', aspectX: 1.25, aspectZ: 0.72 });
  body.addPrism(0, -0.15, 7.6, 4, 0.5, 1.4, 1.6, { ...M.orangeGlow, axis: 'z', aspectX: 1.2, aspectZ: 0.65 });
  // Superstructure bridge & dorsal armored ribs
  body.addBeveledBox(0, 1.55, -1.8, 1.8, 1.1, 3.4, 0.14, M.chalk);
  body.addBox(0, 1.68, -0.1, 1.4, 0.26, 0.24, M.amberGlow);
  for (let z = -3.8; z <= 3.6; z += 1.85) {
    body.addBeveledBox(0, 1.18, z, 2.9, 0.35, 0.62, 0.06, M.rust);
    body.addBox(0, 0.35, z, 3.35, 0.16, 0.45, M.orangeGlow);
  }
  // Swept heavy stabilizer wings + outrigger cargo sponsons
  for (const sx of [-1, 1]) {
    body.addBeveledBox(sx * 2.55, 0.05, -0.8, 2.4, 0.42, 5.2, 0.08, {
      ...M.gunmetal,
      rot: [0, -sx * 0.18, -sx * 0.12],
    });
    body.addBeveledBox(sx * 3.65, -0.05, -1.6, 0.85, 0.85, 3.6, 0.1, M.rust);
    // Twin rear plasma engine pods
    body.addCylinder(sx * 1.45, 0.3, -5.6, 0.62, 0.78, 2.2, 10, { ...M.steel, axis: 'z' });
    body.addCylinder(sx * 1.45, 0.3, -6.7, 0.48, 0.56, 0.45, 10, { ...M.amberGlow, axis: 'z' });
    body.addCylinder(sx * 2.55, 0.05, -5.1, 0.44, 0.55, 1.8, 8, { ...M.steel, axis: 'z' });
    body.addCylinder(sx * 2.55, 0.05, -6.0, 0.34, 0.42, 0.35, 8, { ...M.orangeGlow, axis: 'z' });
  }
  // Underside cargo bay & glowing re-entry plasma belly plates
  body.addBeveledBox(0, -0.78, 0.2, 2.3, 0.45, 8.2, 0.08, M.rust);
  body.addBox(0, -0.95, 1.8, 1.7, 0.16, 4.6, M.orangeGlow);

  return makeModel('orbital_freighter', { body: makePart(body) });
}

function buildCrashedHulkBow() {
  const body = new MeshBuilder();
  // Tilted lodged prow section jutting out of impact trench
  body.addBeveledBox(0, 0.75, 0, 2.8, 1.6, 4.4, 0.2, { ...M.steel, rot: [-0.28, 0.08, 0.14] });
  body.addPrism(0, 1.35, 2.2, 4, 0.75, 1.85, 2.4, { ...M.gunmetal, axis: 'z', rot: [-0.28, 0.08, 0.14] });
  // Fractured reactor ribs & glowing slag fissures
  for (let i = -1; i <= 1; i++) {
    body.addBeveledBox(0, 1.2 + i * 0.15, i * 1.15 - 0.5, 3.05, 0.26, 0.32, 0.04, {
      ...M.rust,
      rot: [-0.24, 0.1, 0.18],
    });
    body.addBox(0, 0.95, i * 1.15 - 0.6, 2.4, 0.22, 0.18, { ...M.orangeGlow, rot: [-0.24, 0.1, 0.18] });
  }
  // Snapped forward mast & charred blast plates
  body.addCylinder(-0.55, 2.15, 0.6, 0.07, 0.12, 1.8, 6, { ...M.steel, rot: [0.35, 0, -0.45] });
  body.addBox(0.85, 0.45, -1.2, 1.3, 0.22, 1.8, { ...M.recess, rot: [0.22, -0.3, 0.34] });
  return makeModel('crashed_hulk_bow', { body: makePart(body) });
}

function buildCrashedHulkMid() {
  const body = new MeshBuilder();
  // Ruptured mid-hull spine with exposed glowing Starfire/reactor ribcage
  body.addBeveledBox(0, 0.55, 0, 3.4, 1.25, 4.8, 0.16, { ...M.recess, rot: [0.06, -0.1, -0.18] });
  body.addBeveledBox(-0.85, 0.95, 0.1, 1.4, 1.35, 4.2, 0.12, { ...M.gunmetal, rot: [0.08, -0.12, -0.26] });
  body.addBeveledBox(0.92, 0.85, -0.15, 1.3, 1.15, 4.0, 0.12, { ...M.rust, rot: [0.04, -0.06, 0.22] });
  // Glowing internal reactor core ribs & molten fissures
  body.addCylinder(0, 0.85, 0, 0.65, 0.65, 3.2, 8, { ...M.amberGlow, axis: 'z', rot: [0.06, -0.1, -0.18] });
  for (let z = -1.6; z <= 1.6; z += 0.8) {
    body.addBox(0, 1.42, z, 2.1, 0.22, 0.24, { ...M.steel, rot: [0.12, -0.1, -0.12] });
    body.addBox(0, 1.05, z + 0.2, 1.6, 0.14, 0.16, { ...M.magentaGlow, rot: [0.08, -0.1, -0.15] });
  }
  return makeModel('crashed_hulk_mid', { body: makePart(body) });
}

function buildCrashedHulkStern() {
  const body = new MeshBuilder();
  // Tilted stern with massive ruined thrusters & buckled stabilizer wing
  body.addBeveledBox(0, 0.72, 0, 3.0, 1.65, 4.2, 0.18, { ...M.gunmetal, rot: [0.22, 0.12, -0.12] });
  body.addBeveledBox(0, 1.65, 0.6, 1.75, 0.95, 2.4, 0.12, { ...M.chalk, rot: [0.22, 0.12, -0.12] });
  for (const sx of [-1, 1]) {
    body.addCylinder(sx * 1.25, 0.85, -1.65, 0.58, 0.74, 2.0, 10, { ...M.steel, axis: 'z', rot: [0.22, 0.12, -0.12] });
    body.addCylinder(sx * 1.25 - 0.254, 1.084, -2.673, 0.42, 0.52, 0.36, 10, {
      ...M.orangeGlow,
      axis: 'z',
      rot: [0.22, 0.12, -0.12],
    });
    body.addBeveledBox(sx * 2.35, 0.55, 0.2, 1.8, 0.3, 2.6, 0.06, { ...M.rust, rot: [0.18, 0.22, sx * 0.28] });
  }
  return makeModel('crashed_hulk_stern', { body: makePart(body) });
}

/* ============================================================================
 * 2. SINGULARITY CORE & SOCKET RING
 * ==========================================================================*/

function buildSingularityCore() {
  const pivotY = 0.95;

  const body = new MeshBuilder();
  // Faceted obsidian-gold octahedron core
  addOctahedron(body, 0, pivotY, 0, 0.44, 0.68, M.obsidian);
  addOctahedron(body, 0, pivotY, 0, 0.47, 0.24, M.goldMetal);
  addOctahedron(body, 0, pivotY, 0, 0.22, 0.74, M.goldGlow);
  // Equatorial glowing singularity collar
  body.addCylinder(0, pivotY, 0, 0.48, 0.48, 0.08, 8, M.cyanGlow);

  // Outer gyro ring
  const ring = new MeshBuilder();
  addGyroRing(ring, 0, 0, 0, 0.78, 0.055, 16, M.goldMetal, [0.42, 0, 0.28]);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    ring.addBox(Math.cos(a) * 0.78, 0, Math.sin(a) * 0.78, 0.12, 0.14, 0.12, { ...M.cyanGlow, rot: [0.42, 0, 0.28] });
  }

  // Inner gyro ring
  const ringInner = new MeshBuilder();
  addGyroRing(ringInner, 0, 0, 0, 0.6, 0.045, 14, M.steel, [-0.55, 0.4, -0.35]);
  addGyroRing(ringInner, 0, 0, 0, 0.6, 0.025, 14, M.goldGlow, [-0.55, 0.4, -0.35]);

  return makeModel('singularity_core', {
    body: makePart(body),
    ring: makePart(ring, [0, pivotY, 0]),
    ringInner: makePart(ringInner, [0, pivotY, 0]),
  });
}

function buildCoreSocketRing() {
  const body = new MeshBuilder();
  body.addPrism(0, 0.12, 0, 8, 1.05, 1.25, 0.24, M.steel);
  body.addPrism(0, 0.26, 0, 8, 0.85, 0.96, 0.08, M.obsidian);
  body.addCylinder(0, 0.31, 0, 0.68, 0.72, 0.06, 12, M.goldGlow);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
    const rx = Math.cos(a) * 0.92;
    const rz = Math.sin(a) * 0.92;
    body.addBeveledBox(rx, 0.38, rz, 0.28, 0.46, 0.24, 0.04, { ...M.goldMetal, rot: [0, -a, -0.22] });
    body.addBox(Math.cos(a) * 0.78, 0.48, Math.sin(a) * 0.78, 0.12, 0.18, 0.12, { ...M.cyanGlow, rot: [0, -a, 0] });
  }
  return makeModel('core_socket_ring', { body: makePart(body) });
}

/* ============================================================================
 * 3. SUPPLY DROP POD & CACHES
 * ==========================================================================*/

function buildSupplyDropPod() {
  const body = new MeshBuilder();
  // Armored hexagonal re-entry pod capsule
  body.addPrism(0, 0.75, 0, 6, 0.56, 0.72, 1.22, M.gunmetal);
  body.addPrism(0, 1.52, 0, 6, 0.22, 0.56, 0.42, M.chalk);
  body.addCylinder(0, 1.78, 0, 0.12, 0.18, 0.18, 6, M.cyanGlow);
  // Hazard band & recessed cargo hatches
  body.addPrism(0, 0.34, 0, 6, 0.74, 0.76, 0.18, M.hazardYellow);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const lx = Math.cos(a) * 0.74;
    const lz = Math.sin(a) * 0.74;
    // Splayed landing shock struts + retro airbrake petals
    body.addBeveledBox(lx * 1.15, 0.22, lz * 1.15, 0.22, 0.48, 0.34, 0.03, { ...M.steel, rot: [0, -a, 0.35] });
    body.addBox(lx * 0.92, 1.32, lz * 0.92, 0.14, 0.52, 0.28, { ...M.rust, rot: [0, -a, -0.42] });
    body.addBox(Math.cos(a + 1.05) * 0.64, 0.9, Math.sin(a + 1.05) * 0.64, 0.14, 0.45, 0.24, {
      ...M.amberGlow,
      rot: [0, -(a + 1.05), 0],
    });
  }
  return makeModel('supply_drop_pod', { body: makePart(body) });
}

function buildAlloyPallet() {
  const body = new MeshBuilder();
  // Ferro-steel pallet deck & corner bumpers
  body.addBeveledBox(0, 0.1, 0, 1.56, 0.18, 1.28, 0.03, M.steel);
  addHazardChevronStrip(body, 0, 0.1, 0.64, 1.4, 0.1, 0.04, 5, 'x');
  addHazardChevronStrip(body, 0, 0.1, -0.64, 1.4, 0.1, 0.04, 5, 'x');
  // Stacked trapezoidal refined alloy ingots
  for (const row of [-0.3, 0.3]) {
    for (const col of [-0.42, 0, 0.42]) {
      body.addPrism(col, 0.34, row, 4, 0.17, 0.22, 0.28, { ...M.chalk, aspectX: 1.0, aspectZ: 1.25 });
    }
  }
  for (const col of [-0.22, 0.22]) {
    body.addPrism(col, 0.58, 0, 4, 0.16, 0.21, 0.24, { ...M.goldMetal, aspectX: 1.0, aspectZ: 1.8 });
  }
  body.addBox(0, 0.74, 0, 0.22, 0.1, 0.22, M.amberGlow);
  return makeModel('alloy_pallet', { body: makePart(body) });
}

function buildVitrixCanister() {
  const body = new MeshBuilder();
  body.addBeveledBox(0, 0.12, 0, 1.42, 0.22, 1.16, 0.04, M.gunmetal);
  for (const sx of [-0.36, 0.36]) {
    body.addCylinder(sx, 0.56, 0, 0.26, 0.26, 0.72, 10, M.steel);
    body.addCylinder(sx, 0.56, 0, 0.28, 0.28, 0.36, 10, sx < 0 ? M.greenGlow : M.cyanGlow);
    body.addCylinder(sx, 0.96, 0, 0.18, 0.24, 0.14, 10, M.chalk);
  }
  // Cross-brace & pressure manifold pipe
  body.addBox(0, 0.86, 0, 0.95, 0.12, 0.24, M.steel);
  body.addBox(0, 0.56, 0, 0.96, 0.14, 0.58, M.recess);
  return makeModel('vitrix_canister', { body: makePart(body) });
}

function buildNanoKit() {
  const body = new MeshBuilder();
  body.addBeveledBox(0, 0.22, 0, 1.24, 0.42, 1.24, 0.07, M.chalk);
  body.addBeveledBox(0, 0.5, 0, 1.02, 0.24, 1.02, 0.05, M.gunmetal);
  // Glowing emerald medical/nano cross emblem on top
  body.addBox(0, 0.64, 0, 0.62, 0.07, 0.2, M.greenGlow);
  body.addBox(0, 0.64, 0, 0.2, 0.07, 0.62, M.greenGlow);
  // Side emitter clamps
  for (const sx of [-1, 1]) {
    body.addBox(sx * 0.64, 0.28, 0, 0.1, 0.26, 0.56, M.steel);
    body.addBox(sx * 0.67, 0.28, 0, 0.05, 0.14, 0.36, M.greenGlow);
  }
  return makeModel('nano_kit', { body: makePart(body) });
}

function buildCombatChip() {
  const body = new MeshBuilder();
  body.addPrism(0, 0.14, 0, 6, 0.58, 0.72, 0.26, M.steel);
  body.addBeveledBox(0, 0.36, 0, 0.78, 0.22, 0.78, 0.04, M.recess);
  // Gold contact pins + glowing angled tactical data-blade
  for (const sx of [-0.26, 0, 0.26]) {
    body.addBox(sx, 0.38, 0.4, 0.1, 0.12, 0.06, M.goldMetal);
    body.addBox(sx, 0.38, -0.4, 0.1, 0.12, 0.06, M.goldMetal);
  }
  body.addBeveledBox(0, 0.78, 0, 0.64, 0.68, 0.12, 0.03, { ...M.gunmetal, rot: [0.18, 0.35, 0] });
  body.addBox(0, 0.8, 0, 0.48, 0.48, 0.15, { ...M.cyanGlow, rot: [0.18, 0.35, 0] });
  body.addBox(0, 0.96, 0, 0.24, 0.14, 0.18, { ...M.goldGlow, rot: [0.18, 0.35, 0] });
  return makeModel('combat_chip', { body: makePart(body) });
}

/* ============================================================================
 * 4. CORPORATE VAULT & NEUTRAL ROGUE GUARDS
 * ==========================================================================*/

function buildCorporateVault() {
  const body = new MeshBuilder();
  // Reinforced base plinth & armored cube bunker
  body.addBeveledBox(0, 0.18, 0, 3.4, 0.36, 3.4, 0.08, M.pad);
  body.addBeveledBox(0, 1.15, 0, 2.75, 1.72, 2.75, 0.14, M.steel);
  body.addBeveledBox(0, 2.08, 0, 2.35, 0.28, 2.35, 0.06, M.gunmetal);
  // Corner armored buttresses
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      body.addBeveledBox(sx * 1.24, 1.05, sz * 1.24, 0.54, 1.85, 0.54, 0.06, M.gunmetal);
    }
  }
  // Front heavy vault blast door + hazard chevron header
  body.addBeveledBox(0, 1.02, 1.38, 1.38, 1.4, 0.22, 0.05, M.chalk);
  body.addCylinder(0, 1.02, 1.5, 0.36, 0.36, 0.1, 8, { ...M.steel, axis: 'z' });
  body.addCylinder(0, 1.02, 1.54, 0.16, 0.16, 0.1, 8, { ...M.amberGlow, axis: 'z' });
  addHazardChevronStrip(body, 0, 1.86, 1.4, 1.95, 0.22, 0.12, 6, 'x');
  addHazardChevronStrip(body, 0, 1.86, -1.4, 1.95, 0.22, 0.12, 6, 'x');
  // Roof biometric security scanner dome
  body.addCylinder(0, 2.32, 0, 0.48, 0.62, 0.26, 8, M.recess);
  body.addBox(0, 2.48, 0, 0.32, 0.14, 0.32, M.neonRed);
  return makeModel('corporate_vault', { body: makePart(body) });
}

function buildRogueTurret() {
  const body = new MeshBuilder();
  body.addPrism(0, 0.18, 0, 8, 0.68, 0.92, 0.36, M.steel);
  body.addCylinder(0, 0.46, 0, 0.52, 0.58, 0.24, 8, M.gunmetal);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
    body.addBeveledBox(Math.cos(a) * 0.85, 0.14, Math.sin(a) * 0.85, 0.26, 0.26, 0.48, 0.03, {
      ...M.hazardYellow,
      rot: [0, -a, 0],
    });
  }

  const turretPivot: Vec3Tuple = [0, 0.64, 0];
  const turret = new MeshBuilder();
  turret.addBeveledBox(0, 0.2, -0.06, 0.78, 0.42, 0.92, 0.06, M.gunmetal);
  turret.addBox(0, 0.26, 0.41, 0.56, 0.14, 0.08, M.neonRed);
  turret.addBeveledBox(0, 0.44, -0.14, 0.62, 0.14, 0.58, 0.03, M.rust);

  const barrelPivot: Vec3Tuple = [0, 0.18, 0.36];
  const barrel = new MeshBuilder();
  for (const bx of [-0.18, 0.18]) {
    barrel.addCylinder(bx, 0, 0.34, 0.065, 0.075, 0.68, 8, { ...M.steel, axis: 'z' });
    barrel.addBox(bx, 0, 0.7, 0.12, 0.12, 0.14, M.recess);
  }

  return makeModel('rogue_turret', {
    body: makePart(body),
    turret: makePart(turret, turretPivot),
    barrel: makePart(barrel, barrelPivot, 'turret'),
  });
}

function buildSentryMech(): ModelDef<CpuMesh> {
  const buildLeg = (side: number) => {
    const leg = new MeshBuilder();
    leg.addCylinder(0, 0, 0, 0.14, 0.14, 0.2, 8, { ...M.steel, axis: 'x' });
    leg.addBeveledBox(0, -0.25, 0.08, 0.2, 0.52, 0.22, 0.03, { ...M.gunmetal, rot: [0.35, 0, 0] });
    leg.addBeveledBox(0, -0.68, -0.04, 0.18, 0.5, 0.2, 0.03, { ...M.steel, rot: [-0.35, 0, 0] });
    leg.addBeveledBox(0, -0.88, 0.04, 0.3, 0.14, 0.42, 0.03, M.gunmetal);
    return makePart(leg, [side * 0.4, 0.96, 0]);
  };

  const body = new MeshBuilder();
  body.addBeveledBox(0, 0.96, 0, 0.66, 0.22, 0.46, 0.04, M.steel);

  const turretPivot: Vec3Tuple = [0, 1.08, 0];
  const turret = new MeshBuilder();
  turret.addBeveledBox(0, 0.34, 0, 0.88, 0.62, 0.74, 0.08, M.gunmetal);
  turret.addBeveledBox(0, 0.62, -0.06, 0.66, 0.22, 0.56, 0.04, M.rust);
  // Crimson Cyclops optic slit
  turret.addBox(0, 0.44, 0.38, 0.58, 0.14, 0.08, M.recess);
  turret.addBox(0, 0.44, 0.41, 0.44, 0.08, 0.06, M.neonRed);
  // Shoulder armor & dual heavy rotary cannon arms
  for (const sx of [-1, 1]) {
    turret.addBeveledBox(sx * 0.58, 0.44, 0, 0.3, 0.34, 0.48, 0.04, M.hazardYellow);
    turret.addBeveledBox(sx * 0.62, 0.18, 0.22, 0.24, 0.24, 0.62, 0.03, M.steel);
    turret.addCylinder(sx * 0.62, 0.18, 0.66, 0.065, 0.075, 0.52, 8, { ...M.recess, axis: 'z' });
  }

  return makeModel('sentry_mech', {
    body: makePart(body),
    turret: makePart(turret, turretPivot),
    legL: buildLeg(-1),
    legR: buildLeg(1),
  });
}

/* ============================================================================
 * 5. FOUR NEUTRAL / CAPTURABLE TECH LANDMARKS
 * ==========================================================================*/

function buildOverwatchSpire() {
  const body = new MeshBuilder();
  body.addBeveledBox(0, 0.16, 0, 3.8, 0.32, 3.8, 0.08, M.pad);
  body.addPrism(0, 0.56, 0, 6, 1.15, 1.55, 0.52, M.concrete);
  // Lattice spire tower
  body.addPrism(0, 2.05, 0, 4, 0.48, 0.88, 2.55, M.gunmetal);
  body.addBeveledBox(0, 2.85, 0, 1.32, 0.34, 1.32, 0.05, M.faction1);
  body.addCylinder(0, 3.22, 0, 0.72, 0.72, 0.18, 12, M.cyanGlow);

  // Rotating sensor dish assembly
  const dish = new MeshBuilder();
  dish.addCylinder(0, 0.16, 0, 0.24, 0.3, 0.32, 8, M.steel);
  dish.addBeveledBox(0, 0.52, -0.08, 1.45, 0.86, 0.24, 0.06, { ...M.chalk, rot: [-0.42, 0, 0] });
  dish.addBox(0, 0.52, 0.06, 1.25, 0.62, 0.06, { ...M.faction2, rot: [-0.42, 0, 0] });
  dish.addCylinder(0, 0.72, 0.44, 0.05, 0.08, 0.65, 6, { ...M.cyanGlow, axis: 'z', rot: [-0.42, 0, 0] });

  return makeModel('overwatch_spire', {
    body: makePart(body),
    dish: makePart(dish, [0, 3.35, 0]),
  });
}

function buildNanoGantry() {
  const body = new MeshBuilder();
  body.addBeveledBox(0, 0.16, 0, 4.2, 0.32, 4.2, 0.08, M.pad);
  // Twin armored gantry pillars
  for (const sx of [-1.45, 1.45]) {
    body.addBeveledBox(sx, 1.45, 0, 0.62, 2.45, 1.25, 0.08, M.gunmetal);
    body.addBox(sx, 1.65, 0, 0.7, 0.32, 0.95, M.faction1);
    body.addBox(sx * 0.78, 1.25, 0, 0.12, 1.45, 0.42, M.greenGlow);
  }
  // Overhead bridge rail
  body.addBeveledBox(0, 2.75, 0, 3.8, 0.38, 1.12, 0.06, M.steel);
  body.addBox(0, 2.98, 0, 3.4, 0.14, 0.48, M.faction2);

  // Moving / oscillating repair crane head
  const crane = new MeshBuilder();
  crane.addBeveledBox(0, 0, 0, 0.92, 0.34, 0.88, 0.05, M.chalk);
  for (const sx of [-0.32, 0.32]) {
    crane.addCylinder(sx, -0.42, 0, 0.07, 0.1, 0.64, 6, M.steel);
    crane.addBox(sx, -0.76, 0, 0.16, 0.16, 0.16, M.greenGlow);
  }
  return makeModel('nano_gantry', {
    body: makePart(body),
    crane: makePart(crane, [0, 2.52, 0]),
  });
}

function buildSkydropPad() {
  const body = new MeshBuilder();
  // Wide octagonal orbital landing deck
  body.addPrism(0, 0.18, 0, 8, 2.15, 2.35, 0.36, M.pad);
  body.addPrism(0, 0.38, 0, 8, 1.75, 1.85, 0.08, M.asphalt);
  body.addCylinder(0, 0.43, 0, 1.25, 1.25, 0.04, 16, M.cyanGlow);
  body.addCylinder(0, 0.44, 0, 0.96, 0.96, 0.05, 16, M.recess);
  // 4 corner blast deflectors & approach lights
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
    const rx = Math.cos(a) * 1.92;
    const rz = Math.sin(a) * 1.92;
    body.addBeveledBox(rx, 0.62, rz, 0.95, 0.56, 0.24, 0.04, { ...M.faction1, rot: [0.42, -a + Math.PI * 0.5, 0] });
    body.addBox(Math.cos(a) * 1.55, 0.5, Math.sin(a) * 1.55, 0.22, 0.18, 0.22, M.amberGlow);
  }
  // Side telemetry mast
  body.addBeveledBox(-1.65, 1.05, -1.65, 0.42, 1.65, 0.42, 0.04, M.steel);
  const radar = new MeshBuilder();
  radar.addBox(0, 0.15, 0, 0.85, 0.16, 0.16, M.faction2);
  radar.addBox(0.38, 0.22, 0, 0.12, 0.22, 0.12, M.cyanGlow);
  return makeModel('skydrop_pad', {
    body: makePart(body),
    radar: makePart(radar, [-1.65, 1.92, -1.65]),
  });
}

function buildGeoReactor() {
  const body = new MeshBuilder();
  body.addBeveledBox(0, 0.16, 0, 4.0, 0.32, 4.0, 0.08, M.pad);
  body.addCylinder(0, 1.05, 0, 1.15, 1.38, 1.55, 10, M.gunmetal);
  body.addCylinder(0, 1.12, 0, 1.24, 1.24, 0.36, 10, M.faction1);
  // 4 heavy radiator cooling fins & glowing geothermal core vents
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    const fx = Math.cos(a) * 1.38;
    const fz = Math.sin(a) * 1.38;
    body.addBeveledBox(fx, 1.15, fz, 0.42, 1.55, 0.85, 0.05, { ...M.steel, rot: [0, -a + Math.PI * 0.5, 0] });
    body.addBox(Math.cos(a) * 1.18, 1.15, Math.sin(a) * 1.18, 0.16, 1.12, 0.22, {
      ...M.cyanGlow,
      rot: [0, -a + Math.PI * 0.5, 0],
    });
  }
  // Spinning top turbine rotor
  const turbine = new MeshBuilder();
  turbine.addCylinder(0, 0, 0, 0.42, 0.48, 0.26, 8, M.faction2);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    turbine.addBox(Math.cos(a) * 0.68, 0.04, Math.sin(a) * 0.68, 0.72, 0.12, 0.22, { ...M.chalk, rot: [0.35, -a, 0] });
  }
  return makeModel('geo_reactor', {
    body: makePart(body),
    turbine: makePart(turbine, [0, 1.98, 0]),
  });
}

/* ============================================================================
 * 6. MAGLEV TRAIN & WAYSTATION
 * ==========================================================================*/

function buildMaglevTrain() {
  const body = new MeshBuilder();
  // Sleek armored bullet-locomotive facing +Z
  body.addBeveledBox(0, 0.72, -0.25, 1.48, 0.82, 3.35, 0.14, M.steel);
  // Twin aerodynamic forward cowling & pointed nose prow
  body.addPrism(0, 0.66, 2.05, 4, 0.32, 1.02, 1.55, { ...M.chalk, axis: 'z', aspectX: 1.42, aspectZ: 0.78 });
  body.addBeveledBox(0, 0.42, 2.28, 1.24, 0.34, 0.95, 0.08, M.gunmetal);
  // Molded dorsal reactor turbine housing + cooling ribs
  body.addBeveledBox(0, 1.24, -0.35, 0.96, 0.28, 2.55, 0.06, M.rust);
  for (let i = -3; i <= 2; i++) {
    body.addBox(0, 1.4, i * 0.36 - 0.15, 0.68, 0.08, 0.18, M.gunmetal);
  }
  // Lateral induction fins & glowing cyan power busbars
  for (const sx of [-0.78, 0.78]) {
    body.addBeveledBox(sx, 0.66, -0.15, 0.16, 0.42, 3.0, 0.04, M.gunmetal);
    body.addBox(sx + Math.sign(sx) * 0.08, 0.72, -0.1, 0.05, 0.12, 2.75, M.cyanGlow);
    addHazardChevronStrip(body, sx, 0.44, 0.2, 2.5, 0.14, 0.05, 6, 'z');
  }
  // Panoramic recessed cyan sensor visor & dual high-intensity headlights
  body.addBox(0, 0.94, 1.62, 0.98, 0.2, 0.28, { ...M.cyanGlow, rot: [0.42, 0, 0] });
  body.addBox(-0.46, 0.48, 2.74, 0.24, 0.14, 0.14, M.amberGlow);
  body.addBox(0.46, 0.48, 2.74, 0.24, 0.14, 0.14, M.amberGlow);
  // Rear thruster vents & inter-car magnetic coupler
  body.addBox(0, 0.56, -2.02, 0.68, 0.28, 0.28, M.gunmetal);
  // Maglev underside levitation bogie skirts
  for (const sx of [-0.58, 0.58]) {
    body.addBox(sx, 0.22, -0.05, 0.28, 0.18, 3.1, M.gunmetal);
    body.addBox(sx, 0.1, -0.05, 0.22, 0.08, 2.9, M.cyanGlow);
  }
  return makeModel('maglev_train', { body: makePart(body) });
}

function buildMaglevCar() {
  const body = new MeshBuilder();
  // Articulated heavy armored Vitrix / Alloy reactor-freight coach
  body.addBeveledBox(0, 0.58, 0, 1.38, 0.52, 3.55, 0.1, M.steel);
  // Dual pressurized glow-core cargo containers + armored ribs
  for (const cz of [-0.88, 0.88]) {
    body.addCylinder(0, 1.02, cz, 0.46, 0.46, 1.32, 8, { ...M.gunmetal, axis: 'z' });
    body.addBox(0, 1.02, cz, 1.02, 0.28, 0.96, M.faction1);
    body.addBox(-0.54, 1.02, cz, 0.06, 0.18, 0.82, M.cyanGlow);
    body.addBox(0.54, 1.02, cz, 0.06, 0.18, 0.82, M.cyanGlow);
    body.addBox(0, 1.46, cz, 0.56, 0.12, 0.92, M.amberGlow);
  }
  // Inter-car bellows & hazard trim
  body.addBox(0, 0.68, 1.88, 0.82, 0.42, 0.24, M.gunmetal);
  body.addBox(0, 0.68, -1.88, 0.82, 0.42, 0.24, M.gunmetal);
  addHazardChevronStrip(body, -0.72, 0.52, 0, 3.1, 0.14, 0.05, 7, 'z');
  addHazardChevronStrip(body, 0.72, 0.52, 0, 3.1, 0.14, 0.05, 7, 'z');
  // Levitation skids
  for (const sx of [-0.56, 0.56]) {
    body.addBox(sx, 0.2, 0, 0.24, 0.16, 3.2, M.gunmetal);
    body.addBox(sx, 0.09, 0, 0.2, 0.08, 3.0, M.cyanGlow);
  }
  return makeModel('maglev_car', { body: makePart(body) });
}

function buildRailWaystation() {
  const body = new MeshBuilder();
  // Dual-sided futuristic transit terminal straddling the viaduct
  body.addBeveledBox(0, 0.28, 0, 3.4, 0.56, 5.4, 0.08, M.pad);
  body.addBeveledBox(0, 0.62, 0, 3.1, 0.14, 5.1, 0.03, M.concrete);
  // Twin flanking architectural canopy platforms
  for (const sx of [-1.82, 1.82]) {
    body.addBeveledBox(sx, 1.1, 0, 1.2, 0.92, 5.0, 0.06, M.gunmetal);
    body.addBox(sx - Math.sign(sx) * 0.52, 1.6, 0, 0.1, 0.14, 4.7, M.cyanGlow);
  }
  for (const sz of [-1.85, 0, 1.85]) {
    body.addBeveledBox(-1.95, 2.25, sz, 0.34, 2.4, 0.42, 0.04, M.steel);
    body.addBeveledBox(1.95, 2.25, sz, 0.34, 2.4, 0.42, 0.04, M.steel);
  }
  // Swept cantilevered skylight terminal roof & glowing team pylons
  body.addBeveledBox(0, 3.48, 0, 4.5, 0.28, 5.3, 0.06, M.steel);
  body.addBox(-2.18, 3.64, 0, 0.18, 0.16, 4.8, M.faction1);
  body.addBox(2.18, 3.64, 0, 0.18, 0.16, 4.8, M.faction1);
  // Overhead holographic departure bars
  body.addBox(0, 2.95, 2.58, 2.6, 0.32, 0.1, M.cyanGlow);
  body.addBox(0, 2.95, -2.58, 2.6, 0.32, 0.1, M.cyanGlow);
  // Freight crane pod
  body.addBeveledBox(-1.92, 1.85, -0.95, 0.78, 0.65, 0.95, 0.05, M.faction2);
  return makeModel('rail_waystation', { body: makePart(body) });
}

/* ============================================================================
 * 7. BRIDGES (SOLID, HOLO, KIOSK)
 * ==========================================================================*/

function buildBridgeSpanSolid() {
  const body = new MeshBuilder();
  // Standardized 5.6 wide (X) x 2.2 long (Z) modular span segment
  body.addBeveledBox(0, 0.22, 0, 5.6, 0.44, 2.2, 0.06, M.concrete);
  body.addBox(0, 0.46, 0, 4.4, 0.06, 2.18, M.asphalt);
  // Center dashed road markings
  body.addBox(0, 0.5, -0.55, 0.18, 0.03, 0.68, M.hazardYellow);
  body.addBox(0, 0.5, 0.55, 0.18, 0.03, 0.68, M.hazardYellow);
  // Heavy armored girder parapets & underside support piers
  for (const sx of [-2.48, 2.48]) {
    body.addBeveledBox(sx, 0.82, 0, 0.48, 0.82, 2.18, 0.05, M.gunmetal);
    body.addBox(sx, 1.26, 0, 0.54, 0.1, 2.2, M.steel);
    body.addBox(sx - Math.sign(sx) * 0.25, 0.86, 0, 0.06, 0.12, 1.75, M.amberGlow);
    body.addBeveledBox(sx * 0.85, -0.45, 0, 0.62, 1.1, 0.72, 0.05, M.steel);
  }
  return makeModel('bridge_span_solid', { body: makePart(body) });
}

function buildBridgeSpanHolo() {
  const body = new MeshBuilder();
  // Emitter side-rails + glowing translucent hard-light deck ribs
  for (const sx of [-2.48, 2.48]) {
    body.addBeveledBox(sx, 0.42, 0, 0.48, 0.68, 2.18, 0.05, M.steel);
    body.addBox(sx - Math.sign(sx) * 0.26, 0.45, 0, 0.08, 0.22, 1.95, M.holoTeam);
  }
  // Energy deck plates & transverse hard-light beams
  body.addBox(0, 0.36, 0, 4.48, 0.12, 2.1, M.holoTeam);
  for (const sz of [-0.72, 0, 0.72]) {
    body.addBox(0, 0.44, sz, 4.62, 0.06, 0.16, M.cyanGlow);
  }
  return makeModel('bridge_span_holo', { body: makePart(body) });
}

function buildBridgeKiosk() {
  const body = new MeshBuilder();
  body.addBeveledBox(0, 0.12, 0, 1.35, 0.24, 1.35, 0.04, M.pad);
  body.addBeveledBox(0, 0.78, -0.1, 0.92, 1.12, 0.76, 0.06, M.gunmetal);
  body.addBox(0, 0.96, 0.3, 0.68, 0.44, 0.1, { ...M.cyanGlow, rot: [-0.28, 0, 0] });
  body.addBox(0, 0.6, 0.36, 0.72, 0.14, 0.28, { ...M.faction1, rot: [0.35, 0, 0] });
  body.addCylinder(0.32, 1.62, -0.25, 0.03, 0.05, 0.68, 6, M.steel);
  body.addBox(0.32, 1.98, -0.25, 0.16, 0.16, 0.16, M.amberGlow);
  return makeModel('bridge_kiosk', { body: makePart(body) });
}

/* ============================================================================
 * 8. SACRED RESONATOR, GARRISON STRONGPOINT, COLLAPSIBLE GANTRY
 * ==========================================================================*/

function buildSacredResonator() {
  const body = new MeshBuilder();
  // Stepped monumental octagonal sanctuary plinth
  body.addPrism(0, 0.2, 0, 8, 2.05, 2.35, 0.4, M.pad);
  body.addPrism(0, 0.52, 0, 8, 1.55, 1.75, 0.26, M.steel);
  body.addCylinder(0, 0.68, 0, 0.95, 0.95, 0.08, 12, M.cyanGlow);
  // 4 inward-leaning obelisk resonance fins
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
    const fx = Math.cos(a) * 1.28;
    const fz = Math.sin(a) * 1.28;
    body.addBeveledBox(fx, 1.95, fz, 0.48, 2.65, 0.78, 0.06, { ...M.gunmetal, rot: [0, -a, 0.22] });
    body.addBox(Math.cos(a) * 1.05, 1.95, Math.sin(a) * 1.05, 0.14, 2.15, 0.26, { ...M.faction1, rot: [0, -a, 0.22] });
    body.addBox(Math.cos(a) * 0.88, 2.95, Math.sin(a) * 0.88, 0.16, 0.32, 0.16, M.cyanGlow);
  }

  // Hovering central rotating focus crystal prism
  const crystal = new MeshBuilder();
  addOctahedron(crystal, 0, 0, 0, 0.42, 0.82, M.cyanGlow);
  addOctahedron(crystal, 0, 0, 0, 0.46, 0.2, M.goldGlow);

  return makeModel('sacred_resonator', {
    body: makePart(body),
    crystal: makePart(crystal, [0, 2.45, 0]),
  });
}

function buildGarrisonStrongpoint() {
  const body = new MeshBuilder();
  body.addBeveledBox(0, 0.16, 0, 4.0, 0.32, 4.0, 0.08, M.pad);
  // Sloped armored pillbox walls
  body.addPrism(0, 0.95, 0, 4, 1.55, 1.95, 1.32, { ...M.concrete, aspectX: 1.0, aspectZ: 1.0 });
  body.addBeveledBox(0, 1.68, 0, 2.65, 0.28, 2.65, 0.06, M.gunmetal);
  // Roof parapet battlements
  for (const sx of [-1.18, 1.18]) {
    body.addBeveledBox(sx, 1.96, 0, 0.24, 0.34, 2.55, 0.03, M.steel);
  }
  for (const sz of [-1.18, 1.18]) {
    body.addBeveledBox(0, 1.96, sz, 2.55, 0.34, 0.24, 0.03, M.steel);
  }
  // 4-sided recessed firing embrasure slits (glowing when garrisoned via faction/emissive)
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    const wx = Math.sin(a) * 1.68;
    const wz = Math.cos(a) * 1.68;
    body.addBox(wx, 1.12, wz, 1.45, 0.26, 0.16, { ...M.recess, rot: [0, a, 0] });
    body.addBox(Math.sin(a) * 1.72, 1.12, Math.cos(a) * 1.72, 1.24, 0.12, 0.1, { ...M.amberGlow, rot: [0, a, 0] });
  }
  // Banner mast
  body.addCylinder(-1.15, 2.55, -1.15, 0.04, 0.06, 1.45, 6, M.steel);
  body.addBox(-0.78, 3.02, -1.15, 0.72, 0.42, 0.06, M.faction1);
  return makeModel('garrison_strongpoint', { body: makePart(body) });
}

function buildCollapsibleGantry() {
  const body = new MeshBuilder();
  // Twin heavy roadside lattice pillars spanning ~8 units
  for (const sx of [-3.65, 3.65]) {
    body.addBeveledBox(sx, 0.22, 0, 1.05, 0.44, 1.45, 0.06, M.concrete);
    body.addBeveledBox(sx, 1.95, 0, 0.64, 3.25, 0.74, 0.06, M.gunmetal);
    addHazardChevronStrip(body, sx, 0.85, 0.39, 0.62, 0.34, 0.05, 4, 'x');
    addHazardChevronStrip(body, sx, 0.85, -0.39, 0.62, 0.34, 0.05, 4, 'x');
  }
  // Overhead steel highway truss & massive neon holo-billboard
  body.addBeveledBox(0, 3.45, 0, 8.2, 0.56, 0.78, 0.06, M.steel);
  body.addBeveledBox(0, 4.18, 0, 6.4, 1.15, 0.28, 0.05, M.gunmetal);
  body.addBox(0, 4.18, 0.16, 5.8, 0.86, 0.08, M.magentaGlow);
  body.addBox(0, 4.18, -0.16, 5.8, 0.86, 0.08, M.cyanGlow);
  addHazardChevronStrip(body, 0, 3.45, 0.41, 7.2, 0.2, 0.05, 12, 'x');
  return makeModel('collapsible_gantry', { body: makePart(body) });
}

export function buildExpansionModels(): ModelMap<CpuMesh> {
  return {
    orbital_freighter: buildOrbitalFreighter(),
    crashed_hulk_bow: buildCrashedHulkBow(),
    crashed_hulk_mid: buildCrashedHulkMid(),
    crashed_hulk_stern: buildCrashedHulkStern(),
    singularity_core: buildSingularityCore(),
    core_socket_ring: buildCoreSocketRing(),
    supply_drop_pod: buildSupplyDropPod(),
    alloy_pallet: buildAlloyPallet(),
    vitrix_canister: buildVitrixCanister(),
    nano_kit: buildNanoKit(),
    combat_chip: buildCombatChip(),
    corporate_vault: buildCorporateVault(),
    rogue_turret: buildRogueTurret(),
    sentry_mech: buildSentryMech(),
    overwatch_spire: buildOverwatchSpire(),
    nano_gantry: buildNanoGantry(),
    skydrop_pad: buildSkydropPad(),
    geo_reactor: buildGeoReactor(),
    maglev_train: buildMaglevTrain(),
    maglev_car: buildMaglevCar(),
    rail_waystation: buildRailWaystation(),
    bridge_span_solid: buildBridgeSpanSolid(),
    bridge_span_holo: buildBridgeSpanHolo(),
    bridge_kiosk: buildBridgeKiosk(),
    sacred_resonator: buildSacredResonator(),
    garrison_strongpoint: buildGarrisonStrongpoint(),
    collapsible_gantry: buildCollapsibleGantry(),
  };
}
