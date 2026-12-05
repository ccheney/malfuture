/**
 * Drone swarm clouds, repair depot & self-repair micro-drones,
 * 3D battlefield radar alert pings, and hover/ground traffic light trails.
 */

import { TILE_SIZE, clamp, lerp } from '../math.js';
import { PALETTE } from '../../assets/palette.js';
import { BUILDINGS } from '../../game/config.js';
import {
  isDeadPropColorStyle,
  type CameraLike,
  type CullBounds,
  type PerfReliefOptions,
  type PropInstanceLike,
  type RenderEntityData,
  type RenderSimulationLike,
  type RendererContext,
  type RgbTuple,
} from './programsAndBuffers.js';

export interface DustDevilAnchor {
  x: number;
  y: number;
  z: number;
  radius: number;
  seed: number;
}

export interface LampMothCluster {
  x: number;
  y: number;
  z: number;
  seed: number;
}

export interface SkyDroneOrbit {
  cx: number;
  cy: number;
  cz: number;
  rx: number;
  rz: number;
  speed: number;
  seed: number;
}

const HIGH_MAST_LAMP_HEIGHT: Readonly<Record<string, number>> = Object.freeze({
  streetLamp: 2.35,
  highwayLightPylon: 3.15,
  gantryCrane: 3.38,
  nightMarketBazaar: 1.9,
  substationYard: 2.15,
  stringLightPole: 2.2,
});

/**
 * Small ambient life (dust devils, lamp moths, orbiting skyDrones) runs only when
 * PerfGovernor relief level is < 2.
 */
export function isAmbientLifeEnabled(perfRelief?: PerfReliefOptions | null): boolean {
  return (perfRelief?.level ?? 0) < 2;
}

/**
 * Deterministic open-flats dust-devil anchors inside camera bounds when weather is dry.
 */
export function collectOpenFlatDustDevils(
  sim: RenderSimulationLike | null | undefined,
  bounds: CullBounds | null | undefined,
  wetness: number,
  snow: number,
  isWorldVisible?: ((wx: number, wz: number) => boolean) | null,
  sampleTerrainHeight?: ((wx: number, wz: number) => number) | null
): DustDevilAnchor[] {
  if (wetness > 0.35 || snow > 0.45) return [];
  const mapObj = sim?.map as
    | {
        size?: number;
        biomes?: Uint8Array;
        walkGrid?: Uint8Array;
        zones?: { zoneGrid?: Uint8Array; zonePalette?: string[] };
        sceneSites?: Array<{ zone?: string; x?: number; z?: number }>;
      }
    | null
    | undefined;
  if (!mapObj) return [];
  const out: DustDevilAnchor[] = [];
  const minX = bounds ? bounds.minX : -1e9;
  const maxX = bounds ? bounds.maxX : 1e9;
  const minZ = bounds ? bounds.minZ : -1e9;
  const maxZ = bounds ? bounds.maxZ : 1e9;

  const sites = mapObj.sceneSites;
  if (Array.isArray(sites)) {
    for (let i = 0; i < sites.length && out.length < 4; i++) {
      const s = sites[i];
      if (!s || s.zone !== 'open_flats' || typeof s.x !== 'number' || typeof s.z !== 'number') continue;
      const wx = s.x + (((i * 37) % 9) - 4) * 1.4;
      const wz = s.z + (((i * 53) % 9) - 4) * 1.4;
      if (wx < minX || wx > maxX || wz < minZ || wz > maxZ) continue;
      if (isWorldVisible && !isWorldVisible(wx, wz)) continue;
      const wy = sampleTerrainHeight ? sampleTerrainHeight(wx, wz) : 0;
      out.push({ x: wx, y: wy, z: wz, radius: 1.35 + (i % 3) * 0.3, seed: i * 2.13 + wx * 0.09 });
    }
  }

  // Fallback scan on open dirt tiles if no open_flats sceneSites are in bounds
  if (out.length === 0 && mapObj.biomes && mapObj.size) {
    const sz = mapObj.size;
    // The lattice is anchored to the map (multiples of 13 x 11 tiles), not to the view,
    // so an anchor stays put while the camera pans.
    const latticeStart = (tMin: number, step: number): number => Math.ceil(Math.max(4, tMin) / step) * step;
    const tMinX = latticeStart(Math.floor(minX / TILE_SIZE), 13);
    const tMaxX = Math.min(sz - 5, Math.ceil(maxX / TILE_SIZE));
    const tMinZ = latticeStart(Math.floor(minZ / TILE_SIZE), 11);
    const tMaxZ = Math.min(sz - 5, Math.ceil(maxZ / TILE_SIZE));
    for (let tz = tMinZ; tz <= tMaxZ && out.length < 3; tz += 11) {
      for (let tx = tMinX; tx <= tMaxX && out.length < 3; tx += 13) {
        const idx = tz * sz + tx;
        if (mapObj.biomes[idx] !== 0) continue; // BIOME.DIRT === 0
        if (mapObj.walkGrid && mapObj.walkGrid[idx] !== 0) continue;
        const wx = (tx + 0.5) * TILE_SIZE;
        const wz = (tz + 0.5) * TILE_SIZE;
        if (isWorldVisible && !isWorldVisible(wx, wz)) continue;
        const wy = sampleTerrainHeight ? sampleTerrainHeight(wx, wz) : 0;
        out.push({ x: wx, y: wy, z: wz, radius: 1.45, seed: tx * 0.71 + tz * 1.13 });
      }
    }
  }
  return out;
}

interface AmbientPropSource {
  prop: PropInstanceLike;
  index: number;
}

interface AmbientPropSources {
  len: number;
  lamps: AmbientPropSource[];
  skyDrones: AmbientPropSource[];
}

const _ambientPropSourceCache = new WeakMap<object, AmbientPropSources>();

