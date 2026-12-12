import type { CpuMesh, MaterialDef, ModelDef, ModelFactoryHelpers, Vec3Tuple } from '../models.js';

/** Local positions of the working edge, the crusher throat and the lip of the hopper. */
export type FeedPath = readonly [Vec3Tuple, Vec3Tuple, Vec3Tuple];

/** The unbroken load and two parcels of chips share the unit's actual pose, lighting,
 * depth and shadows. Part visibility is entirely derived from the gathering state. */
export function installFeed(model: ModelDef<CpuMesh>, { MeshBuilder, M, makePart }: ModelFactoryHelpers): void {
  const path = model.feedPath;
  if (!path) return;
  const scrap = model.id === 'salvager';
  const pale: MaterialDef = { color: [0.86, 0.96, 1], specHatch: 0.07, emissive: 0.75, factionMask: 0 };
  const deep: MaterialDef = { color: [0.39, 0.82, 0.84], specHatch: 0.1, emissive: 0.36, factionMask: 0 };
  for (let i = 0; i < 3; i++) {
    const mb = new MeshBuilder();
    const raw = i === 0;
    const n = raw ? 3 : 5;
    for (let j = 0; j < n; j++) {
      const a = 2.4 * j + i;
      const r = (raw ? 0.117 : 0.056) * (1 - 0.09 * j);
      const x = j === 0 ? 0 : Math.sin(a) * (raw ? 0.13 : 0.15);
      const y = j === 0 ? 0 : j % 2 ? -0.045 : 0.055;
      const z = j === 0 ? 0 : Math.cos(a) * (raw ? 0.105 : 0.156);
      if (scrap) {
        mb.addBox(x, y, z, r * 2.45, r * 1.28, r * 1.53, {
          ...[M.copper, M.gunmetal, M.steel][j % 3],
          rot: [0.6 * a, 0.4, a],
        });
      } else {
        const tilt = j ? 0.54 : 0.15;
        const rot: Vec3Tuple = [tilt, a, 0];
        const cap = r * 1.675;
        mb.addPrism(x, y, z, 5, r * 0.8, r, r * 1.9, { ...(j % 2 ? deep : pale), rot, capTop: false });
        mb.addCone(
          x + Math.sin(a) * Math.sin(tilt) * cap,
          y + Math.cos(tilt) * cap,
          z + Math.cos(a) * Math.sin(tilt) * cap,
          r * 0.8,
          r * 1.45,
          5,
          { ...pale, rot, capBottom: false }
        );
      }
    }
    model.parts[raw ? 'feedStone' : i === 1 ? 'feedChipL' : 'feedChipR'] = { ...makePart(mb), feedPath: path };
  }
}
