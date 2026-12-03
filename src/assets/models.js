/**
 * Procedural 3D model library for POSTFLESH (Moebius / Ligne-Claire Cyberpunk RTS).
 * Contains 14 buildings (yard + 13 buildable), 10 units, 3 crystals, and 6 lush props.
 * Every mesh uses the 14-float flat-shaded comic vertex layout from MeshBuilder.
 */

import { TILE_SIZE, SeededRNG } from '../engine/math.js';
import { MeshBuilder } from '../engine/meshBuilder.js';
import { PALETTE, hexToRgb } from './palette.js';
import { buildFactionBuildings } from './factionBuildings.js';
import { buildFactionUnits } from './factionUnits.js';
import { buildExpansionModels } from './expansionModels.js';
import { buildWave2Models } from './wave2Models.js';
import { buildWave4CityProps } from './cityPropsWave4.js';
import { buildWave5CityProps } from './cityPropsWave5.js';
import { enhanceBuildingsForWave4Scale } from './buildingScaleWave4.js';

const M = {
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
  faction2: { color: PALETTE.factions.ironbloom.secondary, specHatch: 0.60, emissive: 0.0, factionMask: 2.0 },
  faction1Matte: { color: PALETTE.factions.ironbloom.primary, specHatch: 0.08, emissive: 0.0, factionMask: 1.0 },
  faction2Matte: { color: PALETTE.factions.ironbloom.secondary, specHatch: 0.08, emissive: 0.0, factionMask: 2.0 },
  cyanGlow: { color: PALETTE.vitrix.voltaicMid, specHatch: 0.80, emissive: 1.40, factionMask: 0.0 },
  cyanSoft: { color: PALETTE.vitrix.voltaicDeep, specHatch: 0.70, emissive: 0.95, factionMask: 0.0 },
  greenGlow: { color: PALETTE.vitrix.viridianMid, specHatch: 0.75, emissive: 0.78, factionMask: 0.0 },
  greenMid: { color: PALETTE.vitrix.viridianDeep, specHatch: 0.75, emissive: 0.45, factionMask: 0.0 },
  amberGlow: { color: PALETTE.fx.explosionCore, specHatch: 0.60, emissive: 1.35, factionMask: 0.0 },
  neonRed: { color: PALETTE.fx.attackRed, specHatch: 0.50, emissive: 1.45, factionMask: 0.0 },
  redNeon: { color: hexToRgb('#ff4838'), specHatch: 0.40, emissive: 1.1, factionMask: 0.0 },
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

function scaleBuilder(mb, sx, sy = sx, sz = sx) {
  const scaled = new MeshBuilder();
  scaled.merge(mb, 0, 0, 0, 0, 0, 0, sx, sy, sz);
  return scaled;
}

function makePart(builder, pivot = [0, 0, 0], parent = null) {
  return { mesh: builder.build(), pivot, parent };
}

function makeModel(id, parts, extra = {}) {
  return {
    id,
    parts,
    mesh: parts.body ? parts.body.mesh : null,
    ...extra,
  };
}

function addConcretePad(mb, wTiles, hTiles) {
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
function addFoliageCluster(mb, cx, cy, cz, radius = 0.72, opts = {}) {
  const rng = new SeededRNG(opts.seed !== undefined ? opts.seed : 9001);
  const puffs = opts.puffCount !== undefined ? opts.puffCount : 6;
  const squash = opts.squash !== undefined ? opts.squash : 0.88;

  const addDome = (px, py, pz, pr, mat, rotY) => {
    const sub = new MeshBuilder();
    const h = pr * 1.12 * squash;
    sub.addPrism(0, -h * 0.20, 0, 7, pr, pr * 0.68, h * 0.44, {
      ...mat, capTop: false,
    });
    sub.addPrism(0, h * 0.20, 0, 7, pr * 0.50, pr, h * 0.44, {
      ...mat, capBottom: false,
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
    const mat = py > cy + radius * 0.20 ? M.foliageSun
      : (i % 3 === 0 ? M.foliageDeep : (i % 2 === 0 ? M.foliageMid : M.foliageOlive));
    addDome(cx + Math.cos(a) * dist, py, cz + Math.sin(a) * dist, pr, mat, rng.range(0, 6.28));
  }
  return mb;
}

/**
 * Adds small organic olive moss/bush tufts along concrete pad corners.
 */
function addPadMossCorners(mb, wTiles, hTiles, y0, seed = 313, corners = null) {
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
function addPipeBundle(mb, x, yStart, yEnd, z, count = 3, radius = 0.042, spacing = 0.11, axis = 'x', mat = M.steel) {
  const h = Math.abs(yEnd - yStart);
  const midY = (yStart + yEnd) * 0.5;
  const halfSpan = ((count - 1) * spacing) * 0.5;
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
function addSlitWindow(mb, cx, cy, cz, w, h, d, glowMat = M.cyanGlow, rotY = 0) {
  mb.addBox(cx, cy, cz, w, h, d, { ...M.recess, rot: [0, rotY, 0] });
  const fx = Math.sin(rotY) * (d * 0.35);
  const fz = Math.cos(rotY) * (d * 0.35);
  mb.addBox(cx + fx, cy, cz + fz, w * 0.84, h * 0.56, d * 0.65, { ...glowMat, rot: [0, rotY, 0] });
}

/**
 * Adds a cantilevered Moebius yellow/vermilion control cabin with recessed window & support struts.
 */
function addCantileverCabin(mb, cx, cy, cz, w, h, d, cabinMat = M.faction2, windowMat = M.cyanGlow, facing = '+z') {
  mb.addBeveledBox(cx, cy, cz, w, h, d, 0.05, cabinMat);
  // Roof cap & trim rail
  mb.addBeveledBox(cx, cy + h * 0.5 + 0.04, cz, w + 0.06, 0.08, d + 0.06, 0.02, M.gunmetal);
  // Support struts underneath
  const off = Math.min(w, d) * 0.32;
  if (facing === '+z' || facing === '-z') {
    const sz = facing === '+z' ? -1 : 1;
    for (const sx of [-1, 1]) {
      mb.addPipe([[cx + sx * off, cy - h * 0.45, cz + sz * d * 0.2], [cx + sx * off, cy - h * 0.88, cz + sz * d * 0.55]], 0.04, 6, M.steel);
    }
    const wz = cz + (facing === '+z' ? d * 0.49 : -d * 0.49);
    addSlitWindow(mb, cx, cy + h * 0.06, wz, w * 0.72, h * 0.34, 0.08, windowMat, 0);
  } else {
    const sx = facing === '+x' ? -1 : 1;
    for (const sz of [-1, 1]) {
      mb.addPipe([[cx + sx * w * 0.2, cy - h * 0.45, cz + sz * off], [cx + sx * w * 0.55, cy - h * 0.88, cz + sz * off]], 0.04, 6, M.steel);
    }
    const wx = cx + (facing === '+x' ? w * 0.49 : -w * 0.49);
    addSlitWindow(mb, wx, cy + h * 0.06, cz, d * 0.72, h * 0.34, 0.08, windowMat, Math.PI * 0.5);
  }
}

/**
 * Adds a thin roof safety railing along a line segment from (x0,z0) to (x1,z1).
 */
function addRoofRailing(mb, x0, z0, x1, z1, y, height = 0.18, mat = M.steel) {
  const len = Math.hypot(x1 - x0, z1 - z0);
  const posts = Math.max(2, Math.round(len / 0.55) + 1);
  for (let i = 0; i < posts; i++) {
    const t = i / (posts - 1);
    mb.addCylinder(x0 + (x1 - x0) * t, y + height * 0.5, z0 + (z1 - z0) * t, 0.02, 0.02, height, 5, mat);
  }
  mb.addPipe([[x0, y + height, z0], [x1, y + height, z1]], 0.022, 5, mat);
}

function addHazardStrip(mb, cx, cy, cz, totalLen, h, thick, segments = 6, axis = 'x') {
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

function addLatticeLeg(mb, x, z, baseY, topY, span, opts) {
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
    mb.addPipe([[x - s, y0, z - s], [x + s, y1, z - s]], braceRadius, 6, opts);
    mb.addPipe([[x + s, y0, z + s], [x - s, y1, z + s]], braceRadius, 6, opts);
    mb.addPipe([[x - s, y0, z - s], [x - s, y1, z + s]], braceRadius, 6, opts);
    mb.addPipe([[x + s, y0, z + s], [x + s, y1, z - s]], braceRadius, 6, opts);
    mb.addBox(x, y1, z, span + postSize * 0.75, Math.max(0.07, braceRadius * 1.45), span + postSize * 0.75, opts);
  }
}

/* ============================================================================
 * 14 BUILDINGS (yard + 13 buildable RTS structures)
 * ==========================================================================*/

function buildYard() {
  const body = new MeshBuilder();
  const y0 = addConcretePad(body, 3, 3);

  // Left-front heavy command hub
  body.addBeveledBox(-1.15, y0 + 0.52, 0.25, 2.35, 1.04, 2.75, 0.10, M.gunmetal);
  body.addPrism(-1.15, y0 + 1.30, 0.05, 4, 0.85, 1.20, 0.56, {
    ...M.gunmetal, aspectX: 0.92, aspectZ: 1.05,
  });
  body.addBox(-1.15, y0 + 1.24, 0.98, 1.15, 0.24, 0.18, { ...M.cyanGlow, rot: [-0.42, 0, 0] });

  // Cantilevered yellow control cabin overlooking gantry bay (+X side)
  addCantileverCabin(body, 0.18, y0 + 0.96, 0.35, 0.74, 0.52, 0.92, M.faction2, M.cyanGlow, '+x');

  // Front armored airlock vestibule + recessed slits
  body.addBeveledBox(-1.05, y0 + 0.42, 1.68, 1.10, 0.84, 0.62, 0.07, M.concrete);
  body.addBox(-1.05, y0 + 0.34, 1.98, 0.58, 0.64, 0.08, M.recess);
  addSlitWindow(body, -1.96, y0 + 0.64, 1.62, 0.42, 0.14, 0.06, M.amberGlow, 0);

  // Side vent, vertical pipe bundles & auxiliary power units
  body.addBeveledBox(-2.22, y0 + 0.36, 0.40, 0.55, 0.72, 1.45, 0.05, M.concrete);
  addPipeBundle(body, -2.35, y0 + 0.08, y0 + 1.12, -0.58, 3, 0.042, 0.11, 'z', M.steel);
  body.addBeveledBox(-1.30, y0 + 0.38, -1.55, 1.75, 0.76, 1.05, 0.06, M.steel);
  addPipeBundle(body, -0.52, y0 + 0.08, y0 + 1.05, -2.08, 3, 0.045, 0.12, 'x', M.chalk);

  // Roof railings & exhaust stacks on command hub
  addRoofRailing(body, -1.95, -0.78, -0.35, -0.78, y0 + 1.56, 0.18, M.steel);
  body.addCylinder(-1.82, y0 + 1.62, -0.45, 0.07, 0.09, 0.46, 8, M.gunmetal);
  body.addCylinder(-2.42, y0 + 0.85, -0.25, 0.03, 0.05, 1.55, 6, M.steel);
  body.addCylinder(-2.28, y0 + 0.65, -0.75, 0.025, 0.04, 1.15, 6, M.steel);

  // Right-side tall industrial gantry crane (Faction Primary)
  const gantryX = 1.45;
  const gantryH = 2.95;
  const gantryLegOpts = { ...M.faction1, postSize: 0.14, braceRadius: 0.055 };
  addLatticeLeg(body, gantryX, -1.75, y0, y0 + gantryH, 0.44, gantryLegOpts);
  addLatticeLeg(body, gantryX, 1.75, y0, y0 + gantryH, 0.44, gantryLegOpts);
  body.addBeveledBox(gantryX, y0 + 0.10, -1.75, 0.68, 0.20, 0.68, 0.04, M.gunmetal);
  body.addBeveledBox(gantryX, y0 + 0.10, 1.75, 0.68, 0.20, 0.68, 0.04, M.gunmetal);
  body.addBeveledBox(gantryX - 0.16, y0 + gantryH + 0.16, 0, 0.18, 0.32, 4.15, 0.03, M.faction1);
  body.addBeveledBox(gantryX + 0.16, y0 + gantryH + 0.16, 0, 0.18, 0.32, 4.15, 0.03, M.faction1);
  body.addBeveledBox(gantryX, y0 + gantryH + 0.34, 0, 0.62, 0.09, 4.22, 0.02, M.faction1);
  body.addBeveledBox(gantryX, y0 + gantryH + 0.35, -2.01, 0.65, 0.11, 0.22, 0.02, M.faction2);
  body.addBeveledBox(gantryX, y0 + gantryH + 0.35, 2.01, 0.65, 0.11, 0.22, 0.02, M.faction2);

  // Material bay crates on right pad
  body.addBeveledBox(0.85, y0 + 0.26, 0.15, 0.95, 0.52, 1.25, 0.05, M.steel);
  body.addBeveledBox(0.85, y0 + 0.24, -1.05, 0.78, 0.48, 0.78, 0.04, M.faction2);

  // Corner moss clusters
  addPadMossCorners(body, 3, 3, y0, 111);

  // Rotating radar dish part
  const radarPivot = [-1.15, y0 + 1.62, -0.10];
  const radar = new MeshBuilder();
  radar.addCylinder(0, 0.12, 0, 0.16, 0.22, 0.24, 8, M.steel);
  radar.addBox(0, 0.30, 0, 0.14, 0.20, 0.20, M.gunmetal);
  radar.addPrism(0, 0.56, 0.14, 10, 0.62, 0.16, 0.22, { ...M.chalk, rot: [0.95, 0, 0] });
  radar.addCylinder(0, 0.70, 0.34, 0.03, 0.05, 0.42, 6, { ...M.steel, rot: [0.95, 0, 0] });
  radar.addCylinder(0, 0.76, 0.42, 0.06, 0.06, 0.08, 6, M.cyanGlow);

  // Overhead gantry crane trolley + hook part
  const cranePivot = [gantryX, y0 + gantryH + 0.05, 0];
  const crane = new MeshBuilder();
  crane.addBeveledBox(0, 0.28, 0, 0.68, 0.26, 0.62, 0.04, M.faction2);
  crane.addCylinder(0, -0.35, 0, 0.025, 0.025, 1.15, 6, M.steel);
  crane.addBeveledBox(0, -0.96, 0, 0.22, 0.18, 0.16, 0.03, M.faction1);
  crane.addBox(0, -1.12, 0.04, 0.08, 0.18, 0.14, M.gunmetal);

  return makeModel('yard', {
    body: makePart(body),
    radar: makePart(radar, radarPivot),
    crane: makePart(crane, cranePivot),
  }, { w: 3, h: 3 });
}

function buildPower() {
  const body = new MeshBuilder();
  const y0 = addConcretePad(body, 2, 2);

  const addCoolingTower = (tx, tz, totalH, rBot) => {
    const rWaist = rBot * 0.62;
    const rTop = rBot * 0.72;
    const hLower = totalH * 0.58;
    const hUpper = totalH * 0.42;
    body.addCylinder(tx, y0 + 0.10, tz, rBot * 1.08, rBot * 1.14, 0.20, 14, M.gunmetal);
    body.addCylinder(tx, y0 + 0.20 + hLower * 0.5, tz, rWaist, rBot, hLower, 14, M.pad);
    body.addCylinder(tx, y0 + 0.20 + hLower + hUpper * 0.5, tz, rTop, rWaist, hUpper, 14, M.pad);
    body.addCylinder(tx, y0 + 0.20 + totalH * 0.80, tz, rTop * 0.99, rTop * 0.95, 0.22, 14, M.faction2);
    body.addCylinder(tx, y0 + 0.20 + totalH + 0.06, tz, rTop * 1.05, rTop * 1.02, 0.12, 14, M.gunmetal);
    body.addCylinder(tx, y0 + 0.20 + totalH + 0.04, tz, rTop * 0.82, rTop * 0.82, 0.16, 12, M.recess);
  };

  addCoolingTower(-0.78, -0.58, 2.05, 0.74);
  addCoolingTower(0.68, -0.82, 2.38, 0.78);

  // Exterior pipe bundles & overhead manifold between towers and turbine hall
  addPipeBundle(body, -1.48, y0 + 0.10, y0 + 1.45, -0.35, 3, 0.04, 0.10, 'z', M.steel);
  body.addPipe([[-0.78, y0 + 1.12, -0.10], [-0.15, y0 + 1.12, 0.28], [0.22, y0 + 0.96, 0.45]], 0.11, 8, M.faction1);

  // Front turbine generator hall + cantilevered monitor booth
  body.addBeveledBox(0.18, y0 + 0.48, 0.62, 1.95, 0.96, 1.50, 0.10, M.gunmetal);
  body.addBox(0.32, y0 + 0.52, 1.38, 0.22, 0.74, 0.08, M.faction2);
  body.addBox(0.86, y0 + 0.52, 1.38, 0.22, 0.74, 0.08, M.faction2);
  addSlitWindow(body, 0.59, y0 + 0.64, 1.38, 0.28, 0.14, 0.06, M.amberGlow, 0);
  addCantileverCabin(body, 1.24, y0 + 0.76, 0.48, 0.48, 0.44, 0.72, M.faction1, M.cyanGlow, '+x');
  addRoofRailing(body, -0.65, 1.32, 1.05, 1.32, y0 + 0.96, 0.16, M.steel);

  // Front-left angled intake turbine shroud + glowing cyan fan
  body.addCylinder(-0.82, y0 + 0.48, 0.96, 0.54, 0.58, 0.45, 12, {
    ...M.steel, rot: [Math.PI * 0.45, -0.45, 0],
  });
  body.addCylinder(-0.92, y0 + 0.50, 1.12, 0.38, 0.38, 0.10, 12, {
    ...M.cyanGlow, rot: [Math.PI * 0.45, -0.45, 0],
  });

  body.addCylinder(0.45, y0 + 1.00, 0.56, 0.68, 0.74, 0.20, 14, M.steel);
  addPadMossCorners(body, 2, 2, y0, 212);

  // Spinning top turbine ring part
  const ringPivot = [0.45, y0 + 1.08, 0.56];
  const ring = new MeshBuilder();
  ring.addCylinder(0, 0, 0, 0.54, 0.54, 0.10, 14, M.greenGlow);
  ring.addCylinder(0, 0.04, 0, 0.18, 0.20, 0.14, 10, M.steel);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    ring.addBox(Math.cos(a) * 0.34, 0.04, Math.sin(a) * 0.34, 0.26, 0.05, 0.08, {
      ...M.cyanGlow, rot: [0.35, -a, 0],
    });
  }

  return makeModel('power', {
    body: makePart(body),
    ring: makePart(ring, ringPivot),
  }, { w: 2, h: 2 });
}

function buildRefinery() {
  const body = new MeshBuilder();
  const y0 = addConcretePad(body, 3, 2);

  // Main crusher hall on left-center (bold vermilion/faction1 industrial hull like ref_user_rts_valley.jpg)
  body.addBeveledBox(-0.82, y0 + 0.58, -0.10, 2.95, 1.16, 2.80, 0.12, M.gunmetal);
  body.addBeveledBox(-0.82, y0 + 1.32, -0.10, 2.75, 0.44, 2.52, 0.08, M.faction1);
  body.addPrism(-0.82, y0 + 1.70, -0.10, 4, 0.78, 1.16, 0.36, {
    ...M.steel, aspectX: 1.05, aspectZ: 1.02,
  });

  // Roof exterior structural ribs, railings & exhaust stacks
  for (const rz of [-1.05, -0.35, 0.35, 1.05]) {
    body.addBox(-0.82, y0 + 1.42, rz - 0.10, 2.65, 0.18, 0.12, M.steel);
  }
  body.addBox(-1.35, y0 + 1.88, -0.30, 0.52, 0.10, 0.65, M.greenGlow);
  body.addBox(-0.35, y0 + 1.88, -0.30, 0.52, 0.10, 0.65, M.greenGlow);
  addRoofRailing(body, -2.15, 1.12, 0.45, 1.12, y0 + 1.54, 0.18, M.steel);
  body.addCylinder(-2.05, y0 + 1.85, -0.88, 0.08, 0.10, 0.75, 8, M.steel);
  body.addCylinder(-1.82, y0 + 1.75, -0.88, 0.06, 0.08, 0.55, 8, M.gunmetal);

  // Iconic cantilevered yellow control cabin jutting out front-left (matching ref_user_rts_valley.jpg!)
  addCantileverCabin(body, -2.38, y0 + 1.04, 0.25, 0.78, 0.72, 1.12, M.faction2, M.cyanGlow, '-x');
  // Dense vertical exterior pipe bundles along crusher wall
  addPipeBundle(body, -2.32, y0 + 0.08, y0 + 1.48, -0.68, 4, 0.045, 0.11, 'z', M.steel);
  addPipeBundle(body, -0.15, y0 + 0.08, y0 + 1.45, 1.34, 3, 0.04, 0.11, 'x', M.gunmetal);
  addSlitWindow(body, 0.25, y0 + 0.88, 1.32, 0.54, 0.16, 0.08, M.redNeon, 0);

  // Front recessed harvester garage bay
  body.addBeveledBox(-1.25, y0 + 0.45, 1.32, 1.45, 0.90, 0.36, 0.06, M.steel);
  body.addBox(-1.25, y0 + 0.36, 1.48, 0.92, 0.68, 0.10, M.recess);
  body.addBox(-1.25, y0 + 0.82, 1.50, 0.96, 0.12, 0.08, M.faction2);

  // Right-side harvester docking ramp extending forward (+Z)
  body.addBox(1.38, y0 + 0.08, 0.72, 1.52, 0.14, 2.15, M.asphalt);
  body.addBeveledBox(0.68, y0 + 0.22, 0.85, 0.18, 0.36, 1.95, 0.03, M.concrete);
  body.addBeveledBox(2.08, y0 + 0.22, 0.85, 0.18, 0.36, 1.95, 0.03, M.concrete);
  body.addBox(0.68, y0 + 0.42, -0.05, 0.16, 0.76, 1.15, M.recess);

  // Tall steel lattice tower at back-right supporting elevated crystal hopper
  const hopX = 1.68, hopZ = -0.88;
  addLatticeLeg(body, hopX, hopZ, y0, y0 + 1.68, 1.15, M.steel);
  body.addBeveledBox(hopX, y0 + 1.74, hopZ, 1.58, 0.14, 1.48, 0.04, M.gunmetal);

  body.addPrism(hopX, y0 + 2.16, hopZ, 6, 0.54, 0.36, 0.72, M.gunmetal);
  body.addPrism(hopX, y0 + 2.48, hopZ, 6, 0.56, 0.54, 0.16, M.gunmetal);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    body.addBox(hopX + Math.cos(a) * 0.54, y0 + 2.48, hopZ + Math.sin(a) * 0.54, 0.08, 0.18, 0.08, {
      ...M.faction2, rot: [0, -a, 0],
    });
  }
  body.addCrystalCluster(hopX, y0 + 2.52, hopZ, 5, 0.55, 1.15, {
    seed: 707, coreColor: PALETTE.vitrix.viridianCore, midColor: PALETTE.vitrix.viridianMid,
    deepColor: PALETTE.vitrix.viridianDeep, emissive: 1.45,
  });

  body.addPipe([[hopX - 0.35, y0 + 1.85, hopZ], [0.55, y0 + 1.35, -0.45], [-0.15, y0 + 1.15, -0.45]], 0.14, 8, M.faction1);
  addPadMossCorners(body, 3, 2, y0, 314);

  const beaconPivot = [-1.82, y0 + 1.78, 0.45];
  const beacon = new MeshBuilder();
  beacon.addCylinder(0, 0.12, 0, 0.08, 0.12, 0.24, 8, M.steel);
  beacon.addCylinder(0, 0.30, 0, 0.12, 0.14, 0.18, 8, M.amberGlow);

  return makeModel('refinery', {
    body: makePart(body),
    beacon: makePart(beacon, beaconPivot),
  }, { w: 3, h: 2 });
}

function buildSilo() {
  const body = new MeshBuilder();
  const y0 = addConcretePad(body, 2, 2);

  const cargoPivot = [0, y0 + 0.18, 0];
  const cargo = new MeshBuilder();

  const offsets = [
    [-0.82, -0.82],
    [0.82, -0.82],
    [-0.82, 0.82],
    [0.82, 0.82],
  ];

  for (let i = 0; i < offsets.length; i++) {
    const [tx, tz] = offsets[i];
    body.addCylinder(tx, y0 + 0.16, tz, 0.62, 0.68, 0.32, 12, M.gunmetal);
    body.addCylinder(tx, y0 + 1.72, tz, 0.54, 0.64, 0.30, 12, M.gunmetal);
    body.addCylinder(tx, y0 + 1.92, tz, 0.38, 0.48, 0.14, 10, M.steel);
    body.addCylinder(tx, y0 + 0.34, tz, 0.64, 0.64, 0.08, 12, M.faction2);

    for (let r = 0; r < 4; r++) {
      const a = (r / 4) * Math.PI * 2 + Math.PI * 0.25;
      body.addBox(tx + Math.cos(a) * 0.56, y0 + 0.96, tz + Math.sin(a) * 0.56, 0.12, 1.32, 0.12, M.steel);
    }

    cargo.addCylinder(tx, 0.64, tz, 0.44, 0.44, 1.24, 10, M.greenMid);
    cargo.addCrystalCluster(tx, 0.08, tz, 4, 0.32, 1.15, {
      seed: 200 + i * 31, emissive: 1.4,
    });
  }

  // Central cross-manifold + vertical conduit pipes & gauge slits
  body.addBox(0, y0 + 0.95, 0, 1.45, 0.24, 0.36, M.steel);
  body.addBox(0, y0 + 0.95, 0, 0.36, 0.24, 1.45, M.steel);
  body.addCylinder(0, y0 + 1.14, 0, 0.22, 0.26, 0.28, 8, M.faction1);
  addPipeBundle(body, 0, y0 + 0.10, y0 + 1.05, 1.42, 2, 0.04, 0.12, 'x', M.gunmetal);
  addSlitWindow(body, 0, y0 + 0.95, 0.20, 0.24, 0.10, 0.04, M.amberGlow, 0);
  addRoofRailing(body, -0.58, -1.35, 0.58, -1.35, y0 + 1.86, 0.16, M.steel);
  addPadMossCorners(body, 2, 2, y0, 415);

  return makeModel('silo', {
    body: makePart(body),
    cargo: makePart(cargo, cargoPivot),
  }, { w: 2, h: 2 });
}

function buildExtractor() {
  const body = new MeshBuilder();
  const y0 = addConcretePad(body, 2, 2);

  // Heavy industrial scrap smelter hall
  body.addBeveledBox(-0.36, y0 + 0.56, 0.08, 1.85, 1.12, 2.25, 0.06, M.gunmetal);
  body.addBeveledBox(0.76, y0 + 0.44, 0.34, 1.05, 0.88, 1.48, 0.05, M.faction1);
  // Molten amber furnace crucible & glowing core window
  body.addPrism(0.78, y0 + 1.04, -0.48, 8, 0.62, 0.72, 0.56, M.steel);
  body.addCylinder(0.78, y0 + 1.24, -0.48, 0.38, 0.44, 0.28, 10, M.amberGlow);
  addSlitWindow(body, -0.36, y0 + 0.68, 1.22, 1.05, 0.22, 0.06, M.amberGlow, 0);
  // Twin smokestacks & feed pipe rack
  body.addCylinder(-0.88, y0 + 1.56, -0.62, 0.16, 0.22, 1.05, 8, M.steel);
  body.addCylinder(-0.88, y0 + 2.08, -0.62, 0.19, 0.19, 0.12, 8, M.rust);
  addPipeBundle(body, 0.22, y0 + 0.15, y0 + 1.15, -1.08, 3, 0.048, 0.14, 'x', M.steel);
  addHazardStrip(body, 0.76, y0 + 0.16, 1.12, 0.96, 0.18, 0.08, 4, 'x');
  addPadMossCorners(body, 2, 2, y0, 412);

  const ringPivot = [0.78, y0 + 1.45, -0.48];
  const ring = new MeshBuilder();
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    ring.addBeveledBox(Math.cos(a) * 0.54, 0, Math.sin(a) * 0.54, 0.24, 0.12, 0.10, 0.02, {
      ...M.amberGlow, rot: [0, -a + Math.PI * 0.5, 0],
    });
  }

  return makeModel('extractor', {
    body: makePart(body),
    ring: makePart(ring, ringPivot),
  }, { w: 2, h: 2 });
}

function buildSalvageNode() {
  const body = new MeshBuilder();
  body.addPrism(0, 0.12, 0, 8, 1.24, 1.45, 0.24, M.asphalt);
  body.addPrism(0, 0.34, 0, 6, 0.78, 0.96, 0.22, M.gunmetal);
  body.addCylinder(0, 0.95, 0, 0.18, 0.30, 1.05, 8, M.steel);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    body.addBox(Math.cos(a) * 0.64, 0.52, Math.sin(a) * 0.64, 0.16, 0.62, 0.28, {
      ...M.faction1, rot: [0.3, -a + Math.PI * 0.5, 0],
    });
  }

  const ringPivot = [0, 1.56, 0];
  const ring = new MeshBuilder();
  ring.addCylinder(0, 0, 0, 0.26, 0.26, 0.16, 10, M.faction2);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    ring.addBeveledBox(Math.cos(a) * 0.56, 0.08, Math.sin(a) * 0.56, 0.22, 0.10, 0.09, 0.02, {
      ...M.amberGlow, rot: [0, -a + Math.PI * 0.5, 0],
    });
  }

  return makeModel('salvageNode', {
    body: makePart(body),
    ring: makePart(ring, ringPivot),
  }, { w: 1, h: 1 });
}

function buildDroidBay() {
  const body = new MeshBuilder();
  const y0 = addConcretePad(body, 2, 2);

  body.addPrism(0, y0 + 0.72, 0, 4, 1.12, 1.66, 1.42, {
    ...M.pad, aspectX: 1.05, aspectZ: 0.95,
  });

  for (const sx of [-1, 1]) {
    for (const bz of [-0.88, 0.0, 0.88]) {
      body.addBox(sx * 1.02, y0 + 0.56, bz, 0.34, 1.16, 0.26, {
        ...M.gunmetal, rot: [0, 0, sx * 0.32],
      });
    }
    body.addCylinder(sx * 0.90, y0 + 1.15, -0.5, 0.14, 0.14, 0.95, 8, M.steel);
  }

  // Cantilevered yellow QA/control booth on right flank + rear pipe bundle
  addCantileverCabin(body, 1.24, y0 + 0.94, -0.15, 0.52, 0.44, 0.76, M.faction2, M.cyanGlow, '+x');
  addPipeBundle(body, 0.45, y0 + 0.08, y0 + 1.42, -1.38, 3, 0.04, 0.11, 'x', M.steel);
  addSlitWindow(body, -0.45, y0 + 0.72, -1.32, 0.64, 0.16, 0.06, M.amberGlow, 0);

  // Front robotic assembly bay + glowing cyan diagnostic aperture
  body.addBeveledBox(0, y0 + 0.56, 1.32, 1.72, 1.12, 0.56, 0.06, M.gunmetal);
  body.addBox(0, y0 + 0.42, 1.56, 1.16, 0.72, 0.14, M.recess);
  body.addBox(0, y0 + 0.90, 1.56, 1.30, 0.20, 0.14, M.cyanGlow);
  for (const sx of [-1, 1]) {
    addHazardStrip(body, sx * 0.74, y0 + 0.10, 1.61, 0.30, 0.16, 0.06, 4, 'x');
    addHazardStrip(body, sx * 0.89, y0 + 0.10, 1.30, 0.54, 0.16, 0.06, 6, 'z');
  }
  body.addBox(-0.88, y0 + 1.24, 1.15, 0.14, 0.55, 0.14, M.faction1);
  body.addBox(0.88, y0 + 1.24, 1.15, 0.14, 0.55, 0.14, M.faction1);
  body.addBox(0, y0 + 1.52, 1.15, 1.92, 0.16, 0.18, M.faction2);

  // Left-pad articulated robotic welding/assembly arm
  const armX = -1.48;
  const armZ = 1.24;
  body.addBeveledBox(armX, y0 + 0.12, armZ, 0.48, 0.24, 0.48, 0.04, M.gunmetal);
  body.addCylinder(armX, y0 + 0.30, armZ, 0.14, 0.18, 0.14, 8, M.steel);
  body.addBox(armX, y0 + 0.50, armZ - 0.10, 0.20, 0.32, 0.07, M.gunmetal);
  body.addBox(armX, y0 + 0.50, armZ + 0.10, 0.20, 0.32, 0.07, M.gunmetal);
  body.addCylinder(armX, y0 + 0.62, armZ, 0.10, 0.10, 0.26, 8, { ...M.faction1, axis: 'z' });
  body.addPipe([[armX, y0 + 0.62, armZ], [armX - 0.10, y0 + 1.38, armZ - 0.18]], 0.085, 6, M.gunmetal);
  body.addCylinder(armX - 0.10, y0 + 1.38, armZ - 0.18, 0.11, 0.11, 0.22, 8, { ...M.faction2, axis: 'z' });
  body.addPipe([[armX - 0.10, y0 + 1.38, armZ - 0.18], [-0.86, y0 + 1.22, 1.34]], 0.07, 6, M.steel);
  body.addCylinder(-0.86, y0 + 1.22, 1.34, 0.08, 0.08, 0.16, 8, { ...M.gunmetal, axis: 'z' });
  body.addCylinder(-0.78, y0 + 1.06, 1.38, 0.045, 0.06, 0.28, 6, { ...M.steel, rot: [0.18, 0, 0.32] });
  body.addCylinder(-0.74, y0 + 0.92, 1.40, 0.032, 0.025, 0.10, 6, M.cyanGlow);

  // Roof sensor mast, railing & optic beacon
  body.addBeveledBox(0, y0 + 1.46, -0.20, 1.14, 0.16, 0.84, 0.03, M.gunmetal);
  addRoofRailing(body, -0.52, -0.58, 0.52, -0.58, y0 + 1.54, 0.16, M.steel);
  body.addCylinder(0.45, y0 + 1.82, -0.25, 0.05, 0.08, 0.58, 6, M.steel);
  body.addBox(0.45, y0 + 2.12, -0.25, 0.14, 0.14, 0.14, M.amberGlow);
  body.addBox(-0.28, y0 + 1.54, -0.20, 0.42, 0.08, 0.56, M.cyanGlow);
  addPadMossCorners(body, 2, 2, y0, 516, [[1.76, -1.76, 0.24], [1.76, 1.76, 0.20]]);

  return makeModel('droidbay', {
    body: makePart(body),
  }, { w: 2, h: 2 });
}

function buildFactory() {
  const body = new MeshBuilder();
  const y0 = addConcretePad(body, 3, 2);

  body.addBox(0, y0 + 0.04, 0, 4.45, 0.08, 3.30, M.asphalt);

  for (const sx of [-1, 1]) {
    body.addBeveledBox(sx * 2.15, y0 + 0.88, 0, 0.62, 1.76, 3.40, 0.08, M.pad);
    body.addBeveledBox(sx * 2.02, y0 + 1.78, 0, 0.88, 0.22, 3.44, 0.05, M.gunmetal);
    for (const rz of [-1.25, -0.42, 0.42, 1.25]) {
      body.addBox(sx * 2.48, y0 + 0.78, rz, 0.24, 1.56, 0.26, M.gunmetal);
    }
    addPipeBundle(body, sx * 2.48, y0 + 0.08, y0 + 1.66, -0.84, 3, 0.042, 0.11, 'z', M.steel);
    addRoofRailing(body, sx * 2.38, -1.55, sx * 2.38, 1.55, y0 + 1.89, 0.18, M.steel);
    addSlitWindow(body, sx * 2.47, y0 + 1.15, 0.84, 0.52, 0.16, 0.06, M.amberGlow, Math.PI * 0.5);
  }

  // Cantilevered yellow foreman cabin on left parapet overlooking bay
  addCantileverCabin(body, -2.52, y0 + 1.38, 0.62, 0.62, 0.52, 0.92, M.faction2, M.cyanGlow, '-x');
  body.addCylinder(2.15, y0 + 2.18, -1.15, 0.09, 0.11, 0.65, 8, M.gunmetal);
  body.addCylinder(1.85, y0 + 2.10, -1.15, 0.07, 0.09, 0.48, 8, M.steel);

  for (const sz of [-1, 1]) {
    body.addBeveledBox(0, y0 + 1.56, sz * 1.56, 4.10, 0.56, 0.36, 0.06, M.gunmetal);
    if (sz === 1) {
      body.addBox(0, y0 + 1.12, 1.54, 2.85, 0.42, 0.14, M.steel);
      body.addBox(0, y0 + 1.48, 1.74, 1.10, 0.22, 0.08, M.faction2);
      body.addBox(-1.68, y0 + 0.62, 1.58, 0.44, 1.16, 0.38, M.faction1);
      body.addBox(1.68, y0 + 0.62, 1.58, 0.44, 1.16, 0.38, M.faction1);
    } else {
      body.addBox(0, y0 + 0.68, -1.56, 2.85, 1.24, 0.22, M.steel);
    }
  }

  body.addBox(-1.72, y0 + 1.74, 0, 0.18, 0.18, 3.20, M.steel);
  body.addBox(1.72, y0 + 1.74, 0, 0.18, 0.18, 3.20, M.steel);
  addPadMossCorners(body, 3, 2, y0, 617);

  const cranePivot = [0, y0 + 1.82, 0];
  const crane = new MeshBuilder();
  crane.addBeveledBox(0, 0.04, 0, 3.65, 0.22, 0.34, 0.03, M.faction2);
  crane.addBeveledBox(0.25, -0.06, 0, 0.54, 0.24, 0.48, 0.04, M.faction1);
  crane.addCylinder(0.25, -0.34, 0, 0.025, 0.025, 0.42, 6, M.steel);
  crane.addBox(0.25, -0.58, 0, 0.16, 0.16, 0.16, M.gunmetal);

  return makeModel('factory', {
    body: makePart(body),
    crane: makePart(crane, cranePivot),
  }, { w: 3, h: 2 });
}

function buildRadar() {
  const body = new MeshBuilder();
  const y0 = addConcretePad(body, 2, 2);

  // Heavy lower electronics & communications bunker
  body.addBeveledBox(0, y0 + 0.48, 0.10, 2.55, 0.96, 2.25, 0.10, M.gunmetal);
  body.addBeveledBox(-0.65, y0 + 1.12, 0.25, 1.25, 0.36, 1.55, 0.06, M.chalk);

  // Cantilevered sensor deck & glowing cyan console bay on front
  addCantileverCabin(body, -0.58, y0 + 0.98, 1.24, 1.28, 0.56, 0.72, M.faction2, M.cyanGlow, '+z');
  addSlitWindow(body, 0.72, y0 + 0.62, 1.24, 0.62, 0.18, 0.08, M.cyanGlow, 0);

  // Exterior vertical conduits running up tower flank
  addPipeBundle(body, -1.28, y0 + 0.08, y0 + 1.18, -0.25, 3, 0.042, 0.11, 'z', M.steel);
  addPipeBundle(body, 0.52, y0 + 0.96, y0 + 2.65, -0.45, 2, 0.036, 0.10, 'z', M.faction1);

  // Tall lattice communications tower rising from right-rear deck
  const twX = 0.55, twZ = -0.35;
  addLatticeLeg(body, twX, twZ, y0 + 0.96, y0 + 2.85, 0.78, { ...M.steel, postSize: 0.10, braceRadius: 0.038 });
  body.addBeveledBox(twX, y0 + 2.90, twZ, 1.05, 0.14, 1.05, 0.03, M.gunmetal);
  addRoofRailing(body, twX - 0.48, twZ + 0.48, twX + 0.48, twZ + 0.48, y0 + 2.97, 0.18, M.faction2);

  // Auxiliary whip antenna & red warning beacon
  body.addCylinder(-1.05, y0 + 1.72, -0.45, 0.025, 0.04, 1.15, 6, M.steel);
  body.addBox(-1.05, y0 + 2.32, -0.45, 0.10, 0.10, 0.10, M.redNeon);
  addPadMossCorners(body, 2, 2, y0, 718);

  // Rotating parabolic radar dish part
  const radarPivot = [twX, y0 + 2.98, twZ];
  const radar = new MeshBuilder();
  radar.addCylinder(0, 0.16, 0, 0.22, 0.28, 0.32, 10, M.gunmetal);
  radar.addBox(0, 0.40, 0, 0.22, 0.26, 0.28, M.faction1);
  // Deep dish reflector
  radar.addPrism(0, 0.78, 0.22, 12, 0.94, 0.24, 0.30, { ...M.chalk, rot: [0.98, 0, 0] });
  radar.addPrism(0, 0.74, 0.16, 12, 0.96, 0.30, 0.10, { ...M.faction2, rot: [0.98, 0, 0] });
  // Feed horn struts & glowing cyan receiver
  radar.addCylinder(0, 0.96, 0.56, 0.04, 0.06, 0.62, 6, { ...M.steel, rot: [0.98, 0, 0] });
  radar.addCylinder(0, 1.08, 0.72, 0.09, 0.09, 0.12, 8, M.cyanGlow);

  return makeModel('radar', {
    body: makePart(body),
    radar: makePart(radar, radarPivot),
  }, { w: 2, h: 2 });
}

function buildRepairBay() {
  const body = new MeshBuilder();
  const y0 = addConcretePad(body, 2, 2);

  // Reinforced service bay floor & diagnostic trench
  body.addBox(0, y0 + 0.04, 0, 2.85, 0.08, 3.25, M.asphalt);
  body.addBox(0, y0 + 0.085, 0, 0.38, 0.03, 2.55, M.cyanGlow);
  body.addBox(-0.62, y0 + 0.082, 0, 0.12, 0.025, 2.35, M.faction2);
  body.addBox(0.62, y0 + 0.082, 0, 0.12, 0.025, 2.35, M.faction2);

  // Front & rear yellow-black hazard entry ramps
  for (const sz of [-1, 1]) {
    body.addBox(0, y0 + 0.02, sz * 1.66, 2.50, 0.08, 0.36, { ...M.gunmetal, rot: [sz * 0.18, 0, 0] });
    addHazardStrip(body, 0, y0 + 0.08, sz * 1.56, 2.40, 0.05, 0.16, 10, 'x');
  }

  // Left side tool racks, spare canisters & diagnostic booth
  body.addBeveledBox(-1.54, y0 + 0.44, -0.35, 0.58, 0.88, 2.15, 0.05, M.gunmetal);
  body.addBeveledBox(-1.46, y0 + 0.52, -0.95, 0.42, 0.62, 0.68, 0.03, M.faction1);
  body.addCylinder(-1.44, y0 + 0.44, 0.35, 0.13, 0.13, 0.72, 8, M.faction2);
  body.addCylinder(-1.44, y0 + 0.44, 0.65, 0.13, 0.13, 0.72, 8, M.chalk);
  addCantileverCabin(body, -1.52, y0 + 1.12, 0.55, 0.64, 0.48, 0.82, M.faction2, M.cyanGlow, '+x');

  // Right side heavy hydraulic power unit & pipe bundle
  body.addBeveledBox(1.54, y0 + 0.50, 0.15, 0.58, 1.00, 1.85, 0.05, M.steel);
  addPipeBundle(body, 1.84, y0 + 0.08, y0 + 1.05, -0.25, 3, 0.04, 0.10, 'z', M.chalk);
  addSlitWindow(body, 1.24, y0 + 0.64, 0.15, 0.56, 0.14, 0.06, M.amberGlow, Math.PI * 0.5);

  // Overhead gantry frame posts & rails supporting twin welding arms
  for (const sx of [-1.42, 1.42]) {
    for (const sz of [-0.95, 0.95]) {
      body.addBox(sx, y0 + 0.96, sz, 0.18, 1.92, 0.18, M.steel);
    }
    body.addBox(sx, y0 + 1.92, 0, 0.20, 0.18, 2.30, M.gunmetal);
  }
  addPadMossCorners(body, 2, 2, y0, 819);

  // Twin articulated overhead welding/repair gantry arms (crane part)
  const cranePivot = [0, y0 + 1.98, 0];
  const crane = new MeshBuilder();
  crane.addBeveledBox(0, 0.06, 0, 3.05, 0.20, 0.32, 0.03, M.faction2);
  for (const sx of [-0.82, 0.82]) {
    crane.addBeveledBox(sx, -0.06, 0, 0.42, 0.22, 0.42, 0.03, M.faction1);
    crane.addPipe([[sx, -0.14, 0], [sx * 0.78, -0.64, 0.18], [sx * 0.52, -0.96, 0.06]], 0.055, 6, M.gunmetal);
    crane.addCylinder(sx * 0.78, -0.64, 0.18, 0.09, 0.09, 0.16, 8, { ...M.faction2, axis: 'x' });
    crane.addCylinder(sx * 0.48, -1.04, 0.04, 0.035, 0.05, 0.20, 6, M.cyanGlow);
  }

  return makeModel('repairbay', {
    body: makePart(body),
    crane: makePart(crane, cranePivot),
  }, { w: 2, h: 2 });
}

function buildSam() {
  const body = new MeshBuilder();
  const y0 = addConcretePad(body, 1, 1);

  // Armored octagonal concrete/steel bunker
  body.addPrism(0, y0 + 0.34, 0, 8, 0.70, 0.86, 0.68, M.concrete);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
    body.addBox(Math.cos(a) * 0.72, y0 + 0.32, Math.sin(a) * 0.72, 0.20, 0.64, 0.22, M.gunmetal);
  }
  addPipeBundle(body, 0, y0 + 0.08, y0 + 0.58, -0.78, 2, 0.03, 0.10, 'x', M.steel);
  addSlitWindow(body, 0, y0 + 0.42, 0.76, 0.32, 0.10, 0.05, M.amberGlow, 0);
  body.addCylinder(0, y0 + 0.72, 0, 0.54, 0.60, 0.14, 12, M.steel);
  addPadMossCorners(body, 1, 1, y0, 920, [[-0.74, -0.74, 0.15], [0.74, 0.74, 0.14]]);

  // Rotating twin 4-tube angled missile launcher turret
  const turretPivot = [0, y0 + 0.78, 0];
  const turret = new MeshBuilder();
  turret.addBeveledBox(0, 0.22, -0.06, 0.46, 0.38, 0.56, 0.05, M.gunmetal);
  // Central radar mast & cyan sensor lens
  turret.addBox(0, 0.52, -0.14, 0.24, 0.20, 0.18, M.chalk);
  turret.addBox(0, 0.54, -0.03, 0.18, 0.10, 0.06, M.cyanGlow);
  // Crossbar trunnion axle
  turret.addCylinder(0, 0.30, 0.04, 0.09, 0.09, 1.18, 8, { ...M.steel, axis: 'x' });

  const tilt = -0.48; // Angled upward ~28 deg
  for (const sx of [-1, 1]) {
    const px = sx * 0.44;
    const pod = new MeshBuilder();
    pod.addBeveledBox(0, 0, 0, 0.36, 0.38, 0.74, 0.04, M.gunmetal);
    pod.addBox(sx * 0.18, 0, 0, 0.04, 0.24, 0.62, M.faction1);
    for (const ox of [-0.08, 0.08]) {
      for (const oy of [-0.08, 0.08]) {
        pod.addCylinder(ox, oy, 0.36, 0.052, 0.052, 0.08, 8, { ...M.recess, axis: 'z' });
        pod.addCone(ox, oy, 0.44, 0.046, 0.14, 8, { ...M.faction2, axis: 'z' });
      }
    }
    turret.merge(pod, px, 0.36, 0.06, tilt, 0, 0);
  }

  return makeModel('sam', {
    body: makePart(body),
    turret: makePart(turret, turretPivot),
  }, { w: 1, h: 1 });
}