/** Per-map lists of high-mast lamps and skyDrone props, rebuilt only when the props array changes. */
function getAmbientPropSources(staticProps: readonly PropInstanceLike[]): AmbientPropSources {
  const cached = _ambientPropSourceCache.get(staticProps);
  if (cached && cached.len === staticProps.length) return cached;
  const lamps: AmbientPropSource[] = [];
  const skyDrones: AmbientPropSource[] = [];
  for (let i = 0; i < staticProps.length; i++) {
    const p = staticProps[i];
    if (!p) continue;
    if (HIGH_MAST_LAMP_HEIGHT[p.type] !== undefined) lamps.push({ prop: p, index: i });
    else if (p.type === 'skyDrone') skyDrones.push({ prop: p, index: i });
  }
  const built = { len: staticProps.length, lamps, skyDrones };
  _ambientPropSourceCache.set(staticProps, built);
  return built;
}

/**
 * Collect fluttering moth clusters under high-mast lamps (dead/destroyed lamps excluded).
 */
export function collectHighMastLampMoths(
  staticProps: readonly PropInstanceLike[] | null | undefined,
  bounds: CullBounds | null | undefined,
  isWorldVisible?: ((wx: number, wz: number) => boolean) | null,
  sampleTerrainHeight?: ((wx: number, wz: number) => number) | null
): LampMothCluster[] {
  if (!Array.isArray(staticProps) || staticProps.length === 0) return [];
  const minX = bounds ? bounds.minX : -1e9;
  const maxX = bounds ? bounds.maxX : 1e9;
  const minZ = bounds ? bounds.minZ : -1e9;
  const maxZ = bounds ? bounds.maxZ : 1e9;
  const out: LampMothCluster[] = [];
  const lamps = getAmbientPropSources(staticProps).lamps;
  for (let k = 0; k < lamps.length && out.length < 14; k++) {
    const { prop: p, index: i } = lamps[k];
    if (p.state === 'destroyed' || isDeadPropColorStyle(p.colorStyle)) continue;
    const hOff = HIGH_MAST_LAMP_HEIGHT[p.type] ?? 0;
    const wx = p.x ?? p.wx ?? ((p.tx ?? 0) + 0.5) * TILE_SIZE;
    const wz = p.z ?? p.wz ?? ((p.tz ?? 0) + 0.5) * TILE_SIZE;
    if (wx < minX || wx > maxX || wz < minZ || wz > maxZ) continue;
    if (isWorldVisible && !isWorldVisible(wx, wz)) continue;
    const wy =
      (typeof p.y === 'number' && Number.isFinite(p.y) ? p.y : sampleTerrainHeight ? sampleTerrainHeight(wx, wz) : 0) +
      hOff * (p.scale ?? 1.0);
    out.push({ x: wx, y: wy, z: wz, seed: p.seed ?? i * 1.73 });
  }
  return out;
}

/**
 * Collect animated skyDrone orbit anchors around landfill and industrial scenes (and live skyDrone props).
 */
export function collectIndustrialSkyDrones(
  sim: RenderSimulationLike | null | undefined,
  staticProps: readonly PropInstanceLike[] | null | undefined,
  bounds: CullBounds | null | undefined,
  isWorldVisible?: ((wx: number, wz: number) => boolean) | null,
  sampleTerrainHeight?: ((wx: number, wz: number) => number) | null
): SkyDroneOrbit[] {
  const minX = bounds ? bounds.minX - 10 : -1e9;
  const maxX = bounds ? bounds.maxX + 10 : 1e9;
  const minZ = bounds ? bounds.minZ - 10 : -1e9;
  const maxZ = bounds ? bounds.maxZ + 10 : 1e9;
  const out: SkyDroneOrbit[] = [];
  const minDistSq = 10.0 * 10.0;

  const pushOrbit = (orbit: SkyDroneOrbit): void => {
    if (out.length >= 10) return;
    if (orbit.cx < minX || orbit.cx > maxX || orbit.cz < minZ || orbit.cz > maxZ) return;
    if (isWorldVisible && !isWorldVisible(orbit.cx, orbit.cz)) return;
    for (let i = 0; i < out.length; i++) {
      const dx = orbit.cx - out[i].cx;
      const dz = orbit.cz - out[i].cz;
      if (dx * dx + dz * dz < minDistSq) return;
    }
    out.push(orbit);
  };

  const sites = (
    sim?.map as { sceneSites?: Array<{ kitId?: string; state?: string; x?: number; z?: number }> } | null | undefined
  )?.sceneSites;
  if (Array.isArray(sites)) {
    for (let i = 0; i < sites.length && out.length < 10; i++) {
      const s = sites[i];
      if (!s || s.state === 'abandoned' || typeof s.x !== 'number' || typeof s.z !== 'number') continue;
      if (!/landfill|scrap|refinery|container|quarry|substation|industrial/i.test(String(s.kitId || ''))) continue;
      const gy = sampleTerrainHeight ? sampleTerrainHeight(s.x, s.z) : 0;
      pushOrbit({
        cx: s.x,
        cy: gy + 5.2 + (i % 3) * 0.65,
        cz: s.z,
        rx: 4.2 + (i % 3) * 1.1,
        rz: 3.4 + ((i + 1) % 3) * 1.0,
        speed: 0.48 + (i % 4) * 0.08,
        seed: i * 1.91 + s.x * 0.05,
      });
    }
  }

  if (Array.isArray(staticProps) && staticProps.length > 0) {
    const drones = getAmbientPropSources(staticProps).skyDrones;
    for (let k = 0; k < drones.length && out.length < 10; k++) {
      const { prop: p, index: i } = drones[k];
      if (p.state === 'destroyed' || isDeadPropColorStyle(p.colorStyle)) continue;
      const wx = p.x ?? p.wx ?? ((p.tx ?? 0) + 0.5) * TILE_SIZE;
      const wz = p.z ?? p.wz ?? ((p.tz ?? 0) + 0.5) * TILE_SIZE;
      const gy =
        typeof p.y === 'number' && Number.isFinite(p.y) ? p.y : sampleTerrainHeight ? sampleTerrainHeight(wx, wz) : 0;
      pushOrbit({
        cx: wx,
        cy: gy + 5.6,
        cz: wz,
        rx: 3.2,
        rz: 2.6,
        speed: 0.55,
        seed: p.seed ?? i * 2.37,
      });
    }
  }
  return out;
}

