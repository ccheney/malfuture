/** High-speed frames. The bike leans back, the dart rides two forward skis,
 * and the wide Mirage folds its wings outboard of the lift fans. */
import { foil, frame, halo, jet, makeMesh, mirror, optic, plume, shell, sides, spar, type Kit } from './facets.js';

export function bike(kit: Kit) {
  const { p, body, part, pair, finish } = frame(kit, 'scout', 0.62);
  shell(
    body,
    p,
    [
      [-0.605, 0.345, 0.263, 0.298],
      [-0.271, 0.365, 0.42, 0.361],
      [0.33, 0.352, 0.239, 0.263],
      [0.878, 0.296, 0.082, 0.102],
    ],
    p.slate,
    p.white,
    p.cyan
  );
  const side = makeMesh();
  foil(
    side,
    p,
    [
      [0.117, 0.34, -0.052, 1.213, 0.188],
      [0.301, 0.367, -0.192, 0.743, 0.126],
      [0.662, 0.417, -0.529, 0.238, 0.054],
    ],
    p.team,
    p.white,
    p.ink
  );
  // The two shoulders of the delta part around a dark intake.
  shell(
    side,
    p,
    [
      [-0.565, 0.352, 0.118, 0.108, 0.354],
      [-0.327, 0.393, 0.154, 0.174, 0.244],
      [0.103, 0.405, 0.076, 0.092, 0.125],
    ],
    p.carbon,
    p.slate,
    p.gold
  );
  shell(
    side,
    p,
    [
      [-0.084, 0.287, 0.084, 0.117, 0.147],
      [0.391, 0.301, 0.078, 0.131, 0.135],
      [0.737, 0.295, 0.05, 0.081, 0.067],
    ],
    p.white,
    p.team
  );
  for (const d of [0, 0.066])
    side.addBox(0.377 + d, 0.424 + d * 0.07, -0.345 - d * 0.83, 0.037, 0.038, 0.178, {
      ...p.gold,
      rot: [0.086, 0.376, 0.18],
    });
  mirror(body, side);
  jet(body, p, [0, 0.334, -0.681], 0.334, 0.266, 0.46);
  plume(part('exhaust', [0, 0.334, -0.672]), p, 0, 0.202, 0.164);
  const fin = pair('fin', [0.52, 0.41, -0.426]);
  spar(
    fin,
    p,
    [
      [-0.034, 0, 0.114, 0.326],
      [0.079, -0.066, 0.083, 0.225, 0.049],
      [0.213, -0.27, 0.042, 0.092, 0.149],
    ],
    p.white,
    p.slate,
    p.cyan
  );

  const turret = part('turret', [0, 0.501, -0.074]);
  shell(
    turret,
    p,
    [
      [-0.322, 0.019, 0.16, 0.111],
      [-0.064, 0.065, 0.311, 0.208],
      [0.248, 0.027, 0.152, 0.117],
    ],
    p.glass,
    p.team,
    p.ice
  );
  shell(
    turret,
    p,
    [
      [-0.261, 0.088, 0.079, 0.115],
      [-0.091, 0.144, 0.135, 0.092],
      [0.183, 0.074, 0.041, 0.05],
    ],
    p.carbon,
    p.blue
  );
  const barrel = part('barrel', [0, 0.023, 0.182], 'turret');
  shell(
    barrel,
    p,
    [
      [-0.016, 0, 0.134, 0.129],
      [0.245, -0.018, 0.127, 0.123],
      [0.766, -0.041, 0.059, 0.071],
    ],
    p.team,
    p.carbon,
    p.white
  );
  barrel.addBox(0, 0.02, 0.5, 0.046, 0.041, 0.539, { ...p.cyan, rot: [0.056, 0, 0] });
  optic(barrel, p, [0, -0.041, 0.758], 0.046, p.cyan, p.ink);
  return finish();
}

export function dart(kit: Kit) {
  const { body, p, part, pair, finish } = frame(kit, 'skimmer', 0.76);
  shell(
    body,
    p,
    [
      [-0.584, 0.371, 0.433, 0.274],
      [-0.215, 0.382, 0.722, 0.372],
      [0.213, 0.348, 0.486, 0.319],
      [0.685, 0.257, 0.061, 0.144],
    ],
    p.white,
    p.slate,
    p.blue
  );
  const side = makeMesh();
  foil(
    side,
    p,
    [
      [0.123, 0.354, -0.117, 0.913, 0.228],
      [0.49, 0.338, -0.03, 0.751, 0.124],
      [0.824, 0.382, -0.178, 0.202, 0.08],
    ],
    p.slate,
    p.white,
    p.cyan
  );
  shell(
    side,
    p,
    [
      [-0.608, 0.307, 0.129, 0.163, 0.437],
      [-0.022, 0.309, 0.252, 0.286, 0.449],
      [0.357, 0.305, 0.148, 0.198, 0.37],
      [0.945, 0.235, 0.042, 0.098, 0.207],
    ],
    p.team,
    p.carbon,
    p.cyan
  );
  shell(
    side,
    p,
    [
      [0.012, 0.411, 0.208, 0.125, 0.445],
      [0.29, 0.399, 0.164, 0.108, 0.391],
      [0.725, 0.297, 0.064, 0.077, 0.277],
    ],
    p.white,
    p.slate
  );
  jet(side, p, [0.288, 0.36, -0.667], 0.281, 0.256, 0.673);
  mirror(body, side);
  const plumePair = part('exhaust', [0, 0.36, -0.657]);
  for (const s of sides) plume(plumePair, p, 0.288 * s, 0.21, 0.184);
  const fin = pair('wing', [0.574, 0.37, -0.14]);
  foil(
    fin,
    p,
    [
      [-0.016, 0, 0.021, 0.336, 0.101],
      [0.139, 0.132, -0.14, 0.263, 0.067],
      [0.245, 0.217, -0.439, 0.065, 0.041],
    ],
    p.team,
    p.white,
    p.ink
  );

  const turret = part('turret', [0, 0.51, 0.018]);
  shell(
    turret,
    p,
    [
      [-0.355, 0.082, 0.162, 0.174],
      [-0.126, 0.086, 0.415, 0.239],
      [0.186, 0.052, 0.27, 0.131],
    ],
    p.carbon,
    p.team,
    p.gold
  );
  shell(
    turret,
    p,
    [
      [-0.144, 0.2, 0.123, 0.09],
      [0.137, 0.121, 0.119, 0.065],
    ],
    p.blue,
    p.glass,
    p.cyan
  );
  const barrel = part('barrel', [0, 0.028, 0.122], 'turret');
  const tine = makeMesh();
  shell(
    tine,
    p,
    [
      [-0.042, 0, 0.138, 0.119, 0.096],
      [0.312, -0.026, 0.076, 0.107, 0.115],
      [0.784, -0.091, 0.058, 0.075, 0.048],
    ],
    p.white,
    p.carbon,
    p.cyan
  );
  mirror(barrel, tine);
  shell(
    barrel,
    p,
    [
      [0.142, -0.031, 0.115, 0.105],
      [0.447, -0.052, 0.132, 0.109],
      [0.913, -0.107, 0.037, 0.059],
    ],
    p.cyan,
    p.blue
  );
  barrel.addBox(0, -0.034, 0.257, 0.245, 0.065, 0.076, p.gold);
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
