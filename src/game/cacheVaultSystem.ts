/**
 * Pillar B — Supply Caches, Orbital Drop-Pods & Guarded Corporate Vaults (CacheVaultSystem)
 * Standalone simulation module managing collectible caches, chaos voltaic decoys,
 * periodic orbital drop-pods, and neutral team -2 guarded Corporate Vaults.
 */

import { TILE_SIZE, MAP_SIZE, WORLD_SIZE, SeededRNG, clamp, lerpAngle } from '../engine/math.js';
import { RESEARCH, RESEARCH_ORDER, VETERANCY } from './config.js';
import { detonateCrystal } from './crystalSim.js';
import type { CrystalSimLike } from './crystalSim.js';
import type { SimulationLike, TeamState, UnitState } from './types.js';

export const CACHE_PICKUP_RADIUS = 3.2;
export const VAULT_CRACK_RADIUS = 4.6;
export const ORBITAL_POD_INTERVAL = 110.0;
export const NOMADIC_ORBITAL_POD_INTERVAL = 48.0;
export const NEUTRAL_TEAM = -2;

const NOMADIC_DROP_POD_KINDS = ['alloy_pallet', 'nano_kit', 'combat_chip'] as const;

const CACHE_KINDS = [
  'alloy_pallet',
  'vitrix_canister',
  'nano_kit',
  'combat_chip',
  'recon_burst',
  'droid_squad',
] as const;

export interface CachePosInput {
  wx?: number;
  wz?: number;
  x?: number;
  z?: number;
  tx?: number;
  tz?: number;
  kind?: string;
  rewardType?: string;
}

export interface CacheEntry {
  id: number;
  kind: string;
  x: number;
  y: number;
  z: number;
  amount?: number | null;
  isDropPod: boolean;
  dropAnim: number;
  ttl?: number | null;
  armed: boolean;
  fuseTimer: number;
  triggeredByTeam?: number;
  collected: boolean;
  phase: number;
}

export interface VaultEntry {
  id: number;
  x: number;
  y: number;
  z: number;
  tx?: number;
  tz?: number;
  radius: number;
  rewardType?: string;
  guardIds: number[];
  unlocked: boolean;
  cracked: boolean;
  crackedByTeam: number;
}

export interface NeutralEntity {
  id: number;
  kind: 'neutral' | string;
  type: string;
  vaultId: number;
  team: number;
  x: number;
  y: number;
  z: number;
  anchorX?: number;
  anchorZ?: number;
  yaw?: number;
  turretYaw: number;
  hp: number;
  maxHp: number;
  radius?: number;
  speed?: number;
  range?: number;
  damage?: number;
  cooldown?: number;
  fireCooldown?: number;
  projectile?: string;
  splash?: number;
  canHitAir?: boolean;
  hitFlash?: number;
  patrolPhase?: number;
}

export interface CacheRngLike {
  next?: () => number;
}

export interface CacheVaultSimLike extends Omit<SimulationLike, 'map' | 'relics' | 'fog'> {
  rng?: CacheRngLike;
  mutators?: { caches?: string; relics?: boolean; [key: string]: unknown };
  map?: NonNullable<SimulationLike['map']> & {
    spawns?: CachePosInput[];
    cacheSpawns?: CachePosInput[];
    vaultSpawns?: CachePosInput[];
    biomes?: Uint8Array;
    walkGrid?: Uint8Array;
    tileToWorld?: (tx: number, tz: number) => { x: number; z: number };
  };
  pathfinder?: {
    isTileWalkable?: (tx: number, tz: number, alliance?: number) => boolean;
  } | null;
  fog?:
    | (NonNullable<SimulationLike['fog']> & {
        revealCircle?: (cx: number, cz: number, r: number) => void;
      })
    | null;
  popups?: Array<Record<string, unknown>>;
  beams?: Array<Record<string, unknown>>;
  reconZones?: Array<Record<string, unknown>>;
  stats?: Array<{ earned: number; [key: string]: unknown }>;
  teams?: TeamState[];
  units?: UnitState[];
  crystalSim?: unknown;
  relics?:
    | (NonNullable<SimulationLike['relics']> & {
        spawnRelicAt?: (x: number, z: number, opts?: Record<string, unknown>) => unknown;
      })
    | null;
  pushAudioEvent?: (kind: string, data?: Record<string, unknown>) => void;
  _emitAudioEvent?: (ev: Record<string, unknown>) => void;
  pushEffect?: (effect: Record<string, unknown>) => void;
  pushAlert?: (kind: string, message: string, x: number, z: number, team: number) => void;
  pushAlertPing?: (
    kind: string,
    x: number,
    z: number,
    label: string,
    cue?: string | null,
    duration?: number
  ) => unknown;
  depositCredits?: (team: number, amount: number, x?: number, z?: number) => number;
  depositAlloy?: (team: number, amount: number, opts?: Record<string, unknown>) => number;
  _recalcUnitStats?: (unit: UnitState) => void;
  spawnUnit?: (team: number, type: string, x: number, z: number, yaw?: number) => unknown;
  createCrater?: (x: number, z: number, radius: number, depth: number) => void;
  damageUnit?: (unit: UnitState, dmg: number, source: unknown, opts?: Record<string, unknown>) => void;
  _applyResearchBonus?: (team: number, techId: string) => void;
  recalculateEconomy?: () => void;
}

function resolvePos(
  sim: CacheVaultSimLike | null | undefined,
  pt: CachePosInput | null | undefined
): { x: number; z: number } | null {
  if (!pt) return null;
  let x: number;
  let z: number;
  if (typeof pt.wx === 'number' && Number.isFinite(pt.wx) && typeof pt.wz === 'number' && Number.isFinite(pt.wz)) {
    x = pt.wx;
    z = pt.wz;
  } else if (
    typeof pt.x === 'number' &&
    Number.isFinite(pt.x) &&
    typeof pt.z === 'number' &&
    Number.isFinite(pt.z) &&
    pt.tx === undefined
  ) {
    x = pt.x;
    z = pt.z;
  } else if (
    typeof pt.tx === 'number' &&
    Number.isFinite(pt.tx) &&
    typeof pt.tz === 'number' &&
    Number.isFinite(pt.tz)
  ) {
    if (typeof sim?.map?.tileToWorld === 'function') {
      const w = sim.map.tileToWorld(pt.tx, pt.tz);
      x = w.x;
      z = w.z;
    } else {
      x = (pt.tx + 0.5) * TILE_SIZE;
      z = (pt.tz + 0.5) * TILE_SIZE;
    }
  } else {
    return null;
  }
  return {
    x: clamp(x, TILE_SIZE, WORLD_SIZE - TILE_SIZE),
    z: clamp(z, TILE_SIZE, WORLD_SIZE - TILE_SIZE),
  };
}

function getGroundY(sim: CacheVaultSimLike | null | undefined, x: number, z: number): number {
  if (typeof sim?.map?.getHeightAtWorld === 'function') {
    const y = sim.map.getHeightAtWorld(x, z);
    return Number.isFinite(y) ? y : 0;
  }
  return 0;
}

function rngNext(rng: CacheRngLike | undefined, fallback?: SeededRNG): number {
  if (rng && typeof rng.next === 'function') return rng.next();
  if (fallback) return fallback.next();
  return 0.5;
}

