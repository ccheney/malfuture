/**
 * Pillar A — Singularity Cores (RelicSystem)
 * Standalone simulation module for collectible Singularity Cores, Carrier rules,
 * Core Vault socketing, 3-tier Faction Apex Protocols, Base Heists, and Ascendance Victory.
 */

import { CORE_SOCKET_DISTANCE, isCommandCoreReserved } from './sim/commandCore.js';
import { displaceGroundUnit } from './sim/groundMotion.js';
import { popupText, type PopupText } from './simTextKeys.js';
import { CORE_DELAY_SECONDS, MAX_CORE_SACRIFICES } from './coreDelay.js';
import { TILE_SIZE, WORLD_SIZE, clamp } from '../engine/math.js';
import { UNITS, FACTIONS } from './config.js';
import type { BuildingState, RelicTeamBonuses, SimulationLike, TeamState, UnitState } from './types.js';
import {
  declareAllianceVictory,
  emitKineticImpactEffect,
  emitWorldAudio,
  emitWorldPopup,
  findSafeWalkableSpot as findSafeDropSpot,
  getGroundY,
  getBuildingEdgeDist,
  resolveWorldPos as resolveSpawnCoords,
  type WorldAudioAlertHooks,
  type WorldPathfinderLike,
} from './worldSystemHelpers.js';

export const RELIC_REVEAL_TIME = 240;
export const MAX_VAULT_CORES = 5;
export const ASCENDANCE_DURATION = 300;
export const DROP_BUNKER_COOLDOWN = 75;
export const DROP_BUNKER_APEX_COOLDOWN = 45;
export const RELIC_CARRIER_SPEED_MULT = 0.65; // -35% speed
export const RELIC_DROP_SHOCKWAVE_RADIUS = 6.0;
/** Per-core voice throttle for transit cues (pickup 18 s, drop 20 s), sharing lastAlertTime. */
export const RELIC_PICKUP_VOICE_COOLDOWN = 18.0;
export const RELIC_DROP_VOICE_COOLDOWN = 20.0;
const LEGEND_DROP_COOLDOWN = 3;

interface RelicSpawnOptions {
  force?: boolean;
  revealAt?: number;
  expose?: boolean;
  cooldown?: number;
  source?: string;
}

export interface RelicEntry {
  id: number;
  x: number;
  y: number;
  z: number;
  carrierId: number | null;
  carrierTeam: number;
  socketBuildingId: number | null;
  socketTeam: number;
  cooldown: number;
  exposed: boolean;
  revealAt: number;
  phase: number;
  source: string;
  /** Sim time of the last voiced transit alert (pickup or drop) for this core; viewer-independent. */
  lastAlertTime?: number;
}

export interface AscendanceState {
  active: boolean;
  team: number;
  alliance: number;
  timeLeft: number;
  duration: number;
  totalCores: number;
}

export interface RelicSpawnInput {
  wx?: number;
  wz?: number;
  x?: number;
  z?: number;
  tx?: number;
  tz?: number;
  expose?: boolean;
  revealAt?: number;
}

export interface RelicTeamBonusesFull extends RelicTeamBonuses {
  team: number;
  faction: string;
  coreCount: number;
  tier: number;
  industrialOverdrive: boolean;
  yieldMult: number;
  buildSpeedMult: number;
  apexProtocol: boolean;
  armorMult: number;
  siegeSplashBonus: number;
  shieldRechargeMult: number;
  salvageYieldMult: number;
  bonusScrapCrates: boolean;
  dropBunkerUnlocked: boolean;
  dropBunkerReady: boolean;
  dropBunkerCooldown: number;
  dropBunkerCooldownSec: number;
  beamChainCount: number;
  vitrixRegenMult: number;
  spawnSporelingsOnDeath: boolean;
  singularitySupercharge: boolean;
  catalystCooldownMult: number;
  defenseDamageMult: number;
  defenseFireRateMult: number;
  activeEffects: string[];
  tiers: Array<{ tier: number; name: string; active: boolean; summary: string }>;
}

export interface RelicSimLike extends Omit<SimulationLike, 'map'>, WorldAudioAlertHooks {
  _simInitialized?: boolean;
  cancelProduction?: (team: number, category: string, index: number) => boolean;
  victoryReason?: string | null;
  mutators?: { relics?: boolean; relicVictory?: boolean; [key: string]: unknown };
  map?: NonNullable<SimulationLike['map']> & {
    spawns?: Array<{ tx: number; tz: number }>;
    relicSpawns?: RelicSpawnInput[];
    tileToWorld?: (tx: number, tz: number) => { x: number; z: number };
  };
  pathfinder?: WorldPathfinderLike | null;
  popups?: Array<Record<string, unknown>>;
  teams?: TeamState[];
  units?: UnitState[];
  buildings?: BuildingState[];
  isEnemyTeam?: (teamA: number, teamB: number) => boolean;
  _getAlliance?: (team: number) => number;
  damageUnit?: (unit: UnitState, dmg: number, source: unknown, opts?: Record<string, unknown>) => void;
  spawnUnit?: (team: number, type: string, x: number, z: number, yaw?: number) => unknown;
  canPlaceBuilding?: (team: number, type: string, tx: number, tz: number, opts?: Record<string, unknown>) => boolean;
  placeBuilding?: (team: number, type: string, tx: number, tz: number, opts?: Record<string, unknown>) => unknown;
}

type RelicNetRow = [
  number,
  number,
  number,
  number,
  number | null,
  number,
  number | null,
  number,
  number,
  number,
  number?,
];

const APEX_PROTOCOL_SPECS: Record<string, { name: string; summary: string; effects: string[] }> = {
  ironbloom: {
    name: 'Ironbloom Apex: Siege Juggernaut',
    summary: '+20% Armor, +1.5 Siege Splash & 45s Drop-Bunker',
    effects: ['+20% Unit Armor', '+1.5 Siege Splash', '45s Orbital Drop-Bunker'],
  },
  glassbone: {
    name: 'Glassbone Apex: Prism Refraction',
    summary: '+1 Extra Prism Split on Prism & Beam Weapons',
    effects: ['+1 Extra Prism Split'],
  },
  chitin: {
    name: 'Chitin Apex: Spore Symbiosis',
    summary: '2x Vitrix Regen & Global Death Sporelings',
    effects: ['2x Vitrix Regen', 'Global Death Sporelings'],
  },
  aurelia: {
    name: 'Aurelia Apex: Orbital Lattice',
    summary: '+15% Armor & +25% Shield Recharge',
    effects: ['+15% Unit Armor', '+25% Shield Recharge'],
  },
  rustborn: {
    name: 'Rustborn Apex: Scrap Overclock',
    summary: '+30% Salvage Yield, +1.2 Siege Splash & Bonus Scrap Crates',
    effects: ['+30% Salvage Yield', '+1.2 Siege Splash', 'Bonus Scrap Crates'],
  },
};

export function getVaultTierSpecs(faction = 'ironbloom') {
  const apex = APEX_PROTOCOL_SPECS[faction] || APEX_PROTOCOL_SPECS.ironbloom;
  return [
    {
      tier: 1,
      coresRequired: 1,
      name: 'Industrial Overdrive',
      summary: '+20% VTX & Alloy Yield, +15% Build & Production Speed',
    },
    {
      tier: 2,
      coresRequired: 2,
      name: apex.name,
      summary: apex.summary,
    },
    {
      tier: 3,
      coresRequired: 3,
      name: 'Singularity Supercharge',
      summary: '+25% Defense Damage & Fire Rate, -40% Catalyst Cooldown',
    },
  ];
}

export function isEligibleCarrier(unit: UnitState | null | undefined): unit is UnitState {
  if (!unit || unit.hp <= 0) return false;
  if (unit.flying || unit.isDecoy || unit.type === 'leviathan' || unit.type === 'logistics') return false;
  if (unit.garrisonedIn) return false;
  if (unit.type === 'harvester' || unit.type === 'salvager' || unit.type === 'mcv' || unit.isMcv) return false;
  const def = UNITS?.[unit.type];
  if (def?.flying || def?.isMcv || def?.isSalvager || unit.type === 'harvester' || unit.type === 'salvager')
    return false;
  if (unit.hasRelicId) return false;
  if ((unit.empTimer || 0) > 1.5) return false;
  return true;
}

export class RelicSystem {
  sim: RelicSimLike;
  sacrifices: number[];
  replenishAt = 0;
  relics: RelicEntry[];
  nextRelicId: number;
  dropBunkerCooldowns: Record<string | number, number>;
  ascendance: AscendanceState;
  _revealAnnounced: boolean;
  _teamBonusCache: Map<
    number,
    {
      coreCount: number;
      faction: string;
      dropBunkerCooldown: number;
      dropBunkerBaseline: boolean;
      value: RelicTeamBonusesFull;
    }
  >;
  _netVer: number;

