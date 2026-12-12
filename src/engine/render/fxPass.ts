/**
 * FX batch orchestrator and combat FX emitters: projectiles, instant prism/railgun beams,
 * catalyst beams, EMP domes, explosions, shock ripples, and bio-sparks.
 */

import { TILE_SIZE, clamp, lerp } from '../math.js';
import { VERTEX_STRIDE_FLOATS, createDynamicBuffer } from '../gl.js';
import { PALETTE, getPalette, hexToRgb } from '../../assets/palette.js';
import { getEffectiveBuildingTier } from './buildingAnim.js';
import { BLAST_MODE, destructionColor } from './destruction.js';
import { pushAlignedGroundQuad } from './fxPrimitives.js';
import { emitFxQuadPoints, writeFxQuadToArrays } from './subRendererCommon.js';
import {
  isCityBuildingProp,
  isDeadPropColorStyle,
  type CameraLike,
  type CullBounds,
  type DynamicBufferLike,
  type PropInstanceLike,
  type RenderSimulationLike,
  type RenderUiStateLike,
  type RendererContext,
  type RgbTuple,
} from './programsAndBuffers.js';

export type EmissiveSpriteKind = 'flare' | 'weld' | 'beacon' | 'brazier';

export interface EmissiveSpriteSpec {
  dx: number;
  dy: number;
  dz: number;
  kind: EmissiveSpriteKind;
  color: readonly [number, number, number];
  size: number;
  emissive: number;
  hero: boolean;
}

export const EMISSIVE_SPRITE_SPECS: Readonly<Record<string, EmissiveSpriteSpec>> = Object.freeze({
  refineryColumnCluster: {
    dx: 0.95,
    dy: 4.55,
    dz: 0.52,
    kind: 'flare',
    color: [1.0, 0.54, 0.16],
    size: 1.55,
    emissive: 2.2,
    hero: true,
  },
  industrialFlareStack: {
    dx: 0,
    dy: 4.72,
    dz: 0,
    kind: 'flare',
    color: [1.0, 0.58, 0.18],
    size: 1.5,
    emissive: 2.2,
    hero: true,
  },
  magnetCrane: {
    dx: 0.28,
    dy: 0.92,
    dz: 1.88,
    kind: 'weld',
    color: [0.68, 0.94, 1.0],
    size: 0.72,
    emissive: 2.0,
    hero: false,
  },
  scrapPileMedium: {
    dx: 0.28,
    dy: 0.56,
    dz: 0.24,
    kind: 'weld',
    color: [0.74, 0.95, 1.0],
    size: 0.55,
    emissive: 1.75,
    hero: false,
  },
  scrapPileLarge: {
    dx: 0.39,
    dy: 0.75,
    dz: 0.32,
    kind: 'weld',
    color: [0.74, 0.95, 1.0],
    size: 0.68,
    emissive: 1.9,
    hero: false,
  },
  scrapRecyclerYard: {
    dx: 0.88,
    dy: 1.04,
    dz: 0.08,
    kind: 'weld',
    color: [1.0, 0.82, 0.36],
    size: 0.65,
    emissive: 1.75,
    hero: false,
  },
  relayMast: {
    dx: 0,
    dy: 4.62,
    dz: 0,
    kind: 'beacon',
    color: [1.0, 0.22, 0.2],
    size: 0.75,
    emissive: 2.0,
    hero: true,
  },
  windTurbine: {
    dx: 0,
    dy: 4.98,
    dz: -0.22,
    kind: 'beacon',
    color: [1.0, 0.22, 0.2],
    size: 0.68,
    emissive: 1.85,
    hero: false,
  },
  searchlightWatchtower: {
    dx: -0.18,
    dy: 3.22,
    dz: -0.18,
    kind: 'beacon',
    color: [1.0, 0.22, 0.2],
    size: 0.65,
    emissive: 1.85,
    hero: true,
  },
  harborBeaconLighthouse: {
    dx: 0,
    dy: 3.85,
    dz: 0,
    kind: 'beacon',
    color: [0.36, 0.94, 1.0],
    size: 1.15,
    emissive: 2.1,
    hero: true,
  },
  bridgeSuspensionPylon: {
    dx: 0.95,
    dy: 4.96,
    dz: 0,
    kind: 'beacon',
    color: [1.0, 0.22, 0.2],
    size: 0.68,
    emissive: 1.8,
    hero: false,
  },
  frontierBrazier: {
    dx: 0,
    dy: 1.12,
    dz: 0,
    kind: 'brazier',
    color: [1.0, 0.56, 0.16],
    size: 0.82,
    emissive: 1.85,
    hero: false,
  },
  barrelCluster: {
    dx: 0.02,
    dy: 1.0,
    dz: 0.28,
    kind: 'brazier',
    color: [1.0, 0.54, 0.14],
    size: 0.68,
    emissive: 1.65,
    hero: false,
  },
});

export interface EmissiveSpriteInstance {
  x: number;
  y: number;
  z: number;
  size: number;
  emissive: number;
  kind: EmissiveSpriteKind;
  color: readonly [number, number, number];
  seed: number;
  hero: boolean;
}

export interface HeroSmokeColumnInstance {
  x: number;
  y: number;
  z: number;
  width: number;
  height: number;
  kind: 'refinery' | 'crash';
  color: readonly [number, number, number];
  emberIntensity: number;
  seed: number;
}

export interface EmissiveSpriteCollectOptions {
  reliefLevel?: number;
  camBounds?: CullBounds | null;
  /** Static scenery shows in explored fog, the same rule the prop instances follow. */
  isWorldExplored?: ((wx: number, wz: number) => boolean) | null;
  /**
   * Live vision. A sprite learns that its prop was destroyed only while the prop is in sight, the
   * rule the light map and the smoke columns follow; fog keeps the state last seen. Leave it out
   * (or null) to follow the live state.
   */
  isWorldVisible?: ((wx: number, wz: number) => boolean) | null;
  sampleTerrainHeight?: ((wx: number, wz: number) => number) | null;
  maxSprites?: number;
}

const MAX_PREBLOOM_SPRITES = 256;
const MAX_SMOKE_COLUMNS = 32;

/**
 * Blink phase in [0, 1) for an obstruction beacon at world (wx, wz). The prop instance shader
 * (`propInstanced.vert`) derives the same phase from its instance origin, so a beacon's
 * pre-bloom halo and its lamp blink in step.
 */
export function beaconBlinkPhase(wx: number, wz: number): number {
  const v = wx * 0.173 + wz * 0.127;
  return v - Math.floor(v);
}

function propWorldX(p: PropInstanceLike): number {
  return p.x ?? p.wx ?? ((p.tx ?? 0) + 0.5) * TILE_SIZE;
}

function propWorldZ(p: PropInstanceLike): number {
  return p.z ?? p.wz ?? ((p.tz ?? 0) + 0.5) * TILE_SIZE;
}

function isPropLit(p: PropInstanceLike | null | undefined): boolean {
  return !!p && p.state !== 'destroyed' && !isDeadPropColorStyle(p.colorStyle);
}

interface SpriteSource {
  prop: PropInstanceLike;
  spec: EmissiveSpriteSpec;
  index: number;
  /** Last prop state seen while the prop was in sight. */
  seenLit: boolean;
}

interface SmokeSiteLike {
  kitId?: string;
  state?: string;
  x?: number;
  z?: number;
  propIds?: ReadonlyArray<number>;
}

interface SmokeSource {
  /** The prop whose liveness gates the column (the prop itself, or a site's nucleus prop). */
  nucleus: PropInstanceLike | null;
  x: number;
  z: number;
  /** Fixed base height when known (prop y); otherwise sampled from the terrain. */
  baseY: number | null;
  offY: number;
  width: number;
  height: number;
  kind: 'refinery' | 'crash';
  color: readonly [number, number, number];
  emberIntensity: number;
  seed: number;
  /** Last nucleus state seen while the tile was visible; fog keeps the remembered column. */
  seenLit: boolean;
}

interface StaticFxSources {
  props: readonly PropInstanceLike[] | null;
  propsLen: number;
  sites: readonly SmokeSiteLike[] | null;
  sitesLen: number;
  sprites: SpriteSource[];
  propSmoke: SmokeSource[];
  siteSmoke: SmokeSource[];
}

// Sprites depend on the props only; smoke also reads the site list. Separate caches keep the two
// callers from evicting each other every frame.
const _spriteSourceCache = new WeakMap<object, StaticFxSources>();
const _smokeSourceCache = new WeakMap<object, StaticFxSources>();

