/**
 * Rustborn Nomads (`rustborn`) Material Palette & Reusable Wasteland Architectural Helpers.
 *
 * Authoritative Google Nano Banana 3 reference sheets:
 *  - `docs/art-references/buildings/rustborn/01_style_anchor.png`
 *  - `docs/art-references/buildings/rustborn/02_yard_t1_t4.png`
 *  - `docs/art-references/buildings/rustborn/03_refinery_t1_t3.png`
 *  - `docs/art-references/buildings/rustborn/04_extractor_t1_t3.png`
 *  - `docs/art-references/buildings/rustborn/05_factory_and_bays.png`
 *  - `docs/art-references/buildings/rustborn/06_economy_storage.png`
 *  - `docs/art-references/buildings/rustborn/07_orbital_tech_wonder.png`
 *  - `docs/art-references/buildings/rustborn/08_walls_and_defenses.png`
 *
 * Tectonic DNA: Wasteland diesel-punk convoy scrapyard — asymmetric welded
 * shipping-container & salvaged ship-hull bulkheads, exposed V12 diesel
 * supercharger blocks, A-frame chain-block hoists, rotating rock-crusher jaws,
 * harpoon winches, spinning buzzsaw rotors, bolted fuel drums, corrugated blast
 * awnings, jury-rigged spotlights, and soot-belching exhaust headers.
 */

import { BLINK_MODE, type MeshBuilder } from '../../../engine/meshBuilder.js';
import type { MaterialDef, MaterialMap } from '../../models.js';
import { hexToRgb } from '../../palette.js';
import { addBaseApron, addHazardStripes } from '../primitives.js';

export const RUSTBORN_FACTION = 'rustborn';

export interface RustbornPalette {
  /** Primary weathered scrap iron `#59504a` — main welded hull plating & girders. */
  scrapIron: MaterialDef;
  /** Dark burnt iron `#3a241b` — scorched chassis skirts, heavy bases & exhaust cowls. */
  burntIron: MaterialDef;
  /** Oxidized rust plate `#b8522a` — corrugated container walls, blast bulkheads & armor ribs. */
  rustPlate: MaterialDef;
  /** Team-tinted Rustborn orange (`M.faction1`, `#d96326`) — painted convoy banners & hull stripes. */
  rustOrange: MaterialDef;
  /** Team-tinted hazard amber (`M.faction2`, `#f2a92c`) — chevron trims, crane booms & cages. */
  hazardAmber: MaterialDef;
  /** Matte team-tinted primary armor panels (`M.faction1Matte`). */
  rustOrangeMatte: MaterialDef;
  /** Matte team-tinted secondary panels (`M.faction2Matte`). */
  hazardAmberMatte: MaterialDef;
  /** Grimy wasteland asphalt `#343c47` — compacted convoy foundations & drive aprons. */
  asphalt: MaterialDef;
  /** Soot-blackened iron `#242124` — grease pits, exhaust throats, dark recesses & tire treads. */
  sootIron: MaterialDef;
  /** Weathered corrugated sheet metal `#7b7268` — blast awnings, container roofs & catwalks. */
  corrugatedTin: MaterialDef;
  /** Dusty canvas tarp `#b89c74` — sun-bleached convoy shade awnings & camp canopies. */
  tarpCanvas: MaterialDef;
  /** Oiled cast steel `#464b52` — V12 diesel engine blocks, pistons, winch drums & chain links. */
  oiledSteel: MaterialDef;
  /** Salvaged brass `#c98f32` — pressure valves, gauges, fuel-drum bungs & fittings. */
  weldedBrass: MaterialDef;
  /** Patinated copper `#4d7a69` — jury-rigged wire bundles, steam condensers & coil windings. */
  oxidizedCopper: MaterialDef;
  /** Stenciled chalk plate `#d8cfb8` — salvaged maritime bulkheads & convoy stencil plates. */
  chalkStencil: MaterialDef;
  /** Diesel ember emissive `#ff8533` — furnace throats, kiln cores & hot exhaust headers. */
  dieselEmber: MaterialDef;
  /** Hot white-amber welding arc `#ffe699` — torch tips, jury-rigged spotlights & superheater slits. */
  weldArc: MaterialDef;
  /** Pulsing hazard strobe `#ff8533` (40 CPM beacon) — rollout strobes & mast warning lamps. */
  strobeEmber: MaterialDef;
  /** Sequential warning strobe `#f2a92c` — bay door rollout lights & pad beacons. */
  strobeAmber: MaterialDef;
  /** High-voltage scrap-coil cyan `#52e5ff` — EMP arc coils, shield projectors & salvaged uplink lenses. */
  arcCyan: MaterialDef;
  /** Raw Vitrix crystal slag `#94f244` — glowing ore heaps in crusher hoppers & catalytic vats. */
  vitrixSlag: MaterialDef;
  /** Red warning indicator `#ff4a2e` — pressure-vent indicators, missile warheads & arming lamps. */
  warningRed: MaterialDef;
  /** Molten alloy slag `#ff6420` — glowing pour channels & freshly cast ingot stacks. */
  moltenAlloy: MaterialDef;
}

