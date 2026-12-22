/** Tall terrestrial frames. The artillery crouches on four spurs, the null-field
 * projector strides on two reverse knees beneath a spinning segmented crown. */
import { blade, gem, plate, symmetric } from '../../buildings/glassbone/forms.js';
import { frame, halo, makeMesh, mirror, shell, sides, spar, type Kit, type Point } from './facets.js';

export function stalker(kit: Kit) {
  const { p, body, part, pair, finish } = frame(kit, 'empwalker', 0.8);
  body.addPrism(0, 0.835, -0.054, 8, 0.32, 0.2, 0.243, { ...p.slate, aspectZ: 0.78 });
  body.addPrism(0, 0.962, -0.054, 8, 0.24, 0.28, 0.07, p.violet);
  // Blue thighs, gold hocks and long bone shins on wide wedge feet.
  const leg = pair('leg', [0.166, 0.891, -0.056]);
  spar(
    leg,
    p,
    [
      [-0.411, 0.212, 0.17, 0.24, 0.139],
      [-0.209, 0.071, 0.25, 0.34, 0.142],
      [0.03, -0.015, 0.2, 0.22, 0.02],
    ],
    p.team,
    p.slate
  );
  leg.addPrism(0.16, -0.36, 0.169, 8, 0.13, 0.13, 0.29, { ...p.gold, axis: 'x' });
  spar(
    leg,
    p,
    [
      [-0.814, -0.093, 0.11, 0.14, 0.13],
      [-0.533, 0.004, 0.19, 0.27, 0.165],
      [-0.367, 0.177, 0.18, 0.22, 0.16],
    ],
    p.white,
    p.steel
  );
  plate(
    leg,
    [
      [0.14, 0.34],
      [0.28, 0.08],
      [0.24, -0.26],
      [0.04, -0.26],
      [0, 0.08],
    ],
    -0.891,
    0.14,
    { top: p.white, side: p.carbon },
    0.055,
    0.01
  );

  const turret = part('turret', [0, 0.994, -0.054]);
  spar(
    turret,
    p,
    [
      [-0.056, 0, 0.3, 0.3],
      [0.2, 0.05, 0.7, 0.5],
      [0.42, -0.02, 0.56, 0.42],
      [0.62, -0.1, 0.2, 0.2],
    ],
    p.white,
    p.slate
  );
  // A broad blue shield covers the back, which the camera sees as often as the front.
  blade(
    turret,
    [
      [0, -0.04, -0.17, 0.3, 0.1],
      [0, 0.2, -0.27, 0.62, 0.12],
      [0, 0.44, -0.27, 0.56, 0.12],
      [0, 0.67, -0.13, 0.26, 0.12],
    ],
    p.team,
    p.white,
    { across: [-1, 0, 0], back: p.slate, steps: 1, flat: 0.62 }
  );
  // High pauldrons sweep out and back like folded wings.
  const pauldron = makeMesh();
  blade(
    pauldron,
    [
      [0.3, 0.02, 0.06, 0.2, 0.16],
      [0.46, 0.24, 0.06, 0.4, 0.2],
      [0.58, 0.46, -0.06, 0.34, 0.15],
      [0.62, 0.86, -0.34, 0, 0.03],
    ],
    p.team,
    p.white,
    { across: [0, 0, -1], back: p.slate, steps: 2, flat: 0.5 }
  );
  blade(
    pauldron,
    [
      [0.42, 0.18, 0.12, 0.2, 0.16],
      [0.56, -0.04, 0.16, 0.18, 0.13],
      [0.5, -0.3, 0.26, 0, 0.02],
    ],
    p.white,
    p.white,
    { across: [0, 0, 1], back: p.steel, steps: 2 }
  );
  mirror(turret, pauldron);
  const barrel = part('barrel', [0, 0.257, 0.202], 'turret');
  barrel.addPrism(0, 0, 0.02, 8, 0.2, 0.25, 0.16, { ...p.gold, axis: 'z' });
  gem(barrel, p.violetGlass, [0, 0, 0], [0, -0.02, 0.5], 0.17, { belly: 0.3, shoulder: 0.5 });

  const ring = part('ring', [0, 0.702, -0.076], 'turret');
  halo(ring, [0, 0, 0], 0.53, 0.085, 0.07, 16, p.white, p.violet, p.gold);
  const spike = makeMesh();
  gem(spike, p.violetGlass, [0, -0.02, 0.48], [0, 0.1, 0.72], 0.085, { sides: 5, belly: 0.3, shoulder: 0.45 });
  for (let i = 0; i < 6; i++) ring.merge(spike, 0, 0, 0, 0, (i * Math.PI) / 3);
  const core = part('core', [0, 0.74, -0.137], 'turret');
  gem(core, p.violetGlass, [0, -0.13, 0], [0, 0.22, 0], 0.13, { belly: 0.45, shoulder: 0.5 });
  return finish();
}

