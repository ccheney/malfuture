import { distributeSkyline } from './skyline.js';
import { MAP_SIZE } from '../../../engine/math.js';
import { hash2D } from '../constants.js';
import { isWalkBlockingProp } from '../propPlacement.js';
import { SURVEY_GRID_COORDS, type CampaignCommandId, type SurveyGridCoord } from '../../campaign/types.js';
import type { ChapterSet } from './chapters/types.js';
import type { HomePlan, HomeSize } from './homes/types.js';
import type { CampaignDressingContext } from './dressing.js';
import { chapterPlans, chapterSizes, homePlans, localModelId } from './districtPlans.js';
import { StreetPlots, type HighRise, type Plot, type StreetMasks } from './plotting.js';
import type { ResolvedCampaignCell } from './types.js';

const pi = Math.PI;
const homeSurface: Record<CampaignCommandId, ChapterSet['surface']> = {
  ironbloom: 'foundry',
  glassbone: 'neon',
  chitin: 'root',
  aurelia: 'salt',
  rustborn: 'scrap',
};

function civicScale(key: string): HomeSize {
  if (key.startsWith('campaign_paint_') || key.startsWith('campaign_plate_')) return 'ground';
  if (!isWalkBlockingProp(key)) return 'detail';
  if (/^(trace|grove)|[Cc]rate|[Hh]ose|[Rr]ack|[Cc]art|[Bb]ike|[Pp]allet|[Ll]amp|[Ss]ign|[Bb]arrel|[Bb]ench/.test(key))
    return 'shop';
  return 'hall';
}

interface Program {
  command: CampaignCommandId;
  home?: HomePlan;
  chapter?: ChapterSet;
  visit: 1 | 2 | 3;
  surface: ChapterSet['surface'];
  sizes: Readonly<Record<string, HomeSize>>;
  street: readonly string[];
}

function programFor({ missionId, homeVisitId }: CampaignDressingContext['spec']): Program | undefined {
  const id = homeVisitId ?? missionId;
  if (!id) return;
  const command = id.split('-')[0] as CampaignCommandId;
  const home = homeVisitId ? homePlans[command] : undefined;
  const chapter = missionId ? chapterPlans[missionId] : undefined;
  if (!chapter && !home) return;
  return {
    command,
    home,
    chapter,
    visit: homeVisitId ? (Number(homeVisitId.at(-1)) as 1 | 2 | 3) : 1,
    surface: chapter?.surface ?? homeSurface[command],
    sizes: home?.sizes ?? chapterSizes[command],
    street: home?.street ?? chapter!.street,
  };
}

// A local installation has a road edge for furniture, an open apron, and
// deeper plots for workshops. Give special addresses first choice of land.
class District {
  private plots: StreetPlots;
  private ctx: CampaignDressingContext;
  private plan: Program;
  private addresses: Plot[] = [];

  private get count() {
    return this.ctx.props.length;
  }
  private readonly target: number;
  private readonly ground: string;
  private readonly detail: string;
  constructor(ctx: CampaignDressingContext, masks: StreetMasks, plan: Program, amount: number) {
    this.plots = new StreetPlots(ctx, masks);
    this.ctx = ctx;
    this.plan = plan;
    this.target = this.count + amount;

    this.ground = 'campaign_ground_' + plan.surface + '_';
    this.detail = 'campaign_detail_' + plan.surface + '_';
  }
  private model(key: string) {
    return localModelId(this.plan.command, !!this.plan.home, key);
  }
  private kind(key: string) {
    return key.startsWith('@') ? civicScale(key.slice(1)) : this.plan.sizes[key];
  }
  private choose(pool: readonly string[], x: number, z: number, salt = 0) {
    return pool[Math.floor(hash2D(x, z, this.ctx.seed + salt) * pool.length)];
  }
  private near(key: string, x: number, z: number, yaw: number, search: number, scale = 1, cell?: ResolvedCampaignCell) {
    const size = this.kind(key),
      type = this.model(key);
    const wet = cell
      ? cell.surface === 'deep_water' || cell.surface === 'shallow_water' || cell.surface === 'seep'
      : !!this.plots.water[z * MAP_SIZE + x];
    if (size === 'detail' || size === 'ground') {
      // Wall signs and parcels stay with their owners. No scatter outside the address.
      for (let r = 0; r <= search; r++)
        for (let dz = -r; dz <= r; dz++)
          for (let dx = -r; dx <= r; dx++) {
            if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
            const cx = x + dx,
              cz = z + dz;
            if (cell && (cx < cell.rect.minTx || cx > cell.rect.maxTx || cz < cell.rect.minTz || cz > cell.rect.maxTz))
              continue;
            if (this.plots.small(type, cx, cz, yaw, scale, size === 'ground', wet)) return true;
          }
      return false;
    }
    const plot = this.plots.building(type, size, x, z, search, scale, yaw, cell, wet);
    if (!plot) return false;
    this.addresses.push(plot);
    return true;
  }

