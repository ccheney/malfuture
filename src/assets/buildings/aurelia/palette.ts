/** Sheet 01. Gunmetal under the pearl enamel keeps the thin gold trim readable in shade. */
import { BLINK_MODE } from '../../../engine/meshBuilder.js';
import { hexToRgb } from '../../palette.js';
import type { MaterialDef, MaterialMap } from '../../models.js';

function enamel(hex: string, specHatch: number, emissive = 0): MaterialDef {
  return { color: hexToRgb(hex), specHatch, emissive, factionMask: 0 };
}

export function createAureliaPalette(M: MaterialMap) {
  const solarisSoft = enamel('#299fbc', 0.72, 0.53);
  return {
    pearl: enamel('#dce8f5', 0.52),
    pearlBright: enamel('#e8eff7', 0.58),
    silverPearl: enamel('#bbcde4', 0.62),
    plazaTile: enamel('#8ea7c4', 0.34),
    navy: enamel('#1a2d4a', 0.76),
    navyDeep: enamel('#111f35', 0.72),
    navySlate: enamel('#2d415e', 0.66),
    gold: enamel('#f3ca6c', 0.78, 0.08),
    goldDeep: enamel('#bd8d3b', 0.61, 0.03),
    factionPanel: M.faction1,
    factionGold: M.faction2,
    solarisGlow: enamel('#50e8ff', 0.85, 1.04),
    solarisSoft,
    vitrixGlow: enamel('#15cbbe', 0.73, 0.52),
    bullionGlow: enamel('#ff9946', 0.6, 0.63),
    strobeWarn: { ...enamel('#ffcf4d', 0.55, 1.35), blinkMode: BLINK_MODE.BEACON_40CPM },
    runway: { ...solarisSoft, blinkMode: BLINK_MODE.SEQUENTIAL_STROBE },
    conduit: { ...solarisSoft, blinkMode: BLINK_MODE.PIPELINE_PULSE },
    indicator: { ...solarisSoft, blinkMode: BLINK_MODE.VALVE_INDICATOR },
  };
}

export type AureliaPalette = ReturnType<typeof createAureliaPalette>;
