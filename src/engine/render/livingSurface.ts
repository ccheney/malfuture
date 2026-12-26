/**
 * Living Surface & Ground-Level Horizon Renderer for MALFUTURE · The Last District.
 *
 * - `'intact'` campaign mode: renders a continuous Vesper ground/sea/polar-cap/receding-city skirt
 *   extending seamlessly past the 192x192 playfield edges with daylight/overcast/rain atmospheric
 *   horizon fog and sky dome — strictly disabling spaceSky starfield/nebula, worldRim sheared
 *   floating slab edge, orbitalIslands, and shattered homeworld.
 * - `'rising'` mode (Day 12 Fracture lift sequence): blends sheared curb roots, staggered rising
 *   approach slabs, parted cloud decks, rising ice-mist, and emerging white-gold quarry fissures
 *   while opening the upper zenith to the first high-altitude stars.
 * - `'fractured'` or any skirmish/non-campaign map (default): complete no-op preserving the exact
 *   existing orbital sky, sheared worldRim, orbitalIslands, and shattered homeworld untouched.
 *
 * Strictly render-pure: never mutates simulation state or leaks unexplored Fog-of-War state.
 */

import { HORIZON_SPECS, SKIRMISH_PRESERVATION_CONTRACT } from '../../assets/campaign/horizons.js';
import {
  CAMPAIGN_FAMILY_BASELINE_PROP,
  CAMPAIGN_NON_SHADOW_PROP_IDS,
  CAMPAIGN_PROP_SPECS,
  type CampaignPropFamilyId,
  type CampaignPropVariantId,
} from '../../assets/campaign/props.js';
import type { HorizonSpec, HorizonStateId } from '../../assets/campaign/types.js';
import type { CpuMesh } from '../../assets/models.js';
import { hexToRgb, type RGB } from '../../assets/palette.js';
import { FOG_EXPLORED, FOG_UNEXPLORED, FOG_VISIBLE } from '../../game/fogOfWar.js';
import type {
  CampaignCardinalEdge,
  CampaignOuterEdgeStyle,
  CampaignOuterWorldSpec,
} from '../../game/map/campaign/types.js';
import { BIOME, hash2D, valueNoise2D } from '../../game/map/constants.js';
import { acquireProgram, destroyMesh, releaseProgram, uploadMesh, type GpuMesh } from '../gl.js';
import { MAP_SIZE, TILE_SIZE, clamp, lerp } from '../math.js';
import { MeshBuilder, type MeshBuildOpts } from '../meshBuilder.js';
import { releaseHomeworld } from './homeworld.js';
import {
  registerNonShadowPropTypes,
  type CameraLike,
  type EnvUniforms,
  type ProgramLike,
  type RenderFogLike,
  type RenderMapLike,
  type RenderSimulationLike,
  type RendererContext,
} from './programsAndBuffers.js';
import { initWorldRim, releaseWorldRim } from './worldRim.js';

type Point3 = [number, number, number];

interface CampaignMapHint extends RenderMapLike {
  readonly isCampaignMap?: boolean;
  readonly horizonState?: HorizonStateId;
  readonly terrainFeatures?: {
    readonly campaignAuthored?: boolean;
    readonly missionId?: string;
  };
  readonly campaign?: {
    readonly specId?: string;
    readonly missionId?: string;
    readonly outerWorld?: CampaignOuterWorldSpec;
  };
}

interface CampaignSimHint extends RenderSimulationLike {
  readonly horizonState?: HorizonStateId;
  readonly getTeamFog?: (team: number) => RenderFogLike | ArrayLike<number> | null | undefined;
}

export interface HorizonPassFlags {
  readonly drawSpaceSky: boolean;
  readonly drawWorldRim: boolean;
  readonly drawHomeworld: boolean;
  readonly drawOrbitalIslands: boolean;
  readonly drawLivingSurface: boolean;
  readonly drawAtmosphericSkyDome: boolean;
  readonly drawRisingFissures: boolean;
}

export interface HorizonPassPlan {
  readonly mode: HorizonStateId;
  readonly isCampaignMap: boolean;
  readonly spec: HorizonSpec;
  readonly passes: HorizonPassFlags;
  readonly skyPalette: {
    readonly zenithRgb: readonly [number, number, number];
    readonly horizonRgb: readonly [number, number, number];
    readonly hazeRgb: readonly [number, number, number];
    readonly cloudRgb: readonly [number, number, number];
  };
  readonly fog: {
    readonly startWorld: number;
    readonly endWorld: number;
    readonly rainAttenuation: number;
    readonly nightFactor: number;
  };
  readonly allowedElements: readonly string[];
  readonly forbiddenElements: readonly string[];
  readonly preservesSkirmishView: boolean;
}

export interface LivingSurfaceFeatureCounts {
  readonly rings: number;
  readonly skylineBlocks: number;
  readonly steamPlumes: number;
  readonly railSpans: number;
  readonly risingSlabs: number;
  readonly fissureRibbons: number;
}

export interface LivingSurfaceGeometry {
  readonly skirt: CpuMesh;
  readonly mode: Exclude<HorizonStateId, 'fractured'>;
  readonly worldSize: number;
  readonly outerReach: number;
  readonly perimeterSamples: number;
  readonly buildTimeMs: number;
  readonly featureCounts: LivingSurfaceFeatureCounts;
}

export interface CampaignScenePropInstance {
  readonly id: string;
  readonly family: CampaignPropFamilyId;
  readonly x: number;
  readonly y?: number;
  readonly z: number;
  readonly yaw?: number;
  readonly scale?: number;
  readonly liveState: CampaignPropVariantId;
  readonly baselineState?: CampaignPropVariantId;
  readonly surveyedInBriefing?: boolean;
}

export interface ProjectedCampaignProp {
  readonly id: string;
  readonly family: CampaignPropFamilyId;
  readonly modelId: CampaignPropVariantId;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly scale: number;
  readonly fogLevel: number;
  readonly dimmedMemory: boolean;
  readonly emissiveScale: number;
  readonly blocksMovement: boolean;
}

export interface CampaignPropVisibilityMemory {
  readonly rememberedByTeam: Map<string, CampaignPropVariantId>;
}

export interface CampaignPropProjectionOptions {
  readonly viewerTeam?: number;
  readonly ignoreFog?: boolean;
  readonly fogOverride?: RenderFogLike | ArrayLike<number> | null;
  readonly memory?: CampaignPropVisibilityMemory;
}

let nonShadowPropsRegistered = false;

function ensureCampaignNonShadowPropsRegistered(): void {
  if (nonShadowPropsRegistered) return;
  registerNonShadowPropTypes(CAMPAIGN_NON_SHADOW_PROP_IDS);
  nonShadowPropsRegistered = true;
}

// Register ground-flush campaign props immediately on module load so hardware shadow passes skip them.
ensureCampaignNonShadowPropsRegistered();

