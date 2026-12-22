import { BLINK_MODE } from '../../engine/meshBuilder.js';
import {
  Workshop,
  amber,
  brass,
  copper,
  glass,
  ink,
  iron,
  leaf,
  light,
  lime,
  mint,
  moss,
  paint,
  porcelain,
  steel,
  type Paint,
} from '../environment/workshop.js';
import type { DistrictLandmark } from './districtKit.js';

const orchid = paint([0.62, 0.21, 1], 0.86);
const pool = paint([0.11, 0.23, 0.27], 0.09);
const gold = paint([0.85, 0.48, 0.14], 0.1);
const lamp = (color: Paint) => ({ ...color, blinkMode: BLINK_MODE.VALVE_INDICATOR });

// The skirt is part of the same draw as the landmark. Keep the foreground
// flush. Put the tallest pieces behind the building and the lane lights on the sides.
export function forecourt(w: Workshop, id: DistrictLandmark) {
  const sides = [-1, 1];
  switch (id) {
    case 'clutch':
    case 'rootArch':
    case 'nurseryPod':
    case 'harnessRail':
    case 'ventFan':
      for (let i = 0; i < 9; i++) {
        const a = i * 0.698,
          c = Math.cos(a),
          s = Math.sin(a);
        w.beam([0.55 * s, 0.064, 0.55 * c], [s * 2.36, 0.12, 2.36 * c], 0.24, leaf);
        w.beam([s * 2.36, 0.12, 2.36 * c], [s * 3.57 + c * 0.69, 0.051, c * 3.57 - s * 0.69], 0.12, moss);
        w.drum(s * 2.84, 0.13, c * 2.84, 0.54, 0.37, leaf, 5, 0.77);
        for (const dx of [-0.22, 0.13]) {
          const h = 0.56 + 0.27 * (i % 3);
          w.drum(s * 2.84 + dx, 0.13 + h * 0.5, c * 2.84, 0.058, h, dx < 0 ? moss : lime, 5, 0.22);
          w.drum(s * 2.84 + dx, 0.14 + h, c * 2.84, 0.04, 0.24, dx < 0 ? mint : lamp(lime), 5, 0.11);
        }
      }
      return;
    case 'transitNine':
      for (let i = -4; i <= 4; i++) w.box(i, 0.08, 0, 0.39, 0.21, 3.1, iron);
      for (const s of sides) w.box(0, 0.22, s * 0.91, 9.6, 0.17, 0.18, steel);
      w.mast(-3.52, 0, -1.84, 3.7, amber);
      return;
    case 'tideGate':
    case 'glasshouse':
    case 'heliostat':
    case 'skyLift':
    case 'uplink':
      w.drum(0, -0.07, 0, 3.54, 0.21, porcelain, 12, 3.78);
      w.drum(0, 0.055, 0, 3.29, 0.11, pool, 12);
      for (let i = 0; i < 12; i++) {
        const a = (i * Math.PI) / 6;
        w.box(3.41 * Math.sin(a), 0.143, 3.41 * Math.cos(a), 1.52, 0.14, 0.24, i % 3 ? brass : light, a);
      }
      for (const s of sides) {
        w.planter(s * 2.86, 0.12, -1.32, 1.24, 1.18);
        w.drum(s * 2.86, 1.31, -1.32, 0.12, 1.81, leaf, 7, 0.51);
      }
      return;
    case 'streetEye':
    case 'memoryRack':
    case 'signalBox':
    case 'dispensary':
    case 'ringline':
      w.course(0, -0.18, 0, 7.31, 0.25, 4.03, 0.42, ink);
      for (const s of sides) {
        const x = s * 3.12;
        w.box(x, 0.11, 0, 0.22, 0.088, 3.33, s === 1 ? mint : orchid);
        w.course(x, 0.08, -1.68, 0.86, 2.94, 0.86, 0.14, glass);
        for (let i = 0; i < 4; i++) w.box(x, 0.65 + i * 0.68, -1.68, 0.92, 0.19, 0.92, i % 2 ? mint : orchid);
        w.box(x, 0.124, 2.11, 1.19, 0.05, 0.16, light);
        for (let i = 0; i < 5; i++) w.box(s * (0.74 + i * 0.41), 0.067, 2.83, 0.21, 0.083, 1.21, porcelain);
      }
      return;
    default: {
      const nomad = ['roadSchool', 'rigJack', 'roadKitchen', 'deedBooth'].includes(id);
      w.course(0, -0.13, 0, 7.18, 0.21, 4.81, 0.42, nomad ? gold : iron);
      for (const s of sides) {
        const x = s * 3.08;
        w.box(x, 0.18, 0.13, 0.29, 0.22, 3.91, steel);
        for (let i = -2; i <= 2; i++) w.box(x, 0.33, 0.77 * i, 0.34, 0.09, 0.36, i % 2 ? ink : amber);
        if (nomad) {
          for (let i = 0; i < (s === 1 ? 2 : 4); i++) w.drum(x, 0.41 + i * 0.37, -1.62, 0.64, 0.32, ink, 10);
          w.drum(x, 0.26, -0.33, 0.18, 0.28, brass, 7);
        } else {
          w.drum(x, 1.18, -1.67, 0.36, 2.3, copper, 8, 0.54);
          w.drum(x, 2.37, -1.67, 0.41, 0.25, lamp(amber));
          w.drum(x, 2.61, -1.67, 0.42, 0.21, steel);
        }
        for (let i = 0; i < 5; i++)
          w.box(s * (0.66 + i * 0.48), 0.074, 2.84, 0.27, 0.09, 0.7, i % 2 ? steel : brass, s * 0.5);
      }
    }
  }
}
