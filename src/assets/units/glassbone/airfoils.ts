/** High-speed frames. The bike leans back, the dart rides two forward skis,
 * and the wide Mirage folds its wings outboard of the lift fans. */
import { blade, gem, plate, symmetric } from '../../buildings/glassbone/forms.js';
import { foil, frame, halo, jet, makeMesh, mirror, optic, plume, shell, sides, spar, type Kit } from './facets.js';

export function bike(kit: Kit) {
  const { p, body, part, pair, finish } = frame(kit, 'scout', 0.62);
  // A blue delta behind a bone needle. The hooked wing tips are the widest thing on it.
  const wing = makeMesh();
  plate(
    wing,
    [
      [0.03, 0.66],
      [0.14, 0.4],
      [0.5, -0.2],
      [0.78, -0.42],
      [0.7, -0.72],
      [0.52, -0.52],
      [0.24, -0.46],
      [0.03, -0.62],
    ],
    0.31,
    0.1,
    { top: p.team, rim: p.white, side: p.slate, under: p.ink },
    0.06,
    0.04
  );
  const swept = makeMesh();
  swept.merge(wing, 0, 0, 0, 0, 0, -0.08);
  mirror(body, swept);
  shell(
    body,
    p,
    [
      [-0.64, 0.4, 0.2, 0.2],
      [-0.26, 0.42, 0.34, 0.27],
      [0.3, 0.38, 0.22, 0.2],
      [0.9, 0.31, 0.03, 0.05],
    ],
    p.white,
    p.white,
    undefined,
    p.carbon
  );
  jet(body, p, [0, 0.39, -0.72], 0.3, 0.24, 0.34);
  plume(part('exhaust', [0, 0.38, -0.7]), p, 0, 0.24, 0.26);
  const fin = pair('fin', [0.52, 0.41, -0.426]);
  blade(
    fin,
    [
      [0, -0.05, 0.05, 0.34, 0.09],
      [0.05, 0.12, -0.06, 0.26, 0.07],
      [0.16, 0.36, -0.34, 0, 0.01],
    ],
    p.white,
    p.white,
    { face: [1, 0, 0], back: p.steel, steps: 2 }
  );
  const turret = part('turret', [0, 0.501, -0.074]);
  gem(turret, p.cyanGlass, [0, 0.03, -0.3], [0, 0.02, 0.27], 0.14, { squash: 0.72, belly: 0.35, spin: Math.PI / 6 });
  const barrel = part('barrel', [0, 0.023, 0.182], 'turret');
  gem(barrel, p.violetGlass, [0, -0.01, -0.04], [0, -0.05, 0.86], 0.072, { sides: 5, belly: 0.2 });
  barrel.addPrism(0, -0.012, 0.09, 6, 0.09, 0.1, 0.1, { ...p.gold, axis: 'z' });
  return finish();
}

export function dart(kit: Kit) {
  const { body, p, part, pair, finish } = frame(kit, 'skimmer', 0.76);
  // A pale manta. It is wider than it is long, with a blue keel stripe and raised wing tips.
  plate(
    body,
    symmetric([
      [0, 0.52],
      [0.2, 0.6],
      [0.34, 0.3],
      [0.66, 0.02],
      [0.78, -0.26],
      [0.62, -0.42],
      [0.36, -0.34],
      [0.26, -0.58],
      [0, -0.62],
    ]),
    0.26,
    0.15,
    { top: p.white, side: p.slate, under: p.ink },
    0.075,
    0.08
  );
  shell(
    body,
    p,
    [
      [-0.64, 0.4, 0.24, 0.14],
      [-0.2, 0.44, 0.46, 0.22],
      [0.3, 0.41, 0.3, 0.17],
      [0.66, 0.35, 0.06, 0.05],
    ],
    p.team,
    p.team,
    undefined,
    p.carbon
  );
  const side = makeMesh();
  jet(side, p, [0.36, 0.36, -0.62], 0.24, 0.2, 0.34);
  blade(
    side,
    [
      [0.34, 0.4, 0.18, 0.12, 0.06],
      [0.5, 0.41, -0.06, 0.13, 0.06],
      [0.66, 0.4, -0.3, 0, 0.02],
    ],
    p.team,
    p.team,
    { face: [0, 1, 0], steps: 1 }
  );
  mirror(body, side);
  const plumePair = part('exhaust', [0, 0.36, -0.657]);
  for (const s of sides) plume(plumePair, p, 0.36 * s, 0.2, 0.2);
  const fin = pair('wing', [0.574, 0.37, -0.14]);
  blade(
    fin,
    [
      [0.02, -0.02, 0.02, 0.36, 0.09],
      [0.2, 0.1, -0.1, 0.28, 0.07],
      [0.3, 0.28, -0.4, 0, 0.01],
    ],
    p.team,
    p.white,
    { face: [0.3, 1, 0], back: p.steel, steps: 2, flat: 0.6 }
  );

  const turret = part('turret', [0, 0.51, 0.018]);
  plate(
    turret,
    symmetric([
      [0, 0.2],
      [0.16, 0.1],
      [0.2, -0.14],
      [0, -0.36],
    ]),
    0,
    0.17,
    { top: p.white, side: p.slate },
    0.07,
    0.03
  );
  const barrel = part('barrel', [0, 0.028, 0.122], 'turret');
  // Two short violet emitters set well apart, so the pair reads even from above.
  for (const s of sides) {
    gem(barrel, p.violetGlass, [s * 0.15, 0.01, -0.08], [s * 0.1, -0.05, 0.76], 0.07, { sides: 5 });
    barrel.addPrism(s * 0.145, 0.005, 0.06, 6, 0.085, 0.09, 0.09, { ...p.gold, axis: 'z' });
  }
  barrel.addBeveledBox(0, 0.01, 0, 0.36, 0.1, 0.14, 0.03, p.slate);
  return finish();
}

