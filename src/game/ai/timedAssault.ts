import { UNITS } from '../config.js';
import { isAllyTeamFor, isEnemyTeamFor } from './aiHelpers.js';
import { assaultPower } from './baseAssault.js';
import type { AICrisisState } from './crisisResponse.js';
import type { AIPerceptionSnapshot, AISimulationLike, AITeamState, AIUnitState } from './perception.js';

type Snapshot = Partial<AIPerceptionSnapshot> | null | undefined;
type Point = { x: number; z: number };

/** A public clock lets independent commanders aim for the same arrival
 * window. Each estimates travel from its own column and current sightings.
 * The second attack leaves time to fight, even across a large map. */
export function planTimedAssault(
  sim: AISimulationLike,
  team: number,
  ts: AITeamState,
  crisis: AICrisisState,
  snap: Snapshot,
  ready: readonly AIUnitState[],
  targetSize: number,
  sinceWave: number,
  marching: number,
  redirect: boolean
): boolean {
  const goal = crisis.targetPos;
  if (!goal || !ready.length) return false;
  const distance = (p: Point) => Math.hypot(goal.x - p.x, goal.z - p.z);
  const arrivals: number[] = [];
  let siege = 0;
  for (const u of ready) {
    const speed = Math.max(1, u.speed || UNITS[u.type]?.speed || 4);
    arrivals.push((Math.max(0, distance(u) - 16) * (u.flying ? 1 : 1.25)) / speed);
    if (u.type === 'siege' || u.type === 'railgun' || u.type === 'leviathan') siege++;
  }
  arrivals.sort((a, b) => a - b);
  // Allow for a slow artillery line without letting an isolated straggler
  // decide when everybody leaves. Avoid ordering the same survivors again.
  const eta = arrivals[Math.floor(arrivals.length * 0.75)] + 5;
  const slack = crisis.timeLeft - eta;
  const power = assaultPower(ready);
  if (slack <= 30) {
    // A single nearby survivor may be enough to finish the structure. Distant
    // reinforcements still leave together while they can catch the first group.
    if (slack <= 5) return arrivals[0] < crisis.timeLeft;
    return (redirect || sinceWave >= 8) && (ready.length >= 3 || power >= 5 || marching >= 4);
  }

  const target = crisis.targetBuildingId == null ? null : snap?.knownEnemyBuildings?.get(crisis.targetBuildingId);
  let defenses = 0;
  let defenders = 0;
  let otherAttackers = 0;
  for (const b of snap?.knownEnemyBuildings?.values() ?? []) {
    if (b.constructing || b.poweredOff || b.empDisabled || b.type === 'sam' || distance(b) > 44) continue;
    if ((b.isDefense || b.type === 'aegis_dome') && isAllyTeamFor(sim, crisis.enemyTeam, b.team)) defenses++;
  }
  for (const u of snap?.knownEnemyUnits?.values() ?? []) {
    if (u.isDecoy || !UNITS[u.type]?.weapon || distance(u) > 40 || (sim.time ?? 0) - u.lastSeen > 6) continue;
    if (isAllyTeamFor(sim, crisis.enemyTeam, u.team)) defenders += u.threatValue;
    else if (isEnemyTeamFor(sim, crisis.enemyTeam, u.team)) otherAttackers++;
  }
  const weak = target && target.hpEst < target.maxHp * 0.55;
  const opening = (weak || otherAttackers >= 4) && eta <= 40;
  const enough = Math.max(8, Math.min(24, Math.ceil(targetSize * 0.7 + defenses + defenders * 0.22)));
  const column = ready.length >= enough || (ready.length >= 7 && power >= enough * 2);
  if (redirect && (column || ready.length >= 8)) return true;
  if (sinceWave < 20 && marching > 0) return false;
  if (opening && (column || (ready.length >= 4 && power >= 7))) return true;

  // A factory finishing a strider shortly, or enough processing to buy one,
  // is worth a short wait at a well-defended site. Never wait on empty stores.
  const incoming = ts.queues?.vehicle?.some(
    (item) =>
      (item.type === 'siege' || item.type === 'railgun' || item.type === 'leviathan') &&
      item.buildTime - item.progress <= Math.min(18, slack - 30)
  );
  const canTrain =
    !ts.lowPower &&
    (ts.credits ?? 0) + 15 * ((ts.vtxProcessRate ?? 0) + (ts.vtxRelayIncome ?? 0)) >= UNITS.siege.cost &&
    (ts.alloy ?? 0) + 15 * (ts.alloyIncome ?? 0) >= (UNITS.siege.alloyCost ?? 0) &&
    snap?.myBuildings?.some((b) => b.type === 'factory' && b.hp > 0 && !b.poweredOff && (b.buildProgress ?? 1) >= 1);
  const holdForSiege = !siege && defenses >= 2 && (incoming || (slack > 85 && canTrain));

  const duration =
    crisis.kind === 'wonder'
      ? (sim.strategy?.wonderVictory?.duration ?? 240)
      : (sim.relics?.ascendance?.duration ?? 300);
  const multipleRivals = sim.teams?.some(
    (seat, i) =>
      i !== team && !seat.defeated && isEnemyTeamFor(sim, team, i) && isEnemyTeamFor(sim, crisis.enemyTeam, i)
  );
  const arrivalWindow = duration - (multipleRivals ? 115 : 85);
  if (slack > arrivalWindow && (multipleRivals || !column || siege < 2)) return false;
  if (holdForSiege && slack > Math.max(40, arrivalWindow - 18)) return false;
  if (column) return true;
  if (marching > 0 && sinceWave < 44) return false;
  // Newly trained units collect into a second group before reinforcing. A
  // cash-starved commander with no factory should still join the attack.
  const imminent = slack <= 50;
  return (
    ready.length >= (imminent ? 4 : 6) &&
    (imminent || (!incoming && !canTrain) || power >= enough || slack < arrivalWindow - 22)
  );
}
