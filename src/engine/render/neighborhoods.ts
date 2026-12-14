import { buildFilletedMaglevPath, type FilletedPathPoint } from '../../game/map/maglevPath.js';
import { maglevClearance } from '../../game/map/maglevClearance.js';
import { resolveBridgeGeometry, type BridgeGeometry } from '../../game/map/bridgeGeometry.js';
import { getLandscapePlan, type LandscapePlan } from './landscapePlan.js';
import { dressHinterland, frontierLot } from './hinterland.js';
import { STREET_STAGE } from '../../game/map/cityGrowth.js';
import { placeMarinas } from './marinas.js';
import { BIOME, hash2D, normalizeSeed, valueNoise2D } from '../../game/map/constants.js';
import { TILE_SIZE, clamp } from '../math.js';
import type { PropInstanceLike, RenderMapLike } from './programsAndBuffers.js';
import { landscapeVariants } from '../../assets/environment/landscape.js';
import { towerNames } from '../../assets/environment/skyline.js';
import { apartments, shops, fringe, spHomes } from '../../assets/environment/neighborhoods.js';
import { variants, districtSkins, variantSource } from '../../assets/environment/catalog.js';
import { isCityBuildingProp } from '../../assets/propClassification.js';

type District = NonNullable<RenderMapLike['urbanDistricts']>[number];
const metro = ['lantern', 'velvet', 'heights', 'radio', 'opera', 'server', 'loom', 'transit', 'salvage'];
const mills = ['foundry', 'circuit', 'salvage', 'server', 'transit', 'radio', 'circuit'];
const civic = ['zen', 'spice', 'loom', 'opera', 'heights', 'lantern', 'velvet'];
const waterfront = ['wharf', 'reef', 'riviera'];
const peaks = ['auroraExchange', 'cyberSpire', 'stratusTelecom', 'zenithObservatory', 'skylineAtrium'];
const high = [
  'megaTower',
  'neoPagoda',
  'dataMonolith',
  'thermalGardens',
  'hexArcology',
  'slipstreamHotel',
  'vertSignTower',
];
const large = new Set([
  'megaplexBlock',
  'skylineCitadel',
  'urbanCanopyBlock',
  'pyramidZiggurat',
  'skybridgeTwin',
  'holoMall',
  'corpPyramid',
]);
const retained = new Set([
  'neonSign',
  'holoBillboard',
  'neonBillboardStack',
  'holoMonument',
  'monorailStation',
  'monorailGantry',
  'skyDrone',
  'spTransitPavilion',
  'spStoneFountain',
]);
const curbStyles: Record<string, number> = {
  lantern: 2,
  wharf: 3,
  riviera: 4,
  heights: 4,
  zen: 4,
  transit: 1,
  velvet: 1,
  opera: 4,
  reef: 4,
  foundry: 3,
};
const parcelStages = new Set([
  STREET_STAGE,
  'district_lot',
  'district_infill',
  'district_core',
  'district_skirt',
  'district_curb',
]);
const pick = (types: readonly string[], r: number) => types[Math.floor(r * types.length) % types.length];

// The game continues to address the very same destructible prop. Read dynamic
// fields through to it, so collapse, capture, power cuts and repairs carry
// through without re-planning or introducing any simulation or network state.
export class ScenicLot {
  readonly source: PropInstanceLike;
  readonly type: string;
  readonly quarter: string;
  readonly scaleFactor: number;
  readonly rotation: number;
  constructor(p: PropInstanceLike, type: string, quarter: string, factor: number, rotation: number) {
    this.source = p;
    this.type = type;
    this.quarter = quarter;
    this.scaleFactor = factor;
    this.rotation = rotation;
  }
  get x() {
    return this.source.x;
  }
  get z() {
    return this.source.z;
  }
  get y() {
    return this.source.y;
  }
  get id() {
    return this.source.id;
  }
  get stage() {
    return this.source.stage;
  }
  get seed() {
    return this.source.seed;
  }
  get hp() {
    return this.source.hp;
  }
  get maxHp() {
    return this.source.maxHp;
  }
  get state() {
    return this.source.state;
  }
  get colorStyle() {
    return this.source.colorStyle;
  }
  get yaw() {
    return (this.source.yaw ?? 0) + this.rotation;
  }
  get scale() {
    return (this.source.scale ?? 1) * this.scaleFactor;
  }
}

