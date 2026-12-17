/**
 * Reusable campaign scene props for MALFUTURE · The Last District.
 *
 * Five street-level families (doors/shutters, lamps, route paint, exchange plates, signs),
 * each with three silhouette-distinct readable states verified across dark (night/rain),
 * bright (clear midday), and color-limited (deuteranopia, protanopia, tritanopia, monochrome) views.
 *
 * Pure deterministic CPU geometry matching the 14-float MeshBuilder layout and lotRadius contract.
 */

import { BLINK_MODE, VERTEX_STRIDE, type MeshBuildOpts } from '../../engine/meshBuilder.js';
import { Workshop, paint, steel, ink, brass, iron, amber, beacon, light, type Paint } from '../environment/workshop.js';
import { hexToRgb, type RGB } from '../palette.js';
import { NON_BUILDING_PROP_TYPES } from '../propClassification.js';
import type { CpuMesh, MeshBounds, ModelDef, ModelMap } from '../models.js';

export type CampaignPropFamilyId = 'door' | 'lamp' | 'route_paint' | 'exchange_plate' | 'sign';

export type CampaignDoorPropId =
  | 'campaign_door_shutter_closed'
  | 'campaign_door_shutter_latch'
  | 'campaign_door_shutter_open';

export type CampaignLampPropId = 'campaign_lamp_service_lit' | 'campaign_lamp_cut_answering' | 'campaign_lamp_off';

export type CampaignRoutePaintPropId =
  | 'campaign_paint_loading_bay'
  | 'campaign_paint_broken_yellow'
  | 'campaign_paint_lane_arrow';

export type CampaignExchangePlatePropId = 'campaign_plate_idle' | 'campaign_plate_armed' | 'campaign_plate_handover';

export type CampaignSignPropId =
  | 'campaign_sign_civic_stop'
  | 'campaign_sign_warning_shutter'
  | 'campaign_sign_district_pylon';

export type CampaignPropVariantId =
  | CampaignDoorPropId
  | CampaignLampPropId
  | CampaignRoutePaintPropId
  | CampaignExchangePlatePropId
  | CampaignSignPropId;

export type CampaignReadabilityViewMode =
  | 'dark'
  | 'bright'
  | 'deuteranopia'
  | 'protanopia'
  | 'tritanopia'
  | 'monochrome';

export interface CampaignPropPaletteSpec {
  readonly frameHex: string;
  readonly primaryHex: string;
  readonly accentHex: string;
  readonly emissiveStrength: number;
  readonly blinkMode: number;
}

export interface CampaignPropCollisionSpec {
  readonly blocksMovement: boolean;
  readonly passable: boolean;
  readonly collisionRadiusWorld: number;
  readonly footprintTiles: readonly [number, number];
  readonly placementLane: 'ground_decal' | 'walkable_plate' | 'curb_off_lane' | 'portal_threshold';
  readonly castShadow: boolean;
}

export interface CampaignPropSpec {
  readonly id: CampaignPropVariantId;
  readonly family: CampaignPropFamilyId;
  readonly stateKey: string;
  readonly label: string;
  readonly silhouetteTag: string;
  readonly patternTag: string;
  readonly isFamilyBaseline: boolean;
  readonly palette: CampaignPropPaletteSpec;
  readonly collision: CampaignPropCollisionSpec;
  readonly maxTrianglesBudget: number;
}

export interface CampaignPropContrastReport {
  readonly propId: CampaignPropVariantId;
  readonly viewMode: CampaignReadabilityViewMode;
  readonly internalContrastRatio: number;
  readonly backdropContrastRatio: number;
  readonly passesMinContrast: boolean;
  readonly silhouetteTag: string;
  readonly patternTag: string;
}

export interface CampaignPropGeometryMetrics {
  readonly id: CampaignPropVariantId;
  readonly vertexCount: number;
  readonly triangleCount: number;
  readonly bounds: MeshBounds;
  readonly width: number;
  readonly height: number;
  readonly depth: number;
  readonly lotRadius: number;
  readonly centerClearanceY: number;
}

export const CAMPAIGN_PROP_FAMILIES: readonly CampaignPropFamilyId[] = [
  'door',
  'lamp',
  'route_paint',
  'exchange_plate',
  'sign',
] as const;

export const CAMPAIGN_READABILITY_VIEWS: readonly CampaignReadabilityViewMode[] = [
  'dark',
  'bright',
  'deuteranopia',
  'protanopia',
  'tritanopia',
  'monochrome',
] as const;

export const CAMPAIGN_VIEW_BACKDROPS = {
  darkHex: '#141920',
  brightHex: '#c8bfa8',
} as const;

export const MIN_CAMPAIGN_PROP_CONTRAST_RATIO = 3.0;
export const MAX_CAMPAIGN_PROP_TRIANGLES = 1500;
export const MAX_CAMPAIGN_STREET_PROP_HEIGHT = 2.2;

const WALKABLE_DECAL_COLLISION: CampaignPropCollisionSpec = {
  blocksMovement: false,
  passable: true,
  collisionRadiusWorld: 0,
  footprintTiles: [0, 0],
  placementLane: 'ground_decal',
  castShadow: false,
};

const WALKABLE_PLATE_COLLISION: CampaignPropCollisionSpec = {
  blocksMovement: false,
  passable: true,
  collisionRadiusWorld: 0,
  footprintTiles: [0, 0],
  placementLane: 'walkable_plate',
  castShadow: false,
};

const SOLID_DOOR_COLLISION: CampaignPropCollisionSpec = {
  blocksMovement: true,
  passable: false,
  collisionRadiusWorld: 0.78,
  footprintTiles: [1, 1],
  placementLane: 'portal_threshold',
  castShadow: true,
};

const OPEN_DOOR_COLLISION: CampaignPropCollisionSpec = {
  blocksMovement: false,
  passable: true,
  collisionRadiusWorld: 0,
  footprintTiles: [1, 1],
  placementLane: 'portal_threshold',
  castShadow: true,
};

