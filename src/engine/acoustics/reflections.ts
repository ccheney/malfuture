import type { SpatialListener } from '../audio.js';
import { TILE_SIZE, clamp } from '../math.js';
import { SECONDS_PER_UNIT } from './propagation.js';

export interface EchoPath {
  delay: number;
  gain: number;
  pan: number;
  cutoff: number;
  order: 1 | 2;
}

type SurfaceAt = (x: number, z: number) => number;
const directions = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;

/** Per-listener image-source approximation for a tile map. A negative sample ends the ray at the fog boundary. */
export class Reflectors {
  private readonly planes = new Float32Array(4);
  private count = 0;

  scan(ear: SpatialListener, surfaceAt: SurfaceAt): void {
    this.planes.fill(NaN);
    this.count = 0;
    const cx = (Math.floor(ear.x / TILE_SIZE) + 0.5) * TILE_SIZE;
    const cz = (Math.floor(ear.z / TILE_SIZE) + 0.5) * TILE_SIZE;
    for (let i = 0; i < directions.length; i++) {
      const [nx, nz] = directions[i];
      // Ignore the footprint under the camera and stop on entering fog.
      let clear = surfaceAt(cx, cz) === 0;
      for (let k = 1; k <= 12; k++) {
        const x = cx + nx * k * TILE_SIZE,
          z = cz + nz * k * TILE_SIZE;
        const face = surfaceAt(x, z);
        if (face < 0) break;
        if (!face) clear = true;
        else if (clear) {
          this.planes[i] = nx * x + nz * z - 0.5 * TILE_SIZE;
          this.count++;
          break;
        }
      }
    }
  }

  paths(ear: SpatialListener, x: number, z: number, faceAt: SurfaceAt): EchoPath[] {
    if (!this.count) return [];
    const dx = x - ear.x,
      dz = z - ear.z;
    const d = Math.hypot(dx, dz);
    const results: EchoPath[] = [];
    for (let i = 0; i < directions.length; i++) {
      const [nx, nz] = directions[i];
      const listener = nx * ear.x + nz * ear.z;
      const plane = this.planes[i] - listener;
      const normal = nx * dx + nz * dz,
        across = nz * dx - nx * dz;
      if (!Number.isFinite(plane) || normal >= plane) continue;
      // Unfold the path into a straight line. Recheck each intersection, so a doorway or
      // an unexplored continuation of the same wall cannot produce a specular return.
      const face = (offset: number, side: number) =>
        faceAt(ear.x + nx * side + nz * offset, ear.z + nz * side - nx * offset);
      const add = (image: number, reflectivity: number, order: 1 | 2) => {
        const length = Math.hypot(image, across);
        const delay = (length - d) * SECONDS_PER_UNIT;
        if (delay < 0.009 || delay > 0.25 || reflectivity <= 0) return;
        const right = (nx * image + nz * across) * Math.cos(ear.yaw) + (nz * image - nx * across) * Math.sin(ear.yaw);
        results.push({
          order,
          delay,
          pan: clamp(right / length, -0.86, 0.86),
          gain: ((order === 1 ? 0.46 : 0.31) * reflectivity * Math.hypot(16, d)) / Math.hypot(16, length),
          cutoff: (order === 1 ? 4200 : 2700) * reflectivity,
        });
      };
      const first = 2 * plane - normal;
      add(first, face((across * plane) / first, plane + 0.1), 1);
      const opposite = this.planes[i ^ 1] + listener;
      if (!Number.isFinite(opposite) || normal <= -opposite) continue;
      const second = 2 * (plane + opposite) + normal;
      const a = face((across * plane) / second, plane + 0.1);
      const b = face((across * (plane * 2 + opposite)) / second, -opposite - 0.1);
      if (a > 0 && b > 0) add(second, a * b, 2);
    }
    // Prefer a pair from different directions plus one longer return across the street.
    results.sort((a, b) => b.gain - a.gain);
    const first = results.find((p) => p.order === 1);
    if (!first) return [];
    const second = results.find((p) => p.order === 1 && Math.abs(p.pan - first.pan) > 0.35);
    const cross = results.find((p) => p.order === 2);
    return [first, ...(second ? [second] : []), ...(cross ? [cross] : [])];
  }
}

interface EchoSend {
  level: GainNode;
  strength: number;
  pan: StereoPannerNode;
  absorb: BiquadFilterNode;
}

export const MAX_EARLY_RETURNS = 8;

/** Only the strongest events get discrete echoes. All paths share the diffuse tail buses. */
export class EchoBank {
  private readonly ctx: BaseAudioContext;
  private readonly output: AudioNode;
  private readonly lines = new Map<number, DelayNode>();
  private active = 0;

  constructor(ctx: BaseAudioContext, output: AudioNode) {
    this.ctx = ctx;
    this.output = output;
  }

  get count() {
    return this.active;
  }

  connect(input: AudioNode, paths: readonly EchoPath[]): EchoSend[] {
    if (typeof this.ctx.createDelay !== 'function' || typeof this.ctx.createStereoPanner !== 'function') return [];
    const sends: EchoSend[] = [];
    const ctx = this.ctx;
    for (const path of paths) {
      if (this.active >= MAX_EARLY_RETURNS) break;
      // Fixed delay lines avoid Doppler chirps as a camera scroll crosses a tile edge.
      const step = Math.max(1, Math.round(path.delay / 0.012));
      let delay = this.lines.get(step);
      if (!delay) {
        delay = ctx.createDelay(0.26);
        delay.delayTime.value = step * 0.012;
        delay.connect(this.output);
        this.lines.set(step, delay);
      }
      const level = ctx.createGain();
      const absorb = ctx.createBiquadFilter();
      absorb.type = 'lowpass';
      absorb.Q.value = -3;
      absorb.frequency.value = path.cutoff;
      const pan = ctx.createStereoPanner();
      pan.pan.value = path.pan;
      input.connect(level);
      level.connect(absorb);
      absorb.connect(pan);
      pan.connect(delay);
      this.active++;
      sends.push({ level, strength: path.gain, pan, absorb });
    }
    return sends;
  }

  steer(sends: readonly EchoSend[], scale: number, snap: boolean) {
    for (const { level, strength } of sends) {
      if (snap) level.gain.value = strength * scale;
      else level.gain.setTargetAtTime(strength * scale, this.ctx.currentTime, 0.03);
    }
  }

  release(sends: readonly EchoSend[]) {
    for (const { level, pan, absorb } of sends) {
      level.disconnect();
      pan.disconnect();
      absorb.disconnect();
      this.active--;
    }
  }

  reset() {
    for (const line of this.lines.values()) line.disconnect();
    this.lines.clear();
  }
}
