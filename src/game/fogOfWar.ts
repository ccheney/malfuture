/**
 * 80x80 Fog of War system:
 *   0 = unexplored (shroud)
 *   1 = explored (dimmed terrain memory)
 *   2 = visible (full real-time vision)
 * Builds RGBA8 texData (80x80x4) for terrain shader & minimap.
 */

import { TILE_SIZE, MAP_SIZE, clamp } from '../engine/math.js';
import { BUILDINGS, UNITS } from './config.js';
import type { BuildingState, SimulationLike, UnitState } from './types.js';

export const FOG_UNEXPLORED = 0;
export const FOG_EXPLORED = 1;
export const FOG_VISIBLE = 2;

export interface FogOfWarOptions {
  trackTexture?: boolean;
}

export class FogOfWar {
  size: number;
  grid: Uint8Array;
  _trackTexture: boolean;
  texData: Uint8Array | null;
  version: number;

  constructor(size = MAP_SIZE, opts: FogOfWarOptions = {}) {
    this.size = size;
    const N = size * size;
    this.grid = new Uint8Array(N);
    this._trackTexture = opts?.trackTexture !== false;
    this.texData = this._trackTexture ? new Uint8Array(N * 4) : null;
    this.version = 1;
    this.syncTexData();
  }

  reset(): void {
    this.grid.fill(FOG_UNEXPLORED);
    this.syncTexData();
    this.version++;
  }

  revealCircle(centerTx: number, centerTz: number, radiusTiles: number): void {
    const r = Math.max(1, radiusTiles);
    const r2 = r * r;
    const minX = Math.max(0, Math.floor(centerTx - r));
    const maxX = Math.min(this.size - 1, Math.ceil(centerTx + r));
    const minZ = Math.max(0, Math.floor(centerTz - r));
    const maxZ = Math.min(this.size - 1, Math.ceil(centerTz + r));

    for (let tz = minZ; tz <= maxZ; tz++) {
      const dz = tz + 0.5 - centerTz;
      for (let tx = minX; tx <= maxX; tx++) {
        const dx = tx + 0.5 - centerTx;
        if (dx * dx + dz * dz <= r2) {
          this.grid[tz * this.size + tx] = FOG_VISIBLE;
        }
      }
    }
  }

  /**
   * Updates visibility from team 0 (or specified team) units & buildings.
   * Accepts either (sim, team = 0) or (units, buildings, team = 0).
   */
  update(
    simOrUnits: SimulationLike | UnitState[] | null | undefined,
    buildingsOrTeam: BuildingState[] | number = 0,
    maybeTeam = 0
  ): void {
    let units: UnitState[];
    let buildings: BuildingState[];
    let team: number;
    if (Array.isArray(simOrUnits)) {
      units = simOrUnits;
      buildings = Array.isArray(buildingsOrTeam) ? buildingsOrTeam : [];
      team = maybeTeam;
    } else {
      units = simOrUnits?.units || [];
      buildings = simOrUnits?.buildings || [];
      team = typeof buildingsOrTeam === 'number' ? buildingsOrTeam : 0;
    }

    const N = this.grid.length;
    for (let i = 0; i < N; i++) {
      if (this.grid[i] === FOG_VISIBLE) {
        this.grid[i] = FOG_EXPLORED;
      }
    }

    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (!b || b.hp <= 0 || b.team !== team) continue;
      const sight = b.sight || BUILDINGS[b.type]?.sight || 8;
      this.revealCircle(b.tx + b.w * 0.5, b.tz + b.h * 0.5, sight);
    }

    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (!u || u.hp <= 0 || u.team !== team) continue;
      const sight = u.sight || UNITS[u.type]?.sight || 8;
      this.revealCircle(u.x / TILE_SIZE, u.z / TILE_SIZE, sight);
    }

    this.syncTexData();
    this.version++;
  }

  syncTexData(): void {
    if (!this._trackTexture || !this.texData) return;
    const N = this.grid.length;
    for (let i = 0; i < N; i++) {
      const state = this.grid[i];
      const v = state === FOG_VISIBLE ? 255 : state === FOG_EXPLORED ? 115 : 0;
      const off = i * 4;
      this.texData[off] = v;
      this.texData[off + 1] = v;
      this.texData[off + 2] = v;
      this.texData[off + 3] = 255;
    }
  }

  getVisibility(tx: number, tz: number): number {
    if (tx < 0 || tx >= this.size || tz < 0 || tz >= this.size) return FOG_UNEXPLORED;
    return this.grid[tz * this.size + tx];
  }

  isVisible(tx: number, tz: number): boolean {
    return this.getVisibility(tx, tz) === FOG_VISIBLE;
  }

  isExplored(tx: number, tz: number): boolean {
    return this.getVisibility(tx, tz) >= FOG_EXPLORED;
  }

  isWorldVisible(wx: number, wz: number): boolean {
    if (!Number.isFinite(wx) || !Number.isFinite(wz)) return false;
    const tx = clamp(Math.floor(wx / TILE_SIZE), 0, this.size - 1);
    const tz = clamp(Math.floor(wz / TILE_SIZE), 0, this.size - 1);
    return this.grid[tz * this.size + tx] === FOG_VISIBLE;
  }

  isWorldExplored(wx: number, wz: number): boolean {
    if (!Number.isFinite(wx) || !Number.isFinite(wz)) return false;
    const tx = clamp(Math.floor(wx / TILE_SIZE), 0, this.size - 1);
    const tz = clamp(Math.floor(wz / TILE_SIZE), 0, this.size - 1);
    return this.grid[tz * this.size + tx] >= FOG_EXPLORED;
  }

  isFootprintExplored(tx: number, tz: number, w = 1, h = 1): boolean {
    const minX = Math.max(0, Math.floor(tx));
    const maxX = Math.min(this.size - 1, Math.floor(tx + w - 1));
    const minZ = Math.max(0, Math.floor(tz));
    const maxZ = Math.min(this.size - 1, Math.floor(tz + h - 1));
    for (let z = minZ; z <= maxZ; z++) {
      const row = z * this.size;
      for (let x = minX; x <= maxX; x++) {
        if (this.grid[row + x] >= FOG_EXPLORED) return true;
      }
    }
    return false;
  }
}
