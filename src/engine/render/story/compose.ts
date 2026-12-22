import type { PlanetPose } from '../homeworld.js';
import type { StoryEffect, StoryEffectKind } from './effects.js';
import type { StoryWater } from './water.js';
import type { StoryLaunch } from './launch.js';
import type { CampaignCommandId } from '../../../game/campaign/types.js';
import type { BroadcastRecording } from '../../../game/campaign/broadcasts/recordings.js';
import type { StoryStage } from './stage.js';
import { clamp } from '../../math.js';

export type StoryAction = (s: StoryStage) => void;
export type StoryShot = { readonly art: string; readonly startMs: number };
export interface StoryObject {
  model: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  roll: number;
  sx: number;
  sy: number;
  sz: number;
  color?: readonly number[];
  glow: number;
}
export interface Lens {
  x: number;
  y: number;
  z: number;
  distance: number;
  yaw: number;
  pitch: number;
  fov: number;
}
export const STORY_BOX = 'story_unit_box';
export const STORY_GLOW = 'story_lit_box';

// A scene is sampled, never stepped. Pausing, backing up to a line and
// replaying a scene reproduce the same blocking without touching a live unit.
export class Composition implements StoryStage {
  tractors = 9;
  id = '';
  command: CampaignCommandId = 'ironbloom';
  index = 0;
  count = 0;
  art = '';
  line = '';
  u = 0;
  t = 0;
  duration = 0;
  time = 0;
  reduced = false;
  readonly effects: StoryEffect[] = [];
  readonly surfaces: StoryWater[] = [];
  readonly launches: StoryLaunch[] = [];
  readonly objects: StoryObject[] = [];
  private readonly pool: StoryObject[] = [];
  readonly lens: Lens = { x: 0, y: 1, z: 0, distance: 11, yaw: 0, pitch: 20, fov: 40 };
  landmark = false;
  rise: number | null = null;
  grade = 0.08;
  framed = false;

  put(model: string, x: number, y: number, z: number, yaw = 0, scale = 1, pitch = 0, roll = 0) {
    const i = this.objects.length;
    const part = (this.pool[i] ??= { model, x, y, z, yaw, pitch, roll, sx: scale, sy: scale, sz: scale, glow: 1 });
    part.model = model;
    part.x = x;
    part.y = y;
    part.z = z;
    part.yaw = yaw;
    part.pitch = pitch;
    part.roll = roll;
    part.sx = part.sy = part.sz = scale;
    part.glow = 1;
    part.color = undefined;
    this.objects.push(part);
  }

  box(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    rgb: readonly number[],
    glow = 0,
    yaw = 0,
    pitch = 0,
    roll = 0
  ) {
    this.put(glow > 0 ? STORY_GLOW : STORY_BOX, x, y, z, yaw, w, pitch, roll);
    const obj = this.objects[this.objects.length - 1];
    obj.sy = h;
    obj.sz = d;
    obj.color = rgb;
    obj.glow = glow;
  }

  fx(kind: StoryEffectKind, x: number, y: number, z: number, size = 1, strength = 1, dx = 0, dy = 0, dz = 0, seed = 0) {
    if (size > 0 && strength > 0) this.effects.push({ kind, x, y, z, size, strength, dx, dy, dz, seed });
  }
  water(x: number, y: number, z: number, width: number, depth: number, yaw = 0, wave = 0, drop = 0) {
    if (width > 0 && depth > 0) this.surfaces.push({ x, y, z, width, depth, yaw, wave, drop });
  }
  vesper: PlanetPose | null = null;
  planet(x: number, y: number, z: number, yaw: number, scale: number, pitch = 0, roll = 0) {
    this.vesper = { x, y, z, yaw, scale, pitch, roll };
  }
  launch(x: number, y: number, z: number, scale: number, age: number, mode: StoryLaunch['mode']) {
    this.launches.push({ x, y, z, scale, age, mode });
  }
  aim(x: number, y: number, z: number, distance: number, yaw = 0, pitch = 20, fov = 40) {
    Object.assign(this.lens, { x, y, z, distance, yaw, pitch, fov });
    this.framed = true;
  }
  establish(distance = 64, yaw = 0, pitch = 32) {
    this.landmark = true;
    this.aim(0, 0, 0, distance, yaw, pitch, 45);
  }
  night(amount: number) {
    this.grade = clamp(amount, 0, 1);
  }
  orbit(amount: number) {
    this.rise = clamp(amount, 0, 1);
    this.framed = true;
  }

  sample(
    recording: BroadcastRecording,
    shots: readonly StoryShot[],
    ms: number,
    reduced: boolean,
    action: StoryAction
  ) {
    this.id = recording.id;
    const performer = recording.path.split('/').at(-2);
    this.command = (performer === 'broadcasts' ? 'ironbloom' : performer) as CampaignCommandId;
    this.count = shots.length;
    this.index = Math.max(
      0,
      shots.findLastIndex((shot) => shot.startMs <= ms)
    );
    const shot = shots[this.index];
    this.art = shot.art;
    const end = shots[this.index + 1]?.startMs ?? recording.durationMs;
    this.duration = Math.max(0.001, (end - shot.startMs) / 1000);
    const frameMs = reduced ? shot.startMs + this.duration * 500 : ms;
    this.t = clamp((frameMs - shot.startMs) / 1000, 0, this.duration);
    this.u = this.t / this.duration;
    this.time = Math.min(frameMs, recording.durationMs) / 1000;
    this.line = recording.cues.findLast((c) => c.startMs <= frameMs)?.text ?? '';
    this.reduced = reduced;
    this.vesper = null;
    this.objects.length = 0;
    this.effects.length = this.surfaces.length = this.launches.length = 0;
    this.landmark = false;
    this.rise = null;
    this.grade = 0.08;
    this.framed = false;
    action(this);
  }
}
