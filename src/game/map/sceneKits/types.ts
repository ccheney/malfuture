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
  /** Optional emitter classification for dynamic light priority ('warm' or 'beacon'). */
  kind?: 'warm' | 'beacon';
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
  emitters: EmitterSpec[];
  signs: SignSlot[];
  sound?: string;
  soundId?: string;
  states: SceneState[];
  blocking: SceneBlocking;
  rule?: KitRule;
  /** Optional infantry cover field spec (#112); strictly forbidden on rule/hazard kits. */
  coverField?: CoverFieldSpec;
  /** Optional map infrastructure anchor binding for tunnels, edge portals, severed links, or highway junctions. */
  anchorBind?: 'tunnel' | 'edgePortal' | 'severedLink' | 'highwayJunction';
  /** Maximum placements of this kit per map (defaults by tier if omitted). */
  maxCount?: number;
}
