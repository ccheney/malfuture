import { BLINK_MODE } from '../../../engine/meshBuilder.js';
import { hexToRgb } from '../../palette.js';
import type { MaterialDef, MaterialMap } from '../../models.js';

function finish(hex: string, specHatch = 0.42, emissive = 0, blinkMode = 0): MaterialDef {
  return { color: hexToRgb(hex), specHatch, emissive, factionMask: 0, blinkMode };
}

// Pale bone carries the upper surfaces, blue-violet slate the flanks, and ink only the gaps.
// Cyan glass is power and drive, violet glass is a weapon, amber glass is heat.
export function createGlassbonePalette(M: MaterialMap) {
  return {
    ink: finish('#171b2c', 0.12),
    carbon: finish('#36405f', 0.24),
    slate: finish('#62709b', 0.24),
    deck: finish('#858cab', 0.13),
    steel: finish('#a7b3d2', 0.2),
    white: finish('#f4ecda', 0.2),
    bone: finish('#f0e6d0', 0.14),
    sand: finish('#cdb9a9', 0.14),
    shadow: finish('#3d3b5a', 0.14),
    glass: finish('#1f5f8f', 0.7, 0.16),
    blue: finish('#2c93cf', 0.5, 0.34),
    cyan: finish('#46d6ed', 0.48, 1.05),
    ice: finish('#bcf6ff', 0.48, 0.72),
    beacon: finish('#6ff5ff', 0.5, 1.3, BLINK_MODE.BEACON_40CPM),
    strobe: finish('#aff6ff', 0.45, 1.1, BLINK_MODE.SEQUENTIAL_STROBE),
    flow: finish('#45e3f0', 0.36, 0.95, BLINK_MODE.PIPELINE_PULSE),
    gold: finish('#edb548', 0.4, 0.06),
    amber: finish('#ffcb57', 0.52, 1.1),
    violet: finish('#9a5ff0', 0.5, 0.62),
    pearl: finish('#e2c6ff', 0.5, 0.82),
    vitrix: M.greenGlow,
    team: { ...M.faction1Matte, specHatch: 0.2 },
    accent: M.faction2,
    cyanGlass: {
      light: finish('#c4f7ff', 0.5, 0.55),
      mid: finish('#45cdf0', 0.5, 0.5),
      deep: finish('#1c86cc', 0.5, 0.42),
    },
    violetGlass: {
      light: finish('#ecd2ff', 0.5, 0.55),
      mid: finish('#bd7bff', 0.5, 0.62),
      deep: finish('#8440e6', 0.5, 0.52),
    },
    pearlGlass: {
      light: finish('#fbecff', 0.5, 0.6),
      mid: finish('#dfb4ff', 0.5, 0.62),
      deep: finish('#a968ff', 0.5, 0.58),
    },
    amberGlass: {
      light: finish('#fff0b8', 0.5, 0.6),
      mid: finish('#ffc244', 0.5, 0.6),
      deep: finish('#ee8424', 0.5, 0.5),
    },
  };
}
export type GlassbonePalette = ReturnType<typeof createGlassbonePalette>;

/** The same colours for architecture. Large walls stay clean: above a hatch of 0.15 the paint
 * shader tiles a panel pattern across them. */
export function createArchitecturePalette(M: MaterialMap): GlassbonePalette {
  const p = createGlassbonePalette(M);
  const calm = (paint: MaterialDef): MaterialDef => ({ ...paint, specHatch: Math.min(paint.specHatch ?? 0, 0.14) });
  return {
    ...p,
    carbon: calm(p.carbon),
    slate: calm(p.slate),
    steel: calm(p.steel),
    white: calm(p.white),
    team: calm(p.team) as GlassbonePalette['team'],
  };
}
