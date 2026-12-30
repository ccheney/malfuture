/**
 * Dynamic 24-point-light gathering, day/night & weather environment lighting,
 * directional shadow map frustum, common lighting uniform binding, and shadow depth pass.
 */

import { visibleBridgeSurface } from './bridgeSurface.js';
import { renderX, renderZ, renderGroundY, renderTime } from './motion.js';
import { holeOf } from './blackHole.js';
import { screenRange } from './filmCurve.js';
import { drawTerrainRelief } from './terrainRelief.js';
import { destructionColor } from './destruction.js';
import { getBuildingTrainProgress, getEffectiveBuildingTier } from './buildingAnim.js';
import { buildingLightColor } from './buildingWorkFx.js';
import { isRenderReducedMotion } from './postProcess.js';
import { TILE_SIZE, clamp, lerp, Mat4, Vec3 } from '../math.js';
import { COMMON_LIGHTING_UBO_BINDING, COMMON_LIGHTING_UBO_FLOATS } from '../gl.js';
import {
  PALETTE,
  SOLARPUNK_TERRAIN_PALETTE,
  getActiveColorblindMode,
  getTeamColor,
  hexToRgb,
  isSolarpunkMap,
} from '../../assets/palette.js';
import { WAVE5_LIGHT_EMITTERS } from '../../assets/cityPropsWave5.js';
import { getSceneKitById } from '../../game/map/sceneKits/index.js';
import { INTRO_WAVE_PATH_MAX_POINTS, gradeIntroNight } from '../introTimeline.js';
import { getUnitStealthFade } from '../wave2Renderer.js';
import {
  isEnemySleeperHiddenToViewer,
  isEnemyUnitConcealedToViewer,
  type VisibilityBuildingLike,
  type VisibilitySimLike,
  type VisibilityUnitLike,
} from '../../game/visibilityHelpers.js';
import { SearchlightController, type SearchlightPropLike, type SearchlightUnitLike } from './searchlights.js';
import { forEachRenderablePartMat } from './entityPass.js';
import { drawInstancedPartList, drawSinglePartMesh } from './partBatchPool.js';
import {
  SHADOW_RES,
  MAX_POINT_LIGHTS,
  NON_SHADOW_PROP_TYPES,
  isCityBuildingProp,
  WAVE6_LIGHT_EMITTERS,
  WAVE7_LIGHT_EMITTERS,
  SOLARPUNK_LIGHT_EMITTERS,
  getFactionColors,
  isDeadPropColorStyle,
  type CameraLike,
  type FactionColorSet,
  type ProgramLike,
  type PropInstanceLike,
  type RenderEntityData,
  type RenderFogLike,
  type RenderSimulationLike,
  type RenderableItem,
  type RendererContext,
} from './programsAndBuffers.js';

const INTRO_WAVE_PATH_EMPTY = new Float32Array(INTRO_WAVE_PATH_MAX_POINTS * 4);

interface PointLightCandidate {
  x: number;
  y: number;
  z: number;
  rad: number;
  r: number;
  g: number;
  b: number;
  int: number;
  d2: number;
}

function pushPooledLightSlot<
  T extends { x: number; y: number; z: number; r: number; g: number; b: number; rad: number; d2: number },
>(
  list: T[],
  pool: T[],
  init: () => T,
  x: number,
  y: number,
  z: number,
  r: number,
  g: number,
  b: number,
  rad: number,
  d2: number,
  updateExtra: (slot: T) => void
): void {
  const idx = list.length;
  let slot = pool[idx];
  if (!slot) {
    slot = init();
    pool[idx] = slot;
  } else {
    slot.x = x;
    slot.y = y;
    slot.z = z;
    slot.r = r;
    slot.g = g;
    slot.b = b;
    slot.rad = rad;
    slot.d2 = d2;
    updateExtra(slot);
  }
  list[idx] = slot;
}

export interface CityLightSpec {
  r: number;
  g: number;
  b: number;
  rad: number;
  y: number;
  intensity: number;
}

interface AmbientEmitterLike {
  x?: number;
  y?: number;
  z?: number;
  tx?: number;
  tz?: number;
  r?: number;
  g?: number;
  b?: number;
  color?: string | readonly [number, number, number] | number[];
  rad?: number;
  radius?: number;
  intensity?: number;
  kind?: string;
}

/**
 * Scenery light tiers inside the scenery budget: a scene kit's hero lights (its `dynamic`
 * lights, at most two per kit) win a slot first; every other scenery light (props, ambient
 * emitters, tunnels, portals) competes by distance alone, as before #84.
 */
export const SCENERY_LIGHT_PRIORITY = {
  SCENERY: 0,
  HERO: 1,
} as const;

/** Sort scenery light candidates by descending priority tier, then ascending squared distance. */
export function compareSceneryLightPriority(
  a: { priority?: number; d2: number },
  b: { priority?: number; d2: number }
): number {
  const pa = a.priority ?? 0;
  const pb = b.priority ?? 0;
  if (pa !== pb) return pb - pa;
  return a.d2 - b.d2;
}

export interface SceneSiteFrameLike {
  yaw?: number;
  rule?: unknown;
}

export interface SceneSiteFrame {
  fx: number;
  fz: number;
  rx: number;
  rz: number;
}

/**
 * The local frame `composeSceneKits` places a kit's parts in, recovered from the stored site.
 * Placed kits face `(sin yaw, cos yaw)` with right `(-fz, fx)`. Rule kits snap to one of two
 * axes and use the mirrored right vector `(fz, -fx)`.
 */
export function resolveSceneSiteFrame(site: SceneSiteFrameLike): SceneSiteFrame {
  const yaw = Number.isFinite(site.yaw) ? (site.yaw as number) : 0;
  if (site.rule) {
    const alongX = yaw > 1.0 && yaw < 2.2;
    const fx = alongX ? 1 : 0;
    const fz = alongX ? 0 : 1;
    return { fx, fz, rx: fz, rz: -fx };
  }
  const fx = Math.sin(yaw);
  const fz = Math.cos(yaw);
  return { fx, fz, rx: -fz, rz: fx };
}

export interface SceneKitHeroLight {
  x: number;
  z: number;
  yOffset: number;
  r: number;
  g: number;
  b: number;
  radius: number;
  intensity: number;
  /** Id of the site prop the light belongs to; the light goes out with it. */
  propId?: number;
}

interface HeroLightSiteLike extends SceneSiteFrameLike {
  kitId?: string;
  state?: string;
  tx?: number;
  tz?: number;
  x?: number;
  z?: number;
  propIds?: ReadonlyArray<number>;
}

/**
 * Derive each scene kit's hero lights (its `dynamic` lights, at most two per kit) from the map's
 * scene sites and the kit definitions. Abandoned sites have none. These lights are not stored in
 * `map.ambientEmitters`, which holds emitters only.
 */
export function resolveSceneSiteAnchor(site: {
  x?: number;
  z?: number;
  tx?: number;
  tz?: number;
  state?: string;
  yaw?: number;
  rule?: unknown;
}): SceneSiteFrame & { siteX: number; siteZ: number; stateScale: number } {
  const siteX = site.x ?? ((site.tx ?? 0) + 0.5) * TILE_SIZE;
  const siteZ = site.z ?? ((site.tz ?? 0) + 0.5) * TILE_SIZE;
  const { fx, fz, rx, rz } = resolveSceneSiteFrame(site);
  const stateScale = site.state === 'ruined' ? 0.35 : 1.0;
  return { siteX, siteZ, stateScale, fx, fz, rx, rz };
}

export function collectSceneKitHeroLights(
  sites: ReadonlyArray<HeroLightSiteLike | null | undefined> | null | undefined,
  getKit: (kitId: string) => SceneKitLightSource | null | undefined
): SceneKitHeroLight[] {
  const out: SceneKitHeroLight[] = [];
  if (!Array.isArray(sites)) return out;
  for (let i = 0; i < sites.length; i++) {
    const site = sites[i];
    if (!site || !site.kitId || site.state === 'abandoned') continue;
    const kit = getKit(site.kitId);
    if (!kit || !Array.isArray(kit.lights)) continue;
    const { siteX, siteZ, stateScale, fx, fz, rx, rz } = resolveSceneSiteAnchor(site);
    const propId = Array.isArray(site.propIds) && site.propIds.length > 0 ? site.propIds[0] : undefined;
    let added = 0;
    for (let li = 0; li < kit.lights.length && added < 2; li++) {
      const l = kit.lights[li];
      if (!l || !l.dynamic) continue;
      const color = typeof l.color === 'string' ? hexToRgb(l.color) : null;
      out.push({
        x: siteX + (rx * l.dx + fx * l.dz) * TILE_SIZE,
        z: siteZ + (rz * l.dx + fz * l.dz) * TILE_SIZE,
        yOffset: Number.isFinite(l.y) ? (l.y as number) : 1.8,
        r: color && Number.isFinite(color[0]) ? color[0] : 1.0,
        g: color && Number.isFinite(color[1]) ? color[1] : 0.68,
        b: color && Number.isFinite(color[2]) ? color[2] : 0.24,
        radius: Number.isFinite(l.radius) ? l.radius : 10.5,
        intensity: (Number.isFinite(l.intensity) ? l.intensity : 0.78) * stateScale,
        ...(propId !== undefined ? { propId } : {}),
      });
      added++;
    }
  }
  return out;
}

export interface SceneKitLightSource {
  lights: ReadonlyArray<{
    dx: number;
    dz: number;
    y?: number;
    color?: string;
    radius: number;
    intensity: number;
    dynamic?: boolean;
  }>;
}

const CAMPAIGN_LAMP_SERVICE_RGB = hexToRgb('#fff3cf');
const CAMPAIGN_LAMP_ANSWERING_RGB = hexToRgb('#7eeeff');

