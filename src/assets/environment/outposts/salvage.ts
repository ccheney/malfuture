import { SPIN_PART } from '../../../engine/meshBuilder.js';
import type { CpuMesh, ModelMap } from '../../models.js';
import {
  Workshop,
  install,
  porcelain,
  concrete,
  iron,
  ink,
  steel,
  copper,
  brass,
  blue,
  glass,
  soil,
  moss,
  light,
  amber,
} from '../workshop.js';
import { electric, enamel, red, label, ladder, retrofit, arc } from './fittings.js';

export function buildSalvage(models: ModelMap<CpuMesh>) {
  install(models, 'gantryCrane', (m) => {
    for (const s of [-1, 1]) {
      m.box(0, 0.068, s * 0.933, 2.75, 0.111, 0.17, iron);
      m.box(s * 1.097, 0.222, 0, 0.419, 0.215, 2.065, red);
      m.box(s * 1.012, 2.692, 0, 0.341, 0.224, 0.976, brass);
      for (const d of [-1, 1]) {
        m.beam([s * 1.083, 0.285, d * 0.811], [s * 1.009, 2.71, d * 0.387], 0.175, brass);
        m.addCylinder(s * 1.101, 0.192, d * 0.879, 0.127, 0.127, 0.457, 6, { ...steel, axis: 'x' });
      }
      m.beam([s * 1.064, 1.03, -0.647], [s * 1.022, 2.07, 0.494], 0.095, iron);
      m.box(0, 2.841, s * 0.168, 2.523, 0.293, 0.115, copper);
      m.box(s * 0.975, 2.998, 0, 0.215, 0.148, 0.344, light);
    }
    // Overhung operator pod, travelling tackle and four-point container gripper.
    m.course(-1.023, 2.04, 0.61, 0.634, 0.628, 0.699, 0.11, iron);
    m.box(-1.02, 2.382, 0.614, 0.657, 0.265, 0.62, glass);
    m.plate(-1.02, 2.398, 0.934, 0.43, 0.163, amber);
    ladder(m, 1.078, 0.302, 0.876, 2.482);
    m.box(0.269, 3.098, 0, 0.597, 0.283, 0.591, steel);
    m.vent(0.269, 3.239, 0, 0.472, 0.427);
    for (const s of [-1, 1]) {
      m.beam([0.269 + 0.16 * s, 2.79, 0], [0.269 + 0.365 * s, 1.694, 0], 0.035, ink);
      m.box(0.269 + 0.429 * s, 1.571, 0, 0.095, 0.242, 0.519, red);
    }
    m.box(0.269, 1.67, 0, 1.007, 0.112, 0.48, brass);
    label(m, 'gantryCrane');
  });

  install(models, 'containerStack', (m) => {
    for (let i = 0; i < 4; i++) {
      const c = new Workshop();
      const tint = [brass, enamel, red, blue][i];
      c.box(0, 0, 0, 2.119, 0.677, 0.701, tint);
      for (const x of [-1.015, 1.015]) c.box(x, 0, 0, 0.096, 0.729, 0.753, iron);
      for (let j = -4; j <= 4; j++) {
        c.plate(j * 0.199, 0, 0.355, 0.045, 0.551, iron);
        c.plate(j * 0.199, 0.342, 0, 0.045, 0.6, steel, true);
      }
      c.plate(0.671, 0.147, 0.361, 0.413, 0.116, porcelain);
      c.plate(0.776, 0.148, 0.366, 0.135, 0.048, ink);
      m.merge(
        c,
        [-0.065, 0.316, -0.113, 0.086][i],
        i < 2 ? 0.365 : 1.094,
        [0.41, -0.392, 0.208, -0.586][i],
        0,
        i === 3 ? -0.053 : 0
      );
    }
    label(m, 'containerStack');
  });

  retrofit(models, 'magnetCrane', (m) => {
    label(m, 'magnetCrane');
    const rotating = m.vertexCount;
    for (const s of [-1, 1]) {
      m.beam([s * 0.324, 1.27, -0.412], [s * 0.127, 2.951, 1.794], 0.054, brass);
      m.beam([s * 0.342, 1.268, 0.327], [s * 0.113, 2.512, 1.483], 0.074, red);
      m.beam([s * 0.224, 1.046, 1.648], [0, 1.455, 1.718], 0.032, steel);
    }
    m.box(-0.138, 1.706, -0.191, 1.01, 0.115, 1.14, brass);
    m.vent(-0.324, 1.766, -0.338, 0.442, 0.533);
    m.drum(0, 1.12, 1.72, 0.377, 0.067, copper);
    m.markSpinRange(rotating, SPIN_PART.CRANE_Y, 0, 0);
  });

  // Each scale has a distinct waste stream. Keep the weld point exposed on the large heaps.
  retrofit(models, 'scrapPileSmall', (m) => {
    for (let i = 0; i < 3; i++) {
      const tube = new Workshop();
      tube.addCylinder(0, 0, 0, 0.139, 0.139, 0.895 - i * 0.081, 6, { ...(i === 0 ? blue : copper), axis: 'z' });
      tube.addCylinder(0, 0, 0.45 - i * 0.041, 0.102, 0.102, 0.03, 6, { ...ink, axis: 'z' });
      m.merge(tube, -0.448 + i * 0.211, 0.226 + i * 0.114, 0.071, -0.23, 0.34 - i * 0.157);
    }
  });
  retrofit(models, 'scrapPileMedium', (m) => {
    const fan = new Workshop();
    fan.box(0, 0, 0, 0.68, 0.174, 0.685, enamel);
    fan.drum(0, 0.083, 0, 0.29, 0.05, ink);
    for (let i = 0; i < 5; i++)
      fan.box(
        0.104 * Math.cos(i * 1.257),
        0.145,
        0.104 * Math.sin(i * 1.257),
        0.194,
        0.061,
        0.087,
        steel,
        -i * 1.257 - 0.465
      );
    m.merge(fan, -0.432, 0.489, 0.317, 0.592, 0.38, 0.405);
    m.box(0.62, 0.369, -0.13, 0.38, 0.354, 0.795, porcelain, 0.26, 0.31, 0.442);
  });
  install(models, 'scrapPileLarge', (m) => {
    m.drum(0, 0.21, 0, 0.947, 0.42, iron, 7, 1.425);
    for (let i = 0; i < 6; i++) {
      const a = i * 2.41;
      m.box(
        Math.cos(a) * 0.582,
        0.42 + i * 0.05,
        Math.sin(a) * 0.461,
        1.058,
        0.125,
        0.268,
        [copper, steel, red][i % 3],
        a - 0.823,
        i % 2 ? 0.327 : -0.174
      );
    }
    m.box(0.393, 0.741, 0.323, 0.097, 0.091, 0.094, electric);
    const shell = new Workshop();
    shell.box(0, 0, 0, 1.024, 0.357, 0.637, blue);
    shell.box(0, 0.211, 0.006, 0.761, 0.137, 0.581, ink);
    for (const x of [-0.334, 0.334]) shell.addCylinder(x, -0.125, 0.297, 0.147, 0.147, 0.15, 7, { ...iron, axis: 'z' });
    m.merge(shell, -0.483, 0.719, -0.368, -0.58, 0.272, -0.487);
    m.box(0.524, 0.37, -0.718, 0.89, 0.41, 0.37, copper, 0.784, 0.425);
    m.box(0, 0.55, 0.821, 0.584, 0.397, 0.122, iron);
    label(m, 'scrapPileLarge');
  });

  install(models, 'crushedCarStack', (m) => {
    for (let i = 0; i < 3; i++) {
      const car = new Workshop(),
        tint = [blue, porcelain, red][i];
      car.box(0, 0, 0, 0.974, 0.193, 1.565, tint);
      car.box(0, 0.146, 0, 0.81, 0.127, 0.83, ink, 0, 0, 0.074);
      car.box(0.023, 0.214, 0, 0.864, 0.063, 0.753, tint, 0, 0, 0.084);
      car.plate(0, 0, 0.788, 0.461, 0.1, ink);
      car.box(0, -0.061, 0.781, 0.985, 0.086, 0.108, steel, 0, 0.043 * i);
      for (const s of [-1, 1]) {
        car.box(s * 0.465, -0.039, -0.43, 0.148, 0.196, 0.386, iron, 0, 0, -0.27);
        car.plate(s * 0.333, 0.043, 0.79, 0.173, 0.085, brass);
      }
      m.merge(car, 0, 0.13 + 0.337 * i, 0, 0, [0.104, -0.135, 0.041][i], 0.025 * i);
    }
  });

  retrofit(models, 'landfillMound', (m) => {
    for (let i = 0; i < 9; i++) {
      const a = i * 2.4,
        h = 0.21 + i * 0.085,
        r = 1.254 - h * 0.701;
      m.box(
        r * Math.cos(a),
        h,
        r * Math.sin(a),
        0.47,
        0.194,
        0.269,
        [moss, iron, red, concrete, soil][i % 5],
        0.25 - a,
        i % 2 ? 0.31 : -0.441
      );
    }
    m.addPipe(
      [
        [0.077, 1.481, 0],
        [0.418, 1.481, -0.131],
        [0.552, 0.693, -0.279],
      ],
      0.055,
      5,
      copper
    );
    m.drum(0, 1.812, 0, 0.139, 0.068, ink);
  });

  install(models, 'droneChargingPad', (m) => {
    m.drum(0, 0.062, 0, 1.345, 0.124, iron, 8, 1.48);
    m.drum(0, 0.141, 0, 1.191, 0.034, ink, 8, 1.202);
    for (let i = 0; i < 16; i++) {
      const a = (i * Math.PI) / 8;
      arc(m, 0, 0.163, 0, 0.807, 0.12, a, a + 0.363, i % 4 === 0 ? light : electric);
      arc(m, 0, 0.165, 0, 1.056, 0.105, a, a + 0.181, i % 2 ? steel : brass);
    }
    // Forked copper contacts and offset charger clear the landing circle.
    for (const s of [-1, 1]) m.plate(0.222 * s, 0.17, 0, 0.121, 0.66, copper, true);
    m.plate(0, 0.171, 0, 0.329, 0.091, electric, true);
    const charger = new Workshop();
    charger.course(0, 0, 0, 0.474, 0.848, 0.327, 0.052, steel);
    charger.box(0, 0.814, 0, 0.468, 0.152, 0.335, iron);
    charger.plate(0, 0.892, 0, 0.316, 0.167, electric, true);
    for (const h of [0.228, 0.331, 0.434]) charger.plate(0, h, 0.17, 0.244, 0.054, electric);
    m.merge(charger, 1.052, 0.141, 0.008, 0, -Math.PI / 4);
    label(m, 'droneChargingPad');
  });
}
