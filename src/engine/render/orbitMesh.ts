import { type MeshBuilder, VERTEX_STRIDE } from '../meshBuilder.js';
type Point = [number, number, number];

// The shell and buildings share the standard vertex layout, but contain
// hundreds of thousands of vertices. Stream them straight into upload
// buffers to avoid large intermediate arrays.
export class OrbitMesh {
  private vertices = new Float32Array(245760 * VERTEX_STRIDE);
  private elements = new Uint32Array(786432);
  vertexCount = 0;
  private indexCount = 0;

  get indexLength() {
    return this.indexCount;
  }

  private reserve(vertices: number, indices: number) {
    const v = (this.vertexCount + vertices) * VERTEX_STRIDE;
    if (v > this.vertices.length) {
      const next = new Float32Array(Math.max(v, this.vertices.length * 2));
      next.set(this.vertices);
      this.vertices = next;
    }
    const k = this.indexCount + indices;
    if (k > this.elements.length) {
      const next = new Uint32Array(Math.max(k, this.elements.length * 2));
      next.set(this.elements);
      this.elements = next;
    }
  }

  vertex(p: Point, n: Point, u: number, v: number, color: Point, kind: number, light = 0, style = 0) {
    this.reserve(1, 0);
    const data = this.vertices;
    let k = this.vertexCount++ * VERTEX_STRIDE;
    data[k++] = p[0];
    data[k++] = p[1];
    data[k++] = p[2];
    data[k++] = n[0];
    data[k++] = n[1];
    data[k++] = n[2];
    data[k++] = u;
    data[k++] = v;
    data[k++] = color[0];
    data[k++] = color[1];
    data[k++] = color[2];
    data[k++] = kind;
    data[k++] = light;
    data[k] = style;
  }

  triangle(a: number, b: number, c: number) {
    this.reserve(0, 3);
    this.elements[this.indexCount++] = a;
    this.elements[this.indexCount++] = b;
    this.elements[this.indexCount++] = c;
  }

  // Complex flat-shaded pieces use the same builder as the map rim.
  append(part: MeshBuilder) {
    this.reserve(part.vertexCount, part._indices.length);
    this.vertices.set(part._verts, this.vertexCount * VERTEX_STRIDE);
    for (const i of part._indices) this.elements[this.indexCount++] = i + this.vertexCount;
    this.vertexCount += part.vertexCount;
  }

  build() {
    return {
      vertices: this.vertices.subarray(0, this.vertexCount * VERTEX_STRIDE),
      indices: this.elements.subarray(0, this.indexCount),
      vertexCount: this.vertexCount,
      triangleCount: this.indexCount / 3,
    };
  }
}
