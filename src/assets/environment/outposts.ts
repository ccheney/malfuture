import type { CpuMesh, ModelMap } from '../models.js';
import { buildUtilities } from './outposts/utilities.js';
import { buildSalvage } from './outposts/salvage.js';
import { buildInfrastructure } from './outposts/infrastructure.js';
import { buildFrontier } from './outposts/frontier.js';
import { buildClutter } from './outposts/clutter.js';

export { outpostVariants } from './outposts/clutter.js';

export function buildOutposts(models: ModelMap<CpuMesh>): void {
  buildUtilities(models);
  buildSalvage(models);
  buildInfrastructure(models);
  buildFrontier(models);
  buildClutter(models);
}
