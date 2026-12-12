/** Tall terrestrial frames. The artillery crouches on four spurs, the null-field
 * projector strides on two reverse knees beneath a spinning segmented crown. */
import { frame, halo, makeMesh, mirror, optic, shell, sides, spar, type Kit, type Point } from './facets.js';

export function stalker(kit: Kit) {
  const { p, body, part, pair, finish } = frame(kit, 'empwalker', 0.8);
  body.addPrism(0, 0.835, -0.054, 6, 0.306, 0.232, 0.243, { ...p.carbon, aspectZ: 0.78 });
  body.addPrism(0, 0.958, -0.054, 6, 0.223, 0.263, 0.078, p.violet);
  const leg = pair('leg', [0.166, 0.891, -0.056]);
  spar(
    leg,
    p,
    [
      [-0.411, 0.212, 0.134, 0.212, 0.129],
      [-0.209, 0.071, 0.18, 0.278, 0.132],
      [0.022, -0.015, 0.131, 0.182],
    ],
    p.team,
    p.slate,
    p.ice
  );
  leg.addPrism(0.149, -0.354, 0.169, 6, 0.114, 0.114, 0.255, { ...p.ink, axis: 'x' });
  leg.addPrism(0.274, -0.354, 0.169, 6, 0.067, 0.072, 0.027, { ...p.gold, axis: 'x', capBottom: false });
  spar(
    leg,
    p,
    [
      [-0.814, -0.093, 0.092, 0.122, 0.121],
      [-0.533, 0.004, 0.146, 0.246, 0.169],
      [-0.367, 0.177, 0.153, 0.213, 0.163],
    ],
    p.white,
    p.steel,
    p.cyan
  );
  leg.addPipe(
    [
      [0.13, -0.186, -0.011],
      [0.152, -0.455, -0.062],
      [0.122, -0.721, -0.122],
    ],
    0.042,
    4,
    p.carbon
  );
  shell(
    leg,
    p,
    [
      [-0.232, -0.838, 0.139, 0.106, 0.146],
      [-0.049, -0.815, 0.194, 0.152, 0.122],
      [0.23, -0.848, 0.092, 0.086, 0.134],
    ],
    p.slate,
    p.white
  );

  const turret = part('turret', [0, 0.994, -0.054]);
  spar(
    turret,
    p,
    [
      [-0.056, 0, 0.326, 0.31],
      [0.248, 0.056, 0.617, 0.464],
      [0.414, -0.022, 0.393, 0.331],
      [0.719, -0.136, 0.066, 0.115],
    ],
    p.carbon,
    p.slate,
    p.cyan
  );
  const pauldron = makeMesh();
  spar(
    pauldron,
    p,
    [
      [0.066, 0, 0.124, 0.182, 0.27],
      [0.271, 0.01, 0.23, 0.341, 0.308],
      [0.488, -0.223, 0.086, 0.176, 0.441],
    ],
    p.team,
    p.white,
    p.ink
  );
  spar(
    pauldron,
    p,
    [
      [-0.293, 0.044, 0.037, 0.066, 0.448],
      [0.066, 0.032, 0.155, 0.233, 0.38],
      [0.262, 0.046, 0.067, 0.134, 0.296],
    ],
    p.white,
    p.slate,
    p.violet
  );
  mirror(turret, pauldron);
  turret.addPrism(0, 0.205, 0.081, 6, 0.081, 0.081, 0.692, { ...p.steel, axis: 'x' });
  const barrel = part('barrel', [0, 0.257, 0.202], 'turret');
  shell(
    barrel,
    p,
    [
      [-0.109, 0, 0.284, 0.214],
      [0.039, 0, 0.342, 0.253],
      [0.179, 0, 0.222, 0.188],
    ],
    p.team,
    p.ink
  );
  optic(barrel, p, [0, 0, 0.174], 0.121, p.pearl, p.gold);

  const ring = part('ring', [0, 0.702, -0.076], 'turret');
  halo(ring, [0, 0, 0], 0.574, 0.057, 0.058, 16, p.pearl, p.violet, p.blue);
  const segment = makeMesh();
  spar(
    segment,
    p,
    [
      [-0.167, 0.496, 0.047, 0.058],
      [-0.022, 0.539, 0.134, 0.111],
      [0.114, 0.559, 0.044, 0.088],
    ],
    p.white,
    p.team
  );
  for (let i = 0; i < 6; i++) ring.merge(segment, 0, 0, 0, 0, (i * Math.PI) / 3);
  const core = part('core', [0, 0.74, -0.137], 'turret');
  core.addPrism(0, 0, 0, 5, 0.095, 0.042, 0.166, p.violet);
  core.addPrism(0, 0.12, 0, 5, 0, 0.095, 0.08, p.pearl);
  return finish();
}

