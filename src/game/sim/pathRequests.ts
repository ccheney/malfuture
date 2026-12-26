import { groundMoveCode } from './movementHeight.js';
import type { SimUnitState, Simulation } from '../simulation.js';
import type { PathWork } from '../pathfinding.js';

// Requests are charged in simulation work, never milliseconds. The queue
// belongs to the authority. Guests consume the resulting movement snapshots.
export const MAX_PATH_NODES = 8192;
export const MAX_PATH_REQUESTS = 40;
// Each reverse field settles at most MAP_SIZE² tiles. Charge the entire
// field even on a cache hit so cold loads schedule exactly the same jobs.
export const MAX_REVERSE_FIELDS = 4;

export interface PathRequest {
  id: number;
  team: number;
  x: number;
  z: number;
  priority: number;
  shared: boolean;
  landmarks?: number[];
  target?: number | string | null;
  tick: number;
}
export interface PathRequests {
  tick: number;
  nodes: number;
  count: number;
  pending: Map<number, PathRequest>;
  fields: string[];
  version?: number;
}

export function createPathRequests(): PathRequests {
  return { tick: -1, nodes: 0, count: 0, fields: [], pending: new Map() };
}

export function savePathRequests(sim: Simulation) {
  const state = sim.pathRequests;
  return {
    tick: state.tick,
    count: state.count,
    nodes: state.nodes,
    fields: state.version === sim.pathfinder._gridVersion ? state.fields.slice() : state.fields.map(() => ''),
    pending: Array.from(state.pending.values(), (r) => ({ ...r, landmarks: r.landmarks?.slice() })),
  };
}

export function restorePathRequests(sim: Simulation, saved?: ReturnType<typeof savePathRequests>) {
  sim.pathRequests = createPathRequests();
  if (!saved) return;
  const state = sim.pathRequests;
  state.fields = saved.fields.slice();
  state.version = sim.pathfinder._gridVersion;
  state.tick = saved.tick;
  state.nodes = saved.nodes;
  state.count = saved.count;
  for (const request of saved.pending) {
    if (
      sim.unitById.get(request.id)?.team !== request.team ||
      !Number.isFinite(request.x) ||
      !Number.isFinite(request.z)
    )
      continue;
    state.pending.set(request.id, { ...request, target: request.target, landmarks: request.landmarks?.slice() });
  }
}

export function hullClearance(unit: SimUnitState): 1 | 2 | 3 {
  if (unit.type === 'leviathan' || unit.radius >= 1.2) return 3;
  return unit.radius >= 0.8 ? 2 : 1;
}

function exhausted(state: PathRequests): boolean {
  return state.count >= MAX_PATH_REQUESTS || state.nodes >= MAX_PATH_NODES;
}

export function requestPath(
  sim: Simulation,
  u: SimUnitState,
  x: number,
  z: number,
  shared = false,
  landmarks?: number[],
  priority = 1
) {
  const state = sim.pathRequests;
  if (state.tick !== sim.tick) beginNavigationTick(sim);
  if (u.flying) {
    state.pending.delete(u.id);
    u.pathBlocked = false;
    u.pathBlockedReason = undefined;
    return [{ x, z }];
  }
  const defer = () => {
    if (sim.isNetClient) return [];
    const prior = state.pending.get(u.id);
    if (!prior || priority <= prior.priority)
      state.pending.set(u.id, {
        id: u.id,
        team: u.team,
        x,
        z,
        shared,
        landmarks: landmarks?.slice(),
        priority,
        target: priority > 0 ? u.attackTargetId : undefined,
        tick: prior?.tick ?? sim.tick,
      });
    return [];
  };
  if (!sim.isNetClient && state.count >= MAX_PATH_REQUESTS) return defer();
  state.pending.delete(u.id);
  const result = queryRoute(sim, u, x, z, true, shared, landmarks);
  if (!result) return defer();
  const { path, work } = result;
  u.pathBlocked = !!(work.partial || (!path.length && (x - u.x) ** 2 + (z - u.z) ** 2 > 2.25));
  u.pathBlockedReason = u.pathBlocked ? 'no_path' : undefined;
  return path;
}

