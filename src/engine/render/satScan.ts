import { clamp, TILE_SIZE } from '../math.js';
import type { RenderSimulationLike } from './programsAndBuffers.js';

type ScanZone = NonNullable<RenderSimulationLike['reconZones']>[number];

// Project the same tile centre and rounded storm radius used by updateTeamFog.
// The sweep is independent of array order, so another zone expiring can't spin it.
export function satScanField(zone: ScanZone, time: number, storm: boolean, reduced: boolean, delay = 0) {
  const x = zone.tx == null ? (zone.x ?? zone.wx ?? 0) : (zone.tx + 0.5) * TILE_SIZE;
  const z = zone.tz == null ? (zone.z ?? zone.wz ?? 0) : (zone.tz + 0.5) * TILE_SIZE;
  const tiles = zone.radiusTiles ?? 13;
  const radius =
    zone.radius == null
      ? TILE_SIZE * (storm ? Math.max(1, Math.round(tiles * 0.5)) : tiles)
      : zone.radius * (storm ? 0.5 : 1);
  const age = zone.maxLife == null || zone.life == null ? 3 : Math.max(0, zone.maxLife - zone.life - delay);
  const angle = reduced ? -0.67 : (time * 1.55 + x * 0.17 + z * 0.23) % (Math.PI * 2);
  const fade = clamp(((zone.life ?? 2) + delay) / 1.2, 0, 1);
  return { x, z, radius, angle, fade, age: reduced ? -1 : age };
}