export function parabola(kit: Kit) {
  const { body, p, part, pair, finish } = frame(kit, 'siege', 0.92);
  shell(
    body,
    p,
    [
      [-0.7, 0.4, 0.5, 0.24],
      [-0.2, 0.44, 0.96, 0.38],
      [0.32, 0.41, 0.88, 0.34],
      [0.74, 0.32, 0.3, 0.2],
    ],
    p.slate,
    p.carbon
  );
  plate(
    body,
    symmetric([
      [0, 0.82],
      [0.2, 0.72],
      [0.48, 0.3],
      [0.5, -0.32],
      [0.28, -0.72],
      [0, -0.78],
    ]),
    0.5,
    0.17,
    { top: p.team, rim: p.white, side: p.slate },
    0.09,
    0.04
  );
  // Four braced legs. The gold knees are the widest points, and the feet are broad wedges.
  const spur = makeMesh();
  spar(
    spur,
    p,
    [
      [-0.421, 0.2, 0.15, 0.2, 0.33],
      [-0.137, 0.22, 0.2, 0.26, 0.35],
      [0.08, 0.18, 0.24, 0.28, 0.34],
    ],
    p.white,
    p.steel
  );
  spar(
    spur,
    p,
    [
      [-0.04, 0.2, 0.27, 0.26, 0.29],
      [0.1, 0.06, 0.34, 0.32, 0.17],
      [0.13, 0, 0.215, 0.2],
    ],
    p.team,
    p.slate
  );
  spur.addPrism(0.35, 0, 0.18, 8, 0.13, 0.13, 0.3, { ...p.gold, axis: 'x' });
  plate(
    spur,
    [
      [0.33, 0.5],
      [0.5, 0.26],
      [0.45, 0.04],
      [0.21, 0.04],
      [0.16, 0.26],
    ],
    -0.53,
    0.15,
    { top: p.white, side: p.carbon },
    0.06,
    0.02
  );
  for (const s of sides) pair(s > 0 ? 'leg' : 'legRear', [0.384, 0.53, s * 0.429]).merge(spur, { scale: [1, 1, s] });
  body.addPrism(0, 0.71, -0.063, 10, 0.42, 0.46, 0.11, p.gold);
  body.addPrism(0, 0.775, -0.063, 10, 0.38, 0.4, 0.05, { ...p.cyan, capBottom: false });
  const turret = part('turret', [0, 0.797, -0.063]);
  plate(
    turret,
    symmetric([
      [0, 0.34],
      [0.28, 0.24],
      [0.4, -0.1],
      [0.26, -0.6],
      [0, -0.7],
    ]),
    0,
    0.2,
    { top: p.white, side: p.slate, under: p.ink },
    0.09,
    0.08
  );
  // Blue trunnion shields either side of the lens. They are cut flat, then stood on edge.
  const shield = makeMesh();
  plate(
    shield,
    [
      [0.02, 0.24],
      [0.24, 0.26],
      [0.5, -0.02],
      [0.62, -0.42],
      [0.3, -0.46],
      [0.02, -0.34],
    ],
    0,
    0.13,
    { top: p.team, rim: p.white, side: p.slate, under: p.carbon },
    0.055,
    0.02
  );
  const side = makeMesh();
  side.merge(shield, { pos: [0.37, 0, 0], rot: [0, 0, -Math.PI / 2], scale: [-1, 1, 1] });
  side.addPrism(0.53, 0.21, -0.107, 8, 0.1, 0.13, 0.09, { ...p.gold, axis: 'x' });
  mirror(turret, side);
  turret.addPrism(0, 0.201, -0.107, 8, 0.15, 0.15, 0.76, { ...p.steel, axis: 'x' });

  // A long violet crystal grows out of the focusing bowl, between two bone tusks.
  const array = makeMesh();
  array.addPrism(0, 0, -0.03, 12, 0.4, 0.2, 0.2, { ...p.white, axis: 'z', capTop: false });
  function rim(i: number, r: number, z: number): Point {
    const angle = (i * Math.PI) / 6;
    return [r * Math.cos(angle), r * Math.sin(angle), z];
  }
  for (let i = 0; i < 12; i++) {
    array.addQuad(
      rim(i, 0.15, 0),
      rim(i + 1, 0.15, 0),
      rim(i + 1, 0.36, 0.09),
      rim(i, 0.36, 0.09),
      i % 3 ? p.blue : p.cyan,
      [0, 0, 1]
    );
  }
  halo(array, [0, 0, 0.09], 0.44, 0.08, 0.09, 12, p.white, p.white, p.steel, 'z');
  gem(array, p.violetGlass, [0, 0, 0], [0, 0, 1.72], 0.2, { belly: 0.14, shoulder: 0.66, neck: 0.62, base: 0.9 });
  for (const z of [0.3, 0.86])
    array.addPrism(0, 0, z, 8, 0.215 - z * 0.03, 0.225 - z * 0.03, 0.1, { ...p.gold, axis: 'z' });
  const tusk = makeMesh();
  blade(
    tusk,
    [
      [0.2, 0, 0.02, 0.26, 0.24],
      [0.37, 0, 0.36, 0.26, 0.2],
      [0.36, 0, 0.82, 0.19, 0.15],
      [0.2, 0, 1.36, 0, 0.03],
    ],
    p.white,
    p.white,
    { face: [0, 1, 0], back: p.steel, steps: 2 }
  );
  mirror(array, tusk);
  part('barrel', [0, 0.208, -0.167], 'turret').merge(array, 0, 0, 0, -0.477);
  return finish();
}
