import type { StoryEffectKind } from './effects.js';
import type { CampaignCommandId } from '../../../game/campaign/types.js';

/** All distances in game world units. Stage floor is y=0. Forward is +Z.
 * Angles in degrees. At camera yaw=0 the eye is on +Z, screen right is +X.
 * A standing adult is 1.8 high. Keep actors mainly within ±18x±14. */
export interface StoryStage {
  readonly id: string; // sceneCuts key
  readonly art: string; // current shot key from pictureCuts
  readonly index: number; // 0-based shot
  readonly count: number;
  readonly u: number; // fraction of this shot, 0..1
  readonly t: number; // seconds in this shot
  readonly duration: number; // shot length, seconds
  readonly time: number; // seconds in scene
  readonly tractors: number;
  readonly command: CampaignCommandId;
  readonly line: string; // current subtitle
  readonly reduced: boolean;
  // Any exact game model name, legend:<faction>, unit:<faction>:<type>,
  // building:<faction>:<type>, or a registered Workshop model name.
  put(
    model: string,
    x: number,
    y: number,
    z: number,
    yaw?: number,
    scale?: number,
    pitch?: number,
    roll?: number
  ): void;
  // Aim at x,y,z. distance is eye-to-focus distance. pitch 0 horizontal, 90 overhead.
  aim(x: number, y: number, z: number, distance: number, yaw?: number, pitch?: number, fov?: number): void;
  // Reusable geometry. RGB triples in 0..1, optional emissive strength.
  box(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    rgb: readonly number[],
    glow?: number,
    yaw?: number,
    pitch?: number,
    roll?: number
  ): void;
  // Particle emitter, or vector to the endpoint for arcs, beams and trails.
  fx(
    kind: StoryEffectKind,
    x: number,
    y: number,
    z: number,
    size?: number,
    strength?: number,
    dx?: number,
    dy?: number,
    dz?: number,
    seed?: number
  ): void;
  // Mean surface level. A positive wave runs from local -Z to +Z.
  water(
    x: number,
    y: number,
    z: number,
    width: number,
    depth: number,
    yaw?: number,
    wave?: number,
    drop?: number
  ): void;
  planet(x: number, y: number, z: number, yaw: number, scale: number, pitch?: number, roll?: number): void;
  launch(x: number, y: number, z: number, scale: number, age: number, mode: 'empty' | 'parked' | 'flight'): void;
  // Show actual mission or home HQ at its natural coordinates. Overrides aim and put.
  establish(distance?: number, yaw?: number, pitch?: number): void;
  // Scene-specific nighttime grade from 0 (day) to 1 (night).
  night(amount: number): void;
  orbit(amount: number): void;
}
