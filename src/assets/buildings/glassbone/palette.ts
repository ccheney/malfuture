import { BLINK_MODE } from '../../../engine/meshBuilder.js';
import { hexToRgb } from '../../palette.js';
import type { MaterialDef, MaterialMap } from '../../models.js';

function finish(hex: string, specHatch = 0.42, emissive = 0, blinkMode = 0): MaterialDef {
  return { color: hexToRgb(hex), specHatch, emissive, factionMask: 0, blinkMode };
}

// Sheets 01–07 use cool reflective carbon and ceramic. Sheet 08 uses warmer porcelain,
// violet seams and the same dark blue glass in the load-bearing parts of the defenses.
export function createGlassbonePalette(M: MaterialMap) {
  return {
    ink: finish('#111621', 0.24),
    carbon: finish('#252d41', 0.56),
    slate: finish('#46516b', 0.46),
    deck: finish('#555d70', 0.17),
    steel: finish('#8898ab', 0.62),
    white: finish('#dce7f9', 0.5),
    glass: finish('#1e4963', 0.8, 0.18),
    blue: finish('#348bb2', 0.56, 0.32),
    cyan: finish('#46d6ed', 0.48, 1.05),
    ice: finish('#bcf6ff', 0.48, 0.72),
    beacon: finish('#6ff5ff', 0.5, 1.3, BLINK_MODE.BEACON_40CPM),
    strobe: finish('#aff6ff', 0.45, 1.1, BLINK_MODE.SEQUENTIAL_STROBE),
    flow: finish('#45e3f0', 0.36, 0.95, BLINK_MODE.PIPELINE_PULSE),
    gold: finish('#e5b45b', 0.68, 0.08),
    amber: finish('#ffcb57', 0.52, 1.1),
    bone: finish('#eee2c7', 0.32),
    sand: finish('#c2ac98', 0.42),
    shadow: finish('#38374c', 0.28),
    violet: finish('#9265db', 0.55, 0.57),
    pearl: finish('#e2c6ff', 0.52, 0.82),
    vitrix: M.greenGlow,
    team: M.faction1Matte,
    accent: M.faction2,
  };
}
export type GlassbonePalette = ReturnType<typeof createGlassbonePalette>;
