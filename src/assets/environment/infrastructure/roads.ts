import { BLINK_MODE } from '../../../engine/meshBuilder.js';
import {
  Workshop,
  ink,
  iron,
  steel,
  concrete,
  porcelain,
  copper,
  brass,
  hull,
  trim,
  primary,
  secondary,
  amber,
  mint,
  light,
  glass,
  beacon,
} from '../workshop.js';
import { type Designs, sides, display, infrastructureScreens, red, vermilion } from './fixtures.js';

function gantry(m: Workshop, express = false) {
  for (const s of sides) {
    const x = s * 1.72;
    m.box(x, 0.14, 0, 0.42, 0.28, 0.56, concrete);
    m.box(x, 1.47, 0, 0.196, 2.46, 0.243, iron);
    m.box(x, 0.59, 0, 0.285, 0.66, 0.323, express ? copper : hull);
    m.box(x, 0.93, 0, 0.283, 0.082, 0.314, secondary);
    m.beam([x, 1.75, 0], [s * 1.22, 2.35, 0], 0.128, express ? trim : steel);
    if (express) {
      m.box(x, 1.92, 0, 0.106, 1.89, 0.315, primary);
      m.box(x, 2.81, 0, 0.314, 0.28, 0.41, hull);
    } else m.box(x, 2.57, 0, 0.26, 0.64, 0.417, trim);
  }
  m.box(0, 2.55, 0, 3.43, 0.69, 0.359, hull);
  m.box(0, 2.926, 0, 3.59, 0.08, 0.544, express ? trim : iron);
  m.box(0, 2.213, 0, 3.11, 0.082, 0.48, express ? secondary : primary);
  // Steel mounting struts supporting the double-sided overhead billboard crown
  for (const sx of [-0.98, 0.98]) m.box(sx, 3.12, 0, 0.11, 0.48, 0.16, steel);
  m.box(0, 3.74, 0, 2.86, 1.48, 0.22, ink);
  for (const screen of infrastructureScreens.highwayGantrySpan) display(m, screen, express ? secondary : primary);
  if (express) {
    for (const x of [-1.05, 0, 1.05]) {
      m.box(x, 2.145, 0, 0.366, 0.139, 0.36, ink);
      m.plate(x, 2.146, 0.184, 0.237, 0.064, x < 0 ? red : mint);
    }
  } else for (let i = 0; i < 6; i++) m.plate((i - 2.5) * 0.502, 2.97, 0, 0.469, 0.431, glass, true);
}

function crosswalk(m: Workshop, tram = false) {
  for (const s of sides) {
    const x = s * 1.55;
    m.box(x, 0.119, 0, 0.34, 0.238, 0.42, concrete);
    m.box(x, 1.345, 0, 0.117, 2.29, 0.171, tram ? trim : hull);
    m.box(x, 0.72, 0, 0.182, 0.73, 0.243, iron);
    m.plate(x, 0.88, 0.125, 0.123, 0.106, s > 0 ? mint : amber);
    m.beam([x, 1.97, 0], [s * 1.164, 2.43, 0], 0.093, tram ? secondary : steel);
    const pod = s * (tram ? 1.07 : 0.684);
    m.box(pod, 2.298, 0, 0.61, 0.314, 0.192, ink);
    m.box(pod, 2.417, 0, 0.643, 0.069, 0.357, tram ? copper : trim);
    for (const dx of [-0.174, 0, 0.174]) {
      m.plate(pod + dx, 2.275, 0.102, 0.12, 0.119, dx === 0.174 ? mint : glass);
    }
    m.box(pod, 2.254, -0.11, 0.413, 0.087, 0.03, amber);
  }
  m.box(0, 2.49, 0, 3.35, 0.14, 0.266, tram ? trim : iron);
  m.box(0, 2.588, 0, 3.13, 0.062, 0.111, tram ? secondary : primary);
  if (tram) {
    m.box(0, 2.338, 0, 0.79, 0.329, 0.2, hull);
    for (const side of sides) m.box(side * 0.15, 2.343, 0, 0.106, 0.104, 0.233, light, 0, 0.785);
  }
}

