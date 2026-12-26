/**
 * Wave 2 — Sleeper Drone Ambush System (SleeperSystem)
 * Standalone, zero-DOM ES module managing Sleeper Drone Ambush pods (`sleeper` buildings
 * or tactical ambush pods):
 *  - Starts with `graceTimer: 45` sec before arming into stealth (`stealthed: true`).
 *  - Slow `battery` decay (`100 -> 0`) while armed.
 *  - Automatically springs (`state: 'sprung'`) when hostile ground/air units enter
 *    `triggerRadius` (~7.5), or manually via `springSleeper(team, sleeperId)`.
 *  - `exposeInRadius(wx, wz, radius, duration)` reveals stealthed enemy sleepers.
 */

import { popupText } from './simTextKeys.js';
import { MAP_SIZE, TILE_SIZE, WORLD_SIZE, clamp } from '../engine/math.js';
import { BUILDINGS, getDefName, getDefShort, resolveBuildingDef } from './config.js';
import type { BuildingState, SimulationLike, TeamState, UnitState } from './types.js';
import {
  applyCorrosiveBile,
  spawnChitinDeathSporelings,
  type FactionMechanicsSimLike,
} from './sim/factionMechanics.js';
import {
  WorldSystemBase,
  applyUnitDamageFallback,
  getGroundY,
  hasUnitInRadius,
  isPositionRevealedBySensors,
  type ReconZoneLike,
} from './worldSystemHelpers.js';

export const SLEEPER_GRACE_TIME = 45.0;
export const SLEEPER_TRIGGER_RADIUS = BUILDINGS.sleeper?.ambushRadius ?? 9.5;
export const SLEEPER_BLAST_RADIUS = 9.0;
export const SLEEPER_SENSOR_DETECT_RADIUS = 4.5;
export const SLEEPER_BATTERY_DECAY_RATE = 0.85; // ~117s armed endurance
export const SLEEPER_EMP_DURATION = 3.5;
export const SLEEPER_BURST_DAMAGE = 85;
export const SLEEPER_SPRUNG_REVEAL_TIME = 6.0;

export type SleeperStateName = 'grace' | 'armed' | 'sprung' | 'depleted';

export interface SleeperEntry {
  id: number;
  buildingId: number | null;
  externalId: number | null;
  team: number;
  x: number;
  y: number;
  z: number;
  graceTimer: number;
  battery: number;
  state: SleeperStateName | string;
  stealthed: boolean;
  triggerRadius: number;
  blastRadius: number;
  empDuration: number;
  burstDamage: number;
  exposedTimer: number;
  revealTimer: number;
  sprungTimer: number;
  phase: number;
  ambushShotsRemaining?: number;
}

export interface SleeperInput {
  id?: number | null;
  buildingId?: number | null;
  kind?: string;
  type?: string;
  team?: number;
  x?: number;
  y?: number;
  z?: number;
  wx?: number;
  wz?: number;
  tx?: number;
  tz?: number;
  w?: number;
  h?: number;
  graceTimer?: number;
  battery?: number;
  triggerRadius?: number;
  blastRadius?: number;
  empDuration?: number;
  burstDamage?: number;
  exposedTimer?: number;
  stealthed?: boolean;
  sleeperId?: number;
  sleeperState?: string;
}

export interface SleeperSimLike extends Omit<SimulationLike, 'map'> {
  map?: NonNullable<SimulationLike['map']> & {
    tileToWorld?: (tx: number, tz: number) => { x: number; z: number };
  };
  crystalSim?: {
    roots?: Float32Array;
    amount?: Uint16Array | Uint8Array;
  } | null;
  popups?: Array<Record<string, unknown>>;
  reconZones?: ReconZoneLike[];
  teams?: TeamState[];
  isEnemyTeam?: (teamA: number, teamB: number) => boolean;
  pushAudioEvent?: (kind: string, data?: Record<string, unknown>) => void;
  damageUnit?: (unit: UnitState, dmg: number, source: Record<string, unknown>, opts?: Record<string, unknown>) => void;
  damageBuilding?: (building: BuildingState, dmg: number, source: Record<string, unknown>) => void;
  pushEffect?: (effect: Record<string, unknown>) => void;
  pushAlertPing?: (kind: string, x: number, z: number, label: string, sound?: string) => void;
}

