// node tools/verify-orbital-depth.mjs
// Draw the planet over a populated terrain depth buffer, including at the
// zoom and angle where the closest pieces of ejecta used to cover roads.
import { runInLocalPage, runToolMain } from './cdp-browser.mjs';

async function checkDepth() {
  const { Simulation } = await import('/src/game/simulation.ts');
  const { ComicRenderer } = await import('/src/engine/renderer.ts');
  const { Camera } = await import('/src/engine/camera.ts');
  const { createGL, uploadMesh } = await import('/src/engine/gl.ts');
  const { createModelLibrary } = await import('/src/assets/models.ts');
  const { drawHomeworld, releaseHomeworld, prepareHomeworld } = await import('/src/engine/render/homeworld.ts');
  const canvas = document.createElement('canvas');
  canvas.width = 1280;
  canvas.height = 800;
  const gl = createGL(canvas);
  const renderer = await ComicRenderer.createAsync(canvas, createModelLibrary(gl, uploadMesh), {
    liveSignageEnabled: false,
  });
  const sim = new Simulation({ mapId: 'rustbasin', seed: 1337, weatherEnabled: false, enableAI: false });
  renderer.initMap(sim.map);
  // Keep the orbit mesh separate so we can read the exact same frame on
  // either side of its draw.
  releaseHomeworld(renderer, true);
  const orbit = Object.create(renderer);
  prepareHomeworld(orbit, renderer.mapWorldSize, sim.map, [0.67, 0.39, 0.24]);
  const terrain = renderer._drawTerrainGBuffer;
  const result = [];
  renderer._drawTerrainGBuffer = function (...args) {
    terrain.apply(this, args);
    const read = () => {
      gl.readBuffer(gl.COLOR_ATTACHMENT1);
      const byte = gl.getParameter(gl.IMPLEMENTATION_COLOR_READ_TYPE) === gl.UNSIGNED_BYTE;
      const pixels = byte
        ? new Uint8Array(canvas.width * canvas.height * 4)
        : new Float32Array(canvas.width * canvas.height * 4);
      gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, byte ? gl.UNSIGNED_BYTE : gl.FLOAT, pixels);
      gl.readBuffer(gl.COLOR_ATTACHMENT0);
      return pixels;
    };
    const before = read();
    gl.useProgram(renderer.programs.worldRim);
    drawHomeworld(orbit);
    const after = read();
    let sky = 0,
      overlap = 0;
    for (let k = 0; k < before.length; k += 4) {
      if (before[k] === after[k] && before[k + 1] === after[k + 1] && before[k + 2] === after[k + 2]) continue;
      // Only the sky clear encodes two zero normal components.
      if (before[k] === 0 && before[k + 1] === 0) sky++;
      else overlap++;
    }
    const err = gl.getError();
    if (err) throw new Error('WebGL error ' + err);
    result.push({ height: args[1].height, sky, overlap });
  };
  try {
    for (const [x, z, height, yawDeg, time, fog] of [
      [146, 83, 102, 45, 100, false],
      [110, 62, 98, 45, 100, false],
      [113, 80, 102, 45, 112, true],
      [1, 383, 48, 45, 80, false],
      [1, 383, 20, 25, 33, true],
      [1, 383, 102, 65, 158, false],
    ]) {
      const cam = new Camera({ targetX: x, targetZ: z, height, yawDeg, aspect: canvas.width / canvas.height });
      cam.update(0.1);
      renderer.ignoreFog = !fog;
      sim.time = time;
      renderer.render(sim, cam, null, time, 1);
    }
    return result;
  } finally {
    releaseHomeworld(orbit, true);
    renderer.dispose();
  }
}
runToolMain(async () => {
  const result = await runInLocalPage(checkDepth);
  console.table(result);
  if (!result.some((r) => r.sky > 0)) throw new Error('Planet missing at the map edge');
  if (result.some((r) => r.overlap !== 0)) throw new Error('Orbital debris drew over the playable terrain');
});
