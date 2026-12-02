/**
 * Procedural 3D model library for POSTFLESH (9 buildings, 6 units, 3 crystals, 4 props).
 * Every mesh uses the 14-float flat-shaded comic vertex layout from MeshBuilder.
 */

import { TILE_SIZE } from '../engine/math.js';
import { MeshBuilder } from '../engine/meshBuilder.js';
import { PALETTE } from './palette.js';

const M = {
  pad: { color: PALETTE.terrain.concreteLight, specHatch: 0.0, emissive: 0.0, factionMask: 0.0 },
  concrete: { color: PALETTE.terrain.concrete, specHatch: 0.0, emissive: 0.0, factionMask: 0.0 },
  asphalt: { color: PALETTE.terrain.asphalt, specHatch: 0.05, emissive: 0.0, factionMask: 0.0 },
  cliff: { color: PALETTE.terrain.cliff, specHatch: 0.0, emissive: 0.0, factionMask: 0.0 },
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
  bark: { color: PALETTE.terrain.cliff, specHatch: 0.0, emissive: 0.0, factionMask: 0.0 },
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
  // Subtle perimeter chamfered step
  mb.addBeveledBox(0, PAD_H + 0.025, 0, w - 0.24, 0.05, d - 0.24, 0.02, M.concrete);
  return PAD_H + 0.05;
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
 * 9 BUILDINGS
 * ==========================================================================*/

function buildYard() {
  const body = new MeshBuilder();
  const y0 = addConcretePad(body, 3, 3);

  // Left-front heavy command hub
  body.addBeveledBox(-1.15, y0 + 0.52, 0.25, 2.35, 1.04, 2.75, 0.10, M.gunmetal);
  // Sloped upper command deck
  body.addPrism(-1.15, y0 + 1.30, 0.05, 4, 0.85, 1.20, 0.56, {
    ...M.gunmetal, aspectX: 0.92, aspectZ: 1.05,
  });
  // Angled glowing cyan command visor window
  body.addBox(-1.15, y0 + 1.24, 0.98, 1.15, 0.24, 0.18, { ...M.cyanGlow, rot: [-0.42, 0, 0] });
  // Front armored airlock vestibule
  body.addBeveledBox(-1.05, y0 + 0.42, 1.68, 1.10, 0.84, 0.62, 0.07, M.concrete);
  body.addBox(-1.05, y0 + 0.34, 1.98, 0.58, 0.64, 0.08, M.recess);
  // Side vent & auxiliary power units
  body.addBeveledBox(-2.22, y0 + 0.36, 0.40, 0.55, 0.72, 1.45, 0.05, M.concrete);
  body.addBeveledBox(-1.30, y0 + 0.38, -1.55, 1.75, 0.76, 1.05, 0.06, M.steel);
  // Comms antennas on left flank
  body.addCylinder(-2.42, y0 + 0.85, -0.25, 0.03, 0.05, 1.55, 6, M.steel);
  body.addCylinder(-2.28, y0 + 0.65, -0.75, 0.025, 0.04, 1.15, 6, M.steel);

  // Right-side tall industrial gantry crane (Faction Primary)
  const gantryX = 1.45;
  const gantryH = 2.95;
  const gantryLegOpts = { ...M.faction1, postSize: 0.14, braceRadius: 0.055 };
  addLatticeLeg(body, gantryX, -1.75, y0, y0 + gantryH, 0.44, gantryLegOpts);
  addLatticeLeg(body, gantryX, 1.75, y0, y0 + gantryH, 0.44, gantryLegOpts);
  // Concrete anchor feet
  body.addBeveledBox(gantryX, y0 + 0.10, -1.75, 0.68, 0.20, 0.68, 0.04, M.gunmetal);
  body.addBeveledBox(gantryX, y0 + 0.10, 1.75, 0.68, 0.20, 0.68, 0.04, M.gunmetal);
  // Overhead twin bridge I-beams + top flange + small end hazard caps
  body.addBeveledBox(gantryX - 0.16, y0 + gantryH + 0.16, 0, 0.18, 0.32, 4.15, 0.03, M.faction1);
  body.addBeveledBox(gantryX + 0.16, y0 + gantryH + 0.16, 0, 0.18, 0.32, 4.15, 0.03, M.faction1);
  body.addBeveledBox(gantryX, y0 + gantryH + 0.34, 0, 0.62, 0.09, 4.22, 0.02, M.faction1);
  body.addBeveledBox(gantryX, y0 + gantryH + 0.35, -2.01, 0.65, 0.11, 0.22, 0.02, M.faction2);
  body.addBeveledBox(gantryX, y0 + gantryH + 0.35, 2.01, 0.65, 0.11, 0.22, 0.02, M.faction2);

  // Material bay crates on right pad
  body.addBeveledBox(0.85, y0 + 0.26, 0.15, 0.95, 0.52, 1.25, 0.05, M.steel);
  body.addBeveledBox(0.85, y0 + 0.24, -1.05, 0.78, 0.48, 0.78, 0.04, M.faction2);

  // Rotating radar dish part
  const radarPivot = [-1.15, y0 + 1.62, -0.10];
  const radar = new MeshBuilder();
  radar.addCylinder(0, 0.12, 0, 0.16, 0.22, 0.24, 8, M.steel);
  radar.addBox(0, 0.30, 0, 0.14, 0.20, 0.20, M.gunmetal);
  // Tilted parabolic dish
  radar.addPrism(0, 0.56, 0.14, 10, 0.62, 0.16, 0.22, {
    ...M.chalk, rot: [0.95, 0, 0],
  });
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

  // Twin hyperboloid cooling towers in rear
  const addCoolingTower = (tx, tz, totalH, rBot) => {
    const rWaist = rBot * 0.62;
    const rTop = rBot * 0.72;
    const hLower = totalH * 0.58;
    const hUpper = totalH * 0.42;
    body.addCylinder(tx, y0 + 0.10, tz, rBot * 1.08, rBot * 1.14, 0.20, 14, M.gunmetal);
    body.addCylinder(tx, y0 + 0.20 + hLower * 0.5, tz, rWaist, rBot, hLower, 14, M.pad);
    body.addCylinder(tx, y0 + 0.20 + hLower + hUpper * 0.5, tz, rTop, rWaist, hUpper, 14, M.pad);
    // Faction secondary warning band
    body.addCylinder(tx, y0 + 0.20 + totalH * 0.80, tz, rTop * 0.99, rTop * 0.95, 0.22, 14, M.faction2);
    // Top rim & dark recessed interior throat
    body.addCylinder(tx, y0 + 0.20 + totalH + 0.06, tz, rTop * 1.05, rTop * 1.02, 0.12, 14, M.gunmetal);
    body.addCylinder(tx, y0 + 0.20 + totalH + 0.04, tz, rTop * 0.82, rTop * 0.82, 0.16, 12, M.recess);
  };

  addCoolingTower(-0.78, -0.58, 2.05, 0.74);
  addCoolingTower(0.68, -0.82, 2.38, 0.78);

  // Front turbine generator hall
  body.addBeveledBox(0.18, y0 + 0.48, 0.62, 1.95, 0.96, 1.50, 0.10, M.gunmetal);
  body.addBox(0.32, y0 + 0.52, 1.38, 0.22, 0.74, 0.08, M.faction2);
  body.addBox(0.86, y0 + 0.52, 1.38, 0.22, 0.74, 0.08, M.faction2);

  // Front-left angled intake turbine shroud + glowing cyan fan
  body.addCylinder(-0.82, y0 + 0.48, 0.96, 0.54, 0.58, 0.45, 12, {
    ...M.steel, rot: [Math.PI * 0.45, -0.45, 0],
  });
  body.addCylinder(-0.92, y0 + 0.50, 1.12, 0.38, 0.38, 0.10, 12, {
    ...M.cyanGlow, rot: [Math.PI * 0.45, -0.45, 0],
  });

  // Top turbine shroud ring
  body.addCylinder(0.45, y0 + 1.00, 0.56, 0.68, 0.74, 0.20, 14, M.steel);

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

  // Main crusher hall on left-center
  body.addBeveledBox(-0.82, y0 + 0.58, -0.10, 2.95, 1.16, 2.80, 0.12, M.gunmetal);
  // Chamfered upper roof spine
  body.addPrism(-0.82, y0 + 1.40, -0.10, 4, 0.85, 1.30, 0.52, {
    ...M.steel, aspectX: 1.05, aspectZ: 1.02,
  });
  // Roof exterior structural ribs
  for (const rz of [-1.05, -0.35, 0.35, 1.05]) {
    body.addBox(-0.82, y0 + 1.24, rz - 0.10, 2.75, 0.22, 0.14, M.steel);
  }
  // Roof green skylight vents
  body.addBox(-1.35, y0 + 1.66, -0.30, 0.52, 0.12, 0.65, M.greenGlow);
  body.addBox(-0.35, y0 + 1.66, -0.30, 0.52, 0.12, 0.65, M.greenGlow);

  // Front recessed harvester garage bay
  body.addBeveledBox(-1.25, y0 + 0.45, 1.32, 1.45, 0.90, 0.36, 0.06, M.steel);
  body.addBox(-1.25, y0 + 0.36, 1.48, 0.92, 0.68, 0.10, M.recess);
  body.addBox(-1.25, y0 + 0.82, 1.50, 0.96, 0.12, 0.08, M.faction2);

  // Right-side harvester docking ramp extending forward (+Z)
  body.addBox(1.38, y0 + 0.08, 0.72, 1.52, 0.14, 2.15, M.asphalt);
  body.addBeveledBox(0.68, y0 + 0.22, 0.85, 0.18, 0.36, 1.95, 0.03, M.concrete);
  body.addBeveledBox(2.08, y0 + 0.22, 0.85, 0.18, 0.36, 1.95, 0.03, M.concrete);
  // Side receiving bay recess on crusher hall
  body.addBox(0.68, y0 + 0.42, -0.05, 0.16, 0.76, 1.15, M.recess);

  // Tall steel lattice tower at back-right supporting elevated crystal hopper
  const hopX = 1.68, hopZ = -0.88;
  addLatticeLeg(body, hopX, hopZ, y0, y0 + 1.68, 1.15, M.steel);
  body.addBeveledBox(hopX, y0 + 1.74, hopZ, 1.58, 0.14, 1.48, 0.04, M.gunmetal);

  // Elevated octagonal hopper + glowing crystal mass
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

  // Pipe feeding crusher hall from hopper
  body.addPipe([[hopX - 0.35, y0 + 1.85, hopZ], [0.55, y0 + 1.35, -0.45], [-0.15, y0 + 1.15, -0.45]], 0.14, 8, M.faction1);

  // Pulsing beacon part on crusher roof
  const beaconPivot = [-1.82, y0 + 1.55, 0.45];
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
    // Tank bottom & top armored caps
    body.addCylinder(tx, y0 + 0.16, tz, 0.62, 0.68, 0.32, 12, M.gunmetal);
    body.addCylinder(tx, y0 + 1.72, tz, 0.54, 0.64, 0.30, 12, M.gunmetal);
    body.addCylinder(tx, y0 + 1.92, tz, 0.38, 0.48, 0.14, 10, M.steel);
    body.addCylinder(tx, y0 + 0.34, tz, 0.64, 0.64, 0.08, 12, M.faction2);

    // 4 vertical cage rib columns leaving wide sightlines to glowing green core
    for (let r = 0; r < 4; r++) {
      const a = (r / 4) * Math.PI * 2 + Math.PI * 0.25;
      body.addBox(tx + Math.cos(a) * 0.56, y0 + 0.96, tz + Math.sin(a) * 0.56, 0.12, 1.32, 0.12, M.steel);
    }

    // Glowing Vitrix cargo core inside tank (relative to cargoPivot)
    cargo.addCylinder(tx, 0.64, tz, 0.44, 0.44, 1.24, 10, M.greenMid);
    cargo.addCrystalCluster(tx, 0.08, tz, 4, 0.32, 1.15, {
      seed: 200 + i * 31, emissive: 1.4,
    });
  }

  // Central cross-manifold pipes connecting the 4 tanks
  body.addBox(0, y0 + 0.95, 0, 1.45, 0.24, 0.36, M.steel);
  body.addBox(0, y0 + 0.95, 0, 0.36, 0.24, 1.45, M.steel);
  body.addCylinder(0, y0 + 1.14, 0, 0.22, 0.26, 0.28, 8, M.faction1);

  return makeModel('silo', {
    body: makePart(body),
    cargo: makePart(cargo, cargoPivot),
  }, { w: 2, h: 2 });
}