function buildTech() {
  const body = new MeshBuilder();
  const y0 = addConcretePad(body, 2, 2);

  body.addPrism(0, y0 + 0.42, 0, 8, 1.08, 1.38, 0.84, M.gunmetal);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
    body.addBox(Math.cos(a) * 1.18, y0 + 0.48, Math.sin(a) * 1.18, 0.34, 0.96, 0.72, {
      ...M.steel, rot: [0.35, -a + Math.PI * 0.5, 0],
    });
  }

  // Cantilevered telemetry lab pod + pipe bundles
  addCantileverCabin(body, 0, y0 + 0.88, 1.24, 0.96, 0.46, 0.62, M.faction2, M.cyanGlow, '+z');
  addPipeBundle(body, -0.78, y0 + 0.20, y0 + 1.85, 0, 2, 0.04, 0.11, 'z', M.steel);
  addPipeBundle(body, 0.78, y0 + 0.20, y0 + 1.85, 0, 2, 0.04, 0.11, 'z', M.steel);

  body.addPrism(0, y0 + 1.48, 0, 8, 0.54, 0.78, 1.45, M.gunmetal);
  body.addPrism(0, y0 + 2.55, 0, 8, 0.34, 0.48, 0.95, M.steel);
  body.addCylinder(0, y0 + 3.55, 0, 0.04, 0.12, 1.35, 8, M.steel);
  body.addCylinder(0, y0 + 4.18, 0, 0.05, 0.05, 0.22, 8, M.cyanGlow);

  body.addCylinder(0, y0 + 2.02, 0, 0.62, 0.62, 0.14, 8, M.faction1);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    body.addBox(Math.cos(a) * 0.62, y0 + 1.48, Math.sin(a) * 0.62, 0.10, 1.12, 0.10, M.cyanGlow);
    const dx = Math.cos(a) * 0.82;
    const dz = Math.sin(a) * 0.82;
    body.addBox(Math.cos(a) * 0.62, y0 + 1.88, Math.sin(a) * 0.62, 0.42, 0.10, 0.10, {
      ...M.steel, rot: [0, -a, 0],
    });
    body.addPrism(dx, y0 + 1.92, dz, 8, 0.30, 0.10, 0.14, {
      ...M.chalk, rot: [0, -a, -Math.PI * 0.42],
    });
  }
  addPadMossCorners(body, 2, 2, y0, 1021);

  const ringPivot = [0, y0 + 3.12, 0];
  const ring = new MeshBuilder();
  const segs = 10;
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    ring.addBeveledBox(Math.cos(a) * 0.78, 0, Math.sin(a) * 0.78, 0.34, 0.12, 0.10, 0.02, {
      ...M.cyanGlow, rot: [0, -a + Math.PI * 0.5, 0],
    });
  }

  return makeModel('tech', {
    body: makePart(body),
    ring: makePart(ring, ringPivot),
  }, { w: 2, h: 2 });
}

