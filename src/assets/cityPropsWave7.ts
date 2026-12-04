/**
 * Wave 7 Living Maps Frontier, Energy, Extraction, Logistics, Ruins, Settlement,
 * Security, Crossing, Natural & Ground Clutter Prop Models for MALFUTURE: Neon Monolith.
 *
 * Exports:
 *   - buildWave7CityProps / buildWave7CityPropGeometry -> Wave 7 prop models
 *   - WAVE7_CITY_PROP_STATS -> destructibility, footprint, explosive, passable & nonBuilding stats
 *   - WAVE7_PASSABLE_PROP_TYPES -> Set of arch/grate/pad/flat props units drive under or over
 *   - WAVE7_NON_SHADOW_PROPS / WAVE7_NON_SHADOW_PROP_TYPES -> low/small props excluded from shadow pass
 *   - WAVE7_NON_BUILDING_PROP_TYPES -> non-building props kept at 1.0x scale with no building glow
 *   - WAVE7_COLORED_PROP_TYPES / WAVE7_RECOLORABLE_PROP_TYPES -> props supporting district colorStyle tinting
 *   - WAVE7_LIGHT_EMITTERS / WAVE7_PROP_LIGHT_SPECS -> point light colors & radii
 *   - WAVE7_CRASHED_HULK_PARTS -> disaster system 3-piece crashed hulk reused by crashed-ship scenes
 */

import type { CityPropStat } from './cityPropsWave4.js';
import type { CityLightEmitter } from './cityPropsWave5.js';
import type { CpuMesh, ModelFactoryHelpers, ModelMap } from './models.js';
import {
  buildEnergySignalProps,
  ENERGY_SIGNAL_LIGHT_EMITTERS,
  ENERGY_SIGNAL_NON_BUILDING_PROP_TYPES,
  ENERGY_SIGNAL_NON_SHADOW_PROP_TYPES,
  ENERGY_SIGNAL_PASSABLE_PROP_TYPES,
  ENERGY_SIGNAL_PROP_STATS,
  ENERGY_SIGNAL_RECOLORABLE_PROP_TYPES,
  ENERGY_SIGNAL_SIGNAGE_MOUNTS,
} from './wave7/energySignal.js';
import {
  buildExtractionProcessProps,
  EXTRACTION_PROCESS_LIGHT_EMITTERS,
  EXTRACTION_PROCESS_NON_BUILDING_PROP_TYPES,
  EXTRACTION_PROCESS_NON_SHADOW_PROP_TYPES,
  EXTRACTION_PROCESS_PASSABLE_PROP_TYPES,
  EXTRACTION_PROCESS_PROP_STATS,
  EXTRACTION_PROCESS_RECOLORABLE_PROP_TYPES,
  EXTRACTION_PROCESS_SIGNAGE_MOUNTS,
} from './wave7/extractionProcess.js';
import {
  buildLogisticsWasteProps,
  LOGISTICS_WASTE_LIGHT_EMITTERS,
  LOGISTICS_WASTE_NON_BUILDING_PROP_TYPES,
  LOGISTICS_WASTE_NON_SHADOW_PROP_TYPES,
  LOGISTICS_WASTE_PASSABLE_PROP_TYPES,
  LOGISTICS_WASTE_PROP_STATS,
  LOGISTICS_WASTE_RECOLORABLE_PROP_TYPES,
  LOGISTICS_WASTE_SIGNAGE_MOUNTS,
} from './wave7/logisticsWaste.js';
import {
  buildRuinsMegastructureProps,
  RUINS_MEGASTRUCTURE_COLORED_PROP_TYPES,
  RUINS_MEGASTRUCTURE_LIGHT_EMITTERS,
  RUINS_MEGASTRUCTURE_NON_BUILDING_PROP_TYPES,
  RUINS_MEGASTRUCTURE_NON_SHADOW_PROP_TYPES,
  RUINS_MEGASTRUCTURE_PASSABLE_PROP_TYPES,
  RUINS_MEGASTRUCTURE_PROP_STATS,
} from './wave7/ruinsMegastructure.js';
import {
  buildCrossingHardwareProps,
  CROSSING_HARDWARE_COLORED_PROP_TYPES,
  CROSSING_HARDWARE_LIGHT_EMITTERS,
  CROSSING_HARDWARE_NON_BUILDING_PROP_TYPES,
  CROSSING_HARDWARE_NON_SHADOW_PROP_TYPES,
  CROSSING_HARDWARE_PASSABLE_PROP_TYPES,
  CROSSING_HARDWARE_PROP_STATS,
} from './wave7/crossingHardware.js';
import {
  buildSettlementProps,
  SETTLEMENT_COLORED_PROP_TYPES,
  SETTLEMENT_LIGHT_EMITTERS,
  SETTLEMENT_NON_BUILDING_PROP_TYPES,
  SETTLEMENT_NON_SHADOW_PROP_TYPES,
  SETTLEMENT_PASSABLE_PROP_TYPES,
  SETTLEMENT_PROP_STATS,
} from './wave7/settlement.js';
import {
  BORDER_SECURITY_LIGHT_EMITTERS,
  BORDER_SECURITY_NON_BUILDING_PROP_TYPES,
  BORDER_SECURITY_NON_SHADOW_PROP_TYPES,
  BORDER_SECURITY_PASSABLE_PROP_TYPES,
  BORDER_SECURITY_PROP_STATS,
  BORDER_SECURITY_RECOLORABLE_PROP_TYPES,
  buildBorderSecurityProps,
} from './wave7/borderSecurity.js';
import {
  GROUND_CLUTTER_LIGHT_EMITTERS,
  GROUND_CLUTTER_NON_BUILDING_PROP_TYPES,
  GROUND_CLUTTER_NON_SHADOW_PROP_TYPES,
  GROUND_CLUTTER_PASSABLE_PROP_TYPES,
  GROUND_CLUTTER_PROP_STATS,
  GROUND_CLUTTER_RECOLORABLE_PROP_TYPES,
  buildGroundClutterProps,
} from './wave7/groundClutter.js';
import {
  NATURAL_VARIETY_LIGHT_EMITTERS,
  NATURAL_VARIETY_NON_BUILDING_PROP_TYPES,
  NATURAL_VARIETY_NON_SHADOW_PROP_TYPES,
  NATURAL_VARIETY_PASSABLE_PROP_TYPES,
  NATURAL_VARIETY_PROP_STATS,
  NATURAL_VARIETY_RECOLORABLE_PROP_TYPES,
  buildNaturalVarietyProps,
} from './wave7/naturalVariety.js';

