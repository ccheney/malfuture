import type { Workshop } from '../workshop.js';
import type { WoodlandCollection } from '../woodlands.js';
import {
  bark,
  blade,
  bloom,
  bud,
  fern,
  goldenAngle,
  limb,
  olive,
  petals,
  radial,
  ramp,
  rosette,
  straw,
  turn,
  type Point,
  type Ramp,
} from '../landscape/shapes.js';
import { crown } from '../landscape/trees.js';

const ash = ramp('#181923', '#30272c', '#5e4140', '#ac785a');
const dead = ramp('#3e2d39', '#715047', '#ad8568', '#efd3a0');
const drowned = ramp('#20172a', '#382935', '#675046', '#a18455');
const mildew = ramp('#272132', '#494239', '#85722c', '#c1b342');
const bitter = ramp('#413336', '#72732f', '#b1ba33', '#efde58');
const jelly = ramp('#452c37', '#a03c37', '#e4792e', '#f4c663');
const berry = ramp('#4e1943', '#a52e4c', '#ed413f', '#ffa453');
const orchid = ramp('#653d68', '#9865aa', '#db8ce0', '#ffd9e3');

type Snag = 'gall' | 'bracket' | 'slime' | 'fork' | 'spear' | 'bone';
type Trunk = [Point, Point, Point, Point];
const trunks: Record<Snag, Trunk> = {
  gall: [
    [0.184, 0.823, -0.071],
    [-0.162, 1.52, 0.197],
    [-0.276, 2.191, -0.113],
    [0.114, 2.918, 0.231],
  ],
  bracket: [
    [-0.156, 0.843, 0.147],
    [0.243, 1.508, 0.054],
    [0.164, 2.084, -0.141],
    [0.483, 2.68, -0.024],
  ],
  slime: [
    [0.146, 0.636, 0.052],
    [-0.129, 1.342, -0.319],
    [-0.529, 1.949, -0.196],
    [-0.783, 2.559, -0.304],
  ],
  fork: [
    [-0.231, 0.883, -0.115],
    [0.079, 1.736, 0.09],
    [0.189, 2.53, -0.145],
    [0.839, 3.369, -0.204],
  ],
  spear: [
    [0.023, 0.952, 0.079],
    [0.109, 1.792, -0.095],
    [0.043, 2.99, 0.039],
    [-0.11, 3.949, -0.148],
  ],
  bone: [
    [0.102, 0.643, -0.124],
    [0.521, 1.242, 0.059],
    [0.327, 1.822, 0.113],
    [0.718, 2.547, 0.067],
  ],
};

