/**
 * Procedural 3D Faction Battlefield Prop Models (Moebius / Ligne-Claire style).
 * Matched to the MALFUTURE Faction Battlefield Props concept sheet:
 *  - `ironbloom_slag_anchor`: riveted steel slag grate pit + twin hydraulic anchor clamps + exhaust pipes
 *  - `glassbone_mirror_prism`: stepped obsidian pedestal + faceted pyramid pylon + floating cyan prism & gold halo
 *  - `chitin_morph_cocoon`: ribbed violet-purple arched chrysalis + acid-green Vitrix fissure veins + tendril roots
 *  - `aurelia_aegis_pod`: hex ceramic pedestal + white ceramic & executive-gold faceted emitter + cyan lenses
 *  - `rustborn_scrap_crate`: riveted rust-orange salvage cube + gussets + hazard plate + perforated cannon + beacon
 */

import { BLINK_MODE } from '../engine/meshBuilder.js';
import { hexToRgb } from './palette.js';
import type { CpuMesh, MaterialDef, ModelDef, ModelFactoryHelpers, ModelMap } from './models.js';

export const FACTION_PROP_MODEL_IDS = [
  'ironbloom_slag_anchor',
  'glassbone_mirror_prism',
  'chitin_morph_cocoon',
  'aurelia_aegis_pod',
  'rustborn_scrap_crate',
] as const;

export type FactionPropModelId = (typeof FACTION_PROP_MODEL_IDS)[number];

const FP_MAT = {
  // Ironbloom industrial steel, rust & molten slag
  steelPlate: { color: hexToRgb('#747f89'), specHatch: 0.72, emissive: 0.0, factionMask: 0.0 } as MaterialDef,
  steelDark: { color: hexToRgb('#49525b'), specHatch: 0.78, emissive: 0.0, factionMask: 0.0 } as MaterialDef,
  steelTrim: { color: hexToRgb('#9aa5af'), specHatch: 0.82, emissive: 0.0, factionMask: 0.0 } as MaterialDef,
  rustPatch: { color: hexToRgb('#9e522b'), specHatch: 0.35, emissive: 0.0, factionMask: 0.0 } as MaterialDef,
  moltenCore: { color: hexToRgb('#ff9b24'), specHatch: 0.3, emissive: 1.45, factionMask: 0.0 } as MaterialDef,
  moltenHot: { color: hexToRgb('#ffe066'), specHatch: 0.25, emissive: 1.65, factionMask: 0.0 } as MaterialDef,
  // Glassbone obsidian, cyan crystal & gold halo
  obsidianDark: { color: hexToRgb('#1a2230'), specHatch: 0.9, emissive: 0.0, factionMask: 0.0 } as MaterialDef,
  obsidianMid: { color: hexToRgb('#2d3a4e'), specHatch: 0.88, emissive: 0.0, factionMask: 0.0 } as MaterialDef,
  obsidianEdge: { color: hexToRgb('#465874'), specHatch: 0.92, emissive: 0.0, factionMask: 0.0 } as MaterialDef,
  prismCore: { color: hexToRgb('#8af6ff'), specHatch: 0.95, emissive: 1.45, factionMask: 0.0 } as MaterialDef,
  prismConduit: { color: hexToRgb('#2be8ff'), specHatch: 0.85, emissive: 1.5, factionMask: 0.0 } as MaterialDef,
  haloGold: { color: hexToRgb('#e2b84b'), specHatch: 0.9, emissive: 0.22, factionMask: 0.0 } as MaterialDef,
  // Chitin violet carapace & acid-green Vitrix veins
  chitinShell: { color: hexToRgb('#8c56b3'), specHatch: 0.42, emissive: 0.0, factionMask: 0.0 } as MaterialDef,
  chitinRidge: { color: hexToRgb('#a872cc'), specHatch: 0.48, emissive: 0.0, factionMask: 0.0 } as MaterialDef,
  chitinDeep: { color: hexToRgb('#542d73'), specHatch: 0.32, emissive: 0.0, factionMask: 0.0 } as MaterialDef,
  vitrixAcid: { color: hexToRgb('#7aff2e'), specHatch: 0.7, emissive: 1.4, factionMask: 0.0 } as MaterialDef,
  vitrixGlow: { color: hexToRgb('#c5ff66'), specHatch: 0.65, emissive: 1.55, factionMask: 0.0 } as MaterialDef,
  // Aurelia white ceramic, executive gold & cyan lens
  ceramicWhite: { color: hexToRgb('#edf3f8'), specHatch: 0.42, emissive: 0.0, factionMask: 0.0 } as MaterialDef,
  ceramicShadow: { color: hexToRgb('#c8d5e2'), specHatch: 0.36, emissive: 0.0, factionMask: 0.0 } as MaterialDef,
  execGold: { color: hexToRgb('#e6be58'), specHatch: 0.88, emissive: 0.14, factionMask: 0.0 } as MaterialDef,
  aegisCyan: { color: hexToRgb('#4cf5ff'), specHatch: 0.85, emissive: 1.5, factionMask: 0.0 } as MaterialDef,
  // Rustborn salvage orange steel, iron gussets, hazard stripes & beacon
  salvageOrange: { color: hexToRgb('#c45f2c'), specHatch: 0.38, emissive: 0.0, factionMask: 0.0 } as MaterialDef,
  salvageDark: { color: hexToRgb('#94401a'), specHatch: 0.32, emissive: 0.0, factionMask: 0.0 } as MaterialDef,
  scrapPatch: { color: hexToRgb('#7b838b'), specHatch: 0.58, emissive: 0.0, factionMask: 0.0 } as MaterialDef,
  ironGusset: { color: hexToRgb('#474c52'), specHatch: 0.68, emissive: 0.0, factionMask: 0.0 } as MaterialDef,
  hazardYellow: { color: hexToRgb('#f0be28'), specHatch: 0.25, emissive: 0.06, factionMask: 0.0 } as MaterialDef,
  hazardBlack: { color: hexToRgb('#1b1f25'), specHatch: 0.2, emissive: 0.0, factionMask: 0.0 } as MaterialDef,
  beaconAmberRed: {
    color: hexToRgb('#ff5b24'),
    specHatch: 0.55,
    emissive: 1.55,
    factionMask: 0.0,
    blinkMode: BLINK_MODE.BEACON_40CPM,
  } as MaterialDef,
  wireDark: { color: hexToRgb('#2a2e34'), specHatch: 0.3, emissive: 0.0, factionMask: 0.0 } as MaterialDef,
};

