/**
 * Routes for whole armies. Instead of one search per unit, everybody with a destination in the
 * same few tiles follows one search made outwards from there.
 *
 * A route depends on the grid, the kind of mover, its two tiles and the landmarks of its own order,
 * and on nothing else. What other orders asked and how far a search got never show in a result. So the host, its guests,
 * a replay seek and a loaded match agree, and none of this belongs in a save or a snapshot.
 */
import { MAP_SIZE } from '../../engine/math.js';

const TILES = MAP_SIZE * MAP_SIZE;
const DX = [1, -1, 0, 0, 1, -1, 1, -1] as const;
const DZ = [0, 0, 1, -1, 1, 1, -1, -1] as const;
const STEP = Int16Array.from(DX, (dx, i) => dx + DZ[i] * MAP_SIZE);
// For each direction, the bit of the opposite one.
const BACK = Uint8Array.of(2, 1, 8, 4, 128, 64, 32, 16);

// Whole numbers add up exactly, so routes that tie do so in every engine. 17/12 stands in for the
// square root of two (0.17% over). A step into a ford costs a quarter more.
const STRAIGHT = 48;
const DIAGONAL = 68;
const FORD_STRAIGHT = 60;
const FORD_DIAGONAL = 85;
const UNSEEN = 0x7fffffff;

/** Shorter walks get a search from their own goal. It is small, and a detour would show. */
const NEARBY = 24 * STRAIGHT;
/** A shared way may be this much longer than the shortest can be. Otherwise the unit gets its own. */
const SLACK = 0.02;
const SPARE = 4 * STRAIGHT;
/** Landmarks farther than this from a goal have nothing to say about it. */
const AROUND = 24 * STRAIGHT;
/** Few enough for an army of both kinds of mover to keep every field it needs. */
const MAX_LANDMARKS = 14;
const MAX_FIELDS = 32;
/** How many tiles to either side of a corner units spread out, in squares of this many tiles. */
const LANES = 1;
const CELL = 16;

export interface Ground {
  /** Per tile, the legal steps out of it: a bit per direction, in the order of DX and DZ. */
  moves: Uint16Array;
  /** 1 where the mover has to wade. */
  fords: Uint8Array;
  /** Plain sight between two tile centres, with no ford in between if avoidFord. */
  sees: (from: number, to: number, avoidFord: boolean) => boolean;
}

function straightLine(a: number, b: number): number {
  const dx = (a % MAP_SIZE) - (b % MAP_SIZE);
  const dz = Math.floor(a / MAP_SIZE) - Math.floor(b / MAP_SIZE);
  return Math.sqrt(dx * dx + dz * dz);
}

function octile(a: number, b: number): number {
  const dx = Math.abs((a % MAP_SIZE) - (b % MAP_SIZE));
  const dz = Math.abs(Math.floor(a / MAP_SIZE) - Math.floor(b / MAP_SIZE));
  return STRAIGHT * Math.max(dx, dz) + (DIAGONAL - STRAIGHT) * Math.min(dx, dz);
}

/** Every shortest way to one goal, worked out only as far as somebody asked. */
export class GoalField {
  private readonly dist = new Int32Array(TILES);
  // The straightest of the shortest ways on: its length and next corner. -1 where not asked yet.
  private readonly rest = new Float32Array(TILES);
  private readonly corner = new Uint16Array(TILES);
  private readonly wades = new Uint8Array(TILES);
  // Tiles by distance in bands of one straight step. No step is shorter, so nothing in a band can
  // still shorten another tile's distance to below that band.
  private readonly bands: number[][] = [[], [], []];
  private readonly counts = [0, 0, 0];
  private band = 0;
  ground: Ground;
  goal = 0;

  constructor(ground: Ground) {
    this.ground = ground;
  }