export interface Wave7CityPropStat extends CityPropStat {
  passable?: boolean;
  nonBuilding?: boolean;
}

export interface Wave7SignageMount {
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  yaw?: number;
  slotType: string;
}

/**
 * Disaster system's 3-piece crashed hulk models in `expansionModels.ts` (`buildCpuModels().expansion`).
 * Reused directly by crashed-ship scenes with no duplicate prop mesh required.
 */
export const WAVE7_CRASHED_HULK_PARTS = ['crashed_hulk_bow', 'crashed_hulk_mid', 'crashed_hulk_stern'] as const;

export const WAVE7_PASSABLE_PROP_TYPES = new Set<string>([
  ...ENERGY_SIGNAL_PASSABLE_PROP_TYPES,
  ...EXTRACTION_PROCESS_PASSABLE_PROP_TYPES,
  ...LOGISTICS_WASTE_PASSABLE_PROP_TYPES,
  ...RUINS_MEGASTRUCTURE_PASSABLE_PROP_TYPES,
  ...CROSSING_HARDWARE_PASSABLE_PROP_TYPES,
  ...SETTLEMENT_PASSABLE_PROP_TYPES,
  ...BORDER_SECURITY_PASSABLE_PROP_TYPES,
  ...NATURAL_VARIETY_PASSABLE_PROP_TYPES,
  ...GROUND_CLUTTER_PASSABLE_PROP_TYPES,
]);

export const WAVE7_NON_SHADOW_PROPS = new Set<string>([
  ...ENERGY_SIGNAL_NON_SHADOW_PROP_TYPES,
  ...EXTRACTION_PROCESS_NON_SHADOW_PROP_TYPES,
  ...LOGISTICS_WASTE_NON_SHADOW_PROP_TYPES,
  ...RUINS_MEGASTRUCTURE_NON_SHADOW_PROP_TYPES,
  ...CROSSING_HARDWARE_NON_SHADOW_PROP_TYPES,
  ...SETTLEMENT_NON_SHADOW_PROP_TYPES,
  ...BORDER_SECURITY_NON_SHADOW_PROP_TYPES,
  ...NATURAL_VARIETY_NON_SHADOW_PROP_TYPES,
  ...GROUND_CLUTTER_NON_SHADOW_PROP_TYPES,
]);
export const WAVE7_NON_SHADOW_PROP_TYPES = WAVE7_NON_SHADOW_PROPS;

/**
 * Every Wave 7 non-building prop (rocks, clutter, ruins, infrastructure hardware, etc.) MUST be listed here
 * so the renderer keeps 1.0x scale and suppresses the 1.2x building scale-up & city building glow.
 */
