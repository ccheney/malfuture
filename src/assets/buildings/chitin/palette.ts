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
  root: pigment('#884d64'),
  gum: pigment('#b96575'),
  flesh: pigment('#864459'),
  throat: pigment('#251025'),
  seam: pigment('#241633'),
  shell: pigment('#402949'),
  plate: pigment('#715478', 0, 0.1),
  ridge: pigment('#9377a3', 0, 0.12),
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