type SleeperNetRow = [
  number,
  number | null,
  number,
  number,
  number,
  number,
  string,
  number,
  number,
  number,
  number,
  number,
  number?,
];

function resolveCoords(
  sim: SleeperSimLike | null | undefined,
  obj: SleeperInput | null | undefined
): { x: number; z: number } {
  if (!obj) return { x: WORLD_SIZE * 0.5, z: WORLD_SIZE * 0.5 };
  if (typeof obj.x === 'number' && Number.isFinite(obj.x) && typeof obj.z === 'number' && Number.isFinite(obj.z)) {
    return {
      x: clamp(obj.x, TILE_SIZE, WORLD_SIZE - TILE_SIZE),
      z: clamp(obj.z, TILE_SIZE, WORLD_SIZE - TILE_SIZE),
    };
  }
  if (typeof obj.wx === 'number' && Number.isFinite(obj.wx) && typeof obj.wz === 'number' && Number.isFinite(obj.wz)) {
    return {
      x: clamp(obj.wx, TILE_SIZE, WORLD_SIZE - TILE_SIZE),
      z: clamp(obj.wz, TILE_SIZE, WORLD_SIZE - TILE_SIZE),
    };
  }
  if (typeof obj.tx === 'number' && Number.isFinite(obj.tx) && typeof obj.tz === 'number' && Number.isFinite(obj.tz)) {
    const w =
      typeof sim?.map?.tileToWorld === 'function'
        ? sim.map.tileToWorld(obj.tx, obj.tz)
        : { x: (obj.tx + (obj.w || 1) * 0.5) * TILE_SIZE, z: (obj.tz + (obj.h || 1) * 0.5) * TILE_SIZE };
    return {
      x: clamp(w.x, TILE_SIZE, WORLD_SIZE - TILE_SIZE),
      z: clamp(w.z, TILE_SIZE, WORLD_SIZE - TILE_SIZE),
    };
  }
  return { x: WORLD_SIZE * 0.5, z: WORLD_SIZE * 0.5 };
}

export class SleeperSystem extends WorldSystemBase<SleeperSimLike> {
  sleepers: SleeperEntry[];
  nextSleeperId: number;

  constructor(sim: SleeperSimLike) {
    super(sim, '#ff6b4a', true);
    this.sleepers = [];
    this.nextSleeperId = 1;
    this._initExistingBuildings();
  }