export function createRustbornPalette(M: MaterialMap): RustbornPalette {
  return {
    scrapIron: { color: hexToRgb('#59504a'), specHatch: 0.56, emissive: 0.0, factionMask: 0.0 },
    burntIron: { color: hexToRgb('#3a241b'), specHatch: 0.44, emissive: 0.0, factionMask: 0.0 },
    rustPlate: { color: hexToRgb('#b8522a'), specHatch: 0.48, emissive: 0.0, factionMask: 0.0 },
    rustOrange: M.faction1,
    hazardAmber: M.faction2,
    rustOrangeMatte: M.faction1Matte,
    hazardAmberMatte: M.faction2Matte,
    asphalt: { color: hexToRgb('#343c47'), specHatch: 0.24, emissive: 0.0, factionMask: 0.0 },
    sootIron: { color: hexToRgb('#242124'), specHatch: 0.35, emissive: 0.0, factionMask: 0.0 },
    corrugatedTin: { color: hexToRgb('#7b7268'), specHatch: 0.62, emissive: 0.0, factionMask: 0.0 },
    tarpCanvas: { color: hexToRgb('#b89c74'), specHatch: 0.14, emissive: 0.0, factionMask: 0.0 },
    oiledSteel: { color: hexToRgb('#464b52'), specHatch: 0.7, emissive: 0.0, factionMask: 0.0 },
    weldedBrass: { color: hexToRgb('#c98f32'), specHatch: 0.74, emissive: 0.0, factionMask: 0.0 },
    oxidizedCopper: { color: hexToRgb('#4d7a69'), specHatch: 0.52, emissive: 0.0, factionMask: 0.0 },
    chalkStencil: { color: hexToRgb('#d8cfb8'), specHatch: 0.28, emissive: 0.0, factionMask: 0.0 },
    dieselEmber: { color: hexToRgb('#ff8533'), specHatch: 0.6, emissive: 1.42, factionMask: 0.0 },
    weldArc: { color: hexToRgb('#ffe699'), specHatch: 0.72, emissive: 1.65, factionMask: 0.0 },
    strobeEmber: {
      color: hexToRgb('#ff8533'),
      specHatch: 0.6,
      emissive: 1.48,
      factionMask: 0.0,
      blinkMode: BLINK_MODE.BEACON_40CPM,
    },
    strobeAmber: {
      color: hexToRgb('#f2a92c'),
      specHatch: 0.6,
      emissive: 1.42,
      factionMask: 0.0,
      blinkMode: BLINK_MODE.SEQUENTIAL_STROBE,
    },
    arcCyan: { color: hexToRgb('#52e5ff'), specHatch: 0.78, emissive: 1.52, factionMask: 0.0 },
    vitrixSlag: { color: hexToRgb('#94f244'), specHatch: 0.64, emissive: 1.28, factionMask: 0.0 },
    warningRed: {
      color: hexToRgb('#ff4a2e'),
      specHatch: 0.55,
      emissive: 1.4,
      factionMask: 0.0,
      blinkMode: BLINK_MODE.VALVE_INDICATOR,
    },
    moltenAlloy: { color: hexToRgb('#ff6420'), specHatch: 0.58, emissive: 1.52, factionMask: 0.0 },
  };
}