function addRivetRow(
  mb: InstanceType<ModelFactoryHelpers['MeshBuilder']>,
  x0: number,
  y: number,
  z0: number,
  x1: number,
  z1: number,
  count: number,
  size: number,
  mat: MaterialDef
): void {
  for (let i = 0; i < count; i++) {
    const t = count > 1 ? i / (count - 1) : 0.5;
    mb.addBox(x0 + (x1 - x0) * t, y, z0 + (z1 - z0) * t, size, size * 0.65, size, mat);
  }
}

function buildIronbloomSlagAnchor(helpers: ModelFactoryHelpers): ModelDef<CpuMesh> {
  const { MeshBuilder, M, makePart, makeModel } = helpers;
  const mb = new MeshBuilder();

  // Heavy beveled base plinth & flanged corner anchor lugs
  mb.addBeveledBox(0, 0.08, 0, 1.88, 0.16, 1.78, 0.04, FP_MAT.steelDark);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      mb.addBeveledBox(sx * 0.9, 0.1, sz * 0.84, 0.28, 0.18, 0.26, 0.03, FP_MAT.steelPlate);
      mb.addCylinder(sx * 0.94, 0.2, sz * 0.88, 0.045, 0.05, 0.06, 6, FP_MAT.steelTrim);
    }
  }

  // Perimeter steel frame walls forming a deep recessed furnace pit
  mb.addBeveledBox(0, 0.28, 0.68, 1.66, 0.3, 0.34, 0.04, FP_MAT.steelPlate);
  mb.addBeveledBox(0, 0.28, -0.66, 1.66, 0.3, 0.36, 0.04, FP_MAT.steelPlate);
  mb.addBeveledBox(-0.68, 0.28, 0.01, 0.34, 0.3, 1.06, 0.04, FP_MAT.steelPlate);
  mb.addBeveledBox(0.68, 0.28, 0.01, 0.34, 0.3, 1.06, 0.04, FP_MAT.steelPlate);

  // Weathering rust accent plates & top deck rivets
  mb.addBox(-0.34, 0.435, 0.68, 0.44, 0.025, 0.24, FP_MAT.rustPatch);
  mb.addBox(0.68, 0.435, 0.24, 0.24, 0.025, 0.42, FP_MAT.rustPatch);
  addRivetRow(mb, -0.72, 0.445, 0.78, 0.72, 0.78, 6, 0.045, FP_MAT.steelTrim);
  addRivetRow(mb, -0.72, 0.445, -0.76, 0.72, -0.76, 6, 0.045, FP_MAT.steelTrim);
  addRivetRow(mb, -0.78, 0.445, -0.52, -0.78, 0.52, 5, 0.045, FP_MAT.steelTrim);
  addRivetRow(mb, 0.78, 0.445, -0.52, 0.78, 0.52, 5, 0.045, FP_MAT.steelTrim);

  // Front-right armored louver vent with warm molten glow
  mb.addBeveledBox(0.42, 0.24, 0.87, 0.48, 0.22, 0.08, 0.02, FP_MAT.steelDark);
  mb.addBox(0.42, 0.23, 0.89, 0.36, 0.12, 0.03, FP_MAT.moltenCore);
  for (let i = -2; i <= 2; i++) {
    mb.addBox(0.42 + i * 0.075, 0.23, 0.915, 0.022, 0.14, 0.035, FP_MAT.steelDark);
  }

  // Recessed molten orange-gold slag pit + glowing core + parallel furnace grate bars
  mb.addBox(0, 0.18, 0.01, 1.04, 0.06, 1.0, FP_MAT.moltenCore);
  mb.addBox(0, 0.22, 0.01, 0.86, 0.04, 0.84, FP_MAT.moltenHot);
  for (let i = -3; i <= 3; i++) {
    const gz = 0.01 + i * 0.13;
    mb.addBox(0, 0.285, gz, 1.02, 0.055, 0.046, FP_MAT.steelDark);
    mb.addBox(0, 0.315, gz, 0.96, 0.018, 0.024, FP_MAT.moltenCore);
  }
  mb.addBox(0, 0.265, 0.01, 0.06, 0.045, 0.98, FP_MAT.steelDark);

  // Twin articulated hydraulic anchor clamps rising along the rear corners
  for (const sx of [-1, 1]) {
    const cx = sx * 0.58;
    // Lower base clevis & pivot drum
    mb.addBeveledBox(cx, 0.5, -0.56, 0.38, 0.24, 0.36, 0.03, FP_MAT.steelDark);
    mb.addCylinder(cx, 0.52, -0.54, 0.11, 0.11, 0.42, 8, { ...FP_MAT.steelTrim, axis: 'x' });

    // Lower angled heavy steel yoke arms (twin side cheek plates)
    for (const dx of [-0.14, 0.14]) {
      mb.addBeveledBox(cx + dx, 0.92, -0.44, 0.09, 0.78, 0.22, 0.02, FP_MAT.steelPlate);
    }
    mb.addBox(cx, 0.88, -0.52, 0.22, 0.44, 0.1, FP_MAT.rustPatch);

    // Parallel hydraulic piston actuator in front of arm
    mb.addCylinder(cx, 0.76, -0.26, 0.085, 0.095, 0.46, 8, { ...FP_MAT.rustPatch, rot: [0.34, 0, 0] });
    mb.addCylinder(cx, 1.02, -0.17, 0.05, 0.05, 0.42, 8, { ...FP_MAT.steelTrim, rot: [0.34, 0, 0] });

    // Upper articulated knuckle joint & forward clamp jaw
    mb.addBeveledBox(cx, 1.32, -0.3, 0.36, 0.26, 0.44, 0.04, FP_MAT.steelPlate);
    mb.addCylinder(cx, 1.34, -0.38, 0.1, 0.1, 0.42, 8, { ...FP_MAT.steelDark, axis: 'x' });
    mb.addBeveledBox(cx, 1.18, -0.08, 0.28, 0.22, 0.24, 0.03, FP_MAT.steelDark);
    mb.addBox(cx, 1.28, -0.02, 0.24, 0.07, 0.18, FP_MAT.rustPatch);
  }

  // Dual curved steel exhaust pipes emerging on the rear-left side
  mb.addPipe(
    [
      [-0.78, 0.36, -0.42],
      [-0.98, 0.44, -0.44],
      [-1.02, 0.72, -0.46],
    ],
    0.055,
    8,
    FP_MAT.steelDark
  );
  mb.addPipe(
    [
      [-0.78, 0.34, -0.22],
      [-0.95, 0.42, -0.24],
      [-0.99, 0.64, -0.25],
    ],
    0.048,
    8,
    FP_MAT.steelPlate
  );
  mb.addCylinder(-1.02, 0.74, -0.46, 0.07, 0.06, 0.06, 8, M.recess);
  mb.addCylinder(-0.99, 0.66, -0.25, 0.062, 0.052, 0.06, 8, M.recess);

  return makeModel(
    'ironbloom_slag_anchor',
    {
      body: makePart(mb),
    },
    { radius: 1.35 }
  );
}

