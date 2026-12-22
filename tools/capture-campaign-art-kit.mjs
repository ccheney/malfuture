#!/usr/bin/env node
/**
 * Repeatable headless Chrome CDP renderer for the Vesper Campaign Art Kit (#326).
 *
 * Captures:
 *   - 6 readability plates (low/mid/high camera heights x day/rain weather)
 *     showing a district, two crossing ground units, a working delivery spot,
 *     and a readable landmark prop at docs/art-references/campaign/readability/
 *   - 1 untouched live skirmish orbital horizon baseline at
 *     docs/art-references/campaign/horizons/skirmish-baseline.png
 *
 * Usage:
 *   node tools/capture-campaign-art-kit.mjs
 *   node tools/capture-campaign-art-kit.mjs --width 1280 --height 720
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import {
  ROOT,
  cleanupSessionResources,
  findChromeBinary,
  getFreePort,
  launchChromeCdp,
  parseCliArgs,
  runToolMain,
  startViteDevServer,
  waitFor,
} from './cdp-browser.mjs';

const DEFAULT_OUT = path.resolve(ROOT, 'docs/art-references/campaign');

function parseScriptArgs(argv) {
  return parseCliArgs(
    argv,
    {
      out: DEFAULT_OUT,
      width: 1280,
      height: 720,
      url: null,
      chrome: null,
      help: false,
    },
    (arg, next, opts) => {
      if (arg === '--out' || arg === '-o') opts.out = path.resolve(next());
      else if (arg === '--width') opts.width = Math.max(960, Number(next()) || 1280);
      else if (arg === '--height') opts.height = Math.max(540, Number(next()) || 720);
      else return false;
      return true;
    }
  );
}

/** Mounted inside the headless page: builds one deterministic street diorama and captures shots. */
const SETUP_SCENE_EXPR = `(async ({ width, height }) => {
  const { SeededRNG, TILE_SIZE } = await import('/src/engine/math.ts');
  const rng = new SeededRNG(32601);
  Math.random = () => rng.next();

  const { SandboxWorld } = await import('/src/dev/sandbox/world.ts');
  const { Simulation } = await import('/src/game/simulation.ts');
  const { ComicRenderer } = await import('/src/engine/renderer.ts');
  const { Camera } = await import('/src/engine/camera.ts');
  const { createGL, uploadMesh } = await import('/src/engine/gl.ts');
  const { computeVertexBounds } = await import('/src/engine/render/programsAndBuffers.ts');
  const { createModelLibrary } = await import('/src/assets/models.ts');
  const { CAMPAIGN_CAMERA_HEIGHTS, READABILITY_PLATES } = await import('/src/assets/campaign/inventory.ts');

  document.documentElement.style.margin = '0';
  document.documentElement.style.padding = '0';
  document.body.style.margin = '0';
  document.body.style.padding = '0';
  document.body.style.overflow = 'hidden';
  document.body.style.background = '#111318';

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  canvas.style.display = 'block';
  canvas.style.width = width + 'px';
  canvas.style.height = height + 'px';
  document.body.replaceChildren(canvas);

  const gl = createGL(canvas);
  const models = createModelLibrary(gl, (ctx, mesh) => {
    const uploaded = uploadMesh(ctx, mesh);
    uploaded.bounds = computeVertexBounds(mesh.vertices, 14);
    return uploaded;
  });
  const renderer = await ComicRenderer.createAsync(canvas, models, { liveSignageEnabled: true });

  // Stage interior district intersection on quadrant_megaplex well away from map edges.
  const sim = new SandboxWorld('quadrant_megaplex', 1337);
  const cx = 200;
  const cz = 256;

  // Clear tall foreground clutter inside our staged intersection & SW camera sightline.
  for (const p of sim.map.props || []) {
    if (p.x > cx - 28 && p.x < cx + 26 && p.z > cz - 20 && p.z < cz + 32) {
      p.state = 'destroyed';
      p.scale = 0;
      p.blocksPath = false;
    }
  }
  sim.propsVersion++;

  // Place working delivery spot: Ironbloom refinery + active harvester at its south unload bay + lighted apron.
  const refTx = Math.round((cx + 2) / TILE_SIZE);
  const refTz = Math.round((cz - 9) / TILE_SIZE);
  sim.placeBuilding(0, 'refinery', refTx, refTz, {
    free: true,
    instant: true,
    ignoreInfluence: true,
    yardTier: 3,
  });
  sim.placeBuilding(0, 'power', refTx + 5, refTz, {
    free: true,
    instant: true,
    ignoreInfluence: true,
    yardTier: 3,
  });

  const addProp = (type, dx, dz, yaw = 0, scale = 1, colorStyle = 1) => {
    const x = cx + dx;
    const z = cz + dz;
    const prop = {
      id: Number.MAX_SAFE_INTEGER - (sim.map.props?.length || 0) - 10,
      type,
      x,
      z,
      y: sim.map.getHeightAtWorld(x, z),
      yaw,
      scale,
      colorStyle,
    };
    sim.map.props.push(prop);
    sim._registerMapProps([prop]);
  };

  // District framing along NW & NE sides (keeping SW foreground open for 48 deg pitch).
  addProp('worksBellowsHall', -13, -10, 0, 1.0, 1);
  addProp('neonCapsuleHotel', -6, -13, 0, 1.0, 4);
  addProp('ramenArcade', 15, -10, -Math.PI * 0.5, 1.0, 0);
  addProp('alleyWashCourt', -14, -2, Math.PI * 0.5, 1.0, 8);
  addProp('worksLadleYard', 15, -1, -Math.PI * 0.5, 1.0, 1);

  // Working delivery bay markers & cargo directly south of the refinery apron.
  addProp('supplyHelipad', 6.2, -1.0, 0, 1.05, 7);
  addProp('hologramProjectorPad', 3.0, 0.2, 0, 1.15, 4);
  addProp('cyberCrateCluster', 9.2, 0.6, 0.35, 1.0, 1);
  addProp('palletStack', 9.8, -2.8, 0.2, 1.0, 1);
  addProp('streetLamp', 1.0, -1.8, 0.4, 1.0, 1);
  addProp('streetLamp', 9.8, 3.0, -2.4, 1.0, 1);

  // Readable landmark prop cluster on the west corner opposite the delivery bay.
  addProp('alleySoupKitchen', -6.8, 3.0, 0.6, 1.1, 1);
  addProp('marketStall', -3.6, 5.8, 0.25, 1.1, 6);
  addProp('vendingKioskRow', -9.4, 5.8, 0.4, 1.0, 0);
  addProp('crosswalkSignalArch', 2.8, 6.2, 0.78, 1.0, 4);
  addProp('streetLamp', -3.4, 2.2, -0.7, 1.0, 1);

  // Two crossing ground units (allied so they stay posed mid-crossing) + docked delivery harvester.
  sim.teams[1].allianceTeam = sim.teams[0].allianceTeam;
  const uIronbloom = sim.spawnUnit(0, 'tank', cx - 2.2, cz + 1.4, 0.32);
  const uGlassbone = sim.spawnUnit(1, 'tank', cx + 1.6, cz + 3.2, -1.18);
  const uHarvester = sim.spawnUnit(0, 'harvester', cx + 6.2, cz - 1.0, -0.35);
  if (uHarvester) {
    uHarvester.cargo = 450;
    uHarvester.state = 'unloading';
  }
  if (uIronbloom) uIronbloom.vx = 0.6;
  if (uGlassbone) uGlassbone.vz = -0.8;

  // Add a live field alloy pallet cache on the delivery pad so the working beacon pulses cleanly.
  if (Array.isArray(sim.caches?.caches)) {
    const px = cx + 3.0;
    const pz = cz + 0.2;
    sim.caches.caches.push({
      id: 9901,
      kind: 'alloy_pallet',
      x: px,
      y: sim.map.getHeightAtWorld(px, pz),
      z: pz,
      isDropPod: false,
      dropAnim: 0,
      armed: false,
      fuseTimer: 0,
      collected: false,
      phase: 0.4,
    });
  }

  renderer.initMap(sim.map);
  renderer.ignoreFog = true;

  const heightById = Object.fromEntries(CAMPAIGN_CAMERA_HEIGHTS.map((h) => [h.id, h]));
  let renderTime = 14.2;

  window.__CAMPAIGN_KIT_HARNESS__ = {
    plates: READABILITY_PLATES,
    renderPlate(plate) {
      const preset = heightById[plate.heightBand];
      renderer.perfRelief.ambientTrafficScale = 0;
      sim.dayNight.enabled = true;
      sim.dayNight.forceNight = false;
      sim.setTimeOfDay(plate.timeOfDay);
      sim.setWeatherEnabled(plate.weather === 'rain');
      sim.setWeather(plate.weatherType, { instant: true });
      sim.weather.precipIntensity = plate.precipIntensity;
      sim.weather.wetness = plate.wetness;
      sim.weather.windX = 3.2;
      sim.weather.windZ = 1.9;

      const cam = new Camera({
        targetX: cx + 0.6,
        targetZ: cz + 0.2,
        height: preset.height,
        pitchDeg: preset.pitchDeg,
        yawDeg: preset.yawDeg,
        fovDeg: preset.fovDeg,
        aspect: width / height,
      });
      cam.update(0.1);

      renderer._shadowDirty = true;
      for (let i = 0; i < 4; i++) {
        renderTime += 0.12;
        sim.time = renderTime;
        renderer.render(sim, cam, null, renderTime, 1);
      }
      return {
        plateId: plate.id,
        height: preset.height,
        weather: plate.weather,
        units: sim.units.length,
        buildings: sim.buildings.length,
      };
    },
    renderSkirmishBaseline() {
      renderer.perfRelief.ambientTrafficScale = 1;
      const skSim = new Simulation({ mapId: 'quadrant_megaplex', seed: 1337, enableAI: false, weatherEnabled: false });
      skSim.dayNight.enabled = true;
      skSim.setTimeOfDay(0.84);
      renderer.initMap(skSim.map);
      renderer.ignoreFog = true;
      const cam = new Camera({
        targetX: 30,
        targetZ: 352,
        height: 98,
        pitchDeg: 48,
        yawDeg: 45,
        fovDeg: 34,
        aspect: width / height,
      });
      cam.update(0.1);
      renderer._shadowDirty = true;
      for (let i = 0; i < 4; i++) {
        skSim.time = 100 + i * 0.1;
        renderer.render(skSim, cam, null, skSim.time, 1);
      }
      return { map: 'quadrant_megaplex', height: 98, mode: 'fractured-skirmish-baseline' };
    },
  };
  return { ready: true, plateCount: READABILITY_PLATES.length, units: [uIronbloom?.id, uGlassbone?.id, uHarvester?.id] };
})`;