  // Frame the first playable shot from behind the player. The existing
  // assembly, underpass and side wings stay in place on return visits.
  private arrival(home: HomePlan) {
    const origin = this.ctx.spawns.find((sp) => sp.team === 0) ?? this.ctx.cells.C3.center;
    for (const [key, dx, dz, yaw, scale] of home.arrival) {
      const x = origin.tx + dx,
        z = origin.tz + dz;
      const angle = yaw ?? Math.atan2(-dx, -dz);
      if (!this.near(key, x, z, angle, 4, scale)) this.near(key, x, z, angle, 7, (scale ?? 1) * 0.82);
    }
  }

  private address(coord: SurveyGridCoord, keys: readonly string[], support = false) {
    const cell = this.ctx.cells[coord],
      { tx, tz } = cell.center;
    const narrow = Math.min(cell.rect.maxTx - cell.rect.minTx, cell.rect.maxTz - cell.rect.minTz) < 14;
    const dirs = [
      [1, -1],
      [1, 1],
      [-1, -1],
      [0, -1],
      [1, 0],
      [-1, 0],
      [0, 1],
    ];
    keys.forEach((key, i) => {
      if (!this.plan.home && support !== key.startsWith('@')) return;
      const [dx, dz] = dirs[i % dirs.length];
      const d = this.kind(key) === 'detail' || this.kind(key) === 'ground' ? 4 : narrow ? 4 : 7;
      const x = tx + dx * d,
        z = tz + dz * d,
        yaw = Math.atan2(-dx, -dz);
      if (this.near(key, x, z, yaw, 6, narrow ? 0.8 : 1, cell)) return;
      const search = Math.ceil(Math.max(cell.rect.maxTx - cell.rect.minTx, cell.rect.maxTz - cell.rect.minTz) / 2) + 1;
      if (this.near(key, tx, tz, yaw, search, narrow ? 0.74 : 0.82, cell)) return;
      // Fit a compact variant within the same address on narrow streets.
      const scales = this.kind(key) === 'monument' ? [0.61, 0.37] : this.kind(key) === 'shop' ? [0.62, 0.35] : [0.48];
      for (const scale of scales) if (this.near(key, tx, tz, yaw, search, scale, cell)) return;
      // If a deployment apron fills the entire block, move its kiosk to
      // the nearest safe entrance along the outside of that apron.
      if (!support && !this.plan.home && this.kind(key) === 'shop') {
        if (!this.near(key, tx, tz, yaw, search + 5, 0.82)) this.near(key, tx, tz, yaw, search + 8, 0.62);
      }
    });
  }

  private route(from: SurveyGridCoord, to: SurveyGridCoord, key: string) {
    const { cells } = this.ctx;
    const a = cells[from].center,
      b = cells[to].center;
    const dx = b.tx - a.tx,
      dz = b.tz - a.tz;
    const length = Math.hypot(dx, dz),
      angle = Math.atan2(dx, dz);
    const ground = this.kind(key) === 'ground';
    for (let t = 4; t < length - 2; t += ground ? 4 : 6) {
      const x = Math.round(a.tx + (dx * t + dz * (ground ? 0 : 3)) / length);
      const z = Math.round(a.tz + (dz * t - dx * (ground ? 0 : 3)) / length);
      this.near(key, x, z, angle, 1, 0.84);
    }
  }