function buildDroidBay() {
  const body = new MeshBuilder();
  const y0 = addConcretePad(body, 2, 2);

  // Chamfered industrial robotics fabrication bay
  body.addPrism(0, y0 + 0.72, 0, 4, 1.12, 1.66, 1.42, {
    ...M.pad, aspectX: 1.05, aspectZ: 0.95,
  });

  // Twin side servo buttresses (anchored flush into sloped prism wall) & power conduits
  for (const sx of [-1, 1]) {
    for (const bz of [-0.88, 0.0, 0.88]) {
      body.addBox(sx * 1.02, y0 + 0.56, bz, 0.34, 1.16, 0.26, {
        ...M.gunmetal, rot: [0, 0, sx * 0.32],
      });
    }
    body.addCylinder(sx * 0.90, y0 + 1.15, -0.5, 0.14, 0.14, 0.95, 8, M.steel);
  }

  // Front robotic assembly bay + glowing cyan diagnostic aperture
  body.addBeveledBox(0, y0 + 0.56, 1.32, 1.72, 1.12, 0.56, 0.06, M.gunmetal);
  body.addBox(0, y0 + 0.42, 1.56, 1.16, 0.72, 0.14, M.recess);
  body.addBox(0, y0 + 0.90, 1.56, 1.30, 0.20, 0.14, M.cyanGlow);
  // Hazard-striped front skirting (alternating M.faction2 / M.recess)
  for (const sx of [-1, 1]) {
    for (let i = 0; i < 4; i++) {
      const mat = i % 2 === 0 ? M.faction2 : M.recess;
      body.addBox(sx * (0.63 + i * 0.075), y0 + 0.10, 1.61, 0.075, 0.16, 0.06, mat);
    }
    for (let i = 0; i < 6; i++) {
      const mat = i % 2 === 0 ? M.faction2 : M.recess;
      body.addBox(sx * 0.89, y0 + 0.10, 1.08 + i * 0.09, 0.06, 0.16, 0.09, mat);
    }
  }
  // Overhead robotic welding gantry arm over entrance
  body.addBox(-0.88, y0 + 1.24, 1.15, 0.14, 0.55, 0.14, M.faction1);
  body.addBox(0.88, y0 + 1.24, 1.15, 0.14, 0.55, 0.14, M.faction1);
  body.addBox(0, y0 + 1.52, 1.15, 1.92, 0.16, 0.18, M.faction2);

  // Left-pad articulated robotic welding/assembly arm matching ref_droids_sheet.png
  const armX = -1.48;
  const armZ = 1.24;
  body.addBeveledBox(armX, y0 + 0.12, armZ, 0.48, 0.24, 0.48, 0.04, M.gunmetal);
  body.addCylinder(armX, y0 + 0.30, armZ, 0.14, 0.18, 0.14, 8, M.steel);
  // Twin lower turret cheeks & pivot drum
  body.addBox(armX, y0 + 0.50, armZ - 0.10, 0.20, 0.32, 0.07, M.gunmetal);
  body.addBox(armX, y0 + 0.50, armZ + 0.10, 0.20, 0.32, 0.07, M.gunmetal);
  body.addCylinder(armX, y0 + 0.62, armZ, 0.10, 0.10, 0.26, 8, { ...M.faction1, axis: 'z' });
  // Lower boom angling up & outward-back, then elbow joint & forearm reaching toward doorway
  body.addPipe([[armX, y0 + 0.62, armZ], [armX - 0.10, y0 + 1.38, armZ - 0.18]], 0.085, 6, M.gunmetal);
  body.addCylinder(armX - 0.10, y0 + 1.38, armZ - 0.18, 0.11, 0.11, 0.22, 8, { ...M.faction2, axis: 'z' });
  body.addPipe([[armX - 0.10, y0 + 1.38, armZ - 0.18], [-0.86, y0 + 1.22, 1.34]], 0.07, 6, M.steel);
  body.addCylinder(-0.86, y0 + 1.22, 1.34, 0.08, 0.08, 0.16, 8, { ...M.gunmetal, axis: 'z' });
  // Wrist & downward welding torch nozzle
  body.addCylinder(-0.78, y0 + 1.06, 1.38, 0.045, 0.06, 0.28, 6, { ...M.steel, rot: [0.18, 0, 0.32] });
  body.addCylinder(-0.74, y0 + 0.92, 1.40, 0.032, 0.025, 0.10, 6, M.cyanGlow);

  // Roof sensor mast + optic beacon
  body.addBeveledBox(0, y0 + 1.46, -0.20, 1.14, 0.16, 0.84, 0.03, M.gunmetal);
  body.addCylinder(0.45, y0 + 1.82, -0.25, 0.05, 0.08, 0.58, 6, M.steel);
  body.addBox(0.45, y0 + 2.12, -0.25, 0.14, 0.14, 0.14, M.amberGlow);
  body.addBox(-0.28, y0 + 1.54, -0.20, 0.42, 0.08, 0.56, M.cyanGlow);

  return makeModel('droidbay', {
    body: makePart(body),
  }, { w: 2, h: 2 });
}

