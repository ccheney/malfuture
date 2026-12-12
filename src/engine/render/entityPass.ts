/**
 * Entity model lookup, articulated part animation (turrets, barrels, harvester scoops,
 * crane/radar/gate animation), renderable list building, and G-Buffer entity & MRT pass.
 */

import { prepareBreakups, resetStructureDebris } from './structuralDebris.js';
import { disposeMeshSections } from './fractureMesh.js';
import { prepareSwarmFlight } from './swarmFlight.js';
import { TILE_SIZE, clamp, lerp, lerpAngle, Mat4 } from '../math.js';
import { setStaticSampler } from '../gl.js';
import {
  canUseHardwareInstancing,
  disposeSharedPartBatches,
  drawSinglePartMesh,
  ensurePartGbufStorage,
  ensurePartOutlineStorage,
  ensurePartShadowStorage,
  flushGbufPartBatches,
  flushOutlinePartBatches,
  flushShadowPartBatches,
  getOrCreateSharedPartBatch,
  packPartGbufInstance,
  packPartOutlineInstance,
  packPartShadowInstance,
  setStandardAlphaBlend,
} from './partBatchPool.js';
import { applyDefaultPartTransform, computeNormalMat3Into, numVal, optNum, strVal } from './subRendererCommon.js';
import { PALETTE } from '../../assets/palette.js';
import { BUILDINGS, UNITS } from '../../game/config.js';
import { getRememberedScrapField } from '../../game/fogMemory.js';
import { LAUNCHPAD_STACK, parkedStackPose } from '../../game/launchpadStack.js';
import {
  computeBuildingPartTransform,
  sampleBuildingDrive,
  shouldSkipBuildingPart,
  type BuildingPartTransform,
} from './buildingAnim.js';
import type { DriveClock } from './buildingDrives.js';
import {
  isEnemySleeperHiddenToViewer,
  isEnemyUnitConcealedToViewer,
  type VisibilityBuildingLike,
  type VisibilitySimLike,
  type VisibilityUnitLike,
} from '../../game/visibilityHelpers.js';
import { isRenderReducedMotion } from './postProcess.js';
import {
  getUnitSecondaryMotion,
  getUnitVeterancyStyle,
  getUnitStealthFade,
  type UnitMotionState,
  type UnitSecondaryMotion,
} from '../wave2Renderer.js';
import {
  getUnitVisualScale,
  getFactionColors,
  encodeObjectId,
  type CameraLike,
  type CullBounds,
  type EntityPartBatch,
  type FactionColorSet,
  type ModelEntryLike,
  type ModelPartLike,
  type RenderEntityData,
  type RenderSimulationLike,
  type RenderUiStateLike,
  type RenderableItem,
  type RendererContext,
} from './programsAndBuffers.js';

interface FallbackPartDraw {
  item: RenderableItem;
  part: ModelPartLike;
  worldMat: Float32Array;
}

interface FallbackShadowDraw {
  part: ModelPartLike;
  worldMat: Float32Array;
}

interface FallbackOutlineDraw {
  part: ModelPartLike;
  worldMat: Float32Array;
  r: number;
  g: number;
  b: number;
  objectId: number;
}

const _activeGbufBatches: EntityPartBatch[] = [];
const _activeShadowBatches: EntityPartBatch[] = [];
const _activeOutlineBatches: EntityPartBatch[] = [];
const _fallbackGbufParts: FallbackPartDraw[] = [];
const _fallbackShadowParts: FallbackShadowDraw[] = [];
const _fallbackOutlineParts: FallbackOutlineDraw[] = [];

function getOrCreatePartBatch(ctx: RendererContext, part: ModelPartLike): EntityPartBatch | null {
  let map = ctx._entityPartBatches;
  if (!map) {
    map = new Map();
    ctx._entityPartBatches = map;
  }
  return getOrCreateSharedPartBatch(map, part);
}

const CLEAR_COLOR_0 = new Float32Array([PALETTE.ink[0], PALETTE.ink[1], PALETTE.ink[2], 1.0]);
const CLEAR_COLOR_1 = new Float32Array([0.5, 0.5, 1.0, 0.0]);
const CLEAR_COLOR_2 = new Float32Array([0.0, 0.0, 0.0, 0.0]);
const CLEAR_DEPTH_1 = new Float32Array([1.0]);

const SALVAGE_NEUTRAL_COLORS: FactionColorSet = {
  primary: PALETTE.metal.gunmetal,
  secondary: PALETTE.fx.gold,
  accent: PALETTE.vitrix.voltaicMid,
};

const SCRAP_COLORS: FactionColorSet = {
  primary: PALETTE.metal.gunmetal,
  secondary: PALETTE.fx.explosionCore,
  accent: PALETTE.fx.gold,
};

const SEEP_COLORS: FactionColorSet = {
  primary: PALETTE.vitrix.voltaicMid,
  secondary: PALETTE.vitrix.viridianCore,
  accent: PALETTE.terrain.cliff,
};

const SEC_MOTION_SCRATCH: UnitSecondaryMotion = {
  barrelRecoil: 0,
  barrelOffsetZ: 0,
  barrelPitch: 0,
  chassisPitch: 0,
  chassisRoll: 0,
  chassisBob: 0,
  antennaWhipX: 0,
  antennaWhipZ: 0,
  antennaBob: 0,
};

const BODY_MOTION_SCRATCH = { rx: 0, rz: 0, ty: 0 };

const PART_TF_SCRATCH: BuildingPartTransform = {
  rx: 0,
  ry: 0,
  rz: 0,
  tx: 0,
  ty: 0,
  tz: 0,
  sx: 1,
  sy: 1,
  sz: 1,
};

const PARENT_TF_SCRATCH: BuildingPartTransform = {
  rx: 0,
  ry: 0,
  rz: 0,
  tx: 0,
  ty: 0,
  tz: 0,
  sx: 1,
  sy: 1,
  sz: 1,
};

const GRANDPARENT_TF_SCRATCH: BuildingPartTransform = {
  rx: 0,
  ry: 0,
  rz: 0,
  tx: 0,
  ty: 0,
  tz: 0,
  sx: 1,
  sy: 1,
  sz: 1,
};

const _gpTmpMat = Mat4.create();

function computeUnitBodyMotion(
  entity: RenderEntityData,
  time: number,
  sm: UnitSecondaryMotion,
  moving: boolean,
  walkPhase: number,
  out: { rx: number; rz: number; ty: number }
): { rx: number; rz: number; ty: number } {
  let rx = 0;
  let rz = 0;
  let ty = 0;
  if (entity.type === 'harvester' && moving) {
    rx = Math.sin(time * 9.0) * 0.03;
  } else if (entity.type === 'scout') {
    rz = optNum(entity.roll) ?? clamp(numVal(entity.angularVel, 0) * 0.15, -0.18, 0.18);
  } else if (moving && (entity.type === 'droid' || entity.type === 'purge')) {
    ty = Math.abs(Math.sin(walkPhase)) * 0.06;
  }
  rx += sm.chassisPitch;
  rz += sm.chassisRoll;
  ty += sm.chassisBob;
  const windRoll = numVal(entity.windRoll, 0);
  if (windRoll) rz += windRoll;
  out.rx = rx;
  out.rz = rz;
  out.ty = ty;
  return out;
}

interface MeshCelUniformCache {
  lastFactionColors: FactionColorSet | null;
  lastHitFlash: number;
  lastEmissive: number;
  lastBuildProg: number;
  lastVetRank: number;
  lastTrimColor: unknown;
  lastStealth: number;
  lastSnow: number;
  lastTint: readonly [number, number, number] | null;
}

// The two geometry paths share the same instance layout. Units own ranks >= 0.
// Buildings use -1 for running lamps and -2 for a static exposure, with no extra attribute.
function architecturalLighting(item: RenderableItem, reduced: boolean): number {
  return reduced || !item.liveTelemetryAllowed || item.emissiveBoost < 0.25 || item.buildProgress < 1 ? -2 : -1;
}

