import { isSupportVehicle } from '../sim/supportOrders.js';
import { BUILDINGS, UNITS } from '../config.js';
import type { EntityLossRecord } from '../types.js';
import type {
  AIBuildingState,
  AISleeperRecord,
  AIUnitState,
  DamageAlertEvent,
  KnownEnemyBuilding,
  KnownEnemyUnit,
  ObservedThreats,
} from './perception.js';

/** A team's estimate of one opponent. Counts include the equivalent of partial units. */
export interface RivalIntel {
  team: number;
  faction: string;
  lastSeen: number;
  /** Bounded 0–1 hints for choosing between otherwise comparable objectives. */
  priority: number;
  harassment: number;
  /** Enabled weapons and shields last seen at this rival's sites. */
  antiAir: number;
  fortifications: number;
  pressure: ObservedThreats;
  defense: ObservedThreats;
}

export interface CounterIntel {
  pressure: ObservedThreats;
  defense: ObservedThreats;
  focusTeam: number;
  rivals: ReadonlyMap<number, RivalIntel>;
}

type Point = { x: number; z: number };
type Counts = Required<ObservedThreats>;
const roles = ['air', 'swarm', 'heavy', 'walls', 'infantry', 'hover', 'sleepers', 'siege'] as const;

interface Report {
  now: number;
  home: Point;
  buildings: AIBuildingState[];
  workers: AIUnitState[];
  knownBuildings: ReadonlyMap<number, KnownEnemyBuilding>;
  knownUnits: ReadonlyMap<number, KnownEnemyUnit>;
  pods: readonly AISleeperRecord[];
  unitMemory: number;
  damage: DamageAlertEvent[];
  losses: readonly EntityLossRecord[];
  /** Return null for an ally, a neutral party or a defeated opponent. */
  factionOf: (team: number) => string | null;
}

interface Contact extends RivalIntel {
  pressure: Counts;
  defense: Counts;
  proximity: number;
  local: number;
  force: number;
  soldiers: number;
}

function empty(): Counts {
  return { air: 0, swarm: 0, heavy: 0, walls: 0, infantry: 0, hover: 0, sleepers: 0, siege: 0 };
}

const distanceSquared = (a: Point, b: Point) => (a.x - b.x) ** 2 + (a.z - b.z) ** 2;

// An old fractional count must eventually go to zero even while a scout
// keeps seeing an unrelated structure owned by the same player.
function estimate(current: number, previous: number | undefined, decay: number): number {
  const remembered = (previous ?? 0) * decay;
  return remembered < 0.1 ? current : Math.max(current, remembered);
}

// A known opponent's faction is a weak opening clue. Four actual combatants
// fully replace it, even if that army is atypical for the faction.
function anticipate(row: Contact): void {
  const hint = row.proximity * Math.max(0, 1 - row.soldiers / 4);
  switch (row.faction) {
    case 'ironbloom':
      row.pressure.heavy += 1.4 * hint;
      row.pressure.siege += 0.5 * hint;
      break;
    case 'glassbone':
      row.pressure.hover += 0.8 * hint;
      row.pressure.siege += 0.4 * hint;
      break;
    case 'chitin':
      row.pressure.infantry += 1.2 * hint;
      row.pressure.swarm += 0.8 * hint;
      break;
    case 'aurelia':
      row.pressure.hover += 1.1 * hint;
      row.pressure.air += 0.7 * hint;
      break;
    case 'rustborn':
      row.pressure.heavy += 0.7 * hint;
      row.pressure.siege += 0.9 * hint;
      break;
  }
}

export function countUnitThreat(out: Counts, u: KnownEnemyUnit, weight = 1): void {
  if (isSupportVehicle(u.type)) return;
  if (u.flying || UNITS[u.type]?.flying) out.air += weight;
  if (u.type === 'swarmer') out.swarm += weight;
  if (u.type === 'tank' || u.type === 'siege' || u.type === 'railgun') out.heavy += weight;
  if (u.type === 'siege') out.siege += 2 * weight;
  else if (u.type === 'railgun') out.siege += weight;
  if (u.type === 'droid' || u.type === 'rocket' || u.type === 'purge' || u.type === 'engineer') out.infantry += weight;
  if (u.movementClass === 'hover' || u.type === 'skimmer') out.hover += weight;
}

