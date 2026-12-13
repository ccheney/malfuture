import type { Simulation, SimUnitState } from '../game/simulation.js';
import { isEnemyUnitConcealedToViewer } from '../game/visibilityHelpers.js';
import type { AudioEngine } from './audio.js';

/** One nearby acceleration per group. Track motion outside the sim, including interpolated guests. */
export class MovementAudio {
  private readonly motion = new WeakMap<SimUnitState, { x: number; z: number; lastMove: number; seen: number }>();
  private lastCheck = -Infinity;

  update(
    view: Simulation,
    ignoreFog: boolean,
    visible: (x: number, z: number) => boolean,
    cx: number,
    cz: number,
    audio: Pick<AudioEngine, 'playExpansionSfx'>
  ): void {
    const now = view.time;
    if (now >= this.lastCheck && now - this.lastCheck < 0.12) return;
    this.lastCheck = now;
    let nearest: SimUnitState | undefined;
    let nearestSq = Infinity;
    for (const u of view.units) {
      if (u.hp <= 0 || u.garrisonedIn || (!u.flying && u.category !== 'vehicle')) continue;
      const d2 = (u.x - cx) ** 2 + (u.z - cz) ** 2;
      if (d2 > 32 * 32 || !visible(u.x, u.z) || isEnemyUnitConcealedToViewer(u, view, view.localTeam, ignoreFog))
        continue;
      const prev = this.motion.get(u);
      if (!prev || now < prev.seen || now - prev.seen > 0.5) {
        this.motion.set(u, { x: u.x, z: u.z, lastMove: -Infinity, seen: now });
        continue;
      }
      const moved = (u.x - prev.x) ** 2 + (u.z - prev.z) ** 2 > 0.01;
      if (moved && now - prev.lastMove > 0.65 && d2 < nearestSq) {
        nearest = u;
        nearestSq = d2;
      }
      if (moved) prev.lastMove = now;
      prev.x = u.x;
      prev.z = u.z;
      prev.seen = now;
    }
    if (nearest)
      audio.playExpansionSfx(nearest.flying ? 'air_move' : 'vehicle_move', {
        wx: nearest.x,
        wz: nearest.z,
        faction: view.teams[nearest.team]?.faction,
      });
  }
}