function buildHive() {
  const body = new MeshBuilder();
  const y0 = addConcretePad(body, 2, 2);

  body.addPrism(0, y0 + 0.38, 0, 6, 1.38, 1.62, 0.76, M.gunmetal);
  addHazardStrip(body, 0, y0 + 0.18, 1.56, 1.65, 0.22, 0.08, 6, 'x');
  addSlitWindow(body, 0, y0 + 0.46, 1.50, 0.72, 0.14, 0.06, M.amberGlow, 0);
  addPipeBundle(body, -1.48, y0 + 0.10, y0 + 0.85, 0, 3, 0.045, 0.14, 'z', M.steel);
  addPipeBundle(body, 1.48, y0 + 0.10, y0 + 0.85, 0, 3, 0.045, 0.14, 'z', M.steel);
  body.addCylinder(0, y0 + 0.80, 0, 0.92, 1.02, 0.14, 12, M.steel);
  addPadMossCorners(body, 2, 2, y0, 1501);

  const turretPivot = [0, y0 + 0.88, 0];
  const turret = new MeshBuilder();
  turret.addBeveledBox(0, 0.26, 0, 1.18, 0.44, 1.24, 0.06, M.gunmetal);
  turret.addBeveledBox(0, 0.52, -0.18, 0.84, 0.18, 0.72, 0.04, M.faction1);
  // Tilted 3x2 VLS autonomous micro-drone tube racks
  for (let row = 0; row < 2; row++) {
    for (let col = -1; col <= 1; col++) {
      const lx = col * 0.30;
      const lz = 0.08 + row * 0.28;
      turret.addCylinder(lx, 0.62 + row * 0.06, lz, 0.11, 0.11, 0.42, 8, { ...M.steel, rot: [0.35, 0, 0] });
      turret.addCylinder(lx, 0.78 + row * 0.06, lz + 0.10, 0.075, 0.075, 0.08, 8, { ...M.amberGlow, rot: [0.35, 0, 0] });
    }
  }
  // Micro-radar sensor pod on hive roof
  turret.addCylinder(-0.34, 0.68, -0.34, 0.14, 0.16, 0.16, 8, M.chalk);
  turret.addCylinder(-0.34, 0.80, -0.34, 0.09, 0.09, 0.08, 8, M.cyanGlow);

  return makeModel('hive', {
    body: makePart(body),
    turret: makePart(turret, turretPivot),
  }, { w: 2, h: 2 });
}

function buildEmpTower() {
  const body = new MeshBuilder();
  const y0 = addConcretePad(body, 2, 2);

  // Heavy industrial phased-array base pedestal
  body.addPrism(0, y0 + 0.34, 0, 8, 1.32, 1.56, 0.68, M.gunmetal);
  body.addPrism(0, y0 + 0.82, 0, 8, 0.96, 1.18, 0.28, M.steel);
  addHazardStrip(body, 0, y0 + 0.18, 1.48, 1.32, 0.20, 0.08, 6, 'x');

  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    body.addBox(ca * 1.16, y0 + 0.56, sa * 1.16, 0.28, 1.12, 0.48, {
      ...M.faction1, rot: [0.22, -a + Math.PI * 0.5, 0],
    });
    body.addPipe([[ca * 1.34, y0 + 0.22, sa * 1.34], [ca * 0.72, y0 + 1.45, sa * 0.72]], 0.065, 6, M.cyanSoft);
  }

  // Central high-voltage Leonidas emitter mast + tiered copper waveguide rings
  body.addCylinder(0, y0 + 1.88, 0, 0.26, 0.42, 1.95, 10, M.steel);
  for (let r = 0; r < 3; r++) {
    const ry = y0 + 1.35 + r * 0.52;
    const rad = 0.66 - r * 0.11;
    body.addCylinder(0, ry, 0, rad, rad, 0.11, 14, M.copper);
    body.addCylinder(0, ry + 0.09, 0, rad * 0.82, rad * 0.82, 0.06, 12, M.cyanGlow);
  }
  addPadMossCorners(body, 2, 2, y0, 1502);

  // Rotating phased-array microwave dome spire
  const spirePivot = [0, y0 + 2.86, 0];
  const spire = new MeshBuilder();
  spire.addPrism(0, 0.22, 0, 8, 0.34, 0.48, 0.34, M.chalk);
  spire.addCylinder(0, 0.48, 0, 0.22, 0.26, 0.22, 10, M.cyanGlow);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    spire.addBox(Math.cos(a) * 0.42, 0.26, Math.sin(a) * 0.42, 0.14, 0.44, 0.22, {
      ...M.copper, rot: [0, -a, 0],
    });
  }

  return makeModel('emptower', {
    body: makePart(body),
    spire: makePart(spire, spirePivot),
  }, { w: 2, h: 2 });
}

function buildHelipad() {
  const body = new MeshBuilder();
  const y0 = addConcretePad(body, 2, 2);

  // Elevated hexagonal flight deck + steel support struts
  const deckY = y0 + 0.48;
  body.addPrism(0, y0 + 0.22, 0, 6, 1.25, 1.52, 0.44, M.gunmetal);
  body.addPrism(0, deckY + 0.08, 0, 6, 1.78, 1.82, 0.18, M.asphalt);
  body.addPrism(0, deckY + 0.02, 0, 6, 1.85, 1.88, 0.08, M.steel);

  // Painted 'H' landing markings & perimeter dashes
  body.addBox(-0.34, deckY + 0.175, 0, 0.16, 0.02, 0.96, M.faction2);
  body.addBox(0.34, deckY + 0.175, 0, 0.16, 0.02, 0.96, M.faction2);
  body.addBox(0, deckY + 0.175, 0, 0.68, 0.02, 0.16, M.faction2);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    body.addBox(Math.cos(a) * 1.18, deckY + 0.175, Math.sin(a) * 1.18, 0.42, 0.02, 0.10, {
      ...M.chalk, rot: [0, -a + Math.PI * 0.5, 0],
    });
  }

  // 4 glowing cyan corner landing beacons
  for (const [bx, bz] of [[-1.42, -1.05], [1.42, -1.05], [-1.42, 1.05], [1.42, 1.05]]) {
    body.addCylinder(bx, deckY + 0.20, bz, 0.11, 0.14, 0.10, 8, M.steel);
    body.addCylinder(bx, deckY + 0.28, bz, 0.075, 0.075, 0.08, 8, M.cyanGlow);
  }

  // Fuel cylinder tanks + manifold pipes on back-right pad edge
  for (const fx of [0.85, 1.32]) {
    body.addCylinder(fx, y0 + 0.34, -1.48, 0.18, 0.18, 0.82, 10, { ...M.faction1, axis: 'z' });
    body.addCylinder(fx, y0 + 0.34, -1.48, 0.19, 0.19, 0.12, 10, { ...M.chalk, axis: 'z' });
  }
  body.addPipe([[0.85, y0 + 0.52, -1.48], [0.85, deckY + 0.12, -0.95]], 0.04, 6, M.steel);

  // Compact air-traffic control booth on back-left corner
  body.addBeveledBox(-1.35, y0 + 0.68, -1.32, 0.78, 1.36, 0.78, 0.05, M.chalk);
  addCantileverCabin(body, -1.32, y0 + 1.48, -1.26, 0.92, 0.46, 0.92, M.faction2, M.cyanGlow, '+z');
  body.addCylinder(-1.42, y0 + 1.98, -1.35, 0.03, 0.045, 0.54, 6, M.steel);
  body.addBox(-1.42, y0 + 2.26, -1.35, 0.09, 0.09, 0.09, M.redNeon);
  addPadMossCorners(body, 2, 2, y0, 1122);

  return makeModel('helipad', {
    body: makePart(body),
  }, { w: 2, h: 2 });
}

function buildTurret() {
  const body = new MeshBuilder();
  const y0 = addConcretePad(body, 1, 1);

  body.addPrism(0, y0 + 0.32, 0, 8, 0.72, 0.86, 0.64, M.pad);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
    body.addBox(Math.cos(a) * 0.72, y0 + 0.30, Math.sin(a) * 0.72, 0.22, 0.60, 0.22, M.gunmetal);
  }
  addPipeBundle(body, 0, y0 + 0.06, y0 + 0.56, -0.78, 2, 0.03, 0.10, 'x', M.steel);
  addSlitWindow(body, 0, y0 + 0.38, 0.74, 0.32, 0.10, 0.05, M.amberGlow, 0);
  body.addCylinder(0, y0 + 0.68, 0, 0.52, 0.58, 0.14, 12, M.steel);
  addPadMossCorners(body, 1, 1, y0, 1223, [[-0.74, 0.74, 0.14], [0.74, -0.74, 0.14]]);

  const turretPivot = [0, y0 + 0.74, 0];
  const turret = new MeshBuilder();
  turret.addPrism(0, 0.24, -0.06, 4, 0.36, 0.54, 0.46, { ...M.gunmetal, aspectX: 0.96, aspectZ: 1.25 });
  turret.addBeveledBox(0, 0.32, -0.44, 0.56, 0.30, 0.34, 0.05, M.steel);
  turret.addBox(-0.44, 0.22, 0.02, 0.10, 0.28, 0.56, M.faction1);
  turret.addBox(0.44, 0.22, 0.02, 0.10, 0.28, 0.56, M.faction1);
  turret.addBox(0.18, 0.50, 0.06, 0.14, 0.12, 0.16, M.cyanGlow);

  const barrelPivot = [0, 0.22, 0.34];
  const barrel = new MeshBuilder();
  for (const bx of [-0.16, 0.16]) {
    barrel.addCylinder(bx, 0, 0.22, 0.075, 0.085, 0.44, 8, { ...M.steel, axis: 'z' });
    barrel.addCylinder(bx, 0, 0.62, 0.045, 0.052, 0.46, 8, { ...M.gunmetal, axis: 'z' });
    barrel.addCylinder(bx, 0, 0.88, 0.062, 0.055, 0.12, 8, { ...M.steel, axis: 'z' });
  }

  return makeModel('turret', {
    body: makePart(body),
    turret: makePart(turret, turretPivot),
    barrel: makePart(barrel, barrelPivot, 'turret'),
  }, { w: 1, h: 1 });
}

function buildObelisk() {
  const body = new MeshBuilder();
  const y0 = addConcretePad(body, 1, 1);

  body.addPrism(0, y0 + 1.05, 0, 8, 0.30, 0.56, 2.10, M.steel);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
    body.addBox(Math.cos(a) * 0.56, y0 + 0.36, Math.sin(a) * 0.56, 0.22, 0.74, 0.44, {
      ...M.gunmetal, rot: [0.28, -a + Math.PI * 0.5, 0],
    });
    body.addBox(Math.cos(a) * 0.58, y0 + 0.38, Math.sin(a) * 0.58, 0.10, 0.46, 0.10, {
      ...M.faction1, rot: [0.28, -a + Math.PI * 0.5, 0],
    });
  }
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    body.addBox(Math.cos(a) * 0.26, y0 + 2.18, Math.sin(a) * 0.26, 0.14, 0.34, 0.14, M.gunmetal);
    body.addCylinder(Math.cos(a) * 0.44, y0 + 0.85, Math.sin(a) * 0.44, 0.032, 0.04, 1.35, 6, M.gunmetal);
  }
  addSlitWindow(body, 0, y0 + 1.25, 0.40, 0.16, 0.48, 0.06, M.cyanGlow, 0);
  addPadMossCorners(body, 1, 1, y0, 1324, [[-0.74, -0.74, 0.15], [0.74, 0.74, 0.14]]);

  const crystalPivot = [0, y0 + 2.25, 0];
  const crystal = new MeshBuilder();
  crystal.addPrism(0, 0.24, 0, 6, 0.24, 0.14, 0.46, { ...M.cyanGlow, capTop: false });
  crystal.addPrism(0, 0.64, 0, 6, 0, 0.24, 0.36, {
    color: PALETTE.vitrix.voltaicCore, emissive: 1.75, specHatch: 0.85, capBottom: false,
  });

  return makeModel('obelisk', {
    body: makePart(body),
    crystal: makePart(crystal, crystalPivot),
  }, { w: 1, h: 1 });
}

function buildSuperweapon() {
  const body = new MeshBuilder();
  const y0 = addConcretePad(body, 3, 3);

  // Massive brutalist stepped industrial silo base
  body.addPrism(0, y0 + 0.48, 0, 8, 2.10, 2.48, 0.96, M.gunmetal);
  body.addPrism(0, y0 + 1.18, 0, 8, 1.48, 1.85, 0.48, M.concrete);
  addHazardStrip(body, 0, y0 + 0.18, 2.38, 1.56, 0.22, 0.08, 8, 'x');
  addCantileverCabin(body, -1.65, y0 + 0.92, 1.42, 0.84, 0.56, 0.84, M.faction2, M.cyanGlow, '+z');
  addSlitWindow(body, 1.45, y0 + 0.68, 1.82, 0.68, 0.18, 0.08, M.amberGlow, -0.45);
  addRoofRailing(body, -1.10, 1.62, 1.10, 1.62, y0 + 1.42, 0.18, M.steel);

  // Towering central Vitrix accelerator column
  body.addPrism(0, y0 + 2.15, 0, 8, 0.72, 1.05, 1.65, M.steel);
  body.addCylinder(0, y0 + 2.85, 0, 0.48, 0.62, 1.25, 10, M.gunmetal);
  body.addCylinder(0, y0 + 2.25, 0, 0.88, 0.92, 0.18, 12, M.faction1);

  // 4 heavy vertical exterior pipe buttresses with glowing Vitrix coolant conduits
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
    const ca = Math.cos(a), sa = Math.sin(a);
    body.addPipe([
      [ca * 2.15, y0 + 0.25, sa * 2.15],
      [ca * 1.45, y0 + 1.65, sa * 1.45],
      [ca * 0.88, y0 + 3.25, sa * 0.88],
    ], 0.14, 8, M.gunmetal);
    body.addPipe([
      [ca * 1.98, y0 + 0.45, sa * 1.98],
      [ca * 1.30, y0 + 1.75, sa * 1.30],
      [ca * 0.78, y0 + 3.15, sa * 0.78],
    ], 0.065, 6, M.greenGlow);
    // Emitter crown prongs
    body.addBox(ca * 0.84, y0 + 3.55, sa * 0.84, 0.24, 0.72, 0.24, {
      ...M.faction1, rot: [0, -a, 0],
    });
  }
  addPadMossCorners(body, 3, 3, y0, 1425);

  // Rotating glowing cyan capacitor rings
  const ringPivot = [0, y0 + 2.85, 0];
  const ring = new MeshBuilder();
  for (const ryOff of [-0.28, 0.28]) {
    const segs = 12;
    for (let i = 0; i < segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      ring.addBeveledBox(Math.cos(a) * 1.08, ryOff, Math.sin(a) * 1.08, 0.40, 0.14, 0.12, 0.02, {
        ...M.cyanGlow, rot: [0, -a + Math.PI * 0.5, 0],
      });
    }
  }

  // Rotating crystalline core suspended inside accelerator crown
  const crystalPivot = [0, y0 + 3.45, 0];
  const crystal = new MeshBuilder();
  crystal.addCrystalCluster(0, 0, 0, 7, 0.42, 1.05, {
    seed: 909,
    coreColor: PALETTE.vitrix.voltaicCore,
    midColor: PALETTE.vitrix.voltaicMid,
    deepColor: PALETTE.vitrix.voltaicDeep,
    emissive: 1.65,
    tiltSpread: 0.35,
  });

  return makeModel('superweapon', {
    body: makePart(body),
    ring: makePart(ring, ringPivot),
    crystal: makePart(crystal, crystalPivot),
  }, { w: 3, h: 3 });
}

/* ============================================================================
 * 10 UNITS (Facing +Z forward, base resting at Y = 0 except hovering gunship)
 * ==========================================================================*/

function scalePivot(pivot, s) {
  return [pivot[0] * s, pivot[1] * s, pivot[2] * s];
}

function buildHarvester() {
  const S = 1.18;
  const dy = -0.038;
  const body = new MeshBuilder();
  // Heavy dark caterpillar treads with faction-colored fenders
  body.addTrackAssembly(-0.56, 0.24 + dy, -0.04, 1.56, 0.48, 0.32, {
    fenderFactionMask: 1.0,
    fenderColor: PALETTE.factions.ironbloom.primary,
  });
  body.addTrackAssembly(0.56, 0.24 + dy, -0.04, 1.56, 0.48, 0.32, {
    fenderFactionMask: 1.0,
    fenderColor: PALETTE.factions.ironbloom.primary,
  });

  // Central chassis deck
  body.addBeveledBox(0, 0.32 + dy, 0.0, 0.86, 0.32, 1.48, 0.05, M.gunmetal);

  // Weathered chalk-white industrial rover front nose & grille (matching ref_user_rts_valley.jpg!)
  body.addBeveledBox(0, 0.56 + dy, 0.34, 0.70, 0.38, 0.60, 0.06, M.chalk);
  body.addBeveledBox(0, 0.50 + dy, 0.62, 0.46, 0.24, 0.10, 0.02, M.recess);
  // Front heavy steel bumper & glowing amber headlights
  body.addBox(0, 0.36 + dy, 0.68, 0.78, 0.12, 0.10, M.steel);
  body.addBox(-0.28, 0.50 + dy, 0.65, 0.11, 0.08, 0.06, M.amberGlow);
  body.addBox(0.28, 0.50 + dy, 0.65, 0.11, 0.08, 0.06, M.amberGlow);

  // Chalk-white armored cab with recessed dark armored windshield & faction side stripes
  body.addBeveledBox(0, 0.88 + dy, 0.12, 0.74, 0.40, 0.56, 0.06, M.chalk);
  // Recessed dark windshield frame + tinted cyan visor slit
  body.addBox(0, 0.89 + dy, 0.38, 0.58, 0.22, 0.08, M.recess);
  body.addBox(0, 0.89 + dy, 0.40, 0.50, 0.13, 0.06, M.cyanSoft);
  // Faction-colored side stripes & fender accents
  body.addBox(-0.375, 0.82 + dy, 0.12, 0.04, 0.12, 0.48, M.faction1);
  body.addBox(0.375, 0.82 + dy, 0.12, 0.04, 0.12, 0.48, M.faction1);
  body.addBox(-0.37, 0.56 + dy, 0.32, 0.05, 0.10, 0.46, M.faction2);
  body.addBox(0.37, 0.56 + dy, 0.32, 0.05, 0.10, 0.46, M.faction2);

  // Roof rack, exhaust stack & glowing green Vitrix charge meter
  body.addBox(0, 1.10 + dy, 0.08, 0.56, 0.05, 0.36, M.gunmetal);
  body.addCylinder(-0.38, 0.96 + dy, -0.10, 0.04, 0.045, 0.44, 6, M.steel);
  body.addBox(0.45, 0.54 + dy, 0.18, 0.06, 0.18, 0.22, M.greenGlow);

  // Open rear dump hopper with chalk exterior ribs & dark inner bay
  body.addBox(0, 0.46 + dy, -0.48, 0.88, 0.08, 0.72, M.steel);
  body.addBox(0, 0.68 + dy, -0.84, 0.98, 0.44, 0.08, { ...M.chalk, rot: [-0.22, 0, 0] });
  body.addBox(0, 0.68 + dy, -0.14, 0.90, 0.42, 0.08, { ...M.gunmetal, rot: [0.15, 0, 0] });
  body.addBox(-0.48, 0.68 + dy, -0.49, 0.08, 0.44, 0.74, { ...M.chalk, rot: [0, 0, 0.20] });
  body.addBox(0.48, 0.68 + dy, -0.49, 0.08, 0.44, 0.74, { ...M.chalk, rot: [0, 0, -0.20] });
  body.addBox(-0.52, 0.74 + dy, -0.49, 0.04, 0.10, 0.62, { ...M.faction1, rot: [0, 0, 0.20] });
  body.addBox(0.52, 0.74 + dy, -0.49, 0.04, 0.10, 0.62, { ...M.faction1, rot: [0, 0, -0.20] });
  body.addBox(0, 0.68 + dy, -0.80, 0.88, 0.38, 0.03, { ...M.steel, rot: [-0.22, 0, 0] });
  body.addBox(-0.44, 0.68 + dy, -0.49, 0.03, 0.38, 0.66, { ...M.steel, rot: [0, 0, 0.20] });
  body.addBox(0.44, 0.68 + dy, -0.49, 0.03, 0.38, 0.66, { ...M.steel, rot: [0, 0, -0.20] });

  // Animated gunmetal front ripper scoop
  const scoopPivot = scalePivot([0, 0.30 + dy, 0.56], S);
  const scoop = new MeshBuilder();
  scoop.addBox(-0.44, 0.02, 0.18, 0.10, 0.12, 0.46, M.faction1);
  scoop.addBox(0.44, 0.02, 0.18, 0.10, 0.12, 0.46, M.faction1);
  scoop.addBeveledBox(0, -0.02, 0.38, 1.24, 0.36, 0.12, 0.03, { ...M.gunmetal, rot: [0.45, 0, 0] });
  scoop.addBox(0, -0.18, 0.42, 1.22, 0.06, 0.26, M.gunmetal);
  for (let i = -2; i <= 2; i++) {
    scoop.addCone(i * 0.24, -0.18, 0.58, 0.055, 0.16, 4, { ...M.steel, axis: 'z' });
  }

  // Open rear hopper glowing crystal cargo fill
  const cargoPivot = scalePivot([0, 0.50 + dy, -0.49], S);
  const cargo = new MeshBuilder();
  cargo.addCrystalCluster(0, 0.0, 0, 7, 0.36, 0.58, {
    seed: 551, emissive: 1.45, tiltSpread: 0.45,
  });

  return makeModel('harvester', {
    body: makePart(scaleBuilder(body, S)),
    scoop: makePart(scaleBuilder(scoop, S), scoopPivot),
    cargo: makePart(scaleBuilder(cargo, S), cargoPivot),
  }, { radius: 0.9 });
}

function buildDroidLegs(hipX, hipY, chassisColor, jointColor, opts = {}) {
  const s = opts.scale || 1.0;
  const thighArmor = opts.thighArmor || null;
  const kneeArmor = opts.kneeArmor || null;
  const toeArmor = opts.toeArmor || null;
  const trimColor = opts.trimColor || null;
  const footY = opts.footY !== undefined ? opts.footY : -0.37;
  const shinH = opts.shinH !== undefined ? opts.shinH : 0.16;
  const shinY = opts.shinY !== undefined ? opts.shinY : -0.29;
  const kneeY = opts.kneeY !== undefined ? opts.kneeY : -0.20;
  const thighY = opts.thighY !== undefined ? opts.thighY : -0.10;
  const thighH = opts.thighH !== undefined ? opts.thighH : 0.20;

  const makeLeg = (side) => {
    const leg = new MeshBuilder();
    leg.addBox(0, thighY, 0, 0.11, thighH, 0.12, chassisColor);
    if (thighArmor) {
      leg.addBeveledBox(side * 0.015, thighY + 0.01, 0.015, 0.13, thighH * 0.85, 0.13, 0.02, thighArmor);
      if (trimColor) {
        leg.addBox(side * 0.015, thighY - thighH * 0.25, 0.02, 0.138, 0.035, 0.138, trimColor);
      }
    }
    leg.addCylinder(0, kneeY, 0, 0.07, 0.07, 0.14, 6, { ...jointColor, axis: 'x' });
    if (kneeArmor) {
      leg.addBeveledBox(0, kneeY, 0.055, 0.125, 0.09, 0.06, 0.015, kneeArmor);
    }
    leg.addBox(0, shinY, -0.02, 0.10, shinH, 0.10, jointColor);
    leg.addBeveledBox(0, footY, 0.04, 0.15, 0.07, 0.23, 0.02, chassisColor);
    if (toeArmor) {
      leg.addBeveledBox(0, footY + 0.025, 0.09, 0.14, 0.045, 0.11, 0.015, toeArmor);
    }
    return makePart(scaleBuilder(leg, s), scalePivot([side * hipX, hipY, 0], s));
  };
  return { legL: makeLeg(-1), legR: makeLeg(1) };
}

