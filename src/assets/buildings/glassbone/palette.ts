/**
 * Glassbone Collective — Material Palette & Faceted Stealth Tectonic Helpers.
 *
 * Authoritative visual references:
 *   - `docs/art-references/buildings/glassbone/01_style_anchor.png`
 *   - `docs/art-references/buildings/glassbone/02_yard_t1_t4.png`
 *   - `docs/art-references/buildings/glassbone/03_refinery_t1_t3.png`
 *   - `docs/art-references/buildings/glassbone/04_extractor_t1_t3.png`
 *   - `docs/art-references/buildings/glassbone/05_factory_and_bays.png`
 *   - `docs/art-references/buildings/glassbone/06_economy_storage.png`
 *   - `docs/art-references/buildings/glassbone/07_orbital_tech_wonder.png`
 *   - `docs/art-references/buildings/glassbone/08_walls_and_defenses.png`
 *
 * Visual DNA: Faceted F-117 stealth / refractive corporate obsidian arcology —
 * carbon obsidian (#1c212e), stealth slate (#384257), ceramic chrome-white (#d6e0ed),
 * vector blue (#2b9bf0 via M.faction1), optical gold (#f5c438 via M.faction2 & static trim),
 * holo-cyan (#2ef0ff), and ice-cyan (#adf5ff) levitating prisms & counter-rotating holo-rings.
 */

import { BLINK_MODE, MeshBuilder } from '../../../engine/meshBuilder.js';
import { hexToRgb } from '../../palette.js';
import type { MaterialDef, MaterialMap } from '../../models.js';
import { addBaseApron, addPipeRun, NATIVE_TILE_SIZE } from '../primitives.js';

export interface GlassbonePalette {
  /** Carbon obsidian primary stealth armor (#1c212e) */
  readonly obsidian: MaterialDef;
  /** Deeper obsidian void / inner structural core (#121620) */
  readonly obsidianDeep: MaterialDef;
  /** Matte stealth deck & recessed plinth (#242b3b) */
  readonly deckMatte: MaterialDef;
  /** Mid-tone stealth slate structural framing (#384257) */
  readonly stealthSlate: MaterialDef;
  /** Lighter chamfer / trim slate (#505f7a) */
  readonly slateTrim: MaterialDef;
  /** Cantilevered ceramic chrome-white architectural panels (#d6e0ed) */
  readonly chromeWhite: MaterialDef;
  /** Crisp specular white ceramic accent edge (#eef4fc) */
  readonly ceramicBright: MaterialDef;
  /** Refractive smoked glass aperture (#1b334a) */
  readonly opticGlass: MaterialDef;
  /** Primary holo-cyan emissive (#2ef0ff) */
  readonly holoCyan: MaterialDef;
  /** Bright ice-cyan focal prism core (#adf5ff) */
  readonly holoIce: MaterialDef;
  /** Subdued cyan floor guide strip / cleanroom strip (#1eb6cc) */
  readonly holoDim: MaterialDef;
  /** Blinking beacon / strobe cyan (#2ef0ff + BEACON_40CPM) */
  readonly holoBeacon: MaterialDef;
  /** Sequential rollout / runway strobe (#adf5ff + SEQUENTIAL_STROBE) */
  readonly holoStrobe: MaterialDef;
  /** Pipeline pulse emissive conduit (#2ef0ff + PIPELINE_PULSE) */
  readonly holoConduit: MaterialDef;
  /** Optical gold metallic trim / perimeter inlay (#f5c438) */
  readonly opticalGold: MaterialDef;
  /** Warm gold emissive ring / optic core (#ffda66) */
  readonly goldGlow: MaterialDef;
  /** Raw Vitrix emerald crystal glow */
  readonly vitrixGlow: MaterialDef;
  /** Refined cryo-alloy metallic billet (#94abc4) */
  readonly cryoAlloy: MaterialDef;
  /** Dynamic faction primary (Vector blue #2b9bf0 for Glassbone) */
  readonly faction1: MaterialDef;
  /** Dynamic faction matte primary */
  readonly faction1Matte: MaterialDef;
  /** Dynamic faction secondary (Optical gold #f5c438 for Glassbone) */
  readonly faction2: MaterialDef;
  /** Dark ink recess aperture */
  readonly recess: MaterialDef;
}