function buildGlassboneMirrorPrism(helpers: ModelFactoryHelpers): ModelDef<CpuMesh> {
  const { MeshBuilder, makePart, makeModel } = helpers;
  const body = new MeshBuilder();

  // Stepped dark obsidian chamfered octagonal pedestal base
  body.addPrism(0, 0.09, 0, 8, 0.86, 0.78, 0.18, FP_MAT.obsidianDark);
  body.addPrism(0, 0.24, 0, 8, 0.72, 0.66, 0.14, FP_MAT.obsidianMid);

  // Glowing cyan conduit strips radiating along the 4 diagonal pedestal ribs
  for (let i = 0; i < 4; i++) {
    const ang = (i * Math.PI) / 2 + Math.PI / 4;
    const dx = Math.cos(ang);
    const dz = Math.sin(ang);
    body.addBox(dx * 0.74, 0.07, dz * 0.74, 0.065, 0.05, 0.34, {
      ...FP_MAT.prismConduit,
      rot: [0, -ang + Math.PI / 2, 0],
    });
    body.addBox(dx * 0.62, 0.22, dz * 0.62, 0.055, 0.22, 0.08, { ...FP_MAT.prismConduit, rot: [0, -ang, 0] });
  }

  // Faceted dark obsidian tapered pyramid pylon (layered faceted polyhedron silhouette)
  body.addPrism(0, 0.56, 0, 4, 0.66, 0.58, 0.5, { ...FP_MAT.obsidianMid, angleOffset: Math.PI / 4 });
  body.addPrism(0, 0.54, 0, 4, 0.62, 0.54, 0.46, { ...FP_MAT.obsidianDark, angleOffset: 0 });
  body.addPrism(0, 1.06, 0, 4, 0.58, 0.42, 0.56, { ...FP_MAT.obsidianDark, angleOffset: Math.PI / 4 });
  body.addPrism(0, 1.06, 0, 8, 0.54, 0.38, 0.52, FP_MAT.obsidianEdge);
  body.addPrism(0, 1.48, 0, 4, 0.42, 0.3, 0.3, { ...FP_MAT.obsidianMid, angleOffset: Math.PI / 4 });

  // Four vertical glowing cyan conduit ribs climbing the pylon edges
  for (let i = 0; i < 4; i++) {
    const ang = (i * Math.PI) / 2 + Math.PI / 4;
    const cx = Math.cos(ang);
    const cz = Math.sin(ang);
    body.addPipe(
      [
        [cx * 0.58, 0.28, cz * 0.58],
        [cx * 0.52, 0.8, cz * 0.52],
        [cx * 0.36, 1.56, cz * 0.36],
        [cx * 0.14, 1.65, cz * 0.14],
      ],
      0.032,
      6,
      FP_MAT.prismConduit
    );
  }

  // Top glowing cyan emitter aperture socket
  body.addPrism(0, 1.64, 0, 4, 0.28, 0.24, 0.06, { ...FP_MAT.obsidianDark, angleOffset: Math.PI / 4 });
  body.addPrism(0, 1.68, 0, 4, 0.19, 0.16, 0.04, { ...FP_MAT.prismCore, angleOffset: Math.PI / 4 });

  // Floating vertically elongated cyan octahedral crystal prism + sleek executive-gold orbital halo
  const crystalY = 2.26;
  // Upper & lower octahedral crystal pyramids
  body.addCone(0, crystalY + 0.22, 0, 0.22, 0.46, 4, { ...FP_MAT.prismCore, angleOffset: Math.PI / 4 });
  body.addPrism(0, crystalY - 0.16, 0, 4, 0.015, 0.22, 0.34, { ...FP_MAT.prismConduit, angleOffset: Math.PI / 4 });
  body.addPrism(0, crystalY + 0.02, 0, 4, 0.23, 0.23, 0.06, { ...FP_MAT.prismCore, angleOffset: Math.PI / 4 });

  // Floating gold orbital halo ring (16-sided closed ring encircling the floating prism)
  const haloR = 0.44;
  const haloSegs = 16;
  const haloPts: Array<[number, number, number]> = [];
  for (let i = 0; i <= haloSegs; i++) {
    const a = (i / haloSegs) * Math.PI * 2;
    haloPts.push([Math.cos(a) * haloR, crystalY - 0.02, Math.sin(a) * haloR]);
  }
  body.addPipe(haloPts, 0.042, 6, FP_MAT.haloGold);

  // Thin glowing cyan inner orbital trace ring
  const innerR = 0.32;
  const innerPts: Array<[number, number, number]> = [];
  for (let i = 0; i <= haloSegs; i++) {
    const a = (i / haloSegs) * Math.PI * 2;
    innerPts.push([Math.cos(a) * innerR, crystalY - 0.02, Math.sin(a) * innerR]);
  }
  body.addPipe(innerPts, 0.014, 5, FP_MAT.prismConduit);

  return makeModel(
    'glassbone_mirror_prism',
    {
      body: makePart(body),
    },
    { radius: 1.15 }
  );
}

