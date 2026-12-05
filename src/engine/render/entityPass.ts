/**
 * Entity model lookup, articulated part animation (turrets, barrels, harvester scoops,
 * crane/radar/gate animation), renderable list building, and G-Buffer entity & MRT pass.
 */

import { TILE_SIZE, clamp, lerp, lerpAngle, Mat4 } from '../math.js';
import { VERTEX_STRIDE_BYTES, bindVertexLayout } from '../gl.js';
import { PALETTE } from '../../assets/palette.js';
import { BUILDINGS, UNITS } from '../../game/config.js';
import { getRememberedScrapField } from '../../game/fogMemory.js';
import { LAUNCHPAD_STACK, parkedStackPose } from '../../game/launchpadStack.js';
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

const ENTITY_GBUF_STRIDE_FLOATS = 36;
const ENTITY_GBUF_STRIDE_BYTES = ENTITY_GBUF_STRIDE_FLOATS * 4;
const ENTITY_SHADOW_STRIDE_FLOATS = 12;
const ENTITY_SHADOW_STRIDE_BYTES = ENTITY_SHADOW_STRIDE_FLOATS * 4;
const ENTITY_OUTLINE_STRIDE_FLOATS = 16;
const ENTITY_OUTLINE_STRIDE_BYTES = ENTITY_OUTLINE_STRIDE_FLOATS * 4;
const INITIAL_PART_BATCH_CAP = 16;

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

function uploadEntitySlice(
  gl: { ARRAY_BUFFER: number; bufferSubData: (target: number, offset: number, data: ArrayBufferView) => void },
  data: Float32Array,
  floatCount: number
): void {
  if (gl.bufferSubData.length >= 5) {
    (
      gl.bufferSubData as unknown as (
        target: number,
        dstByteOffset: number,
        srcData: Float32Array,
        srcOffset: number,
        length: number
      ) => void
    )(gl.ARRAY_BUFFER, 0, data, 0, floatCount);
  } else {
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, data.subarray(0, floatCount));
  }
}

function getOrCreatePartBatch(ctx: RendererContext, part: ModelPartLike): EntityPartBatch | null {
  if (!part || !part.vbo || !part.ebo || !part.indexCount) return null;
  let map = ctx._entityPartBatches;
  if (!map) {
    map = new Map();
    ctx._entityPartBatches = map;
  }
  let batch = map.get(part);
  if (!batch) {
    batch = {
      part,
      gbufVao: null,
      gbufVbo: null,
      gbufData: null,
      gbufCap: 0,
      gbufCount: 0,
      shadowVao: null,
      shadowVbo: null,
      shadowData: null,
      shadowCap: 0,
      shadowCount: 0,
      outlineVao: null,
      outlineVbo: null,
      outlineData: null,
      outlineCap: 0,
      outlineCount: 0,
    };
    map.set(part, batch);
  }
  return batch;
}

function ensureGbufStorage(gl: WebGL2RenderingContext, batch: EntityPartBatch, needed: number): Float32Array {
  if (!batch.gbufVao) {
    const vao = gl.createVertexArray();
    const vbo = gl.createBuffer();
    const cap = Math.max(INITIAL_PART_BATCH_CAP, needed);
    const data = new Float32Array(cap * ENTITY_GBUF_STRIDE_FLOATS);

    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, batch.part.vbo ?? null);
    bindVertexLayout(gl);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, batch.part.ebo ?? null);

    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, data.byteLength, gl.DYNAMIC_DRAW);
    for (let k = 0; k < 9; k++) {
      const loc = 5 + k;
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 4, gl.FLOAT, false, ENTITY_GBUF_STRIDE_BYTES, k * 16);
      gl.vertexAttribDivisor(loc, 1);
    }

    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, null);

    batch.gbufVao = vao;
    batch.gbufVbo = vbo;
    batch.gbufData = data;
    batch.gbufCap = cap;
    return data;
  }

  if (needed > batch.gbufCap || !batch.gbufData) {
    let nextCap = Math.max(INITIAL_PART_BATCH_CAP, batch.gbufCap);
    while (nextCap < needed) nextCap *= 2;
    const nextData = new Float32Array(nextCap * ENTITY_GBUF_STRIDE_FLOATS);
    if (batch.gbufData && batch.gbufCount > 0) {
      nextData.set(batch.gbufData.subarray(0, batch.gbufCount * ENTITY_GBUF_STRIDE_FLOATS));
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, batch.gbufVbo);
    gl.bufferData(gl.ARRAY_BUFFER, nextData.byteLength, gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    batch.gbufData = nextData;
    batch.gbufCap = nextCap;
  }
  return batch.gbufData;
}