function suspension(m: Workshop, arched = false) {
  m.course(0, 0, 0, 2.8, 0.26, 1.6, 0.19, concrete);
  for (const s of sides) {
    const x = s * 1.075,
      top = s * (arched ? 0.854 : 1.036);
    m.course(x, 0.26, 0, 0.626, 0.65, 1.12, 0.1, iron);
    m.beam([x, 0.695, 0], [top, 4.74, 0], 0.459, hull);
    for (const side of sides) {
      m.beam([x, 0.88, 0.25 * side], [top, 4.61, 0.25 * side], 0.089, primary);
      m.beam([top, 4.615, 0.298 * side], [x * 1.17, 0.416, 0.658 * side], 0.057, arched ? brass : steel);
      m.box(x * 1.17, 0.367, side * 0.658, 0.161, 0.243, 0.174, arched ? copper : steel);
    }
    m.box(top, 4.67, 0, 0.586, 0.284, 0.708, trim);
    m.box(top, 4.837, 0, 0.342, 0.116, 0.336, ink);
    m.box(top, 4.988, 0, 0.156, 0.206, 0.182, beacon);
    if (arched) {
      m.beam([s * 0.954, 3.08, 0], [0, 4.07, 0], 0.19, trim);
      m.beam([s * 1.03, 0.905, 0], [0, 2.4, 0], 0.164, steel);
    } else {
      m.beam([s * 0.991, 2.581, 0], [0, 3.994, 0], 0.129, steel);
      m.beam([s * 1.064, 1.777, 0], [s * 0.395, 2.44, 0], 0.147, trim);
    }
  }
  m.box(0, 2.45, 0, 2.16, 0.256, 0.584, iron);
  m.box(0, 2.546, 0, 2.18, 0.08, 0.604, arched ? secondary : trim);
  m.box(0, 4.16, 0, 2.075, 0.433, 0.3, trim);
  m.box(0, 3.16, 0, 1.78, 0.94, 0.22, ink);
  for (const screen of infrastructureScreens.bridgeSuspensionPylon) display(m, screen, secondary);
}