function buildChitinMorphCocoon(helpers: ModelFactoryHelpers): ModelDef<CpuMesh> {
  const { MeshBuilder, makePart, makeModel } = helpers;
  const mb = new MeshBuilder();

  // Base pulsing Vitrix fleshy under-core
  mb.addPrism(0, 0.24, 0, 8, 0.62, 0.56, 0.36, { ...FP_MAT.chitinDeep, aspectX: 0.92, aspectZ: 1.25 });
  mb.addBox(0, 0.44, 0, 1.02, 0.14, 1.38, FP_MAT.vitrixAcid);

  // 7 arched overlapping violet-purple ribbed chitin carapace plates tapering front-to-back
  const segSpecs: ReadonlyArray<{ z: number; y: number; w: number; h: number; d: number; tilt: number }> = [
    { z: 0.72, y: 0.42, w: 0.64, h: 0.52, d: 0.34, tilt: 0.36 },
    { z: 0.48, y: 0.62, w: 0.92, h: 0.66, d: 0.32, tilt: 0.22 },
    { z: 0.22, y: 0.78, w: 1.12, h: 0.76, d: 0.32, tilt: 0.1 },
    { z: -0.04, y: 0.84, w: 1.18, h: 0.8, d: 0.32, tilt: -0.02 },
    { z: -0.3, y: 0.8, w: 1.12, h: 0.74, d: 0.32, tilt: -0.14 },
    { z: -0.56, y: 0.68, w: 0.96, h: 0.64, d: 0.32, tilt: -0.26 },
    { z: -0.8, y: 0.5, w: 0.74, h: 0.5, d: 0.3, tilt: -0.38 },
  ];

  for (let i = 0; i < segSpecs.length; i++) {
    const s = segSpecs[i];
    // Main vaulted plate
    mb.addBeveledBox(0, s.y, s.z, s.w, s.h, s.d, 0.08, { ...FP_MAT.chitinShell, rot: [s.tilt, 0, 0] });
    // Raised dorsal chitin ridge crest
    mb.addBeveledBox(0, s.y + s.h * 0.44, s.z, s.w * 0.56, 0.14, s.d * 0.72, 0.04, {
      ...FP_MAT.chitinRidge,
      rot: [s.tilt, 0, 0],
    });
    // Lower skirt overlap in deep violet
    mb.addBeveledBox(0, s.y - s.h * 0.3, s.z, s.w * 1.06, 0.18, s.d * 0.84, 0.04, {
      ...FP_MAT.chitinDeep,
      rot: [s.tilt, 0, 0],
    });

    // Acid-green pulsing Vitrix fissure veins between ribs & lateral flanks
    if (i < segSpecs.length - 1) {
      const next = segSpecs[i + 1];
      const mz = (s.z + next.z) * 0.5;
      const my = (s.y + next.y) * 0.5;
      const mw = (s.w + next.w) * 0.51;
      for (const sx of [-1, 1]) {
        mb.addPipe(
          [
            [sx * (mw * 0.52), my - 0.12, mz],
            [sx * (mw * 0.56), my + 0.14, mz],
            [sx * (mw * 0.36), my + 0.34, mz],
          ],
          0.032,
          5,
          FP_MAT.vitrixAcid
        );
      }
    }

    // Glowing acid-green spore pustules along alternating dorsal plates
    if (i >= 1 && i <= 5) {
      const side = i % 2 === 0 ? 1 : -1;
      mb.addPrism(side * (s.w * 0.24), s.y + s.h * 0.46, s.z, 6, 0.055, 0.035, 0.06, FP_MAT.vitrixGlow);
      mb.addPrism(-side * (s.w * 0.34), s.y + s.h * 0.24, s.z + 0.04, 6, 0.042, 0.025, 0.05, FP_MAT.vitrixAcid);
    }
  }

  // Lateral glowing Vitrix fissure seam running along both sides of the cocoon
  for (const sx of [-1, 1]) {
    mb.addPipe(
      [
        [sx * 0.36, 0.36, 0.72],
        [sx * 0.56, 0.48, 0.32],
        [sx * 0.62, 0.52, -0.08],
        [sx * 0.56, 0.46, -0.46],
        [sx * 0.38, 0.34, -0.8],
      ],
      0.042,
      6,
      FP_MAT.vitrixGlow
    );
  }

  // Twin glowing acid-green anterior ocular nodules on front carapace face
  for (const sx of [-1, 1]) {
    mb.addPrism(sx * 0.18, 0.38, 0.89, 6, 0.075, 0.05, 0.08, { ...FP_MAT.vitrixGlow, rot: [Math.PI / 2, 0, 0] });
  }

  // Articulated violet tendril root legs gripping outward along both flanks + front mandibles
  const legZ = [0.58, 0.26, -0.06, -0.38, -0.68];
  for (const sx of [-1, 1]) {
    for (let i = 0; i < legZ.length; i++) {
      const lz = legZ[i];
      const spread = 0.78 + (i === 2 ? 0.18 : i === 1 || i === 3 ? 0.12 : 0.02);
      mb.addPipe(
        [
          [sx * 0.46, 0.3, lz],
          [sx * (spread * 0.78), 0.22, lz + 0.06],
          [sx * spread, 0.04, lz + 0.14],
        ],
        0.048,
        6,
        FP_MAT.chitinDeep
      );
      mb.addBox(sx * (spread * 0.78), 0.22, lz + 0.06, 0.07, 0.05, 0.07, FP_MAT.vitrixAcid);
    }
    // Front curved tendril feelers
    mb.addPipe(
      [
        [sx * 0.2, 0.24, 0.84],
        [sx * 0.32, 0.14, 1.06],
        [sx * 0.48, 0.03, 1.18],
      ],
      0.038,
      6,
      FP_MAT.chitinShell
    );
  }

  return makeModel(
    'chitin_morph_cocoon',
    {
      body: makePart(mb),
    },
    { radius: 1.35 }
  );
}

