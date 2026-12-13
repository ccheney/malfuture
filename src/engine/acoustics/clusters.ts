import type { SpatialListener } from '../audio.js';

interface CombatGroup {
  kind: 'weapon' | 'explosion';
  cue: string | boolean;
  faction: string;
  x: number;
  z: number;
  count: number;
  score: number;
  sector: number;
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
  private cos = 1;
  private sin = 0;
  private center = 0;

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
    if (!this.groups.size) {
      this.cos = Math.cos(this.ear.yaw);
      this.sin = Math.sin(this.ear.yaw);
      this.center = Math.max(2.4, this.ear.height * 0.095);
    }
    // Equal cues compete for the same range and screen sector. Use one candidate per bin
    // before sorting, even when many distant cells all project onto the same side.
    const side = dx * this.cos + dz * this.sin;
    const sector = Math.abs(side) < this.center ? 0 : Math.sign(side);
    const ring = d2 < 14 ** 2 ? 0 : d2 < 32 ** 2 ? 1 : d2 < 62 ** 2 ? 2 : d2 < 110 ** 2 ? 3 : 4;
    const key = ring * 6 + (sector + 1) * 2 + Number(blast) + '/' + cue;
    const score = ((blast ? 1.35 : 1) * (heavy ? 1.45 : 1)) / Math.sqrt(1 + d2 / 576);
    const old = this.groups.get(key);
    if (!old) {
      this.groups.set(key, { kind, cue, x, z, faction, count: 1, score, sector });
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
    // A formation can straddle cells. Merge arrivals masked by the same nearby sound, leaving
    // room in the budget for another family or a response on the opposite side of the listener.
    const picked: CombatGroup[] = [];
    for (const candidate of ranked) {
      const same = picked.find(
        (g) => g.kind === candidate.kind && g.cue === candidate.cue && g.sector === candidate.sector
      );
      if (same) {
        if (candidate.score > same.score * 0.6) same.count += candidate.count;
      } else if (picked.length < limit) picked.push(candidate);
    }
    return picked;
  }
}

export function groupGain(count: number): number {
  return 1 + Math.min(0.32, Math.log2(Math.max(1, count)) * 0.095);
}

export function groupWidth(count: number): number {
  return Math.min(9, 2.2 * Math.sqrt(Math.max(0, count - 1)));
}
