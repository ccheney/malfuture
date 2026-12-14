import { juneLook } from './june.js';
import { maraLook } from './mara.js';
import type { CharacterModel } from '../../assets/characters/index.js';
import { VERTEX_STRIDE } from '../../engine/meshBuilder.js';

// The private converter emits one interleaved, indexed mesh in the same
// layout as the procedural characters. Reject stale or incomplete caches.
export function decodeGenesis(data: ArrayBuffer): CharacterModel[] {
  const header = new DataView(data);
  const headerSize = 24;
  if (data.byteLength < headerSize || header.getUint32(0) !== 0x47394d46 || header.getUint32(4, true) !== 6)
    throw new Error('Unsupported Genesis preview');
  const vertexCount = header.getUint32(8, true),
    indexCount = header.getUint32(12, true);
  const start = headerSize + 4 * VERTEX_STRIDE * vertexCount;
  if (vertexCount > 1_000_000 || indexCount > 6_000_000 || data.byteLength !== start + indexCount * 4)
    throw new Error('Invalid Genesis mesh length');
  const vertices = new Float32Array(data, headerSize, vertexCount * VERTEX_STRIDE);
  const indices = new Uint32Array(data, start, indexCount);
  for (const n of vertices) if (!Number.isFinite(n)) throw new Error('Invalid Genesis vertex');
  function part(v: Float32Array, idx: Uint32Array): CharacterModel['parts'][string] {
    return {
      mesh: { vertices: v, indices: idx, vertexCount: v.length / VERTEX_STRIDE, triangleCount: idx.length / 3 },
      pivot: [0, 0, 0],
      parent: null,
    };
  }
  let first = 0,
    startIndex = 0;
  function section(offset?: number) {
    const end = offset ? first + header.getUint32(offset, true) : vertexCount;
    const endIndex = offset ? startIndex + header.getUint32(offset + 4, true) : indexCount;
    if (end <= first || end > vertexCount || endIndex <= startIndex || endIndex > indexCount || endIndex % 3)
      throw new Error('Invalid Genesis section');
    const local = indices.subarray(startIndex, endIndex).map((i) => {
      if (i < first || i >= end) throw new Error('Invalid Genesis index');
      return i - first;
    });
    const result = part(vertices.subarray(first * VERTEX_STRIDE, end * VERTEX_STRIDE), local);
    first = end;
    startIndex = endIndex;
    return result;
  }
  const mara = section(16),
    june = section();
  function character(
    id: string,
    name: string,
    body: CharacterModel['parts'][string],
    look: ReturnType<typeof juneLook>
  ): CharacterModel {
    const { accessories, sleeves } = look;
    return {
      id,
      kind: 'character',
      name,
      role: 'MALFUTURE',
      mesh: body.mesh,
      parts: {
        body,
        accessories: part(accessories.vertices, accessories.indices),
        sleeves: part(sleeves.vertices, sleeves.indices),
      },
    };
  }
  return [character('june', 'June', june, juneLook()), character('mara', 'Mara', mara, maraLook())];
}

export async function loadGenesis(): Promise<CharacterModel[]> {
  if (!import.meta.env.DEV) return [];
  try {
    const res = await fetch('/__sandbox/genesis9', { cache: 'no-store' });
    if (res.status === 204) return [];
    if (!res.ok) throw new Error('Genesis preview unavailable');
    return decodeGenesis(await res.arrayBuffer());
  } catch (e) {
    console.warn('Could not load local Genesis 9 preview', e);
    return [];
  }
}
