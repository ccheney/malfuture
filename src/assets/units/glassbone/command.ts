/** Command hulls carry pieces of the faction architecture into the field. */
import { blade, gem, plate, symmetric } from '../../buildings/glassbone/forms.js';
import { frame, halo, jet, makeMesh, mirror, optic, shell, spar, type Kit } from './facets.js';

export function arcology(kit: Kit) {
  const { body, p, part, pair, finish } = frame(kit, 'mcv', 1.05);
  shell(
    body,
    p,
    [
      [-0.993, 0.374, 0.786, 0.4],
      [-0.722, 0.36, 1.35, 0.46],
      [0.28, 0.36, 1.42, 0.46],
      [0.946, 0.331, 0.617, 0.28],
    ],
    p.slate,
    p.carbon
  );
  // A blue manta mantle with a bone rim, split along the spine by the foundry throat.
  const side = makeMesh();
  jet(side, p, [0.6, 0.392, -1.0], 0.42, 0.38, 0.6);
  plate(
    side,
    [
      [0.2, 0.98],
      [0.46, 0.96],
      [0.8, 0.5],
      [0.96, -0.1],
      [0.88, -0.7],
      [0.66, -0.86],
      [0.44, -0.74],
      [0.4, 0.2],
    ],
    0.32,
    0.46,
    { top: p.team, rim: p.white, side: p.slate, under: p.ink },
    0.13,
    0.12,
    0.14
  );
  for (let i = 0; i < 3; i++) side.addBox(0.66, 0.79, -0.3 - 0.13 * i, 0.26, 0.03, 0.06, p.ink);
  gem(side, p.cyanGlass, [0.67, 0.79, -0.08], [0.6, 0.79, 0.4], 0.11, { squash: 0.7, belly: 0.4, spin: Math.PI / 6 });
  optic(side, p, [0.5, 0.33, 0.93], 0.11, p.cyan, p.gold);
  mirror(body, side);
  shell(
    body,
    p,
    [
      [0.1, 0.62, 0.74, 0.4],
      [0.514, 0.58, 0.62, 0.34],
      [1.0, 0.43, 0.34, 0.2],
    ],
    p.white,
    p.white,
    undefined,
    p.carbon
  );
  shell(
    body,
    p,
    [
      [0.3, 0.78, 0.34, 0.16],
      [0.56, 0.72, 0.38, 0.17],
      [0.94, 0.52, 0.2, 0.09],
    ],
    p.cyanGlass.mid,
    p.cyanGlass.deep
  );
  // The seed crystal of a new city rides in a gold socket, held between bone ribs.
  body.addPrism(0, 0.673, -0.231, 10, 0.46, 0.48, 0.2, p.slate);
  body.addPrism(0, 0.79, -0.231, 10, 0.4, 0.44, 0.05, p.gold);
  body.addPrism(0, 0.82, -0.231, 10, 0.35, 0.36, 0.03, p.cyan);
  const tower = part('piston', [0, 0.793, -0.231]);
  tower.addPrism(0, 0.09, 0, 8, 0.2, 0.3, 0.2, { ...p.white, capBottom: false });
  tower.addPrism(0, 0.2, 0, 8, 0.2, 0.22, 0.05, p.gold);
  const arc = pair('fin', [0.332, 0.735, -0.264]);
  for (const [z, w, h] of [
    [0.24, 0.17, 0.56],
    [-0.04, 0.22, 0.74],
    [-0.36, 0.19, 0.6],
  ]) {
    blade(
      arc,
      [
        [0.02, -0.06, z, w, 0.17],
        [0.17, h * 0.4, z * 1.12, w * 1.05, 0.15],
        [0.12, h * 0.82, z * 1.2, w * 0.7, 0.11],
        [-0.1, h, z * 1.24, 0, 0.02],
      ],
      p.white,
      p.white,
      { across: [0, 0, -1], back: p.steel, steps: 2 }
    );
  }
  const crystal = part('crystal', [0, 0.221, 0], 'piston');
  gem(crystal, p.cyanGlass, [0, -0.06, 0], [0, 0.6, 0], 0.235, { belly: 0.34, shoulder: 0.58, neck: 0.8, base: 0.5 });
  halo(crystal, [0, 0.16, 0], 0.34, 0.04, 0.045, 14, p.gold, p.ice, p.gold);
  return finish();
}

