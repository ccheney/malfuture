/** Convoy crew. The upper body and packed gear turn together at the leather belt. */
import { bar, fold, hand, hull, rig, sides, tooth, type Metal, type Paint, type Shop } from './garage.js';

type Crew = 'droid' | 'engineer' | 'purge' | 'rocket';

function boots(g: ReturnType<typeof rig>, compact: boolean) {
  const { body, p, part } = g;
  const belt = compact ? 0.31 : 0.35;
  hull(body, 0, belt - 0.021, 0, 0.235, 0.107, 0.164, 0.04, p.burntIron);
  body.addBox(0, belt - 0.018, 0.086, 0.087, 0.056, 0.023, p.weldedBrass);
  for (const s of sides) {
    const foot = part('leg' + hand(s), [s * 0.066, belt, 0]);
    const knee = -belt * 0.46;
    bar(foot, [0, 0, 0], [s * 0.021, knee, 0.036], 0.102, p.scrapIron, 0.11);
    bar(foot, [s * 0.021, knee, 0.036], [s * 0.028, -belt + 0.045, -0.012], 0.089, p.burntIron, 0.096);
    fold(
      foot,
      s * 0.027,
      0.113,
      [
        [0.117, -belt],
        [-0.071, -belt],
        [-0.06, -belt + 0.103],
        [0.034, -belt + 0.101],
        [0.118, -belt + 0.063],
      ],
      p.sootIron
    );
    foot.addBox(s * 0.025, knee - 0.021, 0.076, 0.097, 0.103, 0.046, {
      ...(s < 0 ? p.primer : p.rustPlate),
      rot: [0.22, 0, 0],
    });
    foot.addBox(s * 0.027, -belt + 0.032, 0.112, 0.117, 0.046, 0.032, p.corrugatedTin);
  }
  return belt;
}

function mask(m: Metal, p: Paint, type: Crew) {
  // The raised brow and sunken lenses stay visible under the broad kettle hat.
  const sealed = type === 'purge',
    tech = type === 'engineer';
  const y = tech ? 0.399 : 0.41;
  hull(m, 0, y - 0.067, 0.047, 0.191, 0.152, 0.192, 0.043, sealed ? p.ochre : p.scrapIron, 1.06, -0.028);
  hull(m, 0, y - 0.033, 0.068, 0.205, 0.069, 0.204, 0.053, p.sootIron, 0.97);
  for (const s of sides) {
    m.addBox(s * 0.047, y - 0.026, 0.168, 0.075, tech ? 0.047 : 0.031, 0.017, {
      ...(sealed ? p.vitrixSlag : tech ? p.arcCyan : p.weldArc),
      rot: [0, s * 0.14, s * 0.11],
    });
    m.addBox(s * 0.105, y - 0.058, 0.036, 0.046, 0.098, 0.061, s === 1 ? p.zinc : p.rustPlate);
  }
  if (sealed) {
    hull(m, 0, y + 0.013, 0.028, 0.269, 0.109, 0.247, 0.062, p.hazardAmber, 0.74, -0.021, p.ochre);
    m.addCylinder(0, y - 0.106, 0.159, 0.048, 0.052, 0.064, 6, { ...p.oiledSteel, axis: 'z' });
    bar(m, [-0.014, y - 0.106, 0.17], [-0.097, y - 0.145, 0.17], 0.034, p.sootIron);
    bar(m, [-0.097, y - 0.145, 0.17], [-0.152, y - 0.145, -0.133], 0.034, p.sootIron);
    return;
  }
  hull(
    m,
    0,
    y + 0.018,
    0.032,
    tech ? 0.203 : 0.242,
    0.098,
    0.241,
    0.057,
    tech ? p.chalkStencil : p.rustOrange,
    0.72,
    -0.03
  );
  if (tech) {
    // Rat-ear radio cups and the brow-mounted work lamp.
    for (const s of sides) {
      m.addCylinder(s * 0.092, y + 0.066, 0.019, 0.044, 0.05, 0.051, 6, { ...p.weldedBrass, axis: 'x' });
    }
    m.addBox(0, y + 0.028, 0.134, 0.082, 0.063, 0.054, p.hazardAmber);
    m.addBox(0, y + 0.028, 0.164, 0.053, 0.042, 0.013, p.weldArc);
  } else if (type === 'droid') {
    for (let i = 0; i < 3; i++) {
      const z = 0.079 - i * 0.069;
      fold(
        m,
        0,
        0.048,
        [
          [z - 0.051, y + 0.047],
          [z + 0.014, y + 0.05],
          [z - 0.021, y + 0.141 - i * 0.012],
          [z - 0.052, y + 0.116 - i * 0.012],
        ],
        p.ochre
      );
    }
  } else {
    m.addBox(0, y + 0.01, 0.135, 0.243, 0.032, 0.122, { ...p.rustOrange, rot: [-0.093, 0, 0] });
    m.addBox(0.018, y + 0.065, 0.003, 0.044, 0.016, 0.171, p.chalkStencil);
  }
}

