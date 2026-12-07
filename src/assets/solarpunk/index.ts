/**
 * Helios Commons Solarpunk 3D Procedural Prop Suite (`src/assets/solarpunk/index.ts`)
 *
 * Aggregates all 48 bespoke Moebius / Ligne-Claire Solarpunk props across 6 modules:
 *   - architecture.ts (10 biophilic buildings)
 *   - energyAndWater.ts (8 renewable energy & closed-loop water structures)
 *   - botanyAndTerrain.ts (10 curated & wild flora + geological formations)
 *   - transitAndCrossings.ts (7 bridges, arches, aqueducts & transit structures)
 *   - streetAndCommunity.ts (8 lamps, street furniture & community life props)
 *   - signageAndWayfinding.ts (5 mosaic arches, signposts & civic markers)
 */

import type { CityLightEmitter } from '../cityPropsWave5.js';
import type { Wave7CityPropStat, Wave7SignageMount } from '../cityPropsWave7.js';
import type { CpuMesh, ModelFactoryHelpers, ModelMap } from '../models.js';
import {
  ARCHITECTURE_BUILDING_PROP_TYPES,
  ARCHITECTURE_LIGHT_EMITTERS,
  ARCHITECTURE_PROP_STATS,
  ARCHITECTURE_SIGNAGE_MOUNTS,
  buildSolarpunkArchitectureProps,
} from './architecture.js';
import {
  BOTANY_TERRAIN_LIGHT_EMITTERS,
  BOTANY_TERRAIN_NON_BUILDING_PROP_TYPES,
  BOTANY_TERRAIN_NON_SHADOW_PROP_TYPES,
  BOTANY_TERRAIN_PROP_STATS,
  buildBotanyAndTerrainProps,
} from './botanyAndTerrain.js';
import {
  ENERGY_WATER_LIGHT_EMITTERS,
  ENERGY_WATER_NON_BUILDING_PROP_TYPES,
  ENERGY_WATER_NON_SHADOW_PROP_TYPES,
  ENERGY_WATER_PROP_STATS,
  buildSolarpunkEnergyAndWaterProps,
} from './energyAndWater.js';
import {
  SIGNAGE_WAYFINDING_LIGHT_EMITTERS,
  SIGNAGE_WAYFINDING_NON_BUILDING_PROP_TYPES,
  SIGNAGE_WAYFINDING_NON_SHADOW_PROP_TYPES,
  SIGNAGE_WAYFINDING_PROP_STATS,
  SIGNAGE_WAYFINDING_SIGNAGE_MOUNTS,
  buildSolarpunkSignageAndWayfindingProps,
} from './signageAndWayfinding.js';
import {
  STREET_COMMUNITY_LIGHT_EMITTERS,
  STREET_COMMUNITY_NON_BUILDING_PROP_TYPES,
  STREET_COMMUNITY_NON_SHADOW_PROP_TYPES,
  STREET_COMMUNITY_PROP_STATS,
  buildSolarpunkStreetAndCommunityProps,
} from './streetAndCommunity.js';
import {
  TRANSIT_CROSSINGS_LIGHT_EMITTERS,
  TRANSIT_CROSSINGS_NON_BUILDING_PROP_TYPES,
  TRANSIT_CROSSINGS_NON_SHADOW_PROP_TYPES,
  TRANSIT_CROSSINGS_PROP_STATS,
  TRANSIT_CROSSINGS_SIGNAGE_MOUNTS,
  buildSolarpunkTransitAndCrossingsProps,
} from './transitAndCrossings.js';

export { buildSolarpunkBridgeExpansionModels } from './transitAndCrossings.js';

export { SOLARPUNK_PASSABLE_PROP_TYPES } from '../passablePropTypes.js';

export const SOLARPUNK_BUILDING_PROP_TYPES = new Set<string>(ARCHITECTURE_BUILDING_PROP_TYPES);

export const SOLARPUNK_NON_BUILDING_PROP_TYPES = new Set<string>([
  ...ENERGY_WATER_NON_BUILDING_PROP_TYPES,
  ...BOTANY_TERRAIN_NON_BUILDING_PROP_TYPES,
  ...TRANSIT_CROSSINGS_NON_BUILDING_PROP_TYPES,
  ...STREET_COMMUNITY_NON_BUILDING_PROP_TYPES,
  ...SIGNAGE_WAYFINDING_NON_BUILDING_PROP_TYPES,
]);

export const SOLARPUNK_NON_SHADOW_PROP_TYPES = new Set<string>([
  ...ENERGY_WATER_NON_SHADOW_PROP_TYPES,
  ...BOTANY_TERRAIN_NON_SHADOW_PROP_TYPES,
  ...TRANSIT_CROSSINGS_NON_SHADOW_PROP_TYPES,
  ...STREET_COMMUNITY_NON_SHADOW_PROP_TYPES,
  ...SIGNAGE_WAYFINDING_NON_SHADOW_PROP_TYPES,
]);

export const SOLARPUNK_COLORED_PROP_TYPES: readonly string[] = [
  'spVerticalForestTower',
  'spRammedEarthHab',
  'spArtNouveauHall',
  'spSeedLibrary',
  'spSkybridgeGallery',
  'spBambooWorkshop',
];

export const SOLARPUNK_PROP_STATS: Record<string, Wave7CityPropStat> = {
  ...ARCHITECTURE_PROP_STATS,
  ...ENERGY_WATER_PROP_STATS,
  ...BOTANY_TERRAIN_PROP_STATS,
  ...TRANSIT_CROSSINGS_PROP_STATS,
  ...STREET_COMMUNITY_PROP_STATS,
  ...SIGNAGE_WAYFINDING_PROP_STATS,
};

export const SOLARPUNK_LIGHT_EMITTERS: Record<string, CityLightEmitter> = {
  ...ARCHITECTURE_LIGHT_EMITTERS,
  ...ENERGY_WATER_LIGHT_EMITTERS,
  ...BOTANY_TERRAIN_LIGHT_EMITTERS,
  ...TRANSIT_CROSSINGS_LIGHT_EMITTERS,
  ...STREET_COMMUNITY_LIGHT_EMITTERS,
  ...SIGNAGE_WAYFINDING_LIGHT_EMITTERS,
};

export const SOLARPUNK_SIGNAGE_MOUNTS: Record<string, Wave7SignageMount[]> = {
  ...ARCHITECTURE_SIGNAGE_MOUNTS,
  ...TRANSIT_CROSSINGS_SIGNAGE_MOUNTS,
  ...SIGNAGE_WAYFINDING_SIGNAGE_MOUNTS,
};

/**
 * Build all 48 Helios Commons Solarpunk prop meshes using the standard 14-float MeshBuilder pipeline.
 */
export function buildSolarpunkProps(helpers: ModelFactoryHelpers): ModelMap<CpuMesh> {
  return {
    ...buildSolarpunkArchitectureProps(helpers),
    ...buildSolarpunkEnergyAndWaterProps(helpers),
    ...buildBotanyAndTerrainProps(helpers),
    ...buildSolarpunkTransitAndCrossingsProps(helpers),
    ...buildSolarpunkStreetAndCommunityProps(helpers),
    ...buildSolarpunkSignageAndWayfindingProps(helpers),
  };
}
