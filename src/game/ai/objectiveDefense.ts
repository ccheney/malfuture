/** Hold the objective that will win this match first. All clocks are public. */
import { WORLD_SIZE, clamp } from '../../engine/math.js';
import { UNITS } from '../config.js';
import { getBuildingEdgeDist } from '../worldSystemHelpers.js';
import { operationalSapper, SAPPER_REACH } from '../sim/structureRepair.js';
import { isAllyTeamFor, isEnemyTeamFor } from './aiHelpers.js';
import type { AIBuildingState, AIPerceptionSnapshot, AISimulationLike, AIUnitState } from './perception.js';
import type { VisibleEnemyLike } from './squadCommander.js';

type Point = { x: number; z: number };
type Snapshot = Partial<AIPerceptionSnapshot> | null | undefined;

export const AUTO_REPAIR_ALLOY_FLOOR = 10;

export interface FriendlyCountdown {
  kind: 'wonder' | 'relic' | 'sacred';
  team: number;
  timeLeft: number;
}

interface Clock {
  active?: boolean;
  team?: number;
  timeLeft?: number;
  duration?: number;
}

export interface FriendlyObjective {
  x: number;
  z: number;
  team: number;
  building?: AIBuildingState;
}

export function friendlyCountdown(sim: AISimulationLike | null | undefined, team: number): FriendlyCountdown | null {
  if (!sim || sim.gameOver || sim.gameMode === 'monolith_siege' || sim.gameMode === 'tactical_gauntlet') return null;
  const survival = sim.gameMode === 'siege_protocol';
  if (survival && sim.siegeConfig?.variant === 'endless') return null;
  const wonder = sim.strategy?.wonderVictory;
  const relic = sim.relics?.ascendance;
  const sacred = sim.worldMechanics?.sacredVictory;
  if (!wonder?.active && !relic?.active && !sacred?.active) return null;

  let best: FriendlyCountdown | null = null;
  let ally = Infinity;
  let enemy = Infinity;
  function consider(kind: FriendlyCountdown['kind'], clock: Clock | null | undefined, duration: number) {
    if (!clock?.active || clock.team == null || clock.team < 0) return;
    const left = clock.timeLeft ?? clock.duration ?? duration;
    if (!Number.isFinite(left) || left < 0) return;
    if (isAllyTeamFor(sim, team, clock.team)) {
      if (left < ally) {
        best = { kind, team: clock.team, timeLeft: left };
        ally = left;
      }
    } else if (isEnemyTeamFor(sim, team, clock.team)) {
      enemy = Math.min(enemy, left);
    }
  }
  if (sim.mutators?.wonders !== false) consider('wonder', wonder, 240);
  if (sim.mutators?.relicVictory !== false) consider('relic', relic, 300);
  if (!survival && sim.mutators?.sacredVictory !== false) consider('sacred', sacred, 360);
  // A tie can still be a loss. Break the hostile timer in that case.
  return ally < enemy ? best : null;
}

/** Only friendly structures, known holdings and exposed sockets can be guarded. */
export function friendlyObjectives(
  sim: AISimulationLike,
  team: number,
  countdown: FriendlyCountdown,
  snap: Snapshot,
  myBuildings: readonly AIBuildingState[]
): FriendlyObjective[] {
  const sites: FriendlyObjective[] = [];
  if (!isAllyTeamFor(sim, team, countdown.team)) return sites;
  const assets = (owner: number) => (owner === team ? myBuildings : (sim.buildings ?? []));
  if (countdown.kind === 'wonder') {
    const id = sim.strategy?.wonderVictory?.buildingId;
    const matches = (b: AIBuildingState) =>
      b.team === countdown.team && b.type === 'wonder' && b.hp > 0 && (id == null || id === b.id);
    // The clock may start between perception refreshes. Own and allied
    // structures are visible immediately, including a just-completed Wonder.
    const wonder = myBuildings.find(matches) ?? sim.buildings?.find(matches);
    if (wonder) sites.push({ x: wonder.x, z: wonder.z, team: wonder.team, building: wonder });
  } else if (countdown.kind === 'relic') {
    const guarded = new Set<number>();
    for (const r of snap?.knownRelics?.length ? snap.knownRelics : (snap?.exposedRelics ?? [])) {
      const id = r.socketBuildingId;
      if (id == null || guarded.has(id) || !isAllyTeamFor(sim, team, r.socketTeam)) continue;
      const vault = assets(r.socketTeam).find((b) => b.team === r.socketTeam && b.id === id && b.hp > 0);
      if (vault || r.exposed) {
        sites.push({ x: vault?.x ?? r.x, z: vault?.z ?? r.z, team: r.socketTeam, building: vault });
        guarded.add(id);
      }
    }
  } else {
    for (const s of snap?.knownSacredSites ?? []) {
      if (isAllyTeamFor(sim, team, s.owner)) sites.push({ x: s.x, z: s.z, team: s.owner });
    }
  }
  // No matching location yet. Wait at a friendly base until the next scan.
  if (!sites.length && countdown.kind !== 'sacred') {
    const yard = assets(countdown.team).find((b) => b.team === countdown.team && b.type === 'yard' && b.hp > 0);
    if (yard) sites.push({ x: yard.x, z: yard.z, team: yard.team });
  }
  return sites;
}