const LAMP_COLLISION: CampaignPropCollisionSpec = {
  blocksMovement: true,
  passable: false,
  collisionRadiusWorld: 0.34,
  footprintTiles: [1, 1],
  placementLane: 'curb_off_lane',
  castShadow: true,
};

const SIGN_COLLISION: CampaignPropCollisionSpec = {
  blocksMovement: true,
  passable: false,
  collisionRadiusWorld: 0.38,
  footprintTiles: [1, 1],
  placementLane: 'curb_off_lane',
  castShadow: true,
};

function defineProp(
  id: CampaignPropVariantId,
  family: CampaignPropFamilyId,
  stateKey: string,
  label: string,
  silhouetteTag: string,
  patternTag: string,
  isFamilyBaseline: boolean,
  palette: CampaignPropPaletteSpec,
  collision: CampaignPropCollisionSpec
): CampaignPropSpec {
  return {
    id,
    family,
    stateKey,
    label,
    silhouetteTag,
    patternTag,
    isFamilyBaseline,
    palette,
    collision,
    maxTrianglesBudget: MAX_CAMPAIGN_PROP_TRIANGLES,
  };
}

export const CAMPAIGN_PROP_SPECS: Readonly<Record<CampaignPropVariantId, CampaignPropSpec>> = {
  campaign_door_shutter_closed: defineProp(
    'campaign_door_shutter_closed',
    'door',
    'closed',
    'Sealed Street Shutter',
    'shutter_solid_lowered',
    'horizontal_slats_locked_bar',
    true,
    {
      frameHex: '#111318',
      primaryHex: '#3f4954',
      accentHex: '#b8c4ce',
      emissiveStrength: 0,
      blinkMode: BLINK_MODE.NONE,
    },
    SOLID_DOOR_COLLISION
  ),
  campaign_door_shutter_latch: defineProp(
    'campaign_door_shutter_latch',
    'door',
    'latch',
    'Unlatching Street Shutter',
    'shutter_cracked_protruding_latch',
    'raised_latch_flag_slit_spill',
    false,
    {
      frameHex: '#111318',
      primaryHex: '#4f5a66',
      accentHex: '#ffd147',
      emissiveStrength: 1.15,
      blinkMode: BLINK_MODE.VALVE_INDICATOR,
    },
    SOLID_DOOR_COLLISION
  ),
  campaign_door_shutter_open: defineProp(
    'campaign_door_shutter_open',
    'door',
    'open',
    'Open Street Shutter',
    'shutter_open_portal_guide_fins',
    'double_chevron_threshold',
    false,
    {
      frameHex: '#111318',
      primaryHex: '#485968',
      accentHex: '#8cf4ff',
      emissiveStrength: 1.35,
      blinkMode: BLINK_MODE.NONE,
    },
    OPEN_DOOR_COLLISION
  ),
  campaign_lamp_service_lit: defineProp(
    'campaign_lamp_service_lit',
    'lamp',
    'service_lit',
    'Night Service White Lamp',
    'lamp_gooseneck_wide_halo',
    'concentric_white_halo_hood',
    false,
    {
      frameHex: '#111318',
      primaryHex: '#3d4752',
      accentHex: '#fff5d6',
      emissiveStrength: 1.4,
      blinkMode: BLINK_MODE.NONE,
    },
    LAMP_COLLISION
  ),
  campaign_lamp_cut_answering: defineProp(
    'campaign_lamp_cut_answering',
    'lamp',
    'cut_answering',
    'Spliced Answering Lamp',
    'lamp_tilted_dangling_cable_loop',
    'severed_cable_arc_relay_collar',
    false,
    {
      frameHex: '#111318',
      primaryHex: '#4a433e',
      accentHex: '#7eeeff',
      emissiveStrength: 1.3,
      blinkMode: BLINK_MODE.BEACON_40CPM,
    },
    LAMP_COLLISION
  ),
  campaign_lamp_off: defineProp(
    'campaign_lamp_off',
    'lamp',
    'off',
    'Unlit Municipal Lamp',
    'lamp_upright_shuttered_cap',
    'matte_galvanized_collar_band',
    true,
    {
      frameHex: '#111318',
      primaryHex: '#343c46',
      accentHex: '#9aa8b4',
      emissiveStrength: 0,
      blinkMode: BLINK_MODE.NONE,
    },
    LAMP_COLLISION
  ),
  campaign_paint_loading_bay: defineProp(
    'campaign_paint_loading_bay',
    'route_paint',
    'loading_bay',
    'Painted Loading Bay',
    'paint_framed_bay_corners',
    'four_corner_brackets_hatch',
    true,
    {
      frameHex: '#111318',
      primaryHex: '#252c35',
      accentHex: '#f0ece0',
      emissiveStrength: 0.08,
      blinkMode: BLINK_MODE.NONE,
    },
    WALKABLE_DECAL_COLLISION
  ),
  campaign_paint_broken_yellow: defineProp(
    'campaign_paint_broken_yellow',
    'route_paint',
    'broken_yellow',
    'Broken Yellow Route Paint',
    'paint_staggered_dashed_strip',
    'three_dashes_reflector_studs',
    false,
    {
      frameHex: '#111318',
      primaryHex: '#242a32',
      accentHex: '#ffd84a',
      emissiveStrength: 0.12,
      blinkMode: BLINK_MODE.NONE,
    },
    WALKABLE_DECAL_COLLISION
  ),
  campaign_paint_lane_arrow: defineProp(
    'campaign_paint_lane_arrow',
    'route_paint',
    'lane_arrow',
    'Directional Lane Arrow Paint',
    'paint_forward_chevron_arrow',
    'bold_chevron_flanking_ticks',
    false,
    {
      frameHex: '#111318',
      primaryHex: '#252e38',
      accentHex: '#a6f4ff',
      emissiveStrength: 0.22,
      blinkMode: BLINK_MODE.NONE,
    },
    WALKABLE_DECAL_COLLISION
  ),
  campaign_plate_idle: defineProp(
    'campaign_plate_idle',
    'exchange_plate',
    'idle',
    'Idle Exchange Plate',
    'plate_flat_octagon_clamps',
    'recessed_ring_corner_ticks',
    true,
    {
      frameHex: '#111318',
      primaryHex: '#444e5a',
      accentHex: '#bcc6ce',
      emissiveStrength: 0,
      blinkMode: BLINK_MODE.NONE,
    },
    WALKABLE_PLATE_COLLISION
  ),
  campaign_plate_armed: defineProp(
    'campaign_plate_armed',
    'exchange_plate',
    'armed',
    'Armed Exchange Plate',
    'plate_raised_corner_pylons',
    'four_angled_locks_chevron_ring',
    false,
    {
      frameHex: '#111318',
      primaryHex: '#4b525c',
      accentHex: '#ffd44d',
      emissiveStrength: 1.1,
      blinkMode: BLINK_MODE.SEQUENTIAL_STROBE,
    },
    WALKABLE_PLATE_COLLISION
  ),
  campaign_plate_handover: defineProp(
    'campaign_plate_handover',
    'exchange_plate',
    'handover',
    'Active Handover Plate',
    'plate_tall_interlocked_beacons',
    'four_beacon_pillars_caliper_core',
    false,
    {
      frameHex: '#111318',
      primaryHex: '#495a69',
      accentHex: '#98f6ff',
      emissiveStrength: 1.45,
      blinkMode: BLINK_MODE.NONE,
    },
    WALKABLE_PLATE_COLLISION
  ),
  campaign_sign_civic_stop: defineProp(
    'campaign_sign_civic_stop',
    'sign',
    'civic_stop',
    'Night Service Civic Stop Sign',
    'sign_rounded_transit_medallion',
    'octagonal_disc_timetable_bars',
    true,
    {
      frameHex: '#111318',
      primaryHex: '#2f4961',
      accentHex: '#f4efe2',
      emissiveStrength: 0.45,
      blinkMode: BLINK_MODE.NONE,
    },
    SIGN_COLLISION
  ),
  campaign_sign_warning_shutter: defineProp(
    'campaign_sign_warning_shutter',
    'sign',
    'warning_shutter',
    'Shutter Hazard Warning Gantry',
    'sign_triangular_aframe_gantry',
    'diagonal_chevron_triangle_cap',
    false,
    {
      frameHex: '#111318',
      primaryHex: '#39322c',
      accentHex: '#ffd338',
      emissiveStrength: 0.65,
      blinkMode: BLINK_MODE.VALVE_INDICATOR,
    },
    SIGN_COLLISION
  ),
  campaign_sign_district_pylon: defineProp(
    'campaign_sign_district_pylon',
    'sign',
    'district_pylon',
    'District Address Pylon',
    'sign_tall_cantilever_pylon',
    'vertical_blade_side_fin_flute',
    false,
    {
      frameHex: '#111318',
      primaryHex: '#354454',
      accentHex: '#e6f7ff',
      emissiveStrength: 0.72,
      blinkMode: BLINK_MODE.NONE,
    },
    SIGN_COLLISION
  ),
};