export function createGlassbonePalette(M: MaterialMap): GlassbonePalette {
  return {
    obsidian: {
      color: hexToRgb('#1c212e'),
      specHatch: 0.8,
      emissive: 0.0,
      factionMask: 0.0,
    },
    obsidianDeep: {
      color: hexToRgb('#121620'),
      specHatch: 0.72,
      emissive: 0.0,
      factionMask: 0.0,
    },
    deckMatte: {
      color: hexToRgb('#242b3b'),
      specHatch: 0.18,
      emissive: 0.0,
      factionMask: 0.0,
    },
    stealthSlate: {
      color: hexToRgb('#384257'),
      specHatch: 0.72,
      emissive: 0.0,
      factionMask: 0.0,
    },
    slateTrim: {
      color: hexToRgb('#505f7a'),
      specHatch: 0.68,
      emissive: 0.0,
      factionMask: 0.0,
    },
    chromeWhite: {
      color: hexToRgb('#d6e0ed'),
      specHatch: 0.62,
      emissive: 0.0,
      factionMask: 0.0,
    },
    ceramicBright: {
      color: hexToRgb('#eef4fc'),
      specHatch: 0.52,
      emissive: 0.0,
      factionMask: 0.0,
    },
    opticGlass: {
      color: hexToRgb('#1b334a'),
      specHatch: 0.88,
      emissive: 0.16,
      factionMask: 0.0,
    },
    holoCyan: {
      color: hexToRgb('#2ef0ff'),
      specHatch: 0.85,
      emissive: 1.48,
      factionMask: 0.0,
    },
    holoIce: {
      color: hexToRgb('#adf5ff'),
      specHatch: 0.9,
      emissive: 1.68,
      factionMask: 0.0,
    },
    holoDim: {
      color: hexToRgb('#1eb6cc'),
      specHatch: 0.75,
      emissive: 0.82,
      factionMask: 0.0,
    },
    holoBeacon: {
      color: hexToRgb('#2ef0ff'),
      specHatch: 0.85,
      emissive: 1.45,
      factionMask: 0.0,
      blinkMode: BLINK_MODE.BEACON_40CPM,
    },
    holoStrobe: {
      color: hexToRgb('#adf5ff'),
      specHatch: 0.88,
      emissive: 1.55,
      factionMask: 0.0,
      blinkMode: BLINK_MODE.SEQUENTIAL_STROBE,
    },
    holoConduit: {
      color: hexToRgb('#2ef0ff'),
      specHatch: 0.85,
      emissive: 1.25,
      factionMask: 0.0,
      blinkMode: BLINK_MODE.PIPELINE_PULSE,
    },
    opticalGold: {
      color: hexToRgb('#f5c438'),
      specHatch: 0.84,
      emissive: 0.06,
      factionMask: 0.0,
    },
    goldGlow: {
      color: hexToRgb('#ffda66'),
      specHatch: 0.78,
      emissive: 1.32,
      factionMask: 0.0,
    },
    vitrixGlow: M.greenGlow,
    cryoAlloy: {
      color: hexToRgb('#94abc4'),
      specHatch: 0.82,
      emissive: 0.0,
      factionMask: 0.0,
    },
    faction1: M.faction1,
    faction1Matte: M.faction1Matte,
    faction2: M.faction2,
    recess: M.recess,
  };
}

/**
 * Full-footprint Glassbone stealth plinth strictly inside `±(wTiles - 0.07)` x `±(hTiles - 0.07)`.
 * Matches the dark beveled slate plinth with gold inlay trim and luminous cyan cardinal edge notches
 * seen across `01_style_anchor.png` through `07_orbital_tech_wonder.png`.
 */