export const LIVING_SURFACE_SKIRT_VS = /* glsl */ `#version 300 es
precision highp float;

layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aUv;
layout(location = 3) in vec3 aColor;
layout(location = 4) in vec3 aFlags;

uniform mat4 uViewProj;
uniform mat4 uView;

out vec3 vWorldPos;
out vec3 vWorldNormal;
out vec3 vViewPos;
out vec3 vViewNormal;
out vec3 vColor;
out vec3 vFlags;

vec3 safeNormalize(vec3 v) {
  float len2 = dot(v, v);
  return len2 > 1e-8 ? v * inversesqrt(len2) : vec3(0.0, 1.0, 0.0);
}

void main() {
  vec4 wp = vec4(aPos, 1.0);
  vec4 vp = uView * wp;
  vWorldPos = wp.xyz;
  vWorldNormal = safeNormalize(aNormal);
  vViewPos = vp.xyz;
  vViewNormal = safeNormalize(mat3(uView) * aNormal);
  vColor = aColor;
  vFlags = aFlags;
  gl_Position = uViewProj * wp;

  // Compress far horizon vertices inside the 480-unit camera far plane so the continuous
  // sea/polar-cap horizon never clips while staying behind every playfield terrain surface.
  float farDist = length(vp.xyz);
  if (farDist > 340.0 && gl_Position.w > 0.0001) {
    const float farHorizon = 2400.0;
    float farNdc = clamp(0.992 + 0.0074 * clamp((farDist - 340.0) / (farHorizon - 340.0), 0.0, 1.0), 0.992, 0.9994);
    gl_Position.z = clamp(max(gl_Position.z, gl_Position.w * farNdc), -gl_Position.w, gl_Position.w * 0.9994);
  }
}
`;

export const LIVING_SURFACE_SKIRT_FS = /* glsl */ `#version 300 es
precision highp float;

in vec3 vWorldPos;
in vec3 vWorldNormal;
in vec3 vViewPos;
in vec3 vViewNormal;
in vec3 vColor;
in vec3 vFlags;

uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uSkyZenith;
uniform vec3 uSkyHorizon;
uniform vec3 uHazeColor;
uniform vec3 uCloudColor;
uniform vec2 uFogRange;
uniform float uWeatherNight;
uniform float uWeatherWetness;
uniform float uTime;
uniform float uRisingBlend;
uniform float uMapWorldSize;

layout(location = 0) out vec4 outNormalDepthId;
layout(location = 1) out vec4 outColor;
layout(location = 2) out vec4 outEmissive;

vec3 safeNormalize(vec3 v) {
  float len2 = dot(v, v);
  return len2 > 1e-8 ? v * inversesqrt(len2) : vec3(0.0, 1.0, 0.0);
}

void main() {
  vec3 n = safeNormalize(vWorldNormal);
  vec3 viewN = safeNormalize(vViewNormal);
  float ndl = dot(n, safeNormalize(uSunDir));
  float cel = 0.56 + 0.22 * smoothstep(-0.12, 0.05, ndl) + 0.24 * smoothstep(0.32, 0.48, ndl);
  vec3 dayTint = mix(uSunColor, uCloudColor, uWeatherWetness * 0.45);
  vec3 nightTint = mix(vec3(1.0), vec3(0.42, 0.50, 0.68), uWeatherNight);

  float distFromMap = max(
    max(0.0, max(-vWorldPos.x, vWorldPos.x - uMapWorldSize)),
    max(0.0, max(-vWorldPos.z, vWorldPos.z - uMapWorldSize))
  );
  vec3 base = vColor;
  if (vFlags.y > 0.5 && vFlags.y < 1.5) {
    float seaSwell = 0.5 + 0.5 * sin(vWorldPos.x * 0.055 + vWorldPos.z * 0.042 + uTime * 0.75);
    base += vec3(0.035, 0.055, 0.052) * seaSwell * (1.0 - uWeatherNight * 0.55);
  }

  vec3 lit = base * cel * dayTint * nightTint;
  vec3 glow = vec3(0.0);
  if (vFlags.x > 0.05) {
    float pulse = 0.88 + 0.12 * sin(uTime * 1.9 + (vWorldPos.x + vWorldPos.z) * 0.025);
    glow = vColor * vFlags.x * pulse;
    lit += glow * 0.62;
  }

  float viewDist = length(vViewPos);
  float fogStart = max(10.0, uFogRange.x * mix(1.0, 0.78, uWeatherWetness));
  float fogEnd = max(fogStart + 40.0, uFogRange.y * mix(1.0, 0.82, uWeatherWetness));
  float fogAmt = smoothstep(fogStart, fogEnd, max(viewDist, distFromMap + 95.0));
  vec3 fogCol = mix(uHazeColor, uSkyHorizon, 0.52);
  fogCol = mix(fogCol, uCloudColor * 0.78, uWeatherWetness * 0.42);
  fogCol = mix(fogCol, uSkyZenith, uRisingBlend * 0.24);
  fogCol *= mix(1.0, 0.34, uWeatherNight);
  lit = mix(lit, fogCol, clamp(fogAmt * (1.0 - min(vFlags.x, 1.0) * 0.42), 0.0, 0.94));

  // Keep encoded normal sum well above composite.frag's 0.125 spaceSky threshold and match terrain linear depth.
  vec2 encN = clamp(viewN.xy * 0.5 + 0.5, vec2(0.18), vec2(0.95));
  float linDepth = clamp(viewDist / 160.0, 0.0, 0.98);
  outColor = vec4(clamp(lit, 0.0, 1.0), 1.0);
  outNormalDepthId = vec4(encN, linDepth, 0.0);
  outEmissive = vec4(glow * 0.55, 0.0);
}
`;

export const LIVING_SURFACE_SKY_VS = /* glsl */ `#version 300 es
precision highp float;

layout(location = 0) in vec2 aPos;
out vec2 vUv;

void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.9999, 1.0);
}
`;

