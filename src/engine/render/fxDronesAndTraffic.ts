/**
 * Drone swarm clouds, repair depot & self-repair micro-drones,
 * 3D battlefield radar alert pings, and hover/ground traffic light trails.
 */

import { TILE_SIZE, clamp, lerp } from '../math.js';
import { PALETTE, isSolarpunkMap } from '../../assets/palette.js';
import { BUILDINGS, SIM_DT } from '../../game/config.js';
import { isRenderReducedMotion } from './postProcess.js';
import { numVal, optNum, strVal } from './subRendererCommon.js';
import {
  createRepairDroneFlightState,
  pushDepotRepairDroneFx,
  stepRepairDroneFlight,
  type RepairDroneFlightState,
} from './repairDroneFx.js';
import {
  isDeadPropColorStyle,
  type CameraLike,
  type CullBounds,
  type PerfReliefOptions,
  type PropInstanceLike,
  type RenderEntityData,
  type RenderSimulationLike,
  type RendererContext,
  type RgbTuple,
} from './programsAndBuffers.js';

const HIT_FLASH_COL: RgbTuple = [1.0, 0.94, 0.88];

const _repairDroneOptsScratch = {
  particleScale: 1.0,
  reducedMotion: false,
  coreColor: [0.3, 0.9, 1.0] as RgbTuple,
};
const _repairDroneInputScratch = {
  id: 0,
  x: 0,
  y: 0,
  z: 0,
  groundY: 0,
  phase: 'outbound' as string,
  hitFlash: 0,
  beamActive: false,
  beamX: 0,
  beamY: 0,
  beamZ: 0,
  weldGroundY: 0,
  flight: null as unknown as RepairDroneFlightState,
};
const _repairStepOptsScratch = {
  x: 0,
  z: 0,
  prevX: 0,
  prevZ: 0,
  simDt: SIM_DT,
  simTime: 0,
  seed: 0,
};

function pushMicroDroneFx(
  ctx: RendererContext,
  camera: CameraLike,
  time: number,
  mx: number,
  my: number,
  mz: number,
  tx: number,
  ty: number,
  tz: number,
  vxDir: number,
  vzDir: number,
  droneColor: RgbTuple,
  beamColor: RgbTuple,
  showBeam: boolean,
  phaseSeed: number,
  hitFlash = 0,
  scaleMult = 1.0
): void {
  const fLen = Math.hypot(vxDir, vzDir) || 1;
  const fx = vxDir / fLen;
  const fz = vzDir / fLen;
  const rx = fz;
  const rz = -fx;

  ctx._pushTaperedBeam(
    mx - fx * 0.22 * scaleMult,
    my,
    mz - fz * 0.22 * scaleMult,
    mx,
    my,
    mz,
    0.004 * scaleMult,
    0.018 * scaleMult,
    camera,
    beamColor,
    1.1,
    0.34,
    1.0,
    0,
    phaseSeed
  );

  const auraSz = 0.115 * scaleMult;
  const hullSz = 0.068 * scaleMult;
  const coreSz = 0.044 * scaleMult;
  const wingOff = 0.064 * scaleMult;
  const flutter = Math.sin(time * 36.0 + phaseSeed * 17.3) * 0.014 * scaleMult;
  const bodyCol = hitFlash > 0.1 ? HIT_FLASH_COL : droneColor;

  ctx._pushBillboardQuad(mx, my, mz, auraSz, auraSz, camera, beamColor, 1.35, 0.26 + hitFlash * 0.35, 1.0);
  ctx._pushBillboardQuad(mx, my, mz, hullSz, hullSz, camera, PALETTE.ink, 0.0, 0.92, 5.0);
  ctx._pushBillboardQuad(mx, my + 0.008, mz, coreSz, coreSz, camera, bodyCol, 1.85 + hitFlash, 0.94, 1.0);

  ctx._pushBillboardQuad(
    mx + rx * wingOff,
    my + 0.014 + flutter,
    mz + rz * wingOff,
    0.032 * scaleMult,
    0.032 * scaleMult,
    camera,
    PALETTE.ink,
    0.0,
    0.88,
    5.0
  );
  ctx._pushBillboardQuad(
    mx - rx * wingOff,
    my + 0.014 - flutter,
    mz - rz * wingOff,
    0.032 * scaleMult,
    0.032 * scaleMult,
    camera,
    PALETTE.ink,
    0.0,
    0.88,
    5.0
  );
  ctx._pushBillboardQuad(
    mx + rx * wingOff,
    my + 0.018 + flutter,
    mz + rz * wingOff,
    0.022 * scaleMult,
    0.022 * scaleMult,
    camera,
    beamColor,
    1.9,
    0.9,
    1.0
  );
  ctx._pushBillboardQuad(
    mx - rx * wingOff,
    my + 0.018 - flutter,
    mz - rz * wingOff,
    0.022 * scaleMult,
    0.022 * scaleMult,
    camera,
    beamColor,
    1.9,
    0.9,
    1.0
  );

  if (showBeam) {
    ctx._pushTaperedBeam(
      mx,
      my - 0.02 * scaleMult,
      mz,
      tx,
      ty,
      tz,
      0.042 * scaleMult,
      0.165 * scaleMult,
      camera,
      beamColor,
      2.15,
      0.9,
      17.0,
      0,
      phaseSeed
    );
    const weldPulse = (0.15 + 0.045 * Math.sin(time * 14.0 + phaseSeed * 11.0)) * scaleMult;
    ctx._pushBillboardQuad(tx, ty + 0.02, tz, weldPulse, weldPulse, camera, beamColor, 2.1, 0.72, 1.0);
    ctx._pushBillboardQuad(tx, ty + 0.02, tz, weldPulse * 1.35, weldPulse * 1.35, camera, beamColor, 1.7, 0.48, 3.0);

    for (let m = 0; m < 3; m++) {
      const moteT = (time * 1.65 + phaseSeed * 3.1 + m * 0.333) % 1.0;
      const moteAng = moteT * 5.4 + m * ((Math.PI * 2) / 3) + phaseSeed * 6.0;
      const spX = tx + Math.cos(moteAng) * 0.11 * scaleMult;
      const spZ = tz + Math.sin(moteAng) * 0.11 * scaleMult;
      const spY = ty + moteT * 0.32 * scaleMult;
      ctx._pushBillboardQuad(
        spX,
        spY,
        spZ,
        0.036 * scaleMult,
        0.036 * scaleMult,
        camera,
        beamColor,
        2.1,
        (1.0 - moteT) * 0.72,
        1.0
      );
    }
  }
}

export interface DustDevilAnchor {
  x: number;
  y: number;
  z: number;
  radius: number;
  seed: number;
}

export interface LampMothCluster {
  x: number;
  y: number;
  z: number;
  seed: number;
}

export interface SkyDroneOrbit {
  cx: number;
  cy: number;
  cz: number;
  rx: number;
  rz: number;
  speed: number;
  seed: number;
}

const HIGH_MAST_LAMP_HEIGHT: Readonly<Record<string, number>> = Object.freeze({
  streetLamp: 2.35,
  highwayLightPylon: 3.15,
  gantryCrane: 3.38,
  nightMarketBazaar: 1.9,
  substationYard: 2.15,
  stringLightPole: 2.2,
});

const INDUSTRIAL_KIT_RE = /landfill|scrap|refinery|container|quarry|substation|industrial/i;

const DUST_COL: RgbTuple = [0.76, 0.66, 0.52];
const MOTH_COL: RgbTuple = [1.0, 0.92, 0.68];
const CYAN_GLOW_COL: RgbTuple = [0.24, 0.94, 1.0];
const AMBER_GLOW_COL: RgbTuple = [1.0, 0.68, 0.22];
const DRONE_ETHEREAL_CHITIN: RgbTuple = [0.42, 1.0, 0.74];
const DRONE_ETHEREAL_GLASSBONE: RgbTuple = [0.35, 0.96, 1.0];
const DRONE_ETHEREAL_DEFAULT: RgbTuple = [0.32, 0.95, 0.88];
const DRONE_CORE_CHITIN: RgbTuple = [0.74, 1.0, 0.52];
const DRONE_CORE_DEFAULT: RgbTuple = [0.78, 1.0, 0.96];
/** Visual flight state of each depot drone, per renderer (render memory only). */
const repairDroneFlightByCtx = new WeakMap<object, Map<number, RepairDroneFlightState>>();
const REPAIR_FLIGHT_FORGET_SEC = 2.0;
const ALERT_ATTACK_COL: RgbTuple = [1.0, 0.23, 0.36];
const ALERT_UNIT_ATTACK_COL: RgbTuple = [1.0, 0.68, 0.17];
const ALERT_SUPER_COL: RgbTuple = [0.78, 0.26, 1.0];
const ALERT_INFO_COL: RgbTuple = [0.17, 0.96, 1.0];
const ALERT_CORE_DEFAULT: RgbTuple = [1.0, 0.92, 0.85];
/**
 * Size and brightness of the in-world alert ping (attack, unit under fire, superweapon, info). The ring grows
 * from ringMinRadius to ringMaxRadius world units and fades as it grows.
 */
