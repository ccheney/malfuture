import type { SimBusAudioEvent } from '../../game/simulation.js';
import { clamp, WORLD_SIZE } from '../math.js';
import type { SpatialListener } from '../audio.js';

// Surface and magnitude are independent. A routine armor hit and a vehicle loss can both use heavy_armor.
export function blastCue(event: Pick<SimBusAudioEvent, 'size' | 'blastKind' | 'big'>): string | boolean {
  if (event.blastKind === 'heavy_armor' && event.size === 'small' && !event.big) return 'armor_hit';
  return event.blastKind || event.size || !!event.big;
}

export const SHROUD_HEARING_RANGE = 56;
export const FOG_HEARING_RANGE = 92;

// Only primary combat events contribute. Sparks, craters and debris would count a single hit several times.
const battleCues = new Set(['weapon', 'explosion', 'drone_launch', 'emp_shockwave', 'emp_pulse', 'building_collapse']);

/** This is the entire interface between the viewer's fog and the background mix.
 * No positions, entity IDs, factions, weapon classes or hidden geometry cross it. */
export interface BattleActivity {
  shroud: number;
  fog: number;
  direction: number;
  visible: number;
}

export function collectBattleActivity(
  events: readonly SimBusAudioEvent[],
  listener: SpatialListener,
  visible: (x: number, z: number) => boolean,
  explored: (x: number, z: number) => boolean
): BattleActivity {
  const out: BattleActivity = { shroud: 0, fog: 0, direction: 0, visible: 0 };
  const rightX = Math.cos(listener.yaw),
    rightZ = Math.sin(listener.yaw);
  for (const event of events) {
    if (!battleCues.has(event.kind)) continue;
    const x = event.wx ?? event.x;
    const z = event.wz ?? event.z;
    if (typeof x !== 'number' || typeof z !== 'number' || !(x >= 0 && z >= 0 && x < WORLD_SIZE && z < WORLD_SIZE))
      continue;
    const dx = x - listener.x,
      dz = z - listener.z;
    const d2 = dx * dx + dz * dz;
    if (d2 >= FOG_HEARING_RANGE ** 2) continue;
    if (visible(x, z)) {
      out.visible += 1 / (1 + d2 / 1600);
      continue;
    }
    // The primary mix already plays a visible beam endpoint. Do not also sound its hidden origin.
    if (
      event.kind === 'weapon' &&
      Number.isFinite(event.tx) &&
      Number.isFinite(event.tz) &&
      visible(event.tx!, event.tz!)
    )
      continue;
    if (!explored(x, z)) {
      if (d2 < SHROUD_HEARING_RANGE ** 2) out.shroud = Math.min(2, out.shroud + 1);
      continue;
    }
    const right = dx * rightX + dz * rightZ;
    // Broad left / middle / right and two distance bands. Never pass a point to an HRTF or a ray probe.
    const sector = right * right < Math.max(25, d2 * 0.13) ? 0 : Math.sign(right);
    const weight = d2 < 46 ** 2 ? 1 : 0.48;
    out.fog += weight;
    out.direction += weight * sector;
  }
  return out;
}

export interface BattleMix {
  rumble: number;
  reports: number;
  pan: number;
  pressure: number;
}

/** Accumulate over audio time, since guests can receive several simulation steps in a single packet. */
export class BattleEnvelope {
  private lastUpdate = 0;
  private previousHit = -Infinity;
  private rollStart = Infinity;
  private rollEnd = -Infinity;
  private fogStart = Infinity;
  private fog = 0;
  private direction = 0;
  private visible = 0;

  private decay(now: number) {
    const dt = Math.max(0, now - this.lastUpdate);
    if (!dt) return;
    this.lastUpdate = now;
    const fall = Math.exp(-dt / 0.74);
    this.fog *= fall;
    this.direction *= fall;
    this.visible *= fall;
  }

  add(now: number, frame: BattleActivity) {
    this.decay(now);
    if (frame.shroud) {
      // A lone incident does not announce itself. The next time window admits a single fixed rumble.
      if (frame.shroud >= 2 || now - this.previousHit < 1.25) {
        if (now >= this.rollEnd) this.rollStart = Math.floor(now * 3) / 3 + 0.55;
        this.rollEnd = Math.floor(now * 3) / 3 + 1.95;
      }
      this.previousHit = now;
    }
    if (frame.fog) {
      if (this.fog < 0.12) this.fogStart = now + 0.16;
      const total = this.fog + frame.fog;
      this.fog = Math.min(5, total);
      this.direction = (this.direction + frame.direction) * (this.fog / total);
    }
    this.visible = Math.min(16, this.visible + frame.visible);
  }

  mix(now: number, height: number): BattleMix {
    this.decay(now);
    const roll = now >= this.rollStart && now < this.rollEnd ? 1 : 0;
    const fog = now >= this.fogStart && this.fog >= 0.12 ? Math.sqrt(Math.min(1, this.fog / 3)) : 0;
    const zoom = clamp((height - 22) / 78, 0, 1);
    const pressure = clamp((this.visible - 2.5) / 8, 0, 1);
    const reports = Math.max(0.29 * fog, pressure * (0.085 + 0.12 * zoom));
    return {
      rumble: Math.max(roll * 0.235, 0.16 * fog, pressure * (0.105 + 0.08 * zoom)),
      reports,
      pan: fog ? (0.46 * this.direction) / this.fog : 0,
      pressure,
    };
  }
}
