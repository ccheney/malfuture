/** Every game model uploaded for a dev-only page, with bounds and painted corners. */
import { createModelLibrary } from '../assets/models.js';
import { uploadMesh, type CpuMeshInput } from '../engine/gl.js';
import { computeVertexBounds, type UploadedMeshLike } from '../engine/render/programsAndBuffers.js';

export function createStageModels(gl: WebGL2RenderingContext) {
  return createModelLibrary<UploadedMeshLike, WebGL2RenderingContext>(gl, (mesh: CpuMeshInput) => {
    const gpu: UploadedMeshLike = uploadMesh(gl, mesh, { edges: true });
    gpu.bounds = computeVertexBounds(mesh.vertices, 14);
    return gpu;
  });
}
