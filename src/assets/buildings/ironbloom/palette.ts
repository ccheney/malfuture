import { BLINK_MODE } from '../../../engine/meshBuilder.js';
import type { MaterialDef, MaterialMap } from '../../models.js';
import { hexToRgb } from '../../palette.js';

function metal(hex: string, specHatch = 0.45, emissive = 0): MaterialDef {
  return { color: hexToRgb(hex), specHatch, emissive, factionMask: 0 };
}

// Cool shadow planes and bright rolled edges separate overlapping steelwork.
// Reserve team masks for lacquered armor, gantry flanges and safety markings.
export function createIronbloomPalette(M: MaterialMap) {
  return {
    pad: metal('#88898a', 0.04),
    iron: metal('#5e6672', 0.45, 0.075),
    plate: metal('#77818c', 0.45, 0.075),
    rim: metal('#a4a9aa', 0.7),
    steel: metal('#39414e', 0.45, 0.06),
    seam: metal('#232731'),
    black: M.recess,
    bronze: metal('#a06a34'),
    brass: metal('#dda850', 0.6),
    rust: metal('#8f503f'),
    copper: metal('#cb7850', 0.7),
    red: M.faction1,
    gold: M.faction2,
    chalk: M.chalk,
    lava: metal('#ff682a', 0.25, 0.96),
    hot: metal('#ffb84d', 0.28, 1.12),
    pilot: { ...metal('#ff5624', 0.42, 1.22), blinkMode: BLINK_MODE.BEACON_40CPM },
    running: { ...metal('#ffb43d', 0.38, 1.1), blinkMode: BLINK_MODE.SEQUENTIAL_STROBE },
    pulse: { ...metal('#ff8422', 0.26, 1.14), blinkMode: BLINK_MODE.PIPELINE_PULSE },
    liquid: metal('#53b44d', 0.45, 0.46),
    crystal: metal('#a4fc6b', 0.52, 0.85),
    arc: metal('#80ecff', 0.52, 1.12),
    blue: metal('#2995aa', 0.35, 0.58),
  };
}

export type IronbloomPalette = ReturnType<typeof createIronbloomPalette>;
