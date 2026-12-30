import { fillMesh } from '../meshStore.js';
/**
 * Hardware-instanced static environment props (spatial 8x8 chunk culling),
 * ambient traffic & civilians, persistent rubble/wreckage debris,
 * Vitrix crystal clusters, and their G-Buffer draw pass.
 */

import { propsChangedSince } from '../../game/sim/propChanges.js';
import { gatherCrystalInstances } from './crystalBatches.js';
import { visibleBridgeSurface } from './bridgeSurface.js';
import { renderHitch, renderTime, renderX, renderZ } from './motion.js';
import {
  isEnemyUnitConcealedToViewer,
  type VisibilitySimLike,
  type VisibilityUnitLike,
} from '../../game/visibilityHelpers.js';
import { CHUNK_GRID, ChunkMask } from './chunkMask.js';
import { CUTAWAY_STYLE, indexCampaignCutaways, isCampaignArchitecture } from './campaignCutaways.js';
import { TimeOfficeClock } from './timeOfficeClock.js';
import { indexGroundCover, releaseGroundCover } from './groundCover.js';
import { variantSource, softScenery } from '../../assets/environment/tables.js';
import { CasterView, ClipPlanes, frameViews, packVisibleProps, propColumn } from './propCulling.js';
import { clamp } from '../math.js';
import { ScenicLot } from './neighborhoods.js';
import { isSolarpunkMap } from '../../assets/palette.js';
import { drawInstancedPartList, uploadBufferSlice } from './partBatchPool.js';
import {
  DEAD_COLOR_STYLE,
  isCityBuildingProp,
  isDeadPropColorStyle,
  isShadowCastingProp,
  encodeObjectId,
  type CameraLike,
  type CullBounds,
  type InstancedBatchPart,
  type ModelEntryLike,
  type ModelPartLike,
  type PropBatch,
  type PropChunk,
  type PropInstanceLike,
  type RenderSimulationLike,
  type RendererContext,
  type UploadedMeshLike,
} from './programsAndBuffers.js';

export { DEAD_COLOR_STYLE, isDeadPropColorStyle };

const chunkMask = new ChunkMask();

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
    gl.bufferData(gl.ARRAY_BUFFER, data.byteLength, gl.STREAM_DRAW);
    uploadBufferSlice(gl, data, count * 8);
    return true;
  }
  return false;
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

/** Copy a prop into its instance row. Returns whether the row changed. */
function syncPropRow(
  data: Float32Array,
  o: number,
  p: PropInstanceLike,
  scaleMult: number,
  architecture: boolean
): boolean {
  const wx = p.x ?? 0;
  const wy = p.y ?? 0;
  const wz = p.z ?? 0;
  const sc = p.state === 'destroyed' || p.state === 'collapsing' ? 0.0 : (p.scale ?? 1.0) * scaleMult;
  const yaw = p.yaw ?? 0;
  // Ignore the temporary screen-door style on unrelated prop revisions.
  // The cutaway restores the latest source palette when the actor moves.
  const styleIdx =
    architecture && data[o + 6] === CUTAWAY_STYLE
      ? CUTAWAY_STYLE
      : p.colorStyle !== undefined && Number.isFinite(p.colorStyle)
        ? p.colorStyle
        : -1.0;
  if (
    data[o] === Math.fround(wx) &&
    data[o + 1] === Math.fround(wy) &&
    data[o + 2] === Math.fround(wz) &&
    data[o + 3] === Math.fround(sc) &&
    data[o + 4] === Math.fround(yaw) &&
    data[o + 6] === Math.fround(styleIdx)
  )
    return false;
  data[o] = wx;
  data[o + 1] = wy;
  data[o + 2] = wz;
  data[o + 3] = sc;
  data[o + 4] = yaw;
  data[o + 6] = styleIdx;
  return true;
}

interface PropRow {
  batch: PropBatch;
  props: PropInstanceLike[];
  data: Float32Array;
  index: number;
}

const rowsOfBatches = new WeakMap<PropBatch[], Map<object, PropRow[]>>();

/** Every row that shows each map prop. A stand-in model wraps the prop it replaces, so look inside it. */
function indexPropRows(batches: PropBatch[]): Map<object, PropRow[]> {
  let rows = rowsOfBatches.get(batches);
  if (rows) return rows;
  rows = new Map();
  rowsOfBatches.set(batches, rows);
  for (const batch of batches) {
    if (softScenery.has(batch.type)) continue;
    for (const { props, data } of batch.chunks) {
      for (let index = 0; index < props.length; index++) {
        let source = props[index];
        while (source instanceof ScenicLot) source = source.source;
        const row = { batch, props, data, index };
        const shown = rows.get(source);
        if (shown) shown.push(row);
        else rows.set(source, [row]);
      }
    }
  }
  return rows;
}