function buildFactory() {
  const body = new MeshBuilder();
  const y0 = addConcretePad(body, 3, 2);

  // Interior asphalt bay floor
  body.addBox(0, y0 + 0.04, 0, 4.45, 0.08, 3.30, M.asphalt);

  // Left & right armored side walls with vertical buttress ribs
  for (const sx of [-1, 1]) {
    body.addBeveledBox(sx * 2.15, y0 + 0.88, 0, 0.62, 1.76, 3.40, 0.08, M.pad);
    body.addBeveledBox(sx * 2.02, y0 + 1.78, 0, 0.88, 0.22, 3.44, 0.05, M.gunmetal);
    for (const rz of [-1.25, -0.42, 0.42, 1.25]) {
      body.addBox(sx * 2.48, y0 + 0.78, rz, 0.24, 1.56, 0.26, M.gunmetal);
    }
  }

  // Front & rear portal headers (wide open vehicle bay)
  for (const sz of [-1, 1]) {
    body.addBeveledBox(0, y0 + 1.56, sz * 1.56, 4.10, 0.56, 0.36, 0.06, M.gunmetal);
    // Half-raised corrugated shutter door on front
    if (sz === 1) {
      body.addBox(0, y0 + 1.12, 1.54, 2.85, 0.42, 0.14, M.steel);
      body.addBox(0, y0 + 1.48, 1.74, 1.10, 0.22, 0.08, M.faction2);
      body.addBox(-1.68, y0 + 0.62, 1.58, 0.44, 1.16, 0.38, M.faction1);
      body.addBox(1.68, y0 + 0.62, 1.58, 0.44, 1.16, 0.38, M.faction1);
    } else {
      body.addBox(0, y0 + 0.68, -1.56, 2.85, 1.24, 0.22, M.steel);
    }
  }

  // Overhead gantry rail tracks along top of open roof bay
  body.addBox(-1.72, y0 + 1.74, 0, 0.18, 0.18, 3.20, M.steel);
  body.addBox(1.72, y0 + 1.74, 0, 0.18, 0.18, 3.20, M.steel);

  // Overhead gantry crane beam + hoist trolley part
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

function buildTech() {
  const body = new MeshBuilder();
  const y0 = addConcretePad(body, 2, 2);

  // Cruciform stepped armored base + 4 diagonal buttresses
  body.addPrism(0, y0 + 0.42, 0, 8, 1.08, 1.38, 0.84, M.gunmetal);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
    body.addBox(Math.cos(a) * 1.18, y0 + 0.48, Math.sin(a) * 1.18, 0.34, 0.96, 0.72, {
      ...M.steel, rot: [0.35, -a + Math.PI * 0.5, 0],
    });
  }

  // Tall multi-tiered cyberpunk spire shaft
  body.addPrism(0, y0 + 1.48, 0, 8, 0.54, 0.78, 1.45, M.gunmetal);
  body.addPrism(0, y0 + 2.55, 0, 8, 0.34, 0.48, 0.95, M.steel);
  body.addCylinder(0, y0 + 3.55, 0, 0.04, 0.12, 1.35, 8, M.steel);
  body.addCylinder(0, y0 + 4.18, 0, 0.05, 0.05, 0.22, 8, M.cyanGlow);

  // Vertical glowing cyan data strips & faction collars
  body.addCylinder(0, y0 + 2.02, 0, 0.62, 0.62, 0.14, 8, M.faction1);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    body.addBox(Math.cos(a) * 0.62, y0 + 1.48, Math.sin(a) * 0.62, 0.10, 1.12, 0.10, M.cyanGlow);
    // Radial comm dish pods on mid-spire
    const dx = Math.cos(a) * 0.82;
    const dz = Math.sin(a) * 0.82;
    body.addBox(Math.cos(a) * 0.62, y0 + 1.88, Math.sin(a) * 0.62, 0.42, 0.10, 0.10, {
      ...M.steel, rot: [0, -a, 0],
    });
    body.addPrism(dx, y0 + 1.92, dz, 8, 0.30, 0.10, 0.14, {
      ...M.chalk, rot: [0, -a, -Math.PI * 0.42],
    });
  }

  // Floating rotating Vitrix holographic ring part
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