export const LIVING_SURFACE_SKY_FS = /* glsl */ `#version 300 es
precision highp float;

in vec2 vUv;

uniform mat4 uViewProj;
uniform mat4 uView;
uniform vec3 uSkyZenith;
uniform vec3 uSkyHorizon;
uniform vec3 uHazeColor;
uniform vec3 uCloudColor;
uniform float uWeatherNight;
uniform float uWeatherWetness;
uniform float uTime;
uniform float uRisingBlend;

layout(location = 0) out vec4 outNormalDepthId;
layout(location = 1) out vec4 outColor;
layout(location = 2) out vec4 outEmissive;

float cloudBand(vec2 p) {
  float a = sin(p.x * 2.1 + p.y * 1.4 + uTime * 0.04);
  float b = cos(p.x * 4.7 - p.y * 3.2 - uTime * 0.03);
  return clamp(0.5 + 0.28 * a + 0.22 * b, 0.0, 1.0);
}

void main() {
  mat3 rows = transpose(mat3(uViewProj));
  vec2 focal = max(vec2(length(rows[0]), length(rows[1])), vec2(0.01));
  vec3 ray = normalize(transpose(mat3(uView)) * vec3((vUv * 2.0 - 1.0) / focal, -1.0));

  // In Day 12 rising mode, open the upper zenith above the parted cloud deck so high-altitude stars break through.
  if (uRisingBlend > 0.5 && ray.y > 0.16) {
    discard;
  }

  float elev = clamp(ray.y * 1.65 + 0.28, 0.0, 1.0);
  vec3 sky = mix(uSkyHorizon, uSkyZenith, smoothstep(0.0, 0.92, elev));

  vec2 cloudUv = ray.xz / max(abs(ray.y) + 0.28, 0.28);
  float deck = smoothstep(0.36, 0.78, cloudBand(cloudUv * 0.9));
  float cloudAmt = deck * mix(0.38, 0.72, uWeatherWetness) * (1.0 - smoothstep(0.75, 1.0, elev));
  sky = mix(sky, uCloudColor, cloudAmt);

  // Coastal mist hugging the ground-level horizon band
  float horizonMist = 1.0 - smoothstep(-0.08, 0.26, ray.y);
  sky = mix(sky, mix(uHazeColor, uSkyHorizon, 0.45), horizonMist * 0.68);

  // Night & rain attenuation
  sky = mix(sky, sky * vec3(0.72, 0.78, 0.84), uWeatherWetness * 0.45);
  sky *= mix(1.0, 0.26, uWeatherNight);

  vec3 emissive = vec3(0.0);
  if (uRisingBlend > 0.5 && ray.y < -0.05) {
    float fissureBand = smoothstep(-0.05, -0.35, ray.y);
    vec3 fissureGlow = vec3(1.0, 0.914, 0.722) * (0.28 * fissureBand);
    sky += fissureGlow;
    emissive = fissureGlow * 0.55;
  }

  // Encoded normal (0.5, 0.5) => sum = 1.0 >= 0.125 so composite.frag strictly skips spaceSky;
  // depth = 0.99 & objectId = 0.0 prevent any Sobel ink edges across the sky.
  outColor = vec4(clamp(sky, 0.0, 1.0), 1.0);
  outNormalDepthId = vec4(0.5, 0.5, 0.99, 0.0);
  outEmissive = vec4(emissive, 0.0);
}
`;

export function isCampaignSurfaceMap(map: RenderMapLike | null | undefined): boolean {
  if (!map || typeof map !== 'object') return false;
  const m = map as CampaignMapHint;
  return Boolean(m.isCampaignMap === true || m.campaign !== undefined || m.terrainFeatures?.campaignAuthored === true);
}

function isValidHorizonState(raw: unknown): raw is HorizonStateId {
  return raw === 'intact' || raw === 'rising' || raw === 'fractured';
}

/**
 * Resolve which horizon render mode is active for a map and optional explicit campaign state.
 * Non-campaign / skirmish maps always resolve to `'fractured'` so the existing skirmish sky,
 * sheared worldRim, orbitalIslands, and shattered homeworld stay untouched.
 */
export function resolveHorizonRenderMode(
  map: RenderMapLike | null | undefined,
  horizonState?: HorizonStateId | null
): HorizonStateId {
  if (!isCampaignSurfaceMap(map)) {
    return SKIRMISH_PRESERVATION_CONTRACT.defaultSkirmishHorizon;
  }
  if (isValidHorizonState(horizonState)) {
    return horizonState;
  }
  const m = map as CampaignMapHint;
  if (isValidHorizonState(m.horizonState)) {
    return m.horizonState;
  }
  if (m.campaign?.specId === 'last-lift' || m.campaign?.missionId === 'last-lift') {
    return SKIRMISH_PRESERVATION_CONTRACT.campaignFractureTransitionHorizon;
  }
  return SKIRMISH_PRESERVATION_CONTRACT.campaignPreFractureHorizon;
}

export function resolveHorizonPassPlan(
  map: RenderMapLike | null | undefined,
  horizonState?: HorizonStateId | null,
  env?: Partial<Pick<EnvUniforms, 'night' | 'wetness' | 'snow'>>
): HorizonPassPlan {
  const campaign = isCampaignSurfaceMap(map);
  const mode = resolveHorizonRenderMode(map, horizonState);
  const spec = HORIZON_SPECS[mode];
  const night = clamp(env?.night ?? 0, 0, 1);
  const wetness = clamp(env?.wetness ?? 0, 0, 1);

  const passes: HorizonPassFlags =
    mode === 'intact'
      ? {
          drawSpaceSky: false,
          drawWorldRim: false,
          drawHomeworld: false,
          drawOrbitalIslands: false,
          drawLivingSurface: true,
          drawAtmosphericSkyDome: true,
          drawRisingFissures: false,
        }
      : mode === 'rising'
        ? {
            drawSpaceSky: true,
            drawWorldRim: false,
            drawHomeworld: false,
            drawOrbitalIslands: false,
            drawLivingSurface: true,
            drawAtmosphericSkyDome: true,
            drawRisingFissures: true,
          }
        : {
            drawSpaceSky: true,
            drawWorldRim: true,
            drawHomeworld: true,
            drawOrbitalIslands: true,
            drawLivingSurface: false,
            drawAtmosphericSkyDome: false,
            drawRisingFissures: false,
          };

  return {
    mode,
    isCampaignMap: campaign,
    spec,
    passes,
    skyPalette: {
      zenithRgb: hexToRgb(spec.skyPalette.zenithHex),
      horizonRgb: hexToRgb(spec.skyPalette.horizonHex),
      hazeRgb: hexToRgb(spec.skyPalette.hazeHex),
      cloudRgb: hexToRgb(spec.skyPalette.cloudHex),
    },
    fog: {
      startWorld: spec.lighting.fogStartWorld * lerp(1.0, 0.78, wetness),
      endWorld: spec.lighting.fogEndWorld * lerp(1.0, 0.82, wetness),
      rainAttenuation: wetness,
      nightFactor: night,
    },
    allowedElements: spec.allowedElements,
    forbiddenElements: spec.forbiddenElements,
    preservesSkirmishView: spec.preservesSkirmishView,
  };
}

