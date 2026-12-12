import type { FxQuadColorRawFn, SubRendererCameraLike, SubRgbColor } from './subRendererCommon.js';
import { emitFxBillboard } from './subRendererCommon.js';

// Modes 8 and 9 of the main FX batch. The ribbons leave the actual mesh
// aperture; their floating facets move in world space and cross behind it.
export type SignalKind = 'loose' | 'carried' | 'socket' | 'resonator';
const profiles = {
  loose: { style: 0, height: 6.2, width: 1.07, orbit: 1.08, count: 3 },
  carried: { style: 1, height: 9.2, width: 1.22, orbit: 0.83, count: 3 },
  socket: { style: 2, height: 10.8, width: 2.04, orbit: 1.42, count: 6 },
  resonator: { style: 3, height: 7.8, width: 1.75, orbit: 1.15, count: 4 },
} as const;
const pearl = [0.86, 0.99, 1] as const;

export function emitSiteSignal(
  push: FxQuadColorRawFn,
  camera: SubRendererCameraLike | null,
  kind: SignalKind,
  x: number,
  y: number,
  z: number,
  color: SubRgbColor,
  seed: number,
  clock: number,
  still: boolean,
  exposed: boolean,
  active: boolean
): void {
  const profile = profiles[kind];
  const v = camera?.view;
  const rx = v?.[0] ?? 1,
    rz = v?.[8] ?? 0;
  const half = profile.width / (Math.hypot(rx, rz) || 1);
  const dx = rx * half,
    dz = rz * half;
  const height = profile.height * (active ? 1 : 0.77);
  const skip = exposed ? 1 : 0;
  const t = still ? 0 : clock;
  push(
    x - dx,
    y,
    z - dz,
    x + dx,
    y,
    z + dz,
    x + dx,
    y + height,
    z + dz,
    x - dx,
    y + height,
    z - dz,
    color,
    1.02,
    active ? 0.9 : 0.68,
    9,
    skip,
    profile.style,
    still ? -1 : seed
  );
  // A thin glint at the aperture and a stream of rising facets.
  emitFxBillboard(push, x, y + 0.1, z, profile.width * 0.87, 0.38, camera, color, 1.5, 0.91, 8, skip, 1, seed);
  for (let i = 0; i < profile.count; i++) {
    const phase = (i / profile.count + t * (kind === 'carried' ? 0.42 : 0.27) + seed * 0.17) % 1;
    const envelope = 4 * phase * (1 - phase);
    const radius = profile.orbit * (0.33 + 0.82 * envelope);
    const angle = seed + i * 2.4 + t * (i % 2 ? 0.89 : -0.63) + phase * 0.92;
    const size = (0.047 + 0.081 * envelope) * (active ? 1 : 0.84);
    const px = x + Math.cos(angle) * radius,
      pz = z + Math.sin(angle) * radius;
    const py = y + height * (phase * 0.64 - 0.025);
    emitFxBillboard(
      push,
      px,
      py,
      pz,
      size,
      size * (1.42 + phase),
      camera,
      i % 2 ? color : pearl,
      0.83,
      0.91 * envelope,
      8,
      skip,
      0,
      angle
    );
  }
}