// Broken ends keep a sliver of pale heartwood. Each split grows from an
// explicit joint on the trunk, so the debris stays connected at every angle.
export function snag(m: Workshop, kind: Snag) {
  const sick = kind === 'gall' || kind === 'bracket' || kind === 'slime';
  const wood = sick ? drowned : kind === 'bone' ? dead : ash;
  const [low, fork, split, tip] = trunks[kind];
  limb(
    m,
    [
      [0, -0.398, 0, 0.331],
      [...low, 0.214],
      [...fork, 0.178],
      [...split, 0.127],
      [...tip, kind === 'bracket' ? 0.106 : 0.042],
    ],
    wood,
    5,
    wood[3]
  );
  const feet = sick ? 3 : 4;
  for (let j = 0; j < feet; j++) {
    const a = (j * turn) / feet + low[0] * 4;
    limb(
      m,
      [
        [...low, 0.127],
        [...radial([0, 0.226, 0], a + 0.248, 0.371), 0.118],
        [...radial([0, -0.101, 0], a, 0.827), 0],
      ],
      wood,
      3
    );
  }
  for (let j = 0; j < (sick ? 4 : 5); j++) {
    const a = low[0] * 6 + j * goldenAngle;
    const origin = [low, fork, fork, split, split][j];
    const reach = kind === 'spear' ? 0.656 : kind === 'slime' ? 0.822 : kind === 'bone' ? 0.963 : 1.021;
    const elbow = radial(origin, a, reach * 0.547, 0.457 + 0.258 * Math.cos(j * 2.651));
    const end = radial(elbow, a + 0.252, reach * 0.425, 0.202 + 0.451 * Math.sin(j * 2.111));
    const splinter = radial(end, a - 0.109, 0.133, 0.352);
    limb(
      m,
      [
        [...origin, 0.096],
        [...elbow, 0.072],
        [...end, 0.04],
        [...splinter, 0],
      ],
      wood,
      3
    );
    limb(
      m,
      [
        [...elbow, 0.041],
        [...radial(elbow, a + 1.251, 0.276, 0.36), 0],
      ],
      wood,
      3
    );
    if (kind === 'slime' || (kind === 'gall' && j % 2 === 0)) {
      blade(m, elbow, a, 0.307, -0.89 - 0.316 * Math.cos(2 * j), 0.157, 0.071, mildew, true);
    }
    if ((kind === 'gall' || kind === 'slime') && j % 2 === 0) {
      blade(m, end, a + 0.128, 0.083, -0.432 - 0.144 * Math.sin(j), 0.124, 0.035, bitter);
    }
    if (kind === 'bracket' && j > 0) {
      blade(m, elbow, a - 0.415, 0.252, -0.516 + 0.224 * Math.cos(2 * j), 0.156, 0.129, mildew, true);
    }
  }
  if (kind === 'gall') {
    crown(m, tip, 0.706, 0.366, mildew, 0.372, 6);
    for (let i = 0; i < 3; i++) bud(m, radial(fork, i * goldenAngle, 0.192, 0.167 * i), 0.166, 0.219, bitter, 3);
  } else if (kind === 'bracket') {
    for (let i = 0; i < 5; i++) {
      const p = [low, low, fork, fork, split][i];
      bud(m, radial(p, 2.325 * i, 0.237, i % 2 ? 0.199 : 0), 0.384, 0.136, jelly, 5);
    }
  } else if (kind === 'slime') {
    bud(m, split, 0.197, 0.286, bitter, 4);
    rosette(m, [0.31, -0.105, 0.194], 0.483, mildew, 4);
  } else if (kind === 'fork') {
    limb(
      m,
      [
        [...fork, 0.139],
        [-0.63, 2.491, 0.025, 0.099],
        [-0.739, 2.809, 0.279, 0.074],
        [-1.112, 3.463, 0.337, 0],
      ],
      wood,
      4
    );
    limb(
      m,
      [
        [-0.63, 2.491, 0.025, 0.073],
        [-1.121, 2.516, 0.085, 0.047],
        [-1.382, 2.927, 0.187, 0],
      ],
      wood,
      3
    );
  } else if (kind === 'spear') {
    for (let i = 0; i < 5; i++) {
      const a = i * goldenAngle;
      limb(
        m,
        [
          [...split, 0.062],
          [...radial(split, a, 0.316, 0.472 + 0.265 * Math.cos(a)), 0],
        ],
        dead,
        3
      );
    }
  } else {
    limb(
      m,
      [
        [0, -0.13, 0, 0.13],
        [-0.34, 0.733, 0.064, 0.12],
        [-0.968, 1.297, -0.307, 0.065],
        [-1.291, 1.332, -0.444, 0.042],
      ],
      wood,
      4,
      wood[3]
    );
    limb(
      m,
      [
        [-0.968, 1.297, -0.307, 0.055],
        [-0.906, 1.878, -0.468, 0],
      ],
      wood,
      3
    );
  }
}

