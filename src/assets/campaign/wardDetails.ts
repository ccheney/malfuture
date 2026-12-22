// Small modular objects at street level. Face the building along -Z,
// the free lane along +Z. Each piece has a distinct physical purpose.
import { BLINK_MODE } from '../../engine/meshBuilder.js';
import {
  install,
  ink,
  iron,
  steel,
  copper,
  glass,
  amber,
  brass,
  light,
  blue,
  leaf,
  lime,
  moss,
  concrete,
  porcelain,
  paint,
  mint,
  cedar,
  type Paint,
  type Workshop,
} from '../environment/workshop.js';
import type { ModelMap } from '../models.js';
import type { ChapterSet } from '../../game/map/campaign/chapters/types.js';

const dark = paint([0.14, 0.16, 0.19]);
const oxidized = paint([0.24, 0.31, 0.31]);
const chalk = paint([0.64, 0.61, 0.53]);
const oxide = paint([0.53, 0.23, 0.13]);
type Surface = ChapterSet['surface'];
const finishes: Record<Surface, readonly [Paint, Paint, Paint]> = {
  foundry: [iron, oxide, amber],
  neon: [glass, blue, mint],
  root: [leaf, moss, lime],
  salt: [concrete, porcelain, brass],
  scrap: [cedar, copper, amber],
  harbor: [oxidized, steel, mint],
  rail: [dark, steel, amber],
  quarry: [cedar, iron, brass],
  garden: [moss, porcelain, light],
};

function planter(w: Workshop, base: Paint, organic: boolean) {
  w.course(0, 0.01, 0, 1.65, 0.32, 1.02, 0.18, base);
  w.plate(0, 0.334, 0, 1.41, 0.72, leaf, true);
  for (const [x, z, h] of [
    [-0.43, -0.09, 0.42],
    [0.12, 0.12, 0.81],
    [0.5, -0.16, 0.33],
  ]) {
    w.drum(x, 0.35 + h * 0.38, z, 0.23, h * 0.78, organic ? leaf : moss, 5, 0.35);
    w.drum(x, 0.35 + h * 0.88, z, 0.039, h * 0.44, organic ? lime : leaf, 5, 0.24);
  }
}