function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

/** Begin staffing the foundation before the clock. An earlier win or an
 * urgent enemy clock takes precedence, as does a live mission for a Core. */
export function ownWonderSite(
  sim: AISimulationLike,
  team: number,
  buildings: readonly AIBuildingState[],
  winning: FriendlyCountdown | null
): AIBuildingState | undefined {
  if (sim.mutators?.wonders === false) return;
  const clock = sim.strategy?.wonderVictory;
  if (winning) {
    if (winning.kind !== 'wonder' || winning.team !== team) return;
    return buildings.find(
      (b) =>
        b.team === team && b.type === 'wonder' && (clock?.buildingId == null || b.id === clock.buildingId) && b.hp > 0
    );
  }
  if (
    clock?.active ||
    (sim.mutators?.relicVictory !== false && sim.relics?.ascendance?.active) ||
    (sim.mutators?.sacredVictory !== false && sim.worldMechanics?.sacredVictory?.active)
  )
    return;
  return buildings.find(
    (b) =>
      b.team === team &&
      b.type === 'wonder' &&
      b.hp > 0 &&
      (sim.strategy?.wonderStages?.[b.id] ?? b.wonderStage ?? 1) < 3
  );
}

function availableBuilder(u: AIUnitState, team: number, wonder: AIBuildingState): boolean {
  return (
    u.team === team &&
    operationalSapper(u) &&
    u.hasRelicId == null &&
    !u.morphing &&
    (u.state !== 'ENGINEER_ACTION' || u.engineerTargetId === wonder.id)
  );
}

/** Reserve one paid crew member, including the order already in the bay.
 * A carrier or an engineer committed to another site keeps its mission. */
export function needsWonderSapper(
  team: number,
  site: AIBuildingState | undefined,
  units: readonly AIUnitState[],
  buildings: readonly AIBuildingState[],
  queue: readonly { type: string }[] | undefined
): boolean {
  if (!site || queue?.some((q) => q.type === 'engineer')) return false;
  let soldiers = 0,
    engineers = 0;
  for (const u of units) {
    if (u.team !== team || u.hp <= 0 || u.isDecoy) continue;
    if (u.type === 'engineer') {
      engineers++;
      if (availableBuilder(u, team, site) || engineers >= 2) return false;
    } else if (
      u.weapon &&
      !u.weapon.airOnly &&
      u.garrisonedIn == null &&
      u.hasRelicId == null &&
      !u.isBroodling &&
      !u.morphing &&
      u.boardTargetId == null &&
      (u.empTimer ?? 0) <= 1.5
    )
      soldiers++;
  }
  if (soldiers < 3) return false;
  const online = (type: string) =>
    buildings.some(
      (b) =>
        b.type === type && b.team === team && b.hp > 0 && !b.packing && !b.poweredOff && (b.buildProgress ?? 1) >= 1
    );
  return online('droidbay') && online('radar');
}

/** Dedicate one Sapper to the building edge. Standing by at full HP is
 * a movement order, and repairing uses the same paid action as a player. */
