/**
 * Map-space baked ground layers:
 *   - 384x384 RGBA8 fog-aware baked light map (#82)
 *
 * Designed to stay well under the 2 MB combined GPU memory budget across
 * light map + decals while staying active at every PerfGovernor level.
 */

import { TILE_SIZE, MAP_SIZE, clamp } from '../math.js';
import { paintRoadStencils } from './roadStencils.js';
import { CAMERA_DEFAULTS } from '../camera.js';
import { PALETTE, SOLARPUNK_TERRAIN_PALETTE, hexToRgb, isSolarpunkMap } from '../../assets/palette.js';
import { BUILDINGS } from '../../game/config.js';
import { HAZARD_FAMILY_HUES, SKYLINE_SIGN_PROP_TYPES } from '../../game/map/constants.js';
import { ARCHETYPE_THEMES, PRESET_MAP_THEMES } from '../../game/map/mapThemes.js';
import { getSceneKitById } from '../../game/map/sceneKits/index.js';
import {
  isDeadPropColorStyle,
  resolvePropCityGlow,
  type EnvUniforms,
  type ModelLibraryLike,
  type PropInstanceLike,
  type RenderFogLike,
  type RenderMapLike,
  type RenderSimulationLike,
} from './programsAndBuffers.js';
import { resolveSceneSiteAnchor, resolveStaticPropPointLight } from './lighting.js';

export const GROUND_LAYER_SIZE = 384;
export const DECAL_ATLAS_SIZE = 256;
export const DECAL_ATLAS_MAX_MIP_LEVEL = 2;
export const GROUND_LAYER_COMBINED_BUDGET_BYTES = 2 * 1024 * 1024;
export const HEIGHT_FIELD_MIN_Y = -2.0;
export const HEIGHT_FIELD_MAX_Y = 22.0;

export const DECAL_ID = {
  NONE: 0,
  PARKING_BAY: 1,
  HELIPAD_H: 2,
  HAZARD_CHEVRON_RING: 3,
  SCORCH_MARK: 4,
  OIL_STAIN: 5,
  ACID_STAIN: 6,
  TRACK_BALLAST: 7,
  QUARANTINE_STRIPES: 8,
  DEPOT_BAYS: 9,
  ROAD_PAINT_RESERVED_START: 10,
  ROAD_ARROW_STRAIGHT: 10,
  ROAD_ARROW_TURN: 11,
  ROAD_TEXT_STOP: 12,
  ROAD_TEXT_SLOW: 13,
  ROAD_TEXT_XING: 14,
  ROAD_TEXT_EXIT: 15,
  ROAD_PAINT_RESERVED_END: 15,
} as const;

export const DECAL_HUE_ID = {
  DEFAULT: 0,
  ACID: 1,
  CRYO: 2,
  HEAT: 3,
  EMP: 4,
  AMBER: 5,
  CYAN: 6,
  TRACK: 7,
} as const;

export const DECAL_STAIN_OVERLAY = {
  NONE: 0,
  OIL: 1,
  SCORCH: 2,
  ACID: 3,
} as const;

export const DECAL_RADIUS_TABLE = [3.5, 5.2, 7.4, 10.5] as const;

const ACCUM_SCALE = 2048;
const TONE_EXPOSURE = 1.45;

export interface GroundDirtyRect {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

export interface BakedLightEntry {
  wx: number;
  wz: number;
  tx: number;
  tz: number;
  radius: number;
  r: number;
  g: number;
  b: number;
  intensity: number;
  revealed: boolean;
  destroyed: boolean;
  sourceType: 'emitter' | 'scene' | 'hazard' | 'prop' | 'tunnel' | 'portal';
  propIndex?: number;
  hazardKind?: 'heat' | 'cryo' | 'emp' | 'acid';
  hazardId?: string | number;
  hazardIndex?: number;
}

export interface GroundLayersState {
  size: number;
  atlasSize: number;
  mapTiles: number;
  worldSize: number;
  lightAccum: Uint16Array;
  lightPixels: Uint8Array;
  decalPixels: Uint8Array;
  decalAtlasPixels: Uint8Array;
  heightFieldPixels: Uint8Array;
  baseHeightTop: Uint8Array;
  lights: BakedLightEntry[];
  coverDecals: BakedCoverDecalEntry[];
  lastFogVersion: number;
  lastFogRef: unknown;
  lastPropsVersion: number;
  lastIgnoreFog: boolean;
  lastHazardSig: number;
  lastDecalFogVersion?: number;
  lastDecalFogRef?: unknown;
  lastDecalIgnoreFog?: boolean;
  lastDecalSceneRules?: boolean;
  lastDecalTileSig?: number;
  lastHfTick?: number;
  lastHfSimRef?: unknown;
  lastHfFogVersion?: number;
  lastHfFogRef?: unknown;
  lastHfIgnoreFog?: boolean;
  lastHfBldgLen?: number;
  /** Enemy building footprints as last seen by the local player, keyed by building id. */
  rememberedBuildings: Map<string | number, StampedFootprint>;
  lastHeightTerrainVer: number;
  heightStamps?: StampedFootprint[];
  heightDirtyRect?: GroundDirtyRect | null;
  needsFullLightUpload: boolean;
  needsFullDecalUpload: boolean;
  needsHeightUpload: boolean;
  /** Simulation tick seen by the last sync; a lower tick means a replay seek rewound the match. */
  lastSimTick: number;
  scratchLiveFootprints?: StampedFootprint[];
  scratchAliveEnemyKeys?: Set<string | number>;
  scratchEnemyFp?: StampedFootprint;
}

export interface StampedFootprint {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  topByte: number;
  /** Footprint in tiles, for the visibility test. */
  tx0: number;
  tz0: number;
  tx1: number;
  tz1: number;
}

export interface GroundLightSyncResult {
  updated: boolean;
  revealedCount: number;
  extinguishedCount: number;
  dirtyRect: GroundDirtyRect | null;
}

/**
 * Reserve a narrow band for broken windbreaks at the edge of a cover field (#112).
 * The centre stays free for site materials and geometry.
 */
export const COVER_RING_INNER_NORM = 0.74;

export interface BakedCoverDecalEntry {
  wx: number;
  wz: number;
  tx: number;
  tz: number;
  radius: number;
  radiusCode: number;
  revealed: boolean;
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  backupTexels: Uint8Array | null;
}

export interface GroundDecalSyncResult {
  updated: boolean;
  revealedCount: number;
  hiddenCount: number;
  dirtyRect: GroundDirtyRect | null;
}

interface LinkLike {
  cls?: string;
  path?: ReadonlyArray<readonly [number, number]>;
  state?: string;
  crossings?: ReadonlyArray<{ kind?: string; a?: readonly [number, number]; b?: readonly [number, number] }>;
}

interface DistrictLike {
  kind?: string;
  cx?: number;
  cz?: number;
  radius?: number;
}

interface SceneSiteLike {
  id?: string;
  kitId?: string;
  state?: string;
  tx?: number;
  tz?: number;
  x?: number;
  z?: number;
  yaw?: number;
  rule?: unknown;
  hazardKind?: string;
  wetApron?: boolean;
}

interface ExtendedRenderMap extends RenderMapLike {
  worldGraph?: {
    links?: LinkLike[];
  };
  urbanDistricts?: DistrictLike[];
  sceneSites?: SceneSiteLike[];
  edgePortals?: Array<{ tx?: number; tz?: number; x?: number; z?: number; yaw?: number }>;
  bridges?: Array<{ tx?: number; tz?: number; x?: number; z?: number; ax?: number; az?: number; yaw?: number }>;
  viaducts?: Array<{ tx?: number; tz?: number; x?: number; z?: number; ax?: number; az?: number; yaw?: number }>;
  tunnels?: Array<{ ax?: number; az?: number; bx?: number; bz?: number; yaw?: number }>;
  cryoLeaks?: Array<Record<string, unknown>>;
  streetTransformers?: Array<Record<string, unknown>>;
}

function parseColorRgb(color: unknown, fallback: readonly [number, number, number]): [number, number, number] {
  if (typeof color === 'string') {
    const parsed = hexToRgb(color);
    if (parsed && Number.isFinite(parsed[0]) && Number.isFinite(parsed[1]) && Number.isFinite(parsed[2])) {
      return [parsed[0], parsed[1], parsed[2]];
    }
  } else if (Array.isArray(color) && color.length >= 3) {
    const r = Number(color[0]);
    const g = Number(color[1]);
    const b = Number(color[2]);
    if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
      return [r, g, b];
    }
  }
  return [fallback[0], fallback[1], fallback[2]];
}

function mergeDirtyRect(rect: GroundDirtyRect | null, x0: number, z0: number, x1: number, z1: number): GroundDirtyRect {
  if (!rect) return { x0, z0, x1, z1 };
  return {
    x0: Math.min(rect.x0, x0),
    z0: Math.min(rect.z0, z0),
    x1: Math.max(rect.x1, x1),
    z1: Math.max(rect.z1, z1),
  };
}

function applyLightSplat(
  accum: Uint16Array,
  texSize: number,
  worldSize: number,
  wx: number,
  wz: number,
  radius: number,
  r: number,
  g: number,
  b: number,
  intensity: number,
  sign: 1 | -1
): GroundDirtyRect | null {
  if (
    !Number.isFinite(wx) ||
    !Number.isFinite(wz) ||
    !Number.isFinite(radius) ||
    !Number.isFinite(intensity) ||
    radius <= 0.05 ||
    intensity <= 0.001
  ) {
    return null;
  }

  const scale = texSize / Math.max(1, worldSize);
  const cx = wx * scale;
  const cz = wz * scale;
  const radTex = radius * scale;

  const x0 = clamp(Math.floor(cx - radTex), 0, texSize - 1);
  const x1 = clamp(Math.ceil(cx + radTex), 0, texSize - 1);
  const z0 = clamp(Math.floor(cz - radTex), 0, texSize - 1);
  const z1 = clamp(Math.ceil(cz + radTex), 0, texSize - 1);
  if (x1 < x0 || z1 < z0) return null;

  const invRadSq = 1 / Math.max(0.0001, radTex * radTex);
  const rScale = Math.max(0, r) * intensity * ACCUM_SCALE;
  const gScale = Math.max(0, g) * intensity * ACCUM_SCALE;
  const bScale = Math.max(0, b) * intensity * ACCUM_SCALE;

  for (let pz = z0; pz <= z1; pz++) {
    const dz = pz + 0.5 - cz;
    const dz2 = dz * dz;
    const rowOff = pz * texSize;
    for (let px = x0; px <= x1; px++) {
      const dx = px + 0.5 - cx;
      const u = (dx * dx + dz2) * invRadSq;
      if (u >= 1) continue;
      const falloff = (1 - u) * (1 - u);
      const dr = Math.round(rScale * falloff);
      const dg = Math.round(gScale * falloff);
      const db = Math.round(bScale * falloff);
      if (dr === 0 && dg === 0 && db === 0) continue;

      const o = (rowOff + px) * 3;
      if (sign > 0) {
        accum[o] = Math.min(65535, accum[o] + dr);
        accum[o + 1] = Math.min(65535, accum[o + 1] + dg);
        accum[o + 2] = Math.min(65535, accum[o + 2] + db);
      } else {
        accum[o] = Math.max(0, accum[o] - dr);
        accum[o + 1] = Math.max(0, accum[o + 1] - dg);
        accum[o + 2] = Math.max(0, accum[o + 2] - db);
      }
    }
  }

  return { x0, z0, x1, z1 };
}

/**
 * Tone-map accumulated light on luminance, not per channel, so overlapping pools keep their hue
 * instead of saturating to white. The mapped luminance approaches `BAKE_LUMA_CEILING`; a colour
 * whose brightest channel would pass 1.0 is scaled down as a whole.
 */
export const BAKE_LUMA_CEILING = 0.62;

export function tonemapBakedLightTexel(r: number, g: number, b: number, out: [number, number, number]): void {
  const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  if (!(y > 1e-6)) {
    out[0] = 0;
    out[1] = 0;
    out[2] = 0;
    return;
  }
  const mappedY = BAKE_LUMA_CEILING * (1 - Math.exp((-y * TONE_EXPOSURE) / BAKE_LUMA_CEILING));
  let k = mappedY / y;
  const peak = Math.max(r, g, b) * k;
  if (peak > 1) k /= peak;
  out[0] = r * k;
  out[1] = g * k;
  out[2] = b * k;
}

function tonemapLightRect(state: GroundLayersState, x0: number, z0: number, x1: number, z1: number): void {
  const { size, lightAccum, lightPixels } = state;
  const inv = 1 / ACCUM_SCALE;
  const rgb: [number, number, number] = [0, 0, 0];
  for (let pz = z0; pz <= z1; pz++) {
    const rowOff = pz * size;
    for (let px = x0; px <= x1; px++) {
      const idx = rowOff + px;
      const s = idx * 3;
      const d = idx * 4;
      tonemapBakedLightTexel(lightAccum[s] * inv, lightAccum[s + 1] * inv, lightAccum[s + 2] * inv, rgb);
      lightPixels[d] = clamp(Math.round(rgb[0] * 255), 0, 255);
      lightPixels[d + 1] = clamp(Math.round(rgb[1] * 255), 0, 255);
      lightPixels[d + 2] = clamp(Math.round(rgb[2] * 255), 0, 255);
      lightPixels[d + 3] = 255;
    }
  }
}

function resolveLinkLightStyle(
  cls: string | undefined,
  severed: boolean
): {
  r: number;
  g: number;
  b: number;
  radius: number;
  intensity: number;
  stepWorld: number;
} {
  const mult = severed ? 0.25 : 1.0;
  switch (cls) {
    case 'highway':
      return { r: 1.0, g: 0.72, b: 0.32, radius: 5.2, intensity: 0.24 * mult, stepWorld: 3.5 };
    case 'arterial':
      return { r: 1.0, g: 0.8, b: 0.46, radius: 4.2, intensity: 0.19 * mult, stepWorld: 3.5 };
    case 'maglev':
      return { r: 0.24, g: 0.9, b: 1.0, radius: 4.8, intensity: 0.26 * mult, stepWorld: 3.5 };
    case 'power':
      return { r: 0.44, g: 0.68, b: 1.0, radius: 3.8, intensity: 0.18 * mult, stepWorld: 4.0 };
    case 'pipeline':
      return { r: 1.0, g: 0.56, b: 0.22, radius: 3.6, intensity: 0.16 * mult, stepWorld: 4.0 };
    case 'track':
    default:
      return { r: 0.48, g: 0.8, b: 0.96, radius: 3.2, intensity: 0.14 * mult, stepWorld: 4.0 };
  }
}