export function installWardDetails(models: ModelMap) {
  for (const key of Object.keys(finishes) as Surface[]) {
    const [base, trim, glow] = finishes[key];
    const grove = key === 'root' || key === 'garden';
    const piece = (slot: string, make: (w: Workshop) => void) =>
      install(models, 'campaign_detail_' + key + '_' + slot, make);
    const surface = (slot: string, make: (w: Workshop) => void) =>
      install(models, 'campaign_ground_' + key + '_' + slot, make);
    const paving = key === 'salt' || key === 'harbor' ? paint([0.45, 0.46, 0.44]) : paint([0.265, 0.28, 0.28]);
    surface('stud', (w) => {
      for (const x of [-0.28, 0.28]) {
        w.plate(x, 0.036, 0, 0.21, 0.16, base, true);
        w.plate(x, 0.043, 0.02, 0.1, 0.056, trim, true);
      }
    });
    surface('joint', (w) => {
      w.plate(0, 0.029, 0, 1.95, 0.052, paving, true);
      w.plate(0.82, 0.033, -0.076, 0.08, 0.16, iron, true);
    });
    surface('wear', (w) => {
      if (grove) {
        for (const s of [-1, 1]) {
          w.drum(0.18 * s, 0.092, 0.16 * s, 0.045, 0.23, leaf, 4, 0.21, 0.61);
          w.drum(0.47 * s, 0.073, -0.19 * s, 0.036, 0.18, moss, 4, 0.16, 0.53);
        }
      } else if (key === 'scrap' || key === 'quarry') {
        w.plate(-0.31, 0.041, 0.24, 0.82, 0.12, paving, true);
        w.plate(0.33, 0.042, 0.25, 0.27, 0.1, paving, true);
        w.plate(-0.06, 0.04, -0.24, 1.13, 0.069, paving, true);
      } else if (key === 'salt' || key === 'harbor') {
        w.drum(0, 0.026, 0, 0.54, 0.027, oxidized, 6, 0.54, 0.4);
        w.plate(0.17, 0.044, 0.054, 0.36, 0.047, steel, true);
      } else {
        w.plate(0.18, 0.028, 0, 0.48, 0.063, paving, true);
        w.plate(-0.24, 0.027, 0.116, 0.35, 0.034, paving, true);
        w.plate(0.15, 0.026, 0.22, 0.18, 0.046, paving, true);
      }
    });
    // Service access covers, half-width tactile paving and drain slots.
    surface('hatch', (w) => {
      w.plate(0, 0.044, 0, 1.4, 1.06, base, true);
      w.plate(0, 0.056, 0, 1.19, 0.86, dark, true);
      for (const s of [-1, 1]) w.plate(0.29 * s, 0.067, 0, 0.52, 0.79, trim, true);
      w.plate(0.35, 0.078, 0.15, 0.18, 0.09, base, true);
    });
    surface('curb', (w) => {
      w.box(0, 0.05, 0, 1.96, 0.12, 0.4, base);
      w.plate(0, 0.117, 0.04, 1.78, 0.085, paving, true);
      w.plate(-0.79, 0.13, 0.05, 0.092, 0.074, trim, true);
    });
    surface('drain', (w) => {
      w.plate(0, 0.04, 0, 1.36, 0.36, iron, true);
      for (let j = -3; j <= 3; j++) w.plate(j * 0.182, 0.055, 0, 0.114, 0.27, paving, true);
      w.plate(0, 0.053, -0.2, 1.42, 0.044, paving, true);
    });
    surface('seam', (w) => {
      w.plate(0, 0.032, 0, 1.96, 0.093, paving, true);
      w.plate(0, 0.039, 0.18, 1.96, 0.054, paving, true);
      for (const x of [-0.67, 0.67]) w.plate(x, 0.057, 0.08, 0.065, 0.39, base, true);
    });
    surface('sleeper', (w) => {
      w.plate(0, 0.042, 0, 1.79, 0.31, base, true);
      for (const x of [-0.6, 0.6]) {
        w.plate(x, 0.056, 0, 0.21, 2, trim, true);
        w.plate(x, 0.068, 0, 0.057, 2, steel, true);
      }
    });
    piece('marker', (w) => {
      if (grove) {
        w.drum(0, 0.29, 0, 0.2, 0.63, base, 6, 0.39);
        w.drum(0, 0.83, 0, 0.04, 0.52, glow, 6, 0.24);
        return;
      }
      w.box(0, 0.1, 0, 0.57, 0.21, 0.54, base);
      w.box(0, 0.56, 0, 0.23, 0.89, 0.27, trim);
      w.box(0, 0.89, 0, 0.28, 0.122, 0.31, glow);
    });
    piece('supply', (w) => {
      if (grove) return planter(w, trim, key === 'root');
      w.box(0, 0.14, 0, 1.54, 0.26, 1.18, base);
      for (const s of [-1, 1]) {
        w.box(0.34 * s, 0.58, 0, 0.61, 0.68, 1.06, s === 1 ? trim : steel);
        w.box(0.34 * s, 0.77, 0.54, 0.42, 0.12, 0.05, ink);
        w.box(0.34 * s, 0.94, 0, 0.09, 0.05, 1.1, iron);
      }
    });
    piece('lamp', (w) => {
      w.drum(0, 0.29, 0, 0.18, 0.67, base, 5, 0.29);
      w.box(0, 1.55, 0, 0.105, 2.76, 0.115, iron);
      w.beam([0, 2.86, 0], [0, 3.07, 0.53], 0.11, trim);
      w.box(0, 3.05, 0.76, 0.48, 0.17, 0.82, base);
      w.box(0, 2.91, 0.76, 0.39, 0.13, 0.66, glow);
    });
    piece('rail', (w) => {
      for (const s of [-1, 1]) w.box(s * 0.85, 0.43, 0, 0.12, 0.94, 0.16, base);
      w.box(0, 0.88, 0, 1.99, 0.13, 0.14, trim);
      w.box(0, 0.47, 0, 1.93, 0.073, 0.08, base);
    });
    piece('store', (w) => {
      if (grove) {
        w.drum(0, 0.94, 0, 0.16, 2.1, cedar, 5, 0.32);
        w.drum(0, 2.21, 0, 0.41, 1.49, leaf, 7, 1.07);
        w.drum(0, 3.15, 0, 0.043, 0.52, moss, 6, 0.47);
      } else {
        w.course(0, -0.12, 0, 2.67, 1.87, 1.92, 0.16, base);
        w.course(0, 1.75, 0, 2.94, 0.24, 2.1, 0.22, trim);
        w.plate(0, 1.12, 0.967, 2.18, 0.63, glass);
        w.box(0, 1.44, 1, 0.144, 0.55, 0.065, steel);
        w.plate(0.71, 1.53, 0.98, 0.65, 0.095, glow);
        w.vent(-0.38, 2, 0.03, 1.19, 0.85);
      }
    });
    piece('terminal', (w) => {
      w.box(0, 0.22, 0, 0.92, 0.41, 0.61, base);
      w.box(0, 0.91, 0, 0.66, 1.31, 0.42, trim);
      w.plate(0, 1.15, 0.222, 0.52, 0.51, ink);
      w.plate(0, 1.25, 0.235, 0.41, 0.075, { ...glow, blinkMode: BLINK_MODE.VALVE_INDICATOR });
      w.plate(0, 1.07, 0.235, 0.27, 0.052, chalk);
      w.box(0, 1.61, 0, 0.93, 0.13, 0.66, base);
    });
  }
}
