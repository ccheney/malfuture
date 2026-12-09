/**
 * Registry of native-scale (`nativeScale: true`) redesigned faction buildings.
 *
 * Each faction module (`ironbloom`, `glassbone`, `chitin`, `aurelia`, `rustborn`) plugs into
 * `buildNativeFactionBuildings()` once authored. Any building returned here overrides the
 * legacy Wave 4 scaled model and bypasses `enhanceBuildingsForWave4Scale`.
 */

import type { CpuMesh, FactionModelMap, ModelFactoryHelpers } from '../models.js';
import { buildAureliaBuildings } from './aurelia/index.js';
import { buildChitinBuildings } from './chitin/index.js';
import { buildGlassboneBuildings } from './glassbone/index.js';
import { buildIronbloomBuildings } from './ironbloom/index.js';
import { createBuildingBuilderContext, type BuildingBuilderContext } from './primitives.js';
import { buildRustbornBuildings } from './rustborn/index.js';

export type NativeBuildingFactoryHelpers = Pick<ModelFactoryHelpers, 'MeshBuilder' | 'M' | 'makePart'>;

export function buildNativeFactionBuildings(helpers: NativeBuildingFactoryHelpers): FactionModelMap<CpuMesh> {
  const ctx: BuildingBuilderContext = createBuildingBuilderContext(helpers);
  return {
    ironbloom: buildIronbloomBuildings(ctx),
    glassbone: buildGlassboneBuildings(ctx),
    chitin: buildChitinBuildings(ctx),
    aurelia: buildAureliaBuildings(ctx),
    rustborn: buildRustbornBuildings(ctx),
  };
}
