import { bindLens, holeOf, unsettle } from './blackHole.js';
import { fillMesh } from '../meshStore.js';
/**
 * Entity model lookup, articulated part animation (turrets, barrels, harvester scoops,
 * crane/radar/gate animation), renderable list building, and G-Buffer entity & MRT pass.
 */

import { submergedLens } from './story/water.js';
import { storyCast } from './story/roles.js';
import { campaignFieldIdentity } from '../../game/campaign/runtime/fieldIdentity.js';
import { prepareBreakups, resetStructureDebris, UNOWNED_COLORS } from './structuralDebris.js';
import { visibleBridgeSurface } from './bridgeSurface.js';
import { sampleJoints, type JointPose } from './poseSamples.js';
import { renderGroundY, renderTime, renderX, renderYaw, renderZ, snapshotDelay } from './motion.js';
import { launchPose } from './orbitalMotion.js';
import { visibleHitFlash } from './hitFlash.js';
import { disposeMeshSections } from './fractureMesh.js';
import {
  applyUnitJoint,
  composeUnitPart,
  resolvePartParent,
  sampleUnitPose,
  isCollecting,
  cargoTint,
  feedVisible,
  type UnitPose,
} from './unitAnim.js';
import { prepareHeavyFlight } from './heavyFlight.js';
import { prepareSwarmFlight } from './swarmFlight.js';
import { frameViews } from './propCulling.js';
import { TILE_SIZE, clamp, lerp, Mat4 } from '../math.js';
import { setStaticSampler } from '../gl.js';
import {
  canUseHardwareInstancing,
  drawSinglePartMesh,
  ENTITY_SHADOW_STRIDE_FLOATS,
  packPartMaterial,
  packMat4Rows3x4,
  setStandardAlphaBlend,
} from './partBatchPool.js';
import {
  EntityPartBatch,
  EntityFrame,
  SHADOW,
  SURFACE,
  OUTLINE,
  ENTITY_INSTANCE_FLOATS,
  type EntityPass,
  releaseEntityInstances,
  visiblePartPasses,
} from './entityInstances.js';
import { applyDefaultPartTransform, computeNormalMat3Into, numVal, optNum, strVal } from './subRendererCommon.js';
import { PALETTE } from '../../assets/palette.js';
import { BUILDINGS, UNITS } from '../../game/config.js';
import { entranceYaw, siteContext } from './siteContext.js';
import {
  buildingFootprintVisible,
  getRememberedEnemyBuildings,
  getRememberedSalvageNode,
  getRememberedScrapField,
} from '../../game/fogMemory.js';
import { LAUNCHPAD_STACK, parkedStackPose } from '../../game/launchpadStack.js';
import {
  applyGateDoorTransform,
  computeBuildingPartTransform,
  sampleBuildingDrive,
  shouldSkipBuildingPart,
  type BuildingPartTransform,
} from './buildingAnim.js';
import type { DriveClock } from './buildingDrives.js';
import { fitBuildingFoundation } from './buildingFoundation.js';
import {
  isEnemySleeperHiddenToViewer,
  isEnemyUnitConcealedToViewer,
  type VisibilityBuildingLike,
  type VisibilitySimLike,
  type VisibilityUnitLike,
} from '../../game/visibilityHelpers.js';
import { isRenderReducedMotion } from './postProcess.js';
import { isEntitySelected, selectionColor } from './selectionMark.js';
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
  type FactionColorSet,
  type ModelEntryLike,
  type ModelPartLike,
  type RenderEntityData,
  type RenderSimulationLike,
  type RenderUiStateLike,
  type RenderableItem,
  type RendererContext,
} from './programsAndBuffers.js';

const CLEAR_COLOR_0 = new Float32Array([PALETTE.ink[0], PALETTE.ink[1], PALETTE.ink[2], 1.0]);
// Encoded (-1,-1) is outside the unit normal disk, even after RGBA8 rounding.
// The composite can distinguish space from distant surfaces with saturated depth.
const CLEAR_COLOR_1 = new Float32Array([0.0, 0.0, 1.0, 0.0]);
const CLEAR_COLOR_2 = new Float32Array([0.0, 0.0, 0.0, 0.0]);
const CLEAR_DEPTH_1 = new Float32Array([1.0]);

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
const ORIGIN = [0, 0, 0];
const groundedAxles = Mat4.create();
const BUILDING_SCALE_SCRATCH = { sx: 1, sy: 1, sz: 1 };

function computeBuildingScaleInto(
  model: ModelEntryLike & { parts: ModelPartLike[] },
  bType: string,
  def: { isWall?: boolean },
  buildProg: number,
  yardTier: number,
  out: { sx: number; sy: number; sz: number }
): void {
  const baseScaleY = buildProg < 1.0 ? 0.14 + 0.86 * buildProg : 1.0;
  if (model.nativeScale) {
    out.sx = 1.0;
    out.sy = baseScaleY;
    out.sz = 1.0;
    return;
  }
  const isWallB = Boolean(def.isWall);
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
  out.sx = (isWallB ? 1.0 : 1.2) * tierXZ;
  out.sy = baseScaleY * (isWallB ? 1.25 : 1.32) * tierY;
  out.sz = (isWallB ? 1.0 : 1.2) * tierXZ;
}

/**
 * Applies frozen last-seen turret aim and gate state to a remembered enemy building ghost
 * without introducing any live tracking, recoil, or dynamic work animation.
 */
function applyFogGhostStaticPose(part: ModelPartLike, entity: RenderEntityData, out: BuildingPartTransform): void {
  if (!entity._isFogGhost) return;
  const role = part.role || 'body';
  if (applyGateDoorTransform(role, numVal(entity.gateOpen, 0), out)) return;
  const constructing = optNum(entity.buildProgress) !== undefined && numVal(entity.buildProgress, 1) < 1.0;
  if (constructing) return;
  if (
    role === 'turret' ||
    role === 'head' ||
    (!part.parent && (role === 'barrel' || role === 'barrelL' || role === 'barrelR' || role === 'launcherPod'))
  ) {
    out.ry = numVal(entity.turretYaw ?? entity.yaw, 0) - numVal(entity.yaw, 0);
  }
}

