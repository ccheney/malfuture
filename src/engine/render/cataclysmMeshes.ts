import type { CrashedHulk, DisasterSystem, FreighterPos } from '../../game/disasterSystem.js';
import { HULL_LOAD } from '../../game/sim/hulkSalvage.js';
import { fieldProgress, meteor, METEORS, vortex } from '../../game/sim/fieldDisasters.js';
import { smoothstep } from '../math.js';

export type DisasterView = ReturnType<DisasterSystem['getVisualState']>;
type Mesh = (
  key: string,
  x: number,
  y: number,
  z: number,
  opts: { scale?: number; yaw?: number; rx?: number; rz?: number; emissiveBoost?: number; castShadow?: boolean }
) => void;
export type Point = { x: number; y: number; z: number };
export type Surface = (x: number, z: number) => number;

/** A local point on the Y-X-Z flight frame, including bank and pitch. */
export function hullPoint(f: FreighterPos, x: number, y: number, z: number): Point {
  const roll = f.roll ?? 0,
    sc = f.scale ?? 5.5;
  const side = x * Math.cos(roll) - y * Math.sin(roll),
    up = x * Math.sin(roll) + y * Math.cos(roll);
  const ahead = up * Math.sin(f.pitch) + z * Math.cos(f.pitch);
  return {
    x: f.x + sc * (side * Math.cos(f.yaw) + ahead * Math.sin(f.yaw)),
    y: f.y + sc * (up * Math.cos(f.pitch) - z * Math.sin(f.pitch)),
    z: f.z + sc * (ahead * Math.cos(f.yaw) - side * Math.sin(f.yaw)),
  };
}
// The nose, not the ship's center, touches down. Flare the hull as it hits.
export function entryPose(f: FreighterPos, ground: Surface, reduced: boolean): FreighterPos {
  const flare = smoothstep(0.63, 1, f.progress);
  const pitch = f.pitch * (1 - 0.7 * flare);
  return {
    ...f,
    pitch,
    roll: reduced ? 0 : (f.roll ?? 0) + 0.18 * flare,
    y: Math.max(f.y, ground(f.x, f.z) + (f.scale ?? 5.5) * (8.3 * Math.sin(pitch) + 0.48)),
  };
}
export function fallingRock(x: number, y: number, z: number, t: number): Point {
  const height = 51 * (1 - t * t);
  return { x: x - height * 0.62, y: y + height, z: z + height * 0.38 };
}
export function drawDisasterMeshes(d: DisasterView, mesh: Mesh, ground: Surface, reduced: boolean, time: number) {
  const f = d.freighterPos;
  if (f) {
    const fp = entryPose(f, ground, reduced);
    mesh('orbital_freighter', fp.x, fp.y, fp.z, {
      rx: fp.pitch,
      yaw: fp.yaw,
      rz: fp.roll,
      scale: f.scale ?? 5.5,
      emissiveBoost: 1.33,
    });
    if (!reduced)
      for (let i = 0; i < 13; i++) {
        const t = (fp.progress * 2.9 + i * 0.413) % 1;
        const p = hullPoint(
          fp,
          (i % 2 ? 1 : -1) * (2.7 + t * (3 + (i % 4))),
          0.28 + Math.sin(i * 8) * t * 3,
          1 - 17 * t
        );
        mesh(i % 4 ? 'falling_slag' : 'hull_load', p.x, p.y, p.z, {
          rx: i + t * 6.5,
          yaw: t * 5,
          rz: i - t * 4,
          scale: (0.66 + (i % 4) * 0.27) * (1 - t * t),
          castShadow: false,
        });
      }
  }
  const a = d.activeDisaster;
  if (a?.type === 'meteor_shower') {
    for (let i = 0; i < METEORS; i++) {
      const hit = meteor(a, i),
        t = 1 + ((fieldProgress(a) - hit.at) * a.duration) / 1.22;
      if (t < 0 || t >= 1) continue;
      const p = fallingRock(hit.x, ground(hit.x, hit.z), hit.z, t);
      mesh('falling_slag', p.x, p.y, p.z, {
        rx: reduced ? 0 : time * 3,
        yaw: i + t * 4,
        rz: t * 4,
        scale: hit.radius * 0.36,
        emissiveBoost: 1.5,
      });
    }
  } else if (a?.type === 'gravity_vortex') {
    const v = vortex(a),
      y = ground(v.x, v.z),
      rise = smoothstep(0, 0.09, fieldProgress(a)) * smoothstep(0, 0.07, 1 - fieldProgress(a));
    for (let i = 0; i < (reduced ? 3 : 14); i++) {
      const p = (i * 0.618 + time * 0.25) % 1,
        ang = i * 1.45 + time * (2.15 + p),
        r = 4 + p * 8;
      mesh('falling_slag', v.x + Math.sin(ang) * r, y + rise * (1 + 17 * p), v.z + Math.cos(ang) * r, {
        scale: (0.19 + (0.58 * (i % 5)) / 5) * rise,
        rx: ang,
        yaw: p * 10,
        rz: i + time,
        castShadow: false,
        emissiveBoost: 0.27,
      });
    }
  }
  if (!reduced)
    for (const wave of d.shockwaves ?? []) {
      if (wave.maxRadius === 56) continue;
      const age = 1 - wave.life / wave.maxLife;
      const secondary = wave.maxRadius < 40;
      for (let i = 0; i < (secondary ? 7 : 17); i++) {
        const u = age * (1.03 + (0.43 * (i % 4)) / 3);
        if (u >= 1) continue;
        const ang = i * 2.39996 + wave.id,
          dist = (6 + u * (secondary ? 21 : 39)) * (0.52 + (i % 5) * 0.12);
        const x = wave.x + Math.sin(ang) * dist,
          z = wave.z + Math.cos(ang) * dist;
        mesh(
          i % 3 ? 'hull_load' : 'falling_slag',
          x,
          ground(x, z) + 0.14 + u * (1 - u) * (secondary ? 45 : 74) * (1 + Math.cos(i) * 0.42),
          z,
          {
            scale: (0.39 + (i % 5) * 0.21) * (1 - smoothstep(0.88, 1, u)),
            rx: i + u * 7,
            rz: u * 9,
            yaw: ang + u * 3,
            castShadow: false,
          }
        );
      }
    }
}

