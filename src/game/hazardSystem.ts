/**
 * Wave 2 — Tactical Map Hazards System (HazardSystem)
 * Standalone, zero-DOM ES module consuming `sim.map.stealthParks`, `geoVents`,
 * `cryoLeaks`, and `streetTransformers` (with safe symmetric defaults):
 *  1. Stealth Bio-Parks: conceals ground units (`u.inStealthPark = true`) unless firing
 *     or revealed by Recon Sweep / Overwatch / adjacent detector (`dist <= 4.5`).
 *  2. Geothermal Vents: rhythmic 45s eruptions (`radius: 5.0`) suppressed by nearby
 *     `geotap` buildings (`<= 3.5`u), granting `+120` bonus power per tapped vent.
 *  3. Cryo-Coolant Leaks: slows heavy ground vehicles by 40% (`speedMult: 0.6`) or
 *     flash-boils into a 10s blinding steam cloud on flame/thermite hit.
 *  4. Live Street Transformers: destructible `250 HP` nodes unleashing a 4.5s EMP
 *     chain-arc on destruction.
 *  5. Terrain Speed Multiplier (`getTerrainSpeedMult(unit)`): `0.75` on `BIOME.FORD (7)`
 *     combined with Cryo-Coolant slowdown.
 */

import { popupText } from './simTextKeys.js';
import { breakWorldStructure } from './sim/structuralDebris.js';
import { finishAt } from './sim/blackHole.js';
import { TILE_SIZE, MAP_SIZE, WORLD_SIZE, clamp } from '../engine/math.js';
import { isCityBuildingProp } from '../assets/propClassification.js';
import { BIOME } from './mapGen.js';
import type { BuildingState, SimulationLike, UnitState } from './types.js';
import {
  WorldSystemBase,
  applyUnitDamageFallback,
  forEachLivingUnit,
  getBuildingEdgeDist,
  getCardinalOffsets,
  getGroundY,
  isPositionRevealedBySensors,
  resolveWorldPos,
  type ReconZoneLike,
} from './worldSystemHelpers.js';

export const BIOME_FORD = BIOME.FORD ?? 7;

export const STEALTH_PARK_DEFAULT_RADIUS = 8.5;
export const STEALTH_DETECTOR_RADIUS = 4.5;

export const GEOVENT_ERUPTION_INTERVAL = 45.0;
export const GEOVENT_BLAST_RADIUS = 5.0;
export const GEOVENT_BLAST_DAMAGE = 110;
export const GEOTAP_SUPPRESS_RADIUS = 3.5;
export const GEOTAP_POWER_BONUS = 240;

export const CRYO_LEAK_DEFAULT_RADIUS = 6.5;
export const CRYO_HEAVY_SPEED_MULT = 0.6;
export const CRYO_LIGHT_SPEED_MULT = 0.78;
export const CRYO_CHILL_LINGER = 1.6;
export const CRYO_STEAM_DURATION = 10.0;
export const CRYO_STEAM_RADIUS = 8.0;
export const FORD_SPEED_MULT = 0.75;

export const TRANSFORMER_MAX_HP = 250;
export const TRANSFORMER_EMP_RADIUS = 9.0;
export const TRANSFORMER_EMP_DURATION = 4.5;
export const TRANSFORMER_ARC_DAMAGE = 35;

export const HEAVY_CRYO_VEHICLES = new Set(['tank', 'siege', 'railgun', 'mcv', 'harvester', 'leviathan']);

export interface HazardPosInput {
  id?: number | string;
  wx?: number;
  wz?: number;
  x?: number;
  z?: number;
  tx?: number;
  tz?: number;
  pumpTx?: number;
  pumpTz?: number;
  pumpX?: number;
  pumpZ?: number;
  sealed?: boolean;
  radius?: number;
  eruptionInterval?: number;
  eruptionTimer?: number;
  steamRadius?: number;
  steamTimer?: number;
  hp?: number;
  maxHp?: number;
  empRadius?: number;
  empDuration?: number;
  empDamage?: number;
}

export interface StealthPark {
  id: number | string;
  x: number;
  y: number;
  z: number;
  radius: number;
  pulsePhase: number;
}

export interface GeoVent {
  id: number | string;
  x: number;
  y: number;
  z: number;
  radius: number;
  eruptionInterval: number;
  eruptionTimer: number;
  activeBlastTimer: number;
  suppressed: boolean;
  tappedByTeam: number;
  tappedBuildingId: number | null;
}

export interface CryoLeak {
  id: number | string;
  x: number;
  y: number;
  z: number;
  radius: number;
  steamRadius: number;
  steamTimer: number;
  sealed: boolean;
  pumpX: number;
  pumpZ: number;
}

export interface StreetTransformer {
  id: number | string;
  x: number;
  y: number;
  z: number;
  hp: number;
  maxHp: number;
  destroyed: boolean;
  empRadius: number;
  empDuration: number;
  empDamage: number;
  hitFlash: number;
  arcTimer: number;
}