const PROP_LIGHT_EMITTERS: Record<string, CityLightSpec> = {
  ...WAVE5_LIGHT_EMITTERS,
  ...WAVE6_LIGHT_EMITTERS,
  ...WAVE7_LIGHT_EMITTERS,
  ...SOLARPUNK_LIGHT_EMITTERS,
  campaign_home_ironbloom: { r: 1, g: 0.35, b: 0.12, rad: 17, y: 5.5, intensity: 1.28 },
  campaign_home_glassbone: { r: 0.21, g: 0.74, b: 1, rad: 16, y: 5.1, intensity: 1.34 },
  campaign_home_chitin: { r: 0.25, g: 0.89, b: 1, rad: 17, y: 5.8, intensity: 1.46 },
  campaign_home_aurelia: { r: 1, g: 0.84, b: 0.45, rad: 17, y: 4.8, intensity: 1.2 },
  campaign_home_rustborn: { r: 1, g: 0.51, b: 0.18, rad: 15, y: 4.1, intensity: 1.27 },
  campaign_site_castingBed: { r: 1, g: 0.29, b: 0.05, rad: 9, y: 1.7, intensity: 0.73 },
  campaign_site_dispensary: { r: 0.18, g: 0.95, b: 0.82, rad: 7, y: 3.3, intensity: 0.68 },
  campaign_site_streetEye: { r: 0.36, g: 0.65, b: 1, rad: 7, y: 3.6, intensity: 0.71 },
  campaign_site_nurseryPod: { r: 0.55, g: 1, b: 0.31, rad: 7.5, y: 2.1, intensity: 0.73 },
  campaign_site_heliostat: { r: 1, g: 0.78, b: 0.38, rad: 8, y: 2.51, intensity: 0.73 },
  campaign_site_roadKitchen: { r: 1, g: 0.45, b: 0.15, rad: 7, y: 2.2, intensity: 0.65 },
  campaign_site_bellCradle: { r: 0.25, g: 0.88, b: 1, rad: 8, y: 2.2, intensity: 0.76 },
  campaign_lamp_service_lit: {
    r: CAMPAIGN_LAMP_SERVICE_RGB[0],
    g: CAMPAIGN_LAMP_SERVICE_RGB[1],
    b: CAMPAIGN_LAMP_SERVICE_RGB[2],
    rad: 10.5,
    y: 2.05,
    intensity: 0.86,
  },
  campaign_lamp_cut_answering: {
    r: CAMPAIGN_LAMP_ANSWERING_RGB[0],
    g: CAMPAIGN_LAMP_ANSWERING_RGB[1],
    b: CAMPAIGN_LAMP_ANSWERING_RGB[2],
    rad: 9.8,
    y: 2.05,
    intensity: 0.78,
  },
  streetLamp: { r: 1.0, g: 0.78, b: 0.38, rad: 10.5, y: 2.3, intensity: 0.82 },
  holoBillboard: { r: 0.3, g: 0.94, b: 1.0, rad: 10.5, y: 2.2, intensity: 0.78 },
  neonBillboardStack: { r: 1.0, g: 0.42, b: 0.78, rad: 12.0, y: 3.0, intensity: 0.85 },
  holoMall: { r: 0.34, g: 0.88, b: 1.0, rad: 13.0, y: 3.0, intensity: 0.75 },
  vertSignTower: { r: 1.0, g: 0.56, b: 0.24, rad: 12.5, y: 3.6, intensity: 0.76 },
  nightMarketBazaar: { r: 1.0, g: 0.72, b: 0.26, rad: 11.5, y: 1.6, intensity: 0.88 },
  holoMonument: { r: 0.32, g: 0.94, b: 1.0, rad: 11.5, y: 2.5, intensity: 0.8 },
  ramenArcade: { r: 1.0, g: 0.62, b: 0.25, rad: 11.0, y: 1.8, intensity: 0.8 },
  transitArcade: { r: 0.35, g: 0.88, b: 1.0, rad: 11.5, y: 2.0, intensity: 0.76 },
};

/**
 * Indices of the props whose type carries a point light. Built once per prop list, so the
 * per-frame pick is by distance over a fixed set. A lamp that falls stays listed and gives no light.
 */
export function buildLitPropIndex(props: ReadonlyArray<PropInstanceLike | null | undefined>): Int32Array {
  const idx: number[] = [];
  for (let i = 0; i < props.length; i++) {
    const p = props[i];
    if (p && PROP_LIGHT_EMITTERS[p.type]) idx.push(i);
  }
  return Int32Array.from(idx);
}

/**
 * Resolve the point-light emitter spec for a static map prop, suppressing destroyed props
 * and dead-style (DEAD_COLOR_STYLE === 10) abandoned props.
 */
export function resolveStaticPropPointLight(prop: PropInstanceLike | null | undefined): CityLightSpec | null {
  if (!prop || prop.state === 'destroyed' || isDeadPropColorStyle(prop.colorStyle)) return null;
  return PROP_LIGHT_EMITTERS[prop.type] ?? null;
}

/**
 * Register or override static prop point-light emitter specs (extensible for Wave 6+ props).
 */
export function registerPropLightEmitters(emitters: Record<string, CityLightSpec>): void {
  for (const [key, spec] of Object.entries(emitters)) {
    if (key && spec) {
      PROP_LIGHT_EMITTERS[key] = spec;
    }
  }
}

interface CityLightCandidate extends CityLightSpec {
  x: number;
  z: number;
  d2: number;
  priority: number;
}

interface CrystalLightCandidate {
  wx: number;
  wy: number;
  wz: number;
  scale: number;
  type: number;
  score: number;
}

interface LitPropIndexCache {
  props: ReadonlyArray<PropInstanceLike>;
  length: number;
  indices: Int32Array;
}

interface HeroLightCache {
  sites: ReadonlyArray<HeroLightSiteLike> | undefined;
  props: ReadonlyArray<PropInstanceLike>;
  lights: SceneKitHeroLight[];
  propById: Map<number, PropInstanceLike>;
}

interface PointLightPools {
  bldgPool: PointLightCandidate[];
  bldgList: PointLightCandidate[];
  objPool: PointLightCandidate[];
  objList: PointLightCandidate[];
  cityPool: CityLightCandidate[];
  cityList: CityLightCandidate[];
  envPool: Array<{ x: number; z: number }>;
  envCount: number;
  crystalPool: CrystalLightCandidate[];
  crystalList: CrystalLightCandidate[];
}

const UBO_IDENTITY_MAT4 = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);

