import { clamp } from '../math.js';
import type { SpatialListener } from '../audio.js';
import type { AcousticWeather, PathLoss } from './field.js';

export interface Emitter {
  x: number;
  z: number;
  range: number;
  elevation?: number;
  /** Keep strategic events audible across the map. */
  floor?: number;
  /** Broad, high-energy events carry farther than machinery. */
  heavy?: boolean;
  /** Routine work recedes quickly on the way to the strategic view. */
  work?: boolean;
  width?: number;
}

const SOUND_SPEED = 343;
const METRES_PER_UNIT = 1.35;
export const SECONDS_PER_UNIT = METRES_PER_UNIT / SOUND_SPEED;

export function doppler(radialSpeed: number): number {
  // Positive is receding. Bound camera movement and snapshot corrections.
  return SOUND_SPEED / (SOUND_SPEED + clamp(radialSpeed * METRES_PER_UNIT, -28, 28));
}

export function propagation(
  ear: SpatialListener,
  source: Emitter,
  path: PathLoss,
  pressure = 0,
  weather?: AcousticWeather
) {
  const dx = source.x - ear.x;
  const dz = source.z - ear.z;
  const arrivalX = dx + (path.edgeX ?? 0),
    arrivalZ = dz + (path.edgeZ ?? 0);
  const right = arrivalX * Math.cos(ear.yaw) + arrivalZ * Math.sin(ear.yaw);
  const back = arrivalZ * Math.cos(ear.yaw) - arrivalX * Math.sin(ear.yaw);
  const zoom = clamp((ear.height - 20) / 82, 0, 1);
  const y = (source.elevation ?? 0) - (2 + zoom * 17);
  const dist = Math.hypot(dx, dz);
  const d = Math.hypot(dist, y);
  // Sound travels toward the ear. A positive wind projection here is a headwind.
  const wind = weather?.enabled
    ? clamp(((weather.windX || 0) * dx + (weather.windZ || 0) * dz) / Math.max(1, d), -20, 20)
    : 0;
  const snow = weather?.enabled ? clamp(weather.snowDepth || 0, 0, 1) : 0;
  const wetness = weather?.enabled ? clamp(weather.wetness || 0, 0, 1) : 0;
  const stone = clamp((path.hardness + 0.2 * wetness) * (1 - 0.65 * snow), 0, 1);
  const range = source.range;
  const floor = source.floor ?? 0;
  const edge = clamp((1 - dist / range) * 3.5, 0, 1);
  const fade = floor + (1 - floor) * edge * edge * (3 - 2 * edge);
  const far = d / (d + 32);
  // A finite source radius approaches 1/r pressure (1/r² intensity) outside the near field.
  const radius = source.work ? 10 : source.heavy ? 21 : 14;
  const detail = source.work ? 1 - 0.84 * clamp((ear.height - 26) / 56, 0, 1) : 1;
  // As the visible battle fills up, leave headroom for a close impact and the player's commands.
  const masking = source.work ? 0.74 : source.heavy ? 0.29 : 0.48;
  const scene = 1 - clamp(pressure, 0, 1) * masking;
  const focus = (1.12 - zoom * 0.43) * fade * detail * scene;
  // A nearby group spans more of the sound field than the same group on the horizon.
  const spread = Math.min(0.6, (source.width ?? 0) / (d + 6));
  const direct = (focus * path.transmission * (1 - 0.24 * spread)) / Math.hypot(1, d / radius);
  // Independently excited diffuse field. Only part of the obstruction shadows the indirect paths.
  const wet =
    (focus *
      (0.075 + far * (source.heavy ? 0.45 : 0.22) + spread * 0.29) *
      (0.76 + 0.7 * stone) *
      (1 - 0.32 * snow) *
      (0.75 + path.transmission * 0.25)) /
    Math.sqrt(1 + d / 85);
  const gain = Math.hypot(direct, wet);
  const delay = Math.min(0.48, (Math.max(0, d - 5 + path.detour) * METRES_PER_UNIT) / (SOUND_SPEED - wind));
  const airDistance = d * (1 + 0.28 * snow + wind * 0.006);
  const airFreq = 720 + (source.work ? 5900 : 14200) / (1 + (airDistance / 34) ** 1.85);
  const pan = (1 - spread) * clamp(right / Math.max(13, ear.height * 0.54, dist * 1.08), -0.9, 0.9);
  // Stabilize the image when an emitter crosses the focus point.
  const depth = back - 5 * Math.exp(-dist / 5);
  return {
    gain,
    direct,
    wet,
    dist,
    delay,
    airFreq,
    pan,
    right: right * (1 - spread),
    back: depth,
    y,
    cutoff: Math.min(path.cutoff, airFreq),
    stone,
    canyon: source.heavy ? clamp((d - 12) / 24, 0, 1) * clamp((88 - d) / 36, 0, 1) * (0.55 + 0.6 * stone) : 0,
    audible: gain > 0.025,
    horizon: source.heavy ? clamp((d - 22) / 48, 0, 1) * fade * (1 - 0.4 * zoom) : 0,
  };
}

export type Propagation = ReturnType<typeof propagation>;