export function countBuildingThreat(out: Counts, type: string, weight = 1): void {
  if (type === 'helipad') out.air += 2 * weight;
  if (type === 'hive') out.swarm += 2 * weight;
  if (type === 'wall' || type === 'wallgate' || type === 'wallturret') out.walls += weight;
  if (type === 'droidbay') out.infantry += weight;
  if (type === 'factory') out.heavy += weight;
  if (type === 'artillery') {
    out.siege += 2 * weight;
    out.heavy += weight;
    out.walls += weight;
  }
  if (type === 'sleeper') out.sleepers += weight;
}

// A contact can threaten an outlying processor or a worker without being
// close to the original yard. Overlapping friendly assets count only once.
function localWeight(d2: number, point: Point, outposts: Point[], workers: Point[]): number {
  if (d2 <= 44 ** 2) return 1;
  for (const site of outposts) if (distanceSquared(site, point) <= 36 ** 2) return 1;
  for (const worker of workers) if (distanceSquared(worker, point) <= 20 ** 2) return 0.85;
  return Math.max(0, (84 ** 2 - d2) / (84 ** 2 - 44 ** 2));
}

function combine(rivals: ReadonlyMap<number, RivalIntel>, focusTeam: number, field: 'pressure' | 'defense'): Counts {
  const result = empty();
  for (const role of roles) {
    let largest = 0;
    let total = 0;
    for (const row of rivals.values()) {
      const weight = field === 'defense' || row.team === focusTeam ? 1 : row.priority;
      const value = (row[field][role] || 0) * weight;
      largest = Math.max(largest, value);
      total += value;
    }
    // Preserve a real mass of one kind, without treating four distant armies
    // as a single coordinated column.
    result[role] = Math.min(24, largest + Math.min(largest * 0.5, (total - largest) * 0.25));
  }
  return result;
}

/** Short strategic memory, independent of the much shorter target-position memory.
 * Receives only the observer's sightings and own damage, never a world roster. */
export class EnemyIntel {
  private previous: ReadonlyMap<number, RivalIntel> = new Map();
  private time = -Infinity;