export const lightingMethods = {
  _isWorldVisible(
    this: RendererContext,
    sim: RenderSimulationLike | null | undefined,
    wx: number,
    wz: number
  ): boolean {
    const fog = sim?.fog && !Array.isArray(sim.fog) && !ArrayBuffer.isView(sim.fog) ? (sim.fog as RenderFogLike) : null;
    return this.ignoreFog || !fog?.isWorldVisible || fog.isWorldVisible(wx, wz);
  },

  _isFriendlyTeam(this: RendererContext, sim: RenderSimulationLike | null | undefined, teamId: number): boolean {
    const playerTeam = sim?.localTeam ?? sim?.playerTeam ?? 0;
    if (teamId === playerTeam) return true;
    if (typeof sim?.isEnemyTeam === 'function') {
      return !sim.isEnemyTeam(playerTeam, teamId);
    }
    const pAll = sim?.teams?.[playerTeam]?.allianceTeam as number | undefined;
    const oAll = sim?.teams?.[teamId]?.allianceTeam as number | undefined;
    if (pAll !== undefined && oAll !== undefined) {
      return pAll === oAll;
    }
    return false;
  },

  _getEntityTeamColors(
    this: RendererContext,
    sim: RenderSimulationLike | null | undefined,
    entity: RenderEntityData | { team?: number; faction?: string } | null
  ): FactionColorSet {
    const teamId = entity?.team ?? 0;
    const teams = Array.isArray(sim?.teams) ? sim.teams : [];
    const teamObj = teams[teamId] || null;
    const defaultFaction = teamId === 1 ? 'glassbone' : teamId === 2 ? 'chitin' : 'ironbloom';
    const rawFaction = entity && 'faction' in entity && typeof entity.faction === 'string' ? entity.faction : undefined;
    const faction =
      rawFaction || (typeof teamObj?.faction === 'string' ? teamObj.faction : undefined) || defaultFaction;

    const holder = this as {
      _teamColorSim?: unknown;
      _teamColorTeamsLen?: number;
      _teamColorMode?: string;
      _teamColorByTeam?: Array<FactionColorSet | undefined>;
      _teamColorByKey?: Map<string, FactionColorSet>;
    };
    // The colour-vision mode is part of the key, so switching it mid-match recolours the battlefield.
    const colorMode = getActiveColorblindMode();
    if (
      holder._teamColorSim !== sim ||
      holder._teamColorTeamsLen !== teams.length ||
      holder._teamColorMode !== colorMode
    ) {
      holder._teamColorSim = sim;
      holder._teamColorTeamsLen = teams.length;
      holder._teamColorMode = colorMode;
      holder._teamColorByTeam = [];
      holder._teamColorByKey = new Map();
    }

    if (!rawFaction && teamId >= 0) {
      const cached = holder._teamColorByTeam![teamId];
      if (cached) return cached;
    }

    const isTwoPlayerDistinct =
      teams.length <= 2 &&
      (teams.length < 2 || (teams[0]?.faction || 'ironbloom') !== (teams[1]?.faction || 'glassbone'));

    let result: FactionColorSet;
    // Faction colours only in Standard mode: the colour-vision modes use their team presets, as the
    // HUD and minimap do.
    if (colorMode === 'normal' && isTwoPlayerDistinct && teamId <= 1) {
      result = getFactionColors(faction);
    } else {
      const tc = getTeamColor((typeof teamObj?.colorIndex === 'number' ? teamObj.colorIndex : undefined) ?? teamId);
      result = {
        primary: tc.primary,
        secondary: tc.secondary,
        accent: tc.accent,
        glow: tc.glow || tc.secondary,
      };
    }

    if (!rawFaction && teamId >= 0) {
      holder._teamColorByTeam![teamId] = result;
    }
    return result;
  },

  _isBuildingExplored(
    this: RendererContext,
    sim: RenderSimulationLike | null | undefined,
    tx: number,
    tz: number,
    w: number,
    h: number
  ): boolean {
    const fog = sim?.fog && !Array.isArray(sim.fog) && !ArrayBuffer.isView(sim.fog) ? (sim.fog as RenderFogLike) : null;
    if (this.ignoreFog || !fog) return true;
    if (typeof fog.isFootprintExplored === 'function') {
      return fog.isFootprintExplored(tx, tz, w, h);
    }
    if (typeof fog.isExplored === 'function') {
      for (let dz = 0; dz < h; dz++) {
        for (let dx = 0; dx < w; dx++) {
          if (fog.isExplored(tx + dx, tz + dz)) return true;
        }
      }
      return false;
    }
    return true;
  },

  /**
   * Steps the searchlight controller once per frame, before the point lights are gathered, so the
   * light pools can add light this frame. Tracking only picks units the local team can see:
   * friendly units, or visible enemies that are not concealed. Render-only.
   */
  _stepSearchlights(
    this: RendererContext,
    sim: RenderSimulationLike | null | undefined,
    camera: CameraLike,
    dt: number,
    alpha = 1
  ): void {
    const holder = this as { _searchlights?: SearchlightController };
    let ctl = holder._searchlights;
    if (!ctl) {
      ctl = new SearchlightController();
      holder._searchlights = ctl;
    }
    ctl.step({
      props: this.staticProps as unknown as readonly SearchlightPropLike[],
      units: (sim?.units || null) as unknown as readonly SearchlightUnitLike[] | null,
      dt,
      alpha,
      level: this.perfRelief?.level ?? 0,
      night: this._envUniforms?.night ?? 0,
      camX: camera.targetX ?? 0,
      camZ: camera.targetZ ?? 0,
      bounds: this._ambientCullBounds ?? null,
      isExplored: (wx, wz) =>
        this.ignoreFog || this._isBuildingExplored(sim, Math.floor(wx / TILE_SIZE), Math.floor(wz / TILE_SIZE), 1, 1),
      isVisible: (wx, wz) => this._isWorldVisible(sim, wx, wz),
      canTrack: (u, wx, wz) => {
        const localTeam = sim?.localTeam ?? sim?.playerTeam ?? 0;
        const visSim = sim as unknown as VisibilitySimLike | null | undefined;
        return (
          this._isFriendlyTeam(sim, Number(u.team ?? 0)) ||
          (this._isWorldVisible(sim, wx, wz) &&
            !isEnemyUnitConcealedToViewer(u as unknown as VisibilityUnitLike, visSim, localTeam, this.ignoreFog) &&
            (this.ignoreFog || getUnitStealthFade(u, sim) <= 0))
        );
      },
      sampleHeight: (wx, wz) => this.sampleTerrainHeight(wx, wz),
    });
  },

  _gatherPointLights(
    this: RendererContext,
    sim: RenderSimulationLike | null | undefined,
    camera: CameraLike,
    alpha = 1
  ): void {
    const posRad = this._pointLightPosRad;
    const colInt = this._pointLightColor;
    let count = 0;

    const pushLight = (
      x: number,
      y: number,
      z: number,
      radius: number,
      r: number,
      g: number,
      b: number,
      intensity: number
    ): void => {
      if (count >= MAX_POINT_LIGHTS) return;
      if (
        !Number.isFinite(x) ||
        !Number.isFinite(y) ||
        !Number.isFinite(z) ||
        !Number.isFinite(radius) ||
        !Number.isFinite(intensity) ||
        radius <= 0 ||
        intensity <= 0
      ) {
        return;
      }
      const o = count * 4;
      posRad[o] = x;
      posRad[o + 1] = y;
      posRad[o + 2] = z;
      posRad[o + 3] = radius;
      colInt[o] = clamp(Number.isFinite(r) ? r : 0, 0, 4);
      colInt[o + 1] = clamp(Number.isFinite(g) ? g : 0, 0, 4);
      colInt[o + 2] = clamp(Number.isFinite(b) ? b : 0, 0, 4);
      colInt[o + 3] = clamp(intensity, 0, 8);
      count++;
    };

    // Priority 0: Tactical cursor flashlight spotlight (injected before Priority 1 so it survives light caps)
    const cursorLight = this._cursorLight;
    if (cursorLight && cursorLight.intensity > 0.01) {
      const groundY = Number.isFinite(cursorLight.worldY)
        ? cursorLight.worldY
        : this.sampleTerrainHeight(cursorLight.worldX, cursorLight.worldZ);
      const night = this._envUniforms?.night || 0;
      const wetness = this._envUniforms?.wetness || 0;
      const cursorBoost = (0.52 + night * 0.48 + wetness * 0.2) * cursorLight.intensity;
      pushLight(cursorLight.worldX, groundY + 1.4, cursorLight.worldZ, 12.0, 0.38, 0.84, 0.98, cursorBoost);
    }

    const hole = holeOf(this);
    if (hole && hole.open > 0.02) {
      const flicker = hole.still ? 1 : 0.92 + 0.08 * Math.sin(hole.clock * 17);
      pushLight(hole.x, hole.y, hole.z, hole.reach * 2.7, 1, 0.62, 0.5, 4.6 * hole.open * flicker);
    }

    // Priority 1: explicit simulation dynamic lights + active explosion/prism FX (culled off-screen)
    const cullBounds = this._ambientCullBounds;
    const simLights = sim?.lights || [];
    for (let i = 0; i < simLights.length && count < MAX_POINT_LIGHTS; i++) {
      const l = simLights[i];
      if (!l) continue;
      const rad = l.radius ?? 9.0;
      if (
        cullBounds &&
        (l.x + rad < cullBounds.minX ||
          l.x - rad > cullBounds.maxX ||
          l.z + rad < cullBounds.minZ ||
          l.z - rad > cullBounds.maxZ)
      ) {
        continue;
      }
      if (!this._isWorldVisible(sim, l.x, l.z)) continue;
      const fade = clamp((l.life ?? 1) / Math.max(0.01, l.maxLife ?? 1), 0, 1);
      pushLight(l.x, l.y ?? 1.2, l.z, rad, l.r ?? 0.5, l.g ?? 1.0, l.b ?? 0.6, (l.intensity ?? 2.0) * fade);
    }

    const effects = sim?.effects || sim?.fx || [];
    for (let i = 0; i < effects.length && count < MAX_POINT_LIGHTS; i++) {
      const fx = effects[i];
      if (!fx) continue;
      const kind = fx.kind || fx.type;
      if (
        kind === 'explosion' ||
        kind === 'crystalDetonate' ||
        kind === 'voltaic_burst' ||
        kind === 'voltaic' ||
        kind === 'prism' ||
        kind === 'catalyst_beam' ||
        kind === 'capture' ||
        fx.light
      ) {
        const fxX = fx.x ?? 0;
        const fxZ = fx.z ?? 0;
        const isCatalyst = kind === 'catalyst_beam';
        const rad = isCatalyst
          ? (fx.radius ?? 14.0) * 1.4
          : (fx.radius ?? (fx.big ? 11.0 : 7.0)) * (fx.destruction && fx.destruction !== 'building' ? 2.1 : 1);
        if (
          cullBounds &&
          (fxX + rad < cullBounds.minX ||
            fxX - rad > cullBounds.maxX ||
            fxZ + rad < cullBounds.minZ ||
            fxZ - rad > cullBounds.maxZ)
        ) {
          continue;
        }
        if (!this._isWorldVisible(sim, fxX, fxZ)) continue;
        const life = fx.life ?? 1.0;
        const maxLife = fx.maxLife ?? 1.0;
        const fade = clamp(life / Math.max(0.01, maxLife), 0, 1);
        const isVoltaic =
          kind === 'crystalDetonate' ||
          kind === 'voltaic_burst' ||
          kind === 'voltaic' ||
          kind === 'prism' ||
          kind === 'catalyst_beam' ||
          kind === 'capture' ||
          fx.blastProfile === 'crystal_vitrix' ||
          fx.blastProfile === 'emp_plasma';
        const c =
          fx.destruction || (kind === 'voltaic_burst' && fx.variant !== undefined)
            ? destructionColor(fx)
            : isVoltaic
              ? PALETTE.vitrix.voltaicGlow
              : PALETTE.fx.explosionOrange;
        const isThermo = fx.blastProfile === 'fuel_thermobaric';
        pushLight(
          fxX,
          (fx.y ?? this.sampleTerrainHeight(fxX, fxZ)) + (isCatalyst ? 3.5 : 1.2),
          fxZ,
          rad,
          c[0],
          c[1],
          c[2],
          fade * (isCatalyst ? 3.2 : isThermo ? 2.6 : fx.big ? 2.2 : 1.4)
        );
      }
    }

    const cx = camera.targetX ?? 0;
    const cz = camera.targetZ ?? 0;
    const nightBoost = 1.0 + (this._envUniforms?.night || 0) * 0.72 + (this._envUniforms?.wetness || 0) * 0.25;

    const lHolder = this as {
      _pointLightPools?: PointLightPools;
      _litPropIndex?: LitPropIndexCache;
      _heroLightCache?: HeroLightCache;
    };
    let pools = lHolder._pointLightPools;
    if (!pools) {
      pools = {
        bldgPool: [],
        bldgList: [],
        objPool: [],
        objList: [],
        cityPool: [],
        cityList: [],
        envPool: [],
        envCount: 0,
        crystalPool: [],
        crystalList: [],
      };
      lHolder._pointLightPools = pools;
    }

    // Priority 2: Illuminated player buildings near camera
    const bldgs = sim?.buildings || [];
    const bldgLights = pools.bldgList;
    const bldgPool = pools.bldgPool;
    bldgLights.length = 0;
    const pushBldgLight = (
      x: number,
      y: number,
      z: number,
      r: number,
      g: number,
      b: number,
      rad: number,
      int: number,
      d2: number
    ): void => {
      pushPooledLightSlot(
        bldgLights,
        bldgPool,
        () => ({ x, y, z, r, g, b, rad, int, d2 }),
        x,
        y,
        z,
        r,
        g,
        b,
        rad,
        d2,
        (slot) => {
          slot.int = int;
        }
      );
    };
    const simTime = renderTime(sim, alpha);
    const still = isRenderReducedMotion(this);
    const localTeam = sim?.localTeam ?? sim?.playerTeam ?? 0;
    const visSim = sim as unknown as VisibilitySimLike | null | undefined;
    for (let i = 0; i < bldgs.length; i++) {
      const b = bldgs[i];
      if (!b || (b.hp ?? 0) <= 0 || b.poweredOff || (b.empTimer ?? 0) > 0) continue;
      const buildProg = b.buildProgress ?? 1;
      if (buildProg < 0.25) continue;
      if (isEnemySleeperHiddenToViewer(b as unknown as VisibilityBuildingLike, visSim, localTeam, this.ignoreFog)) {
        continue;
      }
      const bx = b.x ?? 0;
      const bz = b.z ?? 0;
      if (!this._isWorldVisible(sim, bx, bz)) continue;
      const d2 = (bx - cx) * (bx - cx) + (bz - cz) * (bz - cz);
      if (d2 > 54 * 54) continue;
      const by = b.y ?? 0;
      const teamState = sim?.teams?.[b.team ?? 0];
      const lowPower = Boolean(b.lowPower || teamState?.lowPower);
      const powerMult = lowPower
        ? 0.35 + 0.1 * Math.sin(simTime * 13.7 + i * 2.3) * Math.sin(simTime * 5.3 + i)
        : buildProg < 0.99
          ? 0.4 + 0.6 * buildProg
          : 1.0;
      const light = buildingLightColor(b.faction || teamState?.faction || 'ironbloom');
      if (b.type === 'factory' || b.type === 'droidbay' || b.type === 'helipad') {
        const p = getBuildingTrainProgress(b, sim);
        if (p < 0.12 || p > 0.83 || buildProg < 1) continue;
        // The moving workpiece throws a pool of reflected light on the lane and gantry.
        const ramp = clamp(Math.min(p - 0.12, 0.83 - p) * 9, 0, 1);
        const pulse = still ? 1 : 1 + 0.22 * Math.sin(simTime * 14 + i * 3.7);
        const travel = b.type === 'factory' ? 1.2 * Math.sin((p - 0.12) * 4.4) - 0.48 : 0.52;
        const yaw = typeof b.yaw === 'number' ? b.yaw : 0;
        pushBldgLight(
          bx + Math.sin(yaw) * travel,
          by + (b.type === 'helipad' ? 2.5 : 1.5),
          bz + Math.cos(yaw) * travel,
          light[0],
          light[1],
          light[2],
          5.4,
          2.45 * ramp * pulse * powerMult,
          d2
        );
      } else if (b.type === 'yard')
        pushBldgLight(
          bx,
          by + 2 + getEffectiveBuildingTier(b) * 0.86,
          bz,
          light[0],
          light[1],
          light[2],
          15,
          0.85 * powerMult,
          d2
        );
      else if (b.type === 'power' || b.type === 'reactor' || b.type === 'geotap')
        pushBldgLight(bx, by + 2.45, bz, light[0], light[1], light[2], 11, 0.85 * powerMult, d2);
      else if (
        (b.type === 'tech' && teamState?.queues?.research?.length) ||
        (b.type === 'extractor' && b.processingActive)
      )
        pushBldgLight(bx, by + 3, bz, light[0], light[1], light[2], 8, 1.2 * powerMult, d2);
      else if (b.type === 'refinery') pushBldgLight(bx, by + 3.2, bz, 0.36, 1.0, 0.56, 12.0, 0.72 * powerMult, d2);
      else if (b.type === 'obelisk' || b.type === 'emptower' || b.type === 'aegis_dome')
        pushBldgLight(bx, by + 4.2, bz, 0.55, 0.72, 1.0, 13.0, 0.9 * powerMult, d2);
      else if (b.type === 'artillery') pushBldgLight(bx, by + 3.6, bz, 1.0, 0.68, 0.28, 12.0, 0.78 * powerMult, d2);
      else if (b.type === 'wonder' || b.type === 'superweapon')
        pushBldgLight(bx, by + 6.0, bz, light[0], light[1], light[2], 18.0, 1.15 * powerMult, d2);
    }
    bldgLights.sort((a, b) => a.d2 - b.d2);
    for (let i = 0; i < bldgLights.length && count < 11; i++) {
      const bl = bldgLights[i];
      pushLight(bl.x, bl.y, bl.z, bl.rad, bl.r, bl.g, bl.b, bl.int * nightBoost);
    }

    // Priority 2b: Leviathan bioluminescent illumination field point lights
    const leviUnits = sim?.units || [];
    const leviInt = (1.18 + 0.12 * Math.sin(simTime * 2.1)) * nightBoost;
    const bridge = visibleBridgeSurface(sim, this.ignoreFog);
    for (let i = 0; i < leviUnits.length && count < MAX_POINT_LIGHTS; i++) {
      const u = leviUnits[i];
      if (!u || (u.hp ?? 0) <= 0 || (u.empTimer ?? 0) > 0 || (u.type !== 'leviathan' && !u.isLeviathan)) continue;
      const ux = renderX(u, alpha);
      const uz = renderZ(u, alpha);
      if (
        !this._isFriendlyTeam(sim, u.team ?? 0) &&
        (!this._isWorldVisible(sim, u.x ?? ux, u.z ?? uz) ||
          isEnemyUnitConcealedToViewer(u as unknown as VisibilityUnitLike, visSim, localTeam, this.ignoreFog))
      ) {
        continue;
      }
      if (!this._isWorldVisible(sim, ux, uz)) continue;
      const d2 = (ux - cx) * (ux - cx) + (uz - cz) * (uz - cz);
      if (d2 > 58 * 58) continue;
      const uTeam = u.team ?? 0;
      const isEnemy = Boolean(sim?.isEnemyTeam?.(localTeam, uTeam) ?? uTeam !== localTeam);
      const lr = isEnemy ? 0.52 : 0.14;
      const lg = isEnemy ? 0.4 : 0.92;
      const lb = 1.0;
      const uy = renderGroundY(u, ux, uz, this.sampleTerrainHeight(ux, uz), bridge);
      pushLight(ux, uy + 2.6, uz, 15.5, lr, lg, lb, leviInt);
    }

    // Priority 3: Active map objectives & hazards near camera
    const objLights = pools.objList;
    const objPool = pools.objPool;
    objLights.length = 0;
    const pushObjLight = (
      x: number,
      y: number,
      z: number,
      rad: number,
      r: number,
      g: number,
      b: number,
      int: number,
      d2: number
    ): void => {
      const idx = objLights.length;
      let slot = objPool[idx];
      if (!slot) {
        slot = { x, y, z, rad, r, g, b, int, d2 };
        objPool[idx] = slot;
      } else {
        slot.x = x;
        slot.y = y;
        slot.z = z;
        slot.rad = rad;
        slot.r = r;
        slot.g = g;
        slot.b = b;
        slot.int = int;
        slot.d2 = d2;
      }
      objLights[idx] = slot;
    };
    const relicsList = sim?.relics?.relics || [];
    for (let i = 0; i < relicsList.length; i++) {
      const r = relicsList[i];
      if (!r || r.socketBuildingId || (r.carrierId != null && sim?.legends?.bound(r.carrierId))) continue;
      if (!this._isWorldVisible(sim, r.x, r.z)) continue;
      const dx = r.x - cx;
      const dz = r.z - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 < 56 * 56) pushObjLight(r.x, (r.y ?? 0) + 1.8, r.z, 12.5, 0.3, 0.96, 1.0, 1.0, d2);
    }
    const sacredSites = sim?.worldMechanics?.sacredSites || [];
    for (let i = 0; i < sacredSites.length; i++) {
      const s = sacredSites[i];
      if (!s || !this._isWorldVisible(sim, s.x, s.z)) continue;
      const dx = s.x - cx;
      const dz = s.z - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 < 56 * 56) pushObjLight(s.x, (s.y ?? 0) + 2.4, s.z, 13.5, 1.0, 0.78, 0.28, 0.95, d2);
    }
    const geoVents = sim?.hazards?.geoVents || [];
    for (let i = 0; i < geoVents.length; i++) {
      const gv = geoVents[i];
      if (!gv || !this._isWorldVisible(sim, gv.x, gv.z)) continue;
      const dx = gv.x - cx;
      const dz = gv.z - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 < 48 * 48) pushObjLight(gv.x, (gv.y ?? 0) + 1.2, gv.z, 11.0, 1.0, 0.44, 0.14, 0.85, d2);
    }
    const cryoLeaks = sim?.hazards?.cryoLeaks || [];
    for (let i = 0; i < cryoLeaks.length; i++) {
      const cl = cryoLeaks[i];
      if (!cl || cl.sealed || !this._isWorldVisible(sim, cl.x, cl.z)) continue;
      const dx = cl.x - cx;
      const dz = cl.z - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 < 48 * 48) pushObjLight(cl.x, (cl.y ?? 0) + 1.0, cl.z, 10.0, 0.34, 0.88, 1.0, 0.78, d2);
    }
    const streetTransformers = sim?.hazards?.streetTransformers || [];
    for (let i = 0; i < streetTransformers.length; i++) {
      const st = streetTransformers[i];
      if (!st || st.destroyed || !this._isWorldVisible(sim, st.x, st.z)) continue;
      const dx = st.x - cx;
      const dz = st.z - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 < 48 * 48) pushObjLight(st.x, (st.y ?? 0) + 1.8, st.z, 10.5, 0.35, 0.82, 1.0, 0.82, d2);
    }
    objLights.sort((a, b) => a.d2 - b.d2);
    for (let i = 0; i < objLights.length && count < 15; i++) {
      const ol = objLights[i];
      pushLight(ol.x, ol.y, ol.z, ol.rad, ol.r, ol.g, ol.b, ol.int * nightBoost);
    }

    // Priority 3b: searchlight ground pools. The controller already capped them by perf tier
    // (none at relief level 3+) and kept only pools on visible ground.
    const slPools = (this as { _searchlights?: SearchlightController })._searchlights?.poolLights;
    if (slPools) {
      for (let i = 0; i < slPools.length && count < MAX_POINT_LIGHTS - 4; i++) {
        const sp = slPools[i];
        pushLight(sp.x, sp.y, sp.z, sp.radius, sp.r, sp.g, sp.b, sp.intensity);
      }
    }

    // Priority 4: Scene-kit hero lights first, then ambientEmitters, tunnels, edge portals and lit static props by distance
    const cityPropLights = pools.cityList;
    const cityPool = pools.cityPool;
    cityPropLights.length = 0;
    const pushCityLight = (
      x: number,
      y: number,
      z: number,
      r: number,
      g: number,
      b: number,
      rad: number,
      intensity: number,
      d2: number,
      priority: number
    ): void => {
      pushPooledLightSlot(
        cityPropLights,
        cityPool,
        () => ({ x, y, z, r, g, b, rad, intensity, d2, priority }),
        x,
        y,
        z,
        r,
        g,
        b,
        rad,
        d2,
        (slot) => {
          slot.intensity = intensity;
          slot.priority = priority;
        }
      );
    };

    const activeMap = sim?.map || this.map;
    const ambientEmitters = (activeMap as { ambientEmitters?: AmbientEmitterLike[] } | null | undefined)
      ?.ambientEmitters;
    if (Array.isArray(ambientEmitters)) {
      for (let i = 0; i < ambientEmitters.length; i++) {
        const ae = ambientEmitters[i];
        if (!ae) continue;
        const ax = ae.x ?? (ae.tx !== undefined ? (ae.tx + 0.5) * TILE_SIZE : undefined);
        const az = ae.z ?? (ae.tz !== undefined ? (ae.tz + 0.5) * TILE_SIZE : undefined);
        if (ax === undefined || az === undefined || !Number.isFinite(ax) || !Number.isFinite(az)) continue;
        const d2 = (ax - cx) * (ax - cx) + (az - cz) * (az - cz);
        if (d2 > 48 * 48) continue;
        if (!this._isWorldVisible(sim, ax, az)) continue;
        const warm = ae.kind === 'warm' || ae.kind === 'flare' || ae.kind === 'beacon';
        const parsedColor =
          typeof ae.color === 'string' ? hexToRgb(ae.color) : Array.isArray(ae.color) ? ae.color : null;
        const r =
          typeof parsedColor?.[0] === 'number' && Number.isFinite(parsedColor[0])
            ? parsedColor[0]
            : (ae.r ?? (warm ? 1.0 : 0.28));
        const g =
          typeof parsedColor?.[1] === 'number' && Number.isFinite(parsedColor[1])
            ? parsedColor[1]
            : (ae.g ?? (warm ? 0.62 : 0.92));
        const b =
          typeof parsedColor?.[2] === 'number' && Number.isFinite(parsedColor[2])
            ? parsedColor[2]
            : (ae.b ?? (warm ? 0.22 : 1.0));
        const ay = ae.y ?? this.sampleTerrainHeight(ax, az) + 1.8;
        pushCityLight(
          ax,
          ay,
          az,
          r,
          g,
          b,
          ae.rad ?? ae.radius ?? 10.5,
          ae.intensity ?? 0.78,
          d2,
          SCENERY_LIGHT_PRIORITY.SCENERY
        );
      }
    }

    const tunnels = activeMap?.tunnels;
    if (Array.isArray(tunnels)) {
      const pushTunnelPortal = (tx: number | undefined, tz: number | undefined): void => {
        if (typeof tx !== 'number' || typeof tz !== 'number') return;
        const ex = (tx + 0.5) * TILE_SIZE;
        const ez = (tz + 0.5) * TILE_SIZE;
        const d2 = (ex - cx) * (ex - cx) + (ez - cz) * (ez - cz);
        if (d2 <= 48 * 48 && this._isWorldVisible(sim, ex, ez)) {
          pushCityLight(
            ex,
            this.sampleTerrainHeight(ex, ez) + 2.4,
            ez,
            1.0,
            0.6,
            0.2,
            10.5,
            0.76,
            d2,
            SCENERY_LIGHT_PRIORITY.SCENERY
          );
        }
      };
      for (let i = 0; i < tunnels.length; i++) {
        const tun = tunnels[i];
        if (!tun) continue;
        pushTunnelPortal(tun.ax, tun.az);
        pushTunnelPortal(tun.bx, tun.bz);
      }
    }

    const edgePortals = activeMap?.edgePortals;
    if (Array.isArray(edgePortals)) {
      for (let i = 0; i < edgePortals.length; i++) {
        const ep = edgePortals[i];
        if (!ep) continue;
        const ex = typeof ep.x === 'number' ? ep.x : typeof ep.tx === 'number' ? (ep.tx + 0.5) * TILE_SIZE : undefined;
        const ez = typeof ep.z === 'number' ? ep.z : typeof ep.tz === 'number' ? (ep.tz + 0.5) * TILE_SIZE : undefined;
        if (ex === undefined || ez === undefined || !Number.isFinite(ex) || !Number.isFinite(ez)) continue;
        const d2 = (ex - cx) * (ex - cx) + (ez - cz) * (ez - cz);
        if (d2 > 48 * 48) continue;
        if (!this._isWorldVisible(sim, ex, ez)) continue;
        const ey = this.sampleTerrainHeight(ex, ez) + 2.5;
        pushCityLight(ex, ey, ez, 0.36, 0.88, 1.0, 11.5, 0.82, d2, SCENERY_LIGHT_PRIORITY.SCENERY);
      }
    }

    // Scene-kit hero lights, derived from the scene sites and kit definitions once per map.
    // A hero light goes out with its site's nucleus prop; dynamic lights only show on visible tiles.
    const sProps = this.staticProps || [];
    const sites = (activeMap as { sceneSites?: ReadonlyArray<HeroLightSiteLike> } | null | undefined)?.sceneSites;
    let heroCache = lHolder._heroLightCache;
    if (!heroCache || heroCache.sites !== sites || heroCache.props !== sProps) {
      const propById = new Map<number, PropInstanceLike>();
      for (let i = 0; i < sProps.length; i++) {
        const p = sProps[i] as (PropInstanceLike & { id?: number }) | undefined;
        if (p && typeof p.id === 'number') propById.set(p.id, p);
      }
      heroCache = {
        sites,
        props: sProps,
        lights: collectSceneKitHeroLights(sites, getSceneKitById),
        propById,
      };
      lHolder._heroLightCache = heroCache;
    }
    for (let i = 0; i < heroCache.lights.length; i++) {
      const hl = heroCache.lights[i];
      const d2 = (hl.x - cx) * (hl.x - cx) + (hl.z - cz) * (hl.z - cz);
      if (d2 > 48 * 48) continue;
      if (hl.propId !== undefined) {
        const owner = heroCache.propById.get(hl.propId);
        if (owner && (owner.state === 'destroyed' || isDeadPropColorStyle(owner.colorStyle))) continue;
      }
      if (!this._isWorldVisible(sim, hl.x, hl.z)) continue;
      pushCityLight(
        hl.x,
        this.sampleTerrainHeight(hl.x, hl.z) + hl.yOffset,
        hl.z,
        hl.r,
        hl.g,
        hl.b,
        hl.radius,
        hl.intensity,
        d2,
        SCENERY_LIGHT_PRIORITY.HERO
      );
    }

    // Static prop lights: every lit prop in range, from an index built once per prop list, so a
    // still camera picks the same lamps on every frame.
    let litIndex = lHolder._litPropIndex;
    if (!litIndex || litIndex.props !== sProps || litIndex.length !== sProps.length) {
      litIndex = { props: sProps, length: sProps.length, indices: buildLitPropIndex(sProps) };
      lHolder._litPropIndex = litIndex;
    }
    const litIndices = litIndex.indices;
    for (let k = 0; k < litIndices.length; k++) {
      const p = sProps[litIndices[k]];
      if (!p) continue;
      const px = p.x ?? 0;
      const pz = p.z ?? 0;
      const d2 = (px - cx) * (px - cx) + (pz - cz) * (pz - cz);
      if (d2 > 46 * 46) continue;
      const spec = resolveStaticPropPointLight(p);
      if (!spec || !this._isWorldVisible(sim, px, pz)) continue;
      pushCityLight(
        px,
        (p.y ?? 0) + spec.y,
        pz,
        spec.r,
        spec.g,
        spec.b,
        spec.rad,
        spec.intensity,
        d2,
        SCENERY_LIGHT_PRIORITY.SCENERY
      );
    }

    const rawMaxEnvLights = this.perfRelief?.maxEnvLights;
    const maxEnvLights =
      rawMaxEnvLights !== null && rawMaxEnvLights !== undefined && Number.isFinite(rawMaxEnvLights)
        ? Math.max(0, Math.floor(rawMaxEnvLights))
        : 14;

    cityPropLights.sort(compareSceneryLightPriority);
    const minEnvLightDist2 = 8.0 * 8.0;
    const acceptedEnvPool = pools.envPool;
    let acceptedEnvCount = 0;
    let envLightsAdded = 0;
    for (let i = 0; i < cityPropLights.length && envLightsAdded < maxEnvLights && count < MAX_POINT_LIGHTS - 4; i++) {
      const cl = cityPropLights[i];
      let tooClose = false;
      for (let j = 0; j < acceptedEnvCount; j++) {
        const dx = cl.x - acceptedEnvPool[j].x;
        const dz = cl.z - acceptedEnvPool[j].z;
        if (dx * dx + dz * dz < minEnvLightDist2) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) continue;
      let slot = acceptedEnvPool[acceptedEnvCount];
      if (!slot) {
        slot = { x: cl.x, z: cl.z };
        acceptedEnvPool[acceptedEnvCount] = slot;
      } else {
        slot.x = cl.x;
        slot.z = cl.z;
      }
      acceptedEnvCount++;
      pushLight(cl.x, cl.y, cl.z, cl.rad, cl.r, cl.g, cl.b, cl.intensity * nightBoost);
      envLightsAdded++;
    }

    // Priority 5: Brightest crystal clusters closest to camera target
    const candidates = pools.crystalList;
    const crystalPool = pools.crystalPool;
    const addCrystalLights = (buf: Float32Array, bufCount: number): void => {
      if (bufCount <= 0 || count >= MAX_POINT_LIGHTS) return;
      candidates.length = 0;
      const step = Math.max(1, Math.floor(bufCount / 40));
      for (let i = 0; i < bufCount; i += step) {
        const o = i * 8;
        const wx = buf[o];
        const wy = buf[o + 1];
        const wz = buf[o + 2];
        const scale = buf[o + 3];
        const type = buf[o + 6];
        const d2 = (wx - cx) * (wx - cx) + (wz - cz) * (wz - cz);
        if (d2 < 38 * 38) {
          const idx = candidates.length;
          let slot = crystalPool[idx];
          if (!slot) {
            slot = { wx, wy, wz, scale, type, score: d2 - scale * 40 };
            crystalPool[idx] = slot;
          } else {
            slot.wx = wx;
            slot.wy = wy;
            slot.wz = wz;
            slot.scale = scale;
            slot.type = type;
            slot.score = d2 - scale * 40;
          }
          candidates[idx] = slot;
        }
      }
      candidates.sort((a, b) => a.score - b.score);
      for (let i = 0; i < candidates.length && count < MAX_POINT_LIGHTS; i++) {
        const k = candidates[i];
        const c = k.type > 0.5 ? PALETTE.vitrix.voltaicGlow : PALETTE.vitrix.viridianGlow;
        pushLight(k.wx, k.wy + 1.0, k.wz, 6.2 + k.scale * 2.2, c[0], c[1], c[2], 0.42 * k.scale * nightBoost);
      }
    };
    addCrystalLights(this._voltaicInstData, this.voltaicInstCount);
    addCrystalLights(this.crystalInstData, this.viridianInstCount);

    this._pointLightCount = count;
  },

  _getShadowHalfSpan(this: RendererContext, camera: CameraLike | null | undefined): number {
    const camH = camera?.height ?? 48.0;
    // Concentrate texels at inspection distance. Keep the full tactical view
    // covered, including the far corners on wide screens and off-screen casters.
    const aspect = (camera as { aspect?: number } | undefined)?.aspect ?? 16 / 9;
    const margin = clamp((38.4 - camH) * 0.2, 0, 5);
    const closeFit = camH * Math.max(1.25, 0.6 * aspect + 0.17) + margin;
    return clamp(Math.min(closeFit, Math.max(48, camH * 1.25)), 8, 128);
  },

  _updateLightMatrix(this: RendererContext, camera: CameraLike | null | undefined): void {
    const halfSpan = this._getShadowHalfSpan(camera as CameraLike);
    const texelWorld = (halfSpan * 2.0) / SHADOW_RES;

    const cx = camera?.targetX ?? this.mapWorldSize * 0.5;
    const cz = camera?.targetZ ?? this.mapWorldSize * 0.5;

    this._lightTarget[0] = cx;
    this._lightTarget[1] = 0;
    this._lightTarget[2] = cz;

    const dist = Math.max(96.0, halfSpan * 1.75);
    this._lightEye[0] = cx + this.sunDir[0] * dist;
    this._lightEye[1] = this.sunDir[1] * dist;
    this._lightEye[2] = cz + this.sunDir[2] * dist;

    Mat4.lookAt(this._lightView, this._lightEye, this._lightTarget, this._lightUp);
    // Snap translation in light-view XY to exact shadow texel increments so panning never shimmers shadows.
    this._lightView[12] = Math.round(this._lightView[12] / texelWorld) * texelWorld;
    this._lightView[13] = Math.round(this._lightView[13] / texelWorld) * texelWorld;

    Mat4.ortho(this._lightProj, -halfSpan, halfSpan, -halfSpan, halfSpan, 5.0, Math.max(180.0, dist * 2.4));
    Mat4.multiply(this._lightViewProj, this._lightProj, this._lightView);
  },

  _updateEnvironmentLighting(this: RendererContext, sim: RenderSimulationLike | null | undefined): void {
    const dn = sim?.dayNight;
    const isSolarpunk = isSolarpunkMap(sim?.map || this.map);
    (this as { _solarpunkMode?: boolean })._solarpunkMode = isSolarpunk;
    const t = dn && dn.enabled !== false ? (dn.timeOfDay ?? (isSolarpunk ? 0.34 : 0.28)) : isSolarpunk ? 0.34 : 0.28;
    const w = sim?.weather;
    const wEnabled = w && w.enabled !== false;

    const elev = Math.cos((t - 0.35) * Math.PI * 2);
    // Night blend: 0 during bright day (t ~ 0.28..0.34), smooth ramp to 1 at dusk/midnight/predawn (e.g. t=0.04 -> 1.0)
    const night = clamp((-elev + 0.16) / 0.52, 0, 1);
    const nightSmooth = gradeIntroNight(night * night * (3 - 2 * night), this._introDayGrade);
    // Dawn/Dusk twilight warmth around solar horizon crossing (elev ~ 0)
    const twilight = clamp(1 - Math.abs(elev) / 0.42, 0, 1) * (1 - nightSmooth * 0.45);

    // Sun sweeps East -> Overhead -> West during day; moonlight holds high directional key at night
    const sunAz = (t - 0.35) * Math.PI * 2;
    const dayX = 0.65 * Math.cos(sunAz * 0.65) + 0.22 * Math.sin(sunAz);
    const dayY = Math.max(0.32, 0.36 + 0.46 * Math.max(0, elev));
    const dayZ = 0.34;
    const nightX = -0.45;
    const nightY = 0.72;
    const nightZ = 0.52;
    this.sunDir[0] = lerp(dayX, nightX, nightSmooth);
    this.sunDir[1] = lerp(dayY, nightY, nightSmooth);
    this.sunDir[2] = lerp(dayZ, nightZ, nightSmooth);
    Vec3.normalize(this.sunDir, this.sunDir);

    const overcast = wEnabled
      ? clamp((w.precipIntensity || 0) * 0.45 + (w.type === 'windstorm' ? 0.22 : 0), 0, 0.62)
      : 0;
    const snowHazeBoost = (wEnabled ? w.snowDepth || 0 : 0) * 0.18 * (1 - nightSmooth * 0.7);

    if (isSolarpunk) {
      // Golden-morning daylight -> breathable indigo-teal & warm amber-lantern twilight
      // Strictly gated on Solarpunk maps so cyberpunk maps stay pixel-identical.
      const spDaySun: readonly [number, number, number] = [1.06, 0.98, 0.86];
      const spNightSun: readonly [number, number, number] = [0.46, 0.5, 0.56];
      const spDayAmb: readonly [number, number, number] = [0.44, 0.56, 0.68];
      const spNightAmb: readonly [number, number, number] = [0.2, 0.32, 0.4];
      const spDayShad: readonly [number, number, number] = [0.24, 0.32, 0.44];
      const spNightShad: readonly [number, number, number] = [0.16, 0.24, 0.32];
      const spDayHaze = SOLARPUNK_TERRAIN_PALETTE.dayHaze;
      const spNightHaze = SOLARPUNK_TERRAIN_PALETTE.twilightHaze;

      const sr = lerp(spDaySun[0], spNightSun[0], nightSmooth) + twilight * 0.22 + nightSmooth * 0.04;
      const sg = lerp(spDaySun[1], spNightSun[1], nightSmooth) + twilight * 0.04;
      const sb = lerp(spDaySun[2], spNightSun[2], nightSmooth) - twilight * 0.14;
      const sunDim = 1.0 - overcast * 0.38;
      this.sunColor[0] = clamp(sr * sunDim, 0.18, 1.35);
      this.sunColor[1] = clamp(sg * sunDim, 0.2, 1.35);
      this.sunColor[2] = clamp(sb * lerp(sunDim, 1.0, 0.25), 0.22, 1.35);

      this.skyAmbient[0] = clamp(
        lerp(spDayAmb[0], spNightAmb[0], nightSmooth) * (1.0 - overcast * 0.18) + twilight * 0.1,
        0,
        1
      );
      this.skyAmbient[1] = clamp(
        lerp(spDayAmb[1], spNightAmb[1], nightSmooth) * (1.0 - overcast * 0.15) + twilight * 0.04,
        0,
        1
      );
      this.skyAmbient[2] = clamp(
        lerp(spDayAmb[2], spNightAmb[2], nightSmooth) * (1.0 - overcast * 0.1) - twilight * 0.02,
        0,
        1
      );

      this.shadowTint[0] = lerp(spDayShad[0], spNightShad[0], nightSmooth);
      this.shadowTint[1] = lerp(spDayShad[1], spNightShad[1], nightSmooth);
      this.shadowTint[2] = lerp(spDayShad[2], spNightShad[2], nightSmooth);

      this.hazeColor[0] = clamp(
        lerp(spDayHaze[0], spNightHaze[0], nightSmooth) + twilight * 0.16 + snowHazeBoost,
        0,
        1
      );
      this.hazeColor[1] = clamp(
        lerp(spDayHaze[1], spNightHaze[1], nightSmooth) + twilight * 0.08 + snowHazeBoost,
        0,
        1
      );
      this.hazeColor[2] = clamp(
        lerp(spDayHaze[2], spNightHaze[2], nightSmooth) + twilight * 0.02 + snowHazeBoost * 1.1,
        0,
        1
      );
    } else {
      const baseSun = PALETTE.sunLight;
      const baseAmb = PALETTE.skyAmbient;
      const baseShad = PALETTE.shadowTint;
      const baseHaze = PALETTE.haze;

      // Warm dawn/dusk sun -> balanced nocturnal moonlight (non-icy)
      const sr = lerp(baseSun[0], 0.35, nightSmooth) + twilight * 0.24;
      const sg = lerp(baseSun[1], 0.4, nightSmooth) - twilight * 0.04;
      const sb = lerp(baseSun[2], 0.52, nightSmooth) - twilight * 0.22;
      const sunDim = 1.0 - overcast * 0.48;
      this.sunColor[0] = clamp(sr * sunDim, 0.12, 1.35);
      this.sunColor[1] = clamp(sg * sunDim, 0.14, 1.35);
      this.sunColor[2] = clamp(sb * lerp(sunDim, 1.0, 0.25), 0.18, 1.35);

      this.skyAmbient[0] = clamp(lerp(baseAmb[0], 0.22, nightSmooth) * (1.0 - overcast * 0.25) + twilight * 0.1, 0, 1);
      this.skyAmbient[1] = clamp(lerp(baseAmb[1], 0.25, nightSmooth) * (1.0 - overcast * 0.2) + twilight * 0.03, 0, 1);
      this.skyAmbient[2] = clamp(lerp(baseAmb[2], 0.33, nightSmooth) - twilight * 0.04, 0, 1);

      this.shadowTint[0] = lerp(baseShad[0], 0.17, nightSmooth);
      this.shadowTint[1] = lerp(baseShad[1], 0.19, nightSmooth);
      this.shadowTint[2] = lerp(baseShad[2], 0.26, nightSmooth);

      this.hazeColor[0] = clamp(lerp(baseHaze[0], 0.07, nightSmooth) + twilight * 0.14 + snowHazeBoost, 0, 1);
      this.hazeColor[1] = clamp(lerp(baseHaze[1], 0.09, nightSmooth) + twilight * 0.05 + snowHazeBoost, 0, 1);
      this.hazeColor[2] = clamp(lerp(baseHaze[2], 0.14, nightSmooth) + twilight * 0.01 + snowHazeBoost * 1.15, 0, 1);
    }

    this._envUniforms.snow = wEnabled ? w.snowDepth || 0 : w?.snowDepth || 0;
    this._envUniforms.wetness = wEnabled ? w.wetness || 0 : w?.wetness || 0;
    this._envUniforms.night = nightSmooth;
    this._envUniforms.lightning = wEnabled ? w.lightningFlash || 0 : 0;
    const expEnv = this.expansionRenderer?.getEnvironmentOverrides?.(sim);
    this._envUniforms.disasterReentry = expEnv?.disasterReentry || 0;
    this._envUniforms.ionStorm = expEnv?.ionStorm || 0;
    this._envUniforms.acidLevelOffset = expEnv?.acidLevelOffset || 0;
  },

  _initCommonLightingUbo(this: RendererContext): void {
    const gl = this.gl;
    if (!gl || typeof gl.createBuffer !== 'function' || gl.UNIFORM_BUFFER === undefined) return;
    if (!this._commonLightingData || this._commonLightingData.length !== COMMON_LIGHTING_UBO_FLOATS) {
      this._commonLightingData = new Float32Array(COMMON_LIGHTING_UBO_FLOATS);
    }
    const buf = gl.createBuffer();
    if (!buf) return;
    gl.bindBuffer(gl.UNIFORM_BUFFER, buf);
    gl.bufferData(gl.UNIFORM_BUFFER, this._commonLightingData.byteLength, gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.UNIFORM_BUFFER, null);
    this._commonLightingUbo = buf;
    this._uboSyncedSeq = -1;
  },

  _syncCommonLightingUbo(this: RendererContext, camera: CameraLike | null | undefined, time: number): boolean {
    const gl = this.gl;
    const ubo = this._commonLightingUbo;
    const d = this._commonLightingData;
    if (!ubo || !d || !gl || gl.UNIFORM_BUFFER === undefined || typeof gl.bindBufferBase !== 'function') {
      return false;
    }

    const seq = this._frameRenderSeq || 0;
    const range = screenRange(this);
    const glowCeiling = this.gbuffer?.floatHdr ? 4 : 1;
    const disableSsr = this.perfRelief?.enableWetCurbSsr === false;
    const ignoreFog = Boolean(this.ignoreFog);
    const spHolder = this as { _solarpunkMode?: boolean; _uboSyncedSolarpunk?: boolean };
    const solarpunk = Boolean(spHolder._solarpunkMode ?? isSolarpunkMap(this.map));

    const needsUpload =
      seq === 0 ||
      this._uboSyncedSeq !== seq ||
      this._uboSyncedCam !== (camera ?? null) ||
      this._uboSyncedTime !== time ||
      this._uboSyncedIgnoreFog !== ignoreFog ||
      this._uboSyncedRange !== range ||
      this._uboSyncedGlowCeiling !== glowCeiling ||
      this._uboSyncedDisableSsr !== disableSsr ||
      spHolder._uboSyncedSolarpunk !== solarpunk;

    if (needsUpload) {
      d.set(camera?.viewProj || UBO_IDENTITY_MAT4, 0);
      d.set(camera?.view || UBO_IDENTITY_MAT4, 16);
      d.set(this._lightViewProj || UBO_IDENTITY_MAT4, 32);

      const sunDir = this.sunDir;
      d[48] = sunDir[0];
      d[49] = sunDir[1];
      d[50] = sunDir[2];
      d[51] = this.mapWorldSize;

      const sunCol = this.sunColor;
      d[52] = sunCol[0];
      d[53] = sunCol[1];
      d[54] = sunCol[2];
      d[55] = ignoreFog ? 1.0 : 0.0;

      const skyAmb = this.skyAmbient;
      d[56] = skyAmb[0];
      d[57] = skyAmb[1];
      d[58] = skyAmb[2];
      d[59] = time;

      const shTint = this.shadowTint;
      d[60] = shTint[0];
      d[61] = shTint[1];
      d[62] = shTint[2];
      d[63] = this.graphics?.shadows ? 1.0 : 0.0;

      const inkCol = this.inkColor;
      d[64] = inkCol[0];
      d[65] = inkCol[1];
      d[66] = inkCol[2];
      d[67] = this._envUniforms.snow;

      const fogTint = this.fogExploredTint;
      d[68] = fogTint[0];
      d[69] = fogTint[1];
      d[70] = fogTint[2];
      d[71] = this._envUniforms.wetness;

      const hazeCol = this.hazeColor;
      d[72] = hazeCol[0];
      d[73] = hazeCol[1];
      d[74] = hazeCol[2];
      d[75] = this._envUniforms.night;

      const eye = camera?.eye;
      d[76] = eye ? eye[0] : 0;
      d[77] = eye ? eye[1] : 0;
      d[78] = eye ? eye[2] : 0;
      d[79] = this._envUniforms.lightning;

      d[80] = this._envUniforms.disasterReentry || 0;
      d[81] = this._envUniforms.ionStorm || 0;
      d[82] = this._envUniforms.acidLevelOffset || 0;
      d[83] = glowCeiling;

      d[84] = range;
      d[85] = disableSsr ? 1.0 : 0.0;
      d[86] = this._pointLightCount;
      d[87] = solarpunk ? 1.0 : 0.0;

      d.set(this._pointLightPosRad, 88);
      d.set(this._pointLightColor, 184);

      gl.bindBuffer(gl.UNIFORM_BUFFER, ubo);
      gl.bufferData(gl.UNIFORM_BUFFER, d.byteLength, gl.STREAM_DRAW);
      gl.bufferSubData(gl.UNIFORM_BUFFER, 0, d);
      gl.bindBuffer(gl.UNIFORM_BUFFER, null);
      gl.bindBufferBase(gl.UNIFORM_BUFFER, COMMON_LIGHTING_UBO_BINDING, ubo);

      this._uboSyncedSeq = seq;
      this._uboSyncedCam = camera ?? null;
      this._uboSyncedTime = time;
      this._uboSyncedIgnoreFog = ignoreFog;
      this._uboSyncedRange = range;
      this._uboSyncedGlowCeiling = glowCeiling;
      this._uboSyncedDisableSsr = disableSsr;
      spHolder._uboSyncedSolarpunk = solarpunk;
    }

    return true;
  },

  _bindCommonLightingUniforms(this: RendererContext, program: ProgramLike, camera: CameraLike, time: number): void {
    const gl = this.gl;
    const u = program._uniforms;

    const uboActive = Boolean(program._hasCommonLightingUbo && this._syncCommonLightingUbo?.(camera, time));
    if (!uboActive) {
      if (u.uViewProj && camera?.viewProj) gl.uniformMatrix4fv(u.uViewProj, false, camera.viewProj);
      if (u.uView && camera?.view) gl.uniformMatrix4fv(u.uView, false, camera.view);
      if (u.uLightViewProj) gl.uniformMatrix4fv(u.uLightViewProj, false, this._lightViewProj);

      if (u.uSunDir) gl.uniform3fv(u.uSunDir, this.sunDir);
      if (u.uSunColor) gl.uniform3fv(u.uSunColor, this.sunColor);
      if (u.uSkyAmbient) gl.uniform3fv(u.uSkyAmbient, this.skyAmbient);
      if (u.uShadowTint) gl.uniform3fv(u.uShadowTint, this.shadowTint);
      if (u.uInkColor) gl.uniform3fv(u.uInkColor, this.inkColor);
      if (u.uFogExploredTint) gl.uniform3fv(u.uFogExploredTint, this.fogExploredTint);
      if (u.uHazeColor) gl.uniform3fv(u.uHazeColor, this.hazeColor);
      if (u.uCameraPos && camera?.eye) gl.uniform3fv(u.uCameraPos, camera.eye);

      if (u.uMapWorldSize) gl.uniform1f(u.uMapWorldSize, this.mapWorldSize);
      if (u.uIgnoreFog) gl.uniform1f(u.uIgnoreFog, this.ignoreFog ? 1.0 : 0.0);
      if (u.uTime) gl.uniform1f(u.uTime, time);
      if (u.uShadowEnabled) gl.uniform1f(u.uShadowEnabled, this.graphics.shadows ? 1.0 : 0.0);
      if (u.uWeatherSnow) gl.uniform1f(u.uWeatherSnow, this._envUniforms.snow);
      if (u.uWeatherWetness) gl.uniform1f(u.uWeatherWetness, this._envUniforms.wetness);
      if (u.uWeatherNight) gl.uniform1f(u.uWeatherNight, this._envUniforms.night);
      if (u.uWeatherLightning) gl.uniform1f(u.uWeatherLightning, this._envUniforms.lightning);
      if (u.uDisasterReentry) gl.uniform1f(u.uDisasterReentry, this._envUniforms.disasterReentry || 0);
      if (u.uIonStorm) gl.uniform1f(u.uIonStorm, this._envUniforms.ionStorm || 0);
      if (u.uAcidLevelOffset) gl.uniform1f(u.uAcidLevelOffset, this._envUniforms.acidLevelOffset || 0);
      if (u.uDisableWetCurbSsr) {
        gl.uniform1f(u.uDisableWetCurbSsr, this.perfRelief?.enableWetCurbSsr === false ? 1.0 : 0.0);
      }
      if (u.uSolarpunkMode) {
        const sp = Boolean((this as { _solarpunkMode?: boolean })._solarpunkMode ?? isSolarpunkMap(this.map));
        gl.uniform1f(u.uSolarpunkMode, sp ? 1.0 : 0.0);
      }

      if (u.uPointLightCount) gl.uniform1i(u.uPointLightCount, this._pointLightCount);
      if (u['uPointLightPosRad[0]'] || u.uPointLightPosRad) {
        gl.uniform4fv(u['uPointLightPosRad[0]'] || u.uPointLightPosRad, this._pointLightPosRad);
      }
      if (u['uPointLightColor[0]'] || u.uPointLightColor) {
        gl.uniform4fv(u['uPointLightColor[0]'] || u.uPointLightColor, this._pointLightColor);
      }
    }

    const seq = this._frameRenderSeq || 0;
    const bindTextures = !seq || this._commonTexturesBoundSeq !== seq;
    if (seq) this._commonTexturesBoundSeq = seq;
    const bindSamplers = !uboActive || !program._commonSamplersBound;
    if (bindTextures) {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.shadowDepthTex);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, camera?.hatchTexture ?? this.procTex.hatchTex);
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, this.fogTex);
      gl.activeTexture(gl.TEXTURE3);
      gl.bindTexture(gl.TEXTURE_2D, this.procTex.panelInkTex);
      if (this.cityGlowTex) {
        gl.activeTexture(gl.TEXTURE10);
        gl.bindTexture(gl.TEXTURE_2D, this.cityGlowTex);
      }
      if (this.procTex.terrainDetailTex) {
        gl.activeTexture(gl.TEXTURE15);
        gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.procTex.terrainDetailTex);
      }
    }
    if (bindSamplers) {
      if (u.uShadowMap) gl.uniform1i(u.uShadowMap, 0);
      if (u.uHatchTex) gl.uniform1i(u.uHatchTex, 1);
      if (u.uFogTex) gl.uniform1i(u.uFogTex, 2);
      if (u.uPanelInkTex) gl.uniform1i(u.uPanelInkTex, 3);
      if (this.cityGlowTex && u.uCityGlowTex) gl.uniform1i(u.uCityGlowTex, 10);
      if (u.uTerrainDetail) gl.uniform1i(u.uTerrainDetail, 15);
    }
    if (uboActive && !program._commonSamplersBound) {
      program._commonSamplersBound = true;
    }
    if (u.uIntroPowerWave) {
      const wave = this._introPowerWave;
      if (wave && wave.length >= 4) {
        gl.uniform4fv(u.uIntroPowerWave, wave);
      } else {
        gl.uniform4f(u.uIntroPowerWave, 0, 0, 0, 0);
      }
    }
    const introPathLoc = u['uIntroWavePath[0]'] || u.uIntroWavePath;
    if (introPathLoc) {
      gl.uniform4fv(introPathLoc, this._introWavePath ?? INTRO_WAVE_PATH_EMPTY);
    }
  },

  _drawShadowPass(
    this: RendererContext,
    drawList: RenderableItem[],
    sim: RenderSimulationLike | null | undefined,
    time: number,
    alpha = 1
  ): void {
    const gl = this.gl;
    const prog = this.programs.shadowDepth;
    if (!prog) return;

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFbo);
    gl.viewport(0, 0, SHADOW_RES, SHADOW_RES);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
    gl.clear(gl.DEPTH_BUFFER_BIT);

    drawTerrainRelief(this, true);
    const smProg = this.programs.shadowMatrixInstanced;
    const canInstanceShadows = Boolean(
      smProg &&
      typeof gl.createVertexArray === 'function' &&
      typeof gl.vertexAttribDivisor === 'function' &&
      typeof gl.drawElementsInstanced === 'function' &&
      this._drawEntitiesShadowInstanced
    );
    if (canInstanceShadows && this._drawEntitiesShadowInstanced) {
      this._drawEntitiesShadowInstanced(drawList, sim, time);
    } else {
      gl.useProgram(prog);
      gl.uniformMatrix4fv(prog._uniforms.uLightViewProj, false, this._lightViewProj);

      for (let i = 0; i < drawList.length; i++) {
        const item = drawList[i];
        if (!item.inShadow) continue;
        forEachRenderablePartMat(this, item, time, sim, (part, worldMat) => {
          gl.uniformMatrix4fv(prog._uniforms.uModel, false, worldMat);
          drawSinglePartMesh(gl, part, this._stats);
        });
      }
    }

    // Instanced static environment props & shadow-casting ambient vehicles
    const allowExtraShadows = this.perfRelief?.allowExtraShadows !== false;
    const hasShadowAmbients =
      allowExtraShadows &&
      ((this._ambientBatches.hoverCar?.count ?? 0) > 0 || (this._ambientBatches.groundCar?.count ?? 0) > 0);
    const iProg = this.programs.shadowInstanced;
    if (iProg && (this._propBatches.length > 0 || hasShadowAmbients)) {
      gl.useProgram(iProg);
      gl.uniformMatrix4fv(iProg._uniforms.uLightViewProj, false, this._lightViewProj);
      if (this._timeOfficeClock && iProg._uniforms.uTimeOfficeHands)
        gl.uniform2fv(iProg._uniforms.uTimeOfficeHands, this._timeOfficeClock.angles);
      if (iProg._uniforms.uTime) {
        gl.uniform1f(iProg._uniforms.uTime, time);
      }

      for (let i = 0; i < this._propBatches.length; i++) {
        const batch = this._propBatches[i];
        const drawCount = batch.visibleCount ?? batch.count;
        if (
          !batch.castShadow ||
          NON_SHADOW_PROP_TYPES.has(batch.type) ||
          (!allowExtraShadows && !isCityBuildingProp(batch.type)) ||
          drawCount <= 0
        ) {
          continue;
        }
        if (iProg._uniforms.uPropHeightScale) {
          gl.uniform1f(iProg._uniforms.uPropHeightScale, batch.heightScale ?? 1.0);
        }
        drawInstancedPartList(gl, batch.parts, drawCount, this._stats, this._distantModels);
      }

      if (allowExtraShadows) {
        if (iProg._uniforms.uPropHeightScale) gl.uniform1f(iProg._uniforms.uPropHeightScale, 1.0);
        for (const key of ['hoverCar', 'groundCar'] as const) {
          const batch = this._ambientBatches[key];
          if (!batch || !batch.castShadow || batch.count <= 0) continue;
          drawInstancedPartList(gl, batch.parts, batch.count, this._stats, this._distantModels);
        }
      }
    }

    // Skip instanced crystal shadow casting so translucent/emissive crystal clusters don't turn pitch black
    if (allowExtraShadows) {
      this.expansionRenderer?.renderShadow?.(sim, {
        sim,
        time,
        alpha,
        stats: this._stats,
        lightViewProj: this._lightViewProj,
        bounds: this._shadowCullBounds,
      });
      this.wave2Renderer?.drawShadow?.(
        { lightViewProj: this._lightViewProj, bounds: this._shadowCullBounds, alpha },
        sim,
        time
      );
    }

    gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  },
};