// Street dressing uses tile centres. A diagonal span can be over a metre
// off that grid, enough to put a lamp post in a lane. Fit the decorative
// hardware to the span while preserving its source prop's damage state.
class DeckFixture extends ScenicLot {
  private readonly centreX: number;
  private readonly centreZ: number;
  private readonly base: number;
  constructor(source: PropInstanceLike, span: BridgeGeometry, along: number, base: number) {
    super(source, source.type, '', 1 / (source.scale || 1), span.yaw - (source.yaw ?? 0));
    this.centreX = span.wx + span.dx * along;
    this.centreZ = span.wz + span.dz * along;
    this.base = base;
  }
  override get x() {
    return this.centreX;
  }
  override get z() {
    return this.centreZ;
  }
  override get y() {
    return this.base;
  }
}

function getStreet(x: number, z: number, size: number, biomes: ArrayLike<number>) {
  let nearest = 38,
    dx = 0,
    dz = 0;
  for (let j = -6; j <= 6; j++)
    for (let i = -6; i <= 6; i++) {
      const dist = i * i + j * j;
      if (dist >= nearest || x + i < 0 || x + i >= size || z + j < 0 || z + j >= size) continue;
      if (biomes[(z + j) * size + x + i] === BIOME.ASPHALT) {
        nearest = dist;
        dx = i;
        dz = j;
      }
    }
  return {
    yaw: nearest === 38 ? null : (Math.round((Math.atan2(dx, dz) * 4) / Math.PI) * Math.PI) / 4,
    near: nearest <= 6,
  };
}

// Distance to actual water, not the toxic channels. Two sweeps suffice for
// the short Manhattan band used to select the buildings on a promenade.
function waterDistance(b: ArrayLike<number>, size: number) {
  const d = new Uint8Array(size * size).fill(24);
  for (let i = 0; i < d.length; i++)
    d[i] = b[i] === BIOME.WATER ? 0 : Math.min(i % size ? d[i - 1] + 1 : 24, i >= size ? d[i - size] + 1 : 24, 24);
  for (let i = d.length - 1; i >= 0; i--)
    d[i] = Math.min(d[i], (i + 1) % size ? d[i + 1] + 1 : 24, i + size < d.length ? d[i + size] + 1 : 24);
  return d;
}
function planDistrict(d: District, index: number, seed: number) {
  const cx = d.cx ?? 0,
    cz = d.cz ?? 0,
    radius = Math.max(1, d.radius ?? 16);
  const phase = hash2D(cx, cz, seed + 243) * Math.PI * 2;
  const core = d.kind === 'megacity_core',
    industrial = d.kind === 'industrial_hub';
  const kinds = core ? metro : industrial ? mills : civic;
  // Offset successive hubs along different spines. Neighborhoods share a
  // commercial frontage and continue into two quieter cross streets.
  const start = (Math.floor(index / 3) * 3 + Math.floor(hash2D(seed, 17, 812) * kinds.length)) % kinds.length;
  return {
    cx,
    cz,
    radius,
    core,
    industrial,
    landmarks: new Map<string, Array<[number, number]>>(),
    sin: Math.sin(phase),
    cos: Math.cos(phase),
    quarters: [kinds[start], kinds[(start + 1) % kinds.length], kinds[(start + 2) % kinds.length]],
  };
}
type Plan = ReturnType<typeof planDistrict>;
function closestDistrict(plans: Plan[], x: number, z: number) {
  let best = plans[0],
    min = Infinity;
  for (const d of plans) {
    const r = ((x - d.cx) ** 2 + (z - d.cz) ** 2) / (d.radius * d.radius);
    if (r < min) {
      min = r;
      best = d;
    }
  }
  return best;
}