function buildEnforcerDroid() {
  const S = 1.48;
  const hipY = 0.405;
  const { legL, legR } = buildDroidLegs(0.13, hipY, M.steel, M.gunmetal, {
    scale: S,
    thighArmor: M.faction1,
    trimColor: M.faction2,
    toeArmor: M.faction1,
  });

  const bodyPivot = scalePivot([0, hipY, 0], S);
  const body = new MeshBuilder();
  body.addBeveledBox(0, 0.02, 0, 0.27, 0.09, 0.19, 0.02, M.gunmetal);
  body.addBeveledBox(0, 0.21, 0, 0.38, 0.31, 0.25, 0.05, M.faction1);
  body.addBox(0, 0.085, 0, 0.39, 0.045, 0.26, M.faction2);
  body.addBox(0, 0.22, 0.125, 0.22, 0.14, 0.04, M.recess);
  body.addBox(0, 0.25, 0.138, 0.18, 0.028, 0.03, M.steel);
  body.addBox(0, 0.19, 0.138, 0.18, 0.028, 0.03, M.steel);
  body.addBeveledBox(0, 0.23, -0.15, 0.24, 0.24, 0.12, 0.03, M.gunmetal);
  body.addBeveledBox(-0.25, 0.29, 0, 0.15, 0.16, 0.20, 0.03, M.faction1);
  body.addBeveledBox(0.25, 0.29, 0, 0.15, 0.16, 0.20, 0.03, M.faction1);
  body.addBox(-0.25, 0.22, 0, 0.16, 0.04, 0.21, M.faction2);
  body.addBox(0.25, 0.22, 0, 0.16, 0.04, 0.21, M.faction2);
  body.addCylinder(-0.22, 0.48, -0.07, 0.015, 0.025, 0.24, 5, M.steel);
  body.addBeveledBox(0, 0.40, 0.02, 0.15, 0.08, 0.16, 0.02, M.gunmetal);
  body.addBeveledBox(0, 0.49, 0.02, 0.24, 0.18, 0.24, 0.03, M.faction1);
  body.addBox(0, 0.48, 0.136, 0.21, 0.09, 0.035, M.faction2);
  body.addBox(0, 0.48, 0.15, 0.17, 0.055, 0.03, M.cyanGlow);
  body.addBox(-0.24, 0.16, 0.04, 0.09, 0.12, 0.12, M.gunmetal);
  body.addBeveledBox(-0.24, 0.11, 0.14, 0.10, 0.11, 0.22, 0.02, M.faction1);
  body.addBox(-0.24, 0.11, 0.22, 0.108, 0.115, 0.04, M.faction2);
  body.addBox(0.24, 0.17, 0.05, 0.09, 0.12, 0.12, M.gunmetal);
  body.addBeveledBox(0.24, 0.14, 0.16, 0.10, 0.11, 0.22, 0.02, M.faction1);
  body.addBeveledBox(0.19, 0.16, 0.36, 0.09, 0.12, 0.44, 0.02, M.gunmetal);
  body.addBox(0.19, 0.23, 0.34, 0.05, 0.05, 0.14, M.steel);
  body.addCylinder(0.19, 0.16, 0.62, 0.028, 0.028, 0.16, 6, { ...M.cyanGlow, axis: 'z' });

  return makeModel('droid', {
    body: makePart(scaleBuilder(body, S), bodyPivot),
    legL,
    legR,
  }, { radius: 0.35 });
}

function buildRocketDroid() {
  const S = 1.48;
  const hipY = 0.405;
  const { legL, legR } = buildDroidLegs(0.14, hipY, M.steel, M.gunmetal, {
    scale: S,
    thighArmor: M.faction1,
    kneeArmor: M.faction2,
    toeArmor: M.faction1,
  });

  const bodyPivot = scalePivot([0, hipY, 0], S);
  const body = new MeshBuilder();
  // Heavy armored torso & chalk chest plate
  body.addBeveledBox(0, 0.02, 0, 0.29, 0.10, 0.21, 0.02, M.gunmetal);
  body.addBeveledBox(0, 0.22, 0, 0.40, 0.34, 0.26, 0.05, M.gunmetal);
  body.addBeveledBox(0, 0.23, 0.04, 0.32, 0.24, 0.24, 0.04, M.chalk);
  body.addBox(0, 0.10, 0, 0.41, 0.05, 0.27, M.faction1);
  // Ammo stabilizer backpack
  body.addBeveledBox(0, 0.24, -0.18, 0.30, 0.28, 0.14, 0.03, M.steel);

  // Armored targeting head with glowing amber optic slit
  body.addBeveledBox(0, 0.43, 0.02, 0.24, 0.17, 0.22, 0.03, M.faction1);
  body.addBox(0, 0.44, 0.125, 0.20, 0.07, 0.03, M.recess);
  body.addBox(0, 0.44, 0.135, 0.16, 0.04, 0.025, M.amberGlow);
  body.addCylinder(0.10, 0.56, -0.04, 0.015, 0.022, 0.18, 5, M.steel);

  // Dual oversized shoulder missile pods with M.faction2 rocket nose caps
  for (const sx of [-1, 1]) {
    const px = sx * 0.31;
    body.addBox(sx * 0.20, 0.32, 0, 0.12, 0.14, 0.16, M.steel);
    body.addBeveledBox(px, 0.39, 0.02, 0.22, 0.24, 0.42, 0.03, { ...M.gunmetal, rot: [-0.08, 0, 0] });
    body.addBox(px + sx * 0.11, 0.39, 0.02, 0.04, 0.14, 0.34, { ...M.faction1, rot: [-0.08, 0, 0] });
    for (const ox of [-0.045, 0.045]) {
      for (const oy of [-0.045, 0.045]) {
        body.addCylinder(px + ox, 0.39 + oy, 0.22, 0.032, 0.032, 0.05, 6, { ...M.recess, axis: 'z' });
        body.addCone(px + ox, 0.39 + oy, 0.27, 0.028, 0.08, 6, { ...M.faction2, axis: 'z' });
      }
    }
    // Forearm balance pods
    body.addBeveledBox(sx * 0.25, 0.14, 0.10, 0.09, 0.12, 0.22, 0.02, M.steel);
  }

  return makeModel('rocket', {
    body: makePart(scaleBuilder(body, S), bodyPivot),
    legL,
    legR,
  }, { radius: 0.38 });
}

function buildEngineerDroid() {
  const S = 1.40;
  const hipY = 0.34;
  const { legL, legR } = buildDroidLegs(0.16, hipY, M.gunmetal, M.steel, {
    scale: S,
    thighArmor: M.chalk,
    toeArmor: M.faction2,
    thighY: -0.08,
    thighH: 0.16,
    kneeY: -0.17,
    shinY: -0.24,
    shinH: 0.14,
    footY: -0.305,
  });

  const bodyPivot = scalePivot([0, hipY, 0], S);
  const body = new MeshBuilder();
  // Low-slung utility chassis in weathered chalk & gunmetal
  body.addBeveledBox(0, 0.02, 0, 0.34, 0.09, 0.22, 0.02, M.steel);
  body.addBeveledBox(0, 0.16, 0.02, 0.44, 0.24, 0.30, 0.05, M.chalk);
  body.addBox(0, 0.08, 0.04, 0.45, 0.05, 0.31, M.faction2);

  // Tool backpack with welding gas canisters & coil pack
  body.addBeveledBox(0, 0.19, -0.20, 0.34, 0.24, 0.16, 0.03, M.gunmetal);
  body.addCylinder(-0.10, 0.22, -0.29, 0.06, 0.06, 0.26, 8, M.faction1);
  body.addCylinder(0.10, 0.22, -0.29, 0.06, 0.06, 0.26, 8, M.faction2);
  body.addCylinder(0.14, 0.38, -0.22, 0.015, 0.02, 0.22, 5, M.steel);

  // Glowing cyan scanner head
  body.addCylinder(0, 0.34, 0.03, 0.16, 0.18, 0.14, 10, M.gunmetal);
  body.addBeveledBox(0, 0.35, 0.12, 0.26, 0.11, 0.12, 0.02, M.recess);
  body.addBox(0, 0.35, 0.17, 0.22, 0.07, 0.04, M.cyanGlow);
  body.addCylinder(-0.08, 0.44, 0.02, 0.04, 0.05, 0.08, 8, M.amberGlow);

  // Bright M.faction2 manipulator repair arms & glowing welder tips
  for (const sx of [-1, 1]) {
    body.addBox(sx * 0.26, 0.19, 0.02, 0.10, 0.11, 0.12, M.steel);
    body.addBeveledBox(sx * 0.28, 0.15, 0.18, 0.10, 0.10, 0.26, 0.02, M.faction2);
    // Articulated pincer claw / torch
    body.addBox(sx * 0.25, 0.15, 0.34, 0.035, 0.08, 0.12, M.steel);
    body.addBox(sx * 0.31, 0.15, 0.34, 0.035, 0.08, 0.12, M.steel);
    body.addCylinder(sx * 0.28, 0.15, 0.36, 0.022, 0.022, 0.09, 6, { ...M.cyanGlow, axis: 'z' });
  }

  return makeModel('engineer', {
    body: makePart(scaleBuilder(body, S), bodyPivot),
    legL,
    legR,
  }, { radius: 0.38 });
}

function buildPurgeDroid() {
  const S = 1.48;
  const hipY = 0.405;
  const { legL, legR } = buildDroidLegs(0.14, hipY, M.gunmetal, M.steel, {
    scale: S,
    kneeArmor: M.faction2,
    toeArmor: M.faction2,
  });

  const bodyPivot = scalePivot([0, hipY, 0], S);
  const body = new MeshBuilder();
  body.addBeveledBox(0, 0.21, 0, 0.42, 0.36, 0.28, 0.06, M.gunmetal);
  body.addBeveledBox(0, 0.27, 0.02, 0.36, 0.18, 0.29, 0.04, M.faction1);
  body.addBox(0, 0.14, 0.01, 0.40, 0.055, 0.295, M.faction2);
  body.addBox(0, 0.25, 0.16, 0.12, 0.07, 0.04, M.faction2);
  body.addBeveledBox(-0.27, 0.31, 0, 0.17, 0.18, 0.22, 0.05, M.faction1);
  body.addBeveledBox(0.27, 0.31, 0, 0.17, 0.18, 0.22, 0.05, M.faction1);
  body.addBox(-0.27, 0.23, 0, 0.18, 0.045, 0.23, M.faction2);
  body.addBox(0.27, 0.23, 0, 0.18, 0.045, 0.23, M.faction2);
  body.addCylinder(0, 0.41, 0.02, 0.17, 0.18, 0.045, 10, M.faction2);
  body.addCylinder(0, 0.50, 0.02, 0.125, 0.165, 0.18, 10, M.faction1);
  body.addCylinder(0, 0.60, 0.02, 0.07, 0.125, 0.06, 10, M.faction1);
  body.addCylinder(0, 0.50, 0.145, 0.065, 0.065, 0.04, 8, { ...M.steel, axis: 'z' });
  body.addCylinder(0, 0.50, 0.162, 0.045, 0.045, 0.03, 8, { ...M.greenGlow, axis: 'z' });
  for (const sx of [-0.12, 0.12]) {
    body.addCylinder(sx, 0.34, -0.23, 0.095, 0.095, 0.34, 8, M.greenGlow);
    body.addCylinder(sx, 0.22, -0.23, 0.098, 0.098, 0.12, 8, M.greenMid);
    body.addCylinder(sx, 0.52, -0.23, 0.105, 0.105, 0.07, 8, M.steel);
    body.addCylinder(sx, 0.14, -0.23, 0.105, 0.105, 0.07, 8, M.steel);
  }
  body.addPipe([[0.12, 0.16, -0.23], [0.27, 0.12, 0.0], [0.24, 0.15, 0.24]], 0.03, 6, M.steel);
  body.addPipe([[-0.12, 0.16, -0.23], [-0.27, 0.12, 0.0], [-0.24, 0.15, 0.24]], 0.03, 6, M.steel);
  body.addBeveledBox(-0.25, 0.15, 0.17, 0.11, 0.12, 0.30, 0.02, M.gunmetal);
  body.addBeveledBox(0.25, 0.15, 0.17, 0.11, 0.12, 0.30, 0.02, M.gunmetal);
  body.addBox(-0.25, 0.15, 0.28, 0.118, 0.125, 0.045, M.faction2);
  body.addBox(0.25, 0.15, 0.28, 0.118, 0.125, 0.045, M.faction2);
  body.addCylinder(-0.25, 0.15, 0.42, 0.038, 0.048, 0.22, 6, { ...M.greenGlow, axis: 'z' });
  body.addCylinder(0.25, 0.15, 0.42, 0.038, 0.048, 0.22, 6, { ...M.greenGlow, axis: 'z' });

  return makeModel('purge', {
    body: makePart(scaleBuilder(body, S), bodyPivot),
    legL,
    legR,
  }, { radius: 0.4 });
}

function buildScout() {
  const S = 1.18;
  const body = new MeshBuilder();
  const wheels = [
    [-0.46, 0.21, 0.48],
    [0.46, 0.21, 0.48],
    [-0.48, 0.21, -0.46],
    [0.48, 0.21, -0.46],
  ];
  for (const [wx, wy, wz] of wheels) {
    body.addCylinder(wx, wy, wz, 0.21, 0.21, 0.18, 12, { ...M.recess, axis: 'x' });
    body.addCylinder(wx, wy, wz, 0.11, 0.11, 0.20, 8, { ...M.gunmetal, axis: 'x' });
  }
  body.addBox(0, 0.21, 0.48, 0.88, 0.08, 0.08, M.steel);
  body.addBox(0, 0.21, -0.46, 0.92, 0.08, 0.08, M.steel);
  body.addBeveledBox(0, 0.32, 0, 0.68, 0.22, 1.24, 0.04, M.gunmetal);
  body.addBeveledBox(0, 0.44, 0.42, 0.58, 0.16, 0.48, 0.04, { ...M.faction1, rot: [0.22, 0, 0] });
  body.addBox(0, 0.32, 0.72, 0.56, 0.18, 0.08, M.steel);
  body.addBox(-0.22, 0.36, 0.68, 0.12, 0.07, 0.06, M.amberGlow);
  body.addBox(0.22, 0.36, 0.68, 0.12, 0.07, 0.06, M.amberGlow);
  body.addBeveledBox(0, 0.48, -0.42, 0.72, 0.24, 0.44, 0.04, M.faction1);
  body.addPipe([[-0.28, 0.42, 0.22], [-0.24, 0.76, -0.02], [-0.26, 0.46, -0.44]], 0.038, 6, M.steel);
  body.addPipe([[0.28, 0.42, 0.22], [0.24, 0.76, -0.02], [0.26, 0.46, -0.44]], 0.038, 6, M.steel);
  body.addBox(0, 0.76, -0.02, 0.52, 0.07, 0.14, M.steel);
  body.addCylinder(-0.26, 0.86, -0.56, 0.012, 0.02, 0.64, 5, M.steel);

  const turretPivot = scalePivot([0, 0.78, -0.04], S);
  const turret = new MeshBuilder();
  turret.addCylinder(0, 0.05, 0, 0.16, 0.18, 0.10, 8, M.gunmetal);
  turret.addBeveledBox(0, 0.16, 0.02, 0.20, 0.16, 0.36, 0.02, M.gunmetal);
  turret.addBox(-0.15, 0.14, -0.02, 0.10, 0.12, 0.16, M.faction1);
  turret.addCylinder(0, 0.16, 0.40, 0.035, 0.042, 0.46, 8, { ...M.steel, axis: 'z' });

  return makeModel('scout', {
    body: makePart(scaleBuilder(body, S)),
    turret: makePart(scaleBuilder(turret, S), turretPivot),
  }, { radius: 0.62 });
}

function buildFlamer() {
  const S = 1.18;
  const dy = -0.035;
  const body = new MeshBuilder();
  body.addTrackAssembly(-0.50, 0.22 + dy, 0, 1.56, 0.44, 0.28, {
    fenderFactionMask: 1.0,
    fenderColor: PALETTE.factions.ironbloom.primary,
  });
  body.addTrackAssembly(0.50, 0.22 + dy, 0, 1.56, 0.44, 0.28, {
    fenderFactionMask: 1.0,
    fenderColor: PALETTE.factions.ironbloom.primary,
  });

  // Sloped armored crawler hull
  body.addBeveledBox(0, 0.34 + dy, 0.02, 0.76, 0.34, 1.32, 0.06, M.gunmetal);
  body.addBox(0, 0.30 + dy, 0.64, 0.74, 0.22, 0.34, { ...M.faction1, rot: [0.52, 0, 0] });
  body.addBox(0, 0.36 + dy, 0.72, 0.44, 0.08, 0.10, M.chalk);
  body.addBox(-0.26, 0.34 + dy, 0.70, 0.10, 0.07, 0.05, M.amberGlow);
  body.addBox(0.26, 0.34 + dy, 0.70, 0.10, 0.07, 0.05, M.amberGlow);

  // Dual pressurized orange & emerald fuel drums on rear + armored feed hoses
  body.addCylinder(-0.22, 0.56 + dy, -0.54, 0.15, 0.15, 0.52, 10, { ...M.faction1, axis: 'z' });
  body.addCylinder(0.22, 0.56 + dy, -0.54, 0.15, 0.15, 0.52, 10, { ...M.greenGlow, axis: 'z' });
  for (const sx of [-0.22, 0.22]) {
    body.addCylinder(sx, 0.56 + dy, -0.34, 0.16, 0.16, 0.07, 10, { ...M.steel, axis: 'z' });
    body.addCylinder(sx, 0.56 + dy, -0.74, 0.16, 0.16, 0.07, 10, { ...M.steel, axis: 'z' });
    body.addPipe([[sx, 0.68 + dy, -0.34], [sx * 0.85, 0.62 + dy, 0.02]], 0.032, 6, M.steel);
  }

  // Twin-barrel flamethrower turret
  const turretPivot = scalePivot([0, 0.50 + dy, 0.08], S);
  const turret = new MeshBuilder();
  turret.addPrism(0, 0.15, -0.02, 6, 0.28, 0.36, 0.28, M.gunmetal);
  turret.addBeveledBox(0, 0.18, -0.22, 0.44, 0.18, 0.22, 0.03, M.faction2);
  turret.addBox(0, 0.31, 0.02, 0.14, 0.08, 0.14, M.amberGlow);
  for (const bx of [-0.14, 0.14]) {
    turret.addCylinder(bx, 0.14, 0.32, 0.055, 0.065, 0.48, 8, { ...M.steel, axis: 'z' });
    turret.addCylinder(bx, 0.14, 0.54, 0.07, 0.07, 0.14, 8, { ...M.faction1, axis: 'z' });
    turret.addCylinder(bx, 0.14, 0.65, 0.036, 0.045, 0.10, 8, { ...M.amberGlow, axis: 'z' });
  }

  return makeModel('flamer', {
    body: makePart(scaleBuilder(body, S)),
    turret: makePart(scaleBuilder(turret, S), turretPivot),
  }, { radius: 0.76 });
}

function buildTank() {
  const S = 1.18;
  const dy = -0.035;
  const body = new MeshBuilder();
  body.addTrackAssembly(-0.52, 0.22 + dy, 0, 1.72, 0.44, 0.30, { fenderFactionMask: 0.0 });
  body.addTrackAssembly(0.52, 0.22 + dy, 0, 1.72, 0.44, 0.30, { fenderFactionMask: 0.0 });

  body.addBeveledBox(0, 0.34 + dy, -0.02, 0.82, 0.34, 1.48, 0.06, M.faction1);
  body.addBox(0, 0.30 + dy, 0.72, 0.80, 0.24, 0.34, { ...M.faction1, rot: [0.48, 0, 0] });
  body.addBeveledBox(-0.52, 0.46 + dy, -0.06, 0.22, 0.16, 0.84, 0.03, M.chalk);
  body.addBeveledBox(0.52, 0.46 + dy, -0.06, 0.22, 0.16, 0.84, 0.03, M.chalk);
  body.addCylinder(-0.22, 0.44 + dy, -0.78, 0.12, 0.12, 0.36, 8, { ...M.gunmetal, axis: 'x' });
  body.addCylinder(0.22, 0.44 + dy, -0.78, 0.12, 0.12, 0.36, 8, { ...M.gunmetal, axis: 'x' });

  const turretPivot = scalePivot([0, 0.50 + dy, -0.04], S);
  const turret = new MeshBuilder();
  turret.addPrism(0, 0.16, -0.04, 4, 0.36, 0.52, 0.32, { ...M.faction1, aspectX: 0.95, aspectZ: 1.25 });
  turret.addBeveledBox(0, 0.18, -0.44, 0.52, 0.22, 0.30, 0.04, M.faction1);
  turret.addCylinder(-0.14, 0.35, -0.10, 0.14, 0.16, 0.10, 8, M.gunmetal);
  turret.addBox(0.16, 0.34, 0.10, 0.12, 0.08, 0.12, M.amberGlow);
  turret.addBeveledBox(0, 0.14, 0.40, 0.24, 0.20, 0.18, 0.03, M.gunmetal);

  const barrelPivot = scalePivot([0, 0.14, 0.46], S);
  const barrel = new MeshBuilder();
  barrel.addCylinder(0, 0, 0.28, 0.065, 0.075, 0.56, 8, { ...M.gunmetal, axis: 'z' });
  barrel.addCylinder(0, 0, 0.44, 0.085, 0.085, 0.18, 8, { ...M.steel, axis: 'z' });
  barrel.addCylinder(0, 0, 0.72, 0.052, 0.058, 0.36, 8, { ...M.gunmetal, axis: 'z' });
  barrel.addBeveledBox(0, 0, 0.94, 0.14, 0.12, 0.14, 0.02, M.steel);

  return makeModel('tank', {
    body: makePart(scaleBuilder(body, S)),
    turret: makePart(scaleBuilder(turret, S), turretPivot),
    barrel: makePart(scaleBuilder(barrel, S), barrelPivot, 'turret'),
  }, { radius: 0.8 });
}

function buildSiege() {
  const buildWalkerLeg = (side) => {
    const leg = new MeshBuilder();
    leg.addCylinder(0, 0, 0, 0.14, 0.14, 0.18, 8, { ...M.steel, axis: 'x' });
    leg.addBeveledBox(0, -0.22, 0.10, 0.18, 0.46, 0.20, 0.03, { ...M.gunmetal, rot: [0.46, 0, 0] });
    leg.addCylinder(0, -0.44, 0.22, 0.11, 0.11, 0.20, 8, { ...M.steel, axis: 'x' });
    leg.addBeveledBox(0, -0.66, 0.04, 0.16, 0.48, 0.18, 0.03, { ...M.steel, rot: [-0.46, 0, 0] });
    leg.addBeveledBox(0, -0.62, 0.14, 0.18, 0.36, 0.10, 0.02, { ...M.faction1, rot: [-0.46, 0, 0] });
    leg.addBeveledBox(0, -0.84, -0.06, 0.26, 0.12, 0.28, 0.03, M.gunmetal);
    leg.addBox(-0.10, -0.85, 0.16, 0.09, 0.10, 0.24, M.steel);
    leg.addBox(0.10, -0.85, 0.16, 0.09, 0.10, 0.24, M.steel);
    leg.addBox(0, -0.85, -0.24, 0.10, 0.10, 0.18, M.steel);
    return makePart(leg, [side * 0.38, 0.90, 0]);
  };

  const legL = buildWalkerLeg(-1);
  const legR = buildWalkerLeg(1);

  const body = new MeshBuilder();
  body.addBeveledBox(0, 0.90, 0, 0.62, 0.20, 0.40, 0.04, M.steel);

  const turretPivot = [0, 1.00, 0];
  const turret = new MeshBuilder();
  turret.addPrism(0, 0.32, 0.04, 4, 0.32, 0.44, 0.60, {
    ...M.gunmetal, aspectX: 0.92, aspectZ: 1.22, rot: [0.16, 0, 0],
  });
  turret.addBeveledBox(0, 0.56, -0.08, 0.50, 0.18, 0.54, 0.04, M.faction1);
  turret.addBox(0, 0.30, 0.40, 0.14, 0.26, 0.06, M.amberGlow);

  for (const sx of [-1, 1]) {
    const px = sx * 0.62;
    turret.addBox(sx * 0.40, 0.38, -0.02, 0.28, 0.16, 0.18, M.steel);
    turret.addBeveledBox(px, 0.42, 0.0, 0.38, 0.40, 0.72, 0.05, { ...M.gunmetal, rot: [-0.14, 0, 0] });
    turret.addBox(px + sx * 0.19, 0.42, 0.0, 0.05, 0.24, 0.58, { ...M.faction1, rot: [-0.14, 0, 0] });
    for (const ox of [-0.08, 0.08]) {
      for (const oy of [-0.08, 0.08]) {
        turret.addCylinder(px + ox, 0.42 + oy, 0.36, 0.048, 0.048, 0.10, 6, {
          ...M.recess, rot: [Math.PI * 0.5 - 0.14, 0, 0],
        });
      }
    }
  }

  return makeModel('siege', {
    body: makePart(body),
    turret: makePart(turret, turretPivot),
    legL,
    legR,
  }, { radius: 0.92 });
}

function buildGunship() {
  // Centered around Y = 0.40 (renderer lifts flying units by hoverHeight)
  const cy = 0.42;
  const body = new MeshBuilder();

  // Armored wasp fuselage in chalk-white + gunmetal + faction1 wings
  body.addBeveledBox(0, cy, -0.06, 0.56, 0.36, 1.38, 0.08, M.chalk);
  body.addPrism(0, cy + 0.02, 0.78, 4, 0.14, 0.32, 0.42, { ...M.gunmetal, axis: 'z', aspectX: 1.2, aspectZ: 0.85 });
  // Cockpit sensor visor + dorsal spine
  body.addBox(0, cy + 0.08, 0.64, 0.38, 0.14, 0.24, { ...M.recess, rot: [0.35, 0, 0] });
  body.addBox(0, cy + 0.08, 0.68, 0.30, 0.08, 0.20, { ...M.cyanGlow, rot: [0.35, 0, 0] });
  body.addBeveledBox(0, cy + 0.22, -0.12, 0.30, 0.14, 0.92, 0.03, M.faction1);
  // Twin angled tail fins
  for (const sx of [-1, 1]) {
    body.addBox(sx * 0.26, cy + 0.18, -0.68, 0.06, 0.34, 0.38, { ...M.gunmetal, rot: [-0.28, 0, -sx * 0.35] });
  }

  // Twin-ducted VTOL hover nacelles flanking the fuselage (matching ref_user_megacity.jpg!)
  for (const sx of [-1, 1]) {
    const nx = sx * 0.66;
    body.addBox(sx * 0.38, cy + 0.02, 0.02, 0.36, 0.12, 0.34, M.steel);
    // Octagonal duct shroud
    body.addPrism(nx, cy + 0.04, 0.02, 8, 0.36, 0.36, 0.28, M.gunmetal);
    body.addPrism(nx, cy + 0.16, 0.02, 8, 0.38, 0.36, 0.08, M.faction2);
    // Glowing cyan hover thruster core & bottom exhaust disc
    body.addCylinder(nx, cy + 0.05, 0.02, 0.24, 0.24, 0.18, 10, M.recess);
    body.addCylinder(nx, cy + 0.02, 0.02, 0.20, 0.20, 0.14, 10, M.cyanGlow);
    // Wingtip missile/sensor pod
    body.addBeveledBox(nx + sx * 0.38, cy + 0.02, 0.04, 0.10, 0.14, 0.48, 0.02, M.faction1);
  }

  // Chin twin-cannon turret
  const turretPivot = [0, cy - 0.18, 0.38];
  const turret = new MeshBuilder();
  turret.addCylinder(0, 0, 0, 0.13, 0.15, 0.12, 8, M.steel);
  turret.addBeveledBox(0, -0.08, 0.02, 0.24, 0.12, 0.24, 0.02, M.gunmetal);
  for (const bx of [-0.07, 0.07]) {
    turret.addCylinder(bx, -0.08, 0.26, 0.026, 0.032, 0.34, 6, { ...M.steel, axis: 'z' });
  }

  return makeModel('gunship', {
    body: makePart(body),
    turret: makePart(turret, turretPivot),
  }, { radius: 0.78 });
}

