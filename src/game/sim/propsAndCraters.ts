/**
 * Destructible city props, crystal obstruction, terrain craters, rubble/wreckage buffers, and collateral AoE.
 */

import { TILE_SIZE, MAP_SIZE, WORLD_SIZE, clamp } from '../../engine/math.js';
import { BUILDINGS } from '../config.js';
import { BIOME, getSpawnZoneBounds } from '../mapGen.js';
import { deriveStablePropId } from '../map/constants.js';
import { CRYSTAL_NONE } from '../crystalSim.js';
import { WAVE4_CITY_PROP_STATS } from '../../assets/cityPropsWave4.js';
import { WAVE5_CITY_PROP_STATS } from '../../assets/cityPropsWave5.js';
import { WAVE6_CITY_PROP_STATS, WAVE6_PASSABLE_PROP_TYPES } from '../../assets/cityPropsWave6.js';
import { WAVE7_CITY_PROP_STATS, WAVE7_PASSABLE_PROP_TYPES } from '../../assets/cityPropsWave7.js';
import type { SimBuildingState, SimProp, SimUnitState, Simulation } from '../simulation.js';

export const MAX_RUBBLE_PILES = 300;
export const MAX_WRECKAGE = 320;
export const MAX_EFFECTS = 280;
export const CRUSHABLE_STREET_PROPS = new Set([
  'streetLamp',
  'cyberFence',
  'parkedCar',
  'signpost',
  'debrisPile',
  'neonSign',
  'holoBillboard',
]);

export const PROP_HASH_CELL = 8;

export function propBucketKey(cx: number, cz: number): number {
  return ((cx + 256) << 12) | (cz + 256);
}

export interface PropSpec {
  hp: number;
  radius: number;
  footprint: number;
  explosive: boolean;
  kind?: string;
  passable?: boolean;
}

export const PROP_SPECS: Record<string, PropSpec> = {
  // Massive compounds (2x2 footprint)
  megaplexBlock: { hp: 460, radius: 2.5, footprint: 2, explosive: false },
  skylineCitadel: { hp: 460, radius: 2.5, footprint: 2, explosive: false },
  urbanCanopyBlock: { hp: 460, radius: 2.5, footprint: 2, explosive: false },
  pyramidZiggurat: { hp: 460, radius: 2.5, footprint: 2, explosive: false },
  holoMall: { hp: 460, radius: 2.5, footprint: 2, explosive: false },
  skybridgeTwin: { hp: 460, radius: 2.5, footprint: 2, explosive: false },
  corpPyramid: { hp: 460, radius: 2.5, footprint: 2, explosive: false },

  // Tall towers (1x1 footprint)
  cyberSpire: { hp: 300, radius: 1.75, footprint: 1, explosive: false },
  hexArcology: { hp: 300, radius: 1.75, footprint: 1, explosive: false },
  dataMonolith: { hp: 300, radius: 1.75, footprint: 1, explosive: false },
  vertSignTower: { hp: 300, radius: 1.75, footprint: 1, explosive: false },
  arcologyBlock: { hp: 300, radius: 1.75, footprint: 1, explosive: false },
  megaTower: { hp: 300, radius: 1.75, footprint: 1, explosive: false },
  cantileverPlaza: { hp: 300, radius: 1.75, footprint: 1, explosive: false },
  commsRelayTower: { hp: 300, radius: 1.75, footprint: 1, explosive: false },
  neoPagoda: { hp: 300, radius: 1.75, footprint: 1, explosive: false },
  serverVault: { hp: 300, radius: 1.75, footprint: 1, explosive: false },

  // Medium structures (1x1 footprint)
  habBlock: { hp: 230, radius: 1.65, footprint: 1, explosive: false },
  neonShantyStack: { hp: 230, radius: 1.65, footprint: 1, explosive: false },
  domeConservatory: { hp: 230, radius: 1.65, footprint: 1, explosive: false },
  transitArcade: { hp: 230, radius: 1.65, footprint: 1, explosive: false },
  ruinedOverpass: { hp: 230, radius: 1.65, footprint: 1, explosive: false },
  ramenArcade: { hp: 230, radius: 1.65, footprint: 1, explosive: false },
  neonBillboardStack: { hp: 230, radius: 1.65, footprint: 1, explosive: false },
  monorailGantry: { hp: 230, radius: 1.65, footprint: 1, explosive: false },

  // Explosive industrial & vehicles
  refinerySiloBlock: { hp: 220, radius: 1.7, footprint: 1, explosive: true },
  industrialComplex: { hp: 220, radius: 1.7, footprint: 1, explosive: true },
  pipeBridge: { hp: 185, radius: 1.55, footprint: 1, explosive: true },
  cyberCrateCluster: { hp: 160, radius: 1.4, footprint: 1, explosive: true },
  parkedCar: { hp: 160, radius: 1.4, footprint: 1, explosive: true },

  // Street hardware
  holoBillboard: { hp: 85, radius: 0.9, footprint: 1, explosive: false },
  neonSign: { hp: 85, radius: 0.9, footprint: 1, explosive: false },
  cyberFence: { hp: 85, radius: 0.9, footprint: 1, explosive: false },
  streetLamp: { hp: 85, radius: 0.9, footprint: 1, explosive: false },
  ...WAVE4_CITY_PROP_STATS,
  ...WAVE5_CITY_PROP_STATS,
  ...WAVE6_CITY_PROP_STATS,
  ...WAVE7_CITY_PROP_STATS,
};

