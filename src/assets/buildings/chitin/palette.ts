import { BLINK_MODE } from '../../../engine/meshBuilder.js';
import type { MaterialDef } from '../../models.js';
import { hexToRgb } from '../../palette.js';

// Keep the living surfaces below the panel-ink threshold. The upper edges of
// the scales carry the team tint, with full primary on the exposed nerves.
function pigment(hex: string, emissive = 0, factionMask = 0): MaterialDef {
  return { color: hexToRgb(hex), specHatch: emissive > 0.15 ? 0.32 : 0.14, emissive, factionMask };
}

export const C = {
  earth: pigment('#504042'),
  loam: pigment('#685054'),
  creep: pigment('#4a2f4e'),
  root: pigment('#7b4469'),
  gum: pigment('#b96575'),
  flesh: pigment('#833f63'),
  throat: pigment('#251025'),
  seam: pigment('#241633'),
  shell: pigment('#4b2f66'),
  // Carapace, brightest on the back. Violet takes the whole team colour, plum is the part
  // shaded by the plate in front, dusk the flank and lilac the rolled lip. Gap is the dark skin between two plates.
  violet: pigment('#b545ee', 0, 1),
  plum: pigment('#8c36c9', 0, 0.55),
  dusk: pigment('#66329f', 0, 0.3),
  lilac: pigment('#f3d6ff', 0, 0.08),
  gap: pigment('#26122f'),
  plate: pigment('#7c4c9c', 0, 0.3),
  ridge: pigment('#b48cd2', 0, 0.2),
  horn: pigment('#a27671'),
  bone: pigment('#d1ad92'),
  ivory: pigment('#ffe4bd'),
  fang: pigment('#ffe1ad', 0.53),
  nerve: { ...pigment('#c842ff', 0.65, 1), blinkMode: BLINK_MODE.PIPELINE_PULSE },
  iris: pigment('#9139ba', 0.32, 0.35),
  orchid: pigment('#ae43d2', 0.42, 0.2),
  pink: pigment('#e47bec', 0.57),
  gleam: pigment('#fff1ff', 1.14),
  moss: pigment('#527922', 0.24),
  acid: pigment('#76c52d', 0.53),
  lime: pigment('#aff74c', 0.66),
  gold: pigment('#ffb62f', 0.89),
  sun: pigment('#ffed8d', 1.15),
  alloy: pigment('#a1b5b8', 0.06),
  glint: pigment('#e5f8f9', 0.24),
};

/** Bright building shell with a shaded skirt. */
export const crust = { top: C.violet, side: C.plum, belly: C.gap };