export function compareHorizonPassPlans(
  campaignMap: RenderMapLike,
  skirmishMap: RenderMapLike,
  campaignState?: HorizonStateId | null
): {
  readonly campaign: HorizonPassPlan;
  readonly skirmish: HorizonPassPlan;
  readonly disablesAllOrbitalPassesInIntact: boolean;
  readonly preservesAllSkirmishPasses: boolean;
} {
  const campaign = resolveHorizonPassPlan(campaignMap, campaignState);
  const skirmish = resolveHorizonPassPlan(skirmishMap);
  const disablesAllOrbitalPassesInIntact =
    campaign.mode === 'intact' &&
    campaign.passes.drawLivingSurface &&
    campaign.passes.drawAtmosphericSkyDome &&
    !campaign.passes.drawSpaceSky &&
    !campaign.passes.drawWorldRim &&
    !campaign.passes.drawHomeworld &&
    !campaign.passes.drawOrbitalIslands;
  const preservesAllSkirmishPasses =
    skirmish.mode === 'fractured' &&
    skirmish.preservesSkirmishView &&
    skirmish.passes.drawSpaceSky &&
    skirmish.passes.drawWorldRim &&
    skirmish.passes.drawHomeworld &&
    skirmish.passes.drawOrbitalIslands &&
    !skirmish.passes.drawLivingSurface;

  return {
    campaign,
    skirmish,
    disablesAllOrbitalPassesInIntact,
    preservesAllSkirmishPasses,
  };
}

// ============================================================================
// Continuous Living Surface & Rising Fracture Skirt Geometry Builder
// ============================================================================

const SIDE_EDGES: readonly CampaignCardinalEdge[] = ['north', 'east', 'south', 'west'] as const;
const INTACT_RING_DISTANCES = [0, 18, 68, 195, 470, 920] as const;
const RISING_RING_DISTANCES = [0, 5, 24, 95, 280] as const;
const SEGMENTS_PER_SIDE = 48;

function sampleEdgeHeight(map: RenderMapLike | null | undefined, size: number, gx: number, gz: number): number {
  const cx = clamp(Math.round(gx), 0, size);
  const cz = clamp(Math.round(gz), 0, size);
  if (map?.cornerHeights && map.cornerHeights.length >= (size + 1) * (size + 1)) {
    const h = map.cornerHeights[cz * (size + 1) + cx];
    if (Number.isFinite(h)) return h;
  }
  if (map?.heights && map.heights.length >= size * size) {
    const tx = clamp(cx, 0, size - 1);
    const tz = clamp(cz, 0, size - 1);
    const h = map.heights[tz * size + tx];
    if (Number.isFinite(h)) return h;
  }
  return 0;
}

function sampleEdgeBiome(map: RenderMapLike | null | undefined, size: number, gx: number, gz: number): number {
  if (!map?.biomes || map.biomes.length < size * size) return BIOME.CONCRETE;
  const tx = clamp(Math.floor(gx), 0, size - 1);
  const tz = clamp(Math.floor(gz), 0, size - 1);
  return map.biomes[tz * size + tx] ?? BIOME.CONCRETE;
}

function perimeterCoord(side: number, t: number, size: number): { gx: number; gz: number; ox: number; oz: number } {
  const u = t * size;
  if (side === 0) return { gx: u, gz: 0, ox: 0, oz: -1 };
  if (side === 1) return { gx: size, gz: u, ox: 1, oz: 0 };
  if (side === 2) return { gx: size - u, gz: size, ox: 0, oz: 1 };
  return { gx: 0, gz: size - u, ox: -1, oz: 0 };
}

function mixRgb(a: RGB, b: RGB, t: number): RGB {
  const k = clamp(t, 0, 1);
  return [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)];
}

function resolveEdgeStyle(
  outerWorld: CampaignOuterWorldSpec | undefined,
  side: number,
  biome: number
): CampaignOuterEdgeStyle {
  const edge = SIDE_EDGES[side];
  const explicit = outerWorld?.[edge] ?? outerWorld?.defaultStyle;
  if (explicit) return explicit;
  if (biome === BIOME.WATER || biome === BIOME.FORD) return 'water';
  if (biome === BIOME.CLIFF || biome === BIOME.DIRT) return 'slopes';
  return 'receding_city';
}

interface PerimeterStation {
  readonly k: number;
  readonly side: number;
  readonly gx: number;
  readonly gz: number;
  readonly edgeX: number;
  readonly edgeY: number;
  readonly edgeZ: number;
  readonly dirX: number;
  readonly dirZ: number;
}

function samplePerimeterStations(
  map: RenderMapLike | null | undefined,
  size: number,
  worldSize: number
): PerimeterStation[] {
  const halfWorld = worldSize * 0.5;
  const totalSteps = SEGMENTS_PER_SIDE * 4;
  const stations: PerimeterStation[] = [];
  for (let k = 0; k < totalSteps; k++) {
    const side = Math.floor(k / SEGMENTS_PER_SIDE);
    const t = (k % SEGMENTS_PER_SIDE) / SEGMENTS_PER_SIDE;
    const { gx, gz } = perimeterCoord(side, t, size);
    const edgeX = gx * TILE_SIZE;
    const edgeZ = gz * TILE_SIZE;
    const edgeY = sampleEdgeHeight(map, size, gx, gz);
    // Radial direction from map center keeps all 4 corners watertight without creases or overlap.
    const dx = edgeX - halfWorld;
    const dz = edgeZ - halfWorld;
    const radialScale = Math.max(Math.abs(dx), Math.abs(dz), 1);
    stations.push({ k, side, gx, gz, edgeX, edgeY, edgeZ, dirX: dx / radialScale, dirZ: dz / radialScale });
  }
  return stations;
}

function stitchSkirtRings(
  m: MeshBuilder,
  rings: readonly Point3[][],
  buildOpts: (ringIdx: number, stepIdx: number) => MeshBuildOpts,
  flatNormal?: Point3
): void {
  const stepCount = rings[0]?.length ?? 0;
  for (let r = 0; r < rings.length - 1; r++) {
    const inner = rings[r];
    const outer = rings[r + 1];
    for (let k = 0; k < stepCount; k++) {
      const next = (k + 1) % stepCount;
      m.addQuad(inner[k], inner[next], outer[next], outer[k], buildOpts(r, k), flatNormal);
    }
  }
}

