/** The host, HUD and renderer sample the same path. Only the existing disaster
 * clock, anchor and id go over the wire. No per-fragment network traffic. */
import { WORLD_SIZE, clamp } from '../../engine/math.js';
import { applyRadialBlastDamage } from '../worldSystemHelpers.js';
import type { DisasterSimLike } from '../disasterSystem.js';

export interface FieldEvent {
  id: number;
  wx: number;
  wz: number;
  duration: number;
  timeLeft: number;
}
export const METEORS = 9;
export const VORTEX_RADIUS = 10;
const PULSES = 17;
export function fieldProgress(d: FieldEvent) {
  return clamp(1 - d.timeLeft / d.duration, 0, 1);
}
function location(d: FieldEvent, along: number, side: number) {
  const a = d.id * 2.39996323,
    s = Math.sin(a),
    c = Math.cos(a);
  return {
    x: clamp(d.wx + along * c - side * s, 5, WORLD_SIZE - 5),
    z: clamp(d.wz + along * s + side * c, 5, WORLD_SIZE - 5),
  };
}
export function meteor(d: FieldEvent, i: number) {
  const center = i - 4;
  const p = location(d, center * 7.1, center === 0 ? 0 : Math.sin(4.17 * i + d.id) * 12);
  return { ...p, radius: i === 4 ? 8 : 4.5 + (i % 3) * 0.7, at: 0.25 + i * 0.075 };
}
export function vortex(d: FieldEvent, t = fieldProgress(d)) {
  const u = clamp((t - 0.12) / 0.8, 0, 1);
  return location(d, (u - 0.5) * 72, Math.sin(u * Math.PI * 2) * 8);
}

export function advanceField(
  sim: DisasterSimLike,
  d: FieldEvent & { type: string },
  previous: number,
  sound: (kind: string, x: number, z: number) => void
) {
  const now = fieldProgress(d);
  if (d.type === 'meteor_shower') {
    for (let i = 0; i < METEORS; i++) {
      const at = 0.25 + i * 0.075;
      if (previous >= at || now < at) continue;
      const { x, z, radius } = meteor(d, i);
      const y = sim.map?.getHeightAtWorld?.(x, z) ?? 0;
      const damage = i === 4 ? 210 : 115;
      applyRadialBlastDamage(sim, x, z, radius, damage, {
        unitFalloffSlope: 0.84,
        useEffRadiusForUnitFalloff: true,
        buildingRadiusPad: (b) => Math.max(b.w || 1, b.h || 1) * 0.6,
        buildingDamageMult: 0.55,
        buildingFalloffSlope: 0.8,
        unitMeta: { isDisaster: true },
        buildingMeta: { isDisaster: true },
      });
      sim._damageNearbyProps?.(x, z, radius, damage, null);
      sim.pushEffect?.({
        type: 'explosion',
        blastProfile: 'fuel_thermobaric',
        x,
        y: y + 0.6,
        z,
        radius,
        big: true,
        shake: i === 4 ? 0.85 : 0.32,
        life: 1.2,
        maxLife: 1.2,
      });
      sim.lights?.push({
        x,
        y: y + 2,
        z,
        r: 1,
        g: 0.43,
        b: 0.13,
        intensity: 5,
        radius: radius * 2.6,
        life: 0.46,
        maxLife: 0.46,
      });
      sound('explosion', x, z);
    }
  } else {
    for (let i = 0; i < PULSES; i++) {
      const at = 0.12 + 0.05 * i;
      if (previous >= at || now < at) continue;
      const { x, z } = vortex(d, at);
      for (const u of sim.units ?? []) {
        if (!u || u.hp <= 0 || u.garrisonedIn) continue;
        const dx = x - u.x,
          dz = z - u.z;
        if (dx * dx + dz * dz <= VORTEX_RADIUS ** 2) u.empTimer = Math.max(u.empTimer ?? 0, u.flying ? 2.4 : 1.85);
      }
      if (i % 4 === 0) sound('ion_thunder', x, z);
    }
  }
}