function buildAureliaAegisPod(helpers: ModelFactoryHelpers): ModelDef<CpuMesh> {
  const { MeshBuilder, makePart, makeModel } = helpers;
  const mb = new MeshBuilder();

  // Crisp stepped hexagonal white ceramic pedestal base with cyan trim seam
  mb.addPrism(0, 0.07, 0, 6, 0.78, 0.72, 0.14, FP_MAT.ceramicShadow);
  mb.addPrism(0, 0.17, 0, 6, 0.66, 0.62, 0.07, FP_MAT.aegisCyan);
  mb.addPrism(0, 0.24, 0, 6, 0.62, 0.56, 0.1, FP_MAT.ceramicWhite);

  // Executive-gold collar ring & tapered neck supporting the dodecahedral emitter core
  mb.addPrism(0, 0.34, 0, 6, 0.4, 0.34, 0.1, FP_MAT.ceramicShadow);
  mb.addPrism(0, 0.42, 0, 6, 0.36, 0.38, 0.06, FP_MAT.execGold);

  // Sleek white ceramic & executive-gold dodecahedral emitter core (lower, equatorial, upper)
  const coreY = 1.02;
  mb.addPrism(0, coreY - 0.34, 0, 6, 0.38, 0.62, 0.34, FP_MAT.ceramicShadow);
  mb.addPrism(0, coreY, 0, 6, 0.66, 0.66, 0.34, FP_MAT.ceramicWhite);
  mb.addPrism(0, coreY + 0.34, 0, 6, 0.62, 0.38, 0.34, FP_MAT.ceramicWhite);

  // Executive-gold structural trim rings & 6 vertical/angled gold frame ribs
  mb.addPrism(0, coreY - 0.18, 0, 6, 0.68, 0.68, 0.055, FP_MAT.execGold);
  mb.addPrism(0, coreY + 0.18, 0, 6, 0.68, 0.68, 0.055, FP_MAT.execGold);
  mb.addPrism(0, coreY + 0.52, 0, 6, 0.4, 0.36, 0.055, FP_MAT.execGold);

  for (let i = 0; i < 6; i++) {
    const cornerAng = (i * Math.PI) / 3;
    const faceAng = cornerAng + Math.PI / 6;
    // Vertical/angled gold rib along each polyhedral edge
    const rx = Math.cos(cornerAng);
    const rz = Math.sin(cornerAng);
    mb.addPipe(
      [
        [rx * 0.38, coreY - 0.5, rz * 0.38],
        [rx * 0.67, coreY - 0.16, rz * 0.67],
        [rx * 0.67, coreY + 0.16, rz * 0.67],
        [rx * 0.38, coreY + 0.51, rz * 0.38],
      ],
      0.032,
      6,
      FP_MAT.execGold
    );

    // Glowing cyan facet lenses inset into equatorial & upper beveled faces
    const fx = Math.cos(faceAng);
    const fz = Math.sin(faceAng);
    mb.addBeveledBox(fx * 0.59, coreY, fz * 0.59, 0.24, 0.16, 0.07, 0.02, {
      ...FP_MAT.aegisCyan,
      rot: [0, -faceAng + Math.PI / 2, 0],
    });
    mb.addBox(fx * 0.46, coreY + 0.32, fz * 0.46, 0.18, 0.11, 0.06, {
      ...FP_MAT.aegisCyan,
      rot: [0.58, -faceAng + Math.PI / 2, 0],
    });
  }

  // Top hexagonal recessed glowing cyan crown emitter lens
  mb.addPrism(0, coreY + 0.555, 0, 6, 0.27, 0.25, 0.04, FP_MAT.aegisCyan);

  return makeModel(
    'aurelia_aegis_pod',
    {
      body: makePart(mb),
    },
    { radius: 1.1 }
  );
}