export function flatDeck(kit: Kit) {
  const { body, p, part, pair, finish } = frame(kit, 'swarmer', 0.84);
  shell(
    body,
    p,
    [
      [-0.828, 0.349, 0.749, 0.315],
      [-0.567, 0.356, 1.1, 0.4],
      [0.394, 0.361, 1.16, 0.4],
      [0.847, 0.356, 0.602, 0.281],
    ],
    p.slate,
    p.carbon
  );
  const side = makeMesh();
  jet(side, p, [0.474, 0.361, -0.86], 0.34, 0.3, 0.4);
  plate(
    side,
    [
      [0.3, 0.92],
      [0.52, 0.74],
      [0.74, 0.2],
      [0.76, -0.42],
      [0.62, -0.72],
      [0.3, -0.72],
    ],
    0.2,
    0.32,
    { top: p.team, side: p.team, under: p.ink },
    0.05,
    0.12
  );
  mirror(body, side);
  // A high bridge aft leaves two parallel launch lanes and the central recovery ramp clear.
  shell(
    body,
    p,
    [
      [-0.741, 0.5, 0.36, 0.165],
      [0.663, 0.52, 0.36, 0.166],
      [0.9, 0.44, 0.2, 0.1],
    ],
    p.slate,
    p.carbon
  );
  for (let i = 0; i < 5; i++) body.addBox(0, 0.605, -0.217 + i * 0.19, 0.1, 0.025, 0.08, p.ice);
  const turret = part('turret', [0, 0.576, -0.534]);
  spar(
    turret,
    p,
    [
      [-0.044, 0, 0.36, 0.34],
      [0.172, -0.07, 0.25, 0.25],
      [0.316, -0.069, 0.25, 0.25],
    ],
    p.team,
    p.slate
  );
  plate(
    turret,
    symmetric([
      [0, 0.22],
      [0.2, 0.16],
      [0.34, -0.12],
      [0.18, -0.24],
      [0, -0.22],
    ]),
    0.2,
    0.2,
    { top: p.white, side: p.cyanGlass.mid, under: p.ink },
    0.07,
    0.07
  );
  const crest = makeMesh();
  blade(
    crest,
    [
      [0.16, 0.34, -0.1, 0.15, 0.08],
      [0.26, 0.52, -0.2, 0.13, 0.07],
      [0.33, 0.69, -0.44, 0, 0.01],
    ],
    p.team,
    p.white,
    { face: [1, 0.3, 0], back: p.slate, steps: 2 }
  );
  mirror(turret, crest);
  const radar = part('dish', [0, 0.374, -0.064], 'turret');
  radar.addPrism(0, 0.044, 0, 6, 0.06, 0.08, 0.129, p.gold);
  radar.addBeveledBox(0, 0.14, 0, 0.42, 0.1, 0.09, 0.03, p.white);
  radar.addBox(0, 0.14, 0.05, 0.34, 0.05, 0.02, p.cyan);

  // The magazines translate sideways to separate their folded darts for launch.
  const deck = pair('pod', [0.372, 0.576, 0]);
  plate(
    deck,
    [
      [-0.17, 0.78],
      [0.12, 0.84],
      [0.27, 0.56],
      [0.27, -0.56],
      [0.12, -0.78],
      [-0.17, -0.74],
    ],
    -0.05,
    0.15,
    { top: p.team, rim: p.white, side: p.slate, under: p.ink },
    0.05,
    0.04
  );
  for (let i = 0; i < 3; i++) {
    const z = -0.48 + i * 0.46;
    deck.addBox(0.04, 0.104, z + 0.03, 0.3, 0.012, 0.36, p.slate);
    const dart = makeMesh();
    plate(
      dart,
      symmetric([
        [0, 0.27],
        [0.19, -0.1],
        [0.17, -0.19],
        [0, -0.1],
      ]),
      0.03,
      0.075,
      { top: p.white, side: p.steel },
      0.03,
      0.02
    );
    gem(dart, p.violetGlass, [0, 0.105, -0.1], [0, 0.105, 0.22], 0.05, { sides: 4 });
    deck.merge(dart, 0.04, 0.1, z);
    deck.addBox(0.04, 0.16, z - 0.16, 0.09, 0.04, 0.05, p.strobe);
  }
  return finish();
}

// A fork of bone and blue glass, with a row of repair crystals floating in the gap.
export function shardspine(kit: Kit) {
  const { p, body, part, pair, finish } = frame(kit, 'logistics', 0.86);
  const runner = makeMesh();
  plate(
    runner,
    [
      [0.22, 1.18],
      [0.46, 0.86],
      [0.68, 0.3],
      [0.8, -0.3],
      [0.74, -0.8],
      [0.54, -0.96],
      [0.34, -0.74],
      [0.36, -0.2],
      [0.32, 0.4],
    ],
    0.04,
    0.27,
    { top: p.team, rim: p.white, side: p.slate, under: p.ink },
    0.06,
    0.07
  );
  blade(
    runner,
    [
      [0.52, 0.29, -0.78, 0.12, 0.08],
      [0.52, 0.34, -0.5, 0.13, 0.1],
      [0.47, 0.31, -0.1, 0, 0.02],
    ],
    p.white,
    p.white,
    { face: [0, 1, 0], back: p.steel, steps: 1 }
  );
  jet(runner, p, [0.5, 0.18, -0.98], 0.3, 0.22, 0.34);
  mirror(body, runner);
  // One arch joins the runners at the tail and carries the crane spine.
  plate(
    body,
    symmetric([
      [0, -0.42],
      [0.42, -0.36],
      [0.5, -0.62],
      [0.26, -0.84],
      [0, -0.88],
    ]),
    0.14,
    0.26,
    { top: p.white, side: p.slate, under: p.ink },
    0.09,
    0.06
  );
  blade(
    body,
    [
      [0, 0.32, -0.7, 0.24, 0.2],
      [0, 0.56, -0.81, 0.18, 0.18],
      [0, 0.81, -0.73, 0.11, 0.12],
      [0, 0.89, -0.42, 0, 0.03],
    ],
    p.team,
    p.white,
    { across: [1, 0, 0], back: p.slate, steps: 2 }
  );
  body.addBox(0, 0.405, -0.54, 0.34, 0.03, 0.05, p.flow);
  const fins = pair('fin', [0.655, 0.234, -0.54]);
  blade(
    fins,
    [
      [0, 0, 0.06, 0.34, 0.1],
      [0.14, 0.12, -0.1, 0.28, 0.08],
      [0.26, 0.34, -0.42, 0, 0.01],
    ],
    p.white,
    p.white,
    { face: [0.6, 1, 0], back: p.steel, steps: 2 }
  );
  const beds = part('core', [0, 0.283, 0.163]);
  for (const i of [-1, 0, 1]) {
    const z = i * 0.405;
    beds.addPrism(0, -0.06, z, 6, 0.21, 0.13, 0.12, { ...p.slate, angleOffset: 0 });
    beds.addPrism(0, 0.02, z, 6, 0.17, 0.21, 0.05, { ...p.gold, angleOffset: 0 });
    gem(beds, p.cyanGlass, [0, 0.03, z], [0, 0.42 - Math.abs(i) * 0.05, z], 0.14, { belly: 0.34, shoulder: 0.56 });
  }
  return finish();
}