/**
 * Canonical Rustborn Nomads reference art sheets (Google Nano Banana 3).
 */
export const RUSTBORN_ART_REFS = {
  styleAnchor: 'docs/art-references/buildings/rustborn/01_style_anchor.png',
  yard: 'docs/art-references/buildings/rustborn/02_yard_t1_t4.png',
  refinery: 'docs/art-references/buildings/rustborn/03_refinery_t1_t3.png',
  extractor: 'docs/art-references/buildings/rustborn/04_extractor_t1_t3.png',
  factoryAndBays: 'docs/art-references/buildings/rustborn/05_factory_and_bays.png',
  economyStorage: 'docs/art-references/buildings/rustborn/06_economy_storage.png',
  orbitalTechWonder: 'docs/art-references/buildings/rustborn/07_orbital_tech_wonder.png',
  wallsAndDefenses: 'docs/art-references/buildings/rustborn/08_walls_and_defenses.png',
} as const;

/**
 * Rustborn scrapyard base apron grounded at y=0, strictly within `±(w - 0.07) x ±(h - 0.07)`.
 */
export function addRustbornApron(mb: MeshBuilder, wTiles: number, hTiles: number, P: RustbornPalette): number {
  return addBaseApron(mb, wTiles, hTiles, P.asphalt, P.scrapIron, P.rustPlate, 'scrap');
}

/**
 * Corrugated salvaged shipping container with corner castings and vertical structural ribs.
 */
export function addShippingContainer(
  mb: MeshBuilder,
  cx: number,
  baseY: number,
  cz: number,
  w: number,
  h: number,
  d: number,
  P: RustbornPalette,
  wallMat: MaterialDef = P.rustPlate,
  ribCount = 4
): void {
  const cy = baseY + h * 0.5;
  mb.addBeveledBox(cx, cy, cz, w, h, d, 0.03, wallMat);
  // Top and bottom corner frame rails
  mb.addBox(cx, baseY + 0.05, cz, w + 0.05, 0.09, d + 0.05, P.burntIron);
  mb.addBox(cx, baseY + h - 0.04, cz, w + 0.06, 0.08, d + 0.06, P.corrugatedTin);
  // Corrugation ribs along longer horizontal axis
  const alongX = w >= d;
  const span = alongX ? w : d;
  for (let i = 0; i < ribCount; i++) {
    const t = ribCount > 1 ? i / (ribCount - 1) - 0.5 : 0;
    const off = t * (span - 0.28);
    if (alongX) {
      mb.addBox(cx + off, cy, cz, 0.07, h * 0.86, d + 0.06, P.burntIron);
    } else {
      mb.addBox(cx, cy, cz + off, w + 0.06, h * 0.86, 0.07, P.burntIron);
    }
  }
}

/**
 * Exposed V12 diesel supercharger engine block with intake scoop and dual curved exhaust manifolds.
 */
