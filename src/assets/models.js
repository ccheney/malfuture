/**
 * Procedural 3D model library for POSTFLESH (Moebius / Ligne-Claire Cyberpunk RTS).
 * Contains 14 buildings (yard + 13 buildable), 10 units, 3 crystals, and 6 lush props.
 * Every mesh uses the 14-float flat-shaded comic vertex layout from MeshBuilder.
 */

import { TILE_SIZE, SeededRNG } from '../engine/math.js';
import { MeshBuilder } from '../engine/meshBuilder.js';
import { PALETTE, hexToRgb } from './palette.js';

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
};

const PAD_H = 0.18;

function scaleBuilder(mb, s) {
  const scaled = new MeshBuilder();
  scaled.merge(mb, 0, 0, 0, 0, 0, 0, s, s, s);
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

/* ============================================================================
 * VITRIX CRYSTALS & 6 LUSH ENVIRONMENTAL PROPS
 * ==========================================================================*/

function buildCrystals() {
  const viridian = new MeshBuilder();
  viridian.addPrism(0, 0.06, 0, 7, 0.72, 0.88, 0.12, M.cliff);
  viridian.addCrystalCluster(0, 0.06, 0, 11, 0.78, 1.48, {
    seed: 101,
    coreColor: PALETTE.vitrix.viridianCore,
    midColor: PALETTE.vitrix.viridianMid,
    deepColor: PALETTE.vitrix.viridianDeep,
    emissive: 1.25,
    tiltSpread: 0.52,
  });

  const voltaic = new MeshBuilder();
  voltaic.addPrism(0, 0.06, 0, 7, 0.70, 0.88, 0.12, M.asphalt);
  voltaic.addCrystalCluster(0, 0.06, 0, 12, 0.76, 1.85, {
    seed: 202,
    coreColor: PALETTE.vitrix.voltaicCore,
    midColor: PALETTE.vitrix.voltaicMid,
    deepColor: PALETTE.vitrix.voltaicDeep,
    emissive: 1.48,
    tiltSpread: 0.62,
  });

  const seep = new MeshBuilder();
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    seep.addBeveledBox(Math.cos(a) * 0.76, 0.10, Math.sin(a) * 0.76, 0.44, 0.22, 0.34, 0.04, {
      ...M.cliff, rot: [0.18, -a, 0],
    });
  }
  seep.addCylinder(0, 0.05, 0, 0.72, 0.76, 0.08, 12, {
    color: PALETTE.vitrix.viridianCore, emissive: 1.38, specHatch: 0.25,
  });
  seep.addCrystalCluster(0, 0.06, 0, 5, 0.62, 0.65, {
    seed: 303,
    coreColor: PALETTE.vitrix.viridianCore,
    midColor: PALETTE.vitrix.viridianMid,
    deepColor: PALETTE.vitrix.viridianDeep,
    emissive: 1.35,
    tiltSpread: 0.65,
  });

  return {
    viridian: makeModel('viridian', { body: makePart(viridian) }),
    voltaic: makeModel('voltaic', { body: makePart(voltaic) }),
    seep: makeModel('seep', { body: makePart(seep) }),
  };
}