export const CAMPAIGN_PROP_IDS: readonly CampaignPropVariantId[] = Object.keys(
  CAMPAIGN_PROP_SPECS
) as CampaignPropVariantId[];

export const CAMPAIGN_FAMILY_BASELINE_PROP: Readonly<Record<CampaignPropFamilyId, CampaignPropVariantId>> = {
  door: 'campaign_door_shutter_closed',
  lamp: 'campaign_lamp_off',
  route_paint: 'campaign_paint_loading_bay',
  exchange_plate: 'campaign_plate_idle',
  sign: 'campaign_sign_civic_stop',
};

export const CAMPAIGN_NON_SHADOW_PROP_IDS: readonly CampaignPropVariantId[] = CAMPAIGN_PROP_IDS.filter(
  (id) => !CAMPAIGN_PROP_SPECS[id].collision.castShadow
);

export const CAMPAIGN_WALKABLE_PROP_IDS: readonly CampaignPropVariantId[] = CAMPAIGN_PROP_IDS.filter(
  (id) => CAMPAIGN_PROP_SPECS[id].collision.passable
);

// ============================================================================
// WCAG Luminance & Color-Vision Deficiency (CVD) Readability Verification
// ============================================================================

const CVD_MATRICES: Readonly<Record<'deuteranopia' | 'protanopia' | 'tritanopia', readonly number[]>> = {
  // Viénot / Machado linear-RGB dichromacy projection matrices
  deuteranopia: [0.367322, 0.860646, -0.227968, 0.280085, 0.672501, 0.047413, -0.01182, 0.04294, 0.968881],
  protanopia: [0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216, -0.003882, -0.048116, 1.051998],
  tritanopia: [1.255528, -0.076749, -0.178779, -0.078411, 0.930809, 0.147602, 0.004733, 0.691367, 0.3039],
};

function srgbToLinearChannel(c: number): number {
  const clamped = Math.max(0, Math.min(1, c));
  return clamped <= 0.04045 ? clamped / 12.92 : ((clamped + 0.055) / 1.055) ** 2.4;
}

function linearToSrgbChannel(c: number): number {
  const clamped = Math.max(0, Math.min(1, c));
  return clamped <= 0.0031308 ? clamped * 12.92 : 1.055 * clamped ** (1 / 2.4) - 0.055;
}

