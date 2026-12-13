import type { SimEffect, SimBusAudioEvent } from '../simulation.js';

// Salvagers share the repair spark visual. Keep the sound distinct on both host and guest.
export const SCRAP_SPARK = 1;

// These effects already arrive via snapshot FX or the guest's projectile simulation.
// Queue their sounds locally so a repair spark or a hit doesn't need another network event.
export function effectAudio(fx: SimEffect): SimBusAudioEvent | null {
  let kind: string;
  switch (fx.type) {
    case 'impact':
      kind = 'impact_metal';
      break;
    case 'repair_spark':
      kind = fx.variant === SCRAP_SPARK ? 'scrap_sift' : 'repair_weld';
      break;
    case 'airlift':
      kind = 'airlift';
      break;
    case 'pounce_leap':
      kind = 'pounce';
      break;
    case 'sporeling_burst':
    case 'morph_complete':
      kind = 'cocoon_morph';
      break;
    case 'spore_pulse':
      kind = 'sacred_pulse';
      break;
    case 'slag_breach':
      kind = 'slag_breach';
      break;
    case 'explosion':
      // Vehicle and building deaths have their own full combat cues.
      if (fx.destruction !== 'droid') return null;
      kind = 'droid_break';
      break;
    default:
      return null;
  }
  return { kind, wx: fx.x, wz: fx.z, team: fx.team };
}
