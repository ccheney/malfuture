/**
 * Hardware-instanced static environment props (spatial 8x8 chunk culling),
 * ambient traffic & civilians, persistent rubble/wreckage debris,
 * Vitrix crystal clusters, and their G-Buffer draw pass.
 */

import { indexGroundCover, releaseGroundCover } from './groundCover.js';
import { variantSource, softScenery } from '../../assets/environment/catalog.js';
import { ClipPlanes, frameViews, packVisibleProps, propRadius } from './propCulling.js';
import { TILE_SIZE, clamp } from '../math.js';
import { isSolarpunkMap } from '../../assets/palette.js';
import { drawInstancedPartList, uploadBufferSlice } from './partBatchPool.js';
import {
  DEAD_COLOR_STYLE,
  MAX_CRYSTAL_INSTANCES,
  isCityBuildingProp,
  isDeadPropColorStyle,
  isShadowCastingProp,
  encodeObjectId,
  type CameraLike,
  type CullBounds,
  type InstancedBatchPart,
  type ModelEntryLike,
  type ModelPartLike,
  type PropChunk,
  type PropInstanceLike,
  type RenderCrystalNode,
  type RenderCrystalSystem,
  type RenderSimulationLike,
  type RendererContext,
  type UploadedMeshLike,
} from './programsAndBuffers.js';

export { DEAD_COLOR_STYLE, isDeadPropColorStyle };

interface DebrisPackItem {
  bornAt?: number;
  id?: number;
  x?: number;
  y?: number;
  z?: number;
  scale?: number;
  yaw?: number;
  colorStyle?: number;
}

interface AmbientPackItem {
  x?: number;
  y?: number;
  z?: number;
  scale?: number;
  yaw?: number;
  alive?: boolean;
  bobPhase?: number;
  colorStyle?: number;
}

function createDynamicInstancedBatchParts(
  ctx: RendererContext,
  gl: WebGL2RenderingContext,
  validParts: ModelPartLike[],
  byteLength: number
): { vbo: WebGLBuffer | null; parts: InstancedBatchPart[] } | null {
  const vbo = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.bufferData(gl.ARRAY_BUFFER, byteLength, gl.DYNAMIC_DRAW);
  gl.bindBuffer(gl.ARRAY_BUFFER, null);

  const parts: InstancedBatchPart[] = [];
  for (let k = 0; k < validParts.length; k++) {
    const vao = ctx._createInstancedVao(validParts[k], vbo);
    if (vao) parts.push({ mesh: validParts[k], vao });
  }
  if (parts.length === 0) {
    gl.deleteBuffer(vbo);
    return null;
  }
  return { vbo, parts };
}

function deleteBatchGpuResources(
  gl: WebGL2RenderingContext,
  batch: { vbo: WebGLBuffer | null; parts: InstancedBatchPart[] }
): void {
  if (batch.vbo) gl.deleteBuffer(batch.vbo);
  for (let p = 0; p < batch.parts.length; p++) {
    if (batch.parts[p].vao) gl.deleteVertexArray(batch.parts[p].vao);
  }
}

function disposeNamedInstancedBatches<K extends string>(
  gl: WebGL2RenderingContext | null | undefined,
  record: Record<K, { vbo: WebGLBuffer | null; parts: InstancedBatchPart[] } | null>,
  keys: readonly K[],
  freeGpu: boolean
): void {
  const canFree = Boolean(freeGpu && gl && !gl.isContextLost?.());
  for (const key of keys) {
    const batch = record[key];
    if (!batch) continue;
    if (canFree && gl) deleteBatchGpuResources(gl, batch);
    record[key] = null;
  }
}

function resolveValidModelParts(model: ModelEntryLike | ModelPartLike | null | undefined): ModelPartLike[] {
  if (!model) return [];
  const rawParts: ModelPartLike[] = Array.isArray((model as ModelEntryLike).parts)
    ? ((model as ModelEntryLike).parts as ModelPartLike[])
    : [model as ModelPartLike];
  return rawParts.filter((part) => part && part.vao && part.indexCount > 0);
}

function packVisibleInstancedList<T extends { x?: number; y?: number; z?: number; scale?: number; yaw?: number }>(
  ctx: RendererContext,
  gl: WebGL2RenderingContext,
  batch: { maxCount: number; count: number; vbo: WebGLBuffer | null; instData: Float32Array } | null,
  list: T[] | undefined,
  sim: RenderSimulationLike | null | undefined,
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number,
  fillInstance: (
    item: T,
    index: number,
    count: number,
    wx: number,
    wy: number,
    wz: number,
    data: Float32Array,
    offset: number
  ) => boolean
): boolean {
  if (!batch) return false;
  if (!Array.isArray(list) || list.length === 0) {
    batch.count = 0;
    return false;
  }
  const data = batch.instData;
  const max = batch.maxCount;
  let count = 0;
  for (let i = 0; i < list.length && count < max; i++) {
    const item = list[i];
    if (!item) continue;
    const wx = item.x ?? 0;
    const wz = item.z ?? 0;
    if (wx < minX || wx > maxX || wz < minZ || wz > maxZ) continue;
    if (!ctx._isWorldVisible(sim, wx, wz)) continue;
    const wy = item.y !== undefined ? item.y : ctx.sampleTerrainHeight(wx, wz);
    if (fillInstance(item, i, count, wx, wy, wz, data, count * 8)) {
      count++;
    }
  }
  batch.count = count;
  if (count > 0) {
    gl.bindBuffer(gl.ARRAY_BUFFER, batch.vbo);
    uploadBufferSlice(gl, data, count * 8);
    return true;
  }
  return false;
}