  // A street wall descends from the back of each district towards the
  // playable forecourt. Step tall buildings down to narrow corner houses
  // where the cross streets and courtyards leave smaller frontage.
  private highStreet() {
    const { cells, seed, spawns } = this.ctx;
    const { command, home } = this.plan;
    const raise = (
      kind: HighRise,
      x: number,
      z: number,
      search: number,
      scale: number,
      cell?: ResolvedCampaignCell
    ) => {
      const tower = this.plots.building(
        'campaign_tower_' + command + '_' + kind,
        kind,
        x,
        z,
        search,
        scale,
        undefined,
        cell
      );
      if (tower) this.addresses.push(tower);
      return tower;
    };
    const spawn = spawns.find((s) => s.team === 0);
    if (spawn && home) {
      for (const [dx, dz, kind] of [
        [11, -11, 'crown'],
        [-4, -11, 'tower'],
        [11, 4, 'tower'],
        [-11, -11, 'block'],
        [11, 11, 'block'],
      ] as const) {
        const x = spawn.tx + dx,
          z = spawn.tz + dz;
        if (!raise(kind, x, z, 5, 1.1)) raise('corner', x, z, 4, 1.05);
      }
    }
    for (const coord of SURVEY_GRID_COORDS) {
      const cell = cells[coord],
        { rect: r, center } = cell;
      const step = home ? 6 : 5;
      const { tx, tz } = center;
      const density = hash2D(tx, tz, seed + 454);
      const x0 = r.maxTx - 2,
        z0 = r.minTz + 2;
      // Two long frontages meet on a taller corner. Variation comes from
      // plot size and frontage, keeping the opposite corner an open court.
      if (density > 0.47 || home) raise('crown', x0 - 1, z0 + 1, 4, 1.04, cell);
      for (let arm = 0; arm < 2; arm++) {
        const length = arm ? r.maxTz - r.minTz : r.maxTx - r.minTx;
        for (let t = arm ? step : 0; t < length - 1; t += step) {
          const x = arm ? x0 : x0 - t,
            z = arm ? z0 + t : z0;
          const scale = 0.97 + hash2D(x, z, seed + 323) * 0.19;
          const key = t > length * 0.68 ? 'block' : 'tower';
          if (!raise(key, x, z, 3, scale, cell)) {
            const small = t > length * 0.7 ? 'arcade' : density < 0.24 ? 'corner' : density > 0.76 ? 'block' : 'tower';
            raise(small, x, z, 3, small === 'tower' || small === 'block' ? 0.72 : scale, cell);
          }
        }
      }
    }
  }

  // Orient smaller row buildings into courts. Keep a working clearance
  // between the buildings and give the diagonally opposite corners open sky.
  private blocks() {
    const { cells, seed } = this.ctx;
    const { home, chapter } = this.plan;
    const pitch = home ? 7 : 9;
    for (const coord of SURVEY_GRID_COORDS) {
      const c = cells[coord],
        r = c.rect;
      const pool = home ? home.cells[coord].filter((k) => ['hall', 'shop'].includes(this.kind(k))) : chapter!.lots;
      if (!pool.length) continue;
      for (let z = r.minTz + 3; z < r.maxTz; z += pitch) {
        for (let x = r.minTx + 3; x < r.maxTx; x += pitch) {
          if (!home && hash2D(x, z, seed + 71) < 0.25) continue;
          const key = this.choose(pool, x, z, 551);
          const size = this.kind(key);
          if (size === 'detail' || size === 'ground') continue;
          const scale = (home ? 0.82 : 0.73) + hash2D(x, z, seed + 41) * 0.19;
          const plot = this.plots.building(this.model(key), size, x, z, 2, scale, undefined, c);
          if (plot) this.addresses.push(plot);
        }
      }
    }
  }

  // Narrow parcels turn their common wall towards the arterial. In compact
  // chapters they give a block a street face without taking a full courtyard.
  private frontages() {
    const { playBounds: b, seed } = this.ctx;
    const { roads } = this.plots.masks;
    for (const [sx, sz] of [
      [0, 1],
      [-1, 0],
      [0, -1],
      [1, 0],
    ]) {
      const along = sx ? MAP_SIZE : 1;
      const inward = sx + sz * MAP_SIZE;
      for (let z = b.minTz + 1; z < b.maxTz; z++)
        for (let x = b.minTx + 1; x < b.maxTx; x++) {
          const n = z * MAP_SIZE + x;
          if (roads[n] || !roads[n + inward] || !roads[n + inward + along] || !roads[n + inward - along]) continue;
          const back = sx < 0 || sz > 0;
          const model = 'campaign_tower_' + this.plan.command + (back ? '_gallery' : '_market');
          const plot = this.plots.frontage(model, x - sx, z - sz, sx, sz, 0.91 + hash2D(x, z, seed + 151) * 0.1);
          if (plot) this.addresses.push(plot);
        }
    }
  }