export interface HazardSimLike extends Omit<SimulationLike, 'map'> {
  map?: NonNullable<SimulationLike['map']> & {
    biomes?: Uint8Array;
    walkGrid?: Uint8Array;
    props?: Array<{ type?: string; x?: number; z?: number; scale?: number; state?: string }>;
    stealthParks?: HazardPosInput[];
    geoVents?: HazardPosInput[];
    cryoLeaks?: HazardPosInput[];
    streetTransformers?: HazardPosInput[];
    tileToWorld?: (tx: number, tz: number) => { x: number; z: number };
  };
  popups?: Array<Record<string, unknown>>;
  reconZones?: ReconZoneLike[];
  repairDrones?: Array<{ x: number; z: number; hp: number; empTimer?: number }>;
  projectiles?: Array<{ x: number; z: number; type?: string; projectile?: string; kind?: string }>;
  isEnemyTeam?: (teamA: number, teamB: number) => boolean;
  pushAudioEvent?: (kind: string, data?: Record<string, unknown>) => void;
  pushEffect?: (effect: Record<string, unknown>) => void;
  damageUnit?: (unit: UnitState, dmg: number, source: unknown, opts?: Record<string, unknown>) => void;
}

function isOpenCryoSpot(sim: HazardSimLike | null | undefined, wx: number, wz: number): boolean {
  const map = sim?.map;
  if (!map) return true;
  const tx = clamp(Math.floor(wx / TILE_SIZE), 0, MAP_SIZE - 1);
  const tz = clamp(Math.floor(wz / TILE_SIZE), 0, MAP_SIZE - 1);
  const idx = tz * MAP_SIZE + tx;
  const biome = map.biomes ? map.biomes[idx] : BIOME.CONCRETE;
  if (biome === BIOME.SEEP || biome === BIOME.CLIFF || biome === BIOME.WATER) return false;
  if (map.walkGrid && map.walkGrid[idx] !== 1) return false;

  const buildings = sim?.buildings || [];
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b || b.hp <= 0) continue;
    if (getBuildingEdgeDist(wx, wz, b) < 2.2) return false;
  }

  const props = map.props || [];
  for (let i = 0; i < props.length; i++) {
    const p = props[i];
    if (!p || p.state === 'destroyed') continue;
    const px = p.x ?? 0;
    const pz = p.z ?? 0;
    if (isCityBuildingProp(p.type)) {
      const clearR = 3.6 + (p.scale ?? 1.0) * 1.1;
      if (Math.hypot(px - wx, pz - wz) < clearR) return false;
    }
  }
  return true;
}

function snapCryoToOpenGround(sim: HazardSimLike | null | undefined, wx: number, wz: number): { x: number; z: number } {
  if (isOpenCryoSpot(sim, wx, wz)) {
    return { x: wx, z: wz };
  }
  const baseTx = clamp(Math.floor(wx / TILE_SIZE), 2, MAP_SIZE - 3);
  const baseTz = clamp(Math.floor(wz / TILE_SIZE), 2, MAP_SIZE - 3);
  for (let r = 1; r <= 14; r++) {
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.abs(dx) !== r && Math.abs(dz) !== r) continue;
        const tx = baseTx + dx;
        const tz = baseTz + dz;
        if (tx < 2 || tx >= MAP_SIZE - 2 || tz < 2 || tz >= MAP_SIZE - 2) continue;
        const cx = (tx + 0.5) * TILE_SIZE;
        const cz = (tz + 0.5) * TILE_SIZE;
        if (isOpenCryoSpot(sim, cx, cz)) {
          return { x: cx, z: cz };
        }
      }
    }
  }
  return { x: wx, z: wz };
}

export class HazardSystem extends WorldSystemBase<HazardSimLike> {
  stealthParks: StealthPark[];
  geoVents: GeoVent[];
  cryoLeaks: CryoLeak[];
  streetTransformers: StreetTransformer[];
  _nextParkId: number;
  _nextVentId: number;
  _nextCryoId: number;
  _nextTransformerId: number;
  _geoTapCacheTick: number;
  _geoTapCacheInfVer: number;
  _geoTapCacheBldLen: number;
  _geoTapPowerByTeam: number[];
  _geoTapByVent: Array<BuildingState | null>;

  constructor(sim: HazardSimLike) {
    super(sim, '#6ef7ff', true);
    this.stealthParks = [];
    this.geoVents = [];
    this.cryoLeaks = [];
    this.streetTransformers = [];

    this._nextParkId = 1;
    this._nextVentId = 1;
    this._nextCryoId = 1;
    this._nextTransformerId = 1;
    this._geoTapCacheTick = -1;
    this._geoTapCacheInfVer = -1;
    this._geoTapCacheBldLen = -1;
    this._geoTapPowerByTeam = [0, 0, 0, 0, 0, 0, 0, 0];
    this._geoTapByVent = [];

    this._initFeatures();
  }

  private readonly nearby: UnitState[] = [];
  private candidates(x: number, z: number, radius: number) {
    const sim = this.sim as HazardSimLike & {
      _querySpatialUnits?: (x: number, z: number, r: number, air: boolean, out: UnitState[]) => UnitState[];
    };
    return sim?._querySpatialUnits?.(x, z, radius, true, this.nearby) ?? sim?.units ?? [];
  }
  private _forEachActiveUnitInRadius(
    x: number,
    z: number,
    radius: number,
    visitor: (u: UnitState, dist: number) => void
  ): void {
    forEachLivingUnit(this.sim, (u) => {
      if (u.garrisonedIn) return;
      const dist = Math.hypot(u.x - x, u.z - z);
      if (dist <= radius) visitor(u, dist);
    });
  }

