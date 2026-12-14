import type { CharacterModel } from '../../assets/characters/index.js';
import { courierLook } from './genesisLook.js';
import { VERTEX_STRIDE } from '../../engine/meshBuilder.js';

// The private converter emits one interleaved, indexed mesh in the same
// layout as the procedural characters. Reject stale or incomplete caches.
export function decodeGenesis(data: ArrayBuffer): CharacterModel[] {
  const header = new DataView(data);
  if (data.byteLength < 24 || header.getUint32(0) !== 0x47394d46 || header.getUint32(4, true) !== 2)
    throw new Error('Unsupported Genesis preview');
  const vertexCount = header.getUint32(8, true),
    indexCount = header.getUint32(12, true);
  const bodyCount = header.getUint32(16, true),
    bodyIndices = header.getUint32(20, true);
  const start = 24 + 4 * VERTEX_STRIDE * vertexCount;
  if (
    !bodyCount ||
    bodyCount >= vertexCount ||
    !bodyIndices ||
    bodyIndices >= indexCount ||
    bodyIndices % 3 ||
    !vertexCount ||
    !indexCount ||
    vertexCount > 1_000_000 ||
    indexCount > 6_000_000 ||
    indexCount % 3 ||
    data.byteLength !== start + indexCount * 4
  )
    throw new Error('Invalid Genesis mesh length');
  const vertices = new Float32Array(data, 24, vertexCount * VERTEX_STRIDE);
  const indices = new Uint32Array(data, start, indexCount);
  for (const n of vertices) if (!Number.isFinite(n)) throw new Error('Invalid Genesis vertex');
  for (let i = 0; i < indices.length; i++) {
    const v = indices[i];
    const outOfPart = i < bodyIndices ? v >= bodyCount : v < bodyCount;
    if (v >= vertexCount || outOfPart) throw new Error('Invalid Genesis index');
  }
  function part(v: Float32Array, idx: Uint32Array): CharacterModel['parts'][string] {
    return {
      mesh: { vertices: v, indices: idx, vertexCount: v.length / VERTEX_STRIDE, triangleCount: idx.length / 3 },
      pivot: [0, 0, 0],
      parent: null,
    };
  }
  const split = bodyCount * VERTEX_STRIDE;
  const body = part(vertices.subarray(0, split), indices.subarray(0, bodyIndices));
  const pixie = part(
    vertices.subarray(split),
    indices.subarray(bodyIndices).map((i) => i - bodyCount)
  );
  const look = courierLook();
  return [
    {
      id: 'genesis9',
      kind: 'character',
      name: 'Genesis 9',
      role: 'Base Feminine · MALFUTURE',
      mesh: body.mesh,
      parts: { body, accessories: part(look.vertices, look.indices) },
    },
    {
      id: 'genesis9-pixie',
      kind: 'character',
      name: 'Genesis 9 · Pixie',
      role: 'Base Feminine · Daz Originals',
      mesh: body.mesh,
      parts: { body, hair: pixie },
    },
  ];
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
