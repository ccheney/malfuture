/**
 * Map-space baked ground layers:
 *   - 384x384 RGBA8 fog-aware baked light map (#82)
 *
 * Designed to stay well under the 2 MB combined GPU memory budget across
 * light map + decals while staying active at every PerfGovernor level.
 */

import { TILE_SIZE, MAP_SIZE, clamp } from '../math.js';
import { hexToRgb } from '../../assets/palette.js';
import { HAZARD_FAMILY_HUES, SKYLINE_SIGN_PROP_TYPES } from '../../game/map/constants.js';
import { getSceneKitById } from '../../game/map/sceneKits/index.js';
import {
  isDeadPropColorStyle,
  resolvePropCityGlow,
  type PropInstanceLike,
  type RenderFogLike,
  type RenderMapLike,
  type RenderSimulationLike,
} from './programsAndBuffers.js';
import { resolveStaticPropPointLight } from './lighting.js';

export const GROUND_LAYER_SIZE = 384;
export const GROUND_LAYER_COMBINED_BUDGET_BYTES = 2 * 1024 * 1024;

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
  mapTiles: number;
  worldSize: number;
  lightAccum: Uint16Array;
  lightPixels: Uint8Array;
  lights: BakedLightEntry[];
  lastFogVersion: number;
  lastFogRef: unknown;
  lastPropsVersion: number;
  lastIgnoreFog: boolean;
  needsFullLightUpload: boolean;
}

export interface GroundLightSyncResult {
  updated: boolean;
  revealedCount: number;
  extinguishedCount: number;
  dirtyRect: GroundDirtyRect | null;
}

interface LinkLike {
  cls?: string;
  path?: ReadonlyArray<readonly [number, number]>;
  state?: string;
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
  hazardKind?: string;
}