function resolveDistrictLightColor(kind: string | undefined, idx: number): [number, number, number] {
  const k = (kind || '').toLowerCase();
  if (k.includes('bio')) return [0.24, 0.9, 0.78];
  if (k.includes('ind') || k.includes('heavy') || k.includes('foundry')) return [1.0, 0.6, 0.24];
  if (k.includes('market') || k.includes('neon') || k.includes('comm')) return [0.96, 0.4, 0.76];
  if (k.includes('port') || k.includes('water')) return [0.28, 0.84, 1.0];
  return idx % 2 === 0 ? [0.34, 0.86, 1.0] : [1.0, 0.68, 0.34];
}

function resolveEmitterColor(ae: Record<string, unknown>): [number, number, number] {
  const kind = String(ae.kind || '').toLowerCase();
  const fallback: [number, number, number] =
    kind === 'flare'
      ? [1.0, 0.46, 0.16]
      : kind === 'warm' || kind === 'beacon'
        ? [1.0, 0.68, 0.24]
        : kind === 'vent'
          ? [1.0, 0.58, 0.22]
          : kind === 'hologram'
            ? [0.28, 0.92, 1.0]
            : [0.38, 0.82, 0.96];
  return parseColorRgb(ae.color, fallback);
}

/**
 * Generate a compact 256x256 RGBA8 procedural decal atlas (4x4 grid of 64x64 tiles):
 *   R: primary marking / stain mask
 *   G: crisp ink edge / secondary detail mask
 *   B: sheen / wear modulation
 *   A: overall decal opacity
 * Road tiles 10..15 use R/A for the arrow or word and B/G for a second two-colour stencil.
 */
export function buildProceduralDecalAtlas(atlasSize = DECAL_ATLAS_SIZE): Uint8Array {
  const data = new Uint8Array(atlasSize * atlasSize * 4);
  const tilePx = Math.floor(atlasSize / 4);

  const smoothstep = (edge0: number, edge1: number, x: number): number => {
    const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
    return t * t * (3 - 2 * t);
  };

  const hash2 = (x: number, y: number): number => {
    const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
    return s - Math.floor(s);
  };

  const vnoise = (x: number, y: number): number => {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = x - ix;
    const fy = y - iy;
    const ux = fx * fx * (3 - 2 * fx);
    const uy = fy * fy * (3 - 2 * fy);
    const a = hash2(ix, iy);
    const b = hash2(ix + 1, iy);
    const c = hash2(ix, iy + 1);
    const d = hash2(ix + 1, iy + 1);
    return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
  };

  const setTilePixel = (
    tileId: number,
    lx: number,
    ly: number,
    paint: number,
    ink: number,
    sheen: number,
    alpha: number
  ): void => {
    const col = tileId % 4;
    const row = Math.floor(tileId / 4);
    const gx = col * tilePx + lx;
    const gy = row * tilePx + ly;
    const o = (gy * atlasSize + gx) * 4;
    data[o] = clamp(Math.round(paint * 255), 0, 255);
    data[o + 1] = clamp(Math.round(ink * 255), 0, 255);
    data[o + 2] = clamp(Math.round(sheen * 255), 0, 255);
    data[o + 3] = clamp(Math.round(alpha * 255), 0, 255);
  };

  for (let ly = 0; ly < tilePx; ly++) {
    for (let lx = 0; lx < tilePx; lx++) {
      const u = (lx + 0.5) / tilePx;
      const v = (ly + 0.5) / tilePx;
      const cx = u - 0.5;
      const cy = v - 0.5;
      const r = Math.hypot(cx, cy) * 2.0; // 0 at center, 1 at edge
      const ang = Math.atan2(cy, cx);

      // 0. Scattered ends of a buried windbreak. The intervening ground
      // stays bare; the exact protection range belongs to the inspector.
      {
        const bed = Math.abs(cy) - 0.39 - cx * 0.055;
        const scatter = vnoise(u * 17.0 + 0.4, v * 6.0);
        const ledge = Math.abs(bed + (scatter - 0.5) * 0.052);
        const broken = smoothstep(0.38, 0.62, scatter) * (1 - smoothstep(0.195, 0.29, Math.abs(cx)));
        const ink = (1 - smoothstep(0.019, 0.048, ledge)) * broken;
        const glint = (1 - smoothstep(0.008, 0.018, ledge)) * broken;
        setTilePixel(DECAL_ID.NONE, lx, ly, glint, ink, 0, ink);
      }

      // 1. PARKING_BAY: parallel stalls & wheel stops
      {
        const inBox = u > 0.14 && u < 0.86 && v > 0.16 && v < 0.84;
        let line = 0;
        if (inBox) {
          const stall = Math.abs(((((u - 0.14) / 0.72) * 3.0) % 1.0) - 0.5) * 2.0;
          // `stall` is 1 on the divider between two stalls and 0 mid-stall: paint the dividers only,
          // so the bay reads as lines on the ground instead of a filled block.
          const stallLine = smoothstep(0.84, 0.94, stall);
          const topBar = 1.0 - smoothstep(0.02, 0.05, Math.abs(v - 0.2));
          const botBar = 1.0 - smoothstep(0.02, 0.05, Math.abs(v - 0.8));
          const midTick = Math.abs(v - 0.5) < 0.04 ? (1.0 - smoothstep(0.1, 0.3, stall)) * 0.5 : 0;
          line = Math.max(stallLine * (v > 0.18 && v < 0.82 ? 1 : 0), Math.max(topBar, botBar), midTick);
        }
        const wear = 0.78 + 0.22 * vnoise(u * 14, v * 14);
        setTilePixel(DECAL_ID.PARKING_BAY, lx, ly, line * wear, line * 0.35, 0.2, line * 0.88);
      }

      // 2. HELIPAD_H: dashed outer circle, corner brackets, crisp 'H'
      {
        const ringBand = 1.0 - smoothstep(0.035, 0.075, Math.abs(r - 0.78));
        const dashMask = Math.sin(ang * 12.0) > -0.2 ? 1.0 : 0.25;
        const outerRing = ringBand * dashMask;
        const innerRing = (1.0 - smoothstep(0.018, 0.045, Math.abs(r - 0.62))) * 0.75;
        const hLeft = Math.abs(cx + 0.13) < 0.045 && Math.abs(cy) < 0.2 ? 1.0 : 0.0;
        const hRight = Math.abs(cx - 0.13) < 0.045 && Math.abs(cy) < 0.2 ? 1.0 : 0.0;
        const hBar = Math.abs(cy) < 0.045 && Math.abs(cx) < 0.14 ? 1.0 : 0.0;
        const hGlyph = Math.max(hLeft, Math.max(hRight, hBar));
        const paint = Math.max(outerRing, Math.max(innerRing, hGlyph));
        const inkRing = 1.0 - smoothstep(0.02, 0.05, Math.abs(r - 0.85));
        setTilePixel(DECAL_ID.HELIPAD_H, lx, ly, paint, inkRing * 0.55, 0.35, Math.max(paint * 0.94, inkRing * 0.45));
      }

      // 3. The packed hazard slot carries material masks, one per
      // channel. A geothermal fracture, cable trenches and ice feathers
      // share the same texture fetch, never a repeated warning perimeter.
      {
        const grit = vnoise(u * 17, v * 17);
        const wear = vnoise(u * 5 + 12.7, v * 5 + 1.4);
        const fade = 1 - smoothstep(0.49, 0.91, r + (wear - 0.5) * 0.32);
        const ridge = Math.abs(cy + 0.56 * cx + (wear - 0.5) * 0.33 + (grit - 0.5) * 0.13);
        const spur = Math.abs(cy - 1.6 * cx + 0.12 + (grit - 0.5) * 0.17);
        const heat = (1 - smoothstep(0.006, 0.036, Math.min(ridge, spur))) * fade;
        const trenches = Math.abs(Math.abs(cx - 0.058) - 0.097);
        const service = (1 - smoothstep(0.01, 0.031, trenches)) * smoothstep(-0.25, -0.1, cy);
        const rail = Math.abs(cy + 0.14) < 0.044 && cx < 0 ? 0.79 : 0;
        const ducts = Math.max(service, rail) * smoothstep(0.21, 0.59, grit) * fade;
        const frost = smoothstep(0.42, 0.66, 0.65 * wear + 0.35 * grit) * fade;
        const soot = fade * (0.35 + grit * 0.38 + wear * 0.27);
        setTilePixel(DECAL_ID.HAZARD_CHEVRON_RING, lx, ly, heat, ducts, frost, soot);
      }

      // 4. SCORCH_MARK: charred soot radial splatter + rays
      {
        const n1 = vnoise(u * 9 + 3.1, v * 9 + 1.7);
        const spoke = 0.5 + 0.5 * Math.cos(ang * 7.0 + n1 * 3.5);
        const radial = (1.0 - smoothstep(0.18, 0.94, r + (n1 - 0.5) * 0.24)) * (0.65 + 0.35 * spoke);
        setTilePixel(DECAL_ID.SCORCH_MARK, lx, ly, radial, radial * 0.6, 0.1, clamp(radial * 0.86, 0, 0.88));
      }

      // 5. OIL_STAIN: organic dark slick with iridescent sheen
      {
        const n1 = vnoise(u * 7 + 11.2, v * 7 + 5.4);
        const n2 = vnoise(u * 15 + 2.3, v * 15 + 8.9);
        const blob = 1.0 - smoothstep(0.28, 0.86, r + (n1 - 0.5) * 0.38 + (n2 - 0.5) * 0.16);
        const iridescence = smoothstep(0.35, 0.8, n2) * blob;
        setTilePixel(DECAL_ID.OIL_STAIN, lx, ly, blob, blob * 0.4, iridescence, clamp(blob * 0.78, 0, 0.8));
      }

      // 6. ACID_STAIN: chemical etching fading smoothly outward from outfall
      {
        const n1 = vnoise(u * 10 + 4.4, v * 10 + 9.1);
        const n2 = vnoise(u * 20 + 1.1, v * 20 + 6.7);
        const radialFade = 1.0 - smoothstep(0.08, 0.96, r + (n1 - 0.5) * 0.28);
        const pool = radialFade * (0.62 + 0.38 * smoothstep(0.3, 0.75, n2));
        setTilePixel(
          DECAL_ID.ACID_STAIN,
          lx,
          ly,
          pool,
          radialFade * 0.25,
          smoothstep(0.5, 0.85, n2),
          clamp(pool * 0.82, 0, 0.85)
        );
      }

      // 7. TRACK_BALLAST: weathered gravel & rail ties
      {
        const n1 = vnoise(u * 22, v * 22);
        const tiePhase = Math.abs(((u * 6.0) % 1.0) - 0.5) * 2.0;
        const tie = (1.0 - smoothstep(0.32, 0.45, tiePhase)) * (Math.abs(cy) < 0.34 ? 1 : 0);
        const rail = (1.0 - smoothstep(0.025, 0.055, Math.abs(Math.abs(cy) - 0.2))) * 0.85;
        const bed = (1.0 - smoothstep(0.28, 0.48, Math.abs(cy))) * (0.45 + 0.35 * n1);
        setTilePixel(
          DECAL_ID.TRACK_BALLAST,
          lx,
          ly,
          Math.max(bed * 0.55, tie * 0.75),
          Math.max(rail, tie * 0.45),
          rail * 0.7,
          clamp(Math.max(bed, Math.max(tie, rail)), 0, 0.88)
        );
      }

      // 8. QUARANTINE_STRIPES: diagonal apron stripes + frame
      {
        const inFrame = Math.abs(cx) < 0.42 && Math.abs(cy) < 0.42;
        const edgeDist = Math.max(Math.abs(cx), Math.abs(cy));
        const border = (1.0 - smoothstep(0.02, 0.05, Math.abs(edgeDist - 0.4))) * (edgeDist < 0.44 ? 1 : 0);
        const diag = Math.abs((((u + v) * 5.0) % 1.0) - 0.5) * 2.0;
        const stripe = inFrame ? smoothstep(0.45, 0.55, diag) * 0.85 : 0.0;
        const paint = Math.max(stripe, border);
        setTilePixel(DECAL_ID.QUARANTINE_STRIPES, lx, ly, paint, border * 0.6, 0.3, paint * 0.86);
      }

      // 9. DEPOT_BAYS: cargo bay corner brackets & lane ticks
      {
        const ax = Math.abs(cx);
        const ay = Math.abs(cy);
        const onOuter = Math.max(ax, ay) > 0.32 && Math.max(ax, ay) < 0.41;
        const corner = onOuter && (ax > 0.22 || ay > 0.22) && !(ax > 0.22 && ay > 0.22 && ax < 0.34 && ay < 0.34);
        const bracket = corner && ax > 0.24 && ay > 0.24 ? 1.0 : 0.0;
        const centerCross =
          (Math.abs(cx) < 0.025 && Math.abs(cy) < 0.14) || (Math.abs(cy) < 0.025 && Math.abs(cx) < 0.14) ? 0.7 : 0.0;
        const paint = Math.max(bracket, centerCross);
        setTilePixel(DECAL_ID.DEPOT_BAYS, lx, ly, paint, paint * 0.35, 0.25, paint * 0.85);
      }

      // 10. ROAD_ARROW_STRAIGHT: crisp forward lane arrow
      {
        const shaft = Math.abs(cx) < 0.075 && v > 0.32 && v < 0.84 ? 1.0 : 0.0;
        const headV = clamp((v - 0.14) / 0.24, 0, 1);
        const head = v >= 0.14 && v <= 0.38 && Math.abs(cx) < headV * 0.24 ? 1.0 : 0.0;
        const paint = Math.max(shaft, head);
        const outline =
          paint < 0.5 &&
          ((Math.abs(cx) < 0.115 && v > 0.28 && v < 0.88) ||
            (v >= 0.1 && v <= 0.42 && Math.abs(cx) < clamp((v - 0.1) / 0.28, 0, 1) * 0.29))
            ? 0.75
            : 0.0;
        const wear = 0.84 + 0.16 * vnoise(u * 18, v * 18);
        setTilePixel(
          DECAL_ID.ROAD_ARROW_STRAIGHT,
          lx,
          ly,
          paint * wear,
          outline,
          0.12,
          Math.max(paint * 0.9, outline * 0.6)
        );
      }

      // 11. ROAD_ARROW_TURN: forward-right directional merge/turn arrow
      {
        const stem = Math.abs(cx + 0.1) < 0.065 && v > 0.44 && v < 0.84 ? 1.0 : 0.0;
        const bend = Math.abs(cy + 0.06 + cx * 0.5) < 0.07 && cx >= -0.14 && cx <= 0.2 ? 1.0 : 0.0;
        const tipX = 0.26;
        const tipY = -0.18;
        const dxTip = tipX - cx;
        const dyTip = cy - tipY;
        const head = dxTip >= 0 && dxTip <= 0.22 && Math.abs(dyTip - dxTip * 0.35) < dxTip * 0.75 + 0.02 ? 1.0 : 0.0;
        const paint = Math.max(stem, Math.max(bend, head));
        const wear = 0.84 + 0.16 * vnoise(u * 18 + 3.1, v * 18);
        setTilePixel(DECAL_ID.ROAD_ARROW_TURN, lx, ly, paint * wear, paint * 0.25, 0.12, paint * 0.9);
      }
    }
  }

  // 12..15: Crisp 5x7 bitmap road-stencil words ("STOP", "SLOW", "XING", "EXIT") + stop bar
  const GLYPHS: Record<string, readonly string[]> = {
    S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
    T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
    O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
    P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
    L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
    W: ['10001', '10001', '10001', '10101', '10101', '11011', '10001'],
    X: ['10001', '10001', '01010', '00100', '01010', '10001', '10001'],
    I: ['11111', '00100', '00100', '00100', '00100', '00100', '11111'],
    N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
    G: ['01111', '10000', '10000', '10111', '10001', '10001', '01110'],
    E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  };

  const stampRoadWord = (tileId: number, word: string, withTopBar: boolean): void => {
    const letters = word.split('');
    const scaleX = Math.max(1, Math.floor((tilePx - 12) / (letters.length * 6)));
    const scaleY = Math.max(2, Math.floor((tilePx * 0.42) / 7));
    const totalW = letters.length * 5 * scaleX + (letters.length - 1) * scaleX;
    const totalH = 7 * scaleY;
    const startX = Math.floor((tilePx - totalW) * 0.5);
    const startY = Math.floor((tilePx - totalH) * (withTopBar ? 0.58 : 0.5));

    const mask = new Uint8Array(tilePx * tilePx);
    if (withTopBar) {
      for (let y = Math.floor(tilePx * 0.16); y < Math.floor(tilePx * 0.25); y++) {
        for (let x = 6; x < tilePx - 6; x++) {
          mask[y * tilePx + x] = 1;
        }
      }
    }
    for (let li = 0; li < letters.length; li++) {
      const glyph = GLYPHS[letters[li]];
      if (!glyph) continue;
      const gx0 = startX + li * 6 * scaleX;
      for (let gy = 0; gy < 7; gy++) {
        const row = glyph[gy];
        for (let gx = 0; gx < 5; gx++) {
          if (row[gx] !== '1') continue;
          for (let sy = 0; sy < scaleY; sy++) {
            const py = startY + gy * scaleY + sy;
            if (py < 0 || py >= tilePx) continue;
            for (let sx = 0; sx < scaleX; sx++) {
              const px = gx0 + gx * scaleX + sx;
              if (px >= 0 && px < tilePx) {
                mask[py * tilePx + px] = 1;
              }
            }
          }
        }
      }
    }

    for (let ly = 0; ly < tilePx; ly++) {
      for (let lx = 0; lx < tilePx; lx++) {
        const on = mask[ly * tilePx + lx] === 1;
        let outline = false;
        if (!on) {
          for (let dy = -1; dy <= 1 && !outline; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
              const nx = lx + dx;
              const ny = ly + dy;
              if (nx >= 0 && nx < tilePx && ny >= 0 && ny < tilePx && mask[ny * tilePx + nx] === 1) {
                outline = true;
                break;
              }
            }
          }
        }
        if (on) {
          const wear = 0.86 + 0.14 * vnoise((lx / tilePx) * 16, (ly / tilePx) * 16);
          setTilePixel(tileId, lx, ly, wear, 0.0, 0.1, 0.92);
        } else if (outline) {
          setTilePixel(tileId, lx, ly, 0.0, 0.85, 0.0, 0.72);
        } else {
          setTilePixel(tileId, lx, ly, 0.0, 0.0, 0.0, 0.0);
        }
      }
    }
  };

  stampRoadWord(DECAL_ID.ROAD_TEXT_STOP, 'STOP', true);
  stampRoadWord(DECAL_ID.ROAD_TEXT_SLOW, 'SLOW', false);
  stampRoadWord(DECAL_ID.ROAD_TEXT_XING, 'XING', true);
  stampRoadWord(DECAL_ID.ROAD_TEXT_EXIT, 'EXIT', false);
  paintRoadStencils(data, atlasSize, DECAL_ID.ROAD_ARROW_STRAIGHT);

  return data;
}