function buildProps() {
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

  // 3. megaTower: Tall weathered slate-steel cyberpunk tower (matching ref_user_megacity.jpg!)
  const megaTower = new MeshBuilder();
  megaTower.addBeveledBox(0, 0.14, 0, 2.15, 0.28, 1.95, 0.06, M.concrete);
  // Stepped megacity massing
  megaTower.addBeveledBox(-0.12, 1.15, 0.05, 1.65, 1.75, 1.50, 0.08, M.megacity);
  megaTower.addBeveledBox(0.22, 2.35, -0.10, 1.32, 1.45, 1.24, 0.07, M.gunmetal);
  megaTower.addBeveledBox(0.18, 3.25, -0.05, 1.10, 0.68, 1.16, 0.06, M.megacity);
  // Cantilevered glowing yellow monitor billboard
  megaTower.addBeveledBox(0.18, 3.30, 0.68, 1.02, 0.72, 0.24, 0.04, M.steel);
  megaTower.addBox(0.18, 3.30, 0.80, 0.82, 0.54, 0.06, M.yellowScreen);
  // Exterior vertical pipe stacks & side buttresses
  addPipeBundle(megaTower, -0.96, 0.26, 2.95, 0.15, 4, 0.045, 0.12, 'z', M.steel);
  addPipeBundle(megaTower, 0.90, 0.26, 2.45, -0.25, 3, 0.042, 0.11, 'z', M.gunmetal);
  // Glowing cyberpunk slit windows
  addSlitWindow(megaTower, -0.18, 1.65, 0.80, 0.74, 0.14, 0.06, M.yellowScreen, 0);
  addSlitWindow(megaTower, 0.25, 2.25, 0.54, 0.54, 0.12, 0.06, M.amberGlow, 0);
  addSlitWindow(megaTower, -0.96, 1.28, -0.35, 0.48, 0.14, 0.06, M.cyanGlow, Math.PI * 0.5);
  // Roof antennas + mossy roof shrubs
  megaTower.addCylinder(-0.12, 3.88, -0.22, 0.025, 0.04, 0.72, 6, M.steel);
  megaTower.addCylinder(0.42, 3.78, -0.28, 0.02, 0.035, 0.55, 6, M.steel);
  addFoliageCluster(megaTower, -0.58, 2.12, 0.48, 0.42, { seed: 606, puffCount: 4, squash: 0.75 });
  addFoliageCluster(megaTower, 0.52, 3.68, -0.25, 0.34, { seed: 607, puffCount: 4, squash: 0.75 });

  // 4. neonSign: Cyberpunk steel street pylon with glowing vertical neon signboard (ref_user_rts_valley.jpg)
  const neonSign = new MeshBuilder();
  neonSign.addBeveledBox(0, 0.12, 0, 0.74, 0.24, 0.74, 0.04, M.concrete);
  neonSign.addCylinder(0, 1.15, -0.08, 0.085, 0.11, 2.05, 8, M.steel);
  neonSign.addBeveledBox(0, 0.56, 0.08, 0.28, 0.36, 0.22, 0.03, M.gunmetal);
  // Vertical neon signboard casing & glowing face
  neonSign.addBeveledBox(0, 1.65, 0.08, 0.76, 1.32, 0.16, 0.04, M.gunmetal);
  neonSign.addBox(0, 1.65, 0.16, 0.58, 1.12, 0.04, M.redNeon);
  // Horizontal glyph bars
  neonSign.addBox(0, 1.96, 0.19, 0.42, 0.10, 0.03, M.amberGlow);
  neonSign.addBox(-0.08, 1.68, 0.19, 0.32, 0.09, 0.03, M.cyanGlow);
  neonSign.addBox(0.06, 1.36, 0.19, 0.36, 0.09, 0.03, M.amberGlow);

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

  return {
    treeCluster: makeModel('treeCluster', { body: makePart(treeCluster) }),
    bushMoss: makeModel('bushMoss', { body: makePart(bushMoss) }),
    megaTower: makeModel('megaTower', { body: makePart(megaTower) }),
    neonSign: makeModel('neonSign', { body: makePart(neonSign) }),
    pipeBridge: makeModel('pipeBridge', { body: makePart(pipeBridge) }),
    rockCrag: makeModel('rockCrag', { body: makePart(rockCrag) }),
  };
}

export function buildCpuModels() {
  return {
    buildings: {
      yard: buildYard(),
      power: buildPower(),
      refinery: buildRefinery(),
      silo: buildSilo(),
      droidbay: buildDroidBay(),
      factory: buildFactory(),
      radar: buildRadar(),
      repairbay: buildRepairBay(),
      sam: buildSam(),
      tech: buildTech(),
      helipad: buildHelipad(),
      turret: buildTurret(),
      obelisk: buildObelisk(),
      superweapon: buildSuperweapon(),
    },
    units: {
      harvester: buildHarvester(),
      droid: buildEnforcerDroid(),
      rocket: buildRocketDroid(),
      engineer: buildEngineerDroid(),
      purge: buildPurgeDroid(),
      scout: buildScout(),
      flamer: buildFlamer(),
      tank: buildTank(),
      siege: buildSiege(),
      gunship: buildGunship(),
    },
    crystals: buildCrystals(),
    props: buildProps(),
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

  const uploadCategory = (group) => {
    const out = {};
    for (const [id, model] of Object.entries(group)) {
      const parts = {};
      for (const [partName, part] of Object.entries(model.parts)) {
        parts[partName] = uploadPart(part);
      }
      out[id] = {
        ...model,
        parts,
        mesh: parts.body ? parts.body.mesh : null,
      };
    }
    return out;
  };

  return {
    buildings: uploadCategory(cpu.buildings),
    units: uploadCategory(cpu.units),
    crystals: uploadCategory(cpu.crystals),
    props: uploadCategory(cpu.props),
  };
}