function buildTurret() {
  const body = new MeshBuilder();
  const y0 = addConcretePad(body, 1, 1);

  // Armored octagonal pedestal bunker
  body.addPrism(0, y0 + 0.32, 0, 8, 0.72, 0.86, 0.64, M.pad);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
    body.addBox(Math.cos(a) * 0.72, y0 + 0.30, Math.sin(a) * 0.72, 0.22, 0.60, 0.22, M.gunmetal);
  }
  body.addCylinder(0, y0 + 0.68, 0, 0.52, 0.58, 0.14, 12, M.steel);

  // Rotating twin-cannon turret head
  const turretPivot = [0, y0 + 0.74, 0];
  const turret = new MeshBuilder();
  turret.addPrism(0, 0.24, -0.06, 4, 0.36, 0.54, 0.46, { ...M.gunmetal, aspectX: 0.96, aspectZ: 1.25 });
  turret.addBeveledBox(0, 0.32, -0.44, 0.56, 0.30, 0.34, 0.05, M.steel);
  // Faction side armor cheek plates
  turret.addBox(-0.44, 0.22, 0.02, 0.10, 0.28, 0.56, M.faction1);
  turret.addBox(0.44, 0.22, 0.02, 0.10, 0.28, 0.56, M.faction1);
  // Top sensor optic
  turret.addBox(0.18, 0.50, 0.06, 0.14, 0.12, 0.16, M.cyanGlow);

  // Recoiling twin autocannon barrels (parent: 'turret')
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

  // Dark tapered monolith pylon
  body.addPrism(0, y0 + 1.05, 0, 8, 0.30, 0.56, 2.10, M.steel);
  // 4 heavy ground-anchoring buttress fins
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
    body.addBox(Math.cos(a) * 0.56, y0 + 0.36, Math.sin(a) * 0.56, 0.22, 0.74, 0.44, {
      ...M.gunmetal, rot: [0.28, -a + Math.PI * 0.5, 0],
    });
    body.addBox(Math.cos(a) * 0.58, y0 + 0.38, Math.sin(a) * 0.58, 0.10, 0.46, 0.10, {
      ...M.faction1, rot: [0.28, -a + Math.PI * 0.5, 0],
    });
  }
  // Split 4-prong crown holding crystal
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    body.addBox(Math.cos(a) * 0.26, y0 + 2.18, Math.sin(a) * 0.26, 0.14, 0.34, 0.14, M.gunmetal);
  }

  // Glowing prism crystal tip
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