export function addGlassboneBase(
  mb: MeshBuilder,
  wTiles: number,
  hTiles: number,
  pal: GlassbonePalette,
  withEdgeNotches = true
): number {
  const y0 = addBaseApron(mb, wTiles, hTiles, pal.obsidian, pal.deckMatte, pal.opticalGold, 'stealth');
  if (withEdgeNotches && wTiles >= 2 && hTiles >= 2) {
    const hw = wTiles * NATIVE_TILE_SIZE * 0.5 - 0.14;
    const hd = hTiles * NATIVE_TILE_SIZE * 0.5 - 0.14;
    const notchLen = Math.min(0.72, Math.min(hw, hd) * 0.42);
    mb.addBox(0, y0 + 0.018, hd, notchLen, 0.04, 0.08, pal.holoCyan);
    mb.addBox(0, y0 + 0.018, -hd, notchLen, 0.04, 0.08, pal.holoCyan);
    mb.addBox(hw, y0 + 0.018, 0, 0.08, 0.04, notchLen, pal.holoCyan);
    mb.addBox(-hw, y0 + 0.018, 0, 0.08, 0.04, notchLen, pal.holoCyan);
  }
  return y0;
}

/**
 * Razor-angled cantilevered Glassbone ceramic/obsidian stealth fin with beveled edge,
 * outer faction trim spine, and optional inner luminous cyan slot.
 */
export function addStealthFin(
  mb: MeshBuilder,
  cx: number,
  baseY: number,
  cz: number,
  width: number,
  height: number,
  depth: number,
  leanRad: number,
  yawRad: number,
  primaryMat: MaterialDef,
  trimMat: MaterialDef,
  glowMat?: MaterialDef
): MeshBuilder {
  const sub = new MeshBuilder();
  sub.addBeveledBox(0, height * 0.46, 0, width, height * 0.92, depth, Math.min(0.05, width * 0.22), primaryMat);
  // Pointed stealth crest tip
  sub.addPrism(0, height * 0.98, 0, 4, width * 0.18, width * 0.62, height * 0.18, {
    ...primaryMat,
    aspectX: 1.0,
    aspectZ: Math.max(0.5, depth / Math.max(0.1, width)),
  });
  // Outer faction/gold trim strip
  sub.addBox(0, height * 0.46, -depth * 0.44, width * 0.52, height * 0.72, depth * 0.24, trimMat);
  if (glowMat) {
    sub.addBox(0, height * 0.48, depth * 0.48, width * 0.46, height * 0.64, 0.06, glowMat);
  }
  mb.merge(sub, cx, baseY, cz, leanRad, yawRad, 0);
  return mb;
}

/**
 * Radially arrayed inward-leaning stealth buttress fins around a central prism core.
 */
export function addFacetedButtressRing(
  mb: MeshBuilder,
  count: number,
  radius: number,
  baseY: number,
  height: number,
  w: number,
  d: number,
  leanRad: number,
  primaryMat: MaterialDef,
  trimMat: MaterialDef,
  glowMat?: MaterialDef,
  angleOffset = Math.PI * 0.25
): MeshBuilder {
  for (let i = 0; i < count; i++) {
    const a = angleOffset + (i / count) * Math.PI * 2;
    const x = Math.cos(a) * radius;
    const z = Math.sin(a) * radius;
    // Rotate so local +Z faces inward toward origin; positive leanRad tilts top inward
    const yaw = Math.atan2(-x, -z);
    addStealthFin(mb, x, baseY, z, w, height, d, leanRad, yaw, primaryMat, trimMat, glowMat);
  }
  return mb;
}

/**
 * Faceted double-ended levitating optical prism crystal (bipyramid) matching
 * `02_yard_t1_t4.png` (T4), `03_refinery_t1_t3.png` (T3), and `07_orbital_tech_wonder.png`.
 */
export function addLevCrystal(
  mb: MeshBuilder,
  cx: number,
  cy: number,
  cz: number,
  radius: number,
  height: number,
  sides: number,
  lowerMat: MaterialDef,
  upperMat: MaterialDef
): MeshBuilder {
  const halfH = height * 0.5;
  mb.addPrism(cx, cy - halfH * 0.48, cz, sides, radius, 0.01, halfH * 0.96, { ...lowerMat, capTop: false });
  mb.addPrism(cx, cy + halfH * 0.52, cz, sides, 0.01, radius, halfH * 1.04, { ...upperMat, capBottom: false });
  return mb;
}

