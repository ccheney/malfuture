// node tools/render-mode-projections.mjs
// Render the mode cards in an isolated local browser. The menu uses these
// transparent images so it never needs to spin up a second renderer.
import { writeFileSync } from 'node:fs';
import { runInLocalPage, runToolMain } from './cdp-browser.mjs';

// Each shot specifies pitch, camera distance, vertical framing and a formation.
// Actors use [model, scale, lateral offset, distance behind the leader, yaw].
const cast = {
  'glassbone-tank': [
    0.435,
    21.3,
    1.54,
    [
      ['tank', 1.07, 0, 0, -0.7],
      ['tank', 0.68, -6.7, 4.7, -0.69],
      ['tank', 0.68, 6.7, 4.7, -0.84],
    ],
  ],
  'ironbloom-siege': [
    0.403,
    22.8,
    1.79,
    [
      ['siege', 1.04, 0, 0, -0.61],
      ['turret', 0.56, -6.35, 2.8, -0.72],
      ['turret', 0.56, 6.35, 2.8, -0.4],
    ],
  ],
  'aurelia-obelisk': [
    0.32,
    24.7,
    3.68,
    [
      ['obelisk', 1.03, 0, 2, -0.72],
      ['wallturret', 0.45, -4.6, 1.05, -0.72],
      ['wallturret', 0.45, 4.6, 1.05, -0.72],
      ['tank', 0.33, -7.12, -1.2, -0.48],
      ['tank', 0.33, 7.12, -1.2, -0.48],
    ],
  ],
  'chitin-superweapon': [
    0.41,
    22.9,
    2.12,
    [
      ['superweapon', 1.09, 0, 1, -0.76],
      ['swarmer', 0.41, -5.7, 0, -0.96],
      ['swarmer', 0.41, 5.7, 0, -0.54],
      ['swarmer', 0.34, -7, 3.8, -0.8],
      ['swarmer', 0.34, 7.3, 3.8, -0.45],
    ],
  ],
  'rustborn-mcv': [
    0.42,
    21.7,
    2.1,
    [
      ['mcv', 1, 0, 1, -0.77],
      ['towrig', 0.53, -6.4, 1, -0.8],
      ['towrig', 0.53, 6.5, 2.5, -0.87],
    ],
  ],
  'glassbone-empwalker': [
    0.35,
    23.4,
    3.55,
    [
      ['empwalker', 0.97, 0, 1, -0.5],
      ['rocket', 0.52, -4.4, -0.42, -0.52],
      ['droid', 0.53, 4.3, -0.42, -0.71],
      ['droid', 0.49, -7.6, 2.3, -0.87],
      ['rocket', 0.49, 7.6, 2.3, -0.47],
    ],
  ],
};
async function render(group) {
  const { ComicRenderer } = await import('/src/engine/renderer.ts');
  const { createGL } = await import('/src/engine/gl.ts');
  const { createStageModels } = await import('/src/dev/stageModels.ts');
  const { createModelStudio, prepareModel } = await import('/src/dev/modelStudio.ts');
  const { Mat4 } = await import('/src/engine/math.ts');
  const { BUILDINGS } = await import('/src/game/config.ts');
  const canvas = document.createElement('canvas'),
    gl = createGL(canvas);
  const renderer = await ComicRenderer.createAsync(canvas, createStageModels(gl));
  renderer.ignoreFog = true;
  const w = 2160,
    h = 1080;
  renderer.resize(w, h);
  const draw = createModelStudio(renderer);
  // The normals attachment stores a nonzero ID in alpha wherever a model
  // was drawn. Read it at render resolution before downsampling the cutout.
  const fp = renderer.hasFloatRT1 && renderer.graphics?.quality !== 'low';
  const buffer = fp ? new Float32Array(w * h * 4) : new Uint8Array(w * h * 4);
  const copy = document.createElement('canvas');
  copy.width = w;
  copy.height = h;
  const ctx = copy.getContext('2d', { willReadFrequently: true });
  const output = document.createElement('canvas');
  output.width = w / 2;
  output.height = h / 2;
  const ink = output.getContext('2d');
  const results = {};
  for (const [key, [pitch, distance, panY, actors]] of Object.entries(group)) {
    const faction = key.split('-')[0];
    const list = actors.map(([type, scale, x, back, heading]) => {
      const building = !!BUILDINGS[type];
      const model = building
        ? renderer._getBuildingModel(type, faction)
        : renderer._getUnitModel(type, faction);
      const pose = prepareModel(renderer, model, type, faction, building ? 'buildings' : 'units');
      const root = Mat4.fromTRS(
        Mat4.create(),
        x,
        -scale * pose.floorY,
        -back,
        0,
        heading,
        0,
        scale,
        scale,
        scale,
      );
      const entity = pose.list[0];
      for (const mat of entity._partMats) if (mat) Mat4.multiply(mat, root, mat);
      return entity;
    });
    draw(
      { list, crystal: -1, distance, floorY: 0 },
      {
        yaw: 0,
        pitch,
        zoom: 1,
        panX: 0,
        panY,
        paper: new Float32Array([0.02, 0.06, 0.1]),
        matte: true,
        light: -1.25,
        ink: true,
      },
    );
    ctx.drawImage(canvas, 0, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, renderer.gbuffer.fbo);
    gl.readBuffer(gl.COLOR_ATTACHMENT0);
    gl.readPixels(0, 0, w, h, gl.RGBA, fp ? gl.FLOAT : gl.UNSIGNED_BYTE, buffer);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    const err = gl.getError();
    if (err) throw new Error('Cannot read ' + key + ' surface mask: ' + err);
    const frame = ctx.getImageData(0, 0, w, h);
    let visible = false;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        if (!buffer[4 * ((h - y - 1) * w + x) + 3]) frame.data[(y * w + x) * 4 + 3] = 0;
        else {
          if (x < 2 || y < 2 || x >= w - 2 || y >= h - 2) throw new Error(key + ' is clipped');
          visible = true;
        }
      }
    if (!visible) throw new Error(key + ' is empty');
    ctx.putImageData(frame, 0, 0);
    ink.clearRect(0, 0, w / 2, h / 2);
    ink.drawImage(copy, 0, 0, w / 2, h / 2);
    results[key] = output.toDataURL('image/webp', 0.95);
  }
  return results;
}
runToolMain(async () => {
  const sprites = await runInLocalPage(render, cast);
  for (const [name, url] of Object.entries(sprites)) {
    const file = new URL('../assets/lobby-bg/briefs/' + name + '.webp', import.meta.url);
    writeFileSync(file, Buffer.from(url.split(',')[1], 'base64'));
    console.log('Rendered', name);
  }
});
