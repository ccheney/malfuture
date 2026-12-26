import { distantGeometry } from './model-lod.js';
/** Build with Bun. A gunzipped pack is a complete glTF 2.0 scene, including
 * a gallery of the source rigs for inspection in Blender. */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { buildCpuModels, type CpuMesh, type ModelDef } from '../src/assets/models.js';
import type { ModelPack } from '../src/assets/modelGlb.js';
import { MODEL_STRIDE, packVertices } from '../src/engine/modelVertex.js';
import { computeEdgeDistances } from '../src/engine/meshEdges.js';

const aligned = (n: number) => (n + 3) & ~3;

export function encodeModelGlb(source: ModelPack): Buffer {
  const ids = new Map<CpuMesh, number>();
  const accessors: object[] = [],
    views: object[] = [],
    meshes: object[] = [],
    nodes: object[] = [];
  const roots: number[] = [];
  const data: Buffer[] = [];
  let length = 0;
  function view(value: ArrayBufferView, target: number, byteStride?: number) {
    const index = views.push({ buffer: 0, byteOffset: length, byteLength: value.byteLength, target, byteStride }) - 1;
    data.push(Buffer.from(value.buffer, value.byteOffset, value.byteLength));
    length += value.byteLength;
    if (length % 4) data.push(Buffer.alloc(aligned(length) - length));
    length = aligned(length);
    return index;
  }
  function addMesh(mesh: CpuMesh): number {
    const id = ids.get(mesh);
    if (id !== undefined) return id;
    const { vertices, vertexCount: count } = mesh;
    const { indices, lodCount } = distantGeometry(mesh);
    if (!count || !indices.length) throw Error('Empty model');
    const min = [Infinity, Infinity, Infinity],
      max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < vertices.length; i += 14)
      for (let j = 0; j < 3; j++) {
        min[j] = Math.min(min[j], vertices[i + j]);
        max[j] = Math.max(max[j], vertices[i + j]);
      }
    const bufferView = view(packVertices(vertices), 34962, MODEL_STRIDE);
    const attributes = {
      POSITION: accessors.push({ bufferView, componentType: 5126, type: 'VEC3', count, min, max }) - 1,
      NORMAL:
        accessors.push({ bufferView, byteOffset: 12, componentType: 5120, type: 'VEC3', normalized: true, count }) - 1,
      COLOR_0:
        accessors.push({ bufferView, byteOffset: 16, componentType: 5121, type: 'VEC4', normalized: true, count }) - 1,
      _MALFUTURE_PIVOT: accessors.push({ bufferView, byteOffset: 20, componentType: 5123, type: 'VEC2', count }) - 1,
      _MALFUTURE_SURFACE: accessors.push({ bufferView, byteOffset: 24, componentType: 5123, type: 'VEC4', count }) - 1,
      _MALFUTURE_EDGE_DISTANCES:
        accessors.push({
          bufferView: view(computeEdgeDistances(vertices, indices), 34962),
          componentType: 5123,
          type: 'VEC4',
          normalized: true,
          count,
        }) - 1,
    };
    const index =
      accessors.push({
        bufferView: view(indices, 34963),
        componentType: indices instanceof Uint16Array ? 5123 : 5125,
        type: 'SCALAR',
        count: indices.length,
      }) - 1;
    const next = meshes.push({ extras: { lodCount }, primitives: [{ attributes, indices: index }] }) - 1;
    ids.set(mesh, next);
    return next;
  }
  function addModel(model: ModelDef) {
    const children: number[] = [];
    for (const [name, part] of Object.entries(model.parts)) {
      const translation = [...part.pivot];
      const parent = part.parent && model.parts[part.parent];
      if (parent) for (let i = 0; i < 3; i++) translation[i] += parent.pivot[i];
      children.push(nodes.push({ name, translation, mesh: addMesh(part.mesh) }) - 1);
    }
    const n = roots.length;
    if (children.length)
      roots.push(
        nodes.push({ name: model.id, children, translation: [(n % 16) * 22, 0, Math.floor(n / 16) * 22] }) - 1
      );
  }
  const library = JSON.parse(
    JSON.stringify(source, (_key, value) => {
      if (value instanceof Float32Array) return { $float: Array.from(value) };
      if (value?.vertices instanceof Float32Array && value?.indices) return { $mesh: addMesh(value) };
      if (value?.parts && value.id) addModel(value);
      return value;
    })
  );
  const json = Buffer.from(
    JSON.stringify({
      asset: { version: '2.0', generator: 'MALFUTURE' },
      extensionsUsed: ['KHR_mesh_quantization'],
      extensionsRequired: ['KHR_mesh_quantization'],
      scene: 0,
      scenes: [{ nodes: roots }],
      nodes,
      meshes,
      accessors,
      bufferViews: views,
      buffers: [{ byteLength: length }],
      extras: { library },
    })
  );
  const size = aligned(json.length);
  const header = Buffer.alloc(20);
  header.write('glTF');
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(28 + size + length, 8);
  header.writeUInt32LE(size, 12);
  header.write('JSON', 16);
  const bin = Buffer.alloc(8);
  bin.writeUInt32LE(length);
  bin.write('BIN', 4);
  return Buffer.concat([header, json, Buffer.alloc(size - json.length, 32), bin, ...data]);
}

export function bakeModels(outDir: string): void {
  mkdirSync(outDir, { recursive: true });
  const { buildings, buildingsByFaction, unitsByFaction, units: _, ...shared } = buildCpuModels({ campaign: false });
  const factions = Object.keys(unitsByFaction);
  function write(name: string, pack: ModelPack) {
    const glb = encodeModelGlb(pack);
    const zip = gzipSync(glb, { level: 6 });
    writeFileSync(join(outDir, 'models-' + name + '.glb.gz'), zip);
    console.log(name, glb.length, zip.length);
  }
  write('core', { ...shared, buildings: { salvageNode: buildings.salvageNode }, factions });
  for (const faction of factions)
    write(faction, {
      buildingsByFaction: { [faction]: buildingsByFaction[faction] },
      unitsByFaction: { [faction]: unitsByFaction[faction] },
    });
}

if (process.argv[1]?.endsWith('/bake-models.ts')) bakeModels(process.argv[2] ?? 'dist/assets');