function bindMeshCelItemUniforms(
  ctx: RendererContext,
  gl: WebGL2RenderingContext,
  u: Record<string, WebGLUniformLocation | null | undefined>,
  item: RenderableItem,
  sim: RenderSimulationLike | null | undefined,
  cache: MeshCelUniformCache
): void {
  if (u.uObjectId) gl.uniform1f(u.uObjectId, item.objectId);
  if (u.uFracture) gl.uniform2f(u.uFracture, item.finish ?? 0, item.fractureAge ?? 0);
  if (item.factionColors !== cache.lastFactionColors) {
    cache.lastFactionColors = item.factionColors;
    if (u.uFactionPrimary) gl.uniform3fv(u.uFactionPrimary, item.factionColors.primary);
    if (u.uFactionSecondary) gl.uniform3fv(u.uFactionSecondary, item.factionColors.secondary);
    if (u.uFactionAccent) gl.uniform3fv(u.uFactionAccent, item.factionColors.accent);
  }
  if (item.hitFlash !== cache.lastHitFlash) {
    cache.lastHitFlash = item.hitFlash;
    if (u.uHitFlash) gl.uniform1f(u.uHitFlash, item.hitFlash);
  }
  if (item.emissiveBoost !== cache.lastEmissive) {
    cache.lastEmissive = item.emissiveBoost;
    if (u.uEmissiveBoost) gl.uniform1f(u.uEmissiveBoost, item.emissiveBoost);
  }
  if (item.buildProgress !== cache.lastBuildProg) {
    cache.lastBuildProg = item.buildProgress;
    if (u.uBuildProgress) gl.uniform1f(u.uBuildProgress, item.buildProgress);
  }
  if (!item.isBuilding) {
    const vetStyle = getUnitVeterancyStyle(item.entity);
    if (u.uVetRank && vetStyle.vetRank !== cache.lastVetRank) {
      cache.lastVetRank = vetStyle.vetRank;
      gl.uniform1f(u.uVetRank, vetStyle.vetRank);
    }
    const trimCol = vetStyle.trimColor;
    if (u.uVetTrimColor && trimCol !== cache.lastTrimColor) {
      cache.lastTrimColor = trimCol;
      if (trimCol) gl.uniform3fv(u.uVetTrimColor, trimCol);
      else gl.uniform3f(u.uVetTrimColor, 1.0, 0.84, 0.25);
    }
    if (u.uStealthFade) {
      const sf = getUnitStealthFade(item.entity, sim as Parameters<typeof getUnitStealthFade>[1]);
      if (sf !== cache.lastStealth) {
        cache.lastStealth = sf;
        gl.uniform1f(u.uStealthFade, sf);
      }
    }
  } else {
    const lighting = architecturalLighting(item, isRenderReducedMotion(ctx));
    if (u.uVetRank && cache.lastVetRank !== lighting) {
      cache.lastVetRank = lighting;
      gl.uniform1f(u.uVetRank, lighting);
    }
    if (u.uVetTrimColor && cache.lastTrimColor !== null) {
      cache.lastTrimColor = null;
      gl.uniform3f(u.uVetTrimColor, 1.0, 0.84, 0.25);
    }
    if (u.uStealthFade) {
      const sleeperStealth = item.entity?.type === 'sleeper' && item.entity?.stealthed ? 0.72 : 0.0;
      if (sleeperStealth !== cache.lastStealth) {
        cache.lastStealth = sleeperStealth;
        gl.uniform1f(u.uStealthFade, sleeperStealth);
      }
    }
  }
  if (u.uEntitySnow) {
    const clampedSnow = computeEntitySnowCover(ctx, item);
    if (clampedSnow !== cache.lastSnow) {
      cache.lastSnow = clampedSnow;
      gl.uniform1f(u.uEntitySnow, clampedSnow);
    }
  }
}

function computeEntitySnowCover(ctx: RendererContext, item: RenderableItem): number {
  const entitySnow = optNum(item.entity?.snowCover);
  let snowAmt = item.isBuilding
    ? item.buildProgress >= 0.99
      ? (entitySnow ?? ctx._envUniforms.snow * 0.92)
      : 0.0
    : (entitySnow ?? (item.entity?.flying ? 0.0 : ctx._envUniforms.snow * 0.5));
  if (!item.isBuilding && (item.entity?.inCryoLeak || numVal(item.entity?.cryoChillTimer, 0) > 0)) {
    snowAmt = Math.max(snowAmt, 0.78);
  }
  return clamp(snowAmt, 0, 1);
}

export function forEachRenderablePartMat(
  ctx: RendererContext,
  item: RenderableItem,
  time: number,
  sim: RenderSimulationLike | null | undefined,
  visit: (part: ModelPartLike, worldMat: Float32Array) => void
): void {
  ctx._ensurePartMats?.(item, time, sim);
  const parts = item.model.parts;
  const partMats = item._partMats;
  for (let p = 0; p < parts.length; p++) {
    const worldMat = partMats ? partMats[p] : null;
    if (worldMat) visit(parts[p], worldMat);
  }
}

function drawMeshCelPart(
  ctx: RendererContext,
  gl: WebGL2RenderingContext,
  u: Record<string, WebGLUniformLocation | null | undefined>,
  item: RenderableItem,
  part: ModelPartLike,
  worldMat: Float32Array,
  uniformCache: MeshCelUniformCache
): void {
  gl.uniformMatrix4fv(u.uModel ?? null, false, worldMat);
  gl.uniformMatrix3fv(u.uNormalMat ?? null, false, ctx._computeNormalMat3(worldMat));
  bindMeshCelPartTint(gl, u, item, part, uniformCache);
  drawSinglePartMesh(gl, part, ctx._stats);
}

function computeOutlineLiftColor(col: readonly [number, number, number] | number[]): [number, number, number] {
  // Lift very dark faction primaries slightly so comic outlines pop against dark asphalt
  const maxC = Math.max(col[0] ?? 0, col[1] ?? 0, col[2] ?? 0, 0.001);
  const lift = maxC < 0.72 ? 0.78 / maxC : 1.05;
  return [
    clamp((col[0] ?? 1) * lift, 0, 1.2),
    clamp((col[1] ?? 1) * lift, 0, 1.2),
    clamp((col[2] ?? 1) * lift, 0, 1.2),
  ];
}

function forEachOutlineUnit(
  drawList: RenderableItem[],
  visit: (item: RenderableItem, r: number, g: number, b: number) => void
): void {
  for (let i = 0; i < drawList.length; i++) {
    const item = drawList[i];
    if (!item.inCamera || item.isBuilding || typeof item.entity?.team !== 'number') continue;
    const [r, g, b] = computeOutlineLiftColor(item.factionColors.primary);
    visit(item, r, g, b);
  }
}

function bindUnitOutlineProgram(
  ctx: RendererContext,
  gl: WebGL2RenderingContext,
  prog: NonNullable<RendererContext['programs']['unitOutline']>,
  camera: CameraLike,
  time: number,
  radNdcX: number,
  radNdcY: number
): Record<string, WebGLUniformLocation | null | undefined> {
  const u = prog._uniforms;
  gl.useProgram(prog);
  const uboOk = Boolean(prog._hasCommonLightingUbo && ctx._syncCommonLightingUbo?.(camera, time));
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, ctx.gbuffer!.rt1);
  setStaticSampler(gl, prog, 'uNormalDepthIdTex', u.uNormalDepthIdTex, 0);
  if (u.uResolution) gl.uniform2f(u.uResolution, ctx.width, ctx.height);
  if (u.uOutlineAlpha) gl.uniform1f(u.uOutlineAlpha, 1.0);
  if (u.uOutlineRadiusNdc) gl.uniform2f(u.uOutlineRadiusNdc, radNdcX, radNdcY);
  if (!uboOk) {
    if (u.uViewProj) gl.uniformMatrix4fv(u.uViewProj, false, camera.viewProj);
    if (u.uView) gl.uniformMatrix4fv(u.uView, false, camera.view);
    if (u.uHdrEnabled) gl.uniform1f(u.uHdrEnabled, ctx.hdrActive ? 1.0 : 0.0);
    if (u.uHdrP3) gl.uniform1f(u.uHdrP3, ctx.hdrColorSpace === 'display-p3-linear' ? 1.0 : 0.0);
  }
  return u;
}

function checkPointCullVisibility(
  wx: number,
  wz: number,
  pad: number,
  camBounds: CullBounds | null,
  shadowBounds: CullBounds | null
): [boolean, boolean] {
  const inCam =
    !camBounds ||
    (wx + pad >= camBounds.minX &&
      wx - pad <= camBounds.maxX &&
      wz + pad >= camBounds.minZ &&
      wz - pad <= camBounds.maxZ);
  const inShad =
    !shadowBounds ||
    (wx + pad >= shadowBounds.minX &&
      wx - pad <= shadowBounds.maxX &&
      wz + pad >= shadowBounds.minZ &&
      wz - pad <= shadowBounds.maxZ);
  return [inCam, inShad];
}

function bindMeshCelPartTint(
  gl: WebGL2RenderingContext,
  u: Record<string, WebGLUniformLocation | null | undefined>,
  item: RenderableItem,
  part: ModelPartLike,
  cache: MeshCelUniformCache
): void {
  let targetTint: readonly [number, number, number] | null = null;
  if (!item.isBuilding && part.role === 'cargo' && item.entity?.type !== 'salvager') {
    const isVoltaic = item.entity.cargoType === 'voltaic' || item.entity.cargoVariant === 2;
    targetTint = isVoltaic ? PALETTE.vitrix.voltaicMid : PALETTE.vitrix.viridianCore;
  } else if (!item.isBuilding) {
    targetTint = getUnitVeterancyStyle(item.entity).tint;
  }
  if (targetTint !== cache.lastTint) {
    cache.lastTint = targetTint;
    if (u.uTint) {
      if (targetTint) gl.uniform3fv(u.uTint, targetTint);
      else gl.uniform3f(u.uTint, 1, 1, 1);
    }
  }
}

const _unitHitTiltCache = new WeakMap<object, { prev: number; ang: number }>();

/**
 * Emissive scale for a building under a power brownout: a dim level with a fast flicker, or a steady dim level
 * when reduced motion is on. Multiplies the building's own glow (obelisk charge, yard tier) rather than replacing it.
 */
export function brownoutEmissiveScale(time: number, index: number, reducedMotion: boolean): number {
  if (reducedMotion) return 0.45;
  return 0.45 + 0.1 * Math.sin(time * 13.7 + index * 2.3) * Math.sin(time * 5.3 + index);
}

/**
 * Emissive level for a building. Brownout sag shows only for teams whose power the viewer may know: friendly
 * teams, or every team for an observer with full vision. Remembered enemy buildings in fog keep full glow.
 */
export function buildingEmissiveLevel(opts: {
  type: string;
  buildProgress: number;
  poweredOff: boolean;
  lowPowerKnown: boolean;
  charge: number;
  yardTier: number;
  time: number;
  index: number;
  reducedMotion: boolean;
}): number {
  if (opts.buildProgress < 1.0) return 0.7 + 0.45 * Math.sin(opts.time * 7.0 + opts.index);
  if (opts.poweredOff) return 0.08;
  const base =
    opts.type === 'obelisk'
      ? 1.0 + opts.charge * 1.5
      : opts.type === 'artillery'
        ? 1.0 + opts.charge * 0.65
        : opts.type === 'yard'
          ? 1.0 + (opts.yardTier - 1) * 0.22
          : 1.0;
  return opts.lowPowerKnown ? base * brownoutEmissiveScale(opts.time, opts.index, opts.reducedMotion) : base;
}

