/**
 * Canonical prop building vs. non-building classification shared across simulation and rendering.
 * Keeps street clutter, trees, barriers, grates, arches, and wreckage at 1.0x scale with
 * no skyscraper cityGlowTex splat and no 4.7m building clearance in HazardSystem.
 */

import { WAVE6_NON_BUILDING_PROP_TYPES } from './cityPropsWave6.js';
import { WAVE7_CRASHED_HULK_PARTS, WAVE7_NON_BUILDING_PROP_TYPES } from './cityPropsWave7.js';
import { SOLARPUNK_NON_BUILDING_PROP_TYPES } from './solarpunk/index.js';

export const NON_BUILDING_PROP_TYPES = new Set<string>([
  'streetLamp',
  'parkedCar',
  'cyberFence',
  'treeCluster',
  'bushMoss',
  'sporeFern',
  'rockCrag',
  'acidIslet',
  'cyberCrateCluster',
  'pipeBridge',
  ...WAVE6_NON_BUILDING_PROP_TYPES,
  ...WAVE7_NON_BUILDING_PROP_TYPES,
  // The crashed ship's hulk parts are wreckage, not buildings (#66): no 1.2x scale, no building glow.
  ...WAVE7_CRASHED_HULK_PARTS,
  // Solarpunk energy, botany, transit, street-life & signage props stay at 1.0x scale; the 10 architecture props remain buildings.
  ...SOLARPUNK_NON_BUILDING_PROP_TYPES,
]);

export const isCityBuildingProp = (type: string | null | undefined): boolean =>
  Boolean(type && !NON_BUILDING_PROP_TYPES.has(type));