  _initFeatures(): void {
    const sim = this.sim;
    const map = sim?.map;
    const mid = WORLD_SIZE * 0.5;

    // 1. Stealth Bio-Parks
    if (Array.isArray(map?.stealthParks)) {
      for (let i = 0; i < map.stealthParks.length; i++) {
        const pt = map.stealthParks[i];
        const pos = resolveWorldPos(sim, pt);
        if (!pos) continue;
        this.stealthParks.push({
          id: pt.id ?? this._nextParkId++,
          x: pos.x,
          y: getGroundY(sim, pos.x, pos.z),
          z: pos.z,
          radius: typeof pt.radius === 'number' && Number.isFinite(pt.radius) ? pt.radius : STEALTH_PARK_DEFAULT_RADIUS,
          pulsePhase: (i * 1.4) % (Math.PI * 2),
        });
      }
    } else {
      const off = WORLD_SIZE * 0.16;
      const defaults = [
        { x: mid - off, z: mid - off * 0.35 },
        { x: mid + off, z: mid + off * 0.35 },
      ];
      for (let i = 0; i < defaults.length; i++) {
        const p = defaults[i];
        this.stealthParks.push({
          id: this._nextParkId++,
          x: p.x,
          y: getGroundY(sim, p.x, p.z),
          z: p.z,
          radius: STEALTH_PARK_DEFAULT_RADIUS,
          pulsePhase: i * Math.PI,
        });
      }
    }

    // 2. Geothermal Vents
    if (Array.isArray(map?.geoVents)) {
      for (let i = 0; i < map.geoVents.length; i++) {
        const pt = map.geoVents[i];
        const pos = resolveWorldPos(sim, pt);
        if (!pos) continue;
        const interval =
          typeof pt.eruptionInterval === 'number' && Number.isFinite(pt.eruptionInterval)
            ? pt.eruptionInterval
            : GEOVENT_ERUPTION_INTERVAL;
        this.geoVents.push({
          id: pt.id ?? this._nextVentId++,
          x: pos.x,
          y: getGroundY(sim, pos.x, pos.z),
          z: pos.z,
          radius: typeof pt.radius === 'number' && Number.isFinite(pt.radius) ? pt.radius : GEOVENT_BLAST_RADIUS,
          eruptionInterval: interval,
          eruptionTimer:
            typeof pt.eruptionTimer === 'number' && Number.isFinite(pt.eruptionTimer) ? pt.eruptionTimer : interval,
          activeBlastTimer: 0,
          suppressed: false,
          tappedByTeam: -1,
          tappedBuildingId: null,
        });
      }
    } else {
      const off = WORLD_SIZE * 0.19;
      const defaults = [
        { x: mid - off, z: mid + off * 0.5 },
        { x: mid + off, z: mid - off * 0.5 },
      ];
      for (let i = 0; i < defaults.length; i++) {
        const p = defaults[i];
        this.geoVents.push({
          id: this._nextVentId++,
          x: p.x,
          y: getGroundY(sim, p.x, p.z),
          z: p.z,
          radius: GEOVENT_BLAST_RADIUS,
          eruptionInterval: GEOVENT_ERUPTION_INTERVAL,
          eruptionTimer: GEOVENT_ERUPTION_INTERVAL,
          activeBlastTimer: 0,
          suppressed: false,
          tappedByTeam: -1,
          tappedBuildingId: null,
        });
      }
    }

    // 3. Cryo-Coolant Leaks (snapped cleanly onto open walkable pavement away from skyscrapers/buildings)
    if (Array.isArray(map?.cryoLeaks)) {
      for (let i = 0; i < map.cryoLeaks.length; i++) {
        const pt = map.cryoLeaks[i];
        const rawPos = resolveWorldPos(sim, pt);
        if (!rawPos) continue;
        const pos = snapCryoToOpenGround(sim, rawPos.x, rawPos.z);
        const pumpX =
          typeof pt.pumpX === 'number' && Number.isFinite(pt.pumpX)
            ? pt.pumpX
            : typeof pt.pumpTx === 'number' && Number.isFinite(pt.pumpTx)
              ? (pt.pumpTx + 0.5) * TILE_SIZE
              : pos.x;
        const pumpZ =
          typeof pt.pumpZ === 'number' && Number.isFinite(pt.pumpZ)
            ? pt.pumpZ
            : typeof pt.pumpTz === 'number' && Number.isFinite(pt.pumpTz)
              ? (pt.pumpTz + 0.5) * TILE_SIZE
              : pos.z;
        this.cryoLeaks.push({
          id: pt.id ?? this._nextCryoId++,
          x: pos.x,
          y: getGroundY(sim, pos.x, pos.z),
          z: pos.z,
          radius: typeof pt.radius === 'number' && Number.isFinite(pt.radius) ? pt.radius : CRYO_LEAK_DEFAULT_RADIUS,
          steamRadius:
            typeof pt.steamRadius === 'number' && Number.isFinite(pt.steamRadius) ? pt.steamRadius : CRYO_STEAM_RADIUS,
          steamTimer:
            typeof pt.steamTimer === 'number' && Number.isFinite(pt.steamTimer) ? Math.max(0, pt.steamTimer) : 0,
          sealed: Boolean(pt.sealed),
          pumpX,
          pumpZ,
        });
      }
    } else {
      const off = WORLD_SIZE * 0.11;
      const defaults = [
        { x: mid + off, z: mid - off },
        { x: mid - off, z: mid + off },
      ];
      for (let i = 0; i < defaults.length; i++) {
        const pos = snapCryoToOpenGround(sim, defaults[i].x, defaults[i].z);
        this.cryoLeaks.push({
          id: this._nextCryoId++,
          x: pos.x,
          y: getGroundY(sim, pos.x, pos.z),
          z: pos.z,
          radius: CRYO_LEAK_DEFAULT_RADIUS,
          steamRadius: CRYO_STEAM_RADIUS,
          steamTimer: 0,
          sealed: false,
          pumpX: pos.x,
          pumpZ: pos.z,
        });
      }
    }

    // 4. Live Street Transformers
    if (Array.isArray(map?.streetTransformers)) {
      for (let i = 0; i < map.streetTransformers.length; i++) {
        const pt = map.streetTransformers[i];
        const pos = resolveWorldPos(sim, pt);
        if (!pos) continue;
        const maxHp = typeof pt.maxHp === 'number' && Number.isFinite(pt.maxHp) ? pt.maxHp : TRANSFORMER_MAX_HP;
        this.streetTransformers.push({
          id: pt.id ?? this._nextTransformerId++,
          x: pos.x,
          y: getGroundY(sim, pos.x, pos.z),
          z: pos.z,
          hp: typeof pt.hp === 'number' && Number.isFinite(pt.hp) ? pt.hp : maxHp,
          maxHp,
          destroyed: false,
          empRadius:
            typeof pt.empRadius === 'number' && Number.isFinite(pt.empRadius) ? pt.empRadius : TRANSFORMER_EMP_RADIUS,
          empDuration:
            typeof pt.empDuration === 'number' && Number.isFinite(pt.empDuration)
              ? pt.empDuration
              : TRANSFORMER_EMP_DURATION,
          empDamage:
            typeof pt.empDamage === 'number' && Number.isFinite(pt.empDamage) ? pt.empDamage : TRANSFORMER_ARC_DAMAGE,
          hitFlash: 0,
          arcTimer: 0,
        });
      }
    } else {
      const off = WORLD_SIZE * 0.13;
      const defaults = getCardinalOffsets(mid, off);
      for (let i = 0; i < defaults.length; i++) {
        const p = defaults[i];
        this.streetTransformers.push({
          id: this._nextTransformerId++,
          x: p.x,
          y: getGroundY(sim, p.x, p.z),
          z: p.z,
          hp: TRANSFORMER_MAX_HP,
          maxHp: TRANSFORMER_MAX_HP,
          destroyed: false,
          empRadius: TRANSFORMER_EMP_RADIUS,
          empDuration: TRANSFORMER_EMP_DURATION,
          empDamage: TRANSFORMER_ARC_DAMAGE,
          hitFlash: 0,
          arcTimer: 0,
        });
      }
    }
  }