export const ALERT_PING = {
  ringMinRadius: 0.8,
  ringMaxRadius: 3.0,
  ringSpeed: 0.9,
  ringAlpha: 0.55,
  beamHeight: 4.5,
  beamHalfWidth: 0.08,
  beamAlpha: 0.24,
  dotHeight: 2.0,
  dotSize: 0.45,
  dotAlpha: 0.65,
  emissive: 1.4,
} as const;
const TAIL_PALETTE: readonly RgbTuple[] = [
  [1.0, 0.24, 0.22],
  [1.0, 0.22, 0.64],
  [1.0, 0.64, 0.18],
];
const HEAD_PALETTE: readonly RgbTuple[] = [
  [0.92, 0.98, 1.0],
  [0.24, 0.94, 1.0],
];
const G_HEAD_WARM: RgbTuple = [1.0, 0.95, 0.8];
const G_HEAD_CYAN: RgbTuple = [0.4, 0.94, 1.0];
const G_TAIL_RED: RgbTuple = [1.0, 0.2, 0.18];

// Solarpunk living sky & bioluminescent twilight palette (all strictly outside hazard hue bands, #80)
const SP_BIRD_WHITE: RgbTuple = [0.97, 0.98, 0.99];
const SP_BIRD_SHADOW: RgbTuple = [0.22, 0.3, 0.38];
const SP_POLLEN_GOLD: RgbTuple = [0.957, 0.863, 0.541];
const SP_FIREFLY_AMBER: RgbTuple = [0.937, 0.773, 0.416]; // #efc56a
const SP_SPORE_AQUA: RgbTuple = [0.282, 0.749, 0.706]; // #48bfb4
const _spMoteColScratch: [number, number, number] = [0, 0, 0];
const DEFAULT_BOUNDS: CullBounds = { minX: -1e9, maxX: 1e9, minZ: -1e9, maxZ: 1e9 };

const SOLARPUNK_BIO_ANCHOR_PROPS = new Set<string>([
  'spSupertreeTower',
  'spConservatoryDome',
  'spBanyanGrove',
  'spBlossomTree',
  'spLotusReedBed',
  'spArtNouveauLamp',
  'spStoneArchBridgePylon',
  'spGardenIslet',
  'spTerracedPlanter',
]);

export interface SolarpunkBirdState {
  x: number;
  y: number;
  z: number;
  dirX: number;
  dirZ: number;
  wingLift: number;
  scale: number;
}

/**
 * Compute deterministic soaring white bird flock positions inside `bounds` for Solarpunk daylight skies.
 * Strictly FoW-gated via `isWorldVisible`.
 */
export function collectSolarpunkBirdFlocks(
  mapWorldSize: number,
  bounds: CullBounds | null | undefined,
  time: number,
  nightAmt: number,
  trafficScale = 1.0,
  reducedMotion = false,
  isWorldVisible?: ((wx: number, wz: number) => boolean) | null,
  sampleTerrainHeight?: ((wx: number, wz: number) => number) | null
): SolarpunkBirdState[] {
  const out: SolarpunkBirdState[] = [];
  const dayWeight = clamp(1.0 - nightAmt * 1.15, 0, 1);
  if (dayWeight <= 0.02 || trafficScale <= 0.01) return out;
  const worldSz = Math.max(64, mapWorldSize || 384);
  const { minX, maxX, minZ, maxZ } = bounds ?? DEFAULT_BOUNDS;
  const flockCount = Math.max(2, Math.round(7 * clamp(trafficScale, 0.25, 1)));
  const animTime = reducedMotion ? time * 0.25 : time;

  for (let f = 0; f < flockCount; f++) {
    const seed = f * 2.39996 + 1.17;
    const cx = worldSz * (0.24 + ((f * 0.37) % 0.52));
    const cz = worldSz * (0.24 + ((f * 0.61 + 0.19) % 0.52));
    const rx = worldSz * (0.14 + (f % 3) * 0.055);
    const rz = worldSz * (0.12 + ((f + 1) % 3) * 0.05);
    const speed = (0.085 + (f % 4) * 0.018) * (f % 2 === 0 ? 1 : -1);
    const ang = animTime * speed + seed;
    const leadX = cx + Math.cos(ang) * rx;
    const leadZ = cz + Math.sin(ang) * rz;
    if (leadX + 12 < minX || leadX - 12 > maxX || leadZ + 12 < minZ || leadZ - 12 > maxZ) continue;

    const vx = -Math.sin(ang) * rx * speed;
    const vz = Math.cos(ang) * rz * speed;
    const vLen = Math.hypot(vx, vz) || 1;
    const dirX = vx / vLen;
    const dirZ = vz / vLen;
    const rightX = -dirZ;
    const rightZ = dirX;

    const birdsInFlock = 3 + (f % 3);
    for (let b = 0; b < birdsInFlock; b++) {
      const rank = b === 0 ? 0 : Math.ceil(b * 0.5);
      const side = b === 0 ? 0 : b % 2 === 1 ? 1 : -1;
      const bx = leadX - dirX * (rank * 1.45) + rightX * (side * rank * 1.18);
      const bz = leadZ - dirZ * (rank * 1.45) + rightZ * (side * rank * 1.18);
      if (bx < minX || bx > maxX || bz < minZ || bz > maxZ) continue;
      if (isWorldVisible && !isWorldVisible(bx, bz)) continue;
      const gy = sampleTerrainHeight ? sampleTerrainHeight(bx, bz) : 0;
      const flapPhase = animTime * (4.6 + (b % 3) * 0.45) + seed * 3.0 + b * 1.4;
      const glideMod = 0.45 + 0.55 * Math.max(0, Math.sin(animTime * 0.65 + seed + b * 0.7));
      const wingLift = Math.sin(flapPhase) * 0.14 * glideMod;
      const by = gy + 7.2 + (f % 3) * 1.15 + Math.sin(animTime * 0.8 + b + seed) * 0.35;
      out.push({
        x: bx,
        y: by,
        z: bz,
        dirX,
        dirZ,
        wingLift,
        scale: b === 0 ? 1.08 : 0.88 + (b % 2) * 0.1,
      });
    }
  }
  return out;
}

const _dustScratch: DustDevilAnchor[] = [];
const _dustPool: DustDevilAnchor[] = [];
const _mothScratch: LampMothCluster[] = [];
const _mothPool: LampMothCluster[] = [];
const _skyDroneScratch: SkyDroneOrbit[] = [];
const _skyDronePool: SkyDroneOrbit[] = [];

function latticeStart(tMin: number, step: number): number {
  return Math.ceil(Math.max(4, tMin) / step) * step;
}

export function getEffectiveTrafficScale(relief: PerfReliefOptions | null | undefined): number {
  if (relief?.ambientTrafficScale != null && Number.isFinite(relief.ambientTrafficScale)) {
    return clamp(relief.ambientTrafficScale, 0, 1);
  }
  if (relief?.trimAmbientFx) {
    return (relief.level ?? 0) >= 2 ? 0.2 : 0.5;
  }
  return 1.0;
}

/**
 * Small ambient life (dust devils, lamp moths, orbiting skyDrones) runs only when
 * PerfGovernor relief level is < 2.
 */
export function isAmbientLifeEnabled(perfRelief?: PerfReliefOptions | null): boolean {
  return (perfRelief?.level ?? 0) < 2;
}