export function addV12DieselBlock(
  mb: MeshBuilder,
  cx: number,
  baseY: number,
  cz: number,
  scale: number,
  P: RustbornPalette,
  axis: 'x' | 'z' = 'z'
): void {
  const s = scale;
  const alongZ = axis === 'z';
  const bx = alongZ ? 0.92 * s : 1.55 * s;
  const bz = alongZ ? 1.55 * s : 0.92 * s;
  // Crankcase + angled cylinder banks
  mb.addBeveledBox(cx, baseY + 0.28 * s, cz, bx, 0.56 * s, bz, 0.04 * s, P.oiledSteel);
  mb.addBeveledBox(cx, baseY + 0.62 * s, cz, bx * 0.64, 0.24 * s, bz * 0.82, 0.03 * s, P.corrugatedTin);
  // Blower intake scoop + ember radiator glow slit
  mb.addBox(cx, baseY + 0.82 * s, cz, bx * 0.44, 0.18 * s, bz * 0.52, P.burntIron);
  mb.addBox(cx, baseY + 0.82 * s, cz + (alongZ ? bz * 0.27 : 0), bx * 0.34, 0.1 * s, 0.08 * s, P.dieselEmber);
  // Twin rows of cylinder heads + exhaust header pipes
  for (const side of [-1, 1]) {
    for (let i = -1; i <= 1; i++) {
      const lx = alongZ ? side * 0.44 * s : i * 0.42 * s;
      const lz = alongZ ? i * 0.42 * s : side * 0.44 * s;
      const ox = alongZ ? side * 0.64 * s : lx;
      const oz = alongZ ? lz : side * 0.64 * s;
      mb.addPipe(
        [
          [cx + lx, baseY + 0.54 * s, cz + lz],
          [cx + ox, baseY + 0.66 * s, cz + oz],
          [cx + ox, baseY + 1.04 * s, cz + oz],
        ],
        0.065 * s,
        6,
        P.burntIron
      );
    }
  }
}

/**
 * Welded scrap fuel drum cluster (2–3 drums with brass bungs and ribbed chimes).
 */
export function addFuelDrumCluster(
  mb: MeshBuilder,
  cx: number,
  baseY: number,
  cz: number,
  P: RustbornPalette,
  count = 3
): void {
  const offsets: ReadonlyArray<readonly [number, number, MaterialDef]> = [
    [0, 0, P.rustPlate],
    [0.34, 0.14, P.rustOrange],
    [-0.14, 0.34, P.hazardAmber],
  ];
  const n = Math.min(count, offsets.length);
  for (let i = 0; i < n; i++) {
    const [dx, dz, mat] = offsets[i];
    mb.addCylinder(cx + dx, baseY + 0.25, cz + dz, 0.15, 0.15, 0.5, 8, mat);
    mb.addCylinder(cx + dx, baseY + 0.36, cz + dz, 0.165, 0.165, 0.04, 8, P.burntIron);
    mb.addCylinder(cx + dx, baseY + 0.14, cz + dz, 0.165, 0.165, 0.04, 8, P.burntIron);
    mb.addCylinder(cx + dx + 0.04, baseY + 0.51, cz + dz, 0.03, 0.03, 0.04, 6, P.weldedBrass);
  }
}

/**
 * Sloped corrugated tin or canvas tarp blast awning supported by twin corner pipes.
 */
export function addScrapAwning(
  mb: MeshBuilder,
  cx: number,
  baseY: number,
  cz: number,
  w: number,
  h: number,
  d: number,
  P: RustbornPalette,
  canopyMat: MaterialDef = P.tarpCanvas,
  tiltSign = 1
): void {
  const hw = w * 0.5 - 0.08;
  const hd = d * 0.5 - 0.08;
  for (const sx of [-1, 1]) {
    mb.addCylinder(cx + sx * hw, baseY + h * 0.45, cz + tiltSign * hd, 0.04, 0.045, h * 0.9, 6, P.burntIron);
  }
  mb.addBox(cx, baseY + h, cz, w, 0.06, d, { ...canopyMat, rot: [tiltSign * 0.24, 0, 0] });
}

/**
 * Compact Rustborn lattice jib crane with winch drum, angled boom, and hanging chain hook.
 */
