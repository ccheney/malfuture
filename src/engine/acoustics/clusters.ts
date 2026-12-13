import type { SpatialListener } from '../audio.js';

interface CombatGroup {
  kind: 'weapon' | 'explosion';
  cue: string | boolean;
  faction: string;
  x: number;
  z: number;
  count: number;
  score: number;
}

const loudShots = new Set(['prism', 'rail', 'mortar', 'artillery', 'shell', 'emp', 'emp_pulse']);
const loudBlasts = new Set([
  'big',
  'large',
  'massive',
  'heavy_armor',
  'air_impact',
  'fuel_thermobaric',
  'building_collapse',
  'crystal_vitrix',
  'crystal',
  'emp',
  'emp_plasma',
]);

/** Reduce a single visible volley before any graph creation. Use a real visible member, never a centroid in fog. */
export class CombatClusters {
  private readonly groups = new Map<string, CombatGroup>();
  private readonly ear: SpatialListener;

  constructor(ear: SpatialListener) {
    this.ear = ear;
  }

  add(kind: CombatGroup['kind'], cue: string | boolean, x: number, z: number, faction: string): void {
    const dx = x - this.ear.x,
      dz = z - this.ear.z;
    const d2 = dx * dx + dz * dz;
    const blast = kind === 'explosion';
    const heavy = cue === true || (blast ? loudBlasts : loudShots).has(String(cue));
    const range = blast ? (heavy ? 196 : 88) : heavy ? 164 : 70;
    if (!(d2 < range * range)) return;
    const cell = d2 > 42 * 42 ? 22 : 10;
    const side = dx * Math.cos(this.ear.yaw) + dz * Math.sin(this.ear.yaw);
    const key = [kind, cue, cell, Math.trunc(dx / cell), Math.trunc(dz / cell), side < 0].join('/');
    const score = ((blast ? 1.35 : 1) * (heavy ? 1.45 : 1)) / Math.sqrt(1 + d2 / 576);
    const old = this.groups.get(key);
    if (!old) {
      this.groups.set(key, { kind, cue, x, z, faction, count: 1, score });
      return;
    }
    old.count++;
    if (score > old.score) {
      old.x = x;
      old.z = z;
      old.score = score;
      old.faction = faction;
    }
  }

  drain(limit: number): CombatGroup[] {
    if (!this.groups.size) return [];
    const ranked = [...this.groups.values()].sort((a, b) => b.score - a.score);
    this.groups.clear();
    return ranked.slice(0, limit);
  }
}

export function groupGain(count: number): number {
  return 1 + Math.min(0.32, Math.log2(Math.max(1, count)) * 0.095);
}
