import { MeshBuilder } from '../engine/meshBuilder.js';
import type { MaterialMap } from './models.js';

/** A single instanced part per flyer. The three flight groups have different
 * wing sweeps, fan positions, canopy lengths and tail silhouettes. */
export function buildSwarmDrone(m: MaterialMap, group: number): MeshBuilder {
  const mesh = new MeshBuilder();
  const paint = { ...m.faction1, emissive: 0.46 };
  const fanRim = { ...m.chalk, emissive: 0.64 };
  const spine = group === 1 ? 0.39 : 0.33;
  const bank = group === 2 ? 0.24 : 0.198;
  const sweep = group === 1 ? 0.055 : group === 2 ? -0.094 : -0.04;
  mesh.addBeveledBox(0, 0, 0, 0.171, 0.116, spine, 0.032, m.gunmetal);
  mesh.addBox(0, 0.06, 0.024, 0.13, 0.04, spine * 0.65, paint);
  mesh.addBox(0, 0.064, 0.097, 0.102, 0.044, 0.1, { ...m.recess, rot: [0.23, 0, 0] });
  mesh.addBox(0, 0.016, spine * 0.5, 0.099, 0.04, 0.033, m.cyanGlow);
  mesh.addBox(0, 0, -spine * 0.5, 0.084, 0.049, 0.038, m.amberGlow);
  for (const side of [-1, 1]) {
    mesh.addBox(side * bank * 0.55, 0, sweep * 0.47, bank, 0.045, 0.105, {
      ...m.faction1,
      rot: [0, -side * sweep * 3, 0],
    });
    // Dark duct, recess, lit annulus and central spindle.
    const x = side * bank;
    mesh.addCylinder(x, 0.015, sweep, 0.098, 0.112, 0.076, 8, m.gunmetal);
    mesh.addCylinder(x, 0.057, sweep, 0.091, 0.091, 0.012, 8, fanRim);
    mesh.addCylinder(x, 0.065, sweep, 0.056, 0.056, 0.011, 8, m.recess);
    mesh.addBox(x, 0.075, sweep, 0.049, 0.017, 0.049, m.cyanGlow);
    mesh.addBox(x, -0.025, sweep, 0.109, 0.023, 0.102, m.cyanGlow);
    if (group !== 0)
      mesh.addBox(side * 0.084, 0.073, -spine * 0.4, 0.027, 0.088, 0.12, {
        ...m.faction2,
        rot: [-0.39, 0, -0.44 * side],
      });
  }
  return mesh;
}