  constructor(sim: RelicSimLike) {
    this.sim = sim;
    this.sacrifices = (sim.teams ?? []).map(() => 0);
    this.relics = [];
    this.nextRelicId = 1;
    this.dropBunkerCooldowns = {};
    this.ascendance = {
      active: false,
      team: -1,
      alliance: -1,
      timeLeft: ASCENDANCE_DURATION,
      duration: ASCENDANCE_DURATION,
      totalCores: 0,
    };
    this._revealAnnounced = false;
    this._teamBonusCache = new Map();
    this._netVer = 1;
    this._initInitialRelics();
  }

  private storyCore(): boolean {
    return this.sim?.campaignRuntime?.getFlag?.('dw:storyCore') === true;
  }

  markNetDirty(): void {
    this._netVer++;
  }

  _initInitialRelics(): void {
    const sim = this.sim;
    if (!sim || sim.mutators?.relics === false) return;

    if (sim.gameMode === 'siege_protocol') {
      this._initSiegeGraduatedRelics();
      return;
    }

    const spawns = sim.map?.relicSpawns;
    if (Array.isArray(spawns)) {
      for (let i = 0; i < spawns.length; i++) {
        const coords = resolveSpawnCoords(sim, spawns[i]);
        if (coords) {
          this.spawnRelicAt(coords.x, coords.z, {
            expose: Boolean(spawns[i]?.expose),
            revealAt: spawns[i]?.revealAt ?? RELIC_REVEAL_TIME,
            source: 'map',
          });
        }
      }
      return;
    }

    // Fallback symmetric mid-map placements when map lacks relicSpawns (never on authored campaign maps)
    if ((sim.map as { isCampaignMap?: boolean } | undefined)?.isCampaignMap) return;
    const mid = WORLD_SIZE * 0.5;
    const offset = WORLD_SIZE * 0.14;
    const fallbackPts = [
      { x: mid, z: mid },
      { x: mid - offset, z: mid + offset },
      { x: mid + offset, z: mid - offset },
    ];
    for (let i = 0; i < fallbackPts.length; i++) {
      this.spawnRelicAt(fallbackPts[i].x, fallbackPts[i].z, {
        expose: false,
        revealAt: RELIC_REVEAL_TIME,
        source: 'map',
      });
    }
  }

  /**
   * Ensures exactly 3 Singularity Cores spawn at graduated distances (Mid-Ring -> Outer Rim)
   * away from defender Core Construction Yards in Siege Protocol.
   */
  _initSiegeGraduatedRelics(): void {
    const sim = this.sim;
    if (!sim) return;

    const defenderAnchors: Array<{ x: number; z: number }> = [];
    const buildings = sim.buildings || [];
    const teams = sim.teams || [];
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (!b || b.hp <= 0 || b.type !== 'yard') continue;
      if (teams[b.team]?.isWaveDirector) continue;
      defenderAnchors.push({ x: b.x, z: b.z });
    }
    if (defenderAnchors.length === 0 && Array.isArray(sim.map?.spawns)) {
      let defenderCount = 0;
      for (let i = 0; i < teams.length; i++) {
        if (teams[i] && !teams[i].isWaveDirector) defenderCount++;
      }
      const limit = Math.max(1, defenderCount || 1);
      for (let i = 0; i < Math.min(limit, sim.map.spawns.length); i++) {
        const sp = sim.map.spawns[i];
        const coords = resolveSpawnCoords(sim, sp);
        if (coords) defenderAnchors.push(coords);
      }
    }
    if (defenderAnchors.length === 0) {
      defenderAnchors.push({ x: WORLD_SIZE * 0.5, z: WORLD_SIZE * 0.5 });
    }

    let cx = 0;
    let cz = 0;
    for (let i = 0; i < defenderAnchors.length; i++) {
      cx += defenderAnchors[i].x;
      cz += defenderAnchors[i].z;
    }
    cx /= defenderAnchors.length;
    cz /= defenderAnchors.length;

    const minDistToDefenders = (wx: number, wz: number): number => {
      let best = Infinity;
      for (let i = 0; i < defenderAnchors.length; i++) {
        const d = Math.hypot(wx - defenderAnchors[i].x, wz - defenderAnchors[i].z);
        if (d < best) best = d;
      }
      return best;
    };

    const minSafeFromDefenders = 32; // >= 16 tiles away from defender Yards
    const chosen: Array<{ x: number; z: number; expose: boolean; revealAt: number; dist: number }> = [];

    const mapSpawns = sim.map?.relicSpawns;
    if (Array.isArray(mapSpawns) && mapSpawns.length > 0) {
      const resolved: Array<{ x: number; z: number; expose: boolean; revealAt: number; dist: number }> = [];
      for (let i = 0; i < mapSpawns.length; i++) {
        const raw = resolveSpawnCoords(sim, mapSpawns[i]);
        if (!raw) continue;
        let wx = raw.x;
        let wz = raw.z;
        if (minDistToDefenders(wx, wz) < minSafeFromDefenders) {
          const ang = Math.atan2(wz - cz, wx - cx) || i * 2.094 + 0.4;
          wx = clamp(cx + Math.cos(ang) * (54 + i * 20), TILE_SIZE * 4, WORLD_SIZE - TILE_SIZE * 4);
          wz = clamp(cz + Math.sin(ang) * (54 + i * 20), TILE_SIZE * 4, WORLD_SIZE - TILE_SIZE * 4);
        }
        const safe = findSafeDropSpot(sim, wx, wz, 10);
        resolved.push({
          x: safe.x,
          z: safe.z,
          expose: Boolean(mapSpawns[i]?.expose),
          revealAt: mapSpawns[i]?.revealAt ?? RELIC_REVEAL_TIME,
          dist: minDistToDefenders(safe.x, safe.z),
        });
      }
      resolved.sort((a, b) => a.dist - b.dist);
      if (resolved.length >= 3) {
        const midIdx = Math.floor((resolved.length - 1) / 2);
        chosen.push(resolved[0], resolved[midIdx], resolved[resolved.length - 1]);
      } else {
        chosen.push(...resolved);
      }
    }

    if (chosen.length < 3) {
      const centerX = WORLD_SIZE * 0.5;
      const centerZ = WORLD_SIZE * 0.5;
      const offCenter = Math.hypot(centerX - cx, centerZ - cz) > 20;
      const baseAng = offCenter ? Math.atan2(centerZ - cz, centerX - cx) : 0.4;
      const angles = offCenter
        ? [baseAng - 0.55, baseAng, baseAng + 0.55]
        : [baseAng, baseAng + 2.094, baseAng + 4.189];
      const rings = [56, 84, 112]; // Mid-Ring -> Mid-Outer -> Outer Rim in world units

      for (let i = chosen.length; i < 3; i++) {
        const r = rings[i];
        const ang = angles[i];
        const rawX = clamp(cx + Math.cos(ang) * r, TILE_SIZE * 4, WORLD_SIZE - TILE_SIZE * 4);
        const rawZ = clamp(cz + Math.sin(ang) * r, TILE_SIZE * 4, WORLD_SIZE - TILE_SIZE * 4);
        const safe = findSafeDropSpot(sim, rawX, rawZ, 12);
        chosen.push({
          x: safe.x,
          z: safe.z,
          expose: false,
          revealAt: RELIC_REVEAL_TIME,
          dist: minDistToDefenders(safe.x, safe.z),
        });
      }
    }