export function computeRelativeLuminance(rgb: readonly [number, number, number]): number {
  const r = srgbToLinearChannel(rgb[0]);
  const g = srgbToLinearChannel(rgb[1]);
  const b = srgbToLinearChannel(rgb[2]);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function computeContrastRatio(
  a: readonly [number, number, number],
  b: readonly [number, number, number]
): number {
  const la = computeRelativeLuminance(a);
  const lb = computeRelativeLuminance(b);
  const hi = Math.max(la, lb);
  const lo = Math.min(la, lb);
  return (hi + 0.05) / (lo + 0.05);
}

export function simulateColorVision(rgb: readonly [number, number, number], mode: CampaignReadabilityViewMode): RGB {
  if (mode === 'dark' || mode === 'bright') {
    return [rgb[0], rgb[1], rgb[2]];
  }
  const lr = srgbToLinearChannel(rgb[0]);
  const lg = srgbToLinearChannel(rgb[1]);
  const lb = srgbToLinearChannel(rgb[2]);
  if (mode === 'monochrome') {
    const lum = linearToSrgbChannel(0.2126 * lr + 0.7152 * lg + 0.0722 * lb);
    return [lum, lum, lum];
  }
  const m = CVD_MATRICES[mode];
  return [
    linearToSrgbChannel(m[0] * lr + m[1] * lg + m[2] * lb),
    linearToSrgbChannel(m[3] * lr + m[4] * lg + m[5] * lb),
    linearToSrgbChannel(m[6] * lr + m[7] * lg + m[8] * lb),
  ];
}

export function evaluateCampaignPropReadability(
  propId: CampaignPropVariantId,
  viewMode: CampaignReadabilityViewMode
): CampaignPropContrastReport {
  const spec = CAMPAIGN_PROP_SPECS[propId];
  const frame = simulateColorVision(hexToRgb(spec.palette.frameHex), viewMode);
  const primary = simulateColorVision(hexToRgb(spec.palette.primaryHex), viewMode);
  const accent = simulateColorVision(hexToRgb(spec.palette.accentHex), viewMode);
  const internalContrastRatio = computeContrastRatio(accent, frame);

  const darkBg = simulateColorVision(hexToRgb(CAMPAIGN_VIEW_BACKDROPS.darkHex), viewMode);
  const brightBg = simulateColorVision(hexToRgb(CAMPAIGN_VIEW_BACKDROPS.brightHex), viewMode);

  let backdropContrastRatio: number;
  if (viewMode === 'dark') {
    backdropContrastRatio = Math.max(computeContrastRatio(accent, darkBg), computeContrastRatio(primary, darkBg));
  } else if (viewMode === 'bright') {
    backdropContrastRatio = Math.max(computeContrastRatio(frame, brightBg), computeContrastRatio(accent, brightBg));
  } else {
    // Color-limited views must hold >= 3:1 against BOTH dark night/rain and bright midday streets.
    const darkScore = Math.max(computeContrastRatio(accent, darkBg), computeContrastRatio(primary, darkBg));
    const brightScore = Math.max(computeContrastRatio(frame, brightBg), computeContrastRatio(accent, brightBg));
    backdropContrastRatio = Math.min(darkScore, brightScore);
  }

  return {
    propId,
    viewMode,
    internalContrastRatio,
    backdropContrastRatio,
    passesMinContrast:
      internalContrastRatio >= MIN_CAMPAIGN_PROP_CONTRAST_RATIO &&
      backdropContrastRatio >= MIN_CAMPAIGN_PROP_CONTRAST_RATIO,
    silhouetteTag: spec.silhouetteTag,
    patternTag: spec.patternTag,
  };
}

export function getCampaignPropCollision(propId: string): CampaignPropCollisionSpec | null {
  const spec = (CAMPAIGN_PROP_SPECS as Record<string, CampaignPropSpec | undefined>)[propId];
  return spec ? spec.collision : null;
}

export function isCampaignPropPassable(propId: string): boolean {
  const col = getCampaignPropCollision(propId);
  return col ? col.passable : false;
}

/**
 * Verify whether placing a campaign prop at a given lateral offset from a public walkway center
 * leaves at least two combat droids abreast unobstructed (`droidRadiusWorld = 0.36`, `walkwayWidthWorld = 4.0`).
 */
export function checkWalkwayClearanceWithProp(
  propId: CampaignPropVariantId,
  lateralOffsetFromWalkwayCenter: number,
  walkwayWidthWorld = 4.0,
  droidRadiusWorld = 0.36
): { unobstructed: boolean; clearWidthWorld: number; fitsTwoDroidsAbreast: boolean } {
  const col = CAMPAIGN_PROP_SPECS[propId].collision;
  const minTwoDroidSpan = droidRadiusWorld * 4; // 2 droids abreast = 4 * 0.36 = 1.44 wu
  if (!col.blocksMovement || col.collisionRadiusWorld <= 0) {
    return {
      unobstructed: true,
      clearWidthWorld: walkwayWidthWorld,
      fitsTwoDroidsAbreast: walkwayWidthWorld >= minTwoDroidSpan,
    };
  }
  const halfWalkway = walkwayWidthWorld * 0.5;
  const dist = Math.abs(lateralOffsetFromWalkwayCenter);
  const innerEdge = dist - col.collisionRadiusWorld;
  const intrusion = Math.max(0, halfWalkway - Math.max(-halfWalkway, innerEdge));
  const clearWidthWorld = Math.max(0, walkwayWidthWorld - intrusion);
  const fitsTwoDroidsAbreast = clearWidthWorld >= minTwoDroidSpan;
  return {
    unobstructed: intrusion <= 0.001,
    clearWidthWorld,
    fitsTwoDroidsAbreast,
  };
}

// ============================================================================
// Procedural 14-Float GPU-Ready Prop Geometry Builders
// ============================================================================

function makePropMaterials(spec: CampaignPropSpec): { frame: Paint; primary: Paint; accent: Paint; signal: Paint } {
  const frameRgb = hexToRgb(spec.palette.frameHex);
  const primaryRgb = hexToRgb(spec.palette.primaryHex);
  const accentRgb = hexToRgb(spec.palette.accentHex);
  const signalOpts: MeshBuildOpts = {
    color: accentRgb,
    emissive: spec.palette.emissiveStrength,
    factionMask: 0,
    specHatch: spec.palette.emissiveStrength > 0 ? 0.45 : 0.16,
    ...(spec.palette.blinkMode !== BLINK_MODE.NONE ? { blinkMode: spec.palette.blinkMode } : {}),
  };
  return {
    frame: paint(frameRgb, 0, 0, 0.24),
    primary: paint(primaryRgb, 0, 0, 0.3),
    accent: paint(accentRgb, Math.min(0.35, spec.palette.emissiveStrength * 0.4), 0, 0.14),
    signal: signalOpts,
  };
}

function addChevronPair(w: Workshop, y: number, zCenter: number, halfSpanX: number, barW: number, mat: Paint): void {
  for (const sx of [-1, 1]) {
    w.box(sx * (halfSpanX * 0.52), y, zCenter, halfSpanX * 0.68, 0.032, barW, mat, sx * 0.42);
  }
}

function buildDoorProp(w: Workshop, id: CampaignDoorPropId, spec: CampaignPropSpec): void {
  const { frame, primary, accent, signal } = makePropMaterials(spec);
  // Heavy ink-framed threshold base & two flanking steel jambs (overall height <= 2.08 wu)
  w.box(0, 0.025, 0, 1.88, 0.05, 0.62, frame);
  for (const sx of [-1, 1]) {
    w.box(sx * 0.82, 0.96, 0, 0.2, 1.86, 0.36, primary);
    w.box(sx * 0.82, 0.96, 0.19, 0.14, 1.82, 0.04, frame);
    w.box(sx * 0.82, 1.88, 0, 0.24, 0.1, 0.42, frame);
  }
  // Overhead shutter drum lintel
  const drumH = id === 'campaign_door_shutter_open' ? 0.34 : 0.24;
  w.box(0, 1.88 + drumH * 0.3, 0, 1.92, drumH, 0.46, primary);
  w.box(0, 1.88 + drumH * 0.3, 0.24, 1.72, 0.09, 0.04, frame);
  w.box(0, 1.88 + drumH * 0.3, 0.26, 1.48, 0.05, 0.03, signal);

  if (id === 'campaign_door_shutter_closed') {
    // Full lowered corrugated curtain filling y = 0.06..1.78
    w.box(0, 0.92, 0, 1.42, 1.72, 0.14, primary);
    for (let i = 0; i < 6; i++) {
      w.box(0, 0.22 + i * 0.27, 0.085, 1.38, 0.05, 0.04, frame);
    }
    // Centered horizontal locking deadbolt bar seated flush across shutter
    w.box(0, 0.78, 0.12, 1.24, 0.11, 0.07, accent);
    w.box(0, 0.78, 0.15, 0.28, 0.16, 0.06, frame);
    // Recessed threshold ticks
    addChevronPair(w, 0.055, 0.24, 0.56, 0.07, accent);
  } else if (id === 'campaign_door_shutter_latch') {
    // Curtain raised to create a clear 0.38 wu lower threshold gap with interior spill glow
    w.box(0, 1.12, 0, 1.42, 1.34, 0.14, primary);
    for (let i = 0; i < 4; i++) {
      w.box(0, 0.58 + i * 0.28, 0.085, 1.38, 0.05, 0.04, frame);
    }
    // Moving latch bar cranked upward at +38 deg + protruding telegraph signal flag past right jamb
    w.box(0.28, 0.96, 0.14, 1.14, 0.1, 0.07, signal, 0, 0.46);
    w.box(1.1, 1.36, 0.06, 0.44, 0.18, 0.08, frame);
    w.box(1.12, 1.36, 0.11, 0.36, 0.12, 0.05, signal);
    // Warm interior threshold light spill peeking beneath the cracked shutter
    w.box(0, 0.06, 0.04, 1.36, 0.032, 0.24, signal);
    addChevronPair(w, 0.055, 0.26, 0.62, 0.08, signal);
  } else {
    // Open walkthrough portal: center aperture completely unobstructed (y = 0.05..1.72)
    // Flanking flared entry guide fins expanding the outer silhouette symmetrically
    for (const sx of [-1, 1]) {
      w.box(sx * 1.06, 1.12, 0.08, 0.28, 0.56, 0.08, frame, sx * 0.22);
      w.box(sx * 1.08, 1.12, 0.13, 0.2, 0.44, 0.04, signal, sx * 0.22);
    }
    // Bold illuminated double-chevron ground threshold plate
    w.box(0, 0.03, 0.12, 1.46, 0.03, 0.54, frame);
    addChevronPair(w, 0.052, 0.02, 0.62, 0.09, signal);
    addChevronPair(w, 0.052, 0.22, 0.62, 0.09, signal);
  }
}

function buildLampProp(w: Workshop, id: CampaignLampPropId, spec: CampaignPropSpec): void {
  const { frame, primary, accent, signal } = makePropMaterials(spec);
  // Compact curb plinth (<= 0.46 wu wide) keeping walkways unobstructed
  w.course(0, 0, 0, 0.44, 0.22, 0.44, 0.08, frame);
  w.drum(0, 0.28, 0, 0.15, 0.12, primary, 6, 0.18);

  if (id === 'campaign_lamp_service_lit') {
    // Upright civic shaft + swept gooseneck cantilever arm + broad luminous Night Service hood & halo
    w.drum(0, 1.12, 0, 0.062, 1.62, primary, 8, 0.088);
    w.drum(0, 1.26, 0, 0.11, 0.09, accent, 8);
    w.beam([0, 1.88, 0], [0.46, 2.02, 0], 0.055, primary);
    w.drum(0.48, 2.02, 0, 0.18, 0.1, frame, 8, 0.34);
    w.drum(0.48, 1.93, 0, 0.25, 0.11, signal, 8, 0.16);
    // Concentric outer halo ring around the lantern so lit state reads cleanly in monochrome/high camera
    w.drum(0.48, 1.94, 0, 0.42, 0.04, signal, 10, 0.42);
    // Subtle ground glow reflection plate beneath lantern
    w.drum(0.48, 0.02, 0, 0.36, 0.02, accent, 8, 0.36);
  } else if (id === 'campaign_lamp_cut_answering') {
    // Slightly tilted damaged pole with splice collar, tilted hood, dangling severed cable loop & relay box
    w.beam([0, 0.28, 0], [0.06, 1.22, 0], 0.11, primary);
    w.beam([0.06, 1.22, 0], [0.16, 1.9, 0.04], 0.09, primary);
    // Heavy clamp splice box protruding on the -X side (distinct asymmetric silhouette!)
    w.box(-0.18, 1.26, 0, 0.32, 0.26, 0.24, frame);
    w.box(-0.22, 1.26, 0.13, 0.22, 0.16, 0.05, signal);
    w.box(-0.22, 1.26, -0.13, 0.22, 0.16, 0.05, signal);
    // Tilted snapped lantern hood
    w.beam([0.16, 1.88, 0.04], [0.54, 1.76, 0.06], 0.05, primary);
    w.box(0.56, 1.72, 0.06, 0.34, 0.12, 0.26, frame, 0, -0.35);
    // Dangling severed power cable arc sweeping below the hood with sparking tip
    w.addPipe(
      [
        [0.46, 1.66, 0.06],
        [0.62, 1.28, 0.12],
        [0.52, 0.86, 0.16],
        [0.34, 0.64, 0.1],
      ],
      0.036,
      6,
      frame
    );
    w.drum(0.34, 0.6, 0.1, 0.09, 0.11, signal, 6, 0.05);
  } else {
    // Intact unlit pole with compact shuttered dark rain baffle (no halo ring, no cable loop)
    w.drum(0, 1.1, 0, 0.06, 1.58, primary, 8, 0.085);
    w.drum(0, 1.06, 0, 0.1, 0.16, accent, 8);
    w.beam([0, 1.84, 0], [0.34, 1.94, 0], 0.05, primary);
    w.drum(0.36, 1.94, 0, 0.13, 0.12, frame, 8, 0.22);
    w.drum(0.36, 1.84, 0, 0.14, 0.09, primary, 8, 0.11);
  }
}

function buildRoutePaintProp(w: Workshop, id: CampaignRoutePaintPropId, spec: CampaignPropSpec): void {
  const { frame, accent, signal } = makePropMaterials(spec);
  if (id === 'campaign_paint_loading_bay') {
    // Framed rectangular painted loading bay (2.5 x 1.7 wu) flush to ground
    w.box(0, 0.016, 0, 2.52, 0.024, 1.74, frame);
    // High-contrast L-brackets at all 4 corners
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        w.box(sx * 0.96, 0.034, sz * 0.72, 0.46, 0.018, 0.14, signal);
        w.box(sx * 1.12, 0.034, sz * 0.56, 0.14, 0.018, 0.46, signal);
      }
    }
    // Inner loading bay hatch bars along the south apron
    for (let i = -2; i <= 2; i++) {
      w.box(i * 0.4, 0.034, 0, 0.18, 0.016, 0.92, accent, 0.34);
    }
  } else if (id === 'campaign_paint_broken_yellow') {
    // Three heavy staggered dashed route stripes with dark ink backing & circular reflector studs
    for (let i = -1; i <= 1; i++) {
      const z = i * 0.92;
      w.box(0, 0.016, z, 0.62, 0.024, 0.66, frame);
      w.box(0, 0.034, z, 0.44, 0.018, 0.52, signal);
      w.drum(i % 2 === 0 ? 0.38 : -0.38, 0.032, z, 0.08, 0.032, signal, 6);
    }
  } else {
    // Bold directional forward chevron arrow (+Z) with flanking lane ticks
    w.box(0, 0.016, -0.04, 1.48, 0.024, 2.12, frame);
    w.box(0, 0.034, -0.44, 0.38, 0.018, 1.04, signal);
    // Arrowhead wings
    for (const sx of [-1, 1]) {
      w.box(sx * 0.32, 0.034, 0.38, 0.28, 0.018, 0.88, signal, -sx * 0.62);
      w.box(sx * 0.62, 0.034, -0.78, 0.14, 0.018, 0.42, accent);
    }
    w.box(0, 0.034, 0.72, 0.26, 0.018, 0.26, signal, Math.PI * 0.25);
  }
}

