/**
 * Dev-only stage for judging art. Lays out one faction's units or buildings on real terrain
 * with the match renderer, so a capture shows what a player would see up close.
 */
import { RTSCamera } from '../engine/camera.js';
import { createGL } from '../engine/gl.js';
import { TILE_SIZE, WORLD_SIZE } from '../engine/math.js';
import { drainMeshEdges } from '../engine/meshEdges.js';
import { ComicRenderer, type RenderCameraLike } from '../engine/renderer.js';
import type { ModelEntryLike, ModelLibraryLike, RenderSimulationLike } from '../engine/render/programsAndBuffers.js';
import { BUILDINGS, FACTION_ORDER, UNITS, isAllowedForFaction } from '../game/config.js';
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
  /** Simulated seconds after an effect is triggered, for staging blasts and gunfire. */
  after?: number;
  effect?: string;
}

const canvas = document.querySelector<HTMLCanvasElement>('#stage')!;
const gl = createGL(canvas);
const models = createStageModels(gl);
const renderer = await ComicRenderer.createAsync(canvas, models as unknown as ModelLibraryLike);
renderer.ignoreFog = true;
drainMeshEdges(gl, Infinity);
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
  const [ox, oz] = options.offset ?? [0, 0];
  camera.jumpTo(Math.min(WORLD_SIZE, center.x + ox * TILE_SIZE), center.z + oz * TILE_SIZE, true);
  camera.updateMatrices();
  renderer._shadowDirty = true;
  if (options.effect) {
    sim.pushEffect({
      type: options.effect,
      x: center.x,
      y: 0.5,
      z: center.z,
      radius: 4,
      life: 1.2,
      maxLife: 1.2,
    } as never);
  }
  const ticks = Math.round((options.after ?? 0) * 20);
  for (let i = 0; i < ticks; i++) sim.step();
  sim.dayNight.timeOfDay = tod;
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

renderer.resize(canvas.width, canvas.height);
const icons = (faction: string) => renderer.bakeFactionIcons(faction);
Object.assign(window, { lineup: stage, sheet, icons });
