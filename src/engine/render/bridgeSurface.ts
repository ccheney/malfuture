import { bridgeSurfaceY, type BridgeSpan } from '../../game/map/bridgeGeometry.js';
import { bridgeStateForDrawing } from '../../game/fogMemory.js';
import type { RenderSimulationLike } from './programsAndBuffers.js';

/**
 * Use the same last-seen state as the span mesh. The renderer interpolates
 * X/Z independently of the simulation's latest Y, including on guests.
 */
export function visibleBridgeSurface(sim: RenderSimulationLike | null | undefined, ignoreFog: boolean) {
  if (!sim?.worldMechanics?.bridges?.length || sim.mutators?.bridges === false) return;
  const team = sim.localTeam ?? sim.playerTeam ?? 0;
  let last: BridgeSpan | undefined;
  let state: string;
  const read = (bridge: BridgeSpan) => {
    if (bridge !== last) {
      state = bridgeStateForDrawing(sim, bridge, team);
      last = bridge;
    }
    return state;
  };
  const viewer = ignoreFog || team < 0 ? undefined : read;
  return (x: number, z: number, terrainY: number, hovering = false) =>
    bridgeSurfaceY(sim, x, z, terrainY, hovering, viewer);
}