export function fillOpenFlatDustDevils(
  sim: RenderSimulationLike | null | undefined,
  bounds: CullBounds | null | undefined,
  wetness: number,
  snow: number,
  out: DustDevilAnchor[],
  pool: DustDevilAnchor[] | null,
  ctx: RendererContext | null,
  isWorldVisible?: ((wx: number, wz: number) => boolean) | null,
  sampleTerrainHeight?: ((wx: number, wz: number) => number) | null
): DustDevilAnchor[] {
  out.length = 0;
  if (wetness > 0.35 || snow > 0.45) return out;
  const mapObj = sim?.map as
    | {
        size?: number;
        biomes?: Uint8Array;
        walkGrid?: Uint8Array;
        zones?: { zoneGrid?: Uint8Array; zonePalette?: string[] };
        sceneSites?: Array<{ zone?: string; x?: number; z?: number }>;
      }
    | null
    | undefined;
  if (!mapObj) return out;
  const { minX, maxX, minZ, maxZ } = bounds ?? DEFAULT_BOUNDS;

  const pushDust = (x: number, y: number, z: number, radius: number, seed: number): void => {
    const idx = out.length;
    if (pool) {
      let slot = pool[idx];
      if (!slot) {
        slot = { x, y, z, radius, seed };
        pool[idx] = slot;
      } else {
        slot.x = x;
        slot.y = y;
        slot.z = z;
        slot.radius = radius;
        slot.seed = seed;
      }
      out[idx] = slot;
    } else {
      out.push({ x, y, z, radius, seed });
    }
  };

  const sites = mapObj.sceneSites;
  if (Array.isArray(sites)) {
    for (let i = 0; i < sites.length && out.length < 4; i++) {
      const s = sites[i];
      if (!s || s.zone !== 'open_flats' || typeof s.x !== 'number' || typeof s.z !== 'number') continue;
      const wx = s.x + (((i * 37) % 9) - 4) * 1.4;
      const wz = s.z + (((i * 53) % 9) - 4) * 1.4;
      if (wx < minX || wx > maxX || wz < minZ || wz > maxZ) continue;
      if (ctx ? !ctx._isWorldVisible(sim, wx, wz) : isWorldVisible && !isWorldVisible(wx, wz)) continue;
      const wy = ctx ? ctx.sampleTerrainHeight(wx, wz) : sampleTerrainHeight ? sampleTerrainHeight(wx, wz) : 0;
      pushDust(wx, wy, wz, 1.35 + (i % 3) * 0.3, i * 2.13 + wx * 0.09);
    }
  }

  // Fallback scan on open dirt tiles if no open_flats sceneSites are in bounds
  if (out.length === 0 && mapObj.biomes && mapObj.size) {
    const sz = mapObj.size;
    // The lattice is anchored to the map (multiples of 13 x 11 tiles), not to the view,
    // so an anchor stays put while the camera pans.
    const tMinX = latticeStart(Math.floor(minX / TILE_SIZE), 13);
    const tMaxX = Math.min(sz - 5, Math.ceil(maxX / TILE_SIZE));
    const tMinZ = latticeStart(Math.floor(minZ / TILE_SIZE), 11);
    const tMaxZ = Math.min(sz - 5, Math.ceil(maxZ / TILE_SIZE));
    for (let tz = tMinZ; tz <= tMaxZ && out.length < 3; tz += 11) {
      for (let tx = tMinX; tx <= tMaxX && out.length < 3; tx += 13) {
        const idx = tz * sz + tx;
        if (mapObj.biomes[idx] !== 0) continue; // BIOME.DIRT === 0
        if (mapObj.walkGrid && mapObj.walkGrid[idx] !== 0) continue;
        const wx = (tx + 0.5) * TILE_SIZE;
        const wz = (tz + 0.5) * TILE_SIZE;
        if (ctx ? !ctx._isWorldVisible(sim, wx, wz) : isWorldVisible && !isWorldVisible(wx, wz)) continue;
        const wy = ctx ? ctx.sampleTerrainHeight(wx, wz) : sampleTerrainHeight ? sampleTerrainHeight(wx, wz) : 0;
        pushDust(wx, wy, wz, 1.45, tx * 0.71 + tz * 1.13);
      }
    }
  }
  return out;
}

/**
 * Deterministic open-flats dust-devil anchors inside camera bounds when weather is dry.
 */
export function collectOpenFlatDustDevils(
  sim: RenderSimulationLike | null | undefined,
  bounds: CullBounds | null | undefined,
  wetness: number,
  snow: number,
  isWorldVisible?: ((wx: number, wz: number) => boolean) | null,
  sampleTerrainHeight?: ((wx: number, wz: number) => number) | null
): DustDevilAnchor[] {
  return fillOpenFlatDustDevils(sim, bounds, wetness, snow, [], null, null, isWorldVisible, sampleTerrainHeight);
}

interface AmbientPropSource {
  prop: PropInstanceLike;
  index: number;
}

interface AmbientPropSources {
  len: number;
  lamps: AmbientPropSource[];
  skyDrones: AmbientPropSource[];
}

const _ambientPropSourceCache = new WeakMap<object, AmbientPropSources>();

/** Per-map lists of high-mast lamps and skyDrone props, rebuilt only when the props array changes. */
function getAmbientPropSources(staticProps: readonly PropInstanceLike[]): AmbientPropSources {
  const cached = _ambientPropSourceCache.get(staticProps);
  if (cached && cached.len === staticProps.length) return cached;
  const lamps: AmbientPropSource[] = [];
  const skyDrones: AmbientPropSource[] = [];
  for (let i = 0; i < staticProps.length; i++) {
    const p = staticProps[i];
    if (!p) continue;
    if (HIGH_MAST_LAMP_HEIGHT[p.type] !== undefined) lamps.push({ prop: p, index: i });
    else if (p.type === 'skyDrone') skyDrones.push({ prop: p, index: i });
  }
  const built = { len: staticProps.length, lamps, skyDrones };
  _ambientPropSourceCache.set(staticProps, built);
  return built;
}

export function fillHighMastLampMoths(
  sim: RenderSimulationLike | null | undefined,
  staticProps: readonly PropInstanceLike[] | null | undefined,
  bounds: CullBounds | null | undefined,
  out: LampMothCluster[],
  pool: LampMothCluster[] | null,
  ctx: RendererContext | null,
  isWorldVisible?: ((wx: number, wz: number) => boolean) | null,
  sampleTerrainHeight?: ((wx: number, wz: number) => number) | null
): LampMothCluster[] {
  out.length = 0;
  if (!Array.isArray(staticProps) || staticProps.length === 0) return out;
  const { minX, maxX, minZ, maxZ } = bounds ?? DEFAULT_BOUNDS;
  const lamps = getAmbientPropSources(staticProps).lamps;
  for (let k = 0; k < lamps.length && out.length < 14; k++) {
    const { prop: p, index: i } = lamps[k];
    if (p.state === 'destroyed' || isDeadPropColorStyle(p.colorStyle)) continue;
    const hOff = HIGH_MAST_LAMP_HEIGHT[p.type] ?? 0;
    const wx = p.x ?? p.wx ?? ((p.tx ?? 0) + 0.5) * TILE_SIZE;
    const wz = p.z ?? p.wz ?? ((p.tz ?? 0) + 0.5) * TILE_SIZE;
    if (wx < minX || wx > maxX || wz < minZ || wz > maxZ) continue;
    if (ctx ? !ctx._isWorldVisible(sim, wx, wz) : isWorldVisible && !isWorldVisible(wx, wz)) continue;
    const baseY =
      typeof p.y === 'number' && Number.isFinite(p.y)
        ? p.y
        : ctx
          ? ctx.sampleTerrainHeight(wx, wz)
          : sampleTerrainHeight
            ? sampleTerrainHeight(wx, wz)
            : 0;
    const wy = baseY + hOff * (p.scale ?? 1.0);
    const seed = p.seed ?? i * 1.73;
    const idx = out.length;
    if (pool) {
      let slot = pool[idx];
      if (!slot) {
        slot = { x: wx, y: wy, z: wz, seed };
        pool[idx] = slot;
      } else {
        slot.x = wx;
        slot.y = wy;
        slot.z = wz;
        slot.seed = seed;
      }
      out[idx] = slot;
    } else {
      out.push({ x: wx, y: wy, z: wz, seed });
    }
  }
  return out;
}

/**
 * Collect fluttering moth clusters under high-mast lamps (dead/destroyed lamps excluded).
 */
export function collectHighMastLampMoths(
  staticProps: readonly PropInstanceLike[] | null | undefined,
  bounds: CullBounds | null | undefined,
  isWorldVisible?: ((wx: number, wz: number) => boolean) | null,
  sampleTerrainHeight?: ((wx: number, wz: number) => number) | null
): LampMothCluster[] {
  return fillHighMastLampMoths(null, staticProps, bounds, [], null, null, isWorldVisible, sampleTerrainHeight);
}