interface CrystalSpatialChunk {
  bitLo: number;
  bitHi: number;
  vir: Float32Array;
  virFloats: number;
  vol: Float32Array;
  volFloats: number;
}

interface DebrisCacheState {
  forming?: boolean;
  rubbleArr: unknown;
  rubbleLen: number;
  rubbleFirst: unknown;
  rubbleLast: unknown;
  wreckArr: unknown;
  wreckLen: number;
  wreckFirst: unknown;
  wreckLast: unknown;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  fogVer: number;
  ignoreFog: boolean;
}

export const instancedBatchesMethods = {
  _setupCrystalInstancing(this: RendererContext): void {
    const crystals = this.modelLibrary?.crystals;
    if (!crystals) return;

    const vir = this._extractPrimaryMesh(crystals.viridian);
    const vol = this._extractPrimaryMesh(crystals.voltaic) || vir;

    const attachInstanceAttrs = (mesh: ModelPartLike | UploadedMeshLike | null, instVbo: WebGLBuffer | null): void => {
      if (!mesh || !mesh.vao || this._crystalVaos.has(mesh)) return;
      const instVao = this._createInstancedVao(mesh, instVbo);
      if (instVao) this._crystalVaos.set(mesh, instVao);
    };

    if (vir) attachInstanceAttrs(vir, this._crystalInstVbo);
    if (vol) attachInstanceAttrs(vol, vol === vir ? this._crystalInstVbo : this._voltaicInstVbo);
    this._viridianMesh = vir;
    this._voltaicMesh = vol;
  },

  _gatherCrystalInstances(this: RendererContext, sim: RenderSimulationLike | null | undefined, time: number): void {
    const cSysRaw = sim?.crystalSim || sim?.crystals || sim?.crystalGrid || this.map?.crystals || null;
    const cSysMeta = Array.isArray(cSysRaw) ? null : (cSysRaw as RenderCrystalSystem | null);
    const crystalVersion = cSysMeta?.renderVersion !== undefined ? cSysMeta.renderVersion : cSysMeta?.version;
    const sameRef = Boolean(cSysRaw && cSysRaw === this._lastCrystalRef);
    const verKnown = crystalVersion !== undefined;
    const needsRebuild = !(sameRef && verKnown && crystalVersion === this._lastCrystalVersion);

    const CHUNK_GRID = 8;
    let chunks = (this as { _crystalChunks?: CrystalSpatialChunk[] })._crystalChunks;
    if (!chunks) {
      chunks = [];
      for (let cz = 0; cz < CHUNK_GRID; cz++) {
        for (let cx = 0; cx < CHUNK_GRID; cx++) {
          const cid = cz * CHUNK_GRID + cx;
          chunks.push({
            bitLo: cid < 32 ? (1 << cid) >>> 0 : 0,
            bitHi: cid >= 32 ? (1 << (cid - 32)) >>> 0 : 0,
            vir: new Float32Array(256 * 8),
            virFloats: 0,
            vol: new Float32Array(128 * 8),
            volFloats: 0,
          });
        }
      }
      (this as { _crystalChunks?: CrystalSpatialChunk[] })._crystalChunks = chunks;
    }

    const splitVoltaicMesh = Boolean(this._voltaicMesh && this._voltaicMesh !== this._viridianMesh);
    const size = this.mapSize;
    const worldSpan = Math.max(1, this.mapWorldSize || size * TILE_SIZE);
    const chunkSize = Math.max(1, worldSpan / CHUNK_GRID);

    if (needsRebuild) {
      for (let c = 0; c < chunks.length; c++) {
        chunks[c].virFloats = 0;
        chunks[c].volFloats = 0;
      }
      let totalCollected = 0;

      const pushCrystal = (
        wx: number,
        wy: number,
        wz: number,
        scale: number,
        yaw: number,
        phase: number,
        typeFloat: number,
        objSlot: number
      ): void => {
        if (totalCollected >= MAX_CRYSTAL_INSTANCES) return;
        totalCollected++;
        const cx = clamp(Math.floor(wx / chunkSize), 0, CHUNK_GRID - 1);
        const cz = clamp(Math.floor(wz / chunkSize), 0, CHUNK_GRID - 1);
        const chunk = chunks[cz * CHUNK_GRID + cx];
        const targetVol = splitVoltaicMesh && typeFloat > 0.5;
        let buf = targetVol ? chunk.vol : chunk.vir;
        const o = targetVol ? chunk.volFloats : chunk.virFloats;
        if (o + 8 > buf.length) {
          const grown = new Float32Array(buf.length * 2);
          grown.set(buf);
          buf = grown;
          if (targetVol) chunk.vol = grown;
          else chunk.vir = grown;
        }
        buf[o] = wx;
        buf[o + 1] = wy;
        buf[o + 2] = wz;
        buf[o + 3] = scale;
        buf[o + 4] = yaw;
        buf[o + 5] = phase;
        buf[o + 6] = typeFloat;
        buf[o + 7] = encodeObjectId(objSlot);
        if (targetVol) chunk.volFloats = o + 8;
        else chunk.virFloats = o + 8;
      };

      if (cSysMeta && cSysMeta.instanceData && typeof cSysMeta.instanceCount === 'number') {
        const src = cSysMeta.instanceData;
        const n = Math.min(cSysMeta.instanceCount, MAX_CRYSTAL_INSTANCES);
        for (let i = 0; i < n; i++) {
          const s = i * 8;
          const rawV = src[s + 6];
          const typeFloat = rawV >= 2.5 ? 2.0 : rawV >= 1.5 ? 1.0 : 0.0;
          pushCrystal(src[s], src[s + 1], src[s + 2], src[s + 3], src[s + 4], src[s + 5], typeFloat, 180 + i);
        }
      } else if (Array.isArray(cSysRaw)) {
        const cList = cSysRaw as RenderCrystalNode[];
        for (let i = 0; i < cList.length; i++) {
          const c = cList[i];
          if (!c || (c.amount !== undefined && c.amount <= 0)) continue;
          const wx = c.x ?? ((c.tx ?? 0) + 0.5) * TILE_SIZE;
          const wz = c.z ?? ((c.tz ?? 0) + 0.5) * TILE_SIZE;
          const wy = c.y ?? this.sampleTerrainHeight(wx, wz);
          const amtNorm = c.amount !== undefined ? clamp(c.amount / 100, 0.15, 1.0) : 0.8;
          const sprout = c.sproutScale ?? 1.0;
          const scale = (c.scale ?? 0.42 + amtNorm * 0.78) * sprout;
          const yaw = c.yaw ?? (i * 2.39996) % (Math.PI * 2);
          const phase = c.phase ?? i * 0.73;
          const typeFloat = c.type === 'voltaic' || c.type === 2 ? 1.0 : 0.0;
          pushCrystal(wx, wy, wz, scale, yaw, phase, typeFloat, 180 + i);
        }
      } else if (cSysMeta && (cSysMeta.amount || cSysMeta.amounts)) {
        const amounts = cSysMeta.amount || cSysMeta.amounts;
        if (amounts) {
          const types = cSysMeta.variant || cSysMeta.type || cSysMeta.types || cSysMeta.crystalType;
          const sproutTime = cSysMeta.sproutTime;
          for (let tz = 0; tz < size; tz++) {
            for (let tx = 0; tx < size; tx++) {
              const idx = tz * size + tx;
              const amt = amounts[idx];
              if (!amt || amt <= 0) continue;
              const tVal = types ? types[idx] : 1;
              const isVoltaic = tVal === 3 || tVal === 'starfire' ? 2.0 : tVal === 2 || tVal === 'voltaic' ? 1.0 : 0.0;

              const hash = Math.sin(tx * 12.9898 + tz * 78.233) * 43758.5453;
              const fractH = hash - Math.floor(hash);
              const wx = (tx + 0.35 + fractH * 0.3) * TILE_SIZE;
              const wz = (tz + 0.35 + ((fractH * 7.13) % 1) * 0.3) * TILE_SIZE;
              const wy = this.sampleTerrainHeight(wx, wz);

              const stage = amt >= 75 ? 1.0 : amt >= 50 ? 0.82 : amt >= 25 ? 0.64 : 0.44;
              let sprout = 1.0;
              if (sproutTime && sproutTime[idx] > 0) {
                const age = Math.max(0, time - sproutTime[idx]);
                if (age < 1.2) {
                  const p = age / 1.2;
                  sprout = 0.1 + 0.9 * (1 + Math.sin(p * Math.PI) * 0.18) * p;
                }
              }

              const yaw = fractH * Math.PI * 2;
              const phase = fractH * 6.283;
              pushCrystal(wx, wy, wz, stage * sprout, yaw, phase, isVoltaic, 180 + idx);
            }
          }
        }
      }

      this._lastCrystalRef = cSysRaw;
      if (crystalVersion !== undefined) {
        this._lastCrystalVersion = crystalVersion;
      }
    }

    let maskLo = 0xffffffff;
    let maskHi = 0xffffffff;
    const camBounds = this._ambientCullBounds;
    if (camBounds && camBounds.maxX > camBounds.minX && camBounds.maxZ > camBounds.minZ) {
      const cx0 = clamp(Math.floor(camBounds.minX / chunkSize), 0, CHUNK_GRID - 1);
      const cx1 = clamp(Math.floor(camBounds.maxX / chunkSize), 0, CHUNK_GRID - 1);
      const cz0 = clamp(Math.floor(camBounds.minZ / chunkSize), 0, CHUNK_GRID - 1);
      const cz1 = clamp(Math.floor(camBounds.maxZ / chunkSize), 0, CHUNK_GRID - 1);
      maskLo = 0;
      maskHi = 0;
      for (let cz = cz0; cz <= cz1; cz++) {
        for (let cx = cx0; cx <= cx1; cx++) {
          const cid = cz * CHUNK_GRID + cx;
          if (cid < 32) maskLo = (maskLo | (1 << cid)) >>> 0;
          else maskHi = (maskHi | (1 << (cid - 32))) >>> 0;
        }
      }
    }

    const lastMask = this as { _crystalMaskLo?: number; _crystalMaskHi?: number };
    if (!needsRebuild && lastMask._crystalMaskLo === maskLo && lastMask._crystalMaskHi === maskHi) {
      return;
    }
    lastMask._crystalMaskLo = maskLo;
    lastMask._crystalMaskHi = maskHi;

    const virData = this.crystalInstData;
    const volData = this._voltaicInstData;
    let virFloats = 0;
    let volFloats = 0;
    const maxVirFloats = virData.length;
    const maxVolFloats = volData.length;

    for (let c = 0; c < chunks.length; c++) {
      const chunk = chunks[c];
      if ((chunk.bitLo & maskLo) === 0 && (chunk.bitHi & maskHi) === 0) continue;
      const vf = chunk.virFloats;
      if (vf > 0 && virFloats + vf <= maxVirFloats) {
        const src = chunk.vir;
        for (let f = 0; f < vf; f++) virData[virFloats + f] = src[f];
        virFloats += vf;
      }
      if (splitVoltaicMesh) {
        const lf = chunk.volFloats;
        if (lf > 0 && volFloats + lf <= maxVolFloats) {
          const src = chunk.vol;
          for (let f = 0; f < lf; f++) volData[volFloats + f] = src[f];
          volFloats += lf;
        }
      }
    }

    const virCount = virFloats >> 3;
    const volCount = volFloats >> 3;
    this.viridianInstCount = virCount;
    this.voltaicInstCount = volCount;
    this.crystalInstCount = virCount + volCount;
    const gl = this.gl;
    if (virFloats > 0) {
      gl.bindBuffer(gl.ARRAY_BUFFER, this._crystalInstVbo);
      uploadBufferSlice(gl, virData, virFloats);
    }
    if (volFloats > 0 && splitVoltaicMesh) {
      gl.bindBuffer(gl.ARRAY_BUFFER, this._voltaicInstVbo);
      uploadBufferSlice(gl, volData, volFloats);
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
  },

  _disposePropBatches(this: RendererContext, freeGpu = true): void {
    const gl = this.gl;
    if (freeGpu && gl && !gl.isContextLost?.()) {
      for (let i = 0; i < this._propBatches.length; i++) {
        deleteBatchGpuResources(gl, this._propBatches[i]);
      }
    }
    releaseGroundCover(this);
    this._propBatches = [];
  },

  _rebuildPropBatches(this: RendererContext): void {
    this._disposePropBatches();
    const gl = this.gl;
    const propModels = this.modelLibrary?.props;
    const expansionModels = this.modelLibrary?.expansion as typeof propModels;
    if (!propModels || !this.staticProps || this.staticProps.length === 0) return;

    const groups = new Map<string, PropInstanceLike[]>();
    const fallbackType = propModels.rockCrag ? 'rockCrag' : propModels.ruin ? 'ruin' : Object.keys(propModels)[0];
    if (!fallbackType) return;

    for (let i = 0; i < this.staticProps.length; i++) {
      const p = this.staticProps[i];
      if (!p) continue;
      const resolvedType = propModels[p.type] || expansionModels?.[p.type] ? p.type : fallbackType;
      let list = groups.get(resolvedType);
      if (!list) {
        list = [];
        groups.set(resolvedType, list);
      }
      list.push(p);
    }

    let objCounter = 40;
    const CHUNK_GRID = 8;
    const chunkSize = Math.max(1, this.mapWorldSize / CHUNK_GRID);

    for (const [type, list] of groups.entries()) {
      const pm = propModels[type] ?? expansionModels?.[type];
      if (!pm || list.length === 0) continue;
      const rawParts: ModelPartLike[] = Array.isArray(pm.parts) ? pm.parts : [pm as ModelPartLike];
      const validParts = rawParts.filter((part) => part && part.vao && part.indexCount > 0);
      if (validParts.length === 0) continue;

      // Partition instances into an 8x8 (64-cell) spatial grid for fast zero-loss frustum culling
      const chunkMap = new Map<number, PropChunk>();
      for (let i = 0; i < list.length; i++) {
        const p = list[i];
        const wx = p.x ?? 0;
        const wz = p.z ?? 0;
        const cx = clamp(Math.floor(wx / chunkSize), 0, CHUNK_GRID - 1);
        const cz = clamp(Math.floor(wz / chunkSize), 0, CHUNK_GRID - 1);
        const cid = cz * CHUNK_GRID + cx;
        let bucket = chunkMap.get(cid);
        if (!bucket) {
          bucket = {
            cid,
            bitLo: cid < 32 ? (1 << cid) >>> 0 : 0,
            bitHi: cid >= 32 ? (1 << (cid - 32)) >>> 0 : 0,
            minX: cx * chunkSize,
            maxX: (cx + 1) * chunkSize,
            minZ: cz * chunkSize,
            maxZ: (cz + 1) * chunkSize,
            props: [],
            data: new Float32Array(0),
          };
          chunkMap.set(cid, bucket);
        }
        bucket.props.push(p);
      }

      const chunks: PropChunk[] = [];
      let totalIndex = 0;
      const instData = new Float32Array(list.length * 8);
      const building = !softScenery.has(type) && isCityBuildingProp(variantSource[type] ?? type);
      const propScaleMult = building ? 1.2 : 1.0;
      const heightScale = building ? 1.18 : 1.0;
      for (const bucket of chunkMap.values()) {
        const cProps = bucket.props;
        const cData = new Float32Array(cProps.length * 8);
        for (let i = 0; i < cProps.length; i++) {
          const p = cProps[i];
          const wx = p.x ?? 0;
          const wz = p.z ?? 0;
          const wy = p.y ?? this.sampleTerrainHeight(wx, wz);
          const scale = p.state === 'destroyed' || p.state === 'collapsing' ? 0.0 : (p.scale ?? 1.0) * propScaleMult;
          const yaw = p.yaw ?? 0;
          const seed = p.seed ?? (totalIndex * 0.61803398875 + wx * 0.13 + wz * 0.07) % 100;
          const o = i * 8;
          cData[o] = wx;
          cData[o + 1] = wy;
          cData[o + 2] = wz;
          cData[o + 3] = scale;
          cData[o + 4] = yaw;
          cData[o + 5] = seed;
          cData[o + 6] = p.colorStyle !== undefined && Number.isFinite(p.colorStyle) ? p.colorStyle : -1.0;
          cData[o + 7] = encodeObjectId(objCounter++);
          totalIndex++;
        }
        bucket.data = cData;
        chunks.push(bucket);
      }

      const created = createDynamicInstancedBatchParts(this, gl, validParts, instData.byteLength);
      if (created) {
        this._propBatches.push({
          type,
          radius: propRadius(validParts, heightScale),
          scaleMult: propScaleMult,
          heightScale,
          count: list.length,
          camVisibleCount: 0,
          visibleCount: 0,
          vbo: created.vbo,
          instData,
          props: list,
          chunks,
          chunkGrid: CHUNK_GRID,
          chunkSize,
          _lastCamMaskLo: -1,
          _lastCamMaskHi: -1,
          _lastMaskLo: -1,
          _lastMaskHi: -1,
          _dirty: true,
          parts: created.parts,
          castShadow: isShadowCastingProp(variantSource[type] ?? type),
        });
      }
    }
    indexGroundCover(this);
  },

  _syncDynamicProps(this: RendererContext, sim: RenderSimulationLike | null | undefined): void {
    if (!sim) return;
    // Each renderer tracks the authoritative prop revision independently.
    // A replay restore advances it past both timelines.
    if (sim.propsVersion === undefined ? !sim.propsDirty : sim.propsVersion === this._lastPropsVersion) return;
    if (sim.propsVersion !== undefined) this._lastPropsVersion = sim.propsVersion;

    for (let b = 0; b < this._propBatches.length; b++) {
      const batch = this._propBatches[b];
      if (softScenery.has(batch.type)) continue;
      const chunks = batch.chunks;
      if (!chunks) continue;
      const scaleMult = batch.scaleMult ?? 1.0;

      let dirty = false;
      for (let c = 0; c < chunks.length; c++) {
        const chunk = chunks[c];
        const props = chunk.props;
        const data = chunk.data;
        for (let i = 0; i < props.length; i++) {
          const p = props[i];
          const o = i * 8;
          const wx = p.x ?? 0;
          const wy = p.y ?? 0;
          const wz = p.z ?? 0;
          const sc = p.state === 'destroyed' || p.state === 'collapsing' ? 0.0 : (p.scale ?? 1.0) * scaleMult;
          const yaw = p.yaw ?? 0;
          const styleIdx = p.colorStyle !== undefined && Number.isFinite(p.colorStyle) ? p.colorStyle : -1.0;
          if (
            data[o] !== Math.fround(wx) ||
            data[o + 1] !== Math.fround(wy) ||
            data[o + 2] !== Math.fround(wz) ||
            data[o + 3] !== Math.fround(sc) ||
            data[o + 4] !== Math.fround(yaw) ||
            data[o + 6] !== Math.fround(styleIdx)
          ) {
            data[o] = wx;
            data[o + 1] = wy;
            data[o + 2] = wz;
            data[o + 3] = sc;
            data[o + 4] = yaw;
            data[o + 6] = styleIdx;
            dirty = true;
          }
        }
      }

      if (dirty) {
        batch._dirty = true;
      }
    }
  },

  _prepareVisiblePropBatches(
    this: RendererContext,
    camBounds: CullBounds,
    shadowBounds: CullBounds,
    camera?: CameraLike
  ): void {
    const CHUNK_GRID = 8;
    const chunkSize = Math.max(1, this.mapWorldSize / CHUNK_GRID);

    const computeChunkMask = (b: CullBounds | null | undefined): [number, number] => {
      if (!b || !(b.maxX > b.minX) || !(b.maxZ > b.minZ)) return [0, 0];
      const cx0 = clamp(Math.floor(b.minX / chunkSize), 0, CHUNK_GRID - 1);
      const cx1 = clamp(Math.floor(b.maxX / chunkSize), 0, CHUNK_GRID - 1);
      const cz0 = clamp(Math.floor(b.minZ / chunkSize), 0, CHUNK_GRID - 1);
      const cz1 = clamp(Math.floor(b.maxZ / chunkSize), 0, CHUNK_GRID - 1);
      let lo = 0;
      let hi = 0;
      for (let cz = cz0; cz <= cz1; cz++) {
        for (let cx = cx0; cx <= cx1; cx++) {
          const cid = cz * CHUNK_GRID + cx;
          if (cid < 32) lo = (lo | (1 << cid)) >>> 0;
          else hi = (hi | (1 << (cid - 32))) >>> 0;
        }
      }
      return [lo, hi];
    };

    let views = frameViews.get(this);
    let viewsChanged = false;
    if (camera?.viewProj && this._lightViewProj) {
      if (!views) {
        views = { camera: new ClipPlanes(), light: new ClipPlanes(), outlined: new ClipPlanes() };
        frameViews.set(this, views);
      }
      const cameraChanged = views.camera.update(camera.viewProj);
      // Outlines move up to 2.85 CSS pixels at up to 3x resolution.
      views.outlined.update(camera.viewProj, 18 / Math.max(1, this.width), 18 / Math.max(1, this.height));
      viewsChanged = views.light.update(this._lightViewProj) || cameraChanged;
    } else if (views) {
      frameViews.delete(this);
      views = undefined;
      viewsChanged = true;
    }
    if (this._propBatches.length === 0) return;
    const [camMaskLo, camMaskHi] = computeChunkMask(camBounds);
    const [rawShadowLo, rawShadowHi] = computeChunkMask(shadowBounds);
    const unionMaskLo = (camMaskLo | rawShadowLo) >>> 0;
    const unionMaskHi = (camMaskHi | rawShadowHi) >>> 0;

    const gl = this.gl;
    let boundAny = false;
    for (let b = 0; b < this._propBatches.length; b++) {
      const batch = this._propBatches[b];
      const castsShadow = Boolean(batch.castShadow && isShadowCastingProp(batch.type));
      const targetLo = castsShadow ? unionMaskLo : camMaskLo;
      const targetHi = castsShadow ? unionMaskHi : camMaskHi;
      if (
        !viewsChanged &&
        !batch._dirty &&
        batch._lastCamMaskLo === camMaskLo &&
        batch._lastCamMaskHi === camMaskHi &&
        batch._lastMaskLo === targetLo &&
        batch._lastMaskHi === targetHi
      ) {
        continue;
      }
      const changed = packVisibleProps(batch, views, camMaskLo, camMaskHi, targetLo, targetHi, castsShadow);
      batch._lastCamMaskLo = camMaskLo;
      batch._lastCamMaskHi = camMaskHi;
      batch._lastMaskLo = targetLo;
      batch._lastMaskHi = targetHi;
      batch._dirty = false;
      if (changed && batch.visibleCount > 0) {
        const { uploadStart, uploadEnd } = batch.visibility!;
        gl.bindBuffer(gl.ARRAY_BUFFER, batch.vbo);
        uploadBufferSlice(gl, batch.instData, uploadEnd - uploadStart, uploadStart);
        boundAny = true;
      }
    }
    if (boundAny) gl.bindBuffer(gl.ARRAY_BUFFER, null);
  },

  _disposeDebrisBatches(this: RendererContext, freeGpu = true): void {
    disposeNamedInstancedBatches(this.gl, this._debrisBatches, ['rubbleMound', 'unitWreck'] as const, freeGpu);
  },

  _setupDebrisBatches(this: RendererContext): void {
    this._disposeDebrisBatches();
    const gl = this.gl;
    const debrisModels = this.modelLibrary?.debris;
    if (!debrisModels) return;

    const specs = [
      { key: 'rubbleMound', maxCount: 320 },
      { key: 'unitWreck', maxCount: 350 },
    ] as const;

    for (let s = 0; s < specs.length; s++) {
      const { key, maxCount } = specs[s];
      const validParts = resolveValidModelParts(debrisModels[key]);
      if (validParts.length === 0) continue;

      const instData = new Float32Array(maxCount * 8);
      const created = createDynamicInstancedBatchParts(this, gl, validParts, instData.byteLength);
      if (created) {
        this._debrisBatches[key] = {
          key,
          maxCount,
          count: 0,
          vbo: created.vbo,
          instData,
          parts: created.parts,
        };
      }
    }
  },

  _updateDebrisBatches(this: RendererContext, sim: RenderSimulationLike | null | undefined, bounds: CullBounds): void {
    const gl = this.gl;
    const { minX, maxX, minZ, maxZ } = bounds;
    const rubble = sim?.rubblePiles as DebrisPackItem[] | undefined;
    const wreck = sim?.wreckage as DebrisPackItem[] | undefined;
    const rubbleLen = Array.isArray(rubble) ? rubble.length : -1;
    const wreckLen = Array.isArray(wreck) ? wreck.length : -1;
    const rubbleFirst = rubbleLen > 0 ? rubble![0] : null;
    const rubbleLast = rubbleLen > 0 ? rubble![rubbleLen - 1] : null;
    const wreckFirst = wreckLen > 0 ? wreck![0] : null;
    const wreckLast = wreckLen > 0 ? wreck![wreckLen - 1] : null;
    const fogObj = sim?.fog && typeof sim.fog === 'object' && 'version' in sim.fog ? sim.fog : null;
    const fogVer = typeof fogObj?.version === 'number' ? fogObj.version : -1;
    const ignoreFog = Boolean(this.ignoreFog);

    const holder = this as { _debrisCacheState?: DebrisCacheState };
    let cs = holder._debrisCacheState;
    if (!cs) {
      cs = {
        rubbleArr: null,
        rubbleLen: -2,
        rubbleFirst: null,
        rubbleLast: null,
        wreckArr: null,
        wreckLen: -2,
        wreckFirst: null,
        wreckLast: null,
        minX: NaN,
        maxX: NaN,
        minZ: NaN,
        maxZ: NaN,
        fogVer: -2,
        ignoreFog: false,
      };
      holder._debrisCacheState = cs;
    }

    const boundsSame =
      !cs.forming &&
      fogVer === cs.fogVer &&
      ignoreFog === cs.ignoreFog &&
      Math.abs(minX - cs.minX) < 0.05 &&
      Math.abs(maxX - cs.maxX) < 0.05 &&
      Math.abs(minZ - cs.minZ) < 0.05 &&
      Math.abs(maxZ - cs.maxZ) < 0.05;
    const rubbleSame =
      boundsSame &&
      rubble === cs.rubbleArr &&
      rubbleLen === cs.rubbleLen &&
      rubbleFirst === cs.rubbleFirst &&
      rubbleLast === cs.rubbleLast;
    const wreckSame =
      boundsSame &&
      wreck === cs.wreckArr &&
      wreckLen === cs.wreckLen &&
      wreckFirst === cs.wreckFirst &&
      wreckLast === cs.wreckLast;

    if (rubbleSame && wreckSame) return;

    cs.forming = false;
    cs.minX = minX;
    cs.maxX = maxX;
    cs.minZ = minZ;
    cs.maxZ = maxZ;
    cs.fogVer = fogVer;
    cs.ignoreFog = ignoreFog;

    let boundAny = false;

    const packDebris = (
      batch: { maxCount: number; count: number; vbo: WebGLBuffer | null; instData: Float32Array } | null,
      list: DebrisPackItem[] | undefined,
      seedOffset: number
    ): void => {
      if (
        packVisibleInstancedList(
          this,
          gl,
          batch,
          list,
          sim,
          minX,
          maxX,
          minZ,
          maxZ,
          (item, i, count, wx, wy, wz, data, o) => {
            data[o] = wx;
            data[o + 1] = wy;
            data[o + 2] = wz;
            const age = (sim?.time ?? 0) - (item.bornAt ?? -2);
            const forming = sim?.structuralBreakups?.length && !sim.gameOver && age < 1.1;
            if (forming) cs.forming = true;
            data[o + 3] = (item.scale ?? 1) * (forming ? clamp((age - 0.57) * 2, 0, 1) : 1);
            data[o + 4] = item.yaw ?? 0;
            data[o + 5] = ((item.id ?? i) * 1.6180339 + seedOffset) % 100;
            data[o + 6] = item.colorStyle !== undefined && Number.isFinite(item.colorStyle) ? item.colorStyle : -1.0;
            data[o + 7] = encodeObjectId(195 + (count % 14));
            return true;
          }
        )
      ) {
        boundAny = true;
      }
    };

    if (!rubbleSame) {
      packDebris(this._debrisBatches.rubbleMound, rubble, 13.7);
      cs.rubbleArr = rubble;
      cs.rubbleLen = rubbleLen;
      cs.rubbleFirst = rubbleFirst;
      cs.rubbleLast = rubbleLast;
    }
    if (!wreckSame) {
      packDebris(this._debrisBatches.unitWreck, wreck, 41.3);
      cs.wreckArr = wreck;
      cs.wreckLen = wreckLen;
      cs.wreckFirst = wreckFirst;
      cs.wreckLast = wreckLast;
    }
    if (boundAny) gl.bindBuffer(gl.ARRAY_BUFFER, null);
  },

  _disposeAmbientBatches(this: RendererContext, freeGpu = true): void {
    disposeNamedInstancedBatches(
      this.gl,
      this._ambientBatches,
      ['hoverCar', 'groundCar', 'civilian'] as const,
      freeGpu
    );
  },

  _setupAmbientBatches(this: RendererContext): void {
    this._disposeAmbientBatches();
    const gl = this.gl;
    const ambientModels = this.modelLibrary?.ambient;
    if (!ambientModels) return;

    const specs = [
      { key: 'hoverCar', maxCount: 900, castShadow: false },
      { key: 'groundCar', maxCount: 850, castShadow: false },
      { key: 'civilian', maxCount: 640, castShadow: false },
    ] as const;

    for (let s = 0; s < specs.length; s++) {
      const { key, maxCount, castShadow } = specs[s];
      const validParts = resolveValidModelParts(ambientModels[key]);
      if (validParts.length === 0) continue;

      const instData = new Float32Array(maxCount * 8);
      const created = createDynamicInstancedBatchParts(this, gl, validParts, instData.byteLength);
      if (created) {
        this._ambientBatches[key] = {
          key,
          maxCount,
          count: 0,
          vbo: created.vbo,
          instData,
          parts: created.parts,
          castShadow,
        };
      }
    }
  },

  _computeAmbientCullBounds(this: RendererContext, camera: CameraLike | null | undefined): CullBounds {
    const out = this._ambientCullBounds || { minX: 0, maxX: 0, minZ: 0, maxZ: 0 };
    if (camera && typeof camera.getFrustumGroundQuad === 'function') {
      const quad = camera.getFrustumGroundQuad(0);
      if (quad && quad.length >= 4) {
        let minX = Infinity,
          maxX = -Infinity,
          minZ = Infinity,
          maxZ = -Infinity;
        for (let i = 0; i < quad.length; i++) {
          const qx = quad[i][0];
          const qz = quad[i][1];
          if (qx < minX) minX = qx;
          if (qx > maxX) maxX = qx;
          if (qz < minZ) minZ = qz;
          if (qz > maxZ) maxZ = qz;
        }
        const pad = 18.0;
        out.minX = minX - pad;
        out.maxX = maxX + pad;
        out.minZ = minZ - pad;
        out.maxZ = maxZ + pad;
        return out;
      }
    }
    const cx = camera?.targetX ?? this.mapWorldSize * 0.5;
    const cz = camera?.targetZ ?? this.mapWorldSize * 0.5;
    const span = Math.max(48.0, (camera?.height || 42.0) * 1.55);
    out.minX = cx - span;
    out.maxX = cx + span;
    out.minZ = cz - span;
    out.maxZ = cz + span;
    return out;
  },

  _updateAmbientBatches(this: RendererContext, sim: RenderSimulationLike | null | undefined, camera: CameraLike): void {
    const gl = this.gl;
    const bounds = this._computeAmbientCullBounds(camera);
    this._ambientCullBounds = bounds;
    const { minX, maxX, minZ, maxZ } = bounds;

    const packBatch = (
      batch: { maxCount: number; count: number; vbo: WebGLBuffer | null; instData: Float32Array } | null,
      list: AmbientPackItem[] | undefined,
      kind: 'hoverCar' | 'groundCar' | 'civilian'
    ): void => {
      const seedOffset = kind === 'civilian' ? 37.1 : kind === 'groundCar' ? 19.3 : 7.7;
      packVisibleInstancedList(
        this,
        gl,
        batch,
        list,
        sim,
        minX,
        maxX,
        minZ,
        maxZ,
        (item, i, count, wx, wyBase, wz, data, o) => {
          if (kind === 'groundCar' && item.alive === false) return false;
          const scale = item.scale ?? 1.0;
          const wy = kind === 'civilian' ? wyBase + Math.abs(Math.sin(item.bobPhase || 0)) * 0.024 * scale : wyBase;
          data[o] = wx;
          data[o + 1] = wy;
          data[o + 2] = wz;
          data[o + 3] = scale;
          data[o + 4] = item.yaw ?? 0;
          data[o + 5] = (i * 1.6180339 + seedOffset) % 100;
          data[o + 6] = item.colorStyle !== undefined && Number.isFinite(item.colorStyle) ? item.colorStyle : i % 10;
          data[o + 7] = encodeObjectId(210 + (count % 40));
          return true;
        }
      );
    };

    if (isSolarpunkMap(sim?.map || this.map)) {
      if (this._ambientBatches.hoverCar) this._ambientBatches.hoverCar.count = 0;
      if (this._ambientBatches.groundCar) this._ambientBatches.groundCar.count = 0;
    } else {
      packBatch(this._ambientBatches.hoverCar, sim?.hoverTraffic, 'hoverCar');
      packBatch(this._ambientBatches.groundCar, sim?.groundTraffic, 'groundCar');
    }
    packBatch(this._ambientBatches.civilian, sim?.civilians, 'civilian');
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
  },

  _drawInstancedGBuffer(this: RendererContext, camera: CameraLike, time: number): void {
    const gl = this.gl;

    // 3. Hardware-Instanced Environment Props + Ambient Traffic/Civilians (3 draws) + Persistent Rubble/Wreckage (2 draws)
    const hasAmbients =
      (this._ambientBatches.hoverCar?.count ?? 0) > 0 ||
      (this._ambientBatches.groundCar?.count ?? 0) > 0 ||
      (this._ambientBatches.civilian?.count ?? 0) > 0;
    const hasDebris =
      (this._debrisBatches.rubbleMound?.count ?? 0) > 0 || (this._debrisBatches.unitWreck?.count ?? 0) > 0;
    const pProg = this.programs.propInstanced;
    if (pProg && (this._propBatches.length > 0 || hasAmbients || hasDebris)) {
      gl.useProgram(pProg);
      this._bindCommonLightingUniforms(pProg, camera, time);

      for (let i = 0; i < this._propBatches.length; i++) {
        const batch = this._propBatches[i];
        const drawCount = batch.camVisibleCount ?? batch.visibleCount ?? batch.count;
        if (drawCount <= 0) continue;
        if (pProg._uniforms.uPropHeightScale) {
          gl.uniform1f(pProg._uniforms.uPropHeightScale, batch.heightScale ?? 1.0);
        }
        drawInstancedPartList(gl, batch.parts, drawCount, this._stats);
      }

      if (pProg._uniforms.uPropHeightScale) gl.uniform1f(pProg._uniforms.uPropHeightScale, 1.0);
      for (const key of ['hoverCar', 'groundCar', 'civilian'] as const) {
        const batch = this._ambientBatches[key];
        if (!batch || batch.count <= 0) continue;
        drawInstancedPartList(gl, batch.parts, batch.count, this._stats);
      }

      for (const key of ['rubbleMound', 'unitWreck'] as const) {
        const batch = this._debrisBatches[key];
        if (!batch || batch.count <= 0) continue;
        drawInstancedPartList(gl, batch.parts, batch.count, this._stats);
      }
    }

    // 4. Instanced Vitrix Crystals (Viridian + Voltaic)
    const splitVoltaic = Boolean(this._voltaicMesh && this._voltaicMesh !== this._viridianMesh);
    const hasVir = this.viridianInstCount > 0 && Boolean(this._viridianMesh);
    const hasVol = splitVoltaic && this.voltaicInstCount > 0 && Boolean(this._voltaicMesh);
    const cProg = this.programs.crystalInstanced;
    if (cProg && (hasVir || hasVol)) {
      let boundProgram = false;
      const drawCrystalBatch = (mesh: UploadedMeshLike | ModelPartLike | null, instCount: number): void => {
        if (instCount <= 0 || !mesh) return;
        const instVao = this._crystalVaos.get(mesh);
        if (!instVao) return;
        if (!boundProgram) {
          gl.useProgram(cProg);
          this._bindCommonLightingUniforms(cProg, camera, time);
          boundProgram = true;
        }
        gl.bindVertexArray(instVao);
        gl.drawElementsInstanced(gl.TRIANGLES, mesh.indexCount, gl.UNSIGNED_INT, 0, instCount);
        this._stats.drawCalls++;
        this._stats.triangles += (mesh.indexCount / 3) * instCount;
      };
      drawCrystalBatch(this._viridianMesh, this.viridianInstCount);
      if (splitVoltaic) {
        drawCrystalBatch(this._voltaicMesh, this.voltaicInstCount);
      }
    }
  },
};