function neighborhoodLot(
  p: PropInstanceLike,
  d: Plan,
  x: number,
  z: number,
  seed: number,
  water: number,
  theme: string,
  plan: LandscapePlan | undefined,
  r: number,
  b: ArrayLike<number>,
  size: number
) {
  const solar = theme === 'solarpunk_garden';
  const u = (x - d.cx) / d.radius,
    v = (z - d.cz) / d.radius;
  const along = u * d.cos + v * d.sin,
    across = v * d.cos - u * d.sin;
  const field = valueNoise2D(x * 0.165, z * 0.165, seed + 291) - 0.5;
  const cross = across + field * 0.32 + along * 0.24;
  const sector = cross < -0.225 ? 0 : cross > 0.315 ? 2 : 1;
  const street = getStreet(x, z, size, b);
  const quarter = water < 7 ? (d.industrial ? 'wharf' : waterfront[sector]) : d.quarters[sector];
  const role = districtSkins[quarter];
  const original = p.type;
  const factor = (value: number) => value / (p.scale || 1);
  const visual = (type: string, sc: number, face = true) =>
    new ScenicLot(p, type, quarter, factor(sc), face && street.yaw !== null ? street.yaw - (p.yaw ?? 0) : 0);
  const scaled = p.scale ?? 1;
  if (original === 'holoBillboard') {
    return visual(r < 0.38 ? 'guestMarquee' : r < 0.7 ? 'cinemaPanel' : original, Math.min(scaled, 1.04));
  }
  if (original === 'streetLamp' && curbStyles[quarter] && r < 0.84)
    return visual(variants.streetLamp[curbStyles[quarter] - 1], scaled);
  if (original === 'cyberFence' && r < 0.82) {
    const choice =
      quarter === 'wharf' ? 2 : quarter === 'velvet' ? 0 : quarter === 'zen' || quarter === 'heights' ? 1 : 3;
    return visual(variants.cyberFence[choice], scaled, false);
  }
  if (original === 'parkedCar' && r < 0.82) {
    const choice =
      quarter === 'heights' || quarter === 'riviera' || quarter === 'circuit'
        ? 2
        : quarter === 'transit' || quarter === 'opera' || quarter === 'velvet'
          ? 0
          : d.industrial
            ? 1
            : 3;
    return visual(variants.parkedCar[choice], scaled, false);
  }
  if (p.passable || p.explosive || retained.has(original) || !isCityBuildingProp(original)) {
    return null;
  }
  // Stagger business spines and give each district a secondary peak. A
  // boulevard pulls shop houses and offices farther into the residential belt.
  const spur = Math.hypot(along - 1.37, across + 0.345);
  const satellite = Math.hypot(along + 0.73, across - 0.63);
  const edge = p.stage === 'district_skirt';
  const outward = p.stage === STREET_STAGE;
  const main = Math.hypot(along * 0.939, across * 1.08);
  const ridge = Math.min(main, 0.375 + spur * 1.28, 0.68 + satellite * 0.942);
  const grade =
    ridge * (d.core ? 0.612 : 0.71) +
    field * 0.254 +
    (hash2D(x, z, seed + 39) - 0.5) * 0.142 -
    (street.near ? 0.042 : 0);
  if (plan && outward && (grade > 1.215 || (!d.core && grade > 0.99) || plan.toxicity[x + z * size] > 0.581)) {
    const type = frontierLot(plan, x, z, theme, street.near || grade < 1.13);
    return new ScenicLot(p, type.type, type.name, factor(type.scale), 0);
  }
  const roll = hash2D(x, z, seed + 98);
  const wide = large.has(original);
  const sc = (0.853 + 0.122 * roll) * (wide ? 1.19 : 1);
  if (solar) {
    if (!edge && grade < 0.71) {
      const key = d.core && grade < 0.29 ? (r > 0.48 ? 'spSupertreeTower' : 'spVerticalForestTower') : original;
      return visual(key, clamp(scaled * (1.23 - 0.4 * grade), 0.9, 1.57));
    }
    return visual(pick(spHomes, r), sc * (edge ? 0.78 : 1));
  }
  // Keep civic venues and their district-specific shopfronts as anchors in
  // the middle belt. A fish auction belongs on a waterfront, not a dry mesa.
  if (
    !edge &&
    grade >= 0.31 &&
    grade < 0.87 &&
    (original === 'orbitalRailTerminal' || original === 'civicArenaDome' || (variants[original] && r < 0.33))
  ) {
    const decorated = variants[original]?.[0];
    const fresh =
      decorated === 'fishAuctionMarket'
        ? water < 10
        : decorated === 'lanternTeahouse'
          ? quarter === 'lantern' || quarter === 'spice'
          : roll > 0.48;
    return visual(decorated && fresh ? decorated : original, sc * (wide ? 0.84 : 1.07));
  }
  if (d.core && !edge && grade < 0.407) {
    const type =
      grade < 0.174
        ? pick(peaks, r)
        : wide
          ? original
          : towerNames.has(original) && r < 0.51
            ? original
            : pick(high, r);
    return visual(type, (1.297 - 0.61 * grade) * (0.97 + 0.17 * roll) * (large.has(type) ? 0.84 : 1));
  }
  if (!d.core && grade < 0.47 && !edge && r > 0.42)
    return visual(original, Math.min(scaled * (1.18 - grade * 0.3), 1.42));
  if (d.core && grade < 0.89 && (outward || edge) && roll > 0.44) {
    return visual(pick(apartments, r), 0.876 + 0.132 * r);
  }
  const apron = grade > 1.107 || (edge && grade > 0.97);
  const local = role && (r < 0.79 || water < 5 || Math.abs(cross) < 0.121);
  const signature = hash2D(z, x, seed + 573);
  let lot =
    apron || (water <= 2 && signature < 0.28)
      ? signature < 0.57
        ? 5
        : signature < 0.78
          ? 3
          : 4
      : grade < 0.55 && signature < 0.41
        ? 0
        : grade < 0.847
          ? roll > 0.51
            ? 1
            : 2
          : roll > 0.48
            ? 3
            : 4;
  if (local) {
    // Give a marquee venue (or a private helipad) its own stretch of
    // street. Repeating the same silhouette in every lot hides the skyline.
    if (lot === 0 || lot === 1) {
      const id = role[lot];
      const placed = d.landmarks.get(id) ?? [];
      const separation = id === 'estateJetSet' ? 11 : lot === 0 ? 7 : 3.6;
      if (placed.some(([px, pz]) => (x - px) ** 2 + (z - pz) ** 2 < separation * separation)) {
        lot = signature < 0.56 ? 2 : 3;
      } else {
        placed.push([x, z]);
        d.landmarks.set(id, placed);
      }
    }
    const type = role[lot];
    return visual(type, sc * (apron ? 0.92 : 1) * (lot === 0 ? 1.12 : 1));
  }
  if (apron) return visual(pick(fringe, roll), sc * 0.865);
  if (grade < 0.535 && d.core) return visual(pick(high, roll), sc * 0.87);
  if (grade < 0.86) return visual(pick(apartments, roll), sc * (1.38 - grade * 0.58));
  return visual(pick(street.near || r > 0.36 ? shops : fringe, roll), sc);
}