function buildSwarmer() {
  const S = 1.16;
  const dy = -0.035;
  const body = new MeshBuilder();
  body.addTrackAssembly(-0.52, 0.22 + dy, 0, 1.66, 0.44, 0.28, {
    fenderFactionMask: 1.0,
    fenderColor: PALETTE.factions.ironbloom.primary,
  });
  body.addTrackAssembly(0.52, 0.22 + dy, 0, 1.66, 0.44, 0.28, {
    fenderFactionMask: 1.0,
    fenderColor: PALETTE.factions.ironbloom.primary,
  });

  body.addBeveledBox(0, 0.36 + dy, 0.02, 0.86, 0.32, 1.44, 0.06, M.gunmetal);
  body.addBeveledBox(0, 0.48 + dy, 0.56, 0.68, 0.24, 0.38, 0.04, M.chalk);
  body.addBox(0, 0.50 + dy, 0.73, 0.52, 0.11, 0.06, M.cyanGlow);
  body.addBox(-0.36, 0.44 + dy, 0.22, 0.12, 0.12, 0.82, M.faction1);
  body.addBox(0.36, 0.44 + dy, 0.22, 0.12, 0.12, 0.82, M.faction1);

  const turretPivot = scalePivot([0, 0.56 + dy, -0.16], S);
  const turret = new MeshBuilder();
  turret.addBeveledBox(0, 0.18, 0, 0.76, 0.24, 0.78, 0.04, M.steel);
  turret.addBeveledBox(0, 0.36, -0.06, 0.72, 0.28, 0.66, 0.05, { ...M.gunmetal, rot: [0.36, 0, 0] });
  turret.addBox(0, 0.46, 0.06, 0.68, 0.08, 0.42, { ...M.faction2, rot: [0.36, 0, 0] });
  for (const col of [-0.22, 0, 0.22]) {
    for (const row of [-0.08, 0.14]) {
      turret.addCylinder(col, 0.42 + row * 0.4, 0.18 + row * 0.45, 0.065, 0.065, 0.32, 7, {
        ...M.amberGlow, rot: [0.36, 0, 0],
      });
    }
  }

  return makeModel('swarmer', {
    body: makePart(scaleBuilder(body, S)),
    turret: makePart(scaleBuilder(turret, S), turretPivot),
  }, { radius: 0.84 });
}

function buildEmpWalker() {
  const S = 1.15;
  const body = new MeshBuilder();
  body.addTrackAssembly(-0.50, 0.22, 0, 1.52, 0.42, 0.28, {
    fenderFactionMask: 1.0,
    fenderColor: PALETTE.factions.ironbloom.primary,
  });
  body.addTrackAssembly(0.50, 0.22, 0, 1.52, 0.42, 0.28, {
    fenderFactionMask: 1.0,
    fenderColor: PALETTE.factions.ironbloom.primary,
  });

  body.addBeveledBox(0, 0.36, 0, 0.84, 0.34, 1.32, 0.06, M.chalk);
  body.addBeveledBox(0, 0.56, 0.34, 0.64, 0.24, 0.54, 0.04, M.gunmetal);
  body.addBox(0, 0.58, 0.60, 0.48, 0.10, 0.06, M.cyanGlow);
  body.addBox(-0.34, 0.48, -0.32, 0.18, 0.26, 0.48, M.copper);
  body.addBox(0.34, 0.48, -0.32, 0.18, 0.26, 0.48, M.copper);

  const turretPivot = scalePivot([0, 0.68, -0.08], S);
  const turret = new MeshBuilder();
  turret.addCylinder(0, 0.18, 0, 0.26, 0.32, 0.34, 10, M.gunmetal);
  turret.addCylinder(0, 0.44, 0, 0.16, 0.20, 0.36, 10, M.copper);
  turret.addCylinder(0, 0.66, 0, 0.24, 0.24, 0.16, 12, M.cyanGlow);
  // Phased microwave emitter paddles
  turret.addBeveledBox(0, 0.48, 0.24, 0.64, 0.38, 0.14, 0.04, { ...M.faction1, rot: [-0.22, 0, 0] });
  turret.addBox(0, 0.48, 0.31, 0.50, 0.24, 0.05, { ...M.cyanGlow, rot: [-0.22, 0, 0] });

  return makeModel('empwalker', {
    body: makePart(scaleBuilder(body, S)),
    turret: makePart(scaleBuilder(turret, S), turretPivot),
  }, { radius: 0.80 });
}

function buildRailgun() {
  const S = 1.18;
  const body = new MeshBuilder();
  // Sleek low-hovering maglev chassis with angled armor skirts & cyan levitation thrusters
  body.addBeveledBox(0, 0.24, 0, 1.12, 0.24, 1.72, 0.06, M.gunmetal);
  body.addBeveledBox(-0.56, 0.18, 0, 0.26, 0.22, 1.56, 0.04, M.faction1);
  body.addBeveledBox(0.56, 0.18, 0, 0.26, 0.22, 1.56, 0.04, M.faction1);
  // Maglev under-pad cyan glow strips
  for (const sx of [-0.54, 0.54]) {
    body.addBox(sx, 0.04, 0.42, 0.22, 0.06, 0.48, M.cyanGlow);
    body.addBox(sx, 0.04, -0.42, 0.22, 0.06, 0.48, M.cyanGlow);
  }
  body.addBeveledBox(0, 0.38, 0.56, 0.72, 0.18, 0.54, 0.04, { ...M.chalk, rot: [0.22, 0, 0] });
  body.addBox(0, 0.40, 0.82, 0.46, 0.07, 0.06, M.cyanGlow);

  const turretPivot = scalePivot([0, 0.42, -0.08], S);
  const turret = new MeshBuilder();
  turret.addPrism(0, 0.16, -0.04, 4, 0.38, 0.54, 0.30, { ...M.gunmetal, aspectX: 1.05, aspectZ: 1.35 });
  turret.addBeveledBox(0, 0.24, -0.34, 0.56, 0.22, 0.36, 0.04, M.faction2);
  turret.addBox(0, 0.32, -0.18, 0.26, 0.12, 0.32, M.cyanGlow);

  // Twin parallel electromagnetic accelerator rails
  const barrelPivot = scalePivot([0, 0.18, 0.38], S);
  const barrel = new MeshBuilder();
  for (const bx of [-0.11, 0.11]) {
    barrel.addBox(bx, 0, 0.62, 0.07, 0.12, 1.24, M.steel);
    barrel.addBox(bx, 0.07, 0.66, 0.05, 0.04, 1.12, M.cyanGlow);
  }
  barrel.addBox(0, 0, 0.32, 0.32, 0.14, 0.22, M.faction1);
  barrel.addBox(0, 0, 0.86, 0.30, 0.13, 0.14, M.gunmetal);

  return makeModel('railgun', {
    body: makePart(scaleBuilder(body, S)),
    turret: makePart(scaleBuilder(turret, S), turretPivot),
    barrel: makePart(scaleBuilder(barrel, S), barrelPivot, 'turret'),
  }, { radius: 0.88 });
}

/* ============================================================================
 * TERRAIN-BLENDED VITRIX BIO-MINERAL REEFS & 13 CYBERPUNK / FAUNA PROPS
 * ==========================================================================*/

function buildCrystals() {
  // 1. Standard Vitrix Viridian Cluster: low host-rock footing + unmistakable faceted green crystal spires
  const viridian = new MeshBuilder();
  const rockSlabs = [
    [-0.18, 0.01, 0.14, 0.86, 0.24, 0.64, [0.12, 0.35, -0.10], M.sandstone],
    [0.24, 0.00, -0.16, 0.76, 0.22, 0.58, [-0.14, 1.12, 0.14], M.cliff],
    [-0.10, 0.02, -0.28, 0.64, 0.20, 0.50, [0.16, -0.65, 0.10], M.mossDark],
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
  const volRocks = [
    [-0.16, 0.01, 0.16, 0.84, 0.26, 0.62, [0.14, 0.52, -0.12], M.cliff],
    [0.24, 0.00, -0.14, 0.76, 0.24, 0.58, [-0.16, 1.48, 0.14], M.basalt],
    [-0.08, 0.02, -0.26, 0.62, 0.22, 0.48, [0.14, -0.92, 0.16], M.asphalt],
  ];
  for (const [x, y, z, sx, sy, sz, rot, mat] of volRocks) {
    voltaic.addBeveledBox(x, y, z, sx, sy, sz, 0.06, { ...mat, rot, emissive: 0 });
  }
  voltaic.addCrystalCluster(0.0, 0.06, 0.0, 8, 0.66, 1.30, {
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
      ...(i % 2 === 0 ? M.cliff : M.basalt), rot: [0.22, -a + 0.15, (i % 2 === 0 ? 0.12 : -0.14)],
    });
  }
  seep.addBeveledBox(0.04, 0.04, -0.04, 0.88, 0.08, 0.74, 0.03, { ...M.slagGlow, rot: [0.02, 0.4, -0.02] });
  seep.addBeveledBox(-0.18, 0.10, 0.22, 0.36, 0.18, 0.28, 0.04, { ...M.mossDark, rot: [0.14, 0.7, -0.1] });

  return {
    viridian: makeModel('viridian', { body: makePart(viridian) }),
    voltaic: makeModel('voltaic', { body: makePart(voltaic) }),
    seep: makeModel('seep', { body: makePart(seep) }),
  };
}