/**
 * Ground yaw of the screen's top under the default camera. The camera at yaw `c` sits behind its target
 * at (-sin c, cos c) and looks along (sin c, -cos c), which is ground yaw PI - c (+X east, +Z south).
 */
export const DEFAULT_SCREEN_UP_YAW = Math.PI - CAMERA_DEFAULTS.yawDeg * (Math.PI / 180);

/** Turns tried, in order, to make a road word upright: as stamped, half turn, then quarter turns. */
const ROAD_WORD_TURNS = [0, Math.PI, Math.PI / 2, -Math.PI / 2] as const;

/**
 * Yaw for a painted road word (#95) so it reads upright and left to right from the default camera.
 * The decal frame is a rotation, so a word's top faces its yaw. A word stamped with its road's yaw is
 * upside down where the road runs toward the camera and on its side where the road runs across the
 * screen, so the word takes the first turn (none, half, quarter) that leaves its top less than 90
 * degrees from the screen's top. The yaw is quantized as `packDecalTexel` packs it. Arrows keep their
 * road's yaw: they point the way traffic goes.
 */
export function readableRoadWordYaw(yaw: number, screenUpYaw = DEFAULT_SCREEN_UP_YAW): number {
  const step = (Math.PI * 2) / 16;
  for (const turn of ROAD_WORD_TURNS) {
    const packed = Math.round((yaw + turn) / step) * step;
    if (Math.cos(packed - screenUpYaw) > 1e-6) return packed;
  }
  return yaw;
}

export function packDecalTexel(
  decalId: number,
  hueId: number,
  yawRad: number,
  radiusCode: number,
  dxFromCenter: number,
  dzFromCenter: number,
  stainOverlay: number,
  wetPad: boolean
): [number, number, number, number] {
  const yawCode = (((Math.round((yawRad / (Math.PI * 2)) * 16) % 16) + 16) % 16) & 0x0f;
  const rByte = (decalId & 0x0f) | ((hueId & 0x07) << 4) | ((yawCode >> 3) << 7);
  const gByte = clamp(Math.round(((dxFromCenter / 16.0) * 0.5 + 0.5) * 255), 0, 255);
  const bByte = clamp(Math.round(((dzFromCenter / 16.0) * 0.5 + 0.5) * 255), 0, 255);
  const aByte = (yawCode & 0x07) | ((radiusCode & 0x03) << 3) | ((stainOverlay & 0x03) << 5) | (wetPad ? 0x80 : 0);
  return [rByte, gByte, bByte, aByte];
}

export function getGroundLayerGpuMemoryBytes(state: GroundLayersState): number {
  return (
    state.lightPixels.byteLength +
    state.decalPixels.byteLength +
    state.decalAtlasPixels.byteLength +
    state.heightFieldPixels.byteLength
  );
}

/**
 * Allocate CPU backing state for the 384x384 map-space ground layers and 256x256 decal atlas.
 */
export function createGroundLayersState(size = GROUND_LAYER_SIZE, atlasSize = DECAL_ATLAS_SIZE): GroundLayersState {
  const texelCount = size * size;
  const lightPixels = new Uint8Array(texelCount * 4);
  for (let i = 0; i < texelCount; i++) {
    lightPixels[i * 4 + 3] = 255;
  }
  const decalPixels = new Uint8Array(texelCount * 4);
  const decalAtlasPixels = buildProceduralDecalAtlas(atlasSize);
  const heightFieldPixels = new Uint8Array(texelCount * 2);
  const zeroByte = encodeHeightFieldByte(0);
  for (let i = 0; i < texelCount; i++) {
    heightFieldPixels[i * 2] = zeroByte;
    heightFieldPixels[i * 2 + 1] = zeroByte;
  }
  const baseHeightTop = new Uint8Array(texelCount).fill(zeroByte);
  return {
    size,
    atlasSize,
    mapTiles: MAP_SIZE,
    worldSize: MAP_SIZE * TILE_SIZE,
    lightAccum: new Uint16Array(texelCount * 3),
    lightPixels,
    decalPixels,
    decalAtlasPixels,
    heightFieldPixels,
    baseHeightTop,
    lights: [],
    coverDecals: [],
    lastFogVersion: -1,
    lastFogRef: null,
    lastPropsVersion: -1,
    lastIgnoreFog: false,
    lastHazardSig: 0,
    lastDecalFogVersion: -1,
    lastDecalFogRef: null,
    lastDecalIgnoreFog: false,
    lastDecalSceneRules: true,
    lastDecalTileSig: -1,
    lastHfTick: -1,
    lastHfSimRef: null,
    lastHfFogVersion: -1,
    lastHfFogRef: null,
    lastHfIgnoreFog: false,
    lastHfBldgLen: -1,
    rememberedBuildings: new Map(),
    lastHeightTerrainVer: -1,
    needsFullLightUpload: true,
    needsFullDecalUpload: false,
    needsHeightUpload: true,
    lastSimTick: -1,
    scratchLiveFootprints: [],
    scratchAliveEnemyKeys: new Set(),
    scratchEnemyFp: { x0: 0, z0: 0, x1: 0, z1: 0, topByte: 0, tx0: 0, tz0: 0, tx1: 0, tz1: 0 },
  };
}

/**
 * The light map and the remembered enemy buildings only move forward: a light, once out, stays
 * out. When the simulation tick goes backwards (a replay seek restored an earlier keyframe),
 * re-bake the light map from the map and forget remembered buildings, so the next sync rebuilds
 * both from the restored state. Returns true when it reset.
 */
export function rewindGroundLayersIfTickWentBack(
  state: GroundLayersState,
  sim: RenderSimulationLike | null | undefined,
  map: RenderMapLike | null | undefined
): boolean {
  const tick = typeof sim?.tick === 'number' && Number.isFinite(sim.tick) ? sim.tick : -1;
  const wentBack = tick >= 0 && state.lastSimTick >= 0 && tick < state.lastSimTick;
  state.lastSimTick = tick;
  if (!wentBack) return false;
  bakeGroundLightMap(state, map);
  state.rememberedBuildings.clear();
  state.needsHeightUpload = true;
  return true;
}

/**
 * Bake the map-space 384x384 light map once on map load:
 *  - Links and districts are baked directly into the always-visible base layer.
 *  - Scene-kit lights, hazards, ambient emitters, props, lamps, signs, tunnels,
 *    and portals are queued as fog-gated lights revealed when their tile is explored.
 */
function initBakeGridMetrics(
  state: GroundLayersState,
  map: RenderMapLike | null | undefined
): { texSize: number; mapTiles: number; worldSize: number } {
  const texSize = state.size;
  const mapTiles = map?.width || map?.size || MAP_SIZE;
  const worldSize = Math.max(1, mapTiles * TILE_SIZE);
  state.mapTiles = mapTiles;
  state.worldSize = worldSize;
  return { texSize, mapTiles, worldSize };
}

function resolveFiniteWorldXZ(item: { x?: unknown; z?: unknown; tx?: unknown; tz?: unknown }): [number, number] | null {
  const wx =
    typeof item.x === 'number' ? item.x : typeof item.tx === 'number' ? (item.tx + 0.5) * TILE_SIZE : undefined;
  const wz =
    typeof item.z === 'number' ? item.z : typeof item.tz === 'number' ? (item.tz + 0.5) * TILE_SIZE : undefined;
  if (wx === undefined || wz === undefined || !Number.isFinite(wx) || !Number.isFinite(wz)) return null;
  return [wx, wz];
}

function forEachLinkPathSegments(
  extMap: ExtendedRenderMap,
  filterLink: (link: NonNullable<NonNullable<ExtendedRenderMap['worldGraph']>['links']>[number]) => boolean,
  onPoint: (
    link: NonNullable<NonNullable<ExtendedRenderMap['worldGraph']>['links']>[number],
    ax: number,
    az: number,
    next: readonly [number, number] | null
  ) => void
): void {
  const links = extMap.worldGraph?.links;
  if (!Array.isArray(links)) return;
  for (let i = 0; i < links.length; i++) {
    const link = links[i];
    if (!link || !Array.isArray(link.path) || link.path.length === 0 || !filterLink(link)) continue;
    for (let p = 0; p < link.path.length; p++) {
      const pt = link.path[p];
      if (!pt) continue;
      const ax = (pt[0] + 0.5) * TILE_SIZE;
      const az = (pt[1] + 0.5) * TILE_SIZE;
      const next = p < link.path.length - 1 ? (link.path[p + 1] ?? null) : null;
      onPoint(link, ax, az, next);
    }
  }
}

function forEachSceneSiteKit(
  extMap: ExtendedRenderMap,
  skipAbandoned: boolean,
  visit: (site: NonNullable<ExtendedRenderMap['sceneSites']>[number], kit: ReturnType<typeof getSceneKitById>) => void
): void {
  const sceneSites = extMap.sceneSites;
  if (!Array.isArray(sceneSites)) return;
  for (let i = 0; i < sceneSites.length; i++) {
    const site = sceneSites[i];
    if (!site || !site.kitId || (skipAbandoned && site.state === 'abandoned')) continue;
    visit(site, getSceneKitById(site.kitId));
  }
}

function copyRgba4(dst: Uint8Array, dstOffset: number, src: Uint8Array, srcOffset: number): void {
  dst[dstOffset] = src[srcOffset];
  dst[dstOffset + 1] = src[srcOffset + 1];
  dst[dstOffset + 2] = src[srcOffset + 2];
  dst[dstOffset + 3] = src[srcOffset + 3];
}