function fallen(m: Workshop, wood: Ramp) {
  limb(
    m,
    [
      [-0.863, -0.047, -0.263, 0.134],
      [-0.204, 0.16, -0.124, 0.166],
      [0.647, 0.142, 0.231, 0.116],
    ],
    wood,
    6,
    wood[3]
  );
  limb(
    m,
    [
      [-0.204, 0.16, -0.124, 0.091],
      [-0.026, 0.326, -0.486, 0.059],
      [0.426, 0.475, -0.628, 0],
    ],
    wood,
    4
  );
  limb(
    m,
    [
      [-0.026, 0.326, -0.486, 0.048],
      [-0.108, 0.608, -0.56, 0],
    ],
    wood,
    3
  );
}

function thicket(m: Workshop, leaves: Ramp) {
  rosette(m, [-0.264, -0.106, -0.103], 0.621, leaves, 7, 0.72);
  rosette(m, [0.299, -0.075, 0.145], 0.394, olive, 5, 0.25);
}

function caps(m: Workshop, c: Ramp) {
  for (let i = 0; i < 4; i++) {
    const a = i * goldenAngle + 0.237,
      p = radial([0, -0.076, 0], a, 0.396);
    const top = radial(p, a, 0.035, 0.295 + i * 0.122);
    limb(
      m,
      [
        [...p, 0.065],
        [...top, 0.035],
      ],
      dead,
      3
    );
    bud(m, top, 0.216, 0.145, c, 6);
  }
}

function flowers(m: Workshop, c: Ramp) {
  rosette(m, [0.283, -0.064, -0.257], 0.355, olive, 5);
  for (let i = 0; i < 2; i++) {
    const p: Point = [i === 0 ? -0.455 : 0.296, 0.297 + 0.185 * i, 0.098];
    limb(
      m,
      [
        [p[0] - 0.076, -0.094, 0.091, 0.041],
        [...p, 0.022],
      ],
      olive,
      3
    );
    bloom(m, p, 0.211, c);
  }
}

function thorn(m: Workshop, wood: Ramp, count = 5) {
  for (let i = 0; i < count; i++) {
    const a = i * goldenAngle + 0.217;
    const start: Point = [0, -0.103, 0];
    const knee = radial(start, a, 0.336, 0.271 + 0.133 * Math.cos(a));
    limb(
      m,
      [
        [...start, 0.072],
        [...knee, 0.038],
        [...radial(knee, a - 0.541, 0.467, 0.224 * Math.sin(a)), 0],
      ],
      wood,
      3
    );
    limb(
      m,
      [
        [...knee, 0.041],
        [...radial(knee, a + 0.321, 0.128, 0.325), 0],
      ],
      wood,
      3
    );
  }
}

