// Render in the isolated, dev-only model studio. This function is sent to
// Chromium as source by runInLocalPage, so keep its imports inside the function.
export async function renderFormations(group, { fit = false, width = 1080 } = {}) {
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
  output.width = width;
  output.height = width / 2;
  const ink = output.getContext('2d');
  const results = {};
  for (const [key, [pitch, distance, panY, actors]] of Object.entries(group)) {
    const faction = key.split('-')[0];
    let crystal = -1;
    const list = actors.map(([type, scale, x, back, heading]) => {
      const building = !!BUILDINGS[type];
      const resource = type === 'viridian' ? renderer.modelLibrary.crystals[type] : undefined;
      const model = resource ?? (type.startsWith('legend_')
        ? renderer.modelLibrary.features[type]
        : building
          ? renderer._getBuildingModel(type, faction)
          : renderer._getUnitModel(type, faction));
      const pose = prepareModel(renderer, model, type, faction, resource ? 'resources' : building ? 'buildings' : 'units');
      if (resource) crystal = pose.crystal;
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
      { list, crystal, distance, floorY: 0 },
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
    let left = w, top = h, right = -1, bottom = -1;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        if (!buffer[4 * ((h - y - 1) * w + x) + 3]) frame.data[(y * w + x) * 4 + 3] = 0;
        else {
          if (x < 2 || y < 2 || x >= w - 2 || y >= h - 2) throw new Error(key + ' is clipped');
          left = Math.min(left, x);
          right = Math.max(right, x);
          top = Math.min(top, y);
          bottom = Math.max(bottom, y);
        }
      }
    if (right < 0) throw new Error(key + ' is empty');
    ctx.putImageData(frame, 0, 0);
    const cw = output.width, ch = output.height;
    ink.clearRect(0, 0, cw, ch);
    if (fit) {
      ink.imageSmoothingQuality = 'high';
      // Every campaign model has a different stance. Fit the actual silhouette
      // so a wide aircraft and a tall tower both read in a small choice slot.
      const sw = right - left + 1, sh = bottom - top + 1;
      const scale = 0.95 * Math.min(cw / sw, ch / sh);
      ink.drawImage(copy, left, top, sw, sh, (cw - sw * scale) / 2, (ch - sh * scale) / 2, sw * scale, sh * scale);
    } else ink.drawImage(copy, 0, 0, cw, ch);
    results[key] = output.toDataURL('image/webp', 0.95);
  }
  return results;
}