export function bakeGroundLightMap(state: GroundLayersState, map: RenderMapLike | null | undefined): void {
  const { texSize, mapTiles, worldSize } = initBakeGridMetrics(state, map);
  state.lightAccum.fill(0);
  state.lights.length = 0;
  state.lastFogVersion = -1;
  state.lastFogRef = null;
  state.lastPropsVersion = -1;
  state.lastHazardSig = 0;
  state.needsFullLightUpload = true;

  if (!map) {
    tonemapLightRect(state, 0, 0, texSize - 1, texSize - 1);
    return;
  }

  const extMap = map as ExtendedRenderMap;
  const toTile = (wx: number, wz: number): [number, number] => [
    clamp(Math.floor(wx / TILE_SIZE), 0, mapTiles - 1),
    clamp(Math.floor(wz / TILE_SIZE), 0, mapTiles - 1),
  ];

  // 1. Always-visible layer: links (roads, rail, maglev, power, pipeline) & districts
  const links = extMap.worldGraph?.links;
  forEachLinkPathSegments(
    extMap,
    () => true,
    (link, ax, az, next) => {
      const style = resolveLinkLightStyle(link.cls, link.state === 'severed');
      if (!next) {
        applyLightSplat(
          state.lightAccum,
          texSize,
          worldSize,
          ax,
          az,
          style.radius,
          style.r,
          style.g,
          style.b,
          style.intensity,
          1
        );
        return;
      }
      const bx = (next[0] + 0.5) * TILE_SIZE;
      const bz = (next[1] + 0.5) * TILE_SIZE;
      const dist = Math.hypot(bx - ax, bz - az);
      const steps = Math.max(1, Math.ceil(dist / style.stepWorld));
      for (let s = 0; s < steps; s++) {
        const t = s / steps;
        applyLightSplat(
          state.lightAccum,
          texSize,
          worldSize,
          ax + (bx - ax) * t,
          az + (bz - az) * t,
          style.radius,
          style.r,
          style.g,
          style.b,
          style.intensity,
          1
        );
      }
    }
  );

  // Fallback road glow along asphalt biomes when no explicit worldGraph links exist
  if ((!links || links.length === 0) && map.biomes && map.biomes.length >= mapTiles * mapTiles) {
    const biomes = map.biomes;
    for (let tz = 0; tz < mapTiles; tz += 2) {
      for (let tx = 0; tx < mapTiles; tx += 2) {
        if (biomes[tz * mapTiles + tx] === 2) {
          applyLightSplat(
            state.lightAccum,
            texSize,
            worldSize,
            (tx + 0.5) * TILE_SIZE,
            (tz + 0.5) * TILE_SIZE,
            4.5,
            1.0,
            0.72,
            0.32,
            0.16,
            1
          );
        }
      }
    }
  }

  const districts = extMap.urbanDistricts;
  if (Array.isArray(districts)) {
    for (let i = 0; i < districts.length; i++) {
      const d = districts[i];
      if (!d || !Number.isFinite(d.cx) || !Number.isFinite(d.cz)) continue;
      const wx = (d.cx! + 0.5) * TILE_SIZE;
      const wz = (d.cz! + 0.5) * TILE_SIZE;
      const radWorld = clamp((d.radius ?? 10) * TILE_SIZE * 0.95, 10, 44);
      const [r, g, b] = resolveDistrictLightColor(d.kind, i);
      applyLightSplat(state.lightAccum, texSize, worldSize, wx, wz, radWorld, r, g, b, 0.24, 1);
    }
  }

  // 2. Fog-gated scene-kit lights
  forEachSceneSiteKit(extMap, true, (site, kit) => {
    if (!kit) return;
    // Same local frame the composer placed the kit in (rule kits snap and mirror).
    const { siteX, siteZ, stateScale, fx, fz, rx, rz } = resolveSceneSiteAnchor(site);

    for (let li = 0; li < kit.lights.length; li++) {
      const l = kit.lights[li];
      const wx = siteX + (rx * l.dx + fx * l.dz) * TILE_SIZE;
      const wz = siteZ + (rz * l.dx + fz * l.dz) * TILE_SIZE;
      const [tx, tz] = toTile(wx, wz);
      const [r, g, b] = parseColorRgb(l.color, [1.0, 0.78, 0.38]);
      state.lights.push({
        wx,
        wz,
        tx,
        tz,
        radius: clamp((l.radius ?? 10) * 0.82, 4, 24),
        r,
        g,
        b,
        intensity: clamp((l.intensity ?? 0.85) * 0.65 * stateScale, 0.05, 1.5),
        revealed: false,
        destroyed: false,
        sourceType: 'scene',
      });
    }

    if (kit.ground?.lightSpill) {
      const [r, g, b] = parseColorRgb(kit.ground.lightSpill, [0.45, 0.85, 1.0]);
      const [tx, tz] = toTile(siteX, siteZ);
      state.lights.push({
        wx: siteX,
        wz: siteZ,
        tx,
        tz,
        radius: clamp(Math.max(5, (kit.ground.padRadius || 2) * TILE_SIZE * 2.2), 5, 18),
        r,
        g,
        b,
        intensity: 0.38 * stateScale,
        revealed: false,
        destroyed: false,
        sourceType: 'scene',
      });
    }
  });

  // 3. Fog-gated ambient emitters
  const ambientEmitters = map.ambientEmitters;
  if (Array.isArray(ambientEmitters)) {
    for (let i = 0; i < ambientEmitters.length; i++) {
      const ae = ambientEmitters[i] as Record<string, unknown> | null | undefined;
      const pos = ae ? resolveFiniteWorldXZ(ae) : null;
      if (!ae || !pos) continue;
      const [wx, wz] = pos;
      const [tx, tz] = toTile(wx, wz);
      const [r, g, b] = resolveEmitterColor(ae);
      const rawRad = typeof ae.radius === 'number' ? ae.radius : typeof ae.rad === 'number' ? ae.rad : 9.0;
      const rawInt = typeof ae.intensity === 'number' ? ae.intensity : 0.8;
      state.lights.push({
        wx,
        wz,
        tx,
        tz,
        radius: clamp(rawRad * 0.78, 3.5, 18),
        r,
        g,
        b,
        intensity: clamp(rawInt * 0.55, 0.05, 1.2),
        revealed: false,
        destroyed: false,
        sourceType: 'emitter',
      });
    }
  }

  // 4. Fog-gated hazard lights (geoVents, cryoLeaks, streetTransformers, seeps)
  const addHazardLight = (
    item: Record<string, unknown> | null | undefined,
    idx: number,
    hazardKind: 'heat' | 'cryo' | 'emp' | 'acid',
    hueHex: string,
    radius: number,
    intensity: number
  ): void => {
    if (!item) return;
    if (hazardKind === 'cryo' && item.sealed) return;
    if (hazardKind === 'emp' && item.destroyed) return;
    const wx =
      typeof item.x === 'number' ? item.x : typeof item.tx === 'number' ? (item.tx + 0.5) * TILE_SIZE : undefined;
    const wz =
      typeof item.z === 'number' ? item.z : typeof item.tz === 'number' ? (item.tz + 0.5) * TILE_SIZE : undefined;
    if (wx === undefined || wz === undefined || !Number.isFinite(wx) || !Number.isFinite(wz)) return;
    const [tx, tz] = toTile(wx, wz);
    const [r, g, b] = parseColorRgb(hueHex, [1, 0.5, 0.2]);
    state.lights.push({
      wx,
      wz,
      tx,
      tz,
      radius,
      r,
      g,
      b,
      intensity,
      revealed: false,
      destroyed: false,
      sourceType: 'hazard',
      hazardKind,
      hazardId: typeof item.id === 'string' || typeof item.id === 'number' ? item.id : undefined,
      hazardIndex: idx,
    });
  };

  const geoVents = map.geoVents || [];
  for (let i = 0; i < geoVents.length; i++) {
    addHazardLight(geoVents[i], i, 'heat', HAZARD_FAMILY_HUES.heat, 8.0, 0.62);
  }
  const cryoLeaks = extMap.cryoLeaks || [];
  for (let i = 0; i < cryoLeaks.length; i++) {
    addHazardLight(cryoLeaks[i], i, 'cryo', HAZARD_FAMILY_HUES.cryo, 7.5, 0.58);
  }
  const streetTransformers = extMap.streetTransformers || [];
  for (let i = 0; i < streetTransformers.length; i++) {
    addHazardLight(streetTransformers[i], i, 'emp', HAZARD_FAMILY_HUES.emp, 8.0, 0.62);
  }
  const seeps = map.seepNodes || map.seeps || [];
  for (let i = 0; i < seeps.length; i++) {
    addHazardLight(seeps[i], i, 'acid', HAZARD_FAMILY_HUES.acid, 7.0, 0.45);
  }

  // 5. Fog-gated static props (lamps, signs, glowing props, city buildings)
  const props = Array.isArray(map.props) ? map.props : [];
  for (let i = 0; i < props.length; i++) {
    const p = props[i] as PropInstanceLike | undefined;
    // Generated-dead props never light. A prop destroyed in play is still baked: the fog sync puts
    // it out only while its tile is visible, so a load does not reveal damage done in fog.
    if (!p || isDeadPropColorStyle(p.colorStyle)) continue;
    const pos = resolveFiniteWorldXZ(p);
    if (!pos) continue;
    const [wx, wz] = pos;

    const asBuilt: PropInstanceLike = p.state === 'destroyed' ? { ...p, state: undefined } : p;
    const ptSpec = resolveStaticPropPointLight(asBuilt);
    const cityGlow = resolvePropCityGlow(asBuilt);
    const isSign = SKYLINE_SIGN_PROP_TYPES.has(p.type);

    if (!ptSpec && !cityGlow && !isSign) continue;

    let r = 0.35;
    let g = 0.88;
    let b = 1.0;
    let radius = 7.0;
    let intensity = 0.42;

    if (ptSpec) {
      r = ptSpec.r;
      g = ptSpec.g;
      b = ptSpec.b;
      radius = clamp(ptSpec.rad * 0.72, 4.0, 14.0);
      intensity = clamp(ptSpec.intensity * 0.56, 0.12, 0.95);
    } else if (cityGlow) {
      r = cityGlow.r;
      g = cityGlow.g;
      b = cityGlow.b;
      radius = clamp(6.0 * (p.scale ?? 1.0), 4.5, 13.0);
      intensity = clamp(cityGlow.weight * 0.4, 0.12, 0.85);
    } else if (isSign) {
      r = 0.32;
      g = 0.9;
      b = 1.0;
      radius = 6.5;
      intensity = 0.36;
    }

    const [tx, tz] = toTile(wx, wz);
    state.lights.push({
      wx,
      wz,
      tx,
      tz,
      radius,
      r,
      g,
      b,
      intensity,
      revealed: false,
      destroyed: false,
      sourceType: 'prop',
      propIndex: i,
    });
  }

  // 6. Tunnels & edge portals
  const tunnels = map.tunnels || [];
  for (let i = 0; i < tunnels.length; i++) {
    const tun = tunnels[i] as Record<string, unknown> | null | undefined;
    if (!tun) continue;
    for (const [kx, kz] of [
      ['ax', 'az'],
      ['bx', 'bz'],
    ] as const) {
      const txVal = tun[kx];
      const tzVal = tun[kz];
      if (typeof txVal === 'number' && typeof tzVal === 'number') {
        const wx = (txVal + 0.5) * TILE_SIZE;
        const wz = (tzVal + 0.5) * TILE_SIZE;
        const [tx, tz] = toTile(wx, wz);
        state.lights.push({
          wx,
          wz,
          tx,
          tz,
          radius: 8.5,
          r: 1.0,
          g: 0.6,
          b: 0.2,
          intensity: 0.56,
          revealed: false,
          destroyed: false,
          sourceType: 'tunnel',
        });
      }
    }
  }

  const edgePortals = map.edgePortals || [];
  for (let i = 0; i < edgePortals.length; i++) {
    const ep = edgePortals[i] as Record<string, unknown> | null | undefined;
    if (!ep) continue;
    const wx = typeof ep.x === 'number' ? ep.x : typeof ep.tx === 'number' ? (ep.tx + 0.5) * TILE_SIZE : undefined;
    const wz = typeof ep.z === 'number' ? ep.z : typeof ep.tz === 'number' ? (ep.tz + 0.5) * TILE_SIZE : undefined;
    if (wx === undefined || wz === undefined || !Number.isFinite(wx) || !Number.isFinite(wz)) continue;
    const [tx, tz] = toTile(wx, wz);
    state.lights.push({
      wx,
      wz,
      tx,
      tz,
      radius: 9.5,
      r: 0.36,
      g: 0.88,
      b: 1.0,
      intensity: 0.62,
      revealed: false,
      destroyed: false,
      sourceType: 'portal',
    });
  }

  tonemapLightRect(state, 0, 0, texSize - 1, texSize - 1);
}

/**
 * Sample tile Fog of War state:
 *   0 = unexplored (shroud)
 *   1 = explored (memory)
 *   2 = visible (live vision)
 */
export function sampleTileFogState(
  sim: RenderSimulationLike | null | undefined,
  ignoreFog: boolean,
  tx: number,
  tz: number,
  mapSize: number
): 0 | 1 | 2 {
  if (ignoreFog || !sim) return 2;
  const fogObj = sim.fog || null;
  if (!fogObj && !sim.fogOfWar && !sim.playerFog) return 2;

  const fogMeta = fogObj && !Array.isArray(fogObj) && !ArrayBuffer.isView(fogObj) ? (fogObj as RenderFogLike) : null;
  const fogArr =
    fogMeta?.grid ||
    (fogObj && 'length' in fogObj ? (fogObj as ArrayLike<number>) : null) ||
    sim.fogOfWar ||
    sim.playerFog;

  const idx = tz * mapSize + tx;
  if (fogArr && idx >= 0 && idx < fogArr.length) {
    const v = fogArr[idx] ?? 0;
    return v >= 2 ? 2 : v >= 1 ? 1 : 0;
  }

  if (fogMeta?.texData && idx * 4 < fogMeta.texData.length) {
    const v = fogMeta.texData[idx * 4] ?? 0;
    return v >= 200 ? 2 : v >= 32 ? 1 : 0;
  }

  if (fogMeta) {
    const wx = (tx + 0.5) * TILE_SIZE;
    const wz = (tz + 0.5) * TILE_SIZE;
    if (typeof fogMeta.isWorldVisible === 'function' && fogMeta.isWorldVisible(wx, wz)) {
      return 2;
    }
    if (typeof fogMeta.isExplored === 'function' && fogMeta.isExplored(tx, tz)) {
      return 1;
    }
    if (typeof fogMeta.isWorldExplored === 'function' && fogMeta.isWorldExplored(wx, wz)) {
      return 1;
    }
    return 0;
  }

  return 2;
}

