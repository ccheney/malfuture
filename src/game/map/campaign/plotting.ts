import { MAP_SIZE } from '../../../engine/math.js';
import { BIOME, hash2D, type TilePoint } from '../constants.js';
import type { ResolvedCampaignCell } from './types.js';
import type { CampaignDressingContext } from './dressing.js';
import type { HomeSize } from './homes/types.js';

export interface StreetMasks {
  occupied: Uint8Array;
  roads: Uint8Array;
  crossings: Uint8Array;
  resources: Uint8Array;
  place(type: string, x: number, z: number, yaw: number, scale: number): void;
}
export interface Plot extends TilePoint {
  yaw: number;
  radius: number;
}
export type HighRise = 'crown' | 'tower' | 'block' | 'corner' | 'arcade';
export type BuildingSize = Exclude<HomeSize, 'detail' | 'ground'> | HighRise;
const footprint = { monument: 4, hall: 3, shop: 1, crown: 3, tower: 2, block: 2, corner: 1, arcade: 1 } as const;
const quarter = Math.PI / 2;
export const face = (x: number, z: number) => Math.round(Math.atan2(x, z) / quarter) * quarter;

// Keep lanes, turning spaces and working yards readable at the 45 degree
// command camera. Short ground markings may extend into the sight corridor.
export class StreetPlots {
  readonly protected = new Uint8Array(MAP_SIZE * MAP_SIZE);
  readonly lowOnly = new Uint8Array(MAP_SIZE * MAP_SIZE);
  readonly water = new Uint8Array(MAP_SIZE * MAP_SIZE);
  readonly masks: StreetMasks;
  readonly ctx: CampaignDressingContext;
  constructor(ctx: CampaignDressingContext, masks: StreetMasks) {
    this.ctx = ctx;
    this.masks = masks;
    const { cells, spawns, targets, starterBase, biomes, props, playBounds: b } = ctx;
    for (let z = b.minTz; z <= b.maxTz; z++)
      for (let x = b.minTx; x <= b.maxTx; x++) {
        const n = z * MAP_SIZE + x;
        if (biomes[n] === BIOME.WATER || biomes[n] === BIOME.FORD || biomes[n] === BIOME.SEEP) this.water[n] = 1;
        if (masks.resources[n] || masks.crossings[n] || biomes[n] === BIOME.RAMP) this.protected[n] = 1;
      }
    for (const { center } of Object.values(cells)) this.clearView(center, 2);
    for (const p of targets) this.clearView(p, 3);
    for (const p of spawns) this.clearView(p, ctx.spec.homeVisitId ? 3 : 5);
    if (starterBase) {
      this.square(this.protected, starterBase.anchorTx, starterBase.anchorTz, 9);
      this.square(this.lowOnly, starterBase.anchorTx, starterBase.anchorTz, 13);
    }
    for (const p of props) {
      if (p.stage !== 'campaign_cell' || p.tx === undefined || p.tz === undefined) continue;
      if (p.type.startsWith('campaign_site_')) this.square(masks.occupied, p.tx, p.tz, 2);
      else if (p.type === 'campaign_shift_clock') this.square(masks.occupied, p.tx, p.tz, 1);
    }
  }

  private square(layer: Uint8Array, x: number, z: number, r: number) {
    const x0 = Math.max(x - r, 0),
      x1 = Math.min(x + r + 1, MAP_SIZE);
    for (let row = Math.max(z - r, 0); row <= Math.min(z + r, MAP_SIZE - 1); row++)
      layer.fill(1, row * MAP_SIZE + x0, row * MAP_SIZE + x1);
  }

  leaveBay(center: TilePoint, dx: number, dz: number, halfWidth: number, halfDepth: number) {
    const x = center.tx + dx,
      z = center.tz + dz;
    for (let j = -halfDepth; j <= halfDepth; j++)
      for (let i = -halfWidth; i <= halfWidth; i++) {
        if (this.inBounds(x + i, z + j)) this.protected[(z + j) * MAP_SIZE + x + i] = 1;
      }
  }

  private clearView({ tx, tz }: TilePoint, r: number) {
    this.square(this.protected, tx, tz, r - 1);
    this.square(this.lowOnly, tx, tz, r + 1);
    for (let d = 1; d <= r + 5; d++) this.square(this.lowOnly, tx - d, tz + d, 2);
  }

  inBounds(x: number, z: number, r = 0) {
    const b = this.ctx.playBounds;
    return x >= b.minTx + r && x <= b.maxTx - r && z >= b.minTz + r && z <= b.maxTz - r;
  }

  // Require a continuous two-tile bypass around new solid plots. We can also
  // use existing impassable land, provided the entire lot is already closed.
  private fits(x: number, z: number, r: number, wet: boolean): boolean {
    const { walkGrid, heights } = this.ctx,
      { occupied, roads } = this.masks;
    const n = z * MAP_SIZE + x;
    if (
      !this.inBounds(x, z, r) ||
      occupied[n] ||
      (r > 0 && this.lowOnly[n]) ||
      roads[n] ||
      this.protected[n] ||
      !!this.water[n] !== wet
    )
      return false;
    const margin = r + (walkGrid[n] && !wet ? 2 : 0);
    // A plot may touch the city boundary. Never leave a one-tile pinch
    // between a structure and the boundary of the playable terrain.
    const b = this.ctx.playBounds;
    if (!wet && (x - r === b.minTx + 1 || x + r === b.maxTx - 1 || z - r === b.minTz + 1 || z + r === b.maxTz - 1))
      return false;
    for (let j = -margin; j <= margin; j++)
      for (let i = -margin; i <= margin; i++) {
        const p = n + j * MAP_SIZE + i;
        if (!this.inBounds(x + i, z + j)) continue;
        if (!wet && walkGrid[p] !== walkGrid[n]) return false;
        if (Math.abs(i) > r || Math.abs(j) > r) continue;
        if (
          occupied[p] ||
          roads[p] ||
          this.protected[p] ||
          !!this.water[p] !== wet ||
          Math.abs(heights[p] - heights[n]) > 0.32
        )
          return false;
      }
    return true;
  }

