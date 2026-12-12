import { ink, iron, steel, porcelain, brass, copper, glass, mint, amber, concrete, solar } from '../workshop.js';
import { type Traces, sides, enamel, patina, grass, lead, marker, ultraviolet, frost } from './details.js';

export const anomaly: Traces = {
  traceSunkenSeal(m) {
    m.drum(0, 0.018, 0, 0.612, 0.261, iron, 8, 0.733);
    m.drum(0, 0.174, 0, 0.431, 0.111, concrete, 8, 0.518);
    m.drum(0, 0.231, 0, 0.348, 0.053, ink, 8, 0.379);
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      m.box(0.476 * Math.cos(a), 0.209, 0.476 * Math.sin(a), 0.168, 0.137, 0.093, i % 2 ? brass : steel, -a);
    }
    m.drum(0, 0.342, 0, 0, 0.241, ultraviolet, 4, 0.226);
    grass(m, -0.521, -0.292, 0.223);
    grass(m, 0.367, 0.429, 0.342);
  },
  traceScoutDrone(m) {
    m.course(-0.022, -0.083, 0.031, 0.561, 0.315, 0.585, 0.109, porcelain);
    m.box(-0.046, 0.285, 0.048, 0.346, 0.156, 0.261, glass);
    m.plate(-0.051, 0.381, 0.034, 0.133, 0.075, mint, true);
    for (const s of sides)
      for (const t of sides) {
        const x = 0.479 * s,
          z = 0.41 * t;
        m.beam([s * 0.128, 0.152, t * 0.163], [x, 0.116, z], 0.078, steel);
        m.drum(x, 0.095, z, 0.122, 0.265, ink, 6, 0.113);
        if (s !== 1 || t !== 1) m.box(x, 0.243, z, 0.479, 0.043, 0.069, patina, 0.73 * t + 0.371 * s);
      }
    grass(m, 0.482, 0.302, 0.267);
  },
  traceIceProbe(m) {
    m.box(0.036, 0.014, 0.031, 0.97, 0.246, 0.712, iron, 0.337);
    m.drum(-0.097, 0.213, 0.097, 0.232, 0.235, steel, 6, 0.306);
    m.drum(-0.097, 0.389, 0.097, 0.144, 0.189, glass, 6, 0.236);
    m.drum(-0.097, 0.524, 0.097, 0.085, 0.128, frost, 6, 0.132);
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3;
      m.addPrism(0.426 * Math.cos(a), 0.126, 0.506 * Math.sin(a), 4, 0, 0.158, 0.442 - 0.054 * (i % 3), {
        ...frost,
        topOffsetX: 0.171 * Math.cos(a),
        topOffsetZ: 0.161 * Math.sin(a),
      });
    }
    m.cells(0.33, 0.155, -0.178, 0.431, 0.473, 3);
    lead(
      m,
      [
        [0.234, 0.231, -0.137],
        [0.072, 0.248, 0.03],
        [-0.116, 0.241, 0.074],
      ],
      copper
    );
  },
  traceRiftSurvey(m) {
    m.drum(0, 0.026, 0, 0.324, 0.187, ink, 6, 0.381);
    m.drum(0, 0.143, 0, 0.194, 0.067, ultraviolet, 6, 0.278);
    for (let i = 0; i < 3; i++) {
      const a = (i * Math.PI * 2) / 3,
        x = 0.477 * Math.cos(a),
        z = 0.477 * Math.sin(a);
      m.beam([x, 0.053, z], [0, 0.063, 0], 0.103, steel);
      m.box(x, 0.19, z, 0.211, 0.564, 0.218, iron, -a, 0.207);
      m.box(x - 0.046 * Math.cos(a), 0.461, z - 0.046 * Math.sin(a), 0.23, 0.085, 0.23, mint, -a, 0.207);
      m.box(x, 0.056, z, 0.439, 0.193, 0.284, brass, -a);
    }
    marker(m, -0.521, 0.328, ultraviolet);
    grass(m, 0.168, -0.491, 0.307);
  },
  traceBuriedSpine(m) {
    const points: [number, number, number][] = [
      [-0.649, 0.02, -0.344],
      [-0.291, 0.267, -0.348],
      [0.171, 0.252, 0.172],
      [0.661, 0.02, 0.41],
    ];
    lead(m, points, iron, 0.147);
    for (let i = -3; i <= 3; i++) {
      const a = i * 0.56;
      m.box(
        0.166 * i,
        0.057 + 0.13 * Math.cos(a),
        0.32 * Math.sin(a),
        0.107,
        0.279,
        0.456,
        i % 2 ? porcelain : patina,
        -0.445,
        i * -0.106
      );
    }
    m.box(0.581, 0.131, 0.399, 0.293, 0.268, 0.247, glass, -0.613);
    m.plate(0.593, 0.269, 0.397, 0.11, 0.085, amber, true);
    grass(m, -0.434, 0.411, 0.35);
    grass(m, 0.304, -0.477, 0.227);
  },
  traceLensShard(m) {
    m.course(-0.061, -0.193, -0.15, 0.819, 0.331, 0.886, 0.143, concrete);
    m.addCylinder(-0.126, 0.227, -0.19, 0.307, 0.266, 0.281, 8, { ...iron, axis: 'z', rot: [-0.94, 0, 0] });
    m.addCylinder(-0.126, 0.338, -0.116, 0.238, 0.254, 0.078, 8, { ...brass, axis: 'z', rot: [-0.94, 0, 0] });
    m.addCylinder(-0.126, 0.396, -0.076, 0.157, 0.211, 0.081, 8, { ...solar, axis: 'z', rot: [-0.94, 0, 0] });
    m.box(0.183, 0.067, 0.449, 0.489, 0.186, 0.302, enamel, -0.375);
    m.box(0.179, 0.125, 0.441, 0.142, 0.126, 0.319, steel, -0.375);
    m.box(0.502, 0.08, -0.293, 0.208, 0.264, 0.596, iron, 0.392, 0.277);
    grass(m, -0.507, 0.286, 0.346);
    grass(m, 0.552, 0.162, 0.318);
  },
};