  private facade({ tx, tz, yaw, radius }: Plot) {
    const { plots, ctx, plan } = this;
    const dx = Math.sin(yaw),
      dz = Math.cos(yaw);
    const street = plan.street;
    const side = hash2D(tx, tz, ctx.seed + 172) < 0.5 ? 1 : -1;
    for (let j = -radius; j <= radius; j++) {
      const u = tx + dx * (radius + 1) + dz * j,
        v = tz + dz * (radius + 1) - dx * j;
      const x = Math.round(u),
        z = Math.round(v);
      const key = this.choose(street, x, z, 45);
      const kit = this.kind(key);
      const furniture = kit === 'detail' && j === side * radius;
      const model = furniture ? this.model(key) : j === -side * radius ? this.detail + 'lamp' : this.ground + 'curb';
      plots.small(model, x, z, yaw, furniture ? 0.92 : 1, !furniture && j !== -side * radius);
      // Pipes and scuppers flank the working side of the building.
      const px = Math.round(tx + dx * j + dz * (radius + 1) * side),
        pz = Math.round(tz + dz * j - dx * (radius + 1) * side);
      plots.small(this.ground + (j === 0 ? 'hatch' : 'seam'), px, pz, yaw + pi / 2, 1, true);
    }
  }

  // Follow the actual road boundary. Low, continuous edges line the passage;
  // intermittent lamps, rails and market equipment sit on the landward side.
  private roads() {
    const { playBounds: b, seed } = this.ctx;
    const { roads } = this.plots.masks;
    for (let z = b.minTz; z <= b.maxTz; z++)
      for (let x = b.minTx; x <= b.maxTx; x++) {
        const n = z * MAP_SIZE + x;
        if (!roads[n]) continue;
        for (const [dx, dz] of [
          [0, 1],
          [1, 0],
          [0, -1],
          [-1, 0],
        ]) {
          const edge = n + dx + dz * MAP_SIZE;
          if (roads[edge] || !this.plots.inBounds(x + dx, z + dz)) continue;
          const yaw = Math.atan2(-dx, -dz),
            along = dx ? z : x;
          const slot = (along + seed) % 12;
          this.plots.small(this.ground + (slot === 4 ? 'drain' : 'curb'), x + dx, z + dz, yaw, 1, true);
          if (slot === 0 || slot === 6 || slot === 7 || slot === 8) {
            const name = slot === 0 ? 'lamp' : slot === 6 ? 'marker' : 'rail';
            this.plots.small(this.detail + name, x + dx * 2, z + dz * 2, yaw, 1);
          }
        }
      }
  }
  run() {
    const { home, chapter, visit } = this.plan;
    if (home) {
      this.arrival(home);
      for (const coord of SURVEY_GRID_COORDS)
        this.address(coord, [...(home.visits[visit][coord] ?? []), ...home.cells[coord]]);
    } else if (chapter) {
      for (const [coord, ...bay] of chapter.turningBays ?? [])
        this.plots.leaveBay(this.ctx.cells[coord].center, ...bay);
      for (const [coord, keys] of Object.entries(chapter.sites)) this.address(coord as SurveyGridCoord, keys);
      for (const [from, to, key] of chapter.routes) this.route(from, to, key);
    }
    this.highStreet();
    if (chapter)
      for (const [coord, keys] of Object.entries(chapter.sites)) this.address(coord as SurveyGridCoord, keys, true);
    this.blocks();
    this.frontages();
    for (const entry of this.addresses) this.facade(entry);
    this.roads();
    if (this.count < this.target) this.courts();
  }
  private courts() {
    const { cells, seed } = this.ctx;
    const { surface, street } = this.plan;
    const details = street.filter((key) => this.kind(key) === 'detail');
    const green = surface === 'root' || surface === 'garden';
    const banks = surface === 'salt' || surface === 'harbor';
    // Recessed loading bays, shop thresholds, terraces and utility lines.
    // Work in rounds over all addresses so a compact first ward can't spend
    // the whole map's budget. Keep clear pockets between groups.
    for (let row = 0; row < 8 && this.count < this.target; row++) {
      for (const coord of SURVEY_GRID_COORDS) {
        const { center, rect } = cells[coord];
        const vertical = (center.tx + center.tz + seed) % 2 === 0;
        const span = vertical ? rect.maxTz - rect.minTz : rect.maxTx - rect.minTx;
        const cross = vertical ? rect.maxTx - rect.minTx : rect.maxTz - rect.minTz;
        const zone = hash2D(center.tx, center.tz, seed + 326);
        const side = row % 2 === 0 ? 1 : -1;
        const strip = side * (Math.floor(cross / 2) - 2 - Math.floor(row / 2) * 4);
        if (Math.abs(strip) < 2 || strip * side < 0) continue;
        const yaw = vertical ? (-side * pi) / 2 : side === 1 ? pi : 0;
        for (let t = 1; t < span && this.count < this.target; t++) {
          const x = vertical ? center.tx + strip : rect.minTx + t;
          const z = vertical ? rect.minTz + t : center.tz + strip;
          const roll = (t + Math.floor(zone * 9)) % 10;
          if (roll === 0 || roll === 9) continue;
          const wet = !!this.plots.water[z * MAP_SIZE + x];
          if (wet) {
            if (roll === 2 || roll === 8) this.plots.small(this.detail + 'marker', x, z, yaw, 1.39, false, true);
            continue;
          }
          const floor = roll === 5 || roll === 6 || roll === 7;
          let key =
            roll === 1 ? 'terminal' : roll === 2 ? 'supply' : roll === 3 ? 'store' : roll === 4 ? 'marker' : 'rail';
          if (roll === 8 && details.length) {
            this.plots.small(this.model(this.choose(details, x, z, 210)), x, z, yaw, 0.92);
            continue;
          }
          if (floor)
            key = surface === 'rail' ? 'sleeper' : banks ? 'drain' : green ? 'curb' : roll === 6 ? 'hatch' : 'seam';
          this.plots.small((floor ? this.ground : this.detail) + key, x, z, yaw, floor ? 1 : 0.83, floor);
        }
      }
    }
    this.utilityLines();
  }