function buildIntactSkirtGeometry(
  m: MeshBuilder,
  map: RenderMapLike | null | undefined,
  size: number,
  worldSize: number,
  seed: number
): LivingSurfaceFeatureCounts {
  const spec = HORIZON_SPECS.intact;
  const oceanRgb = hexToRgb(spec.planetAndOcean.oceanHex ?? '#4b635b');
  const polarCapRgb = hexToRgb(spec.planetAndOcean.polarCapHex ?? '#ebf1ef');
  const continentRgb = hexToRgb(spec.planetAndOcean.continentHex ?? '#505964');
  const slopeRgb: RGB = [0.43, 0.37, 0.31];
  const roadRgb: RGB = [0.22, 0.25, 0.3];
  const outerWorld = (map as CampaignMapHint | null | undefined)?.campaign?.outerWorld;
  const waterY = outerWorld?.waterElevation ?? -0.86;
  const stations = samplePerimeterStations(map, size, worldSize);
  const rings: Point3[][] = Array.from({ length: INTACT_RING_DISTANCES.length }, () => []);
  const stepStyles: CampaignOuterEdgeStyle[] = [];

  for (const st of stations) {
    const style = resolveEdgeStyle(outerWorld, st.side, sampleEdgeBiome(map, size, st.gx, st.gz));
    stepStyles.push(style);
    for (let r = 0; r < INTACT_RING_DISTANCES.length; r++) {
      const dist = INTACT_RING_DISTANCES[r];
      const px = st.edgeX + st.dirX * dist;
      const pz = st.edgeZ + st.dirZ * dist;
      let py = st.edgeY;
      if (r > 0) {
        const noise = valueNoise2D(px * 0.008, pz * 0.008, seed + 409) - 0.5;
        if (style === 'water') {
          py = lerp(st.edgeY, waterY + noise * 0.35, clamp(dist / 28, 0, 1));
        } else if (style === 'slopes') {
          const ridge =
            dist < 240 ? 2.4 + Math.min(8.5, dist * 0.032) + noise * 4.5 : lerp(6.0, waterY, (dist - 240) / 680);
          py = lerp(st.edgeY, ridge, clamp(dist / 52, 0, 1));
        } else {
          const urbanShelf =
            dist < 210 ? (outerWorld?.cityElevation ?? 0.26) + noise * 0.55 : lerp(0.2, waterY, (dist - 210) / 710);
          py = lerp(st.edgeY, urbanShelf, clamp(dist / 36, 0, 1));
        }
        // Far outer polar ice-cap band rises gently on the horizon
        if (r === INTACT_RING_DISTANCES.length - 1) {
          py = Math.max(py, waterY + (st.side === 0 || st.side === 3 ? 2.8 : 0.4));
        }
      }
      rings[r].push([px, py, pz]);
    }
  }

  stitchSkirtRings(
    m,
    rings,
    (r, k) => {
      const style = stepStyles[k];
      const side = stations[k].side;
      const isFarSea = r >= 3 || style === 'water';
      const isPolarBand = r === INTACT_RING_DISTANCES.length - 2 && (side === 0 || side === 3 || k % 5 === 0);
      let col: RGB;
      if (isPolarBand) {
        col = mixRgb(oceanRgb, polarCapRgb, side === 0 ? 0.86 : 0.62);
      } else if (isFarSea) {
        col = mixRgb(oceanRgb, continentRgb, r === 0 ? 0.12 : 0.0);
      } else if (style === 'slopes') {
        col = mixRgb(slopeRgb, continentRgb, r * 0.2);
      } else {
        col = k % 4 === 0 ? roadRgb : continentRgb;
      }
      return { color: col, emissive: 0, specHatch: isFarSea && !isPolarBand ? 1.0 : 0.08 };
    },
    [0, 1, 0]
  );

  // Deterministic distant ring-city skyline silhouettes, coastal steam plumes & freight rail spans
  let skylineBlocks = 0;
  let steamPlumes = 0;
  let railSpans = 0;
  const cityMat: MeshBuildOpts = { color: mixRgb(continentRgb, [0.22, 0.27, 0.34], 0.45), emissive: 0, specHatch: 0.1 };
  const railMat: MeshBuildOpts = { color: [0.32, 0.37, 0.43], emissive: 0, specHatch: 0.15 };
  const steamMat: MeshBuildOpts = { color: polarCapRgb, emissive: 0.12, specHatch: 0.0 };

  for (let side = 0; side < 4; side++) {
    const edgeStyle = outerWorld?.[SIDE_EDGES[side]] ?? outerWorld?.defaultStyle ?? 'receding_city';
    for (let i = 0; i < 12; i++) {
      const u = (i + 0.5) / 12;
      const { gx, gz, ox, oz } = perimeterCoord(side, u, size);
      const hRand = hash2D(side * 31 + i, 19, seed);
      const distOut = edgeStyle === 'water' ? 155 + hRand * 160 : 48 + hRand * 145;
      const bx = gx * TILE_SIZE + ox * distOut;
      const bz = gz * TILE_SIZE + oz * distOut;
      const baseY = edgeStyle === 'water' ? waterY : (outerWorld?.cityElevation ?? 0.26);

      // Distant ring-city tower cluster
      const w = 10 + hRand * 14;
      const h = 11 + hash2D(i, side + 71, seed) * 26;
      const d = 10 + hash2D(i + 9, side + 13, seed) * 14;
      m.addBox(bx, baseY + h * 0.5, bz, w, h, d, cityMat);
      skylineBlocks++;

      // Factory steam plume rising above distant neighboring ring-cities
      if (i % 3 === 0) {
        const plumeH = 16 + hRand * 18;
        m.addPrism(bx + ox * 6, baseY + h + plumeH * 0.42, bz + oz * 6, 5, 9 + hRand * 5, 2.2, plumeH, steamMat);
        steamPlumes++;
      }

      // Polar-belt freight rail span along coastal/receding-city approaches
      if (i % 4 === 1) {
        const spanDist = 36 + (i % 2) * 18;
        const rx = gx * TILE_SIZE + ox * spanDist;
        const rz = gz * TILE_SIZE + oz * spanDist;
        const alongX = ox === 0;
        m.addBox(rx, baseY + 3.2, rz, alongX ? 28 : 4.2, 1.3, alongX ? 4.2 : 28, railMat);
        m.addBox(rx, baseY + 1.5, rz, 2.4, 3.2, 2.4, cityMat);
        railSpans++;
      }
    }
  }

  return {
    rings: INTACT_RING_DISTANCES.length - 1,
    skylineBlocks,
    steamPlumes,
    railSpans,
    risingSlabs: 0,
    fissureRibbons: 0,
  };
}

