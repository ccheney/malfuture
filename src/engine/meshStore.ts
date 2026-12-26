/**
 * The model library's geometry, kept small. A match draws under half of the models, so a stored mesh
 * takes graphics memory only once it is wanted. The page's own copy stays, for that moment and for a
 * lost graphics context, and shrinks to about a fifth in idle moments after the page has loaded.
 */
import { VERTEX_STRIDE } from './meshBuilder.js';
import { computeEdgeDistances } from './meshEdges.js';
import { scratchInts } from './weldVertices.js';

/** Position, normal, texture coordinates, then colour and flags: how the words of a vertex are grouped. */
const GROUPS = [3, 3, 2, 6];

type Ids = Uint8Array | Uint16Array | Uint32Array;

export interface MeshData {
  vertices: Float32Array;
  indices: Uint32Array;
}

interface PackedMesh {
  /** The distinct values of each group, and which of them each vertex uses. */
  values: Uint32Array[];
  ids: Ids[];
  /** Null when the triangles simply use the vertices in order. */
  indices: Ids | null;
}

/** Browsers from before 2024 cannot free a list's memory on demand. */
const canRelease = 'transfer' in ArrayBuffer.prototype;

/**
 * Free a list's memory now. The page drops a few hundred megabytes of them in its first seconds, and
 * the garbage collector can leave that lying around for a long time.
 */
function release({ buffer }: ArrayBufferView): void {
  if (canRelease) (buffer as ArrayBuffer).transfer(0);
}

const idsFor = (distinct: number): { new (n: number): Ids } =>
  distinct <= 1 << 8 ? Uint8Array : distinct <= 1 << 16 ? Uint16Array : Uint32Array;

/** Number the distinct runs of `size` words at `offset` in each vertex, in order of first use. */
function distinctRuns(words: Uint32Array, count: number, offset: number, size: number): [Uint32Array, Ids] {
  const capacity = 1 << Math.ceil(Math.log2(Math.max(4, count * 2)));
  const slots = scratchInts('packSlots', capacity).fill(0, 0, capacity);
  const ids = scratchInts('packIds', count);
  const first: number[] = [];
  for (let i = 0; i < count; i++) {
    const at = i * VERTEX_STRIDE + offset;
    let hash = 0;
    for (let k = 0; k < size; k++) hash = Math.imul(hash ^ words[at + k], 0x9e3779b1) ^ (hash >>> 15);
    let slot = (hash ^ (hash >>> 16)) & (capacity - 1);
    for (; slots[slot]; slot = (slot + 1) & (capacity - 1)) {
      const other = first[slots[slot] - 1];
      let k = 0;
      while (k < size && words[other + k] === words[at + k]) k++;
      if (k === size) break;
    }
    if (!slots[slot]) slots[slot] = first.push(at);
    ids[i] = slots[slot] - 1;
  }
  const runs = new Uint32Array(first.length * size);
  for (let i = 0; i < first.length; i++) for (let k = 0; k < size; k++) runs[i * size + k] = words[first[i] + k];
  return [runs, new (idsFor(first.length) as Uint32ArrayConstructor)(ids.subarray(0, count))];
}

function packMesh({ vertices, indices }: MeshData): PackedMesh {
  const count = vertices.length / VERTEX_STRIDE;
  const words = new Uint32Array(vertices.buffer, vertices.byteOffset, vertices.length);
  const values: Uint32Array[] = [];
  const ids: Ids[] = [];
  for (let g = 0, offset = 0; g < GROUPS.length; offset += GROUPS[g++])
    [values[g], ids[g]] = distinctRuns(words, count, offset, GROUPS[g]);
  let inOrder = true;
  for (let i = 0; inOrder && i < indices.length; i++) inOrder = indices[i] === i;
  return { values, ids, indices: inOrder ? null : new (idsFor(count) as Uint32ArrayConstructor)(indices) };
}