// Roads crossing the line use flush signal cabinets. Keep the principal
// suspension spans, low surface markings and actual station openings.
const overTrack = new Set([
  'bridgeSuspensionPylon',
  'bridgePierColumn',
  'viaductDeck',
  'causewayCulvert',
  'spStoneArchBridgePylon',
  'monorailStation',
  'spTransitPavilion',
  'steamVentGrate',
  'droneChargingPad',
  'hologramProjectorPad',
  'supplyHelipad',
  'fallenDeckSlab',
  'spTimberFootbridge',
  'spSolarBollardRow',
]);
const pylons = new Set(['utilityPowerPylon', 'spSolarRelayPylon']);
function railwayYaw(points: FilletedPathPoint[], x: number, z: number) {
  let best = Infinity,
    yaw = 0;
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i],
      b = points[i + 1],
      dx = b.x - a.x,
      dz = b.z - a.z;
    const t = clamp(((x - a.x) * dx + (z - a.z) * dz) / Math.max(1e-9, dx * dx + dz * dz), 0, 1);
    const d = (x - a.x - t * dx) ** 2 + (z - a.z - t * dz) ** 2;
    if (d < best) {
      best = d;
      yaw = Math.atan2(dx, dz);
    }
  }
  return yaw;
}
export function composeNeighborhoods(
  map: RenderMapLike | null,
  models?: Record<string, { lotRadius?: number } | null>
): PropInstanceLike[] {
  const props = map?.props ?? [];
  const size = map?.size ?? map?.width ?? 0;
  const b = map?.biomes;
  if (!map?.urbanDistricts?.length || !size || !b || !props.length) return props;
  const seed = (map.seed ?? 0) ^ normalizeSeed(map.id),
    theme = map.mapTheme?.naturalSet;
  const landscape = getLandscapePlan(map);
  const plans = map.urbanDistricts.map((d, i) => planDistrict(d, i, seed));
  const wet = waterDistance(b, size);
  const spans = [...(map.bridges ?? []), ...(map.viaducts ?? [])].map(resolveBridgeGeometry);
  const scenery: PropInstanceLike[] = props.map((p) => {
    if (p.type === 'viaductDeck' || p.type === 'causewayCulvert') {
      for (const span of spans) {
        const dx = (p.x ?? 0) - span.wx;
        const dz = (p.z ?? 0) - span.wz;
        const along = dx * span.dx + dz * span.dz;
        if (Math.abs(along) > span.lenWorld * 0.5 || Math.abs(dx * span.px + dz * span.pz) > TILE_SIZE) continue;
        return new DeckFixture(p, span, along, map.getHeightAtWorld?.(span.wx, span.wz) ?? p.y ?? 0);
      }
    }
    const x = Math.floor((p.x ?? 0) / TILE_SIZE),
      z = Math.floor((p.z ?? 0) / TILE_SIZE);
    const r = hash2D(x, z, seed + 831),
      water = wet[x + z * size];
    if (p.stage && parcelStages.has(p.stage)) {
      const lot = neighborhoodLot(
        p,
        closestDistrict(plans, x, z),
        x,
        z,
        seed,
        water,
        theme ?? '',
        landscape,
        r,
        b,
        size
      );
      if (lot) return lot;
    }
    const options = variants[p.type];
    if (p.type === 'nightMarketBazaar' && water > 9) return p;
    if (!options?.length) return p;
    const patch = valueNoise2D(x * 0.074, z * 0.074, seed + 809);
    if (r * 0.46 + patch * 0.54 < 0.403) return p;
    const ground = landscapeVariants[p.type];
    const dry = theme === 'arid' || theme === 'volcanic';
    const humid = water < 6 || theme === 'marsh' || theme === 'coastal';
    const key =
      ground?.length === 2 && (dry || humid) ? ground[humid ? 0 : 1] : pick(options, (patch * 0.72 + r * 0.28) % 1);
    return new ScenicLot(p, key, '', 1, 0);
  });
  placeMarinas(map, scenery);
  if (map.maglevRoute?.length && models) {
    const { points } = buildFilletedMaglevPath(map.maglevRoute);
    for (let i = 0; i < scenery.length; i++) {
      const lot = scenery[i],
        base = variantSource[lot.type] ?? lot.type;
      if (overTrack.has(base)) continue;
      const radius = models[lot.type]?.lotRadius;
      if (!radius) continue;
      const space = maglevClearance(map.maglevRoute, lot.x ?? 0, lot.z ?? 0);
      const footprint = radius * (lot.scale ?? 1) * (isCityBuildingProp(base) ? 1.2 : 1);
      if (space >= footprint) continue;
      const scale = Math.max(0, space - 0.024) / footprint;
      if (scale < 0.58) {
        const original = props[i] ?? lot;
        const type = pylons.has(base) ? 'railContactFrame' : original.passable ? 'railInspectionPad' : 'railSwitchBox';
        const yaw = railwayYaw(points, lot.x ?? 0, lot.z ?? 0);
        scenery[i] = new ScenicLot(original, type, '', 0.86 / (original.scale ?? 1), yaw - (original.yaw ?? 0));
        continue;
      }
      if (lot instanceof ScenicLot)
        scenery[i] = new ScenicLot(lot.source, lot.type, lot.quarter, lot.scaleFactor * scale, lot.rotation);
      else scenery[i] = new ScenicLot(lot, lot.type, '', scale, 0);
    }
  }
  dressHinterland(map, scenery);
  return scenery;
}