function isLightSourceDestroyed(
  light: BakedLightEntry,
  sim: RenderSimulationLike | null | undefined,
  staticProps: ReadonlyArray<PropInstanceLike> | undefined
): boolean {
  if (light.propIndex !== undefined && staticProps) {
    const p = staticProps[light.propIndex];
    if (!p || p.state === 'destroyed' || isDeadPropColorStyle(p.colorStyle)) {
      return true;
    }
  }
  if (light.hazardKind === 'cryo') {
    const cryoLeaks = (sim?.hazards as { cryoLeaks?: Array<{ id?: unknown; sealed?: boolean }> } | undefined)
      ?.cryoLeaks;
    if (Array.isArray(cryoLeaks)) {
      const match =
        light.hazardId !== undefined
          ? cryoLeaks.find((c) => c?.id === light.hazardId)
          : light.hazardIndex !== undefined
            ? cryoLeaks[light.hazardIndex]
            : undefined;
      if (match?.sealed) return true;
    }
  }
  if (light.hazardKind === 'emp') {
    const transformers = (
      sim?.hazards as { streetTransformers?: Array<{ id?: unknown; destroyed?: boolean }> } | undefined
    )?.streetTransformers;
    if (Array.isArray(transformers)) {
      const match =
        light.hazardId !== undefined
          ? transformers.find((t) => t?.id === light.hazardId)
          : light.hazardIndex !== undefined
            ? transformers[light.hazardIndex]
            : undefined;
      if (match?.destroyed) return true;
    }
  }
  return false;
}

/** Cheap signature of the hazard states that put lights out (sealed leaks, destroyed transformers). */
export function computeHazardLightSignature(sim: RenderSimulationLike | null | undefined): number {
  const hz = sim?.hazards as
    | {
        cryoLeaks?: Array<{ sealed?: boolean } | null>;
        streetTransformers?: Array<{ destroyed?: boolean } | null>;
      }
    | undefined;
  let sig = 0;
  const leaks = hz?.cryoLeaks;
  if (Array.isArray(leaks)) {
    for (let i = 0; i < leaks.length; i++) {
      if (leaks[i]?.sealed) sig = (sig * 31 + i + 1) | 0;
    }
  }
  const xf = hz?.streetTransformers;
  if (Array.isArray(xf)) {
    for (let i = 0; i < xf.length; i++) {
      if (xf[i]?.destroyed) sig = (sig * 37 + i + 7919) | 0;
    }
  }
  return sig;
}

/**
 * Incrementally reveal explored scene/hazard/prop lights and extinguish destroyed
 * lights ONLY while their tile is currently visible in `fogGrid`.
 */
export function syncGroundLightFogAndDestruction(
  state: GroundLayersState,
  sim: RenderSimulationLike | null | undefined,
  ignoreFog: boolean,
  staticProps?: ReadonlyArray<PropInstanceLike>
): GroundLightSyncResult {
  const lights = state.lights;
  if (lights.length === 0) {
    if (state.needsFullLightUpload) {
      state.needsFullLightUpload = false;
      return {
        updated: true,
        revealedCount: 0,
        extinguishedCount: 0,
        dirtyRect: { x0: 0, z0: 0, x1: state.size - 1, z1: state.size - 1 },
      };
    }
    return { updated: false, revealedCount: 0, extinguishedCount: 0, dirtyRect: null };
  }

  // The fog-gated loop only runs when its inputs change: the fog, the props, the hazard
  // states or the fog override. Otherwise the per-frame cost is the texture read alone.
  const fogRef = sim?.fog ?? sim?.fogOfWar ?? sim?.playerFog ?? null;
  const fogMeta = fogRef && !Array.isArray(fogRef) && !ArrayBuffer.isView(fogRef) ? (fogRef as RenderFogLike) : null;
  const fogVersion = fogMeta?.version ?? -1;
  const propsVersion = sim?.propsVersion ?? -1;
  const hazardSig = computeHazardLightSignature(sim);
  if (
    !state.needsFullLightUpload &&
    fogRef === state.lastFogRef &&
    fogVersion === state.lastFogVersion &&
    fogVersion !== -1 &&
    propsVersion === state.lastPropsVersion &&
    hazardSig === state.lastHazardSig &&
    ignoreFog === state.lastIgnoreFog
  ) {
    return { updated: false, revealedCount: 0, extinguishedCount: 0, dirtyRect: null };
  }
  state.lastFogRef = fogRef;
  state.lastFogVersion = fogVersion;
  state.lastPropsVersion = propsVersion;
  state.lastHazardSig = hazardSig;
  state.lastIgnoreFog = ignoreFog;

  const mapTiles = state.mapTiles;
  const propsList = staticProps || sim?.map?.props;
  let dirtyRect: GroundDirtyRect | null = state.needsFullLightUpload
    ? { x0: 0, z0: 0, x1: state.size - 1, z1: state.size - 1 }
    : null;
  let revealedCount = 0;
  let extinguishedCount = 0;

  for (let i = 0; i < lights.length; i++) {
    const light = lights[i];
    if (light.destroyed) continue;

    const fogState = sampleTileFogState(sim, ignoreFog, light.tx, light.tz, mapTiles);

    // Reveal when tile becomes explored (1) or visible (2)
    if (!light.revealed && fogState >= 1) {
      // If it was already destroyed while currently visible, skip baking it in at all
      if (fogState >= 2 && isLightSourceDestroyed(light, sim, propsList)) {
        light.revealed = true;
        light.destroyed = true;
        continue;
      }
      light.revealed = true;
      const r = applyLightSplat(
        state.lightAccum,
        state.size,
        state.worldSize,
        light.wx,
        light.wz,
        light.radius,
        light.r,
        light.g,
        light.b,
        light.intensity,
        1
      );
      if (r) {
        dirtyRect = mergeDirtyRect(dirtyRect, r.x0, r.z0, r.x1, r.z1);
        revealedCount++;
      }
      continue;
    }

    // Update texels for destroyed lights ONLY while visible (fogState >= 2)
    if (light.revealed && fogState >= 2 && isLightSourceDestroyed(light, sim, propsList)) {
      light.destroyed = true;
      const r = applyLightSplat(
        state.lightAccum,
        state.size,
        state.worldSize,
        light.wx,
        light.wz,
        light.radius,
        light.r,
        light.g,
        light.b,
        light.intensity,
        -1
      );
      if (r) {
        dirtyRect = mergeDirtyRect(dirtyRect, r.x0, r.z0, r.x1, r.z1);
        extinguishedCount++;
      }
    }
  }

  const hadFullUpload = state.needsFullLightUpload;
  state.needsFullLightUpload = false;

  if (!dirtyRect && !hadFullUpload) {
    return { updated: false, revealedCount: 0, extinguishedCount: 0, dirtyRect: null };
  }

  if (dirtyRect) {
    tonemapLightRect(state, dirtyRect.x0, dirtyRect.z0, dirtyRect.x1, dirtyRect.z1);
  }

  return {
    updated: true,
    revealedCount,
    extinguishedCount,
    dirtyRect,
  };
}

function chooseDecalRadiusCode(radiusWorld: number): number {
  if (radiusWorld <= 4.35) return 0; // 3.5u
  if (radiusWorld <= 6.3) return 1; // 5.2u
  if (radiusWorld <= 8.95) return 2; // 7.4u
  return 3; // 10.5u
}

function hazardKindToHueId(kind: string | undefined): number {
  switch (kind) {
    case 'acid':
      return DECAL_HUE_ID.ACID;
    case 'cryo':
      return DECAL_HUE_ID.CRYO;
    case 'heat':
      return DECAL_HUE_ID.HEAT;
    case 'emp':
      return DECAL_HUE_ID.EMP;
    default:
      return DECAL_HUE_ID.AMBER;
  }
}

function stampGroundDecal(
  decalPixels: Uint8Array,
  texSize: number,
  worldSize: number,
  wx: number,
  wz: number,
  radiusCode: number,
  decalId: number,
  hueId: number,
  yawRad: number,
  stainOverlay: number,
  wetPad: boolean,
  onlyIfEmpty = false
): void {
  if (!Number.isFinite(wx) || !Number.isFinite(wz)) return;
  const radiusWorld = DECAL_RADIUS_TABLE[clamp(radiusCode, 0, 3)];
  const scale = texSize / Math.max(1, worldSize);
  const invScale = worldSize / texSize;

  const x0 = clamp(Math.floor((wx - radiusWorld) * scale), 0, texSize - 1);
  const x1 = clamp(Math.ceil((wx + radiusWorld) * scale), 0, texSize - 1);
  const z0 = clamp(Math.floor((wz - radiusWorld) * scale), 0, texSize - 1);
  const z1 = clamp(Math.ceil((wz + radiusWorld) * scale), 0, texSize - 1);
  const rSq = radiusWorld * radiusWorld;

  for (let pz = z0; pz <= z1; pz++) {
    const texWorldZ = (pz + 0.5) * invScale;
    const dz = texWorldZ - wz;
    const rowOff = pz * texSize;
    for (let px = x0; px <= x1; px++) {
      const texWorldX = (px + 0.5) * invScale;
      const dx = texWorldX - wx;
      if (dx * dx + dz * dz > rSq) continue;

      const o = (rowOff + px) * 4;
      const prevR = decalPixels[o];
      const prevA = decalPixels[o + 3];
      const prevDecalId = prevR & 0x0f;
      const prevWet = (prevA & 0x80) !== 0;
      const prevStain = (prevA >> 5) & 0x03;

      if (onlyIfEmpty && prevDecalId !== 0) {
        if (wetPad && !prevWet) {
          decalPixels[o + 3] = prevA | 0x80;
        }
        continue;
      }

      const finalWet = wetPad || prevWet;
      const finalStain = stainOverlay > 0 ? stainOverlay : prevStain;
      const finalId = decalId > 0 ? decalId : prevDecalId;
      if (finalId === 0 && !finalWet && finalStain === 0) continue;

      const [rByte, gByte, bByte, aByte] = packDecalTexel(
        finalId,
        decalId > 0 ? hueId : (prevR >> 4) & 0x07,
        decalId > 0 ? yawRad : 0,
        decalId > 0 ? radiusCode : (prevA >> 3) & 0x03,
        dx,
        dz,
        finalStain,
        finalWet
      );
      decalPixels[o] = rByte;
      decalPixels[o + 1] = gByte;
      decalPixels[o + 2] = bByte;
      decalPixels[o + 3] = aByte;
    }
  }
}

function stampWetPadBox(
  decalPixels: Uint8Array,
  texSize: number,
  worldSize: number,
  wx: number,
  wz: number,
  halfExtentWorld: number
): void {
  const scale = texSize / Math.max(1, worldSize);
  const x0 = clamp(Math.floor((wx - halfExtentWorld) * scale), 0, texSize - 1);
  const x1 = clamp(Math.ceil((wx + halfExtentWorld) * scale), 0, texSize - 1);
  const z0 = clamp(Math.floor((wz - halfExtentWorld) * scale), 0, texSize - 1);
  const z1 = clamp(Math.ceil((wz + halfExtentWorld) * scale), 0, texSize - 1);
  for (let pz = z0; pz <= z1; pz++) {
    const rowOff = pz * texSize;
    for (let px = x0; px <= x1; px++) {
      const o = (rowOff + px) * 4;
      decalPixels[o + 3] = decalPixels[o + 3] | 0x80;
    }
  }
}

/**
 * Bake the 384x384 map-space ground decal layer once per map load (read-only on
 * walkGrid and buildGrid): parking bays, helipads, hazard warning chevron rings
 * in hazard family hues, scorch/oil/acid outfall stains, scene pad wet-reflect
 * hooks, and visible track link tinting.
 */
/**
 * Side of the bend at B for a road running A -> B -> C, in world X/Z (+X east, +Z south, so the right
 * of a heading (dx, dz) is (-dz, dx)). 'straight' when the turn is gentler than acos(0.85) or a leg
 * is too short to tell.
 */
export function classifyRoadBend(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  cx: number,
  cz: number
): 'left' | 'right' | 'straight' {
  const dx = bx - ax;
  const dz = bz - az;
  const nx = cx - bx;
  const nz = cz - bz;
  const dLen = Math.hypot(dx, dz);
  const nLen = Math.hypot(nx, nz);
  if (dLen <= 0 || nLen <= 2) return 'straight';
  if ((dx * nx + dz * nz) / (dLen * nLen) >= 0.85) return 'straight';
  return dx * nz - dz * nx > 0 ? 'right' : 'left';
}

