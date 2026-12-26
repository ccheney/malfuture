/**
 * Build influence fields, exit aprons, wall tiers/connections, crystal clearing, and building placement validation.
 */

import { publishPropChange } from './propChanges.js';
import { groundMoveCode, movementHeight } from './movementHeight.js';
import { popupText } from '../simTextKeys.js';
import { TILE_SIZE, MAP_SIZE, WORLD_SIZE, clamp } from '../../engine/math.js';
import * as CONFIG from '../config.js';
import {
  BUILD_RADIUS_TILES,
  BUILDINGS,
  URBAN_BUILDING_SALVAGE_ALLOY,
  URBAN_CLEAR_SALVAGE_CAP,
  isAllowedForFaction,
  resolveBuildingDef,
} from '../config.js';
import { initPersonalAegisShield, type FactionMechanicsSimLike } from './factionMechanics.js';
import { BIOME } from '../mapGen.js';
import { CRYSTAL_NONE } from '../crystalSim.js';
import type { PlacementFailureReason, WeaponDef } from '../types.js';
import type { InfluenceSource, SimBuildingState, SimUnitState, Simulation } from '../simulation.js';
import { PROP_HASH_CELL, isUrbanBuildingProp } from './propsAndCraters.js';
import { publishInfluenceField } from './textureChanges.js';
import {
  forEachFootprintTile,
  forEachIntactPropInCellRange,
  forEachSpatialUnitInBox,
  getFootprintBlocker,
} from './simHelpers.js';
import {
  getCampaignBuildingFailureReason,
  getCampaignChapterRosterForTeam,
  getCampaignPlacementFailureReason,
  type CampaignRosterSimLike,
} from '../campaign/chapterRoster.js';

export interface PlaceBuildingOptions {
  free?: boolean;
  instant?: boolean;
  ignoreInfluence?: boolean;
  buildDuration?: number;
  yardTier?: number;
}

const wallTurretRangeBonus = (tier: number): number => (tier >= 3 ? 3.0 : tier === 2 ? 1.5 : 0);