function tryPushSkyDroneOrbit(
  out: SkyDroneOrbit[],
  pool: SkyDroneOrbit[] | null,
  sim: RenderSimulationLike | null | undefined,
  ctx: RendererContext | null,
  isWorldVisible: ((wx: number, wz: number) => boolean) | null | undefined,
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number,
  minDistSq: number,
  cx: number,
  cy: number,
  cz: number,
  rx: number,
  rz: number,
  speed: number,
  seed: number
): void {
  if (out.length >= 10) return;
  if (cx < minX || cx > maxX || cz < minZ || cz > maxZ) return;
  if (ctx ? !ctx._isWorldVisible(sim, cx, cz) : isWorldVisible && !isWorldVisible(cx, cz)) return;
  for (let i = 0; i < out.length; i++) {
    const dx = cx - out[i].cx;
    const dz = cz - out[i].cz;
    if (dx * dx + dz * dz < minDistSq) return;
  }
  const idx = out.length;
  if (pool) {
    let slot = pool[idx];
    if (!slot) {
      slot = { cx, cy, cz, rx, rz, speed, seed };
      pool[idx] = slot;
    } else {
      slot.cx = cx;
      slot.cy = cy;
      slot.cz = cz;
      slot.rx = rx;
      slot.rz = rz;
      slot.speed = speed;
      slot.seed = seed;
    }
    out[idx] = slot;
  } else {
    out.push({ cx, cy, cz, rx, rz, speed, seed });
  }
}

function fillIndustrialSkyDrones(
  sim: RenderSimulationLike | null | undefined,
  staticProps: readonly PropInstanceLike[] | null | undefined,
  bounds: CullBounds | null | undefined,
  out: SkyDroneOrbit[],
  pool: SkyDroneOrbit[] | null,
  ctx: RendererContext | null,
  isWorldVisible?: ((wx: number, wz: number) => boolean) | null,
  sampleTerrainHeight?: ((wx: number, wz: number) => number) | null
): SkyDroneOrbit[] {
  out.length = 0;
  const minX = bounds ? bounds.minX - 10 : -1e9;
  const maxX = bounds ? bounds.maxX + 10 : 1e9;
  const minZ = bounds ? bounds.minZ - 10 : -1e9;
  const maxZ = bounds ? bounds.maxZ + 10 : 1e9;
  const minDistSq = 10.0 * 10.0;

  const sites = (
    sim?.map as { sceneSites?: Array<{ kitId?: string; state?: string; x?: number; z?: number }> } | null | undefined
  )?.sceneSites;
  if (Array.isArray(sites)) {
    for (let i = 0; i < sites.length && out.length < 10; i++) {
      const s = sites[i];
      if (!s || s.state === 'abandoned' || typeof s.x !== 'number' || typeof s.z !== 'number') continue;
      if (!INDUSTRIAL_KIT_RE.test(String(s.kitId || ''))) continue;
      const gy = ctx ? ctx.sampleTerrainHeight(s.x, s.z) : sampleTerrainHeight ? sampleTerrainHeight(s.x, s.z) : 0;
      tryPushSkyDroneOrbit(
        out,
        pool,
        sim,
        ctx,
        isWorldVisible,
        minX,
        maxX,
        minZ,
        maxZ,
        minDistSq,
        s.x,
        gy + 5.2 + (i % 3) * 0.65,
        s.z,
        4.2 + (i % 3) * 1.1,
        3.4 + ((i + 1) % 3) * 1.0,
        0.48 + (i % 4) * 0.08,
        i * 1.91 + s.x * 0.05
      );
    }
  }

  if (Array.isArray(staticProps) && staticProps.length > 0) {
    const drones = getAmbientPropSources(staticProps).skyDrones;
    for (let k = 0; k < drones.length && out.length < 10; k++) {
      const { prop: p, index: i } = drones[k];
      if (p.state === 'destroyed' || isDeadPropColorStyle(p.colorStyle)) continue;
      const wx = p.x ?? p.wx ?? ((p.tx ?? 0) + 0.5) * TILE_SIZE;
      const wz = p.z ?? p.wz ?? ((p.tz ?? 0) + 0.5) * TILE_SIZE;
      const gy =
        typeof p.y === 'number' && Number.isFinite(p.y)
          ? p.y
          : ctx
            ? ctx.sampleTerrainHeight(wx, wz)
            : sampleTerrainHeight
              ? sampleTerrainHeight(wx, wz)
              : 0;
      tryPushSkyDroneOrbit(
        out,
        pool,
        sim,
        ctx,
        isWorldVisible,
        minX,
        maxX,
        minZ,
        maxZ,
        minDistSq,
        wx,
        gy + 5.6,
        wz,
        3.2,
        2.6,
        0.55,
        p.seed ?? i * 2.37
      );
    }
  }
  return out;
}

/**
 * Collect animated skyDrone orbit anchors around landfill and industrial scenes (and live skyDrone props).
 */
export function collectIndustrialSkyDrones(
  sim: RenderSimulationLike | null | undefined,
  staticProps: readonly PropInstanceLike[] | null | undefined,
  bounds: CullBounds | null | undefined,
  isWorldVisible?: ((wx: number, wz: number) => boolean) | null,
  sampleTerrainHeight?: ((wx: number, wz: number) => number) | null
): SkyDroneOrbit[] {
  return fillIndustrialSkyDrones(sim, staticProps, bounds, [], null, null, isWorldVisible, sampleTerrainHeight);
}