function buildStaticFxSources(
  props: readonly PropInstanceLike[] | null,
  sites: readonly SmokeSiteLike[] | null
): StaticFxSources {
  const sprites: SpriteSource[] = [];
  const propSmoke: SmokeSource[] = [];
  const siteSmoke: SmokeSource[] = [];
  const propById = new Map<number, PropInstanceLike>();

  if (props) {
    for (let i = 0; i < props.length; i++) {
      const p = props[i];
      if (!p) continue;
      const pid = (p as PropInstanceLike & { id?: number }).id;
      if (typeof pid === 'number') propById.set(pid, p);
      const spec = EMISSIVE_SPRITE_SPECS[p.type];
      if (spec) sprites.push({ prop: p, spec, index: i, seenLit: true });

      const isFlareProp = p.type === 'refineryColumnCluster' || p.type === 'industrialFlareStack';
      const isCrashProp = p.type === 'crashed_hulk_mid';
      if (!isFlareProp && !isCrashProp) continue;
      const wx = propWorldX(p);
      const wz = propWorldZ(p);
      const sc = p.scale ?? 1.0;
      const yaw = p.yaw ?? 0;
      const cosY = Math.cos(yaw);
      const sinY = Math.sin(yaw);
      const dx = p.type === 'refineryColumnCluster' ? 0.95 * sc : 0;
      const dz = p.type === 'refineryColumnCluster' ? 0.52 * sc : 0;
      propSmoke.push({
        nucleus: p,
        x: wx + dx * cosY + dz * sinY,
        z: wz - dx * sinY + dz * cosY,
        baseY: typeof p.y === 'number' && Number.isFinite(p.y) ? p.y : null,
        offY: isCrashProp ? 1.1 * sc : 4.5 * sc,
        width: isCrashProp ? 3.2 : 2.35,
        height: isCrashProp ? 15.5 : 18.0,
        kind: isCrashProp ? 'crash' : 'refinery',
        color: isCrashProp ? [0.16, 0.15, 0.17] : [0.22, 0.21, 0.24],
        emberIntensity: isCrashProp ? 0.72 : 1.15,
        seed: p.seed ?? i * 1.13 + wx * 0.11,
        seenLit: true,
      });
    }
  }

  if (sites) {
    for (let i = 0; i < sites.length; i++) {
      const s = sites[i];
      if (!s || typeof s.x !== 'number' || typeof s.z !== 'number') continue;
      if (s.state === 'abandoned') continue;
      const kitId = String(s.kitId || '').toLowerCase();
      const isCrash = kitId.includes('crashed_ship') || kitId.includes('crash');
      const isRefinery = kitId.includes('refinery') || kitId.includes('flare_stack');
      if (!isCrash && !isRefinery) continue;
      const nucleusId = Array.isArray(s.propIds) && s.propIds.length > 0 ? s.propIds[0] : undefined;
      siteSmoke.push({
        nucleus: nucleusId !== undefined ? (propById.get(nucleusId) ?? null) : null,
        x: s.x,
        z: s.z,
        baseY: null,
        offY: isCrash ? 1.2 : 4.4,
        width: isCrash ? 3.2 : 2.4,
        height: isCrash ? 15.5 : 18.0,
        kind: isCrash ? 'crash' : 'refinery',
        color: isCrash ? [0.16, 0.15, 0.17] : [0.22, 0.21, 0.24],
        emberIntensity: isCrash ? 0.75 : 1.1,
        seed: i * 2.17 + s.x * 0.07,
        seenLit: true,
      });
    }
  }

  return {
    props,
    propsLen: props ? props.length : 0,
    sites,
    sitesLen: sites ? sites.length : 0,
    sprites,
    propSmoke,
    siteSmoke,
  };
}

/**
 * Per-map candidate lists for emissive sprites and smoke columns. Built once per props array
 * (and rebuilt when it or the site list changes), so the per-frame work is culling, fog and
 * liveness over the short candidate lists instead of a scan of every prop.
 */
function getStaticFxSources(
  staticProps: readonly PropInstanceLike[] | null | undefined,
  sites: readonly SmokeSiteLike[] | null | undefined,
  cache: WeakMap<object, StaticFxSources>
): StaticFxSources {
  const props = Array.isArray(staticProps) ? staticProps : null;
  const siteList = Array.isArray(sites) ? sites : null;
  const key: object | null = props ?? siteList;
  if (!key) return buildStaticFxSources(null, null);
  const cached = cache.get(key);
  if (
    cached &&
    cached.props === props &&
    cached.propsLen === (props ? props.length : 0) &&
    cached.sites === siteList &&
    cached.sitesLen === (siteList ? siteList.length : 0)
  ) {
    return cached;
  }
  const built = buildStaticFxSources(props, siteList);
  cache.set(key, built);
  return built;
}

const SPRITE_SUBTYPE_FLAG: Record<EmissiveSpriteKind, number> = {
  flare: -1.0,
  weld: -1.1,
  beacon: -1.2,
  brazier: -1.3,
};

/**
 * Pure helper collecting pre-bloom emissive billboard sprites for flare stacks, welding arcs,
 * beacons, and brazier fires. Dead props (DEAD_COLOR_STYLE = 10) emit zero sprites.
 * PerfGovernor shedding: half non-hero sprites at level >= 2, hero-only at level >= 4.
 */
export function collectEmissiveSpriteCandidates(
  staticProps: readonly PropInstanceLike[] | null | undefined,
  options: EmissiveSpriteCollectOptions & {
    out?: EmissiveSpriteInstance[] | null;
    pool?: EmissiveSpriteInstance[] | null;
  } = {}
): EmissiveSpriteInstance[] {
  const out: EmissiveSpriteInstance[] = options.out ?? [];
  out.length = 0;
  if (!Array.isArray(staticProps) || staticProps.length === 0) return out;
  const pool = options.pool ?? null;
  const reliefLevel = Math.max(0, Math.floor(options.reliefLevel ?? 0));
  const heroOnly = reliefLevel >= 4;
  const shedHalfNonHero = reliefLevel >= 2 && !heroOnly;
  const maxSprites = Math.max(1, Math.floor(options.maxSprites ?? MAX_PREBLOOM_SPRITES));
  const bounds = options.camBounds ?? null;
  const isExplored = options.isWorldExplored ?? null;
  const isVisible = options.isWorldVisible ?? null;
  const sampleH = options.sampleTerrainHeight ?? null;

  const sources = getStaticFxSources(staticProps, null, _spriteSourceCache).sprites;
  let nonHeroSeen = 0;
  let poolCursor = 0;

  for (let k = 0; k < sources.length && out.length < maxSprites; k++) {
    const src = sources[k];
    const { prop: p, spec, index: i } = src;
    if (isDeadPropColorStyle(p.colorStyle)) continue;
    const wx = propWorldX(p);
    const wz = propWorldZ(p);
    if (!isVisible || isVisible(wx, wz)) src.seenLit = isPropLit(p);
    if (!src.seenLit) continue;
    if (heroOnly && !spec.hero) continue;
    if (!spec.hero) {
      const keep = !shedHalfNonHero || (nonHeroSeen & 1) === 0;
      nonHeroSeen++;
      if (!keep) continue;
    }

    if (bounds) {
      if (wx + 4 < bounds.minX || wx - 4 > bounds.maxX || wz + 4 < bounds.minZ || wz - 4 > bounds.maxZ) {
        continue;
      }
    }
    if (isExplored && !isExplored(wx, wz)) continue;

    const wy = typeof p.y === 'number' && Number.isFinite(p.y) ? p.y : sampleH ? sampleH(wx, wz) : 0;
    const baseScale = p.scale ?? 1.0;
    const propScaleMult = isCityBuildingProp(p.type) ? 1.2 : 1.0;
    const heightScale = isCityBuildingProp(p.type) ? 1.18 : 1.0;
    const sc = baseScale * propScaleMult;
    const yaw = p.yaw ?? 0;
    const cosY = Math.cos(yaw);
    const sinY = Math.sin(yaw);
    const lx = spec.dx * sc;
    const ly = spec.dy * heightScale * sc;
    const lz = spec.dz * sc;

    const sx = wx + lx * cosY + lz * sinY;
    const sy = wy + ly;
    const sz = wz - lx * sinY + lz * cosY;
    const sSize = spec.size * sc;
    const sSeed = spec.kind === 'beacon' ? beaconBlinkPhase(wx, wz) : (p.seed ?? i * 1.37 + wx * 0.19 + wz * 0.23);

    if (pool) {
      let slot = pool[poolCursor];
      if (!slot) {
        slot = {
          x: sx,
          y: sy,
          z: sz,
          size: sSize,
          emissive: spec.emissive,
          kind: spec.kind,
          color: spec.color,
          seed: sSeed,
          hero: spec.hero,
        };
        pool[poolCursor] = slot;
      } else {
        slot.x = sx;
        slot.y = sy;
        slot.z = sz;
        slot.size = sSize;
        slot.emissive = spec.emissive;
        slot.kind = spec.kind;
        slot.color = spec.color;
        slot.seed = sSeed;
        slot.hero = spec.hero;
      }
      poolCursor++;
      out.push(slot);
    } else {
      out.push({
        x: sx,
        y: sy,
        z: sz,
        size: sSize,
        emissive: spec.emissive,
        kind: spec.kind,
        color: spec.color,
        // Beacons share their blink phase with the prop instance; the other kinds only flicker.
        seed: sSeed,
        hero: spec.hero,
      });
    }
  }
  return out;
}