function buildRisingSkirtGeometry(
  m: MeshBuilder,
  map: RenderMapLike | null | undefined,
  size: number,
  worldSize: number,
  seed: number
): LivingSurfaceFeatureCounts {
  const spec = HORIZON_SPECS.rising;
  const continentRgb = hexToRgb(spec.planetAndOcean.continentHex ?? '#3d4551');
  const cloudRgb = hexToRgb(spec.skyPalette.cloudHex);
  const iceRgb = hexToRgb(spec.planetAndOcean.polarCapHex ?? '#dff0f2');
  const fissureRgb = hexToRgb(spec.planetAndOcean.fissureGlowHex ?? '#ffe9b8');
  const vitrixRootRgb: RGB = [0.525, 0.859, 0.388];
  const halfWorld = worldSize * 0.5;
  const stations = samplePerimeterStations(map, size, worldSize);

  // Sheared curb wall descending cleanly with exposed Vitrix root clusters (no settled orbital islands)
  const rings: Point3[][] = Array.from({ length: RISING_RING_DISTANCES.length }, () => []);
  const risingDrops = [0, -9.5, -24, -54, -92] as const;
  for (const st of stations) {
    for (let r = 0; r < RISING_RING_DISTANCES.length; r++) {
      const dist = RISING_RING_DISTANCES[r];
      const jitter = r > 0 ? (hash2D(st.k, r * 17, seed) - 0.5) * 4.5 : 0;
      rings[r].push([st.edgeX + st.dirX * dist, st.edgeY + risingDrops[r] + jitter, st.edgeZ + st.dirZ * dist]);
    }
  }

  stitchSkirtRings(m, rings, (r, k) => {
    const col = r === 0 ? continentRgb : r === 1 ? mixRgb(continentRgb, iceRgb, 0.35) : cloudRgb;
    const isRoot = r === 0 && k % 7 === 0;
    return { color: isRoot ? vitrixRootRgb : col, emissive: isRoot ? 0.35 : 0, specHatch: 0.1 };
  });

  // Staggered rising approach slabs + ascending seawater ice-mist ribbons
  let risingSlabs = 0;
  let fissureRibbons = 0;
  const slabMat: MeshBuildOpts = { color: continentRgb, emissive: 0, specHatch: 0.15 };
  const rootMat: MeshBuildOpts = { color: vitrixRootRgb, emissive: 0.65, specHatch: 0.2 };
  const mistMat: MeshBuildOpts = { color: iceRgb, emissive: 0.25, specHatch: 0 };
  const fissureMat: MeshBuildOpts = { color: fissureRgb, emissive: 1.4, specHatch: 0 };

  for (let side = 0; side < 4; side++) {
    for (let i = 0; i < 6; i++) {
      const u = (i + 0.5) / 6;
      const { gx, gz, ox, oz } = perimeterCoord(side, u, size);
      const r = hash2D(side * 19 + i, 83, seed);
      const distOut = 20 + r * 48;
      const sx = gx * TILE_SIZE + ox * distOut;
      const sz = gz * TILE_SIZE + oz * distOut;
      const sy = -6 - r * 26;
      m.addBox(sx, sy, sz, 16 + r * 10, 4.5, 14 + r * 8, slabMat);
      m.addBox(sx, sy - 3.6, sz, 4.5, 4.2, 4.5, rootMat);
      m.addPrism(sx + ox * 10, sy - 18, sz + oz * 10, 4, 2.2, 6.4, 34, mistMat);
      risingSlabs++;
    }
  }

  // Three ancient polar quarry fissure light ribbons shining from deep below
  for (let axis = 0; axis < 3; axis++) {
    const ang = (axis * Math.PI * 2) / 3 + 0.35;
    const fx = halfWorld + Math.cos(ang) * 290;
    const fz = halfWorld + Math.sin(ang) * 290;
    m.addBox(fx, -138, fz, 540, 2.5, 22, { ...fissureMat, rot: [0, ang, 0] });
    fissureRibbons++;
  }

  return {
    rings: RISING_RING_DISTANCES.length - 1,
    skylineBlocks: 0,
    steamPlumes: 0,
    railSpans: 0,
    risingSlabs,
    fissureRibbons,
  };
}

/**
 * Deterministically build the continuous living-surface horizon geometry for `'intact'` or `'rising'` modes.
 * Returns `null` for `'fractured'` (skirmish uses untouched `worldRim` + `homeworld`).
 */
export function buildLivingSurfaceMesh(
  map: RenderMapLike | null | undefined,
  mode: HorizonStateId
): LivingSurfaceGeometry | null {
  if (mode === 'fractured') return null;

  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const size = map?.size ?? map?.width ?? MAP_SIZE;
  const worldSize = size * TILE_SIZE;
  const seed = map?.seed ?? 34501;
  const builder = new MeshBuilder();

  const featureCounts =
    mode === 'intact'
      ? buildIntactSkirtGeometry(builder, map, size, worldSize, seed)
      : buildRisingSkirtGeometry(builder, map, size, worldSize, seed);

  const skirt = builder.build();
  const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();

  return {
    skirt,
    mode,
    worldSize,
    outerReach: mode === 'intact' ? INTACT_RING_DISTANCES[INTACT_RING_DISTANCES.length - 1] : 280,
    perimeterSamples: SEGMENTS_PER_SIDE * 4,
    buildTimeMs: Math.max(0, t1 - t0),
    featureCounts,
  };
}

// ============================================================================
// Per-Renderer GPU Lifecycle & Thin Facade Hooks
// ============================================================================

interface LivingSurfaceGpuState {
  mode: HorizonStateId;
  mapRef: RenderMapLike | null;
  skirtMesh: GpuMesh | null;
  skirtProg: ProgramLike | null;
  skyProg: ProgramLike | null;
}

const LIVING_SURFACES = new WeakMap<RendererContext, LivingSurfaceGpuState>();

function disposeLivingSurfacePrograms(ctx: RendererContext, state: LivingSurfaceGpuState, dispose: boolean): void {
  if (dispose && !ctx.gl.isContextLost?.()) {
    if (state.skirtMesh) destroyMesh(ctx.gl, state.skirtMesh);
    if (state.skirtProg) releaseProgram(ctx.gl, state.skirtProg);
    if (state.skyProg) releaseProgram(ctx.gl, state.skyProg);
  }
  state.skirtMesh = null;
  state.skirtProg = null;
  state.skyProg = null;
}

export function releaseLivingSurface(ctx: RendererContext, dispose = true): void {
  const existing = LIVING_SURFACES.get(ctx);
  if (existing) {
    disposeLivingSurfacePrograms(ctx, existing, dispose);
    LIVING_SURFACES.delete(ctx);
  }
}

function getEffectiveHorizonState(
  sim: RenderSimulationLike | null | undefined,
  horizonOverride?: HorizonStateId | null
): HorizonStateId | null {
  if (isValidHorizonState(horizonOverride)) return horizonOverride;
  const simHint = sim as CampaignSimHint | null | undefined;
  return isValidHorizonState(simHint?.horizonState) ? simHint.horizonState : null;
}

/**
 * Synchronize living surface vs orbital worldRim/homeworld GPU meshes whenever a map loads or horizon state changes.
 * In `'fractured'` (skirmish default), leaves `worldRim`, `orbitalIslands`, and `homeworld` 100% untouched.
 */
export function syncLivingSurfaceForMap(
  ctx: RendererContext,
  map: RenderMapLike | null,
  horizonOverride?: HorizonStateId | null
): HorizonPassPlan {
  ensureCampaignNonShadowPropsRegistered();
  const plan = resolveHorizonPassPlan(map, horizonOverride, ctx._envUniforms);
  const existing = LIVING_SURFACES.get(ctx);

  if (plan.mode === 'fractured') {
    const wasNonFractured = existing && existing.mode !== 'fractured';
    releaseLivingSurface(ctx, true);
    if (wasNonFractured && map) {
      initWorldRim(ctx, map, [0.405, 0.425, 0.47]);
    }
    return plan;
  }

  // Strictly disable sheared floating slab, orbital islands, and shattered homeworld in intact/rising modes.
  releaseWorldRim(ctx, true);
  releaseHomeworld(ctx, true);

  if (existing && existing.mode === plan.mode && existing.mapRef === map && existing.skirtMesh) {
    return plan;
  }

  if (existing?.skirtMesh && !ctx.gl.isContextLost?.()) {
    destroyMesh(ctx.gl, existing.skirtMesh);
  }

  const built = buildLivingSurfaceMesh(map, plan.mode);
  const skirtMesh = built ? uploadMesh(ctx.gl, built.skirt) : null;

  LIVING_SURFACES.set(ctx, {
    mode: plan.mode,
    mapRef: map,
    skirtMesh,
    skirtProg: existing?.skirtProg ?? null,
    skyProg: existing?.skyProg ?? null,
  });

  return plan;
}

