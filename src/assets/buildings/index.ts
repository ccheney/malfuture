/**
 * Registry of native-scale (`nativeScale: true`) redesigned faction buildings.
 *
 * Each faction module (`ironbloom`, `glassbone`, `chitin`, `aurelia`, `rustborn`) plugs into
 * `buildNativeFactionBuildings()` once authored. Any building returned here overrides the
 * legacy Wave 4 scaled model and bypasses `enhanceBuildingsForWave4Scale`.
 */

import type { CpuMesh, FactionModelMap, ModelFactoryHelpers } from '../models.js';
import { createBuildingBuilderContext, type BuildingBuilderContext } from './primitives.js';

export type NativeBuildingFactoryHelpers = Pick<ModelFactoryHelpers, 'MeshBuilder' | 'M' | 'makePart'>;

export function buildNativeFactionBuildings(helpers: NativeBuildingFactoryHelpers): FactionModelMap<CpuMesh> {
  const _ctx: BuildingBuilderContext = createBuildingBuilderContext(helpers);
  void _ctx;
  return {
    ironbloom: {},
    glassbone: {},
    chitin: {},
    aurelia: {},
    rustborn: {},
  };
}