  update(report: Report): CounterIntel {
    const { now, home } = report;
    if (now < this.time) this.previous = new Map();
    const elapsed = Math.max(0, now - this.time);
    const rows = new Map<number, Contact>();
    const outposts = report.buildings.filter(
      (b) =>
        (b.type === 'yard' || b.type === 'factory' || b.type === 'refinery' || b.type === 'extractor') &&
        distanceSquared(home, b) > 20 ** 2
    );
    function contact(team: number, lastSeen: number): Contact | null {
      const prior = rows.get(team);
      if (prior) {
        prior.lastSeen = Math.max(prior.lastSeen, lastSeen);
        return prior;
      }
      const faction = report.factionOf(team);
      if (faction === null) return null;
      const row: Contact = {
        team,
        faction,
        lastSeen,
        priority: 0,
        harassment: 0,
        pressure: empty(),
        defense: empty(),
        antiAir: 0,
        fortifications: 0,
        proximity: 0,
        local: 0,
        force: 0,
        soldiers: 0,
      };
      rows.set(team, row);
      return row;
    }
    function weigh(row: Contact, asset: KnownEnemyUnit | KnownEnemyBuilding | AISleeperRecord, weight: number): void {
      const d2 = distanceSquared(home, asset);
      const local = localWeight(d2, asset, outposts, report.workers);
      const proximity = Math.max(local, 1 / (1 + Math.max(0, d2 - 44 ** 2) / 115 ** 2));
      row.local = Math.max(row.local, local * weight);
      row.proximity = Math.max(row.proximity, proximity * weight);
      if ('threatValue' in asset) {
        if (!isSupportVehicle(asset.type)) row.soldiers++;
        row.force += asset.threatValue * proximity;
        countUnitThreat(row.pressure, asset, proximity);
        if (local) countUnitThreat(row.defense, asset, local);
      } else if ('isProduction' in asset) {
        // A factory is evidence of capability, not a confirmed tank.
        const signal = weight * (asset.isProduction ? 0.55 : 1);
        countBuildingThreat(row.pressure, asset.type, signal * proximity);
        if (local) countBuildingThreat(row.defense, asset.type, signal * local);
      } else {
        row.pressure.sleepers += proximity;
        row.defense.sleepers += local;
      }
    }
    for (const pod of report.pods) {
      const row = contact(pod.team, now);
      if (row) weigh(row, pod, 1);
    }
    for (const b of report.knownBuildings.values()) {
      const confidence = 1 - (now - b.lastSeen) / 100;
      if (confidence <= 0 || confidence > 1) continue;
      const row = contact(b.team, b.lastSeen);
      if (!row || b.poweredOff || b.constructing || b.empDisabled) continue;
      const weapon = BUILDINGS[b.type]?.weapon;
      if (weapon?.canHitAir) row.antiAir += confidence * (weapon.airOnly ? 1 : 0.5);
      if ((weapon && !weapon.airOnly) || b.type === 'aegis_dome') row.fortifications += confidence;
      weigh(row, b, confidence);
    }
    for (const u of report.knownUnits.values()) {
      if (u.isDecoy || u.isHarvester || u.type === 'salvager' || u.isMcv) continue;
      const row = contact(u.team, u.lastSeen);
      if (!row) continue;
      const weapon = UNITS[u.type]?.weapon;
      if (weapon?.canHitAir) row.antiAir += (weapon.airOnly ? 1 : 0.5) * (1 - (now - u.lastSeen) / report.unitMemory);
      if (u.lastSeen === now) weigh(row, u, 1);
    }
    for (const [team, old] of this.previous) {
      if (now - old.lastSeen < 75) contact(team, old.lastSeen);
    }

    // A nearby sighting is a lead, not proof of who dealt the damage. Do not
    // attribute unobserved fire using projectiles or hidden targeting state.
    if (elapsed > 0) {
      for (const hit of report.damage) {
        if (hit.time !== now) continue;
        let nearest: Contact | undefined;
        let best = 36 ** 2;
        const consider = (source: KnownEnemyUnit | KnownEnemyBuilding): void => {
          if (source.lastSeen !== now || !rows.has(source.team)) return;
          const d2 = distanceSquared(hit, source);
          if (d2 >= best) return;
          const weapon = 'threatValue' in source ? UNITS[source.type]?.weapon : BUILDINGS[source.type]?.weapon;
          if (weapon && !weapon.airOnly && d2 <= (weapon.range * 1.65 + 4) ** 2) {
            nearest = rows.get(source.team);
            best = d2;
          }
        };
        for (const u of report.knownUnits.values()) if (!u.isDecoy) consider(u);
        for (const b of report.knownBuildings.values()) {
          if (b.isDefense && !b.constructing && !b.empDisabled && !b.poweredOff) consider(b);
        }
        if (nearest) nearest.harassment += hit.severity * 0.07;
      }
    }
    for (const loss of report.losses) {
      const row = loss.killerTeam == null ? undefined : rows.get(loss.killerTeam);
      if (!row) continue;
      const raid = loss.kind === 'building' || loss.type === 'harvester' || loss.type === 'salvager';
      row.harassment += raid ? 0.35 : 0.08;
    }
    const fade = 0.5 ** (elapsed / 20);
    const defensiveMemory = 0.5 ** (elapsed / 10);
    const revisedEstimate = 0.5 ** (elapsed / 6);
    let focusTeam = -1;
    let highest = 0;
    for (const row of rows.values()) {
      const old = this.previous.get(row.team);
      row.harassment = Math.min(1, row.harassment + (old?.harassment ?? 0) * fade);
      const priority = row.proximity * 0.52 + row.local * 0.18 + Math.min(0.24, row.force / 75) + row.harassment * 0.35;
      row.priority = estimate(Math.min(1, priority), old?.priority, fade);
      anticipate(row);
      // A newly scouted army revises the estimate more quickly than silence.
      // Take the maximum, never add the same sightings once per perception tick.
      const memory = row.soldiers >= 4 ? revisedEstimate : fade;
      for (const role of roles) {
        row.pressure[role] = estimate(row.pressure[role] * (1 + row.harassment * 0.5), old?.pressure[role], memory);
        row.defense[role] = estimate(row.defense[role] * (1 + row.harassment), old?.defense[role], defensiveMemory);
      }
      if (row.priority > highest || (row.priority === highest && row.team < focusTeam)) {
        focusTeam = row.team;
        highest = row.priority;
      }
    }
    this.previous = rows;
    this.time = now;
    return {
      pressure: combine(rows, focusTeam, 'pressure'),
      defense: combine(rows, focusTeam, 'defense'),
      focusTeam,
      rivals: rows,
    };
  }
}
