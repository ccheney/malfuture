/**
 * Dynamic 24-point-light gathering, day/night & weather environment lighting,
 * directional shadow map frustum, common lighting uniform binding, and shadow depth pass.
 */

import { TILE_SIZE, clamp, lerp, Mat4, Vec3 } from '../math.js';
import { PALETTE, getTeamColor, hexToRgb } from '../../assets/palette.js';
import { WAVE5_LIGHT_EMITTERS } from '../../assets/cityPropsWave5.js';
import {
  SHADOW_RES,
  MAX_POINT_LIGHTS,
  NON_SHADOW_PROP_TYPES,
  WAVE6_LIGHT_EMITTERS,
  getFactionColors,
  type CameraLike,
  type FactionColorSet,
  type ProgramLike,
  type RenderEntityData,
  type RenderFogLike,
  type RenderSimulationLike,
  type RenderableItem,
  type RendererContext,
} from './programsAndBuffers.js';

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

const PROP_LIGHT_EMITTERS: Record<string, CityLightSpec> = {
  ...WAVE5_LIGHT_EMITTERS,
  ...WAVE6_LIGHT_EMITTERS,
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
}

interface CrystalLightCandidate {
  wx: number;
  wy: number;
  wz: number;
  scale: number;
  type: number;
  score: number;
}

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

    const isTwoPlayerDistinct =
      teams.length <= 2 &&
      (teams.length < 2 || (teams[0]?.faction || 'ironbloom') !== (teams[1]?.faction || 'glassbone'));

    if (isTwoPlayerDistinct && teamId <= 1) {
      return getFactionColors(faction);
    }

    const tc = getTeamColor((typeof teamObj?.colorIndex === 'number' ? teamObj.colorIndex : undefined) ?? teamId);
    return {
      primary: tc.primary,
      secondary: tc.secondary,
      accent: tc.accent,
      glow: tc.glow || tc.secondary,
    };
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

  _gatherPointLights(this: RendererContext, sim: RenderSimulationLike | null | undefined, camera: CameraLike): void {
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

    // Priority 1: explicit simulation dynamic lights + active explosion/prism FX
    const simLights = sim?.lights || [];
    for (let i = 0; i < simLights.length && count < MAX_POINT_LIGHTS; i++) {
      const l = simLights[i];
      if (!l || !this._isWorldVisible(sim, l.x, l.z)) continue;
      const fade = clamp((l.life ?? 1) / Math.max(0.01, l.maxLife ?? 1), 0, 1);
      pushLight(l.x, l.y ?? 1.2, l.z, l.radius ?? 9.0, l.r ?? 0.5, l.g ?? 1.0, l.b ?? 0.6, (l.intensity ?? 2.0) * fade);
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
        const c = isVoltaic ? PALETTE.vitrix.voltaicGlow : PALETTE.fx.explosionOrange;
        const isCatalyst = kind === 'catalyst_beam';
        const isThermo = fx.blastProfile === 'fuel_thermobaric';
        pushLight(
          fxX,
          (fx.y ?? this.sampleTerrainHeight(fxX, fxZ)) + (isCatalyst ? 3.5 : 1.2),
          fxZ,
          isCatalyst ? (fx.radius ?? 14.0) * 1.4 : (fx.radius ?? (fx.big ? 11.0 : 7.0)),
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

    // Priority 2: Illuminated player buildings near camera
    const bldgs = sim?.buildings || [];
    const bldgLights: PointLightCandidate[] = [];
    for (let i = 0; i < bldgs.length; i++) {
      const b = bldgs[i];
      if (!b || (b.hp ?? 0) <= 0 || b.poweredOff) continue;
      const bx = b.x ?? 0;
      const bz = b.z ?? 0;
      if (!this._isWorldVisible(sim, bx, bz)) continue;
      const d2 = (bx - cx) * (bx - cx) + (bz - cz) * (bz - cz);
      if (d2 > 54 * 54) continue;
      let spec: Omit<PointLightCandidate, 'x' | 'z' | 'd2'> | null = null;
      if (b.type === 'yard') spec = { r: 1.0, g: 0.78, b: 0.34, rad: 15.0, y: 4.5, int: 0.85 };
      else if (b.type === 'power' || b.type === 'reactor' || b.type === 'geotap')
        spec = { r: 0.28, g: 0.96, b: 1.0, rad: 12.5, y: 3.4, int: 0.85 };
      else if (b.type === 'refinery') spec = { r: 0.36, g: 1.0, b: 0.56, rad: 12.0, y: 3.2, int: 0.72 };
      else if (b.type === 'obelisk' || b.type === 'emptower' || b.type === 'aegis_dome')
        spec = { r: 0.55, g: 0.72, b: 1.0, rad: 13.0, y: 4.2, int: 0.9 };
      else if (b.type === 'wonder' || b.type === 'superweapon')
        spec = { r: 1.0, g: 0.54, b: 0.22, rad: 18.0, y: 6.0, int: 1.15 };
      if (spec) bldgLights.push({ ...spec, x: bx, y: (b.y ?? 0) + spec.y, z: bz, d2 });
    }
    bldgLights.sort((a, b) => a.d2 - b.d2);
    for (let i = 0; i < bldgLights.length && count < 11; i++) {
      const bl = bldgLights[i];
      pushLight(bl.x, bl.y, bl.z, bl.rad, bl.r, bl.g, bl.b, bl.int * nightBoost);
    }

    // Priority 2b: Leviathan bioluminescent illumination field point lights
    const leviUnits = sim?.units || [];
    const localTeam = sim?.localTeam ?? sim?.playerTeam ?? 0;
    const leviInt = (1.18 + 0.12 * Math.sin((sim?.time ?? 0) * 2.1)) * nightBoost;
    for (let i = 0; i < leviUnits.length && count < MAX_POINT_LIGHTS; i++) {
      const u = leviUnits[i];
      if (!u || (u.hp ?? 0) <= 0 || (u.type !== 'leviathan' && !u.isLeviathan)) continue;
      const ux = u.x ?? 0;
      const uz = u.z ?? 0;
      if (!this._isWorldVisible(sim, ux, uz)) continue;
      const d2 = (ux - cx) * (ux - cx) + (uz - cz) * (uz - cz);
      if (d2 > 58 * 58) continue;
      const uTeam = u.team ?? 0;
      const isEnemy = Boolean(sim?.isEnemyTeam?.(localTeam, uTeam) ?? uTeam !== localTeam);
      const lr = isEnemy ? 0.52 : 0.14;
      const lg = isEnemy ? 0.4 : 0.92;
      const lb = 1.0;
      pushLight(ux, (u.y ?? 0) + 2.6, uz, 15.5, lr, lg, lb, leviInt);
    }

    // Priority 3: Active map objectives & hazards near camera
    const objLights: PointLightCandidate[] = [];
    for (const r of sim?.relics?.relics || []) {
      if (!r || r.socketBuildingId) continue;
      if (!this._isWorldVisible(sim, r.x, r.z)) continue;
      const d2 = (r.x - cx) ** 2 + (r.z - cz) ** 2;
      if (d2 < 56 * 56)
        objLights.push({ x: r.x, y: (r.y ?? 0) + 1.8, z: r.z, rad: 12.5, r: 0.3, g: 0.96, b: 1.0, int: 1.0, d2 });
    }
    for (const s of sim?.worldMechanics?.sacredSites || []) {
      if (!s || !this._isWorldVisible(sim, s.x, s.z)) continue;
      const d2 = (s.x - cx) ** 2 + (s.z - cz) ** 2;
      if (d2 < 56 * 56)
        objLights.push({ x: s.x, y: (s.y ?? 0) + 2.4, z: s.z, rad: 13.5, r: 1.0, g: 0.78, b: 0.28, int: 0.95, d2 });
    }
    for (const gv of sim?.hazards?.geoVents || []) {
      if (!gv || !this._isWorldVisible(sim, gv.x, gv.z)) continue;
      const d2 = (gv.x - cx) ** 2 + (gv.z - cz) ** 2;
      if (d2 < 48 * 48)
        objLights.push({ x: gv.x, y: (gv.y ?? 0) + 1.2, z: gv.z, rad: 11.0, r: 1.0, g: 0.44, b: 0.14, int: 0.85, d2 });
    }
    for (const cl of sim?.hazards?.cryoLeaks || []) {
      if (!cl || !this._isWorldVisible(sim, cl.x, cl.z)) continue;
      const d2 = (cl.x - cx) ** 2 + (cl.z - cz) ** 2;
      if (d2 < 48 * 48)
        objLights.push({ x: cl.x, y: (cl.y ?? 0) + 1.0, z: cl.z, rad: 10.0, r: 0.34, g: 0.88, b: 1.0, int: 0.78, d2 });
    }
    for (const st of sim?.hazards?.streetTransformers || []) {
      if (!st || st.destroyed || !this._isWorldVisible(sim, st.x, st.z)) continue;
      const d2 = (st.x - cx) ** 2 + (st.z - cz) ** 2;
      if (d2 < 48 * 48)
        objLights.push({ x: st.x, y: (st.y ?? 0) + 1.8, z: st.z, rad: 10.5, r: 0.35, g: 0.82, b: 1.0, int: 0.82, d2 });
    }
    objLights.sort((a, b) => a.d2 - b.d2);
    for (let i = 0; i < objLights.length && count < 15; i++) {
      const ol = objLights[i];
      pushLight(ol.x, ol.y, ol.z, ol.rad, ol.r, ol.g, ol.b, ol.int * nightBoost);
    }

    // Priority 4: Glowing city architecture, Wave 6 props, ambientEmitters, tunnels & edge portals
    const cityPropLights: CityLightCandidate[] = [];
    const sProps = this.staticProps || [];
    const pStride = Math.max(1, Math.floor(sProps.length / 420));
    for (let i = 0; i < sProps.length && cityPropLights.length < 48; i += pStride) {
      const p = sProps[i];
      if (!p || p.state === 'destroyed') continue;
      const spec = PROP_LIGHT_EMITTERS[p.type];
      if (!spec) continue;
      const px = p.x ?? 0;
      const pz = p.z ?? 0;
      const d2 = (px - cx) * (px - cx) + (pz - cz) * (pz - cz);
      if (d2 > 46 * 46) continue;
      if (!this._isWorldVisible(sim, px, pz)) continue;
      cityPropLights.push({ ...spec, x: px, y: (p.y ?? 0) + spec.y, z: pz, d2 });
    }

    const activeMap = sim?.map || this.map;
    const ambientEmitters = (activeMap as { ambientEmitters?: AmbientEmitterLike[] } | null | undefined)
      ?.ambientEmitters;
    if (Array.isArray(ambientEmitters)) {
      for (let i = 0; i < ambientEmitters.length && cityPropLights.length < 64; i++) {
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
        cityPropLights.push({
          x: ax,
          y: ay,
          z: az,
          r,
          g,
          b,
          rad: ae.rad ?? ae.radius ?? 10.5,
          intensity: ae.intensity ?? 0.78,
          d2,
        });
      }
    }

    const tunnels = activeMap?.tunnels;
    if (Array.isArray(tunnels)) {
      for (let i = 0; i < tunnels.length && cityPropLights.length < 72; i++) {
        const tun = tunnels[i];
        if (!tun) continue;
        const endpoints: Array<[number | undefined, number | undefined]> = [
          [
            typeof tun.ax === 'number' ? (tun.ax + 0.5) * TILE_SIZE : undefined,
            typeof tun.az === 'number' ? (tun.az + 0.5) * TILE_SIZE : undefined,
          ],
          [
            typeof tun.bx === 'number' ? (tun.bx + 0.5) * TILE_SIZE : undefined,
            typeof tun.bz === 'number' ? (tun.bz + 0.5) * TILE_SIZE : undefined,
          ],
        ];
        for (let e = 0; e < endpoints.length; e++) {
          const [ex, ez] = endpoints[e];
          if (ex === undefined || ez === undefined || !Number.isFinite(ex) || !Number.isFinite(ez)) continue;
          const d2 = (ex - cx) * (ex - cx) + (ez - cz) * (ez - cz);
          if (d2 > 48 * 48) continue;
          if (!this._isWorldVisible(sim, ex, ez)) continue;
          const ey = this.sampleTerrainHeight(ex, ez) + 2.4;
          cityPropLights.push({
            x: ex,
            y: ey,
            z: ez,
            r: 1.0,
            g: 0.6,
            b: 0.2,
            rad: 10.5,
            intensity: 0.76,
            d2,
          });
        }
      }
    }

    const edgePortals = activeMap?.edgePortals;
    if (Array.isArray(edgePortals)) {
      for (let i = 0; i < edgePortals.length && cityPropLights.length < 80; i++) {
        const ep = edgePortals[i];
        if (!ep) continue;
        const ex = typeof ep.x === 'number' ? ep.x : typeof ep.tx === 'number' ? (ep.tx + 0.5) * TILE_SIZE : undefined;
        const ez = typeof ep.z === 'number' ? ep.z : typeof ep.tz === 'number' ? (ep.tz + 0.5) * TILE_SIZE : undefined;
        if (ex === undefined || ez === undefined || !Number.isFinite(ex) || !Number.isFinite(ez)) continue;
        const d2 = (ex - cx) * (ex - cx) + (ez - cz) * (ez - cz);
        if (d2 > 48 * 48) continue;
        if (!this._isWorldVisible(sim, ex, ez)) continue;
        const ey = this.sampleTerrainHeight(ex, ez) + 2.5;
        cityPropLights.push({
          x: ex,
          y: ey,
          z: ez,
          r: 0.36,
          g: 0.88,
          b: 1.0,
          rad: 11.5,
          intensity: 0.82,
          d2,
        });
      }
    }

    const rawMaxEnvLights = this.perfRelief?.maxEnvLights;
    const maxEnvLights =
      rawMaxEnvLights !== null && rawMaxEnvLights !== undefined && Number.isFinite(rawMaxEnvLights)
        ? Math.max(0, Math.floor(rawMaxEnvLights))
        : 14;

    cityPropLights.sort((a, b) => a.d2 - b.d2);
    const minEnvLightDist2 = 8.0 * 8.0;
    const acceptedEnvLights: Array<{ x: number; z: number }> = [];
    let envLightsAdded = 0;
    for (let i = 0; i < cityPropLights.length && envLightsAdded < maxEnvLights && count < MAX_POINT_LIGHTS - 4; i++) {
      const cl = cityPropLights[i];
      let tooClose = false;
      for (let j = 0; j < acceptedEnvLights.length; j++) {
        const dx = cl.x - acceptedEnvLights[j].x;
        const dz = cl.z - acceptedEnvLights[j].z;
        if (dx * dx + dz * dz < minEnvLightDist2) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) continue;
      acceptedEnvLights.push({ x: cl.x, z: cl.z });
      pushLight(cl.x, cl.y, cl.z, cl.rad, cl.r, cl.g, cl.b, cl.intensity * nightBoost);
      envLightsAdded++;
    }

    // Priority 5: Brightest crystal clusters closest to camera target
    const addCrystalLights = (buf: Float32Array, bufCount: number): void => {
      if (bufCount <= 0 || count >= MAX_POINT_LIGHTS) return;
      const candidates: CrystalLightCandidate[] = [];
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
          candidates.push({ wx, wy, wz, scale, type, score: d2 - scale * 40 });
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
    return clamp(camH * 1.25, 48.0, 128.0);
  },

  _updateLightMatrix(this: RendererContext, camera: CameraLike | null | undefined): void {
    const halfSpan = this._getShadowHalfSpan(camera as CameraLike);
    const texelWorld = (halfSpan * 2.0) / SHADOW_RES;

    // Snap target to shadow map texel grid to prevent shimmering when panning
    const cx = camera?.targetX ?? this.mapWorldSize * 0.5;
    const cz = camera?.targetZ ?? this.mapWorldSize * 0.5;
    const tx = Math.round(cx / texelWorld) * texelWorld;
    const tz = Math.round(cz / texelWorld) * texelWorld;

    this._lightTarget[0] = tx;
    this._lightTarget[1] = 0;
    this._lightTarget[2] = tz;

    const dist = Math.max(96.0, halfSpan * 1.75);
    this._lightEye[0] = tx + this.sunDir[0] * dist;
    this._lightEye[1] = this.sunDir[1] * dist;
    this._lightEye[2] = tz + this.sunDir[2] * dist;

    Mat4.lookAt(this._lightView, this._lightEye, this._lightTarget, this._lightUp);
    Mat4.ortho(this._lightProj, -halfSpan, halfSpan, -halfSpan, halfSpan, 5.0, Math.max(180.0, dist * 2.4));
    Mat4.multiply(this._lightViewProj, this._lightProj, this._lightView);
  },

  _updateEnvironmentLighting(this: RendererContext, sim: RenderSimulationLike | null | undefined): void {
    const dn = sim?.dayNight;
    const t = dn && dn.enabled !== false ? (dn.timeOfDay ?? 0.28) : 0.28;
    const w = sim?.weather;
    const wEnabled = w && w.enabled !== false;

    const elev = Math.cos((t - 0.35) * Math.PI * 2);
    // Night blend: 0 during bright day (t ~ 0.28), smooth ramp to 1 at dusk/midnight/predawn (e.g. t=0.04 -> 1.0)
    const night = clamp((-elev + 0.16) / 0.52, 0, 1);
    const nightSmooth = night * night * (3 - 2 * night);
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

    const snowHazeBoost = (wEnabled ? w.snowDepth || 0 : 0) * 0.18 * (1 - nightSmooth * 0.7);
    this.hazeColor[0] = clamp(lerp(baseHaze[0], 0.07, nightSmooth) + twilight * 0.14 + snowHazeBoost, 0, 1);
    this.hazeColor[1] = clamp(lerp(baseHaze[1], 0.09, nightSmooth) + twilight * 0.05 + snowHazeBoost, 0, 1);
    this.hazeColor[2] = clamp(lerp(baseHaze[2], 0.14, nightSmooth) + twilight * 0.01 + snowHazeBoost * 1.15, 0, 1);

    this._envUniforms.snow = wEnabled ? w.snowDepth || 0 : w?.snowDepth || 0;
    this._envUniforms.wetness = wEnabled ? w.wetness || 0 : w?.wetness || 0;
    this._envUniforms.night = nightSmooth;
    this._envUniforms.lightning = wEnabled ? w.lightningFlash || 0 : 0;
    const expEnv = this.expansionRenderer?.getEnvironmentOverrides?.(sim);
    this._envUniforms.disasterReentry = expEnv?.disasterReentry || 0;
    this._envUniforms.ionStorm = expEnv?.ionStorm || 0;
    this._envUniforms.acidLevelOffset = expEnv?.acidLevelOffset || 0;
  },

  _bindCommonLightingUniforms(this: RendererContext, program: ProgramLike, camera: CameraLike, time: number): void {
    const gl = this.gl;
    const u = program._uniforms;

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
    if (u.uHdrEnabled) gl.uniform1f(u.uHdrEnabled, this.hdrActive ? 1.0 : 0.0);
    if (u.uHdrP3) gl.uniform1f(u.uHdrP3, this.hdrActive && this.hdrColorSpace === 'display-p3-linear' ? 1.0 : 0.0);
    if (u.uDisableWetCurbSsr) {
      gl.uniform1f(u.uDisableWetCurbSsr, this.perfRelief?.enableWetCurbSsr === false ? 1.0 : 0.0);
    }

    if (u.uPointLightCount) gl.uniform1i(u.uPointLightCount, this._pointLightCount);
    if (u['uPointLightPosRad[0]'] || u.uPointLightPosRad) {
      gl.uniform4fv(u['uPointLightPosRad[0]'] || u.uPointLightPosRad, this._pointLightPosRad);
    }
    if (u['uPointLightColor[0]'] || u.uPointLightColor) {
      gl.uniform4fv(u['uPointLightColor[0]'] || u.uPointLightColor, this._pointLightColor);
    }

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.shadowDepthTex);
    if (u.uShadowMap) gl.uniform1i(u.uShadowMap, 0);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.procTex.hatchTex);
    if (u.uHatchTex) gl.uniform1i(u.uHatchTex, 1);

    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.fogTex);
    if (u.uFogTex) gl.uniform1i(u.uFogTex, 2);

    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, this.procTex.panelInkTex);
    if (u.uPanelInkTex) gl.uniform1i(u.uPanelInkTex, 3);

    if (this.cityGlowTex) {
      gl.activeTexture(gl.TEXTURE10);
      gl.bindTexture(gl.TEXTURE_2D, this.cityGlowTex);
      if (u.uCityGlowTex) gl.uniform1i(u.uCityGlowTex, 10);
    }
  },

  _drawShadowPass(
    this: RendererContext,
    drawList: RenderableItem[],
    sim: RenderSimulationLike | null | undefined,
    time: number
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

    gl.useProgram(prog);
    gl.uniformMatrix4fv(prog._uniforms.uLightViewProj, false, this._lightViewProj);

    for (let i = 0; i < drawList.length; i++) {
      const item = drawList[i];
      if (!item.inShadow) continue;
      Mat4.fromTRS(this._modelMat, item.wx, item.wy, item.wz, 0, item.yaw, 0, item.sx, item.sy, item.sz);
      const parts = item.model.parts;
      for (let p = 0; p < parts.length; p++) {
        const part = parts[p];
        if (this._shouldSkipPart(part, item.entity, item.isBuilding)) continue;
        this._computePartMatrix(
          this._worldPartMat,
          this._modelMat,
          part,
          item.entity,
          item.isBuilding,
          time,
          sim,
          parts
        );
        gl.uniformMatrix4fv(prog._uniforms.uModel, false, this._worldPartMat);
        gl.bindVertexArray(part.vao);
        gl.drawElements(gl.TRIANGLES, part.indexCount, gl.UNSIGNED_INT, 0);
        this._stats.drawCalls++;
        this._stats.triangles += part.indexCount / 3;
      }
    }

    // Instanced static environment props & shadow-casting ambient vehicles
    const hasShadowAmbients =
      (this._ambientBatches.hoverCar?.count ?? 0) > 0 || (this._ambientBatches.groundCar?.count ?? 0) > 0;
    const iProg = this.programs.shadowInstanced;
    if (iProg && (this._propBatches.length > 0 || hasShadowAmbients)) {
      gl.useProgram(iProg);
      gl.uniformMatrix4fv(iProg._uniforms.uLightViewProj, false, this._lightViewProj);

      for (let i = 0; i < this._propBatches.length; i++) {
        const batch = this._propBatches[i];
        const drawCount = batch.visibleCount ?? batch.count;
        if (!batch.castShadow || NON_SHADOW_PROP_TYPES.has(batch.type) || drawCount <= 0) continue;
        if (iProg._uniforms.uPropHeightScale) {
          gl.uniform1f(iProg._uniforms.uPropHeightScale, batch.heightScale ?? 1.0);
        }
        for (let p = 0; p < batch.parts.length; p++) {
          const part = batch.parts[p];
          gl.bindVertexArray(part.vao);
          gl.drawElementsInstanced(gl.TRIANGLES, part.mesh.indexCount, gl.UNSIGNED_INT, 0, drawCount);
          this._stats.drawCalls++;
          this._stats.triangles += (part.mesh.indexCount / 3) * drawCount;
        }
      }

      if (iProg._uniforms.uPropHeightScale) gl.uniform1f(iProg._uniforms.uPropHeightScale, 1.0);
      for (const key of ['hoverCar', 'groundCar'] as const) {
        const batch = this._ambientBatches[key];
        if (!batch || !batch.castShadow || batch.count <= 0) continue;
        for (let p = 0; p < batch.parts.length; p++) {
          const part = batch.parts[p];
          gl.bindVertexArray(part.vao);
          gl.drawElementsInstanced(gl.TRIANGLES, part.mesh.indexCount, gl.UNSIGNED_INT, 0, batch.count);
          this._stats.drawCalls++;
          this._stats.triangles += (part.mesh.indexCount / 3) * batch.count;
        }
      }
    }

    // Skip instanced crystal shadow casting so translucent/emissive crystal clusters don't turn pitch black
    this.expansionRenderer?.renderShadow?.(sim, { sim, time, stats: this._stats, lightViewProj: this._lightViewProj });
    this.wave2Renderer?.drawShadow?.(this._lightViewProj, sim, time);

    gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  },
};