export function bakeGroundDecalMap(state: GroundLayersState, map: RenderMapLike | null | undefined): void {
  const { texSize, mapTiles, worldSize } = initBakeGridMetrics(state, map);
  state.decalPixels.fill(0);
  state.coverDecals = [];
  state.needsFullDecalUpload = true;

  if (!map) return;

  const extMap = map as ExtendedRenderMap;
  const pixels = state.decalPixels;
  const links = extMap.worldGraph?.links;

  // 1. Track link ballast/rail tinting (underneath pads & hazard markings)
  forEachLinkPathSegments(
    extMap,
    (link) => link.cls === 'track',
    (_link, ax, az, next) => {
      if (!next) {
        stampGroundDecal(
          pixels,
          texSize,
          worldSize,
          ax,
          az,
          0,
          DECAL_ID.TRACK_BALLAST,
          DECAL_HUE_ID.TRACK,
          0,
          DECAL_STAIN_OVERLAY.NONE,
          false,
          true
        );
        return;
      }
      const bx = (next[0] + 0.5) * TILE_SIZE;
      const bz = (next[1] + 0.5) * TILE_SIZE;
      const yaw = Math.atan2(bx - ax, bz - az);
      const dist = Math.hypot(bx - ax, bz - az);
      const steps = Math.max(1, Math.ceil(dist / 3.0));
      for (let s = 0; s < steps; s++) {
        const t = s / steps;
        stampGroundDecal(
          pixels,
          texSize,
          worldSize,
          ax + (bx - ax) * t,
          az + (bz - az) * t,
          0,
          DECAL_ID.TRACK_BALLAST,
          DECAL_HUE_ID.TRACK,
          yaw,
          DECAL_STAIN_OVERLAY.NONE,
          false,
          true
        );
      }
    }
  );

  // 2. Acid outfall staining fading outward from seepNodes / seeps
  const seeps = map.seepNodes || map.seeps || [];
  for (let i = 0; i < seeps.length; i++) {
    const s = seeps[i];
    const pos = s ? resolveFiniteWorldXZ(s) : null;
    if (!pos) continue;
    stampGroundDecal(
      pixels,
      texSize,
      worldSize,
      pos[0],
      pos[1],
      3,
      DECAL_ID.ACID_STAIN,
      DECAL_HUE_ID.ACID,
      0,
      DECAL_STAIN_OVERLAY.ACID,
      false,
      false
    );
  }

  // 3. Scene sites: concrete/asphalt pad wet-reflect hooks, markings & stains
  forEachSceneSiteKit(extMap, false, (site, kit) => {
    const wx = site.x ?? ((site.tx ?? 0) + 0.5) * TILE_SIZE;
    const wz = site.z ?? ((site.tz ?? 0) + 0.5) * TILE_SIZE;
    const yaw = site.yaw ?? 0;

    const padRadius = kit?.ground?.padRadius ?? 0;
    // The composer decides which pads are wet (`wetApron`, off when a kit sets wetReflect: false).
    // This decal bit is the only wet-apron mechanism; the terrain shader turns it into the reflect mask.
    const hasWetApron = site.wetApron === true;

    if (hasWetApron) {
      const apronHalf = Math.max(1.5, (padRadius > 0 ? padRadius + 0.5 : 2.0) * TILE_SIZE);
      stampWetPadBox(pixels, texSize, worldSize, wx, wz, apronHalf);
    }

    let stainOverlay: number = DECAL_STAIN_OVERLAY.NONE;
    const stainKind = kit?.ground?.stain;
    if (stainKind === 'oil') stainOverlay = DECAL_STAIN_OVERLAY.OIL;
    else if (stainKind === 'scorch') stainOverlay = DECAL_STAIN_OVERLAY.SCORCH;
    else if (stainKind === 'acid') stainOverlay = DECAL_STAIN_OVERLAY.ACID;
    else if (site.state === 'ruined' || site.kitId === 'crashed_ship' || site.kitId === 'convoy_wreckage') {
      stainOverlay = DECAL_STAIN_OVERLAY.SCORCH;
    }

    let decalId: number = DECAL_ID.NONE;
    let hueId: number = DECAL_HUE_ID.DEFAULT;
    let radiusCode = padRadius >= 2 ? 2 : 1;

    const markings = kit?.ground?.markings ?? 'none';
    if (markings === 'lanes') {
      decalId = DECAL_ID.PARKING_BAY;
      hueId = DECAL_HUE_ID.DEFAULT;
    } else if (markings === 'helipad') {
      decalId = DECAL_ID.HELIPAD_H;
      hueId = DECAL_HUE_ID.AMBER;
    } else if (markings === 'depot') {
      decalId = DECAL_ID.DEPOT_BAYS;
      hueId = DECAL_HUE_ID.AMBER;
    } else if (markings === 'quarantine') {
      decalId = DECAL_ID.QUARANTINE_STRIPES;
      hueId = site.hazardKind ? hazardKindToHueId(site.hazardKind) : DECAL_HUE_ID.HEAT;
    } else if (markings === 'hazard') {
      decalId = DECAL_ID.HAZARD_CHEVRON_RING;
      hueId = site.hazardKind ? hazardKindToHueId(site.hazardKind) : DECAL_HUE_ID.AMBER;
    } else if (site.hazardKind && site.hazardKind !== 'stealth' && site.hazardKind !== 'choke') {
      decalId = DECAL_ID.HAZARD_CHEVRON_RING;
      hueId = hazardKindToHueId(site.hazardKind);
    }

    if (decalId === DECAL_ID.NONE && stainOverlay !== DECAL_STAIN_OVERLAY.NONE) {
      decalId =
        stainOverlay === DECAL_STAIN_OVERLAY.OIL
          ? DECAL_ID.OIL_STAIN
          : stainOverlay === DECAL_STAIN_OVERLAY.SCORCH
            ? DECAL_ID.SCORCH_MARK
            : DECAL_ID.ACID_STAIN;
      hueId = stainOverlay === DECAL_STAIN_OVERLAY.ACID ? DECAL_HUE_ID.ACID : DECAL_HUE_ID.DEFAULT;
      radiusCode = 2;
    }

    if (decalId !== DECAL_ID.NONE || stainOverlay !== DECAL_STAIN_OVERLAY.NONE) {
      stampGroundDecal(
        pixels,
        texSize,
        worldSize,
        wx,
        wz,
        radiusCode,
        decalId,
        hueId,
        yaw,
        stainOverlay,
        hasWetApron,
        false
      );
    }
  });

  // 4. Explicit map hazard anchors. The hue selects the material channel.
  const stampHazardTrace = (
    items: Array<Record<string, unknown>> | undefined,
    hueId: number,
    stain: number,
    wetPad: boolean,
    radiusWorld: number
  ): void => {
    if (!Array.isArray(items)) return;
    const radCode = chooseDecalRadiusCode(radiusWorld);
    for (let i = 0; i < items.length; i++) {
      const h = items[i];
      const pos = h ? resolveFiniteWorldXZ(h) : null;
      if (!pos) continue;
      stampGroundDecal(
        pixels,
        texSize,
        worldSize,
        pos[0],
        pos[1],
        radCode,
        DECAL_ID.HAZARD_CHEVRON_RING,
        hueId,
        typeof h.yaw === 'number' ? h.yaw : i * (hueId === DECAL_HUE_ID.EMP ? 1.57 : 1.1),
        stain,
        wetPad,
        false
      );
    }
  };

  stampHazardTrace(map.geoVents, DECAL_HUE_ID.HEAT, DECAL_STAIN_OVERLAY.SCORCH, false, 6.2);
  stampHazardTrace(extMap.cryoLeaks, DECAL_HUE_ID.CRYO, DECAL_STAIN_OVERLAY.NONE, true, 5.8);
  stampHazardTrace(extMap.streetTransformers, DECAL_HUE_ID.EMP, DECAL_STAIN_OVERLAY.NONE, true, 5.4);

  // 5. Ground-tier road paint decals (#95, reserved IDs 10..15, zero quads, crisp non-blooming paint)
  // Words (STOP, SLOW, XING, EXIT) turn to read upright from the camera; arrows keep the traffic direction.
  const painted: number[] = [];
  let advisory = false;
  let stops = 0;
  const stampRoadPaint = (wx: number, wz: number, decalId: number, hueId: number, yaw: number): boolean => {
    // A world-graph link may run through a spawn apron, beach, or rail yard.
    // Keep wayfinding on drivable asphalt. Portals have a fixed authored anchor.
    if (decalId !== DECAL_ID.ROAD_TEXT_EXIT) {
      const tile = Math.floor(wz / TILE_SIZE) * mapTiles + Math.floor(wx / TILE_SIZE);
      if (map.biomes && map.biomes[tile] !== 2) return false;
      if (decalId === DECAL_ID.ROAD_TEXT_STOP && stops >= 3) return false;
      for (let j = 0; j < painted.length; j += 2) {
        if ((painted[j] - wx) ** 2 + (painted[j + 1] - wz) ** 2 < 16 * 16) return false;
      }
      const center = (Math.floor((wz * texSize) / worldSize) * texSize + Math.floor((wx * texSize) / worldSize)) * 4;
      if (pixels[center] & 15) return false;
    }
    painted.push(wx, wz);
    if (decalId === DECAL_ID.ROAD_TEXT_STOP) stops++;
    const isWord = decalId >= DECAL_ID.ROAD_TEXT_STOP && decalId <= DECAL_ID.ROAD_TEXT_EXIT;
    const paintYaw = isWord ? readableRoadWordYaw(yaw) : yaw;
    stampGroundDecal(
      pixels,
      texSize,
      worldSize,
      wx,
      wz,
      0,
      decalId,
      hueId,
      paintYaw,
      DECAL_STAIN_OVERLAY.NONE,
      false,
      true
    );
    return true;
  };

  if (Array.isArray(extMap.edgePortals)) {
    for (let i = 0; i < extMap.edgePortals.length; i++) {
      const ep = extMap.edgePortals[i];
      if (!ep) continue;
      const wx = typeof ep.x === 'number' ? ep.x : typeof ep.tx === 'number' ? (ep.tx + 0.5) * TILE_SIZE : undefined;
      const wz = typeof ep.z === 'number' ? ep.z : typeof ep.tz === 'number' ? (ep.tz + 0.5) * TILE_SIZE : undefined;
      if (wx === undefined || wz === undefined) continue;
      // A portal's yaw points into the map. EXIT is painted on the road inside the portal, facing out
      // of the map; stampRoadPaint then turns it to read upright from the camera.
      const yaw = ep.yaw ?? 0;
      const fx = Math.sin(yaw);
      const fz = Math.cos(yaw);
      stampRoadPaint(wx + fx * 6, wz + fz * 6, DECAL_ID.ROAD_TEXT_EXIT, DECAL_HUE_ID.AMBER, yaw + Math.PI);
    }
  }

  for (const cr of [...(extMap.bridges || []), ...(extMap.viaducts || [])]) {
    if (!cr) continue;
    const wx = typeof cr.x === 'number' ? cr.x : typeof cr.tx === 'number' ? (cr.tx + 0.5) * TILE_SIZE : undefined;
    const wz = typeof cr.z === 'number' ? cr.z : typeof cr.tz === 'number' ? (cr.tz + 0.5) * TILE_SIZE : undefined;
    if (wx === undefined || wz === undefined) continue;
    const yaw = cr.yaw ?? 0;
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    stampRoadPaint(wx - fx * 8, wz - fz * 8, DECAL_ID.ROAD_TEXT_XING, DECAL_HUE_ID.AMBER, yaw);
  }
  if (Array.isArray(extMap.tunnels)) {
    for (let i = 0; i < extMap.tunnels.length; i++) {
      const tun = extMap.tunnels[i];
      if (!tun || typeof tun.ax !== 'number' || typeof tun.az !== 'number') continue;
      const yaw = tun.yaw ?? 0;
      const fx = Math.sin(yaw);
      const fz = Math.cos(yaw);
      stampRoadPaint(
        (tun.ax + 0.5) * TILE_SIZE - fx * 6,
        (tun.az + 0.5) * TILE_SIZE - fz * 6,
        DECAL_ID.ROAD_TEXT_XING,
        DECAL_HUE_ID.AMBER,
        yaw
      );
    }
  }

  if (Array.isArray(links)) {
    for (let i = 0; i < links.length; i++) {
      const link = links[i];
      if (
        !link ||
        (link.cls !== 'highway' && link.cls !== 'arterial') ||
        !Array.isArray(link.path) ||
        link.path.length < 2
      ) {
        continue;
      }
      if (link.state === 'severed') {
        const midPt = link.path[Math.floor(link.path.length / 2)];
        const prevPt = link.path[Math.max(0, Math.floor(link.path.length / 2) - 1)];
        if (midPt && prevPt) {
          const yaw = Math.atan2(midPt[0] - prevPt[0], midPt[1] - prevPt[1]);
          stampRoadPaint(
            (midPt[0] + 0.5) * TILE_SIZE,
            (midPt[1] + 0.5) * TILE_SIZE,
            DECAL_ID.ROAD_TEXT_STOP,
            DECAL_HUE_ID.AMBER,
            yaw
          );
        }
        continue;
      }

      // Carry spacing across segments so a detailed polyline is no more
      // heavily painted than a long straight road.
      let next = 11 + ((i * 13) % 12);
      for (let p = 0; p + 1 < link.path.length; p++) {
        const a = link.path[p],
          b = link.path[p + 1],
          c = link.path[p + 2];
        if (!a || !b) continue;
        const ax = (a[0] + 0.5) * TILE_SIZE,
          az = (a[1] + 0.5) * TILE_SIZE;
        const dx = (b[0] - a[0]) * TILE_SIZE,
          dz = (b[1] - a[1]) * TILE_SIZE;
        const len = Math.hypot(dx, dz);
        if (!len) continue;
        const yaw = Math.atan2(dx, dz);
        const mark = (d: number, id: number, hue: number) =>
          stampRoadPaint(ax + (dx * d) / len, az + (dz * d) / len, id, hue, yaw);
        const bend = c
          ? classifyRoadBend(
              a[0] * TILE_SIZE,
              a[1] * TILE_SIZE,
              b[0] * TILE_SIZE,
              b[1] * TILE_SIZE,
              c[0] * TILE_SIZE,
              c[1] * TILE_SIZE
            )
          : 'straight';
        if (len >= 22 && bend !== 'straight') {
          // Straight slot 7 mirrors the right-hand arrow.
          if (bend === 'right') mark(len - 7, DECAL_ID.ROAD_ARROW_TURN, 0);
          else mark(len - 7, DECAL_ID.ROAD_ARROW_STRAIGHT, 7);
        }
        if (!advisory && link.cls === 'highway' && len >= 30) {
          advisory = mark(len - 16, DECAL_ID.ROAD_TEXT_SLOW, DECAL_HUE_ID.AMBER);
        }
        if (!c && link.cls === 'arterial' && len > 18) mark(len - 6, DECAL_ID.ROAD_TEXT_STOP, 0);
        for (; next < len; next += 29 + (i % 10)) {
          if (next < 4 || next > len - 4) continue;
          const pattern = Math.abs(Math.floor(ax * 13 + az * 7 + next * 17 + i * 31)) % 9;
          mark(next, DECAL_ID.ROAD_ARROW_STRAIGHT, pattern > 6 ? 0 : pattern);
        }
        next -= len;
      }
    }
  }

  // 6. Queue static Cover Field perimeter outlines (#112) as FoW- & sceneRules-gated decals
  const scale = texSize / Math.max(1, worldSize);
  const coverSource = Array.isArray(extMap.coverFields) && extMap.coverFields.length > 0 ? extMap.coverFields : null;
  if (coverSource) {
    for (let i = 0; i < coverSource.length; i++) {
      const cf = coverSource[i];
      if (!cf) continue;
      const wx = typeof cf.x === 'number' ? cf.x : typeof cf.tx === 'number' ? (cf.tx + 0.5) * TILE_SIZE : undefined;
      const wz = typeof cf.z === 'number' ? cf.z : typeof cf.tz === 'number' ? (cf.tz + 0.5) * TILE_SIZE : undefined;
      if (wx === undefined || wz === undefined || !Number.isFinite(wx) || !Number.isFinite(wz)) continue;
      const radius = typeof cf.radius === 'number' && cf.radius > 0 ? cf.radius : 6.5;
      const radiusCode = chooseDecalRadiusCode(radius);
      const decRad = DECAL_RADIUS_TABLE[clamp(radiusCode, 0, 3)];
      const tx =
        typeof cf.tx === 'number'
          ? clamp(Math.floor(cf.tx), 0, mapTiles - 1)
          : clamp(Math.floor(wx / TILE_SIZE), 0, mapTiles - 1);
      const tz =
        typeof cf.tz === 'number'
          ? clamp(Math.floor(cf.tz), 0, mapTiles - 1)
          : clamp(Math.floor(wz / TILE_SIZE), 0, mapTiles - 1);
      const x0 = clamp(Math.floor((wx - decRad) * scale), 0, texSize - 1);
      const x1 = clamp(Math.ceil((wx + decRad) * scale), 0, texSize - 1);
      const z0 = clamp(Math.floor((wz - decRad) * scale), 0, texSize - 1);
      const z1 = clamp(Math.ceil((wz + decRad) * scale), 0, texSize - 1);
      state.coverDecals.push({
        wx,
        wz,
        tx,
        tz,
        radius,
        radiusCode,
        revealed: false,
        x0,
        z0,
        x1,
        z1,
        backupTexels: null,
      });
    }
  }
}