  private utilityLines() {
    const { seed, playBounds: b } = this.ctx;
    // Continuous seams, access panels and service ducts take the remaining
    // space on the ground, with taller debris confined to the loading bays.
    const courses = [3, 7, 1, 5, 0, 4, 6, 2];
    for (const lane of courses) {
      for (let z = b.minTz; z <= b.maxTz; z++)
        for (let x = b.minTx; x <= b.maxTx; x++) {
          if (this.count >= this.target) return;
          const n = z * MAP_SIZE + x;
          const along = this.plots.masks.roads[n] !== 0;
          const horizontal = along
            ? !!this.plots.masks.roads[n + 1]
            : (Math.floor((x + seed) / 18) + Math.floor(z / 18)) % 2 === 0;
          if (((horizontal ? z : x) + seed) % 8 !== lane) continue;
          const offset = ((horizontal ? x : z) + seed) % 12;
          if (this.plots.water[n]) continue;
          const rail = this.plan.surface === 'rail' && along;
          const part = rail
            ? 'sleeper'
            : along
              ? offset === 0
                ? 'stud'
                : 'joint'
              : offset === 0
                ? 'hatch'
                : offset < 3
                  ? 'drain'
                  : offset < 6
                    ? 'joint'
                    : 'wear';
          const tone = hash2D(x, z, seed + 544);
          const angle = part === 'wear' ? pi * tone : (horizontal ? 0 : pi / 2) + (rail ? pi / 2 : 0);
          this.plots.small(this.ground + part, x, z, angle, part === 'wear' ? 0.6 + tone * 0.44 : 1, true);
        }
    }
  }
}

export function dressStreets(ctx: CampaignDressingContext, masks: StreetMasks, originalCount: number) {
  const plan = programFor(ctx.spec);
  if (!plan) return;
  const area = ctx.playBounds.widthTiles * ctx.playBounds.heightTiles;
  const target = plan.home ? Math.ceil(area / 9) : originalCount * 10;
  new District(ctx, masks, plan, target - originalCount).run();
  distributeSkyline(ctx, plan.command);
}