/**
 * Pure helper collecting cheap landmark smoke-column ribbons for refineries and crash sites.
 * Visible from two screens away and active at ALL PerfGovernor levels (0..4).
 *
 * Fog: props and scene sites are static scenery and show once explored (`isWorldExplored`).
 * Columns read from `sim.buildings` follow live vision (`isWorldVisible`). A site's column goes
 * out with its nucleus prop (`propIds[0]`).
 */
const HERO_SMOKE_REFINERY_COL: readonly [number, number, number] = [0.24, 0.23, 0.26];
const HERO_SMOKE_CHITIN_COL: readonly [number, number, number] = [0.46, 0.86, 0.34];

function pushSmokeColumn(
  out: HeroSmokeColumnInstance[],
  pool: HeroSmokeColumnInstance[] | null,
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number,
  minDistSq: number,
  x: number,
  y: number,
  z: number,
  width: number,
  height: number,
  kind: HeroSmokeColumnInstance['kind'],
  color: readonly [number, number, number],
  emberIntensity: number,
  seed: number,
  fogTest: ((wx: number, wz: number) => boolean) | null | undefined
): void {
  if (out.length >= MAX_SMOKE_COLUMNS) return;
  if (x < minX || x > maxX || z < minZ || z > maxZ) return;
  if (fogTest && !fogTest(x, z)) return;
  for (let i = 0; i < out.length; i++) {
    const dx = x - out[i].x;
    const dz = z - out[i].z;
    if (dx * dx + dz * dz < minDistSq) return;
  }
  const idx = out.length;
  if (pool) {
    let slot = pool[idx];
    if (!slot) {
      slot = { x, y, z, width, height, kind, color, emberIntensity, seed };
      pool[idx] = slot;
    } else {
      slot.x = x;
      slot.y = y;
      slot.z = z;
      slot.width = width;
      slot.height = height;
      slot.kind = kind;
      slot.color = color;
      slot.emberIntensity = emberIntensity;
      slot.seed = seed;
    }
    out[idx] = slot;
  } else {
    out.push({ x, y, z, width, height, kind, color, emberIntensity, seed });
  }
}

function isSmokeNucleusLit(
  src: SmokeSource,
  isWorldVisible: ((wx: number, wz: number) => boolean) | null | undefined
): boolean {
  if (!src.nucleus) return true;
  if (!isWorldVisible || isWorldVisible(src.x, src.z)) src.seenLit = isPropLit(src.nucleus);
  return src.seenLit;
}

function pushSmokeSource(
  out: HeroSmokeColumnInstance[],
  pool: HeroSmokeColumnInstance[] | null,
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number,
  minDistSq: number,
  src: SmokeSource,
  sampleTerrainHeight: ((wx: number, wz: number) => number) | null | undefined,
  isWorldExplored: ((wx: number, wz: number) => boolean) | null | undefined
): void {
  const gy = src.baseY ?? (sampleTerrainHeight ? sampleTerrainHeight(src.x, src.z) : 0);
  pushSmokeColumn(
    out,
    pool,
    minX,
    maxX,
    minZ,
    maxZ,
    minDistSq,
    src.x,
    gy + src.offY,
    src.z,
    src.width,
    src.height,
    src.kind,
    src.color,
    src.emberIntensity,
    src.seed,
    isWorldExplored
  );
}

export function collectHeroSmokeColumns(
  sim: RenderSimulationLike | null | undefined,
  staticProps: readonly PropInstanceLike[] | null | undefined,
  camBounds: CullBounds | null | undefined,
  isWorldExplored?: ((wx: number, wz: number) => boolean) | null,
  sampleTerrainHeight?: ((wx: number, wz: number) => number) | null,
  isWorldVisible?: ((wx: number, wz: number) => boolean) | null,
  outArg?: HeroSmokeColumnInstance[] | null,
  poolArg?: HeroSmokeColumnInstance[] | null,
  modelLibrary?: {
    buildings?: Record<
      string,
      {
        smokeAnchors?: Array<[number, number, number] | [number, number, number, number]>;
        nativeScale?: boolean;
      } | null
    >;
    buildingsByFaction?: Record<
      string,
      Record<
        string,
        {
          smokeAnchors?: Array<[number, number, number] | [number, number, number, number]>;
          nativeScale?: boolean;
        } | null
      >
    >;
  } | null
): HeroSmokeColumnInstance[] {
  const out: HeroSmokeColumnInstance[] = outArg ?? [];
  out.length = 0;
  const pool = poolArg ?? null;
  const spanX = camBounds ? Math.max(48, camBounds.maxX - camBounds.minX) : 96;
  const spanZ = camBounds ? Math.max(48, camBounds.maxZ - camBounds.minZ) : 96;
  const marginX = spanX * 1.25;
  const marginZ = spanZ * 1.25;
  const minX = camBounds ? camBounds.minX - marginX : -Infinity;
  const maxX = camBounds ? camBounds.maxX + marginX : Infinity;
  const minZ = camBounds ? camBounds.minZ - marginZ : -Infinity;
  const maxZ = camBounds ? camBounds.maxZ + marginZ : Infinity;
  const minDistSq = 8.0 * 8.0;

  const sites = (sim?.map as { sceneSites?: SmokeSiteLike[] } | null | undefined)?.sceneSites;
  const sources = getStaticFxSources(staticProps, sites, _smokeSourceCache);

  // 1. Static props (refinery flare stacks & crashed ship center hulls)
  for (let i = 0; i < sources.propSmoke.length && out.length < MAX_SMOKE_COLUMNS; i++) {
    const src = sources.propSmoke[i];
    if (!isSmokeNucleusLit(src, isWorldVisible)) continue;
    pushSmokeSource(out, pool, minX, maxX, minZ, maxZ, minDistSq, src, sampleTerrainHeight, isWorldExplored);
  }

  // 2. Scene sites (refinery_flare_works / crashed_ship), gated on their nucleus prop
  for (let i = 0; i < sources.siteSmoke.length && out.length < MAX_SMOKE_COLUMNS; i++) {
    const src = sources.siteSmoke[i];
    if (!isSmokeNucleusLit(src, isWorldVisible)) continue;
    pushSmokeSource(out, pool, minX, maxX, minZ, maxZ, minDistSq, src, sampleTerrainHeight, isWorldExplored);
  }

  // 3. Player refinery & active scrap smelter buildings (live vision, aligned to smokestack mouth)
  const buildings = sim?.buildings;
  if (Array.isArray(buildings)) {
    for (let i = 0; i < buildings.length && out.length < MAX_SMOKE_COLUMNS; i++) {
      const b = buildings[i];
      if (!b || (b.hp ?? 0) <= 0 || b.poweredOff) continue;
      if (b.buildProgress !== undefined && b.buildProgress < 0.99) continue;
      const isRefinery = b.type === 'refinery';
      const isActive = Boolean(b.processingActive || b.unloading);
      const isActiveSmelter = b.type === 'extractor' && isActive;
      const isFactory = b.type === 'factory';
      if (!isRefinery && !isActiveSmelter && !isFactory) continue;
      const bTeam = b.team ?? 0;
      const fac =
        (typeof b.faction === 'string' && b.faction) ||
        (typeof sim?.teams?.[bTeam]?.faction === 'string' ? sim.teams[bTeam].faction : '') ||
        'ironbloom';
      const modelKey = isRefinery ? 'refinery' : isFactory ? 'factory' : 'extractor';
      const facModel =
        modelLibrary?.buildingsByFaction?.[fac]?.[modelKey] ??
        modelLibrary?.buildingsByFaction?.ironbloom?.[modelKey] ??
        modelLibrary?.buildings?.[modelKey];
      if (isFactory) {
        const isTraining = Boolean(
          b.processingActive || (typeof b.trainProgress === 'number' && b.trainProgress > 0.01)
        );
        if (!isTraining || !facModel?.nativeScale || !facModel.smokeAnchors || facModel.smokeAnchors.length === 0) {
          continue;
        }
      }
      const bx = b.x ?? 0;
      const bz = b.z ?? 0;
      const by = b.y ?? (sampleTerrainHeight ? sampleTerrainHeight(bx, bz) : 0);
      const anchors = facModel?.smokeAnchors && facModel.smokeAnchors.length > 0 ? facModel.smokeAnchors : null;
      // Match entityPass.ts building transform (1:1 for nativeScale models, 1.2/1.32/1.2 for legacy).
      // Native models without explicit smokeAnchors have no smokestacks and emit zero plumes.
      const isNative = Boolean(facModel?.nativeScale);
      if (isNative && !anchors) continue;
      const bTier = getEffectiveBuildingTier(b);
      const isChitin = fac === 'chitin';
      const smokeCol = isChitin ? HERO_SMOKE_CHITIN_COL : HERO_SMOKE_REFINERY_COL;
      const scaleXZ = isNative ? 1.0 : 1.2;
      const scaleY = isNative ? 1.0 : 1.32;
      const defX = isRefinery ? -2.35 : -1.15;
      const defY = isRefinery ? 3.3 : 2.35;
      const defZ = isRefinery ? -1.05 : -0.55;
      const yaw = typeof b.yaw === 'number' ? b.yaw : 0;
      const cosY = yaw !== 0 ? Math.cos(yaw) : 1;
      const sinY = yaw !== 0 ? Math.sin(yaw) : 0;
      const anchorCount = anchors ? anchors.length : 1;
      let emittedForBuilding = 0;
      for (let aIdx = 0; aIdx < anchorCount && out.length < MAX_SMOKE_COLUMNS; aIdx++) {
        const anchor = anchors ? anchors[aIdx] : null;
        if (anchor && anchor.length >= 4 && bTier < (anchor[3] ?? 1)) continue;
        const localX = (anchor ? anchor[0] : defX) * scaleXZ;
        const localY = (anchor ? anchor[1] : defY) * scaleY;
        const localZ = (anchor ? anchor[2] : defZ) * scaleXZ;
        const sx = bx + localX * cosY + localZ * sinY;
        const sy = by + localY - 0.14;
        const sz = bz - localX * sinY + localZ * cosY;
        const baseW = isRefinery ? (isActive ? 1.75 : 1.55) : isFactory ? 1.1 : 1.15;
        const baseH = isRefinery ? (isActive ? 16.5 : 14.5) : isFactory ? 10.5 : 11.0;
        const baseEmber = isRefinery ? (isActive ? 1.15 : 0.95) : 1.1;
        pushSmokeColumn(
          out,
          pool,
          minX,
          maxX,
          minZ,
          maxZ,
          emittedForBuilding === 0 ? minDistSq : 0.25,
          sx,
          sy,
          sz,
          isChitin ? baseW * 0.78 : baseW,
          isChitin ? baseH * 0.68 : baseH,
          'refinery',
          smokeCol,
          isChitin ? 0.12 : baseEmber,
          (b.id ?? i) * 1.41 + (isRefinery ? 0 : 0.7) + aIdx * 0.37,
          isWorldVisible
        );
        emittedForBuilding++;
      }
    }
  }

  return out;
}