function numVal(v: unknown, fallback = 0): number {
  return typeof v === 'number' ? v : fallback;
}

function optNum(v: unknown): number | undefined {
  return typeof v === 'number' ? v : undefined;
}

function strVal(v: unknown, fallback = ''): string {
  return typeof v === 'string' ? v : fallback;
}

export const fxDronesAndTrafficMethods = {
  _pushDroneSwarmFx(
    this: RendererContext,
    sim: RenderSimulationLike | null | undefined,
    camera: CameraLike,
    time: number,
    alpha: number,
    fxBounds: CullBounds
  ): void {
    // 2c. Live Returning Drone Swarms (sim.activeSwarms — outbound stream, attacking swirl, returning stream)
    const activeSwarms = sim?.activeSwarms || [];
    if (activeSwarms.length === 0) return;

    const { minX: fxMinX, maxX: fxMaxX, minZ: fxMinZ, maxZ: fxMaxZ } = fxBounds;
    const buildings = sim?.buildings || [];
    const units = sim?.units || [];

    for (let i = 0; i < activeSwarms.length; i++) {
      const sw = activeSwarms[i];
      if (!sw || (sw.count ?? 0) <= 0) continue;
      const swx = lerp(sw.prevX ?? sw.x ?? 0, sw.x ?? 0, alpha);
      const swz = lerp(sw.prevZ ?? sw.z ?? 0, sw.z ?? 0, alpha);
      const fallbackY = this.sampleTerrainHeight(swx, swz) + 1.4;
      const swy = lerp(sw.prevY ?? sw.y ?? fallbackY, sw.y ?? fallbackY, alpha);
      if (swx + 6 < fxMinX || swx - 6 > fxMaxX || swz + 6 < fxMinZ || swz - 6 > fxMaxZ) continue;
      if (!this._isFriendlyTeam(sim, sw.team) && !this._isWorldVisible(sim, swx, swz)) continue;

      const swFaction = sw.faction || strVal(sim?.teams?.[sw.team]?.faction) || 'ironbloom';
      const fPal = this._getFactionFxPalette(swFaction);
      const phase = sw.phase || 'outbound';

      // Resolve heading vector for outbound / returning streams
      let dirX = 0,
        dirY = 0,
        dirZ = 1;
      let launcherPos: [number, number, number] | null = null;
      if (phase === 'returning') {
        const list = sw.launcherIsBuilding ? buildings : units;
        for (let j = 0; j < list.length; j++) {
          const e = list[j] as RenderEntityData | undefined;
          if (e && e.id === sw.launcherId && !e.dead && (e.hp === undefined || e.hp > 0)) {
            const ex = e.x ?? 0;
            const ez = e.z ?? 0;
            launcherPos = [ex, (e.y ?? this.sampleTerrainHeight(ex, ez)) + 1.3, ez];
            break;
          }
        }
        if (launcherPos) {
          const dx = launcherPos[0] - swx;
          const dy = launcherPos[1] - swy;
          const dz = launcherPos[2] - swz;
          const dLen = Math.hypot(dx, dy, dz) || 1;
          dirX = dx / dLen;
          dirY = dy / dLen;
          dirZ = dz / dLen;
          // Subtle docking pulse on parent carrier/hive as surviving drones return home
          if (dLen < 4.5) {
            const dockFade = clamp(1.0 - dLen / 4.5, 0.15, 0.9);
            const rr = 0.7 + 0.4 * Math.sin(time * 12.0 + i);
            this._pushFxQuad(
              [launcherPos[0] - rr, launcherPos[1] - 0.5, launcherPos[2] - rr],
              [launcherPos[0] + rr, launcherPos[1] - 0.5, launcherPos[2] - rr],
              [launcherPos[0] + rr, launcherPos[1] - 0.5, launcherPos[2] + rr],
              [launcherPos[0] - rr, launcherPos[1] - 0.5, launcherPos[2] + rr],
              fPal.core,
              1.7,
              dockFade * 0.65,
              3.0,
              1
            );
          }
        }
      } else {
        const dx = (sw.targetX ?? swx) - swx;
        const dz = (sw.targetZ ?? swz) - swz;
        const dLen = Math.hypot(dx, dz) || 1;
        dirX = dx / dLen;
        dirY = 0;
        dirZ = dz / dLen;
      }

      // Right-hand perpendicular vector for formation spread
      const perpX = -dirZ;
      const perpZ = dirX;
      const swCount = sw.count ?? 0;
      const droneVisCount = Math.min(36, Math.max(1, Math.round(swCount)));
      const densityFrac = clamp(swCount / Math.max(1, sw.maxCount || 24), 0.25, 1.0);

      // Subtle dark swarm cloud halo
      const haloR = (phase === 'attacking' ? 1.35 : 0.95) * (0.65 + 0.45 * densityFrac);
      this._pushBillboardQuad(swx, swy, swz, haloR, haloR, camera, PALETTE.ink, 0.0, 0.24 * densityFrac, 2.0);

      for (let k = 0; k < droneVisCount; k++) {
        const seed = (sw.id || i) * 13.7 + k * 2.39996;
        let ox: number, oy: number, oz: number;
        let trailDx: number, trailDy: number, trailDz: number;

        if (phase === 'attacking') {
          const ang = time * (16.5 + (k % 4) * 2.6) + seed;
          const orbitR = 0.42 + ((k * 0.37) % 1.15);
          ox = swx + Math.cos(ang) * orbitR;
          oy = swy + Math.sin(ang * 1.45 + k) * 0.55;
          oz = swz + Math.sin(ang * 1.12 + k * 0.6) * orbitR;
          // Tangent velocity streak while darting around target
          trailDx = -Math.sin(ang) * 0.42;
          trailDy = Math.cos(ang * 1.45 + k) * 0.16;
          trailDz = Math.cos(ang * 1.12 + k * 0.6) * 0.42;
        } else {
          const along = (k / Math.max(1, droneVisCount - 1) - 0.5) * 1.9;
          const ang = time * (11.0 + (k % 3) * 2.0) + seed;
          const lateral = Math.cos(ang) * (0.28 + (k % 5) * 0.16);
          const vert = Math.sin(ang * 1.3 + k) * (0.24 + (k % 3) * 0.12);
          ox = swx + dirX * along + perpX * lateral;
          oy = swy + dirY * along + vert;
          oz = swz + dirZ * along + perpZ * lateral;
          const trailLen = phase === 'returning' ? 0.52 : 0.46;
          trailDx = dirX * trailLen;
          trailDy = dirY * trailLen;
          trailDz = dirZ * trailLen;
        }

        const trailCol = phase === 'returning' ? fPal.core : fPal.trail;
        const glintCol = k % 3 === 0 ? fPal.core : fPal.primary;
        this._pushGroundLine(
          ox - trailDx,
          oy - trailDy,
          oz - trailDz,
          ox,
          oy,
          oz,
          0.034,
          trailCol,
          1.65,
          phase === 'returning' ? 0.78 : 0.88,
          0
        );
        this._pushBillboardQuad(ox, oy, oz, 0.135, 0.135, camera, PALETTE.ink, 0.0, 0.94, 5.0);
        this._pushBillboardQuad(ox, oy + 0.02, oz, 0.095, 0.095, camera, glintCol, 2.0, 0.94, 1.0);

        // Micro-spark flash pops during attacking attrition
        if (phase === 'attacking' && k % 5 === 0 && Math.sin(time * 28.0 + seed) > 0.78) {
          this._pushBillboardQuad(ox, oy, oz, 0.34, 0.34, camera, PALETTE.fx.explosionCore, 2.4, 0.95, 1.0);
        }
      }
    }
  },

  _pushRepairDroneFx(
    this: RendererContext,
    sim: RenderSimulationLike | null | undefined,
    camera: CameraLike,
    time: number,
    alpha: number,
    fxBounds: CullBounds
  ): void {
    // 2d. Autonomous Base Repair Depot Drones & Self-Repair Micro-Drones
    const { minX: fxMinX, maxX: fxMaxX, minZ: fxMinZ, maxZ: fxMaxZ } = fxBounds;
    const repairDrones = sim?.repairDrones || [];
    for (let i = 0; i < repairDrones.length; i++) {
      const dr = repairDrones[i];
      if (!dr || dr.hp <= 0) continue;
      const dx = lerp(dr.prevX ?? dr.x ?? 0, dr.x ?? 0, alpha);
      const dz = lerp(dr.prevZ ?? dr.z ?? 0, dr.z ?? 0, alpha);
      const fallbackY = this.sampleTerrainHeight(dx, dz) + (dr.hoverHeight || 2.4);
      const dy = lerp(dr.prevY ?? dr.y ?? fallbackY, dr.y ?? fallbackY, alpha);
      if (dx + 6 < fxMinX || dx - 6 > fxMaxX || dz + 6 < fxMinZ || dz - 6 > fxMaxZ) continue;
      if (!this._isFriendlyTeam(sim, dr.team) && !this._isWorldVisible(sim, dx, dz)) continue;

      const fName = strVal(sim?.teams?.[dr.team]?.faction) || 'ironbloom';
      const fPal = this._getFactionFxPalette(fName);
      const yaw = dr.yaw || 0;
      const fwdX = Math.sin(yaw);
      const fwdZ = Math.cos(yaw);
      const rightX = fwdZ;
      const rightZ = -fwdX;

      if (dr.phase !== 'repairing') {
        this._pushGroundLine(
          dx - fwdX * 0.65,
          dy,
          dz - fwdZ * 0.65,
          dx,
          dy,
          dz,
          0.05,
          PALETTE.fx.selectGreen,
          1.5,
          0.72,
          0
        );
      }

      // Ink chassis + glowing repair core + twin rotor pods
      this._pushBillboardQuad(dx, dy, dz, 0.38, 0.38, camera, PALETTE.ink, 0.0, 0.96, 5.0);
      this._pushBillboardQuad(
        dx,
        dy + 0.04,
        dz,
        0.24,
        0.24,
        camera,
        fPal.core || PALETTE.fx.selectGreen,
        1.9,
        0.95,
        1.0
      );
      const podOff = 0.24;
      const rotSpin = Math.sin(time * 26.0 + i * 1.7) * 0.06;
      this._pushBillboardQuad(
        dx + rightX * podOff,
        dy + 0.06 + rotSpin,
        dz + rightZ * podOff,
        0.16,
        0.16,
        camera,
        PALETTE.ink,
        0.0,
        0.92,
        5.0
      );
      this._pushBillboardQuad(
        dx - rightX * podOff,
        dy + 0.06 - rotSpin,
        dz - rightZ * podOff,
        0.16,
        0.16,
        camera,
        PALETTE.ink,
        0.0,
        0.92,
        5.0
      );
      this._pushBillboardQuad(
        dx + rightX * podOff,
        dy + 0.08 + rotSpin,
        dz + rightZ * podOff,
        0.1,
        0.1,
        camera,
        PALETTE.fx.selectGreen,
        1.7,
        0.92,
        1.0
      );
      this._pushBillboardQuad(
        dx - rightX * podOff,
        dy + 0.08 - rotSpin,
        dz - rightZ * podOff,
        0.1,
        0.1,
        camera,
        PALETTE.fx.gold,
        1.7,
        0.92,
        1.0
      );

      // Active emerald/gold plasma welding arc when repairing
      if (dr.beamActive && dr.beamX !== undefined && dr.beamZ !== undefined) {
        const bx = dr.beamX;
        const by = dr.beamY ?? this.sampleTerrainHeight(bx, dr.beamZ) + 0.8;
        const bz = dr.beamZ;
        this._pushGroundLine(dx, dy - 0.04, dz, bx, by, bz, 0.085, PALETTE.fx.selectGreen, 1.9, 0.9, 0);
        this._pushGroundLine(dx, dy - 0.04, dz, bx, by, bz, 0.036, PALETTE.fx.gold, 2.3, 0.98, 0);
        const pulse = 0.3 + 0.12 * Math.sin(time * 22.0 + i * 2.1);
        this._pushBillboardQuad(bx, by, bz, pulse, pulse, camera, PALETTE.fx.selectGreen, 2.1, 0.92, 1.0);
      }
    }

    // Ethereal micro-drones & nanite repair cones for self-repairing units and structures
    const renderMicroDrone = (
      mx: number,
      my: number,
      mz: number,
      tx: number,
      ty: number,
      tz: number,
      vxDir: number,
      vzDir: number,
      droneColor: RgbTuple,
      beamColor: RgbTuple,
      showBeam: boolean,
      phaseSeed: number,
      hitFlash = 0,
      scaleMult = 1.0
    ): void => {
      const fLen = Math.hypot(vxDir, vzDir) || 1;
      const fx = vxDir / fLen;
      const fz = vzDir / fLen;
      const rx = fz;
      const rz = -fx;

      // Faint ethereal flight wake behind weaving micro-drone
      this._pushTaperedBeam(
        mx - fx * 0.22 * scaleMult,
        my,
        mz - fz * 0.22 * scaleMult,
        mx,
        my,
        mz,
        0.004 * scaleMult,
        0.018 * scaleMult,
        camera,
        beamColor,
        1.1,
        0.34,
        1.0,
        0,
        phaseSeed
      );

      // Tiny miniature fuselage (true-to-scale relative to units), ethereal aura halo, and twin flutter rotors
      const auraSz = 0.115 * scaleMult;
      const hullSz = 0.068 * scaleMult;
      const coreSz = 0.044 * scaleMult;
      const wingOff = 0.064 * scaleMult;
      const flutter = Math.sin(time * 36.0 + phaseSeed * 17.3) * 0.014 * scaleMult;
      const hitFlashCol: RgbTuple = [1.0, 0.94, 0.88];
      const bodyCol = hitFlash > 0.1 ? hitFlashCol : droneColor;

      this._pushBillboardQuad(mx, my, mz, auraSz, auraSz, camera, beamColor, 1.35, 0.26 + hitFlash * 0.35, 1.0);
      this._pushBillboardQuad(mx, my, mz, hullSz, hullSz, camera, PALETTE.ink, 0.0, 0.92, 5.0);
      this._pushBillboardQuad(mx, my + 0.008, mz, coreSz, coreSz, camera, bodyCol, 1.85 + hitFlash, 0.94, 1.0);

      // Twin miniature winglet thrusters
      this._pushBillboardQuad(
        mx + rx * wingOff,
        my + 0.014 + flutter,
        mz + rz * wingOff,
        0.032 * scaleMult,
        0.032 * scaleMult,
        camera,
        PALETTE.ink,
        0.0,
        0.88,
        5.0
      );
      this._pushBillboardQuad(
        mx - rx * wingOff,
        my + 0.014 - flutter,
        mz - rz * wingOff,
        0.032 * scaleMult,
        0.032 * scaleMult,
        camera,
        PALETTE.ink,
        0.0,
        0.88,
        5.0
      );
      this._pushBillboardQuad(
        mx + rx * wingOff,
        my + 0.018 + flutter,
        mz + rz * wingOff,
        0.022 * scaleMult,
        0.022 * scaleMult,
        camera,
        beamColor,
        1.9,
        0.9,
        1.0
      );
      this._pushBillboardQuad(
        mx - rx * wingOff,
        my + 0.018 - flutter,
        mz - rz * wingOff,
        0.022 * scaleMult,
        0.022 * scaleMult,
        camera,
        beamColor,
        1.9,
        0.9,
        1.0
      );

      if (showBeam) {
        // Ethereal shimmering nanite repair cone from tiny drone emitter down to hull weld spot
        this._pushTaperedBeam(
          mx,
          my - 0.02 * scaleMult,
          mz,
          tx,
          ty,
          tz,
          0.042 * scaleMult,
          0.165 * scaleMult,
          camera,
          beamColor,
          2.15,
          0.9,
          17.0,
          0,
          phaseSeed
        );
        const weldPulse = (0.15 + 0.045 * Math.sin(time * 14.0 + phaseSeed * 11.0)) * scaleMult;
        this._pushBillboardQuad(tx, ty + 0.02, tz, weldPulse, weldPulse, camera, beamColor, 2.1, 0.72, 1.0);
        this._pushBillboardQuad(
          tx,
          ty + 0.02,
          tz,
          weldPulse * 1.35,
          weldPulse * 1.35,
          camera,
          beamColor,
          1.7,
          0.48,
          3.0
        );

        // Three tiny rising nanite motes around weld target
        for (let m = 0; m < 3; m++) {
          const moteT = (time * 1.65 + phaseSeed * 3.1 + m * 0.333) % 1.0;
          const moteAng = moteT * 5.4 + m * ((Math.PI * 2) / 3) + phaseSeed * 6.0;
          const spX = tx + Math.cos(moteAng) * 0.11 * scaleMult;
          const spZ = tz + Math.sin(moteAng) * 0.11 * scaleMult;
          const spY = ty + moteT * 0.32 * scaleMult;
          this._pushBillboardQuad(
            spX,
            spY,
            spZ,
            0.036 * scaleMult,
            0.036 * scaleMult,
            camera,
            beamColor,
            2.1,
            (1.0 - moteT) * 0.72,
            1.0
          );
        }
      }
    };

    const unitRepairDrones = sim?.unitRepairDrones || [];
    for (let i = 0; i < unitRepairDrones.length; i++) {
      const dr = unitRepairDrones[i];
      if (!dr || dr.hp <= 0) continue;
      const dx = lerp(dr.prevX ?? dr.x ?? 0, dr.x ?? 0, alpha);
      const dz = lerp(dr.prevZ ?? dr.z ?? 0, dr.z ?? 0, alpha);
      const fallbackY = this.sampleTerrainHeight(dx, dz) + 0.75;
      const dy = lerp(dr.prevY ?? dr.y ?? fallbackY, dr.y ?? fallbackY, alpha);
      if (dx + 3 < fxMinX || dx - 3 > fxMaxX || dz + 3 < fxMinZ || dz - 3 > fxMaxZ) continue;
      if (!this._isFriendlyTeam(sim, numVal(dr.team, 0)) && !this._isWorldVisible(sim, dx, dz)) continue;

      const fName = strVal(sim?.teams?.[dr.team]?.faction) || 'ironbloom';
      const etherealCol: RgbTuple =
        fName === 'chitin' ? [0.42, 1.0, 0.74] : fName === 'glassbone' ? [0.35, 0.96, 1.0] : [0.32, 0.95, 0.88];
      const coreCol: RgbTuple = fName === 'chitin' ? [0.74, 1.0, 0.52] : [0.78, 1.0, 0.96];
      const yaw = dr.yaw || 0;
      const bx = dr.beamX ?? dx;
      const by = dr.beamY ?? dy - 0.35;
      const bz = dr.beamZ ?? dz;

      renderMicroDrone(
        dx,
        dy,
        dz,
        bx,
        by,
        bz,
        Math.sin(yaw),
        Math.cos(yaw),
        coreCol,
        etherealCol,
        Boolean(dr.beamActive),
        dr.orbitSeed ?? i * 0.37,
        dr.hitFlash || 0,
        1.0
      );
    }

    const buildings = sim?.buildings || [];
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i] as RenderEntityData | undefined;
      if (!b || !b.selfRepairActive || (b.hp ?? 0) <= 0) continue;
      const bType = strVal(b.type);
      const bDef = BUILDINGS[bType] || { w: 2, h: 2 };
      const rx = (b.w ?? bDef.w) * TILE_SIZE * 0.44 + 0.4;
      const rz = (b.h ?? bDef.h) * TILE_SIZE * 0.44 + 0.4;
      const cullPad = Math.max(rx, rz) + 2.0;
      const bx = b.x ?? 0;
      const bz = b.z ?? 0;
      if (bx + cullPad < fxMinX || bx - cullPad > fxMaxX || bz + cullPad < fxMinZ || bz - cullPad > fxMaxZ) continue;
      if (!this._isFriendlyTeam(sim, numVal(b.team, 0)) && !this._isWorldVisible(sim, bx, bz)) continue;
      const by = (optNum(b.y) ?? this.sampleTerrainHeight(bx, bz)) + 1.25;
      const bDroneCount = Math.max(2, Math.min(3, Math.round(Math.max(b.w ?? 2, b.h ?? 2))));
      for (let d = 0; d < bDroneCount; d++) {
        const seed = numVal(b.id, i) * 1.7 + d * 2.094;
        const tLoc = time * (1.85 + d * 0.35) + seed;
        const mx = bx + Math.cos(tLoc) * rx + Math.sin(tLoc * 2.3) * 0.25;
        const mz = bz + Math.sin(tLoc * 0.92) * rz + Math.cos(tLoc * 1.9) * 0.25;
        const my = by + 0.72 + Math.sin(tLoc * 2.4) * 0.22;
        const vxDir = -Math.sin(tLoc) * rx;
        const vzDir = Math.cos(tLoc * 0.92) * rz;
        const weldOn = Math.sin(tLoc * 1.3 + d) > -0.25;
        renderMicroDrone(
          mx,
          my,
          mz,
          bx + Math.cos(tLoc) * rx * 0.55,
          by + 0.2,
          bz + Math.sin(tLoc * 0.92) * rz * 0.55,
          vxDir,
          vzDir,
          [0.78, 1.0, 0.96],
          [0.32, 0.95, 0.88],
          weldOn,
          (seed * 0.19) % 1,
          0,
          1.15
        );
      }
    }
  },

  _pushAlertPingsFx(
    this: RendererContext,
    sim: RenderSimulationLike | null | undefined,
    camera: CameraLike,
    time: number,
    fxBounds: CullBounds
  ): void {
    // 2e. 3D Battlefield Tactical Radar Alert Ping Markers (sim.alertPings)
    const { minX: fxMinX, maxX: fxMaxX, minZ: fxMinZ, maxZ: fxMaxZ } = fxBounds;
    const alertPings = sim?.alertPings || [];
    for (let i = 0; i < alertPings.length; i++) {
      const p = alertPings[i];
      if (!p) continue;
      const life = p.life ?? 1.0;
      if (life <= 0) continue;
      const px = p.x ?? p.wx ?? 0;
      const pz = p.z ?? p.wz ?? 0;
      if (px + 10 < fxMinX || px - 10 > fxMaxX || pz + 10 < fxMinZ || pz - 10 > fxMaxZ) continue;
      const py = this.sampleTerrainHeight(px, pz) + 0.14;
      const fade = clamp(life < 1.0 ? life : 1.0, 0, 1);
      const kind = p.kind || 'enemy';
      const col: RgbTuple =
        kind === 'attack' || kind === 'enemy'
          ? [1.0, 0.23, 0.36]
          : kind === 'unit_attack'
            ? [1.0, 0.68, 0.17]
            : kind === 'superweapon'
              ? [0.78, 0.26, 1.0]
              : [0.17, 0.96, 1.0];
      const colCore: RgbTuple = kind === 'superweapon' ? [0.17, 0.96, 1.0] : [1.0, 0.92, 0.85];

      // 2 staggered expanding tactical ground rings
      for (let rIdx = 0; rIdx < 2; rIdx++) {
        const phase = (time * 1.45 + i * 0.31 + rIdx * 0.5) % 1;
        const rr = 1.2 + phase * 4.4;
        const ra = (1.0 - phase) * 0.92 * fade;
        this._pushFxQuad(
          [px - rr, py, pz - rr],
          [px + rr, py, pz - rr],
          [px + rr, py, pz + rr],
          [px - rr, py, pz + rr],
          col,
          1.9,
          ra,
          3.0,
          1
        );
      }
      // Pulsing vertical tactical locator beam + diamond reticle overhead
      const pulse = 0.65 + 0.35 * Math.sin(time * 11.0 + i * 1.9);
      this._pushVerticalColumn(px, py, pz, 9.5, 0.22 * pulse, camera, col, 1.9, 0.42 * fade);
      this._pushBillboardQuad(
        px,
        py + 3.2 + Math.sin(time * 5.0 + i) * 0.35,
        pz,
        0.95 * pulse,
        0.95 * pulse,
        camera,
        colCore,
        2.2,
        0.92 * fade,
        1.0
      );
    }
  },

  _pushTrafficLightTrailsFx(
    this: RendererContext,
    sim: RenderSimulationLike | null | undefined,
    camera: CameraLike
  ): void {
    // 4b. Slim Blade-Runner Hover-Car & Ground-Car Light Trails (camera-culled to zero off-screen FX cost)
    const ambBounds = this._ambientCullBounds || this._computeAmbientCullBounds(camera);
    const { minX: cMinX, maxX: cMaxX, minZ: cMinZ, maxZ: cMaxZ } = ambBounds;
    const hoverTraffic = sim?.hoverTraffic || [];
    const TAIL_PALETTE: RgbTuple[] = [
      [1.0, 0.24, 0.22], // neon crimson
      [1.0, 0.22, 0.64], // blade-runner magenta
      [1.0, 0.64, 0.18], // warm amber
    ];
    const HEAD_PALETTE: RgbTuple[] = [
      [0.92, 0.98, 1.0], // crisp white
      [0.24, 0.94, 1.0], // electric cyan
    ];
    for (let i = 0; i < hoverTraffic.length; i++) {
      const car = hoverTraffic[i];
      if (!car) continue;
      if (car.x < cMinX || car.x > cMaxX || car.z < cMinZ || car.z > cMaxZ) continue;
      if (!this._isWorldVisible(sim, car.x, car.z)) continue;
      const sc = car.scale ?? 1.0;
      const tier = car.tier ?? 1;
      const vx = car.vx || 0;
      const vz = car.vz || 0;
      const spd = Math.hypot(vx, vz);
      const fx = spd > 0.01 ? vx / spd : Math.sin(car.yaw || 0);
      const fz = spd > 0.01 ? vz / spd : Math.cos(car.yaw || 0);
      const rx = -fz;
      const rz = fx;
      const ty = (car.y ?? 4.0) + 0.015 * sc;
      const side = 0.066 * sc;
      const backStart = 0.23 * sc;
      const tailLen = (0.72 + tier * 0.28 + Math.min(spd * 0.055, 0.95)) * sc;
      const frontStart = 0.24 * sc;
      const headLen = (0.42 + tier * 0.1) * sc;
      const tailHalfW = 0.022 * sc;
      const headHalfW = 0.017 * sc;
      const tailCol = TAIL_PALETTE[(((car.colorStyle ?? i) % 3) + 3) % 3];
      const headCol = HEAD_PALETTE[(((car.colorStyle ?? i) % 2) + 2) % 2];

      for (let s = -1; s <= 1; s += 2) {
        const sx = rx * side * s;
        const sz = rz * side * s;
        // Razor-slim twin taillight ribbons behind miniature thrusters
        this._pushGroundLine(
          car.x + sx - fx * backStart,
          ty,
          car.z + sz - fz * backStart,
          car.x + sx - fx * (backStart + tailLen),
          ty,
          car.z + sz - fz * (backStart + tailLen),
          tailHalfW,
          tailCol,
          2.0,
          0.78,
          0
        );
        // Slim twin forward headlight beams
        this._pushGroundLine(
          car.x + sx * 0.78 + fx * frontStart,
          ty,
          car.z + sz * 0.78 + fz * frontStart,
          car.x + sx * 0.78 + fx * (frontStart + headLen),
          ty,
          car.z + sz * 0.78 + fz * (frontStart + headLen),
          headHalfW,
          headCol,
          1.6,
          0.42,
          0
        );
      }
    }

    // Crisp miniature headlight glint & slim red taillight streaks for visible ground traffic
    const groundTraffic = sim?.groundTraffic || [];
    const G_HEAD_WARM: RgbTuple = [1.0, 0.95, 0.8];
    const G_HEAD_CYAN: RgbTuple = [0.4, 0.94, 1.0];
    const G_TAIL_RED: RgbTuple = [1.0, 0.2, 0.18];
    for (let i = 0; i < groundTraffic.length; i++) {
      const car = groundTraffic[i];
      if (!car || car.alive === false) continue;
      if (car.x < cMinX || car.x > cMaxX || car.z < cMinZ || car.z > cMaxZ) continue;
      if (!this._isWorldVisible(sim, car.x, car.z)) continue;
      const sc = car.scale ?? 1.0;
      const yaw = car.yaw || 0;
      const fx = Math.sin(yaw);
      const fz = Math.cos(yaw);
      const rx = -fz;
      const rz = fx;
      const gy = (car.y !== undefined ? car.y : this.sampleTerrainHeight(car.x, car.z)) + 0.068 * sc;
      const side = 0.056 * sc;
      const nose = 0.205 * sc;
      const rear = 0.205 * sc;
      const headLen = 0.28 * sc;
      const tailLen = 0.34 * sc;
      const headCol = ((car.colorStyle ?? i) & 1) === 0 ? G_HEAD_WARM : G_HEAD_CYAN;

      for (let s = -1; s <= 1; s += 2) {
        const sx = rx * side * s;
        const sz = rz * side * s;
        this._pushGroundLine(
          car.x + sx + fx * nose,
          gy,
          car.z + sz + fz * nose,
          car.x + sx + fx * (nose + headLen),
          gy,
          car.z + sz + fz * (nose + headLen),
          0.015 * sc,
          headCol,
          1.75,
          0.54,
          0
        );
        this._pushGroundLine(
          car.x + sx - fx * rear,
          gy,
          car.z + sz - fz * rear,
          car.x + sx - fx * (rear + tailLen),
          gy,
          car.z + sz - fz * (rear + tailLen),
          0.016 * sc,
          G_TAIL_RED,
          2.0,
          0.66,
          0
        );
      }
    }
  },

  _pushAmbientLifeFx(
    this: RendererContext,
    sim: RenderSimulationLike | null | undefined,
    camera: CameraLike,
    time: number,
    fxBounds: CullBounds
  ): void {
    if (!isAmbientLifeEnabled(this.perfRelief)) return;
    const isWorldVis = (wx: number, wz: number): boolean => this._isWorldVisible(sim, wx, wz);
    const sampleH = (wx: number, wz: number): number => this.sampleTerrainHeight(wx, wz);

    // 1. Dust devils spinning gently across dry open flats
    const dustDevils = collectOpenFlatDustDevils(
      sim,
      fxBounds,
      this._envUniforms?.wetness ?? 0,
      this._envUniforms?.snow ?? 0,
      isWorldVis,
      sampleH
    );
    const dustCol: RgbTuple = [0.76, 0.66, 0.52];
    for (let i = 0; i < dustDevils.length; i++) {
      const dd = dustDevils[i];
      const wobbleX = Math.sin(time * 0.42 + dd.seed) * 1.4;
      const wobbleZ = Math.cos(time * 0.37 + dd.seed * 1.3) * 1.4;
      const cx = dd.x + wobbleX;
      const cz = dd.z + wobbleZ;
      for (let k = 0; k < 5; k++) {
        const lift = (time * 0.55 + k * 0.2 + dd.seed * 0.1) % 1.0;
        const ang = time * 4.8 + k * 1.256 + lift * 5.2 + dd.seed;
        const rad = dd.radius * (0.28 + lift * 0.85);
        const px = cx + Math.cos(ang) * rad;
        const pz = cz + Math.sin(ang) * rad;
        const py = dd.y + 0.15 + lift * 2.8;
        const sz = 0.24 + lift * 0.32;
        const alpha = Math.sin(lift * Math.PI) * 0.36;
        this._pushBillboardQuad(px, py, pz, sz, sz, camera, dustCol, 0.0, alpha, 2.0);
      }
    }

    // 2. Moths fluttering under lit high-mast lamps (stronger dusk/night)
    const nightAmt = this._envUniforms?.night ?? 0;
    const mothClusters = collectHighMastLampMoths(this.staticProps, fxBounds, isWorldVis, sampleH);
    const mothCol: RgbTuple = [1.0, 0.92, 0.68];
    const mothAlpha = 0.45 + nightAmt * 0.42;
    for (let i = 0; i < mothClusters.length; i++) {
      const mc = mothClusters[i];
      for (let m = 0; m < 4; m++) {
        const ph = mc.seed + m * 1.71;
        const t = time * (3.6 + (m % 3) * 0.85) + ph;
        const mx = mc.x + Math.sin(t) * 0.46 + Math.cos(t * 2.1) * 0.14;
        const my = mc.y - 0.12 + Math.sin(t * 1.7 + 0.6) * 0.24;
        const mz = mc.z + Math.cos(t * 0.92) * 0.46 + Math.sin(t * 1.9) * 0.14;
        this._pushBillboardQuad(mx, my, mz, 0.065, 0.065, camera, mothCol, 1.4, mothAlpha, 1.0);
      }
    }

    // 3. Animated skyDrone orbits circling landfill & industrial scenes
    const skyDrones = collectIndustrialSkyDrones(sim, this.staticProps, fxBounds, isWorldVis, sampleH);
    const cyanGlow: RgbTuple = [0.24, 0.94, 1.0];
    const amberGlow: RgbTuple = [1.0, 0.68, 0.22];
    for (let i = 0; i < skyDrones.length; i++) {
      const sd = skyDrones[i];
      const ang = time * sd.speed + sd.seed;
      const dx = sd.cx + Math.cos(ang) * sd.rx;
      const dz = sd.cz + Math.sin(ang) * sd.rz;
      const dy = sd.cy + Math.sin(time * 1.6 + sd.seed) * 0.35;
      const tx = sd.cx + Math.cos(ang - 0.14) * sd.rx;
      const tz = sd.cz + Math.sin(ang - 0.14) * sd.rz;
      const ty = sd.cy + Math.sin((time - 0.14 / sd.speed) * 1.6 + sd.seed) * 0.35;
      this._pushGroundLine(tx, ty, tz, dx, dy, dz, 0.032, cyanGlow, 1.85, 0.72, 0);
      this._pushBillboardQuad(dx, dy, dz, 0.18, 0.18, camera, PALETTE.ink, 0.0, 0.94, 5.0);
      const navCol = (Math.floor(time * 1.5 + i) & 1) === 0 ? cyanGlow : amberGlow;
      this._pushBillboardQuad(dx, dy + 0.04, dz, 0.11, 0.11, camera, navCol, 2.0, 0.92, 1.0);
    }
  },
};
