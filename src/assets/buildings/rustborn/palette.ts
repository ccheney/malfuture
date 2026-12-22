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

import { BLINK_MODE } from '../../../engine/meshBuilder.js';
import type { MaterialDef, MaterialMap } from '../../models.js';
import { hexToRgb } from '../../palette.js';

export const RUSTBORN_FACTION = 'rustborn';

export interface RustbornPalette {
  /** Primary weathered scrap iron — main welded hull plating & girders. */
  scrapIron: MaterialDef;
  /** Zinc, faded red oxide primer, oil-dark glass and ochre safety paint. */
  zinc: MaterialDef;
  primer: MaterialDef;
  glass: MaterialDef;
  ochre: MaterialDef;
  /** Dark burnt iron — scorched chassis skirts, heavy bases & exhaust cowls. */
  burntIron: MaterialDef;
  /** Oxidized rust plate — corrugated container walls, blast bulkheads & armor ribs. */
  rustPlate: MaterialDef;
  /** Team-tinted Rustborn orange (`M.faction1`) — painted convoy banners & hull stripes. */
  rustOrange: MaterialDef;
  /** Team-tinted hazard amber (`M.faction2`) — chevron trims, crane booms & cages. */
  hazardAmber: MaterialDef;
  /** Matte team-tinted primary armor panels (`M.faction1Matte`). */
  rustOrangeMatte: MaterialDef;
  /** Matte team-tinted secondary panels (`M.faction2Matte`). */
  hazardAmberMatte: MaterialDef;
  /** Oily yard floor. Dark enough to lift pale walls, light enough to hold its shadows. */
  deckPlate: MaterialDef;
  /** Grimy wasteland asphalt — compacted convoy foundations & drive aprons. */
  asphalt: MaterialDef;
  /** Soot-blackened iron — grease pits, exhaust throats, dark recesses & tire treads. */
  sootIron: MaterialDef;
  /** Weathered corrugated sheet metal — blast awnings, container roofs & catwalks. */
  corrugatedTin: MaterialDef;
  /** Dusty canvas tarp — sun-bleached convoy shade awnings & camp canopies. */
  tarpCanvas: MaterialDef;
  /** Oiled cast steel — V12 diesel engine blocks, pistons, winch drums & chain links. */
  oiledSteel: MaterialDef;
  /** Salvaged brass — pressure valves, gauges, fuel-drum bungs & fittings. */
  weldedBrass: MaterialDef;
  /** Patinated copper — jury-rigged wire bundles, steam condensers & coil windings. */
  oxidizedCopper: MaterialDef;
  /** Stenciled chalk plate — salvaged maritime bulkheads & convoy stencil plates. */
  chalkStencil: MaterialDef;
  /** Diesel ember emissive — furnace throats, kiln cores & hot exhaust headers. */
  dieselEmber: MaterialDef;
  /** Hot white-amber welding arc — torch tips, jury-rigged spotlights & superheater slits. */
  weldArc: MaterialDef;
  /** Pulsing hazard strobe (40 CPM beacon) — rollout strobes & mast warning lamps. */
  strobeEmber: MaterialDef;
  /** Sequential warning strobe — bay door rollout lights & pad beacons. */
  strobeAmber: MaterialDef;
  /** High-voltage scrap-coil cyan — EMP arc coils, shield projectors & salvaged uplink lenses. */
  arcCyan: MaterialDef;
  /** Raw Vitrix crystal slag — glowing ore heaps in crusher hoppers & catalytic vats. */
  vitrixSlag: MaterialDef;
  /** Red warning indicator — pressure-vent indicators, missile warheads & arming lamps. */
  warningRed: MaterialDef;
  /** Molten alloy slag — glowing pour channels & freshly cast ingot stacks. */
  moltenAlloy: MaterialDef;
}

export function createRustbornPalette(M: MaterialMap): RustbornPalette {
  return {
    zinc: { color: hexToRgb('#c6bba8'), specHatch: 0.54, emissive: 0, factionMask: 0 },
    primer: { color: hexToRgb('#a5553a'), specHatch: 0.42, emissive: 0, factionMask: 0 },
    glass: { color: hexToRgb('#35506a'), specHatch: 0.76, emissive: 0.2, factionMask: 0 },
    ochre: { color: hexToRgb('#f4bd45'), specHatch: 0.42, emissive: 0, factionMask: 0 },
    scrapIron: { color: hexToRgb('#75685e'), specHatch: 0.56, emissive: 0.0, factionMask: 0.0 },
    burntIron: { color: hexToRgb('#573d31'), specHatch: 0.44, emissive: 0.0, factionMask: 0.0 },
    rustPlate: { color: hexToRgb('#d97b45'), specHatch: 0.48, emissive: 0.0, factionMask: 0.0 },
    rustOrange: M.faction1,
    hazardAmber: M.faction2,
    rustOrangeMatte: M.faction1Matte,
    hazardAmberMatte: M.faction2Matte,
    deckPlate: { color: hexToRgb('#85776a'), specHatch: 0.08, emissive: 0.0, factionMask: 0.0 },
    asphalt: { color: hexToRgb('#4d4c50'), specHatch: 0.24, emissive: 0.0, factionMask: 0.0 },
    sootIron: { color: hexToRgb('#2c272a'), specHatch: 0.35, emissive: 0.0, factionMask: 0.0 },
    corrugatedTin: { color: hexToRgb('#a59a8d'), specHatch: 0.62, emissive: 0.0, factionMask: 0.0 },
    tarpCanvas: { color: hexToRgb('#e8cb9c'), specHatch: 0.14, emissive: 0.0, factionMask: 0.0 },
    oiledSteel: { color: hexToRgb('#687179'), specHatch: 0.7, emissive: 0.0, factionMask: 0.0 },
    weldedBrass: { color: hexToRgb('#d9a03c'), specHatch: 0.74, emissive: 0.0, factionMask: 0.0 },
    oxidizedCopper: { color: hexToRgb('#5b9483'), specHatch: 0.52, emissive: 0.0, factionMask: 0.0 },
    chalkStencil: { color: hexToRgb('#f0e6cd'), specHatch: 0.28, emissive: 0.0, factionMask: 0.0 },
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
