import { MAP_SIZE } from '../../engine/math.js';
import { CRYSTAL_VIRIDIAN, CRYSTAL_VOLTAIC, CRYSTAL_STARFIRE, getCrystalMaxAmount } from '../crystalSim.js';
import type { Simulation, SimProjectile, SimUnitState } from '../simulation.js';

// A killing hit can also clear the crystals already on the ground. Release
// cargo after that hit finishes, before the next projectile can affect it.
const queues = new WeakMap<Simulation, { active: boolean; deaths: SimUnitState[] }>();
type ImpactHandler = (this: Simulation, p: SimProjectile) => void;

export function withDeferredCargoSpills(resolve: ImpactHandler): ImpactHandler {
  return function (this: Simulation, p: SimProjectile) {
    if (!p.burnsVitrix && p.type !== 'chem' && p.type !== 'shell' && p.type !== 'mortar' && p.type !== 'artillery') {
      return resolve.call(this, p);
    }
    let queue = queues.get(this);
    if (!queue) {
      queue = { active: false, deaths: [] };
      queues.set(this, queue);
    }
    if (queue.active) return resolve.call(this, p);
    queue.active = true;
    try {
      resolve.call(this, p);
    } finally {
      queue.active = false;
      if (queue.deaths.length) {
        for (const unit of queue.deaths) depositCargo(this, unit);
        queue.deaths.length = 0;
        this.crystalSim.rebuildRenderData();
      }
    }
  };
}

export function spillCargo(sim: Simulation, unit: SimUnitState): void {
  const queue = queues.get(sim);
  if (queue?.active) queue.deaths.push(unit);
  else {
    depositCargo(sim, unit);
    sim.crystalSim.rebuildRenderData();
  }
}

// Split integer counts across nearby vacant tiles. Expand the search when a refinery, terrain or other deposits block a tile.
function depositCargo(sim: Simulation, unit: SimUnitState): void {
  const total = Math.max(0, Math.floor(unit.cargo));
  const loads = [0, unit.cargoViridian || 0, unit.cargoVoltaic || 0, unit.cargoStarfire || 0];
  const primary = unit.cargoVariant || CRYSTAL_VIRIDIAN;
  // Partial unloads round each variety down independently. Account for any
  // remaining units using the recorded primary variety, never the sale value.
  const known = loads[1] + loads[2] + loads[3];
  if (known < total) loads[primary] += total - known;
  const cs = sim.crystalSim;
  const center = sim.map.worldToTile(unit.x, unit.z);
  sim._ensureCrystalObstructGrid();
  let left = total;
  for (const variant of [CRYSTAL_STARFIRE, CRYSTAL_VOLTAIC, CRYSTAL_VIRIDIAN]) {
    let remaining = Math.min(left, loads[variant]);
    if (!remaining) continue;
    const capacity = getCrystalMaxAmount(variant);
    for (let ring = 0; ring < MAP_SIZE && remaining > 0; ring++) {
      for (let dz = -ring; dz <= ring && remaining > 0; dz++) {
        const stride = Math.abs(dz) === ring ? 1 : 2 * ring;
        for (let dx = -ring; dx <= ring && remaining > 0; dx += stride) {
          const x = center.tx + dx,
            z = center.tz + dz;
          if (!sim.map.inBounds(x, z)) continue;
          const i = z * MAP_SIZE + x;
          if (
            sim.map.walkGrid[i] !== 1 ||
            sim.pathfinder.buildingGrid[i] ||
            sim.pathfinder.propGrid[i] ||
            sim.crystalObstructGrid?.[i]
          )
            continue;
          const prev = cs.amount[i];
          if (prev && (cs.variant[i] !== variant || prev >= capacity)) continue;
          const add = Math.min(remaining, capacity - prev, ring <= 1 ? 5 : capacity);
          if (!prev) {
            cs.loose[i] = 1;
            cs.variant[i] = variant;
            cs.amountFrac[i] = 0;
            cs.growthScale[i] = 1;
          }
          cs.amount[i] = prev + add;
          remaining -= add;
          left -= add;
        }
      }
    }
  }
}