export const entityPassMethods = {
  _getBuildingModel(this: RendererContext, type: string, faction = 'ironbloom'): ModelEntryLike | null {
    const lib = this.modelLibrary;
    if (!lib) return null;
    const fac = faction || 'ironbloom';
    return (
      lib.buildingsByFaction?.[fac]?.[type] ||
      lib.buildingsByFaction?.ironbloom?.[type] ||
      lib.buildings?.[type] ||
      lib.models?.[type] ||
      null
    );
  },

  _getUnitModel(this: RendererContext, type: string, faction = 'ironbloom'): ModelEntryLike | null {
    const lib = this.modelLibrary;
    if (!lib) return null;
    const fac = faction || 'ironbloom';
    return (
      lib.unitsByFaction?.[fac]?.[type] ||
      lib.unitsByFaction?.ironbloom?.[type] ||
      lib.units?.[type] ||
      lib.models?.[type] ||
      null
    );
  },

  _extractPrimaryMesh(
    this: RendererContext,
    entry: ModelEntryLike | ModelEntryLike[] | null | undefined
  ): ModelPartLike | null {
    if (!entry) return null;
    if (Array.isArray(entry)) {
      return this._extractPrimaryMesh(entry[entry.length - 1]);
    }
    if (Array.isArray(entry.parts) && entry.parts.length > 0) {
      return entry.parts[0];
    }
    if (entry.mesh?.vao) return entry.mesh as ModelPartLike;
    return entry.vao ? (entry as ModelPartLike) : null;
  },

  _shouldSkipPart(
    this: RendererContext,
    part: ModelPartLike | null | undefined,
    entity: RenderEntityData | null | undefined,
    isBuilding: boolean,
    sim: RenderSimulationLike | null | undefined = null,
    liveTelemetryAllowed = true
  ): boolean {
    if (!part || !part.vao || !part.indexCount) return true;
    const role = part.role || 'body';
    if (!isBuilding) {
      if (role === 'cargo' && numVal(entity?.cargo, 0) <= 0) return true;
      return false;
    }
    return shouldSkipBuildingPart(part, entity, sim, liveTelemetryAllowed);
  },

  _computeNormalMat3(this: RendererContext, m: Float32Array): Float32Array {
    return computeNormalMat3Into(m, this._normalMat);
  },

  _computePartMatrix(
    this: RendererContext,
    out: Float32Array,
    parentMat: Float32Array,
    part: ModelPartLike,
    entity: RenderEntityData,
    isBuilding: boolean,
    time: number,
    sim: RenderSimulationLike | null | undefined,
    allParts: ModelPartLike[] | null = null,
    cachedSm: UnitSecondaryMotion | null = null,
    cachedStateLower: string | null = null,
    liveTelemetryAllowed = true,
    drive?: DriveClock
  ): void {
    const role = part.role || 'body';
    const pivot = part.pivot || [0, 0, 0];
    let rx = 0,
      ry = 0,
      rz = 0;
    let tx = 0,
      ty = 0,
      tz = 0;
    let sx = 1,
      sy = 1,
      sz = 1;

    if (isBuilding) {
      computeBuildingPartTransform(part, entity, sim, time, liveTelemetryAllowed, PART_TF_SCRATCH, drive);
      rx = PART_TF_SCRATCH.rx;
      ry = PART_TF_SCRATCH.ry;
      rz = PART_TF_SCRATCH.rz;
      tx = PART_TF_SCRATCH.tx;
      ty = PART_TF_SCRATCH.ty;
      tz = PART_TF_SCRATCH.tz;
      sx = PART_TF_SCRATCH.sx;
      sy = PART_TF_SCRATCH.sy;
      sz = PART_TF_SCRATCH.sz;
    } else {
      const walkPhase = numVal(entity.walkPhase, 0);
      const motionState =
        entity.id != null
          ? ((
              this.wave2Renderer as { _unitMotion?: Map<string | number, UnitMotionState> } | null | undefined
            )?._unitMotion?.get(entity.id) ?? null)
          : null;
      const spd = motionState ? motionState.speed : Math.hypot(numVal(entity.vx, 0), numVal(entity.vz, 0));
      const moving = motionState ? spd > 0.15 : Boolean(entity.moving) || spd > 0.2 || numVal(entity.speedNow, 0) > 0.2;
      const stateStr = cachedStateLower ?? String(entity.state || '').toLowerCase();
      const sm = cachedSm ?? getUnitSecondaryMotion(entity, time, motionState, SEC_MOTION_SCRATCH);

      if (!cachedSm && (role === 'chassis' || role === 'body')) {
        const bm = computeUnitBodyMotion(entity, time, sm, moving, walkPhase, BODY_MOTION_SCRATCH);
        rx += bm.rx;
        rz += bm.rz;
        ty += bm.ty;
      } else if (role === 'jaw' || role === 'scoop') {
        if (stateStr === 'harvesting') {
          rx = -0.05 + Math.sin(time * Math.PI * 2 * 4.5) * 0.2;
        }
      } else if (role === 'cargo') {
        const cargoAmt = numVal(entity.cargo, 0);
        if (cargoAmt <= 0) {
          sy = 0;
        } else {
          const defaultCap =
            entity.type === 'salvager' ? UNITS.salvager?.cargoCap || 32 : UNITS.harvester?.cargoCapacity || 35;
          const cap = numVal(entity.cargoCapacity, 0) || numVal(entity.cargoCap, 0) || defaultCap;
          const frac = clamp(cargoAmt / cap, 0, 1);
          sy = Math.max(0.05, frac);
        }
      } else if (role === 'crane') {
        const gathering = stateStr.includes('gather') || stateStr.includes('salvage');
        ry = gathering ? Math.sin(time * 2.2) * 0.4 : Math.sin(time * 0.7 + numVal(entity.id, 0)) * 0.06;
        rx = gathering ? Math.sin(time * 4.4) * 0.12 : 0;
      } else if (role === 'turret') {
        ry = numVal(entity.turretYaw ?? entity.yaw, 0) - numVal(entity.yaw, 0);
      } else if (role === 'barrel') {
        if (!part.parent) ry = numVal(entity.turretYaw ?? entity.yaw, 0) - numVal(entity.yaw, 0);
        const recoil = numVal(entity.recoil, 0);
        const directRecoilZ = recoil ? -Math.abs(recoil) : 0;
        tz = recoil ? directRecoilZ * 0.55 + sm.barrelOffsetZ * 0.45 : sm.barrelOffsetZ;
        rx += sm.barrelPitch;
      } else if (role === 'antenna' || role === 'mast') {
        rx += sm.antennaWhipX;
        rz += sm.antennaWhipZ;
        ty += sm.antennaBob;
      } else if (role === 'torso') {
        ty = moving ? Math.abs(Math.sin(walkPhase)) * 0.12 : 0;
        ry = numVal(entity.turretYaw ?? entity.yaw, 0) - numVal(entity.yaw, 0);
      } else if (role === 'legL') {
        rx = moving ? Math.sin(walkPhase) * 0.45 : 0;
      } else if (role === 'legR') {
        rx = moving ? -Math.sin(walkPhase) * 0.45 : 0;
      } else if (role.startsWith('rotor')) {
        const dir = role === 'rotorR' || role === 'rotor1' || role === 'rotor2' ? -1 : 1;
        ry = time * 18.0 * dir;
      } else if (role === 'ring') {
        ry = -time * 2.6;
        rx = Math.sin(time * 2.0 + numVal(entity.id, 0)) * 0.22;
      } else if (role === 'beacon') {
        ry = time * 4.5;
        const p = 1.0 + 0.12 * Math.sin(time * 6.0);
        sx = p;
        sy = p;
        sz = p;
      } else if (role === 'radar') {
        ry = time * 2.0;
      } else if (role === 'crystal') {
        ry = time * 1.6;
        ty = Math.sin(time * 3.2 + numVal(entity.id, 0)) * 0.05;
      }
    }

    const [px, py, pz] = pivot;
    if (part.parent && (part._parentPart !== undefined || allParts)) {
      const parentPart =
        part._parentPart !== undefined
          ? part._parentPart
          : allParts
            ? (allParts.find((p) => p.role === part.parent) ?? null)
            : null;
      if (parentPart) {
        const pPivot = parentPart.pivot || [0, 0, 0];
        const tmpA = this._tmpMatA;
        const tmpB = this._tmpMatB;
        const tmpC = this._tmpMatC;
        if (isBuilding) {
          computeBuildingPartTransform(parentPart, entity, sim, time, liveTelemetryAllowed, PARENT_TF_SCRATCH, drive);
          Mat4.fromTRS(
            tmpA,
            pPivot[0] + PARENT_TF_SCRATCH.tx,
            pPivot[1] + PARENT_TF_SCRATCH.ty,
            pPivot[2] + PARENT_TF_SCRATCH.tz,
            PARENT_TF_SCRATCH.rx,
            PARENT_TF_SCRATCH.ry,
            PARENT_TF_SCRATCH.rz,
            PARENT_TF_SCRATCH.sx,
            PARENT_TF_SCRATCH.sy,
            PARENT_TF_SCRATCH.sz
          );
          if (parentPart.parent && (parentPart._parentPart !== undefined || allParts)) {
            const gpPart =
              parentPart._parentPart !== undefined
                ? parentPart._parentPart
                : allParts
                  ? (allParts.find((p) => p.role === parentPart.parent) ?? null)
                  : null;
            if (gpPart) {
              const gpPivot = gpPart.pivot || [0, 0, 0];
              computeBuildingPartTransform(
                gpPart,
                entity,
                sim,
                time,
                liveTelemetryAllowed,
                GRANDPARENT_TF_SCRATCH,
                drive
              );
              Mat4.fromTRS(
                _gpTmpMat,
                gpPivot[0] + GRANDPARENT_TF_SCRATCH.tx,
                gpPivot[1] + GRANDPARENT_TF_SCRATCH.ty,
                gpPivot[2] + GRANDPARENT_TF_SCRATCH.tz,
                GRANDPARENT_TF_SCRATCH.rx,
                GRANDPARENT_TF_SCRATCH.ry,
                GRANDPARENT_TF_SCRATCH.rz,
                GRANDPARENT_TF_SCRATCH.sx,
                GRANDPARENT_TF_SCRATCH.sy,
                GRANDPARENT_TF_SCRATCH.sz
              );
              Mat4.multiply(tmpC, _gpTmpMat, tmpA);
              tmpA.set(tmpC);
            }
          }
        } else {
          const pRole = parentPart.role || 'body';
          let pRx = 0;
          let pRy = 0;
          let pRz = 0;
          let pTy = 0;
          const pWalkPhase = numVal(entity.walkPhase, 0);
          const pMotionState =
            entity.id != null
              ? ((
                  this.wave2Renderer as { _unitMotion?: Map<string | number, UnitMotionState> } | null | undefined
                )?._unitMotion?.get(entity.id) ?? null)
              : null;
          const pSpd = pMotionState ? pMotionState.speed : Math.hypot(numVal(entity.vx, 0), numVal(entity.vz, 0));
          const pMoving = pMotionState
            ? pSpd > 0.15
            : Boolean(entity.moving) || pSpd > 0.2 || numVal(entity.speedNow, 0) > 0.2;
          if (pRole === 'torso') {
            pTy = pMoving ? Math.abs(Math.sin(pWalkPhase)) * 0.12 : 0;
            pRy = numVal(entity.turretYaw ?? entity.yaw, 0) - numVal(entity.yaw, 0);
          } else if (pRole === 'turret') {
            pRy = numVal(entity.turretYaw ?? entity.yaw, 0) - numVal(entity.yaw, 0);
          } else if (!cachedSm && (pRole === 'chassis' || pRole === 'body')) {
            const pSm = cachedSm ?? getUnitSecondaryMotion(entity, time, pMotionState, SEC_MOTION_SCRATCH);
            const pBm = computeUnitBodyMotion(entity, time, pSm, pMoving, pWalkPhase, BODY_MOTION_SCRATCH);
            pRx = pBm.rx;
            pRz = pBm.rz;
            pTy = pBm.ty;
          }
          Mat4.fromTRS(tmpA, pPivot[0], pPivot[1] + pTy, pPivot[2], pRx, pRy, pRz, 1, 1, 1);
        }
        Mat4.fromTRS(tmpB, px + tx, py + ty, pz + tz, rx, ry, rz, sx, sy, sz);
        Mat4.multiply(tmpC, tmpA, tmpB);
        Mat4.multiply(out, parentMat, tmpC);
        return;
      }
    }

    applyDefaultPartTransform(out, parentMat, this._localPartMat, px, py, pz, rx, ry, rz, tx, ty, tz, sx, sy, sz);
  },

  _ensurePartMats(
    this: RendererContext,
    item: RenderableItem,
    time: number,
    sim: RenderSimulationLike | null | undefined
  ): void {
    if (item._matsReady) return;
    item._matsReady = true;
    const parts = item.model.parts;
    let pMats = item._partMats;
    if (!pMats) {
      pMats = [];
      item._partMats = pMats;
    }
    const holder = this as { _partMatPool?: Float32Array[]; _partMatCursor?: number };
    let pool = holder._partMatPool;
    if (!pool) {
      pool = [];
      holder._partMatPool = pool;
      holder._partMatCursor = 0;
    }
    let cursor = holder._partMatCursor || 0;

    let sm: UnitSecondaryMotion | null = null;
    let stateLower: string | null = null;
    let bodyRx = item.pitch || 0;
    let bodyRz = item.roll || 0;
    let bodyTy = item.wy;
    if (!item.isBuilding) {
      const motionState =
        item.entity?.id != null
          ? ((
              this.wave2Renderer as { _unitMotion?: Map<string | number, UnitMotionState> } | null | undefined
            )?._unitMotion?.get(item.entity.id) ?? null)
          : null;
      sm = getUnitSecondaryMotion(item.entity, time, motionState, SEC_MOTION_SCRATCH);
      stateLower = String(item.entity?.state || '').toLowerCase();
      const walkPhase = numVal(item.entity?.walkPhase, 0);
      const spd = motionState ? motionState.speed : Math.hypot(numVal(item.entity?.vx, 0), numVal(item.entity?.vz, 0));
      const moving = motionState
        ? spd > 0.15
        : Boolean(item.entity?.moving) || spd > 0.2 || numVal(item.entity?.speedNow, 0) > 0.2;
      const bm = computeUnitBodyMotion(item.entity, time, sm, moving, walkPhase, BODY_MOTION_SCRATCH);
      bodyRx += bm.rx;
      bodyRz += bm.rz;
      bodyTy += bm.ty;
    }

    Mat4.fromTRS(this._modelMat, item.wx, bodyTy, item.wz, bodyRx, item.yaw, bodyRz, item.sx, item.sy, item.sz);

    const liveTelemetry = item.liveTelemetryAllowed ?? true;
    const drive =
      item.isBuilding && liveTelemetry && item.model.hasDrive
        ? sampleBuildingDrive(this, item.entity, sim, time, isRenderReducedMotion(this))
        : undefined;
    for (let p = 0; p < parts.length; p++) {
      const part = parts[p];
      if (this._shouldSkipPart(part, item.entity, item.isBuilding, sim, liveTelemetry)) {
        pMats[p] = null;
        continue;
      }
      let out = pool[cursor];
      if (!out) {
        out = new Float32Array(16);
        pool[cursor] = out;
      }
      cursor++;
      this._computePartMatrix(
        out,
        this._modelMat,
        part,
        item.entity,
        item.isBuilding,
        time,
        sim,
        parts,
        sm,
        stateLower,
        liveTelemetry,
        drive
      );
      pMats[p] = out;
    }
    holder._partMatCursor = cursor;
  },

  _buildRenderables(
    this: RendererContext,
    sim: RenderSimulationLike | null | undefined,
    time: number,
    alpha: number,
    camBounds: CullBounds | null = null,
    shadowBounds: CullBounds | null = null
  ): RenderableItem[] {
    const holder = this as {
      _drawListBuf?: RenderableItem[];
      _renderablePool?: RenderableItem[];
      _partMatCursor?: number;
    };
    const drawList = holder._drawListBuf || (holder._drawListBuf = []);
    const itemPool = holder._renderablePool || (holder._renderablePool = []);
    holder._partMatCursor = 0;
    const reducedMotion = isRenderReducedMotion(this);
    // Read the last visible pose before the renderable pool is reused.
    const breakups = prepareBreakups(this, sim, drawList, time, alpha, camBounds, reducedMotion);
    let itemCount = 0;
    const pushItem = (
      entity: RenderEntityData,
      model: { parts: ModelPartLike[] },
      isBuilding: boolean,
      inCamera: boolean,
      inShadow: boolean,
      wx: number,
      wy: number,
      wz: number,
      yaw: number,
      sx: number,
      sy: number,
      sz: number,
      objectId: number,
      factionColors: FactionColorSet,
      emissiveBoost: number,
      buildProgress: number,
      hitFlash: number,
      pitch = 0,
      roll = 0,
      liveTelemetryAllowed = true
    ): void => {
      let slot = itemPool[itemCount];
      if (!slot) {
        slot = {
          entity,
          model,
          isBuilding,
          inCamera,
          inShadow,
          wx,
          wy,
          wz,
          yaw,
          pitch,
          roll,
          sx,
          sy,
          sz,
          objectId,
          factionColors,
          emissiveBoost,
          buildProgress,
          hitFlash,
          liveTelemetryAllowed,
          _partMats: [],
          _matsReady: false,
        };
        itemPool[itemCount] = slot;
      } else {
        slot.entity = entity;
        slot.model = model;
        slot.isBuilding = isBuilding;
        slot.inCamera = inCamera;
        slot.inShadow = inShadow;
        slot.wx = wx;
        slot.wy = wy;
        slot.wz = wz;
        slot.yaw = yaw;
        slot.pitch = pitch;
        slot.roll = roll;
        slot.sx = sx;
        slot.sy = sy;
        slot.sz = sz;
        slot.objectId = objectId;
        slot.factionColors = factionColors;
        slot.emissiveBoost = emissiveBoost;
        slot.buildProgress = buildProgress;
        slot.hitFlash = hitFlash;
        slot.liveTelemetryAllowed = liveTelemetryAllowed;
        slot._matsReady = false;
      }
      slot.finish = 0;
      slot.fractureAge = 0;
      drawList[itemCount++] = slot;
    };

    let objCounter = 1;
    const localTeam = sim?.localTeam ?? sim?.playerTeam ?? 0;
    const visSim = sim as unknown as VisibilitySimLike | null | undefined;
    const models = this.modelLibrary?.models || {};
    const cMinX = camBounds ? camBounds.minX : -1e9;
    const cMaxX = camBounds ? camBounds.maxX : 1e9;
    const cMinZ = camBounds ? camBounds.minZ : -1e9;
    const cMaxZ = camBounds ? camBounds.maxZ : 1e9;
    const sMinX = shadowBounds ? shadowBounds.minX : -1e9;
    const sMaxX = shadowBounds ? shadowBounds.maxX : 1e9;
    const sMinZ = shadowBounds ? shadowBounds.minZ : -1e9;
    const sMaxZ = shadowBounds ? shadowBounds.maxZ : 1e9;

    // Buildings
    const buildings = sim?.buildings || [];
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i] as RenderEntityData | undefined;
      if (!b || (b.hp !== undefined && b.hp <= 0)) continue;
      const bType = strVal(b.type);
      const bTeam = numVal(b.team, 0);
      const teamFaction = strVal(b.faction) || strVal(sim?.teams?.[bTeam]?.faction) || 'ironbloom';
      const model = this._getBuildingModel(bType, teamFaction);
      if (!model || !Array.isArray(model.parts)) continue;

      const def = BUILDINGS[bType] || { w: 2, h: 2 };
      const bw = b.w ?? def.w;
      const bh = b.h ?? def.h;
      const btx = b.tx ?? Math.floor((b.x ?? 0) / TILE_SIZE - bw * 0.5);
      const btz = b.tz ?? Math.floor((b.z ?? 0) / TILE_SIZE - bh * 0.5);
      const wx = b.x ?? (btx + bw * 0.5) * TILE_SIZE;
      const wz = b.z ?? (btz + bh * 0.5) * TILE_SIZE;
      const pad = Math.max(bw, bh) * TILE_SIZE * 0.65 + 4.0;
      const inCamera = wx + pad >= cMinX && wx - pad <= cMaxX && wz + pad >= cMinZ && wz - pad <= cMaxZ;
      const inShadow = wx + pad >= sMinX && wx - pad <= sMaxX && wz + pad >= sMinZ && wz - pad <= sMaxZ;
      if (!inCamera && !inShadow) continue;
      if (
        !this._isFriendlyTeam(sim, bTeam) &&
        (!this._isBuildingExplored(sim, btx, btz, bw, bh) ||
          isEnemySleeperHiddenToViewer(b as unknown as VisibilityBuildingLike, visSim, localTeam, this.ignoreFog))
      ) {
        continue;
      }

      const wy = b.y ?? this.sampleTerrainHeight(wx, wz);
      const buildProg = optNum(b.buildProgress) ?? (b.built === false ? 0.5 : 1.0);
      const baseScaleY = buildProg < 1.0 ? 0.14 + 0.86 * buildProg : 1.0;
      const isWallB = Boolean('isWall' in def && def.isWall);
      const yardTier = bType === 'yard' && buildProg >= 0.99 ? clamp(numVal(b.yardTier, 1), 1, 4) : 1;
      const isNative = Boolean(model.nativeScale);
      let bSx: number;
      let bSy: number;
      let bSz: number;
      if (isNative) {
        bSx = 1.0;
        bSy = baseScaleY;
        bSz = 1.0;
      } else {
        let hasTier2Part = false;
        if (bType === 'yard' && yardTier > 1) {
          for (let p = 0; p < model.parts.length; p++) {
            if (model.parts[p]?.role === 'tier2') {
              hasTier2Part = true;
              break;
            }
          }
        }
        const tierXZ = yardTier > 1 && !hasTier2Part ? 1.0 + (yardTier - 1) * 0.04 : 1.0;
        const tierY = yardTier > 1 && !hasTier2Part ? 1.0 + (yardTier - 1) * 0.085 : 1.0;
        bSx = (isWallB ? 1.0 : 1.2) * tierXZ;
        bSy = baseScaleY * (isWallB ? 1.25 : 1.32) * tierY;
        bSz = (isWallB ? 1.0 : 1.2) * tierXZ;
      }

      // Live telemetry is allowed only for observers (ignoreFog), friendly teams, or tiles in active vision.
      const liveTelemetryAllowed =
        this.ignoreFog || this._isFriendlyTeam(sim, bTeam) || this._isWorldVisible(sim, wx, wz);

      // A remembered enemy building in fog must not show that team's live power state.
      const teamLowPower =
        (this.ignoreFog || this._isFriendlyTeam(sim, bTeam)) &&
        Boolean((sim?.teams?.[bTeam] as { lowPower?: boolean } | undefined)?.lowPower);
      pushItem(
        b,
        model as { parts: ModelPartLike[] },
        true,
        inCamera,
        inShadow,
        wx,
        wy,
        wz,
        numVal(b.yaw, 0),
        bSx,
        bSy,
        bSz,
        encodeObjectId(objCounter++),
        this._getEntityTeamColors(sim, b),
        buildingEmissiveLevel({
          type: bType,
          buildProgress: buildProg,
          poweredOff: liveTelemetryAllowed && Boolean(b.poweredOff || (b.empTimer ?? 0) > 0),
          lowPowerKnown: teamLowPower,
          charge: liveTelemetryAllowed ? numVal(b.charge, 0) : 0,
          yardTier,
          time,
          index: i,
          reducedMotion,
        }),
        buildProg,
        numVal(b.hitFlash, 0),
        0,
        0,
        liveTelemetryAllowed
      );

      // Parked / under-assembly two-stage Super Heavy + Starship stack atop completed Launchpad
      const boosterModel = this.modelLibrary?.ambient?.orbital_booster;
      const starshipModel = this.modelLibrary?.ambient?.orbital_starship;
      const rocketStage = strVal(b.rocketStage, 'empty');
      if (
        bType === 'launchpad' &&
        liveTelemetryAllowed &&
        buildProg >= 0.99 &&
        boosterModel &&
        Array.isArray(boosterModel.parts) &&
        (rocketStage === 'building_rocket' ||
          rocketStage === 'rocket_ready' ||
          rocketStage === 'building_sat' ||
          rocketStage === 'ready_to_launch')
      ) {
        const prog = clamp(numVal(b.rocketProgress, 0), 0, 1);
        const isBuildingRocket = rocketStage === 'building_rocket';
        const boosterProg = isBuildingRocket ? clamp(prog / 0.55, 0, 1) : 1.0;
        const boosterScaleY = isBuildingRocket ? clamp(0.25 + boosterProg * 0.75, 0.25, 1.0) : 1.0;
        const teamCols = this._getEntityTeamColors(sim, b);
        const padGlow =
          rocketStage === 'ready_to_launch'
            ? 1.55 + 0.25 * Math.sin(time * 5.0)
            : rocketStage === 'building_sat'
              ? 1.25
              : 0.95;
        // Same frame as the sim's flight poses (world units above the pad, pad yaw, one stage scale),
        // so the stack does not jump at liftoff or at the end of the restack.
        const parked = parkedStackPose(wx, wy, wz);

        pushItem(
          b,
          boosterModel as { parts: ModelPartLike[] },
          false,
          inCamera,
          inShadow,
          parked.booster.x,
          parked.booster.y,
          parked.booster.z,
          parked.booster.yaw,
          parked.booster.scale,
          parked.booster.scale * boosterScaleY,
          parked.booster.scale,
          encodeObjectId(objCounter++),
          teamCols,
          padGlow,
          boosterProg,
          0
        );

        if (starshipModel && Array.isArray(starshipModel.parts) && (!isBuildingRocket || prog > 0.55)) {
          const shipProg = isBuildingRocket ? clamp((prog - 0.55) / 0.45, 0, 1) : 1.0;
          const shipScaleY = isBuildingRocket ? clamp(0.25 + shipProg * 0.75, 0.25, 1.0) : 1.0;
          pushItem(
            b,
            starshipModel as { parts: ModelPartLike[] },
            false,
            inCamera,
            inShadow,
            parked.ship.x,
            parked.ship.y,
            parked.ship.z,
            parked.ship.yaw,
            parked.ship.scale,
            parked.ship.scale * shipScaleY,
            parked.ship.scale,
            encodeObjectId(objCounter++),
            teamCols,
            padGlow,
            shipProg,
            0
          );
        }
      }
    }

    // In-flight two-stage Starship missions (Super Heavy Booster + Starship Upper Stage)
    const boosterModel = this.modelLibrary?.ambient?.orbital_booster;
    const starshipModel = this.modelLibrary?.ambient?.orbital_starship;
    if (boosterModel && Array.isArray(boosterModel.parts)) {
      const orbitalSats = sim?.orbitalSats || (sim?.orbitalSat ? [sim.orbitalSat] : []);
      for (let sIdx = 0; sIdx < orbitalSats.length; sIdx++) {
        const sat = orbitalSats[sIdx];
        const rockets = sat?.launchingRockets || [];
        for (let rIdx = 0; rIdx < rockets.length; rIdx++) {
          const r = rockets[rIdx];
          if (!r) continue;
          const rTeam = numVal(r.team ?? sat?.team, 0);
          const teamCols = this._getEntityTeamColors(sim, { team: rTeam });
          const bStage = r.booster;
          const sStage = r.ship;
          if (bStage && bStage.visible !== false && !bStage.crashed) {
            const btx = Math.floor(bStage.x / TILE_SIZE);
            const btz = Math.floor(bStage.z / TILE_SIZE);
            if (this._isFriendlyTeam(sim, rTeam) || this._isBuildingExplored(sim, btx - 1, btz - 1, 2, 2)) {
              pushItem(
                { id: (r.id ?? 900000 + rIdx) * 2, team: rTeam, yaw: bStage.yaw },
                boosterModel as { parts: ModelPartLike[] },
                false,
                true,
                bStage.y < 24,
                bStage.x,
                bStage.y,
                bStage.z,
                bStage.yaw,
                LAUNCHPAD_STACK.stageScale,
                LAUNCHPAD_STACK.stageScale,
                LAUNCHPAD_STACK.stageScale,
                encodeObjectId(objCounter++),
                teamCols,
                bStage.throttle > 0.1 ? 1.85 : 1.1,
                1.0,
                0,
                bStage.pitch,
                bStage.roll
              );
            }
          }
          if (
            sStage &&
            sStage.visible !== false &&
            !sStage.crashed &&
            starshipModel &&
            Array.isArray(starshipModel.parts)
          ) {
            const stx = Math.floor(sStage.x / TILE_SIZE);
            const stz = Math.floor(sStage.z / TILE_SIZE);
            if (this._isFriendlyTeam(sim, rTeam) || this._isBuildingExplored(sim, stx - 1, stz - 1, 2, 2)) {
              pushItem(
                { id: (r.id ?? 900000 + rIdx) * 2 + 1, team: rTeam, yaw: sStage.yaw },
                starshipModel as { parts: ModelPartLike[] },
                false,
                true,
                sStage.y < 24,
                sStage.x,
                sStage.y,
                sStage.z,
                sStage.yaw,
                LAUNCHPAD_STACK.stageScale,
                LAUNCHPAD_STACK.stageScale,
                LAUNCHPAD_STACK.stageScale,
                encodeObjectId(objCounter++),
                teamCols,
                sStage.flameKind === 'reentry_plasma' ? 2.15 : sStage.throttle > 0.1 ? 1.85 : 1.15,
                1.0,
                0,
                sStage.pitch,
                sStage.roll
              );
            }
          }
        }
      }
    }

    // Map Salvage Relays (neutral / captured Alloy capture points)
    const salvageNodes = sim?.salvageNodes || [];
    const salvageModel = models.salvageNode;
    if (salvageModel && Array.isArray(salvageModel.parts)) {
      for (let i = 0; i < salvageNodes.length; i++) {
        const sn = salvageNodes[i];
        if (!sn) continue;
        const inCamera = sn.x + 5 >= cMinX && sn.x - 5 <= cMaxX && sn.z + 5 >= cMinZ && sn.z - 5 <= cMaxZ;
        const inShadow = sn.x + 5 >= sMinX && sn.x - 5 <= sMaxX && sn.z + 5 >= sMinZ && sn.z - 5 <= sMaxZ;
        if (!inCamera && !inShadow) continue;
        const snTx = sn.tx ?? Math.floor(sn.x / TILE_SIZE);
        const snTz = sn.tz ?? Math.floor(sn.z / TILE_SIZE);
        if (!this._isBuildingExplored(sim, snTx, snTz, 1, 1)) continue;
        const factionColors =
          sn.owner >= 0 ? this._getEntityTeamColors(sim, { team: sn.owner }) : SALVAGE_NEUTRAL_COLORS;
        pushItem(
          { id: 90000 + sn.id, yaw: sn.animPhase || 0, animPhase: sn.animPhase || 0, type: 'salvageNode' },
          salvageModel as { parts: ModelPartLike[] },
          true,
          inCamera,
          inShadow,
          sn.x,
          sn.y ?? this.sampleTerrainHeight(sn.x, sn.z),
          sn.z,
          0,
          1,
          1,
          1,
          encodeObjectId(objCounter++),
          factionColors,
          sn.owner >= 0 ? 1.25 : 0.7,
          1.0,
          0
        );
      }
    }

    // World Scrap Yards / Salvage Fields (finite Alloy deposits scaling with remaining amount)
    const scrapFields = sim?.scrapFields || [];
    const scrapModel = this.modelLibrary?.features?.scrapPile || this.modelLibrary?.models?.scrapPile;
    if (scrapModel && Array.isArray(scrapModel.parts)) {
      for (let i = 0; i < scrapFields.length; i++) {
        const sf = scrapFields[i];
        if (!sf) continue;
        const wx = sf.x ?? ((sf.tx ?? 0) + 0.5) * TILE_SIZE;
        const wz = sf.z ?? ((sf.tz ?? 0) + 0.5) * TILE_SIZE;
        const tx = sf.tx ?? Math.floor(wx / TILE_SIZE);
        const tz = sf.tz ?? Math.floor(wz / TILE_SIZE);
        const [inCamera, inShadow] = checkPointCullVisibility(wx, wz, 5, camBounds, shadowBounds);
        if ((!inCamera && !inShadow) || !this._isBuildingExplored(sim, tx, tz, 1, 1)) continue;
        const memSf = getRememberedScrapField(sim, sf, localTeam, this.ignoreFog);
        if (memSf.depleted || memSf.amount <= 0) continue;
        const wy = sf.y ?? this.sampleTerrainHeight(wx, wz);
        const maxAmt = Math.max(1, sf.maxAmount || 3200);
        const frac = clamp(memSf.amount / maxAmt, 0, 1);
        let sc = 0.45 + 0.55 * frac;
        if (sf.isWreckagePile && sim?.structuralBreakups?.length && !sim.gameOver) {
          const wreck = sim.structuralBreakups.find(
            (b) => b.unit && Math.abs(b.x - wx) < 0.15 && Math.abs(b.z - wz) < 0.15
          );
          if (wreck) sc *= clamp(((sim.time ?? 0) - wreck.startedAt - 0.51) * 2.4, 0, 1);
          if (sc < 0.01) continue;
        }
        const yaw = sf.yaw ?? (i * 1.73) % (Math.PI * 2);
        pushItem(
          { id: 85000 + (sf.id ?? i), yaw, type: 'scrapPile' },
          scrapModel as { parts: ModelPartLike[] },
          true,
          inCamera,
          inShadow,
          wx,
          wy,
          wz,
          yaw,
          sc,
          sc,
          sc,
          encodeObjectId(objCounter++),
          SCRAP_COLORS,
          0.78 + 0.44 * frac,
          1.0,
          0
        );
      }
    }

    // Units
    for (let i = 0, units = sim?.units || []; i < units.length; i++) {
      const u = units[i] as RenderEntityData | undefined;
      if (!u || (u.hp !== undefined && u.hp <= 0)) continue;
      const uType = strVal(u.type);
      const uTeam = numVal(u.team, 0);
      const teamFaction = strVal(u.faction) || strVal(sim?.teams?.[uTeam]?.faction) || 'ironbloom';
      const model = this._getUnitModel(uType, teamFaction);
      if (!model || !Array.isArray(model.parts)) continue;

      const ux = numVal(u.x, 0);
      const uz = numVal(u.z, 0);
      const wx = lerp(numVal(u.prevX, ux), ux, alpha);
      const wz = lerp(numVal(u.prevZ, uz), uz, alpha);
      const uPad = 4.5;
      const inCamera = wx + uPad >= cMinX && wx - uPad <= cMaxX && wz + uPad >= cMinZ && wz - uPad <= cMaxZ;
      const inShadow = wx + uPad >= sMinX && wx - uPad <= sMaxX && wz + uPad >= sMinZ && wz - uPad <= sMaxZ;
      if (!inCamera && !inShadow) continue;
      if (
        !this._isFriendlyTeam(sim, uTeam) &&
        (!this._isWorldVisible(sim, wx, wz) ||
          isEnemyUnitConcealedToViewer(u as unknown as VisibilityUnitLike, visSim, localTeam, this.ignoreFog))
      ) {
        continue;
      }
      let wy = this.sampleTerrainHeight(wx, wz);
      const isFlying = Boolean(u.flying || UNITS[uType]?.flying);
      if (isFlying) {
        const hoverH = optNum(u.hoverHeight) ?? UNITS[uType]?.hoverHeight ?? 3.8;
        wy += hoverH + Math.sin(time * 4 + numVal(u.id, i)) * 0.14;
      } else if (u.maglev || UNITS[uType]?.maglev) {
        const hoverOff = optNum(u.hoverOffset) ?? UNITS[uType]?.hoverOffset ?? 0.35;
        wy =
          (optNum(u.y) !== undefined ? numVal(u.y, wy) : wy) + hoverOff + Math.sin(time * 6 + numVal(u.id, i)) * 0.05;
      } else if (optNum(u.y) !== undefined) {
        wy = numVal(u.y, wy);
      }
      const uYaw = numVal(u.yaw, 0);
      const yaw = lerpAngle(numVal(u.prevYaw, uYaw), uYaw, alpha);
      const vetStyle = getUnitVeterancyStyle(u);
      const uScale = getUnitVisualScale(uType) * vetStyle.scaleMult;
      const hitFlash = numVal(u.hitFlash, 0);
      let hitPitch = 0;
      let hitRoll = 0;
      if (hitFlash > 0.005 && !reducedMotion) {
        let hf = _unitHitTiltCache.get(u);
        if (!hf) {
          hf = { prev: 0, ang: (numVal(u.id, i) * 2.399963) % (Math.PI * 2) };
          _unitHitTiltCache.set(u, hf);
        } else if (hitFlash > hf.prev + 0.15) {
          hf.ang = (hf.ang + 2.399963 + (time % 1.0) * 1.7) % (Math.PI * 2);
        }
        hf.prev = hitFlash;
        const tilt = hitFlash * hitFlash * 0.11;
        hitPitch = Math.cos(hf.ang) * tilt;
        hitRoll = Math.sin(hf.ang) * tilt;
      } else {
        const hf = _unitHitTiltCache.get(u);
        if (hf && hf.prev > 0) hf.prev = 0;
      }

      pushItem(
        u,
        model as { parts: ModelPartLike[] },
        false,
        inCamera,
        inShadow,
        wx,
        wy,
        wz,
        yaw,
        uScale,
        uScale,
        uScale,
        encodeObjectId(objCounter++),
        this._getEntityTeamColors(sim, u),
        vetStyle.emissiveBoost,
        1.0,
        hitFlash,
        hitPitch,
        hitRoll
      );
    }

    if (breakups)
      for (const entry of breakups.values()) {
        for (const piece of entry.parts) {
          if (!piece.visible) continue;
          const shadow = piece.cx >= sMinX && piece.cx <= sMaxX && piece.cz >= sMinZ && piece.cz <= sMaxZ;
          pushItem(
            entry.entity,
            piece.section.model,
            true,
            true,
            shadow,
            piece.cx,
            piece.cy,
            piece.cz,
            0,
            1,
            1,
            1,
            encodeObjectId(objCounter++),
            entry.colors,
            1 - piece.progress * 0.91,
            entry.entity.buildProgress ?? 1,
            0
          );
          const slot = drawList[itemCount - 1];
          slot.finish = piece.finish;
          slot.fractureAge = piece.heat;
          slot._partMats![0] = piece.matrix;
          slot._matsReady = true;
        }
      }

    // Every visible sortie member is an instance of one of three shared meshes.
    const flight = prepareSwarmFlight(this, sim, alpha, camBounds);
    if (flight) {
      for (let k = 0; k < flight.count; k++) {
        const craft = flight.pool[k];
        const model = this.modelLibrary?.ambient?.[craft.type];
        if (!model?.parts) continue;
        const shadow = craft.x >= sMinX && craft.x <= sMaxX && craft.z >= sMinZ && craft.z <= sMaxZ;
        pushItem(
          craft,
          model as { parts: ModelPartLike[] },
          false,
          true,
          shadow,
          craft.x,
          craft.y,
          craft.z,
          craft.yaw,
          craft.scale,
          craft.scale,
          craft.scale,
          encodeObjectId(objCounter++),
          this._getEntityTeamColors(sim, craft),
          1.18,
          1,
          0,
          craft.pitch,
          craft.roll
        );
      }
    }

    // Seep Mother Nodes
    const seeps = sim?.seeps || sim?.map?.seepNodes || sim?.map?.seeps || this.map?.seepNodes || this.map?.seeps || [];
    const seepModel = this.modelLibrary?.crystals?.seep;
    if (seepModel) {
      const wrappedSeep = Array.isArray(seepModel.parts)
        ? (seepModel as { parts: ModelPartLike[] })
        : { parts: [seepModel as ModelPartLike] };
      for (let i = 0; i < seeps.length; i++) {
        const s = seeps[i];
        if (!s) continue;
        const wx = optNum(s.x) ?? (numVal(s.tx, 0) + 0.5) * TILE_SIZE;
        const wz = optNum(s.z) ?? (numVal(s.tz, 0) + 0.5) * TILE_SIZE;
        const tx = optNum(s.tx) ?? Math.floor(wx / TILE_SIZE);
        const tz = optNum(s.tz) ?? Math.floor(wz / TILE_SIZE);
        const [inCamera, inShadow] = checkPointCullVisibility(wx, wz, 5, camBounds, shadowBounds);
        if ((!inCamera && !inShadow) || !this._isBuildingExplored(sim, tx, tz, 1, 1)) continue;
        const wy = optNum(s.y) ?? this.sampleTerrainHeight(wx, wz);
        pushItem(
          s as RenderEntityData,
          wrappedSeep,
          true,
          inCamera,
          inShadow,
          wx,
          wy,
          wz,
          numVal(s.yaw, 0),
          1,
          1,
          1,
          encodeObjectId(objCounter++),
          SEEP_COLORS,
          1.15 + 0.25 * Math.sin(time * 2.5 + i),
          1.0,
          0
        );
      }
    }

    // Dynamic / Preview Props (static map.props are hardware-instanced via _propBatches)
    const previewProps = sim?.previewProp ? [sim.previewProp] : sim?.dynamicProps || [];
    if (previewProps.length > 0) {
      const propModels = this.modelLibrary?.props || {};
      const defaultPropColors = getFactionColors('ironbloom');
      for (let i = 0; i < previewProps.length; i++) {
        const p = previewProps[i];
        if (!p) continue;
        const pm = propModels[p.type] || propModels.rockCrag || propModels.ruin;
        if (!pm) continue;
        const wrappedProp = Array.isArray(pm.parts)
          ? (pm as { parts: ModelPartLike[] })
          : { parts: [pm as ModelPartLike] };
        const wx = p.x ?? 0;
        const wz = p.z ?? 0;
        const wy = p.y ?? this.sampleTerrainHeight(wx, wz);
        const sc = p.scale ?? 1.0;
        pushItem(
          p as unknown as RenderEntityData,
          wrappedProp,
          false,
          true,
          true,
          wx,
          wy,
          wz,
          p.yaw || 0,
          sc,
          sc,
          sc,
          encodeObjectId(objCounter++),
          defaultPropColors,
          1.0,
          1.0,
          0
        );
      }
    }

    drawList.length = itemCount;
    return drawList;
  },

  _disposeEntityPartBatches(this: RendererContext, freeGpu = true): void {
    disposeSharedPartBatches(this.gl, this._entityPartBatches, freeGpu);
    resetStructureDebris(this);
    disposeMeshSections(this, freeGpu);
  },

  _drawEntitiesShadowInstanced(
    this: RendererContext,
    drawList: RenderableItem[],
    sim: RenderSimulationLike | null | undefined,
    time: number
  ): boolean {
    const gl = this.gl;
    const smProg = this.programs.shadowMatrixInstanced;
    if (!smProg || !canUseHardwareInstancing(gl)) {
      return false;
    }

    _activeShadowBatches.length = 0;
    _fallbackShadowParts.length = 0;

    for (let i = 0; i < drawList.length; i++) {
      const item = drawList[i];
      if (!item.inShadow) continue;
      forEachRenderablePartMat(this, item, time, sim, (part, m) => {
        const batch = getOrCreatePartBatch(this, part);
        if (!batch) {
          _fallbackShadowParts.push({ part, worldMat: m });
          return;
        }
        const idx = batch.shadowCount;
        const data = ensurePartShadowStorage(gl, batch, idx + 1);
        packPartShadowInstance(data, idx, m);
        if (idx === 0) _activeShadowBatches.push(batch);
        batch.shadowCount = idx + 1;
      });
    }

    if (_activeShadowBatches.length > 0) {
      gl.useProgram(smProg);
      if (smProg._uniforms.uLightViewProj) {
        gl.uniformMatrix4fv(smProg._uniforms.uLightViewProj, false, this._lightViewProj);
      }
      flushShadowPartBatches(gl, _activeShadowBatches, this._stats);
    }

    if (_fallbackShadowParts.length > 0 && this.programs.shadowDepth) {
      const sProg = this.programs.shadowDepth;
      gl.useProgram(sProg);
      if (sProg._uniforms.uLightViewProj) {
        gl.uniformMatrix4fv(sProg._uniforms.uLightViewProj, false, this._lightViewProj);
      }
      for (let f = 0; f < _fallbackShadowParts.length; f++) {
        const entry = _fallbackShadowParts[f];
        gl.uniformMatrix4fv(sProg._uniforms.uModel, false, entry.worldMat);
        drawSinglePartMesh(gl, entry.part, this._stats);
      }
      _fallbackShadowParts.length = 0;
    }

    _activeShadowBatches.length = 0;
    return true;
  },

  _drawEntitiesGBuffer(
    this: RendererContext,
    drawList: RenderableItem[],
    sim: RenderSimulationLike | null | undefined,
    camera: CameraLike,
    time: number
  ): void {
    if (drawList.length === 0) return;
    const gl = this.gl;
    const iProg = this.programs.meshCelInstanced;
    const canInstance = Boolean(
      iProg &&
      typeof gl.createVertexArray === 'function' &&
      typeof gl.vertexAttribDivisor === 'function' &&
      typeof gl.drawElementsInstanced === 'function'
    );

    if (canInstance && iProg) {
      const reduced = isRenderReducedMotion(this);
      _activeGbufBatches.length = 0;
      _fallbackGbufParts.length = 0;

      for (let i = 0; i < drawList.length; i++) {
        const item = drawList[i];
        if (!item.inCamera) continue;

        let vetRank = 0.0;
        let trimR = 1.0;
        let trimG = 0.84;
        let trimB = 0.25;
        let vetTint: readonly [number, number, number] | null = null;
        let stealthFade = 0.0;
        if (!item.isBuilding) {
          const vetStyle = getUnitVeterancyStyle(item.entity);
          vetRank = vetStyle.vetRank;
          vetTint = vetStyle.tint;
          if (vetStyle.trimColor) {
            trimR = vetStyle.trimColor[0] ?? 1.0;
            trimG = vetStyle.trimColor[1] ?? 0.84;
            trimB = vetStyle.trimColor[2] ?? 0.25;
          }
          stealthFade = getUnitStealthFade(item.entity, sim as Parameters<typeof getUnitStealthFade>[1]);
        } else {
          vetRank = architecturalLighting(item, reduced);
          stealthFade = item.entity?.type === 'sleeper' && item.entity?.stealthed ? 0.72 : 0.0;
        }

        const clampedSnow = computeEntitySnowCover(this, item);

        const fc = item.factionColors;
        const pCol = fc.primary;
        const sCol = fc.secondary;
        const aCol = fc.accent;

        forEachRenderablePartMat(this, item, time, sim, (part, m) => {
          const batch = getOrCreatePartBatch(this, part);
          if (!batch) {
            _fallbackGbufParts.push({ item, part, worldMat: m });
            return;
          }
          let tintR = vetTint ? vetTint[0] : 1.0;
          let tintG = vetTint ? vetTint[1] : 1.0;
          let tintB = vetTint ? vetTint[2] : 1.0;
          if (!item.isBuilding && part.role === 'cargo' && item.entity?.type !== 'salvager') {
            const isVoltaic = item.entity.cargoType === 'voltaic' || item.entity.cargoVariant === 2;
            const cCol = isVoltaic ? PALETTE.vitrix.voltaicMid : PALETTE.vitrix.viridianCore;
            tintR = cCol[0] ?? 1.0;
            tintG = cCol[1] ?? 1.0;
            tintB = cCol[2] ?? 1.0;
          }

          const idx = batch.gbufCount;
          const data = ensurePartGbufStorage(gl, batch, idx + 1);
          packPartGbufInstance(
            data,
            idx,
            m,
            pCol,
            item.objectId,
            sCol,
            item.hitFlash,
            aCol,
            item.emissiveBoost,
            tintR,
            tintG,
            tintB,
            item.buildProgress,
            trimR,
            trimG,
            trimB,
            vetRank,
            clampedSnow,
            stealthFade,
            item.finish,
            item.fractureAge
          );

          if (idx === 0) _activeGbufBatches.push(batch);
          batch.gbufCount = idx + 1;
        });
      }

      if (_activeGbufBatches.length > 0) {
        gl.useProgram(iProg);
        this._bindCommonLightingUniforms(iProg, camera, time);
        flushGbufPartBatches(gl, _activeGbufBatches, this._stats);
      }

      if (_fallbackGbufParts.length === 0) return;
    }

    const mProg = this.programs.meshCel;
    if (!mProg) {
      _fallbackGbufParts.length = 0;
      return;
    }
    const u = mProg._uniforms;
    gl.useProgram(mProg);
    this._bindCommonLightingUniforms(mProg, camera, time);

    gl.uniform3f(u.uTint, 1, 1, 1);
    const uniformCache: MeshCelUniformCache = {
      lastFactionColors: null,
      lastHitFlash: NaN,
      lastEmissive: NaN,
      lastBuildProg: NaN,
      lastVetRank: NaN,
      lastTrimColor: null,
      lastStealth: NaN,
      lastSnow: NaN,
      lastTint: null,
    };

    if (canInstance && _fallbackGbufParts.length > 0) {
      for (let f = 0; f < _fallbackGbufParts.length; f++) {
        const entry = _fallbackGbufParts[f];
        bindMeshCelItemUniforms(this, gl, u, entry.item, sim, uniformCache);
        drawMeshCelPart(this, gl, u, entry.item, entry.part, entry.worldMat, uniformCache);
      }
      _fallbackGbufParts.length = 0;
      return;
    }

    for (let i = 0; i < drawList.length; i++) {
      const item = drawList[i];
      if (!item.inCamera) continue;

      bindMeshCelItemUniforms(this, gl, u, item, sim, uniformCache);
      forEachRenderablePartMat(this, item, time, sim, (part, worldMat) => {
        drawMeshCelPart(this, gl, u, item, part, worldMat, uniformCache);
      });
    }
  },

  _drawGBufferPass(
    this: RendererContext,
    drawList: RenderableItem[],
    sim: RenderSimulationLike | null | undefined,
    camera: CameraLike,
    time: number,
    uiState: RenderUiStateLike | null = null
  ): void {
    const gl = this.gl;
    if (!this.gbuffer) return;
    this._commonTexturesBoundSeq = -1;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.gbuffer.fbo);
    gl.viewport(0, 0, this.gbuffer.width, this.gbuffer.height);

    // Ensure depth/color write masks are enabled BEFORE clearing, or prior passes can mask depth clears
    gl.depthMask(true);
    gl.colorMask?.(true, true, true, true);
    gl.disable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);

    // Clear each MRT attachment cleanly
    gl.clearBufferfv(gl.COLOR, 0, CLEAR_COLOR_0);
    gl.clearBufferfv(gl.COLOR, 1, CLEAR_COLOR_1);
    gl.clearBufferfv(gl.COLOR, 2, CLEAR_COLOR_2);
    gl.clearBufferfv(gl.DEPTH, 0, CLEAR_DEPTH_1);

    // 1. Terrain
    this._drawTerrainGBuffer(sim, camera, time, uiState);

    // 2. Buildings, Units, Seeps, Props
    this._drawEntitiesGBuffer(drawList, sim, camera, time);

    // 3 & 4. Hardware-Instanced Props, Ambients, Debris & Vitrix Crystals
    this._drawInstancedGBuffer(camera, time);

    this.expansionRenderer?.renderGBuffer?.(sim, { sim, camera, time, uiState, stats: this._stats });
    this.wave2Renderer?.drawGBuffer?.({ viewProj: camera.viewProj, view: camera.view, camera, time }, sim, time);

    gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  },

  _drawUnitZoomOutlines(
    this: RendererContext,
    drawList: RenderableItem[],
    sim: RenderSimulationLike | null | undefined,
    camera: CameraLike,
    time: number
  ): void {
    if (drawList.length === 0 || !this.gbuffer?.rt1) return;
    const camH = camera.height ?? camera.eye?.[1] ?? 48;
    const rawT = clamp((camH - 46.0) / 30.0, 0.0, 1.0);
    const zoomT = rawT * rawT * (3.0 - 2.0 * rawT);
    if (zoomT <= 0.01) return;

    const gl = this.gl;
    const oiProg = this.programs.unitOutlineInstanced;
    const canInstanceOutlines = Boolean(oiProg && canUseHardwareInstancing(gl));
    const prog = this.programs.unitOutline;
    if (!canInstanceOutlines && !prog) return;

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.width, this.height);
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.disable(gl.CULL_FACE);
    setStandardAlphaBlend(gl);

    const cssW = Math.max(1, this.canvas?.clientWidth || this.width);
    const dpr = clamp(this.width / cssW, 1.0, 3.0);
    const radiusPx = lerp(0.55, 2.85, zoomT) * dpr;
    const radNdcX = (radiusPx * 2.0) / Math.max(1, this.width);
    const radNdcY = (radiusPx * 2.0) / Math.max(1, this.height);

    if (canInstanceOutlines && oiProg) {
      bindUnitOutlineProgram(this, gl, oiProg, camera, time, radNdcX, radNdcY);

      _activeOutlineBatches.length = 0;
      _fallbackOutlineParts.length = 0;

      forEachOutlineUnit(drawList, (item, r, g, b) => {
        forEachRenderablePartMat(this, item, time, sim, (part, m) => {
          const batch = getOrCreatePartBatch(this, part);
          if (!batch) {
            _fallbackOutlineParts.push({ part, worldMat: m, r, g, b, objectId: item.objectId });
            return;
          }
          const idx = batch.outlineCount;
          const data = ensurePartOutlineStorage(gl, batch, idx + 1);
          packPartOutlineInstance(data, idx, m, r, g, b, item.objectId);
          if (idx === 0) _activeOutlineBatches.push(batch);
          batch.outlineCount = idx + 1;
        });
      });

      if (_activeOutlineBatches.length > 0) {
        flushOutlinePartBatches(gl, _activeOutlineBatches, this._stats);
      }

      if (_fallbackOutlineParts.length > 0 && prog) {
        const u = bindUnitOutlineProgram(this, gl, prog, camera, time, radNdcX, radNdcY);
        for (let f = 0; f < _fallbackOutlineParts.length; f++) {
          const entry = _fallbackOutlineParts[f];
          if (u.uOutlineColor) gl.uniform3f(u.uOutlineColor, entry.r, entry.g, entry.b);
          if (u.uObjectId) gl.uniform1f(u.uObjectId, entry.objectId);
          if (u.uModel) gl.uniformMatrix4fv(u.uModel, false, entry.worldMat);
          gl.bindVertexArray(entry.part.vao);
          gl.drawElementsInstanced(gl.TRIANGLES, entry.part.indexCount, gl.UNSIGNED_INT, 0, 8);
          this._stats.drawCalls++;
          this._stats.triangles += (entry.part.indexCount / 3) * 8;
        }
        _fallbackOutlineParts.length = 0;
      }

      gl.bindVertexArray(null);
      gl.disable(gl.BLEND);
      gl.depthMask(true);
      gl.enable(gl.CULL_FACE);
      return;
    }

    if (!prog) return;
    const u = bindUnitOutlineProgram(this, gl, prog, camera, time, radNdcX, radNdcY);

    forEachOutlineUnit(drawList, (item, r, g, b) => {
      if (u.uOutlineColor) gl.uniform3f(u.uOutlineColor, r, g, b);
      if (u.uObjectId) gl.uniform1f(u.uObjectId, item.objectId);

      forEachRenderablePartMat(this, item, time, sim, (part, worldMat) => {
        if (u.uModel) gl.uniformMatrix4fv(u.uModel, false, worldMat);
        gl.bindVertexArray(part.vao);
        gl.drawElementsInstanced(gl.TRIANGLES, part.indexCount, gl.UNSIGNED_INT, 0, 8);
        this._stats.drawCalls++;
        this._stats.triangles += (part.indexCount / 3) * 8;
      });
    });

    gl.bindVertexArray(null);
    gl.disable(gl.BLEND);
    gl.depthMask(true);
    gl.enable(gl.CULL_FACE);
  },
};