  aim(ground: Ground, goal: number): this {
    this.ground = ground;
    this.goal = goal;
    this.dist.fill(UNSEEN);
    this.rest.fill(-1);
    this.counts.fill(0);
    this.band = 0;
    this.dist[goal] = 0;
    this.rest[goal] = 0;
    this.corner[goal] = goal;
    this.wades[goal] = this.ground.fords[goal];
    this.bands[0][0] = goal;
    this.counts[0] = 1;
    return this;
  }

  touches(minX: number, minZ: number, maxX: number, maxZ: number): boolean {
    for (let z = minZ; z <= maxZ; z++)
      for (let x = minX; x <= maxX; x++) {
        if (this.dist[z * MAP_SIZE + x] !== UNSEEN) return true;
      }
    return false;
  }

  /** Walking distance from a tile to the goal, or Infinity. */
  distance(tile: number): number {
    const { dist, bands, counts } = this;
    const { moves, fords } = this.ground;
    while (dist[tile] >= this.band * STRAIGHT && counts[0] + counts[1] + counts[2] > 0) {
      const floor = this.band * STRAIGHT;
      const now = this.band % 3;
      const open = bands[now];
      const waiting = counts[now];
      const soon = bands[(now + 1) % 3];
      const later = bands[(now + 2) % 3];
      let soonCount = counts[(now + 1) % 3];
      let laterCount = counts[(now + 2) % 3];
      for (let n = 0; n < waiting; n++) {
        const idx = open[n];
        const here = dist[idx];
        if (here < floor) continue; // A shorter way was found since.
        const legal = moves[idx];
        // This visits the whole map, so the eight steps are written out: twice as fast as a loop.
        // Units walk them the other way, and a bridge rail can tell the two apart: ask the tile they
        // come from too.
        let from = 0;
        let cost = here + (fords[idx] ? FORD_STRAIGHT : STRAIGHT);
        let skips = cost >= floor + 2 * STRAIGHT;
        if (legal & 1 && dist[(from = idx + 1)] > cost && moves[from] & 2) {
          dist[from] = cost;
          if (skips) later[laterCount++] = from;
          else soon[soonCount++] = from;
        }
        if (legal & 2 && dist[(from = idx - 1)] > cost && moves[from] & 1) {
          dist[from] = cost;
          if (skips) later[laterCount++] = from;
          else soon[soonCount++] = from;
        }
        if (legal & 4 && dist[(from = idx + MAP_SIZE)] > cost && moves[from] & 8) {
          dist[from] = cost;
          if (skips) later[laterCount++] = from;
          else soon[soonCount++] = from;
        }
        if (legal & 8 && dist[(from = idx - MAP_SIZE)] > cost && moves[from] & 4) {
          dist[from] = cost;
          if (skips) later[laterCount++] = from;
          else soon[soonCount++] = from;
        }
        if (legal & 0xf0) {
          cost = here + (fords[idx] ? FORD_DIAGONAL : DIAGONAL);
          skips = cost >= floor + 2 * STRAIGHT;
          if (legal & 16 && dist[(from = idx + MAP_SIZE + 1)] > cost && moves[from] & 128) {
            dist[from] = cost;
            if (skips) later[laterCount++] = from;
            else soon[soonCount++] = from;
          }
          if (legal & 32 && dist[(from = idx + MAP_SIZE - 1)] > cost && moves[from] & 64) {
            dist[from] = cost;
            if (skips) later[laterCount++] = from;
            else soon[soonCount++] = from;
          }
          if (legal & 64 && dist[(from = idx - MAP_SIZE + 1)] > cost && moves[from] & 32) {
            dist[from] = cost;
            if (skips) later[laterCount++] = from;
            else soon[soonCount++] = from;
          }
          if (legal & 128 && dist[(from = idx - MAP_SIZE - 1)] > cost && moves[from] & 16) {
            dist[from] = cost;
            if (skips) later[laterCount++] = from;
            else soon[soonCount++] = from;
          }
        }
      }
      counts[now] = 0;
      counts[(now + 1) % 3] = soonCount;
      counts[(now + 2) % 3] = laterCount;
      this.band++;
    }
    return dist[tile] === UNSEEN ? Infinity : dist[tile];
  }

