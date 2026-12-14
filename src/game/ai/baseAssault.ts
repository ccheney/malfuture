/** Judge a ground assault using the commander's own units and last sightings only. */
import { BUILDINGS, UNITS } from '../config.js';
import { isAllyTeamFor, isEnemyTeamFor } from './aiHelpers.js';
import { finalCoreVault } from './coreMissions.js';
import { openingAt } from './battleOpenings.js';
import {
  computeUnitThreatValue,
  type AIPerceptionSnapshot,
  type AISimulationLike,
  type AIUnitState,
  type KnownEnemyBuilding,
} from './perception.js';

type Point = { x: number; z: number };

export function assaultPower(units: readonly AIUnitState[]): number {
  let power = 0;
  for (const unit of units) {
    const def = UNITS[unit.type];
    if (
      unit.hp <= 0 ||
      unit.isDecoy ||
      unit.garrisonedIn != null ||
      unit.hasRelicId != null ||
      unit.boardTargetId != null ||
      def?.isTowRig ||
      !def?.weapon ||
      def.weapon.airOnly
    )
      continue;
    power += computeUnitThreatValue(unit, def);
  }
  return power;
}

export function rampedWaveSize(base: number, difficulty: string, time: number): number {
  if (difficulty === 'hard' || difficulty === 'brutal' || difficulty === 'unfair') {
    const cap = difficulty === 'hard' ? 16 : difficulty === 'brutal' ? 20 : 22;
    return Math.min(cap, Math.round(base * (time < 210 ? 1 : time < 360 ? 1.32 : 1.66)));
  }
  return base > 10 ? Math.min(16, Math.max(8, Math.round(base * (time < 210 ? 0.85 : time < 360 ? 1 : 1.25)))) : base;
}

// A late-game armored column can have fewer vehicles than a wave of infantry.
// Keep a head-count floor even for the strongest vehicles.
export function minimumColumnSize(difficulty: string): number {
  return difficulty === 'easy' ? 4 : difficulty === 'normal' ? 6 : 5;
}

export function hasAssaultForce(count: number, power: number, targetSize: number, difficulty: string): boolean {
  if (count < minimumColumnSize(difficulty)) return false;
  const minimumPower = difficulty === 'easy' ? 5 : Math.min(16, targetSize * 0.8);
  return power >= minimumPower;
}

function baseValue(b: KnownEnemyBuilding, wonderVictory: boolean): number {
  // A nearly complete Wonder can start a win timer. Give it enough weight
  // to draw a column past an undefended yard on the way there.
  if (wonderVictory && b.type === 'wonder' && (b.wonderStage ?? 1) >= 2) return 105;
  if (b.type === 'yard') return 70;
  if (b.type === 'superweapon' || b.type === 'wonder') return 64;
  if (b.isProduction || b.type === 'factory' || b.type === 'helipad' || b.type === 'droidbay') return 56;
  if (b.type === 'refinery' || b.type === 'extractor' || b.type === 'tech') return 43;
  return BUILDINGS[b.type] && !BUILDINGS[b.type].nonEssentialForVictory ? 25 : 0;
}

export interface AssaultObjective {
  target: KnownEnemyBuilding;
  opposition: number;
  canContest: boolean;
  followUp?: boolean;
}

/**
 * Compare the best known base asset per opponent. This bounds the number of
 * defense scans by the player count even with hundreds of remembered walls.
 */
export function chooseBaseAssault(
  sim: AISimulationLike | null | undefined,
  team: number,
  snap: Partial<AIPerceptionSnapshot> | null | undefined,
  origin: Point,
  power: number,
  difficulty: string,
  priorityTeam?: number
): AssaultObjective | null {
  const buildings = snap?.knownEnemyBuildings;
  if (!buildings?.size) return null;
  const anchors = new Map<number, { target: KnownEnemyBuilding; value: number; followUp: boolean }>();
  const now = sim?.time ?? 0;
  // A socketed core can make a tech center more valuable than the yard
  // next to it. Require both a known socket and a matching building owner.
  const vault = sim && finalCoreVault(sim, team, snap);
  const cores =
    sim?.mutators?.relics === false ? undefined : snap?.knownRelics?.length ? snap.knownRelics : snap?.exposedRelics;
  for (const b of buildings.values()) {
    let priority = baseValue(b, sim?.mutators?.wonders !== false);
    if (!priority || sim?.teams?.[b.team]?.defeated || !isEnemyTeamFor(sim, team, b.team)) continue;
    if (vault?.id === b.id) priority = 110;
    else if (cores && (b.type === 'yard' || b.type === 'tech')) {
      for (const core of cores) {
        if (core.socketBuildingId === b.id && core.socketTeam === b.team) priority += 16;
      }
    }
    const travel = Math.hypot(b.x - origin.x, b.z - origin.z);
    const age = Math.max(0, now - b.lastSeen);
    const damaged = 1 - b.hpEst / Math.max(1, b.maxHp);
    const opening = travel <= 100 && age <= 2 ? openingAt(snap, b.team, b) : undefined;
    const followUp = !!opening && power >= Math.max(8, opening.remaining * 0.9);
    const value =
      priority -
      travel * 0.32 -
      Math.min(12, age / 6) +
      damaged * 20 +
      (followUp ? Math.min(42, 20 + opening.loss) : 0);
    if (value > (anchors.get(b.team)?.value ?? -Infinity)) anchors.set(b.team, { target: b, value, followUp });
  }

  let best: AssaultObjective | null = null;
  let bestScore = -Infinity;
  const ratio = difficulty === 'easy' ? 1.2 : difficulty === 'normal' ? 1 : difficulty === 'hard' ? 0.85 : 0.78;
  for (const { target, value, followUp } of anchors.values()) {
    const defends = (asset: Point & { team: number }): boolean => {
      const dx = asset.x - target.x;
      const dz = asset.z - target.z;
      return dx * dx + dz * dz <= 42 * 42 && isAllyTeamFor(sim, target.team, asset.team);
    };
    let hasProduction = false;
    let opposition = 0;
    for (const u of snap?.knownEnemyUnits?.values() ?? []) {
      const weapon = UNITS[u.type]?.weapon;
      if (!weapon || weapon.airOnly || !defends(u)) continue;
      opposition += u.threatValue;
    }
    for (const b of buildings.values()) {
      if (b.isProduction && defends(b)) hasProduction = true;
      if (!b.isDefense || b.poweredOff || b.type === 'sam' || !defends(b)) continue;
      opposition += b.type === 'artillery' || b.type === 'obelisk' ? 5 : 3;
    }

    const canContest = power >= opposition * ratio;
    const exposedYard = target.isYard && !hasProduction && opposition < 4;
    const score =
      value +
      (exposedYard ? 15 : 0) +
      (snap?.counterIntel?.rivals.get(target.team)?.priority ?? 0) * 12 +
      (target.team === priorityTeam ? 10 : 0) -
      Math.min(60, (30 * opposition) / Math.max(1, power));
    if (!best || (canContest !== best.canContest ? canContest : score > bestScore)) {
      best = { target, opposition, canContest, followUp: followUp && canContest };
      bestScore = score;
    }
  }
  return best;
}
