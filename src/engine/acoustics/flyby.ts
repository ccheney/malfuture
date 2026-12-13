import type { SimProjectile } from '../../game/simulation.js';
import { clamp } from '../math.js';
import type { SpatialListener } from '../audio.js';

type FlightPoint = Pick<SimProjectile, 'x' | 'y' | 'z' | 'type'>;

interface LastSeen {
  x: number;
  z: number;
  at: number;
  passed: boolean;
}

export interface Flyby {
  x: number;
  z: number;
  vx: number;
  vz: number;
  elevation: number;
  level: number;
}

const audibleFlights = new Set(['missile', 'mortar', 'artillery', 'shell']);

/** Estimate the sweep from two consecutive visible observations. Never follow a target or infer a hidden origin. */
export class Flybys {
  private readonly seen = new WeakMap<FlightPoint, LastSeen>();
  private lastTime = -Infinity;
  private next = -Infinity;

  collect(
    projectiles: readonly FlightPoint[],
    time: number,
    listener: SpatialListener,
    visible: (x: number, z: number) => boolean,
    groundAt: (x: number, z: number) => number
  ): Flyby | undefined {
    if (listener.height >= 51 || time < this.next || time <= this.lastTime) return;
    const last = this.lastTime;
    this.lastTime = time;
    const dt = time - last;
    let best: Flyby | undefined;
    for (const p of projectiles) {
      if (!audibleFlights.has(p.type) || !Number.isFinite(p.y)) continue;
      const dx = p.x - listener.x,
        dz = p.z - listener.z;
      const distanceSq = dx * dx + dz * dz;
      if (!(distanceSq <= 13 ** 2) || !visible(p.x, p.z)) continue;
      const sample = this.seen.get(p);
      if (!sample) {
        this.seen.set(p, { x: p.x, z: p.z, at: time, passed: false });
        continue;
      }
      if (sample.passed) continue;
      const vx = (p.x - sample.x) / dt,
        vz = (p.z - sample.z) / dt;
      const contiguous = sample.at === last && dt <= 0.16;
      sample.x = p.x;
      sample.z = p.z;
      sample.at = time;
      if (!contiguous) continue;
      const speedSq = vx * vx + vz * vz;
      if (speedSq < 12 ** 2 || speedSq > 72 ** 2) continue;
      const approach = -(dx * vx + dz * vz) / speedSq;
      if (approach < 0.025 || approach > 0.16) continue;
      const miss = Math.hypot(dx + vx * approach, dz + vz * approach);
      if (miss > 6.5) continue;
      sample.passed = true;
      const level = (1 - miss / 8) * clamp((51 - listener.height) / 24, 0, 1);
      if (level < 0.12 || (best && best.level >= level)) continue;
      best = { x: p.x, z: p.z, vx, vz, elevation: clamp(p.y - groundAt(p.x, p.z), 0.5, 10), level };
    }
    if (best) this.next = time + 1.6;
    return best;
  }
}