/** Expansion prop meshes placed directly into map.props (kept separate from PROP_SPECS so PROP_SPECS keys match lib.props). */
export const EXPANSION_PROP_SPECS: Record<string, PropSpec> = {
  // Each hulk part is about 5 by 4.5 world units at the kit's 1.25 scale: a 3x3 tile footprint (#66).
  crashed_hulk_bow: { hp: 460, radius: 2.2, footprint: 3, explosive: false },
  crashed_hulk_mid: { hp: 460, radius: 2.2, footprint: 3, explosive: false },
  crashed_hulk_stern: { hp: 460, radius: 2.2, footprint: 3, explosive: false },
};

export interface AttackerRef {
  team?: number;
  kind?: string;
}

export const propsAndCratersMethods = {
  _mergeTerrainDirtyBounds(this: Simulation, minTx: number, maxTx: number, minTz: number, maxTz: number): void {
    const dMinTx = clamp(Math.floor(minTx), 0, MAP_SIZE - 1);
    const dMaxTx = clamp(Math.ceil(maxTx), 0, MAP_SIZE - 1);
    const dMinTz = clamp(Math.floor(minTz), 0, MAP_SIZE - 1);
    const dMaxTz = clamp(Math.ceil(maxTz), 0, MAP_SIZE - 1);
    if (!this.terrainDirtyBounds) {
      this.terrainDirtyBounds = { minTx: dMinTx, maxTx: dMaxTx, minTz: dMinTz, maxTz: dMaxTz };
    } else {
      this.terrainDirtyBounds.minTx = Math.min(this.terrainDirtyBounds.minTx, dMinTx);
      this.terrainDirtyBounds.maxTx = Math.max(this.terrainDirtyBounds.maxTx, dMaxTx);
      this.terrainDirtyBounds.minTz = Math.min(this.terrainDirtyBounds.minTz, dMinTz);
      this.terrainDirtyBounds.maxTz = Math.max(this.terrainDirtyBounds.maxTz, dMaxTz);
    }
    this.terrainVersion++;
  },

  _pushRubble(this: Simulation, x: number, z: number, scale = 1.0, yaw: number | null = null): void {
    const tile = this.map.worldToTile(x, z);
    const rx = clamp(x, 2.0, WORLD_SIZE - 2.0);
    const rz = clamp(z, 2.0, WORLD_SIZE - 2.0);
    const item = {
      id: this._debrisSeq++,
      x: rx,
      y: this.map.getHeightAtWorld(rx, rz),
      z: rz,
      yaw: yaw !== null ? yaw : this.rng.range(0, Math.PI * 2),
      scale,
      kind: 'building',
      bornAt: this.time,
      smokeUntil: this.time + 26,
      tx: tile.tx,
      tz: tile.tz,
    };
    this.rubblePiles.push(item);
    if (this.rubblePiles.length > MAX_RUBBLE_PILES) {
      this.rubblePiles.shift();
    }
    this.rubbleVersion++;
    this._recordNetEvent({
      k: 'rubble',
      id: item.id,
      x: Math.round(item.x * 10) / 10,
      z: Math.round(item.z * 10) / 10,
      yaw: Math.round(item.yaw * 100) / 100,
      scale: Math.round(item.scale * 100) / 100,
      tx: item.tx,
      tz: item.tz,
    });
  },

  _pushWreckage(this: Simulation, x: number, z: number, scale = 1.0, colorStyle = 0, yaw: number | null = null): void {
    const wx = clamp(x, 2.0, WORLD_SIZE - 2.0);
    const wz = clamp(z, 2.0, WORLD_SIZE - 2.0);
    const item = {
      id: this._debrisSeq++,
      x: wx,
      y: this.map.getHeightAtWorld(wx, wz),
      z: wz,
      yaw: yaw !== null ? yaw : this.rng.range(0, Math.PI * 2),
      scale,
      colorStyle,
      bornAt: this.time,
      smokeUntil: this.time + 18,
    };
    this.wreckage.push(item);
    if (this.wreckage.length > MAX_WRECKAGE) {
      this.wreckage.shift();
    }
    this.wreckageVersion++;
    this._recordNetEvent({
      k: 'wreck',
      id: item.id,
      x: Math.round(item.x * 10) / 10,
      z: Math.round(item.z * 10) / 10,
      yaw: Math.round(item.yaw * 100) / 100,
      scale: Math.round(item.scale * 100) / 100,
      colorStyle: item.colorStyle,
    });
  },

  pickDestructibleProp(this: Simulation, wx: number, wz: number, maxDist = 2.6): SimProp | null {
    if (!Number.isFinite(wx) || !Number.isFinite(wz) || this.destructibleProps.length === 0) return null;
    const searchR = maxDist + 3.5;
    const minCx = Math.floor((wx - searchR) / PROP_HASH_CELL);
    const maxCx = Math.floor((wx + searchR) / PROP_HASH_CELL);
    const minCz = Math.floor((wz - searchR) / PROP_HASH_CELL);
    const maxCz = Math.floor((wz + searchR) / PROP_HASH_CELL);

    let best: SimProp | null = null;
    let bestScore = Infinity;
    for (let cz = minCz; cz <= maxCz; cz++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        const bucket = this._propHash.get(propBucketKey(cx, cz));
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i++) {
          const p = bucket[i];
          if (!p || p.state !== 'intact') continue;
          const d = Math.hypot(p.x - wx, p.z - wz);
          const effMax = maxDist + (p.radius || 0.8) * 0.35;
          if (d <= effMax && d < bestScore) {
            bestScore = d;
            best = p;
          }
        }
      }
    }
    return best;
  },

  issueAttackProp(this: Simulation, unitIds: number | number[], propId: number): boolean {
    const ids = Array.isArray(unitIds) ? unitIds : [unitIds];
    const prop = this._propById.get(propId);
    if (!prop || prop.state !== 'intact') return false;

    let assigned = false;
    for (let i = 0; i < ids.length; i++) {
      const cand = this.unitById.get(ids[i]);
      const u = cand && cand.hp > 0 ? cand : undefined;
      if (!u || !u.weapon) continue;
      u.waypoints = [];
      u.patrolPoints = [];
      u.engineerTargetId = null;
      u.attackTargetId = null;
      u.attackPropId = null;
      u.attackMove = false;
      u.attackPropId = prop.propId;
      u.state = 'ATTACK_PROP';
      u.path = this._computePathForUnit(u, prop.x, prop.z);
      u.stuckTimer = 0;
      assigned = true;
    }
    return assigned;
  },

  _initDestructibleProps(this: Simulation): void {
    this.destructibleProps.length = 0;
    this._collapsingProps.length = 0;
    this._propHash.clear();
    this._propById.clear();

    const props = this.map.props || [];
    const spawns = this.map.spawns || [];
    const spawnBounds = spawns.map((s) => getSpawnZoneBounds(s));
    const salvageNodes = this.map.salvageNodes || [];

    const isBlockedTileAllowed = (tx: number, tz: number): boolean => {
      if (!this.map.inBounds(tx, tz)) return false;
      const idx = tz * MAP_SIZE + tx;
      const biome = this.map.biomes[idx];
      if (biome === BIOME.ASPHALT || biome === BIOME.CONCRETE) return false;
      if (this.map.walkGrid[idx] !== 1) return false;
      for (let s = 0; s < spawnBounds.length; s++) {
        const b = spawnBounds[s];
        if (tx >= b.minX && tx <= b.maxX && tz >= b.minZ && tz <= b.maxZ) return false;
      }
      for (let s = 0; s < salvageNodes.length; s++) {
        const sn = salvageNodes[s];
        if (Math.abs(tx - sn.tx) <= 2 && Math.abs(tz - sn.tz) <= 2) return false;
      }
      return true;
    };

    const fallbackSlotCounts = new Map<string, number>();
    for (let i = 0; i < props.length; i++) {
      const p = props[i];
      if (!p) continue;
      const spec = PROP_SPECS[p.type] || EXPANSION_PROP_SPECS[p.type];
      if (!spec) continue;

      const isPassable = Boolean(
        spec.passable || WAVE6_PASSABLE_PROP_TYPES.has(p.type) || WAVE7_PASSABLE_PROP_TYPES.has(p.type)
      );
      const blockedTiles: number[] = [];
      if (!isPassable) {
        if (spec.footprint >= 2) {
          // An n x n footprint centred on the prop (n = 2 keeps the tile pair it always covered).
          const n = Math.round(spec.footprint);
          const tx0 = Math.floor(p.x / TILE_SIZE - n / 2 + 0.5);
          const tz0 = Math.floor(p.z / TILE_SIZE - n / 2 + 0.5);
          for (let dz = 0; dz < n; dz++) {
            for (let dx = 0; dx < n; dx++) {
              const cx = tx0 + dx;
              const cz = tz0 + dz;
              if (isBlockedTileAllowed(cx, cz)) {
                blockedTiles.push(cz * MAP_SIZE + cx);
              }
            }
          }
        } else {
          const tile = this.map.worldToTile(p.x, p.z);
          if (isBlockedTileAllowed(tile.tx, tile.tz)) {
            blockedTiles.push(tile.tz * MAP_SIZE + tile.tx);
          }
        }
      }

      const baseScale = Number.isFinite(p.scale) ? p.scale : 1.0;
      let propId = typeof p.id === 'number' && Number.isFinite(p.id) && p.id > 0 ? p.id : 0;
      if (!propId) {
        const tile = this.map.worldToTile(p.x, p.z);
        const tileIndex = tile.tz * MAP_SIZE + tile.tx;
        const stage = typeof p.stage === 'string' && p.stage ? p.stage : 'sim_prop';
        const slotKey = `${stage}:${tileIndex}`;
        const slot = fallbackSlotCounts.get(slotKey) ?? 0;
        fallbackSlotCounts.set(slotKey, slot + 1);
        propId = deriveStablePropId(stage, tileIndex, slot);
      }
      if (this._propById.has(propId)) {
        // Ids are unique by construction (stage, anchor tile, slot). Renumbering here would hide a
        // generator bug and point saved destroyedPropIds at the wrong prop, so fail loudly instead.
        throw new Error(
          `Duplicate prop id ${propId} (${p.type}, stage ${String(p.stage ?? 'sim_prop')}): map generator bug`
        );
      }
      p.id = propId;
      p.propId = propId;
      p.hp = spec.hp;
      p.maxHp = spec.hp;
      p.radius = spec.radius * clamp(baseScale, 0.75, 1.45);
      p.explosive = spec.explosive;
      p.passable = isPassable;
      p.blocksPath = !isPassable;
      p.state = 'intact';
      p.collapseProgress = 0;
      p.baseY = p.y;
      p.baseScale = baseScale;
      p.baseYaw = p.yaw;
      p.blockedTiles = blockedTiles;

      this.destructibleProps.push(p);
      this._propById.set(p.propId, p);

      const hx = Math.floor(p.x / PROP_HASH_CELL);
      const hz = Math.floor(p.z / PROP_HASH_CELL);
      const key = propBucketKey(hx, hz);
      let bucket = this._propHash.get(key);
      if (!bucket) {
        bucket = [];
        this._propHash.set(key, bucket);
      }
      bucket.push(p);
    }

    this.pathfinder.updatePropObstacles(this.destructibleProps);
    this._rebuildCrystalObstructGrid();
    this._scrubObstructedCrystals();
    this.propsVersion++;
  },

  _rebuildCrystalObstructGrid(this: Simulation): void {
    const N = MAP_SIZE * MAP_SIZE;
    if (!this.crystalObstructGrid || this.crystalObstructGrid.length !== N) {
      this.crystalObstructGrid = new Uint8Array(N);
    } else {
      this.crystalObstructGrid.fill(0);
    }
    const propGrid = this.pathfinder?.propGrid;
    if (propGrid) {
      for (let i = 0; i < N; i++) {
        if (propGrid[i]) this.crystalObstructGrid[i] = 1;
      }
    }
    const props = this.map?.props || [];
    for (let i = 0; i < props.length; i++) {
      const p = props[i];
      if (!p || p.state === 'collapsing' || p.state === 'destroyed') continue;
      if (p.type === 'skyDrone' || p.type === 'acidIslet') continue;
      const scale = Number.isFinite(p.baseScale) ? p.baseScale : Number.isFinite(p.scale) ? p.scale : 1.0;
      let visR = 0.85 * scale;
      if (p.propId) {
        visR = Math.max(1.25, (p.radius || 1.5) * 0.92);
      } else if (p.type === 'rockCrag') {
        visR = 1.55 * scale;
      } else if (p.type === 'treeCluster') {
        visR = 1.35 * scale;
      }
      const visR2 = visR * visR;
      const minTx = clamp(Math.floor((p.x - visR) / TILE_SIZE), 0, MAP_SIZE - 1);
      const maxTx = clamp(Math.floor((p.x + visR) / TILE_SIZE), 0, MAP_SIZE - 1);
      const minTz = clamp(Math.floor((p.z - visR) / TILE_SIZE), 0, MAP_SIZE - 1);
      const maxTz = clamp(Math.floor((p.z + visR) / TILE_SIZE), 0, MAP_SIZE - 1);
      for (let tz = minTz; tz <= maxTz; tz++) {
        const wz = (tz + 0.5) * TILE_SIZE;
        const dz = wz - p.z;
        const rowOff = tz * MAP_SIZE;
        for (let tx = minTx; tx <= maxTx; tx++) {
          const wx = (tx + 0.5) * TILE_SIZE;
          const dx = wx - p.x;
          if (dx * dx + dz * dz <= visR2) {
            this.crystalObstructGrid[rowOff + tx] = 1;
          }
        }
      }
    }
    this._crystalObstructDirty = false;
  },

  _ensureCrystalObstructGrid(this: Simulation): void {
    if (this._crystalObstructDirty) {
      this._rebuildCrystalObstructGrid();
    }
  },

  _scrubObstructedCrystals(this: Simulation): void {
    if (!this.crystalSim || !this.pathfinder) return;
    const cs = this.crystalSim;
    const propGrid = this.pathfinder.propGrid;
    const buildingGrid = this.pathfinder.buildingGrid;
    const obstructGrid = this.crystalObstructGrid;
    const biomes = this.map?.biomes;
    let changed = false;
    for (let i = 0; i < cs.amount.length; i++) {
      const b = biomes ? biomes[i] : 0;
      if (
        (obstructGrid && obstructGrid[i]) ||
        (propGrid && propGrid[i]) ||
        (buildingGrid && buildingGrid[i]) ||
        b === BIOME.CONCRETE ||
        b === BIOME.ASPHALT
      ) {
        if (cs.amount[i] > 0 || cs.roots[i] > 0) {
          cs.amount[i] = 0;
          cs.amountFrac[i] = 0;
          cs.variant[i] = CRYSTAL_NONE;
          cs.growthScale[i] = 0;
          cs.roots[i] = 0;
          cs.rootVariant[i] = 0;
          changed = true;
        }
      }
    }
    if (changed) cs.rebuildRenderData();
  },

  _isHarvestableCrystalTile(this: Simulation, tx: number, tz: number): boolean {
    if (!this.map.inBounds(tx, tz)) return false;
    const idx = tz * MAP_SIZE + tx;
    if (this.crystalSim.amount[idx] <= 0 || this.crystalSim.variant[idx] === CRYSTAL_NONE) return false;
    const biome = this.map.biomes[idx];
    if (biome === BIOME.CONCRETE || biome === BIOME.ASPHALT) return false;
    if (this.map.walkGrid[idx] !== 1) return false;
    if (this.pathfinder?.buildingGrid?.[idx]) return false;
    if (this.pathfinder?.propGrid?.[idx]) return false;
    this._ensureCrystalObstructGrid();
    if (this.crystalObstructGrid?.[idx]) return false;
    return true;
  },

  damageProp(this: Simulation, prop: SimProp, amount: number, attacker: AttackerRef | null = null): void {
    if (!prop || prop.state !== 'intact' || !Number.isFinite(amount) || amount <= 0) return;
    prop.hp -= amount;
    if (prop.hp > 0) {
      if (amount >= 18) {
        this.pushEffect({
          type: 'impact',
          blastProfile: 'debris_puff',
          x: prop.x,
          y: prop.y + 1.1 * (prop.baseScale || 1.0),
          z: prop.z,
          radius: Math.max(0.75, (prop.radius || 1.0) * 0.55),
          life: 0.32,
          maxLife: 0.32,
        });
      }
      return;
    }
    this._collapseProp(prop, attacker);
  },

  _damageNearbyProps(
    this: Simulation,
    wx: number,
    wz: number,
    radius: number,
    dmg: number,
    attacker: AttackerRef | null = null
  ): void {
    if (!Number.isFinite(wx) || !Number.isFinite(wz) || radius <= 0 || dmg <= 0) return;
    if (this.destructibleProps.length === 0) return;

    const searchR = radius + 3.5;
    const minCx = Math.floor((wx - searchR) / PROP_HASH_CELL);
    const maxCx = Math.floor((wx + searchR) / PROP_HASH_CELL);
    const minCz = Math.floor((wz - searchR) / PROP_HASH_CELL);
    const maxCz = Math.floor((wz + searchR) / PROP_HASH_CELL);

    for (let cz = minCz; cz <= maxCz; cz++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        const bucket = this._propHash.get(propBucketKey(cx, cz));
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i++) {
          const p = bucket[i];
          if (!p || p.state !== 'intact') continue;
          const d = Math.hypot(p.x - wx, p.z - wz);
          const effR = radius + (p.radius || 1.2);
          if (d <= effR) {
            const falloff = 1.0 - 0.45 * clamp(d / effR, 0, 1);
            this.damageProp(p, dmg * falloff, attacker);
          }
        }
      }
    }
  },

  _collapseProp(this: Simulation, prop: SimProp, attacker: AttackerRef | null = null): void {
    if (!prop || prop.state !== 'intact') return;
    prop.state = 'collapsing';
    prop.hp = 0;
    prop.collapseProgress = 0;
    this._collapsingProps.push(prop);
    this._crystalObstructDirty = true;
    this.propsVersion++;
    this._recordNetEvent({ k: 'prop', propId: prop.propId });

    const scale = prop.baseScale || 1.0;
    const rad = prop.radius || 1.5;
    const isTinyProp = CRUSHABLE_STREET_PROPS.has(prop.type);

    this.pushAudioEvent('explosion', { x: prop.x, z: prop.z, radius: rad * 2.2, big: !isTinyProp });
    if (prop.explosive) {
      this._emitAudioEvent({
        kind: 'explosion',
        blastKind: 'fuel_thermobaric',
        size: isTinyProp ? 'small' : 'large',
        faction: this._getTeamFactionId(attacker?.team ?? this.localTeam ?? 0),
        wx: prop.x,
        wz: prop.z,
      });
    } else if (!isTinyProp) {
      this._emitAudioEvent({
        kind: 'building_collapse',
        faction: this._getTeamFactionId(attacker?.team ?? this.localTeam ?? 0),
        wx: prop.x,
        wz: prop.z,
      });
    }
    this._alertCivilians(prop.x, prop.z, 20);

    if (prop.explosive) {
      this.pushEffect({
        type: 'explosion',
        blastProfile: 'fuel_thermobaric',
        toxic: false,
        x: prop.x,
        y: prop.y + 1.2,
        z: prop.z,
        radius: 4.5,
        big: true,
        shake: 0.85,
        life: 0.95,
        maxLife: 0.95,
      });
      this.lights.push({
        x: prop.x,
        y: prop.y + 2.6,
        z: prop.z,
        r: 1.0,
        g: 0.48,
        b: 0.14,
        intensity: 4.2,
        radius: 14.0,
        life: 0.22,
        maxLife: 0.22,
      });
      this.createCrater(prop.x, prop.z, clamp(rad * 1.85, 2.8, 3.8), isTinyProp ? 0.72 : 1.42);
      this._pushRubble(prop.x, prop.z, isTinyProp ? 0.56 : clamp(rad * 0.56, 0.82, 1.32), prop.baseYaw);
      this._applyCollateralAoE(prop.x, prop.z, 5.0, 55, attacker);
      if (this._collapseDepth < 10) {
        this._collapseDepth++;
        try {
          this._damageNearbyProps(prop.x, prop.z, 5.2, 85, attacker);
        } finally {
          this._collapseDepth--;
        }
      }
    } else {
      this.pushEffect({
        type: 'building_collapse',
        blastProfile: 'building_collapse',
        toxic: false,
        x: prop.x,
        y: prop.y + 0.4,
        z: prop.z,
        radius: rad * 2.2,
        height: 5.0 * scale,
        big: !isTinyProp,
        shake: isTinyProp ? 0.24 : 0.72,
        life: 1.5,
        maxLife: 1.5,
      });
      const craterR = isTinyProp ? 1.5 : clamp(rad * 1.55, 2.8, 3.8);
      const craterD = isTinyProp ? 0.42 : clamp(1.15 + (rad - 1.4) * 0.24, 1.15, 1.52);
      this.createCrater(prop.x, prop.z, craterR, craterD);
      this._pushRubble(prop.x, prop.z, isTinyProp ? 0.48 : clamp(rad * 0.55, 0.78, 1.35), prop.baseYaw);
      this._applyCollateralAoE(prop.x, prop.z, rad + 1.8, 34, attacker);
    }
  },

  _updateCollapsingProps(this: Simulation, dt: number): void {
    if (this._collapsingProps.length === 0) return;
    let dirty = false;
    for (let i = this._collapsingProps.length - 1; i >= 0; i--) {
      const prop = this._collapsingProps[i];
      if (!prop || prop.state !== 'collapsing') {
        this._collapsingProps.splice(i, 1);
        continue;
      }
      prop.collapseProgress = Math.min(1.0, prop.collapseProgress + dt / 1.35);
      const p = prop.collapseProgress;
      const scale = prop.baseScale || 1.0;
      prop.y = prop.baseY - p * p * (6.2 * scale);
      prop.yaw =
        (prop.baseYaw ?? prop.yaw) + Math.sin(p * Math.PI * 14.0 + (prop.propId || 0)) * 0.045 * (1.0 - p * 0.4);
      dirty = true;

      if (p >= 0.6 && prop.blocksPath) {
        prop.blocksPath = false;
        this.pathfinder.clearPropTiles(prop.blockedTiles);
        this._unlockDemolishedTiles(prop.blockedTiles);
      }

      if (p >= 1.0) {
        prop.state = 'destroyed';
        prop.scale = 0.0;
        prop.blocksPath = false;
        this.pathfinder.clearPropTiles(prop.blockedTiles);
        this._unlockDemolishedTiles(prop.blockedTiles);
        this._collapsingProps.splice(i, 1);
      }
    }
    if (dirty) {
      this.propsVersion++;
    }
  },

  createCrater(this: Simulation, wx: number, wz: number, radius = 3.0, depth = 0.5): void {
    if (!Number.isFinite(wx) || !Number.isFinite(wz) || radius <= 0 || depth <= 0) return;
    if (!this.map.craterDepth) {
      this.map.craterDepth = new Float32Array(MAP_SIZE * MAP_SIZE);
    }

    const outerR = radius * 1.18;
    const minTx = clamp(Math.floor((wx - outerR) / TILE_SIZE), 0, MAP_SIZE - 1);
    const maxTx = clamp(Math.ceil((wx + outerR) / TILE_SIZE), 0, MAP_SIZE - 1);
    const minTz = clamp(Math.floor((wz - outerR) / TILE_SIZE), 0, MAP_SIZE - 1);
    const maxTz = clamp(Math.ceil((wz + outerR) / TILE_SIZE), 0, MAP_SIZE - 1);

    if (typeof this.map.sculptCrater === 'function') {
      const bounds = this.map.sculptCrater(wx, wz, radius, depth);
      if (bounds) {
        this._mergeTerrainDirtyBounds(
          (bounds.minTx ?? minTx) - 1,
          (bounds.maxTx ?? maxTx) + 1,
          (bounds.minTz ?? minTz) - 1,
          (bounds.maxTz ?? maxTz) + 1
        );
      } else {
        this._mergeTerrainDirtyBounds(minTx - 1, maxTx + 1, minTz - 1, maxTz + 1);
      }
    } else {
      const stride = MAP_SIZE + 1;
      const innerR = radius * 0.82;
      const lipSpan = Math.max(0.001, outerR - innerR);

      const minGx = clamp(Math.floor((wx - outerR) / TILE_SIZE), 1, MAP_SIZE - 1);
      const maxGx = clamp(Math.ceil((wx + outerR) / TILE_SIZE), 1, MAP_SIZE - 1);
      const minGz = clamp(Math.floor((wz - outerR) / TILE_SIZE), 1, MAP_SIZE - 1);
      const maxGz = clamp(Math.ceil((wz + outerR) / TILE_SIZE), 1, MAP_SIZE - 1);

      for (let gz = minGz; gz <= maxGz; gz++) {
        const cz = gz * TILE_SIZE;
        for (let gx = minGx; gx <= maxGx; gx++) {
          const cx = gx * TILE_SIZE;
          const dist = Math.hypot(cx - wx, cz - wz);
          if (dist >= outerR) continue;

          const tIdx = Math.min(gz, MAP_SIZE - 1) * MAP_SIZE + Math.min(gx, MAP_SIZE - 1);
          const biome = this.map.biomes[tIdx];
          const matScale = biome === BIOME.CONCRETE ? 0.5 : 1.0;
          const cIdx = gz * stride + gx;

          if (dist <= innerR) {
            const t = dist / Math.max(0.001, innerR);
            const bowl = 0.5 * (1.0 + Math.cos(t * Math.PI));
            const delta = -depth * matScale * bowl;
            this.map.cornerHeights[cIdx] = Math.max(-2.0, this.map.cornerHeights[cIdx] + delta);
          } else {
            const lt = (dist - innerR) / lipSpan;
            const lip = Math.sin(lt * Math.PI) * clamp(depth * 0.28, 0.08, 0.44) * matScale;
            this.map.cornerHeights[cIdx] = Math.max(-2.0, this.map.cornerHeights[cIdx] + lip);
          }
        }
      }

      for (let tz = minTz; tz <= maxTz; tz++) {
        const tzW = (tz + 0.5) * TILE_SIZE;
        for (let tx = minTx; tx <= maxTx; tx++) {
          const txW = (tx + 0.5) * TILE_SIZE;
          const idx = tz * MAP_SIZE + tx;
          const d = Math.hypot(txW - wx, tzW - wz);
          if (d < radius) {
            const matScale = this.map.biomes[idx] === BIOME.CONCRETE ? 0.55 : 1.0;
            const norm = 1.0 - d / radius;
            const cd = clamp(norm * Math.min(1.0, depth / 0.65) * matScale, 0, 1);
            if (cd > this.map.craterDepth[idx]) {
              this.map.craterDepth[idx] = cd;
            }
          }
          const h00 = this.map.cornerHeights[tz * stride + tx];
          const h10 = this.map.cornerHeights[tz * stride + tx + 1];
          const h01 = this.map.cornerHeights[(tz + 1) * stride + tx];
          const h11 = this.map.cornerHeights[(tz + 1) * stride + tx + 1];
          this.map.heights[idx] = (h00 + h10 + h01 + h11) * 0.25;
        }
      }

      this._mergeTerrainDirtyBounds(minTx - 1, maxTx + 1, minTz - 1, maxTz + 1);
    }

    this.pathfinder?.invalidateReachabilityCache?.();
    this.craters.push({ x: wx, z: wz, radius, depth, time: this.time });
    if (this.crystalSim) {
      this.crystalSim.invalidateWorldHeights?.(minTx - 1, maxTx + 1, minTz - 1, maxTz + 1);
      this.crystalSim._dirty = true;
    }
    if (this.craters.length > 120) {
      this.craters.shift();
    }
    if (!this._craterHistory) this._craterHistory = [];
    this._craterHistory.push({ wx, wz, radius, depth });
    if (this._craterHistory.length > 240) {
      this._craterHistory.shift();
    }
    this._recordNetEvent({
      k: 'crater',
      wx: Math.round(wx * 10) / 10,
      wz: Math.round(wz * 10) / 10,
      radius: Math.round(radius * 10) / 10,
      depth: Math.round(depth * 100) / 100,
    });
    if (this._simInitialized && depth >= 0.45) {
      this._emitAudioEvent({
        kind: 'crater_impact',
        size: radius >= 3.5 ? 'large' : 'small',
        wx,
        wz,
      });
    }
  },

  _getBlastProfile(this: Simulation, entity: SimUnitState | SimBuildingState | null | undefined): string {
    if (!entity) return 'heavy_armor';
    if (entity.kind === 'building') {
      const def = BUILDINGS[entity.type];
      if (
        def?.volatileOnDeath ||
        entity.type === 'refinery' ||
        entity.type === 'silo' ||
        entity.type === 'superweapon' ||
        entity.type === 'tech'
      ) {
        return 'crystal_vitrix';
      }
      if (entity.type === 'emptower' || entity.type === 'obelisk' || entity.type === 'radar') {
        return 'emp_plasma';
      }
      if (entity.type === 'power' || entity.type === 'factory' || entity.type === 'extractor') {
        return 'fuel_thermobaric';
      }
      return 'heavy_armor';
    }
    if (entity.flying || entity.type === 'gunship') return 'air_crash';
    if (entity.category === 'droid') return 'cyber_droid';
    if (entity.type === 'flamer') return 'fuel_thermobaric';
    if (entity.type === 'empwalker' || entity.type === 'emp_walker' || entity.type === 'railgun') return 'emp_plasma';
    if (entity.type === 'harvester') return 'crystal_vitrix';
    return 'heavy_armor';
  },

  _applyCollateralAoE(
    this: Simulation,
    wx: number,
    wz: number,
    radius: number,
    damage: number,
    attacker: AttackerRef | null = null,
    excludeId: number | string | null = null,
    empDuration = 0,
    enemiesOnly = false
  ): void {
    if (radius <= 0 || this._collateralDepth >= 4) return;
    const attackerTeam = attacker?.team;
    this._collateralDepth++;
    try {
      const matchedUnits = this._acquireAoeUnitsBuf();
      try {
        this._querySpatialUnits(wx, wz, radius + 2.5, empDuration > 0, matchedUnits);
        for (let i = 0; i < matchedUnits.length; i++) {
          const u = matchedUnits[i];
          if (!u || u.hp <= 0 || u.id === excludeId) continue;
          if (enemiesOnly && attackerTeam !== undefined && !this.isEnemyTeam(attackerTeam, u.team)) continue;
          if (u.flying && empDuration <= 0) continue;
          const effR = radius + (u.radius || 0.5);
          const dx = u.x - wx;
          const dz = u.z - wz;
          if (dx * dx + dz * dz <= effR * effR) {
            const d = Math.hypot(dx, dz);
            const falloff = 1.0 - 0.5 * clamp(d / effR, 0, 1);
            if (empDuration > 0) {
              u.empTimer = Math.max(u.empTimer || 0, empDuration);
            }
            if (damage > 0) {
              this.damageUnit(u, damage * falloff, attacker);
            }
          }
        }
      } finally {
        this._releaseAoeUnitsBuf(matchedUnits);
      }

      const matchedBuildings = this._acquireAoeBuildingsBuf();
      try {
        this._querySpatialBuildings(wx, wz, radius + 5.0, matchedBuildings);
        for (let i = 0; i < matchedBuildings.length; i++) {
          const b = matchedBuildings[i];
          if (!b || b.hp <= 0 || b.id === excludeId) continue;
          if (enemiesOnly && attackerTeam !== undefined && !this.isEnemyTeam(attackerTeam, b.team)) continue;
          const effR = radius + Math.max(b.w, b.h) * 0.8;
          const dx = b.x - wx;
          const dz = b.z - wz;
          if (dx * dx + dz * dz <= effR * effR) {
            const d = Math.hypot(dx, dz);
            const falloff = 1.0 - 0.5 * clamp(d / effR, 0, 1);
            if (empDuration > 0) {
              b.empTimer = Math.max(b.empTimer || 0, empDuration * 0.8);
            }
            if (damage > 0) {
              this.damageBuilding(b, damage * 0.75 * falloff, attacker);
            }
          }
        }
      } finally {
        this._releaseAoeBuildingsBuf(matchedBuildings);
      }
      this._damageGroundTrafficInRadius(wx, wz, radius + 0.8, damage);
    } finally {
      this._collateralDepth--;
    }
  },
};