function rngRange(rng: CacheRngLike | undefined, min: number, max: number, fallback?: SeededRNG): number {
  return min + (max - min) * rngNext(rng, fallback);
}

function rngInt(rng: CacheRngLike | undefined, min: number, maxInclusive: number, fallback?: SeededRNG): number {
  return Math.floor(rngRange(rng, min, maxInclusive + 1, fallback));
}

function findClearDistrictSpot(
  sim: CacheVaultSimLike | null | undefined,
  rng: CacheRngLike | undefined,
  avoidDistFromSpawns = 24,
  fallback?: SeededRNG
): { x: number; z: number } {
  const spawns = (sim?.map?.spawns || [])
    .map((s) => resolvePos(sim, s))
    .filter((p): p is { x: number; z: number } => Boolean(p));
  for (let attempt = 0; attempt < 40; attempt++) {
    const tx = Math.floor(rngNext(rng, fallback) * (MAP_SIZE - 16)) + 8;
    const tz = Math.floor(rngNext(rng, fallback) * (MAP_SIZE - 16)) + 8;
    const wx = (tx + 0.5) * TILE_SIZE;
    const wz = (tz + 0.5) * TILE_SIZE;
    if (sim?.pathfinder && !sim.pathfinder.isTileWalkable?.(tx, tz, -1)) continue;
    let nearSpawn = false;
    for (let i = 0; i < spawns.length; i++) {
      if (Math.hypot(wx - spawns[i].x, wz - spawns[i].z) < avoidDistFromSpawns) {
        nearSpawn = true;
        break;
      }
    }
    if (nearSpawn) continue;
    return { x: wx, z: wz };
  }
  return { x: WORLD_SIZE * 0.5, z: WORLD_SIZE * 0.5 };
}

/**
 * Picks a deterministic drop-pod landing coordinate along an intact transit highway/arterial corridor
 * (used by Nomadic Protocol's Migration Director to lure caravans onto contested routes).
 */
export function findTransitHighwaySpot(
  sim: CacheVaultSimLike | null | undefined,
  rng: CacheRngLike | undefined,
  avoidDistFromSpawns = 22,
  fallback?: SeededRNG
): { x: number; z: number } {
  const spawns = (sim?.map?.spawns || [])
    .map((s) => resolvePos(sim, s))
    .filter((p): p is { x: number; z: number } => Boolean(p));
  const isClear = (tx: number, tz: number, wx: number, wz: number): boolean => {
    if (tx < 8 || tx >= MAP_SIZE - 8 || tz < 8 || tz >= MAP_SIZE - 8) return false;
    if (sim?.map?.walkGrid && sim.map.walkGrid[tz * MAP_SIZE + tx] !== 1) return false;
    if (sim?.pathfinder && sim.pathfinder.isTileWalkable?.(tx, tz, -1) === false) return false;
    for (let i = 0; i < spawns.length; i++) {
      if (Math.hypot(wx - spawns[i].x, wz - spawns[i].z) < avoidDistFromSpawns) return false;
    }
    return true;
  };

  const links = sim?.map?.worldGraph?.links || [];
  const highwayCandidates: Array<{ x: number; z: number }> = [];
  for (let li = 0; li < links.length; li++) {
    const link = links[li];
    if (!link || link.state === 'severed') continue;
    if (link.cls !== 'highway' && link.cls !== 'arterial') continue;
    const pts = link.path || [];
    for (let pi = 0; pi < pts.length; pi++) {
      const tx = Math.round(pts[pi][0]);
      const tz = Math.round(pts[pi][1]);
      const w = sim?.map?.tileToWorld
        ? sim.map.tileToWorld(tx, tz)
        : { x: (tx + 0.5) * TILE_SIZE, z: (tz + 0.5) * TILE_SIZE };
      if (isClear(tx, tz, w.x, w.z)) {
        highwayCandidates.push(w);
      }
    }
  }

  if (highwayCandidates.length > 0) {
    const idx = rngInt(rng, 0, highwayCandidates.length - 1, fallback);
    const chosen = highwayCandidates[idx];
    return {
      x: clamp(chosen.x + rngRange(rng, -2.0, 2.0, fallback), TILE_SIZE * 2, WORLD_SIZE - TILE_SIZE * 2),
      z: clamp(chosen.z + rngRange(rng, -2.0, 2.0, fallback), TILE_SIZE * 2, WORLD_SIZE - TILE_SIZE * 2),
    };
  }

  const biomes = sim?.map?.biomes;
  if (biomes && biomes.length >= MAP_SIZE * MAP_SIZE) {
    const roadTiles: Array<{ x: number; z: number }> = [];
    for (let tz = 10; tz < MAP_SIZE - 10; tz += 2) {
      for (let tx = 10; tx < MAP_SIZE - 10; tx += 2) {
        if (biomes[tz * MAP_SIZE + tx] === 2) {
          const wx = (tx + 0.5) * TILE_SIZE;
          const wz = (tz + 0.5) * TILE_SIZE;
          if (isClear(tx, tz, wx, wz)) roadTiles.push({ x: wx, z: wz });
        }
      }
    }
    if (roadTiles.length > 0) {
      return roadTiles[rngInt(rng, 0, roadTiles.length - 1, fallback)];
    }
  }

  return findClearDistrictSpot(sim, rng, avoidDistFromSpawns, fallback);
}

export class CacheVaultSystem {
  sim: CacheVaultSimLike;
  caches: CacheEntry[];
  vaults: VaultEntry[];
  neutralEntities: NeutralEntity[];
  nextCacheId: number;
  nextVaultId: number;
  nextNeutralId: number;
  dropTimer: number;
  _hasActiveOvershield: boolean;
  _fallbackRng: SeededRNG;
  _netVer: number;

  constructor(sim: CacheVaultSimLike) {
    this.sim = sim;
    this._fallbackRng = new SeededRNG(((sim as { seed?: number } | null)?.seed ?? 1337) ^ 0x9e3779b9);
    this.caches = [];
    this.vaults = [];
    this.neutralEntities = [];
    this.nextCacheId = 1;
    this.nextVaultId = 1;
    this.nextNeutralId = 1;
    this.dropTimer = sim?.gameMode === 'nomadic_mcv' ? NOMADIC_ORBITAL_POD_INTERVAL : ORBITAL_POD_INTERVAL;
    this._hasActiveOvershield = false;
    this._netVer = 1;
    this._initInitialCachesAndVaults();
  }

  markNetDirty(): void {
    this._netVer++;
  }

  _getMode(): string {
    return this.sim?.mutators?.caches ?? 'standard';
  }

  _rng(): CacheRngLike {
    const r = this.sim?.rng;
    return r && typeof r.next === 'function' ? r : this._fallbackRng;
  }