function unpackMesh({ values, ids, indices }: PackedMesh, indexCount: number): MeshData {
  const count = ids[0].length;
  const words = new Uint32Array(count * VERTEX_STRIDE);
  for (let g = 0, offset = 0; g < GROUPS.length; offset += GROUPS[g++]) {
    const size = GROUPS[g];
    const from = values[g];
    const id = ids[g];
    for (let i = 0, at = offset; i < count; i++, at += VERTEX_STRIDE)
      for (let k = 0, v = id[i] * size; k < size; k++) words[at + k] = from[v + k];
  }
  const all = indices ? new Uint32Array(indices) : new Uint32Array(indexCount);
  if (!indices) for (let i = 0; i < indexCount; i++) all[i] = i;
  return { vertices: new Float32Array(words.buffer), indices: all };
}

/** One mesh of the library. Every copy of a model part shares it. */
export class StoredMesh {
  readonly vertexCount: number;
  readonly indexCount: number;
  private data: MeshData | PackedMesh;

  constructor(data: MeshData) {
    this.data = data;
    this.vertexCount = Math.floor(data.vertices.length / VERTEX_STRIDE);
    this.indexCount = data.indices.length;
  }

  /** Whether `read` makes new lists each time. */
  get packed(): boolean {
    return 'values' in this.data;
  }

  /** The full vertex and index lists, bit for bit. Do not keep or change them. */
  read(): MeshData {
    return 'values' in this.data ? unpackMesh(this.data, this.indexCount) : this.data;
  }

  /**
   * A flat-shaded mesh repeats a few positions and surfaces over many vertices, so keep the distinct
   * ones and short lists of which vertex uses which. The full lists are emptied. A browser that cannot
   * do that keeps them, since the packed form would only come on top.
   */
  pack(): void {
    const { data } = this;
    if (!canRelease || 'values' in data || data.vertices.length % VERTEX_STRIDE) return;
    this.data = packMesh(data);
    release(data.vertices);
    release(data.indices);
  }
}

/** Pack these meshes while the page has nothing else to do. */
export function packWhenIdle(meshes: Iterable<StoredMesh>): void {
  const queue = [...meshes];
  const wait = (work: (deadline?: IdleDeadline) => void) => {
    if (typeof requestIdleCallback === 'function') requestIdleCallback(work, { timeout: 200 });
    else setTimeout(work, 16);
  };
  const work = (deadline?: IdleDeadline) => {
    const end = performance.now() + (deadline ? Math.min(8, deadline.timeRemaining() - 2) : 2);
    do queue.pop()?.pack();
    while (queue.length && performance.now() < end);
    if (queue.length) wait(work);
  };
  if (queue.length) wait(work);
}

interface MaybeStored {
  vertices?: ArrayLike<number> | null;
  indices?: ArrayLike<number> | null;
  stored?: StoredMesh;
  mesh?: MaybeStored | null;
}

/** The vertex and index lists behind a model part, for work on the page. Do not keep or change them. */
export function meshData(part: MaybeStored): Partial<MeshData> {
  const from = part.stored || part.vertices ? part : (part.mesh ?? part);
  return from.stored?.read() ?? (from as Partial<MeshData>);
}

interface Unfilled {
  stored: StoredMesh;
  ebo: WebGLBuffer | null;
  edges: WebGLBuffer | null;
}

/** Stored meshes whose buffers have no memory yet, by vertex buffer. */
const unfilled = new WeakMap<WebGLBuffer, Unfilled>();
/** Those a match is likely to draw soon, the most urgent last. */
const wanted = new WeakMap<WebGL2RenderingContext, WebGLBuffer[]>();

interface Bound {
  vao: WebGLVertexArrayObject | null;
  /** The unfilled mesh it reads. */
  empty: WebGLBuffer | undefined;
}

/** The unfilled mesh a vertex array reads. */
const readBy = new WeakMap<WebGLVertexArrayObject, WebGLBuffer>();
/** What each context has bound. */
const bound = new WeakMap<WebGL2RenderingContext, Bound>();