function tool(m: Metal, p: Paint, s: number) {
  if (s < 0) {
    // Open-ended spanner, split jaws cranked up above the knuckles.
    bar(m, [0, -0.083, 0.135], [0, 0.08, 0.31], 0.046, p.zinc, 0.049);
    m.addBox(0, 0.087, 0.31, 0.125, 0.052, 0.058, p.weldedBrass);
    for (const t of sides) bar(m, [t * 0.042, 0.091, 0.316], [t * 0.072, 0.148, 0.373], 0.047, p.zinc);
  } else {
    m.addBox(0, -0.058, 0.215, 0.095, 0.105, 0.168, p.rustOrange);
    m.addCylinder(0, -0.044, 0.296, 0.04, 0.06, 0.074, 6, { ...p.oiledSteel, axis: 'z' });
    m.addCylinder(0, -0.044, 0.348, 0.014, 0.026, 0.055, 5, { ...p.arcCyan, axis: 'z' });
  }
}

function gun(m: Metal, p: Paint, type: Crew) {
  if (type === 'rocket') {
    hull(m, 0, 0, 0.009, 0.19, 0.136, 0.425, 0.024, p.scrapIron, 1.03);
    for (const s of sides) {
      const x = s * 0.071;
      m.addCylinder(x, 0.052, 0.047, 0.063, 0.063, 0.482, 7, { ...p.zinc, axis: 'z' });
      m.addCylinder(x, 0.052, 0.28, 0.069, 0.068, 0.043, 7, { ...p.burntIron, axis: 'z' });
      m.addCylinder(x, 0.052, 0.307, 0.044, 0.044, 0.022, 7, { ...p.arcCyan, axis: 'z' });
    }
    m.addBox(0, 0.051, 0.173, 0.243, 0.14, 0.048, p.hazardAmber);
    m.addBox(0, 0.051, -0.132, 0.243, 0.14, 0.072, p.rustOrange);
  } else if (type === 'purge') {
    m.addBox(0, 0, 0.075, 0.115, 0.119, 0.218, p.scrapIron);
    m.addCylinder(0, 0, 0.249, 0.058, 0.054, 0.224, 7, { ...p.zinc, axis: 'z' });
    m.addCylinder(0, 0, 0.341, 0.092, 0.065, 0.105, 8, { ...p.rustOrange, axis: 'z' });
    m.addCylinder(0, 0, 0.389, 0.061, 0.06, 0.031, 7, { ...p.vitrixSlag, axis: 'z' });
    m.addBox(-0.045, 0.042, 0.219, 0.037, 0.042, 0.138, p.weldedBrass);
  } else {
    fold(
      m,
      0,
      0.095,
      [
        [-0.092, -0.042],
        [0.177, -0.045],
        [0.221, 0.016],
        [0.191, 0.063],
        [0.022, 0.069],
        [-0.092, 0.033],
      ],
      p.oiledSteel,
      p.rustPlate
    );
    m.addBox(0, 0.068, 0.058, 0.049, 0.054, 0.086, p.sootIron);
    m.addBox(0, 0.069, 0.103, 0.029, 0.029, 0.015, p.warningRed);
    m.addBox(0, -0.074, 0.085, 0.066, 0.123, 0.064, { ...p.sootIron, rot: [-0.29, 0, 0] });
    m.addCylinder(0, 0.013, 0.28, 0.024, 0.026, 0.229, 6, { ...p.zinc, axis: 'z' });
    m.addBox(0, 0.013, 0.368, 0.076, 0.074, 0.109, p.scrapIron);
    m.addBox(0, 0.013, 0.421, 0.048, 0.046, 0.015, p.sootIron);
  }
}