export function apex(kit: Kit) {
  const { p, body, part, finish } = frame(kit, 'leviathan', 1.28);
  // Two disconnected crescent keels curl inwards at the tips, away from the
  // orbital path of the central prisms. Keep the negative space visible from above.
  const arc = makeMesh();
  plate(
    arc,
    [
      [0.12, 1.42],
      [0.62, 1.14],
      [1.06, 0.62],
      [1.24, 0],
      [1.12, -0.66],
      [0.74, -1.12],
      [0.2, -1.32],
      [0.56, -0.88],
      [0.8, -0.44],
      [0.86, 0],
      [0.78, 0.5],
      [0.5, 0.98],
    ],
    0.14,
    0.42,
    { top: p.team, rim: p.white, side: p.slate, under: p.ink },
    0.1,
    0.12
  );
  // Tall bone tusks stand on the keels and lean over the reactor.
  for (const [a, h, w] of [
    [-0.62, 1.0, 0.3],
    [-0.06, 1.3, 0.38],
    [0.5, 1.02, 0.3],
  ]) {
    const tusk = makeMesh();
    blade(
      tusk,
      [
        [0.98, 0.42, 0, w, 0.27],
        [1.2, 0.42 + h * 0.36, 0, w * 1.08, 0.23],
        [1.14, 0.42 + h * 0.74, 0, w * 0.74, 0.16],
        [0.84, 0.42 + h, 0, 0, 0.03],
      ],
      p.white,
      p.white,
      { across: [0, 0, -1], back: p.steel, steps: 2 }
    );
    tusk.addBeveledBox(1.0, 0.56, 0, 0.42, 0.13, w * 1.25, 0.04, p.gold);
    arc.merge(tusk, 0, 0, 0, 0, a);
  }
  jet(arc, p, [0.62, 0.36, -1.12], 0.3, 0.28, 0.36);
  optic(arc, p, [0.5, 0.348, 1.12], 0.12, p.violet, p.gold);
  mirror(body, arc);
  halo(body, [0, 0.4, 0], 0.82, 0.13, 0.16, 24, p.steel, p.cyan, p.slate);
  body.addPrism(0, 0.2, 0, 12, 0.5, 0.3, 0.16, p.slate);
  body.addPrism(0, 0.3, 0, 12, 0.36, 0.44, 0.06, p.cyan);
  const orbit = part('crystal', [0, 0.735, 0]);
  halo(orbit, [0, 0, 0], 0.64, 0.17, 0.12, 18, p.white, p.gold, p.slate);
  for (let i = 0; i < 3; i++) {
    const a = (i * 2 * Math.PI) / 3;
    const pillar = makeMesh();
    gem(pillar, p.violetGlass, [0, 0, 0.55], [0, 1.45, 0.42], 0.19, { belly: 0.2, shoulder: 0.66, neck: 0.8 });
    pillar.addPrism(0, 0.12, 0.54, 6, 0.21, 0.24, 0.13, { ...p.gold, angleOffset: 0 });
    orbit.merge(pillar, 0, 0, 0, 0, a);
  }
  halo(orbit, [0, 0.8, 0], 0.62, 0.07, 0.07, 18, p.gold, p.ice, p.gold);
  // The core stays sealed: a dark crystal banded with gold.
  const cell = part('sealedCore', [0, 2.1, 0]);
  const dark = { light: p.steel, mid: p.slate, deep: p.carbon };
  gem(cell, dark, [0, -0.36, 0], [0, 0.34, 0], 0.27, { base: 0, belly: 0.46, shoulder: 0.56, neck: 0.98 });
  halo(cell, [0, 0, 0], 0.32, 0.06, 0.08, 12, p.gold, p.violet, p.gold);
  return finish();
}
