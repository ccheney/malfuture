import type { Simulation, SimUnitState } from '../game/simulation.js';
import { isEnemyUnitConcealedToViewer } from '../game/visibilityHelpers.js';
import { clamp } from './math.js';
import { Flybys } from './acoustics/flyby.js';
import { doppler } from './acoustics/propagation.js';
import { groupGain } from './acoustics/clusters.js';
import type { AudioEngine } from './audio.js';

export interface Motor {
  id: number;
  key: 'convoy' | 'turbine';
  worker?: boolean;
  x: number;
  z: number;
  elevation: number;
  rate: number;
  level: number;
}

interface Motion {
  x: number;
  z: number;
  lastMove: number;
  seen: number;
}

/** Sample visible motion outside the simulation, including interpolated guests. */
export class MovementAudio {
  private motion = new WeakMap<SimUnitState, Motion>();
  private readonly cells = new Map<number, { motor: Motor; score: number; count: number }>();
  private readonly playing = new Set<number>();
  private lastCheck = -Infinity;
  private team = -1;
  private fullVision = false;
  private flybys = new Flybys();
  private map?: Simulation['map'];
  private previousX = 0;
  private previousZ = 0;

  update(
    view: Simulation,
    ignoreFog: boolean,
    visible: (x: number, z: number) => boolean,
    cx: number,
    cz: number,
    audio: Pick<AudioEngine, 'playExpansionSfx'> & Partial<Pick<AudioEngine, 'setMotors' | 'playFlyby' | 'listener'>>
  ): void {
    const now = view.time;
    if (
      view.localTeam !== this.team ||
      now < this.lastCheck ||
      ignoreFog !== this.fullVision ||
      view.map !== this.map
    ) {
      this.flybys = new Flybys();
      this.fullVision = ignoreFog;
      this.map = view.map;
      this.motion = new WeakMap();
      this.playing.clear();
      this.lastCheck = -Infinity;
      this.team = view.localTeam;
    }
    if (view.projectiles?.length && audio.listener && audio.playFlyby) {
      const pass = this.flybys.collect(view.projectiles, now, audio.listener, visible, (x, z) =>
        view.map.getHeightAtWorld(x, z)
      );
      if (pass) audio.playFlyby(pass);
    }
    if (now - this.lastCheck < 0.12) return;
    this.cells.clear();
    let nearest: SimUnitState | undefined;
    let nearestSq = 32 * 32;
    for (const u of view.units) {
      if (u.hp <= 0 || u.garrisonedIn || (!u.flying && u.category !== 'vehicle')) continue;
      const worker = u.type === 'harvester' || u.type === 'salvager' || u.isSalvager === true;
      const dx = u.x - cx,
        dz = u.z - cz;
      const d2 = dx * dx + dz * dz;
      if (
        d2 > (worker ? 26 * 26 : 52 * 52) ||
        !visible(u.x, u.z) ||
        isEnemyUnitConcealedToViewer(u, view, view.localTeam, ignoreFog)
      )
        continue;
      const prev = this.motion.get(u);
      if (!prev || now - prev.seen > 0.5) {
        this.motion.set(u, { x: u.x, z: u.z, lastMove: -Infinity, seen: now });
        continue;
      }
      const dt = now - prev.seen;
      const vx = (u.x - prev.x) / dt,
        vz = (u.z - prev.z) / dt;
      const speed = Math.hypot(vx, vz);
      const continuous = prev.seen === this.lastCheck;
      const moved = speed > 0.5 && speed < 55;
      if (!worker && moved && now - prev.lastMove > 1.8 && d2 < nearestSq) {
        nearest = u;
        nearestSq = d2;
      }
      if (moved) prev.lastMove = now;
      prev.x = u.x;
      prev.z = u.z;
      prev.seen = now;
      if (!continuous || !moved) continue;
      const cell = (Math.floor(u.x / 12) + Math.floor(u.z / 12) * 64) * 2 + Number(u.flying);
      const group = this.cells.get(cell);
      const score = (d2 + 30) * (this.playing.has(u.id) ? 0.62 : 1) * (worker ? 3.5 : u.flying ? 0.72 : 1);
      if (group && group.score <= score) {
        group.count++;
        continue;
      }
      const distance = Math.max(2, Math.sqrt(d2));
      const radial = (dx * vx + dz * vz) / distance;
      const camera = (dx * (cx - this.previousX) + dz * (cz - this.previousZ)) / (distance * dt);
      // Avoid pitching the whole battlefield when the player jumps on the minimap.
      const relative = radial - (Math.abs(camera) > 45 ? 0 : clamp(camera, -9, 9));
      const load = clamp(speed / Math.max(1, u.speed), 0.25, 1);
      const directivity = 0.9 + (0.1 * radial) / speed;
      const motor: Motor = {
        id: u.id,
        worker,
        key: u.flying ? 'turbine' : 'convoy',
        x: u.x,
        z: u.z,
        elevation: u.flying ? Math.max(5, u.hoverHeight || 0) : 0,
        rate: (0.86 + load * 0.16) * doppler(relative),
        level: (0.55 + 0.45 * load) * directivity * (worker ? 0.29 : 1),
      };
      this.cells.set(cell, { motor, score, count: (group?.count ?? 0) + 1 });
    }
    // One low lift tone per working flight. Negative IDs keep these loops distinct from
    // chassis motors, and the shared three-voice budget still applies to crowded battles.
    for (const d of view.repairDrones ?? []) {
      if (d.ownerUnitId == null || d.hp <= 0 || !d.beamActive || !visible(d.x, d.z) || !visible(d.beamX, d.beamZ))
        continue;
      const d2 = (d.x - cx) ** 2 + (d.z - cz) ** 2;
      if (d2 > 28 ** 2) continue;
      const id = -d.ownerUnitId;
      const existing = this.cells.get(id);
      if (existing) {
        existing.motor.rate += 0.065;
        existing.motor.level += 0.04;
        continue;
      }
      this.cells.set(id, {
        score: (d2 + 20) * (this.playing.has(id) ? 0.6 : 1),
        count: 1,
        motor: { id, key: 'turbine', x: d.x, z: d.z, elevation: 3, rate: 0.55, level: 0.24, worker: true },
      });
    }
    this.lastCheck = now;
    this.previousX = cx;
    this.previousZ = cz;
    this.playing.clear();
    const motors = [...this.cells.values()]
      .sort((a, b) => a.score - b.score)
      .slice(0, 3)
      .map(({ motor, count }) => {
        this.playing.add(motor.id);
        if (!motor.worker) motor.level *= groupGain(count);
        return motor;
      });
    audio.setMotors?.(motors);
    if (nearest && (audio.listener?.height ?? 0) < 64)
      audio.playExpansionSfx(nearest.flying ? 'air_move' : 'vehicle_move', {
        wx: nearest.x,
        wz: nearest.z,
        faction: view.teams[nearest.team]?.faction,
      });
  }
}