async function capturePng(cdp, outPath) {
  await fs.mkdir(path.dirname(outPath), { recursive: true });
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' });
  const buf = Buffer.from(data, 'base64');
  await fs.writeFile(outPath, buf);
  return buf.length;
}

async function main() {
  const opts = parseScriptArgs(process.argv.slice(2));
  if (opts.help) {
    console.log(`Usage: node tools/capture-campaign-art-kit.mjs [--out <dir>] [--width 1280] [--height 720] [--url <baseUrl>] [--chrome <path>]`);
    return;
  }

  const chromePath = findChromeBinary(opts.chrome);
  if (!chromePath) throw new Error('Chrome or Chromium binary not found. Pass --chrome or set CHROME_BIN.');

  let viteServer = null;
  let chromeSession = null;

  try {
    let baseUrl = opts.url;
    if (!baseUrl) {
      viteServer = await startViteDevServer(await getFreePort());
      baseUrl = viteServer.url;
    }

    chromeSession = await launchChromeCdp(chromePath, opts.width, opts.height, 'malfuture-campaign-art-kit-');
    const { cdp } = chromeSession;

    await cdp.send('Page.navigate', { url: `${baseUrl}/robots.txt` });
    await waitFor(cdp, `location.pathname === '/robots.txt' && document.readyState === 'complete'`, 30000, 'local harness page');

    const init = await cdp.eval(`${SETUP_SCENE_EXPR}(${JSON.stringify({ width: opts.width, height: opts.height })})`);
    console.log('Initialized campaign readability scene:', JSON.stringify(init));

    const plates = await cdp.eval(`window.__CAMPAIGN_KIT_HARNESS__.plates`);
    for (const plate of plates) {
      const info = await cdp.eval(`window.__CAMPAIGN_KIT_HARNESS__.renderPlate(${JSON.stringify(plate)})`);
      const outPath = path.resolve(opts.out, 'readability', `${plate.id}.png`);
      const bytes = await capturePng(cdp, outPath);
      console.log(`Captured ${plate.id} -> ${path.relative(ROOT, outPath)} (${(bytes / 1024).toFixed(0)} KB)`, JSON.stringify(info));
    }

    const baseInfo = await cdp.eval(`window.__CAMPAIGN_KIT_HARNESS__.renderSkirmishBaseline()`);
    const basePath = path.resolve(opts.out, 'horizons', 'skirmish-baseline.png');
    const baseBytes = await capturePng(cdp, basePath);
    console.log(`Captured skirmish-baseline -> ${path.relative(ROOT, basePath)} (${(baseBytes / 1024).toFixed(0)} KB)`, JSON.stringify(baseInfo));
  } finally {
    await cleanupSessionResources(chromeSession, viteServer);
  }
}

runToolMain(main);