/**
 * Apply campaign horizon atmospheric haze in `'intact'` / `'rising'` modes.
 * Complete no-op on skirmish maps so existing theme haze stays bit-for-bit unchanged.
 */
export function applyLivingSurfaceAtmosphere(
  ctx: RendererContext,
  sim: RenderSimulationLike | null | undefined,
  horizonOverride?: HorizonStateId | null
): HorizonPassPlan {
  const map = sim?.map || ctx.map;
  const effectiveOverride = getEffectiveHorizonState(sim, horizonOverride);
  const plan = resolveHorizonPassPlan(map, effectiveOverride, ctx._envUniforms);

  const existing = LIVING_SURFACES.get(ctx);
  if ((existing?.mode ?? 'fractured') !== plan.mode) {
    syncLivingSurfaceForMap(ctx, map ?? null, effectiveOverride);
  }

  if (plan.mode === 'fractured') {
    return plan;
  }

  const [hr, hg, hb] = plan.skyPalette.hazeRgb;
  const [cr, cg, cb] = plan.skyPalette.cloudRgb;
  const wetness = plan.fog.rainAttenuation;
  const night = plan.fog.nightFactor;
  const nightScale = lerp(1.0, 0.32, night);
  ctx.hazeColor[0] = clamp(lerp(hr, cr * 0.78, wetness * 0.42) * nightScale, 0, 1);
  ctx.hazeColor[1] = clamp(lerp(hg, cg * 0.78, wetness * 0.42) * nightScale, 0, 1);
  ctx.hazeColor[2] = clamp(lerp(hb, cb * 0.78, wetness * 0.42) * nightScale, 0, 1);
  return plan;
}

function ensureLivingSurfacePrograms(ctx: RendererContext, state: LivingSurfaceGpuState): boolean {
  const gl = ctx.gl;
  if (!state.skirtProg) {
    state.skirtProg = acquireProgram(gl, LIVING_SURFACE_SKIRT_VS, LIVING_SURFACE_SKIRT_FS) as ProgramLike;
  }
  if (!state.skyProg) {
    state.skyProg = acquireProgram(gl, LIVING_SURFACE_SKY_VS, LIVING_SURFACE_SKY_FS) as ProgramLike;
  }
  return Boolean(state.skirtProg && state.skyProg);
}

/**
 * Render the Living Surface skirt and atmospheric horizon backdrop into the active G-Buffer.
 * Complete no-op (zero GL calls) on skirmish / `'fractured'` maps.
 */
export function drawLivingSurfacePass(
  ctx: RendererContext,
  sim: RenderSimulationLike | null | undefined,
  camera: CameraLike,
  time: number,
  horizonOverride?: HorizonStateId | null
): HorizonPassPlan {
  const map = sim?.map || ctx.map;
  const effectiveOverride = getEffectiveHorizonState(sim, horizonOverride);
  const plan = resolveHorizonPassPlan(map, effectiveOverride, ctx._envUniforms);
  if (!plan.passes.drawLivingSurface || !ctx.gbuffer) {
    return plan;
  }

  let state = LIVING_SURFACES.get(ctx);
  if (!state || state.mode !== plan.mode || state.mapRef !== map) {
    syncLivingSurfaceForMap(ctx, map ?? null, effectiveOverride);
    state = LIVING_SURFACES.get(ctx);
  }
  if (!state || !state.skirtMesh?.vao || !ensureLivingSurfacePrograms(ctx, state)) {
    return plan;
  }

  const gl = ctx.gl;
  const risingBlend = plan.mode === 'rising' ? 1.0 : 0.0;
  const [zr, zg, zb] = plan.skyPalette.zenithRgb;
  const [hr, hg, hb] = plan.skyPalette.horizonRgb;
  const [ar, ag, ab] = plan.skyPalette.hazeRgb;
  const [cr, cg, cb] = plan.skyPalette.cloudRgb;

  gl.bindFramebuffer(gl.FRAMEBUFFER, ctx.gbuffer.fbo);
  gl.viewport(0, 0, ctx.gbuffer.width, ctx.gbuffer.height);
  gl.enable(gl.DEPTH_TEST);
  gl.depthFunc(gl.LEQUAL);
  gl.disable(gl.BLEND);
  gl.disable(gl.CULL_FACE);

  // 1. Continuous ground/sea/polar-cap/receding-city skirt (depth write ON so closer terrain occludes cleanly)
  const skirtProg = state.skirtProg!;
  const su = skirtProg._uniforms;
  gl.depthMask(true);
  gl.useProgram(skirtProg);
  if (su.uViewProj) gl.uniformMatrix4fv(su.uViewProj, false, camera.viewProj);
  if (su.uView) gl.uniformMatrix4fv(su.uView, false, camera.view);
  if (su.uSunDir) gl.uniform3fv(su.uSunDir, ctx.sunDir);
  if (su.uSunColor) gl.uniform3fv(su.uSunColor, ctx.sunColor);
  if (su.uSkyZenith) gl.uniform3f(su.uSkyZenith, zr, zg, zb);
  if (su.uSkyHorizon) gl.uniform3f(su.uSkyHorizon, hr, hg, hb);
  if (su.uHazeColor) gl.uniform3f(su.uHazeColor, ar, ag, ab);
  if (su.uCloudColor) gl.uniform3f(su.uCloudColor, cr, cg, cb);
  if (su.uFogRange) gl.uniform2f(su.uFogRange, plan.fog.startWorld, plan.fog.endWorld);
  if (su.uWeatherNight) gl.uniform1f(su.uWeatherNight, ctx._envUniforms.night);
  if (su.uWeatherWetness) gl.uniform1f(su.uWeatherWetness, ctx._envUniforms.wetness);
  if (su.uTime) gl.uniform1f(su.uTime, time);
  if (su.uRisingBlend) gl.uniform1f(su.uRisingBlend, risingBlend);
  if (su.uMapWorldSize) gl.uniform1f(su.uMapWorldSize, ctx.mapWorldSize);

  gl.bindVertexArray(state.skirtMesh.vao);
  gl.drawElements(gl.TRIANGLES, state.skirtMesh.indexCount, state.skirtMesh.indexType || gl.UNSIGNED_INT, 0);
  ctx._stats.drawCalls++;
  ctx._stats.triangles += state.skirtMesh.indexCount / 3;

  // 2. Far-depth atmospheric horizon/sky dome covering cleared sky pixels so spaceSky never runs in intact mode
  if (plan.passes.drawAtmosphericSkyDome && ctx.quad?.vao) {
    const skyProg = state.skyProg!;
    const ku = skyProg._uniforms;
    gl.depthMask(false);
    gl.useProgram(skyProg);
    if (ku.uViewProj) gl.uniformMatrix4fv(ku.uViewProj, false, camera.viewProj);
    if (ku.uView) gl.uniformMatrix4fv(ku.uView, false, camera.view);
    if (ku.uSkyZenith) gl.uniform3f(ku.uSkyZenith, zr, zg, zb);
    if (ku.uSkyHorizon) gl.uniform3f(ku.uSkyHorizon, hr, hg, hb);
    if (ku.uHazeColor) gl.uniform3f(ku.uHazeColor, ar, ag, ab);
    if (ku.uCloudColor) gl.uniform3f(ku.uCloudColor, cr, cg, cb);
    if (ku.uWeatherNight) gl.uniform1f(ku.uWeatherNight, ctx._envUniforms.night);
    if (ku.uWeatherWetness) gl.uniform1f(ku.uWeatherWetness, ctx._envUniforms.wetness);
    if (ku.uTime) gl.uniform1f(ku.uTime, time);
    if (ku.uRisingBlend) gl.uniform1f(ku.uRisingBlend, risingBlend);

    gl.bindVertexArray(ctx.quad.vao);
    gl.drawArrays(gl.TRIANGLES, 0, ctx.quad.vertexCount);
    ctx._stats.drawCalls++;
    ctx._stats.triangles += 2;
  }

  gl.depthMask(true);
  gl.enable(gl.CULL_FACE);
  gl.bindVertexArray(null);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);

  return plan;
}