function buildExchangePlateProp(w: Workshop, id: CampaignExchangePlatePropId, spec: CampaignPropSpec): void {
  const { frame, primary, accent, signal } = makePropMaterials(spec);
  // Recessed octagonal industrial turntable deck (walkable center pad y <= 0.093; keep course/drum top faces separated to avoid 24-bit Z-fighting)
  w.course(0, 0, 0, 2.26, 0.06, 2.26, 0.46, frame);
  w.course(0, 0.055, 0, 1.98, 0.024, 1.98, 0.4, primary);
  w.drum(0, 0.08, 0, 0.78, 0.026, frame, 8, 0.82);

  // Corner clamp/pylon positions outside the central walkable disk
  const cornerDist = 0.86;
  const corners: readonly [number, number][] = [
    [-cornerDist, -cornerDist],
    [cornerDist, -cornerDist],
    [cornerDist, cornerDist],
    [-cornerDist, cornerDist],
  ];

  if (id === 'campaign_plate_idle') {
    // Low folded clamps & matte steel alignment ticks
    w.drum(0, 0.095, 0, 0.56, 0.018, accent, 8, 0.56);
    w.drum(0, 0.105, 0, 0.42, 0.018, primary, 8, 0.42);
    for (const [cx, cz] of corners) {
      w.box(cx, 0.11, cz, 0.26, 0.1, 0.26, frame);
      w.box(cx, 0.165, cz, 0.16, 0.03, 0.16, accent);
    }
  } else if (id === 'campaign_plate_armed') {
    // 4 raised angled lock pylons (height 0.68) + luminous amber concentric chevron ring + side wings
    w.drum(0, 0.095, 0, 0.66, 0.024, signal, 8, 0.66);
    w.drum(0, 0.108, 0, 0.46, 0.022, frame, 8, 0.46);
    for (const [cx, cz] of corners) {
      const yaw = Math.atan2(cx, cz);
      w.box(cx, 0.34, cz, 0.2, 0.54, 0.24, frame, yaw);
      w.box(cx, 0.62, cz, 0.16, 0.12, 0.18, signal, yaw);
    }
    for (const sx of [-1, 1]) {
      w.box(sx * 1.18, 0.14, 0, 0.26, 0.16, 0.62, frame);
      w.box(sx * 1.24, 0.23, 0, 0.12, 0.05, 0.48, signal);
    }
  } else {
    // Active handover: 4 tall interlocked beacon pillars (height 1.14) with upper caliper rails & radiant core
    w.drum(0, 0.098, 0, 0.72, 0.028, signal, 8, 0.72);
    w.drum(0, 0.114, 0, 0.34, 0.024, accent, 8, 0.34);
    for (const [cx, cz] of corners) {
      w.box(cx, 0.52, cz, 0.2, 0.92, 0.2, frame);
      w.box(cx, 0.56, cz, 0.12, 0.76, 0.24, signal);
      w.box(cx, 1.04, cz, 0.26, 0.18, 0.26, signal);
    }
    // Paired interlocking bridge calipers along east/west flanks (leaving north/south walkthrough open!)
    for (const sx of [-1, 1]) {
      w.box(sx * cornerDist, 0.86, 0, 0.1, 0.1, cornerDist * 2, frame);
      w.box(sx * cornerDist, 0.92, 0, 0.08, 0.06, cornerDist * 1.7, signal);
    }
  }
}