const drawsArchitecture = ({ type, chunks }: PropBatch): boolean =>
  isCampaignArchitecture(type, chunks[0]?.props[0]?.stage);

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

  _gatherCrystalInstances: gatherCrystalInstances,

  _disposePropBatches(this: RendererContext, freeGpu = true): void {
    const gl = this.gl;
    if (freeGpu && gl && !gl.isContextLost?.()) {
      for (let i = 0; i < this._propBatches.length; i++) {
        deleteBatchGpuResources(gl, this._propBatches[i]);
      }
    }
    releaseGroundCover(this);
    this._timeOfficeClock = undefined;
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
    if (groups.has('campaign_home_ironbloom')) this._timeOfficeClock = new TimeOfficeClock();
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
          column: propColumn(validParts, heightScale),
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
    let changed: object[] | null = null;
    if (sim.propsVersion !== undefined) {
      changed = propsChangedSince(sim.map, this._lastPropsVersion, sim.propsVersion);
      this._lastPropsVersion = sim.propsVersion;
    }
    let rebuildCutaways = false;

    if (changed) {
      const rows = indexPropRows(this._propBatches);
      for (const prop of changed) {
        for (const { batch, props, data, index } of rows.get(prop) ?? []) {
          const architecture = drawsArchitecture(batch);
          if (!syncPropRow(data, index * 8, props[index], batch.scaleMult ?? 1.0, architecture)) continue;
          batch._dirty = true;
          if (architecture) rebuildCutaways = true;
        }
      }
    } else {
      for (const batch of this._propBatches) {
        if (softScenery.has(batch.type) || !batch.chunks) continue;
        const scaleMult = batch.scaleMult ?? 1.0;
        const architecture = drawsArchitecture(batch);
        for (const { props, data } of batch.chunks) {
          for (let i = 0; i < props.length; i++) {
            if (!syncPropRow(data, i * 8, props[i], scaleMult, architecture)) continue;
            batch._dirty = true;
            if (architecture) rebuildCutaways = true;
          }
        }
      }
    }
    if (rebuildCutaways) indexCampaignCutaways(this);
  },

  _prepareVisiblePropBatches(
    this: RendererContext,
    camBounds: CullBounds,
    shadowBounds: CullBounds,
    camera?: CameraLike
  ): void {
    const chunkSize = Math.max(1, this.mapWorldSize / CHUNK_GRID);

    let views = frameViews.get(this);
    let viewsChanged = false;
    if (camera?.viewProj && this._lightViewProj) {
      if (!views) {
        const clip = new ClipPlanes();
        const light = new ClipPlanes();
        views = { camera: clip, light, casters: new CasterView(clip, light), outlined: new ClipPlanes() };
        frameViews.set(this, views);
      }
      const cameraChanged = views.camera.update(camera.viewProj);
      // Outlines move up to 2.85 CSS pixels at up to 3x resolution.
      views.outlined.update(camera.viewProj, 18 / Math.max(1, this.width), 18 / Math.max(1, this.height));
      const lightChanged = views.light.update(this._lightViewProj);
      const castersChanged = views.casters.update(this.sunDir, (this.perfRelief?.shadowSkip ?? 1) <= 1);
      viewsChanged = cameraChanged || lightChanged || castersChanged;
    } else if (views) {
      frameViews.delete(this);
      views = undefined;
      viewsChanged = true;
    }
    if (this._propBatches.length === 0) return;
    const { lo: camMaskLo, hi: camMaskHi } = chunkMask.set(camBounds, chunkSize);
    const { lo: rawShadowLo, hi: rawShadowHi } = chunkMask.set(shadowBounds, chunkSize);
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
        if (typeof gl.STREAM_DRAW === 'number') {
          gl.bufferData(gl.ARRAY_BUFFER, batch.instData.byteLength, gl.STREAM_DRAW);
          uploadBufferSlice(gl, batch.instData, batch.visibleCount * 8);
        } else uploadBufferSlice(gl, batch.instData, uploadEnd - uploadStart, uploadStart);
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

  _updateDebrisBatches(
    this: RendererContext,
    sim: RenderSimulationLike | null | undefined,
    bounds: CullBounds,
    alpha = 1
  ): void {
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

    // Wreck records move in place while hitched. Repack on each drawn frame
    // and once after release, even when the camera and fog stay still.
    const wasTowing = Boolean(this._towLoads?.size);
    this._towLoads?.clear();
    if (wreckLen > 0 && sim?.units) {
      const viewer = sim.localTeam ?? sim.playerTeam ?? 0;
      for (const rig of sim.units) {
        if (rig.towingTargetKind !== 'wreck' || rig.towingTargetId == null || (rig.hp ?? 1) <= 0) continue;
        if (
          !ignoreFog &&
          !this._isFriendlyTeam(sim, rig.team ?? 0) &&
          (!this._isWorldVisible(sim, rig.x ?? 0, rig.z ?? 0) ||
            !this._isWorldVisible(sim, renderX(rig, alpha), renderZ(rig, alpha)) ||
            isEnemyUnitConcealedToViewer(rig as VisibilityUnitLike, sim as unknown as VisibilitySimLike, viewer, false))
        )
          continue;
        const { x, z } = renderHitch(rig, alpha);
        const y = this.sampleTerrainHeight(x, z);
        const deck = visibleBridgeSurface(sim, ignoreFog);
        (this._towLoads ??= new Map()).set(rig.towingTargetId, { x, z, y: deck?.(x, z, y) ?? y });
      }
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
      !wasTowing &&
      !this._towLoads?.size &&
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
            const hitch = list === wreck && item.id != null && this._towLoads?.get(item.id);
            if (hitch) {
              wx = hitch.x;
              wz = hitch.z;
              if (!this._isWorldVisible(sim, wx, wz)) return false;
              wy = hitch.y;
            }
            data[o] = wx;
            data[o + 1] = wy;
            data[o + 2] = wz;
            const age = renderTime(sim, alpha) - (item.bornAt ?? -2);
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

  _updateAmbientBatches(
    this: RendererContext,
    sim: RenderSimulationLike | null | undefined,
    camera: CameraLike,
    world = sim
  ): void {
    const gl = this.gl;
    // Under load, sim can be just the sampled traffic lists. Preserve the
    // original world's bridge and visibility data for all quality levels.
    const bridgeY = visibleBridgeSurface(world, this.ignoreFog);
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
        world,
        minX,
        maxX,
        minZ,
        maxZ,
        (item, i, count, wx, wyBase, wz, data, o) => {
          if (kind === 'groundCar' && item.alive === false) return false;
          const scale = item.scale ?? 1.0;
          const floor = kind === 'hoverCar' ? wyBase : (bridgeY?.(wx, wz, wyBase) ?? wyBase);
          const wy = kind === 'civilian' ? floor + Math.abs(Math.sin(item.bobPhase || 0)) * 0.024 * scale : floor;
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

    if (isSolarpunkMap(world?.map || this.map)) {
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
      if (this._timeOfficeClock && pProg._uniforms.uTimeOfficeHands)
        gl.uniform2fv(pProg._uniforms.uTimeOfficeHands, this._timeOfficeClock.angles);

      for (let i = 0; i < this._propBatches.length; i++) {
        const batch = this._propBatches[i];
        const drawCount = batch.camVisibleCount ?? batch.visibleCount ?? batch.count;
        if (drawCount <= 0) continue;
        if (pProg._uniforms.uPropHeightScale) {
          gl.uniform1f(pProg._uniforms.uPropHeightScale, batch.heightScale ?? 1.0);
        }
        drawInstancedPartList(gl, batch.parts, drawCount, this._stats, this._distantModels);
      }

      if (pProg._uniforms.uPropHeightScale) gl.uniform1f(pProg._uniforms.uPropHeightScale, 1.0);
      for (const key of ['hoverCar', 'groundCar', 'civilian'] as const) {
        const batch = this._ambientBatches[key];
        if (!batch || batch.count <= 0) continue;
        drawInstancedPartList(gl, batch.parts, batch.count, this._stats, this._distantModels);
      }

      for (const key of ['rubbleMound', 'unitWreck'] as const) {
        const batch = this._debrisBatches[key];
        if (!batch || batch.count <= 0) continue;
        drawInstancedPartList(gl, batch.parts, batch.count, this._stats, this._distantModels);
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
        fillMesh(gl, mesh.vbo);
        gl.bindVertexArray(instVao);
        gl.drawElementsInstanced(gl.TRIANGLES, mesh.indexCount, mesh.indexType || gl.UNSIGNED_INT, 0, instCount);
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
