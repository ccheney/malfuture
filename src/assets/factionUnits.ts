/** The 18 mobile unit types use the same rig contract for all five factions.
 * +Z is forward. Geometry is local to each part's parent-space pivot. */
import type { CpuMesh, FactionModelMap, ModelFactoryHelpers } from './models.js';
import { computeCpuModelBounds } from './buildings/primitives.js';
import { buildUnits as ironbloom } from './units/ironbloom/index.js';
import { buildUnits as glassbone } from './units/glassbone/index.js';
import { buildUnits as chitin } from './units/chitin/index.js';
import { buildUnits as aurelia } from './units/aurelia/index.js';
import { buildUnits as rustborn } from './units/rustborn/index.js';
import { buildCybertruck } from './units/cybertruck.js';
import { installFeed } from './units/feed.js';
import { packUnitMesh, sharedUnitMesh } from './units/meshPacking.js';
import { buildFootContact } from './units/footContact.js';

export function buildFactionUnits(ctx: ModelFactoryHelpers): FactionModelMap<CpuMesh> {
  const groups = {
    ironbloom: { ...ironbloom(ctx), scout: buildCybertruck(ctx) },
    glassbone: glassbone(ctx),
    chitin: chitin(ctx),
    aurelia: aurelia(ctx),
    rustborn: rustborn(ctx),
  };
  const common = new Map<number, CpuMesh[]>();
  for (const group of Object.values(groups)) {
    for (const model of Object.values(group)) {
      model.bounds = computeCpuModelBounds(model.parts);
      installFeed(model, ctx);
      for (const [role, part] of Object.entries(model.parts)) {
        packUnitMesh(part.mesh);
        if (role !== 'body') part.mesh = sharedUnitMesh(part.mesh, common);
        if (role.startsWith('leg')) part.footContact = buildFootContact(part.mesh.vertices);
      }
    }
  }
  return groups;
}