export const placementMethods = {
  _unlockDemolishedTiles(this: Simulation, tiles?: number[]): void {
    if (!Array.isArray(tiles) || tiles.length === 0) return;
    const salvageNodes = this.map.salvageNodes || [];
    for (let i = 0; i < tiles.length; i++) {
      const idx = tiles[i];
      if (idx < 0 || idx >= MAP_SIZE * MAP_SIZE) continue;
      if (this.map.walkGrid[idx] !== 1) continue;
      const biome = this.map.biomes[idx];
      if (biome === BIOME.SEEP || biome === BIOME.CLIFF) continue;
      const tx = idx % MAP_SIZE;
      const tz = (idx - tx) / MAP_SIZE;
      let onSalvagePad = false;
      for (let s = 0; s < salvageNodes.length; s++) {
        const sn = salvageNodes[s];
        if (Math.abs(tx - sn.tx) <= 2 && Math.abs(tz - sn.tz) <= 2) {
          onSalvagePad = true;
          break;
        }
      }
      if (!onSalvagePad) {
        this.map.buildGrid[idx] = 1;
      }
    }
  },

  _getBuildingInfluenceRadius(this: Simulation, type: string, factionId?: string): number {
    const def = resolveBuildingDef(type, factionId);
    return def?.influenceRadius || CONFIG.BUILD_RADIUS_TILES || BUILD_RADIUS_TILES;
  },

  _getSalvageInfluenceRadius(this: Simulation): number {
    return CONFIG.SALVAGE_INFLUENCE_RADIUS || 10;
  },

  getInfluenceSources(this: Simulation, team: number): InfluenceSource[] {
    if (team < 0 || !Number.isFinite(team)) return [];
    if (!this._infSourcesCache) this._infSourcesCache = new Array(8);
    const infVer = this._influenceVersion || 0;
    let salvageHash = 0;
    for (let i = 0; i < this.salvageNodes.length; i++) {
      salvageHash = (salvageHash * 17 + (this.salvageNodes[i]?.owner ?? -1) + 2) | 0;
    }
    const cached = this._infSourcesCache[team];
    if (cached && cached.tick === this.tick && cached.infVer === infVer && cached.salvageHash === salvageHash) {
      return cached.sources;
    }
    const sources: InfluenceSource[] = [];
    const hasStrategyPylons = typeof this.strategy?.getExtraInfluenceSources === 'function';
    for (let i = 0; i < this.buildings.length; i++) {
      const b = this.buildings[i];
      if (!b || b.hp <= 0 || b.team !== team || (b.buildProgress ?? 1.0) < 1.0) continue;
      if (b.type === 'relay_pylon') {
        if (hasStrategyPylons) continue;
        if (b.poweredOff || (b.empTimer || 0) > 1.5) continue;
      }
      const rTiles = this._getBuildingInfluenceRadius(b.type, this.teams[team]?.faction);
      sources.push({
        x: b.x,
        z: b.z,
        tx: b.tx + b.w * 0.5,
        tz: b.tz + b.h * 0.5,
        radiusTiles: rTiles,
        radiusWorld: rTiles * TILE_SIZE,
      });
    }
    const salvageR = this._getSalvageInfluenceRadius();
    for (let i = 0; i < this.salvageNodes.length; i++) {
      const sn = this.salvageNodes[i];
      if (!sn || sn.owner !== team) continue;
      sources.push({
        x: sn.x,
        z: sn.z,
        tx: sn.tx + 0.5,
        tz: sn.tz + 0.5,
        radiusTiles: salvageR,
        radiusWorld: salvageR * TILE_SIZE,
      });
    }
    const extraInf = this.strategy?.getExtraInfluenceSources?.(team);
    if (Array.isArray(extraInf) && extraInf.length > 0) {
      for (let i = 0; i < extraInf.length; i++) {
        sources.push(extraInf[i]);
      }
    }
    this._infSourcesCache[team] = { tick: this.tick, infVer, salvageHash, sources };
    return sources;
  },

  isInBuildInfluence(this: Simulation, team: number, tx: number, tz: number, w = 1, h = 1): boolean {
    const sources = this.getInfluenceSources(team);
    if (sources.length === 0) return true;
    const cx = tx + w * 0.5;
    const cz = tz + h * 0.5;
    for (let i = 0; i < sources.length; i++) {
      const s = sources[i];
      const dx = cx - s.tx;
      const dz = cz - s.tz;
      if (dx * dx + dz * dz <= s.radiusTiles * s.radiusTiles) {
        return true;
      }
    }
    return false;
  },

  _recomputeInfluenceField(this: Simulation): void {
    this._rebuildInfluenceField();
  },

  _rebuildInfluenceField(this: Simulation): void {
    const field = this.influenceField;
    const sources = this.getInfluenceSources(this.localTeam ?? 0);
    field.fill(0);
    const sCount = sources.length;
    for (let s = 0; s < sCount; s++) {
      const src = sources[s];
      const r = src.radiusTiles;
      const outerR = r + 2;
      const outerR2 = outerR * outerR;
      const innerR = r - 2;
      const innerR2 = innerR >= 0 ? innerR * innerR : -1;
      const minTx = clamp(Math.floor(src.tx - outerR - 0.5), 0, MAP_SIZE - 1);
      const maxTx = clamp(Math.ceil(src.tx + outerR - 0.5), 0, MAP_SIZE - 1);
      const minTz = clamp(Math.floor(src.tz - outerR - 0.5), 0, MAP_SIZE - 1);
      const maxTz = clamp(Math.ceil(src.tz + outerR - 0.5), 0, MAP_SIZE - 1);
      for (let tz = minTz; tz <= maxTz; tz++) {
        const dz = tz + 0.5 - src.tz;
        const dz2 = dz * dz;
        const rowOff = tz * MAP_SIZE;
        for (let tx = minTx; tx <= maxTx; tx++) {
          const dx = tx + 0.5 - src.tx;
          const d2 = dx * dx + dz2;
          if (d2 >= outerR2) continue;
          const idx = rowOff + tx;
          if (field[idx] === 255) continue;
          if (d2 <= innerR2) {
            field[idx] = 255;
          } else {
            // Smooth linear ramp over +/- 2.0 tiles: 0 outside, 128 exact border, 255 deep inside
            const sd = Math.sqrt(d2) - r;
            const val = Math.round(clamp(0.5 - sd * 0.25, 0, 1) * 255);
            if (val > field[idx]) field[idx] = val;
          }
        }
      }
    }
    publishInfluenceField(this);
  },

  getWallTier(this: Simulation, team: number): number {
    const ts = this.teams[team];
    if (ts?.research?.has('upg_wall_t3')) return 3;
    if (ts?.research?.has('upg_wall_t2')) return 2;
    return 1;
  },

  _applyWallTierStats(this: Simulation, b: SimBuildingState, tier: number): void {
    if (!b) return;
    const def = resolveBuildingDef(b.type, this.teams[b.team]?.faction);
    if (!def || !def.isWall) return;
    const faction = this.getFaction(b.team);
    const bldgHpMult = faction.buildingHpMult ?? faction.hpMult ?? 1.0;
    const tierHpMult = tier >= 3 ? 2.6 : tier === 2 ? 1.75 : 1.0;
    const oldMax = b.maxHp || Math.round(def.hp * bldgHpMult);
    const newMax = Math.round(def.hp * bldgHpMult * tierHpMult);
    b.wallTier = tier;
    if (newMax > oldMax) {
      b.hp = Math.min(newMax, (b.hp || oldMax) + (newMax - oldMax));
    } else if ((b.hp || 0) > newMax) {
      b.hp = newMax;
    }
    b.maxHp = newMax;

    if (b.type === 'wallturret' && def.weapon && b.weapon) {
      const tierDmgMult = tier >= 3 ? 1.25 : tier === 2 ? 1.15 : 1.0;
      b.weapon.damage = Math.round(def.weapon.damage * tierDmgMult);
      b.weapon.range = def.weapon.range + wallTurretRangeBonus(tier);
    }
  },

  /** The weapon a building of this type would have if the team placed it now. */
  getNewBuildingWeapon(this: Simulation, team: number, type: string): WeaponDef | null {
    const weapon = resolveBuildingDef(type, this.teams[team]?.faction)?.weapon;
    if (!weapon || type !== 'wallturret') return weapon ?? null;
    return { ...weapon, range: weapon.range + wallTurretRangeBonus(this.getWallTier(team)) };
  },

  _updateWallConnections(this: Simulation): void {
    const wallMap = new Map<string, SimBuildingState>();
    for (let i = 0; i < this.buildings.length; i++) {
      const b = this.buildings[i];
      if (!b || b.hp <= 0) continue;
      if (!BUILDINGS[b.type]?.isWall) continue;
      wallMap.set(`${b.team}:${b.tx},${b.tz}`, b);
    }
    for (const b of wallMap.values()) {
      let mask = 0;
      if (wallMap.has(`${b.team}:${b.tx},${b.tz - 1}`)) mask |= 1; // North (-Z)
      if (wallMap.has(`${b.team}:${b.tx + 1},${b.tz}`)) mask |= 2; // East (+X)
      if (wallMap.has(`${b.team}:${b.tx},${b.tz + 1}`)) mask |= 4; // South (+Z)
      if (wallMap.has(`${b.team}:${b.tx - 1},${b.tz}`)) mask |= 8; // West (-X)
      b.wallMask = mask;
    }
  },

  isInWallInfluence(this: Simulation, team: number, tx: number, tz: number, w = 1, h = 1): boolean {
    if (this.isInBuildInfluence(team, tx, tz, w, h)) return true;
    const cx = tx + w * 0.5;
    const cz = tz + h * 0.5;
    for (let i = 0; i < this.buildings.length; i++) {
      const b = this.buildings[i];
      if (!b || b.hp <= 0 || b.team !== team || (b.buildProgress ?? 1.0) < 1.0) continue;
      if (Math.hypot(cx - (b.tx + b.w * 0.5), cz - (b.tz + b.h * 0.5)) <= 28) {
        return true;
      }
    }
    return false;
  },

  getWallReplacementTarget(
    this: Simulation,
    team: number,
    type: string,
    tx: number,
    tz: number
  ): SimBuildingState | null {
    if (type !== 'wallturret' && type !== 'wallgate') return null;
    if (tx < 0 || tz < 0 || tx >= MAP_SIZE || tz >= MAP_SIZE) return null;
    if (this.pathfinder?.buildingGrid && this.pathfinder.buildingGrid[tz * MAP_SIZE + tx] === 0) return null;
    for (let i = 0; i < this.buildings.length; i++) {
      const b = this.buildings[i];
      if (b && b.hp > 0 && b.team === team && b.type === 'wall' && b.tx === tx && b.tz === tz) {
        return b;
      }
    }
    return null;
  },

  willBulldozeProps(this: Simulation, tx: number, tz: number, w = 1, h = 1): boolean {
    return forEachFootprintTile(this.map, tx, tz, w, h, (_cx, _cz, idx) => this.pathfinder.propGrid[idx] !== 0);
  },

  hasExitApron(this: Simulation, type: string): boolean {
    const def = BUILDINGS[type];
    return Boolean(
      def && (def.trains || def.spawnsHarvester || def.spawnsSalvager || type === 'refinery' || type === 'extractor')
    );
  },

  getBuildingExitApron(this: Simulation, type: string, tx: number, tz: number): Array<{ tx: number; tz: number }> {
    const def = BUILDINGS[type];
    if (!def || !this.hasExitApron(type)) return [];
    const out: Array<{ tx: number; tz: number }> = [];
    const az = tz + def.h;
    for (let dx = 0; dx < def.w; dx++) {
      const ax = tx + dx;
      if (this.map.inBounds(ax, az)) {
        out.push({ tx: ax, tz: az });
      }
    }
    return out;
  },

  _ensureExitApronGrid(this: Simulation): Uint8Array {
    if (!this._exitApronGrid) {
      this._exitApronGrid = new Uint8Array(MAP_SIZE * MAP_SIZE);
      this._exitApronBuiltVer = -1;
      this._exitApronBuiltLen = -1;
    }
    const bVer = this._bldSpatialVer || 0;
    const bLen = this.buildings.length;
    if (this._exitApronBuiltVer !== bVer || this._exitApronBuiltLen !== bLen) {
      this._exitApronBuiltVer = bVer;
      this._exitApronBuiltLen = bLen;
      const apronGrid = this._exitApronGrid;
      apronGrid.fill(0);
      for (let bi = 0; bi < bLen; bi++) {
        const b = this.buildings[bi];
        if (!b || b.hp <= 0 || !this.hasExitApron(b.type)) continue;
        const az = b.tz + (b.h || 2);
        if (az < 0 || az >= MAP_SIZE) continue;
        const rowOff = az * MAP_SIZE;
        const bMaxX = Math.min(MAP_SIZE - 1, b.tx + (b.w || 2) - 1);
        for (let ax = Math.max(0, b.tx); ax <= bMaxX; ax++) {
          apronGrid[rowOff + ax] = 1;
        }
      }
    }
    return this._exitApronGrid;
  },

  getPlacementFailureReason(
    this: Simulation,
    team: number,
    type: string,
    tx: number,
    tz: number,
    options: { ignoreInfluence?: boolean; free?: boolean } = {}
  ): PlacementFailureReason | null {
    const factionId = this.teams[team]?.faction;
    const def = resolveBuildingDef(type, factionId);
    if (!def) return 'BLOCKED_TERRAIN';
    if (!options.free && !isAllowedForFaction(def, factionId)) return 'BLOCKED_TERRAIN';
    const wonderAllowedByCampaign =
      type === 'wonder' &&
      Boolean(
        this.campaignRuntime &&
        getCampaignChapterRosterForTeam(this as unknown as CampaignRosterSimLike, team)?.allowedBuildableBuildings.has(
          'wonder'
        )
      );
    if (type === 'wonder' && !options.free && this.mutators?.wonders === false && !wonderAllowedByCampaign) {
      return 'BLOCKED_TERRAIN';
    }
    if (this.tacticalGauntlet?.active && !options.free) return 'ZERO_BASE_MODE';
    const rosterPlaceFail = getCampaignPlacementFailureReason(
      this as unknown as CampaignRosterSimLike,
      team,
      type,
      options
    );
    if (rosterPlaceFail) return rosterPlaceFail;
    if (!Number.isInteger(tx) || !Number.isInteger(tz)) return 'BLOCKED_TERRAIN';
    if (!this.map.inBounds(tx, tz) || !this.map.inBounds(tx + def.w - 1, tz + def.h - 1)) {
      return 'BLOCKED_TERRAIN';
    }

    let ignoreInfluence = Boolean(options.ignoreInfluence);
    // Aurelia Directorate orbital drop-beacons: relay_pylon may deploy anywhere in currently visible FoW once Radar is online.
    if (!ignoreInfluence && type === 'relay_pylon' && factionId === 'aurelia') {
      const hasOnlineRadar = this.buildings.some(
        (b) =>
          b &&
          b.team === team &&
          b.hp > 0 &&
          b.type === 'radar' &&
          (b.buildProgress ?? 1.0) >= 1.0 &&
          !b.poweredOff &&
          (b.empTimer || 0) <= 0
      );
      if (hasOnlineRadar) {
        const fog = this.getTeamFog?.(team);
        const cx = (tx + def.w * 0.5) * TILE_SIZE;
        const cz = (tz + def.h * 0.5) * TILE_SIZE;
        const visible = fog?.isWorldVisible
          ? fog.isWorldVisible(cx, cz)
          : fog?.isVisible
            ? fog.isVisible(tx, tz)
            : false;
        if (visible) ignoreInfluence = true;
      }
    }

    if (!ignoreInfluence) {
      const inRange = def.isWall
        ? this.isInWallInfluence(team, tx, tz, def.w, def.h)
        : this.isInBuildInfluence(team, tx, tz, def.w, def.h);
      if (!inRange) {
        return 'OUT_OF_INFLUENCE';
      }
    }

    const wallUpgradeTarget = this.getWallReplacementTarget(team, type, tx, tz);
    const capFail =
      this.nomadic?.getBuildingCapFailure?.(team, type, {
        isWallUpgrade: Boolean(wallUpgradeTarget),
      }) || this.doomsday?.getCatalystCapFailure?.(team, type);
    if (capFail) {
      return capFail.code as PlacementFailureReason;
    }
    const blocker = getFootprintBlocker(this, tx, tz, def, Boolean(wallUpgradeTarget));
    if (blocker === 'BLOCKED_ENTITY') return blocker;
    let blockedByExit = blocker === 'BLOCKED_EXIT_ZONE';
    let blockedByTerrain = blocker === 'BLOCKED_TERRAIN';

    if (!blockedByExit && this.hasExitApron(type)) {
      const ownApron = this.getBuildingExitApron(type, tx, tz);
      if (ownApron.length === 0) {
        blockedByExit = true;
      } else {
        let walkableExitCount = 0;
        for (let i = 0; i < ownApron.length; i++) {
          const { tx: ax, tz: az } = ownApron[i];
          const aIdx = az * MAP_SIZE + ax;
          const hasGate = this.pathfinder.gateTeamGrid ? this.pathfinder.gateTeamGrid[aIdx] >= 0 : false;
          const hasBuilding = this.pathfinder.buildingGrid[aIdx] !== 0 || hasGate;
          if (hasBuilding) {
            blockedByExit = true;
            break;
          }
          if (this.map.walkGrid[aIdx] === 1 || this.pathfinder.propGrid[aIdx] !== 0) {
            walkableExitCount++;
          }
        }
        if (walkableExitCount === 0) blockedByExit = true;
      }
    }

    if (def.requiresGeovent) {
      const geoVents = this.hazards?.geoVents;
      if (!geoVents || geoVents.length === 0) {
        blockedByTerrain = true;
      } else {
        const bwx = (tx + def.w * 0.5) * TILE_SIZE;
        const bwz = (tz + def.h * 0.5) * TILE_SIZE;
        const matchingVent = geoVents.find((v) => v && Math.hypot(v.x - bwx, v.z - bwz) <= (v.radius || 5.0) + 1.5);
        if (!matchingVent) {
          blockedByTerrain = true;
        } else {
          const ventTapDist = (matchingVent.radius || 5.0) + 1.5;
          const alreadyTapped = this.buildings.some(
            (b) =>
              b &&
              b.hp > 0 &&
              b.type === 'geotap' &&
              Math.hypot(b.x - matchingVent.x, b.z - matchingVent.z) <= ventTapDist
          );
          if (alreadyTapped) return 'BLOCKED_ENTITY';
        }
      }
    }

    if (blockedByExit) return 'BLOCKED_EXIT_ZONE';
    if (blockedByTerrain) return 'BLOCKED_TERRAIN';

    const minX = tx * TILE_SIZE;
    const maxX = (tx + def.w) * TILE_SIZE;
    const minZ = tz * TILE_SIZE;
    const maxZ = (tz + def.h) * TILE_SIZE;
    const blocksPlacement = (u: SimUnitState): boolean =>
      u.hp > 0 &&
      this.isEnemyTeam(team, u.team) &&
      !u.flying &&
      u.x >= minX - u.radius &&
      u.x <= maxX + u.radius &&
      u.z >= minZ - u.radius &&
      u.z <= maxZ + u.radius;
    if (this._unitGridBuiltTick === this.tick && this._unitGridCells) {
      if (
        forEachSpatialUnitInBox(
          this,
          minX - 2.5,
          maxX + 2.5,
          minZ - 2.5,
          maxZ + 2.5,
          this._unitGridCells,
          blocksPlacement
        )
      ) {
        return 'BLOCKED_ENTITY';
      }
    } else {
      for (let i = 0; i < this.units.length; i++) {
        if (blocksPlacement(this.units[i])) {
          return 'BLOCKED_ENTITY';
        }
      }
    }

    return null;
  },

  canPlaceBuilding(
    this: Simulation,
    team: number,
    type: string,
    tx: number,
    tz: number,
    options: { ignoreInfluence?: boolean; free?: boolean } = {}
  ): boolean {
    return this.getPlacementFailureReason(team, type, tx, tz, options) === null;
  },

  clearCrystalsInArea(this: Simulation, tx: number, tz: number, w: number, h: number): boolean {
    if (!this.crystalSim) return false;
    const cs = this.crystalSim;
    let cleared = false;
    forEachFootprintTile(this.map, tx, tz, w, h, (_cx, _cz, idx) => {
      if (cs.amount[idx] > 0 || cs.roots[idx] > 0) {
        cs.amount[idx] = 0;
        cs.amountFrac[idx] = 0;
        cs.variant[idx] = CRYSTAL_NONE;
        cs.growthScale[idx] = 0;
        cs.roots[idx] = 0;
        cs.rootVariant[idx] = CRYSTAL_NONE;
        cleared = true;
      }
    });
    if (cleared) {
      cs.rebuildRenderData();
    }
    return cleared;
  },

  placeBuilding(
    this: Simulation,
    team: number,
    type: string,
    tx: number,
    tz: number,
    options: PlaceBuildingOptions = {}
  ): SimBuildingState | null {
    const ts = this.teams[team];
    const def = resolveBuildingDef(type, ts?.faction);
    if (!def) return null;
    const free = !!options.free;
    if (!free && (!def.buildable || !isAllowedForFaction(def, ts?.faction))) return null;
    const wonderAllowedByCampaign =
      type === 'wonder' &&
      Boolean(
        this.campaignRuntime &&
        getCampaignChapterRosterForTeam(this as unknown as CampaignRosterSimLike, team)?.allowedBuildableBuildings.has(
          'wonder'
        )
      );
    if (!free && type === 'wonder' && this.mutators?.wonders === false && !wonderAllowedByCampaign) return null;
    if (this.tacticalGauntlet?.active && !free) return null;
    if (getCampaignBuildingFailureReason(this as unknown as CampaignRosterSimLike, team, type, { free }) !== null) {
      return null;
    }
    if (!Number.isInteger(tx) || !Number.isInteger(tz)) return null;
    const activeRoster = getCampaignChapterRosterForTeam(this as unknown as CampaignRosterSimLike, team);
    const fromReady = !free && !(activeRoster && ts?.isHuman !== false) && ts.readyBuilding === type;
    const fromAIReady = fromReady && Boolean(ts._readyFromAI);
    const instant = !!options.instant || (fromReady && !fromAIReady);

    const upgradeWall = this.getWallReplacementTarget(team, type, tx, tz);
    if (
      this.nomadic?.active &&
      !this.nomadic.canPlaceBuildingType(team, type, {
        isWallUpgrade: Boolean(upgradeWall),
        free,
      })
    ) {
      return null;
    }
    if (this.doomsday?.active && !this.doomsday.canPlaceBuildingType(team, type, { free })) {
      return null;
    }
    if (options.ignoreInfluence) {
      if (!this.map.inBounds(tx, tz) || !this.map.inBounds(tx + def.w - 1, tz + def.h - 1)) return null;
    } else {
      const hasTeamBuilding = this.buildings.some((b) => b.team === team && b.hp > 0);
      if (!this.canPlaceBuilding(team, type, tx, tz, { ignoreInfluence: !hasTeamBuilding, free })) {
        return null;
      }
    }

    let paidCredits = 0;
    let paidAlloy = 0;
    const wallCreditRefund = upgradeWall && !free && !fromReady ? Math.max(0, upgradeWall._paidCredits || 0) : 0;
    if (!free && !fromReady) {
      if (!this.hasPrereqs(team, def.prereq)) return null;
      const effCost = this.getEffectiveCost(team, def.cost, 'building');
      const netCreditCost = Math.max(0, effCost - wallCreditRefund);
      const effAlloy = this.getEffectiveCost(team, def.alloyCost || 0, 'building');
      if (ts.credits < netCreditCost || (ts.alloy ?? 0) < effAlloy) {
        this._emitInsufficientFunds(team);
        return null;
      }
      ts.credits -= netCreditCost;
      ts.alloy = (ts.alloy ?? 0) - effAlloy;
      paidCredits = effCost;
      paidAlloy = effAlloy;
    }
    if (upgradeWall) {
      const wIdx = this.buildings.indexOf(upgradeWall);
      if (wIdx >= 0) {
        this.buildings.splice(wIdx, 1);
        this.buildingById.delete(upgradeWall.id);
      }
      if (wallCreditRefund > 0) {
        this.popups.push({
          ...popupText('popup.upgrade', { cost: Math.max(0, paidCredits - wallCreditRefund) }),
          x: (tx + 0.5) * TILE_SIZE,
          y: 2.4,
          z: (tz + 0.5) * TILE_SIZE,
          team,
          color: '#e8b339',
          life: 1.2,
          maxLife: 1.2,
        });
      }
    }
    if (fromReady) {
      paidCredits = ts._readyPaidCredits || 0;
      paidAlloy = ts._readyPaidAlloy || 0;
      ts.readyBuilding = null;
      ts.readyBuildingFree = false;
      ts._readyFromAI = false;
      ts._readyPaidCredits = 0;
      ts._readyPaidAlloy = 0;
    }

    // Auto-clear rubble, wreckage, tiny street furniture & level craters under new foundation
    const clearMinX = (tx - 0.4) * TILE_SIZE;
    const clearMaxX = (tx + def.w + 0.4) * TILE_SIZE;
    const clearMinZ = (tz - 0.4) * TILE_SIZE;
    const clearMaxZ = (tz + def.h + 0.4) * TILE_SIZE;

    let rubbleRemoved = false;
    for (let i = this.rubblePiles.length - 1; i >= 0; i--) {
      const r = this.rubblePiles[i];
      if (r.x >= clearMinX && r.x <= clearMaxX && r.z >= clearMinZ && r.z <= clearMaxZ) {
        this.rubblePiles.splice(i, 1);
        rubbleRemoved = true;
      }
    }
    if (rubbleRemoved) this.rubbleVersion++;

    let wreckRemoved = false;
    for (let i = this.wreckage.length - 1; i >= 0; i--) {
      const wItem = this.wreckage[i];
      if (wItem.x >= clearMinX && wItem.x <= clearMaxX && wItem.z >= clearMinZ && wItem.z <= clearMaxZ) {
        this.wreckage.splice(i, 1);
        wreckRemoved = true;
      }
    }
    if (wreckRemoved) this.wreckageVersion++;

    // Auto-bulldoze ALL obstructing props & city buildings inside footprint (walls & buildings alike)
    const fpTileSet = new Set<number>();
    forEachFootprintTile(this.map, tx, tz, def.w, def.h, (_cx, _cz, idx) => {
      fpTileSet.add(idx);
      if (this.map.biomes[idx] !== BIOME.SEEP) {
        this.map.walkGrid[idx] = 1;
        this.map.buildGrid[idx] = 1;
      }
    });

    const minPcx = Math.floor((clearMinX - 4) / PROP_HASH_CELL);
    const maxPcx = Math.floor((clearMaxX + 4) / PROP_HASH_CELL);
    const minPcz = Math.floor((clearMinZ - 4) / PROP_HASH_CELL);
    const maxPcz = Math.floor((clearMaxZ + 4) / PROP_HASH_CELL);
    let crushedAnyProp = false;
    let urbanSalvageCount = 0;
    forEachIntactPropInCellRange(this._propHash, minPcx, maxPcx, minPcz, maxPcz, (p) => {
      const inWorldBox = p.x >= clearMinX && p.x <= clearMaxX && p.z >= clearMinZ && p.z <= clearMaxZ;
      const overlapsFootprintTile = Array.isArray(p.blockedTiles) && p.blockedTiles.some((tIdx) => fpTileSet.has(tIdx));
      if (!inWorldBox && !overlapsFootprintTile) return;

      const wasUrbanBuilding = isUrbanBuildingProp(p);
      p.state = 'destroyed';
      p.hp = 0;
      p.scale = 0.0;
      p.blocksPath = false;
      this.pathfinder.clearPropTiles(p.blockedTiles);
      this._unlockDemolishedTiles(p.blockedTiles);
      crushedAnyProp = true;
      publishPropChange(this, p);
      this._recordNetEvent({ k: 'prop', propId: p.propId, instant: true });
      if (wasUrbanBuilding) {
        urbanSalvageCount++;
        this.pushEffect({
          type: 'dust_puff',
          x: p.x,
          y: p.y + 0.6,
          z: p.z,
          radius: 2.2,
          life: 0.45,
          maxLife: 0.45,
        });
      }
    });
    if (crushedAnyProp) {
      this._crystalObstructDirty = true;
      this.propsDirty = true;
      if (urbanSalvageCount > 0 && ts) {
        const bonusScrap = Math.min(URBAN_CLEAR_SALVAGE_CAP, urbanSalvageCount * URBAN_BUILDING_SALVAGE_ALLOY);
        const cx = (tx + def.w * 0.5) * TILE_SIZE;
        const cz = (tz + def.h * 0.5) * TILE_SIZE;
        const addedRaw =
          typeof this.depositRawScrap === 'function'
            ? this.depositRawScrap(team, bonusScrap, { silent: true, worldX: cx, worldZ: cz })
            : this.depositAlloy(team, bonusScrap, { silent: true });
        const overflow = Math.round(bonusScrap - addedRaw);
        if (overflow >= 5 && typeof this._dropWreckageScrap === 'function') {
          this._dropWreckageScrap(cx, cz, overflow);
        }
        const addedScrap = Math.round(addedRaw * 10) / 10;
        if (addedScrap > 0) {
          this.popups.push({
            ...popupText('economy.rawScrapPopup', { amount: Math.round(addedScrap) }),
            x: cx,
            y: 2.6,
            z: cz,
            team,
            color: '#7ef0ff',
            life: 1.3,
            maxLife: 1.3,
          });
        }
      }
    }

    // Auto-clear Vitrix crystals & roots inside footprint cleanly without detonation
    if (this.clearCrystalsInArea(tx, tz, def.w, def.h)) {
      this._recordNetEvent({ k: 'clearCrystal', tx, tz, w: def.w, h: def.h });
    }

    let flatEmitted = false;
    if (typeof this.map.flattenCraterArea === 'function') {
      const flatBounds = this.map.flattenCraterArea(tx, tz, def.w, def.h);
      if (flatBounds) {
        const bMinTx = flatBounds.minTx ?? flatBounds.minVx ?? tx;
        const bMaxTx = flatBounds.maxTx ?? flatBounds.maxVx ?? tx + def.w;
        const bMinTz = flatBounds.minTz ?? flatBounds.minVz ?? tz;
        const bMaxTz = flatBounds.maxTz ?? flatBounds.maxVz ?? tz + def.h;
        this._mergeTerrainDirtyBounds(bMinTx - 1, bMaxTx + 1, bMinTz - 1, bMaxTz + 1);
        this._recordNetEvent({ k: 'flat', tx, tz, w: def.w, h: def.h });
        flatEmitted = true;
      }
    } else if (this.map.craterDepth) {
      let clearedCrater = false;
      for (let dz = 0; dz < def.h; dz++) {
        for (let dx = 0; dx < def.w; dx++) {
          const cIdx = (tz + dz) * MAP_SIZE + (tx + dx);
          if (this.map.craterDepth[cIdx] > 0) {
            this.map.craterDepth[cIdx] = 0;
            clearedCrater = true;
          }
        }
      }
      if (clearedCrater) {
        this._mergeTerrainDirtyBounds(tx - 1, tx + def.w + 1, tz - 1, tz + def.h + 1);
        this._recordNetEvent({ k: 'flat', tx, tz, w: def.w, h: def.h });
        flatEmitted = true;
      }
    }
    if (!flatEmitted && (rubbleRemoved || wreckRemoved)) {
      this._recordNetEvent({ k: 'flat', tx, tz, w: def.w, h: def.h });
    }

    const faction = this.getFaction(team);
    const maxHp = Math.round(def.hp * (faction.buildingHpMult ?? faction.hpMult ?? 1.0));
    const wx = (tx + def.w * 0.5) * TILE_SIZE;
    const wz = (tz + def.h * 0.5) * TILE_SIZE;
    const wy = this.map.getHeightAtWorld(wx, wz);

    const padMinX = tx * TILE_SIZE - 0.5;
    const padMaxX = (tx + def.w) * TILE_SIZE + 0.5;
    const padMinZ = tz * TILE_SIZE - 0.5;
    const padMaxZ = (tz + def.h) * TILE_SIZE + 0.5;

    const sightBonus = (ts.research.has('upg_sensors') ? 3 : 0) + (ts.research.has('upg_sat_optics') ? 4 : 0);
    const toCenterX = WORLD_SIZE * 0.5 - wx;
    const toCenterZ = WORLD_SIZE * 0.5 - wz;
    const toCenterLen = Math.hypot(toCenterX, toCenterZ) || 1;
    const defaultYaw =
      this.teams.length === 2 && (team === 0 || team === 1)
        ? team === 0
          ? Math.atan2(1, -1)
          : Math.atan2(-1, 1)
        : Math.atan2(toCenterX, toCenterZ);
    const rallyOffX =
      this.teams.length === 2 && (team === 0 || team === 1) ? (team === 0 ? 4 : -4) : (toCenterX / toCenterLen) * 5.2;
    const rallyOffZ =
      this.teams.length === 2 && (team === 0 || team === 1) ? (team === 0 ? -4 : 4) : (toCenterZ / toCenterLen) * 5.2;

    const buildSpeedMult =
      (faction.buildSpeedMult ?? 1.0) *
      (this.relics?.getTeamBonuses?.(team)?.buildSpeedMult ?? 1.0) *
      this._getUnfairAiMult(team, 'buildRateMult');
    const modeTimeMult = this.doomsday?.getBuildTimeMult?.('building', type) ?? 1.0;
    const buildDuration =
      options.buildDuration !== undefined && Number.isFinite(options.buildDuration)
        ? Math.max(0.2, options.buildDuration)
        : Math.max(1.5, ((def.buildTime || 6) * modeTimeMult) / buildSpeedMult);
    const initialProgress = instant ? 1.0 : 0.0;
    const initialHp = instant ? maxHp : Math.max(25, Math.round(maxHp * 0.15));
    const hasDrones = type === 'hive' || (def.droneMax ?? 0) > 0;
    const droneMax = hasDrones ? (def.droneMax ?? 80) : 0;

    const building: SimBuildingState = {
      id: this.nextEntityId++,
      kind: 'building',
      type,
      team,
      allianceTeam: this._getAlliance(team),
      tx,
      tz,
      w: def.w,
      h: def.h,
      x: wx,
      y: wy,
      z: wz,
      hp: initialHp,
      maxHp,
      sight: def.sight + sightBonus,
      weapon: def.weapon ? { ...def.weapon } : null,
      requiresPower: !!def.requiresPower,
      poweredOff: false,
      turretYaw: defaultYaw,
      cooldown: 0,
      recoil: 0,
      charge: 0,
      hitFlash: 0,
      empTimer: 0,
      kills: 0,
      constructing: !instant,
      buildDuration,
      buildAnim: initialProgress,
      buildProgress: initialProgress,
      wallTier: def.isWall ? this.getWallTier(team) : 1,
      wallMask: 0,
      gateOpen: 0,
      yardTier: type === 'yard' ? clamp(options.yardTier || 1, 1, 4) : 1,
      upgradingTier: 0,
      upgradeProgress: 0,
      rocketStage: type === 'launchpad' ? 'empty' : undefined,
      rocketProgress: 0,
      rocketTimer: 0,
      rocketDuration: 0,
      flightCount: type === 'launchpad' ? 0 : undefined,
      catchCarriageY: type === 'launchpad' ? 2.2 : undefined,
      catchArmClose: type === 'launchpad' ? 0.25 : undefined,
      missionPhase: type === 'launchpad' ? '' : undefined,
      _baseMaxHp: type === 'yard' || type === 'refinery' || type === 'extractor' ? maxHp : undefined,
      _paidCredits: paidCredits,
      _paidAlloy: paidAlloy,
      droneMax,
      droneReserve: droneMax,
      droneDeployed: 0,
      droneRegenRate: hasDrones ? (def.droneRegenRate ?? 3.5) : 0,
      droneSortieSize: hasDrones ? (def.droneSortieSize ?? (type === 'repairbay' ? 1 : 18)) : 0,
      droneLossMin: hasDrones ? (def.droneLossMin ?? 0.22) : 0,
      droneLossMax: hasDrones ? (def.droneLossMax ?? 0.35) : 0,
      repairing: false,
      selfRepairCooldown: 0,
      selfRepairActive: false,
      _prevHp: initialHp,
      dispatchCooldown: 0,
      unloading: false,
      sparkTimer: 0,
      animPhase: this.rng.range(0, Math.PI * 2),
      rallyPoint: def.trains
        ? {
            x: clamp(wx + rallyOffX, 2, WORLD_SIZE - 2),
            z: clamp(wz + rallyOffZ, 2, WORLD_SIZE - 2),
          }
        : null,
      // Keep commonly updated status slots in place across factions and
      // building types. Undefined preserves first-use and save defaults.
      processingActive: undefined,
      furnaceStacks: undefined,
      harmonicTier: undefined,
      _cultivateAccum: undefined,
      _deployHpRatio: undefined,
      _preStormRange: undefined,
      _ionRangeApplied: undefined,
      _deadHandled: undefined,
      _infSources: undefined,
      _infTick: undefined,
      _infVer: undefined,
      blindFlashTimer: undefined,
      corrosionStacks: undefined,
      corrosionTimer: undefined,
      armorFractureReduction: undefined,
      armorFractureTimer: undefined,
      sightJamTimer: undefined,
      sightJamMult: undefined,
      preyMarkTimer: undefined,
      sleeperBattery: undefined,
      maxShieldHp: undefined,
      shieldHp: undefined,
      shieldRegenDelay: undefined,
      shieldHitFlash: undefined,
      _upgradePaidCredits: undefined,
      _upgradePaidAlloy: undefined,
      rallyCustomized: undefined,
      lockedDown: undefined,
      lockdownTimer: undefined,
      lockdownArmorMult: undefined,
      freezeTimer: undefined,
      _lastHitTick: undefined,
      _lastHitType: undefined,
      _lastHitDirX: undefined,
      _lastHitDirZ: undefined,
      _simIdx: undefined,
      _visitSeq: undefined,
      wasVisibleToLocal: undefined,
      lastSeenLocalTime: undefined,
      bountyTimer: undefined,
      bountyMarkTeam: undefined,
      thermalMarkTimer: undefined,
      thermalMarkMult: undefined,
      orbitalMirrorTimer: undefined,
      orbitalMirrorDmgMult: undefined,
      orbitalMirrorRangeMult: undefined,
      siphonPower: undefined,
    };

    if (def.isWall) {
      const wTier = this.getWallTier(team);
      this._applyWallTierStats(building, wTier);
      building.hp = instant ? building.maxHp : Math.max(25, Math.round(building.maxHp * 0.15));
    }
    if (type === 'yard' && building.yardTier > 1) {
      this._applyYardTierStats(building, building.yardTier, { healDelta: true });
    }
    // Aurelia Directorate personal Aegis shield (skip aegis_dome whose shieldHp tracks the dome barrier).
    if (type !== 'aegis_dome') {
      initPersonalAegisShield(this as unknown as FactionMechanicsSimLike, building);
    }

    this.buildings.push(building);
    this.buildingById.set(building.id, building);
    this._bldSpatialVer = (this._bldSpatialVer || 0) + 1;
    this._influenceVersion = (this._influenceVersion || 0) + 1;
    this.pathfinder.updateBuildingObstacles(this.buildings, this.teams);
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (u.hp <= 0 || u.flying) continue;
      if (u.x >= padMinX && u.x <= padMaxX && u.z >= padMinZ && u.z <= padMaxZ) {
        const alliance = this._getAlliance(u.team);
        const moveCode = groundMoveCode(u);
        const isValidExitPos = (cx: number, cz: number): boolean => {
          const x = clamp(cx, 1, WORLD_SIZE - 1);
          const z = clamp(cz, 1, WORLD_SIZE - 1);
          if (x >= padMinX && x <= padMaxX && z >= padMinZ && z <= padMaxZ) return false;
          return this.pathfinder.isWorldWalkableFast(x, z, alliance, moveCode);
        };
        const candidates: Array<[number, number]> = [
          [u.x, clamp(padMaxZ + 0.8, 1, WORLD_SIZE - 1)],
          [u.x, clamp(padMinZ - 0.8, 1, WORLD_SIZE - 1)],
          [clamp(padMaxX + 0.8, 1, WORLD_SIZE - 1), u.z],
          [clamp(padMinX - 0.8, 1, WORLD_SIZE - 1), u.z],
        ];
        let destX: number | null = null;
        let destZ: number | null = null;
        for (let ci = 0; ci < candidates.length; ci++) {
          const [cx, cz] = candidates[ci];
          if (isValidExitPos(cx, cz)) {
            destX = cx;
            destZ = cz;
            break;
          }
        }
        if (destX === null || destZ === null) {
          const maxR = Math.max(def.w, def.h) + 6;
          for (let r = 1; r <= maxR && destX === null; r++) {
            for (let dz = -r; dz <= r && destX === null; dz++) {
              for (let dx = -r; dx <= r; dx++) {
                if (Math.abs(dx) !== r && Math.abs(dz) !== r) continue;
                const candTx = tx + Math.floor(def.w * 0.5) + dx;
                const candTz = tz + Math.floor(def.h * 0.5) + dz;
                if (!this.map.inBounds(candTx, candTz)) continue;
                const cw = this.map.tileToWorld(candTx, candTz);
                if (isValidExitPos(cw.x, cw.z)) {
                  destX = cw.x;
                  destZ = cw.z;
                  break;
                }
              }
            }
          }
        }
        if (destX !== null && destZ !== null) {
          u.x = destX;
          u.z = destZ;
          u.y = movementHeight(this, u, u.x, u.z);
        }
      }
    }
    if (def.isWall) {
      this._updateWallConnections();
    }
    if (instant && building.type === 'sleeper') {
      this.sleepers?.registerSleeper?.(building);
    }
    if (this.doomsday?.active) {
      this.doomsday.onBuildingPlaced(building);
    }
    this.stats[team].buildingsBuilt++;
    this._influenceVersion = (this._influenceVersion || 0) + 1;
    this.recalculateEconomy();
    if (instant && team === this.localTeam) this._rebuildInfluenceField();

    if (instant && def.spawnsHarvester) {
      const dockTile = this.findExitTileNearBuilding(building) || { tx, tz: tz + def.h };
      const dockWorld = this.map.tileToWorld(dockTile.tx, dockTile.tz);
      this.spawnUnit(team, 'harvester', dockWorld.x, dockWorld.z, building.turretYaw);
    }
    if (instant && def.spawnsSalvager) {
      const dockTile = this.findExitTileNearBuilding(building) || { tx, tz: tz + def.h };
      const dockWorld = this.map.tileToWorld(dockTile.tx, dockTile.tz);
      this.spawnUnit(team, 'salvager', dockWorld.x, dockWorld.z, building.turretYaw);
    }

    if (instant && !free) {
      this.pushEffect({
        type: 'build_slam',
        x: wx,
        y: wy + 0.2,
        z: wz,
        radius: Math.max(def.w, def.h) * TILE_SIZE * 0.55,
        life: 0.45,
        maxLife: 0.45,
      });
    } else if (!instant && this._simInitialized) {
      this._emitAudioEvent({
        kind: upgradeWall ? 'wall_upgrade' : 'build_start',
        team,
        faction: this._getTeamFactionId(team),
        wx,
        wz,
      });
    }

    return building;
  },

  findExitTileNearBuilding(this: Simulation, b: SimBuildingState): { tx: number; tz: number } | null {
    const candidates: Array<[number, number]> = [];
    for (let dx = 0; dx < b.w; dx++) candidates.push([b.tx + dx, b.tz + b.h]);
    for (let dx = 0; dx < b.w; dx++) candidates.push([b.tx + dx, b.tz - 1]);
    for (let dz = 0; dz < b.h; dz++) candidates.push([b.tx + b.w, b.tz + dz]);
    for (let dz = 0; dz < b.h; dz++) candidates.push([b.tx - 1, b.tz + dz]);

    const alliance = this._getAlliance(b.team);
    for (let i = 0; i < candidates.length; i++) {
      const [cx, cz] = candidates[i];
      if (this.pathfinder.isTileWalkable(cx, cz, { teamAlliance: alliance, teamId: b.team })) return { tx: cx, tz: cz };
    }
    return this.pathfinder.findNearestWalkable(b.tx + Math.floor(b.w / 2), b.tz + b.h, 6, b.tx, b.tz, {
      teamAlliance: alliance,
      teamId: b.team,
    });
  },
};