/**
 * Incrementally reveal/hide Cover Field ground perimeter outlines in `decalPixels`
 * ONLY when their tile is explored (`fogGrid != 0`) AND `sim.mutators?.sceneRules !== false`.
 * Only texels on the ring band are written, and only empty ground or stain decals there (keeping
 * their stain overlay and wet-apron bits); the rest of the disc and every other decal stay as baked.
 */
export function syncGroundDecalFogAndRules(
  state: GroundLayersState,
  sim: RenderSimulationLike | null | undefined,
  ignoreFog: boolean
): GroundDecalSyncResult {
  const entries = state.coverDecals;
  if (!entries || entries.length === 0) {
    if (state.needsFullDecalUpload) {
      state.needsFullDecalUpload = false;
      return {
        updated: true,
        revealedCount: 0,
        hiddenCount: 0,
        dirtyRect: { x0: 0, z0: 0, x1: state.size - 1, z1: state.size - 1 },
      };
    }
    return { updated: false, revealedCount: 0, hiddenCount: 0, dirtyRect: null };
  }

  const sceneRulesOn = sim?.mutators?.sceneRules !== false;
  const fogRef = sim?.fog ?? sim?.fogOfWar ?? sim?.playerFog ?? null;
  const fogMeta = fogRef && !Array.isArray(fogRef) && !ArrayBuffer.isView(fogRef) ? (fogRef as RenderFogLike) : null;
  const fogVersion = fogMeta?.version ?? -1;
  const mapTiles = state.mapTiles;
  let decalTileSig = entries.length;
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    decalTileSig =
      (decalTileSig * 31 + (sceneRulesOn && sampleTileFogState(sim, ignoreFog, e.tx, e.tz, mapTiles) >= 1 ? 1 : 0)) | 0;
  }
  if (
    !state.needsFullDecalUpload &&
    fogRef === state.lastDecalFogRef &&
    fogVersion === state.lastDecalFogVersion &&
    fogVersion !== -1 &&
    ignoreFog === state.lastDecalIgnoreFog &&
    sceneRulesOn === state.lastDecalSceneRules &&
    decalTileSig === state.lastDecalTileSig
  ) {
    return { updated: false, revealedCount: 0, hiddenCount: 0, dirtyRect: null };
  }
  state.lastDecalFogRef = fogRef;
  state.lastDecalFogVersion = fogVersion;
  state.lastDecalIgnoreFog = ignoreFog;
  state.lastDecalSceneRules = sceneRulesOn;
  state.lastDecalTileSig = decalTileSig;

  const texSize = state.size;
  const worldSize = Math.max(1, state.worldSize);
  const invScale = worldSize / texSize;
  const pixels = state.decalPixels;

  let dirtyRect: GroundDirtyRect | null = state.needsFullDecalUpload
    ? { x0: 0, z0: 0, x1: texSize - 1, z1: texSize - 1 }
    : null;
  let revealedCount = 0;
  let hiddenCount = 0;
  let changed = state.needsFullDecalUpload;
  state.needsFullDecalUpload = false;

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    const shouldReveal = sceneRulesOn && sampleTileFogState(sim, ignoreFog, entry.tx, entry.tz, mapTiles) >= 1;
    if (shouldReveal === entry.revealed) continue;

    const rw = entry.x1 - entry.x0 + 1;
    const rh = entry.z1 - entry.z0 + 1;
    if (rw <= 0 || rh <= 0) continue;

    if (shouldReveal) {
      if (!entry.backupTexels) {
        entry.backupTexels = new Uint8Array(rw * rh * 4);
      }
      const backup = entry.backupTexels;
      const radiusWorld = DECAL_RADIUS_TABLE[clamp(entry.radiusCode, 0, 3)];
      const rSq = radiusWorld * radiusWorld;
      const innerWorld = Math.max(0, radiusWorld * COVER_RING_INNER_NORM - invScale);
      const innerSq = innerWorld * innerWorld;

      for (let pz = entry.z0; pz <= entry.z1; pz++) {
        const texWorldZ = (pz + 0.5) * invScale;
        const dz = texWorldZ - entry.wz;
        const rowOff = pz * texSize;
        const bRow = (pz - entry.z0) * rw;
        for (let px = entry.x0; px <= entry.x1; px++) {
          const o = (rowOff + px) * 4;
          const bo = (bRow + (px - entry.x0)) * 4;
          copyRgba4(backup, bo, pixels, o);

          const texWorldX = (px + 0.5) * invScale;
          const dx = texWorldX - entry.wx;
          const d2 = dx * dx + dz * dz;
          // Only the ring band; the rest of the disc stays as baked
          if (d2 > rSq || d2 < innerSq) continue;

          const prevR = pixels[o];
          const prevA = pixels[o + 3];
          const prevDecalId = prevR & 0x0f;
          // Keep road paint (10..15), hazard traces (3) and pad markings (1, 2, 7, 8, 9). Ruin kits stain
          // their whole disc, so on the band a stain decal (4..6) gives way to the ring and keeps its
          // overlay bits; off the band nothing is touched.
          if (prevDecalId !== DECAL_ID.NONE && !(prevDecalId >= 4 && prevDecalId <= 6)) continue;

          const prevWet = (prevA & 0x80) !== 0;
          const prevStain = (prevA >> 5) & 0x03;
          const [rByte, gByte, bByte, aByte] = packDecalTexel(
            DECAL_ID.NONE,
            DECAL_HUE_ID.CYAN,
            0,
            entry.radiusCode,
            dx,
            dz,
            prevStain,
            prevWet
          );
          pixels[o] = rByte;
          pixels[o + 1] = gByte;
          pixels[o + 2] = bByte;
          pixels[o + 3] = aByte;
        }
      }
      entry.revealed = true;
      revealedCount++;
    } else {
      const backup = entry.backupTexels;
      if (backup) {
        for (let pz = entry.z0; pz <= entry.z1; pz++) {
          const rowOff = pz * texSize;
          const bRow = (pz - entry.z0) * rw;
          for (let px = entry.x0; px <= entry.x1; px++) {
            copyRgba4(pixels, (rowOff + px) * 4, backup, (bRow + (px - entry.x0)) * 4);
          }
        }
      }
      entry.revealed = false;
      hiddenCount++;
    }

    dirtyRect = mergeDirtyRect(dirtyRect, entry.x0, entry.z0, entry.x1, entry.z1);
    changed = true;
  }

  return {
    updated: changed,
    revealedCount,
    hiddenCount,
    dirtyRect,
  };
}

/**
 * Resolve the base theme sky haze RGB in [0..1] from `map.mapTheme.sky.haze`,
 * falling back cleanly by preset id, archetype theme, or dominant map biome.
 */
export function resolveBaseThemeHazeRgb(map: RenderMapLike | null | undefined): [number, number, number] {
  const m = map as
    | (RenderMapLike & {
        id?: string;
        theme?: string;
        mapTheme?: { sky?: { haze?: string } };
      })
    | null
    | undefined;

  const explicitHex = m?.mapTheme?.sky?.haze;
  if (typeof explicitHex === 'string' && explicitHex.trim().length > 0) {
    return parseColorRgb(explicitHex, PALETTE.haze);
  }

  if (m?.id && PRESET_MAP_THEMES[m.id]?.sky?.haze) {
    return parseColorRgb(PRESET_MAP_THEMES[m.id]!.sky.haze, PALETTE.haze);
  }

  if (isSolarpunkMap(m)) {
    return [
      SOLARPUNK_TERRAIN_PALETTE.dayHaze[0],
      SOLARPUNK_TERRAIN_PALETTE.dayHaze[1],
      SOLARPUNK_TERRAIN_PALETTE.dayHaze[2],
    ];
  }

  const themeKey = typeof m?.theme === 'string' ? m.theme.toLowerCase() : '';
  if (themeKey) {
    if (ARCHETYPE_THEMES[themeKey]?.sky?.haze) {
      return parseColorRgb(ARCHETYPE_THEMES[themeKey]!.sky.haze, PALETTE.haze);
    }
    if (themeKey.includes('marsh') || themeKey.includes('toxic') || themeKey.includes('acid')) {
      return parseColorRgb(ARCHETYPE_THEMES.acid_marsh.sky.haze, PALETTE.haze);
    }
    if (themeKey.includes('city') || themeKey.includes('cyber') || themeKey.includes('metro')) {
      return parseColorRgb(ARCHETYPE_THEMES.megacity.sky.haze, PALETTE.haze);
    }
    if (themeKey.includes('volcan') || themeKey.includes('caldera') || themeKey.includes('cinder')) {
      return parseColorRgb(ARCHETYPE_THEMES.voltaic_caldera.sky.haze, PALETTE.haze);
    }
    if (themeKey.includes('waste') || themeKey.includes('desert') || themeKey.includes('rust')) {
      return parseColorRgb(ARCHETYPE_THEMES.wasteland.sky.haze, PALETTE.haze);
    }
  }

  // Biome-based fallback when neither mapTheme nor theme string is provided
  const biomes = m?.biomes;
  if (biomes && biomes.length > 0) {
    let wetCount = 0;
    let urbanCount = 0;
    const stride = Math.max(1, Math.floor(biomes.length / 512));
    let samples = 0;
    for (let i = 0; i < biomes.length; i += stride) {
      const b = biomes[i];
      if (b === 3 || b === 4) wetCount++;
      else if (b === 1 || b === 2) urbanCount++;
      samples++;
    }
    if (samples > 0) {
      if (wetCount / samples >= 0.16) {
        return parseColorRgb(ARCHETYPE_THEMES.acid_marsh.sky.haze, PALETTE.haze);
      }
      if (urbanCount / samples >= 0.24) {
        return parseColorRgb(ARCHETYPE_THEMES.megacity.sky.haze, PALETTE.haze);
      }
    }
  }

  return [PALETTE.haze[0], PALETTE.haze[1], PALETTE.haze[2]];
}

/**
 * Compute final time-of-day and weather-modulated theme haze RGB into `out` (#88).
 * Preserves per-theme hue separation across both day and night while keeping night haze dark.
 */
export function applyThemeHazeColor(
  map: RenderMapLike | null | undefined,
  sim: RenderSimulationLike | null | undefined,
  envUniforms: Partial<Pick<EnvUniforms, 'night' | 'snow'>> | null | undefined,
  out: Float32Array | number[] | null | undefined
): void {
  if (!out) return;
  const [tr, tg, tb] = resolveBaseThemeHazeRgb(map);
  const dn = sim?.dayNight;
  const t = dn && dn.enabled !== false ? (dn.timeOfDay ?? 0.28) : 0.28;
  const elev = Math.cos((t - 0.35) * Math.PI * 2);
  const nightSmooth = clamp(envUniforms?.night ?? 0, 0, 1);
  const twilight = clamp(1 - Math.abs(elev) / 0.42, 0, 1) * (1 - nightSmooth * 0.45);
  const snowBoost = clamp(envUniforms?.snow ?? 0, 0, 1) * 0.18 * (1 - nightSmooth * 0.7);

  if (isSolarpunkMap(map)) {
    // Breathable deep indigo-teal twilight horizon haze (#243d4c) transitioning from sunlit mint-cerulean (#bfe0d4)
    const [nr, ng, nb] = SOLARPUNK_TERRAIN_PALETTE.twilightHaze;
    out[0] = clamp(tr + (nr - tr) * nightSmooth + twilight * 0.16 + snowBoost, 0, 1);
    out[1] = clamp(tg + (ng - tg) * nightSmooth + twilight * 0.08 + snowBoost, 0, 1);
    out[2] = clamp(tb + (nb - tb) * nightSmooth + twilight * 0.02 + snowBoost * 1.1, 0, 1);
    return;
  }

  // Night deepens toward a theme-tinted nocturnal shade rather than collapsing all themes to one constant
  const nightR = tr * 0.26 + 0.014;
  const nightG = tg * 0.28 + 0.018;
  const nightB = tb * 0.34 + 0.028;

  out[0] = clamp(tr + (nightR - tr) * nightSmooth + twilight * 0.12 + snowBoost, 0, 1);
  out[1] = clamp(tg + (nightG - tg) * nightSmooth + twilight * 0.04 + snowBoost, 0, 1);
  out[2] = clamp(tb + (nightB - tb) * nightSmooth + twilight * 0.01 + snowBoost * 1.15, 0, 1);
}

const LOW_GROUND_CLUTTER_PROPS = new Set<string>([
  'bushMoss',
  'dryGrassTuft',
  'sporeFern',
  'reedBed',
  'acidIslet',
  'marshFungus',
  'thornScrub',
  'barrelCluster',
  'tyreStack',
  'coneRow',
  'palletStack',
  'tarpedCargo',
  'cableSpool',
  'droneChargingPad',
  'hologramProjectorPad',
  'spWildflowerTuft',
  'spLotusReedBed',
  'spTerracedPlanter',
  'spGardenIslet',
  'spAmphoraPlanters',
  'spSolarBollardRow',
]);

export function encodeHeightFieldByte(worldY: number): number {
  const norm = (worldY - HEIGHT_FIELD_MIN_Y) / (HEIGHT_FIELD_MAX_Y - HEIGHT_FIELD_MIN_Y);
  return clamp(Math.round(norm * 255), 0, 255);
}

function sampleMapTerrainHeight(
  map: RenderMapLike | null | undefined,
  wx: number,
  wz: number,
  mapTiles: number
): number {
  if (!map) return 0;
  if (typeof map.getHeightAt === 'function') return map.getHeightAt(wx, wz);
  if (typeof map.getHeightAtWorld === 'function') return map.getHeightAtWorld(wx, wz);
  const heights = map.heights;
  if (!heights) return 0;
  const tx = clamp(Math.floor(wx / TILE_SIZE), 0, mapTiles - 1);
  const tz = clamp(Math.floor(wz / TILE_SIZE), 0, mapTiles - 1);
  return heights[tz * mapTiles + tx] || 0;
}