export function beginNavigationTick(sim: Simulation): void {
  const state = sim.pathRequests;
  if (state.tick === sim.tick) return;
  state.tick = sim.tick;
  state.nodes = state.count = 0;
  state.fields.length = 0;
  state.version = sim.pathfinder._gridVersion;
  if (!state.pending.size) return;
  const jobs = Array.from(state.pending.values()).sort(
    (a, b) => a.priority - b.priority || a.tick - b.tick || a.id - b.id
  );
  for (const job of jobs) {
    if (exhausted(state)) break;
    state.pending.delete(job.id);
    const u = sim.unitById.get(job.id);
    if (!u || u.hp <= 0 || u.team !== job.team || u.state === 'IDLE' || u.supportOrder || u.anchored) continue;
    if (job.target != null && job.target !== u.attackTargetId) continue;
    const move = u.state === 'MOVING' || u.state === 'ATTACK_MOVE';
    if (move && job.priority === 0 && (u.moveGoal?.x !== job.x || u.moveGoal.z !== job.z)) continue;
    const path = requestPath(sim, u, job.x, job.z, job.shared, job.landmarks, job.priority);
    u.path = path;
    if (move && job.priority === 0 && path.length && u.moveGoal) {
      const end = path[path.length - 1];
      u.moveGoal.x = end.x;
      u.moveGoal.z = end.z;
    }
  }
}

// Candidate probes (harvest ranges, docking and boarding) must not
// overwrite a unit's orders. A null result means retry on a later tick.
export function queryRoute(
  sim: Simulation,
  u: SimUnitState,
  x: number,
  z: number,
  allowPartial = false,
  shared = false,
  landmarks?: number[]
) {
  const state = sim.pathRequests;
  if (state.tick !== sim.tick) beginNavigationTick(sim);
  if (!sim.isNetClient && state.count >= MAX_PATH_REQUESTS) return null;
  if (state.version !== sim.pathfinder._gridVersion) {
    // Spent reservations survive a wall edit. A rebuilt field consumes
    // a new one, even if it has the same destination.
    state.fields.fill('');
    state.version = sim.pathfinder._gridVersion;
  }
  const work: PathWork = { limit: MAX_PATH_NODES - state.nodes, expanded: 0, partial: false };
  const prefix = u.team + ',' + groundMoveCode(u) + ',' + (hullClearance(u) === 3 ? 3 : 1) + ',';
  work.reserveField = (goal) => {
    const key = prefix + goal;
    if (state.fields.includes(key)) return true;
    if (state.fields.length >= MAX_REVERSE_FIELDS) return false;
    state.fields.push(key);
    return true;
  };
  if (shared && landmarks)
    for (const key of state.fields) {
      if (key.startsWith(prefix)) {
        const goal = Number(key.slice(prefix.length));
        if (!landmarks.includes(goal)) landmarks.push(goal);
      }
    }
  const path = sim.pathfinder.findPathWorld(u.x, u.z, x, z, {
    teamAlliance: sim._getAlliance(u.team),
    teamId: u.team,
    movementClass: groundMoveCode(u) ? 'hover' : 'ground',
    clearance: hullClearance(u),
    shared,
    landmarks: shared ? landmarks : undefined,
    allowPartial,
    work: sim.isNetClient ? undefined : work,
  });
  if (!sim.isNetClient) {
    state.nodes += work.expanded;
    state.count++;
    if (work.interrupted && work.limit < MAX_PATH_NODES) return null;
  }
  return { path, work };
}
export function navigationBusy(sim: Simulation) {
  return sim.pathRequests.tick === sim.tick && exhausted(sim.pathRequests);
}