function buildProps() {
  const addNeonSignBlade = (mb, x, y, z, w, h, d, matFrame, matGlow) => {
    mb.addBeveledBox(x, y, z, w, h, d, 0.025, matFrame);
    const sx = w >= d ? w * 0.84 : w + 0.04;
    const sz = d > w ? d * 0.84 : d + 0.04;
    mb.addBox(x, y, z, Math.max(0.05, sx), Math.max(0.08, h * 0.86), Math.max(0.05, sz), matGlow);
  };

  const addRoofBillboard = (mb, x, y, z, w, h, rotY, matFrame, matGlowA, matGlowB) => {
    const c = Math.cos(rotY);
    const s = Math.sin(rotY);
    const legOff = w * 0.32;
    mb.addBox(x - c * legOff, y + 0.16, z + s * legOff, 0.08, 0.34, 0.08, M.steel);
    mb.addBox(x + c * legOff, y + 0.16, z - s * legOff, 0.08, 0.34, 0.08, M.steel);
    mb.addBeveledBox(x, y + 0.32 + h * 0.5, z, w, h, 0.14, 0.03, { ...matFrame, rot: [0, rotY, 0] });
    mb.addBox(x + s * 0.08, y + 0.32 + h * 0.5, z + c * 0.08, w * 0.84, h * 0.74, 0.04, { ...matGlowA, rot: [0, rotY, 0] });
    mb.addBox(x - s * 0.08, y + 0.32 + h * 0.5, z - c * 0.08, w * 0.80, h * 0.68, 0.04, { ...matGlowB, rot: [0, rotY, 0] });
  };

  // 1. treeCluster: Gnarled dark bark trunk + 5-7 overlapping Moebius foliage domes
  const treeCluster = new MeshBuilder();
  treeCluster.addCylinder(0, 0.42, 0, 0.15, 0.28, 0.86, 7, M.bark);
  treeCluster.addCylinder(-0.18, 0.72, 0.10, 0.07, 0.12, 0.46, 6, { ...M.bark, rot: [0.22, 0, 0.58] });
  treeCluster.addCylinder(0.18, 0.70, -0.08, 0.07, 0.12, 0.46, 6, { ...M.bark, rot: [-0.22, 0, -0.52] });
  treeCluster.addCylinder(0.04, 0.68, -0.18, 0.06, 0.10, 0.38, 6, { ...M.bark, rot: [-0.52, 0, 0.18] });
  // Splayed root buttresses
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.3;
    treeCluster.addBox(Math.cos(a) * 0.24, 0.10, Math.sin(a) * 0.24, 0.12, 0.22, 0.24, {
      ...M.bark, rot: [0.35, -a + Math.PI * 0.5, 0],
    });
  }
  addFoliageCluster(treeCluster, 0, 1.15, 0, 0.96, { seed: 404, puffCount: 7 });

  // 2. bushMoss: Low clustered olive-green riverbank/cliffside shrubs + small weathered sandstone rock
  const bushMoss = new MeshBuilder();
  bushMoss.addPrism(0.28, 0.14, 0.18, 6, 0.22, 0.36, 0.28, M.sandstone);
  bushMoss.addPrism(0.38, 0.10, -0.12, 5, 0.14, 0.24, 0.20, M.cliff);
  addFoliageCluster(bushMoss, -0.14, 0.22, -0.04, 0.52, { seed: 505, puffCount: 5, squash: 0.72 });
  addFoliageCluster(bushMoss, 0.16, 0.18, 0.22, 0.36, { seed: 506, puffCount: 4, squash: 0.68 });

  // 3. megaTower: Tall asymmetric cyberpunk tower with cantilevered monitor, pipes & rooftop greenery
  const megaTower = new MeshBuilder();
  megaTower.addBeveledBox(0, 0.14, 0, 2.15, 0.28, 1.95, 0.06, M.concrete);
  megaTower.addBeveledBox(-0.12, 1.15, 0.05, 1.65, 1.75, 1.50, 0.08, M.cityHull);
  megaTower.addBeveledBox(0.22, 2.35, -0.10, 1.32, 1.45, 1.24, 0.07, M.cityTrim);
  megaTower.addBeveledBox(0.18, 3.25, -0.05, 1.10, 0.68, 1.16, 0.06, M.cityHull);
  megaTower.addBeveledBox(0.18, 3.30, 0.68, 1.02, 0.72, 0.24, 0.04, M.cityTrim);
  megaTower.addBox(0.18, 3.30, 0.80, 0.82, 0.54, 0.06, M.cityNeonB);
  addPipeBundle(megaTower, -0.96, 0.26, 2.95, 0.15, 4, 0.045, 0.12, 'z', M.steel);
  addPipeBundle(megaTower, 0.90, 0.26, 2.45, -0.25, 3, 0.042, 0.11, 'z', M.gunmetal);
  addSlitWindow(megaTower, -0.45, 1.45, 0.80, 0.18, 0.92, 0.06, M.cityNeonA, 0);
  addSlitWindow(megaTower, 0.32, 2.15, 0.54, 0.18, 0.72, 0.06, M.cityNeonB, 0);
  addSlitWindow(megaTower, -0.96, 1.42, -0.35, 0.20, 0.84, 0.06, M.cityNeonA, Math.PI * 0.5);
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
  neonSign.addBox(0, 1.96, 0.19, 0.42, 0.10, 0.03, M.cityNeonB);
  neonSign.addBox(-0.08, 1.68, 0.19, 0.32, 0.09, 0.03, M.recess);
  neonSign.addBox(0.06, 1.36, 0.19, 0.36, 0.09, 0.03, M.cityNeonB);

  // 5. pipeBridge: Industrial overhead pipe conduit arch/rack with hazard supports
  const pipeBridge = new MeshBuilder();
  for (const sx of [-1.25, 1.25]) {
    pipeBridge.addBeveledBox(sx, 0.12, 0, 0.56, 0.24, 0.88, 0.04, M.concrete);
    pipeBridge.addBox(sx, 0.82, -0.22, 0.16, 1.38, 0.16, { ...M.gunmetal, rot: [0.14, 0, 0] });
    pipeBridge.addBox(sx, 0.82, 0.22, 0.16, 1.38, 0.16, { ...M.gunmetal, rot: [-0.14, 0, 0] });
    addHazardStrip(pipeBridge, sx, 0.32, 0.30, 0.44, 0.14, 0.06, 4, 'x');
  }
  pipeBridge.addBeveledBox(0, 1.48, 0, 2.86, 0.18, 0.74, 0.03, M.steel);
  // Overhead industrial conduit pipes
  pipeBridge.addCylinder(0, 1.72, -0.16, 0.13, 0.13, 3.05, 10, { ...M.steel, axis: 'x' });
  pipeBridge.addCylinder(0, 1.72, 0.16, 0.13, 0.13, 3.05, 10, { ...M.rust, axis: 'x' });
  pipeBridge.addCylinder(0, 1.92, 0, 0.075, 0.075, 3.05, 8, { ...M.faction2, axis: 'x' });
  for (const fx of [-1.0, 0, 1.0]) {
    pipeBridge.addBox(fx, 1.74, 0, 0.10, 0.34, 0.64, M.gunmetal);
  }
  addFoliageCluster(pipeBridge, -1.25, 0.26, 0.36, 0.24, { seed: 707, puffCount: 3, squash: 0.70 });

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
  industrialComplex.addBeveledBox(-0.22, 1.02, -0.10, 1.65, 1.50, 1.55, 0.07, M.cityHull);
  industrialComplex.addBeveledBox(0.54, 1.38, 0.18, 0.96, 2.20, 1.15, 0.07, M.cityTrim);
  industrialComplex.addBeveledBox(-0.32, 1.82, 0.42, 0.86, 0.74, 0.92, 0.06, M.cityTrim);
  addSlitWindow(industrialComplex, -0.32, 1.86, 0.90, 0.58, 0.22, 0.06, M.cityNeonA, 0);
  addSlitWindow(industrialComplex, 0.54, 1.48, 0.78, 0.20, 0.84, 0.06, M.cityNeonB, 0);
  addPipeBundle(industrialComplex, -1.06, 0.24, 2.45, -0.15, 4, 0.048, 0.13, 'z', M.steel);
  industrialComplex.addCylinder(0.62, 2.78, -0.26, 0.14, 0.18, 0.68, 8, M.gunmetal);
  industrialComplex.addBox(0.62, 3.12, -0.26, 0.18, 0.10, 0.18, M.cityNeonA);
  addNeonSignBlade(industrialComplex, 1.08, 1.48, 0.18, 0.20, 1.15, 0.12, M.cityTrim, M.cityNeonB);
  addFoliageCluster(industrialComplex, -0.64, 1.92, -0.44, 0.44, { seed: 901, puffCount: 5, squash: 0.75 });
  addFoliageCluster(industrialComplex, 0.68, 0.44, 0.76, 0.34, { seed: 902, puffCount: 4, squash: 0.72 });

  // 8. ruinedOverpass: Cracked concrete viaduct pier & broken steel highway girder stub
  const ruinedOverpass = new MeshBuilder();
  ruinedOverpass.addBeveledBox(0, 0.14, 0, 1.65, 0.28, 1.10, 0.05, M.concrete);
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
  holoBillboard.addBox(0, 2.15, 0.20, 1.48, 0.86, 0.04, M.cityNeonB);
  holoBillboard.addBox(-0.24, 2.24, 0.23, 0.68, 0.14, 0.03, M.cityNeonA);
  holoBillboard.addBox(0.18, 1.94, 0.23, 0.82, 0.12, 0.03, M.recess);
  holoBillboard.addCylinder(0.58, 2.95, 0, 0.025, 0.038, 0.55, 6, M.steel);

  // 10. cyberCrateCluster: Roadside cargo containers, hazard drums & beacon relay
  const cyberCrateCluster = new MeshBuilder();
  cyberCrateCluster.addBeveledBox(-0.24, 0.30, 0, 1.05, 0.56, 0.62, 0.04, M.megacity);
  cyberCrateCluster.addBeveledBox(0.32, 0.24, 0.22, 0.52, 0.44, 0.48, 0.04, M.chalk);
  cyberCrateCluster.addBox(-0.24, 0.30, 0.32, 0.88, 0.12, 0.04, M.faction2Matte);
  cyberCrateCluster.addCylinder(0.48, 0.22, -0.24, 0.14, 0.14, 0.42, 8, M.rust);
  cyberCrateCluster.addCylinder(0.22, 0.22, -0.30, 0.14, 0.14, 0.42, 8, M.gunmetal);
  cyberCrateCluster.addCylinder(-0.62, 0.62, 0.22, 0.035, 0.04, 1.15, 6, M.steel);
  cyberCrateCluster.addBox(-0.62, 1.22, 0.22, 0.10, 0.10, 0.10, M.amberGlow);

  // 11. acidIslet: Mossy sandstone islet emerging inside the luminous acid river (ref_user_rts_valley.jpg)
  const acidIslet = new MeshBuilder();
  acidIslet.addPrism(0, 0.18, 0, 7, 0.74, 0.96, 0.46, M.mossDark);
  acidIslet.addPrism(-0.10, 0.42, 0.08, 6, 0.48, 0.66, 0.26, M.sandstone);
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
  skyDrone.addBeveledBox(0, skyY, 0, 0.98, 0.54, 1.38, 0.10, M.megacity);
  skyDrone.addBeveledBox(0, skyY + 0.18, -0.08, 0.68, 0.28, 0.94, 0.06, M.chalk);
  skyDrone.addBox(0, skyY, 0.70, 0.62, 0.16, 0.08, M.cyanGlow);
  for (const sx of [-0.62, 0.62]) {
    skyDrone.addCylinder(sx, skyY - 0.08, 0, 0.24, 0.28, 0.36, 8, M.gunmetal);
    skyDrone.addCylinder(sx, skyY - 0.28, 0, 0.18, 0.14, 0.10, 8, M.cyanGlow);
  }

  // 14. cyberSpire: Chamfered stepped corporate spire with vertical glowing corner spines & rooftop beacon crown (zero horizontal wrap rings!)
  const cyberSpire = new MeshBuilder();
  cyberSpire.addBeveledBox(0, 0.30, 0, 2.35, 0.60, 2.35, 0.08, M.concrete);
  cyberSpire.addBeveledBox(0, 2.95, 0, 1.84, 5.10, 1.84, 0.16, M.cityHull);
  cyberSpire.addBeveledBox(0, 6.35, 0, 1.36, 2.45, 1.36, 0.12, M.cityTrim);
  cyberSpire.addBeveledBox(0, 7.85, 0, 0.88, 1.15, 0.88, 0.08, M.cityHull);
  // Four vertical glowing corner spines climbing the spire
  for (const [cx, cz] of [[-0.86, 0.86], [0.86, 0.86], [-0.86, -0.86], [0.86, -0.86]]) {
    cyberSpire.addBox(cx, 3.05, cz, 0.12, 4.70, 0.12, M.cityNeonA);
  }
  // Recessed vertical window slits on all 4 facades
  addSlitWindow(cyberSpire, -0.26, 3.20, 0.92, 0.20, 3.60, 0.07, M.cityNeonB, 0);
  addSlitWindow(cyberSpire, 0.28, 3.65, -0.92, 0.18, 3.10, 0.07, M.cityNeonB, 0);
  addSlitWindow(cyberSpire, -0.92, 3.10, 0.22, 0.20, 3.40, 0.07, M.cityNeonB, Math.PI * 0.5);
  addSlitWindow(cyberSpire, 0.92, 3.55, -0.20, 0.18, 2.95, 0.07, M.cityNeonB, Math.PI * 0.5);
  // Rooftop beacon crown & needle antenna
  cyberSpire.addBeveledBox(0, 8.58, 0, 1.04, 0.18, 1.04, 0.04, M.cityTrim);
  cyberSpire.addBox(0, 8.70, 0, 0.72, 0.10, 0.72, M.cityNeonB);
  cyberSpire.addCylinder(0, 9.45, 0, 0.045, 0.11, 1.65, 6, M.steel);
  cyberSpire.addBox(0, 10.30, 0, 0.16, 0.16, 0.16, M.cityNeonA);
  addNeonSignBlade(cyberSpire, 1.04, 3.85, 0.35, 0.24, 2.15, 0.12, M.cityTrim, M.cityNeonA);
  addNeonSignBlade(cyberSpire, -1.04, 4.45, -0.35, 0.24, 1.95, 0.12, M.cityTrim, M.cityNeonB);
  cyberSpire.addBox(0, 0.82, 0.96, 1.42, 0.10, 0.14, M.cityNeonB);
  addFoliageCluster(cyberSpire, -0.78, 0.55, 0.78, 0.34, { seed: 905, puffCount: 4, squash: 0.7 });

  // 15. habBlock: Dense brutalist cyberpunk residential block with scattered lived-in lit windows, street awning & roof greenery
  const habBlock = new MeshBuilder();
  habBlock.addBeveledBox(0, 0.20, 0, 2.55, 0.40, 2.10, 0.06, M.concrete);
  habBlock.addBeveledBox(0, 1.95, 0, 2.25, 3.25, 1.82, 0.08, M.cityHullMatte);
  habBlock.addBeveledBox(0.24, 3.95, -0.10, 1.55, 1.20, 1.38, 0.06, M.cityTrim);
  // Scattered asymmetrical lit apartment windows (no repetitive stripes!)
  const habWins = [
    [-0.64, 1.28, 0.93, 0.32, 0.18, M.cityNeonB],
    [0.14, 1.36, 0.93, 0.44, 0.16, M.recess],
    [-0.22, 1.96, 0.93, 0.52, 0.18, M.cityNeonA],
    [0.64, 1.90, 0.93, 0.30, 0.18, M.cityNeonB],
    [-0.70, 2.66, 0.93, 0.36, 0.18, M.recess],
    [0.12, 2.58, 0.93, 0.48, 0.20, M.cityNeonB],
    [0.68, 3.16, 0.93, 0.32, 0.18, M.cityNeonA],
    [-0.48, 3.24, 0.93, 0.40, 0.18, M.cityNeonB],
  ];
  for (const [wx, wy, wz, ww, wh, wmat] of habWins) {
    habBlock.addBox(wx, wy, wz, ww, wh, 0.06, wmat);
  }
  habBlock.addBox(0, 0.85, 1.04, 1.95, 0.18, 0.28, M.cityTrim);
  habBlock.addBox(0, 0.82, 1.19, 1.80, 0.08, 0.05, M.cityNeonA);
  habBlock.addBeveledBox(-0.62, 3.72, 0.42, 0.52, 0.44, 0.48, 0.04, M.steel);
  habBlock.addCylinder(0.45, 4.78, 0.22, 0.06, 0.08, 0.75, 6, M.rust);
  addPipeBundle(habBlock, -1.14, 0.38, 3.45, -0.25, 3, 0.045, 0.12, 'z', M.steel);
  addPipeBundle(habBlock, 1.14, 0.38, 2.95, 0.15, 3, 0.042, 0.11, 'z', M.gunmetal);
  addNeonSignBlade(habBlock, 1.24, 2.18, 0.45, 0.24, 1.48, 0.12, M.cityTrim, M.cityNeonA);
  addRoofBillboard(habBlock, 0.24, 4.55, 0.10, 1.12, 0.56, 0.0, M.cityTrim, M.cityNeonB, M.cityNeonA);
  addFoliageCluster(habBlock, -0.68, 3.92, -0.45, 0.44, { seed: 910, puffCount: 5, squash: 0.72 });
  addFoliageCluster(habBlock, 0.82, 0.54, 0.78, 0.38, { seed: 911, puffCount: 4, squash: 0.70 });

  // 16. arcologyBlock: Wide cantilevered corporate complex with vertical glazing bay, twin roof pylons & draped foliage
  const arcologyBlock = new MeshBuilder();
  arcologyBlock.addBeveledBox(0, 0.24, 0, 2.95, 0.48, 2.35, 0.08, M.concrete);
  arcologyBlock.addBeveledBox(-0.22, 1.65, 0, 2.20, 2.45, 1.92, 0.08, M.cityTrim);
  arcologyBlock.addBeveledBox(0.58, 2.25, 0, 1.48, 3.30, 1.68, 0.08, M.cityHull);
  addSlitWindow(arcologyBlock, 0.58, 2.35, 0.85, 0.56, 2.45, 0.07, M.cityNeonA, 0);
  addSlitWindow(arcologyBlock, -0.48, 1.68, 0.97, 0.84, 1.15, 0.07, M.cityNeonB, 0);
  arcologyBlock.addBox(-0.78, 3.05, -0.40, 0.28, 0.90, 0.28, M.gunmetal);
  arcologyBlock.addBox(0.88, 4.10, -0.35, 0.26, 1.05, 0.26, M.gunmetal);
  arcologyBlock.addBox(0.88, 4.68, -0.35, 0.18, 0.14, 0.18, M.cityNeonA);
  addPipeBundle(arcologyBlock, -1.32, 0.46, 2.75, 0.20, 4, 0.048, 0.12, 'z', M.gunmetal);
  addNeonSignBlade(arcologyBlock, 1.40, 2.35, 0.38, 0.24, 1.65, 0.12, M.cityTrim, M.cityNeonB);
  addRoofBillboard(arcologyBlock, 0.48, 3.90, 0.18, 1.18, 0.58, -0.24, M.cityTrim, M.cityNeonA, M.cityNeonB);
  addFoliageCluster(arcologyBlock, -0.48, 3.02, 0.36, 0.52, { seed: 912, puffCount: 5, squash: 0.74 });
  addFoliageCluster(arcologyBlock, 1.15, 0.58, 0.84, 0.42, { seed: 913, puffCount: 4, squash: 0.72 });

  // 17. megaplexBlock: Wide 3-tower interlocking cyberpunk compound block with skybridge & giant monitor
  const megaplexBlock = new MeshBuilder();
  megaplexBlock.addBeveledBox(0, 0.28, 0, 5.45, 0.56, 4.25, 0.10, M.concrete);
  megaplexBlock.addBeveledBox(-1.45, 2.35, 0.18, 2.05, 3.85, 2.65, 0.09, M.cityHull);
  megaplexBlock.addBeveledBox(-1.55, 4.65, -0.10, 1.48, 1.10, 1.85, 0.07, M.cityTrim);
  megaplexBlock.addBeveledBox(0.15, 3.25, -0.35, 2.15, 5.65, 2.40, 0.10, M.cityTrim);
  megaplexBlock.addBeveledBox(0.15, 6.20, -0.35, 1.55, 0.95, 1.70, 0.07, M.cityHull);
  megaplexBlock.addBeveledBox(0.15, 5.20, 1.02, 1.52, 1.02, 0.30, 0.05, M.cityTrim);
  megaplexBlock.addBox(0.15, 5.20, 1.18, 1.24, 0.76, 0.06, M.cityNeonB);
  megaplexBlock.addBeveledBox(1.75, 1.95, 0.48, 1.68, 3.05, 2.30, 0.08, M.cityHullMatte);
  megaplexBlock.addBeveledBox(-0.10, 2.45, 1.25, 3.45, 0.48, 0.82, 0.05, M.cityHull);
  addSlitWindow(megaplexBlock, -0.10, 2.48, 1.68, 2.85, 0.16, 0.06, M.cityNeonA, 0);
  addSlitWindow(megaplexBlock, -1.65, 2.75, 1.52, 0.26, 2.40, 0.06, M.cityNeonB, 0);
  addSlitWindow(megaplexBlock, 1.75, 2.05, 1.65, 0.34, 1.85, 0.06, M.cityNeonA, 0);
  addPipeBundle(megaplexBlock, -2.52, 0.52, 4.10, 0.18, 4, 0.055, 0.14, 'z', M.steel);
  addPipeBundle(megaplexBlock, 2.62, 0.52, 3.30, 0.35, 3, 0.052, 0.13, 'z', M.rust);
  megaplexBlock.addCylinder(-0.18, 7.15, -0.45, 0.04, 0.07, 1.15, 6, M.steel);
  megaplexBlock.addCylinder(0.45, 7.02, -0.25, 0.035, 0.055, 0.90, 6, M.steel);
  megaplexBlock.addBox(-0.18, 7.75, -0.45, 0.18, 0.18, 0.18, M.cityNeonA);
  addRoofBillboard(megaplexBlock, -1.55, 5.20, -0.05, 1.24, 0.62, 0.12, M.cityTrim, M.cityNeonA, M.cityNeonB);
  addNeonSignBlade(megaplexBlock, 2.66, 2.15, 0.55, 0.28, 1.85, 0.14, M.cityTrim, M.cityNeonB);
  addFoliageCluster(megaplexBlock, -1.75, 4.42, 0.88, 0.58, { seed: 914, puffCount: 6, squash: 0.74 });
  addFoliageCluster(megaplexBlock, 1.75, 3.62, 0.55, 0.52, { seed: 915, puffCount: 5, squash: 0.74 });
  addFoliageCluster(megaplexBlock, -2.25, 0.68, 1.55, 0.48, { seed: 916, puffCount: 5, squash: 0.70 });

  // 18. skylineCitadel: Towering twin-spire corporate megastructure with vertical atrium glazing & elevated sky-gantry (zero horizontal wrap rings!)
  const skylineCitadel = new MeshBuilder();
  skylineCitadel.addBeveledBox(0, 0.32, 0, 4.75, 0.64, 3.95, 0.10, M.concrete);
  skylineCitadel.addBeveledBox(-0.35, 1.55, 0, 3.75, 1.95, 3.10, 0.09, M.cityHull);
  skylineCitadel.addBeveledBox(1.35, 1.45, 0.92, 1.58, 1.75, 1.48, 0.07, M.cityTrim);
  skylineCitadel.addBeveledBox(1.35, 2.55, 1.12, 1.18, 0.82, 1.12, 0.06, M.cityHullMatte);
  // West main spire & East secondary spire
  skylineCitadel.addBeveledBox(-1.05, 5.25, -0.15, 1.85, 5.80, 1.95, 0.10, M.cityTrim);
  skylineCitadel.addBeveledBox(-1.05, 8.65, -0.15, 1.25, 1.45, 1.35, 0.07, M.cityHull);
  skylineCitadel.addBeveledBox(1.10, 4.55, -0.35, 1.65, 4.45, 1.75, 0.09, M.cityHull);
  skylineCitadel.addBeveledBox(1.10, 7.15, -0.35, 1.12, 1.05, 1.18, 0.06, M.cityTrim);
  // Illuminated elevated sky-gantry linking both spires
  skylineCitadel.addBeveledBox(0.02, 5.35, -0.25, 2.25, 0.56, 0.92, 0.05, M.cityTrim);
  skylineCitadel.addBox(0.02, 5.35, 0.23, 1.75, 0.20, 0.06, M.cityNeonA);
  // Tall recessed vertical atrium glazing columns on both spires
  addSlitWindow(skylineCitadel, -1.05, 5.30, 0.84, 0.42, 4.80, 0.07, M.cityNeonA, 0);
  addSlitWindow(skylineCitadel, -1.05, 5.30, -1.12, 0.42, 4.80, 0.07, M.cityNeonB, 0);
  addSlitWindow(skylineCitadel, 1.10, 4.55, 0.54, 0.36, 3.60, 0.07, M.cityNeonB, 0);
  addSlitWindow(skylineCitadel, 1.94, 4.55, -0.35, 0.30, 3.40, 0.07, M.cityNeonA, Math.PI * 0.5);
  // Parapet trims & asymmetrical spires
  skylineCitadel.addCylinder(-1.05, 9.95, -0.15, 0.05, 0.11, 1.35, 6, M.steel);
  skylineCitadel.addBox(-1.05, 10.65, -0.15, 0.18, 0.18, 0.18, M.cityNeonA);
  skylineCitadel.addCylinder(1.25, 8.15, -0.25, 0.035, 0.065, 1.10, 6, M.steel);
  skylineCitadel.addBox(1.25, 8.72, -0.25, 0.16, 0.16, 0.16, M.cityNeonB);
  addRoofBillboard(skylineCitadel, 1.35, 2.96, 1.12, 1.05, 0.56, 0.0, M.cityTrim, M.cityNeonB, M.cityNeonA);
  addNeonSignBlade(skylineCitadel, -2.06, 5.10, 0.25, 0.28, 2.85, 0.14, M.cityTrim, M.cityNeonB);
  addPipeBundle(skylineCitadel, -2.04, 0.62, 7.20, 0.10, 4, 0.055, 0.14, 'z', M.steel);
  addFoliageCluster(skylineCitadel, -1.65, 2.68, 1.15, 0.56, { seed: 917, puffCount: 5, squash: 0.75 });
  addFoliageCluster(skylineCitadel, 1.25, 7.75, -0.20, 0.44, { seed: 918, puffCount: 4, squash: 0.72 });

  // 19. urbanCanopyBlock: Terraced industrial-hab block with cantilevered control deck & overgrown valley greenery
  const urbanCanopyBlock = new MeshBuilder();
  urbanCanopyBlock.addBeveledBox(0, 0.24, 0, 5.10, 0.48, 4.10, 0.09, M.concrete);
  urbanCanopyBlock.addBeveledBox(-0.68, 1.65, -0.15, 3.15, 2.45, 3.10, 0.09, M.cityHull);
  urbanCanopyBlock.addBeveledBox(1.35, 2.15, 0.10, 1.75, 3.45, 2.55, 0.09, M.cityTrim);
  addCantileverCabin(urbanCanopyBlock, 1.20, 2.75, 1.62, 1.65, 1.15, 1.10, M.cityTrim, M.cityNeonA, '+z');
  urbanCanopyBlock.addBeveledBox(-0.75, 3.48, -0.35, 2.05, 1.45, 1.85, 0.07, M.cityHullMatte);
  urbanCanopyBlock.addBeveledBox(1.35, 4.35, -0.15, 1.22, 1.15, 1.38, 0.06, M.cityHull);
  addSlitWindow(urbanCanopyBlock, -0.75, 3.52, 0.60, 1.12, 0.24, 0.06, M.cityNeonB, 0);
  addSlitWindow(urbanCanopyBlock, -0.72, 1.75, 1.42, 1.65, 0.24, 0.06, M.cityNeonA, 0);
  addPipeBundle(urbanCanopyBlock, -2.28, 0.48, 3.10, -0.35, 4, 0.052, 0.13, 'z', M.steel);
  addPipeBundle(urbanCanopyBlock, 2.26, 0.48, 3.80, 0.05, 3, 0.050, 0.12, 'z', M.gunmetal);
  addRoofBillboard(urbanCanopyBlock, 1.35, 4.92, -0.15, 1.10, 0.58, 0.25, M.cityTrim, M.cityNeonB, M.cityNeonA);
  addNeonSignBlade(urbanCanopyBlock, -2.35, 1.85, 0.55, 0.28, 1.55, 0.14, M.cityTrim, M.cityNeonA);
  addFoliageCluster(urbanCanopyBlock, -1.65, 2.98, 0.72, 0.68, { seed: 919, puffCount: 6, squash: 0.76 });
  addFoliageCluster(urbanCanopyBlock, -0.18, 4.32, -0.25, 0.56, { seed: 920, puffCount: 5, squash: 0.74 });
  addFoliageCluster(urbanCanopyBlock, 0.45, 0.72, 1.55, 0.62, { seed: 921, puffCount: 6, squash: 0.70 });
  addFoliageCluster(urbanCanopyBlock, -1.95, 0.70, 1.42, 0.54, { seed: 922, puffCount: 5, squash: 0.70 });

  // ============================================================================
  // 10 NEW DISTINCT CYBERPUNK ARCHITECTURAL ARCHETYPES
  // ============================================================================

  // 20. pyramidZiggurat: 4-tier brutalist corporate pyramid ziggurat with diagonal corner buttresses & glowing apex beacon
  const pyramidZiggurat = new MeshBuilder();
  pyramidZiggurat.addBeveledBox(0, 0.24, 0, 4.60, 0.48, 4.60, 0.08, M.concrete);
  pyramidZiggurat.addBeveledBox(0, 1.08, 0, 3.95, 1.25, 3.95, 0.14, M.cityHull);
  pyramidZiggurat.addBeveledBox(0, 2.28, 0, 3.05, 1.20, 3.05, 0.12, M.cityTrim);
  pyramidZiggurat.addBeveledBox(0, 3.42, 0, 2.20, 1.15, 2.20, 0.10, M.cityHull);
  pyramidZiggurat.addBeveledBox(0, 4.46, 0, 1.38, 1.00, 1.38, 0.08, M.cityTrim);
  pyramidZiggurat.addBeveledBox(0, 5.20, 0, 0.78, 0.52, 0.78, 0.05, M.cityNeonA);
  pyramidZiggurat.addCylinder(0, 5.88, 0, 0.04, 0.09, 0.90, 6, M.steel);
  // 4 diagonal sloped buttress fins at corners
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
    pyramidZiggurat.addBox(Math.cos(a) * 1.95, 1.75, Math.sin(a) * 1.95, 0.34, 3.20, 0.76, {
      ...M.cityTrim, rot: [0, -a + Math.PI * 0.5, 0.34],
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
  hexArcology.addPrism(-0.32, 3.65, -0.24, 6, 0.68, 0.72, 0.30, M.cityTrim);
  addFoliageCluster(hexArcology, 0.42, 2.38, 0.34, 0.38, { seed: 931, puffCount: 4, squash: 0.72 });
  // Vertical glowing ribs along 3 alternating hex corners
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.52;
    hexArcology.addBox(Math.cos(a) * 1.14, 2.75, Math.sin(a) * 1.14, 0.14, 4.10, 0.14, i === 0 ? M.cityNeonB : M.cityNeonA);
  }
  hexArcology.addCylinder(-0.22, 6.45, 0.12, 0.04, 0.06, 0.70, 6, M.steel);
  hexArcology.addPrism(-0.22, 6.72, 0.24, 8, 0.36, 0.10, 0.22, { ...M.cityTrim, rot: [0.65, 0, 0] });
  hexArcology.addBox(-0.22, 6.80, 0.26, 0.10, 0.10, 0.10, M.cityNeonA);
  addRoofBillboard(hexArcology, 0.18, 6.12, -0.10, 0.92, 0.46, 0.32, M.cityTrim, M.cityNeonB, M.cityNeonA);
  addNeonSignBlade(hexArcology, 1.24, 2.35, 0.12, 0.24, 1.65, 0.12, M.cityTrim, M.cityNeonB);

  // 22. neonShantyStack: Asymmetrical Kowloon-style stacked hab containers, exterior ducts & dual vertical neon sign blades
  const neonShantyStack = new MeshBuilder();
  neonShantyStack.addBeveledBox(0, 0.16, 0, 2.80, 0.32, 2.30, 0.05, M.concrete);
  neonShantyStack.addBeveledBox(-0.35, 0.78, 0.10, 1.55, 0.96, 1.35, 0.05, M.cityHullMatte);
  neonShantyStack.addBeveledBox(0.55, 0.86, -0.15, 1.18, 1.10, 1.25, 0.05, M.cityTrim);
  neonShantyStack.addBeveledBox(0.12, 1.72, 0.16, 1.65, 0.92, 1.15, 0.05, { ...M.cityHull, rot: [0, 0.08, 0] });
  neonShantyStack.addBeveledBox(-0.48, 2.48, -0.12, 1.25, 0.88, 1.12, 0.05, { ...M.cityTrim, rot: [0, -0.10, 0] });
  neonShantyStack.addBeveledBox(0.38, 2.75, 0.14, 0.92, 1.10, 0.92, 0.04, M.cityHullMatte);
  // AC boxes & exterior tangled ducts
  neonShantyStack.addBox(-0.98, 1.55, 0.52, 0.32, 0.24, 0.28, M.steel);
  neonShantyStack.addBox(0.95, 1.82, 0.42, 0.28, 0.24, 0.26, M.steel);
  addPipeBundle(neonShantyStack, -1.16, 0.32, 2.65, -0.18, 3, 0.042, 0.10, 'z', M.rust);
  // Scattered apartment windows + 2 projecting vertical neon sign blades
  neonShantyStack.addBox(-0.52, 0.84, 0.80, 0.36, 0.22, 0.05, M.cityNeonB);
  neonShantyStack.addBox(0.45, 1.78, 0.76, 0.42, 0.22, 0.05, M.cityNeonB);
  neonShantyStack.addBeveledBox(1.12, 2.15, 0.62, 0.14, 1.55, 0.56, 0.03, M.cityTrim);
  neonShantyStack.addBox(1.12, 2.15, 0.62, 0.18, 1.32, 0.42, M.cityNeonA);
  neonShantyStack.addBeveledBox(-1.12, 1.85, 0.72, 0.14, 1.20, 0.48, 0.03, M.cityTrim);
  neonShantyStack.addBox(-1.12, 1.85, 0.72, 0.18, 0.98, 0.34, M.cityNeonB);
  neonShantyStack.addBox(0, 0.56, 0.92, 1.38, 0.10, 0.24, M.cityNeonA);
  addRoofBillboard(neonShantyStack, 0.32, 3.30, 0.12, 0.88, 0.44, -0.18, M.cityTrim, M.cityNeonA, M.cityNeonB);

  // 23. dataMonolith: Twin-blade narrow server obelisk joined by upper bridge with vertical LED server-rack columns
  const dataMonolith = new MeshBuilder();
  dataMonolith.addBeveledBox(0, 0.22, 0, 2.55, 0.44, 2.05, 0.06, M.concrete);
  dataMonolith.addBeveledBox(-0.56, 2.95, 0, 0.78, 5.10, 1.48, 0.06, M.cityHull);
  dataMonolith.addBeveledBox(0.56, 3.25, 0, 0.78, 5.70, 1.48, 0.06, M.cityTrim);
  // Upper joining server bridge & twin louver cooling spines
  dataMonolith.addBeveledBox(0, 4.65, 0, 1.78, 0.86, 1.12, 0.05, M.cityTrim);
  dataMonolith.addBeveledBox(0, 1.45, 0, 1.38, 0.52, 0.92, 0.04, M.gunmetal);
  // Vertical LED server-rack columns
  dataMonolith.addBox(-0.56, 2.95, 0.76, 0.16, 4.30, 0.06, M.cityNeonA);
  dataMonolith.addBox(-0.34, 2.95, 0.76, 0.08, 4.10, 0.06, M.cityNeonB);
  dataMonolith.addBox(0.56, 3.25, 0.76, 0.16, 4.80, 0.06, M.cityNeonB);
  dataMonolith.addBox(0.36, 3.25, 0.76, 0.08, 4.60, 0.06, M.cityNeonA);
  dataMonolith.addBox(-0.56, 2.95, -0.76, 0.16, 4.20, 0.06, M.cityNeonA);
  dataMonolith.addBox(0.56, 3.25, -0.76, 0.16, 4.70, 0.06, M.cityNeonB);
  for (let ly = 1.2; ly <= 4.8; ly += 0.9) {
    dataMonolith.addBox(-0.98, ly, 0, 0.10, 0.34, 1.18, M.steel);
    dataMonolith.addBox(0.98, ly, 0, 0.10, 0.34, 1.18, M.steel);
  }
  dataMonolith.addBox(0.56, 6.24, 0, 0.24, 0.24, 0.24, M.cityNeonA);
  dataMonolith.addBox(-0.56, 5.64, 0, 0.22, 0.22, 0.22, M.cityNeonB);
  addNeonSignBlade(dataMonolith, 1.06, 3.45, 0.18, 0.24, 2.25, 0.12, M.cityTrim, M.cityNeonA);

  // 24. domeConservatory: Wide concrete bio-lab podium topped with faceted glowing geodesic dome & twin silos
  const domeConservatory = new MeshBuilder();
  domeConservatory.addBeveledBox(0, 0.22, 0, 3.65, 0.44, 3.25, 0.08, M.concrete);
  domeConservatory.addBeveledBox(0, 0.92, 0, 3.15, 0.96, 2.75, 0.07, M.cityHullMatte);
  // Twin cylindrical containment silos on left wing
  domeConservatory.addCylinder(-1.18, 1.65, -0.58, 0.40, 0.42, 1.55, 10, M.cityTrim);
  domeConservatory.addCylinder(-1.18, 1.65, 0.58, 0.40, 0.42, 1.55, 10, M.cityTrim);
  domeConservatory.addBox(-1.18, 2.48, -0.58, 0.22, 0.14, 0.22, M.cityNeonB);
  // Geodesic dome tiers + exterior ribs
  domeConservatory.addPrism(0.28, 1.68, 0, 8, 1.05, 1.24, 0.62, M.cityNeonA);
  domeConservatory.addPrism(0.28, 2.22, 0, 8, 0.62, 1.05, 0.52, M.cityNeonA);
  domeConservatory.addPrism(0.28, 2.58, 0, 8, 0.22, 0.62, 0.24, M.cityTrim);
  domeConservatory.addBox(0.28, 2.76, 0, 0.22, 0.18, 0.22, M.cityNeonB);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    domeConservatory.addBox(0.28 + Math.cos(a) * 0.96, 1.92, Math.sin(a) * 0.96, 0.14, 1.10, 0.14, M.cityTrim);
  }
  addFoliageCluster(domeConservatory, -0.82, 1.62, 0.02, 0.56, { seed: 932, puffCount: 6, squash: 0.76 });
  addFoliageCluster(domeConservatory, 1.18, 1.54, 0.98, 0.44, { seed: 933, puffCount: 4, squash: 0.72 });
  domeConservatory.addBox(0, 0.78, 1.44, 1.52, 0.12, 0.18, M.cityNeonB);
  addNeonSignBlade(domeConservatory, 1.64, 1.15, 0.22, 0.22, 0.96, 0.12, M.cityTrim, M.cityNeonA);

  // 25. vertSignTower: Tall Neo-Tokyo commercial shaft dominated by 3 oversized vertical projecting neon sign blades
  const vertSignTower = new MeshBuilder();
  vertSignTower.addBeveledBox(0, 0.20, 0, 2.05, 0.40, 2.05, 0.06, M.concrete);
  vertSignTower.addBeveledBox(0, 2.75, 0, 1.48, 4.70, 1.48, 0.08, M.cityHull);
  vertSignTower.addBeveledBox(0, 5.45, -0.10, 1.08, 0.85, 1.08, 0.06, M.cityTrim);
  // 3 huge vertical projecting neon blade billboards on steel brackets
  vertSignTower.addBox(0.95, 3.20, 0.12, 0.52, 2.95, 0.18, M.cityTrim);
  vertSignTower.addBox(1.02, 3.20, 0.23, 0.44, 2.65, 0.06, M.cityNeonA);
  vertSignTower.addBox(1.02, 3.20, -0.01, 0.44, 2.65, 0.06, M.cityNeonA);
  vertSignTower.addBox(-0.92, 2.45, 0.18, 0.44, 2.15, 0.16, M.cityTrim);
  vertSignTower.addBox(-0.98, 2.45, 0.28, 0.36, 1.88, 0.06, M.cityNeonB);
  vertSignTower.addBox(0.12, 3.85, 0.94, 0.18, 2.25, 0.46, M.cityTrim);
  vertSignTower.addBox(0.23, 3.85, 1.00, 0.06, 1.98, 0.38, M.cityNeonB);
  // Rooftop water tank + HVAC cube
  vertSignTower.addCylinder(-0.24, 6.24, 0.18, 0.24, 0.24, 0.62, 8, M.steel);
  vertSignTower.addBeveledBox(0.28, 6.06, -0.22, 0.38, 0.36, 0.38, 0.03, M.gunmetal);
  addRoofBillboard(vertSignTower, 0, 5.88, 0.12, 1.02, 0.52, 0.22, M.cityTrim, M.cityNeonA, M.cityNeonB);
  vertSignTower.addBox(0, 0.88, 0.80, 1.16, 0.10, 0.20, M.cityNeonA);

  // 26. refinerySiloBlock: Heavy cracking plant with twin giant cylindrical storage silos, catwalk, pipes & flare stack
  const refinerySiloBlock = new MeshBuilder();
  refinerySiloBlock.addBeveledBox(0, 0.20, 0, 3.95, 0.40, 2.85, 0.07, M.concrete);
  // Twin oversized industrial storage tanks
  refinerySiloBlock.addCylinder(-0.95, 1.68, 0.12, 0.72, 0.76, 2.60, 12, M.cityHull);
  refinerySiloBlock.addCylinder(-0.95, 3.04, 0.12, 0.56, 0.72, 0.26, 12, M.cityTrim);
  refinerySiloBlock.addCylinder(0.88, 1.48, -0.18, 0.64, 0.68, 2.20, 12, M.cityHullMatte);
  refinerySiloBlock.addCylinder(0.88, 2.64, -0.18, 0.50, 0.64, 0.24, 12, M.cityTrim);
  // Upper catwalk bridge between silos & diagonal truss braces
  refinerySiloBlock.addBeveledBox(-0.04, 2.48, -0.02, 1.55, 0.22, 0.48, 0.03, M.cityTrim);
  refinerySiloBlock.addPipe([[0.05, 0.42, 0.75], [0.85, 2.15, -0.05]], 0.07, 7, M.rust);
  refinerySiloBlock.addPipe([[-0.15, 0.42, -0.65], [-0.88, 2.45, 0.05]], 0.07, 7, M.steel);
  // Vertical illuminated gauge strip on front silo + flare stack
  refinerySiloBlock.addBox(-0.95, 1.72, 0.88, 0.14, 1.85, 0.06, M.cityNeonB);
  refinerySiloBlock.addCylinder(1.42, 2.35, 0.68, 0.16, 0.22, 3.95, 8, M.steel);
  refinerySiloBlock.addBox(1.42, 4.38, 0.68, 0.26, 0.22, 0.26, M.cityNeonA);
  addPipeBundle(refinerySiloBlock, -0.05, 0.40, 2.35, 0.82, 3, 0.052, 0.13, 'z', M.steel);
  addNeonSignBlade(refinerySiloBlock, -1.78, 1.68, 0.18, 0.22, 1.35, 0.12, M.cityTrim, M.cityNeonA);

  // 27. cantileverPlaza: Dramatic inverted-L cantilevered brutalist block on thick piers with glowing soffit plaza
  const cantileverPlaza = new MeshBuilder();
  cantileverPlaza.addBeveledBox(0, 0.18, 0, 3.90, 0.36, 3.10, 0.07, M.concrete);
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
  cantileverPlaza.addBox(0.45, 4.05, 0.10, 0.16, 0.65, 0.16, M.steel);
  cantileverPlaza.addBox(0.95, 4.42, 0.10, 1.35, 0.14, 0.14, { ...M.faction2, rot: [0, 0, 0.18] });
  addRoofBillboard(cantileverPlaza, -0.85, 4.38, -0.25, 1.08, 0.54, 0.15, M.cityTrim, M.cityNeonB, M.cityNeonA);
  addNeonSignBlade(cantileverPlaza, -1.86, 2.15, 0.24, 0.24, 1.65, 0.12, M.cityTrim, M.cityNeonA);
  addFoliageCluster(cantileverPlaza, 0.25, 0.56, 0.45, 0.44, { seed: 934, puffCount: 5, squash: 0.72 });

  // 28. commsRelayTower: Bunker base + tall lattice-style broadcast tower with 3 radar dishes & vertical conduit
  const commsRelayTower = new MeshBuilder();
  commsRelayTower.addBeveledBox(0, 0.20, 0, 2.35, 0.40, 2.35, 0.06, M.concrete);
  commsRelayTower.addBeveledBox(0, 0.88, 0, 1.82, 0.96, 1.82, 0.07, M.cityTrim);
  // 4 tapered lattice legs + mid platform
  for (const [lx, lz] of [[-0.68, -0.68], [0.68, -0.68], [-0.68, 0.68], [0.68, 0.68]]) {
    commsRelayTower.addPipe([[lx, 1.32, lz], [lx * 0.36, 5.85, lz * 0.36]], 0.075, 6, M.steel);
  }
  commsRelayTower.addBeveledBox(0, 3.45, 0, 1.15, 0.22, 1.15, 0.04, M.cityHull);
  commsRelayTower.addBeveledBox(0, 5.25, 0, 0.84, 0.22, 0.84, 0.04, M.cityTrim);
  // Glowing vertical central conduit & high aviation beacon
  commsRelayTower.addCylinder(0, 3.65, 0, 0.10, 0.12, 4.65, 8, M.cityNeonA);
  commsRelayTower.addCylinder(0, 6.55, 0, 0.035, 0.06, 1.45, 6, M.steel);
  commsRelayTower.addBox(0, 7.32, 0, 0.22, 0.22, 0.22, M.cityNeonB);
  // 3 angled parabolic radar dishes on platform edges
  commsRelayTower.addPrism(0.68, 3.68, 0.35, 8, 0.48, 0.12, 0.26, { ...M.cityHullMatte, rot: [0.55, -0.65, 0] });
  commsRelayTower.addPrism(-0.68, 3.72, -0.25, 8, 0.44, 0.12, 0.24, { ...M.cityHullMatte, rot: [-0.55, 0.75, 0] });
  commsRelayTower.addPrism(0.15, 5.45, 0.56, 8, 0.40, 0.10, 0.22, { ...M.cityHullMatte, rot: [0.62, 0, 0] });
  commsRelayTower.addBox(0, 0.88, 0.94, 1.24, 0.18, 0.06, M.cityNeonA);
  addNeonSignBlade(commsRelayTower, 1.02, 1.28, 0, 0.20, 0.92, 0.10, M.cityTrim, M.cityNeonB);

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
  cyberFence.addBeveledBox(0, 0.46, 0, 0.24, 0.10, 0.32, 0.02, M.cityTrim);
  // Illuminated warning strips on front & back barrier faces
  cyberFence.addBox(0, 0.34, 0.145, 1.12, 0.065, 0.02, M.cityNeonA);
  cyberFence.addBox(0, 0.34, -0.145, 1.12, 0.065, 0.02, M.cityNeonA);
  // Steel security fence posts + angled top security brackets + glowing LED tips
  for (const px of [-0.82, 0, 0.82]) {
    cyberFence.addBox(px, 0.80, 0, 0.08, 0.68, 0.09, M.steel);
    cyberFence.addBox(px, 1.15, 0.04, 0.08, 0.14, 0.16, { ...M.cityTrim, rot: [0.35, 0, 0] });
    cyberFence.addBox(px, 1.24, 0.06, 0.09, 0.08, 0.09, M.cityNeonA);
  }
  // Horizontal steel crossbars, top security rail & vertical security slats
  cyberFence.addBox(0, 0.64, 0, 1.72, 0.055, 0.055, M.steel);
  cyberFence.addBox(0, 0.96, 0, 1.72, 0.06, 0.06, M.steel);
  cyberFence.addBox(0, 1.10, 0.02, 1.74, 0.04, 0.04, M.cityTrim);
  for (const vx of [-0.54, -0.27, 0.27, 0.54]) {
    cyberFence.addBox(vx, 0.80, 0, 0.035, 0.56, 0.035, M.steel);
  }

  // 31. streetLamp: Sleek angled cyberpunk streetlamp post with overhead luminaire hood + bright downward emitter + bollard collar
  const streetLamp = new MeshBuilder();
  streetLamp.addBeveledBox(0, 0.10, 0, 0.54, 0.20, 0.54, 0.04, M.concrete);
  streetLamp.addPrism(0, 0.42, 0, 6, 0.15, 0.21, 0.48, M.cityTrim);
  streetLamp.addPrism(0, 0.60, 0, 6, 0.17, 0.17, 0.08, M.cityNeonB);
  streetLamp.addCylinder(0, 1.48, 0, 0.068, 0.095, 1.72, 8, M.cityTrim);
  streetLamp.addBeveledBox(0, 1.25, -0.10, 0.16, 0.32, 0.14, 0.02, M.steel);
  // Swept cantilevered overhead arm + diagonal brace
  streetLamp.addPipe([[0, 2.30, 0], [0, 2.95, 0.26], [0, 3.12, 0.88]], 0.055, 7, M.cityTrim);
  streetLamp.addPipe([[0, 2.52, 0.04], [0, 3.04, 0.54]], 0.028, 6, M.steel);
  // Overhead luminaire hood + bright downward emitter
  streetLamp.addBeveledBox(0, 3.16, 1.02, 0.36, 0.14, 0.64, 0.03, { ...M.cityTrim, rot: [0.06, 0, 0] });
  streetLamp.addBox(0, 3.25, 0.96, 0.14, 0.08, 0.46, M.steel);
  streetLamp.addBox(0, 3.07, 1.04, 0.26, 0.06, 0.48, { ...M.cityNeonB, rot: [0.06, 0, 0] });
  streetLamp.addBox(0, 3.16, 1.34, 0.24, 0.05, 0.04, M.cityNeonB);

  // 32. parkedCar: Miniature city-scale cyberpunk wedge coupe / utility van (~0.20x0.13x0.44)
  const parkedCar = new MeshBuilder();
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      parkedCar.addCylinder(sx * 0.62, 0.20, sz * 0.74, 0.20, 0.20, 0.18, 10, { ...M.recess, axis: 'x' });
      parkedCar.addCylinder(sx * 0.63, 0.20, sz * 0.74, 0.10, 0.10, 0.19, 8, { ...M.cityTrim, axis: 'x' });
      parkedCar.addBeveledBox(sx * 0.64, 0.30, sz * 0.74, 0.16, 0.18, 0.50, 0.03, M.cityTrim);
    }
  }
  parkedCar.addBox(0, 0.17, 0, 1.18, 0.14, 2.16, M.recess);
  parkedCar.addBeveledBox(0, 0.36, -0.02, 1.34, 0.30, 2.28, 0.06, M.cityHull);
  parkedCar.addBeveledBox(0, 0.42, 0.72, 1.24, 0.18, 0.84, 0.05, { ...M.cityHull, rot: [0.16, 0, 0] });
  parkedCar.addBeveledBox(0, 0.23, 1.16, 1.32, 0.14, 0.18, 0.03, M.cityTrim);
  parkedCar.addBeveledBox(0, 0.24, -1.16, 1.32, 0.16, 0.18, 0.03, M.cityTrim);
  // Tinted cabin recess, sloped windshield, fastback louvered deck & roof rack
  parkedCar.addBeveledBox(0, 0.58, -0.14, 1.06, 0.24, 1.16, 0.04, M.recess);
  parkedCar.addBox(0, 0.57, 0.44, 0.98, 0.22, 0.36, { ...M.recess, rot: [0.58, 0, 0] });
  parkedCar.addBeveledBox(0, 0.57, -0.78, 1.08, 0.20, 0.52, 0.04, { ...M.cityTrim, rot: [-0.34, 0, 0] });
  parkedCar.addBeveledBox(0, 0.69, -0.18, 1.02, 0.08, 0.92, 0.03, M.cityHull);
  parkedCar.addBox(-0.42, 0.74, -0.20, 0.05, 0.04, 0.78, M.cityTrim);
  parkedCar.addBox(0.42, 0.74, -0.20, 0.05, 0.04, 0.78, M.cityTrim);
  // Crisp emissive headlights, grille & crimson taillight bar (sized to read cleanly at building scale)
  parkedCar.addBox(-0.42, 0.36, 1.17, 0.42, 0.11, 0.08, M.cityNeonB);
  parkedCar.addBox(0.42, 0.36, 1.17, 0.42, 0.11, 0.08, M.cityNeonB);
  parkedCar.addBox(0, 0.31, 1.18, 0.38, 0.10, 0.06, M.recess);
  parkedCar.addBox(0, 0.40, -1.17, 1.24, 0.12, 0.08, M.redNeon);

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
  neoPagoda.addBeveledBox(0, 2.84, 0, 2.08, 0.20, 2.08, 0.05, M.cityTrim);
  neoPagoda.addBox(0, 2.76, 0, 2.00, 0.08, 2.00, M.cityNeonB);
  neoPagoda.addBeveledBox(0, 3.44, 0, 1.22, 0.98, 1.22, 0.05, M.cityHull);
  neoPagoda.addBeveledBox(0, 4.02, 0, 1.68, 0.18, 1.68, 0.04, M.cityTrim);
  neoPagoda.addBox(0, 3.95, 0, 1.60, 0.08, 1.60, M.cityNeonA);
  neoPagoda.addBeveledBox(0, 4.52, 0, 0.88, 0.82, 0.88, 0.04, M.cityTrim);
  neoPagoda.addBeveledBox(0, 5.02, 0, 1.24, 0.16, 1.24, 0.04, M.cityHull);
  neoPagoda.addCylinder(0, 5.85, 0, 0.04, 0.10, 1.52, 6, M.steel);
  neoPagoda.addBox(0, 6.64, 0, 0.18, 0.18, 0.18, M.cityNeonB);
  addNeonSignBlade(neoPagoda, 1.04, 2.18, 0, 0.24, 1.75, 0.12, M.cityTrim, M.cityNeonA);
  addNeonSignBlade(neoPagoda, -1.04, 2.18, 0, 0.24, 1.75, 0.12, M.cityTrim, M.cityNeonB);
  neoPagoda.addBox(0, 0.72, 0.96, 1.10, 0.28, 0.06, M.cityNeonB);

  // 34. holoMall: Wide 2x2 multi-tier cyberpunk plaza/mall with wrap-around neon marquees & glowing skylight atrium
  const holoMall = new MeshBuilder();
  holoMall.addBeveledBox(0, 0.26, 0, 5.15, 0.52, 4.15, 0.09, M.concrete);
  holoMall.addBeveledBox(0, 1.38, 0, 4.55, 1.72, 3.45, 0.09, M.cityHull);
  holoMall.addBeveledBox(-0.62, 2.95, -0.25, 2.85, 1.48, 2.35, 0.08, M.cityTrim);
  holoMall.addBeveledBox(1.25, 2.65, 0.35, 1.65, 1.08, 1.95, 0.07, M.cityHullMatte);
  // Central glowing skylight dome/atrium bar
  holoMall.addBox(-0.62, 3.74, -0.25, 1.95, 0.18, 1.35, M.cityNeonB);
  // Wrap-around triple neon marquee billboards + street entrance canopy
  holoMall.addBeveledBox(0, 1.92, 1.80, 4.25, 0.62, 0.20, 0.04, M.cityTrim);
  holoMall.addBox(0, 1.92, 1.92, 3.92, 0.44, 0.06, M.cityNeonA);
  holoMall.addBox(-1.10, 0.88, 1.78, 1.65, 0.14, 0.32, M.cityNeonB);
  holoMall.addBox(1.10, 0.88, 1.78, 1.65, 0.14, 0.32, M.cityNeonA);
  addRoofBillboard(holoMall, -0.58, 3.84, 0.45, 2.05, 0.86, 0.0, M.cityTrim, M.cityNeonA, M.cityNeonB);
  addNeonSignBlade(holoMall, 2.40, 2.15, 0.18, 0.28, 1.95, 0.14, M.cityTrim, M.cityNeonB);
  addPipeBundle(holoMall, -2.36, 0.50, 2.45, 0.22, 3, 0.05, 0.13, 'z', M.steel);

  // 35. skybridgeTwin: Dramatic 2x2 twin corporate high-rises joined by two stacked illuminated skybridges
  const skybridgeTwin = new MeshBuilder();
  skybridgeTwin.addBeveledBox(0, 0.28, 0, 5.20, 0.56, 3.85, 0.10, M.concrete);
  skybridgeTwin.addBeveledBox(-1.38, 3.55, 0, 1.78, 6.05, 2.25, 0.09, M.cityHull);
  skybridgeTwin.addBeveledBox(-1.38, 6.95, -0.10, 1.28, 0.92, 1.62, 0.07, M.cityTrim);
  skybridgeTwin.addBeveledBox(1.38, 3.95, 0, 1.78, 6.85, 2.25, 0.09, M.cityTrim);
  skybridgeTwin.addBeveledBox(1.38, 7.75, 0.10, 1.28, 0.95, 1.62, 0.07, M.cityHull);
  // Two illuminated glazed skybridges spanning the central canyon
  for (const by of [2.85, 5.25]) {
    skybridgeTwin.addBeveledBox(0, by, 0, 2.25, 0.62, 1.08, 0.05, M.cityTrim);
    skybridgeTwin.addBox(0, by, 0.56, 1.75, 0.26, 0.06, M.cityNeonB);
    skybridgeTwin.addBox(0, by, -0.56, 1.75, 0.26, 0.06, M.cityNeonA);
  }
  addSlitWindow(skybridgeTwin, -1.38, 3.65, 1.14, 0.34, 4.95, 0.07, M.cityNeonA, 0);
  addSlitWindow(skybridgeTwin, 1.38, 4.05, 1.14, 0.34, 5.65, 0.07, M.cityNeonB, 0);
  skybridgeTwin.addCylinder(-1.38, 7.82, -0.10, 0.04, 0.08, 0.92, 6, M.steel);
  skybridgeTwin.addBox(-1.38, 8.32, -0.10, 0.16, 0.16, 0.16, M.cityNeonA);
  skybridgeTwin.addCylinder(1.38, 8.65, 0.10, 0.04, 0.08, 0.96, 6, M.steel);
  skybridgeTwin.addBox(1.38, 9.18, 0.10, 0.16, 0.16, 0.16, M.cityNeonB);
  addNeonSignBlade(skybridgeTwin, 2.42, 4.20, 0.35, 0.28, 2.55, 0.14, M.cityTrim, M.cityNeonA);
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
  addRoofBillboard(ramenArcade, 0.24, 3.74, -0.10, 1.06, 0.52, 0.12, M.cityTrim, M.cityNeonB, M.cityNeonA);
  addPipeBundle(ramenArcade, -1.14, 0.34, 2.65, -0.22, 3, 0.045, 0.12, 'z', M.rust);

  // 37. corpPyramid: Monumental 2x2 stepped Tyrell/Arasaka corporate pyramid monolith with corner energy spines
  const corpPyramid = new MeshBuilder();
  corpPyramid.addBeveledBox(0, 0.30, 0, 5.20, 0.60, 5.20, 0.10, M.concrete);
  corpPyramid.addPrism(0, 1.45, 0, 4, 2.25, 3.15, 1.85, { ...M.cityHull, rot: [0, Math.PI * 0.25, 0] });
  corpPyramid.addPrism(0, 3.15, 0, 4, 1.55, 2.25, 1.75, { ...M.cityTrim, rot: [0, Math.PI * 0.25, 0] });
  corpPyramid.addPrism(0, 4.75, 0, 4, 0.95, 1.55, 1.55, { ...M.cityHull, rot: [0, Math.PI * 0.25, 0] });
  corpPyramid.addBeveledBox(0, 5.95, 0, 1.48, 0.92, 1.48, 0.07, M.cityTrim);
  corpPyramid.addBox(0, 6.46, 0, 1.12, 0.18, 1.12, M.cityNeonB);
  corpPyramid.addCylinder(0, 7.22, 0, 0.05, 0.10, 1.35, 6, M.steel);
  corpPyramid.addBox(0, 7.92, 0, 0.20, 0.20, 0.20, M.cityNeonA);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
    corpPyramid.addBox(Math.cos(a) * 1.98, 2.55, Math.sin(a) * 1.98, 0.14, 3.95, 0.14, {
      ...M.cityNeonA, rot: [0, -a + Math.PI * 0.5, 0.32],
    });
  }
  addRoofBillboard(corpPyramid, 0, 6.52, 0.52, 1.24, 0.58, 0.0, M.cityTrim, M.cityNeonA, M.cityNeonB);

  // 38. neonBillboardStack: Shibuya-style steel gantry tower carrying 3 stacked multi-color holographic ad panels
  const neonBillboardStack = new MeshBuilder();
  neonBillboardStack.addBeveledBox(0, 0.20, 0, 2.35, 0.40, 1.85, 0.06, M.concrete);
  neonBillboardStack.addBeveledBox(0, 0.85, 0, 1.78, 0.96, 1.35, 0.06, M.cityHullMatte);
  neonBillboardStack.addBox(-0.62, 2.65, 0, 0.18, 3.65, 0.18, M.steel);
  neonBillboardStack.addBox(0.62, 2.65, 0, 0.18, 3.65, 0.18, M.steel);
  // 3 stacked offset glowing holographic display billboards
  neonBillboardStack.addBeveledBox(-0.08, 1.92, 0.34, 2.05, 0.86, 0.20, 0.04, M.cityTrim);
  neonBillboardStack.addBox(-0.08, 1.92, 0.46, 1.76, 0.64, 0.06, M.cityNeonA);
  neonBillboardStack.addBeveledBox(0.14, 2.98, 0.24, 1.88, 0.82, 0.20, 0.04, M.cityTrim);
  neonBillboardStack.addBox(0.14, 2.98, 0.36, 1.62, 0.60, 0.06, M.cityNeonB);
  neonBillboardStack.addBeveledBox(-0.04, 3.98, -0.22, 1.72, 0.78, 0.20, 0.04, M.cityTrim);
  neonBillboardStack.addBox(-0.04, 3.98, -0.10, 1.46, 0.56, 0.06, M.cityNeonA);
  neonBillboardStack.addCylinder(0.62, 4.78, 0, 0.03, 0.05, 0.72, 6, M.steel);
  neonBillboardStack.addBox(0.62, 5.18, 0, 0.14, 0.14, 0.14, M.cityNeonB);

  // 39. monorailGantry: Elevated cyberpunk maglev transit pylon & illuminated track deck with station sign pods
  const monorailGantry = new MeshBuilder();
  monorailGantry.addBeveledBox(0, 0.18, 0, 2.45, 0.36, 1.85, 0.06, M.concrete);
  monorailGantry.addBeveledBox(0, 1.25, 0, 0.86, 1.85, 0.86, 0.06, M.cityTrim);
  monorailGantry.addBeveledBox(0, 2.38, 0, 3.10, 0.44, 1.38, 0.06, M.cityHull);
  monorailGantry.addBox(0, 2.42, 0.71, 2.95, 0.12, 0.06, M.cityNeonB);
  monorailGantry.addBox(0, 2.42, -0.71, 2.95, 0.12, 0.06, M.cityNeonB);
  monorailGantry.addBox(0, 2.66, -0.34, 2.90, 0.12, 0.12, M.steel);
  monorailGantry.addBox(0, 2.66, 0.34, 2.90, 0.12, 0.12, M.steel);
  // Overhead illuminated transit canopy + station billboard pod
  monorailGantry.addBeveledBox(0, 3.35, 0, 1.65, 0.16, 1.42, 0.04, M.cityTrim);
  monorailGantry.addBox(0, 3.16, 0.52, 1.35, 0.10, 0.08, M.cityNeonA);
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
    serverVault.addBox(fx, 2.15, fz, 0.18, 3.10, 0.22, { ...M.cityTrim, rot: [0, -a, 0] });
    serverVault.addBox(Math.cos(a) * 1.15, 2.15, Math.sin(a) * 1.15, 0.08, 2.75, 0.12, {
      ...(i % 2 === 0 ? M.cityNeonA : M.cityNeonB), rot: [0, -a, 0],
    });
  }
  serverVault.addCylinder(0, 5.10, 0, 0.04, 0.07, 0.92, 6, M.steel);
  serverVault.addBox(0, 5.60, 0, 0.18, 0.18, 0.18, M.cityNeonA);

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
  };
}