  _initInitialCachesAndVaults(): void {
    const sim = this.sim;
    if (!sim || this._getMode() === 'off') return;

    const cacheSpawns = sim.map?.cacheSpawns;
    if (Array.isArray(cacheSpawns)) {
      for (let i = 0; i < cacheSpawns.length; i++) {
        const pt = cacheSpawns[i];
        const pos = resolvePos(sim, pt);
        if (!pos) continue;
        const kind = pt.kind || this._pickRandomCacheKind();
        this.spawnCache(kind, pos.x, pos.z, { isDropPod: false });
      }
    } else {
      // Fallback 8 caches across clear neutral districts
      for (let i = 0; i < 8; i++) {
        const spot = findClearDistrictSpot(sim, this._rng(), 22, this._fallbackRng);
        this.spawnCache(this._pickRandomCacheKind(), spot.x, spot.z, { isDropPod: false });
      }
    }

    const vaultSpawns = sim.map?.vaultSpawns;
    if (Array.isArray(vaultSpawns)) {
      for (let i = 0; i < vaultSpawns.length; i++) {
        const pt = vaultSpawns[i];
        const pos = resolvePos(sim, pt);
        if (pos) {
          this.spawnVault(pos.x, pos.z, pt.rewardType || null);
        }
      }
    } else {
      // Fallback 4 vaults (placed in outer sectors for Siege Protocol)
      const mid = WORLD_SIZE * 0.5;
      const off = sim.gameMode === 'siege_protocol' ? WORLD_SIZE * 0.34 : WORLD_SIZE * 0.2;
      const pts = [
        { x: mid - off, z: mid },
        { x: mid + off, z: mid },
        { x: mid, z: mid - off },
        { x: mid, z: mid + off },
      ];
      for (let i = 0; i < pts.length; i++) {
        this.spawnVault(pts[i].x, pts[i].z);
      }
    }
  }

  _pickRandomCacheKind(): string {
    const mode = this._getMode();
    if (mode === 'chaos' && rngNext(this._rng(), this._fallbackRng) < 0.22) {
      return 'voltaic_decoy';
    }
    const idx = rngInt(this._rng(), 0, CACHE_KINDS.length - 1, this._fallbackRng);
    return CACHE_KINDS[idx];
  }

  _emitPopup(text: string, x: number, z: number, team = 0, color = '#3ef7ff'): void {
    if (!this.sim?.popups) return;
    this.sim.popups.push({
      text,
      x,
      y: getGroundY(this.sim, x, z) + 2.8,
      z,
      team,
      color,
      life: 1.9,
      maxLife: 1.9,
    });
  }

  _emitAudio(kind: string, data: Record<string, unknown> = {}): void {
    if (typeof this.sim?.pushAudioEvent === 'function') {
      this.sim.pushAudioEvent(kind, data);
    }
    if (typeof this.sim?._emitAudioEvent === 'function') {
      this.sim._emitAudioEvent({ kind, ...data });
    }
  }

  spawnCache(
    kind = 'alloy_pallet',
    wx = 0,
    wz = 0,
    opts: { amount?: number | null; isDropPod?: boolean; ttl?: number | null } = {}
  ): CacheEntry {
    const sim = this.sim;
    const x = clamp(wx, TILE_SIZE, WORLD_SIZE - TILE_SIZE);
    const z = clamp(wz, TILE_SIZE, WORLD_SIZE - TILE_SIZE);
    const y = getGroundY(sim, x, z);
    const ttl = typeof opts.ttl === 'number' && Number.isFinite(opts.ttl) && opts.ttl > 0 ? opts.ttl : null;
    const cache: CacheEntry = {
      id: this.nextCacheId++,
      kind,
      x,
      y,
      z,
      amount: opts.amount ?? null,
      isDropPod: Boolean(opts.isDropPod),
      dropAnim: opts.isDropPod ? 1.0 : 0,
      ttl,
      armed: false,
      fuseTimer: 0,
      triggeredByTeam: -1,
      collected: false,
      phase: rngRange(this._rng(), 0, Math.PI * 2, this._fallbackRng),
    };
    this.caches.push(cache);
    this._netVer++;
    return cache;
  }

  spawnAlloyCache(
    wx: number,
    wz: number,
    amountOrOpts: number | { amount?: number; highYield?: boolean; source?: string } = 220
  ): CacheEntry {
    const rawAmount = typeof amountOrOpts === 'object' && amountOrOpts !== null ? amountOrOpts.amount : amountOrOpts;
    const safeAmount = typeof rawAmount === 'number' && Number.isFinite(rawAmount) ? rawAmount : 220;
    return this.spawnCache('alloy_pallet', wx, wz, {
      amount: Math.max(80, Math.round(safeAmount)),
      isDropPod: false,
    });
  }

  spawnOrbitalDropPod(
    wx: number | null = null,
    wz: number | null = null,
    opts: {
      kind?: string;
      amount?: number | null;
      emitPing?: boolean;
      pingLabel?: string;
      ttlSec?: number | null;
    } = {}
  ): CacheEntry | null {
    const sim = this.sim;
    if (!sim || this._getMode() === 'off') return null;
    const isNomadic = sim.gameMode === 'nomadic_mcv';
    const spot =
      typeof wx === 'number' && Number.isFinite(wx) && typeof wz === 'number' && Number.isFinite(wz)
        ? { x: clamp(wx, TILE_SIZE, WORLD_SIZE - TILE_SIZE), z: clamp(wz, TILE_SIZE, WORLD_SIZE - TILE_SIZE) }
        : isNomadic
          ? findTransitHighwaySpot(sim, this._rng(), 22, this._fallbackRng)
          : findClearDistrictSpot(sim, sim.rng, 22);
    const kind =
      opts.kind ||
      (isNomadic
        ? NOMADIC_DROP_POD_KINDS[rngInt(this._rng(), 0, NOMADIC_DROP_POD_KINDS.length - 1, this._fallbackRng)]
        : this._pickRandomCacheKind());
    const cache = this.spawnCache(kind, spot.x, spot.z, {
      amount: opts.amount ?? null,
      isDropPod: true,
      ttl: opts.ttlSec ?? null,
    });

    sim.pushEffect?.({
      type: 'explosion',
      blastProfile: 'kinetic',
      x: spot.x,
      y: getGroundY(sim, spot.x, spot.z) + 0.4,
      z: spot.z,
      radius: 3.4,
      big: false,
      shake: 0.18,
      life: 0.45,
      maxLife: 0.45,
    });
    this._emitPopup('ORBITAL DROP-POD!', spot.x, spot.z, sim.localTeam ?? 0, '#3ef7ff');
    this._emitAudio('cache_drop', { x: spot.x, z: spot.z, cacheId: cache.id });
    if (opts.emitPing || sim.gameMode === 'siege_protocol' || isNomadic) {
      const defaultLabels: Record<string, string> = {
        alloy_pallet: 'ORBITAL SUPPLY POD: ALLOY PALLET',
        combat_chip: 'ORBITAL SUPPLY POD: COMBAT CHIP',
        nano_kit: 'ORBITAL SUPPLY POD: NANO-REPAIR KIT',
      };
      const label = opts.pingLabel || defaultLabels[kind] || 'ORBITAL SUPPLY POD';
      sim.pushAlert?.('cache', label, spot.x, spot.z, sim.localTeam ?? 0);
      sim.pushAlertPing?.('cache', spot.x, spot.z, label, 'cache_drop', 7.5);
    }
    sim.nomadic?.recordDropPodSpawned?.({ id: cache.id, kind: cache.kind, x: cache.x, z: cache.z });
    return cache;
  }