function computeUnitBodyMotion(
  entity: RenderEntityData,
  time: number,
  sm: UnitSecondaryMotion,
  stride: number,
  walkPhase: number,
  out: { rx: number; rz: number; ty: number }
): { rx: number; rz: number; ty: number } {
  let rx = 0;
  let ty = 0;
  if (entity.type === 'harvester') {
    rx = Math.sin(time * 9.0) * 0.03 * stride;
  } else if (entity.type === 'droid' || entity.type === 'purge') {
    ty = Math.abs(Math.sin(walkPhase)) * 0.06 * stride;
  }
  out.rx = rx + sm.chassisPitch;
  out.rz = sm.chassisRoll;
  out.ty = ty + sm.chassisBob;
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
  if (u.uObjectId) gl.uniform1f(u.uObjectId, surfaceId(ctx, item));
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

const outlineScratch = [0, 0, 0];
function writeOutlineColor(
  col: readonly [number, number, number] | number[],
  out: Float32Array | number[],
  offset: number
): void {
  // Lift very dark faction primaries slightly so comic outlines pop against dark asphalt
  const maxC = Math.max(col[0] ?? 0, col[1] ?? 0, col[2] ?? 0, 0.001);
  const lift = maxC < 0.72 ? 0.78 / maxC : 1.05;
  out[offset] = clamp((col[0] ?? 1) * lift, 0, 1.2);
  out[offset + 1] = clamp((col[1] ?? 1) * lift, 0, 1.2);
  out[offset + 2] = clamp((col[2] ?? 1) * lift, 0, 1.2);
}

/** A selected unit wears the selection colour. The rest keep their team colour. */
function outlineColor(
  ctx: RendererContext,
  sim: RenderSimulationLike | null | undefined,
  item: RenderableItem
): readonly [number, number, number] | number[] {
  return isEntitySelected(item.entity, ctx._selectedIds)
    ? selectionColor(ctx, sim, numVal(item.entity.team, 0))
    : item.factionColors.primary;
}

const outlinePalette = new Float32Array(16 * 3);
function outlineSlot(ctx: RendererContext, item: RenderableItem): number {
  return (numVal(item.entity.team, 0) & 7) + (isEntitySelected(item.entity, ctx._selectedIds) ? 8 : 0);
}

// Keep the weathering seed in the fractional part. The integer identifies a palette
// entry only for units, so overlapping props and the 255th entity cannot acquire halos.
function surfaceId(ctx: RendererContext, item: RenderableItem): number {
  return ctx.programs.unitOutlineScreen && !item.isBuilding && typeof item.entity.team === 'number'
    ? 1 + outlineSlot(ctx, item) + item.objectId
    : item.objectId;
}

function forEachOutlineUnit(
  ctx: RendererContext,
  sim: RenderSimulationLike | null | undefined,
  drawList: RenderableItem[],
  visit: (item: RenderableItem, r: number, g: number, b: number) => void
): void {
  for (let i = 0; i < drawList.length; i++) {
    const item = drawList[i];
    if (!item.inCamera || item.isBuilding || typeof item.entity?.team !== 'number') continue;
    writeOutlineColor(outlineColor(ctx, sim, item), outlineScratch, 0);
    visit(item, outlineScratch[0], outlineScratch[1], outlineScratch[2]);
  }
}

function prepareEntityFrame(
  ctx: RendererContext,
  list: RenderableItem[],
  sim: RenderSimulationLike | null | undefined,
  time: number,
  pass: EntityPass
): EntityFrame {
  const frame = ctx._entityFrame ?? (ctx._entityFrame = new EntityFrame());
  if (!frame.begin(ctx._frameRenderSeq, list, pass)) return frame;
  const map = ctx._entityPartBatches ?? (ctx._entityPartBatches = new Map());
  const views = frameViews.get(ctx);
  const reduced = isRenderReducedMotion(ctx);
  for (let i = 0; i < list.length; i++) {
    const item = list[i];
    const cast = pass === SHADOW && item.inShadow;
    if (!cast && !item.inCamera) continue;
    ctx._ensurePartMats?.(item, time, sim);
    const matrices = item._partMats;
    if (!matrices) continue;
    const outlined = item.inCamera && !item.isBuilding && typeof item.entity.team === 'number';
    const flags = (cast ? SHADOW : 0) | (item.inCamera ? SURFACE : 0) | (outlined ? OUTLINE : 0);
    const vet = item.inCamera && !item.isBuilding ? getUnitVeterancyStyle(item.entity) : null;
    const rank = vet?.vetRank ?? architecturalLighting(item, reduced);
    const stealth = !item.inCamera
      ? 0
      : !item.isBuilding
        ? getUnitStealthFade(item.entity, sim as Parameters<typeof getUnitStealthFade>[1])
        : item.entity.type === 'sleeper' && item.entity.stealthed
          ? 0.72
          : 0;
    const snow = item.inCamera ? computeEntitySnowCover(ctx, item) : 0;
    const fc = item.factionColors;
    // All the parts share these attributes. Only the cargo tint can vary within a rig.
    const material = frame.material;
    if (item.inCamera) {
      const tint = vet?.tint;
      const trim = vet?.trimColor;
      packPartMaterial(
        material,
        0,
        fc.primary,
        surfaceId(ctx, item),
        fc.secondary,
        item.hitFlash,
        fc.accent,
        item.emissiveBoost,
        tint?.[0] ?? 1,
        tint?.[1] ?? 1,
        tint?.[2] ?? 1,
        item.buildProgress,
        trim?.[0] ?? 1,
        trim?.[1] ?? 0.84,
        trim?.[2] ?? 0.25,
        rank,
        snow,
        stealth,
        item.finish,
        item.fractureAge
      );
      const outline = material.length - 4;
      if (outlined) writeOutlineColor(outlineColor(ctx, sim, item), material, outline);
      else material[outline] = material[outline + 1] = material[outline + 2] = 0;
      material[outline + 3] = item.objectId;
    }
    const parts = item.model.parts;
    let batches = frame.byRig.get(parts);
    if (!batches) frame.byRig.set(parts, (batches = []));
    for (let j = 0; j < parts.length; j++) {
      const m = matrices[j];
      if (!m) continue;
      const part = parts[j];
      const geometry = part._batchGeometry ?? part;
      if (!geometry.vbo || !geometry.ebo || !geometry.indexCount) {
        const entry = { item, part, worldMat: m };
        if (cast) frame.shadowFallback.push(entry);
        if (item.inCamera) frame.surfaceFallback.push(entry);
        if (outlined) frame.outlineFallback.push(entry);
        continue;
      }
      const visible = views && geometry.bounds ? visiblePartPasses(views, geometry.bounds, m, flags) : flags;
      let batch = batches[j];
      if (batch?.part !== geometry) {
        batch = map.get(geometry) ?? new EntityPartBatch(geometry);
        map.set(geometry, batch);
        batches[j] = batch;
      }
      const row = frame.append(batch, flags, visible);
      if (row < 0) continue;
      const data = batch.data;
      const offset = row * ENTITY_INSTANCE_FLOATS;
      packMat4Rows3x4(data, offset, m);
      if (!(visible & SURFACE)) continue;
      data.set(material, offset + ENTITY_SHADOW_STRIDE_FLOATS);
      if (!item.isBuilding && (part.role === 'cargo' || part.feedPath) && item.entity.type !== 'salvager') {
        const tint = cargoTint(item.entity);
        data[offset + 24] = tint[0];
        data[offset + 25] = tint[1];
        data[offset + 26] = tint[2];
      }
    }
  }
  return frame;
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
  if (!item.isBuilding && (part.role === 'cargo' || part.feedPath) && item.entity?.type !== 'salvager') {
    targetTint = cargoTint(item.entity);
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
      if (role === 'sealedCore') return entity?.hasRelicId != null;
      if (role === 'cargo' && numVal(entity?.cargo, 0) <= 0) return true;
      if (role === 'payload') return !liveTelemetryAllowed || numVal(entity?.passengerCount, 0) <= 0;
      if (part.feedPath) return !entity || !liveTelemetryAllowed || !isCollecting(entity);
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
    drive?: DriveClock,
    unitPose?: UnitPose,
    joints?: JointPose
  ): void {
    if (!isBuilding) {
      if (unitPose && cachedSm) {
        composeUnitPart(out, parentMat, this._localPartMat, part, entity, unitPose, cachedSm, allParts);
        return;
      }
      // Isolated poses for off-screen previews and breakups without a cached draw item.
      const speed = Math.hypot(entity.vx ?? 0, entity.vz ?? 0);
      const state = cachedStateLower ?? (entity.state ?? '').toLowerCase();
      const sm = cachedSm ?? getUnitSecondaryMotion(entity, time, null, SEC_MOTION_SCRATCH);
      const pose = sampleUnitPose(
        this,
        entity,
        time,
        entity.x ?? 0,
        entity.z ?? 0,
        1,
        speed,
        state,
        isRenderReducedMotion(this)
      );
      composeUnitPart(out, parentMat, this._localPartMat, part, entity, pose, sm, allParts);
      return;
    }
    const pivot = part.pivot || ORIGIN;
    computeBuildingPartTransform(part, entity, sim, time, liveTelemetryAllowed, PART_TF_SCRATCH, drive, joints);
    if (!liveTelemetryAllowed) applyFogGhostStaticPose(part, entity, PART_TF_SCRATCH);
    const { rx, ry, rz, tx, ty, tz, sx, sy, sz } = PART_TF_SCRATCH;
    const px = pivot[0],
      py = pivot[1],
      pz = pivot[2];
    if (part.parent) {
      const parentPart = resolvePartParent(part, allParts);
      if (parentPart) {
        const pPivot = parentPart.pivot || ORIGIN;
        const tmpA = this._tmpMatA;
        const tmpB = this._tmpMatB;
        const tmpC = this._tmpMatC;
        computeBuildingPartTransform(
          parentPart,
          entity,
          sim,
          time,
          liveTelemetryAllowed,
          PARENT_TF_SCRATCH,
          drive,
          joints
        );
        if (!liveTelemetryAllowed) applyFogGhostStaticPose(parentPart, entity, PARENT_TF_SCRATCH);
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
        if (parentPart.parent) {
          const gpPart = resolvePartParent(parentPart, allParts);
          if (gpPart) {
            const gpPivot = gpPart.pivot || ORIGIN;
            computeBuildingPartTransform(
              gpPart,
              entity,
              sim,
              time,
              liveTelemetryAllowed,
              GRANDPARENT_TF_SCRATCH,
              drive,
              joints
            );
            if (!liveTelemetryAllowed) applyFogGhostStaticPose(gpPart, entity, GRANDPARENT_TF_SCRATCH);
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
    let unitPose: UnitPose | undefined;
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
      sm = getUnitSecondaryMotion(item.entity, time, motionState, SEC_MOTION_SCRATCH, item.joints);
      const stateLower = String(item.entity?.state || '').toLowerCase();
      const walkPhase = item.joints?.walkPhase ?? numVal(item.entity?.walkPhase, 0);
      const spd = motionState ? motionState.speed : Math.hypot(numVal(item.entity?.vx, 0), numVal(item.entity?.vz, 0));
      unitPose = sampleUnitPose(
        this,
        item.entity,
        time,
        item.wx,
        item.wz,
        item.sx,
        spd,
        stateLower,
        isRenderReducedMotion(this),
        item.yaw,
        item.joints?.turretYaw
      );
      if (item.entity.flying) {
        if (!unitPose.reduced) {
          bodyRx += sm.chassisPitch * 0.58 + unitPose.throttle * (item.entity.type === 'gunship' ? 0.13 : 0.045);
          bodyRz += unitPose.bank + (item.joints?.windRoll ?? item.entity.windRoll ?? 0);
        }
      } else if (item.model.independentSuspension) {
        // Axle centers stay on the road. Transfer just a small fraction of the
        // acceleration and turn response to the body, without the generic gait bob.
        Mat4.fromTRS(groundedAxles, item.wx, item.wy, item.wz, 0, item.yaw, 0, item.sx, item.sy, item.sz);
        if (!unitPose.reduced) {
          bodyRx += sm.chassisPitch * 0.09;
          bodyRz += sm.chassisRoll * 0.085;
        }
      } else if (!unitPose.reduced) {
        const bm = computeUnitBodyMotion(item.entity, time, sm, unitPose.stride, walkPhase, BODY_MOTION_SCRATCH);
        bodyRx += bm.rx;
        bodyRz += bm.rz;
        bodyTy += bm.ty;
      }
    }

    Mat4.fromTRS(this._modelMat, item.wx, bodyTy, item.wz, bodyRx, item.yaw, bodyRz, item.sx, item.sy, item.sz);

    const liveTelemetry = item.liveTelemetryAllowed ?? true;
    const drive =
      item.isBuilding && liveTelemetry && item.model.hasDrive
        ? sampleBuildingDrive(this, item.entity, sim, time, isRenderReducedMotion(this))
        : undefined;
    for (let p = 0; p < parts.length; p++) {
      const part = parts[p];
      if (
        this._shouldSkipPart(part, item.entity, item.isBuilding, sim, liveTelemetry) ||
        (part.feedPath && unitPose && !feedVisible(part.role, unitPose))
      ) {
        pMats[p] = null;
        continue;
      }
      let out = pool[cursor];
      if (!out) {
        out = new Float32Array(16);
        pool[cursor] = out;
      }
      cursor++;
      if (unitPose && sm) {
        const independent = item.model.independentSuspension;
        const root = independent && part.role?.startsWith('axle') ? groundedAxles : this._modelMat;
        const pi = part._parentIndex ?? -1;
        // Skipped parents have a null slot. Axles may use a different root from the chassis.
        const parent = !independent && pi >= 0 && pi < p && parts[pi] === part._parentPart ? pMats[pi] : null;
        if (parent || !part.parent) {
          applyUnitJoint(out, parent || root, this._localPartMat, part, item.entity, unitPose, sm);
        } else {
          composeUnitPart(out, root, this._localPartMat, part, item.entity, unitPose, sm, parts);
        }
      } else {
        this._computePartMatrix(
          out,
          this._modelMat,
          part,
          item.entity,
          item.isBuilding,
          time,
          sim,
          parts,
          null,
          null,
          liveTelemetry,
          drive,
          undefined,
          item.joints
        );
      }
      pMats[p] = out;
      // Cache only live, visible firing poses. The final matrix includes the
      // mount, extension, aim, suspension and recoil seen in this frame.
      if (
        part.role === 'barrel' &&
        !item.isBuilding &&
        item.inCamera &&
        item.entity.id != null &&
        part.bounds &&
        sm &&
        sm.barrelRecoil > 0.001
      ) {
        const tip = (item._barrelTip ??= new Float32Array(3));
        const b = part.bounds;
        const x = (b.minX + b.maxX) * 0.5;
        const y = (b.minY + b.maxY) * 0.5;
        for (let axis = 0; axis < 3; axis++) {
          tip[axis] = out[12 + axis] + out[axis] * x + out[4 + axis] * y + out[8 + axis] * b.maxZ;
        }
        (this._visibleBarrelTips ??= new Map()).set(item.entity.id, tip);
      }
    }
    if (item.isBuilding && (liveTelemetry || item.entity._isFogGhost)) {
      cursor = fitBuildingFoundation(this, item, sim, pool, cursor);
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
    this._visibleBarrelTips?.clear();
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
      slot.joints = undefined;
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

    const story = sim?.campaignRuntime;
    const inStoryScene = Boolean(sim && storyCast(sim));
    const resolveBuildingBounds = (
      bType: string,
      bTeam: number,
      faction: string | undefined,
      w: number | undefined,
      h: number | undefined,
      wx: number,
      wz: number,
      id: number | undefined,
      stageScale = 1
    ): {
      teamFaction: string;
      model: { parts: ModelPartLike[] };
      def: { w: number; h: number; isWall?: boolean };
      bw: number;
      bh: number;
      inCamera: boolean;
      inShadow: boolean;
    } | null => {
      const teamFaction = faction || strVal(sim?.teams?.[bTeam]?.faction) || 'ironbloom';
      const feature = campaignFieldIdentity(story, { type: bType, id, team: bTeam })?.model;
      const model = (feature && this.modelLibrary?.features?.[feature]) || this._getBuildingModel(bType, teamFaction);
      if (!model || !Array.isArray(model.parts)) return null;
      const def = BUILDINGS[bType] || { w: 2, h: 2 };
      const bw = w || def.w;
      const bh = h || def.h;
      const pad = (Math.max(bw, bh) * TILE_SIZE * 0.65 + 4.0) * stageScale;
      const inCamera = wx + pad >= cMinX && wx - pad <= cMaxX && wz + pad >= cMinZ && wz - pad <= cMaxZ;
      const inShadow = wx + pad >= sMinX && wx - pad <= sMaxX && wz + pad >= sMinZ && wz - pad <= sMaxZ;
      if (!inCamera && !inShadow) return null;
      return { teamFaction, model: model as { parts: ModelPartLike[] }, def, bw, bh, inCamera, inShadow };
    };

    // Buildings (friendly/allied always live; enemy buildings live only in FOG_VISIBLE,
    // plus frozen remembered enemy building ghosts under FOG_EXPLORED).
    const buildings = sim?.buildings || [];
    const checkFogEnemy = !this.ignoreFog && localTeam >= 0;
    let renderedLiveEnemyIds: Set<number> | null = null;
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i] as RenderEntityData | undefined;
      if (!b || b.dead || (b.hp !== undefined && b.hp <= 0)) continue;
      const bType = strVal(b.type);
      const bTeam = numVal(b.team, 0);
      const defRaw = BUILDINGS[bType] || { w: 2, h: 2 };
      const bwRaw = b.w ?? defRaw.w;
      const bhRaw = b.h ?? defRaw.h;
      const btx = b.tx ?? Math.floor((b.x ?? 0) / TILE_SIZE - bwRaw * 0.5);
      const btz = b.tz ?? Math.floor((b.z ?? 0) / TILE_SIZE - bhRaw * 0.5);
      const wx = b.x ?? (btx + bwRaw * 0.5) * TILE_SIZE;
      const wz = b.z ?? (btz + bhRaw * 0.5) * TILE_SIZE;
      const stageScale = bType === 'launchpad' && inStoryScene ? (b.scale ?? 1) : 1;
      const resolved = resolveBuildingBounds(
        bType,
        bTeam,
        strVal(b.faction),
        bwRaw,
        bhRaw,
        wx,
        wz,
        optNum(b.id),
        stageScale
      );
      if (!resolved) continue;
      const { model, def, bw, bh, inCamera, inShadow } = resolved;

      const isFriendly = this._isFriendlyTeam(sim, bTeam);
      if (!isFriendly && checkFogEnemy) {
        if (isEnemySleeperHiddenToViewer(b as unknown as VisibilityBuildingLike, visSim, localTeam, false)) {
          continue;
        }
        const footprintLive = sim?.fog
          ? buildingFootprintVisible(sim.fog, { type: bType, tx: btx, tz: btz, w: bw, h: bh, x: wx, z: wz })
          : this._isWorldVisible
            ? this._isWorldVisible(sim, wx, wz)
            : true;
        if (!footprintLive) {
          continue;
        }
        if (typeof b.id === 'number') (renderedLiveEnemyIds ??= new Set()).add(b.id);
      }

      const wy = b.y ?? this.sampleTerrainHeight(wx, wz);
      const joints = sim ? sampleJoints(this, sim, b, true, alpha) : undefined;
      const buildProg = joints?.buildProgress ?? optNum(b.buildProgress) ?? (b.built === false ? 0.5 : 1.0);
      const yardTier = bType === 'yard' && buildProg >= 0.99 ? clamp(numVal(b.yardTier, 1), 1, 4) : 1;
      computeBuildingScaleInto(
        model as ModelEntryLike & { parts: ModelPartLike[] },
        bType,
        def,
        buildProg,
        yardTier,
        BUILDING_SCALE_SCRATCH
      );
      const bSx = BUILDING_SCALE_SCRATCH.sx;
      const bSy = BUILDING_SCALE_SCRATCH.sy;
      const bSz = BUILDING_SCALE_SCRATCH.sz;

      // Live buildings reaching this point are friendly, observer-visible, or in active footprint vision.
      const liveTelemetryAllowed = true;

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
        bSx * stageScale,
        bSy * stageScale,
        bSz * stageScale,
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
        visibleHitFlash(b, joints?.hitFlash ?? numVal(b.hitFlash, 0), time, reducedMotion),
        0,
        0,
        liveTelemetryAllowed
      );

      drawList[itemCount - 1].joints = joints;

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
        const prog = clamp(joints?.rocketProgress ?? numVal(b.rocketProgress, 0), 0, 1);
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
        const parked = parkedStackPose(wx, wy, wz, stageScale);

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

    // Remembered enemy building fog ghosts (static last-seen snapshots under FOG_EXPLORED)
    if (checkFogEnemy && sim?.fog) {
      const ghosts = getRememberedEnemyBuildings(sim, localTeam);
      if (ghosts.length > 0) {
        const ghostPoolHolder = this as { _ghostEntityPool?: RenderEntityData[] };
        const ghostPool = ghostPoolHolder._ghostEntityPool || (ghostPoolHolder._ghostEntityPool = []);
        let ghostSlotIdx = 0;
        for (let i = 0; i < ghosts.length; i++) {
          const g = ghosts[i];
          if (renderedLiveEnemyIds?.has(g.id)) continue;
          const bType = g.type;
          const bTeam = g.team;
          const wx = g.x;
          const wz = g.z;
          const resolved = resolveBuildingBounds(bType, bTeam, g.faction, g.w, g.h, wx, wz, g.id);
          if (!resolved) continue;
          const { teamFaction, model, def, bw, bh, inCamera, inShadow } = resolved;

          const wy = Number.isFinite(g.y) ? g.y : this.sampleTerrainHeight(wx, wz);
          const buildProg = clamp(g.buildProgress, 0, 1);
          const yardTier = bType === 'yard' && buildProg >= 0.99 ? clamp(g.yardTier, 1, 4) : 1;
          computeBuildingScaleInto(
            model as ModelEntryLike & { parts: ModelPartLike[] },
            bType,
            def,
            buildProg,
            yardTier,
            BUILDING_SCALE_SCRATCH
          );

          let ghostEntity = ghostPool[ghostSlotIdx];
          if (!ghostEntity) {
            ghostEntity = {};
            ghostPool[ghostSlotIdx] = ghostEntity;
          }
          ghostSlotIdx++;
          ghostEntity.id = g.id;
          ghostEntity.team = bTeam;
          ghostEntity.type = bType;
          ghostEntity.faction = teamFaction;
          ghostEntity.tx = g.tx;
          ghostEntity.tz = g.tz;
          ghostEntity.w = bw;
          ghostEntity.h = bh;
          ghostEntity.x = wx;
          ghostEntity.y = wy;
          ghostEntity.z = wz;
          ghostEntity.yaw = g.yaw ?? 0;
          ghostEntity.turretYaw = g.turretYaw;
          ghostEntity.buildProgress = buildProg;
          ghostEntity.yardTier = g.yardTier;
          ghostEntity.wallTier = g.wallTier;
          ghostEntity.wallMask = g.wallMask;
          ghostEntity.gateOpen = g.gateOpen;
          ghostEntity.wonderStage = g.wonderStage;
          ghostEntity.sleeperState = g.sleeperState;
          ghostEntity.stealthed = false;
          ghostEntity._isFogGhost = true;

          // Suppress animated blueprint scanlines on fogged construction ghosts (pass 1.0 to shader
          // while preserving the frozen partial height scale from `computeBuildingScaleInto`).
          pushItem(
            ghostEntity,
            model as { parts: ModelPartLike[] },
            true,
            inCamera,
            inShadow,
            wx,
            wy,
            wz,
            g.yaw ?? 0,
            BUILDING_SCALE_SCRATCH.sx,
            BUILDING_SCALE_SCRATCH.sy,
            BUILDING_SCALE_SCRATCH.sz,
            encodeObjectId(objCounter++),
            this._getEntityTeamColors(sim, ghostEntity),
            0,
            1.0,
            0,
            0,
            0,
            false
          );
        }
      }
    }

    // In-flight two-stage Starship missions (Super Heavy Booster + Starship Upper Stage)
    const boosterModel = this.modelLibrary?.ambient?.orbital_booster;
    const starshipModel = this.modelLibrary?.ambient?.orbital_starship;
    if (boosterModel && Array.isArray(boosterModel.parts)) {
      const delay = snapshotDelay(sim, alpha);
      const orbitalSats = sim?.orbitalSats || (sim?.orbitalSat ? [sim.orbitalSat] : []);
      for (let sIdx = 0; sIdx < orbitalSats.length; sIdx++) {
        const sat = orbitalSats[sIdx];
        const rockets = sat?.launchingRockets || [];
        for (let rIdx = 0; rIdx < rockets.length; rIdx++) {
          const source = rockets[rIdx];
          if (!source) continue;
          const r = launchPose(source, delay);
          const rTeam = numVal(r.team ?? sat?.team, 0);
          const teamCols = this._getEntityTeamColors(sim, { team: rTeam });
          const scale = LAUNCHPAD_STACK.stageScale * (r.storyScale ?? 1);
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
                scale,
                scale,
                scale,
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
                scale,
                scale,
                scale,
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
        const { owner } = getRememberedSalvageNode(sim, sn, localTeam, this.ignoreFog);
        const factionColors = owner >= 0 ? this._getEntityTeamColors(sim, { team: owner }) : UNOWNED_COLORS;
        const yaw = entranceYaw(this.map, sn.x, sn.z);
        pushItem(
          {
            id: 90000 + sn.id,
            yaw,
            type: 'salvageNode',
            animPhase: sn.id * 2.39996,
            moving: !isRenderReducedMotion(this),
          },
          salvageModel as { parts: ModelPartLike[] },
          true,
          inCamera,
          inShadow,
          sn.x,
          sn.y ?? this.sampleTerrainHeight(sn.x, sn.z),
          sn.z,
          yaw,
          1,
          1,
          1,
          encodeObjectId(objCounter++),
          factionColors,
          owner >= 0 ? 1.25 : 0.7,
          1.0,
          0
        );
      }
    }

    // World Scrap Yards / Salvage Fields (finite Alloy deposits scaling with remaining amount)
    const scrapFields = sim?.scrapFields || [];
    const scrapModel = this.modelLibrary?.features?.scrapPile || this.modelLibrary?.models?.scrapPile;
    const wreck = this.modelLibrary?.features?.wreckagePile;
    if (scrapModel && Array.isArray(scrapModel.parts)) {
      for (let i = 0; i < scrapFields.length; i++) {
        const sf = scrapFields[i];
        if (sf?.hulkPieceId != null) continue;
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
        const field = !sf.isWreckagePile;
        const chosen = !field && wreck?.parts ? wreck : scrapModel;
        let sc = field ? 1 : 0.45 + 0.55 * frac;
        if (sf.isWreckagePile && sim?.structuralBreakups?.length && !sim.gameOver) {
          const wreck = sim.structuralBreakups.find(
            (b) => b.unit && Math.abs(b.x - wx) < 0.15 && Math.abs(b.z - wz) < 0.15
          );
          if (wreck) sc *= clamp((renderTime(sim, alpha) - wreck.startedAt - 0.51) * 2.4, 0, 1);
          if (sc < 0.01) continue;
        }
        const baseYaw = sf.yaw ?? (i * 1.73) % (Math.PI * 2);
        const yaw = field ? entranceYaw(this.map, wx, wz, baseYaw) : baseYaw;
        pushItem(
          { id: 85000 + (sf.id ?? i), yaw, type: field ? 'scrapPile' : 'wreckagePile', cargo: frac },
          chosen as { parts: ModelPartLike[] },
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
    const hole = holeOf(this);
    const bridgeY = visibleBridgeSurface(sim, this.ignoreFog);
    for (let i = 0, units = sim?.units || []; i < units.length; i++) {
      const u = units[i] as RenderEntityData | undefined;
      if (!u || (u.hp !== undefined && u.hp <= 0)) continue;
      const uType = strVal(u.type);
      const uTeam = numVal(u.team, 0);
      const actor = campaignFieldIdentity(story, u);
      const teamFaction = actor?.faction || strVal(u.faction) || strVal(sim?.teams?.[uTeam]?.faction) || 'ironbloom';
      const bus =
        story?.scenarioId === 'ironbloom-01' && uType === 'harvester' && uTeam === 0 && u.id != null
          ? u.id === story.getFlag?.('ib01:may_bus_unit_id')
            ? this.modelLibrary?.features?.campaign_bus_may
            : u.id === story.getFlag?.('ib01:brother_bus_unit_id')
              ? this.modelLibrary?.features?.campaign_bus_brother
              : null
          : null;
      let bike;
      if (story?.scenarioId === 'glassbone-01' && uType === 'scout' && uTeam === 0 && u.id != null) {
        const paint = story.getFlag?.('bike:yellow') === u.id ? 'yellow' : 'blue';
        const lamps = story.getFlag?.('cargo:unit') === u.id ? Number(story.getFlag?.('gb:lamps') ?? 5) : 0;
        bike = this.modelLibrary?.features?.['campaign_bike_' + paint + '_' + lamps];
      }
      const leader = sim?.legends?.get(uTeam);
      const legend = leader && leader.id === u.id ? leader : null;
      const variant = legend
        ? legend.faction + '_' + legend.style + '_' + (legend.core ? 1 : 0)
        : leader?.sensor === u.id
          ? teamFaction === 'glassbone'
            ? 'mirror'
            : 'shell'
          : leader?.heart === u.id
            ? 'heart'
            : '';
      const specialModel = variant ? this.modelLibrary?.features?.['legend_' + variant] : null;
      const vehicle = actor?.model
        ? (this.modelLibrary?.features?.[actor.model] ?? this.modelLibrary?.props?.[actor.model])
        : null;
      const model = specialModel ?? bus ?? bike ?? vehicle ?? this._getUnitModel(uType, teamFaction);
      if (!model || !Array.isArray(model.parts)) continue;

      const wx = renderX(u, alpha);
      const wz = renderZ(u, alpha);
      const uPad = 4.5;
      const inCamera = wx + uPad >= cMinX && wx - uPad <= cMaxX && wz + uPad >= cMinZ && wz - uPad <= cMaxZ;
      const inShadow = wx + uPad >= sMinX && wx - uPad <= sMaxX && wz + uPad >= sMinZ && wz - uPad <= sMaxZ;
      if (!inCamera && !inShadow) continue;
      if (
        !this._isFriendlyTeam(sim, uTeam) &&
        (!this._isWorldVisible(sim, wx, wz) ||
          !this._isWorldVisible(sim, u.x ?? wx, u.z ?? wz) ||
          isEnemyUnitConcealedToViewer(u as unknown as VisibilityUnitLike, visSim, localTeam, this.ignoreFog))
      ) {
        continue;
      }
      const joints = sim ? sampleJoints(this, sim, u, false, alpha) : undefined;
      let wy = this.sampleTerrainHeight(wx, wz);
      const isFlying = Boolean(u.flying || UNITS[uType]?.flying);
      if (isFlying) {
        const hoverH = optNum(u.hoverHeight) ?? UNITS[uType]?.hoverHeight ?? 3.8;
        wy += hoverH + (reducedMotion ? 0 : Math.sin(time * 4 + numVal(u.id, i)) * 0.14);
      } else {
        const isMaglev = u.maglev || UNITS[uType]?.maglev;
        wy = renderGroundY(u, wx, wz, wy, bridgeY);
        if (isMaglev && !reducedMotion) wy += Math.sin(time * 6 + numVal(u.id, i)) * 0.05;
      }
      if (legend && !reducedMotion) {
        if (legend.faction === 'aurelia' || legend.faction === 'glassbone')
          wy += 0.22 + 0.09 * Math.sin(time * 2.7 + uTeam);
        else if (legend.faction !== 'rustborn')
          wy += 0.05 * Math.abs(Math.sin(joints?.walkPhase ?? numVal(u.walkPhase, 0)));
      }
      const yaw = renderYaw(u, alpha);
      const vetStyle = getUnitVeterancyStyle(u);
      const uScale = getUnitVisualScale(uType) * vetStyle.scaleMult;
      const hitFlash = joints?.hitFlash ?? numVal(u.hitFlash, 0);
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
      const pulled = unsettle(hole, wx, wz, numVal(u.id, i), isFlying);
      if (pulled) {
        wy += pulled.lift;
        hitPitch += pulled.pitch;
        hitRoll += pulled.roll;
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
        uType === 'leviathan' && (u.empTimer ?? 0) > 0
          ? 0
          : legend?.core && !reducedMotion
            ? 1.25 + 0.23 * Math.sin(time * 3)
            : vetStyle.emissiveBoost,
        1.0,
        visibleHitFlash(u, hitFlash, time, reducedMotion),
        hitPitch,
        hitRoll
      );
      drawList[itemCount - 1].joints = joints;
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

    // Both drone families use the same instanced, depth-tested flight pass.
    const swarms = prepareSwarmFlight(this, sim, alpha, camBounds);
    const heavy = prepareHeavyFlight(this, sim, alpha, camBounds);
    for (let kind = 0; kind < 2; kind++) {
      const flight = kind === 0 ? swarms : heavy;
      if (!flight) continue;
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
          (craft.empTimer ?? 0) > 0 ? 0 : 1.18,
          1,
          visibleHitFlash(craft, craft.hitFlash ?? 0, time, reducedMotion),
          craft.pitch,
          craft.roll
        );
      }
    }

    // Seep Mother Nodes
    const seeps = sim?.seeps || sim?.map?.seepNodes || sim?.map?.seeps || this.map?.seepNodes || this.map?.seeps || [];
    const seepModel = this.modelLibrary?.crystals?.seep;
    if (seepModel) {
      const banks = siteContext(this.map);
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
          // Mineral springs beneath a rail deck form a low shelf. Preserve
          // the footprint, resource coordinate and crystal growth around it.
          banks?.underRail.has(tx + tz * banks.size) ? 0.32 : 1,
          1,
          encodeObjectId(objCounter++),
          SEEP_COLORS,
          1.15 + 0.25 * Math.sin(time * 2.5 + i),
          1.0,
          0
        );
      }
    }

    // Story actors use the same part animation, ink, depth and shadows as
    // the live city. They are never submitted to gameplay systems.
    const cast = sim && storyCast(sim);
    if (cast) {
      for (const a of cast) {
        pushItem(
          a,
          a.model,
          !a.mobile,
          true,
          true,
          a.x,
          a.y,
          a.z,
          a.yaw,
          a.sx,
          a.sy,
          a.sz,
          encodeObjectId(objCounter++),
          a.colorSet,
          a.glow,
          1,
          0,
          a.pitch,
          a.roll,
          false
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
    releaseEntityInstances(this, freeGpu);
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

    const frame = prepareEntityFrame(this, drawList, sim, time, SHADOW);
    if (frame.shadow.length) {
      gl.useProgram(smProg);
      if (smProg._uniforms.uLightViewProj) {
        gl.uniformMatrix4fv(smProg._uniforms.uLightViewProj, false, this._lightViewProj);
      }
      frame.draw(this, SHADOW);
    }

    if (frame.shadowFallback.length > 0 && this.programs.shadowDepth) {
      const sProg = this.programs.shadowDepth;
      gl.useProgram(sProg);
      if (sProg._uniforms.uLightViewProj) {
        gl.uniformMatrix4fv(sProg._uniforms.uLightViewProj, false, this._lightViewProj);
      }
      for (let f = 0; f < frame.shadowFallback.length; f++) {
        const entry = frame.shadowFallback[f];
        gl.uniformMatrix4fv(sProg._uniforms.uModel, false, entry.worldMat);
        drawSinglePartMesh(gl, entry.part, this._stats);
      }
      frame.shadowFallback.length = 0;
    }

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
    const storyLight = sim && storyCast(sim) ? (submergedLens(this, sim, camera.eye) ? 2 : 1) : 0;
    const gl = this.gl;
    const iProg = this.programs.meshCelInstanced;
    const frame = iProg && canUseHardwareInstancing(gl) ? prepareEntityFrame(this, drawList, sim, time, SURFACE) : null;
    if (frame && iProg) {
      if (frame.surface.length) {
        gl.useProgram(iProg);
        this._bindCommonLightingUniforms(iProg, camera, time);
        if (iProg._uniforms.uStoryKey) gl.uniform1f(iProg._uniforms.uStoryKey, storyLight);
        frame.draw(this, SURFACE);
      }

      if (frame.surfaceFallback.length === 0) return;
    }

    const mProg = this.programs.meshCel;
    if (!mProg) return;
    const u = mProg._uniforms;
    gl.useProgram(mProg);
    this._bindCommonLightingUniforms(mProg, camera, time);
    if (mProg._uniforms.uStoryKey) gl.uniform1f(mProg._uniforms.uStoryKey, storyLight);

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

    if (frame && frame.surfaceFallback.length > 0) {
      for (let f = 0; f < frame.surfaceFallback.length; f++) {
        const entry = frame.surfaceFallback[f];
        bindMeshCelItemUniforms(this, gl, u, entry.item, sim, uniformCache);
        drawMeshCelPart(this, gl, u, entry.item, entry.part, entry.worldMat, uniformCache);
      }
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
    uiState: RenderUiStateLike | null = null,
    alpha = 1
  ): void {
    const gl = this.gl;
    if (!this.gbuffer) return;
    (this as { _storyCompositeMode?: number })._storyCompositeMode = sim && storyCast(sim) ? 1 : 0;
    this._commonTexturesBoundSeq = 0;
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
    gl.clearBufferfv(gl.COLOR, 0, CLEAR_COLOR_1);
    gl.clearBufferfv(gl.COLOR, 1, CLEAR_COLOR_0);
    gl.clearBufferfv(gl.COLOR, 2, CLEAR_COLOR_2);
    gl.clearBufferfv(gl.DEPTH, 0, CLEAR_DEPTH_1);

    // 1. Terrain
    this._drawTerrainGBuffer(sim, camera, time, uiState);

    // 2. Buildings, Units, Seeps, Props
    this._drawEntitiesGBuffer(drawList, sim, camera, time);

    // 3 & 4. Hardware-Instanced Props, Ambients, Debris & Vitrix Crystals
    this._drawInstancedGBuffer(camera, time);

    this.expansionRenderer?.renderGBuffer?.(sim, { sim, camera, time, alpha, uiState, stats: this._stats });
    this.wave2Renderer?.drawGBuffer?.({ viewProj: camera.viewProj, view: camera.view, camera, time, alpha }, sim, time);

    gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  },

  _drawUnitZoomOutlines(
    this: RendererContext,
    drawList: RenderableItem[],
    sim: RenderSimulationLike | null | undefined,
    camera: CameraLike,
    time: number,
    cssWidth?: number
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
    const screen = this.programs.unitOutlineScreen;
    if (!screen && !canInstanceOutlines && !prog) return;

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.width, this.height);
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.disable(gl.CULL_FACE);
    setStandardAlphaBlend(gl);

    const cssW = Math.max(1, cssWidth || this.canvas?.clientWidth || this.width);
    const dpr = clamp(this.width / cssW, 1.0, 3.0);
    const radiusPx = lerp(0.55, 2.85, zoomT) * dpr;
    const radNdcX = (radiusPx * 2.0) / Math.max(1, this.width);
    const radNdcY = (radiusPx * 2.0) / Math.max(1, this.height);

    if (screen) {
      const uniforms = bindUnitOutlineProgram(this, gl, screen, camera, time, radNdcX, radNdcY);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.gbuffer.rt0);
      setStaticSampler(gl, screen, 'uColorTex', uniforms.uColorTex, 1);
      outlinePalette.fill(0);
      forEachOutlineUnit(this, sim, drawList, (item, r, g, b) => {
        const i = outlineSlot(this, item) * 3;
        outlinePalette[i] = r;
        outlinePalette[i + 1] = g;
        outlinePalette[i + 2] = b;
      });
      if (uniforms.uOutlinePalette) gl.uniform3fv(uniforms.uOutlinePalette, outlinePalette);
      bindLens(this, uniforms, camera);
      gl.bindVertexArray(this.quad.vao);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
      this._stats.drawCalls++;
      this._stats.triangles += 2;
      gl.bindVertexArray(null);
      gl.disable(gl.BLEND);
      gl.depthMask(true);
      gl.enable(gl.CULL_FACE);
      return;
    }

    if (canInstanceOutlines && oiProg) {
      bindUnitOutlineProgram(this, gl, oiProg, camera, time, radNdcX, radNdcY);

      const frame = prepareEntityFrame(this, drawList, sim, time, OUTLINE);
      if (frame.outline.length) frame.draw(this, OUTLINE);

      if (frame.outlineFallback.length > 0 && prog) {
        const u = bindUnitOutlineProgram(this, gl, prog, camera, time, radNdcX, radNdcY);
        for (let f = 0; f < frame.outlineFallback.length; f++) {
          const entry = frame.outlineFallback[f];
          if (u.uOutlineColor) {
            writeOutlineColor(outlineColor(this, sim, entry.item), outlineScratch, 0);
            gl.uniform3f(u.uOutlineColor, outlineScratch[0], outlineScratch[1], outlineScratch[2]);
          }
          if (u.uObjectId) gl.uniform1f(u.uObjectId, entry.item.objectId);
          if (u.uModel) gl.uniformMatrix4fv(u.uModel, false, entry.worldMat);
          fillMesh(gl, entry.part.vbo);
          gl.bindVertexArray(entry.part.vao);
          gl.drawElementsInstanced(gl.TRIANGLES, entry.part.indexCount, entry.part.indexType || gl.UNSIGNED_INT, 0, 8);
          this._stats.drawCalls++;
          this._stats.triangles += (entry.part.indexCount / 3) * 8;
        }
        frame.outlineFallback.length = 0;
      }

      gl.bindVertexArray(null);
      gl.disable(gl.BLEND);
      gl.depthMask(true);
      gl.enable(gl.CULL_FACE);
      return;
    }

    if (!prog) return;
    const u = bindUnitOutlineProgram(this, gl, prog, camera, time, radNdcX, radNdcY);

    forEachOutlineUnit(this, sim, drawList, (item, r, g, b) => {
      if (u.uOutlineColor) gl.uniform3f(u.uOutlineColor, r, g, b);
      if (u.uObjectId) gl.uniform1f(u.uObjectId, item.objectId);

      forEachRenderablePartMat(this, item, time, sim, (part, worldMat) => {
        if (u.uModel) gl.uniformMatrix4fv(u.uModel, false, worldMat);
        fillMesh(gl, part.vbo);
        gl.bindVertexArray(part.vao);
        gl.drawElementsInstanced(gl.TRIANGLES, part.indexCount, part.indexType || gl.UNSIGNED_INT, 0, 8);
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
