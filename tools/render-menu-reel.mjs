// Render HUD-free, fixed-clock shots of the actual simulation on a private dev page.
// node tools/render-menu-reel.mjs --out /tmp/malfuture [--preview] [shot ...]
import { parseArgs } from 'node:util';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  cleanupSessionResources,
  findChromeBinary,
  getFreePort,
  launchChromeCdp,
  runToolMain,
  startViteDevServer,
  waitFor,
} from './cdp-browser.mjs';

const scenes = {
  airRaid: 'assault',
  siege: 'assault',
  bridge: 'crossing',
  train: 'crossing',
  harvest: 'salvage',
  tow: 'salvage',
  clash: 'clash',
};
// Sample the camera and interpolated units 120 times per game second.
// The encoder presents these same frames at 30 fps for smooth quarter speed.
const fps = 120;

async function stage(module, shot, width, height, rate) {
  const { SeededRNG } = await import('/src/engine/math.ts');
  const rng = new SeededRNG(1947);
  Math.random = () => rng.next();
  const { SIM_DT } = await import('/src/game/config.ts');
  const { cityFrame } = await import('/src/game/sim/cityPresentation.ts');
  const { Camera } = await import('/src/engine/camera.ts');
  const { ComicRenderer } = await import('/src/engine/renderer.ts');
  const { createStageModels } = await import('/src/dev/stageModels.ts');
  const { createGL } = await import('/src/engine/gl.ts');
  const factory = (await import('/tools/reel/' + module + '.mjs?v=' + Date.now()))[shot];
  const { sim, duration, step, camera } = factory();
  const canvas = Object.assign(document.createElement('canvas'), { width, height });
  document.body.replaceChildren(canvas);
  const gl = createGL(canvas);
  const renderer = await ComicRenderer.createAsync(canvas, createStageModels(gl), {
    liveSignageEnabled: true,
  });
  renderer.resize(width, height);
  renderer.ignoreFog = true;
  renderer.initMap(sim.map);

  // Film at fixed frame intervals even when readback takes longer than a display refresh.
  const aspect = width / height;
  const cam = new Camera({ aspect, minHeight: 1, reducedMotion: true });
  const rad = Math.PI / 180;
  let ticks = 0;
  window.drawShot = (i, format) => {
    const t = i / rate;
    const tick = Math.floor(t / SIM_DT + 1e-6);
    while (ticks < tick) {
      step?.(ticks * SIM_DT, SIM_DT);
      sim.step(SIM_DT);
      ticks++;
    }
    const { x, z, y, yaw, pitch, span, fov = 34 } = camera(t);
    cam.focusElevation = y ?? sim.map.getHeightAtWorld(x, z) + 1;
    cam.targetX = x;
    cam.targetZ = z;
    cam.yaw = yaw * rad;
    cam.pitch = pitch * rad;
    cam.fovRad = fov * rad;
    cam.height = (span * Math.sin(cam.pitch)) / (2 * Math.tan(cam.fovRad * 0.5) * aspect);
    cam.updateMatrices();
    if (!Number.isFinite(cam.eye[0] + cam.eye[1] + cam.eye[2])) throw new Error('Invalid shot camera');
    const alpha = Math.max(0, t / SIM_DT - ticks);
    renderer.render(cityFrame(sim, sim, alpha), cam, null, 10 + t, alpha);
    if (gl.isContextLost()) throw new Error('WebGL context lost');
    return format && canvas.toDataURL('image/' + format, 0.94).split(',')[1];
  };
  for (let k = 0; k < 5; k++) window.drawShot(0);
  return Math.round(duration * rate);
}

async function shoot(base, shot, out, preview) {
  const dir = join(out, shot);
  await mkdir(dir, { recursive: true });
  const [width, height] = preview ? [640, 360] : [1920, 1080];
  const tab = await launchChromeCdp(findChromeBinary(), width, height, 'malfuture-reel-');
  try {
    const { cdp } = tab;
    await cdp.send('Page.navigate', { url: base + '/robots.txt' });
    await waitFor(
      cdp,
      "document.contentType==='text/plain' && document.readyState==='complete'",
      10000,
      'local render page',
    );
    const frames = await cdp.eval(
      '(' + stage.toString() + ')(...' + JSON.stringify([scenes[shot], shot, width, height, fps]) + ')',
    );
    if (!(frames > 0)) throw new Error('Missing duration: ' + shot);
    const fileType = preview ? 'jpeg' : 'png';
    const stride = preview ? fps / 2 : 1;
    console.log(shot, frames, 'frames', dir);
    for (let start = 0; start < frames; start += stride) {
      const last = Math.min(start + stride, frames) - 1;
      const payload = await cdp.eval(
        `(()=>{for(let f=${start};f<${last};f++)drawShot(f);return drawShot(${last},'${fileType}')})()`,
      );
      await writeFile(
        join(dir, String(start / stride).padStart(4, '0') + '.' + fileType),
        Buffer.from(payload, 'base64'),
      );
    }
  } finally {
    await tab.cleanup();
  }
}

runToolMain(async () => {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      url: { type: 'string' },
      out: { type: 'string' },
      preview: { type: 'boolean' },
    },
  });
  if (!values.out) throw new Error('Specify an output folder with --out');
  if (values.url && !/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(values.url))
    throw new Error('Local URLs only');
  const server = values.url ? null : await startViteDevServer(await getFreePort());
  try {
    for (const shot of positionals.length ? positionals : Object.keys(scenes)) {
      if (!Object.hasOwn(scenes, shot)) throw new Error('Unknown shot ' + shot);
      await shoot(values.url ?? server.url, shot, values.out, values.preview);
    }
  } finally {
    await cleanupSessionResources(null, server);
  }
});
