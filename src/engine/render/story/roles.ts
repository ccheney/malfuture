import type { ModelMap } from '../../../assets/models.js';
import type {
  RenderSimulationLike,
  ModelPartLike,
  ModelLibraryLike,
  ModelEntryLike,
  RenderEntityData,
  FactionColorSet,
} from '../programsAndBuffers.js';
import { getFactionColors } from '../programsAndBuffers.js';
import { uploadMesh, destroyMesh, type GpuMesh } from '../../gl.js';
import type { StoryObject } from './compose.js';
import type { CampaignCommandId } from '../../../game/campaign/types.js';

const rad = Math.PI / 180;
type Library = Pick<
  ModelLibraryLike,
  | 'props'
  | 'scenery'
  | 'crystals'
  | 'ambient'
  | 'features'
  | 'debris'
  | 'units'
  | 'buildings'
  | 'wave2'
  | 'unitsByFaction'
  | 'buildingsByFaction'
> & { expansion?: unknown };

// Resolve shared vehicles, architecture, spacecraft and Legend rigs from
// the exact library used in a match. Namespaced items have explicit paint.
export function existingModel(lib: Library, name: string): ModelEntryLike | null | undefined {
  const [kind, command, type, role] = name.split(':');
  if (role) {
    const model = existingModel(lib, [kind, command, type].join(':'));
    const part = Array.isArray(model?.parts) ? model.parts.find((p) => p.role === role) : model?.parts?.[role];
    if (!part) return null;
    // A posed close-up uses the very same mesh and vertices as the field
    // rig. The scene supplies its world matrix, including the joint pivot.
    return { parts: [{ ...(part.mesh ?? part), role: 'body', pivot: [0, 0, 0], parent: null }] };
  }
  if (kind === 'legend') return lib.features?.['legend_' + command + '_' + (type ?? 'first') + '_0'];
  if (kind === 'building') return lib.buildingsByFaction?.[command]?.[type];
  if (kind === 'unit') return lib.unitsByFaction?.[command]?.[type];
  const crystal = lib.crystals?.[name];
  const expansion = lib.expansion as Record<string, ModelEntryLike> | undefined;
  return (
    lib.props?.[name] ??
    lib.scenery?.[name] ??
    lib.ambient?.[name] ??
    expansion?.[name] ??
    (Array.isArray(crystal) ? crystal[0] : crystal) ??
    lib.features?.[name] ??
    lib.wave2?.[name] ??
    lib.debris?.[name] ??
    lib.units?.[name] ??
    lib.buildings?.[name]
  );
}

type Rig = { parts: ModelPartLike[] };
export interface StoryActor extends RenderEntityData {
  model: Rig;
  colorSet: FactionColorSet;
  type: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  roll: number;
  sx: number;
  sy: number;
  sz: number;
  glow: number;
  mobile: boolean;
}

// Only renderer-owned scene instances can ever have a cast. These items
// never enter a world snapshot, the command stream, AI, fog or hit tests.
const casts = new WeakMap<RenderSimulationLike, StoryActor[]>();
export function storyCast(sim: RenderSimulationLike): readonly StoryActor[] | undefined {
  return casts.get(sim);
}

export class StoryCompany {
  private readonly geometry = new Map<string, Rig>();
  private readonly buffers: GpuMesh[] = [];
  private readonly paints = new Map<string, FactionColorSet>();
  private readonly pool: StoryActor[] = [];
  private readonly visible: StoryActor[] = [];
  private readonly gl: WebGL2RenderingContext;
  private readonly library: Library;
  private readonly models: ModelMap;
  constructor(gl: WebGL2RenderingContext, library: Library, models: ModelMap) {
    this.gl = gl;
    this.library = library;
    this.models = models;
  }
  dispose() {
    for (const gpu of this.buffers) destroyMesh(this.gl, gpu);
    this.geometry.clear();
    this.buffers.length = 0;
  }
  resolve(name: string) {
    const known = this.geometry.get(name);
    if (known) return known;
    const shared = existingModel(this.library, name);
    if (shared && Array.isArray(shared.parts)) {
      const rig = { parts: shared.parts };
      this.geometry.set(name, rig);
      return rig;
    }
    if (shared?.parts) {
      const parts = Object.entries(shared.parts).map(([role, part]) => ({
        ...(part.mesh ?? part),
        role,
        pivot: part.pivot,
        parent: part.parent,
      }));
      const rig = { parts };
      this.geometry.set(name, rig);
      return rig;
    }
    const raw = this.models[name];
    if (!raw) return null;
    const parts = Object.entries(raw.parts).map(([role, part]) => {
      const gpu = uploadMesh(this.gl, part.mesh);
      this.buffers.push(gpu);
      return { ...gpu, role, pivot: part.pivot, parent: part.parent, _batchGeometry: gpu };
    });
    const rig = { parts };
    this.geometry.set(name, rig);
    return rig;
  }
  place(
    sim: RenderSimulationLike,
    items: readonly StoryObject[],
    origin: readonly number[],
    command: CampaignCommandId
  ) {
    let count = 0;
    for (const item of items) {
      if (!item.sx || !item.sy || !item.sz) continue;
      const model = this.resolve(item.model);
      if (!model) continue;
      const key = item.model;
      const mob =
        key.split(':').length < 4 &&
        (key.startsWith('legend:') ||
          key.startsWith('unit:') ||
          key.startsWith('campaign_bus_') ||
          key.startsWith('campaign_road_'));
      const faction = key.includes(':') ? key.split(':')[1] : command;
      let colorSet = this.paints.get(faction);
      if (!colorSet) {
        colorSet = getFactionColors(faction);
        this.paints.set(faction, colorSet);
      }
      const entity = (this.pool[count] ??= {
        model,
        type: key,
        colorSet,
        x: 0,
        y: 0,
        z: 0,
        yaw: 0,
        pitch: 0,
        roll: 0,
        sx: 1,
        sy: 1,
        sz: 1,
        glow: 1,
        mobile: false,
      });
      entity.model = model;
      entity.type = key.startsWith('unit:') || key.startsWith('building:') ? key.split(':')[2] : key;
      entity.mobile = mob;
      entity.faction = faction;
      if (item.color) {
        const rgb: [number, number, number] = [item.color[0], item.color[1], item.color[2]];
        entity.colorSet = { primary: rgb, secondary: rgb, accent: rgb };
      } else entity.colorSet = colorSet;
      entity.x = origin[0] + item.x;
      entity.y = origin[1] + item.y;
      entity.z = origin[2] + item.z;
      entity.yaw = entity.turretYaw = item.yaw * rad;
      entity.pitch = item.pitch * rad;
      entity.roll = item.roll * rad;
      entity.sx = item.sx;
      entity.sy = item.sy;
      entity.sz = item.sz;
      entity.glow = item.glow;
      this.visible[count++] = entity;
    }
    this.visible.length = count;
    casts.set(sim, this.visible);
  }
}