  private _spawnVaultGuards(vaultId: number, x: number, z: number): number[] {
    const sim = this.sim;
    const guardIds: number[] = [];
    const turretOffsets = [
      [-3.4, -2.6],
      [3.4, 2.6],
    ];
    for (let i = 0; i < turretOffsets.length; i++) {
      const gx = clamp(x + turretOffsets[i][0], TILE_SIZE, WORLD_SIZE - TILE_SIZE);
      const gz = clamp(z + turretOffsets[i][1], TILE_SIZE, WORLD_SIZE - TILE_SIZE);
      const turret: NeutralEntity = {
        id: this.nextNeutralId++,
        kind: 'neutral',
        type: 'rogue_turret',
        vaultId,
        team: NEUTRAL_TEAM,
        x: gx,
        y: getGroundY(sim, gx, gz),
        z: gz,
        anchorX: gx,
        anchorZ: gz,
        yaw: Math.atan2(gx - x, gz - z),
        turretYaw: Math.atan2(gx - x, gz - z),
        hp: 380,
        maxHp: 380,
        radius: 0.9,
        speed: 0,
        range: 13.0,
        damage: 24,
        cooldown: 0,
        fireCooldown: 0.85,
        projectile: 'tracer',
        splash: 0,
        canHitAir: true,
        hitFlash: 0,
        patrolPhase: i * Math.PI,
      };
      this.neutralEntities.push(turret);
      guardIds.push(turret.id);
    }

    const mx = clamp(x + 2.8, TILE_SIZE, WORLD_SIZE - TILE_SIZE);
    const mz = clamp(z - 3.0, TILE_SIZE, WORLD_SIZE - TILE_SIZE);
    const mech: NeutralEntity = {
      id: this.nextNeutralId++,
      kind: 'neutral',
      type: 'sentry_mech',
      vaultId,
      team: NEUTRAL_TEAM,
      x: mx,
      y: getGroundY(sim, mx, mz),
      z: mz,
      anchorX: x,
      anchorZ: z,
      yaw: 0,
      turretYaw: 0,
      hp: 500,
      maxHp: 500,
      radius: 0.85,
      speed: 3.4,
      range: 11.5,
      damage: 34,
      cooldown: 0,
      fireCooldown: 1.2,
      projectile: 'shell',
      splash: 1.0,
      canHitAir: false,
      hitFlash: 0,
      patrolPhase: (vaultId * 1.1) % (Math.PI * 2),
    };
    this.neutralEntities.push(mech);
    guardIds.push(mech.id);
    return guardIds;
  }

  refreshVault(vaultId: number, rewardType: string | null = null): VaultEntry | null {
    const v = this.vaults.find((item) => item && item.id === vaultId);
    if (!v) return null;
    if (rewardType) {
      v.rewardType = rewardType;
    }
    this.neutralEntities = this.neutralEntities.filter((e) => e && (e.vaultId !== vaultId || e.hp > 0));
    const aliveIds = this.neutralEntities.filter((e) => e.vaultId === vaultId && e.hp > 0).map((e) => e.id);
    if (aliveIds.length === 0) {
      v.guardIds = this._spawnVaultGuards(v.id, v.x, v.z);
    } else {
      v.guardIds = aliveIds;
    }
    v.unlocked = false;
    v.cracked = false;
    v.crackedByTeam = -1;
    this._netVer++;
    return v;
  }

  spawnVault(wx: number, wz: number, rewardType: string | null = null): VaultEntry {
    const sim = this.sim;
    const x = clamp(wx, TILE_SIZE * 2, WORLD_SIZE - TILE_SIZE * 2);
    const z = clamp(wz, TILE_SIZE * 2, WORLD_SIZE - TILE_SIZE * 2);
    const y = getGroundY(sim, x, z);
    const vaultId = this.nextVaultId++;

    const rewardPool = ['jackpot', 'tech', 'relic'];
    const chosenReward = rewardType || rewardPool[(vaultId - 1) % rewardPool.length];
    const guardIds = this._spawnVaultGuards(vaultId, x, z);

    const tile = sim?.map?.worldToTile?.(x, z) || { tx: Math.floor(x / TILE_SIZE), tz: Math.floor(z / TILE_SIZE) };
    const vault: VaultEntry = {
      id: vaultId,
      x,
      y,
      z,
      tx: tile.tx,
      tz: tile.tz,
      radius: VAULT_CRACK_RADIUS,
      rewardType: chosenReward,
      guardIds,
      unlocked: false,
      cracked: false,
      crackedByTeam: -1,
    };
    this.vaults.push(vault);
    this._netVer++;
    return vault;
  }

  damageNeutralEntity(id: number, dmg: number, attacker: { team?: number } | null = null): boolean {
    if (!Number.isFinite(dmg) || dmg <= 0) return false;
    const ent = this.neutralEntities.find((e) => e && e.id === id && e.hp > 0);
    if (!ent) return false;
    ent.hp = Math.max(0, ent.hp - dmg);
    ent.hitFlash = 1.0;
    this._netVer++;

    if (ent.hp <= 0) {
      this.sim?.pushEffect?.({
        type: 'explosion',
        blastProfile: 'kinetic',
        x: ent.x,
        y: ent.y + 0.6,
        z: ent.z,
        radius: 2.2,
        big: ent.type === 'sentry_mech',
        shake: 0.22,
        life: 0.5,
        maxLife: 0.5,
      });
      this._emitAudio('explosion', { x: ent.x, z: ent.z, radius: 2.2, big: false });
      if (attacker && (attacker.team ?? -1) >= 0 && typeof this.sim?.depositAlloy === 'function') {
        const salvage = ent.type === 'sentry_mech' ? 35 : 20;
        this.sim.depositAlloy(attacker.team!, salvage, { silent: true });
      }
      this._refreshVaultUnlockState(ent.vaultId);
    }
    return true;
  }

  damageNeutralEntitiesInRadius(
    wx: number,
    wz: number,
    radius: number,
    dmg: number,
    attacker: { team?: number } | null = null
  ): number {
    if (!Number.isFinite(dmg) || dmg <= 0 || radius <= 0) return 0;
    let hits = 0;
    for (let i = 0; i < this.neutralEntities.length; i++) {
      const e = this.neutralEntities[i];
      if (!e || e.hp <= 0) continue;
      const d = Math.hypot(e.x - wx, e.z - wz);
      if (d <= radius + (e.radius || 0.8)) {
        const falloff = 1.0 - 0.5 * clamp(d / (radius + (e.radius || 0.8)), 0, 1);
        if (this.damageNeutralEntity(e.id, dmg * falloff, attacker)) hits++;
      }
    }
    return hits;
  }

  getNearestNeutralTarget(wx: number, wz: number, maxRange = 16): NeutralEntity | null {
    let best: NeutralEntity | null = null;
    let bestDist = maxRange;
    for (let i = 0; i < this.neutralEntities.length; i++) {
      const e = this.neutralEntities[i];
      if (!e || e.hp <= 0) continue;
      const d = Math.hypot(e.x - wx, e.z - wz);
      if (d <= bestDist) {
        bestDist = d;
        best = e;
      }
    }
    return best;
  }

  _refreshVaultUnlockState(vaultId: number): void {
    const v = this.vaults.find((item) => item.id === vaultId);
    if (!v || v.unlocked) return;
    const anyAlive = this.neutralEntities.some((e) => e.vaultId === vaultId && e.hp > 0);
    if (!anyAlive) {
      v.unlocked = true;
      this._netVer++;
      this._emitPopup('VAULT UNLOCKED!', v.x, v.z, this.sim?.localTeam ?? 0, '#ffd94a');
    }
  }