interface PreBloomBatchState {
  batch: DynamicBufferLike;
  verts: Float32Array;
  indices: Uint32Array;
}

interface PreBloomCallbackCache {
  sim: RenderSimulationLike | null | undefined;
  isWorldVis: (wx: number, wz: number) => boolean;
  isWorldExplored: (wx: number, wz: number) => boolean;
  sampleH: (wx: number, wz: number) => number;
  smokeOut: HeroSmokeColumnInstance[];
  smokePool: HeroSmokeColumnInstance[];
  spriteOut: EmissiveSpriteInstance[];
  spritePool: EmissiveSpriteInstance[];
  spriteOpts: EmissiveSpriteCollectOptions & {
    out?: EmissiveSpriteInstance[];
    pool?: EmissiveSpriteInstance[];
  };
}

const _preBloomBatchByCtx = new WeakMap<object, PreBloomBatchState>();
const _preBloomCallbacksByCtx = new WeakMap<RendererContext, PreBloomCallbackCache>();

function getPreBloomCallbacks(
  ctx: RendererContext,
  sim: RenderSimulationLike | null | undefined
): PreBloomCallbackCache {
  let cache = _preBloomCallbacksByCtx.get(ctx);
  if (!cache) {
    const spriteOut: EmissiveSpriteInstance[] = [];
    const spritePool: EmissiveSpriteInstance[] = [];
    const entry: PreBloomCallbackCache = {
      sim,
      isWorldVis: (wx: number, wz: number): boolean => ctx._isWorldVisible(entry.sim, wx, wz),
      isWorldExplored: (wx: number, wz: number): boolean =>
        ctx._isBuildingExplored(entry.sim, Math.floor(wx / TILE_SIZE), Math.floor(wz / TILE_SIZE), 1, 1),
      sampleH: (wx: number, wz: number): number => ctx.sampleTerrainHeight(wx, wz),
      smokeOut: [],
      smokePool: [],
      spriteOut,
      spritePool,
      spriteOpts: {
        reliefLevel: 0,
        camBounds: null,
        isWorldExplored: null,
        isWorldVisible: null,
        sampleTerrainHeight: null,
        out: spriteOut,
        pool: spritePool,
      },
    };
    entry.spriteOpts.isWorldExplored = entry.isWorldExplored;
    entry.spriteOpts.isWorldVisible = entry.isWorldVis;
    entry.spriteOpts.sampleTerrainHeight = entry.sampleH;
    cache = entry;
    _preBloomCallbacksByCtx.set(ctx, cache);
  }
  cache.sim = sim;
  return cache;
}

function pushJaggedVoltaicBeam(
  ctx: RendererContext,
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  segs: number,
  jitterScale: number,
  yJitterScale: number,
  outerWidth: number,
  fade: number,
  time: number,
  seed: number
): void {
  let prevX = ax,
    prevY = ay,
    prevZ = az;
  for (let s = 1; s <= segs; s++) {
    const frac = s / segs;
    const jitter = s === segs ? 0 : jitterScale * Math.sin(time * 55 + s * 4.7 + seed);
    const nx = lerp(ax, bx, frac) + jitter;
    const ny = lerp(ay, by, frac) + Math.cos(time * 48 + s * 3.1) * (s === segs ? 0 : yJitterScale);
    const nz = lerp(az, bz, frac) - jitter * 0.7;
    ctx._pushGroundLine(
      prevX,
      prevY,
      prevZ,
      nx,
      ny,
      nz,
      outerWidth * fade,
      PALETTE.vitrix.voltaicMid,
      1.8,
      0.78 * fade,
      0
    );
    ctx._pushGroundLine(prevX, prevY, prevZ, nx, ny, nz, 0.08 * fade, PALETTE.vitrix.voltaicCore, 2.2, 0.98 * fade, 0);
    prevX = nx;
    prevY = ny;
    prevZ = nz;
  }
}

function writePreBloomQuadCorners(
  state: PreBloomBatchState,
  vBase: number,
  iIdx: number,
  p0: readonly [number, number, number],
  p1: readonly [number, number, number],
  p2: readonly [number, number, number],
  p3: readonly [number, number, number],
  col: readonly [number, number, number],
  flagX: number,
  flagY: number,
  flagZ: number
): void {
  emitFxQuadPoints(
    (...args) => writeFxQuadToArrays(state.verts, state.indices, vBase, iIdx, ...args),
    p0,
    p1,
    p2,
    p3,
    col,
    flagX,
    flagY,
    flagZ,
    0,
    1,
    0
  );
}

/** The renderer's sprite and smoke batch, built on first use for the current context. */
export function getPreBloomBatch(ctx: object, gl: WebGL2RenderingContext): PreBloomBatchState {
  let state = _preBloomBatchByCtx.get(ctx);
  if (!state) {
    const maxQuads = MAX_SMOKE_COLUMNS + MAX_PREBLOOM_SPRITES;
    state = {
      batch: createDynamicBuffer(gl, maxQuads * 4, maxQuads * 6) as DynamicBufferLike,
      verts: new Float32Array(maxQuads * 4 * VERTEX_STRIDE_FLOATS),
      indices: new Uint32Array(maxQuads * 6),
    };
    _preBloomBatchByCtx.set(ctx, state);
  }
  return state;
}

/** True when the renderer holds a sprite and smoke batch (for tests and diagnostics). */
export function hasPreBloomBatch(ctx: object): boolean {
  return _preBloomBatchByCtx.has(ctx);
}