export function parabola(kit: Kit) {
  const { body, p, part, pair, finish } = frame(kit, 'siege', 0.92);
  shell(
    body,
    p,
    [
      [-0.735, 0.428, 0.53, 0.257],
      [-0.195, 0.472, 1.028, 0.418],
      [0.321, 0.431, 0.939, 0.349],
      [0.728, 0.323, 0.279, 0.226],
    ],
    p.slate,
    p.carbon,
    p.cyan
  );
  const spur = makeMesh();
  spar(
    spur,
    p,
    [
      [-0.421, 0.192, 0.117, 0.181, 0.322],
      [-0.137, 0.212, 0.158, 0.247, 0.349],
      [0.063, 0.176, 0.229, 0.264, 0.331],
    ],
    p.white,
    p.slate,
    p.team
  );
  spar(
    spur,
    p,
    [
      [-0.021, 0.189, 0.256, 0.254, 0.284],
      [0.079, 0.053, 0.35, 0.312, 0.191],
      [0.124, 0, 0.215, 0.192],
    ],
    p.team,
    p.ink
  );
  spur.addPrism(0.34, -0.006, 0.173, 6, 0.104, 0.104, 0.271, { ...p.carbon, axis: 'x' });
  spur.addPrism(0.478, -0.006, 0.173, 6, 0.052, 0.069, 0.032, { ...p.gold, axis: 'x', capBottom: false });
  shell(
    spur,
    p,
    [
      [0.026, -0.461, 0.206, 0.138, 0.317],
      [0.354, -0.481, 0.153, 0.098, 0.321],
    ],
    p.carbon,
    p.steel
  );
  for (const s of sides) pair(s > 0 ? 'leg' : 'legRear', [0.384, 0.53, s * 0.429]).merge(spur, { scale: [1, 1, s] });
  const shoulder = makeMesh();
  shell(
    shoulder,
    p,
    [
      [0.214, 0.53, 0.311, 0.262, 0.301],
      [0.538, 0.486, 0.22, 0.172, 0.375],
    ],
    p.steel,
    p.carbon
  );
  mirror(body, shoulder);
  body.addPrism(0, 0.702, -0.063, 8, 0.408, 0.461, 0.146, p.ink);
  body.addPrism(0, 0.764, -0.063, 8, 0.376, 0.402, 0.095, { ...p.cyan, capBottom: false });
  shell(
    body,
    p,
    [
      [0.235, 0.559, 0.426, 0.113],
      [0.707, 0.431, 0.201, 0.102],
    ],
    p.team,
    p.steel,
    p.ice
  );
  const turret = part('turret', [0, 0.797, -0.063]);
  shell(
    turret,
    p,
    [
      [-0.68, 0.104, 0.347, 0.231],
      [-0.226, 0.148, 0.702, 0.382],
      [0.318, 0.079, 0.442, 0.181],
    ],
    p.slate,
    p.carbon,
    p.team
  );
  turret.addPrism(0, 0.201, -0.107, 8, 0.193, 0.193, 0.831, { ...p.steel, axis: 'x' });
  const side = makeMesh();
  spar(
    side,
    p,
    [
      [-0.018, 0, 0.264, 0.521, 0.335],
      [0.268, -0.089, 0.233, 0.467, 0.378],
      [0.501, -0.434, 0.153, 0.256, 0.357],
      [0.682, -0.766, 0.044, 0.092, 0.429],
    ],
    p.team,
    p.white,
    p.ice
  );
  side.addPrism(0.502, 0.193, -0.091, 8, 0.132, 0.163, 0.081, { ...p.ink, axis: 'x' });
  side.addPrism(0.551, 0.193, -0.091, 6, 0.093, 0.11, 0.041, { ...p.gold, axis: 'x' });
  mirror(turret, side);

  // The focusing mirror is a deep, faceted bowl joining the rails at their heel.
  const array = makeMesh();
  array.addPrism(0, 0, 0.018, 12, 0.354, 0.144, 0.229, {
    ...p.glass,
    axis: 'z',
    angleOffset: Math.PI / 12,
    capTop: false,
  });
  function rim(i: number, r: number, z: number): Point {
    const angle = ((i + 0.5) * Math.PI) / 6;
    return [r * Math.cos(angle), r * Math.sin(angle), z];
  }
  for (let i = 0; i < 12; i++) {
    array.addQuad(
      rim(i, 0.108, 0.023),
      rim(i + 1, 0.108, 0.023),
      rim(i + 1, 0.352, 0.158),
      rim(i, 0.352, 0.158),
      i % 3 ? p.blue : p.cyan,
      [0, 0, 1]
    );
  }
  halo(array, [0, 0, 0.14], 0.386, 0.048, 0.085, 12, p.white, p.cyan, p.ink, 'z');
  array.addPrism(0, 0, 0.21, 6, 0.063, 0.178, 0.372, { ...p.cyan, axis: 'z' });
  const rail = makeMesh();
  shell(
    rail,
    p,
    [
      [-0.073, 0, 0.169, 0.183, 0.16],
      [0.536, 0, 0.169, 0.229, 0.235],
      [1.163, 0, 0.117, 0.192, 0.17],
      [1.714, 0, 0.069, 0.099, 0.093],
    ],
    p.white,
    p.slate,
    p.cyan
  );
  shell(
    rail,
    p,
    [
      [0.231, 0.021, 0.077, 0.132, 0.153],
      [0.975, 0.01, 0.054, 0.096, 0.124],
      [1.59, 0, 0.04, 0.066, 0.064],
    ],
    p.cyan,
    p.blue
  );
  for (let i = 0; i < 3; i++)
    rail.addBox(0.233 - 0.017 * i, 0.05, 0.529 + i * 0.153, 0.193, 0.169, 0.076, i === 0 ? p.gold : p.team);
  mirror(array, rail);
  part('barrel', [0, 0.208, -0.167], 'turret').merge(array, 0, 0, 0, -0.477);
  return finish();
}