  // Search around one requested frontage, facing its named destination.
  // Retain the orientation of hand-placed entrances even when nudged.
  building(
    type: string,
    kind: BuildingSize,
    x: number,
    z: number,
    search: number,
    scale: number,
    yaw?: number,
    cell?: ResolvedCampaignCell,
    wet = false
  ): Plot | undefined {
    const { walkGrid, buildGrid, seed } = this.ctx;
    const { occupied, place } = this.masks;
    const r = Math.round(footprint[kind] * scale);
    let best = Infinity,
      tx = 0,
      tz = 0;
    for (let row = z - search; row <= z + search; row++)
      for (let col = x - search; col <= x + search; col++) {
        if (cell && (col < cell.rect.minTx || col > cell.rect.maxTx || row < cell.rect.minTz || row > cell.rect.maxTz))
          continue;
        const score = (col - x) ** 2 + (row - z) ** 2 + hash2D(col, row, seed + 221);
        if (score >= best || !this.fits(col, row, r, wet)) continue;
        best = score;
        tx = col;
        tz = row;
      }
    if (best === Infinity) return undefined;
    const angle = yaw ?? (cell ? face(cell.center.tx - tx, cell.center.tz - tz) : -Math.PI / 4);
    this.square(occupied, tx, tz, r);
    if (!wet) {
      for (let j = -r; j <= r; j++)
        for (let i = -r; i <= r; i++) {
          const n = (tz + j) * MAP_SIZE + tx + i;
          walkGrid[n] = 0;
          buildGrid[n] = 0;
        }
    }
    if (!wet && r > 0) this.court(tx, tz, r);
    place(type, tx, tz, angle, scale);
    return { tx, tz, yaw: angle, radius: r };
  }

  private court(tx: number, tz: number, r: number) {
    const { biomes, moisture, seed, spec } = this.ctx;
    const id = spec.homeVisitId ?? spec.missionId;
    const green = id?.startsWith('chitin');
    const paved = id?.startsWith('glassbone') || id?.startsWith('aurelia');
    // Distinguish the forecourt from the street without changing any
    // movement classes or crossing surfaces.
    const base = green ? 0.61 : paved ? 0.24 : 0.16;
    for (let j = -r - 1; j <= r + 1; j++)
      for (let i = -r - 1; i <= r + 1; i++) {
        const n = (tz + j) * MAP_SIZE + tx + i;
        if (!this.inBounds(tx + i, tz + j) || this.protected[n] || this.masks.roads[n]) continue;
        if (biomes[n] !== BIOME.CONCRETE && biomes[n] !== BIOME.DIRT && biomes[n] !== BIOME.ASPHALT) continue;
        moisture[n] = base + hash2D(tx + i, tz + j, seed + 229) * 0.14;
        if (Math.abs(i) <= r && Math.abs(j) <= r)
          biomes[n] = green ? BIOME.DIRT : paved ? BIOME.CONCRETE : BIOME.ASPHALT;
      }
  }

  frontage(type: string, tx: number, tz: number, sx: number, sz: number, scale: number): Plot | undefined {
    const { walkGrid, buildGrid, heights } = this.ctx;
    const { roads, occupied, place } = this.masks;
    if (!this.inBounds(tx, tz, 3)) return;
    const n = tz * MAP_SIZE + tx,
      along = sx ? MAP_SIZE : 1,
      across = sz ? MAP_SIZE : 1;
    for (let j = -3; j <= 3; j++)
      for (let i = -2; i <= 2; i++) {
        const k = n + j * along + i * across;
        if (!walkGrid[k]) return;
        if (
          i === 0 &&
          Math.abs(j) < 2 &&
          (this.lowOnly[k] ||
            this.protected[k] ||
            this.water[k] ||
            roads[k] ||
            occupied[k] ||
            Math.abs(heights[n] - heights[k]) > 0.26)
        )
          return;
      }
    for (const k of [n - along, n, n + along]) {
      walkGrid[k] = 0;
      buildGrid[k] = 0;
      occupied[k] = 1;
    }
    const yaw = Math.atan2(sx, sz);
    place(type, tx, tz, yaw, scale);
    return { tx, tz, yaw, radius: 1 };
  }

  small(type: string, x: number, z: number, yaw: number, scale: number, ground = false, wet = false) {
    if (!this.inBounds(x, z)) return false;
    const n = z * MAP_SIZE + x;
    const { occupied, roads, place } = this.masks;
    if (occupied[n] || this.protected[n] || !!this.water[n] !== wet) return false;
    if (!ground && (this.lowOnly[n] || roads[n])) return false;
    if (!wet && !this.ctx.walkGrid[n]) return false;
    occupied[n] = 1;
    place(type, x, z, yaw, scale);
    return true;
  }
}