function buildSignProp(w: Workshop, id: CampaignSignPropId, spec: CampaignPropSpec): void {
  const { frame, primary, accent, signal } = makePropMaterials(spec);
  if (id === 'campaign_sign_civic_stop') {
    // Rounded transit stop board on twin posts + circular Night Service medallion
    w.course(0, 0, 0, 0.78, 0.12, 0.36, 0.07, frame);
    for (const sx of [-0.26, 0.26]) {
      w.drum(sx, 0.84, 0, 0.042, 1.44, primary, 6, 0.048);
    }
    // Chamfered pill timetable board
    w.box(0, 1.08, 0, 0.76, 0.62, 0.1, frame);
    w.box(0, 1.08, 0.056, 0.64, 0.5, 0.02, primary);
    for (let i = -1; i <= 1; i++) {
      w.box(0, 1.08 + i * 0.14, 0.072, 0.52, 0.055, 0.02, accent);
    }
    // Top circular Night Service stop medallion (height ~1.88 wu)
    w.addCylinder(0, 1.66, 0, 0.28, 0.28, 0.1, 10, { ...frame, axis: 'z' });
    w.addCylinder(0, 1.66, 0, 0.21, 0.21, 0.13, 10, { ...signal, axis: 'z' });
  } else if (id === 'campaign_sign_warning_shutter') {
    // Triangular A-frame hazard gantry (distinct splayed silhouette + equilateral warning board)
    w.box(0, 0.05, 0, 0.96, 0.1, 0.44, frame);
    w.beam([-0.42, 0.1, 0], [-0.14, 1.56, 0], 0.065, primary);
    w.beam([0.42, 0.1, 0], [0.14, 1.56, 0], 0.065, primary);
    w.box(0, 0.68, 0, 0.68, 0.08, 0.1, frame);
    // Triangular hazard board (3-sided prism oriented along Z)
    w.addPrism(0, 1.24, 0, 3, 0.48, 0.48, 0.11, { ...frame, axis: 'z', angleOffset: Math.PI * 0.5 });
    w.addPrism(0, 1.24, 0, 3, 0.36, 0.36, 0.14, { ...signal, axis: 'z', angleOffset: Math.PI * 0.5 });
    w.box(0, 1.2, 0.08, 0.08, 0.24, 0.03, frame);
    w.box(0, 1.02, 0.08, 0.08, 0.07, 0.03, frame);
    // Top warning beacon cap (height ~1.72 wu)
    w.drum(0, 1.68, 0, 0.11, 0.14, signal, 6, 0.13);
  } else {
    // Tall slender district pylon with lateral cantilevered street-name blade fin (height ~2.08 wu)
    w.course(0, 0, 0, 0.52, 0.18, 0.52, 0.1, frame);
    w.course(0, 0.18, 0, 0.34, 1.82, 0.28, 0.06, primary);
    // High-contrast vertical light flute recessed down the front & back
    w.box(0, 1.1, 0.145, 0.14, 1.52, 0.03, frame);
    w.box(0, 1.1, 0.165, 0.08, 1.44, 0.025, signal);
    // Cantilevered lateral district name blade projecting to +X
    w.box(0.42, 1.62, 0, 0.56, 0.32, 0.09, frame);
    w.box(0.44, 1.62, 0.052, 0.46, 0.22, 0.02, signal);
    w.box(0.44, 1.62, -0.052, 0.46, 0.22, 0.02, signal);
    // Top address crown cap
    w.box(0, 2.04, 0, 0.4, 0.08, 0.34, accent);
  }
}