  _grantCredits(team: number, amount: number, x: number, z: number): number {
    const sim = this.sim;
    if (!sim || amount <= 0) return 0;
    const ts = sim.teams?.[team];
    if (!ts) return 0;
    if (typeof sim.depositCredits === 'function') {
      if (ts.credits + amount > ts.storageCap) {
        // Let cache canisters overflow cleanly or fill up to cap + bonus
        ts.credits += Math.round(amount);
        if (sim.stats?.[team]) sim.stats[team].earned += Math.round(amount);
        return Math.round(amount);
      }
      return sim.depositCredits(team, amount, x, z);
    }
    ts.credits = (ts.credits || 0) + Math.round(amount);
    return Math.round(amount);
  }

  _grantAlloy(team: number, amount: number): number {
    const sim = this.sim;
    if (!sim || amount <= 0) return 0;
    if (typeof sim.depositAlloy === 'function') {
      const added = sim.depositAlloy(team, amount, { silent: true });
      if (added > 0) return Math.round(added);
    }
    const ts = sim.teams?.[team];
    if (ts) {
      ts.alloy = (ts.alloy || 0) + Math.round(amount);
      return Math.round(amount);
    }
    return 0;
  }

  _applyCacheReward(cache: CacheEntry, collector: UnitState): void {
    const sim = this.sim;
    const team = collector.team;
    const units = sim?.units || [];

    switch (cache.kind) {
      case 'alloy_pallet': {
        const amt =
          typeof cache.amount === 'number' && Number.isFinite(cache.amount)
            ? cache.amount
            : rngInt(this._rng(), 120, 260, this._fallbackRng);
        const gained = this._grantAlloy(team, amt);
        this._emitPopup(`+${gained || amt} ALLOY!`, cache.x, cache.z, team, '#f5c438');
        break;
      }
      case 'vitrix_canister': {
        const amt =
          typeof cache.amount === 'number' && Number.isFinite(cache.amount)
            ? cache.amount
            : rngInt(this._rng(), 400, 850, this._fallbackRng);
        const gained = this._grantCredits(team, amt, cache.x, cache.z);
        this._emitPopup(`+$${gained || amt} VTX!`, cache.x, cache.z, team, '#9eff38');
        break;
      }
      case 'nano_kit': {
        this._hasActiveOvershield = true;
        let buffed = 0;
        for (let i = 0; i < units.length; i++) {
          const u = units[i];
          if (!u || u.hp <= 0 || !sim.isAllyTeam?.(team, u.team)) continue;
          if (Math.hypot(u.x - cache.x, u.z - cache.z) <= 8.0 || u.id === collector.id) {
            u.hp = u.maxHp;
            u.overshield = Math.max((u.overshield as number) || 0, Math.round(u.maxHp * 0.35));
            u.overshieldTimer = 15.0;
            buffed++;
          }
        }
        this._emitPopup(
          buffed > 1 ? `NANO OVERSHIELD (${buffed})!` : 'NANO OVERSHIELD!',
          cache.x,
          cache.z,
          team,
          '#3ef7ff'
        );
        break;
      }
      case 'combat_chip': {
        for (let i = 0; i < units.length; i++) {
          const u = units[i];
          if (!u || u.hp <= 0 || !sim.isAllyTeam?.(team, u.team)) continue;
          if (Math.hypot(u.x - cache.x, u.z - cache.z) <= 8.0 || u.id === collector.id) {
            const curRank = u.vetRank || 0;
            const nextRank = Math.min(VETERANCY.length - 1, curRank + 1);
            u.xp = ((u.xp as number) || 0) + 100;
            u.kills = Math.max((u.kills || 0) + 2, VETERANCY[nextRank]?.kills || 0);
            if (nextRank > curRank) {
              u.vetRank = nextRank;
              if (typeof sim._recalcUnitStats === 'function') {
                sim._recalcUnitStats(u);
              } else {
                const rankCfg = VETERANCY[nextRank];
                if (rankCfg) {
                  const ratio = u.hp / Math.max(1, u.maxHp);
                  const baseHp = u.maxHp / (VETERANCY[curRank]?.hpMult || 1);
                  u.maxHp = Math.round(baseHp * rankCfg.hpMult);
                  u.hp = Math.round(u.maxHp * ratio);
                }
              }
            }
          }
        }
        this._emitPopup('COMBAT CHIP ★!', cache.x, cache.z, team, '#f5c438');
        break;
      }
      case 'recon_burst': {
        const tile = sim?.map?.worldToTile?.(cache.x, cache.z) || {
          tx: Math.floor(cache.x / TILE_SIZE),
          tz: Math.floor(cache.z / TILE_SIZE),
        };
        sim?.reconZones?.push({
          team,
          x: cache.x,
          z: cache.z,
          tx: tile.tx,
          tz: tile.tz,
          radiusTiles: 22,
          life: 15.0,
          maxLife: 15.0,
        });
        if (team === (sim?.localTeam ?? 0)) {
          sim?.fog?.revealCircle?.(tile.tx + 0.5, tile.tz + 0.5, 22);
        }
        sim?.pushEffect?.({
          type: 'recon_ring',
          x: cache.x,
          y: getGroundY(sim, cache.x, cache.z) + 0.5,
          z: cache.z,
          radius: 22 * TILE_SIZE,
          life: 1.4,
          maxLife: 1.4,
        });
        this._emitPopup('SAT-RECON BURST!', cache.x, cache.z, team, '#3ef7ff');
        break;
      }
      case 'droid_squad': {
        if (typeof sim?.spawnUnit === 'function') {
          const spawnScout = rngNext(this._rng(), this._fallbackRng) < 0.3;
          if (spawnScout) {
            sim.spawnUnit(team, 'scout', cache.x + 1.2, cache.z, collector.yaw || 0);
            this._emitPopup('+1 RECON RIG!', cache.x, cache.z, team, '#a8ff4a');
          } else {
            const count = rngInt(this._rng(), 2, 3, this._fallbackRng);
            for (let s = 0; s < count; s++) {
              const ang = (s / count) * Math.PI * 2;
              sim.spawnUnit(team, 'droid', cache.x + Math.cos(ang) * 1.4, cache.z + Math.sin(ang) * 1.4, 0);
            }
            this._emitPopup(`+${count} DROID SQUAD!`, cache.x, cache.z, team, '#a8ff4a');
          }
        }
        break;
      }
      default: {
        const amt = rngInt(this._rng(), 120, 220, this._fallbackRng);
        this._grantAlloy(team, amt);
        this._emitPopup(`+${amt} ALLOY!`, cache.x, cache.z, team, '#f5c438');
        break;
      }
    }

    this._emitAudio('cache_pickup', { x: cache.x, z: cache.z, team, kind: cache.kind });
    this._emitAudio('cache_recovered', { x: cache.x, z: cache.z, team, kind: cache.kind });
  }