/**
 * Smooth optical energy conduit arc with stealth slate collar clamps.
 */
export function addConduitArc(
  mb: MeshBuilder,
  x0: number,
  y0: number,
  z0: number,
  xm: number,
  ym: number,
  zm: number,
  x1: number,
  y1: number,
  z1: number,
  radius: number,
  pipeMat: MaterialDef,
  collarMat: MaterialDef
): MeshBuilder {
  return addPipeRun(
    mb,
    [
      [x0, y0, z0],
      [xm, ym, zm],
      [x1, y1, z1],
    ],
    radius,
    pipeMat,
    collarMat
  );
}

/**
 * Compact Glassbone unit silhouettes for active-work production bays (`workUnit`, `workDroid`, `workAir`).
 */
export function addGlassboneWorkCraft(
  mb: MeshBuilder,
  pal: GlassbonePalette,
  variant: 'tank' | 'droid' | 'vtol'
): MeshBuilder {
  if (variant === 'tank') {
    // Obsidian Wraith faceted hover-tank hull on cleanroom assembly jig
    mb.addBeveledBox(0, 0.24, 0, 1.38, 0.28, 1.76, 0.06, pal.obsidian);
    mb.addBeveledBox(0, 0.36, -0.06, 1.18, 0.16, 1.46, 0.05, pal.chromeWhite);
    mb.addBox(0, 0.12, 0, 1.46, 0.06, 1.54, pal.holoCyan);
    for (const sx of [-0.62, 0.62]) {
      mb.addBeveledBox(sx, 0.32, 0.04, 0.24, 0.22, 1.62, 0.04, pal.faction1);
    }
    // Faceted stealth turret + twin rail barrel
    mb.addPrism(0, 0.56, -0.1, 6, 0.32, 0.48, 0.26, pal.obsidian);
    mb.addBox(0, 0.62, 0.42, 0.14, 0.1, 0.84, pal.chromeWhite);
    mb.addBox(0, 0.66, 0.48, 0.06, 0.04, 0.72, pal.holoCyan);
    return mb;
  }

  if (variant === 'droid') {
    // Shard Skimmer / Vector Tripod angular stealth frame
    mb.addBeveledBox(0, 0.16, 0, 0.58, 0.14, 0.64, 0.03, pal.stealthSlate);
    for (const sx of [-0.2, 0.2]) {
      mb.addBox(sx, 0.46, 0, 0.14, 0.52, 0.16, pal.obsidian);
    }
    mb.addPrism(0, 0.88, 0, 4, 0.22, 0.38, 0.44, pal.chromeWhite);
    mb.addBox(0, 0.94, 0.2, 0.24, 0.1, 0.08, pal.holoCyan);
    for (const sx of [-0.34, 0.34]) {
      mb.addBox(sx, 0.86, 0.14, 0.12, 0.16, 0.46, pal.faction1);
    }
    return mb;
  }

  // Mirage Wing-VTOL razor-delta stealth aircraft
  mb.addPrism(0, 0.26, 0.08, 3, 0.32, 0.76, 0.24, { ...pal.obsidian, aspectX: 1.15, aspectZ: 1.55 });
  mb.addBeveledBox(0, 0.24, -0.08, 2.15, 0.1, 0.88, 0.04, pal.chromeWhite);
  mb.addBox(0, 0.34, 0.12, 0.36, 0.16, 0.72, pal.opticGlass);
  mb.addBox(0, 0.36, 0.44, 0.22, 0.08, 0.14, pal.holoCyan);
  for (const sx of [-0.72, 0.72]) {
    mb.addBox(sx, 0.28, -0.22, 0.46, 0.06, 0.54, pal.faction1);
    mb.addCylinder(sx * 0.88, 0.2, -0.46, 0.14, 0.12, 0.24, 6, { ...pal.holoCyan, axis: 'z' });
  }
  return mb;
}
