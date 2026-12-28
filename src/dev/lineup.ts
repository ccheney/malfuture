/**
 * Dev-only stage for judging art. Lays out one faction's units or buildings on real terrain
 * with the match renderer, so a capture shows what a player would see up close.
 */
import { CAMERA_DEFAULTS, RTSCamera } from '../engine/camera.js';
import { createGL } from '../engine/gl.js';
import { TILE_SIZE, WORLD_SIZE } from '../engine/math.js';
import { setImpactFrameReducedMotion } from '../engine/render/postProcess.js';
import { ComicRenderer, type RenderCameraLike } from '../engine/renderer.js';
import type { ModelEntryLike, ModelLibraryLike, RenderSimulationLike } from '../engine/render/programsAndBuffers.js';
import { BUILDINGS, FACTION_ORDER, SIM_DT, UNITS, isAllowedForFaction } from '../game/config.js';
import { resetStructureDebris } from '../engine/render/structuralDebris.js';
import { BLAST_TIMES, EFFECT_SCENES, type EffectStage } from './effectScenes.js';
import { createModelStudio, prepareModel } from './modelStudio.js';
import { SandboxWorld } from './sandbox/world.js';
import { createStageModels } from './stageModels.js';

export interface LineupOptions {
  faction?: string;
  kind?: 'units' | 'buildings';
  types?: string[];
  map?: string;
  tod?: number;
  /** Camera height. The match default is far higher than a close-up. */
  height?: number;
  spacing?: number;
  columns?: number;
  yaw?: number;
  offset?: [number, number];
}

const canvas = document.querySelector<HTMLCanvasElement>('#stage')!;
const gl = createGL(canvas);
const models = createStageModels(gl);
const renderer = await ComicRenderer.createAsync(canvas, models as unknown as ModelLibraryLike);
renderer.ignoreFog = true;
const camera = new RTSCamera({ minHeight: 4, maxHeight: 400, yawNudgeMaxDeg: 180 });

function factionTypes(faction: string, kind: 'units' | 'buildings') {
  const catalog = kind === 'units' ? UNITS : BUILDINGS;
  return Object.keys(catalog).filter((id) => isAllowedForFaction(catalog[id], faction));
}

function stage(options: LineupOptions) {
  const { faction = 'ironbloom', kind = 'units', map = 'rustbasin', tod = 0.35 } = options;
  const sim = new SandboxWorld(map);
  const team = FACTION_ORDER.indexOf(faction as (typeof FACTION_ORDER)[number]);
  sim.control(Math.max(0, team));
  const types = options.types ?? factionTypes(faction, kind);
  const pad = sim.map.spawns[0];
  const center = sim.map.tileToWorld(pad.tx, pad.tz);
  const columns = options.columns ?? Math.ceil(Math.sqrt(types.length * 1.6));
  const spacing = options.spacing ?? (kind === 'units' ? 5 : 11);
  const rows = Math.ceil(types.length / columns);
  const missing: string[] = [];
  types.forEach((type, i) => {
    // Rows run along the screen: the match camera looks down the 45 degree diagonal.
    const across = ((i % columns) - (columns - 1) / 2) * spacing;
    const down = (Math.floor(i / columns) - (rows - 1) / 2) * spacing;
    const x = center.x + (across + down) * Math.SQRT1_2;
    const z = center.z + (-across + down) * Math.SQRT1_2;
    const placed = sim.stamp({ kind: kind === 'units' ? 'unit' : 'building', type }, x, z, options.yaw ?? 0.35);
    if (!placed) missing.push(type);
  });
  renderer.initMap(sim.map);
  sim.dayNight.enabled = true;
  sim.dayNight.timeOfDay = tod;
  camera.setAspect(canvas.width, canvas.height);
  camera.goalYaw = camera.yaw = camera.defaultYaw;
  camera.goalHeight = camera.height = options.height ?? 30;
  camera.focusElevation = 0;
  const [ox, oz] = options.offset ?? [0, 0];
  camera.jumpTo(Math.min(WORLD_SIZE, center.x + ox * TILE_SIZE), center.z + oz * TILE_SIZE, true);
  camera.updateMatrices();
  renderer._shadowDirty = true;
  let time = 10;
  for (let i = 0; i < 4; i++) {
    renderer.render(
      sim as unknown as RenderSimulationLike,
      camera as unknown as RenderCameraLike,
      { selectedIds: new Set<number>(), paused: true },
      (time += 1 / 60),
      1
    );
  }
  gl.finish();
  return { types, missing };
}