function buildRustbornScrapCrate(helpers: ModelFactoryHelpers): ModelDef<CpuMesh> {
  const { MeshBuilder, M, makePart, makeModel } = helpers;
  const mb = new MeshBuilder();

  // 4 heavy riveted dark steel flanged corner foot brackets
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      mb.addBeveledBox(sx * 0.52, 0.07, sz * 0.52, 0.28, 0.14, 0.28, 0.02, FP_MAT.ironGusset);
      mb.addBox(sx * 0.6, 0.16, sz * 0.6, 0.06, 0.05, 0.06, FP_MAT.steelTrim);
    }
  }

  // Main riveted rust-orange steel salvage cube
  mb.addBeveledBox(0, 0.64, 0, 1.14, 1.06, 1.14, 0.04, FP_MAT.salvageOrange);
  // Darker rust inset seam bands & bolted steel scrap repair patches
  mb.addBox(0, 0.64, 0.575, 0.54, 0.48, 0.03, FP_MAT.salvageDark);
  mb.addBox(-0.22, 0.86, 0.58, 0.38, 0.22, 0.03, FP_MAT.scrapPatch);
  mb.addBox(0.575, 0.48, 0.12, 0.03, 0.46, 0.52, FP_MAT.salvageDark);
  mb.addBox(-0.18, 1.18, -0.14, 0.46, 0.03, 0.42, FP_MAT.scrapPatch);
  mb.addBox(0.24, 1.18, 0.16, 0.34, 0.03, 0.3, FP_MAT.salvageDark);

  // 8 heavy iron corner gusset plates with protruding bolt rivets
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      for (const cy of [0.22, 1.06]) {
        mb.addBeveledBox(sx * 0.5, cy, sz * 0.5, 0.24, 0.24, 0.24, 0.02, FP_MAT.ironGusset);
        mb.addBox(sx * 0.625, cy, sz * 0.46, 0.03, 0.045, 0.045, FP_MAT.steelTrim);
        mb.addBox(sx * 0.46, cy, sz * 0.625, 0.045, 0.045, 0.03, FP_MAT.steelTrim);
      }
    }
  }

  // Prominent hazard yellow-black stripe warning plate on the top-front-right edge
  mb.addBeveledBox(0.26, 1.195, 0.42, 0.44, 0.045, 0.26, 0.01, FP_MAT.hazardYellow);
  for (let i = -2; i <= 2; i++) {
    mb.addBox(0.26 + i * 0.08, 1.222, 0.42, 0.036, 0.015, 0.25, {
      ...FP_MAT.hazardBlack,
      rot: [0, 0.52, 0],
    });
  }

  // Protruding perforated dark steel autocannon barrel on the front-left face (+z)
  mb.addBeveledBox(-0.16, 0.58, 0.6, 0.38, 0.38, 0.1, 0.02, FP_MAT.ironGusset);
  mb.addCylinder(-0.16, 0.58, 0.68, 0.14, 0.15, 0.12, 10, { ...FP_MAT.steelDark, axis: 'z' });
  mb.addCylinder(-0.16, 0.58, 0.98, 0.095, 0.105, 0.56, 10, { ...FP_MAT.ironGusset, axis: 'z' });
  // Perforated cooling-sleeve grooves & recessed dark muzzle bore
  for (let i = 0; i < 4; i++) {
    const bz = 0.78 + i * 0.11;
    mb.addBox(-0.16, 0.675, bz, 0.042, 0.028, 0.05, M.recess);
    mb.addBox(-0.255, 0.58, bz, 0.028, 0.042, 0.05, M.recess);
    mb.addBox(-0.065, 0.58, bz, 0.028, 0.042, 0.05, M.recess);
  }
  mb.addCylinder(-0.16, 0.58, 1.26, 0.072, 0.072, 0.04, 10, { ...M.recess, axis: 'z' });

  // Side electrical wire junction box on the +x flank with dangling looped cables
  mb.addBeveledBox(0.61, 0.64, 0.24, 0.12, 0.28, 0.2, 0.02, FP_MAT.scrapPatch);
  mb.addBox(0.675, 0.68, 0.24, 0.02, 0.08, 0.1, FP_MAT.ironGusset);
  mb.addPipe(
    [
      [0.62, 0.52, 0.28],
      [0.68, 0.36, 0.22],
      [0.64, 0.26, 0.04],
      [0.58, 0.32, -0.18],
    ],
    0.022,
    6,
    FP_MAT.wireDark
  );
  mb.addPipe(
    [
      [0.62, 0.78, 0.22],
      [0.68, 0.94, 0.18],
      [0.58, 1.12, 0.12],
    ],
    0.02,
    6,
    FP_MAT.wireDark
  );

  // Top-left steel lifting handle U-loop
  mb.addPipe(
    [
      [-0.36, 1.18, 0.18],
      [-0.36, 1.3, 0.18],
      [-0.36, 1.3, -0.04],
      [-0.36, 1.18, -0.04],
    ],
    0.028,
    6,
    FP_MAT.ironGusset
  );

  // Glowing red-amber dome top beacon in a protective collar on the top-right corner
  mb.addCylinder(0.32, 1.22, -0.26, 0.13, 0.15, 0.09, 10, FP_MAT.ironGusset);
  mb.addCylinder(0.32, 1.33, -0.26, 0.085, 0.11, 0.16, 10, FP_MAT.beaconAmberRed);
  mb.addCone(0.32, 1.44, -0.26, 0.085, 0.07, 10, FP_MAT.beaconAmberRed);

  return makeModel(
    'rustborn_scrap_crate',
    {
      body: makePart(mb),
    },
    { radius: 1.05 }
  );
}

export function buildFactionPropModels(helpers: ModelFactoryHelpers): ModelMap<CpuMesh> {
  return {
    ironbloom_slag_anchor: buildIronbloomSlagAnchor(helpers),
    glassbone_mirror_prism: buildGlassboneMirrorPrism(helpers),
    chitin_morph_cocoon: buildChitinMorphCocoon(helpers),
    aurelia_aegis_pod: buildAureliaAegisPod(helpers),
    rustborn_scrap_crate: buildRustbornScrapCrate(helpers),
  };
}
