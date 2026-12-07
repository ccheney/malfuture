/**
 * SceneKit data contract and supporting scene composition types (#48, #51).
 * Strictly independent of src/engine, src/ui, and src/ai.
 */

import type {
  KitRule,
  LinkClass,
  SceneAccess,
  SceneBlocking,
  SceneSite,
  SceneState,
  SceneTier,
  ZoneId,
} from '../../types.js';

export type { KitRule, LinkClass, SceneAccess, SceneBlocking, SceneSite, SceneState, SceneTier, ZoneId };

export type FieldId =
  | 'flat'
  | 'gentleSlope'
  | 'steepSlope'
  | 'nearWater'
  | 'onWater'
  | 'shore'
  | 'nearCliff'
  | 'nearRoad'
  | 'onRoad'
  | 'nearDistrict'
  | 'offDistrict'
  | 'nearSpawn'
  | 'spawnZone'
  | 'resourceKeepout'
  | 'lane'
  | 'highGround'
  | 'lowGround'
  | 'contested'
  | 'midMap'
  | 'mapEdge'
  | 'nearMaglev'
  | 'offMaglev';

export type PartSurface = 'land' | 'asphalt_overhead' | 'concrete_floor' | 'water' | 'water_or_seep' | 'bank';

export interface PartSpec {
  propType: string;
  /** Local offset in tiles relative to site center before rotation (x = right, z = forward toward spur). */
  dx: number;
  dz: number;
  /** Local yaw offset in radians relative to site yaw. */
  dyaw?: number;
  /** Uniform scale or [min, max] range. */
  scale?: number | [number, number];
  /** Surface requirement for placement (default: 'land'). */
  surface?: PartSurface;
  /** Whether a satellite may be skipped if its local tile is invalid (ignored for nucleus). */
  optional?: boolean;
  /** Whether this part blocks unit pathing (must be false when kit.blocking === 'none'). */
  blocksPath?: boolean;
}

export interface GroundSpec {
  /** Half-span in tiles for pad stamping (0 = no pad, 1 = 3x3, 2 = 5x5). */
  padRadius: number;
  /** Biome to stamp under the pad. */
  padBiome?: 'concrete' | 'asphalt' | 'dirt' | 'none';
  /** Surface marking preset. */
  markings?: 'none' | 'lanes' | 'hazard' | 'helipad' | 'depot' | 'quarantine';
  /** Ground weathering / spill preset. */
  stain?: 'none' | 'oil' | 'scorch' | 'acid' | 'crystal';
  /** Optional baked light spill hex color. */
  lightSpill?: string;
  /** Whether scene pad/apron carries wet reflection sheen in rain (defaults true for concrete/asphalt pads). */
  wetReflect?: boolean;
}

export interface LightSpec {
  dx: number;
  dz: number;
  y?: number;
  color: string;
  radius: number;
  intensity: number;
  /** At most two dynamic lights per kit; remaining lights are baked/static. */
  dynamic?: boolean;
}

export interface EmitterSpec {
  dx: number;
  dz: number;
  kind: 'flare' | 'steam' | 'mist' | 'vent' | 'hologram';
  intensity?: number;
  color?: string;
  sound?: string;
}

export interface SignSlot {
  dx: number;
  dz: number;
  dyaw?: number;
  propType?: string;
  label?: string;
  ownerTinted?: boolean;
}

export interface SceneSiteSpec {
  want: Array<[FieldId, number]>;
  veto: FieldId[];
  spacing: number;
  footprint: [number, number];
}

export interface CoverFieldSpec {
  /** World-unit radius of the infantry cover perimeter around site center. */
  radius: number;
  /** Incoming damage multiplier for infantry inside cover (e.g. 0.78 => -22% damage). */
  damageMult: number;
}

