import { TILE_SIZE, MAP_SIZE, clamp } from '../../engine/math.js';
import type { SimProp, Simulation } from '../simulation.js';

// Map props keep their horizontal footprints during a match. Store the
// covered tiles consecutively so a barrage only needs to recheck live prop
// states and the collision grid. Each prop owns [offsets[i], offsets[i+1]).
interface PropFootprints {
  offsets: Uint32Array;
  tiles: Uint32Array;
}
const obstructionFootprints = new WeakMap<SimProp[], PropFootprints>();

function indexPropFootprints(props: SimProp[]): PropFootprints {
  const offsets = new Uint32Array(props.length + 1);
  const tiles: number[] = [];
  for (let i = 0; i < props.length; i++) {
    offsets[i] = tiles.length;
    const p = props[i];
    if (!p) continue;
    if (p.type === 'skyDrone' || p.type === 'acidIslet') continue;
    const scale = Number.isFinite(p.baseScale) ? p.baseScale : Number.isFinite(p.scale) ? p.scale : 1.0;
    let visR = 0.85 * scale;
    if (p.propId) {
      visR = Math.max(1.25, (p.radius || 1.5) * 0.92);
    } else if (p.type === 'rockCrag') {
      visR = 1.55 * scale;
    } else if (p.type === 'treeCluster') {
      visR = 1.35 * scale;
    }
    const visR2 = visR * visR;
    const minTx = clamp(Math.floor((p.x - visR) / TILE_SIZE), 0, MAP_SIZE - 1);
    const maxTx = clamp(Math.floor((p.x + visR) / TILE_SIZE), 0, MAP_SIZE - 1);
    const minTz = clamp(Math.floor((p.z - visR) / TILE_SIZE), 0, MAP_SIZE - 1);
    const maxTz = clamp(Math.floor((p.z + visR) / TILE_SIZE), 0, MAP_SIZE - 1);
    for (let tz = minTz; tz <= maxTz; tz++) {
      const wz = (tz + 0.5) * TILE_SIZE;
      const dz = wz - p.z;
      const rowOff = tz * MAP_SIZE;
      for (let tx = minTx; tx <= maxTx; tx++) {
        const wx = (tx + 0.5) * TILE_SIZE;
        const dx = wx - p.x;
        if (dx * dx + dz * dz <= visR2) {
          tiles.push(rowOff + tx);
        }
      }
    }
  }
  offsets[props.length] = tiles.length;
  return { offsets, tiles: Uint32Array.from(tiles) };
}

export function refreshCrystalObstructions(sim: Simulation, rebuildFootprints: boolean): void {
  const props = sim.map?.props || [];
  let footprints = obstructionFootprints.get(props);
  // Explicit rebuilds at initialization and save restore replace the index.
  if (rebuildFootprints || !footprints || footprints.offsets.length !== props.length + 1) {
    footprints = indexPropFootprints(props);
    obstructionFootprints.set(props, footprints);
  }

  const n = MAP_SIZE * MAP_SIZE;
  if (sim.crystalObstructGrid?.length !== n) sim.crystalObstructGrid = new Uint8Array(n);
  const grid = sim.crystalObstructGrid;
  const propGrid = sim.pathfinder?.propGrid;
  // A collapsing building can block paths until its animation clears the
  // footprint. Overlapping intact props can still block crystal growth.
  if (propGrid) {
    for (let i = 0; i < n; i++) grid[i] = propGrid[i] ? 1 : 0;
  } else {
    grid.fill(0);
  }

  const { offsets, tiles } = footprints;
  for (let i = 0; i < props.length; i++) {
    const p = props[i];
    if (!p || p.state === 'collapsing' || p.state === 'destroyed') continue;
    for (let j = offsets[i]; j < offsets[i + 1]; j++) grid[tiles[j]] = 1;
  }
  sim._crystalObstructDirty = false;
}