  _isInStealthParkPos(x: number, z: number): boolean {
    for (let i = 0; i < this.stealthParks.length; i++) {
      const p = this.stealthParks[i];
      const dx = x - p.x;
      if (Math.abs(dx) <= p.radius && Math.hypot(dx, z - p.z) <= p.radius) return true;
    }
    return false;
  }

  _isInSteamCloudPos(x: number, z: number): boolean {
    for (let i = 0; i < this.cryoLeaks.length; i++) {
      const c = this.cryoLeaks[i];
      if (!c.sealed && c.steamTimer > 0 && Math.hypot(x - c.x, z - c.z) <= (c.steamRadius || c.radius)) {
        return true;
      }
    }
    return false;
  }

  _isRevealedByViewer(x: number, z: number, subjectTeam: number, viewerTeam: number): boolean {
    return isPositionRevealedBySensors(this.sim, x, z, subjectTeam, viewerTeam, {
      baseRadius: STEALTH_DETECTOR_RADIUS,
      isAlly: (a, b) => this._isAlly(a, b),
      isEnemy: (a, b) => this._isEnemy(a, b),
    });
  }

  isUnitConcealed(unit: UnitState | null | undefined, viewerTeam?: number | null): boolean {
    if (!unit || unit.hp <= 0 || unit.flying || unit.garrisonedIn) return false;
    if (viewerTeam !== undefined && viewerTeam !== null && viewerTeam >= 0) {
      if (this._isAlly(viewerTeam, unit.team)) return false;
    }

    if (((unit.firingRevealTimer as number) || 0) > 0) return false;
    if (((unit.exposedTimer as number) || 0) > 0) return false;

    const inPark = Boolean(unit.inStealthPark) || this._isInStealthParkPos(unit.x, unit.z);
    const inSteam = Boolean(unit.inSteamCloud) || this._isInSteamCloudPos(unit.x, unit.z);
    if (!inPark && !inSteam) return false;

    const vTeam = viewerTeam !== undefined && viewerTeam !== null ? viewerTeam : -1;
    if (this._isRevealedByViewer(unit.x, unit.z, unit.team, vTeam)) return false;

    return true;
  }

  getAccuracyMult(unit: UnitState | null | undefined): number {
    if (!unit) return 1.0;
    if (Boolean(unit.inSteamCloud) || this._isInSteamCloudPos(unit.x, unit.z)) {
      return 0.55;
    }
    return 1.0;
  }

  getTerrainSpeedMult(unit: UnitState | null | undefined): number {
    if (!unit || (unit.hp !== undefined && unit.hp <= 0) || unit.flying) return 1.0;
    let mult = 1.0;

    // 1. BIOME.FORD (7) -> 0.75 (-25%) for ground units (hover units glide above shallow fords)
    const map = this.sim?.map;
    if (map?.biomes && unit.movementClass !== 'hover' && !unit.hover) {
      const tx = clamp(Math.floor(unit.x / TILE_SIZE), 0, MAP_SIZE - 1);
      const tz = clamp(Math.floor(unit.z / TILE_SIZE), 0, MAP_SIZE - 1);
      const biome = map.biomes[tz * MAP_SIZE + tx];
      if (biome === BIOME_FORD) {
        mult *= FORD_SPEED_MULT;
      }
    }

    // 2. Cryo-Coolant Leaks -> -40% heavy ground vehicles, -22% light ground units (hover/airships unaffected)
    if (unit.movementClass !== 'hover' && !unit.hover) {
      for (let i = 0; i < this.cryoLeaks.length; i++) {
        const c = this.cryoLeaks[i];
        if (!c.sealed && c.steamTimer <= 0 && Math.hypot(unit.x - c.x, unit.z - c.z) <= c.radius) {
          mult *= HEAVY_CRYO_VEHICLES.has(unit.type) ? CRYO_HEAVY_SPEED_MULT : CRYO_LIGHT_SPEED_MULT;
          break;
        }
      }
    }

    return mult;
  }