  _detonateVoltaicDecoy(cache: CacheEntry): void {
    const sim = this.sim;
    const radius = 6.5;
    const damage = 115;
    cache.collected = true;

    sim?.pushEffect?.({
      type: 'explosion',
      blastProfile: 'crystal_vitrix',
      x: cache.x,
      y: cache.y + 0.6,
      z: cache.z,
      radius,
      big: true,
      shake: 0.55,
      life: 0.75,
      maxLife: 0.75,
    });
    sim?.createCrater?.(cache.x, cache.z, 3.2, 0.9);
    this._emitPopup('VOLTAIC BLAST!', cache.x, cache.z, Math.max(0, cache.triggeredByTeam ?? 0), '#ff4545');
    this._emitAudio('explosion', { x: cache.x, z: cache.z, radius, big: true });

    const units = sim?.units || [];
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (!u || u.hp <= 0 || u.flying) continue;
      const d = Math.hypot(u.x - cache.x, u.z - cache.z);
      if (d <= radius) {
        const falloff = 1.0 - 0.5 * (d / radius);
        sim.damageUnit?.(u, damage * falloff, null, { isCrystalBlast: true });
      }
    }
    if (sim?.crystalSim && sim?.map?.worldToTile) {
      const t = sim.map.worldToTile(cache.x, cache.z);
      detonateCrystal(t.tx, t.tz, 1.15, sim as unknown as CrystalSimLike);
    }
  }

  _crackVault(vault: VaultEntry, unit: UnitState): void {
    const sim = this.sim;
    const team = unit.team;
    vault.cracked = true;
    vault.crackedByTeam = team;
    this._netVer++;

    let granted = false;
    if (vault.rewardType === 'relic' && sim?.relics && sim.mutators?.relics !== false) {
      const relic = sim.relics.spawnRelicAt?.(vault.x, vault.z, { expose: true, source: 'vault' });
      if (relic) {
        this._grantAlloy(team, 220);
        this._emitPopup('VAULT CORE UNEARTHED!', vault.x, vault.z, team, '#ffd94a');
        granted = true;
      }
    } else if (vault.rewardType === 'tech') {
      const ts = sim?.teams?.[team];
      if (ts && ts.research) {
        const unresearched = RESEARCH_ORDER.filter((id) => RESEARCH[id] && !ts.research.has(id));
        if (unresearched.length > 0) {
          const pickIdx = rngInt(this._rng(), 0, unresearched.length - 1, this._fallbackRng);
          const techId = unresearched[pickIdx];
          ts.research.add(techId);
          sim._applyResearchBonus?.(team, techId);
          sim.recalculateEconomy?.();
          const techName = RESEARCH[techId]?.short || techId;
          this._emitPopup(`TECH UNLOCKED: ${techName}!`, vault.x, vault.z, team, '#c842ff');
          granted = true;
        }
      }
    }

    if (!granted) {
      const alloyAmt = rngInt(this._rng(), 380, 520, this._fallbackRng);
      const vtxAmt = rngInt(this._rng(), 1000, 1500, this._fallbackRng);
      this._grantAlloy(team, alloyAmt);
      this._grantCredits(team, vtxAmt, vault.x, vault.z);
      this._emitPopup(`JACKPOT! +$${vtxAmt} / +${alloyAmt} ALLOY`, vault.x, vault.z, team, '#ffd94a');
    }

    sim?.pushEffect?.({
      type: 'recon_ring',
      x: vault.x,
      y: vault.y + 0.5,
      z: vault.z,
      radius: 8.0,
      life: 0.9,
      maxLife: 0.9,
    });
    this._emitAudio('cache_recovered', { x: vault.x, z: vault.z, team, vaultId: vault.id });
    sim?.pushAlert?.('vault', 'Corporate Vault cracked!', vault.x, vault.z, team);
  }

  _updateNeutralEntities(dt: number): void {
    const sim = this.sim;
    const units = sim?.units || [];

    for (let i = 0; i < this.neutralEntities.length; i++) {
      const e = this.neutralEntities[i];
      if (!e || e.hp <= 0) continue;

      if ((e.hitFlash || 0) > 0) e.hitFlash = Math.max(0, (e.hitFlash || 0) - dt * 4.0);
      if ((e.cooldown || 0) > 0) e.cooldown = Math.max(0, (e.cooldown || 0) - dt);

      // Find nearest living unit of any player/AI team within range
      let target: UnitState | null = null;
      let bestDist = e.range || 0;
      let bestIdx = Infinity;
      if (sim?._unitGridBuiltTick === sim?.tick && sim?._unitGridCells) {
        const range = e.range || 0;
        const invCell = 1.0 / (sim._unitGridCellSize || 10);
        const dim = sim._unitGridDim || 29;
        const maxC = dim - 1;
        const minCx = clamp(Math.floor((e.x - range) * invCell), 0, maxC);
        const maxCx = clamp(Math.floor((e.x + range) * invCell), 0, maxC);
        const minCz = clamp(Math.floor((e.z - range) * invCell), 0, maxC);
        const maxCz = clamp(Math.floor((e.z + range) * invCell), 0, maxC);
        for (let cz = minCz; cz <= maxCz; cz++) {
          const rowOff = cz * dim;
          for (let cx = minCx; cx <= maxCx; cx++) {
            const cell = sim._unitGridCells[rowOff + cx];
            for (let ui = 0; ui < cell.length; ui++) {
              const u = cell[ui];
              if (!u || u.hp <= 0 || u.team < 0 || u.garrisonedIn) continue;
              if (u.flying && !e.canHitAir) continue;
              const d = Math.hypot(u.x - e.x, u.z - e.z);
              const idx = u._simIdx ?? ui;
              if (d < bestDist || (d === bestDist && idx < bestIdx)) {
                bestDist = d;
                bestIdx = idx;
                target = u;
              }
            }
          }
        }
      } else {
        for (let ui = 0; ui < units.length; ui++) {
          const u = units[ui];
          if (!u || u.hp <= 0 || u.team < 0 || u.garrisonedIn) continue;
          if (u.flying && !e.canHitAir) continue;
          const d = Math.hypot(u.x - e.x, u.z - e.z);
          if (d <= bestDist) {
            bestDist = d;
            target = u;
          }
        }
      }

      if (e.type === 'sentry_mech' && !target && (e.speed || 0) > 0) {
        // Patrol smoothly around anchor vault
        e.patrolPhase = ((e.patrolPhase || 0) + dt * 0.65) % (Math.PI * 2);
        const goalX = clamp((e.anchorX ?? e.x) + Math.cos(e.patrolPhase) * 4.2, TILE_SIZE, WORLD_SIZE - TILE_SIZE);
        const goalZ = clamp((e.anchorZ ?? e.z) + Math.sin(e.patrolPhase) * 4.2, TILE_SIZE, WORLD_SIZE - TILE_SIZE);
        const dx = goalX - e.x;
        const dz = goalZ - e.z;
        const d = Math.hypot(dx, dz);
        if (d > 0.1) {
          const step = Math.min(d, (e.speed || 0) * dt);
          e.x += (dx / d) * step;
          e.z += (dz / d) * step;
          e.y = getGroundY(sim, e.x, e.z);
          e.yaw = lerpAngle(e.yaw || 0, Math.atan2(dx, dz), clamp(dt * 5.0, 0, 1));
          e.turretYaw = e.yaw;
          this._netVer++;
        }
      }

      if (target) {
        const aimYaw = Math.atan2(target.x - e.x, target.z - e.z);
        const nextYaw = lerpAngle(e.turretYaw, aimYaw, clamp(dt * 7.5, 0, 1));
        if (nextYaw !== e.turretYaw) {
          e.turretYaw = nextYaw;
          this._netVer++;
        }
        if ((e.cooldown || 0) <= 0) {
          e.cooldown = e.fireCooldown || 1.0;
          sim?.pushEffect?.({
            type: 'muzzle',
            x: e.x,
            y: e.y + 1.0,
            z: e.z,
            yaw: e.turretYaw,
            life: 0.12,
            maxLife: 0.12,
          });
          sim?.beams?.push?.({
            x0: e.x,
            y0: e.y + 1.0,
            z0: e.z,
            x1: target.x,
            y1: (target.y || 0) + 0.6,
            z1: target.z,
            color: e.type === 'rogue_turret' ? '#ff6a33' : '#ffaa2b',
            life: 0.14,
            maxLife: 0.14,
          });
          sim?.damageUnit?.(target, e.damage || 0, e, { projectile: e.projectile });
        }
      }
    }
  }

  update(dt: number): void {
    if (!this.sim || dt <= 0) return;

    const sim = this.sim;
    const mode = this._getMode();
    const units = sim.units || [];

    // 1. Decay unit overshield buffs granted by Nano Kits
    if (this._hasActiveOvershield) {
      let anyActive = false;
      for (let i = 0; i < units.length; i++) {
        const u = units[i];
        if (!u || u.hp <= 0) continue;
        const osTimer = typeof u.overshieldTimer === 'number' ? u.overshieldTimer : 0;
        if (osTimer > 0) {
          u.overshieldTimer = Math.max(0, osTimer - dt);
          if ((u.overshieldTimer as number) <= 0) {
            u.overshield = 0;
          } else {
            anyActive = true;
          }
        }
      }
      this._hasActiveOvershield = anyActive;
    }

    // 2. Periodic Orbital Drop-Pods (~110s in Skirmish; ~48s along transit highways in Nomadic Protocol)
    if (mode !== 'off' && sim.gameMode !== 'siege_protocol') {
      const prevTimerR1 = Math.round((this.dropTimer || 0) * 10);
      this.dropTimer -= dt;
      if (this.dropTimer <= 0) {
        this.dropTimer = sim.gameMode === 'nomadic_mcv' ? NOMADIC_ORBITAL_POD_INTERVAL : ORBITAL_POD_INTERVAL;
        this.spawnOrbitalDropPod();
      }
      if (prevTimerR1 !== Math.round((this.dropTimer || 0) * 10)) {
        this._netVer++;
      }
    }

    const useGrid = sim._unitGridBuiltTick === sim.tick && Boolean(sim._unitGridCells);
    const invCell = useGrid ? 1.0 / (sim._unitGridCellSize || 10) : 0;
    const dim = useGrid ? sim._unitGridDim || 29 : 0;
    const maxC = dim - 1;

    // 3. Update caches & trigger pickups / decoy fuses
    const pickupR2 = CACHE_PICKUP_RADIUS * CACHE_PICKUP_RADIUS;
    for (let i = this.caches.length - 1; i >= 0; i--) {
      const c = this.caches[i];
      if (c.collected) {
        this.caches.splice(i, 1);
        this._netVer++;
        continue;
      }
      c.phase = (c.phase + dt * 2.0) % (Math.PI * 2);
      if (c.dropAnim > 0) {
        c.dropAnim = Math.max(0, c.dropAnim - dt * 1.5);
        this._netVer++;
      }
      if (typeof c.ttl === 'number' && c.ttl > 0) {
        c.ttl = Math.max(0, c.ttl - dt);
        this._netVer++;
        if (c.ttl <= 0) {
          this.caches.splice(i, 1);
          continue;
        }
      }

      if (c.armed) {
        c.fuseTimer -= dt;
        this._netVer++;
        if (c.fuseTimer <= 0) {
          this._detonateVoltaicDecoy(c);
          this.caches.splice(i, 1);
        }
        continue;
      }

      let triggerUnit: UnitState | null = null;
      if (useGrid && sim._unitGridCells) {
        const minCx = clamp(Math.floor((c.x - CACHE_PICKUP_RADIUS) * invCell), 0, maxC);
        const maxCx = clamp(Math.floor((c.x + CACHE_PICKUP_RADIUS) * invCell), 0, maxC);
        const minCz = clamp(Math.floor((c.z - CACHE_PICKUP_RADIUS) * invCell), 0, maxC);
        const maxCz = clamp(Math.floor((c.z + CACHE_PICKUP_RADIUS) * invCell), 0, maxC);
        let bestIdx = Infinity;
        for (let cz = minCz; cz <= maxCz; cz++) {
          const rowOff = cz * dim;
          for (let cx = minCx; cx <= maxCx; cx++) {
            const cell = sim._unitGridCells[rowOff + cx];
            for (let ui = 0; ui < cell.length; ui++) {
              const u = cell[ui];
              if (!u || u.hp <= 0 || u.garrisonedIn || u.team < 0) continue;
              const dx = u.x - c.x;
              const dz = u.z - c.z;
              if (dx * dx + dz * dz <= pickupR2) {
                const idx = u._simIdx ?? ui;
                if (idx < bestIdx) {
                  bestIdx = idx;
                  triggerUnit = u;
                }
              }
            }
          }
        }
      } else {
        for (let ui = 0; ui < units.length; ui++) {
          const u = units[ui];
          if (!u || u.hp <= 0 || u.garrisonedIn || u.team < 0) continue;
          if (Math.hypot(u.x - c.x, u.z - c.z) <= CACHE_PICKUP_RADIUS) {
            triggerUnit = u;
            break;
          }
        }
      }
      if (triggerUnit) {
        this._netVer++;
        if (c.kind === 'voltaic_decoy') {
          c.armed = true;
          c.fuseTimer = 1.5;
          c.triggeredByTeam = triggerUnit.team;
          this._emitPopup('⚠ VOLTAIC DECOY!', c.x, c.z, triggerUnit.team, '#ff4545');
          this._emitAudio('crate_alarm', { x: c.x, z: c.z, team: triggerUnit.team });
        } else {
          this._applyCacheReward(c, triggerUnit);
          c.collected = true;
          this.caches.splice(i, 1);
        }
      }
    }

    // 4. Update neutral team -2 vault guards & check vault cracking
    this._updateNeutralEntities(dt);

    for (let i = 0; i < this.vaults.length; i++) {
      const v = this.vaults[i];
      if (v.cracked) continue;
      if (!v.unlocked) {
        this._refreshVaultUnlockState(v.id);
      }
      if (!v.unlocked) continue;

      const vR = Math.max(v.radius || 0, VAULT_CRACK_RADIUS);
      const vR2 = vR * vR;
      let crackUnit: UnitState | null = null;
      if (useGrid && sim._unitGridCells) {
        const minCx = clamp(Math.floor((v.x - vR) * invCell), 0, maxC);
        const maxCx = clamp(Math.floor((v.x + vR) * invCell), 0, maxC);
        const minCz = clamp(Math.floor((v.z - vR) * invCell), 0, maxC);
        const maxCz = clamp(Math.floor((v.z + vR) * invCell), 0, maxC);
        let bestIdx = Infinity;
        for (let cz = minCz; cz <= maxCz; cz++) {
          const rowOff = cz * dim;
          for (let cx = minCx; cx <= maxCx; cx++) {
            const cell = sim._unitGridCells[rowOff + cx];
            for (let ui = 0; ui < cell.length; ui++) {
              const u = cell[ui];
              if (!u || u.hp <= 0 || u.garrisonedIn || u.team < 0) continue;
              const dx = u.x - v.x;
              const dz = u.z - v.z;
              if (dx * dx + dz * dz <= vR2) {
                const idx = u._simIdx ?? ui;
                if (idx < bestIdx) {
                  bestIdx = idx;
                  crackUnit = u;
                }
              }
            }
          }
        }
      } else {
        for (let ui = 0; ui < units.length; ui++) {
          const u = units[ui];
          if (!u || u.hp <= 0 || u.garrisonedIn || u.team < 0) continue;
          if (Math.hypot(u.x - v.x, u.z - v.z) <= vR) {
            crackUnit = u;
            break;
          }
        }
      }
      if (crackUnit) {
        this._crackVault(v, crackUnit);
      }
    }
  }

  serialize() {
    return {
      nextCacheId: this.nextCacheId,
      nextVaultId: this.nextVaultId,
      nextNeutralId: this.nextNeutralId,
      dropTimer: this.dropTimer,
      caches: this.caches.map((c) => ({ ...c })),
      vaults: this.vaults.map((v) => ({ ...v, guardIds: [...v.guardIds] })),
      neutralEntities: this.neutralEntities.map((e) => ({ ...e })),
    };
  }

  restore(
    data:
      | {
          nextCacheId?: number;
          nextVaultId?: number;
          nextNeutralId?: number;
          dropTimer?: number;
          caches?: CacheEntry[];
          vaults?: VaultEntry[];
          neutralEntities?: NeutralEntity[];
        }
      | null
      | undefined
  ): boolean {
    if (!data || typeof data !== 'object') return false;
    this.nextCacheId = typeof data.nextCacheId === 'number' && Number.isFinite(data.nextCacheId) ? data.nextCacheId : 1;
    this.nextVaultId = typeof data.nextVaultId === 'number' && Number.isFinite(data.nextVaultId) ? data.nextVaultId : 1;
    this.nextNeutralId =
      typeof data.nextNeutralId === 'number' && Number.isFinite(data.nextNeutralId) ? data.nextNeutralId : 1;
    this.dropTimer =
      typeof data.dropTimer === 'number' && Number.isFinite(data.dropTimer) ? data.dropTimer : ORBITAL_POD_INTERVAL;
    this.caches = Array.isArray(data.caches) ? data.caches.map((c) => ({ ...c })) : [];
    this.vaults = Array.isArray(data.vaults)
      ? data.vaults.map((v) => ({ ...v, guardIds: [...(v.guardIds || [])] }))
      : [];
    this.neutralEntities = Array.isArray(data.neutralEntities) ? data.neutralEntities.map((e) => ({ ...e })) : [];
    this._hasActiveOvershield = Boolean(
      this.sim?.units?.some((u) => u && u.hp > 0 && ((u.overshieldTimer as number) || 0) > 0)
    );
    this._netVer++;
    return true;
  }

  packNet() {
    const r1 = (n: number) => Math.round((n || 0) * 10) / 10;
    return {
      dropTimer: r1(this.dropTimer),
      caches: this.caches.map(
        (c) =>
          [
            c.id,
            c.kind,
            r1(c.x),
            r1(c.y),
            r1(c.z),
            c.isDropPod ? 1 : 0,
            c.armed ? 1 : 0,
            r1(c.fuseTimer),
            c.amount ?? null,
            r1(c.dropAnim),
            c.ttl != null ? r1(c.ttl) : null,
          ] as [number, string, number, number, number, number, number, number, number | null, number, number | null]
      ),
      vaults: this.vaults.map(
        (v) =>
          [v.id, r1(v.x), r1(v.y), r1(v.z), v.unlocked ? 1 : 0, v.cracked ? 1 : 0, v.crackedByTeam] as [
            number,
            number,
            number,
            number,
            number,
            number,
            number,
          ]
      ),
      neutralEntities: this.neutralEntities
        .filter((e) => e.hp > 0)
        .map(
          (e) =>
            [e.id, e.type, e.vaultId, r1(e.x), r1(e.y), r1(e.z), r1(e.turretYaw), Math.round(e.hp), e.maxHp] as [
              number,
              string,
              number,
              number,
              number,
              number,
              number,
              number,
              number,
            ]
        ),
    };
  }

  applyNet(
    data:
      | {
          dropTimer?: number;
          caches?: Array<
            [
              number,
              string,
              number,
              number,
              number,
              number,
              number,
              number,
              (number | null)?,
              number?,
              (number | null)?,
            ]
          >;
          vaults?: Array<[number, number, number, number, number, number, number]>;
          neutralEntities?: Array<[number, string, number, number, number, number, number, number, number]>;
        }
      | null
      | undefined
  ): boolean {
    if (!data || typeof data !== 'object') return false;
    if (typeof data.dropTimer === 'number' && Number.isFinite(data.dropTimer)) this.dropTimer = data.dropTimer;
    if (Array.isArray(data.caches)) {
      const prevCachesById = new Map(this.caches.map((c) => [c.id, c]));
      this.caches = data.caches.map((row) => {
        const prev = prevCachesById.get(row[0]);
        return {
          id: row[0],
          kind: row[1],
          x: row[2],
          y: row[3],
          z: row[4],
          isDropPod: Boolean(row[5]),
          armed: Boolean(row[6]),
          fuseTimer: row[7] || 0,
          collected: false,
          phase: prev?.phase ?? 0,
          amount: row[8] !== undefined ? row[8] : (prev?.amount ?? null),
          dropAnim: typeof row[9] === 'number' ? row[9] : (prev?.dropAnim ?? 0),
          ttl: row[10] !== undefined ? row[10] : (prev?.ttl ?? null),
        };
      });
    }
    if (Array.isArray(data.vaults)) {
      const byId = new Map(this.vaults.map((v) => [v.id, v]));
      this.vaults = data.vaults.map((row) => {
        const prev = byId.get(row[0]);
        return {
          ...(prev || { guardIds: [], radius: VAULT_CRACK_RADIUS }),
          id: row[0],
          x: row[1],
          y: row[2],
          z: row[3],
          unlocked: Boolean(row[4]),
          cracked: Boolean(row[5]),
          crackedByTeam: row[6],
        };
      });
    }
    if (Array.isArray(data.neutralEntities)) {
      const byId = new Map(this.neutralEntities.map((e) => [e.id, e]));
      const aliveIds = new Set<number>();
      for (let i = 0; i < data.neutralEntities.length; i++) {
        const row = data.neutralEntities[i];
        aliveIds.add(row[0]);
        const prev = byId.get(row[0]) || {
          id: row[0],
          type: row[1],
          vaultId: row[2],
          team: NEUTRAL_TEAM,
          kind: 'neutral',
          x: row[3],
          y: row[4],
          z: row[5],
          turretYaw: row[6],
          hp: row[7],
          maxHp: row[8],
        };
        prev.x = row[3];
        prev.y = row[4];
        prev.z = row[5];
        prev.turretYaw = row[6];
        prev.hp = row[7];
        prev.maxHp = row[8];
        byId.set(row[0], prev);
      }
      this.neutralEntities = Array.from(byId.values()).map((e) => {
        if (!aliveIds.has(e.id)) e.hp = 0;
        return e;
      });
    }
    this._netVer++;
    return true;
  }
}