function ensureShadowStorage(gl: WebGL2RenderingContext, batch: EntityPartBatch, needed: number): Float32Array {
  if (!batch.shadowVao) {
    const vao = gl.createVertexArray();
    const vbo = gl.createBuffer();
    const cap = Math.max(INITIAL_PART_BATCH_CAP, needed);
    const data = new Float32Array(cap * ENTITY_SHADOW_STRIDE_FLOATS);

    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, batch.part.vbo ?? null);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, VERTEX_STRIDE_BYTES, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, batch.part.ebo ?? null);

    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, data.byteLength, gl.DYNAMIC_DRAW);
    for (let k = 0; k < 3; k++) {
      const loc = 5 + k;
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 4, gl.FLOAT, false, ENTITY_SHADOW_STRIDE_BYTES, k * 16);
      gl.vertexAttribDivisor(loc, 1);
    }

    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, null);

    batch.shadowVao = vao;
    batch.shadowVbo = vbo;
    batch.shadowData = data;
    batch.shadowCap = cap;
    return data;
  }

  if (needed > batch.shadowCap || !batch.shadowData) {
    let nextCap = Math.max(INITIAL_PART_BATCH_CAP, batch.shadowCap);
    while (nextCap < needed) nextCap *= 2;
    const nextData = new Float32Array(nextCap * ENTITY_SHADOW_STRIDE_FLOATS);
    if (batch.shadowData && batch.shadowCount > 0) {
      nextData.set(batch.shadowData.subarray(0, batch.shadowCount * ENTITY_SHADOW_STRIDE_FLOATS));
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, batch.shadowVbo);
    gl.bufferData(gl.ARRAY_BUFFER, nextData.byteLength, gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    batch.shadowData = nextData;
    batch.shadowCap = nextCap;
  }
  return batch.shadowData;
}