/* ============================================================================
 * 6 UNITS (Facing +Z forward, base resting at Y = 0)
 * ==========================================================================*/

function scalePivot(pivot, s) {
  return [pivot[0] * s, pivot[1] * s, pivot[2] * s];
}

function buildHarvester() {
  const S = 1.18;
  const dy = -0.038; // Keep track assembly bottom resting cleanly at Y = 0
  const body = new MeshBuilder();
  // Heavy dual tracks
  body.addTrackAssembly(-0.56, 0.24 + dy, -0.04, 1.56, 0.48, 0.32, { fenderFactionMask: 1.0, fenderColor: PALETTE.factions.ironbloom.primary });
  body.addTrackAssembly(0.56, 0.24 + dy, -0.04, 1.56, 0.48, 0.32, { fenderFactionMask: 1.0, fenderColor: PALETTE.factions.ironbloom.primary });

  // Central chassis deck
  body.addBeveledBox(0, 0.32 + dy, 0.0, 0.86, 0.32, 1.48, 0.05, M.gunmetal);
  // Front armored engine nose + chalk radiator grille
  body.addBeveledBox(0, 0.56 + dy, 0.34, 0.62, 0.40, 0.58, 0.06, M.faction1);
  body.addBeveledBox(0, 0.52 + dy, 0.60, 0.46, 0.32, 0.14, 0.03, M.chalk);
  // Cab above nose
  body.addBeveledBox(0, 0.86 + dy, 0.10, 0.68, 0.38, 0.52, 0.06, M.faction1);
  body.addBox(0, 0.88 + dy, 0.35, 0.52, 0.18, 0.06, M.cyanGlow);
  // Exhaust stack & glowing green side meter
  body.addCylinder(-0.36, 0.96 + dy, -0.08, 0.04, 0.045, 0.44, 6, M.steel);
  body.addBox(0.45, 0.54 + dy, 0.18, 0.06, 0.18, 0.22, M.greenGlow);

  // Open rear dump hopper (dark steel/gunmetal inner walls so orange cab & green crystals pop)
  body.addBox(0, 0.46 + dy, -0.48, 0.88, 0.08, 0.72, M.steel);
  body.addBox(0, 0.68 + dy, -0.84, 0.98, 0.44, 0.08, { ...M.gunmetal, rot: [-0.22, 0, 0] });
  body.addBox(0, 0.68 + dy, -0.14, 0.90, 0.42, 0.08, { ...M.gunmetal, rot: [0.15, 0, 0] });
  body.addBox(-0.48, 0.68 + dy, -0.49, 0.08, 0.44, 0.74, { ...M.gunmetal, rot: [0, 0, 0.20] });
  body.addBox(0.48, 0.68 + dy, -0.49, 0.08, 0.44, 0.74, { ...M.gunmetal, rot: [0, 0, -0.20] });
  // Thin inner steel liner plates & subtle exterior ribs
  body.addBox(0, 0.68 + dy, -0.80, 0.88, 0.38, 0.03, { ...M.steel, rot: [-0.22, 0, 0] });
  body.addBox(-0.44, 0.68 + dy, -0.49, 0.03, 0.38, 0.66, { ...M.steel, rot: [0, 0, 0.20] });
  body.addBox(0.44, 0.68 + dy, -0.49, 0.03, 0.38, 0.66, { ...M.steel, rot: [0, 0, -0.20] });

  // Animated front hydraulic ripper scoop jaw (gunmetal blade, faction1 hydraulic side arms)
  const scoopPivot = scalePivot([0, 0.30 + dy, 0.56], S);
  const scoop = new MeshBuilder();
  scoop.addBox(-0.44, 0.02, 0.18, 0.10, 0.12, 0.46, M.faction1);
  scoop.addBox(0.44, 0.02, 0.18, 0.10, 0.12, 0.46, M.faction1);
  // Angled gunmetal scoop blade
  scoop.addBeveledBox(0, -0.02, 0.38, 1.24, 0.36, 0.12, 0.03, { ...M.gunmetal, rot: [0.45, 0, 0] });
  scoop.addBox(0, -0.18, 0.42, 1.22, 0.06, 0.26, M.gunmetal);
  // 5 jagged ripper teeth
  for (let i = -2; i <= 2; i++) {
    scoop.addCone(i * 0.24, -0.18, 0.58, 0.055, 0.16, 4, { ...M.steel, axis: 'z' });
  }

  // Open rear hopper glowing crystal cargo fill (scales on Y from 0.05 to 1.0)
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

function buildHumanoidLegs(hipX, hipY, legColor, bootColor) {
  const makeLeg = (side) => {
    const leg = new MeshBuilder();
    leg.addBeveledBox(0, -0.10, 0, 0.13, 0.20, 0.14, 0.02, legColor);
    leg.addBeveledBox(0, -0.26, 0, 0.12, 0.16, 0.13, 0.02, legColor);
    leg.addBox(0, -0.20, 0.07, 0.09, 0.08, 0.04, M.faction1);
    leg.addBeveledBox(0, -0.36, 0.03, 0.13, 0.08, 0.20, 0.02, bootColor);
    return makePart(leg, [side * hipX, hipY, 0]);
  };
  return { legL: makeLeg(-1), legR: makeLeg(1) };
}

function buildDroidLegs(hipX, hipY, chassisColor, jointColor, opts = {}) {
  const s = opts.scale || 1.0;
  const thighArmor = opts.thighArmor || null;
  const kneeArmor = opts.kneeArmor || null;
  const toeArmor = opts.toeArmor || null;
  const trimColor = opts.trimColor || null;
  const makeLeg = (side) => {
    const leg = new MeshBuilder();
    // Upper hydraulic piston thigh + optional bright armor plate
    leg.addBox(0, -0.10, 0, 0.11, 0.20, 0.12, chassisColor);
    if (thighArmor) {
      leg.addBeveledBox(side * 0.015, -0.09, 0.015, 0.13, 0.17, 0.13, 0.02, thighArmor);
      if (trimColor) {
        leg.addBox(side * 0.015, -0.15, 0.02, 0.138, 0.035, 0.138, trimColor);
      }
    }
    // Exposed servo knee + optional knee guard
    leg.addCylinder(0, -0.20, 0, 0.07, 0.07, 0.14, 6, { ...jointColor, axis: 'x' });
    if (kneeArmor) {
      leg.addBeveledBox(0, -0.20, 0.055, 0.125, 0.09, 0.06, 0.015, kneeArmor);
    }
    // Lower mechanical shin + armored foot (bottom at y = -0.405 = -hipY)
    leg.addBox(0, -0.29, -0.02, 0.10, 0.16, 0.10, jointColor);
    leg.addBeveledBox(0, -0.37, 0.04, 0.15, 0.07, 0.23, 0.02, chassisColor);
    if (toeArmor) {
      leg.addBeveledBox(0, -0.345, 0.09, 0.14, 0.045, 0.11, 0.015, toeArmor);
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
  // Pelvis servo hub
  body.addBeveledBox(0, 0.02, 0, 0.27, 0.09, 0.19, 0.02, M.gunmetal);
  // Angular armored droid chest chassis + faction2 trim + vent grille
  body.addBeveledBox(0, 0.21, 0, 0.38, 0.31, 0.25, 0.05, M.faction1);
  body.addBox(0, 0.085, 0, 0.39, 0.045, 0.26, M.faction2);
  body.addBox(0, 0.22, 0.125, 0.22, 0.14, 0.04, M.recess);
  body.addBox(0, 0.25, 0.138, 0.18, 0.028, 0.03, M.steel);
  body.addBox(0, 0.19, 0.138, 0.18, 0.028, 0.03, M.steel);
  // Rear power backpack
  body.addBeveledBox(0, 0.23, -0.15, 0.24, 0.24, 0.12, 0.03, M.gunmetal);
  // Bright faction1 shoulder pauldrons with faction2 lower trim + sensor antenna
  body.addBeveledBox(-0.25, 0.29, 0, 0.15, 0.16, 0.20, 0.03, M.faction1);
  body.addBeveledBox(0.25, 0.29, 0, 0.15, 0.16, 0.20, 0.03, M.faction1);
  body.addBox(-0.25, 0.22, 0, 0.16, 0.04, 0.21, M.faction2);
  body.addBox(0.25, 0.22, 0, 0.16, 0.04, 0.21, M.faction2);
  body.addCylinder(-0.22, 0.48, -0.07, 0.015, 0.025, 0.24, 5, M.steel);
  // Boxy faction1 helmet with faction2 visor trim, glowing cyan visor & gunmetal chin grille
  body.addBeveledBox(0, 0.40, 0.02, 0.15, 0.08, 0.16, 0.02, M.gunmetal);
  body.addBeveledBox(0, 0.49, 0.02, 0.24, 0.18, 0.24, 0.03, M.faction1);
  body.addBox(0, 0.48, 0.136, 0.21, 0.09, 0.035, M.faction2);
  body.addBox(0, 0.48, 0.15, 0.17, 0.055, 0.03, M.cyanGlow);
  // Forearm armor plates & integrated right-arm pulse carbine aiming +Z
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
  // Heavy rad-sealed armored torso with faction1 chest bib & faction2 belt/emblem trim
  body.addBeveledBox(0, 0.21, 0, 0.42, 0.36, 0.28, 0.06, M.gunmetal);
  body.addBeveledBox(0, 0.27, 0.02, 0.36, 0.18, 0.29, 0.04, M.faction1);
  body.addBox(0, 0.14, 0.01, 0.40, 0.055, 0.295, M.faction2);
  body.addBox(0, 0.25, 0.16, 0.12, 0.07, 0.04, M.faction2);
  // Large rounded faction1 shoulder armor with faction2 lower trim
  body.addBeveledBox(-0.27, 0.31, 0, 0.17, 0.18, 0.22, 0.05, M.faction1);
  body.addBeveledBox(0.27, 0.31, 0, 0.17, 0.18, 0.22, 0.05, M.faction1);
  body.addBox(-0.27, 0.23, 0, 0.18, 0.045, 0.23, M.faction2);
  body.addBox(0.27, 0.23, 0, 0.18, 0.045, 0.23, M.faction2);
  // Bright faction1 domed hood with faction2 collar trim & glowing green Viridian optic eye
  body.addCylinder(0, 0.41, 0.02, 0.17, 0.18, 0.045, 10, M.faction2);
  body.addCylinder(0, 0.50, 0.02, 0.125, 0.165, 0.18, 10, M.faction1);
  body.addCylinder(0, 0.60, 0.02, 0.07, 0.125, 0.06, 10, M.faction1);
  body.addCylinder(0, 0.50, 0.145, 0.065, 0.065, 0.04, 8, { ...M.steel, axis: 'z' });
  body.addCylinder(0, 0.50, 0.162, 0.045, 0.045, 0.03, 8, { ...M.greenGlow, axis: 'z' });
  // Twin pressurized emerald/viridian chemical tanks high on back + hoses
  for (const sx of [-0.12, 0.12]) {
    body.addCylinder(sx, 0.34, -0.23, 0.095, 0.095, 0.34, 8, M.greenGlow);
    body.addCylinder(sx, 0.22, -0.23, 0.098, 0.098, 0.12, 8, M.greenMid);
    body.addCylinder(sx, 0.52, -0.23, 0.105, 0.105, 0.07, 8, M.steel);
    body.addCylinder(sx, 0.14, -0.23, 0.105, 0.105, 0.07, 8, M.steel);
  }
  body.addPipe([[0.12, 0.16, -0.23], [0.27, 0.12, 0.0], [0.24, 0.15, 0.24]], 0.03, 6, M.steel);
  body.addPipe([[-0.12, 0.16, -0.23], [-0.27, 0.12, 0.0], [-0.24, 0.15, 0.24]], 0.03, 6, M.steel);
  // Twin chemical purge spray arms aiming +Z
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
  // 4 chunky off-road tires resting at Y = 0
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
  // Axles & chassis frame
  body.addBox(0, 0.21, 0.48, 0.88, 0.08, 0.08, M.steel);
  body.addBox(0, 0.21, -0.46, 0.92, 0.08, 0.08, M.steel);
  body.addBeveledBox(0, 0.32, 0, 0.68, 0.22, 1.24, 0.04, M.gunmetal);
  // Sloped hood + front bull-bar + headlights
  body.addBeveledBox(0, 0.44, 0.42, 0.58, 0.16, 0.48, 0.04, { ...M.faction1, rot: [0.22, 0, 0] });
  body.addBox(0, 0.32, 0.72, 0.56, 0.18, 0.08, M.steel);
  body.addBox(-0.22, 0.36, 0.68, 0.12, 0.07, 0.06, M.amberGlow);
  body.addBox(0.22, 0.36, 0.68, 0.12, 0.07, 0.06, M.amberGlow);
  // Rear engine deck & fenders
  body.addBeveledBox(0, 0.48, -0.42, 0.72, 0.24, 0.44, 0.04, M.faction1);
  // Open tubular rollcage
  body.addPipe([[-0.28, 0.42, 0.22], [-0.24, 0.76, -0.02], [-0.26, 0.46, -0.44]], 0.038, 6, M.steel);
  body.addPipe([[0.28, 0.42, 0.22], [0.24, 0.76, -0.02], [0.26, 0.46, -0.44]], 0.038, 6, M.steel);
  body.addBox(0, 0.76, -0.02, 0.52, 0.07, 0.14, M.steel);
  // Whip antenna
  body.addCylinder(-0.26, 0.86, -0.56, 0.012, 0.02, 0.64, 5, M.steel);

  // Roof autocannon turret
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

function buildTank() {
  const S = 1.18;
  const dy = -0.035; // Keep tracks resting cleanly at Y = 0
  const body = new MeshBuilder();
  body.addTrackAssembly(-0.52, 0.22 + dy, 0, 1.72, 0.44, 0.30, { fenderFactionMask: 0.0 });
  body.addTrackAssembly(0.52, 0.22 + dy, 0, 1.72, 0.44, 0.30, { fenderFactionMask: 0.0 });

  // Main armored tank hull + sloped front glacis
  body.addBeveledBox(0, 0.34 + dy, -0.02, 0.82, 0.34, 1.48, 0.06, M.faction1);
  body.addBox(0, 0.30 + dy, 0.72, 0.80, 0.24, 0.34, { ...M.faction1, rot: [0.48, 0, 0] });
  // Side hull stowage boxes (chalk/secondary trim)
  body.addBeveledBox(-0.52, 0.46 + dy, -0.06, 0.22, 0.16, 0.84, 0.03, M.chalk);
  body.addBeveledBox(0.52, 0.46 + dy, -0.06, 0.22, 0.16, 0.84, 0.03, M.chalk);
  // Twin rear fuel drums
  body.addCylinder(-0.22, 0.44 + dy, -0.78, 0.12, 0.12, 0.36, 8, { ...M.gunmetal, axis: 'x' });
  body.addCylinder(0.22, 0.44 + dy, -0.78, 0.12, 0.12, 0.36, 8, { ...M.gunmetal, axis: 'x' });

  // Sloped angular turret
  const turretPivot = scalePivot([0, 0.50 + dy, -0.04], S);
  const turret = new MeshBuilder();
  turret.addPrism(0, 0.16, -0.04, 4, 0.36, 0.52, 0.32, { ...M.faction1, aspectX: 0.95, aspectZ: 1.25 });
  turret.addBeveledBox(0, 0.18, -0.44, 0.52, 0.22, 0.30, 0.04, M.faction1);
  // Commander cupola + optic
  turret.addCylinder(-0.14, 0.35, -0.10, 0.14, 0.16, 0.10, 8, M.gunmetal);
  turret.addBox(0.16, 0.34, 0.10, 0.12, 0.08, 0.12, M.amberGlow);
  // Mantlet collar
  turret.addBeveledBox(0, 0.14, 0.40, 0.24, 0.20, 0.18, 0.03, M.gunmetal);

  // Recoiling main cannon barrel (parent: 'turret')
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
    // Hip drum joint
    leg.addCylinder(0, 0, 0, 0.14, 0.14, 0.18, 8, { ...M.steel, axis: 'x' });
    // Upper thigh angled forward
    leg.addBeveledBox(0, -0.22, 0.10, 0.18, 0.46, 0.20, 0.03, { ...M.gunmetal, rot: [0.46, 0, 0] });
    // Reverse knee joint
    leg.addCylinder(0, -0.44, 0.22, 0.11, 0.11, 0.20, 8, { ...M.steel, axis: 'x' });
    // Lower shin angled backward + faction armor greave
    leg.addBeveledBox(0, -0.66, 0.04, 0.16, 0.48, 0.18, 0.03, { ...M.steel, rot: [-0.46, 0, 0] });
    leg.addBeveledBox(0, -0.62, 0.14, 0.18, 0.36, 0.10, 0.02, { ...M.faction1, rot: [-0.46, 0, 0] });
    // Heavy 3-toed stabilizer foot resting at y = -0.90 (world Y = 0)
    leg.addBeveledBox(0, -0.84, -0.06, 0.26, 0.12, 0.28, 0.03, M.gunmetal);
    leg.addBox(-0.10, -0.85, 0.16, 0.09, 0.10, 0.24, M.steel);
    leg.addBox(0.10, -0.85, 0.16, 0.09, 0.10, 0.24, M.steel);
    leg.addBox(0, -0.85, -0.24, 0.10, 0.10, 0.18, M.steel);
    return makePart(leg, [side * 0.38, 0.90, 0]);
  };

  const legL = buildWalkerLeg(-1);
  const legR = buildWalkerLeg(1);

  // Pelvis hub
  const body = new MeshBuilder();
  body.addBeveledBox(0, 0.90, 0, 0.62, 0.20, 0.40, 0.04, M.steel);

  // Rotating armored walker torso + twin shoulder 4-tube mortar pods
  const turretPivot = [0, 1.00, 0];
  const turret = new MeshBuilder();
  turret.addPrism(0, 0.32, 0.04, 4, 0.32, 0.44, 0.60, {
    ...M.gunmetal, aspectX: 0.92, aspectZ: 1.22, rot: [0.16, 0, 0],
  });
  turret.addBeveledBox(0, 0.56, -0.08, 0.50, 0.18, 0.54, 0.04, M.faction1);
  // Glowing vertical cockpit slit visor
  turret.addBox(0, 0.30, 0.40, 0.14, 0.26, 0.06, M.amberGlow);

  // Twin shoulder mortar pods
  for (const sx of [-1, 1]) {
    const px = sx * 0.62;
    turret.addBox(sx * 0.40, 0.38, -0.02, 0.28, 0.16, 0.18, M.steel);
    turret.addBeveledBox(px, 0.42, 0.0, 0.38, 0.40, 0.72, 0.05, { ...M.gunmetal, rot: [-0.14, 0, 0] });
    turret.addBox(px + sx * 0.19, 0.42, 0.0, 0.05, 0.24, 0.58, { ...M.faction1, rot: [-0.14, 0, 0] });
    // 4 mortar tubes per pod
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

/* ============================================================================
 * VITRIX CRYSTALS & ENVIRONMENTAL PROPS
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
  // Cracked rocky vent rim
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    seep.addBeveledBox(Math.cos(a) * 0.76, 0.10, Math.sin(a) * 0.76, 0.44, 0.22, 0.34, 0.04, {
      ...M.cliff, rot: [0.18, -a, 0],
    });
  }
  // Glowing acid-seep pool disc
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
  // Chunky comic bush/tree cluster matching Ref #2
  const tree = new MeshBuilder();
  tree.addCylinder(0, 0.34, 0, 0.14, 0.24, 0.68, 7, M.bark);
  tree.addCylinder(-0.14, 0.56, 0.08, 0.07, 0.11, 0.36, 6, { ...M.bark, rot: [0.2, 0, 0.55] });
  tree.addCylinder(0.14, 0.56, -0.06, 0.07, 0.11, 0.36, 6, { ...M.bark, rot: [-0.2, 0, -0.5] });
  tree.addFoliageCluster(0, 0.96, 0, 0.84, { seed: 404, puffCount: 7 });

  // Weathered broken concrete pillar ruin
  const ruin = new MeshBuilder();
  ruin.addBeveledBox(0, 0.12, 0, 0.96, 0.24, 0.96, 0.06, M.concrete);
  ruin.addBeveledBox(0, 0.68, 0, 0.58, 0.92, 0.58, 0.05, M.pad);
  ruin.addPrism(0, 1.24, 0, 4, 0.18, 0.40, 0.34, { ...M.concrete, topOffsetX: 0.14, topOffsetZ: -0.08 });
  ruin.addBeveledBox(0.46, 0.12, 0.36, 0.36, 0.22, 0.32, 0.04, { ...M.pad, rot: [0.1, 0.4, 0.2] });
  // Bent exposed rusty rebar rods
  ruin.addPipe([[0.10, 1.28, 0.06], [0.18, 1.56, 0.12], [0.32, 1.68, 0.16]], 0.025, 5, M.rust);
  ruin.addPipe([[-0.10, 1.24, -0.06], [-0.14, 1.52, -0.14]], 0.025, 5, M.rust);

  // Cyberpunk glowing neon billboard on industrial steel post
  const billboard = new MeshBuilder();
  billboard.addBeveledBox(0, 0.12, 0, 0.72, 0.24, 0.72, 0.04, M.concrete);
  billboard.addCylinder(0, 1.05, 0, 0.09, 0.12, 1.75, 8, M.steel);
  billboard.addBeveledBox(0, 1.66, 0.04, 1.34, 0.92, 0.18, 0.04, M.gunmetal);
  billboard.addBox(0, 1.66, 0.13, 1.12, 0.72, 0.04, M.neonRed);
  billboard.addBox(-0.24, 1.78, 0.16, 0.44, 0.12, 0.03, M.cyanGlow);
  billboard.addBox(0.14, 1.54, 0.16, 0.64, 0.10, 0.03, M.amberGlow);

  // Industrial hazard cargo crate
  const crate = new MeshBuilder();
  crate.addBeveledBox(0, 0.36, 0, 0.92, 0.72, 0.74, 0.05, M.gunmetal);
  crate.addBeveledBox(0, 0.68, 0, 0.86, 0.12, 0.68, 0.03, {
    color: PALETTE.factions.ironbloom.secondary, specHatch: 0.55, emissive: 0.0, factionMask: 0.0,
  });
  crate.addBox(0, 0.36, 0, 0.96, 0.14, 0.76, M.steel);

  return {
    tree: makeModel('tree', { body: makePart(tree) }),
    ruin: makeModel('ruin', { body: makePart(ruin) }),
    billboard: makeModel('billboard', { body: makePart(billboard) }),
    crate: makeModel('crate', { body: makePart(crate) }),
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
      tech: buildTech(),
      turret: buildTurret(),
      obelisk: buildObelisk(),
    },
    units: {
      harvester: buildHarvester(),
      droid: buildEnforcerDroid(),
      purge: buildPurgeDroid(),
      scout: buildScout(),
      tank: buildTank(),
      siege: buildSiege(),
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