export function guardWonder(
  sim: AISimulationLike,
  team: number,
  wonder: AIBuildingState,
  available: readonly AIUnitState[]
): AIUnitState | undefined {
  let worker: AIUnitState | undefined;
  let nearest = Infinity;
  for (const u of available) {
    if (!availableBuilder(u, team, wonder)) continue;
    if (u.state === 'ENGINEER_ACTION') return u;
    const d = getBuildingEdgeDist(u.x, u.z, wonder);
    if (d < nearest) {
      worker = u;
      nearest = d;
    }
  }
  if (!worker) return;
  if ((wonder.buildProgress ?? 1) >= 1 && wonder.hp < wonder.maxHp) {
    sim.issueEngineerAction?.([worker.id], wonder.id);
  } else {
    const stationed = worker.state === 'IDLE' && nearest <= SAPPER_REACH;
    const inbound =
      worker.state === 'MOVING' &&
      worker.moveGoal &&
      getBuildingEdgeDist(worker.moveGoal.x, worker.moveGoal.z, wonder) <= SAPPER_REACH;
    if (worker.waypoints?.length || (!stationed && !inbound))
      sim.issueMove?.([worker.id], wonder.x, wonder.z, { attackMove: false });
  }
  return worker;
}

/** Gather on the approach seen by this commander. A remembered direction
 * can inform the screen, but only a live contact can receive an attack order. */
function approach(site: Point, snap: Snapshot): Point {
  let closest: Point | null = null;
  let nearest = Infinity;
  for (const unit of snap?.knownEnemyUnits?.values() ?? []) {
    if (unit.isHarvester || unit.isDecoy || unit.isMcv) continue;
    const d = distance(site, unit);
    if (d >= nearest) continue;
    closest = unit;
    nearest = d;
  }
  if (closest) return closest;
  for (const b of snap?.knownEnemyBuildings?.values() ?? []) {
    if (!b.isProduction && !b.isYard) continue;
    const d = distance(site, b);
    if (d >= nearest) continue;
    closest = b;
    nearest = d;
  }
  return closest ?? { x: WORLD_SIZE / 2, z: WORLD_SIZE / 2 };
}

function sendGuard(
  sim: AISimulationLike,
  team: number,
  site: FriendlyObjective,
  squad: AIUnitState[],
  contacts: VisibleEnemyLike[],
  snap: Snapshot
): Point {
  const forward = contacts[0] ?? approach(site, snap);
  const angle = Math.atan2(forward.z - site.z, forward.x - site.x);
  const point = (offset: number) => ({
    x: clamp(site.x + Math.cos(angle + offset) * 13, 3, WORLD_SIZE - 3),
    z: clamp(site.z + Math.sin(angle + offset) * 13, 3, WORLD_SIZE - 3),
  });
  // Split the line across the approach, with a smaller rear guard.
  const groups = [0, -1.1, 1.1, Math.PI].map((offset) => ({ ...point(offset), ids: [] as number[] }));
  const attacks = new Map<number, number[]>();
  for (const u of squad) {
    const target = contacts.find((e) => {
      if (e.flying ? !u.weapon?.canHitAir : u.weapon?.airOnly) return false;
      const gap = distance(e, u);
      if (gap < (u.weapon?.minRange ?? 0)) return false;
      if (gap > (u.type === 'gunship' ? 42 : (u.weapon?.range ?? 10) + 11)) return false;
      return distance(site, e) <= 26 || e.type === 'siege' || e.type === 'leviathan';
    });
    if (target) {
      if (u.attackTargetId !== target.id || u.waypoints?.length) {
        const attackers = attacks.get(target.id) ?? [];
        attackers.push(u.id);
        attacks.set(target.id, attackers);
      }
      continue;
    }

    // A nearby defender may have a distant attack queued. Cancel the
    // entire order in that case, but never restart an inbound column.
    if (!u.waypoints?.length && u.attackTargetId == null) {
      if (u.state === 'IDLE' && distance(u, site) <= 22) continue;
      if (u.state === 'MOVING' && u.moveGoal && distance(u.moveGoal, site) <= 21) continue;
    }
    if (u.anchored || u.anchorTarget) {
      if (distance(u, site) > 22 && !sim.executeNetCommand?.(team, 'toggleAnchor', { unitIds: [u.id] })) {
        sim.toggleSiegeAnchor?.(team, [u.id]);
      }
      continue;
    }
    const lane = u.id % 5;
    groups[lane < 4 ? lane : 0].ids.push(u.id);
  }
  for (const [id, ids] of attacks) sim.issueAttack?.(ids, id);
  for (const g of groups) {
    if (g.ids.length) sim.issueMove?.(g.ids, g.x, g.z, { attackMove: false });
  }
  return groups[0];
}

