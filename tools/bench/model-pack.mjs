/** Run after bun run build. Exercise the production worker and measure only work on the page. */
import { readdirSync } from 'node:fs';
import { runInLocalPage, runToolMain } from '../cdp-browser.mjs';

runToolMain(async () => {
  const workerName = readdirSync('dist/assets').find((name) => /^modelWorker-.*\.js$/.test(name));
  if (!workerName) throw Error('Build the game first');
  console.log(
    await runInLocalPage(async (workerName) => {
      const [{ uploadModelLibrary }, { uploadMesh }, { fillMesh }] = await Promise.all([
        import('/src/assets/modelUpload.ts'),
        import('/src/engine/gl.ts'),
        import('/src/engine/meshStore.ts'),
      ]);
      const gl = document.createElement('canvas').getContext('webgl2');
      const start = performance.now();
      const worker = new Worker('/dist/assets/' + workerName, { type: 'module' });
      const source = await new Promise((resolve, reject) => {
        worker.onmessage = ({ data }) => {
          if (data !== 'started') resolve(data);
        };
        worker.onerror = reject;
      });
      worker.terminate();
      if (!source?.buildings?.salvageNode?.parts?.body?.mesh?.baked)
        throw Error('Worker did not return baked geometry');
      const ready = performance.now();
      let meshes = 0,
        vertices = 0,
        triangles = 0;
      const models = uploadModelLibrary(
        gl,
        (ctx, mesh) => {
          meshes++;
          vertices += mesh.vertexCount;
          triangles += mesh.triangleCount;
          return uploadMesh(ctx, mesh, { edges: true });
        },
        source
      );
      const submitted = performance.now();
      const mesh = models.buildings.salvageNode.parts.body.mesh;
      fillMesh(gl, mesh.vbo);
      if (gl.getError() !== gl.NO_ERROR) throw Error('Bad model upload');
      return { meshes, vertices, triangles, workerAndDownloadMs: ready - start, pageMs: submitted - ready };
    }, workerName)
  );
});