export const fxDronesAndTrafficMethods = {
  _pushDroneSwarmFx(
    this: RendererContext,
    sim: RenderSimulationLike | null | undefined,
    camera: CameraLike,
    time: number,
    alpha: number,
    fxBounds: CullBounds
  ): void {
    // 2c. Live Returning Drone Swarms (sim.activeSwarms — outbound stream, attacking swirl, returning stream)
    const activeSwarms = sim?.activeSwarms || [];
    if (activeSwarms.length === 0) return;

    const { minX: fxMinX, maxX: fxMaxX, minZ: fxMinZ, maxZ: fxMaxZ } = fxBounds;
    const buildings = sim?.buildings || [];
    const units = sim?.units || [];

    for (let i = 0; i < activeSwarms.length; i++) {
      const sw = activeSwarms[i];
      if (!sw || (sw.count ?? 0) <= 0) continue;
      const swx = lerp(sw.prevX ?? sw.x ?? 0, sw.x ?? 0, alpha);
      const swz = lerp(sw.prevZ ?? sw.z ?? 0, sw.z ?? 0, alpha);
      const fallbackY = this.sampleTerrainHeight(swx, swz) + 1.4;
      const swy = lerp(sw.prevY ?? sw.y ?? fallbackY, sw.y ?? fallbackY, alpha);
      if (swx + 6 < fxMinX || swx - 6 > fxMaxX || swz + 6 < fxMinZ || swz - 6 > fxMaxZ) continue;
      if (!this._isFriendlyTeam(sim, sw.team) && !this._isWorldVisible(sim, swx, swz)) continue;

      const swFaction = sw.faction || strVal(sim?.teams?.[sw.team]?.faction) || 'ironbloom';
      const fPal = this._getFactionFxPalette(swFaction);
      const phase = sw.phase || 'outbound';

      // Resolve heading vector for outbound / returning streams
      let dirX = 0,
        dirY = 0,
        dirZ = 1;
      let hasLauncherPos = false;
      let lx = 0,
        ly = 0,
        lz = 0;
      if (phase === 'returning') {
        const list = sw.launcherIsBuilding ? buildings : units;
        for (let j = 0; j < list.length; j++) {
          const e = list[j] as RenderEntityData | undefined;
          if (e && e.id === sw.launcherId && !e.dead && (e.hp === undefined || e.hp > 0)) {
            lx = e.x ?? 0;
            lz = e.z ?? 0;
            ly = (e.y ?? this.sampleTerrainHeight(lx, lz)) + 1.3;
            hasLauncherPos = true;
            break;
          }
        }
        if (hasLauncherPos) {
          const dx = lx - swx;
          const dy = ly - swy;
          const dz = lz - swz;
          const dLen = Math.hypot(dx, dy, dz) || 1;
          dirX = dx / dLen;
          dirY = dy / dLen;
          dirZ = dz / dLen;
          // Subtle docking pulse on parent carrier/hive as surviving drones return home
          if (dLen < 4.5) {
            const dockFade = clamp(1.0 - dLen / 4.5, 0.15, 0.9);
            const rr = 0.7 + 0.4 * Math.sin(time * 12.0 + i);
            const py = ly - 0.5;
            this._pushFxQuadRaw(
              lx - rr,
              py,
              lz - rr,
              lx + rr,
              py,
              lz - rr,
              lx + rr,
              py,
              lz + rr,
              lx - rr,
              py,
              lz + rr,
              fPal.core[0],
              fPal.core[1],
              fPal.core[2],
              1.7,
              dockFade * 0.65,
              3.0,
              1
            );
          }
        }
      } else {
        const dx = (sw.targetX ?? swx) - swx;
        const dz = (sw.targetZ ?? swz) - swz;
        const dLen = Math.hypot(dx, dz) || 1;
        dirX = dx / dLen;
        dirY = 0;
        dirZ = dz / dLen;
      }

      // Right-hand perpendicular vector for formation spread
      const perpX = -dirZ;
      const perpZ = dirX;
      const swCount = sw.count ?? 0;
      const droneVisCount = Math.min(36, Math.max(1, Math.round(swCount)));
      const densityFrac = clamp(swCount / Math.max(1, sw.maxCount || 24), 0.25, 1.0);

      // Subtle dark swarm cloud halo
      const haloR = (phase === 'attacking' ? 1.35 : 0.95) * (0.65 + 0.45 * densityFrac);
      this._pushBillboardQuad(swx, swy, swz, haloR, haloR, camera, PALETTE.ink, 0.0, 0.24 * densityFrac, 2.0);

      for (let k = 0; k < droneVisCount; k++) {
        const seed = (sw.id || i) * 13.7 + k * 2.39996;
        let ox: number, oy: number, oz: number;
        let trailDx: number, trailDy: number, trailDz: number;

        if (phase === 'attacking') {
          const ang = time * (16.5 + (k % 4) * 2.6) + seed;
          const orbitR = 0.42 + ((k * 0.37) % 1.15);
          ox = swx + Math.cos(ang) * orbitR;
          oy = swy + Math.sin(ang * 1.45 + k) * 0.55;
          oz = swz + Math.sin(ang * 1.12 + k * 0.6) * orbitR;
          // Tangent velocity streak while darting around target
          trailDx = -Math.sin(ang) * 0.42;
          trailDy = Math.cos(ang * 1.45 + k) * 0.16;
          trailDz = Math.cos(ang * 1.12 + k * 0.6) * 0.42;
        } else {
          const along = (k / Math.max(1, droneVisCount - 1) - 0.5) * 1.9;
          const ang = time * (11.0 + (k % 3) * 2.0) + seed;
          const lateral = Math.cos(ang) * (0.28 + (k % 5) * 0.16);
          const vert = Math.sin(ang * 1.3 + k) * (0.24 + (k % 3) * 0.12);
          ox = swx + dirX * along + perpX * lateral;
          oy = swy + dirY * along + vert;
          oz = swz + dirZ * along + perpZ * lateral;
          const trailLen = phase === 'returning' ? 0.52 : 0.46;
          trailDx = dirX * trailLen;
          trailDy = dirY * trailLen;
          trailDz = dirZ * trailLen;
        }

        const trailCol = phase === 'returning' ? fPal.core : fPal.trail;
        const glintCol = k % 3 === 0 ? fPal.core : fPal.primary;
        this._pushGroundLine(
          ox - trailDx,
          oy - trailDy,
          oz - trailDz,
          ox,
          oy,
          oz,
          0.034,
          trailCol,
          1.65,
          phase === 'returning' ? 0.78 : 0.88,
          0
        );
        this._pushBillboardQuad(ox, oy, oz, 0.135, 0.135, camera, PALETTE.ink, 0.0, 0.94, 5.0);
        this._pushBillboardQuad(ox, oy + 0.02, oz, 0.095, 0.095, camera, glintCol, 2.0, 0.94, 1.0);

        // Micro-spark flash pops during attacking attrition
        if (phase === 'attacking' && k % 5 === 0 && Math.sin(time * 28.0 + seed) > 0.78) {
          this._pushBillboardQuad(ox, oy, oz, 0.34, 0.34, camera, PALETTE.fx.explosionCore, 2.4, 0.95, 1.0);
        }
      }
    }
  },

  _pushRepairDroneFx(
    this: RendererContext,
    sim: RenderSimulationLike | null | undefined,
    camera: CameraLike,
    time: number,
    alpha: number,
    fxBounds: CullBounds
  ): void {
    // 2d. Autonomous Base Repair Depot Drones & Self-Repair Micro-Drones
    const repairDrones = sim?.repairDrones || [];
    const fxMinX = fxBounds.minX;
    const fxMaxX = fxBounds.maxX;
    const fxMinZ = fxBounds.minZ;
    const fxMaxZ = fxBounds.maxZ;
    let flightStates = repairDroneFlightByCtx.get(this);
    if (!flightStates) {
      flightStates = new Map();
      repairDroneFlightByCtx.set(this, flightStates);
    }
    const simTime = (sim?.time ?? 0) + alpha * SIM_DT;
    _repairDroneOptsScratch.particleScale = this.perfRelief?.particleScale ?? 1.0;
    _repairDroneOptsScratch.reducedMotion = isRenderReducedMotion(this);
    _repairDroneOptsScratch.coreColor = DRONE_CORE_DEFAULT;
    for (let i = 0; i < repairDrones.length; i++) {
      const dr = repairDrones[i];
      if (!dr || dr.hp <= 0) continue;
      const dx = lerp(dr.prevX ?? dr.x ?? 0, dr.x ?? 0, alpha);
      const dz = lerp(dr.prevZ ?? dr.z ?? 0, dr.z ?? 0, alpha);
      const groundY = this.sampleTerrainHeight(dx, dz);
      const fallbackY = groundY + (dr.hoverHeight || 2.4);
      const dy = lerp(dr.prevY ?? dr.y ?? fallbackY, dr.y ?? fallbackY, alpha);
      if (dx + 6 < fxMinX || dx - 6 > fxMaxX || dz + 6 < fxMinZ || dz - 6 > fxMaxZ) continue;
      if (!this._isFriendlyTeam(sim, dr.team) && !this._isWorldVisible(sim, dx, dz)) continue;

      const id = numVal(dr.id, -1 - i);
      let flight = flightStates.get(id);
      if (!flight) {
        const yaw = dr.yaw || 0;
        flight = createRepairDroneFlightState(simTime, Math.sin(yaw), Math.cos(yaw));
        flightStates.set(id, flight);
      }
      flight.seenAt = time;
      _repairStepOptsScratch.x = dr.x ?? dx;
      _repairStepOptsScratch.z = dr.z ?? dz;
      _repairStepOptsScratch.prevX = dr.prevX ?? dr.x ?? dx;
      _repairStepOptsScratch.prevZ = dr.prevZ ?? dr.z ?? dz;
      _repairStepOptsScratch.simTime = simTime;
      _repairStepOptsScratch.seed = (Math.abs(id) % 97) / 97;
      stepRepairDroneFlight(flight, _repairStepOptsScratch);

      const fName = strVal(sim?.teams?.[dr.team]?.faction) || 'ironbloom';
      _repairDroneOptsScratch.coreColor = this._getFactionFxPalette(fName).core || DRONE_CORE_DEFAULT;
      const beamX = dr.beamX ?? dx;
      const beamZ = dr.beamZ ?? dz;
      const weldGroundY = this.sampleTerrainHeight(beamX, beamZ);
      _repairDroneInputScratch.id = id;
      _repairDroneInputScratch.x = dx;
      _repairDroneInputScratch.y = dy;
      _repairDroneInputScratch.z = dz;
      _repairDroneInputScratch.groundY = groundY;
      _repairDroneInputScratch.phase = dr.phase || 'outbound';
      _repairDroneInputScratch.hitFlash = dr.hitFlash || 0;
      _repairDroneInputScratch.beamActive = Boolean(dr.beamActive && dr.beamX !== undefined && dr.beamZ !== undefined);
      _repairDroneInputScratch.beamX = beamX;
      _repairDroneInputScratch.beamY = dr.beamY ?? weldGroundY + 0.8;
      _repairDroneInputScratch.beamZ = beamZ;
      _repairDroneInputScratch.weldGroundY = weldGroundY;
      _repairDroneInputScratch.flight = flight;
      pushDepotRepairDroneFx(this, camera, time, _repairDroneInputScratch, _repairDroneOptsScratch);
    }
    // Forget drones that died or left view a while ago (render memory only)
    if (flightStates.size > 0) {
      for (const [id, st] of flightStates) {
        if (time - st.seenAt > REPAIR_FLIGHT_FORGET_SEC || st.seenAt > time) flightStates.delete(id);
      }
    }

    const unitRepairDrones = sim?.unitRepairDrones || [];
    for (let i = 0; i < unitRepairDrones.length; i++) {
      const dr = unitRepairDrones[i];
      if (!dr || dr.hp <= 0) continue;
      const dx = lerp(dr.prevX ?? dr.x ?? 0, dr.x ?? 0, alpha);
      const dz = lerp(dr.prevZ ?? dr.z ?? 0, dr.z ?? 0, alpha);
      const fallbackY = this.sampleTerrainHeight(dx, dz) + 0.75;
      const dy = lerp(dr.prevY ?? dr.y ?? fallbackY, dr.y ?? fallbackY, alpha);
      if (dx + 3 < fxMinX || dx - 3 > fxMaxX || dz + 3 < fxMinZ || dz - 3 > fxMaxZ) continue;
      if (!this._isFriendlyTeam(sim, numVal(dr.team, 0)) && !this._isWorldVisible(sim, dx, dz)) continue;

      const fName = strVal(sim?.teams?.[dr.team]?.faction) || 'ironbloom';
      const etherealCol =
        fName === 'chitin'
          ? DRONE_ETHEREAL_CHITIN
          : fName === 'glassbone'
            ? DRONE_ETHEREAL_GLASSBONE
            : DRONE_ETHEREAL_DEFAULT;
      const coreCol = fName === 'chitin' ? DRONE_CORE_CHITIN : DRONE_CORE_DEFAULT;
      const yaw = dr.yaw || 0;
      const bx = dr.beamX ?? dx;
      const by = dr.beamY ?? dy - 0.35;
      const bz = dr.beamZ ?? dz;

      pushMicroDroneFx(
        this,
        camera,
        time,
        dx,
        dy,
        dz,
        bx,
        by,
        bz,
        Math.sin(yaw),
        Math.cos(yaw),
        coreCol,
        etherealCol,
        Boolean(dr.beamActive),
        dr.orbitSeed ?? i * 0.37,
        dr.hitFlash || 0,
        1.0
      );
    }

    const buildings = sim?.buildings || [];
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i] as RenderEntityData | undefined;
      if (!b || !b.selfRepairActive || (b.hp ?? 0) <= 0) continue;
      const bType = strVal(b.type);
      const bDef = BUILDINGS[bType] || { w: 2, h: 2 };
      const rx = (b.w ?? bDef.w) * TILE_SIZE * 0.44 + 0.4;
      const rz = (b.h ?? bDef.h) * TILE_SIZE * 0.44 + 0.4;
      const cullPad = Math.max(rx, rz) + 2.0;
      const bx = b.x ?? 0;
      const bz = b.z ?? 0;
      if (bx + cullPad < fxMinX || bx - cullPad > fxMaxX || bz + cullPad < fxMinZ || bz - cullPad > fxMaxZ) continue;
      if (!this._isFriendlyTeam(sim, numVal(b.team, 0)) && !this._isWorldVisible(sim, bx, bz)) continue;
      const by = (optNum(b.y) ?? this.sampleTerrainHeight(bx, bz)) + 1.25;
      const bDroneCount = Math.max(2, Math.min(3, Math.round(Math.max(b.w ?? 2, b.h ?? 2))));
      for (let d = 0; d < bDroneCount; d++) {
        const seed = numVal(b.id, i) * 1.7 + d * 2.094;
        const tLoc = time * (1.85 + d * 0.35) + seed;
        const mx = bx + Math.cos(tLoc) * rx + Math.sin(tLoc * 2.3) * 0.25;
        const mz = bz + Math.sin(tLoc * 0.92) * rz + Math.cos(tLoc * 1.9) * 0.25;
        const my = by + 0.72 + Math.sin(tLoc * 2.4) * 0.22;
        const vxDir = -Math.sin(tLoc) * rx;
        const vzDir = Math.cos(tLoc * 0.92) * rz;
        const weldOn = Math.sin(tLoc * 1.3 + d) > -0.25;
        pushMicroDroneFx(
          this,
          camera,
          time,
          mx,
          my,
          mz,
          bx + Math.cos(tLoc) * rx * 0.55,
          by + 0.2,
          bz + Math.sin(tLoc * 0.92) * rz * 0.55,
          vxDir,
          vzDir,
          DRONE_CORE_DEFAULT,
          DRONE_ETHEREAL_DEFAULT,
          weldOn,
          (seed * 0.19) % 1,
          0,
          1.15
        );
      }
    }
  },

  _pushAlertPingsFx(
    this: RendererContext,
    sim: RenderSimulationLike | null | undefined,
    camera: CameraLike,
    time: number,
    fxBounds: CullBounds
  ): void {
    // 2e. 3D Battlefield Tactical Radar Alert Ping Markers (sim.alertPings)
    const alertPings = sim?.alertPings || [];
    const fxMinX = fxBounds.minX;
    const fxMaxX = fxBounds.maxX;
    const fxMinZ = fxBounds.minZ;
    const fxMaxZ = fxBounds.maxZ;
    for (let i = 0; i < alertPings.length; i++) {
      const p = alertPings[i];
      if (!p) continue;
      const life = p.life ?? 1.0;
      if (life <= 0) continue;
      const px = p.x ?? p.wx ?? 0;
      const pz = p.z ?? p.wz ?? 0;
      if (px + 10 < fxMinX || px - 10 > fxMaxX || pz + 10 < fxMinZ || pz - 10 > fxMaxZ) continue;
      const py = this.sampleTerrainHeight(px, pz) + 0.14;
      const fade = clamp(life < 1.0 ? life : 1.0, 0, 1);
      const kind = p.kind || 'enemy';
      const col =
        kind === 'attack' || kind === 'enemy'
          ? ALERT_ATTACK_COL
          : kind === 'unit_attack'
            ? ALERT_UNIT_ATTACK_COL
            : kind === 'superweapon'
              ? ALERT_SUPER_COL
              : ALERT_INFO_COL;
      const colCore = kind === 'superweapon' ? ALERT_INFO_COL : ALERT_CORE_DEFAULT;

      // One thin ring that grows out from the alert spot, a short faint beam and a small dot. Kept small and dim
      // so the alert reads at a glance without covering the units and buildings under it.
      const phase = (time * ALERT_PING.ringSpeed + i * 0.31) % 1;
      const rr = ALERT_PING.ringMinRadius + phase * (ALERT_PING.ringMaxRadius - ALERT_PING.ringMinRadius);
      const ra = (1.0 - phase) * ALERT_PING.ringAlpha * fade;
      this._pushFxQuadRaw(
        px - rr,
        py,
        pz - rr,
        px + rr,
        py,
        pz - rr,
        px + rr,
        py,
        pz + rr,
        px - rr,
        py,
        pz + rr,
        col[0],
        col[1],
        col[2],
        ALERT_PING.emissive,
        ra,
        3.0,
        1
      );
      const pulse = 0.8 + 0.2 * Math.sin(time * 6.0 + i * 1.9);
      this._pushVerticalColumn(
        px,
        py,
        pz,
        ALERT_PING.beamHeight,
        ALERT_PING.beamHalfWidth * pulse,
        camera,
        col,
        ALERT_PING.emissive,
        ALERT_PING.beamAlpha * fade
      );
      const dot = ALERT_PING.dotSize * pulse;
      this._pushBillboardQuad(
        px,
        py + ALERT_PING.dotHeight,
        pz,
        dot,
        dot,
        camera,
        colCore,
        ALERT_PING.emissive,
        ALERT_PING.dotAlpha * fade,
        1.0
      );
    }
  },

  _pushTrafficLightTrailsFx(
    this: RendererContext,
    sim: RenderSimulationLike | null | undefined,
    camera: CameraLike
  ): void {
    // Solarpunk maps use soaring bird flocks & golden pollen/bioluminescent spores instead of neon traffic streaks
    if (isSolarpunkMap(sim?.map || this.map)) return;

    // 4b. Slim Blade-Runner Hover-Car & Ground-Car Light Trails (camera-culled to zero off-screen FX cost)
    const trafficScale = getEffectiveTrafficScale(this.perfRelief);
    if (trafficScale <= 0.01) return;
    const scaleTraffic = trafficScale < 0.999;
    const ambBounds = this._ambientCullBounds || this._computeAmbientCullBounds(camera);
    const { minX: cMinX, maxX: cMaxX, minZ: cMinZ, maxZ: cMaxZ } = ambBounds;
    const hoverTraffic = sim?.hoverTraffic || [];
    for (let i = 0; i < hoverTraffic.length; i++) {
      if (scaleTraffic && Math.floor((i + 1) * trafficScale) <= Math.floor(i * trafficScale)) continue;
      const car = hoverTraffic[i];
      if (!car) continue;
      if (car.x < cMinX || car.x > cMaxX || car.z < cMinZ || car.z > cMaxZ) continue;
      if (!this._isWorldVisible(sim, car.x, car.z)) continue;
      const sc = car.scale ?? 1.0;
      const tier = car.tier ?? 1;
      const vx = car.vx || 0;
      const vz = car.vz || 0;
      const spd = Math.hypot(vx, vz);
      const fx = spd > 0.01 ? vx / spd : Math.sin(car.yaw || 0);
      const fz = spd > 0.01 ? vz / spd : Math.cos(car.yaw || 0);
      const rx = -fz;
      const rz = fx;
      const ty = (car.y ?? 4.0) + 0.015 * sc;
      const side = 0.066 * sc;
      const backStart = 0.23 * sc;
      const tailLen = (0.72 + tier * 0.28 + Math.min(spd * 0.055, 0.95)) * sc;
      const frontStart = 0.24 * sc;
      const headLen = (0.42 + tier * 0.1) * sc;
      const tailHalfW = 0.022 * sc;
      const headHalfW = 0.017 * sc;
      const tailCol = TAIL_PALETTE[(((car.colorStyle ?? i) % 3) + 3) % 3];
      const headCol = HEAD_PALETTE[(((car.colorStyle ?? i) % 2) + 2) % 2];

      for (let s = -1; s <= 1; s += 2) {
        const sx = rx * side * s;
        const sz = rz * side * s;
        // Razor-slim twin taillight ribbons behind miniature thrusters
        this._pushGroundLine(
          car.x + sx - fx * backStart,
          ty,
          car.z + sz - fz * backStart,
          car.x + sx - fx * (backStart + tailLen),
          ty,
          car.z + sz - fz * (backStart + tailLen),
          tailHalfW,
          tailCol,
          2.0,
          0.78,
          0
        );
        // Slim twin forward headlight beams
        this._pushGroundLine(
          car.x + sx * 0.78 + fx * frontStart,
          ty,
          car.z + sz * 0.78 + fz * frontStart,
          car.x + sx * 0.78 + fx * (frontStart + headLen),
          ty,
          car.z + sz * 0.78 + fz * (frontStart + headLen),
          headHalfW,
          headCol,
          1.6,
          0.42,
          0
        );
      }
    }

    // Crisp miniature headlight glint & slim red taillight streaks for visible ground traffic
    const groundTraffic = sim?.groundTraffic || [];
    for (let i = 0; i < groundTraffic.length; i++) {
      if (scaleTraffic && Math.floor((i + 1) * trafficScale) <= Math.floor(i * trafficScale)) continue;
      const car = groundTraffic[i];
      if (!car || car.alive === false) continue;
      if (car.x < cMinX || car.x > cMaxX || car.z < cMinZ || car.z > cMaxZ) continue;
      if (!this._isWorldVisible(sim, car.x, car.z)) continue;
      const sc = car.scale ?? 1.0;
      const yaw = car.yaw || 0;
      const fx = Math.sin(yaw);
      const fz = Math.cos(yaw);
      const rx = -fz;
      const rz = fx;
      const gy = (car.y !== undefined ? car.y : this.sampleTerrainHeight(car.x, car.z)) + 0.068 * sc;
      const side = 0.056 * sc;
      const nose = 0.205 * sc;
      const rear = 0.205 * sc;
      const headLen = 0.28 * sc;
      const tailLen = 0.34 * sc;
      const headCol = ((car.colorStyle ?? i) & 1) === 0 ? G_HEAD_WARM : G_HEAD_CYAN;

      for (let s = -1; s <= 1; s += 2) {
        const sx = rx * side * s;
        const sz = rz * side * s;
        this._pushGroundLine(
          car.x + sx + fx * nose,
          gy,
          car.z + sz + fz * nose,
          car.x + sx + fx * (nose + headLen),
          gy,
          car.z + sz + fz * (nose + headLen),
          0.015 * sc,
          headCol,
          1.75,
          0.54,
          0
        );
        this._pushGroundLine(
          car.x + sx - fx * rear,
          gy,
          car.z + sz - fz * rear,
          car.x + sx - fx * (rear + tailLen),
          gy,
          car.z + sz - fz * (rear + tailLen),
          0.016 * sc,
          G_TAIL_RED,
          2.0,
          0.66,
          0
        );
      }
    }
  },

  _pushAmbientLifeFx(
    this: RendererContext,
    sim: RenderSimulationLike | null | undefined,
    camera: CameraLike,
    time: number,
    fxBounds: CullBounds
  ): void {
    if (!isAmbientLifeEnabled(this.perfRelief)) return;

    if (isSolarpunkMap(sim?.map || this.map)) {
      const nightAmt = clamp(this._envUniforms?.night ?? 0, 0, 1);
      const dayWeight = clamp(1.0 - nightAmt * 1.15, 0, 1);
      const trafficScale = getEffectiveTrafficScale(this.perfRelief);
      const reducedMotion = isRenderReducedMotion(this);
      const animTime = reducedMotion ? time * 0.25 : time;

      // 1. Daytime soaring white bird flocks gliding high over canals & plazas (ref01_daylight_overview)
      if (dayWeight > 0.02) {
        const birds = collectSolarpunkBirdFlocks(
          this.mapWorldSize || 384,
          fxBounds,
          time,
          nightAmt,
          trafficScale,
          reducedMotion,
          (wx, wz) => this._isWorldVisible(sim, wx, wz),
          (wx, wz) => this.sampleTerrainHeight(wx, wz)
        );
        const birdAlpha = 0.92 * dayWeight;
        for (let i = 0; i < birds.length; i++) {
          const bd = birds[i];
          const rightX = -bd.dirZ;
          const rightZ = bd.dirX;
          const span = 0.44 * bd.scale;
          const sweep = 0.2 * bd.scale;
          const lx = bd.x - rightX * span - bd.dirX * sweep;
          const lz = bd.z - rightZ * span - bd.dirZ * sweep;
          const rx = bd.x + rightX * span - bd.dirX * sweep;
          const rz = bd.z + rightZ * span - bd.dirZ * sweep;
          const tipY = bd.y + bd.wingLift;

          // Subtle ink shadow-edge under wings for Moebius / Ligne-Claire crispness
          this._pushGroundLine(
            bd.x + bd.dirX * 0.14 * bd.scale,
            bd.y - 0.03,
            bd.z + bd.dirZ * 0.14 * bd.scale,
            lx,
            tipY - 0.03,
            lz,
            0.075 * bd.scale,
            SP_BIRD_SHADOW,
            0.0,
            birdAlpha * 0.48,
            0
          );
          this._pushGroundLine(
            bd.x + bd.dirX * 0.14 * bd.scale,
            bd.y - 0.03,
            bd.z + bd.dirZ * 0.14 * bd.scale,
            rx,
            tipY - 0.03,
            rz,
            0.075 * bd.scale,
            SP_BIRD_SHADOW,
            0.0,
            birdAlpha * 0.48,
            0
          );
          // Crisp white swept gull/swallow wings
          this._pushGroundLine(
            bd.x + bd.dirX * 0.16 * bd.scale,
            bd.y,
            bd.z + bd.dirZ * 0.16 * bd.scale,
            lx,
            tipY,
            lz,
            0.056 * bd.scale,
            SP_BIRD_WHITE,
            0.25,
            birdAlpha,
            0
          );
          this._pushGroundLine(
            bd.x + bd.dirX * 0.16 * bd.scale,
            bd.y,
            bd.z + bd.dirZ * 0.16 * bd.scale,
            rx,
            tipY,
            rz,
            0.056 * bd.scale,
            SP_BIRD_WHITE,
            0.25,
            birdAlpha,
            0
          );
        }
      }

      // 2. Daytime sunlit golden pollen motes crossfading smoothly into twilight golden-amber (#efc56a)
      //    & aquamarine (#48bfb4) bioluminescent fireflies / canopy spores (ref02_twilight_overview_v2)
      const { minX, maxX, minZ, maxZ } = fxBounds;
      const mapSize = this.map?.size ?? 192;
      const stepTiles = trafficScale < 0.6 ? 12 : 9;
      const tMinX = latticeStart(Math.floor(minX / TILE_SIZE), stepTiles);
      const tMaxX = Math.min(mapSize - 3, Math.ceil(maxX / TILE_SIZE));
      const tMinZ = latticeStart(Math.floor(minZ / TILE_SIZE), stepTiles);
      const tMaxZ = Math.min(mapSize - 3, Math.ceil(maxZ / TILE_SIZE));
      const biomes = (sim?.map as { biomes?: Uint8Array } | null | undefined)?.biomes;

      let moteBudget = Math.max(12, Math.round(48 * clamp(trafficScale, 0.3, 1)));
      for (let tz = tMinZ; tz <= tMaxZ && moteBudget > 0; tz += stepTiles) {
        for (let tx = tMinX; tx <= tMaxX && moteBudget > 0; tx += stepTiles) {
          const cellSeed = tx * 0.73 + tz * 1.19;
          const baseWx = (tx + 0.5) * TILE_SIZE;
          const baseWz = (tz + 0.5) * TILE_SIZE;
          if (!this._isWorldVisible(sim, baseWx, baseWz)) continue;
          const gy = this.sampleTerrainHeight(baseWx, baseWz);
          const tileBiome = biomes ? biomes[tz * mapSize + tx] : 0;
          const isWaterOrGarden = tileBiome === 3 || tileBiome === 6 || tileBiome === 7;
          const countHere = isWaterOrGarden ? 3 : 2;

          for (let m = 0; m < countHere && moteBudget > 0; m++) {
            moteBudget--;
            const seed = cellSeed + m * 2.17;
            const driftX = Math.sin(animTime * (0.42 + (m % 3) * 0.14) + seed * 1.7) * 2.4;
            const driftZ = Math.cos(animTime * (0.38 + (m % 2) * 0.16) + seed * 2.3) * 2.4;
            const wx = baseWx + driftX;
            const wz = baseWz + driftZ;
            const wy = gy + 0.55 + ((seed * 1.37) % 2.1) + Math.sin(animTime * 1.25 + seed * 3.1) * 0.38;

            const pulse = 0.52 + 0.48 * Math.sin(animTime * (1.8 + (m % 3) * 0.55) + seed * 4.3);
            const useAqua = (isWaterOrGarden && m % 2 === 0) || (m === 1 && ((tx + tz) & 1) === 0);
            const twilightCol = useAqua ? SP_SPORE_AQUA : SP_FIREFLY_AMBER;
            _spMoteColScratch[0] = lerp(SP_POLLEN_GOLD[0], twilightCol[0], nightAmt);
            _spMoteColScratch[1] = lerp(SP_POLLEN_GOLD[1], twilightCol[1], nightAmt);
            _spMoteColScratch[2] = lerp(SP_POLLEN_GOLD[2], twilightCol[2], nightAmt);
            const sz = lerp(0.085, 0.135, nightAmt) * (0.85 + 0.3 * pulse);
            const emissive = lerp(0.45, 1.75, nightAmt) * pulse;
            const alpha = lerp(0.42, 0.88, nightAmt) * (0.65 + 0.35 * pulse);
            this._pushBillboardQuad(wx, wy, wz, sz, sz, camera, _spMoteColScratch, emissive, alpha, 1.0);
          }
        }
      }

      // 3. Extra bioluminescent canopy spores & lantern fireflies hovering around Solarpunk botanical/lamp props at twilight
      if (nightAmt > 0.08 && Array.isArray(this.staticProps) && this.staticProps.length > 0) {
        let bioProps = 0;
        for (let i = 0; i < this.staticProps.length && bioProps < 16; i++) {
          const p = this.staticProps[i];
          if (!p || p.state === 'destroyed' || isDeadPropColorStyle(p.colorStyle)) continue;
          if (!SOLARPUNK_BIO_ANCHOR_PROPS.has(p.type)) continue;
          const px = p.x ?? p.wx ?? ((p.tx ?? 0) + 0.5) * TILE_SIZE;
          const pz = p.z ?? p.wz ?? ((p.tz ?? 0) + 0.5) * TILE_SIZE;
          if (px < minX || px > maxX || pz < minZ || pz > maxZ) continue;
          if (!this._isWorldVisible(sim, px, pz)) continue;
          bioProps++;
          const baseY = typeof p.y === 'number' && Number.isFinite(p.y) ? p.y : this.sampleTerrainHeight(px, pz);
          const isCanopy = p.type === 'spSupertreeTower' || p.type === 'spBanyanGrove' || p.type === 'spLotusReedBed';
          const hBase = p.type === 'spSupertreeTower' ? 4.2 : isCanopy ? 2.0 : 1.4;
          const seed = p.seed ?? i * 1.91;
          for (let k = 0; k < 3; k++) {
            const ph = seed + k * 2.094;
            const ang = animTime * (0.75 + k * 0.22) + ph;
            const rad = 0.75 + (k % 2) * 0.65;
            const fx = px + Math.cos(ang) * rad;
            const fz = pz + Math.sin(ang * 0.88) * rad;
            const fy = baseY + hBase + Math.sin(animTime * 1.4 + ph) * 0.42;
            const pulse = 0.55 + 0.45 * Math.sin(animTime * 2.4 + ph * 2.1);
            const col = isCanopy && k !== 0 ? SP_SPORE_AQUA : SP_FIREFLY_AMBER;
            this._pushBillboardQuad(fx, fy, fz, 0.115, 0.115, camera, col, 1.8 * pulse, nightAmt * 0.88 * pulse, 1.0);
          }
        }
      }
      return;
    }

    // 1. Dust devils spinning gently across dry open flats
    const dustDevils = fillOpenFlatDustDevils(
      sim,
      fxBounds,
      this._envUniforms?.wetness ?? 0,
      this._envUniforms?.snow ?? 0,
      _dustScratch,
      _dustPool,
      this
    );
    for (let i = 0; i < dustDevils.length; i++) {
      const dd = dustDevils[i];
      const wobbleX = Math.sin(time * 0.42 + dd.seed) * 1.4;
      const wobbleZ = Math.cos(time * 0.37 + dd.seed * 1.3) * 1.4;
      const cx = dd.x + wobbleX;
      const cz = dd.z + wobbleZ;
      for (let k = 0; k < 5; k++) {
        const lift = (time * 0.55 + k * 0.2 + dd.seed * 0.1) % 1.0;
        const ang = time * 4.8 + k * 1.256 + lift * 5.2 + dd.seed;
        const rad = dd.radius * (0.28 + lift * 0.85);
        const px = cx + Math.cos(ang) * rad;
        const pz = cz + Math.sin(ang) * rad;
        const py = dd.y + 0.15 + lift * 2.8;
        const sz = 0.24 + lift * 0.32;
        const alpha = Math.sin(lift * Math.PI) * 0.36;
        this._pushBillboardQuad(px, py, pz, sz, sz, camera, DUST_COL, 0.0, alpha, 2.0);
      }
    }

    // 2. Moths fluttering under lit high-mast lamps (stronger dusk/night)
    const nightAmt = this._envUniforms?.night ?? 0;
    const mothClusters = fillHighMastLampMoths(sim, this.staticProps, fxBounds, _mothScratch, _mothPool, this);
    const mothAlpha = 0.45 + nightAmt * 0.42;
    for (let i = 0; i < mothClusters.length; i++) {
      const mc = mothClusters[i];
      for (let m = 0; m < 4; m++) {
        const ph = mc.seed + m * 1.71;
        const t = time * (3.6 + (m % 3) * 0.85) + ph;
        const mx = mc.x + Math.sin(t) * 0.46 + Math.cos(t * 2.1) * 0.14;
        const my = mc.y - 0.12 + Math.sin(t * 1.7 + 0.6) * 0.24;
        const mz = mc.z + Math.cos(t * 0.92) * 0.46 + Math.sin(t * 1.9) * 0.14;
        this._pushBillboardQuad(mx, my, mz, 0.065, 0.065, camera, MOTH_COL, 1.4, mothAlpha, 1.0);
      }
    }

    // 3. Animated skyDrone orbits circling landfill & industrial scenes
    const skyDrones = fillIndustrialSkyDrones(sim, this.staticProps, fxBounds, _skyDroneScratch, _skyDronePool, this);
    for (let i = 0; i < skyDrones.length; i++) {
      const sd = skyDrones[i];
      const ang = time * sd.speed + sd.seed;
      const dx = sd.cx + Math.cos(ang) * sd.rx;
      const dz = sd.cz + Math.sin(ang) * sd.rz;
      const dy = sd.cy + Math.sin(time * 1.6 + sd.seed) * 0.35;
      const tx = sd.cx + Math.cos(ang - 0.14) * sd.rx;
      const tz = sd.cz + Math.sin(ang - 0.14) * sd.rz;
      const ty = sd.cy + Math.sin((time - 0.14 / sd.speed) * 1.6 + sd.seed) * 0.35;
      this._pushGroundLine(tx, ty, tz, dx, dy, dz, 0.032, CYAN_GLOW_COL, 1.85, 0.72, 0);
      this._pushBillboardQuad(dx, dy, dz, 0.18, 0.18, camera, PALETTE.ink, 0.0, 0.94, 5.0);
      const navCol = (Math.floor(time * 1.5 + i) & 1) === 0 ? CYAN_GLOW_COL : AMBER_GLOW_COL;
      this._pushBillboardQuad(dx, dy + 0.04, dz, 0.11, 0.11, camera, navCol, 2.0, 0.92, 1.0);
    }
  },
};
