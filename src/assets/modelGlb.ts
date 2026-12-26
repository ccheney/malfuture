/** Decoder for the narrow glTF 2.0 profile emitted by build-tools/bake-models.ts.
 * Accessors point into the transferred BIN chunk. Keep one copy for restoring
 * the graphics context and decode full float rows only for CPU consumers. */
import { MODEL_STRIDE, type BakedGeometry } from '../engine/modelVertex.js';
import type { CpuMesh, ModelLibrary } from './models.js';

interface Accessor {
  bufferView: number;
  byteOffset?: number;
  componentType: number;
  count: number;
  min?: number[];
  max?: number[];
}
interface SceneData {
  asset: { version: string };
  extras: { library: unknown };
  meshes: Array<{
    extras?: { lodCount?: number };
    primitives: Array<{ indices: number; attributes: Record<string, number> }>;
  }>;
  accessors: Accessor[];
  bufferViews: Array<{ buffer: number; byteOffset: number; byteLength: number; byteStride?: number }>;
}
type MeshRecord = CpuMesh & { baked: BakedGeometry };
export interface ModelPack extends Partial<ModelLibrary> {
  factions?: string[];
}

export function decodeModelGlb(buffer: ArrayBuffer): ModelPack {
  const header = new DataView(buffer);
  if (
    buffer.byteLength < 28 ||
    header.getUint32(0, true) !== 0x46546c67 ||
    header.getUint32(4, true) !== 2 ||
    header.getUint32(8, true) !== buffer.byteLength ||
    header.getUint32(16, true) !== 0x4e4f534a
  )
    throw Error('Invalid model file');
  const length = header.getUint32(12, true);
  const start = 28 + length;
  if (
    start > buffer.byteLength ||
    start % 4 ||
    header.getUint32(start - 4, true) !== 0x004e4942 ||
    header.getUint32(start - 8, true) !== buffer.byteLength - start
  )
    throw Error('Invalid model buffer');
  const scene = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 20, length))) as SceneData;
  if (scene.asset.version !== '2.0') throw Error('Unknown model version');
  function offset(a: Accessor, bytes: number, stride?: number): number {
    const view = scene.bufferViews[a.bufferView];
    if (
      view.buffer !== 0 ||
      view.byteStride !== stride ||
      view.byteOffset < 0 ||
      view.byteOffset % 4 ||
      view.byteLength !== bytes ||
      a.byteOffset ||
      !Number.isSafeInteger(a.count) ||
      a.count < 0
    )
      throw Error('Invalid model accessor');
    return start + view.byteOffset;
  }
  const empty = new Float32Array(0);
  const meshes = scene.meshes.map(({ extras, primitives: [surface] }): MeshRecord => {
    const pos = scene.accessors[surface.attributes.POSITION];
    const ink = scene.accessors[surface.attributes._MALFUTURE_EDGE_DISTANCES];
    const ids = scene.accessors[surface.indices];
    if (
      pos.componentType !== 5126 ||
      !pos.min ||
      !pos.max ||
      ink.componentType !== 5123 ||
      ink.count !== pos.count ||
      ids.count % 3 ||
      ids.componentType !== (pos.count <= 65535 ? 5123 : 5125)
    )
      throw Error('Invalid model geometry');
    const lodCount = extras?.lodCount;
    if (
      lodCount !== undefined &&
      (!Number.isInteger(lodCount) || lodCount <= 0 || lodCount % 3 || lodCount > ids.count)
    )
      throw Error('Invalid model detail level');
    const Index = ids.componentType === 5123 ? Uint16Array : Uint32Array;
    const packed = new Uint8Array(
      buffer,
      offset(pos, pos.count * MODEL_STRIDE, MODEL_STRIDE),
      pos.count * MODEL_STRIDE
    );
    const edges = new Uint16Array(buffer, offset(ink, ink.count * 8), ink.count * 4);
    const indices = new Index(buffer, offset(ids, ids.count * Index.BYTES_PER_ELEMENT), ids.count);
    const [minX, minY, minZ] = pos.min;
    const [maxX, maxY, maxZ] = pos.max;
    const bounds = { minX, minY, minZ, maxX, maxY, maxZ };
    return {
      vertices: empty,
      indices,
      vertexCount: pos.count,
      triangleCount: ids.count / 3,
      bounds,
      baked: { packed, edges, bounds, lodCount },
    };
  });
  function revive(value: unknown): unknown {
    if (!value || typeof value !== 'object') return value;
    if ('$mesh' in value) {
      const mesh = meshes[Number(value.$mesh)];
      if (!mesh) throw Error('Missing model geometry');
      return mesh;
    }
    if ('$float' in value) return new Float32Array(value.$float as number[]);
    const record = value as Record<string, unknown>;
    for (const key of Object.keys(record)) record[key] = revive(record[key]);
    return record;
  }
  return revive(scene.extras.library) as ModelPack;
}

export async function loadModelPack(name: string): Promise<ModelPack> {
  if (!/^[a-z0-9_-]+$/i.test(name)) throw Error('Invalid category');
  const file = 'models-' + name + '.glb.gz?v=' + encodeURIComponent(__MALFUTURE_BUILD_ID__ ?? 'dev');
  const response = await fetch(new URL(file, import.meta.url));
  if (!response.ok || !response.body) throw Error('Missing models');
  // Some static servers mark .gz as HTTP content-encoding. Fetch already decoded
  // those bytes. Tauri and plain file hosts serve the compressed stream itself.
  const bytes = response.headers.get('content-encoding')?.includes('gzip')
    ? await response.arrayBuffer()
    : await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  return decodeModelGlb(bytes);
}

export async function loadModelLibrary(): Promise<ModelLibrary> {
  const lib = await loadModelPack('core');
  const packs = await Promise.all((lib.factions ?? []).map(loadModelPack));
  delete lib.factions;
  lib.buildingsByFaction = {};
  lib.unitsByFaction = {};
  for (const pack of packs) {
    Object.assign(lib.buildingsByFaction, pack.buildingsByFaction);
    Object.assign(lib.unitsByFaction, pack.unitsByFaction);
  }
  if (!lib.buildingsByFaction.ironbloom || !lib.unitsByFaction.ironbloom || !lib.buildings?.salvageNode)
    throw Error('Incomplete model library');
  lib.buildings = { ...lib.buildingsByFaction.ironbloom, salvageNode: lib.buildings.salvageNode };
  lib.units = lib.unitsByFaction.ironbloom;
  return lib as ModelLibrary;
}