// ============================================================================
// FoW-Pure Campaign Scene Prop Visibility Projection (Zero Simulation Mutation)
// ============================================================================

export function createCampaignPropVisibilityMemory(): CampaignPropVisibilityMemory {
  return { rememberedByTeam: new Map<string, CampaignPropVariantId>() };
}

function resolveFogGridForTeam(
  sim: RenderSimulationLike | null | undefined,
  viewerTeam: number,
  fogOverride?: RenderFogLike | ArrayLike<number> | null
): { data: ArrayLike<number>; size: number } | null {
  const unwrap = (raw: RenderFogLike | ArrayLike<number> | null | undefined) => {
    if (!raw || typeof raw !== 'object') return null;
    if ('grid' in raw && raw.grid && typeof raw.grid.length === 'number' && raw.grid.length > 0) {
      const size = Math.round(Math.sqrt(raw.grid.length)) || MAP_SIZE;
      return { data: raw.grid, size };
    }
    if ('length' in raw && typeof raw.length === 'number' && raw.length > 0) {
      const size = Math.round(Math.sqrt(raw.length)) || MAP_SIZE;
      return { data: raw as ArrayLike<number>, size };
    }
    return null;
  };

  if (fogOverride) return unwrap(fogOverride);
  if (viewerTeam < 0 || !sim) return null;
  const s = sim as CampaignSimHint;
  const localTeam = s.localTeam ?? s.playerTeam ?? 0;
  if (viewerTeam !== localTeam && typeof s.getTeamFog === 'function') {
    const teamFog = unwrap(s.getTeamFog(viewerTeam));
    if (teamFog) return teamFog;
  }
  return unwrap(s.fog) ?? unwrap(s.fogOfWar) ?? unwrap(s.playerFog);
}

function sampleTileFog(grid: { data: ArrayLike<number>; size: number } | null, wx: number, wz: number): number {
  if (!grid) return FOG_VISIBLE;
  const tx = clamp(Math.floor(wx / TILE_SIZE), 0, grid.size - 1);
  const tz = clamp(Math.floor(wz / TILE_SIZE), 0, grid.size - 1);
  return grid.data[tz * grid.size + tx] ?? FOG_UNEXPLORED;
}

/**
 * Project stateful campaign scene props through Fog of War without ever mutating simulation state:
 * - Unexplored (`0`): hidden (or static baseline only if explicitly `surveyedInBriefing`).
 * - Explored (`1`): renders static baseline or last-seen witnessed state while dimmed; NEVER leaks unseen live changes.
 * - Visible (`2`): renders live state and records it in render-local `memory`.
 */
export function projectCampaignPropsForView(
  sim: RenderSimulationLike | null | undefined,
  props: readonly CampaignScenePropInstance[],
  options: CampaignPropProjectionOptions = {}
): ProjectedCampaignProp[] {
  const viewerTeam = options.viewerTeam ?? sim?.localTeam ?? sim?.playerTeam ?? 0;
  const ignoreFog = Boolean(options.ignoreFog) || viewerTeam < 0;
  const fogGrid = ignoreFog ? null : resolveFogGridForTeam(sim, viewerTeam, options.fogOverride);
  const memory = options.memory;
  const map = sim?.map;
  const out: ProjectedCampaignProp[] = [];

  for (let i = 0; i < props.length; i++) {
    const p = props[i];
    const baseline = p.baselineState ?? CAMPAIGN_FAMILY_BASELINE_PROP[p.family];
    const fogLevel = ignoreFog ? FOG_VISIBLE : sampleTileFog(fogGrid, p.x, p.z);
    const memKey = `${viewerTeam}:${p.id}`;

    let resolvedModel: CampaignPropVariantId | null = null;
    let dimmedMemory = false;

    if (fogLevel >= FOG_VISIBLE) {
      resolvedModel = p.liveState;
      memory?.rememberedByTeam.set(memKey, p.liveState);
    } else if (fogLevel === FOG_EXPLORED) {
      resolvedModel = memory?.rememberedByTeam.get(memKey) ?? baseline;
      dimmedMemory = true;
    } else if (p.surveyedInBriefing) {
      // Briefing-surveyed landmarks show only static baseline architecture, never live state updates.
      resolvedModel = baseline;
      dimmedMemory = true;
    }

    if (!resolvedModel) continue;

    const wy =
      p.y !== undefined && Number.isFinite(p.y)
        ? p.y
        : typeof map?.getHeightAt === 'function'
          ? map.getHeightAt(p.x, p.z)
          : 0;
    const spec = CAMPAIGN_PROP_SPECS[resolvedModel];

    out.push({
      id: p.id,
      family: p.family,
      modelId: resolvedModel,
      x: p.x,
      y: wy,
      z: p.z,
      yaw: p.yaw ?? 0,
      scale: p.scale ?? 1.0,
      fogLevel,
      dimmedMemory,
      emissiveScale: dimmedMemory ? 0.35 : 1.0,
      blocksMovement: spec.collision.blocksMovement,
    });
  }

  return out;
}