  /** The corners from a tile that has a distance to the goal, both ends included. */
  corners(tile: number): number[] {
    this.straighten(tile);
    const path = [tile];
    for (let at = tile; at !== this.goal; path.push(at)) at = this.corner[at];
    return path;
  }

  /** Whether the stretch from a corner to the next one goes through a ford. */
  wadesFrom(tile: number): boolean {
    return this.wades[tile] === 1;
  }

  private straighten(tile: number): void {
    const { dist, rest, corner, wades } = this;
    const { moves, fords, sees } = this.ground;
    const stack = [tile];
    while (stack.length) {
      const idx = stack[stack.length - 1];
      const pending = stack.length;
      let best = rest[idx] < 0 ? Infinity : 0;
      for (let i = 0; i < 8 && best > 0; i++) {
        if (!(moves[idx] & (1 << i))) continue;
        const next = idx + STEP[i];
        const step = i < 4 ? (fords[next] ? FORD_STRAIGHT : STRAIGHT) : fords[next] ? FORD_DIAGONAL : DIAGONAL;
        if (dist[next] !== dist[idx] - step) continue;
        if (rest[next] < 0) stack.push(next);
        if (stack.length > pending) continue; // Come back once all of them are known.
        let to = next;
        let total = straightLine(idx, next) + rest[next];
        let through = fords[idx] | fords[next];
        // Look past the neighbour to its corner, and on along the way while that is in sight. Cut
        // across a ford only where the way itself wades.
        let wading = through | wades[next];
        for (let far = corner[next]; far !== to && sees(idx, far, !wading); far = corner[far]) {
          to = far;
          total = straightLine(idx, far) + rest[far];
          through = wading;
          wading |= wades[far];
        }
        if (total >= best) continue;
        best = total;
        corner[idx] = to;
        wades[idx] = through;
      }
      if (stack.length > pending) continue;
      if (rest[idx] < 0) rest[idx] = best;
      stack.pop();
    }
  }
}

export class SharedRoutes {
  private readonly fields: GoalField[];
  private readonly shores = new Map<string, number[]>();
  private regions: Uint16Array | undefined;
  private readonly ground: Ground;

  /** Movers may hand in the same list of fields, so that all together keep no more than one would. */
  constructor(ground: Ground, fields: GoalField[] = []) {
    this.ground = ground;
    this.fields = fields;
  }

  invalidate(minX: number, minZ: number, maxX: number, maxZ: number): void {
    this.regions = undefined;
    this.shores.clear();
    for (let i = this.fields.length - 1; i >= 0; i--) {
      const field = this.fields[i];
      if (field.ground === this.ground && field.touches(minX, minZ, maxX, maxZ)) this.fields.splice(i, 1);
    }
  }

  /**
   * The corner tiles from start to goal, both included. Empty if nothing leads there, unless a
   * partial route may stop as close as the mover can get. Null leaves the question to A*.
   */
  route(
    start: number,
    goal: number,
    landmarks: number[],
    allowPartial: boolean,
    reserve?: (goal: number) => boolean
  ): number[] | null {
    const found = this.connect(start, goal, landmarks, reserve);
    // The scheduled search already has a bounded A* fallback for an
    // isolated shore. Do not also flood all connected regions.
    if (found || reserve) return found;
    const regions = this.regionsOf();
    if (regions[start] === regions[goal]) return null;
    if (!allowPartial) return [];
    const end = this.closest(start, goal, regions);
    return end === start ? [] : this.connect(start, end, landmarks);
  }