export interface SheetOptions {
  faction?: string;
  kind?: 'units' | 'buildings' | 'props';
  types?: string[];
  columns?: number;
  yaw?: number;
  pitch?: number;
}

const library = models as unknown as Record<'props' | 'scenery', Record<string, ModelEntryLike> | undefined>;
const scenery: Record<string, ModelEntryLike> = { ...library.scenery, ...library.props };
const studio = createModelStudio(renderer);
const paper = new Float32Array([0.5, 0.53, 0.55]);

/** Contact sheet: every model fills its own cell, so size differences do not hide detail. */
function sheet(options: SheetOptions) {
  const { faction = 'ironbloom', kind = 'units', yaw = 0.72, pitch = 0.62 } = options;
  const types = options.types ?? (kind === 'props' ? Object.keys(scenery) : factionTypes(faction, kind));
  const columns = options.columns ?? 5;
  const rows = Math.ceil(types.length / columns);
  const { width, height } = canvas;
  const page = document.createElement('canvas');
  page.width = width * 2;
  const cw = page.width / columns;
  const ch = (cw * height) / width;
  page.height = Math.round(ch * rows);
  const ink = page.getContext('2d')!;
  ink.font = '600 22px sans-serif';
  const missing: string[] = [];
  const triangles: Record<string, number> = {};
  types.forEach((type, i) => {
    const model =
      kind === 'units'
        ? renderer._getUnitModel(type, faction)
        : kind === 'buildings'
          ? renderer._getBuildingModel(type, faction)
          : scenery[type];
    if (!model || !Array.isArray(model.parts)) {
      missing.push(type);
      return;
    }
    const pose = prepareModel(renderer, model, type, faction, kind);
    triangles[type] = pose.triangles;
    studio(pose, { yaw, pitch, zoom: 1.75, panX: 0, panY: 0, paper, light: -0.55, ink: true });
    const x = (i % columns) * cw;
    const y = Math.floor(i / columns) * ch;
    ink.drawImage(canvas, x, y, cw, ch);
    ink.fillStyle = '#111';
    ink.fillText(type, x + 10, y + 28);
  });
  return { types, missing, triangles, url: page.toDataURL('image/png') };
}

export interface FilmstripOptions {
  /** A scene from `effectScenes.ts`. */
  scene: string;
  map?: string;
  faction?: string;
  tods?: number[];
  times?: number[];
  /** `close` frames the effect. `match` uses the default match zoom at one canvas pixel per page pixel. */
  views?: Array<'close' | 'match'>;
  /** Size of one frame on the page, and how many stand side by side. */
  cell?: { width: number; height: number; columns: number };
  reducedMotion?: boolean;
}

const CELL = { width: 500, height: 334, columns: 3 };

/**
 * Contact sheet of one combat scene over time. The simulation runs at its own tick and frames are drawn
 * at 60 Hz with interpolation, exactly like a match. Extra views are drawn paused, so they cost no time.
 */