export const roads: Designs = {
  highwayGantrySpan: (m) => gantry(m),
  expressLaneGantry: (m) => gantry(m, true),
  highwayTollBooth(m) {
    m.course(0, 0, 0, 2.2, 0.129, 1.85, 0.22, concrete);
    m.course(-0.47, 0.129, -0.042, 1.01, 0.561, 1.25, 0.186, hull);
    m.course(-0.47, 0.69, -0.042, 0.962, 0.6, 1.18, 0.2, glass);
    for (const x of [-0.773, -0.163]) m.box(x, 0.97, 0.541, 0.047, 0.57, 0.069, trim);
    m.box(-0.47, 0.721, 0.591, 0.905, 0.067, 0.248, steel);
    m.plate(-0.469, 0.495, 0.589, 0.514, 0.135, secondary);
    m.course(0.051, 1.293, 0, 2.356, 0.192, 1.488, 0.187, trim);
    m.cells(-0.31, 1.486, -0.05, 1.212, 0.949, 5);
    display(m, infrastructureScreens.highwayTollBooth[0], amber);
    m.box(0.811, 1.534, 0, 0.219, 0.107, 0.205, amber);
    m.box(0.624, 0.446, 0.365, 0.342, 0.639, 0.354, iron);
    m.box(0.624, 0.789, 0.365, 0.226, 0.155, 0.237, mint);
    m.box(0.628, 0.617, -0.391, 0.066, 0.093, 1.293, porcelain);
    for (let i = 0; i < 4; i++) m.box(0.628, 0.617, -0.938 + 0.306 * i, 0.076, 0.106, 0.14, vermilion);
  },
  jerseyBarrierRun(m) {
    m.box(0, 0.242, 0, 2.37, 0.181, 0.285, iron);
    for (const s of sides) {
      const x = 0.69 * s;
      m.addPrism(x, 0.122, 0, 4, 0.823, 0.943, 0.244, { ...concrete, aspectZ: 0.418, capBottom: false });
      m.box(x, 0.402, 0, 1.166, 0.334, 0.304, porcelain);
      for (const dx of [-0.332, 0, 0.332]) m.box(x + dx, 0.45, 0, 0.165, 0.24, 0.321, iron, 0, -s * 0.41);
      m.box(x, 0.555, 0, 0.333, 0.074, 0.334, amber);
    }
    // Leave a flat face for the conditional environmental warning decal.
    m.box(-0.72, 0.421, 0.157, 0.397, 0.425, 0.062, iron);
    m.plate(-0.72, 0.476, 0.193, 0.314, 0.065, amber);
  },
  highwaySoundWall(m) {
    m.course(0, 0, 0, 2.6, 0.197, 0.85, 0.112, concrete);
    for (const x of [-1.12, 0, 1.12]) {
      m.box(x, 1.076, 0, 0.146, 1.802, 0.42, iron);
      m.box(x, 0.454, 0, 0.259, 0.563, 0.608, steel);
    }
    for (const x of [-0.56, 0.56]) {
      m.box(x, 0.98, 0, 1.074, 1.62, 0.24, hull);
      for (let i = 0; i < 5; i++)
        m.box(x, 0.468 + i * 0.254, 0.159, 0.962, 0.165, 0.132, i === 4 ? glass : steel, 0, 0, 0.452);
    }
    m.box(0, 1.833, 0.067, 2.525, 0.177, 0.57, trim, 0, 0, 0.257);
    m.box(0, 1.786, 0.328, 2.42, 0.055, 0.066, primary);
    // Double-sided roadside highway billboard bolted atop the acoustic wall stanchions
    for (const sx of [-0.84, 0.84]) m.box(sx, 2.02, 0, 0.1, 0.44, 0.14, iron);
    m.box(0, 2.58, 0, 2.54, 1.32, 0.16, ink);
    for (const screen of infrastructureScreens.highwaySoundWall) display(m, screen, primary);
  },
  cantileverSignMast(m) {
    m.course(-0.95, 0, 0, 0.72, 0.268, 0.72, 0.116, concrete);
    m.drum(-0.95, 1.652, 0, 0.121, 2.89, iron, 6, 0.191);
    m.box(-0.95, 0.677, 0, 0.366, 0.764, 0.381, hull);
    m.box(-0.95, 0.976, 0, 0.379, 0.098, 0.4, secondary);
    m.beam([-0.95, 1.769, 0], [-0.197, 2.542, 0], 0.14, trim);
    m.box(-0.055, 2.903, 0, 1.961, 0.123, 0.315, trim);
    m.box(0.117, 2.604, -0.023, 1.647, 0.657, 0.268, hull);
    m.box(0.117, 2.472, -0.165, 1.425, 0.089, 0.056, secondary);
    m.box(0.12, 3.48, 0, 2.06, 1.08, 0.16, ink);
    for (const screen of infrastructureScreens.cantileverSignMast) display(m, screen);
    for (const x of [-0.836, 0.74]) m.box(x, 4.06, 0, 0.206, 0.129, 0.143, primary);
  },
  roadsideGuardrail(m) {
    for (const x of [-1.05, -0.35, 0.35, 1.05]) {
      m.box(x, 0.251, -0.017, 0.091, 0.502, 0.117, iron);
      m.box(x, 0.506, -0.017, 0.125, 0.072, 0.139, amber);
    }
    m.box(0, 0.311, 0.05, 2.48, 0.172, 0.053, steel);
    for (const s of sides) {
      m.box(0, 0.307 + s * 0.081, 0.081, 2.477, 0.068, 0.069, porcelain, 0, 0, s * 0.531);
      m.plate(1.1 * s, 0.302, 0.082, 0.205, 0.083, vermilion);
    }
  },
  crosswalkSignalArch: (m) => crosswalk(m),
  tramPrioritySignal: (m) => crosswalk(m, true),
  highwayLightPylon(m) {
    m.drum(0, 0.14, 0, 0.258, 0.28, concrete, 6, 0.36);
    m.drum(0, 1.848, 0, 0.077, 3.196, iron, 6, 0.136);
    m.drum(0, 0.554, 0, 0.175, 0.51, hull, 6, 0.188);
    m.box(0, 3.435, 0, 0.17, 0.15, 0.174, { ...primary, blinkMode: BLINK_MODE.SEQUENTIAL_STROBE });
    for (const s of sides) {
      m.beam([0, 2.733, 0], [s * 0.696, 3.257, 0], 0.105, trim);
      m.beam([0, 3.247, 0], [s * 0.704, 3.246, 0], 0.054, steel);
      m.box(0.773 * s, 3.257, 0, 0.522, 0.148, 0.283, hull);
      m.box(0.814 * s, 3.154, 0, 0.38, 0.076, 0.217, amber);
      m.plate(0.773 * s, 3.335, 0, 0.407, 0.183, glass, true);
    }
  },
  bridgeSuspensionPylon: (m) => suspension(m),
  bridgeDeltaPylon: (m) => suspension(m, true),
  bridgeAbutmentWall(m) {
    m.course(0, 0, 0, 2.8, 0.728, 1.5, 0.115, concrete);
    m.course(0, 0.728, -0.201, 2.543, 0.69, 1.038, 0.126, steel);
    m.box(0, 1.498, -0.139, 2.726, 0.184, 1.17, iron);
    for (const x of [-0.986, 0, 0.986]) {
      m.box(x, 0.729, 0.545, 0.31, 1.405, 0.359, concrete, 0, 0, -0.349);
      m.box(x, 1.353, 0.33, 0.353, 0.214, 0.412, iron);
      m.plate(x, 1.357, 0.542, 0.205, 0.082, amber);
    }
    for (const x of [-0.486, 0.486]) {
      m.addCylinder(x, 0.411, 0.743, 0.19, 0.19, 0.14, 8, { ...iron, axis: 'z' });
      m.addCylinder(x, 0.411, 0.811, 0.127, 0.127, 0.027, 8, { ...ink, axis: 'z' });
      m.plate(x, 1.595, -0.123, 0.684, 0.732, steel, true);
      for (const z of [-0.307, 0.077]) m.plate(x, 1.6, z, 0.606, 0.082, ink, true);
    }
  },
  bridgePierColumn(m) {
    m.drum(0, 0.186, 0, 0.811, 0.372, concrete, 8, 0.98);
    m.drum(0, 0.48, 0, 0.647, 0.217, iron, 8, 0.807);
    m.drum(0, 1.466, 0, 0.423, 1.761, concrete, 8, 0.668);
    m.course(0, 2.335, 0, 2.35, 0.286, 1.069, 0.135, iron);
    m.box(0, 2.655, 0, 2.095, 0.07, 0.906, brass);
    for (const s of sides) {
      m.beam([s * 0.339, 1.308, 0], [s * 0.952, 2.378, 0], 0.26, steel);
      m.box(s * 0.757, 2.793, 0, 0.491, 0.25, 0.707, steel);
      m.plate(s * 0.751, 2.455, 0.54, 0.469, 0.075, amber);
    }
  },
  tunnelPortalArch(m) {
    for (const s of sides) {
      const x = 1.717 * s;
      m.course(x, 0, 0, 0.691, 2.414, 1.54, 0.132, concrete);
      m.box(x, 1.152, 0.721, 0.382, 1.983, 0.117, iron);
      for (let i = 0; i < 5; i++)
        m.box(x, 0.447 + i * 0.31, 0.781, 0.35, 0.132, 0.045, i === 4 ? amber : steel, 0, s * 0.294);
      m.beam([x, 1.644, 0.128], [s * 1.039, 2.426, 0.128], 0.234, trim);
      m.box(s * 1.368, 1.184, 0, 0.063, 1.534, 0.193, amber);
    }
    m.box(0, 2.476, 0, 4.18, 0.618, 1.359, hull);
    m.box(0, 2.816, 0, 3.976, 0.119, 1.41, trim);
    for (const s of sides) {
      m.plate(1.365 * s, 2.88, 0, 0.857, 1.111, iron, true);
      for (let j = -2; j <= 2; j++) m.plate(1.365 * s, 2.884, j * 0.197, 0.721, 0.087, steel, true);
      m.plate(0.727 * s, 2.88, 0, 0.094, 1.031, secondary, true);
    }
    m.box(0, 2.146, 0, 2.634, 0.064, 0.956, amber);
    for (const sx of [-0.84, 0.84]) m.box(sx, 3.04, 0.48, 0.11, 0.42, 0.14, iron);
    m.box(0, 3.52, 0.48, 2.26, 1.18, 0.16, ink);
    for (const screen of infrastructureScreens.tunnelPortalArch) display(m, screen, secondary);
  },
  tunnelRoofVentDeck(m) {
    m.course(0, 0, 0, 2.85, 0.134, 2.45, 0.242, concrete);
    m.plate(0, 0.136, 0, 2.642, 2.079, iron, true);
    for (const x of [-0.71, 0.71]) {
      m.plate(x, 0.141, 0, 1.102, 1.86, ink, true);
      for (let i = 0; i < 8; i++) m.box(x, 0.174, -0.813 + 0.227 * i, 1.034, 0.038, 0.126, steel, 0, 0, 0.214);
      m.box(x, 0.181, 0, 0.07, 0.049, 1.941, copper);
      m.plate(x * 1.61, 0.143, Math.sign(x) * 1.105, 0.187, 0.084, amber, true);
    }
  },
  sectorEdgeBlastPortal(m) {
    // Split thrust portals. A recessed rail and the empty road between
    // the open leaves point all the way through to the opposite approach.
    m.course(0, -0.062, 0, 3.788, 0.226, 2.441, 0.244, concrete);
    m.plate(0, 0.17, 0, 1.896, 2.383, iron, true);
    for (const s of sides) {
      const x = 1.461 * s;
      m.plate(0.8 * s, 0.18, 0, 0.108, 2.394, amber, true);
      m.course(x, 0.153, 0, 0.789, 2.791, 1.708, 0.129, hull);
      m.box(x, 1.496, 0, 0.636, 2.419, 1.87, iron);
      m.box(x, 1.392, 0.961, 0.439, 1.762, 0.062, glass, 0, 0, -0.109);
      for (let i = 0; i < 4; i++) {
        m.box(x, 0.872 + i * 0.407, 1.092, 0.282, 0.125, 0.091, i % 2 ? trim : vermilion, 0, -s * 0.261);
      }
      for (const t of sides) {
        m.beam([x, 0.306, t * 1.148], [x, 2.132, t * 0.578], 0.281, steel);
        m.beam([x, 2.184, t * 0.732], [0.759 * s, 2.927, t * 0.652], 0.196, trim);
      }
      m.box(x, 2.552, 0.943, 0.583, 0.333, 0.307, ink);
      m.box(x, 2.526, 1.114, 0.425, 0.173, 0.091, red);
      m.box(x, 3.213, -0.027, 0.854, 0.921, 1.413, trim);
      m.box(x, 3.727, -0.148, 0.77, 0.145, 1.138, iron);
      m.drum(x, 3.94, 0.156, 0.116, 0.319, { ...amber, blinkMode: BLINK_MODE.BEACON_40CPM }, 6, 0.153);
      m.box(0.988 * s, 1.438, -0.209, 0.177, 2.593, 1.052, ink);
      m.box(0.919 * s, 1.399, 0.228, 0.128, 2.361, 0.104, primary);
      m.box(1.795 * s, 1.247, -0.013, 0.379, 1.291, 0.78, copper);
      m.box(1.986 * s, 1.426, 0.014, 0.046, 0.402, 0.402, red);
    }
    m.box(0, 3.146, 0, 2.647, 0.984, 1.546, iron);
    m.box(0, 2.681, 0.684, 2.476, 0.138, 0.21, primary);
    m.box(0, 3.683, 0, 2.322, 0.129, 1.516, steel);
    m.vent(0, 3.748, 0.033, 1.859, 1.099);
    display(m, { x: 0, y: 3.25, z: 0.88, w: 2.85, h: 0.58, slotType: 'portal' }, red);
  },
};