    chosen.sort((a, b) => a.dist - b.dist);
    for (let i = 0; i < 3; i++) {
      const c = chosen[i];
      this.spawnRelicAt(c.x, c.z, {
        expose: c.expose,
        revealAt: c.revealAt,
        source: 'map',
      });
    }
  }

  _emitPopup(text: string | PopupText, x: number, z: number, team = 0, color = '#ffd94a'): void {
    emitWorldPopup(this.sim, text, x, z, team, color, { yOffset: 3.0, life: 2.0 });
  }

  _emitAudio(kind: string, data: Record<string, unknown> = {}): void {
    emitWorldAudio(this.sim, kind, data, true);
  }

  spawnRelicAt(wx: number, wz: number, opts: RelicSpawnOptions = {}): RelicEntry | null {
    const sim = this.sim;
    if (this.storyCore() && (opts.source !== 'pentad' || this.relics.length)) return null;
    if (sim?.mutators?.relics === false && !opts.force) return null;
    const relic = this.createRelic(wx, wz, opts);
    if (relic.exposed && sim?._simInitialized) {
      this._emitAudio('relic_alert', { x: relic.x, z: relic.z, relicId: relic.id });
      sim.pushAlertPing?.('relic', relic.x, relic.z, 'SINGULARITY CORE DETECTED', 'relic_detected');
    }
    return relic;
  }

  private createRelic(wx: number, wz: number, opts: RelicSpawnOptions): RelicEntry {
    const sim = this.sim;
    const safe = findSafeDropSpot(sim, wx, wz, 8);
    const revealAt =
      typeof opts.revealAt === 'number' && Number.isFinite(opts.revealAt) ? opts.revealAt : RELIC_REVEAL_TIME;
    const expose = opts.expose !== undefined ? Boolean(opts.expose) : true;
    const relic: RelicEntry = {
      id: this.nextRelicId++,
      x: safe.x,
      y: getGroundY(sim, safe.x, safe.z),
      z: safe.z,
      carrierId: null,
      carrierTeam: -1,
      socketBuildingId: null,
      socketTeam: -1,
      cooldown: typeof opts.cooldown === 'number' && Number.isFinite(opts.cooldown) ? Math.max(0, opts.cooldown) : 0,
      exposed: expose || (sim?.time || 0) >= revealAt,
      revealAt,
      phase: ((this.nextRelicId - 1) * 1.17) % (Math.PI * 2),
      source: opts.source || 'spawn',
      lastAlertTime: -999,
    };
    this.relics.push(relic);
    // A newly unclaimed Core breaks the all-Core hold immediately, even
    // when the drop occurs after the objective update on this tick.
    const previousCount = this.ascendance.totalCores;
    this.ascendance.totalCores = this.relics.length;
    if (this.ascendance.active) this._resetAscendance(true, previousCount, this.relics.length);
    if (this.relics.length >= 3) this.replenishAt = 0;
    this._netVer++;
    return relic;
  }

  _applyCarrierModifiers(unit: UnitState, relic: RelicEntry): void {
    if (!unit) return;
    if (unit._baseSpeedBeforeRelic === undefined) {
      unit._baseSpeedBeforeRelic = unit.speed;
    }
    unit.hasRelicId = relic.id;
    if (unit.type === 'leviathan') unit.popCost = 0;
    const speedMult = unit.type === 'leviathan' ? 1 : RELIC_CARRIER_SPEED_MULT;
    unit.relicSpeedMult = speedMult;
    unit.speed = (unit._baseSpeedBeforeRelic as number) * speedMult;
    unit.stealthed = false;
    unit.isStealth = false;
    unit.stealthBlocked = true;
    unit.canBoardTransport = false;
    unit.relicExposed = true;
  }

  _clearCarrierModifiers(unit: UnitState): void {
    if (!unit) return;
    if (typeof unit._baseSpeedBeforeRelic === 'number') {
      unit.speed = unit._baseSpeedBeforeRelic;
      unit._baseSpeedBeforeRelic = undefined;
    } else {
      const def = UNITS?.[unit.type];
      const factionKey = this.sim?.teams?.[unit.team]?.faction;
      const faction = this.sim?.getFaction?.(unit.team) || (factionKey ? FACTIONS?.[factionKey] : undefined);
      if (def?.speed) {
        unit.speed = def.speed * (faction?.speedMult ?? 1.0);
      }
    }
    unit.hasRelicId = null;
    if (unit.type === 'leviathan') unit.popCost = UNITS.leviathan.popCost;
    unit.relicSpeedMult = 1.0;
    unit.stealthBlocked = false;
    unit.canBoardTransport = true;
    unit.relicExposed = false;
  }

  tryPickup(unit: UnitState, targetRelicId: number | null = null): RelicEntry | null {
    if (!isEligibleCarrier(unit) || this.sim.legends?.special(unit.id)) return null;
    const isSapper = Boolean(unit.isEngineer || unit.type === 'engineer');
    const pickupRadius = isSapper ? 3.0 * 1.35 : 3.0;

    let bestRelic: RelicEntry | null = null;
    let bestDist = Infinity;
    for (let i = 0; i < this.relics.length; i++) {
      const r = this.relics[i];
      if (!r || r.carrierId !== null || r.socketBuildingId !== null || r.cooldown > 0) continue;
      if (targetRelicId !== null && r.id !== targetRelicId) continue;
      const d = Math.hypot(unit.x - r.x, unit.z - r.z);
      if (d <= pickupRadius && d < bestDist) {
        bestDist = d;
        bestRelic = r;
      }
    }
    if (!bestRelic) return null;

    bestRelic.carrierId = unit.id;
    bestRelic.carrierTeam = unit.team;
    bestRelic.socketBuildingId = null;
    bestRelic.socketTeam = -1;
    bestRelic.x = unit.x;
    bestRelic.y = unit.y;
    bestRelic.z = unit.z;
    bestRelic.exposed = true;
    this._netVer++;

    this._applyCarrierModifiers(unit, bestRelic);

    // Sapper (+35% pickup priority & tactical field-patch heal on grab)
    if (isSapper && unit.hp < unit.maxHp) {
      unit.hp = Math.min(unit.maxHp, unit.hp + Math.round(unit.maxHp * 0.35));
    }

    this._emitPopup(
      isSapper ? popupText('popup.sapper') : popupText('popup.coreAcquired'),
      unit.x,
      unit.z,
      unit.team,
      '#ffd94a'
    );
    this._emitAudio('relic_pickup', { x: unit.x, z: unit.z, team: unit.team, relicId: bestRelic.id });
    this.sim?.pushAlert?.('relic', 'Singularity Core picked up!', unit.x, unit.z, unit.team, {
      key: 'popup.coreAcquired',
    });
    {
      const lt = this.sim?.localTeam ?? 0;
      const isEnemy = this.sim?.isEnemyTeam ? this.sim.isEnemyTeam(lt, unit.team) : unit.team !== lt;
      // Per-core voice throttle. Synced state depends on sim time only, never on the viewer:
      // the stamp moves when the throttle lets a line through, and that ping skips the ping
      // dedup so the stamp is never spent on a ping that was dropped.
      const now = this.sim?.time ?? 0;
      const voiced = now - (bestRelic.lastAlertTime ?? -999) >= RELIC_PICKUP_VOICE_COOLDOWN;
      if (voiced) bestRelic.lastAlertTime = now;
      this.sim?.pushAlertPing?.(
        'relic',
        unit.x,
        unit.z,
        isEnemy ? 'ENEMY SEIZED SINGULARITY CORE' : 'SINGULARITY CORE RECOVERED',
        isEnemy ? 'enemy_relic' : 'relic_picked_up',
        undefined,
        { voiced, bypassDedup: voiced, team: unit.team }
      );
    }
    return bestRelic;
  }

  dropLegendCore(unit: UnitState): void {
    if (this.sim.legends?.bound(unit.id) || unit.hasRelicId) {
      this.dropFromCarrier(unit, 'killed');
      return;
    }
    // Campaigns suppress map spawns. A fallen Legend's Core is separate
    // from Pentad's original, whose ID alone determines mission custody.
    if (!this.sim.campaignRuntime && this.sim.mutators?.relics === false) return;
    const relic = this.createRelic(unit.x, unit.z, { source: 'legend', cooldown: LEGEND_DROP_COOLDOWN });
    this.announceDrop(relic, unit.team, 'killed');
  }

  dropFromCarrier(
    unitOrId: number | UnitState | { id: number; x?: number; z?: number; team?: number },
    reason = 'dropped'
  ): RelicEntry | null {
    const unitId = typeof unitOrId === 'object' ? unitOrId?.id : unitOrId;
    const unitObj =
      typeof unitOrId === 'object' && 'kind' in unitOrId ? unitOrId : this.sim?.units?.find((u) => u.id === unitId);
    const relic = this.relics.find(
      (r) => r.carrierId === unitId || (unitObj?.hasRelicId && r.id === unitObj.hasRelicId)
    );
    if (!relic) return null;
    const installed = unitObj?.type === 'leviathan';
    if (installed && reason !== 'killed') return null;

    const bound = this.sim.legends?.bound(unitId);
    if (bound && reason !== 'killed') return null;
    const prevTeam = relic.carrierTeam;
    const rawX = unitObj?.x ?? (typeof unitOrId === 'object' ? unitOrId.x : undefined) ?? relic.x;
    const rawZ = unitObj?.z ?? (typeof unitOrId === 'object' ? unitOrId.z : undefined) ?? relic.z;
    const dropPos = findSafeDropSpot(this.sim, rawX, rawZ, 6);

    if (unitObj) {
      this._clearCarrierModifiers(unitObj);
    }

    this._placeRelicOnGround(relic, dropPos, bound ? LEGEND_DROP_COOLDOWN : reason === 'manual' ? 2.5 : 0.75);
    relic.exposed = true;
    this._netVer++;

    if (!installed && !bound) this._triggerDropShockwave(relic.x, relic.y, relic.z, prevTeam, unitId);
    this.announceDrop(relic, prevTeam, reason);
    return relic;
  }

  private announceDrop(relic: RelicEntry, prevTeam: number, reason: string): void {
    this._emitPopup(popupText('popup.coreDropped'), relic.x, relic.z, prevTeam >= 0 ? prevTeam : 0, '#ff9c38');
    this._emitAudio('relic_dropped', { x: relic.x, z: relic.z, reason, relicId: relic.id });
    {
      // The synced stamp ignores the viewer: it moves only when the per-core throttle voices the drop.
      const now = this.sim?.time ?? 0;
      const voiced = now - (relic.lastAlertTime ?? -999) >= RELIC_DROP_VOICE_COOLDOWN;
      if (voiced) relic.lastAlertTime = now;
      // Which pings skip the 12 s relic ping dedup may depend on the viewer, because the ping
      // records are neither saved nor synced: a voiced drop, or a drop by the viewer's own team
      // or an ally (so the consumer can voice it), skips it; any other throttled drop does not.
      const lt = this.sim?.localTeam ?? 0;
      const ownOrAlly = prevTeam >= 0 && (prevTeam === lt || Boolean(this.sim?.isAllyTeam?.(lt, prevTeam)));
      this.sim?.pushAlertPing?.('relic', relic.x, relic.z, 'SINGULARITY CORE DROPPED', 'relic_dropped', undefined, {
        voiced,
        bypassDedup: voiced || ownOrAlly,
        voiceForTeam: prevTeam >= 0 ? prevTeam : undefined,
      });
    }
  }

  _triggerDropShockwave(wx: number, wy: number, wz: number, carrierTeam: number, carrierId: number): void {
    const sim = this.sim;
    if (!sim) return;
    const radius = RELIC_DROP_SHOCKWAVE_RADIUS;

    sim.pushEffect?.({
      type: 'explosion',
      blastProfile: 'emp_plasma',
      x: wx,
      y: wy + 0.6,
      z: wz,
      radius,
      big: true,
      shake: 0.35,
      life: 0.55,
      maxLife: 0.55,
    });

    const units = sim.units || [];
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (!u || u.hp <= 0 || u.id === carrierId) continue;
      const dx = u.x - wx;
      const dz = u.z - wz;
      const dist = Math.hypot(dx, dz);
      if (dist > radius) continue;

      const falloff = 1.0 - dist / radius;
      // Knockback non-flying units away from drop pulse
      if (!u.flying) {
        const nx = dist > 1e-4 ? dx / dist : Math.cos((u.id * 1.618) % (Math.PI * 2));
        const nz = dist > 1e-4 ? dz / dist : Math.sin((u.id * 1.618) % (Math.PI * 2));
        const push = 1.8 * falloff;
        const tx = clamp(u.x + nx * push, 1.0, WORLD_SIZE - 1.0);
        const tz = clamp(u.z + nz * push, 1.0, WORLD_SIZE - 1.0);
        displaceGroundUnit(sim, u, tx, tz);
      }

      // Pulse damage to hostile units (or all nearby if neutral drop)
      const isHostile = carrierTeam < 0 || sim.isEnemyTeam?.(carrierTeam, u.team);
      if (isHostile && typeof sim.damageUnit === 'function') {
        const dmg = 32 * (0.5 + 0.5 * falloff);
        sim.damageUnit(u, dmg, null, { isRelicShockwave: true });
      }
    }
  }

  getTeamSocketedRelics(team: number): RelicEntry[] {
    const out: RelicEntry[] = [];
    for (let i = 0; i < this.relics.length; i++) {
      const r = this.relics[i];
      if (r && r.socketBuildingId !== null && r.socketTeam === team) {
        out.push(r);
      }
    }
    return out;
  }

  getTeamCoreCount(team: number): number {
    let count = 0;
    for (let i = 0; i < this.relics.length; i++) {
      const r = this.relics[i];
      if (r && r.socketBuildingId !== null && r.socketTeam === team) count++;
    }
    return count;
  }

  getMaxTeamCores(): number {
    return Math.max(MAX_VAULT_CORES, this.relics.length);
  }

  /** Remove the socket itself so heists, destruction and bonuses see the
   * same remaining inventory. This never touches cargo or an ally's bank. */
  sacrificeCore(team: number, id: number): boolean {
    if (this.storyCore()) return false;
    if (!this.sim.teams?.[team] || (this.sacrifices[team] ?? 0) >= MAX_CORE_SACRIFICES) return false;
    if (isCommandCoreReserved(this.sim, team, id)) return false;
    const index = this.relics.findIndex(
      (r) => r.id === id && r.socketTeam === team && r.socketBuildingId != null && r.carrierId == null
    );
    if (index < 0) return false;
    this.relics.splice(index, 1);
    this.sacrifices[team] = (this.sacrifices[team] ?? 0) + 1;
    this.ascendance.totalCores = this.relics.length;
    if (this.relics.length < 3 && this.sim.mutators?.relicVictory !== false) {
      if (!this.replenishAt) this.replenishAt = (this.sim.time ?? 0) + CORE_DELAY_SECONDS;
      if (this.ascendance.active) this._resetAscendance(true, this.relics.length + 1, this.relics.length);
    }
    this._netVer++;
    return true;
  }

  // Ascendance needs at least three Cores. A vault reward or orbital
  // crash can fill the gap first. Otherwise introduce a fresh neutral
  // Core at an original pickup site, away from the surviving Cores.
  private replenishCore(): void {
    const now = this.sim.time ?? 0;
    if (!this.replenishAt || this.sim.gameOver || now < this.replenishAt) return;
    this.replenishAt = 0;
    this._netVer++;
    if (this.relics.length >= 3 || this.sim.mutators?.relicVictory === false || this.sim.mutators?.relics === false)
      return;
    let site = { x: WORLD_SIZE / 2, z: WORLD_SIZE / 2 };
    let best = -1;
    for (const spawn of this.sim.map?.relicSpawns ?? []) {
      const candidate = resolveSpawnCoords(this.sim, spawn);
      if (!candidate) continue;
      let separation = Infinity;
      for (const r of this.relics) separation = Math.min(separation, Math.hypot(candidate.x - r.x, candidate.z - r.z));
      if (separation > best) {
        site = candidate;
        best = separation;
      }
    }
    this.spawnRelicAt(site.x, site.z, { source: 'replenishment', expose: true, cooldown: 2 });
    if (this.relics.length < 3) this.replenishAt = now + CORE_DELAY_SECONDS;
  }

  private restoreSpending(data: { sacrifices?: number[]; replenishAt?: number }): void {
    this.sacrifices = (this.sim.teams ?? []).map((_, team) => {
      const value = data.sacrifices?.[team] ?? 0;
      return Number.isInteger(value) ? clamp(value, 0, MAX_CORE_SACRIFICES) : 0;
    });
    this.replenishAt = Number.isFinite(data.replenishAt) ? Math.max(0, data.replenishAt ?? 0) : 0;
  }

  /** Convert a vault socket into a public mobile objective without spending the Core. */
  installCommandCore(unit: UnitState, coreId: number): boolean {
    if (this.storyCore()) return false;
    if (unit.type !== 'leviathan' || unit.hp <= 0 || unit.hasRelicId != null) return false;
    const relic = this.relics.find((r) => r.id === coreId);
    if (!relic || relic.socketTeam !== unit.team || relic.socketBuildingId == null || relic.carrierId != null)
      return false;
    relic.socketBuildingId = null;
    relic.socketTeam = -1;
    relic.carrierId = unit.id;
    relic.carrierTeam = unit.team;
    relic.x = unit.x;
    relic.y = unit.y;
    relic.z = unit.z;
    relic.exposed = true;
    relic.cooldown = 0;
    this._applyCarrierModifiers(unit, relic);
    if (this.ascendance.active) this._resetAscendance(true, this.ascendance.totalCores, this.relics.length);
    this._netVer++;
    return true;
  }

  /** The reservation belongs to the exact socket. Refund its job once before the owner changes. */
  private cancelCoreReservation(relic: RelicEntry): void {
    const team = relic.socketTeam;
    const queue = this.sim.teams?.[team]?.queues?.vehicle;
    if (!queue) return;
    const index = queue.findIndex((item) => item.type === 'leviathan' && item.commandCoreId === relic.id);
    if (index >= 0) this.sim.cancelProduction?.(team, 'vehicle', index);
  }

  trySocket(unit: UnitState, building: BuildingState, decommission = false): RelicEntry | null {
    if (unit?.type === 'leviathan' && !decommission) return null;
    if (!unit || !unit.hasRelicId || !building || building.hp <= 0) return null;
    if ((building.buildProgress ?? 1.0) < 1.0) return null;
    if (building.team !== unit.team) return null;
    if (building.type !== 'yard' && building.type !== 'tech') return null;

    const relic = this.relics.find((r) => r.id === unit.hasRelicId && r.carrierId === unit.id);
    if (!relic) return null;

    if (this.getTeamCoreCount(unit.team) >= this.getMaxTeamCores()) return null;
    if (getBuildingEdgeDist(unit.x, unit.z, building) > CORE_SOCKET_DISTANCE) return null;

    this._clearCarrierModifiers(unit);
    relic.carrierId = null;
    relic.carrierTeam = -1;
    relic.socketBuildingId = building.id;
    relic.socketTeam = unit.team;
    relic.x = building.x;
    relic.y = building.y ?? getGroundY(this.sim, building.x, building.z);
    relic.z = building.z;
    relic.exposed = true;
    this._netVer++;
    relic.cooldown = 0;
    this._netVer++;

    const total = this.getTeamCoreCount(unit.team);
    const displayCap = Math.max(this.relics.length, total);
    this._emitPopup(
      popupText('popup.socketed', { count: total, cap: displayCap }),
      building.x,
      building.z,
      unit.team,
      '#3ef7ff'
    );
    this._emitAudio('relic_secured', { x: building.x, z: building.z, team: unit.team, totalCores: total });
    this.sim?.pushAlert?.('relic', `Singularity Core socketed (${total} active)!`, building.x, building.z, unit.team, {
      key: 'popup.socketed',
      params: { count: total, cap: displayCap },
    });
    {
      const lt = this.sim?.localTeam ?? 0;
      const isEnemy = this.sim?.isEnemyTeam ? this.sim.isEnemyTeam(lt, unit.team) : unit.team !== lt;
      this.sim?.pushAlertPing?.(
        'relic',
        building.x,
        building.z,
        isEnemy ? 'ENEMY SOCKETED SINGULARITY CORE' : 'SINGULARITY CORE SOCKETED',
        isEnemy ? 'enemy_relic_socketed' : 'relic_secured',
        undefined,
        { team: unit.team }
      );
    }
    return relic;
  }

  private _placeRelicOnGround(r: RelicEntry, pos: { x: number; z: number }, cooldown: number): void {
    r.carrierId = null;
    r.carrierTeam = -1;
    r.x = pos.x;
    r.y = getGroundY(this.sim, pos.x, pos.z);
    r.z = pos.z;
    r.cooldown = cooldown;
  }

  releaseFromBuilding(
    building: { id: number; x?: number; z?: number; team?: number } | null | undefined,
    reason = 'destroyed'
  ): RelicEntry[] {
    if (!building) return [];
    const released: RelicEntry[] = [];
    let slotIdx = 0;
    for (let i = 0; i < this.relics.length; i++) {
      const r = this.relics[i];
      if (!r || r.socketBuildingId !== building.id) continue;
      const angle = slotIdx * 2.094 + 0.4;
      slotIdx++;
      const dist = 2.8 + (slotIdx % 2) * 1.1;
      const rawX = (building.x ?? r.x) + Math.cos(angle) * dist;
      const rawZ = (building.z ?? r.z) + Math.sin(angle) * dist;
      const pos = findSafeDropSpot(this.sim, rawX, rawZ, 6);

      this.cancelCoreReservation(r);
      r.socketBuildingId = null;
      r.socketTeam = -1;
      this._placeRelicOnGround(r, pos, 1.0);
      r.exposed = true;
      released.push(r);
    }

    if (released.length > 0) {
      this._netVer++;
      this._emitPopup(
        reason === 'heist' ? popupText('popup.ejected') : popupText('popup.released'),
        building.x ?? released[0].x,
        building.z ?? released[0].z,
        building.team ?? 0,
        '#ff6644'
      );
      this._emitAudio('relic_alert', {
        x: building.x ?? released[0].x,
        z: building.z ?? released[0].z,
        reason,
        count: released.length,
      });
    }
    return released;
  }

  infiltrateSocket(sapper: UnitState, building: BuildingState): RelicEntry[] {
    if (!sapper || sapper.hp <= 0 || !building || building.hp <= 0) return [];
    if (!(sapper.isEngineer || sapper.type === 'engineer')) return [];
    if (building.type !== 'yard' && building.type !== 'tech') return [];
    if (!this.sim?.isEnemyTeam?.(sapper.team, building.team)) return [];
    if (getBuildingEdgeDist(sapper.x, sapper.z, building) > 3.6) return [];

    const socketed = this.relics.filter((r) => r.socketBuildingId === building.id);
    if (socketed.length === 0) return [];

    const stolenOrEjected: RelicEntry[] = [];
    const canCarry = !sapper.hasRelicId;

    for (let i = 0; i < socketed.length; i++) {
      const r = socketed[i];
      this.cancelCoreReservation(r);
      r.socketBuildingId = null;
      r.socketTeam = -1;
      r.exposed = true;

      if (i === 0 && canCarry) {
        r.carrierId = sapper.id;
        r.carrierTeam = sapper.team;
        r.x = sapper.x;
        r.y = sapper.y;
        r.z = sapper.z;
        r.cooldown = 0;
        this._applyCarrierModifiers(sapper, r);
      } else {
        const ang = i * 1.8 + 0.3;
        const pos = findSafeDropSpot(this.sim, building.x + Math.cos(ang) * 3.2, building.z + Math.sin(ang) * 3.2, 6);
        this._placeRelicOnGround(r, pos, 0.75);
      }
      stolenOrEjected.push(r);
    }
    this._netVer++;

    building.empTimer = Math.max(building.empTimer || 0, 4.0);
    this.sim?.pushEffect?.({
      type: 'repair_spark',
      x: building.x,
      y: (building.y || 0) + 1.4,
      z: building.z,
      bx: sapper.x,
      bz: sapper.z,
      life: 0.7,
      maxLife: 0.7,
    });
    this._emitPopup(popupText('popup.heist'), building.x, building.z, sapper.team, '#3ef7ff');
    this._emitAudio('relic_stolen', {
      x: building.x,
      z: building.z,
      team: sapper.team,
      victimTeam: building.team,
      count: stolenOrEjected.length,
    });
    this.sim?.pushAlertPing?.('relic', building.x, building.z, 'SINGULARITY CORE STOLEN', 'relic_stolen');
    return stolenOrEjected;
  }

  getTeamBonuses(team: number): RelicTeamBonusesFull {
    const coreCount = this.storyCore() ? 0 : this.getTeamCoreCount(team);
    const faction = String(this.sim?.teams?.[team]?.faction || 'ironbloom');
    const dropBunkerCooldown = Math.max(0, this.dropBunkerCooldowns[team] || 0);
    const dropBunkerBaseline = Boolean(this.sim?.strategy?.getDoctrineBonuses?.(team)?.dropBunkerBaseline);
    const cached = this._teamBonusCache.get(team);
    if (
      cached &&
      cached.coreCount === coreCount &&
      cached.faction === faction &&
      cached.dropBunkerCooldown === dropBunkerCooldown &&
      cached.dropBunkerBaseline === dropBunkerBaseline
    ) {
      return cached.value;
    }

    const tier = coreCount >= 3 ? 3 : coreCount >= 2 ? 2 : coreCount >= 1 ? 1 : 0;

    const yieldMult = coreCount >= 2 && faction === 'rustborn' ? 1.3 : coreCount >= 1 ? 1.2 : 1.0;
    const armorMult = coreCount >= 2 ? (faction === 'ironbloom' ? 1.2 : faction === 'aurelia' ? 1.15 : 1.0) : 1.0;
    const siegeSplashBonus = coreCount >= 2 ? (faction === 'ironbloom' ? 1.5 : faction === 'rustborn' ? 1.2 : 0) : 0;
    const beamChainCount = coreCount >= 2 && faction === 'glassbone' ? 1 : 0;
    const shieldRechargeMult = coreCount >= 2 && faction === 'aurelia' ? 1.25 : 1.0;
    const salvageYieldMult = coreCount >= 2 && faction === 'rustborn' ? 1.3 : 1.0;
    const bonusScrapCrates = coreCount >= 2 && faction === 'rustborn';
    const dropBunkerUnlocked = faction === 'ironbloom' && (coreCount >= 2 || dropBunkerBaseline);
    const dropBunkerCooldownSec = coreCount >= 2 ? DROP_BUNKER_APEX_COOLDOWN : DROP_BUNKER_COOLDOWN;

    const tierSpecs = getVaultTierSpecs(faction);
    const tiers = tierSpecs.map((spec) => ({
      tier: spec.tier,
      name: spec.name,
      active: coreCount >= spec.tier,
      summary: spec.summary,
    }));

    const activeEffects: string[] = [];
    if (coreCount >= 1) {
      activeEffects.push(yieldMult >= 1.29 ? '+30% VTX & Alloy Yield' : '+20% VTX & Alloy Yield');
      activeEffects.push('+15% Build Speed');
    }
    if (coreCount >= 2) {
      const apex = APEX_PROTOCOL_SPECS[faction] || APEX_PROTOCOL_SPECS.ironbloom;
      for (let i = 0; i < apex.effects.length; i++) {
        activeEffects.push(apex.effects[i]);
      }
    }
    if (coreCount >= 3) {
      activeEffects.push('+25% Defense Damage & Fire Rate');
      activeEffects.push('-40% Catalyst Cooldown');
    }

    const value: RelicTeamBonusesFull = {
      team,
      faction,
      coreCount,
      tier,
      // Tier 1 (1+): Industrial Overdrive
      industrialOverdrive: coreCount >= 1,
      yieldMult,
      buildSpeedMult: coreCount >= 1 ? 1.15 : 1.0,
      // Tier 2 (2+): Apex Protocol
      apexProtocol: coreCount >= 2,
      armorMult,
      siegeSplashBonus,
      shieldRechargeMult,
      salvageYieldMult,
      bonusScrapCrates,
      dropBunkerUnlocked,
      dropBunkerReady: dropBunkerUnlocked && dropBunkerCooldown <= 0,
      dropBunkerCooldown,
      dropBunkerCooldownSec,
      beamChainCount,
      vitrixRegenMult: coreCount >= 2 && faction === 'chitin' ? 2.0 : 1.0,
      spawnSporelingsOnDeath: coreCount >= 2 && faction === 'chitin',
      // Tier 3 (3+): Singularity Supercharge
      singularitySupercharge: coreCount >= 3,
      catalystCooldownMult: coreCount >= 3 ? 0.6 : 1.0,
      defenseDamageMult: coreCount >= 3 ? 1.25 : 1.0,
      defenseFireRateMult: coreCount >= 3 ? 1.25 : 1.0,
      activeEffects,
      tiers,
    };
    this._teamBonusCache.set(team, { coreCount, faction, dropBunkerCooldown, dropBunkerBaseline, value });
    return value;
  }

  canUseDropBunker(team: number): boolean {
    const bonuses = this.getTeamBonuses(team);
    return bonuses.faction === 'ironbloom' && (bonuses.apexProtocol || Boolean(bonuses.dropBunkerUnlocked));
  }

  triggerDropBunker(team: number, wx: number, wz: number): boolean {
    const bonuses = this.getTeamBonuses(team);
    const hasBaselineDoctrine = Boolean(this.sim?.strategy?.getDoctrineBonuses?.(team)?.dropBunkerBaseline);
    if (bonuses.faction !== 'ironbloom' || (!bonuses.apexProtocol && !hasBaselineDoctrine)) return false;
    if ((this.dropBunkerCooldowns[team] || 0) > 0) return false;

    const pos = findSafeDropSpot(this.sim, wx, wz, 8);
    this.dropBunkerCooldowns[team] = bonuses.apexProtocol ? DROP_BUNKER_APEX_COOLDOWN : DROP_BUNKER_COOLDOWN;
    this._netVer++;

    const spawned: unknown[] = [];
    if (typeof this.sim?.spawnUnit === 'function') {
      const offsets: Array<[number, number, string]> = [
        [-1.4, -0.8, 'droid'],
        [1.4, -0.8, 'droid'],
        [0, 1.5, 'rocket'],
      ];
      for (let i = 0; i < offsets.length; i++) {
        const u = this.sim.spawnUnit(team, offsets[i][2], pos.x + offsets[i][0], pos.z + offsets[i][1], 0);
        if (u) spawned.push(u);
      }
    }

    // Attempt to deploy a defensive Drop-Bunker turret if footprint is clear
    if (typeof this.sim?.map?.worldToTile === 'function' && typeof this.sim?.canPlaceBuilding === 'function') {
      const t = this.sim.map.worldToTile(pos.x, pos.z);
      if (this.sim.canPlaceBuilding(team, 'turret', t.tx, t.tz, { ignoreInfluence: true })) {
        this.sim.placeBuilding?.(team, 'turret', t.tx, t.tz, { instant: true, free: true, ignoreInfluence: true });
      }
    }

    emitKineticImpactEffect(this.sim, pos.x, pos.z, 4.5, 0.4, 0.65);
    this._emitPopup(popupText('popup.bunker'), pos.x, pos.z, team, '#e8b339');
    this._emitAudio('orbital_impact', { x: pos.x, z: pos.z, team });
    return spawned.length > 0;
  }

  getChainTarget(
    attacker: UnitState | null | undefined,
    primaryTarget: UnitState | null | undefined
  ): UnitState | null {
    if (!attacker || !primaryTarget) return null;
    const bonuses = this.getTeamBonuses(attacker.team);
    if (bonuses.beamChainCount <= 0) return null;
    const units = this.sim?.units || [];
    let best: UnitState | null = null;
    let bestDist = 7.5;
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (!u || u.hp <= 0 || u.id === primaryTarget.id) continue;
      if (!this.sim?.isEnemyTeam?.(attacker.team, u.team)) continue;
      const d = Math.hypot(u.x - primaryTarget.x, u.z - primaryTarget.z);
      if (d < bestDist) {
        bestDist = d;
        best = u;
      }
    }
    return best;
  }

  onUnitDeath(unit: UnitState | null | undefined): void {
    if (!unit) return;
    if (unit.hasRelicId) {
      this.dropFromCarrier(unit, 'killed');
    }
    // Chitin Tier 2 Apex Protocol or Hyper-Brood Swarm doctrine: combat units spawn volatile mini-sporelings on death
    if (
      unit.type !== 'harvester' &&
      unit.type !== 'salvager' &&
      unit.type !== 'mcv' &&
      unit.type !== 'leviathan' &&
      unit.type !== 'logistics'
    ) {
      const bonuses = this.getTeamBonuses(unit.team);
      const docSporelings = Boolean(this.sim?.strategy?.getDoctrineBonuses?.(unit.team)?.deathSporelingsAll);
      if (bonuses.spawnSporelingsOnDeath || docSporelings) {
        this._detonateMiniSporeling(unit);
      }
    }
  }

  _detonateMiniSporeling(unit: UnitState): void {
    const sim = this.sim;
    if (!sim) return;
    const radius = 3.8;
    const dmg = 34;
    sim.pushEffect?.({
      type: 'spore',
      blastProfile: 'crystal_vitrix',
      toxic: true,
      x: unit.x,
      y: (unit.y || 0) + 0.5,
      z: unit.z,
      radius,
      life: 0.5,
      maxLife: 0.5,
    });
    const units = sim.units || [];
    for (let i = 0; i < units.length; i++) {
      const other = units[i];
      if (!other || other.hp <= 0 || other.flying || other.id === unit.id) continue;
      if (!sim.isEnemyTeam?.(unit.team, other.team)) continue;
      const d = Math.hypot(other.x - unit.x, other.z - unit.z);
      if (d <= radius) {
        sim.damageUnit?.(other, dmg * (1 - 0.4 * (d / radius)), null, { isSporeling: true });
      }
    }
  }

  private _resetAscendance(prevActive: boolean, prevCores: number, totalCores: number): void {
    this.ascendance.active = false;
    this.ascendance.team = -1;
    this.ascendance.alliance = -1;
    this.ascendance.timeLeft = this.ascendance.duration;
    if (prevActive || prevCores !== totalCores) this._netVer++;
  }

  _updateAscendance(dt: number): void {
    const prevActive = this.ascendance.active;
    const prevTeam = this.ascendance.team;
    const prevAlliance = this.ascendance.alliance;
    const prevTime = Math.round((this.ascendance.timeLeft || 0) * 10);
    const prevCores = this.ascendance.totalCores;
    const sim = this.sim;
    const suppressEndlessRelicWin =
      (sim?.gameMode === 'siege_protocol' && sim?.siegeConfig?.variant === 'endless') ||
      sim?.gameMode === 'monolith_siege';
    if (!sim || sim.gameOver || sim.mutators?.relicVictory === false || suppressEndlessRelicWin) {
      this.ascendance.active = false;
      if (prevActive) this._netVer++;
      return;
    }

    const activeRelics = this.relics;
    const totalCores = activeRelics.length;
    this.ascendance.totalCores = totalCores;

    if (totalCores < 3) {
      this._resetAscendance(prevActive, prevCores, totalCores);
      return;
    }

    let soleAlliance: number | null = null;
    let firstTeam = -1;
    let allHeld = true;
    for (let i = 0; i < activeRelics.length; i++) {
      const r = activeRelics[i];
      if (r.socketBuildingId === null || r.socketTeam < 0) {
        allHeld = false;
        break;
      }
      const alliance = sim._getAlliance?.(r.socketTeam) ?? sim.teams?.[r.socketTeam]?.allianceTeam ?? r.socketTeam;
      if (soleAlliance === null) {
        soleAlliance = alliance;
        firstTeam = r.socketTeam;
      } else if (soleAlliance !== alliance) {
        allHeld = false;
        break;
      }
    }

    if (!allHeld || soleAlliance === null) {
      this._resetAscendance(prevActive, prevCores, totalCores);
      return;
    }

    if (!this.ascendance.active || this.ascendance.alliance !== soleAlliance) {
      this.ascendance.active = true;
      this.ascendance.alliance = soleAlliance;
      this.ascendance.team = firstTeam;
      this.ascendance.timeLeft = Math.max(0, this.ascendance.duration - dt);
      sim.pushAlert?.(
        'relic_ascendance',
        'RELIC ASCENDANCE COUNTDOWN INITIATED!',
        WORLD_SIZE * 0.5,
        WORLD_SIZE * 0.5,
        firstTeam
      );
      this._emitAudio('relic_alert', { x: WORLD_SIZE * 0.5, z: WORLD_SIZE * 0.5, team: firstTeam, ascendance: true });
    } else {
      this.ascendance.timeLeft = Math.max(0, this.ascendance.timeLeft - dt);
    }
    if (
      prevActive !== this.ascendance.active ||
      prevTeam !== this.ascendance.team ||
      prevAlliance !== this.ascendance.alliance ||
      prevCores !== this.ascendance.totalCores ||
      prevTime !== Math.round((this.ascendance.timeLeft || 0) * 10)
    ) {
      this._netVer++;
    }
    if (this.ascendance.timeLeft <= 0) {
      declareAllianceVictory(sim, 'relic_ascendance', firstTeam, soleAlliance);
    }
  }

  update(dt: number): void {
    if (!this.sim || dt <= 0) return;
    if (this.replenishAt) this.replenishCore();

    // Tick Ironbloom Drop-Bunker cooldowns
    let dirty = false;
    for (const k in this.dropBunkerCooldowns) {
      if (this.dropBunkerCooldowns[k] > 0) {
        this.dropBunkerCooldowns[k] = Math.max(0, this.dropBunkerCooldowns[k] - dt);
        dirty = true;
      }
    }

    const units = this.sim.units || [];
    const buildings = this.sim.buildings || [];
    const simUnitById = (this.sim as { unitById?: Map<number, UnitState> }).unitById;
    const simBldById = (this.sim as { buildingById?: Map<number, BuildingState> }).buildingById;
    const getUnitById = (id: number): UnitState | undefined => {
      if (simUnitById) return simUnitById.get(id);
      for (let i = 0; i < units.length; i++) if (units[i]?.id === id) return units[i];
      return undefined;
    };
    const getBldById = (id: number): BuildingState | undefined => {
      if (simBldById) return simBldById.get(id);
      for (let i = 0; i < buildings.length; i++) if (buildings[i]?.id === id) return buildings[i];
      return undefined;
    };

    for (let i = 0; i < this.relics.length; i++) {
      const r = this.relics[i];
      r.phase = (r.phase + dt * 1.8) % (Math.PI * 2);
      if (r.cooldown > 0) {
        r.cooldown = Math.max(0, r.cooldown - dt);
        dirty = true;
      }

      if (r.carrierId !== null && this.sim.legends?.bound(r.carrierId)) continue;
      if (!r.exposed && (this.sim.time || 0) >= (r.revealAt ?? RELIC_REVEAL_TIME)) {
        r.exposed = true;
        dirty = true;
        if (!this._revealAnnounced) {
          this._revealAnnounced = true;
          this._emitAudio('relic_detected', { x: r.x, z: r.z, relicId: r.id });
          this.sim.pushAlertPing?.('relic', r.x, r.z, 'SINGULARITY CORES REVEALED', 'relic_detected');
        }
      }

      if (r.carrierId !== null) {
        const carrier = getUnitById(r.carrierId);
        if (!carrier || carrier.hp <= 0 || carrier.garrisonedIn) {
          this.dropFromCarrier(carrier || { id: r.carrierId, x: r.x, z: r.z, team: r.carrierTeam }, 'killed');
          continue;
        }
        const ny = carrier.y ?? getGroundY(this.sim, carrier.x, carrier.z);
        if (r.x !== carrier.x || r.z !== carrier.z || r.y !== ny || r.carrierTeam !== carrier.team || !r.exposed) {
          r.x = carrier.x;
          r.y = ny;
          r.z = carrier.z;
          r.carrierTeam = carrier.team;
          r.exposed = true;
          dirty = true;
        }

        // Check return to own Yard or Resonance Lab
        if (carrier.type !== 'leviathan' && this.getTeamCoreCount(carrier.team) < this.getMaxTeamCores()) {
          for (let bi = 0; bi < buildings.length; bi++) {
            const b = buildings[bi];
            if (!b || b.hp <= 0 || b.team !== carrier.team) continue;
            if ((b.buildProgress ?? 1.0) < 1.0) continue;
            if (b.type !== 'yard' && b.type !== 'tech') continue;
            if (getBuildingEdgeDist(carrier.x, carrier.z, b) <= CORE_SOCKET_DISTANCE) {
              this.trySocket(carrier, b);
              break;
            }
          }
        }
      } else if (r.socketBuildingId !== null) {
        const b = getBldById(r.socketBuildingId);
        if (!b || b.hp <= 0) {
          this.releaseFromBuilding({ id: r.socketBuildingId, x: r.x, z: r.z, team: r.socketTeam }, 'destroyed');
        } else {
          const ny = b.y ?? getGroundY(this.sim, b.x, b.z);
          if (r.x !== b.x || r.z !== b.z || r.y !== ny || r.socketTeam !== b.team) {
            r.x = b.x;
            r.y = ny;
            r.z = b.z;
            if (r.socketTeam !== b.team) this.cancelCoreReservation(r);
            r.socketTeam = b.team;
            dirty = true;
          }
        }
      } else if (r.cooldown <= 0) {
        // Sapper (+35% priority radius) checked before general ground units
        if (this.sim?._unitGridBuiltTick === this.sim?.tick && this.sim?._unitGridCells) {
          const sapperR = 3.0 * 1.35;
          const sapperR2 = sapperR * sapperR;
          const stdR2 = 3.0 * 3.0;
          const invCell = 1.0 / (this.sim._unitGridCellSize || 10);
          const dim = this.sim._unitGridDim || 29;
          const maxC = dim - 1;
          const minCx = clamp(Math.floor((r.x - sapperR) * invCell), 0, maxC);
          const maxCx = clamp(Math.floor((r.x + sapperR) * invCell), 0, maxC);
          const minCz = clamp(Math.floor((r.z - sapperR) * invCell), 0, maxC);
          const maxCz = clamp(Math.floor((r.z + sapperR) * invCell), 0, maxC);
          let bestSapper: UnitState | null = null;
          let bestSapperIdx = Infinity;
          let bestOther: UnitState | null = null;
          let bestOtherIdx = Infinity;
          for (let cz = minCz; cz <= maxCz; cz++) {
            const rowOff = cz * dim;
            for (let cx = minCx; cx <= maxCx; cx++) {
              const cell = this.sim._unitGridCells[rowOff + cx];
              for (let ui = 0; ui < cell.length; ui++) {
                const u = cell[ui];
                if (!isEligibleCarrier(u) || this.sim.legends?.special(u.id)) continue;
                const dx = u.x - r.x;
                const dz = u.z - r.z;
                const d2 = dx * dx + dz * dz;
                const idx = u._simIdx ?? ui;
                if (u?.isEngineer || u?.type === 'engineer') {
                  if (d2 <= sapperR2 && idx < bestSapperIdx) {
                    bestSapperIdx = idx;
                    bestSapper = u;
                  } else if (d2 <= stdR2 && idx < bestOtherIdx) {
                    bestOtherIdx = idx;
                    bestOther = u;
                  }
                } else if (d2 <= stdR2 && idx < bestOtherIdx) {
                  bestOtherIdx = idx;
                  bestOther = u;
                }
              }
            }
          }
          if (bestSapper) {
            this.tryPickup(bestSapper, r.id);
          } else if (bestOther) {
            this.tryPickup(bestOther, r.id);
          }
        } else {
          let picked = false;
          for (let ui = 0; ui < units.length; ui++) {
            const u = units[ui];
            if (!(u?.isEngineer || u?.type === 'engineer')) continue;
            if (!isEligibleCarrier(u) || this.sim.legends?.special(u.id)) continue;
            if (Math.hypot(u.x - r.x, u.z - r.z) <= 3.0 * 1.35) {
              if (this.tryPickup(u, r.id)) {
                picked = true;
                break;
              }
            }
          }
          if (!picked) {
            for (let ui = 0; ui < units.length; ui++) {
              const u = units[ui];
              if (!isEligibleCarrier(u) || this.sim.legends?.special(u.id)) continue;
              if (Math.hypot(u.x - r.x, u.z - r.z) <= 3.0) {
                if (this.tryPickup(u, r.id)) break;
              }
            }
          }
        }
      }
    }

    if (dirty) this._netVer++;
    this._updateAscendance(dt);
  }

  getHudSummary(team = this.sim?.localTeam ?? 0) {
    const bonuses = this.getTeamBonuses(team);
    const teamSockets = this.getTeamSocketedRelics(team).map((r) => ({
      id: r.id,
      buildingId: r.socketBuildingId,
      x: r.x,
      z: r.z,
    }));
    const teamCounts: Record<number, number> = {};
    const teams = this.sim?.teams || [];
    for (let t = 0; t < teams.length; t++) {
      teamCounts[t] = this.getTeamCoreCount(t);
    }
    return {
      totalCores: this.relics.length,
      teamCoreCount: this.storyCore() ? this.getTeamCoreCount(team) : bonuses.coreCount,
      teamCounts,
      bonuses,
      teamSockets,
      ascendance: { ...this.ascendance },
      relics: this.relics.map((r) => ({
        id: r.id,
        x: r.x,
        y: r.y,
        z: r.z,
        carrierId: r.carrierId,
        carrierTeam: r.carrierTeam,
        socketBuildingId: r.socketBuildingId,
        socketTeam: r.socketTeam,
        exposed: r.exposed,
        cooldown: r.cooldown,
      })),
    };
  }

  serialize() {
    return {
      sacrifices: [...this.sacrifices],
      replenishAt: this.replenishAt,
      nextRelicId: this.nextRelicId,
      revealAnnounced: this._revealAnnounced,
      dropBunkerCooldowns: { ...this.dropBunkerCooldowns },
      ascendance: { ...this.ascendance },
      relics: this.relics.map((r) => ({ ...r })),
    };
  }

  restore(
    data:
      | {
          nextRelicId?: number;
          sacrifices?: number[];
          replenishAt?: number;
          revealAnnounced?: boolean;
          dropBunkerCooldowns?: Record<string | number, number>;
          ascendance?: Partial<AscendanceState>;
          relics?: RelicEntry[];
        }
      | null
      | undefined
  ): boolean {
    if (!data || typeof data !== 'object') return false;
    this.restoreSpending(data);
    this.nextRelicId = typeof data.nextRelicId === 'number' && Number.isFinite(data.nextRelicId) ? data.nextRelicId : 1;
    this._revealAnnounced = Boolean(data.revealAnnounced);
    this.dropBunkerCooldowns = { ...(data.dropBunkerCooldowns || {}) };
    if (data.ascendance) {
      this.ascendance = { ...this.ascendance, ...data.ascendance };
    }
    this.relics = Array.isArray(data.relics) ? data.relics.map((r) => ({ ...r })) : [];

    // Re-sync carrier modifiers onto restored units
    const units = this.sim?.units || [];
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (!u) continue;
      if (u.hasRelicId) this._clearCarrierModifiers(u);
    }
    const uMap = this.sim?.unitById;
    for (let i = 0; i < this.relics.length; i++) {
      const r = this.relics[i];
      if (r.carrierId !== null) {
        const carrier = uMap ? uMap.get(r.carrierId) : units.find((u) => u && u.id === r.carrierId);
        if (carrier && !this.sim.legends?.bound(carrier.id)) this._applyCarrierModifiers(carrier, r);
      }
    }
    this._netVer++;
    return true;
  }

  packNet() {
    const r1 = (n: number) => Math.round((n || 0) * 10) / 10;
    return {
      sacrifices: [...this.sacrifices],
      replenishAt: this.replenishAt,
      relics: this.relics.map((r): RelicNetRow => [
        r.id,
        r1(r.x),
        r1(r.y),
        r1(r.z),
        r.carrierId,
        r.carrierTeam,
        r.socketBuildingId,
        r.socketTeam,
        r.exposed ? 1 : 0,
        r1(r.cooldown),
        r.lastAlertTime !== undefined && r.lastAlertTime > -900 ? r1(r.lastAlertTime) : -999,
      ]),
      ascendance: this.ascendance.active
        ? ([
            1,
            this.ascendance.team,
            this.ascendance.alliance,
            r1(this.ascendance.timeLeft),
            this.ascendance.totalCores,
          ] as [number, number, number, number, number])
        : ([0] as [number]),
      dropBunkerCooldowns: { ...this.dropBunkerCooldowns },
    };
  }

  applyNet(
    data:
      | {
          relics?: RelicNetRow[];
          sacrifices?: number[];
          replenishAt?: number;
          ascendance?: number[];
          dropBunkerCooldowns?: Record<string | number, number>;
        }
      | null
      | undefined
  ): boolean {
    if (!data || typeof data !== 'object') return false;
    this.restoreSpending(data);
    if (Array.isArray(data.relics)) {
      const byId = new Map(this.relics.map((r) => [r.id, r]));
      const next: RelicEntry[] = [];
      for (let i = 0; i < data.relics.length; i++) {
        const row = data.relics[i];
        const prev = byId.get(row[0]);
        const r: RelicEntry = prev || {
          id: row[0],
          x: row[1],
          y: row[2],
          z: row[3],
          carrierId: row[4],
          carrierTeam: row[5],
          socketBuildingId: row[6],
          socketTeam: row[7],
          exposed: Boolean(row[8]),
          cooldown: row[9] || 0,
          revealAt: RELIC_REVEAL_TIME,
          phase: 0,
          source: 'net',
          lastAlertTime: typeof row[10] === 'number' ? row[10] : -999,
        };
        r.x = row[1];
        r.y = row[2];
        r.z = row[3];
        r.carrierId = row[4];
        r.carrierTeam = row[5];
        r.socketBuildingId = row[6];
        r.socketTeam = row[7];
        r.exposed = Boolean(row[8]);
        r.cooldown = row[9] || 0;
        if (typeof row[10] === 'number') r.lastAlertTime = row[10];
        next.push(r);
      }
      this.relics = next;
      this.ascendance.totalCores = next.length;
      const units = this.sim?.units;
      if (Array.isArray(units)) {
        const relicByCarrierId = new Map<number, RelicEntry>();
        for (let i = 0; i < next.length; i++) {
          const relic = next[i];
          if (relic.carrierId !== null && !this.sim.legends?.bound(relic.carrierId))
            relicByCarrierId.set(relic.carrierId, relic);
        }
        for (let i = 0; i < units.length; i++) {
          const u = units[i];
          if (!u) continue;
          const carried = relicByCarrierId.get(u.id);
          if (carried) {
            if (
              u.hasRelicId !== carried.id ||
              u.relicSpeedMult !== (u.type === 'leviathan' ? 1 : RELIC_CARRIER_SPEED_MULT)
            ) {
              this._applyCarrierModifiers(u, carried);
            }
          } else if (u.hasRelicId != null) {
            this._clearCarrierModifiers(u);
          }
        }
      }
    }
    if (Array.isArray(data.ascendance)) {
      if (data.ascendance[0]) {
        this.ascendance.active = true;
        this.ascendance.team = data.ascendance[1];
        this.ascendance.alliance = data.ascendance[2];
        this.ascendance.timeLeft = data.ascendance[3];
        this.ascendance.totalCores = data.ascendance[4];
      } else {
        this.ascendance.active = false;
        this.ascendance.timeLeft = this.ascendance.duration;
      }
    }
    if (data.dropBunkerCooldowns) {
      this.dropBunkerCooldowns = { ...data.dropBunkerCooldowns };
    }
    this._netVer++;
    return true;
  }
}