function ensureOutlineStorage(gl: WebGL2RenderingContext, batch: EntityPartBatch, needed: number): Float32Array {
  if (!batch.outlineVao) {
    const vao = gl.createVertexArray();
    const vbo = gl.createBuffer();
    const cap = Math.max(INITIAL_PART_BATCH_CAP, needed);
    const data = new Float32Array(cap * ENTITY_OUTLINE_STRIDE_FLOATS);

    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, batch.part.vbo ?? null);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, VERTEX_STRIDE_BYTES, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, batch.part.ebo ?? null);

    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, data.byteLength, gl.DYNAMIC_DRAW);
    for (let k = 0; k < 4; k++) {
      const loc = 5 + k;
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 4, gl.FLOAT, false, ENTITY_OUTLINE_STRIDE_BYTES, k * 16);
      gl.vertexAttribDivisor(loc, 8);
    }

    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, null);

    batch.outlineVao = vao;
    batch.outlineVbo = vbo;
    batch.outlineData = data;
    batch.outlineCap = cap;
    return data;
  }

  if (needed > batch.outlineCap || !batch.outlineData) {
    let nextCap = Math.max(INITIAL_PART_BATCH_CAP, batch.outlineCap);
    while (nextCap < needed) nextCap *= 2;
    const nextData = new Float32Array(nextCap * ENTITY_OUTLINE_STRIDE_FLOATS);
    if (batch.outlineData && batch.outlineCount > 0) {
      nextData.set(batch.outlineData.subarray(0, batch.outlineCount * ENTITY_OUTLINE_STRIDE_FLOATS));
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, batch.outlineVbo);
    gl.bufferData(gl.ARRAY_BUFFER, nextData.byteLength, gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    batch.outlineData = nextData;
    batch.outlineCap = nextCap;
  }
  return batch.outlineData;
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

function bindMeshCelItemUniforms(
  ctx: RendererContext,
  gl: WebGL2RenderingContext,
  u: Record<string, WebGLUniformLocation | null | undefined>,
  item: RenderableItem,
  sim: RenderSimulationLike | null | undefined,
  cache: MeshCelUniformCache
): void {
  if (u.uObjectId) gl.uniform1f(u.uObjectId, item.objectId);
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
    if (u.uVetRank && cache.lastVetRank !== 0.0) {
      cache.lastVetRank = 0.0;
      gl.uniform1f(u.uVetRank, 0.0);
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
    const entitySnow = optNum(item.entity?.snowCover);
    let snowAmt = item.isBuilding
      ? item.buildProgress >= 0.99
        ? (entitySnow ?? ctx._envUniforms.snow * 0.92)
        : 0.0
      : (entitySnow ?? (item.entity?.flying ? 0.0 : ctx._envUniforms.snow * 0.5));
    if (!item.isBuilding && (item.entity?.inCryoLeak || numVal(item.entity?.cryoChillTimer, 0) > 0)) {
      snowAmt = Math.max(snowAmt, 0.78);
    }
    const clampedSnow = clamp(snowAmt, 0, 1);
    if (clampedSnow !== cache.lastSnow) {
      cache.lastSnow = clampedSnow;
      gl.uniform1f(u.uEntitySnow, clampedSnow);
    }
  }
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
    opts.type === 'obelisk' ? 1.0 + opts.charge * 1.5 : opts.type === 'yard' ? 1.0 + (opts.yardTier - 1) * 0.22 : 1.0;
  return opts.lowPowerKnown ? base * brownoutEmissiveScale(opts.time, opts.index, opts.reducedMotion) : base;
}

function numVal(v: unknown, fallback = 0): number {
  return typeof v === 'number' ? v : fallback;
}

function optNum(v: unknown): number | undefined {
  return typeof v === 'number' ? v : undefined;
}

function strVal(v: unknown, fallback = ''): string {
  return typeof v === 'string' ? v : fallback;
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
    isBuilding: boolean
  ): boolean {
    if (!part || !part.vao || !part.indexCount) return true;
    const role = part.role || 'body';
    if (!isBuilding) {
      if (role === 'cargo' && numVal(entity?.cargo, 0) <= 0) return true;
      return false;
    }
    const mask = numVal(entity?.wallMask, 0);
    const tier = numVal(entity?.wallTier, 1);
    if (role === 'connN' && !(mask & 1)) return true;
    if (role === 'connE' && !(mask & 2)) return true;
    if (role === 'connS' && !(mask & 4)) return true;
    if (role === 'connW' && !(mask & 8)) return true;
    if (role === 'tier2' && tier < 2) return true;
    if (role === 'tier3' && tier < 3) return true;
    return false;
  },

  _computeNormalMat3(this: RendererContext, m: Float32Array): Float32Array {
    // Upper-left 3x3 inverse transpose for uniform/non-uniform scaling
    const a00 = m[0],
      a01 = m[1],
      a02 = m[2];
    const a10 = m[4],
      a11 = m[5],
      a12 = m[6];
    const a20 = m[8],
      a21 = m[9],
      a22 = m[10];

    const b01 = a22 * a11 - a12 * a21;
    const b11 = -a22 * a10 + a12 * a20;
    const b21 = a21 * a10 - a11 * a20;
    let det = a00 * b01 + a01 * b11 + a02 * b21;
    if (!det) {
      this._normalMat.set([1, 0, 0, 0, 1, 0, 0, 0, 1]);
      return this._normalMat;
    }
    det = 1.0 / det;
    const out = this._normalMat;
    out[0] = b01 * det;
    out[1] = (-a22 * a01 + a02 * a21) * det;
    out[2] = (a12 * a01 - a02 * a11) * det;
    out[3] = b11 * det;
    out[4] = (a22 * a00 - a02 * a20) * det;
    out[5] = (-a12 * a00 + a02 * a10) * det;
    out[6] = b21 * det;
    out[7] = (-a21 * a00 + a01 * a20) * det;
    out[8] = (a11 * a00 - a01 * a10) * det;
    return out;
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
    cachedStateLower: string | null = null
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
      const teamIdx = numVal(entity.team, 0);
      const teamState = sim?.teams?.[teamIdx];
      const buildProg = optNum(entity.buildProgress);
      const constructing = buildProg !== undefined && buildProg < 1.0;
      const poweredOff = Boolean(entity.poweredOff) || constructing;
      const eFaction = strVal(entity.faction);
      const lowPower = Boolean(entity.lowPower || teamState?.lowPower || (eFaction && sim?.lowPower?.[eFaction]));
      const powerMult = poweredOff ? 0.0 : lowPower ? 0.35 : 1.0;

      if (role === 'radar' || role === 'dish') {
        ry = poweredOff ? 0 : time * 0.8 * powerMult;
      } else if (role === 'crane') {
        const queues = teamState?.queues as { building?: unknown[]; vehicle?: unknown[] } | undefined;
        const active =
          !poweredOff &&
          (Boolean(entity.active) || (queues?.building?.length ?? 0) > 0 || (queues?.vehicle?.length ?? 0) > 0);
        ry = active ? Math.sin(time * 1.4) * 0.35 : 0;
      } else if (role === 'turbine') {
        ry = time * 3.8 * powerMult;
      } else if (role === 'ring' || role === 'holo') {
        ry = poweredOff ? 0 : -time * 1.6 * powerMult;
        ty = poweredOff ? 0 : Math.sin(time * 2.0) * 0.15;
      } else if (role === 'beacon') {
        const pulse =
          entity.type === 'scrapPile'
            ? 1.0 + 0.14 * Math.sin(time * 3.4 + numVal(entity.id, 0))
            : !poweredOff && Boolean(entity.unloading)
              ? 1.0 + 0.15 * Math.sin(time * 8.0)
              : 1.0;
        sx = pulse;
        sy = pulse;
        sz = pulse;
      } else if (role === 'crusher') {
        ry = poweredOff ? 0 : entity.unloading ? time * 5.2 : time * 0.8;
      } else if (role === 'cargo' && entity.type === 'silo') {
        const cap = Math.max(1, numVal(teamState?.storageCap, 1500));
        const fill = clamp(numVal(teamState?.credits, 500) / cap, 0.15, 1.0);
        sy = fill;
      } else if (role === 'turret' || role === 'head') {
        ry = constructing ? 0 : numVal(entity.turretYaw ?? entity.yaw, 0) - numVal(entity.yaw, 0);
      } else if (role === 'barrel') {
        if (!part.parent) ry = constructing ? 0 : numVal(entity.turretYaw ?? entity.yaw, 0) - numVal(entity.yaw, 0);
        const recoil = numVal(entity.recoil, 0);
        tz = recoil ? -Math.abs(recoil) * 0.7 : 0;
      } else if (role === 'spire' || role === 'crystal') {
        const charge = poweredOff ? 0 : numVal(entity.charge, 0);
        ry = poweredOff ? 0 : time * (0.9 + charge * 4.5);
        ty = poweredOff ? 0 : charge * 0.25;
      } else if (role === 'gateDoor') {
        const open = clamp(numVal(entity.gateOpen, 0), 0, 1);
        sy = Math.max(0.06, 1.0 - open * 0.94);
        ty = -open * 0.56;
      } else if (role === 'catchCarriage') {
        ty = constructing ? 0 : clamp(numVal(entity.catchCarriageY, 2.2), 0, LAUNCHPAD_STACK.carriageMaxY);
      } else if (role === 'chopstickL') {
        const close = constructing ? 0 : clamp(numVal(entity.catchArmClose, 0.25), 0, 1);
        ry = -0.42 * (1 - close);
      } else if (role === 'chopstickR') {
        const close = constructing ? 0 : clamp(numVal(entity.catchArmClose, 0.25), 0, 1);
        ry = 0.42 * (1 - close);
      }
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
        const buildProg = optNum(entity.buildProgress);
        const constructing = isBuilding && buildProg !== undefined && buildProg < 1.0;
        const pRole = parentPart.role || 'body';
        let pRx = 0;
        let pRy = 0;
        let pRz = 0;
        let pTy = 0;
        if (isBuilding) {
          if (pRole === 'catchCarriage') {
            pTy = constructing ? 0 : clamp(numVal(entity.catchCarriageY, 2.2), 0, LAUNCHPAD_STACK.carriageMaxY);
          } else if (pRole === 'turret' || pRole === 'head') {
            pRy = constructing ? 0 : numVal(entity.turretYaw ?? entity.yaw, 0) - numVal(entity.yaw, 0);
          }
        } else {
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
        }
        const tmpA = this._tmpMatA;
        const tmpB = this._tmpMatB;
        const tmpC = this._tmpMatC;
        Mat4.fromTRS(tmpA, pPivot[0], pPivot[1] + pTy, pPivot[2], pRx, pRy, pRz, 1, 1, 1);
        Mat4.fromTRS(tmpB, px + tx, py + ty, pz + tz, rx, ry, rz, sx, sy, sz);
        Mat4.multiply(tmpC, tmpA, tmpB);
        Mat4.multiply(out, parentMat, tmpC);
        return;
      }
    }

    if (
      px === 0 &&
      py === 0 &&
      pz === 0 &&
      rx === 0 &&
      ry === 0 &&
      rz === 0 &&
      tx === 0 &&
      ty === 0 &&
      tz === 0 &&
      sx === 1 &&
      sy === 1 &&
      sz === 1
    ) {
      out.set(parentMat);
      return;
    }

    // Pivot-local transform: T(pivot + offset) * R * S
    Mat4.fromTRS(this._localPartMat, px + tx, py + ty, pz + tz, rx, ry, rz, sx, sy, sz);
    Mat4.multiply(out, parentMat, this._localPartMat);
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

    for (let p = 0; p < parts.length; p++) {
      const part = parts[p];
      if (this._shouldSkipPart(part, item.entity, item.isBuilding)) {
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
        stateLower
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
      roll = 0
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
        slot._matsReady = false;
      }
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
      const tierXZ = yardTier > 1 ? 1.0 + (yardTier - 1) * 0.04 : 1.0;
      const tierY = yardTier > 1 ? 1.0 + (yardTier - 1) * 0.085 : 1.0;
      const bSx = (isWallB ? 1.0 : 1.2) * tierXZ;
      const bSy = baseScaleY * (isWallB ? 1.25 : 1.32) * tierY;
      const bSz = (isWallB ? 1.0 : 1.2) * tierXZ;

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
          poweredOff: Boolean(b.poweredOff),
          lowPowerKnown: teamLowPower,
          charge: numVal(b.charge, 0),
          yardTier,
          time,
          index: i,
          reducedMotion,
        }),
        buildProg,
        numVal(b.hitFlash, 0)
      );

      // Parked / under-assembly two-stage Super Heavy + Starship stack atop completed Launchpad
      const boosterModel = this.modelLibrary?.ambient?.orbital_booster;
      const starshipModel = this.modelLibrary?.ambient?.orbital_starship;
      const rocketStage = strVal(b.rocketStage, 'empty');
      if (
        bType === 'launchpad' &&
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
        const inCamera = wx + 5 >= cMinX && wx - 5 <= cMaxX && wz + 5 >= cMinZ && wz - 5 <= cMaxZ;
        const inShadow = wx + 5 >= sMinX && wx - 5 <= sMaxX && wz + 5 >= sMinZ && wz - 5 <= sMaxZ;
        if (!inCamera && !inShadow) continue;
        if (!this._isBuildingExplored(sim, tx, tz, 1, 1)) continue;
        const memSf = getRememberedScrapField(sim, sf, localTeam, this.ignoreFog);
        if (memSf.depleted || memSf.amount <= 0) continue;
        const wy = sf.y ?? this.sampleTerrainHeight(wx, wz);
        const maxAmt = Math.max(1, sf.maxAmount || 3200);
        const frac = clamp(memSf.amount / maxAmt, 0, 1);
        const sc = 0.45 + 0.55 * frac;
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
    const units = sim?.units || [];
    for (let i = 0; i < units.length; i++) {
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
        1.0,
        vetStyle.emissiveBoost,
        hitFlash,
        hitPitch,
        hitRoll
      );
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
        const inCamera = wx + 5 >= cMinX && wx - 5 <= cMaxX && wz + 5 >= cMinZ && wz - 5 <= cMaxZ;
        const inShadow = wx + 5 >= sMinX && wx - 5 <= sMaxX && wz + 5 >= sMinZ && wz - 5 <= sMaxZ;
        if (!inCamera && !inShadow) continue;
        if (!this._isBuildingExplored(sim, tx, tz, 1, 1)) continue;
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
    const map = this._entityPartBatches;
    if (!map) return;
    const gl = this.gl;
    if (freeGpu && gl && !gl.isContextLost?.()) {
      for (const batch of map.values()) {
        if (batch.gbufVao) gl.deleteVertexArray(batch.gbufVao);
        if (batch.gbufVbo) gl.deleteBuffer(batch.gbufVbo);
        if (batch.shadowVao) gl.deleteVertexArray(batch.shadowVao);
        if (batch.shadowVbo) gl.deleteBuffer(batch.shadowVbo);
        if (batch.outlineVao) gl.deleteVertexArray(batch.outlineVao);
        if (batch.outlineVbo) gl.deleteBuffer(batch.outlineVbo);
      }
    }
    map.clear();
  },

  _drawEntitiesShadowInstanced(
    this: RendererContext,
    drawList: RenderableItem[],
    sim: RenderSimulationLike | null | undefined,
    time: number
  ): boolean {
    const gl = this.gl;
    const smProg = this.programs.shadowMatrixInstanced;
    if (
      !smProg ||
      typeof gl.createVertexArray !== 'function' ||
      typeof gl.vertexAttribDivisor !== 'function' ||
      typeof gl.drawElementsInstanced !== 'function'
    ) {
      return false;
    }

    _activeShadowBatches.length = 0;
    _fallbackShadowParts.length = 0;

    for (let i = 0; i < drawList.length; i++) {
      const item = drawList[i];
      if (!item.inShadow) continue;
      this._ensurePartMats?.(item, time, sim);
      const parts = item.model.parts;
      const partMats = item._partMats;
      for (let p = 0; p < parts.length; p++) {
        const part = parts[p];
        const m = partMats ? partMats[p] : null;
        if (!m) continue;
        const batch = getOrCreatePartBatch(this, part);
        if (!batch) {
          _fallbackShadowParts.push({ part, worldMat: m });
          continue;
        }
        const idx = batch.shadowCount;
        const data = ensureShadowStorage(gl, batch, idx + 1);
        const o = idx * ENTITY_SHADOW_STRIDE_FLOATS;
        data[o] = m[0];
        data[o + 1] = m[4];
        data[o + 2] = m[8];
        data[o + 3] = m[12];
        data[o + 4] = m[1];
        data[o + 5] = m[5];
        data[o + 6] = m[9];
        data[o + 7] = m[13];
        data[o + 8] = m[2];
        data[o + 9] = m[6];
        data[o + 10] = m[10];
        data[o + 11] = m[14];
        if (idx === 0) _activeShadowBatches.push(batch);
        batch.shadowCount = idx + 1;
      }
    }

    if (_activeShadowBatches.length > 0) {
      gl.useProgram(smProg);
      if (smProg._uniforms.uLightViewProj) {
        gl.uniformMatrix4fv(smProg._uniforms.uLightViewProj, false, this._lightViewProj);
      }
      for (let b = 0; b < _activeShadowBatches.length; b++) {
        const batch = _activeShadowBatches[b];
        const count = batch.shadowCount;
        batch.shadowCount = 0;
        if (count <= 0 || !batch.shadowData) continue;
        gl.bindBuffer(gl.ARRAY_BUFFER, batch.shadowVbo);
        uploadEntitySlice(gl, batch.shadowData, count * ENTITY_SHADOW_STRIDE_FLOATS);
        gl.bindVertexArray(batch.shadowVao);
        gl.drawElementsInstanced(
          gl.TRIANGLES,
          batch.part.indexCount,
          batch.part.indexType || gl.UNSIGNED_INT,
          0,
          count
        );
        this._stats.drawCalls++;
        this._stats.triangles += (batch.part.indexCount / 3) * count;
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, null);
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
        gl.bindVertexArray(entry.part.vao);
        gl.drawElements(gl.TRIANGLES, entry.part.indexCount, gl.UNSIGNED_INT, 0);
        this._stats.drawCalls++;
        this._stats.triangles += entry.part.indexCount / 3;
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
          stealthFade = item.entity?.type === 'sleeper' && item.entity?.stealthed ? 0.72 : 0.0;
        }

        const entitySnow = optNum(item.entity?.snowCover);
        let snowAmt = item.isBuilding
          ? item.buildProgress >= 0.99
            ? (entitySnow ?? this._envUniforms.snow * 0.92)
            : 0.0
          : (entitySnow ?? (item.entity?.flying ? 0.0 : this._envUniforms.snow * 0.5));
        if (!item.isBuilding && (item.entity?.inCryoLeak || numVal(item.entity?.cryoChillTimer, 0) > 0)) {
          snowAmt = Math.max(snowAmt, 0.78);
        }
        const clampedSnow = clamp(snowAmt, 0, 1);

        const fc = item.factionColors;
        const pCol = fc.primary;
        const sCol = fc.secondary;
        const aCol = fc.accent;

        this._ensurePartMats?.(item, time, sim);
        const parts = item.model.parts;
        const partMats = item._partMats;
        for (let p = 0; p < parts.length; p++) {
          const part = parts[p];
          const m = partMats ? partMats[p] : null;
          if (!m) continue;
          const batch = getOrCreatePartBatch(this, part);
          if (!batch) {
            _fallbackGbufParts.push({ item, part, worldMat: m });
            continue;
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
          const data = ensureGbufStorage(gl, batch, idx + 1);
          const o = idx * ENTITY_GBUF_STRIDE_FLOATS;
          data[o] = m[0];
          data[o + 1] = m[4];
          data[o + 2] = m[8];
          data[o + 3] = m[12];
          data[o + 4] = m[1];
          data[o + 5] = m[5];
          data[o + 6] = m[9];
          data[o + 7] = m[13];
          data[o + 8] = m[2];
          data[o + 9] = m[6];
          data[o + 10] = m[10];
          data[o + 11] = m[14];
          data[o + 12] = pCol[0] ?? 1.0;
          data[o + 13] = pCol[1] ?? 1.0;
          data[o + 14] = pCol[2] ?? 1.0;
          data[o + 15] = item.objectId;
          data[o + 16] = sCol[0] ?? 1.0;
          data[o + 17] = sCol[1] ?? 1.0;
          data[o + 18] = sCol[2] ?? 1.0;
          data[o + 19] = item.hitFlash;
          data[o + 20] = aCol[0] ?? 1.0;
          data[o + 21] = aCol[1] ?? 1.0;
          data[o + 22] = aCol[2] ?? 1.0;
          data[o + 23] = item.emissiveBoost;
          data[o + 24] = tintR;
          data[o + 25] = tintG;
          data[o + 26] = tintB;
          data[o + 27] = item.buildProgress;
          data[o + 28] = trimR;
          data[o + 29] = trimG;
          data[o + 30] = trimB;
          data[o + 31] = vetRank;
          data[o + 32] = clampedSnow;
          data[o + 33] = stealthFade;
          data[o + 34] = 0.0;
          data[o + 35] = 0.0;

          if (idx === 0) _activeGbufBatches.push(batch);
          batch.gbufCount = idx + 1;
        }
      }

      if (_activeGbufBatches.length > 0) {
        gl.useProgram(iProg);
        this._bindCommonLightingUniforms(iProg, camera, time);
        for (let b = 0; b < _activeGbufBatches.length; b++) {
          const batch = _activeGbufBatches[b];
          const count = batch.gbufCount;
          batch.gbufCount = 0;
          if (count <= 0 || !batch.gbufData) continue;
          gl.bindBuffer(gl.ARRAY_BUFFER, batch.gbufVbo);
          uploadEntitySlice(gl, batch.gbufData, count * ENTITY_GBUF_STRIDE_FLOATS);
          gl.bindVertexArray(batch.gbufVao);
          gl.drawElementsInstanced(
            gl.TRIANGLES,
            batch.part.indexCount,
            batch.part.indexType || gl.UNSIGNED_INT,
            0,
            count
          );
          this._stats.drawCalls++;
          this._stats.triangles += (batch.part.indexCount / 3) * count;
        }
        gl.bindBuffer(gl.ARRAY_BUFFER, null);
        _activeGbufBatches.length = 0;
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
        const item = entry.item;
        const part = entry.part;
        const worldMat = entry.worldMat;
        bindMeshCelItemUniforms(this, gl, u, item, sim, uniformCache);
        gl.uniformMatrix4fv(u.uModel, false, worldMat);
        gl.uniformMatrix3fv(u.uNormalMat, false, this._computeNormalMat3(worldMat));
        bindMeshCelPartTint(gl, u, item, part, uniformCache);
        gl.bindVertexArray(part.vao);
        gl.drawElements(gl.TRIANGLES, part.indexCount, gl.UNSIGNED_INT, 0);
        this._stats.drawCalls++;
        this._stats.triangles += part.indexCount / 3;
      }
      _fallbackGbufParts.length = 0;
      return;
    }

    for (let i = 0; i < drawList.length; i++) {
      const item = drawList[i];
      if (!item.inCamera) continue;

      bindMeshCelItemUniforms(this, gl, u, item, sim, uniformCache);

      this._ensurePartMats?.(item, time, sim);
      const parts = item.model.parts;
      const partMats = item._partMats;
      for (let p = 0; p < parts.length; p++) {
        const part = parts[p];
        const worldMat = partMats ? partMats[p] : null;
        if (!worldMat) continue;

        gl.uniformMatrix4fv(u.uModel, false, worldMat);
        gl.uniformMatrix3fv(u.uNormalMat, false, this._computeNormalMat3(worldMat));
        bindMeshCelPartTint(gl, u, item, part, uniformCache);

        gl.bindVertexArray(part.vao);
        gl.drawElements(gl.TRIANGLES, part.indexCount, gl.UNSIGNED_INT, 0);
        this._stats.drawCalls++;
        this._stats.triangles += part.indexCount / 3;
      }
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
    const canInstanceOutlines = Boolean(
      oiProg &&
      typeof gl.createVertexArray === 'function' &&
      typeof gl.vertexAttribDivisor === 'function' &&
      typeof gl.drawElementsInstanced === 'function'
    );
    const prog = this.programs.unitOutline;
    if (!canInstanceOutlines && !prog) return;

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.width, this.height);
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.BLEND);
    if (gl.blendFuncSeparate) {
      gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
    } else {
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    }

    const cssW = Math.max(1, this.canvas?.clientWidth || this.width);
    const dpr = clamp(this.width / cssW, 1.0, 3.0);
    const radiusPx = lerp(0.55, 2.85, zoomT) * dpr;
    const radNdcX = (radiusPx * 2.0) / Math.max(1, this.width);
    const radNdcY = (radiusPx * 2.0) / Math.max(1, this.height);

    if (canInstanceOutlines && oiProg) {
      const ou = oiProg._uniforms;
      gl.useProgram(oiProg);
      const uboOk = Boolean(oiProg._hasCommonLightingUbo && this._syncCommonLightingUbo?.(camera, time));
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.gbuffer.rt1);
      if (ou.uNormalDepthIdTex) gl.uniform1i(ou.uNormalDepthIdTex, 0);
      if (ou.uResolution) gl.uniform2f(ou.uResolution, this.width, this.height);
      if (ou.uOutlineAlpha) gl.uniform1f(ou.uOutlineAlpha, 1.0);
      if (ou.uOutlineRadiusNdc) gl.uniform2f(ou.uOutlineRadiusNdc, radNdcX, radNdcY);
      if (!uboOk) {
        if (ou.uViewProj) gl.uniformMatrix4fv(ou.uViewProj, false, camera.viewProj);
        if (ou.uView) gl.uniformMatrix4fv(ou.uView, false, camera.view);
        if (ou.uHdrEnabled) gl.uniform1f(ou.uHdrEnabled, this.hdrActive ? 1.0 : 0.0);
        if (ou.uHdrP3) gl.uniform1f(ou.uHdrP3, this.hdrColorSpace === 'display-p3-linear' ? 1.0 : 0.0);
      }

      _activeOutlineBatches.length = 0;
      _fallbackOutlineParts.length = 0;

      for (let i = 0; i < drawList.length; i++) {
        const item = drawList[i];
        if (!item.inCamera || item.isBuilding || typeof item.entity?.team !== 'number') continue;
        const col = item.factionColors.primary;
        const maxC = Math.max(col[0] ?? 0, col[1] ?? 0, col[2] ?? 0, 0.001);
        const lift = maxC < 0.72 ? 0.78 / maxC : 1.05;
        const r = clamp((col[0] ?? 1) * lift, 0, 1.2);
        const g = clamp((col[1] ?? 1) * lift, 0, 1.2);
        const b = clamp((col[2] ?? 1) * lift, 0, 1.2);

        this._ensurePartMats?.(item, time, sim);
        const parts = item.model.parts;
        const partMats = item._partMats;
        for (let p = 0; p < parts.length; p++) {
          const part = parts[p];
          const m = partMats ? partMats[p] : null;
          if (!m) continue;
          const batch = getOrCreatePartBatch(this, part);
          if (!batch) {
            _fallbackOutlineParts.push({ part, worldMat: m, r, g, b, objectId: item.objectId });
            continue;
          }
          const idx = batch.outlineCount;
          const data = ensureOutlineStorage(gl, batch, idx + 1);
          const o = idx * ENTITY_OUTLINE_STRIDE_FLOATS;
          data[o] = m[0];
          data[o + 1] = m[4];
          data[o + 2] = m[8];
          data[o + 3] = m[12];
          data[o + 4] = m[1];
          data[o + 5] = m[5];
          data[o + 6] = m[9];
          data[o + 7] = m[13];
          data[o + 8] = m[2];
          data[o + 9] = m[6];
          data[o + 10] = m[10];
          data[o + 11] = m[14];
          data[o + 12] = r;
          data[o + 13] = g;
          data[o + 14] = b;
          data[o + 15] = item.objectId;
          if (idx === 0) _activeOutlineBatches.push(batch);
          batch.outlineCount = idx + 1;
        }
      }

      if (_activeOutlineBatches.length > 0) {
        for (let b = 0; b < _activeOutlineBatches.length; b++) {
          const batch = _activeOutlineBatches[b];
          const count = batch.outlineCount;
          batch.outlineCount = 0;
          if (count <= 0 || !batch.outlineData) continue;
          const instCount = count * 8;
          gl.bindBuffer(gl.ARRAY_BUFFER, batch.outlineVbo);
          uploadEntitySlice(gl, batch.outlineData, count * ENTITY_OUTLINE_STRIDE_FLOATS);
          gl.bindVertexArray(batch.outlineVao);
          gl.drawElementsInstanced(
            gl.TRIANGLES,
            batch.part.indexCount,
            batch.part.indexType || gl.UNSIGNED_INT,
            0,
            instCount
          );
          this._stats.drawCalls++;
          this._stats.triangles += (batch.part.indexCount / 3) * instCount;
        }
        gl.bindBuffer(gl.ARRAY_BUFFER, null);
        _activeOutlineBatches.length = 0;
      }

      if (_fallbackOutlineParts.length > 0 && prog) {
        const u = prog._uniforms;
        gl.useProgram(prog);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, this.gbuffer.rt1);
        if (u.uNormalDepthIdTex) gl.uniform1i(u.uNormalDepthIdTex, 0);
        if (u.uResolution) gl.uniform2f(u.uResolution, this.width, this.height);
        if (u.uViewProj) gl.uniformMatrix4fv(u.uViewProj, false, camera.viewProj);
        if (u.uView) gl.uniformMatrix4fv(u.uView, false, camera.view);
        if (u.uOutlineAlpha) gl.uniform1f(u.uOutlineAlpha, 1.0);
        if (u.uHdrEnabled) gl.uniform1f(u.uHdrEnabled, this.hdrActive ? 1.0 : 0.0);
        if (u.uHdrP3) gl.uniform1f(u.uHdrP3, this.hdrColorSpace === 'display-p3-linear' ? 1.0 : 0.0);
        if (u.uOutlineRadiusNdc) gl.uniform2f(u.uOutlineRadiusNdc, radNdcX, radNdcY);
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
    const u = prog._uniforms;
    gl.useProgram(prog);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.gbuffer.rt1);
    if (u.uNormalDepthIdTex) gl.uniform1i(u.uNormalDepthIdTex, 0);
    if (u.uResolution) gl.uniform2f(u.uResolution, this.width, this.height);
    if (u.uViewProj) gl.uniformMatrix4fv(u.uViewProj, false, camera.viewProj);
    if (u.uView) gl.uniformMatrix4fv(u.uView, false, camera.view);
    if (u.uOutlineAlpha) gl.uniform1f(u.uOutlineAlpha, 1.0);
    if (u.uHdrEnabled) gl.uniform1f(u.uHdrEnabled, this.hdrActive ? 1.0 : 0.0);
    if (u.uHdrP3) gl.uniform1f(u.uHdrP3, this.hdrColorSpace === 'display-p3-linear' ? 1.0 : 0.0);
    if (u.uOutlineRadiusNdc) {
      gl.uniform2f(u.uOutlineRadiusNdc, radNdcX, radNdcY);
    }

    for (let i = 0; i < drawList.length; i++) {
      const item = drawList[i];
      if (!item.inCamera || item.isBuilding || typeof item.entity?.team !== 'number') continue;
      const col = item.factionColors.primary;
      // Lift very dark faction primaries slightly so comic outlines pop against dark asphalt
      const maxC = Math.max(col[0] ?? 0, col[1] ?? 0, col[2] ?? 0, 0.001);
      const lift = maxC < 0.72 ? 0.78 / maxC : 1.05;
      if (u.uOutlineColor) {
        gl.uniform3f(
          u.uOutlineColor,
          clamp((col[0] ?? 1) * lift, 0, 1.2),
          clamp((col[1] ?? 1) * lift, 0, 1.2),
          clamp((col[2] ?? 1) * lift, 0, 1.2)
        );
      }
      if (u.uObjectId) gl.uniform1f(u.uObjectId, item.objectId);

      this._ensurePartMats?.(item, time, sim);
      const parts = item.model.parts;
      const partMats = item._partMats;
      for (let p = 0; p < parts.length; p++) {
        const part = parts[p];
        const worldMat = partMats ? partMats[p] : null;
        if (!worldMat) continue;
        if (u.uModel) gl.uniformMatrix4fv(u.uModel, false, worldMat);
        gl.bindVertexArray(part.vao);
        gl.drawElementsInstanced(gl.TRIANGLES, part.indexCount, gl.UNSIGNED_INT, 0, 8);
        this._stats.drawCalls++;
        this._stats.triangles += (part.indexCount / 3) * 8;
      }
    }

    gl.bindVertexArray(null);
    gl.disable(gl.BLEND);
    gl.depthMask(true);
    gl.enable(gl.CULL_FACE);
  },
};