  sealCryoLeak(engineer: UnitState | null | undefined, leakId: number | string | null = null): CryoLeak | null {
    if (this.sim?.mutators?.sceneRules === false) return null;
    if (!engineer || engineer.hp <= 0 || !(engineer.isEngineer || engineer.type === 'engineer')) return null;
    if (this.sim?.gameMode === 'siege_protocol' && this.sim?.teams?.[engineer.team]?.isWaveDirector) {
      return null;
    }

    let target: CryoLeak | null = null;
    if (leakId !== null && leakId !== undefined) {
      target = this.cryoLeaks.find((c) => !c.sealed && (c.id === leakId || String(c.id) === String(leakId))) || null;
      if (!target) return null;
      const d = Math.hypot(engineer.x - target.pumpX, engineer.z - target.pumpZ);
      if (d > 4.2) return null;
    } else {
      let bestDist = 4.2;
      for (let i = 0; i < this.cryoLeaks.length; i++) {
        const c = this.cryoLeaks[i];
        if (c.sealed) continue;
        const d = Math.hypot(engineer.x - c.pumpX, engineer.z - c.pumpZ);
        if (d <= bestDist) {
          bestDist = d;
          target = c;
        }
      }
    }
    if (!target) return null;

    target.sealed = true;
    target.steamTimer = 0;
    this._netVer++;
    this._emitPopup(popupText('popup.cryo'), target.pumpX, target.pumpZ, engineer.team, '#54d9ff');
    this._emitAudio('cryo_sealed', { x: target.pumpX, z: target.pumpZ, leakId: target.id, team: engineer.team });
    return target;
  }

  triggerFlashBoil(wx: number, wz: number, r = 5.0): number {
    if (!Number.isFinite(wx) || !Number.isFinite(wz)) return 0;
    const hitRadius = Math.max(0, Number.isFinite(r) ? r : 5.0);
    let boiledCount = 0;

    for (let i = 0; i < this.cryoLeaks.length; i++) {
      const c = this.cryoLeaks[i];
      if (c.sealed) continue;
      if (Math.hypot(c.x - wx, c.z - wz) <= c.radius + hitRadius) {
        c.steamTimer = CRYO_STEAM_DURATION;
        boiledCount++;
        this.sim?.pushEffect?.({
          type: 'steam_cloud',
          x: c.x,
          y: c.y + 1.0,
          z: c.z,
          radius: c.steamRadius || CRYO_STEAM_RADIUS,
          life: 1.5,
          maxLife: 1.5,
        });
        this._emitPopup(popupText('popup.boil'), c.x, c.z, 0, '#d8f6ff');
        this._emitAudio('cryo_flash_boil', { x: c.x, z: c.z, leakId: c.id });
      }
    }

    if (boiledCount > 0) this._netVer++;
    return boiledCount;
  }

  damageTransformer(
    idOrObj: number | StreetTransformer | { id?: number } | null | undefined,
    dmg: number,
    attacker: { team?: number } | null = null,
    projectile?: string
  ): { destroyed: boolean; transformer: StreetTransformer; hp: number; stunnedCount: number } | null {
    if (!Number.isFinite(dmg) || dmg <= 0) return null;
    if (
      this.sim?.gameMode === 'siege_protocol' &&
      typeof attacker?.team === 'number' &&
      attacker.team >= 0 &&
      this.sim?.teams?.[attacker.team]?.isWaveDirector
    ) {
      return null;
    }
    const t =
      typeof idOrObj === 'object'
        ? this.streetTransformers.find((item) => item === idOrObj || item.id === idOrObj?.id)
        : this.streetTransformers.find((item) => item.id === idOrObj);
    if (!t || t.destroyed) return null;

    t.hp = Math.max(0, t.hp - dmg);
    t.hitFlash = 1.0;
    this._netVer++;

    if (t.hp > 0) {
      return { destroyed: false, transformer: t, hp: t.hp, stunnedCount: 0 };
    }

    t.destroyed = true;
    breakWorldStructure(
      this.sim,
      t,
      'street_transformer',
      0.82,
      finishAt(this.sim, t.x, t.z, projectile),
      attacker?.team
    );
    t.arcTimer = 1.5;
    let stunnedCount = 0;
    const sim = this.sim;

    if (sim) {
      const empR = t.empRadius || TRANSFORMER_EMP_RADIUS;
      const empDur = t.empDuration || TRANSFORMER_EMP_DURATION;
      const arcDmg = t.empDamage || TRANSFORMER_ARC_DAMAGE;

      this._forEachActiveUnitInRadius(t.x, t.z, empR, (u, dist) => {
        u.empTimer = Math.max(u.empTimer || 0, empDur);
        const falloff = clamp(1.0 - (dist / Math.max(0.1, empR)) * 0.5, 0.45, 1.0);
        applyUnitDamageFallback(sim, u, Math.round(arcDmg * falloff), attacker, { isTransformerEmp: true });
        stunnedCount++;
      });

      const drones = sim.repairDrones || [];
      for (let i = 0; i < drones.length; i++) {
        const d = drones[i];
        if (!d || d.hp <= 0) continue;
        if (Math.hypot(d.x - t.x, d.z - t.z) <= empR) {
          d.empTimer = Math.max(d.empTimer || 0, empDur);
          stunnedCount++;
        }
      }

      const buildings = sim.buildings || [];
      for (let i = 0; i < buildings.length; i++) {
        const b = buildings[i];
        if (b && b.hp > 0 && Math.hypot(b.x - t.x, b.z - t.z) <= empR) {
          b.empTimer = Math.max(b.empTimer || 0, empDur * 0.7);
        }
      }

      sim.pushEffect?.({
        type: 'emp_ring',
        x: t.x,
        y: t.y + 0.8,
        z: t.z,
        radius: empR,
        color: '#4de6ff',
        life: 0.7,
        maxLife: 0.7,
      });
      this._emitPopup(popupText('popup.transformer'), t.x, t.z, attacker?.team ?? 0, '#4de6ff');
      this._emitAudio('transformer_emp', { x: t.x, z: t.z, transformerId: t.id });
    }

    return { destroyed: true, transformer: t, hp: 0, stunnedCount };
  }