function computeMeshBoundsAndRadius(mesh: CpuMesh): { bounds: MeshBounds; lotRadius: number } {
  const verts = mesh.vertices;
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  let maxR2 = 0;

  for (let i = 0; i < verts.length; i += VERTEX_STRIDE) {
    const x = verts[i];
    const y = verts[i + 1];
    const z = verts[i + 2];
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
    const r2 = x * x + z * z;
    if (r2 > maxR2) maxR2 = r2;
  }

  return {
    bounds: { minX, minY, minZ, maxX, maxY, maxZ },
    lotRadius: Math.sqrt(maxR2),
  };
}

export function buildCampaignPropMesh(id: CampaignPropVariantId): ModelDef<CpuMesh> {
  const spec = CAMPAIGN_PROP_SPECS[id];
  const w = new Workshop();

  switch (spec.family) {
    case 'door':
      buildDoorProp(w, id as CampaignDoorPropId, spec);
      break;
    case 'lamp':
      buildLampProp(w, id as CampaignLampPropId, spec);
      break;
    case 'route_paint':
      buildRoutePaintProp(w, id as CampaignRoutePaintPropId, spec);
      break;
    case 'exchange_plate':
      buildExchangePlateProp(w, id as CampaignExchangePlatePropId, spec);
      break;
    case 'sign':
      buildSignProp(w, id as CampaignSignPropId, spec);
      break;
  }

  return finishProp(id, w);
}

