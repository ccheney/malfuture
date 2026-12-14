import { UNITS } from '../config.js';
import { isAllyTeamFor, isEnemyTeamFor } from './aiHelpers.js';
import type { AIPerceptionSnapshot, AISimulationLike } from './perception.js';

type Point = { x: number; z: number };
type Observation = Point & { team: number; time: number; peak: number; hp: number; fightingUntil: number };
export type BattleOpening = Point & { team: number; remaining: number; loss: number };
const near = (p: Point, q: Point, r: number) => (p.x - q.x) ** 2 + (p.z - q.z) ** 2 <= r * r;

/** Observe local changes in the line, including battles between other players.
 * Never assume a commander lost troops just because we lost our scout.
 * A flank that drops out of sight invalidates the comparison. */
export class BattleMemory {
  private previous = new Map<string, Observation>();

  observe(sim: AISimulationLike, snap: AIPerceptionSnapshot): BattleOpening[] {
    const now = snap.time;
    const next = new Map<string, Observation>();
    const openings: BattleOpening[] = [];
    const inspect = (key: string, site: Point, team: number, hp = 1) => {
      if (!isEnemyTeamFor(sim, snap.team, team) || !snap.fog?.isWorldVisible?.(site.x, site.z)) return;
      const prior = this.previous.get(key);
      const prev =
        prior && prior.team === team && now >= prior.time && now - prior.time <= 2 && near(prior, site, 4)
          ? prior
          : null;
      let strength = 0,
        rivals = 0;
      for (const u of snap.knownEnemyUnits.values()) {
        if (u.isDecoy || !near(site, u, 34)) continue;
        const weapon = UNITS[u.type]?.weapon;
        if (!weapon || weapon.airOnly) continue;
        if (isAllyTeamFor(sim, team, u.team)) {
          // Losing sight of a flank is not evidence of casualties.
          if (u.lastSeen !== now) return;
          strength += u.threatValue;
        } else if (u.lastSeen === now && isEnemyTeamFor(sim, team, u.team)) rivals += u.threatValue;
      }
      for (const b of snap.knownEnemyBuildings.values()) {
        if (
          !b.isDefense ||
          b.constructing ||
          b.poweredOff ||
          b.empDisabled ||
          b.type === 'sam' ||
          !near(site, b, 34) ||
          !isAllyTeamFor(sim, team, b.team)
        )
          continue;
        strength += ((b.type === 'obelisk' || b.type === 'artillery' ? 5 : 3) * b.hpEst) / Math.max(1, b.maxHp);
      }
      // Remember the recent peak briefly after the last attacker leaves.
      // Replacements count immediately against the advantage.
      const peak = Math.max(strength, prev ? prev.peak * 0.5 ** ((now - prev.time) / 24) : 0);
      const contested = (rivals >= 4 && strength >= 3) || (prev && hp < prev.hp);
      const fightingUntil = contested ? now + 24 : (prev?.fightingUntil ?? -Infinity);
      next.set(key, { team, x: site.x, z: site.z, time: now, peak, hp, fightingUntil });
      const loss = peak - strength;
      if (now < fightingUntil && loss >= 4 && loss >= peak * 0.32) {
        openings.push({ team, x: site.x, z: site.z, remaining: strength, loss });
      }
    };
    for (const b of snap.knownEnemyBuildings.values()) {
      if (b.lastSeen !== now || b.constructing) continue;
      if (b.isProduction || b.isYard || ['tech', 'wonder', 'superweapon', 'refinery', 'extractor'].includes(b.type))
        inspect('b' + b.id, b, b.team, b.hpEst);
    }
    for (const s of snap.knownSacredSites) inspect('s' + s.id, s, s.owner);
    for (const r of snap.knownRelays) inspect('r' + r.id, r, r.owner);
    for (const l of snap.knownLandmarks) inspect('l' + l.id, l, l.owner);
    this.previous = next;
    return openings;
  }
}

/** Only a force close enough to capitalize should interrupt its routine.
 * This is a local estimate from a single commander's own observations. */
export function openingAt(snap: Partial<AIPerceptionSnapshot> | null | undefined, team: number, point: Point) {
  return snap?.battleOpenings?.find((o) => o.team === team && near(o, point, 3));
}