function filmstrip(options: FilmstripOptions) {
  const { scene: name, map = 'rustbasin', faction = 'ironbloom', views = ['close', 'match'] } = options;
  const scene = EFFECT_SCENES[name];
  if (!scene) throw new Error(`Unknown effect scene ${name}. Choose from ${Object.keys(EFFECT_SCENES).join(', ')}`);
  const times = options.times ?? scene.times ?? BLAST_TIMES;
  const tods = options.tods ?? [0.35, 0.95];
  const sim = new SandboxWorld(map);
  const team = Math.max(0, FACTION_ORDER.indexOf(faction as (typeof FACTION_ORDER)[number]));
  sim.control(team);
  const pad = sim.map.spawns[0];
  const center = scene.place?.(sim) ?? sim.map.tileToWorld(pad.tx, pad.tz);
  const sin = Math.sin(camera.defaultYaw);
  const cos = Math.cos(camera.defaultYaw);
  const at = (across: number, down: number) => {
    const x = center.x + across * cos - down * sin;
    const z = center.z + across * sin + down * cos;
    return { x, y: sim.map.getHeightAtWorld(x, z), z };
  };
  const actors: EffectStage = {
    sim,
    at,
    team,
    enemy: (team + 1) % FACTION_ORDER.length,
    unit(side, type, across, down, facing = 0.35) {
      const { x, z } = at(across, down);
      const unit = sim.spawnUnit(side, type, x, z, facing);
      if (!unit) throw new Error(`Could not place ${type}`);
      unit.cooldown = 99;
      return unit;
    },
    building(side, type, across, down) {
      const { x, z } = at(across, down);
      sim.control(side);
      const placed = sim.stamp({ kind: 'building', type }, x, z) && sim.buildings.at(-1);
      sim.control(team);
      if (!placed) throw new Error(`Could not place ${type}`);
      placed.cooldown = 99;
      return placed;
    },
    fire(from, to) {
      from.turretYaw = Math.atan2(to.x - from.x, to.z - from.z);
      if (!from.weapon) throw new Error(`${from.type} has no weapon`);
      sim._fireWeapon(from, from.weapon, to);
      from.cooldown = 99;
    },
  };
  const trigger = scene.setup(actors);
  renderer.initMap(sim.map);
  renderer._particles.length = 0;
  renderer._particleRng = 0x5eed;
  renderer._seenFxIds.clear();
  resetStructureDebris(renderer);
  if (renderer.wave2Renderer) {
    renderer.wave2Renderer._tracks.length = 0;
    renderer.wave2Renderer._particles.length = 0;
  }
  setImpactFrameReducedMotion(renderer, Boolean(options.reducedMotion));
  sim.dayNight.enabled = true;
  camera.setAspect(canvas.width, canvas.height);
  camera.goalYaw = camera.yaw = camera.defaultYaw;
  camera.focusElevation = at(0, 0).y;
  const draw = (tod: number, height: number, time: number, alpha: number, paused: boolean) => {
    sim.dayNight.timeOfDay = tod;
    camera.goalHeight = camera.height = height;
    const { x, z } = scene.follow?.(sim) ?? center;
    camera.jumpTo(x, z, true);
    camera.updateMatrices();
    renderer._shadowDirty = true;
    renderer.render(
      sim as unknown as RenderSimulationLike,
      camera as unknown as RenderCameraLike,
      { selectedIds: new Set<number>(), paused },
      time,
      alpha
    );
  };
  // World units across the canvas scale with height, so the close view keeps the span a scene asks for.
  const unitsAcross = 2 * Math.tan(camera.fovRad / 2) * camera.aspect * Math.hypot(1, 1 / Math.tan(camera.pitch));
  const closeHeight = Math.max(9, scene.span / (unitsAcross * 0.62));

  const { width, height, columns } = options.cell ?? CELL;
  const block = Math.ceil(times.length / columns);
  const page = document.createElement('canvas');
  page.width = columns * width;
  page.height = views.length * block * height;
  const sheets = tods.map(() => {
    const copy = document.createElement('canvas');
    copy.width = page.width;
    copy.height = page.height;
    const ink = copy.getContext('2d')!;
    ink.font = '600 20px sans-serif';
    return { copy, ink };
  });
  let time = 10;
  // Settle interpolated models and light before the trigger.
  for (let i = 0; i < 6; i++) sim.step(SIM_DT);
  for (let i = 0; i < 12; i++) draw(tods[0], closeHeight, (time += 1 / 60), 1, false);
  trigger();
  const quads: number[] = [];
  const last = Math.max(...times);
  for (let frame = 0, next = 0; next < times.length && frame <= last * 60 + 1; frame++) {
    if (frame > 0 && frame % 3 === 0) sim.step(SIM_DT);
    const alpha = (frame % 3) / 3;
    draw(tods[0], closeHeight, (time += 1 / 60), alpha, false);
    if ((frame + 0.5) / 60 < times[next]) continue;
    tods.forEach((tod, t) => {
      views.forEach((view, v) => {
        draw(tod, view === 'close' ? closeHeight : CAMERA_DEFAULTS.defaultHeight, time, alpha, true);
        if (t === 0 && view === 'match') quads.push(renderer._fxBuf.count);
        const share = view === 'close' ? 0.62 : width / canvas.width;
        const sw = canvas.width * share;
        const sh = (sw * height) / width;
        const x = (next % columns) * width;
        const y = (v * block + Math.floor(next / columns)) * height;
        const { ink } = sheets[t];
        const lift = canvas.height * (view === 'close' ? 0.05 : 0.02);
        ink.drawImage(canvas, (canvas.width - sw) / 2, (canvas.height - sh) / 2 - lift, sw, sh, x, y, width, height);
        ink.fillStyle = '#000';
        ink.fillRect(x, y, 150, 26);
        ink.fillStyle = '#fff';
        ink.fillText(`${times[next]}s ${view}`, x + 6, y + 20);
      });
    });
    next++;
  }
  return { quads, urls: Object.fromEntries(tods.map((tod, t) => [tod, sheets[t].copy.toDataURL('image/png')])) };
}

renderer.resize(canvas.width, canvas.height);
const icons = (faction: string) => renderer.bakeFactionIcons(faction);
Object.assign(window, { lineup: stage, sheet, icons, filmstrip, effectScenes: Object.keys(EFFECT_SCENES) });