/** Keep armed mobile units in front of each winning objective. Repairs
 * use the same Sapper and auto-repair commands available to a player. */
export function defendObjectives(
  sim: AISimulationLike,
  team: number,
  clock: FriendlyCountdown,
  sites: readonly FriendlyObjective[],
  available: readonly AIUnitState[],
  visible: readonly VisibleEnemyLike[],
  snap: Snapshot
): { guards: Set<number>; rally: Point | null } {
  const guards = new Set<number>();
  let rally: Point | null = null;
  if (!sites.length) return { guards, rally };
  const support = available.filter((u) => u.type === 'engineer');
  const soldiers = available.filter((u) => u.weapon);
  const posts = sites
    .map((site) => {
      const contacts = visible.filter(
        (e) =>
          !e.isDecoy &&
          isEnemyTeamFor(sim, team, e.team) &&
          (e.type === 'engineer' || e.weapon || UNITS[e.type]?.weapon) &&
          distance(site, e) <= 48
      );
      const priority = (e: VisibleEnemyLike) =>
        distance(site, e) - (e.type === 'engineer' || e.type === 'siege' ? 16 : 0);
      contacts.sort((a, b) => priority(a) - priority(b));
      const building = site.building;
      const damaged = building && building.hp < building.maxHp * 0.98;
      const need = 1 + Math.min(5, contacts.length) + (damaged ? 1 : 0);
      if (
        damaged &&
        site.team === team &&
        building.type !== 'wonder' &&
        !building.repairing &&
        (sim.teams?.[team]?.alloy ?? 0) >= AUTO_REPAIR_ALLOY_FLOOR
      )
        sim.repairBuilding?.(team, building.id);
      return { site, contacts, need, damaged };
    })
    .sort((a, b) => b.need - a.need);
  const owner = sites.some((site) => site.team === team);
  const defendingWonder = owner && clock.kind === 'wonder';
  const pressed = posts[0].need > 1 || clock.timeLeft <= 60;
  const fraction = defendingWonder ? 1 : !owner ? (pressed ? 0.5 : 0.3) : clock.kind === 'relic' ? 0.75 : 0.4;
  let remaining = Math.ceil(soldiers.length * fraction);
  let totalNeed = posts.reduce((sum, p) => sum + p.need, 0);
  for (let i = 0; i < posts.length; i++) {
    const { site, contacts, need, damaged } = posts[i];
    // Keep at least one defender at other vaults when numbers allow it.
    const cap = Math.max(1, remaining - (posts.length - i - 1));
    const count = Math.min(remaining, cap, Math.max(1, Math.round((remaining * need) / totalNeed)));
    if (count < soldiers.length) soldiers.sort((a, b) => distance(a, site) - distance(b, site) || a.id - b.id);
    const squad = soldiers.splice(0, count);
    for (const u of squad) guards.add(u.id);
    const post = sendGuard(sim, team, site, squad, contacts, snap);
    rally ??= post;
    remaining -= count;
    totalNeed -= need;
    if (site.building?.type === 'wonder' && defendingWonder) {
      const worker = guardWonder(sim, team, site.building, support);
      if (worker) guards.add(worker.id);
    } else if (site.building && damaged && support.length) {
      const u = support.shift()!;
      guards.add(u.id);
      if (!(u.state === 'ENGINEER_ACTION' && u.engineerTargetId === site.building.id))
        sim.issueEngineerAction?.([u.id], site.building.id);
    }
  }
  return { guards, rally };
}