/**
 * Fill meshes inside the draw calls themselves, so that no drawing code has to remember it. Costs one
 * comparison per draw and one lookup per bound vertex array.
 */
function fillAtDraw(gl: WebGL2RenderingContext): void {
  const now: Bound = { vao: null, empty: undefined };
  bound.set(gl, now);
  const { bindVertexArray, drawElements, drawElementsInstanced } = gl;
  const fill = () => {
    if (now.vao) readBy.delete(now.vao);
    fillMesh(gl, now.empty);
    now.empty = undefined;
  };
  gl.bindVertexArray = (vao) => {
    now.vao = vao;
    now.empty = vao ? readBy.get(vao) : undefined;
    bindVertexArray.call(gl, vao);
  };
  gl.drawElements = (mode, count, type, offset) => {
    if (now.empty) fill();
    drawElements.call(gl, mode, count, type, offset);
  };
  gl.drawElementsInstanced = (mode, count, type, offset, instances) => {
    if (now.empty) fill();
    drawElementsInstanced.call(gl, mode, count, type, offset, instances);
  };
}

export function fillLater(gl: WebGL2RenderingContext, vbo: WebGLBuffer, mesh: Unfilled): void {
  unfilled.set(vbo, mesh);
  if (!bound.has(gl)) fillAtDraw(gl);
}

/** Note that the bound vertex array reads this mesh. Everything that builds one must call it. */
export function readsMesh(gl: WebGL2RenderingContext, vbo: WebGLBuffer | null | undefined): void {
  const now = bound.get(gl);
  if (!now?.vao || !vbo || !unfilled.has(vbo)) return;
  now.empty = vbo;
  readBy.set(now.vao, vbo);
}

/** Give a stored mesh its graphics memory now. Leaves every binding that drawing uses as it was. */
export function fillMesh(gl: WebGL2RenderingContext, vbo: WebGLBuffer | null | undefined): void {
  const mesh = vbo ? unfilled.get(vbo) : undefined;
  if (!vbo || !mesh) return;
  unfilled.delete(vbo);
  const { vertices, indices } = mesh.stored.read();
  const edges = computeEdgeDistances(vertices, indices);
  const upload = (buffer: WebGLBuffer | null, data: ArrayBufferView<ArrayBuffer>) => {
    gl.bindBuffer(gl.COPY_WRITE_BUFFER, buffer);
    gl.bufferData(gl.COPY_WRITE_BUFFER, data, gl.STATIC_DRAW);
  };
  upload(vbo, vertices as Float32Array<ArrayBuffer>);
  upload(mesh.edges, edges as Uint16Array<ArrayBuffer>);
  upload(mesh.ebo, indices as Uint32Array<ArrayBuffer>);
  gl.bindBuffer(gl.COPY_WRITE_BUFFER, null);
  release(edges);
  if (!mesh.stored.packed) return;
  release(vertices);
  release(indices);
}

/** Have `fillWanted` upload a mesh before it comes into view, ahead of earlier requests or after them. */
export function wantMesh(gl: WebGL2RenderingContext, vbo: WebGLBuffer | null | undefined, first = true): void {
  if (!vbo || !unfilled.has(vbo)) return;
  const queue = wanted.get(gl);
  if (!queue) wanted.set(gl, [vbo]);
  else if (first) queue.push(vbo);
  else queue.unshift(vbo);
}

/** Upload wanted meshes for at most `budgetMs`. Returns the number still waiting. */
export function fillWanted(gl: WebGL2RenderingContext, budgetMs = 3): number {
  const queue = wanted.get(gl);
  if (!queue?.length) return 0;
  const end = performance.now() + budgetMs;
  do fillMesh(gl, queue.pop());
  while (queue.length && performance.now() < end);
  return queue.length;
}

/** Forget what was wanted before the context was lost. The restored context stores new meshes. */
export function dropWanted(gl: WebGL2RenderingContext): void {
  wanted.delete(gl);
}