  private connect(
    start: number,
    goal: number,
    landmarks: number[],
    reserve?: (goal: number) => boolean
  ): number[] | null {
    if (this.ground.sees(start, goal, true)) return [start, goal];
    // By way of the best landmark a unit walks no farther than `most`. No way is shorter than `least`:
    // from there it could walk on to the landmark, and that would beat the landmark's own distance.
    let field: GoalField | undefined;
    let most = Infinity;
    let least = octile(start, goal);
    for (const landmark of landmarks) {
      if (octile(landmark, goal) > AROUND) continue;
      if (reserve && !reserve(landmark)) continue;
      const other = this.field(landmark);
      const toStart = other.distance(start);
      const toGoal = other.distance(goal);
      if (toStart === Infinity && toGoal === Infinity) continue;
      if (toStart === Infinity || toGoal === Infinity) return null; // Different parts of the map.
      least = Math.max(least, toStart - toGoal);
      if (toStart + toGoal >= most) continue;
      most = toStart + toGoal;
      field = other;
    }
    if (field && field.goal !== goal && least > NEARBY) {
      const path = this.follow(field, start, goal);
      let walk = 0;
      for (let i = 1; path && i < path.length; i++) walk += octile(path[i - 1], path[i]);
      if (path && walk <= least * (1 + SLACK) + SPARE) return path;
    }
    if (reserve && !reserve(goal)) return null;
    const own = this.field(goal);
    if (own.distance(start) === Infinity) return null;
    if (landmarks.length < MAX_LANDMARKS && !landmarks.includes(goal)) landmarks.push(goal);
    const path = own.corners(start);
    const wades = path.map((tile) => own.wadesFrom(tile));
    return this.cut(this.tighten(path, wades));
  }

  /** The ways from start and goal to a landmark, joined and pulled tight. */
  private follow(field: GoalField, start: number, goal: number): number[] | null {
    const path = field.corners(start);
    const wades = path.slice(1).map((_, i) => field.wadesFrom(path[i]));
    const back = field.corners(goal);
    // The last corner of both is the landmark.
    for (let i = back.length - 2; i >= 0; i--) {
      const wade = field.wadesFrom(back[i]);
      if (!this.retrace(back[i + 1], back[i], !wade, path)) return null;
      while (wades.length < path.length) wades.push(wade);
    }
    return this.spread(this.cut(this.tighten(path, wades)), goal);
  }

  /**
   * Add the way back along a line that is clear the other way. Along a slant the two directions can
   * pass either side of a tile, so split it where one clips a corner that the other one clears.
   */
  private retrace(from: number, to: number, avoidFord: boolean, path: number[]): boolean {
    if (this.ground.sees(from, to, avoidFord)) return path.push(to) > 0;
    const dx = (to % MAP_SIZE) - (from % MAP_SIZE);
    const dz = Math.floor(to / MAP_SIZE) - Math.floor(from / MAP_SIZE);
    if (Math.max(Math.abs(dx), Math.abs(dz)) < 2) return false;
    const half = to - Math.trunc(dz / 2) * MAP_SIZE - Math.trunc(dx / 2);
    return this.retrace(from, half, avoidFord, path) && this.retrace(half, to, avoidFord, path);
  }

  /** From each corner go straight on to a farther one in sight, looking a few past any that is not. */
  private tighten(path: number[], wades: boolean[]): number[] {
    const out = [path[0]];
    for (let at = 0; at < path.length - 1;) {
      let to = at + 1;
      let wade = wades[at];
      for (let far = to + 1; far < path.length && far <= to + 4; far++) {
        wade ||= wades[far - 1];
        if (this.ground.sees(path[at], path[far], !wade)) to = far;
      }
      out.push(path[to]);
      at = to;
    }
    return out;
  }

  /** Take each corner a little to the side a unit's own place is on, so an order keeps its width. */
  private spread(path: number[], goal: number): number[] {
    const { sees } = this.ground;
    const lane = (offset: number) => Math.round((2 * LANES * offset) / (CELL - 1)) - LANES;
    const dx = lane((goal % MAP_SIZE) % CELL);
    const dz = lane(Math.floor(goal / MAP_SIZE) % CELL);
    for (let i = 1; i < path.length - 1; i++) {
      const x = (path[i] % MAP_SIZE) + dx;
      const tile = path[i] + dz * MAP_SIZE + dx;
      if (x < 0 || x >= MAP_SIZE || tile < 0 || tile >= TILES) continue;
      if (sees(path[i - 1], tile, true) && sees(tile, path[i + 1], true)) path[i] = tile;
    }
    return path;
  }