// The shift clock over the west gate. The open lintel leaves room for both buses.
// Hands read six minutes past on both approaches to the works.
function buildShiftClock(): ModelDef<CpuMesh> {
  const w = new Workshop();
  for (const side of [-1, 1]) {
    const x = side * 3.25;
    w.box(x, 0.32, 0, 1.18, 0.64, 1.56, ink);
    w.box(x, 2.2, 0, 0.66, 4.4, 0.8, iron);
    w.box(x, 2.4, 0, 0.23, 3.9, 0.96, brass);
    w.box(x, 1.05, 0, 0.77, 0.28, 1.02, amber);
    w.beam([x, 2.55, 0], [side * 1.7, 4.16, 0], 0.3, steel);
    w.drum(x, 4.75, 0, 0.16, 0.36, beacon);
  }
  w.box(0, 4.22, 0, 7.4, 0.64, 1, iron);
  w.box(0, 3.94, 0, 5.5, 0.09, 1.04, amber);
  w.box(0, 4.58, 0, 7.56, 0.13, 1.19, brass);
  for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI) / 6;
    w.box(0, 5.14, 0, 2.55, 0.68, 0.81, brass, 0, a);
    w.box(0, 5.14, 0, 2.25, 0.6, 0.86, light, 0, a);
    w.box(0.97 * Math.sin(a), 5.14 + 0.97 * Math.cos(a), 0, 0.078, 0.16, 0.92, ink, 0, -a);
  }
  for (const side of [-1, 1]) {
    const z = side * 0.48;
    w.beam([0, 5.14, z], [0.51 * side, 5.84, z], 0.105, ink);
    w.beam([0, 5.14, z], [0, 5.69, z], 0.135, ink);
  }
  w.box(0, 5.14, 0, 0.22, 0.22, 1.02, iron);
  return finishProp('campaign_shift_clock', w);
}

function finishProp(id: string, w: Workshop): ModelDef<CpuMesh> {
  const built = w.build();
  const { bounds, lotRadius } = computeMeshBoundsAndRadius(built);
  const mesh: CpuMesh = { ...built, bounds };

  return {
    id,
    mesh,
    bounds,
    lotRadius,
    parts: {
      body: {
        mesh,
        pivot: [0, 0, 0],
        parent: null,
      },
    },
  };
}

function pointInTriangle2D(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number
): boolean {
  const area2 = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
  if (Math.abs(area2) < 1e-6) return false;
  const d1 = (px - bx) * (ay - by) - (ax - bx) * (py - by);
  const d2 = (px - cx) * (by - cy) - (bx - cx) * (py - cy);
  const d3 = (px - ax) * (cy - ay) - (cx - ax) * (py - ay);
  const hasNeg = d1 < -1e-6 || d2 < -1e-6 || d3 < -1e-6;
  const hasPos = d1 > 1e-6 || d2 > 1e-6 || d3 > 1e-6;
  return !(hasNeg && hasPos);
}

export function measureCampaignPropGeometry(
  id: CampaignPropVariantId,
  model: ModelDef<CpuMesh>
): CampaignPropGeometryMetrics {
  const mesh = model.mesh ?? model.parts.body.mesh;
  const { bounds, lotRadius } = computeMeshBoundsAndRadius(mesh);
  const verts = mesh.vertices;
  const indices = mesh.indices;

  // Probe the center portal axis (x = 0) upward in 0.05 wu steps to find the first height blocked by geometry.
  // Closed shutters block right above threshold (~0.10); latching shutters leave a lower gap (~0.45); open portals clear to lintel (~1.75).
  let centerClearanceY = bounds.maxY;
  for (let probeY = 0.1; probeY < bounds.maxY; probeY += 0.05) {
    let blocked = false;
    for (let i = 0; i < indices.length; i += 3) {
      const i0 = indices[i] * VERTEX_STRIDE;
      const i1 = indices[i + 1] * VERTEX_STRIDE;
      const i2 = indices[i + 2] * VERTEX_STRIDE;
      if (pointInTriangle2D(0, probeY, verts[i0], verts[i0 + 1], verts[i1], verts[i1 + 1], verts[i2], verts[i2 + 1])) {
        blocked = true;
        break;
      }
    }
    if (blocked) {
      centerClearanceY = probeY;
      break;
    }
  }

  return {
    id,
    vertexCount: mesh.vertexCount,
    triangleCount: mesh.triangleCount,
    bounds,
    width: bounds.maxX - bounds.minX,
    height: bounds.maxY - bounds.minY,
    depth: bounds.maxZ - bounds.minZ,
    lotRadius,
    centerClearanceY,
  };
}

/**
 * Build all 15 reusable campaign prop models and register their IDs as non-building props
 * so hardware instancing keeps them at 1.0x street scale without megacity skyscraper inflation.
 */
export function createCampaignProps(): ModelMap<CpuMesh> {
  const models: ModelMap<CpuMesh> = { campaign_shift_clock: buildShiftClock() };
  NON_BUILDING_PROP_TYPES.add('campaign_shift_clock');
  for (const id of CAMPAIGN_PROP_IDS) {
    NON_BUILDING_PROP_TYPES.add(id);
    models[id] = buildCampaignPropMesh(id);
  }
  return models;
}