interface ExtendedRenderMap extends RenderMapLike {
  worldGraph?: {
    links?: LinkLike[];
  };
  urbanDistricts?: DistrictLike[];
  sceneSites?: SceneSiteLike[];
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

function tonemapLightRect(state: GroundLayersState, x0: number, z0: number, x1: number, z1: number): void {
  const { size, lightAccum, lightPixels } = state;
  const invScale = TONE_EXPOSURE / ACCUM_SCALE;
  for (let pz = z0; pz <= z1; pz++) {
    const rowOff = pz * size;
    for (let px = x0; px <= x1; px++) {
      const idx = rowOff + px;
      const s = idx * 3;
      const d = idx * 4;
      const r = 1 - Math.exp(-lightAccum[s] * invScale);
      const g = 1 - Math.exp(-lightAccum[s + 1] * invScale);
      const b = 1 - Math.exp(-lightAccum[s + 2] * invScale);
      lightPixels[d] = clamp(Math.round(r * 255), 0, 255);
      lightPixels[d + 1] = clamp(Math.round(g * 255), 0, 255);
      lightPixels[d + 2] = clamp(Math.round(b * 255), 0, 255);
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
 * Allocate CPU backing state for the 384x384 map-space ground layers.
 */
export function createGroundLayersState(size = GROUND_LAYER_SIZE): GroundLayersState {
  const texelCount = size * size;
  const lightPixels = new Uint8Array(texelCount * 4);
  for (let i = 0; i < texelCount; i++) {
    lightPixels[i * 4 + 3] = 255;
  }
  return {
    size,
    mapTiles: MAP_SIZE,
    worldSize: MAP_SIZE * TILE_SIZE,
    lightAccum: new Uint16Array(texelCount * 3),
    lightPixels,
    lights: [],
    lastFogVersion: -1,
    lastFogRef: null,
    lastPropsVersion: -1,
    lastIgnoreFog: false,
    needsFullLightUpload: true,
  };
}

/**
 * Bake the map-space 384x384 light map once on map load:
 *  - Links and districts are baked directly into the always-visible base layer.
 *  - Scene-kit lights, hazards, ambient emitters, props, lamps, signs, tunnels,
 *    and portals are queued as fog-gated lights revealed when their tile is explored.
 */
export function bakeGroundLightMap(state: GroundLayersState, map: RenderMapLike | null | undefined): void {
  const texSize = state.size;
  const mapTiles = map?.width || map?.size || MAP_SIZE;
  const worldSize = Math.max(1, mapTiles * TILE_SIZE);

  state.mapTiles = mapTiles;
  state.worldSize = worldSize;
  state.lightAccum.fill(0);
  state.lights.length = 0;
  state.lastFogVersion = -1;
  state.lastFogRef = null;
  state.lastPropsVersion = -1;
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
  if (Array.isArray(links)) {
    for (let i = 0; i < links.length; i++) {
      const link = links[i];
      if (!link || !Array.isArray(link.path) || link.path.length === 0) continue;
      const style = resolveLinkLightStyle(link.cls, link.state === 'severed');
      for (let p = 0; p < link.path.length; p++) {
        const pt = link.path[p];
        if (!pt) continue;
        const ax = (pt[0] + 0.5) * TILE_SIZE;
        const az = (pt[1] + 0.5) * TILE_SIZE;
        if (p === link.path.length - 1) {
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
          continue;
        }
        const next = link.path[p + 1];
        if (!next) continue;
        const bx = (next[0] + 0.5) * TILE_SIZE;
        const bz = (next[1] + 0.5) * TILE_SIZE;
        const dist = Math.hypot(bx - ax, bz - az);
        const steps = Math.max(1, Math.ceil(dist / style.stepWorld));
        for (let s = 0; s < steps; s++) {
          const t = s / steps;
          const wx = ax + (bx - ax) * t;
          const wz = az + (bz - az) * t;
          applyLightSplat(
            state.lightAccum,
            texSize,
            worldSize,
            wx,
            wz,
            style.radius,
            style.r,
            style.g,
            style.b,
            style.intensity,
            1
          );
        }
      }
    }
  }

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
  const sceneSites = extMap.sceneSites;
  if (Array.isArray(sceneSites)) {
    for (let i = 0; i < sceneSites.length; i++) {
      const site = sceneSites[i];
      if (!site || !site.kitId || site.state === 'abandoned') continue;
      const kit = getSceneKitById(site.kitId);
      if (!kit) continue;
      const stateScale = site.state === 'ruined' ? 0.35 : 1.0;
      const siteX = site.x ?? ((site.tx ?? 0) + 0.5) * TILE_SIZE;
      const siteZ = site.z ?? ((site.tz ?? 0) + 0.5) * TILE_SIZE;
      const yaw = site.yaw ?? 0;
      const fx = Math.sin(yaw);
      const fz = Math.cos(yaw);
      const rx = -fz;
      const rz = fx;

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
    }
  }

  // 3. Fog-gated ambient emitters
  const ambientEmitters = map.ambientEmitters;
  if (Array.isArray(ambientEmitters)) {
    for (let i = 0; i < ambientEmitters.length; i++) {
      const ae = ambientEmitters[i] as Record<string, unknown> | null | undefined;
      if (!ae) continue;
      const wx = typeof ae.x === 'number' ? ae.x : typeof ae.tx === 'number' ? (ae.tx + 0.5) * TILE_SIZE : undefined;
      const wz = typeof ae.z === 'number' ? ae.z : typeof ae.tz === 'number' ? (ae.tz + 0.5) * TILE_SIZE : undefined;
      if (wx === undefined || wz === undefined || !Number.isFinite(wx) || !Number.isFinite(wz)) continue;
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
    if (!p || p.state === 'destroyed' || isDeadPropColorStyle(p.colorStyle)) continue;
    const wx = p.x ?? (p.tx !== undefined ? (p.tx + 0.5) * TILE_SIZE : undefined);
    const wz = p.z ?? (p.tz !== undefined ? (p.tz + 0.5) * TILE_SIZE : undefined);
    if (wx === undefined || wz === undefined || !Number.isFinite(wx) || !Number.isFinite(wz)) continue;

    const ptSpec = resolveStaticPropPointLight(p);
    const cityGlow = resolvePropCityGlow(p);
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