/** Attach the three loads at each cut to the wreck until reclaimed. */
export function drawWreckPiece(
  pc: CrashedHulk['pieces'][number],
  amount: number,
  mesh: Mesh,
  ground: Surface,
  age: number,
  reduced: boolean
) {
  if (amount <= 0) return;
  const id = pc.part.replace('crashed_hulk_', 'salvage_');
  const scatter = reduced ? 0 : 1 - smoothstep(0, 0.96, age);
  const bow = pc.part === 'crashed_hulk_bow',
    stern = pc.part === 'crashed_hulk_stern';
  const side = bow ? 2.4 : stern ? -2.6 : 0;
  const x = pc.x + Math.cos(pc.yaw) * side,
    z = pc.z - Math.sin(pc.yaw) * side;
  const y = Math.max(pc.y, ground(x, z) + 0.12) + Math.sin(scatter * Math.PI) * 3.9;
  const pose = {
    yaw: pc.yaw + (bow ? 0.31 : stern ? -0.36 : 0),
    rx: pc.pitch + 0.18 * scatter,
    rz: pc.roll * (2.1 + scatter),
    scale: pc.scale,
    emissiveBoost: 1.1,
  };
  mesh(id, x, y, z, pose);
  for (const s of [-1, 1]) {
    if (amount <= (s < 0 ? 1 : 2) * HULL_LOAD) continue;
    const offset = s * (1 - scatter) * (pc.part === 'crashed_hulk_mid' ? 3.15 : 1.4);
    mesh(
      id + (s < 0 ? '_port' : '_starboard'),
      x + Math.cos(pose.yaw) * offset,
      y + 0.12,
      z - Math.sin(pose.yaw) * offset,
      { ...pose, yaw: pose.yaw + s * 0.15, rz: pose.rz + s * (0.24 + 0.18 * scatter) }
    );
  }
}