export function mirage(kit: Kit) {
  const { p, body, part, pair, finish } = frame(kit, 'gunship', 0.78);
  shell(
    body,
    p,
    [
      [-0.701, 0.442, 0.151, 0.204],
      [-0.331, 0.437, 0.628, 0.354],
      [0.198, 0.439, 0.492, 0.304],
      [0.899, 0.391, 0.087, 0.11],
    ],
    p.carbon,
    p.slate,
    p.white
  );
  shell(
    body,
    p,
    [
      [-0.292, 0.541, 0.191, 0.174],
      [0.011, 0.608, 0.271, 0.273],
      [0.436, 0.534, 0.156, 0.146],
      [0.704, 0.45, 0.041, 0.067],
    ],
    p.glass,
    p.blue,
    p.ice
  );
  const shoulder = makeMesh();
  foil(
    shoulder,
    p,
    [
      [0.128, 0.451, 0.027, 1.188, 0.239],
      [0.439, 0.456, 0.014, 0.791, 0.161],
      [0.759, 0.444, -0.172, 0.448, 0.142],
    ],
    p.team,
    p.white,
    p.carbon
  );
  jet(shoulder, p, [0.226, 0.408, -0.706], 0.231, 0.209, 0.765);
  // A forked tail forms a second, steeply inclined chevron from behind.
  spar(
    shoulder,
    p,
    [
      [0.461, -0.408, 0.146, 0.609, 0.239],
      [0.656, -0.528, 0.09, 0.396, 0.321],
      [0.868, -0.836, 0.029, 0.113, 0.502],
    ],
    p.white,
    p.team,
    p.cyan
  );
  shell(
    shoulder,
    p,
    [
      [-0.112, 0.513, 0.121, 0.141, 0.262],
      [0.286, 0.49, 0.096, 0.091, 0.191],
      [0.61, 0.443, 0.033, 0.045, 0.113],
    ],
    p.white,
    p.slate
  );
  mirror(body, shoulder);
  const exhaust = part('exhaust', [0, 0.407, -0.699]);
  for (const s of sides) {
    plume(exhaust, p, s * 0.226, 0.166, 0.181);
    halo(body, [s * 0.611, 0.499, -0.109], 0.245, 0.048, 0.125, 12, p.white, p.cyan, p.ink);
    body.addPrism(s * 0.611, 0.535, -0.109, 12, 0.192, 0.192, 0.021, p.ink);
    const rotor = part(s > 0 ? 'rotorR' : 'rotorL', [s * 0.611, 0.553, -0.109]);
    rotor.addPrism(0, 0.006, 0, 6, 0.054, 0.078, 0.061, p.gold);
    const vane = makeMesh();
    foil(
      vane,
      p,
      [
        [0.044, 0, 0, 0.067, 0.025],
        [0.168, 0.005, -0.04, 0.067, 0.022],
      ],
      p.steel,
      p.white,
      p.cyan
    );
    for (let i = 0; i < 6; i++) rotor.merge(vane, 0, 0, 0, 0, (i * Math.PI) / 3);
  }
  const wing = pair('wing', [0.73, 0.43, -0.15]);
  foil(
    wing,
    p,
    [
      [-0.121, 0.014, 0, 0.569, 0.151],
      [0.139, 0.062, -0.059, 0.497, 0.114],
      [0.485, 0.125, -0.499, 0.172, 0.049],
    ],
    p.carbon,
    p.white,
    p.team
  );
  foil(
    wing,
    p,
    [
      [0.086, 0.081, -0.091, 0.325, 0.133],
      [0.446, 0.137, -0.446, 0.077, 0.042],
    ],
    p.team,
    p.slate,
    p.ice
  );
  const turret = part('turret', [0, 0.301, 0.284]);
  shell(
    turret,
    p,
    [
      [-0.179, -0.018, 0.244, 0.137],
      [0.002, -0.041, 0.489, 0.139],
      [0.197, -0.039, 0.273, 0.109],
    ],
    p.slate,
    p.team,
    p.cyan
  );
  const barrel = part('barrel', [0, -0.049, 0.015], 'turret');
  for (const s of sides) {
    shell(
      barrel,
      p,
      [
        [-0.051, 0, 0.119, 0.119, s * 0.182],
        [0.218, 0, 0.102, 0.097, s * 0.167],
        [0.526, 0.022, 0.063, 0.068, s * 0.135],
      ],
      p.white,
      p.carbon
    );
    optic(barrel, p, [s * 0.135, 0.022, 0.516], 0.046, p.cyan, p.gold);
  }
  return finish();
}