  _initExistingBuildings(): void {
    const buildings = this.sim?.buildings;
    if (!Array.isArray(buildings)) return;
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (b && b.type === 'sleeper' && b.hp > 0 && (b.buildProgress ?? 1.0) >= 1.0) {
        this.registerSleeper(b);
      }
    }
  }

  _findSleeper(idOrObj: number | SleeperInput | SleeperEntry | null | undefined): SleeperEntry | null {
    if (!idOrObj) return null;
    if (typeof idOrObj === 'object') {
      const targetId = idOrObj.id;
      const targetBuildingId = 'buildingId' in idOrObj ? idOrObj.buildingId : undefined;
      return (
        this.sleepers.find(
          (s) =>
            s === idOrObj ||
            (targetId !== undefined &&
              targetId !== null &&
              (s.id === targetId || s.buildingId === targetId || s.externalId === targetId)) ||
            (targetBuildingId !== undefined && targetBuildingId !== null && s.buildingId === targetBuildingId)
        ) || null
      );
    }
    return this.sleepers.find((s) => s.id === idOrObj || s.buildingId === idOrObj || s.externalId === idOrObj) || null;
  }

  registerSleeper(building: SleeperInput | BuildingState): SleeperEntry | null {
    if (!building || typeof building !== 'object') return null;

    if (building.id !== undefined && building.id !== null) {
      const existing = this.sleepers.find(
        (s) => s.buildingId === building.id || s.id === building.id || s.externalId === building.id
      );
      if (existing) {
        const pos = resolveCoords(this.sim, building);
        existing.x = pos.x;
        existing.z = pos.z;
        existing.y =
          typeof building.y === 'number' && Number.isFinite(building.y)
            ? building.y
            : getGroundY(this.sim, pos.x, pos.z);
        existing.team = building.team ?? existing.team;
        return existing;
      }
    }

    const pos = resolveCoords(this.sim, building);
    const sTeam = building.team ?? 0;
    const sFac = this.sim?.teams?.[sTeam]?.faction;
    const sleeperDef = resolveBuildingDef('sleeper', sFac);
    const graceRaw = 'graceTimer' in building ? building.graceTimer : undefined;
    const batteryRaw = 'battery' in building ? building.battery : undefined;
    const triggerRadiusRaw = 'triggerRadius' in building ? building.triggerRadius : undefined;
    const blastRadiusRaw = 'blastRadius' in building ? building.blastRadius : undefined;
    const empDurationRaw = 'empDuration' in building ? building.empDuration : undefined;
    const burstDamageRaw = 'burstDamage' in building ? building.burstDamage : undefined;
    const exposedTimerRaw = 'exposedTimer' in building ? building.exposedTimer : undefined;

    const defaultGrace = sFac === 'chitin' ? 12.0 : SLEEPER_GRACE_TIME;
    const graceTimer = typeof graceRaw === 'number' && Number.isFinite(graceRaw) ? Math.max(0, graceRaw) : defaultGrace;
    const battery = typeof batteryRaw === 'number' && Number.isFinite(batteryRaw) ? clamp(batteryRaw, 0, 100) : 100;
    const armedImmediately = graceTimer <= 0 && battery > 0;
    const state: SleeperStateName = battery <= 0 ? 'depleted' : armedImmediately ? 'armed' : 'grace';

    const isBuildingEntity = Boolean(
      building.kind === 'building' ||
      building.type === 'sleeper' ||
      (building.id !== undefined &&
        Array.isArray(this.sim?.buildings) &&
        this.sim.buildings.some((b) => b && b.id === building.id))
    );

    const sleeper: SleeperEntry = {
      id: this.nextSleeperId++,
      buildingId: isBuildingEntity ? (building.id ?? null) : null,
      externalId: !isBuildingEntity ? (building.id ?? null) : null,
      team: sTeam,
      x: pos.x,
      y:
        typeof building.y === 'number' && Number.isFinite(building.y) ? building.y : getGroundY(this.sim, pos.x, pos.z),
      z: pos.z,
      graceTimer,
      battery,
      state,
      stealthed: state === 'armed',
      triggerRadius:
        typeof triggerRadiusRaw === 'number' && Number.isFinite(triggerRadiusRaw)
          ? triggerRadiusRaw
          : (sleeperDef?.ambushRadius ?? SLEEPER_TRIGGER_RADIUS),
      blastRadius:
        typeof blastRadiusRaw === 'number' && Number.isFinite(blastRadiusRaw) ? blastRadiusRaw : SLEEPER_BLAST_RADIUS,
      empDuration:
        typeof empDurationRaw === 'number' && Number.isFinite(empDurationRaw) ? empDurationRaw : SLEEPER_EMP_DURATION,
      burstDamage:
        typeof burstDamageRaw === 'number' && Number.isFinite(burstDamageRaw) ? burstDamageRaw : SLEEPER_BURST_DAMAGE,
      exposedTimer:
        typeof exposedTimerRaw === 'number' && Number.isFinite(exposedTimerRaw) ? Math.max(0, exposedTimerRaw) : 0,
      revealTimer: 0,
      sprungTimer: 0,
      phase: (this.nextSleeperId * 1.13) % (Math.PI * 2),
    };

    this.sleepers.push(sleeper);
    this._netVer++;
    if (building.kind === 'building' || building.type === 'sleeper') {
      const rec = building as Record<string, unknown>;
      rec.stealthed = sleeper.stealthed;
      rec.sleeperId = sleeper.id;
      rec.sleeperState = sleeper.state;
    }
    return sleeper;
  }

  getSleeperState(idOrObj: number | SleeperInput | SleeperEntry | null | undefined): SleeperEntry | null {
    return this._findSleeper(idOrObj);
  }

  exposeInRadius(wx: number, wz: number, radius = 10, duration = 6.0, viewerTeam = -1): number {
    if (!Number.isFinite(wx) || !Number.isFinite(wz) || !Number.isFinite(radius) || radius <= 0) {
      return 0;
    }
    const dur = Math.max(0.1, Number.isFinite(duration) ? duration : 6.0);
    let count = 0;
    for (let i = 0; i < this.sleepers.length; i++) {
      const s = this.sleepers[i];
      if (!s || s.state === 'depleted') continue;
      if (viewerTeam >= 0 && !this._isEnemy(viewerTeam, s.team)) continue;
      if (Math.hypot(s.x - wx, s.z - wz) <= radius) {
        s.exposedTimer = Math.max(s.exposedTimer || 0, dur);
        count++;
      }
    }
    if (count > 0) this._netVer++;
    return count;
  }

  _isRevealedBySensors(sleeper: SleeperEntry, viewerTeam: number): boolean {
    if (!sleeper) return false;
    return isPositionRevealedBySensors(this.sim, sleeper.x, sleeper.z, sleeper.team, viewerTeam, {
      baseRadius: SLEEPER_SENSOR_DETECT_RADIUS,
      unitMaxRadiusMult: 1.5,
      getUnitRadius: (u, baseR, maxR) => (u.type === 'scout' || u.type === 'empwalker' ? maxR : baseR),
      buildingMaxRadius: 14.0,
      getBuildingRadius: (b, baseR, maxR) => (b.type === 'radar' && !b.poweredOff ? maxR : baseR),
      isAlly: (a, b) => this._isAlly(a, b),
      isEnemy: (a, b) => this._isEnemy(a, b),
    });
  }

  isVisibleToTeam(
    sleeperOrId: number | SleeperInput | SleeperEntry | null | undefined,
    viewerTeam: number | null | undefined
  ): boolean {
    const s = this._findSleeper(sleeperOrId);
    if (!s) return true;
    if (viewerTeam === undefined || viewerTeam === null || viewerTeam < 0) return true;
    if (this._isAlly(viewerTeam, s.team)) return true;
    if (!s.stealthed || s.state !== 'armed') return true;
    if ((s.exposedTimer || 0) > 0 || (s.revealTimer || 0) > 0) return true;
    if (this._isRevealedBySensors(s, viewerTeam)) return true;
    return false;
  }

  springSleeper(
    team: number | SleeperInput | SleeperEntry,
    sleeperId?: number | SleeperInput | SleeperEntry
  ): { ok: boolean; sleeper: SleeperEntry; hitCount: number; totalDamage: number } | null {
    // Support optional 1-arg call springSleeper(sleeperId) as well as springSleeper(team, sleeperId)
    let targetTeam: number | null | undefined = typeof team === 'number' ? team : -1;
    let idOrUnit: number | SleeperInput | SleeperEntry | undefined = sleeperId;
    if (sleeperId === undefined && team !== undefined) {
      idOrUnit = team;
      targetTeam = -1;
    }

    const s = this._findSleeper(idOrUnit);
    if (!s) return null;
    if (targetTeam !== undefined && targetTeam !== null && targetTeam >= 0 && s.team !== targetTeam) {
      return null;
    }
    if (s.state === 'sprung' || s.state === 'depleted') {
      return null;
    }

    s.state = 'sprung';
    s.stealthed = false;
    s.revealTimer = SLEEPER_SPRUNG_REVEAL_TIME;
    s.exposedTimer = Math.max(s.exposedTimer || 0, SLEEPER_SPRUNG_REVEAL_TIME);
    s.sprungTimer = 0;
    this._netVer++;

    const sim = this.sim;
    let hitCount = 0;
    let totalDamage = 0;
    const lt = sim?.localTeam ?? 0;
    const isViewerSide = (team: number): boolean =>
      lt >= 0 &&
      (team === lt || Boolean((sim as { isAllyTeam?: (a: number, b: number) => boolean })?.isAllyTeam?.(lt, team)));
    let hitViewerSide = false;

    if (sim) {
      const sFac = sim.teams?.[s.team]?.faction || 'ironbloom';
      const units = sim.units || [];
      for (let i = 0; i < units.length; i++) {
        const u = units[i];
        if (!u || u.hp <= 0 || u.garrisonedIn) continue;
        if (!this._isEnemy(s.team, u.team)) continue;
        const dist = Math.hypot(u.x - s.x, u.z - s.z);
        if (dist <= s.blastRadius) {
          const falloff = clamp(1.0 - (dist / Math.max(0.1, s.blastRadius)) * 0.55, 0.4, 1.0);
          const dmg = Math.round(s.burstDamage * falloff);
          u.empTimer = Math.max(u.empTimer || 0, s.empDuration * falloff);
          applyUnitDamageFallback(sim, u, dmg, { kind: 'sleeper', id: s.id, team: s.team }, { isSleeperBurst: true });
          if (u.hp > 0) {
            if (sFac === 'chitin') {
              applyCorrosiveBile(u, 2);
            } else if (sFac === 'glassbone') {
              const uBlind = u as UnitState & { blindFlashTimer?: number };
              uBlind.blindFlashTimer = Math.max(uBlind.blindFlashTimer ?? 0, 5.5);
            }
          }
          if (isViewerSide(u.team)) hitViewerSide = true;
          hitCount++;
          totalDamage += dmg;
        }
      }

      const buildings = sim.buildings || [];
      for (let i = 0; i < buildings.length; i++) {
        const b = buildings[i];
        if (!b || b.hp <= 0) continue;
        if (!this._isEnemy(s.team, b.team)) continue;
        const dist = Math.hypot(b.x - s.x, b.z - s.z);
        if (dist <= s.blastRadius) {
          b.empTimer = Math.max(b.empTimer || 0, s.empDuration * 0.65);
          const bDmg = Math.round(s.burstDamage * 0.35);
          if (typeof sim.damageBuilding === 'function') {
            sim.damageBuilding(b, bDmg, { kind: 'sleeper', id: s.id, team: s.team });
          } else {
            b.hp = Math.max(0, b.hp - bDmg);
          }
          if (b.hp > 0) {
            if (sFac === 'chitin') {
              applyCorrosiveBile(b as BuildingState & { corrosionStacks?: number; corrosionTimer?: number }, 2);
            } else if (sFac === 'glassbone') {
              const bBlind = b as BuildingState & { blindFlashTimer?: number };
              bBlind.blindFlashTimer = Math.max(bBlind.blindFlashTimer ?? 0, 5.5);
            }
          }
          if (isViewerSide(b.team)) hitViewerSide = true;
        }
      }

      // Chitin sleeper erupts with volatile broodling burst; Glassbone sleeper emits Refractive Blind Flash cue.
      if (sFac === 'chitin') {
        spawnChitinDeathSporelings(sim as unknown as FactionMechanicsSimLike, {
          id: s.buildingId ?? s.id,
          kind: 'building',
          type: 'sleeper',
          team: s.team,
          x: s.x,
          y: s.y,
          z: s.z,
          hp: 1,
          maxHp: 1,
        });
      } else if (sFac === 'glassbone') {
        this._emitAudio('prism_refract', { x: s.x, z: s.z, team: s.team, sleeperId: s.id });
      }

      if (s.buildingId !== null) {
        const simBldById = (sim as { buildingById?: Map<number, BuildingState> } | null)?.buildingById;
        const b = simBldById
          ? simBldById.get(s.buildingId)
          : buildings.find((item) => item && item.id === s.buildingId);
        if (b) {
          b.stealthed = false;
          b.sleeperState = 'sprung';
          b.ambushShotsRemaining = 3;
          s.ambushShotsRemaining = 3;
        }
      } else {
        s.ambushShotsRemaining = 3;
      }

      sim.pushEffect?.({
        type: 'emp_ring',
        x: s.x,
        y: s.y + 0.5,
        z: s.z,
        radius: s.blastRadius,
        color: '#38e8ff',
        life: 0.65,
        maxLife: 0.65,
      });
      sim.pushEffect?.({
        type: 'explosion',
        blastProfile: 'emp_plasma',
        x: s.x,
        y: s.y + 0.7,
        z: s.z,
        radius: s.blastRadius * 0.45,
        big: true,
        shake: 0.35,
        life: 0.55,
        maxLife: 0.55,
      });
      const sShort = getDefShort(BUILDINGS.sleeper, sFac).toUpperCase();
      const sName = getDefName(BUILDINGS.sleeper, sFac).toUpperCase();
      this._emitPopup(
        popupText('popup.sprung', { name: sShort, buildingId: 'sleeper', faction: sFac }),
        s.x,
        s.z,
        s.team,
        '#38e8ff'
      );
      this._emitAudio('sleeper_sprung', { x: s.x, z: s.z, team: s.team, sleeperId: s.id });
      const fog = ((typeof sim.getTeamFog === 'function' && lt >= 0 ? sim.getTeamFog(lt) : null) ||
        (sim as { fog?: unknown }).fog) as { isWorldVisible?: (x: number, z: number) => boolean } | null | undefined;
      const visibleToLocal =
        lt < 0 ||
        isViewerSide(s.team) ||
        hitViewerSide ||
        Boolean(fog && typeof fog.isWorldVisible === 'function' && fog.isWorldVisible(s.x, s.z));
      if (visibleToLocal) {
        sim.pushAlertPing?.('ambush', s.x, s.z, `${sName} DETONATED`, 'sleeper_sprung');
      }
    }

    return { ok: true, sleeper: s, hitCount, totalDamage };
  }

  private readonly fallbackBuildings = new Map<number, BuildingState>();
  update(dt: number): void {
    if (!Number.isFinite(dt) || dt <= 0) return;
    const sim = this.sim;
    const buildings = sim?.buildings || [];

    // Production and placement register sleepers at completion. Lightweight
    // scenario hosts without an entity index still need discovery.
    let bldById = sim?.buildingById as Map<number, BuildingState> | undefined;
    if (!bldById) {
      bldById = this.fallbackBuildings;
      bldById.clear();
      for (const b of buildings) {
        if (!b) continue;
        bldById.set(b.id, b);
        if (b.type === 'sleeper' && b.hp > 0 && (b.buildProgress ?? 1) >= 1 && !this.getSleeperState(b.id))
          this.registerSleeper(b);
      }
    }

    for (let i = this.sleepers.length - 1; i >= 0; i--) {
      const s = this.sleepers[i];
      if (!s) {
        this.sleepers.splice(i, 1);
        this._netVer++;
        continue;
      }

      const prevX = s.x;
      const prevY = s.y;
      const prevZ = s.z;
      const prevTeam = s.team;
      const prevState = s.state;
      const prevStealthed = s.stealthed;
      const prevGrace = s.graceTimer;
      const prevBattery = s.battery;
      const prevExposed = s.exposedTimer;
      const prevReveal = s.revealTimer;
      const prevAmbush = s.ambushShotsRemaining;

      if (s.buildingId !== null) {
        const b = bldById.get(s.buildingId);
        if (!b || b.hp <= 0) {
          this.sleepers.splice(i, 1);
          this._netVer++;
          continue;
        }
        s.x = b.x;
        s.z = b.z;
        s.y = Number.isFinite(b.y) ? b.y : getGroundY(sim, b.x, b.z);
        s.team = b.team;
        if ((b.empTimer || 0) > 0) {
          s.exposedTimer = Math.max(s.exposedTimer || 0, b.empTimer);
        }
      }

      s.exposedTimer = Math.max(0, (s.exposedTimer || 0) - dt);
      s.revealTimer = Math.max(0, (s.revealTimer || 0) - dt);

      if (s.state === 'grace') {
        s.graceTimer = Math.max(0, s.graceTimer - dt);
        s.stealthed = false;
        if (s.graceTimer <= 0) {
          s.state = s.battery > 0 ? 'armed' : 'depleted';
          s.stealthed = s.state === 'armed';
          if (s.state === 'armed') {
            this._emitPopup(popupText('popup.sleeper'), s.x, s.z, s.team, '#62f5ff');
          }
        }
      } else if (s.state === 'armed') {
        // Chitin Burrow-Cysts draw nutrients from Vitrix roots/crystals with 0 battery decay.
        let chitinOnRoots = false;
        if (sim?.teams?.[s.team]?.faction === 'chitin' && sim.crystalSim) {
          const tx = clamp(Math.floor(s.x / TILE_SIZE), 0, MAP_SIZE - 1);
          const tz = clamp(Math.floor(s.z / TILE_SIZE), 0, MAP_SIZE - 1);
          const cIdx = tz * MAP_SIZE + tx;
          chitinOnRoots = (sim.crystalSim.roots?.[cIdx] ?? 0) >= 0.15 || (sim.crystalSim.amount?.[cIdx] ?? 0) > 0;
        }
        if (!chitinOnRoots) {
          s.battery = Math.max(0, s.battery - dt * SLEEPER_BATTERY_DECAY_RATE);
        }
        if (s.battery <= 0) {
          s.state = 'depleted';
          s.stealthed = false;
        } else {
          s.stealthed = true;
          if (this._isRevealedBySensors(s, -1)) {
            s.exposedTimer = Math.max(s.exposedTimer || 0, 1.25);
          }

          // Check hostile ground/air units within triggerRadius
          const shouldSpring = hasUnitInRadius(
            sim,
            s.x,
            s.z,
            s.triggerRadius,
            (u) => u.hp > 0 && !u.garrisonedIn && this._isEnemy(s.team, u.team)
          );
          if (shouldSpring) {
            this.springSleeper(s.team, s.id);
          }
        }
      } else if (s.state === 'sprung') {
        s.stealthed = false;
        s.sprungTimer += dt;
      } else {
        s.stealthed = false;
      }

      if (s.buildingId !== null) {
        const b = bldById.get(s.buildingId);
        if (b) {
          b.stealthed = s.stealthed && s.exposedTimer <= 0;
          b.sleeperState = s.state;
          b.sleeperBattery = s.battery;
          s.ambushShotsRemaining = b.ambushShotsRemaining ?? s.ambushShotsRemaining ?? 0;
        }
      }

      if (
        s.x !== prevX ||
        s.y !== prevY ||
        s.z !== prevZ ||
        s.team !== prevTeam ||
        s.state !== prevState ||
        s.stealthed !== prevStealthed ||
        s.graceTimer !== prevGrace ||
        s.battery !== prevBattery ||
        s.exposedTimer !== prevExposed ||
        s.revealTimer !== prevReveal ||
        s.ambushShotsRemaining !== prevAmbush
      ) {
        this._netVer++;
      }
    }
  }

  getHudSummary(team = this.sim?.localTeam ?? 0) {
    let total = 0;
    let grace = 0;
    let armed = 0;
    let sprung = 0;
    let depleted = 0;
    const sleepers: Array<{
      id: number;
      buildingId: number | null;
      team: number;
      x: number;
      y: number;
      z: number;
      state: string;
      stealthed: boolean;
      exposed: boolean;
      graceTimer: number;
      battery: number;
      exposedTimer: number;
      revealTimer: number;
    }> = [];

    for (let i = 0; i < this.sleepers.length; i++) {
      const s = this.sleepers[i];
      if (!s) continue;
      const visible = this.isVisibleToTeam(s, team);
      if (s.team === team) {
        total++;
        if (s.state === 'grace') grace++;
        else if (s.state === 'armed') armed++;
        else if (s.state === 'sprung') sprung++;
        else depleted++;
      }
      if (s.team === team || visible) {
        sleepers.push({
          id: s.id,
          buildingId: s.buildingId,
          team: s.team,
          x: s.x,
          y: s.y,
          z: s.z,
          state: s.state,
          stealthed: s.stealthed,
          exposed: s.exposedTimer > 0,
          graceTimer: Math.round(s.graceTimer * 10) / 10,
          battery: Math.round(s.battery * 10) / 10,
          exposedTimer: Math.round(s.exposedTimer * 10) / 10,
          revealTimer: Math.round(s.revealTimer * 10) / 10,
        });
      }
    }

    return {
      total,
      grace,
      armed,
      sprung,
      depleted,
      sleepers,
    };
  }

  serialize(): { nextSleeperId: number; sleepers: SleeperEntry[] } {
    return {
      nextSleeperId: this.nextSleeperId,
      sleepers: this.sleepers.map((s) => ({ ...s })),
    };
  }

  restore(data: { nextSleeperId?: number; sleepers?: SleeperEntry[] } | null | undefined): boolean {
    if (!data || typeof data !== 'object') return false;
    this.nextSleeperId =
      typeof data.nextSleeperId === 'number' && Number.isFinite(data.nextSleeperId) ? data.nextSleeperId : 1;
    this.sleepers = Array.isArray(data.sleepers) ? data.sleepers.map((s) => ({ ...s })) : [];
    const buildings = this.sim?.buildings || [];
    const simBldById = (this.sim as { buildingById?: Map<number, BuildingState> } | null)?.buildingById;
    for (let i = 0; i < this.sleepers.length; i++) {
      const s = this.sleepers[i];
      if (s.buildingId === null) continue;
      const b = simBldById ? simBldById.get(s.buildingId) : buildings.find((item) => item && item.id === s.buildingId);
      if (b) {
        b.sleeperState = s.state;
        b.stealthed = s.stealthed && s.exposedTimer <= 0;
        if (s.ambushShotsRemaining !== undefined) b.ambushShotsRemaining = s.ambushShotsRemaining;
      }
    }
    this._netVer++;
    return true;
  }

  packNet(): { sleepers: SleeperNetRow[] } {
    const r1 = (n: number) => Math.round((n || 0) * 10) / 10;
    const simBldById = (this.sim as { buildingById?: Map<number, BuildingState> } | null)?.buildingById;
    return {
      sleepers: this.sleepers.map((s) => {
        const b =
          s.buildingId !== null
            ? simBldById
              ? simBldById.get(s.buildingId)
              : this.sim?.buildings?.find((item) => item && item.id === s.buildingId)
            : null;
        return [
          s.id,
          s.buildingId,
          s.team,
          r1(s.x),
          r1(s.y),
          r1(s.z),
          s.state,
          s.stealthed ? 1 : 0,
          r1(s.graceTimer),
          r1(s.battery),
          r1(s.exposedTimer),
          r1(s.revealTimer),
          b?.ambushShotsRemaining ?? s.ambushShotsRemaining ?? 0,
        ] as SleeperNetRow;
      }),
    };
  }

  applyNet(data: { sleepers?: SleeperNetRow[] } | null | undefined): boolean {
    if (!data || typeof data !== 'object') return false;
    if (Array.isArray(data.sleepers)) {
      const byId = new Map(this.sleepers.map((s) => [s.id, s]));
      const buildings = this.sim?.buildings || [];
      const simBldById = (this.sim as { buildingById?: Map<number, BuildingState> } | null)?.buildingById;
      this.sleepers = data.sleepers.map((row) => {
        const prev = byId.get(row[0]) || {
          triggerRadius: SLEEPER_TRIGGER_RADIUS,
          blastRadius: SLEEPER_BLAST_RADIUS,
          empDuration: SLEEPER_EMP_DURATION,
          burstDamage: SLEEPER_BURST_DAMAGE,
          sprungTimer: 0,
          phase: 0,
          externalId: null,
          ambushShotsRemaining: 0,
        };
        const next: SleeperEntry = {
          ...prev,
          id: row[0],
          buildingId: row[1],
          team: row[2],
          x: row[3],
          y: row[4],
          z: row[5],
          state: row[6],
          stealthed: Boolean(row[7]),
          graceTimer: row[8] || 0,
          battery: row[9] ?? 100,
          exposedTimer: row[10] || 0,
          revealTimer: row[11] || 0,
          ambushShotsRemaining: row[12] ?? prev.ambushShotsRemaining ?? 0,
        };
        if (next.buildingId !== null) {
          const b = simBldById?.get(next.buildingId) ?? buildings.find((item) => item && item.id === next.buildingId);
          if (b) {
            b.sleeperState = next.state;
            b.stealthed = next.stealthed && next.exposedTimer <= 0;
            if (row[12] !== undefined) b.ambushShotsRemaining = row[12];
          }
        }
        return next;
      });
    }
    this._netVer++;
    return true;
  }
}
