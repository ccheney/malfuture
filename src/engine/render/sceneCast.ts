import type { ComicRenderer } from '../renderer.js';
import type { CpuMesh } from '../../assets/models.js';
import { getFactionColors, type ModelPartLike, type RenderableItem } from './programsAndBuffers.js';
import { Mat4 } from '../math.js';

export function sceneItem(renderer: ComicRenderer, key: string) {
  const model = renderer.modelLibrary?.features?.[key];
  if (!model || !Array.isArray(model.parts)) throw new Error('Missing scene model ' + key);
  const parts = model.parts;
  const matrices = parts.map(() => Mat4.create());
  const item: RenderableItem = {
    entity: { type: key },
    model: { parts },
    isBuilding: false,
    inCamera: true,
    inShadow: true,
    wx: 0,
    wy: 0,
    wz: 0,
    yaw: 0,
    sx: 1,
    sy: 1,
    sz: 1,
    objectId: 0,
    factionColors: getFactionColors('ironbloom'),
    emissiveBoost: 0.76,
    buildProgress: 1,
    hitFlash: 0,
    liveTelemetryAllowed: false,
    _partMats: matrices,
    _matsReady: true,
  };
  return {
    item,
    pose(bones: Record<string, Float32Array>) {
      for (const [i, part] of parts.entries()) {
        const matrix = bones[part.role!];
        if (!matrix) throw new Error('Missing joint ' + part.role);
        matrices[i].set(matrix);
      }
    },
  };
}

// The bind geometry stays immutable. Each actor has private streaming buffers
// for skinned parts, so rendering a second actor cannot overwrite the first.
export function deformPart(gl: WebGL2RenderingContext, part: ModelPartLike, mesh: CpuMesh) {
  const out = new Float32Array(mesh.vertices.length);
  return (deform: (source: Float32Array, out: Float32Array) => void) => {
    deform(mesh.vertices, out);
    gl.bindBuffer(gl.ARRAY_BUFFER, part._batchGeometry?.vbo ?? part.vbo!);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, out);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
  };
}