export function addScrapJibCrane(
  mb: MeshBuilder,
  cx: number,
  baseY: number,
  cz: number,
  boomLen: number,
  boomH: number,
  P: RustbornPalette,
  dirX = 0,
  dirZ = 1
): void {
  const len = Math.hypot(dirX, dirZ) || 1;
  const ux = dirX / len;
  const uz = dirZ / len;
  const px = -uz;
  const pz = ux;
  // Rotating turret drum + counterweight
  mb.addCylinder(cx, baseY + 0.16, cz, 0.34, 0.4, 0.32, 8, P.burntIron);
  mb.addBeveledBox(cx - ux * 0.24, baseY + 0.36, cz - uz * 0.24, 0.46, 0.34, 0.46, 0.04, P.hazardAmber);
  // Twin angled boom struts meeting at tip
  const tipX = cx + ux * boomLen;
  const tipY = baseY + boomH;
  const tipZ = cz + uz * boomLen;
  for (const side of [-1, 1]) {
    mb.addPipe(
      [
        [cx + px * side * 0.16, baseY + 0.42, cz + pz * side * 0.16],
        [tipX, tipY, tipZ],
      ],
      0.065,
      6,
      P.rustPlate
    );
  }
  // Guy-line stay cable + hanging hook cable
  mb.addPipe(
    [
      [cx - ux * 0.22, baseY + 0.56, cz - uz * 0.22],
      [tipX, tipY, tipZ],
    ],
    0.03,
    5,
    P.sootIron
  );
  mb.addCylinder(tipX, tipY - 0.38, tipZ, 0.03, 0.03, 0.72, 6, P.sootIron);
  mb.addBeveledBox(tipX, tipY - 0.78, tipZ, 0.18, 0.18, 0.18, 0.03, P.hazardAmber);
}

/**
 * Jury-rigged wasteland spotlight mast with warm weld-arc lens.
 */
export function addSpotlight(
  mb: MeshBuilder,
  cx: number,
  baseY: number,
  cz: number,
  mastH: number,
  P: RustbornPalette
): void {
  mb.addCylinder(cx, baseY + mastH * 0.5, cz, 0.045, 0.065, mastH, 6, P.burntIron);
  mb.addBeveledBox(cx, baseY + mastH + 0.1, cz, 0.26, 0.2, 0.2, 0.03, P.scrapIron);
  mb.addBox(cx, baseY + mastH + 0.1, cz + 0.11, 0.2, 0.14, 0.04, P.weldArc);
}

/**
 * Angled riveted armor buttress fin welded to fortress walls and blast bunkers.
 */
export function addScrapButtress(
  mb: MeshBuilder,
  cx: number,
  baseY: number,
  cz: number,
  w: number,
  h: number,
  d: number,
  P: RustbornPalette,
  mat: MaterialDef = P.burntIron
): void {
  mb.addBeveledBox(cx, baseY + h * 0.5, cz, w, h, d, 0.03, mat);
  mb.addBox(cx, baseY + h * 0.2, cz, w + 0.06, 0.12, d + 0.06, P.scrapIron);
}

/**
 * Shared Rustborn hazard stripe trim helper (hazardAmber / sootIron).
 */
export function addRustbornHazard(
  mb: MeshBuilder,
  cx: number,
  cy: number,
  cz: number,
  len: number,
  h: number,
  thick: number,
  segs: number,
  axis: 'x' | 'z',
  P: RustbornPalette
): void {
  addHazardStripes(mb, cx, cy, cz, len, h, thick, segs, axis, P.hazardAmber, P.sootIron);
}

/**
 * Stacked spare rubber tires prop for scrapyard convoy flavor.
 */
export function addTireStack(mb: MeshBuilder, cx: number, baseY: number, cz: number, P: RustbornPalette): void {
  mb.addCylinder(cx, baseY + 0.1, cz, 0.22, 0.22, 0.18, 8, P.sootIron);
  mb.addCylinder(cx, baseY + 0.1, cz, 0.1, 0.1, 0.2, 6, P.scrapIron);
  mb.addCylinder(cx + 0.1, baseY + 0.28, cz - 0.05, 0.21, 0.21, 0.18, 8, P.sootIron);
  mb.addCylinder(cx + 0.1, baseY + 0.28, cz - 0.05, 0.09, 0.09, 0.2, 6, P.rustPlate);
}