export const WAVE7_NON_BUILDING_PROP_TYPES = new Set<string>([
  ...ENERGY_SIGNAL_NON_BUILDING_PROP_TYPES,
  ...EXTRACTION_PROCESS_NON_BUILDING_PROP_TYPES,
  ...LOGISTICS_WASTE_NON_BUILDING_PROP_TYPES,
  ...RUINS_MEGASTRUCTURE_NON_BUILDING_PROP_TYPES,
  ...CROSSING_HARDWARE_NON_BUILDING_PROP_TYPES,
  ...SETTLEMENT_NON_BUILDING_PROP_TYPES,
  ...BORDER_SECURITY_NON_BUILDING_PROP_TYPES,
  ...NATURAL_VARIETY_NON_BUILDING_PROP_TYPES,
  ...GROUND_CLUTTER_NON_BUILDING_PROP_TYPES,
]);

export const WAVE7_CITY_PROP_STATS: Record<string, Wave7CityPropStat> = {
  // 1. Energy & Signal (#67)
  ...ENERGY_SIGNAL_PROP_STATS,
  // 2. Extraction & Process (#68)
  ...EXTRACTION_PROCESS_PROP_STATS,
  // 3. Logistics & Waste (#69)
  ...LOGISTICS_WASTE_PROP_STATS,
  // 4. Ruins & Megastructure (#70)
  ...RUINS_MEGASTRUCTURE_PROP_STATS,
  // 5. Settlement (#72)
  ...SETTLEMENT_PROP_STATS,
  // 6. Border & Security (#73)
  ...BORDER_SECURITY_PROP_STATS,
  // 7. Crossing Hardware (#71)
  ...CROSSING_HARDWARE_PROP_STATS,
  // 8. Natural Variety (#74)
  ...NATURAL_VARIETY_PROP_STATS,
  // 9. Ground Clutter & Ambient Movers (#75)
  ...GROUND_CLUTTER_PROP_STATS,
};

export const WAVE7_COLORED_PROP_TYPES: string[] = [
  ...ENERGY_SIGNAL_RECOLORABLE_PROP_TYPES,
  ...EXTRACTION_PROCESS_RECOLORABLE_PROP_TYPES,
  ...LOGISTICS_WASTE_RECOLORABLE_PROP_TYPES,
  ...RUINS_MEGASTRUCTURE_COLORED_PROP_TYPES,
  ...CROSSING_HARDWARE_COLORED_PROP_TYPES,
  ...SETTLEMENT_COLORED_PROP_TYPES,
  ...BORDER_SECURITY_RECOLORABLE_PROP_TYPES,
  ...NATURAL_VARIETY_RECOLORABLE_PROP_TYPES,
  ...GROUND_CLUTTER_RECOLORABLE_PROP_TYPES,
];
export const WAVE7_RECOLORABLE_PROP_TYPES = WAVE7_COLORED_PROP_TYPES;

export const WAVE7_LIGHT_EMITTERS: Record<string, CityLightEmitter> = {
  ...ENERGY_SIGNAL_LIGHT_EMITTERS,
  ...EXTRACTION_PROCESS_LIGHT_EMITTERS,
  ...LOGISTICS_WASTE_LIGHT_EMITTERS,
  ...RUINS_MEGASTRUCTURE_LIGHT_EMITTERS,
  ...CROSSING_HARDWARE_LIGHT_EMITTERS,
  ...SETTLEMENT_LIGHT_EMITTERS,
  ...BORDER_SECURITY_LIGHT_EMITTERS,
  ...NATURAL_VARIETY_LIGHT_EMITTERS,
  ...GROUND_CLUTTER_LIGHT_EMITTERS,
};
export const WAVE7_PROP_LIGHT_SPECS = WAVE7_LIGHT_EMITTERS;

export const WAVE7_SIGNAGE_MOUNTS: Record<string, Wave7SignageMount[]> = {
  ...ENERGY_SIGNAL_SIGNAGE_MOUNTS,
  ...EXTRACTION_PROCESS_SIGNAGE_MOUNTS,
  ...LOGISTICS_WASTE_SIGNAGE_MOUNTS,
};

/**
 * Build all Wave 7 frontier prop geometries using the standard 14-float MeshBuilder pipeline.
 */
export function buildWave7CityProps(helpers: ModelFactoryHelpers): ModelMap<CpuMesh> {
  return {
    ...buildEnergySignalProps(helpers),
    ...buildExtractionProcessProps(helpers),
    ...buildLogisticsWasteProps(helpers),
    ...buildRuinsMegastructureProps(helpers),
    ...buildCrossingHardwareProps(helpers),
    ...buildSettlementProps(helpers),
    ...buildBorderSecurityProps(helpers),
    ...buildNaturalVarietyProps(helpers),
    ...buildGroundClutterProps(helpers),
  };
}

export const buildWave7CityPropGeometry = buildWave7CityProps;