  /** Cut every corner as far as the ground allows: move it along either leg while both still see it. */
  private cut(path: number[]): number[] {
    for (let i = 1; i < path.length - 1; i++) {
      path[i] = this.slide(path[i], path[i - 1], path[i + 1]);
      path[i] = this.slide(path[i], path[i + 1], path[i - 1]);
    }
    return path;
  }

  /** The place farthest from `corner` towards `leg` from which the way on to `other` is clear. */
  private slide(corner: number, leg: number, other: number): number {
    const { sees } = this.ground;
    const dx = (leg % MAP_SIZE) - (corner % MAP_SIZE);
    const dz = Math.floor(leg / MAP_SIZE) - Math.floor(corner / MAP_SIZE);
    let best = corner;
    let part = 0;
    for (let half = 8; half >= 4; half /= 2) {
      const n = part + half;
      const tile = corner + Math.round((dz * n) / 16) * MAP_SIZE + Math.round((dx * n) / 16);
      if (tile === best || !sees(tile, other, true) || !sees(tile, leg, true)) continue;
      best = tile;
      part = n;
    }
    return best;
  }

  private field(goal: number): GoalField {
    const { fields, ground } = this;
    let at = fields.length - 1;
    while (at >= 0 && (fields[at].goal !== goal || fields[at].ground !== ground)) at--;
    const field =
      at >= 0
        ? fields.splice(at, 1)[0]
        : (fields.length < MAX_FIELDS ? new GoalField(ground) : fields.shift()!).aim(ground, goal);
    fields.push(field); // The one used last comes last.
    return field;
  }

  /** Of the reachable tiles nearest to a cut-off goal, the one on the mover's side of it. */
  private closest(start: number, goal: number, regions: Uint16Array): number {
    const region = regions[start];
    const key = `${region},${goal}`;
    let shore = this.shores.get(key);
    if (!shore) {
      shore = [];
      const gx = goal % MAP_SIZE;
      const gz = (goal - gx) / MAP_SIZE;
      let nearest = Infinity;
      // Everything on the square ring at radius r is at least r away.
      for (let r = 1; r * STRAIGHT <= nearest && r < MAP_SIZE; r++) {
        for (let z = Math.max(0, gz - r); z <= Math.min(MAP_SIZE - 1, gz + r); z++) {
          for (let x = gx - r; x <= gx + r; x += Math.abs(z - gz) === r ? 1 : 2 * r) {
            const tile = z * MAP_SIZE + x;
            if (x < 0 || x >= MAP_SIZE || regions[tile] !== region) continue;
            const away = octile(tile, goal);
            if (away < nearest) shore.length = 0;
            if (away <= nearest) shore.push(tile);
            nearest = Math.min(nearest, away);
          }
        }
      }
      this.shores.set(key, shore);
    }
    let best = start;
    let nearest = Infinity;
    for (const tile of shore) {
      const away = octile(start, tile);
      if (away >= nearest) continue;
      nearest = away;
      best = tile;
    }
    return best;
  }

  /** Number the parts of the map that connect, by steps that are legal both ways. */
  private regionsOf(): Uint16Array {
    if (this.regions) return this.regions;
    const { moves } = this.ground;
    const regions = new Uint16Array(TILES);
    const queue = new Uint16Array(TILES);
    let label = 0;
    for (let seed = 0; seed < TILES; seed++) {
      if (regions[seed]) continue;
      regions[seed] = ++label;
      queue[0] = seed;
      let tail = 1;
      for (let head = 0; head < tail; head++) {
        const idx = queue[head];
        for (let i = 0; i < 8; i++) {
          if (!(moves[idx] & (1 << i))) continue;
          const next = idx + STEP[i];
          if (regions[next] || !(moves[next] & BACK[i])) continue;
          regions[next] = label;
          queue[tail++] = next;
        }
      }
    }
    return (this.regions = regions);
  }
}