  private _scanTappingGeoTap(vent: GeoVent, buildings: BuildingState[]): BuildingState | null {
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (!b || b.type !== 'geotap' || b.hp <= 0 || b.poweredOff) continue;
      if ((b.buildProgress ?? 1.0) < 1.0) continue;
      const centerDist = Math.hypot(b.x - vent.x, b.z - vent.z);
      const edgeDist = getBuildingEdgeDist(vent.x, vent.z, b);
      if (centerDist <= GEOTAP_SUPPRESS_RADIUS || edgeDist <= GEOTAP_SUPPRESS_RADIUS) {
        return b;
      }
    }
    return null;
  }

  _ensureGeoTapCache(): void {
    const sim = this.sim;
    const tick = sim?.tick ?? -1;
    const infVer = sim?._influenceVersion ?? 0;
    const bLen = sim?.buildings?.length ?? 0;
    if (
      this._geoTapCacheTick === tick &&
      this._geoTapCacheInfVer === infVer &&
      this._geoTapCacheBldLen === bLen &&
      this._geoTapByVent.length === this.geoVents.length
    ) {
      return;
    }
    this._geoTapCacheTick = tick;
    this._geoTapCacheInfVer = infVer;
    this._geoTapCacheBldLen = bLen;
    this._geoTapPowerByTeam.fill(0);
    const buildings = sim?.buildings || [];
    for (let i = 0; i < this.geoVents.length; i++) {
      const found = this._scanTappingGeoTap(this.geoVents[i], buildings);
      this._geoTapByVent[i] = found;
      if (found && found.team >= 0 && found.team < this._geoTapPowerByTeam.length) {
        this._geoTapPowerByTeam[found.team] += GEOTAP_POWER_BONUS;
      }
    }
  }

  _findTappingGeoTap(vent: GeoVent): BuildingState | null {
    this._ensureGeoTapCache();
    for (let i = 0; i < this.geoVents.length; i++) {
      if (this.geoVents[i] === vent) return this._geoTapByVent[i] || null;
    }
    return this._scanTappingGeoTap(vent, this.sim?.buildings || []);
  }

  getGeoTapPowerBonus(team: number): number {
    this._ensureGeoTapCache();
    if (team >= 0 && team < this._geoTapPowerByTeam.length) {
      return this._geoTapPowerByTeam[team];
    }
    let bonus = 0;
    for (let i = 0; i < this.geoVents.length; i++) {
      const tap = this._geoTapByVent[i];
      if (tap && tap.team === team) {
        bonus += GEOTAP_POWER_BONUS;
      }
    }
    return bonus;
  }

  _eruptVent(vent: GeoVent): void {
    const sim = this.sim;
    vent.eruptionTimer = vent.eruptionInterval || GEOVENT_ERUPTION_INTERVAL;
    vent.activeBlastTimer = 2.0;
    this._netVer++;

    if (!sim) return;
    const r = vent.radius || GEOVENT_BLAST_RADIUS;
    this._forEachActiveUnitInRadius(vent.x, vent.z, r, (u, dist) => {
      if (u.flying && (u.hoverHeight || 3.8) > 3.2) return;
      const falloff = clamp(1.0 - (dist / Math.max(0.1, r)) * 0.55, 0.45, 1.0);
      applyUnitDamageFallback(sim, u, Math.round(GEOVENT_BLAST_DAMAGE * falloff), null, { isGeoEruption: true });
    });

    sim.pushEffect?.({
      type: 'explosion',
      blastProfile: 'thermal',
      x: vent.x,
      y: vent.y + 0.8,
      z: vent.z,
      radius: r,
      big: true,
      shake: 0.25,
      life: 0.75,
      maxLife: 0.75,
    });
    this._emitPopup(popupText('popup.eruption'), vent.x, vent.z, 0, '#ff8a3d');
    this._emitAudio('geovent_eruption', { x: vent.x, z: vent.z, ventId: vent.id });
  }

  update(dt: number): void {
    if (!Number.isFinite(dt) || dt <= 0) return;
    const sim = this.sim;
    const units = sim?.units || [];

    // 1. Stealth Bio-Parks & Steam Cloud unit flags
    for (let i = 0; i < this.stealthParks.length; i++) {
      this.stealthParks[i].pulsePhase = (this.stealthParks[i].pulsePhase + dt) % (Math.PI * 2);
    }

    for (let ui = 0; ui < units.length; ui++) {
      const u = units[ui];
      if (!u || u.hp <= 0) continue;
      const firingReveal = typeof u.firingRevealTimer === 'number' ? u.firingRevealTimer : 0;
      if (firingReveal > 0) {
        u.firingRevealTimer = Math.max(0, firingReveal - dt);
      }
      const chillLeft = typeof u.cryoChillTimer === 'number' ? u.cryoChillTimer : 0;
      if (chillLeft > 0) {
        u.cryoChillTimer = Math.max(0, chillLeft - dt);
      }
      u.inStealthPark = false;
      u.inSteamCloud = false;
      u.inCryoLeak = false;
    }
    for (const park of this.stealthParks) {
      for (const u of this.candidates(park.x, park.z, park.radius)) {
        if (!u || u.hp <= 0 || u.flying || u.garrisonedIn) continue;
        if (Math.hypot(u.x - park.x, u.z - park.z) <= park.radius) u.inStealthPark = true;
      }
    }
    for (const leak of this.cryoLeaks) {
      if (leak.sealed) continue;
      const steaming = leak.steamTimer > 0;
      const radius = steaming ? leak.steamRadius || leak.radius : leak.radius;
      for (const u of this.candidates(leak.x, leak.z, radius)) {
        if (!u || u.hp <= 0 || u.flying || u.garrisonedIn) continue;
        const dx = u.x - leak.x,
          dz = u.z - leak.z;
        if (steaming) {
          if (Math.hypot(dx, dz) <= radius) u.inSteamCloud = true;
        } else if (u.movementClass !== 'hover' && !u.hover && dx * dx + dz * dz <= radius * radius) {
          u.inCryoLeak = true;
          u.cryoChillTimer = CRYO_CHILL_LINGER;
        }
      }
    }

    // 2. Geothermal Vents
    let dirty = false;
    for (let i = 0; i < this.geoVents.length; i++) {
      const v = this.geoVents[i];
      if ((v.activeBlastTimer || 0) > 0) {
        v.activeBlastTimer = Math.max(0, (v.activeBlastTimer || 0) - dt);
        dirty = true;
      }
      const tap = this._findTappingGeoTap(v);
      if (tap) {
        const defInterval = v.eruptionInterval || GEOVENT_ERUPTION_INTERVAL;
        if (!v.suppressed || v.tappedByTeam !== tap.team || v.eruptionTimer !== defInterval) {
          dirty = true;
        }
        v.suppressed = true;
        v.tappedByTeam = tap.team;
        v.tappedBuildingId = tap.id;
        v.eruptionTimer = defInterval;
      } else {
        if (v.suppressed || v.tappedByTeam !== -1) dirty = true;
        v.suppressed = false;
        v.tappedByTeam = -1;
        v.tappedBuildingId = null;
        v.eruptionTimer -= dt;
        dirty = true;
        if (v.eruptionTimer <= 0) {
          this._eruptVent(v);
        }
      }
    }

    // 3. Cryo-Coolant Leaks (decay steam, engineer pump-house contact seal, + flash-boil on flame projectiles)
    const sceneRulesOn = sim?.mutators?.sceneRules !== false;
    for (let i = 0; i < this.cryoLeaks.length; i++) {
      const c = this.cryoLeaks[i];
      if (c.sealed) {
        if (c.steamTimer !== 0) {
          c.steamTimer = 0;
          dirty = true;
        }
        continue;
      }
      if (c.steamTimer > 0) {
        c.steamTimer = Math.max(0, c.steamTimer - dt);
        dirty = true;
      }
      if (sceneRulesOn) {
        for (const u of this.candidates(c.pumpX, c.pumpZ, 4.2)) {
          if (!u || u.hp <= 0 || !(u.isEngineer || u.type === 'engineer')) continue;
          if (sim?.gameMode === 'siege_protocol' && sim?.teams?.[u.team]?.isWaveDirector) continue;
          if (Math.hypot(u.x - c.pumpX, u.z - c.pumpZ) <= 4.2) {
            this.sealCryoLeak(u, c.id);
            break;
          }
        }
      }
    }

    const projectiles = sim?.projectiles || [];
    for (let i = 0; i < projectiles.length; i++) {
      const p = projectiles[i];
      if (!p) continue;
      if (p.projectile === 'flame' || p.type === 'flame' || p.kind === 'flame') {
        this.triggerFlashBoil(p.x, p.z, 2.0);
      }
    }

    // 4. Street Transformers visual timers
    for (let i = 0; i < this.streetTransformers.length; i++) {
      const t = this.streetTransformers[i];
      if (t.hitFlash > 0) t.hitFlash = Math.max(0, t.hitFlash - dt * 4);
      if (t.arcTimer > 0) {
        t.arcTimer = Math.max(0, t.arcTimer - dt);
        dirty = true;
      }
    }
    if (dirty) this._netVer++;
  }

  getHudSummary(team = this.sim?.localTeam ?? 0) {
    return {
      geoTapPowerBonus: this.getGeoTapPowerBonus(team),
      stealthParks: this.stealthParks.map((p) => ({
        id: p.id,
        x: p.x,
        z: p.z,
        radius: p.radius,
      })),
      geoVents: this.geoVents.map((v) => ({
        id: v.id,
        x: v.x,
        z: v.z,
        radius: v.radius,
        eruptionTimer: Math.round(v.eruptionTimer * 10) / 10,
        suppressed: v.suppressed,
        tappedByTeam: v.tappedByTeam,
      })),
      cryoLeaks: this.cryoLeaks.map((c) => ({
        id: c.id,
        x: c.x,
        z: c.z,
        radius: c.radius,
        steamTimer: Math.round(c.steamTimer * 10) / 10,
        sealed: c.sealed,
        pumpX: c.pumpX,
        pumpZ: c.pumpZ,
      })),
      streetTransformers: this.streetTransformers.map((t) => ({
        id: t.id,
        x: t.x,
        z: t.z,
        hp: Math.round(t.hp),
        maxHp: t.maxHp,
        destroyed: t.destroyed,
      })),
    };
  }

  serialize() {
    return {
      nextParkId: this._nextParkId,
      nextVentId: this._nextVentId,
      nextCryoId: this._nextCryoId,
      nextTransformerId: this._nextTransformerId,
      stealthParks: this.stealthParks.map((p) => ({ ...p })),
      geoVents: this.geoVents.map((v) => ({ ...v })),
      cryoLeaks: this.cryoLeaks.map((c) => ({ ...c })),
      streetTransformers: this.streetTransformers.map((t) => ({ ...t })),
    };
  }

  restore(
    data:
      | {
          nextParkId?: number;
          nextVentId?: number;
          nextCryoId?: number;
          nextTransformerId?: number;
          stealthParks?: StealthPark[];
          geoVents?: GeoVent[];
          cryoLeaks?: CryoLeak[];
          streetTransformers?: StreetTransformer[];
        }
      | null
      | undefined
  ): boolean {
    if (!data || typeof data !== 'object') return false;
    this._nextParkId = typeof data.nextParkId === 'number' && Number.isFinite(data.nextParkId) ? data.nextParkId : 1;
    this._nextVentId = typeof data.nextVentId === 'number' && Number.isFinite(data.nextVentId) ? data.nextVentId : 1;
    this._nextCryoId = typeof data.nextCryoId === 'number' && Number.isFinite(data.nextCryoId) ? data.nextCryoId : 1;
    this._nextTransformerId =
      typeof data.nextTransformerId === 'number' && Number.isFinite(data.nextTransformerId)
        ? data.nextTransformerId
        : 1;
    if (Array.isArray(data.stealthParks)) {
      this.stealthParks = data.stealthParks.map((p) => ({ ...p }));
    }
    if (Array.isArray(data.geoVents)) {
      this.geoVents = data.geoVents.map((v) => ({ ...v }));
    }
    if (Array.isArray(data.cryoLeaks)) {
      this.cryoLeaks = data.cryoLeaks.map((c) => ({
        ...c,
        sealed: Boolean(c.sealed),
        pumpX: typeof c.pumpX === 'number' && Number.isFinite(c.pumpX) ? c.pumpX : c.x,
        pumpZ: typeof c.pumpZ === 'number' && Number.isFinite(c.pumpZ) ? c.pumpZ : c.z,
      }));
    }
    if (Array.isArray(data.streetTransformers)) {
      this.streetTransformers = data.streetTransformers.map((t) => ({ ...t }));
    }
    this._netVer++;
    return true;
  }

  packNet() {
    const r1 = (n: number) => Math.round((n || 0) * 10) / 10;
    return {
      geoVents: this.geoVents.map(
        (v) =>
          [v.id, r1(v.eruptionTimer), v.suppressed ? 1 : 0, v.tappedByTeam, r1(v.activeBlastTimer)] as [
            number | string,
            number,
            number,
            number,
            number,
          ]
      ),
      cryoLeaks: this.cryoLeaks.map(
        (c) => [c.id, r1(c.steamTimer), c.sealed ? 1 : 0] as [number | string, number, number]
      ),
      streetTransformers: this.streetTransformers.map(
        (t) =>
          [t.id, Math.round(t.hp), t.destroyed ? 1 : 0, r1(t.arcTimer)] as [number | string, number, number, number]
      ),
    };
  }

  applyNet(
    data:
      | {
          geoVents?: Array<[number | string, number, number, number, number]>;
          cryoLeaks?: Array<[number | string, number, number?]>;
          streetTransformers?: Array<[number | string, number, number, number]>;
        }
      | null
      | undefined
  ): boolean {
    if (!data || typeof data !== 'object') return false;
    if (Array.isArray(data.geoVents)) {
      for (let i = 0; i < data.geoVents.length; i++) {
        const row = data.geoVents[i];
        const v = this.geoVents.find((item) => item.id === row[0]);
        if (v) {
          v.eruptionTimer = row[1] || 0;
          v.suppressed = Boolean(row[2]);
          v.tappedByTeam = row[3] ?? -1;
          v.activeBlastTimer = row[4] || 0;
        }
      }
    }
    if (Array.isArray(data.cryoLeaks)) {
      for (let i = 0; i < data.cryoLeaks.length; i++) {
        const row = data.cryoLeaks[i];
        const c = this.cryoLeaks.find((item) => item.id === row[0]);
        if (c) {
          c.steamTimer = row[1] || 0;
          if (row.length > 2) {
            c.sealed = Boolean(row[2]);
          }
        }
      }
    }
    if (Array.isArray(data.streetTransformers)) {
      for (let i = 0; i < data.streetTransformers.length; i++) {
        const row = data.streetTransformers[i];
        const t = this.streetTransformers.find((item) => item.id === row[0]);
        if (t) {
          t.hp = row[1];
          t.destroyed = Boolean(row[2]);
          t.arcTimer = row[3] || 0;
        }
      }
    }
    this._netVer++;
    return true;
  }
}