export const fxPassMethods = {
  /**
   * Drop the sprite and smoke batch (#87). After a lost context its buffers belong to the old context,
   * so they are only forgotten (`freeGpu` false) and the next draw builds new ones; on `dispose` they
   * are deleted.
   */
  _disposePreBloomBatch(this: RendererContext, freeGpu: boolean): void {
    const state = _preBloomBatchByCtx.get(this);
    if (!state) return;
    if (freeGpu) state.batch.dispose();
    _preBloomBatchByCtx.delete(this);
  },

  _pushProjectilesFx(
    this: RendererContext,
    sim: RenderSimulationLike | null | undefined,
    camera: CameraLike,
    time: number,
    alpha: number,
    fxBounds: CullBounds
  ): void {
    // 3. Projectiles (camera frustum culled)
    const { minX: fxMinX, maxX: fxMaxX, minZ: fxMinZ, maxZ: fxMaxZ } = fxBounds;
    const projectiles = sim?.projectiles || [];
    for (let i = 0; i < projectiles.length; i++) {
      const p = projectiles[i];
      if (!p) continue;
      const pKind = p.kind || p.type;
      const px = lerp(p.prevX ?? p.x, p.x, alpha);
      const py = lerp(p.prevY ?? p.y ?? 0.8, p.y ?? 0.8, alpha);
      const pz = lerp(p.prevZ ?? p.z, p.z, alpha);
      const isArcingArtillery = pKind === 'mortar' || pKind === 'shell';
      const shellVisible =
        px >= fxMinX && px <= fxMaxX && pz >= fxMinZ && pz <= fxMaxZ && this._isWorldVisible(sim, px, pz);
      if (!isArcingArtillery && !shellVisible) continue;

      if (pKind === 'chem') {
        this._pushBillboardQuad(px, py, pz, 0.34, 0.34, camera, PALETTE.vitrix.viridianCore, 1.2, 0.95, 1.0);
      } else if (pKind === 'swarm') {
        const dx = p.x - (p.prevX ?? p.x);
        const dy = (p.y ?? py) - (p.prevY ?? py);
        const dz = p.z - (p.prevZ ?? p.z);
        const dLen = Math.hypot(dx, dy, dz) || 1;
        const dirX = dx / dLen;
        const dirY = dy / dLen;
        const dirZ = dz / dLen;

        // Dense dark swarming haze halo representing a cloud of hundreds of micro-drones
        this._pushBillboardQuad(px, py, pz, 0.98, 0.98, camera, PALETTE.ink, 0.0, 0.34, 2.0);
        this._pushBillboardQuad(
          px - dirX * 0.3,
          py - dirY * 0.2,
          pz - dirZ * 0.3,
          0.7,
          0.7,
          camera,
          PALETTE.ink,
          0.0,
          0.28,
          2.0
        );

        // 16 furiously orbiting/darting micro-drones per swarm cluster
        for (let k = 0; k < 16; k++) {
          const ang = time * (15.0 + (k % 3) * 2.5) + k * 2.13 + i * 0.91;
          const orbitR = 0.24 + (k % 4) * 0.23;
          const ox = px + Math.cos(ang) * orbitR;
          const oy = py + Math.sin(ang * 1.37 + k) * 0.38;
          const oz = pz + Math.sin(ang * 1.13 + k * 0.7) * orbitR;
          this._pushGroundLine(
            ox - dirX * 0.4,
            oy - dirY * 0.4,
            oz - dirZ * 0.4,
            ox,
            oy,
            oz,
            0.036,
            PALETTE.fx.explosionOrange,
            1.35,
            0.85,
            0
          );
          this._pushBillboardQuad(ox, oy, oz, 0.145, 0.145, camera, PALETTE.ink, 0.0, 0.96, 5.0);
          const sparkCol = k % 3 === 0 ? PALETTE.fx.explosionCore : PALETTE.fx.attackRed;
          this._pushBillboardQuad(ox, oy + 0.02, oz, 0.088, 0.088, camera, sparkCol, 1.8, 0.92, 1.0);
        }
      } else if (pKind === 'emp') {
        this._pushBillboardQuad(px, py, pz, 0.44, 0.44, camera, PALETTE.vitrix.voltaicMid, 1.8, 0.9, 1.0);
        this._pushBillboardQuad(px, py, pz, 0.24, 0.24, camera, PALETTE.vitrix.voltaicCore, 2.2, 0.98, 1.0);
      } else if (pKind === 'missile') {
        const vx = p.vx ?? (p.tx !== undefined ? p.tx - p.x : p.x - (p.prevX ?? p.x));
        const vy = p.vy ?? (p.ty !== undefined ? p.ty - py : (p.y ?? py) - (p.prevY ?? py));
        const vz = p.vz ?? (p.tz !== undefined ? p.tz - p.z : p.z - (p.prevZ ?? p.z));
        const vLen = Math.hypot(vx, vy, vz) || 1;
        const dx = vx / vLen;
        const dy = vy / vLen;
        const dz = vz / vLen;
        this._pushGroundLine(
          px - dx * 0.95,
          py - dy * 0.95,
          pz - dz * 0.95,
          px,
          py,
          pz,
          0.11,
          PALETTE.fx.explosionOrange,
          1.6,
          0.98,
          0
        );
        this._pushBillboardQuad(px, py, pz, 0.24, 0.24, camera, PALETTE.fx.explosionCore, 1.8, 1.0, 1.0);
        this._pushBillboardQuad(
          px - dx * 0.85,
          py - dy * 0.85,
          pz - dz * 0.85,
          0.3,
          0.3,
          camera,
          PALETTE.fx.smoke,
          0.0,
          0.72,
          2.0
        );
        this._pushBillboardQuad(
          px - dx * 1.55,
          py - dy * 1.55,
          pz - dz * 1.55,
          0.38,
          0.38,
          camera,
          PALETTE.fx.smoke,
          0.0,
          0.45,
          2.0
        );
      } else if (pKind === 'flame') {
        const vx = p.vx ?? (p.tx !== undefined ? p.tx - p.x : 0);
        const vz = p.vz ?? (p.tz !== undefined ? p.tz - p.z : 0);
        const vLen = Math.hypot(vx, vz) || 1;
        const dx = vx / vLen;
        const dz = vz / vLen;
        const wobble = Math.sin(time * 28 + i * 2.1) * 0.14;
        this._pushBillboardQuad(
          px - dx * 0.5,
          py,
          pz - dz * 0.5,
          0.48,
          0.48,
          camera,
          PALETTE.vitrix.viridianCore,
          1.4,
          0.65,
          1.0
        );
        this._pushBillboardQuad(
          px + wobble,
          py + 0.06,
          pz - wobble,
          0.42,
          0.42,
          camera,
          PALETTE.fx.explosionOrange,
          1.7,
          0.92,
          1.0
        );
        this._pushBillboardQuad(
          px + dx * 0.2,
          py + 0.1,
          pz + dz * 0.2,
          0.24,
          0.24,
          camera,
          PALETTE.fx.explosionCore,
          2.0,
          0.95,
          1.0
        );
      } else if (pKind === 'mortar' || pKind === 'shell') {
        const col = pKind === 'mortar' ? PALETTE.fx.explosionOrange : PALETTE.fx.explosionCore;
        const projArc = p as typeof p & { duration?: number; progress?: number; splash?: number };
        const hasTelegraph =
          p.tx !== undefined && p.tz !== undefined && (pKind === 'mortar' || (projArc.duration ?? 0.4) >= 0.28);
        const targetVisible =
          hasTelegraph &&
          p.tx! >= fxMinX &&
          p.tx! <= fxMaxX &&
          p.tz! >= fxMinZ &&
          p.tz! <= fxMaxZ &&
          this._isWorldVisible(sim, p.tx!, p.tz!);
        if (!shellVisible && !targetVisible) continue;
        if (shellVisible) {
          this._pushBillboardQuad(px, py, pz, 0.32, 0.32, camera, col, 1.4, 1.0, 1.0);
        }
        // Ground impact telegraph ring with easing curve for arcing artillery
        if (targetVisible && p.tx !== undefined && p.tz !== undefined) {
          const prog = clamp(projArc.progress ?? 0, 0, 1);
          const easeOut = 1 - Math.pow(1 - prog, 2.2);
          const gy = this.sampleTerrainHeight(p.tx, p.tz) + 0.09;
          const splashR = Math.max(pKind === 'mortar' ? 2.4 : 1.35, projArc.splash ?? (pKind === 'mortar' ? 3.0 : 1.5));
          const outerR = splashR * lerp(1.12, 0.96, easeOut);
          const innerR = splashR * lerp(0.15, 0.98, easeOut);
          const ringAlpha = (pKind === 'mortar' ? 0.68 : 0.48) * (0.35 + 0.65 * easeOut);
          const attackCol = getPalette().fx.attackRed;
          this._pushFxQuadRaw(
            p.tx - outerR,
            gy,
            p.tz - outerR,
            p.tx + outerR,
            gy,
            p.tz - outerR,
            p.tx + outerR,
            gy,
            p.tz + outerR,
            p.tx - outerR,
            gy,
            p.tz + outerR,
            col[0],
            col[1],
            col[2],
            1.45,
            ringAlpha,
            3.0,
            1
          );
          this._pushFxQuadRaw(
            p.tx - innerR,
            gy + 0.02,
            p.tz - innerR,
            p.tx + innerR,
            gy + 0.02,
            p.tz - innerR,
            p.tx + innerR,
            gy + 0.02,
            p.tz + innerR,
            p.tx - innerR,
            gy + 0.02,
            p.tz + innerR,
            attackCol[0],
            attackCol[1],
            attackCol[2],
            1.75,
            ringAlpha * 0.85,
            3.0,
            1
          );
        }
      } else {
        // Tracer streak
        const vx = p.vx ?? (p.tx !== undefined ? p.tx - p.x : 0);
        const vz = p.vz ?? (p.tz !== undefined ? p.tz - p.z : 0);
        const vLen = Math.hypot(vx, vz) || 1;
        const tail = 1.1;
        const tx = px - (vx / vLen) * tail;
        const tz = pz - (vz / vLen) * tail;
        this._pushGroundLine(tx, py, tz, px, py, pz, 0.08, PALETTE.fx.explosionCore, 1.5, 0.98, 0);
      }
    }
  },

  _pushBeamsFx(this: RendererContext, sim: RenderSimulationLike | null | undefined, time: number): void {
    // 3b. Instant Prism Obelisk, Maglev Railgun & Harvester Scoop Beams
    const beams = sim?.beams || [];
    for (let i = 0; i < beams.length; i++) {
      const bm = beams[i];
      if (!bm) continue;
      if (!this._isWorldVisible(sim, bm.x0, bm.z0) && !this._isWorldVisible(sim, bm.x1, bm.z1)) continue;
      const fade = clamp((bm.life ?? 0.25) / Math.max(0.01, bm.maxLife ?? 0.25), 0, 1);
      const ax = bm.x0,
        ay = bm.y0,
        az = bm.z0;
      const bx = bm.x1,
        by = bm.y1,
        bz = bm.z1;
      if (bm.kind === 'rail') {
        this._pushGroundLine(ax, ay, az, bx, by, bz, 0.28 * fade, PALETTE.vitrix.voltaicMid, 1.9, 0.75 * fade, 0);
        this._pushGroundLine(ax, ay, az, bx, by, bz, 0.11 * fade, PALETTE.vitrix.voltaicCore, 2.4, 0.98 * fade, 0);
        for (let r = 1; r <= 4; r++) {
          const rt = r / 5;
          const rx = lerp(ax, bx, rt);
          const ry = lerp(ay, by, rt);
          const rz = lerp(az, bz, rt);
          const rr = 0.55 * (1.2 - fade * 0.4);
          const vc = PALETTE.vitrix.voltaicCore;
          this._pushFxQuadRaw(
            rx - rr,
            ry,
            rz - rr,
            rx + rr,
            ry,
            rz - rr,
            rx + rr,
            ry,
            rz + rr,
            rx - rr,
            ry,
            rz + rr,
            vc[0],
            vc[1],
            vc[2],
            1.8,
            fade * 0.85,
            3.0,
            0
          );
        }
        continue;
      }
      pushJaggedVoltaicBeam(this, ax, ay, az, bx, by, bz, 7, 0.42, 0.26, 0.22, fade, time, i);
    }
  },

  _pushEffectsFx(
    this: RendererContext,
    sim: RenderSimulationLike | null | undefined,
    camera: CameraLike,
    time: number,
    fxBounds: CullBounds
  ): void {
    // 4. FX / Beams / Particles / Ground Ripples
    const { minX: fxMinX, maxX: fxMaxX, minZ: fxMinZ, maxZ: fxMaxZ } = fxBounds;
    const effects = sim?.effects || sim?.fx || [];
    for (let i = 0; i < effects.length; i++) {
      const fx = effects[i];
      if (!fx) continue;
      const fxKind = fx.kind || fx.type;
      const life = fx.life ?? 0.5;
      const maxLife = fx.maxLife ?? 0.5;
      const t = clamp(1.0 - life / Math.max(0.01, maxLife), 0, 1);
      const fade = clamp(1.0 - t, 0, 1);
      const fxX = fx.x ?? 0;
      const fxZ = fx.z ?? 0;

      if (fxKind === 'prism' || fxKind === 'beam') {
        const ax = fx.x1 ?? fx.x0 ?? fxX;
        const az = fx.z1 ?? fx.z0 ?? fxZ;
        const bx = fx.x2 ?? fx.tx ?? ax;
        const bz = fx.z2 ?? fx.tz ?? az;
        if (!this._isWorldVisible(sim, ax, az) && !this._isWorldVisible(sim, bx, bz)) continue;
        const ay = fx.y1 ?? fx.y0 ?? this.sampleTerrainHeight(ax, az) + 2.2;
        const by = fx.y2 ?? this.sampleTerrainHeight(bx, bz) + 0.8;

        pushJaggedVoltaicBeam(this, ax, ay, az, bx, by, bz, 7, 0.45, 0.28, 0.24, fade, time, i);
      } else if (fxKind === 'harvest' || fxKind === 'harvest_spark') {
        if (
          !this._isWorldVisible(sim, fxX, fxZ) &&
          (fx.tx === undefined || fx.tz === undefined || !this._isWorldVisible(sim, fx.tx, fx.tz))
        )
          continue;
        const col = fx.variant === 2 ? PALETTE.vitrix.voltaicCore : PALETTE.vitrix.viridianCore;
        const r = (fx.size || 0.35) * (0.6 + 0.6 * fade);
        if (fxKind === 'harvest_spark' && fx.tx !== undefined && fx.tz !== undefined) {
          const sx = lerp(fxX, fx.tx, t);
          const sz = lerp(fxZ, fx.tz, t);
          const ty = this.sampleTerrainHeight(fx.tx, fx.tz) + 0.75;
          const sy = lerp(fx.y ?? 0.6, ty, t);
          this._pushBillboardQuad(sx, sy, sz, r * 0.9, r * 0.9, camera, col, 1.8, fade, 1.0);
          this._pushGroundLine(fxX, fx.y ?? 0.6, fxZ, sx, sy, sz, 0.06 * fade, col, 1.5, 0.75 * fade, 0);
        } else {
          this._pushBillboardQuad(fxX, fx.y ?? 0.8, fxZ, r, r, camera, col, 1.6, fade, 1.0);
        }
      } else {
        const fxPad = (fx.radius || 4.0) + 4.0;
        if (fxX + fxPad < fxMinX || fxX - fxPad > fxMaxX || fxZ + fxPad < fxMinZ || fxZ - fxPad > fxMaxZ) continue;
        if (!this._isWorldVisible(sim, fxX, fxZ)) continue;
        if (fxKind === 'catalyst_beam') {
          const baseY = fx.y ?? this.sampleTerrainHeight(fxX, fxZ);
          const radius = fx.radius || 7.5;
          const beamFade = clamp(fade * 1.15, 0, 1);
          // Massive orbital cyan/green Vitrix column
          this._pushVerticalColumn(
            fxX,
            baseY,
            fxZ,
            42.0,
            2.8 * beamFade,
            camera,
            PALETTE.vitrix.viridianMid,
            1.6,
            0.62 * beamFade
          );
          this._pushVerticalColumn(
            fxX,
            baseY,
            fxZ,
            42.0,
            1.55 * beamFade,
            camera,
            PALETTE.vitrix.voltaicMid,
            2.0,
            0.85 * beamFade
          );
          this._pushVerticalColumn(
            fxX,
            baseY,
            fxZ,
            42.0,
            0.72 * beamFade,
            camera,
            PALETTE.vitrix.voltaicCore,
            2.4,
            0.98 * beamFade
          );
          // Ground impact flash + crisp AoE boundary telegraph + eased comic starburst ring
          const easeOut = 1 - Math.pow(1 - t, 2.4);
          const ringR = radius * (0.2 + 0.92 * easeOut);
          const innerR = ringR * 0.62;
          const boundR = radius * (1.0 + 0.04 * (1.0 - t));
          const gy = baseY + 0.14;
          const vc = PALETTE.vitrix.voltaicCore;
          const virC = PALETTE.vitrix.viridianCore;
          this._pushBillboardQuad(
            fxX,
            baseY + 0.9,
            fxZ,
            3.2 * beamFade,
            3.2 * beamFade,
            camera,
            vc,
            2.2,
            beamFade,
            1.0
          );
          // Outer exact-radius boundary telegraph ring
          this._pushFxQuadRaw(
            fxX - boundR,
            gy + 0.01,
            fxZ - boundR,
            fxX + boundR,
            gy + 0.01,
            fxZ - boundR,
            fxX + boundR,
            gy + 0.01,
            fxZ + boundR,
            fxX - boundR,
            gy + 0.01,
            fxZ + boundR,
            vc[0],
            vc[1],
            vc[2],
            2.1,
            clamp(fade * 1.15, 0, 1) * 0.88,
            3.0,
            1
          );
          this._pushFxQuadRaw(
            fxX - ringR,
            gy,
            fxZ - ringR,
            fxX + ringR,
            gy,
            fxZ - ringR,
            fxX + ringR,
            gy,
            fxZ + ringR,
            fxX - ringR,
            gy,
            fxZ + ringR,
            vc[0],
            vc[1],
            vc[2],
            1.8,
            fade,
            3.0,
            1
          );
          this._pushFxQuadRaw(
            fxX - innerR,
            gy + 0.02,
            fxZ - innerR,
            fxX + innerR,
            gy + 0.02,
            fxZ - innerR,
            fxX + innerR,
            gy + 0.02,
            fxZ + innerR,
            fxX - innerR,
            gy + 0.02,
            fxZ + innerR,
            virC[0],
            virC[1],
            virC[2],
            1.5,
            fade * 0.85,
            3.0,
            1
          );
          for (let ray = 0; ray < 8; ray++) {
            const ang = (ray / 8) * Math.PI * 2 + t * 0.4;
            const r0 = ringR * 0.25;
            const r1 = ringR * 1.15;
            this._pushGroundLine(
              fxX + Math.cos(ang) * r0,
              gy + 0.03,
              fxZ + Math.sin(ang) * r0,
              fxX + Math.cos(ang) * r1,
              gy + 0.03,
              fxZ + Math.sin(ang) * r1,
              0.18 * fade,
              vc,
              1.8,
              fade * 0.9,
              1
            );
          }
        } else if (fxKind === 'emp_dome') {
          const maxR = fx.radius || 10.0;
          const easeOut = 1 - Math.pow(1 - t, 2.5);
          const r = maxR * (0.14 + 0.9 * easeOut);
          const rInner = r * 0.62;
          const y = (fx.y ?? this.sampleTerrainHeight(fxX, fxZ)) + 0.18;
          const vc = PALETTE.vitrix.voltaicCore;
          const vm = PALETTE.vitrix.voltaicMid;
          // Crisp outer EMP AoE telegraph boundary ring
          this._pushFxQuadRaw(
            fxX - maxR,
            y - 0.02,
            fxZ - maxR,
            fxX + maxR,
            y - 0.02,
            fxZ - maxR,
            fxX + maxR,
            y - 0.02,
            fxZ + maxR,
            fxX - maxR,
            y - 0.02,
            fxZ + maxR,
            vm[0],
            vm[1],
            vm[2],
            1.9,
            fade * 0.72,
            3.0,
            1
          );
          pushAlignedGroundQuad(this, fxX, y, fxZ, r, r, vc, 2.0, fade * 0.95, 3.0, 1);
          pushAlignedGroundQuad(this, fxX, y + 0.16, fxZ, rInner, rInner, vm, 1.7, fade * 0.72, 3.0, 1);
          this._pushBillboardQuad(fxX, y + 0.65, fxZ, 1.4 * fade, 1.4 * fade, camera, vc, 2.0, fade, 1.0);
        } else if (fxKind === 'emp_ring') {
          const maxR = fx.radius || 8.0;
          const easeOut = 1 - Math.pow(1 - t, 2.4);
          const r = maxR * (0.2 + 0.85 * easeOut);
          const y = (fx.y ?? this.sampleTerrainHeight(fxX, fxZ)) + 0.16;
          pushAlignedGroundQuad(this, fxX, y, fxZ, r, r, PALETTE.vitrix.voltaicCore, 1.9, fade * 0.9, 3.0, 1);
        } else if (fxKind === 'emp_zap') {
          const r = (fx.radius || 1.0) * (0.6 + 0.6 * t);
          this._pushBillboardQuad(fxX, fx.y ?? 1.5, fxZ, r, r, camera, PALETTE.vitrix.voltaicCore, 2.2, fade, 1.0);
        } else if (fxKind === 'recon_ring') {
          const r = (fx.radius || 24.0) * (0.28 + 0.75 * t);
          const y = (fx.y ?? this.sampleTerrainHeight(fxX, fxZ)) + 0.16;
          this._pushRadarDisc(fxX, y, fxZ, r, PALETTE.vitrix.voltaicMid, 1.5, fade * 0.85, 2.2, i * 1.1);
        } else if (fxKind === 'repair_spark') {
          const baseY = fx.y ?? this.sampleTerrainHeight(fxX, fxZ) + 0.9;
          const fxPal = getPalette().fx;
          if (fx.tx !== undefined && fx.tz !== undefined) {
            const ty = fx.ty ?? this.sampleTerrainHeight(fx.tx, fx.tz) + 0.8;
            this._pushGroundLine(fxX, baseY, fxZ, fx.tx, ty, fx.tz, 0.07 * fade, fxPal.gold, 1.6, fade * 0.9, 0);
            this._pushBillboardQuad(
              fx.tx,
              ty,
              fx.tz,
              0.45 * fade,
              0.45 * fade,
              camera,
              fxPal.selectGreen,
              1.8,
              fade,
              1.0
            );
            this._pushBillboardQuad(
              fx.tx + Math.sin(time * 25 + i) * 0.25,
              ty + 0.2,
              fx.tz + Math.cos(time * 22 + i) * 0.25,
              0.28 * fade,
              0.28 * fade,
              camera,
              fxPal.gold,
              2.0,
              fade,
              1.0
            );
          } else {
            for (let sp = 0; sp < 3; sp++) {
              const ang = time * 8.0 + sp * 2.1 + i;
              const rad = 0.35 + t * 0.75;
              const col = sp % 2 === 0 ? fxPal.gold : fxPal.selectGreen;
              this._pushBillboardQuad(
                fxX + Math.cos(ang) * rad,
                baseY + t * 0.6,
                fxZ + Math.sin(ang) * rad,
                0.26 * fade,
                0.26 * fade,
                camera,
                col,
                1.8,
                fade,
                1.0
              );
            }
          }
        } else if (fxKind === 'capture') {
          const r = (fx.radius || 2.8) * (0.45 + 0.8 * t);
          const y = (fx.y ?? this.sampleTerrainHeight(fxX, fxZ)) + 0.14;
          const liftY = y + t * 2.4;
          const vm = PALETTE.vitrix.voltaicMid;
          const vc = PALETTE.vitrix.voltaicCore;
          pushAlignedGroundQuad(this, fxX, y, fxZ, r, r, vm, 1.7, fade, 3.0, 1);
          const lr = r * 0.8;
          this._pushFxQuadRaw(
            fxX - lr,
            liftY,
            fxZ - lr,
            fxX + lr,
            liftY,
            fxZ - lr,
            fxX + lr,
            liftY,
            fxZ + lr,
            fxX - lr,
            liftY,
            fxZ + lr,
            vc[0],
            vc[1],
            vc[2],
            2.0,
            fade * 0.9,
            3.0,
            1
          );
        } else if (fxKind === 'ripple' || fxKind === 'ring' || fxKind === 'build_slam') {
          const r = (fx.radius || 1.6) * (0.4 + 0.8 * t);
          const y = (fx.y ?? this.sampleTerrainHeight(fxX, fxZ)) + 0.1;
          const col: RgbTuple =
            typeof fx.color === 'string'
              ? hexToRgb(fx.color)
              : fx.color ||
                (fx.attack
                  ? getPalette().fx.attackRed
                  : fxKind === 'build_slam'
                    ? PALETTE.factions.ironbloom.secondary
                    : getPalette().fx.selectGreen);
          this._pushFxQuadRaw(
            fxX - r,
            y,
            fxZ - r,
            fxX + r,
            y,
            fxZ - r,
            fxX + r,
            y,
            fxZ + r,
            fxX - r,
            y,
            fxZ + r,
            col[0],
            col[1],
            col[2],
            1.1,
            fade,
            3.0,
            1
          );
        } else if (fxKind === 'building_collapse') {
          const baseY = (fx.y ?? this.sampleTerrainHeight(fxX, fxZ)) + 0.12;
          const maxR = (fx.radius || 4.8) * (0.35 + 1.05 * Math.sqrt(t));
          const innerR = maxR * 0.65;
          const dustCol: RgbTuple = [0.74, 0.7, 0.62];
          this._pushFxQuadRaw(
            fxX - maxR,
            baseY,
            fxZ - maxR,
            fxX + maxR,
            baseY,
            fxZ - maxR,
            fxX + maxR,
            baseY,
            fxZ + maxR,
            fxX - maxR,
            baseY,
            fxZ + maxR,
            0.74,
            0.7,
            0.62,
            0.35,
            fade * 0.88,
            3.0,
            0
          );
          this._pushFxQuadRaw(
            fxX - innerR,
            baseY + 0.04,
            fxZ - innerR,
            fxX + innerR,
            baseY + 0.04,
            fxZ - innerR,
            fxX + innerR,
            baseY + 0.04,
            fxZ + innerR,
            fxX - innerR,
            baseY + 0.04,
            fxZ + innerR,
            0.46,
            0.44,
            0.42,
            0.15,
            fade * 0.65,
            3.0,
            0
          );
          this._pushBillboardQuad(
            fxX,
            baseY + 0.9 + t * 1.4,
            fxZ,
            maxR * 0.55,
            maxR * 0.48,
            camera,
            dustCol,
            0.1,
            fade * 0.55,
            2.0
          );
        } else if (fxKind === 'smoke' || fxKind === 'spore') {
          const col = fxKind === 'spore' ? PALETTE.vitrix.viridianMid : PALETTE.fx.smoke;
          const r = (fx.size || 0.7) * (0.7 + t * 0.9);
          this._pushBillboardQuad(
            fxX,
            fx.y ?? 1.0,
            fxZ,
            r,
            r,
            camera,
            col,
            fxKind === 'spore' ? 0.5 : 0.0,
            fade * 0.85,
            2.0
          );
        } else if (
          fxKind === 'explosion' ||
          fxKind === 'crystalDetonate' ||
          fxKind === 'voltaic_burst' ||
          fxKind === 'voltaic' ||
          fxKind === 'burst'
        ) {
          // Destruction is timed by the render pool, independent of the simulation tick.
          if (fx.destruction) continue;
          const isVol = fxKind !== 'explosion' && fxKind !== 'burst';
          const col = fx.variant !== undefined || !isVol ? destructionColor(fx) : PALETTE.vitrix.voltaicMid;
          const r = (fx.radius || (fx.big ? 3.2 : 1.6)) * (0.35 + 0.85 * Math.sqrt(t));
          const y = (fx.y ?? this.sampleTerrainHeight(fxX, fxZ)) + 0.46;
          if (fxKind !== 'voltaic_burst' || fx.variant === undefined) {
            this._pushBillboardQuad(fxX, y, fxZ, r, r, camera, col, 1.3, fade * 0.83, 1);
            this._pushBillboardQuad(
              fxX,
              y,
              fxZ,
              r * 0.76,
              r * 0.76,
              camera,
              col,
              0,
              fade,
              BLAST_MODE.billow,
              0,
              t,
              fxX + fxZ * 0.38
            );
          }
          const er = r * 1.15;
          pushAlignedGroundQuad(
            this,
            fxX,
            y - 0.45,
            fxZ,
            er,
            er,
            col,
            0,
            fade * 0.86,
            BLAST_MODE.pressure,
            0,
            t,
            fxX * 0.39
          );
        } else if (fxKind === 'bio_spark') {
          const baseY = (fx.y ?? this.sampleTerrainHeight(fxX, fxZ)) + 0.45 + t * 1.1;
          const col: RgbTuple =
            typeof fx.color === 'string'
              ? hexToRgb(fx.color)
              : Array.isArray(fx.color)
                ? fx.color
                : PALETTE.vitrix.viridianCore;
          const r = (fx.size || 0.28) * (0.7 + 0.5 * fade);
          this._pushBillboardQuad(fxX, baseY, fxZ, r, r, camera, col, 1.8, fade * 0.95, 1.0);
          this._pushBillboardQuad(
            fxX + Math.sin(time * 12 + i) * 0.25,
            baseY + 0.25,
            fxZ + Math.cos(time * 12 + i) * 0.25,
            r * 0.65,
            r * 0.65,
            camera,
            PALETTE.vitrix.viridianCore,
            2.0,
            fade * 0.85,
            1.0
          );
        } else {
          const col: RgbTuple =
            typeof fx.color === 'string'
              ? hexToRgb(fx.color)
              : Array.isArray(fx.color)
                ? fx.color
                : PALETTE.fx.explosionCore;
          const r = fx.size || 0.25;
          this._pushBillboardQuad(fxX, fx.y ?? 0.6, fxZ, r, r, camera, col, 1.4, fade, 1.0);
        }
      }
    }
  },

  _buildFxBatch(
    this: RendererContext,
    sim: RenderSimulationLike | null | undefined,
    camera: CameraLike,
    uiState: RenderUiStateLike | null | undefined,
    time: number,
    alpha: number
  ): void {
    this._fxVertCount = 0;
    this._fxIndexCount = 0;

    const fxBounds = this._ambientCullBounds || this._computeAmbientCullBounds(camera);

    this._pushSelectionAndUnitAuras(sim, uiState, time, alpha, fxBounds);
    this._pushPlacementOverlay(sim, uiState, time);
    this._pushConstructionFx(sim, camera, time, fxBounds);
    this._pushDroneSwarmFx(sim, camera, time, alpha, fxBounds);
    this._pushRepairDroneFx(sim, camera, time, alpha, fxBounds);
    this._pushAmbientLifeFx?.(sim, camera, time, fxBounds);
    this._pushAlertPingsFx(sim, camera, time, fxBounds);
    this._pushProjectilesFx(sim, camera, time, alpha, fxBounds);
    this._pushBeamsFx(sim, time);
    this._pushEffectsFx(sim, camera, time, fxBounds);
    this._pushTrafficLightTrailsFx(sim, camera);
    this._renderPooledParticles(sim, camera);
    this._drawWeatherParticles(sim, camera, time);
    this._pushTacticalMarkersFx(sim, camera, uiState, time);
  },

  /**
   * Pre-bloom MRT pass for emissive sprites and hero smoke ribbons. Runs after the G-buffer and
   * signage passes (so it does not depend on live signage being on) and before bloom and RTGI.
   * It binds the G-buffer itself.
   */
  _drawEmissiveSpritesAndSmokePass(
    this: RendererContext,
    sim: RenderSimulationLike | null | undefined,
    camera: CameraLike,
    time: number
  ): void {
    const gl = this.gl;
    const prog = this.programs.signage;
    if (!gl || !prog || !this.gbuffer) return;

    const camBounds = this._ambientCullBounds || this._computeAmbientCullBounds(camera);
    const cb = getPreBloomCallbacks(this, sim);
    cb.spriteOpts.reliefLevel = this.perfRelief?.level ?? 0;
    cb.spriteOpts.camBounds = camBounds;

    const smokeCols = collectHeroSmokeColumns(
      sim,
      this.staticProps,
      camBounds,
      cb.isWorldExplored,
      cb.sampleH,
      cb.isWorldVis,
      cb.smokeOut,
      cb.smokePool,
      this.modelLibrary
    );
    const sprites = collectEmissiveSpriteCandidates(this.staticProps, cb.spriteOpts);

    if (smokeCols.length === 0 && sprites.length === 0) return;

    const state = getPreBloomBatch(this, gl);

    const verts = state.verts;
    const indices = state.indices;
    let vBase = 0;
    let iIdx = 0;

    const view = camera.view;
    const camRx = view[0] ?? 1;
    const camRy = view[4] ?? 0;
    const camRz = view[8] ?? 0;
    const camUx = view[1] ?? 0;
    const camUy = view[5] ?? 1;
    const camUz = view[9] ?? 0;
    const xzLen = Math.hypot(camRx, camRz) || 1;
    const hRx = camRx / xzLen;
    const hRz = camRz / xzLen;

    // 1. Hero smoke-column ribbons first (alpha-blended)
    for (let i = 0; i < smokeCols.length; i++) {
      const sc = smokeCols[i];
      const hw = sc.width * 0.5;
      const dx = hRx * hw;
      const dz = hRz * hw;
      writePreBloomQuadCorners(
        state,
        vBase,
        iIdx,
        [sc.x - dx, sc.y, sc.z - dz],
        [sc.x + dx, sc.y, sc.z + dz],
        [sc.x + dx, sc.y + sc.height, sc.z + dz],
        [sc.x - dx, sc.y + sc.height, sc.z - dz],
        sc.color,
        -2.0,
        sc.emberIntensity,
        sc.seed
      );
      vBase += 4;
      iIdx += 6;
    }
    const smokeIndexCount = iIdx;

    // 2. Pre-bloom emissive billboard sprites (additive bloom glow)
    for (let i = 0; i < sprites.length; i++) {
      const sp = sprites[i];
      const hw = sp.size * 0.5;
      const rx = camRx * hw;
      const ry = camRy * hw;
      const rz = camRz * hw;
      const ux = camUx * hw;
      const uy = camUy * hw;
      const uz = camUz * hw;
      writePreBloomQuadCorners(
        state,
        vBase,
        iIdx,
        [sp.x - rx - ux, sp.y - ry - uy, sp.z - rz - uz],
        [sp.x + rx - ux, sp.y + ry - uy, sp.z + rz - uz],
        [sp.x + rx + ux, sp.y + ry + uy, sp.z + rz + uz],
        [sp.x - rx + ux, sp.y - ry + uy, sp.z - rz + uz],
        sp.color,
        SPRITE_SUBTYPE_FLAG[sp.kind],
        sp.emissive,
        sp.seed
      );
      vBase += 4;
      iIdx += 6;
    }
    const spriteIndexCount = iIdx - smokeIndexCount;

    state.batch.update(verts, vBase, indices, iIdx);

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.gbuffer.fbo);
    gl.viewport(0, 0, this.gbuffer.width, this.gbuffer.height);
    gl.useProgram(prog);
    this._bindCommonLightingUniforms(prog, camera, time);
    const u = prog._uniforms;
    if (u.uHdrEnabled) gl.uniform1f(u.uHdrEnabled, this.hdrActive ? 1.0 : 0.0);

    gl.drawBuffers?.([gl.COLOR_ATTACHMENT0, gl.NONE, gl.COLOR_ATTACHMENT2]);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(false);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.BLEND);
    gl.bindVertexArray(state.batch.vao);

    // The shader writes premultiplied colour on both attachments. Each attachment blends with its
    // own output alpha, and the alpha channel is kept (ZERO, ONE) because emissive alpha holds the
    // reflect mask. Smoke is "over": its emissive alpha is its coverage, so it hides glow behind it.
    if (smokeIndexCount > 0) {
      gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
      gl.drawElements(gl.TRIANGLES, smokeIndexCount, gl.UNSIGNED_INT, 0);
      this._stats.drawCalls++;
      this._stats.triangles += smokeIndexCount / 3;
    }

    // Sprites are additive light on both attachments.
    if (spriteIndexCount > 0) {
      gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE);
      gl.drawElements(gl.TRIANGLES, spriteIndexCount, gl.UNSIGNED_INT, smokeIndexCount * 4);
      this._stats.drawCalls++;
      this._stats.triangles += spriteIndexCount / 3;
    }

    gl.bindVertexArray(null);
    gl.disable(gl.BLEND);
    gl.depthMask(true);
    gl.depthFunc(gl.LESS);
    gl.enable(gl.CULL_FACE);
    gl.drawBuffers?.([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1, gl.COLOR_ATTACHMENT2]);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  },
};