/**
 * Bake the 384x384 RG8 map-space height field (#113):
 *   R = terrain surface height, G = max(terrain, terrain + static prop obstacle height).
 */
export function bakeGroundHeightField(
  state: GroundLayersState,
  map: RenderMapLike | null | undefined,
  modelLibrary?: ModelLibraryLike | null
): void {
  const { texSize, mapTiles, worldSize } = initBakeGridMetrics(state, map);
  state.rememberedBuildings.clear();
  state.needsHeightUpload = true;

  const pixels = state.heightFieldPixels;
  const baseTop = state.baseHeightTop;
  const invScale = worldSize / texSize;

  for (let pz = 0; pz < texSize; pz++) {
    const wz = (pz + 0.5) * invScale;
    const row = pz * texSize;
    for (let px = 0; px < texSize; px++) {
      const wx = (px + 0.5) * invScale;
      const th = sampleMapTerrainHeight(map, wx, wz, mapTiles);
      const b = encodeHeightFieldByte(th);
      const idx = row + px;
      pixels[idx * 2] = b;
      pixels[idx * 2 + 1] = b;
      baseTop[idx] = b;
    }
  }

  const props = Array.isArray(map?.props) ? map.props : [];
  const scale = texSize / worldSize;
  for (let i = 0; i < props.length; i++) {
    const p = props[i];
    if (!p || p.state === 'destroyed' || p.type.startsWith('campaign_ground_') || LOW_GROUND_CLUTTER_PROPS.has(p.type))
      continue;
    const pos = resolveFiniteWorldXZ(p);
    if (!pos) continue;
    const [wx, wz] = pos;

    const pScale = p.scale ?? 1.0;
    const bounds = modelLibrary?.props?.[p.type]?.bounds;
    const propH = bounds ? Math.max(0, bounds.maxY * pScale) : 3.4 * pScale;
    if (propH < 1.2) continue;

    const halfSpan = bounds
      ? clamp(Math.max(bounds.maxX - bounds.minX, bounds.maxZ - bounds.minZ) * 0.45 * pScale, 0.8, 7.0)
      : clamp(1.3 * pScale, 0.8, 5.0);
    const th = sampleMapTerrainHeight(map, wx, wz, mapTiles);
    const topByte = encodeHeightFieldByte(th + propH);

    const x0 = clamp(Math.floor((wx - halfSpan) * scale), 0, texSize - 1);
    const x1 = clamp(Math.ceil((wx + halfSpan) * scale), 0, texSize - 1);
    const z0 = clamp(Math.floor((wz - halfSpan) * scale), 0, texSize - 1);
    const z1 = clamp(Math.ceil((wz + halfSpan) * scale), 0, texSize - 1);
    for (let pz = z0; pz <= z1; pz++) {
      const row = pz * texSize;
      for (let px = x0; px <= x1; px++) {
        const idx = row + px;
        if (topByte > baseTop[idx]) {
          baseTop[idx] = topByte;
          pixels[idx * 2 + 1] = topByte;
        }
      }
    }
  }
}

export interface HeightFieldBuildingSyncOptions {
  /** Observers, replays and review mode see every building. */
  ignoreFog?: boolean;
  /** Whether a team is the local player's or allied to it. Defaults to the local team only. */
  isFriendlyTeam?: (team: number) => boolean;
}

function isFootprintVisible(
  sim: RenderSimulationLike | null | undefined,
  fp: StampedFootprint,
  mapTiles: number
): boolean {
  for (let tz = fp.tz0; tz <= fp.tz1; tz++) {
    for (let tx = fp.tx0; tx <= fp.tx1; tx++) {
      if (sampleTileFogState(sim, false, tx, tz, mapTiles) === 2) return true;
    }
  }
  return false;
}

const FALLBACK_ENEMY_KEYS: string[] = [];

function getFallbackEnemyKey(index: number): string {
  let key = FALLBACK_ENEMY_KEYS[index];
  if (key === undefined) {
    key = `idx${index}`;
    FALLBACK_ENEMY_KEYS[index] = key;
  }
  return key;
}

function writeFootprint(
  fp: StampedFootprint,
  x0: number,
  x1: number,
  z0: number,
  z1: number,
  topByte: number,
  tx0: number,
  tz0: number,
  tx1: number,
  tz1: number
): void {
  fp.x0 = x0;
  fp.x1 = x1;
  fp.z0 = z0;
  fp.z1 = z1;
  fp.topByte = topByte;
  fp.tx0 = tx0;
  fp.tz0 = tz0;
  fp.tx1 = tx1;
  fp.tz1 = tz1;
}

function copyFootprint(dst: StampedFootprint, src: StampedFootprint): void {
  dst.x0 = src.x0;
  dst.x1 = src.x1;
  dst.z0 = src.z0;
  dst.z1 = src.z1;
  dst.topByte = src.topByte;
  dst.tx0 = src.tx0;
  dst.tz0 = src.tz0;
  dst.tx1 = src.tx1;
  dst.tz1 = src.tz1;
}

function stampFootprint(pixels: Uint8Array, texSize: number, fp: StampedFootprint): void {
  for (let pz = fp.z0; pz <= fp.z1; pz++) {
    const row = pz * texSize;
    for (let px = fp.x0; px <= fp.x1; px++) {
      const o = (row + px) * 2 + 1;
      if (fp.topByte > pixels[o]) pixels[o] = fp.topByte;
    }
  }
}

// The live and remembered lists are mutable. Keep copies of the footprints
// actually stamped on the previous texture, independent of either list.
function updateHeightStamps(state: GroundLayersState, live: StampedFootprint[], liveCount: number): boolean {
  const { heightFieldPixels: pixels, baseHeightTop: base, size, needsHeightUpload: full } = state;
  const stamps = (state.heightStamps ??= []);
  let count = 0;
  let dirty: GroundDirtyRect | null = null;
  if (full) {
    for (let i = 0; i < base.length; i++) pixels[i * 2 + 1] = base[i];
  }
  const restoreBase = (fp: StampedFootprint) => {
    if (full) return;
    dirty = mergeDirtyRect(dirty, fp.x0, fp.z0, fp.x1, fp.z1);
    for (let z = fp.z0; z <= fp.z1; z++) {
      const row = z * size;
      for (let x = fp.x0; x <= fp.x1; x++) pixels[(row + x) * 2 + 1] = base[row + x];
    }
  };
  const record = (fp: StampedFootprint) => {
    const prior = stamps[count++];
    if (prior) {
      if (
        prior.x0 === fp.x0 &&
        prior.z0 === fp.z0 &&
        prior.x1 === fp.x1 &&
        prior.z1 === fp.z1 &&
        prior.topByte === fp.topByte
      ) {
        return;
      }
      restoreBase(prior);
      copyFootprint(prior, fp);
    } else stamps.push({ ...fp });
    if (!full) dirty = mergeDirtyRect(dirty, fp.x0, fp.z0, fp.x1, fp.z1);
  };
  for (let i = 0; i < liveCount; i++) record(live[i]);
  for (const fp of state.rememberedBuildings.values()) record(fp);
  for (let i = count; i < stamps.length; i++) restoreBase(stamps[i]);
  stamps.length = count;
  if (!full && !dirty) return false;
  // Restamp after all removals so a lower, overlapping building is revealed.
  for (const fp of stamps) stampFootprint(pixels, size, fp);
  state.heightDirtyRect = dirty;
  state.needsHeightUpload = false;
  return true;
}

/**
 * Stamp buildings into the G (occluder) channel of `heightFieldPixels`, as the local player knows
 * them: own and allied buildings live, enemy buildings only as last seen. An enemy footprint is
 * taken or refreshed while any of its tiles is visible, kept while it is not, and dropped when its
 * building is gone and the footprint is visible. Uploads only when the stamped set changes.
 */
export function syncGroundHeightFieldBuildings(
  state: GroundLayersState,
  sim: RenderSimulationLike | null | undefined,
  map: RenderMapLike | null | undefined,
  modelLibrary?: ModelLibraryLike | null,
  options?: HeightFieldBuildingSyncOptions
): boolean {
  const ignoreFog = Boolean(options?.ignoreFog);
  const simTick = typeof sim?.tick === 'number' && Number.isFinite(sim.tick) ? sim.tick : -1;
  const terrainVer = sim?.terrainVersion ?? 0;
  const fogRef = sim?.fog ?? sim?.fogOfWar ?? sim?.playerFog ?? null;
  const fogMeta = fogRef && !Array.isArray(fogRef) && !ArrayBuffer.isView(fogRef) ? (fogRef as RenderFogLike) : null;
  const fogVersion = fogMeta?.version ?? -1;
  const bldgs = sim?.buildings;
  const bldgLen = Array.isArray(bldgs) ? bldgs.length : 0;

  if (
    !state.needsHeightUpload &&
    simTick >= 0 &&
    sim === state.lastHfSimRef &&
    simTick === state.lastHfTick &&
    fogRef === state.lastHfFogRef &&
    fogVersion === state.lastHfFogVersion &&
    fogVersion !== -1 &&
    terrainVer === state.lastHeightTerrainVer &&
    ignoreFog === state.lastHfIgnoreFog &&
    bldgLen === state.lastHfBldgLen
  ) {
    return false;
  }

  const localTeam = sim?.localTeam ?? sim?.playerTeam ?? 0;
  const isFriendlyFn = options?.isFriendlyTeam;
  const texSize = state.size;
  const mapTiles = state.mapTiles;
  const scale = texSize / Math.max(1, state.worldSize);
  const memory = state.rememberedBuildings;

  const live = state.scratchLiveFootprints ?? (state.scratchLiveFootprints = []);
  let liveCount = 0;
  const aliveEnemyKeys = state.scratchAliveEnemyKeys ?? (state.scratchAliveEnemyKeys = new Set());
  aliveEnemyKeys.clear();
  const enemyScratch =
    state.scratchEnemyFp ??
    (state.scratchEnemyFp = { x0: 0, z0: 0, x1: 0, z1: 0, topByte: 0, tx0: 0, tz0: 0, tx1: 0, tz1: 0 });

  if (bldgs) {
    for (let i = 0; i < bldgs.length; i++) {
      const b = bldgs[i];
      if (!b || (b.hp ?? 1) <= 0) continue;
      const def = b.type ? BUILDINGS[b.type] : undefined;
      const wTiles = b.w ?? def?.w ?? 2;
      const hTiles = b.h ?? def?.h ?? 2;
      const bw = wTiles * TILE_SIZE;
      const bh = hTiles * TILE_SIZE;
      const minX = b.tx !== undefined ? b.tx * TILE_SIZE : (b.x ?? 0) - bw * 0.5;
      const minZ = b.tz !== undefined ? b.tz * TILE_SIZE : (b.z ?? 0) - bh * 0.5;
      const maxX = minX + bw;
      const maxZ = minZ + bh;
      const cx = (minX + maxX) * 0.5;
      const cz = (minZ + maxZ) * 0.5;

      const facKey = typeof b.faction === 'string' ? b.faction : '';
      const typeKey = typeof b.type === 'string' ? b.type : '';
      const bModel =
        (facKey && typeKey ? modelLibrary?.buildingsByFaction?.[facKey]?.[typeKey] : null) ||
        (typeKey ? modelLibrary?.buildings?.[typeKey] : null);
      const baseHeight = bModel?.bounds?.maxY
        ? bModel.bounds.maxY
        : b.type === 'wall' || b.type === 'gate'
          ? 2.4
          : b.type === 'yard' || b.type === 'wonder' || b.type === 'superweapon'
            ? 6.5
            : 4.2;
      const progress = clamp(b.buildProgress ?? 1.0, 0.25, 1.0);
      const th = b.y ?? sampleMapTerrainHeight(map, cx, cz, mapTiles);
      const tx0 = clamp(Math.floor(minX / TILE_SIZE), 0, mapTiles - 1);
      const tz0 = clamp(Math.floor(minZ / TILE_SIZE), 0, mapTiles - 1);
      const x0 = clamp(Math.floor(minX * scale), 0, texSize - 1);
      const x1 = clamp(Math.ceil(maxX * scale) - 1, 0, texSize - 1);
      const z0 = clamp(Math.floor(minZ * scale), 0, texSize - 1);
      const z1 = clamp(Math.ceil(maxZ * scale) - 1, 0, texSize - 1);
      const topByte = encodeHeightFieldByte(th + baseHeight * progress);
      const tx1 = clamp(tx0 + Math.max(1, Math.round(wTiles)) - 1, 0, mapTiles - 1);
      const tz1 = clamp(tz0 + Math.max(1, Math.round(hTiles)) - 1, 0, mapTiles - 1);

      const team = typeof b.team === 'number' ? b.team : 0;
      const friendly = isFriendlyFn ? isFriendlyFn(team) : team === localTeam;
      if (ignoreFog || friendly) {
        let slot = live[liveCount];
        if (!slot) {
          slot = { x0: 0, z0: 0, x1: 0, z1: 0, topByte: 0, tx0: 0, tz0: 0, tx1: 0, tz1: 0 };
          live[liveCount] = slot;
        }
        writeFootprint(slot, x0, x1, z0, z1, topByte, tx0, tz0, tx1, tz1);
        liveCount++;
        continue;
      }

      writeFootprint(enemyScratch, x0, x1, z0, z1, topByte, tx0, tz0, tx1, tz1);
      const key = b.id ?? getFallbackEnemyKey(i);
      aliveEnemyKeys.add(key);
      if (isFootprintVisible(sim, enemyScratch, mapTiles)) {
        const existing = memory.get(key);
        if (existing) {
          copyFootprint(existing, enemyScratch);
        } else {
          memory.set(key, {
            x0,
            x1,
            z0,
            z1,
            topByte,
            tx0,
            tz0,
            tx1,
            tz1,
          });
        }
      }
    }
  }
  if (ignoreFog) {
    memory.clear();
  } else if (memory.size > 0) {
    for (const [key, fp] of memory) {
      if (!aliveEnemyKeys.has(key) && isFootprintVisible(sim, fp, mapTiles)) memory.delete(key);
    }
  }

  state.lastHfSimRef = sim ?? null;
  state.lastHfTick = simTick;
  state.lastHfFogRef = fogRef;
  state.lastHfFogVersion = fogVersion;
  state.lastHfIgnoreFog = ignoreFog;
  state.lastHfBldgLen = bldgLen;
  state.lastHeightTerrainVer = terrainVer;

  // Ground changes can affect a sampled building top. A distant impact
  // leaves every stamp unchanged, so it needs no new height texture.
  return updateHeightStamps(state, live, liveCount);
}
