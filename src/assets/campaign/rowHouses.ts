import { BLINK_MODE } from '../../engine/meshBuilder.js';
import type { CampaignCommandId } from '../../game/campaign/types.js';
import {
  ink,
  iron,
  steel,
  glass,
  blue,
  light,
  lime,
  moss,
  leaf,
  brass,
  copper,
  porcelain,
  amber,
  cedar,
  paint,
  type Workshop,
} from '../environment/workshop.js';

// Street-facing terraces on the relatively shallow lots beside tram lines.
// One tile deep, with a shared party wall and a projecting awning.
const houses = {
  ironbloom: [iron, copper, amber],
  glassbone: [glass, blue, paint([0.92, 0.37, 0.88], 0.65)],
  chitin: [paint([0.21, 0.12, 0.28]), leaf, lime],
  aurelia: [paint([0.12, 0.2, 0.34]), porcelain, brass],
  rustborn: [iron, cedar, amber],
} as const;

function terrace(w: Workshop, command: CampaignCommandId, tall: boolean) {
  const [wall, rib, neon] = houses[command];
  const floors = tall ? 6 : 3;
  const h = 1.7 + floors * 1.54;
  const hive = command === 'chitin';
  const rounded = hive || command === 'aurelia';
  const crown = { ...neon, blinkMode: BLINK_MODE.VALVE_INDICATOR };
  w.course(0, -0.09, 0, 5.83, 1.83, 1.94, 0.23, wall);
  w.course(0, 1.72, -0.11, 5.5, h - 1.67, 1.67, rounded ? 0.65 : 0.21, wall);
  for (const x of [-1.8, 0, 1.8]) {
    w.plate(x, 0.87, 0.985, 1.48, 1.29, ink);
    w.plate(x, 1.29, 0.991, 1.27, 0.22, x === 0 ? neon : glass);
    w.plate(x - 0.49, 0.55, 0.992, 0.13, 0.87, rib);
  }
  w.box(0, 1.79, 0.65, 5.64, 0.17, 0.79, rib);
  for (let f = 0; f < floors; f++) {
    const y = 2.45 + 1.54 * f;
    for (const side of [-1, 1]) {
      const z = side * 0.84 - 0.11;
      if (hive) {
        for (const x of [-1.6, 0, 1.6]) {
          w.drum(x, y, z * 0.79, 0.58, 1.08, wall, 6, 0.32, 0.6);
          w.drum(x, y + 0.46, z * 0.79, 0.26, 0.32, f + x > 2 ? lime : moss, 6, 0.48, 0.6);
        }
      } else {
        w.plate(0, y, z, 4.58, 0.92, ink);
        for (let i = -2; i <= 2; i++)
          w.plate(i * 0.88, y + 0.1, z + side * 0.012, 0.65, 0.57, (i + f * 3) % 4 === 0 ? light : glass);
      }
    }
    if (f % 2 === 0 || rounded) w.course(0, y + 0.58, -0.01, 5.68, 0.17, 1.98, rounded ? 0.59 : 0.14, rib);
  }
  for (const s of [-1, 1]) {
    const x = s * 2.41;
    if (command === 'ironbloom') {
      w.drum(x, h * 0.53, 0.54, 0.24, h + 0.45, iron, 6);
      for (const y of [2.2, h * 0.69, h]) w.drum(x, y, 0.54, 0.31, 0.26, copper, 6);
      w.drum(x, h * 1.03 + 0.26, 0.54, 0.21, 0.1, crown, 6);
    } else if (command === 'glassbone') {
      w.box(x, h * 0.53, 0.62, 0.14, h - 0.65, 0.17, neon);
      w.box(x - 0.61 * s, h + 0.48, 0, 1.38, 0.87, 1.62, steel);
      w.plate(x - 0.61 * s, h + 0.48, 0.83, 1.17, 0.43, crown);
    } else if (command === 'aurelia') {
      w.drum(x, h * 0.53, 0.58, 0.16, h - 0.6, porcelain, 8);
      w.drum(x, h + 0.37, 0.58, 0.06, 0.87, brass, 6, 0.34);
    } else if (hive) {
      w.drum(x, h * 0.48, 0.52, 0.125, h, leaf, 6, 0.46);
      w.drum(x, h + 0.52, 0.5, 0.68, 1.62, wall, 6, 0.16);
      w.drum(x, h + 1.55, 0.5, 0.07, 0.58, crown, 6, 0.54);
    } else {
      w.beam([x, 2, 0.84], [x - s * 0.87, h, 0.84], 0.17, copper);
      w.box(x * 0.83, h + 0.45, 0, 1.31, 0.81, 1.23, rib);
      w.vent(x * 0.83, h + 0.85, 0, 1.04, 0.74);
    }
  }
  if (hive) w.drum(0, h + 0.64, 0, 0.1, 1.35, moss, 7, 0.92);
  else if (command === 'aurelia') w.course(0, h + 0.02, 0, 3.62, 0.49, 1.5, 0.32, brass);
  else w.cells(0, h + 0.06, 0, 2.44, 1.41, 4);
}
export function rowHouses(command: CampaignCommandId) {
  return { gallery: (w: Workshop) => terrace(w, command, true), market: (w: Workshop) => terrace(w, command, false) };
}