function buildAmbientModels() {
  // 1. hoverCar: Miniature Blade-Runner / cyberpunk spinner flying car (~0.21x0.12x0.48), facing +Z
  const hoverCar = new MeshBuilder();
  hoverCar.addBeveledBox(0, 0.02, -0.04, 1.04, 0.28, 2.38, 0.07, M.cityHull);
  hoverCar.addBeveledBox(0, 0.00, 1.06, 0.86, 0.20, 0.56, 0.06, { ...M.cityHull, rot: [0.12, 0, 0] });
  hoverCar.addBeveledBox(0, -0.14, -0.05, 0.82, 0.10, 2.05, 0.03, M.cityTrim);
  // Tinted spinner canopy & dorsal spine
  hoverCar.addBeveledBox(0, 0.20, 0.04, 0.78, 0.22, 1.18, 0.06, M.recess);
  hoverCar.addBox(0, 0.18, 0.64, 0.70, 0.16, 0.36, { ...M.recess, rot: [0.46, 0, 0] });
  hoverCar.addBeveledBox(0, 0.29, -0.12, 0.62, 0.08, 0.92, 0.03, M.cityTrim);
  // Twin side hover-nacelles, outrigger bridges, swept tail fins & antigrav underside vents
  for (const sx of [-1, 1]) {
    hoverCar.addBox(sx * 0.46, 0.18, -1.02, 0.06, 0.24, 0.44, { ...M.cityTrim, rot: [-0.25, 0, -sx * 0.26] });
    hoverCar.addBox(sx * 0.52, -0.02, 0.02, 0.24, 0.10, 1.56, M.cityTrim);
    hoverCar.addBeveledBox(sx * 0.66, -0.04, 0.68, 0.26, 0.24, 0.76, 0.05, M.cityTrim);
    hoverCar.addBeveledBox(sx * 0.66, -0.02, -0.68, 0.28, 0.26, 0.86, 0.05, M.cityTrim);
    hoverCar.addBox(sx * 0.66, -0.16, 0.68, 0.18, 0.05, 0.52, M.cityNeonA);
    hoverCar.addBox(sx * 0.66, -0.15, -0.68, 0.20, 0.05, 0.58, M.cityNeonA);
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
      groundCar.addCylinder(sx * 0.58, 0.19, sz * 0.72, 0.19, 0.19, 0.17, 10, { ...M.recess, axis: 'x' });
      groundCar.addCylinder(sx * 0.59, 0.19, sz * 0.72, 0.095, 0.095, 0.18, 8, { ...M.cityTrim, axis: 'x' });
    }
    groundCar.addBox(sx * 0.65, 0.22, 0, 0.08, 0.12, 1.14, M.cityTrim);
  }
  groundCar.addBox(0, 0.16, 0, 1.12, 0.13, 2.12, M.recess);
  groundCar.addBeveledBox(0, 0.35, -0.02, 1.30, 0.28, 2.24, 0.06, M.cityHull);
  groundCar.addBeveledBox(0, 0.41, 0.72, 1.18, 0.16, 0.80, 0.05, { ...M.cityHull, rot: [0.18, 0, 0] });
  groundCar.addBeveledBox(0, 0.21, 1.14, 1.28, 0.12, 0.18, 0.03, M.cityTrim);
  groundCar.addBeveledBox(0, 0.23, -1.14, 1.28, 0.14, 0.16, 0.03, M.cityTrim);
  // Windshield recess, coupe greenhouse, fastback louver & rear wing
  groundCar.addBeveledBox(0, 0.56, -0.10, 1.00, 0.22, 1.04, 0.04, M.recess);
  groundCar.addBox(0, 0.55, 0.44, 0.94, 0.20, 0.34, { ...M.recess, rot: [0.62, 0, 0] });
  groundCar.addBeveledBox(0, 0.67, -0.16, 0.96, 0.08, 0.82, 0.03, M.cityHull);
  groundCar.addBeveledBox(0, 0.54, -0.74, 1.02, 0.16, 0.50, 0.03, { ...M.cityTrim, rot: [-0.36, 0, 0] });
  groundCar.addBox(-0.46, 0.55, -1.04, 0.06, 0.14, 0.12, M.cityTrim);
  groundCar.addBox(0.46, 0.55, -1.04, 0.06, 0.14, 0.12, M.cityTrim);
  groundCar.addBox(0, 0.61, -1.06, 1.18, 0.05, 0.16, M.cityTrim);
  // Crisp emissive headlights & crimson rear lightbar
  groundCar.addBox(-0.40, 0.35, 1.15, 0.38, 0.11, 0.08, M.cityNeonB);
  groundCar.addBox(0.40, 0.35, 1.15, 0.38, 0.11, 0.08, M.cityNeonB);
  groundCar.addBox(0, 0.39, -1.15, 1.18, 0.12, 0.08, M.redNeon);

  // 3. civilian: Miniature Moebius/cyberpunk pedestrian figure (~0.11x0.23x0.09), grounded at y = 0, facing +Z
  const civilian = new MeshBuilder();
  // Dark legs & boots
  civilian.addBox(-0.075, 0.05, 0.02, 0.095, 0.10, 0.16, M.recess);
  civilian.addBox(0.075, 0.05, -0.02, 0.095, 0.10, 0.16, M.recess);
  civilian.addBox(-0.075, 0.22, 0.01, 0.09, 0.28, 0.10, M.recess);
  civilian.addBox(0.075, 0.22, -0.01, 0.09, 0.28, 0.10, M.recess);
  // Colorful cyberpunk trenchcoat / jacket & arms
  civilian.addPrism(0, 0.44, 0, 4, 0.17, 0.22, 0.26, { ...M.cityHull, aspectX: 1.05, aspectZ: 0.78 });
  civilian.addBeveledBox(0, 0.62, 0, 0.34, 0.26, 0.20, 0.04, M.cityHull);
  civilian.addBox(-0.19, 0.56, 0.02, 0.08, 0.24, 0.09, { ...M.cityHull, rot: [-0.14, 0, 0.08] });
  civilian.addBox(0.19, 0.56, -0.02, 0.08, 0.24, 0.09, { ...M.cityHull, rot: [0.14, 0, -0.08] });
  // High collar, courier pack & subtle glowing trim highlight
  civilian.addBeveledBox(0, 0.76, -0.02, 0.24, 0.10, 0.18, 0.02, M.cityTrim);
  civilian.addBeveledBox(0, 0.60, -0.14, 0.22, 0.24, 0.12, 0.02, M.cityTrim);
  civilian.addBox(0, 0.64, -0.205, 0.16, 0.07, 0.03, M.cityNeonA);
  // Head & crisp glowing cyberpunk visor
  civilian.addBeveledBox(0, 0.86, 0.01, 0.18, 0.18, 0.18, 0.04, M.cityTrim);
  civilian.addBox(0, 0.87, 0.095, 0.20, 0.085, 0.05, M.cityNeonA);

  return {
    hoverCar: makeModel('hoverCar', { body: makePart(scaleBuilder(hoverCar, 0.132, 0.222, 0.182)) }),
    groundCar: makeModel('groundCar', { body: makePart(scaleBuilder(groundCar, 0.138, 0.178, 0.172)) }),
    civilian: makeModel('civilian', { body: makePart(scaleBuilder(civilian, 0.24, 0.242, 0.25)) }),
  };
}

