import { installCast } from './scenes/stage.js';
import { loadGenesis } from './genesis.js';
import { createViewer } from './viewer.js';
import { createModelLibrary } from '../../assets/models.js';
import { RTSCamera } from '../../engine/camera.js';
import { createGL, uploadMesh, type CpuMeshInput } from '../../engine/gl.js';
import { WORLD_SIZE } from '../../engine/math.js';
import { ComicRenderer, type RenderCameraLike } from '../../engine/renderer.js';
import {
  computeVertexBounds,
  type ModelLibraryLike,
  type RenderSimulationLike,
  type UploadedMeshLike,
} from '../../engine/render/programsAndBuffers.js';
import type { IconEntry } from '../../engine/render/iconBaker.js';
import { SIM_DT } from '../../game/config.js';
import { InputController, type InputCameraLike, type InputSimLike, type InputUiStateLike } from '../../game/input.js';
import { MinimapController, type MinimapCameraLike, type MinimapSimLike } from '../../ui/minimap.js';
import { bindMaps, createPalette, el, updateCounts } from './palette.js';
import { footprint, SandboxWorld } from './world.js';

export async function boot() {
  const canvas = el<HTMLCanvasElement>('field');
  const gl = createGL(canvas);
  const upload = (mesh: CpuMeshInput) => {
    const gpu: UploadedMeshLike = uploadMesh(gl, mesh);
    gpu.bounds = computeVertexBounds(mesh.vertices, 14);
    return gpu;
  };
  const imported = loadGenesis();
  const models = createModelLibrary<UploadedMeshLike, WebGL2RenderingContext>(gl, upload);
  const characters = await imported;
  const cast = installCast(gl, models.features, characters);
  const partCache = new Map<CpuMeshInput, UploadedMeshLike>();
  function sharedPart(mesh: CpuMeshInput) {
    let gpu = partCache.get(mesh);
    if (!gpu) {
      gpu = upload(mesh);
      partCache.set(mesh, gpu);
    }
    return gpu;
  }
  for (const { id, parts } of characters) {
    const rig = Object.fromEntries(
      Object.entries(parts).map(([role, part]) => [role, { ...part, mesh: sharedPart(part.mesh) }])
    );
    models.features[`character:${id}`] = { id, parts: rig, mesh: rig.body.mesh };
  }
  // Treat scenery from the other model groups as static props here. Keep the
  // original groups available to their live simulation renderers.
  models.props = { ...models.ambient, ...models.debris, ...models.expansion, ...models.wave2, ...models.props };
  const renderer = await ComicRenderer.createAsync(canvas, models as unknown as ModelLibraryLike);
  renderer.ignoreFog = true;
  const camera = new RTSCamera({ maxHeight: 1600, far: 3000, yawNudgeMaxDeg: 180 });
  const pitch = camera.pitch;
  const run = el<HTMLButtonElement>('run');
  const step = el<HTMLButtonElement>('step');
  const speed = el<HTMLSelectElement>('speed');
  const fit = el<HTMLButtonElement>('fit');
  const ui: InputUiStateLike = {
    mode: 'normal',
    selectedIds: [],
    orderMarkers: [],
    placement: { type: null, active: false, tx: 0, tz: 0, valid: false },
    marquee: { active: false, x0: null, y0: null, x1: null, y1: null },
  };
  let sim: SandboxWorld;
  let running = false;
  let inStudio = ['#models', '#scene'].includes(location.hash);
  let overview = false;
  let uiHidden = false;

  function play(value: boolean) {
    running = value;
    run.classList.toggle('running', value);
    run.textContent = value ? 'Ⅱ Pause' : '▶ Run';
    step.disabled = value;
  }
  run.onclick = () => play(!running);
  step.onclick = () => sim.step();
  const inputSim = () => sim as unknown as InputSimLike;
  const input = new InputController(canvas, {
    camera: camera as unknown as InputCameraLike,
    getSim: inputSim,
    isModalOpen: () => inStudio,
    uiState: ui,
    nativeRtsControls: false,
    edgeScrollEnabled: false,
    onTogglePause: () => play(!running),
  });

  function view(x: number, z: number, full = false) {
    overview = full;
    camera.pitch = full ? Math.PI * 0.499 : pitch;
    camera.goalYaw = camera.yaw = full ? 0 : camera.defaultYaw;
    camera.goalHeight = camera.height = full
      ? Math.min(camera.maxHeight, (WORLD_SIZE * 0.6) / Math.tan(camera.fovRad / 2) / Math.min(1, camera.aspect))
      : 56;
    camera.jumpTo(x, z, true);
    camera.updateMatrices();
    el('minimap-canvas').hidden = full;
    fit.textContent = full ? 'Close view' : 'Full map';
  }
  fit.onclick = () => (overview ? view(camera.targetX, camera.targetZ) : view(WORLD_SIZE / 2, WORLD_SIZE / 2, true));
  const minimap = new MinimapController(el<HTMLCanvasElement>('minimap-canvas'), {
    onPanCamera: (x, z) => camera.jumpTo(x, z, true),
  });
  const resize = () => {
    const { clientWidth: w, clientHeight: h } = canvas;
    // Give fine ink and facial details two samples per axis at desktop sizes.
    const ratio =
      location.hash === '#scene'
        ? Math.min(1.5, Math.sqrt(1800000 / Math.max(1, w * h)))
        : inStudio
          ? Math.min(2, Math.sqrt(5_000_000 / Math.max(1, w * h)))
          : Math.min(1.5, devicePixelRatio);
    renderer.resize(Math.round(w * ratio), Math.round(h * ratio));
    camera.setAspect(w, h);
    if (overview) view(WORLD_SIZE / 2, WORLD_SIZE / 2, true);
  };
  new ResizeObserver(resize).observe(canvas);
  resize();
  const props = Object.keys(models.props);
  let thumbnails: Record<string, string> | undefined;
  function propIcons() {
    if (thumbnails) return thumbnails;
    const entries: IconEntry[] = [];
    for (const id of props) {
      const model = renderer.modelLibrary?.props?.[id];
      if (model && Array.isArray(model.parts))
        entries.push({ id, isBuilding: false, model: { parts: model.parts, bounds: model.bounds } });
    }
    // Limit the height of each six-column atlas, even on smaller GPUs.
    thumbnails = {};
    for (let i = 0; i < entries.length; i += 96) {
      Object.assign(thumbnails, renderer.bakeModelIcons('ironbloom', entries.slice(i, i + 96)));
    }
    return thumbnails;
  }
  const palette = createPalette(
    props,
    (faction, kind) => (kind === 'prop' ? propIcons() : renderer.bakeFactionIcons(faction)),
    (team) => {
      sim?.control(team);
      ui.selectedIds = [];
      ui.mode = 'normal';
    }
  );
  bindMaps((id, seed, options) => {
    const world = new SandboxWorld(id, seed, options);
    world.control(palette.team);
    renderer.initMap(world.map);
    sim = world;
    minimap.invalidateTerrain();
    input.resetInputState();
    ui.selectedIds = [];
    ui.orderMarkers.length = 0;
    ui.mode = 'normal';
    ui.selectedMapObject = null;
    const pad = sim.map.spawns[0];
    const start = sim.map.tileToWorld(pad.tx, pad.tz);
    view(start.x, start.z);
    play(false);
    palette.report(true);
  });

  function setUiHidden(hidden: boolean) {
    uiHidden = hidden;
    document.body.classList.toggle('ui-hidden', hidden);
    if (hidden) {
      input.resetInputState();
      canvas.focus({ preventScroll: true });
    }
  }

  const mapSignage = renderer.liveSignageEnabled;
  const viewer = createViewer(renderer, characters, propIcons, cast(renderer), (active) => {
    if (uiHidden) setUiHidden(false);
    inStudio = active;
    renderer.setLiveSignageEnabled(!active && mapSignage);
    resize();
    input.resetInputState();
    el('marquee').hidden = true;
    if (active) play(false);
  });
  window.addEventListener(
    'keydown',
    (e) => {
      const toggle = (e.code === 'Backslash' || e.key === '\\') && !e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey;
      if (toggle || (uiHidden && e.key === 'Escape')) {
        if (
          e.isComposing ||
          (e.target instanceof HTMLElement && e.target.matches('input, textarea, [contenteditable]'))
        )
          return;
        e.preventDefault();
        e.stopImmediatePropagation();
        if (!e.repeat) setUiHidden(!uiHidden);
        return;
      }
      if (!inStudio && e.key === 'Escape' && palette.tool) {
        palette.command();
        e.stopImmediatePropagation();
      }
    },
    true
  );
  canvas.addEventListener(
    'pointerdown',
    (e) => {
      const tool = palette.tool;
      if (inStudio || !tool || e.button === 1) return;
      e.stopImmediatePropagation();
      if (uiHidden) return;
      canvas.focus();
      if (e.button === 2) {
        palette.command();
        return;
      }
      const { clientX: x, clientY: y } = e;
      const hit = input.screenToWorld(x, y);
      if (!hit) return;
      let changed;
      if (tool === 'erase') {
        const target = input._pickUnitAtScreen(inputSim(), x, y) ?? input._pickBuildingAtScreen(inputSim(), x, y);
        changed = sim.erase(hit.wx, hit.wz, target?.id);
      } else {
        changed = sim.stamp(tool, hit.wx, hit.wz, palette.yaw);
        if (changed && tool.kind === 'prop') {
          // Neighborhood composition can return either the map array or a separate view.
          if (renderer.staticProps !== sim.map.props) renderer.staticProps.push(sim.map.props!.at(-1)!);
          renderer._rebuildPropBatches();
        }
      }
      renderer._shadowDirty = true;
      palette.report(changed);
    },
    true
  );
  const marquee = el('marquee');
  let then = performance.now();
  function frame(now: number) {
    const dt = Math.min((now - then) / 1000, 0.15);
    then = now;
    if (inStudio) {
      viewer.frame(dt);
      requestAnimationFrame(frame);
      return;
    }
    input.update(dt);
    camera.update(dt);
    if (running) sim.update(dt * parseFloat(speed.value));
    sim.drainAudioEvents();
    ui.orderMarkers.length = 0;
    const tool = palette.tool;
    const hover =
      !uiHidden && input.pointerInside ? input.screenToWorld(input.pointerClientX, input.pointerClientY) : null;
    const brush = tool && tool !== 'erase' ? tool : null;
    const box = brush && hover ? footprint(brush, hover.wx, hover.wz) : null;
    const m = ui.marquee;
    marquee.hidden = !m.active;
    if (m.active && m.x0 != null && m.x1 != null && m.y0 != null && m.y1 != null) {
      Object.assign(marquee.style, {
        left: Math.min(m.x0, m.x1) + 'px',
        top: Math.min(m.y0, m.y1) + 'px',
        width: Math.abs(m.x1 - m.x0) + 'px',
        height: Math.abs(m.y1 - m.y0) + 'px',
      });
    }
    renderer.render(
      sim as unknown as RenderSimulationLike,
      camera as unknown as RenderCameraLike,
      {
        selectedIds: uiHidden ? null : new Set(ui.selectedIds),
        paused: !running,
        hoverWorld: hover,
        placement: brush && box ? { ...box, type: brush.type, valid: sim.canStamp(brush, box) } : null,
      },
      now / 1000,
      running ? sim.accumulator / SIM_DT : 1
    );
    if (!overview && !uiHidden)
      minimap.render(sim as unknown as MinimapSimLike, camera as unknown as MinimapCameraLike, sim.time, {
        ignoreFog: true,
      });
    updateCounts(sim);
    const time = sim.time.toFixed(2) + 's';
    if (el('time').textContent !== time) el('time').textContent = time;
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}
