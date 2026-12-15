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

/** Priority before the client has a listener or fog POV. This affects only the local playback queue. */
function queueRank(cue: SimBusAudioEvent): number {
  switch (cue.kind) {
    case 'announce':
    case 'radar_ping':
    case 'orbital_warning':
    case 'orbital_reentry':
    case 'orbital_impact':
    case 'ion_storm':
    case 'superweapon_ready':
      return 3;
    case 'repair_weld':
    case 'logistics_lock':
    case 'harvest_spark':
    case 'scrap_sift':
    case 'scrap_bolt':
    case 'impact_metal':
    case 'crater_impact':
    case 'unload':
    case 'refinery_cracker_pulse':
    case 'smelter_arc_pour':
    case 'wreckage_fire':
      return 0;
    case 'weapon':
    case 'droid_break':
    case 'drone_launch':
    case 'drone_return':
    case 'logistics_down':
      return 1;
    case 'explosion':
      return cue.size === 'small' || cue.blastKind === 'debris_puff' ? 1 : 2;
    default:
      return 2;
  }
}

/** On overflow, replace the oldest cue at the lowest eligible rank, preserving the other cues' order. */
export function enqueueLocalSound(queue: SimBusAudioEvent[], event: SimBusAudioEvent): void {
  if (queue.length >= 64) {
    let chosen = -1;
    let rank = queueRank(event) + 1;
    for (let i = 0; i < queue.length; i++) {
      const other = queueRank(queue[i]);
      if (other >= rank) continue;
      chosen = i;
      rank = other;
      if (!rank) break;
    }
    if (chosen < 0) return;
    queue.splice(chosen, 1);
  }
  queue.push(event);
}
