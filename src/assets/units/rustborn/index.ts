import { dropship, interceptor } from './aircraft.js';
import { buildConvoy } from './convoy.js';
import { buildSpecialists } from './specialists.js';
import { buildArmor } from './armor.js';
import { buildCollectors } from './collection.js';
import type { CpuMesh, ModelFactoryHelpers, ModelMap } from '../../models.js';
import { createRustbornPalette } from '../../buildings/rustborn/palette.js';
import { buildCrew } from './crew.js';

export function buildUnits(ctx: ModelFactoryHelpers): ModelMap<CpuMesh> {
  const shop = { ...ctx, paint: createRustbornPalette(ctx.M) };
  return {
    ...buildCrew(shop),
    ...buildConvoy(shop),
    ...buildSpecialists(shop),
    interceptor: interceptor(shop),
    dropship: dropship(shop),
    ...buildArmor(shop),
    ...buildCollectors(shop),
  };
}