export const undergrowth: WoodlandCollection = {
  pine: {
    groveFrostBrush(m) {
      thicket(m, fern);
      for (let i = 0; i < 3; i++) bud(m, [0.126 + i * 0.102, 0.192 + i * 0.034, 0.14], 0.097, 0.091, berry);
    },
    groveWindfall(m) {
      fallen(m, bark);
      rosette(m, [-0.116, -0.06, 0.183], 0.438, fern, 5);
      bud(m, [0.401, 0.083, -0.153], 0.137, 0.161, straw, 5);
    },
  },
  canopy: {
    groveBracken(m) {
      thicket(m, olive);
      for (let i = 0; i < 4; i++)
        blade(
          m,
          [0.313, -0.065, -0.191],
          i * goldenAngle,
          0.374,
          0.516 + 0.322 * Math.cos(i),
          0.132,
          0.239,
          fern,
          true
        );
    },
    groveOchreCaps(m) {
      caps(m, jelly);
      rosette(m, [-0.231, -0.054, 0.309], 0.341, olive, 4);
    },
  },
  orchard: {
    groveDroppedFruit(m) {
      rosette(m, [-0.036, -0.061, 0.129], 0.486, olive, 6);
      for (let i = 0; i < 6; i++)
        bud(m, radial([0, 0.064, 0], i * goldenAngle, 0.41 + 0.177 * Math.cos(i)), 0.131, 0.115, i % 2 ? berry : straw);
    },
    groveClover: (m) => flowers(m, petals),
  },
  dry: {
    groveYucca(m) {
      rosette(m, [0.154, -0.086, 0.081], 0.711, straw, 10);
      rosette(m, [-0.486, -0.063, -0.173], 0.416, olive, 5);
    },
    groveTumblethorn(m) {
      thorn(m, dead);
      rosette(m, [0.328, -0.067, 0.295], 0.253, straw, 5);
    },
  },
  fen: {
    groveRushes(m) {
      for (let i = 0; i < 4; i++) {
        const a = i * goldenAngle;
        const p = radial([0, -0.086, 0], a, 0.433);
        const q = radial(p, a, 0.126, 0.832 + 0.14 * Math.cos(i));
        limb(
          m,
          [
            [...p, 0.037],
            [...q, 0.021],
          ],
          olive,
          3
        );
        bud(m, q, 0.075, 0.168, straw, 3);
        blade(m, p, a, 0.277, 0.537, 0.09, 0.109, fern, true);
        blade(m, p, a - 0.821, 0.273, 0.343, 0.105, 0.148, fern);
      }
    },
    groveSwampKnees(m) {
      for (let i = 0; i < 6; i++) {
        const a = i * goldenAngle;
        const p = radial([0, -0.163, 0], a, 0.36 + 0.252 * Math.sin(i));
        limb(
          m,
          [
            [...p, 0.163],
            [...radial(p, a, 0.118, 0.646 + 0.325 * Math.cos(i)), 0.038],
          ],
          bark,
          4,
          bark[2]
        );
      }
      rosette(m, [0.293, -0.103, 0.078], 0.401, fern, 4);
    },
  },
  rot: {
    groveCarrion(m) {
      fallen(m, drowned);
      for (let i = 0; i < 4; i++)
        bud(m, [0.184 - i * 0.157, 0.284 + i * 0.027, -0.064], 0.186, 0.103, i % 2 === 1 ? bitter : jelly, 5);
    },
    groveBlight(m) {
      caps(m, bitter);
      for (let j = 0; j < 4; j++) blade(m, [0, -0.045, 0], j * goldenAngle, 0.725, 0.195, 0.187, 0.17, mildew);
    },
  },
  scorch: {
    groveCoal(m) {
      fallen(m, ash);
      thorn(m, ash, 4);
    },
    groveSplinters(m) {
      thorn(m, dead);
      limb(
        m,
        [
          [0, -0.188, 0, 0.265],
          [-0.03, 0.516, 0.086, 0.136],
        ],
        ash,
        6,
        dead[2]
      );
      for (let j = 0; j < 4; j++)
        limb(
          m,
          [
            [-0.03, 0.435, 0.085, 0.072],
            [...radial([0, 0.734, 0.087], j * goldenAngle, 0.289, 0.149 * Math.sin(j)), 0],
          ],
          ash,
          3
        );
    },
  },
  coral: {
    groveBluebells(m) {
      for (let i = 0; i < 3; i++) {
        const a = i * goldenAngle;
        const base = radial([0, -0.079, 0], a, 0.276);
        const bend = radial(base, a, 0.153, 0.623 + 0.206 * Math.cos(i * 3.46));
        const bell = radial(bend, a, 0.172, -0.092);
        limb(
          m,
          [
            [...base, 0.03],
            [...bend, 0.026],
            [...bell, 0.023],
          ],
          fern,
          3
        );
        m.drum(...bell, 0.063, 0.193, orchid[2], 5, 0.148);
        blade(m, base, a - 0.7, 0.333, 0.271, 0.084, 0.183, fern, true);
      }
    },
    grovePoppies(m) {
      crown(m, [0, 0.051, 0], 0.772, 0.338, olive, 0.678, 8);
      bloom(m, [-0.36, 0.242, -0.074], 0.259, petals);
      bloom(m, [0.257, 0.268, 0.237], 0.205, orchid);
    },
  },
};
