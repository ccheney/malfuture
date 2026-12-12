/**
 * Procedural Moebius / Ligne-Claire 3D Models for MALFUTURE Expansion.
 * Uses MeshBuilder 14-float flat-shaded comic vertex layout and PALETTE materials.
 */

import { relicSites } from './environment/sites/relics.js';
import { supplyCaches } from './environment/sites/caches.js';
import { securitySites } from './environment/sites/security.js';
import { technologySites, transferStation } from './environment/sites/technology.js';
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
  faction1: { color: PALETTE.factions.ironbloom.primary, specHatch: 0.62, emissive: 0.0, factionMask: 1.0 },
  cyanGlow: { color: PALETTE.vitrix.voltaicMid, specHatch: 0.8, emissive: 1.45, factionMask: 0.0 },
  amberGlow: { color: PALETTE.fx.explosionCore, specHatch: 0.6, emissive: 1.4, factionMask: 0.0 },
  orangeGlow: { color: PALETTE.fx.explosionOrange, specHatch: 0.55, emissive: 1.55, factionMask: 0.0 },
  magentaGlow: { color: hexToRgb('#ff38a8'), specHatch: 0.75, emissive: 1.45, factionMask: 0.0 },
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
  'recon_burst',
  'droid_squad',
  'corporate_vault',
  'rogue_turret',
  'sentry_mech',
  'overwatch_spire',
  'nano_gantry',
  'skydrop_pad',
  'geo_reactor',
  'watch_post',
  'substation',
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

/* ============================================================================
 * ORBITAL FREIGHTER + 3-PIECE CRASHED HULK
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
 * MAGLEV TRAIN & WAYSTATION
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

/* ============================================================================
 * BRIDGES (SOLID, HOLO, KIOSK)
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
    ...relicSites(),
    ...supplyCaches(),
    ...securitySites(),
    ...technologySites(),
    maglev_train: buildMaglevTrain(),
    maglev_car: buildMaglevCar(),
    rail_waystation: transferStation(),
    bridge_span_solid: buildBridgeSpanSolid(),
    bridge_span_holo: buildBridgeSpanHolo(),
    bridge_kiosk: buildBridgeKiosk(),
    collapsible_gantry: buildCollapsibleGantry(),
  };
}