function crew(shop: Shop, type: Crew) {
  const g = rig(shop),
    { part, p } = g;
  const tech = type === 'engineer',
    sealed = type === 'purge',
    heavy = type === 'rocket';
  const belt = boots(g, tech);
  const m = part(tech ? 'torso' : 'turret', [0, belt, 0]);
  hull(m, 0, 0.14, 0.002, sealed ? 0.3 : 0.25, 0.231, 0.202, 0.049, p.scrapIron, 1.21, 0.02);
  hull(m, 0, 0.172, 0.074, 0.241, 0.16, 0.138, 0.032, tech ? p.oxidizedCopper : p.rustOrangeMatte, 1.17, 0.007);
  m.addBox(-0.033, 0.159, 0.155, 0.034, 0.193, 0.024, { ...p.chalkStencil, rot: [-0.11, 0, 0.46] });
  hull(
    m,
    0,
    0.261,
    0.037,
    0.263,
    0.084,
    0.258,
    0.066,
    sealed ? p.burntIron : tech ? p.rustOrange : p.hazardAmber,
    0.88
  );
  mask(m, p, type);
  for (const s of sides) {
    const x = s * 0.166;
    hull(m, x, 0.206, 0.033, 0.123, 0.133, 0.198, 0.023, s === 1 ? p.rustOrange : p.rustPlate, 0.83, -0.013);
    if (tech) {
      const arm = part('tool' + hand(s), [x, 0.194, 0.037], 'torso');
      bar(arm, [0, 0, 0], [s * 0.035, -0.139, 0.041], 0.084, p.scrapIron);
      bar(arm, [s * 0.035, -0.139, 0.041], [0, -0.081, 0.177], 0.084, p.burntIron, 0.093);
      tool(arm, p, s);
    } else {
      const target: [number, number, number] =
        s === 1 ? [0.153, heavy ? 0.292 : 0.181, 0.145] : [0.086, heavy ? 0.24 : 0.157, 0.278];
      bar(m, [x, 0.211, 0.034], [x + s * 0.032, 0.075, 0.079], 0.09, p.burntIron);
      bar(m, [x + s * 0.032, 0.075, 0.079], target, 0.095, s < 0 ? p.oiledSteel : p.primer, 0.103);
      m.addBox(...target, 0.092, 0.089, 0.082, p.sootIron);
    }
    if (sealed) {
      m.addCylinder(s * 0.092, 0.202, -0.154, 0.091, 0.09, 0.334, 7, { ...p.primer });
      m.addCylinder(s * 0.092, 0.373, -0.154, 0.055, 0.073, 0.074, 7, p.vitrixSlag);
    }
  }
  if (sealed) {
    m.addBox(0, 0.237, -0.163, 0.382, 0.063, 0.188, p.hazardAmber);
  } else {
    hull(m, -0.029, 0.14, -0.127, 0.204, 0.207, 0.122, 0.024, tech ? p.rustOrange : p.burntIron);
    m.addBox(-0.064, 0.149, -0.137, 0.044, 0.23, 0.133, p.tarpCanvas);
    if (tech) {
      m.addBox(-0.031, 0.249, -0.127, 0.22, 0.093, 0.151, p.oiledSteel);
      bar(m, [0.023, 0.23, -0.124], [0.071, 0.429, -0.155], 0.025, p.zinc);
      m.addBox(0.071, 0.43, -0.155, 0.046, 0.052, 0.042, p.strobeAmber);
    } else if (!heavy) {
      for (let i = 0; i < 3; i++)
        tooth(m, [-0.193, 0.248, 0.097 - i * 0.069], [-0.282, 0.318, 0.052 - i * 0.069], 0.075, 0.054, p.zinc);
    }
  }
  if (!tech) gun(part('barrel', heavy ? [0.18, 0.32, 0.112] : [0.123, 0.19, 0.153], 'turret'), p, type);
  return g.finish(type, tech ? 0.38 : type === 'droid' ? 0.36 : 0.42);
}

export function buildCrew(shop: Shop) {
  return {
    droid: crew(shop, 'droid'),
    rocket: crew(shop, 'rocket'),
    engineer: crew(shop, 'engineer'),
    purge: crew(shop, 'purge'),
  };
}