export interface SceneKit {
  id: string;
  name?: string;
  zones: ZoneId[];
  tier: SceneTier;
  site: SceneSiteSpec;
  access: SceneAccess;
  nucleus: PartSpec;
  satellites: PartSpec[];
  ground: GroundSpec;
  needs?: LinkClass[];
  feeds?: LinkClass[];
  lights: LightSpec[];
  /**
   * Ambient emitters, in priority order. A site lights at most `SCENE_EMITTERS_PER_SITE[tier]` of them
   * (objective kits use `rule`: 1; hero 3, major 2, minor 1) and none when `abandoned`. The scene stage
   * spends at most `SCENE_EMITTER_BUDGET` (96) per map, objective kits first, then hero, major and minor.
   */
  emitters: EmitterSpec[];
  signs: SignSlot[];
  sound?: string;
  soundId?: string;
  states: SceneState[];
  blocking: SceneBlocking;
  rule?: KitRule;
  /** Optional infantry cover field spec (#112); strictly forbidden on rule/hazard kits. */
  coverField?: CoverFieldSpec;
  /**
   * Objective kits only: the rule's Wave 7 building, a blocking prop that stands outside the 5 u
   * capture ring (and off the kept-clear paths), framing the passable rule parts (#67, #68). Where it
   * cannot fit, the site keeps its passable framing and the audit counts it (`ruleLandmarksMissing`).
   */
  landmark?: PartSpec;
  /** Optional map infrastructure anchor binding for tunnels, edge portals, severed links, or highway junctions. */
  anchorBind?: 'tunnel' | 'edgePortal' | 'severedLink' | 'highwayJunction';
  /**
   * Maximum placements of this kit per map. On a map that is still short of the #55 minimum after the
   * ordinary passes (small island maps), the composer's last fill pass lets a kit already in use reach
   * `SCENE_RELAXED_MAX_COUNT_FACTOR` times this and stand in any outskirts zone.
   */
  maxCount?: number;
  /**
   * A kit only the start-view pass draws (#81): it fills a spawn's opening frame where none of the
   * theme's own kits fits. It is in no theme draw and no shared tail. Once placed it counts as one of
   * the map's kinds of scene, toward the 14-kit maximum, and its sites count as scenic sites.
   */
  startViewOnly?: boolean;
}

export const LAND_OFF_LANE_VETO: readonly FieldId[] = ['spawnZone', 'resourceKeepout', 'onWater', 'lane'];

export function landSite(
  want: Array<[FieldId, number]>,
  spacing: number,
  footprint: [number, number] = [5, 5],
  veto: readonly FieldId[] = LAND_OFF_LANE_VETO
): SceneSiteSpec {
  return { want, veto: [...veto], spacing, footprint };
}

export function landNucleus(propType: string, extra?: Partial<PartSpec>): PartSpec {
  return { propType, dx: 0, dz: 0, surface: 'land', blocksPath: true, ...extra };
}

export function landSat(propType: string, dx: number, dz: number, extra?: Partial<PartSpec>): PartSpec {
  return { propType, dx, dz, surface: 'land', optional: true, ...extra };
}

export function makeSubstationKit(
  cfg: Pick<SceneKit, 'id' | 'name' | 'satellites' | 'lights' | 'emitters' | 'signs' | 'maxCount'> & {
    soundId?: string;
  }
): SceneKit {
  return {
    id: cfg.id,
    name: cfg.name,
    zones: ['energy_belt', 'industrial_fringe', 'border', 'open_flats'],
    tier: 'major',
    site: landSite(
      [
        ['nearRoad', 2],
        ['flat', 2],
        ['offDistrict', 1],
      ],
      26
    ),
    access: 'arterial',
    nucleus: landNucleus('substationYard'),
    satellites: cfg.satellites,
    ground: { padRadius: 1, padBiome: 'concrete', markings: 'hazard', stain: 'none' },
    feeds: ['power'],
    lights: cfg.lights,
    emitters: cfg.emitters,
    signs: cfg.signs,
    sound: 'amb_substation_hum',
    ...(cfg.soundId ? { soundId: cfg.soundId } : {}),
    states: ['intact', 'abandoned'],
    blocking: 'offLane',
    maxCount: cfg.maxCount,
  };
}
