import { buildTraces, traceTypes } from './traces.js';
import { buildRoadside, roadsideTypes } from './roadside.js';
import { buildReclamation, relicTypes } from './reclamation.js';
import { buildFrontier, frontierTypes } from './frontier.js';
import { buildFarmland, cropTypes, ruralTypes } from './farmland.js';
import { buildWoodlands, woodlandTypes, understoryTypes } from './woodlands.js';
import { buildMarinas, marinas } from './marina.js';
import { buildOutposts, outpostVariants } from './outposts.js';
import { buildIndustries, industries } from './industries.js';
import { buildCivic, civicVariants } from './civic.js';
import { buildAlleys, alleys } from './alleys.js';
import { buildInfrastructure, infrastructureVariants } from './infrastructure.js';
import { buildLandscape, landscapeVariants } from './landscape.js';
import { buildEstates, estates } from './estates.js';
import type { CpuMesh, ModelMap } from '../models.js';
import { buildSkyline, newTowers } from './skyline.js';
import { buildStreet, streetVariants, buildTrackFurniture, trackFurniture } from './street.js';
import { buildNeighborhoods, apartments, shops, fringe, spHomes } from './neighborhoods.js';

export const districtSkins: Record<string, string[]> = { ...industries, ...alleys, ...estates };
export const variants: Record<string, string[]> = {
  ...outpostVariants,
  ...civicVariants,
  ...infrastructureVariants,
  ...landscapeVariants,
  ...streetVariants,
};
export const softScenery = new Set(
  [woodlandTypes, understoryTypes, traceTypes, cropTypes].flatMap((types) => Object.values(types).flat())
);
export const variantSource: Record<string, string> = Object.fromEntries(
  Object.entries(variants).flatMap(([id, skins]) => skins.map((skin) => [skin, id]))
);

// Gameplay registries keep their existing identities and hit boxes. Local
// alternates live alongside them in the GPU library, never in saves or packets.
export function createEnvironment(props: ModelMap<CpuMesh>) {
  const alternatives = [
    ...Object.values(woodlandTypes).flat(),
    ...Object.values(understoryTypes).flat(),
    ...Object.values(cropTypes).flat(),
    ...Object.values(frontierTypes).flat(),
    ...Object.values(relicTypes).flat(),
    ...Object.values(roadsideTypes).flat(),
    ...Object.values(traceTypes).flat(),
    ...ruralTypes,
    ...marinas,
    ...trackFurniture,
    ...newTowers,
    ...apartments,
    ...shops,
    ...fringe,
    ...spHomes,
    ...Object.values(variants).flat(),
    ...Object.values(districtSkins).flat(),
  ];
  const scenery: ModelMap<CpuMesh> = {};
  buildWoodlands(props);
  buildFarmland(props);
  buildFrontier(props);
  buildReclamation(props);
  buildRoadside(props);
  buildTraces(props);
  buildMarinas(props);
  buildTrackFurniture(props);
  buildEstates(props);
  buildLandscape(props);
  buildInfrastructure(props);
  buildAlleys(props);
  buildCivic(props);
  buildIndustries(props);
  buildOutposts(props);
  buildSkyline(props);
  buildStreet(props);
  buildNeighborhoods(props);
  measureLotRadii(props);
  for (const id of alternatives) {
    scenery[id] = props[id];
    delete props[id];
  }
  return { props, scenery };
}

export function measureLotRadii(props: ModelMap<CpuMesh>): void {
  for (const model of Object.values(props)) {
    // Horizontal envelope after animation. Reuse on every map instead of
    // examining vertices while placing each of several thousand lots.
    const verts = model.mesh?.vertices;
    if (!verts) continue;
    let outer = 0;
    for (let i = 0; i < verts.length; i += 14) {
      const x = verts[i],
        z = verts[i + 2],
        mode = Math.floor(verts[i + 12] / 10 + 0.05);
      let r2 = x * x + z * z;
      if (mode === 2 || mode === 3) {
        const px = verts[i + 6],
          pz = verts[i + 7];
        r2 = (Math.hypot(px, pz) + Math.hypot(x - px, z - pz)) ** 2;
      } else if (mode === 1 || mode === 4) {
        const px = verts[i + 6],
          py = verts[i + 7];
        r2 = (Math.abs(px) + Math.hypot(x - px, verts[i + 1] - py)) ** 2 + z * z;
      }
      outer = Math.max(outer, r2);
    }
    model.lotRadius = Math.sqrt(outer);
  }
}
