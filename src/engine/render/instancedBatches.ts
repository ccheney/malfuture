/**
 * Hardware-instanced static environment props (spatial 8x8 chunk culling),
 * ambient traffic & civilians, persistent rubble/wreckage debris,
 * Vitrix crystal clusters, and their G-Buffer draw pass.
 */

import { TILE_SIZE, clamp } from '../math.js';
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

function uploadBufferSlice(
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

interface CrystalSpatialChunk {
  bitLo: number;
  bitHi: number;
  vir: Float32Array;
  virFloats: number;
  vol: Float32Array;
  volFloats: number;
}

interface DebrisCacheState {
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
        if (targetVol) {
          let buf = chunk.vol;
          const o = chunk.volFloats;
          if (o + 8 > buf.length) {
            const grown = new Float32Array(buf.length * 2);
            grown.set(buf);
            buf = grown;
            chunk.vol = grown;
          }
          buf[o] = wx;
          buf[o + 1] = wy;
          buf[o + 2] = wz;
          buf[o + 3] = scale;
          buf[o + 4] = yaw;
          buf[o + 5] = phase;
          buf[o + 6] = typeFloat;
          buf[o + 7] = encodeObjectId(objSlot);
          chunk.volFloats = o + 8;
        } else {
          let buf = chunk.vir;
          const o = chunk.virFloats;
          if (o + 8 > buf.length) {
            const grown = new Float32Array(buf.length * 2);
            grown.set(buf);
            buf = grown;
            chunk.vir = grown;
          }
          buf[o] = wx;
          buf[o + 1] = wy;
          buf[o + 2] = wz;
          buf[o + 3] = scale;
          buf[o + 4] = yaw;
          buf[o + 5] = phase;
          buf[o + 6] = typeFloat;
          buf[o + 7] = encodeObjectId(objSlot);
          chunk.virFloats = o + 8;
        }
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
        const batch = this._propBatches[i];
        if (batch.vbo) gl.deleteBuffer(batch.vbo);
        for (let p = 0; p < batch.parts.length; p++) {
          if (batch.parts[p].vao) gl.deleteVertexArray(batch.parts[p].vao);
        }
      }
    }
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
      const propScaleMult = isCityBuildingProp(type) ? 1.2 : 1.0;
      const heightScale = isCityBuildingProp(type) ? 1.18 : 1.0;
      for (const bucket of chunkMap.values()) {
        const cProps = bucket.props;
        const cData = new Float32Array(cProps.length * 8);
        for (let i = 0; i < cProps.length; i++) {
          const p = cProps[i];
          const wx = p.x ?? 0;
          const wz = p.z ?? 0;
          const wy = p.y ?? this.sampleTerrainHeight(wx, wz);
          const scale = p.state === 'destroyed' ? 0.0 : (p.scale ?? 1.0) * propScaleMult;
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

      const vbo = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.bufferData(gl.ARRAY_BUFFER, instData.byteLength, gl.DYNAMIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, null);

      const parts: InstancedBatchPart[] = [];
      for (let k = 0; k < validParts.length; k++) {
        const vao = this._createInstancedVao(validParts[k], vbo);
        if (vao) {
          parts.push({ mesh: validParts[k], vao });
        }
      }

      if (parts.length > 0) {
        this._propBatches.push({
          type,
          scaleMult: propScaleMult,
          heightScale,
          count: list.length,
          camVisibleCount: 0,
          visibleCount: 0,
          vbo,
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
          parts,
          castShadow: isShadowCastingProp(type),
        });
      } else {
        gl.deleteBuffer(vbo);
      }
    }
  },

  _syncDynamicProps(this: RendererContext, sim: RenderSimulationLike | null | undefined): void {
    if (!sim) return;
    const forceDirty = Boolean(sim.propsDirty);
    if (!forceDirty && (sim.propsVersion === undefined || sim.propsVersion === this._lastPropsVersion)) return;
    if (sim.propsVersion !== undefined) this._lastPropsVersion = sim.propsVersion;
    if (forceDirty) sim.propsDirty = false;

    for (let b = 0; b < this._propBatches.length; b++) {
      const batch = this._propBatches[b];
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
          const sc = p.state === 'destroyed' ? 0.0 : (p.scale ?? 1.0) * scaleMult;
          const yaw = p.yaw ?? 0;
          const styleIdx = p.colorStyle !== undefined && Number.isFinite(p.colorStyle) ? p.colorStyle : -1.0;
          if (
            data[o] !== wx ||
            data[o + 1] !== wy ||
            data[o + 2] !== wz ||
            data[o + 3] !== sc ||
            data[o + 4] !== yaw ||
            data[o + 6] !== styleIdx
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

  _prepareVisiblePropBatches(this: RendererContext, camBounds: CullBounds, shadowBounds: CullBounds): void {
    if (this._propBatches.length === 0) return;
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
        !batch._dirty &&
        batch._lastCamMaskLo === camMaskLo &&
        batch._lastCamMaskHi === camMaskHi &&
        batch._lastMaskLo === targetLo &&
        batch._lastMaskHi === targetHi
      ) {
        continue;
      }
      const chunks = batch.chunks;
      const dst = batch.instData;
      let writeFloats = 0;
      // Pack camera-visible chunks first [0 .. camVisibleCount] so G-Buffer draws only on-screen props.
      for (let c = 0; c < chunks.length; c++) {
        const chunk = chunks[c];
        if ((chunk.bitLo & camMaskLo) === 0 && (chunk.bitHi & camMaskHi) === 0) continue;
        dst.set(chunk.data, writeFloats);
        writeFloats += chunk.data.length;
      }
      batch.camVisibleCount = writeFloats >> 3;

      // Append shadow-only chunks [camVisibleCount .. visibleCount] from the same VBO.
      if (castsShadow) {
        for (let c = 0; c < chunks.length; c++) {
          const chunk = chunks[c];
          if ((chunk.bitLo & rawShadowLo) === 0 && (chunk.bitHi & rawShadowHi) === 0) continue;
          if ((chunk.bitLo & camMaskLo) !== 0 || (chunk.bitHi & camMaskHi) !== 0) continue;
          dst.set(chunk.data, writeFloats);
          writeFloats += chunk.data.length;
        }
      }
      batch.visibleCount = writeFloats >> 3;
      batch._lastCamMaskLo = camMaskLo;
      batch._lastCamMaskHi = camMaskHi;
      batch._lastMaskLo = targetLo;
      batch._lastMaskHi = targetHi;
      batch._dirty = false;
      if (writeFloats > 0) {
        gl.bindBuffer(gl.ARRAY_BUFFER, batch.vbo);
        uploadBufferSlice(gl, dst, writeFloats);
        boundAny = true;
      }
    }
    if (boundAny) gl.bindBuffer(gl.ARRAY_BUFFER, null);
  },

  _disposeDebrisBatches(this: RendererContext, freeGpu = true): void {
    const gl = this.gl;
    const canFree = Boolean(freeGpu && gl && !gl.isContextLost?.());
    for (const key of ['rubbleMound', 'unitWreck'] as const) {
      const batch = this._debrisBatches[key];
      if (!batch) continue;
      if (canFree) {
        if (batch.vbo) gl.deleteBuffer(batch.vbo);
        for (let p = 0; p < batch.parts.length; p++) {
          if (batch.parts[p].vao) gl.deleteVertexArray(batch.parts[p].vao);
        }
      }
      this._debrisBatches[key] = null;
    }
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
      const model = debrisModels[key];
      if (!model) continue;
      const rawParts: ModelPartLike[] = Array.isArray(model.parts) ? model.parts : [model as ModelPartLike];
      const validParts = rawParts.filter((part) => part && part.vao && part.indexCount > 0);
      if (validParts.length === 0) continue;

      const instData = new Float32Array(maxCount * 8);
      const vbo = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.bufferData(gl.ARRAY_BUFFER, instData.byteLength, gl.DYNAMIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, null);

      const parts: InstancedBatchPart[] = [];
      for (let k = 0; k < validParts.length; k++) {
        const vao = this._createInstancedVao(validParts[k], vbo);
        if (vao) parts.push({ mesh: validParts[k], vao });
      }

      if (parts.length > 0) {
        this._debrisBatches[key] = {
          key,
          maxCount,
          count: 0,
          vbo,
          instData,
          parts,
        };
      } else {
        gl.deleteBuffer(vbo);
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
      if (!batch) return;
      if (!Array.isArray(list) || list.length === 0) {
        batch.count = 0;
        return;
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
        if (!this._isWorldVisible(sim, wx, wz)) continue;
        const wy = item.y !== undefined ? item.y : this.sampleTerrainHeight(wx, wz);
        const o = count * 8;
        data[o] = wx;
        data[o + 1] = wy;
        data[o + 2] = wz;
        data[o + 3] = item.scale ?? 1.0;
        data[o + 4] = item.yaw ?? 0;
        data[o + 5] = ((item.id ?? i) * 1.6180339 + seedOffset) % 100;
        data[o + 6] = item.colorStyle !== undefined && Number.isFinite(item.colorStyle) ? item.colorStyle : -1.0;
        data[o + 7] = encodeObjectId(195 + (count % 14));
        count++;
      }
      batch.count = count;
      if (count > 0) {
        gl.bindBuffer(gl.ARRAY_BUFFER, batch.vbo);
        uploadBufferSlice(gl, data, count * 8);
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
    const gl = this.gl;
    const canFree = Boolean(freeGpu && gl && !gl.isContextLost?.());
    for (const key of ['hoverCar', 'groundCar', 'civilian'] as const) {
      const batch = this._ambientBatches[key];
      if (!batch) continue;
      if (canFree) {
        if (batch.vbo) gl.deleteBuffer(batch.vbo);
        for (let p = 0; p < batch.parts.length; p++) {
          if (batch.parts[p].vao) gl.deleteVertexArray(batch.parts[p].vao);
        }
      }
      this._ambientBatches[key] = null;
    }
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
      const model = ambientModels[key];
      if (!model) continue;
      const rawParts: ModelPartLike[] = Array.isArray(model.parts) ? model.parts : [model as ModelPartLike];
      const validParts = rawParts.filter((part) => part && part.vao && part.indexCount > 0);
      if (validParts.length === 0) continue;

      const instData = new Float32Array(maxCount * 8);
      const vbo = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.bufferData(gl.ARRAY_BUFFER, instData.byteLength, gl.DYNAMIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, null);

      const parts: InstancedBatchPart[] = [];
      for (let k = 0; k < validParts.length; k++) {
        const vao = this._createInstancedVao(validParts[k], vbo);
        if (vao) parts.push({ mesh: validParts[k], vao });
      }

      if (parts.length > 0) {
        this._ambientBatches[key] = {
          key,
          maxCount,
          count: 0,
          vbo,
          instData,
          parts,
          castShadow,
        };
      } else {
        gl.deleteBuffer(vbo);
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
      if (!batch) return;
      if (!Array.isArray(list) || list.length === 0) {
        batch.count = 0;
        return;
      }
      const data = batch.instData;
      const max = batch.maxCount;
      let count = 0;

      for (let i = 0; i < list.length && count < max; i++) {
        const item = list[i];
        if (!item) continue;
        if (kind === 'groundCar' && item.alive === false) continue;

        const wx = item.x ?? 0;
        const wz = item.z ?? 0;
        if (wx < minX || wx > maxX || wz < minZ || wz > maxZ) continue;
        if (!this._isWorldVisible(sim, wx, wz)) continue;

        const scale = item.scale ?? 1.0;
        let wy = item.y !== undefined ? item.y : this.sampleTerrainHeight(wx, wz);
        if (kind === 'civilian') {
          wy += Math.abs(Math.sin(item.bobPhase || 0)) * 0.024 * scale;
        }
        const yaw = item.yaw ?? 0;
        const seed = (i * 1.6180339 + (kind === 'civilian' ? 37.1 : kind === 'groundCar' ? 19.3 : 7.7)) % 100;
        const styleIdx = item.colorStyle !== undefined && Number.isFinite(item.colorStyle) ? item.colorStyle : i % 10;

        const o = count * 8;
        data[o] = wx;
        data[o + 1] = wy;
        data[o + 2] = wz;
        data[o + 3] = scale;
        data[o + 4] = yaw;
        data[o + 5] = seed;
        data[o + 6] = styleIdx;
        data[o + 7] = encodeObjectId(210 + (count % 40));
        count++;
      }

      batch.count = count;
      if (count > 0) {
        gl.bindBuffer(gl.ARRAY_BUFFER, batch.vbo);
        uploadBufferSlice(gl, data, count * 8);
      }
    };

    packBatch(this._ambientBatches.hoverCar, sim?.hoverTraffic, 'hoverCar');
    packBatch(this._ambientBatches.groundCar, sim?.groundTraffic, 'groundCar');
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
        for (let p = 0; p < batch.parts.length; p++) {
          const part = batch.parts[p];
          gl.bindVertexArray(part.vao);
          gl.drawElementsInstanced(gl.TRIANGLES, part.mesh.indexCount, gl.UNSIGNED_INT, 0, drawCount);
          this._stats.drawCalls++;
          this._stats.triangles += (part.mesh.indexCount / 3) * drawCount;
        }
      }

      if (pProg._uniforms.uPropHeightScale) gl.uniform1f(pProg._uniforms.uPropHeightScale, 1.0);
      for (const key of ['hoverCar', 'groundCar', 'civilian'] as const) {
        const batch = this._ambientBatches[key];
        if (!batch || batch.count <= 0) continue;
        for (let p = 0; p < batch.parts.length; p++) {
          const part = batch.parts[p];
          gl.bindVertexArray(part.vao);
          gl.drawElementsInstanced(gl.TRIANGLES, part.mesh.indexCount, gl.UNSIGNED_INT, 0, batch.count);
          this._stats.drawCalls++;
          this._stats.triangles += (part.mesh.indexCount / 3) * batch.count;
        }
      }

      for (const key of ['rubbleMound', 'unitWreck'] as const) {
        const batch = this._debrisBatches[key];
        if (!batch || batch.count <= 0) continue;
        for (let p = 0; p < batch.parts.length; p++) {
          const part = batch.parts[p];
          gl.bindVertexArray(part.vao);
          gl.drawElementsInstanced(gl.TRIANGLES, part.mesh.indexCount, gl.UNSIGNED_INT, 0, batch.count);
          this._stats.drawCalls++;
          this._stats.triangles += (part.mesh.indexCount / 3) * batch.count;
        }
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