function buildDebrisModels() {
  // 1. rubbleMound: ~2.4 x 0.56 x 2.4 (y = 0..0.56) low-profile collapsed cyberpunk skyscraper foundation & debris mound (~280 tris)
  const rubbleMound = new MeshBuilder();
  // Low fractured octagonal rubble base & secondary masonry heap
  rubbleMound.addPrism(0, 0.11, 0, 8, 0.78, 1.18, 0.22, M.concrete);
  rubbleMound.addPrism(-0.18, 0.22, 0.10, 6, 0.36, 0.72, 0.24, { ...M.cityHullMatte, rot: [0.06, 0.42, -0.05] });
  // Scorched recessed core depression
  rubbleMound.addBox(0.14, 0.18, -0.14, 0.62, 0.14, 0.56, { ...M.recess, rot: [0.04, 0.28, -0.06] });

  // Tilted fractured concrete floor slabs & crumbled masonry blocks
  rubbleMound.addBox(-0.46, 0.22, 0.32, 0.78, 0.14, 0.64, { ...M.concrete, rot: [0.22, 0.32, -0.18] });
  rubbleMound.addBox(0.42, 0.21, 0.26, 0.74, 0.12, 0.58, { ...M.cityHullMatte, rot: [-0.18, -0.45, 0.24] });
  rubbleMound.addBox(0.24, 0.24, -0.42, 0.82, 0.14, 0.54, { ...M.concrete, rot: [-0.24, 0.22, -0.16] });
  rubbleMound.addBox(-0.38, 0.20, -0.36, 0.68, 0.15, 0.52, { ...M.gunmetal, rot: [0.16, -0.62, 0.20] });
  rubbleMound.addBox(0.02, 0.32, 0.04, 0.66, 0.13, 0.50, { ...M.concrete, rot: [0.20, 0.74, -0.22] });
  rubbleMound.addBox(-0.14, 0.28, -0.18, 0.48, 0.16, 0.42, { ...M.cityHullMatte, rot: [-0.15, 0.18, 0.26] });

  // Outer splintered curb/foundation chunks spanning ~2.4 x 2.4 footprint
  rubbleMound.addBox(-0.92, 0.11, 0.62, 0.48, 0.15, 0.38, { ...M.concrete, rot: [0.06, 0.26, -0.08] });
  rubbleMound.addBox(0.94, 0.11, -0.58, 0.46, 0.14, 0.36, { ...M.concrete, rot: [-0.08, -0.34, 0.06] });
  rubbleMound.addBox(0.66, 0.10, 0.90, 0.42, 0.14, 0.44, { ...M.gunmetal, rot: [0.08, 0.48, 0.05] });
  rubbleMound.addBox(-0.64, 0.10, -0.88, 0.44, 0.14, 0.42, { ...M.concrete, rot: [-0.06, -0.22, -0.08] });

  // Snapped dark-steel rebar girders & charred I-beams jutting diagonally (peaking ~0.56)
  rubbleMound.addBox(-0.24, 0.33, 0.16, 0.09, 0.09, 0.90, { ...M.steel, rot: [0.40, 0.55, 0.12] });
  rubbleMound.addBox(0.28, 0.32, -0.08, 0.08, 0.08, 0.84, { ...M.gunmetal, rot: [-0.44, -0.42, -0.14] });
  rubbleMound.addBox(0.06, 0.34, 0.32, 0.06, 0.06, 0.70, { ...M.steel, rot: [0.46, -0.88, 0.08] });
  rubbleMound.addBox(-0.48, 0.28, -0.12, 0.07, 0.07, 0.68, { ...M.steel, rot: [-0.38, 0.96, 0.16] });
  rubbleMound.addBox(0.56, 0.24, 0.46, 0.08, 0.07, 0.56, { ...M.gunmetal, rot: [0.30, 0.20, -0.18] });

  // Cracked broken neon sign fragment & glowing glass shards tucked in debris
  rubbleMound.addBox(0.46, 0.24, 0.52, 0.36, 0.06, 0.18, { ...M.cityTrim, rot: [0.24, -0.40, 0.16] });
  rubbleMound.addBox(0.46, 0.27, 0.53, 0.26, 0.04, 0.11, { ...M.cityNeonA, rot: [0.24, -0.40, 0.16] });
  rubbleMound.addBox(-0.34, 0.30, -0.26, 0.22, 0.04, 0.09, { ...M.cityNeonA, rot: [-0.20, 0.65, -0.18] });

  // 2. unitWreck: ~0.95 x 0.36 x 1.25 (y = 0..0.36) scorched destroyed vehicle/mech hull wreckage (~180 tris)
  const unitWreck = new MeshBuilder();
  // Scorched under-hull & bent chassis frame
  unitWreck.addBox(0, 0.07, -0.04, 0.68, 0.10, 0.98, { ...M.recess, rot: [0.02, 0.06, -0.03] });
  unitWreck.addBox(-0.04, 0.145, -0.05, 0.64, 0.14, 0.82, { ...M.gunmetal, rot: [0.05, 0.08, -0.09] });
  // Jagged blown-open tilted armor plate & torn side skirt
  unitWreck.addBox(0.14, 0.21, 0.08, 0.46, 0.06, 0.54, { ...M.cityHull, rot: [0.18, -0.22, 0.32] });
  unitWreck.addBox(-0.34, 0.14, 0.10, 0.16, 0.11, 0.64, { ...M.cityTrim, rot: [-0.08, 0.12, -0.24] });
  // Broken tread segment & cracked drive wheels on left/right flanks
  unitWreck.addBox(0.36, 0.095, -0.06, 0.16, 0.14, 0.84, { ...M.recess, rot: [0.04, -0.08, 0.06] });
  unitWreck.addCylinder(-0.35, 0.09, -0.36, 0.09, 0.09, 0.14, 6, { ...M.recess, axis: 'x' });
  unitWreck.addCylinder(0.35, 0.09, 0.34, 0.085, 0.085, 0.14, 6, { ...M.steel, axis: 'x' });
  // Twisted rusted structural beam & cracked turret collar
  unitWreck.addBox(-0.18, 0.18, -0.34, 0.10, 0.08, 0.48, { ...M.rust, rot: [0.22, -0.45, 0.18] });
  unitWreck.addPrism(-0.06, 0.235, -0.06, 6, 0.19, 0.23, 0.12, { ...M.gunmetal, rot: [0.10, 0.30, -0.14] });
  // Snapped cannon barrel stub jutting diagonally forward (extending length to ~1.25, peak ~0.36)
  unitWreck.addCylinder(0.05, 0.265, 0.36, 0.036, 0.046, 0.64, 6, { ...M.steel, axis: 'z', rot: [-0.20, 0.16, 0] });
  // Faint hot ember/slag core inside ruptured engine bay
  unitWreck.addBox(-0.04, 0.19, -0.18, 0.24, 0.05, 0.18, { ...M.redNeon, rot: [0.06, 0.18, -0.08] });

  return {
    rubbleMound: makeModel('rubbleMound', { body: makePart(rubbleMound) }),
    unitWreck: makeModel('unitWreck', { body: makePart(unitWreck) }),
  };
}

export function getBuildingModel(lib, type, faction = 'ironbloom') {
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

export function getUnitModel(lib, type, faction = 'ironbloom') {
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

function buildSalvagerForFaction(faction = 'ironbloom') {
  const S = 1.14;
  const body = new MeshBuilder();
  const f1Color = PALETTE.factions[faction]?.primary || PALETTE.factions.ironbloom.primary;

  // Heavy twin caterpillar tracks with faction-tinted fenders
  body.addTrackAssembly(-0.54, 0.22, -0.04, 1.72, 0.44, 0.30, {
    fenderFactionMask: 1.0,
    fenderColor: f1Color,
  });
  body.addTrackAssembly(0.54, 0.22, -0.04, 1.72, 0.44, 0.30, {
    fenderFactionMask: 1.0,
    fenderColor: f1Color,
  });

  // Heavy industrial crawler chassis & reinforced underframe
  body.addBeveledBox(0, 0.34, -0.04, 0.88, 0.28, 1.54, 0.05, M.gunmetal);
  body.addBox(0, 0.22, 0.80, 0.94, 0.14, 0.24, M.steel);
  // Front magnetic plow bumper & twin salvage floodlights
  body.addBeveledBox(0, 0.24, 0.92, 0.98, 0.16, 0.12, 0.03, M.faction2);
  body.addBox(-0.34, 0.38, 0.85, 0.16, 0.09, 0.06, M.amberGlow);
  body.addBox(0.34, 0.38, 0.85, 0.16, 0.09, 0.06, M.amberGlow);

  // Forward armored operator cab
  body.addBeveledBox(0, 0.62, 0.46, 0.72, 0.38, 0.56, 0.05, M.faction1);
  body.addBeveledBox(0, 0.82, 0.44, 0.56, 0.10, 0.44, 0.03, M.chalk);
  body.addBox(0, 0.66, 0.74, 0.54, 0.14, 0.06, M.recess);
  body.addBox(0, 0.66, 0.76, 0.44, 0.08, 0.04, M.amberGlow);

  // Rear open scrap cargo hopper walls
  body.addBeveledBox(0, 0.44, -0.44, 0.86, 0.14, 0.86, 0.03, M.steel);
  body.addBeveledBox(-0.40, 0.62, -0.44, 0.10, 0.34, 0.84, 0.02, M.faction1);
  body.addBeveledBox(0.40, 0.62, -0.44, 0.10, 0.34, 0.84, 0.02, M.faction1);
  body.addBeveledBox(0, 0.60, -0.84, 0.86, 0.30, 0.10, 0.02, M.faction2);
  body.addBox(-0.45, 0.62, -0.44, 0.04, 0.09, 0.74, M.faction2);
  body.addBox(0.45, 0.62, -0.44, 0.04, 0.09, 0.74, M.faction2);

  // Faction-specific silhouette accents for clean 5-faction differentiation
  if (faction === 'glassbone') {
    body.addBeveledBox(0, 0.74, 0.04, 0.64, 0.22, 0.32, 0.04, M.chalk);
    body.addBox(0, 0.90, 0.42, 0.10, 0.22, 0.38, M.cyanGlow);
    body.addPrism(-0.46, 0.54, 0.24, 6, 0.12, 0.14, 0.28, M.chalk);
    body.addPrism(0.46, 0.54, 0.24, 6, 0.12, 0.14, 0.28, M.chalk);
  } else if (faction === 'chitin') {
    for (const sx of [-1, 1]) {
      body.addPipe([[sx * 0.38, 0.34, 0.78], [sx * 0.52, 0.30, 1.06], [sx * 0.28, 0.36, 1.18]], 0.055, 5, M.steel);
      body.addBeveledBox(sx * 0.46, 0.54, -0.10, 0.14, 0.22, 0.52, 0.03, M.greenGlow);
    }
  } else if (faction === 'aurelia') {
    for (const sx of [-1, 1]) {
      body.addBeveledBox(sx * 0.36, 0.82, -0.02, 0.12, 0.28, 0.42, 0.02, M.faction2);
    }
    body.addPrism(0, 0.92, 0.44, 6, 0.22, 0.32, 0.12, M.chalk);
  } else if (faction === 'rustborn') {
    body.addCylinder(-0.34, 0.88, 0.14, 0.075, 0.09, 0.62, 7, M.rust);
    body.addCylinder(0.34, 0.82, 0.14, 0.065, 0.08, 0.52, 7, M.rust);
    body.addBox(0, 0.38, 0.96, 0.96, 0.08, 0.10, M.rust);
  } else {
    // ironbloom: riveted roll-cage bars + twin diesel exhaust pipes
    body.addCylinder(-0.32, 0.84, 0.16, 0.055, 0.065, 0.52, 6, M.steel);
    body.addCylinder(0.32, 0.84, 0.16, 0.055, 0.065, 0.52, 6, M.steel);
    body.addPipe([[-0.30, 0.88, 0.22], [-0.30, 0.92, 0.66], [0.30, 0.92, 0.66], [0.30, 0.88, 0.22]], 0.035, 5, M.steel);
  }

  // Articulated glowing amber electromagnet crane mounted behind cab
  const cranePivot = scalePivot([0, 0.66, 0.12], S);
  const crane = new MeshBuilder();
  crane.addCylinder(0, 0.06, 0, 0.18, 0.22, 0.14, 8, M.steel);
  crane.addBeveledBox(0, 0.18, 0, 0.26, 0.18, 0.28, 0.03, M.faction2);
  // Angled hydraulic boom arm extending forward/up, then dropping magnetic lifter head
  crane.addPipe([[0, 0.22, 0.04], [0, 0.66, 0.48]], 0.068, 6, M.steel);
  crane.addPipe([[0, 0.66, 0.48], [0, 0.58, 0.84]], 0.052, 6, M.faction2);
  crane.addCylinder(0, 0.44, 0.84, 0.025, 0.025, 0.28, 6, M.steel);
  // Circular electromagnet drum + copper coil + glowing amber core
  crane.addCylinder(0, 0.26, 0.84, 0.26, 0.28, 0.12, 10, M.gunmetal);
  crane.addCylinder(0, 0.22, 0.84, 0.29, 0.29, 0.06, 10, M.copper);
  crane.addCylinder(0, 0.18, 0.84, 0.22, 0.22, 0.06, 10, M.amberGlow);

  // Rear salvaged scrap cargo heap (scales vertically with entity.cargo)
  const cargoPivot = scalePivot([0, 0.48, -0.44], S);
  const cargo = new MeshBuilder();
  cargo.addBeveledBox(-0.10, 0.14, -0.04, 0.46, 0.22, 0.56, 0.03, M.rust);
  cargo.addBeveledBox(0.12, 0.24, 0.08, 0.38, 0.18, 0.44, 0.03, M.copper);
  cargo.addBox(-0.08, 0.30, 0.02, 0.52, 0.08, 0.12, { ...M.steel, rot: [0.18, 0.42, -0.22] });
  cargo.addBox(0.10, 0.32, -0.10, 0.32, 0.10, 0.20, { ...M.amberGlow, rot: [-0.15, -0.35, 0.18] });

  // Roof amber hazard beacon
  const beaconPivot = scalePivot([0, 0.90, 0.44], S);
  const beacon = new MeshBuilder();
  beacon.addCylinder(0, 0.04, 0, 0.08, 0.10, 0.08, 8, M.steel);
  beacon.addCylinder(0, 0.11, 0, 0.07, 0.07, 0.09, 8, M.amberGlow);

  return makeModel('salvager', {
    body: makePart(scaleBuilder(body, S)),
    crane: makePart(scaleBuilder(crane, S), cranePivot),
    cargo: makePart(scaleBuilder(cargo, S), cargoPivot),
    beacon: makePart(scaleBuilder(beacon, S), beaconPivot),
  }, { radius: 0.92, faction });
}

function buildScrapPile() {
  const body = new MeshBuilder();
  // Crushed alloy slag base pad grounded at Y = 0
  body.addPrism(0, 0.10, 0, 8, 1.32, 1.56, 0.20, M.asphalt);
  body.addPrism(0.12, 0.24, -0.08, 7, 0.96, 1.24, 0.22, M.rust);

  // Salvaged industrial hull plates & armored bulkhead slabs
  body.addBeveledBox(-0.34, 0.42, 0.22, 0.92, 0.22, 0.68, 0.03, { ...M.gunmetal, rot: [0.16, 0.45, -0.22] });
  body.addBeveledBox(0.42, 0.38, -0.24, 0.78, 0.18, 0.74, 0.03, { ...M.chalk, rot: [-0.20, -0.58, 0.25] });
  body.addBeveledBox(-0.18, 0.56, -0.36, 0.64, 0.16, 0.52, 0.02, { ...M.copper, rot: [0.28, 0.22, 0.18] });

  // Crossed metallic I-beam girders jutting out of the pile
  body.addBox(0.18, 0.68, 0.16, 0.16, 0.16, 1.88, { ...M.steel, rot: [0.42, 0.62, -0.18] });
  body.addBox(-0.28, 0.62, -0.06, 0.14, 0.14, 1.64, { ...M.rust, rot: [-0.34, -0.48, 0.26] });
  body.addBox(0.04, 0.52, 0.34, 1.42, 0.12, 0.14, { ...M.gunmetal, rot: [0.12, 0.24, -0.32] });

  // Coiled copper power drum & heat-sink canisters
  body.addCylinder(-0.56, 0.38, -0.28, 0.22, 0.22, 0.48, 8, { ...M.copper, rot: [0.25, 0.1, 0.45] });
  body.addCylinder(0.56, 0.34, 0.38, 0.18, 0.20, 0.42, 8, { ...M.steel, rot: [-0.2, 0.4, -0.35] });

  // Central salvage locator mast + glowing amber beacon core
  body.addCylinder(0, 0.72, 0, 0.065, 0.11, 1.18, 8, M.steel);
  body.addBox(0, 0.96, 0, 0.28, 0.08, 0.28, M.gunmetal);
  body.addBox(0, 1.32, 0, 0.22, 0.26, 0.22, M.amberGlow);

  const beaconPivot = [0, 1.48, 0];
  const beacon = new MeshBuilder();
  beacon.addPrism(0, 0.08, 0, 6, 0.18, 0.22, 0.16, M.amberGlow);

  return makeModel('scrapPile', {
    body: makePart(body),
    beacon: makePart(beacon, beaconPivot),
  }, { radius: 1.45 });
}

export function buildCpuModels() {
  const buildingsByFaction = buildFactionBuildings({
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
  });
  const unitsByFaction = buildFactionUnits({
    MeshBuilder,
    M,
    makePart,
    makeModel,
  });
  const salvageNode = buildSalvageNode();
  const wave2 = buildWave2Models();

  for (const [fac, bMap] of Object.entries(wave2.buildingsByFaction || {})) {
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
    features: { scrapPile },
    wave2: wave2.features,
  };
}

export function createModelLibrary(gl, uploadMeshFn) {
  const cpu = buildCpuModels();

  const uploadPart = (part) => {
    const uploaded = uploadMeshFn.length === 1
      ? uploadMeshFn(part.mesh)
      : uploadMeshFn(gl, part.mesh);
    return { ...part, mesh: uploaded };
  };

  const uploadModel = (model) => {
    const parts = {};
    for (const [partName, part] of Object.entries(model.parts)) {
      parts[partName] = uploadPart(part);
    }
    return {
      ...model,
      parts,
      mesh: parts.body ? parts.body.mesh : null,
    };
  };

  const uploadCategory = (group) => {
    const out = {};
    for (const [id, model] of Object.entries(group)) {
      out[id] = uploadModel(model);
    }
    return out;
  };

  const uploadByFaction = (byFaction) => {
    const out = {};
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
